const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Submission = require('../models/Submission');
const User = require('../models/User');
const ensureAuth = require('../middleware/auth');
const asyncHandler = require('../middleware/asyncHandler');

const MAX_LISTED = 200;

// A malformed id is an unknown submission, not a server error.
router.param('id', (req, res, next, id) => next(mongoose.isValidObjectId(id) ? undefined : 'router'));

function loadUser(req) {
  return User.findById(req.session.userId).select('-password').lean();
}

function findSubmission(req) {
  return Submission.findOne({ _id: req.params.id, userId: req.session.userId }).lean();
}

// GET /past-requests — List the submissions of the logged-in user
router.get('/past-requests', ensureAuth, asyncHandler(async (req, res) => {
  const [user, submissions] = await Promise.all([
    loadUser(req),
    Submission.find({ userId: req.session.userId })
      .sort({ createdAt: -1 })
      .limit(MAX_LISTED)
      .select('sugarSeason month statusCode uniqueId createdAt')
      .lean()
  ]);
  res.render('past-requests', { user, submissions });
}));

// GET /past-requests/:id — Show one submission
router.get('/past-requests/:id', ensureAuth, asyncHandler(async (req, res) => {
  const [user, submission] = await Promise.all([loadUser(req), findSubmission(req)]);
  if (!submission) return res.redirect('/past-requests');
  res.render('past-request-detail', { user, submission });
}));

// GET /past-requests/:id/pdf — Download one submission as a PDF
router.get('/past-requests/:id/pdf', ensureAuth, asyncHandler(async (req, res) => {
  const [user, submission] = await Promise.all([loadUser(req), findSubmission(req).select('-formData')]);
  if (!submission) return res.status(404).json({ error: 'Submission not found.' });

  const doc = require('./submissionPdf')(user, submission);

  const period = [submission.sugarSeason, submission.month]
    .map(part => String(part || 'NA').replace(/[^\w-]/g, ''))
    .join('_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="P2_Submission_${period}_${submission._id}.pdf"`);
  doc.pipe(res);
  doc.end();
}));

module.exports = router;
