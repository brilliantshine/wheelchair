'use strict';
// Hot paths read only the thread files they act on: no full allThreads() scan, and no archived
// thread file unless the test names it (viewer-scan-thrash, Spec S2).
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const { emptyThread } = require('../app/threads');
const sessions = require('../app/sessions');
const packages = require('../app/packages');
const autoUpdate = require('../app/auto-update');

// ---- Reusable fixture builder and recorder ------------------------------------------------

const ARCHIVED = Array.from({ length: 30 }, (_, i) => `arch-${String(i).padStart(2, '0')}`);
const PLAIN = Array.from({ length: 6 }, (_, i) => `plain-${i}`);
const past = (ms = 3_600_000) => new Date(Date.now() - ms).toISOString();
const future = (ms = 3_600_000) => new Date(Date.now() + ms).toISOString();

function baseThread(id, project, extra = {}) {
  return { ...emptyThread({ machine: 'hub', project }), id, title: id, provider: 'gpt', updated_at: past(), ...extra };
}

// One archived thread with ended sessions and steps, the bulk that a scan would read.
function archivedThread(id, project, i) {
  const steps = Array.from({ length: 20 }, (_, n) => ({ id: `${id}-s${n}`, label: `step ${n}`, ended_at: past() }));
  return baseThread(id, project, {
    archived: true, updated_at: past(10_000 + i),
    sessions: [{ name: `${id}-lead`, role: 'lead', live: false, status: 'ended', steps, turns: [{ id: 't', ended_at: past() }] }],
    cards: [{ kind: 'note', text: 'history '.repeat(500) }],
    // A processed (non-pending) reconcile mark that names a coordinator: not read by reconcileInto.
    ...(i === 0 ? { package_of: 'pkg-coord', package_item: 'old', _package_reconcile: { pending: false, seq: 1, coordinator: 'pkg-coord' } } : {}),
  });
}

// Threads that each qualify for one S2 kind. `extra` overrides or adds threads by id.
function qualifyingThreads(project) {
  const done = { kind: 'done', id: 'done-1', pr_url: 'https://github.com/owner/repo/pull/1', created_at: past(), title: 'Done' };
  return {
    // waiting_on_parent
    'wait-parent': baseThread('wait-parent', project, { branch: 'wc/wait-parent', sessions: [{ name: 'wait-parent-lead', role: 'lead', live: false, status: 'ended' }] }),
    'wait-child': baseThread('wait-child', project, { depends_on_parent: true, ready: false, parent: 'wait-parent', sessions: [] }),
    // limited_live
    'limit-live': baseThread('limit-live', project, { sessions: [{ name: 'limit-live-w', role: 'worker', live: true, status: 'idle', ready: true, turn_ended: true, limited_until: past(1000), limit_resume: false, queue: [] }] }),
    // waiting_command
    'cmd-wait': baseThread('cmd-wait', project, { cards: [{ id: 'cmd-1', kind: 'command', state: 'waiting', command: 'ls', created_at: past(2 * 3_600_000) }] }),
    // merge_watch (member) + package_merge_watch (coordinator)
    'merge-member': baseThread('merge-member', project, { package_of: 'pkg-coord', package_item: 'a', cards: [done] }),
    'pkg-coord': baseThread('pkg-coord', project, {
      sessions: [{ name: 'pkg-coord-lead', role: 'lead', live: false, status: 'ended' }],
      package: { rev: 1, confirmed_rev: 1, repository: 'github.com/owner/repo', items: [
        { id: 'a', title: 'Member A', needs: [], thread: 'merge-member' },
        { id: 'b', title: 'Member B', needs: [], thread: 'abcdef123456' },
      ] },
    }),
    // retry_waiting (a)-(e)
    'retry-a': baseThread('retry-a', project, { sessions: [{ name: 'retry-a-w', role: 'worker', live: true, status: 'waiting', created_at: past(), pending_start: { role: 'worker' } }] }),
    'retry-b': baseThread('retry-b', project, { _succession: { state: 'promoted', attempt_id: 'att-b', predecessor_stopped_at: null } }),
    'retry-c': baseThread('retry-c', project, { _gated_restart: { phase: 'placement', name: 'retry-c-lead' } }),
    'retry-d': baseThread('retry-d', project, { active_lead: 'retry-d-lead', sessions: [{ name: 'retry-d-lead', role: 'lead', live: true, status: 'idle', ready: true, turn_ended: true, queue: [{ id: 'q1', text: 'queued' }] }] }),
    'retry-e': baseThread('retry-e', project, { sessions: [{ name: 'retry-e-lead', role: 'lead', live: true, status: 'idle', recovery: { attempt: 1 }, restart_hold: true }] }),
    // maybe_active: an open aside, and an aside with an in-flight turn
    'aside-open': baseThread('aside-open', project, { updated_at: past(50), asides: [{ id: 'as1', status: 'open', pending: [{ kind: 'ask', text: 'hi' }], failed: null, turn: null }] }),
    'aside-turn': baseThread('aside-turn', project, { updated_at: past(40), asides: [{ id: 'as2', status: 'closed', pending: [], turn: { id: 'tt' } }] }),
    // project_lead_stop
    'pl-stop': baseThread('pl-stop', project, { project_lead: true, stop_pending: true }),
  };
}

async function buildFixture(t, { edit } = {}) {
  const dir = await makeTemp('scan-hot-');
  const project = path.join(dir, 'project');
  await fs.mkdir(project, { recursive: true });
  // A tiny cache keeps reads honest: a record read twice is read from disk twice.
  const hub = new Hub({ stateDir: path.join(dir, 'state'), updateCheckInterval: 0, maxCacheEntries: 2 });
  await hub.state.init();
  await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hub: { name: 'hub', host: '127.0.0.1', port: 1 } }));
  hub.call = async () => { throw new Error('isolated unreachable machine'); };
  const threads = {};
  ARCHIVED.forEach((id, i) => { threads[id] = archivedThread(id, project, i); });
  for (const id of PLAIN) threads[id] = baseThread(id, project);
  Object.assign(threads, qualifyingThreads(project));
  if (edit) edit(threads, project);
  for (const [id, row] of Object.entries(threads)) if (row) await fs.writeFile(hub.threadPath(id), JSON.stringify(row));
  // Seed the way the hub does at startup, with no timers.
  hub.threadWork.beginSeed();
  try {
    await hub.state.sweepSessionBriefs({ onThread: (row) => {
      if (!hub.threadWork.touchedDuringSeed.has(row.id)) hub.threadWork._applyRaw(row);
    }, shouldStop: () => hub.closed });
  } finally { hub.threadWork.finishSeed([]); }
  hub.initialized = true;
  const rec = recorder(hub);
  t.after(async () => {
    rec.restore();
    await Promise.allSettled([...hub.threadLocks.values(), ...hub.reconcilePromises]);
    await hub.close();
  });
  return { hub, dir, project, threads, rec };
}

// Records every thread file body read (basename without .json), every allThreads call, and the
// ids the hub opened through thread() or threadSnapshot().
function recorder(hub) {
  const reads = new Set(), opened = new Set();
  let scans = 0;
  const read = fs.readFile;
  fs.readFile = async (...args) => {
    const file = String(args[0]);
    if (path.dirname(file) === hub.threadsDir && file.endsWith('.json')) reads.add(path.basename(file, '.json'));
    return read(...args);
  };
  const allThreads = hub.state.allThreads.bind(hub.state);
  hub.state.allThreads = (...args) => { scans++; return allThreads(...args); };
  const thread = hub.thread.bind(hub), snapshot = hub.threadSnapshot.bind(hub);
  hub.thread = (id) => { opened.add(id); return thread(id); };
  hub.threadSnapshot = (id) => { opened.add(id); return snapshot(id); };
  return {
    reads, opened,
    get scans() { return scans; },
    reset() { reads.clear(); opened.clear(); scans = 0; },
    restore() { fs.readFile = read; hub.state.allThreads = allThreads; },
  };
}

function assertNarrow(rec, allowed, label) {
  assert.equal(rec.scans, 0, `${label}: allThreads calls`);
  const extra = [...rec.reads].filter((id) => !allowed.includes(id));
  assert.deepEqual(extra, [], `${label}: unexpected thread files read`);
  assert.deepEqual([...rec.reads].filter((id) => id.startsWith('arch-') && !allowed.includes(id)), [], `${label}: archived file read`);
}

async function withGh(t, dir, script) {
  const bin = path.join(dir, 'bin');
  await fs.mkdir(bin, { recursive: true });
  const log = path.join(dir, 'gh-calls');
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\n${script}\n`, { mode: 0o755 });
  const old = process.env.PATH;
  process.env.PATH = `${bin}:${old}`;
  t.after(() => { process.env.PATH = old; });
  return async () => (await fs.readFile(log, 'utf8').catch(() => '')).trim().split('\n').filter(Boolean);
}

async function settle(hub, until = () => true, label = 'settled') {
  const end = Date.now() + 10_000;
  for (;;) {
    await Promise.allSettled([...hub.threadLocks.values(), ...hub.reconcilePromises]);
    await new Promise((resolve) => setImmediate(resolve));
    if (until() && !hub.threadLocks.size && !hub.reconcilePromises.size) return;
    if (Date.now() > end) assert.fail(`timed out: ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// Starting a waiting session places it through the real balancer.choose, which counts live
// sessions from the has_live_session bucket (Spec S3). The spy only counts calls.
function spyPlacement(t) {
  const balancer = require('../app/balancer');
  const choose = balancer.choose;
  const calls = [];
  balancer.choose = async (...args) => { calls.push(args[1]?.id); return choose(...args); };
  t.after(() => { balancer.choose = choose; });
  return calls;
}

// Records calls to a module function while still running it.
function spyOn(t, module, name) {
  const original = module[name];
  const calls = [];
  module[name] = (...args) => { calls.push(args); return original(...args); };
  t.after(() => { module[name] = original; });
  return calls;
}

const persisted = async (hub, id) => JSON.parse(await fs.readFile(hub.threadPath(id), 'utf8'));

// ---- Tests ---------------------------------------------------------------------------------

test('8. pollWaiting reads only waiting children and their parents, and still marks a merged parent ready', async (t) => {
  const { hub, dir, rec } = await buildFixture(t);
  await withGh(t, dir, `case "$*" in *"pr list"*) printf '[{"number":1}]' ;; *) printf '[]' ;; esac`);
  assert.deepEqual(hub.threadWork.ids('waiting_on_parent'), ['wait-child']);
  rec.reset();
  await hub.pollWaiting();
  assertNarrow(rec, ['wait-child', 'wait-parent'], 'pollWaiting');
  const child = await persisted(hub, 'wait-child');
  assert.equal(child.ready, true);
  assert.equal(hub.threadWork.has('waiting_on_parent', 'wait-child'), false, 'leaves its bucket after the save');
});

test('9. releaseLimits opens only live limited threads and still releases a passed limit', async (t) => {
  const { hub, rec } = await buildFixture(t);
  assert.deepEqual(hub.threadWork.ids('limited_live'), ['limit-live']);
  rec.reset();
  await sessions.releaseLimits(hub);
  await settle(hub);
  assertNarrow(rec, ['limit-live'], 'releaseLimits');
  assert.ok(rec.opened.has('limit-live'));
  const thread = await persisted(hub, 'limit-live');
  assert.equal(thread.sessions[0].limited_until, undefined, 'the passed limit was released');
  assert.equal(hub.threadWork.has('limited_live', 'limit-live'), false, 'leaves its bucket after the save');
});

test('10. expireCommands reads only threads with a waiting command and still expires it', async (t) => {
  const { hub, rec } = await buildFixture(t);
  assert.deepEqual(hub.threadWork.ids('waiting_command'), ['cmd-wait']);
  rec.reset();
  await hub.expireCommands();
  await settle(hub);
  assertNarrow(rec, ['cmd-wait'], 'expireCommands');
  const thread = await persisted(hub, 'cmd-wait');
  assert.equal(thread.cards.find((card) => card.id === 'cmd-1').state, 'expired');
  assert.equal(hub.threadWork.has('waiting_command', 'cmd-wait'), false, 'leaves its bucket after the save');
});

test('11. pollMerged reads only watched threads, package coordinators and their members, through reconcileInto', async (t) => {
  const { hub, dir, rec } = await buildFixture(t);
  const ghCalls = await withGh(t, dir, `case "$*" in
  *"pr view"*) printf '{"state":"MERGED"}' ;;
  *"pr list"*) printf '[{"url":"https://github.com/owner/repo/pull/9","headRefName":"wc/abcdef123456"}]' ;;
  *) printf '[]' ;;
esac`);
  assert.deepEqual(hub.threadWork.ids('merge_watch'), ['merge-member']);
  assert.deepEqual(hub.threadWork.ids('package_merge_watch'), ['pkg-coord']);
  let reconciles = 0;
  rec.reset();
  await threadsPollMerged(hub, () => reconciles++);
  await settle(hub);
  assertNarrow(rec, ['merge-member', 'pkg-coord', 'abcdef123456'], 'pollMerged');
  const member = await persisted(hub, 'merge-member');
  assert.ok(member.cards.some((card) => card.kind === 'merged'), 'part 1 still records the merge');
  const coordinator = await persisted(hub, 'pkg-coord');
  assert.equal(coordinator.package.items.find((item) => item.id === 'b').merged_url, 'https://github.com/owner/repo/pull/9', 'part 2 still records an away member');
  assert.ok(reconciles > 0, 'reconcileInto ran');
  assert.equal((await ghCalls()).filter((line) => line.includes('pr list')).length, 1);
  assert.equal(hub.threadWork.has('merge_watch', 'merge-member'), false, 'the merged member leaves its bucket after the save');
});

// Runs pollMerged with a counter on reconcileInto's record loader (hub.threadWork.candidateIds
// for package_reconcile_pending is called only from reconcileInto).
async function threadsPollMerged(hub, onReconcile) {
  const candidateIds = hub.threadWork.candidateIds.bind(hub.threadWork);
  hub.threadWork.candidateIds = (h, kind) => { if (kind === 'package_reconcile_pending') onReconcile(); return candidateIds(h, kind); };
  try { await hub.pollMerged(); } finally { hub.threadWork.candidateIds = candidateIds; }
}

test('12. periodic reconcileAll reads only the coordinator, its members and pending marks', async (t) => {
  const { hub, rec } = await buildFixture(t, { edit: (threads) => {
    threads['merge-member']._package_reconcile = { pending: true, seq: 3, coordinator: 'pkg-coord' };
    threads['merge-member'].cards = [];
  } });
  assert.deepEqual(hub.threadWork.ids('package_reconcile').sort(), ['merge-member']);
  assert.deepEqual(hub.threadWork.ids('package_reconcile_pending'), ['merge-member']);
  rec.reset();
  await packages.reconcileAll(hub);
  await settle(hub);
  assertNarrow(rec, ['pkg-coord', 'merge-member', 'gone-member'], 'reconcileAll');
  assert.equal(rec.reads.has('arch-00'), false, 'an archived thread with a processed mark is not read');
  const member = await persisted(hub, 'merge-member');
  assert.equal(member._package_reconcile.pending, false, 'the pending mark was processed');
  assert.equal(hub.threadWork.has('package_reconcile_pending', 'merge-member'), false, 'leaves its bucket after the save');
  assert.equal(hub.threadWork.has('package_reconcile', 'merge-member'), false);
});

test('13. retryWaiting reads only its bucket, one subtest per arm', async (t) => {
  const arms = { a: 'retry-a', b: 'retry-b', c: 'retry-c', d: 'retry-d', e: 'retry-e', f: 'retry-f' };
  for (const [arm, id] of Object.entries(arms)) {
    await t.test(`(${arm}) ${id}`, async (st) => {
      // Only this arm's thread qualifies: the others are dropped from the fixture.
      const { hub, rec } = await buildFixture(st, { edit: (threads, project) => {
        // (f): a sub-lead awaiting the reply to a start from waiting (awaitingWaitingReceipt).
        threads['retry-f'] = baseThread('retry-f', project, { sessions: [{ name: 'retry-f-sl', role: 'sub-lead', live: true, status: 'starting', created_at: past(), unanswered_start: { body: { thread_id: 'retry-f', role: 'sub-lead', name: 'retry-f-sl' }, from_waiting: true } }] });
        for (const other of Object.values(arms)) if (other !== id) delete threads[other];
      } });
      assert.deepEqual(hub.threadWork.ids('retry_waiting'), [id]);
      const locked = [];
      for (const name of ['withThread', 'withCoordinatedThread']) {
        const original = hub[name].bind(hub);
        hub[name] = (lockId, work) => { locked.push(lockId); return original(lockId, work); };
      }
      const placed = spyPlacement(st);
      const succession = require('../app/succession');
      const reconciled = spyOn(st, succession, 'reconcile');
      const gated = spyOn(st, succession, 'reconcileGated');
      const receipts = [];
      hub.client.startReceipt = async (machine, body) => { receipts.push(body.thread_id); throw Object.assign(new Error('isolated'), { status: 503 }); };
      // Placement for (a) counts live sessions, so it may read the has_live_session bucket too.
      const allowed = arm === 'a' ? [id, ...hub.threadWork.ids('has_live_session')] : [id];
      rec.reset();
      await sessions.retryWaiting(hub).catch(() => {});
      await settle(hub);
      assertNarrow(rec, allowed, `retryWaiting (${arm})`);
      assert.ok(rec.opened.has(id), `${id} is still read`);
      if (['a', 'd', 'e', 'f'].includes(arm)) assert.ok(locked.includes(id), `${id} is still acted on under its lock`);
      if (arm === 'a') assert.deepEqual(placed, [id], 'the waiting start reached the real balancer');
      if (arm === 'b') assert.deepEqual(reconciled.map((args) => args.slice(1)), [[id, 'att-b']], 'the promoted succession is still reconciled');
      if (arm === 'c') assert.deepEqual(gated.map((args) => args[1]), [id], 'the gated restart is still reconciled');
      if (arm === 'f') assert.deepEqual(receipts, [id], 'the start from waiting still asks for its receipt');
    });
  }
  await t.test('a thread that stops qualifying leaves the bucket', async (st) => {
    const { hub } = await buildFixture(st);
    assert.equal(hub.threadWork.has('retry_waiting', 'retry-d'), true);
    const thread = await hub.thread('retry-d');
    thread.sessions[0].queue = [];
    await hub.save(thread);
    assert.equal(hub.threadWork.has('retry_waiting', 'retry-d'), false);
  });
});

test('14. Hub.event with a reading runs retryWaiting without a scan', async (t) => {
  const { hub, rec } = await buildFixture(t, { edit: (threads, project) => {
    threads['reader'] = baseThread('reader', project, { sessions: [{ name: 'reader-w', role: 'worker', live: true, status: 'idle', ready: true, turn_ended: false, account: 'default-gpt', provider: 'gpt' }] });
  } });
  let scansInRetry = null, retried = 0;
  const retryWaiting = sessions.retryWaiting;
  sessions.retryWaiting = async (h) => { retried++; const before = rec.scans; try { return await retryWaiting(h); } finally { scansInRetry = rec.scans - before; } };
  t.after(() => { sessions.retryWaiting = retryWaiting; });
  const placed = spyPlacement(t);
  rec.reset();
  await hub.event({ thread_id: 'reader', session: 'reader-w', type: 'usage', reading: { account: 'default-gpt', at: new Date().toISOString(), five_hour: null, week: { used: 1, resets_at: future() } } });
  await settle(hub, () => scansInRetry !== null, 'background waiting-launch retry');
  assert.equal(retried, 1, 'the reading triggered retryWaiting');
  assert.equal(scansInRetry, 0, 'retryWaiting made no allThreads call');
  assert.ok(placed.includes('retry-a'), 'the waiting start reached the real balancer');
  assertNarrow(rec, ['reader', ...hub.threadWork.ids('retry_waiting'), ...hub.threadWork.ids('has_live_session')], 'Hub.event');
});

test('15. markMachineSeen -> machineSeen reads only project leads with a pending stop', async (t) => {
  const { hub, rec } = await buildFixture(t);
  assert.deepEqual(hub.threadWork.ids('project_lead_stop'), ['pl-stop']);
  rec.reset();
  await hub.markMachineSeen('hub');
  const end = Date.now() + 10_000;
  while (!rec.opened.has('pl-stop') || hub.projectLeadRetries?.size) {
    if (Date.now() > end) assert.fail('machineSeen did not run');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  await settle(hub);
  assertNarrow(rec, ['pl-stop'], 'machineSeen');
});

// Today's activeTurns over every thread: the reference result for test 16.
function referenceActiveTurns(all) {
  let count = 0;
  const threads = [];
  for (const thread of all) {
    if (thread.archived) continue;
    let active = 0;
    for (const s of thread.sessions || []) {
      const held = Boolean(s.switching || s.permission_open || s.needs_open || (s.limited_until && Date.parse(s.limited_until) > Date.now()));
      if (s.live === true && s.status !== 'waiting' && (!s.ready || s.status === 'starting' || !s.turn_ended || (Array.isArray(s.queue) && s.queue.length && !held) || (Array.isArray(s.steps) && s.steps.some(step => !step.ended_at)) || (Array.isArray(s.turns) && s.turns.some(turn => !turn.ended_at)))) active++;
    }
    for (const aside of thread.asides || []) if (aside.turn || (aside.status === 'open' && Array.isArray(aside.pending) && aside.pending.length && !aside.failed)) active++;
    if (active) { count += active; threads.push({ id: thread.id, title: thread.title }); }
  }
  return { busy: count > 0, count, threads };
}

test('16. flushPending reads only maybe_active threads and the busy result equals the full scan', async (t) => {
  const limitMs = 400;
  const { hub, rec } = await buildFixture(t, { edit: (threads, project) => {
    threads['held-queue'] = baseThread('held-queue', project, { updated_at: past(10), sessions: [{ name: 'held-w', role: 'worker', live: true, status: 'idle', ready: true, turn_ended: true, queue: [{ id: 'q', text: 'later' }], limited_until: future(limitMs) }] });
    threads['arch-live'] = baseThread('arch-live', project, { archived: true, updated_at: past(5), sessions: [{ name: 'arch-live-w', live: true, ready: false }] });
  } });
  const expectedIds = hub.threadWork.ids('maybe_active').sort();
  assert.ok(['aside-open', 'aside-turn', 'held-queue', 'limit-live', 'retry-d'].every((id) => expectedIds.includes(id)));
  assert.equal(expectedIds.includes('arch-live'), false);
  hub.pending_auto_update = true;
  const full = async () => { const all = await hub.state.allThreads(); return referenceActiveTurns(all); };

  const before = await full();
  rec.reset();
  const got = await autoUpdate.activeTurns(hub);
  await autoUpdate.flushPending(hub);
  assertNarrow(rec, expectedIds, 'activeTurns before the limit passes');
  assert.deepEqual(got, before);
  assert.ok(got.threads.some((row) => row.id === 'aside-turn'), 'an in-flight aside turn still defers the update');
  assert.equal(got.threads.some((row) => row.id === 'held-queue'), false, 'queued work held by the limit is idle');
  assert.equal(hub.pending_auto_update, true, 'a busy hub keeps the update pending');

  await new Promise((resolve) => setTimeout(resolve, limitMs + 100));
  const after = await full();
  rec.reset();
  const gotAfter = await autoUpdate.activeTurns(hub);
  assertNarrow(rec, expectedIds, 'activeTurns after the limit passes');
  assert.deepEqual(gotAfter, after);
  assert.ok(gotAfter.threads.some((row) => row.id === 'held-queue'), 'queued work counts once the limit passes');
  assert.deepEqual(gotAfter.threads.map((row) => row.id), after.threads.map((row) => row.id), 'newest-updated first');
});

// ---- Spec S1 and S3 ---------------------------------------------------------------------------

// Production-style threads: 12-hex ids and `wc-<id>-` session names (Spec S1).
const HA = 'a1a1a1a1a1a1', HB = 'b2b2b2b2b2b2', HC = 'c3c3c3c3c3c3', HX = 'ffffffffffff';
const leadOf = (id) => `wc-${id}-lead`;
function withHexThreads(threads, project) {
  const lead = (id, extra = {}) => ({ name: leadOf(id), role: 'lead', live: true, status: 'idle', ready: true, turn_ended: true, queue: [], created_at: past(), ...extra });
  threads[HA] = baseThread(HA, project, { title: 'Alpha', updated_at: past(30), cli: 'codex', sessions: [lead(HA, { account: 'default-gpt', provider: 'gpt', cli: 'codex', template_id: 'tpl-live' })] });
  threads[HB] = baseThread(HB, project, { title: 'Beta', updated_at: past(20), cli: 'codex', sessions: [lead(HB)] });
  // An archived thread whose ended lead still has a brief.
  threads[HC] = baseThread(HC, project, { title: 'Gamma', archived: true, updated_at: past(25), sessions: [{ name: leadOf(HC), role: 'lead', live: false, status: 'ended', brief: 'the archived brief' }] });
  // An archived thread with a live session: the live counters still count it.
  threads['arch-live'] = baseThread('arch-live', project, { archived: true, updated_at: past(5), sessions: [{ name: 'arch-live-w', role: 'worker', live: true, ready: false, account: 'default-gpt', provider: 'gpt', cli: 'codex', template_id: 'tpl-live' }] });
}

async function callRoute(hub, method, urlPath, body, machineAuthenticated = false) {
  let status = 200, payload = null;
  const response = { setHeader() {}, writeHead(code) { status = code; }, end(text) { payload = text ? JSON.parse(text) : null; } };
  const request = { method, url: `/wheelchair/api${urlPath}`, headers: { 'content-type': 'application/json' }, async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)); } };
  try { await require('../app/routes').handle(hub, request, response, new URL(`http://localhost/wheelchair/api${urlPath}`), machineAuthenticated); }
  catch (error) { return { status: error.status || 500, body: { error: error.message } }; }
  return { status, body: payload };
}

test('1. sessionRequest by a 12-hex name reads only that thread', async (t) => {
  const { hub, rec } = await buildFixture(t, { edit: withHexThreads });
  rec.reset();
  const listed = await hub.sessionRequest({ calling_session: leadOf(HA), action: 'list' });
  assertNarrow(rec, [HA], 'sessionRequest');
  assert.ok(JSON.stringify(listed).includes(leadOf(HA)), 'the caller thread resolved');
  assert.deepEqual([...rec.opened].filter((id) => id !== HA), []);
});

test('2. sessionRequest by a fixture-style name still resolves with one scan per lookup', async (t) => {
  const { hub, rec } = await buildFixture(t, { edit: (threads, project) => {
    threads['plain-0'] = baseThread('plain-0', project, { sessions: [{ name: 'fixture-lead', role: 'lead', live: true, status: 'idle', ready: true, turn_ended: true, queue: [] }] });
  } });
  rec.reset();
  const listed = await hub.sessionRequest({ calling_session: 'fixture-lead', action: 'list' });
  assert.ok(JSON.stringify(listed).includes('fixture-lead'));
  assert.equal(rec.scans, 2, 'Hub.sessionRequest and sessions.sessionRequest each scan once');
});

test('3. an unknown 12-hex-style name returns 404 without a scan', async (t) => {
  const { hub, rec } = await buildFixture(t, { edit: withHexThreads });
  const threads = require('../app/threads');
  rec.reset();
  for (const name of [leadOf(HX), `wc-${HA}-ghost`]) {
    await assert.rejects(threads.threadBySession(hub, name), (error) => error.status === 404 && error.message === 'calling session is unknown');
    await assert.rejects(hub.sessionRequest({ calling_session: name, action: 'list' }), (error) => error.status === 404 && error.message === 'calling session is unknown');
  }
  assertNarrow(rec, [HX, HA], 'unknown name');
});

test('5. /sessions/<n>/brief for a session in an archived thread reads only that file', async (t) => {
  const { hub, rec } = await buildFixture(t, { edit: withHexThreads });
  rec.reset();
  const result = await callRoute(hub, 'GET', `/sessions/${leadOf(HC)}/brief`);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.equal(result.body.brief, 'the archived brief');
  assertNarrow(rec, [HC], 'brief');
});

test('6. /keys and board POST resolve the caller from its name alone', async (t) => {
  const { hub, rec } = await buildFixture(t, { edit: withHexThreads });
  rec.reset();
  const keys = await callRoute(hub, 'POST', `/sessions/${leadOf(HA)}/keys`, { keys: 'x' });
  assert.notEqual(keys.body?.error, 'session is read-only', 'the session resolved');
  assert.equal((await callRoute(hub, 'POST', `/sessions/${leadOf(HX)}/keys`, { keys: 'x' })).body.error, 'session is read-only');
  assertNarrow(rec, [HA, HX], '/keys');
  rec.reset();
  const board = await callRoute(hub, 'POST', '/machine/board', { action: 'groups', calling_session: leadOf(HA) }, true);
  assert.equal(board.status, 200, JSON.stringify(board.body));
  assert.equal(board.body.ok, true);
  const refused = await callRoute(hub, 'POST', '/machine/board', { action: 'groups', calling_session: leadOf(HX) }, true);
  assert.equal(refused.status, 403);
  assertNarrow(rec, [HA, HX], 'board POST');
});

test('7. a cross-thread message card resolves the target lead by name', async (t) => {
  const { hub, rec } = await buildFixture(t, { edit: withHexThreads });
  hub.deliver = async () => {};
  rec.reset();
  await hub.acceptCard({ thread_id: HA, session: leadOf(HA), kind: 'message', to: leadOf(HB), text: 'hello' });
  await settle(hub);
  assertNarrow(rec, [HA, HB], 'message card');
  const target = await persisted(hub, HB);
  assert.match(target.sessions[0].queue.at(-1).text, /hello/);
  rec.reset();
  await assert.rejects(hub.acceptCard({ thread_id: HA, session: leadOf(HA), kind: 'message', to: leadOf(HX), text: 'hello' }), (error) => error.status === 422 && error.message === 'no lead by that name');
  assertNarrow(rec, [HA, HX], 'unknown target');
});

test('17. live-session counters read only the has_live_session bucket', async (t) => {
  const { hub, rec } = await buildFixture(t, { edit: withHexThreads });
  const live = hub.threadWork.ids('has_live_session');
  assert.ok(live.includes(HA) && live.includes('arch-live'));
  assert.equal(live.includes(HC), false);
  const usage = require('../app/usage'), settings = require('../app/settings'), harnesses = require('../app/harnesses');
  const balancer = require('../app/balancer'), policy = require('../app/succession-policy');
  // References from a full scan, as the counters computed them before.
  const all = await hub.state.allThreads();
  const liveOn = (account) => all.reduce((n, row) => n + row.sessions.filter((s) => s.live && s.account === account).length, 0);
  const gptThreads = all.filter((row) => row.sessions.some((s) => s.live && (s.provider || row.provider) === 'gpt')).length;

  rec.reset();
  const summary = await usage.summary(hub);
  assertNarrow(rec, live, 'usage.summary');
  const gpt = summary.providers.gpt.accounts.find((account) => account.id === 'default-gpt');
  assert.equal(liveOn('default-gpt'), 2);
  assert.equal(gpt.live_sessions, 2, 'counts the live lead and the live session in an archived thread');

  rec.reset();
  const described = await settings.describe(hub);
  assertNarrow(rec, live, 'settings.describe');
  assert.ok(JSON.stringify(described).length > 0);

  rec.reset();
  const harness = await harnesses.describe(hub);
  assertNarrow(rec, live, 'harnesses.describe');
  assert.equal(harness.threads_using.gpt, gptThreads);

  const thread = await hub.thread(HA);
  rec.reset();
  await balancer.choose(hub, thread, 'worker', 'standard').catch(() => {});
  assertNarrow(rec, live, 'balancer.choose');

  rec.reset();
  await policy.chooseSuccessor(hub, thread, thread.sessions[0], { excludeAccounts: [] }).catch(() => {});
  assertNarrow(rec, live, 'chooseSuccessor');
});

test('18. listLeads, reachTarget, commandOutcome and project-switch status read only what they name', async (t) => {
  const { hub, rec } = await buildFixture(t, { edit: withHexThreads });
  const peers = require('../app/peers'), cards = require('../app/cards');
  const caller = await hub.thread(HA);

  const nonArchived = hub.threadWork.ids('non_archived');
  rec.reset();
  const { leads } = await peers.listLeads(hub, caller);
  assertNarrow(rec, nonArchived, 'listLeads');
  // The reference is today's code path: a full scan, already sorted newest-updated first.
  hub.initialized = false;
  const reference = await peers.listLeads(hub, caller);
  hub.initialized = true;
  assert.deepEqual(leads, reference.leads);
  assert.ok(leads.some((entry) => entry.thread === HB));
  const updated = Object.fromEntries((await hub.state.allThreads()).map((row) => [row.id, row.updated_at]));
  const order = leads.map((entry) => entry.thread);
  assert.deepEqual(order, [...order].sort((a, b) => String(updated[b]).localeCompare(String(updated[a]))), 'newest-updated first');

  rec.reset();
  assert.equal((await peers.reachTarget(hub, caller, HB)).target?.id, HB);
  for (const id of [HX, 'Not An Id!', null]) assert.equal((await peers.reachTarget(hub, caller, id)).reason, 'no such thread');
  assertNarrow(rec, [HB, HX], 'reachTarget');

  rec.reset();
  const outcome = await cards.commandOutcome(hub, { id: 'cmd-1', thread_id: 'cmd-wait', delivery_id: 'delivery', state: 'running' });
  assert.equal(outcome.state, 'running');
  for (const id of [HX, 'Not An Id!']) await assert.rejects(cards.commandOutcome(hub, { id: 'cmd-1', thread_id: id, delivery_id: 'delivery', state: 'running' }), (error) => error.status === 409);
  assertNarrow(rec, ['cmd-wait', HX], 'commandOutcome');

  const statuses = [{ active_thread_id: null }, { active_thread_id: HB }, { active_thread_id: HX }];
  const titles = [];
  hub.client.tryCheckout = async () => statuses.shift();
  for (let i = 0; i < 3; i++) {
    rec.reset();
    const result = await callRoute(hub, 'GET', `/threads/${HA}/try`);
    assert.equal(result.status, 200, JSON.stringify(result.body));
    titles.push(result.body.active_thread_title);
    assertNarrow(rec, [HA, HB, HX], 'project-switch status');
  }
  assert.deepEqual(titles, [null, 'Beta', null]);
});

test('follow reconciliation uses indexed destinations and only reads followed sources', async (t) => {
  const follow = require('../app/project-follow');
  const { hub, rec } = await buildFixture(t, { edit(threads, project) {
    threads['follow-dest'] = baseThread('follow-dest', project, {
      project_lead: true,
      _project_follows: { 'arch-00': { status: 'retired' }, 'arch-01': { status: 'paused', observed_through_seq: 0 } },
    });
  } });
  await follow.reconcileSource(hub, 'arch-00');
  assertNarrow(rec, ['follow-dest'], 'retired source');
  assert.equal(rec.opened.has('arch-00'), false);
  rec.reset();
  await follow.reconcileAll(hub, { startup: true });
  assertNarrow(rec, ['follow-dest', 'arch-01'], 'startup follow reconciliation');
  assert.equal(rec.opened.has('arch-01'), true);
});

test('pre-init writes do not schedule background follow sweeps', async (t) => {
  const follow = require('../app/project-follow');
  const { hub, rec } = await buildFixture(t);
  hub.initialized = false;
  follow.afterThreadWrite(hub, { id: 'arch-00' });
  hub.state.afterSettingsWrite({});
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(rec.scans, 0);
  assert.equal(hub._projectFollowScheduled?.size || 0, 0);
  hub.initialized = true;
});
