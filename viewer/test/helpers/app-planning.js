'use strict';

// A real hub server whose machine double also speaks the planning contract. A small proxy in
// front of app-machine.js answers /v1/planning-input and can hold a planning start before any
// pane exists, so a test can act while the machine is still provisioning.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { makeTemp } = require('../../../test-support/run-dir.js');
const { closeHttpServer, trackHttpConnections } = require('../../../test-support/http-teardown.js');
const { Hub } = require('../../app/hub.js');
const { api, card, close, event, machinePost, setup, thread: makeThread } = require('./app.js');
const { freePort, startServer } = require('./server.js');

const INPUT = 'c'.repeat(40);

async function proxy(machine) {
  const control = { supported: true, hold: false, refuse: null, members: {}, held: [], calls: [] };
  const server = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const body = raw.length && /json/.test(request.headers['content-type'] || '') ? JSON.parse(raw) : null;
    const reply = (status, value) => {
      if (response.destroyed) return;
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(value));
    };
    control.calls.push({ method: request.method, path: request.url, body });
    if (request.url === '/v1/planning-input') {
      return control.supported ? reply(200, { input_commit: body.input_commit, input_members: control.members }) : reply(404, { error: 'not found' });
    }
    if (request.url === '/v1/handoff' && body?.action === 'kill') {
      for (const item of control.held) if (body.names.includes(item.name)) item.cancelled = true;
      return reply(200, { names: control.held.filter((item) => body.names.includes(item.name)).map((item) => item.name) });
    }
    if (request.method === 'POST' && request.url === '/v1/sessions' && body?.purpose === 'planning') {
      if (control.refuse) return reply(409, { error: control.refuse });
      if (control.hold) {
        const item = { name: body.name, cancelled: false };
        const gate = new Promise((resolve) => { item.release = resolve; });
        control.held.push(item);
        await gate;
        if (item.cancelled) return reply(400, { error: 'session start was cancelled' });
      }
    }
    const upstream = http.request({ host: '127.0.0.1', port: machine.port, path: request.url, method: request.method, headers: request.headers }, (answer) => {
      response.writeHead(answer.statusCode, answer.headers);
      answer.pipe(response);
    });
    upstream.on('error', () => response.destroy());
    upstream.end(raw);
  });
  trackHttpConnections(server);
  const port = await freePort();
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  control.port = port;
  control.release = () => {
    control.hold = false;
    for (const item of control.held.splice(0)) item.release();
  };
  control.stop = async () => { control.release(); await closeHttpServer(server); };
  return control;
}

async function until(check, label = 'condition', timeout = 10_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() >= end) assert.fail(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

async function withPlanning(body) {
  const env = { WHEELCHAIR_QUEUE_RETRY_MS: '100' };
  const context = await setup({ env });
  const machine = await proxy(context.machine);
  const world = { context, machine, until };
  try {
    await fs.writeFile(path.join(context.state, 'machines.json'), JSON.stringify({
      hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: context.machine.secret },
    }));
    const made = await makeThread(context, { cli: 'claude' });
    world.id = made.id;
    world.lead = made.sessions[0].name;
    const hub = new Hub({ stateDir: context.state });
    const worktree = await makeTemp('wheelchair-planning-');
    world.plan = path.join(worktree, 'docs', 'plans', 'draft', 'PLAN.md');
    await fs.mkdir(path.dirname(world.plan), { recursive: true });
    world.status = (status) => fs.writeFile(world.plan, `---\nslug: draft\nstatus: ${status}\n---\n`);
    await world.status('planning');
    const saved = await hub.thread(world.id);
    Object.assign(saved, { worktree, slug: 'draft' });
    await hub.state.save(saved);

    world.multiRepo = async () => {
      const record = await hub.thread(world.id);
      record.multi_repo = { id: 'pair', name: 'pair', primary: 'one', repos: ['one', 'two'].map((alias) => ({ alias, path: `/tmp/${alias}`, worktree, default_branch: 'main' })) };
      record.primary_worktree = worktree;
      await hub.state.save(record);
    };
    world.read = () => hub.thread(world.id);
    // The ten-second dead-session sweep, run now. Call it only while the server is idle.
    world.sweep = () => hub.pollDead();
    world.record = async (name) => (await world.read()).sessions.find((item) => item.name === name);
    world.request = (value, caller = world.lead) => machinePost(context, '/machine/session', { calling_session: caller, ...value });
    world.start = (attempt, extra = {}, caller = world.lead) => world.request({
      action: 'start', role: 'sub-lead', purpose: 'planning', input_commit: INPUT, attempt_id: attempt,
      brief: 'Draft the recovery section.', title: 'Draft recovery', ...extra,
    }, caller);
    // Started, and the machine's answer applied.
    world.drafter = async (attempt = 'plan-1') => {
      const started = await world.start(attempt);
      assert.equal(started.status, 200, JSON.stringify(started.body));
      const name = started.body.session.name;
      await until(async () => (await world.record(name)).planning.launch === 'launched', 'launch');
      return name;
    };
    world.post = (name, value) => card(context, world.id, name, value);
    world.result = (name, extra = {}) => world.post(name, { kind: 'result', task: 'planning', outcome: 'done', summary: 'A draft is ready.', report: 'Draft text.', ...extra });
    world.say = (text) => api(context, `/threads/${world.id}/messages`, { method: 'POST', body: { text } });
    world.end = (name) => event(context, world.id, name, 'turn-ended');
    world.submits = (name) => context.machine.sessions.get(name)?.submits || [];
    world.public = async () => {
      const answers = await Promise.all([`/threads/${world.id}/chat`, `/threads/${world.id}/chat?compact=1`, '/threads', '/agents'].map((route) => api(context, route)));
      for (const answer of answers) assert.equal(answer.status, 200, JSON.stringify(answer.body));
      return JSON.stringify(answers.map((answer) => answer.body));
    };
    world.restartHub = async () => {
      await context.server.stop();
      context.server = await startServer({ stateDir: context.state, env: { ...env, WHEELCHAIR_MODELS: context.models, WHEELCHAIR_MODELS_CACHE: context.modelsCache } });
      await api(context, '/threads'); // The hub starts with the first app request.
    };
    await body(world);
  } finally {
    await machine.stop();
    await close(context);
  }
}

module.exports = { INPUT, until, withPlanning };
