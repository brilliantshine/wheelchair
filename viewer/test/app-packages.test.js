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
    await require('../app/settings.js').update(new Hub({ stateDir: ctx.state }), s => { s.assistant = 'on'; });
    const offer = await card(ctx, t.id, lead, { kind: 'offer', summary: 'Parts', package: true });
    await api(ctx, `/threads/${t.id}/cards/${offer.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'take it on as a package' } });
    const command = (action, extra = {}) => api(ctx, '/machine/package', { method: 'POST', secret: ctx.machine.secret, body: { calling_session: lead, action, ...extra } });
    assert.equal((await command('roadmap', { items: [] })).status, 422);
    const items = [{ id: 'a', title: 'First', scope: 'Build first', needs: [] }, { id: 'b', title: 'Second', scope: 'Build second', needs: ['a'] }];
    assert.equal((await command('roadmap', { items })).body.rev, 1);
    assert.equal((await command('open', { item: 'a' })).status, 422);
    const question = await card(ctx, t.id, lead, { kind: 'question', fits: 'Roadmap', question: 'Start?', options: [{ id: 'confirm', label: 'Start', consequence: 'Opens' }, { id: 'change', label: 'Change', consequence: 'Revise' }], leaning: 'confirm', why: 'Ready', roadmap_rev: 1 });
    assert.equal(question.status, 202);
    assert.deepEqual((await new Hub({ stateDir: ctx.state }).thread(t.id))._assistant_notices.map(n => n.text), ['Start?']);
    await api(ctx, `/threads/${t.id}/cards/${question.body.id}/press`, { method: 'POST', body: { action: 'picked', value: 'Start' } });
    const opened = await command('open', { item: 'a' });
    assert.equal(opened.status, 200);
    const board = await api(ctx, '/boards?project=' + encodeURIComponent(t.project));
    assert.equal(board.status, 200);
    assert.equal(board.body.items.find(item => item.id === opened.body.thread).lane, 'up_next');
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
  const member = { id: 'm', package_of: 'c', package_item: 'a', archived: true, sessions: [] };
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

const { dispatch } = require('../app/packages.js');
const pkg = (items = []) => ({ created_at: '2026-01-01T00:00:00Z', rev: 1, confirmed_rev: 1, items, finished_at: null });
const part = (id, needs = [], thread = null) => ({ id, title: id.toUpperCase(), scope: `${id} scope`, needs, thread });
async function editor(ctx) { const h = new Hub({ stateDir: ctx.state }); await h.state.init(); return h; }
async function edit(h, id, fn) { const t = await h.thread(id); fn(t); await h.save(t); return t; }
const command = (ctx, lead, action, extra = {}) => api(ctx, '/machine/package', { method: 'POST', secret: ctx.machine.secret, body: { calling_session: lead, action, ...extra } });
const press = (ctx, id, cardId, action, value) => api(ctx, `/threads/${id}/cards/${cardId}/press`, { method: 'POST', body: { action, value } });
async function coordinator(ctx, h, items = []) {
  const t = await thread(ctx, { message: 'Package' });
  await edit(h, t.id, r => { r.package = pkg(items); });
  return t;
}
function fakeRoadmap(items = []) {
  const c = { id: 'c', package: pkg(items), sessions: [{ role: 'lead', live: true, name: 'lead', queue: [] }] };
  const records = new Map([['c', c]]);
  return { c, records, hub: { allThreads: async () => [...records.values()], thread: async id => records.get(id), withThread: async (_id, fn) => fn(), save: async () => {} } };
}
const cleanItems = items => items.map(({ id, title, scope, needs }) => ({ id, title, scope, needs }));

test('1 package and member fields survive save and load', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), a = await thread(ctx), b = await thread(ctx);
    const expected = pkg([part('a', [], b.id)]);
    await edit(h, a.id, t => { t.package = expected; });
    await edit(h, b.id, t => { t.package_of = a.id; t.package_item = 'a'; });
    const fresh = await editor(ctx);
    assert.deepEqual((await fresh.thread(a.id)).package, expected);
    const member = await fresh.thread(b.id);
    assert.equal(member.package_of, a.id); assert.equal(member.package_item, 'a');
  } finally { await close(ctx); }
});

test('2 package offers reject ineligible threads', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await thread(ctx), lead = t.sessions[0].name;
    for (const change of [r => { r.package_of = 'c'; }, r => { r.parent = 'p'; }, r => { r.package = pkg(); }, r => { r.cards.push({ kind: 'approval', answered_action: 'start-building' }); }, r => { r.cards.push({ kind: 'done' }); }]) {
      await edit(h, t.id, r => { delete r.package_of; delete r.parent; delete r.package; r.cards = []; change(r); });
      const result = await card(ctx, t.id, lead, { kind: 'offer', summary: 'Parts', package: true });
      assert.equal(result.status, 422); assert.equal(result.body.detail, 'this thread cannot become a package');
    }
  } finally { await close(ctx); }
});

test('3 package offer counts are separate, limited and allow retry after refusal or retraction', async () => {
  const ctx = await setup();
  try {
    for (const firstAction of ['picked', 'retract']) {
      const t = await thread(ctx), lead = t.sessions[0].name;
      const offer = input => card(ctx, t.id, lead, { kind: 'offer', summary: 'Offer', ...input });
      const planning = await offer({}); assert.equal(planning.status, 202);
      assert.equal((await press(ctx, t.id, planning.body.id, 'picked', 'take it into planning')).status, 202);
      const first = await offer({ package: true }); assert.equal(first.status, 202);
      assert.equal((await offer({ package: true })).status, 422);
      if (firstAction === 'picked') assert.equal((await press(ctx, t.id, first.body.id, 'picked', 'keep talking first')).status, 202);
      else assert.equal((await card(ctx, t.id, lead, { kind: 'retract', card: first.body.id, note: 'Changed' })).status, 202);
      assert.equal((await offer({ package: true })).status, 202);
      assert.equal((await offer({ package: true })).status, 422);
    }
  } finally { await close(ctx); }
});

test('4 conversion rechecks eligibility at press time', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await thread(ctx), lead = t.sessions[0].name;
    const offer = await card(ctx, t.id, lead, { kind: 'offer', summary: 'Parts', package: true });
    await edit(h, t.id, r => r.cards.push({ kind: 'done' }));
    const result = await press(ctx, t.id, offer.body.id, 'picked', 'take it on as a package');
    assert.equal(result.status, 422); assert.equal(result.body.detail, 'this thread cannot become a package');
    assert.equal((await h.thread(t.id)).package, undefined);
  } finally { await close(ctx); }
});

test('5 conversion withdraws decisions and preserves the idea pin', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await thread(ctx), lead = t.sessions[0].name;
    const offer = await card(ctx, t.id, lead, { kind: 'offer', summary: 'Parts', package: true });
    await edit(h, t.id, r => { for (const kind of ['question', 'approval', 'deferred', 'progress', 'idea']) { const c = { id: kind, kind }; r.cards.push(c); if (kind !== 'question') r.pinned[kind] = c; } });
    assert.equal((await press(ctx, t.id, offer.body.id, 'picked', 'take it on as a package')).status, 202);
    const current = await h.thread(t.id);
    for (const kind of ['question', 'approval', 'deferred']) { const c = current.cards.find(c => c.id === kind); assert.ok(c.retracted_at); assert.equal(c.retracted_note, 'Became a package'); }
    assert.equal(current.pinned.deferred, undefined); assert.equal(current.pinned.progress, undefined); assert.equal(current.pinned.idea.id, 'idea');
  } finally { await close(ctx); }
});

test('6 start building is refused after conversion', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h);
    await edit(h, t.id, r => r.cards.push({ id: 'approval', kind: 'approval' }));
    const result = await press(ctx, t.id, 'approval', 'start-building');
    assert.equal(result.status, 422); assert.equal(result.body.detail, 'this thread is a package');
  } finally { await close(ctx); }
});

test('7 only the live coordinator lead may use package actions', async () => {
  const { c, hub } = fakeRoadmap();
  for (const session of ['outsider', 'old']) {
    c.sessions.push({ role: 'lead', live: false, name: 'old' });
    await assert.rejects(dispatch(hub, { calling_session: session, action: 'status' }), { status: 403, message: "only a package's coordinator may do that" });
  }
  assert.equal((await dispatch(hub, { calling_session: 'lead', action: 'status' })).rev, 1);
});

test('8 roadmap rejects invalid dependencies and changes to started items', async () => {
  const { hub } = fakeRoadmap([part('a', [], 'member'), part('b', ['a'], 'member2')]);
  const empty = fakeRoadmap();
  await assert.rejects(dispatch(empty.hub, { calling_session: 'lead', action: 'roadmap', items: [] }), { status: 422 });
  const run = items => dispatch(hub, { calling_session: 'lead', action: 'roadmap', items });
  const a = cleanItems([part('a')])[0], b = cleanItems([part('b', ['a'])])[0];
  for (const items of [[], [a, a], [a, { ...b, needs: ['unknown'] }], [{ ...a, needs: ['b'] }, b], [{ ...a, thread: 'member' }, b], [b], [{ ...a, title: 'changed' }, b], [{ ...a, scope: 'changed' }, b], [{ ...a, needs: ['b'] }, b], [a, { ...b, needs: [] }]]) {
    await assert.rejects(run(items), { status: 422 });
  }
});

test('9 roadmap save retains member links and increments revision', async () => {
  const { hub, c } = fakeRoadmap([part('a', [], 'member'), part('b')]);
  const next = cleanItems([part('a'), part('b'), part('c', ['a'])]);
  assert.deepEqual(await dispatch(hub, { calling_session: 'lead', action: 'roadmap', items: next }), { rev: 2 });
  assert.equal(c.package.items[0].thread, 'member'); assert.equal(c.package.items[2].thread, null);
});

test('10 only the current confirm button confirms a roadmap', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h), lead = t.sessions[0].name;
    const question = rev => card(ctx, t.id, lead, { kind: 'question', fits: 'Roadmap', question: 'Start?', options: [{ id: 'confirm', label: 'Start', consequence: 'Opens' }, { id: 'change', label: 'Change', consequence: 'Revise' }], leaning: 'confirm', why: 'Ready', roadmap_rev: rev });
    for (const [rev, action, value, expected] of [[0, 'picked', 'Start', null], [1, 'picked', 'Change', null], [1, 'answered', 'Start', null], [1, 'picked', 'Start', 1]]) {
      await edit(h, t.id, r => { r.package.confirmed_rev = null; });
      const q = await question(rev); assert.equal(q.status, 202);
      assert.equal((await press(ctx, t.id, q.body.id, action, value)).status, 202);
      assert.equal((await h.thread(t.id)).package.confirmed_rev, expected);
    }
  } finally { await close(ctx); }
});

test('11 opening waits for confirmation and merged prerequisites, including archived members', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), member = await thread(ctx), t = await coordinator(ctx, h, [part('a', [], member.id), part('b', ['a'])]), lead = t.sessions[0].name;
    await edit(h, member.id, r => { r.package_of = t.id; r.package_item = 'a'; });
    await edit(h, t.id, r => { r.package.confirmed_rev = null; });
    let result = await command(ctx, lead, 'open', { item: 'b' }); assert.equal(result.status, 422); assert.match(result.body.error, /confirm/);
    await edit(h, t.id, r => { r.package.confirmed_rev = 1; });
    result = await command(ctx, lead, 'open', { item: 'b' }); assert.equal(result.status, 422); assert.match(result.body.error, /a/);
    await edit(h, member.id, r => { r.archived = true; r.merge_noticed_url = 'https://example.test/pr/1'; });
    result = await command(ctx, lead, 'open', { item: 'b' }); assert.equal(result.status, 200, JSON.stringify(result.body)); assert.ok(result.body.thread);
  } finally { await close(ctx); }
});

test('12 open creates and starts a linked member with package context', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h, [part('a')]), lead = t.sessions[0].name;
    await edit(h, t.id, r => { r.title = 'Package title'; });
    const result = await command(ctx, lead, 'open', { item: 'a' }); assert.equal(result.status, 200, JSON.stringify(result.body));
    const parent = await h.thread(t.id), member = await h.thread(result.body.thread);
    assert.equal(parent.package.items[0].thread, member.id);
    assert.deepEqual([member.project, member.machine, member.parent, member.package_of, member.package_item, member.depends_on_parent], [parent.project, parent.machine, parent.id, parent.id, 'a', false]);
    assert.equal(member.sessions.length, 1); assert.equal(member.sessions[0].role, 'lead');
    const messages = [...(member.sessions[0].queue || []), ...ctx.machine.calls.filter(c => c.path.includes('/input')).map(c => ({ text: JSON.stringify(c.body) }))];
    const text = messages.map(m => m.text).join('\n');
    for (const fragment of ['[wc:context stub]', 'Package title', 'A', 'Roadmap:', lead]) assert.ok(text.includes(fragment), `${fragment}: ${text}`);
  } finally { await close(ctx); }
});

test('13 open reuses an unstarted member and refuses a member with a session', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h, [part('a')]), lead = t.sessions[0].name;
    ctx.machine.preflightOk = false;
    await command(ctx, lead, 'open', { item: 'a' });
    let parent = await h.thread(t.id), id = parent.package.items[0].thread;
    assert.ok(id); assert.equal((await h.thread(id)).sessions.length, 0);
    const before = (await h.allThreads()).length;
    ctx.machine.preflightOk = true;
    const opened = await command(ctx, lead, 'open', { item: 'a' }); assert.equal(opened.status, 200, JSON.stringify(opened.body)); assert.equal(opened.body.thread, id);
    assert.equal((await h.allThreads()).length, before); assert.equal((await h.thread(id)).sessions.length, 1);
    const again = await command(ctx, lead, 'open', { item: 'a' }); assert.equal(again.status, 422); assert.equal(again.body.error, 'already open');
  } finally { await close(ctx); }
});

test('14 failed member start recovers by ordinary restart with stub summary', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h, [part('a')]), lead = t.sessions[0].name;
    ctx.machine.startOk = false;
    const failed = await command(ctx, lead, 'open', { item: 'a' }); assert.notEqual(failed.status, 200);
    const id = (await h.thread(t.id)).package.items[0].thread, member = await h.thread(id);
    assert.equal(member.sessions.length, 1); assert.equal(member.sessions[0].live, false);
    ctx.machine.startOk = true;
    const restarted = await api(ctx, `/threads/${id}/restart`, { method: 'POST', body: {} }); assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
    const current = await h.thread(id);
    const text = [...current.sessions.flatMap(s => s.queue || []).map(q => q.text), ...ctx.machine.calls.filter(c => c.path.includes('/input')).map(c => JSON.stringify(c.body))].join('\n');
    assert.ok(text.includes('stub_summary')); assert.ok(text.includes('a scope'));
  } finally { await close(ctx); }
});

test('15 ordinary open route refuses a package member', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await thread(ctx);
    await edit(h, t.id, r => { r.package_of = 'coordinator'; r.package_item = 'a'; });
    const result = await api(ctx, `/threads/${t.id}/open`, { method: 'POST', body: {} });
    assert.equal(result.status, 409); assert.equal(result.body.detail, 'the coordinator opens this part');
  } finally { await close(ctx); }
});

test('16 stop prevents subsequent open', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h, [part('a')]), lead = t.sessions[0].name;
    assert.equal((await command(ctx, lead, 'stop')).status, 200);
    const result = await command(ctx, lead, 'open', { item: 'a' }); assert.equal(result.status, 422); assert.equal(result.body.error, 'this package was stopped');
  } finally { await close(ctx); }
});

test('17 package actions enforce membership and reserve sensitive presses for the user', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h), outside = await thread(ctx), member = await thread(ctx), lead = t.sessions[0].name;
    await edit(h, member.id, r => { r.package_of = t.id; r.package_item = 'a'; r.cards.push(...['sudo', 'reach', 'permit'].map(kind => ({ id: kind, kind }))); });
    for (const action of ['thread', 'press', 'restart', 'archive']) {
      const result = await command(ctx, lead, action, { thread: outside.id, card: 'q', press: { action: 'picked', value: 'allow' } });
      assert.equal(result.status, 403, `${action}: ${JSON.stringify(result.body)}`);
    }
    for (const kind of ['sudo', 'reach', 'permit']) {
      const result = await command(ctx, lead, 'press', { thread: member.id, card: kind, press: { action: 'picked', value: 'allow' } });
      assert.equal(result.status, 403, JSON.stringify(result.body)); assert.equal(result.body.error, 'that needs you');
    }
    await edit(h, member.id, r => { r.archived = true; });
    const result = await command(ctx, lead, 'restart', { thread: member.id }); assert.equal(result.status, 409); assert.equal(result.body.error, 'this thread is archived');
  } finally { await close(ctx); }
});

test('18 package members cannot take stub additions', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await thread(ctx), lead = t.sessions[0].name;
    const stub = await card(ctx, t.id, lead, { kind: 'stub', title: 'Part', summary: 'Scope', depends_on_parent: false }); assert.equal(stub.status, 202);
    const id = (await h.thread(t.id)).cards.find(c => c.id === stub.body.id).thread_id;
    await edit(h, id, r => { r.package_of = t.id; r.package_item = 'a'; });
    const listed = await api(ctx, '/machine/session', { method: 'POST', secret: ctx.machine.secret, body: { calling_session: lead, action: 'leads' } });
    const entry = listed.body.leads.find(e => e.thread === id); assert.ok(entry); assert.notEqual(entry.takes_additions, true);
    const result = await card(ctx, t.id, lead, { kind: 'stub', title: 'More', summary: 'Extra', depends_on_parent: false, adds_to: id });
    assert.equal(result.status, 422); assert.equal(result.body.detail, 'that stub has started; post your own stub');
  } finally { await close(ctx); }
});

test('19 dropping the last unopened part and confirming finishes and notifies', async () => {
  const { recompute } = require('../app/packages.js');
  const { hub, c, records } = fakeRoadmap([part('a', [], 'm'), part('b')]);
  records.set('m', { id: 'm', archived: true }); c.sessions[0].live = false;
  // A live coordinator is needed to save the roadmap; deliver is stubbed for its notice.
  c.sessions[0].live = true; hub.deliver = async () => {};
  assert.equal(c.package.finished_at, null);
  await dispatch(hub, { calling_session: 'lead', action: 'roadmap', items: cleanItems([part('a')]) });
  assert.equal(c.package.finished_at, null); c.package.confirmed_rev = c.package.rev;
  await recompute(hub, c);
  assert.ok(c.package.finished_at); assert.match(c.sessions[0].queue[0].text, /every part is merged or archived/);
});

test('20 merge polling notices an archived package member', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const ctx = await setup(); const oldPath = process.env.PATH;
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h), member = await thread(ctx);
    const bin = path.join(ctx.state, 'bin'); await fs.mkdir(bin); await fs.writeFile(path.join(bin, 'gh'), '#!/bin/sh\nprintf \'{"state":"MERGED"}\'\n', { mode: 0o755 }); process.env.PATH = `${bin}:${oldPath}`;
    const url = 'https://github.com/owner/repo/pull/1';
    await edit(h, member.id, r => { r.package_of = t.id; r.package_item = 'a'; r.archived = true; r.cards.push({ kind: 'done', pr_url: url }); });
    await edit(h, t.id, r => { r.package.items = [part('a', [], member.id)]; });
    assert.equal((await h.thread(member.id)).merge_noticed_url, undefined);
    await h.pollMerged();
    const saved = await h.thread(member.id); assert.equal(saved.merge_noticed_url, url); assert.ok(saved.cards.some(c => c.kind === 'merged'));
  } finally { process.env.PATH = oldPath; await close(ctx); }
});

test('21 package_done requires finish, rejects duplicates and accepts abandonment', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h), lead = t.sessions[0].name;
    await require('../app/settings.js').update(h, s => { s.assistant = 'on'; });
    const before = (await h.thread(t.id))._assistant_notices;
    const post = extra => card(ctx, t.id, lead, { kind: 'package_done', title: 'Finished', shipped: ['A'], ...extra });
    let result = await post({}); assert.equal(result.status, 422); assert.equal(result.body.detail, 'this package is not finished');
    await edit(h, t.id, r => { r.package.finished_at = '2020-01-01T00:00:00Z'; });
    result = await post({ abandoned: true }); assert.equal(result.status, 202, JSON.stringify(result.body));
    result = await post({}); assert.equal(result.status, 422); assert.equal(result.body.detail, 'already posted');
    const saved = await h.thread(t.id);
    assert.equal(saved.cards.find(c => c.kind === 'package_done').abandoned, true);
    assert.deepEqual(saved._assistant_notices, before);
  } finally { await close(ctx); }
});

test('22 coordinator archive guards running members and finished summaries, and records abandonment', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), member = await thread(ctx), t = await coordinator(ctx, h, [part('a', [], member.id), part('b')]);
    await edit(h, member.id, r => { r.package_of = t.id; r.package_item = 'a'; });
    const archive = () => api(ctx, `/threads/${t.id}/archive`, { method: 'POST', body: {} });
    let result = await archive(); assert.equal(result.status, 409); assert.match(result.body.detail, /parts are still running/);
    await edit(h, member.id, r => { r.archived = true; });
    await edit(h, t.id, r => { r.package.finished_at = '2026-01-01T00:00:00Z'; r.cards.push({ kind: 'package_done', at: '2025-01-01T00:00:00Z' }); });
    result = await archive(); assert.equal(result.status, 409); assert.match(result.body.detail, /closing summary/);
    await edit(h, t.id, r => { r.package.finished_at = null; });
    result = await archive(); assert.equal(result.status, 200, JSON.stringify(result.body));
    const saved = await h.thread(t.id); assert.equal(saved.archived, true); assert.ok(saved.package.stopped_at);
  } finally { await close(ctx); }
});

test('S10 coordinator agent payload lists roadmap items and member state', () => {
  const { buildAgents } = require('../app/agents.js');
  const coordinator = { id: 'c', title: 'Package', sessions: [{ name: 'lead', role: 'lead', live: true }], cards: [], package: { items: [{ id: 'a', title: 'First', needs: [], thread: 'm' }, { id: 'b', title: 'Second', needs: ['a'], thread: null }] } };
  const member = { id: 'm', title: 'First', lead_name: 'Ada', sessions: [], archived: true };
  const result = buildAgents([coordinator, member], { m: 'building' }).find(x => x.thread_id === 'c');
  assert.deepEqual(result.package_items, [
    { item_id: 'a', title: 'First', state: 'archived', waiting_on: null, thread_id: 'm', lead_name: 'Ada', stage: 'building', archived: true },
    { item_id: 'b', title: 'Second', state: 'waiting', waiting_on: 1, thread_id: null, lead_name: null, stage: null, archived: false },
  ]);
});

test('away outcomes and ownership drive prerequisites', () => {
  const c = { package: pkg([part('a', [], 'm'), part('b', ['a'])]) }, map = new Map();
  assert.deepEqual(itemStates(c, map).map(i => [i.state, i.owned]), [['away', false], ['waiting', false]]);
  map.set('m', { handed_off: true, merge_noticed_url: 'local' });
  assert.equal(itemStates(c, map)[0].state, 'away');
  c.package.items[0].archived = true;
  assert.equal(itemStates(c, map)[0].state, 'archived');
  c.package.items[0].merged_url = 'url';
  assert.deepEqual(itemStates(c, map).map(i => i.state), ['merged', 'not_started']);
  map.set('m', { archived: false });
  assert.deepEqual([itemStates(c, map)[0].state, itemStates(c, map)[0].owned], ['open', true]);
});

test('roadmap preserves carried outcomes and recompute saves without a lead', async () => {
  const a = { ...part('a', [], 'm'), merged_url: 'url', archived: true };
  const { c, hub } = fakeRoadmap([a]);
  await dispatch(hub, { calling_session: 'lead', action: 'roadmap', items: cleanItems([a]) });
  assert.equal(c.package.items[0].merged_url, 'url'); assert.equal(c.package.items[0].archived, true);
  c.package.confirmed_rev = c.package.rev; c.sessions = [];
  let saved = null; hub.save = async t => { saved = structuredClone(t); };
  await require('../app/packages.js').recompute(hub, c);
  assert.ok(saved.package.finished_at);
});

test('away actions and mismatched member links are refused', async () => {
  const { c, hub, records } = fakeRoadmap([part('a', [], 'm')]);
  for (const action of ['thread', 'press', 'restart', 'archive']) await assert.rejects(dispatch(hub, { calling_session: 'lead', action, thread: 'm' }), { message: 'that part is on another machine' });
  await assert.rejects(dispatch(hub, { calling_session: 'lead', action: 'open', item: 'a' }), { message: 'that part is on another machine' });
  for (const [package_of, package_item] of [['other', 'a'], ['c', 'other']]) {
    records.set('m', { id: 'm', package_of, package_item, cards: [], sessions: [] });
    await assert.rejects(dispatch(hub, { calling_session: 'lead', action: 'open', item: 'a' }), { message: 'that thread is not a member of this package' });
  }
  assert.equal((await dispatch(hub, { calling_session: 'lead', action: 'status' })).items[0].owned, true);
});

test('handed-off members and coordinators send no member events', async () => {
  const { c, hub, records } = fakeRoadmap([part('a', [], 'm')]);
  const member = { id: 'm', title: 'Part', package_of: 'c', handed_off: true }; records.set('m', member);
  await require('../app/packages.js').memberEvent(hub, 'm', 'merged');
  assert.equal(member.package_noticed, undefined); assert.equal(c.sessions[0].queue.length, 0);
  member.handed_off = false; c.handed_off = true;
  await require('../app/packages.js').memberEvent(hub, 'm', 'merged');
  assert.equal(member.package_noticed, undefined); assert.equal(c.sessions[0].queue.length, 0);
});

test('away merge polling records and announces the last part; unknown repository skips gh', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const ctx = await setup(), oldPath = process.env.PATH;
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h, [part('a', [], 'abc')]);
    const bin = path.join(ctx.state, 'bin'), marker = path.join(ctx.state, 'called'); await fs.mkdir(bin);
    await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\necho "$*" >> '${marker}'\nprintf '[{"url":"https://github.com/o/r/pull/1"}]'\n`, { mode: 0o755 }); process.env.PATH = `${bin}:${oldPath}`;
    await h.pollMerged(); await assert.rejects(fs.stat(marker));
    await edit(h, t.id, r => { r.package.repository = 'github.com/o/r'; });
    await h.pollMerged();
    const saved = await h.thread(t.id); assert.equal(saved.package.items[0].merged_url, 'https://github.com/o/r/pull/1'); assert.ok(saved.package.finished_at);
    assert.match(saved.sessions[0].queue.map(q => q.text).join('\n'), /A merged/);
    assert.match(await fs.readFile(marker, 'utf8'), /pr list --repo o\/r --head wc\/abc --state merged --json url/);
  } finally { process.env.PATH = oldPath; await close(ctx); }
});

test('carried merge allows opening a dependent part', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h, [{ ...part('a', [], 'missing'), merged_url: 'url' }, part('b', ['a'])]);
    const result = await command(ctx, t.sessions[0].name, 'open', { item: 'b' }); assert.equal(result.status, 200, JSON.stringify(result.body));
  } finally { await close(ctx); }
});

test('coordinator archive ignores away parts and stamps archive time', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), member = await thread(ctx), t = await coordinator(ctx, h, [part('a', [], member.id)]);
    await edit(h, member.id, r => { r.package_of = t.id; r.package_item = 'a'; });
    const archive = () => api(ctx, `/threads/${t.id}/archive`, { method: 'POST', body: {} });
    assert.equal((await archive()).status, 409);
    await edit(h, member.id, r => { r.handed_off = true; });
    assert.equal((await archive()).status, 200); assert.ok((await h.thread(t.id)).archived_at);
  } finally { await close(ctx); }
});

test('imported member lead receives package context', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await thread(ctx);
    await edit(h, t.id, r => { r.sessions = []; r.imported = { at: new Date().toISOString(), stage: 'planning', history: [] }; r.package_of = 'c'; r.package_of_info = { title: 'Big', item_title: 'Small', scope: 'Build it' }; });
    const result = await api(ctx, `/threads/${t.id}/restart`, { method: 'POST', body: {} }); assert.equal(result.status, 201, JSON.stringify(result.body));
    const current = await h.thread(t.id);
    const text = [...current.sessions.flatMap(s => s.queue || []).map(q => q.text), ...ctx.machine.calls.filter(c => c.path.includes('/input')).map(c => JSON.stringify(c.body))].join('\n');
    assert.match(text, /Part of package Big; your part: Small — Build it/);
  } finally { await close(ctx); }
});

test('multi-repo merge completes a previously noticed package only after all PRs merge', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const ctx = await setup(), oldPath = process.env.PATH;
  try {
    const h = await editor(ctx), c = await coordinator(ctx, h), m = await thread(ctx);
    const bin = path.join(ctx.state, 'merge-bin'), flag = path.join(ctx.state, 'all-merged'); await fs.mkdir(bin);
    await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\nif [ "$3" = 'https://github.com/o/b/pull/2' ] && [ ! -f '${flag}' ]; then printf '{"state":"OPEN"}'; else printf '{"state":"MERGED"}'; fi\n`, { mode: 0o755 });
    process.env.PATH = `${bin}:${oldPath}`;
    const prs = [{ repo: 'a', pr_url: 'https://github.com/o/a/pull/1' }, { repo: 'b', pr_url: 'https://github.com/o/b/pull/2' }];
    await edit(h, m.id, t => { t.package_of = c.id; t.package_item = 'a'; t.package_noticed = { merged: '2020-01-01' }; t.multi_repo = { primary: 'a', repos: [{ alias: 'a', path: '/a' }, { alias: 'b', path: '/b' }] }; t.cards.push({ kind: 'done', head: 'abc', prs }); });
    await edit(h, c.id, t => { t.package.items = [part('a', [], m.id)]; t.sessions[0].live = false; t.sessions[0].queue = []; });
    await h.pollMerged();
    assert.equal((await h.thread(m.id)).package_noticed.merged, '2020-01-01');
    assert.equal((await h.thread(c.id)).package.finished_at, null);
    await fs.writeFile(flag, ''); await h.pollMerged();
    assert.notEqual((await h.thread(m.id)).package_noticed.merged, '2020-01-01');
    const saved = await h.thread(c.id); assert.ok(saved.package.finished_at);
    assert.equal(saved.sessions[0].queue.filter(q => q.text.endsWith(' merged')).length, 1);
  } finally { process.env.PATH = oldPath; await close(ctx); }
});

test('package status uses accepted done boundaries and canonical stages', async () => {
  const { c, records, hub } = fakeRoadmap([part('a', [], 'm')]);
  const m = { id: 'm', sessions: [], cards: [{ kind: 'done', retracted_at: '2026-01-01' }], pinned: {} }; records.set('m', m);
  const status = async () => (await dispatch(hub, { calling_session: 'lead', action: 'status' })).items[0].stage;
  assert.equal(await status(), null);
  m.cards = [{ kind: 'done', created_at: '2020-01-01', pr_url: 'https://example.com' }]; m.imported = { at: '2021-01-01' };
  assert.equal(await status(), null);
  m.imported = null; m.cards = []; m.pinned.progress = { kind: 'progress', stage: 'verify', phase: 'clean' };
  assert.equal(await status(), 'verified');
  m.cards = [{ kind: 'done', pr_url: 'https://github.com/o/r/pull/1' }]; m.merge_noticed_url = 'https://github.com/o/r/pull/1';
  assert.equal(await status(), 'merged');
});
