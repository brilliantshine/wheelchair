'use strict';

const { waitForHubEffect } = require('./helpers/app.js');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Readable } = require('node:stream');
const { makeDir } = require('./helpers/server.js');
const { splitFollowTrailer } = require('../../connectors/hub-common.js');
const { Hub } = require('../app/hub.js');
const { handle } = require('../app/routes.js');
const settings = require('../app/settings.js');
const threads = require('../app/threads.js');
const sessions = require('../app/sessions.js');
const liveRestart = require('../app/live-restart.js');

async function makeFixture() {
  const dir = await makeDir('restart-queue-');
  const hub = new Hub({ stateDir: dir, root: path.resolve(__dirname, '../..'), codeVersion: 'v1' });
  await hub.state.init();
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { address: 'local', port: 7374 } }));
  await fs.writeFile(path.join(dir, 'machine.json'), JSON.stringify({ host: 'local', port: 7374 }));
  const calls = [];
  const machine = {
    calls,
    status: { ok: true, live_restart: 1, commit: 'v1', version: 'v1' },
    leadInputStatus: null,
    submitHandler: null,
    uploadHandler: null,
    handoffHandler: null,
  };
  hub.client.call = async (machineName, routePath, method, body) => {
    calls.push({ machine: machineName, route: routePath, method, body: body ? structuredClone(body) : undefined });
    if (routePath === '/v1/status' && method === 'GET') return structuredClone(machine.status);
    if (routePath === '/v1/sessions' && method === 'GET') return [];
    if (/^\/v1\/lead-input\/[^/]+$/.test(routePath) && method === 'GET') {
      if (!machine.leadInputStatus) throw Object.assign(new Error('not found'), { status: 404 });
      return structuredClone(machine.leadInputStatus);
    }
    if (routePath.endsWith('/enroll') && routePath.startsWith('/v1/lead-input/') && method === 'POST' && machine.leadInputStatus) {
      Object.assign(machine.leadInputStatus, { enrolled: true, enrollment_id: body.enrollment_id });
      return structuredClone(machine.leadInputStatus);
    }
    if (routePath === '/v1/handoff' && method === 'POST') {
      if (machine.handoffHandler) return machine.handoffHandler(body);
      return {};
    }
    if (routePath.endsWith('/submit') && method === 'POST') {
      if (machine.submitHandler) return machine.submitHandler(routePath, body);
      return { ok: true, turn_start_seq: 0 };
    }
    if (routePath === '/v1/sessions' && method === 'POST') {
      return {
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
    }
    return {};
  };
  hub.client.prepareCall = async (machineName, routePath, method, body) => async () => hub.client.call(machineName, routePath, method, body);
  hub.client.stream = async (machineName, routePath, method, req) => {
    const chunks = [];
    for await (const c of req) chunks.push(Buffer.from(c));
    calls.push({ machine: machineName, route: routePath, method, size: Buffer.concat(chunks).length });
    if (machine.uploadHandler) return machine.uploadHandler(routePath, Buffer.concat(chunks));
    return {
      status: 201,
      headers: { 'content-type': 'application/json' },
      body: Readable.from([JSON.stringify({ path: '/tmp/uploads/t/1-note.txt' })]),
    };
  };
  return { dir, hub, machine };
}

async function api(hub, method, reqPath, body) {
  let status = 0;
  let raw = '';
  const response = {
    writable: true,
    destroyed: false,
    headersSent: false,
    setHeader() {},
    writeHead(code) { status = code; this.headersSent = true; },
    end(chunk = '') { raw = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || ''); },
    destroy() { this.destroyed = true; },
  };
  const url = new URL(`http://127.0.0.1/wheelchair/api${reqPath}`);
  const payload = body === undefined ? [] : [Buffer.from(JSON.stringify(body))];
  const request = Object.assign(Readable.from(payload), { method, url: url.pathname + url.search, headers: {} });
  try {
    await handle(hub, request, response, url);
  } catch (error) {
    status = error.status || 500;
    raw = JSON.stringify({ error: error.message });
  }
  return { status, body: raw ? JSON.parse(raw) : null };
}

async function uploadReq(hub, threadId, name, content) {
  let status = 0;
  let raw = '';
  const buf = Buffer.from(content, 'utf8');
  const req = Readable.from([buf]);
  const url = new URL(`http://127.0.0.1/wheelchair/api/threads/${threadId}/uploads?name=${encodeURIComponent(name)}`);
  req.method = 'POST';
  req.url = url.pathname + url.search;
  req.headers = { 'content-length': String(buf.length) };
  const response = {
    writable: true,
    destroyed: false,
    headersSent: false,
    setHeader() {},
    writeHead(code) { status = code; this.headersSent = true; },
    end(chunk = '') { raw = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk || ''); },
    destroy() { this.destroyed = true; },
  };
  try {
    await handle(hub, req, response, url);
  } catch (error) {
    status = error.status || 500;
    raw = JSON.stringify({ error: error.message });
  }
  return { status, body: raw ? JSON.parse(raw) : null };
}

async function seedPendingThread(hub, id = 'tq-1', overrides = {}) {
  const now = new Date().toISOString();
  const thread = {
    id,
    title: 'Restart queue thread',
    machine: 'hub',
    project: '/tmp/proj',
    cli: 'claude',
    provider: 'claude',
    worktree: '/tmp/wt/tq-1',
    branch: `wc/${id}`,
    sessions: [
      {
        name: `wc-${id}-lead`,
        role: 'lead',
        provider: 'claude',
        account: 'default-claude',
        status: 'stopped',
        live: false,
        restart_hold: true,
        created_at: now,
        queue: [],
      },
    ],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
    delivered_ids: [],
    _live_restart: {
      attempt_id: `att-${id}`,
      expected_lead: `wc-${id}-lead`,
      state: 'pending',
      phase: 'stop_pending',
      stop_dispatched: true,
      created_at: now,
    },
    ...overrides,
  };
  await hub.state.save(thread);
  return thread;
}

async function seedHandoffThread(hub, machine, id, { kind = 'restart', waiting = [] } = {}) {
  const name = `${id}-lead`;
  const at = new Date().toISOString();
  const text = `[wc:context ${kind}] Thread state:\n${JSON.stringify({ thread: id, title: id })}\n${'x'.repeat(17 * 1024)}`;
  const context = { id: `${id}-context`, source: 'context', text, at };
  const queue = [context, ...waiting.map((text, index) => ({ id: `${id}-waiting-${index + 1}`, source: 'user', text, at: new Date(Date.now() + index + 1).toISOString() }))];
  const target = { name, role: 'lead', cli: 'claude', provider: 'claude', account: 'default-claude', transport: 'enrolled',
    live: true, ready: true, status: 'running', turn_ended: true, session_instance: `${id}-instance`, pane_generation: 1,
    _lead_input_enrollment: { state: 'committed', id: `${id}-enrollment` }, queue };
  machine.leadInputStatus = { protocol: 1, enrolled: true, enrollment_id: target._lead_input_enrollment.id,
    handoff: 1, session_instance: target.session_instance, pane_generation: target.pane_generation,
    idle_boundary: 'idle', account: target.account, turn_id: null };
  const thread = { id, title: id, machine: 'hub', project: '/tmp/proj', cli: 'claude', provider: 'claude', active_lead: name,
    ...(kind === 'import' ? { imported: { at: '2026-01-01T00:00:00.000Z', history: [{ who: 'assistant', text: 'y'.repeat(17 * 1024) }] } } : {}),
    sessions: [target], queues: { [name]: queue }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
  await hub.save(thread);
  return { thread, target, context, name };
}

async function completeTurn(hub, threadId, name, submitId, turnId, { handoff } = {}) {
  await sessions.event(hub, { type: 'turn-ended', thread_id: threadId, session: name, pane_generation: 1,
    receipt_turn_id: turnId, submission: { id: submitId, state: 'done' },
    ...(handoff ? { handoff: { id: submitId, state: handoff } } : {}), delivery_id: `completion-${submitId}` },
  new Date().toISOString(), { deliver: false });
}

function submittedTexts(submissions) {
  return submissions.map(item => item.kind === 'context' ? '[context]' : item.text.split('\n\n[wc:follow-through]\n')[0]);
}

function interceptReceipt(hub, submitId, value) {
  const original = hub.call.bind(hub);
  hub.call = async (machineName, route, method, body, ...rest) => {
    if (method === 'GET' && route.endsWith(`/receipts/${submitId}`)) {
      if (value instanceof Error) throw value;
      return structuredClone(value);
    }
    return original(machineName, route, method, body, ...rest);
  };
}

test('restart and import handoff holds release two queued messages once, in order, only after read', async t => {
  for (const kind of ['restart', 'import']) {
    const { hub, machine } = await makeFixture();
    t.after(() => hub.close());
    const id = `handoff-${kind}`;
    const { name, context } = await seedHandoffThread(hub, machine, id, { kind, waiting: ['first after read', 'second after read'] });
    const submissions = [];
    machine.submitHandler = async (_route, body) => {
      submissions.push(structuredClone(body));
      return { id: body.id, disposition: 'accepted', turn_id: `turn-${body.id}`, turn_state: 'active',
        ...(body.handoff === 1 ? { handoff: { id: body.id, state: 'unread' } } : {}) };
    };

    await hub.retryQueues();
    let saved = await hub.thread(id);
    assert.equal(submissions.length, 1);
    assert.equal(submissions[0].handoff, 1, JSON.stringify(machine.calls.filter(call => /lead-input/.test(call.route || ''))));
    assert.equal(saved.sessions[0].handoff_hold, context.submit_id || submissions[0].id);
    if (kind === 'restart') assert.deepEqual(submissions[0].text, context.text);
    else assert.ok(Buffer.byteLength(submissions[0].text, 'utf8') > 16 * 1024);
    assert.deepEqual(saved.sessions[0].queue.map(entry => entry.text), ['first after read', 'second after read']);
    await hub.deliver(await hub.thread(id), name);
    assert.deepEqual(submittedTexts(submissions), ['[context]'], 'queued delivery cannot pass the hold');
    const waiting = saved.sessions[0].queue.filter(entry => entry.source === 'user');
    await assert.rejects(hub.sendNow(id, waiting[1].at), error => error.status === 409);
    assert.deepEqual(submittedTexts(submissions), ['[context]'], 'Send now cannot pass the hold');

    const contextId = submissions[0].id;
    await completeTurn(hub, id, name, contextId, `turn-${contextId}`, { handoff: 'read' });
    saved = await hub.thread(id);
    assert.equal(saved.sessions[0].handoff_hold, undefined);
    assert.equal(saved.sessions[0].turn_ended, true, JSON.stringify(saved.sessions[0]));
    await hub.deliver(await hub.thread(id), name);
    assert.deepEqual(submittedTexts(submissions), ['[context]', 'first after read']);
    const first = submissions[1];
    await completeTurn(hub, id, name, first.id, `turn-${first.id}`);
    await hub.deliver(await hub.thread(id), name);
    assert.deepEqual(submittedTexts(submissions), ['[context]', 'first after read', 'second after read']);
    await hub.retryQueues();
    assert.deepEqual(submittedTexts(submissions), ['[context]', 'first after read', 'second after read']);
    assert.deepEqual(submissions.map(item => item.handoff || 0), [1, 0, 0]);
  }
});

test('a context handoff hold survives hub reload and releases after a read event', async t => {
  const { dir, hub, machine } = await makeFixture();
  t.after(() => hub.close());
  const id = 'handoff-hub-reload';
  const { name } = await seedHandoffThread(hub, machine, id, { waiting: ['after hub reload'] });
  const submissions = [];
  machine.submitHandler = async (_route, body) => {
    submissions.push(structuredClone(body));
    return { id: body.id, disposition: 'accepted', turn_id: `turn-${body.id}`, turn_state: 'active',
      ...(body.handoff === 1 ? { handoff: { id: body.id, state: 'unread' } } : {}) };
  };
  await hub.deliver(await hub.thread(id), name);
  const heldId = (await hub.thread(id)).sessions[0].handoff_hold;
  assert.ok(heldId);

  const { Hub } = require('../app/hub.js');
  const restarted = new Hub({ stateDir: dir, root: path.resolve(__dirname, '../..'), codeVersion: 'v1' });
  await restarted.state.init();
  t.after(() => restarted.close());
  restarted.client.call = async (machineName, route, method, body) => {
    machine.calls.push({ machine: machineName, route, method, body: body ? structuredClone(body) : undefined });
    if (route === '/v1/status' && method === 'GET') return structuredClone(machine.status);
    if (route === '/v1/sessions' && method === 'GET') return [];
    if (/^\/v1\/lead-input\/[^/]+$/.test(route) && method === 'GET') return structuredClone(machine.leadInputStatus);
    if (route.endsWith('/enroll') && method === 'POST') return { ...structuredClone(machine.leadInputStatus), enrolled: true, enrollment_id: body.enrollment_id };
    if (route.endsWith('/submit') && method === 'POST') return machine.submitHandler(route, body);
    return {};
  };
  restarted.client.prepareCall = async (machineName, route, method, body) => async () => restarted.client.call(machineName, route, method, body);

  await sessions.event(restarted, { type: 'turn-ended', thread_id: id, session: name, pane_generation: 1,
    receipt_turn_id: `turn-${heldId}`, submission: { id: heldId, state: 'done' },
    handoff: { id: heldId, state: 'read' }, delivery_id: 'handoff-after-hub-reload' }, new Date().toISOString(), { deliver: false });
  assert.equal((await restarted.thread(id)).sessions[0].handoff_hold, undefined);
  await restarted.deliver(await restarted.thread(id), name);
  assert.deepEqual(submittedTexts(submissions), ['[context]', 'after hub reload']);
  await restarted.retryQueues();
  assert.deepEqual(submittedTexts(submissions), ['[context]', 'after hub reload']);
});

test('Keep going after a converted hold opens on read, then sends fresh restart context before held messages', async t => {
  const { hub, machine } = await makeFixture();
  t.after(() => hub.close());
  const succession = require('../app/succession.js');
  const id = 'handoff-keep-going-order';
  const oldName = `${id}-lead`;
  const name = `${id}-lead-2`;
  const at = new Date().toISOString();
  const held = [{ id: 'held-one', source: 'user', text: 'held one', at }, { id: 'held-two', source: 'user', text: 'held two', at }];
  const predecessor = { name: oldName, role: 'lead', cli: 'claude', provider: 'claude', live: true, ready: true, status: 'running',
    turn_ended: false, pane_generation: 1, session_instance: `${id}-old-instance`, active_submit_id: 'old-context-submit',
    handoff_hold: 'old-context-submit', queue: held };
  const thread = { id, title: id, machine: 'hub', project: '/tmp/proj', cli: 'claude', provider: 'claude', active_lead: oldName,
    sessions: [predecessor], queues: { [oldName]: held }, cards: [], pinned: {}, sent: [], delivered_ids: [] };
  await hub.save(thread);
  await sessions.event(hub, { type: 'turn-ended', thread_id: id, session: oldName, pane_generation: 1,
    submission: { id: 'old-context-submit', state: 'done' }, handoff: { id: 'old-context-submit', state: 'unread' },
    delivery_id: 'old-context-unread' }, new Date().toISOString(), { deliver: false });
  const current = await hub.thread(id);
  assert.equal(current.sessions[0].init_gate.state, 'recovering');
  const request = await succession.requestGatedRestart(hub, current, current.sessions[0], { recovery: true, by: 'user' });
  assert.match(request.restart_entry.text, /^\[wc:context restart\]/);
  // Let the asynchronous stop phase observe a closed hub; this test models the
  // replacement becoming ready while checking its queued initialization and work.
  hub.closed = true;
  await new Promise(resolve => setImmediate(resolve));
  hub.closed = false;
  const savedAfterKeepGoing = await hub.thread(id);
  const restartEntry = savedAfterKeepGoing._gated_restart.restart_entry;
  delete savedAfterKeepGoing._gated_restart;
  const target = { name, role: 'lead', cli: 'claude', provider: 'claude', account: 'default-claude', transport: 'enrolled', live: true, ready: true, status: 'running', turn_ended: true,
    session_instance: `${id}-instance`, pane_generation: 1, _lead_input_enrollment: { state: 'committed', id: `${id}-enrollment` },
    init_gate: { submit_id: 'retry-initialize', deadline_at: new Date(Date.now() + 60_000).toISOString(), state: 'pending', handoff: true, restart_entry: restartEntry },
    queue: [{ id: 'retry-initialize', source: 'initialize', text: 'Start the new lead.' }, ...held] };
  savedAfterKeepGoing.sessions.push(target);
  savedAfterKeepGoing.active_lead = name;
  savedAfterKeepGoing.queues[name] = target.queue;
  await hub.save(savedAfterKeepGoing);
  machine.leadInputStatus = { protocol: 1, enrolled: true, enrollment_id: `${id}-enrollment`, handoff: 1,
    session_instance: `${id}-instance`, pane_generation: 1, idle_boundary: 'idle', account: 'default-claude', turn_id: null };
  const submissions = [];
  machine.submitHandler = async (_route, body) => {
    submissions.push(structuredClone(body));
    return { id: body.id, disposition: 'accepted', turn_id: `turn-${body.id}`, turn_state: 'active',
      ...(body.handoff === 1 ? { handoff: { id: body.id, state: 'unread' } } : {}) };
  };

  let currentThread = await hub.thread(id);
  await sessions.deliverInitialization(hub, currentThread, currentThread.sessions.find(session => session.name === name));
  assert.equal(submissions.length, 1);
  assert.deepEqual(submittedTexts(submissions), ['Start the new lead.'], 'the restart entry and held messages wait for the initialization read');
  const initId = submissions[0].id;
  await sessions.event(hub, { type: 'turn-ended', thread_id: id, session: name, pane_generation: 1,
    receipt_turn_id: `turn-${initId}`, submission: { id: initId, state: 'done' }, handoff: { id: initId, state: 'read' },
    delivery_id: 'keep-going-initialize-read' }, new Date().toISOString(), { deliver: false });
  let saved = await hub.thread(id);
  assert.equal(saved.sessions.find(session => session.name === name).init_gate.state, 'open');
  assert.deepEqual(saved.sessions.find(session => session.name === name).queue.map(entry => entry.id), [restartEntry.id, 'held-one', 'held-two']);

  await hub.deliver(saved, name);
  const restart = submissions[1];
  assert.match(restart.text, /^\[wc:context restart\]/);
  assert.deepEqual(submittedTexts(submissions), ['Start the new lead.', '[context]']);
  await sessions.event(hub, { type: 'turn-ended', thread_id: id, session: name, pane_generation: 1,
    receipt_turn_id: `turn-${restart.id}`, submission: { id: restart.id, state: 'done' }, delivery_id: 'keep-going-context-ended' },
  new Date().toISOString(), { deliver: false });
  await hub.deliver(await hub.thread(id), name);
  const first = submissions[2];
  assert.deepEqual(submittedTexts(submissions), ['Start the new lead.', '[context]', 'held one']);
  await sessions.event(hub, { type: 'turn-ended', thread_id: id, session: name, pane_generation: 1,
    receipt_turn_id: `turn-${first.id}`, submission: { id: first.id, state: 'done' }, delivery_id: 'keep-going-first-ended' },
  new Date().toISOString(), { deliver: false });
  await hub.deliver(await hub.thread(id), name);
  assert.deepEqual(submittedTexts(submissions), ['Start the new lead.', '[context]', 'held one', 'held two']);
  await hub.retryQueues();
  assert.deepEqual(submittedTexts(submissions), ['Start the new lead.', '[context]', 'held one', 'held two']);
});

test('uncertain handoff resend keeps its id and flag; a temporary refusal gets a new held reservation', async t => {
  const { hub, machine } = await makeFixture();
  t.after(() => hub.close());
  const { name, context } = await seedHandoffThread(hub, machine, 'handoff-reservation-retry');
  const submissions = [];
  machine.submitHandler = async (_route, body) => {
    submissions.push(structuredClone(body));
    if (submissions.length <= 1) throw Object.assign(new Error('temporarily unavailable'), { status: 503 });
    if (submissions.length === 2) return { id: body.id, disposition: 'no_effect', permanent: false, reason: 'temporary refusal' };
    throw Object.assign(new Error('temporarily unavailable'), { status: 503 });
  };

  await hub.deliver(await hub.thread('handoff-reservation-retry'), name);
  let saved = await hub.thread('handoff-reservation-retry');
  const oldId = saved.sessions[0].queue[0].submit_id;
  assert.equal(saved.sessions[0].handoff_hold, oldId);
  await hub.deliver(saved, name);
  assert.deepEqual(submissions.slice(0, 2).map(body => [body.id, body.handoff]), [[oldId, 1], [oldId, 1]]);
  saved = await hub.thread('handoff-reservation-retry');
  assert.equal(saved.sessions[0].handoff_hold, undefined);
  assert.equal(saved.sessions[0].queue[0].submit_id, undefined);

  await hub.deliver(saved, name);
  saved = await hub.thread('handoff-reservation-retry');
  const nextId = saved.sessions[0].handoff_hold;
  assert.ok(nextId && nextId !== oldId);
  assert.deepEqual(submissions.map(body => body.handoff), [1, 1, 1]);
  assert.equal(submissions[2].id, nextId);
  assert.equal(saved.sessions[0].queue[0].submit_id, nextId);
  assert.equal(context.id, 'handoff-reservation-retry-context');
});

test('permanent handoff refusals from submit and receipt lookup explain recovery and keep messages held', async t => {
  // Submit reply path.
  {
    const { hub, machine } = await makeFixture();
    t.after(() => hub.close());
    const { name } = await seedHandoffThread(hub, machine, 'handoff-submit-refusal', { waiting: ['held behind refusal'] });
    machine.submitHandler = async (_route, body) => ({ id: body.id, disposition: 'no_effect', permanent: true, reason: 'handoff_changed' });
    await hub.deliver(await hub.thread('handoff-submit-refusal'), name);
    const saved = await hub.thread('handoff-submit-refusal');
    assert.equal(saved.sessions[0].init_gate?.state, 'recovering');
    assert.deepEqual(saved.sessions[0].queue.map(entry => entry.text), [saved.sessions[0].queue[0].text, 'held behind refusal']);
    assert.match(saved.cards.find(card => card.reason === 'initialization_recovery')?.body || '', /handoff file changed/i);
  }

  // Receipt lookup path after the pane ended with an uncertain accepted reservation.
  {
    const { hub, machine } = await makeFixture();
    t.after(() => hub.close());
    const { name } = await seedHandoffThread(hub, machine, 'handoff-receipt-refusal', { waiting: ['held behind receipt refusal'] });
    machine.submitHandler = async (_route, body) => ({ id: body.id, disposition: 'queued' });
    await hub.deliver(await hub.thread('handoff-receipt-refusal'), name);
    let saved = await hub.thread('handoff-receipt-refusal');
    const submitId = saved.sessions[0].handoff_hold;
    saved.sessions[0].live = false;
    saved.sessions[0].ready = false;
    saved.sessions[0].status = 'ended';
    await hub.save(saved);
    interceptReceipt(hub, submitId, { id: submitId, disposition: 'no_effect', permanent: true, reason: 'handoff_missing' });
    await hub.retryQueues();
    saved = await hub.thread('handoff-receipt-refusal');
    assert.equal(saved.sessions[0].init_gate?.state, 'recovering');
    assert.ok(saved.sessions[0].queue.some(entry => entry.text === 'held behind receipt refusal'));
    assert.match(saved.cards.find(card => card.reason === 'initialization_recovery')?.body || '', /handoff file was missing/i);
  }
});

test('a handoff hold leaves card posting and child-session start available', async t => {
  const { hub, machine } = await makeFixture();
  t.after(() => hub.close());
  const { name } = await seedHandoffThread(hub, machine, 'handoff-card-child');
  machine.submitHandler = async (_route, body) => ({ id: body.id, disposition: 'accepted', turn_id: `turn-${body.id}`, turn_state: 'active', handoff: { id: body.id, state: 'unread' } });
  await hub.deliver(await hub.thread('handoff-card-child'), name);
  let saved = await hub.thread('handoff-card-child');
  assert.ok(saved.sessions[0].handoff_hold);

  const posted = await hub.acceptCard({ thread_id: 'handoff-card-child', session: name, kind: 'question', fits: 'The build',
    question: 'Should the child inspect the build?', options: [{ id: 'yes', label: 'Yes', consequence: 'Inspect it' }, { id: 'no', label: 'No', consequence: 'Leave it' }],
    leaning: 'yes', why: 'The lead needs a second view.' });
  assert.ok(posted?.id);

  const child = await hub.sessionRequest({ calling_session: name, action: 'start', role: 'sub-lead', attempt_id: 'handoff-child-1', brief: 'Inspect the build.' });
  assert.equal(child.session?.role, 'sub-lead');
  saved = await hub.thread('handoff-card-child');
  assert.ok(saved.sessions[0].handoff_hold);
  assert.ok(saved.sessions.some(session => session.role === 'sub-lead'));
});

test('(1) held text and upload queued during pending restart, and refused on project removal/disconnect, archive, and frozen', async () => {
  const { hub, machine } = await makeFixture();
  await seedPendingThread(hub, 't-held');

  const chat0 = await api(hub, 'GET', '/threads/t-held/chat');
  assert.equal(chat0.status, 200);
  assert.equal(chat0.body.thread.restart_pending, true);
  assert.equal(chat0.body.thread.restart_can_queue, true);
  assert.equal(chat0.body.thread.restart_send_now_blocked, true);

  const upOk = await uploadReq(hub, 't-held', 'note.txt', 'hello');
  assert.equal(upOk.status, 201);
  assert.equal(upOk.body.path, '/tmp/uploads/t/1-note.txt');

  const msgOk = await api(hub, 'POST', '/threads/t-held/messages', { text: 'held msg\n[attached: /tmp/uploads/t/1-note.txt]' });
  assert.equal(msgOk.status, 202);
  assert.equal(msgOk.body.queued, true);

  // Project removal in progress -> refuses text & upload, chat reports restart_can_queue: false
  const canonical = await settings.canonicalMachine(hub, 'hub');
  const projKey = settings.projectKey(canonical, '/tmp/proj');
  hub.removingProjects.add(projKey);
  const chatRem = await api(hub, 'GET', '/threads/t-held/chat');
  assert.equal(chatRem.body.thread.restart_can_queue, false);
  assert.equal((await api(hub, 'POST', '/threads/t-held/messages', { text: 'nope' })).status, 409);
  assert.equal((await uploadReq(hub, 't-held', 'a.txt', 'x')).status, 409);
  hub.removingProjects.delete(projKey);

  // Disconnected project -> refuses text & upload, chat reports restart_can_queue: false
  await settings.update(hub, (v) => {
    v.disconnected_projects = [{ machine: canonical, path: '/tmp/proj' }];
  });
  const chatDisc = await api(hub, 'GET', '/threads/t-held/chat');
  assert.equal(chatDisc.body.thread.restart_can_queue, false);
  assert.equal((await api(hub, 'POST', '/threads/t-held/messages', { text: 'nope' })).status, 409);
  assert.equal((await uploadReq(hub, 't-held', 'a.txt', 'x')).status, 409);
  await settings.update(hub, (v) => { v.disconnected_projects = []; });

  // Archived -> refuses text & upload, chat reports restart_can_queue: false
  await hub.withThread('t-held', async () => {
    const t = await hub.thread('t-held');
    t.archived = true;
    await hub.save(t);
  });
  const chatArch = await api(hub, 'GET', '/threads/t-held/chat');
  assert.equal(chatArch.body.thread.restart_can_queue, false);
  assert.equal((await api(hub, 'POST', '/threads/t-held/messages', { text: 'nope' })).status, 409);
  assert.equal((await uploadReq(hub, 't-held', 'a.txt', 'x')).status, 409);

  // Frozen (handed_off) -> refuses text & upload, chat reports restart_can_queue: false
  await hub.withThread('t-held', async () => {
    const t = await hub.thread('t-held');
    t.archived = false;
    t.handed_off = { at: new Date().toISOString(), head: 'a'.repeat(40) };
    await hub.save(t);
  });
  const chatFrozen = await api(hub, 'GET', '/threads/t-held/chat');
  assert.equal(chatFrozen.body.thread.restart_can_queue, false);
  assert.equal((await api(hub, 'POST', '/threads/t-held/messages', { text: 'nope' })).status, 409);
  assert.equal((await uploadReq(hub, 't-held', 'a.txt', 'x')).status, 409);

  // Retained queue was not lost by any refused action
  const stored = await hub.thread('t-held');
  assert.equal(stored.sessions[0].queue.length, 1);
  assert.equal(stored.sessions[0].queue[0].id, msgOk.body.id);
});

test('(2) context priority across retry, late merge, prepends, lost ack, and special stopped compatibility', async () => {
  const { hub, machine } = await makeFixture();
  const now = new Date().toISOString();
  const thread = {
    id: 't-merge',
    title: 'Merge order',
    machine: 'hub',
    project: '/tmp/proj',
    cli: 'claude',
    sessions: [
      {
        name: 'lead-1',
        role: 'lead',
        live: false,
        queue: [
          // Prepended entry has newer timestamp than second entry -> per-queue order must win over timestamp
          { id: 'prep', text: 'Continue.', source: 'app', at: '2026-12-06T00:00:05.000Z' },
          { id: 'm1', text: 'user-1', source: 'user', at: '2026-12-06T00:00:01.000Z', submit_id: 'uncertain-sub-1' },
          { id: 'ctx-old', text: '[wc:context restart] old', source: 'context', restart_context: true, at: '2026-12-06T00:00:00.000Z' },
        ],
      },
      {
        name: 'lead-2',
        role: 'lead',
        live: false,
        queue: [
          { id: 'm2', text: 'card answer', source: 'card', at: '2026-12-06T00:00:02.000Z' },
          { id: 'm3', text: '[wc:from worker-1] result: done', source: 'result', at: '2026-12-06T00:00:03.000Z' },
        ],
      },
      {
        name: 'lead-3',
        role: 'lead',
        live: true,
        ready: true,
        turn_ended: true,
        queue: [{ id: 'm0', text: 'already on lead-3', source: 'user', at: now }],
      },
    ],
    cards: [
      { id: 'n1', kind: 'needs', title: 'Sessions ended', answered: false },
      { id: 'secret-card', kind: 'private_secret', data: { state: 'waiting', code: 'private-entry-test-code' } },
    ],
    pinned: {},
    queues: {},
    sent: [],
    delivered_ids: [],
  };
  await hub.state.save(thread);

  const t = await hub.thread('t-merge');
  const target = t.sessions[2];
  const { context } = threads.migrateEndedLeadQueues(hub, t, target);
  assert.equal(target.queue.filter((e) => e.restart_context === true).length, 1);
  assert.equal(target.queue[0].restart_context, true);
  assert.deepEqual(
    target.queue.slice(1).map((e) => e.id),
    ['m2', 'm3', 'prep', 'm1', 'm0'],
  );
  // Uncertain submit_id preserved and flagged in restart context
  assert.equal(target.queue.find((e) => e.id === 'm1').submit_id, 'uncertain-sub-1');
  assert.match(context, /"may_have_reached_outgoing_lead":true/);
  assert.match(context, /"id":"m1"/);
  assert.match(context, /"id":"secret-card"/);
  assert.doesNotMatch(context, /private-entry-test-code/);
  assert.equal(t.cards.find((card) => card.id === 'secret-card').data.code, 'private-entry-test-code');
  assert.equal(t.cards[0].answered, true);

  // Prepend (first=true) must insert AFTER restart_context!
  await sessions.enqueue(hub, t, target.name, 'Carry on.', 'app', true, { save: true, deliver: false });
  assert.equal(target.queue[0].restart_context, true);
  assert.equal(target.queue[1].text, 'Carry on.');

  // Special thread stopped restart keeps card answers and drops auto_group
  await settings.update(hub, (v) => { v.assistant = 'on'; });
  const specialThread = {
    id: 't-pl',
    title: 'Assistant',
    assistant: true,
    machine: 'hub',
    project: '/tmp/proj',
    cli: 'claude',
    sessions: [
      {
        name: 'pl-1',
        role: 'lead',
        live: false,
        queue: [
          { id: 'c1', text: '[card x] picked: a', source: 'card', at: now },
          { id: 'ag1', text: 'auto group', source: 'app', auto_group: true, at: now },
          { id: 'u1', text: 'real user msg', source: 'user', at: now },
        ],
      },
    ],
    cards: [{ id: 'x', kind: 'question', question: 'Choose?', answered: true, answered_action: 'picked', answered_value: 'a' }, { id: 'open', kind: 'question', question: 'Open?', answered: false }],
    pinned: {},
    queues: {},
  };
  await hub.state.save(specialThread);
  const newSpecialLead = await hub.restartLead('t-pl');
  const savedSpecial = await hub.thread('t-pl');
  const plNew = savedSpecial.sessions.find((s) => s.name === newSpecialLead.name);
  assert.match(plNew.queue.find((e) => e.id === 'c1').text, /decision:.*Choose/);
  assert.equal(plNew.queue.some((e) => e.id === 'ag1'), false);
  assert.equal(savedSpecial.cards.find((c) => c.id === 'open').retracted_at, undefined);
  assert.equal(plNew.queue.some((e) => e.id === 'u1'), true);
});

test('(3) restart_context receipt earlier/later than end/failure, discarded hook seq, and stale event protection', async () => {
  // 3a: Receipt arrives BEFORE matching turn-ended (turn_start_seq=5, turn_end_seq=6);
  //     stale event (seq<=5) and wrong seq (7? no, stale 5) cannot release hold; exact 6 releases hold.
  {
    const { hub, machine } = await makeFixture();
    const now = new Date().toISOString();
    await hub.state.save({
      id: 't-race-1',
      title: 'Race 1',
      machine: 'hub',
      project: '/tmp/proj',
      cli: 'claude',
      sessions: [{
        name: 'lead-1',
        role: 'lead',
        live: true,
        ready: true,
        turn_ended: true,
        queue: [
          { id: 'ctx-1', text: '[wc:context restart] state', source: 'context', restart_context: true, at: now },
          { id: 'u-1', text: 'after context', source: 'user', at: now },
        ],
      }],
      cards: [],
      pinned: {},
      queues: {},
      delivered_ids: [],
    });
    let submits = 0;
    machine.submitHandler = (_route, body) => {
      submits++;
      if (body.restart_context) return { ok: true, turn_start_seq: 5, turn_end_seq: 6 };
      return { ok: true };
    };
    const t = await hub.thread('t-race-1');
    await sessions.deliver(hub, t, t.sessions[0]);
    assert.equal(submits, 1);
    let saved = await hub.thread('t-race-1');
    assert.equal(saved.sessions[0].awaiting_turn_end_seq, 6);
    assert.equal(saved.sessions[0].queue.length, 1);

    // Chat reports restart_send_now_blocked: true while awaiting_turn_end_seq is set
    const chatMid = await api(hub, 'GET', '/threads/t-race-1/chat');
    assert.equal(chatMid.body.thread.restart_send_now_blocked, true);

    // Stale event with seq 5 (<= turn_start_seq) must NOT release hold or drain u-1
    await hub.event({ thread_id: 't-race-1', session: 'lead-1', type: 'turn-ended', turn_end_seq: 5, delivery_id: 'd-stale-5' });
    saved = await hub.thread('t-race-1');
    assert.equal(saved.sessions[0].awaiting_turn_end_seq, 6);
    assert.equal(saved.sessions[0].queue.length, 1);
    assert.equal(submits, 1);

    // Matching event seq 6 releases hold and drains u-1
    await hub.event({ thread_id: 't-race-1', session: 'lead-1', type: 'turn-ended', turn_end_seq: 6, delivery_id: 'd-match-6' });
    saved = await waitForHubEffect(async () => {
      const current = await hub.thread('t-race-1');
      return !current.sessions[0].queue.length && current;
    }, 'input after the matching restart completion');
    assert.equal(saved.sessions[0].awaiting_turn_end_seq, undefined);
    assert.equal(saved.sessions[0].queue.length, 0);
    assert.equal(submits, 2);

    // Repeated event seq 6 cannot end a newer turn (lead-1 is now mid-turn from u-1)!
    await hub.event({ thread_id: 't-race-1', session: 'lead-1', type: 'turn-ended', turn_end_seq: 6, delivery_id: 'd-repeat-6' });
    saved = await hub.thread('t-race-1');
    assert.equal(saved.sessions[0].turn_ended, false);
  }

  // 3b: Lost ack -> turn-ended (seq 1) arrives before duplicate receipt;
  //     duplicate receipt reconciles without reopening turn or setting awaiting_turn_end_seq
  {
    const { hub, machine } = await makeFixture();
    const now = new Date().toISOString();
    await hub.state.save({
      id: 't-race-2',
      title: 'Race 2',
      machine: 'hub',
      project: '/tmp/proj',
      cli: 'claude',
      sessions: [{
        name: 'lead-1',
        role: 'lead',
        live: true,
        ready: true,
        turn_ended: true,
        queue: [
          { id: 'ctx-2', text: '[wc:context restart] state', source: 'context', restart_context: true, at: now },
          { id: 'u-2', text: 'after context', source: 'user', at: now },
        ],
      }],
      cards: [],
      pinned: {},
      queues: {},
      delivered_ids: [],
    });
    let attempt = 0;
    const seenSubmitIds = [];
    machine.submitHandler = (_route, body) => {
      seenSubmitIds.push(body.submit_id);
      attempt++;
      if (attempt === 1) throw new Error('lost ack');
      if (body.restart_context) return { ok: true, duplicate: true, turn_start_seq: 0, turn_end_seq: 1 };
      return { ok: true };
    };
    const t2 = await hub.thread('t-race-2');
    assert.equal(await sessions.deliver(hub, t2, t2.sessions[0]), false);
    // The acknowledgment hands off a retry of ctx-2 under the original submit ID.
    await hub.event({ thread_id: 't-race-2', session: 'lead-1', type: 'turn-ended', turn_end_seq: 1, delivery_id: 'd-early-1' });
    let saved = await waitForHubEffect(async () => {
      const current = await hub.thread('t-race-2');
      return current.sessions[0].queue[0]?.id === 'u-2' && current;
    }, 'restart input replay settlement');
    assert.equal(seenSubmitIds[0], seenSubmitIds[1]);
    assert.equal(saved.sessions[0].awaiting_turn_end_seq, undefined);
    assert.equal(saved.sessions[0].turn_ended, true);
    assert.equal(saved.sessions[0].queue.length, 1);

    // Next deliver drains u-2 immediately because turn_ended stayed true
    await sessions.deliver(hub, saved, saved.sessions[0]);
    saved = await hub.thread('t-race-2');
    assert.equal(saved.sessions[0].queue.length, 0);
    assert.equal(saved.sessions[0].turn_ended, false); // u-2 started a new turn!

    // A duplicate receipt for ctx-2 later cannot reopen an already-ended/newer turn
    saved.sessions[0].turn_ended = true;
    saved.sessions[0].queue.push({ id: 'ctx-2', text: '[wc:context restart] state', source: 'context', restart_context: true, submit_id: seenSubmitIds[0], at: now });
    await hub.state.save(saved);
    await sessions.deliver(hub, await hub.thread('t-race-2'), (await hub.thread('t-race-2')).sessions[0]);
    const afterDup = await hub.thread('t-race-2');
    assert.equal(afterDup.sessions[0].turn_ended, true);
  }

  // 3c: Discarded hook seq (no turn_end_seq in receipt, only turn_start_seq: 4) is NOT an end boundary
  {
    const { hub, machine } = await makeFixture();
    const now = new Date().toISOString();
    await hub.state.save({
      id: 't-race-3',
      title: 'Race 3',
      machine: 'hub',
      project: '/tmp/proj',
      cli: 'claude',
      sessions: [{
        name: 'lead-1',
        role: 'lead',
        live: true,
        ready: true,
        turn_ended: true,
        queue: [{ id: 'ctx-3', text: '[wc:context restart] state', source: 'context', restart_context: true, at: now }],
      }],
      cards: [],
      pinned: {},
      queues: {},
      delivered_ids: [],
    });
    machine.submitHandler = () => ({ ok: true, turn_start_seq: 4 });
    const t = await hub.thread('t-race-3');
    await sessions.deliver(hub, t, t.sessions[0]);
    const saved = await hub.thread('t-race-3');
    assert.equal(saved.sessions[0].turn_ended, false);
    assert.equal(saved.sessions[0].awaiting_turn_end_seq, undefined);
    assert.equal(saved.sessions[0].min_turn_end_seq, 4);
  }
});

test('(4) Take back works for known-unsent only and (5) Send now guard rejects without reordering', async () => {
  const { hub, machine } = await makeFixture();
  await seedPendingThread(hub, 't-tb', {
    sessions: [{
      name: 'wc-t-tb-lead',
      role: 'lead',
      live: false,
      restart_hold: true,
      queue: [
        { id: 'u-sent', text: 'maybe sent', source: 'user', at: '2026-12-06T00:00:01.000Z', submit_id: 'sub-1' },
        { id: 'u-unsent', text: 'definitely unsent', source: 'user', at: '2026-12-06T00:00:02.000Z' },
      ],
    }],
  });

  // Take back uncertain entry -> 409
  const tbSent = await api(hub, 'POST', '/threads/t-tb/take-back', { id: 'u-sent', at: '2026-12-06T00:00:01.000Z' });
  assert.equal(tbSent.status, 409);

  // Take back known-unsent entry -> 200
  const tbUnsent = await api(hub, 'POST', '/threads/t-tb/take-back', { id: 'u-unsent', at: '2026-12-06T00:00:02.000Z' });
  assert.equal(tbUnsent.status, 200);
  assert.equal(tbUnsent.body.taken_back, true);
  assert.equal(tbUnsent.body.text, 'definitely unsent');

  // Send now during restart_hold / restart_context pending -> 409 without reordering queue
  await hub.withThread('t-tb', async () => {
    const t = await hub.thread('t-tb');
    t._live_restart.state = 'succeeded';
    t.sessions.push({
      name: 'wc-t-tb-lead-2',
      role: 'lead',
      live: true,
      ready: true,
      turn_ended: false,
      queue: [
        { id: 'ctx', text: '[wc:context restart] s', source: 'context', restart_context: true, at: '2026-12-06T00:00:03.000Z' },
        { id: 'u-a', text: 'first user', source: 'user', at: '2026-12-06T00:00:04.000Z' },
        { id: 'u-b', text: 'second user', source: 'user', at: '2026-12-06T00:00:05.000Z' },
      ],
    });
    t.queues['wc-t-tb-lead-2'] = t.sessions[1].queue;
    await hub.save(t);
  });

  const chatBlocked = await api(hub, 'GET', '/threads/t-tb/chat');
  assert.equal(chatBlocked.body.thread.restart_pending, false);
  assert.equal(chatBlocked.body.thread.restart_send_now_blocked, true);

  const snBlocked = await api(hub, 'POST', '/threads/t-tb/send-now', { at: '2026-12-06T00:00:05.000Z' });
  assert.equal(snBlocked.status, 409);
  const afterSn = await hub.thread('t-tb');
  assert.deepEqual(afterSn.sessions[1].queue.map((e) => e.id), ['ctx', 'u-a', 'u-b']);
});

test('(6) lead-bound card actions refused during pending gap stay unanswered and can be pressed again', async () => {
  const { hub, machine } = await makeFixture();
  await seedPendingThread(hub, 't-cards', {
    cards: [
      { id: 'q1', kind: 'question', prompt: 'Pick?', options: [{ id: 'a', label: 'A' }], answered: false },
      { id: 'm1', kind: 'merged', pr_url: 'https://example/1', answered: false },
    ],
  });

  const refused = await api(hub, 'POST', '/threads/t-cards/cards/q1/press', { action: 'picked', value: 'A' });
  assert.equal(refused.status, 409);
  assert.match(refused.body.error, /restart is in progress/i);
  assert.equal((await hub.thread('t-cards')).cards.find((c) => c.id === 'q1').answered, false);

  // Non-lead-bound merged keep still works
  const kept = await api(hub, 'POST', '/threads/t-cards/cards/m1/press', { action: 'keep' });
  assert.equal(kept.status, 202);
  assert.equal((await hub.thread('t-cards')).cards.find((c) => c.id === 'm1').answered, true);

  // Once a live lead exists, q1 can be pressed again
  await hub.withThread('t-cards', async () => {
    const t = await hub.thread('t-cards');
    t._live_restart.state = 'succeeded';
    t.sessions.push({ name: 'wc-t-cards-lead-2', role: 'lead', live: true, ready: true, turn_ended: false, queue: [] });
    await hub.save(t);
  });
  const ok = await api(hub, 'POST', '/threads/t-cards/cards/q1/press', { action: 'picked', value: 'A' });
  assert.equal(ok.status, 202);
  assert.equal((await hub.thread('t-cards')).cards.find((c) => c.id === 'q1').answered, true);
});

test('(9) ordinary stopped recovery compatibility and no leaked private evidence', async () => {
  const { hub, machine } = await makeFixture();
  const now = new Date().toISOString();
  await hub.state.save({
    id: 't-stop-compat',
    title: 'Stopped compat',
    machine: 'hub',
    project: '/tmp/proj',
    cli: 'claude',
    provider: 'claude',
    worktree: '/tmp/wt/t-stop-compat',
    sessions: [{
      name: 'wc-t-stop-compat-lead',
      role: 'lead',
      live: false,
      status: 'stopped',
      created_at: now,
      queue: [{ id: 'u1', text: 'uncertain', source: 'user', at: now, submit_id: 's-1' }],
    }],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
    delivered_ids: [],
  });

  const restarted = await api(hub, 'POST', '/threads/t-stop-compat/restart', {});
  assert.equal(restarted.status, 201);
  assert.equal(restarted.body.name, 'wc-t-stop-compat-lead-2');

  const chat = await api(hub, 'GET', '/threads/t-stop-compat/chat');
  assert.equal(chat.status, 200);
  assert.equal(chat.body.thread.restart_pending, false);
  assert.equal(chat.body.thread.restart_can_queue, false);
  assert.equal(chat.body.thread.restart_send_now_blocked, true);

  const text = JSON.stringify(chat.body);
  for (const forbidden of ['_live_restart', '_live_restart_history', '_ended_restart_identities', 'awaiting_turn_end_seq', 'applied_turn_end_seq', 'applied_turn_end_seqs', 'applied_restart_submit_id', 'restart_hold']) {
    assert.equal(text.includes(forbidden), false, `forbidden key ${forbidden} leaked`);
  }
  // The original queue retains its public submit ID while original delivery is uncertain.
  const originalQueue = chat.body.thread.queues['wc-t-stop-compat-lead'];
  assert.equal(originalQueue.find((e) => e.id === 'u1').submit_id, 's-1');
  const newQueue = chat.body.thread.queues[restarted.body.name];
  assert.equal(newQueue.some((e) => e.id === 'u1'), false);
  assert.equal(machine.calls.some(call => call.method === 'POST' && call.route.endsWith('/submit')), false);
});

test('(2b) migrateEndedLeadQueues and ordinary stopped retry merge heads by timestamp while preserving per-queue order and prepend', async () => {
  // Live adoption with two interleaved ended queues, an intentional prepend, and a replacement queue
  {
    const { hub, machine } = await makeFixture();
    await hub.state.save({
      id: 't-merge-live',
      title: 'Merge live',
      machine: 'hub',
      project: '/tmp/proj',
      cli: 'claude',
      sessions: [
        {
          name: 'lead-old-1',
          role: 'lead',
          live: false,
          status: 'stopped',
          queue: [
            { id: 'old-ctx-1', text: '[wc:context restart] stale', source: 'context', restart_context: true, at: '2026-01-01T00:00:00.000Z' },
            // Intentional prepend (t=5) before an earlier entry (t=1) in the same source queue
            { id: 'e1-prepend', text: 'e1 prepend', source: 'user', at: '2026-01-01T00:00:05.000Z' },
            { id: 'e1-old', text: 'e1 old', source: 'user', at: '2026-01-01T00:00:01.000Z' },
            { id: 'e1-late', text: 'e1 late', source: 'user', at: '2026-01-01T00:00:07.000Z' },
          ],
        },
        {
          name: 'lead-old-2',
          role: 'lead',
          live: false,
          status: 'stopped',
          queue: [
            { id: 'e2-a', text: 'e2 a', source: 'user', at: '2026-01-01T00:00:02.000Z' },
            { id: 'e2-b', text: 'e2 b', source: 'user', at: '2026-01-01T00:00:06.000Z' },
          ],
        },
        {
          name: 'lead-rep',
          role: 'lead',
          live: true,
          ready: true,
          turn_ended: true,
          queue: [
            { id: 'rep-ctx', text: '[wc:context restart] old rep', source: 'context', restart_context: true, at: '2026-01-01T00:00:03.000Z' },
            { id: 'rep-a', text: 'rep a', source: 'user', at: '2026-01-01T00:00:04.000Z' },
            { id: 'rep-b', text: 'rep b', source: 'user', at: '2026-01-01T00:00:08.000Z' },
          ],
        },
      ],
      cards: [],
      pinned: {},
      queues: {},
      delivered_ids: [],
    });

    const thread = await hub.thread('t-merge-live');
    const rep = thread.sessions.find((s) => s.name === 'lead-rep');
    threads.migrateEndedLeadQueues(hub, thread, rep, 'user');
    assert.equal(rep.queue[0].restart_context, true);
    assert.equal(rep.queue.filter((e) => e.restart_context === true || e.source === 'context').length, 1);
    assert.deepEqual(
      rep.queue.slice(1).map((e) => e.id),
      ['e2-a', 'rep-a', 'e1-prepend', 'e1-old', 'e2-b', 'e1-late', 'rep-b'],
    );
  }

  // Ordinary stopped retry with two interleaved ended queues and an intentional prepend
  {
    const { hub, machine } = await makeFixture();
    await hub.state.save({
      id: 't-merge-stop',
      title: 'Merge stopped',
      machine: 'hub',
      project: '/tmp/proj',
      cli: 'claude',
      provider: 'claude',
      worktree: '/tmp/wt/t-merge-stop',
      sessions: [
        {
          name: 'wc-t-merge-stop-lead',
          role: 'lead',
          live: false,
          status: 'stopped',
          queue: [
            { id: 'old-ctx', text: '[wc:context restart] stale', source: 'context', restart_context: true, at: '2026-01-01T00:00:00.000Z' },
            { id: 'e1-prepend', text: 'e1 prepend', source: 'user', at: '2026-01-01T00:00:05.000Z' },
            { id: 'e1-old', text: 'e1 old', source: 'user', at: '2026-01-01T00:00:01.000Z' },
          ],
        },
        {
          name: 'wc-t-merge-stop-lead-2',
          role: 'lead',
          live: false,
          status: 'stopped',
          queue: [
            { id: 'e2-a', text: 'e2 a', source: 'user', at: '2026-01-01T00:00:02.000Z' },
            { id: 'e2-b', text: 'e2 b', source: 'user', at: '2026-01-01T00:00:06.000Z' },
          ],
        },
      ],
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
      delivered_ids: [],
    });

    const newLead = await threads.restartLead(hub, 't-merge-stop', 'user');
    const saved = await hub.thread('t-merge-stop');
    const q = saved.queues[newLead.name];
    assert.equal(q[0].restart_context, true);
    assert.equal(q.filter((e) => e.restart_context === true || e.source === 'context').length, 1);
    assert.deepEqual(
      q.slice(1).map((e) => e.id),
      ['e2-a', 'e1-prepend', 'e1-old', 'e2-b'],
    );
  }
});

test('(2c) stopped restart in already-launched imported thread merges interleaved queues, preserves checkout, and uses one fresh restart_context first', async () => {
  // Already-launched imported thread: interleaved ended session queues + exact old name absent from sessions, preserves worktree checkout
  {
    const { hub, machine } = await makeFixture();
    machine.status.claude = { installed: true, logged_in: true };
    machine.status.accounts = [{ id: 'default-claude', cli: 'claude', logged_in: true }];
    machine.handoffHandler = (body) => {
      if (body.action === 'inspect') return { worktree_exists: true };
      if (body.action === 'running') return { names: [] };
      return {};
    };
    await hub.state.save({
      id: 't-imp-launched',
      title: 'Imported launched',
      machine: 'hub',
      project: '/tmp/proj',
      cli: 'claude',
      provider: 'claude',
      worktree: '/tmp/wt/t-imp-launched',
      branch: 'wc/t-imp-launched',
      checkout_sha: 'a'.repeat(40),
      imported: { at: '2026-01-01T00:00:00.000Z', stage: 'approved', exported_at: '2025-12-31T00:00:00.000Z', pr_url: null, history: ['imported'] },
      sessions: [
        {
          name: 'wc-t-imp-launched-lead',
          role: 'lead',
          live: false,
          status: 'ended',
          first_message: false,
          created_at: '2026-01-01T00:01:00.000Z',
          queue: [
            { id: 'old-ctx-2', text: '[wc:context restart] old', source: 'context', restart_context: true, at: '2026-01-01T00:01:00.000Z' },
            { id: 'l2-prep', text: 'l2 prepend', source: 'user', at: '2026-01-01T00:05:00.000Z' },
            { id: 'l2-old', text: 'l2 old', source: 'user', at: '2026-01-01T00:02:00.000Z' },
          ],
        },
        {
          name: 'wc-t-imp-launched-lead-2',
          role: 'lead',
          live: false,
          status: 'ended',
          first_message: false,
          created_at: '2026-01-01T00:02:00.000Z',
          queue: [
            { id: 'l3-a', text: 'l3 a', source: 'user', at: '2026-01-01T00:03:00.000Z' },
            { id: 'l3-b', text: 'l3 b', source: 'user', at: '2026-01-01T00:06:00.000Z' },
          ],
        },
      ],
      cards: [],
      pinned: {},
      queues: {
        // Exact old lead name absent from thread.sessions
        'wc-t-imp-launched-lead-4': [
          { id: 'orphan-ctx', text: '[wc:context import] stale', source: 'context', at: '2026-01-01T00:00:10.000Z' },
          { id: 'l1-u', text: 'from missing old lead', source: 'user', at: '2026-01-01T00:04:00.000Z', submit_id: 'uncertain-orphan' },
        ],
        // Non-lead queue must stay untouched
        'wc-t-imp-launched-worker-1': [
          { id: 'w-1', text: 'worker item', source: 'app', at: '2026-01-01T00:00:50.000Z' },
        ],
      },
      sent: [],
      delivered_ids: [],
    });

    const lead = await threads.restartLead(hub, 't-imp-launched', 'user');
    assert.equal(lead.name, 'wc-t-imp-launched-lead-3');
    const saved = await hub.thread('t-imp-launched');
    const newSession = saved.sessions.find((s) => s.name === lead.name);
    const q = saved.queues[lead.name];

    // Ready Claude session immediately submits the one fresh restart_context first, leaving merged items queued
    const submitCalls = machine.calls.filter((c) => c.route.endsWith('/submit') && c.method === 'POST');
    assert.equal(submitCalls.length, 1);
    assert.equal(submitCalls[0].body.restart_context, true);
    assert.match(submitCalls[0].body.text, /^\[wc:context restart\]/);
    assert.match(submitCalls[0].body.text, /"may_have_reached_outgoing_lead":true/);
    assert.match(submitCalls[0].body.text, /"id":"l1-u"/);
    assert.equal(q.some((e) => e.restart_context === true || e.source === 'context'), false);
    assert.deepEqual(
      q.map((e) => e.id),
      ['l3-a', 'l1-u', 'l2-prep', 'l2-old', 'l3-b'],
    );
    assert.deepEqual(newSession.queue, q);
    assert.equal(saved.queues['wc-t-imp-launched-lead-4'], undefined);
    assert.deepEqual(saved.queues['wc-t-imp-launched-worker-1'].map((e) => e.id), ['w-1']);

    const startCall = machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').at(-1);
    assert.equal(startCall.body.worktree, '/tmp/wt/t-imp-launched');
    assert.equal(startCall.body.branch, 'wc/t-imp-launched');
    assert.equal(startCall.body.from_remote_branch, undefined);
  }

  // First import (not yet launched after import) keeps [wc:context import] without restart_context: true and respects checkout_sha
  {
    const { hub, machine } = await makeFixture();
    machine.status.claude = { installed: true, logged_in: true };
    machine.status.accounts = [{ id: 'default-claude', cli: 'claude', logged_in: true }];
    machine.handoffHandler = (body) => {
      if (body.action === 'inspect') return { worktree_exists: false };
      if (body.action === 'running') return { names: [] };
      return {};
    };
    await hub.state.save({
      id: 't-imp-first',
      title: 'Imported first',
      machine: 'hub',
      project: '/tmp/proj',
      cli: 'claude',
      provider: 'claude',
      worktree: '/tmp/wt/missing',
      branch: 'wc/t-imp-first',
      checkout_sha: 'b'.repeat(40),
      imported: { at: '2026-01-02T00:00:00.000Z', stage: 'approved', exported_at: '2026-01-01T00:00:00.000Z', pr_url: null, history: ['h'] },
      sessions: [],
      cards: [],
      pinned: {},
      queues: {
        'wc-t-imp-first-lead': [{ id: 'f-1', text: 'held before import start', source: 'user', at: '2026-01-02T00:00:05.000Z' }],
      },
      sent: [],
      delivered_ids: [],
    });

    const lead = await threads.restartLead(hub, 't-imp-first', 'user');
    const saved = await hub.thread('t-imp-first');
    const ctxSubmit = machine.calls.find((c) => c.route.endsWith('/submit') && c.body.text.startsWith('[wc:context import]'));
    assert.ok(ctxSubmit);
    assert.equal(ctxSubmit.body.restart_context, undefined);
    const startCall = machine.calls.filter((c) => c.route === '/v1/sessions' && c.method === 'POST').at(-1);
    assert.deepEqual(startCall.body.from_remote_branch, { sha: 'b'.repeat(40) });
    assert.equal(saved.queues[lead.name].length, 1);
    assert.equal(saved.queues[lead.name][0].id, 'f-1');
  }
});

test('(3d) restart_context end floor persists across recent-buffer rollover in both receipt/event orders, while ordinary connector events stay undeduped', async () => {
  // Receipt-first order: replay of first context end after >50 turns and active new turn is rejected
  {
    const { hub, machine } = await makeFixture();
    const now = new Date().toISOString();
    await hub.state.save({
      id: 't-rollover-1',
      title: 'Rollover 1',
      machine: 'hub',
      project: '/tmp/proj',
      cli: 'claude',
      sessions: [{
        name: 'lead-1',
        role: 'lead',
        live: true,
        ready: true,
        turn_ended: true,
        queue: [{ id: 'ctx-1', text: '[wc:context restart] state', source: 'context', restart_context: true, at: now }],
      }],
      cards: [],
      pinned: {},
      queues: {},
      delivered_ids: [],
    });
    machine.submitHandler = (_route, body) => (body.restart_context ? { ok: true, turn_start_seq: 5, turn_end_seq: 6 } : { ok: true });

    let t = await hub.thread('t-rollover-1');
    await sessions.deliver(hub, t, t.sessions[0]);
    await hub.event({ thread_id: 't-rollover-1', session: 'lead-1', type: 'turn-ended', turn_end_seq: 6, delivery_id: 'd-ctx-6' });

    // 55 later turns roll past any 50-entry sequence buffer
    for (let seq = 7; seq <= 61; seq++) {
      await hub.event({ thread_id: 't-rollover-1', session: 'lead-1', type: 'turn-ended', turn_end_seq: seq, delivery_id: `d-${seq}` });
    }
    // Start a new active turn
    await sessions.enqueue(hub, await hub.thread('t-rollover-1'), 'lead-1', 'active work', 'user', false, { save: true, deliver: true });
    let active = await hub.thread('t-rollover-1');
    assert.equal(active.sessions[0].turn_ended, false);
    assert.equal(active.sessions[0].min_turn_end_seq, 6);
    assert.equal(active.sessions[0].applied_turn_end_seqs, undefined);

    // Replay of first context's earlier end (seq 6) must be rejected as stale
    await hub.event({ thread_id: 't-rollover-1', session: 'lead-1', type: 'turn-ended', turn_end_seq: 6, delivery_id: 'd-replay-6' });
    active = await hub.thread('t-rollover-1');
    assert.equal(active.sessions[0].turn_ended, false);
  }

  // Event-first (lost ack) order: replay of first context end after >50 turns and active new turn is rejected
  {
    const { hub, machine } = await makeFixture();
    const now = new Date().toISOString();
    await hub.state.save({
      id: 't-rollover-2',
      title: 'Rollover 2',
      machine: 'hub',
      project: '/tmp/proj',
      cli: 'claude',
      sessions: [{
        name: 'lead-1',
        role: 'lead',
        live: true,
        ready: true,
        turn_ended: true,
        queue: [{ id: 'ctx-2', text: '[wc:context restart] state', source: 'context', restart_context: true, at: now }],
      }],
      cards: [],
      pinned: {},
      queues: {},
      delivered_ids: [],
    });
    let attempt = 0;
    machine.submitHandler = (_route, body) => {
      attempt++;
      if (attempt === 1) throw new Error('lost ack');
      if (body.restart_context) return { ok: true, duplicate: true, turn_start_seq: 1, turn_end_seq: 2 };
      return { ok: true };
    };

    const t = await hub.thread('t-rollover-2');
    assert.equal(await sessions.deliver(hub, t, t.sessions[0]), false);
    await hub.event({ thread_id: 't-rollover-2', session: 'lead-1', type: 'turn-ended', turn_end_seq: 2, delivery_id: 'd-ctx-2' });

    for (let seq = 3; seq <= 57; seq++) {
      await hub.event({ thread_id: 't-rollover-2', session: 'lead-1', type: 'turn-ended', turn_end_seq: seq, delivery_id: `d-${seq}` });
    }
    await sessions.enqueue(hub, await hub.thread('t-rollover-2'), 'lead-1', 'active work 2', 'user', false, { save: true, deliver: true });
    let active = await hub.thread('t-rollover-2');
    assert.equal(active.sessions[0].turn_ended, false);
    assert.equal(active.sessions[0].min_turn_end_seq, 2);
    assert.equal(active.sessions[0].applied_turn_end_seqs, undefined);

    await hub.event({ thread_id: 't-rollover-2', session: 'lead-1', type: 'turn-ended', turn_end_seq: 2, delivery_id: 'd-replay-2' });
    active = await hub.thread('t-rollover-2');
    assert.equal(active.sessions[0].turn_ended, false);
  }

  // Ordinary session without restart_context preserves ordinary connector event behavior (no applied_turn_end_seqs tracking/dedupe) and mid-turn floor
  {
    const { hub, machine } = await makeFixture();
    const now = new Date().toISOString();
    await hub.state.save({
      id: 't-ordinary',
      title: 'Ordinary',
      machine: 'hub',
      project: '/tmp/proj',
      cli: 'claude',
      sessions: [{
        name: 'worker-1',
        role: 'worker',
        live: true,
        ready: true,
        turn_ended: false,
        queue: [],
      }, {
        name: 'lead-1',
        role: 'lead',
        live: true,
        ready: true,
        turn_ended: false,
        queue: [{ id: 'steer', text: 'steer', source: 'user', at: now }],
      }],
      cards: [],
      pinned: {},
      queues: {},
      delivered_ids: [],
    });

    await hub.event({ thread_id: 't-ordinary', session: 'worker-1', type: 'turn-ended', turn_end_seq: 3 });
    let stored = await hub.thread('t-ordinary');
    assert.equal(stored.sessions[0].turn_ended, true);
    assert.equal(stored.sessions[0].applied_turn_end_seqs, undefined);

    stored.sessions[0].turn_ended = false;
    await hub.state.save(stored);
    await hub.event({ thread_id: 't-ordinary', session: 'worker-1', type: 'turn-ended', turn_end_seq: 3 });
    stored = await hub.thread('t-ordinary');
    assert.equal(stored.sessions[0].turn_ended, true);

    // Ordinary mid-turn floor still rejects <= turn_end_seq
    machine.submitHandler = () => ({ ok: true, turn_end_seq: 7 });
    await sessions.deliver(hub, stored, stored.sessions[1], { midTurn: true });
    await hub.event({ thread_id: 't-ordinary', session: 'lead-1', type: 'turn-ended', turn_end_seq: 7 });
    stored = await hub.thread('t-ordinary');
    assert.equal(stored.sessions[1].turn_ended, false);
    assert.equal(stored.sessions[1].min_turn_end_seq, 7);
  }
});

test('(3e) legacy restart context establishes a durable floor and leaves busy Send now queued for ordinary delivery', async () => {
  const { hub, machine } = await makeFixture();
  machine.status.claude = { installed: true, logged_in: true };
  machine.status.accounts = [
    { id: 'default-claude', cli: 'claude', logged_in: true },
    { id: 'alt-claude', cli: 'claude', logged_in: true },
  ];
  await settings.update(hub, (s) => {
    s.accounts.push({ id: 'alt-claude', provider: 'claude', name: 'Alt Claude', plan: 'unknown', weight: 1, paused: false });
  });

  const now = new Date().toISOString();
  await hub.state.save({
    id: 't-start-only',
    title: 'Start Only',
    machine: 'hub',
    project: '/tmp/proj',
    cli: 'claude',
    sessions: [{
      name: 'lead-1',
      role: 'lead',
      provider: 'claude',
      account: 'default-claude',
      live: true,
      ready: true,
      turn_ended: true,
      queue: [
        { id: 'ctx-1', text: '[wc:context restart] state', source: 'context', restart_context: true, at: now },
        { id: 'mid-1', text: 'mid-turn steer', source: 'user', at: now },
      ],
    }],
    cards: [],
    pinned: {},
    queues: {},
    delivered_ids: [],
  });

  machine.submitHandler = (_route, body) => (body.restart_context ? { ok: true, turn_start_seq: 4 } : { ok: true });

  // 1. First receipt carries only turn_start_seq while first context turn is active
  let t = await hub.thread('t-start-only');
  assert.equal(await sessions.deliver(hub, t, t.sessions[0]), true);
  let saved = await hub.thread('t-start-only');
  assert.equal(saved.sessions[0].turn_ended, false);
  assert.equal(saved.sessions[0].awaiting_turn_end_seq, undefined);
  assert.equal(saved.sessions[0].min_turn_end_seq, 4);
  assert.equal(saved.sessions[0].awaiting_restart_context_start_seq, 4);

  // Context tracking is private. An older machine cannot safely steer the busy lead.
  const chatMid = await api(hub, 'GET', '/threads/t-start-only/chat');
  assert.equal(chatMid.body.thread.restart_send_now_blocked, false);
  assert.equal(Object.hasOwn(chatMid.body.thread.sessions[0], 'awaiting_restart_context_start_seq'), false);
  assert.equal(await sessions.deliver(hub, saved, saved.sessions[0], { midTurn: true }), false);
  saved = await hub.thread('t-start-only');
  assert.deepEqual(saved.sessions[0].queue.map(item => item.id), ['mid-1']);
  assert.equal(machine.calls.some(call => call.body?.mid_turn === true), false);

  // 2. First legitimate forwarded terminal event strictly after start baseline updates durable floor & clears tracking
  await hub.event({
    thread_id: 't-start-only',
    session: 'lead-1',
    type: 'turn-ended',
    turn_end_seq: 5,
    delivery_id: 'd-ctx-end-5',
  });
  saved = await waitForHubEffect(async () => {
    const current = await hub.thread('t-start-only');
    return !current.sessions[0].queue.length && current;
  }, 'ordinary delivery after restart context');
  assert.equal(saved.sessions[0].turn_ended, false);
  assert.equal(saved.sessions[0].min_turn_end_seq, 5);
  assert.equal(saved.sessions[0].awaiting_restart_context_start_seq, undefined);
  assert.equal(saved.sessions[0].queue.length, 0);
  const steer = machine.calls.filter(call => typeof call.body?.text === 'string'
    && splitFollowTrailer(call.body.text).text === 'mid-turn steer');
  assert.equal(steer.length, 1);
  assert.ok(splitFollowTrailer(steer[0].body.text).trailer);
  await hub.event({ thread_id: 't-start-only', session: 'lead-1', type: 'turn-ended', turn_end_seq: 6 });
  saved = await hub.thread('t-start-only');

  // 3. Newer turn begins (with an unanswered failure card to verify work/card state stays intact on stale replay)
  saved.cards.push({ id: 'card-fail-1', kind: 'needs', title: "The lead's turn failed", answered: false });
  await hub.state.save(saved);
  await sessions.enqueue(hub, await hub.thread('t-start-only'), 'lead-1', 'newer turn work', 'user', false, { save: true, deliver: true });
  saved = await hub.thread('t-start-only');
  assert.equal(saved.sessions[0].turn_ended, false);

  // 4. Replay of earlier end with a new delivery ID must not change turn or work/card state
  await hub.event({
    thread_id: 't-start-only',
    session: 'lead-1',
    type: 'turn-ended',
    turn_end_seq: 5,
    delivery_id: 'd-replay-end-5',
  });
  saved = await hub.thread('t-start-only');
  assert.equal(saved.sessions[0].turn_ended, false);
  assert.equal(saved.cards.find((c) => c.id === 'card-fail-1').answered, false);

  // 5. Stale limit-bearing replay with a new delivery ID must not change turn, limit, or switch state
  const futureLimit = new Date(Date.now() + 3600_000).toISOString();
  await hub.event({
    thread_id: 't-start-only',
    session: 'lead-1',
    type: 'limit-hit',
    limited_until: futureLimit,
    turn_end_seq: 5,
    delivery_id: 'd-replay-limit-5',
  });
  await new Promise((r) => setTimeout(r, 40));
  saved = await hub.thread('t-start-only');
  assert.equal(saved.sessions[0].turn_ended, false);
  assert.equal(saved.sessions[0].limited_until, undefined);
  assert.equal(saved.sessions[0].switching, undefined);
  assert.equal(machine.calls.some((c) => c.route.endsWith('/switch')), false);
});

test('(3f) ordinary mid-turn stale events after restart preserve updates while restart-context replay suppresses all side effects', async () => {
  const { hub, machine } = await makeFixture();
  const now = new Date().toISOString();
  await hub.state.save({
    id: 't-mixed-stale',
    title: 'Mixed Stale',
    machine: 'hub',
    project: '/tmp/proj',
    cli: 'claude',
    sessions: [{
      name: 'lead-1',
      role: 'lead',
      provider: 'claude',
      account: 'default-claude',
      live: true,
      ready: true,
      turn_ended: true,
      queue: [
        { id: 'ctx-1', text: '[wc:context restart] state', source: 'context', restart_context: true, at: now },
      ],
    }],
    cards: [],
    pinned: {},
    queues: {},
    delivered_ids: [],
  });

  machine.submitHandler = (_route, body) => {
    if (body.restart_context) return { ok: true, turn_start_seq: 4 };
    machine.leadInputStatus.turn_id = 'ordinary-provider-turn';
    return {
      disposition: 'accepted', turn_id: 'ordinary-provider-turn', turn_state: 'active',
      ...(body.intent === 'send_now' ? { turn_end_seq: 8 } : {}),
    };
  };

  let t = await hub.thread('t-mixed-stale');
  assert.equal(await sessions.deliver(hub, t, t.sessions[0]), true);
  await hub.event({
    thread_id: 't-mixed-stale',
    session: 'lead-1',
    type: 'turn-ended',
    turn_end_seq: 5,
    delivery_id: 'd-ctx-5',
  });

  // The same machine upgrades after the original legacy context turn. Fresh delivery can enroll.
  machine.leadInputStatus = { protocol: 1, enrolled: false, pane_generation: 1, session_instance: 'lead-instance', account: 'default-claude' };
  await sessions.enqueue(hub, await hub.thread('t-mixed-stale'), 'lead-1', 'ordinary turn', 'user', false, { save: true, deliver: true });
  assert.equal(machine.calls.filter(call => call.route === '/v1/lead-input/lead-1/enroll').length, 1);
  await sessions.enqueue(hub, await hub.thread('t-mixed-stale'), 'lead-1', 'send now', 'user', false, { save: true, deliver: false });
  t = await hub.thread('t-mixed-stale');
  assert.equal(await sessions.deliver(hub, t, t.sessions[0], { midTurn: true }), true);
  assert.equal(machine.calls.filter(call => call.route === '/v1/lead-input/lead-1/submit' && call.body.intent === 'send_now').length, 1);

  // Private restart-context floor is not exposed publicly
  const chat = await api(hub, 'GET', '/threads/t-mixed-stale/chat');
  assert.equal(Object.hasOwn(chat.body.thread.sessions[0], 'restart_context_min_turn_end_seq'), false);

  // Ordinary stale event (seq 8: > restart_context floor 5, <= min_turn_end_seq 8) preserves metadata while keeping active turn
  await hub.event({
    thread_id: 't-mixed-stale',
    session: 'lead-1',
    type: 'turn-ended',
    turn_end_seq: 8,
    context_tokens: 321,
    delivery_id: 'd-ordinary-stale-8',
  });
  let saved = await hub.thread('t-mixed-stale');
  assert.equal(saved.sessions[0].turn_ended, false);
  assert.equal(saved.sessions[0].context_tokens, 321);

  // Replayed restart-context event (seq 5: <= restart_context floor 5) suppresses all side effects
  await hub.event({
    thread_id: 't-mixed-stale',
    session: 'lead-1',
    type: 'turn-ended',
    turn_end_seq: 5,
    context_tokens: 999,
    delivery_id: 'd-restart-replay-5',
  });
  saved = await hub.thread('t-mixed-stale');
  assert.equal(saved.sessions[0].turn_ended, false);
  assert.equal(saved.sessions[0].context_tokens, 321);
});

test('(3g) live restart adoption retires ended old leads cards and legacy ended notices while preserving replacement turn-failed card', async () => {
  const { hub, machine } = await makeFixture();
  const baseCall = hub.client.call.bind(hub.client);
  hub.client.call = async (machineName, routePath, method, body) => {
    if (routePath === '/v1/sessions/wc-t-r7-adopt-lead-2/restart' && method === 'POST' && body?.action === 'inspect') {
      return {
        state: 'running',
        session: {
          name: 'wc-t-r7-adopt-lead-2',
          role: 'lead',
          thread_id: 't-r7-adopt',
          restart_attempt: 'att-r7',
          cli: 'claude',
          account: 'default-claude',
          model: null,
          status: 'ready',
          worktree: '/tmp/wt/t-r7-adopt',
        },
      };
    }
    return baseCall(machineName, routePath, method, body);
  };
  const now = new Date().toISOString();
  const currentSettings = settings.normalize({});
  await hub.state.save({
    id: 't-r7-adopt',
    title: 'Adopt replacement failure',
    machine: 'hub',
    project: '/tmp/proj',
    cli: 'claude',
    provider: 'claude',
    worktree: '/tmp/wt/t-r7-adopt',
    branch: 'wc/t-r7-adopt',
    sessions: [
      {
        name: 'wc-t-r7-adopt-lead',
        role: 'lead',
        provider: 'claude',
        account: 'default-claude',
        status: 'stopped',
        live: false,
        created_at: now,
        queue: [],
      },
      {
        name: 'wc-t-r7-adopt-lead-2',
        role: 'lead',
        provider: 'claude',
        account: 'default-claude',
        cli: 'claude',
        model: null,
        status: 'pending',
        live: false,
        restart_hold: true,
        restart_attempt: 'att-r7',
        created_at: now,
        queue: [],
      },
    ],
    cards: [
      {
        id: 'card-old-fail',
        kind: 'needs',
        title: "The lead's turn failed",
        reason: 'lead_turn_failure',
        session: 'wc-t-r7-adopt-lead',
        answered: false,
        system: true,
        at: now,
        created_at: now,
      },
      {
        id: 'card-legacy-ended',
        kind: 'needs',
        title: 'Sessions ended',
        reason: 'sessions_ended',
        session: null,
        answered: false,
        system: true,
        at: now,
        created_at: now,
      },
    ],
    pinned: {},
    queues: {},
    sent: [],
    delivered_ids: [],
    _live_restart: {
      attempt_id: 'att-r7',
      expected_lead: 'wc-t-r7-adopt-lead',
      replacement_name: 'wc-t-r7-adopt-lead-2',
      replacement_token: 'tok-r7-2',
      state: 'pending',
      phase: 'reconciling_launch',
      stop_dispatched: true,
      launch_dispatched: true,
      created_at: now,
      placement: { provider: 'claude', account: 'default-claude', model: null, cli: 'claude' },
      launch_permissions: {
        permission_mode: currentSettings.permission_mode,
        codex_mode: currentSettings.codex_mode,
      },
    },
  });

  // Replacement emits a turn-failed callback during held startup before adoption
  await hub.event({
    thread_id: 't-r7-adopt',
    session: 'wc-t-r7-adopt-lead-2',
    type: 'turn-failed',
    error: 'startup failure',
    delivery_id: 'd-r7-rep-fail',
  });

  let before = await hub.thread('t-r7-adopt');
  const repFailBefore = before.cards.find((c) => c.session === 'wc-t-r7-adopt-lead-2' && c.title === "The lead's turn failed");
  assert.ok(repFailBefore);
  assert.equal(repFailBefore.answered, false);

  // Adopt without any later success callback
  await liveRestart.reconcileThread(hub, 't-r7-adopt');

  const after = await hub.thread('t-r7-adopt');
  assert.equal(after._live_restart.state, 'succeeded');
  assert.equal(after.cards.find((c) => c.id === 'card-old-fail').answered, true);
  assert.equal(after.cards.find((c) => c.id === 'card-legacy-ended').answered, true);

  const repFailAfter = after.cards.find((c) => c.id === repFailBefore.id);
  assert.equal(repFailAfter.answered, false);

  const ctxSubmit = machine.calls.find((c) => c.route === '/v1/sessions/wc-t-r7-adopt-lead-2/submit' && c.body?.restart_context === true);
  assert.ok(ctxSubmit);
  const ctxState = JSON.parse(ctxSubmit.body.text.split('Thread state:\n')[1]);
  assert.equal(ctxState.cards.find((c) => c.id === 'card-old-fail').answered, true);
  assert.equal(ctxState.cards.find((c) => c.id === 'card-legacy-ended').answered, true);
  assert.equal(ctxState.cards.find((c) => c.id === repFailBefore.id).answered, false);

  const chat = await api(hub, 'GET', '/threads/t-r7-adopt/chat');
  assert.equal(chat.status, 200);
  assert.equal(chat.body.cards.find((c) => c.id === 'card-old-fail').answered, true);
  assert.equal(chat.body.cards.find((c) => c.id === 'card-legacy-ended').answered, true);
  assert.equal(chat.body.cards.find((c) => c.id === repFailBefore.id).answered, false);
});

test('(3h) late turn-ended from stopped original preserves replacement failure card until replacement turn-ended', async () => {
  const { hub } = await makeFixture();
  const now = new Date().toISOString();
  await hub.state.save({
    id: 't-r12-late-end',
    title: 'Late original turn-ended',
    machine: 'hub',
    project: '/tmp/proj',
    cli: 'claude',
    provider: 'claude',
    worktree: '/tmp/wt/t-r12-late-end',
    branch: 'wc/t-r12-late-end',
    _ended_restart_identities: ['wc-t-r12-late-end-lead'],
    sessions: [
      {
        name: 'wc-t-r12-late-end-lead',
        role: 'lead',
        provider: 'claude',
        account: 'default-claude',
        status: 'stopped',
        live: false,
        created_at: now,
        queue: [],
      },
      {
        name: 'wc-t-r12-late-end-lead-2',
        role: 'lead',
        provider: 'claude',
        account: 'default-claude',
        cli: 'claude',
        model: null,
        status: 'ready',
        live: true,
        ready: true,
        turn_ended: false,
        restart_attempt: 'att-r12',
        created_at: now,
        queue: [],
      },
    ],
    cards: [
      {
        id: 'card-legacy-fail',
        kind: 'needs',
        title: "The lead's turn failed",
        reason: 'lead_turn_failure',
        session: null,
        answered: false,
        system: true,
        at: now,
        created_at: now,
      },
    ],
    pinned: {},
    queues: {},
    sent: [],
    delivered_ids: [],
  });

  await hub.event({
    thread_id: 't-r12-late-end',
    session: 'wc-t-r12-late-end-lead-2',
    type: 'turn-failed',
    error: 'replacement failure',
    delivery_id: 'd-r12-rep-fail',
  });

  let saved = await hub.thread('t-r12-late-end');
  const repFailCard = saved.cards.find((c) => c.session === 'wc-t-r12-late-end-lead-2' && c.title === "The lead's turn failed");
  assert.ok(repFailCard);
  assert.equal(repFailCard.answered, false);

  // Late turn-ended from the stopped original with a new delivery ID must not clear the replacement's or legacy card
  await hub.event({
    thread_id: 't-r12-late-end',
    session: 'wc-t-r12-late-end-lead',
    type: 'turn-ended',
    delivery_id: 'd-r12-old-late-end',
  });

  saved = await hub.thread('t-r12-late-end');
  assert.equal(saved.cards.find((c) => c.id === repFailCard.id).answered, false);
  assert.equal(saved.cards.find((c) => c.id === 'card-legacy-fail').answered, false);

  // Genuine turn-ended from the active replacement clears its own failure card
  await hub.event({
    thread_id: 't-r12-late-end',
    session: 'wc-t-r12-late-end-lead-2',
    type: 'turn-ended',
    delivery_id: 'd-r12-rep-end',
  });

  saved = await hub.thread('t-r12-late-end');
  assert.equal(saved.cards.find((c) => c.id === repFailCard.id).answered, true);
  assert.equal(saved.cards.find((c) => c.id === 'card-legacy-fail').answered, true);
});

test('(3i) historical live lead cannot clear legacy sessionless failure card when a newer live lead exists', async () => {
  const { hub } = await makeFixture();
  const now = new Date().toISOString();
  await hub.state.save({
    id: 't-r12-hist-live',
    title: 'Historical live lead fallback',
    machine: 'hub',
    project: '/tmp/proj',
    cli: 'claude',
    provider: 'claude',
    worktree: '/tmp/wt/t-r12-hist-live',
    branch: 'wc/t-r12-hist-live',
    sessions: [
      {
        name: 'wc-t-r12-hist-live-lead',
        role: 'lead',
        provider: 'claude',
        account: 'default-claude',
        status: 'ready',
        live: true,
        ready: true,
        turn_ended: false,
        created_at: now,
        queue: [],
      },
      {
        name: 'wc-t-r12-hist-live-lead-2',
        role: 'lead',
        provider: 'claude',
        account: 'default-claude',
        status: 'ready',
        live: true,
        ready: true,
        turn_ended: false,
        created_at: now,
        queue: [],
      },
    ],
    cards: [
      {
        id: 'card-legacy-hist',
        kind: 'needs',
        title: "The lead's turn failed",
        reason: 'lead_turn_failure',
        session: null,
        answered: false,
        system: true,
        at: now,
        created_at: now,
      },
    ],
    pinned: {},
    queues: {},
    sent: [],
    delivered_ids: [],
  });

  await hub.event({
    thread_id: 't-r12-hist-live',
    session: 'wc-t-r12-hist-live-lead',
    type: 'turn-ended',
    delivery_id: 'd-r12-hist-old-end',
  });
  let saved = await hub.thread('t-r12-hist-live');
  assert.equal(saved.cards.find((c) => c.id === 'card-legacy-hist').answered, false);

  await hub.event({
    thread_id: 't-r12-hist-live',
    session: 'wc-t-r12-hist-live-lead-2',
    type: 'turn-ended',
    delivery_id: 'd-r12-hist-new-end',
  });
  saved = await hub.thread('t-r12-hist-live');
  assert.equal(saved.cards.find((c) => c.id === 'card-legacy-hist').answered, true);
});
