'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync, spawnSync } = require('node:child_process');
const { MachineService, commandAsync } = require('../service');
const baseSwitch = require('../lib/base-switch');
const { makeTempSync } = require('../../test-support/run-dir');

const ID = '0123456789ab';
const BRANCH = `wc/${ID}`;
const gitIdentityArgs = () => [];
const run = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const configure = dir => { run(dir, 'config', 'user.name', 'Test'); run(dir, 'config', 'user.email', 'test@example.com'); };
function write(dir, files) {
  for (const [name, content] of Object.entries(files)) {
    if (content === null) fs.rmSync(path.join(dir, name));
    else { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), content); }
  }
}
function commit(dir, files, message) {
  write(dir, files); run(dir, 'add', '-A'); run(dir, 'commit', '-q', '--allow-empty', '-m', message);
  return run(dir, 'rev-parse', 'HEAD');
}
const BASE_FILES = { 'a.txt': 'one\ntwo\nthree\n', 'gone.txt': 'delete me\n', 'old-name.txt': 'a long enough file\nfor rename\ndetection to work\n', 'run.sh': '#!/bin/sh\n', 'data.bin': Buffer.from([0, 1, 2, 3]) };

// main, and dev one commit ahead of it, with two clones. Built once and copied for each fixture.
let built;
function template() {
  if (built) return built;
  const root = makeTempSync('base-switch-template-');
  const bare = path.join(root, 'remote.git'), other = path.join(root, 'other'), repo = path.join(root, 'repo');
  execFileSync('git', ['init', '-q', '--bare', '--initial-branch=main', bare]);
  execFileSync('git', ['clone', '-q', bare, other], { stdio: 'ignore' });
  configure(other);
  commit(other, BASE_FILES, 'start');
  run(other, 'push', '-q', 'origin', 'HEAD:main');
  run(other, 'checkout', '-q', '-b', 'dev');
  commit(other, { 'dev-only.txt': 'dev\n' }, 'only on dev');
  run(other, 'push', '-q', 'origin', 'dev');
  execFileSync('git', ['clone', '-q', bare, repo], { stdio: 'ignore' });
  configure(repo);
  return built = { bare, other, repo };
}

// A copy of the template; the thread's branch is cut from dev.
function repository(root, name) {
  const bare = path.join(root, `${name}.git`), other = path.join(root, `${name}-other`), repo = path.join(root, `${name}-repo`), worktree = path.join(root, `${name}-work`);
  const from = template();
  for (const [source, target] of [[from.bare, bare], [from.other, other], [from.repo, repo]]) fs.cpSync(source, target, { recursive: true });
  for (const clone of [other, repo]) run(clone, 'remote', 'set-url', 'origin', bare);
  run(repo, 'worktree', 'add', '-q', '--no-track', '-b', BRANCH, worktree, 'origin/dev');
  // Pushes a commit to a branch from somewhere else.
  const elsewhere = (branch, files, message) => {
    run(other, 'fetch', '-q', 'origin');
    run(other, 'checkout', '-q', '--detach', `origin/${branch}`);
    const sha = commit(other, files, message);
    run(other, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`);
    return sha;
  };
  const remote = branch => run(bare, 'for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`);
  return { bare, other, repo, worktree, elsewhere, remote };
}

function machine(stateDir) {
  const m = new MachineService({ stateDir });
  m.liveTmux = () => new Set();
  return m;
}

function fixture() {
  const root = makeTempSync('base-switch-');
  const f = { ...repository(root, 'one'), stateDir: path.join(root, 'state') };
  fs.mkdirSync(f.stateDir);
  f.m = machine(f.stateDir);
  f.lead = f.m.sessions[`wc-${ID}-lead`] = { name: `wc-${ID}-lead`, role: 'lead', thread_id: ID, status: 'ready', worktree: f.worktree, branch: BRANCH, default_branch: 'dev' };
  f.call = (action, extra = {}, deps = {}) => baseSwitch.run(f.m, { operation: 'op1', thread_id: ID, action, project: f.repo, from_base: 'dev', to_base: 'main', ...extra }, { commandAsync, gitIdentityArgs, ...deps });
  f.head = () => run(f.worktree, 'rev-parse', 'HEAD');
  f.status = () => run(f.worktree, 'status', '--porcelain', '--untracked-files=all');
  f.branch = () => run(f.worktree, 'symbolic-ref', '--short', 'HEAD');
  // A new service on the same state, as after a crash.
  f.reboot = () => { const sessions = f.m.sessions; f.m = machine(f.stateDir); f.m.sessions = sessions; };
  return f;
}
const work = f => commit(f.worktree, { 'mine.txt': 'mine\n' }, 'add mine');
const restored = (f, before) => {
  assert.equal(f.branch(), BRANCH);
  assert.equal(f.head(), before);
  assert.equal(f.status(), '');
  assert.equal(f.lead.default_branch, 'dev');
  assert.equal(baseSwitch.pending(f.m, ID), false);
};
const movedOnto = (f, result, base = 'main') => {
  assert.equal(result.outcome, 'moved', JSON.stringify(result));
  assert.equal(f.branch(), BRANCH);
  assert.equal(f.head(), result.tip);
  assert.equal(run(f.worktree, 'rev-parse', `${result.tip}^`), f.remote(base));
  assert.equal(f.status(), '');
  assert.equal(f.lead.default_branch, base);
};
// The thread and the new base edit the same line.
function conflicting(f) {
  commit(f.worktree, { 'a.txt': 'one\nthread\nthree\n' }, 'thread edits two');
  f.elsewhere('main', { 'a.txt': 'one\nmain\nthree\n' }, 'main edits two');
  return f.head();
}

test('dev to main leaves out the other commits of dev', async () => {
  const f = fixture(), before = work(f);
  const result = await f.call('start');
  movedOnto(f, result);
  assert.equal(result.before, before);
  assert.equal(result.remote_tip, null);
  assert.equal(fs.existsSync(path.join(f.worktree, 'dev-only.txt')), false);
  assert.equal(run(f.worktree, 'diff', '--name-only', 'origin/main', 'HEAD'), 'mine.txt');
  assert.deepEqual(result.commits.map(c => c.subject), ['add mine']);
  assert.match(run(f.worktree, 'log', '-1', '--format=%B'), /- add mine/);
  assert.equal(run(f.repo, 'rev-parse', `refs/wheelchair/base-switch/${ID}/op1/before`), before);
  assert.equal(JSON.parse(fs.readFileSync(f.m.sessionsPath, 'utf8'))[f.lead.name].default_branch, 'main');
  assert.deepEqual(await f.call('start'), result, 'a repeat answers the same');
  const status = await f.call('status');
  assert.deepEqual([status.step, status.pending, status.branch_tip, status.clean], ['moved', true, result.tip, true]);
});

test('an old base deleted on GitHub is read from its last fetched copy', async () => {
  const f = fixture(); work(f);
  run(f.other, 'push', '-q', 'origin', ':dev');
  movedOnto(f, await f.call('start'));
  assert.equal(run(f.worktree, 'diff', '--name-only', 'origin/main', 'HEAD'), 'mine.txt');
});

test('old-base merges, a worker merge and a conflict fix keep exactly the change of the thread', async () => {
  const f = fixture();
  commit(f.worktree, { 'gone.txt': null, 'a.txt': 'one\nthread\nthree\n' }, 'thread work');
  run(f.worktree, 'mv', 'old-name.txt', 'new-name.txt');
  fs.chmodSync(path.join(f.worktree, 'run.sh'), 0o755);
  commit(f.worktree, { 'data.bin': Buffer.from([0, 9, 8, 7]) }, 'rename, mode and binary');
  run(f.worktree, 'checkout', '-q', '-b', 'side');
  commit(f.worktree, { 'a.txt': 'one\nworker\nthree\n', 'worker.txt': 'worker\n' }, 'worker change');
  run(f.worktree, 'checkout', '-q', BRANCH);
  commit(f.worktree, { 'a.txt': 'one\nlead\nthree\n' }, 'lead change');
  assert.throws(() => run(f.worktree, 'merge', 'side'));
  commit(f.worktree, { 'a.txt': 'one\nlead and worker\nthree\n' }, 'fix the conflict');
  f.elsewhere('dev', { 'dev-later.txt': 'later\n' }, 'dev moves on');
  run(f.worktree, 'fetch', '-q', 'origin');
  run(f.worktree, 'merge', '-q', '--no-edit', 'origin/dev');
  const own = run(f.worktree, 'diff', '--raw', '--no-abbrev', '-M', run(f.worktree, 'merge-base', 'HEAD', 'origin/dev'), 'HEAD');
  assert.equal(own.split('\n').length, 6);
  const result = await f.call('start');
  movedOnto(f, result);
  assert.equal(run(f.worktree, 'diff', '--raw', '--no-abbrev', '-M', 'origin/main', 'HEAD'), own);
  assert.equal(result.commits.some(c => c.subject === 'only on dev' || c.subject === 'dev moves on'), false);
});

test('a conflict is reported, leftover markers are refused and continue commits the resolution', async () => {
  const f = fixture(), before = conflicting(f);
  const first = await f.call('start');
  assert.deepEqual(first, { outcome: 'conflicts', files: ['a.txt'], remote_tip: null });
  assert.equal(run(f.repo, 'rev-parse', BRANCH), before, 'the branch has not moved');
  assert.equal(f.lead.default_branch, 'dev');
  const markers = await f.call('continue');
  assert.deepEqual([markers.outcome, markers.code, markers.files], ['refused', 'conflict_markers', ['a.txt']]);
  assert.equal(run(f.repo, 'rev-parse', BRANCH), before);
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  const result = await f.call('continue');
  movedOnto(f, result);
  assert.equal(fs.readFileSync(path.join(f.worktree, 'a.txt'), 'utf8'), 'one\nboth\nthree\n');
  assert.match(run(f.worktree, 'log', '-1', '--format=%B'), /- thread edits two/);
  assert.deepEqual(await f.call('continue'), result);
});

test('abort after a conflict leaves branch, base and files as before', async () => {
  const f = fixture(), before = conflicting(f);
  await f.call('start');
  const answer = await f.call('abort');
  assert.deepEqual(answer, { outcome: 'aborted', new_work: false, ref: `refs/wheelchair/base-switch/${ID}/op1/after` });
  restored(f, before);
  assert.equal(fs.readFileSync(path.join(f.worktree, 'a.txt'), 'utf8'), 'one\nthread\nthree\n');
  assert.deepEqual(await f.call('abort'), answer);
});

test('a change the new base already has is reported as contained and the thread is restored', async () => {
  const f = fixture(), before = work(f);
  f.elsewhere('main', { 'mine.txt': 'mine\n' }, 'same change on main');
  assert.equal((await f.call('start')).outcome, 'contained');
  restored(f, before);

  const g = fixture(), old = conflicting(g);
  await g.call('start');
  write(g.worktree, { 'a.txt': 'one\nmain\nthree\n' });
  const answer = await g.call('continue');
  assert.deepEqual([answer.outcome, answer.new_work], ['contained', false]);
  restored(g, old);
});

test('a process killed after any git command resumes start to the same result', async () => {
  let kills = 0;
  for (let n = 1; ; n++) {
    const f = fixture(), before = work(f);
    let calls = 0, killed = false;
    // Dies once the Nth git command has run.
    const counting = async (...args) => {
      if (killed) throw new Error('killed');
      const result = await commandAsync(...args);
      if (++calls === n) { killed = true; throw new Error('killed'); }
      return result;
    };
    let result = await f.call('start', {}, { commandAsync: counting }).catch(() => null);
    const interrupted = killed;
    if (interrupted) { kills++; f.reboot(); result = await f.call('start'); }
    movedOnto(f, result);
    assert.equal(result.before, before);
    assert.equal(run(f.worktree, 'diff', '--name-only', 'origin/main', 'HEAD'), 'mine.txt');
    assert.equal(run(f.repo, 'rev-parse', `refs/wheelchair/base-switch/${ID}/op1/before`), before);
    if (!interrupted) break;
  }
  assert.ok(kills > 10, `only ${kills} kill points`);
});

const killAt = step => ({ fault: saved => { if (saved === step) throw new Error(`killed at ${step}`); } });

test('a process killed after each saved step resumes to the same result', async () => {
  for (const step of ['backup', 'replay', 'move', 'record', 'moved']) {
    const f = fixture(), before = work(f);
    await assert.rejects(f.call('start', {}, killAt(step)), /killed at/);
    f.reboot();
    const result = await f.call('start');
    movedOnto(f, result);
    assert.equal(result.before, before);
  }
  for (const step of ['restoring', 'aborted']) {
    const f = fixture(), before = work(f);
    await f.call('start');
    write(f.worktree, { 'edit.txt': 'kept\n' });
    await assert.rejects(f.call('abort', {}, killAt(step)), /killed at/);
    f.reboot();
    const answer = await f.call('abort');
    assert.equal(answer.new_work, true);
    restored(f, before);
    assert.equal(run(f.repo, 'show', `${answer.ref}:edit.txt`), 'kept');
  }
  const f = fixture(); conflicting(f);
  await assert.rejects(f.call('start', {}, killAt('conflicts')), /killed at/);
  f.reboot();
  assert.deepEqual((await f.call('start')).files, ['a.txt']);
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  await assert.rejects(f.call('continue', {}, killAt('move')), /killed at/);
  f.reboot();
  movedOnto(f, await f.call('continue'));
});

function published(f) {
  const before = work(f);
  run(f.worktree, 'push', '-q', 'origin', BRANCH);
  return before;
}

test('a commit pushed by someone else after phase 1 is not overwritten', async () => {
  const f = fixture(), before = published(f);
  const moved = await f.call('start');
  assert.equal(moved.remote_tip, before);
  const theirs = f.elsewhere(BRANCH, { 'theirs.txt': 'theirs\n' }, 'their commit');
  const answer = await f.call('push', { commit: moved.tip });
  assert.deepEqual([answer.outcome, answer.remote], ['not_pushed', 'other']);
  assert.equal(f.remote(BRANCH), theirs);
  assert.equal((await f.call('abort')).outcome, 'aborted', 'GitHub does not have the moved branch');
  restored(f, before);
});

test('abort after new commits and uncommitted edits keeps both at after', async () => {
  const f = fixture(), before = work(f);
  await f.call('start');
  const fix = commit(f.worktree, { 'fix.txt': 'fix\n' }, 'fix on the moved branch');
  write(f.worktree, { 'a.txt': 'edited\n', 'untracked.txt': 'new\n' });
  const answer = await f.call('abort');
  assert.equal(answer.new_work, true);
  restored(f, before);
  run(f.repo, 'merge-base', '--is-ancestor', fix, answer.ref);
  assert.equal(run(f.repo, 'show', `${answer.ref}:a.txt`), 'edited');
  assert.equal(run(f.repo, 'show', `${answer.ref}:untracked.txt`), 'new');
  assert.equal(fs.existsSync(path.join(f.worktree, 'untracked.txt')), false);

  const g = fixture(); work(g);
  await g.call('start');
  assert.equal((await g.call('abort')).new_work, false);
});

test('a lost push reply is read back', async () => {
  // Runs the push, or not, and reports a failure either way.
  const lost = (send, meanwhile) => async (program, args, options) => {
    if (!args.includes('push')) return commandAsync(program, args, options);
    meanwhile?.();
    if (send) await commandAsync(program, args, options);
    return { ok: false, status: 1, stdout: '', stderr: 'connection lost' };
  };
  const f = fixture(); published(f);
  const moved = await f.call('start');
  assert.equal((await f.call('push', { commit: moved.before })).code, 'not_tip');
  const old = await f.call('push', { commit: moved.tip }, { commandAsync: lost(false) });
  assert.deepEqual(old, { outcome: 'not_pushed', remote: 'old', reason: 'connection lost' });
  assert.deepEqual(await f.call('push', { commit: moved.tip }, { commandAsync: lost(true) }), { outcome: 'pushed' });
  assert.equal(f.remote(BRANCH), moved.tip);
  assert.deepEqual(await f.call('push', { commit: moved.tip }), { outcome: 'pushed' });
  assert.equal((await f.call('abort')).code, 'pushed');
  assert.deepEqual(await f.call('clear'), { outcome: 'cleared' });
  assert.equal(baseSwitch.pending(f.m, ID), false);

  const g = fixture(); published(g);
  const next = await g.call('start');
  const other = await g.call('push', { commit: next.tip }, { commandAsync: lost(false, () => g.elsewhere(BRANCH, { 'theirs.txt': 'x\n' }, 'theirs')) });
  assert.equal(other.remote, 'other');
  const gone = async (program, args, options) => args.includes('ls-remote') ? { ok: false, status: 1, stdout: '', stderr: 'offline' } : commandAsync(program, args, options);
  assert.equal((await g.call('push', { commit: next.tip }, { commandAsync: gone })).remote, 'unreadable');
});

const journal = f => fs.readFileSync(path.join(f.stateDir, 'base-switches', `${ID}.json`), 'utf8');

test('check answers what push and abort would, and changes nothing', async () => {
  const f = fixture(), before = published(f);
  const moved = await f.call('start');
  const state = () => ({ refs: run(f.repo, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', 'refs/wheelchair'), head: f.head(), status: f.status(), journal: journal(f) });
  const check = async extra => {
    const was = state(), answer = await f.call('check', extra);
    assert.deepEqual(state(), was, JSON.stringify(answer));
    return answer;
  };
  assert.deepEqual(await check({ commit: moved.tip }), { outcome: 'ready' });
  assert.deepEqual(await check(), { outcome: 'ready' });
  assert.equal((await check({ commit: before })).code, 'not_tip');
  write(f.worktree, { 'loose.txt': 'x\n' });
  assert.equal((await check({ commit: moved.tip })).code, 'uncommitted');
  fs.rmSync(path.join(f.worktree, 'loose.txt'));
  fs.renameSync(f.bare, `${f.bare}.gone`);
  const unreadable = await check({ commit: moved.tip });
  assert.deepEqual([unreadable.outcome, unreadable.remote], ['not_pushed', 'unreadable']);
  assert.equal((await check()).code, 'unreachable');
  assert.deepEqual(await check({ offline_ok: true }), { outcome: 'ready' });
  fs.renameSync(`${f.bare}.gone`, f.bare);
  f.elsewhere(BRANCH, { 'theirs.txt': 'x\n' }, 'theirs');
  const other = await check({ commit: moved.tip });
  assert.deepEqual([other.outcome, other.remote], ['not_pushed', 'other']);

  // The push lands but its result is never read, so the journal still says pushing.
  const g = fixture(); published(g);
  const next = await g.call('start');
  let sent = false;
  const blind = async (program, args, options) => {
    if (sent && args.includes('ls-remote')) return { ok: false, status: 1, stdout: '', stderr: 'offline' };
    if (!args.includes('push')) return commandAsync(program, args, options);
    await commandAsync(program, args, options);
    sent = true;
    return { ok: false, status: 1, stdout: '', stderr: 'connection lost' };
  };
  assert.equal((await g.call('push', { commit: next.tip }, { commandAsync: blind })).remote, 'unreadable');
  assert.equal((await g.call('check')).code, 'pushed');
  commit(g.worktree, { 'later.txt': 'x\n' }, 'later');
  assert.deepEqual(await g.call('check', { commit: g.head() }), { outcome: 'pushed' }, 'GitHub has a commit this switch sent');
  assert.equal(g.remote(BRANCH), next.tip);
});

test('the push sends only the branch, whatever push.followTags says', async () => {
  const f = fixture(); published(f);
  const moved = await f.call('start');
  run(f.repo, 'config', 'push.followTags', 'true');
  run(f.worktree, 'tag', '-a', 'v1', '-m', 'v1');
  assert.deepEqual(await f.call('push', { commit: moved.tip }), { outcome: 'pushed' });
  assert.equal(f.remote(BRANCH), moved.tip);
  assert.equal(run(f.bare, 'for-each-ref', 'refs/tags'), '');
});

test('an invalid branch name is answered as invalid', async () => {
  const f = fixture(); work(f);
  assert.deepEqual(await f.call('start', { to_base: 'a..b' }), { outcome: 'refused', code: 'invalid', reason: "That isn't a valid branch name." });
  assert.equal(baseSwitch.pending(f.m, ID), false);
});

const everything = f => ({
  refs: run(f.repo, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/heads', 'refs/wheelchair'),
  head: f.head(), status: f.status(), sessions: JSON.stringify(f.m.sessions),
  journal: fs.existsSync(path.join(f.stateDir, 'base-switches', `${ID}.json`)),
});
// A branch that conflicts with the thread's branch, for leaving an operation half done.
function divergent(f) {
  run(f.worktree, 'checkout', '-q', '-b', 'side');
  const side = commit(f.worktree, { 'a.txt': 'side\n' }, 'side');
  run(f.worktree, 'checkout', '-q', BRANCH);
  commit(f.worktree, { 'a.txt': 'mine\n' }, 'mine');
  return side;
}

for (const [name, code, setup, extra] of [
  ['uncommitted changes', 'uncommitted', f => write(f.worktree, { 'loose.txt': 'x\n' })],
  ['a merge', 'operation_in_progress', f => { divergent(f); assert.throws(() => run(f.worktree, 'merge', 'side')); }],
  ['a cherry-pick', 'operation_in_progress', f => { const side = divergent(f); assert.throws(() => run(f.worktree, 'cherry-pick', side)); }],
  ['a revert', 'operation_in_progress', f => { const first = commit(f.worktree, { 'a.txt': 'x\n' }, 'x'); commit(f.worktree, { 'a.txt': 'y\n' }, 'y'); assert.throws(() => run(f.worktree, 'revert', '--no-edit', first)); }],
  ['a rebase', 'operation_in_progress', f => { divergent(f); assert.throws(() => run(f.worktree, 'rebase', 'side')); }],
  ['remote commits this checkout lacks', 'remote_ahead', f => { published(f); f.elsewhere(BRANCH, { 'theirs.txt': 'x\n' }, 'theirs'); }],
  ['a missing base', 'base_missing', () => {}, { to_base: 'nope' }],
  ['a hidden base', 'hidden', () => {}, { to_base: 'wc/other' }],
  ['the same base', 'same_base', () => {}, { to_base: 'dev' }],
  ['another live session', 'live_session', f => { f.m.sessions.helper = { name: `wc-${ID}-worker`, role: 'worker', thread_id: ID, status: 'starting' }; }],
  ['a git operation under way', 'git_busy', f => f.m.threadGitOperations.set(ID, 1)],
]) {
  test(`start refuses ${name} and changes nothing`, async () => {
    const f = fixture(); work(f); setup(f);
    const before = everything(f);
    const answer = await f.call('start', extra);
    assert.equal(answer.outcome, 'refused', JSON.stringify(answer));
    assert.equal(answer.code, code, answer.reason);
    assert.deepEqual(everything(f), before);
    assert.equal(baseSwitch.pending(f.m, ID), false);
  });
}

test('a never-pushed branch and a branch with no change of its own', async () => {
  const f = fixture();
  const result = await f.call('start');
  assert.equal(result.nothing_to_replay, true);
  assert.equal(result.remote_tip, null);
  assert.deepEqual(result.commits, []);
  assert.equal(result.tip, f.remote('main'));
  assert.equal(f.head(), result.tip);
  assert.equal(f.branch(), BRANCH);
  assert.equal(f.lead.default_branch, 'main');
  assert.equal(f.remote(BRANCH), '');
});

test('while a switch is pending, push, pr, helper starts and round starts are refused', async () => {
  const f = fixture(); conflicting(f);
  f.m.startNamed = async input => ({ ...input, status: 'ready' });
  const worker = n => f.m.start({ name: `wc-${ID}-worker-${n}`, role: 'worker', thread_id: ID, cli: 'codex', token: 'x' });
  await f.call('start');
  await assert.rejects(worker(1), { status: 409, message: 'a base switch is under way' });
  assert.equal((await f.m.start({ name: `${f.lead.name}-2`, role: 'lead', thread_id: ID, cli: 'codex', token: 'x' })).status, 'ready');
  const refusePush = async () => {
    for (const operation of ['push', 'pr']) await assert.rejects(f.m.git(f.lead, { operation, args: [] }), { status: 409, message: 'a base switch is pending' });
  };
  await refusePush();
  f.m.authorize = async () => {};
  const server = http.createServer((req, res) => f.m.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const post = async (route, body) => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, body: await response.json() };
  };
  try {
    const round = { operation: 'r', thread_id: ID, project: f.repo, n: 2, from: BRANCH, to: `wc/new-r2/${ID}`, slug: null, heads: {} };
    const refused = await post('/v1/thread-round', round);
    assert.equal(refused.status, 409);
    assert.match(refused.body.error, /a base switch is pending/);
    write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
    const moved = await post('/v1/base-switch', { operation: 'op1', thread_id: ID, action: 'continue', project: f.repo, from_base: 'dev', to_base: 'main' });
    assert.equal(moved.body.outcome, 'moved', JSON.stringify(moved.body));
  } finally { await new Promise(resolve => server.close(resolve)); }
  assert.equal((await worker(2)).status, 'ready');
  await refusePush();
  await f.call('clear');
  assert.equal((await f.m.git(f.lead, { operation: 'push', args: ['origin', BRANCH] })).ok, true);
});

test('in a multi-repo thread only the named member moves', async () => {
  const f = fixture(), second = repository(path.dirname(f.repo), 'two');
  const members = [{ alias: 'a', path: f.repo, default_branch: 'dev', base_branch: 'dev' }, { alias: 'b', path: second.repo, default_branch: 'dev', base_branch: 'dev' }];
  Object.assign(f.lead, { multi_repo: { id: 'group', primary: 'a', repos: members }, primary_worktree: f.worktree,
    repos: { a: { path: f.repo, worktree: f.worktree, branch: BRANCH, default_branch: 'dev' }, b: { path: second.repo, worktree: second.worktree, branch: BRANCH, default_branch: 'dev' } } });
  work(f);
  const other = commit(second.worktree, { 'other.txt': 'x\n' }, 'other member');
  movedOnto(f, await f.call('start', { alias: 'a', project: 'multi:group' }));
  assert.equal(run(second.worktree, 'rev-parse', 'HEAD'), other);
  assert.deepEqual(f.lead.multi_repo.repos.map(r => [r.default_branch, r.base_branch]), [['main', 'main'], ['dev', 'dev']]);
  assert.deepEqual([f.lead.repos.a.default_branch, f.lead.repos.b.default_branch], ['main', 'dev']);
});

test('abort with offline_ok works with the remote gone', async () => {
  const f = fixture(), before = published(f);
  await f.call('start');
  fs.renameSync(f.bare, `${f.bare}.gone`);
  assert.equal((await f.call('abort')).code, 'unreachable');
  assert.equal(baseSwitch.pending(f.m, ID), true);
  assert.equal((await f.call('abort', { offline_ok: true })).outcome, 'aborted');
  restored(f, before);
});

// `dev`, and so the thread's branch, ignores these; `main` does not.
function ignoring(f, rules = '.env\nout/\n*.log\n') {
  f.elsewhere('dev', { '.gitignore': rules }, 'ignore rules');
  run(f.worktree, 'fetch', '-q', 'origin');
  run(f.worktree, 'merge', '-q', '--ff-only', 'origin/dev');
}
const IGNORED = { '.env': 'secret\n', 'out/x': 'built\n', 'conf/local.log': 'log\n' };
const onDisk = (f, files = IGNORED) => {
  for (const [name, content] of Object.entries(files)) assert.equal(fs.readFileSync(path.join(f.worktree, name), 'utf8'), content, name);
};
const tracked = (f, ref) => run(f.worktree, 'ls-tree', '-r', '--name-only', ref).split('\n');
const show = (f, spec) => run(f.repo, 'show', spec);
// A thread with tracked files in `conf`, a conflict with main, and ignored files on disk.
function ignoredConflict(f) {
  ignoring(f);
  commit(f.worktree, { 'conf/app.txt': 'app\n' }, 'add conf');
  const before = conflicting(f);
  write(f.worktree, IGNORED);
  return before;
}

// Files that are not plainly committed, as a table: a row is the file's state, a column a command.
const disk = (f, name) => {
  try { return fs.readFileSync(path.join(f.worktree, name), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
};
const held = (f, ref, name) => tracked(f, ref).includes(name) ? `${show(f, `${ref}:${name}`)}\n` : null;
const put = (name, content) => f => write(f.worktree, { [name]: content });
const stage = (name, then) => f => { write(f.worktree, { [name]: 'staged\n' }); run(f.worktree, 'add', name); then?.(f); };
// A file ignored at the start: the same on disk everywhere, in no commit and no ref.
const ignoredRow = (row, name, content, extra = {}) => ({ row, name, group: 'quiet', make: () => {}, ...extra,
  cont: { disk: content, tip: null, named: extra.named }, abort: { disk: content, after: null, parent: null }, finish: { disk: content } });
// `make` puts the file in its state once the switch has stopped on the conflict or moved. Every cell
// can occur. `group` is the abort switch a row shares: `new_work` is one answer for a whole switch.
const ROWS = [
  { row: 'a: staged', name: 'a.new', group: 'loud', make: stage('a.new'),
    cont: { disk: 'staged\n', tip: 'staged\n' }, abort: { disk: null, after: 'staged\n', parent: 'staged\n' }, finish: { disk: 'staged\n', refused: true } },
  { row: 'b: staged then changed', name: 'b.new', group: 'loud', make: stage('b.new', put('b.new', 'working\n')),
    cont: { disk: 'working\n', tip: 'working\n' }, abort: { disk: null, after: 'working\n', parent: 'staged\n' }, finish: { disk: 'working\n', refused: true } },
  { row: 'c: staged then deleted', name: 'c.new', group: 'loud', make: stage('c.new', f => fs.rmSync(path.join(f.worktree, 'c.new'))),
    cont: { disk: null, tip: null }, abort: { disk: null, after: null, parent: 'staged\n' }, finish: { disk: null, refused: true } },
  { row: 'd: untracked', name: 'd.new', group: 'loud', make: put('d.new', 'new\n'),
    cont: { disk: 'new\n', tip: null, named: 'd.new' }, abort: { disk: null, after: 'new\n', parent: null }, finish: { disk: 'new\n', refused: true } },
  { row: 'd: an untracked folder', name: 'dir/one', group: 'loud', make: f => write(f.worktree, { 'dir/one': 'one\n', 'dir/two': 'two\n' }),
    cont: { disk: 'one\n', tip: null, named: 'dir/' }, abort: { disk: null, after: 'one\n', parent: null }, finish: { disk: 'one\n', refused: true } },
  ignoredRow('e: ignored by the old base', '.env', 'secret\n'),
  ignoredRow('e: in a wholly ignored folder', 'out/x', 'built\n'),
  ignoredRow('e2: ignored, beside tracked files', 'conf/local.log', 'log\n'),
  ignoredRow('e3: ignored, staged during the switch', 'x.log', 'forced\n', { make: f => run(f.worktree, 'add', '-f', 'x.log'), named: 'x.log' }),
  // Alone on abort: this file by itself must be saved and counted.
  { row: 'f: ignored by the new base, tracked by the old tip', name: 'dev-only.txt', group: 'overwritten', make: put('dev-only.txt', 'rewritten\n'),
    cont: { disk: 'rewritten\n', tip: null }, abort: { disk: 'dev\n', after: 'rewritten\n', parent: null }, finish: { disk: 'rewritten\n' } },
  { row: 'f2: ignored by the new base only', name: 'main-only.ign', group: 'quiet', make: put('main-only.ign', 'theirs\n'),
    cont: { disk: 'theirs\n', tip: null }, abort: { disk: 'theirs\n', after: null, parent: null }, finish: { disk: 'theirs\n' } },
];
// The one setup: dev ignores some names, main others, and the files ignored at the start are there.
async function tableSwitch(conflict) {
  const f = fixture();
  ignoring(f);
  f.elsewhere('main', { '.gitignore': 'dev-only.txt\nmain-only.ign\n' }, 'main ignores others');
  commit(f.worktree, { 'conf/app.txt': 'app\n' }, 'add conf');
  const before = conflict ? conflicting(f) : f.head();
  write(f.worktree, { '.env': 'secret\n', 'out/x': 'built\n', 'conf/local.log': 'log\n', 'x.log': 'forced\n' });
  const started = await f.call('start');
  assert.equal(started.outcome, conflict ? 'conflicts' : 'moved', JSON.stringify(started));
  return { f, before, started };
}
const afterRef = f => run(f.repo, 'for-each-ref', `refs/wheelchair/base-switch/${ID}/op1/after`);

test('table, --continue: what is committed, left on disk and named', async () => {
  const { f } = await tableSwitch(true);
  for (const row of ROWS) row.make(f);
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  const moved = await f.call('continue');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  for (const { row, name, cont } of ROWS) {
    assert.equal(disk(f, name), cont.disk, `${row}: disk`);
    assert.equal(held(f, moved.tip, name), cont.tip, `${row}: commit`);
  }
  assert.deepEqual([...moved.untracked].sort(), ROWS.filter(r => r.name !== 'x.log').map(r => r.cont.named).filter(Boolean).sort());
  assert.deepEqual(moved.unstaged, ['x.log']);
  assert.equal(afterRef(f), '');
});

for (const [column, conflict] of [['--abort from a conflict', true], ['--abort after a clean move', false]]) {
  test(`table, ${column}: what is saved at after and left on disk`, async () => {
    for (const [group, newWork] of [['loud', true], ['quiet', false], ['overwritten', true]]) {
      const { f, before } = await tableSwitch(conflict);
      const rows = ROWS.filter(r => r.group === group);
      for (const row of rows) row.make(f);
      const answer = await f.call('abort');
      assert.deepEqual([answer.outcome, answer.new_work], ['aborted', newWork], group);
      assert.equal(f.head(), before);
      assert.equal(f.branch(), BRANCH);
      for (const { row, name, abort } of rows) {
        assert.equal(disk(f, name), abort.disk, `${row}: disk`);
        assert.equal(held(f, answer.ref, name), abort.after, `${row}: after`);
        assert.equal(held(f, `${answer.ref}^`, name), abort.parent, `${row}: after^`);
        assert.equal(held(f, BRANCH, name), name === 'dev-only.txt' ? 'dev\n' : null, `${row}: branch`);
      }
    }
  });
}

test('table, --finish: what refuses it, and what the pushed branch holds', async () => {
  const { f, started } = await tableSwitch(false);
  const tip = started.tip;
  // One at a time, so each refusal is that row's own.
  for (const { row, name, make, finish } of ROWS.filter(r => r.finish.refused)) {
    make(f);
    assert.equal((await f.call('check', { commit: tip })).code, 'uncommitted', row);
    assert.equal(disk(f, name), finish.disk, `${row}: disk`);
    const top = name.split('/')[0];
    run(f.worktree, 'rm', '-r', '--cached', '-q', '-f', '--ignore-unmatch', top);
    fs.rmSync(path.join(f.worktree, top), { recursive: true, force: true });
  }
  assert.equal(f.remote(BRANCH), '');
  const ready = ROWS.filter(r => !r.finish.refused);
  for (const row of ready) row.make(f);
  assert.deepEqual(await f.call('check', { commit: tip }), { outcome: 'ready' });
  assert.deepEqual(await f.call('push', { commit: tip }), { outcome: 'pushed' });
  assert.equal(f.remote(BRANCH), tip);
  for (const { row, name, finish } of ready) {
    assert.equal(disk(f, name), finish.disk, `${row}: disk`);
    assert.equal(held(f, f.remote(BRANCH), name), null, `${row}: pushed`);
  }
  assert.equal(afterRef(f), '');
});

test('a change the new base already has leaves the ignored files on disk and counts no new work', async () => {
  const f = fixture(); ignoring(f);
  const before = commit(f.worktree, { 'conf/app.txt': 'app\n' }, 'add conf');
  f.elsewhere('main', { 'conf/app.txt': 'app\n' }, 'same change on main');
  write(f.worktree, IGNORED);
  const answer = await f.call('start');
  assert.deepEqual([answer.outcome, answer.new_work], ['contained', false], JSON.stringify(answer));
  assert.equal(f.head(), before);
  onDisk(f);
  assert.deepEqual(tracked(f, answer.ref).filter(name => Object.hasOwn(IGNORED, name)), []);
});

test('a file made while resolving is left uncommitted and named, also on a repeat', async () => {
  const f = fixture(); conflicting(f);
  await f.call('start');
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n', 'scratch.tmp': 'notes\n' });
  const moved = await f.call('continue');
  assert.deepEqual(moved.untracked, ['scratch.tmp'], JSON.stringify(moved));
  assert.equal(tracked(f, 'HEAD').includes('scratch.tmp'), false);
  onDisk(f, { 'scratch.tmp': 'notes\n' });
  f.reboot();
  assert.deepEqual(await f.call('continue'), moved);
});

test('an ignored name with pattern characters and a space is that one file only', async () => {
  const f = fixture(); ignoring(f, 'we\\[i\\]rd \\*.env\n');
  conflicting(f);
  write(f.worktree, { 'we[i]rd *.env': 'secret\n' });
  await f.call('start');
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n', 'weird x.env': 'other\n' });
  const moved = await f.call('continue');
  assert.deepEqual(moved.untracked, ['weird x.env'], JSON.stringify(moved));
  const answer = await f.call('abort');
  onDisk(f, { 'we[i]rd *.env': 'secret\n' });
  assert.equal(tracked(f, answer.ref).includes('we[i]rd *.env'), false);
  assert.equal(show(f, `${answer.ref}:weird x.env`), 'other');
});

test('an abort counts a change that is only staged, and keeps a new ignored file added by force', async () => {
  const g = fixture(); work(g);
  await g.call('start');
  write(g.worktree, { 'mine.txt': 'staged\n' });
  run(g.worktree, 'add', 'mine.txt');
  write(g.worktree, { 'mine.txt': 'mine\n' });
  const only = await g.call('abort');
  assert.equal(only.new_work, true);
  assert.equal(show(g, `${only.ref}^:mine.txt`), 'staged');

  const f = fixture(); ignoring(f); work(f);
  await f.call('start');
  write(f.worktree, { 'x.log': 'forced\n' });
  run(f.worktree, 'add', '-f', 'x.log');
  const answer = await f.call('abort');
  assert.equal(answer.new_work, true);
  assert.equal(show(f, `${answer.ref}:x.log`), 'forced');
});

test('an abort with unmerged paths keeps a staged and edited file in both versions', async () => {
  const f = fixture(); conflicting(f);
  await f.call('start');
  write(f.worktree, { 'gone.txt': 'staged\n' });
  run(f.worktree, 'add', 'gone.txt');
  write(f.worktree, { 'gone.txt': 'working\n' });
  assert.equal(run(f.worktree, 'diff', '--name-only', '--diff-filter=U'), 'a.txt');
  const answer = await f.call('abort');
  assert.equal(answer.new_work, true);
  assert.equal(show(f, `${answer.ref}:gone.txt`), 'working');
  assert.equal(show(f, `${answer.ref}^:gone.txt`), 'staged');
  assert.match(show(f, `${answer.ref}:a.txt`), /^<<<<<<< /m);
});

test('an abort killed after any git command resumes and keeps the same after', async () => {
  let saved = 0;
  for (let n = 1; ; n++) {
    const f = fixture(); ignoring(f);
    const before = work(f);
    write(f.worktree, { '.env': 'secret\n' });
    await f.call('start');
    write(f.worktree, { 'a.txt': 'staged\n' });
    run(f.worktree, 'add', 'a.txt');
    run(f.worktree, 'add', '-f', '.env');
    write(f.worktree, { 'a.txt': 'working\n' });
    let calls = 0, killed = false;
    const counting = async (...args) => {
      if (killed) throw new Error('killed');
      const result = await commandAsync(...args);
      if (++calls === n) { killed = true; throw new Error('killed'); }
      return result;
    };
    let answer = await f.call('abort', {}, { commandAsync: counting }).catch(() => null);
    const interrupted = killed;
    if (interrupted) {
      // Once `restoring` is saved, `after` is settled.
      const step = JSON.parse(journal(f)).members.primary.step;
      const after = step === 'restoring' ? run(f.repo, 'rev-parse', `refs/wheelchair/base-switch/${ID}/op1/after`) : null;
      f.reboot();
      answer = await f.call('abort');
      if (after) { saved++; assert.equal(run(f.repo, 'rev-parse', answer.ref), after, `kill ${n}`); }
    }
    assert.equal(show(f, `${answer.ref}:a.txt`), 'working', `kill ${n}`);
    assert.equal(show(f, `${answer.ref}^:a.txt`), 'staged', `kill ${n}`);
    restored(f, before);
    onDisk(f, { '.env': 'secret\n' });
    if (!interrupted) break;
  }
  assert.ok(saved > 5, `only ${saved} kill points after restoring was saved`);
});

test('the excludes file of the user still applies beside the saved list', async () => {
  const f = fixture();
  const excludes = path.join(path.dirname(f.repo), 'excludes');
  fs.writeFileSync(excludes, '*.swp');
  run(f.repo, 'config', 'core.excludesFile', excludes);
  ignoring(f, '.env\n');
  conflicting(f);
  write(f.worktree, { '.env': 'secret\n' });
  await f.call('start');
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n', 'a.swp': 'editor\n' });
  const moved = await f.call('continue');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  assert.equal(moved.untracked, undefined);
});

// The commit handler, as the lead uses it.
const commitPaths = (f, paths) => f.m.git(f.lead, { operation: 'commit', paths, message: 'Edit' });
async function committed(f, paths) {
  const result = await commitPaths(f, paths);
  assert.equal(result.ok, true, result.stderr);
  return run(f.worktree, 'diff', '--name-only', 'HEAD^', 'HEAD').split('\n').sort();
}
// A thread with tracked `conf/app.txt`, files only dev ignores on disk, moved onto main.
async function movedWithIgnored() {
  const f = fixture(); ignoring(f);
  commit(f.worktree, { 'conf/app.txt': 'app\n' }, 'add conf');
  write(f.worktree, IGNORED);
  const moved = await f.call('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  write(f.worktree, { 'conf/app.txt': 'edited\n' });
  return f;
}
// The listed files that any commit reachable from any ref of `dir` names.
const inHistory = dir => [...new Set(run(dir, 'log', '--all', '--name-only', '--format=').split('\n'))].filter(name => Object.hasOwn(IGNORED, name)).sort();
const gitPush = (f, args = ['origin', BRANCH], session = f.lead) => f.m.git(session, { operation: 'push', args });
async function pushesByGit(f, args, session) {
  const result = await gitPush(f, args, session);
  assert.equal(result.ok, true, result.stderr);
}
async function pushesWithout(f, finished = false) {
  if (finished) await pushesByGit(f);
  else {
    assert.deepEqual(await f.call('check', { commit: f.head() }), { outcome: 'ready' });
    assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  }
  assert.equal(f.remote(BRANCH), f.head());
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
}
const LEFT_OUT = 'Left out of the commit because they were ignored before the thread moved to another base: ';
const NAMING = 'Committing one by name will publish it: do that only for a file that is meant to be shared.';
const ABORT = 'run `wc.js session switch-base --abort`, then `wc.js session switch-base main` to switch again';
const ASK = 'stop and ask the user';
const refusalOf = (files, were, otherwise) => `these commits add ${files}, which ${were} ignored before the thread moved to another base. Committing a file by name will publish it, so do that only for a file that is meant to be shared (then push again, also if git answers that there is nothing to commit). Otherwise ${otherwise}`;
const short = f => run(f.worktree, 'log', '-1', '--format=%h');

test('committing a folder or a pattern after a switch leaves out and names what was ignored before it', async () => {
  for (const finished of [false, true]) {
    for (const [paths, skipped] of [[['conf'], 'conf/local.log'], [['.'], '.env, conf/local.log, out/x'], [[':(glob)conf/*'], 'conf/local.log']]) {
      const f = await movedWithIgnored();
      if (finished) await f.call('clear');
      const result = await commitPaths(f, paths);
      assert.equal(result.ok, true, result.stderr);
      assert.ok(result.stdout.includes(`${LEFT_OUT}${skipped}. ${NAMING}\n`), result.stdout);
      assert.equal(run(f.worktree, 'diff', '--name-only', 'HEAD^', 'HEAD'), 'conf/app.txt', paths[0]);
      await pushesWithout(f, finished);
    }
  }
  const f = await movedWithIgnored();
  write(f.worktree, { 'conf/new.txt': 'new\n' });
  assert.deepEqual(await committed(f, ['conf']), ['conf/app.txt', 'conf/new.txt']);
  await pushesWithout(f);
  // Git's own refusal of a wholly ignored folder.
  const tip = f.head();
  assert.equal((await commitPaths(f, ['out'])).ok, false);
  assert.equal(f.head(), tip);
});

test('a listed file staged by hand is taken out of a folder commit, and named', async () => {
  for (const finished of [false, true]) {
    const f = await movedWithIgnored();
    if (finished) await f.call('clear');
    run(f.worktree, 'add', '--', 'conf');
    const result = await commitPaths(f, ['conf']);
    assert.equal(result.ok, true, result.stderr);
    assert.ok(result.stdout.includes(`${LEFT_OUT}conf/local.log. `), result.stdout);
    assert.equal(run(f.worktree, 'diff', '--name-only', 'HEAD^', 'HEAD'), 'conf/app.txt');
    await pushesWithout(f, finished);
  }
  // Ten names at most; a file the new base ignores anyway is not one git would have committed.
  const f = fixture(); ignoring(f);
  commit(f.worktree, { 'conf/app.txt': 'app\n' }, 'add conf');
  write(f.worktree, { ...IGNORED, ...Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`conf/m${n + 10}.log`, 'x\n'])) });
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { '.gitignore': 'out/\n', 'conf/app.txt': 'edited\n' });
  const result = await commitPaths(f, ['conf']);
  assert.ok(result.stdout.includes(`${LEFT_OUT}conf/local.log, conf/m10.log, `), result.stdout);
  assert.match(result.stdout, /conf\/m18\.log and 3 more\. /);
  assert.doesNotMatch((await commitPaths(f, ['.'])).stdout, /out\/x/);
});

test('naming a file that was ignored before the switch commits it, and it can be published', async () => {
  const f = await movedWithIgnored();
  assert.deepEqual(await committed(f, ['conf/local.log']), ['conf/local.log']);
  // Named in an earlier commit, it now goes with its folder.
  write(f.worktree, { 'conf/local.log': 'more\n' });
  assert.deepEqual(await committed(f, ['conf']), ['conf/app.txt', 'conf/local.log']);
  // Beside a folder too, also when staged by hand.
  run(f.worktree, 'add', '.env');
  const beside = await commitPaths(f, ['.', '.env']);
  assert.equal(beside.ok, true, beside.stderr);
  assert.deepEqual(changed(f), ['.env']);
  assert.ok(beside.stdout.includes(`${LEFT_OUT}out/x. `), beside.stdout);
  assert.deepEqual(await f.call('check', { commit: f.head() }), { outcome: 'ready' });
  assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.deepEqual(inHistory(f.bare), ['.env', 'conf/local.log']);
  onDisk(f, { '.env': 'secret\n', 'out/x': 'built\n', 'conf/local.log': 'more\n' });
});

test('a listed file staged by hand during a conflict is left out by --continue', async () => {
  const f = fixture(); ignoredConflict(f);
  await f.call('start');
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  run(f.worktree, 'add', 'conf/local.log', 'a.txt');
  const moved = await f.call('continue');
  assert.deepEqual(moved.unstaged, ['conf/local.log'], JSON.stringify(moved));
  assert.equal(tracked(f, moved.tip).includes('conf/local.log'), false);
  await pushesWithout(f);
  assert.deepEqual(inHistory(f.repo), []);
});

test('a folder commit while stopped on conflicts keeps listed files out of every commit', async () => {
  const f = fixture(), before = ignoredConflict(f);
  assert.equal((await f.call('start')).outcome, 'conflicts');
  write(f.worktree, { 'conf/app.txt': 'resolving\n' });
  run(f.worktree, 'add', 'conf/local.log');
  // Git refuses a partial commit during a cherry-pick; the staging has happened.
  assert.equal((await commitPaths(f, ['conf'])).ok, false);
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  run(f.worktree, 'add', 'a.txt');
  run(f.worktree, '-c', 'core.editor=true', 'cherry-pick', '--continue');
  write(f.worktree, { 'conf/app.txt': 'by hand\n' });
  assert.deepEqual(await committed(f, ['conf']), ['conf/app.txt']);
  const answer = await f.call('abort');
  assert.equal(answer.outcome, 'aborted', JSON.stringify(answer));
  assert.equal(f.head(), before);
  assert.equal(show(f, `${answer.ref}:conf/app.txt`), 'by hand');
  assert.deepEqual(inHistory(f.repo), []);
  onDisk(f);
});

// Raw git, as no command of the machine's would: a commit that adds a listed file.
const rawCommit = (f, ...paths) => { run(f.worktree, 'add', '-f', '--', ...paths); run(f.worktree, 'commit', '-q', '-m', 'raw'); };
async function refusesBoth(f, name) {
  for (const action of ['check', 'push']) {
    const answer = await f.call(action, { commit: f.head() });
    assert.deepEqual([answer.outcome, answer.code], ['refused', 'ignored_file'], JSON.stringify(answer));
    assert.ok(answer.reason.startsWith(`these commits add ${name} (commit `), answer.reason);
  }
  assert.equal(f.remote(BRANCH), '');
}

test('check and push refuse commits that add a listed file, until it is committed by name', async () => {
  for (const removed of [false, true]) {
    const f = await movedWithIgnored();
    rawCommit(f, 'conf/app.txt', 'conf/local.log');
    await refusesBoth(f, 'conf/local.log');
    if (removed) {
      run(f.worktree, 'rm', '-q', '--cached', 'conf/local.log');
      run(f.worktree, 'commit', '-q', '-m', 'take it out');
      await refusesBoth(f, 'conf/local.log');
    }
    const named = await commitPaths(f, ['conf/local.log']);
    assert.equal(named.ok, removed, 'a file already committed leaves nothing to commit');
    if (!removed) assert.match(named.stdout, /nothing|no changes/);
    assert.deepEqual(await f.call('check', { commit: f.head() }), { outcome: 'ready' });
    assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  }
});

test('a rename to a listed name and a file a merge alone adds are refused, and so is git failing to tell', async () => {
  const renamed = await movedWithIgnored();
  run(renamed.worktree, 'commit', '-q', '-am', 'edit');
  fs.rmSync(path.join(renamed.worktree, '.env'));
  run(renamed.worktree, 'mv', 'conf/app.txt', '.env');
  run(renamed.worktree, 'commit', '-q', '-m', 'rename');
  await refusesBoth(renamed, '.env');

  const merged = await movedWithIgnored();
  run(merged.worktree, 'commit', '-q', '-am', 'edit');
  run(merged.worktree, 'checkout', '-q', '-b', 'side', 'HEAD^');
  run(merged.worktree, 'commit', '-q', '--allow-empty', '-m', 'side');
  run(merged.worktree, 'checkout', '-q', BRANCH);
  run(merged.worktree, 'merge', '-q', '--no-ff', '--no-commit', 'side');
  rawCommit(merged, '.env');
  assert.equal(run(merged.worktree, 'rev-list', '--count', '--min-parents=2', '-1', 'HEAD'), '1');
  await refusesBoth(merged, '.env');

  const f = await movedWithIgnored();
  run(f.worktree, 'commit', '-q', '-am', 'edit');
  const failing = async (program, args, options) => args.includes('--diff-merges=combined')
    ? { ok: false, status: 128, stdout: '', stderr: 'broken' } : commandAsync(program, args, options);
  const answer = await f.call('push', { commit: f.head() }, { commandAsync: failing });
  assert.equal(answer.code, 'ignored_file', JSON.stringify(answer));
  assert.match(answer.reason, /couldn't check.*broken/);
  assert.equal(f.remote(BRANCH), '');
});

test('a publish refused while the switch is pending says to abort and switch again, which gets the push through', async () => {
  const f = await movedWithIgnored();
  rawCommit(f, 'conf/app.txt', 'conf/local.log');
  const added = short(f);
  run(f.worktree, 'rm', '-q', '--cached', 'conf/local.log');
  run(f.worktree, 'commit', '-q', '-m', 'take it out');
  for (const action of ['check', 'push']) {
    const answer = await f.call(action, { commit: f.head() });
    assert.equal(answer.reason, refusalOf(`conf/local.log (commit ${added})`, 'was', ABORT));
  }
  assert.equal((await f.call('abort')).outcome, 'aborted');
  const again = await f.call('start', { operation: 'op2' });
  assert.equal(again.outcome, 'moved', JSON.stringify(again));
  assert.deepEqual(await f.call('push', { operation: 'op2', commit: f.head() }), { outcome: 'pushed' });
  assert.equal(f.remote(BRANCH), f.head());
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
});

test('the refusal names each file with a commit that adds it, ten at most', async () => {
  const f = fixture(); ignoring(f);
  commit(f.worktree, { 'conf/app.txt': 'app\n' }, 'add conf');
  const many = Array.from({ length: 12 }, (_, n) => `conf/m${n + 10}.log`);
  write(f.worktree, { ...IGNORED, ...Object.fromEntries(many.map(name => [name, 'x\n'])) });
  assert.equal((await f.call('start')).outcome, 'moved');
  rawCommit(f, '.env');
  const env = short(f);
  rawCommit(f, 'conf/local.log');
  const log = short(f);
  const reason = async () => (await f.call('push', { commit: f.head() })).reason;
  assert.equal(await reason(), refusalOf(`conf/local.log (commit ${log}), .env (commit ${env})`, 'were', ABORT));
  rawCommit(f, ...many);
  const rest = short(f);
  assert.equal(await reason(), refusalOf(`${many.slice(0, 10).map(name => `${name} (commit ${rest})`).join(', ')} and 4 more`, 'were', ABORT));
});

// A round start as the hub asks for it, on the checkout the switch moved.
const commandSync = (program, args, options = {}) => {
  const result = spawnSync(program, args, { ...options, encoding: 'utf8' });
  return { ok: result.status === 0, status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
};
const NEXT = `wc/next-r2/${ID}`;
const startRound = (f, extra = {}, deps = {}) => require('../lib/thread-round').startRound(f.m, { operation: 'round', thread_id: ID, n: 2, from: BRANCH, to: NEXT,
  project: f.repo, slug: null, heads: { primary: f.head() }, ...extra }, { command: commandSync, commandAsync, ...deps });
async function newRound(f, extra) {
  const result = await startRound(f, extra);
  assert.equal(result.outcome, 'finished', JSON.stringify(result));
  assert.equal(f.branch(), NEXT);
  return result.receipt.members[0];
}

test('a new round after a finished switch saves real work and leaves what was ignored before it on disk', async () => {
  const f = await movedWithIgnored();
  await f.call('clear');
  write(f.worktree, { 'new.txt': 'new\n' });
  run(f.worktree, 'add', '--', 'conf/local.log');
  const tip = f.head();
  const member = await newRound(f);
  assert.deepEqual(run(f.worktree, 'diff', '--name-only', tip, member.saved).split('\n'), ['conf/app.txt', 'new.txt']);
  assert.deepEqual(member.left_over, [member.saved]);
  assert.deepEqual(inHistory(f.repo), []);
  onDisk(f);
});

test('a new round with nothing unsaved but what was ignored before the switch makes no saved commit', async () => {
  const f = await movedWithIgnored();
  await f.call('clear');
  write(f.worktree, { 'conf/app.txt': 'app\n' });
  run(f.worktree, 'add', '--', 'conf/local.log', '.env');
  const tip = f.head();
  const member = await newRound(f);
  assert.deepEqual([member.saved, member.left_over, member.tip], [null, [], tip]);
  assert.deepEqual(inHistory(f.repo), []);
  onDisk(f);
});

test('after a finished switch, git push refuses such commits from every session and branch', async () => {
  const f = await movedWithIgnored();
  await f.call('clear');
  run(f.worktree, 'commit', '-q', '-am', 'edit');
  run(f.worktree, 'checkout', '-q', '-b', 'side');
  rawCommit(f, 'conf/local.log');
  const expected = refusalOf(`conf/local.log (commit ${short(f)})`, 'was', ASK);
  run(f.worktree, 'checkout', '-q', BRANCH);
  const worktree = path.join(path.dirname(f.repo), 'worker');
  run(f.repo, 'worktree', 'add', '-q', '-b', `wc-${ID}-w1`, worktree, 'side');
  const worker = { name: `wc-${ID}-worker`, role: 'worker', thread_id: ID, worktree };
  const refuses = async (args, session) => {
    const result = await gitPush(f, args, session);
    assert.equal(result.ok, false, args.join(' '));
    assert.equal(result.stderr, `${expected}.\n`);
  };
  await refuses(['origin', 'HEAD'], worker);
  await refuses(['origin', 'side:other']);
  await refuses(['origin', '+refs/heads/side']);
  await refuses(['--all', 'origin']);
  assert.equal(run(f.bare, 'for-each-ref', 'refs/heads/other', `refs/heads/${BRANCH}`), '');
  assert.deepEqual(inHistory(f.bare), []);
  await pushesByGit(f);
  // Named by the worker, it stays refused; named in the checkout that moved, it goes through.
  write(worktree, { 'conf/local.log': 'worker\n' });
  const named = await f.m.git(worker, { operation: 'commit', paths: ['conf/local.log'], message: 'Edit' });
  assert.equal(named.ok, true, named.stderr);
  assert.equal(records(f).primary.named, undefined);
  await refuses(['origin', 'side:other']);
  // Checking the thread's branch out again took the file off its disk.
  write(f.worktree, { 'conf/local.log': 'log\n' });
  assert.deepEqual(await committed(f, ['conf/local.log']), ['conf/local.log']);
  await pushesByGit(f, ['origin', 'side:other']);
});

// A worker of the thread commits `name` by name in a checkout of its own, with contents of its own.
async function workerCommits(f, name) {
  const worktree = path.join(path.dirname(f.repo), 'worker'), branch = `wc-${ID}-w1`;
  run(f.repo, 'worktree', 'add', '-q', '-b', branch, worktree, f.head());
  write(worktree, { [name]: 'worker\n' });
  const worker = { name: `wc-${ID}-worker`, role: 'worker', thread_id: ID, worktree };
  const result = await f.m.git(worker, { operation: 'commit', paths: [name], message: 'Worker edit' });
  assert.equal(result.ok, true, result.stderr);
  assert.equal(run(worktree, 'show', `HEAD:${name}`), 'worker');
  return branch;
}

for (const [state, when] of [['pending', 'while a switch is pending'], ['finished', 'after a finished switch'], ['round', 'after a round on another base']]) {
  test(`a worker's commit of a listed file by name gives the thread's own file no permission, ${when}`, async () => {
    const f = fixture(); ignoring(f);
    commit(f.worktree, { 'conf/app.txt': 'app\n' }, 'add conf');
    write(f.worktree, IGNORED);
    if (state === 'round') await newRound(f, { bases: { primary: 'main' } });
    else assert.equal((await f.call('start')).outcome, 'moved');
    if (state === 'finished') await f.call('clear');
    await workerCommits(f, '.env');
    write(f.worktree, { 'conf/app.txt': 'edited\n' });
    await leavesOutEnv(f, ['conf/app.txt']);
    const branch = state === 'round' ? NEXT : BRANCH;
    if (state === 'pending') {
      assert.deepEqual(await f.call('check', { commit: f.head() }), { outcome: 'ready' });
      assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
    } else await pushesByGit(f, ['origin', branch]);
    assert.equal(f.remote(branch), f.head());
    assert.deepEqual(inHistory(f.bare), []);
    onDisk(f);
  });
}

test("a worker's listed file merged into the thread's branch is refused until the thread's own checkout names it", async () => {
  const f = await movedWithIgnored();
  await f.call('clear');
  run(f.worktree, 'commit', '-q', '-am', 'edit');
  // Listed by its ignored folder, and not on the thread's disk.
  const branch = await workerCommits(f, 'out/shared.txt');
  assert.equal(fs.existsSync(path.join(f.worktree, 'out/shared.txt')), false);
  const added = run(f.repo, 'log', '-1', '--format=%h', branch);
  const merged = await f.m.git(f.lead, { operation: 'merge', args: ['--no-ff', '--no-edit', branch] });
  assert.equal(merged.ok, true, merged.stderr);
  const refused = await gitPush(f);
  assert.equal(refused.ok, false);
  assert.equal(refused.stderr, `${refusalOf(`out/shared.txt (commit ${added})`, 'was', ASK)}.\n`);
  assert.equal(f.remote(BRANCH), '');
  const named = await commitPaths(f, ['out/shared.txt']);
  assert.equal(named.ok, false, 'the merge already committed it');
  assert.match(named.stdout, /nothing|no changes/);
  await pushesByGit(f);
  assert.equal(f.remote(BRANCH), f.head());
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
});

test('both handoff pushes refuse such a commit and push nothing', async () => {
  const f = await movedWithIgnored();
  await f.call('clear');
  rawCommit(f, 'conf/local.log');
  const input = { action: 'push', thread_id: ID, project: f.repo, worktree: f.worktree, branch: BRANCH, sha: f.head() };
  const reply = await f.m.handoffAction({ ...input, export_id: 'e1', pre_push_remote_tip: null }, f.repo);
  assert.deepEqual([reply.result, reply.remote_tip, reply.drained, reply.export_id], ['rejected', null, true, 'e1'], JSON.stringify(reply));
  const expected = refusalOf(`conf/local.log (commit ${short(f)})`, 'was', ASK);
  assert.equal(reply.error, expected);
  await assert.rejects(f.m.handoffAction(input, f.repo), { message: expected });
  assert.equal(f.remote(BRANCH), '');
});

test('nothing is refused for what the new base gained, without a switch, after an abort or for a named file', async () => {
  // main gains a listed name, and is merged in with a folder commit.
  const gained = await movedWithIgnored();
  await gained.call('clear');
  run(gained.worktree, 'commit', '-q', '-am', 'edit');
  gained.elsewhere('main', { 'conf/local.log': 'theirs\n' }, 'main tracks the log');
  fs.rmSync(path.join(gained.worktree, 'conf/local.log'));
  run(gained.worktree, 'fetch', '-q', 'origin');
  run(gained.worktree, 'merge', '-q', '--no-ff', '--no-commit', 'origin/main');
  const merge = await commitPaths(gained, ['conf']);
  assert.equal(merge.ok, true, merge.stderr);
  assert.equal(tracked(gained, 'HEAD').includes('conf/local.log'), true);
  await pushesByGit(gained);

  const plain = fixture(); ignoring(plain);
  write(plain.worktree, IGNORED);
  rawCommit(plain, '.env');
  await pushesByGit(plain);

  const aborted = fixture(); ignoring(aborted);
  write(aborted.worktree, IGNORED);
  await aborted.call('start');
  assert.equal((await aborted.call('abort')).outcome, 'aborted');
  rawCommit(aborted, '.env');
  await pushesByGit(aborted);

  // A file named after one switch stays named through the next and its abort.
  const f = await finishedThen('rel');
  assert.deepEqual(await committed(f, ['.env']), ['.env']);
  assert.equal((await f.next('start')).outcome, 'moved');
  assert.deepEqual(await f.next('check', { commit: f.head() }), { outcome: 'ready' });
  assert.equal((await f.next('abort')).outcome, 'aborted');
  await pushesByGit(f);
  assert.deepEqual(inHistory(f.bare), ['.env']);
});

test('without a switch, and after an aborted one, a folder is committed as before', async () => {
  const plain = fixture(); ignoring(plain);
  write(plain.worktree, { 'conf/app.txt': 'app\n', 'conf/local.log': 'log\n' });
  assert.deepEqual(await committed(plain, ['conf']), ['conf/app.txt']);

  const f = fixture(); ignoring(f);
  write(f.worktree, IGNORED);
  await f.call('start');
  assert.equal((await f.call('abort')).outcome, 'aborted');
  // With the rule gone, nothing but a saved list could still leave the log out.
  write(f.worktree, { '.gitignore': '.env\nout/\n' });
  assert.deepEqual(await committed(f, ['.gitignore', 'conf']), ['.gitignore', 'conf/local.log']);
});

// `rel` is main under another name: it has none of dev's ignore rules.
async function finishedThen(to) {
  const f = await movedWithIgnored();
  await committed(f, ['conf']);
  await f.call('clear');
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/rel');
  f.next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: to, ...extra });
  return f;
}

test('a second switch is not refused for what was ignored before the first, and commits none of it', async () => {
  const f = await finishedThen('dev');
  movedOnto(f, await f.next('start'), 'dev');
  onDisk(f);
  const everything = run(f.repo, 'log', '--all', '--name-only', '--format=').split('\n');
  assert.deepEqual(everything.filter(name => Object.hasOwn(IGNORED, name)), []);

  const g = await finishedThen('rel');
  const moved = await g.next('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  write(g.worktree, { 'conf/app.txt': 'again\n' });
  assert.deepEqual(await committed(g, ['conf']), ['conf/app.txt'], 'a file still untracked stays protected');
  onDisk(g);
});

test('a second switch that is aborted keeps the list of the first, and a file committed on purpose drops off', async () => {
  const f = await finishedThen('rel');
  assert.deepEqual(await committed(f, ['.env']), ['.env']);
  const moved = await f.next('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  const answer = await f.next('abort');
  assert.deepEqual([answer.outcome, answer.new_work], ['aborted', false], JSON.stringify(answer));
  onDisk(f);
  write(f.worktree, { 'conf/app.txt': 'again\n' });
  assert.deepEqual(await committed(f, ['conf']), ['conf/app.txt']);
});

for (const multi of [false, true]) {
  test(`the document tool of a live native lead accepts the moved ${multi ? 'multi' : 'single'}-repo base`, async () => {
    const f = fixture(), docs = require('../lib/native/documents');
    const members = [{ alias: 'main', path: f.repo, default_branch: 'dev' }];
    Object.assign(f.lead, { session_instance: 'one', cli: 'agy', transport: 'native', permission_mode: 'bypass', native_project: f.repo, native_plan: '@thread' });
    if (multi) {
      const root = path.join(path.dirname(f.repo), 'workspace'), cwd = path.join(root, 'main');
      fs.mkdirSync(root);
      run(f.repo, 'worktree', 'move', f.worktree, cwd);
      f.worktree = cwd;
      Object.assign(f.lead, { worktree: root, primary_worktree: cwd, multi_repo: { id: 'group', primary: 'main', repos: members },
        repos: { main: { path: f.repo, worktree: cwd, branch: BRANCH, default_branch: 'dev' } } });
    }
    Object.assign(f.m.options, { nativePilotProject: [f.repo], nativePilotProviders: ['agy'], nativePilotDocuments: '@thread', nativePilotChildren: true,
      nativePilotPlanning: true, nativePilotBuilds: true, nativePilotMembers: structuredClone(members) });
    const owner = { thread: ID, role: 'lead', launch: { name: f.lead.name }, restartProject: f.repo, documentBinding: docs.binding(f.lead) };
    f.m.nativeOwners = { owners: new Map([[f.lead.name, owner]]), matches: (o, s) => o === owner && s === f.lead };
    f.m.isAgentLive = () => true;
    const save = (file, content) => f.m.git(f.lead, { operation: 'commit-document', file, content, base: f.head(), message: 'Save document' });
    await save('docs/plans/test/IDEA.md', 'Before the switch');
    movedOnto(f, await f.call('start', multi ? { alias: 'main', project: 'multi:group' } : {}));
    assert.equal((await save('docs/plans/test/PLAN.md', 'slug: test\n')).ok, true);
  });
}

// The member records of the thread's journal; none when nothing was ever saved.
const records = f => fs.existsSync(path.join(f.stateDir, 'base-switches', `${ID}.json`)) ? JSON.parse(journal(f)).members : {};
const ignoredList = (f, key = 'primary') => [...records(f)[key].ignored].sort();
const changed = f => run(f.worktree, 'diff', '--name-only', 'HEAD^', 'HEAD').split('\n').sort();
// `rel` is main as it is now, with no ignore rule; then main gets `rules`.
function branchesAfter(f, rules) {
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/rel');
  if (rules) f.elsewhere('main', { '.gitignore': rules }, 'main ignores others');
}

test('a round start on a named base, or on a new project default, keeps what was ignored before it out of commits and pushes', async () => {
  for (const bases of [{ primary: 'main' }, undefined]) {
    const f = fixture(); ignoring(f);
    write(f.worktree, IGNORED);
    await newRound(f, bases && { bases });
    assert.equal(f.lead.default_branch, 'main');
    write(f.worktree, { 'conf/new.txt': 'new\n' });
    const folder = await commitPaths(f, ['conf']);
    assert.ok(folder.stdout.includes(`${LEFT_OUT}conf/local.log. ${NAMING}\n`), folder.stdout + folder.stderr);
    assert.deepEqual(changed(f), ['conf/new.txt']);
    write(f.worktree, { 'new.txt': 'new\n' });
    const all = await commitPaths(f, ['.']);
    assert.ok(all.stdout.includes(`${LEFT_OUT}.env, conf/local.log, out/x. `), all.stdout + all.stderr);
    assert.deepEqual(changed(f), ['new.txt']);
    await pushesByGit(f, ['origin', NEXT]);
    assert.equal(f.remote(NEXT), f.head());
    assert.deepEqual(inHistory(f.bare), []);
    onDisk(f);
    // A further round on that base saves nothing new.
    const saved = records(f);
    write(f.worktree, { 'later.log': 'log\n' });
    fs.appendFileSync(path.join(run(f.worktree, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'info', 'exclude'), 'later.log\n');
    assert.equal((await startRound(f, { operation: 'again', n: 3, from: NEXT, to: `wc/more-r3/${ID}`, ...(bases ? { bases } : {}) })).outcome, 'finished');
    assert.deepEqual(records(f), saved);
  }
});

test('after a round that changed the base, a raw commit of a listed file is refused by push, both handoff pushes and pr', async t => {
  const f = await (async () => { const made = fixture(); ignoring(made); write(made.worktree, IGNORED); await newRound(made, { bases: { primary: 'main' } }); return made; })();
  const bin = path.join(path.dirname(f.repo), 'bin'), log = path.join(bin, 'gh.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho "$*" >> '${log}'\n`, { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  t.after(() => { process.env.PATH = before; });
  rawCommit(f, '.env');
  const expected = refusalOf(`.env (commit ${short(f)})`, 'was', ASK);
  for (const operation of ['push', 'pr']) {
    const result = await f.m.git(f.lead, { operation, args: operation === 'push' ? ['origin', NEXT] : [] });
    assert.deepEqual([result.ok, result.stderr], [false, `${expected}.\n`], operation);
  }
  const input = { action: 'push', thread_id: ID, project: f.repo, worktree: f.worktree, branch: NEXT, sha: f.head() };
  const reply = await f.m.handoffAction({ ...input, export_id: 'e1', pre_push_remote_tip: null }, f.repo);
  assert.deepEqual([reply.result, reply.error], ['rejected', expected], JSON.stringify(reply));
  await assert.rejects(f.m.handoffAction(input, f.repo), { message: expected });
  assert.equal(fs.existsSync(log), false, 'gh was not called');
  assert.equal(f.remote(NEXT), '');
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
  // Already committed, so there is nothing to commit; the name is saved all the same.
  assert.equal((await commitPaths(f, ['.env'])).ok, false);
  const made = await f.m.git(f.lead, { operation: 'pr', args: [] });
  assert.equal(made.ok, true, made.stderr);
  assert.match(fs.readFileSync(log, 'utf8'), /^pr create --base main/);
  await pushesByGit(f, ['origin', NEXT]);
  assert.deepEqual(inHistory(f.bare), ['.env']);
});

test('a round after a switch and a switch after a round keep both lists and the names committed by name', async () => {
  const rules = '.env\nshared.cfg\n';
  const files = { '.env': 'secret\n', 'shared.cfg': 'shared\n' };
  const kept = { '.env': 'secret\n', 'other.key': 'key\n' };
  const leftOut = async f => {
    write(f.worktree, { 'new.txt': 'new\n', 'shared.cfg': 'again\n' });
    const result = await commitPaths(f, ['.']);
    assert.ok(result.stdout.includes(`${LEFT_OUT}.env, other.key. `), result.stdout + result.stderr);
    assert.deepEqual(changed(f), ['new.txt', 'shared.cfg']);
    assert.deepEqual(ignoredList(f), ['.env', 'other.key', 'shared.cfg']);
    onDisk(f, kept);
  };

  const first = fixture(); ignoring(first, rules); branchesAfter(first, 'other.key\n');
  write(first.worktree, files);
  assert.equal((await first.call('start')).outcome, 'moved');
  await first.call('clear');
  assert.deepEqual(await committed(first, ['shared.cfg']), ['shared.cfg']);
  write(first.worktree, { 'other.key': 'key\n' });
  await newRound(first, { bases: { primary: 'rel' } });
  await leftOut(first);
  await pushesByGit(first, ['origin', NEXT]);
  assert.deepEqual(run(first.bare, 'ls-tree', '-r', '--name-only', NEXT).split('\n').filter(name => Object.hasOwn(kept, name)), []);

  const second = fixture(); ignoring(second, rules); branchesAfter(second, 'other.key\n');
  write(second.worktree, files);
  await newRound(second, { bases: { primary: 'main' } });
  write(second.worktree, { 'other.key': 'key\n', 'a.txt': 'one\nthread\nthree\n' });
  assert.deepEqual(await committed(second, ['a.txt', 'shared.cfg']), ['a.txt', 'shared.cfg']);
  second.elsewhere('rel', { 'a.txt': 'one\nrel\nthree\n' }, 'rel edits two');
  const next = (action, extra = {}) => second.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  const stopped = await next('start');
  assert.equal(stopped.outcome, 'conflicts', JSON.stringify(stopped));
  write(second.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  const moved = await next('continue');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  assert.equal(tracked(second, moved.tip).includes('shared.cfg'), true, 'a file committed by name stays in the change');
  await leftOut(second);
});

test('an abort leaves a file committed by name during the switch on disk', async () => {
  const f = await movedWithIgnored();
  assert.deepEqual(await committed(f, ['.env']), ['.env']);
  const answer = await f.call('abort');
  assert.equal(answer.outcome, 'aborted', JSON.stringify(answer));
  assert.equal(tracked(f, 'HEAD').includes('.env'), false);
  onDisk(f);
});

// A commit of the whole checkout that leaves `.env` out, on disk, and says so.
async function leavesOutEnv(f, expected) {
  const result = await commitPaths(f, ['.']);
  assert.equal(result.ok, true, result.stderr);
  assert.deepEqual(changed(f), expected);
  const note = result.stdout.split(LEFT_OUT)[1] || '';
  assert.match(note.split('. Committing')[0], /(^|, )\.env(,|$)/, result.stdout);
  onDisk(f);
}
// A second switch, a commit of the checkout and the push: GitHub gets no listed file.
async function switchAgainAndPublish(f, conflict) {
  const next = (action, extra = {}) => f.call(action, { operation: 'op2', ...extra });
  let moved = await next('start');
  if (conflict) {
    assert.equal(moved.outcome, 'conflicts', JSON.stringify(moved));
    write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
    moved = await next('continue');
  }
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  write(f.worktree, { 'conf/app.txt': 'again\n' });
  await leavesOutEnv(f, ['conf/app.txt']);
  assert.deepEqual(await next('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.deepEqual(inHistory(f.bare), []);
}
async function newRoundAndPublish(f) {
  await newRound(f, { bases: { primary: 'main' } });
  write(f.worktree, { 'conf/app.txt': 'again\n' });
  await leavesOutEnv(f, ['conf/app.txt']);
  await pushesByGit(f, ['origin', NEXT]);
  assert.deepEqual(inHistory(f.bare), []);
}
const abortsSwitch = async f => {
  const answer = await f.call('abort');
  assert.equal(answer.outcome, 'aborted', JSON.stringify(answer));
};
// `.env` committed by name while a switch is under way.
async function namedDuringSwitch(conflict) {
  if (!conflict) {
    const f = await movedWithIgnored();
    assert.deepEqual(await committed(f, ['.env']), ['.env']);
    return f;
  }
  const f = fixture(); ignoredConflict(f);
  assert.equal((await f.call('start')).outcome, 'conflicts');
  // Git refuses a partial commit during a cherry-pick, so this names nothing.
  assert.equal((await commitPaths(f, ['.env'])).ok, false);
  assert.equal(records(f).primary.named, undefined);
  // Once the pick is finished by hand, the name takes.
  run(f.worktree, 'rm', '-q', '--cached', '.env');
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  run(f.worktree, 'add', 'a.txt');
  run(f.worktree, '-c', 'core.editor=true', 'cherry-pick', '--continue');
  assert.deepEqual(await committed(f, ['.env']), ['.env']);
  return f;
}

for (const conflict of [false, true]) {
  const from = conflict ? 'a conflict stop' : 'a finished move';
  test(`an abort from ${from} takes back a name given during the switch, also for the next switch`, async () => {
    const f = await namedDuringSwitch(conflict);
    await abortsSwitch(f);
    await switchAgainAndPublish(f, conflict);
  });

  test(`an abort from ${from} takes back a name given during the switch, also for a new round`, async () => {
    const f = await namedDuringSwitch(conflict);
    await abortsSwitch(f);
    await newRoundAndPublish(f);
  });
}

test('a naming that commits nothing, for a file the tip does not hold, gives no permission', async () => {
  const f = await movedWithIgnored();
  const hook = path.join(f.repo, '.git', 'hooks', 'pre-commit');
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  assert.equal((await commitPaths(f, ['.env'])).ok, false);
  fs.rmSync(hook);
  await leavesOutEnv(f, ['conf/app.txt']);
  assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.deepEqual(inHistory(f.bare), []);
});

test('an abort takes back the naming of a file a raw commit held', async () => {
  const f = await movedWithIgnored();
  rawCommit(f, 'conf/app.txt', '.env');
  assert.equal((await commitPaths(f, ['.env'])).ok, false);
  assert.deepEqual(await f.call('check', { commit: f.head() }), { outcome: 'ready' });
  await abortsSwitch(f);
  await switchAgainAndPublish(f, false);
});

// `.env` named after an earlier switch or round; `f.next` switches from main to `rel`.
async function namedEarlier(earlier) {
  if (earlier === 'switch') {
    const f = await finishedThen('rel');
    assert.deepEqual(await committed(f, ['.env']), ['.env']);
    return f;
  }
  const f = fixture(); ignoring(f);
  write(f.worktree, IGNORED);
  await newRound(f, { bases: { primary: 'main' } });
  assert.deepEqual(await committed(f, ['.env']), ['.env']);
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/rel');
  f.next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  return f;
}

test('a file named in an earlier switch or round stays accepted after an abort and a further switch', async () => {
  for (const earlier of ['switch', 'round']) {
    const f = await namedEarlier(earlier);
    assert.equal((await f.next('start')).outcome, 'moved', earlier);
    assert.deepEqual(await committed(f, ['conf/local.log']), ['conf/local.log']);
    assert.equal((await f.next('abort')).outcome, 'aborted', earlier);
    assert.deepEqual(records(f).primary.named, ['.env'], earlier);
    const further = (action, extra = {}) => f.next(action, { operation: 'op3', ...extra });
    assert.equal((await further('start')).outcome, 'moved', earlier);
    write(f.worktree, { '.env': 'shared\n', 'conf/app.txt': 'again\n' });
    assert.deepEqual(await committed(f, ['.']), ['.env', 'conf/app.txt'], earlier);
    assert.deepEqual(await further('push', { commit: f.head() }), { outcome: 'pushed' });
    assert.deepEqual(inHistory(f.bare), ['.env'], earlier);
  }
});

test('an abort interrupted after each saved step ends with the names the switch began with', async () => {
  for (const step of ['restoring', 'aborted']) {
    const f = await namedEarlier('switch');
    assert.equal((await f.next('start')).outcome, 'moved');
    assert.deepEqual(await committed(f, ['conf/local.log']), ['conf/local.log']);
    const abort = deps => f.call('abort', { operation: 'op2', from_base: 'main', to_base: 'rel' }, deps);
    await assert.rejects(abort(killAt(step)), /killed at/);
    f.reboot();
    // The abort is not done yet, so this name is one given during the switch too.
    if (step === 'restoring') await commitPaths(f, ['out/x']);
    assert.equal((await abort()).outcome, 'aborted', step);
    assert.deepEqual(records(f).primary.named, ['.env'], step);
  }
});

// A thread of two repositories; the lead's checkout of `a` is the fixture's.
function twoMembers() {
  const f = fixture(), second = repository(path.dirname(f.repo), 'two');
  const members = [{ alias: 'a', path: f.repo, default_branch: 'dev', base_branch: 'dev' }, { alias: 'b', path: second.repo, default_branch: 'dev', base_branch: 'dev' }];
  Object.assign(f.lead, { multi_repo: { id: 'group', primary: 'a', repos: members }, primary_worktree: f.worktree,
    repos: { a: { path: f.repo, worktree: f.worktree, branch: BRANCH, default_branch: 'dev' }, b: { path: second.repo, worktree: second.worktree, branch: BRANCH, default_branch: 'dev' } } });
  const round = (bases, deps) => startRound(f, { project: 'multi:group', multi_repo: { id: 'group', primary: 'a' }, heads: { a: f.head(), b: run(second.worktree, 'rev-parse', 'HEAD') }, bases }, deps);
  const commitIn = async (alias, paths) => f.m.git(f.lead, { operation: 'commit', repo: alias, paths, message: 'Edit' });
  return { f, second, round, commitIn };
}

test('only the repository that changes base gets a list', async () => {
  const { f, second, round, commitIn } = twoMembers();
  ignoring(f);
  write(f.worktree, IGNORED);
  fs.appendFileSync(path.join(second.repo, '.git', 'info', 'exclude'), '.env\n');
  write(second.worktree, { '.env': 'secret\n' });
  assert.equal((await round({ a: 'main', b: 'dev' })).outcome, 'finished');
  assert.deepEqual(Object.keys(records(f)), ['a']);
  write(f.worktree, { 'new.txt': 'new\n' });
  assert.equal((await commitIn('a', ['.'])).ok, true);
  assert.deepEqual(changed(f), ['new.txt']);
  const pushed = await f.m.git(f.lead, { operation: 'push', repo: 'a', args: ['origin', NEXT] });
  assert.equal(pushed.ok, true, pushed.stderr);
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
});

test('a round refused by a later repository keeps the earlier list in force', async () => {
  const { f, second, round, commitIn } = twoMembers();
  ignoring(f);
  write(f.worktree, IGNORED);
  branchesAfter(f);
  assert.equal((await f.call('start', { alias: 'a', project: 'multi:group' })).outcome, 'moved');
  await f.call('clear', { alias: 'a', project: 'multi:group' });
  const failing = (bin, args, options) => args[1] === second.worktree && args.includes('checkout') && args.includes('-b')
    ? { ok: false, status: 1, stdout: '', stderr: 'failed' } : commandSync(bin, args, options);
  assert.equal((await round({ a: 'rel', b: 'dev' }, { command: failing })).outcome, 'refused');
  assert.equal(f.branch(), BRANCH);
  assert.deepEqual(ignoredList(f, 'a'), ['.env', 'conf/local.log', 'out/']);
  write(f.worktree, { 'new.txt': 'new\n' });
  assert.equal((await commitIn('a', ['.'])).ok, true);
  assert.deepEqual(changed(f), ['new.txt']);
  onDisk(f);
});

test('after archive, a push of the WIP commit from a reopened checkout is refused', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, IGNORED);
  await newRound(f, { bases: { primary: 'main' } });
  const archived = await f.m.teardownWorktrees([{ ...f.lead, created_worktree: true }]);
  assert.deepEqual(archived.removed, [f.worktree], JSON.stringify(archived));
  run(f.repo, 'worktree', 'add', '-q', f.worktree, NEXT);
  assert.equal(run(f.worktree, 'log', '-1', '--format=%s'), 'WIP: archived');
  const result = await gitPush(f, ['origin', NEXT]);
  assert.equal(result.ok, false);
  assert.match(result.stderr, /^these commits add .*\.env \(commit .*ignored before the thread moved to another base/);
  assert.equal(f.remote(NEXT), '');
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
});

test('a round stopped after the list was saved, or after the checkout moved, keeps the first list', async () => {
  for (const step of ['listed:primary', 'switched:primary']) {
    const f = fixture(); ignoring(f);
    f.elsewhere('main', { '.gitignore': 'main-only.ign\n' }, 'main ignores others');
    write(f.worktree, IGNORED);
    const bases = { primary: 'main' };
    await assert.rejects(startRound(f, { bases }, { fault: saved => { if (saved === step) throw new Error('stopped'); } }), /stopped/);
    const first = records(f).primary.ignored;
    assert.deepEqual([...first].sort(), ['.env', 'conf/local.log', 'out/']);
    // Ignored by the new base only, so a second reading from there would add it.
    if (step === 'switched:primary') write(f.worktree, { 'main-only.ign': 'theirs\n' });
    assert.equal((await startRound(f, { bases })).outcome, 'finished', step);
    assert.deepEqual(records(f).primary.ignored, first, step);
    write(f.worktree, { 'new.txt': 'new\n' });
    assert.equal((await commitPaths(f, ['.'])).ok, true);
    assert.equal(changed(f).some(name => Object.hasOwn(IGNORED, name)), false);
    await pushesByGit(f, ['origin', NEXT]);
    assert.deepEqual(inHistory(f.bare), []);
    onDisk(f);
  }
});

test('a round on the same base saves no list, so a file no longer ignored on purpose is committed', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, IGNORED);
  await newRound(f, { bases: { primary: 'dev' } });
  assert.deepEqual(records(f), {});
  write(f.worktree, { '.gitignore': '.env\nout/\n' });
  assert.deepEqual(await committed(f, ['.']), ['.gitignore', 'conf/local.log']);
});

test('after a round, no switch is pending, and a push and a new switch go ahead', async () => {
  const f = fixture(); ignoring(f); branchesAfter(f);
  write(f.worktree, IGNORED);
  await newRound(f, { bases: { primary: 'main' } });
  assert.deepEqual([baseSwitch.pending(f.m, ID), baseSwitch.preparing(f.m, ID)], [false, false]);
  const extra = { operation: 'op2', from_base: 'main', to_base: 'rel' };
  assert.deepEqual(await f.call('status', extra), { outcome: 'status', step: null, pending: false });
  assert.deepEqual(await f.call('check', extra), { outcome: 'ready' });
  assert.equal((await f.call('continue', extra)).code, 'not_pending');
  assert.equal((await f.call('push', { ...extra, commit: f.head() })).code, 'not_pending');
  await pushesByGit(f, ['origin', NEXT]);
  const moved = await f.call('start', extra);
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  onDisk(f);
});

test('a folder that only held ignored files is listed file by file, after a switch or a round', async () => {
  const odd = { 'conf/sp ace.log': 'a\n', 'conf/qu"ote.log': 'b\n', 'conf/new\nline.log': 'c\n' };
  for (const move of ['switch', 'round']) {
    const f = fixture(); ignoring(f, '.env\nout/\n*.log\n*.nest\n');
    f.elsewhere('main', { 'conf/app.txt': 'app\n' }, 'main tracks the folder');
    write(f.worktree, { ...IGNORED, ...odd });
    run(f.worktree, 'init', '-q', 'x.nest');
    if (move === 'round') await newRound(f, { bases: { primary: 'main' } });
    else {
      assert.equal((await f.call('start')).outcome, 'moved');
      await f.call('clear');
    }
    assert.deepEqual(ignoredList(f), ['.env', 'conf/local.log', ...Object.keys(odd), 'out/', 'x.nest/'].sort(), move);
    write(f.worktree, { 'conf/app.txt': 'edited\n', 'conf/new.txt': 'new\n' });
    assert.deepEqual(await committed(f, ['conf']), ['conf/app.txt', 'conf/new.txt'], move);
    await pushesByGit(f, ['origin', move === 'round' ? NEXT : BRANCH]);
    assert.deepEqual(inHistory(f.bare), []);
    onDisk(f, { ...IGNORED, ...odd });
  }
});
