'use strict';
// A remote multi-repo thread starts a planning assignment from its committed primary plan:
// a real hub server in front of a real machine service with real git (tmux and the CLI are stand-ins).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { MachineService } = require('../../machine/service');
const { Hub } = require('../app/hub.js');
const { makeTempSync } = require('../../test-support/run-dir');
const { closeHttpServer, fetchTextWithTimeout } = require('../../test-support/http-teardown');
const { freePort, startServer } = require('./helpers/server.js');

const THREAD = '123456789abc';
const SLUG = 'a-plan';
const LEAD = `wc-${THREAD}-lead`;
const SECRET = 'correct-secret';
const LOCAL_SECRET = 'different-local-machine-secret';
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (file, body, mode) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body, { mode }); };
const doc = (status) => `---\nstatus: ${status}\n---\n\n# Document\n`;
const plan = (status) => ({ [`docs/plans/${SLUG}/IDEA.md`]: doc('confirmed'), [`docs/plans/${SLUG}/MAP.md`]: '# Map\n', [`docs/plans/${SLUG}/PLAN.md`]: doc(status) });

function repository(root, name) {
  const bare = path.join(root, `${name}.git`), copy = path.join(root, name);
  execFileSync('git', ['init', '--bare', '--initial-branch=main', bare], { stdio: 'ignore' });
  execFileSync('git', ['clone', bare, copy], { stdio: 'ignore' });
  git(copy, 'config', 'user.name', 'Test'); git(copy, 'config', 'user.email', 'test@example.test');
  write(path.join(copy, 'readme'), 'base\n'); git(copy, 'add', 'readme'); git(copy, 'commit', '-m', 'base'); git(copy, 'push', 'origin', 'main');
  git(copy, 'remote', 'set-url', 'origin', `https://github.com/example/${name}.git`);
  git(copy, 'config', `url.file://${bare}.insteadOf`, `https://github.com/example/${name}.git`);
  return copy;
}
function commit(dir, files) {
  for (const [name, body] of Object.entries(files)) write(path.join(dir, name), body);
  git(dir, 'add', ...Object.keys(files));
  git(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', 'save');
  return git(dir, 'rev-parse', 'HEAD');
}

async function fixture(t, { naming = false } = {}) {
  const root = makeTempSync('planning-remote-multi-'), state = path.join(root, 'machine-state'), hubState = path.join(root, 'hub-state'), bin = path.join(root, 'bin');
  const live = path.join(root, 'live');
  fs.mkdirSync(live, { recursive: true }); fs.mkdirSync(hubState, { recursive: true });
  write(path.join(bin, 'tmux'), `#!/bin/sh
command=$1; shift
target=
while [ $# -gt 0 ]; do case "$1" in -s|-t) target=\${2#=}; shift ;; esac; shift; done
case $command in
  new-session) : > '${live}'/"$target" ;;
  kill-session) rm -f '${live}'/"\${target%:}" ;;
  list-sessions) ls '${live}' ;;
esac
`, 0o755);
  write(path.join(bin, 'systemd-run'), '#!/bin/sh\nexit 1\n', 0o755);
  write(path.join(bin, 'systemctl'), '#!/bin/sh\nexit 0\n', 0o755);
  write(path.join(bin, 'claude'), '#!/bin/sh\necho "2.9.0 (Claude Code)"\n', 0o755);
  const prior = { PATH: process.env.PATH, HOME: process.env.HOME };
  process.env.PATH = `${bin}:${prior.PATH}`; process.env.HOME = path.join(root, 'home'); fs.mkdirSync(process.env.HOME);
  const hubPort = await freePort();
  write(path.join(root, 'secret'), `${SECRET}\n`, 0o600);
  write(path.join(state, 'machine.json'), JSON.stringify({ agent_transport: 'terminal', secret_file: path.join(root, 'secret'), host: '127.0.0.1', port: 0, hub_url: `http://127.0.0.1:${hubPort}` }));
  const machine = new MachineService({ win: noWsl, stateDir: state, host: '127.0.0.1', port: 0 });
  await machine.listen();
  const base = `http://127.0.0.1:${machine.server.address().port}`;
  const f = { root, base, machine };
  let server;
  t.after(async () => {
    try { await server?.stop(); await closeHttpServer(machine.server); while (machine.startingNames.size) await Promise.allSettled([...machine.startingNames.values()]); }
    finally { Object.assign(process.env, prior); }
  });
  f.call = async (method, url, body) => {
    const response = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': SECRET }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  f.a = repository(root, 'a'); f.b = repository(root, 'b');
  f.multi = { id: 'm', primary: 'a', repos: [{ alias: 'a', path: f.a }, { alias: 'b', path: f.b }] };
  const lead = await f.call('POST', '/v1/sessions', { name: LEAD, role: 'lead', cli: 'claude', thread_id: THREAD, token: 'lead-token', project: 'multi:m', project_dir: f.a, multi_repo: f.multi });
  assert.equal(lead.status, 201, JSON.stringify(lead.body));
  f.lead = lead.body; f.primary = lead.body.primary_worktree; f.second = path.join(lead.body.worktree, 'b');

  // The hub thread: on a machine the hub treats as remote, started from the multi-repo project.
  const hub = new Hub({ stateDir: hubState }); await hub.state.init(); f.hub = hub;
  const repos = f.multi.repos.map((repo) => ({ ...repo, worktree: repo.alias === 'a' ? f.primary : f.second, default_branch: 'main' }));
  await hub.save({
    id: THREAD, local_run_id: 'run-1', project: 'multi:m', machine: 'far', multi_repo: { ...f.multi, repos }, worktree: lead.body.worktree, primary_worktree: f.primary,
    ...(naming ? { branch: lead.body.branch, branch_unnamed: true } : {}),
    stub: false, verification: null, context: '', sessions: [{ name: LEAD, role: 'lead', cli: 'claude', status: 'idle', live: true, ready: true, queue: [], token: 'lead-token', created_at: new Date().toISOString() }],
    cards: [], asides: [], pinned: {}, queues: {}, sent: [], archived: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  const entry = { address: '127.0.0.1', secret: SECRET };
  write(path.join(hubState, 'machines.json'), JSON.stringify({
    hub: { ...entry, name: 'hub', port: await freePort(), secret: LOCAL_SECRET },
    far: { ...entry, name: 'far', port: machine.server.address().port },
  }));
  server = await startServer({ stateDir: hubState, port: hubPort, env: { WHEELCHAIR_AGY: '' } });
  f.start = async (attempt, input_commit, secret = SECRET) => {
    const url = new URL(`${server.url}/api/machine/session`);
    const { response, text } = await fetchTextWithTimeout(url, {
      method: 'POST', headers: { 'x-wheelchair-machine-secret': secret, 'content-type': 'application/json' },
      body: JSON.stringify({ calling_session: LEAD, action: 'start', role: 'sub-lead', purpose: 'planning', input_commit, attempt_id: attempt, brief: 'Draft it.', title: 'Draft' }),
    }, 15_000);
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  return f;
}

test('a remote multi-repo planning start reads the committed primary plan, not the workspace or the working tree', async (t) => {
  const f = await fixture(t);
  // Committed status: planning. A dirty working copy that claims approved must not replace it.
  const committed = commit(f.primary, plan('planning'));
  const member = commit(f.second, { member: 'x\n' });
  write(path.join(f.primary, 'docs/plans', SLUG, 'PLAN.md'), doc('approved'));
  const unauthorized = await f.start('attempt-1', committed, LOCAL_SECRET);
  assert.equal(unauthorized.status, 403, JSON.stringify(unauthorized.body));
  const started = await f.start('attempt-1', committed);
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.session.purpose, 'planning', JSON.stringify(started.body));
  assert.ok(!/missing|invalid worktree/.test(JSON.stringify(started.body)));

  // The hub reserved the snapshot the real machine admitted; the machine then pins a detached checkout at it.
  const reserved = (await f.hub.thread(THREAD)).sessions.find((item) => item.purpose === 'planning');
  assert.deepEqual(reserved.planning.input_members, { a: committed, b: member });
  const name = started.body.session.name;
  const drafter = await f.call('POST', '/v1/sessions', {
    name, role: 'sub-lead', cli: 'claude', thread_id: THREAD, token: 'draft-token', attempt_id: 'attempt-1', purpose: 'planning',
    input_commit: reserved.planning.input_commit, input_members: reserved.planning.input_members, plan_slug: SLUG,
    project: 'multi:m', project_dir: f.a, multi_repo: f.multi,
  });
  assert.equal(drafter.status, 201, JSON.stringify(drafter.body));
  const checkout = drafter.body.worktree;
  assert.equal(git(path.join(checkout, 'a'), 'rev-parse', 'HEAD'), committed);
  assert.equal(git(path.join(checkout, 'b'), 'rev-parse', 'HEAD'), member);
  for (const alias of ['a', 'b']) assert.equal(git(path.join(checkout, alias), 'branch', '--show-current'), '', `${alias} is detached`);
  assert.match(fs.readFileSync(path.join(checkout, 'a', 'docs/plans', SLUG, 'PLAN.md'), 'utf8'), /^status: planning$/m);
  assert.match(fs.readFileSync(path.join(f.primary, 'docs/plans', SLUG, 'PLAN.md'), 'utf8'), /status: approved/, 'the dirty copy differs from the committed plan');

  // The machine's own route still refuses anything but a recorded checkout and a real project.
  const outside = await f.call('POST', '/v1/plan-files', { thread_id: THREAD, project: f.root, default_branch: 'main', action: 'list', slug: SLUG });
  assert.equal(outside.status, 400, JSON.stringify(outside.body));
  const arbitrary = await f.call('POST', '/v1/plan-files', { thread_id: THREAD, project: path.join(f.root, 'nowhere'), default_branch: 'main', action: 'list', slug: SLUG });
  assert.equal(arbitrary.status, 400, JSON.stringify(arbitrary.body));
  const workspace = await f.call('POST', '/v1/handoff', { action: 'status', thread_id: THREAD, project: f.a, worktree: f.primary, slug: SLUG });
  assert.notEqual(workspace.status, 200, 'the workspace-root binding of the handoff route stays');
});

test('a committed approved plan is not planning, whatever the working tree says', async (t) => {
  const f = await fixture(t);
  const committed = commit(f.primary, plan('approved'));
  write(path.join(f.primary, 'docs/plans', SLUG, 'PLAN.md'), doc('planning'));
  const started = await f.start('attempt-2', committed);
  assert.equal(started.status, 409, JSON.stringify(started.body));
  assert.match(JSON.stringify(started.body), /approved/);
});

async function until(check, message) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.fail(message);
}

test('a lost multi-repo rename reply settles before an automatic lead switch starts', async t => {
  const f = await fixture(t, { naming: true });
  t.after(() => f.hub.close());
  f.machine.sessions[LEAD].status = 'ready';
  f.machine.sessions[LEAD].ready_at = new Date().toISOString();
  const original = `wc/${THREAD}`, named = `wc/switch-after-rename/${THREAD}`;
  const account = 'claude-two';
  await require('../app/settings.js').update(f.hub, config => {
    config.accounts.push({ id: account, provider: 'claude', name: 'Claude two', plan: 'unknown', weight: 1 });
  });
  await f.hub.updateThread(THREAD, thread => {
    thread.provider = 'claude'; thread.cli = 'claude';
    Object.assign(thread.sessions[0], { provider: 'claude', account, status: 'ready', turn_ended: true,
      pane_generation: 1, session_instance: 'lead-instance', _lead_input_enrollment: { state: 'committed', id: 'enrollment' } });
  });
  const events = [], replies = [];
  const call = f.hub.call.bind(f.hub);
  f.hub.call = async (machine, route, method, body, ...rest) => {
    if (route === '/v1/thread-branch') {
      events.push({ route, body });
      const reply = await call(machine, route, method, body, ...rest);
      replies.push(reply);
      if (replies.length === 1) throw new Error('reply lost');
      return reply;
    }
    if (route === '/v1/sessions' && method === 'POST') events.push({ route, body: structuredClone(body) });
    if (route === '/v1/status') return { version: f.hub.codeVersion, lead_succession: 1, lead_input_protocol: 1,
      claude: { installed: true, logged_in: true }, accounts: [{ id: account, cli: 'claude', logged_in: true }, { id: 'default-claude', cli: 'claude', logged_in: true }] };
    if (route === `/v1/lead-input/${LEAD}` && method === 'GET') return { protocol: 1, enrolled: true, enrollment_id: 'enrollment', account,
      pane_generation: 1, session_instance: 'lead-instance', turn_id: null, idle_boundary: 'idle' };
    return call(machine, route, method, body, ...rest);
  };
  assert.equal((await f.hub.thread(THREAD)).branch, original);
  assert.equal((await f.hub.thread(THREAD))._succession, undefined);
  await f.hub.acceptCard({ thread_id: THREAD, session: LEAD, kind: 'title', title: 'Switch after rename' });
  await until(() => replies.length, 'rename reply missing');
  await until(async () => (await f.hub.thread(THREAD)).branch_unsure, 'lost reply not saved');
  assert.deepEqual(replies[0], { result: 'named', branch: named }, JSON.stringify(replies[0]));
  assert.equal((await f.hub.thread(THREAD)).branch, original);
  for (const checkout of [f.primary, f.second]) assert.equal(git(checkout, 'branch', '--show-current'), named);
  await require('../app/usage.js').record(f.hub, { account, provider: 'claude', at: new Date().toISOString(),
    week: { used: 98, resets_at: new Date(Date.now() + 3600000).toISOString() } });
  await f.hub.updateThread(THREAD, thread => {
    const queue = [{ id: 'queued', text: 'Continue', source: 'user' }];
    thread.sessions[0].queue = queue; thread.queues[LEAD] = queue;
  });
  await f.hub.retryQueues();
  const start = await until(() => events.find(event => event.route === '/v1/sessions'), `candidate start missing; replies: ${JSON.stringify(replies)}`);
  assert.equal((await f.hub.thread(THREAD)).branch, named);
  assert.equal(replies[1]?.result, 'named');
  assert.ok(events.findIndex((event, i) => event.route === '/v1/thread-branch' && i > 0) < events.indexOf(start));
  assert.equal(start.body.branch, named);
  assert.equal(start.body.worktree, f.lead.worktree);
  const candidate = await until(() => f.machine.sessions[start.body.name], 'candidate missing from machine');
  assert.equal(candidate.branch, named);
  assert.equal(candidate.worktree, f.lead.worktree);
  for (const repo of Object.values(candidate.repos)) assert.equal(repo.branch, named);
  for (const checkout of [f.primary, f.second]) assert.equal(git(checkout, 'branch', '--show-current'), named);
});
