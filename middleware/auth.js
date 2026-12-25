const { wantsJson } = require('./errors');

module.exports = function ensureAuth(req, res, next) {
  if (req.session && req.session.userId) {
    return next();
  }
  // fetch() would follow a redirect and then fail to parse the login page as JSON.
  if (wantsJson(req)) {
    return res.status(401).json({ error: 'Your session has ended. Sign in again in another tab, then retry.' });
  }
  res.redirect('/login');
};
