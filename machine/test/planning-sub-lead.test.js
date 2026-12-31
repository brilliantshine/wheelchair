'use strict';
// The real machine service over HTTP with real git; tmux, systemd-run and the CLI are stand-ins.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { MachineService } = require('../service');
const { makeTempSync } = require('../../test-support/run-dir');
const { closeHttpServer } = require('../../test-support/http-teardown');

const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const HUB = { 'x-wheelchair-machine-secret': 'correct-secret' };
const THREAD = '123456789abc';
const SLUG = 'a-plan';
const NAME = `wc-${THREAD}-sub-lead`;
const PROTOCOL = path.join(__dirname, '../../protocol/app');

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (file, body, mode) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body, { mode }); };
const doc = status => `---\nstatus: ${status}\n---\n\n# Document\n`;
const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const worktreesOf = repo => git(repo, 'worktree', 'list', '--porcelain').split('\n').filter(line => line.startsWith('worktree ')).map(line => line.slice(9));

async function until(check, what) {
  const deadline = Date.now() + 10_000;
  while (!check()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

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

const planFiles = (idea = 'confirmed', plan = 'planning') => ({
  [`docs/plans/${SLUG}/IDEA.md`]: doc(idea),
  [`docs/plans/${SLUG}/MAP.md`]: '# Map\n',
  [`docs/plans/${SLUG}/PLAN.md`]: doc(plan),
});

async function fixture(t, { multi = false, native = false } = {}) {
  const root = makeTempSync('planning-'), state = path.join(root, 'state'), bin = path.join(root, 'bin');
  const live = path.join(root, 'live'), log = path.join(root, 'tmux.log'), hold = path.join(root, 'hold'), broken = path.join(root, 'broken');
  fs.mkdirSync(live, { recursive: true });
  write(path.join(bin, 'tmux'), `#!/bin/sh
echo "$*" >> '${log}'
command=$1; shift
target=
while [ $# -gt 0 ]; do case "$1" in -s|-t) target=\${2#=}; shift ;; esac; shift; done
case $command in
  new-session)
    i=0; while [ -e '${hold}' ] && [ $i -lt 200 ]; do sleep 0.05; i=$((i+1)); done
    [ -e '${broken}' ] && { echo 'tmux is broken' >&2; exit 1; }
    : > '${live}'/"$target" ;;
  kill-session) rm -f '${live}'/"\${target%:}" ;;
  list-sessions) ls '${live}' ;;
esac
`, 0o755);
  write(path.join(bin, 'systemd-run'), '#!/bin/sh\nexit 1\n', 0o755);
  write(path.join(bin, 'systemctl'), '#!/bin/sh\nexit 0\n', 0o755);
  write(path.join(bin, 'claude'), '#!/bin/sh\necho "2.9.0 (Claude Code)"\n', 0o755);
  if (native) require('../../test-support/native-planning')(t, bin);
  const prior = { PATH: process.env.PATH, HOME: process.env.HOME };
  process.env.PATH = `${bin}:${prior.PATH}`; process.env.HOME = path.join(root, 'home'); fs.mkdirSync(process.env.HOME);

  const relayed = [];
  const hub = http.createServer((request, response) => {
    let body = '';
    request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      relayed.push({ path: request.url, body: JSON.parse(body || '{}') });
      response.writeHead(200, { 'content-type': 'application/json' }); response.end('{"ok":true}');
    });
  });
  await listen(hub);
  write(path.join(root, 'secret'), 'correct-secret\n', 0o600);
  write(path.join(state, 'machine.json'), JSON.stringify({ ...(native ? {} : { agent_transport: 'terminal' }), secret_file: path.join(root, 'secret'), host: '127.0.0.1', port: 0, hub_url: `http://127.0.0.1:${hub.address().port}` }));

  const f = { root, state, live, log, hold, broken, relayed };
  const boot = async () => {
    f.machine = new MachineService({ win: noWsl, stateDir: state, host: '127.0.0.1', port: 0, ...(native ? { nativePilotProject: path.join(root, 'a'), nativePilotChildren: true, nativePilotPlanning: true } : {}) });
    await f.machine.listen();
    f.base = `http://127.0.0.1:${f.machine.server.address().port}`;
  };
  const down = async () => {
    fs.rmSync(hold, { force: true });
    await closeHttpServer(f.machine.server);
    while (f.machine.startingNames.size) await Promise.allSettled([...f.machine.startingNames.values()]);
  };
  f.restart = async () => { await down(); await boot(); };
  t.after(async () => { try { await down(); await closeHttpServer(hub); } finally { Object.assign(process.env, prior); } });
  await boot();

  f.call = async (method, url, body, headers = HUB) => {
    const response = await fetch(`${f.base}${url}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  f.a = repository(root, 'a');
  if (multi) {
    f.b = repository(root, 'b');
    f.multi = { id: 'm', primary: 'a', repos: [{ alias: 'a', path: f.a }, { alias: 'b', path: f.b }] };
  }
  f.project = { project: multi ? 'multi:m' : 'a', project_dir: f.a, ...(multi ? { multi_repo: f.multi } : {}) };
  if (native) {
    Object.assign(f.machine.options, { nativePilotProject: f.a, nativePilotChildren: true, nativePilotPlanning: true });
    f.machine.config.port = f.machine.server.address().port;
    t.after(async () => {
      const deadline = Date.now() + 5000;
      while (!await f.machine.nativeOwners.stopThread(THREAD)) {
        assert.ok(Date.now() < deadline);
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    });
  }
  const lead = await f.call('POST', '/v1/sessions', { name: `wc-${THREAD}-lead`, role: 'lead', ...(native ? { cli: 'codex', model: 'fixture' } : { cli: 'claude' }), thread_id: THREAD, token: 'lead-token', ...f.project });
  assert.equal(lead.status, 201, JSON.stringify(lead.body));
  f.lead = lead.body;
  f.primary = multi ? f.lead.primary_worktree : f.lead.worktree;
  f.second = multi ? path.join(f.lead.worktree, 'b') : null;
  f.admit = (input_commit, extra = {}) => f.call('POST', '/v1/planning-input', { thread_id: THREAD, worktree: f.lead.worktree, ...(multi ? { multi_repo: f.multi } : {}), input_commit, plan_slug: SLUG, ...extra });
  f.input = (admitted, extra = {}) => ({ name: NAME, role: 'sub-lead', cli: 'claude', thread_id: THREAD, token: 'draft-token', attempt_id: 'draft-1', purpose: 'planning', ...admitted, ...f.project, ...extra });
  f.start = body => f.call('POST', '/v1/sessions', body);
  f.cancel = (attempt = 'draft-1', name = NAME) => f.call('DELETE', `/v1/sessions/${name}?thread_id=${THREAD}&attempt_id=${attempt}`);
  f.checkout = multi ? path.join(state, 'workspaces', `${THREAD}-${NAME}`) : path.join(state, 'worktrees', 'a', NAME);
  f.record = path.join(state, 'planning', `${NAME}.json`);
  f.launches = () => fs.readFileSync(log, 'utf8').split('\n').filter(line => line.startsWith(`new-session -d -s ${NAME} `)).length;
  f.assertGone = () => {
    assert.equal(fs.existsSync(f.checkout), false, 'the disposable checkout remains');
    assert.equal(fs.existsSync(f.record), false, 'the checkout record remains');
    for (const repo of [f.a, f.b].filter(Boolean)) assert.ok(!worktreesOf(repo).some(dir => dir.startsWith(f.checkout)), `${repo} still registers the checkout`);
    assert.equal(fs.existsSync(path.join(live, NAME)), false, 'the pane remains');
  };
  return f;
}

test('planning input admits only a confirmed, saved plan of this thread', async t => {
  const f = await fixture(t);
  const bad = async (sha, extra, pattern) => {
    const result = await f.admit(sha, extra);
    assert.ok([400, 409].includes(result.status), `${result.status} ${JSON.stringify(result.body)}`);
    assert.match(result.body.error, pattern);
  };
  const noMap = commit(f.primary, { [`docs/plans/${SLUG}/IDEA.md`]: doc('confirmed'), [`docs/plans/${SLUG}/PLAN.md`]: doc('planning') });
  await bad(noMap, {}, /MAP\.md is not saved/);
  await bad(commit(f.primary, planFiles('draft')), {}, /IDEA\.md is not confirmed/);
  for (const status of ['approved', 'implementing']) await bad(commit(f.primary, planFiles('confirmed', status)), {}, /PLAN\.md status/);
  const saved = commit(f.primary, planFiles('confirmed', 'ready-for-review'));
  await bad(saved.slice(0, 12), {}, /full commit id/);
  await bad('0'.repeat(40), {}, /not a saved commit/);
  const elsewhere = git(f.primary, '-c', 'user.name=T', '-c', 'user.email=t@e.test', 'commit-tree', `${saved}^{tree}`, '-m', 'loose');
  await bad(elsewhere, {}, /not a saved commit/);
  await bad(saved, { worktree: f.a }, /not this thread's checkout/);
  await bad(saved, { thread_id: 'ffffffffffff' }, /not this thread's checkout/);
  assert.equal((await f.call('POST', '/v1/planning-input', {}, {})).status, 401);
  assert.equal((await f.call('POST', '/v1/planning-input', {}, { 'x-wheelchair-session-token': 'lead-token' })).status, 401);
  assert.deepEqual((await f.admit(saved)).body, { input_commit: saved, input_members: {} });
});

test('a single-repo drafter starts detached at the input, may only report, and leaves nothing behind', async t => {
  const f = await fixture(t);
  const saved = commit(f.primary, planFiles());
  const admitted = (await f.admit(saved)).body;
  commit(f.primary, { later: 'moved on\n' });
  write(path.join(f.primary, `docs/plans/${SLUG}/PLAN.md`), 'half-written\n');

  const input = f.input(admitted, { role_layers: 'The user template.', role_prompt: 'An override.' });
  const started = await f.start(input);
  assert.equal(started.status, 201, JSON.stringify(started.body));
  assert.equal(started.body.worktree, f.checkout);
  assert.equal(started.body.branch, null);
  assert.equal(started.body.purpose, 'planning');
  assert.equal(started.body.input_commit, saved);
  assert.equal(git(f.checkout, 'rev-parse', 'HEAD'), saved);
  assert.equal(git(f.checkout, 'branch', '--show-current'), '');
  assert.equal(fs.readFileSync(path.join(f.checkout, `docs/plans/${SLUG}/PLAN.md`), 'utf8'), doc('planning'));

  const prompt = fs.readFileSync(path.join(f.state, 'prompts', `${NAME}.md`), 'utf8');
  assert.ok(prompt.startsWith('Role: sub-lead\n'));
  assert.ok(prompt.includes(fs.readFileSync(path.join(PROTOCOL, 'planning-sub-lead.md'), 'utf8').trimEnd()));
  assert.ok(prompt.includes(`Your snapshot is pinned at commit ${saved}.`));
  assert.ok(prompt.includes('The user template.'));
  assert.ok(!prompt.includes('An override.'));
  const buildTitle = fs.readFileSync(path.join(PROTOCOL, 'sub-lead.md'), 'utf8').split('\n')[0];
  assert.ok(!prompt.split('\n').includes(buildTitle), 'the build rules reached the drafter');

  const listed = (await f.call('GET', '/v1/sessions')).body.find(session => session.name === NAME);
  assert.deepEqual([listed.purpose, listed.input_commit, listed.input_members, listed.attempt_id], ['planning', saved, {}, 'draft-1']);

  const agent = (url, body) => f.call('POST', url, body, { 'x-wheelchair-session-token': 'draft-token' });
  for (const url of ['/v1/agent/git', '/v1/agent/win', '/v1/agent/screen', '/v1/agent/board', '/v1/agent/package', '/v1/agent/assistant', '/v1/agent/gallery']) {
    assert.equal((await agent(url, { operation: 'commit', paths: ['x'], message: 'm' })).status, 403, url);
  }
  for (const action of ['start', 'stop', 'planning-result']) assert.equal((await agent('/v1/agent/session', { action })).status, 403, action);
  for (const card of [
    { kind: 'progress', stage: 'build', done: 0, total: 1 },
    { kind: 'message', to: `wc-${THREAD}-lead`, text: 'hi' },
    { kind: 'result', task: 'build', outcome: 'done', summary: 's' },
    { kind: 'result', task: 'planning', outcome: 'done', summary: 's', commit: saved },
    { kind: 'result', task: 'planning', outcome: 'done', summary: 's', commits: { a: saved } },
  ]) assert.equal((await agent('/v1/agent/cards', card)).status, 403, JSON.stringify(card));
  assert.deepEqual(f.relayed.filter(call => call.path !== '/api/machine/events'), [], 'a refused call reached the hub');

  assert.equal((await agent('/v1/agent/session', { action: 'list' })).status, 200);
  assert.equal((await agent('/v1/agent/cards', { kind: 'result', task: 'planning', outcome: 'done', summary: 's', report: 'draft' })).status, 200);
  const card = f.relayed.find(call => call.path === '/api/machine/cards').body;
  assert.deepEqual([card.session, card.thread_id, card.report], [NAME, THREAD, 'draft']);
  const lookup = await f.call('POST', '/v1/agent/session', { action: 'planning-result', id: 'r1' }, { 'x-wheelchair-session-token': 'lead-token' });
  assert.equal(lookup.status, 200);
  assert.deepEqual(f.relayed.at(-1), { path: '/api/machine/session', body: { action: 'planning-result', id: 'r1', calling_session: `wc-${THREAD}-lead` } });

  const replay = await f.start(input);
  assert.equal(replay.status, 201);
  assert.equal(replay.body.session_instance, started.body.session_instance);
  assert.equal(f.launches(), 1);
  for (const change of [{ token: 'other' }, { attempt_id: 'draft-2' }, { input_commit: git(f.primary, 'rev-parse', 'HEAD') }, { purpose: undefined }]) {
    assert.equal((await f.start({ ...input, ...change })).status, 409, JSON.stringify(change));
  }
  assert.equal((await f.cancel('draft-2')).status, 409);
  assert.ok(fs.existsSync(f.checkout), 'a mismatched cancel removed the checkout');

  write(path.join(f.checkout, 'scratch'), 'drafting notes\n');
  assert.deepEqual((await f.cancel()).body, { ok: true, state: 'retired' });
  f.assertGone();
  assert.deepEqual((await f.cancel()).body, { ok: true, state: 'retired' });
  const again = await f.start(input);
  assert.equal(again.status, 409);
  assert.match(again.body.error, /retired/);
  await f.restart();
  assert.equal((await f.start(input)).status, 409, 'the retirement did not survive a restart');
});

test('cancelling a start in flight retires it, and a replay joins it', async t => {
  const f = await fixture(t);
  const admitted = (await f.admit(commit(f.primary, planFiles()))).body;
  write(f.hold, '');
  const first = f.start(f.input(admitted));
  await until(() => fs.readFileSync(f.log, 'utf8').includes(`-s ${NAME} `), 'the held launch');
  const joined = f.start(f.input(admitted));
  assert.equal((await f.start(f.input(admitted, { token: 'other' }))).status, 409);
  const cancel = await f.cancel();
  assert.equal(cancel.status, 202);
  assert.deepEqual(cancel.body, { pending: true, state: 'starting' });
  fs.rmSync(f.hold);
  for (const result of await Promise.all([first, joined])) {
    assert.equal(result.status, 409, JSON.stringify(result.body));
    assert.match(result.body.error, /retired/);
  }
  assert.equal(f.launches(), 1);
  assert.equal((await f.cancel()).status, 200);
  f.assertGone();

  // A cancel that outruns its start still refuses it.
  assert.equal((await f.cancel('draft-9', `${NAME}-2`)).status, 200);
  assert.equal((await f.start(f.input(admitted, { name: `${NAME}-2`, attempt_id: 'draft-9' }))).status, 409);
});

test('a plain stop, a failed launch and an interrupted start all clean up', async t => {
  const f = await fixture(t);
  const admitted = (await f.admit(commit(f.primary, planFiles()))).body;

  write(f.broken, '');
  const failed = await f.start(f.input(admitted));
  assert.ok(failed.status >= 400, JSON.stringify(failed.body));
  f.assertGone();
  fs.rmSync(f.broken);
  assert.equal((await f.start(f.input(admitted))).status, 201, 'a failed launch can be repeated');
  assert.equal((await f.call('DELETE', `/v1/sessions/${NAME}`)).status, 200);
  f.assertGone();

  // The service lost its record of a drafter whose pane and checkout survived it.
  const name = `${NAME}-2`, checkout = path.join(f.state, 'worktrees', 'a', name);
  const input = f.input(admitted, { name, attempt_id: 'draft-2' });
  assert.equal((await f.start(input)).status, 201);
  delete f.machine.sessions[name];
  await f.machine.persistSessions();
  await f.restart();
  assert.equal(fs.existsSync(path.join(f.live, name)), false, 'the unrecorded pane was adopted');
  assert.equal(f.machine.sessions[name], undefined);
  const repeated = await f.start(input);
  assert.equal(repeated.status, 201, JSON.stringify(repeated.body));
  assert.equal(git(checkout, 'rev-parse', 'HEAD'), admitted.input_commit);
});

test('a multi-repo drafter pins every repository at the admitted revisions', async t => {
  const f = await fixture(t, { multi: true });
  const saved = commit(f.primary, planFiles());
  const second = commit(f.second, { member: 'admitted\n' });
  assert.equal((await f.admit(saved, { multi_repo: undefined })).status, 409);
  const admitted = (await f.admit(saved)).body;
  assert.deepEqual(admitted, { input_commit: saved, input_members: { a: saved, b: second } });
  commit(f.primary, { later: 'a\n' });
  commit(f.second, { member: 'moved on\n' });

  for (const input_members of [{ a: saved }, { a: second, b: second }, {}]) {
    assert.equal((await f.start(f.input(admitted, { input_members }))).status, 400, JSON.stringify(input_members));
  }
  // The second member cannot be checked out after the first one was.
  const partial = await f.start(f.input(admitted, { input_members: { a: saved, b: '0'.repeat(40) } }));
  assert.ok(partial.status >= 400, JSON.stringify(partial.body));
  f.assertGone();

  const started = await f.start(f.input(admitted));
  assert.equal(started.status, 201, JSON.stringify(started.body));
  assert.equal(started.body.worktree, f.checkout);
  assert.equal(started.body.primary_worktree, path.join(f.checkout, 'a'));
  assert.equal(started.body.branch, null);
  for (const [alias, sha] of Object.entries(admitted.input_members)) {
    assert.equal(git(path.join(f.checkout, alias), 'rev-parse', 'HEAD'), sha);
    assert.equal(git(path.join(f.checkout, alias), 'branch', '--show-current'), '');
    assert.equal(started.body.repos[alias].branch, null);
  }
  const prompt = fs.readFileSync(path.join(f.state, 'prompts', `${NAME}.md`), 'utf8');
  assert.ok(prompt.includes(`a at ${saved}, b at ${second}`));
  // An account switch rebuilds the workspace from the session record: it stays detached and pinned.
  const rebuilt = await f.machine.createMultiWorktree({ ...f.machine.sessions[NAME] }, NAME);
  assert.deepEqual([rebuilt.repos.a.branch, rebuilt.repos.b.branch], [null, null]);
  assert.equal(git(path.join(f.checkout, 'b'), 'rev-parse', 'HEAD'), second);
  write(path.join(f.checkout, 'b', 'scratch'), 'notes\n');
  assert.equal((await f.cancel()).status, 200);
  f.assertGone();
});

test('archiving settles a start in flight and refuses later ones', async t => {
  const f = await fixture(t);
  const admitted = (await f.admit(commit(f.primary, planFiles()))).body;
  write(f.hold, '');
  const first = f.start(f.input(admitted));
  await until(() => fs.readFileSync(f.log, 'utf8').includes(`-s ${NAME} `), 'the held launch');
  const pending = await f.call('POST', '/v1/archive', { thread_id: THREAD });
  assert.deepEqual(pending.body, { pending: true, pending_sessions: [NAME] });
  fs.rmSync(f.hold);
  assert.equal((await first).status, 409);
  const archived = await f.call('POST', '/v1/archive', { thread_id: THREAD });
  assert.equal(archived.status, 200, JSON.stringify(archived.body));
  assert.deepEqual(archived.body.kept, []);
  f.assertGone();
  const late = await f.start(f.input(admitted, { name: `${NAME}-2`, attempt_id: 'draft-2' }));
  assert.equal(late.status, 409);
});
test('a confirmed Archive retires a draft start in flight, removes its disposable checkout and refuses later ones', async t => {
  const f = await fixture(t);
  f.machine.archiveConfirmed.drainWaitMs = 20;
  const admitted = (await f.admit(commit(f.primary, planFiles()))).body;
  write(f.hold, '');
  const first = f.start(f.input(admitted));
  await until(() => fs.readFileSync(f.log, 'utf8').includes(`-s ${NAME} `), 'the held launch');
  const confirm = step => f.call('POST', '/v1/archive-confirmed', { thread_id: THREAD, operation_id: 'op', incarnation: 'inc', step });
  const pending = await confirm('stop');
  assert.equal(pending.status, 202); assert.equal(pending.body.stopped, false);
  assert.ok(pending.body.pending.some(p => p.code === 'planning_draft' && p.location === NAME), JSON.stringify(pending.body));
  fs.rmSync(f.hold);
  assert.equal((await first).status, 409);
  await until(() => !f.machine.startingNames.size, 'the start to unwind');
  let receipt = await confirm('stop'); assert.equal(receipt.body.stopped, true, JSON.stringify(receipt.body));
  f.assertGone();
  // The lead's own checkout is custody released only by the second step; the draft never counts as one.
  const done = await confirm('preserve'); assert.equal(done.status, 200, JSON.stringify(done.body)); assert.deepEqual(done.body.worktrees.map(w => w.worktree), [f.lead.worktree]);
  const late = await f.start(f.input(admitted, { name: `${NAME}-2`, attempt_id: 'draft-2' })); assert.equal(late.status, 409);
});

test('native drafter reports against a pinned checkout and retires after machine restart', async t => {
  const f = await fixture(t, { native: true });
  assert.equal(f.lead.transport, 'native');
  const saved = commit(f.primary, planFiles());
  const admitted = (await f.admit(saved)).body;
  const input = f.input(admitted, { cli: 'codex', model: 'fixture', started_by: f.lead.name });
  const started = await f.start(input);
  assert.equal(started.status, 201, JSON.stringify(started.body));
  assert.equal(started.body.transport, 'native');
  assert.equal(git(f.checkout, 'rev-parse', 'HEAD'), saved);
  const cards = () => f.relayed.filter(row => row.path === '/api/machine/cards');
  await until(() => cards().length, 'native planning result');
  assert.equal(cards()[0].body.task, 'planning');
  assert.equal(cards()[0].body.report, 'Synthetic draft');
  assert.equal(cards()[0].body.session, NAME);
  assert.equal(f.launches(), 0);
  await f.restart();
  assert.equal((await f.cancel('wrong')).status, 409);
  assert.equal(await f.machine.removePlanningCheckout(NAME), false);
  const owner = f.machine.nativeOwners.owners.get(NAME);
  const socket = owner.socket;
  owner.socket += '-offline';
  assert.equal((await f.cancel()).status, 202);
  assert.ok(fs.existsSync(f.checkout));
  owner.socket = socket;
  let response;
  for (let i = 0; i < 60; i++) {
    response = await f.cancel();
    if (response.status !== 202) break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(cards().length, 1);
  assert.equal((await f.start(input)).status, 409);
  f.assertGone();
});

test('native lead card profiles retain Linear only for issue-capable modes', async t => {
  const native = require('../lib/native/tools');
  const { Journal } = require('../lib/native/journal');
  const { makeTempSync } = require('../../test-support/run-dir');
  let answer = { sessions: [], linear: { needs: ['summary'] } };
  t.mock.method(global, 'fetch', async () => Response.json(answer));
  for (const mode of ['lead', 'planning-lead', 'lead-docs', 'planning-lead-docs', 'build-lead']) {
    const journal = new Journal(makeTempSync('native-linear-'), { version: 1, name: 'wc-linear', instance: mode, generation: 1 });
    t.after(() => journal.close());
    const call = native.create({ agentTools: mode, env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } }, journal, new AbortController().signal);
    const list = JSON.parse(await call('turn', 'list', 'wheelchair_session_list', {}));
    if (mode === 'build-lead') assert.equal(Object.hasOwn(list, 'linear'), false);
    else assert.deepEqual(list.linear, answer.linear, mode);
    if (mode === 'lead') {
      answer = { ok: true, linear: 'saved', extra: 'private' };
      assert.deepEqual(JSON.parse(await call('turn', 'issue', 'wheelchair_card', { kind: 'issue', payload: { summary: 'Work' } })), { ok: true, linear: 'saved' });
      answer = { sessions: [], linear: { needs: ['summary'] } };
    }
  }
});
