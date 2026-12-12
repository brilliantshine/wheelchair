'use strict';

require('./helpers/isolate-models.js');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { test } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { MachineService } = require('../../machine/service.js');
const { makeTemp } = require('../../test-support/run-dir.js');
const asides = require('../app/asides.js');
const { Hub } = require('../app/hub.js');
const settings = require('../app/settings.js');

const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const timeout = 5000;

test('Antigravity aside reconciles a lost retirement reply after machine restart', async (t) => {
  const hubDir = await makeTemp('aside-retire-hub-');
  const machineDir = await makeTemp('aside-retire-machine-');
  const secret = path.join(machineDir, 'secret');
  await fs.writeFile(secret, 'fixture-secret');

  const hub = new Hub({ stateDir: hubDir });
  await hub.state.init();
  hub.prepareCall = async (...args) => () => hub.call(...args);
  await settings.update(hub, (value) => { value.aside_access = 'full'; });

  const dispatches = [];
  const createMachine = async () => {
    const machine = new MachineService({ win: noWsl, stateDir: machineDir });
    machine.config.secret_file = secret;
    await machine.asideTurns.load();
    machine.asideTurns.problem = async () => null;
    machine.asideTurns.run = async (turn) => {
      dispatches.push(turn.input);
      await machine.asideTurns.finish(turn, { state: 'ok', conversation_id: 'replacement-conversation', reply: 'fixture answer' });
    };
    return machine;
  };
  const startServer = async (machine) => {
    const server = http.createServer((req, res) => machine.handle(req, res));
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return server;
  };
  const stopServer = (server) => {
    if (!server.listening) return Promise.resolve();
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  };
  let server = await startServer(await createMachine());
  t.after(() => stopServer(server));

  hub.machines = async () => ({
    hub: { name: 'hub', address: '127.0.0.1', port: server.address().port, secret: 'fixture-secret' },
  });
  const generation = randomUUID();
  const model = 'gemini-4-hydrogen';
  const status = {
    version: hub.codeVersion,
    split_quotas: 1,
    sign_in_generation: generation,
    agy: { installed: true, logged_in: true },
    accounts: [{ id: 'default-gemini', cli: 'agy', logged_in: true }],
    sessions: [],
  };
  await settings.modelCommand(hub, ['set', 'gemini', 'standard', model]);

  const oldId = randomUUID();
  const asideId = randomUUID();
  const threadId = 'aside-retirement-fixture';
  const userText = 'Preserve this exact pending input.';
  const retirePath = `/v1/aside-turns/${oldId}/retire-if-unadmitted`;
  const oldBody = {
    turn_id: oldId, provider: 'gemini', mode: 'fork', from: 'parent', new_id: oldId,
    cwd: machineDir, model, prompt: userText, access: 'full', account_dir: null,
  };
  await hub.save({
    id: threadId, project: machineDir, worktree: machineDir, machine: 'hub', sessions: [],
    cards: [], pinned: {}, queues: {}, sent: [],
    asides: [{
      id: asideId, anchor: { quote: 'chosen words' }, action: 'ask', provider: 'gemini',
      account: 'default-gemini', account_dir: null, machine: 'hub', fork_parent: 'parent',
      cli_id: null, slot: 'standard', status: 'open', pending: [], history: [], failed: null,
      turn: { id: oldId, state: 'dispatching', model, message: { kind: 'start', text: userText } },
    }],
  });

  const request = async (route, method, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, {
      method,
      signal: AbortSignal.timeout(timeout),
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'fixture-secret' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const value = await response.json();
    if (!response.ok) throw Object.assign(new Error(value.error || 'fixture request failed'), { status: response.status });
    return value;
  };

  let recoveredReply = false;
  let retireCalls = 0;
  hub.call = async (_, route, method, body) => {
    if (route === '/v1/status') return status;
    if (route === '/v1/model-catalog') return { state: 'known', models: [{ value: model, label: 'Gemini Hydrogen', efforts: [], pool: 'gemini' }] };
    if (route === '/v1/sessions') return [];
    const result = await request(route, method, body);
    if (route.split('?')[0] === retirePath) {
      assert.equal(result.state, 'retired');
      if (++retireCalls === 1) throw new Error('fixture dropped the retirement reply');
      recoveredReply = true;
    }
    return result;
  };

  await asides.pump(hub, threadId);
  let thread = await hub.thread(threadId);
  assert.equal(retireCalls, 1, 'first reconciliation retired the stored dispatch');
  assert.equal(thread.asides[0].turn.id, oldId, 'lost reply keeps the original dispatch');
  assert.deepEqual(dispatches, []);

  await stopServer(server);
  server = await startServer(await createMachine());
  await asides.pump(hub, threadId);
  assert.equal(recoveredReply, true, 'new machine service recovered the retirement record');
  thread = await hub.thread(threadId);
  assert.equal(thread.asides[0].turn, null);
  assert.equal(thread.asides[0].needs_pool_choice, true, 'an unadmitted request model cannot bind the conversation');
  assert.deepEqual(thread.asides[0].pending.map((message) => message.text), [userText]);
  assert.deepEqual(dispatches, []);

  await asides.change(hub, thread, thread.asides[0], 'retry', { quota_pool: 'gemini' });
  const deadline = Date.now() + timeout;
  while (!(await hub.thread(threadId)).asides[0].history.some((row) => row.text === userText) && Date.now() < deadline) {
    await asides.pump(hub, threadId);
    await delay(20);
  }
  thread = await hub.thread(threadId);
  const replies = thread.asides[0].history.filter((row) => row.text === userText);
  assert.equal(replies.length, 1);
  assert.equal(replies[0].reply, 'fixture answer');
  assert.equal(dispatches.length, 1);
  assert.notEqual(dispatches[0].turn_id, oldId);
  assert.equal(dispatches[0].quota_pool, 'gemini');
  assert.match(dispatches[0].prompt, /Preserve this exact pending input\./);

  await assert.rejects(() => request('/v1/aside-turns', 'POST', oldBody), { status: 409 });
  assert.equal(dispatches.length, 1, 'delayed old POST could not start a turn');
});

test('admitted legacy aside recovers machine-bound model via GET receipt and continues in proved pool', async (t) => {
  const hubDir = await makeTemp('aside-legacy-hub-');
  const machineDir = await makeTemp('aside-legacy-machine-');
  const secret = path.join(machineDir, 'secret');
  await fs.writeFile(secret, 'fixture-secret');

  const hub = new Hub({ stateDir: hubDir });
  await hub.state.init();
  hub.prepareCall = async (...args) => () => hub.call(...args);
  await settings.update(hub, (value) => { value.aside_access = 'full'; });

  const dispatches = [];
  const machine = new MachineService({ win: noWsl, stateDir: machineDir });
  machine.config.secret_file = secret;
  await machine.asideTurns.load();
  machine.asideTurns.problem = async () => null;
  machine.modelCatalog = async () => ({ state: 'unknown', models: [] });
  machine.asideTurns.run = async (turn) => {
    dispatches.push(turn.input);
    const isFollowUp = turn.input.mode === 'resume';
    await machine.asideTurns.finish(turn, {
      state: 'ok',
      conversation_id: isFollowUp ? turn.input.from : 'legacy-conv',
      reply: isFollowUp ? 'follow-up answer' : 'legacy answer',
    });
  };
  const server = http.createServer((req, res) => machine.handle(req, res));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    if (!server.listening) return Promise.resolve();
    server.closeAllConnections();
    return new Promise((resolve) => server.close(resolve));
  });

  hub.machines = async () => ({
    hub: { name: 'hub', address: '127.0.0.1', port: server.address().port, secret: 'fixture-secret' },
  });
  const generation = randomUUID();
  const model = 'gemini-4-hydrogen';
  const status = {
    version: hub.codeVersion,
    split_quotas: 1,
    sign_in_generation: generation,
    agy: { installed: true, logged_in: true },
    accounts: [{ id: 'default-gemini', cli: 'agy', logged_in: true }],
    sessions: [],
  };
  await settings.modelCommand(hub, ['set', 'gemini', 'standard', model]);

  const oldId = randomUUID();
  const asideId = randomUUID();
  const threadId = 'aside-legacy-result-first';
  const userText = 'Legacy admitted question.';
  const oldBody = {
    turn_id: oldId, provider: 'gemini', mode: 'fork', from: 'parent', new_id: oldId,
    cwd: machineDir, model, prompt: userText, access: 'full', account_dir: null,
  };
  await hub.save({
    id: threadId, project: machineDir, worktree: machineDir, machine: 'hub', sessions: [],
    cards: [], pinned: {}, queues: {}, sent: [],
    asides: [{
      id: asideId, anchor: { quote: 'chosen words' }, action: 'ask', provider: 'gemini',
      account: 'default-gemini', account_dir: null, machine: 'hub', fork_parent: 'parent',
      cli_id: null, slot: 'standard', status: 'open', pending: [], history: [], failed: null,
      turn: { id: oldId, state: 'dispatching', message: { kind: 'start', text: userText } },
    }],
  });

  const request = async (route, method, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, {
      method,
      signal: AbortSignal.timeout(timeout),
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'fixture-secret' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const value = await response.json();
    if (!response.ok) throw Object.assign(new Error(value.error || 'fixture request failed'), { status: response.status });
    return value;
  };

  await request('/v1/aside-turns', 'POST', oldBody);
  await delay(50);

  const hubRoutes = [];
  let catalogState = { state: 'unknown', models: [] };
  hub.call = async (_, route, method, body) => {
    hubRoutes.push({ route: route.split('?')[0], method });
    if (route === '/v1/status') return status;
    if (route === '/v1/model-catalog') return catalogState;
    if (route === '/v1/sessions') return [];
    return request(route, method, body);
  };

  await asides.pump(hub, threadId);
  let thread = await hub.thread(threadId);
  let aside = thread.asides[0];
  assert.equal(aside.turn, null);
  assert.equal(aside.cli_id, 'legacy-conv');
  assert.equal(aside.quota_pool, 'gemini');
  assert.equal(aside.needs_pool_choice, undefined);
  assert.equal(aside.history.length, 1);
  assert.equal(aside.history[0].reply, 'legacy answer');
  assert.equal(aside.history[0].model, model);
  assert.equal(hubRoutes.filter((r) => r.route === '/v1/aside-turns' && r.method === 'POST').length, 0, 'no new POST during legacy recovery');
  assert.equal(hubRoutes.filter((r) => r.route === `/v1/aside-turns/${oldId}` && r.method === 'GET').length, 1);
  assert.equal(hubRoutes.filter((r) => r.route === `/v1/aside-turns/${oldId}/ack` && r.method === 'POST').length, 1);
  assert.equal(hubRoutes.filter((r) => r.route === `/v1/aside-turns/${oldId}` && r.method === 'DELETE').length, 0, 'admitted turn is never stopped');

  // Re-pumping does not duplicate application.
  await asides.pump(hub, threadId);
  thread = await hub.thread(threadId);
  assert.equal(thread.asides[0].history.length, 1);

  // Follow-up turn proceeds in the proved gemini pool without requiring a pool choice.
  catalogState = { state: 'known', models: [{ value: model, label: 'Gemini Hydrogen', efforts: [], pool: 'gemini' }] };
  await asides.change(hub, thread, thread.asides[0], 'messages', { text: 'Follow-up in proved pool.' });
  const deadline = Date.now() + timeout;
  while ((await hub.thread(threadId)).asides[0].history.length < 2 && Date.now() < deadline) {
    await asides.pump(hub, threadId);
    await delay(20);
  }
  aside = (await hub.thread(threadId)).asides[0];
  assert.equal(aside.history.length, 2);
  assert.equal(aside.history[1].reply, 'follow-up answer');
  assert.equal(aside.history[1].model, model);
  assert.equal(dispatches.length, 2);
  assert.equal(dispatches[1].mode, 'resume');
  assert.equal(dispatches[1].from, 'legacy-conv');
  assert.equal(dispatches[1].quota_pool, 'gemini');
  assert.equal(dispatches[1].model, model);
});
