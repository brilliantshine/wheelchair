'use strict';
// A remote single-repo thread with no origin plans and approves from its committed plan:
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

async function fixture(t) {
  const root = makeTempSync('planning-remote-single-'), state = path.join(root, 'machine-state'), hubState = path.join(root, 'hub-state'), bin = path.join(root, 'bin');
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
  write(path.join(bin, 'claude'), '#!/bin/sh\ncase "$1" in auth) echo \'{"loggedIn":true}\' ;; *) echo "2.9.0 (Claude Code)" ;; esac\n', 0o755);
  const prior = { PATH: process.env.PATH, HOME: process.env.HOME };
  process.env.PATH = `${bin}:${prior.PATH}`; process.env.HOME = path.join(root, 'home'); fs.mkdirSync(process.env.HOME);
  const hubPort = await freePort();
  write(path.join(root, 'secret'), `${SECRET}\n`, 0o600);
  write(path.join(state, 'machine.json'), JSON.stringify({ secret_file: path.join(root, 'secret'), host: '127.0.0.1', port: 0, hub_url: `http://127.0.0.1:${hubPort}` }));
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
  f.a = repository(root, 'a');
  const lead = await f.call('POST', '/v1/sessions', { name: LEAD, role: 'lead', cli: 'claude', thread_id: THREAD, token: 'lead-token', project: f.a, project_dir: f.a });
  assert.equal(lead.status, 201, JSON.stringify(lead.body));
  f.lead = lead.body; f.primary = lead.body.worktree;
  // The lead's checkout exists; now the project has no origin at all.
  git(f.a, 'remote', 'remove', 'origin');

  // The hub thread: on a machine the hub treats as remote, started from the multi-repo project.
  const hub = new Hub({ stateDir: hubState }); await hub.state.init(); f.hub = hub;
  await hub.save({
    id: THREAD, local_run_id: 'run-1', project: f.a, machine: 'far', cli: 'claude', default_branch: 'main', worktree: f.primary,
    stub: false, verification: null, context: '', sessions: [{ name: LEAD, role: 'lead', cli: 'claude', status: 'idle', live: true, ready: true, queue: [], token: 'lead-token', created_at: new Date().toISOString() }],
    cards: [], asides: [], pinned: {}, queues: {}, sent: [], archived: false, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  });
  const entry = { address: '127.0.0.1', secret: SECRET };
  write(path.join(hubState, 'machines.json'), JSON.stringify({ hub: { ...entry, name: 'hub', port: await freePort() }, far: { ...entry, name: 'far', port: machine.server.address().port } }));
  server = await startServer({ stateDir: hubState, port: hubPort, env: { WHEELCHAIR_AGY: '' } });
  f.start = async (attempt, input_commit) => {
    const url = new URL(`${server.url}/api/machine/session`);
    const { response, text } = await fetchTextWithTimeout(url, {
      method: 'POST', headers: { 'x-wheelchair-machine-secret': SECRET, 'content-type': 'application/json' },
      body: JSON.stringify({ calling_session: LEAD, action: 'start', role: 'sub-lead', purpose: 'planning', input_commit, attempt_id: attempt, brief: 'Draft it.', title: 'Draft' }),
    }, 15_000);
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  f.token = server.token;
  f.api = async (method, url, body) => {
    const response = await fetchTextWithTimeout(new URL(`${server.url}/api${url}${method === 'GET' ? `?token=${server.token}` : ''}`), {
      method, headers: { 'x-graph-token': server.token, origin: new URL(server.url).origin, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
    }, 15_000);
    return { status: response.response.status, body: response.text ? JSON.parse(response.text) : null };
  };
  f.machineApi = async (url, body) => {
    const { response, text } = await fetchTextWithTimeout(new URL(`${server.url}/api/machine${url}`), {
      method: 'POST', headers: { 'x-wheelchair-machine-secret': SECRET, 'content-type': 'application/json' }, body: JSON.stringify(body),
    }, 15_000);
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  return f;
}


// A planning assignment on the committed plan, run on the real machine and then retired.
async function delegate(f, committed) {
  const started = await f.start('attempt-1', committed);
  assert.equal(started.status, 200, JSON.stringify(started.body));
  assert.equal(started.body.session.purpose, 'planning', JSON.stringify(started.body));
  const name = started.body.session.name;
  const reserved = (await f.hub.thread(THREAD)).sessions.find((item) => item.name === name);
  assert.equal(reserved.planning.input_commit, committed);
  const drafter = await f.call('POST', '/v1/sessions', {
    name, role: 'sub-lead', cli: 'claude', thread_id: THREAD, token: 'draft-token', attempt_id: 'attempt-1', purpose: 'planning',
    input_commit: committed, plan_slug: SLUG, project: f.a, project_dir: f.a,
  });
  assert.equal(drafter.status, 201, JSON.stringify(drafter.body));
  assert.equal(git(drafter.body.worktree, 'rev-parse', 'HEAD'), committed);
  const stopped = await f.machineApi('/session', { calling_session: LEAD, action: 'stop', name });
  assert.equal(stopped.status, 200, JSON.stringify(stopped.body));

}

test('a remote single checkout with no origin plans, accepts a committed plan and binds the approval to it', async (t) => {
  const f = await fixture(t);
  assert.equal(git(f.primary, 'remote'), '', 'the checkout has no origin');
  assert.throws(() => git(f.primary, 'remote', 'get-url', 'origin'));
  const committed = commit(f.primary, plan('planning'));
  await delegate(f, committed);
  // The plan is committed approved: the approval card binds to that committed revision.
  const approved = commit(f.primary, plan('approved'));
  const posted = await f.machineApi('/cards', { thread_id: THREAD, session: LEAD, kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
  assert.equal(posted.status, 202, JSON.stringify(posted.body));
  assert.equal((await f.hub.thread(THREAD)).cards.find((item) => item.id === posted.body.id)._plan_revision, git(f.primary, 'log', '-1', '--format=%H', '--', `docs/plans/${SLUG}/PLAN.md`));
  const press = await f.api('POST', `/threads/${THREAD}/cards/${posted.body.id}/press`, { action: 'start-building' });
  assert.equal(press.status, 202, JSON.stringify(press.body));
  assert.equal(press.body.queued, true, JSON.stringify(press.body));
  assert.equal(git(f.primary, 'rev-parse', 'HEAD'), approved);
  assert.equal(git(f.primary, 'remote'), '');
});

test('a PLAN change after the approval card on a remote single checkout refuses the press', async (t) => {
  const f = await fixture(t);
  await delegate(f, commit(f.primary, plan('planning')));
  commit(f.primary, plan('approved'));
  const posted = await f.machineApi('/cards', { thread_id: THREAD, session: LEAD, kind: 'approval', objections: [], ready: { ok: true, missing: [] } });
  assert.equal(posted.status, 202, JSON.stringify(posted.body));
  commit(f.primary, { [`docs/plans/${SLUG}/PLAN.md`]: `${doc('approved')}\nchanged\n` });
  const press = await f.api('POST', `/threads/${THREAD}/cards/${posted.body.id}/press`, { action: 'start-building' });
  assert.equal(press.status, 409, JSON.stringify(press.body));
  assert.match(JSON.stringify(press.body), /changed after this approval/);
});
