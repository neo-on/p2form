/**
 * Express 4 ignores the promise an async handler returns, so a rejected one (a database
 * error, for example) becomes an unhandled rejection and ends the process. This passes
 * the error to the error middleware instead. The promise is returned for tests that call
 * a handler directly.
 */
module.exports = function asyncHandler(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
};
