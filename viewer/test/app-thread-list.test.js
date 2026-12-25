'use strict';

// GET /threads?view=list: the summary the pages poll, without each thread's history.
const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { api, card, close: freshClose, setup: freshSetup, sharedSetup, thread } = require('./helpers/app.js');
const { setup, close } = sharedSetup();

test('the list view keeps the summary and drops the history', async () => {
  const context = await setup();
  try {
    const made = await thread(context, { project: '/srv/proj', machine: 'hub', message: 'Faster lists' });
    const full = (await api(context, '/threads')).body.threads.find((t) => t.id === made.id);
    const lean = (await api(context, '/threads?view=list')).body.threads.find((t) => t.id === made.id);
    assert.ok(Array.isArray(full.cards) && full.sessions.length, 'the full view still carries the history');
    for (const key of ['cards', 'sent', 'delivered_ids', 'context', 'pinned', 'archive', 'queues']) assert.equal(key in lean, false, key);
    for (const key of ['id', 'title', 'project', 'machine', 'created_at', 'lead_name']) assert.deepEqual(lean[key], full[key], key);
    assert.equal(lean.sessions.length, full.sessions.length);
    for (const s of lean.sessions) {
      assert.deepEqual(Object.keys(s).sort().filter((k) => s[k] !== undefined), ['created_at', 'live', 'name', 'ready', 'role', 'turn_ended'].filter((k) => s[k] !== undefined));
      assert.ok(s.name && s.role);
    }
  } finally { await close(context); }
});

test('the list view marks a thread whose lead posted a done card', async () => {
  const bin = await makeTemp('done-gh-');
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\nprintf '%s' '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefOid":"${'a'.repeat(40)}"}'\n`, { mode: 0o755 });
  const context = await freshSetup({ env: { PATH: `${bin}:${process.env.PATH}` } });
  try {
    const made = await thread(context, { project: '/srv/proj', machine: 'hub', message: 'Quick fix' });
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const data = JSON.parse(await fs.readFile(file)); data.branch = null; data.default_branch = null;
    await fs.writeFile(file, JSON.stringify(data));
    const lead = made.sessions.find((s) => s.role === 'lead');
    const lean = async () => (await api(context, '/threads?view=list')).body.threads.find((t) => t.id === made.id);
    assert.equal((await lean()).done_card, false);
    const posted = await card(context, made.id, lead.name, {
      kind: 'done', head: 'a'.repeat(40), title: 'Fixed: typo', can_do: ['Use it'], left_as_is: [], pr_url: 'https://github.com/o/r/pull/1',
    });
    assert.equal(posted.status, 202, JSON.stringify(posted.body));
    assert.equal((await lean()).done_card, true);
  } finally { await close(context); }
});

test('the list view gives a quick fix its stage from the pinned progress line', async () => {
  const context = await setup();
  try {
    const made = await thread(context, { project: '/srv/proj', machine: 'hub', message: 'Quick fix' });
    const lead = made.sessions.find((s) => s.role === 'lead');
    const lean = async () => (await api(context, '/threads?view=list')).body.threads.find((t) => t.id === made.id);
    assert.equal((await lean()).progress_stage, null);
    const steps = [
      [{ stage: 'build', done: 0, total: 1 }, 'building'],
      [{ stage: 'verify', pass: 1, phase: 'checking' }, 'verifying'],
      [{ stage: 'verify', pass: 1, phase: 'fixing', found: 1, fixed: 0 }, 'verifying'],
      [{ stage: 'verify', pass: 2, phase: 'clean' }, 'verified'],
    ];
    for (const [fields, expected] of steps) {
      const posted = await card(context, made.id, lead.name, { kind: 'progress', machines: [], choice_waiting: false, ...fields });
      assert.equal(posted.status, 202, JSON.stringify(posted.body));
      const listed = await lean();
      assert.equal(listed.progress_stage, expected);
      assert.equal(listed.status.key, expected);
    }
  } finally { await close(context); }
});

test('the list view leaves a planned thread to its plan, even with a progress line', async () => {
  const context = await setup();
  try {
    const made = await thread(context, { project: '/srv/proj', machine: 'hub', message: 'Planned' });
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const data = JSON.parse(await fs.readFile(file)); data.slug = 'some-plan';
    await fs.writeFile(file, JSON.stringify(data));
    const lead = made.sessions.find((s) => s.role === 'lead');
    const posted = await card(context, made.id, lead.name, { kind: 'progress', stage: 'verify', pass: 1, phase: 'clean', machines: [], choice_waiting: false });
    assert.equal(posted.status, 202, JSON.stringify(posted.body));
    const listed = (await api(context, '/threads?view=list')).body.threads.find((t) => t.id === made.id);
    assert.equal(listed.slug, 'some-plan');
    assert.equal(listed.progress_stage, null);
    assert.equal(listed.status.key, 'verified');
  } finally { await close(context); }
});

test('list refreshes changed plan status from a frozen snapshot without locking twice', async () => {
  const context = await setup();
  try {
    const made = await thread(context);
    const worktree = await makeTemp('list-plan-');
    await fs.mkdir(path.join(worktree, 'docs/plans/example'), { recursive: true });
    await fs.writeFile(path.join(worktree, 'docs/plans/example/PLAN.md'), 'status: verifying\n');
    const file = path.join(context.state, 'threads', `${made.id}.json`);
    const data = JSON.parse(await fs.readFile(file)); Object.assign(data, { worktree, slug: 'example', last_status: 'planning' });
    await fs.writeFile(file, JSON.stringify(data));
    const listed = (await api(context, '/threads?view=list')).body.threads.find(t => t.id === made.id);
    assert.equal(listed.status.key, 'verifying');
    assert.equal(JSON.parse(await fs.readFile(file)).last_status, 'verifying');
  } finally { await close(context); }
});

async function seedVisibilityThread(context, id, fields = {}) {
  const { emptyThread } = require('../app/threads.js');
  const record = { ...emptyThread({ machine: 'hub', project: '/srv/proj' }), id, ...fields };
  await fs.mkdir(path.join(context.state, 'threads'), { recursive: true });
  await fs.writeFile(path.join(context.state, 'threads', id + '.json'), JSON.stringify(record));
  return record;
}

test('thread lists include default lanes and preserve explicit stub lanes', async t => {
  const c = await setup(); t.after(() => close(c));
  await seedVisibilityThread(c, 'ordinary');
  for (const id of ['stub', 'next', 'active']) await seedVisibilityThread(c, id, { stub: true, sessions: [] });
  for (const [id, lane] of [['next', 'up_next'], ['active', 'active']]) await api(c, '/boards/items/' + id, { method: 'PUT', body: { project: '/srv/proj', lane } });
  for (const url of ['/threads?view=list', '/threads']) {
    const list = (await api(c, url)).body.threads;
    for (const [id, lane, visible] of [['ordinary', 'active', true], ['stub', 'backlog', false], ['next', 'up_next', true], ['active', 'active', true]]) {
      const item = list.find(x => x.id === id); assert.deepEqual([item.board_lane, item.show_in_threads], [lane, visible]);
    }
  }
});

test('thread list respects empty and custom visible lanes', async t => {
  const c = await setup(); t.after(() => close(c));
  for (const id of ['ordinary', 'back', 'later']) await seedVisibilityThread(c, id);
  for (const [id, lane] of [['back', 'backlog'], ['later', 'someday']]) await api(c, '/boards/items/' + id, { method: 'PUT', body: { project: '/srv/proj', lane } });
  const toggle = (lane, visible) => api(c, '/boards/lanes/' + lane, { method: 'PUT', body: { project: '/srv/proj', visible } });
  await toggle('active', false); await toggle('up_next', false);
  let list = (await api(c, '/threads?view=list')).body.threads;
  for (const id of ['ordinary', 'back', 'later']) assert.equal(list.find(x => x.id === id).show_in_threads, false);
  await toggle('backlog', true); await toggle('someday', true);
  list = (await api(c, '/threads?view=list')).body.threads;
  for (const id of ['back', 'later']) assert.equal(list.find(x => x.id === id).show_in_threads, true);
});

test('deleted multi-repo project threads remain visible', async t => {
  const c = await setup(); t.after(() => close(c));
  const { Hub } = require('../app/hub.js'), settings = require('../app/settings.js');
  const hub = new Hub({ stateDir: c.state }); await hub.init();
  await settings.createMultiRepoProject(hub, { id: 'abcd', name: 'Multi', machine: 'hub', repos: [] });
  await seedVisibilityThread(c, 'retained', { project: 'multi:abcd' });
  for (const lane of ['active', 'up_next']) await api(c, '/boards/lanes/' + lane, { method: 'PUT', body: { project: 'multi:abcd', visible: false } });
  assert.equal((await api(c, '/threads?view=list')).body.threads.find(x => x.id === 'retained').show_in_threads, false);
  await settings.deleteMultiRepoProject(hub, 'abcd');
  const item = (await api(c, '/threads?view=list')).body.threads.find(x => x.id === 'retained');
  assert.deepEqual([item.board_lane, item.show_in_threads], ['active', true]);
});

test('waiting follow-ups use the parent round they were created for', async t => {
  const { Hub } = require('../app/hub.js');
  const threads = require('../app/threads.js');
  const parent = require('./helpers/finished-round.js').finishedRound();
  const dir = await makeTemp('waiting-round-');
  const bin = await makeTemp('waiting-gh-');
  await fs.writeFile(path.join(bin, 'gh'), '#!/bin/sh\nprintf "[]"\n', { mode: 0o755 });
  const oldPath = process.env.PATH; process.env.PATH = `${bin}:${oldPath}`;
  t.after(() => { process.env.PATH = oldPath; });
  const hub = new Hub({ stateDir: dir }); await hub.state.init();
  Object.assign(parent, { machine: 'hub', project: dir });
  await hub.save(parent);
  const made = await threads.createStub(hub, parent, { title: 'New', summary: 'Work', depends_on_parent: true });
  assert.equal(made.parent_round, 2);
  for (const [id, round, created] of [['child1', 1, '2026-01-01T12:00:00Z'], ['child2', 2, '2026-01-03T00:00:00Z'], ['legacy', undefined, '2026-01-01T12:00:00Z']]) {
    await hub.save({ ...made, id, parent_round: round, created_at: created, waiting_on_parent: true, ready: false, sessions: [] });
  }
  await threads.pollWaiting(hub);
  assert.equal((await hub.thread('child1')).ready, true);
  assert.equal((await hub.thread('legacy')).ready, true);
  assert.equal((await hub.thread('child2')).ready, false);
});

test('thread lists expose round labels without round records', async () => {
  const c = await setup(); const t = await thread(c);
  const file = path.join(c.state, 'threads', `${t.id}.json`);
  const original = JSON.parse(await fs.readFile(file));
  const fixtures = require('./helpers/finished-round.js');
  for (const [fixture, expected] of [[fixtures.beforeRound2(), { round_number: 1 }], [fixtures.finishedRound(), { round: { n: 2, title: 'Second round' }, round_number: 2 }]]) {
    await fs.writeFile(file, JSON.stringify({ ...original, cards: fixture.cards, round: fixture.round, rounds: fixture.rounds, _round_start: { receipt: 'secret-receipt' }, slug: null }));
    for (const query of ['', '?view=list']) {
      const row = (await api(c, `/threads${query}`)).body.threads.find(r => r.id === t.id);
      assert.deepEqual(row.round, expected.round); assert.equal(row.round_number, expected.round_number);
      assert.equal('rounds' in row, false); assert.equal('_round_start' in row, false);
    }
  }
});
