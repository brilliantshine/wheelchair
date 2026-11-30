'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { itemStates } = require('../app/packages.js');
const { Hub } = require('../app/hub.js');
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
    const hub = new Hub({ stateDir: ctx.state });
    await hub.init();
    await hub.withThread(opened.body.thread, async () => {
      const member = await hub.thread(opened.body.thread);
      member.merge_noticed_url = 'https://example.test/pull/1';
      await hub.save(member);
    });
    const second = await command('open', { item: 'b' });
    assert.equal(second.status, 200);
    const summary = (await api(ctx, `/threads/${second.body.thread}/chat`)).body.thread.context;
    assert.ok(summary.includes(`Builds on: First (${opened.body.thread})`));
    assert.match(summary, new RegExp(`Coordinator: ${lead}`));
    assert.equal((await command('stop')).status, 200);
    assert.equal((await command('open', { item: 'a' })).body.error, 'this package was stopped');
  } finally { await close(ctx); }
});

test('status reports a small fix stage and member details', async () => {
  const { dispatch } = require('../app/packages.js');
  const coordinator = { id: 'coordinator', package: { rev: 1, confirmed_rev: 1, items: [{ id: 'a', title: 'A', scope: 'Scope', needs: [], thread: 'member' }] }, sessions: [{ role: 'lead', live: true, name: 'coordinator-lead' }] };
  const member = { id: 'member', cards: [], pinned: { progress: { stage: 'verify', phase: 'clean' } }, sessions: [{ role: 'lead', name: 'member-lead' }], archived: false };
  const result = await dispatch({ allThreads: async () => [coordinator, member] }, { action: 'status', calling_session: 'coordinator-lead' });
  assert.equal(result.items[0].stage, 'verified');
  assert.equal(result.items[0].lead, 'member-lead');
  assert.equal(result.items[0].sessions, 1);
});

test('finishing follows the current roadmap and announces each transition', async () => {
  const { recompute } = require('../app/packages.js');
  const lead = { role: 'lead', live: false, name: 'lead', queue: [] };
  const coordinator = { id: 'coordinator', sessions: [lead], package: { rev: 1, confirmed_rev: 1, finished_at: null, items: [{ id: 'a', title: 'A', scope: 'A', needs: [], thread: 'member' }] } };
  const member = { id: 'member', archived: true };
  const hub = { allThreads: async () => [coordinator, member], save: async () => {} };
  await recompute(hub, coordinator);
  assert.ok(coordinator.package.finished_at);
  assert.equal(lead.queue.length, 1);
  coordinator.package.rev++;
  coordinator.package.items.push({ id: 'b', title: 'B', scope: 'B', needs: [], thread: null });
  await recompute(hub, coordinator);
  assert.equal(coordinator.package.finished_at, null);
  coordinator.package.items.pop();
  coordinator.package.confirmed_rev = coordinator.package.rev;
  await recompute(hub, coordinator);
  assert.ok(coordinator.package.finished_at);
  assert.equal(lead.queue.length, 2);
});

test('opening an archived zero-session member is refused under its lock', async () => {
  const { dispatch } = require('../app/packages.js');
  const coordinator = { id: 'c', package: { rev: 1, confirmed_rev: 1, items: [{ id: 'a', title: 'A', scope: 'A', needs: [], thread: 'm' }] }, sessions: [{ role: 'lead', live: true, name: 'lead' }] };
  const member = { id: 'm', archived: true, sessions: [] };
  const records = new Map([['c', coordinator], ['m', member]]), locks = [];
  const hub = { allThreads: async () => [...records.values()], thread: async id => records.get(id), withThread: async (id, fn) => { locks.push(id); return fn(); } };
  await assert.rejects(dispatch(hub, { action: 'open', item: 'a', calling_session: 'lead' }), error => error.status === 409 && error.message === 'this thread is archived');
  assert.deepEqual(locks, ['c', 'm']);
});

test('member events are held once per event for the latest ended coordinator lead', async () => {
  const { memberEvent } = require('../app/packages.js');
  const lead = { role: 'lead', name: 'lead', live: false, queue: [] };
  const coordinator = { id: 'c', sessions: [lead], package: { rev: 1, confirmed_rev: null, items: [] } };
  const member = { id: 'm', package_of: 'c', title: 'Member', package_noticed: {} };
  const records = new Map([['c', coordinator], ['m', member]]);
  const hub = { thread: async id => records.get(id), allThreads: async () => [...records.values()], save: async () => {}, withThread: async (id, fn) => fn() };
  for (const event of ['done', 'merged', 'archived']) {
    await memberEvent(hub, 'm', event);
    await memberEvent(hub, 'm', event);
  }
  assert.deepEqual(lead.queue.map(q => q.text), ['done', 'merged', 'archived'].map(e => `[wc:from app] package: Member ${e}`));
  assert.deepEqual(Object.keys(member.package_noticed), ['done', 'merged', 'archived']);
});
