'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const { validate } = require('../app/card');
const { judgePr } = require('../app/pr-gate');
const head = 'a'.repeat(40);
const card = { kind: 'done', title: 'Done', can_do: ['Use'], left_as_is: [], pr_url: 'https://github.com/o/r/pull/1', head };
const view = { state: 'OPEN', mergeStateStatus: 'CLEAN', headRefName: 'wc/one', baseRefName: 'main', headRefOid: head, statusCheckRollup: [] };
const thread = { id: 'one', branch: 'wc/one', default_branch: 'main', sessions: [{ name: 'lead', role: 'lead' }], cards: [], pinned: {}, queues: {}, asides: [], archived: false };
const failed = { __typename: 'CheckRun', name: 'tests', status: 'COMPLETED', conclusion: 'FAILURE' };
const pending = { __typename: 'StatusContext', context: 'build', state: 'PENDING' };

test('merge state and identity decisions', () => {
  const cases = [
    [{ state: 'MERGED', statusCheckRollup: [failed, pending] }, true], [{ state: 'MERGED' }, true], [{ state: 'MERGED', headRefOid: 'b'.repeat(40) }, 'the pull request is at bbbbbbb, not aaaaaaa'],
    [{ mergeStateStatus: 'CLEAN', statusCheckRollup: [failed] }, 'checks not passed yet: tests: failed'],
    [{ mergeStateStatus: 'HAS_HOOKS', statusCheckRollup: [pending] }, 'checks not passed yet: build: running'],
    [{ mergeStateStatus: 'CLEAN' }, true], [{ mergeStateStatus: 'HAS_HOOKS' }, true],
    [{ mergeStateStatus: 'BLOCKED', statusCheckRollup: [{ ...failed, conclusion: 'SUCCESS' }] }, true],
    [{ mergeStateStatus: 'BLOCKED', statusCheckRollup: [pending] }, 'checks not passed yet: build: running'],
    [{ mergeStateStatus: 'DIRTY' }, 'the pull request conflicts with main'], [{ mergeStateStatus: 'BEHIND' }, 'main moved on and must be merged in'],
    [{ mergeStateStatus: 'UNSTABLE', statusCheckRollup: [failed] }, 'checks not passed yet: tests: failed'],
    [{ mergeStateStatus: 'UNKNOWN' }, 'GitHub is still working out whether it can merge; try again in a minute'],
    [{ headRefName: 'other' }, "that pull request is not this thread's (its branch is other)"],
    [{ baseRefName: 'other' }, 'that pull request targets other'], [{ state: 'CLOSED' }, 'the pull request is closed'],
  ];
  for (const [change, expected] of cases) assert.deepEqual(judgePr({ ...view, ...change }, thread, card), expected === true ? { ok: true } : { ok: false, reason: expected });
});

async function fixture(script) {
  const dir = await makeTemp('done-gate-'); const bin = path.join(dir, 'bin'); await fs.mkdir(bin);
  const calls = path.join(dir, 'calls');
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\nprintf 'call\\n' >> '${calls}'\n${script}\n`, { mode: 0o755 });
  const old = process.env.PATH; process.env.PATH = `${bin}:${old}`;
  const hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: '' }); await hub.state.init(); await require('../app/settings').update(hub, s => { s.assistant = 'on'; }); await hub.save(structuredClone(thread));
  return { hub, calls, dir, restore: () => { process.env.PATH = old; } };
}
const payload = (extra = {}) => ({ ...card, session: 'lead', thread_id: 'one', ...extra });
const calls = (f) => fs.readFile(f.calls, 'utf8').catch(() => '');

test('hub accepts a matching merged PR', async () => {
  const f = await fixture(`printf '%s' '${JSON.stringify({ ...view, state: 'MERGED' })}'`);
  try { await f.hub.acceptCard(payload()); const saved = await f.hub.state.thread('one'); assert.equal(saved.cards.length, 1); assert.deepEqual(saved._assistant_notices.map(n => n.text), ['Pull request merged']); assert.equal((await calls(f)).trim(), 'call'); await f.hub.pollMerged(); const merged = await f.hub.thread('one'); assert.ok(merged.cards.some(c => c.kind === 'merged')); assert.deepEqual(merged._assistant_notices, saved._assistant_notices); } finally { f.restore(); }
});

test('consecutive already-merged Done cards get one notice each, even before the sweep', async () => {
  const f = await fixture(`printf '%s' '${JSON.stringify({ ...view, state: 'MERGED' })}'`);
  try {
    const first = await f.hub.acceptCard(payload({ delivery_id: 'completion-1' }));
    const secondPayload = payload({ title: 'New Done', delivery_id: 'completion-2' });
    const second = await f.hub.acceptCard(secondPayload);
    assert.notEqual(second.id, first.id);
    await f.hub.acceptCard(secondPayload);
    const saved = await f.hub.thread('one');
    assert.deepEqual(saved._assistant_notices.map(n => n.text), ['Pull request merged', 'Pull request merged']);
    assert.equal(new Set(saved._assistant_notices.map(n => n.id)).size, 2);
    await f.hub.pollMerged();
    const swept = await f.hub.thread('one');
    assert.deepEqual(swept._assistant_notices, saved._assistant_notices);
    assert.equal(swept.cards.filter(c => c.kind === 'merged').length, 1);
  } finally { f.restore(); }
});

test('a package member Done produces its own notice', async () => {
  const f = await fixture(`printf '%s' '${JSON.stringify(view)}'`);
  try {
    const member = await f.hub.thread('one'); member.package_of = 'coordinator'; await f.hub.save(member);
    await f.hub.acceptCard(payload());
    assert.deepEqual((await f.hub.thread('one'))._assistant_notices.map(n => n.text), ['Lead posted Done']);
  } finally { f.restore(); }
});

test('invalid schema and URL skip gh, and refusal never writes the thread', async () => {
  const f = await fixture('exit 1');
  try {
    const file = f.hub.threadPath('one'); const before = await fs.readFile(file, 'utf8');
    for (const value of [undefined, 'xyz', 'A'.repeat(40)]) {
      assert.equal(validate('done', { ...card, head: value }, 'lead').ok, false);
      await assert.rejects(f.hub.acceptCard(payload({ head: value })), /invalid or missing field: head/);
    }
    await assert.rejects(f.hub.acceptCard(payload({ pr_url: 'https://example.com/pull/1' })), /not a GitHub pull request/);
    assert.equal(await calls(f), ''); assert.equal(await fs.readFile(file, 'utf8'), before);
  } finally { f.restore(); }
});

test('gh failures and authentication refusals', async () => {
  for (const [script, reason] of [['exit 1', "couldn't reach GitHub to check the pull request; try again in a minute"], ["echo 'HTTP 403 denied' >&2; exit 1", "the app's GitHub login can't read this pull request: HTTP 403 denied"], ["printf 'no json'", "couldn't reach GitHub to check the pull request; try again in a minute"]]) {
    const f = await fixture(script);
    try { await assert.rejects(f.hub.acceptCard(payload()), { status: 422, message: reason }); } finally { f.restore(); }
  }
});

test('slow gh does not hold the thread lock', async () => {
  const f = await fixture(`sleep 3\nprintf '%s' '${JSON.stringify(view)}'`);
  try {
    const done = f.hub.acceptCard(payload());
    for (let i = 0; i < 100 && !(await calls(f)); i++) await new Promise((r) => setTimeout(r, 10));
    assert.ok(await calls(f));
    const start = Date.now();
    await f.hub.acceptCard({ thread_id: 'one', session: 'lead', kind: 'needs', title: 'Waiting', body: 'Still working' });
    assert.ok(Date.now() - start < 1500);
    await done;
  } finally { f.restore(); }
});

test('target PR uses its head branch only for the exact URL', () => {
  const target = { ...thread, target_pr: { url: card.pr_url, head_branch: 'author/fix' } };
  assert.deepEqual(judgePr({ ...view, headRefName: 'author/fix' }, target, card), { ok: true });
  assert.deepEqual(judgePr({ ...view, headRefName: 'author/fix' }, target, { ...card, pr_url: 'https://github.com/o/r/pull/2' }), { ok: false, reason: "that pull request is not this thread's (its branch is author/fix)" });
  assert.deepEqual(judgePr({ ...view, headRefName: 'author/fix', baseRefName: 'other' }, target, card), { ok: false, reason: 'that pull request targets other' });
});

test('done verification validates and is retained by the hub', async () => {
  const f = await fixture(`printf '%s' '${JSON.stringify(view)}'`);
  try {
    for (const value of [undefined, 'quick', 'skip']) {
      const input = value === undefined ? { ...card } : { ...card, verification: value };
      assert.equal(validate('done', input, 'lead').ok, true);
      await f.hub.acceptCard(payload(value === undefined ? {} : { verification: value }));
      const stored = (await f.hub.thread('one')).cards.at(-1);
      assert.equal(stored.verification, value);
      const notices = (await f.hub.thread('one'))._assistant_notices;
      assert.equal(notices.filter(n => n.text === 'Lead posted Done').length, [undefined, 'quick', 'skip'].indexOf(value) + 1);
    }
    for (const value of ['full', '', null, 1, true, {}, []]) {
      assert.equal(validate('done', { ...card, verification: value }, 'lead').ok, false);
      await assert.rejects(f.hub.acceptCard(payload({ verification: value })), { status: 422 });
    }
    for (const value of ['quick', 'skip']) {
      assert.equal(validate('done', { ...card, verification: value, verified: true }, 'lead').ok, false);
      await assert.rejects(f.hub.acceptCard(payload({ verification: value, verified: true })), { status: 422 });
    }
  } finally { f.restore(); }
});


test('done accepts the saved named branch', async () => {
  const f = await fixture(`printf '%s' '${JSON.stringify({ ...view, headRefName: 'wc/readable/one' })}'`);
  try {
    const saved = await f.hub.thread('one'); saved.branch = 'wc/readable/one'; await f.hub.save(saved);
    await f.hub.acceptCard(payload());
    assert.equal((await f.hub.thread('one')).cards.length, 1);
  } finally { f.restore(); }
});

test('currentDone uses only the current round and its import', () => {
  const { finishedRound } = require('./helpers/finished-round.js');
  const { currentDone } = require('../app/cards.js');
  const thread = finishedRound({ imported: true });
  assert.equal(currentDone(thread), undefined);
  const done = { id: 'new-done', kind: 'done', at: '2026-01-03T00:00:00Z' };
  thread.cards.push(done);
  assert.equal(currentDone(thread), done);
});

test('new singleton cards and approvals leave earlier rounds untouched', () => {
  const { finishedRound } = require('./helpers/finished-round.js');
  const { addCard } = require('../app/cards.js');
  const thread = finishedRound();
  thread.sessions.push({ name: 'new-sub', role: 'sub-lead', live: true, created_at: '2026-01-03T00:00:00Z' });
  for (const kind of ['offer', 'idea', 'deferred', 'progress', 'approval']) {
    const old = thread.cards.find(card => card.kind === kind);
    old.answered = false;
    if (kind === 'progress') Object.assign(old, { tasks: [{ id: 'old' }], done: 1, total: 1, machines: [] });
    const added = addCard(thread, { kind }, { role: 'lead' });
    assert.equal(old.replaced, undefined, kind);
    if (kind === 'progress') assert.equal(added.tasks, undefined);
  }
});

test('offer admission ignores a finished round offer', async () => {
  const { finishedRound } = require('./helpers/finished-round.js');
  const f = await fixture('exit 1');
  try {
    const t = finishedRound();
    Object.assign(t, { id: 'one', queues: {}, asides: [], archived: false });
    await f.hub.save(t);
    const result = await f.hub.acceptCard({ thread_id: 'one', session: 'lead', kind: 'offer', summary: 'New work' });
    assert.equal(result.kind, 'offer');
  } finally { f.restore(); }
});

test('build handoff uses approval, result and builder from the current round', async () => {
  const { finishedRound } = require('./helpers/finished-round.js');
  const { buildHandoff } = require('../app/cards.js');
  const remote = require('../app/remote-plan.js');
  const original = remote.isRemote;
  const t = finishedRound({ imported: true });
  const lead = t.sessions[0];
  let reached = 0;
  remote.isRemote = async () => { reached++; return true; };
  try {
    const stub = { depends_on_parent: true, commits: [], build_handoff: { approval: 'approval', result: 'result' } };
    assert.equal(await buildHandoff({}, t, lead, stub), false);
    assert.equal(reached, 0);
    const approval = { id: 'a2', kind: 'approval', answered: true, answered_action: 'start-building', _build_approved_at: '2026-01-03T00:00:00Z' };
    const result = { id: 'r2', kind: 'result', session: 'sub2', task: 'build', outcome: 'done', commit: 'a'.repeat(40), created_at: '2026-01-03T00:02:00Z' };
    t.cards.push(approval, result);
    t.sessions.push({ name: 'sub2', role: 'sub-lead', started_by: 'lead', created_at: '2026-01-03T00:01:00Z' });
    stub.build_handoff = { approval: 'a2', result: 'r2' };
    assert.equal(await buildHandoff({}, t, lead, stub), false);
    assert.equal(reached, 1, 'current binding reaches the remote repository check');
    t.sessions.at(-1).created_at = '2026-01-01T00:01:00Z';
    assert.equal(await buildHandoff({}, t, lead, stub), false);
    assert.equal(reached, 1, 'earlier builder is rejected');
  } finally { remote.isRemote = original; }
});

test('checks and post-verification admission stay within their round', async () => {
  const { finishedRound } = require('./helpers/finished-round.js');
  const f = await fixture('exit 1');
  try {
    const t = finishedRound();
    Object.assign(t, { id: 'one', queues: {}, asides: [], archived: false });
    t.cards.find(c => c.id === 'post').state = 'running';
    t.cards.find(c => c.id === 'post').answered = false;
    t.cards.push({ ...t.cards.find(c => c.id === 'done'), id: 'done2' });
    await f.hub.save(t);
    const check = { thread_id: 'one', session: 'lead', kind: 'check', head: 'a'.repeat(40), update: 'Checked', steps: [{ where: 'app', do: 'Open', see: 'Works', agent: 'matched' }] };
    assert.equal((await f.hub.acceptCard(check)).kind, 'check');
    await assert.rejects(f.hub.acceptCard(check), /already has a check/);
    assert.equal((await f.hub.acceptCard({ thread_id: 'one', session: 'lead', kind: 'post_verify', head: check.head })).kind, 'post_verify');
    await assert.rejects(f.hub.acceptCard({ thread_id: 'one', session: 'lead', kind: 'post_verify', head: check.head }), /already running/);
    await assert.rejects(f.hub.acceptCard(payload({ head: check.head })), /still running/);
  } finally { f.restore(); }
});

test('reach admission ignores a finished round request', async () => {
  const { finishedRound } = require('./helpers/finished-round.js');
  const peers = require('../app/peers.js');
  const original = peers.reachTarget;
  const f = await fixture('exit 1');
  try {
    const t = finishedRound();
    Object.assign(t, { id: 'one', project: '/one', queues: {}, asides: [], archived: false });
    t.cards.splice(1, 0, { id: 'old-reach', kind: 'reach', answered: false });
    await f.hub.save(t);
    peers.reachTarget = async () => ({ target: { id: 'other', project: '/other', title: 'Other' } });
    const payload = { thread_id: 'one', session: 'lead', kind: 'reach', thread: 'other', why: 'Discuss' };
    assert.equal((await f.hub.acceptCard(payload)).kind, 'reach');
    await assert.rejects(f.hub.acceptCard(payload), /already open/);
  } finally { peers.reachTarget = original; f.restore(); }
});

test('permit admission ignores a finished round permit', async () => {
  const { finishedRound } = require('./helpers/finished-round.js');
  const response = { state: 'OPEN', isCrossRepository: false, isDraft: false, headRefName: 'other/fix', baseRefName: 'main', number: 1, title: 'Fix', author: { login: 'author' } };
  const f = await fixture(`printf '%s' '${JSON.stringify(response)}'`);
  try {
    const t = finishedRound();
    Object.assign(t, { id: 'one', project: '/one', default_branch: 'main', queues: {}, asides: [], archived: false });
    t.cards.splice(1, 0, { id: 'old-permit', kind: 'permit', answered: false });
    await f.hub.save(t);
    f.hub.machines = async () => ({});
    f.hub.state.resolveMachine = async () => null;
    f.hub.pollingThreads = async () => [];
    const request = { thread_id: 'one', session: 'lead', kind: 'permit', pr_url: 'https://github.com/o/r/pull/1', why: 'Fix it' };
    assert.equal((await f.hub.acceptCard(request)).kind, 'permit');
    await assert.rejects(f.hub.acceptCard(request), /permit request is already open/);
  } finally { f.restore(); }
});

test('A: first Done saves the locked two-part list', async () => {
  const { beforeRound2 } = require('./helpers/finished-round.js');
  const f = await fixture(`printf '%s' '${JSON.stringify(view)}'`);
  try {
    const t = beforeRound2();
    Object.assign(t, { id: 'one', branch: 'wc/one', default_branch: 'main', queues: {}, asides: [], archived: false });
    t.cards = t.cards.slice(0, t.cards.findIndex(c => c.id === 'done'));
    await f.hub.save(t);
    await f.hub.acceptCard(payload());
    assert.equal((await f.hub.thread('one')).cards.find(c => c.id === 'deferred').saved, 'open');
  } finally { f.restore(); }
});

test('B: a later Done does not reset a saved list', async () => {
  const { beforeRound2 } = require('./helpers/finished-round.js');
  const f = await fixture(`printf '%s' '${JSON.stringify(view)}'`);
  try {
    const t = beforeRound2();
    Object.assign(t, { id: 'one', branch: 'wc/one', default_branch: 'main', queues: {}, asides: [], archived: false });
    t.cards.find(c => c.id === 'deferred').saved = 'left';
    await f.hub.save(t);
    await f.hub.acceptCard(payload());
    assert.equal((await f.hub.thread('one')).cards.find(c => c.id === 'deferred').saved, 'left');
  } finally { f.restore(); }
});

test('C: two-part follow-up is refused outside packages', async () => {
  const { beforeRound2 } = require('./helpers/finished-round.js');
  const f = await fixture('exit 1');
  try {
    const t = beforeRound2();
    Object.assign(t, { id: 'one', branch: 'wc/one', queues: {}, asides: [], archived: false });
    const stub = { thread_id: 'one', session: 'lead', kind: 'stub', title: 'Later', summary: 'Two-part follow-up for plan first. docs/plans/first/PLAN.md wc/one Later', depends_on_parent: true };
    // A Done from before lists were saved keeps its follow-up thread, or its items would have no home.
    await f.hub.save(t);
    const refusal = await f.hub.acceptCard(stub).then(() => '', error => error.message);
    assert.equal(refusal, '');
    const saved = await f.hub.thread('one');
    saved.cards = saved.cards.filter(c => c.kind !== 'stub');
    saved.cards.find(c => c.id === 'deferred').saved = 'open';
    await f.hub.save(saved);
    await assert.rejects(f.hub.acceptCard(stub), /Keep the two-part list/);
  } finally { f.restore(); }
});

test('D: pins include open saved lists from multiple rounds', async () => {
  const { finishedRound } = require('./helpers/finished-round.js');
  const f = await fixture('exit 1');
  try {
    const t = finishedRound();
    Object.assign(t, { id: 'one', queues: {}, asides: [], archived: false });
    t.cards.find(c => c.id === 'deferred').saved = 'open';
    t.cards.push({ id: 'left-list', kind: 'deferred', saved: 'left', locked: true, mode: 'two-part', bullets: [{ id: 'y', text: 'Not now' }] });
    t.cards.push({ id: 'later-list', kind: 'deferred', saved: 'starting', locked: true, mode: 'two-part', bullets: [{ id: 'x', text: 'More' }] });
    await f.hub.save(t);
    const result = await require('../app/chat.js').chat(f.hub, 'one');
    assert.deepEqual(result.pinned.filter(c => c.saved).map(c => [c.id, c.round_number]), [['deferred', 1], ['later-list', 2]]);
  } finally { f.restore(); }
});
