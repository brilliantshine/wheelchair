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
const { appError } = require('../app/state.js');
const { addCard } = require('../app/cards.js');
const usage = require('../app/usage.js');
const sessions = require('../app/sessions.js');
const succession = require('../app/succession.js');

const threadId = '1a171a171a17';
const original = `wc-${threadId}-lead`;
const successor = `${original}-2`;
const past = new Date(0).toISOString();
const future = () => new Date(Date.now() + 60_000).toISOString();
const active = thread => thread.sessions.find(lead => lead.name === thread.active_lead);
const notice = thread => thread.cards.findLast(card => card.reason === 'initialization_recovery');

async function until(check) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const found = await check();
    if (found) return found;
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  assert.fail('gated restart did not reach the expected state');
}

function latch() {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  return { wait, release };
}

async function fixture(t, { gate = 'pending', queued = true, gpt = false, initialTick = true, handoff = false } = {}) {
  const machine = await startMachine('machine-test-secret', { leadInputHandoff: handoff });
  t.after(() => machine.stop());
  Object.assign(machine.status, {
    lead_succession: 1, lead_input_protocol: 1, live_restart: 1,
    accounts: [{ id: 'default-claude', cli: 'claude', logged_in: true }],
  });
  machine.status.codex.logged_in = gpt;
  if (gpt) machine.status.accounts.push({ id: 'default-gpt', cli: 'codex', logged_in: true });
  const dir = await makeTemp('gated-restart-');
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));
  const f = { machine, starts: [], submits: [], retires: [], retirements: new Set(), archive: [], switches: 0 };
  const admission = (name, account, enrolled = false) => ({
    status: { protocol: 1, enrolled, enrollment_id: enrolled ? 'enroll' : undefined,
      session_instance: name, pane_generation: 1, idle_boundary: 'idle', account, turn_id: null,
      ...(handoff ? { handoff: 1 } : {}) },
    receipts: new Map(),
  });
  function retire(name, id) {
    f.retirements.add(id);
    const pane = machine.sessions.get(name);
    if (pane) pane.running = false;
  }
  async function open() {
    const hub = new Hub({ stateDir: dir, root: path.resolve(__dirname, '../..'), codeVersion: machine.status.version });
    await hub.state.init();
    const call = async (...args) => (await prepare(...args))();
    const prepare = hub.client.prepareCall.bind(hub.client);
    hub.client.prepareCall = async (host, route, method, body, ...args) => {
      const [pathname] = route.split('?');
      if (pathname === '/v1/archive' || pathname.endsWith('/succession') || body?.kind === 'initialize'
          || (pathname.endsWith('/restart') && ['stop', 'retire'].includes(body?.action))) {
        return () => hub.client.call(host, pathname, method, body, ...args);
      }
      return prepare(host, route, method, body, ...args);
    };
    hub.client.call = async (host, route, method, body, timeout) => {
      const name = route.split('/')[3];
      if (route === '/v1/sessions' && method === 'POST') {
        f.starts.push(structuredClone(body));
        await f.blockStart?.wait;
        if (f.retirements.has(body.restart_attempt)) {
          f.refusedLateStart = true;
          throw appError(409, 'replacement start was retired');
        }
        const result = await call(host, route, method, body, timeout);
        machine.sessions.get(body.name).status = 'starting';
        machine.leadInputs.set(body.name, admission(body.name, body.account.id));
        return result;
      }
      if (route.endsWith('/restart')) {
        const pane = machine.sessions.get(name);
        const id = body.restart_attempt;
        if (body.action === 'retire') {
          f.retires.push({ name, id, saved: await f.saved() });
          await f.blockRetire?.wait;
          if (f.retirementUnavailable) throw Error('retirement unavailable');
          if (pane) assert.equal(pane.restart_attempt, id);
          retire(name, id);
          return { state: 'retired' };
        }
        if (body.action === 'stop') {
          if (pane) pane.running = false;
          return { state: pane ? 'stopped' : 'absent' };
        }
        if (f.retirements.has(id)) return { state: 'retired' };
        if (!pane) return { state: 'absent' };
        return { state: pane.running ? 'running' : 'stopped', session: { ...pane, account: pane.account?.id } };
      }
      if (route.endsWith('/succession')) {
        assert.equal(body.action, 'activate');
        assert.equal(machine.sessions.get(name).restart_attempt, body.attempt_id);
        assert.ok(active(await f.saved()).init_gate.deadline_at, 'initialization deadline precedes activation');
        f.activations = (f.activations || 0) + 1;
        return { state: 'activated' };
      }
      if (route.endsWith('/enroll')) {
        const info = machine.leadInputs.get(name);
        Object.assign(info.status, { enrolled: true, enrollment_id: body.enrollment_id });
        return info.status;
      }
      if (route.startsWith('/v1/lead-input/') && route.endsWith('/submit')) {
        f.submits.push({ name, ...structuredClone(body) });
        if (body.kind === 'initialize') {
          const savedBeforeCall = await f.saved();
          f.initGateAtSubmit = structuredClone(active(savedBeforeCall).init_gate);
          f.initEntryAtSubmit = structuredClone(active(savedBeforeCall).queue.find(item => item.id === body.id));
        }
        // The machine publishes its turn and receipt in the same handler.
      }
      if (route.endsWith('/switch')) f.switches++;
      if (route === '/v1/archive') {
        f.archive.push(structuredClone(body));
        for (const attempt of body.cancel_attempts || []) retire(attempt.name, attempt.restart_attempt);
        if (f.archivePending) return { pending: true, pending_sessions: body.cancel_attempts?.map(item => item.name) };
      }
      return call(host, route, method, body, timeout);
    };
    f.hub = hub;
    t.after(() => hub.close());
  }
  await open();
  f.restartHub = async () => { await f.hub.close(); await open(); };
  f.saved = () => f.hub.thread(threadId);
  f.change = async change => f.hub.withThread(threadId, async () => {
    const thread = await f.saved();
    await change(thread, active(thread));
    await f.hub.save(thread);
  });
  f.tick = () => f.hub.retryQueues();
  f.waitLaunch = () => until(async () => {
    await f.tick();
    const op = (await f.saved())._gated_restart;
    return op?.phase === 'dispatched' && f.starts.some(start => start.name === op.name) && op;
  });
  f.ready = async op => {
    const pane = await until(() => machine.sessions.get(op.name));
    pane.status = 'ready';
    await f.hub.event({ type: 'ready', thread_id: threadId, session: op.name, idle_start: true,
      restart_attempt: op.launch_id, pane_generation: 1, session_instance: op.name });
    await until(async () => {
      await f.tick();
      return f.submits.find(input => input.name === op.name && input.kind === 'initialize'
        && machine.leadInputs.get(op.name)?.receipts.has(input.id));
    });
  };
  f.complete = async (name, extra = {}, { deliver = true } = {}) => {
    const info = machine.leadInputs.get(name);
    const turn = info.status.turn_id;
    const receipt = [...info.receipts.values()].find(item => item.turn_id === turn);
    assert.ok(turn && receipt);
    const completion = { type: 'turn-ended', thread_id: threadId, session: name, pane_generation: 1,
      receipt_turn_id: turn, delivery_id: `ended-${receipt.id}`, ...extra };
    Object.assign(receipt, { turn_state: 'ended', completion });
    info.status.turn_id = null;
    if (deliver) await f.hub.event(completion);
    else await f.hub.withThread(threadId, () => sessions.event(f.hub, completion, undefined, { deliver: false }));
  };
  f.click = async card => f.hub.press(threadId, card.id, { action: 'stop-and-restart' });
  f.keys = async name => {
    const url = new URL(`http://localhost/wheelchair/api/sessions/${name}/keys`);
    const request = Object.assign(Readable.from([Buffer.from('{"keys":"x"}')]), { method: 'POST', url: url.pathname, headers: {} });
    const response = { setHeader() {}, writeHead(status) { this.status = status; }, end() {} };
    try { await handle(f.hub, request, response, url); }
    catch (err) { if (!err.status) throw err; return err.status; }
    return response.status;
  };
  const at = new Date().toISOString();
  const lead = {
    name: successor, role: 'lead', cli: 'claude', provider: 'claude', account: 'default-claude',
    model: 'saved-model', effort: 'high', restart_attempt: 'handoff', created_at: at,
    live: true, ready: true, status: 'ready', turn_ended: true,
    launch_confirmed: true, session_instance: successor, pane_generation: 1,
    init_gate: { state: gate, submit_id: 'first-init', deadline_at: future() },
    _lead_input_enrollment: { state: 'committed', id: 'enroll' },
    queue: [
      ...(gate === 'pending' ? [{ id: 'first-init', source: 'initialize', text: '[wc:init]\ninitial context', at }] : []),
      ...(queued ? [{ id: 'work', source: 'user', text: 'Pending work', at }] : []),
    ],
  };
  machine.sessions.set(successor, { ...lead, running: true, idle_start: true });
  machine.leadInputs.set(successor, admission(successor, lead.account, true));
  await f.hub.save({
    id: threadId, title: 'Recovery', machine: 'hub', project: dir, worktree: dir, branch: `wc/${threadId}`,
    cli: lead.cli, provider: lead.provider, created_at: at, user_at: at, cards: [], pinned: {},
    sessions: [{ name: original, role: 'lead', live: false, superseded_at: at, created_at: at }, lead],
    queues: { [successor]: lead.queue }, active_lead: successor,
    lead_succession: [{ attempt_id: 'handoff', from: original, to: successor, at }],
    _succession: { attempt_id: 'handoff', state: 'promoted', candidate: successor, predecessor: original,
      activated_at: at, predecessor_stopped_at: at },
  });
  if (gate === 'pending' && initialTick) await f.tick();
  return f;
}

for (const failure of ['interrupted', 'hard limit']) {
  test(`(1) ${failure} initialization posts one recovery notice and holds work`, async t => {
    const f = await fixture(t);
    const limitedUntil = future();
    await f.complete(successor, failure === 'interrupted' ? { interrupted: true } : { type: 'limit-hit', limited_until: limitedUntil });
    await f.tick();
    const saved = await f.saved();
    assert.equal(active(saved).init_gate.state, 'recovering');
    assert.equal(saved.cards.filter(card => card.reason === 'initialization_recovery').length, 1);
    assert.equal(notice(saved).init_submit_id, 'first-init');
    assert.deepEqual(active(saved).queue.map(entry => entry.id), ['work']);
    assert.equal(f.switches, 0);
    if (failure === 'hard limit') assert.equal((await usage.readings(f.hub))['default-claude'].limited_until, limitedUntil);
  });
}

test('(2) initialization permission card targets recovery and terminal keys are refused', async t => {
  const f = await fixture(t);
  const { status } = f.machine.leadInputs.get(successor);
  await f.hub.event({ type: 'prompt', notification_type: 'permission_prompt', thread_id: threadId, session: successor,
    prompt_id: 'permission', epoch: 1, enrollment_id: status.enrollment_id, turn_id: status.turn_id, pane_generation: 1 });
  const saved = await f.saved();
  const permission = saved.cards.find(card => card.reason === 'permission_prompt');
  assert.equal(permission.init_submit_id, active(saved).init_gate.submit_id);
  assert.equal(notice(saved).answered, false);
  assert.equal(await f.keys(successor), 409);
  await f.click(permission);
  assert.ok((await f.saved()).sessions.find(item => item.name === successor).init_gate.stop_decision);
});

test('(3, 7) startup deadline owns an unregistered replacement and expires it without releasing work', async t => {
  const f = await fixture(t, { gate: 'recovering' });
  f.blockStart = latch();
  t.after(f.blockStart.release);
  await f.click(notice(await f.saved()));
  const op = await f.waitLaunch();
  await f.hub.pollDead();
  await assert.rejects(() => f.hub.restartLead(threadId), { status: 409 });
  assert.equal(active(await f.saved()).live, true);
  assert.ok(!f.retirements.has(op.launch_id));
  await f.change(thread => { thread._gated_restart.deadline_at = past; });
  await f.tick();
  const saved = await f.saved();
  assert.equal(active(saved).init_gate.state, 'recovering');
  assert.equal(notice(saved).session, op.name);
  assert.deepEqual(active(saved).queue.map(entry => entry.id), ['work']);
  assert.ok(f.retirements.has(op.launch_id));
  f.blockStart.release();
  await until(() => f.refusedLateStart);
  assert.deepEqual(f.submits, []);
});

test('(4) stale action for a successful or older session cannot stop the active lead', async t => {
  const f = await fixture(t, { queued: false });
  const exact = await (async () => {
    let card;
    await f.change(thread => {
      card = addCard(thread, { kind: 'needs', reason: 'permission_prompt', init_submit_id: 'first-init' },
        { system: true, session: successor });
    });
    return card;
  })();
  await f.complete(successor);
  await f.click(exact);
  let stale;
  await f.change((thread, lead) => {
    lead.init_gate.state = 'recovering';
    stale = addCard(thread, { kind: 'needs', reason: 'permission_prompt', init_submit_id: lead.init_gate.submit_id },
      { system: true, session: original });
  });
  await f.click(stale);
  assert.equal(active(await f.saved()).init_gate.stop_decision, undefined);
  assert.deepEqual(f.retires, []);
});

test('(5) stop decision survives hub restart and a late initialization success', async t => {
  const f = await fixture(t);
  f.retirementUnavailable = true;
  await f.change((thread, lead) => { lead.init_gate.deadline_at = past; });
  await f.tick();
  await f.click(notice(await f.saved()));
  await until(() => f.retires.length);
  assert.equal(active(f.retires[0].saved).init_gate.stop_decision, 'restart');
  await f.complete(successor);
  assert.equal(active(await f.saved()).init_gate.state, 'recovering');
  assert.deepEqual(f.submits.map(x => x.kind), ['initialize']);
  await f.restartHub();
  f.retirementUnavailable = false;
  const op = await f.waitLaunch();
  await f.ready(op);
  assert.deepEqual(f.submits.map(x => x.kind), ['initialize', 'initialize']);
  await f.complete(op.name);
  await until(async () => {
    await f.tick();
    return f.submits.length >= 3;
  });
  assert.deepEqual(f.submits.map(x => x.kind), ['initialize', 'initialize', 'user']);
});

for (const dispatch of ['reserved', 'dispatched']) {
  test(`(6) Archive cancels a ${dispatch} gated start before removing the checkout`, async t => {
    const f = await fixture(t, { gate: 'recovering' });
    f.blockStart = latch();
    t.after(f.blockStart.release);
    if (dispatch === 'reserved') {
      const build = sessions.buildStartBody;
      t.mock.method(sessions, 'buildStartBody', function (...args) {
        if (args[0].id === threadId) throw Error('pause before dispatch');
        return build(...args);
      });
    }
    await f.click(notice(await f.saved()));
    const op = dispatch === 'reserved' ? await until(async () => {
      await f.tick();
      const op = (await f.saved())._gated_restart;
      return op?.phase === 'reserved' && op;
    }) : await f.waitLaunch();
    assert.equal(f.machine.sessions.has(op.name), false);
    f.archivePending = true;
    assert.equal((await f.hub.archive(threadId)).pending, true);
    assert.ok(!(await f.saved()).archived);
    assert.deepEqual(f.archive[0].cancel_attempts, [{ name: op.name, restart_attempt: op.launch_id }]);
    f.archivePending = false;
    await f.hub.archive(threadId);
    assert.equal((await f.saved()).archived, true);
    f.blockStart.release();
    if (dispatch === 'dispatched') await until(() => f.refusedLateStart);
    else assert.deepEqual(f.starts, []);
  });
}

test('(8) stalled accepted initialization reaches its deadline after a hub restart', async t => {
  const f = await fixture(t);
  assert.equal(f.machine.leadInputs.get(successor).receipts.get('first-init').disposition, 'accepted');
  await f.change((thread, lead) => { lead.init_gate.deadline_at = past; });
  await f.restartHub();
  await f.tick();
  assert.equal(active(await f.saved()).init_gate.state, 'recovering');
  assert.equal(notice(await f.saved()).init_submit_id, 'first-init');
  await assert.rejects(() => f.hub.archive(threadId), { status: 409 });
  assert.deepEqual(f.archive, []);
});

for (const gpt of [true, false]) {
  test(`(9) initialization limit recovery ${gpt ? 'uses the cross-provider ladder' : 'waits for the only account to reset'}`, async t => {
    const f = await fixture(t, { gpt });
    await f.complete(successor, { type: 'limit-hit', limited_until: future() });
    await f.click(notice(await f.saved()));
    if (!gpt) {
      await until(async () => {
        await f.tick();
        return (await f.saved())._gated_restart?.phase === 'placement';
      });
      assert.deepEqual(f.starts, []);
      await f.change((thread, lead) => { lead.limited_until = past; });
      await usage.record(f.hub, { account: 'default-claude', provider: 'claude', at: new Date().toISOString(), limited_until: past }, { limitOnly: true });
    }
    const op = await f.waitLaunch();
    await f.ready(op);
    assert.equal(f.starts[0].cli, gpt ? 'codex' : 'claude');
    if (!gpt) assert.equal(f.starts[0].model, 'saved-model');
    assert.equal((await f.saved()).lead_succession.length, 1);
  });
}

for (const method of ['live', 'stopped']) {
  test(`(10) ${method} Restart releases exactly one working context after the gate and a hub restart`, async t => {
    const f = await fixture(t, { gate: 'open', queued: false });
    await f.change((thread, lead) => {
      thread.cards.push({ id: 'decision', kind: 'approval', answered: true, answered_action: 'start-building' });
      if (method === 'stopped') lead.live = false;
    });
    if (method === 'live') {
      const body = { expected_lead: successor, attempt_id: 'explicit-click' };
      assert.equal((await f.hub.liveRestartLead(threadId, body)).state, 'pending');
      assert.equal((await f.hub.liveRestartLead(threadId, body)).state, 'pending');
    } else await f.hub.restartLead(threadId);
    const op = await f.waitLaunch();
    await f.ready(op);
    // The fake machine observes dispatch before the hub saves acceptance.
    const before = await until(async () => {
      const saved = await f.saved();
      return active(saved).init_gate.turn_id && saved;
    });
    assert.equal(f.submits.length, 1);
    const workingId = active(before).init_gate.restart_entry.id;
    assert.deepEqual(active(before).queue, []);
    assert.equal(f.machine.leadInputs.get(op.name).receipts.get(f.submits[0].id).turn_state, 'active');
    assert.match(f.submits[0].text, /^\[wc:init\]\n\[wc:context restart\]/);
    await f.complete(op.name, {}, { deliver: false });
    const opened = await f.saved();
    assert.equal(active(opened).init_gate.state, 'open');
    assert.deepEqual(active(opened).queue.map(entry => entry.id), [workingId]);
    await f.restartHub();
    await until(async () => { await f.tick(); return f.submits.length === 2; });
    assert.equal(f.submits[1].kind, 'context');
    assert.match(f.submits[1].text, /"answered_action":"start-building"/);
    await f.complete(op.name);
    await f.tick();
    assert.equal(f.submits.length, 2);
  });
}

test('(13) Freeze retires an unregistered gated launch and prevents its delayed startup', async t => {
  const f = await fixture(t, { gate: 'recovering', queued: false });
  f.blockStart = latch();
  t.after(f.blockStart.release);
  await f.click(notice(await f.saved()));
  const op = await f.waitLaunch();
  const head = 'a'.repeat(40);
  const repository = 'github.com/owner/repo';
  f.machine.handoffReplies.status = { repository, head, branch: `wc/${threadId}`, dirty: false, plan_status: 'approved' };
  f.machine.handoffReplies.push = { repository, head };
  await f.change(thread => { thread.slug = 'plan'; });
  await f.hub.exportThread(threadId);
  const saved = await f.saved();
  assert.equal(saved.handed_off.head, head);
  assert.equal(saved._gated_restart.phase, 'cancelled');
  assert.ok(f.retirements.has(op.launch_id));
  assert.equal(notice(saved).answered, true);
  f.blockStart.release();
  await until(() => f.refusedLateStart);
  assert.deepEqual(f.submits, []);
});

test('confirmed Archive owns a gated retirement while export is preparing its transport', async t => {
  const f = await fixture(t, { gate: 'recovering', queued: false });
  const archive = require('../app/archive-confirmed.js');
  f.hub.archiveAutoSchedule = false;
  f.blockStart = latch();
  const retiring = latch();
  t.after(() => { retiring.release(); f.blockStart.release(); });
  await f.click(notice(await f.saved()));
  const launch = await f.waitLaunch();
  const head = 'a'.repeat(40), repository = 'github.com/owner/repo';
  f.machine.handoffReplies.status = { repository, head, branch: `wc/${threadId}`, dirty: false, plan_status: 'approved' };
  f.machine.handoffReplies.push = { repository, head };
  await f.change(thread => { thread.slug = 'plan'; });
  const prepare = f.hub.client.prepareCall.bind(f.hub.client);
  let prepared = false;
  f.hub.client.prepareCall = async (machine, route, method, body, ...rest) => {
    if (route.endsWith('/restart') && body?.action === 'retire' && body.restart_attempt === launch.launch_id) {
      prepared = true;
      await retiring.wait;
    }
    return prepare(machine, route, method, body, ...rest);
  };
  const exporting = f.hub.exportThread(threadId).catch(error => error);
  try {
    await until(() => prepared);
    const accepted = await archive.confirm(f.hub, threadId, { confirmation_id: 'hold-gated-retirement', incarnation: archive.incarnationOf(await f.saved()) });
    assert.equal(accepted.status, 202);
    retiring.release();
    assert.equal((await exporting).status, 409);
    assert.equal(f.retirements.has(launch.launch_id), false);
    assert.equal((await f.saved())._archive_operation.operation_id, accepted.body.operation_id);
    assert.equal(JSON.parse((await f.hub.handoffFile(threadId)).bytes).head, head);
  } finally { retiring.release(); await exporting; }
});

for (const mode of ['ordinary', 'prepare', 'reply', 'initialize']) {
  test(`gated activation through prepared transport with ${mode === 'ordinary' ? 'no Archive' : `Archive holding ${mode}`}`, async t => {
    const f = await fixture(t, { initialTick: false });
    const archive = require('../app/archive-confirmed.js');
    f.hub.archiveAutoSchedule = false;
    await f.change(thread => {
      thread._gated_restart = { from: original, name: successor, launch_id: 'handoff', phase: 'initializing' };
    });
    const proceed = latch();
    let held = false;
    const prepare = f.hub.client.prepareCall.bind(f.hub.client);
    f.hub.client.prepareCall = async (machine, route, method, body, ...args) => {
      const send = await prepare(machine, route, method, body, ...args);
      if ((mode === 'prepare' && body?.action === 'activate') || (mode === 'initialize' && body?.kind === 'initialize')) {
        held = true;
        await proceed.wait;
      }
      if (mode === 'reply' && body?.action === 'activate') return async () => {
        const result = await send(); held = true; await proceed.wait; return result;
      };
      return send;
    };
    const activating = succession.reconcileGated(f.hub, threadId);
    try {
      if (mode === 'ordinary') {
        await activating;
        assert.equal(f.activations, 1);
        assert.ok(active(await f.saved()).init_gate.activated_at);
        assert.deepEqual(f.submits.map(item => item.kind), ['initialize']);
        return;
      }
      await until(() => held);
      const before = await f.saved();
      const url = new URL(`http://localhost/wheelchair/api/threads/${threadId}/archive-confirmed`);
      const body = { confirmation_id: 'archive-gated-activation', incarnation: archive.incarnationOf(before) };
      const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: url.pathname, headers: {} });
      const response = { setHeader() {}, writeHead(status) { this.status = status; }, end() {} };
      await handle(f.hub, request, response, url);
      assert.equal(response.status, 202);
      const admitted = (await f.saved())._archive_operation;
      assert.deepEqual(admitted.cleanup_dispatches.map(({ target, action, attempt }) => ({ target, action, attempt })),
        mode === 'reply' ? [{ target: successor, action: 'activate', attempt: 'handoff' }] : []);
      proceed.release();
      await activating;
      const archived = await f.saved();
      assert.equal(archived._archive_operation.operation_id, admitted.operation_id);
      assert.equal(active(archived).init_gate.activated_at, active(before).init_gate.activated_at);
      assert.deepEqual(active(archived).queue, []);
      assert.deepEqual(f.submits, []);
      assert.equal(f.activations || 0, mode === 'prepare' ? 0 : 1);
      if (mode === 'reply') assert.ok(archived._archive_operation.cleanup_dispatches[0].confirmed_at);
    } finally { proceed.release(); await activating; }
  });
}

for (const admitted of [false, true]) {
  test(`confirmed Archive owns ordinary gated retirement while its ${admitted ? 'admitted reply' : 'transport preparation'} is held`, async t => {
    const f = await fixture(t, { gate: 'open', queued: false });
    f.hub.archiveAutoSchedule = false;
    const archive = require('../app/archive-confirmed.js');
    const proceed = latch();
    const prepare = f.hub.client.prepareCall.bind(f.hub.client);
    let held = false;
    f.hub.client.prepareCall = async (machine, route, method, body, ...rest) => {
      const send = await prepare(machine, route, method, body, ...rest);
      if (!route.endsWith('/restart') || body?.action !== 'retire') return send;
      if (!admitted) { held = true; await proceed.wait; return send; }
      return async () => { const result = await send(); held = true; await proceed.wait; return result; };
    };
    await f.hub.liveRestartLead(threadId, { expected_lead: successor, attempt_id: 'ordinary-gated-hold' });
    try {
      await until(() => held);
      const url = new URL(`http://localhost/wheelchair/api/threads/${threadId}/archive-confirmed`);
      const body = { confirmation_id: 'archive-ordinary-gated', incarnation: archive.incarnationOf(await f.saved()) };
      const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: url.pathname, headers: {} });
      const response = { setHeader() {}, writeHead(status) { this.status = status; }, end() {} };
      await handle(f.hub, request, response, url);
      assert.equal(response.status, 202);
      const committed = (await f.saved())._archive_operation;
      assert.deepEqual(committed.cleanup_dispatches.map(({ target, action, attempt }) => ({ target, action, attempt })),
        admitted ? [{ target: successor, action: 'retire', attempt: 'handoff' }] : []);
      proceed.release();
      await succession.reconcileGated(f.hub, threadId);
      const after = (await f.saved())._archive_operation;
      assert.equal(after.operation_id, committed.operation_id);
      assert.equal(f.retires.length, Number(admitted));
      if (admitted) assert.ok(after.cleanup_dispatches[0].confirmed_at);
      assert.deepEqual(f.starts, []);
    } finally { proceed.release(); await succession.reconcileGated(f.hub, threadId); }
  });
}

test('gated lead cannot post messages or start helpers until initialization opens', async t => {
  const f = await fixture(t);
  const card = { thread_id: threadId, session: successor, kind: 'message', to: successor, text: 'hello' };
  const start = { calling_session: successor, action: 'start', role: 'reviewer', attempt_id: 'gate-test', brief: 'Review' };
  await assert.rejects(f.hub.acceptCard(card), e => e.status === 409 && /initialization is still gated/.test(e.message));
  await assert.rejects(sessions.sessionRequest(f.hub, start), e => e.status === 409 && /initialization is still gated/.test(e.message));
  await f.change((thread, lead) => { lead.init_gate.state = 'open'; });
  await f.hub.acceptCard(card);
  const started = await sessions.sessionRequest(f.hub, start);
  assert.equal(started.session.role, 'reviewer');
});

const credentialCard = {
  kind: 'private_secret', delivery_id: '5a9a879f-de63-41d3-8e0b-49fee72ca6bb',
  tool_id: 'fixture', revision: '5d656876-ed17-4e54-a7b1-d709c1995b1b', why: 'Read the fixture',
};

for (const recovery of [false, true]) test(`gated ${recovery ? 'recovery ' : ''}lead refuses card side effects and stop while reads remain available`, async t => {
  const f = await fixture(t);
  let name = successor;
  if (recovery) {
    await f.complete(successor, { interrupted: true });
    await f.click(notice(await f.saved()));
    const op = await f.waitLaunch(); await f.ready(op); name = op.name;
    const saved = await f.saved();
    const [agent] = require('../app/agents.js').buildAgents([saved]);
    assert.equal(agent.succession.find(position => position.session.name === name).session.has_brief, true);
    const url = new URL(`http://localhost/wheelchair/api/sessions/${name}/brief`);
    const request = Object.assign(Readable.from([]), { method: 'GET', url: url.pathname, headers: {} });
    let body;
    const response = { setHeader() {}, writeHead(status) { this.status = status; }, end(data) { body = JSON.parse(data); } };
    await handle(f.hub, request, response, url);
    assert.equal(response.status, 200); assert.match(body.brief, /^\[wc:init\]/);
  }
  let admitted = 0, ci = 0, checked = 0;
  t.mock.method(require('../app/private-secrets.js'), 'acceptCard', async () => { admitted++; });
  t.mock.method(require('../app/settings.js'), 'recordProjectCiSeen', async () => { ci++; });
  t.mock.method(require('../app/pr-gate.js'), 'checkPr', async () => { checked++; return { ok: false, has_checks: true }; });
  const cards = [credentialCard, {
    kind: 'done', title: 'Done', can_do: ['Use it'], left_as_is: [],
    pr_url: 'https://github.com/a/b/pull/1', head: 'a'.repeat(40),
  }];
  const results = await Promise.allSettled(cards.map(card => f.hub.acceptCard({ thread_id: threadId, session: name, ...card })));
  assert.deepEqual(results.map(result => ({
    status: result.reason?.status,
    message: result.reason?.message,
  })), cards.map(() => ({
    status: 409,
    message: 'Lead initialization is still gated: finish the context-only turn first.',
  })));
  assert.equal(admitted, 0); assert.equal(checked, 0); assert.equal(ci, 0);
  const saved = await f.saved(); assert.equal(Object.keys(saved.private_secret_admissions || {}).length, 0);
  await assert.rejects(sessions.sessionRequest(f.hub, { calling_session: name, action: 'stop', name: original }), e => e.status === 409 && /initialization is still gated/.test(e.message));
  for (const action of ['list', 'leads', 'history']) assert.ok(await sessions.sessionRequest(f.hub, { calling_session: name, action }));
});

test('credential admission checks the gate again after the hub pre-check', async t => {
  const f = await fixture(t, { gate: 'open' });
  await f.change((thread, lead) => { thread.local_run_id = lead.local_run_id = 'run'; });
  const secrets = require('../app/private-secrets.js');
  const accept = secrets.acceptCard;
  t.mock.method(secrets, 'acceptCard', async (hub, payload) => {
    await f.change((thread, lead) => { lead.init_gate.state = 'pending'; });
    return accept(hub, payload);
  });
  await assert.rejects(f.hub.acceptCard({
    ...credentialCard, thread_id: threadId, session: successor,
  }), e => e.status === 409 && /initialization is still gated/.test(e.message));
  assert.deepEqual((await f.saved()).private_secret_admissions || {}, {});
});

test('project removal fences initialization after preparation and before submission', async t => {
  const f = await fixture(t, { initialTick: false });
  const settings = require('../app/settings.js');
  await settings.update(f.hub, value => { value.project_leads = 'on'; });
  await f.change(thread => { thread.project_lead = true; thread.project_lead_generation = 0; });
  const prepare = f.hub.prepareCall.bind(f.hub);
  let prepared = 0;
  f.hub.prepareCall = async (machine, route, method, body, ...rest) => {
    const send = await prepare(machine, route, method, body, ...rest);
    if (body?.kind === 'initialize') {
      prepared++;
      const thread = await f.saved();
      f.hub.removingProjects.add(settings.projectKey('hub', thread.project));
    }
    return send;
  };
  await f.tick();
  assert.equal(prepared, 1);
  assert.equal(f.submits.length, 0);
  assert.equal(active(await f.saved()).queue.some(entry => entry.source === 'initialize'), true);
});

test('native startup permits only handoff review for its exact turn while follow-ups stay held', async () => {
  const control = require('../app/native-control');
  const gate = { state: 'pending', activated_at: past, dispatched_at: past, turn_id: 't', submit_id: 's',
    deadline_at: new Date(Date.now() + 120000).toISOString() };
  const lead = { name: successor, role: 'lead', live: true, transport: 'native', turn_ended: false,
    native_runtime: { version: 1, capabilities: ['answer'] }, account: 'a', session_instance: 'i', pane_generation: 1,
    init_gate: gate, active_completion_hold: { session_instance: 'i', pane_generation: 1, turn_id: 't', submit_id: 's' } };
  const thread = { id: threadId, active_lead: successor, sessions: [lead],
    _gated_restart: { name: successor, phase: 'initializing' } };
  const request = { kind: 'tool', command: 'Wheelchair tool wheelchair_read_context()', permission: 'p' };
  const answers = [];
  const hub = { thread: async () => thread, withThread: async (_, run) => run(),
    call: async (_, route, method, body) => {
      if (route.endsWith('/review')) return { turn: 't', session_instance: 'i', pane_generation: 1, account: 'a', review: request };
      assert.ok(route.endsWith('/answer'));
      answers.push(body);
      return { outcome: 'accepted' };
    } };
  const review = input => control.review(hub, threadId, input);
  const { key } = (await review()).review;
  const allow = { key, decision: 'allow' };
  for (const fields of [{ state: 'recovering' }, { stop_decision: true }, { turn_id: 'stale' },
    { submit_id: 'other' }, { deadline_at: past }]) {
    const before = { ...gate };
    Object.assign(gate, fields);
    await assert.rejects(review(allow), { status: 409 });
    delete gate.stop_decision;
    Object.assign(gate, before);
  }
  request.kind = 'command';
  await assert.rejects(review(), { status: 409 });
  request.kind = 'tool';
  request.command = 'Wheelchair tool wheelchair_message()';
  await assert.rejects(review(), { status: 409 });
  request.command = 'Wheelchair tool wheelchair_ack_context()';
  await assert.rejects(review(allow), { status: 409 });
  await review({ key: (await review()).review.key, decision: 'allow' });
  assert.equal(answers.length, 1);
  assert.equal(answers[0].turn, 't');
  assert.equal(gate.state, 'pending');
  assert.equal(require('../app/live-restart').isSendNowBlocked(thread, lead), true);

  delete thread._gated_restart;
  delete lead.init_gate;
  lead.queue = [{ restart_context: true }];
  const hold = lead.active_completion_hold;
  hold.initial_role = true;
  await assert.rejects(review(), { status: 409 });
  hold.submit_id = 'role-i';
  const first = await review();
  assert.ok(first.review.key);
  delete hold.initial_role;
  hold.submit_id = 'context';
  hold.is_restart_context = true;
  lead.queue = [];
  await assert.rejects(review({ ...allow, key: first.review.key }), { status: 409 });
  assert.ok((await review()).review.key);
  thread._live_restart = { state: 'pending' };
  await assert.rejects(review(), { status: 409 });
});

test('handoff gated initialization opens only for matching read and reports recovery reasons', () => {
  const handoffStates = ['unread', 'missing', 'unreadable', 'changed', 'handoff_invalid', 'handoff_write_failed', 'handoff_missing', 'handoff_changed'];
  const make = () => ({ archived: false, sessions: [], cards: [], active_lead: 'lead', queues: {} });
  const completion = (handoff, type = 'turn-ended') => ({ type, receipt_turn_id: 'turn', submission: { id: 'submit' }, handoff });
  for (const state of handoffStates) {
    const thread = make(); const lead = { name: 'lead', init_gate: { state: 'pending', handoff: true, submit_id: 'submit', turn_id: 'turn' }, queue: [] };
    thread.sessions.push(lead);
    succession.applyInitializationEvent(thread, lead, completion({ id: 'submit', state }), { appliedTurnEnd: true });
    assert.equal(lead.init_gate.state, 'recovering', state);
    succession.syncRecoveryNotice(thread);
    assert.match(thread.cards.at(-1).body, state === 'unread' ? /lead did not read/ : state.includes('missing') ? /file was missing/ : state.includes('changed') ? /file changed/ : state === 'unreadable' ? /file was unreadable/ : /could not be saved/);
  }
  const thread = make(); const lead = { name: 'lead', init_gate: { state: 'pending', handoff: true, submit_id: 'submit', turn_id: 'turn' }, queue: [] }; thread.sessions.push(lead);
  succession.applyInitializationEvent(thread, lead, completion(null), { appliedTurnEnd: true });
  assert.equal(lead.init_gate.state, 'pending');
  succession.applyInitializationEvent(thread, lead, completion({ id: 'old', state: 'read' }), { appliedTurnEnd: true });
  assert.equal(lead.init_gate.state, 'pending');
  succession.applyInitializationEvent(thread, lead, completion({ id: 'submit', state: 'read' }), { appliedTurnEnd: true });
  assert.equal(lead.init_gate.state, 'open');
});

test('hub handoff startup persists the flag before submit, holds two messages, then releases once in order on read', async t => {
  const f = await fixture(t, { handoff: true, queued: false });
  await f.change((thread, lead) => {
    lead.queue.push({ id: 'held-a', source: 'user', text: 'first held', at: new Date().toISOString() },
      { id: 'held-b', source: 'user', text: 'second held', at: new Date().toISOString() });
    thread.queues[lead.name] = lead.queue;
  });
  await f.tick();
  const initialize = f.submits.find(item => item.kind === 'initialize');
  assert.equal(initialize.handoff, 1, 'submit body carries handoff');
  assert.equal(f.initGateAtSubmit.handoff, true, 'saved init_gate carries handoff before machine call');
  assert.equal(f.initEntryAtSubmit._lead_input.handoff, 1, 'saved reservation carries handoff');
  assert.equal(active(await f.saved()).queue.length, 2, 'both messages remain queued while initialization is pending');
  const receipt = f.machine.leadInputs.get(successor).receipts.get(initialize.id);
  const completion = { type: 'turn-ended', thread_id: threadId, session: successor, pane_generation: 1,
    receipt_turn_id: receipt.turn_id, submission: { id: initialize.id }, handoff: { id: initialize.id, state: 'read' }, delivery_id: 'handoff-read-init' };
  await f.hub.event(completion);
  await f.hub.event(completion);
  await until(async () => { await f.tick(); return f.submits.filter(item => item.kind === 'user').length === 1; });
  await f.complete(successor, {}, { deliver: true });
  await until(async () => { await f.tick(); return f.submits.filter(item => item.kind === 'user').length === 2; });
  assert.deepEqual(f.submits.filter(item => item.kind === 'user').map(item => item.text.split('\n\n[wc:follow-through]')[0]), ['first held', 'second held']);
  assert.equal(f.submits.filter(item => item.kind === 'user').length, 2, 'each held message is delivered exactly once');
});

test('hub handoff initialization ignores unmarked completion and stale or foreign submission ids', async t => {
  const f = await fixture(t, { handoff: true, queued: false });
  const entry = f.submits.find(item => item.kind === 'initialize');
  const receipt = f.machine.leadInputs.get(successor).receipts.get(entry.id);
  const event = handoff => ({ type: 'turn-ended', thread_id: threadId, session: successor, pane_generation: 1,
    receipt_turn_id: receipt.turn_id, submission: { id: entry.id }, handoff, delivery_id: `handoff-${Math.random()}` });
  await f.hub.event(event(undefined));
  assert.equal(active(await f.saved()).init_gate.state, 'pending', 'completion without handoff leaves gate pending');
  await f.hub.event({ ...event({ id: 'old-submission', state: 'read' }), submission: { id: 'old-submission' } });
  assert.equal(active(await f.saved()).init_gate.state, 'pending', 'completion for another submission leaves gate pending');
  await f.hub.event(event({ id: entry.id, state: 'read' }));
  assert.equal(active(await f.saved()).init_gate.state, 'open', 'matching marked completion opens the gate');
});

test('hub restart between handoff submit and completion preserves the startup gate binding', async t => {
  const f = await fixture(t, { handoff: true, queued: false });
  const entry = f.submits.find(item => item.kind === 'initialize');
  const receipt = f.machine.leadInputs.get(successor).receipts.get(entry.id);
  await f.restartHub();
  assert.equal(active(await f.saved()).init_gate.handoff, true);
  await f.hub.event({ type: 'turn-ended', thread_id: threadId, session: successor, pane_generation: 1,
    receipt_turn_id: receipt.turn_id, submission: { id: entry.id }, handoff: { id: entry.id, state: 'read' }, delivery_id: 'after-reload' });
  assert.equal(active(await f.saved()).init_gate.state, 'open');
});

test('hub handoff failures and permanent refusals keep the queue held and explain recovery', async t => {
  const states = ['unread', 'missing', 'unreadable', 'changed', 'handoff_invalid', 'handoff_write_failed', 'handoff_missing', 'handoff_changed'];
  for (const state of states) {
    const f = await fixture(t, { handoff: true, queued: true });
    const entry = f.submits.find(item => item.kind === 'initialize');
    const receipt = f.machine.leadInputs.get(successor).receipts.get(entry.id);
    await f.hub.event({ type: 'turn-ended', thread_id: threadId, session: successor, pane_generation: 1,
      receipt_turn_id: receipt.turn_id, submission: { id: entry.id }, handoff: { id: entry.id, state }, delivery_id: `failure-${state}` });
    await f.tick();
    const saved = await f.saved();
    assert.equal(active(saved).init_gate.state, 'recovering', `${state} recovers the gate`);
    assert.deepEqual(active(saved).queue.map(item => item.id), ['work'], `${state} keeps queued work held`);
    const body = notice(saved).body;
    assert.match(body, state === 'unread' ? /lead did not read/ : state.includes('missing') ? /file was missing/ : state.includes('changed') ? /file changed/ : state === 'unreadable' ? /file was unreadable/ : /could not be saved/, `${state} sentence appears on recovery card`);
    await f.hub.close();
  }
});

test('permanent handoff refusals in the submit reply recover the gate and preserve queued work', async t => {
  for (const reason of ['handoff_invalid', 'handoff_write_failed', 'handoff_missing', 'handoff_changed']) {
    const f = await fixture(t, { handoff: true, queued: true, initialTick: false });
    f.machine.leadInputSubmitReplies['first-init'] = { id: 'first-init', disposition: 'no_effect', permanent: true, reason };
    await f.tick();
    const saved = await f.saved();
    assert.equal(active(saved).init_gate.state, 'recovering', `${reason} submit reply recovers gate`);
    assert.ok(active(saved).queue.some(item => item.id === 'work'), `${reason} keeps work queued`);
    assert.match(notice(saved).body, reason.includes('missing') ? /file was missing/ : reason.includes('changed') ? /file changed/ : /could not be saved/);
  }
});

test('permanent handoff refusals found by receipt lookup recover the gate and preserve queued work', async t => {
  for (const reason of ['handoff_invalid', 'handoff_write_failed', 'handoff_missing', 'handoff_changed']) {
    const f = await fixture(t, { handoff: true, queued: true, initialTick: false });
    f.machine.submitOk = false;
    await f.tick();
    f.machine.submitOk = true;
    f.machine.leadInputs.get(successor).receipts.set('first-init', {
      id: 'first-init', disposition: 'no_effect', permanent: true, reason,
    });
    await f.hub.withThread(threadId, async () => {
      await sessions.reconcileLeadThread(f.hub, await f.saved());
    });
    const saved = await f.saved();
    assert.equal(active(saved).init_gate.state, 'recovering', `${reason} receipt lookup recovers gate`);
    assert.ok(active(saved).queue.some(item => item.id === 'work'), `${reason} keeps work queued`);
    assert.match(notice(saved).body, reason.includes('missing') ? /file was missing/ : reason.includes('changed') ? /file changed/ : /could not be saved/);
  }
});

test('Keep going retries handoff initialization and releases held work only after its read', async t => {
  const f = await fixture(t, { handoff: true, queued: true });
  const first = f.submits.find(item => item.kind === 'initialize');
  const firstReceipt = f.machine.leadInputs.get(successor).receipts.get(first.id);
  await f.hub.event({ type: 'turn-ended', thread_id: threadId, session: successor, pane_generation: 1,
    receipt_turn_id: firstReceipt.turn_id, submission: { id: first.id }, handoff: { id: first.id, state: 'unread' }, delivery_id: 'retry-unread' });
  await f.tick();
  await f.click(notice(await f.saved()));
  const op = await f.waitLaunch();
  await f.ready(op);
  const retry = f.submits.find(item => item.name === op.name && item.kind === 'initialize');
  assert.equal(retry.handoff, 1, 'retry attempt carries handoff');
  assert.deepEqual(active(await f.saved()).queue.map(item => item.id), ['work'], 'retry keeps work held pending read');
  const retryReceipt = f.machine.leadInputs.get(op.name).receipts.get(retry.id);
  await f.hub.event({ type: 'turn-ended', thread_id: threadId, session: op.name, pane_generation: 1,
    receipt_turn_id: retryReceipt.turn_id, submission: { id: retry.id }, handoff: { id: retry.id, state: 'read' }, delivery_id: 'retry-read' });
  await until(async () => { await f.tick(); return f.submits.some(item => item.name === op.name && item.kind === 'user'); });
  assert.equal(f.submits.filter(item => item.name === op.name && item.kind === 'user').length, 1, 'held work is delivered once after retry read');
});

test('legacy and native initialization do not send the handoff flag', async t => {
  const f = await fixture(t, { handoff: false, queued: false });
  await f.tick();
  const initialize = f.submits.find(item => item.kind === 'initialize');
  assert.equal(Object.hasOwn(initialize, 'handoff'), false);
  assert.equal(Object.hasOwn(active(await f.saved()).init_gate, 'handoff'), false);

  const native = await fixture(t, { handoff: true, queued: false, initialTick: false });
  await native.change((thread, lead) => {
    lead.transport = 'native';
    lead.native_runtime = { version: 1, capabilities: ['answer'] };
  });
  native.machine.sessions.get(successor).transport = 'native';
  await native.tick();
  const nativeInitialize = native.submits.find(item => item.kind === 'initialize');
  assert.equal(Object.hasOwn(nativeInitialize, 'handoff'), false, 'native lead ignores a status handoff flag');
  assert.equal(Object.hasOwn(active(await native.saved()).init_gate, 'handoff'), false);
  const nativeReceipt = native.machine.leadInputs.get(successor).receipts.get(nativeInitialize.id);
  await native.hub.event({ type: 'turn-ended', thread_id: threadId, session: successor, pane_generation: 1,
    receipt_turn_id: nativeReceipt.turn_id, submission: { id: nativeInitialize.id }, delivery_id: 'native-unmarked-end' });
  assert.equal(active(await native.saved()).init_gate.state, 'open', 'native unmarked completion opens its gate as before');
});

test('already enrolled lead fetches missing admission status and retries after a failed status fetch', async t => {
  const f = await fixture(t, { handoff: true, queued: false, initialTick: false });
  f.machine.leadInputStatusUnavailable = true;
  await f.tick();
  assert.equal(f.submits.length, 0, 'failed status fetch sends no submit');
  assert.equal(Object.hasOwn(active(await f.saved()).queue[0]._lead_input || {}, 'handoff'), false, 'failed fetch leaves the entry unreserved');
  f.machine.leadInputStatusUnavailable = false;
  await f.tick();
  const submission = f.submits.find(item => item.kind === 'initialize');
  assert.equal(submission.handoff, 1, 'next delivery fetches status and sends handoff');
  assert.equal(active(await f.saved()).init_gate.handoff, true);
});

test('uncertain handoff submit resends with the flag, while a prior unflagged reservation stays unflagged', async t => {
  const f = await fixture(t, { handoff: true, queued: false, initialTick: false });
  f.machine.submitOk = false;
  await f.tick();
  const first = f.submits[0];
  assert.equal(first.handoff, 1);
  f.machine.submitOk = true;
  await f.tick();
  const retry = f.submits.find(item => item.kind === 'initialize');
  assert.equal(retry.id, first.id, 'uncertain retry reuses submission id');
  assert.equal(retry.handoff, 1, 'uncertain retry keeps handoff flag');

  const legacy = await fixture(t, { handoff: false, queued: false, initialTick: false });
  legacy.machine.submitOk = false;
  await legacy.tick();
  assert.equal(Object.hasOwn(legacy.submits[0], 'handoff'), false, 'old reservation has no handoff flag');
  legacy.machine.leadInputs.get(successor).status.handoff = 1;
  legacy.machine.submitOk = true;
  await legacy.tick();
  assert.equal(Object.hasOwn(legacy.submits[1], 'handoff'), false, 'later status cannot upgrade an existing reservation');
});

test('two threads can start handoff gated leads independently', async t => {
  const f = await fixture(t, { handoff: true, queued: false });
  const secondThreadId = '2b282b282b28';
  const secondName = `wc-${secondThreadId}-lead`;
  const at = new Date().toISOString();
  const secondLead = { ...structuredClone(active(await f.saved())), name: secondName, restart_attempt: 'second-start',
    session_instance: secondName, init_gate: { state: 'pending', submit_id: 'second-init', deadline_at: future() },
    queue: [{ id: 'second-init', source: 'initialize', text: '[wc:init]\nsecond context', at }] };
  const secondThread = { ...structuredClone(await f.saved()), id: secondThreadId, active_lead: secondName,
    sessions: [secondLead], queues: { [secondName]: secondLead.queue }, lead_succession: [], _succession: undefined };
  delete secondThread._succession;
  f.machine.sessions.set(secondName, { ...secondLead, running: true, idle_start: true });
  f.machine.leadInputs.set(secondName, { status: { protocol: 1, enrolled: true, enrollment_id: 'enroll',
    session_instance: secondName, pane_generation: 1, idle_boundary: 'idle', account: 'default-claude', turn_id: null, handoff: 1 }, receipts: new Map() });
  await f.hub.save(secondThread);
  await f.tick();
  const both = f.submits.filter(item => item.kind === 'initialize');
  assert.deepEqual(new Set(both.map(item => item.name)), new Set([successor, secondName]));
  assert.ok(both.every(item => item.handoff === 1), 'each thread independently reserves handoff');
  const secondReceipt = f.machine.leadInputs.get(secondName).receipts.get('second-init');
  await f.hub.event({ type: 'turn-ended', thread_id: secondThreadId, session: secondName, pane_generation: 1,
    receipt_turn_id: secondReceipt.turn_id, submission: { id: 'second-init' }, handoff: { id: 'second-init', state: 'read' }, delivery_id: 'second-thread-read' });
  assert.equal(active(await f.saved()).init_gate.state, 'pending', 'completion in the second thread leaves the first pending');
  assert.equal((await f.hub.thread(secondThreadId)).sessions[0].init_gate.state, 'open');
});

test('handoff gate keeps existing permission, limit and deadline checks ahead of the handoff marker', () => {
  for (const [patch, failure] of [[{ permission_open: true }, 'initialization needs permission'], [{}, 'initialization hit an account limit'], [{ init_gate: { state: 'pending', handoff: true, submit_id: 'submit', turn_id: 'turn', deadline_at: past } }, 'initialization deadline expired']]) {
    const lead = { name: 'lead', limited_until: patch.permission_open ? null : new Date(Date.now() + 60_000).toISOString(), init_gate: { state: 'pending', handoff: true, submit_id: 'submit', turn_id: 'turn', deadline_at: future() }, queue: [], ...patch };
    const thread = { archived: false, sessions: [lead], cards: [], active_lead: 'lead', queues: {} };
    succession.applyInitializationEvent(thread, lead, { type: 'turn-ended', receipt_turn_id: 'turn', submission: { id: 'submit' } }, { appliedTurnEnd: true, held: failure === 'initialization hit an account limit' });
    assert.equal(lead.init_gate.failure, failure);
  }
});
