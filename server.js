const dns = require('dns');
dns.setDefaultResultOrder('ipv4first'); // Force IPv4 globally to prevent IPv6 timeouts (ESOCKET)
require('dotenv').config();
// The payload falls back to today's date, which must be the date in India. Droplets run on UTC.
process.env.TZ = 'Asia/Kolkata';
const mongoose = require('mongoose');
const { connectDB } = require('./config/db');
const createApp = require('./app');

const missing = ['MONGODB_URI', 'SESSION_SECRET'].filter(key => !process.env[key]);
if (missing.length && process.env.NODE_ENV === 'production') {
  console.error(`Cannot start: ${missing.join(' and ')} not set in the environment or .env`);
  process.exit(1);
}
if (/^CHANGE_ME/.test(process.env.SESSION_SECRET)) {
  console.warn('SESSION_SECRET still has the public placeholder value from .env.example. Replace it.');
}

// A stray background failure must not end the process while a filing is waiting for NSWS.
process.on('unhandledRejection', err => console.error('Unhandled rejection:', err));

const PORT = process.env.PORT || 3000;
// HOST=127.0.0.1 keeps the port private to nginx. Containers need the default.
const server = createApp().listen(PORT, process.env.HOST, () => {
  console.log(`P2 Form App listening on port ${server.address().port}`);
});
// Longer than nginx's 60s for idle upstream connections, so nginx never reuses one that
// Node is just closing.
server.keepAliveTimeout = 65000;
server.on('error', err => {
  console.error('Cannot listen:', err.message);
  process.exit(1);
});

connectDB();

/**
 * An NSWS call can take 30 s, and cutting it off would leave the filer not knowing whether
 * the return was recorded. Stop taking connections and let open requests finish first.
 */
let stopping = false;
function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  console.log(`${signal}: finishing open requests`);

  setTimeout(() => {
    console.error('Requests still open after 35 s, stopping anyway');
    process.exit(1);
  }, 35000).unref();

  // Browsers and nginx keep finished connections open, which would delay the exit.
  const closeIdle = setInterval(() => server.closeIdleConnections(), 250);
  server.close(async () => {
    clearInterval(closeIdle);
    await mongoose.disconnect().catch(() => {});
    process.exit(0);
  });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
