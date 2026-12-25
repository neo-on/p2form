jest.mock('axios');
const axios = require('axios');
const formRoutes = require('../routes/form');
const User = require('../models/User');
const Draft = require('../models/Draft');
const Submission = require('../models/Submission');
const { nswsConfigProblems } = require('../utils/nswsClient');
const { normalizeFormData, validateFormData } = require('../utils/formFields');

const NSWS_ENV = {
  NSWS_API_URL: 'https://nsws.invalid/saveP2Data',
  NSWS_ACCESS_ID: 'id', NSWS_ACCESS_SECRET: 'sec#ret', NSWS_API_KEY: 'key'
};

const validForm = {
  sugarSeason: '2026-27', month: 'November', caneCrushedMonth: '101.11', declaration_certified: 'on'
};

/** Calls a route's own handler (after ensureAuth) with a fake req/res. */
async function call(method, path, reqObj) {
  const layer = formRoutes.stack.find(l => l.route && l.route.path === path && l.route.methods[method]);
  const res = { render: jest.fn(), redirect: jest.fn(), status: jest.fn().mockReturnThis(), send: jest.fn() };
  const req = { session: {}, body: {}, query: {}, ...reqObj };
  await layer.route.stack[layer.route.stack.length - 1].handle(req, res, jest.fn());
  const [view, locals] = res.render.mock.calls[0] || [];
  return { req, res, view, locals };
}

describe('Form routes', () => {
  let userId;

  beforeEach(async () => {
    Object.assign(process.env, NSWS_ENV);
    axios.post.mockReset();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const user = await User.create({
      email: 'formuser@sugar.com', password: 'password123', approvalId: '1', swsId: '1', projectNumber: '1',
      undertakingName: '1', plantName: '1', plantCode: '1', state: '1', capacity: '1'
    });
    userId = user._id;
  });

  afterEach(() => jest.restoreAllMocks());

  /** Runs /preview and returns the session it leaves behind. */
  async function previewedSession(extra = {}) {
    const { req } = await call('post', '/preview', { session: { userId, ...extra }, body: validForm });
    return req.session;
  }

  test('GET / opens a blank form, detaches any active draft and never exposes the password hash', async () => {
    const { req, view, locals } = await call('get', '/', { session: { userId, activeDraftId: '12345' } });
    expect(view).toBe('home');
    expect(locals.user.password).toBeUndefined();
    expect(req.session.activeDraftId).toBeNull();
  });

  test('POST /back-to-edit returns the entries held in the session', async () => {
    const formData = { month: 'March' };
    const { view, locals } = await call('post', '/back-to-edit', { session: { userId, formData } });
    expect(view).toBe('home');
    expect(locals.formData).toEqual(formData);
  });

  describe('POST /preview', () => {
    test('shows the payload and stores it for sending', async () => {
      const { req, view, locals } = await call('post', '/preview', { session: { userId }, body: validForm });
      expect(view).toBe('preview');
      expect(req.session.p2Json).toEqual(locals.jsonData);
      expect(locals.previousFiling).toBeNull();
    });

    test('an uncertified declaration goes back to the form and drops any earlier payload', async () => {
      const session = await previewedSession();
      const { req, res, view, locals } = await call('post', '/preview', {
        session, body: { ...validForm, declaration_certified: '' }
      });
      expect(res.status).toHaveBeenCalledWith(400);
      expect(view).toBe('home');
      expect(locals.errors.join()).toMatch(/declaration/i);
      expect(req.session.p2Json).toBeNull();
    });

    test('warns when this month was already filed', async () => {
      await Submission.create({
        userId, formData: {}, p2Json: [], apiResponse: {}, statusCode: 200, uniqueId: 'ACK-1',
        sugarSeason: '2026-27', month: 'November'
      });
      const { locals } = await call('post', '/preview', { session: { userId }, body: validForm });
      expect(locals.previousFiling.uniqueId).toBe('ACK-1');
    });
  });

  describe('POST /send', () => {
    test('files the previewed payload with the NSWS headers, then clears it', async () => {
      const session = await previewedSession();
      const sent = session.p2Json;
      axios.post.mockResolvedValue({ status: 200, data: { status: '200', message: 'Success', UniqueId: 'ACK-9' } });

      const { req, locals } = await call('post', '/send', { session });

      const [url, body, options] = axios.post.mock.calls[0];
      expect(url).toBe(NSWS_ENV.NSWS_API_URL);
      expect(body).toEqual(sent);
      expect(options.headers).toEqual({
        'Content-Type': 'application/json', 'access-id': 'id', 'access-secret': 'sec#ret', 'api-key': 'key'
      });
      expect(locals).toMatchObject({ success: true, outcome: 'accepted', uniqueId: 'ACK-9' });
      expect(req.session.p2Json).toBeNull();
      expect(await Submission.findOne({ uniqueId: 'ACK-9' })).toMatchObject({ month: 'November', sugarSeason: '2026-27' });
    });

    test('deletes the draft it came from, but only after the filing is accepted', async () => {
      const draft = await Draft.create({ userId, name: 'd', formData: validForm, p2Json: [] });
      const session = await previewedSession({ activeDraftId: String(draft._id) });

      axios.post.mockResolvedValue({ status: 200, data: { status: '200', message: 'no', uniqueId: null } });
      await call('post', '/send', { session });
      expect(await Draft.countDocuments()).toBe(1);

      axios.post.mockResolvedValue({ status: 200, data: { status: '200', uniqueId: 'ACK' } });
      await call('post', '/send', { session });
      expect(await Draft.countDocuments()).toBe(0);
    });

    test('an accepted filing is reported as filed even when it cannot be saved locally', async () => {
      const session = await previewedSession();
      axios.post.mockResolvedValue({ status: 200, data: { status: '200', uniqueId: 'ACK-5' } });
      jest.spyOn(Submission, 'create').mockRejectedValue(new Error('db down'));

      const { req, locals } = await call('post', '/send', { session });
      expect(locals).toMatchObject({ outcome: 'accepted', uniqueId: 'ACK-5' });
      expect(req.session.p2Json).toBeNull();
      expect(console.error.mock.calls.join()).toContain('ACK-5');
    });

    const timeout = Object.assign(new Error('timeout of 30000ms exceeded'), { code: 'ECONNABORTED' });
    const dns = Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' });
    const http = status => Object.assign(new Error('http'), { response: { status, data: { message: 'x' } } });

    test.each([
      ['HTTP 200 without an acknowledgement id', { status: 200, data: { status: '200', uniqueId: null } }, 'rejected'],
      ['HTTP 401', http(401), 'rejected'],
      ['HTTP 500', http(500), 'unknown'],
      ['gateway timeout', http(504), 'unknown'],
      ['client timeout', timeout, 'unknown'],
      ['DNS failure', dns, 'unreachable']
    ])('%s is reported as %s and keeps the entries', async (_name, reply, outcome) => {
      const session = await previewedSession();
      if (reply instanceof Error) axios.post.mockRejectedValue(reply);
      else axios.post.mockResolvedValue(reply);

      const { req, locals } = await call('post', '/send', { session });
      expect(locals).toMatchObject({ success: false, outcome });
      expect(req.session.p2Json).toBeTruthy();
      expect(req.session.formData).toBeTruthy();
      expect(await Submission.countDocuments()).toBe(0);
    });

    test('two concurrent sends reach NSWS once', async () => {
      const session = await previewedSession();
      let answer;
      axios.post.mockReturnValue(new Promise(resolve => { answer = resolve; }));

      const first = call('post', '/send', { session: { ...session } });
      while (!axios.post.mock.calls.length) await new Promise(r => setTimeout(r, 5));
      const second = await call('post', '/send', { session: { ...session } });
      answer({ status: 200, data: { status: '200', uniqueId: 'ACK' } });

      expect(second.locals.outcome).toBe('blocked');
      expect((await first).locals.outcome).toBe('accepted');
      expect(axios.post).toHaveBeenCalledTimes(1);
    });

    test('nothing is sent without a payload, a certification or complete settings', async () => {
      expect((await call('post', '/send', { session: { userId } })).res.redirect).toHaveBeenCalledWith('/');

      const session = await previewedSession();
      const uncertified = { ...session, formData: { ...session.formData, declaration_certified: false } };
      expect((await call('post', '/send', { session: uncertified })).locals.outcome).toBe('blocked');

      delete process.env.NSWS_API_KEY;
      const { locals } = await call('post', '/send', { session });
      expect(locals.outcome).toBe('blocked');
      expect(locals.responseData).toContain('NSWS_API_KEY');
      expect(axios.post).not.toHaveBeenCalled();
    });
  });
});

describe('nswsConfigProblems', () => {
  beforeEach(() => Object.assign(process.env, NSWS_ENV));

  test('accepts complete settings', () => {
    expect(nswsConfigProblems('NSWS_ACCESS_SECRET="sec#ret"')).toEqual([]);
  });

  test('detects a secret that dotenv cut off at an unquoted "#"', () => {
    process.env.NSWS_ACCESS_SECRET = 'sec';
    expect(nswsConfigProblems('NSWS_ACCESS_SECRET=sec#ret').join()).toMatch(/NSWS_ACCESS_SECRET.*quotes/);
  });

  test('ignores a normal trailing comment', () => {
    expect(nswsConfigProblems('NSWS_ACCESS_ID=id # from the NSWS mail')).toEqual([]);
  });
});

describe('normalizeFormData', () => {
  test('keeps plain fields only, so nothing operator-like reaches MongoDB', () => {
    const clean = normalizeFormData({
      month: 'May', $where: 'x', 'a.b': 'y', nested: { $gt: '' }, list: ['1'], prod_white_enabled: 'on'
    });
    expect(clean).toMatchObject({ month: 'May', prod_white_enabled: true, prod_raw_enabled: false });
    for (const key of ['$where', 'a.b', 'nested', 'list']) expect(clean).not.toHaveProperty([key]);
  });
});

describe('validateFormData', () => {
  const errorsFor = extra => validateFormData(normalizeFormData({ ...validForm, ...extra }));

  test('accepts blanks, thousands separators and free text where it belongs', () => {
    expect(errorsFor({
      white_from_cane: '', hsn_others: '1,234.50', disp_611_remarks: 'n/a', disp_63_1_plant_code: 'A-12',
      disp_611_date: '2026-11-30', disp_612_date: '30/11/2026', cane_current_farmers: '450'
    })).toEqual([]);
  });

  test.each([['white_from_cane', '12O.5'], ['pack_other', '-5'], ['pack_other', '.'], ['disp_63_2_qty', '1.2.3'], ['disp_611_date', 'tomorrow']])(
    'refuses %s = "%s" instead of filing a default', (name, value) => {
      expect(errorsFor({ [name]: value }).join()).toContain(value);
    }
  );

  test('asks for the date of a dated section that is switched off but still holds entries', () => {
    const entries = { disp_612_enabled: '', disp_612_qty_dispatched: '20' };
    expect(errorsFor(entries).join()).toContain('6.1.2');
    expect(errorsFor({ ...entries, disp_612_date: '2026-11-30' })).toEqual([]);
  });
});
