const mongoose = require('mongoose');
const Draft = require('../models/Draft');
const { newAgent, signedInMill, VALID_FORM } = require('./helpers');

const preview = agent => agent.post('/preview').type('form').send(VALID_FORM);

describe('saving', () => {
  test('from the form page, without a complete form', async () => {
    const { agent, user } = await signedInMill();
    const formData = { month: 'June', caneCrushedMonth: '12', declaration_certified: '', nested: { a: 1 }, $bad: 'x' };
    const res = await agent.post('/drafts').send({ name: ' June ', formData });
    expect(res.body).toMatchObject({ success: true, message: expect.any(String) });

    const draft = await Draft.findById(res.body.id).lean();
    expect(draft).toMatchObject({ name: 'June', month: 'June', sugarSeason: '', userId: user._id });
    expect(draft.formData).toMatchObject({ caneCrushedMonth: '12', declaration_certified: false });
    expect(draft.formData).not.toHaveProperty('nested');
    expect(draft.formData).not.toHaveProperty('$bad');
    expect(draft).not.toHaveProperty('p2Json');
  });

  test('from the preview page, with the answers in the session', async () => {
    const { agent } = await signedInMill();
    await preview(agent);
    const res = await agent.post('/drafts').send({ name: 'From preview' });
    const draft = await Draft.findById(res.body.id).lean();
    expect(draft).toMatchObject({ sugarSeason: '2026-27', month: 'November' });
  });

  test('updates an existing draft and keeps its name when none is sent', async () => {
    const { agent } = await signedInMill();
    const { body: { id } } = await agent.post('/drafts').send({ name: 'Keep me', formData: { month: 'June' } });
    const res = await agent.put(`/drafts/${id}`).send({ formData: { month: 'July' } });
    expect(res.body).toMatchObject({ success: true, id });
    expect(await Draft.findById(id).lean()).toMatchObject({ name: 'Keep me', month: 'July', formData: { month: 'July' } });
  });

  test('from the form page drops an older payload, so it cannot be sent and delete this draft', async () => {
    const { agent } = await signedInMill();
    await preview(agent);
    const { body: { id } } = await agent.post('/drafts').send({ name: 'June', formData: { month: 'June' } });
    const res = await agent.post('/send');
    expect(res.headers.location).toBe('/');
    expect(await Draft.exists({ _id: id })).not.toBeNull();
  });

  test('needs a name and answers', async () => {
    const { agent } = await signedInMill();
    expect((await agent.post('/drafts').send({ name: 'Nothing filled in' })).status).toBe(400);
    expect((await agent.post('/drafts').send({ name: { a: 1 }, formData: { month: 'June' } })).status).toBe(400);
  });

  test('answers with JSON when the session has ended', async () => {
    const res = await newAgent().post('/drafts').send({ name: 'x', formData: {} });
    expect(res.status).toBe(401);
    expect(res.body.error).toContain('session');
  });
});

describe('opening', () => {
  test('the list loads only what it shows', async () => {
    const { agent, user } = await signedInMill();
    await Draft.create({ userId: user._id, name: 'Listed draft', formData: VALID_FORM, month: 'June' });
    const find = jest.spyOn(Draft, 'find');
    const res = await agent.get('/drafts');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Listed draft');
    const loaded = await find.mock.results[0].value.clone();
    expect(Object.keys(loaded[0])).not.toContain('formData');
    find.mockRestore();
  });

  test('previews a complete draft, also one stored with the former p2Json copy', async () => {
    const { agent, user } = await signedInMill();
    const { insertedId } = await Draft.collection.insertOne({
      userId: user._id, name: 'Old', formData: VALID_FORM, p2Json: [{ old: true }], updatedAt: new Date()
    });
    expect((await agent.get(`/drafts/${insertedId}/preview`)).status).toBe(200);
    expect((await agent.post(`/drafts/${insertedId}/edit`)).status).toBe(200);
  });

  test('shows the form with errors when the draft is incomplete', async () => {
    const { agent, user } = await signedInMill();
    const draft = await Draft.create({ userId: user._id, name: 'Half', formData: { month: 'June' } });
    const res = await agent.get(`/drafts/${draft._id}/preview`);
    expect(res.status).toBe(400);
    expect(res.text).toContain('Select the sugar season.');
  });
});

describe('drafts of others and unknown ids', () => {
  test('cannot be read, changed or deleted', async () => {
    const { agent } = await signedInMill();
    const other = await Draft.create({ userId: new mongoose.Types.ObjectId(), name: 'Other', formData: { month: 'June' } });
    expect((await agent.get(`/drafts/${other._id}/preview`)).headers.location).toBe('/drafts');
    expect((await agent.post(`/drafts/${other._id}/edit`)).headers.location).toBe('/drafts');
    expect((await agent.put(`/drafts/${other._id}`).send({ formData: { month: 'May' } })).status).toBe(404);
    expect((await agent.delete(`/drafts/${other._id}`)).status).toBe(404);
    expect(await Draft.findById(other._id).lean()).toMatchObject({ month: '', name: 'Other' });
  });

  test('a malformed id is "not found"', async () => {
    const { agent } = await signedInMill();
    expect((await agent.get('/drafts/nonsense/preview')).status).toBe(404);
    const res = await agent.delete('/drafts/nonsense');
    expect(res.status).toBe(404);
    expect(res.body.error).toEqual(expect.any(String));
  });

  test('deletes an own draft', async () => {
    const { agent, user } = await signedInMill();
    const draft = await Draft.create({ userId: user._id, name: 'Mine', formData: {} , month: 'June' });
    expect((await agent.delete(`/drafts/${draft._id}`)).body.success).toBe(true);
    expect(await Draft.countDocuments()).toBe(0);
  });
});
