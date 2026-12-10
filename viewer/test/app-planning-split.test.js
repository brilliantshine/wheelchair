'use strict';

// Planning dispatch identity for split-quota (Antigravity) starts, Spec 3. A real hub and the
// real planning.js run against an authenticated machine double that keeps the machine's
// admission rules: one start per name, a held start joins retire-if-unadmitted, and a retired
// dispatch ID never starts. Placement and the start body are faked at the sessions.js call
// boundary (T5 owns them), so each test sets the exact tuple a fresh placement would return.
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const test = require('node:test');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');

const { makeTemp } = require('../../test-support/run-dir.js');
const { closeHttpServer, trackHttpConnections } = require('../../test-support/http-teardown.js');
const { freePort } = require('./helpers/server.js');
const { MachineService } = require('../../machine/service.js');
const { Hub } = require('../app/hub.js');
const planning = require('../app/planning.js');
const sessions = require('../app/sessions.js');

const INPUT = 'a'.repeat(40);
const SECRET = 'split-planning-secret';
const VERSION = 'current-commit';
// The hub gives up on an unanswered start after this long; the double may still admit it.
const START_TIMEOUT_MS = 1500;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, label, timeout = 10_000) {
  const end = Date.now() + timeout;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() >= end) assert.fail(`timed out waiting for ${label}`);
    await sleep(20);
  }
}

// mode for the next POST: 'admit' (default), 'lose' (no admission, no reply), 'admit-lose'
// (admitted, reply lost), 'hold' (held until release(), then admitted; reply long gone), or
// { refuse: reason } (409 before any process).
async function machineDouble(t) {
  const m = {
    version: VERSION, calls: [], sessions: new Map(), pending: new Map(), retired: new Set(),
    next: [], retireReplies: [], refuse: null,
  };
  const admit = (body) => {
    const created = {
      name: body.name, role: body.role, cli: body.cli, thread_id: body.thread_id, attempt_id: body.attempt_id,
      model: body.model, effort: body.effort || null, quota_pool: body.quota_pool || null,
      sign_in_generation: body.sign_in_generation || null, status: 'ready', live: true, worktree: '/tmp/split-planning-worktree',
    };
    m.sessions.set(body.name, created);
    return created;
  };
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks);
    const body = raw.length && /json/.test(req.headers['content-type'] || '') ? JSON.parse(raw) : null;
    const reply = (status, value) => {
      if (res.destroyed) return;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    if (req.headers['x-wheelchair-machine-secret'] !== SECRET) return reply(401, { error: 'unauthorized' });
    const url = new URL(req.url, 'http://machine');
    m.calls.push({ method: req.method, path: url.pathname, query: url.search, body });
    if (req.method === 'GET' && url.pathname === '/v1/status') {
      if (m.statusDown) return reply(503, { error: 'machine service is restarting' });
      return reply(200, { version: m.version, split_quotas: 1, sign_in_generation: 'gen-1' });
    }
    // The machine's read-only listing: admitted sessions only, never one still being held.
    if (req.method === 'GET' && url.pathname === '/v1/sessions') return reply(200, [...m.sessions.values()].map((s) => ({ ...s, managed: true, running: true })));
    if (req.method === 'POST' && url.pathname === '/v1/planning-input') return reply(200, { input_commit: body.input_commit, input_members: {} });
    if (req.method === 'POST' && url.pathname === '/v1/plan-files') return reply(200, { files: ['PLAN.md'], status: 'planning', plan_head: INPUT, plan_revision: INPUT });
    if (req.method === 'POST' && url.pathname === '/v1/sessions/retire-if-unadmitted') {
      const scripted = m.retireReplies.shift();
      if (scripted) return reply(scripted.status, scripted.body);
      const key = `${body.name}\0${body.thread_id}\0${body.attempt_id}`;
      // Under the same synchronization as admission: a start in flight decides first.
      const held = m.pending.get(body.name);
      if (held) await held.done;
      const existing = m.sessions.get(body.name);
      if (existing && existing.thread_id === body.thread_id && existing.attempt_id === body.attempt_id) return reply(200, { state: 'admitted', session: existing });
      if (existing) return reply(409, { error: 'session identity mismatch' });
      m.retired.add(key);
      m.onRetired?.();
      return reply(200, { state: 'retired' });
    }
    if (req.method === 'POST' && url.pathname === '/v1/sessions') {
      if (m.retired.has(`${body.name}\0${body.thread_id}\0${body.attempt_id}`)) return reply(409, { error: 'planning start was retired' });
      const existing = m.sessions.get(body.name);
      if (existing) {
        const same = existing.attempt_id === body.attempt_id && existing.model === body.model && (existing.quota_pool || null) === (body.quota_pool || null)
          && (existing.sign_in_generation || null) === (body.sign_in_generation || null) && (existing.effort || null) === (body.effort || null);
        return same ? reply(200, existing) : reply(409, { error: 'session identity mismatch' });
      }
      const refusal = typeof m.refuse === 'function' ? m.refuse(body) : null;
      if (refusal) return reply(409, { error: refusal });
      const mode = m.next.shift() || 'admit';
      if (mode === 'lose') return res.destroy();
      if (mode === 'admit-lose') { admit(body); return res.destroy(); }
      if (mode === 'hold') {
        let release;
        const done = new Promise((resolve) => { release = resolve; });
        m.pending.set(body.name, { done, release });
        await done;
        m.pending.delete(body.name);
        admit(body);
        return reply(201, m.sessions.get(body.name));
      }
      return reply(201, admit(body));
    }
    const del = url.pathname.match(/^\/v1\/sessions\/([^/]+)$/);
    if (req.method === 'DELETE' && del) {
      const name = decodeURIComponent(del[1]);
      m.retired.add(`${name}\0${url.searchParams.get('thread_id')}\0${url.searchParams.get('attempt_id')}`);
      if (m.sessions.get(name)?.attempt_id === url.searchParams.get('attempt_id')) m.sessions.delete(name);
      return reply(200, { ok: true, state: 'retired' });
    }
    return reply(404, { error: 'not found' });
  });
  trackHttpConnections(server);
  const port = await freePort();
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  t.after(async () => { for (const held of m.pending.values()) held.release(); await closeHttpServer(server); });
  m.port = port;
  m.posts = () => m.calls.filter((c) => c.method === 'POST' && c.path === '/v1/sessions');
  m.retires = () => m.calls.filter((c) => c.path === '/v1/sessions/retire-if-unadmitted');
  m.deletes = () => m.calls.filter((c) => c.method === 'DELETE');
  return m;
}

const agy = (pin) => ({
  wait: null, cli: 'agy',
  selection: {
    provider: 'gemini', account: { id: 'default-gemini' }, slot: 'heavy',
    selection_key: pin.pool === 'gemini' ? 'gemini' : 'gemini-third-party',
    quota_pool: pin.pool, model: pin.model, effort: pin.effort, sign_in_generation: pin.gen,
  },
  // The generic role model differs, so a start that used it instead of the pool's is caught.
  resolved: { model: 'generic-role-model', effort: null }, sessionEffort: null, settings: {}, layers: { template: null },
});
const claude = (model) => ({
  wait: null, cli: 'claude', selection: { provider: 'claude', account: { id: 'default-claude' }, slot: 'heavy' },
  resolved: { model }, sessionEffort: null, settings: {}, layers: { template: null },
});
const PIN_A = { pool: 'third-party', model: 'claude-sonnet-4-6', effort: 'high', gen: 'gen-1' };
const PIN_B = { pool: 'third-party', model: 'gpt-test', effort: 'low', gen: 'gen-1' };

// The real MachineService admission (start, its in-flight join, retire-if-unadmitted and the
// durable retirement record) behind a proxy that answers the plan reads. Only the process
// launch, startNamed, is replaced: it is held until release() and then records the session.
async function realAdmission(t) {
  const stateDir = await makeTemp('wheelchair-planning-split-machine-');
  await fs.writeFile(path.join(stateDir, 'secret'), SECRET);
  const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
  const service = new MachineService({ win: noWsl, stateDir });
  service.config.secret_file = path.join(stateDir, 'secret');
  const m = { service, calls: [], launches: [], gates: [] };
  service.startNamed = async (input, name) => {
    m.launches.push({ attempt_id: input.attempt_id, model: input.model, quota_pool: input.quota_pool });
    await new Promise((resolve) => m.gates.push(resolve));
    const session = {
      name, role: input.role, cli: input.cli, thread_id: input.thread_id, attempt_id: input.attempt_id, token: input.token,
      purpose: input.purpose, input_commit: input.input_commit, input_members: input.input_members || {},
      model: input.model, effort: input.effort || null, quota_pool: input.quota_pool || null,
      sign_in_generation: input.sign_in_generation || null, status: 'ready', worktree: '/tmp/split-planning-worktree',
    };
    service.sessions[name] = session;
    return session;
  };
  m.release = () => { for (const resolve of m.gates.splice(0)) resolve(); };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://machine');
    m.calls.push({ method: req.method, path: url.pathname, query: url.search });
    if (url.pathname.startsWith('/v1/sessions')) return service.handle(req, res);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null;
    const reply = (status, value) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (req.headers['x-wheelchair-machine-secret'] !== SECRET) return reply(401, { error: 'unauthorized' });
    if (url.pathname === '/v1/status') return reply(200, { version: VERSION, split_quotas: 1, sign_in_generation: 'gen-1' });
    if (url.pathname === '/v1/planning-input') return reply(200, { input_commit: body.input_commit, input_members: {} });
    if (url.pathname === '/v1/plan-files') return reply(200, { files: ['PLAN.md'], status: 'planning', plan_head: INPUT, plan_revision: INPUT });
    return reply(404, { error: 'not found' });
  });
  trackHttpConnections(server);
  m.port = await freePort();
  await new Promise((resolve) => server.listen(m.port, '127.0.0.1', resolve));
  t.after(async () => { m.release(); await closeHttpServer(server); });
  m.retires = () => m.calls.filter((c) => c.path === '/v1/sessions/retire-if-unadmitted');
  m.posts = () => m.calls.filter((c) => c.method === 'POST' && c.path === '/v1/sessions');
  m.deletes = () => m.calls.filter((c) => c.method === 'DELETE');
  return m;
}

async function fixture(t, machine) {
  const root = await makeTemp('wheelchair-planning-split-');
  const stateDir = path.join(root, 'hub-state');
  const worktree = path.join(root, 'repo');
  const slug = 'split-plan';
  await fs.mkdir(path.join(stateDir, 'threads'), { recursive: true });
  await fs.mkdir(path.join(worktree, 'docs', 'plans', slug), { recursive: true });
  await fs.writeFile(path.join(worktree, 'docs', 'plans', slug, 'PLAN.md'), `---\nslug: ${slug}\nstatus: planning\n---\n\n# Plan\n`);
  const git = (...args) => execFileSync('git', ['-C', worktree, '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { encoding: 'utf8' });
  git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', 'init');
  await fs.writeFile(path.join(stateDir, 'machines.json'), JSON.stringify({ far: { name: 'far', address: '127.0.0.1', port: machine.port, secret: SECRET } }));
  await fs.writeFile(path.join(stateDir, 'settings.json'), JSON.stringify({ saved_dirs: [{ machine: 'far', path: worktree }] }));

  const hub = new Hub({ stateDir });
  hub.codeVersion = VERSION;
  await hub.state.init();
  t.after(() => { hub.closed = true; });
  const threadId = '111122223333';
  const leadName = `wc-${threadId}-lead`;
  const at = new Date().toISOString();
  await hub.save({
    id: threadId, local_run_id: 'run-split', project: path.basename(worktree), machine: 'far', worktree, slug,
    stub: false, verification: null, context: '',
    sessions: [{ name: leadName, role: 'lead', cli: 'claude', status: 'idle', live: true, ready: true, queue: [], token: 'lead-token', created_at: at }],
    cards: [], asides: [], pinned: {}, queues: {}, sent: [], archived: false, created_at: at, updated_at: at,
  });

  const original = { prepare: sessions.preparePlacement, build: sessions.buildStartBody, start: sessions.startOnMachine };
  t.after(() => Object.assign(sessions, { preparePlacement: original.prepare, buildStartBody: original.build, startOnMachine: original.start }));
  const f = { hub, threadId, leadName, placement: agy(PIN_A), placements: 0 };
  sessions.preparePlacement = async (_hub, _thread, role, input) => { f.placements += 1; f.lastInput = { role, ...input }; return typeof f.placement === 'function' ? f.placement() : structuredClone(f.placement); };
  // Mirrors the real body's identity fields: model from resolved, effort from sessionEffort.
  sessions.buildStartBody = (thread, session, placement, settings, input = {}) => ({
    role: 'sub-lead', cli: placement.cli, account: { id: placement.selection.account.id, dir: null },
    thread_id: thread.id, token: session.token, name: session.name, attempt_id: session.attempt_id,
    started_by: session.started_by, project_dir: thread.worktree, brief: input.brief || '', model: placement.resolved.model,
    ...(placement.sessionEffort ? { effort: placement.sessionEffort } : {}),
  });
  sessions.startOnMachine = (h, name, body) => h.call(name, '/v1/sessions', 'POST', body, START_TIMEOUT_MS);

  // Waits for every launch the planning module scheduled itself.
  f.idle = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    await until(() => hub.planningLaunches.size === 0, 'planning launches to finish', 15_000);
  };
  f.start = async (attemptId, extra = {}) => {
    let out;
    await hub.withThread(threadId, async () => {
      const thread = await hub.thread(threadId);
      out = await planning.start(hub, thread, thread.sessions.find((s) => s.name === leadName), {
        role: 'sub-lead', purpose: 'planning', input_commit: INPUT, attempt_id: attemptId, brief: 'Draft it.', title: 'Draft', ...extra,
      });
    });
    await f.idle();
    return out;
  };
  f.session = async (name) => (await hub.thread(threadId)).sessions.find((s) => s.name === name);
  f.launch = (name) => planning.launch(hub, threadId, name);
  return f;
}

const identity = (s) => ({ provider: s.provider, account: s.account, machine: s.machine, quota_pool: s.quota_pool, model: s.model, effort: s.effort, sign_in_generation: s.sign_in_generation });

test('1. an Antigravity planning start saves its pool, account, machine, model, effort and generation, and keeps the original accepted result', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  const { session: { name } } = await f.start('plan-identity', { quota_pool: 'third-party' });
  const saved = await f.session(name);
  assert.equal(saved.planning.launch, 'launched');
  assert.deepEqual(identity(saved), { provider: 'gemini', account: 'default-gemini', machine: 'far', quota_pool: 'third-party', model: 'claude-sonnet-4-6', effort: 'high', sign_in_generation: 'gen-1' });
  assert.equal(saved.attempt_id, 'plan-identity');
  const [post] = machine.posts();
  assert.deepEqual(
    { attempt_id: post.body.attempt_id, quota_pool: post.body.quota_pool, model: post.body.model, effort: post.body.effort, sign_in_generation: post.body.sign_in_generation, purpose: post.body.purpose },
    { attempt_id: 'plan-identity', quota_pool: 'third-party', model: 'claude-sonnet-4-6', effort: 'high', sign_in_generation: 'gen-1', purpose: 'planning' },
  );
  assert.equal(machine.retires().length, 0);

  const thread = await f.hub.thread(f.threadId);
  const session = thread.sessions.find((s) => s.name === name);
  const result = { kind: 'result', task: 'planning', outcome: 'done', summary: 'First draft', report: 'Original report.' };
  assert.equal(planning.acceptResult(f.hub, thread, session, result, 'delivery-1').card.id, 'delivery-1');
  assert.deepEqual(planning.acceptResult(f.hub, thread, session, result, 'delivery-2'), { replay: { ok: true, duplicate: true, id: 'delivery-1' } });
  assert.throws(() => planning.acceptResult(f.hub, thread, session, { ...result, summary: 'Changed' }, 'delivery-3'), /already returned its result/);
});

test('2. the same tuple after a lost first POST repeats the exact dispatch ID and body with no retire-if-unadmitted call', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  machine.next.push('lose');
  const { session: { name } } = await f.start('plan-same', { quota_pool: 'third-party' });
  assert.equal((await f.session(name)).planning.launch, 'sent');

  // The hub re-reads placement, which still resolves the same tuple (an idle confirming read).
  await f.launch(name);
  const saved = await f.session(name);
  assert.equal(saved.planning.launch, 'launched');
  const posts = machine.posts();
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].body, posts[0].body, 'the repeat is byte-for-byte the saved dispatch');
  assert.equal(posts[1].body.attempt_id, 'plan-same');
  assert.equal(machine.retires().length, 0);
  assert.equal(saved.planning.dispatch_attempt_id, undefined);
  assert.equal(saved.planning.retired_dispatches, undefined);
});

test('3. a standalone replay of the start command after a lost POST repeats the exact ID for Antigravity and non-Antigravity alike', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  machine.next.push('lose');
  const { session: { name } } = await f.start('plan-replay', { quota_pool: 'third-party' });
  const replay = await f.start('plan-replay', { quota_pool: 'third-party' });
  assert.equal(replay.duplicate, true);
  const saved = await f.session(name);
  assert.equal(saved.planning.launch, 'launched');
  const posts = machine.posts();
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[1].body, posts[0].body);
  assert.equal(machine.retires().length, 0);

  // Non-Antigravity: even with a different model now configured, the lost start is repeated
  // exactly, without a new placement or any retirement.
  const machine2 = await machineDouble(t);
  const g = await fixture(t, machine2);
  g.placement = claude('claude-opus-4-1');
  machine2.next.push('lose');
  const { session: { name: name2 } } = await g.start('plan-claude');
  const placed = g.placements;
  g.placement = claude('claude-sonnet-4-6');
  assert.equal((await g.start('plan-claude')).duplicate, true);
  const claudeSaved = await g.session(name2);
  assert.equal(claudeSaved.planning.launch, 'launched');
  assert.equal(claudeSaved.model, 'claude-opus-4-1');
  const posts2 = machine2.posts();
  assert.equal(posts2.length, 2);
  assert.deepEqual(posts2[1].body, posts2[0].body);
  assert.equal(posts2[1].body.attempt_id, 'plan-claude');
  assert.equal(posts2[0].body.quota_pool, undefined);
  assert.equal(machine2.retires().length, 0);
  assert.equal(g.placements, placed, 'a non-Antigravity repeat never re-places');
});

test('4. a held first POST past a missing lookup and a pin change: the original wins admission and is reconciled, nothing is stopped or re-sent', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  machine.next.push('hold');
  const { session: { name } } = await f.start('plan-held', { quota_pool: 'third-party' });
  assert.equal(machine.pending.size, 1, 'the first POST is still held by the machine');
  const before = await f.session(name);
  assert.equal(before.planning.launch, 'sent');
  assert.ok(before.error, 'the hub saw no answer');

  // The pin moves to the other pool within the same sign-in generation.
  f.placement = agy(PIN_B);
  const relaunch = f.launch(name);
  await until(() => machine.retires().length === 1, 'retire-if-unadmitted to reach the machine');
  machine.pending.get(name).release();
  await relaunch;

  const saved = await f.session(name);
  assert.equal(saved.planning.launch, 'launched');
  assert.deepEqual(identity(saved), { provider: 'gemini', account: 'default-gemini', machine: 'far', quota_pool: 'third-party', model: 'claude-sonnet-4-6', effort: 'high', sign_in_generation: 'gen-1' });
  assert.equal(saved.attempt_id, 'plan-held');
  assert.equal(saved.planning.dispatch_attempt_id, undefined);
  assert.equal(machine.retires()[0].body.attempt_id, 'plan-held');
  assert.equal(machine.posts().length, 1, 'no replacement dispatch');
  assert.equal(machine.deletes().length, 0, 'admitted work is never stopped');
  assert.equal(machine.sessions.get(name).attempt_id, 'plan-held');
});

test('5. a never-admitted dispatch keeps its ID until a durable retirement receipt, then runs under a new ID and a late old POST cannot start', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  machine.next.push('lose');
  const { session: { name } } = await f.start('plan-rotate', { quota_pool: 'third-party' });
  const lost = machine.posts()[0].body;

  f.placement = agy(PIN_B);
  machine.retireReplies.push({ status: 503, body: { error: 'busy' } });
  await f.launch(name);
  let saved = await f.session(name);
  assert.equal(saved.planning.launch, 'sent', 'an uncertain retirement keeps the old identity');
  assert.deepEqual(saved.unanswered_start.body, lost);
  assert.equal(saved.planning.dispatch_attempt_id, undefined);
  assert.equal(machine.posts().length, 1);

  const pinAfterReceipt = { ...PIN_B, model: 'claude-after-retirement' };
  machine.onRetired = () => { f.placement = agy(pinAfterReceipt); };
  await f.launch(name);
  saved = await f.session(name);
  assert.equal(saved.planning.launch, 'launched');
  assert.equal(saved.attempt_id, 'plan-rotate', 'the logical request is unchanged');
  assert.deepEqual(saved.planning.retired_dispatches.map((item) => item.attempt_id), ['plan-rotate']);
  const fresh = saved.planning.dispatch_attempt_id;
  assert.match(fresh, /^plan-rotate\.r1\.[0-9a-f]{8}$/);
  assert.deepEqual(identity(saved), { provider: 'gemini', account: 'default-gemini', machine: 'far', quota_pool: 'third-party', model: pinAfterReceipt.model, effort: 'low', sign_in_generation: 'gen-1' });
  const posts = machine.posts();
  assert.equal(posts.length, 2);
  assert.equal(posts[1].body.attempt_id, fresh);
  assert.equal(posts[1].body.token, lost.token);
  assert.equal(machine.retires().length, 2);
  assert.equal(machine.deletes().length, 0);

  // The delayed original POST arrives now: refused, and the running start is untouched.
  await assert.rejects(f.hub.call('far', '/v1/sessions', 'POST', lost, 5000), (error) => error.status === 409);
  assert.equal(machine.sessions.get(name).attempt_id, fresh);

  // Cancellation retires the current dispatch ID, by its exact identity.
  let stopped;
  await f.hub.withThread(f.threadId, async () => {
    const thread = await f.hub.thread(f.threadId);
    stopped = await planning.stop(f.hub, thread, thread.sessions.find((s) => s.name === name));
  });
  assert.deepEqual(stopped, { ok: true });
  const [del] = machine.deletes();
  assert.equal(new URLSearchParams(del.query).get('attempt_id'), fresh);
});

test('6. an admitted start whose reply was lost is reconciled from retire-if-unadmitted, and a replayed start command returns it', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  machine.next.push('admit-lose');
  const { session: { name } } = await f.start('plan-late', { quota_pool: 'third-party' });
  assert.equal((await f.session(name)).planning.launch, 'sent');

  f.placement = agy({ ...PIN_B, gen: 'gen-2' });
  await f.launch(name);
  const saved = await f.session(name);
  assert.equal(saved.planning.launch, 'launched');
  assert.equal(saved.model, 'claude-sonnet-4-6');
  assert.equal(saved.quota_pool, 'third-party');
  assert.equal(saved.sign_in_generation, 'gen-1');
  assert.equal(saved.planning.dispatch_attempt_id, undefined);
  assert.equal(machine.retires().length, 1);
  assert.equal(machine.posts().length, 1);
  assert.equal(machine.deletes().length, 0);

  const replay = await f.start('plan-late', { quota_pool: 'third-party' });
  assert.equal(replay.duplicate, true);
  assert.equal(replay.session.name, name);
  assert.equal(machine.posts().length, 1);
  assert.equal(machine.retires().length, 1);
});

test('7. a definite first-admission refusal is retired and re-admitted under a new ID, while a non-Antigravity refusal still fails', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  // The machine refuses the stale generation; the next placement reads the current one.
  machine.refuse = (body) => (body.sign_in_generation === 'gen-1' ? 'stale Antigravity sign-in generation' : null);
  f.placement = () => (f.placements === 1 ? agy(PIN_A) : agy({ ...PIN_A, gen: 'gen-2' }));
  const { session: { name } } = await f.start('plan-refused', { quota_pool: 'third-party' });
  const saved = await f.session(name);
  assert.equal(saved.planning.launch, 'launched');
  assert.equal(saved.planning.failure, undefined);
  assert.equal(saved.sign_in_generation, 'gen-2');
  assert.deepEqual(saved.planning.retired_dispatches.map((item) => item.attempt_id), ['plan-refused']);
  const posts = machine.posts();
  assert.deepEqual(posts.map((p) => p.body.attempt_id), ['plan-refused', saved.planning.dispatch_attempt_id]);
  assert.equal(machine.retires().length, 1);
  const lead = (await f.hub.thread(f.threadId)).sessions.find((s) => s.name === f.leadName);
  assert.equal(lead.queue.some((entry) => /did not start/.test(entry.text)), false);

  // A refusal that persists stays reconcilable: bounded dispatches, never a destructive failure.
  const machine2 = await machineDouble(t);
  const g = await fixture(t, machine2);
  machine2.refuse = () => 'stale Antigravity sign-in generation';
  const { session: { name: name2 } } = await g.start('plan-stuck', { quota_pool: 'third-party' });
  const stuck = await g.session(name2);
  assert.equal(stuck.planning.launch, 'sent');
  assert.equal(stuck.live, true);
  assert.match(stuck.unanswered_start.refused, /stale/);
  assert.equal(machine2.posts().length, 2);
  assert.equal(machine2.retires().length, 1);

  const machine3 = await machineDouble(t);
  const h = await fixture(t, machine3);
  h.placement = claude('claude-sonnet-4-6');
  machine3.refuse = () => 'refused for another reason';
  const { session: { name: name3 } } = await h.start('plan-claude-refused');
  const failed = await h.session(name3);
  assert.equal(failed.planning.launch, 'failed');
  assert.match(failed.planning.failure, /refused for another reason/);
  assert.equal(machine3.retires().length, 0);
});

test('8. a saved dispatch sends nothing while its target is on another commit or unanswered, then repeats exactly once compatible', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  machine.next.push('lose');
  const { session: { name } } = await f.start('plan-old', { quota_pool: 'third-party' });
  const frozen = (await f.session(name)).unanswered_start;
  assert.equal(machine.posts().length, 1);
  // A fresh placement would change the tuple, but no retirement or replacement runs either.
  f.placement = agy(PIN_B);
  machine.version = 'older-commit';
  await f.launch(name);
  let held = await f.session(name);
  assert.equal(held.planning.launch, 'sent');
  assert.match(held.error, /machine service out of date/);
  assert.deepEqual(held.unanswered_start, frozen);
  machine.statusDown = true;
  await f.launch(name);
  held = await f.session(name);
  assert.match(held.error, /machine service status unavailable/);
  assert.deepEqual(held.unanswered_start, frozen);
  assert.equal(machine.posts().length, 1, 'no POST while the target is outdated or unanswered');
  assert.equal(machine.retires().length, 0);
  assert.equal(machine.deletes().length, 0);
  assert.equal(f.placements, 1, 'the gate is checked before any placement');

  // Restored, with the placement unchanged: the exact saved identity is repeated.
  machine.statusDown = false;
  machine.version = VERSION;
  f.placement = agy(PIN_A);
  await f.launch(name);
  const saved = await f.session(name);
  assert.equal(saved.planning.launch, 'launched');
  const posts = machine.posts();
  assert.deepEqual(posts.map((p) => p.body.attempt_id), ['plan-old', 'plan-old']);
  assert.deepEqual(posts[1].body, posts[0].body);
  assert.equal(machine.retires().length, 0);
  assert.equal(saved.planning.dispatch_attempt_id, undefined);

  const machine2 = await machineDouble(t);
  machine2.version = 'older-commit';
  const g = await fixture(t, machine2);
  const { session: { name: name2 } } = await g.start('plan-old-fresh', { quota_pool: 'third-party' });
  const failed = await g.session(name2);
  assert.equal(failed.planning.launch, 'failed');
  assert.match(failed.planning.failure, /machine service out of date/);
  assert.equal(machine2.posts().length, 0);
});

test('8b. an admitted dispatch whose reply was lost is adopted from the outdated target\'s listing with no POST or retirement', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  machine.next.push('admit-lose');
  const { session: { name } } = await f.start('plan-admitted', { quota_pool: 'third-party' });
  assert.equal((await f.session(name)).planning.launch, 'sent');
  machine.version = 'older-commit';
  f.placement = agy(PIN_B);
  await f.launch(name);
  const saved = await f.session(name);
  assert.equal(saved.planning.launch, 'launched');
  assert.equal(saved.unanswered_start, undefined);
  assert.deepEqual(identity(saved), { provider: 'gemini', account: 'default-gemini', machine: 'far', quota_pool: 'third-party', model: 'claude-sonnet-4-6', effort: 'high', sign_in_generation: 'gen-1' });
  assert.equal(machine.posts().length, 1);
  assert.equal(machine.retires().length, 0);
  assert.equal(machine.deletes().length, 0);
  assert.equal(saved.managed, undefined, 'listing fields are not adopted');
});

const POOL_WAIT = { reason: 'third-party quota has insufficient room', until: null, quota_pool: 'third-party', provider: 'gemini', blocked_until: null, retry_at: '2099-01-01T00:00:00.000Z' };

test('8c. a frozen planning start waits visibly while the pool is full, then repeats the identical request', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  machine.next.push('lose');
  const { session: { name } } = await f.start('plan-exhausted', { quota_pool: 'third-party' });
  const first = machine.posts()[0].body;
  const frozen = (await f.session(name)).unanswered_start;
  const original = f.placement;
  f.placement = { wait: POOL_WAIT };
  await f.launch(name);
  const waiting = await f.session(name);
  assert.equal(machine.posts().length, 1, 'no POST while the pool says wait');
  assert.equal(machine.retires().length, 0, 'a wait is no evidence to replace the old identity');
  assert.equal(waiting.status, 'waiting');
  assert.deepEqual({ pool: waiting.waiting_quota_pool, blocked: waiting.waiting_blocked_until, retry: waiting.waiting_retry_at, reason: waiting.waiting_reason }, { pool: 'third-party', blocked: null, retry: POOL_WAIT.retry_at, reason: POOL_WAIT.reason });
  assert.ok(Object.hasOwn(waiting, 'waiting_blocked_until'), 'an explicit null is kept');
  assert.deepEqual(waiting.unanswered_start.body, frozen.body, 'the original request is kept');
  f.placement = original;
  await f.launch(name);
  const sent = await f.session(name);
  assert.equal(machine.posts().length, 2);
  assert.deepEqual(machine.posts()[1].body, first, 'the identical request is sent');
  assert.equal(sent.planning.launch, 'launched');
  for (const field of ['waiting_quota_pool', 'waiting_blocked_until', 'waiting_retry_at', 'waiting_until', 'waiting_reason']) assert.equal(Object.hasOwn(sent, field), false, `${field} is cleared`);
});

test('8d. a frozen planning start whose dispatch was admitted is adopted read-only while the pool is full', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  machine.next.push('admit-lose');
  const { session: { name } } = await f.start('plan-exhausted-admitted', { quota_pool: 'third-party' });
  f.placement = { wait: POOL_WAIT };
  await f.launch(name);
  const saved = await f.session(name);
  assert.equal(saved.planning.launch, 'launched');
  assert.equal(machine.posts().length, 1);
  assert.equal(machine.retires().length, 0);
  assert.equal(Object.hasOwn(saved, 'waiting_quota_pool'), false);
});

test('9. a planning quota_pool must name a pool and agree with provider constraints', async (t) => {
  const machine = await machineDouble(t);
  const f = await fixture(t, machine);
  await assert.rejects(f.start('bad-pool', { quota_pool: 'other' }), /invalid Antigravity quota_pool/);
  await assert.rejects(f.start('bad-provider', { quota_pool: 'third-party', provider: 'claude' }), /conflicts with provider/);
  await assert.rejects(f.start('bad-not', { quota_pool: 'third-party', not_provider: 'gemini' }), /conflicts with not_provider/);
  assert.equal(machine.posts().length, 0);
  f.placement = agy({ ...PIN_B, pool: 'gemini', model: 'gemini-3-pro' });
  const { session: { name } } = await f.start('pool-key', { quota_pool: 'gemini', provider: 'gemini' });
  assert.equal(f.lastInput.role, 'sub-lead');
  assert.equal(f.lastInput.quota_pool, 'gemini', 'the requested pool reaches placement');
  const saved = await f.session(name);
  assert.equal(saved.planning.launch, 'launched');
});

// Check Once Built #4 for planning, on the machine's own admission code.
for (const order of ['admitted just before retirement', 'retirement arrives while the start is held']) {
  test(`10. real machine admission: a held original planning POST wins (${order}) and is reconciled without a stop or new dispatch`, async (t) => {
    const machine = await realAdmission(t);
    const f = await fixture(t, machine);
    const attempt = order.startsWith('admitted') ? 'plan-cob4-before' : 'plan-cob4-during';
    // start() returns at once; the scheduled launch posts the start, which the machine holds.
    let name;
    await f.hub.withThread(f.threadId, async () => {
      const thread = await f.hub.thread(f.threadId);
      ({ session: { name } } = await planning.start(f.hub, thread, thread.sessions.find((s) => s.name === f.leadName), {
        role: 'sub-lead', purpose: 'planning', input_commit: INPUT, attempt_id: attempt, brief: 'Draft it.', quota_pool: 'third-party',
      }));
    });
    await until(() => machine.gates.length === 1, 'the machine to hold the first start');
    await f.idle();
    assert.equal((await f.session(name)).planning.launch, 'sent', 'the hub has no answer for the held start');
    f.placement = agy(PIN_B);

    let relaunch;
    if (order.startsWith('admitted')) {
      machine.release();
      await until(() => machine.service.sessions[name] && !machine.service.startingNames.has(name), 'the original start to be admitted');
      assert.equal(machine.retires().length, 0, 'admission happened before any retirement request');
      relaunch = f.launch(name);
    } else {
      relaunch = f.launch(name);
      await until(() => machine.retires().length === 1, 'retire-if-unadmitted to reach the machine');
      assert.ok(machine.service.startingNames.has(name), 'the original start is still in flight');
      machine.release();
    }
    await relaunch;

    const saved = await f.session(name);
    assert.equal(saved.planning.launch, 'launched');
    assert.equal(saved.attempt_id, attempt);
    assert.equal(saved.planning.dispatch_attempt_id, undefined);
    assert.equal(saved.planning.retired_dispatches, undefined);
    assert.deepEqual(identity(saved), { provider: 'gemini', account: 'default-gemini', machine: 'far', quota_pool: 'third-party', model: 'claude-sonnet-4-6', effort: 'high', sign_in_generation: 'gen-1' });
    assert.equal(machine.retires().length, 1);
    assert.equal(machine.posts().length, 1, 'no replacement dispatch');
    assert.equal(machine.deletes().length, 0, 'admitted work is never stopped');
    assert.deepEqual(machine.launches, [{ attempt_id: attempt, model: 'claude-sonnet-4-6', quota_pool: 'third-party' }]);
    assert.equal(machine.service.sessions[name].attempt_id, attempt, 'the original session keeps running');
    assert.equal(machine.service.isRetiredStart(name, f.threadId, attempt), false, 'no retirement was recorded for admitted work');
  });
}
