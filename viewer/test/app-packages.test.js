'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { itemStates } = require('../app/packages.js');
const { Hub } = require('../app/hub.js');
const { api, card, event, sharedSetup, thread } = require('./helpers/app.js');
const { finishedRound } = require('./helpers/finished-round.js');
const { setup, close } = sharedSetup();
test('roadmap states follow merged prerequisites and archived members', () => {
  const coordinator = { package: { items: [{ id: 'a', title: 'A', scope: 'A scope', needs: [], thread: 'one' }, { id: 'b', title: 'B', scope: 'B scope', needs: ['a'], thread: null }] } };
  const members = new Map([['one', { archived: true }]]);
  assert.deepEqual(itemStates(coordinator, members).map(i => [i.state, i.waiting_on]), [['archived', null], ['waiting', 1]]);
  const url = 'https://github.com/o/r/pull/1';
  members.set('one', {
    archived: true,
    cards: [{ id: 'done-1', kind: 'done', pr_url: url, head: 'h1', created_at: '2026-01-01T00:00:00Z' }],
    _completion_evidence: { 'done:done-1': { snapshot: { identity: 'done:done-1', source: 'done', at: Date.parse('2026-01-01T00:00:00Z'), prs: [{ pr_url: url, head: 'h1' }], usable: true }, merged: true } },
  });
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
    const firstUrl = 'https://github.com/o/r/pull/1';
    await hub.withThread(opened.body.thread, async () => {
      const member = await hub.thread(opened.body.thread);
      member.cards.push({ id: 'done-1', kind: 'done', pr_url: firstUrl, head: 'h1', created_at: '2026-01-01T00:00:00Z' });
      require('../app/completion-merges.js').record(member, require('../app/completion-merges.js').canonical(member), [{ pr_url: firstUrl, state: 'MERGED', head: 'h1' }]);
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
  const ctx = await setup();
  try {
    const h = await editor(ctx), member = await thread(ctx);
    const c = await savedPackage(ctx, h, [part('a', [], member.id)], { a: r => { r.archived = true; } });
    let saved = await h.thread(c.id);
    assert.ok(saved.package.finished_at);
    assert.equal(saved.sessions[0].queue.length, 1);
    await edit(h, c.id, r => { r.package.rev++; r.package.items.push(part('b')); });
    await settle(h);
    assert.equal((await h.thread(c.id)).package.finished_at, null);
    await edit(h, c.id, r => { r.package.items.pop(); r.package.confirmed_rev = r.package.rev; });
    await settle(h);
    saved = await h.thread(c.id);
    assert.ok(saved.package.finished_at);
    assert.equal(saved.sessions[0].queue.length, 2);
  } finally { await close(ctx); }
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
  const coordinator = { id: 'c', sessions: [lead], package: { rev: 1, confirmed_rev: null, items: [part('a', [], 'm')] } };
  const member = { id: 'm', package_of: 'c', package_item: 'a', title: 'Member', package_noticed: {} };
  const records = new Map([['c', coordinator], ['m', member]]);
  const hub = { thread: async id => records.get(id), allThreads: async () => [...records.values()], save: async () => {}, withThread: async (id, fn) => fn(), updateThread: async (id, fn) => fn(records.get(id)) };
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
// Out-of-band edits go through a second Hub with no shared locks, so each one first waits for the server's
// own reconciliation to settle and then for the marks the edit itself saved, never overlapping a background write.
async function edit(h, id, fn) { await settle(h); const t = await h.thread(id); fn(t); await h.save(t); await settle(h); return t; }
// The same edit, leaving the saved reconciliation marks unprocessed (for restart and recovery cases).
async function editHold(h, id, fn) { await settle(h); const t = await h.thread(id); fn(t); await saveHeld(h, t); return t; }
async function saveHeld(h, t) { const hook = h.state.afterThreadWrite; h.state.afterThreadWrite = null; try { return await h.save(t); } finally { h.state.afterThreadWrite = hook; } }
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
  const hub = {
    allThreads: async () => [...records.values()],
    thread: async id => structuredClone(records.get(id)),
    withThread: async (_id, fn) => fn(),
    save: async () => {},
    updateThread: async (id, fn, options) => {
      const current = records.get(id);
      const result = await fn(current);
      if (options?.beforeCommit) {
        const next = structuredClone(current);
        if (await options.beforeCommit(next, current) !== false) Object.assign(current, next);
      }
      return result;
    },
  };
  return { c, records, hub };
}
const cleanItems = items => items.map(({ id, title, scope, needs }) => ({ id, title, scope, needs }));
// Waits (with a deadline) until the saved reconciliation marks of every thread are processed, so a test
// edits and asserts on the settled saved state rather than racing the hub's background recompute.
async function settle(h, ms = 8000) {
  const deadline = Date.now() + ms;
  for (;;) {
    await Promise.all([...h.reconcilePromises]);
    const threads = await h.allThreads();
    const activePackages = new Set(threads.filter(t => t.package && !t.archived && !t.handed_off).map(t => t.id));
    const pending = threads.filter(t => t._package_reconcile?.pending
      && activePackages.has(t.package ? t.id : t._package_reconcile.coordinator));
    if (!pending.length && !h.reconcileScheduled?.size) return;
    if (Date.now() > deadline) assert.fail(`reconciliation still pending for ${pending.map(t => t.id)}`);
    await new Promise(resolve => setTimeout(resolve, 15));
  }
}
// A real saved package: members are archived (or carry the given edit) and linked to the roadmap items.
async function savedPackage(ctx, h, items, memberEdits = {}) {
  const c = await coordinator(ctx, h, items);
  await edit(h, c.id, r => { r.sessions[0].live = false; r.sessions[0].queue = []; });
  for (const item of items) {
    if (!item.thread) continue;
    await edit(h, item.thread, r => { r.package_of = c.id; r.package_item = item.id; (memberEdits[item.id] || (() => {}))(r); });
  }
  await settle(h);
  return c;
}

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
    for (const change of [r => { r.package_of = 'c'; }, r => { r.parent = 'p'; }, r => { r.package = pkg(); }, r => { r.cards.push({ kind: 'approval', answered_action: 'start-building' }); }, r => { r.cards.push({ kind: 'done' }); },
      r => { r.cards.push({ id: 'd', kind: 'done' }, { id: 'round-2', kind: 'round', n: 2 }); r.round = { n: 2, card: 'round-2' }; },
      // Round 1 shipped on another machine, so its Done is only in the import.
      r => { const { cards, round, rounds, imported } = finishedRound({ imported: true }); Object.assign(r, { round, rounds, imported, cards: cards.filter(c => !['approval', 'done'].includes(c.kind)) }); }]) {
      await edit(h, t.id, r => { delete r.package_of; delete r.parent; delete r.package; delete r.round; delete r.rounds; delete r.imported; r.cards = []; change(r); });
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
      assert.equal((await h.thread(t.id)).package.confirmed_rev, expected, `${action} ${value} rev ${rev}`);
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
    const prUrl = 'https://github.com/o/r/pull/1';
    await edit(h, member.id, r => {
      r.archived = true;
      r.cards.push({ id: 'done-1', kind: 'done', pr_url: prUrl, head: 'h1', created_at: '2026-01-01T00:00:00Z' });
      require('../app/completion-merges.js').record(r, require('../app/completion-merges.js').canonical(r), [{ pr_url: prUrl, state: 'MERGED', head: 'h1' }]);
    });
    result = await command(ctx, lead, 'open', { item: 'b' }); assert.equal(result.status, 200, JSON.stringify(result.body)); assert.ok(result.body.thread);
  } finally { await close(ctx); }
});

test('12 open creates and starts a linked member with package context', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h, [part('a')]), lead = t.sessions[0].name;
    await edit(h, t.id, r => { r.title = 'Package title'; r.slug = 'package-plan'; r.branch = `wc/readable/${r.id}`; });
    const result = await command(ctx, lead, 'open', { item: 'a' }); assert.equal(result.status, 200, JSON.stringify(result.body));
    const parent = await h.thread(t.id), member = await h.thread(result.body.thread);
    assert.equal(parent.package.items[0].thread, member.id);
    assert.deepEqual([member.project, member.machine, member.parent, member.package_of, member.package_item, member.depends_on_parent], [parent.project, parent.machine, parent.id, parent.id, 'a', false]);
    assert.equal(member.sessions.length, 1); assert.equal(member.sessions[0].role, 'lead');
    const messages = [...(member.sessions[0].queue || []), ...ctx.machine.calls.filter(c => c.path.includes('/input')).map(c => ({ text: JSON.stringify(c.body) }))];
    const text = messages.map(m => m.text).join('\n');
    for (const fragment of ['[wc:context stub]', 'Package title', 'A', 'Roadmap:', lead, `git show wc/readable/${t.id}:docs/plans/package-plan/`]) assert.ok(text.includes(fragment), `${fragment}: ${text}`);
  } finally { await close(ctx); }
});

test('13 open reuses an unstarted member and refuses a member with a session', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h, [part('a')]), lead = t.sessions[0].name;
    ctx.machine.preflightOk = false;
    await command(ctx, lead, 'open', { item: 'a' });
    let parent = await h.thread(t.id), id = parent.package.items[0].thread;
    assert.ok(id); assert.deepEqual((await h.thread(id)).sessions.map(s => [s.role, s.live, s.status]), [['lead', false, 'failed']]);
    const before = (await h.allThreads()).length;
    ctx.machine.preflightOk = true;
    const opened = await command(ctx, lead, 'open', { item: 'a' }); assert.equal(opened.status, 200, JSON.stringify(opened.body)); assert.equal(opened.body.thread, id);
    assert.equal((await h.allThreads()).length, before);
    assert.deepEqual((await h.thread(id)).sessions.map(s => s.live), [false, true]);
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
    // The kept first message carries the request, so the restart context names it as history.
    assert.ok(text.includes('stub_history')); assert.ok(text.includes('first_message_unsent')); assert.ok(text.includes('a scope'));
    const name = restarted.body.name;
    for (const deadline = Date.now() + 5000; Date.now() < deadline;) {
      if (!(await h.thread(id)).sessions.find(s => s.name === name).queue?.length) break;
      await event(ctx, id, name, 'turn-ended');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    const requests = ctx.machine.sessions.get(name).submits.filter(value => value.startsWith('[wc:context stub]'));
    assert.equal(requests.length, 1); assert.ok(requests[0].includes('a scope'));
  } finally { await close(ctx); }
});

test('opening a part again after its first start failed restarts it and delivers its message once', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), t = await coordinator(ctx, h, [part('a')]), lead = t.sessions[0].name;
    ctx.machine.startOk = false;
    const failed = await command(ctx, lead, 'open', { item: 'a' });
    assert.notEqual(failed.status, 200); assert.ok(failed.body.error);
    const id = (await h.thread(t.id)).package.items[0].thread;
    const again = await command(ctx, lead, 'open', { item: 'a' });
    assert.notEqual(again.status, 200, 'a second failure is still an error answer');
    ctx.machine.startOk = true;
    const opened = await command(ctx, lead, 'open', { item: 'a' });
    assert.equal(opened.status, 200, JSON.stringify(opened.body)); assert.deepEqual(opened.body, { thread: id });
    let current;
    const texts = () => (ctx.machine.sessions.get(current.sessions.find(s => s.live).name).submits || []).filter(text => text.startsWith('[wc:context stub]'));
    for (const deadline = Date.now() + 5000; Date.now() < deadline;) {
      current = await h.thread(id);
      const live = current.sessions.find(s => s.live);
      if (live && !live.queue?.length) break;
      if (live) await event(ctx, id, live.name, 'turn-ended');
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(current.sessions.filter(s => s.live).length, 1);
    assert.equal(texts().length, 1, JSON.stringify(texts()));
    const refused = await command(ctx, lead, 'open', { item: 'a' });
    assert.deepEqual([refused.status, refused.body.error], [422, 'already open']);
    // A lead that started once is not a failed first start, even after it ended.
    await edit(h, id, r => { for (const s of r.sessions) s.live = false; });
    const ended = await command(ctx, lead, 'open', { item: 'a' });
    assert.deepEqual([ended.status, ended.body.error], [422, 'already open']);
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
    await edit(h, t.id, r => { r.package.items = [part('a', [], member.id)]; });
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
  const ctx = await setup();
  try {
    const h = await editor(ctx), member = await thread(ctx);
    const c = await savedPackage(ctx, h, [part('a', [], member.id), part('b')], { a: r => { r.archived = true; } });
    const lead = (await h.thread(c.id)).sessions[0].name;
    await edit(h, c.id, r => { r.sessions[0].live = true; });
    assert.equal((await h.thread(c.id)).package.finished_at, null);
    // A live coordinator is needed to save the roadmap.
    assert.equal((await command(ctx, lead, 'roadmap', { items: cleanItems([part('a', [], member.id)]) })).status, 200);
    assert.equal((await h.thread(c.id)).package.finished_at, null);
    await edit(h, c.id, r => { r.package.confirmed_rev = r.package.rev; r.sessions[0].live = false; });
    await settle(h);
    const saved = await h.thread(c.id);
    assert.ok(saved.package.finished_at);
    assert.match(saved.sessions[0].queue.map(q => q.text).join('\n'), /every part is merged or archived/);
  } finally { await close(ctx); }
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
    const h = await editor(ctx), member = await thread(ctx);
    const t = await coordinator(ctx, h, [part('a', [], member.id)]), lead = t.sessions[0].name;
    await require('../app/settings.js').update(h, s => { s.assistant = 'on'; });
    const post = extra => card(ctx, t.id, lead, { kind: 'package_done', title: 'Finished', shipped: ['A'], ...extra });
    assert.equal((await post({ finished_at: '2020-01-01T00:00:00Z' })).status, 422);
    assert.equal((await command(ctx, lead, 'stop')).status, 200);
    await edit(h, member.id, r => { r.package_of = t.id; r.package_item = 'a'; r.archived = true; });
    const finished_at = (await command(ctx, lead, 'status')).body.finished_at;
    assert.ok(finished_at);
    const before = (await h.thread(t.id))._assistant_notices;
    assert.equal((await post({ abandoned: true })).status, 422);
    const posted = await post({ abandoned: true, finished_at });
    assert.equal(posted.status, 202, JSON.stringify(posted.body));
    const duplicate = await post({ finished_at });
    assert.equal(duplicate.status, 422);
    assert.equal(duplicate.body.detail, 'already posted');
    const saved = await h.thread(t.id);
    assert.equal(saved.cards.find(c => c.kind === 'package_done').abandoned, true);
    assert.deepEqual(saved._assistant_notices, before);
  } finally { await close(ctx); }
});

test('22 coordinator archive guards running members and finished summaries, and records abandonment', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx), member = await thread(ctx);
    const t = await coordinator(ctx, h, [part('a', [], member.id)]), lead = t.sessions[0].name;
    await edit(h, member.id, r => { r.package_of = t.id; r.package_item = 'a'; });
    const archive = id => api(ctx, `/threads/${id}/archive`, { method: 'POST', body: {} });
    let result = await archive(t.id);
    assert.equal(result.status, 409);
    assert.match(result.body.detail, /parts are still running/);
    await edit(h, member.id, r => { r.archived = true; });
    result = await archive(t.id);
    assert.equal(result.status, 409);
    assert.match(result.body.detail, /closing summary/);
    const finished_at = (await command(ctx, lead, 'status')).body.finished_at;
    assert.equal((await card(ctx, t.id, lead, { kind: 'package_done', title: 'Done', shipped: ['A'], finished_at })).status, 202);
    assert.equal((await archive(t.id)).status, 200);
    const unfinished = await coordinator(ctx, h, [part('unopened')]);
    assert.equal((await archive(unfinished.id)).status, 200);
    const saved = await h.thread(unfinished.id);
    assert.equal(saved.archived, true);
    assert.ok(saved.package.stopped_at);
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
  const ctx = await setup();
  try {
    const h = await editor(ctx);
    const a = { ...part('a', [], 'away-thread'), merged_url: 'url', archived: true };
    const c = await coordinator(ctx, h, [a]);
    const lead = c.sessions[0].name;
    assert.equal((await command(ctx, lead, 'roadmap', { items: cleanItems([a]) })).status, 200);
    let saved = await h.thread(c.id);
    assert.equal(saved.package.items[0].merged_url, 'url'); assert.equal(saved.package.items[0].archived, true);
    await edit(h, c.id, r => { r.package.confirmed_rev = r.package.rev; r.sessions = []; });
    await settle(h);
    saved = await h.thread(c.id);
    assert.ok(saved.package.finished_at);
  } finally { await close(ctx); }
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

test('away merge polling finds both branch forms with one bounded query', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const ctx = await setup(), oldPath = process.env.PATH;
  try {
    const h = await editor(ctx), ids = ['aaaaaaaaaaaa', 'bbbbbbbbbbbb', 'cccccccccccc'];
    const t = await coordinator(ctx, h, ids.map((id, n) => part(String(n), [], id)));
    const bin = path.join(ctx.state, 'bin'), marker = path.join(ctx.state, 'called'); await fs.mkdir(bin);
    await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\necho "$*" >> '${marker}'\nprintf '[{"url":"wrong","headRefName":"wc/named/dddddddddddd"},{"url":"one","headRefName":"wc/aaaaaaaaaaaa"},{"url":"two","headRefName":"wc/named/bbbbbbbbbbbb"}]'\n`, { mode: 0o755 }); process.env.PATH = `${bin}:${oldPath}`;
    await h.pollMerged(); await assert.rejects(fs.stat(marker));
    await edit(h, t.id, r => { r.package.repository = 'github.com/o/r'; r.package.created_at = '2026-01-02T03:04:05Z'; });
    await h.pollMerged();
    const saved = await h.thread(t.id);
    assert.deepEqual(saved.package.items.map(i => i.merged_url || null), ['one', 'two', null]);
    assert.equal(await fs.readFile(marker, 'utf8'), 'pr list --repo o/r --state merged --search merged:>=2026-01-02 --limit 1000 --json url,headRefName\n');
    await fs.unlink(marker);
    await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\necho "$*" >> '${marker}'\nprintf '[{"url":"finished","headRefName":"wc/cccccccccccc"}]'\n`, { mode: 0o755 });
    await h.pollMerged();
    const finished = await h.thread(t.id);
    assert.ok(finished.package.finished_at);
    assert.ok(finished.sessions[0].queue.some(q => q.text.endsWith(' merged')));
    await fs.unlink(marker);
    await h.pollMerged(); await assert.rejects(fs.stat(marker));
    await edit(h, t.id, r => { r.package.items[2].merged_url = null; delete r.package.created_at; r.created_at = '2025-03-04T12:00:00Z'; });
    await h.pollMerged();
    assert.equal(await fs.readFile(marker, 'utf8'), 'pr list --repo o/r --state merged --search merged:>=2025-03-04 --limit 1000 --json url,headRefName\n');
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


const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeDir, startServer } = require('./helpers/server.js');
const { startMachine } = require('./helpers/app-machine.js');

const SHA1 = '1'.repeat(40);
const SHA2 = '2'.repeat(40);
const SHA3 = '3'.repeat(40);
const PR1 = 'https://github.com/o/r/pull/1';
const PR2 = 'https://github.com/o/r/pull/2';
const PR_A = 'https://github.com/o/a/pull/1';
const PR_B = 'https://github.com/o/b/pull/2';

async function setupWithProxy(intercept) {
  const state = await makeDir('app-pkg-proxy-');
  const bin = path.join(state, 'bin');
  const ghReply = path.join(state, 'gh-reply.sh');
  await fs.mkdir(bin, { recursive: true });
  await fs.writeFile(ghReply, `printf '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"","baseRefName":"main","headRefOid":"${SHA1}","statusCheckRollup":[]}'\n`, { mode: 0o755 });
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\nexec sh "${ghReply}" "$@"\n`, { mode: 0o755 });
  const models = path.join(state, 'models');
  const modelsCache = path.join(state, 'models-cache.json');
  await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
  const machine = await startMachine();
  const proxy = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://machine.test');
    if (url.pathname === '/v1/threads/changed-repos') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ changed: [] }));
    }
    if (intercept) {
      const handled = await intercept({ req, res, url, body: body.length ? JSON.parse(body.toString('utf8')) : {}, machine });
      if (handled === true) return;
    }
    const fwd = http.request({ hostname: '127.0.0.1', port: machine.port, path: req.url, method: req.method, headers: req.headers }, up => {
      res.writeHead(up.statusCode, up.headers);
      up.pipe(res);
    });
    fwd.end(body);
  });
  await new Promise((resolve, reject) => { proxy.once('error', reject); proxy.listen(0, '127.0.0.1', resolve); });
  const proxyPort = proxy.address().port;
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: proxyPort, secret: machine.secret },
  }));
  const server = await startServer({ stateDir: state, env: { PATH: `${bin}:${process.env.PATH}`, WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
  const ctx = {
    machine, proxy, server, state, models, modelsCache, bin,
    setGh: (scriptBody) => fs.writeFile(ghReply, `${scriptBody}\n`, { mode: 0o755 }),
  };
  return ctx;
}

async function closeProxy(ctx) {
  await ctx.server.stop();
  await new Promise(resolve => ctx.proxy.close(resolve));
  await ctx.machine.stop();
}

async function createConfirmedPackage(ctx, items = [part('a')]) {
  const t = await thread(ctx, { message: 'Package' });
  const lead = t.sessions[0].name;
  const offer = await card(ctx, t.id, lead, { kind: 'offer', summary: 'Parts', package: true });
  assert.equal(offer.status, 202);
  assert.equal((await press(ctx, t.id, offer.body.id, 'picked', 'take it on as a package')).status, 202);
  const rm = await command(ctx, lead, 'roadmap', { items: cleanItems(items) });
  assert.equal(rm.status, 200);
  const q = await card(ctx, t.id, lead, {
    kind: 'question', fits: 'Roadmap', question: 'Start?',
    options: [{ id: 'confirm', label: 'Start', consequence: 'Opens' }, { id: 'change', label: 'Change', consequence: 'Revise' }],
    leaning: 'confirm', why: 'Ready', roadmap_rev: rm.body.rev,
  });
  assert.equal(q.status, 202);
  assert.equal((await press(ctx, t.id, q.body.id, 'picked', 'Start')).status, 202);
  return { coord: t, lead };
}

test('Archive warnings drop an away package member in full and compact chat with a prior ETag', async () => {
  const ctx = await setup();
  try {
    const { coord, lead } = await createConfirmedPackage(ctx);
    const memberId = (await command(ctx, lead, 'open', { item: 'a' })).body.thread;
    const hub = await editor(ctx);
    const check = async (compact, etag) => {
      const url = new URL(`${ctx.server.url}/api/threads/${coord.id}/chat`);
      url.searchParams.set('token', ctx.server.token);
      if (compact) url.searchParams.set('compact', '1');
      const response = await fetch(url, { headers: etag ? { 'if-none-match': etag } : {}, signal: AbortSignal.timeout(5000) });
      assert.equal(response.status, 200);
      return { tag: response.headers.get('etag'), warnings: (await response.json()).thread.archive_warnings };
    };
    const before = await Promise.all([check(false), check(true)]);
    for (const sample of before) {
      assert.ok(sample.tag);
      assert.ok(sample.warnings.some(warning => /1 package part is still open/.test(warning)));
    }
    const member = await hub.thread(memberId);
    member.handed_off = { head: SHA1, at: new Date().toISOString() };
    await hub.save(member);
    for (const sample of await Promise.all([check(false, before[0].tag), check(true, before[1].tag)])) {
      assert.ok(!sample.warnings.some(warning => /package part.*still open/.test(warning)));
      assert.ok(sample.warnings.some(warning => /no closing summary/.test(warning)));
    }
  } finally { await close(ctx); }
});

test('a stopped package member with unsettled ownership warns accurately and cannot finish from carried merge evidence', async () => {
  const ctx = await setup();
  try {
    const { coord, lead } = await createConfirmedPackage(ctx);
    const memberId = (await command(ctx, lead, 'open', { item: 'a' })).body.thread;
    const h = await editor(ctx);
    const packages = require('../app/packages.js');
    const archive = require('../app/archive-confirmed.js');
    const handoff = require('../app/handoff.js');
    await edit(h, memberId, member => {
      member._archive_incarnation = archive.incarnationOf(member);
      member.archived = true;
      member.archived_at = new Date().toISOString();
      member._archive_operation = { operation_id: 'stopped-archive', incarnation: member._archive_incarnation, rev: 2, stopped: true, complete: false };
      member.sessions.forEach(session => { session.live = false; });
      member._handoff_exports = { export: { id: 'export', head: SHA1, file: 'export.json' } };
    });
    await seedMerged(h, memberId);
    await edit(h, coord.id, coordinator => { coordinator.package.items[0].merged_url = PR1; });
    for (const compact of ['', '?compact=1']) {
      const result = await api(ctx, `/threads/${coord.id}/chat${compact}`);
      const warnings = result.body.thread.archive_warnings;
      assert.ok(warnings.some(warning => /has stopped and is waiting for handoff ownership/.test(warning)), warnings);
      assert.ok(!warnings.some(warning => /keep running/.test(warning)), warnings);
    }
    const status = () => command(ctx, lead, 'status');
    assert.equal((await status()).body.items[0].state, 'open');
    await edit(h, memberId, member => { member.handed_off = { head: SHA1, at: new Date().toISOString() }; });
    await packages.reconcileCoordinator(h, coord.id);
    const held = (await status()).body;
    assert.equal(held.items[0].state, 'open');
    assert.equal(held.finished_at, null);
    assert.equal((await h.thread(coord.id)).package.finished_at, null);
    await handoff.retireExports(h, memberId, ['export']);
    await packages.reconcileCoordinator(h, coord.id);
    const settled = (await status()).body;
    assert.equal(settled.items[0].state, 'merged');
    assert.ok(settled.finished_at);
  } finally { await close(ctx); }
});

async function withGh(dir, scriptBody, fn) {
  const oldPath = process.env.PATH;
  const bin = path.join(dir, `gh-bin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  await fs.mkdir(bin, { recursive: true });
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\n${scriptBody}\n`, { mode: 0o755 });
  process.env.PATH = `${bin}:${oldPath}`;
  try { return await fn(); } finally { process.env.PATH = oldPath; }
}

async function postDone(ctx, threadId, session, extra = {}) {
  return card(ctx, threadId, session, {
    kind: 'done', title: 'Done', can_do: ['Works'], left_as_is: [],
    pr_url: PR1, head: SHA1, verification: 'skip', ...extra,
  });
}

function gate() {
  let release;
  const promise = new Promise(resolve => { release = resolve; });
  return { promise, release };
}

async function atBarrier(entered, operation, label) {
  let timeout;
  try {
    await Promise.race([
      entered.promise,
      operation.then(() => { throw new Error(`Operation completed before ${label}`); }),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${label}`)), 5000);
      }),
    ]);
  } finally { clearTimeout(timeout); }
}

function progressPayload(member) {
  return {
    thread_id: member.id, session: member.sessions[0].name,
    kind: 'progress', stage: 'build', done: 0, total: 1, machines: ['hub'], choice_waiting: false,
  };
}

function retractPayload(member, cardId) {
  return { thread_id: member.id, session: member.sessions[0].name, kind: 'retract', card: cardId, note: 'Withdraw reopened work' };
}

async function recoveryFixture({ finish = true, dependent = false, merged = true } = {}) {
  const h = new Hub({ stateDir: await makeDir('package-reconcile-') });
  await h.state.init();
  await h.state.saveSettings({ assistant: 'on' });
  h.state.afterThreadWrite = null;
  const pkgModule = require('../app/packages.js');
  const coordinator = {
    id: 'coordinator', title: 'Package', machine: 'hub', project: '/tmp/project', cards: [],
    sessions: [{ name: 'coordinator-lead', role: 'lead', live: false, queue: [] }],
    package: pkg([part('a', [], 'member'), ...(dependent ? [part('b', ['a'])] : [])]),
  };
  const member = {
    id: 'member', title: 'Member', machine: 'hub', project: '/tmp/project', package_of: coordinator.id, package_item: 'a',
    sessions: [{ name: 'member-lead', role: 'lead', live: true }],
    cards: [{ id: 'done', kind: 'done', pr_url: PR1, head: SHA1, at: '2026-01-01T00:00:00.000Z' }],
    pinned: {},
  };
  const completion = require('../app/completion-merges.js');
  if (merged) completion.record(member, completion.canonical(member), [{ pr_url: PR1, state: 'MERGED', head: SHA1 }]);
  await h.save(coordinator);
  await h.save(member);
  if (finish) await pkgModule.reconcileCoordinator(h, coordinator.id);
  return { h, coordinator, member, pkgModule };
}

async function seedMerged(h, id, prs = null, observations = null) {
  const completion = require('../app/completion-merges.js');
  await edit(h, id, t => {
    const done = { id: require('node:crypto').randomUUID(), kind: 'done', at: new Date().toISOString(),
      ...(prs ? { prs } : { pr_url: PR1, head: SHA1 }) };
    t.cards.push(done);
    const snapshot = completion.canonical(t);
    if (observations !== false) {
      completion.record(t, snapshot, observations || snapshot.prs.map(p => ({ ...p, state: 'MERGED' })));
    }
  });
}

test('R1 stale single and multi evidence and reused primary URL keep member open', async () => {
  const ctx = await setupWithProxy();
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a'), part('b', ['a'])]);
    const opened = await command(ctx, lead, 'open', { item: 'a' });
    assert.equal(opened.status, 200);
    const mId = opened.body.thread;
    const mLead = (await h.thread(mId)).sessions[0].name;

    // Single-repo: earlier Done merged, then newer Done reuses PR1 with SHA2 (unmerged).
    await ctx.setGh(`printf '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"wc/${mId}","baseRefName":"main","headRefOid":"${SHA1}","statusCheckRollup":[]}'`);
    assert.equal((await postDone(ctx, mId, mLead, { pr_url: PR1, head: SHA1 })).status, 202);
    await withGh(ctx.state, `printf '{"state":"MERGED","headRefOid":"${SHA1}"}'`, () => h.pollMerged());
    await ctx.setGh(`printf '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"wc/${mId}","baseRefName":"main","headRefOid":"${SHA2}","statusCheckRollup":[]}'`);
    assert.equal((await postDone(ctx, mId, mLead, { pr_url: PR1, head: SHA2 })).status, 202);

    let st = await command(ctx, lead, 'status');
    assert.equal(st.body.items[0].state, 'open');
    assert.equal(st.body.finished_at, null);
    assert.equal((await command(ctx, lead, 'open', { item: 'b' })).status, 422);
    assert.equal((await api(ctx, `/threads/${coord.id}/archive`, { method: 'POST', body: {} })).status, 409);

    // Multi-repo: earlier multi-repo Done merged, then newer Done reuses primary PR_A while PR_B has new head SHA3 (unmerged).
    await edit(h, mId, t => { t.multi_repo = { primary: 'a', repos: [{ alias: 'a', path: '/a', origin_slug: 'o/a' }, { alias: 'b', path: '/b', origin_slug: 'o/b' }] }; });
    const prs1 = [{ repo: 'a', pr_url: PR_A, head: SHA1 }, { repo: 'b', pr_url: PR_B, head: SHA2 }];
    await ctx.setGh(`if [ "$3" = '${PR_A}' ]; then printf '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"wc/${mId}","baseRefName":"main","headRefOid":"${SHA1}","statusCheckRollup":[]}'; else printf '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"wc/${mId}","baseRefName":"main","headRefOid":"${SHA2}","statusCheckRollup":[]}'; fi`);
    assert.equal((await postDone(ctx, mId, mLead, { pr_url: undefined, head: undefined, prs: prs1 })).status, 202);
    await withGh(ctx.state, `if [ "$3" = '${PR_A}' ]; then printf '{"state":"MERGED","headRefOid":"${SHA1}"}'; else printf '{"state":"MERGED","headRefOid":"${SHA2}"}'; fi`, () => h.pollMerged());
    const prs2 = [{ repo: 'a', pr_url: PR_A, head: SHA1 }, { repo: 'b', pr_url: PR_B, head: SHA3 }];
    await ctx.setGh(`if [ "$3" = '${PR_A}' ]; then printf '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"wc/${mId}","baseRefName":"main","headRefOid":"${SHA1}","statusCheckRollup":[]}'; else printf '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"wc/${mId}","baseRefName":"main","headRefOid":"${SHA3}","statusCheckRollup":[]}'; fi`);
    assert.equal((await postDone(ctx, mId, mLead, { pr_url: undefined, head: undefined, prs: prs2 })).status, 202);

    st = await command(ctx, lead, 'status');
    assert.equal(st.body.items[0].state, 'open');
    assert.equal(st.body.finished_at, null);
    assert.equal((await command(ctx, lead, 'open', { item: 'b' })).status, 422);
  } finally { await closeProxy(ctx); }
});

test('R2 build/verifying/verified progress and earlier merge observed while pinned keep package open', async () => {
  const ctx = await setupWithProxy();
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a'), part('b', ['a'])]);
    const opened = await command(ctx, lead, 'open', { item: 'a' });
    const mId = opened.body.thread;
    const mLead = (await h.thread(mId)).sessions[0].name;

    await ctx.setGh(`printf '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"wc/${mId}","baseRefName":"main","headRefOid":"${SHA1}","statusCheckRollup":[]}'`);
    assert.equal((await postDone(ctx, mId, mLead)).status, 202);
    // Pin build progress BEFORE observing the earlier merge.
    assert.equal((await card(ctx, mId, mLead, { kind: 'progress', stage: 'build', done: 0, total: 1, machines: ['hub'], choice_waiting: false })).status, 202);
    await withGh(ctx.state, `printf '{"state":"MERGED","headRefOid":"${SHA1}"}'`, () => h.pollMerged());

    for (const prog of [
      null, // already build
      { kind: 'progress', stage: 'verify', pass: 1, phase: 'checking', machines: ['hub'], choice_waiting: false },
      { kind: 'progress', stage: 'verify', pass: 1, phase: 'clean', machines: [], choice_waiting: false },
    ]) {
      if (prog) assert.equal((await card(ctx, mId, mLead, prog)).status, 202);
      const st = await command(ctx, lead, 'status');
      assert.equal(st.body.items[0].state, 'open');
      assert.equal(st.body.finished_at, null);
      assert.equal((await command(ctx, lead, 'open', { item: 'b' })).status, 422);
      assert.equal((await api(ctx, `/threads/${coord.id}/archive`, { method: 'POST', body: {} })).status, 409);
    }
  } finally { await closeProxy(ctx); }
});

test('R3 newer post-verify Resolve and Skip keep open until replacement Done or withdrawal', async () => {
  const ctx = await setupWithProxy();
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a'), part('b', ['a'])]);
    const opened = await command(ctx, lead, 'open', { item: 'a' });
    const mId = opened.body.thread;
    const mLead = (await h.thread(mId)).sessions[0].name;

    await ctx.setGh(`printf '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"wc/${mId}","baseRefName":"main","headRefOid":"${SHA1}","statusCheckRollup":[]}'`);
    assert.equal((await postDone(ctx, mId, mLead)).status, 202);
    await withGh(ctx.state, `printf '{"state":"MERGED","headRefOid":"${SHA1}"}'`, () => h.pollMerged());

    // Newer post_verify -> Skip -> still open -> retract -> merged!
    const pvSkip = await card(ctx, mId, mLead, { kind: 'post_verify', head: SHA2 });
    assert.equal(pvSkip.status, 202);
    assert.equal((await press(ctx, mId, pvSkip.body.id, 'skip')).status, 202);
    let st = await command(ctx, lead, 'status');
    assert.equal(st.body.items[0].state, 'open');
    assert.equal(st.body.finished_at, null);

    assert.equal((await card(ctx, mId, mLead, { kind: 'retract', card: pvSkip.body.id, note: 'Dropped reopened work' })).status, 202);
    st = await command(ctx, lead, 'status');
    assert.equal(st.body.items[0].state, 'merged');
    assert.ok(st.body.finished_at === null); // b still not_started

    // Newer post_verify -> Resolve -> still open -> retract -> merged!
    const pvRes = await card(ctx, mId, mLead, { kind: 'post_verify', head: SHA2 });
    assert.equal(pvRes.status, 202);
    assert.equal((await card(ctx, mId, mLead, { kind: 'resolve', card: pvRes.body.id, note: 'Verification finished' })).status, 202);
    st = await command(ctx, lead, 'status');
    assert.equal(st.body.items[0].state, 'open');
    assert.equal((await command(ctx, lead, 'open', { item: 'b' })).status, 422);

    assert.equal((await card(ctx, mId, mLead, { kind: 'retract', card: pvRes.body.id, note: 'Dropped resolved check' })).status, 202);
    const saved = await h.thread(mId);
    const retractedCard = saved.cards.find(c => c.id === pvRes.body.id);
    assert.ok(retractedCard.retracted_at);
    assert.equal((await command(ctx, lead, 'status')).body.items[0].state, 'merged');
    assert.equal((await command(ctx, lead, 'open', { item: 'b' })).status, 200);
  } finally { await closeProxy(ctx); }
});

test('R4 archive and dependency admission require current evidence while archived satisfies archive only', async () => {
  const ctx = await setupWithProxy();
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a'), part('b', ['a'])]);
    const opened = await command(ctx, lead, 'open', { item: 'a' });
    const mId = opened.body.thread;
    const mLead = (await h.thread(mId)).sessions[0].name;

    // Archive member without merge evidence: blocks b, allows coordinator archive.
    assert.equal((await api(ctx, `/threads/${mId}/archive`, { method: 'POST', body: {} })).status, 200);
    assert.equal((await command(ctx, lead, 'open', { item: 'b' })).status, 422);

    // Unarchive / add current merge evidence on archived member: admits b and coordinator archive.
    await edit(h, mId, t => { t.archived = false; });
    await ctx.setGh(`printf '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"wc/${mId}","baseRefName":"main","headRefOid":"${SHA1}","statusCheckRollup":[]}'`);
    assert.equal((await postDone(ctx, mId, mLead)).status, 202);
    await withGh(ctx.state, `printf '{"state":"MERGED","headRefOid":"${SHA1}"}'`, () => h.pollMerged());
    assert.equal((await api(ctx, `/threads/${mId}/archive`, { method: 'POST', body: {} })).status, 200);
    assert.equal((await command(ctx, lead, 'open', { item: 'b' })).status, 200);
    assert.equal((await api(ctx, `/threads/${coord.id}/archive`, { method: 'POST', body: {} })).status, 409); // b is open
  } finally { await closeProxy(ctx); }
});

test('R5 early admission race before linked save blocks open without leaving a link', async () => {
  const ctx = await setupWithProxy();
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a'), part('b', ['a'])]);
    const opened = await command(ctx, lead, 'open', { item: 'a' });
    const mId = opened.body.thread;
    const mLead = (await h.thread(mId)).sessions[0].name;
    await ctx.setGh(`printf '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"wc/${mId}","baseRefName":"main","headRefOid":"${SHA1}","statusCheckRollup":[]}'`);
    assert.equal((await postDone(ctx, mId, mLead)).status, 202);
    await withGh(ctx.state, `printf '{"state":"MERGED","headRefOid":"${SHA1}"}'`, () => h.pollMerged());

    // Hold stub creation immediately before the coordinator link is saved.
    const threads = require('../app/threads.js');
    const original = threads.createStub;
    let release, entered;
    const ready = new Promise(resolve => { entered = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    threads.createStub = async (...args) => {
      const stub = await original(...args);
      entered();
      await gate;
      return stub;
    };
    try {
      const opening = dispatch(h, { action: 'open', item: 'b', calling_session: lead });
      await Promise.race([ready, opening.then(() => { throw new Error('open completed before stub barrier'); }), new Promise((_, reject) => setTimeout(() => reject(new Error('stub barrier timed out')), 5000))]);
      assert.equal((await card(ctx, mId, mLead, { kind: 'progress', stage: 'build', done: 0, total: 1, machines: ['hub'], choice_waiting: false })).status, 202);
      release();
      await assert.rejects(opening, e => e.status === 422);
      assert.equal((await h.thread(coord.id)).package.items.find(i => i.id === 'b').thread, null);
    } finally { release(); threads.createStub = original; }

  } finally { await closeProxy(ctx); }
});

test('R6 reopen during provider preflight keeps admitted start while next unadmitted item waits', async () => {
  let releasePreflight;
  let preflightEntered;
  let armed = false;
  const preflightReady = new Promise(r => { preflightEntered = r; });
  const ctx = await setupWithProxy(async ({ url }) => {
    if (armed && url.pathname === '/v1/preflight') {
      preflightEntered();
      await new Promise(r => { releasePreflight = r; });
    }
    return false;
  });
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a'), part('b', ['a']), part('c', ['a'])]);
    const openedA = await command(ctx, lead, 'open', { item: 'a' });
    const mId = openedA.body.thread;
    const mLead = (await h.thread(mId)).sessions[0].name;
    await seedMerged(h, mId);

    armed = true;
    const openB = command(ctx, lead, 'open', { item: 'b' });
    await Promise.race([preflightReady, openB.then(() => { throw new Error('open completed before preflight'); }), new Promise((_, reject) => setTimeout(() => reject(new Error('preflight timed out')), 5000))]);
    assert.ok((await h.thread(coord.id)).package.items.find(i => i.id === 'b').thread);
    // Reopen a while b is in preflight.
    assert.equal((await card(ctx, mId, mLead, { kind: 'progress', stage: 'build', done: 0, total: 1, machines: ['hub'], choice_waiting: false })).status, 202);
    // Next unadmitted item c must be refused.
    const openC = command(ctx, lead, 'open', { item: 'c' });
    releasePreflight();
    assert.equal((await openC).status, 422);
    const resB = await openB;
    assert.equal(resB.status, 200);
    const savedCoord = await h.thread(coord.id);
    assert.equal(savedCoord.package.items.find(i => i.id === 'b').thread, resB.body.thread);
    assert.equal(savedCoord.package.items.find(i => i.id === 'c').thread, null);
  } finally { if (releasePreflight) releasePreflight(); await closeProxy(ctx); }
});

test('R7 restart after a saved link succeeds with no session, a reopened prerequisite and newer unconfirmed roadmap', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a'), part('b', ['a'])]);
    const openedA = await command(ctx, lead, 'open', { item: 'a' });
    const mId = openedA.body.thread;
    const mLead = (await h.thread(mId)).sessions[0].name;
    await seedMerged(h, mId);

    ctx.machine.preflightOk = false;
    await command(ctx, lead, 'open', { item: 'b' });
    const bId = (await h.thread(coord.id)).package.items.find(i => i.id === 'b').thread;
    assert.ok(bId);
    assert.deepEqual((await h.thread(bId)).sessions.map(s => [s.role, s.live, s.status]), [['lead', false, 'failed']]);

    // Reopen prerequisite a AND bump roadmap rev without confirming it.
    assert.equal((await card(ctx, mId, mLead, { kind: 'progress', stage: 'build', done: 0, total: 1, machines: ['hub'], choice_waiting: false })).status, 202);
    const rm2 = await command(ctx, lead, 'roadmap', { items: cleanItems([part('a'), part('b', ['a']), part('c', ['a'])]) });
    assert.equal(rm2.status, 200);

    ctx.machine.preflightOk = true;
    const retryB = await command(ctx, lead, 'restart', { thread: bId });
    assert.equal(retryB.status, 200, JSON.stringify(retryB.body));
    assert.equal((await h.thread(coord.id)).package.items.find(i => i.id === 'b').thread, bId);
    assert.deepEqual((await h.thread(bId)).sessions.map(s => s.live), [false, true]);
  } finally { await close(ctx); }
});

test('R8 unlinked stub cannot start, block archive or roadmap edits, or appear on Board', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a'), part('b')]);
    const stub = await thread(ctx, { message: 'Unlinked' });
    await edit(h, stub.id, t => { t.stub = true; t.sessions = []; t.package_of = coord.id; t.package_item = 'b'; });

    assert.equal((await api(ctx, `/threads/${stub.id}/open`, { method: 'POST', body: {} })).status, 409);
    assert.equal((await command(ctx, lead, 'restart', { thread: stub.id })).status, 403);
    assert.equal((await api(ctx, `/threads/${stub.id}/restart`, { method: 'POST', body: {} })).status, 403);
    const board = await api(ctx, `/boards?project=${encodeURIComponent(coord.project)}`);
    assert.equal(board.body.items.some(i => i.id === stub.id), false);
    // Roadmap edit dropping b succeeds because b is unlinked.
    assert.equal((await command(ctx, lead, 'roadmap', { items: cleanItems([part('a')]) })).status, 200);
    // Coordinator archive succeeds because stub is unlinked.
    assert.equal((await api(ctx, `/threads/${coord.id}/archive`, { method: 'POST', body: {} })).status, 200);
  } finally { await close(ctx); }
});

test('R9 linked start with zero sessions blocks coordinator archive', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a')]);
    ctx.machine.preflightOk = false;
    await command(ctx, lead, 'open', { item: 'a' });
    const aId = (await h.thread(coord.id)).package.items[0].thread;
    assert.ok(aId);
    assert.deepEqual((await h.thread(aId)).sessions.map(s => [s.role, s.live, s.status]), [['lead', false, 'failed']]);
    const arch = await api(ctx, `/threads/${coord.id}/archive`, { method: 'POST', body: {} });
    assert.equal(arch.status, 409);
  } finally { await close(ctx); }
});

test('R10 a saved reopen during remote archive preparation prevents dispatch', async t => {
  const ctx = await setup();
  const remote = require('../app/remote-plan.js');
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx);
    const memberId = (await command(ctx, lead, 'open', { item: 'a' })).body.thread;
    await seedMerged(h, memberId);
    const finished_at = (await command(ctx, lead, 'status')).body.finished_at;
    assert.ok(finished_at);
    assert.equal((await card(ctx, coord.id, lead, { kind: 'package_done', title: 'Done', shipped: ['A'], finished_at })).status, 202);
    await edit(h, coord.id, r => { r.slug = 'package'; });

    const entered = gate();
    const release = gate();
    t.mock.method(remote, 'isRemote', async () => true);
    t.mock.method(remote, 'read', async () => { entered.release(); await release.promise; return 'status: done'; });
    const dispatches = [];
    const original = h.prepareCall.bind(h);
    t.mock.method(h, 'prepareCall', async (...args) => {
      const send = await original(...args);
      return () => { dispatches.push(args); return send(); };
    });
    const archiving = h.archive(coord.id);
    try {
      await atBarrier(entered, archiving, 'remote archive preparation');
      await h.acceptCard(progressPayload(await h.thread(memberId)));
    } finally {
      release.release();
    }
    await assert.rejects(archiving, /parts are still running/);
    assert.equal(dispatches.length, 0);
    assert.equal(Boolean((await h.thread(coord.id)).archived), false);
  } finally { await close(ctx); }
});

test('archive rechecks the package after preparing machine credentials', async t => {
  const ctx = await setup();
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx);
    const memberId = (await command(ctx, lead, 'open', { item: 'a' })).body.thread;
    await seedMerged(h, memberId);
    const finished_at = (await command(ctx, lead, 'status')).body.finished_at;
    assert.ok(finished_at);
    assert.equal((await card(ctx, coord.id, lead, { kind: 'package_done', title: 'Done', shipped: ['A'], finished_at })).status, 202);

    const entered = gate();
    const release = gate();
    const secret = h.client.secret.bind(h.client);
    t.mock.method(h.client, 'secret', async machine => {
      entered.release();
      await release.promise;
      return secret(machine);
    });
    const archive = h.archive(coord.id);
    try {
      await atBarrier(entered, archive, 'machine authentication');
      await h.acceptCard(progressPayload(await h.thread(memberId)));
    } finally {
      release.release();
    }
    await assert.rejects(archive, /parts are still running/);
    assert.equal(Boolean((await h.thread(coord.id)).archived), false);
    assert.equal(ctx.machine.calls.some(call => call.path === '/v1/archive'), false);
  } finally { await close(ctx); }
});

test('R11 Open queued behind successful archive rejects', async () => {
  let enteredArchive;
  let releaseArchive;
  const archiveReady = new Promise(r => { enteredArchive = r; });
  const ctx = await setupWithProxy(async ({ url }) => {
    if (url.pathname === '/v1/archive') {
      enteredArchive();
      await new Promise(r => { releaseArchive = r; });
    }
    return false;
  });
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a')]);
    const archPromise = api(ctx, `/threads/${coord.id}/archive`, { method: 'POST', body: {} });
    await archiveReady;
    const openPromise = command(ctx, lead, 'open', { item: 'a' });
    releaseArchive();
    const [archRes, openRes] = await Promise.all([archPromise, openPromise]);
    assert.equal(archRes.status, 200);
    assert.notEqual(openRes.status, 200);
    assert.equal((await h.thread(coord.id)).package.items[0].thread, null);
  } finally { await closeProxy(ctx); }
});

test('R12 equivalent and reordered Done preserve finish but changed merged work supersedes it', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx);
    await require('../app/settings.js').update(h, s => { s.assistant = 'on'; });
    const { coord, lead } = await createConfirmedPackage(ctx);
    const memberId = (await command(ctx, lead, 'open', { item: 'a' })).body.thread;
    const prs = [{ repo: 'a', pr_url: PR_A, head: SHA1 }, { repo: 'b', pr_url: PR_B, head: SHA2 }];
    await seedMerged(h, memberId, prs);
    const currentFinish = async () => (await command(ctx, lead, 'status')).body.finished_at;
    const first = await currentFinish();
    assert.ok(first);
    const notices = async () => (await h.thread(coord.id))._assistant_notices.filter(n => n.text === 'Package finished');
    assert.equal((await notices()).length, 1);

    await seedMerged(h, memberId, prs, false);
    assert.equal(await currentFinish(), null);
    const completion = require('../app/completion-merges.js');
    await edit(h, memberId, t => {
      completion.record(t, completion.canonical(t), prs.map(p => ({ ...p, state: 'MERGED' })));
    });
    assert.equal(await currentFinish(), first);
    await seedMerged(h, memberId, [prs[1], prs[0]]);
    assert.equal(await currentFinish(), first);
    assert.equal((await notices()).length, 1);

    await seedMerged(h, memberId, [{ ...prs[0], head: SHA3 }, prs[1]]);
    const second = await currentFinish();
    assert.ok(second && second !== first);
    assert.equal((await notices()).length, 2);
  } finally { await close(ctx); }
});

test('a late conflicting merge check preserves a finish satisfied by archive alone', async t => {
  const { h, coordinator, member, pkgModule } = await recoveryFixture({ finish: false, merged: false });
  t.after(() => h.close());
  h.call = async () => ({ kept: [], uploads_removed: true });
  h.prepareCall = async () => async () => ({ kept: [], uploads_removed: true });

  await h.archive(member.id);
  const { finished_at: finishedAt } = (await h.thread(coordinator.id)).package;
  assert.ok(finishedAt);
  await h.acceptCard({
    thread_id: coordinator.id, session: coordinator.sessions[0].name,
    kind: 'package_done', title: 'Closed', shipped: ['Archived A'], finished_at: finishedAt,
  });
  await withGh(h.stateDir, `printf '{"state":"MERGED","headRefOid":"${SHA2}"}'`, () => h.pollMerged());
  await pkgModule.reconcileCoordinator(h, coordinator.id);

  const completion = require('../app/completion-merges.js');
  const archivedMember = await h.thread(member.id);
  assert.ok(completion.evidence(archivedMember, completion.canonical(archivedMember)).conflict);
  const saved = await h.thread(coordinator.id);
  assert.equal(saved.package.finished_at, finishedAt);
  assert.equal(saved._assistant_notices.filter(n => n.text === 'Package finished').length, 1);
  await h.archive(coordinator.id);
  assert.equal((await h.thread(coordinator.id)).archived, true);
});

test('R13 reopen committed before serialized finish admission prevents publishing it', async t => {
  const { h, coordinator, member, pkgModule } = await recoveryFixture({ finish: false });
  await h.state.saveSettings({ assistant: 'on' });
  const entered = gate();
  const release = gate();
  const serialize = h.state.withSettingsLock.bind(h.state);
  let first = true;
  t.mock.method(h.state, 'withSettingsLock', async operation => {
    if (first) {
      first = false;
      entered.release();
      await release.promise;
    }
    return serialize(operation);
  });
  const refresh = pkgModule.reconcileCoordinator(h, coordinator.id);
  try {
    await atBarrier(entered, refresh, 'serialized finish admission');
    await h.acceptCard(progressPayload(member));
  } finally {
    release.release();
  }
  await refresh;
  const saved = await h.thread(coordinator.id);
  assert.equal(saved.package.finished_at, null);
  assert.deepEqual(saved._assistant_notices, []);
});

test('R14 saved change before reconciliation recovered at restart and sweep', async () => {
  const state = await makeDir('app-pkg-restart-');
  const models = path.join(state, 'models');
  const modelsCache = path.join(state, 'models-cache.json');
  await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
  const machine = await startMachine();
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  let server = await startServer({ stateDir: state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
  let ctx = { machine, server, state, models, modelsCache };
  try {
    const h = await editor(ctx);
    await require('../app/settings.js').update(h, s => { s.assistant = 'on'; });
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a')]);
    const opened = await command(ctx, lead, 'open', { item: 'a' });
    const mId = opened.body.thread;

    // Simulate a saved change with pending reconciliation before coordinator recompute ran.
    await editHold(h, mId, t => { t.archived = true; });
    assert.equal((await h.thread(mId))._package_reconcile.pending, true);
    assert.equal((await h.thread(coord.id)).package.finished_at, null);
    await server.stop();

    // Restart server on the same stateDir: startup reconciliation must finish the package.
    server = await startServer({ stateDir: state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
    ctx.server = server;
    assert.equal((await api(ctx, '/settings')).status, 200);
    const fresh = await editor(ctx);
    await settle(fresh);
    const savedCoord = await fresh.thread(coord.id);
    assert.ok(savedCoord.package.finished_at);
    assert.equal((savedCoord._assistant_notices || []).filter(n => n.text.includes('Package finished')).length, 1);

    await editHold(fresh, mId, t => { t.archived = false; });
    assert.equal((await fresh.thread(mId))._package_reconcile.pending, true);
    await require('../app/packages.js').reconcileAll(fresh);
    assert.equal((await fresh.thread(coord.id)).package.finished_at, null);
    assert.equal((await fresh.thread(mId))._package_reconcile.pending, false);
  } finally {
    await server.stop();
    await machine.stop();
  }
});

test('R15 a new member change survives cleanup of the processed mark', async t => {
  const { h, coordinator, member, pkgModule } = await recoveryFixture();
  const original = (await h.thread(coordinator.id)).package.finished_at;
  const progress = await h.acceptCard(progressPayload(member));
  const pending = (await h.thread(member.id))._package_reconcile;
  assert.ok(pending.pending);
  const entered = gate();
  const release = gate();
  const update = h.updateThread.bind(h);
  let firstCleanup = true;
  t.mock.method(h, 'updateThread', async (id, callback, options) => {
    if (id === member.id && firstCleanup) {
      firstCleanup = false;
      entered.release();
      await release.promise;
    }
    return update(id, callback, options);
  });
  const refresh = pkgModule.reconcileCoordinator(h, coordinator.id);
  try {
    await atBarrier(entered, refresh, 'first reconciliation cleanup');
    assert.equal((await h.thread(coordinator.id)).package.finished_at, null);
    await h.acceptCard(retractPayload(member, progress.id));
  } finally {
    release.release();
  }
  await refresh;
  const newer = (await h.thread(member.id))._package_reconcile;
  assert.equal(newer.pending, true);
  assert.ok(newer.seq > pending.seq);
  await pkgModule.reconcileCoordinator(h, coordinator.id);
  const second = (await h.thread(coordinator.id)).package.finished_at;
  assert.ok(second && second !== original);
});

test('R16 an open and withdrawal behind the coordinator lock invalidate the old finish once', async () => {
  const { h, coordinator, member, pkgModule } = await recoveryFixture();
  const first = (await h.thread(coordinator.id)).package.finished_at;
  await h.withThread(coordinator.id, async () => {
    const progress = await h.acceptCard(progressPayload(member));
    await h.acceptCard(retractPayload(member, progress.id));
    const current = await h.thread(coordinator.id);
    assert.equal(current.package.finished_at, first);
    const threads = new Map((await h.allThreads()).map(thread => [thread.id, thread]));
    assert.equal(pkgModule.effectiveFinishedAt(current, threads), null);
  });
  await pkgModule.reconcileCoordinator(h, coordinator.id);
  const second = (await h.thread(coordinator.id)).package.finished_at;
  assert.ok(second && second !== first);
  await pkgModule.reconcileCoordinator(h, coordinator.id);
  const saved = await h.thread(coordinator.id);
  assert.equal(saved.package.finished_at, second);
  assert.equal(saved._assistant_notices.filter(n => n.text === 'Package finished').length, 2);
});

test('R17 startup replaces a stale historical stamp and keeps an equivalent historical repost', async () => {
  const stateDir = await makeDir('package-legacy-finish-');
  const oldHub = new Hub({ stateDir });
  await oldHub.state.init();
  await oldHub.state.saveSettings({ assistant: 'on' });
  const finish = '2026-01-02T00:00:00.000Z';
  const completion = require('../app/completion-merges.js');
  const writeLegacy = record => fs.writeFile(oldHub.state.threadPath(record.id), JSON.stringify(record));
  for (const [id, currentHead] of [
    ['stale', SHA2], ['equivalent', SHA1], ['reopened', SHA1],
    ['reopened-archived', SHA1], ['archived-only', SHA1],
  ]) {
    const archived = id.endsWith('archived') || id === 'archived-only';
    const member = {
      id: `${id}-member`, package_of: id, package_item: 'a', sessions: [],
      ...(archived ? { archived, archived_at: id === 'archived-only' ? '2026-01-01T01:00:00.000Z' : '2026-01-04T00:00:00.000Z' } : {}),
      cards: id === 'archived-only' ? [] : [
        { id: 'old-done', kind: 'done', pr_url: PR1, head: SHA1, at: '2026-01-01T00:00:00.000Z' },
        ...(id.startsWith('reopened') ? [{ id: 'build', kind: 'progress', stage: 'build', at: '2026-01-02T12:00:00.000Z' }] : []),
        ...(id === 'equivalent' ? [{ id: 'rerun', kind: 'post_verify', state: 'finished', head: SHA1, at: '2026-01-02T12:00:00.000Z' }] : []),
        ...(!archived ? [{ id: 'reposted', kind: 'done', pr_url: PR1, head: currentHead, at: '2026-01-03T00:00:00.000Z' }] : []),
      ],
    };
    completion.record(member, completion.canonical(member), [{ pr_url: PR1, head: currentHead, state: 'MERGED' }]);
    await writeLegacy(member);
    await writeLegacy({
      id, cards: [{ kind: 'package_done', at: '2026-01-02T00:01:00.000Z' }], sessions: [],
      package: { ...pkg([part('a', [], member.id)]), finished_at: finish },
    });
  }
  const fresh = new Hub({ stateDir });
  try {
    await fresh.init();
    const stale = await fresh.thread('stale');
    const equivalent = await fresh.thread('equivalent');
    assert.ok(stale.package.finished_at && stale.package.finished_at !== finish);
    assert.equal(equivalent.package.finished_at, finish);
    assert.deepEqual(stale._assistant_notices, []);
    assert.deepEqual(equivalent._assistant_notices, []);
    const reopened = await fresh.thread('reopened');
    assert.ok(reopened.package.finished_at && reopened.package.finished_at !== finish);
    const { hasClosing } = require('../app/packages.js');
    assert.equal(hasClosing(equivalent), true);
    assert.equal(hasClosing(reopened), false);
    assert.deepEqual(reopened._assistant_notices, []);
    const reopenedArchived = await fresh.thread('reopened-archived');
    assert.ok(reopenedArchived.package.finished_at && reopenedArchived.package.finished_at !== finish);
    assert.equal(hasClosing(reopenedArchived), false);
    assert.deepEqual(reopenedArchived._assistant_notices, []);
    const archivedOnly = await fresh.thread('archived-only');
    assert.equal(archivedOnly.package.finished_at, finish);
    assert.equal(hasClosing(archivedOnly), true);
  } finally { await fresh.close(); }
});

test('R18 confirmation interrupted before recompute recovers on restart', async () => {
  const state = await makeDir('app-pkg-confirm-');
  const models = path.join(state, 'models');
  const modelsCache = path.join(state, 'models-cache.json');
  await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
  const machine = await startMachine();
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  let server = await startServer({ stateDir: state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
  let ctx = { machine, server, state, models, modelsCache };
  try {
    const h = await editor(ctx);
    const m = await thread(ctx);
    const c = await coordinator(ctx, h, [part('a', [], m.id)]);
    await edit(h, c.id, t => { t.package.confirmed_rev = null; });
    await edit(h, m.id, t => { t.package_of = c.id; t.package_item = 'a'; t.archived = true; });
    await editHold(h, c.id, t => { t.package.confirmed_rev = 1; });
    const pending = await h.thread(c.id);
    assert.equal(pending._package_reconcile.pending, true);
    assert.equal(pending.package.finished_at, null);
    await server.stop();
    server = await startServer({ stateDir: state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
    ctx.server = server;
    assert.equal((await api(ctx, '/settings')).status, 200);
    const fresh = await editor(ctx);
    await settle(fresh);
    assert.ok((await fresh.thread(c.id)).package.finished_at);
  } finally {
    await server.stop();
    await machine.stop();
  }
});

test('R19 transiently blocked unopened dependents wake exactly once on reconciliation', async () => {
  const { h, coordinator, member, pkgModule } = await recoveryFixture({ dependent: true });
  const wakeCount = async () => (await h.thread(coordinator.id)).sessions[0].queue
    .filter(item => item.text === '[wc:from app] package: B ready to open').length;
  const before = await wakeCount();
  await h.withThread(coordinator.id, async () => {
    const progress = await h.acceptCard(progressPayload(member));
    await h.acceptCard(retractPayload(member, progress.id));
  });
  await pkgModule.reconcileCoordinator(h, coordinator.id);
  assert.equal(await wakeCount(), before + 1);
  await pkgModule.reconcileCoordinator(h, coordinator.id);
  assert.equal(await wakeCount(), before + 1);
});

test('R20 no duplicate finish on replay and stale package_done refuses after re-finish including archive gate', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx);
    await require('../app/settings.js').update(h, s => { s.assistant = 'on'; });
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a')]);
    const opened = await command(ctx, lead, 'open', { item: 'a' });
    const mId = opened.body.thread;
    const mLead = (await h.thread(mId)).sessions[0].name;
    await seedMerged(h, mId);

    const f1 = (await command(ctx, lead, 'status')).body.finished_at;
    assert.ok(f1);

    // Replay recompute -> no duplicate notice or timestamp change.
    await require('../app/packages.js').recompute(h, await h.thread(coord.id));
    assert.equal((await command(ctx, lead, 'status')).body.finished_at, f1);
    assert.equal(((await h.thread(coord.id))._assistant_notices || []).filter(n => n.text.includes('Package finished')).length, 1);

    // Reopen and re-finish at f2.
    const prog = await card(ctx, mId, mLead, { kind: 'progress', stage: 'build', done: 0, total: 1, machines: ['hub'], choice_waiting: false });
    assert.equal(prog.status, 202);
    assert.equal((await card(ctx, mId, mLead, { kind: 'retract', card: prog.body.id, note: 'Re-finish' })).status, 202);
    await settle(h);
    const f2 = (await command(ctx, lead, 'status')).body.finished_at;
    assert.ok(f2 && f2 !== f1);

    // Stale package_done carrying f1 is refused and cannot authorize archive.
    const staleClose = await card(ctx, coord.id, lead, { kind: 'package_done', title: 'Stale', shipped: ['A'], finished_at: f1 });
    assert.equal(staleClose.status, 422);
    assert.equal((await api(ctx, `/threads/${coord.id}/archive`, { method: 'POST', body: {} })).status, 409);

    // Current package_done carrying f2 succeeds and authorizes archive.
    const freshClose = await card(ctx, coord.id, lead, { kind: 'package_done', title: 'Fresh', shipped: ['A'], finished_at: f2 });
    assert.equal(freshClose.status, 202);
    assert.equal((await api(ctx, `/threads/${coord.id}/archive`, { method: 'POST', body: {} })).status, 200);
  } finally { await close(ctx); }
});
test('an edited roadmap item starts with its current scope after an unlinked stub was saved', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a')]);
    const stale = await thread(ctx);
    await edit(h, stale.id, t => {
      t.title = 'Old part';
      t.context = 'Old scope';
      t.stub = true;
      t.sessions = [];
      t.package_of = coord.id;
      t.package_item = 'a';
    });
    const amended = await command(ctx, lead, 'roadmap', {
      items: [{ ...cleanItems([part('a')])[0], title: 'Edited part', scope: 'Edited scope' }],
    });
    assert.equal(amended.status, 200);
    const q = await card(ctx, coord.id, lead, {
      kind: 'question', fits: 'Roadmap', question: 'Start the revised part?',
      options: [{ id: 'confirm', label: 'Start', consequence: 'Opens' }, { id: 'change', label: 'Change', consequence: 'Revise' }],
      leaning: 'confirm', why: 'Ready', roadmap_rev: amended.body.rev,
    });
    assert.equal(q.status, 202);
    assert.equal((await press(ctx, coord.id, q.body.id, 'picked', 'Start')).status, 202);
    const opened = await command(ctx, lead, 'open', { item: 'a' });
    assert.equal(opened.status, 200, JSON.stringify(opened.body));
    const member = await h.thread(opened.body.thread);
    assert.equal(member.title, 'Edited part');
    assert.match(member.context, /Edited scope/);
  } finally { await close(ctx); }
});

// --- Archive: package outcomes wait for handoff ownership ----------------------------------------
test('an archived member counts as Archived only once no export, import or undo can change its ownership', () => {
  const coordinator = { package: { items: [{ id: 'a', title: 'A', scope: 'A', needs: [], thread: 'm' }] } };
  const states = (member) => itemStates(coordinator, new Map([['m', member]]))[0].state;
  const archivedMember = { archived: true };
  assert.equal(states(archivedMember), 'archived');
  assert.equal(states({ ...archivedMember, _handoff_exports: { x: { id: 'x' } } }), 'open');
  assert.equal(states({ ...archivedMember, handoff_op: { kind: 'advance' } }), 'open');
  // A hybrid copy (handed off, with an unsettled export or an unfinished undo) is pending, not away or carried-archived.
  assert.equal(states({ ...archivedMember, handed_off: { head: 'h' }, _handoff_exports: { x: { id: 'x' } } }), 'open');
  assert.equal(states({ ...archivedMember, handed_off: { head: 'h' }, handoff_op: { kind: 'undo' } }), 'open');
  assert.equal(states({ handed_off: { head: 'h' }, _handoff_exports: { x: { id: 'x' } } }), 'open');
  const carried = { package: { items: [{ id: 'a', title: 'A', scope: 'A', needs: [], thread: 'm', archived: true }] } };
  assert.equal(itemStates(carried, new Map([['m', { handed_off: { head: 'h' }, _handoff_exports: { x: { id: 'x' } } }]]))[0].state, 'open');
  assert.equal(itemStates(carried, new Map([['m', { handed_off: { head: 'h' } }]]))[0].state, 'archived');
  assert.equal(states({ handed_off: { head: 'h' } }), 'away');
});

test('a coordinator export carries a member as archived only when its ownership is settled', () => {
  const { buildHandoffFile } = require('../app/handoff.js');
  const base = { id: 'c', title: 'C', slug: null, sent: [], cards: [], package: { created_at: '2026-01-01T00:00:00.000Z', rev: 1, confirmed_rev: 1, finished_at: null, items: [{ id: 'a', title: 'A', scope: 'A', needs: [], thread: 'abcdef123456' }] } };
  const build = (member) => buildHandoffFile(base, { head: 'a'.repeat(40), stage: 'package', repository: 'github.com/o/r', threadsById: new Map([['abcdef123456', { id: 'abcdef123456', ...member }]]) }).package.items[0].archived;
  assert.equal(build({ archived: true }), true);
  assert.equal(build({ archived: true, _handoff_exports: { x: { id: 'x' } } }), undefined);
});

test('a member Archive notice is withheld until ownership resolves, then sent once', async () => {
  const { memberEvent } = require('../app/packages.js');
  const lead = { role: 'lead', name: 'lead', live: false, queue: [] };
  const coordinator = { id: 'c', sessions: [lead], package: { rev: 1, confirmed_rev: null, items: [part('a', [], 'm')] } };
  const member = { id: 'm', package_of: 'c', package_item: 'a', title: 'Member', archived: true, package_noticed: {}, _handoff_exports: { x: { id: 'x' } } };
  const records = new Map([['c', coordinator], ['m', member]]);
  const hub = { thread: async id => records.get(id), allThreads: async () => [...records.values()], save: async () => {}, withThread: async (id, fn) => fn(), updateThread: async (id, fn) => fn(records.get(id)) };
  await memberEvent(hub, 'm', 'archived');
  assert.deepEqual(lead.queue, []); assert.deepEqual(member.package_noticed, {});
  delete member._handoff_exports;
  await memberEvent(hub, 'm', 'archived'); await memberEvent(hub, 'm', 'archived');
  assert.deepEqual(lead.queue.map(q => q.text), ['[wc:from app] package: Member archived']);
});

test('a coordinator record with no persisted session or queue lists still takes its member Archive notice once', async () => {
  const { memberEvent } = require('../app/packages.js');
  const coordinator = { id: 'c', package: { rev: 1, confirmed_rev: null, items: [part('a', [], 'm')] } };
  const member = { id: 'm', package_of: 'c', package_item: 'a', title: 'Member', archived: true, package_noticed: {} };
  const records = new Map([['c', coordinator], ['m', member]]);
  const hub = { thread: async id => records.get(id), allThreads: async () => [...records.values()], save: async () => {}, withThread: async (id, fn) => fn(), updateThread: async (id, fn) => fn(records.get(id)) };
  await memberEvent(hub, 'm', 'archived'); await memberEvent(hub, 'm', 'archived');
  assert.ok(member.package_noticed.archived); assert.equal(coordinator.sessions, undefined); assert.equal(coordinator.queues, undefined);
  // The same record with a lead still gets exactly one queued notice, so the tolerance did not drop delivery.
  const lead = { role: 'lead', name: 'lead', live: false };
  const withLead = { id: 'c', sessions: [lead], package: { rev: 1, confirmed_rev: null, items: [part('a', [], 'm')] } }; const other = { ...member, package_noticed: {} };
  records.set('c', withLead); records.set('m', other);
  await memberEvent(hub, 'm', 'archived'); await memberEvent(hub, 'm', 'archived');
  assert.deepEqual(lead.queue.map(q => q.text), ['[wc:from app] package: Member archived']);
});

test('R21 a member archived during an unresolved export settles locally, and one restart yields one Archive outcome', async () => {
  const state = await makeDir('app-pkg-ownership-');
  const models = path.join(state, 'models');
  const modelsCache = path.join(state, 'models-cache.json');
  await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
  const machine = await startMachine();
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  const boot = () => startServer({ stateDir: state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
  let server = await boot();
  const ctx = { machine, server, state, models, modelsCache };
  try {
    const h = await editor(ctx);
    await require('../app/settings.js').update(h, s => { s.assistant = 'on'; });
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a')]);
    const opened = await command(ctx, lead, 'open', { item: 'a' });
    const mId = opened.body.thread;
    const handoff = require('../app/handoff.js');
    // The last outstanding member is archived while an export attempt has no definitive result.
    await edit(h, mId, t => { t.archived = true; t.archived_at = new Date().toISOString(); t._handoff_exports = { x1: { id: 'x1', head: 'a'.repeat(40), file: 'x1.json' } }; });
    assert.equal((await h.thread(coord.id)).package.finished_at, null);
    await require('../app/packages.js').reconcileAll(h);
    assert.equal((await h.thread(coord.id)).package.finished_at, null);
    assert.equal(((await h.thread(coord.id))._assistant_notices || []).filter(n => n.text.includes('Package finished')).length, 0);
    // Ordinary settlement of the attempt is saved, and the hub stops before it reconciles the package.
    const hook = h.state.afterThreadWrite; h.state.afterThreadWrite = null;
    try { await handoff.retireExports(h, mId, ['x1']); } finally { h.state.afterThreadWrite = hook; }
    assert.equal((await h.thread(mId))._package_reconcile.pending, true);
    assert.equal((await h.thread(coord.id)).package.finished_at, null);
    await server.stop();

    server = await boot(); ctx.server = server;
    assert.equal((await api(ctx, '/settings')).status, 200);
    const fresh = await editor(ctx);
    await settle(fresh);
    const finished = await fresh.thread(coord.id);
    assert.ok(finished.package.finished_at);
    const outcome = (t) => (t._assistant_notices || []).filter(n => n.text.includes('Package finished')).length;
    assert.equal(outcome(finished), 1);
    assert.equal(finished.sessions.flatMap(s => s.queue || []).filter(q => q.text.includes('every part is merged or archived')).length, 1);
    await require('../app/packages.js').reconcileAll(fresh, { startup: true });
    await require('../app/packages.js').reconcileAll(fresh);
    const again = await fresh.thread(coord.id);
    assert.equal(again.package.finished_at, finished.package.finished_at); assert.equal(outcome(again), 1);
    assert.equal(again.sessions.flatMap(s => s.queue || []).filter(q => q.text.includes('every part is merged or archived')).length, 1);
  } finally {
    await server.stop();
    await machine.stop();
  }
});

test('R21b the last member is archived while its export is in flight; its exact rejection settles locally and one restart yields one Archive outcome', async () => {
  const state = await makeDir('app-pkg-rejection-');
  const models = path.join(state, 'models');
  const modelsCache = path.join(state, 'models-cache.json');
  await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
  const machine = await startMachine();
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret } }));
  const boot = () => startServer({ stateDir: state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
  let server = await boot();
  const ctx = { machine, server, state, models, modelsCache };
  const packagesModule = require('../app/packages.js');
  const realEvent = packagesModule.memberEvent;
  try {
    const h = await editor(ctx);
    await require('../app/settings.js').update(h, s => { s.assistant = 'on'; });
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a')]);
    const mId = (await command(ctx, lead, 'open', { item: 'a' })).body.thread;
    const head = 'a'.repeat(40), pre = 'c'.repeat(40);
    await edit(h, mId, t => { t.slug = 'plan'; t.title = 'Member'; t.worktree = '/work'; t.sessions = [{ name: 'lead', role: 'lead', live: false, ready: true, turn_ended: true, queue: [] }]; t.cards = []; t.asides = []; });
    // The push is held; its reply will be an exact rejection with the remote ref unchanged.
    let release, sent; const gate = new Promise(resolve => { release = resolve; }); const dispatched = new Promise(resolve => { sent = resolve; });
    h.client.prepareHandoff = async (...args) => () => h.client.handoff(...args);
    h.client.handoff = async (m, r) => {
      if (r.action === 'status') return { dirty: false, branch: `wc/${mId}`, head, repository: 'github.com/o/r', plan_status: 'approved', remote_has_branch: true, remote_tip: pre };
      sent(r); await gate; return { export_id: r.export_id, drained: true, result: 'rejected', remote_tip: pre };
    };
    const exporting = h.exportThread(mId).then(() => null, e => e);
    // An export that fails before the push fails the test here instead of hanging it.
    const push = await Promise.race([dispatched, exporting.then(failure => { throw failure || new Error('the export ended before the push'); })]);
    assert.equal(push.pre_push_remote_tip, pre);
    // The member is archived; its attempt has no result yet, so the package does not count it.
    // Saved without waiting for reconciliation: the package reconcile needs the member's lock, which the push holds.
    const archivedNow = await h.thread(mId); archivedNow.archived = true; archivedNow.archived_at = new Date().toISOString(); await saveHeld(h, archivedNow);
    assert.equal(Object.keys((await h.thread(mId))._handoff_exports).length, 1);
    assert.equal((await h.thread(coord.id)).package.finished_at, null);
    assert.deepEqual(itemStates(await h.thread(coord.id), new Map((await h.allThreads()).map(t => [t.id, t]))).map(i => i.state), ['open']);
    // The rejection arrives. The hub stops before it tells the coordinator.
    const hook = h.state.afterThreadWrite; h.state.afterThreadWrite = null;
    packagesModule.memberEvent = async () => {};
    try { release(); const failure = await exporting; assert.match(failure.message, /Couldn't push the branch/); }
    finally { h.state.afterThreadWrite = hook; }
    const settled = await h.thread(mId);
    assert.equal(settled._handoff_exports, undefined); assert.equal(settled.archived, true); assert.equal(settled.handed_off, undefined);
    assert.equal(settled._package_reconcile.pending, true);
    assert.equal((await h.thread(coord.id)).package.finished_at, null);
    await server.stop(); packagesModule.memberEvent = realEvent;

    server = await boot(); ctx.server = server;
    assert.equal((await api(ctx, '/settings')).status, 200);
    const fresh = await editor(ctx);
    await settle(fresh);
    const finished = await fresh.thread(coord.id);
    assert.ok(finished.package.finished_at);
    const outcome = (t) => (t._assistant_notices || []).filter(n => n.text.includes('Package finished')).length;
    const closing = (t) => t.sessions.flatMap(s => s.queue || []).filter(q => q.text.includes('every part is merged or archived')).length;
    assert.equal(outcome(finished), 1); assert.equal(closing(finished), 1);
    await packagesModule.reconcileAll(fresh, { startup: true });
    await packagesModule.reconcileAll(fresh);
    const again = await fresh.thread(coord.id);
    assert.equal(again.package.finished_at, finished.package.finished_at); assert.equal(outcome(again), 1); assert.equal(closing(again), 1);
    assert.equal(itemStates(again, new Map((await fresh.allThreads()).map(t => [t.id, t]))).map(i => i.state)[0], 'archived');
  } finally {
    packagesModule.memberEvent = realEvent;
    await server.stop();
    await machine.stop();
  }
});

test('R22 an away member and a concurrent in-flight reconcile never count an unresolved member', async () => {
  const ctx = await setup();
  try {
    const h = await editor(ctx);
    const { coord, lead } = await createConfirmedPackage(ctx, [part('a')]);
    const mId = (await command(ctx, lead, 'open', { item: 'a' })).body.thread;
    await edit(h, mId, t => { t.archived = true; t.archived_at = new Date().toISOString(); t._handoff_exports = { x1: { id: 'x1', head: 'a'.repeat(40), file: 'x1.json' } }; t._handoff_export_revision = 1; });
    const states = async () => itemStates(await h.thread(coord.id), new Map((await h.allThreads()).map(t => [t.id, t]))).map(i => i.state);
    assert.deepEqual(await states(), ['open']);
    // The export lands: the member is away, never Archived, and the package stays open.
    await edit(h, mId, t => { t.handed_off = { at: new Date().toISOString(), head: 'a'.repeat(40), stage: 'approved' }; delete t._handoff_exports; t._handoff_export_revision = 2; });
    assert.deepEqual(await states(), ['away']);
    assert.equal((await h.thread(coord.id)).package.finished_at, null);
    // Undo brings it back locally, still archived, with an unfinished operation: open until that settles.
    await edit(h, mId, t => { t.handed_off = null; t.handoff_op = { kind: 'undo' }; });
    assert.deepEqual(await states(), ['open']);
    await edit(h, mId, t => { delete t.handoff_op; });
    assert.deepEqual(await states(), ['archived']);
    assert.ok((await h.thread(coord.id)).package.finished_at);
  } finally { await close(ctx); }
});

require('./helpers/package-linear')({ test, assert, setup, close, Hub, coordinator, part });
