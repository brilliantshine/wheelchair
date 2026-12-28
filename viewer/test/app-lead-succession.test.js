'use strict';

require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { makeTemp } = require('../../test-support/run-dir.js');
const { startMachine } = require('./helpers/app-machine.js');
const { Hub, handle } = require('../app/hub.js');
const sessions = require('../app/sessions.js');
const settings = require('../app/settings.js');
const usage = require('../app/usage.js');
const succession = require('../app/succession.js');
const { appError } = require('../app/state.js');

const leadName = 'wc-t1-lead';
const expires = () => new Date(Date.now() + 3_600_000).toISOString();

async function until(check) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  assert.fail('succession did not reach the expected state within five seconds');
}

async function post(hub, route, body, expected = 202) {
  const url = new URL(`http://localhost/wheelchair/api/${route.startsWith('sessions/') ? route : `threads/t1/${route}`}`);
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: url.pathname, headers: {} });
  const response = { setHeader() {}, writeHead(status) { this.status = status; }, end() {} };
  try { await handle(hub, request, response, url); }
  catch (error) { response.status = error.status; if (!response.status) throw error; }
  assert.equal(response.status, expected);
}

async function fixture(t, { provider = 'claude', capability = 1, alternate = true, fallback = false } = {}) {
  function prepareIdleStarts(fake) {
    const register = fake.sessions.set.bind(fake.sessions);
    t.mock.method(fake.sessions, 'set', (name, pane) => {
      // Publish idle panes as starting before the fake machine sends the launch reply.
      if (pane.idle_start && !fake.sessions.has(name)) {
        pane.status = 'starting';
        fake.leadInputs.set(name, { receipts: new Map(), status: {
          protocol: 1, enrolled: false, account: pane.account.id, pane_generation: 1,
          session_instance: name, turn_id: null, idle_boundary: 'candidate-idle',
        } });
      }
      return register(name, pane);
    });
  }
  let machine = await startMachine();
  prepareIdleStarts(machine);
  t.after(() => machine.stop());
  Object.assign(machine.status, { live_restart: 1, lead_succession: capability, lead_input_protocol: 1, pi: { installed: true, logged_in: true } });
  const cli = provider === 'openrouter' ? 'pi' : 'claude';
  const account = `default-${provider}`;
  machine.status.accounts = [{ id: account, cli, logged_in: true }];
  if (alternate) machine.status.accounts.push({ id: 'claude-two', cli: 'claude', logged_in: true });
  if (fallback) machine.status.accounts.push({ id: 'default-gpt', cli: 'codex', logged_in: true }, { id: 'default-openrouter', cli: 'pi', logged_in: true });

  const dir = await makeTemp('succession-engine-');
  const f = {
    get machine() { return machine; }, starts: [], inspections: [], switches: [], fences: [], fenceHubs: [], fenced: new Set(),
    aborted: new Set(), retired: new Set(), retireCount: 0, abortCalls: 0, releases: 0,
    activated: new Set(), stopped: [], enrolled: [], inputs: [],
  };
  const promote = succession.promote;
  t.mock.method(succession, 'promote', async (hub, id, attempt) => {
    if (hub === f.hub) await f.beforePromote?.();
    if (hub !== f.hub || !f.holdPromotion) return promote(hub, id, attempt);
  });
  async function open() {
    const hub = new Hub({ stateDir: dir, root: path.resolve(__dirname, '../..'), codeVersion: machine.status.version });
    await hub.state.init();
    const prepare = hub.client.prepareCall.bind(hub.client);
    const call = async (...args) => (await prepare(...args))();
    hub.client.prepareCall = async (host, route, method, body, ...args) => {
      const [pathname, query] = route.split('?');
      if (new URLSearchParams(query).has('cleanup_thread_id') || body?.kind === 'initialize'
          || (pathname.endsWith('/restart') && ['stop', 'retire'].includes(body?.action))) {
        return () => hub.client.call(host, pathname, method, body, ...args);
      }
      return prepare(host, route, method, body, ...args);
    };
    hub.client.call = async (host, route, method, body, timeout) => {
      if (route === '/v1/sessions' && method === 'POST') {
        f.starts.push(structuredClone(body));
        if (f.launchRefusal) throw typeof f.launchRefusal === 'object' ? f.launchRefusal : appError(422, 'start refused');
        if (f.beforeStart) await f.beforeStart(body);
        if (f.aborted.has(body.restart_attempt)) {
          f.lateLaunchRefused = true;
          throw appError(409, 'succession attempt aborted');
        }
        const started = await call(host, route, method, body, timeout);
        if (f.loseLaunchReply) throw new Error('socket closed');
        return started;
      }
      if (route.endsWith('/restart')) {
        f.inspections.push(structuredClone(body));
        const pane = machine.sessions.get(route.split('/')[3]);
        const id = body.restart_attempt;
        if (body.action === 'stop') {
          assert.equal(id, undefined);
          if (!pane) return { state: 'absent' };
          if (pane.running) f.stopped.push(pane.name);
          pane.running = false;
          return { state: 'stopped' };
        }
        if (f.retired.has(id)) return { state: 'retired' };
        if (body.action === 'retire') {
          assert.equal(pane?.restart_attempt, id);
          f.retired.add(id);
          pane.running = false;
          return { state: 'retired' };
        }
        if (!pane) return { state: 'absent' };
        assert.equal(pane.restart_attempt, id);
        return { state: pane.running ? 'running' : 'stopped', session: { ...pane, account: pane.account?.id || pane.account } };
      }
      if (route.endsWith('/succession')) {
        const id = body.attempt_id;
        if (body.action === 'status') return { state: f.aborted.has(id) ? 'aborted' : f.activated.has(id) ? 'activated' : 'none' };
        if (body.action === 'activate') {
          if (f.refuseActivation) throw new Error('machine unavailable');
          assert.equal(machine.sessions.get(route.split('/')[3]).restart_attempt, id);
          f.activated.add(id);
          return { state: 'activated' };
        }
        if (body.action === 'fence') {
          const saved = await f.saved();
          assert.match(route, new RegExp(`/${saved._succession.predecessor}/succession$`));
          f.fences.push(id);
          f.fenceHubs.push(hub);
          await f.beforeFence?.(id);
          if (f.aborted.has(id)) throw appError(409, 'succession attempt aborted');
          if (f.busyFence) throw appError(409, 'lead input or turn unsettled');
          f.fenced.add(id);
          return { state: 'fenced', cards_pending: f.cardsPending || 0, pane_generation: 1 };
        }
        assert.equal(body.action, 'abort');
        f.abortCalls++;
        if (f.refuseAbort) throw new Error('machine unavailable');
        f.aborted.add(id);
        if (f.fenced.delete(id)) f.releases++;
        if (!f.retired.has(id)) f.retireCount++;
        f.retired.add(id);
        machine.sessions.delete(route.split('/')[3]);
        if (f.loseAbortReply) throw new Error('lost abort reply');
        return { state: 'aborted' };
      }
      if (route.startsWith('/v1/lead-input/') && method === 'POST' && !route.endsWith('/finalize')) {
        const [, , , name, action] = route.split('/');
        const info = machine.leadInputs.get(name);
        if (name !== leadName && action === 'enroll' && info) {
          assert.ok(f.activated.has(machine.sessions.get(name).restart_attempt));
          f.enrolled.push(name);
          Object.assign(info.status, { enrolled: true, enrollment_id: body.enrollment_id });
          return { ...info.status };
        }
        if (action === 'submit') {
          if (body.id === f.unreachableSubmitId) throw new Error('submit acknowledgement unavailable');
          f.inputs.push({ name, ...structuredClone(body) });
          const result = await call(host, route, method, body, timeout);
          if (body.kind === 'initialize' && f.loseInitReply) {
            f.loseInitReply = false;
            throw new Error('initialization reply lost');
          }
          return result;
        }
      }
      if (route.endsWith('/switch')) f.switches.push(body);
      return call(host, route, method, body, timeout);
    };
    f.hub = hub;
    t.after(() => hub.close());
  }
  await open();
  f.restart = async () => { await f.hub.close(); await open(); };
  const registerMachine = () => fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));
  await registerMachine();
  await settings.update(f.hub, config => {
    config.accounts.push({ id: 'claude-two', provider: 'claude', name: 'Claude two', plan: 'unknown', weight: 1 });
    config.lead_order = ['openrouter', 'gpt', 'claude', 'any'];
  });
  const now = new Date().toISOString();
  const lead = {
    name: leadName, role: 'lead', cli, provider, account, live: true, ready: true, status: 'ready',
    model: 'original-model', effort: 'high', turn_ended: true, queue: [], created_at: now,
    pane_generation: 1, session_instance: 'lead-instance',
    _lead_input_enrollment: { state: 'committed', id: 'lead-enrollment' },
  };
  machine.sessions.set(leadName, { ...lead, running: true });
  const admission = { protocol: 1, enrolled: true, enrollment_id: 'lead-enrollment', account,
    pane_generation: 1, session_instance: 'lead-instance', turn_id: null, idle_boundary: 'idle-0' };
  const receipts = new Map();
  machine.leadInputs.set(leadName, { status: admission, receipts });
  await f.hub.save({ id: 't1', title: 'Succession', machine: 'hub', project: dir, worktree: dir, branch: 'wc/t1',
    cli, provider, created_at: now, user_at: now, cards: [], pinned: {}, sessions: [lead], queues: {} });
  f.admission = admission;
  f.receipts = receipts;
  f.restartMachine = async () => {
    const old = machine;
    await old.stop();
    machine = await startMachine();
    Object.assign(machine.status, old.status);
    for (const [name, session] of old.sessions) machine.sessions.set(name, structuredClone(session));
    prepareIdleStarts(machine);
    machine.leadInputs.set(leadName, { status: admission, receipts });
    await registerMachine();
  };
  f.saved = () => f.hub.thread('t1');
  f.complete = async (name, changes = {}) => {
    const { status, receipts } = machine.leadInputs.get(name);
    const receipt = await until(async () => {
      const active = status.turn_id && [...receipts.values()].find(item => item.turn_id === status.turn_id);
      if (!active) return false;
      const saved = await f.saved();
      const target = inSession(saved, name);
      return (target?.init_gate?.submit_id === active.id || saved.sent?.some(entry => entry.submit_id === active.id)) && active;
    });
    const turnId = receipt.turn_id;
    const event = { type: 'turn-ended', thread_id: 't1', session: name, pane_generation: 1,
      delivery_id: `completed-${turnId}`, receipt_turn_id: turnId, ...changes };
    Object.assign(receipt, { turn_state: 'ended', completion: event });
    status.turn_id = null;
    status.idle_boundary = `idle-after-${turnId}`;
    return f.hub.event(event);
  };
  f.change = fn => f.hub.withThread('t1', async () => {
    const thread = await f.saved();
    await fn(thread, thread.sessions[0]);
    await f.hub.save(thread);
  });
  f.low = () => usage.record(f.hub, { account, provider, at: new Date().toISOString(), week: { used: 98, resets_at: expires() } });
  f.usage = () => sessions.retryWaiting(f.hub);
  f.message = text => post(f.hub, 'messages', { text });
  f.submits = () => machine.sessions.get(leadName).submits || [];
  f.op = async () => (await f.saved())._succession;
  f.waitStart = () => until(() => f.starts.length > 0 && f.machine.sessions.has(f.starts[0].name));
  f.ready = (op, extra) => {
    if (!extra?.restart_attempt && machine.sessions.has(op.candidate)) machine.sessions.get(op.candidate).status = 'ready';
    return f.hub.event({ type: 'ready', thread_id: 't1', session: op.candidate,
      restart_attempt: op.attempt_id, idle_start: true, pane_generation: 1, ...extra });
  };
  return f;
}

test('empty queue stays quiet, then a message reserves before any submission', async t => {
  const f = await fixture(t);
  await f.low();
  await f.usage();
  assert.equal(await f.op(), undefined);
  await f.message('first queued message');
  const op = await f.op();
  assert.equal(op.state, 'pending');
  assert.deepEqual(f.submits(), []);
  await f.message('arrived during preparation');
  await f.change(thread => { thread.cards.push({ id: 'question', kind: 'question' }); });
  await post(f.hub, 'cards/question/press', { action: 'answered', value: 'card answer' });
  const saved = await f.saved();
  assert.deepEqual(saved.sessions[0].queue.map(entry => entry.text), ['first queued message', 'arrived during preparation', '[card question] answered: card answer']);
  assert.deepEqual(saved.sessions[1].queue, []);
  await f.waitStart();
  assert.equal(f.starts[0].idle_start, true);
  assert.equal(f.starts[0].restart_attempt, op.attempt_id);
  assert.equal(f.starts[0].worktree, saved.worktree);
  assert.equal(f.starts[0].branch, saved.branch);
});

test('quiet, waiting-for-Collin and finished threads do not start on usage alone', async t => {
  const f = await fixture(t);
  await f.low();
  for (const kind of [null, 'question', 'done']) {
    await f.change((thread, lead) => {
      lead.finished = kind === 'done';
      thread.cards = kind ? [{ kind, id: kind, session: leadName }] : [];
    });
    await f.usage();
    assert.equal(await f.op(), undefined, kind || 'quiet');
  }
  assert.deepEqual(f.starts, []);
});

for (const [label, options] of [
  ['no eligible successor', { alternate: false }],
  ['Pi/OpenRouter predecessor', { provider: 'openrouter' }],
  ['machine without succession support', { capability: undefined }],
]) {
  test(`${label} preserves ordinary delivery`, async t => {
    const f = await fixture(t, options);
    if (options.provider === 'openrouter') await f.change((_thread, lead) => { delete lead._lead_input_enrollment; });
    if (label === 'machine without succession support') delete f.machine.status.lead_succession;
    await f.low();
    await f.message('deliver here');
    assert.equal(await f.op(), undefined);
    assert.equal(f.submits().length, 1);
    assert.match(f.submits()[0], /^deliver here/);
  });
}

test('reserves the same model and effort on another account', async t => {
  const f = await fixture(t);
  await f.low();
  await f.message('queued');
  const op = await f.op();
  assert.deepEqual(op.account, { id: 'claude-two', name: 'Claude two' });
  assert.equal(op.provider, 'claude');
  assert.equal(op.model, 'original-model');
  assert.equal(op.effort, 'high');
  await f.waitStart();
  assert.deepEqual(f.starts[0].account, { id: 'claude-two', dir: '~/.wheelchair/accounts/claude-two' });
  assert.equal(f.starts[0].model, op.model);
});

test('falls back through the ladder to a receipt-capable provider', async t => {
  const f = await fixture(t, { alternate: false, fallback: true });
  await f.low();
  await f.message('queued');
  const op = await f.op();
  assert.equal(op.provider, 'gpt');
  const expected = await sessions.resolveModel(f.hub, 'codex', 'lead', 'top', await f.saved());
  assert.equal(op.model, expected.model);
  assert.equal(op.effort, expected.effort ?? null);
  await f.waitStart();
  assert.equal(f.starts[0].cli, 'codex');
  assert.equal(f.starts[0].account.id, 'default-gpt');
});

test('duplicate usage and ready events keep one attempt and one readiness transition', async t => {
  const f = await fixture(t);
  await f.change((thread, lead) => {
    lead.queue = [{ text: 'queued', source: 'user', id: 'queued' }];
    thread.queues[lead.name] = lead.queue;
    lead.turn_ended = true;
  });
  await f.low();
  await Promise.all([f.usage(), f.usage(), f.usage()]);
  await f.waitStart();
  const op = await f.op();
  await f.ready(op, { restart_attempt: 'old-attempt' });
  assert.equal((await f.op()).phase, 'launch_dispatched');
  let transitions = 0;
  const save = f.hub.save.bind(f.hub);
  f.hub.save = async (thread, ...args) => {
    if (thread._succession?.phase === 'candidate_ready') transitions++;
    return save(thread, ...args);
  };
  await Promise.all([f.ready(op), f.ready(op), f.usage()]);
  await until(async () => (await f.op()).state === 'promoted');
  assert.equal(transitions, 1);
  assert.equal(f.starts.length, 1);
  assert.equal((await f.saved()).sessions.length, 2);
});

for (const failure of ['refused', 'stuck', 'deadline', 'exited']) {
  test(`${failure} launch aborts and restores predecessor delivery`, async t => {
    const f = await fixture(t);
    await f.low();
    f.launchRefusal = failure === 'refused';
    await f.message('resume on predecessor');
    const op = await f.op();
    if (!f.launchRefusal) await f.waitStart();
    if (failure === 'stuck') await f.hub.event({ type: 'stuck', thread_id: 't1', session: op.candidate });
    if (failure === 'deadline') await f.change(thread => { thread._succession.deadline_at = new Date(0).toISOString(); });
    if (failure === 'exited') f.machine.sessions.get(op.candidate).running = false;
    await until(async () => {
      await f.hub.retryQueues();
      return (await f.op()).state === 'aborted' && f.submits().length === 1;
    });
    assert.equal(f.retireCount, 1);
    assert.equal(f.aborted.has(op.attempt_id), true);
    await f.ready(op);
    const saved = await f.saved();
    assert.equal(saved.sessions[1].succession_failed, op.attempt_id);
    assert.equal(saved.sessions[1].live, false);
    assert.equal(saved.sessions[1].ready, false);
    assert.equal(saved.lead_succession, undefined);
    assert.match(f.submits()[0], /^resume on predecessor/);
  });
}

test('missing-pane poll leaves an unregistered launch to succession', async t => {
  const f = await fixture(t);
  await f.low();
  let release;
  f.beforeStart = () => new Promise(resolve => { release = resolve; });
  try {
    await f.message('queued');
    await until(() => release);
    await f.hub.pollDead();
    const op = await f.op();
    const candidate = (await f.saved()).sessions[1];
    assert.equal(op.phase, 'launch_dispatched');
    assert.equal(candidate.live, true);
    assert.equal(candidate.status, 'starting');
    assert.equal(candidate.succession_candidate, op.attempt_id);
    await f.change(thread => { thread._succession.deadline_at = new Date(0).toISOString(); });
    await f.hub.retryQueues();
    assert.equal((await f.op()).state, 'aborted');
    assert.equal(f.retired.has(op.attempt_id), true);
    release();
    await until(() => f.lateLaunchRefused);
    await f.ready(op);
    assert.equal(f.machine.sessions.has(op.candidate), false);
    assert.equal((await f.saved()).sessions[1].ready, false);
  } finally { release?.(); }
});

test('restart inspects a dispatched launch and reconciles a persisted abort exactly once', async t => {
  const f = await fixture(t);
  f.holdPromotion = true;
  await f.low();
  f.loseLaunchReply = true;
  await f.message('queued across restart');
  await f.waitStart();
  const op = await f.op();
  await f.restart();
  const candidate = f.machine.sessions.get(op.candidate);
  candidate.status = 'ready';
  await f.usage();
  await until(async () => (await f.op()).phase === 'ready_to_promote');
  assert.equal(f.starts.length, 1);
  assert.ok(f.inspections.some(body => body.restart_attempt === op.attempt_id && body.action === 'inspect'));

  f.refuseAbort = true;
  await f.hub.event({ type: 'stuck', session: op.candidate, thread_id: 't1' });
  await until(() => f.abortCalls > 0);
  assert.equal((await f.op()).decision, 'aborted');
  assert.equal((await f.op()).state, 'pending');
  await f.restart();
  f.refuseAbort = false;
  await f.usage();
  assert.equal((await f.op()).state, 'aborted');
  assert.equal(f.retireCount, 1);
  await f.restart();
  await f.usage();
  assert.equal(f.retireCount, 1);
  assert.equal(f.starts.length, 1);
});

test('limit during preparation stays owned across abort and retries before the ordinary hold', async t => {
  const f = await fixture(t);
  await f.low();
  await f.message('held work');
  await f.waitStart();
  const op = await f.op();
  const limit = expires();
  await f.hub.event({ type: 'limit-hit', session: leadName, thread_id: 't1', limited_until: limit });
  assert.equal((await f.op()).limit_owned.limited_until, limit);
  assert.deepEqual(f.switches, []);
  await f.hub.event({ type: 'stuck', session: op.candidate, thread_id: 't1' });
  await until(async () => (await f.op()).state === 'aborted');
  assert.deepEqual(f.submits(), []);
  assert.equal((await f.saved()).sessions[0].limited_until, limit);
  await usage.record(f.hub, { account: 'default-claude', provider: 'claude', at: expires(), limited_until: limit, week: null, five_hour: null });
  await f.hub.retryQueues();
  const next = await f.op();
  assert.notEqual(next.attempt_id, op.attempt_id);
  assert.equal(next.account.id, op.account.id);
  assert.equal(next.limit_owned.limited_until, limit);
  assert.deepEqual(f.submits(), []);
  await until(() => f.machine.sessions.has(next.candidate));
  await f.hub.event({ type: 'stuck', session: next.candidate, thread_id: 't1' });
  await until(async () => (await f.op()).state === 'aborted');
  await settings.update(f.hub, config => { config.accounts.find(a => a.id === 'claude-two').paused = true; });
  await f.change((thread, lead) => {
    const reset = new Date(0).toISOString();
    lead.limited_until = reset;
    thread._succession.limit_owned.limited_until = reset;
  });
  await usage.record(f.hub, { account: 'default-claude', provider: 'claude', at: new Date(Date.now() + 7_200_000).toISOString(),
    limited_until: new Date(0).toISOString(), week: null, five_hour: null });
  await f.hub.retryQueues();
  assert.equal((await f.op()).attempt_id, next.attempt_id);
  assert.equal((await f.saved()).sessions[0].limited_until, undefined);
  assert.match(f.submits()[0], /^Continue\./);
  assert.deepEqual((await f.saved()).sessions[0].queue.map(entry => entry.text), ['held work']);
});

for (const blocked of ['live Restart', 'buffered', 'unknown', 'accepted with completion and limit effects due', 'machine not idle']) {
  test(`${blocked} blocks reservation until settled`, async t => {
    const f = await fixture(t);
    await f.low();
    await f.change((thread, lead) => {
      lead.queue.push({ id: 'next', text: 'next', source: 'user' });
      if (blocked === 'live Restart') thread._live_restart = { state: 'pending', attempt_id: 'restart' };
      if (['buffered', 'unknown'].includes(blocked)) {
        lead.queue.unshift({ id: 'pinned', text: 'pinned', source: 'user', submit_id: 'pinned',
          _lead_input: { protocol: 'enrolled', state: blocked, session: leadName } });
        f.receipts.set('pinned', { protocol: 1, id: 'pinned', disposition: blocked });
      }
      if (blocked.startsWith('accepted')) {
        lead.active_completion_hold = { submit_id: 'accepted', turn_id: 'turn', ended_awaiting_completion: true };
        f.receipts.set('accepted', { protocol: 1, id: 'accepted', disposition: 'accepted', turn_state: 'ended' });
      }
      if (blocked === 'machine not idle') f.admission.idle_boundary = null;
      thread.queues[leadName] = lead.queue;
    });
    await f.usage();
    assert.equal(await f.op(), undefined);
    await f.change((thread, lead) => {
      delete thread._live_restart;
      f.admission.idle_boundary = 'idle-after-settlement';
      if (['buffered', 'unknown'].includes(blocked)) {
        f.receipts.set('pinned', { protocol: 1, id: 'pinned', disposition: 'unsent' });
      }
      if (blocked.startsWith('accepted')) {
        f.receipts.set('accepted', { protocol: 1, id: 'accepted', disposition: 'accepted', turn_state: 'ended',
          completion: { type: 'turn-ended', session: leadName, receipt_turn_id: 'turn', pane_generation: 1 } });
        lead.turn_ended = true;
      }
    });
    await f.hub.retryQueues();
    assert.equal((await f.op())?.state, 'pending');
    assert.deepEqual(f.submits(), []);
  });
}

test('pending and Not Ready approvals hold succession until a fresh plan shows the build started', async t => {
  const f = await fixture(t);
  const dir = path.join((await f.saved()).worktree, 'docs', 'plans', 'feature');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'PLAN.md'), 'status: approved\n');
  await f.low();
  await f.change((thread, lead) => {
    thread.slug = 'feature';
    thread.last_status = 'implementing';
    const approval = { id: 'approval', kind: 'approval', ready: { ok: false }, session: lead.name };
    thread.cards.push(approval);
    thread.pinned.approval = approval;
    lead.queue.push({ id: 'queued', source: 'user', text: 'waiting' });
  });
  await f.usage();
  assert.equal(await f.op(), undefined);
  await f.change(thread => { thread.pinned.approval.ready = { ok: true }; });
  await f.usage();
  assert.equal(await f.op(), undefined);
  await f.change(thread => {
    Object.assign(thread.cards[0], { answered: true, answered_action: 'start-building' });
    delete thread.pinned.approval;
  });
  await f.usage();
  assert.equal(await f.op(), undefined);
  await fs.writeFile(path.join(dir, 'PLAN.md'), 'status: implementing\n');
  await f.usage();
  assert.equal((await f.op())?.state, 'pending');
});

async function preparing(f) {
  await f.low();
  await f.message('queued work');
  await f.waitStart();
  return f.op();
}

test('the fence lets a predecessor card relay acquire the thread lock before promotion', async t => {
  const f = await fixture(t);
  f.holdPromotion = true;
  const op = await preparing(f);
  f.cardsPending = 1;
  f.beforeFence = async () => {
    f.beforeFence = null;
    let timeout;
    try {
      await Promise.race([
        f.hub.acceptCard({ thread_id: 't1', session: leadName, kind: 'progress',
          done: 1, total: 2, machines: [], choice_waiting: false, delivery_id: 'outgoing-card' }),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('card relay blocked')), 2000); }),
      ]);
    } finally { clearTimeout(timeout); }
  };
  await f.ready(op);
  await until(async () => f.fenced.has(op.attempt_id) || (await f.op()).decision);
  assert.equal((await f.op()).decision, null, (await f.op()).abort_reason);
  assert.equal((await f.op()).phase, 'fencing');
  assert.ok((await f.saved()).cards.some(card => card.session === leadName && card.kind === 'progress'));
  f.cardsPending = 0;
  await until(async () => {
    await f.hub.retryQueues();
    return (await f.op()).phase === 'ready_to_promote';
  });
  assert.ok(f.fences.length >= 2);
  assert.ok(f.fences.every(id => id === op.attempt_id));
  assert.equal((await f.saved()).sessions[0].queue[0].text, 'queued work');
  assert.deepEqual(f.submits(), []);
});

for (const failure of ['busy fence', 'fence request timeout', 'card drain deadline']) {
  test(`${failure} aborts preparation and restores predecessor delivery`, async t => {
    const f = await fixture(t);
    const op = await preparing(f);
    if (failure === 'busy fence') f.busyFence = true;
    if (failure === 'fence request timeout') f.beforeFence = () => { throw new Error('request timed out'); };
    if (failure === 'card drain deadline') f.cardsPending = 1;
    await f.ready(op);
    if (f.cardsPending) {
      await until(() => f.fenced.has(op.attempt_id));
      await f.change(thread => { thread._succession.deadline_at = new Date(0).toISOString(); });
    }
    await until(async () => {
      await f.hub.retryQueues();
      return (await f.op()).state === 'aborted' && f.submits().length === 1;
    });
    assert.ok(f.fences.includes(op.attempt_id));
    assert.equal(f.fenced.size, 0);
    assert.equal(f.releases, failure === 'card drain deadline' ? 1 : 0);
    assert.match(f.submits()[0], /^queued work/);
  });
}

for (const change of ['take-back', 'account pause', 'account sign-out', 'archive', 'freeze', 'build approval', 'unsettled receipt', 'candidate exit']) {
  test(`${change} before cutover aborts the fenced attempt`, async t => {
    const f = await fixture(t);
    const op = await preparing(f);
    f.holdPromotion = true;
    await f.ready(op);
    await until(async () => (await f.op()).phase === 'ready_to_promote');
    if (change === 'take-back') await f.hub.takeBack('t1', { id: (await f.saved()).sessions[0].queue[0].id });
    if (change === 'account pause') await settings.update(f.hub, config => {
      config.accounts.find(account => account.id === op.account.id).paused = true;
    });
    if (change === 'account sign-out') f.machine.status.accounts.find(account => account.id === op.account.id).logged_in = false;
    if (change === 'archive') {
      await f.hub.archive('t1');
      assert.deepEqual(f.machine.calls.find(call => call.path === '/v1/archive').body.cancel_attempts, [
        { name: op.candidate, restart_attempt: op.attempt_id },
      ]);
    }
    if (change === 'freeze') await f.change(thread => { thread.handed_off = { at: new Date().toISOString() }; });
    if (change === 'build approval') await f.change(thread => {
      thread.pinned.approval = { id: 'approval', kind: 'approval', ready: { ok: false }, session: leadName };
    });
    if (change === 'unsettled receipt') await f.change((_thread, lead) => {
      lead.active_completion_hold = { submit_id: 'unsettled', turn_id: 'turn', ended_awaiting_completion: true };
    });
    if (change === 'candidate exit') f.machine.sessions.get(op.candidate).running = false;
    f.holdPromotion = false;
    await until(async () => {
      await f.hub.retryQueues();
      const current = await f.op();
      return current.state === 'aborted' || current.state === 'promoted';
    });
    assert.equal((await f.op()).state, 'aborted');
    assert.equal((await f.op()).attempt_id, op.attempt_id);
    assert.equal(f.releases, 1);
    const thread = await f.saved();
    assert.equal(thread.sessions[1].succession_failed, op.attempt_id);
    assert.equal(thread.lead_succession, undefined);
  });
}

test('an accepted input with an unapplied completion holds succession across a machine restart', async t => {
  const f = await fixture(t);
  await f.message('accepted predecessor input');
  assert.equal(f.submits().length, 1);
  const id = [...f.receipts.keys()][0];
  await f.low();
  await f.message('next user message');
  f.receipts.set(id, { id, disposition: 'accepted', turn_state: 'ended' });
  await f.restartMachine();
  await f.hub.retryQueues();
  assert.equal(await f.op(), undefined);
  assert.ok((await f.saved()).sessions[0].active_completion_hold);
  assert.deepEqual(f.starts, []);
  f.receipts.delete(id);
  await f.hub.retryQueues();
  assert.equal(await f.op(), undefined);
  assert.ok((await f.saved()).sessions[0].active_completion_hold);
  f.admission.turn_id = null;
  f.admission.idle_boundary = 'idle-after-recovered-turn';
  f.receipts.set(id, { id, disposition: 'accepted', turn_state: 'ended',
    completion: { type: 'turn-ended', session: leadName, pane_generation: 1, receipt_submit_id: id } });
  await f.hub.retryQueues();
  assert.equal((await f.op())?.state, 'pending');
  assert.equal(f.submits().length, 1);
  assert.deepEqual((await f.saved()).sessions[0].queue.map(item => item.text), ['next user message']);
});

test('Restart waits for exact cleanup before reserving a replacement and refuses an in-place switch', async t => {
  const f = await fixture(t);
  const op = await preparing(f);
  // Simulate a delayed switch dispatch and a deferred switch encountered on restart.
  await f.change((_thread, lead) => {
    lead.limited_until = expires();
    lead.deferred_switch = { account: lead.account, limited_until: lead.limited_until };
  });
  await f.hub.retryQueues();
  assert.deepEqual(f.switches, []);
  assert.ok((await f.saved()).sessions[0].deferred_switch);
  f.refuseAbort = true;
  await assert.rejects(f.hub.liveRestartLead('t1', { expected_lead: leadName, attempt_id: 'manual' }), /confirm succession candidate stopped/);
  assert.equal((await f.saved())._live_restart, undefined);
  assert.equal(f.starts.length, 1);
  f.refuseAbort = false;
  await f.change((_thread, lead) => { delete lead.deferred_switch; delete lead.limited_until; });
  const prepareCall = f.hub.prepareCall.bind(f.hub);
  let stops = 0;
  f.hub.prepareCall = async (machine, route, method, body, timeout) => {
    if (body?.action !== 'stop') return prepareCall(machine, route, method, body, timeout);
    assert.equal(f.retired.has(op.attempt_id), true);
    assert.equal((await f.op()).state, 'aborted');
    return async () => {
      stops++;
      f.machine.sessions.get(leadName).running = false;
      return { state: 'stopped' };
    };
  };
  const result = await f.hub.liveRestartLead('t1', { expected_lead: leadName, attempt_id: 'manual' });
  assert.equal(result.state, 'succeeded', JSON.stringify(result));
  assert.equal(stops, 1);
  assert.equal((await f.saved()).active_lead, result.replacement);
  assert.equal(f.retireCount, 1);
});

test('ordinary Restart retires a pending candidate before launching after predecessor exit', async t => {
  const f = await fixture(t);
  const op = await preparing(f);
  await f.change((_thread, lead) => { lead.live = false; lead.status = 'ended'; lead.ended_at = new Date().toISOString(); });
  f.machine.sessions.get(leadName).running = false;
  f.beforeStart = body => {
    assert.equal(body.idle_start, undefined);
    assert.ok(f.retired.has(op.attempt_id));
  };
  const restarted = await f.hub.restartLead('t1');
  assert.notEqual(restarted.name, op.candidate);
  assert.equal((await f.saved()).active_lead, restarted.name);
  assert.equal((await f.op()).state, 'aborted');
});

test('hub restart resumes the same pending fence and a lost abort response releases it once', async t => {
  const f = await fixture(t);
  const op = await preparing(f);
  f.cardsPending = 1;
  await f.ready(op);
  await until(() => f.fenced.has(op.attempt_id));
  await f.restart();
  await f.hub.retryQueues();
  assert.ok(f.fenceHubs.includes(f.hub), 'the restarted hub retries the fence');
  assert.deepEqual([...new Set(f.fences)], [op.attempt_id]);
  assert.equal((await f.op()).phase, 'fencing');
  f.loseAbortReply = true;
  await f.change(thread => { thread._succession.deadline_at = new Date(0).toISOString(); });
  await f.hub.retryQueues();
  assert.equal((await f.op()).state, 'pending');
  assert.equal(f.releases, 1);
  await f.restart();
  await f.hub.retryQueues();
  assert.equal((await f.op()).state, 'aborted');
  assert.equal(f.abortCalls, 1);
  assert.equal(f.releases, 1);
  assert.equal(f.starts.length, 1);
  assert.equal(f.submits().length, 1);
});

test('peer discovery excludes the newest lead until it is promoted', async t => {
  const f = await fixture(t);
  const op = await preparing(f);
  const caller = { id: 'peer', machine: 'hub', project: (await f.saved()).project };
  const peers = require('../app/peers.js');
  assert.deepEqual((await peers.listLeads(f.hub, caller)).leads.map(item => item.lead), [leadName]);
  await f.change((thread, lead) => { lead.live = false; });
  assert.deepEqual((await peers.listLeads(f.hub, caller)).leads.map(item => item.lead), [null]);
  await f.change(thread => {
    thread.active_lead = op.candidate;
    delete thread.sessions[1].succession_candidate;
  });
  assert.deepEqual((await peers.listLeads(f.hub, caller)).leads.map(item => item.lead), [op.candidate]);
});

test('a reported account limit is adopted during preparation and account updates retry it', async t => {
  const f = await fixture(t, { fallback: true });
  await settings.update(f.hub, config => { config.accounts.find(a => a.id === 'default-gpt').paused = true; });
  const op = await preparing(f);
  const limit = expires();
  await usage.record(f.hub, { account: 'default-claude', provider: 'claude', at: new Date(Date.now() + 1000).toISOString(),
    limited_until: limit, five_hour: null, week: null });
  await f.usage();
  assert.equal((await f.op()).limit_owned?.limited_until, limit);
  assert.equal((await f.saved()).sessions[0].limited_until, limit);
  await f.hub.event({ type: 'stuck', thread_id: 't1', session: op.candidate });
  await until(async () => (await f.op()).state === 'aborted');
  await settings.update(f.hub, config => { config.accounts.find(a => a.id === 'claude-two').paused = true; });
  const url = new URL('http://localhost/wheelchair/api/settings/accounts/default-gpt');
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ paused: false }))]), { method: 'PUT', url: url.pathname, headers: {} });
  const res = { setHeader() {}, writeHead(status) { this.status = status; }, end() {} };
  await handle(f.hub, req, res, url);
  assert.equal(res.status, 200);
  const next = await until(async () => {
    const current = await f.op();
    return current.attempt_id !== op.attempt_id && current;
  });
  assert.equal(next.account.id, 'default-gpt');
  assert.equal(next.limit_owned.limited_until, limit);
  assert.deepEqual(f.switches, []);
  assert.deepEqual(f.submits(), []);
});

const inSession = (thread, name) => thread.sessions.find(session => session.name === name);

async function finishPromotion(f, op) {
  await f.ready(op);
  await until(async () => {
    await f.hub.retryQueues();
    const current = await f.op();
    assert.notEqual(current.decision, 'aborted', current.abort_reason);
    return current.predecessor_stopped_at;
  });
  assert.equal((await f.saved()).active_lead, op.candidate);
  assert.deepEqual(f.inputs.filter(input => input.name === op.candidate).map(input => input.kind), ['initialize']);
}

function addChild(thread, role = 'worker') {
  const name = `wc-t1-${role}`;
  thread.sessions.push({ name, role, title: `${role} assignment`, live: true, ready: false, started_by: leadName,
    status: 'ready', created_at: new Date().toISOString(), turn_ended: true, queue: [] });
  return name;
}

test('a message on an empty low-usage thread is delivered once after the successor gate opens', async t => {
  const f = await fixture(t);
  await f.low();
  await f.usage();
  assert.deepEqual(f.starts, []);
  await f.message('work after a quiet window');
  await f.waitStart();
  const op = await f.op();
  await finishPromotion(f, op);
  const saved = await f.saved();
  assert.equal(inSession(saved, op.candidate).init_gate.state, 'pending');
  assert.equal(inSession(saved, leadName).live, false);
  assert.deepEqual(f.stopped, [leadName]);
  const firstInput = f.inputs[0];
  assert.equal(firstInput.id, inSession(saved, op.candidate).init_gate.submit_id);
  assert.match(firstInput.text, /^\[wc:init\]\n\[wc:context succession\]\n/);
  await f.complete(op.candidate);
  await until(async () => {
    await f.hub.retryQueues();
    return f.inputs.length >= 2;
  });
  assert.deepEqual(f.inputs.map(input => [input.name, input.kind]), [[op.candidate, 'initialize'], [op.candidate, 'user']]);
  assert.match(f.inputs[1].text, /^work after a quiet window/);
});

test('ladder fallback changes the thread provider and keeps the next gated recovery on that provider', async t => {
  const f = await fixture(t, { alternate: false, fallback: true });
  const op = await preparing(f);
  assert.equal(op.provider, 'gpt');
  await finishPromotion(f, op);
  assert.equal((await f.saved()).provider, 'gpt');
  assert.equal((await f.saved()).cli, 'codex');
  assert.equal((await f.saved()).lead_succession[0].to_account.id, 'default-gpt');
  await f.complete(op.candidate);
  f.machine.sessions.get(op.candidate).running = false;
  await until(async () => {
    await f.hub.pollDead();
    return f.starts[1];
  });
  assert.equal(f.starts[1].idle_start, true);
  assert.equal(f.starts[1].cli, 'codex');
  assert.equal(f.starts[1].account.id, 'default-gpt');
});

test('unknown predecessor work stays pinned across restart, then confirmed unsent keeps queue order and ids', async t => {
  const f = await fixture(t);
  await f.low();
  await f.change((thread, lead) => {
    lead.queue = [{ id: 'q1', text: 'first', source: 'user', submit_id: 'ambiguous',
      _lead_input: { id: 'ambiguous', protocol: 'enrolled', session: leadName, state: 'possible_dispatch' } },
    { id: 'q2', text: 'second', source: 'user' }];
    thread.queues[leadName] = lead.queue;
  });
  f.receipts.set('ambiguous', { id: 'ambiguous', disposition: 'pending' });
  f.unreachableSubmitId = 'ambiguous';
  await f.restart();
  await f.hub.retryQueues();
  assert.deepEqual(f.starts, []);
  f.receipts.delete('ambiguous');
  await f.hub.retryQueues();
  assert.deepEqual(f.starts, []);
  assert.equal(inSession(await f.saved(), leadName).queue[0].submit_id, 'ambiguous');
  f.receipts.set('ambiguous', { id: 'ambiguous', disposition: 'unsent' });
  await f.hub.retryQueues();
  await f.waitStart();
  const op = await f.op();
  await finishPromotion(f, op);
  const saved = await f.saved();
  assert.deepEqual(inSession(saved, leadName).queue, []);
  assert.deepEqual(inSession(saved, op.candidate).queue.map(entry => entry.id), ['q1', 'q2']);
  await f.complete(op.candidate);
  await f.complete(op.candidate);
  await until(() => f.inputs.length >= 3);
  assert.deepEqual(f.inputs.slice(1).map(input => input.text.split('\n')[0]), ['first', 'second']);
  assert.notEqual(f.inputs[1].id, 'ambiguous');
});

test('user messages, card answers and child reports retain order across promotion', async t => {
  const f = await fixture(t);
  let child;
  await f.change(thread => {
    child = addChild(thread);
    for (const id of ['before', 'during', 'after']) thread.cards.push({ id, kind: 'question' });
  });
  await f.low();
  const expected = [];
  const arrivals = async stage => {
    const work = `message ${stage}`;
    const report = `report ${stage}`;
    await f.message(work);
    await post(f.hub, `cards/${stage}/press`, { action: 'answered', value: stage });
    await f.hub.acceptCard({ kind: 'result', thread_id: 't1', session: child, task: stage, outcome: 'done', summary: report });
    expected.push(work, `[card ${stage}] answered: ${stage}`, `[wc:from ${child}] result: ${report}`);
  };
  await arrivals('before');
  await f.waitStart();
  const op = await f.op();
  f.beforePromote = async () => { f.beforePromote = null; await arrivals('during'); };
  await finishPromotion(f, op);
  await arrivals('after');
  const saved = await f.saved();
  assert.equal(inSession(saved, child).started_by, leadName);
  assert.deepEqual(inSession(saved, op.candidate).queue.map(entry => entry.text), expected);
  for (const work of expected) await f.complete(op.candidate);
  await f.hub.retryQueues();
  await until(() => f.inputs.length >= expected.length + 1);
  assert.deepEqual(f.inputs.slice(1).map(input => input.text.split('\n')[0]), expected);
  assert.ok(f.inputs.every(input => input.name === op.candidate));
});

test('a promoted lead finishes inherited user and card input before it is told of a waiting draft', async t => {
  const f = await fixture(t);
  await f.change(thread => {
    thread.cards.push({ id: 'choice', kind: 'question' });
    thread.sessions.push({ name: 'wc-t1-sub-lead', role: 'sub-lead', purpose: 'planning', live: false, status: 'stopped',
      started_by: leadName, attempt_id: 'draft', created_at: new Date().toISOString(), queue: [],
      planning: { launch: 'launched', input_commit: 'c'.repeat(40), noticed: leadName,
        result: { id: 'draft-result', outcome: 'done', summary: 'Ready.', report: 'Text.' } } });
  });
  await f.low();
  await f.message('inherited message');
  await post(f.hub, 'cards/choice/press', { action: 'answered', value: 'yes' });
  await f.waitStart();
  const op = await f.op();
  await finishPromotion(f, op);
  const turn = async () => { await f.complete(op.candidate); await f.hub.retryQueues(); };
  await turn(); // initialization
  await f.message('newer message');
  await turn(); // inherited message
  await turn(); // inherited card answer
  await turn(); // newer message
  await until(async () => {
    await f.hub.retryQueues();
    return f.inputs.length >= 5;
  });
  const sent = f.inputs.slice(1).map(input => input.text.split('\n')[0]);
  assert.deepEqual(sent.slice(0, 3), ['inherited message', '[card choice] answered: yes', 'newer message']);
  assert.equal(sent.length, 4, JSON.stringify(sent));
  assert.match(sent[3], /\[planning-notice\] planning result draft-result /);
});

test('hub restart after decision resumes activation, initialization and stop with one effect each', async t => {
  const f = await fixture(t);
  const op = await preparing(f);
  f.refuseActivation = true;
  await f.ready(op);
  await until(async () => (await f.op()).state === 'promoted');
  const submitId = inSession(await f.saved(), op.candidate).init_gate.submit_id;
  await f.restart();
  assert.deepEqual(f.stopped, []);
  assert.deepEqual(f.inputs, []);
  f.refuseActivation = false;
  f.loseInitReply = true;
  await f.hub.retryQueues();
  await f.restart();
  await f.hub.retryQueues();
  assert.deepEqual(f.enrolled, [op.candidate]);
  assert.deepEqual(f.stopped, [leadName]);
  assert.deepEqual([...f.activated], [op.attempt_id]);
  assert.deepEqual(f.inputs.map(input => input.id), [submitId]);
  assert.equal(inSession(await f.saved(), op.candidate).init_gate.state, 'pending');
  await f.complete(op.candidate);
  await until(() => f.inputs.length >= 2);
  assert.deepEqual(f.inputs.map(input => input.kind), ['initialize', 'user']);
  assert.equal((await f.saved()).lead_succession.length, 1);
});

for (const failure of ['none', 'failed', 'interrupted', 'limited', 'reset limit', 'permission', 'deadline']) {
  test(`initialization gate blocks keys and Send now and handles ${failure}`, async t => {
    const f = await fixture(t);
    const op = await preparing(f);
    await finishPromotion(f, op);
    const queued = inSession(await f.saved(), op.candidate).queue.at(-1);
    await post(f.hub, 'send-now', { at: queued.at }, 409);
    await post(f.hub, `sessions/${op.candidate}/keys`, { keys: 'x' }, 409);
    await f.hub.event({ type: 'turn-ended', thread_id: 't1', session: op.candidate, receipt_turn_id: 'unrelated-turn' });
    assert.equal(inSession(await f.saved(), op.candidate).init_gate.state, 'pending');
    assert.equal(f.inputs.length, 1);
    if (failure === 'permission') {
      const { status } = f.machine.leadInputs.get(op.candidate);
      await f.hub.event({ type: 'prompt', notification_type: 'permission_prompt', thread_id: 't1', session: op.candidate,
        prompt_id: 'init-permission', epoch: 1, enrollment_id: status.enrollment_id, turn_id: status.turn_id, pane_generation: 1 });
    } else if (failure === 'deadline') {
      await f.change(thread => { inSession(thread, op.candidate).init_gate.deadline_at = new Date(0).toISOString(); });
      await f.restart();
      await f.hub.retryQueues();
    } else {
      const effects = {
        failed: { type: 'turn-failed', error: 'initialization failed' },
        interrupted: { interrupted: true },
        limited: { type: 'limit-hit', limited_until: expires() },
        'reset limit': { reading: { account: op.account.id, provider: op.provider, at: new Date().toISOString(),
          limited_until: new Date(0).toISOString() } },
      };
      await f.complete(op.candidate, effects[failure]);
    }
    const successor = inSession(await f.saved(), op.candidate);
    assert.equal(successor.init_gate.state, failure === 'none' ? 'open' : 'recovering');
    if (failure === 'limited') {
      assert.ok((await usage.readings(f.hub))[successor.account].limited_until);
      assert.deepEqual(f.switches, []);
    }
    if (failure !== 'none') {
      assert.deepEqual(successor.queue.map(entry => entry.text), ['queued work']);
      assert.equal(f.inputs.length, 1);
    } else {
      await until(() => f.inputs.length >= 2);
      assert.deepEqual(f.inputs.map(input => input.kind), ['initialize', 'user']);
      await post(f.hub, `sessions/${op.candidate}/keys`, { keys: 'x' }, 200);
    }
  });
}

test('a second handoff appends a second edge and Agents shows three lead positions', async t => {
  const f = await fixture(t, { fallback: true });
  const first = await preparing(f);
  await finishPromotion(f, first);
  await f.complete(first.candidate);
  await f.complete(first.candidate);
  await usage.record(f.hub, { provider: 'claude', account: first.account.id, at: new Date().toISOString(),
    week: { used: 98, resets_at: expires() } });
  await f.message('work after first handoff');
  const second = await f.op();
  assert.notEqual(second.attempt_id, first.attempt_id);
  await until(() => f.machine.sessions.get(second.candidate)?.restart_attempt === second.attempt_id);
  await finishPromotion(f, second);
  const saved = await f.saved();
  assert.deepEqual(saved.lead_succession.map(edge => [edge.from, edge.to]), [[leadName, first.candidate], [first.candidate, second.candidate]]);
  const [agents] = require('../app/agents.js').buildAgents([saved]);
  assert.deepEqual(agents.succession.map(position => position.session.name), [leadName, first.candidate, second.candidate]);
});

test('confirmed successor exit reconciles receipts and carries inherited assignments and reports into Restart', async t => {
  const f = await fixture(t);
  let child;
  await f.change(thread => {
    child = addChild(thread, 'designer');
    thread.cards.push({ kind: 'result', session: child, summary: 'Preserved design' });
  });
  f.machine.sessions.set(child, { name: child, running: true });
  const op = await preparing(f);
  await finishPromotion(f, op);
  await f.complete(op.candidate);
  const info = f.machine.leadInputs.get(op.candidate);
  const receipt = await until(async () => {
    const accepted = info.receipts.get(f.inputs[1]?.id);
    return accepted && (await f.saved()).sent.some(entry => entry.submit_id === accepted.id) && accepted;
  });
  Object.assign(receipt, { turn_state: 'ended', no_completion_due: true });
  await f.change(thread => {
    const successor = inSession(thread, op.candidate);
    successor.queue.unshift({ id: 'known-accepted', submit_id: receipt.id, text: 'already accepted', source: 'user',
      _lead_input: { protocol: 'enrolled', session: successor.name, state: 'possible_dispatch' } });
    thread.queues[successor.name] = successor.queue;
  });
  await f.message('still waiting');
  f.machine.sessions.get(op.candidate).running = false;
  const saved = await until(async () => {
    await f.hub.pollDead();
    const thread = await f.saved();
    return thread.active_lead !== op.candidate && thread;
  });
  const restarted = inSession(saved, saved.active_lead);
  await until(() => f.machine.sessions.has(restarted.name));
  await f.ready({ candidate: restarted.name, attempt_id: restarted.restart_attempt });
  const input = await until(async () => {
    await f.hub.retryQueues();
    return f.inputs.find(item => item.name === restarted.name && item.kind === 'initialize');
  });
  assert.match(input.text, /^\[wc:init\]\n\[wc:context restart\]/);
  const state = JSON.parse(input.text.split('\n')[2]);
  assert.deepEqual(state.children.map(item => [item.name, item.started_by, item.result_summary]), [[child, leadName, 'Preserved design']]);
  await until(async () => {
    await f.hub.retryQueues();
    return !inSession(await f.saved(), op.candidate).queue.length;
  });
  assert.deepEqual(inSession(await f.saved(), op.candidate).queue, []);
  assert.ok(restarted.queue.some(entry => entry.text === 'still waiting'));
  assert.ok(!restarted.queue.some(entry => entry.text === 'already accepted'));
  assert.equal(saved.lead_succession.length, 1);
});

test('a queued stage-two quiet reminder is delivered once to the successor and retains its escalation', async t => {
  const f = await fixture(t);
  const quiet = require('../app/quiet.js');
  const op = await preparing(f);
  let child;
  await f.change(thread => {
    child = addChild(thread);
    Object.assign(inSession(thread, child), { quiet_stage: 1, quiet_check_at: new Date(0).toISOString(), owes_reply: true });
  });
  await quiet.checkQuiet(f.hub);
  const reminder = inSession(await f.saved(), leadName).queue.find(entry => entry.quiet === 'starter');
  assert.equal(reminder.about, child);
  await finishPromotion(f, op);
  await quiet.checkQuiet(f.hub);
  assert.equal(inSession(await f.saved(), child)._stall, undefined);
  await f.complete(op.candidate);
  await f.complete(op.candidate);
  await f.hub.retryQueues();
  await until(async () => Boolean(inSession(await f.saved(), child).quiet_starter_at));
  assert.equal(f.inputs.filter(input => input.text.startsWith(reminder.text)).length, 1);
  const saved = await f.saved();
  assert.ok(inSession(saved, child).quiet_starter_at);
  assert.equal(inSession(saved, child).quiet_stage, 2);
  assert.equal(inSession(saved, child)._stall, undefined);
});

test('handoff prompt carries current plan files, answers, children, recent exchange and history cursor', async t => {
  const f = await fixture(t);
  const thread = await f.saved();
  const slug = 'takeover';
  const dir = path.join(thread.worktree, 'docs', 'plans', slug);
  await fs.mkdir(dir, { recursive: true });
  await Promise.all([
    fs.writeFile(path.join(dir, 'IDEA.md'), 'status: confirmed\n'),
    fs.writeFile(path.join(dir, 'PLAN.md'), 'status: planning\n'),
    fs.writeFile(path.join(dir, 'MAP.md'), '# Map\n'),
    fs.writeFile(path.join(dir, 'COMPLETION.md'), '# Completion\n'),
  ]);
  f.machine.handoffReplies.status = { map_committed: true };
  const at = '2026-01-01T00:00:00.000Z';
  await f.change(current => {
    current.slug = slug;
    const reviewer = addChild(current, 'reviewer');
    current.cards.push(
      { id: 'question', kind: 'question', doc: 'IDEA.md', answered: true, answered_value: 'keep the reviewers', at },
      { id: 'report', kind: 'result', session: reviewer, summary: 'One finding remains' },
    );
    current.sent = [{ at, text: 'earlier user message', source: 'user', queue_id: 'user-1' }];
  });
  f.machine.sessions.get(leadName).transcript = [
    { type: 'user', origin: { kind: 'human' }, timestamp: at, message: { content: 'earlier user message' } },
    { type: 'assistant', timestamp: '2026-01-01T00:00:01.000Z', message: { role: 'assistant', content: 'visible lead reply' } },
  ].map(row => JSON.stringify(row)).join('\n');
  const op = await preparing(f);
  await finishPromotion(f, op);
  const state = JSON.parse(f.inputs[0].text.split('\n')[2]);
  assert.deepEqual(state.step, { slug, plan_status: 'planning', stage: 'idea-confirmed' });
  assert.deepEqual(state.plan_files, ['IDEA.md', 'PLAN.md', 'MAP.md', 'COMPLETION.md'].map(file => `docs/plans/${slug}/${file}`));
  assert.equal(state.open_cards.find(card => card.id === 'question').answered_value, 'keep the reviewers');
  assert.equal(state.children[0].result_summary, 'One finding remains');
  assert.deepEqual(state.recent_messages.map(message => message.text), ['earlier user message', 'visible lead reply']);
  assert.deepEqual(state.history, { command: `node ${f.hub.root}/viewer/app/wc.js session history`, before: `${at}|m:16c039564842938d` });
});

test('remote approval status sends the saved branch only when named', async t => {
  const f = await fixture(t);
  const requests = [];
  t.mock.method(require('../app/remote-plan.js'), 'isRemote', async () => true);
  t.mock.method(f.hub.client, 'handoff', async (_machine, body) => {
    requests.push(body);
    return { dirty: false, plan_status: 'planning' };
  });
  const thread = await f.saved();
  Object.assign(thread, { id: 'abcdef123456', machine: 'remote', slug: 'remote-plan', branch: 'wc/readable/abcdef123456', pinned: { approval: { kind: 'approval' } } });
  await succession.assessApproval(f.hub, thread);
  assert.equal(requests[0].branch, 'wc/readable/abcdef123456');
  thread.branch = 'wc/abcdef123456';
  await succession.assessApproval(f.hub, thread);
  assert.equal(Object.hasOwn(requests[1], 'branch'), false);
});

test('remote handoff context includes readable completion', async t => {
  const f = await fixture(t);
  const thread = await f.saved();
  const registry = JSON.parse(await fs.readFile(path.join(thread.project, 'machines.json'), 'utf8'));
  registry.remote = { ...registry.hub, name: 'remote' };
  await fs.writeFile(path.join(thread.project, 'machines.json'), JSON.stringify(registry));
  await f.change(current => { current.slug = 'remote-plan'; current.machine = 'remote'; });
  t.mock.method(require('../app/remote-plan.js'), 'read', async (_hub, _thread, file) => file === 'COMPLETION.md' ? '# Done' : null);
  const op = await preparing(f);
  await f.change(async current => {
    current.cards.push({ id: 'command', kind: 'command', session: leadName, state: 'running' }, { id: 'sudo', kind: 'sudo', session: leadName, state: 'running' });
    current.sudo_index = { request: 'sudo' };
    const cards = require('../app/cards.js');
    await cards.applyCommandState(f.hub, current, 'command', { state: 'ran', exit_code: 0, output: 'command done' });
    await cards.applySudoState(f.hub, current, 'request', { state: 'ran', exit_code: 0, output: 'sudo done' });
  });
  await finishPromotion(f, op);
  await f.message('later user message');
  const state = JSON.parse(f.inputs[0].text.split('\n')[2]);
  assert.deepEqual(state.plan_files, ['docs/plans/remote-plan/COMPLETION.md']);
  const expected = ['queued work', '[card command] ran: exit 0', '[card sudo] sudo ran: exit 0', 'later user message'];
  for (const _ of expected) await f.complete(op.candidate);
  await until(() => f.inputs.length >= expected.length + 1);
  assert.deepEqual(f.inputs.slice(1).map(input => input.text.split('\n')[0]), expected);
});

test('promoted lead exposes its initialization context as a brief', async t => {
  const f = await fixture(t);
  const op = await preparing(f);
  await finishPromotion(f, op);
  const saved = await f.saved();
  const [agents] = require('../app/agents.js').buildAgents([saved]);
  assert.equal(agents.succession.find(position => position.session.name === op.candidate).session.has_brief, true);
  const url = new URL(`http://localhost/wheelchair/api/sessions/${op.candidate}/brief`);
  const request = Object.assign(Readable.from([]), { method: 'GET', url: url.pathname, headers: {} });
  let body;
  const response = { setHeader() {}, writeHead(status) { this.status = status; }, end(data) { body = JSON.parse(data); } };
  await handle(f.hub, request, response, url);
  assert.equal(response.status, 200);
  assert.match(body.brief, /^\[wc:init\]/);
});

test('an Antigravity successor carries its split-aware pool, model and admission generation into the start', async t => {
  const f = await fixture(t);
  const policy = require('../app/succession-policy.js');
  t.mock.method(policy, 'chooseSuccessor', async () => ({ account: { id: 'default-gemini', name: 'Antigravity' }, provider: 'gemini',
    model: 'claude-sonnet-5', effort: 'medium', quota_pool: 'third-party', sign_in_generation: 'g1', reason: 'ladder' }));
  await f.low();
  await f.message('queued');
  const op = await f.op();
  assert.deepEqual([op.provider, op.quota_pool, op.model, op.effort, op.sign_in_generation], ['gemini', 'third-party', 'claude-sonnet-5', 'medium', 'g1']);
  const candidate = (await f.saved()).sessions.find(session => session.name === op.candidate);
  assert.deepEqual([candidate.cli, candidate.account, candidate.quota_pool, candidate.sign_in_generation, candidate.machine],
    ['agy', 'default-gemini', 'third-party', 'g1', 'hub']);
  await f.waitStart();
  assert.deepEqual([f.starts[0].cli, f.starts[0].account.id, f.starts[0].quota_pool, f.starts[0].model, f.starts[0].sign_in_generation],
    ['agy', 'default-gemini', 'third-party', 'claude-sonnet-5', 'g1']);
});

test('a third-party Antigravity lead is succeeded on its own pool usage, not the Gemini account reading', async t => {
  const f = await fixture(t);
  Object.assign(f.machine.status, { split_quotas: 1, sign_in_generation: 'g1', agy: { installed: true, logged_in: true } });
  f.machine.status.accounts = [{ id: 'default-gemini', cli: 'agy', logged_in: true }, { id: 'claude-two', cli: 'claude', logged_in: true }];
  for (const [name, pane] of f.machine.sessions) if (name === leadName) Object.assign(pane, { cli: 'agy', provider: 'gemini' });
  Object.assign(f.admission, { account: 'default-gemini' });
  await f.change((thread, lead) => {
    Object.assign(thread, { provider: 'gemini', cli: 'agy' });
    Object.assign(lead, { provider: 'gemini', cli: 'agy', account: 'default-gemini', model: 'claude-sonnet-5', quota_pool: 'third-party', sign_in_generation: 'g1', machine: 'hub' });
  });
  const at = () => new Date().toISOString();
  // The Gemini pool is nearly used up while the lead's own third-party pool has room.
  await usage.record(f.hub, { account: 'default-gemini', provider: 'gemini', at: at(), week: { used: 98, resets_at: expires() } });
  await usage.recordSplitProbe(f.hub, { account: 'default-gemini', machine: 'hub', generation: 'g1', at: at(),
    pools: { gemini: { state: 'present', week: { used: 98, resets_at: expires() } }, 'third-party': { state: 'present', week: { used: 20, resets_at: expires() } } } });
  await f.message('first');
  assert.equal(await f.op(), undefined, 'Gemini usage does not move a third-party lead');
  assert.equal(f.submits().length, 1);
  await f.complete(leadName);
  // Its own pool reaches the margin: succession reserves a replacement.
  await usage.recordSplitProbe(f.hub, { account: 'default-gemini', machine: 'hub', generation: 'g1', at: at(),
    pools: { gemini: { state: 'present', week: { used: 98, resets_at: expires() } }, 'third-party': { state: 'present', week: { used: 95, resets_at: expires() } } } });
  await f.message('second');
  const op = await f.op();
  assert.equal(op?.state, 'pending');
  assert.equal(op.provider, 'claude');
});

for (const changed of [false, true]) {
  test(`a third-party successor ${changed ? 'is not promoted after its sign-in changes' : 'promotes on its own pool room while Gemini is full'}`, async t => {
    const f = await fixture(t);
    Object.assign(f.machine.status, { split_quotas: 1, sign_in_generation: 'g1', agy: { installed: true, logged_in: true } });
    f.machine.status.accounts.push({ id: 'default-gemini', cli: 'agy', logged_in: true });
    let generation = 'g1';
    const policy = require('../app/succession-policy.js');
    t.mock.method(policy, 'chooseSuccessor', async () => ({ account: { id: 'default-gemini', name: 'Antigravity' }, provider: 'gemini',
      model: 'claude-sonnet-5', effort: 'medium', quota_pool: 'third-party', sign_in_generation: generation, reason: 'ladder' }));
    const at = new Date().toISOString();
    await usage.record(f.hub, { account: 'default-gemini', provider: 'gemini', at, week: { used: 99, resets_at: expires() } });
    await usage.recordSplitProbe(f.hub, { account: 'default-gemini', machine: 'hub', generation: 'g1', at,
      pools: { gemini: { state: 'present', week: { used: 99, resets_at: expires() } }, 'third-party': { state: 'present', week: { used: 10, resets_at: expires() } } } });
    const op = await preparing(f);
    assert.equal(op.quota_pool, 'third-party');
    if (!changed) {
      await finishPromotion(f, op);
      assert.equal((await f.saved()).provider, 'gemini');
      return;
    }
    generation = 'g2';
    await f.ready(op);
    const aborted = await until(async () => {
      await f.hub.retryQueues();
      const current = await f.op();
      return current.decision === 'aborted' && current;
    });
    assert.equal(aborted.abort_reason, 'candidate sign-in changed');
    assert.equal((await f.saved()).active_lead ?? leadName, leadName);
  });
}

for (const mode of ['ineligible', 'terminal', 'native']) test('native succession checks the source and replacement transport: ' + mode, async t => {
  const f = await fixture(t);
  const native = { transport: 'native', native_runtime: { version: 1 } };
  await f.change((thread, lead) => Object.assign(lead, native));
  Object.assign(f.machine.sessions.get(leadName), native);
  Object.assign(f.machine.status, { agent_transport: 'native', native_restart_protocol: 1,
    native_restart_sessions: [{ name: leadName, instance: mode === 'ineligible' ? 'other' : 'lead-instance' }] });
  await f.low();
  await f.message('queued');
  if (mode === 'ineligible') {
    assert.equal(await f.op(), undefined);
    assert.equal(f.starts.length, 0);
    assert.equal(f.submits().length, 1);
    return;
  }
  await f.waitStart();
  const op = await f.op();
  assert.equal(op.native_protocol, 1);
  assert.equal(f.starts[0].required_native_protocol, 1);
  const metadata = { session_instance: op.candidate, pane_generation: 1, ...(mode === 'native' ? { ...native, round_capable: true } : {}) };
  Object.assign(f.machine.sessions.get(op.candidate), metadata);
  await f.ready(op, metadata);
  await until(async () => (await f.op()).state === (mode === 'native' ? 'promoted' : 'aborted'));
  const saved = await f.saved();
  if (mode === 'native') {
    assert.equal(saved.active_lead, op.candidate);
    assert.equal(saved.sessions.find(s => s.name === op.candidate).transport, 'native');
    assert.equal(saved.sessions.find(s => s.name === op.candidate).round_capable, true);
  } else {
    assert.ok(!f.stopped.includes(leadName));
    assert.notEqual(saved.active_lead, op.candidate);
  }
});

test('handover and gated restart save sanitized machine refusals', async t => {
  for (const mode of ['handover', 'gated']) for (const [code, status] of [['native_program', 422], ['native_settings', 422], ['native_model', 422], ['native_exit', 422], ['unknown', 422], ['unknown', 600]]) {
    await t.test(`${mode} ${code} ${status}`, async t => {
      const f = await fixture(t);
      f.launchRefusal = Object.assign(new Error('private details'), { status, code });
      if (mode === 'handover') { await f.low(); await f.message('queued'); }
      else await f.change((thread, lead) => { thread.active_lead = lead.name; return succession.requestGatedRestart(f.hub, thread, lead, { by: 'user', attemptId: 'refused' }); });
      const saved = await until(async () => {
        const thread = await f.saved();
        const found = thread.sessions.find(item => item.name !== leadName && item.start_failure);
        return found && thread;
      });
      assert.deepEqual(saved.sessions.find(item => item.name !== leadName && item.start_failure).start_failure,
        { code: code === 'unknown' ? null : code, status: status <= 599 ? status : null });
    });
  }
});

test('gated restart checks the machine version before stopping either kind of lead', async t => {
  for (const transport of ['terminal', 'native']) await t.test(transport, async t => {
    const f = await fixture(t);
    await f.change((thread, lead) => { thread.active_lead = lead.name; Object.assign(lead, { transport, native_runtime: { version: 1 } }); });
    Object.assign(f.machine.status, { version: 'another-version', native_restart_protocol: 1 });
    await assert.rejects(f.change((thread, lead) => succession.requestGatedRestart(f.hub, thread, lead,
      { by: 'user', attemptId: 'version-mismatch' })), /out of date/);
    assert.equal((await f.saved()).sessions[0].live, true);
    assert.deepEqual(f.stopped, []);
  });
});

test('an ended terminal lead recovers without the version check that guards a stop', async t => {
  for (const failure of ['version', 'offline']) await t.test(failure, async t => {
    const f = await fixture(t);
    const original = f.hub.call.bind(f.hub);
    let checks = 0;
    let requested = false;
    f.hub.call = async (...args) => {
      if (args[1] !== '/v1/status' || requested) return original(...args);
      checks++;
      if (failure === 'offline') throw new Error('machine offline');
      return { ...await original(...args), version: 'another-version' };
    };
    await f.change(async (thread, lead) => {
      thread.active_lead = lead.name;
      Object.assign(lead, { transport: 'terminal', live: false, status: 'ended' });
      const op = await succession.requestGatedRestart(f.hub, thread, lead, { automatic: true });
      requested = true;
      assert.equal(op.from, leadName);
      assert.equal(op.native_protocol, undefined);
    });
    assert.equal(checks, 0);
    await f.waitStart();
    assert.equal(f.starts.length, 1);
  });
});

test('gated pre-stop refusal releases the live lead while an unanswered check retries', async t => {
  for (const failure of ['version', 'source', 'offline']) await t.test(failure, async t => {
    const f = await fixture(t);
    const original = f.hub.call.bind(f.hub);
    let fail = false;
    let checks = 0;
    f.hub.call = async (...args) => {
      if (args[1] === '/v1/status' && fail) {
        checks++;
        if (failure === 'offline') throw new Error('machine offline');
        const status = await original(...args);
        return failure === 'version' ? { ...status, version: 'another-version' }
          : { ...status, native_restart_sessions: [] };
      }
      return original(...args);
    };
    await f.change(async (thread, lead) => {
      thread.active_lead = lead.name;
      if (failure === 'source') {
        Object.assign(lead, { transport: 'native', native_runtime: { version: 1 } });
        Object.assign(f.machine.status, { agent_transport: 'native', native_restart_protocol: 1,
          native_restart_sessions: [{ name: leadName, instance: 'lead-instance' }] });
      }
      await succession.requestGatedRestart(f.hub, thread, lead, { by: 'user', attemptId: 'pre-stop' });
      fail = true;
    });
    await until(() => checks > 0);
    if (failure === 'offline') {
      const waiting = await f.saved();
      assert.equal(waiting._gated_restart.phase, 'stopping');
      assert.equal(waiting._gated_restart.request.state, 'pending');
      assert.equal(waiting.sessions[0].restart_hold, true);
      assert.deepEqual(f.stopped, []);
      fail = false;
      await succession.reconcileGated(f.hub, 't1');
      await until(() => f.stopped.includes(leadName));
    } else {
      const saved = await until(async () => {
        const thread = await f.saved();
        return thread._gated_restart.request.state === 'failed' && thread;
      });
      assert.match(saved._gated_restart.request.error, failure === 'version' ? /out of date/ : /not on its list of leads/);
      assert.equal(saved._gated_restart.phase, 'cancelled');
      assert.equal(saved.sessions[0].live, true);
      assert.equal(saved.sessions[0].restart_hold, undefined);
      assert.deepEqual(f.stopped, []);
      await f.message('still usable');
      assert.match(f.submits()[0], /^still usable/);
    }
  });
});

test('a gated stop that is still closing the lead is not refused by a second check', async t => {
  const f = await fixture(t);
  const call = f.hub.client.call;
  let stops = 0;
  f.hub.client.call = async (host, route, method, body, ...args) => {
    if (route.endsWith('/restart') && body.action === 'stop' && ++stops === 1) {
      // The machine is closing the lead, so it no longer lists it, but this reply is lost.
      f.machine.status.native_restart_sessions = [];
      throw new Error('stop reply lost');
    }
    return call(host, route, method, body, ...args);
  };
  Object.assign(f.machine.status, { agent_transport: 'native', native_restart_protocol: 1,
    native_restart_sessions: [{ name: leadName, instance: 'lead-instance' }] });
  await f.change((thread, lead) => {
    thread.active_lead = lead.name;
    Object.assign(lead, { transport: 'native', native_runtime: { version: 1 } });
    return succession.requestGatedRestart(f.hub, thread, lead, { by: 'user', attemptId: 'slow-stop' });
  });
  await until(() => stops === 1);
  const waiting = await f.saved();
  assert.equal(waiting._gated_restart.phase, 'stopping');
  assert.equal(waiting._gated_restart.request.state, 'pending');
  await until(async () => { await succession.reconcileGated(f.hub, 't1'); return f.stopped.includes(leadName); });
  await f.waitStart();
  const saved = await f.saved();
  assert.notEqual(saved._gated_restart.phase, 'cancelled');
  assert.equal(saved._gated_restart.request.error, undefined);
  assert.equal(f.starts.length, 1);
});

test('unanswered status before dispatch preserves gated and handover reservations for retry', async t => {
  for (const mode of ['gated', 'handover']) await t.test(mode, async t => {
    const f = await fixture(t);
    const call = f.hub.call.bind(f.hub);
    let blocked = true, misses = 0;
    f.hub.call = async (...args) => {
      if (blocked && args[1] === '/v1/status') {
        const thread = await f.saved();
        const op = mode === 'gated' ? thread._gated_restart : thread._succession;
        if (op?.phase === 'reserved') { misses++; throw new Error('offline'); }
      }
      return call(...args);
    };
    if (mode === 'gated') await f.change((thread, lead) => {
      thread.active_lead = lead.name;
      return succession.requestGatedRestart(f.hub, thread, lead, { by: 'user', attemptId: 'status-offline' });
    });
    else { await f.low(); await f.message('waiting for handover'); }
    await until(() => misses > 0);
    let saved = await f.saved();
    const op = mode === 'gated' ? saved._gated_restart : saved._succession;
    assert.equal(op.phase, 'reserved');
    assert.equal(f.starts.length, 0);
    assert.ok(saved.sessions.some(session => session.name === (op.name || op.candidate)));
    blocked = false;
    if (mode === 'gated') await succession.reconcileGated(f.hub, 't1');
    else await succession.reconcile(f.hub, 't1', op.attempt_id);
    await f.waitStart();
    saved = await f.saved();
    assert.equal(f.starts.length, 1);
    assert.equal(f.starts[0].name, op.name || op.candidate);
  });
});

test('gated native restart checks eligibility before stopping and refuses a terminal replacement', async t => {
  const f = await fixture(t);
  const native = { transport: 'native', native_runtime: { version: 1 } };
  await f.change((thread, lead) => {
    Object.assign(lead, native);
    thread.active_lead = lead.name;
  });
  Object.assign(f.machine.sessions.get(leadName), native);
  const restart = () => f.change((thread, lead) => succession.requestGatedRestart(f.hub, thread, lead,
    { by: 'user', attemptId: 'native-restart' }));
  f.machine.status.agent_transport = 'native';
  await assert.rejects(restart(), /without a terminal; update it first/);
  assert.equal(f.stopped.length, 0);
  Object.assign(f.machine.status, { agent_transport: 'native', native_restart_protocol: 1,
    native_restart_sessions: [{ name: leadName, instance: 'lead-instance' }] });
  await restart();
  await f.waitStart();
  const launch = f.starts[0];
  assert.equal(launch.required_native_protocol, 1);
  await f.ready({ candidate: launch.name, attempt_id: launch.restart_attempt });
  await until(async () => (await f.saved())._gated_restart?.request?.state === 'failed');
  assert.equal(f.activated.size, 0);
  assert.equal(f.inputs.length, 0);
});

test('automatic switch skips uncertainty and reserves the confirmed branch on its next check', async t => {
  const f = await fixture(t);
  const target = 'wc/readable/t1';
  await f.change((thread, lead) => { thread.branch_unnamed = true; thread.branch_wanted = target; lead.branch = thread.branch; });
  await f.low();
  const original = f.hub.call.bind(f.hub);
  let attempts = 0;
  f.hub.call = async (...args) => args[1] === '/v1/thread-branch'
    ? (!attempts++ ? Promise.reject(new Error('offline')) : { result: 'named', branch: target }) : original(...args);
  const check = () => f.hub.withThread('t1', async () => {
    const thread = await f.saved();
    return succession.tryReserve(f.hub, thread, thread.sessions[0], { queueDeliverable: true });
  });
  assert.equal(await check(), false);
  assert.equal((await f.saved())._succession, undefined);
  assert.equal(await check(), true);
  const saved = await f.saved();
  assert.equal(saved.sessions[0].branch, target);
  assert.equal(saved.sessions[1].branch, target);
});

test('gated restart refuses uncertainty for a user and skips automatically until confirmed', async t => {
  for (const automatic of [false, true]) {
    const f = await fixture(t);
    const target = 'wc/readable/t1';
    await f.change(thread => { thread.branch_unnamed = true; thread.branch_wanted = target; });
    let tries = 0;
    const original = f.hub.call.bind(f.hub);
    f.hub.call = async (...args) => args[1] === '/v1/thread-branch'
      ? (!tries++ ? Promise.reject(new Error('offline')) : { result: 'named', branch: target }) : original(...args);
    const restart = () => f.hub.withThread('t1', async () => {
      const thread = await f.saved();
      return succession.requestGatedRestart(f.hub, thread, thread.sessions[0], { automatic, attemptId: 'gated-branch' });
    });
    if (automatic) assert.equal(await restart(), null);
    else await assert.rejects(restart(), /Couldn't confirm this thread's branch/);
    assert.equal((await f.saved())._gated_restart, undefined);
    assert.equal(f.stopped.length, 0);
    assert.equal((await restart()).phase, 'stopping');
    assert.equal((await f.saved()).branch, target);
  }
});

test('automatic switch with no wanted name makes no branch rename call', async t => {
  const f = await fixture(t);
  await f.low();
  let calls = 0;
  const original = f.hub.call.bind(f.hub);
  f.hub.call = async (...args) => { if (args[1] === '/v1/thread-branch') calls++; return original(...args); };
  await f.message('queued');
  assert.equal((await f.op()).state, 'pending');
  assert.equal(calls, 0);
});

test('an uncertain automatic restart after exit posts the ended card and a confirmed manual restart proceeds', async t => {
  const f = await fixture(t);
  const target = 'wc/readable/t1';
  await f.change((thread, lead) => {
    thread.active_lead = lead.name;
    thread.branch_unnamed = true;
    thread.branch_wanted = target;
    lead.restart_attempt = 'old-restart';
    lead.launch_confirmed = true;
    lead.init_gate = { state: 'open' };
    lead.queue = [{ id: 'held', text: 'held work', source: 'user' }];
    thread.queues[lead.name] = lead.queue;
  });
  Object.assign(f.machine.sessions.get(leadName), { restart_attempt: 'old-restart', running: false });
  let tries = 0;
  const original = f.hub.call.bind(f.hub);
  f.hub.call = async (...args) => args[1] === '/v1/thread-branch'
    ? (!tries++ ? Promise.reject(new Error('offline')) : { result: 'named', branch: target }) : original(...args);
  await f.hub.pollDead();
  let saved = await f.saved();
  assert.equal(saved._gated_restart, undefined);
  assert.equal(saved.sessions[0].live, false);
  assert.equal(saved.sessions[0].queue[0].id, 'held');
  assert.equal(saved.sessions[0]._stall.reason, 'ended');
  await f.hub.restartLead('t1');
  saved = await f.saved();
  assert.equal(saved.branch, target);
  assert.equal(saved._gated_restart.from, leadName);
  assert.ok(saved._gated_restart.phase);
});

test('finished switch with an uncertain rename reports its exited lead before manual restart settles it', async t => {
  const f = await fixture(t);
  const op = await preparing(f);
  await finishPromotion(f, op);
  await f.complete(op.candidate);
  const target = 'wc/readable/t1';
  await f.change(thread => {
    thread.branch_unnamed = true;
    thread.branch_wanted = target;
    thread.branch_unsure = true;
  });
  let attempts = 0;
  const original = f.hub.call.bind(f.hub);
  f.hub.call = async (...args) => args[1] === '/v1/thread-branch'
    ? (!attempts++ ? Promise.reject(new Error('offline')) : { result: 'named', branch: target }) : original(...args);
  f.machine.sessions.get(op.candidate).running = false;
  let saved = await until(async () => {
    await f.hub.pollDead();
    const current = await f.saved();
    return !inSession(current, op.candidate).live && current;
  });
  assert.equal(saved._succession.recovery_required, undefined);
  assert.equal(saved._gated_restart, undefined);
  assert.equal(inSession(saved, op.candidate).live, false);
  assert.equal(inSession(saved, op.candidate)._stall.reason, 'ended');
  await f.hub.restartLead('t1');
  saved = await f.saved();
  assert.equal(saved.branch, target);
  assert.equal(saved._gated_restart.from, op.candidate);
  assert.ok(saved._gated_restart.phase);
  await until(() => f.starts.length >= 2);
  assert.equal(f.starts[1].branch, target);
});

test('succession ignores finished round approval and helpers', async () => {
  const thread = require('./helpers/finished-round.js').finishedRound();
  const policy = require('../app/succession-policy.js');
  thread.pinned.approval = thread.cards.find(c => c.id === 'approval');
  thread.sessions.find(s => s.name === 'sub').live = true;
  assert.equal(policy.approvalHold(thread), false);
  assert.deepEqual(await succession.assessApproval({}, thread), {});
  assert.deepEqual(succession.childrenContext(thread), []);
});

test('Restart lead 4: promoted lead recovery goes first and failure exposes the card', async t => {
  for (const fail of [false, true]) await t.test(fail ? 'failed recovery' : 'successful recovery', async t => {
    const f = await fixture(t);
    const quiet = require('../app/quiet.js');
    const op = await preparing(f);
    await finishPromotion(f, op);
    await f.complete(op.candidate);
    await f.change(thread => {
      const lead = inSession(thread, op.candidate);
      lead.queue.push({ id: 'needs-recovery', source: 'user', text: 'Keep this queued' });
      thread.queues[lead.name] = lead.queue;
    });
    f.machine.sessions.get(op.candidate).running = false;
    await until(async () => {
      await f.hub.pollDead();
      return !(await f.saved()).sessions.find(s => s.name === op.candidate).live;
    });
    await quiet.checkQuiet(f.hub);
    assert.equal((await f.saved()).cards.some(item => item.reason === 'lead_restart' && !item.answered), false);
    const replacement = await until(async () => {
      await f.hub.retryQueues();
      const next = (await f.saved())._gated_restart;
      return next?.phase === 'dispatched' && f.machine.sessions.has(next.name) && next;
    });
    await f.ready({ candidate: replacement.name, attempt_id: replacement.launch_id });
    await until(() => f.inputs.find(item => item.name === replacement.name && item.kind === 'initialize'));
    await f.complete(replacement.name, fail ? { interrupted: true } : {});
    // T3c reports a genuinely failed initialization, including automatic recovery.
    if (fail) await f.change(thread => quiet.report(f.hub, thread, inSession(thread, replacement.name), 'startup'));
    await quiet.checkQuiet(f.hub);
    const saved = await f.saved();
    assert.equal(saved.active_lead, replacement.name);
    const cards = saved.cards.filter(item => item.reason === 'lead_restart' && !item.answered);
    assert.equal(cards.length, fail ? 1 : 0);
  });
});

test('a handover candidate retains the placement note about a skipped program', async t => {
  const f = await fixture(t, { alternate: false, fallback: true });
  const policy = require('../app/succession-policy.js');
  const choose = policy.chooseSuccessor;
  t.mock.method(policy, 'chooseSuccessor', async (...args) => ({ ...await choose(...args), note: 'Claude Code skipped: it is too old. Using GPT.' }));
  await f.low();
  await f.message('queued work');
  const op = await f.op();
  assert.ok(op?.candidate);
  assert.equal(inSession(await f.saved(), op.candidate).note, 'Claude Code skipped: it is too old. Using GPT.');
});

test('limit handover leaves the live lead alone when every eligible AI has a start problem', async t => {
  const f = await fixture(t, { alternate: true, fallback: true });
  f.machine.status.native_starts = { default: { lead: { required: true, clis: [] } } };
  usage.clearCache(f.hub);
  await f.low();
  await f.message('work for the current lead');
  const saved = await f.saved();
  assert.equal(inSession(saved, leadName).live, true);
  assert.equal(saved._succession, undefined);
  assert.deepEqual(f.starts, []);
  assert.deepEqual(f.stopped, []);
});
