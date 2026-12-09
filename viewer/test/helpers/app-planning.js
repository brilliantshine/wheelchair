'use strict';

// A real hub server whose machine double also speaks the planning contract of machine/API.md.
// A small proxy in front of app-machine.js answers /v1/planning-input, can hold a planning
// start before any pane exists, and answers the exact-attempt DELETE: 202 while the start is in
// progress or `retirePending` is set, 200 `retired` otherwise; a retired attempt never starts.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { makeTemp } = require('../../../test-support/run-dir.js');
const { closeHttpServer, trackHttpConnections } = require('../../../test-support/http-teardown.js');
const { execFileSync } = require('node:child_process');
const { planState } = require('../../../machine/lib/plan-revision.js');
const { Hub } = require('../../app/hub.js');
const { api, card, close, event, machinePost, setup, thread: makeThread } = require('./app.js');
const { freePort, startServer } = require('./server.js');

const INPUT = 'c'.repeat(40);

async function proxy(machine) {
  const control = {
    supported: true, hold: false, refuse: null, members: {}, held: [], calls: [], snapshot: null,
    holdStatus: false, statusHeld: [], retirePending: false, retireReply: null,
    drafts: new Map(), retired: new Set(),
  };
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
    const url = new URL(request.url, 'http://machine');
    if (request.url === '/v1/planning-input') {
      if (!control.supported) return reply(404, { error: 'not found' });
      return reply(200, control.snapshot ? control.snapshot(body) : { input_commit: body.input_commit, input_members: control.members });
    }
    if (request.url === '/v1/status' && control.holdStatus) await new Promise((resolve) => control.statusHeld.push(resolve));
    const target = url.pathname.match(/^\/v1\/sessions\/([^/]+)$/)?.[1];
    if (request.method === 'DELETE' && target && (url.searchParams.has('attempt_id') || control.drafts.has(target))) {
      const draft = control.drafts.get(target);
      const thread = url.searchParams.get('thread_id') ?? draft?.thread_id;
      const attempt = url.searchParams.get('attempt_id') ?? draft?.attempt_id;
      if (!thread || !attempt) return reply(400, { error: 'attempt_id required' });
      if (draft && (draft.thread_id !== thread || draft.attempt_id !== attempt)) return reply(409, { error: 'session identity mismatch' });
      if (control.retireReply) return reply(control.retireReply.status, control.retireReply.body);
      control.retired.add(`${target}\0${attempt}`);
      const starting = control.held.filter((item) => item.name === target);
      for (const item of starting) item.cancelled = true;
      if (starting.length) return reply(202, { pending: true, state: 'starting' });
      if (control.retirePending) return reply(202, { pending: true, state: 'cleanup' });
      await fetch(`http://127.0.0.1:${machine.port}${url.pathname}`, { method: 'DELETE', headers: { 'x-wheelchair-machine-secret': request.headers['x-wheelchair-machine-secret'] } }).catch(() => {});
      return reply(200, { ok: true, state: 'retired' });
    }
    if (request.method === 'POST' && request.url === '/v1/sessions' && body?.purpose === 'planning') {
      if (control.retired.has(`${body.name}\0${body.attempt_id}`)) return reply(409, { error: 'this attempt was retired' });
      if (control.refuse) return reply(409, { error: control.refuse });
      control.drafts.set(body.name, { thread_id: body.thread_id, attempt_id: body.attempt_id });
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
  control.releaseStatus = () => {
    control.holdStatus = false;
    for (const resolve of control.statusHeld.splice(0)) resolve();
  };
  control.retirements = () => control.calls.filter((call) => call.method === 'DELETE' && call.path.startsWith('/v1/sessions/'));
  control.stop = async () => { control.release(); control.releaseStatus(); await closeHttpServer(server); };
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
    // `far` is the same double under a second entry, which the hub treats as a remote machine.
    const entry = { address: '127.0.0.1', port: machine.port, secret: context.machine.secret };
    await fs.writeFile(path.join(context.state, 'machines.json'), JSON.stringify({ hub: { ...entry, name: 'hub' }, far: { ...entry, name: 'far' } }));
    const made = await makeThread(context, { cli: 'claude' });
    world.id = made.id;
    world.lead = made.sessions[0].name;
    const hub = new Hub({ stateDir: context.state });
    const worktree = await makeTemp('wheelchair-planning-');
    world.plan = path.join(worktree, 'docs', 'plans', 'draft', 'PLAN.md');
    await fs.mkdir(path.dirname(world.plan), { recursive: true });
    // The plan is committed: the hub reads status and revision from the checkout's HEAD.
    const git = (...args) => execFileSync('git', ['-C', worktree, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' });
    git('init', '-q');
    world.git = git;
    world.commit = async (message = 'plan') => { git('add', '-A'); git('commit', '-q', '--allow-empty', '-m', message); return git('rev-parse', 'HEAD').trim(); };
    // Writes PLAN.md with this status and commits it; returns the new plan revision.
    world.status = async (status, extra = '') => {
      await fs.writeFile(world.plan, `---\nslug: draft\nstatus: ${status}\n---\n${extra}`);
      await world.commit(`plan ${status}`);
      return world.revision();
    };
    // Appends to PLAN.md and commits (a substantive correction or acceptance bookkeeping).
    world.edit = async (text) => { await fs.appendFile(world.plan, text); await world.commit('edit plan'); return world.revision(); };
    // A commit that leaves PLAN.md alone.
    world.unrelated = async () => { await fs.writeFile(path.join(worktree, 'other.txt'), `${Date.now()}${Math.random()}`); await world.commit('other work'); };
    world.revision = () => git('log', '-1', '--format=%H', 'HEAD', '--', 'docs/plans/draft/PLAN.md').trim();
    await world.status('planning');
    const saved = await hub.thread(world.id);
    Object.assign(saved, { worktree, slug: 'draft' });
    await hub.state.save(saved);

    // The thread now lives on another machine (the same double) and no plan has been seen yet.
    world.remote = async () => {
      const record = await hub.thread(world.id);
      record.machine = 'far';
      delete record.slug;
      await hub.state.save(record);
    };
    world.multiRepo = async () => {
      const record = await hub.thread(world.id);
      record.multi_repo = { id: 'pair', name: 'pair', primary: 'one', repos: ['one', 'two'].map((alias) => ({ alias, path: `/tmp/${alias}`, worktree, default_branch: 'main' })) };
      record.primary_worktree = worktree;
      await hub.state.save(record);
    };
    // A remote machine that reads the committed plan from the same checkout; `fail` simulates an
    // unreachable machine for the next reads.
    world.remoteReads = () => {
      const machine = context.machine;
      const answer = async (input, since, card) => planState(async (...args) => git(...args), 'HEAD', 'draft', { since, card });
      const gate = { fail: false };
      machine.handoffReplies.status = async (input) => {
        if (gate.fail) return { status: 503, body: { error: 'machine unreachable' } };
        const state = await answer(input, input.plan_since, input.plan_card);
        return { plan_status: state.status, plan_head: state.head, plan_revision: state.revision, ...(state.accepted === undefined ? {} : { plan_accepted: state.accepted }) };
      };
      machine.planReplies.list = async (input) => {
        if (gate.fail) return { status: 503, body: { error: 'machine unreachable' } };
        const state = await answer(input, input.since, input.card);
        return { files: ['PLAN.md'], status: state.status, plan_head: state.head, plan_revision: state.revision, ...(state.accepted === undefined ? {} : { plan_accepted: state.accepted }) };
      };
      return gate;
    };
    world.read = () => hub.thread(world.id);
    // The status the hub last saw, which must never stand in for reading the plan.
    world.cacheStatus = async (status) => {
      const record = await hub.thread(world.id);
      record.last_status = status;
      await hub.state.save(record);
    };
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
    // The user's Start building press on an approval card.
    world.press = async (card) => {
      const pressed = await api(context, `/threads/${world.id}/cards/${card}/press`, { method: 'POST', body: { action: 'start-building' } });
      assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
      assert.equal(pressed.body.queued, true, JSON.stringify(pressed.body));
    };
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
