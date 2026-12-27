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
  return { root, a, b, machine, call, multi, start, close: async () => { await new Promise(resolve => server.close(resolve)); process.env.PATH = oldPath; } };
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
