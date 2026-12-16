'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeDir } = require('./helpers/server.js');
const { Hub, handle } = require('../app/hub.js');
const { Readable } = require('node:stream');
const { makeTemp } = require('../../test-support/run-dir.js');
const { startMachine } = require('./helpers/app-machine.js');
const sessions = require('../app/sessions.js');
const settings = require('../app/settings.js');
const usage = require('../app/usage.js');
const succession = require('../app/succession.js');
const { appError } = require('../app/state.js');
require('./helpers/isolate-models.js');
const { activeLead, currentLiveLead, resolveLeadRecipient, isEligibleDesignerFeedback } = require('../app/lead-recipient.js');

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

async function engineFixture(t, { provider = 'claude', capability = 1, alternate = true, fallback = false } = {}) {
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
        if (f.launchRefusal) throw appError(422, 'start refused');
        if (f.beforeStart) await f.beforeStart(body);
        if (f.aborted.has(body.restart_attempt)) {
          f.lateLaunchRefused = true;
          throw appError(409, 'succession attempt aborted');
        }
        const started = await call(host, route, method, body, timeout);
        if (body.idle_start) {
          const pane = machine.sessions.get(body.name);
          pane.status = 'starting';
          machine.leadInputs.set(body.name, { receipts: new Map(), status: {
            protocol: 1, enrolled: false, account: body.account.id, pane_generation: 1,
            session_instance: body.name, turn_id: null, idle_boundary: 'candidate-idle',
          } });
        }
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
          if (!info.receipts.has(body.id)) info.status.turn_id = `turn-${body.id}`;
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
    machine.leadInputs.set(leadName, { status: admission, receipts });
    await registerMachine();
  };
  f.saved = () => f.hub.thread('t1');
  f.complete = async (name, changes = {}) => {
    const { status, receipts } = machine.leadInputs.get(name);
    const turnId = status.turn_id;
    // The test announces the turn before awaiting the fake machine HTTP
    // request. Only that handler can publish its receipt. Bind the wait to
    // this turn so a later submit cannot satisfy it.
    assert.ok(turnId, `no active turn for ${name}`);
    const receipt = await until(() => [...receipts.values()].find(item => item.turn_id === turnId));
    assert.equal(status.turn_id, turnId);
    const event = { type: 'turn-ended', thread_id: 't1', session: name, pane_generation: 1,
      delivery_id: `completed-${turnId}`, receipt_turn_id: turnId, ...changes };
    Object.assign(receipt, { turn_state: 'ended', completion: event });
    status.turn_id = null;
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
  f.submits = name => machine.sessions.get(name)?.submits || [];
  f.op = async () => (await f.saved())._succession;
  f.waitStart = () => until(() => f.starts.length > 0 && f.machine.sessions.has(f.starts[0].name));
  f.ready = (op, extra) => {
    if (!extra?.restart_attempt && machine.sessions.has(op.candidate)) machine.sessions.get(op.candidate).status = 'ready';
    return f.hub.event({ type: 'ready', thread_id: 't1', session: op.candidate,
      restart_attempt: op.attempt_id, idle_start: true, pane_generation: 1, ...extra });
  };
  return f;
}


async function fixture() {
  const dir = await makeDir('succession-routing-');
  const hub = new Hub({ stateDir: dir }); await hub.state.init();
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { address: 'local', port: 7374 } }));
  await fs.writeFile(path.join(dir, 'machine.json'), JSON.stringify({ host: 'local', port: 7374 }));
  hub.deliver = async () => {};
  const thread = { id: 's'.repeat(12), machine: 'hub', project: '/one', cli: 'codex', active_lead: 'lead-1', cards: [], pinned: {}, queues: {}, sessions: [
    { name: 'lead-1', role: 'lead', live: true, queue: [] },
    { name: 'lead-2', role: 'lead', live: true, succession_candidate: 'try', queue: [] },
    { name: 'worker', role: 'worker', live: true, started_by: 'lead-1', queue: [] },
  ] };
  await hub.state.save(thread); return { hub, thread };
}
const find = (t, name) => t.sessions.find(s => s.name === name);
const result = (hub, t) => hub.acceptCard({ thread_id: t.id, session: 'worker', kind: 'result', task: 'T', outcome: 'done', summary: 'finished' });

test('candidate cannot receive cards or child failure while predecessor is active', async () => {
  const { hub, thread } = await fixture();
  await hub.acceptCard({ thread_id: thread.id, session: 'worker', kind: 'message', to: 'lead-2', text: 'question' });
  await result(hub, thread);
  await hub.event({ thread_id: thread.id, session: 'worker', type: 'turn-failed', error: 'boom', delivery_id: 'fail-1' });
  const saved = await hub.thread(thread.id);
  assert.equal(find(saved, 'lead-1').queue.length, 3);
  assert.match(find(saved, 'lead-1').queue[2].text, /turn failed: boom/);
  assert.equal(find(saved, 'lead-2').queue.length, 0);
});

test('inherited results follow promotion and a later ordinary restart', async () => {
  const { hub, thread } = await fixture();
  find(thread, 'lead-1').live = false; delete find(thread, 'lead-2').succession_candidate; thread.active_lead = 'lead-2'; await hub.save(thread);
  await result(hub, thread);
  let saved = await hub.thread(thread.id);
  assert.equal(find(saved, 'lead-2').queue.length, 1); assert.equal(find(saved, 'worker').started_by, 'lead-1');
  find(saved, 'lead-2').live = false; saved.sessions.push({ name: 'lead-3', role: 'lead', live: true, queue: [] }); saved.active_lead = 'lead-3'; await hub.save(saved);
  await result(hub, saved); saved = await hub.thread(thread.id);
  assert.equal(find(saved, 'lead-3').queue.length, 1); assert.equal(find(saved, 'worker').started_by, 'lead-1');
});

test('dead recorded lead holds arrivals and fallback excludes candidates and failures', async () => {
  const old = { name: 'old', role: 'lead', live: false }, candidate = { name: 'candidate', role: 'lead', live: true, succession_candidate: 'x' }, failed = { name: 'failed', role: 'lead', live: true, succession_failed: 'x' };
  const t = { active_lead: 'old', sessions: [old, candidate, failed] };
  assert.equal(activeLead(t), old); assert.equal(currentLiveLead(t), null); assert.equal(resolveLeadRecipient(t, 'candidate'), 'old');
  delete t.active_lead; assert.equal(activeLead(t), null);
  old.live = true; assert.equal(activeLead(t), old);
  const { hub, thread } = await fixture(); find(thread, 'lead-1').live = false; await hub.save(thread);
  await hub.acceptCard({ thread_id: thread.id, session: 'worker', kind: 'message', to: 'lead-2', text: 'held' });
  const saved = await hub.thread(thread.id); assert.equal(find(saved, 'lead-1').queue.length, 1); assert.equal(find(saved, 'lead-2').queue.length, 0);
});

test('active lead alone can reopen an inherited finished designer', async () => {
  const { hub, thread } = await fixture();
  find(thread, 'lead-1').live = false; delete find(thread, 'lead-2').succession_candidate; thread.active_lead = 'lead-2';
  thread.sessions.push({ name: 'lead-3', role: 'lead', live: true, succession_candidate: 'try2', queue: [] }, { name: 'designer', role: 'designer', live: true, ready: true, turn_ended: true, finished: true, started_by: 'lead-1', queue: [] }); await hub.save(thread);
  for (const sender of ['lead-1', 'lead-3', 'lead-2']) await hub.acceptCard({ thread_id: thread.id, session: sender, kind: 'message', to: 'designer', text: sender });
  let saved = await hub.thread(thread.id); const designer = find(saved, 'designer');
  assert.deepEqual(designer.queue.map(q => q.reopen_designer), [false, false, true]);
  assert.equal(isEligibleDesignerFeedback(saved, find(saved, 'lead-2'), designer), true);
  hub.call = async (_machine, path, method) => {
    if (method === 'GET' && /^\/v1\/sessions\/[^/]+\/message-start\/v1\/capability$/.test(path)) {
      throw Object.assign(new Error('not found'), { status: 404 });
    }
    return {};
  };
  const deliver = require('../app/sessions.js').deliver;
  for (let i = 0; i < 3; i++) { saved = await hub.thread(thread.id); find(saved, 'designer').turn_ended = true; await deliver(hub, saved, find(saved, 'designer')); saved = await hub.thread(thread.id); assert.equal(find(saved, 'designer').finished, i !== 2); }
});

test('quiet child alerts active lead or raises dead card when none is live', async () => {
  for (const live of [true, false]) {
    const { hub, thread } = await fixture(); find(thread, 'lead-1').live = false; delete find(thread, 'lead-2').succession_candidate; find(thread, 'lead-2').live = live; thread.active_lead = 'lead-2';
    Object.assign(find(thread, 'worker'), { quiet_stage: 1, quiet_check_at: new Date(0).toISOString(), owes_reply: true, turn_ended: true }); await hub.save(thread);
    await require('../app/quiet.js').checkQuiet(hub); const saved = await hub.thread(thread.id);
    assert.equal(find(saved, 'lead-2').queue.length, live ? 1 : 0);
    assert.equal(saved.cards.some(c => c.reason === 'quiet_agent'), !live);
    if (live) assert.match(find(saved, 'lead-2').queue[0].text, /ended two turns/);
  }
});

test('active successor clears an inherited child quiet card while candidate cannot', async () => {
  const { hub, thread } = await fixture();
  find(thread, 'lead-1').live = false;
  delete find(thread, 'lead-2').succession_candidate;
  thread.active_lead = 'lead-2';
  thread.sessions.push({ name: 'lead-3', role: 'lead', live: true, succession_candidate: 'next', queue: [] });
  thread.cards.push({ id: 'quiet-1', kind: 'needs', answered: false });
  Object.assign(find(thread, 'worker'), { quiet_card: 'quiet-1', quiet_stage: 3 });
  await hub.save(thread);
  await hub.acceptCard({ thread_id: thread.id, session: 'lead-3', kind: 'message', to: 'worker', text: 'candidate' });
  let saved = await hub.thread(thread.id);
  assert.equal(find(saved, 'worker').quiet_card, 'quiet-1');
  assert.equal(saved.cards.find(c => c.id === 'quiet-1').answered, false);
  await hub.acceptCard({ thread_id: thread.id, session: 'lead-2', kind: 'message', to: 'worker', text: 'follow up' });
  saved = await hub.thread(thread.id);
  assert.equal(find(saved, 'worker').quiet_card, undefined);
  assert.equal(find(saved, 'worker').quiet_stage, 0);
  assert.equal(saved.cards.find(c => c.id === 'quiet-1').answered, true);
});

test('command and sudo outcomes retain queue order through promotion', async () => {
  const { hub, thread } = await fixture();
  const cards = require('../app/cards.js');
  thread.cards.push({ id: 'command', kind: 'command', session: 'lead-1', state: 'running' }, { id: 'sudo', kind: 'sudo', session: 'lead-1', state: 'running' });
  thread.sudo_index = { request: 'sudo' };
  await hub.enqueue(thread, 'lead-1', 'queued work', 'user');
  await cards.applyCommandState(hub, thread, 'command', { state: 'ran', exit_code: 0, output: 'command done' });
  await cards.applySudoState(hub, thread, 'request', { state: 'ran', exit_code: 0, output: 'sudo done' });
  assert.equal(find(thread, 'lead-2').queue.length, 0);
  const predecessor = find(thread, 'lead-1'), successor = find(thread, 'lead-2');
  successor.queue = predecessor.queue.splice(0); predecessor.live = false; delete successor.succession_candidate; thread.active_lead = successor.name;
  await hub.enqueue(thread, successor.name, 'later user message', 'user');
  assert.deepEqual(successor.queue.map(item => item.text), ['queued work', '[card command] ran: exit 0\ncommand done', '[card sudo] sudo ran: exit 0\nsudo done', 'later user message']);
});

test('side conversation reply goes to predecessor during preparation', async () => {
  const { hub, thread } = await fixture();
  const aside = { number: 1, anchor: { quote: 'context' }, history: [], pending: [] };
  await require('../app/asides.js').change(hub, thread, aside, 'close', { outcome: 'changed', line: 'reply' });
  assert.match(find(thread, 'lead-1').queue[0].text, /^reply/);
  assert.equal(find(thread, 'lead-2').queue.length, 0);
});

for (const ready of [true, false]) test(`credential outcome survives ${ready ? 'candidate readiness' : 'candidate startup abort'}`, async t => {
  const f = await engineFixture(t);
  await f.low(); await f.message('queued work'); await f.waitStart();
  const op = await f.op();
  const notice = '[card credential] declined';
  const later = 'later user message';
  const firstLine = text => text.split('\n', 1)[0];
  await f.change(thread => {
    thread.local_run_id = 'run';
    for (const lead of thread.sessions) lead.local_run_id = 'run';
    thread.cards.push({ id: 'credential', kind: 'private_secret', session: leadName });
    const adm = { admission_id: 'admission', local_run_id: 'run', state: 'waiting', dispatch: { instance: 'broker' }, card_id: 'credential' };
    const outcome = require('../app/private-secrets.js').applyBrokerOutcomeLocked(f.hub, thread, adm, { ok: true, instance: 'broker', state: 'cancelled' });
    assert.equal(outcome.deliverTo, leadName);
  });
  await f.message(later);
  if (ready) {
    await f.ready(op);
  } else {
    await f.hub.event({ type: 'stuck', thread_id: 't1', session: op.candidate });
  }
  const settled = await until(async () => {
    await f.hub.retryQueues();
    const current = await f.op();
    return (current.state === 'aborted' || (current.state === 'promoted' && current.predecessor_stopped_at)) && current;
  });
  if (!ready) assert.equal(settled.state, 'aborted');
  const recipient = settled.state === 'promoted' ? op.candidate : leadName;
  assert.equal(currentLiveLead(await f.saved()).name, recipient);
  await until(async () => {
    await f.hub.retryQueues();
    if (f.submits(recipient).map(firstLine).includes(later)) return true;
    if (f.machine.leadInputs.get(recipient).status.turn_id) await f.complete(recipient);
  });
  await f.complete(recipient);
  await f.hub.retryQueues();

  assert.deepEqual(f.submits(recipient).map(firstLine).filter(text => text === notice || text === later), [notice, later]);
  assert.deepEqual(f.inputs.filter(input => firstLine(input.text) === notice).map(input => input.name), [recipient]);
  const saved = await f.saved();
  assert.ok(!find(saved, op.candidate).queue.some(entry => entry.text === notice));
});

test('credential fallback excludes candidate when active lead is not live', async () => {
  const { hub, thread } = await fixture();
  thread.local_run_id = 'run';
  for (const lead of thread.sessions.filter(s => s.role === 'lead')) lead.local_run_id = 'run';
  find(thread, 'lead-1').live = false;
  thread.cards.push({ id: 'credential', kind: 'private_secret', session: 'lead-1' });
  const adm = { admission_id: 'admission', local_run_id: 'run', state: 'waiting', dispatch: { instance: 'broker' }, card_id: 'credential' };
  const outcome = require('../app/private-secrets.js').applyBrokerOutcomeLocked(hub, thread, adm, { ok: true, instance: 'broker', state: 'cancelled' });
  assert.equal(outcome.deliverTo, 'lead-1');
  assert.equal(find(thread, 'lead-2').queue.length, 0);
});

test('command and sudo fallback recipients exclude failed candidates', async () => {
  for (const kind of ['command', 'sudo']) {
    for (const named of [true, false]) {
      const { hub, thread } = await fixture();
      const old = find(thread, 'lead-1'), failed = find(thread, 'lead-2');
      old.live = false; failed.live = false; delete failed.succession_candidate; failed.succession_failed = true;
      thread.cards.push({ id: kind, kind, session: named ? failed.name : 'unknown', state: 'running' });
      thread.sudo_index = { request: 'sudo' };
      const cards = require('../app/cards.js');
      if (kind === 'command') await cards.applyCommandState(hub, thread, kind, { state: 'ran', exit_code: 0 });
      else await cards.applySudoState(hub, thread, 'request', { state: 'ran', exit_code: 0 });
      assert.equal(failed.queue.length, 0);
      assert.equal(old.queue.length, 1);
    }
  }
});

test('upload admission uses predecessor during preparation', async t => {
  const { hub, thread } = await fixture();
  t.mock.method(settings, 'projectAdmission', async () => {});
  let uploads = 0;
  hub.client.stream = async () => { uploads++; return { status: 201, headers: {}, body: Readable.from(['{"path":"/upload"}']) }; };
  const upload = async () => {
    const url = new URL(`http://localhost/wheelchair/api/threads/${thread.id}/uploads?name=a.txt`);
    const request = Object.assign(Readable.from(['a']), { method: 'POST', url: url.pathname, headers: { 'content-length': '1' } });
    const response = { setHeader() {}, writeHead(status) { this.status = status; }, end() {} };
    await handle(hub, request, response, url);
    return response.status;
  };
  assert.equal(await upload(), 201);
  const saved = await hub.thread(thread.id); find(saved, 'lead-1').live = false; await hub.save(saved);
  await assert.rejects(upload(), e => e.status === 409);
  assert.equal(uploads, 1);
});
