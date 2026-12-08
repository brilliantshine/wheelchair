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

async function post(hub, route, body) {
  const url = new URL(`http://localhost/wheelchair/api/threads/t1/${route}`);
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: url.pathname, headers: {} });
  const response = { setHeader() {}, writeHead(status) { this.status = status; }, end() {} };
  await handle(hub, request, response, url);
  assert.equal(response.status, 202);
}

async function fixture(t, { provider = 'claude', capability = 1, alternate = true, fallback = false } = {}) {
  let machine = await startMachine();
  t.after(() => machine.stop());
  Object.assign(machine.status, { live_restart: 1, lead_succession: capability, lead_input_protocol: 1, pi: { installed: true, logged_in: true } });
  const cli = provider === 'openrouter' ? 'pi' : 'claude';
  const account = `default-${provider}`;
  machine.status.accounts = [{ id: account, cli, logged_in: true }];
  if (alternate) machine.status.accounts.push({ id: 'claude-two', cli: 'claude', logged_in: true });
  if (fallback) machine.status.accounts.push({ id: 'default-gpt', cli: 'codex', logged_in: true }, { id: 'default-openrouter', cli: 'pi', logged_in: true });

  const dir = await makeTemp('succession-engine-');
  const f = {
    get machine() { return machine; }, starts: [], inspections: [], switches: [], fences: [], fenced: new Set(),
    aborted: new Set(), retired: new Set(), retireCount: 0, abortCalls: 0, releases: 0,
  };
  async function open() {
    const hub = new Hub({ stateDir: dir, root: path.resolve(__dirname, '../..'), codeVersion: machine.status.version });
    await hub.state.init();
    const call = hub.client.call.bind(hub.client);
    hub.client.call = async (host, route, method, body, timeout) => {
      if (route === '/v1/sessions' && method === 'POST') {
        f.starts.push(structuredClone(body));
        if (f.launchRefusal) throw appError(422, 'start refused');
        if (f.beforeStart) await f.beforeStart(body);
        if (f.aborted.has(body.restart_attempt)) {
          f.lateLaunchRefused = true;
          throw appError(409, 'succession attempt aborted');
        }
        const started = await call(host, route, method, body, timeout);
        if (body.idle_start) machine.sessions.get(body.name).status = 'starting';
        if (f.loseLaunchReply) throw new Error('socket closed');
        return started;
      }
      if (route.endsWith('/restart')) {
        f.inspections.push(structuredClone(body));
        const pane = machine.sessions.get(route.split('/')[3]);
        const id = body.restart_attempt;
        if (f.retired.has(id)) return { state: 'retired' };
        if (!pane) return { state: 'absent' };
        assert.equal(pane.restart_attempt, id);
        return { state: pane.running ? 'running' : 'stopped', session: { ...pane, account: pane.account?.id || pane.account } };
      }
      if (route.endsWith('/succession')) {
        const id = body.attempt_id;
        if (body.action === 'status') return { state: f.aborted.has(id) ? 'aborted' : 'none' };
        if (body.action === 'fence') {
          assert.match(route, new RegExp(`/${leadName}/succession$`));
          f.fences.push(id);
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
    machine.leadInputs.set(leadName, { status: admission, receipts });
    await registerMachine();
  };
  f.saved = () => f.hub.thread('t1');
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
  await until(async () => (await f.op()).phase === 'ready_to_promote');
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
  assert.deepEqual(f.fences, [op.attempt_id, op.attempt_id]);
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
    f.cardsPending = 1;
    await f.ready(op);
    await until(() => f.fenced.has(op.attempt_id));
    assert.equal((await f.op()).phase, 'fencing');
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
    f.cardsPending = 0;
    await until(async () => {
      await f.hub.retryQueues();
      const current = await f.op();
      return current.state === 'aborted' || current.phase === 'ready_to_promote';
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
  assert.deepEqual(f.fences, [op.attempt_id, op.attempt_id]);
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
