'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub.js');
const { projectChat } = require('../app/compact.js');
const { threadHistory } = require('../app/history.js');
const { activity } = require('../app/agents.js');
const { derive: deriveNotices } = require('../app/assistant-notices.js');
const { buildHandoffFile } = require('../app/handoff.js');
const { emptyThread } = require('../app/threads.js');
const sessions = require('../app/sessions.js');
const cards = require('../app/cards.js');
const deliveryStatus = require('../app/delivery-status.js');
const followDelivery = require('../app/project-follow-delivery.js');
const projectFollow = require('../app/project-follow.js');
const schedule = require('../app/project-schedule.js');
const followThroughPub = require('../app/follow-through-publication.js');
const { chatWithSnapshot, transcriptItems } = require('../app/chat.js');
const { conditionalChat, createChatCache, decorateChatResult, serializeChatJson } = require('../app/chat-cache.js');
const { projectThread } = require('../app/polling.js');
const { followUpdateHash } = require('../../connectors/hub-common');
const { startMachine } = require('./helpers/app-machine.js');

async function saveFixture(hub, thread) {
  projectFollow.authorizeFollowWrite(thread);
  return hub.save(thread);
}

async function setupHub(t, { projectLeads = 'on', automaticFollowWrites = false, toolSteps = 'hide' } = {}) {
  if (!automaticFollowWrites) {
    t.mock.method(projectFollow, 'afterThreadWrite', () => {});
    t.mock.method(projectFollow, 'reconcileAll', async () => {});
  }
  const stateDir = await makeTemp('follow-delivery-');
  const machine = await startMachine();
  await fs.writeFile(path.join(stateDir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));
  await fs.writeFile(path.join(stateDir, 'settings.json'), JSON.stringify({
    project_leads: projectLeads, tool_steps: toolSteps,
    saved_dirs: [{ machine: 'hub', path: '/tmp/project', name: 'project' }],
  }));
  const hub = new Hub({ stateDir });
  await hub.init();
  t.after(async () => {
    await hub.close();
    await machine.stop();
  });
  return { hub, machine, stateDir };
}

async function makeProjectLeadThread(hub, overrides = {}) {
  const existingSource = await hub.thread('src-1').catch(() => null);
  if (!existingSource) {
    const src = emptyThread({ machine: 'hub', project: '/tmp/project' });
    src.id = 'src-1';
    src.title = 'Auth fix';
    src.cards = [{ id: 'card-1', kind: 'question', text: 'Need decision', answered: false, created_at: '2026-12-13T00:00:01.000Z' }];
    await hub.save(src);
  }
  const base = emptyThread({ machine: 'hub', project: '/tmp/project' });
  base.project_lead = true;
  base.title = 'project lead';
  const leadName = `wc-${base.id}-lead`;
  const lead = {
    name: leadName,
    role: 'lead',
    cli: 'codex',
    provider: 'gpt',
    account: 'acct-1',
    live: true,
    status: 'ready',
    ready: true,
    turn_ended: true,
    session_instance: 'inst-1',
    pane_generation: 7,
    follow_update_protocol: 1,
    _lead_input_enrollment: { state: 'committed', id: 'enr-1' },
    queue: [],
    created_at: new Date().toISOString(),
  };
  base.sessions = [lead];
  base.queues = { [leadName]: lead.queue };
  base._project_follows = {
    'src-1': {
      thread_id: 'src-1',
      generation: 1,
      status: 'active',
      followed_at: '2026-12-13T00:00:00.000Z',
      updated_at: '2026-12-13T00:00:00.000Z',
      baseline_seq: 0,
      observed_through_seq: 1,
      recent_facts: [],
      truncated: false,
    },
  };
  base._project_follow_pending = {
    'src-1:1:fact-1': {
      key: 'src-1:1:fact-1',
      source_thread_id: 'src-1',
      generation: 1,
      fact_id: 'fact-1',
      seq: 1,
      category: 'decision',
      at: '2026-12-13T00:00:01.000Z',
      label: 'Question needs an answer',
      card_id: 'card-1',
      card_kind: 'question',
      status: 'pending',
      retry_count: 0,
    },
  };
  Object.assign(base, overrides);
  await hub.save(base);
  return hub.thread(base.id);
}

test('1. acceptance moves on and exact turn end settles a one-off', { timeout: 5000 }, async (t) => {
  const { hub } = await setupHub(t);
  const now = Date.parse('2026-12-16T10:00:00Z');
  hub.now = () => now;
  const thread = await makeProjectLeadThread(hub, { _project_follows: {}, _project_follow_pending: {} });
  const lead = thread.sessions[0]; lead.follow_update_protocol = 2;
  thread._project_schedules = { s: { schedule_id: 's', status: 'active', next_at: '2026-12-16T09:00:00.000Z',
    title: 'Check', instruction: 'Report', days: null, date: '2026-12-16', time: '09:00', zone: 'UTC', threads: [] } };
  await saveFixture(hub, thread);
  let sends = 0, submit;
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return { follow_update_protocol: 2 };
    if (route.endsWith('/submit')) { sends++; submit = body.id; return { id: body.id, session_instance: 'inst-1', pane_generation: 7, account: 'acct-1', follow_update: { state: 'consumed', turn_ended: false } }; }
    return {};
  };
  await schedule.tick(hub);
  const deadline = Date.now() + 3000;
  let current = await hub.thread(thread.id);
  while (!Object.values(current._project_schedule_runs || {}).some(r => r.state === 'running') && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 10)); current = await hub.thread(thread.id);
  }
  assert.equal(sends, 1);
  let run = Object.values(current._project_schedule_runs || {})[0];
  assert.equal(run.state, 'running'); assert.equal(current._project_schedules.s.next_at, null);
  await hub.withCoordinatedThread(thread.id, async () => {
    current = await hub.thread(thread.id);
    await sessions.event(hub, { type: 'turn-ended', thread_id: thread.id, session: lead.name, submission: { id: submit } }, new Date().toISOString(), { thread: current, deliver: false });
  });
  current = await hub.thread(thread.id); run = current._project_schedule_runs[run.run_id];
  assert.equal(run.outcome, 'finished'); assert.equal(current._project_schedules.s.status, 'finished');
});

function directSchedule(overrides = {}) {
  return { schedule_id: 's', status: 'active', next_at: '2026-12-13T09:00:00.000Z',
    title: 'Check', instruction: 'Report', days: [0, 1, 2, 3, 4, 5, 6], date: '2026-12-13', time: '09:00', zone: 'UTC', threads: [], ...overrides };
}

test('15. a moved one-off stays active when its run settles', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t);
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  await awaitRun(f.hub, f.thread.id, d => d._project_schedule_runs[run.run_id].state === 'running');
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); d._project_schedules.s.next_at = '2026-12-18T09:00:00.000Z'; await saveFixture(f.hub, d); });
  await eventFor(f, 'turn-ended', run.submit_id);
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedules.s.status, 'active');
  assert.equal(current._project_schedules.s.next_at, '2026-12-18T09:00:00.000Z'); assert.equal(f.machine.sends, 1);
});

test('16. missed repeats collapse and lateness begins at five minutes', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t);
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); d._project_schedules.s = directSchedule(); await saveFixture(f.hub, d); });
  f.clock.now = Date.parse('2026-12-16T09:00:00Z');
  const current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  assert.equal(run.missed, 3); assert.equal(run.late, true); assert.equal(f.machine.sends, 1);
  const other = { _project_schedules: { s: directSchedule() } };
  assert.equal(schedule.reserveInPlace(other, { submitId: 'other', session: 'lead', nowMs: Date.parse('2026-12-13T09:04:59Z') }).late, false);
});

test('18. earliest of two due schedules reserves alone until settlement', () => {
  const dest = { _project_schedules: { later: directSchedule({ schedule_id: 'later', next_at: '2026-12-14T09:00:00.000Z' }), earlier: directSchedule({ schedule_id: 'earlier' }) } };
  const nowMs = Date.parse('2026-12-15T09:00:00Z');
  const first = schedule.reserveInPlace(dest, { submitId: 'one', session: 'lead', nowMs });
  assert.equal(first.schedule_id, 'earlier');
  assert.equal(schedule.reserveInPlace(dest, { submitId: 'two', session: 'lead', nowMs }), null);
  schedule.acceptedInPlace(dest, first.run_id, new Date(nowMs).toISOString());
  schedule.settleInPlace(dest, first.run_id, 'finished', new Date(nowMs).toISOString());
  assert.equal(schedule.reserveInPlace(dest, { submitId: 'two', session: 'lead', nowMs }).schedule_id, 'later');
});

test('20. schedule message includes its marker, request, facts and boundaries', () => {
  const dest = { _project_schedules: { s: directSchedule({ threads: [{ thread_id: 'target', target_finish: 'done', target_finish_label: 'Done', boundary_note: 'Keep API' }] }) },
    _project_delegations: { target: { thread_id: 'target', delegation_id: 'handoff-1', status: 'active', target_finish: 'pr_built', target_finish_label: 'PR ready', boundary_note: 'Ask before pushing' } } };
  const run = schedule.reserveInPlace(dest, { submitId: 'sub', session: 'lead', nowMs: Date.parse('2026-12-16T09:00:00Z') });
  const text = followDelivery.formatScheduleText(run, dest);
  assert.match(text, /^\[wc:follow-update sub\]/);
  for (const value of ['Check', 'Sun, Dec 13, 9:00 AM (UTC)', 'late', '3', 'Report', 'target', 'PR ready', 'Ask before pushing', 'handoff-1']) assert.ok(text.includes(value), value);
});

async function deliveryFixture(t, { mode = 'consumed', ended = false, legacy = false, toolSteps } = {}) {
  const { hub, stateDir, machine: network } = await setupHub(t, { toolSteps });
  const originalCall = hub.call.bind(hub);
  const clock = { now: Date.parse('2026-12-16T10:00:00Z') };
  hub.now = () => clock.now;
  const thread = await makeProjectLeadThread(hub, { _project_follows: {}, _project_follow_pending: {} });
  thread.sessions[0].follow_update_protocol = 2;
  thread.sessions[0].worktree = path.join(stateDir, `project-lead-${thread.id}`);
  if (legacy) { thread.sessions[0].cli = 'pi'; thread.sessions[0].provider = 'openrouter'; delete thread.sessions[0]._lead_input_enrollment; }
  thread._project_schedules = { s: directSchedule({ days: null, date: '2026-12-16', next_at: '2026-12-16T09:00:00.000Z' }) };
  await saveFixture(hub, thread);
  const machine = { sends: 0, mode, ended, ids: [], text: [], pending: null };
  machine.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return { follow_update_protocol: 2 };
    if (route.includes('/transcript')) return { data: machine.transcript || '' };
    if (method === 'POST' && route.includes('/submit')) {
      machine.sends++; machine.ids.push(body.id || body.submit_id); machine.text.push(body.text);
      if (machine.pending) await machine.pending;
      if (machine.loseFirstReply && machine.sends === 1) throw new Error('machine reply lost');
      if (machine.acceptOnSend) machine.mode = 'consumed';
      if (!body.text.startsWith('[wc:follow-update')) return { id: body.id, disposition: 'accepted', turn_state: 'active', turn_id: body.id };
      return receipt(body.id || body.submit_id);
    }
    if (route.includes('/receipts/') || (method === 'GET' && route.includes('/submit/'))) return receipt(decodeURIComponent(route.split('/').pop().split('?')[0]));
    return {};
  };
  function receipt(id) {
    const base = { id, session_instance: 'inst-1', pane_generation: 7, account: machine.receiptAccount || 'acct-1' };
    if (machine.mode === 'uncertain') return base;
    if (machine.mode === 'buffered') return { ...base, disposition: 'buffered', follow_update: { state: 'no_effect', turn_ended: false } };
    return { ...base, disposition: machine.mode === 'no_effect' ? 'unsent' : 'accepted', follow_update: { state: machine.mode, turn_ended: machine.ended }, ...(machine.completion ? { completion: machine.completion } : {}) };
  }
  hub.call = machine.call;
  return { hub, stateDir, thread, leadName: thread.sessions[0].name, clock, machine, network, originalCall };
}
async function awaitRun(hub, threadId, predicate) {
  const deadline = Date.now() + 3000;
  let current;
  do {
    current = await hub.thread(threadId);
    if (predicate(current)) return current;
    await new Promise(resolve => setTimeout(resolve, 10));
  } while (Date.now() < deadline);
  assert.fail('deadline waiting for run state');
}
async function sendDue(f) {
  await schedule.tick(f.hub);
  return awaitRun(f.hub, f.thread.id, d => f.machine.sends > 0 && Object.values(d._project_schedule_runs || {}).length > 0);
}
async function eventFor(f, type, submitId, extra = {}) {
  await f.hub.withCoordinatedThread(f.thread.id, async () => {
    const current = await f.hub.thread(f.thread.id);
    await sessions.event(f.hub, { type, thread_id: f.thread.id, session: f.leadName, submission: { id: submitId }, ...extra }, new Date(f.clock.now).toISOString(), { thread: current, deliver: false });
  });
}

test('6. the previous turn end does not settle a reserved run', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t, { mode: 'uncertain' });
  let current = await sendDue(f);
  const run = Object.values(current._project_schedule_runs)[0];
  await eventFor(f, 'turn-ended', 'previous');
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].state, 'sending');
  assert.equal(f.machine.sends, 1);
});

test('7. an already-ended receipt settles with a live or gone session', { timeout: 5000 }, async t => {
  for (const live of [true, false]) {
    const f = await deliveryFixture(t, { mode: 'uncertain' });
    let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
    f.machine.mode = 'consumed'; f.machine.ended = true;
    if (!live) await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); d.sessions[0].live = false; await f.hub.save(d); });
    await followDelivery.reconcileAttempt(f.hub, f.thread.id, { submitId: run.submit_id });
    current = await f.hub.thread(f.thread.id);
    assert.equal(current._project_schedule_runs[run.run_id].outcome, 'finished');
    assert.equal(f.machine.sends, 1);
  }
});

test('10. uncertain delivery stays fenced after ten minutes and accepts later exact evidence', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t, { mode: 'uncertain' });
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  f.clock.now += 11 * 60000;
  await schedule.tick(f.hub); current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].state, 'sending');
  assert.equal(followDelivery.status(f.hub, current).text, 'Scheduled work could not be confirmed. Resume chat to continue.');
  assert.equal(f.machine.sends, 1);
  f.machine.mode = 'consumed'; f.machine.ended = true;
  await followDelivery.reconcileAttempt(f.hub, f.thread.id, { submitId: run.submit_id });
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].outcome, 'finished');
});

test('13. a vanished running session is interrupted and never repeated', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t);
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  current = await awaitRun(f.hub, f.thread.id, d => d._project_schedule_runs[run.run_id].state === 'running');
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); d.sessions[0].live = false; await f.hub.save(d); });
  await schedule.tick(f.hub); current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].outcome, 'interrupted'); assert.equal(f.machine.sends, 1);
});

async function replaceHub(t, f) {
  await f.hub.close();
  const hub = new Hub({ stateDir: f.stateDir });
  hub.now = () => f.clock.now; hub.call = f.machine.call;
  await hub.init(); t.after(() => hub.close()); f.hub = hub;
}

test('2. a new hub preserves a sending run without sending twice', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t, { mode: 'uncertain' });
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  await replaceHub(t, f); await schedule.tick(f.hub);
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].state, 'sending'); assert.equal(f.machine.sends, 1);
  f.machine.mode = 'consumed'; f.machine.ended = true;
  await followDelivery.reconcileAttempt(f.hub, f.thread.id, { submitId: run.submit_id });
  current = await f.hub.thread(f.thread.id); assert.equal(current._project_schedule_runs[run.run_id].outcome, 'finished');
});

test('3. a new hub reconciles a running run without sending twice', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t);
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  await awaitRun(f.hub, f.thread.id, d => d._project_schedule_runs[run.run_id].state === 'running');
  f.machine.ended = true;
  await replaceHub(t, f); await schedule.tick(f.hub);
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].outcome, 'finished'); assert.equal(f.machine.sends, 1);
});

test('R5 1. a starting hub checks scheduled work by itself, and only when there is some', { timeout: 8000 }, async t => {
  const ticks = t.mock.method(schedule, 'tick');
  const f = await deliveryFixture(t);
  assert.equal(ticks.mock.callCount(), 0, 'a hub with nothing scheduled starts without the check');
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  await awaitRun(f.hub, f.thread.id, d => d._project_schedule_runs[run.run_id].state === 'running');
  f.machine.ended = true;
  const before = ticks.mock.callCount();
  await replaceHub(t, f);
  assert.equal(ticks.mock.callCount(), before + 1, 'a hub with scheduled work checks it once at startup');
  await awaitRun(f.hub, f.thread.id, d => d._project_schedule_runs[run.run_id].state === 'settled');
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].outcome, 'finished'); assert.equal(f.machine.sends, 1);
});

test('R8 1. the timer removes an ended schedule after 30 days in a project where nothing else happens', { timeout: 8000 }, async t => {
  const f = await deliveryFixture(t);
  const kept = async () => Object.keys((await f.hub.thread(f.thread.id))._project_schedules);
  const row = (await schedule.create(f.hub, f.thread.id, { title: 'Later', instruction: 'Check', date: '2027-12-16', time: '12:00', zone: 'UTC' })).schedule;
  await schedule.cancel(f.hub, f.thread.id, 's');
  await schedule.cancel(f.hub, f.thread.id, row.schedule_id);
  f.clock.now += 29 * 86_400_000; await schedule.tick(f.hub);
  assert.deepEqual((await kept()).sort(), ['s', row.schedule_id].sort(), 'kept for 30 days');
  f.clock.now += 2 * 86_400_000; await schedule.tick(f.hub);
  assert.deepEqual(await kept(), []);
  assert.deepEqual(f.hub.threadWork.ids('project_schedule'), [], 'the timer has nothing left to look at');
  assert.equal(f.machine.sends, 0);
});

test('4. a new hub settles a previously ended turn without sending twice', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t);
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  await awaitRun(f.hub, f.thread.id, d => d._project_schedule_runs[run.run_id].state === 'running');
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); d.sessions[0]._follow_update_turn.state = 'ended'; await f.hub.save(d); });
  await replaceHub(t, f); await schedule.tick(f.hub);
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].outcome, 'finished'); assert.equal(f.machine.sends, 1);
});

test('5. a new hub leaves a settled run settled without sending twice', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t, { ended: true });
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  await awaitRun(f.hub, f.thread.id, d => d._project_schedule_runs[run.run_id].state === 'settled');
  await replaceHub(t, f); await schedule.tick(f.hub);
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].outcome, 'finished'); assert.equal(f.machine.sends, 1);
});

test('8. proven unsent deletes the run and retries current wording', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t, { mode: 'uncertain' });
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); d._project_schedules.s.instruction = 'New wording'; await saveFixture(f.hub, d); });
  f.machine.mode = 'no_effect'; await followDelivery.reconcileAttempt(f.hub, f.thread.id, { submitId: run.submit_id });
  current = await f.hub.thread(f.thread.id); assert.equal(current._project_schedule_runs[run.run_id], undefined);
  f.machine.mode = 'consumed'; f.machine.ended = true; await schedule.tick(f.hub);
  await awaitRun(f.hub, f.thread.id, () => f.machine.sends === 2);
  assert.match(f.machine.text[1], /New wording/); assert.notEqual(f.machine.ids[0], f.machine.ids[1]);
});

test('9. an unsent run is not retried after cancellation or moving it later', { timeout: 5000 }, async t => {
  for (const edit of ['cancel', 'move']) {
    const f = await deliveryFixture(t, { mode: 'uncertain' });
    let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
    await f.hub.withCoordinatedThread(f.thread.id, async () => {
      const d = await f.hub.thread(f.thread.id);
      if (edit === 'cancel') { d._project_schedules.s.status = 'cancelled'; d._project_schedules.s.next_at = null; d._project_schedule_runs[run.run_id].cancelled_at = new Date(f.clock.now).toISOString(); }
      else d._project_schedules.s.next_at = '2026-12-17T09:00:00.000Z';
      await saveFixture(f.hub, d);
    });
    f.machine.mode = 'no_effect'; await followDelivery.reconcileAttempt(f.hub, f.thread.id, { submitId: run.submit_id });
    await schedule.tick(f.hub); current = await f.hub.thread(f.thread.id);
    assert.equal(current._project_schedule_runs[run.run_id], undefined); assert.equal(f.machine.sends, 1);
  }
});

test('11. Resume chat releases an unclear run as unconfirmed only once', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t, { mode: 'uncertain' });
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  await f.hub.withCoordinatedThread(f.thread.id, async () => {
    const d = await f.hub.thread(f.thread.id); d.sessions[0].live = false;
    followDelivery.releaseUncertainForReplacement(d, f.leadName, run.submit_id, f.clock.now); await f.hub.save(d);
  });
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].outcome, 'unconfirmed'); assert.equal(current._project_schedules.s.next_at, null);
  f.machine.mode = 'consumed'; f.machine.ended = true;
  await followDelivery.reconcileAttempt(f.hub, f.thread.id, { submitId: run.submit_id }); await schedule.tick(f.hub);
  current = await f.hub.thread(f.thread.id); assert.equal(current._project_schedule_runs[run.run_id].outcome, 'unconfirmed'); assert.equal(f.machine.sends, 1);
});

test('12. failed, stopped and limited exact turns interrupt; another submit does not', { timeout: 10000 }, async t => {
  for (const [type, extra] of [['turn-failed', {}], ['turn-ended', { interrupted: true }], ['limit-hit', { limited_until: '2026-12-16T11:00:00.000Z' }]]) {
    const f = await deliveryFixture(t);
    let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
    await awaitRun(f.hub, f.thread.id, d => d._project_schedule_runs[run.run_id].state === 'running');
    await eventFor(f, type, 'other', extra);
    current = await f.hub.thread(f.thread.id); assert.equal(current._project_schedule_runs[run.run_id].state, 'running');
    await eventFor(f, type, run.submit_id, extra);
    current = await f.hub.thread(f.thread.id); assert.equal(current._project_schedule_runs[run.run_id].outcome, 'interrupted', type);
    assert.equal(f.machine.sends, 1);
  }
  const f = await deliveryFixture(t, { mode: 'uncertain' });
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  await eventFor(f, 'turn-failed', run.submit_id);
  f.machine.mode = 'consumed'; f.machine.ended = false;
  await followDelivery.reconcileAttempt(f.hub, f.thread.id, { submitId: run.submit_id });
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].outcome, 'interrupted'); assert.equal(f.machine.sends, 1);
});

test('14. cancelling while sending takes effect when its accepted turn ends', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t, { mode: 'uncertain' });
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); d._project_schedule_runs[run.run_id].cancelled_at = new Date(f.clock.now).toISOString(); d._project_schedules.s.status = 'cancelled'; await saveFixture(f.hub, d); });
  f.machine.mode = 'consumed'; await followDelivery.reconcileAttempt(f.hub, f.thread.id, { submitId: run.submit_id });
  await eventFor(f, 'turn-ended', run.submit_id);
  current = await f.hub.thread(f.thread.id); assert.equal(current._project_schedule_runs[run.run_id].outcome, 'cancelled'); assert.equal(f.machine.sends, 1);
});

test('19. a legacy unclear run is pinned instead of resent', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t, { mode: 'uncertain', legacy: true });
  let current = await sendDue(f); const run = Object.values(current._project_schedule_runs)[0];
  f.clock.now += 11 * 60000; await schedule.tick(f.hub); await schedule.tick(f.hub);
  current = await f.hub.thread(f.thread.id); assert.equal(current._project_schedule_runs[run.run_id].state, 'sending'); assert.equal(f.machine.sends, 1);
});

test('21. overlapping ticks during a send submit only once', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t);
  let release; f.machine.pending = new Promise(resolve => { release = resolve; }); t.after(() => release());
  await schedule.tick(f.hub);
  await awaitRun(f.hub, f.thread.id, () => f.machine.sends === 1);
  await Promise.all([schedule.tick(f.hub), schedule.tick(f.hub)]);
  assert.equal(f.machine.sends, 1); release();
  await awaitRun(f.hub, f.thread.id, d => Object.values(d._project_schedule_runs || {}).some(r => r.state === 'running'));
});

test('17. queued user input goes first and a due run precedes waiting thread updates', { timeout: 5000 }, async t => {
  const f = await deliveryFixture(t);
  const sends = [];
  f.hub.call = async (machine, route, method, body) => {
    if (route.endsWith('/submit') && method === 'POST') {
      sends.push(body.kind || 'user');
      if (body.kind !== 'follow_update') return { id: body.id, disposition: 'accepted', turn_id: 'user-turn', turn_state: 'active' };
    }
    return f.machine.call(machine, route, method, body);
  };
  await f.hub.withCoordinatedThread(f.thread.id, async () => {
    const d = await f.hub.thread(f.thread.id);
    d._project_follows = { source: { thread_id: 'source', status: 'active', generation: 1 } };
    d._project_follow_pending = { fact: { key: 'fact', source_thread_id: 'source', generation: 1, status: 'pending', fact_id: 'fact', seq: 1, label: 'Update' } };
    await sessions.enqueue(f.hub, d, f.leadName, 'Collin first', 'user', false, { save: false, deliver: false });
    await saveFixture(f.hub, d);
  });
  await schedule.tick(f.hub);
  await sessions.wakeOrdinary(f.hub, f.thread.id, f.leadName);
  let current = await f.hub.thread(f.thread.id);
  const userId = current.sessions[0].active_submit_id;
  await eventFor(f, 'turn-ended', userId);
  await schedule.tick(f.hub);
  current = await awaitRun(f.hub, f.thread.id, d => Object.values(d._project_schedule_runs || {}).some(r => r.state === 'running'));
  assert.deepEqual(sends.slice(0, 2), ['user', 'follow_update']);
  assert.match(f.machine.text[0], /Scheduled work/);
  assert.equal(current._project_follow_pending.fact.status, 'pending');
});

async function s3SetLead(f, state) {
  await f.hub.withCoordinatedThread(f.thread.id, async () => {
    const d = await f.hub.thread(f.thread.id);
    if (state === 'none') { d.sessions = []; d.queues = {}; delete d.active_lead; }
    else { d.sessions[0].live = false; d.sessions[0].status = 'ended'; }
    await saveFixture(f.hub, d);
  });
}

function s3Machine(f, starts = []) {
  f.hub.call = async (machine, route, method, body, ...rest) => {
    if (route === '/v1/sessions' && method === 'POST') {
      starts.push(structuredClone(body));
      const started = await f.originalCall(machine, route, method, body, ...rest);
      return { ...started, follow_update_protocol: 2, session_instance: 'inst-1', pane_generation: 7 };
    }
    if (route === '/v1/status') return { ...await f.originalCall(machine, route, method, body, ...rest), follow_update_protocol: 2 };
    if (route.includes('/submit') || route.includes('/receipts/')) return f.machine.call(machine, route, method, body);
    return f.originalCall(machine, route, method, body, ...rest);
  };
  return starts;
}
async function s3FinishStart(f) {
  await f.hub.withCoordinatedThread(f.thread.id, async () => {
    const d = await f.hub.thread(f.thread.id);
    const lead = [...d.sessions].reverse().find(s => s.role === 'lead' && s.live);
    if (!lead) return;
    f.machine.receiptAccount = lead.account;
    await sessions.event(f.hub, { type: 'turn-ended', thread_id: d.id, session: lead.name }, new Date(f.clock.now).toISOString(), { thread: d, deliver: false });
  });
}

test('S3-1. no lead starts and sends the due run once', { timeout: 8000 }, async t => {
  const f = await deliveryFixture(t); await s3SetLead(f, 'none');
  const starts = s3Machine(f);
  await schedule.tick(f.hub); await s3FinishStart(f);
  await sendDue(f); await schedule.tick(f.hub);
  assert.equal(starts.length, 1); assert.equal(f.machine.sends, 1);
});

test('S3-2. an ended lead restarts and sends the due run once', { timeout: 8000 }, async t => {
  const f = await deliveryFixture(t); await s3SetLead(f, 'ended');
  const starts = s3Machine(f);
  await schedule.tick(f.hub); await s3FinishStart(f);
  await sendDue(f); await schedule.tick(f.hub);
  assert.equal(starts.length, 1); assert.equal(f.machine.sends, 1);
});

test('S3-3. failed starts retain the due run and retry at 1, 5, 15 and 15 minutes across a hub restart', { timeout: 12000 }, async t => {
  const f = await deliveryFixture(t); await s3SetLead(f, 'ended');
  const starts = s3Machine(f); f.network.startOk = false;
  await schedule.tick(f.hub); assert.equal(starts.length, 1);
  let row = (await schedule.list(f.hub, f.thread.id)).schedules[0];
  assert.match(row.start_error, /start refused/); assert.equal(row.state, 'waiting');
  await replaceHub(t, f);
  f.originalCall = Object.getPrototypeOf(f.hub).call.bind(f.hub); s3Machine(f, starts);
  for (const [i, minutes] of [1, 5, 15, 15].entries()) {
    f.clock.now += minutes * 60000 - 1; await schedule.tick(f.hub); assert.equal(starts.length, i + 1);
    if (i === 3) f.network.startOk = true;
    f.clock.now++; await schedule.tick(f.hub); assert.equal(starts.length, i + 2);
  }
  await s3FinishStart(f); await schedule.tick(f.hub);
  await awaitRun(f.hub, f.thread.id, () => f.machine.sends === 1);
  row = (await schedule.list(f.hub, f.thread.id)).schedules[0];
  assert.equal(row.start_error, null); assert.equal(f.machine.sends, 1);
});

test('S3-4. concurrent ticks and recovery do not start two leads', { timeout: 8000 }, async t => {
  const f = await deliveryFixture(t); await s3SetLead(f, 'ended');
  const starts = s3Machine(f);
  await f.hub.withCoordinatedThread(f.thread.id, async () => {
    const d = await f.hub.thread(f.thread.id);
    d._project_follows = { source: { thread_id: 'source', status: 'active', generation: 1 } };
    d._project_follow_pending = { fact: { key: 'fact', source_thread_id: 'source', generation: 1, status: 'pending', fact_id: 'fact', seq: 1, label: 'Update' } };
    await saveFixture(f.hub, d);
  });
  await Promise.all([schedule.tick(f.hub), schedule.tick(f.hub)]);
  await require('../app/project-follow-recovery.js').whenIdle(f.hub);
  await schedule.tick(f.hub); await s3FinishStart(f); await schedule.tick(f.hub);
  assert.equal(starts.length, 1);
  assert.equal(f.network.sessions.size, 1);
  const d = await f.hub.thread(f.thread.id);
  assert.equal(d.sessions[0].follow_update_recovery_attempted, true);
});

test('S3-5. stop pending, recovery and an unclear update wait', { timeout: 8000 }, async t => {
  const f = await deliveryFixture(t);
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); d.stop_pending = true; await saveFixture(f.hub, d); });
  await schedule.tick(f.hub); assert.equal(f.machine.sends, 0);
  assert.match((await schedule.list(f.hub, f.thread.id)).schedules[0].waiting, /stop/i);
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); delete d.stop_pending; d._project_follow_recovery = { state: 'pending' }; await saveFixture(f.hub, d); });
  await schedule.tick(f.hub); assert.equal(f.machine.sends, 0);
  assert.match((await schedule.list(f.hub, f.thread.id)).schedules[0].waiting, /recovery/i);
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); delete d._project_follow_recovery; await saveFixture(f.hub, d); });
  await require('../app/project-follow-recovery.js').whenIdle(f.hub);
  f.machine.mode = 'uncertain';
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); d.sessions[0].queue.push({ source: 'follow_update', submit_id: 'unclear', _lead_input: { state: 'uncertain' } }); await saveFixture(f.hub, d); });
  await schedule.tick(f.hub); assert.equal(f.machine.sends, 0);
  assert.match((await schedule.list(f.hub, f.thread.id)).schedules[0].waiting, /unclear/i);
});

test('S3-6. busy, queued, limited and prompted leads wait then run once late', { timeout: 12000 }, async t => {
  for (const condition of ['busy', 'queued', 'limited', 'prompt']) {
    await t.test(condition, async t => {
      const f = await deliveryFixture(t);
      await f.hub.withCoordinatedThread(f.thread.id, async () => {
        const d = await f.hub.thread(f.thread.id), lead = d.sessions[0];
        if (condition === 'busy') lead.turn_ended = false;
        if (condition === 'queued') lead.queue.push({ source: 'user', text: 'hello' });
        if (condition === 'limited') lead.limited_until = new Date(f.clock.now + 3600000).toISOString();
        if (condition === 'prompt') lead.prompt_hold = true;
        await saveFixture(f.hub, d);
      });
      await schedule.tick(f.hub); assert.equal(f.machine.sends, 0);
      assert.ok((await schedule.list(f.hub, f.thread.id)).schedules[0].waiting);
      await f.hub.withCoordinatedThread(f.thread.id, async () => {
        const d = await f.hub.thread(f.thread.id), lead = d.sessions[0];
        lead.turn_ended = true; lead.queue = []; d.queues[lead.name] = lead.queue; delete lead.limited_until; delete lead.prompt_hold; await saveFixture(f.hub, d);
      });
      const d = await sendDue(f); const run = Object.values(d._project_schedule_runs)[0];
      assert.equal(run.late, true); await schedule.tick(f.hub); assert.equal(f.machine.sends, 1);
    });
  }
});

test('S3-7. leads off waits and switching on wakes the late run', { timeout: 8000 }, async t => {
  const f = await deliveryFixture(t);
  const value = await f.hub.state.settings({}); value.project_leads = 'off'; await f.hub.state.saveSettings(value);
  await schedule.tick(f.hub); assert.equal(f.machine.sends, 0);
  assert.equal((await schedule.list(f.hub, f.thread.id)).schedules[0].waiting, 'Project leads are off.');
  const result = await require('../app/routes.js').invokeSettings(f.hub, 'PUT', '/preferences', { project_leads: 'on' });
  assert.equal(result.status, 200);
  const d = await awaitRun(f.hub, f.thread.id, d => f.machine.sends > 0 && Object.values(d._project_schedule_runs || {}).length > 0); assert.equal(Object.values(d._project_schedule_runs)[0].late, true); assert.equal(f.machine.sends, 1);
});

test('S3-8. disconnected and retired project generations never run', { timeout: 8000 }, async t => {
  const f = await deliveryFixture(t);
  const value = await f.hub.state.settings({}); value.disconnected_projects = [{ machine: 'hub', path: '/tmp/project' }]; await f.hub.state.saveSettings(value);
  await schedule.tick(f.hub); assert.equal(f.machine.sends, 0);
  value.disconnected_projects = []; value.project_lead_generations = [{ machine: 'hub', path: '/tmp/project', generation: 1 }]; await f.hub.state.saveSettings(value);
  await schedule.tick(f.hub); assert.equal(f.machine.sends, 0);
  assert.equal((await f.hub.thread(f.thread.id))._project_schedules.s.status, 'active');
});

test('S3-9. old lead and machine protocols wait and name the upgrade', { timeout: 8000 }, async t => {
  const f = await deliveryFixture(t);
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); d.sessions[0].follow_update_protocol = 1; await saveFixture(f.hub, d); });
  await schedule.tick(f.hub); assert.equal(f.machine.sends, 0);
  assert.match((await schedule.list(f.hub, f.thread.id)).schedules[0].waiting, /lead/i);
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); delete d.sessions[0].follow_update_protocol; await saveFixture(f.hub, d); });
  assert.match((await schedule.list(f.hub, f.thread.id)).schedules[0].waiting, /lead/i);
  await f.hub.withCoordinatedThread(f.thread.id, async () => { const d = await f.hub.thread(f.thread.id); d.sessions[0].follow_update_protocol = 2; await saveFixture(f.hub, d); });
  const call = f.hub.call; f.hub.call = (...args) => args[1] === '/v1/status' ? Promise.resolve({ follow_update_protocol: 1 }) : call(...args);
  await schedule.tick(f.hub); assert.equal(f.machine.sends, 0);
  assert.match((await schedule.list(f.hub, f.thread.id)).schedules[0].waiting, /machine/i);
});

test('S3-11. unanswered start retries the same identity and sends once', { timeout: 12000 }, async t => {
  const f = await deliveryFixture(t); await s3SetLead(f, 'none');
  const starts = s3Machine(f); f.network.dropNextStart = 2;
  await schedule.tick(f.hub);
  let d = await f.hub.thread(f.thread.id);
  assert.ok(d.sessions[0].unanswered_start); assert.equal(starts.length, 2);
  assert.equal(f.network.sessions.size, 1); assert.equal(f.machine.sends, 0);
  f.clock.now += 60000; await schedule.tick(f.hub);
  assert.equal(starts.length, 3);
  assert.deepEqual(starts.map(s => [s.name, s.token]), starts.map(() => [starts[0].name, starts[0].token]));
  assert.equal(f.network.sessions.size, 1);
  await s3FinishStart(f); await sendDue(f); await schedule.tick(f.hub);
  assert.equal(f.machine.sends, 1);
});

test('S3-12. a second unanswered retry keeps its identity and waits five minutes', { timeout: 12000 }, async t => {
  const f = await deliveryFixture(t); await s3SetLead(f, 'none');
  const starts = s3Machine(f); f.network.dropNextStart = 4;
  await schedule.tick(f.hub); f.clock.now += 60000; await schedule.tick(f.hub);
  let d = await f.hub.thread(f.thread.id);
  assert.ok(d.sessions[0].unanswered_start); assert.equal(starts.length, 4);
  assert.equal(d._project_schedules.s._start_retry.count, 2);
  f.clock.now += 5 * 60000 - 1; await schedule.tick(f.hub); assert.equal(starts.length, 4);
  f.clock.now++; await schedule.tick(f.hub); assert.equal(starts.length, 5);
  assert.deepEqual(starts.map(s => [s.name, s.token]), starts.map(() => [starts[0].name, starts[0].token]));
  assert.equal(f.network.sessions.size, 1);
  await s3FinishStart(f); await sendDue(f); assert.equal(f.machine.sends, 1);
});

test('S3-13. a lead Collin starts by writing clears the schedule start error', { timeout: 8000 }, async t => {
  const f = await deliveryFixture(t); await s3SetLead(f, 'none');
  s3Machine(f); f.network.startOk = false; await schedule.tick(f.hub);
  assert.ok((await schedule.list(f.hub, f.thread.id)).schedules[0].start_error);
  f.network.startOk = true;
  await f.hub.withThread(f.thread.id, async () => require('../app/project-lead.js').message(f.hub, await f.hub.thread(f.thread.id), 'Hello'));
  await schedule.tick(f.hub);
  const d = await f.hub.thread(f.thread.id);
  assert.ok(d.sessions.some(s => s.live));
  assert.equal(d._project_schedules.s._start_retry, undefined);
  assert.equal((await schedule.list(f.hub, f.thread.id)).schedules[0].start_error, null);
});


test('S3-7. switching on returns while a slow start is in flight and close waits', { timeout: 8000 }, async t => {
  const f = await deliveryFixture(t); await s3SetLead(f, 'none');
  const value = await f.hub.state.settings({}); value.project_leads = 'off'; await f.hub.state.saveSettings(value);
  s3Machine(f); const call = f.hub.call;
  let release; const hold = new Promise(resolve => { release = resolve; }); t.after(() => release());
  let starting = false;
  f.hub.call = async (...args) => { if (args[1] === '/v1/sessions' && args[2] === 'POST') { starting = true; await hold; } return call(...args); };
  const result = await require('../app/routes.js').invokeSettings(f.hub, 'PUT', '/preferences', { project_leads: 'on' });
  assert.equal(result.status, 200);
  await awaitRun(f.hub, f.thread.id, () => starting);
  let closed = false; const closing = f.hub.close().then(() => { closed = true; });
  await new Promise(resolve => setImmediate(resolve)); assert.equal(closed, false);
  release(); await closing; assert.equal(closed, true);
});

test('S3-14. starting and slot-waiting leads are not started again', { timeout: 8000 }, async t => {
  for (const status of ['starting', 'waiting']) {
    const f = await deliveryFixture(t); const starts = s3Machine(f);
    await f.hub.withCoordinatedThread(f.thread.id, async () => {
      const d = await f.hub.thread(f.thread.id); d.sessions[0].status = status; d.sessions[0].ready = false; await saveFixture(f.hub, d);
    });
    assert.match((await schedule.list(f.hub, f.thread.id)).schedules[0].waiting, /start/i);
    await schedule.tick(f.hub); assert.equal(starts.length, 0); assert.equal(f.machine.sends, 0);
  }
});

test('S3-15. schedule message uses the schedule zone or hub zone', () => {
  const due = '2026-12-16T09:00:00.000Z';
  const run = { submit_id: 'sub', schedule_id: 's', title: 'Check', instruction: 'Report', due_at: due, zone: 'Pacific/Honolulu', threads: [] };
  const dest = { _project_schedules: { s: directSchedule({ zone: 'Asia/Tokyo' }) } };
  assert.ok(followDelivery.formatScheduleText(run, dest).includes(`${schedule.localLabel(due, 'Asia/Tokyo')} (Asia/Tokyo)`));
  delete dest._project_schedules.s.zone;
  const zone = schedule.hubZone();
  assert.ok(followDelivery.formatScheduleText(run, dest).includes(`${schedule.localLabel(due, zone)} (${zone})`));
});

test('S3-16. accepting a run clears a saved start error', () => {
  const dest = { _project_schedules: { s: directSchedule({ _start_retry: { message: 'old error' } }) } };
  const run = schedule.reserveInPlace(dest, { submitId: 'sub', session: 'lead', nowMs: Date.parse('2026-12-16T10:00:00Z') });
  assert.equal(schedule.acceptedInPlace(dest, run.run_id, '2026-12-16T10:00:00.000Z'), true);
  assert.equal(dest._project_schedules.s._start_retry, undefined);
});

const lines = rows => rows.map(row => JSON.stringify(row)).join('\n');
const WRITERS = {
  claude: (turns) => turns.flatMap(([input, replies], t) => [
    { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: input } },
    ...replies.flatMap((reply, r) => (typeof reply === 'string'
      ? [{ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: reply }] } }]
      : [{ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: `c${t}-${r}`, name: reply.tool, input: reply.input }] } },
        { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: `c${t}-${r}`, content: reply.result || 'ok' }] } }])),
  ]),
  codex: (turns) => turns.flatMap(([input, replies], t) => [
    { type: 'turn_context', payload: {} },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: input }] } },
    ...replies.flatMap((reply, r) => (typeof reply === 'string'
      ? [{ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply }] } }]
      : [{ type: 'response_item', payload: { type: 'function_call', call_id: `c${t}-${r}`, name: reply.tool, arguments: JSON.stringify(reply.input) } },
        { type: 'response_item', payload: { type: 'function_call_output', call_id: `c${t}-${r}`, output: reply.result || 'ok' } }])),
  ]),
  agy: (turns) => turns.flatMap(([input, replies]) => [
    { type: 'USER_INPUT', content: `<USER_REQUEST>\n${input}\n</USER_REQUEST>` },
    ...replies.flatMap((reply) => (typeof reply === 'string'
      ? [{ type: 'PLANNER_RESPONSE', content: reply }]
      : [{ type: 'PLANNER_RESPONSE', content: '', tool_calls: [{ name: reply.tool, args: reply.input }] }, { type: 'GENERIC', content: reply.result || 'ok' }])),
  ]),
  kimi: (turns) => turns.flatMap(([input, replies], t) => [
    { type: 'turn.prompt', origin: { kind: 'user' }, turnId: t, input: [{ type: 'text', text: input }] },
    ...replies.flatMap((reply, r) => (typeof reply === 'string'
      ? [{ type: 'context.append_loop_event', event: { type: 'content.part', stepUuid: `s${t}-${r}`, part: { type: 'text', text: reply } } }]
      : [{ type: 'context.append_loop_event', event: { type: 'tool.call', toolCallId: `c${t}-${r}`, name: reply.tool, args: reply.input } },
        { type: 'context.append_loop_event', event: { type: 'tool.result', toolCallId: `c${t}-${r}`, result: { output: reply.result || 'ok' } } }])),
  ]),
  pi: (turns) => turns.flatMap(([input, replies], t) => [
    { type: 'message', message: { role: 'user', content: [{ type: 'text', text: input }] } },
    ...replies.flatMap((reply, r) => (typeof reply === 'string'
      ? [{ type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: reply }] } }]
      : [{ type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: `c${t}-${r}`, name: reply.tool, arguments: reply.input }] } },
        { type: 'message', message: { role: 'toolResult', toolCallId: `c${t}-${r}`, content: [{ type: 'text', text: reply.result || 'ok' }] } }])),
  ]),
};
const write = (cli, turns) => lines(WRITERS[cli](turns));
const shown = (cli, turns, thread) => transcriptItems(cli, write(cli, turns), thread, 'lead').map((item) => `${item.type}:${item.text}`);


test('T4 1. actual scheduled submission and same-ID retry stay hidden until settlement on each connector', { timeout: 10000 }, async t => {
  const f = await deliveryFixture(t, { mode: 'uncertain' });
  f.machine.loseFirstReply = true;
  let current = await sendDue(f);
  const run = Object.values(current._project_schedule_runs)[0];
  current = await awaitRun(f.hub, f.thread.id, d => {
    const lead = d.sessions[0], entry = lead.queue[0];
    return entry?._lead_input?.state === 'uncertain' && !sessions.isFollowUpdateDispatching(f.hub, d, lead, entry);
  });
  const submitted = f.machine.text[0];
  assert.equal(current.sessions[0].queue[0]._lead_input.text, submitted);
  assert.equal(current._follow_update_publications[run.submit_id], followUpdateHash(submitted));
  const { splitFollowTrailer, followHash } = require('../../connectors/hub-common');
  assert.equal(run.publication_hash, followHash(splitFollowTrailer(submitted).trailer));
  const transcript = [[submitted, ['Run reply']]];
  assert.equal(current._project_schedule_runs[run.run_id].state, 'sending');
  for (const cli of Object.keys(WRITERS)) assert.deepEqual(shown(cli, transcript, current), [], cli);
  f.machine.mode = 'buffered';
  assert.equal((await followDelivery.reconcileAttempt(f.hub, f.thread.id, { submitId: run.submit_id })).outcome, 'buffered');
  // Only the second send is accepted. Accepting sooner would let a hub pass read the receipt and rightly never resend.
  f.machine.acceptOnSend = true;
  await f.hub.withCoordinatedThread(f.thread.id, async () => {
    const thread = await f.hub.thread(f.thread.id);
    await sessions.deliver(f.hub, thread, thread.sessions[0], { coordinated: true });
  });
  // Under load the hub's own pass can hold this entry when deliver() is called; it then sends the same id itself.
  await awaitRun(f.hub, f.thread.id, d => f.machine.ids.length > 1 && schedule.getRun(d, run.run_id)?.state === 'running');
  assert.deepEqual(f.machine.ids, [run.submit_id, run.submit_id]);
  assert.deepEqual(f.machine.text, [submitted, submitted]);
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].state, 'running');
  for (const cli of Object.keys(WRITERS)) assert.deepEqual(shown(cli, transcript, current), [], cli);
  await eventFor(f, 'turn-ended', run.submit_id);
  current = await f.hub.thread(f.thread.id);
  assert.equal(current._project_schedule_runs[run.run_id].outcome, 'finished');
  for (const cli of Object.keys(WRITERS)) assert.deepEqual(shown(cli, transcript, current), ['assistant:Run reply'], cli);
});

async function activeRun(f) {
  await sendDue(f);
  const current = await awaitRun(f.hub, f.thread.id, d => schedule.unsettledRun(d)?.state === 'running');
  return schedule.unsettledRun(current);
}

function quietRun(f, run) {
  return require('../app/project-lead-actions.js').dispatch(f.hub, {
    action: 'schedule-quiet', calling_session: f.leadName, follow_update_submit_id: run.submit_id,
  }, 'hub');
}

test('T4 2. actual run text and steps stay private across consumers until non-quiet settlement', { timeout: 10000 }, async t => {
  const reply = 'Scheduled privacy sentinel';
  const tool = 'scheduled-private-tool';
  const consumers = [
    ['chatWithSnapshot', true, ({ chat }) => chat],
    ['compact projectChat', true, ({ chat }) => projectChat(chat, { mode: 'latest', pending: [], pendingAt: [] })],
    ['threadHistory', true, ({ f, current }) => threadHistory(f.hub, current)],
    ['sessions publicSession', false, ({ current }) => sessions.publicSession(current.sessions[0])],
    ['agents activity', false, ({ current }) => activity(current.sessions[0])],
    ['assistant-notices derive', false, ({ f, prior, current }) => {
      const record = structuredClone(current);
      deriveNotices(prior, record, true, f.clock.now);
      return record._assistant_notices;
    }],
    ['project-follow deriveSourceFacts', false, ({ f, prior, current }) => {
      const record = structuredClone(current);
      projectFollow.deriveSourceFacts(prior, record, f.clock.now);
      return record._project_follow_journal;
    }],
    ['handoff buildHandoffFile', false, ({ current }) => buildHandoffFile(current, {})],
  ];
  for (const quiet of [true, false]) await t.test(quiet ? 'quiet' : 'non-quiet', async t => {
    const f = await deliveryFixture(t, { toolSteps: 'show' });
    const prior = await f.hub.thread(f.thread.id);
    const run = await activeRun(f);
    const input = f.machine.text[0];
    const transcript = [[input, [reply, { tool: 'Bash', input: { command: tool } }]]];
    f.machine.transcript = write('codex', transcript);
    await eventFor(f, 'step', run.submit_id, {
      phase: 'start', step: { id: 'run-step', kind: 'shell', label: tool, started_at: new Date(f.clock.now).toISOString() },
    });
    async function check(state, visible) {
      const current = await f.hub.thread(f.thread.id);
      assert.equal(current.sessions[0].steps.find(step => step.id === 'run-step')?.internal, true);
      const { result: chat } = await chatWithSnapshot(f.hub, current.id);
      for (const [name, showsReplies, consume] of consumers) {
        const output = JSON.stringify(await consume({ f, prior, current, chat }) ?? null);
        const where = `${state} / ${name}`;
        assert.equal(output.includes(reply), visible && showsReplies, `${where}: ${output.slice(0, 600)}`);
        assert.ok(!output.includes('[wc:follow-update') && !output.includes('[wc:follow-through]'), where);
        if (!visible || !showsReplies) assert.ok(!output.includes(tool), where);
      }
      assert.equal(chat.items.some(item => item.type === 'tool'), visible, state);
      for (const cli of Object.keys(WRITERS)) {
        const items = shown(cli, transcript, current);
        assert.deepEqual(visible ? items.filter(item => !item.startsWith('tool:')) : items, visible ? [`assistant:${reply}`] : [], `${state} / ${cli}`);
      }
    }
    await check('running', false);
    if (quiet) await quietRun(f, run);
    await eventFor(f, 'turn-ended', run.submit_id);
    const settled = (await f.hub.thread(f.thread.id))._project_schedule_runs[run.run_id];
    assert.equal(settled.outcome, 'finished');
    assert.equal(Boolean(settled.quiet), quiet);
    await check(quiet ? 'settled quiet' : 'settled non-quiet', !quiet);
  });
});

test('4. usage-limit recovery submits Continue and publishes only an interrupted non-quiet run’s reply', { timeout: 15000 }, async t => {
  const followThrough = require('../app/follow-through.js');
  const cases = [
    ['expired at event', 'run'],
    ['periodic limit release', 'run'],
    ['queue retry', 'run'],
    ['delivery at expiry', 'run'],
    ['expired at event', 'quiet'],
    ['expired at event', 'ordinary update'],
  ];
  for (const [path, source] of cases) await t.test(`${path} / ${source}`, async t => {
    const f = await deliveryFixture(t);
    let run;
    if (source === 'ordinary update') {
      const ordinary = await makeProjectLeadThread(f.hub);
      await f.hub.withCoordinatedThread(f.thread.id, async () => {
        const thread = await f.hub.thread(f.thread.id);
        delete thread._project_schedules;
        thread._project_follows = ordinary._project_follows;
        thread._project_follow_pending = ordinary._project_follow_pending;
        await saveFixture(f.hub, thread);
      });
      followDelivery.schedule(f.hub, f.thread.id);
      await awaitRun(f.hub, f.thread.id, d => d.sessions[0]._follow_update_turn?.state === 'active');
    } else {
      run = await activeRun(f);
      if (source === 'quiet') await quietRun(f, run);
    }
    const first = f.machine.text[0];
    const submitId = f.machine.ids[0];
    const beforeContinuation = [];
    const continuation = followThrough.continuation;
    t.mock.method(followThrough, 'continuation', (thread, target, entry) => {
      if (entry.text === 'Continue.') {
        const id = target._follow_update_turn?.schedule_run_id;
        const runAtEnqueue = thread._project_schedule_runs?.[id];
        beforeContinuation.push([id, runAtEnqueue?.state, runAtEnqueue?.outcome]);
      }
      return continuation(thread, target, entry);
    });

    const held = path !== 'expired at event';
    // Event times below are real ones, so the hub's own clock must not lag behind them.
    f.clock.now = Date.now();
    const limit = Date.now() + (held ? 60_000 : -60_000);
    const structured = ['queue retry', 'delivery at expiry'].includes(path);
    await eventFor(f, 'turn-ended', submitId, {
      reading: { account: 'acct-1', quota_bucket: 'ordinary', at: new Date().toISOString(), limited_until: new Date(limit).toISOString() },
      ...(structured ? { structured_stop: true, owns_turn: true, quota_interrupted: true,
        guarded: true, generation: 'run-limit', delivery_id: 'run-limit-done', turn_end_seq: 1, pane_generation: 7 } : {}),
    });
    const current = await f.hub.thread(f.thread.id);
    if (run) assert.equal(current._project_schedule_runs[run.run_id].outcome, 'interrupted');
    assert.equal(current.sessions[0]._follow_update_turn.state, 'ended');
    if (held) {
      assert.deepEqual(beforeContinuation, []);
      assert.equal(current.sessions[0].limited_until, new Date(limit).toISOString());
      f.clock.now = limit + 1;
      const clock = t.mock.method(Date, 'now', () => f.clock.now);
      try {
        if (path === 'periodic limit release') await sessions.releaseLimits(f.hub);
        if (path === 'queue retry') await sessions.retryQueues(f.hub);
        if (path === 'delivery at expiry') {
          await f.hub.withCoordinatedThread(f.thread.id, async () => {
            const thread = await f.hub.thread(f.thread.id);
            await sessions.deliver(f.hub, thread, thread.sessions[0], { coordinated: true });
          });
        }
      } finally {
        clock.mock.restore();
      }
    } else {
      await f.hub.withCoordinatedThread(f.thread.id, async () => {
        const thread = await f.hub.thread(f.thread.id);
        await sessions.deliver(f.hub, thread, thread.sessions[0], { coordinated: true });
      });
    }
    assert.deepEqual(beforeContinuation, [run ? [run.run_id, 'settled', 'interrupted'] : [undefined, undefined, undefined]]);
    assert.equal(f.machine.text.length, 2);
    assert.match(f.machine.text[1], /^Continue\./);
    f.machine.transcript = write('codex', [[first, ['Interrupted report']], [f.machine.text[1], ['Continued report']]]);
    const { result } = await chatWithSnapshot(f.hub, f.thread.id);
    assert.deepEqual(result.items.filter(i => i.type === 'assistant').map(i => i.text), source === 'run' ? ['Interrupted report', 'Continued report'] : []);
    assert.ok(!result.items.some(i => i.type === 'human'));
  });
});

test('account-switch context after an interrupted run keeps its existing reply visibility', { timeout: 10000 }, async t => {
  const f = await deliveryFixture(t);
  const run = await activeRun(f);
  const limitedUntil = new Date(Date.now() + 60_000).toISOString();
  await eventFor(f, 'limit-hit', run.submit_id, { limited_until: limitedUntil });
  await f.hub.withCoordinatedThread(f.thread.id, async () => {
    const thread = await f.hub.thread(f.thread.id);
    assert.equal(thread._project_schedule_runs[run.run_id].outcome, 'interrupted');
    const lead = thread.sessions[0];
    // Start at the handoff to an admitted destination account. Exercise the real ready event and delivery.
    lead.switching = { id: 'switch', from: lead.account, to: 'acct-2' };
    lead.account = 'acct-2';
    delete lead.limited_until;
    await saveFixture(f.hub, thread);
  });
  await eventFor(f, 'ready', run.submit_id, { switch_id: 'switch', account: 'acct-2', pane_generation: 8 });
  await f.hub.withCoordinatedThread(f.thread.id, async () => {
    const thread = await f.hub.thread(f.thread.id);
    await sessions.deliver(f.hub, thread, thread.sessions[0], { coordinated: true });
  });
  assert.match(f.machine.text[1], /^\[wc:context switch\]/);
  f.machine.transcript = write('codex', [[f.machine.text[0], ['Partial run']], [f.machine.text[1], ['Report after switch']]]);
  const { result } = await chatWithSnapshot(f.hub, f.thread.id);
  assert.deepEqual(result.items.filter(i => i.type === 'assistant').map(i => i.text), ['Partial run', 'Report after switch']);
  assert.ok(!result.items.some(i => i.type === 'human'));
});

test('a receipt read before the limit, failure or stop event still settles the run interrupted', { timeout: 15000 }, async t => {
  const limitedUntil = '2026-12-16T15:00:00.000Z';
  for (const [name, completion, outcome, reason] of [
    ['limit', { type: 'limit-hit', limited_until: limitedUntil }, 'interrupted', 'limit'],
    ['limit in the reading', { type: 'turn-ended', reading: { limited_until: limitedUntil } }, 'interrupted', 'limit'],
    ['failure', { type: 'turn-failed' }, 'interrupted', 'failed'],
    ['stop', { type: 'turn-ended', interrupted: true }, 'interrupted', 'stopped'],
    ['ordinary end', { type: 'turn-ended' }, 'finished', undefined],
  ]) for (const uncertain of [false, true]) await t.test(`${name}${uncertain ? ', send still unclear' : ''}`, async t => {
    const f = await deliveryFixture(t, { mode: uncertain ? 'uncertain' : 'consumed' });
    const { run_id: id } = uncertain ? schedule.unsettledRun(await sendDue(f)) : await activeRun(f);
    if (uncertain) await awaitRun(f.hub, f.thread.id, d => d.sessions[0].queue[0]?._lead_input?.state === 'uncertain');
    f.machine.mode = 'consumed'; f.machine.ended = true; f.machine.completion = completion;
    if (uncertain) await followDelivery.reconcileAttempt(f.hub, f.thread.id, { submitId: schedule.getRun(await f.hub.thread(f.thread.id), id).submit_id });
    else await f.hub.withCoordinatedThread(f.thread.id, async () => {
      // The pass that sent the run may already have read the ended receipt; either way it is the only evidence.
      const thread = await f.hub.thread(f.thread.id);
      await followDelivery.reconcileActiveTurn(f.hub, thread, thread.sessions[0]);
      await saveFixture(f.hub, thread);
    });
    const thread = await f.hub.thread(f.thread.id);
    assert.equal(schedule.getRun(thread, id).outcome, outcome);
    assert.equal(thread.sessions[0]._follow_update_turn.end_reason, reason);
  });
});

test('live restart adopts project capabilities before the next scheduled delivery', { timeout: 15000 }, async t => {
  const { hub } = await setupHub(t);
  const restart = require('../app/live-restart.js');
  const settings = require('../app/settings.js');
  await settings.update(hub, value => { value.project_leads = 'on'; value.lead_order = ['gpt']; });
  hub.codeVersion = 'schedule-restart-test';
  const clock = { now: Date.parse('2026-12-16T08:00:00Z') };
  hub.now = () => clock.now;
  const thread = await makeProjectLeadThread(hub);
  const source = thread.sessions[0];
  Object.assign(source, { account: 'default-gpt', token: 'source-token', launch_confirmed: true,
    transport: 'native', native_runtime: { version: 1 }, session_instance: 'old-instance', follow_update_protocol: 2 });
  thread.project_lead_generation = 0;
  thread._project_delegations = { 'src-1': { thread_id: 'src-1', delegation_id: 'del-1', status: 'active', target_finish: 'pr_built' } };
  thread._project_schedules = { s: directSchedule({ days: null, date: '2026-12-16', next_at: '2026-12-16T09:00:00.000Z' }) };
  await saveFixture(hub, thread);
  const follows = structuredClone(thread._project_follows);
  const delegations = structuredClone(thread._project_delegations);
  let running = { ...source, thread_id: thread.id, managed: true, running: true };
  let releaseStop, releaseStart, enteredStop, enteredStart;
  const stopGate = new Promise(resolve => { releaseStop = resolve; });
  const startGate = new Promise(resolve => { releaseStart = resolve; });
  const stopEntered = new Promise(resolve => { enteredStop = resolve; });
  const startEntered = new Promise(resolve => { enteredStart = resolve; });
  const sends = [];
  let startBody;
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return { version: hub.codeVersion, live_restart: 1, native_restart_protocol: 1,
      native_restart_sessions: [{ name: source.name, instance: 'old-instance' }], follow_update_protocol: 2,
      codex: { installed: true, logged_in: true }, accounts: [{ id: 'default-gpt', cli: 'codex', logged_in: true }], sessions: running ? [running] : [] };
    if (route === '/v1/sessions' && method === 'GET') return running ? [running] : [];
    if (route === '/v1/preflight') return { ok: true };
    if (route.endsWith('/restart') && body.action === 'stop') { enteredStop(); await stopGate; running = null; return { state: 'stopped' }; }
    if (route.endsWith('/restart') && body.action === 'inspect') return running ? { state: 'running', session: running } : { state: 'absent' };
    if (route.includes('/transcript')) return { data: '' };
    if (route.includes('/submit') && method === 'POST') {
      sends.push({ route, body });
      return { protocol: 1, id: body.id || body.submit_id, disposition: 'accepted', turn_id: body.id || body.submit_id, turn_state: 'active', session_instance: 'new-instance', pane_generation: 7,
        account: 'default-gpt', follow_update: { state: 'consumed', turn_ended: true } };
    }
    return {};
  };
  hub.prepareCall = async (_machine, route, method, body) => {
    if (route !== '/v1/sessions' || method !== 'POST') return () => hub.call(_machine, route, method, body);
    startBody = structuredClone(body);
    return async () => {
      enteredStart(); await startGate;
      // The native start producer pins these fields for prompt_role project-lead
      // (machine/lib/native/lead.js, setup of a project lead).
      running = { name: body.name, thread_id: body.thread_id, role: body.role, restart_attempt: body.restart_attempt,
        cli: body.cli, account: body.account.id, model: body.model ?? null, status: 'ready', transport: 'native',
        native_runtime: { version: 1 }, session_instance: 'new-instance', pane_generation: 7,
        native_initial: { submit_id: 'role-new-instance', turn_id: 'role-turn' },
        project_lead_consultation: true, follow_update_protocol: 2 };
      return running;
    };
  };
  const roleCalls = [];
  const originalLayers = settings.roleLayers;
  t.mock.method(settings, 'roleLayers', (...args) => { const result = originalLayers(...args); roleCalls.push({ args, result }); return result; });
  const restarting = restart.startOrReplay(hub, thread.id, { expected_lead: source.name, attempt_id: 'schedule-restart' });
  try {
    await stopEntered;
    let current = await hub.thread(thread.id);
    assert.equal(current.sessions.find(s => s.name === source.name).restart_hold, true);
    followDelivery.schedule(hub, thread.id); await followDelivery.whenIdle(hub);
    assert.equal(sends.length, 0);
    releaseStop(); await startEntered;
    current = await hub.thread(thread.id);
    const reserved = current.sessions.find(s => s.name === current._live_restart.replacement_name);
    assert.ok(reserved.restart_hold);
    followDelivery.schedule(hub, thread.id); await followDelivery.whenIdle(hub);
    assert.equal(sends.length, 0);
    // Remove the independent held fact so the first post-adoption work is the later schedule.
    await hub.withThread(thread.id, async () => { const doc = await hub.thread(thread.id); doc._project_follow_pending = {}; await saveFixture(hub, doc); });
    releaseStart();
    const outcome = await restarting;
    assert.equal(outcome.state, 'succeeded', JSON.stringify(outcome));
    current = await hub.thread(thread.id);
    const lead = current.sessions.find(s => s.name === outcome.replacement);
    assert.equal(lead.follow_update_protocol, 2);
    assert.equal(lead.consultation_supported, true);
    assert.deepEqual(current._project_follows, follows);
    assert.deepEqual(current._project_delegations, delegations);
    const finalCall = roleCalls.at(-1);
    assert.equal(finalCall.args[6].projectLead, true);
    assert.equal(finalCall.args[6].assistant, false);
    assert.equal(finalCall.args[6].verification, undefined);
    assert.equal(startBody.role_layers, finalCall.result.text);
    // A normal native launch starts a role turn before its queued restart context.
    await hub.withCoordinatedThread(thread.id, async () => {
      const doc = await hub.thread(thread.id);
      await sessions.event(hub, { type: 'turn-ended', thread_id: thread.id, session: lead.name,
        session_instance: 'new-instance', pane_generation: 7, receipt_turn_id: 'role-turn',
        submission: { id: 'role-new-instance' } }, new Date().toISOString(), { thread: doc });
    });
    const contextDeadline = Date.now() + 3000;
    while (!sends.some(s => !s.body.text.startsWith('[wc:follow-update')) && Date.now() < contextDeadline)
      await new Promise(resolve => setTimeout(resolve, 10));
    const context = sends.find(s => !s.body.text.startsWith('[wc:follow-update'));
    assert.ok(context, 'restart context submitted');
    await hub.withCoordinatedThread(thread.id, async () => {
      const doc = await hub.thread(thread.id);
      await sessions.event(hub, { type: 'turn-ended', thread_id: thread.id, session: lead.name,
        session_instance: 'new-instance', pane_generation: 7, receipt_turn_id: context.body.id || context.body.submit_id,
        submission: { id: context.body.id || context.body.submit_id } }, new Date().toISOString(), { thread: doc, deliver: false });
    });
    clock.now = Date.parse('2026-12-16T10:00:00Z');
    await schedule.tick(hub);
    current = await awaitRun(hub, thread.id, d => Object.values(d._project_schedule_runs || {}).some(run => run.state === 'running' || run.state === 'settled'));
    const update = sends.find(s => s.body.text.startsWith('[wc:follow-update'));
    assert.ok(update, 'scheduled update submitted');
    assert.ok(update.route.includes(encodeURIComponent(lead.name)));
    assert.match(update.body.text, /Report/);
    assert.equal(Object.values(current._project_schedule_runs)[0].session, lead.name);
  } finally { releaseStop(); releaseStart(); await restarting.catch(() => {}); }
});

test('assistant restart dispatch rebuilds assistant role layers', { timeout: 10000 }, async t => {
  const { hub } = await setupHub(t);
  const restart = require('../app/live-restart.js');
  const settings = require('../app/settings.js');
  hub.codeVersion = 'assistant-role-test';
  await settings.update(hub, value => { value.assistant = 'on'; value.lead_order = ['claude']; });
  const thread = emptyThread({ machine: 'hub', project: null });
  thread.assistant = true;
  const source = { name: `wc-${thread.id}-lead`, role: 'lead', cli: 'claude', provider: 'claude', account: 'default-claude',
    token: 'source', live: true, status: 'ready', ready: true, launch_confirmed: true, turn_ended: true, queue: [] };
  thread.sessions = [source];
  thread.queues = { [source.name]: [] };
  await hub.save(thread);
  let running = { ...source, thread_id: thread.id, managed: true, running: true };
  let startBody;
  hub.call = async (_machine, route, method, body) => {
    if (route === '/v1/status') return { version: hub.codeVersion, live_restart: 1, claude: { installed: true, logged_in: true },
      accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }], sessions: running ? [running] : [] };
    if (route === '/v1/sessions' && method === 'GET') return running ? [running] : [];
    if (route.endsWith('/restart') && body.action === 'stop') { running = null; return { state: 'stopped' }; }
    if (route.endsWith('/restart') && body.action === 'inspect') return { state: 'running', session: running };
    if (route === '/v1/preflight') return { ok: true };
    if (route.endsWith('/submit')) return { ok: true };
    return {};
  };
  hub.prepareCall = async (_machine, route, method, body) => {
    if (route !== '/v1/sessions' || method !== 'POST') return () => hub.call(_machine, route, method, body);
    startBody = structuredClone(body);
    return async () => {
      running = { name: body.name, role: body.role, thread_id: body.thread_id, restart_attempt: body.restart_attempt,
        cli: body.cli, account: body.account.id, model: body.model ?? null, status: 'ready' };
      return running;
    };
  };
  const roleCalls = [];
  const originalLayers = settings.roleLayers;
  t.mock.method(settings, 'roleLayers', (...args) => { const result = originalLayers(...args); roleCalls.push({ args, result }); return result; });
  const outcome = await restart.startOrReplay(hub, thread.id, { expected_lead: source.name, attempt_id: 'assistant-layers' });
  assert.equal(outcome.state, 'succeeded', JSON.stringify(outcome));
  const finalCall = roleCalls.at(-1);
  assert.equal(finalCall.args[6].assistant, true);
  assert.equal(finalCall.args[6].projectLead, undefined);
  assert.equal(finalCall.args[6].verification, undefined);
  assert.equal(startBody.role_layers, finalCall.result.text);
});
