'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { api, card, close, event, setup, thread } = require('./helpers/app.js');

for (const type of ['split', 'replacement']) test(`review ${type} authorizes one exact saved stub`, async () => {
  const c = await setup();
  try {
    const made = await thread(c); const id = made.id, lead = made.sessions[0].name;
    const post = value => card(c, id, lead, value);
    const stub = { title: 'Export', summary: 'Export scope from the parent plan', depends_on_parent: true };
    const question = { kind: 'question', fits: 'Review', question: 'Move export?', options: [{ id: 'yes', label: 'Move it', consequence: `${stub.title}: ${stub.summary}` }, { id: 'no', label: 'Keep it', consequence: 'No change' }], leaning: 'yes', why: 'Review', review_stub: { type, option: 'yes', stub } };
    assert.equal((await api(c, `/threads/${id}/messages`, { method: 'POST', body: { text: 'What is the status?' } })).status, 202);
    const q = await post(question); assert.equal(q.status, 202);
    const effect = { kind: 'stub', ...stub, review_approval: q.body.id };
    assert.equal((await post(effect)).status, 422);
    assert.equal((await api(c, `/threads/${id}/cards/${q.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Move it' } })).status, 202);
    assert.equal((await post({ ...effect, summary: 'different' })).status, 422);
    assert.equal((await post(effect)).status, 202);
    assert.equal((await post(effect)).status, 422);
  } finally { await close(c); }
});

test('a declined review choice cannot authorize the saved stub', async () => {
  const c = await setup();
  try {
    const made = await thread(c); const id = made.id, lead = made.sessions[0].name;
    const post = value => card(c, id, lead, value);
    const stub = { title: 'Export', summary: 'Export scope from the parent plan', depends_on_parent: false };
    const q = await post({ kind: 'question', fits: 'Review', question: 'Move export?', options: [{ id: 'yes', label: 'Move it', consequence: `${stub.title}: ${stub.summary}` }, { id: 'no', label: 'Keep it', consequence: 'No change' }], leaning: 'yes', why: 'Review', review_stub: { type: 'split', option: 'yes', stub } });
    assert.equal(q.status, 202);
    assert.equal((await api(c, `/threads/${id}/cards/${q.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Keep it' } })).status, 202);
    assert.equal((await post({ kind: 'stub', ...stub, review_approval: q.body.id })).status, 422);
  } finally { await close(c); }
});
