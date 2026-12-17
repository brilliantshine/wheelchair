'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const { emptyThread } = require('../app/threads');
const { addCard, resolveCard } = require('../app/cards');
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
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs });
  assert.equal(stalledCards(thread).length, 0);

  // All legitimate holds exclude firing even past 3 min
  const laterMs = nowMs + 200_000;
  const exclusions = [
    () => { target.limited_until = new Date(laterMs + 60_000).toISOString(); return () => { delete target.limited_until; }; },
    () => { target.compacting = true; return () => { delete target.compacting; }; },
    () => { target.switching = true; return () => { delete target.switching; }; },
    () => { target.recovery = { id: 'r1' }; return () => { delete target.recovery; }; },
    () => { thread.handed_off = { at: new Date(laterMs).toISOString() }; return () => { delete thread.handed_off; }; },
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
    checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: laterMs });
    assert.equal(stalledCards(thread).length, 0);
    undo();
  }

  // After exclusion clears, stall starts fresh at laterMs and fires 3 min later with blocking condition
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: laterMs });
  assert.equal(stalledCards(thread).length, 0);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: laterMs + 180_000 }), true);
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
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs });
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + 180_000 });
  assert.equal(stalledCards(thread).length, 0);

  // Worker gets a watchdog card 3 min after stall begins
  target.role = 'worker';
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs });
  assert.equal(stalledCards(thread).length, 0);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + 180_000 }), true);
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
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs });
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
  hub.call = async (_machine, route, _method, body) => {
    if (route.endsWith('/capability')) return { version: 1, supported: true, session_instance: 'inst-1', pane_generation: 1 };
    if (route.endsWith('/v1/submit')) return { version: 1, session_instance: 'inst-1', chain_id: body.chain_id, attempt_id: body.attempt_id, state: 'started', action: 'paste' };
    if (route.endsWith('/v1/ack')) return { ...body, acknowledged: true };
    return {};
  };
  const thread = emptyThread({ machine: 'hub', project: '/tmp/project' });
  const worker = {
    name: `wc-${thread.id}-worker`,
    role: 'worker',
    cli: 'codex',
    provider: 'gpt',
    live: true,
    ready: true,
    turn_ended: true,
    session_instance: 'inst-1',
    pane_generation: 1,
    retain_queue: true,
    queue: [],
  };
  thread.sessions = [worker];
  thread.queues = { [worker.name]: worker.queue };
  await sessions.enqueue(hub, thread, worker.name, 'head-1', 'app', false, { deliver: false });
  await sessions.enqueue(hub, thread, worker.name, 'head-2', 'app', false, { deliver: false });

  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);
  now += 200_000;
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);

  let saved = await hub.thread(thread.id);
  assert.equal(stalledCards(saved).filter(c => !c.answered).length, 1);
  assert.equal(saved.sessions[0].needs_open, undefined);

  // Clear retain_queue so head-1 is delivered through the real delivery path -> card auto-resolves
  await hub.withThread(thread.id, async () => {
    const cur = await hub.thread(thread.id);
    delete cur.sessions[0].retain_queue;
    await hub.save(cur);
  });
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);

  saved = await hub.thread(thread.id);
  assert.equal(saved.sent.some(s => s.text === 'head-1'), true);
  assert.equal(stalledCards(saved)[0].answered, true);
  assert.equal(stalledCards(saved)[0].resolved_note, 'Queue head resolved');
});

test('A: busy watchdog ignores running step and step-less recent activity, fires when signal is 31 min old', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.turn_ended = false;
  target.turn_started_at = new Date(nowMs - 40 * 60 * 1000).toISOString();

  // Running step started 35 min ago with no ended_at -> no card
  target.steps = [{ id: 's-running', started_at: new Date(nowMs - 35 * 60 * 1000).toISOString() }];
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs });
  assert.equal(stalledCards(thread).length, 0);

  // Step-less long turn with recent context activity signal -> no card
  target.steps = [];
  target.context = { percent: 42, at: new Date(nowMs - 5 * 60 * 1000).toISOString() };
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs });
  assert.equal(stalledCards(thread).length, 0);

  // Activity signal 31 min old -> card
  target.context = { percent: 42, at: new Date(nowMs - 31 * 60 * 1000).toISOString() };
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs }), true);
  assert.equal(stalledCards(thread).length, 1);
});

test('B: idle watchdog counts 3 min from when stall began, not from head.at', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.queue[0].at = new Date(nowMs - 10 * 60 * 1000).toISOString();
  target.retain_queue = true;

  // Busy with recent activity -> no card
  target.turn_ended = false;
  target.turn_started_at = new Date(nowMs - 5 * 60 * 1000).toISOString();
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs });
  assert.equal(stalledCards(thread).length, 0);

  // Agent goes idle -> stall begins now, not 10 min ago at head.at
  target.turn_ended = true;
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs });
  assert.equal(stalledCards(thread).length, 0);

  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + 179_999 });
  assert.equal(stalledCards(thread).length, 0);

  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + 180_000 }), true);
  assert.equal(stalledCards(thread).length, 1);
});

test('C: new legitimate holds (restart_hold, succession, pending_submit_reconcile, awaiting_turn_end_seq, live restart) exclude watchdog', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.retain_queue = true;

  const newExclusions = [
    () => { target.restart_hold = true; return () => { delete target.restart_hold; }; },
    () => { target.succession_candidate = true; return () => { delete target.succession_candidate; }; },
    () => { target.pending_submit_reconcile = true; return () => { delete target.pending_submit_reconcile; }; },
    () => { target.awaiting_turn_end_seq = 3; return () => { delete target.awaiting_turn_end_seq; }; },
    () => {
      target.live = false;
      thread._live_restart = { attempt_id: 'lr-1', state: 'pending' };
      return () => { target.live = true; delete thread._live_restart; };
    },
  ];
  for (const applyHold of newExclusions) {
    const undo = applyHold();
    checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs });
    checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + 200_000 });
    assert.equal(stalledCards(thread).length, 0);
    undo();
  }
});

test('D: ended worker keeps needsQueueRetry awake only until queue_stalled card exists, wakes on dequeue', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.live = false;
  target.role = 'worker';

  assert.equal(sessions.needsQueueRetry(thread), true);
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs });
  assert.equal(sessions.needsQueueRetry(thread), true);

  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + 180_000 }), true);
  assert.equal(stalledCards(thread).length, 1);
  assert.equal(sessions.needsQueueRetry(thread), false);

  // Dequeue head -> wakes again so retryQueues can resolve the card
  target.queue.shift();
  assert.equal(sessions.needsQueueRetry(thread), true);
});

test('A2: a busy target with a running step is not rewritten on any tick', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.turn_ended = false;
  target.steps = [{ id: 's-running', started_at: new Date(nowMs - 35 * 60 * 1000).toISOString() }];
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs }), false);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + 5000 }), false);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + 10000 }), false);
  assert.equal(stalledCards(thread).length, 0);
});

test('A3: a busy target with no transcript timestamps persists a baseline and fires after 30 min', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.turn_ended = false;
  delete target.turn_started_at;
  delete target.turn_ended_at;
  delete target.created_at;
  target.steps = [];
  target.turns = [];
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs }), true);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + 29 * 60 * 1000 }), false);
  assert.equal(stalledCards(thread).length, 0);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + 30 * 60 * 1000 }), true);
  assert.equal(stalledCards(thread).length, 1);
});

test('a dismissed notice for an ended session stays dismissed for that head', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.live = false;
  target.role = 'sub-lead';
  const check = minutes => checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + minutes * 60_000 });

  check(0);
  check(3);
  assert.equal(stalledCards(thread).length, 1);
  resolveCard(stalledCards(thread)[0], 'user', 'Dismissed');
  assert.equal(sessions.needsQueueRetry(thread), false);

  // Another message behind the same head does not bring the notice back.
  target.queue.push({ id: 'behind', text: 'later', source: 'session' });
  for (let minutes = 4; minutes <= 60; minutes += 1) check(minutes);
  assert.equal(stalledCards(thread).length, 1);
  assert.equal(check(61), false);
  assert.equal(sessions.needsQueueRetry(thread), false);

  // A different head gets its own notice.
  target.queue.shift();
  assert.equal(sessions.needsQueueRetry(thread), true);
  check(62);
  check(65);
  assert.equal(stalledCards(thread).length, 2);
  assert.equal(stalledCards(thread)[1].head_id, 'behind');
});

test('dismissing an idle notice does not hide the later ended notice', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.retain_queue = true;
  const check = minutes => checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + minutes * 60_000 });

  check(0);
  check(3);
  assert.equal(stalledCards(thread).length, 1);
  resolveCard(stalledCards(thread)[0], 'user', 'Dismissed');

  target.live = false;
  assert.equal(sessions.needsQueueRetry(thread), true);
  check(4);
  check(7);
  assert.equal(stalledCards(thread).length, 2);
  assert.match(stalledCards(thread)[1].body, /ended with 1 message/);
});

test('a notice for an ended session dismissed by project-lead stays dismissed for that head', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.live = false;
  target.role = 'worker';
  const check = minutes => checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + minutes * 60_000 });

  check(0);
  check(3);
  assert.equal(stalledCards(thread).length, 1);
  resolveCard(stalledCards(thread)[0], 'project-lead', 'Dismissed by project lead');
  assert.equal(sessions.needsQueueRetry(thread), false);

  for (let minutes = 4; minutes <= 15; minutes += 1) check(minutes);
  assert.equal(stalledCards(thread).length, 1);
  assert.equal(sessions.needsQueueRetry(thread), false);
});

test('native output resolves a busy warning, while polling a silent job does not reset its timer', () => {
  const now = Date.now();
  const { hub, thread, target } = makeState(now);
  const activity = require('../app/native-activity');
  const started = now - 35 * 60000;
  Object.assign(target, { transport: 'native', session_instance: 'instance', pane_generation: 1,
    turn_started_at: new Date(started).toISOString(), turn_ended: false });
  const remote = { ...target, running: true, thread_id: thread.id, native_activity: { kind: 'shell', started, updated: started } };
  activity.remember(hub, thread, target, remote, now);
  checks.checkQueueWatchdog(hub, thread, target, { now });
  const notice = stalledCards(thread)[0];
  assert.match(notice.body, /quiet command/);
  const later = now + 20000;
  activity.remember(hub, thread, target, remote, later);
  checks.checkQueueWatchdog(hub, thread, target, { now: later });
  assert.equal(notice.answered, false);
  remote.native_activity.updated = later;
  activity.remember(hub, thread, target, remote, later);
  assert.ok(checks.checkQueueWatchdog(hub, thread, target, { now: later }));
  assert.equal(notice.answered, true);
  assert.equal(target.queue.length, 1);
  assert.equal(target.turn_ended, false);
});
