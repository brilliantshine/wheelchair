'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { makeTemp } = require('../../test-support/run-dir.js');
const { withoutAppTrailer } = require('./helpers/app-machine.js');
const { Hub, handle } = require('../app/hub.js');
const liveRestart = require('../app/live-restart.js');
const follow = require('../app/follow-through.js');
const { appendTrailer } = require('../app/follow-through-publication.js');
const settingsStore = require('../app/settings.js');
const handoff = require('../app/handoff.js');
const { removeProject } = require('../app/routes.js');
const connectors = require('../../connectors');

function withTimeout(promise, ms = 5000, label = 'gate') {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label} after ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function until(fn, { timeoutMs = 5000, intervalMs = 15, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

async function makeFixture({ codeVersion = 'commit-1', liveRestartCap = 1, accounts } = {}) {
  const dir = await makeTemp('live-restart-');
  const stateDir = path.join(dir, 'state');
  const hub = new Hub({ stateDir, root: path.resolve(__dirname, '../..'), codeVersion });
  await hub.state.init();
  await fs.writeFile(path.join(stateDir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: 7374, secret: 'sec' },
  }));
  const machine = {
    status: {
      version: codeVersion,
      live_restart: liveRestartCap,
      claude: { installed: true, logged_in: true },
      codex: { installed: true, logged_in: true },
      accounts: accounts || [
        { id: 'default-claude', cli: 'claude', logged_in: true },
        { id: 'default-gpt', cli: 'codex', logged_in: true },
      ],
    },
    sessions: new Map(),
    calls: [],
    unadmittedHandler: null,
    catalogHandler: null,
    stopHandler: null,
    startHandler: null,
    inspectHandler: null,
    retireHandler: null,
    submitHandler: null,
    archiveHandler: null,
    handoffHandler: null,
    sessionsHandler: null,
  };
  hub.client.call = async (machineName, route, method, body) => {
    machine.calls.push({ machine: machineName, route, method, body: body ? structuredClone(body) : undefined });
    if (route === '/v1/status' && method === 'GET') {
      const s = structuredClone(machine.status);
      if (!s.sessions) {
        s.sessions = [...machine.sessions.values()].map((entry) => ({ ...structuredClone(entry), managed: true, running: entry.status !== 'stopped' }));
      }
      return s;
    }
    if (route === '/v1/sessions/retire-if-unadmitted' && machine.unadmittedHandler) return machine.unadmittedHandler(body);
    if (route === '/v1/model-catalog' && method === 'POST' && machine.catalogHandler) return machine.catalogHandler(body);
    if (route === '/v1/sessions' && method === 'GET') {
      if (machine.sessionsHandler) return machine.sessionsHandler();
      return [...machine.sessions.values()].map((entry) => ({ ...structuredClone(entry), managed: true, running: entry.status !== 'stopped' }));
    }
    if (route === '/v1/sessions' && method === 'POST') {
      const created = machine.startHandler
        ? await machine.startHandler(body)
        : {
          name: body.name,
          role: body.role,
          thread_id: body.thread_id,
          restart_attempt: body.restart_attempt,
          cli: body.cli,
          account: body.account?.id || 'default-claude',
          model: body.model ?? null,
          status: 'ready',
          worktree: body.worktree || '/tmp/wt',
        };
      if (created && created.name) {
        machine.sessions.set(created.name, structuredClone({
          role: body.role,
          thread_id: body.thread_id,
          restart_attempt: body.restart_attempt,
          cli: body.cli,
          account: body.account?.id || 'default-claude',
          model: body.model ?? null,
          ...created,
        }));
      }
      return created;
    }
    if (route.endsWith('/restart') && method === 'POST') {
      const name = decodeURIComponent(route.split('/')[3]);
      if (body.action === 'stop') {
        if (machine.stopHandler) return machine.stopHandler(name, body);
        machine.sessions.delete(name);
        return { state: 'stopped' };
      }
      if (body.action === 'inspect') {
        if (machine.inspectHandler) return machine.inspectHandler(name, body);
        const entry = machine.sessions.get(name);
        if (!entry) return { state: 'absent' };
        if (entry.status === 'stopped') return { state: 'stopped', session: structuredClone(entry) };
        if (entry.status === 'starting') return { state: 'running', session: structuredClone(entry) };
        return { state: 'running', session: structuredClone(entry) };
      }
      if (body.action === 'retire') {
        if (machine.retireHandler) return machine.retireHandler(name, body);
        machine.sessions.delete(name);
        return { state: 'retired' };
      }
    }
    if (route.startsWith('/v1/lead-input/')) {
      if (machine.leadInputHandler) return machine.leadInputHandler(route, method, body);
      const err = new Error('lead input unsupported');
      err.status = 501;
      throw err;
    }
    const submitStatusMatch = method === 'GET' && route.match(/^\/v1\/sessions\/([^/]+)\/submit\/([^/]+)$/);
    if (submitStatusMatch && machine.submitLookupHandler) {
      return machine.submitLookupHandler(decodeURIComponent(submitStatusMatch[1]), decodeURIComponent(submitStatusMatch[2]), route);
    }
    if (route.endsWith('/submit') && method === 'POST') {
      return machine.submitHandler ? machine.submitHandler(route, body) : { ok: true };
    }
    if (route === '/v1/archive' && method === 'POST') {
      return machine.archiveHandler ? machine.archiveHandler(body) : { kept: [] };
    }
    if (route === '/v1/handoff' && method === 'POST') {
      return machine.handoffHandler ? machine.handoffHandler(body) : { result: 'ok', head: 'a'.repeat(40), repository: 'o/r', branch: `wc/${body.thread_id}` };
    }
    if (route === '/v1/preflight' && method === 'POST') return { ok: true };
    return {};
  };
  hub.client.prepareCall = async (machineName, route, method, body) => async () => {
    const result = await hub.client.call(machineName, route, method, body);
    await hub.markMachineSeen(machineName);
    return result;
  };
  return { dir, stateDir, hub, machine };
}

async function seedLiveThread(hub, overrides = {}) {
  const now = new Date().toISOString();
  const thread = {
    id: overrides.id || 't1',
    title: 'Test Thread',
    machine: 'hub',
    project: '/tmp/proj',
    worktree: '/tmp/wt/t1',
    branch: 'wc/t1',
    default_branch: 'main',
    provider: 'claude',
    cli: 'claude',
    created_at: now,
    user_at: now,
    cards: [],
    pinned: {},
    sent: [],
    queues: {},
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        token: 'secret-lead-token',
        cli: 'claude',
        provider: 'claude',
        account: 'default-claude',
        status: 'ready',
        live: true,
        ready: true,
        launch_confirmed: true,
        turn_ended: true,
        created_at: now,
        queue: [],
      },
    ],
    ...overrides,
  };
  await hub.save(thread);
  return thread;
}

async function api(hub, method, urlPath, body) {
  let status, json;
  const url = new URL(`http://localhost/wheelchair/api${urlPath}`);
  const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const request = Object.assign(Readable.from(payload), { method, url: url.pathname + url.search, headers: {} });
  const response = {
    setHeader() {},
    writeHead(code) { status = code; },
    end(data) { json = data ? JSON.parse(data) : null; },
  };
  try {
    await handle(hub, request, response, url);
  } catch (error) {
    status = error.status || 500;
    json = { error: error.message };
  }
  return { status, body: json };
}

test('live replacement reconciles the outgoing answer before building context during quiet grace', async () => {
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub);
  const old = thread.sessions[0];
  const input = appendTrailer(thread, 'Why?', { show: 'chat', ref: 's-r1', body: 'id: r1\nproof: wcft-r1' });
  thread.follow_through = [{ id: 'r1', kind: 'chat', lead: old.name, state: 'confirmed', text: 'Why?', proof: 'wcft-r1', receipts: ['wcft-r1'], budget: 1, waits: [], ended_at: new Date().toISOString(), claim: { reply: 'Because of the index.' } }];
  old.follow_check_at = new Date(Date.now() + 60000).toISOString();
  old.queue = [{ id: 'correction', text: 'Actually, check the other index', source: 'user', at: new Date().toISOString() }];
  await hub.save(thread);
  const transcript = [
    { type: 'user', origin: { kind: 'human' }, timestamp: new Date().toISOString(), message: { role: 'user', content: input } },
    { type: 'assistant', timestamp: new Date().toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: 'Because of the index.' }] } },
  ].map((line) => JSON.stringify(line)).join('\n') + '\n';
  hub.client.passThrough = async () => ({ status: 200, body: { data: transcript } });
  const response = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: old.name, attempt_id: 'answer-before-grace' });
  assert.equal(response.body.state, 'succeeded');
  const saved = await hub.thread(thread.id);
  const replacement = saved.sessions.find((item) => item.name === response.body.replacement);
  const context = machine.calls.find((call) => call.route.endsWith('/submit') && call.body.restart_context);
  const state = JSON.parse(context.body.text.slice(context.body.text.indexOf('\n') + 1));
  assert.deepEqual(state.follow_through.history.map((item) => [item.id, item.outcome]), [['r1', 'answered']]);
  assert.deepEqual(state.follow_through.unfinished, []);
  assert.equal(replacement.queue[0].id, 'correction');
  assert.equal(replacement.queue.some((entry) => entry.source === follow.SOURCE), false);
  assert.equal(machine.calls.filter((call) => call.route.endsWith('/restart') && call.body.action === 'stop').length, 1);
});

test('a restarted lead keeps what its launch said about starting rounds', async () => {
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub);
  machine.startHandler = body => ({ name: body.name, role: body.role, thread_id: body.thread_id, restart_attempt: body.restart_attempt, cli: body.cli,
    account: body.account?.id || 'default-claude', model: body.model ?? null, status: 'ready', worktree: body.worktree || '/tmp/wt',
    transport: 'native', native_runtime: { version: 1 }, session_instance: 'new', pane_generation: 1, round_capable: true });
  const response = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: thread.sessions[0].name, attempt_id: 'restart-round-capable' });
  assert.equal(response.body.state, 'succeeded');
  assert.equal((await hub.thread(thread.id)).sessions.find(session => session.live).round_capable, true);
});

test('restarting a recorded successor keeps the inherited queue on its still-running original', async () => {
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub);
  const original = thread.sessions[0];
  const successor = {
    ...original, name: 'wc-t1-lead-2', created_at: '2099-01-01T00:00:00Z',
    queue: [{ id: 'later', source: 'user', text: 'Later', at: '2026-01-02T00:00:00Z' }],
  };
  Object.assign(original, {
    live: false, status: 'stopped', ended_at: '2026-01-01T00:00:00Z',
    permission_open: true, needs_open: true, needs_card: 'inherited',
    queue: [{ id: 'original', source: 'user', text: 'Original', at: '2026-01-01T00:00:00Z' }],
  });
  thread.sessions.push(successor);
  thread.queues[original.name] = original.queue;
  thread.queues[successor.name] = successor.queue;
  thread.cards.push({ id: 'inherited', kind: 'needs', reason: 'permission_prompt', system: true, session: original.name, answered: false });
  await hub.save(thread);
  for (const session of [original, successor]) {
    machine.sessions.set(session.name, { name: session.name, role: 'lead', thread_id: thread.id, status: 'ready' });
  }

  const response = await api(hub, 'POST', '/threads/t1/restart', {
    expected_lead: successor.name, attempt_id: 'restart-recorded-successor',
  });
  assert.equal(response.body.state, 'succeeded');
  assert.ok(machine.sessions.has(original.name));
  const saved = await hub.thread(thread.id);
  assert.deepEqual(saved.sessions[0].queue.map((entry) => entry.id), ['original']);
  assert.equal(saved.cards.find((card) => card.id === 'inherited').answered, false);
  const replacement = saved.sessions.find((session) => session.live);
  assert.equal(replacement.queue.some((entry) => entry.id === 'original'), false);
  assert.equal(replacement.queue.some((entry) => entry.id === 'later'), true);
  assert.equal(machine.calls.some((call) => call.method === 'POST' && call.route.endsWith('/submit')), false);

  machine.sessions.get(original.name).status = 'stopped';
  await hub.retryQueues();
  const settled = await hub.thread(thread.id);
  assert.deepEqual(settled.sessions[0].queue, []);
  assert.equal(settled.cards.find((card) => card.id === 'inherited').answered, true);
  assert.deepEqual(settled.sessions.find((session) => session.name === replacement.name).queue
    .filter((entry) => entry.source === 'user').map((entry) => entry.id), ['original', 'later']);
});

test('a confirmed live restart settles protected recovery for the stopped lead', async () => {
  const { hub } = await makeFixture();
  const thread = await seedLiveThread(hub, { cli: 'codex', provider: 'gpt' });
  const oldLead = thread.sessions[0];
  Object.assign(oldLead, {
    cli: 'codex',
    provider: 'gpt',
    account: 'default-gpt',
    switching: { id: 'switch-1' },
    recovery: { needs_card: 'recovery-card' },
    active_submit_id: 'submit-1',
    managed_turn_generation: 'turn-1',
    managed_turn_guard: { generation: 'turn-1' },
  });
  thread.cards.push({
    id: 'recovery-card',
    kind: 'needs',
    title: 'Lead model recovery needed',
    system: true,
    session: oldLead.name,
    answered: false,
  });
  await hub.save(thread);

  const reply = await api(hub, 'POST', '/threads/t1/restart', {
    expected_lead: oldLead.name,
    attempt_id: 'restart-during-protected-recovery',
  });
  assert.equal(reply.body.state, 'succeeded');
  const updated = await hub.thread(thread.id);
  const stopped = updated.sessions.find((session) => session.name === oldLead.name);
  assert.equal(stopped.live, false);
  for (const key of ['switching', 'recovery', 'active_submit_id', 'managed_turn_generation', 'managed_turn_guard']) {
    assert.equal(Object.hasOwn(stopped, key), false, key);
  }
  assert.equal(updated.cards.find((card) => card.id === 'recovery-card').answered, true);
});

test('target, attempt_id validation, stale replay, and compatibility before disturbing outgoing lead', async () => {
  const { hub, machine } = await makeFixture({ codeVersion: 'v1', liveRestartCap: 1 });
  await seedLiveThread(hub, { id: 't1' });

  // Missing or invalid fields -> 400 without touching machine
  const bad1 = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead' });
  assert.equal(bad1.status, 400);
  const bad2 = await api(hub, 'POST', '/threads/t1/restart', { attempt_id: 'a1' });
  assert.equal(bad2.status, 400);
  for (const invalidId of ['', '   ', 'bad/id', 'bad id', 'att\nid', 'a'.repeat(129)]) {
    const bad = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead', attempt_id: invalidId });
    assert.equal(bad.status, 400, `expected 400 for attempt_id=${JSON.stringify(invalidId)}`);
  }
  assert.equal(machine.calls.length, 0);

  // Stale / wrong expected_lead -> 409, no stop called
  const stale = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-old', attempt_id: 'a1' });
  assert.equal(stale.status, 409);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart')), false);

  // Stopped-only POST without target still refuses live lead
  const stoppedOnly = await api(hub, 'POST', '/threads/t1/restart', {});
  assert.equal(stoppedOnly.status, 409);
  assert.match(stoppedOnly.body.error, /still live/);

  // Incompatible machine (missing live_restart: 1) -> 409, no stop called
  machine.status.live_restart = 0;
  const noCap = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'a1' });
  assert.equal(noCap.status, 409);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart')), false);

  // Out-of-date commit -> 409, no stop called
  machine.status.live_restart = 1;
  machine.status.version = 'old-commit';
  const outOfDate = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'a1' });
  assert.equal(outOfDate.status, 409);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart')), false);

  // Replay binding preserved even after >220 failed attempts while same outgoing lead stayed live
  machine.status.version = 'v1';
  machine.stopHandler = () => { const e = new Error('stop refused'); e.status = 409; throw e; };
  const firstFail = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'fail.bind_0' });
  assert.equal(firstFail.status, 200);
  assert.equal(firstFail.body.state, 'failed');
  for (let i = 1; i <= 225; i++) {
    const f = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead', attempt_id: `fail-more-${i}` });
    assert.equal(f.body.state, 'failed');
  }
  const callsBeforeReplay = machine.calls.length;
  const replayFailed = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'fail.bind_0' });
  assert.equal(replayFailed.status, 200);
  assert.deepEqual(replayFailed.body, firstFail.body);
  assert.equal(machine.calls.length, callsBeforeReplay);

  // Valid request with max-length attempt_id succeeds, inspects before adoption, and replays without second stop/launch
  machine.stopHandler = null;
  const stopsBeforeValid = machine.calls.filter((c) => c.route.endsWith('/restart') && c.body.action === 'stop').length;
  const validLongId = `A_b.c-${'x'.repeat(122)}`;
  assert.equal(validLongId.length, 128);
  const ok = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead', attempt_id: validLongId });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, {
    attempt_id: validLongId,
    expected_lead: 'wc-t1-lead',
    state: 'succeeded',
    replacement: 'wc-t1-lead-2',
  });
  assert.deepEqual(Object.keys(ok.body).sort(), ['attempt_id', 'expected_lead', 'replacement', 'state']);
  const stopCount = machine.calls.filter((c) => c.route.endsWith('/restart') && c.body.action === 'stop').length;
  const startCount = machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').length;
  const inspectCount = machine.calls.filter((c) => c.route.endsWith('/restart') && c.body.action === 'inspect').length;
  assert.equal(stopCount, stopsBeforeValid + 1);
  assert.equal(startCount, 1);
  assert.equal(inspectCount, 1);

  // Replay with same attempt_id + stale expected_lead returns same outcome without extra stop/start
  const replay = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead', attempt_id: validLongId });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.body, ok.body);
  assert.equal(machine.calls.filter((c) => c.route.endsWith('/restart') && c.body.action === 'stop').length, stopsBeforeValid + 1);
  assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').length, 1);

  // Stale expected_lead with new attempt_id -> 409, no stop
  const staleNew = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'fresh-stale' });
  assert.equal(staleNew.status, 409);
  assert.equal(machine.calls.filter((c) => c.route.endsWith('/restart') && c.body.action === 'stop').length, stopsBeforeValid + 1);

  // Replay with same attempt_id but different expected_lead -> 409
  const mismatch = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead-2', attempt_id: validLongId });
  assert.equal(mismatch.status, 409);

  // Settled records retain publicOutcome-only history (no private placement, tokens, permissions, or receipts)
  const settledThread = await hub.thread('t1');
  assert.deepEqual(Object.keys(settledThread._live_restart).sort(), ['attempt_id', 'expected_lead', 'replacement', 'state']);
  for (const item of settledThread._live_restart_history) {
    assert.equal(Object.hasOwn(item, 'replacement_token'), false);
    assert.equal(Object.hasOwn(item, 'placement'), false);
    assert.equal(Object.hasOwn(item, 'launch_permissions'), false);
    assert.equal(Object.hasOwn(item, 'launch_receipt'), false);
    assert.equal(Object.hasOwn(item, 'phase'), false);
  }
});

test('eligibility distinguishes launched still-starting lead from ordinary still-preparing session', async () => {
  const { hub, machine } = await makeFixture();
  // Ordinary unanswered/still-preparing initial session with existing checkout: NOT eligible!
  await seedLiveThread(hub, {
    id: 't-prep',
    worktree: '/tmp/wt/t-prep',
    sessions: [
      {
        name: 'wc-t-prep-lead',
        role: 'lead',
        token: 'tok-prep',
        cli: 'claude',
        provider: 'claude',
        account: 'default-claude',
        status: 'starting',
        live: true,
        ready: false,
        created_at: new Date().toISOString(),
        queue: [],
      },
    ],
  });
  const agentsBefore = await api(hub, 'GET', '/agents');
  const prepRow = agentsBefore.body.leads.find((l) => l.thread_id === 't-prep');
  assert.equal(prepRow.restart_eligible, false);
  const refusedPrep = await api(hub, 'POST', '/threads/t-prep/restart', { expected_lead: 'wc-t-prep-lead', attempt_id: 'att-prep' });
  assert.equal(refusedPrep.status, 409);
  assert.match(refusedPrep.body.error, /not launched/i);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart')), false);

  // Unmanaged or mismatched session in raw /v1/sessions list cannot grant launch eligibility
  machine.sessions.set('wc-t-prep-lead', {
    name: 'wc-t-prep-lead',
    role: 'lead',
    thread_id: 'other-thread',
    status: 'starting',
  });
  machine.sessionsHandler = () => [{ name: 'wc-t-prep-lead', managed: false, running: true }];
  const refusedUnmanaged = await api(hub, 'POST', '/threads/t-prep/restart', { expected_lead: 'wc-t-prep-lead', attempt_id: 'att-prep-2' });
  assert.equal(refusedUnmanaged.status, 409);
  assert.match(refusedUnmanaged.body.error, /not launched/i);
  machine.sessionsHandler = null;
  machine.sessions.delete('wc-t-prep-lead');

  // Launched lead still getting ready (launch_confirmed: true, status: 'starting', ready: false): IS eligible!
  await seedLiveThread(hub, {
    id: 't-getting-ready',
    worktree: '/tmp/wt/t-getting-ready',
    sessions: [
      {
        name: 'wc-t-readying-lead',
        role: 'lead',
        token: 'tok-r',
        cli: 'claude',
        provider: 'claude',
        account: 'default-claude',
        status: 'starting',
        live: true,
        ready: false,
        launch_confirmed: true,
        first_message: false,
        created_at: new Date().toISOString(),
        queue: [],
      },
    ],
  });
  const agentsReady = await api(hub, 'GET', '/agents');
  const readyRow = agentsReady.body.leads.find((l) => l.thread_id === 't-getting-ready');
  assert.equal(readyRow.restart_eligible, true);
  const okReady = await api(hub, 'POST', '/threads/t-getting-ready/restart', { expected_lead: 'wc-t-readying-lead', attempt_id: 'att-readying' });
  assert.equal(okReady.status, 200);
  assert.equal(okReady.body.state, 'succeeded');

  // Unconfirmed hub record that HAS live machine evidence before dispatch is accepted
  await seedLiveThread(hub, {
    id: 't-mach-ev',
    worktree: '/tmp/wt/t-mach-ev',
    sessions: [
      {
        name: 'wc-t-mach-ev-lead',
        role: 'lead',
        token: 'tok-me',
        cli: 'claude',
        provider: 'claude',
        account: 'default-claude',
        status: 'starting',
        live: true,
        ready: false,
        created_at: new Date().toISOString(),
        queue: [],
      },
    ],
  });
  machine.sessions.set('wc-t-mach-ev-lead', {
    name: 'wc-t-mach-ev-lead',
    role: 'lead',
    thread_id: 't-mach-ev',
    status: 'starting',
  });
  const okMachEv = await api(hub, 'POST', '/threads/t-mach-ev/restart', { expected_lead: 'wc-t-mach-ev-lead', attempt_id: 'att-mach-ev' });
  assert.equal(okMachEv.status, 200);
  assert.equal(okMachEv.body.state, 'succeeded');
});

test('crash recovery resumes saved stop_intent (even after liveness ended) and reconciles launching via inspect', async () => {
  const { hub, machine } = await makeFixture();
  // Saved stop_intent remains allowed even after pollDead marked outgoing live=false
  await seedLiveThread(hub, {
    id: 't-crash-stop',
    sessions: [
      { name: 'wc-t1-lead', role: 'lead', live: false, status: 'ended', restart_hold: true, queue: [] },
    ],
    _live_restart: {
      attempt_id: 'att-stop',
      expected_lead: 'wc-t1-lead',
      state: 'pending',
      phase: 'stop_intent',
      stop_dispatched: false,
      created_at: new Date().toISOString(),
    },
  });
  await liveRestart.reconcileThread(hub, 't-crash-stop');
  const t1 = await hub.thread('t-crash-stop');
  assert.equal(t1._live_restart.state, 'succeeded');
  assert.equal(t1._live_restart.replacement, 'wc-t-crash-stop-lead');
  assert.equal(machine.calls.filter((c) => c.route.endsWith('/restart') && c.body.action === 'stop').length, 1);

  machine.calls.length = 0;
  const defaults = await settingsStore.load(hub);
  machine.inspectHandler = (name) => ({
    state: 'running',
    session: {
      name,
      role: 'lead',
      thread_id: 't-crash-launch',
      status: 'ready',
      worktree: '/tmp/wt/t-crash-launch',
      cli: 'claude',
      restart_attempt: 'att-launch',
      account: 'default-claude',
      model: 'm1',
    },
  });
  await seedLiveThread(hub, {
    id: 't-crash-launch',
    worktree: '/tmp/wt/t-crash-launch',
    sessions: [
      { name: 'wc-t1-lead', role: 'lead', live: false, status: 'stopped', queue: [] },
      { name: 'wc-t1-lead-2', role: 'lead', live: true, status: 'starting', restart_hold: true, restart_attempt: 'att-launch', attempt_id: 'att-launch', queue: [{ id: 'q1', text: 'ctx', source: 'context', restart_context: true, at: new Date().toISOString() }] },
    ],
    _live_restart: {
      attempt_id: 'att-launch',
      expected_lead: 'wc-t1-lead',
      replacement_name: 'wc-t1-lead-2',
      replacement_token: 'tok-2',
      state: 'pending',
      phase: 'launching',
      launch_dispatched: true,
      placement: { provider: 'claude', account: 'default-claude', cli: 'claude', model: 'm1' },
      launch_permissions: { permission_mode: defaults.permission_mode, codex_mode: defaults.codex_mode },
      created_at: new Date().toISOString(),
    },
  });
  await liveRestart.reconcileThread(hub, 't-crash-launch');
  const t2 = await hub.thread('t-crash-launch');
  assert.equal(t2._live_restart.state, 'succeeded');
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions' && c.method === 'POST'), false);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'inspect'), true);

  // Read-only recovery WITHOUT launch_permissions never adopts and never replays launch
  machine.calls.length = 0;
  await seedLiveThread(hub, {
    id: 't-no-perms',
    worktree: '/tmp/wt/t-no-perms',
    sessions: [
      { name: 'wc-t1-lead', role: 'lead', live: false, status: 'stopped', queue: [] },
      { name: 'wc-t1-lead-2', role: 'lead', live: true, status: 'starting', restart_hold: true, restart_attempt: 'att-noperm', attempt_id: 'att-noperm', queue: [{ id: 'q1', text: 'keep-q', source: 'user', at: new Date().toISOString() }] },
    ],
    _live_restart: {
      attempt_id: 'att-noperm',
      expected_lead: 'wc-t1-lead',
      replacement_name: 'wc-t1-lead-2',
      replacement_token: 'tok-np',
      state: 'pending',
      phase: 'launching',
      launch_dispatched: true,
      placement: { provider: 'claude', account: 'default-claude', cli: 'claude', model: 'm1' },
      created_at: new Date().toISOString(),
    },
  });
  await liveRestart.reconcileThread(hub, 't-no-perms');
  const tNoPerms = await hub.thread('t-no-perms');
  assert.equal(tNoPerms._live_restart.state, 'failed');
  assert.equal(tNoPerms._live_restart.recovery, true);
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions' && c.method === 'POST'), false);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'retire'), true);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/submit')), false);
});

test('exact stop recovery: pending stop settles via maintenance, 4xx refusal resumes outgoing, closed holds stay closed', async () => {
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub, {
    id: 't-stop',
    cards: [
      { id: 'c-perm', kind: 'needs', system: true, session: 'wc-t1-lead', reason: 'permission_prompt', title: 'Permission needed', body: 'x' },
      { id: 'c-other', kind: 'needs', system: true, session: 'wc-t1-worker', reason: 'permission_prompt', title: 'Permission needed', body: 'y' },
    ],
  });
  thread.sessions[0].queue = [{ id: 'u1', text: 'queued user msg', source: 'user', at: new Date().toISOString() }];
  thread.queues['wc-t1-lead'] = thread.sessions[0].queue;
  await hub.save(thread);

  // Explicit 4xx refusal settles failed with recovery=false and resumes delivery to live outgoing lead
  machine.stopHandler = () => { const e = new Error('session mismatch'); e.status = 409; throw e; };
  const refused = await api(hub, 'POST', '/threads/t-stop/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-refuse' });
  assert.equal(refused.status, 200);
  assert.equal(refused.body.state, 'failed');
  assert.equal(refused.body.recovery, false);
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/submit'), true);

  await hub.withThread('t-stop', async () => {
    const cur = await hub.thread('t-stop');
    cur.sessions[0].permission_open = true;
    cur.sessions[0].needs_open = true;
    await hub.save(cur);
  });

  let stopCalls = 0;
  machine.stopHandler = () => (++stopCalls === 1 ? { state: 'running' } : { state: 'stopped' });
  const pending = await api(hub, 'POST', '/threads/t-stop/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-pend' });
  assert.equal(pending.body.state, 'pending');
  await liveRestart.reconcilePending(hub);
  const after = await hub.thread('t-stop');
  assert.equal(after._live_restart.state, 'succeeded');
  assert.equal(after.cards.find((c) => c.id === 'c-perm').answered, true);
  assert.equal(Boolean(after.cards.find((c) => c.id === 'c-other').answered), false);

  await hub.event({ thread_id: 't-stop', session: 'wc-t1-lead', type: 'prompt', notification_type: 'permission_prompt', delivery_id: 'late-perm' });
  const afterLate = await hub.thread('t-stop');
  assert.equal(afterLate.sessions[0].permission_open, false);
  assert.equal(afterLate.cards.filter((c) => c.session === 'wc-t1-lead' && !c.answered).length, 0);
});

test('launch reply lost/delayed does not retry POST and retires absent replacement before failing', async () => {
  const { hub, machine } = await makeFixture();
  await seedLiveThread(hub, { id: 't-lost' });
  machine.startHandler = () => { throw new Error('socket hang up'); };
  machine.inspectHandler = () => ({ state: 'absent' });
  let retiredCalled = false;
  machine.retireHandler = () => { retiredCalled = true; return { state: 'retired' }; };

  const res = await api(hub, 'POST', '/threads/t-lost/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-lost' });
  assert.equal(res.status, 200);
  assert.equal(res.body.state, 'failed');
  assert.equal(res.body.recovery, true);
  assert.equal(retiredCalled, true);
  assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').length, 1);
});

test('slow preparation releases locks, inspect starting/unknown stays held, and late callbacks merge safely', async () => {
  const { hub, machine } = await makeFixture();
  await seedLiveThread(hub, { id: 't-slow' });

  let resolveStart, enteredStart;
  const startEntered = withTimeout(new Promise((r) => { enteredStart = r; }), 5000, 'start entered');
  machine.startHandler = (body) => new Promise((r) => {
    enteredStart();
    resolveStart = () => r({
      name: body.name,
      role: 'lead',
      thread_id: 't-slow',
      restart_attempt: body.restart_attempt,
      cli: body.cli,
      account: body.account.id,
      model: body.model,
      status: 'starting',
      worktree: '/tmp/wt/t-slow',
      token: 'forged-machine-token',
      restart_hold: false,
    });
  });
  let inspectStage = 0;
  machine.inspectHandler = (name) => {
    inspectStage++;
    const base = {
      name,
      role: 'lead',
      thread_id: 't-slow',
      restart_attempt: 'att-slow',
      cli: 'claude',
      account: 'default-claude',
      model: machine.calls.find((c) => c.route === '/v1/sessions' && c.method === 'POST').body.model,
      worktree: '/tmp/wt/t-slow',
      token: 'forged-machine-token',
    };
    if (inspectStage === 1) return { state: 'starting' };
    if (inspectStage === 2) return { state: 'unknown' };
    return { state: 'running', session: { ...base, status: 'starting' } };
  };
  machine.sessionsHandler = () => [];

  const restartPromise = api(hub, 'POST', '/threads/t-slow/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-slow' });
  await startEntered;

  // Locks released while awaiting start: messages & callbacks proceed, and pollDead skips reserved replacement
  const msgRes = await api(hub, 'POST', '/threads/t-slow/messages', { text: 'hello while starting' });
  assert.equal(msgRes.status, 202);
  await hub.event({ thread_id: 't-slow', session: 'wc-t-slow-lead', type: 'ready', delivery_id: 'r1' });
  await hub.event({ thread_id: 't-slow', session: 'wc-t-slow-lead', type: 'turn-ended', cli_session_id: 'late-cli-id', delivery_id: 'te1' });
  assert.equal(machine.calls.some((c) => c.route.endsWith('/submit')), false);

  await hub.pollDead();
  const mid = await hub.thread('t-slow');
  assert.equal(mid.cards.some((c) => c.title === 'Sessions ended'), false);
  const repMid = mid.sessions.find((s) => s.name === 'wc-t-slow-lead');
  assert.equal(repMid.ready, true);
  assert.equal(repMid.turn_ended, true);
  assert.equal(repMid.cli_session_id, 'late-cli-id');

  // Resolve HTTP start receipt -> inspect #1 returns 'starting' -> stays pending without resending POST /v1/sessions
  resolveStart();
  const pending1 = await withTimeout(restartPromise, 5000, 'first inspect starting');
  assert.equal(pending1.body.state, 'pending');
  assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').length, 1);

  // Inspect #2 returns 'unknown' -> stays held by maintenance
  await liveRestart.reconcilePending(hub);
  const afterUnknown = await hub.thread('t-slow');
  assert.equal(afterUnknown._live_restart.state, 'pending');
  assert.equal(machine.calls.some((c) => c.route.endsWith('/submit')), false);

  // Inspect #3 returns 'running' -> adopts, preserves late callbacks (turn_ended enabled immediate delivery of restart_context), ignores unsafe forged fields
  await liveRestart.reconcilePending(hub);
  const finalThread = await hub.thread('t-slow');
  assert.equal(finalThread._live_restart.state, 'succeeded');
  const repFinal = finalThread.sessions.find((s) => s.name === 'wc-t-slow-lead');
  assert.equal(repFinal.ready, true);
  assert.equal(repFinal.cli_session_id, 'late-cli-id');
  assert.notEqual(repFinal.token, 'forged-machine-token');
  assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').length, 1);
  const submits = machine.calls.filter((c) => c.route === '/v1/sessions/wc-t-slow-lead/submit');
  assert.equal(submits.length, 1);
  assert.equal(submits[0].body.restart_context, true);
  assert.equal(repFinal.queue.length, 1);
  assert.equal(repFinal.queue[0].text, 'hello while starting');
});

test('successful HTTP receipt followed by stopped inspect or identity/placement mismatch retires without resend', async () => {
  const { hub, machine } = await makeFixture();
  const t = await seedLiveThread(hub, { id: 't-rec-stop' });
  t.sessions[0].queue = [{ id: 'm1', text: 'preserve me', source: 'user', at: new Date().toISOString() }];
  t.queues['wc-t1-lead'] = t.sessions[0].queue;
  await hub.save(t);

  // Successful POST /v1/sessions receipt, then inspect reports matching identity now 'stopped' (no hub exit callback!)
  let retiredName = null;
  machine.inspectHandler = (name, body) => ({
    state: 'stopped',
    session: {
      name,
      role: 'lead',
      thread_id: 't-rec-stop',
      restart_attempt: body.restart_attempt,
      cli: 'claude',
      account: 'default-claude',
      model: machine.calls.find((c) => c.route === '/v1/sessions' && c.method === 'POST').body.model,
      status: 'stopped',
    },
  });
  machine.retireHandler = (name) => { retiredName = name; return { state: 'retired' }; };

  const res = await api(hub, 'POST', '/threads/t-rec-stop/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-rec-stop' });
  assert.equal(res.status, 200);
  assert.equal(res.body.state, 'failed');
  assert.equal(res.body.recovery, true);
  assert.equal(retiredName, 'wc-t-rec-stop-lead');
  assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').length, 1);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/submit')), false);
  const afterStop = await hub.thread('t-rec-stop');
  assert.equal(afterStop.sessions.find((s) => s.name === 'wc-t-rec-stop-lead').queue.some((e) => e.text === 'preserve me'), true);

  // Identity / placement mismatch on running inspect (wrong model/account) retires and never adopts
  await seedLiveThread(hub, { id: 't-mismatch' });
  let mismatchRetired = false;
  machine.inspectHandler = (name, body) => ({
    state: 'running',
    session: {
      name,
      role: 'lead',
      thread_id: 't-mismatch',
      restart_attempt: body.restart_attempt,
      cli: 'claude',
      account: 'wrong-account',
      model: 'wrong-model',
      status: 'ready',
    },
  });
  machine.retireHandler = () => { mismatchRetired = true; return { state: 'retired' }; };
  const mismatchRes = await api(hub, 'POST', '/threads/t-mismatch/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-mismatch' });
  assert.equal(mismatchRes.status, 200);
  assert.equal(mismatchRes.body.state, 'failed');
  assert.equal(mismatchRes.body.recovery, true);
  assert.equal(mismatchRetired, true);
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions/wc-t-mismatch-lead/submit'), false);
});

test('account wait keeps attempt pending, retryWaiting adopts same attempt, and connector policy preserved', async () => {
  const { hub, machine } = await makeFixture({
    accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }],
  });
  await settingsStore.update(hub, (s) => {
    s.compaction_limits = { ...(s.compaction_limits || {}), claude: 150000 };
    s.shared_tools_repo = 'org/tools';
    s.saved_dirs = [{ name: 'proj', path: '/tmp/proj', machine: 'hub' }];
  });
  await seedLiveThread(hub, { id: 't-wait' });
  await require('../app/usage.js').record(hub, {
    account: 'default-claude',
    at: new Date().toISOString(),
    limited_until: new Date(Date.now() + 60_000).toISOString(),
  });

  const res = await api(hub, 'POST', '/threads/t-wait/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-wait' });
  assert.equal(res.body.state, 'pending');
  assert.equal(res.body.replacement, 'wc-t-wait-lead');
  assert.equal(machine.calls.some((call) => call.route === '/v1/sessions' && call.method === 'POST'), false);
  const agentsRes = await api(hub, 'GET', '/agents');
  const row = agentsRes.body.leads.find((l) => l.thread_id === 't-wait');
  assert.equal(row.restart_eligible, false);
  assert.equal(row.restart.state, 'pending');
  assert.equal(row.restart.replacement, res.body.replacement);
  assert.equal(row.session.name, res.body.replacement);
  assert.equal(row.session.state, 'waiting');
  assert.equal(row.session.waiting_on.label, 'Waiting for account slot');

  await require('../app/usage.js').record(hub, {
    account: 'default-claude',
    at: new Date(Date.now() + 1000).toISOString(),
    limited_until: new Date(Date.now() - 1000).toISOString(),
  });
  await require('../app/sessions.js').retryWaiting(hub);
  const after = await hub.thread('t-wait');
  assert.equal(after._live_restart.state, 'succeeded');
  assert.equal(after._live_restart.replacement, 'wc-t-wait-lead');
  const startCall = machine.calls.find((c) => c.route === '/v1/sessions' && c.method === 'POST');
  assert.equal(startCall.body.compaction_limit, 150000);
  assert.deepEqual(startCall.body.shared_tools, { repo: 'org/tools', candidates: ['/tmp/proj'] });
  assert.equal(startCall.body.restart_attempt, 'att-wait');
  assert.ok(startCall.body.role_layers);
});

test('deterministic contention at final dispatch and durable adoption (settings & project marker)', async () => {
  // 1) Pre-dispatch contention with project removal marker at final dispatch -> stays waiting_removal & resumes same replacement
  {
    const { hub, machine } = await makeFixture();
    const t = await seedLiveThread(hub, { id: 't-disp-rem', project: '/tmp/proj-disp-rem' });
    t.sessions[0].queue = [{ id: 'q-disp', text: 'queued before dispatch', source: 'user', at: new Date().toISOString() }];
    t.queues['wc-t1-lead'] = t.sessions[0].queue;
    await hub.save(t);

    const key = settingsStore.projectKey('hub', '/tmp/proj-disp-rem');
    let statusCalls = 0;
    let enteredCompat, releaseCompat;
    const compatHit = withTimeout(new Promise((r) => { enteredCompat = r; }), 5000, 'compat check');
    const origCall = hub.client.call.bind(hub.client);
    hub.client.call = async (machineName, route, method, body) => {
      if (route === '/v1/status' && method === 'GET') {
        statusCalls++;
        if (statusCalls === 5) {
          // Inside withProjectDispatch final compatibility check: publish marker via removeProject path before save!
          enteredCompat();
          await withTimeout(new Promise((r) => { releaseCompat = r; }), 5000, 'release compat');
        }
      }
      return origCall(machineName, route, method, body);
    };

    const restartP = api(hub, 'POST', '/threads/t-disp-rem/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-disp-rem' });
    await compatHit;
    // Simulate marker racing right before final durable dispatch save
    hub.removingProjects.add(key);
    releaseCompat();

    const paused = await withTimeout(restartP, 5000, 'paused dispatch');
    assert.equal(paused.body.state, 'pending');
    assert.equal(machine.calls.some((c) => c.route === '/v1/sessions' && c.method === 'POST'), false);
    const mid = await hub.thread('t-disp-rem');
    assert.equal(mid._live_restart.phase, 'waiting_removal');
    assert.equal(mid._live_restart.launch_dispatched, false);
    const savedRepName = mid._live_restart.replacement_name;

    // Now removeProject fails (409 because restart is pending) and clears marker -> reconcileProject resumes same replacement!
    hub.removingProjects.delete(key);
    const remRes = await removeProject(hub, { path: '/tmp/proj-disp-rem' });
    assert.equal(remRes.status, 409);
    const after = await until(async () => {
      const cur = await hub.thread('t-disp-rem');
      return cur._live_restart?.state === 'succeeded' ? cur : null;
    }, { label: 'resume after failed removeProject' });
    assert.equal(after._live_restart.replacement, savedRepName);
    assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').length, 1);
  }

  // 2) Contention at final dispatch with settings write: launch_permissions and startBody remain identical
  {
    const { hub, machine } = await makeFixture();
    await seedLiveThread(hub, { id: 't-disp-set' });
    let statusCalls = 0;
    let enteredCompat, releaseCompat;
    const compatHit = withTimeout(new Promise((r) => { enteredCompat = r; }), 5000, 'final compat');
    const origCall = hub.client.call.bind(hub.client);
    hub.client.call = async (machineName, route, method, body) => {
      if (route === '/v1/status' && method === 'GET' && ++statusCalls === 5) {
        enteredCompat();
        await withTimeout(new Promise((r) => { releaseCompat = r; }), 5000, 'release final compat');
      }
      return origCall(machineName, route, method, body);
    };

    const restartP = api(hub, 'POST', '/threads/t-disp-set/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-disp-set' });
    await compatHit;
    const settingsUpdateP = settingsStore.update(hub, (s) => { s.permission_mode = 'bypass'; });
    releaseCompat();
    const [res] = await withTimeout(Promise.all([restartP, settingsUpdateP]), 5000, 'dispatch vs settings');
    assert.equal(res.body.state, 'succeeded');
    const startBody = machine.calls.find((c) => c.route === '/v1/sessions' && c.method === 'POST').body;
    assert.equal(startBody.permission_mode, 'bypass');
  }

  // 3) Contention AT durable adoption (`state.save` settings-serialized `shouldCommit`): racing permission change retires without delivering
  {
    const { hub, machine } = await makeFixture();
    const t = await seedLiveThread(hub, { id: 't-adopt-set' });
    t.sessions[0].queue = [{ id: 'q-never', text: 'must not deliver', source: 'user', at: new Date().toISOString() }];
    t.queues['wc-t1-lead'] = t.sessions[0].queue;
    await hub.save(t);

    let enteredSave, releaseSave;
    const saveHit = withTimeout(new Promise((r) => { enteredSave = r; }), 5000, 'adoption save hook');
    const origSave = hub.state.save.bind(hub.state);
    let intercepted = false;
    hub.state.save = async (thread, options) => {
      if (!intercepted && options?.shouldCommit && thread?._live_restart?.state === 'succeeded') {
        intercepted = true;
        enteredSave();
        await withTimeout(new Promise((r) => { releaseSave = r; }), 5000, 'release adoption save');
      }
      return origSave(thread, options);
    };

    const restartP = api(hub, 'POST', '/threads/t-adopt-set/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-adopt-set' });
    await saveHit;
    // Update settings BEFORE state.save enters withSettingsLock (disconnect project so shouldCommit refuses adoption)
    const updateP = settingsStore.update(hub, (s) => { s.disconnected_projects = [{ machine: 'hub', path: t.project }]; });
    releaseSave();
    await withTimeout(updateP, 5000, 'settings update');
    const res = await withTimeout(restartP, 5000, 'adoption refusal');
    assert.equal(res.body.state, 'failed');
    assert.equal(res.body.recovery, true);
    assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'retire'), true);
    assert.equal(machine.calls.some((c) => c.route.endsWith('/submit')), false);
    const after = await hub.thread('t-adopt-set');
    assert.equal(after.sessions.find((s) => s.name === 'wc-t-adopt-set-lead').queue.some((e) => e.text === 'must not deliver'), true);
  }

  // 4) Publication of project-removal marker AT durable adoption + same-session adoption after removal refusal
  {
    const { hub, machine } = await makeFixture();
    const t = await seedLiveThread(hub, { id: 't-adopt-rem', project: '/tmp/proj-adopt-rem' });
    t.sessions[0].queue = [{ id: 'q-hold', text: 'deliver after refusal', source: 'user', at: new Date().toISOString() }];
    t.queues['wc-t1-lead'] = t.sessions[0].queue;
    await hub.save(t);

    const key = settingsStore.projectKey('hub', '/tmp/proj-adopt-rem');
    let enteredPublish, releasePublish;
    const publishHit = withTimeout(new Promise((r) => { enteredPublish = r; }), 5000, 'adoption shouldPublish');
    const origSave = hub.state.save.bind(hub.state);
    let intercepted = false;
    hub.state.save = async (thread, options) => {
      if (!intercepted && options?.shouldPublish && thread?._live_restart?.state === 'succeeded') {
        intercepted = true;
        const origBeforeCommit = options.beforeCommit;
        const origShouldPublish = options.shouldPublish;
        options = {
          ...options,
          beforeCommit: async (...args) => {
            if (origBeforeCommit) await origBeforeCommit(...args);
            enteredPublish();
            // Simulate concurrent marker publication right before atomic publish
            hub.removingProjects.add(key);
          },
          shouldPublish: () => origShouldPublish(),
        };
      }
      return origSave(thread, options);
    };

    const restartP = api(hub, 'POST', '/threads/t-adopt-rem/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-adopt-rem' });
    await publishHit;
    const paused = await withTimeout(restartP, 5000, 'paused at publish');
    assert.equal(paused.body.state, 'pending');
    assert.equal(machine.calls.some((c) => c.route.endsWith('/submit')), false);
    const mid = await hub.thread('t-adopt-rem');
    assert.equal(mid._live_restart.phase, 'adopting_pending');
    const replacementName = mid._live_restart.replacement_name;
    assert.equal(mid.sessions.find((s) => s.name === replacementName).restart_hold, true);

    // Clear simulated lock marker and invoke removeProject -> fails 409 -> finally clears & resumes same replacement!
    hub.removingProjects.delete(key);
    const remRes = await removeProject(hub, { path: '/tmp/proj-adopt-rem' });
    assert.equal(remRes.status, 409);
    const after = await until(async () => {
      const cur = await hub.thread('t-adopt-rem');
      return cur._live_restart?.state === 'succeeded' ? cur : null;
    }, { label: 'same-session adoption after removal refusal' });
    assert.equal(after._live_restart.replacement, replacementName);
    assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').length, 1);
    await until(
      () => machine.calls.some((c) => c.route === `/v1/sessions/${replacementName}/submit`),
      { label: 'queue delivery after the replacement is adopted' },
    );
  }
});

test('confirmed provider exit after successful start receipt settles as failed with queue preserved', async () => {
  const { hub, machine } = await makeFixture();
  const t = await seedLiveThread(hub, { id: 't-exit' });
  t.sessions[0].queue = [{ id: 'm1', text: 'keep me', source: 'user', at: new Date().toISOString() }];
  t.queues['wc-t1-lead'] = t.sessions[0].queue;
  await hub.save(t);

  let resolveStart, enteredStart;
  const startEntered = withTimeout(new Promise((r) => { enteredStart = r; }), 5000, 'exit start entered');
  machine.startHandler = (body) => new Promise((r) => {
    enteredStart();
    resolveStart = () => r({
      name: body.name,
      role: 'lead',
      thread_id: 't-exit',
      restart_attempt: body.restart_attempt,
      cli: body.cli,
      account: body.account.id,
      model: body.model,
      status: 'ready',
      worktree: '/tmp/wt/t-exit',
    });
  });
  const p = api(hub, 'POST', '/threads/t-exit/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-exit' });
  await startEntered;

  await hub.withThread('t-exit', async () => {
    const cur = await hub.thread('t-exit');
    const rep = cur.sessions.find((s) => s.name === 'wc-t-exit-lead');
    rep.live = false;
    rep.status = 'ended';
    await hub.save(cur);
  });
  resolveStart();
  const res = await withTimeout(p, 5000, 'provider exit finish');
  assert.equal(res.body.state, 'failed');
  assert.equal(res.body.recovery, true);
  assert.equal((await hub.thread('t-exit')).sessions.find((s) => s.name === 'wc-t-exit-lead').queue.some((e) => e.text === 'keep me'), true);
});

test('archive, handoff export, and handoff import refuse while live restart is pending or retiring', async () => {
  const { hub, machine } = await makeFixture();
  await seedLiveThread(hub, {
    id: 't-guard',
    sessions: [
      { name: 'wc-t1-lead', role: 'lead', live: false, status: 'stopped', queue: [] },
      { name: 'wc-t1-lead-2', role: 'lead', live: true, status: 'starting', restart_hold: true, queue: [] },
    ],
    _live_restart: {
      attempt_id: 'att-guard',
      expected_lead: 'wc-t1-lead',
      replacement_name: 'wc-t1-lead-2',
      state: 'pending',
      phase: 'retiring',
      created_at: new Date().toISOString(),
    },
  });

  const arch = await api(hub, 'POST', '/threads/t-guard/archive', {});
  assert.equal(arch.status, 409);
  assert.equal(machine.calls.some((c) => c.route === '/v1/archive'), false);

  await assert.rejects(handoff.exportThread(hub, 't-guard'), { status: 409 });
  assert.equal(machine.calls.some((c) => c.route === '/v1/handoff' && c.body.action === 'push'), false);

  const t = await hub.thread('t-guard');
  assert.ok(handoff.quietReason(hub, t));
});

test('stopped retry, restart_context submit reconciliation, take-back, send-now, and route response privacy', async () => {
  const { hub, machine } = await makeFixture();
  const t = await seedLiveThread(hub, { id: 't-priv' });
  t.sessions[0].queue = [
    { id: 'u-unsent', text: 'unsent msg', source: 'user', at: '2026-01-01T00:00:01Z' },
    { id: 'u-sent', text: 'maybe sent msg', source: 'user', submit_id: 'sub-old', at: '2026-01-01T00:00:02Z' },
  ];
  t.queues['wc-t1-lead'] = t.sessions[0].queue;
  await hub.save(t);

  machine.stopHandler = () => ({ state: 'running' });
  const pendRes = await api(hub, 'POST', '/threads/t-priv/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-priv' });
  assert.equal(pendRes.status, 200);
  assert.deepEqual(Object.keys(pendRes.body).sort(), ['attempt_id', 'expected_lead', 'state']);

  const sendNowRes = await api(hub, 'POST', '/threads/t-priv/send-now', { at: '2026-01-01T00:00:01Z' });
  assert.equal(sendNowRes.status, 409);

  const tbSent = await api(hub, 'POST', '/threads/t-priv/take-back', { id: 'u-sent' });
  assert.equal(tbSent.status, 409);
  const tbUnsent = await api(hub, 'POST', '/threads/t-priv/take-back', { id: 'u-unsent' });
  assert.equal(tbUnsent.status, 200);

  // Check raw HTTP responses via routes for status, identity, and settings privacy
  const agentsRes = await api(hub, 'GET', '/agents');
  const chatRes = await api(hub, 'GET', '/threads/t-priv/chat');
  assert.equal(chatRes.status, 200, JSON.stringify(chatRes.body));
  const listRes = await api(hub, 'GET', '/threads?view=list');
  const agentRow = agentsRes.body.leads.find((l) => l.thread_id === 't-priv');
  assert.equal(agentRow.restart_eligible, false);
  assert.deepEqual(agentRow.restart, { attempt_id: 'att-priv', expected_lead: 'wc-t1-lead', state: 'pending' });
  assert.equal(chatRes.body.thread.restart_pending, true);
  assert.deepEqual(chatRes.body.thread.restart, { attempt_id: 'att-priv', expected_lead: 'wc-t1-lead', state: 'pending' });
  for (const payload of [agentsRes.body, chatRes.body, listRes.body]) {
    const text = JSON.stringify(payload);
    for (const forbidden of ['_live_restart', 'secret-lead-token', 'replacement_token', 'launch_permissions', 'launch_receipt', 'launch_confirmed', 'restart_hold', 'restart_attempt', 'awaiting_turn_end_seq', 'applied_turn_end_seq', 'applied_restart_submit_id']) {
      assert.equal(text.includes(forbidden), false, `forbidden key ${forbidden} leaked in route response`);
    }
  }

  // Stop manually and test stopped retry + original legacy lookup gating + restart_context sequence
  await hub.withThread('t-priv', async () => {
    const cur = await hub.thread('t-priv');
    cur.sessions[0].live = false;
    cur.sessions[0].status = 'stopped';
    delete cur.sessions[0].restart_hold;
    delete cur._live_restart;
    cur.sessions[0].queue.push({ id: 'u-next', text: 'remaining unsent msg', source: 'user', at: '2026-01-01T00:00:03Z' });
    cur.queues['wc-t1-lead'] = cur.sessions[0].queue;
    await hub.save(cur);
  });

  let lookupState = 'unknown';
  const lookupCalls = [];
  machine.submitLookupHandler = (sessionName, submitId) => {
    lookupCalls.push({ sessionName, submitId, state: lookupState });
    return { submission: { id: submitId, state: lookupState } };
  };
  const submitCalls = [];
  machine.submitHandler = (route, body) => {
    submitCalls.push({ route, body: structuredClone(body) });
    if (body.restart_context) return { ok: true, turn_start_seq: 0, turn_end_seq: 1 };
    return { ok: true };
  };
  const stoppedRetry = await api(hub, 'POST', '/threads/t-priv/restart', {});
  assert.equal(stoppedRetry.status, 201);
  // While original legacy submit lookup is unknown, u-sent stays on original and replacement holds without POST.
  await require('../app/sessions.js').retryQueues(hub);
  assert.ok(lookupCalls.some((c) => c.sessionName === 'wc-t1-lead' && c.submitId === 'sub-old'));
  const heldAfterUnknown = await hub.thread('t-priv');
  const origHeld = heldAfterUnknown.sessions.find((s) => s.name === 'wc-t1-lead');
  const repHeld = heldAfterUnknown.sessions.find((s) => s.name === stoppedRetry.body.name);
  assert.deepEqual(origHeld.queue.map((e) => [e.id, e.submit_id]), [['u-sent', 'sub-old']]);
  assert.equal(repHeld.queue.length, 2);
  assert.equal(repHeld.queue[0].restart_context, true);
  assert.equal(repHeld.queue[1].id, 'u-next');
  assert.equal(repHeld.awaiting_turn_end_seq, undefined);
  assert.equal(submitCalls.length, 0);

  // Once original legacy submit lookup positively reports done, original settles durably and restart_context dispatches first.
  lookupState = 'done';
  await require('../app/sessions.js').retryQueues(hub);
  const afterCtx = await hub.thread('t-priv');
  const origSettled = afterCtx.sessions.find((s) => s.name === 'wc-t1-lead');
  const rep = afterCtx.sessions.find((s) => s.name === stoppedRetry.body.name);
  assert.equal(origSettled.queue.length, 0);
  assert.ok(afterCtx.sent.some((s) => s.to === 'wc-t1-lead' && s.queue_id === 'u-sent' && s.submit_id === 'sub-old'));
  assert.equal(submitCalls.length, 1);
  assert.equal(submitCalls[0].body.restart_context, true);
  assert.equal(rep.awaiting_turn_end_seq, 1);
  assert.equal(rep.queue.length, 1);
  assert.equal(rep.queue[0].id, 'u-next');
  await hub.event({ thread_id: 't-priv', session: rep.name, type: 'turn-ended', turn_end_seq: 1, delivery_id: 'ctx-end' });
  await until(async () => {
    const afterEnd = await hub.thread('t-priv');
    return afterEnd.sessions.find((s) => s.name === rep.name).queue.length === 0;
  }, { label: 'queued delivery after the restart context ends' });
  assert.equal(submitCalls.length, 2);
  assert.equal(submitCalls[1].body.restart_context, undefined);
  assert.ok(submitCalls[1].body.text.includes('remaining unsent msg'));
});

test('permanent eligibility loss retires dispatched replacement and concurrent stub/package lock paths do not deadlock', async () => {
  const { hub, machine } = await makeFixture();
  await seedLiveThread(hub, { id: 'coord', project: '/tmp/proj-pkg', worktree: '/tmp/wt/coord', package: { rev: 1, confirmed_rev: 1, items: [{ id: 'i1', title: 'P1', thread: 't-pkg' }] } });
  await seedLiveThread(hub, { id: 't-pkg', project: '/tmp/proj-pkg', worktree: '/tmp/wt/t-pkg', package_of: 'coord' });

  let retireCalls = 0;
  machine.retireHandler = () => (++retireCalls === 1 ? { state: 'running' } : { state: 'retired' });
  let resolveStart, enteredStart;
  const startEntered = withTimeout(new Promise((r) => { enteredStart = r; }), 5000, 'pkg start entered');
  machine.startHandler = (body) => new Promise((r) => {
    enteredStart();
    resolveStart = () => r({
      name: body.name,
      role: 'lead',
      thread_id: 't-pkg',
      restart_attempt: body.restart_attempt,
      cli: body.cli,
      account: body.account.id,
      model: body.model,
      status: 'ready',
      worktree: '/tmp/wt/t-pkg',
    });
  });

  const restartP = api(hub, 'POST', '/threads/t-pkg/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-pkg' });
  await startEntered;
  const startReq = machine.calls.find((c) => c.route === '/v1/sessions' && c.method === 'POST').body;
  assert.equal(startReq.package_coordinator, undefined);

  const stubP = hub.createStub({ id: 'coord', machine: 'hub', project: '/tmp/proj-pkg', cli: 'claude', worktree: '/tmp/wt/coord' }, { text: 'new stub', context: 'ctx' });
  await hub.withThread('t-pkg', async () => {
    const cur = await hub.thread('t-pkg');
    cur.handed_off = { at: new Date().toISOString(), head: 'a'.repeat(40), stage: 'planning' };
    await hub.save(cur);
  });

  resolveStart();
  const [res, stub] = await withTimeout(Promise.all([restartP, stubP]), 5000, 'pkg restart + stub');
  assert.ok(stub.id);
  assert.equal(res.body.state, 'pending');
  const competing = await api(hub, 'POST', '/threads/t-pkg/restart', { expected_lead: 'wc-t-pkg-lead', attempt_id: 'att-pkg-2' });
  assert.equal(competing.status, 409);

  await liveRestart.reconcilePending(hub);
  const after = await hub.thread('t-pkg');
  assert.equal(after._live_restart.state, 'failed');
  assert.equal(after._live_restart.recovery, true);
});

test('early limit-hit hook before adoption records limit/turn evidence without requesting switch, while post-adoption limit-hit can switch', async () => {
  const { hub, machine } = await makeFixture({
    accounts: [
      { id: 'default-claude', cli: 'claude', logged_in: true },
      { id: 'alt-claude', cli: 'claude', logged_in: true },
    ],
  });
  await settingsStore.update(hub, (s) => {
    s.accounts.push({ id: 'alt-claude', provider: 'claude', name: 'Alt Claude', plan: 'unknown', weight: 1, paused: false });
  });
  await seedLiveThread(hub, { id: 't-early-limit' });

  let startEnteredResolve;
  const startEntered = withTimeout(new Promise((r) => { startEnteredResolve = r; }), 5000, 'start entered');
  let resolveStart;
  machine.startHandler = (body) => new Promise((r) => {
    startEnteredResolve();
    resolveStart = () => r({
      name: body.name,
      role: 'lead',
      thread_id: 't-early-limit',
      restart_attempt: body.restart_attempt,
      cli: body.cli,
      account: body.account.id,
      model: body.model,
      status: 'ready',
      worktree: '/tmp/wt/t-early-limit',
    });
  });

  const restartP = api(hub, 'POST', '/threads/t-early-limit/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-early-limit' });
  await startEntered;

  const replacementName = 'wc-t-early-limit-lead';
  const earlyLimit = new Date(Date.now() + 3600_000).toISOString();
  await hub.event({
    thread_id: 't-early-limit',
    session: replacementName,
    type: 'limit-hit',
    limited_until: earlyLimit,
    turn_end_seq: 1,
    delivery_id: 'd-early-limit-1',
  });

  // Give any accidental setImmediate(requestSwitch) a chance to run if it were scheduled.
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(machine.calls.some((c) => c.route.endsWith('/switch')), false);
  let mid = await hub.thread('t-early-limit');
  let replacement = mid.sessions.find((s) => s.name === replacementName);
  assert.equal(replacement.restart_hold, true);
  assert.equal(replacement.switching, undefined);
  assert.equal(replacement.limited_until, earlyLimit);
  assert.equal(replacement.turn_ended, true);

  resolveStart();
  const res = await withTimeout(restartP, 5000, 'early limit restart');
  assert.equal(res.status, 200);
  assert.equal(res.body.state, 'succeeded');
  assert.equal(machine.calls.some((c) => c.route.endsWith('/switch')), false);

  const postLimit = new Date(Date.now() + 7200_000).toISOString();
  await hub.event({
    thread_id: 't-early-limit',
    session: replacementName,
    type: 'limit-hit',
    limited_until: postLimit,
    turn_end_seq: 2,
    delivery_id: 'd-post-limit-2',
  });

  const switchCall = await until(
    () => machine.calls.find((c) => c.route === `/v1/sessions/${replacementName}/switch`),
    { label: 'post-adoption switch dispatch' },
  );
  assert.equal(switchCall.body.account.id, 'alt-claude');
  const after = await until(async () => {
    const t = await hub.thread('t-early-limit');
    const s = t.sessions.find((item) => item.name === replacementName);
    return s?.account === 'alt-claude' ? s : null;
  }, { label: 'account updated after switch' });
  assert.equal(after.restart_hold, undefined);
});

test('R2: exact retirement only settles on retired confirmation; 401 and unknown preserve pending phase, queue, and guards until confirmed', async () => {
  const { hub, machine } = await makeFixture();
  const t = await seedLiveThread(hub, { id: 't-r2' });
  t.sessions[0].queue = [
    { id: 'u-r2', text: 'keep me', source: 'user', at: '2026-01-01T00:00:01Z' },
  ];
  t.queues['wc-t1-lead'] = t.sessions[0].queue;
  await hub.save(t);

  let enteredStart, resolveStart;
  const startEntered = withTimeout(new Promise((r) => { enteredStart = r; }), 5000, 'r2 start entered');
  machine.startHandler = (body) => new Promise((r) => {
    enteredStart();
    resolveStart = () => {
      const entry = {
        name: body.name,
        role: body.role,
        thread_id: body.thread_id,
        restart_attempt: body.restart_attempt,
        cli: body.cli,
        account: body.account?.id || 'default-claude',
        model: body.model ?? null,
        status: 'ready',
        worktree: '/tmp/wt/t-r2',
      };
      machine.sessions.set(body.name, structuredClone(entry));
      r(entry);
    };
  });

  let retireAttempt = 0;
  machine.retireHandler = (name) => {
    retireAttempt++;
    if (retireAttempt === 1) {
      throw Object.assign(new Error('Unauthorized'), { status: 401 });
    }
    if (retireAttempt >= 2 && retireAttempt <= 4) {
      return { state: 'unknown' };
    }
    machine.sessions.delete(name);
    return { state: 'retired' };
  };

  const restartP = api(hub, 'POST', '/threads/t-r2/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r2' });
  await startEntered;
  await settingsStore.update(hub, (s) => { s.disconnected_projects = [{ machine: 'hub', path: t.project }]; });
  resolveStart();

  const res = await withTimeout(restartP, 5000, 'r2 restart');
  machine.startHandler = null;
  assert.equal(res.status, 200);
  assert.equal(res.body.state, 'pending');

  let cur = await hub.thread('t-r2');
  assert.equal(cur._live_restart.state, 'pending');
  assert.equal(cur._live_restart.phase, 'retiring');
  const repName = cur._live_restart.replacement_name;
  assert.ok(machine.sessions.has(repName), 'fake replacement still exists after 401');
  assert.ok(liveRestart.heldQueueTarget(cur)?.queue?.some((entry) => entry.id === 'u-r2'));

  const archRes = await api(hub, 'POST', '/threads/t-r2/archive', {});
  assert.equal(archRes.status, 409);
  await assert.rejects(handoff.exportThread(hub, 't-r2'), { status: 409 });
  const retryBlocked = await api(hub, 'POST', '/threads/t-r2/restart', {});
  assert.equal(retryBlocked.status, 409);

  // Unknown response also preserves pending retiring state and guards
  await liveRestart.reconcilePending(hub);
  cur = await hub.thread('t-r2');
  assert.equal(cur._live_restart.state, 'pending');
  assert.equal(cur._live_restart.phase, 'retiring');
  const retryStillBlocked = await api(hub, 'POST', '/threads/t-r2/restart', {});
  assert.equal(retryStillBlocked.status, 409);

  // Confirmed retired settles and enables stopped retry with preserved queue
  await liveRestart.reconcilePending(hub);
  cur = await hub.thread('t-r2');
  assert.equal(cur._live_restart.state, 'failed');
  assert.equal(cur._live_restart.recovery, true);
  assert.equal(machine.sessions.has(repName), false);
  const repSession = cur.sessions.find((s) => s.name === repName);
  assert.equal(repSession.live, false);
  assert.equal(repSession.status, 'failed');

  await settingsStore.update(hub, (s) => { s.disconnected_projects = []; });
  const stoppedRetry = await api(hub, 'POST', '/threads/t-r2/restart', {});
  assert.equal(stoppedRetry.status, 201);
  const afterRetry = await hub.thread('t-r2');
  const newLead = afterRetry.sessions.find((s) => s.name === stoppedRetry.body.name);
  assert.ok(newLead.queue.some((entry) => entry.id === 'u-r2'));
});

test('R3: maintenance retires permanently disconnected launch during unanswered POST before reply, while temporary removal pause resumes same instance', async () => {
  const { hub, machine } = await makeFixture();
  await seedLiveThread(hub, { id: 't-r3a' });

  let enteredStart, resolveStart;
  const startEntered = withTimeout(new Promise((r) => { enteredStart = r; }), 5000, 'r3a start entered');
  machine.startHandler = (body) => new Promise((r) => {
    enteredStart();
    resolveStart = () => r({
      name: body.name,
      role: body.role,
      thread_id: body.thread_id,
      restart_attempt: body.restart_attempt,
      cli: body.cli,
      account: body.account?.id || 'default-claude',
      model: body.model ?? null,
      status: 'ready',
      worktree: '/tmp/wt/t-r3a',
    });
  });

  const restartP = api(hub, 'POST', '/threads/t-r3a/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r3a' });
  await startEntered;

  // Temporary removal marker is a pause, not retirement
  const key = settingsStore.projectKey('hub', '/tmp/proj');
  hub.removingProjects.add(key);
  await liveRestart.reconcilePending(hub);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'retire'), false);
  let mid = await hub.thread('t-r3a');
  assert.equal(mid._live_restart.state, 'pending');
  assert.equal(mid._live_restart.phase, 'launching');

  // Permanent disconnect while original launch POST is still unanswered triggers exact retire before POST resolves
  hub.removingProjects.delete(key);
  await settingsStore.update(hub, (s) => { s.disconnected_projects = [{ machine: 'hub', path: '/tmp/proj' }]; });
  await liveRestart.reconcilePending(hub);

  const retireCalls = machine.calls.filter((c) => c.route.endsWith('/restart') && c.body.action === 'retire');
  assert.equal(retireCalls.length, 1);
  assert.equal(retireCalls[0].body.thread_id, 't-r3a');
  assert.equal(retireCalls[0].body.restart_attempt, 'att-r3a');

  // Competing start is refused and no second launch POST is sent
  const competing = await api(hub, 'POST', '/threads/t-r3a/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r3a-2' });
  assert.equal(competing.status, 409);

  // Release deferred original POST; later receipt must NOT adopt or resend launch
  resolveStart();
  const res = await withTimeout(restartP, 5000, 'r3a deferred post');
  assert.equal(res.status, 200);
  assert.equal(res.body.state, 'failed');
  assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').length, 1);
  const afterA = await hub.thread('t-r3a');
  assert.equal(afterA._live_restart.state, 'failed');
  assert.equal(afterA.sessions.some((s) => s.role === 'lead' && s.live), false);

  // Part B: temporary removal pause without disconnect resumes and adopts the same instance;
  // also verify racing retiring phase (not yet confirmed retired) is not overridden by deferred POST reply
  await seedLiveThread(hub, { id: 't-r3b' });
  await settingsStore.update(hub, (s) => { s.disconnected_projects = []; });
  let enteredB, resolveB;
  const bEntered = withTimeout(new Promise((r) => { enteredB = r; }), 5000, 'r3b start entered');
  machine.startHandler = (body) => new Promise((r) => {
    enteredB();
    resolveB = () => r({
      name: body.name,
      role: body.role,
      thread_id: body.thread_id,
      restart_attempt: body.restart_attempt,
      cli: body.cli,
      account: body.account?.id || 'default-claude',
      model: body.model ?? null,
      status: 'ready',
      worktree: '/tmp/wt/t-r3b',
    });
  });

  const restartPB = api(hub, 'POST', '/threads/t-r3b/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r3b' });
  await bEntered;
  hub.removingProjects.add(key);
  await liveRestart.reconcilePending(hub);
  hub.removingProjects.delete(key);
  resolveB();
  const resB = await withTimeout(restartPB, 5000, 'r3b resume');
  assert.equal(resB.status, 200);
  assert.equal(resB.body.state, 'succeeded');
  assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST' && c.body.thread_id === 't-r3b').length, 1);
});

test('R3: removal marker published during delayed eligibility read does not retire and resumes same identity', async () => {
  const { hub, machine } = await makeFixture();
  await seedLiveThread(hub, { id: 't-r3-race' });

  let enteredStart, resolveStart;
  const startEntered = withTimeout(new Promise((r) => { enteredStart = r; }), 5000, 'r3-race start entered');
  machine.startHandler = (body) => new Promise((r) => {
    enteredStart();
    resolveStart = () => r({
      name: body.name,
      role: body.role,
      thread_id: body.thread_id,
      restart_attempt: body.restart_attempt,
      cli: body.cli,
      account: body.account?.id || 'default-claude',
      model: body.model ?? null,
      status: 'ready',
      worktree: '/tmp/wt/t-r3-race',
    });
  });

  const restartP = api(hub, 'POST', '/threads/t-r3-race/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r3-race' });
  await startEntered;

  const beforeReconcile = await hub.thread('t-r3-race');
  const savedRepName = beforeReconcile._live_restart.replacement_name;
  assert.ok(savedRepName);

  const threadsStore = require('../app/threads.js');
  const origAssertPackage = threadsStore.assertPackageMemberStartAllowed;
  let enteredEligibility, releaseEligibility;
  const eligibilityEntered = withTimeout(new Promise((r) => { enteredEligibility = r; }), 5000, 'r3-race eligibility entered');
  threadsStore.assertPackageMemberStartAllowed = async (h, t) => {
    threadsStore.assertPackageMemberStartAllowed = origAssertPackage;
    enteredEligibility();
    await withTimeout(new Promise((r) => { releaseEligibility = r; }), 5000, 'r3-race eligibility release');
    return origAssertPackage(h, t);
  };

  let res;
  try {
    const reconcileP = liveRestart.reconcilePending(hub);
    await eligibilityEntered;

    // Publish canonical removal marker in the gap during delayed eligibility read
    const key = settingsStore.projectKey('hub', '/tmp/proj');
    await settingsStore.withProjectDispatch(hub, 'hub', '/tmp/proj', () => {
      hub.removingProjects.add(key);
    });
    releaseEligibility();
    await withTimeout(reconcileP, 5000, 'r3-race reconcile');

    // Must NOT retire; same replacement remains pending
    assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'retire'), false);
    const mid = await hub.thread('t-r3-race');
    assert.equal(mid._live_restart.state, 'pending');
    assert.equal(mid._live_restart.phase, 'launching');
    assert.equal(mid._live_restart.replacement_name, savedRepName);

    // Clear the marker and resolve deferred POST -> adopts the exact same replacement identity
    await settingsStore.withProjectDispatch(hub, 'hub', '/tmp/proj', () => {
      hub.removingProjects.delete(key);
    });
    resolveStart();
    res = await withTimeout(restartP, 5000, 'r3-race resume');
  } finally {
    threadsStore.assertPackageMemberStartAllowed = origAssertPackage;
  }

  assert.equal(res.status, 200);
  assert.equal(res.body.state, 'succeeded');
  assert.equal(res.body.replacement, savedRepName);
  assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST' && c.body.thread_id === 't-r3-race').length, 1);
});

for (const phase of ['initial stop', 'stop_pending retry', 'replacement retirement']) {
  for (const admitted of [false, true]) {
    test(`confirmed Archive owns live restart ${phase} while its ${admitted ? 'admitted reply' : 'transport preparation'} is held`, async () => {
      const { hub, machine } = await makeFixture();
      hub.archiveAutoSchedule = false;
      const archive = require('../app/archive-confirmed.js');
      const id = 't1', attemptId = 'archive-restart-test', lead = 'wc-t1-lead', replacement = 'wc-t1-lead-2';
      const retiring = phase === 'replacement retirement';
      const initial = phase === 'initial stop';
      const intent = { attempt_id: attemptId, expected_lead: lead, state: 'pending', stop_dispatched: true,
        phase: retiring ? 'retiring' : 'stop_pending', ...(retiring ? { replacement_name: replacement } : {}) };
      await seedLiveThread(hub, initial ? {} : { _live_restart: intent });
      const route = `/v1/sessions/${retiring ? replacement : lead}/restart`;
      const action = retiring ? 'retire' : 'stop';
      const sends = () => machine.calls.filter(call => call.route === route && call.body?.action === action);
      const prepare = hub.client.prepareCall.bind(hub.client);
      let announce, release;
      const blocked = new Promise(resolve => { announce = resolve; });
      const proceed = new Promise(resolve => { release = resolve; });
      hub.client.prepareCall = async (machineName, path, method, body) => {
        const send = await prepare(machineName, path, method, body);
        if (path !== route || body?.action !== action) return send;
        if (!admitted) { announce(); await proceed; return send; }
        return async () => { const result = await send(); announce(); await proceed; return result; };
      };
      const restarting = initial
        ? api(hub, 'POST', `/threads/${id}/restart`, { expected_lead: lead, attempt_id: attemptId })
        : liveRestart.reconcileThread(hub, id);
      try {
        await withTimeout(blocked, 5000, phase);
        const before = await hub.thread(id);
        if (initial) assert.equal(before._live_restart.stop_dispatched, admitted);
        const accepted = await withTimeout(api(hub, 'POST', `/threads/${id}/archive-confirmed`, {
          confirmation_id: 'archive-restart-hold', incarnation: archive.incarnationOf(before),
        }), 2500, 'Archive commits while restart transport is held');
        assert.equal(accepted.status, 202, JSON.stringify(accepted.body));
        const archived = await hub.thread(id);
        assert.equal(archived._live_restart.state, 'failed');
        assert.equal(archived._live_restart.error, 'Thread archived');
        assert.deepEqual(archived._archive_operation.cleanup_dispatches.map(({ action, target, attempt }) => ({ action, target, attempt })),
          admitted ? [{ action, target: retiring ? replacement : lead, attempt: attemptId }] : []);
        release();
        await restarting;
        const after = await hub.thread(id);
        assert.equal(after._archive_operation.operation_id, archived._archive_operation.operation_id);
        assert.equal(after._live_restart.error, 'Thread archived');
        assert.equal(after._live_restart_history.filter(entry => entry.attempt_id === attemptId).length, 1);
        assert.equal(sends().length, Number(admitted));
        if (admitted) assert.ok(after._archive_operation.cleanup_dispatches[0].confirmed_at);
        assert.equal(machine.calls.some(call => call.route === '/v1/sessions' && call.method === 'POST'), false);
      } finally { release(); await restarting; }
    });
  }
}

test('R4: re-observes machine capability and commit gate before first stop after removal pause; dispatched stop recovery keeps identity', async () => {
  const { hub, machine } = await makeFixture();
  const t = await seedLiveThread(hub, { id: 't-r4' });
  t.sessions[0].queue = [
    { id: 'u-r4', text: 'after refusal', source: 'user', at: '2026-01-01T00:00:01Z' },
  ];
  t.queues['wc-t1-lead'] = t.sessions[0].queue;
  await hub.save(t);

  const key = settingsStore.projectKey('hub', '/tmp/proj');
  let statusCalls = 0;
  const origCall = hub.client.call;
  hub.client.call = async (machineName, route, method, body) => {
    const out = await origCall(machineName, route, method, body);
    if (route === '/v1/status' && method === 'GET' && ++statusCalls === 1) {
      hub.removingProjects.add(key);
    }
    return out;
  };

  const res = await api(hub, 'POST', '/threads/t-r4/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r4' });
  hub.client.call = origCall;
  assert.equal(res.status, 200);
  assert.equal(res.body.state, 'pending');
  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'stop'), false);

  // Machine version/capability changes while paused behind removal
  machine.status.version = 'commit-old';
  hub.removingProjects.delete(key);
  await liveRestart.reconcilePending(hub);

  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'stop'), false);
  const after = await hub.thread('t-r4');
  assert.equal(after._live_restart.state, 'failed');
  assert.match(after._live_restart.error, /out of date/i);
  const outgoing = after.sessions.find((s) => s.name === 'wc-t1-lead');
  assert.equal(outgoing.live, true);
  assert.equal(outgoing.status, 'ready');
  assert.equal(outgoing.restart_hold, undefined);
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/submit' && withoutAppTrailer(c.body.text) === 'after refusal'), true);

  // Existing recovery of an already dispatched stop keeps exact identity even if version changed
  await seedLiveThread(hub, {
    id: 't-r4-dispatched',
    _live_restart: {
      attempt_id: 'att-r4-disp',
      expected_lead: 'wc-t1-lead',
      state: 'pending',
      phase: 'stop_pending',
      stop_dispatched: true,
      created_at: new Date().toISOString(),
    },
  });
  machine.status.version = 'commit-1';
  machine.status.live_restart = 0;
  await liveRestart.reconcileThread(hub, 't-r4-dispatched');
  assert.equal(
    machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/restart' && c.body.action === 'stop' && c.body.thread_id === 't-r4-dispatched'),
    true,
  );
});

test('R5: before-dispatch cancellation holds queue when current lead changed or admission lost, and resumes on ordinary refusal when original is current', async () => {
  const { hub, machine } = await makeFixture();

  // Case A: current lead has changed -> no submit to obsolete lead, hold kept
  await seedLiveThread(hub, {
    id: 't-r5a',
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        restart_hold: true,
        created_at: '2026-01-01T00:00:01Z',
        queue: [{ id: 'q-obs', text: 'do not send to obsolete', source: 'user', at: '2026-01-01T00:00:02Z' }],
      },
      {
        name: 'wc-t1-lead-2',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        created_at: '2026-01-01T00:00:03Z',
        queue: [],
      },
    ],
    _live_restart: {
      attempt_id: 'att-r5a',
      expected_lead: 'wc-t1-lead',
      state: 'pending',
      phase: 'stop_intent',
      stop_dispatched: false,
      created_at: new Date().toISOString(),
    },
  });

  await liveRestart.reconcileThread(hub, 't-r5a');
  const afterA = await hub.thread('t-r5a');
  assert.equal(afterA._live_restart.state, 'failed');
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/submit'), false);
  const obsLead = afterA.sessions.find((s) => s.name === 'wc-t1-lead');
  assert.equal(obsLead.restart_hold, undefined);
  assert.equal(obsLead.retain_queue, true);
  assert.equal(obsLead.queue.length, 1);

  // Case B: admission permanently lost (project disconnected) -> no submit, hold kept
  await seedLiveThread(hub, {
    id: 't-r5b',
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        restart_hold: true,
        created_at: '2026-01-01T00:00:01Z',
        queue: [{ id: 'q-disc', text: 'hold on disconnect', source: 'user', at: '2026-01-01T00:00:02Z' }],
      },
    ],
    _live_restart: {
      attempt_id: 'att-r5b',
      expected_lead: 'wc-t1-lead',
      state: 'pending',
      phase: 'stop_intent',
      stop_dispatched: false,
      created_at: new Date().toISOString(),
    },
  });
  await settingsStore.update(hub, (s) => { s.disconnected_projects = [{ machine: 'hub', path: '/tmp/proj' }]; });
  await liveRestart.reconcileThread(hub, 't-r5b');
  const afterB = await hub.thread('t-r5b');
  assert.equal(afterB._live_restart.state, 'failed');
  assert.equal(machine.calls.some((c) => c.route.endsWith('/submit') && withoutAppTrailer(c.body.text) === 'hold on disconnect'), false);
  assert.equal(afterB.sessions[0].restart_hold, undefined);
  assert.equal(afterB.sessions[0].retain_queue, true);
  assert.equal(afterB.sessions[0].queue.length, 1);

  // Case C: ordinary refusal with original lead still current and eligible -> resumes delivery
  await settingsStore.update(hub, (s) => { s.disconnected_projects = []; });
  machine.status.live_restart = 0;
  await seedLiveThread(hub, {
    id: 't-r5c',
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        restart_hold: true,
        created_at: '2026-01-01T00:00:01Z',
        queue: [{ id: 'q-ok', text: 'resume original lead', source: 'user', at: '2026-01-01T00:00:02Z' }],
      },
    ],
    _live_restart: {
      attempt_id: 'att-r5c',
      expected_lead: 'wc-t1-lead',
      state: 'pending',
      phase: 'stop_intent',
      stop_dispatched: false,
      created_at: new Date().toISOString(),
    },
  });
  await liveRestart.reconcileThread(hub, 't-r5c');
  const afterC = await hub.thread('t-r5c');
  assert.equal(afterC._live_restart.state, 'failed');
  assert.equal(afterC.sessions[0].restart_hold, undefined);
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/submit' && withoutAppTrailer(c.body.text) === 'resume original lead'), true);
});

test('R8: before-dispatch cancellation clears restart_hold while retaining queue, preserves Take back, allows absence-based liveness and stopped-lead retry in order', async () => {
  const { hub, machine } = await makeFixture();
  const sessions = require('../app/sessions.js');
  await seedLiveThread(hub, {
    id: 't-r8',
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        restart_hold: true,
        created_at: '2026-01-01T00:00:01Z',
        queue: [
          { id: 'q-r8-1', text: 'first work', source: 'user', at: '2026-01-01T00:00:02Z' },
          { id: 'q-r8-tb', text: 'take me back', source: 'user', at: '2026-01-01T00:00:02.500Z' },
          { id: 'q-r8-2', text: 'second work', source: 'user', at: '2026-01-01T00:00:03Z' },
        ],
      },
      {
        name: 'wc-t1-lead-2',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        created_at: '2026-01-01T00:00:04Z',
        queue: [
          { id: 'q-r8-3', text: 'third work', source: 'user', at: '2026-01-01T00:00:05Z' },
        ],
      },
    ],
    queues: {
      'wc-t1-lead': [
        { id: 'q-r8-1', text: 'first work', source: 'user', at: '2026-01-01T00:00:02Z' },
        { id: 'q-r8-tb', text: 'take me back', source: 'user', at: '2026-01-01T00:00:02.500Z' },
        { id: 'q-r8-2', text: 'second work', source: 'user', at: '2026-01-01T00:00:03Z' },
      ],
      'wc-t1-lead-2': [
        { id: 'q-r8-3', text: 'third work', source: 'user', at: '2026-01-01T00:00:05Z' },
      ],
    },
    _live_restart: {
      attempt_id: 'att-r8',
      expected_lead: 'wc-t1-lead',
      state: 'pending',
      phase: 'stop_intent',
      stop_dispatched: false,
      created_at: new Date().toISOString(),
    },
  });
  machine.sessions.set('wc-t1-lead', { name: 'wc-t1-lead', role: 'lead', thread_id: 't-r8', status: 'ready' });
  machine.sessions.set('wc-t1-lead-2', { name: 'wc-t1-lead-2', role: 'lead', thread_id: 't-r8', status: 'ready' });

  await liveRestart.reconcileThread(hub, 't-r8');
  const settled = await hub.thread('t-r8');
  assert.equal(settled._live_restart.state, 'failed');
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/submit'), false);

  const obsLead = settled.sessions.find((s) => s.name === 'wc-t1-lead');
  assert.equal(obsLead.live, true);
  assert.equal(obsLead.restart_hold, undefined);
  assert.equal(obsLead.retain_queue, true);
  assert.equal(Object.hasOwn(sessions.publicSession(obsLead), 'retain_queue'), false);
  assert.equal(liveRestart.isSendNowBlocked(settled, obsLead), true);

  // Deliver to obsolete lead is blocked, Take back is preserved
  assert.equal(await sessions.deliver(hub, await hub.thread('t-r8'), obsLead), false);
  const takenBack = await sessions.takeBack(hub, await hub.thread('t-r8'), { id: 'q-r8-tb' });
  assert.equal(takenBack.taken_back, true);
  assert.equal(takenBack.text, 'take me back');

  // While still running on machine, pollDead keeps both live
  await sessions.pollDead(hub);
  const stillLive = await hub.thread('t-r8');
  assert.equal(stillLive.sessions.find((s) => s.name === 'wc-t1-lead').live, true);
  assert.equal(stillLive.sessions.find((s) => s.name === 'wc-t1-lead-2').live, true);

  // Both terminals disappear -> pollDead marks both ended, allowing ordinary stopped-lead retry
  machine.sessions.clear();
  await sessions.pollDead(hub);
  const bothDead = await hub.thread('t-r8');
  assert.equal(bothDead.sessions.find((s) => s.name === 'wc-t1-lead').live, false);
  assert.equal(bothDead.sessions.find((s) => s.name === 'wc-t1-lead').status, 'ended');
  assert.equal(bothDead.sessions.find((s) => s.name === 'wc-t1-lead-2').live, false);
  assert.equal(bothDead.sessions.find((s) => s.name === 'wc-t1-lead-2').status, 'ended');

  const retryRes = await api(hub, 'POST', '/threads/t-r8/restart');
  assert.equal(retryRes.status, 201);
  const restarted = await hub.thread('t-r8');
  assert.equal(restarted.worktree, '/tmp/wt/t1');
  const newLead = restarted.sessions.find((s) => s.name === retryRes.body.name);
  assert.ok(newLead);
  assert.deepEqual(
    newLead.queue.filter((e) => e.source === 'user').map((e) => e.text),
    ['first work', 'second work', 'third work'],
  );

  // Also verify retain_queue blocks Send now when the retained lead is the current live lead
  await seedLiveThread(hub, {
    id: 't-r8-sendnow',
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        retain_queue: true,
        created_at: '2026-01-01T00:00:01Z',
        queue: [{ id: 'q-sn', text: 'retained work', source: 'user', at: '2026-01-01T00:00:02Z' }],
      },
    ],
  });
  const snThread = await hub.thread('t-r8-sendnow');
  await assert.rejects(
    () => sessions.sendNow(hub, snThread, '2026-01-01T00:00:02Z'),
    (err) => err.status === 409,
  );
});

test('R9: newer ended lead superseding original between acceptance and first dispatch prevents stop, launch, and outgoing delivery; dispatched stop still reconciles original', async () => {
  const { hub, machine } = await makeFixture();

  // Case A: newer ended lead supersedes original between acceptance (paused behind removal) and first dispatch
  await seedLiveThread(hub, {
    id: 't-r9a',
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        created_at: '2026-01-01T00:00:01Z',
        queue: [{ id: 'q-r9a', text: 'do not deliver', source: 'user', at: '2026-01-01T00:00:02Z' }],
      },
    ],
  });
  const key = settingsStore.projectKey('hub', '/tmp/proj');
  let statusCalls = 0;
  const origCall = hub.client.call;
  hub.client.call = async (machineName, route, method, body) => {
    const out = await origCall(machineName, route, method, body);
    if (route === '/v1/status' && method === 'GET' && ++statusCalls === 1) {
      hub.removingProjects.add(key);
    }
    return out;
  };
  const acceptRes = await api(hub, 'POST', '/threads/t-r9a/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r9a' });
  hub.client.call = origCall;
  assert.equal(acceptRes.status, 200);
  assert.equal(acceptRes.body.state, 'pending');

  // Insert a newer ended lead superseding wc-t1-lead, then clear removal pause
  const midA = await hub.thread('t-r9a');
  midA.sessions.push({
    name: 'wc-t1-lead-2',
    role: 'lead',
    live: false,
    status: 'ended',
    created_at: '2026-01-01T00:00:03Z',
    ended_at: '2026-01-01T00:00:04Z',
    queue: [],
  });
  await hub.save(midA);
  hub.removingProjects.delete(key);

  await liveRestart.reconcilePending(hub);
  const afterA = await hub.thread('t-r9a');
  assert.equal(afterA._live_restart.state, 'failed');
  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'stop' && c.body.thread_id === 't-r9a'), false);
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions' && c.method === 'POST' && c.body.thread_id === 't-r9a'), false);
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/submit'), false);
  assert.equal(afterA.sessions[0].restart_hold, undefined);
  assert.equal(afterA.sessions[0].retain_queue, true);

  // Case B: already dispatched exact stop still reconciles original, then refuses launch due to newer ended lead
  await seedLiveThread(hub, {
    id: 't-r9b',
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        restart_hold: true,
        created_at: '2026-01-01T00:00:01Z',
        queue: [],
      },
      {
        name: 'wc-t1-lead-2',
        role: 'lead',
        live: false,
        status: 'ended',
        created_at: '2026-01-01T00:00:03Z',
        ended_at: '2026-01-01T00:00:04Z',
        queue: [],
      },
    ],
    _live_restart: {
      attempt_id: 'att-r9b',
      expected_lead: 'wc-t1-lead',
      state: 'pending',
      phase: 'stop_pending',
      stop_dispatched: true,
      created_at: new Date().toISOString(),
    },
  });
  await liveRestart.reconcileThread(hub, 't-r9b');
  const afterB = await hub.thread('t-r9b');
  assert.equal(afterB._live_restart.state, 'failed');
  assert.equal(
    machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/restart' && c.body.action === 'stop' && c.body.thread_id === 't-r9b'),
    true,
  );
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions' && c.method === 'POST' && c.body.thread_id === 't-r9b'), false);

  // Case C: during accepted launch phase, reserved replacement is safe, but a different later ended lead prevents launch
  await seedLiveThread(hub, {
    id: 't-r9c',
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        live: false,
        status: 'stopped',
        created_at: '2026-01-01T00:00:01Z',
        queue: [],
      },
      {
        name: 'wc-t1-lead-2',
        role: 'lead',
        live: true,
        status: 'waiting',
        restart_attempt: 'att-r9c',
        restart_hold: true,
        created_at: '2026-01-01T00:00:02Z',
        queue: [],
      },
      {
        name: 'wc-t1-lead-3',
        role: 'lead',
        live: false,
        status: 'ended',
        created_at: '2026-01-01T00:00:03Z',
        ended_at: '2026-01-01T00:00:04Z',
        queue: [],
      },
    ],
    _live_restart: {
      attempt_id: 'att-r9c',
      expected_lead: 'wc-t1-lead',
      replacement_name: 'wc-t1-lead-2',
      state: 'pending',
      phase: 'waiting_slot',
      stop_dispatched: true,
      created_at: new Date().toISOString(),
    },
  });
  await liveRestart.reconcileThread(hub, 't-r9c');
  const afterC = await hub.thread('t-r9c');
  assert.equal(afterC._live_restart.state, 'failed');
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions' && c.method === 'POST' && c.body.thread_id === 't-r9c'), false);
});

test('R10: retry of previously recorded stop keeps reconciliation pending and queue held on 401 and 409 then continues same attempt; direct first-dispatch 401 and 409 settle', async () => {
  const { hub, machine } = await makeFixture();

  // Case A: response loss followed by 401 and 409 identity refusal, then restored confirmation
  await seedLiveThread(hub, {
    id: 't-r10a',
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        created_at: '2026-01-01T00:00:01Z',
        queue: [{ id: 'q-r10a', text: 'deliver to replacement', source: 'user', at: '2026-01-01T00:00:02Z' }],
      },
    ],
  });
  machine.sessions.set('wc-t1-lead', { name: 'wc-t1-lead', role: 'lead', thread_id: 't-r10a', status: 'ready' });
  let stopCall = 0;
  machine.stopHandler = (name) => {
    stopCall += 1;
    if (stopCall === 1) throw Object.assign(new Error('gateway timeout'), { status: 504 });
    if (stopCall === 2) throw Object.assign(new Error('unauthorized'), { status: 401 });
    if (stopCall === 3) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
    machine.sessions.delete(name);
    return { state: 'stopped' };
  };

  const firstRes = await api(hub, 'POST', '/threads/t-r10a/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r10a' });
  assert.equal(firstRes.status, 200);
  assert.equal(firstRes.body.state, 'pending');
  const after1 = await hub.thread('t-r10a');
  assert.equal(after1._live_restart.phase, 'stop_pending');
  assert.equal(after1._live_restart.stop_dispatched, true);
  assert.equal(after1.sessions[0].restart_hold, true);

  // Retry receives 401 -> must stay pending, no launch, no release/submit
  await liveRestart.reconcileThread(hub, 't-r10a');
  const after2 = await hub.thread('t-r10a');
  assert.equal(after2._live_restart.state, 'pending');
  assert.equal(after2._live_restart.phase, 'stop_pending');
  assert.equal(after2.sessions[0].restart_hold, true);
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions' && c.method === 'POST' && c.body.thread_id === 't-r10a'), false);
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/submit'), false);

  // Retry receives 409 identity refusal -> must also stay pending, no launch, no release/submit
  await liveRestart.reconcileThread(hub, 't-r10a');
  const after3 = await hub.thread('t-r10a');
  assert.equal(after3._live_restart.state, 'pending');
  assert.equal(after3._live_restart.phase, 'stop_pending');
  assert.equal(after3.sessions[0].restart_hold, true);
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions' && c.method === 'POST' && c.body.thread_id === 't-r10a'), false);
  assert.equal(machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/submit'), false);

  // Restored exact stopped confirmation -> same attempt continues and succeeds
  await liveRestart.reconcileThread(hub, 't-r10a');
  const after4 = await hub.thread('t-r10a');
  assert.equal(after4._live_restart.state, 'succeeded');
  assert.equal(after4._live_restart.attempt_id, 'att-r10a');
  const rep4 = after4.sessions.find((s) => s.name === after4._live_restart.replacement);
  assert.ok(rep4);
  assert.equal(rep4.queue.some((e) => e.text === 'deliver to replacement'), true);
  assert.equal(after4.sessions.find((s) => s.name === 'wc-t1-lead').queue.length, 0);

  // Case B: direct first dispatch 401 (no earlier unanswered request) settles and resumes eligible original
  await seedLiveThread(hub, {
    id: 't-r10b',
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        created_at: '2026-01-01T00:00:01Z',
        queue: [{ id: 'q-r10b', text: 'resume after direct 401', source: 'user', at: '2026-01-01T00:00:02Z' }],
      },
    ],
  });
  machine.stopHandler = () => {
    throw Object.assign(new Error('unauthorized'), { status: 401 });
  };
  const directRes = await api(hub, 'POST', '/threads/t-r10b/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r10b' });
  assert.equal(directRes.status, 200);
  assert.equal(directRes.body.state, 'failed');
  const afterB = await hub.thread('t-r10b');
  assert.equal(afterB.sessions[0].restart_hold, undefined);
  assert.equal(
    machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/submit' && withoutAppTrailer(c.body.text) === 'resume after direct 401'),
    true,
  );

  // Case C: direct first dispatch 409 explicit refusal (no earlier unanswered request) settles and resumes eligible original
  await seedLiveThread(hub, {
    id: 't-r10c',
    sessions: [
      {
        name: 'wc-t1-lead',
        role: 'lead',
        live: true,
        ready: true,
        status: 'ready',
        turn_ended: true,
        launch_confirmed: true,
        created_at: '2026-01-01T00:00:01Z',
        queue: [{ id: 'q-r10c', text: 'resume after direct 409', source: 'user', at: '2026-01-01T00:00:02Z' }],
      },
    ],
  });
  machine.stopHandler = () => {
    throw Object.assign(new Error('session identity mismatch'), { status: 409 });
  };
  const direct409Res = await api(hub, 'POST', '/threads/t-r10c/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r10c' });
  assert.equal(direct409Res.status, 200);
  assert.equal(direct409Res.body.state, 'failed');
  const afterC = await hub.thread('t-r10c');
  assert.equal(afterC.sessions[0].restart_hold, undefined);
  assert.equal(
    machine.calls.some((c) => c.route === '/v1/sessions/wc-t1-lead/submit' && withoutAppTrailer(c.body.text) === 'resume after direct 409'),
    true,
  );
});

test('R13: inconclusive 401 inspect keeps exact replacement pending with holds and adopts same identity when auth recovers', async () => {
  const { hub, machine } = await makeFixture();
  const t = await seedLiveThread(hub, { id: 't-r13' });
  t.sessions[0].queue = [{ id: 'q-r13', text: 'deliver after auth recovers', source: 'user', at: '2026-01-01T00:00:01Z' }];
  t.queues['wc-t1-lead'] = t.sessions[0].queue;
  await hub.save(t);

  let inspectCalls = 0;
  machine.inspectHandler = (name, body) => {
    inspectCalls++;
    if (inspectCalls === 1) {
      throw Object.assign(new Error('Unauthorized'), { status: 401 });
    }
    const entry = machine.sessions.get(name);
    return { state: 'running', session: structuredClone({ ...entry, restart_attempt: body.restart_attempt }) };
  };

  const res = await api(hub, 'POST', '/threads/t-r13/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r13' });
  assert.equal(res.status, 200);
  assert.equal(res.body.state, 'pending');

  let cur = await hub.thread('t-r13');
  assert.equal(cur._live_restart.state, 'pending');
  assert.equal(cur._live_restart.phase, 'reconciling_launch');
  const repName = cur._live_restart.replacement_name;
  assert.equal(machine.sessions.has(repName), true);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'retire'), false);
  assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').length, 1);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/submit')), false);
  assert.equal(liveRestart.heldQueueTarget(cur)?.queue?.some((e) => e.id === 'q-r13'), true);

  // Delivery, archive, and competing restart holds remain enforced while inspection is unavailable
  const competing = await api(hub, 'POST', '/threads/t-r13/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r13-other' });
  assert.equal(competing.status, 409);
  const archiveBlocked = await api(hub, 'POST', '/threads/t-r13/archive', {});
  assert.equal(archiveBlocked.status, 409);

  // Next authenticated inspect adopts the exact same identity without resending POST /v1/sessions
  await liveRestart.reconcilePending(hub);
  cur = await hub.thread('t-r13');
  assert.equal(liveRestart.latestOutcome(cur).state, 'succeeded');
  assert.equal(liveRestart.latestOutcome(cur).replacement, repName);
  assert.equal(machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').length, 1);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'retire'), false);
  assert.equal(
    machine.calls.some((c) => c.route === `/v1/sessions/${repName}/submit` && c.body.restart_context === true),
    true,
  );
  const adoptedR13 = cur.sessions.find((s) => s.name === repName);
  assert.equal(adoptedR13.restart_hold, undefined);
  assert.equal(adoptedR13.queue.some((e) => e.id === 'q-r13'), true);

  // Exact 409 identity refusal on inspect still retires without adopting
  await seedLiveThread(hub, { id: 't-r13-409' });
  let retired409 = false;
  machine.inspectHandler = () => {
    throw Object.assign(new Error('session identity mismatch'), { status: 409 });
  };
  machine.retireHandler = () => {
    retired409 = true;
    return { state: 'retired' };
  };
  const conflictRes = await api(hub, 'POST', '/threads/t-r13-409/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r13-409' });
  assert.equal(conflictRes.status, 200);
  assert.equal(conflictRes.body.state, 'failed');
  assert.equal(conflictRes.body.recovery, true);
  assert.equal(retired409, true);
});

test('R14: global bypass/unrestricted permissions launch cleanly, retire stale legacy sandboxed launches, and keep provider-scoped checks', async () => {
  assert.equal(connectors.byProvider('gpt').settings.permissionMode, 'codex_mode');
  assert.equal(connectors.byProvider('claude').settings.permissionMode, 'permission_mode');

  // Case A: Codex launch uses global bypass/unrestricted defaults and adopts cleanly
  {
    const { hub, machine } = await makeFixture();
    await settingsStore.update(hub, (s) => {
      s.lead_order = ['gpt', 'any'];
    });
    const t = await seedLiveThread(hub, { id: 't-r14a', provider: 'gpt', cli: 'codex' });
    t.sessions[0].queue = [{ id: 'q-r14a', text: 'deliver unrestricted codex', source: 'user', at: '2026-01-01T00:00:01Z' }];
    t.queues['wc-t1-lead'] = t.sessions[0].queue;
    await hub.save(t);

    const res = await api(hub, 'POST', '/threads/t-r14a/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r14a' });
    assert.equal(res.body.state, 'succeeded');
    assert.equal(res.body.replacement, 'wc-t-r14a-lead');
    const startBody = machine.calls.find((c) => c.route === '/v1/sessions' && c.method === 'POST').body;
    assert.equal(startBody.cli, 'codex');
    assert.equal(startBody.permission_mode, 'bypass');
    assert.equal(startBody.codex_mode, 'unrestricted');
    assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'retire'), false);
    const adoptedR14a = (await hub.thread('t-r14a')).sessions.find((s) => s.name === 'wc-t-r14a-lead');
    assert.equal(adoptedR14a.restart_hold, undefined);
    assert.equal(adoptedR14a.queue.some((e) => e.restart_context === true), true);
    assert.equal(adoptedR14a.queue.some((e) => e.id === 'q-r14a'), true);
  }

  // Case B: stale persisted pending Codex launch with old sandboxed mode retires on reconciliation
  {
    const { hub, machine } = await makeFixture();
    const now = new Date().toISOString();
    await hub.save({
      id: 't-r14b',
      title: 'Stale Sandboxed Pending Codex',
      machine: 'hub',
      project: '/tmp/proj',
      worktree: '/tmp/wt/t-r14b',
      branch: 'wc/t-r14b',
      default_branch: 'main',
      provider: 'gpt',
      cli: 'codex',
      created_at: now,
      user_at: now,
      cards: [],
      pinned: {},
      sent: [],
      queues: {
        'wc-t-r14b-lead': [{ id: 'q-r14b', text: 'must not deliver', source: 'user', at: now }],
      },
      sessions: [
        { name: 'wc-t1-lead', role: 'lead', cli: 'codex', provider: 'gpt', account: 'default-gpt', status: 'stopped', live: false, created_at: now, ended_at: now, queue: [] },
        { name: 'wc-t-r14b-lead', role: 'lead', token: 'rep-tok-r14b', attempt_id: 'att-r14b', restart_attempt: 'att-r14b', restart_hold: true, cli: 'codex', provider: 'gpt', account: 'default-gpt', model: 'gpt-5.4', status: 'starting', live: true, created_at: now, queue: [{ id: 'q-r14b', text: 'must not deliver', source: 'user', at: now }] },
      ],
      _live_restart: {
        attempt_id: 'att-r14b', expected_lead: 'wc-t1-lead', state: 'pending', phase: 'reconciling_launch',
        stop_dispatched: true, launch_dispatched: true, replacement_name: 'wc-t-r14b-lead', replacement_token: 'rep-tok-r14b',
        placement: { provider: 'gpt', account: 'default-gpt', cli: 'codex', model: 'gpt-5.4', effort: 'high' },
        launch_permissions: { permission_mode: 'bypass', codex_mode: 'sandboxed' },
      },
    });
    machine.sessions.set('wc-t-r14b-lead', {
      name: 'wc-t-r14b-lead', role: 'lead', thread_id: 't-r14b', restart_attempt: 'att-r14b',
      cli: 'codex', account: 'default-gpt', model: 'gpt-5.4', status: 'ready', worktree: '/tmp/wt/t-r14b',
    });

    await liveRestart.reconcilePending(hub);
    const cur = await hub.thread('t-r14b');
    assert.equal(liveRestart.latestOutcome(cur).state, 'failed');
    assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'retire'), true);
    assert.equal(machine.calls.some((c) => c.route.endsWith('/submit')), false);
  }

  // Case C: saved pending Codex operation with matching codex_mode adopts even if unrelated permission_mode differs
  {
    const { hub, machine } = await makeFixture();
    const now = new Date().toISOString();
    await hub.save({
      id: 't-r14d',
      title: 'Legacy Pending Codex',
      machine: 'hub',
      project: '/tmp/proj',
      worktree: '/tmp/wt/t-r14d',
      branch: 'wc/t-r14d',
      default_branch: 'main',
      provider: 'gpt',
      cli: 'codex',
      created_at: now,
      user_at: now,
      cards: [],
      pinned: {},
      sent: [],
      queues: {
        'wc-t-r14d-lead': [{ id: 'q-r14d', text: 'legacy pending item', source: 'user', at: now }],
      },
      sessions: [
        {
          name: 'wc-t1-lead',
          role: 'lead',
          cli: 'codex',
          provider: 'gpt',
          account: 'default-gpt',
          status: 'stopped',
          live: false,
          created_at: now,
          ended_at: now,
          queue: [],
        },
        {
          name: 'wc-t-r14d-lead',
          role: 'lead',
          token: 'rep-tok-r14d',
          attempt_id: 'att-r14d',
          restart_attempt: 'att-r14d',
          restart_hold: true,
          cli: 'codex',
          provider: 'gpt',
          account: 'default-gpt',
          model: 'gpt-5.4',
          status: 'starting',
          live: true,
          created_at: now,
          queue: [{ id: 'q-r14d', text: 'legacy pending item', source: 'user', at: now }],
        },
      ],
      _live_restart: {
        attempt_id: 'att-r14d',
        expected_lead: 'wc-t1-lead',
        state: 'pending',
        phase: 'reconciling_launch',
        stop_dispatched: true,
        launch_dispatched: true,
        replacement_name: 'wc-t-r14d-lead',
        replacement_token: 'rep-tok-r14d',
        placement: {
          provider: 'gpt',
          account: 'default-gpt',
          cli: 'codex',
          model: 'gpt-5.4',
          effort: 'high',
        },
        launch_permissions: {
          permission_mode: 'auto',
          codex_mode: 'unrestricted',
        },
      },
    });
    machine.sessions.set('wc-t-r14d-lead', {
      name: 'wc-t-r14d-lead',
      role: 'lead',
      thread_id: 't-r14d',
      restart_attempt: 'att-r14d',
      cli: 'codex',
      account: 'default-gpt',
      model: 'gpt-5.4',
      status: 'ready',
      worktree: '/tmp/wt/t-r14d',
    });

    await liveRestart.reconcilePending(hub);
    const cur = await hub.thread('t-r14d');
    assert.equal(liveRestart.latestOutcome(cur).state, 'succeeded');
    assert.equal(liveRestart.latestOutcome(cur).replacement, 'wc-t-r14d-lead');
    assert.equal(machine.calls.some((c) => c.route.endsWith('/restart') && c.body.action === 'retire'), false);
    const adoptedR14d = cur.sessions.find((s) => s.name === 'wc-t-r14d-lead');
    assert.equal(adoptedR14d.restart_hold, undefined);
    assert.equal(adoptedR14d.queue.some((e) => e.id === 'q-r14d'), true);
  }
});

test('R17: GET /agents exposes public restart_history for superseded first attempt without leaking internals', async () => {
  const { hub, machine } = await makeFixture({ codeVersion: 'v1', liveRestartCap: 1 });
  await seedLiveThread(hub, { id: 't1' });

  // First restart settles successfully (lead -> wc-t1-lead-2)
  const first = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: 'wc-t1-lead', attempt_id: 'att-r17-1' });
  assert.equal(first.status, 200);
  assert.equal(first.body.state, 'succeeded');
  const firstReplacement = first.body.replacement;

  // Make replacement eligible for a second restart
  const mid = await hub.thread('t1');
  const rep = mid.sessions.find((s) => s.name === firstReplacement);
  rep.launch_confirmed = true;
  rep.ready = true;
  await hub.save(mid);

  // Second restart supersedes latestOutcome
  const second = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: firstReplacement, attempt_id: 'att-r17-2' });
  assert.equal(second.status, 200);
  assert.equal(second.body.state, 'succeeded');

  const agentsRes = await api(hub, 'GET', '/agents');
  assert.equal(agentsRes.status, 200);
  const row = agentsRes.body.leads.find((l) => l.thread_id === 't1');
  assert.equal(row.restart.attempt_id, 'att-r17-2');
  assert.equal(row.restart.state, 'succeeded');
  const hist1 = row.restart_history.find((h) => h.attempt_id === 'att-r17-1');
  assert.deepEqual(hist1, {
    attempt_id: 'att-r17-1',
    expected_lead: 'wc-t1-lead',
    state: 'succeeded',
    replacement: firstReplacement,
  });
  for (const item of row.restart_history) {
    for (const k of Object.keys(item)) {
      assert.ok(['attempt_id', 'expected_lead', 'state', 'replacement', 'error', 'recovery'].includes(k), `unexpected key ${k}`);
    }
  }
  assert.equal(machine.calls.filter((c) => c.route.endsWith('/restart') && c.body.action === 'stop').length, 2);
});


test('catalog miss rejects restart before stopping the source lead', async () => {
  const Module = require('node:module');
  const originalLoad = Module._load;
  Module._load = function(request, parent, isMain) {
    if (request === './agy-admission.js' && parent?.filename.endsWith('/live-restart.js')) {
      const { createAntigravityAdmission } = originalLoad.call(this, request, parent, isMain);
      return { resolveAntigravityAdmission: createAntigravityAdmission({
        loadSettings: async () => ({}),
        loadModels: async () => ({ gemini: { heavy: { model: 'gemini-new', effort: 'high' } } }),
        machineAccounts: async () => ({ hub: { reachable: true, status: { version: 'commit-1' } } }),
        outOfDate: async () => false,
        requestModelCatalog: async hub => hub.call('hub', '/v1/model-catalog', 'POST', { account: 'default-gemini', cli: 'agy', dir: null }),
      }) };
    }
    return originalLoad.call(this, request, parent, isMain);
  };
  const originalModels = settingsStore.models;
  settingsStore.models = async () => ({ agy_visible: [] });
  try {
    const { hub, machine } = await makeFixture();
    const thread = await seedLiveThread(hub);
    Object.assign(thread, { provider: 'gemini', cli: 'agy' });
    Object.assign(thread.sessions[0], { provider: 'gemini', cli: 'agy', account: 'default-gemini', model: 'gemini-old' });
    await hub.save(thread);
    machine.catalogHandler = async () => ({ state: 'known', models: [] });
    const response = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: thread.sessions[0].name, attempt_id: 'catalog-miss' });
    assert.equal(response.status, 409);
    assert.match(response.body.error, /gemini-new.*unavailable/);
    assert.equal(machine.calls.some(call => call.route.endsWith('/restart') && call.body?.action === 'stop'), false);
    assert.equal((await hub.thread(thread.id)).sessions[0].live, true);
  } finally { Module._load = originalLoad; settingsStore.models = originalModels; }
});


test('admitted replacement wins retirement race and is reconciled without another start', async () => {
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub);
  Object.assign(thread, { provider: 'gemini', cli: 'agy' });
  Object.assign(thread.sessions[0], { live: false, status: 'stopped' });
  const name = 'wc-t1-lead-2', attempt = 'admission-wins', model = 'gemini-old';
  thread.sessions.push({ name, role: 'lead', token: 'replacement-token', attempt_id: attempt, restart_attempt: attempt, restart_hold: true, cli: 'agy', provider: 'gemini', account: 'default-gemini', model, status: 'starting', live: true, created_at: new Date().toISOString(), queue: [] });
  thread._live_restart = { attempt_id: attempt, expected_lead: thread.sessions[0].name, state: 'pending', phase: 'reconciling_launch', stop_dispatched: true, launch_dispatched: true, quota_pool: 'gemini', replacement_name: name, replacement_token: 'replacement-token', placement: { provider: 'gemini', account: 'default-gemini', cli: 'agy', model, effort: 'high' }, launch_permissions: { permission_mode: 'auto', codex_mode: 'sandboxed' } };
  await hub.save(thread);
  machine.inspectHandler = async () => ({ state: 'absent' });
  let releasePost, enteredPost;
  const entered = new Promise(resolve => { enteredPost = resolve; });
  machine.startHandler = async body => {
    enteredPost();
    await new Promise(resolve => { releasePost = resolve; });
    return { name: body.name, role: body.role, thread_id: body.thread_id, restart_attempt: body.restart_attempt, cli: body.cli, account: body.account.id, model: body.model, status: 'ready', worktree: thread.worktree };
  };
  // The original POST is already in flight when the lookup reports absent.  Let it win
  // admission while the safe-retirement call is resolving, just as the machine serializes it.
  const originalPost = hub.client.call('hub', '/v1/sessions', 'POST', { name, role: 'lead', thread_id: thread.id, attempt_id: attempt, restart_attempt: attempt, cli: 'agy', account: { id: 'default-gemini', dir: null }, model });
  await entered;
  machine.unadmittedHandler = async body => {
    assert.deepEqual(body, { name, thread_id: thread.id, attempt_id: attempt });
    releasePost();
    const session = await originalPost;
    return { state: 'admitted', session };
  };
  const result = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: thread.sessions[0].name, attempt_id: attempt });
  assert.equal(result.body.state, 'succeeded');
  assert.equal(result.body.replacement, name);
  assert.equal(machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST').length, 1);
  assert.equal(machine.calls.some(call => call.route.endsWith('/restart') && call.body?.action === 'retire'), false);
  assert.equal((await hub.thread(thread.id)).sessions.find(item => item.name === name).live, true);
});

test('retired unadmitted replacement allocates a fresh identity and waits in the original pool', async () => {
  const sessions = require('../app/sessions.js');
  const originalPrepare = sessions.preparePlacement;
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub);
  Object.assign(thread, { provider: 'gemini', cli: 'agy' });
  Object.assign(thread.sessions[0], { live: false, status: 'stopped' });
  const oldName = 'wc-t1-lead-2', attempt = 'retired-wins';
  thread.sessions.push({ name: oldName, role: 'lead', token: 'old-token', attempt_id: attempt, restart_attempt: attempt, restart_hold: true, cli: 'agy', provider: 'gemini', account: 'default-gemini', model: 'gemini-old', status: 'starting', live: true, created_at: new Date().toISOString(), queue: [] });
  thread._live_restart = { attempt_id: attempt, expected_lead: thread.sessions[0].name, state: 'pending', phase: 'reconciling_launch', stop_dispatched: true, launch_dispatched: true, quota_pool: 'gemini', replacement_name: oldName, replacement_token: 'old-token', placement: { provider: 'gemini', account: 'default-gemini', cli: 'agy', model: 'gemini-old' }, launch_permissions: { permission_mode: 'auto', codex_mode: 'sandboxed' } };
  await hub.save(thread);
  machine.inspectHandler = async () => ({ state: 'absent' });
  machine.unadmittedHandler = async () => ({ state: 'retired' });
  const first = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: thread.sessions[0].name, attempt_id: attempt });
  assert.equal(first.body.state, 'pending');
  let seen;
  sessions.preparePlacement = async (_hub, _thread, _role, input) => {
    seen = input;
    return { wait: { provider: 'gemini', reason: 'quota unavailable', until: new Date(Date.now() + 60000).toISOString() }, selection: { wait: { provider: 'gemini', reason: 'quota unavailable', until: new Date(Date.now() + 60000).toISOString() } } };
  };
  try {
    await liveRestart.reconcilePending(hub);
    const saved = await hub.thread(thread.id);
    assert.equal(saved.sessions.find(item => item.name === oldName).retired_unadmitted, true);
    assert.equal(seen.quota_pool, 'gemini');
    assert.notEqual(seen._waiting.name, oldName);
    assert.equal(machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST').length, 0);
  } finally { sessions.preparePlacement = originalPrepare; }
});

test('Antigravity session limit forwards bound evidence without inventing a generation', async () => {
  const usage = require('../app/usage.js');
  const original = usage.recordPoolEvent;
  const observed = [];
  usage.recordPoolEvent = async (_hub, event) => { observed.push(event); return { recorded: false, conflict: true, refresh_requested: true, reason: 'model mismatch' }; };
  try {
    const { hub } = await makeFixture();
    const thread = await seedLiveThread(hub);
    Object.assign(thread.sessions[0], { provider: 'gemini', cli: 'agy', account: 'default-gemini', quota_pool: 'third-party', model: 'claude-old', pane_generation: 4 });
    await hub.save(thread);
    await hub.event({ thread_id: thread.id, session: thread.sessions[0].name, type: 'limit-hit', delivery_id: 'split-limit-1', model_evidence: { account: 'default-gemini', generation: 4, model: 'gemini-new' } });
    assert.equal(observed.length, 1);
    assert.equal(observed[0].quota_pool, 'third-party'); assert.equal(observed[0].model, 'claude-old');
    assert.equal(observed[0].actual_model, 'gemini-new'); assert.equal(observed[0].sign_in_generation, undefined);
    assert.equal(observed[0].retry_hold, true);
    assert.match((await hub.thread(thread.id)).sessions[0].quota_attribution_error, /model mismatch.*not attributed/);
  } finally { usage.recordPoolEvent = original; }
});

// Ordinary split starts. Bodies are compared as they travel and persist: after JSON.
const wire = (value) => JSON.parse(JSON.stringify(value));

async function splitStartFixture(t) {
  const balancer = require('../app/balancer.js'), admission = require('../app/agy-admission.js');
  const originalChoose = balancer.choose, originalAdmission = admission.resolveAntigravityAdmission;
  t.after(() => { balancer.choose = originalChoose; admission.resolveAntigravityAdmission = originalAdmission; });
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub);
  const state = { pin: 'gemini-old', chosen: [] };
  balancer.choose = async (_hub, _thread, _role, _tier, input) => {
    state.chosen.push({ ...input, pin: state.pin });
    return { provider: 'gemini', account: { id: 'default-gemini' }, slot: 'standard', quota_pool: 'gemini', model: state.pin, effort: 'high' };
  };
  admission.resolveAntigravityAdmission = async (_hub, input) => ({ ok: true, quota_pool: input.quota_pool, model: input.model, effort: input.effort, sign_in_generation: 'gen-a' });
  const posts = () => machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST').map(call => call.body);
  const retirements = () => machine.calls.filter(call => call.route === '/v1/sessions/retire-if-unadmitted').map(call => call.body);
  const request = { calling_session: thread.sessions[0].name, action: 'start', role: 'mapper', attempt_id: 'split-start', quota_pool: 'gemini', brief: 'work' };
  const saved = async () => (await hub.thread(thread.id)).sessions.find(item => item.attempt_id === 'split-start');
  // The first start loses both replies, so it is frozen and left open.
  const loseFirst = (count = 2) => {
    let lost = 0;
    machine.startHandler = async body => {
      if (lost++ < count) throw new Error('lost start reply');
      return { name: body.name, role: body.role, thread_id: body.thread_id, attempt_id: body.attempt_id, cli: body.cli, account: body.account.id, model: body.model, status: 'ready' };
    };
  };
  return { hub, machine, thread, state, posts, retirements, request, saved, loseFirst };
}

test('a durable quota observation arriving after placement fences the exact machine start only', async (t) => {
  const f = await splitStartFixture(t);
  const quotaPending = require('../app/quota-pending.js');
  const balancer = require('../app/balancer.js');
  balancer.choose = async (_hub, _thread, _role, _tier, input) => ({
    provider: 'gemini', account: { id: 'default-gemini' }, slot: 'standard', quota_pool: input.quota_pool,
    model: input.quota_pool === 'third-party' ? 'claude-old' : 'gemini-old', effort: 'high',
  });
  const save = f.hub.save.bind(f.hub);
  let injected = false;
  t.mock.method(f.hub, 'save', async (thread, options) => {
    const stored = await save(thread, options);
    if (!injected && thread.sessions.some(session => session.attempt_id === 'split-start' && session.unanswered_start)) {
      injected = true;
      const source = require('../app/threads.js').emptyThread({ project: '/tmp/quota-race-source' });
      const at = Date.now();
      quotaPending.save(source, {
        id: 'concurrent-limit', canonical_machine: 'hub', machine: 'hub', account: 'default-gemini',
        quota_pool: 'third-party', sign_in_generation: 'gen-a',
        at: new Date(at).toISOString(), limited_until: new Date(at + 3600_000).toISOString(),
      });
      await save(source);
      assert.equal(Object.hasOwn(require('../app/polling.js').projectThread(source), 'pending_quota'), false);
    }
    return stored;
  });
  await assert.rejects(f.hub.sessionRequest({ ...f.request, quota_pool: 'third-party' }), /did not answer/);
  assert.equal(injected, true);
  assert.equal((await f.saved()).status, 'waiting');
  assert.equal(f.posts().length, 0);
  const unrelated = await f.hub.sessionRequest({ ...f.request, attempt_id: 'other-pool' });
  assert.equal(unrelated.session.quota_pool, 'gemini');
  assert.deepEqual(f.posts().map(body => body.attempt_id), ['other-pool']);
});

test('a lost split start is frozen before its first POST and repeated exactly while unchanged', async (t) => {
  const f = await splitStartFixture(t);
  let frozenAtPost = null;
  f.loseFirst();
  const lose = f.machine.startHandler;
  f.machine.startHandler = async body => {
    frozenAtPost ||= (await f.saved())?.unanswered_start;
    return lose(body);
  };
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const frozen = (await f.saved()).unanswered_start;
  assert.ok(frozenAtPost, 'the dispatch is saved before the first POST');
  assert.deepEqual(wire(frozenAtPost.body), wire(f.posts()[0]));
  assert.deepEqual(wire(frozen.body), wire(f.posts()[0]));
  assert.equal(frozen.machine, 'hub');
  assert.deepEqual({ account: frozen.body.account.id, quota_pool: frozen.body.quota_pool, model: frozen.body.model, effort: frozen.body.effort, generation: frozen.body.sign_in_generation, attempt: frozen.body.attempt_id },
    { account: 'default-gemini', quota_pool: 'gemini', model: 'gemini-old', effort: 'high', generation: 'gen-a', attempt: 'split-start' });
  assert.equal((await f.saved()).status, 'waiting');
  const replay = await f.hub.sessionRequest(f.request);
  assert.equal(replay.duplicate, true);
  assert.equal(replay.session.model, 'gemini-old');
  assert.equal(replay.session.quota_pool, 'gemini');
  assert.equal(replay.session.status, 'ready');
  assert.equal(f.posts().length, 3);
  for (const body of f.posts()) assert.deepEqual(wire(body), wire(frozen.body));
  assert.equal(f.retirements().length, 0);
  assert.equal((await f.hub.thread(f.thread.id)).sessions.filter(item => item.attempt_id === 'split-start').length, 1);
});

test('a changed split pin retires the exact dispatch, then places again under a new dispatch ID', async (t) => {
  const f = await splitStartFixture(t);
  f.loseFirst();
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const before = await f.saved();
  const thread = await f.hub.thread(f.thread.id);
  thread.sessions.find(item => item.attempt_id === 'split-start').queue = [{ id: 'q1', text: 'kept input' }];
  await f.hub.save(thread);
  f.state.pin = 'gemini-new';
  f.machine.unadmittedHandler = async body => {
    assert.deepEqual(body, { name: before.name, thread_id: f.thread.id, attempt_id: 'split-start' });
    // A pin change during retirement is what the fresh placement must see.
    f.state.pin = 'gemini-after';
    return { state: 'retired' };
  };
  const replay = await f.hub.sessionRequest(f.request);
  const posts = f.posts();
  assert.equal(posts.length, 3);
  assert.equal(f.retirements().length, 1);
  assert.equal(posts[2].name, before.name);
  assert.notEqual(posts[2].attempt_id, 'split-start');
  assert.equal(posts[2].model, 'gemini-after');
  assert.equal(posts[2].token, posts[0].token);
  const after = await f.saved();
  assert.equal(replay.session.model, 'gemini-after');
  assert.equal(after.attempt_id, 'split-start');
  assert.equal(after.started_by, f.thread.sessions[0].name);
  assert.deepEqual(after.retired_dispatches.map(item => item.attempt_id), ['split-start']);
  assert.equal(after.dispatch_attempt_id, posts[2].attempt_id);
  assert.deepEqual(after.queue.map(item => item.id), ['q1']);
  assert.equal(after.unanswered_start, undefined);
  assert.equal(replay.session.dispatch_attempt_id, undefined, 'dispatch IDs stay private');
  assert.equal((await f.hub.thread(f.thread.id)).sessions.filter(item => item.attempt_id === 'split-start').length, 1);
});

test('an admitted original split start is adopted with no replacement POST', async (t) => {
  const f = await splitStartFixture(t);
  f.loseFirst();
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const before = await f.saved();
  f.state.pin = 'gemini-new';
  f.machine.unadmittedHandler = async body => ({ state: 'admitted', session: { name: body.name, attempt_id: body.attempt_id, thread_id: body.thread_id, role: 'mapper', cli: 'agy', account: 'default-gemini', model: 'gemini-old', status: 'ready' } });
  const replay = await f.hub.sessionRequest(f.request);
  assert.equal(replay.session.model, 'gemini-old');
  assert.equal(replay.session.status, 'ready');
  assert.equal(f.posts().length, 2);
  assert.equal(f.retirements().length, 1);
  const after = await f.saved();
  assert.equal(after.name, before.name);
  assert.equal(after.dispatch_attempt_id, undefined);
  assert.equal(after.unanswered_start, undefined);
});

test('a lost retirement reply keeps the old split request and sends nothing new', async (t) => {
  const f = await splitStartFixture(t);
  f.loseFirst();
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const frozen = (await f.saved()).unanswered_start;
  f.state.pin = 'gemini-new';
  f.machine.unadmittedHandler = async () => { throw new Error('socket hang up'); };
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const after = await f.saved();
  assert.deepEqual(wire(after.unanswered_start), wire(frozen));
  assert.equal(after.dispatch_attempt_id, undefined);
  assert.equal(after.status, 'waiting');
  assert.equal(f.posts().length, 2);
  // A retirement with no receipt is no answer either.
  f.machine.unadmittedHandler = async () => ({ state: 'pending' });
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  assert.deepEqual(wire((await f.saved()).unanswered_start.body), wire(frozen.body));
  assert.equal(f.posts().length, 2);
});

test('a definite 409 at first admission retires the split dispatch before its replacement', async (t) => {
  const f = await splitStartFixture(t);
  let refused = false;
  f.machine.startHandler = async body => {
    if (!refused) { refused = true; throw Object.assign(new Error('Antigravity sign-in generation is stale'), { status: 409 }); }
    return { name: body.name, role: body.role, thread_id: body.thread_id, attempt_id: body.attempt_id, cli: body.cli, account: body.account.id, model: body.model, status: 'ready' };
  };
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const held = await f.saved();
  assert.match(held.unanswered_start.refused, /stale/);
  assert.equal(held.live, true);
  f.machine.unadmittedHandler = async () => ({ state: 'retired' });
  const replay = await f.hub.sessionRequest(f.request);
  assert.equal(replay.session.status, 'ready');
  const posts = f.posts();
  assert.equal(posts.length, 2);
  assert.equal(posts[0].attempt_id, 'split-start');
  assert.notEqual(posts[1].attempt_id, 'split-start');
  assert.equal(f.retirements().length, 1);
});

test('the waiting retry reconciles a split start that has no caller attempt', async (t) => {
  const f = await splitStartFixture(t);
  const { startSession, retryWaiting } = require('../app/sessions.js');
  f.loseFirst();
  const thread = await f.hub.thread(f.thread.id);
  const waiting = await startSession(f.hub, thread, { role: 'mapper', quota_pool: 'gemini', brief: 'work', started_by: thread.sessions[0].name });
  assert.equal(waiting.status, 'waiting');
  assert.equal(waiting.attempt_id, null);
  const dispatch = f.posts()[0].attempt_id;
  assert.match(dispatch, /^[0-9a-f-]{36}$/);
  // A repeat that is lost again leaves it waiting rather than failing a start with no caller.
  f.loseFirst(2);
  const again = await f.hub.thread(f.thread.id);
  const held = again.sessions.find(item => item.name === waiting.name);
  const still = await startSession(f.hub, again, { ...held.pending_start, _waiting: held });
  assert.equal(still.status, 'waiting');
  assert.equal(still.live, true);
  assert.ok(still.unanswered_start);
  await retryWaiting(f.hub);
  const after = (await f.hub.thread(f.thread.id)).sessions.find(item => item.name === waiting.name);
  assert.equal(after.status, 'ready');
  assert.equal(f.posts().length, 5);
  for (const body of f.posts()) assert.deepEqual(wire(body), wire(f.posts()[0]));
  assert.equal(after.attempt_id, null);
});

test('split start requests keep explicit pools apart from legacy CLI requests', async (t) => {
  const f = await splitStartFixture(t);
  const caller = f.thread.sessions[0].name;
  for (const conflict of [{ cli: 'codex' }, { provider: 'claude' }, { not_provider: 'gemini' }]) {
    const response = await f.hub.sessionRequest({ ...f.request, attempt_id: `conflict-${Object.keys(conflict)[0]}`, ...conflict }).catch(error => error);
    assert.equal(response.status, 400, JSON.stringify(conflict));
  }
  await assert.rejects(f.hub.sessionRequest({ ...f.request, attempt_id: 'bad-pool', quota_pool: 'everything' }), error => error.status === 400);
  assert.equal(f.state.chosen.length, 0, 'conflicts are refused before placement');
  // The old CLI selects the transport and leaves the pool to legacy placement.
  await f.hub.sessionRequest({ calling_session: caller, action: 'start', role: 'mapper', attempt_id: 'legacy', cli: 'agy', brief: 'work' });
  assert.equal(f.state.chosen.at(-1).quota_pool, undefined);
  assert.equal(f.state.chosen.at(-1).cli, 'agy');
  await f.hub.sessionRequest({ ...f.request, attempt_id: 'explicit', cli: 'agy' });
  assert.equal(f.state.chosen.at(-1).quota_pool, 'gemini');
  assert.equal(f.state.chosen.at(-1).cli, 'agy');
});

// Spec 5: a saved split dispatch meets the same-commit gate on its own target before any
// replay, retirement or replacement. The status shapes are the machine's own.
test('a lost split start sends nothing while its target runs another commit, then repeats the saved dispatch', async (t) => {
  const f = await splitStartFixture(t);
  f.loseFirst();
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const frozen = (await f.saved()).unanswered_start;
  f.machine.status.version = 'other-commit';
  // A changed pin would retire and replace; on another commit neither happens.
  f.state.pin = 'gemini-new';
  const chosenBefore = f.state.chosen.length;
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  let held = await f.saved();
  assert.match(held.error, /machine service out of date/);
  assert.equal(held.status, 'waiting');
  assert.deepEqual(wire(held.unanswered_start), wire(frozen));
  assert.equal(f.posts().length, 2, 'no new POST while versions differ');
  assert.equal(f.retirements().length, 0);
  assert.equal(f.state.chosen.length, chosenBefore, 'no fresh placement is tried');

  f.machine.status.version = 'commit-1';
  f.state.pin = 'gemini-old';
  const replay = await f.hub.sessionRequest(f.request);
  assert.equal(replay.session.status, 'ready');
  assert.equal(replay.session.model, 'gemini-old');
  assert.equal(f.posts().length, 3);
  assert.deepEqual(wire(f.posts()[2]), wire(frozen.body));
  assert.equal(f.retirements().length, 0);
  held = await f.saved();
  assert.equal(held.unanswered_start, undefined);
  assert.equal(held.dispatch_attempt_id, undefined);
});

test('a lost split start sends nothing while its target status is unavailable', async (t) => {
  const f = await splitStartFixture(t);
  f.loseFirst();
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const frozen = (await f.saved()).unanswered_start;
  const call = f.hub.client.call;
  let down = true;
  f.hub.client.call = (machineName, route, method, body, timeout) => (down && route === '/v1/status'
    ? Promise.reject(new Error('connect ECONNREFUSED'))
    : call(machineName, route, method, body, timeout));
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const held = await f.saved();
  assert.match(held.error, /status unavailable/);
  assert.deepEqual(wire(held.unanswered_start), wire(frozen));
  assert.equal(f.posts().length, 2);
  assert.equal(f.retirements().length, 0);
  down = false;
  const replay = await f.hub.sessionRequest(f.request);
  assert.equal(replay.session.status, 'ready');
  assert.equal(f.posts().length, 3);
  assert.deepEqual(wire(f.posts()[2]), wire(frozen.body));
});

test('an admitted split start is adopted from an outdated target\'s listing with no POST or retirement', async (t) => {
  const f = await splitStartFixture(t);
  f.loseFirst();
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const before = await f.saved();
  // The machine admitted the exact dispatch; only its reply was lost.
  f.machine.sessions.set(before.name, { name: before.name, role: 'mapper', thread_id: f.thread.id, attempt_id: 'split-start', cli: 'agy', account: 'default-gemini', model: 'gemini-old', status: 'ready' });
  f.machine.status.version = 'other-commit';
  f.state.pin = 'gemini-new';
  const replay = await f.hub.sessionRequest(f.request);
  assert.equal(replay.session.status, 'ready');
  assert.equal(replay.session.model, 'gemini-old');
  assert.equal(f.posts().length, 2);
  assert.equal(f.retirements().length, 0);
  const after = await f.saved();
  assert.equal(after.unanswered_start, undefined);
  assert.equal(after.quota_pool, 'gemini');
  assert.equal(after.managed, undefined, 'listing fields are not adopted');
});

test('a listed session under another dispatch ID is no receipt: the outdated target holds the start', async (t) => {
  const f = await splitStartFixture(t);
  f.loseFirst();
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const before = await f.saved();
  f.machine.sessions.set(before.name, { name: before.name, role: 'mapper', thread_id: f.thread.id, attempt_id: 'other-dispatch', cli: 'agy', status: 'ready' });
  f.machine.status.version = 'other-commit';
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const held = await f.saved();
  assert.ok(held.unanswered_start);
  assert.equal(held.status, 'waiting');
  assert.equal(f.posts().length, 2);
  assert.equal(f.retirements().length, 0);
});

// Live restart of an Antigravity lead whose pool must come from its own identity.
async function agyLiveFixture(t, source) {
  const balancer = require('../app/balancer.js'), admission = require('../app/agy-admission.js');
  const originalChoose = balancer.choose, originalAdmission = admission.resolveAntigravityAdmission, originalModels = settingsStore.models;
  t.after(() => { balancer.choose = originalChoose; admission.resolveAntigravityAdmission = originalAdmission; settingsStore.models = originalModels; });
  settingsStore.models = async () => ({ agy_visible: [] });
  const checked = [], chosen = [];
  admission.resolveAntigravityAdmission = async (_hub, args) => {
    checked.push(args);
    return { ok: true, quota_pool: args.quota_pool, model: args.model || (args.quota_pool === 'gemini' ? 'gemini-next' : 'claude-next'), effort: 'high', sign_in_generation: 'gen-1' };
  };
  balancer.choose = async (_hub, _thread, _role, _tier, input) => {
    chosen.push(input);
    return { provider: 'gemini', account: { id: 'default-gemini' }, slot: 'heavy', quota_pool: input.quota_pool, model: input.quota_pool === 'gemini' ? 'gemini-next' : 'claude-next', effort: 'high' };
  };
  const { hub, machine } = await makeFixture({ accounts: [{ id: 'default-gemini', cli: 'agy', logged_in: true }] });
  const thread = await seedLiveThread(hub);
  Object.assign(thread, { provider: 'gemini', cli: 'agy' });
  Object.assign(thread.sessions[0], { provider: 'gemini', cli: 'agy', account: 'default-gemini', ...source });
  if (!('model' in source)) delete thread.sessions[0].model;
  await hub.save(thread);
  const stops = () => machine.calls.filter(call => call.route.endsWith('/restart') && call.body?.action === 'stop');
  const restart = (attempt, extra = {}) => api(hub, 'POST', '/threads/t1/restart', { expected_lead: thread.sessions[0].name, attempt_id: attempt, ...extra });
  return { hub, machine, thread, checked, chosen, stops, restart };
}

test('an Antigravity lead with no pool evidence stays live unless the restart names a pool', async (t) => {
  const f = await agyLiveFixture(t, { model: undefined });
  const refused = await f.restart('no-pool');
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /quota pool is unknown.*remains running/);
  assert.equal(f.stops().length, 0);
  assert.equal((await f.hub.thread(f.thread.id)).sessions[0].live, true);
  const invalid = await f.restart('bad-pool', { quota_pool: 'both' });
  assert.equal(invalid.status, 400);
  assert.equal(f.stops().length, 0);
  const chosen = await f.restart('named-pool', { quota_pool: 'third-party' });
  assert.equal(chosen.status, 200);
  assert.equal(chosen.body.state, 'succeeded');
  assert.equal(f.stops().length, 1);
  assert.ok(f.checked.some(args => args.modelOnly && args.quota_pool === 'third-party'), 'the chosen pool lead cell is checked before the stop');
  assert.equal(f.chosen.at(-1).quota_pool, 'third-party');
  const saved = await f.hub.thread(f.thread.id);
  const replacement = saved.sessions.find(item => item.name === chosen.body.replacement);
  assert.equal(replacement.quota_pool, 'third-party');
  assert.equal(replacement.model, 'claude-next');
});

test('a restart cannot override the pool an Antigravity lead already proved', async (t) => {
  for (const source of [{ model: 'gemini-old' }, { model: 'claude-old', quota_pool: 'third-party' }]) {
    const other = source.model.startsWith('gemini') ? 'third-party' : 'gemini';
    await t.test(`override to ${other}`, async t => {
      const f = await agyLiveFixture(t, source);
      const refused = await f.restart(`override-${other}`, { quota_pool: other });
      assert.equal(refused.status, 409, JSON.stringify(source));
      assert.match(refused.body.error, /cannot restart with quota_pool.*remains running/);
      assert.equal(f.stops().length, 0);
      assert.equal((await f.hub.thread(f.thread.id)).sessions[0].live, true);
      assert.equal(f.checked.length, 0);
    });
  }
  await t.test('conflicting saved pool', async t => {
    const conflicted = await agyLiveFixture(t, { model: 'gemini-old', quota_pool: 'third-party' });
    const response = await conflicted.restart('conflicted');
    assert.equal(response.status, 409);
    assert.match(response.body.error, /conflicts with its saved Antigravity quota pool/);
    assert.equal(conflicted.stops().length, 0);
  });
  const plain = await makeFixture();
  const claudeThread = await seedLiveThread(plain.hub);
  const misplaced = await api(plain.hub, 'POST', '/threads/t1/restart', { expected_lead: claudeThread.sessions[0].name, attempt_id: 'not-agy', quota_pool: 'gemini' });
  assert.equal(misplaced.status, 400);
  assert.match(misplaced.body.error, /only to Antigravity/);
});

test('a pooled replacement refused at first admission is retired and waits in its stored pool', async (t) => {
  const f = await agyLiveFixture(t, { model: 'gemini-old', quota_pool: 'gemini' });
  let posted = 0;
  f.machine.startHandler = async () => { posted++; throw Object.assign(new Error('Antigravity sign-in generation is stale'), { status: 409 }); };
  const retired = [];
  f.machine.unadmittedHandler = async body => { retired.push(body); return { state: 'retired' }; };
  const response = await f.restart('refused-replacement');
  assert.equal(response.status, 200);
  assert.equal(response.body.state, 'pending');
  assert.equal(posted, 1);
  assert.equal(retired.length, 1);
  assert.equal(retired[0].attempt_id, 'refused-replacement');
  const saved = await f.hub.thread(f.thread.id);
  const op = saved._live_restart;
  assert.equal(op.phase, 'waiting_slot');
  assert.equal(op.quota_pool, 'gemini');
  assert.equal(op.replacement_name, undefined);
  assert.deepEqual(op.retired_replacements, [retired[0].name]);
  assert.equal(saved.sessions.find(item => item.name === retired[0].name).retired_unadmitted, true);
  // The next pass places a new replacement under the same attempt, in the same pool.
  f.machine.startHandler = null;
  await liveRestart.reconcilePending(f.hub);
  const after = await f.hub.thread(f.thread.id);
  const outcome = after._live_restart_history?.at?.(-1) || after._live_restart;
  const replacement = after.sessions.find(item => item.role === 'lead' && item.live && item.name !== retired[0].name);
  assert.ok(replacement, JSON.stringify(outcome));
  assert.equal(replacement.quota_pool, 'gemini');
  assert.equal(replacement.restart_attempt, 'refused-replacement');
  assert.equal(f.chosen.at(-1).quota_pool, 'gemini');
});

for (const special of [false, true]) test(special
  ? 'special pooled replay rechecks settings after preparing the machine request'
  : 'an absent lookup with an unchanged pooled replacement replays the frozen launch', async (t) => {
  const sessions = require('../app/sessions.js');
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub, special ? { assistant: true, project: null, worktree: null } : {});
  if (special) {
    await enableSpecialLeads(hub);
    const prepareCall = hub.client.prepareCall.bind(hub.client);
    hub.client.prepareCall = async (machineName, route, method, input) => {
      const send = await prepareCall(machineName, route, method, input);
      if (method === 'POST' && route === '/v1/sessions') {
        await settingsStore.update(hub, value => { value.assistant = 'off'; });
      }
      return send;
    };
  }
  Object.assign(thread, { provider: 'gemini', cli: 'agy' });
  Object.assign(thread.sessions[0], { live: false, status: 'stopped' });
  const oldName = 'wc-t1-lead-2';
  const attempt = 'exact-pooled-live';
  const body = {
    name: oldName, thread_id: thread.id, role: 'lead', cli: 'agy', attempt_id: attempt, restart_attempt: attempt,
    token: 'old-token', account: { id: 'default-gemini', dir: null }, model: 'gemini-old', effort: 'high',
    quota_pool: 'gemini', sign_in_generation: 'g1',
    ...(special ? { assistant: true } : {}),
  };
  thread.sessions.push({ ...body, account: body.account.id, provider: 'gemini', status: 'starting', live: true, restart_hold: true, queue: [] });
  thread._live_restart = {
    attempt_id: attempt, expected_lead: thread.sessions[0].name, state: 'pending', phase: 'reconciling_launch',
    stop_dispatched: true, launch_dispatched: true, quota_pool: 'gemini', replacement_name: oldName,
    replacement_token: body.token, placement: { provider: 'gemini', account: body.account.id, cli: body.cli, model: body.model, effort: body.effort, quota_pool: body.quota_pool, sign_in_generation: body.sign_in_generation },
    launch_permissions: { permission_mode: 'auto', codex_mode: 'sandboxed' }, launch_body: body,
  };
  await hub.save(thread);
  machine.inspectHandler = async () => ({ state: 'absent' });
  machine.startHandler = async posted => {
    assert.deepEqual(posted, body);
    return { ...posted, account: body.account.id, status: 'ready', worktree: thread.worktree };
  };
  const prepare = sessions.preparePlacement;
  sessions.preparePlacement = async () => ({
    selection: { account: { id: body.account.id }, quota_pool: body.quota_pool, sign_in_generation: body.sign_in_generation },
    resolved: { model: body.model }, sessionEffort: body.effort,
  });
  t.after(() => { sessions.preparePlacement = prepare; });
  const response = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: thread.sessions[0].name, attempt_id: attempt });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(machine.calls.filter(({ route, method }) => route === '/v1/sessions' && method === 'POST').length, special ? 0 : 1);
  if (special) {
    assert.equal(response.body.state, 'failed');
    assert.match(response.body.error, /assistant is off/);
    assert.equal(machine.calls.filter(({ body }) => body?.action === 'retire').length, 1);
  }
  assert.ok(!machine.calls.some(({ route }) => route === '/v1/sessions/retire-if-unadmitted'));
});

test('a frozen ordinary split start sends nothing while placement says wait, shows the pool wait, then repeats exactly', async (t) => {
  const f = await splitStartFixture(t);
  const balancer = require('../app/balancer.js');
  const choose = balancer.choose;
  f.loseFirst();
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const before = f.posts().length;
  const frozen = (await f.saved()).unanswered_start.body;
  balancer.choose = async () => ({ wait: { reason: 'Gemini quota exhausted', until: null, quota_pool: 'gemini', provider: 'gemini', blocked_until: null, retry_at: '2099-01-01T00:00:00.000Z' } });
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const waiting = await f.saved();
  assert.equal(f.posts().length, before, 'no POST while placement says wait');
  assert.equal(f.retirements().length, 0);
  assert.equal(waiting.status, 'waiting');
  assert.deepEqual({ pool: waiting.waiting_quota_pool, blocked: waiting.waiting_blocked_until, retry: waiting.waiting_retry_at }, { pool: 'gemini', blocked: null, retry: '2099-01-01T00:00:00.000Z' });
  assert.ok(Object.hasOwn(waiting, 'waiting_blocked_until'));
  assert.deepEqual(wire(waiting.unanswered_start.body), wire(frozen));
  balancer.choose = choose;
  const replay = await f.hub.sessionRequest(f.request);
  assert.equal(replay.session.status, 'ready');
  assert.equal(f.posts().length, before + 1);
  assert.deepEqual(wire(f.posts().at(-1)), wire(frozen));
  const done = await f.saved();
  for (const field of ['waiting_quota_pool', 'waiting_blocked_until', 'waiting_retry_at', 'waiting_until']) assert.equal(Object.hasOwn(done, field), false);
});

test('a frozen ordinary split start already admitted is adopted from the read-only listing while placement says wait', async (t) => {
  const f = await splitStartFixture(t);
  const balancer = require('../app/balancer.js');
  f.loseFirst();
  await assert.rejects(f.hub.sessionRequest(f.request), /did not answer/);
  const before = f.posts().length;
  const frozen = (await f.saved()).unanswered_start.body;
  f.machine.sessionsHandler = async () => [{ name: frozen.name, role: frozen.role, thread_id: frozen.thread_id, attempt_id: frozen.attempt_id, cli: frozen.cli, account: frozen.account.id, model: frozen.model, status: 'ready', managed: true, running: true }];
  balancer.choose = async () => ({ wait: { reason: 'Gemini quota exhausted', until: null, quota_pool: 'gemini', provider: 'gemini' } });
  const replay = await f.hub.sessionRequest(f.request);
  assert.equal(replay.session.status, 'ready');
  assert.equal(f.posts().length, before);
  assert.equal(f.retirements().length, 0);
});

test('an absent normal live replacement waits visibly without a POST while placement says wait, and sends once room returns', async (t) => {
  const sessions = require('../app/sessions.js');
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub);
  Object.assign(thread, { provider: 'gemini', cli: 'agy' });
  Object.assign(thread.sessions[0], { live: false, status: 'stopped' });
  const oldName = 'wc-t1-lead-2';
  const attempt = 'waiting-pooled-live';
  const body = {
    name: oldName, thread_id: thread.id, role: 'lead', cli: 'agy', attempt_id: attempt, restart_attempt: attempt,
    token: 'old-token', account: { id: 'default-gemini', dir: null }, model: 'gemini-old', effort: 'high',
    quota_pool: 'gemini', sign_in_generation: 'g1',
  };
  thread.sessions.push({ ...body, account: body.account.id, provider: 'gemini', status: 'starting', live: true, restart_hold: true, queue: [] });
  thread._live_restart = {
    attempt_id: attempt, expected_lead: thread.sessions[0].name, state: 'pending', phase: 'reconciling_launch',
    stop_dispatched: true, launch_dispatched: true, quota_pool: 'gemini', replacement_name: oldName,
    replacement_token: body.token, placement: { provider: 'gemini', account: body.account.id, cli: body.cli, model: body.model, effort: body.effort, quota_pool: body.quota_pool, sign_in_generation: body.sign_in_generation },
    launch_permissions: { permission_mode: 'auto', codex_mode: 'sandboxed' }, launch_body: body,
  };
  await hub.save(thread);
  machine.inspectHandler = async () => ({ state: 'absent' });
  machine.startHandler = async posted => ({ ...posted, account: body.account.id, status: 'ready', worktree: thread.worktree });
  const posts = () => machine.calls.filter(({ route, method }) => route === '/v1/sessions' && method === 'POST');
  const prepare = sessions.preparePlacement;
  t.after(() => { sessions.preparePlacement = prepare; });
  const wait = { kind: 'start_problem', problems: [{ provider: 'gemini', machine: 'hub', cause: 'missing' }], reason: 'Antigravity is not installed', until: null, provider: 'gemini', quota_pool: 'gemini', blocked_until: null, retry_at: '2099-01-01T00:00:00.000Z' };
  sessions.preparePlacement = async () => ({ wait, selection: { wait } });
  await liveRestart.reconcilePending(hub);
  const waiting = (await hub.thread(thread.id)).sessions.find(item => item.name === oldName);
  assert.equal(posts().length, 0);
  assert.ok(!machine.calls.some(({ route }) => route === '/v1/sessions/retire-if-unadmitted'));
  assert.equal(waiting.status, 'waiting');
  assert.deepEqual({ pool: waiting.waiting_quota_pool, blocked: waiting.waiting_blocked_until, retry: waiting.waiting_retry_at }, { pool: 'gemini', blocked: null, retry: wait.retry_at });
  assert.ok(Object.hasOwn(waiting, 'waiting_blocked_until'));
  assert.equal((await hub.thread(thread.id))._live_restart.launch_body.attempt_id, attempt);
  let saved = await hub.thread(thread.id);
  const card = saved.cards.find(item => item.reason === 'start_problem' && !item.answered);
  assert.ok(card);
  assert.equal(liveRestart.latestOutcome(saved).waiting_kind, 'start_problem');
  assert.equal(saved.cards.some(item => item.blocker_type === 'sign_in' && !item.answered), false);
  const quotaWait = { ...wait, reason: 'Gemini quota exhausted' };
  delete quotaWait.kind; delete quotaWait.problems;
  sessions.preparePlacement = async () => ({ wait: quotaWait, selection: { wait: quotaWait } });
  await liveRestart.reconcilePending(hub);
  saved = await hub.thread(thread.id);
  assert.equal(liveRestart.latestOutcome(saved).waiting_kind, undefined);
  assert.equal(liveRestart.latestOutcome(saved).waiting_reason, 'Gemini quota exhausted');
  assert.equal(saved.cards.find(item => item.id === card.id).answered, true);
  // Already admitted under the exact identity: adopted from the read-only listing, no POST.
  sessions.preparePlacement = async () => ({ selection: { account: { id: body.account.id }, quota_pool: body.quota_pool, sign_in_generation: body.sign_in_generation }, resolved: { model: body.model }, sessionEffort: body.effort });
  await liveRestart.reconcilePending(hub);
  assert.equal(posts().length, 1, 'the identical request is sent once room returns');
  assert.deepEqual(posts()[0].body, body);
  const after = (await hub.thread(thread.id)).sessions.find(item => item.name === oldName);
  for (const field of ['waiting_quota_pool', 'waiting_blocked_until', 'waiting_retry_at', 'waiting_until']) assert.equal(Object.hasOwn(after, field), false);
});

test('a lost retirement reply on a normal pooled restart is recovered from the durable retirement and continues in its pool', async (t) => {
  const sessions = require('../app/sessions.js');
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub);
  Object.assign(thread, { provider: 'gemini', cli: 'agy' });
  Object.assign(thread.sessions[0], { live: false, status: 'stopped' });
  const oldName = 'wc-t1-lead-2', attempt = 'lost-retire-live';
  const body = {
    name: oldName, thread_id: thread.id, role: 'lead', cli: 'agy', attempt_id: attempt, restart_attempt: attempt,
    token: 'old-token', account: { id: 'default-gemini', dir: null }, model: 'gemini-old', effort: 'high',
    quota_pool: 'gemini', sign_in_generation: 'g1',
  };
  thread.sessions.push({ ...body, account: body.account.id, provider: 'gemini', status: 'starting', live: true, restart_hold: true, queue: [] });
  thread._live_restart = {
    attempt_id: attempt, expected_lead: thread.sessions[0].name, state: 'pending', phase: 'reconciling_launch',
    stop_dispatched: true, launch_dispatched: true, quota_pool: 'gemini', replacement_name: oldName,
    replacement_token: body.token, placement: { provider: 'gemini', account: body.account.id, cli: body.cli, model: body.model, effort: body.effort, quota_pool: body.quota_pool, sign_in_generation: body.sign_in_generation },
    launch_permissions: { permission_mode: 'auto', codex_mode: 'sandboxed' }, launch_body: body,
  };
  await hub.save(thread);
  const prepare = sessions.preparePlacement;
  t.after(() => { sessions.preparePlacement = prepare; });
  // The pin changed inside the saved pool, so the unsent dispatch must be retired.
  sessions.preparePlacement = async () => ({
    selection: { account: { id: body.account.id }, quota_pool: 'gemini', sign_in_generation: 'g1' },
    resolved: { model: 'gemini-new' }, sessionEffort: body.effort,
  });
  machine.inspectHandler = async () => ({ state: 'absent' });
  let retireCalls = 0, durable = false;
  machine.unadmittedHandler = async () => {
    retireCalls++;
    durable = true; // the target retired the dispatch durably, but the reply is lost
    throw new Error('socket hang up'); // every retire reply is lost
  };
  const posts = () => machine.calls.filter(({ route, method }) => route === '/v1/sessions' && method === 'POST').length;
  await liveRestart.reconcilePending(hub);
  assert.equal(durable, true);
  let saved = await hub.thread(thread.id);
  assert.equal(saved._live_restart.state, 'pending');
  assert.deepEqual(saved._live_restart.pool_retire_intent, { replacement_name: oldName, attempt_id: attempt });
  assert.equal(posts(), 0);
  // A delayed retirement with the pin reverted: an absent inspection must keep settling the
  // requested fence and never replay the same dispatch.
  sessions.preparePlacement = async () => ({
    selection: { account: { id: body.account.id }, quota_pool: 'gemini', sign_in_generation: 'g1' },
    resolved: { model: body.model }, sessionEffort: body.effort,
  });
  await liveRestart.reconcilePending(hub);
  assert.equal(posts(), 0, 'no replay of the dispatch while the retirement intent is saved');
  assert.equal(retireCalls, 2);
  assert.equal((await hub.thread(thread.id))._live_restart.state, 'pending');
  retireCalls = 1;
  // Next pass (as after a hub restart): the target now reports the dispatch retired.
  machine.inspectHandler = async () => ({ state: 'retired' });
  const wait = { reason: 'Gemini quota exhausted', until: null, provider: 'gemini', quota_pool: 'gemini' };
  sessions.preparePlacement = async () => ({ wait, selection: { wait } });
  await liveRestart.reconcilePending(hub);
  assert.equal(retireCalls, 1, 'the exact inspection is the receipt; no second retire call');
  saved = await hub.thread(thread.id);
  const op = saved._live_restart;
  assert.equal(op.state, 'pending');
  assert.equal(op.phase, 'waiting_slot');
  assert.equal(op.quota_pool, 'gemini');
  assert.deepEqual(op.retired_replacements, [oldName]);
  assert.equal(op.pool_retire_intent, undefined);
  assert.equal(op.replacement_name, undefined);
  assert.equal(saved.sessions.find(item => item.name === oldName).retired_unadmitted, true);
  assert.equal(posts(), 0, 'nothing is dispatched before the recovery fence');
  assert.ok(!machine.calls.some(({ route, body: b }) => route.endsWith('/restart') && b?.action === 'retire'));
  // Room returns: the next granted placement sends exactly one new dispatch, in the same pool, under a new name.
  sessions.preparePlacement = async () => ({
    cli: 'agy', layers: {}, settings: {},
    selection: { provider: 'gemini', account: { id: body.account.id }, quota_pool: 'gemini', sign_in_generation: 'g1' },
    resolved: { model: 'gemini-new' }, sessionEffort: body.effort,
  });
  machine.startHandler = null;
  await liveRestart.reconcilePending(hub);
  const sent = machine.calls.filter(({ route, method }) => route === '/v1/sessions' && method === 'POST');
  assert.equal(sent.length, 1);
  assert.notEqual(sent[0].body.name, oldName);
  assert.equal(sent[0].body.quota_pool, 'gemini');
  assert.equal(sent[0].body.attempt_id, attempt);
  assert.equal(sent[0].body.model, 'gemini-new');
});

test('a retired inspection without saved retirement intent still fails the attempt', async () => {
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub);
  Object.assign(thread, { provider: 'gemini', cli: 'agy' });
  Object.assign(thread.sessions[0], { live: false, status: 'stopped' });
  const oldName = 'wc-t1-lead-2', attempt = 'no-intent-live';
  thread.sessions.push({ name: oldName, role: 'lead', token: 't', attempt_id: attempt, restart_attempt: attempt, restart_hold: true, cli: 'agy', provider: 'gemini', account: 'default-gemini', model: 'gemini-old', status: 'starting', live: true, created_at: new Date().toISOString(), queue: [] });
  thread._live_restart = { attempt_id: attempt, expected_lead: thread.sessions[0].name, state: 'pending', phase: 'reconciling_launch', stop_dispatched: true, launch_dispatched: true, quota_pool: 'gemini', replacement_name: oldName, replacement_token: 't', placement: { provider: 'gemini', account: 'default-gemini', cli: 'agy', model: 'gemini-old' }, launch_permissions: { permission_mode: 'auto', codex_mode: 'sandboxed' } };
  await hub.save(thread);
  machine.inspectHandler = async () => ({ state: 'retired' });
  await liveRestart.reconcilePending(hub);
  assert.ok(!machine.calls.some(({ route }) => route === '/v1/sessions/retire-if-unadmitted'));
  assert.notEqual((await hub.thread(thread.id))._live_restart?.phase, 'waiting_slot');
});

test('latestOutcome carries a gated pending request waiting_reason and nothing private', () => {
  const request = { attempt_id: 'a', expected_lead: 'l', state: 'pending', waiting_reason: 'Gemini quota exhausted', launch_body: { token: 'tok' }, replacement_token: 'tok', body: 'secret' };
  assert.deepEqual(liveRestart.latestOutcome({ _gated_restart: { request } }), { attempt_id: 'a', expected_lead: 'l', state: 'pending', waiting_reason: 'Gemini quota exhausted' });
  assert.equal(Object.hasOwn(liveRestart.latestOutcome({ _gated_restart: { request: { ...request, state: 'failed' } } }), 'waiting_reason'), false);
  assert.equal(Object.hasOwn(liveRestart.latestOutcome({ _gated_restart: { request: { ...request, waiting_reason: '' } } }), 'waiting_reason'), false);
});

test('a native lead stays live when its machine lacks the required restart protocol', async () => {
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub);
  const lead = thread.sessions[0];
  Object.assign(lead, { transport: 'native', native_runtime: { version: 1 } });
  machine.status.agent_transport = 'native';
  await hub.save(thread);
  const response = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: lead.name, attempt_id: 'no-runtime' });
  assert.equal(response.status, 409);
  assert.match(response.body.error, /compatible machine/);
  assert.equal(machine.calls.some(call => call.body?.action === 'stop'), false);
  assert.equal((await hub.thread(thread.id)).sessions[0].live, true);
});

async function enableSpecialLeads(hub) {
  await settingsStore.update(hub, value => {
    value.assistant = 'on';
    value.project_leads = 'on';
  });
}

async function retireProjectGeneration(hub, thread) {
  const projectLead = require('../app/project-lead.js');
  const machine = await settingsStore.canonicalMachine(hub, thread.machine);
  await settingsStore.update(hub, value => {
    const previous = projectLead.generationFor(value, machine, thread.project);
    const key = settingsStore.projectKey(machine, thread.project);
    value.project_lead_generations = value.project_lead_generations.filter(entry =>
      settingsStore.projectKey(entry.machine, entry.path) !== key);
    value.project_lead_generations.push({
      machine, path: thread.project, generation: previous.generation + 1, started_at: new Date().toISOString(),
    });
  });
  assert.equal((await projectLead.currentGeneration(hub, thread)).generation, (thread.project_lead_generation || 0) + 1);
}

test('special admission refuses pending operations while an uncertain follow alone is eligible', async () => {
  const { hub, machine } = await makeFixture();
  await enableSpecialLeads(hub);
  const assistant = await seedLiveThread(hub, { id: 'assistant', assistant: true, project: null, worktree: null });
  const restart = (thread, attempt_id) => api(hub, 'POST', `/threads/${thread.id}/restart`, {
    expected_lead: thread.sessions[0].name, attempt_id,
  });
  const expectRefusal = async (thread, reason, attempt) => {
    assert.equal((await liveRestart.publicRestartState(hub, thread)).restart_eligible, false);
    const response = await restart(thread, attempt);
    assert.equal(response.status, 409);
    assert.match(response.body.error, reason);
  };

  assert.deepEqual(await liveRestart.publicRestartState(hub, assistant), { restart_eligible: true, restart: null });
  for (const field of ['stop_pending', '_queued_start']) {
    await hub.save({ ...assistant, [field]: true });
    await expectRefusal(await hub.thread(assistant.id), /start or stop is in progress/, `refused-${field}`);
  }
  await hub.save(assistant);
  await settingsStore.update(hub, value => { value.assistant = 'off'; });
  assert.equal((await liveRestart.publicRestartState(hub, assistant)).restart_eligible, false);
  await assert.rejects(liveRestart.startOrReplay(hub, assistant.id, {
    expected_lead: assistant.sessions[0].name, attempt_id: 'assistant-off',
  }), { status: 409, message: 'The assistant is off' });

  hub.followDelivery = { schedule() {} };
  const project = await seedLiveThread(hub, { project_lead: true, project_lead_generation: 0, worktree: null });
  assert.equal((await liveRestart.publicRestartState(hub, project)).restart_eligible, true);
  await hub.save({ ...project, _project_follow_recovery: { op_id: 'pending-recovery' } });
  await expectRefusal(await hub.thread(project.id), /thread-update recovery is in progress/, 'pending-recovery');
  await hub.updateThread(project.id, current => { delete current._project_follow_recovery; });
  const active = await seedLiveThread(hub, { id: 'active-recovery', project_lead: true, worktree: null });
  (hub._followRecoveries ||= new Map()).set(active.id, {});
  await expectRefusal(active, /thread-update recovery is in progress/, 'active-recovery');
  hub._followRecoveries.delete(active.id);

  const uncertain = await seedLiveThread(hub, {
    id: 'uncertain-project', project_lead: true, worktree: null,
    sessions: [{
      ...project.sessions[0], name: 'wc-uncertain-project-lead',
      queue: [{ source: 'follow_update', submit_id: 'pending', delivery_state: 'uncertain' }],
    }],
  });
  const fresh = await hub.thread(uncertain.id);
  const recovery = require('../app/project-follow-recovery.js');
  assert.equal(recovery.hasUncertainFollowUpdate(fresh), true);
  assert.equal(recovery.hasActiveRecovery(hub, fresh), false);
  assert.equal(Boolean(fresh.stop_pending || fresh._queued_start), false);
  assert.equal((await liveRestart.publicRestartState(hub, fresh)).restart_eligible, true);
  machine.stopHandler = async () => ({ state: 'pending' });
  const accepted = await restart(fresh, 'uncertain-eligible');
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  assert.equal(accepted.body.state, 'pending');
  assert.equal(machine.calls.filter(call => call.body?.action === 'stop').length, 1);
});

test('live project lead with no checkout restarts end to end', async () => {
  const { hub, machine } = await makeFixture();
  await enableSpecialLeads(hub);
  const thread = await seedLiveThread(hub, { project_lead: true, project_lead_generation: 0, worktree: null });
  const outgoing = thread.sessions[0].name;
  assert.equal((await liveRestart.publicRestartState(hub, thread)).restart_eligible, true);
  const response = await api(hub, 'POST', '/threads/t1/restart', { expected_lead: outgoing, attempt_id: 'project-live' });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.state, 'succeeded');
  const start = machine.calls.find(call => call.route === '/v1/sessions' && call.method === 'POST').body;
  assert.equal(start.project_lead, true);
  assert.equal(start.project, path.basename(thread.project));
  assert.equal(start.project_dir, thread.project);
  assert.equal(start.project_machine, thread.machine);
  assert.equal(start.restart_attempt, 'project-live');
  const saved = await hub.thread(thread.id);
  assert.equal(saved.active_lead, start.name);
  assert.equal(saved.sessions.find(session => session.name === outgoing).live, false);
  assert.deepEqual(await liveRestart.publicRestartState(hub, saved), {
    restart_eligible: true, restart: response.body,
  });
});

for (const kind of ['assistant', 'project lead']) for (const phase of ['stop', 'launch', 'adoption']) {
  test(`${kind} settings change at ${phase} prevents adoption`, async () => {
    const { hub, machine } = await makeFixture();
    await enableSpecialLeads(hub);
    const thread = await seedLiveThread(hub, kind === 'assistant'
      ? { assistant: true, project: null, worktree: null }
      : { project_lead: true, project_lead_generation: 0, worktree: null });
    const change = () => thread.assistant
      ? settingsStore.update(hub, value => { value.assistant = 'off'; })
      : retireProjectGeneration(hub, thread);
    const outgoing = thread.sessions[0].name;
    let changed = false;
    if (phase === 'stop') {
      const update = hub.state.updateThread.bind(hub.state);
      hub.state.updateThread = async (id, operation, options) => {
        if (!changed && options?.beforeCommit && options?.afterDurable) {
          const fresh = await hub.thread(id);
          assert.equal(fresh._live_restart.phase, 'stop_intent');
          changed = true;
          await change();
        }
        return update(id, operation, options);
      };
    } else {
      const save = hub.state.save.bind(hub.state);
      hub.state.save = async (candidate, options) => {
        const op = candidate._live_restart;
        const boundary = phase === 'adoption' ? op?.state === 'succeeded'
          : op?.state === 'pending' && op?.phase === 'prepared' && !op?.launch_dispatched;
        if (!changed && options?.shouldCommit && boundary) {
          changed = true;
          await change();
        }
        return save(candidate, options);
      };
    }
    const result = await liveRestart.startOrReplay(hub, 't1', { expected_lead: outgoing, attempt_id: `${phase}-change` });
    assert.equal(changed, true);
    assert.equal(result.state, 'failed');
    assert.match(result.error, thread.assistant ? /assistant is off/ : /conversation was retired/);
    const saved = await hub.thread(thread.id);
    const launches = machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST');
    assert.equal(machine.calls.filter(call => call.body?.action === 'stop').length, phase === 'stop' ? 0 : 1);
    assert.equal(launches.length, phase === 'adoption' ? 1 : 0);
    assert.equal(machine.calls.filter(call => call.body?.action === 'retire').length, phase === 'adoption' ? 1 : 0);
    assert.equal(saved.sessions.find(session => session.name === outgoing).live, phase === 'stop');
    assert.equal(saved.sessions.some(session => session.name !== outgoing && session.role === 'lead' && session.live), false);
  });
}

test('concurrent reconciliation retires a dispatched assistant after disable', async () => {
  const { hub, machine } = await makeFixture();
  await enableSpecialLeads(hub);
  const thread = await seedLiveThread(hub, { assistant: true, project: null, worktree: null });
  let releaseLaunch;
  const release = new Promise(resolve => { releaseLaunch = resolve; });
  machine.startHandler = async () => {
    await release;
    throw new Error('lost original launch reply');
  };
  const request = { expected_lead: thread.sessions[0].name, attempt_id: 'concurrent-disable' };
  const first = liveRestart.startOrReplay(hub, thread.id, request);
  try {
    await until(() => machine.calls.some(call => call.route === '/v1/sessions' && call.method === 'POST'), { label: 'dispatched assistant launch' });
    await settingsStore.update(hub, value => { value.assistant = 'off'; });
    const replay = await liveRestart.startOrReplay(hub, thread.id, request);
    assert.equal(replay.state, 'failed');
    assert.match(replay.error, /assistant is off/);
    assert.equal(machine.calls.filter(call => call.body?.action === 'retire').length, 1);
  } finally {
    releaseLaunch();
    await first;
  }
  assert.equal((await hub.thread(thread.id)).sessions.some(session => session.live), false);
});

test('S4 stopped project lead settles exact receipts and preserves unsent work on repeated passes', async () => {
  const { hub, machine } = await makeFixture();
  const followDelivery = require('../app/project-follow-delivery.js');
  const followModule = require('../app/project-follow.js');
  const schedules = require('../app/project-schedule.js');
  const thread = await seedLiveThread(hub, { project_lead: true });
  const old = thread.sessions[0];
  Object.assign(old, { session_instance: 'instance', pane_generation: 1 });
  const due = new Date(Date.now() - 60000).toISOString();
  thread._project_schedules = {};
  thread._project_schedule_runs = {};
  const entry = (id, run) => ({ source: 'follow_update', submit_id: id, schedule_run_id: run,
    _lead_input: { id, session: old.name, session_instance: 'instance', pane_generation: 1, account: old.account, protocol: 'enrolled', state: 'uncertain', follow_update_delegated: true, schedule_run_id: run } });
  for (const id of ['consumed', 'no-effect', 'unknown', 'direct']) {
    thread._project_schedules[id] = { schedule_id: id, title: id, status: 'active', next_at: due, zone: 'UTC', instruction: id };
    thread._project_schedule_runs[id] = { run_id: id, schedule_id: id, submit_id: id, session: old.name, state: id === 'direct' ? 'running' : 'sending', due_at: due, title: id };
  }
  old.queue = [entry('consumed', 'consumed'), entry('no-effect', 'no-effect'), entry('unknown', 'unknown'), { source: 'follow_update', text: 'never submitted' }];
  thread.queues[old.name] = old.queue;
  followModule.authorizeFollowWrite(thread);
  await hub.save(thread);
  machine.leadInputHandler = async route => {
    const id = decodeURIComponent(route.split('/').at(-1));
    if (id === 'unknown') throw new Error('receipt unavailable');
    return { id, session: old.name, session_instance: 'instance', pane_generation: 1, account: old.account,
      follow_update: { state: id === 'no-effect' ? 'no_effect' : 'consumed', turn_ended: false } };
  };
  await hub.withCoordinatedThread(thread.id, async () => {
    const saved = await hub.thread(thread.id);
    const target = saved.sessions[0];
    await followDelivery.settleStoppedLead(hub, saved, target);
    await followDelivery.settleStoppedLead(hub, saved, target);
    await hub.save(saved);
  });
  const saved = await hub.thread(thread.id);
  assert.equal(saved._project_schedule_runs.consumed.outcome, 'interrupted');
  assert.equal(saved._project_schedule_runs.direct.outcome, 'interrupted');
  assert.equal(saved._project_schedule_runs.unknown.outcome, 'unconfirmed');
  assert.equal(saved._project_schedule_runs['no-effect'], undefined);
  assert.equal(saved.sessions[0].queue.length, 1);
  assert.equal(saved.sessions[0].queue[0].text, 'never submitted');
  assert.equal(saved.sessions[0]._follow_update_detached.length, 1);
  assert.equal(saved.sessions[0].active_completion_hold, undefined);
  assert.equal(require('../app/project-follow-recovery.js').hasUncertainFollowUpdate(saved), false);
  const replacement = { name: 'replacement', role: 'lead', live: true, queue: [] };
  saved.sessions.push(replacement);
  require('../app/threads.js').migrateEndedLeadQueues(hub, saved, replacement, null, { contextEntry: false });
  assert.ok(replacement.queue.some(item => item.text === 'never submitted'));
  const next = schedules.reserveInPlace(saved, { submitId: 'retry', session: 'replacement', nowMs: Date.now() });
  assert.equal(next.schedule_id, 'no-effect');
});

for (const scenario of ['finished', 'active', 'stop-finalized', 'native-interrupted']) test(`S4 accepted follow turn ${scenario} releases hold once`, async () => {
  const expected = scenario === 'finished' ? 'finished' : 'interrupted';
  const { hub, machine } = await makeFixture();
  const delivery = require('../app/project-follow-delivery.js');
  const followModule = require('../app/project-follow.js');
  const thread = await seedLiveThread(hub, { project_lead: true });
  const old = thread.sessions[0];
  Object.assign(old, { session_instance: 'instance', pane_generation: 1,
    _follow_update_turn: { submit_id: 'accepted', state: 'active', schedule_run_id: 'run', protocol: 'enrolled', session_instance: 'instance', pane_generation: 1, account: old.account },
    active_completion_hold: { kind: 'follow_update', submit_id: 'accepted' },
    active_turns: { accepted: { kind: 'follow_update', submit_id: 'accepted' } } });
  thread._project_schedules = { s: { schedule_id: 's', status: 'active', next_at: null } };
  thread._project_schedule_runs = { run: { run_id: 'run', schedule_id: 's', submit_id: 'accepted', session: old.name, state: 'running' } };
  followModule.authorizeFollowWrite(thread);
  await hub.save(thread);
  machine.leadInputHandler = async () => ({ id: 'accepted', session: old.name, session_instance: 'instance', pane_generation: 1, account: old.account, disposition: 'accepted', turn_state: scenario === 'active' ? 'active' : 'ended', follow_update: { state: 'consumed', turn_ended: scenario !== 'active' }, ...(scenario === 'stop-finalized' ? { no_completion_due: true } : {}), ...(scenario === 'finished' ? { completion: { type: 'turn-ended' } } : {}), ...(scenario === 'native-interrupted' ? { completion: { type: 'turn-ended', interrupted: true, native_outcome: 'interrupted' } } : {}) });
  await hub.withCoordinatedThread(thread.id, async () => {
    const saved = await hub.thread(thread.id);
    await delivery.settleStoppedLead(hub, saved, saved.sessions[0]);
    await delivery.settleStoppedLead(hub, saved, saved.sessions[0]);
    await hub.save(saved);
  });
  const saved = await hub.thread(thread.id);
  assert.equal(saved._project_schedule_runs.run.outcome, expected);
  assert.equal(saved.sessions[0].active_completion_hold, undefined);
  assert.equal(saved.sessions[0].active_turns, undefined);
  assert.equal(saved.sessions[0]._follow_update_turn.state, 'ended');
  await require('../app/sessions.js').event(hub, { thread_id: thread.id, session: old.name, type: 'turn-ended', submit_id: 'accepted', follow_update: { state: 'consumed', turn_ended: true } }, new Date().toISOString(), { deliver: false });
  assert.equal((await hub.thread(thread.id))._project_schedule_runs.run.outcome, expected);
});

test('S4 queued accepted receipt finalized by stop settles interrupted', async () => {
  const { hub, machine } = await makeFixture();
  const delivery = require('../app/project-follow-delivery.js');
  const followModule = require('../app/project-follow.js');
  const thread = await seedLiveThread(hub, { project_lead: true });
  const old = thread.sessions[0];
  Object.assign(old, { session_instance: 'instance', pane_generation: 1 });
  old.queue = [{ source: 'follow_update', submit_id: 'accepted', schedule_run_id: 'run',
    _lead_input: { id: 'accepted', session: old.name, session_instance: 'instance', pane_generation: 1, account: old.account, protocol: 'enrolled', state: 'uncertain', follow_update_delegated: true, schedule_run_id: 'run' } }];
  thread.queues[old.name] = old.queue;
  thread._project_schedules = { s: { schedule_id: 's', status: 'active', next_at: null } };
  thread._project_schedule_runs = { run: { run_id: 'run', schedule_id: 's', submit_id: 'accepted', session: old.name, state: 'sending' } };
  followModule.authorizeFollowWrite(thread);
  await hub.save(thread);
  machine.leadInputHandler = async () => ({ id: 'accepted', session: old.name, session_instance: 'instance', pane_generation: 1, account: old.account,
    disposition: 'accepted', turn_state: 'ended', completion: null, no_completion_due: true,
    follow_update: { state: 'consumed', turn_ended: true } });
  await hub.withCoordinatedThread(thread.id, async () => {
    const saved = await hub.thread(thread.id);
    await delivery.settleStoppedLead(hub, saved, saved.sessions[0]);
    await delivery.settleStoppedLead(hub, saved, saved.sessions[0]);
    await hub.save(saved);
  });
  const saved = await hub.thread(thread.id);
  assert.equal(saved._project_schedule_runs.run.outcome, 'interrupted');
  assert.equal(saved.sessions[0].queue.length, 0);
});

for (const scenario of ['held-stop', 'held-finished', 'unheld']) test(`S4 periodic reconciliation of ${scenario} follow receipt`, async () => {
  const { hub, machine } = await makeFixture();
  const delivery = require('../app/project-follow-delivery.js');
  const followModule = require('../app/project-follow.js');
  const thread = await seedLiveThread(hub, { project_lead: true });
  const old = thread.sessions[0];
  Object.assign(old, { session_instance: 'instance', pane_generation: 1, restart_hold: scenario !== 'unheld',
    _follow_update_turn: { submit_id: 'accepted', state: 'active', schedule_run_id: 'run', protocol: 'enrolled', session_instance: 'instance', pane_generation: 1, account: old.account },
    active_completion_hold: { kind: 'follow_update', submit_id: 'accepted' },
    active_turns: { accepted: { kind: 'follow_update', submit_id: 'accepted' } } });
  thread._project_schedules = { s: { schedule_id: 's', status: 'active', next_at: null } };
  thread._project_schedule_runs = { run: { run_id: 'run', schedule_id: 's', submit_id: 'accepted', session: old.name, state: 'running' } };
  followModule.authorizeFollowWrite(thread);
  await hub.save(thread);
  machine.leadInputHandler = async () => ({ id: 'accepted', session: old.name, session_instance: 'instance', pane_generation: 1, account: old.account,
    disposition: 'accepted', turn_state: 'ended', no_completion_due: true,
    completion: scenario === 'held-finished' ? { type: 'turn-ended' } : null,
    follow_update: { state: 'consumed', turn_ended: true } });
  delivery.schedule(hub, thread.id);
  await delivery.whenIdle(hub);
  const saved = await hub.thread(thread.id);
  assert.equal(saved._project_schedule_runs.run.outcome, scenario === 'held-stop' ? 'interrupted' : 'finished');
  assert.equal(saved.sessions[0].active_completion_hold, undefined);
  await hub.withCoordinatedThread(thread.id, async () => {
    const fresh = await hub.thread(thread.id);
    await delivery.settleStoppedLead(hub, fresh, fresh.sessions[0]);
    await delivery.settleStoppedLead(hub, fresh, fresh.sessions[0]);
    await hub.save(fresh);
  });
  assert.equal((await hub.thread(thread.id))._project_schedule_runs.run.outcome, scenario === 'held-stop' ? 'interrupted' : 'finished');
});

test('live restart refuses an uncertain branch before stopping, then starts on the confirmed branch', async () => {
  const { hub, machine } = await makeFixture();
  const id = 'abcdef123456', target = `wc/title/${id}`;
  const thread = await seedLiveThread(hub, { id, branch: `wc/${id}`, branch_unnamed: true, branch_wanted: target });
  machine.sessions.set(thread.sessions[0].name, { ...thread.sessions[0], thread_id: id });
  const original = hub.client.call;
  let tries = 0;
  hub.client.call = async (...args) => {
    if (args[1] === '/v1/thread-branch') { if (!tries++) throw new Error('offline'); return { result: 'named', branch: target }; }
    return original(...args);
  };
  const request = { expected_lead: thread.sessions[0].name, attempt_id: 'branch-restart-1' };
  await assert.rejects(liveRestart.startOrReplay(hub, id, request), /Couldn't confirm this thread's branch/);
  assert.equal((await hub.thread(id))._live_restart, undefined);
  assert.equal(machine.calls.some(c => c.body?.action === 'stop'), false);
  await liveRestart.startOrReplay(hub, id, request);
  const start = machine.calls.find(c => c.route === '/v1/sessions' && c.method === 'POST');
  assert.equal(start.body.branch, target);
  assert.equal((await hub.thread(id)).branch, target);
  await hub.close();
});

test('live restart with no wanted name makes no branch rename call', async () => {
  const { hub, machine } = await makeFixture();
  const thread = await seedLiveThread(hub);
  machine.sessions.set(thread.sessions[0].name, { ...thread.sessions[0], thread_id: thread.id });
  await liveRestart.startOrReplay(hub, thread.id, { expected_lead: thread.sessions[0].name, attempt_id: 'no-branch-rename' });
  assert.equal(machine.calls.some(c => c.route === '/v1/thread-branch'), false);
  await hub.close();
});

test('replaying an existing live restart does not settle a later wanted branch', async () => {
  const { hub, machine } = await makeFixture();
  const expected_lead = 'wc-t1-lead', attempt_id = 'previous-restart';
  const prior = { expected_lead, attempt_id, state: 'failed', error: 'stopped' };
  await seedLiveThread(hub, { branch_unnamed: true, branch_wanted: 'wc/readable/t1', branch_unsure: true, _live_restart_history: [prior] });
  const result = await liveRestart.startOrReplay(hub, 't1', { expected_lead, attempt_id });
  assert.deepEqual(result, prior);
  assert.equal(machine.calls.length, 0);
  assert.equal((await hub.thread('t1')).branch_wanted, 'wc/readable/t1');
  await hub.close();
});

test('a live restart sends the recorded base, single and multi-repository', async () => {
  const { hub, machine } = await makeFixture();
  const members = [{ alias: 'one', path: '/tmp/proj', default_branch: 'dev', base_branch: 'dev' }, { alias: 'two', path: '/tmp/two', default_branch: 'trunk' }];
  const cases = [{ id: 't-single', default_branch: 'dev', base_branch: 'dev' }, { id: 't-multi', default_branch: 'dev', multi_repo: { id: 'g', primary: 'one', repos: members } }];
  for (const [index, overrides] of cases.entries()) {
    const name = `wc-${overrides.id}-lead-old`;
    const seeded = await seedLiveThread(hub, overrides);
    seeded.sessions[0].name = name;
    await hub.save(seeded);
    const response = await api(hub, 'POST', `/threads/${overrides.id}/restart`, { expected_lead: name, attempt_id: `base-${index}` });
    assert.equal(response.body.state, 'succeeded');
  }
  const [single, multi] = machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST').map(call => call.body);
  assert.equal(single.base_branch, 'dev');
  assert.deepEqual(multi.multi_repo.repos.map(repo => repo.base_branch), ['dev', 'trunk']);
});

test('a live restart accepts a source whose member bases were recorded later, and no other repository', () => {
  const repos = [{ alias: 'one', path: '/tmp/proj', default_branch: 'dev' }, { alias: 'two', path: '/tmp/two', default_branch: 'main' }];
  const thread = { id: 't-native', project: '/tmp/proj', worktree: '/w', branch: 'wc/x', multi_repo: { id: 'g', primary: 'one', repos } };
  const lead = { name: 'l', session_instance: 'i' };
  const status = paths => ({ native_restart_sessions: [{ name: 'l', instance: 'i' }], sessions: [{ name: 'l', session_instance: 'i', worktree: '/w', branch: 'wc/x',
    multi_repo: { id: 'g', primary: 'one', repos: paths.map((path, i) => ({ alias: repos[i].alias, path })) } }] });
  liveRestart.checkNativeSource(status(['/tmp/proj', '/tmp/two']), thread, lead);
  assert.throws(() => liveRestart.checkNativeSource(status(['/tmp/proj', '/tmp/other']), thread, lead), /workspace changed/);
});

test('a start that waited for an account and then finds its branch gone keeps the queued message', async () => {
  const { hub, machine } = await makeFixture();
  const at = new Date(Date.now() - 1000).toISOString();
  const queued = { id: 'held-1', text: 'queued words', source: 'user', at };
  const lead = { name: 'wc-aaaaaaaaaaaa-lead', role: 'lead', token: 't', live: true, ready: false, status: 'waiting', waiting_until: at, created_at: at, queue: [queued], pending_start: { role: 'lead', brief: '', tier: 'top' } };
  await hub.save({ id: 'aaaaaaaaaaaa', project: '/tmp/proj', machine: 'hub', base_branch: 'gone', default_branch: 'gone', sessions: [lead], cards: [], queues: { [lead.name]: [queued] }, sent: [], pinned: {} });
  machine.startHandler = () => { throw Object.assign(new Error('gone is gone'), { status: 422, code: 'base_missing', branch: 'gone' }); };
  await require('../app/sessions.js').retryWaiting(hub);
  const failed = await hub.thread('aaaaaaaaaaaa');
  assert.deepEqual(failed.base_problem, { code: 'base_missing', message: 'gone is gone', branch: 'gone' });
  assert.deepEqual(failed._base_held, [queued]);
  assert.deepEqual(failed.sessions[0].queue, []);
});

const quiet = require('../app/quiet.js');
const restartAction = { action: 'stop-and-restart' };

async function restartCardFixture({ ended = false, native = false, member = false, ...options } = {}) {
  const f = await makeFixture(options);
  const { hub, machine } = f;
  const now = Date.now();
  hub.now = () => now;
  if (member) await seedLiveThread(hub, {
    id: 'coordinator', package: { rev: 1, confirmed_rev: 1, items: [{ id: 'item', thread: 't1' }] },
  });
  const thread = await seedLiveThread(hub, member ? { package_of: 'coordinator', package_item: 'item' } : {});
  const lead = thread.sessions[0];
  thread.active_lead = lead.name;
  lead.queue = thread.queues[lead.name] = [{ id: 'queued-on-old-lead', text: 'Preserve this request', source: 'user' }];
  if (ended) Object.assign(lead, { live: false, ready: false, status: 'ended' });
  if (native) {
    Object.assign(lead, { transport: 'native', native_runtime: { version: 1 }, session_instance: 'old-instance', pane_generation: 1 });
    machine.status.agent_transport = 'native';
    machine.status.native_restart_protocol = 1;
    machine.status.native_restart_sessions = [{ name: lead.name, instance: lead.session_instance }];
    machine.startHandler = body => ({
      name: body.name, role: body.role, thread_id: body.thread_id, restart_attempt: body.restart_attempt,
      cli: body.cli, account: body.account.id, model: body.model, worktree: body.worktree, status: 'ready',
      transport: 'native', native_runtime: { version: 1 }, session_instance: 'new-instance', pane_generation: 1,
    });
  }
  if (lead.live) machine.sessions.set(lead.name, { ...lead, thread_id: thread.id, running: true });
  await quiet.report(hub, thread, lead, ended ? 'ended' : 'turn_failed');
  await hub.save(thread);
  await quiet.checkQuiet(hub);
  const read = () => hub.thread(thread.id);
  const card = () => read().then(saved => saved.cards.find(item => item.reason === 'lead_restart'));
  const cardId = (await card())?.id;
  assert.ok(cardId);
  return {
    ...f, lead, thread, read, card, cardId,
    press: (by, input = restartAction) => hub.press(thread.id, cardId, input, by),
    // The press leaves the set before it saves its outcome, under the same lock.
    async settled() { await until(async () => !hub._leadRestartCalls?.has(thread.id)); await hub.withThread(thread.id, async () => {}); },
    countStarts: () => machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST').length,
  };
}

async function assertCardRestartSucceeded(f) {
  await f.settled();
  await quiet.checkQuiet(f.hub);
  const saved = await f.read();
  const lead = saved.sessions.find(s => s.name === saved.active_lead);
  assert.notEqual(lead?.name, f.lead.name);
  assert.equal(lead?.live, true);
  assert.equal(saved.sessions.find(s => s.name === f.lead.name).live, false);
  const messages = [...lead.queue, ...(saved.sent || []).filter(entry => entry.session === lead.name)];
  assert.equal(messages.filter(entry => entry.id === 'queued-on-old-lead').length, 1);
  assert.equal((await f.card())?.resolved_by, 'app');
  return lead;
}

test('Restart lead 8: live terminal, live native and ended leads keep the queued message once', async t => {
  for (const [kind, options] of [['terminal', {}], ['native', { native: true }], ['ended', { ended: true }]]) {
    await t.test(kind, async () => {
      const f = await restartCardFixture(options);
      assert.deepEqual(await f.press(), { ok: true, state: 'running' });
      const lead = await assertCardRestartSucceeded(f);
      if (options.native) assert.equal(lead.transport, 'native');
      assert.equal(f.countStarts(), 1);
    });
  }
});

test('Restart lead 9: simultaneous presses start one lead for ordinary and package member threads', async t => {
  for (const member of [false, true]) await t.test(member ? 'package member' : 'ordinary', async () => {
    const f = await restartCardFixture({ member });
    const presses = await withTimeout(Promise.all([f.press(), f.press()]), 1000, 'simultaneous presses');
    assert.deepEqual(presses, [{ ok: true, state: 'running' }, { ok: true, state: 'running' }]);
    await assertCardRestartSucceeded(f);
    assert.equal(f.countStarts(), 1);
  });
});

test('Restart lead 10: a refusal and an asynchronously failed launch retain the reason and allow retry', async t => {
  await t.test('throws', async () => {
    const f = await restartCardFixture();
    f.machine.status.live_restart = 0;
    await f.press();
    await f.settled();
    const failed = await f.card();
    assert.equal(failed.answered, false);
    assert.equal(failed.body, 'That restart did not work: machine service does not support live restart; update it first. Try again.');
    f.machine.status.live_restart = 1;
    await f.press('assistant', { ...restartAction, attribution: 'project-lead' });
    await assertCardRestartSucceeded(f);
    assert.equal(f.countStarts(), 1);
  });
  await t.test('fails later', async () => {
    const f = await restartCardFixture();
    f.machine.inspectHandler = () => ({ state: 'starting' });
    await f.press();
    await f.settled();
    assert.equal((await f.read())._live_restart.state, 'pending');
    assert.equal((await f.card()).body, 'The lead is being restarted.');
    f.machine.inspectHandler = (name) => ({ state: 'stopped', session: f.machine.sessions.get(name) });
    await liveRestart.reconcileThread(f.hub, f.thread.id);
    await quiet.checkQuiet(f.hub);
    const failed = await f.read();
    assert.equal(failed._live_restart.state, 'failed');
    assert.equal((await f.card()).answered, false);
    assert.ok((await f.card()).body.includes(failed._live_restart.error));
    f.machine.inspectHandler = null;
    await f.press();
    await assertCardRestartSucceeded(f);
    assert.equal(f.countStarts(), 2);
  });
});

test('an ordinary restart refused before creating a session offers Restart lead for the old lead', async t => {
  const { hub, machine } = await makeFixture();
  t.after(() => hub.close());
  const thread = await seedLiveThread(hub);
  const [lead] = thread.sessions;
  Object.assign(lead, { live: false, ready: false, status: 'ended' });
  lead.queue = thread.queues[lead.name] = [{ id: 'work', source: 'user', text: 'Queued work' }];
  await hub.save(thread);
  machine.status.version = 'obsolete';
  const refusal = await api(hub, 'POST', `/threads/${thread.id}/restart`, {});
  assert.deepEqual(refusal, { status: 409, body: { error: 'machine service out of date' } });
  await quiet.checkQuiet(hub);
  const failed = await hub.thread(thread.id);
  assert.equal(failed.sessions.length, 1);
  assert.equal(failed.sessions[0]._stall.detail.error, refusal.body.error);
  const cards = failed.cards.filter(item => item.reason === 'lead_restart' && !item.answered);
  assert.deepEqual(cards.map(item => item.session), [lead.name]);
  assert.equal(cards[0].body, 'The lead stopped responding. Restarting it keeps your messages and the work so far.');

  machine.status.version = hub.codeVersion;
  const press = await api(hub, 'POST', `/threads/${thread.id}/cards/${cards[0].id}/press`, restartAction);
  assert.equal(press.status, 202);
  await until(() => !hub._leadRestartCalls.has(thread.id), { label: 'restart card press to settle' });
  await quiet.checkQuiet(hub);
  const restarted = await hub.thread(thread.id);
  assert.notEqual(restarted.active_lead, lead.name);
  assert.ok(restarted.sessions.some(item => item.name === restarted.active_lead && item.live));
  assert.equal(restarted.cards.find(item => item.id === cards[0].id).answered, true);
});

test('a failed ordinary waiting restart reports the latest lead when a slot opens', async t => {
  const accounts = [{ id: 'default-claude', cli: 'claude', logged_in: true }];
  const { hub, machine } = await makeFixture({ accounts });
  t.after(() => hub.close());
  const thread = await seedLiveThread(hub);
  const [lead] = thread.sessions;
  Object.assign(lead, { live: false, ready: false, status: 'ended' });
  lead.queue = thread.queues[lead.name] = [{ id: 'work', source: 'user', text: 'Queued work' }];
  await hub.save(thread);
  const pause = paused => settingsStore.update(hub, settings => {
    settings.accounts.find(account => account.id === 'default-claude').paused = paused;
  });
  await pause(true);
  const response = await api(hub, 'POST', `/threads/${thread.id}/restart`, {});
  assert.equal(response.status, 201);
  assert.equal(response.body.status, 'waiting');
  await quiet.checkQuiet(hub);
  assert.deepEqual((await hub.thread(thread.id)).cards.filter(item => item.reason === 'lead_restart'), []);

  await pause(false);
  machine.startHandler = () => { throw Object.assign(new Error('slot launch refused'), { status: 400 }); };
  await require('../app/sessions.js').retryWaiting(hub);
  await quiet.checkQuiet(hub);
  const saved = await hub.thread(thread.id);
  const latest = saved.sessions.at(-1);
  assert.equal(latest.name, response.body.name);
  assert.equal(latest.status, 'failed');
  assert.equal(latest._stall.detail.error, 'slot launch refused');
  assert.deepEqual(saved.cards.filter(item => item.reason === 'lead_restart' && !item.answered).map(item => item.session), [latest.name]);
});

test('live restart saves a sanitized machine refusal on its replacement', async t => {
  for (const [code, status] of [['native_program', 422], ['native_settings', 422], ['native_model', 422], ['native_exit', 422], ['unknown', 422], ['unknown', 600]]) await t.test(`${code} ${status}`, async t => {
    const { hub, machine } = await makeFixture();
    t.after(() => hub.close());
    const thread = await seedLiveThread(hub);
    const lead = thread.sessions[0];
    machine.sessions.set(lead.name, { ...lead, thread_id: thread.id });
    machine.startHandler = () => { throw Object.assign(new Error('private details'), { status, code }); };
    const response = await api(hub, 'POST', `/threads/${thread.id}/restart`, { expected_lead: lead.name, attempt_id: 'refused' });
    assert.equal(response.body.state, 'failed');
    const saved = await hub.thread(thread.id);
    assert.deepEqual(saved.sessions.find(item => item.name === response.body.replacement).start_failure,
      { code: code === 'unknown' ? null : code, status: status <= 599 ? status : null });
  });
});

test('an unlaunched live replacement exposes one Restart lead card', async t => {
  for (const status of [400, 503]) await t.test(status === 400 ? 'machine refuses launch' : 'retirement confirms absent launch', async t => {
    const { hub, machine } = await makeFixture();
    t.after(() => hub.close());
    const thread = await seedLiveThread(hub);
    const [lead] = thread.sessions;
    machine.sessions.set(lead.name, { ...lead, thread_id: thread.id });
    machine.startHandler = () => { throw Object.assign(new Error('launch unavailable'), { status }); };
    const response = await api(hub, 'POST', `/threads/${thread.id}/restart`, {
      expected_lead: lead.name, attempt_id: 'replacement-was-never-started',
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.state, 'failed');
    if (status === 503) assert.ok(machine.calls.some(call => call.body?.action === 'retire'));
    assert.equal(machine.sessions.has(response.body.replacement), false);
    await quiet.checkQuiet(hub);
    const saved = await hub.thread(thread.id);
    const latest = saved.sessions.at(-1);
    assert.equal(latest.name, response.body.replacement);
    assert.equal(latest._stall.detail.error, response.body.error);
    assert.deepEqual(saved.cards.filter(item => item.reason === 'lead_restart' && !item.answered).map(item => item.session), [latest.name]);
  });
});

test('a failed first start returns the thread and keeps the user message on its lead', async t => {
  const { dir, hub, machine } = await makeFixture();
  t.after(() => hub.close());
  const call = hub.client.call;
  t.mock.method(hub.client, 'call', async (host, route, ...args) => {
    if (route.startsWith('/v1/projects?check=')) return { checked: { ok: true, path: dir } };
    return call(host, route, ...args);
  });
  machine.startHandler = () => { throw Object.assign(new Error('first launch refused'), { status: 400 }); };
  const response = await api(hub, 'POST', '/threads', { project: dir, cli: 'claude', message: 'First user message' });
  assert.equal(response.status, 201);
  const [thread] = await hub.allThreads();
  assert.equal(response.body.id, thread.id);
  const [lead] = thread.sessions;
  assert.deepEqual([lead.status, lead.error], ['failed', 'first launch refused']);
  assert.deepEqual(lead.queue.map(item => [item.text, item.source]), [['First user message', 'user']]);
  machine.status.version = 'obsolete';
  assert.equal((await api(hub, 'POST', `/threads/${thread.id}/restart`, {})).status, 409);
  // The kept message is waiting work, so the thread offers Restart lead once.
  for (let i = 0; i < 3; i++) await quiet.checkQuiet(hub);
  const saved = await hub.thread(thread.id);
  assert.equal(saved.sessions[0].queue.length, 1);
  const cards = value => value.cards.filter(item => item.reason === 'lead_restart');
  assert.deepEqual(cards(saved).map(item => [item.session, Boolean(item.answered)]), [[lead.name, false]]);
  machine.status.version = 'commit-1';
  machine.startHandler = null;
  const restarted = await api(hub, 'POST', `/threads/${thread.id}/restart`, {});
  assert.equal(restarted.status, 201, JSON.stringify(restarted.body));
  await quiet.checkQuiet(hub);
  assert.deepEqual(cards(await hub.thread(thread.id)).map(item => [item.id, Boolean(item.answered)]), [[cards(saved)[0].id, true]]);
});

test('a first start refused for a missing branch shows only the branch problem', async t => {
  const { dir, hub, machine } = await makeFixture();
  t.after(() => hub.close());
  const call = hub.client.call;
  t.mock.method(hub.client, 'call', async (host, route, ...args) => {
    if (route.startsWith('/v1/projects?check=')) return { checked: { ok: true, path: dir } };
    return call(host, route, ...args);
  });
  machine.startHandler = () => { throw Object.assign(new Error('dev no longer exists on GitHub.'), { status: 422, code: 'base_missing', branch: 'dev' }); };
  assert.equal((await api(hub, 'POST', '/threads', { project: dir, cli: 'claude', message: 'First user message' })).status, 201);
  for (let i = 0; i < 3; i++) await quiet.checkQuiet(hub);
  const [saved] = await hub.allThreads();
  assert.deepEqual(saved.base_problem, { code: 'base_missing', message: 'dev no longer exists on GitHub.', branch: 'dev' });
  assert.deepEqual(saved._base_held.map(item => item.text), ['First user message']);
  assert.deepEqual(saved.cards, []);
});

test('restartNotNeeded and a pre-existing failed lead do not report a startup stall', async t => {
  const { hub } = await makeFixture();
  t.after(() => hub.close());
  const thread = await seedLiveThread(hub);
  const [lead] = thread.sessions;
  Object.assign(lead, { live: false, ready: false, status: 'failed', error: 'A previous launch failed' });
  lead.queue = thread.queues[lead.name] = [{ id: 'work', source: 'user', text: 'Queued work' }];
  await hub.save(thread);
  await quiet.checkQuiet(hub);
  assert.equal((await hub.thread(thread.id)).sessions[0]._stall, undefined);

  const restart = t.mock.method(require('../app/threads.js'), 'restartLead', async () => {
    throw Object.assign(new Error('The lead no longer needs this restart'), { status: 409, restartNotNeeded: true });
  });
  const response = await api(hub, 'POST', `/threads/${thread.id}/restart`, {});
  assert.equal(response.status, 409);
  assert.equal(restart.mock.callCount(), 1);
  await quiet.checkQuiet(hub);
  const saved = await hub.thread(thread.id);
  assert.equal(saved.sessions[0]._stall, undefined);
  assert.deepEqual(saved.cards.filter(item => item.reason === 'lead_restart'), []);
});

test('Restart lead 11: a saved press alone does not disable the card after a hub restart', async t => {
  const f = await restartCardFixture();
  // Pause the detached continuation after the saved press, as if this process went away.
  t.mock.method(f.hub, 'runLeadRestartPress', async () => {});
  await f.press();
  const saved = await f.read();
  assert.ok((await f.card()).attempt.id);
  assert.equal(quiet.restartInProgress(f.hub, saved), true);
  const reopened = new Hub({ stateDir: f.stateDir, now: f.hub.now });
  await reopened.state.init();
  await quiet.checkQuiet(reopened);
  const fresh = await reopened.thread(f.thread.id);
  assert.equal(quiet.restartInProgress(reopened, fresh), false);
  assert.equal(fresh.cards.find(card => card.id === f.cardId).body, 'The lead stopped responding. Restarting it keeps your messages and the work so far.');
});

test('Restart lead 12: a cleared card starts nothing and an assistant press gets 403', async () => {
  const f = await restartCardFixture();
  await assert.rejects(f.press('assistant'), { status: 403 });
  await f.hub.event({ thread_id: f.thread.id, session: f.lead.name, type: 'turn-ended', delivery_id: 'finished-before-press' });
  assert.deepEqual(await f.press(), { ok: true, state: 'closed' });
  assert.equal(f.hub._leadRestartCalls?.size || 0, 0);
  assert.equal(f.countStarts(), 0);
  assert.equal((await f.read()).sessions[0].live, true);
});

test('Restart lead C8: a waiting message starts after the press and before restart admission', async () => {
  const f = await restartCardFixture();
  // The started message leaves the queue after press saves its intent. Hold the thread
  // lock until the real delivery commits so the detached restart cannot overtake it.
  const deliver = f.press().then(() => f.hub.withThread(f.thread.id, async () => {
    const saved = await f.read();
    await require('../app/sessions.js').deliver(f.hub, saved, saved.sessions[0], { coordinated: true });
  }));
  await withTimeout(deliver, 1000, 'delivery before restart admission');
  await f.settled();
  const state = await f.read();
  assert.equal(state.sessions[0].live, true);
  assert.equal(state.sessions[0].queue.length, 0);
  assert.equal((await f.card()).resolved_by, 'app');
  assert.equal(f.machine.calls.filter(call => call.route.endsWith('/submit')).length, 1);
  assert.equal(f.countStarts(), 0);
});

// Lets the press pass its own first check, then runs `change` before restart admission is granted.
function changeBeforeAdmission(f, change) {
  const admit = f.hub.withCoordinatedThread.bind(f.hub);
  let changed;
  f.hub.withCoordinatedThread = async (...args) => {
    if (!changed) { changed = true; await change(); }
    return admit(...args);
  };
  return () => changed;
}
const stopsAndStarts = f => f.machine.calls.filter(call => call.method === 'POST'
  && (call.route === '/v1/sessions' || call.route.endsWith('/restart') || call.route.endsWith('/stop'))).length;

test('Restart lead C8: a message that starts while the press waits for admission keeps the lead', async () => {
  const f = await restartCardFixture();
  const changed = changeBeforeAdmission(f, () => f.hub.withThread(f.thread.id, async () => {
    const saved = await f.read();
    assert.ok(saved.sessions[0]._stall, 'the press passed its own check with the stall still open');
    await require('../app/sessions.js').deliver(f.hub, saved, saved.sessions[0], { coordinated: true });
  }));
  await f.press();
  await f.settled();
  assert.equal(changed(), true);
  const state = await f.read();
  assert.equal(state.sessions.length, 1);
  assert.equal(state.sessions[0].live, true);
  assert.equal(state._live_restart, undefined);
  assert.equal(stopsAndStarts(f), 0);
  const card = await f.card();
  assert.equal(card.resolved_by, 'app');
  assert.equal(card.attempt, undefined);
  assert.doesNotMatch(card.body, /did not work/);
});

test('Restart lead press that is no longer needed leaves a pending succession alone', async () => {
  const f = await restartCardFixture();
  const changed = changeBeforeAdmission(f, () => f.hub.withThread(f.thread.id, async () => {
    const saved = await f.read();
    quiet.clear(saved, saved.sessions[0], 'turn', f.hub);
    saved._succession = { attempt_id: 'handover', predecessor: f.lead.name, phase: 'reserved' };
    await f.hub.save(saved);
  }));
  await f.press();
  await f.settled();
  assert.equal(changed(), true);
  const state = await f.read();
  assert.equal(state._succession.cancel_for, undefined);
  assert.equal(state._succession.decision, undefined);
  assert.equal(stopsAndStarts(f), 0);
});

test('Restart lead press starts nothing once the lead or the press it answers has changed', async t => {
  for (const ended of [false, true]) for (const change of ['lead', 'attempt', 'stall']) {
    await t.test(`${ended ? 'ended' : 'live'} lead, changed ${change}`, async () => {
      const f = await restartCardFixture({ ended });
      const changed = changeBeforeAdmission(f, () => f.hub.withThread(f.thread.id, async () => {
        const saved = await f.read();
        if (change === 'lead') {
          saved.sessions.push({ ...saved.sessions[0], name: `${f.lead.name}-2`, live: true, ready: true, status: 'ready',
            queue: [], _stall: undefined, created_at: new Date(f.hub.now() + 1000).toISOString() });
          saved.active_lead = `${f.lead.name}-2`;
        } else if (change === 'attempt') saved.cards.find(card => card.id === f.cardId).attempt.id = 'a-later-press';
        else saved.sessions[0]._stall.id = 'a-later-stall';
        await f.hub.save(saved);
      }));
      await f.press();
      await f.settled();
      assert.equal(changed(), true);
      assert.equal(stopsAndStarts(f), 0);
      assert.equal((await f.read())._live_restart, undefined);
      if (change === 'lead') assert.equal((await f.card()).resolved_by, 'app');
      else assert.doesNotMatch((await f.card()).body, /did not work/);
    });
  }
});

test('Archive closes the Restart lead card and a press waiting for admission starts nothing', async t => {
  const archive = require('../app/archive-confirmed.js');
  for (const ended of [false, true]) for (const route of ['archive', 'archive-confirmed']) {
    await t.test(`${ended ? 'ended' : 'live'} lead, ${route}`, async () => {
      const f = await restartCardFixture({ ended });
      f.hub.archiveAutoSchedule = false;
      const seeded = await f.read();
      seeded.cards.push({ id: 'start-problem-card', kind: 'needs', reason: 'start_problem', system: true, answered: false });
      await f.hub.save(seeded);
      const save = f.hub.save.bind(f.hub);
      const openWhenArchived = [];
      f.hub.save = async (thread, ...rest) => {
        if (thread.archived) openWhenArchived.push(thread.cards.some(card => card.reason === 'lead_restart' && !card.answered));
        return save(thread, ...rest);
      };
      let before;
      const changed = changeBeforeAdmission(f, async () => {
        const body = route === 'archive' ? {} : { confirmation_id: 'archive-the-card', incarnation: archive.incarnationOf(await f.read()) };
        const reply = await api(f.hub, 'POST', `/threads/${f.thread.id}/${route}`, body);
        assert.ok([200, 202].includes(reply.status), JSON.stringify(reply.body));
        const card = await f.card();
        const problem = (await f.read()).cards.find(item => item.id === 'start-problem-card');
        assert.equal(problem.answered, true);
        assert.equal(problem.resolved_note, 'Thread archived');
        assert.equal(card.answered, true);
        assert.equal(card.resolved_by, 'app');
        assert.equal(card.resolved_note, 'Thread archived');
        assert.equal(card.attempt, undefined);
        before = stopsAndStarts(f);
      });
      await f.press();
      await f.settled();
      assert.equal(changed(), true);
      assert.ok(!openWhenArchived.includes(true), 'the archive and the closed card are one save');
      assert.equal(stopsAndStarts(f), before);
      assert.equal((await f.read())._live_restart?.state, undefined);
      const restored = await f.read();
      restored.archived = false;
      quiet.syncRestartCards(f.hub, restored);
      assert.equal(restored.cards.find(card => card.id === f.cardId).resolved_note, 'Thread archived');
      const reopened = new Hub({ stateDir: f.stateDir, now: f.hub.now });
      await reopened.state.init();
      assert.equal((await reopened.thread(f.thread.id)).cards.find(card => card.id === f.cardId).answered, true);
    });
  }
});

test('Restart lead C9: an ended lead waits for a slot, closes on success and can retry failure', async t => {
  for (const fail of [false, true]) await t.test(fail ? 'slot start fails' : 'slot start succeeds', async () => {
    const f = await restartCardFixture({ ended: true, accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }] });
    const pauseAccount = paused => settingsStore.update(f.hub, settings => {
      settings.accounts.find(account => account.id === 'default-claude').paused = paused;
    });
    await pauseAccount(true);
    await f.press();
    await f.settled();
    const waiting = await f.read();
    assert.equal(waiting.sessions.at(-1).status, 'waiting');
    assert.equal(quiet.restartInProgress(f.hub, waiting), true);
    assert.equal((await f.card()).body, 'The lead is being restarted.');
    assert.deepEqual(await f.press(), { ok: true, state: 'running' });
    assert.equal(f.countStarts(), 0);
    await pauseAccount(false);
    if (fail) f.machine.startHandler = () => { throw Object.assign(new Error('slot launch refused'), { status: 400 }); };
    await require('../app/sessions.js').retryWaiting(f.hub);
    await quiet.checkQuiet(f.hub);
    if (fail) {
      assert.equal((await f.card()).body, 'That restart did not work: slot launch refused. Try again.');
      assert.equal(quiet.restartInProgress(f.hub, await f.read()), false);
      f.machine.startHandler = null;
      await f.press();
    }
    await assertCardRestartSucceeded(f);
    assert.equal(f.countStarts(), fail ? 2 : 1);
  });
});

test('a start-problem placement refuses a live restart before stopping its lead', async t => {
  const { hub, machine } = await makeFixture();
  t.after(() => hub.close());
  const thread = await seedLiveThread(hub);
  machine.status.native_starts = { default: { lead: { required: true, clis: ['claude'] } } };
  machine.status.claude = { installed: false, logged_in: true, tool_observation: 'missing' };
  const result = await api(hub, 'POST', `/threads/${thread.id}/restart`, { expected_lead: thread.sessions[0].name, attempt_id: 'blocked-start' });
  assert.equal(result.status, 409);
  assert.match(result.body.error, /Claude Code on hub is not installed/);
  const saved = await hub.thread(thread.id);
  assert.equal(saved.sessions[0].live, true);
  assert.equal(saved._live_restart, undefined);
  assert.equal(machine.calls.some(call => call.route.endsWith('/restart') && call.body?.action === 'stop'), false);
});

test('a program becoming unavailable after the stop leaves one waiting card until restart succeeds', async t => {
  const { hub, machine } = await makeFixture();
  t.after(() => hub.close());
  const thread = await seedLiveThread(hub);
  machine.status.native_starts = { default: { lead: { required: true, clis: ['claude'] } } };
  machine.status.claude = { installed: true, logged_in: true, version: '2.1.358', tool_observation: 'ready' };
  machine.stopHandler = name => {
    machine.sessions.delete(name);
    machine.status.claude = { installed: false, logged_in: true, tool_observation: 'missing' };
    require('../app/usage.js').clearCache(hub);
    return { state: 'stopped' };
  };
  const result = await api(hub, 'POST', `/threads/${thread.id}/restart`, { expected_lead: thread.sessions[0].name, attempt_id: 'status-changed' });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  let saved = await hub.thread(thread.id);
  const card = saved.cards.find(item => item.reason === 'start_problem' && !item.answered);
  assert.ok(card);
  assert.equal(saved.cards.filter(item => item.reason === 'start_problem' && !item.answered).length, 1);
  assert.equal(saved.cards.some(item => item.blocker_type === 'sign_in' && !item.answered), false);
  assert.equal(machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST').length, 0);
  machine.status.claude = { installed: true, logged_in: true, version: '2.1.358', tool_observation: 'ready' };
  require('../app/usage.js').clearCache(hub);
  await hub.press(thread.id, card.id, { action: 'try-again' });
  await until(async () => {
    await require('../app/sessions.js').retryWaiting(hub);
    saved = await hub.thread(thread.id);
    return saved.cards.find(item => item.id === card.id)?.answered;
  }, { timeoutMs: 1000 });
  assert.equal(machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST').length, 1);
});

test('live restart drops an inherited blocked Antigravity pool for a usable AI', async t => {
  const { hub, machine } = await makeFixture();
  t.after(() => hub.close());
  const thread = await seedLiveThread(hub);
  Object.assign(thread, { cli: 'agy', provider: 'gemini' });
  Object.assign(thread.sessions[0], { cli: 'agy', provider: 'gemini', account: 'default-gemini', model: 'claude-sonnet-5', quota_pool: 'third-party' });
  await hub.save(thread);
  Object.assign(machine.status, {
    native_starts: { default: { lead: { required: true, clis: ['claude'] } } },
    claude: { installed: true, logged_in: true, version: '2.1.358', tool_observation: 'ready' },
    agy: { installed: false, logged_in: true, tool_observation: 'missing' },
    accounts: [{ id: 'default-gemini', cli: 'agy', logged_in: true }, { id: 'default-claude', cli: 'claude', logged_in: true }],
  });
  const result = await api(hub, 'POST', `/threads/${thread.id}/restart`, { expected_lead: thread.sessions[0].name, attempt_id: 'blocked-pool' });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const posts = machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST');
  assert.equal(posts.length, 1);
  assert.equal(posts[0].body.cli, 'claude');
  assert.equal(posts[0].body.quota_pool, undefined);
});

test('quota alone leaves a live restart waiting after its original lead stops', async t => {
  const { hub, machine } = await makeFixture();
  t.after(() => hub.close());
  const thread = await seedLiveThread(hub);
  const wait = { reason: 'Claude quota exhausted', until: null, provider: 'claude' };
  t.mock.method(require('../app/balancer.js'), 'choose', async () => ({ wait }));
  const result = await api(hub, 'POST', `/threads/${thread.id}/restart`, { expected_lead: thread.sessions[0].name, attempt_id: 'quota-only' });
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const saved = await hub.thread(thread.id);
  assert.equal(saved.sessions[0].live, false);
  assert.equal(saved.sessions.find(item => item.role === 'lead' && item.live).status, 'waiting');
  assert.equal(saved.cards.some(item => item.reason === 'start_problem' && !item.answered), false);
  assert.equal(machine.calls.filter(call => call.route.endsWith('/restart') && call.body?.action === 'stop').length, 1);
  assert.equal(machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST').length, 0);
});
