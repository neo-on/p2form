const { getConnectionStatus } = require('../config/db');

/** True for the pages' fetch() calls, which parse the answer as JSON. */
function wantsJson(req) {
  return Boolean(req.is('json')) || ['PUT', 'DELETE'].includes(req.method) || !req.accepts('html');
}

function sendError(req, res, status, title, message) {
  res.status(status);
  if (wantsJson(req)) return res.json({ error: message });
  res.render('error', { title, message }, (renderErr, html) => {
    if (!renderErr) return res.send(html);
    console.error('Could not render the error page:', renderErr.message);
    res.type('text').send(`${title}\n\n${message}`);
  });
}

function notFound(req, res) {
  sendError(req, res, 404, 'Page not found', 'This page does not exist, or the record was deleted.');
}

function isDatabaseDown(err) {
  return !getConnectionStatus() || /^Mongo(ose)?(ServerSelection|Network)/.test(err.name);
}

// Express recognises error middleware by its four parameters.
function errorHandler(err, req, res, next) {
  const clientError = err.status >= 400 && err.status < 500;
  if (!clientError) console.error(`${req.method} ${req.path} failed:`, err);

  // The response already went out, e.g. only the session could not be saved afterwards.
  // Express would destroy the socket here and could cut off a page still being delivered.
  if (res.writableEnded) return;
  if (res.headersSent) return next(err);

  if (err.type === 'entity.too.large' || err.type === 'parameters.too.many') {
    return sendError(req, res, 413, 'Too much data', 'The request is larger than this form can be.');
  }
  if (clientError) {
    return sendError(req, res, err.status, 'Request not understood', 'Go back, reload the page and try again.');
  }

  // Never call a filing "failed" here: it may have reached NSWS before the error.
  const filingAdvice = req.path === '/send'
    ? ' Check Past Requests and the NSWS portal before you send this return again.'
    : '';
  if (isDatabaseDown(err)) {
    return sendError(req, res, 503, 'Temporarily unavailable',
      `The database cannot be reached. Try again in a minute.${filingAdvice}`);
  }
  sendError(req, res, 500, 'Something went wrong', `The server hit an unexpected problem. Try again.${filingAdvice}`);
}

module.exports = { wantsJson, notFound, errorHandler };
