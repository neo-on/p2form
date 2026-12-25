const express = require('express');
const router = express.Router();
const User = require('../models/User');
const Draft = require('../models/Draft');
const Submission = require('../models/Submission');
const ensureAuth = require('../middleware/auth');
const asyncHandler = require('../middleware/asyncHandler');
const { findEmptyPayloadValues } = require('../utils/jsonBuilder');
const { sendToNsws, nswsConfigProblems } = require('../utils/nswsClient');
const { renderPreview } = require('../utils/preview');

/**
 * Accounts with a /send request currently in flight.
 *
 * A P2 filing cannot be withdrawn: NSWS issues a fresh acknowledgement id for every
 * well-formed payload, so sending the same return twice leaves the mill with two filings
 * for one month. The preview page disables the Send button on submit, but that does not
 * stop a second tab or a double POST, and the payload lives in the session where both
 * requests can read it before either finishes.
 *
 * A per-process set is enough here - ecosystem.config.js runs a single instance.
 */
const sendsInFlight = new Set();

function loadUser(req) {
  return User.findById(req.session.userId).select('-password').lean();
}

function loadActiveDraft(req) {
  if (!req.session.activeDraftId) return null;
  return Draft.findOne({ _id: req.session.activeDraftId, userId: req.session.userId })
    .select('name')
    .lean();
}

function asText(data) {
  return typeof data === 'string' ? data : JSON.stringify(data, null, 2);
}

/** What the filer is told for every outcome that is not an accepted filing. */
const FAILURE_COPY = {
  rejected: {
    title: 'NSWS did not accept this return',
    message: 'Nothing was filed. Correct the points below and send it again.'
  },
  unreachable: {
    title: 'Could not reach NSWS',
    message: 'Nothing was filed. Your entries are kept, so you can try again in a few minutes.'
  },
  unknown: {
    title: 'NSWS did not confirm this return',
    message: 'NSWS did not give a clear answer, so the return may already be recorded. ' +
      'Check the NSWS portal before sending it again to avoid filing the month twice.'
  }
};

// GET / - Form page
router.get('/', ensureAuth, asyncHandler(async (req, res) => {
  const user = await loadUser(req);
  req.session.activeDraftId = null; // Clear active draft for new forms
  res.render('home', { user });
}));

// POST /preview - Build JSON and show preview
router.post('/preview', ensureAuth, asyncHandler(async (req, res) => {
  const [user, draft] = await Promise.all([loadUser(req), loadActiveDraft(req)]);
  await renderPreview(req, res, { user, formData: req.body, draft });
}));

// POST /send - Send to NSWS API
router.post('/send', ensureAuth, asyncHandler(async (req, res) => {
  const { p2Json, formData } = req.session;
  if (!p2Json || !formData) return res.redirect('/');

  const user = await loadUser(req);
  const { sugarSeason = '', month = '' } = formData;

  const showFailure = (outcome, { title, message, statusCode = null, details = '' }) =>
    res.render('result', {
      user, success: false, outcome, title, message, statusCode,
      responseData: details, uniqueId: '', sugarSeason, month
    });

  const configProblems = nswsConfigProblems();
  if (configProblems.length) {
    console.error('NSWS settings are not usable:', configProblems.join('; '));
    return showFailure('blocked', {
      title: 'NSWS is not configured on this server',
      message: 'Nothing was sent. The administrator needs to correct the .env file and restart the application.',
      details: configProblems.map(p => `- ${p}`).join('\n')
    });
  }

  // The payload states "Yes" to a legal certification, so it must come from the filer.
  if (!formData.declaration_certified) {
    return showFailure('blocked', {
      title: 'The DFPD declaration is not certified',
      message: 'Nothing was sent. Go back to the form and certify the declaration in section 10.'
    });
  }

  // Last line of defence: never let a blank value reach NSWS, it rejects them.
  const blanks = findEmptyPayloadValues(p2Json);
  if (blanks.length) {
    return showFailure('blocked', {
      title: 'Some required values are empty',
      message: 'Nothing was sent, because NSWS would reject the return.',
      details: blanks.map(b => `- ${b}`).join('\n')
    });
  }

  // A concurrent /send for the same account is already talking to NSWS. Both requests
  // read the same session payload, so letting this one through would file twice.
  const sendKey = String(req.session.userId);
  if (sendsInFlight.has(sendKey)) {
    return showFailure('blocked', {
      title: 'This return is already being sent',
      message: 'Wait for the first submission to finish, then check Past Requests before trying again.'
    });
  }
  sendsInFlight.add(sendKey);

  try {
    const result = await sendToNsws(p2Json);

    if (result.outcome !== 'accepted') {
      console.error('NSWS filing not accepted:', result.outcome, result.statusCode, result.message);
      return showFailure(result.outcome, {
        ...FAILURE_COPY[result.outcome],
        statusCode: result.statusCode,
        details: asText(result.data)
      });
    }

    // The filing is recorded from here on. Nothing below may turn it into an error page.
    try {
      await Submission.create({
        userId: req.session.userId,
        formData,
        p2Json,
        apiResponse: result.data,
        statusCode: result.statusCode,
        uniqueId: result.uniqueId,
        sugarSeason,
        month
      });
      // Only drop the draft once the submission is safely stored.
      if (req.session.activeDraftId) {
        await Draft.deleteOne({ _id: req.session.activeDraftId, userId: req.session.userId });
      }
    } catch (saveErr) {
      // The acknowledgement id is the only proof of filing, so keep it in the logs.
      console.error(`Filing ${result.uniqueId} accepted by NSWS but not saved locally:`, saveErr.message);
    }

    // The payload must not survive in the session: the result page is a normal POST
    // response, and a refresh would otherwise re-POST /send and file the month again.
    // Failures keep it, so the user can retry without re-entering the whole form.
    req.session.p2Json = null;
    req.session.formData = null;
    req.session.activeDraftId = null;

    res.render('result', {
      user,
      success: true,
      outcome: 'accepted',
      title: 'Return filed with NSWS',
      message: 'NSWS has recorded this return. Keep the acknowledgement ID for your records.',
      statusCode: result.statusCode,
      responseData: asText(result.data),
      uniqueId: result.uniqueId,
      sugarSeason,
      month
    });
  } finally {
    sendsInFlight.delete(sendKey);
  }
}));

// POST /back-to-edit - Go back to form with previous data
router.post('/back-to-edit', ensureAuth, asyncHandler(async (req, res) => {
  const [user, draft] = await Promise.all([loadUser(req), loadActiveDraft(req)]);
  res.render('home', { user, formData: req.session.formData || {}, draft });
}));

module.exports = router;
