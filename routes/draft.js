const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Draft = require('../models/Draft');
const User = require('../models/User');
const ensureAuth = require('../middleware/auth');
const asyncHandler = require('../middleware/asyncHandler');
const { normalizeFormData } = require('../utils/formFields');
const { renderPreview } = require('../utils/preview');

const MAX_LISTED = 200;

// A malformed id is an unknown draft, not a server error.
router.param('id', (req, res, next, id) => next(mongoose.isValidObjectId(id) ? undefined : 'router'));

function loadUser(req) {
  return User.findById(req.session.userId).select('-password').lean();
}

function findDraft(req) {
  return Draft.findOne({ _id: req.params.id, userId: req.session.userId }).select('name formData').lean();
}

/**
 * The answers a save request refers to: sent along by the form page, or left in the
 * session by the preview page. Returns null when there are none.
 */
function answersToSave(req) {
  const { formData } = req.body;
  if (formData && typeof formData === 'object') return normalizeFormData(formData);
  return req.session.formData || null;
}

/** Makes the saved draft the one this session is working on. */
function continueWithDraft(req, id, formData) {
  // /send files the session's payload and then deletes the active draft. A payload built
  // from other answers must not stay next to this draft, or it would delete the wrong one.
  if (req.body.formData) {
    req.session.formData = formData;
    req.session.p2Json = null;
  }
  req.session.activeDraftId = String(id);
}

const draftName = req => (typeof req.body.name === 'string' ? req.body.name.trim().slice(0, 100) : '');

// GET /drafts — List the drafts of the logged-in user
router.get('/drafts', ensureAuth, asyncHandler(async (req, res) => {
  const [user, drafts] = await Promise.all([
    loadUser(req),
    Draft.find({ userId: req.session.userId })
      .sort({ updatedAt: -1 })
      .limit(MAX_LISTED)
      .select('name sugarSeason month updatedAt')
      .lean()
  ]);
  res.render('drafts', { user, drafts });
}));

// POST /drafts — Save a new draft from the form or the preview page
router.post('/drafts', ensureAuth, asyncHandler(async (req, res) => {
  const formData = answersToSave(req);
  if (!formData) {
    return res.status(400).json({ error: 'No form data in session. Please fill the form first.' });
  }
  const name = draftName(req);
  if (!name) return res.status(400).json({ error: 'Draft name is required.' });

  const draft = await Draft.create({
    userId: req.session.userId,
    name,
    formData,
    sugarSeason: formData.sugarSeason,
    month: formData.month
  });
  continueWithDraft(req, draft._id, formData);
  res.json({ success: true, id: draft._id, message: 'Draft saved successfully.' });
}));

// PUT /drafts/:id — Update an existing draft
router.put('/drafts/:id', ensureAuth, asyncHandler(async (req, res) => {
  const formData = answersToSave(req);
  if (!formData) return res.status(400).json({ error: 'No form data in session.' });

  const update = { formData, sugarSeason: formData.sugarSeason || '', month: formData.month || '' };
  const name = draftName(req);
  if (name) update.name = name;

  const { matchedCount } = await Draft.updateOne({ _id: req.params.id, userId: req.session.userId }, update);
  if (!matchedCount) return res.status(404).json({ error: 'Draft not found.' });

  continueWithDraft(req, req.params.id, formData);
  res.json({ success: true, id: req.params.id, message: 'Draft updated.' });
}));

// DELETE /drafts/:id — Delete a draft
router.delete('/drafts/:id', ensureAuth, asyncHandler(async (req, res) => {
  const { deletedCount } = await Draft.deleteOne({ _id: req.params.id, userId: req.session.userId });
  if (!deletedCount) return res.status(404).json({ error: 'Draft not found.' });
  res.json({ success: true, message: 'Draft deleted.' });
}));

// GET /drafts/:id/preview — Rebuild the payload from the saved answers and show it
router.get('/drafts/:id/preview', ensureAuth, asyncHandler(async (req, res) => {
  const [user, draft] = await Promise.all([loadUser(req), findDraft(req)]);
  if (!draft) return res.redirect('/drafts');

  req.session.activeDraftId = String(draft._id);
  await renderPreview(req, res, {
    user,
    formData: draft.formData,
    draft: { _id: draft._id, name: draft.name }
  });
}));

// POST /drafts/:id/edit — Load a draft back into the form
router.post('/drafts/:id/edit', ensureAuth, asyncHandler(async (req, res) => {
  const [user, draft] = await Promise.all([loadUser(req), findDraft(req)]);
  if (!draft) return res.redirect('/drafts');

  const formData = normalizeFormData(draft.formData);
  req.session.formData = formData;
  req.session.p2Json = null;
  req.session.activeDraftId = String(draft._id);

  res.render('home', { user, formData, draft: { _id: draft._id, name: draft.name } });
}));

module.exports = router;
