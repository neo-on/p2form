const Submission = require('../models/Submission');
const { buildP2Json } = require('./jsonBuilder');
const { normalizeFormData, validateFormData, validateUserAccount } = require('./formFields');

/**
 * Validates form data and renders the preview page, or the form again with its errors.
 *
 * Both ways into the preview (submitting the form and opening a draft) go through here.
 * Whatever is previewed is what /send files, so a draft must pass the same checks: one
 * saved before the DFPD declaration existed carries no certification.
 */
async function renderPreview(req, res, { user, formData: rawFormData, draft = null }) {
  const formData = normalizeFormData(rawFormData);

  const errors = validateFormData(formData).concat(validateUserAccount(user));
  if (errors.length) {
    // Drop any earlier payload so a stale one cannot be sent from another tab.
    req.session.p2Json = null;
    req.session.formData = formData;
    return res.status(400).render('home', { user, formData, errors, draft });
  }

  const p2Json = buildP2Json(user, formData);
  req.session.p2Json = p2Json;
  req.session.formData = formData;

  const previousFiling = await Submission
    .findOne({ userId: user._id, sugarSeason: formData.sugarSeason, month: formData.month })
    .sort({ createdAt: -1 })
    .select('uniqueId createdAt')
    .lean();

  res.render('preview', {
    user,
    p2Json: JSON.stringify(p2Json, null, 2),
    jsonData: p2Json,
    draft,
    previousFiling
  });
}

module.exports = { renderPreview };
