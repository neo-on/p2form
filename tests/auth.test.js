const User = require('../models/User');
const { newAgent, createUser, signIn, MILL, PASSWORD } = require('./helpers');

const post = (agent, path, body) => agent.post(path).type('form').send(body);

/** Requests a reset code and reads it from the development log. */
async function requestCode(agent, email = 'mill@example.com') {
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const res = await post(agent, '/forgot-password', { email });
  const line = log.mock.calls.flat().find(entry => String(entry).includes('OTP for'));
  log.mockRestore();
  return { res, code: line && line.match(/\d{6}$/)[0] };
}

const resetForm = (otp, newPassword = 'new-password') =>
  ({ email: 'mill@example.com', otp, newPassword, confirmNewPassword: newPassword });

describe('sign in', () => {
  test('redirects to the form and keeps the session', async () => {
    await createUser();
    const agent = newAgent();
    const res = await post(agent, '/login', { email: ' MILL@example.com ', password: PASSWORD });
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe('/');
    expect((await agent.get('/login')).headers.location).toBe('/');
  });

  test('issues a new session id every time', async () => {
    await createUser();
    const agent = newAgent();
    const first = (await signIn(agent)).headers['set-cookie'][0];
    const second = (await signIn(agent)).headers['set-cookie'][0];
    expect(first).toMatch(/HttpOnly/);
    expect(first).toMatch(/SameSite=Lax/);
    expect(second.split(';')[0]).not.toBe(first.split(';')[0]);
  });

  test('rejects a wrong password', async () => {
    await createUser();
    const res = await post(newAgent(), '/login', { email: 'mill@example.com', password: 'nope' });
    expect(res.status).toBe(401);
    expect(res.text).toContain('Invalid email or password');
  });

  test('does not sign in an account that is not approved yet', async () => {
    await createUser({ isApproved: false });
    const agent = newAgent();
    const res = await post(agent, '/login', { email: 'mill@example.com', password: PASSWORD });
    expect(res.status).toBe(200);
    expect((await agent.get('/drafts')).headers.location).toBe('/login');
  });

  test.each([
    ['nothing', {}],
    ['objects', { email: { $gt: '' }, password: { $gt: '' } }],
    ['arrays', { email: ['mill@example.com'], password: [PASSWORD] }]
  ])('treats %s in place of the credentials as a wrong login', async (_, body) => {
    await createUser();
    expect((await newAgent().post('/login').send(body)).status).toBe(401);
  });

  test('stops after 15 attempts from one address', async () => {
    const agent = newAgent();
    for (let i = 0; i < 15; i++) {
      expect((await post(agent, '/login', { email: 'x@example.com', password: 'x' })).status).toBe(401);
    }
    const res = await post(agent, '/login', { email: 'x@example.com', password: 'x' });
    expect(res.status).toBe(429);
    expect(res.text).toContain('Too many attempts');
  });
});

test('signing out ends the session', async () => {
  await createUser();
  const agent = newAgent();
  await signIn(agent);
  expect((await agent.get('/logout')).headers.location).toBe('/login');
  expect((await agent.get('/drafts')).headers.location).toBe('/login');
});

describe('register', () => {
  const form = { ...MILL, email: 'New@Example.com', password: PASSWORD };

  test('creates an account that waits for approval', async () => {
    const res = await post(newAgent(), '/register', { ...form, isApproved: 'true' });
    expect(res.status).toBe(200);
    const user = await User.findOne({ email: 'new@example.com' });
    expect(user.isApproved).toBe(false);
    expect(user.plantName).toBe(MILL.plantName);
  });

  test.each([
    ['an email in use', { email: 'mill@example.com' }, 'already registered'],
    ['an invalid email', { email: 'nope' }, 'valid email'],
    ['a short password', { password: '123' }, 'at least 6'],
    ['a blank mill detail', { swsId: '  ' }, 'fill in every field']
  ])('refuses %s', async (_, change, message) => {
    await createUser();
    const res = await post(newAgent(), '/register', { ...form, ...change });
    expect(res.status).toBe(400);
    expect(res.text).toContain(message);
    expect(await User.countDocuments()).toBe(1);
  });
});

describe('forgotten password', () => {
  test('a code sets a new password, once', async () => {
    await createUser();
    const agent = newAgent();
    const { res, code } = await requestCode(agent);
    expect(res.headers.location).toBe('/reset-password?email=mill%40example.com');

    expect((await post(agent, '/reset-password', resetForm(code))).status).toBe(200);
    expect((await post(newAgent(), '/login', { email: 'mill@example.com', password: 'new-password' })).status).toBe(302);
    expect((await post(agent, '/reset-password', resetForm(code, 'another-one'))).status).toBe(400);
  });

  test('five wrong codes cancel the right one, whatever address they come from', async () => {
    await createUser();
    const { code } = await requestCode(newAgent());
    const wrong = code === '111111' ? '222222' : '111111';
    for (let i = 0; i < 5; i++) {
      expect((await post(newAgent(), '/reset-password', resetForm(wrong))).status).toBe(400);
    }
    const res = await post(newAgent(), '/reset-password', resetForm(code));
    expect(res.status).toBe(400);
    expect(res.text).toContain('request a new one');
  });

  test('an account can ask for five codes an hour', async () => {
    await createUser({ email: 'many@example.com' });
    for (let i = 0; i < 5; i++) {
      expect((await requestCode(newAgent(), 'many@example.com')).res.status).toBe(302);
    }
    expect((await requestCode(newAgent(), 'many@example.com')).res.status).toBe(429);
  });

  test('the code is not written to the log in production', async () => {
    await createUser({ email: 'prod@example.com' });
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const { res, code } = await requestCode(newAgent(), 'prod@example.com');
      expect(res.status).toBe(503);
      expect(code).toBeUndefined();
      expect(error.mock.calls.flat().join()).not.toMatch(/\d{6}/);
    } finally {
      process.env.NODE_ENV = previous;
      error.mockRestore();
    }
  });

  test('an unknown account gets no code', async () => {
    const { res, code } = await requestCode(newAgent(), 'nobody@example.com');
    expect(res.status).toBe(404);
    expect(code).toBeUndefined();
  });

  test.each([
    ['different passwords', { confirmNewPassword: 'different' }, 'do not match'],
    ['a short password', { newPassword: '12', confirmNewPassword: '12' }, 'at least 6'],
    ['no code', { otp: '' }, 'enter the 6-digit OTP']
  ])('refuses %s', async (_, change, message) => {
    const res = await post(newAgent(), '/reset-password', { ...resetForm('123456'), ...change });
    expect(res.status).toBe(400);
    expect(res.text).toContain(message);
  });

  test('missing fields are an error message, not a server error', async () => {
    expect((await post(newAgent(), '/reset-password', {})).status).toBe(400);
    expect((await post(newAgent(), '/forgot-password', {})).status).toBe(400);
    expect((await newAgent().get('/reset-password?email[a]=b')).status).toBe(200);
  });
});
