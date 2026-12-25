const bcrypt = require('bcryptjs');
const request = require('supertest');
const createApp = require('../app');
const User = require('../models/User');

const MILL = {
  approvalId: 'M009_D001_A076', swsId: 'SW0000000000', projectNumber: 'P_1',
  undertakingName: 'Test Undertaking', plantName: 'Test Plant', plantCode: '99999',
  state: 'KARNATAKA', capacity: '5000'
};
const PASSWORD = 'password123';
// The app hashes with cost 12, which would make up most of the test run.
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);

/** The smallest form that passes validation. */
const VALID_FORM = {
  sugarSeason: '2026-27', month: 'November', caneCrushedMonth: '100', declaration_certified: 'on'
};

/** The real application. Rate limits are per address, so every agent gets its own. */
const app = createApp();
app.set('trust proxy', 1);
let lastAddress = 0;
function newAgent() {
  return request.agent(app).set('X-Forwarded-For', `10.0.0.${++lastAddress}`);
}

async function createUser(fields = {}) {
  const user = { ...MILL, email: 'mill@example.com', isApproved: true, ...fields };
  const { insertedId } = await User.collection.insertOne({ ...user, password: PASSWORD_HASH });
  return { ...user, _id: insertedId };
}

async function signIn(agent, email = 'mill@example.com') {
  const res = await agent.post('/login').type('form').send({ email, password: PASSWORD });
  if (res.headers.location !== '/') throw new Error(`Sign-in failed with status ${res.status}`);
  return res;
}

/** Creates a mill account and returns it with a signed-in browser. */
async function signedInMill(fields) {
  const user = await createUser(fields);
  const agent = newAgent();
  await signIn(agent, user.email);
  return { user, agent };
}

module.exports = { app, newAgent, createUser, signIn, signedInMill, MILL, PASSWORD, VALID_FORM };
