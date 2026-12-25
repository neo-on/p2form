const { spawn } = require('child_process');
const { once } = require('events');
const http = require('http');
const path = require('path');
const mongoose = require('mongoose');
const { MongoStore } = require('connect-mongo');
const { MongoMemoryServer } = require('mongodb-memory-server');
const request = require('supertest');
const User = require('../models/User');
const Submission = require('../models/Submission');
const { app, newAgent, signedInMill, createUser, signIn, PASSWORD, VALID_FORM } = require('./helpers');

test('the health check needs no session', async () => {
  const res = await request(app).get('/healthz');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ status: 'ok', db: true });
  expect(res.headers['set-cookie']).toBeUndefined();
});

test('the redirect after signing in is sent only once the session is stored', async () => {
  // Browsers follow a redirect as soon as they see its headers. If the session is still
  // being written by then, the next page sends the user back to the login page.
  const events = [];
  const { set } = MongoStore.prototype;
  const slowStore = jest.spyOn(MongoStore.prototype, 'set').mockImplementation(async function (...args) {
    await new Promise(resolve => setTimeout(resolve, 150));
    events.push('stored');
    return set.apply(this, args);
  });
  await createUser();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const login = http.request({
      port: server.address().port, method: 'POST', path: '/login',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Forwarded-For': '10.9.9.9' }
    });
    login.end(new URLSearchParams({ email: 'mill@example.com', password: PASSWORD }).toString());
    const [res] = await once(login, 'response'); // the headers, not the whole answer
    events.push(`redirected to ${res.headers.location}`);
    res.resume();
    await once(res, 'end');
  } finally {
    slowStore.mockRestore();
    server.close();
  }
  expect(events.slice(0, 2)).toEqual(['stored', 'redirected to /']);
});

describe('errors', () => {
  let logged;
  beforeEach(() => { logged = jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => { logged.mockRestore(); jest.restoreAllMocks(); });

  test('an unknown address is a 404 page, or JSON for fetch()', async () => {
    const page = await newAgent().get('/nowhere');
    expect(page.status).toBe(404);
    expect(page.text).toContain('Page not found');
    expect((await newAgent().put('/nowhere')).body.error).toEqual(expect.any(String));
  });

  test('a failing query answers with an error page that hides the cause', async () => {
    const { agent } = await signedInMill();
    jest.spyOn(User, 'findById').mockReturnValue({
      select: () => ({ lean: () => Promise.reject(new Error('secret-host refused')) })
    });
    for (const url of ['/', '/drafts', '/past-requests']) {
      const res = await agent.get(url);
      expect(res.status).toBe(500);
      expect(res.text).toContain('Something went wrong');
      expect(res.text).not.toContain('secret-host');
    }
    expect(logged.mock.calls.flat().map(String).join()).toContain('secret-host');
  });

  test('an error while sending never claims that nothing was filed', async () => {
    const { agent } = await signedInMill();
    await agent.post('/preview').type('form').send(VALID_FORM);
    jest.spyOn(User, 'findById').mockReturnValue({
      select: () => ({ lean: () => Promise.reject(new Error('lost')) })
    });
    const res = await agent.post('/send');
    expect(res.status).toBe(500);
    expect(res.text).toContain('Check Past Requests');
  });

  test('malformed and oversized bodies are client errors', async () => {
    const broken = await newAgent().post('/drafts').set('Content-Type', 'application/json').send('{');
    expect(broken.status).toBe(400);
    expect((await newAgent().post('/drafts').send({ name: 'x'.repeat(200000) })).status).toBe(413);
  });
});

test('asset URLs carry a content hash', () => {
  expect(app.locals.assetVersion).toMatch(/^[0-9a-f]{10}$/);
});

test('reading pages does not write the session', async () => {
  const { agent } = await signedInMill();
  const sessions = mongoose.connection.db.collection('sessions');
  const before = await sessions.find().toArray();
  await agent.get('/drafts');
  await agent.get('/past-requests');
  expect(await sessions.find().toArray()).toEqual(before);
});

describe('server process', () => {
  /** Starts server.js on a free port; `port` resolves once the output contains `ready`. */
  function startServer(env, ready = 'MongoDB connected') {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, PORT: '0', SESSION_SECRET: 'test-secret', ...env }
    });
    child.output = '';
    child.exited = new Promise(resolve => child.on('exit', resolve));
    const port = new Promise((resolve, reject) => {
      const read = chunk => {
        child.output += chunk;
        const match = child.output.match(/listening on port (\d+)/);
        if (match && child.output.includes(ready)) resolve(match[1]);
      };
      child.stdout.on('data', read);
      child.stderr.on('data', read);
      child.exited.then(code => reject(new Error(`exited with ${code}: ${child.output}`)));
    });
    port.catch(() => {});
    return { child, port };
  }

  test('SIGTERM during a filing waits for NSWS and records the result', async () => {
    let child;
    const nsws = http.createServer((req, res) => {
      child.kill('SIGTERM');
      setTimeout(() => {
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ status: '200', message: 'Success', UniqueId: 'ACK_SLOW' }));
      }, 1000);
    });
    await new Promise(resolve => nsws.listen(0, '127.0.0.1', resolve));
    try {
      const server = startServer({
        NSWS_API_URL: `http://127.0.0.1:${nsws.address().port}/saveP2Data`,
        NSWS_ACCESS_ID: 'id', NSWS_ACCESS_SECRET: 'secret', NSWS_API_KEY: 'key'
      });
      child = server.child;
      const agent = request.agent(`http://127.0.0.1:${await server.port}`);
      await createUser();
      await signIn(agent);
      await agent.post('/preview').type('form').send(VALID_FORM);

      const res = await agent.post('/send');
      expect(res.status).toBe(200);
      expect(res.text).toContain('ACK_SLOW');
      expect(await child.exited).toBe(0);
      expect(await Submission.countDocuments({ uniqueId: 'ACK_SLOW' })).toBe(1);
    } finally {
      child?.kill('SIGKILL');
      nsws.close();
    }
  });

  test('starts without a database, says so, and recovers when it appears', async () => {
    const probe = await MongoMemoryServer.create();
    const { port: dbPort } = probe.instanceInfo;
    await probe.stop();

    const { child, port } = startServer({ MONGODB_URI: `mongodb://127.0.0.1:${dbPort}/` }, 'listening');
    let database;
    try {
      const agent = request(`http://127.0.0.1:${await port}`);
      const health = await agent.get('/healthz');
      expect(health.status).toBe(503);
      expect(health.body.db).toBe(false);
      const page = await agent.get('/login');
      expect(page.status).toBe(503);
      expect(page.text).toContain('Temporarily unavailable');

      database = await MongoMemoryServer.create({ instance: { port: dbPort } });
      while ((await agent.get('/healthz')).status !== 200) await new Promise(r => setTimeout(r, 250));
      expect((await agent.get('/login')).status).toBe(200);
    } finally {
      child.kill('SIGKILL');
      await database?.stop();
    }
  });

  test('refuses to start in production without a session secret', async () => {
    const { child } = startServer({ NODE_ENV: 'production', SESSION_SECRET: '' });
    expect(await child.exited).toBe(1);
    expect(child.output).toContain('SESSION_SECRET not set');
  });
});
