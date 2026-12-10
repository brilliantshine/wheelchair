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
        { id: 'b', title: 'Member B', needs: [], thread: 'gone-member' },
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

// Starting a waiting session places it through balancer.choose, whose scan is S3's (test 17).
// These tests measure only the job's own selection, so placement refuses without scanning.
function stubPlacement(t) {
  const balancer = require('../app/balancer');
  const choose = balancer.choose;
  balancer.choose = async () => { throw Object.assign(new Error('placement is stubbed in this test'), { status: 503 }); };
  t.after(() => { balancer.choose = choose; });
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
  *"pr list"*) printf '[{"url":"https://github.com/owner/repo/pull/9"}]' ;;
  *) printf '[]' ;;
esac`);
  assert.deepEqual(hub.threadWork.ids('merge_watch'), ['merge-member']);
  assert.deepEqual(hub.threadWork.ids('package_merge_watch'), ['pkg-coord']);
  let reconciles = 0;
  rec.reset();
  await threadsPollMerged(hub, () => reconciles++);
  await settle(hub);
  assertNarrow(rec, ['merge-member', 'pkg-coord', 'gone-member'], 'pollMerged');
  const member = await persisted(hub, 'merge-member');
  assert.ok(member.cards.some((card) => card.kind === 'merged'), 'part 1 still records the merge');
  const coordinator = await persisted(hub, 'pkg-coord');
  assert.equal(coordinator.package.items.find((item) => item.id === 'b').merged_url, 'https://github.com/owner/repo/pull/9', 'part 2 still records an away member');
  assert.ok(reconciles > 0, 'reconcileInto ran');
  assert.ok((await ghCalls()).some((line) => line.includes('wc/gone-member')));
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
  const arms = { a: 'retry-a', b: 'retry-b', c: 'retry-c', d: 'retry-d', e: 'retry-e' };
  for (const [arm, id] of Object.entries(arms)) {
    await t.test(`(${arm}) ${id}`, async (st) => {
      // Only this arm's thread qualifies: the others are dropped from the fixture.
      const { hub, rec } = await buildFixture(st, { edit: (threads) => {
        for (const other of Object.values(arms)) if (other !== id) delete threads[other];
      } });
      assert.deepEqual(hub.threadWork.ids('retry_waiting'), [id]);
      const locked = [];
      for (const name of ['withThread', 'withCoordinatedThread']) {
        const original = hub[name].bind(hub);
        hub[name] = (lockId, work) => { locked.push(lockId); return original(lockId, work); };
      }
      stubPlacement(st);
      rec.reset();
      await sessions.retryWaiting(hub).catch(() => {});
      await settle(hub);
      assertNarrow(rec, [id], `retryWaiting (${arm})`);
      assert.ok(rec.opened.has(id), `${id} is still read`);
      if (['a', 'd', 'e'].includes(arm)) assert.ok(locked.includes(id), `${id} is still acted on under its lock`);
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
  stubPlacement(t);
  rec.reset();
  await hub.event({ thread_id: 'reader', session: 'reader-w', type: 'usage', reading: { account: 'default-gpt', at: new Date().toISOString(), five_hour: null, week: { used: 1, resets_at: future() } } });
  await settle(hub);
  assert.equal(retried, 1, 'the reading triggered retryWaiting');
  assert.equal(scansInRetry, 0, 'retryWaiting made no allThreads call');
  assertNarrow(rec, ['reader', ...hub.threadWork.ids('retry_waiting')], 'Hub.event');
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
