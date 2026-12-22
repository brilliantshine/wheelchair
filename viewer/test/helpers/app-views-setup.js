'use strict';

// Fixture for the Features, Agents and Terminal page specs: a real server, two live fake
// machine services (hub and node-2), one dead machine (node-3), and seeded thread files.
const fs = require('node:fs/promises');
const path = require('node:path');
const { freePort, makeDir, startServer } = require('./server.js');
const { startMachine } = require('./app-machine.js');
const { canonical, record } = require('../../app/completion-merges.js');

async function seedThreads(context) {
  const origin = new URL(context.server.url).origin;
  const headers = { 'content-type': 'application/json', 'x-graph-token': context.server.token, origin };
  const post = async (route, secret, body) => {
    const response = await fetch(`${context.server.url}/api${route}`, {
      method: 'POST',
      headers: secret ? { 'content-type': 'application/json', 'x-wheelchair-machine-secret': secret } : headers,
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`${route} ${response.status} ${await response.text()}`);
    return response.json();
  };
  const features = [
    ['idea-one', null, 'hub'],
    ['plan-one', 'planning', 'hub'],
    ['review-one', 'ready-for-review', 'hub'],
    ['build-one', 'implementing', 'hub'],
    ['verify-one', 'verifying', 'hub'],
    ['done-one', 'done', 'node-2'],
    ['verified-one', 'done', 'hub'],
    ['merged-one', 'done', 'hub'],
  ];
  const made = {};
  for (const [slug, status, machine] of features) {
    const thread = await post('/threads', null, { project: '/tmp/proj-alpha', cli: 'codex', machine });
    const worktree = path.join(context.state, 'worktrees', slug);
    await fs.mkdir(path.join(worktree, 'docs', 'plans', slug), { recursive: true });
    if (status) {
      await fs.writeFile(path.join(worktree, 'docs', 'plans', slug, 'PLAN.md'), `---\nstatus: ${status}\n---\n`);
    }
    const file = path.join(context.state, 'threads', `${thread.id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    Object.assign(stored, { worktree, slug });
    if (slug === 'verified-one') stored.cards.push({ kind: 'progress', stage: 'verify', phase: 'clean', at: '2026-01-01T00:00:00Z' });
    if (slug === 'done-one' || slug === 'merged-one') {
      const done = { kind: 'done', title: 'Done', head: 'a'.repeat(40), pr_url: 'https://github.com/o/r/pull/1', at: '2026-01-01T00:00:00Z' };
      stored.cards.push(done);
      if (slug === 'merged-one') {
        const completion = canonical(stored);
        record(stored, completion, [{ pr_url: done.pr_url, state: 'MERGED', head: done.head }]);
        stored.cards.push({ kind: 'merged', pr_url: done.pr_url, completion_identity: completion.identity, at: '2026-01-02T00:00:00Z' });
      }
    }
    await fs.writeFile(file, JSON.stringify(stored));
    made[slug] = stored;
  }
  const lead = (slug) => made[slug].sessions[0].name;
  const question = await post('/machine/cards', context.hub.secret, {
    thread_id: made['plan-one'].id,
    session: lead('plan-one'),
    kind: 'question',
    fits: 'Planning',
    question: 'Who does a stuck worker ask?',
    options: [
      { id: 'a', label: 'The lead', consequence: 'Fast' },
      { id: 'b', label: 'Sam', consequence: 'Slow' },
    ],
    leaning: 'a',
    why: 'Fewer interruptions.',
  });
  const approval = await post('/machine/cards', context.hub.secret, {
    thread_id: made['review-one'].id,
    session: lead('review-one'),
    kind: 'approval',
    objections: [],
    ready: { ok: true, missing: [] },
  });
  return { made, question, approval };
}

async function setupViews() {
  const state = await makeDir('app-views-state-');
  const hub = await startMachine();
  const second = await startMachine();
  const deadPort = await freePort();
  const machine = (name, port, secret) => ({ name, address: '127.0.0.1', port, secret });
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({
    hub: machine('hub', hub.port, hub.secret),
    'node-2': machine('node-2', second.port, second.secret),
    'node-3': { ...machine('node-3', deadPort, 'unused'), last_seen: '2030-06-15T12:00:00.000Z' },
  }));
  const server = await startServer({ stateDir: state });
  const context = { state, hub, second, server };
  context.seed = await seedThreads(context);
  return context;
}

async function closeViews(context) {
  await context.server.stop();
  await context.hub.stop();
  await context.second.stop();
}

async function setupTerminal({ cwd, terminal, version }) {
  const stateDir = await makeDir('app-terminal-state-');
  const hub = await startMachine(undefined, { terminal });
  if (version) hub.status.version = version;
  let server;
  try {
    await fs.writeFile(path.join(stateDir, 'machines.json'), JSON.stringify({
      hub: { name: 'hub', address: '127.0.0.1', port: hub.port, secret: hub.secret },
    }));
    server = await startServer({ stateDir, cwd });
    const origin = new URL(server.url).origin;
    const response = await fetch(`${server.url}/api/threads`, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', 'x-graph-token': server.token },
      body: JSON.stringify({ project: '/tmp/terminal-project', cli: 'codex', machine: 'hub' }),
    });
    if (!response.ok) throw new Error(`terminal thread ${response.status}: ${await response.text()}`);
    const { id } = await response.json();
    const file = path.join(stateDir, 'threads', `${id}.json`);
    const stored = JSON.parse(await fs.readFile(file, 'utf8'));
    const name = stored.sessions[0].name;
    const identity = { session_instance: 'fixture-instance', pane_generation: 7 };
    Object.assign(stored.sessions[0], identity, { live: true, ready: true });
    Object.assign(hub.sessions.get(name), identity);
    await fs.writeFile(file, JSON.stringify(stored));
    return { server, hub, name, id, file, async stop() { await server.stop(); await hub.stop(); } };
  } catch (error) {
    await server?.stop();
    await hub.stop();
    throw error;
  }
}

// The app pages need the remember cookie; set it via a redirect-free request so tests skip
// rendering the landing Threads page on every openPage call.
async function openPage(page, context, route) {
  const signIn = new URL(`${context.server.url}/`);
  signIn.searchParams.set('token', context.server.token);
  await page.context().request.get(signIn.toString(), { maxRedirects: 0 });
  await page.goto(`${context.server.url}${route}`);
}

// Records active setInterval callbacks with ms >= 2000 so tests can trigger 5s/10s poll ticks
// immediately instead of sleeping with waitForTimeout(5500).
async function installPollHook(page) {
  await page.addInitScript(() => {
    const origSet = window.setInterval;
    const origClear = window.clearInterval;
    const active = new Map();
    window.__wcPollActive = active;
    window.setInterval = function (fn, ms, ...args) {
      const id = origSet.call(window, fn, ms, ...args);
      if (typeof fn === 'function' && ms >= 2000) active.set(id, () => fn(...args));
      return id;
    };
    window.clearInterval = function (id) {
      active.delete(id);
      return origClear.call(window, id);
    };
  });
}

async function triggerPolls(page, settleMs = 100) {
  await page.evaluate(async () => {
    const active = window.__wcPollActive;
    if (!active) return;
    await Promise.all([...active.values()].map(fn => Promise.resolve().then(fn)));
  });
  if (settleMs > 0) await page.waitForTimeout(settleMs);
}

module.exports = { closeViews, installPollHook, openPage, setupTerminal, setupViews, triggerPolls };
