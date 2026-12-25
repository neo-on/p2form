const mongoose = require('mongoose');
const { setTimeout: sleep } = require('timers/promises');

const RETRY_MS = 5000;

const OPTIONS = {
  serverSelectionTimeoutMS: 5000,
  // Without this a query on a silently dropped connection never returns.
  socketTimeoutMS: 45000,
  // Each connection costs memory here and on Atlas; a handful of users needs few.
  maxPoolSize: 5
};

/** Live status: the driver reconnects by itself and readyState follows it. */
const getConnectionStatus = () => mongoose.connection.readyState === 1;

/**
 * Connects, retrying until it works. Mongoose recovers from a lost connection but gives
 * up when the first attempt fails, which used to need a manual restart.
 */
async function connectDB() {
  for (;;) {
    try {
      await mongoose.connect(process.env.MONGODB_URI, OPTIONS);
      console.log('MongoDB connected');
      return;
    } catch (err) {
      console.error(`MongoDB not available, retrying in ${RETRY_MS / 1000}s:`, err.message);
      await sleep(RETRY_MS);
    }
  }
}

/** Resolves with mongoose's MongoClient once the first connection is up. */
function whenConnected() {
  if (getConnectionStatus()) return Promise.resolve(mongoose.connection.getClient());
  return new Promise(resolve => {
    mongoose.connection.once('connected', () => resolve(mongoose.connection.getClient()));
  });
}

module.exports = { connectDB, getConnectionStatus, whenConnected };
