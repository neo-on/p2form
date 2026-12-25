const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const express = require('express');
const session = require('express-session');
const compression = require('compression');
const helmet = require('helmet');
const { MongoStore } = require('connect-mongo');
const { getConnectionStatus, whenConnected } = require('./config/db');
const { notFound, errorHandler } = require('./middleware/errors');

const PUBLIC_DIR = path.join(__dirname, 'public');
const SESSION_SECONDS = 24 * 60 * 60;

/** Short hash of everything in public/, so that asset URLs change with their content. */
function hashAssets(dir) {
  const hash = crypto.createHash('sha1');
  for (const file of fs.readdirSync(dir, { recursive: true }).sort()) {
    const full = path.join(dir, file);
    if (fs.statSync(full).isFile()) hash.update(file).update(fs.readFileSync(full));
  }
  return hash.digest('hex').slice(0, 10);
}

/** Sessions live in MongoDB, on mongoose's own connection pool. */
function createSessionStore(clientPromise) {
  // connect-mongo would create this index itself, but one failed attempt breaks its store
  // until the next restart.
  clientPromise
    .then(client => client.db().collection('sessions').createIndex({ expires: 1 }, { expireAfterSeconds: 0 }))
    .catch(err => console.error('Could not create the session expiry index:', err.message));

  return MongoStore.create({
    clientPromise,
    autoRemove: 'disabled',
    ttl: SESSION_SECONDS,
    // The cookie is only renewed when the session changes, and that saves the session
    // anyway. Refreshing the stored expiry on every page view would gain nothing.
    touchAfter: SESSION_SECONDS
  });
}

function createApp() {
  const production = process.env.NODE_ENV === 'production';
  const app = express();

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));
  app.set('query parser', 'simple');
  app.locals.assetVersion = hashAssets(PUBLIC_DIR);
  if (production) app.set('trust proxy', 1); // nginx on the same host

  app.get('/healthz', (req, res) => {
    const db = getConnectionStatus();
    res.status(db ? 200 : 503).json({ status: db ? 'ok' : 'unavailable', db });
  });

  // Styles and icons come from jsDelivr. Nothing inline is needed, so nothing inline runs.
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        fontSrc: ["'self'", 'https://cdn.jsdelivr.net'],
        imgSrc: ["'self'", 'data:']
      }
    }
  }));
  app.use(compression());

  // Asset URLs carry assetVersion, so browsers may keep them for good. In development the
  // version is fixed at boot while the files change, so there they are revalidated.
  app.use(express.static(PUBLIC_DIR, production ? { maxAge: '1y', immutable: true } : {}));

  // The complete form is about 10 KB. Nested field names are not used by any form.
  app.use(express.urlencoded({ extended: false, limit: '100kb' }));
  app.use(express.json({ limit: '100kb' }));

  // The session store waits for the first connection, so requests would hang until then.
  let storeReady = false;
  const clientPromise = whenConnected();
  clientPromise.then(() => { storeReady = true; });
  app.use((req, res, next) => next(storeReady ? undefined : new Error('No database connection yet')));

  app.use(session({
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    store: createSessionStore(clientPromise),
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: SESSION_SECONDS * 1000,
      httpOnly: true,
      sameSite: 'lax',
      secure: production
    }
  }));

  app.use(require('./routes/auth'));
  app.use(require('./routes/form'));
  app.use(require('./routes/draft'));
  app.use(require('./routes/submissions'));

  app.use(notFound);
  app.use(errorHandler);
  return app;
}

module.exports = createApp;
