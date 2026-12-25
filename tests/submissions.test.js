const mongoose = require('mongoose');
const Submission = require('../models/Submission');
const { signedInMill, VALID_FORM } = require('./helpers');
const { buildP2Json } = require('../utils/jsonBuilder');

function file(user, fields = {}) {
  return Submission.create({
    userId: user._id, formData: VALID_FORM, p2Json: buildP2Json(user, VALID_FORM),
    apiResponse: { status: '200', UniqueId: 'ACK_1' }, statusCode: 200, uniqueId: 'ACK_1',
    sugarSeason: '2026-27', month: 'November', ...fields
  });
}

async function download(agent, id) {
  const res = await agent.get(`/past-requests/${id}/pdf`).buffer(true).parse((stream, done) => {
    const chunks = [];
    stream.on('data', chunk => chunks.push(chunk));
    stream.on('end', () => done(null, Buffer.concat(chunks)));
  });
  return { res, pages: (res.body.toString('latin1').match(/\/Type \/Page\b/g) || []).length };
}

describe('list', () => {
  test('shows the own submissions, newest first, without their payloads', async () => {
    const { agent, user } = await signedInMill();
    await file(user, { month: 'October', createdAt: new Date('2026-11-01') });
    await file(user, { month: 'November', createdAt: new Date('2026-12-01') });
    await file({ ...user, _id: new mongoose.Types.ObjectId() }, { month: 'March' });

    const find = jest.spyOn(Submission, 'find');
    const res = await agent.get('/past-requests');
    const loaded = await find.mock.results[0].value.clone();
    find.mockRestore();

    expect(res.status).toBe(200);
    expect(loaded.map(s => s.month)).toEqual(['November', 'October']);
    expect(Object.keys(loaded[0]).sort()).toEqual(['_id', 'createdAt', 'month', 'statusCode', 'sugarSeason', 'uniqueId']);
  });

  test('is shown when there are none', async () => {
    const { agent } = await signedInMill();
    expect((await agent.get('/past-requests')).status).toBe(200);
  });
});

describe('detail', () => {
  test('shows an own submission', async () => {
    const { agent, user } = await signedInMill();
    const submission = await file(user);
    const res = await agent.get(`/past-requests/${submission._id}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain('November');
  });

  test('hides those of others, unknown and malformed ids', async () => {
    const { agent, user } = await signedInMill();
    const other = await file({ ...user, _id: new mongoose.Types.ObjectId() });
    expect((await agent.get(`/past-requests/${other._id}`)).headers.location).toBe('/past-requests');
    expect((await agent.get(`/past-requests/${new mongoose.Types.ObjectId()}`)).headers.location).toBe('/past-requests');
    expect((await agent.get('/past-requests/nonsense')).status).toBe(404);
    expect((await agent.get(`/past-requests/${other._id}/pdf`)).status).toBe(404);
  });
});

describe('PDF', () => {
  test('is a complete document without blank pages, for the current and the former payload shape', async () => {
    const { agent, user } = await signedInMill();
    for (const shape of ['wrapped', 'flat']) {
      const submission = await file(user, { p2Json: buildP2Json(user, VALID_FORM, shape) });
      const { res, pages } = await download(agent, submission._id);
      expect(res.headers['content-type']).toBe('application/pdf');
      expect(res.headers['content-disposition'])
        .toBe(`attachment; filename="P2_Submission_2026-27_November_${submission._id}.pdf"`);
      expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
      // About five pages of content. Footers used to add two blank pages for each of them.
      expect(pages).toBeGreaterThan(3);
      expect(pages).toBeLessThan(8);
    }
  });

  test.each([
    ['a payload of another shape', { p2Json: { notAnArray: true } }],
    ['a form without sections', { p2Json: [{ forms: [{ sections: [] }] }] }],
    ['blank and broken entries', { p2Json: [{ forms: [{ sections: [null, { fieldResponses: [null, [], {}, { fieldName: 'A' }] }] }] }] }],
    ['characters the PDF fonts lack', { apiResponse: { message: '✓ ₹ चीनी' }, month: 'Nov"ember\r\n' }],
    ['a very long value', { apiResponse: { message: 'x'.repeat(20000) } }]
  ])('copes with %s', async (_, fields) => {
    const { agent, user } = await signedInMill();
    const { res } = await download(agent, (await file(user, fields))._id);
    expect(res.status).toBe(200);
    expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
  });
});
