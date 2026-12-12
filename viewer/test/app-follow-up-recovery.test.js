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
const { publicEntries } = require('../app/follow-through-publication.js');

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

async function request(hub, route, body) {
  const method = body === undefined ? 'GET' : 'POST';
  const url = new URL(`http://localhost/wheelchair/api/${route}`);
  const input = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]),
    { method, url: url.pathname, headers: {} });
  const response = {
    setHeader() {},
    writeHead(status) { this.status = status; },
    end(value) { this.body = value === undefined ? null : JSON.parse(value.toString()); },
  };
  try { await handle(hub, input, response, url, true); }
  catch (error) {
    if (!error.status) throw error;
    return { status: error.status, body: { error: error.message } };
  }
  return response;
}

async function post(hub, route, body) {
  const response = await request(hub, `threads/t1/${route}`, body);
  assert.equal(response.status, 202);
  return response.body;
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
    hub.quietGraceMs = 1;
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
          if (body.id === f.hiddenReceipt) throw new Error('submit acknowledgement unavailable');
          f.inputs.push({ name, ...structuredClone(body) });
          if (name !== leadName && !info.receipts.has(body.id)) info.status.turn_id = `turn-${body.id}`;
          const result = await call(host, route, method, body, timeout);
          if (f.loseSubmit?.(name, body)) {
            f.loseSubmit = null;
            f.hiddenReceipt = body.id;
            throw new Error('submit acknowledgement unavailable');
          }
          if (body.kind === 'initialize' && f.loseInitReply) {
            f.loseInitReply = false;
            throw new Error('initialization reply lost');
          }
          return result;
        }
      }
      if (f.hiddenReceipt && method === 'GET' && route.endsWith(`/receipts/${f.hiddenReceipt}`)) {
        throw appError(503, 'receipt lookup unavailable');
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
    const turnId = status.turn_id;
    const receipt = [...receipts.values()].find(item => item.turn_id === turnId);
    assert.ok(receipt && turnId, `no active receipt for ${name}`);
    const event = { type: 'turn-ended', thread_id: 't1', session: name, pane_generation: 1,
      delivery_id: `completed-${turnId}`, receipt_turn_id: turnId, ...changes };
    Object.assign(receipt, { turn_state: 'ended', completion: event });
    status.turn_id = null;
    status.idle_boundary = `idle-after-${turnId}`;
    return { event, result: await f.hub.event(event) };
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


const follow = require('../app/follow-through.js');
const { splitFollowTrailer, followHash } = require('../../connectors/hub-common.js');
function receipt(text) {
  const trailer = splitFollowTrailer(text).trailer || '';
  const id = /^id: (\S+)$/m.exec(trailer)?.[1];
  const proof = /^proof: (\S+)$/m.exec(trailer)?.[1];
  assert.ok(Boolean(id && proof), 'input carries a disposition receipt');
  return { id, proof };
}
const publish = (f, session, card) => request(f.hub, 'machine/cards', { thread_id: 't1', session, ...card });
const classify = (f, session, receipt) => publish(f, session, {
  kind: 'disposition', ...receipt, outcome: 'working', consent: 'follow-up', action: 'follow-up',
});
const stub = (f, session, receipt, details, deliveryId) => publish(f, session, {
  kind: 'stub', ...details, decision: { record: receipt.id, proof: receipt.proof },
  delivery_id: deliveryId,
});
const scope = { title: 'Export follow-up', summary: 'Move the exact export scope', depends_on_parent: true, commits: [] };
const record = async (f, id) => follow.find(await f.saved(), id);
async function setupAnswer(t, { loseReceipt = false } = {}) {
  const f = await fixture(t);
  await f.message('Please review the export');
  const initial = receipt(f.inputs.at(-1).text);
  const offered = await f.hub.acceptCard({ thread_id: 't1', session: leadName, kind: 'question', fits: 'Review', question: 'Open the export?', options: [{ id: 'yes', label: 'Open it', consequence: 'Opens a thread' }, { id: 'no', label: 'Leave it', consequence: 'No change' }], leaning: 'yes', why: 'Scope', consent: { record: initial.id, proof: initial.proof, actions: { yes: 'follow-up', no: 'none' } }, follow_up: { option: 'yes', open: scope } });
  await f.complete(leadName);
  if (loseReceipt) f.loseSubmit = (name, entry) => name === leadName && entry.kind === 'card';
  await post(f.hub, `cards/${offered.id}/press`, { action: 'answered', value: 'Yes, exactly that' });
  const original = f.inputs.at(-1).text;
  const old = receipt(original);
  assert.equal(splitFollowTrailer(original).text.trim(), answerText(offered));
  assert.equal((await record(f, old.id)).state, loseReceipt ? 'pending' : 'confirmed');
  return { f, offered, original, old };
}
async function queueReplacement(f, work = 'Please continue the review') {
  await f.low();
  await f.message(work);
}

async function promote(f) {
  await f.usage();
  await f.waitStart();
  const op = await f.op();
  await f.ready(op);
  await until(async () => (await f.saved()).active_lead === op.candidate);
  return op.candidate;
}

async function initialize(f, name) {
  await until(async () => { await f.hub.retryQueues(); return (await f.op()).predecessor_stopped_at; });
  assert.equal((await f.saved()).sessions.find(s => s.name === name).init_gate.state, 'pending');
  await f.complete(name);
  await until(async () => {
    await f.hub.retryQueues();
    return (await f.saved()).sessions.find(s => s.name === name).init_gate.state === 'open';
  });
}

const privateInputs = (f, name) => f.inputs.filter(input => input.name === name
  && input.kind === follow.SOURCE && input.text.startsWith(`${follow.CONTEXT} This is a private redelivery`));

async function recovery(f, name, old) {
  return until(async () => {
    await follow.check(f.hub); await f.hub.retryQueues();
    const input = privateInputs(f, name).find(input => {
      const trailer = splitFollowTrailer(input.text).trailer;
      return trailer?.split('\n').includes(`id: ${old.id}`);
    });
    if (input) return input;
    const lead = (await f.saved()).sessions.find(s => s.name === name);
    if (!lead.turn_ended && f.machine.leadInputs.get(name).status.turn_id) await f.complete(name);
    return null;
  });
}
const answerText = offered => `[card ${offered.id}] answered: Yes, exactly that`;
const initializeMarker = '[wc:init]\n[wc:context succession]';
const publicInitialize = `${initializeMarker}\n${JSON.stringify({ predecessor: { name: leadName } })}`;

async function assertPublicAnswer(f, offered) {
  const chat = await request(f.hub, 'threads/t1/chat');
  assert.equal(chat.status, 200);
  const { items, thread } = chat.body;
  assert.deepEqual(items.filter(item => item.card && item.text?.includes('answered:'))
    .map(item => item.text.trim()), [answerText(offered).slice(answerText(offered).indexOf('] ') + 2)]);
  const privateMarkers = /Scoped answer context|Saved answer notification|wc:follow-through|wcft-|"follow_through"|"scope_context"/;
  const surfaces = [
    ['items', items],
    ['thread.sent', thread.sent],
    ['thread.queues', Object.values(thread.queues).flat()],
    ['session.queue', thread.sessions.flatMap(session => session.queue || [])],
  ];
  for (const [surface, entries] of surfaces) {
    assert.equal(privateMarkers.test(JSON.stringify(entries)), false, `${surface} keeps recovery and receipts private`);
  }
  return chat.body;
}

async function assertRecovery(f, offered, old, input) {
  const { text, trailer } = splitFollowTrailer(input.text);
  const current = receipt(input.text);
  assert.ok(current.id === old.id, 'the decision identity is unchanged');
  assert.ok(current.proof !== old.proof, 'the successor has a fresh proof');
  const saved = /^Saved answer notification \(JSON data\): (.+)$/m.exec(text);
  assert.ok(Boolean(saved), 'the recovery carries the answer as data');
  assert.equal(JSON.parse(saved[1]), answerText(offered));
  const contextLine = /^Scoped answer context \(JSON data\): (.+)$/m.exec(trailer);
  assert.ok(Boolean(contextLine), 'the recovery receipt has scoped context');
  const context = JSON.parse(contextLine[1]);
  assert.deepEqual(context, { offer: offered.id, option: 'yes', label: 'Open it', operation: 'open', ...scope, group: null });
  assert.equal((await f.saved()).follow_publication[followHash(splitFollowTrailer(input.text).trailer)], 'private');
  await assertPublicAnswer(f, offered);
  return { current, details: { title: context.title, summary: context.summary,
    depends_on_parent: context.depends_on_parent, commits: context.commits } };
}

async function applyExact(f, name, current, details, deliveryId) {
  assert.equal((await classify(f, name, current)).status, 202);
  const applied = await stub(f, name, current, details, deliveryId);
  assert.equal(applied.status, 202);
  const linked = (await f.saved()).cards.find(card => card.id === applied.body.id);
  const child = await f.hub.thread(linked.thread_id);
  assert.deepEqual({ parent: child.parent, title: child.title, summary: child.context,
    depends_on_parent: child.depends_on_parent, commits: child.commits }, { parent: 't1', ...details });
  assert.equal((await children(f)).length, 1);
  return linked;
}

const children = async f => (await f.hub.state.allThreads()).filter(thread => thread.parent === 't1');

test('7 confirmed typed scoped answer is delivered to the real successor with a fresh usable receipt', async t => {
  const { f, offered, old } = await setupAnswer(t);
  f.refuseActivation = true;
  await queueReplacement(f);
  await f.complete(leadName);
  const name = await promote(f);
  const pending = (await f.saved()).sessions.find(session => session.name === name).queue[0];
  assert.equal(pending.source, 'initialize');
  assert.ok(pending.text.includes(old.id), 'the pending original carries private decision state');
  assert.equal(publicEntries([pending])[0].text === publicInitialize, true);
  const before = await assertPublicAnswer(f, offered);
  assert.deepEqual(before.thread.queues[name].map(entry => entry.source), ['user']);
  assert.deepEqual(before.thread.sessions.find(session => session.name === name).queue.map(entry => entry.source), ['user']);
  f.refuseActivation = false;
  await initialize(f, name);
  const sentInit = f.inputs.find(input => input.name === name && input.kind === 'initialize');
  assert.ok(sentInit.text === pending.text, 'public projection leaves the actual initialization unchanged');
  f.machine.sessions.get(name).transcript = JSON.stringify({
    type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: sentInit.text },
  });
  const input = await recovery(f, name, old);
  const { current, details } = await assertRecovery(f, offered, old, input);
  const after = await assertPublicAnswer(f, offered);
  const sent = after.thread.sent.filter(entry => entry.source === 'initialize');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].text === publicInitialize, true);
  assert.equal((sent[0].visible_text ?? publicInitialize) === publicInitialize, true);
  assert.ok(after.items.some(item => item.context === 'succession' && item.text.includes(leadName)));
  const stale = await classify(f, name, old);
  assert.equal(stale.status, 422);
  assert.equal(/answer context delivered with this receipt/.test(stale.body.error), true);
  assert.equal((await stub(f, name, old, details)).status, 409);
  assert.equal((await record(f, old.id)).budget, 1);
  await applyExact(f, name, current, details);
});

test('trusted initialize projection preserves notice facts and leaves a user quotation intact', () => {
  const payload = '\n{"predecessor":{"name":"old-lead","account":"private"},"follow_through":{"proof":"private"},"follow_up":{"scope":"private"}}';
  const text = initializeMarker + payload;
  const quoted = { source: 'user', text, visible_text: text };
  const initialize = { source: 'initialize', text, visible_text: text };
  const restartMarker = '[wc:init]\n[wc:context restart]';
  const restart = { source: 'initialize', text: restartMarker + '\n{"by":"assistant","cards":["private"]}' };
  const projected = publicEntries([initialize, quoted, restart]);
  const notice = initializeMarker + '\n{"predecessor":{"name":"old-lead"}}';
  assert.deepEqual(projected, [{ ...initialize, text: notice, visible_text: notice }, quoted,
    { ...restart, text: restartMarker + '\n{"by":"assistant"}' }]);
  assert.deepEqual(publicEntries(projected), projected);
  assert.equal(initialize.text, text);
});

async function exhaustAndInterrupt(f, old) {
  await f.complete(leadName);
  const spent = await until(async () => {
    await follow.check(f.hub);
    return f.inputs.find(input => input.name === leadName && input.kind === follow.SOURCE
      && splitFollowTrailer(input.text).trailer?.split('\n').includes(`id: ${old.id}`));
  });
  assert.match(spent.text, /one automatic follow-up/);
  const before = await record(f, old.id);
  assert.equal(before.budget, 0);
  assert.equal(before.interrupted, undefined);
  assert.equal(before.submit_id, spent.id);
  const resetsAt = new Date(Date.now() + 1_500).toISOString();
  const { event, result } = await f.complete(leadName, {
    structured_stop: true, owns_turn: true, quota_interrupted: true, generation: 'scoped-answer-limit',
    reading: { account: 'default-claude', quota_bucket: 'ordinary', at: new Date().toISOString(),
      limited_until: resetsAt, week: { used: 100, resets_at: resetsAt } },
  });
  assert.equal(result.ok, true);
  const after = await record(f, old.id);
  assert.equal(after.state, 'confirmed');
  assert.equal(after.interrupted, 'limit');
  assert.equal(after.budget, 0);
  assert.equal((await usage.readings(f.hub))['default-claude'].limited_until, resetsAt);
  return event;
}

async function replaceAfterLimit(f, event, work) {
  const resetsAt = Date.parse(event.reading.limited_until);
  assert.ok(resetsAt > Date.now(), 'the account is still held when the user queues work');
  const inputCount = f.inputs.length;
  await f.message(work);
  const predecessor = (await f.saved()).sessions.find(session => session.name === leadName);
  assert.equal(predecessor.queue[0].text, work);
  assert.equal(f.inputs.length, inputCount, 'the held predecessor did not receive the queued input');
  assert.equal(f.starts.length, 0);

  await until(() => Date.now() > resetsAt);
  await f.low();
  assert.equal((await usage.readings(f.hub))['default-claude'].limited_until, undefined);
  const name = await promote(f);
  assert.equal(f.starts[0].name, name);
  assert.equal(f.starts[0].idle_start, true);
  assert.equal(f.machine.sessions.get(name).account.id, 'claude-two');
  const successor = (await f.saved()).sessions.find(session => session.name === name);
  assert.equal(successor.queue.find(entry => entry.source === 'user')?.text, work);
  return name;
}

const endIfRunning = (f, name) => f.machine.leadInputs.get(name).status.turn_id ? f.complete(name) : null;
const stopDecision = (f, name, id) => publish(f, name, { kind: 'disposition', id, outcome: 'stopped' });

test('8 queued work starts a successor after the verified account hold expires', async t => {
  const { f, old } = await setupAnswer(t);
  const limit = await exhaustAndInterrupt(f, old);
  await replaceAfterLimit(f, limit, 'Please continue the review');
});

test('8 exhausted general budget survives a verified limit and a lost successor acknowledgement', async t => {
  const { f, offered, old } = await setupAnswer(t);
  const limit = await exhaustAndInterrupt(f, old);
  const name = await replaceAfterLimit(f, limit, 'Please continue the review');
  await initialize(f, name);
  f.loseSubmit = (target, input) => target === name && input.kind === follow.SOURCE;
  const input = await recovery(f, name, old);
  assert.equal(f.hiddenReceipt, input.id);
  const before = await f.saved();
  const pending = before.sessions.find(session => session.name === name).queue[0];
  assert.equal(pending.submit_id, input.id);
  assert.equal(pending.follow_id, old.id);
  await f.restart();
  await f.hub.retryQueues();
  assert.equal((await record(f, old.id)).recovery_id, pending.id);
  const reopened = (await f.saved()).sessions.find(session => session.name === name).queue[0];
  assert.equal(reopened.id, pending.id);
  assert.equal(reopened.submit_id, input.id);
  assert.equal(reopened.follow_id, old.id);
  f.hiddenReceipt = null;
  await until(async () => {
    await f.hub.retryQueues();
    return (await record(f, old.id)).recovery_receipt === receipt(input.text).proof;
  });
  const { current, details } = await assertRecovery(f, offered, old, input);
  const linked = await applyExact(f, name, current, details, 'scoped-child-delivery');
  const replay = await stub(f, name, current, details, 'scoped-child-delivery');
  assert.equal(replay.status, 202);
  assert.equal(replay.body.id, linked.id);
  assert.equal((await publish(f, name, { kind: 'disposition', ...current, outcome: 'done', card: linked.id })).status, 202);
  await endIfRunning(f, name);
  await f.restart();
  assert.equal((await f.hub.event(limit)).duplicate, true);
  await f.usage();
  await f.hub.retryQueues();
  await follow.check(f.hub);
  assert.equal((await record(f, old.id)).budget, 0);
  assert.equal((await record(f, old.id)).outcome, 'done');
  assert.equal(privateInputs(f, name).length, 1);
  assert.equal(f.machine.sessions.get(name).raw_submits.filter(text => text === input.text).length, 1);
  assert.equal((await children(f)).length, 1);
  await assertPublicAnswer(f, offered);
});

for (const [control, words] of [
  ['stop', 'Stop. Do not open the export follow-up.'],
  ['correction', 'Change of plan. Review the import instead. Do not open the export follow-up.'],
]) {
  test(`8 queued ${control} reaches the successor before the old decision can be used`, async t => {
    const { f, offered, old } = await setupAnswer(t);
    const limit = await exhaustAndInterrupt(f, old);
    const name = await replaceAfterLimit(f, limit, words);
    await initialize(f, name);
    await until(() => f.inputs.some(input => input.name === name && input.kind === 'user'));
    await follow.check(f.hub);
    assert.deepEqual(f.inputs.filter(input => input.name === name).map(input => input.kind), ['initialize', 'user']);
    const later = f.inputs.find(input => input.name === name && input.kind === 'user');
    assert.equal(splitFollowTrailer(later.text).text.trim(), words);
    assert.equal((await classify(f, name, old)).status, 422);
    assert.equal((await stopDecision(f, name, old.id)).status, 202);
    await f.complete(name);
    await f.hub.retryQueues();
    await follow.check(f.hub);
    const disposition = await classify(f, name, old);
    assert.equal(disposition.status, 409);
    assert.match(disposition.body.error, /already stopped/);
    const effect = await stub(f, name, old, scope);
    assert.equal(effect.status, 409);
    assert.match(effect.body.error, /already stopped/);
    assert.equal((await record(f, old.id)).outcome, 'stopped');
    assert.deepEqual(privateInputs(f, name), []);
    assert.deepEqual(await children(f), []);
    await assertPublicAnswer(f, offered);
  });
}

test('8 unresolved original delivery stays with the predecessor until its receipt is verified', async t => {
  const { f, offered, old } = await setupAnswer(t, { loseReceipt: true });
  const submitId = f.hiddenReceipt;
  assert.ok(submitId);
  const { result } = await f.complete(leadName);
  assert.equal(result.deferred, true);
  await queueReplacement(f);
  await f.restart();
  await f.hub.retryQueues();
  await f.usage();
  const pending = await record(f, old.id);
  assert.equal(pending.state, 'pending');
  assert.equal(pending.lead, leadName);
  assert.ok(pending.proof === old.proof, 'unresolved delivery retains its original proof');
  assert.equal(pending.submit_id, submitId);
  assert.equal(f.starts.length, 0);
  assert.deepEqual(await children(f), []);
  f.hiddenReceipt = null;
  await f.hub.retryQueues();
  const name = await promote(f);
  await initialize(f, name);
  const input = await recovery(f, name, old);
  const { current, details } = await assertRecovery(f, offered, old, input);
  await applyExact(f, name, current, details);
  assert.equal(f.inputs.filter(input => input.name === leadName && input.id === submitId).length, 1);
});

test('8 an original delivery without answer evidence cannot authorize the successor', async t => {
  const { f, offered, old } = await setupAnswer(t, { loseReceipt: true });
  const submitId = f.hiddenReceipt;
  delete f.receipts.get(submitId).transcript_record;
  await f.complete(leadName);
  await queueReplacement(f);
  f.hiddenReceipt = null;
  await f.hub.retryQueues();
  const name = await promote(f);
  await initialize(f, name);
  await endIfRunning(f, name);
  await f.hub.retryQueues();
  await follow.check(f.hub);
  const saved = await record(f, old.id);
  assert.equal(saved.state, 'pending');
  assert.equal(saved.lead, leadName);
  assert.deepEqual(privateInputs(f, name), []);
  const stale = await classify(f, name, old);
  assert.equal(stale.status, 409);
  assert.match(stale.body.error, /does not hold that request/);
  assert.equal((await stub(f, name, old, scope)).status, 409);
  assert.deepEqual(await children(f), []);
  await assertPublicAnswer(f, offered);
});

test('8 settled original decision is not redelivered on replacement', async t => {
  const { f, offered, old } = await setupAnswer(t);
  assert.equal((await stopDecision(f, leadName, old.id)).status, 202);
  await queueReplacement(f);
  await f.complete(leadName);
  const name = await promote(f);
  await initialize(f, name);
  await endIfRunning(f, name);
  await f.hub.retryQueues();
  await follow.check(f.hub);
  const saved = await record(f, old.id);
  assert.equal(saved.state, 'settled');
  assert.equal(saved.lead, leadName);
  assert.deepEqual(privateInputs(f, name), []);
  assert.equal((await classify(f, name, old)).status, 409);
  assert.equal((await stub(f, name, old, scope)).status, 409);
  assert.deepEqual(await children(f), []);
  await assertPublicAnswer(f, offered);
});
