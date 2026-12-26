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

test('watchdog clocks an idle head despite delivery permission and resets on a new head', async () => {
  const { hub, thread, target, nowMs } = makeState();
  for (const t of [nowMs, nowMs + 179_999]) {
    await checks.checkQueueWatchdog(hub, thread, target, { canDeliver: true, now: t });
    assert.equal(target._stall, undefined);
  }
  assert.equal(await checks.checkQueueWatchdog(hub, thread, target, { canDeliver: true, now: nowMs + 180_000 }), true);
  assert.equal(target._stall.reason, 'queue'); assert.equal(target._stall.detail.case, 'idle');
  assert.equal(await checks.checkQueueWatchdog(hub, thread, target, { canDeliver: true, now: nowMs + 180_001 }), false);
  require('../app/quiet').headLeft(thread, target, target.queue[0], hub);
  target.queue = [{ id: 'q2', text: 'next' }];
  await checks.checkQueueWatchdog(hub, thread, target, { canDeliver: true, now: nowMs + 200_000 });
  assert.equal(target._watchdog_stalled.since, nowMs + 200_000);
  assert.equal(target._stall, undefined);
  assert.equal(stalledCards(thread).length, 0);
});

test('watchdog respects legitimate holds and ignores old open cards', async () => {
  const { hub, thread, target, nowMs } = makeState();
  const holds = [
    () => { target.limited_until = new Date(nowMs + 999999).toISOString(); return () => delete target.limited_until; },
    ...['compacting', 'switching', 'recovery', 'restart_hold', 'permission_open', 'pending_submit_reconcile'].map(key => () => { target[key] = true; return () => delete target[key]; }),
    () => { target.awaiting_turn_end_seq = 3; return () => delete target.awaiting_turn_end_seq; },
    () => { target._message_start = { settled: false }; return () => delete target._message_start; },
    () => { target._message_start = { alert: {} }; return () => delete target._message_start; },
    () => { thread._archive_input_hold = true; return () => delete thread._archive_input_hold; },
    () => { thread._live_restart = { state: 'pending' }; return () => delete thread._live_restart; },
    () => { thread.handed_off = { at: new Date(nowMs).toISOString() }; return () => delete thread.handed_off; },
    () => { target.succession_candidate = true; return () => delete target.succession_candidate; },
    () => { thread.cards.push({ reason: 'message_start_failed', session: target.name }); return () => thread.cards.pop(); },
  ];
  for (const apply of holds) {
    const undo = apply();
    await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs });
    await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 180_000 });
    assert.equal(target._stall, undefined); assert.equal(target._watchdog_stalled, undefined);
    undo();
  }
  target.needs_open = true;
  thread.cards.push({ reason: 'prompt_stuck', session: target.name }, { reason: 'sessions_ended', session: target.name });
  await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs });
  await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 180_000 });
  assert.equal(target._stall.reason, 'queue');
});

test('busy helper notifies supervisors every thirty minutes and activity resets the warning', async () => {
  const { hub, thread, target, nowMs } = makeState();
  const lead = { name: 'lead', role: 'lead', live: true, queue: [] };
  const starter = { name: 'starter', role: 'sub-lead', live: true, queue: [] };
  target.started_by = starter.name; target.turn_ended = false;
  thread.sessions.push(lead, starter); thread.active_lead = lead.name; thread.queues = {};
  for (const minutes of [0, 29, 30, 31, 59, 60]) await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + minutes * 60000 });
  assert.equal(starter.queue.length, 2); assert.equal(lead.queue.length, 2);
  assert.match(lead.queue[0].text, /will not stop/); assert.equal(target._stall, undefined);
  target.context = { at: new Date(nowMs + 61 * 60000).toISOString() };
  await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 61 * 60000 });
  await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 90 * 60000 });
  assert.equal(lead.queue.length, 2); assert.equal(target._stall, undefined);
  assert.equal(stalledCards(thread).length, 0);
});

test('busy lead reports one stall after thirty minutes and running steps prevent warnings', async () => {
  const { hub, thread, target, nowMs } = makeState();
  target.role = 'lead'; target.turn_ended = false;
  target.steps = [{ started_at: new Date(nowMs).toISOString() }];
  await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs });
  await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 31 * 60000 });
  assert.equal(target._stall, undefined);
  target.steps[0].ended_at = new Date(nowMs + 31 * 60000).toISOString();
  await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 31 * 60000 });
  await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 61 * 60000 });
  assert.equal(target._stall.detail.case, 'busy');
  const id = target._stall.id;
  assert.equal(await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 62 * 60000 }), false);
  assert.equal(target._stall.id, id); assert.equal(stalledCards(thread).length, 0);
});

test('ended and stop-pending helpers retain their queues without opening a watchdog stall', async () => {
  const { hub, thread, target, nowMs } = makeState();
  for (const state of [{ live: false }, { live: true, _helper_stop_pending: {} }]) {
    Object.assign(target, state);
    await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs });
    await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 180_000 });
    assert.equal(target._stall, undefined); assert.equal(target.queue.length, 1);
  }
});

test('native output resets a busy warning but silent roster polling does not', async () => {
  const { hub, thread, target, nowMs } = makeState();
  const activity = require('../app/native-activity');
  const lead = { name: 'lead', role: 'lead', live: true, queue: [] };
  thread.sessions.push(lead); thread.active_lead = lead.name; thread.queues = {};
  Object.assign(target, { transport: 'native', session_instance: 'instance', pane_generation: 1,
    turn_ended: false, turn_started_at: new Date(nowMs).toISOString(), started_by: lead.name });
  const remote = { name: target.name, thread_id: thread.id, transport: 'native', running: true,
    session_instance: target.session_instance, pane_generation: 1,
    native_activity: { kind: 'shell', started: nowMs, updated: nowMs } };
  activity.remember(hub, thread, target, remote, nowMs);
  await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs });
  activity.remember(hub, thread, target, remote, nowMs + 30 * 60000);
  await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 30 * 60000 });
  assert.equal(lead.queue.length, 1);
  const resumed = nowMs + 31 * 60000; remote.native_activity.updated = resumed;
  activity.remember(hub, thread, target, remote, resumed);
  await checks.checkQueueWatchdog(hub, thread, target, { now: resumed });
  assert.equal(target._watchdog_busy_told_at, undefined);
  activity.remember(hub, thread, target, remote, resumed + 29 * 60000);
  await checks.checkQueueWatchdog(hub, thread, target, { now: resumed + 29 * 60000 });
  assert.equal(lead.queue.length, 1);
  activity.remember(hub, thread, target, remote, resumed + 30 * 60000);
  await checks.checkQueueWatchdog(hub, thread, target, { now: resumed + 30 * 60000 });
  assert.equal(lead.queue.length, 2); assert.equal(target._stall, undefined);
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
  assert.equal(saved.sessions[0]._stall.reason, 'queue');
  assert.equal(stalledCards(saved).length, 0);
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
  assert.equal(stalledCards(saved).length, 0);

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

test('a stalled helper ends only on its exact stopped roster row, and its starter is told once', async t => {
  const hub = new Hub({ stateDir: await makeTemp('helper-ended-') });
  t.after(() => hub.close());
  hub.retryQueues = async () => {};
  const made = emptyThread({ project: '/tmp/project', machine: 'hub' });
  made.active_lead = 'lead';
  made.sessions.push({ name: 'lead', live: true, role: 'lead', status: 'ready', queue: [] }, {
    name: 'worker', role: 'worker', started_by: 'lead', live: true, ready: true, status: 'ready', turn_ended: true,
    session_instance: 'original', pane_generation: 1, queue: [{ id: 'waiting', text: 'original text' }],
    _stall: { id: 'stuck', reason: 'queue', since: new Date().toISOString(), told_at: new Date().toISOString(), step: 1 },
  });
  made.queues.worker = made.sessions[1].queue;
  await hub.save(made);
  const row = { name: 'worker', managed: true, thread_id: made.id, session_instance: 'original', pane_generation: 1, running: false };
  const lead = { name: 'lead', running: true };
  let roster;
  hub.call = async (_machine, route, method) => {
    assert.equal(method, 'GET'); assert.equal(route, '/v1/sessions');
    if (!roster) throw new Error('unreachable');
    return roster;
  };
  for (roster of [null, [lead], [lead, { ...row, session_instance: 'another-launch' }]]) {
    await hub.pollDead();
    const [, kept] = (await hub.thread(made.id)).sessions;
    assert.equal(kept.live, true); assert.equal(kept.queue.length, 1); assert.equal(kept._stall.id, 'stuck');
  }
  roster = [lead, row];
  for (let i = 0; i < 2; i++) { await hub.pollDead(); await require('../app/quiet').checkQuiet(hub); }
  const ended = await hub.thread(made.id);
  assert.equal(ended.sessions[1].live, false); assert.equal(ended.sessions[1]._stall, undefined);
  assert.equal(ended.sessions[1]._helper_recovery.items.filter(item => item.text === 'original text').length, 1);
  assert.equal(ended.sessions[0].queue.length, 1); assert.match(ended.sessions[0].queue[0].text, /worker/);
  assert.equal(ended.cards.length, 0);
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
  assert.match(lead.queue[0].text, /sub did not replace worker-1\. Message it once\. If it does not act, stop it and start a new sub-lead, which replaces worker-1 from the plan's task table with --replaces\./);
  assert.deepEqual(recovery.recoveryStatus(thread, target), { pending: 2, state: 'owned' });
  assert.equal(await checks.checkQueueWatchdog(hub, thread, target, { now: nowMs + 600000 }), false);
});

test('lead ignoring both recovery notices is reported and reading clears its recovery stall', async () => {
  const recovery = require('../app/helper-recovery');
  const { hub, thread, target, nowMs } = makeState();
  hub.save = async () => {};
  thread.queues = {};
  const lead = { name: 'lead', role: 'lead', live: true, ready: true, queue: [] };
  thread.active_lead = lead.name;
  thread.sessions.push(lead);
  target.live = false;
  target.started_by = lead.name;
  recovery.capture(thread, target, { kind: 'fixture' });
  await recovery.reconcile(hub, thread);
  const ended = new Date(nowMs - 10).toISOString();
  recovery.accepted(thread, lead, lead.queue.shift(), ended);
  Object.assign(lead, { turn_ended: true, turn_ended_at: ended });
  await recovery.reconcile(hub, thread);
  assert.match(lead.queue[0].text, /Reminder/);
  recovery.accepted(thread, lead, lead.queue.shift(), ended);
  await recovery.reconcile(hub, thread);
  assert.equal(lead._stall.reason, 'recovery');
  await recovery.reconcile(hub, thread);
  assert.equal(lead.queue.length, 0);
  const saved = await recovery.request(hub, thread, lead, { action: 'recovery-read', name: target.name });
  assert.equal(saved.items.length, 1);
  assert.equal(lead._stall, undefined);
});

test('two ignored sub-lead recovery notices transfer the replacement instruction to the lead', async () => {
  const recovery = require('../app/helper-recovery');
  const { hub, thread, target, nowMs } = makeState();
  thread.queues = {};
  const lead = { name: 'lead', role: 'lead', live: true, queue: [] };
  const sub = { name: 'sub', role: 'sub-lead', live: true, started_by: lead.name, queue: [] };
  thread.active_lead = lead.name;
  thread.sessions.push(sub, lead);
  target.live = false; target.started_by = sub.name;
  recovery.capture(thread, target, { kind: 'fixture' });
  await recovery.reconcile(hub, thread);
  const ended = new Date(nowMs - 10).toISOString();
  recovery.accepted(thread, sub, sub.queue.shift(), ended);
  Object.assign(sub, { turn_ended: true, turn_ended_at: ended });
  await recovery.reconcile(hub, thread);
  assert.match(sub.queue[0].text, /Reminder/);
  recovery.accepted(thread, sub, sub.queue.shift(), ended);
  await recovery.reconcile(hub, thread);
  await recovery.reconcile(hub, thread);
  assert.equal(lead.queue.length, 1);
  assert.match(lead.queue[0].text, /sub did not replace worker-1\. Message it once\. If it does not act, stop it and start a new sub-lead, which replaces worker-1 from the plan's task table with --replaces\./);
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
