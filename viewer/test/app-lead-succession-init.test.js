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
const quiet = require('../app/quiet.js');
const { latestRootLead } = require('../app/live-restart.js');

const threadId = '1a171a171a17';
const original = `wc-${threadId}-lead`;
const successor = `${original}-2`;
const past = new Date(0).toISOString();
const future = () => new Date(Date.now() + 60_000).toISOString();
const active = thread => thread.sessions.find(lead => lead.name === thread.active_lead);
const openRestartCards = thread => thread.cards.filter(card => card.reason === 'lead_restart' && !card.answered);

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

async function fixture(t, { gate = 'pending', queued = true, gpt = false, initialTick = true } = {}) {
  const machine = await startMachine();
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
      session_instance: name, pane_generation: 1, idle_boundary: 'idle', account, turn_id: null },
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
        if (f.startRefusal) throw appError(400, f.startRefusal);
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
  f.waitRecovery = () => until(async () => {
    await f.tick();
    const saved = await f.saved();
    return saved._gated_restart?.phase === 'recovery' && saved;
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
  f.restartCard = async () => {
    await quiet.checkQuiet(f.hub);
    const cards = openRestartCards(await f.saved());
    assert.equal(cards.length, 1);
    return cards[0];
  };
  f.click = async card => f.hub.press(threadId, card.id, { action: 'stop-and-restart' });
  f.post = async (route, body) => {
    const url = new URL(`http://localhost/wheelchair/api${route}`);
    const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), { method: 'POST', url: url.pathname, headers: {} });
    const response = {
      setHeader() {},
      writeHead(status) { this.status = status; },
      end(data) { this.body = data ? JSON.parse(data) : undefined; },
    };
    try { await handle(f.hub, request, response, url); }
    catch (error) {
      if (!error.status) throw error;
      return { status: error.status, body: { error: error.message } };
    }
    return { status: response.status, body: response.body };
  };
  f.keys = async name => (await f.post(`/sessions/${name}/keys`, { keys: 'x' })).status;
  f.restartDirectly = async () => {
    const response = await f.post(`/threads/${threadId}/restart`, { expected_lead: successor, attempt_id: 'direct-restart' });
    assert.equal(response.status, 200);
    assert.equal(response.body.state, 'pending');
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
  test(`(1) ${failure} initialization reports one startup stall and holds work`, async t => {
    const f = await fixture(t);
    const limitedUntil = future();
    await f.complete(successor, failure === 'interrupted' ? { interrupted: true } : { type: 'limit-hit', limited_until: limitedUntil });
    await f.tick();
    f.hub.initialized = true;
    const card = await f.restartCard();
    const saved = await f.saved();
    const lead = active(saved);
    assert.equal(lead.init_gate.state, 'recovering');
    assert.equal(card.session, lead.name);
    assert.equal(lead._stall.reason, 'startup');
    assert.deepEqual(lead._stall.detail, { delivery: 'not_sent', error: lead.init_gate.failure });
    assert.equal(saved.cards.some(card => card.reason === 'initialization_recovery'), false);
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
  await quiet.checkQuiet(f.hub);
  assert.deepEqual(openRestartCards(await f.saved()), []);
  assert.equal(await f.keys(successor), 409);
  await f.click(permission);
  assert.ok((await f.saved()).sessions.find(item => item.name === successor).init_gate.stop_decision);
});

test('initialization permission holds Restart lead until an answer clears the prompt', async t => {
  const f = await fixture(t);
  const { status } = f.machine.leadInputs.get(successor);
  const prompt = { thread_id: threadId, session: successor, prompt_id: 'permission', epoch: 1,
    enrollment_id: status.enrollment_id, turn_id: status.turn_id, pane_generation: 1 };
  await f.hub.event({ ...prompt, type: 'prompt', notification_type: 'permission_prompt' });
  await quiet.checkQuiet(f.hub);
  const held = await f.saved();
  const permission = held.cards.find(card => card.reason === 'permission_prompt');
  assert.equal(permission.answered, false);
  assert.equal(permission.init_submit_id, active(held).init_gate.submit_id);
  assert.equal(active(held)._stall.reason, 'startup');
  assert.deepEqual(openRestartCards(held), []);
  const clear = await f.hub.event({ ...prompt, type: 'prompt-cleared' });
  assert.equal(clear.applied, true);
  assert.equal((await f.restartCard()).session, successor);
  assert.equal((await f.saved()).cards.find(card => card.id === permission.id).answered, true);
});

test('an initialization completion closes a startup stall and its card before a press', async t => {
  const f = await fixture(t, { queued: false });
  // Start with a reported startup failure while the initialization receipt can still complete.
  await f.change((thread, lead) => quiet.report(f.hub, thread, lead, 'startup',
    { delivery: 'not_sent', error: 'initialization did not complete' }));
  const card = await f.restartCard();
  await f.complete(successor, { end_reason: 'idle' });
  assert.equal(active(await f.saved()).init_gate.state, 'open');
  assert.equal(active(await f.saved())._stall.card, card.id);
  await quiet.checkQuiet(f.hub);
  const saved = await f.saved();
  assert.equal(active(saved)._stall, undefined);
  assert.deepEqual(openRestartCards(saved), []);
  assert.equal(saved.cards.find(item => item.id === card.id).answered, true);
});

test('a recovering initialization does not save again on queue polls', async t => {
  const f = await fixture(t);
  await f.complete(successor, { interrupted: true });
  assert.equal(active(await f.saved()).init_gate.state, 'recovering');
  const card = await f.restartCard();
  const save = t.mock.method(f.hub, 'save');
  await f.tick();
  await f.tick();
  await f.tick();
  await quiet.checkQuiet(f.hub);
  assert.equal(save.mock.callCount(), 0);
  assert.equal(active(await f.saved())._stall.card, card.id);
});

for (const reload of [false, true]) {
  test(`a direct gated launch refusal offers one retry${reload ? ' after reloading the hub' : ' before restarting successfully'}`, async t => {
    const f = await fixture(t, { gate: 'open' });
    assert.deepEqual(openRestartCards(await f.saved()), []);
    f.startRefusal = 'Launch refused before admission';
    await f.restartDirectly();
    const failed = await f.waitRecovery();
    const replacement = active(failed);
    assert.notEqual(replacement.name, successor);
    assert.equal(latestRootLead(failed).name, replacement.name);
    assert.equal(replacement.live, false);
    assert.equal(replacement.init_gate.state, 'recovering');
    assert.equal(replacement._stall, undefined);
    assert.equal(failed._gated_restart.request.error, f.startRefusal);
    assert.equal(f.starts.length, 1);
    assert.equal(f.machine.sessions.has(replacement.name), false);
    assert.deepEqual(openRestartCards(failed), []);
    await f.change(thread => {
      const legacy = addCard(thread, { kind: 'needs', reason: 'sessions_ended', title: 'Sessions ended' },
        { system: true, session: replacement.name });
      legacy.answered = true;
    });

    if (reload) await f.restartHub();
    f.hub.initialized = true;
    const card = await f.restartCard();
    assert.equal(card.session, replacement.name);
    assert.equal(card.body, 'That restart did not work: Launch refused before admission. Try again.');
    const reported = await f.saved();
    assert.equal(active(reported)._stall.reason, 'startup');
    assert.deepEqual(active(reported)._stall.detail, { delivery: 'not_sent', error: f.startRefusal });
    assert.deepEqual(reported.sessions.filter(session => session._stall).map(session => session.name), [replacement.name]);
    assert.equal((await f.restartCard()).id, card.id);
    assert.equal((await f.saved()).cards.filter(item => item.reason === 'lead_restart').length, 1);
    if (reload) return;

    f.startRefusal = null;
    const press = await f.post(`/threads/${threadId}/cards/${card.id}/press`, { action: 'stop-and-restart' });
    assert.equal(press.status, 202);
    assert.equal(press.body.state, 'running');
    const retry = await f.waitLaunch();
    assert.notEqual(retry.name, replacement.name);
    assert.equal(retry.from, replacement.name);
    await f.ready(retry);
    await f.complete(retry.name);
    await quiet.checkQuiet(f.hub);
    const settled = await f.saved();
    assert.equal(active(settled).name, retry.name);
    assert.equal(active(settled).init_gate.state, 'open');
    assert.equal(settled.cards.find(item => item.id === card.id).resolved_by, 'app');
    assert.deepEqual(openRestartCards(settled), []);
  });
}

test('a direct restart on a stopped gated lead reports launch refusal without a live restart request', async t => {
  const f = await fixture(t, { gate: 'open' });
  await f.change((_thread, lead) => {
    Object.assign(lead, { live: false, ready: false, status: 'ended' });
    f.machine.sessions.get(lead.name).running = false;
  });
  f.startRefusal = 'Stopped lead replacement refused';
  const response = await f.post(`/threads/${threadId}/restart`, {});
  assert.equal(response.status, 201);
  const failed = await f.waitRecovery();
  assert.equal(failed._gated_restart.request, undefined);
  assert.notEqual(active(failed).name, successor);
  assert.equal(active(failed).live, false);
  const card = await f.restartCard();
  assert.equal(card.session, active(failed).name);
  assert.equal(card.body, 'That restart did not work: Stopped lead replacement refused. Try again.');
});

test('a direct gated startup deadline reports only after retirement settles', async t => {
  const f = await fixture(t, { gate: 'open' });
  f.blockStart = latch();
  const retire = latch();
  try {
    await f.restartDirectly();
    const op = await f.waitLaunch();
    f.blockRetire = retire;
    await f.change(thread => { thread._gated_restart.deadline_at = past; });
    const tick = f.tick();
    await until(() => f.retires.some(item => item.id === op.launch_id));
    await quiet.checkQuiet(f.hub);
    const retiring = await f.saved();
    assert.equal(retiring._gated_restart.phase, 'retiring');
    assert.equal(active(retiring).init_gate.state, 'recovering');
    assert.equal(active(retiring)._stall, undefined);
    assert.deepEqual(openRestartCards(retiring), []);

    retire.release();
    await tick;
    const failed = await f.waitRecovery();
    assert.equal(active(failed).live, false);
    assert.equal(active(failed).init_gate.failure, 'Lead startup deadline expired');
    assert.equal((await f.restartCard()).session, op.name);
  } finally {
    retire.release();
    f.blockStart.release();
  }
  await until(() => f.refusedLateStart);
});

test('a direct gated failure moves an already open Restart lead card to the failed replacement', async t => {
  const f = await fixture(t, { gate: 'open' });
  await f.change((thread, lead) => quiet.report(f.hub, thread, lead, 'turn_failed'));
  const originalCard = await f.restartCard();
  assert.equal(originalCard.session, successor);
  assert.equal(originalCard.attempt, undefined);

  f.startRefusal = 'Launch refused before admission';
  await f.restartDirectly();
  const failed = await f.waitRecovery();
  const replacement = active(failed);
  assert.equal(replacement.live, false);
  assert.equal(replacement._stall, undefined);
  const card = await f.restartCard();
  assert.equal(card.id, originalCard.id);
  assert.equal(card.session, replacement.name);
  assert.equal(card.body, 'That restart did not work: Launch refused before admission. Try again.');
  const saved = await f.saved();
  assert.equal(active(saved)._stall.card, originalCard.id);
  assert.equal(saved.cards.filter(item => item.reason === 'lead_restart').length, 1);
});

test('(3, 7) startup deadline owns an unregistered replacement and expires it without releasing work', async t => {
  const f = await fixture(t, { gate: 'recovering' });
  f.blockStart = latch();
  t.after(f.blockStart.release);
  await f.click(await f.restartCard());
  const op = await f.waitLaunch();
  await f.hub.pollDead();
  await assert.rejects(() => f.hub.restartLead(threadId), { status: 409 });
  assert.equal(active(await f.saved()).live, true);
  assert.ok(!f.retirements.has(op.launch_id));
  await f.change(thread => { thread._gated_restart.deadline_at = past; });
  await f.tick();
  const saved = await f.saved();
  assert.equal(active(saved).init_gate.state, 'recovering');
  assert.equal((await f.restartCard()).session, op.name);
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
  await f.click(await f.restartCard());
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
    await f.click(await f.restartCard());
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
  assert.equal((await f.restartCard()).session, successor);
  await assert.rejects(() => f.hub.archive(threadId), { status: 409 });
  assert.deepEqual(f.archive, []);
});

for (const gpt of [true, false]) {
  test(`(9) initialization limit recovery ${gpt ? 'uses the cross-provider ladder' : 'waits for the only account to reset'}`, async t => {
    const f = await fixture(t, { gpt });
    await f.complete(successor, { type: 'limit-hit', limited_until: future() });
    await f.click(await f.restartCard());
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
  await f.click(await f.restartCard());
  const op = await f.waitLaunch();
  const head = 'a'.repeat(40);
  const repository = 'github.com/owner/repo';
  f.machine.handoffReplies.status = { repository, head, branch: `wc/${threadId}`, dirty: false, plan_status: 'approved' };
  f.machine.handoffReplies.push = { repository, head };
  let legacy;
  await f.change((thread, lead) => {
    thread.slug = 'plan';
    legacy = addCard(thread, { kind: 'needs', reason: 'initialization_recovery', init_submit_id: lead.init_gate.submit_id },
      { system: true, session: lead.name });
  });
  assert.equal((await f.saved()).cards.find(card => card.id === legacy.id).answered, false);
  await f.hub.exportThread(threadId);
  const saved = await f.saved();
  assert.equal(saved.handed_off.head, head);
  assert.equal(saved._gated_restart.phase, 'cancelled');
  assert.ok(f.retirements.has(op.launch_id));
  assert.equal(saved.cards.find(card => card.id === legacy.id).answered, true);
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
  await f.click(await f.restartCard());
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
    await f.click(await f.restartCard());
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

test('Restart lead 8 and 10: a gated lead retries failed initialization and sends the queued work once', async t => {
  const f = await fixture(t);
  const gatedRestart = t.mock.method(succession, 'requestGatedRestart');
  await f.complete(successor, { interrupted: true });
  const card = await f.restartCard();
  assert.equal((await f.click(card)).state, 'running');
  const first = await f.waitLaunch();
  assert.equal(gatedRestart.mock.calls[0].arguments[3].recovery, true);
  await f.ready(first);
  await f.complete(first.name, { interrupted: true });
  await quiet.checkQuiet(f.hub);
  const failed = await f.saved();
  assert.equal(failed._gated_restart.request.state, 'failed');
  const retry = failed.cards.find(item => item.id === card.id);
  assert.equal(retry.answered, false);
  assert.equal(retry.session, first.name);
  assert.equal(active(failed)._stall.card, card.id);
  assert.equal(active(failed)._stall.reason, 'startup');
  assert.equal(openRestartCards(failed).length, 1);
  assert.equal(failed.cards.some(card => card.reason === 'initialization_recovery'), false);
  assert.ok(retry.body.includes(failed._gated_restart.request.error));
  assert.equal((await f.click(retry)).state, 'running');
  const second = await f.waitLaunch();
  assert.notEqual(first.name, second.name);
  await f.ready(second);
  await f.complete(second.name);
  await until(async () => {
    await f.tick();
    return f.submits.some(item => item.name === second.name && item.text.includes('Pending work'));
  });
  await quiet.checkQuiet(f.hub);
  const saved = await f.saved();
  assert.equal(saved.active_lead, second.name);
  assert.equal(saved.cards.find(item => item.id === card.id).resolved_by, 'app');
  assert.equal(f.submits.filter(item => item.text.includes('Pending work')).length, 1);
});
