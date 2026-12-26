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

test('the watchdog leaves ended or unconfirmed helper queues for roster recovery', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.live = false;
  for (const role of ['lead', 'worker']) {
    target.role = role;
    checks.checkQueueWatchdog(hub, thread, target, { now: nowMs });
    assert.equal(checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 180_000 }), false);
  }
  assert.equal(stalledCards(thread).length, 0);
  assert.equal(target.queue.length, 1);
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
  let submit;
  hub.call = async (_machine, route, _method, body) => {
    if (route.endsWith('/capability')) return { version: 1, supported: true, session_instance: 'inst-1', pane_generation: 1 };
    if (route.endsWith('/v1/submit')) { submit = body; return { version: 1, session_instance: 'inst-1', chain_id: body.chain_id, attempt_id: body.attempt_id, state: 'watching', action: 'paste' }; }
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
    cur.sessions[0]._stall = { id: 'due', reason: 'queue', since: new Date(now - 600_000).toISOString(), step: 1 };
    await hub.save(cur);
  });
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);
  await hub.retryQueues();
  await Promise.all([...hub.queueRetryRuns]);

  saved = await hub.thread(thread.id);
  assert.equal(saved.sent.some(s => s.text === 'head-1'), true);
  assert.equal(saved.sessions[0]._stall, undefined);
  assert.equal(stalledCards(saved)[0].answered, true);
  assert.equal(stalledCards(saved)[0].resolved_note, 'Queue head resolved');

  const priorChain = structuredClone(saved.sessions[0]._message_start);
  // A stall may open after the watched head left, while start proof is still pending.
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    current.sessions[0]._stall = { id: 'later', reason: 'draft', since: new Date(now - 600_000).toISOString(), step: 1 };
    await hub.save(current);
  });
  const verdict = { type: 'message-start-verdict', delivery_id: 'proof', thread_id: thread.id, session: worker.name,
    version: 1, session_instance: 'inst-1', chain_id: submit.chain_id, attempt_id: submit.attempt_id, state: 'started' };
  await hub.event({ ...verdict, session_instance: 'older-instance', delivery_id: 'old-proof' }, 'hub');
  assert.equal((await hub.thread(thread.id)).sessions[0]._stall?.id, 'later');
  await hub.event(verdict, 'hub');
  assert.equal((await hub.thread(thread.id)).sessions[0]._stall, undefined);

  // A delayed proof for the previous launch must not clear the replacement's stall,
  // even when it is the first delivery recorded for the old chain.
  await hub.withThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const target = current.sessions[0];
    const chain = structuredClone(priorChain);
    target._message_start = chain;
    chain.first_delivered = false; chain.settled = false;
    target.session_instance = 'replacement';
    target.queue = [chain.entry]; current.queues[target.name] = target.queue;
    target._stall = { id: 'replacement-stall', reason: 'draft', since: new Date(now - 600_000).toISOString(), step: 1 };
    await hub.save(current);
  });
  await hub.event({ ...verdict, delivery_id: 'late-old-proof' }, 'hub');
  assert.equal((await hub.thread(thread.id)).sessions[0]._stall?.id, 'replacement-stall');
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

test('a dismissed live-stall card remains history when the helper exits', () => {
  const { hub, thread, target, nowMs } = makeState();
  target.retain_queue = true;
  const check = minutes => checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: nowMs + minutes * 60_000 });
  check(0);
  check(3);
  assert.equal(stalledCards(thread).length, 1);
  resolveCard(stalledCards(thread)[0], 'user', 'Dismissed');
  target.live = false;
  require('../app/helper-recovery').capture(thread, target, { kind: 'fixture' });
  check(4);
  check(7);
  assert.equal(stalledCards(thread).length, 1);
  assert.equal(target._helper_recovery.items.length, 1);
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

test('pending helper stop preserves a live queue until the exact roster reconciles it', async t => {
  const hub = new Hub({ stateDir: await makeTemp('helper-proof-') });
  t.after(() => hub.close());
  hub.retryQueues = async () => {};
  const made = emptyThread({ project: '/tmp/project', machine: 'hub' });
  made.sessions.push({ name: 'lead', live: true, role: 'lead', status: 'ready', queue: [] });
  const worker = {
    name: 'worker', role: 'worker', started_by: 'lead', live: true, ready: true, status: 'ready',
    session_instance: 'original', pane_generation: 1, turn_ended: false,
    queue: [{ id: 'queued', text: 'original text', submit_id: 'attempted' }],
  };
  made.sessions.push(worker);
  made.queues.worker = worker.queue;
  await hub.save(made);
  let remote = { name: worker.name, managed: true, thread_id: made.id, session_instance: 'original', pane_generation: 1, running: true };
  hub.call = async (_m, route, method) => {
    if (method === 'DELETE') return { ...remote, pending: true, state: 'running' };
    assert.equal(route, '/v1/sessions');
    return [remote, { name: 'lead', running: true }];
  };
  const stop = () => hub.sessionRequest({ calling_session: 'lead', action: 'stop', name: 'worker' });
  const pending = await stop();
  assert.equal(pending.pending, true);
  assert.equal(pending.state, 'running');
  assert.equal(pending.session_instance, 'original');
  let latest = (await hub.thread(made.id)).sessions[1];
  assert.equal(latest.live, true);
  assert.equal(latest.turn_ended, false);
  assert.equal(latest.queue[0].submit_id, 'attempted');
  remote = { ...remote, session_instance: 'another-launch', running: false };
  await hub.pollDead();
  latest = (await hub.thread(made.id)).sessions[1];
  assert.equal(latest.live, true);
  assert.equal(latest._helper_stop_pending, true);
  const locallyStopped = await hub.thread(made.id);
  locallyStopped.sessions[1].live = false;
  locallyStopped.sessions[1].status = 'stopped';
  locallyStopped.sessions[1].queue = [];
  delete locallyStopped.sessions[1]._helper_stop_pending;
  await hub.save(locallyStopped);
  remote = { ...remote, session_instance: 'original', running: true, turn_active: true };
  await hub.pollDead();
  latest = (await hub.thread(made.id)).sessions[1];
  assert.equal(latest._helper_stop_pending, undefined);
  assert.equal(latest.live, true);
  assert.equal(latest.queue[0].id, 'queued');
  assert.equal(latest.queue[0].submit_id, 'attempted');
  assert.equal(sessions.deliveryBlockReason(hub, made, latest), 'turn_active');
  await stop();
  remote = { ...remote, running: false, end_reason: 'runner exited' };
  await hub.pollDead();
  const ended = await hub.thread(made.id);
  latest = ended.sessions[1];
  assert.equal(latest.live, false);
  assert.deepEqual(latest.queue, []);
  assert.equal(latest._helper_recovery.items[0].delivery, 'uncertain');
  assert.equal(latest._helper_recovery.items[1].reason, 'runner exited');
  assert.ok(!ended.cards.some(card => ['queue_stalled', 'sessions_ended'].includes(card.reason)));
  await hub.pollDead();
  assert.equal((await hub.thread(made.id)).sessions[1]._helper_recovery.items.length, 2);
});

test('recovery preserves distinct legacy messages and advances ownership with durable handoff receipts', async () => {
  const recovery = require('../app/helper-recovery');
  const { hub, thread, target } = makeState();
  const writes = [];
  hub.save = async record => { writes.push(structuredClone(record)); };
  thread.queues = {};
  thread.local_run_id = 'run';
  const lead = { name: 'lead', role: 'lead', live: true, queue: [] };
  const starter = { name: 'sub', role: 'sub-lead', live: true, started_by: lead.name, queue: [] };
  const replacement = { name: 'new', role: 'worker', live: true, session_instance: 'new', attempt_id: 'new-attempt', queue: [] };
  thread.active_lead = lead.name;
  thread.sessions.push(starter, lead, replacement);
  target.started_by = starter.name;
  target.live = false;
  target._helper_task = 'T1';
  replacement._helper_replacement = { task: 'T1', original: recovery.identity(target), run: 'run' };
  target.queue = [{ text: 'same', source: 'session', _message_sender: { name: 'lead' } },
    { text: 'same', source: 'app', submit_id: 'possibly-accepted' }];
  recovery.capture(thread, target, { kind: 'fixture' });
  await recovery.reconcile(hub, thread);
  const read = caller => recovery.request(hub, thread, caller, { action: 'recovery-read', name: target.name });
  let saved = await read(starter);
  assert.equal(new Set(saved.items.map(item => item.id)).size, 2);
  assert.deepEqual(saved.items.map(({ text, from, card, delivery }) => ({ text, from, card, delivery })), [
    { text: 'same', from: 'lead', card: null, delivery: 'undelivered' },
    { text: 'same', from: null, card: null, delivery: 'uncertain' },
  ]);
  const originalNotice = starter.queue.shift();
  const reviewEnd = new Date(hub.now() - 10).toISOString();
  recovery.accepted(thread, starter, originalNotice, reviewEnd);
  const handoff = { action: 'recovery-settle', name: target.name, item: saved.items[0].id, revision: saved.revision,
    disposition: 'handoff', reason: 'Still needed', replacement: replacement.name, attempt: replacement.attempt_id, context: 'Private handoff context' };
  const receipt = await recovery.request(hub, thread, starter, handoff);
  assert.equal(replacement.queue[0].id, receipt.id);
  assert.equal(writes.at(-1).queues.new[0].id, receipt.id);
  assert.deepEqual(writes.at(-1).sessions[0]._helper_recovery.items[0].outcome.receipt, receipt);
  assert.deepEqual(sessions.publicSession(replacement).queue, []);
  assert.deepEqual(sessions.publicQueues(thread.queues).new, []);

  Object.assign(starter, { turn_ended: true, turn_ended_at: reviewEnd });
  await recovery.reconcile(hub, thread);
  assert.equal(starter.queue.length, 1);
  assert.ok(recovery.refused(thread, starter, starter.queue[0]));
  await recovery.reconcile(hub, thread);
  await recovery.reconcile(hub, thread);
  assert.equal(lead.queue.length, 1);
  const transferred = await read(lead);
  assert.notEqual(transferred.revision, saved.revision);
  assert.deepEqual(transferred.items[0].outcome.receipt, receipt);
  assert.deepEqual(await recovery.request(hub, thread, starter, handoff), receipt);
  assert.equal(replacement.queue.length, 1);
  await assert.rejects(recovery.request(hub, thread, lead, { ...handoff, revision: transferred.revision }), { status: 409 });

  const decision = addCard(thread, { kind: 'question', title: 'Proceed?', question: 'Proceed with the original task?', options: ['Yes', 'No'] }, { session: lead.name });
  await recovery.request(hub, thread, lead, { action: 'recovery-settle', name: target.name, item: transferred.items[1].id,
    revision: transferred.revision, disposition: 'escalation', reason: 'User choice needed', decision: decision.id });
  assert.equal(recovery.recoveryStatus(thread, target), null);
  await recovery.reconcile(hub, thread);
  await sessions.enqueue(hub, thread, target.name, 'Late internal notice', 'app', false, { save: false, deliver: false });
  await recovery.reconcile(hub, thread);
  assert.equal(lead.queue.length, 1);
  assert.equal(recovery.recoveryStatus(thread, target).pending, 1);
  assert.equal((await read(lead)).items.at(-1).text, 'Late internal notice');
  assert.deepEqual(require('../app/threads').restartContextState(thread).helper_recovery, [{ session: target.name, pending: 1 }]);
  assert.deepEqual(recoveryStatusAfterRestoring(), { pending: 1, state: 'owned' });
  function recoveryStatusAfterRestoring() {
    const restored = JSON.parse(JSON.stringify(thread));
    return recovery.recoveryStatus(restored, restored.sessions[0]);
  }
});

test('private notice reminder and terminal refusal transfer custody once without a warning', async () => {
  const recovery = require('../app/helper-recovery');
  const { hub, thread, target, nowMs } = makeState();
  const lead = { name: 'lead', role: 'lead', live: true, queue: [] };
  const starter = { name: 'sub', role: 'sub-lead', live: true, queue: [], started_by: lead.name,
    transport: 'native', session_instance: 'sub-launch', pane_generation: 1 };
  const turn = new Date(nowMs - 10).toISOString();
  thread.active_lead = lead.name;
  thread.sessions.push(starter, lead);
  target.live = false;
  target.started_by = starter.name;
  target.end_reason = 'Confirmed exit';
  const ended = addCard(thread, { kind: 'needs', title: 'Session ended', reason: 'sessions_ended' }, { system: true, session: target.name });
  const stall = addCard(thread, { kind: 'needs', title: 'Queue stalled', reason: 'queue_stalled', stall_case: 'ended' }, { system: true, session: target.name });
  recovery.capture(thread, target, { kind: 'fixture' });
  assert.equal(ended.answered, true);
  assert.equal(stall.answered, true);
  await recovery.reconcile(hub, thread);
  const original = starter.queue.shift();
  recovery.accepted(thread, starter, original, turn);
  Object.assign(starter, { turn_ended: true, turn_ended_at: turn });
  await recovery.reconcile(hub, thread);
  assert.equal(starter.queue.length, 1);
  assert.match(starter.queue[0].text, /Reminder/);
  const reminder = starter.queue[0];
  reminder.submit_id = 'reminder-submit';
  reminder._lead_input = { id: reminder.submit_id, protocol: 'enrolled', state: 'possible_dispatch',
    session: starter.name, session_instance: starter.session_instance, pane_generation: starter.pane_generation, machine: thread.machine };
  hub.call = async (_machine, route) => {
    assert.equal(route, '/v1/lead-input/sub/receipts/reminder-submit');
    return { id: reminder.submit_id, session_instance: starter.session_instance,
      pane_generation: starter.pane_generation, disposition: 'no_effect' };
  };
  const { reconcileSessionReceipts } = require('../app/lead-input');
  assert.deepEqual(await reconcileSessionReceipts(hub, thread, starter), { changed: true, unresolved: false });
  await recovery.reconcile(hub, thread);
  await recovery.reconcile(hub, thread);
  assert.equal(starter.queue.length, 0);
  assert.equal(lead.queue.length, 1);
  assert.equal(target._helper_recovery.passed.length, 1);
  assert.deepEqual(recovery.recoveryStatus(thread, target), { pending: 2, state: 'owned' });
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 600000 }), false);
});

test('acceptance survives an owner exit without settling the helper item', async () => {
  const recovery = require('../app/helper-recovery');
  const { hub, thread, target } = makeState();
  const lead = { name: 'lead', role: 'lead', live: true, queue: [] };
  const starter = { name: 'sub', role: 'sub-lead', live: true, started_by: lead.name, queue: [] };
  thread.active_lead = lead.name;
  thread.sessions.push(starter, lead);
  target.started_by = starter.name;
  target.live = false;
  recovery.capture(thread, target, { kind: 'fixture' });
  await recovery.reconcile(hub, thread);
  const firstRevision = target._helper_recovery.revision;
  recovery.accepted(thread, starter, starter.queue.shift());
  starter.live = false;
  recovery.capture(thread, starter, { kind: 'fixture' });
  await recovery.reconcile(hub, thread);
  assert.equal(lead.queue.length, 1);
  assert.notEqual(target._helper_recovery.revision, firstRevision);
  assert.equal(recovery.recoveryStatus(thread, target).pending, 1);
  assert.equal(target._helper_recovery.items[0].outcome, undefined);
});

test('departed owner notice reconciles the original exact receipt before advancing on restart', async t => {
  for (const disposition of ['accepted', 'no_effect', 'pending']) await t.test(disposition, async () => {
    const recovery = require('../app/helper-recovery');
    const stateDir = await makeTemp('departed-owner-receipt-');
    const firstHub = new Hub({ stateDir });
    const made = emptyThread({ project: '/tmp/project', machine: 'hub' });
    const lead = { name: 'lead', live: true, role: 'lead', status: 'ready', queue: [] };
    const starter = { name: 'sub', live: true, role: 'sub-lead', started_by: lead.name, queue: [],
      transport: 'native', session_instance: 'owner-launch', pane_generation: 3 };
    const worker = { name: 'worker', live: false, role: 'worker', started_by: starter.name,
      queue: [{ id: 'original-entry', text: 'Original private work' }] };
    made.sessions.push(lead, starter, worker);
    made.active_lead = lead.name;
    recovery.capture(made, worker, { kind: 'fixture' });
    await recovery.reconcile(firstHub, made);
    const original = starter.queue[0];
    const coordinates = { id: 'original-submit', session_instance: 'owner-launch', pane_generation: 3 };
    Object.assign(original, { submit_id: coordinates.id, _lead_input: { ...coordinates, protocol: 'enrolled',
      state: 'possible_dispatch', session: starter.name, machine: made.machine } });
    starter.live = false;
    recovery.capture(made, starter, { kind: 'fixture' });
    assert.deepEqual(starter.queue, []);
    await firstHub.save(made);
    await firstHub.close();

    const hub = new Hub({ stateDir });
    const restored = await hub.thread(made.id);
    const calls = [];
    let receipt = { ...coordinates, disposition };
    if (disposition === 'accepted') receipt = { ...receipt, pane_generation: 4 };
    hub.call = async (machine, route, method) => {
      calls.push([machine, route, method]);
      return receipt;
    };
    const restartLead = restored.sessions[0];
    const recovered = restored.sessions[2]._helper_recovery;
    const oldRevision = recovered.revision;
    if (disposition === 'pending' || disposition === 'accepted') {
      await recovery.reconcile(hub, restored);
      assert.equal(recovered.revision, oldRevision);
      assert.deepEqual(restartLead.queue, []);
      receipt = { ...coordinates, disposition: 'accepted' };
    }
    assert.equal(await recovery.reconcile(hub, restored), true);
    assert.equal(recovered.notices[0].delivery, disposition === 'no_effect' ? 'undelivered' : 'accepted');
    assert.equal(recovered.notices[0].state, 'retired');
    assert.notEqual(recovered.revision, oldRevision);
    assert.equal(recovered.items[0].outcome, undefined);
    assert.equal(restartLead.queue.length, 1);
    assert.equal(await recovery.reconcile(hub, restored), false);
    assert.equal(restartLead.queue.length, 1);
    assert.deepEqual(sessions.publicSession(restartLead).queue, []);
    assert.equal(calls.length, disposition === 'no_effect' ? 1 : 2);
    assert.ok(calls.every(call => JSON.stringify(call) === JSON.stringify(['hub', '/v1/lead-input/sub/receipts/original-submit', 'GET'])));
    await hub.close();
  });
});

test('dismissed busy stall holds for same head (including cards.js queue entries without id) until head changes, case changes, or activity resumes and stalls again', () => {
  const now = 1_700_000_000_000;
  const { hub, thread, target } = makeState(now);
  const activity = require('../app/native-activity');
  const started = now - 35 * 60_000;
  Object.assign(target, {
    transport: 'native',
    session_instance: 'inst-busy',
    pane_generation: 1,
    turn_started_at: new Date(started).toISOString(),
    turn_ended: false,
    // Session message pushed via cards.js: no `id` field, only `_helper_card_id` and `at`.
    queue: [{ text: '[wc:from sub-lead-2] keep going', source: 'session', _helper_card_id: 'msg-card-1', at: new Date(started + 5_000).toISOString() }],
  });

  // Initial busy stall fires with a stable derived head_id.
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now }), true);
  assert.equal(stalledCards(thread).length, 1);
  assert.equal(stalledCards(thread)[0].head_id, 'card:msg-card-1');

  // User dismisses the card: repeated checks (even 40 min later) must NOT re-post.
  resolveCard(stalledCards(thread)[0], 'user', 'Dismissed');
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: now + 5_000 }), false);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: now + 40 * 60_000 }), false);
  assert.equal(stalledCards(thread).length, 1);

  // Activity resumes via native output at +41m, then stays quiet for another 30m -> posts a fresh card at +71m.
  const resumedAt = now + 41 * 60_000;
  const remote = { ...target, running: true, thread_id: thread.id, native_activity: { kind: 'shell', started, updated: resumedAt, bytes: 100 } };
  activity.remember(hub, thread, target, remote, resumedAt);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: resumedAt }), false);
  assert.equal(stalledCards(thread).length, 1);

  const stalledAgainAt = resumedAt + 30 * 60_000;
  activity.remember(hub, thread, target, remote, stalledAgainAt);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: stalledAgainAt }), true);
  assert.equal(stalledCards(thread).length, 2);

  // Dismiss the second card, then switch to a new queue head -> fires for the new head.
  resolveCard(stalledCards(thread)[1], 'user', 'Dismissed');
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: stalledAgainAt + 10_000 }), false);
  target.queue = [{ text: '[wc:from sub-lead-2] second message', source: 'session', _helper_card_id: 'msg-card-2', at: new Date(stalledAgainAt).toISOString() }];
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: stalledAgainAt + 15_000 }), true);
  assert.equal(stalledCards(thread).length, 3);
  assert.equal(stalledCards(thread)[2].head_id, 'card:msg-card-2');

  // Dismiss the third card, then change stall case from busy -> idle (blocked) -> fires after 3 min.
  resolveCard(stalledCards(thread)[2], 'user', 'Dismissed');
  target.turn_ended = true;
  target.retain_queue = true;
  const idleStart = stalledAgainAt + 20_000;
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: idleStart });
  assert.equal(stalledCards(thread).length, 3);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: idleStart + 180_000 }), true);
  assert.equal(stalledCards(thread).length, 4);
  assert.equal(stalledCards(thread)[3].stall_case, 'idle');
});

test('dismissed idle stall and timestamp-less busy stall hold until an intervening change clears and they stall again', () => {
  const now = 1_700_000_000_000;
  const { hub, thread, target } = makeState(now);
  target.retain_queue = true;

  // Idle stall fires at +3m.
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now });
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: now + 180_000 }), true);
  assert.equal(stalledCards(thread).length, 1);

  // Dismissed idle stall holds across future ticks (even past another 3m) with no writes.
  resolveCard(stalledCards(thread)[0], 'user', 'Dismissed');
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: now + 200_000 }), false);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: now + 600_000 }), false);
  assert.equal(stalledCards(thread).length, 1);

  // An intervening legitimate hold (e.g. compacting) clears the stall; once it lifts and stalls 3m again, a new card posts.
  target.compacting = true;
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: now + 610_000 });
  delete target.compacting;
  checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: now + 620_000 });
  assert.equal(stalledCards(thread).length, 1);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now: now + 620_000 + 180_000 }), true);
  assert.equal(stalledCards(thread).length, 2);

  // Busy target with no transcript timestamps at all: dismissal holds instead of recreating baseline and re-firing.
  const noTs = makeState(now);
  noTs.target.turn_ended = false;
  delete noTs.target.turn_started_at;
  delete noTs.target.turn_ended_at;
  delete noTs.target.created_at;
  noTs.target.steps = [];
  noTs.target.turns = [];
  checks.checkQueueWatchdog(noTs.hub, noTs.thread, noTs.target, { canDeliver: false, now });
  assert.equal(checks.checkQueueWatchdog(noTs.hub, noTs.thread, noTs.target, { canDeliver: false, now: now + 30 * 60_000 }), true);
  assert.equal(stalledCards(noTs.thread).length, 1);
  resolveCard(stalledCards(noTs.thread)[0], 'user', 'Dismissed');
  assert.equal(checks.checkQueueWatchdog(noTs.hub, noTs.thread, noTs.target, { canDeliver: false, now: now + 31 * 60_000 }), false);
  assert.equal(checks.checkQueueWatchdog(noTs.hub, noTs.thread, noTs.target, { canDeliver: false, now: now + 90 * 60_000 }), false);
  assert.equal(stalledCards(noTs.thread).length, 1);
});

test('native activity keeps preventing false busy stalls on a worker running a follow-up turn after a blocked result', () => {
  const now = Date.now();
  const { hub, thread, target } = makeState(now);
  const activity = require('../app/native-activity');
  const blockedAt = now - 40 * 60_000;
  const followTurnStart = now - 35 * 60_000;
  Object.assign(target, {
    transport: 'native',
    session_instance: 'inst-post-blocked',
    pane_generation: 1,
    finished: true,
    turn_started_at: new Date(followTurnStart).toISOString(),
    turn_ended: false,
  });
  thread.cards.push({ kind: 'result', session: target.name, outcome: 'blocked', created_at: new Date(blockedAt).toISOString() });
  const remote = {
    ...target,
    running: true,
    thread_id: thread.id,
    native_activity: { kind: 'shell', started: followTurnStart, updated: now - 5_000, bytes: 2048 },
  };
  activity.remember(hub, thread, target, remote, now);
  assert.equal(checks.checkQueueWatchdog(hub, thread, target, { canDeliver: false, now }), false);
  assert.equal(stalledCards(thread).length, 0);
});


test('priority insertion keeps the stall and its original clock', async t => {
  const hub = new Hub({ stateDir: await makeTemp('queue-head-change-') });
  await hub.init(); t.after(() => hub.close());
  const thread = emptyThread({ machine: 'hub', project: '/tmp/project' });
  const target = { name: `wc-${thread.id}-worker`, role: 'worker', live: true, ready: true, queue: [] };
  thread.sessions = [target]; thread.queues = { [target.name]: target.queue };
  await sessions.enqueue(hub, thread, target.name, 'old head', 'app', false, { deliver: false });
  target._stall = { id: 'open', reason: 'queue', since: new Date(Date.now() - 600_000).toISOString(), step: 1 };
  const since = target._stall.since;
  await sessions.enqueue(hub, thread, target.name, 'new head', 'app', true, { deliver: false });
  const saved = await hub.thread(thread.id);
  assert.equal(saved.sessions[0].queue[0].text, 'new head');
  assert.equal(saved.sessions[0]._stall.id, 'open');
  assert.equal(saved.sessions[0]._stall.since, since);
});

test('only the message that stalled clears a lead stall when it is taken back', async t => {
  const hub = new Hub({ stateDir: await makeTemp('queue-prioritize-') });
  await hub.init(); t.after(() => hub.close());
  const thread = emptyThread({ machine: 'hub', project: '/tmp/project' });
  const at = new Date().toISOString(), since = new Date(Date.now() - 600000).toISOString();
  const lead = { name: `wc-${thread.id}-lead`, role: 'lead', live: true, ready: true, status: 'ready', turn_ended: false,
    queue: [{ id: 'first', text: 'first', source: 'user', at: '2020-01-01T00:00:00.000Z' }, { id: 'second', text: 'second', source: 'user', at }],
  };
  thread.sessions = [lead]; thread.active_lead = lead.name; thread.queues = { [lead.name]: lead.queue };
  await require('../app/quiet.js').report(hub, thread, lead, 'queue');
  const { id } = lead._stall;
  lead._stall.since = since;
  await hub.save(thread);
  hub.closed = true;
  await sessions.requestSendNow(hub, thread.id, at, { background: true });
  let saved = await hub.thread(thread.id);
  assert.equal(saved.sessions[0].queue[0].id, 'second');
  assert.equal(saved.sessions[0]._stall.id, id); assert.equal(saved.sessions[0]._stall.since, since);
  await sessions.takeBack(hub, saved, { id: 'second' });
  saved = await hub.thread(thread.id);
  assert.equal(saved.sessions[0].queue[0].id, 'first');
  assert.equal(saved.sessions[0]._stall?.id, id); assert.equal(saved.sessions[0]._stall.since, since);
  await sessions.takeBack(hub, saved, { id: 'first' });
  assert.equal((await hub.thread(thread.id)).sessions[0]._stall, undefined);
});

test('dropping an obsolete queue head clears its stall', async t => {
  const hub = new Hub({ stateDir: await makeTemp('queue-obsolete-') });
  await hub.init(); t.after(() => hub.close());
  const thread = emptyThread({ machine: 'hub', project: '/tmp/project' });
  const target = { name: `wc-${thread.id}-worker`, role: 'worker', live: true, ready: true, turn_ended: true,
    queue: [{ id: 'obsolete', source: 'consultation', request_id: 'missing', deadline: Date.now() - 1 }],
    _stall: { id: 'open', reason: 'queue', since: new Date(Date.now() - 600000).toISOString(), step: 1 } };
  thread.sessions = [target]; thread.queues = { [target.name]: target.queue };
  await sessions.deliver(hub, thread, target);
  const saved = await hub.thread(thread.id);
  assert.deepEqual(saved.sessions[0].queue, []); assert.equal(saved.sessions[0]._stall, undefined);
});
