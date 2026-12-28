'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { makeTempSync } = require('../../test-support/run-dir');
const { MachineService } = require('../service');

function git(dir, ...args) { return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); }
function repo(root, name) {
  const bare = path.join(root, `${name}.git`), copy = path.join(root, name);
  execFileSync('git', ['init', '--bare', '--initial-branch=main', bare], { stdio: 'ignore' });
  execFileSync('git', ['clone', bare, copy], { stdio: 'ignore' });
  git(copy, 'config', 'user.name', 'Test'); git(copy, 'config', 'user.email', 'test@example.com');
  fs.writeFileSync(path.join(copy, 'readme'), 'base\n'); git(copy, 'add', 'readme'); git(copy, 'commit', '-m', 'base'); git(copy, 'push', 'origin', 'main');
  git(copy, 'remote', 'set-url', 'origin', `https://github.com/example/${name}.git`);
  git(copy, 'config', `url.file://${bare}.insteadOf`, `https://github.com/example/${name}.git`);
  return copy;
}
async function fixture() {
  const root = makeTempSync('multi-workspace-'), a = repo(root, 'a'), b = repo(root, 'b');
  const machine = new MachineService({ stateDir: path.join(root, 'state'), win: { procRoot: root, etcRoot: root, runRoot: root } });
  machine.config.agent_transport = 'terminal';
  machine.authorize = async (req, kind) => kind === 'agent' ? Object.values(machine.sessions).find(s => s.token === req.headers['x-wheelchair-session-token']) : null;
  machine.versionGate = async () => null; machine.checkReady = async () => {}; machine.prepareLaunch = async (input, session, adapter) => ({ commandText: JSON.stringify(machine.launchEnv(session, adapter, null)), windowsTools: false });
  machine.tmux = () => ({ ok: true, stdout: '' }); machine.liveTmux = () => new Set(); machine.emitEvent = async () => {};
  machine.screens.killThread = () => {}; 
  machine.screens.stopArchivedThread = async () => {};
  const bin = path.join(root, 'bin'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'systemd-run'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'tmux'), '#!/bin/sh\nexit ${MULTI_TMUX_EXIT:-0}\n', { mode: 0o755 });
  const oldPath = process.env.PATH; process.env.PATH = `${bin}:${oldPath}`;
  const server = http.createServer((req, res) => machine.handle(req, res)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const call = async (url, body, token) => { const res = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-wheelchair-session-token': token } : {}) }, body: JSON.stringify(body) }); return { status: res.status, body: await res.json() }; };
  const multi = { id: 'm', primary: 'a', repos: [{ alias: 'a', path: a }, { alias: 'b', path: b }] };
  const start = (role, name, extra = {}) => call('/v1/sessions', { name, role, cli: 'claude', thread_id: '123456789abc', token: name, project: 'multi:m', project_dir: a, multi_repo: multi, ...extra });
  return { root, a, b, machine, call, multi, start, port: server.address().port, close: async () => { await new Promise(resolve => server.close(resolve)); process.env.PATH = oldPath; } };
}

test('multi-repo validation, scan and changed-repo HTTP routes', async () => {
  const f = await fixture();
  try {
    const validate = repos => f.call('/v1/projects/validate-multi', { repos });
    let result = await validate(f.multi.repos); assert.equal(result.status, 200); assert.equal(result.body.repos[0].origin_slug, 'example/a');
    assert.equal((await validate([{ path: f.a }, { path: f.a }])).status, 400);
    git(f.b, 'remote', 'set-url', 'origin', 'git@github.com:EXAMPLE/A.git'); assert.equal((await validate(f.multi.repos)).status, 400);
    git(f.b, 'remote', 'set-url', 'origin', 'https://example.org/x/y'); assert.equal((await validate(f.multi.repos)).status, 400);
    git(f.b, 'remote', 'set-url', 'origin', 'https://github.com/example/b.git');
    assert.equal((await validate([{ alias: '..', path: f.a }, { path: f.b }])).status, 400);
    assert.equal((await validate([{ alias: 'A', path: f.a }, { alias: 'a', path: f.b }])).status, 400);
    result = await f.call('/v1/projects/scan-folder', { folder: f.root }); assert.equal(result.status, 200); assert.deepEqual(result.body.repos.map(r => r.alias), ['a', 'b']);
    result = await f.call('/v1/threads/changed-repos', { worktree: f.root, repos: [{ alias: 'a', default_branch: 'main' }, { alias: 'b', default_branch: 'main' }] }); assert.equal(result.status, 200); assert.deepEqual(result.body.changed, []);
    git(f.a, 'switch', '-c', 'thread'); fs.writeFileSync(path.join(f.a, 'change'), 'x'); git(f.a, 'add', 'change'); git(f.a, 'commit', '-m', 'change');
    result = await f.call('/v1/threads/changed-repos', { worktree: f.root, repos: [{ alias: 'a', default_branch: 'main' }, { alias: 'b', default_branch: 'main' }] }); assert.deepEqual(result.body.changed, ['a']); assert.equal(result.body.repos.a.ahead, 1);
    git(f.a, 'update-ref', '-d', 'refs/remotes/origin/main');
    result = await f.call('/v1/threads/changed-repos', { worktree: f.root, repos: [{ alias: 'a', default_branch: 'main' }, { alias: 'b', default_branch: 'main' }] }); assert.deepEqual(result.body.changed, ['a']);
    result = await f.call('/v1/try', { project: 'multi:m', action: 'status', thread_id: '123456789abc' }); assert.equal(result.status, 422); assert.match(result.body.error, /Try is not supported/);
  } finally { await f.close(); }
});

test('workspace starts, rollback, adoption, git boundary, replacement and cleanup', async () => {
  const f = await fixture();
  try {
    const original = f.machine.prepareLaunch; f.machine.prepareLaunch = async () => { throw new Error('injected launch failure'); };
    let result = await f.start('lead', 'wc-test-lead'); assert.equal(result.status, 500);
    const workspace = path.join(f.root, 'state', 'workspaces', '123456789abc'); assert.equal(fs.existsSync(workspace), false);
    for (const dir of [f.a, f.b]) assert.throws(() => git(dir, 'show-ref', '--verify', 'refs/heads/wc/123456789abc'));
    f.machine.prepareLaunch = original; result = await f.start('lead', 'wc-test-lead'); assert.equal(result.status, 201, JSON.stringify(result.body));
    const lead = result.body; assert.equal(lead.worktree, workspace); assert.equal(lead.primary_worktree, path.join(workspace, 'a'));
    assert.equal(Object.fromEntries(f.machine.launchEnv(lead, { loginEnv: () => ({}) }, null)).WHEELCHAIR_PRIMARY_WORKTREE, lead.primary_worktree);
    assert.equal(Object.fromEntries(f.machine.launchEnv(lead, { loginEnv: () => ({}) }, null)).WHEELCHAIR_REPOS, Object.keys(lead.repos).join(','));
    result = await f.start('mapper', 'wc-test-mapper', { worktree: workspace, branch: 'wc/123456789abc' }); assert.equal(result.status, 201); assert.equal(result.body.repos.b.worktree, path.join(workspace, 'b'));
    result = await f.start('worker', 'wc-test-worker'); assert.equal(result.status, 201, JSON.stringify(result.body)); const worker = result.body;
    assert.equal(worker.branch, 'wc-123456789abc-w1');
    result = await f.start('verifier', 'wc-test-verifier'); assert.equal(result.status, 201); const verifier = result.body;
    assert.equal(git(verifier.repos.a.worktree, 'rev-parse', '--abbrev-ref', 'HEAD'), 'HEAD');
    const ag = (body, token = lead.name) => f.call('/v1/agent/git', body, token);
    assert.equal((await ag({ operation: 'fetch' })).status, 400); assert.equal((await ag({ operation: 'fetch', repo: 'unknown' })).status, 400);
    assert.equal((await ag({ operation: 'commit', repo: 'a', message: 'bad', paths: ['../b/readme'] })).status, 403);
    f.machine.sessions[worker.name].status = 'stopped';
    result = await f.start('worker', 'wc-test-worker-2', { worktree: worker.worktree, branch: worker.branch }); assert.equal(result.status, 201); const replacement = result.body;
    assert.equal(replacement.created_worktree, true); assert.equal(f.machine.sessions[worker.name].created_worktree, false);
    result = await f.start('sub-lead', 'wc-test-sub-lead', { worktree: workspace, branch: 'wc/123456789abc' }); assert.equal(result.status, 201);
    const w = replacement.repos.a.worktree; fs.writeFileSync(path.join(w, 'work'), 'x'); git(w, 'add', 'work'); git(w, 'commit', '-m', 'worker');
    f.machine.sessions[replacement.name].status = 'stopped';
    result = await ag({ operation: 'worktree-remove', repo: 'a', args: [replacement.name] }, 'wc-test-sub-lead'); assert.equal(result.status, 400);
    result = await ag({ operation: 'worktree-remove', args: [replacement.name] }, 'wc-test-sub-lead'); assert.equal(result.status, 400);
    git(lead.repos.a.worktree, 'merge', '--ff-only', replacement.branch);
    result = await ag({ operation: 'worktree-remove', args: [replacement.name] }, 'wc-test-sub-lead'); assert.equal(result.body.ok, true); assert.equal(fs.existsSync(replacement.worktree), false);
    await f.machine.stop(verifier.name); assert.equal(fs.existsSync(verifier.worktree), false);
  } finally { await f.close(); }
});

test('adoption fills a missing member and retry keeps an existing branch', async () => {
  const f = await fixture();
  try {
    git(f.a, 'branch', 'wc/123456789abc', 'origin/main');
    const original = f.machine.prepareLaunch; f.machine.prepareLaunch = async () => { throw new Error('injected'); };
    assert.equal((await f.start('lead', 'wc-test-lead')).status, 500);
    assert.ok(git(f.a, 'show-ref', '--verify', 'refs/heads/wc/123456789abc'));
    assert.throws(() => git(f.b, 'show-ref', '--verify', 'refs/heads/wc/123456789abc'));
    f.machine.prepareLaunch = original;
    let result = await f.start('lead', 'wc-test-lead'); assert.equal(result.status, 201, JSON.stringify(result.body));
    const lead = result.body; git(f.b, 'worktree', 'remove', lead.repos.b.worktree);
    result = await f.start('lead', 'wc-test-lead-2'); assert.equal(result.status, 201, JSON.stringify(result.body));
    assert.equal(result.body.repos.b.worktree, lead.repos.b.worktree); assert.equal(git(lead.repos.b.worktree, 'branch', '--show-current'), lead.branch);
  } finally { await f.close(); }
});

test('worker cleanup resumes after a dirty member prevents removal', async () => {
  const f = await fixture();
  try {
    const lead = (await f.start('lead', 'wc-test-lead')).body;
    const worker = (await f.start('worker', 'wc-test-worker')).body;
    const sub = (await f.start('sub-lead', 'wc-test-sub-lead', { worktree: lead.worktree, branch: lead.branch })).body;
    f.machine.sessions[worker.name].status = 'stopped';
    fs.writeFileSync(path.join(worker.repos.b.worktree, 'dirty'), 'untracked');
    const remove = () => f.call('/v1/agent/git', { operation: 'worktree-remove', args: [worker.name] }, sub.name);
    let result = await remove(); assert.equal(result.status, 200); assert.equal(result.body.ok, false);
    assert.equal(f.machine.sessions[worker.name].repos.a.worktree_removed, true); assert.equal(f.machine.sessions[worker.name].worktree_removed, undefined);
    fs.unlinkSync(path.join(worker.repos.b.worktree, 'dirty')); result = await remove(); assert.equal(result.body.ok, true); assert.equal(fs.existsSync(worker.worktree), false);
  } finally { await f.close(); }
});

test('archive commits changed repos and retains a rebase for a later retry', async () => {
  const f = await fixture();
  try {
    const result = await f.start('lead', 'wc-test-lead'); assert.equal(result.status, 201, JSON.stringify(result.body)); const lead = result.body;
    fs.writeFileSync(path.join(lead.repos.a.worktree, 'work'), 'untracked');
    const marker = git(lead.repos.b.worktree, 'rev-parse', '--git-path', 'rebase-merge'); fs.mkdirSync(marker, { recursive: true });
    const archived = await f.call('/v1/archive', { thread_id: '123456789abc' }); assert.equal(archived.status, 200, JSON.stringify(archived.body));
    assert.ok(archived.body.committed.some(row => row.worktree === lead.repos.a.worktree));
    assert.ok(archived.body.kept.some(row => row.worktree === lead.repos.b.worktree && row.reason === 'rebase in progress'));
    assert.deepEqual(Object.keys(f.machine.sessions[lead.name].repos), ['b']);
    assert.equal(git(f.a, 'log', '-1', '--format=%s', lead.branch), 'WIP: archived');
    fs.rmSync(marker, { recursive: true });
    const retried = await f.call('/v1/archive', { thread_id: '123456789abc' }); assert.equal(retried.status, 200); assert.equal(fs.existsSync(lead.worktree), false); assert.equal(f.machine.sessions[lead.name], undefined);
  } finally { await f.close(); }
});

test('confirmed archive handles each member checkout on its own', async () => {
  const f = await fixture();
  try {
    f.machine.archiveConfirmed.drainWaitMs = 20;
    const result = await f.start('lead', 'wc-test-lead'); assert.equal(result.status, 201, JSON.stringify(result.body)); const lead = result.body;
    fs.writeFileSync(path.join(lead.repos.a.worktree, 'work'), 'untracked');
    const marker = git(lead.repos.b.worktree, 'rev-parse', '--git-path', 'rebase-merge'); fs.mkdirSync(marker, { recursive: true });
    const confirm = step => f.call('/v1/archive-confirmed', { thread_id: '123456789abc', operation_id: 'op', incarnation: 'inc', step });
    const stopped = await confirm('stop'); assert.equal(stopped.status, 202, JSON.stringify(stopped.body)); assert.equal(stopped.body.stopped, true); assert.deepEqual(stopped.body.worktrees, []);
    assert.equal(fs.existsSync(path.join(lead.repos.a.worktree, 'work')), true, 'stop observes only');
    const first = await confirm('preserve'); assert.equal(first.status, 202, JSON.stringify(first.body)); assert.equal(first.body.complete, false);
    const commit = git(f.a, 'rev-parse', lead.branch);
    assert.deepEqual(first.body.worktrees.sort((x, y) => x.worktree.localeCompare(y.worktree)), [{ worktree: lead.repos.a.worktree, removed: true, commit }, { worktree: lead.repos.b.worktree, removed: false, reason: 'rebase in progress' }]);
    assert.deepEqual(first.body.attention.map(a => [a.code, a.location]), [['rebase_in_progress', lead.repos.b.worktree]]);
    assert.equal(git(f.a, 'log', '-1', '--format=%s', lead.branch), 'WIP: archived'); assert.equal(fs.existsSync(lead.repos.a.worktree), false); assert.equal(fs.existsSync(lead.repos.b.worktree), true);
    assert.deepEqual(Object.keys(f.machine.sessions[lead.name].repos), ['b']); assert.equal(f.machine.sessions[lead.name].archived_pending, true);
    fs.rmSync(marker, { recursive: true });
    const done = await confirm('preserve'); assert.equal(done.status, 200, JSON.stringify(done.body)); assert.equal(fs.existsSync(lead.worktree), false); assert.equal(f.machine.sessions[lead.name], undefined);
    assert.deepEqual(done.body.worktrees.map(w => [w.worktree, w.removed]).sort(), [[lead.repos.a.worktree, true], [lead.repos.b.worktree, true]].sort());
  } finally { await f.close(); }
});
test('single-repo git refuses a repo selector', async () => {
  const f = await fixture();
  try {
    const result = await f.call('/v1/sessions', { name: 'wc-single-lead', role: 'lead', cli: 'claude', thread_id: 'single', token: 'single', worktree: f.a }); assert.equal(result.status, 201);
    const denied = await f.call('/v1/agent/git', { operation: 'fetch', repo: 'a' }, 'single'); assert.equal(denied.status, 400); assert.equal(denied.body.error, '--repo is only used in multi-repo threads');
  } finally { await f.close(); }
});

test('default aliases are sanitized and deduplicated, and paths must be valid', async () => {
  const f = await fixture();
  try {
    const first = path.join(f.root, 'one'), second = path.join(f.root, 'two'); fs.mkdirSync(first); fs.mkdirSync(second);
    const a = path.join(first, 'same name'), b = path.join(second, 'same name'); fs.renameSync(f.a, a); fs.renameSync(f.b, b);
    const result = await f.call('/v1/projects/validate-multi', { repos: [{ path: a }, { path: b }] }); assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.deepEqual(result.body.repos.map(r => r.alias), ['same-name', 'same-name-2']);
    assert.equal((await f.call('/v1/projects/validate-multi', { repos: [{ path: a, alias: 'bad/name' }, { path: b }] })).status, 400);
    assert.equal((await f.call('/v1/projects/validate-multi', { repos: [{ path: a, alias: 'a'.repeat(65) }, { path: b }] })).status, 400);
    assert.equal((await f.call('/v1/projects/validate-multi', { repos: [{ path: a }, { path: path.join(f.root, 'missing') }] })).status, 400);
  } finally { await f.close(); }
});

test('failed and cancelled starts clean worktrees and fatal verifier stop removes each member', async () => {
  const f = await fixture();
  try {
    const name = 'wc-test-lead'; f.machine.cancelledStarts.add(name);
    assert.equal((await f.start('lead', name)).status, 400);
    const workspace = path.join(f.root, 'state', 'workspaces', '123456789abc'); assert.equal(fs.existsSync(workspace), false);
    let lead = await f.start('lead', name); assert.equal(lead.status, 201, JSON.stringify(lead.body));
    const verifier = await f.start('verifier', 'wc-test-verifier'); assert.equal(verifier.status, 201);
    f.machine.sessions[verifier.body.name].end_reason = 'fatal';
    await f.machine.stop(verifier.body.name); assert.equal(fs.existsSync(verifier.body.worktree), false);
  } finally { await f.close(); }
});

test('file and image copies accept both recorded member worktrees', async () => {
  const f = await fixture();
  try {
    const result = await f.start('lead', 'wc-test-lead'); assert.equal(result.status, 201); const lead = f.machine.sessions[result.body.name];
    for (const member of Object.values(lead.repos)) {
      const file = path.join(member.worktree, 'attachment.txt'), picture = path.join(member.worktree, 'image.png');
      fs.writeFileSync(file, 'file'); fs.writeFileSync(picture, 'image');
      const copied = await f.machine.copyFile(lead, { kind: 'file', title: 'file', path: file }); assert.equal(fs.readFileSync(copied.path, 'utf8'), 'file');
      const image = await f.machine.copyImage(lead, { kind: 'image', path: picture }); assert.equal(fs.readFileSync(image.path, 'utf8'), 'image');
    }
    const other = path.join(f.root, 'state', 'private'); fs.writeFileSync(other, 'private');
    await assert.rejects(f.machine.copyFile(lead, { title: 'private', path: other }), { status: 422 });
  } finally { await f.close(); }
});

test('tmux launch failure rolls back every newly created checkout', async () => {
  const f = await fixture();
  try {
    process.env.MULTI_TMUX_EXIT = '1'; const failed = await f.start('lead', 'wc-test-lead'); assert.equal(failed.status, 400);
    assert.equal(fs.existsSync(path.join(f.root, 'state', 'workspaces', '123456789abc')), false);
    for (const repo of [f.a, f.b]) assert.throws(() => git(repo, 'show-ref', '--verify', 'refs/heads/wc/123456789abc'));
    delete process.env.MULTI_TMUX_EXIT;
    assert.equal((await f.start('lead', 'wc-test-lead')).status, 201);
  } finally { delete process.env.MULTI_TMUX_EXIT; await f.close(); }
});

test('live account switch rebuilds a missing member checkout', async () => {
  const f = await fixture(), previous = process.env.CLAUDE_CONFIG_DIR;
  try {
    const home = path.join(f.root, 'config'); process.env.CLAUDE_CONFIG_DIR = home;
    const started = await f.start('lead', 'wc-test-lead'); assert.equal(started.status, 201); const lead = started.body;
    const transcript = path.join(home, 'projects', 'fixture', `${lead.cli_session_id}.jsonl`); fs.mkdirSync(path.dirname(transcript), { recursive: true }); fs.writeFileSync(transcript, '{}\n');
    f.machine.copyTranscript = async () => {}; f.machine.liveTmux = () => new Set([lead.name]);
    git(f.b, 'worktree', 'remove', lead.repos.b.worktree);
    const response = await f.call(`/v1/sessions/${lead.name}/switch`, { switch_id: 'one', account: { id: 'default-claude', dir: null }, model: null, project: 'multi:m', project_dir: f.a, multi_repo: f.multi }); assert.equal(response.status, 202, JSON.stringify(response.body));
    const deadline = Date.now() + 5000;
    while (!f.machine.sessions[lead.name].active_switch && f.machine.sessions[lead.name].switches.one.state !== 'failed' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(f.machine.sessions[lead.name].active_switch, 'one'); assert.ok(fs.existsSync(lead.repos.b.worktree));
    assert.equal(f.machine.sessions[lead.name].primary_worktree, lead.primary_worktree);
  } finally { if (previous === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = previous; await f.close(); }
});

test('second-repository fetch failure rolls back the first repository', async () => {
  const f = await fixture();
  try {
    git(f.b, 'config', '--unset-all', `url.file://${path.join(f.root, 'b.git')}.insteadOf`);
    git(f.b, 'config', `url.file://${path.join(f.root, 'missing.git')}.insteadOf`, 'https://github.com/example/b.git');
    assert.equal((await f.start('lead', 'wc-test-lead')).status, 400);
    assert.equal(fs.existsSync(path.join(f.root, 'state', 'workspaces', '123456789abc')), false);
    assert.throws(() => git(f.a, 'show-ref', '--verify', 'refs/heads/wc/123456789abc'));
  } finally { await f.close(); }
});

test('per-repo git commits only in the selected member', async () => {
  const f = await fixture();
  try {
    const lead = (await f.start('lead', 'wc-test-lead')).body;
    fs.writeFileSync(path.join(lead.repos.a.worktree, 'a-file'), 'a'); fs.writeFileSync(path.join(lead.repos.b.worktree, 'b-file'), 'b');
    const beforeA = git(lead.repos.a.worktree, 'rev-parse', 'HEAD'), beforeB = git(lead.repos.b.worktree, 'rev-parse', 'HEAD');
    const result = await f.call('/v1/agent/git', { operation: 'commit', repo: 'b', paths: ['b-file'], message: 'repo b' }, lead.name);
    assert.equal(result.status, 200); assert.equal(result.body.ok, true); assert.equal(git(lead.repos.a.worktree, 'rev-parse', 'HEAD'), beforeA); assert.notEqual(git(lead.repos.b.worktree, 'rev-parse', 'HEAD'), beforeB);
  } finally { await f.close(); }
});

test('archive keeps a worktree whose WIP commit fails', async () => {
  const f = await fixture();
  try {
    const lead = (await f.start('lead', 'wc-test-lead')).body;
    const hooks = path.join(f.root, 'hooks'); fs.mkdirSync(hooks); fs.writeFileSync(path.join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    git(f.b, 'config', 'core.hooksPath', hooks); fs.writeFileSync(path.join(lead.repos.b.worktree, 'unfinished'), 'work');
    const result = await f.call('/v1/archive', { thread_id: '123456789abc' }); assert.equal(result.status, 200);
    assert.ok(result.body.kept.some(row => row.worktree === lead.repos.b.worktree)); assert.equal(fs.existsSync(lead.repos.b.worktree), true);
    assert.deepEqual(Object.keys(f.machine.sessions[lead.name].repos), ['b']);
  } finally { await f.close(); }
});

test('project lead clones reconcile additions, removals and repointed aliases', async () => {
  const f = await fixture();
  try {
    const c = repo(f.root, 'c');
    fs.writeFileSync(path.join(f.a, '.mcp.json'), '{}'); git(f.a, 'add', '.mcp.json'); git(f.a, 'commit', '-m', 'config');
    const result = await f.start('lead', 'wc-test-project-lead', { project_lead: true, prompt_role: 'project-lead', project_machine: 'local' });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    const workspace = path.join(f.root, 'state', 'worktrees', 'multi-m', 'project-lead-123456789abc');
    assert.equal(result.body.worktree, workspace);
    assert.equal(fs.existsSync(path.join(workspace, 'a', '.mcp.json')), false);
    const multi = { ...f.multi, repos: [{ alias: 'a', path: c }, { alias: 'c', path: f.a }] };
    const refreshed = await f.call('/v1/project-lead/refresh', { project_dir: f.a, thread_id: '123456789abc', multi_repo: multi });
    assert.equal(refreshed.status, 200, JSON.stringify(refreshed.body));
    assert.deepEqual(Object.keys(refreshed.body.commits).sort(), ['a', 'c']);
    assert.equal(refreshed.body.commits.a, git(c, 'rev-parse', 'HEAD'));
    assert.equal(git(path.join(workspace, 'a'), 'remote', 'get-url', 'origin'), c);
    assert.equal(fs.existsSync(path.join(workspace, 'b')), false);
    assert.equal(fs.existsSync(path.join(workspace, 'c', '.mcp.json')), false);
  } finally { await f.close(); }
});

test('multi-repo agent refuses Windows bridge and routes tool discovery to primary', async () => {
  const f = await fixture();
  try {
    const started = await f.start('lead', 'wc-test-lead'); assert.equal(started.status, 201);
    const win = await f.call('/v1/agent/win', { operation: 'info' }, 'wc-test-lead');
    assert.equal(win.status, 422); assert.equal(win.body.error, 'Windows bridge is not supported on multi-repo threads yet');
    const tools = await f.call('/v1/agent/tools', {}, 'wc-test-lead');
    assert.equal(tools.body.worktree, started.body.primary_worktree);
    assert.equal(f.machine.threadWorktree({ thread_id: '123456789abc', multi_repo: f.multi, primary_worktree: started.body.primary_worktree }, started.body.worktree), true);
  } finally { await f.close(); }
});

test('multi-repo connectors use filtered primary MCP servers with primary cwd', () => {
  const primary = '/work/primary';
  const mcp = { names: ['relative', 'bare', 'skipped'], servers: { relative: { command: './bin/server', args: ['x'] }, bare: { command: 'node', args: ['server.js'] }, skipped: { type: 'http', url: 'http://localhost:1234' } }, windows: ['skipped'] };
  const session = { name: 'wc-test', cli_session_id: 'id', primary_worktree: primary, codex_mode: 'unrestricted' };
  const context = { stateDir: '/state', promptPath: '/prompt', tools: true, mcp, replaceEntries: { skipped: null }, extraServers: [] };
  const input = { role: 'lead' };
  const claude = require('../../connectors/claude/machine').command(input, session, '/work', context);
  const entries = claude.mcpConfig.data.mcpServers;
  assert.deepEqual(Object.keys(entries).sort(), ['bare', 'relative']);
  assert.equal(entries.relative.args[4], '/work/primary/bin/server'); assert.equal(entries.bare.args[4], 'node');
  assert.deepEqual(claude.settings.disabledMcpjsonServers, mcp.names);
  const agy = require('../../connectors/agy/machine').command(input, session, '/work', context);
  const agyEntries = JSON.parse(agy.toolFiles.files[1].text).mcpServers;
  assert.equal(agyEntries.relative.args[4], '/work/primary/bin/server'); assert.equal(agyEntries.bare.args[4], 'node'); assert.equal(agyEntries.skipped, undefined);
  const codex = require('../../connectors/codex/machine').command(input, session, '/work', context);
  assert.ok(codex.argv.includes('mcp_servers.project_relative.cwd="/work/primary"'));
  assert.ok(codex.argv.includes('mcp_servers.project_relative.command="/work/primary/bin/server"'));
  assert.ok(codex.argv.includes('mcp_servers.project_bare.command="node"'));
  assert.equal(codex.argv.some(arg => arg.includes('project_skipped')), false);
});

test('launch loads primary tools and reports secondary and Windows tools', async () => {
  const f = await fixture();
  try {
    const started = await f.start('lead', 'wc-test-lead'); assert.equal(started.status, 201);
    const session = f.machine.sessions['wc-test-lead'], primary = session.primary_worktree, secondary = session.repos.b.worktree;
    fs.writeFileSync(path.join(primary, '.mcp.json'), JSON.stringify({ mcpServers: { local: { command: './bin/server' }, win: { type: 'http', url: 'http://localhost:1234/mcp' } }, wheelchair: { windows: ['win'] } }));
    fs.writeFileSync(path.join(secondary, '.mcp.json'), JSON.stringify({ mcpServers: { ignored: { command: 'node' } } }));
    const input = { role: 'lead', cli: 'claude', thread_id: session.thread_id, project: 'multi:m', project_dir: f.a, multi_repo: f.multi };
    const adapter = require('../../connectors/claude/machine');
    const prepare = MachineService.prototype.prepareLaunch;
    await prepare.call(f.machine, input, session, adapter, session.worktree, path.join(f.root, 'prompt'), '', false);
    const config = JSON.parse(fs.readFileSync(path.join(f.root, 'state', 'settings', 'wc-test-lead.mcp.json'), 'utf8')).mcpServers;
    assert.deepEqual(Object.keys(config).sort(), f.machine.platform === 'linux' ? ['local', 'wheelchair-private-tools'] : ['local']);
    if (f.machine.platform === 'linux') assert.match(config['wheelchair-private-tools'].args[5], /private-tool-bridge\.js$/);
    assert.equal(config.local.args[4], path.join(primary, 'bin/server'));
    assert.ok(session.project_tools.folder.some(x => x.text.includes('b: secondary repo')));
    assert.ok(session.project_tools.folder.some(x => x.text.includes('Windows tools are not supported')));
  } finally { await f.close(); }
});

test('thread branch rename handles multi-repo retries (12, 13, 14, 15)', async () => {
  const f = await fixture();
  try {
    const started = await f.start('lead', 'wc-test-lead');
    assert.equal(started.status, 201, JSON.stringify(started.body));
    const lead = started.body;
    f.machine.sessions[lead.name].status = 'stopped';
    const from = 'wc/123456789abc', to = 'wc/readable/123456789abc';
    const rename = () => f.call('/v1/thread-branch', { thread_id: '123456789abc', project: 'multi:m', from, to, multi_repo: f.multi });
    git(lead.repos.b.worktree, 'branch', to);
    let result = await rename();
    assert.equal(result.body.result, 'keep');
    assert.equal(git(lead.repos.a.worktree, 'branch', '--show-current'), from);
    git(lead.repos.a.worktree, 'branch', '-m', from, to);
    result = await rename();
    assert.equal(result.body.result, 'partial');
    git(lead.repos.b.worktree, 'branch', '-D', to);
    result = await rename();
    assert.deepEqual(result.body, { result: 'named', branch: to });
    for (const member of Object.values(f.machine.sessions[lead.name].repos)) {
      assert.equal(git(member.worktree, 'branch', '--show-current'), to);
      assert.equal(member.branch, to);
      git(member.worktree, 'branch', '-m', to, from);
      member.branch = from;
    }
    assert.deepEqual((await rename()).body, { result: 'named', branch: to });
    for (const member of Object.values(f.machine.sessions[lead.name].repos)) {
      assert.equal(git(member.worktree, 'branch', '--show-current'), to);
      assert.equal(member.branch, to);
    }
  } finally { await f.close(); }
});

test('multi-repo starts use named base and ID-only fallback', async () => {
  const f = await fixture();
  try {
    const named = 'wc/readable/123456789abc', plain = 'wc/123456789abc';
    for (const dir of [f.a, f.b]) {
      git(dir, 'branch', plain);
      git(dir, 'commit', '--allow-empty', '-m', 'named tip');
      git(dir, 'branch', named);
    }
    for (const [role, name, extra, ref] of [
      ['worker', 'wc-test-worker-named', { base: named }, named],
      ['verifier', 'wc-test-verifier-named', { verify_ref: named }, named],
      ['worker', 'wc-test-worker-plain', {}, plain],
      ['verifier', 'wc-test-verifier-plain', {}, plain],
    ]) {
      const result = await f.start(role, name, extra);
      assert.equal(result.status, 201, JSON.stringify(result.body));
      for (const alias of ['a', 'b']) assert.equal(git(result.body.repos[alias].worktree, 'rev-parse', 'HEAD'), git(f[alias], 'rev-parse', ref));
    }
  } finally { await f.close(); }
});

// Gives a fixture repository a `dev` branch one commit ahead of main, on the remote.
function addDev(dir) {
  git(dir, 'switch', '-c', 'dev'); git(dir, 'commit', '--allow-empty', '-m', 'dev');
  git(dir, 'push', 'origin', 'dev'); git(dir, 'switch', 'main');
  return git(dir, 'rev-parse', 'dev');
}
const chosen = (f, extra) => ({ multi_repo: { ...f.multi, repos: [{ ...f.multi.repos[0], ...extra }, f.multi.repos[1]] } });

test('members start from their own base and the records keep it', async () => {
  const f = await fixture();
  try {
    const dev = addDev(f.a);
    const lead = await f.start('lead', 'wc-test-lead', chosen(f, { base_branch: 'dev' }));
    assert.equal(lead.status, 201, JSON.stringify(lead.body));
    assert.equal(git(lead.body.repos.a.worktree, 'rev-parse', 'HEAD'), dev);
    assert.equal(git(lead.body.repos.b.worktree, 'rev-parse', 'HEAD'), git(f.b, 'rev-parse', 'origin/main'));
    assert.deepEqual([lead.body.default_branch, lead.body.repos.a.default_branch, lead.body.repos.b.default_branch, lead.body.repos.a.repository_default], ['dev', 'dev', 'main', 'main']);
    assert.deepEqual(lead.body.multi_repo.repos.map(r => r.default_branch), ['dev', 'main']);
    for (const dir of [f.a, f.b]) { git(dir, 'push', 'origin', 'main:trunk'); git(dir, 'fetch', 'origin'); git(dir, 'remote', 'set-head', 'origin', 'trunk'); }
    const again = await f.start('lead', 'wc-test-lead-2', { multi_repo: lead.body.multi_repo, worktree: lead.body.worktree, branch: lead.body.branch });
    assert.equal(again.status, 201, JSON.stringify(again.body));
    assert.deepEqual([again.body.repos.a.default_branch, again.body.repos.b.default_branch, again.body.repos.b.repository_default], ['dev', 'main', 'trunk']);
    assert.deepEqual(again.body.multi_repo, lead.body.multi_repo);
  } finally { await f.close(); }
});

test('a missing base fails the start by name and leaves nothing behind', async () => {
  const f = await fixture();
  try {
    const multi = await f.start('lead', 'wc-test-lead', { multi_repo: { ...f.multi, repos: [f.multi.repos[0], { ...f.multi.repos[1], base_branch: 'gone' }] } });
    assert.equal(multi.status, 422);
    assert.deepEqual(multi.body, { code: 'base_missing', branch: 'gone', alias: 'b', error: 'b: gone no longer exists on GitHub. Pick another branch or create it again.' });
    const single = await f.call('/v1/sessions', { name: 'wc-single-lead', role: 'lead', cli: 'claude', thread_id: 'single', token: 's', project: 'a', project_dir: f.a, base_branch: 'gone' });
    assert.deepEqual([single.status, single.body.code, single.body.branch], [422, 'base_missing', 'gone']);
    assert.equal(fs.existsSync(path.join(f.root, 'state', 'workspaces', '123456789abc')), false);
    assert.equal(fs.existsSync(path.join(f.root, 'state', 'worktrees', 'a', 'wc', 'single')), false);
    assert.throws(() => git(f.a, 'show-ref', '--verify', 'refs/heads/wc/123456789abc'));
    assert.throws(() => git(f.a, 'show-ref', '--verify', 'refs/heads/wc/single'));
    assert.deepEqual(Object.keys(f.machine.sessions), []);
  } finally { await f.close(); }
});

test('git pr aims at the base, refuses another, and fetch reports a missing base', async () => {
  const f = await fixture();
  try {
    addDev(f.a);
    const log = path.join(f.root, 'gh.log');
    fs.writeFileSync(path.join(f.root, 'bin', 'gh'), `#!/bin/sh\nprintf '%s\\n' "$*" >> ${log}\n`, { mode: 0o755 });
    assert.equal((await f.start('lead', 'wc-test-lead', chosen(f, { base_branch: 'dev' }))).status, 201);
    const ag = body => f.call('/v1/agent/git', body, 'wc-test-lead');
    const pr = (repo, ...args) => ag({ operation: 'pr', repo, args });
    for (const args of [[], ['--base', 'dev'], ['--base=dev'], ['-B', 'dev'], ['-Bdev'], ['-dBdev']]) assert.equal((await pr('a', '--title', 't', ...args)).body.ok, true);
    assert.equal((await pr('b')).body.ok, true);
    assert.deepEqual(fs.readFileSync(log, 'utf8').trim().split('\n'), [...Array(5).fill('pr create --base dev --title t'), 'pr create --base dev --title t -d', 'pr create --base main']);
    for (const args of [['--base', 'main'], ['--base=main'], ['-B', 'main'], ['-Bmain']]) {
      const refused = await pr('a', ...args);
      assert.equal(refused.status, 400, args.join(' ')); assert.match(refused.body.error, /go to dev/);
    }
    const other = path.join(f.root, 'other'); execFileSync('git', ['clone', path.join(f.root, 'a.git'), other], { stdio: 'ignore' });
    git(other, 'push', 'origin', 'origin/main:refs/heads/fresh', ':dev');
    const fetched = await ag({ operation: 'fetch', repo: 'a' });
    assert.equal(fetched.body.ok, false); assert.match(fetched.body.stderr, /a: dev no longer exists on GitHub/);
    assert.ok(git(f.a, 'rev-parse', 'origin/fresh'), 'the ordinary fetch still ran');
    const blocked = await pr('a');
    assert.equal(blocked.body.ok, false); assert.match(blocked.body.stderr, /a: dev no longer exists/);
    assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 7);
  } finally { await f.close(); }
});

// The remote's default becomes dev; the clone's origin/HEAD, written at clone time, still says main.
function renameDefault(f, alias) {
  git(f[alias], 'remote', 'set-head', 'origin', 'main');
  const dev = addDev(f[alias]);
  git(path.join(f.root, `${alias}.git`), 'symbolic-ref', 'HEAD', 'refs/heads/dev');
  assert.equal(git(f[alias], 'symbolic-ref', 'refs/remotes/origin/HEAD'), 'refs/remotes/origin/main');
  assert.notEqual(dev, git(f[alias], 'rev-parse', 'main'));
  return dev;
}

test('a lead start with no base is cut from the default the remote has now', async () => {
  const f = await fixture();
  try {
    const dev = renameDefault(f, 'a');
    const lead = await f.call('/v1/sessions', { name: 'wc-single-lead', role: 'lead', cli: 'claude', thread_id: 'single', token: 's', project: 'a', project_dir: f.a });
    assert.equal(lead.status, 201, JSON.stringify(lead.body));
    assert.equal(git(lead.body.worktree, 'rev-parse', 'HEAD'), dev);
    assert.deepEqual([lead.body.default_branch, lead.body.repository_default], ['dev', 'dev']);
  } finally { await f.close(); }
});

test('each member of a multi-repo lead start follows its own remote default', async () => {
  const f = await fixture();
  try {
    const dev = renameDefault(f, 'a');
    const lead = await f.start('lead', 'wc-test-lead');
    assert.equal(lead.status, 201, JSON.stringify(lead.body));
    const { a, b } = lead.body.repos;
    assert.equal(git(a.worktree, 'rev-parse', 'HEAD'), dev);
    assert.equal(git(b.worktree, 'rev-parse', 'HEAD'), git(f.b, 'rev-parse', 'main'));
    assert.deepEqual([a.default_branch, a.repository_default, b.default_branch, b.repository_default], ['dev', 'dev', 'main', 'main']);
  } finally { await f.close(); }
});

// The runner boundary is scripted. HTTP admission, Git, session persistence,
// role receipts and confirmation all use the machine's production paths.
function nativeRunner(machine, handles = new Map()) {
  const owners = machine.nativeOwners;
  owners.owners = handles;
  owners.start = async config => {
    const { name, version, role, thread, account, cli, buildBinding } = config;
    const launch = require('../lib/native/journal').identity(config);
    const handle = { launch, role, thread, account, cli, buildBinding, config,
      workerCheckout: role === 'worker' ? config.cwd : undefined, receipts: new Map() };
    handles.set(name, handle);
    return { version, capabilities: ['submit'], buildBinding, conversation: 'fixture-conversation' };
  };
  owners.command = async (launch, command) => {
    const handle = owners.owner(launch);
    if (command.op === 'submit') {
      handle.receipts.set(command.id, { outcome: 'accepted', turn: 'fixture-turn' });
      return;
    }
    if (command.op === 'receipt') return handle.receipts.get(command.id);
    assert.equal(command.op, 'turn');
    return { type: 'started' };
  };
  owners.inspect = async launch => {
    const handle = owners.owner(launch);
    return { process: handle.stopped ? 'stopped' : 'running', buildBinding: handle.buildBinding };
  };
  owners.saved = handle => ({ process: handle.stopped ? 'stopped' : 'running' });
  owners.relay = async (launch, callback) => {
    if (owners.owner(launch).receipts.size) await callback({ type: 'receipt' });
  };
  return owners;
}

function enableNative(f) {
  const machine = f.machine;
  machine.nativeStartupOptions = true;
  Object.assign(machine.options, {
    nativePilotProject: [f.a], nativeShellProjects: [f.a], nativeRequired: true,
    nativePilotChildren: true, nativePilotPlanning: true, nativePilotBuilds: true, nativePilotWorkerWrites: true,
  });
  machine.version = 'a'.repeat(40);
  machine.cliStatus = () => ({ version: 'codex-cli 0.178.0' });
  nativeRunner(machine);
}

function recordStopped(machine, session) {
  machine.sessions[session.name].status = 'stopped';
  const owner = machine.nativeOwners.owners.get(session.name);
  if (owner) owner.stopped = true;
}

async function started(operation) {
  const reply = await operation;
  assert.equal(reply.status, 201, JSON.stringify(reply.body));
  return reply.body;
}

async function workerLaunch(f, cohort, grouped, mode) {
  const thread_id = cohort.toString(16).padStart(12, '0');
  const start = (role, label, extra = {}) => {
    const name = `wc-${thread_id}-${label}`;
    return f.start(role, name, { cli: 'codex', model: 'gpt-5', thread_id, multi_repo: grouped ? f.multi : undefined,
      project: grouped ? 'multi:m' : 'a', ...extra });
  };
  const lead = await started(start('lead', 'lead'));
  const bound = mode ? { comparison_build: { mode, run_id: 'run', approval_id: 'approval' },
    expected_version: f.machine.version } : {};
  const sub = await started(start('sub-lead', 'sub', { ...bound, ...(mode ? { attempt_id: 'sub' } : {}),
    worktree: lead.worktree, branch: lead.branch, started_by: lead.name }));
  return { sub, start, worker: (label, extra = {}) => start('worker', label, {
    ...bound, ...(mode ? { attempt_id: label } : {}),
    ...(mode === 'comparison' ? { comparison_report: { task: 'T1', acceptance_id: label } } : {}),
    started_by: sub.name, ...extra,
  }) };
}

test('native replacements take checkout ownership and merge and remove it in every build mode', async t => {
  const f = await fixture();
  try {
    enableNative(f);
    let cohort = 0;
    for (const grouped of [false, true]) {
      for (const mode of [null, 'standalone', 'comparison']) {
        await t.test(`${grouped ? 'group' : 'single'} ${mode || 'unbound'}`, async () => {
          const { sub, worker } = await workerLaunch(f, ++cohort, grouped, mode);
          const old = await started(worker('original'));
          assert.equal(old.created_worktree, true);
          recordStopped(f.machine, old);
          const replacement = await started(worker('replacement', { worktree: old.worktree, branch: old.branch }));
          assert.equal(replacement.transport, 'native');
          assert.equal(replacement.worktree, old.worktree);
          assert.equal(replacement.branch, old.branch);
          assert.deepEqual(replacement.repos, old.repos);
          assert.equal(replacement.created_worktree, true);
          assert.equal(f.machine.sessions[old.name].created_worktree, false);
          if (mode) assert.equal(f.machine.sessions[replacement.name].comparison_launch, 'started');
          recordStopped(f.machine, replacement);
          for (const [alias, member] of Object.entries(replacement.repos || { a: replacement })) {
            fs.writeFileSync(path.join(member.worktree, 'replacement'), 'worker edit');
            git(member.worktree, 'add', 'replacement');
            git(member.worktree, 'commit', '-m', 'Replacement edit');
            const merged = await f.call('/v1/agent/git', { operation: 'merge', args: ['--ff-only', member.branch],
              ...(grouped ? { repo: alias } : {}) }, sub.name);
            assert.equal(merged.body.ok, true, JSON.stringify(merged.body));
            assert.equal(git(sub.repos?.[alias].worktree || sub.worktree, 'rev-parse', 'HEAD'), git(member.worktree, 'rev-parse', 'HEAD'));
          }
          const remove = name => f.call('/v1/agent/git', { operation: 'worktree-remove', args: [name] }, sub.name);
          const refused = await remove(old.name);
          assert.equal(refused.status, 400);
          assert.match(refused.body.error, /no removable worktree/);
          assert.equal(fs.existsSync(old.worktree), true);
          const removed = await remove(replacement.name);
          assert.equal(removed.body.ok, true, JSON.stringify(removed.body));
          assert.equal(fs.existsSync(replacement.worktree), false);
        });
      }
    }
  } finally { await f.close(); }
});

test('native replacement refuses unowned or changed checkouts before provisioning', async t => {
  const f = await fixture();
  try {
    enableNative(f);
    const { worker } = await workerLaunch(f, 10, true);
    const old = await started(worker('original'));
    const saved = f.machine.sessions[old.name];
    const tryReplacement = async (label, extra = {}) => {
      const { status, body } = await worker(label, { worktree: old.worktree, branch: old.branch, replaced_checkout: true, ...extra });
      assert.equal(status, 409, JSON.stringify(body));
      assert.equal(saved.created_worktree, true);
      assert.equal(Object.values(f.machine.sessions).some(s => s.name.endsWith('-' + label)), false);
      assert.equal(fs.existsSync(path.join(f.machine.stateDir, 'prompts', `wc-${old.thread_id}-${label}.md`)), false);
    };
    await t.test('live worker', () => tryReplacement('live'));
    recordStopped(f.machine, old);
    await t.test('different branch', () => tryReplacement('branch', { branch: 'other' }));
    await t.test('different thread', async () => {
      const owner = f.machine.nativeOwners.owners.get(old.name);
      saved.thread_id = owner.thread = 'ffffffffffff';
      try { await tryReplacement('thread'); } finally { saved.thread_id = owner.thread = old.thread_id; }
    });
    await t.test('worktree marked removed', async () => {
      saved.worktree_removed = true;
      try { await tryReplacement('removed'); } finally { delete saved.worktree_removed; }
    });
    await t.test('never recorded', async () => {
      const worktree = path.join(f.root, 'unrecorded');
      await tryReplacement('unrecorded', { worktree });
      assert.equal(fs.existsSync(worktree), false);
    });
    await t.test('verifier record on the same checkout', async () => {
      saved.role = 'verifier';
      try { await tryReplacement('verifier'); } finally { saved.role = 'worker'; }
    });
    await t.test('different saved group', () => tryReplacement('group', { multi_repo: { ...f.multi, id: 'other' } }));
    await t.test('different saved member path', async () => {
      saved.repos.b.worktree = path.join(f.root, 'elsewhere');
      try { await tryReplacement('member'); } finally { saved.repos.b.worktree = old.repos.b.worktree; }
    });
    await t.test('missing member is never recreated', async () => {
      git(f.b, 'worktree', 'remove', old.repos.b.worktree);
      await tryReplacement('missing');
      assert.equal(fs.existsSync(old.repos.b.worktree), false);
      assert.equal(fs.existsSync(old.repos.a.worktree), true);
    });
  } finally { await f.close(); }
});

test('native role receipt recovery transfers checkout ownership after a restart', async t => {
  const f = await fixture();
  try {
    enableNative(f);
    let cohort = 20;
    for (const mode of [null, 'comparison']) {
      await t.test(mode || 'unbound', async () => {
        const { worker } = await workerLaunch(f, ++cohort, Boolean(mode), mode);
        const old = await started(worker('original'));
        recordStopped(f.machine, old);
        const confirm = t.mock.method(f.machine, 'confirmNativeLaunch', () => { throw new Error('service exited before confirmation'); });
        const reply = await worker('replacement', { worktree: old.worktree, branch: old.branch });
        confirm.mock.restore();
        assert.equal(reply.status, mode ? 500 : 503, JSON.stringify(reply.body));
        assert.match(reply.body.error, mode ? /exited before confirmation/ : /native role input unconfirmed/);

        const restarted = new MachineService(f.machine.options);
        restarted.sessions = JSON.parse(fs.readFileSync(restarted.sessionsPath, 'utf8'));
        const owners = nativeRunner(restarted, f.machine.nativeOwners.owners);
        const name = `wc-${old.thread_id}-replacement`;
        assert.equal(restarted.sessions[old.name].created_worktree, true);
        assert.equal(restarted.sessions[name].created_worktree, false);
        const handle = owners.owners.get(name);
        assert.equal(handle.receipts.get('role-' + restarted.sessions[name].session_instance)?.outcome, 'accepted');
        await require('../lib/native/lead').pump(restarted, handle);
        const saved = JSON.parse(fs.readFileSync(restarted.sessionsPath, 'utf8'));
        assert.equal(saved[old.name].created_worktree, false);
        assert.equal(saved[name].created_worktree, true);
        assert.equal(saved[name].native_initial.turn_id, 'fixture-turn');
        if (mode) assert.equal(saved[name].comparison_launch, 'started');
      });
    }
  } finally { await f.close(); }
});

test('a refused native role receipt leaves ownership with the stopped worker', async t => {
  const f = await fixture();
  try {
    enableNative(f);
    const { worker } = await workerLaunch(f, 30, true, 'standalone');
    const old = await started(worker('original'));
    recordStopped(f.machine, old);
    const command = f.machine.nativeOwners.command;
    t.mock.method(f.machine.nativeOwners, 'command', (launch, input) =>
      input.op === 'receipt' ? { outcome: 'refused' } : command(launch, input));
    const reply = await worker('replacement', { worktree: old.worktree, branch: old.branch });
    assert.equal(reply.status, 503, JSON.stringify(reply.body));
    assert.equal(f.machine.sessions[old.name].created_worktree, true);
    const saved = JSON.parse(fs.readFileSync(f.machine.sessionsPath, 'utf8'));
    assert.equal(saved[old.name].created_worktree, true);
    const replacement = saved[`wc-${old.thread_id}-replacement`];
    assert.equal(replacement.created_worktree, false);
    assert.equal(replacement.comparison_launch, 'starting');
  } finally { await f.close(); }
});

test('terminal replacements keep checkout ownership with the original in one repo and transfer it in a group', async t => {
  const f = await fixture();
  try {
    for (const grouped of [false, true]) {
      await t.test(grouped ? 'group' : 'single', async () => {
        const start = (name, extra) => f.start('worker', name, {
          project: grouped ? 'multi:m' : 'a', multi_repo: grouped ? f.multi : undefined, ...extra,
        });
        const label = grouped ? 'group' : 'single';
        const old = await started(start(`wc-terminal-${label}-original`, { base: 'origin/main' }));
        assert.equal(old.created_worktree, true);
        recordStopped(f.machine, old);
        const next = await started(start(`wc-terminal-${label}-replacement`, { worktree: old.worktree, branch: old.branch }));
        assert.notEqual(next.transport, 'native');
        assert.equal(next.worktree, old.worktree);
        assert.equal(next.created_worktree, grouped);
        assert.equal(f.machine.sessions[old.name].created_worktree, !grouped);
      });
    }
  } finally { await f.close(); }
});

test('a native worker without a command grant can still use an existing single checkout', async () => {
  const f = await fixture();
  try {
    enableNative(f);
    delete f.machine.options.nativeShellProjects;
    const { worker } = await workerLaunch(f, 40, false);
    const worktree = path.join(f.root, 'legacy');
    git(f.a, 'worktree', 'add', '-b', 'legacy-worker', worktree, 'origin/main');
    const next = await started(worker('legacy', { worktree, branch: 'legacy-worker' }));
    assert.equal(next.transport, 'native');
    assert.equal(next.created_worktree, false);
    assert.equal(f.machine.sessions[next.name].replaced_checkout, undefined);
  } finally { await f.close(); }
});

test('stopped native group lead reuses its workspace across a base change', async () => {
  const f = await fixture();
  try {
    enableNative(f);
    const start = (label, extra) => f.start('lead', `wc-group-${label}`, { cli: 'codex', model: 'gpt-5', ...extra });
    let lead = await started(start('original'));
    for (const base_branch of [undefined, 'new-base']) {
      recordStopped(f.machine, lead);
      const multi_repo = { ...f.multi, repos: f.multi.repos.map(repo => ({ ...repo, base_branch })) };
      const next = await started(start(base_branch || 'same', { multi_repo, worktree: lead.worktree, branch: lead.branch }));
      assert.equal(next.transport, 'native');
      assert.equal(next.worktree, lead.worktree);
      assert.deepEqual(Object.values(next.repos).map(m => [m.path, m.worktree, m.branch]),
        Object.values(lead.repos).map(m => [m.path, m.worktree, m.branch]));
      lead = next;
    }
  } finally { await f.close(); }
});

test('stopped native group lead refuses an absent or changed saved workspace before provisioning', async t => {
  const f = await fixture();
  try {
    enableNative(f);
    const start = (label, extra) => f.start('lead', `wc-group-${label}`, { cli: 'codex', model: 'gpt-5', ...extra });
    const lead = await started(start('original'));
    recordStopped(f.machine, lead);
    const member = lead.repos.b.worktree;
    const refuse = async (label, extra) => {
      const { status, body } = await start(label, { worktree: lead.worktree, branch: lead.branch, ...extra });
      assert.equal(status, 409, JSON.stringify(body));
      assert.match(body.error, /saved group lead workspace unavailable or changed/);
      assert.equal(fs.existsSync(path.join(f.machine.stateDir, 'prompts', `wc-group-${label}.md`)), false);
    };
    await t.test('no matching record', async () => {
      const worktree = path.join(f.root, 'unknown-workspace');
      await refuse('unknown', { worktree, required_native_protocol: 1 });
      assert.equal(fs.existsSync(worktree), false);
    });
    await t.test('changed group', () => refuse('different-group', { multi_repo: { ...f.multi, id: 'different' } }));
    await t.test('different branch', async () => {
      git(member, 'switch', '-c', 'different');
      await refuse('different-branch');
      assert.equal(git(member, 'branch', '--show-current'), 'different');
      git(member, 'switch', lead.branch);
    });
    git(f.b, 'worktree', 'remove', member);
    await t.test('missing member stays missing', async () => {
      await refuse('missing-member');
      assert.equal(fs.existsSync(member), false);
    });
    await t.test('another repository on the right branch', async () => {
      git(f.a, 'worktree', 'add', '--force', member, lead.branch);
      await refuse('different-repo');
      assert.equal(git(member, 'rev-parse', '--path-format=absolute', '--git-common-dir'), path.join(f.a, '.git'));
      git(f.a, 'worktree', 'remove', member);
    });
    await t.test('direct flags still allow the terminal restart', async () => {
      f.machine.options.nativeRequired = false;
      delete f.machine.options.nativeShellProjects;
      f.machine.options.nativePilotMembers = f.multi.repos;
      const next = await started(start('terminal', { worktree: lead.worktree, branch: lead.branch }));
      assert.notEqual(next.transport, 'native');
      assert.equal(next.repos.b.worktree, member);
      assert.equal(fs.existsSync(member), true);
    });
  } finally { await f.close(); }
});

test('shell authority follows the saved grant and each group checkout', async () => {
  const f = await fixture();
  try {
    enableNative(f);
    const { sub, worker } = await workerLaunch(f, 51, true, 'standalone');
    const child = await started(worker('shell'));
    const session = f.machine.sessions[child.name];
    const owner = f.machine.nativeOwners.owners.get(child.name);
    Object.assign(owner, { commandAccess: 'full', coordinatorShell: true });
    const authorize = () => require('../lib/native/shell').authorize(f.machine, session);
    assert.equal((await authorize()).cwd, child.worktree);
    const restarted = new MachineService(f.machine.options);
    restarted.sessions = JSON.parse(fs.readFileSync(restarted.sessionsPath, 'utf8'));
    nativeRunner(restarted, f.machine.nativeOwners.owners);
    assert.equal((await require('../lib/native/shell').authorize(restarted, restarted.sessions[child.name])).cwd, child.worktree);
    recordStopped(f.machine, f.machine.sessions[sub.name]);
    assert.equal((await authorize()).cwd, child.worktree);
    f.machine.sessions[sub.name] = { ...f.machine.sessions[sub.name], session_instance: 'replacement' };
    assert.equal((await authorize()).cwd, child.worktree);
    git(child.repos.b.worktree, 'switch', '-c', 'wrong-branch');
    await assert.rejects(authorize(), /coordinator shell unavailable/);
    git(child.repos.b.worktree, 'switch', child.branch);
    delete owner.commandAccess;
    assert.equal((await authorize()).cwd, child.worktree);
    delete owner.coordinatorShell;
    await assert.rejects(authorize(), /coordinator shell unavailable/);
    owner.commandAccess = 'full';
    session.comparison_launch = 'starting';
    await assert.rejects(authorize(), /coordinator shell unavailable/);
    session.comparison_launch = 'started';
    f.machine.options.nativeShellProjects = [];
    await assert.rejects(authorize(), /coordinator shell unavailable/);
  } finally { await f.close(); }
});

test('researcher and drafter authorize shell without gaining git writes', async () => {
  const f = await fixture();
  try {
    enableNative(f);
    const { worker } = await workerLaunch(f, 52, false);
    const child = await started(worker('shell-route'));
    const session = f.machine.sessions[child.name];
    const owner = f.machine.nativeOwners.owners.get(child.name);
    Object.assign(owner, { commandAccess: 'full', coordinatorShell: true });
    const call = operation => f.call('/v1/agent/git', { operation, paths: ['readme'], message: 'test' }, child.name);
    session.role = 'researcher';
    assert.equal((await call('authorize-coordinator-shell')).status, 200);
    assert.equal((await call('commit')).status, 403);
    session.role = 'worker'; session.purpose = 'planning';
    assert.equal((await call('authorize-coordinator-shell')).status, 200);
    assert.equal((await call('commit')).status, 403);
    delete owner.commandAccess; delete owner.coordinatorShell;
    assert.equal((await call('authorize-coordinator-shell')).status, 403);
    assert.equal((await call('commit')).status, 403);
  } finally { await f.close(); }
});

test('granted sessions read their group images and temporary images without widening card sources', async () => {
  const f = await fixture();
  try {
    enableNative(f);
    const { worker } = await workerLaunch(f, 53, true);
    const child = await started(worker('image'));
    const other = await started(worker('other-image'));
    const agent = f.machine.sessions[child.name];
    Object.assign(f.machine.nativeOwners.owners.get(child.name), { commandAccess: 'full', coordinatorShell: true });
    const temp = f.machine.tmpCleanup.ensureSessionDir(child.name);
    const otherTemp = f.machine.tmpCleanup.ensureSessionDir(other.name);
    const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
    const images = [path.join(child.repos.a.worktree, 'image.png'), path.join(child.repos.b.worktree, 'image.png'), path.join(temp, 'image.png'), path.join(other.repos.a.worktree, 'image.png'), path.join(otherTemp, 'image.png')];
    for (const image of images) fs.writeFileSync(image, png);
    const read = file => f.call('/v1/agent/attachment', { path: file }, child.name);
    for (const file of images.slice(0, 3)) { const result = await read(file); assert.equal(result.status, 200, JSON.stringify(result.body)); assert.equal(result.body.kind, 'image'); }
    for (const file of images.slice(3)) assert.equal((await read(file)).status, 422);
    const link = path.join(child.repos.a.worktree, 'outside.png'); fs.symlinkSync(images[3], link);
    assert.equal((await read(link)).status, 422);
    await assert.rejects(f.machine.copyImage(agent, { path: images[2] }), /source refused/);
    const owner = f.machine.nativeOwners.owners.get(child.name);
    agent.cli = 'pi'; agent.role = 'reviewer'; owner.commandAccess = 'read'; owner.coordinatorShell = false;
    assert.equal((await read(images[1])).body.kind, 'image');
  } finally { await f.close(); }
});

test('verifier shell reports launch pin and current commit in single and group checkouts', async t => {
  const f = await fixture();
  try {
    enableNative(f);
    for (const grouped of [false, true]) await t.test(grouped ? 'group' : 'single', async () => {
      const { worker } = await workerLaunch(f, grouped ? 55 : 54, grouped);
      const child = await started(worker('verifier-pin'));
      const session = f.machine.sessions[child.name]; session.role = 'verifier';
      Object.assign(f.machine.nativeOwners.owners.get(child.name), { commandAccess: 'full', coordinatorShell: true });
      const members = grouped ? Object.entries(child.repos).map(([alias, member]) => [alias, member.worktree]) : [['single', child.worktree]];
      const pin = {}, head = {};
      for (const [alias, cwd] of members) {
        pin[alias] = git(cwd, 'rev-parse', 'HEAD');
        git(cwd, 'switch', '--detach'); git(cwd, 'commit', '--allow-empty', '-m', 'different');
        head[alias] = git(cwd, 'rev-parse', 'HEAD'); assert.notEqual(head[alias], pin[alias]);
      }
      session.native_pin = grouped ? pin : pin.single;
      const result = await require('../lib/native/shell').authorize(f.machine, session);
      assert.deepEqual(result.pin, session.native_pin); assert.deepEqual(result.head, grouped ? head : head.single);
    });
  } finally { await f.close(); }
});

test('shell refuses changed records, builds and repositories', async () => {
  const f = await fixture();
  try {
    enableNative(f);
    const { worker } = await workerLaunch(f, 56, true, 'standalone');
    const child = await started(worker('refusals'));
    const session = f.machine.sessions[child.name], owner = f.machine.nativeOwners.owners.get(child.name);
    Object.assign(owner, { commandAccess: 'full', coordinatorShell: true });
    const authorize = () => require('../lib/native/shell').authorize(f.machine, session);
    await authorize();
    for (const [field, value] of [['status', 'stopped'], ['status', 'starting'], ['archived_pending', true], ['permission_mode', 'auto'], ['comparison_launch', 'starting'], ['comparison_build', { mode: 'standalone', run_id: 'changed' }]]) {
      const previous = session[field]; session[field] = value;
      await assert.rejects(authorize(), /coordinator shell unavailable/, field);
      session[field] = previous;
    }
    f.machine.sessions[child.name] = { ...session };
    await assert.rejects(authorize(), /coordinator shell unavailable/);
    f.machine.sessions[child.name] = session;
    f.machine.archivedThreads.add(child.thread_id);
    await assert.rejects(authorize(), /coordinator shell unavailable/);
    f.machine.archivedThreads.delete(child.thread_id);
    // Keep the recorded group internally consistent while pointing its second member at another repository.
    const originalGroup = session.multi_repo, originalMember = session.repos.b;
    session.multi_repo = { ...originalGroup, repos: originalGroup.repos.map(r => r.alias === 'b' ? { ...r, path: f.a } : r) };
    session.repos = { ...session.repos, b: { ...originalMember, path: f.a } };
    owner.buildBinding = require('../lib/native/build').binding(session);
    await assert.rejects(authorize(), /coordinator shell unavailable/);
  } finally { await f.close(); }
});

test('two threads on one group authorize only their own workspace', async () => {
  const f = await fixture();
  try {
    enableNative(f);
    const first = await workerLaunch(f, 57, true), second = await workerLaunch(f, 58, true);
    const a = await started(first.worker('own-a')), b = await started(second.worker('own-b'));
    const sa = f.machine.sessions[a.name], sb = f.machine.sessions[b.name];
    for (const s of [sa, sb]) Object.assign(f.machine.nativeOwners.owners.get(s.name), { commandAccess: 'full', coordinatorShell: true });
    const authorize = s => require('../lib/native/shell').authorize(f.machine, s);
    assert.equal((await authorize(sa)).cwd, a.worktree); assert.equal((await authorize(sb)).cwd, b.worktree);
    const saved = { worktree: sa.worktree, primary_worktree: sa.primary_worktree, repos: sa.repos };
    Object.assign(sa, { worktree: sb.worktree, primary_worktree: sb.primary_worktree, repos: sb.repos });
    await assert.rejects(authorize(sa), /coordinator shell unavailable/);
    Object.assign(sa, saved);
    assert.equal((await authorize(sa)).cwd, a.worktree);
  } finally { await f.close(); }
});

test('native group loads only the primary repository servers from its checkout', async t => {
  const f = await fixture();
  t.after(() => f.close());
  fs.writeFileSync(path.join(f.a, '.mcp.json'), JSON.stringify({ mcpServers: { primary: { command: 'example' } } }));
  fs.writeFileSync(path.join(f.b, '.mcp.json'), JSON.stringify({ mcpServers: { secondary: { command: 'example' } } }));
  fs.writeFileSync(path.join(f.root, 'bin', 'codex'), `#!${process.execPath}
const fs = require('node:fs');
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') console.log(JSON.stringify({ id, result: { userAgent: 'fixture' } }));
  if (method === 'thread/start') {
    fs.writeFileSync('group-servers', JSON.stringify(params.config.mcp_servers));
    console.log(JSON.stringify({ id, result: { thread: { id: 'thread-1' }, model: params.model } }));
  }
});
`, { mode: 0o700 });
  Object.assign(f.machine.options, { nativePilotProject: f.a, nativeShellProjects: [f.a], nativePilotProviders: ['codex'] });
  f.machine.cliStatus = () => ({ version: '0.180.0' });
  f.machine.launchEnv = () => [['PATH', path.join(f.root, 'bin')]];
  const session = { name: 'wc-group-lead', role: 'lead', cli: 'codex', model: 'test', account: 'fixture', thread_id: 'group', token: 'fixture-token',
    worktree: f.root, primary_worktree: f.a, repos: { a: { worktree: f.a }, b: { worktree: f.b } }, multi_repo: f.multi,
    permission_mode: 'bypass', codex_mode: 'unrestricted', session_instance: 'one', pane_generation: 1 };
  t.after(() => f.machine.nativeOwners.stopThread('group'));
  await require('../lib/native/lead').start(f.machine, session, { role: 'lead', project_dir: f.a, idle_start: true, multi_repo: f.multi },
    require('../../connectors').machine('codex'), '/unreadable', 'Fixture role.', 'lead');
  const servers = JSON.parse(fs.readFileSync(path.join(f.root, 'group-servers')));
  assert.ok(servers.project_primary);
  assert.equal(servers.project_secondary, undefined);
  assert.match(JSON.stringify(servers.project_primary), new RegExp(f.a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});

test('terminal group lead restarts natively only in its saved workspace', async t => {
  const f = await fixture();
  try {
    const lead = await started(f.start('lead', 'wc-group-terminal'));
    enableNative(f);
    f.machine.liveTmux = () => new Set([lead.name]);
    const restart = (label, extra = {}) => f.start('lead', `wc-group-${label}`, {
      cli: 'codex', model: 'gpt-5', worktree: lead.worktree, branch: lead.branch,
      restart_attempt: label, ...extra,
    });
    for (const [label, extra] of [
      ['group', { multi_repo: { ...f.multi, id: 'other' } }],
      ['folder', { worktree: path.join(f.root, 'other') }],
      ['branch', { branch: 'other' }],
    ]) await t.test(`refuses changed ${label}`, async () => {
      const result = await restart(label, extra);
      assert.equal(result.status, 409, JSON.stringify(result.body));
      assert.match(result.body.error, /workspace changed/);
    });
    await t.test('refuses a missing member without creating it', async () => {
      git(f.b, 'worktree', 'remove', lead.repos.b.worktree);
      const result = await restart('missing');
      assert.equal(result.status, 409, JSON.stringify(result.body));
      assert.match(result.body.error, /native restart checkout missing/);
      assert.equal(fs.existsSync(lead.repos.b.worktree), false);
      git(f.b, 'worktree', 'add', lead.repos.b.worktree, lead.branch);
    });
    await t.test('accepts an unpinned handover candidate', async () => {
      const next = await started(restart('handover', { idle_start: true }));
      assert.equal(next.transport, 'native');
      assert.equal(next.worktree, lead.worktree);
    });
    await t.test('accepts a pinned live restart', async () => {
      const next = await started(restart('live', { required_native_protocol: 1 }));
      assert.equal(next.transport, 'native');
      assert.equal(next.worktree, lead.worktree);
    });
  } finally { await f.close(); }
});

test('terminal assistant and project leads restart with their original special identity', async () => {
  const f = await fixture();
  try {
    const single = { multi_repo: undefined, project: 'a', project_dir: f.a };
    const assistant = { ...single, thread_id: 'assistant', assistant: true, prompt_role: 'assistant' };
    const project = { ...single, thread_id: 'project', project_lead: true, prompt_role: 'project-lead', project_machine: 'local' };
    await started(f.start('lead', 'wc-assistant-old', assistant));
    await started(f.start('lead', 'wc-project-old', project));
    enableNative(f);
    Object.assign(f.machine.options, { nativePilotSpecial: true, nativePilotProviders: ['codex'], nativePilotProject: [f.a, f.b] });
    const next = (name, input) => f.start('lead', name, { ...input, cli: 'codex', model: 'gpt-5', restart_attempt: name });
    assert.equal((await started(next('wc-assistant-new', assistant))).transport, 'native');
    const wrong = await next('wc-project-wrong', { ...project, project_dir: f.b });
    assert.equal(wrong.status, 409, JSON.stringify(wrong.body));
    assert.equal((await started(next('wc-project-new', project))).transport, 'native');
  } finally { await f.close(); }
});

test('group project lead uses native special tools after restart and starts a researcher', async t => {
  t.mock.method(require('../../connectors').machine('codex'), 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
  const f = await fixture();
  let hubServer;
  try {
    const special = { project_lead: true, prompt_role: 'project-lead', project_machine: 'local' };
    const old = await started(f.start('lead', 'wc-group-project-old', special));
    enableNative(f);
    Object.assign(f.machine.options, { nativePilotSpecial: true, nativePilotProviders: ['codex'] });
    f.machine.nativeStartupOptions = false;
    f.machine.config.agent_transport = 'native';
    const lead = await started(f.start('lead', 'wc-group-project-new', { ...special, cli: 'codex', model: 'gpt-5', restart_attempt: 'group-project' }));
    assert.equal(lead.transport, 'native');
    assert.equal(lead.branch, null);
    assert.equal(lead.worktree, old.worktree);
    const fresh = await started(f.start('lead', 'wc-group-project-fresh', { ...special, thread_id: 'abcdef012345', cli: 'codex', model: 'gpt-5' }));
    assert.equal(fresh.transport, 'native');
    const single = await started(f.start('lead', 'wc-single-project', { ...special, thread_id: 'abcdef012346', multi_repo: undefined, project: 'a', cli: 'codex', model: 'gpt-5' }));
    const owners = f.machine.nativeOwners.owners;
    const available = require('../lib/native/tools').available;
    const toolNames = session => available(owners.get(session.name).config.agentTools).map(tool => tool.name).sort();
    assert.deepEqual(toolNames(lead), toolNames(single));
    assert.ok(toolNames(lead).includes('wheelchair_project_lead_refresh'));
    assert.ok(toolNames(lead).includes('wheelchair_session_start'));
    const { Hub } = require('../../viewer/app/hub');
    const { startServer } = require('../../viewer/test/helpers/server');
    const hubState = path.join(f.root, 'hub-state');
    fs.mkdirSync(hubState);
    const hub = new Hub({ stateDir: hubState });
    await hub.state.init();
    await require('../../viewer/app/settings').update(hub, value => {
      value.project_leads = 'on';
      value.provider_orders.researcher = ['gpt'];
      value.multi_repo_projects.push({ ...f.multi, name: 'Fixture group', machine: 'far' });
    });
    const secret = 'fixture-secret';
    fs.writeFileSync(path.join(hubState, 'machines.json'), JSON.stringify({ far: { name: 'far', address: '127.0.0.1', port: f.port, secret } }));
    await hub.save({ id: lead.thread_id, local_run_id: 'fixture', project: 'multi:m', machine: 'far', project_lead: true,
      multi_repo: f.multi, worktree: lead.worktree, active_lead: lead.name, stub: false, archived: false,
      sessions: [{ ...lead, role: 'lead', live: true, ready: true, status: 'ready', queue: [] }],
      cards: [], asides: [], pinned: {}, queues: {}, sent: [], created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    f.machine.version = require('../../viewer/test/helpers/app-machine').REPO_HEAD;
    hubServer = await startServer({ stateDir: hubState, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_CODE_VERSION: f.machine.version } });
    f.machine.config.hub_url = hubServer.url;
    f.machine.secret = async () => secret;
    f.machine.pollStatus = async () => ({ version: f.machine.version, agent_transport: 'native',
      native_runtime_protocol: 1, ...require('../lib/native/selection').starts(f.machine),
      codex: { installed: true, logged_in: true, version: 'codex-cli 0.178.0' },
      accounts: [{ id: 'default-gpt', cli: 'codex', logged_in: true }] });
    const config = owners.get(lead.name).config;
    config.env.WHEELCHAIR_MACHINE_ORIGIN = `http://127.0.0.1:${f.port}`;
    const signal = new AbortController().signal;
    const journal = { identity: 'fixture', pending: [], append() {} };
    const execute = require('../lib/native/tools').create(config, journal, signal, {}, () => signal);
    const refreshed = JSON.parse(await execute('turn', 'refresh', 'wheelchair_project_lead_refresh', {}));
    assert.equal(refreshed.ok, true, JSON.stringify(refreshed));
    assert.deepEqual(Object.keys(refreshed.commits).sort(), ['a', 'b']);
    assert.equal(refreshed.commits.a, git(f.a, 'rev-parse', 'HEAD'));
    assert.equal(refreshed.commits.b, git(f.b, 'rev-parse', 'HEAD'));
    const request = JSON.parse(await execute('turn', 'researcher', 'wheelchair_session_start', {
      role: 'researcher', attempt: 'group-research', title: 'Research', brief: 'Research the group.',
    }));
    assert.ok(request.session?.name, JSON.stringify(request));
    const helper = f.machine.sessions[request.session.name];
    assert.equal(helper?.transport, 'native', JSON.stringify(request));
    assert.equal(helper.worktree, lead.worktree);
  } finally { if (hubServer) await hubServer.stop(); await f.close(); }
});
test('crashed terminal group lead restarts only when tmux confirms it absent', async () => {
  const f = await fixture();
  try {
    const old = await started(f.start('lead', 'wc-crashed-group'));
    enableNative(f);
    const restart = name => f.start('lead', name, { cli: 'codex', model: 'gpt-5', worktree: old.worktree, branch: old.branch });
    f.machine.liveTmux = () => null;
    const unknown = await restart('wc-crashed-unknown');
    assert.equal(unknown.status, 409, JSON.stringify(unknown.body));
    f.machine.liveTmux = () => new Set();
    const next = await started(restart('wc-crashed-next'));
    assert.equal(next.transport, 'native');
  } finally { await f.close(); }
});

test('native group restart adopts only a matching terminal lead plan and preserves it across handover', async t => {
  const f = await fixture();
  try {
    enableNative(f);
    Object.assign(f.machine.options, { nativePilotDocuments: '@thread', nativePilotProviders: ['codex'] });
    let index = 0;
    const prepare = async (plan = true) => {
      const thread_id = (++index).toString(16).padStart(12, '0');
      f.machine.nativeStartupOptions = false;
      f.machine.config.agent_transport = 'terminal';
      const old = await started(f.start('lead', `wc-plan-old-${index}`, { thread_id }));
      const folder = path.join(old.primary_worktree, 'docs', 'plans', 'example');
      fs.mkdirSync(folder, { recursive: true });
      fs.writeFileSync(path.join(folder, 'IDEA.md'), 'idea\n');
      if (plan) fs.writeFileSync(path.join(folder, 'PLAN.md'), '---\nslug: example\n---\n');
      git(old.primary_worktree, 'add', 'docs'); git(old.primary_worktree, 'commit', '-m', 'plan');
      f.machine.nativeStartupOptions = true;
      return { old, thread_id, start: (label, extra = {}) => f.start('lead', `wc-plan-${index}-${label}`, {
        thread_id, cli: 'codex', model: 'gpt-5', worktree: old.worktree, branch: old.branch, ...extra,
      }) };
    };
    await t.test('adopts a committed group plan', async () => {
      const p = await prepare();
      const next = await started(p.start('adopt', { restart_attempt: 'adopt', resume_plan: 'example' }));
      assert.equal(next.native_plan, 'example');
    });
    await t.test('adopts an idea without a plan', async () => {
      const p = await prepare(false);
      const next = await started(p.start('idea', { restart_attempt: 'idea', resume_plan: 'example' }));
      assert.equal(next.native_plan, 'example');
    });
    await t.test('a live handover passes the plan to its mapper', async () => {
      const p = await prepare();
      f.machine.liveTmux = () => new Set([p.old.name]);
      const next = await started(p.start('handover', { restart_attempt: 'handover', idle_start: true, resume_plan: 'example' }));
      assert.equal(next.native_plan, 'example');
      f.machine.liveTmux = () => new Set();
      const stopped = await f.call(`/v1/sessions/${p.old.name}/restart`, { action: 'stop', thread_id: p.thread_id });
      assert.equal(stopped.body.state, 'stopped');
      const activation = await f.call(`/v1/sessions/${next.name}/succession`, { action: 'activate', attempt_id: 'handover', thread_id: p.thread_id });
      assert.equal(activation.body.state, 'activated');
      const mapper = await started(f.start('mapper', 'wc-plan-mapper', { thread_id: p.thread_id, cli: 'codex', model: 'gpt-5', worktree: next.worktree, branch: next.branch, started_by: next.name }));
      assert.equal(mapper.native_plan, 'example');
      f.machine.liveTmux = () => new Set();
    });
    await t.test('a dropped handover leaves its assignment for a later start', async () => {
      const p = await prepare();
      f.machine.liveTmux = () => new Set([p.old.name]);
      const candidate = await started(p.start('dropped', { restart_attempt: 'dropped', idle_start: true, resume_plan: 'example' }));
      assert.equal(candidate.native_plan, 'example');
      f.machine.nativeOwners.stop = async launch => { f.machine.nativeOwners.owners.get(launch.name).stopped = true; return true; };
      const dropped = await f.call(`/v1/sessions/${candidate.name}/succession`, { action: 'abort', attempt_id: 'dropped', thread_id: p.thread_id });
      assert.equal(dropped.body.state, 'aborted');
      assert.equal(f.machine.sessions[candidate.name].status, 'stopped');
      f.machine.liveTmux = () => new Set();
      const next = await started(p.start('later', { restart_attempt: 'later' }));
      assert.equal(next.native_plan, 'example');
    });
    await t.test('unadoptable plan logs and does not stop the lead', async () => {
      const p = await prepare();
      const messages = [];
      const original = console.error;
      console.error = (...args) => messages.push(args.join(' '));
      try {
        const next = await started(p.start('bad', { restart_attempt: 'bad', resume_plan: 'not-present' }));
        assert.equal(next.native_plan, '@thread');
        assert.ok(messages.some(line => line.includes(next.name) && line.includes('existing plan could not be adopted')));
      } finally { console.error = original; }
    });
    await t.test('a saved assignment from another checkout refuses the restart', async () => {
      const other = await prepare();
      const dir = path.join(f.machine.stateDir, 'native-plans');
      const existing = new Set(fs.readdirSync(dir));
      await started(other.start('other-assignment', { restart_attempt: 'other-assignment', resume_plan: 'example' }));
      const otherNames = fs.readdirSync(dir).filter(name => !existing.has(name));
      assert.equal(otherNames.length, 1);
      const otherCheckout = JSON.parse(fs.readFileSync(path.join(dir, otherNames[0]), 'utf8')).checkout;
      const p = await prepare();
      const before = new Set(fs.readdirSync(dir));
      const previous = await started(p.start('assigned', { restart_attempt: 'assigned', resume_plan: 'example' }));
      assert.equal(previous.native_plan, 'example');
      const names = fs.readdirSync(dir).filter(name => !before.has(name));
      assert.equal(names.length, 1);
      const file = path.join(dir, names[0]);
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.notEqual(saved.checkout, otherCheckout);
      fs.writeFileSync(file, JSON.stringify({ ...saved, checkout: otherCheckout }));
      const result = await p.start('changed-assignment', { restart_attempt: 'changed-assignment', resume_plan: 'example' });
      assert.equal(result.status, 409);
      assert.match(result.body.error, /plan assignment changed/);
    });
    await t.test('a live lead gives no plan to a start that is not its handover', async () => {
      const p = await prepare();
      f.machine.liveTmux = () => new Set([p.old.name]);
      const next = await started(p.start('other', { restart_attempt: 'other', resume_plan: 'example' }));
      assert.equal(next.native_plan, '@thread');
      f.machine.liveTmux = () => new Set();
    });
  } finally { await f.close(); }
});

test('real-machine fixture tracks terminal lead liveness through start and stop', async () => {
  const { setupRealMachine } = require('../../viewer/test/helpers/real-machine');
  const { isStopped } = require('../lib/native/selection');
  const f = await setupRealMachine();
  try {
    const tmux = args => f.instance.tmux(args);
    const empty = tmux(['list-sessions', '-F', '#S']);
    assert.equal(empty.ok, false);
    assert.match(empty.stderr, /no server running/);
    assert.deepEqual([...f.instance.liveTmux()], []);
    const call = async (route, body) => {
      const response = await fetch(`http://127.0.0.1:${f.machine.port}${route}`, {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': f.machine.secret },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    };
    const name = 'wc-fixture-live-lead';
    const started = await call('/v1/sessions', { name, thread_id: 'fixture-live', role: 'lead', cli: 'claude', token: 'fixture', project: 'fixture', project_dir: f.project });
    assert.equal(started.status, 201);
    const lead = f.instance.sessions[name];
    assert.equal(lead.transport, 'terminal');
    assert.equal(tmux(['list-sessions', '-F', '#S']).stdout.trim(), name);
    assert.equal(tmux(['has-session', '-t', `=${name}`]).ok, true);
    assert.equal(isStopped(f.instance, lead), false);
    assert.equal(tmux(['new-session', '-d', '-s', 'wc-fixture-other']).ok, true);
    assert.equal(tmux(['new-session', '-d', '-s', 'wc-fixture-other']).ok, false);
    assert.deepEqual([...f.instance.liveTmux()].sort(), [name, 'wc-fixture-other'].sort());
    assert.equal(tmux(['has-session', '-t', '=wc-fixture-other']).ok, true);
    const missing = tmux(['kill-session', '-t', '=wc-missing']);
    assert.equal(missing.ok, false);
    assert.match(missing.stderr, /can't find session/);
    assert.equal(tmux(['kill-session', '-t', '=wc-fixture-other']).ok, true);
    const stopped = await call(`/v1/sessions/${name}/restart`, { action: 'stop', thread_id: 'fixture-live' });
    assert.equal(stopped.status, 200);
    assert.equal(stopped.body.state, 'stopped');
    assert.equal(isStopped(f.instance, lead), true);
    assert.equal(tmux(['has-session', '-t', `=${name}`]).ok, false);
    const killedAgain = tmux(['kill-session', '-t', `=${name}`]);
    assert.equal(killedAgain.ok, false);
    assert.match(killedAgain.stderr, /no server running/);
    const after = tmux(['list-sessions', '-F', '#S']);
    assert.equal(after.ok, false);
    assert.match(after.stderr, /no server running/);
    assert.deepEqual([...f.instance.liveTmux()], []);
  } finally { await f.close(); }
});

test('real-machine tmux fixtures keep sessions in separate roots', async () => {
  const { setupRealMachine } = require('../../viewer/test/helpers/real-machine');
  const { spawnSync } = require('node:child_process');
  const first = await setupRealMachine();
  let second;
  try {
    second = await setupRealMachine();
    const tmux = (fixture, ...args) => spawnSync(path.join(fixture.root, 'bin', 'tmux'), args, { encoding: 'utf8' });
    assert.notEqual(first.root, second.root);
    assert.equal(tmux(first, 'new-session', '-d', '-s', 'wc-shared-name').status, 0);
    assert.equal(tmux(second, 'list-sessions', '-F', '#S').status, 1);
    assert.equal(tmux(second, 'new-session', '-d', '-s', 'wc-shared-name').status, 0);
    assert.equal(tmux(first, 'kill-session', '-t', '=wc-shared-name').status, 0);
    assert.equal(tmux(first, 'has-session', '-t', '=wc-shared-name').status, 1);
    assert.equal(tmux(second, 'has-session', '-t', '=wc-shared-name').status, 0);
    assert.equal(tmux(second, 'list-sessions', '-F', '#S').stdout.trim(), 'wc-shared-name');
    assert.equal(tmux(second, 'kill-session', '-t', '=wc-shared-name').status, 0);
  } finally { if (second) await second.close(); await first.close(); }
});
