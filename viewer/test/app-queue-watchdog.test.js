'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const { emptyThread } = require('../app/threads');
const { addCard } = require('../app/cards');
const checks = require('../app/delivery-checks');
const sessions = require('../app/sessions');

function makeState(nowMs = 1_700_000_000_000) {
  const target = {
    name: 'worker-1',
    role: 'worker',
    live: true,
    ready: true,
    turn_ended: true,
    queue: [{ id: 'q1', text: 'hello', at: new Date(nowMs - 180_000).toISOString() }],
  };
  const thread = { id: 't1', sessions: [target], cards: [], pinned: {}, delivered_ids: [] };
  const hub = { now: () => nowMs };
  return { hub, thread, target, nowMs };
}

const stalledCards = thread => thread.cards.filter(c => c.reason === 'queue_stalled');

test('T12: watchdog idle case fires after 3 min with blocking condition and respects all exclusions', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.retain_queue = true; // blocked without an active _message_start chain

  // Before 3 min: does not fire
  target.queue[0].at = new Date(nowMs - 179_999).toISOString();
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs }), false);
  assert.equal(stalledCards(thread).length, 0);

  // All legitimate holds exclude firing even past 3 min
  target.queue[0].at = new Date(nowMs - 200_000).toISOString();
  const exclusions = [
    () => { target.limited_until = new Date(nowMs + 60_000).toISOString(); return () => { delete target.limited_until; }; },
    () => { target.compacting = true; return () => { delete target.compacting; }; },
    () => { target.switching = true; return () => { delete target.switching; }; },
    () => { target.recovery = { id: 'r1' }; return () => { delete target.recovery; }; },
    () => { thread.handed_off = { at: new Date(nowMs).toISOString() }; return () => { delete thread.handed_off; }; },
    () => { thread._archive_input_hold = true; return () => { delete thread._archive_input_hold; }; },
    () => { target.permission_open = true; return () => { delete target.permission_open; }; },
    () => { target.prompt_hold = { card: 'p1', reason: 'draft' }; return () => { delete target.prompt_hold; }; },
    () => { target._message_start = { chain_id: 'c1', settled: false }; return () => { delete target._message_start; }; },
    () => {
      const c = addCard(thread, { kind: 'needs', title: 'Stuck', reason: 'prompt_stuck', body: 'stuck' }, { system: true, session: target.name });
      return () => { c.answered = true; };
    },
    () => {
      // follow-update gate: ordinary message while follow_update turn is active on a project lead
      thread.project_lead = true;
      target.role = 'lead';
      target._follow_update_turn = { state: 'active' };
      return () => { delete thread.project_lead; target.role = 'worker'; delete target._follow_update_turn; };
    },
  ];
  for (const applyHold of exclusions) {
    const undo = applyHold();
    assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs }), false);
    assert.equal(stalledCards(thread).length, 0);
    undo();
  }

  // With no exclusion and canDeliver false after 3 min: fires with blocking condition
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs }), true);
  const cards = stalledCards(thread);
  assert.equal(cards.length, 1);
  assert.equal(cards[0].kind, 'needs');
  assert.equal(cards[0].system, true);
  assert.match(cards[0].body, /retain_queue/);
  assert.equal(target.needs_open, undefined);
});

test('T13: watchdog ended-session case fires for worker after 3 min, never for lead', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.live = false;
  target.queue[0].at = new Date(nowMs - 180_000).toISOString();

  // Lead does not get a watchdog card
  target.role = 'lead';
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs }), false);
  assert.equal(stalledCards(thread).length, 0);

  // Worker gets a watchdog card
  target.role = 'worker';
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs }), true);
  assert.equal(stalledCards(thread).length, 1);
  assert.match(stalledCards(thread)[0].body, /ended/);
});

test('T14: watchdog busy case fires only after 30 min without transcript activity', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.turn_ended = false;
  target.turn_started_at = new Date(nowMs - 40 * 60 * 1000).toISOString();
  target.queue[0].at = new Date(nowMs - 35 * 60 * 1000).toISOString();

  // Recent step activity 10 min ago -> does NOT fire
  target.steps = [{ id: 's1', started_at: new Date(nowMs - 10 * 60 * 1000).toISOString() }];
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs }), false);
  assert.equal(stalledCards(thread).length, 0);

  // Stale step activity 31 min ago -> fires
  target.steps = [{ id: 's1', started_at: new Date(nowMs - 31 * 60 * 1000).toISOString(), ended_at: new Date(nowMs - 30 * 60 * 1000).toISOString() }];
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs }), true);
  assert.equal(stalledCards(thread).length, 1);
  assert.match(stalledCards(thread)[0].body, /30 minutes/);
});

test('T15: watchdog auto-resolves on head delivery/removal, never sets needs_open, at most one per target', async t => {
  let now = Date.now();
  const hub = new Hub({
    stateDir: await makeTemp('watchdog-int-'),
    now: () => now,
    queueRetryInterval: 600_000,
    watchdogThresholds: { idleMs: 180_000, endedMs: 180_000, busyMs: 1_800_000 },
  });
  await hub.init();
  t.after(() => hub.close());
  const thread = emptyThread({ machine: 'hub', project: '/tmp/project' });
  const worker = {
    name: `wc-${thread.id}-worker`,
    role: 'worker',
    cli: 'codex',
    provider: 'gpt',
    live: true,
    ready: true,
    turn_ended: true,
    retain_queue: true,
    queue: [],
  };
  thread.sessions = [worker];
  thread.queues = { [worker.name]: worker.queue };
  await sessions.enqueue(hub, thread, worker.name, 'head-1', 'app', false, { deliver: false });
  await sessions.enqueue(hub, thread, worker.name, 'head-2', 'app', false, { deliver: false });

  now += 200_000;
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);

  let saved = await hub.thread(thread.id);
  assert.equal(stalledCards(saved).filter(c => !c.answered).length, 1);
  assert.equal(saved.sessions[0].needs_open, undefined);

  // Remove head-1 -> card auto-resolves
  await hub.withThread(thread.id, async () => {
    const cur = await hub.thread(thread.id);
    cur.sessions[0].queue.shift();
    await hub.save(cur);
  });
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);

  saved = await hub.thread(thread.id);
  assert.equal(stalledCards(saved)[0].answered, true);
  assert.equal(stalledCards(saved)[0].resolved_note, 'Queue head resolved');
});
