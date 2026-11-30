'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { itemStates } = require('../app/packages.js');
const { api, card, close, setup, thread } = require('./helpers/app.js');

test('roadmap states follow merged prerequisites and archived members', () => {
  const coordinator = { package: { items: [{ id: 'a', title: 'A', scope: 'A scope', needs: [], thread: 'one' }, { id: 'b', title: 'B', scope: 'B scope', needs: ['a'], thread: null }] } };
  const members = new Map([['one', { archived: true }]]);
  assert.deepEqual(itemStates(coordinator, members).map(i => [i.state, i.waiting_on]), [['archived', null], ['waiting', 1]]);
  members.set('one', { archived: true, merge_noticed_url: 'url' });
  assert.deepEqual(itemStates(coordinator, members).map(i => [i.state, i.waiting_on]), [['merged', null], ['not_started', null]]);
});

test('package offer converts the thread and refuses building', async () => {
  const ctx = await setup();
  try {
    const t = await thread(ctx, { message: 'A package' });
    const lead = t.sessions[0].name;
    const offer = await card(ctx, t.id, lead, { kind: 'offer', summary: 'Several parts', package: true });
    assert.equal(offer.status, 202);
    const pressed = await api(ctx, `/threads/${t.id}/cards/${offer.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'take it on as a package' } });
    assert.equal(pressed.status, 202);
    const current = (await api(ctx, `/threads/${t.id}/chat`)).body.thread;
    assert.equal(current.package.rev, 0);
    assert.equal(current.package.confirmed_rev, null);
  } finally { await close(ctx); }
});

test('roadmap confirmation by label gates opening and stop prevents further opens', async () => {
  const ctx = await setup();
  try {
    const t = await thread(ctx, { message: 'Package' }), lead = t.sessions[0].name;
    const offer = await card(ctx, t.id, lead, { kind: 'offer', summary: 'Parts', package: true });
    await api(ctx, `/threads/${t.id}/cards/${offer.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'take it on as a package' } });
    const command = (action, extra = {}) => api(ctx, '/machine/package', { method: 'POST', secret: ctx.machine.secret, body: { calling_session: lead, action, ...extra } });
    assert.equal((await command('roadmap', { items: [] })).status, 422);
    const items = [{ id: 'a', title: 'First', scope: 'Build first', needs: [] }, { id: 'b', title: 'Second', scope: 'Build second', needs: ['a'] }];
    assert.equal((await command('roadmap', { items })).body.rev, 1);
    assert.equal((await command('open', { item: 'a' })).status, 422);
    const question = await card(ctx, t.id, lead, { kind: 'question', fits: 'Roadmap', question: 'Start?', options: [{ id: 'confirm', label: 'Start', consequence: 'Opens' }, { id: 'change', label: 'Change', consequence: 'Revise' }], leaning: 'confirm', why: 'Ready', roadmap_rev: 1 });
    assert.equal(question.status, 202);
    await api(ctx, `/threads/${t.id}/cards/${question.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Start' } });
    const opened = await command('open', { item: 'a' });
    assert.equal(opened.status, 200);
    assert.equal((await api(ctx, `/threads/${opened.body.thread}/open`, { method: 'POST', body: {} })).status, 409);
    assert.equal((await command('open', { item: 'b' })).status, 422);
    assert.equal((await command('stop')).status, 200);
    assert.equal((await command('open', { item: 'a' })).body.error, 'this package was stopped');
  } finally { await close(ctx); }
});
