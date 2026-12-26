'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const execFileAsync = promisify(execFile);
const { createHarness, waitFor, rolloutPath, appendRollout, taskStartedRow, userMessageRow, taskCompleteRow, turnAbortedRow, rateLimitRow, IDLE_PANE } = require('./helpers/hub-machine');

async function startProjectLead(h) {
  assert.equal((await h.api('/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } })).status, 200);
  assert.equal((await h.api('/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } })).status, 200);
  const ordinary = await h.api('/threads', { method: 'POST', body: { project: h.worktree, cli: 'codex' } });
  assert.equal(ordinary.status, 201, JSON.stringify(ordinary.body));
  const created = await h.api('/project-leads', { method: 'POST', body: { machine: 'hub', path: h.worktree } });
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const threadId = created.body.thread;
  const sent = await h.api(`/threads/${threadId}/messages`, { method: 'POST', body: { text: 'Hello project lead' } });
  assert.equal(sent.status, 202, JSON.stringify(sent.body));
  const lead = await waitFor(async () => (await h.api(`/threads/${threadId}/chat`)).body.thread.sessions[0], { label: 'project lead starts' });
  const leadName = lead.name;
  const mSession = h.machine.sessions[leadName];
  assert.ok(mSession);
  mSession.account_dir = h.accountDir;
  const codexThreadId = `codex-${crypto.randomUUID().slice(0, 8)}`;
  const rollout = rolloutPath(h.accountDir, codexThreadId);
  appendRollout(rollout, [
    { timestamp: new Date().toISOString(), type: 'session_meta', payload: { id: codexThreadId } },
    taskStartedRow('turn-role-0'), userMessageRow('turn-role-0', '[wc:role] Role: project-lead'), taskCompleteRow('turn-role-0'),
  ]);
  h.panes.set(leadName, IDLE_PANE);
  await h.machine.pollReadiness();
  await waitFor(async () => (await h.api(`/threads/${threadId}/chat`)).body.thread.sessions[0]?.ready, { label: 'project lead ready' });
  await h.machine.hook(leadName, { type: 'turn-ended', 'thread-id': codexThreadId, 'input-messages': ['[wc:role] Role: project-lead'], 'last-assistant-message': 'Ready.' });
  await waitFor(async () => h.machine.sessions[leadName]?.codex_thread_id === codexThreadId && (await h.api(`/threads/${threadId}/chat`)).body.thread.sessions[0]?.turn_ended, { label: 'project lead bound' });
  const first = await waitFor(() => typed(h, 'Hello project lead'), { label: 'first message typed' });
  appendRollout(rollout, [taskStartedRow('turn-first'), userMessageRow('turn-first', first)]);
  await waitFor(async () => (await h.api(`/threads/${threadId}/chat`)).body.thread.sent?.some(x => x.text === 'Hello project lead'), { label: 'first receipt accepted' });
  appendRollout(rollout, [taskCompleteRow('turn-first')]);
  await h.machine.hook(leadName, { type: 'turn-ended', 'thread-id': codexThreadId, 'input-messages': [first], 'last-assistant-message': 'Hello.' });
  await waitFor(async () => (await h.api(`/threads/${threadId}/chat`)).body.thread.sessions[0]?.turn_ended, { label: 'first turn ended' });
  return { threadId, leadName, codexThreadId, rollout, ordinary: ordinary.body.id };
}

test('smoke: project lead starts, is ready and binds with schedule protocol', { timeout: 120000 }, async () => {
  const h = await createHarness({ legacyManagedCodex: false });
  try {
    const lead = await startProjectLead(h);
    assert.equal(h.machine.sessions[lead.leadName].source_transcript, lead.rollout);
    assert.equal(h.machine.sessions[lead.leadName].follow_update_protocol, 2);
  } finally { await h.close(); }
});

async function createSchedule(h, lead, extra = {}) {
  const file = path.join(h.root, 'schedule.json');
  await fs.writeFile(file, JSON.stringify({ title: 'Daily check', instruction: 'Check the project', days: [0, 1, 2, 3, 4, 5, 6], time: '23:59', zone: 'UTC', ...extra }));
  const result = await execFileAsync(process.execPath, [path.join(__dirname, '../app/wc.js'), 'project-lead', 'schedule-create', file], {
    env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: h.machine.sessions[lead.leadName].token, WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${h.machine.config.port}` }, timeout: 10000,
  });
  const receipt = JSON.parse(result.stdout);
  assert.equal(receipt.ok, true, result.stdout);
  return receipt.schedule;
}

async function makeDue(h, lead, schedule) {
  await h.runWithStoppedHub(async hub => {
    await hub.withCoordinatedThread(lead.threadId, async () => {
      const dest = await hub.thread(lead.threadId);
      dest._project_schedules[schedule.schedule_id].next_at = new Date(hub.now() - 60000).toISOString();
      require('../app/project-follow').authorizeFollowWrite(dest);
      await hub.save(dest);
    });
  });
  assert.equal((await h.api(`/threads/${lead.threadId}/project-lead-schedules`)).status, 200);
}

// What was typed, once Enter follows it. A transcript never records an input before Enter.
function typed(h, needle) {
  const at = h.tmuxCalls.findIndex(c => c.args[0] === 'load-buffer' && c.input?.includes(needle));
  return at >= 0 && h.tmuxCalls.slice(at).some(c => c.args[0] === 'send-keys' && ['Enter', 'C-m'].includes(c.args.at(-1))) && h.tmuxCalls[at].input;
}

function pastes(h, needle) {
  return h.tmuxCalls.filter(c => c.args[0] === 'load-buffer' && typeof c.input === 'string' && c.input.includes(needle));
}

test('1. CLI schedule runs once, hides its work until the reply, and advances', { timeout: 120000 }, async () => {
  const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
  try {
    const lead = await startProjectLead(h);
    const schedule = await createSchedule(h, lead);
    await makeDue(h, lead, schedule);
    const sent = await beginRun(h, lead);
    assert.equal(pastes(h, 'Check the project').length, 1);
    appendRollout(lead.rollout, [{ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Work in progress.' }] } }]);
    const during = await h.api(`/threads/${lead.threadId}/chat`);
    assert.equal(JSON.stringify(during.body).includes('Check the project'), false);
    assert.equal(JSON.stringify(during.body).includes('Work in progress.'), false);
    await endRun(h, lead, sent, 'Schedule reply: all clear.');
    await waitFor(async () => JSON.stringify((await h.api(`/threads/${lead.threadId}/chat`)).body).includes('Schedule reply: all clear.'), { timeoutMs: 20000, label: 'scheduled reply visible' });
    const listed = await h.api(`/threads/${lead.threadId}/project-lead-schedules`);
    assert.equal(listed.status, 200);
    assert.ok(Date.parse(listed.body.schedules[0].next_at) > Date.now());
    assert.equal(pastes(h, 'Check the project').length, 1);
  } finally { await h.close(); }
});

async function beginRun(h, lead) {
  const sent = await waitFor(() => typed(h, 'Check the project'), { timeoutMs: 20000, label: 'scheduled input typed' });
  appendRollout(lead.rollout, [taskStartedRow('turn-schedule'), userMessageRow('turn-schedule', sent), { type: 'turn_context', payload: {} }, { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: sent }] } }]);
  const receipt = await waitFor(() => Object.values(h.machine.sessions[lead.leadName].lead_input.receipts).find(r => r.kind === 'follow_update'), { label: 'schedule receipt recorded' });
  await waitFor(async () => {
    const res = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/lead-input/${lead.leadName}/receipts/${receipt.id}`, { headers: { 'x-wheelchair-machine-secret': h.secret } });
    return (await res.json()).disposition === 'accepted';
  }, { timeoutMs: 20000, label: 'schedule receipt accepted' });
  await waitFor(async () => (await h.api(`/threads/${lead.threadId}/chat`)).body.thread.delivery_status?.follow_update?.state === 'active', { timeoutMs: 20000, label: 'hub accepted schedule' });
  return sent;
}

async function endRun(h, lead, sent, reply) {
  appendRollout(lead.rollout, [{ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: reply }] } }, taskCompleteRow('turn-schedule')]);
  await h.machine.hook(lead.leadName, { type: 'turn-ended', 'thread-id': lead.codexThreadId, 'input-messages': [sent], 'last-assistant-message': reply });
}

test('2. hub restart during a run does not resend and shows one line and reply', { timeout: 120000 }, async () => {
  const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
  try {
    const lead = await startProjectLead(h);
    const schedule = await createSchedule(h, lead);
    await makeDue(h, lead, schedule);
    const sent = await beginRun(h, lead);
    await h.restart({ restartHub: true, restartMachine: false });
    assert.equal((await h.api(`/threads/${lead.threadId}/chat`)).status, 200);
    await endRun(h, lead, sent, 'Reply after restart.');
    const chat = await waitFor(async () => { const r = await h.api(`/threads/${lead.threadId}/chat`); return JSON.stringify(r.body).includes('Reply after restart.') && r.body; }, { timeoutMs: 20000, label: 'reply after restart' });
    assert.equal(chat.items.filter(i => i.kind === 'scheduled_run').length, 1);
    assert.equal(pastes(h, 'Check the project').length, 1);
  } finally { await h.close(); }
});

async function relay(h, lead, body) {
  const res = await fetch(`http://127.0.0.1:${h.machine.config.port}/v1/agent/project-lead`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-session-token': h.machine.sessions[lead.leadName].token }, body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

test('3. Stop blocks the next relayed message and leaves the target unchanged', { timeout: 120000 }, async () => {
  const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
  try {
    const lead = await startProjectLead(h);
    const schedule = await createSchedule(h, lead, { threads: [{ thread_id: lead.ordinary, target_finish: 'pr_built' }] });
    await makeDue(h, lead, schedule);
    await beginRun(h, lead);
    const delegated = await relay(h, lead, { action: 'delegate', thread: lead.ordinary });
    assert.equal(delegated.status, 200, JSON.stringify(delegated.body));
    const message = await relay(h, lead, { action: 'message', thread: lead.ordinary, text: 'First handoff message' });
    assert.equal(message.status, 200, JSON.stringify(message.body));
    const stopped = await h.api(`/threads/${lead.threadId}/project-lead-delegation/stop`, { method: 'POST', body: { thread: lead.ordinary } });
    assert.equal(stopped.status, 200, JSON.stringify(stopped.body));
    const target = path.join(h.hubStateDir, 'threads', `${lead.ordinary}.json`);
    // The queue watchdog notes on its own clock which message it is timing; that is not the relay's doing.
    const read = async () => {
      const saved = JSON.parse(await fs.readFile(target, 'utf8'));
      for (const session of saved.sessions) delete session._watchdog_stalled;
      delete saved.updated_at;
      return saved;
    };
    const before = await read();
    const refused = await relay(h, lead, { action: 'message', thread: lead.ordinary, text: 'Must not arrive' });
    assert.equal(refused.status, 409, JSON.stringify(refused.body));
    assert.match(refused.body.error, /Collin stopped this handoff/);
    assert.deepEqual(await read(), before);
  } finally { await h.close(); }
});

test('4. schedule-quiet leaves only the nothing-new line', { timeout: 120000 }, async () => {
  const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
  try {
    const lead = await startProjectLead(h);
    const schedule = await createSchedule(h, lead);
    await makeDue(h, lead, schedule);
    const sent = await beginRun(h, lead);
    const quiet = await relay(h, lead, { action: 'schedule-quiet' });
    assert.equal(quiet.status, 200, JSON.stringify(quiet.body));
    await endRun(h, lead, sent, 'Private quiet reply.');
    const chat = await waitFor(async () => { const r = await h.api(`/threads/${lead.threadId}/chat`); return JSON.stringify(r.body).includes('nothing new') && r.body; }, { timeoutMs: 20000, label: 'quiet line' });
    assert.equal(chat.items.filter(i => i.kind === 'scheduled_run').length, 1);
    assert.equal(JSON.stringify(chat).includes('Private quiet reply.'), false);
    assert.equal(JSON.stringify(chat).includes('Check the project'), false);
  } finally { await h.close(); }
});


test('5. usage limit interrupts the run and Continue has no run authority', { timeout: 120000 }, async () => {
  const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
  try {
    const lead = await startProjectLead(h);
    const schedule = await createSchedule(h, lead, { threads: [{ thread_id: lead.ordinary, target_finish: 'pr_built' }] });
    await makeDue(h, lead, schedule);
    const sent = await beginRun(h, lead);
    const reset = Math.ceil(Date.now() / 1000) + 1;
    appendRollout(lead.rollout, [rateLimitRow({ resetsAt: reset }), turnAbortedRow('turn-schedule')]);
    await h.machine.hook(lead.leadName, { type: 'limit-hit', 'thread-id': lead.codexThreadId, 'input-messages': [sent], resets_at: reset });
    const interrupted = await waitFor(async () => JSON.stringify((await h.api(`/threads/${lead.threadId}/chat`)).body).includes('stopped before it finished'), { timeoutMs: 5000, label: 'interruption notice' }).catch(() => false);
    // The hub and machine read real time, so let the limit run out before releasing it.
    await waitFor(() => Date.now() > reset * 1000 + 50, { timeoutMs: 6000, label: 'limit reset' });
    await h.runWithStoppedHub(async hub => require('../app/sessions').releaseLimits(hub));
    await h.api(`/threads/${lead.threadId}/chat`);
    const continued = await waitFor(() => typed(h, 'Continue.'), { timeoutMs: 20000, label: 'Continue typed' });
    appendRollout(lead.rollout, [taskStartedRow('turn-continue'), userMessageRow('turn-continue', continued), { type: 'turn_context', payload: {} }, { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: continued }] } }]);
    const refused = [];
    for (const body of [
      { action: 'message', thread: lead.ordinary, text: 'No action' },
      { action: 'delegate', thread: lead.ordinary },
      { action: 'open-stub', thread: lead.ordinary },
      { action: 'schedule-quiet' },
      { action: 'schedule-create', schedule: { title: 'No', instruction: 'No', time: '23:59' } },
    ]) {
      const result = await relay(h, lead, body);
      refused.push([body.action, result.status, result.body.error]);

    }
    console.log('CONTINUE_REFUSALS', JSON.stringify(refused));
    appendRollout(lead.rollout, [{ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Continued report.' }] } }, taskCompleteRow('turn-continue')]);
    await h.machine.hook(lead.leadName, { type: 'turn-ended', 'thread-id': lead.codexThreadId, 'input-messages': [continued], 'last-assistant-message': 'Continued report.' });
    await waitFor(async () => JSON.stringify((await h.api(`/threads/${lead.threadId}/chat`)).body).includes('Continued report.'), { timeoutMs: 20000, label: 'continued report visible' });
    assert.ok(interrupted, 'stopped before it finished must appear');
    for (const [action, status, error] of refused) assert.deepEqual([status, error], [403, 'follow update turns are read-only'], action);
  } finally { await h.close(); }
});


test('6. machine returns after due time and a dropped submit reply settles from its receipt', { timeout: 120000 }, async () => {
  const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
  try {
    const lead = await startProjectLead(h);
    const schedule = await createSchedule(h, lead);
    await h.stopMachine();
    const callsBefore = h.proxy.calls.length;
    await makeDue(h, lead, schedule);
    await waitFor(() => h.proxy.calls.slice(callsBefore).some(c => c.path === '/v1/status'), { timeoutMs: 20000, label: 'due pass reached stopped machine' });
    assert.equal(pastes(h, 'Check the project').length, 0);
    let dropped = false;
    await h.installProxy(async ({ req, res, body, forward }) => {
      if (!dropped && req.url.endsWith('/submit') && body?.text?.includes('Check the project')) {
        const upstream = await forward();
        assert.equal(upstream.status, 200);
        dropped = true;
        res.destroy();
        return true;
      }
      return false;
    });
    await h.startMachine();
    await h.restart({ restartHub: true, restartMachine: false });
    await h.api(`/threads/${lead.threadId}/project-lead-schedules`);
    const sent = await beginRun(h, lead);
    assert.ok(dropped);
    await endRun(h, lead, sent, 'Recovered receipt reply.');
    const chat = await waitFor(async () => { const r = await h.api(`/threads/${lead.threadId}/chat`); return JSON.stringify(r.body).includes('Recovered receipt reply.') && r.body; }, { timeoutMs: 20000, label: 'receipt settled' });
    assert.equal(chat.items.filter(i => i.kind === 'scheduled_run').length, 1);
    assert.equal(pastes(h, 'Check the project').length, 1);
  } finally { await h.close(); }
});

test('7. a saved idea is placed on the Board after a run ends', { timeout: 120000 }, async () => {
  const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
  try {
    const lead = await startProjectLead(h);
    const groupResult = await relay(h, lead, { action: 'board-group', op: 'create', name: 'Ideas' });
    assert.equal(groupResult.status, 200, JSON.stringify(groupResult.body));
    const group = groupResult.body.group.id;
    const schedule = await createSchedule(h, lead);
    await makeDue(h, lead, schedule);
    const sent = await beginRun(h, lead);
    await endRun(h, lead, sent, 'Run finished.');
    await waitFor(async () => JSON.stringify((await h.api(`/threads/${lead.threadId}/chat`)).body).includes('Run finished.'), { timeoutMs: 20000, label: 'run settled' });
    const saved = await h.api('/threads', { method: 'POST', body: { project: h.worktree, stub: true, message: 'Saved idea', title: 'Idea' } });
    assert.equal(saved.status, 201, JSON.stringify(saved.body));
    const id = saved.body.id;
    const before = await relay(h, lead, { action: 'board' });
    const unplaced = before.body.items.find(item => item.id === id);
    assert.ok(unplaced);
    assert.equal(unplaced.group, null);
    const placing = await waitFor(() => typed(h, `Saved idea ${id} was saved without a group`), { timeoutMs: 20000, label: 'placing input typed' });
    appendRollout(lead.rollout, [taskStartedRow('turn-placing'), userMessageRow('turn-placing', placing)]);
    const placed = await waitFor(async () => {
      const r = await relay(h, lead, { action: 'board-move', moves: [{ thread: id, group, if_auto: true }] });
      return r.status === 200 && r;
    }, { timeoutMs: 20000, label: 'placing move accepted' });
    assert.equal(placed.body.updated[0].group, group);
    const after = await relay(h, lead, { action: 'board' });
    assert.equal(after.body.items.find(item => item.id === id).group, group);
  } finally { await h.close(); }
});

test('C1 live restart settles a scheduled run once without sending it to the replacement', { timeout: 120000 }, async () => {
  const h = await createHarness({ legacyManagedCodex: false, serverEnv: { WHEELCHAIR_QUEUE_RETRY_MS: '100' } });
  try {
    // The harness replaces machine.status() with a fixture that omits this real
    // service capability. Leave restart and session traffic on the real service.
    await h.installProxy(async ({ req, res, forward }) => {
      if (req.url !== '/v1/status' || req.method !== 'GET') return false;
      const upstream = await forward();
      const status = JSON.parse(upstream.body.toString('utf8'));
      status.live_restart = 1;
      const headers = { ...upstream.headers };
      delete headers['content-length'];
      res.writeHead(upstream.status, headers);
      res.end(JSON.stringify(status));
      return true;
    });
    const lead = await startProjectLead(h);
    const schedule = await createSchedule(h, lead);
    await makeDue(h, lead, schedule);
    await beginRun(h, lead);
    assert.equal(pastes(h, 'Check the project').length, 1);
    const outcome = await h.runWithStoppedHub(async hub => {
      const before = await hub.thread(lead.threadId);
      const run = Object.values(before._project_schedule_runs).find(item => item.schedule_id === schedule.schedule_id);
      assert.equal(run.state, 'running');
      const result = await require('../app/live-restart.js').startOrReplay(hub, lead.threadId, { expected_lead: lead.leadName, attempt_id: 'c1-schedule-restart' });
      const after = await hub.thread(lead.threadId);
      assert.equal(result.state, 'succeeded', JSON.stringify(result));
      assert.notEqual(after.active_lead, lead.leadName);
      assert.equal(after.sessions.find(s => s.name === lead.leadName).live, false);
      assert.equal(after._project_schedule_runs[run.run_id].outcome, 'interrupted');
      assert.equal(Object.values(after._project_schedule_runs).filter(item => item.run_id === run.run_id && item.state === 'settled').length, 1);
      require('../app/project-follow-delivery.js').schedule(hub, lead.threadId);
      await require('../app/project-follow-delivery.js').whenIdle(hub);
      return result;
    });
    assert.equal(outcome.state, 'succeeded');
    const chat = await waitFor(async () => {
      const result = await h.api(`/threads/${lead.threadId}/chat`);
      return result.body.items?.some(item => item.kind === 'scheduled_run' && item.detail === 'stopped before it finished') && result.body;
    }, { timeoutMs: 20000, label: 'stopped schedule result' });
    assert.equal(chat.items.filter(item => item.kind === 'scheduled_run' && item.detail === 'stopped before it finished').length, 1);
    assert.equal(pastes(h, 'Check the project').length, 1);
    assert.ok(h.proxy.calls.some(call => call.path.includes(`/sessions/${lead.leadName}/restart`) && call.body?.action === 'stop'));
  } finally { await h.close(); }
});
