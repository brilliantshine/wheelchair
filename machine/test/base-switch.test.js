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
    cont: { disk: 'rewritten\n', tip: null }, abort: { disk: 'dev\n', after: null, parent: null }, finish: { disk: 'rewritten\n' } },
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
    for (const [group, newWork] of [['loud', true], ['quiet', false], ['overwritten', false]]) {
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

test('an abort counts a change that is only staged, and leaves a new ignored file added by force on disk, out of the backup', async () => {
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
  assert.deepEqual([answer.new_work, answer.copies.in_checkout, disk(f, 'x.log'), f.status()], [false, ['x.log'], 'forced\n', '']);
  assert.equal(held(f, answer.ref, 'x.log'), null);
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
const TAIL = 'They stay on disk. If one is meant to be shared, ask the user to publish it.';
const ABORT = `Run \`wc.js session switch-base --abort\`, which keeps this work at refs/wheelchair/base-switch/${ID}/op1/after. Do its other changes again on dev without the named files (\`git show <that ref>:<path>\` reads them there), never bring that commit back whole (no pick, merge or revert of it), then run \`wc.js session switch-base main\` to switch again`;
const ASK = 'Stop and ask the user';
const refusalOf = (files, were, otherwise) => `these commits add ${files}, which ${were} ignored before the thread moved to another base. ${otherwise}`;
const short = f => run(f.worktree, 'log', '-1', '--format=%h');

test('committing a folder or a pattern after a switch leaves out and names what was ignored before it', async () => {
  for (const finished of [false, true]) {
    for (const [paths, skipped] of [[['conf'], 'conf/local.log'], [['.'], '.env, conf/local.log, out/x'], [[':(glob)conf/*'], 'conf/local.log']]) {
      const f = await movedWithIgnored();
      if (finished) await f.call('clear');
      const result = await commitPaths(f, paths);
      assert.equal(result.ok, true, result.stderr);
      assert.ok(result.stdout.includes(`${LEFT_OUT}${skipped}. ${TAIL}\n`), result.stdout);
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
  await refusedCommit(f, ['conf'], neither('conf/local.log', 'a switch'));
  // Moved out of the way, the commit of its folder takes it out of the index. Git itself then refuses a
  // partial commit during a cherry-pick; the staging has happened.
  const away = path.join(path.dirname(f.repo), 'moved.log');
  fs.renameSync(path.join(f.worktree, 'conf/local.log'), away);
  const staging = await commitPaths(f, ['conf']);
  assert.equal(staging.ok, false);
  assert.match(staging.stderr, /cherry-pick/);
  assert.equal(stagedNames(f.worktree).includes('conf/local.log'), false);
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  run(f.worktree, 'add', 'a.txt');
  run(f.worktree, '-c', 'core.editor=true', 'cherry-pick', '--continue');
  fs.renameSync(away, path.join(f.worktree, 'conf/local.log'));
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

test('check and push refuse commits that add a listed file, also once it is removed again', async () => {
  const f = await movedWithIgnored();
  rawCommit(f, 'conf/app.txt', 'conf/local.log');
  await refusesBoth(f, 'conf/local.log');
  run(f.worktree, 'rm', '-q', '--cached', 'conf/local.log');
  run(f.worktree, 'commit', '-q', '-m', 'take it out');
  await refusesBoth(f, 'conf/local.log');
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
  const failing = async (program, args, options) => args.includes('diff-tree')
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
  for (const args of [['origin', 'side:other'], ['origin', '+refs/heads/side'], ['--all', 'origin']]) await refusedWhole(f, 'push', args, oneForm());
  assert.equal(run(f.bare, 'for-each-ref', 'refs/heads/other', `refs/heads/${BRANCH}`), '');
  assert.deepEqual(inHistory(f.bare), []);
  await pushesByGit(f);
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

test('nothing is refused for what the new base gained, without a switch; an undone switch keeps its protection', async () => {
  // main gains a listed name, and is merged in with a folder commit.
  const gained = await movedWithIgnored();
  await gained.call('clear');
  run(gained.worktree, 'commit', '-q', '-am', 'edit');
  gained.elsewhere('main', { 'conf/local.log': 'theirs\n' }, 'main tracks the log');
  fs.rmSync(path.join(gained.worktree, 'conf/local.log'));
  run(gained.worktree, 'fetch', '-q', 'origin');
  run(gained.worktree, 'merge', '-q', '--no-ff', '--no-commit', 'origin/main');
  // Also by name: the merge under way brings it.
  const merge = await commitPaths(gained, ['conf', 'conf/local.log']);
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
  const refused = await gitPush(aborted);
  assert.equal(refused.ok, false);
  assert.match(refused.stderr, /^these commits add \.env \(commit [0-9a-f]+\), which was ignored before the thread moved to another base\./);
  assert.equal(remoteHolds(aborted, 'secret'), '');
});

test('without a switch a folder is committed as before, and after an aborted one it still leaves out what was ignored', async () => {
  const plain = fixture(); ignoring(plain);
  write(plain.worktree, { 'conf/app.txt': 'app\n', 'conf/local.log': 'log\n' });
  assert.deepEqual(await committed(plain, ['conf']), ['conf/app.txt']);

  const f = fixture(); ignoring(f);
  write(f.worktree, IGNORED);
  await f.call('start');
  assert.equal((await f.call('abort')).outcome, 'aborted');
  // With the rule gone, the list the undone switch kept still leaves the log out.
  write(f.worktree, { '.gitignore': '.env\nout/\n', 'conf/app.txt': 'app\n' });
  assert.deepEqual(await committed(f, ['.gitignore', 'conf']), ['.gitignore', 'conf/app.txt']);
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

test('a second switch that is aborted keeps the list of the first', async () => {
  const f = await finishedThen('rel');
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
    assert.ok(folder.stdout.includes(`${LEFT_OUT}conf/local.log. ${TAIL}\n`), folder.stdout + folder.stderr);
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
  // Without that commit, both go through.
  run(f.worktree, 'reset', '-q', 'HEAD^');
  const made = await f.m.git(f.lead, { operation: 'pr', args: [] });
  assert.equal(made.ok, true, made.stderr);
  assert.match(fs.readFileSync(log, 'utf8'), /^pr create --base main/);
  await pushesByGit(f, ['origin', NEXT]);
  assert.deepEqual(inHistory(f.bare), []);
});

test('a round after a switch and a switch after a round keep both lists, and only a branch that holds a published file commits it', async () => {
  const rules = '.env\nshared.cfg\n';
  const files = { '.env': 'secret\n', 'shared.cfg': 'shared\n' };
  const kept = { '.env': 'secret\n', 'other.key': 'key\n' };
  const leftOut = async (f, holds) => {
    write(f.worktree, { 'new.txt': 'new\n', 'shared.cfg': 'again\n' });
    const result = await commitPaths(f, ['.']);
    assert.ok(result.stdout.includes(`${LEFT_OUT}.env, other.key${holds ? '' : ', shared.cfg'}. `), result.stdout + result.stderr);
    assert.deepEqual(changed(f), holds ? ['new.txt', 'shared.cfg'] : ['new.txt']);
    assert.deepEqual(ignoredList(f), ['.env', 'other.key', 'shared.cfg']);
    onDisk(f, kept);
  };

  const first = fixture(); ignoring(first, rules); branchesAfter(first, 'other.key\n');
  write(first.worktree, files);
  assert.equal((await first.call('start')).outcome, 'moved');
  await first.call('clear');
  publish(first, { 'shared.cfg': 'shared\n' });
  write(first.worktree, { 'other.key': 'key\n' });
  await newRound(first, { bases: { primary: 'rel' } });
  await leftOut(first, false);
  await pushesByGit(first, ['origin', NEXT]);
  assert.deepEqual(run(first.bare, 'ls-tree', '-r', '--name-only', NEXT).split('\n').filter(name => Object.hasOwn(kept, name)), []);

  const second = fixture(); ignoring(second, rules); branchesAfter(second, 'other.key\n');
  write(second.worktree, files);
  await newRound(second, { bases: { primary: 'main' } });
  write(second.worktree, { 'other.key': 'key\n', 'a.txt': 'one\nthread\nthree\n' });
  assert.deepEqual(await committed(second, ['a.txt']), ['a.txt']);
  publish(second, { 'shared.cfg': 'shared\n' }, NEXT);
  second.elsewhere('rel', { 'a.txt': 'one\nrel\nthree\n' }, 'rel edits two');
  const next = (action, extra = {}) => second.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  const stopped = await next('start');
  assert.equal(stopped.outcome, 'conflicts', JSON.stringify(stopped));
  write(second.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  const moved = await next('continue');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  assert.equal(tracked(second, moved.tip).includes('shared.cfg'), true, 'a published file stays in the change');
  await leftOut(second, true);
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
  await archive(f, f.lead, f.worktree, NEXT);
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

// A listed file the user published, with the command card's raw commit and push of just those files.
function publish(f, files, branch = BRANCH) {
  write(f.worktree, files);
  rawCommit(f, ...Object.keys(files));
  run(f.worktree, 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`);
}
// The switch finished and the thread's change committed; the private files are still on disk.
async function settled() {
  const f = await movedWithIgnored();
  await f.call('clear');
  await committed(f, ['conf']);
  return f;
}
// A worker's own checkout of the thread, cut from the thread's tip.
function workerCheckout(f, leaf = 'w1') {
  const worktree = path.join(path.dirname(f.repo), leaf), branch = `wc-${ID}-${leaf}`;
  run(f.repo, 'worktree', 'add', '-q', '-b', branch, worktree, f.head());
  const session = { name: `wc-${ID}-${leaf}`, role: 'worker', thread_id: ID, worktree };
  return { worktree, branch, session, commit: paths => f.m.git(session, { operation: 'commit', paths, message: 'Worker edit' }) };
}
const threadCheckout = f => ({ worktree: f.worktree, commit: paths => commitPaths(f, paths) });
// The commits on the remote that add or remove `text`.
const remoteHolds = (f, text) => run(f.bare, 'log', '--all', '--format=%h', `-S${text}`);
const stateOf = dir => [run(dir, 'rev-parse', 'HEAD'), run(dir, 'ls-files', '-s'), run(dir, 'status', '--porcelain', '--untracked-files=all'),
  fs.existsSync(path.resolve(dir, run(dir, 'rev-parse', '--git-path', 'MERGE_HEAD'))), fs.existsSync(path.resolve(dir, run(dir, 'rev-parse', '--git-path', 'CHERRY_PICK_HEAD'))),
  fs.existsSync(path.resolve(dir, run(dir, 'rev-parse', '--git-path', 'REVERT_HEAD')))];
const shortOf = (dir, ref = 'HEAD') => run(dir, 'rev-parse', '--short', ref);
const notByName = (files, were) => `${files} ${were} ignored before the thread moved to another base, so it is not committed from this thread. Use another path, or ask the user to publish it.\n`;
const notBrought = (file, sha) => `these commits add ${file} (commit ${sha}), which was ignored before the thread moved to another base. Have the work redone with the file at another path, or ask the user to publish it`;
const UNCHECKED = /^couldn't check these commits for files ignored before the thread moved to another base \(.+\)\.\n$/;
const gitOp = (f, operation, args) => f.m.git(f.lead, { operation, args });
async function goes(f, operation, args) {
  const result = await gitOp(f, operation, args);
  assert.equal(result.ok, true, `${operation} ${args.join(' ')}: ${result.stderr}`);
}
// Refused with exactly that, with the thread's checkout as it was.
async function refusedWhole(f, operation, args, expected) {
  const before = stateOf(f.worktree);
  const result = await gitOp(f, operation, args);
  assert.deepEqual([result.ok, result.stderr], [false, `${expected}.\n`], `${operation} ${args.join(' ')}`);
  assert.deepEqual(stateOf(f.worktree), before);
}

test('naming a file ignored before the move that HEAD does not hold refuses the whole commit', async () => {
  for (const where of ['thread', 'worker']) {
    const f = await movedWithIgnored();
    const at = where === 'thread' ? threadCheckout(f) : workerCheckout(f);
    write(at.worktree, { '.env': 'secret\n', 'conf/local.log': 'log\n', 'conf/app.txt': 'edited\n' });
    const before = stateOf(at.worktree);
    for (const [paths, files, were] of [[['.env'], '.env', 'was'], [['conf', '.env'], '.env', 'was'], [['.env', 'conf/local.log'], '.env, conf/local.log', 'were']]) {
      const result = await at.commit(paths);
      assert.deepEqual([result.ok, result.stderr], [false, notByName(files, were)], `${where} ${paths.join(' ')}`);
      assert.deepEqual(stateOf(at.worktree), before, `${where} ${paths.join(' ')}`);
    }
  }
});

test('a folder commit leaves out and names what was ignored before the move, in every checkout of the thread', async () => {
  for (const where of ['thread', 'worker']) {
    const f = await movedWithIgnored();
    const at = where === 'thread' ? threadCheckout(f) : workerCheckout(f);
    write(at.worktree, { ...IGNORED, 'conf/app.txt': 'edited\n' });
    const result = await at.commit(['.']);
    assert.equal(result.ok, true, result.stderr);
    assert.ok(result.stdout.includes(`${LEFT_OUT}.env, conf/local.log, out/x. ${TAIL}\n`), `${where}: ${result.stdout}`);
    assert.equal(run(at.worktree, 'diff', '--name-only', 'HEAD^', 'HEAD'), 'conf/app.txt', where);
    for (const [name, content] of Object.entries(IGNORED)) assert.equal(fs.readFileSync(path.join(at.worktree, name), 'utf8'), content, name);
  }
});

test('a listed file HEAD holds is edited and deleted like any other, by name and by folder, and pushed', async () => {
  const f = await movedWithIgnored();
  await f.call('clear');
  publish(f, { '.env': 'shared env\n', 'out/x': 'shared x\n', 'conf/local.log': 'shared log\n' });
  write(f.worktree, { '.env': 'shared env 2\n', 'out/x': 'shared x 2\n' });
  assert.deepEqual(await committed(f, ['.env', 'out/x']), ['.env', 'out/x']);
  write(f.worktree, { 'conf/local.log': 'shared log 2\n', 'out/x': 'shared x 3\n' });
  assert.deepEqual(await committed(f, ['conf', 'out']), ['conf/app.txt', 'conf/local.log', 'out/x']);
  write(f.worktree, { '.env': null, 'out/x': null });
  assert.deepEqual(await committed(f, ['.env', 'out/x']), ['.env', 'out/x']);
  write(f.worktree, { 'conf/local.log': null });
  assert.deepEqual(await committed(f, ['conf']), ['conf/local.log']);
  await pushesByGit(f);
  assert.equal(f.remote(BRANCH), f.head());
});

test('a published file that was deleted gives a private file at its path no permission', async () => {
  for (const later of ['the same switch', 'a second switch', 'a new round']) {
    for (const deletionPushed of [true, false]) {
      const label = `${later}, deletion ${deletionPushed ? 'pushed' : 'not pushed'}`;
      const f = await movedWithIgnored();
      await f.call('clear');
      publish(f, { 'conf/local.log': 'shared\n' });
      await committed(f, ['conf/app.txt']);
      write(f.worktree, { 'conf/local.log': null });
      assert.deepEqual(await committed(f, ['conf/local.log']), ['conf/local.log']);
      if (deletionPushed) await pushesByGit(f);
      let branch = BRANCH;
      if (later === 'a second switch') {
        branchesAfter(f);
        const next = (action, extra = {}) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
        assert.equal((await next('start')).outcome, 'moved', label);
        assert.equal((await next('clear')).outcome, 'cleared', label);
      } else if (later === 'a new round') {
        branchesAfter(f);
        await newRound(f, { bases: { primary: 'rel' } });
        branch = NEXT;
      }
      write(f.worktree, { 'conf/local.log': 'private\n', 'conf/app.txt': 'again\n' });
      const folder = await commitPaths(f, ['conf']);
      assert.equal(folder.ok, true, `${label}: ${folder.stderr}`);
      assert.ok(folder.stdout.includes(`${LEFT_OUT}conf/local.log. ${TAIL}\n`), `${label}: ${folder.stdout}`);
      assert.deepEqual(changed(f), ['conf/app.txt'], label);
      const byName = await commitPaths(f, ['conf/local.log']);
      assert.deepEqual([byName.ok, byName.stderr], [false, notByName('conf/local.log', 'was')], label);
      // The switch rewrote the branch, and a forced push is not one of the allowed forms.
      if (later === 'a second switch') await goes(f, 'push', ['origin', 'HEAD:refs/heads/after-switch']);
      else await pushesByGit(f, ['origin', branch]);
      assert.equal(remoteHolds(f, 'private'), '', label);
      onDisk(f, { 'conf/local.log': 'private\n' });
    }
  }
});

// The native worker merge of `w` into the thread's branch, with what the machine asks of a build.
function nativeMerge(f, w) {
  const build = { mode: 'comparison', run_id: 'build', approval_id: 'approved' };
  const caller = { name: 'native-parent', role: 'sub-lead', thread_id: ID, worktree: f.worktree, branch: BRANCH, status: 'ready', session_instance: 'parent',
    comparison_instance: 'fixture', comparison_launch: 'started', comparison_build: build, native_merge_branch: true };
  const worker = { ...w.session, branch: w.branch, created_worktree: true, session_instance: 'child', started_by: caller.name, started_by_instance: 'parent',
    comparison_launch: 'started', comparison_build: build, comparison_report: { task: 'task', acceptance_id: 'accepted' }, attempt_id: 'attempt', native_merge_branch: true };
  const sha = run(w.worktree, 'rev-parse', 'HEAD');
  const scope = { thread_id: ID, local_run_id: 'build', reporter: worker.name, attempt: 'attempt', started_by: caller.name, reporter_instance: 'child',
    started_by_instance: 'parent', build, task: 'task', acceptance_id: 'accepted', revision: sha };
  const { binding } = require('../lib/native/build');
  const owner = { launch: caller.name, buildBinding: binding(caller) };
  const service = { stateDir: f.stateDir, sessions: { [caller.name]: caller, [worker.name]: worker },
    options: { nativePilotBuildMerges: true, nativePilotBuilds: true, nativePilotWorkerWrites: true }, archiveFenced: () => false,
    nativeOwners: { owners: new Map([[caller.name, owner], [worker.name, { launch: worker.name }]]), matches: (o, s) => o?.launch === s.name,
      inspect: async () => ({ process: 'running', buildBinding: owner.buildBinding }) },
    comparison: { journal: { status: async () => ({ reports: [{ kind: 'worker', scope, result_id: 'result', delivery_id: 'result' }] }) } },
    win: { withMergeCheck: (session, cwd, args, merge) => merge() } };
  return require('../lib/native/integration').integrate(service, caller, { operation: 'merge-worker', name: worker.name, commit: sha }, commandAsync, gitIdentityArgs);
}

test('a worker merge that would bring in a listed file is refused before anything happens, also once the worker removed it', async () => {
  for (const removed of [false, true]) {
    const f = await settled();
    // A native build merges only into a clean checkout.
    for (const name of Object.keys(IGNORED)) write(f.worktree, { [name]: null });
    const w = workerCheckout(f);
    write(w.worktree, { 'out/shared.txt': 'private\n' });
    run(w.worktree, 'add', '-f', 'out/shared.txt');
    run(w.worktree, 'commit', '-q', '-m', 'raw');
    const expected = notBrought('out/shared.txt', shortOf(w.worktree));
    if (removed) {
      run(w.worktree, 'rm', '-q', '--cached', 'out/shared.txt');
      run(w.worktree, 'commit', '-q', '-m', 'take it out');
    }
    await refusedWhole(f, 'merge', ['--no-ff', '--no-edit', w.branch], expected);
    const before = stateOf(f.worktree);
    await assert.rejects(nativeMerge(f, w), { message: expected });
    assert.deepEqual(stateOf(f.worktree), before);
    assert.equal(remoteHolds(f, 'private'), '');
    assert.equal(fs.readFileSync(path.join(w.worktree, 'out/shared.txt'), 'utf8'), 'private\n');
  }
});

test("merging the thread's own base, which tracks a file under a listed folder, goes through and is pushed", async () => {
  const f = await settled();
  f.elsewhere('main', { 'out/base.txt': 'base\n' }, 'main tracks a file under out');
  run(f.worktree, 'fetch', '-q', 'origin');
  await goes(f, 'merge', ['--no-ff', '--no-edit', 'origin/main']);
  assert.equal(tracked(f, 'HEAD').includes('out/base.txt'), true);
  await pushesByGit(f);
  assert.equal(f.remote(BRANCH), f.head());
});

test('a cherry-pick that would bring in a listed file is refused: one commit, a range, with -m, and from origin', async () => {
  const f = await settled();
  const w = workerCheckout(f);
  run(w.worktree, 'checkout', '-q', '-b', 'side');
  write(w.worktree, { 'out/side': 'private\n' });
  run(w.worktree, 'add', '-f', 'out/side');
  run(w.worktree, 'commit', '-q', '-m', 'raw');
  const adding = run(w.worktree, 'rev-parse', 'HEAD'), sha = shortOf(w.worktree);
  run(w.worktree, 'checkout', '-q', w.branch);
  commit(w.worktree, { 'other.txt': 'other\n' }, 'other');
  run(w.worktree, 'merge', '-q', '--no-ff', '--no-edit', 'side');
  const merge = run(w.worktree, 'rev-parse', 'HEAD');
  await refusedWhole(f, 'cherry-pick', [adding], notBrought('out/side', sha));
  const range = await gitOp(f, 'cherry-pick', ['-m', '1', `${f.head()}..${w.branch}`]);
  assert.equal(range.ok, false);
  assert.ok(range.stderr.startsWith('these commits add out/side (commit '), range.stderr);
  await refusedWhole(f, 'cherry-pick', ['-m', '1', merge], notBrought('out/side', shortOf(w.worktree)));
  run(w.worktree, 'push', '-q', 'origin', 'side');
  await refusedWhole(f, 'cherry-pick', ['-x', adding], notBrought('out/side', sha));
  // Against its second parent the merge brings only what the other branch did.
  await goes(f, 'cherry-pick', ['--mainline=2', merge]);
  assert.equal(tracked(f, 'HEAD').includes('other.txt'), true);

  const g = await settled();
  publish(g, { 'conf/local.log': 'shared\n' });
  const editor = workerCheckout(g);
  commit(editor.worktree, { 'conf/local.log': 'shared 2\n' }, 'edit the published file');
  await goes(g, 'cherry-pick', [editor.branch]);
  assert.equal(fs.readFileSync(path.join(g.worktree, 'conf/local.log'), 'utf8'), 'shared 2\n');
});

test('a revert that would bring a listed file back is refused', async () => {
  const f = await settled();
  publish(f, { 'conf/local.log': 'shared\n' });
  write(f.worktree, { 'conf/local.log': null });
  await committed(f, ['conf/local.log']);
  const expected = notBrought('conf/local.log', short(f));
  await refusedWhole(f, 'revert', ['--no-edit', 'HEAD'], expected);
  await refusedWhole(f, 'revert', ['--no-edit', 'HEAD~1..HEAD'], expected);
});

test('going on with or giving up a merge or pick is never refused', async () => {
  const f = await settled();
  run(f.repo, 'config', 'core.editor', 'true');
  const w = workerCheckout(f);
  write(w.worktree, { 'out/up': 'private\n' });
  run(w.worktree, 'add', '-f', 'out/up');
  run(w.worktree, 'commit', '-q', '-m', 'raw');
  const other = workerCheckout(f, 'w2');
  commit(other.worktree, { 'a.txt': 'one\nworker\nthree\n' }, 'worker edits two');
  commit(f.worktree, { 'a.txt': 'one\nthread\nthree\n' }, 'thread edits two');
  // With no commit named, a merge takes the upstream, which here holds a listed file.
  run(f.worktree, 'branch', '-q', `--set-upstream-to=${w.branch}`);
  await refusedWhole(f, 'merge', [], notBrought('out/up', shortOf(w.worktree)));
  const resolve = () => { write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' }); run(f.worktree, 'add', 'a.txt'); };
  for (const operation of ['merge', 'cherry-pick']) {
    const before = f.head();
    assert.equal((await gitOp(f, operation, [other.branch])).ok, false, operation);
    await goes(f, operation, ['--abort']);
    assert.equal(f.head(), before);
    assert.equal((await gitOp(f, operation, [other.branch])).ok, false, operation);
    resolve();
    await goes(f, operation, ['--continue']);
    assert.notEqual(f.head(), before);
    run(f.worktree, 'reset', '-q', '--hard', before);
  }
});

function shimGh(f, t) {
  const bin = path.join(path.dirname(f.repo), 'bin'), log = path.join(bin, 'gh.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho "$*" >> '${log}'\n`, { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  t.after(() => { process.env.PATH = before; });
  return log;
}

test('every way of publishing refuses a raw commit of a listed file, while the switch is pending and after it', async t => {
  const f = await movedWithIgnored();
  const log = shimGh(f, t);
  rawCommit(f, 'conf/app.txt', 'conf/local.log');
  const file = `conf/local.log (commit ${short(f)})`;
  const input = { action: 'push', thread_id: ID, project: f.repo, worktree: f.worktree, branch: BRANCH, sha: f.head() };
  const handoffs = async expected => {
    const reply = await f.m.handoffAction({ ...input, export_id: 'e1', pre_push_remote_tip: null }, f.repo);
    assert.deepEqual([reply.result, reply.error], ['rejected', expected], JSON.stringify(reply));
    await assert.rejects(f.m.handoffAction(input, f.repo), { message: expected });
  };
  // `check` and `push` are what `--finish` asks.
  for (const action of ['check', 'push']) assert.equal((await f.call(action, { commit: f.head() })).reason, refusalOf(file, 'was', ABORT), action);
  await handoffs(refusalOf(file, 'was', ABORT));
  await f.call('clear');
  const expected = refusalOf(file, 'was', ASK);
  for (const [operation, args] of [['push', ['origin', BRANCH]], ['pr', []]]) {
    const result = await gitOp(f, operation, args);
    assert.deepEqual([result.ok, result.stderr], [false, `${expected}.\n`], operation);
  }
  await handoffs(expected);
  assert.equal(fs.existsSync(log), false, 'gh was not called');
  assert.equal(f.remote(BRANCH), '');
  onDisk(f);
});

test('an edited or stale copy of the branch on GitHub gives no permission', async () => {
  // Edited: a commit of the same files that is not the one being pushed.
  const f = await settled();
  write(f.worktree, { '.env': 'private\n' });
  rawCommit(f, '.env');
  const side = run(f.worktree, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD^', '-m', 'side');
  run(f.worktree, 'update-ref', `refs/remotes/origin/${BRANCH}`, side);
  await refusedWhole(f, 'push', ['origin', BRANCH], refusalOf(`.env (commit ${short(f)})`, 'was', ASK));
  assert.equal(f.remote(BRANCH), '');

  // Stale: GitHub's branch no longer has the file.
  const g = await settled();
  const without = g.head();
  publish(g, { 'conf/local.log': 'shared\n' });
  run(g.bare, 'update-ref', `refs/heads/${BRANCH}`, without);
  run(g.worktree, 'rm', '-q', '--cached', 'conf/local.log');
  run(g.worktree, 'commit', '-q', '-m', 'take it out');
  write(g.worktree, { 'conf/local.log': 'private\n' });
  rawCommit(g, 'conf/local.log');
  await refusedWhole(g, 'push', ['origin', BRANCH], refusalOf(`conf/local.log (commit ${short(g)})`, 'was', ASK));
  assert.equal(remoteHolds(g, 'private'), '');
});

test('GitHub is asked only when a listed file was found, and a push is refused when it cannot be read', async () => {
  const f = await settled();
  let asked = 0;
  const read = f.m.fetchHandoffBranch.bind(f.m);
  f.m.fetchHandoffBranch = (...args) => { asked++; return read(...args); };
  await pushesByGit(f);
  assert.equal(asked, 0);
  rawCommit(f, '.env');
  fs.renameSync(f.bare, `${f.bare}.away`);
  const result = await gitPush(f);
  assert.equal(result.ok, false);
  assert.match(result.stderr, UNCHECKED);
  assert.equal(asked, 1);
});

test('a worker edits a listed file its HEAD holds, and the merge and the push go through', async () => {
  const f = await settled();
  publish(f, { 'out/x': 'shared\n' });
  const w = workerCheckout(f);
  write(w.worktree, { 'out/x': 'shared 2\n' });
  const byName = await w.commit(['out/x']);
  assert.equal(byName.ok, true, byName.stderr);
  write(w.worktree, { 'out/x': 'shared 3\n', 'out/new': 'private\n' });
  const byFolder = await w.commit(['out']);
  assert.equal(byFolder.ok, true, byFolder.stderr);
  assert.ok(byFolder.stdout.includes(`${LEFT_OUT}out/new. ${TAIL}\n`), byFolder.stdout);
  assert.equal(run(w.worktree, 'show', 'HEAD:out/x'), 'shared 3');
  write(f.worktree, { 'out/x': 'shared\n' });
  await goes(f, 'merge', ['--no-ff', '--no-edit', w.branch]);
  await pushesByGit(f);
  assert.equal(f.remote(BRANCH), f.head());
  assert.equal(remoteHolds(f, 'private'), '');
});

// The thread after the user published `.env`; `f.next` switches from main to `rel`.
async function publishedEnv() {
  const f = await settled();
  publish(f, { '.env': 'shared env\n' });
  branchesAfter(f);
  f.next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  return f;
}

test('a published file is edited, pushed and carried through a further switch', async () => {
  const f = await publishedEnv();
  write(f.worktree, { '.env': 'shared env 2\n' });
  assert.deepEqual(await committed(f, ['.env']), ['.env']);
  await pushesByGit(f);
  const moved = await f.next('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  assert.equal(show(f, `${moved.tip}:.env`), 'shared env 2');
  assert.deepEqual(await f.next('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.equal(f.remote(BRANCH), moved.tip);
  onDisk(f, { '.env': 'shared env 2\n', 'out/x': 'built\n' });
});

test('a switch that stops on conflicts keeps a published file in the change, and --abort leaves it', async () => {
  for (const end of ['continue', 'abort']) {
    const f = await publishedEnv();
    // Committed alone: a raw `add -A` would take the private files, which now refuses the switch.
    write(f.worktree, { 'a.txt': 'one\nthread\nthree\n' });
    await committed(f, ['a.txt']);
    const before = f.head();
    f.elsewhere('rel', { 'a.txt': 'one\nrel\nthree\n' }, 'rel edits two');
    assert.equal((await f.next('start')).outcome, 'conflicts', end);
    if (end === 'continue') {
      write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
      const moved = await f.next('continue');
      assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
      assert.equal(show(f, `${moved.tip}:.env`), 'shared env');
    } else {
      const answer = await f.next('abort');
      assert.deepEqual([answer.outcome, answer.new_work], ['aborted', false], JSON.stringify(answer));
      assert.equal(f.head(), before);
      assert.equal(show(f, `${BRANCH}:.env`), 'shared env');
    }
    onDisk(f, { '.env': 'shared env\n' });
  }
});

test('a base that tracks an ignored file is refused by git, and a file tracked before the move stays in the change', async () => {
  const f = fixture(); ignoring(f); const before = work(f);
  f.elsewhere('main', { '.env': 'theirs\n' }, 'main tracks .env');
  write(f.worktree, { '.env': 'secret\n' });
  const answer = await f.call('start');
  assert.deepEqual([answer.outcome, answer.code], ['refused', 'replay_failed'], JSON.stringify(answer));
  assert.equal(f.head(), before);
  onDisk(f, { '.env': 'secret\n' });

  const g = fixture(); ignoring(g);
  write(g.worktree, { 'keep.log': 'kept\n' });
  rawCommit(g, 'keep.log');
  const moved = await g.call('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  assert.equal(show(g, `${moved.tip}:keep.log`), 'kept');
  assert.deepEqual(await g.call('push', { commit: g.head() }), { outcome: 'pushed' });
});

test('names saved in a journal by an earlier version give no permission', async () => {
  const f = await settled();
  const saved = JSON.parse(journal(f));
  Object.assign(saved.members.primary, { named: ['.env'], named_before: ['.env'], own: ['.env'] });
  fs.writeFileSync(path.join(f.stateDir, 'base-switches', `${ID}.json`), JSON.stringify(saved));
  const byName = await commitPaths(f, ['.env']);
  assert.deepEqual([byName.ok, byName.stderr], [false, notByName('.env', 'was')]);
  write(f.worktree, { 'conf/app.txt': 'again\n' });
  assert.ok((await commitPaths(f, ['.'])).stdout.includes(`${LEFT_OUT}.env, conf/local.log, out/x. ${TAIL}\n`));
  assert.deepEqual(changed(f), ['conf/app.txt']);
  rawCommit(f, '.env');
  await refusedWhole(f, 'push', ['origin', BRANCH], refusalOf(`.env (commit ${short(f)})`, 'was', ASK));
});

// While a merge, pick, revert or switch is stopped, a listed file counts by its contents.
const neither = (files, what, one = true) => `${files} ${one ? 'was' : 'were'} ignored before the thread moved to another base, and ${one ? 'its' : 'their'} contents are not those of either side, so ${one ? 'it is' : 'they are'} not committed while ${what} is stopped. Put back the version of the side that has it and finish first, then edit it. If it is a private file, move it out of the way or ask the user`;
const PRIVATE = 'private\n';
const onBase = { 'out/base.txt': 'base\n', 'out/two.txt': 'two\n' };
const threadLine = 'one\nthread\nthree\n';
const exists = (f, spec) => spawnSync('git', ['-C', f.worktree, 'cat-file', '-e', spec]).status === 0;
const stagedNames = dir => run(dir, 'diff', '--cached', '--name-only');
// The remote holds the private contents in no commit, and they are still on disk.
function stillPrivate(f, name) {
  assert.equal(remoteHolds(f, 'private'), '');
  assert.equal(fs.readFileSync(path.join(f.worktree, name), 'utf8'), PRIVATE, name);
}
async function refusedCommit(f, paths, expected) {
  const before = stateOf(f.worktree);
  const result = await commitPaths(f, paths);
  assert.deepEqual([result.ok, result.stderr], [false, `${expected}.\n`], paths.join(' '));
  assert.deepEqual(stateOf(f.worktree), before, paths.join(' '));
}
async function stops(f, operation, args) {
  const result = await gitOp(f, operation, args);
  assert.equal(result.ok, false, `${operation} should stop on a conflict: ${result.stdout}`);
}
// The thread on main after a switch, `.env`, `out/` and `conf/local.log` protected. With `switched`, the
// switch is still pending.
async function thread(switched) {
  const f = await movedWithIgnored();
  if (!switched) await f.call('clear');
  await committed(f, ['conf']);
  run(f.repo, 'config', 'core.editor', 'true');
  return f;
}
// The thread takes in files main tracks under `out/`.
async function takesIn(f, files = onBase) {
  fs.rmSync(path.join(f.worktree, 'out/x'), { force: true });
  f.elsewhere('main', files, 'main tracks files under out');
  run(f.worktree, 'fetch', '-q', 'origin');
  await goes(f, 'merge', ['--no-ff', '--no-edit', 'origin/main']);
}
// Main and the thread edit the same line, so merging main stops.
async function stopsOnMain(f, extra = {}) {
  write(f.worktree, { 'a.txt': threadLine });
  await committed(f, ['a.txt']);
  f.elsewhere('main', { 'a.txt': 'one\nmain\nthree\n', ...extra }, 'main edits two');
  run(f.worktree, 'fetch', '-q', 'origin');
  await stops(f, 'merge', ['--no-ff', '--no-edit', 'origin/main']);
}
const resolve = f => write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
// The thread deleted `out/base.txt`, which its base tracks, and merging the base stops.
async function deletedHere(f) {
  await takesIn(f);
  write(f.worktree, { 'out/base.txt': null });
  await committed(f, ['out/base.txt']);
  await stopsOnMain(f);
  resolve(f);
  return 'out/base.txt';
}
// A worker's branch cut before the thread deletes `name`; merging or picking it stops.
async function workerBefore(f, name, { operation = 'merge', pushed = false, theirs = {} } = {}) {
  const w = workerCheckout(f);
  write(w.worktree, { 'a.txt': 'one\nworker\nthree\n', ...theirs });
  assert.equal((await w.commit(Object.keys({ 'a.txt': 0, ...theirs }))).ok, true);
  write(f.worktree, { [name]: null });
  assert.deepEqual(await committed(f, [name]), [name]);
  write(f.worktree, { 'a.txt': threadLine });
  await committed(f, ['a.txt']);
  // Raw, as a push is refused while a switch is pending.
  if (pushed) run(f.worktree, 'push', '-q', 'origin', BRANCH);
  await stops(f, operation, [w.branch]);
  resolve(f);
}
// The thread's `HEAD` holds `out/base.txt`, and the worker's branch being merged deleted it.
async function deletedThere(f) {
  await takesIn(f);
  const w = workerCheckout(f);
  write(w.worktree, { 'out/base.txt': null, 'a.txt': 'one\nworker\nthree\n' });
  assert.equal((await w.commit(['out/base.txt', 'a.txt'])).ok, true);
  write(f.worktree, { 'a.txt': threadLine });
  await committed(f, ['a.txt']);
  await stops(f, 'merge', [w.branch]);
  resolve(f);
  return 'out/base.txt';
}
// A published file the thread then deleted, at a path only the worker's side still holds.
async function publishedThenDeleted(f, options) {
  publish(f, { 'conf/local.log': 'shared\n' }, options?.branch);
  await workerBefore(f, 'conf/local.log', options);
  return 'conf/local.log';
}
// By name the commit is refused; by folder the file is left out, and the merge goes through and is pushed.
async function keptOut(f, name, folder, skipped) {
  write(f.worktree, { [name]: PRIVATE });
  await refusedCommit(f, [name], neither(name, 'a merge'));
  await refusedCommit(f, ['a.txt', name], neither(name, 'a merge'));
  const result = await commitPaths(f, ['a.txt', folder]);
  assert.equal(result.ok, true, result.stderr);
  assert.ok(result.stdout.includes(`${LEFT_OUT}${skipped}. ${TAIL}\n`), result.stdout);
  assert.equal(exists(f, 'HEAD^2'), true, 'the merge is finished');
  assert.equal(exists(f, `HEAD:${name}`), false);
  await pushesByGit(f);
  assert.equal(f.remote(BRANCH), f.head());
  stillPrivate(f, name);
}

test('in a stopped merge of the base, private contents at a path the thread deleted are not committed', async () => {
  for (const folder of ['.', 'out']) {
    const f = await thread();
    await keptOut(f, await deletedHere(f), folder, folder === '.' ? 'out/base.txt, .env, conf/local.log' : 'out/base.txt');
  }
});

test("in a stopped merge of a worker's branch, private contents at a deleted published path are not committed", async () => {
  const f = await thread();
  const name = await publishedThenDeleted(f);
  write(f.worktree, { 'conf/app.txt': 'again\n' });
  await keptOut(f, name, 'conf', 'conf/local.log');
  assert.equal(run(f.worktree, 'show', 'HEAD:conf/app.txt'), 'again');
});

test('a refused commit in a stopped cherry-pick leaves nothing private staged, and --continue commits none', async () => {
  for (const pushed of [false, true]) {
    const f = await thread();
    const name = await publishedThenDeleted(f, { operation: 'cherry-pick', pushed });
    write(f.worktree, { [name]: PRIVATE });
    await refusedCommit(f, [name], neither(name, 'a cherry-pick'));
    // Git refuses a commit of paths during a pick.
    const folder = await commitPaths(f, ['conf']);
    assert.equal(folder.ok, false);
    assert.match(folder.stderr, /cherry-pick[\s\S]*Left out of the commit/);
    assert.equal(stagedNames(f.worktree).includes(name), false);
    run(f.worktree, 'add', 'a.txt');
    await goes(f, 'cherry-pick', ['--continue']);
    assert.equal(exists(f, `HEAD:${name}`), false);
    await pushesByGit(f);
    stillPrivate(f, name);
  }
});

test('a private file staged by hand stops --continue and every commit while stopped, but not --abort', async () => {
  const starts = {
    merge: f => stopsOnMain(f),
    'cherry-pick': async f => {
      const w = workerCheckout(f);
      commit(w.worktree, { 'a.txt': 'one\nworker\nthree\n' }, 'worker edits two');
      write(f.worktree, { 'a.txt': threadLine });
      await committed(f, ['a.txt']);
      await stops(f, 'cherry-pick', [w.branch]);
    },
    revert: async f => {
      for (const content of [threadLine, 'one\nlater\nthree\n']) { write(f.worktree, { 'a.txt': content }); await committed(f, ['a.txt']); }
      await stops(f, 'revert', ['--no-edit', 'HEAD~1']);
    },
  };
  for (const [operation, start] of Object.entries(starts)) {
    const f = await thread();
    await start(f);
    write(f.worktree, { 'conf/local.log': PRIVATE });
    run(f.worktree, 'add', '-f', 'conf/local.log');
    resolve(f);
    run(f.worktree, 'add', 'a.txt');
    const expected = neither('conf/local.log', `a ${operation}`);
    await refusedWhole(f, operation, ['--continue'], expected);
    write(f.worktree, { 'other.txt': 'other\n' });
    await refusedCommit(f, ['other.txt'], expected);
    const head = f.head();
    await goes(f, operation, ['--abort']);
    assert.equal(f.head(), head);
    assert.equal(remoteHolds(f, 'private'), '');
  }
});

test('private contents at a file only HEAD holds, deleted by the other side, are not committed', async () => {
  for (const folder of ['.', 'out']) {
    const f = await thread();
    await keptOut(f, await deletedThere(f), folder, folder === '.' ? 'out/base.txt, .env, conf/local.log' : 'out/base.txt');
  }
});

// The thread deleted `out/base.txt`, and a switch to `rel`, which tracks it, stops.
async function switchStop() {
  const f = await thread();
  await takesIn(f);
  write(f.worktree, { 'out/base.txt': null, 'a.txt': threadLine });
  await committed(f, ['out/base.txt', 'a.txt']);
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/rel');
  f.elsewhere('rel', { 'a.txt': 'one\nrel\nthree\n' }, 'rel edits two');
  f.next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  assert.equal((await f.next('start')).outcome, 'conflicts');
  return f;
}

test('a stopped switch does not commit private contents at a path the thread deleted, and finishes without them', async () => {
  const f = await switchStop();
  write(f.worktree, { 'out/base.txt': PRIVATE });
  await refusedCommit(f, ['out/base.txt'], neither('out/base.txt', 'a switch'));
  const folder = await commitPaths(f, ['out']);
  assert.equal(folder.ok, false, 'git refuses a commit of paths during the pick');
  assert.ok(folder.stderr.includes(`${LEFT_OUT}out/base.txt. `), folder.stderr);
  assert.equal(stagedNames(f.worktree).split('\n').includes('out/base.txt') && exists(f, ':out/base.txt'), false);
  resolve(f);
  const moved = await f.next('continue');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  assert.equal(exists(f, `${moved.tip}:out/base.txt`), false);
  assert.deepEqual(await f.next('check', { commit: moved.tip }), { outcome: 'ready' });
  assert.deepEqual(await f.next('push', { commit: moved.tip }), { outcome: 'pushed' });
  assert.equal(f.remote(BRANCH), moved.tip);
  stillPrivate(f, 'out/base.txt');
});

test('switch --continue refuses a private file staged by hand, and changes nothing', async () => {
  const f = await switchStop();
  write(f.worktree, { 'out/base.txt': PRIVATE });
  run(f.worktree, 'add', '-f', 'out/base.txt');
  resolve(f);
  const before = stateOf(f.worktree);
  const answer = await f.next('continue');
  assert.deepEqual(answer, { outcome: 'refused', code: 'ignored_file', reason: neither('out/base.txt', 'a switch') });
  assert.deepEqual(stateOf(f.worktree), before);
  stillPrivate(f, 'out/base.txt');
});

test('in a merge stopped during a pending switch, the private file stays out of the finishing push', async () => {
  const f = await thread();
  await takesIn(f);
  write(f.worktree, { 'mine.txt': 'mine\n' });
  await committed(f, ['mine.txt']);
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/rel');
  const next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  assert.equal((await next('start')).outcome, 'moved');
  await workerBefore(f, 'out/base.txt');
  write(f.worktree, { 'out/base.txt': PRIVATE });
  await refusedCommit(f, ['out/base.txt'], neither('out/base.txt', 'a merge'));
  assert.equal((await commitPaths(f, ['a.txt'])).ok, true);
  assert.deepEqual(await next('check', { commit: f.head() }), { outcome: 'ready' });
  assert.deepEqual(await next('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.equal(f.remote(BRANCH), f.head());
  stillPrivate(f, 'out/base.txt');
});

test('the push check alone refuses a raw merge commit holding contents of neither side', async t => {
  const cases = {
    'deleted here': deletedHere,
    'published on another branch, then deleted': f => publishedThenDeleted(f, { branch: 'shared' }),
    'deleted there': deletedThere,
  };
  for (const [label, start] of Object.entries(cases)) {
    const f = await thread(true);
    const log = path.join(path.dirname(f.repo), 'bin', 'gh.log');
    if (label === 'deleted here') shimGh(f, t);
    const name = await start(f);
    write(f.worktree, { [name]: PRIVATE });
    run(f.worktree, 'add', '-f', 'a.txt', name);
    run(f.worktree, 'commit', '-q', '-m', 'raw merge');
    assert.equal(exists(f, 'HEAD^2'), true);
    const remote = f.remote(BRANCH);
    const file = `${name} (commit ${short(f)})`;
    for (const action of ['check', 'push']) assert.equal((await f.call(action, { commit: f.head() })).reason, refusalOf(file, 'was', ABORT), `${label} ${action}`);
    await f.call('clear');
    const expected = refusalOf(file, 'was', ASK);
    for (const [operation, args] of [['push', ['origin', BRANCH]], ['pr', []]]) {
      const result = await gitOp(f, operation, args);
      assert.deepEqual([result.ok, result.stderr], [false, `${expected}.\n`], `${label} ${operation}`);
    }
    const input = { action: 'push', thread_id: ID, project: f.repo, worktree: f.worktree, branch: BRANCH, sha: f.head() };
    await assert.rejects(f.m.handoffAction(input, f.repo), { message: expected }, label);
    assert.equal(f.remote(BRANCH), remote, label);
    assert.equal(fs.existsSync(log), false, 'gh was not called');
    stillPrivate(f, name);
  }
});

test('a revert whose result deletes a file HEAD holds keeps private contents out of its commit', async () => {
  const f = await thread();
  publish(f, { 'conf/local.log': 'shared\n', 'a.txt': threadLine });
  write(f.worktree, { 'a.txt': 'one\nlater\nthree\n' });
  await committed(f, ['a.txt']);
  await stops(f, 'revert', ['--no-edit', 'HEAD~1']);
  resolve(f);
  write(f.worktree, { 'conf/local.log': PRIVATE, 'conf/app.txt': 'again\n' });
  run(f.worktree, 'add', 'a.txt');
  await refusedCommit(f, ['conf/local.log'], neither('conf/local.log', 'a revert'));
  const result = await commitPaths(f, ['a.txt', 'conf']);
  assert.equal(result.ok, true, result.stderr);
  assert.ok(result.stdout.includes(`${LEFT_OUT}conf/local.log. ${TAIL}\n`), result.stdout);
  assert.equal(exists(f, 'HEAD:conf/local.log'), false);
  assert.equal(run(f.worktree, 'show', 'HEAD:conf/app.txt'), 'again');
  await pushesByGit(f);
  stillPrivate(f, 'conf/local.log');
});

test('a merge of the base that brings a new listed file goes through, clean or stopped on another file', async () => {
  const f = await thread();
  await takesIn(f);
  await pushesByGit(f);
  assert.equal(f.remote(BRANCH), f.head());
  await stopsOnMain(f, { 'out/later': 'later\n' });
  resolve(f);
  const result = await commitPaths(f, ['a.txt']);
  assert.equal(result.ok, true, result.stderr);
  assert.equal(run(f.worktree, 'show', 'HEAD:out/later'), 'later');
  await pushesByGit(f);
  assert.equal(f.remote(BRANCH), f.head());
});

test("the one side's exact contents and mode are committed, by folder and by name; another mode is not", async () => {
  for (const paths of [['a.txt', 'out'], ['a.txt', 'out/base.txt', 'out/tool.sh']]) {
    const f = await thread();
    f.elsewhere('main', { ...onBase, 'out/tool.sh': '#!/bin/sh\n' }, 'main tracks files under out');
    fs.chmodSync(path.join(f.other, 'out/tool.sh'), 0o755);
    run(f.other, 'commit', '-q', '-am', 'executable');
    run(f.other, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
    await takesIn(f, {});
    write(f.worktree, { 'out/base.txt': null, 'out/tool.sh': null });
    await committed(f, ['out/base.txt', 'out/tool.sh']);
    await stopsOnMain(f);
    resolve(f);
    // By name, the repository's own rules ignore the folder too.
    if (paths.length > 2) fs.appendFileSync(path.join(f.repo, '.git', 'info', 'exclude'), 'out/\n');
    write(f.worktree, { 'out/base.txt': 'base\n', 'out/tool.sh': '#!/bin/sh\n' });
    fs.chmodSync(path.join(f.worktree, 'out/tool.sh'), 0o644);
    await refusedCommit(f, ['out/tool.sh'], neither('out/tool.sh', 'a merge'));
    fs.chmodSync(path.join(f.worktree, 'out/tool.sh'), 0o755);
    const result = await commitPaths(f, paths);
    assert.equal(result.ok, true, result.stderr);
    assert.equal(run(f.worktree, 'show', 'HEAD:out/base.txt'), 'base');
    assert.match(run(f.worktree, 'ls-tree', 'HEAD', 'out/tool.sh'), /^100755 /);
    await pushesByGit(f);
    assert.equal(f.remote(BRANCH), f.head());
  }
});

test('a file both sides hold is edited while resolving, and again after the merge', async () => {
  const f = await thread();
  await takesIn(f);
  write(f.worktree, { 'out/base.txt': 'base\nthread\n' });
  await committed(f, ['out/base.txt']);
  f.elsewhere('main', { 'out/base.txt': 'base\nmain\n' }, 'main edits it');
  run(f.worktree, 'fetch', '-q', 'origin');
  await stops(f, 'merge', ['--no-ff', '--no-edit', 'origin/main']);
  write(f.worktree, { 'out/base.txt': 'base\nboth\n' });
  const result = await commitPaths(f, ['out']);
  assert.equal(result.ok, true, result.stderr);
  assert.equal(run(f.worktree, 'show', 'HEAD:out/base.txt'), 'base\nboth');
  await pushesByGit(f);
  write(f.worktree, { 'out/base.txt': 'base\nafter\n' });
  assert.deepEqual(await committed(f, ['out/base.txt']), ['out/base.txt']);
  await pushesByGit(f);
  assert.equal(f.remote(BRANCH), f.head());
});

const another = (name, then = 'Ask the user') => `GitHub's branch has another version of ${name}. ${then}`;
const REDO = 'If that is an edit of the shared file, abort the switch, push the edit and switch again; otherwise ask the user';
const backupOf = leaf => `refs/wheelchair/base-switch/${ID}/op2/${leaf}`;

test('an abort backup holds no private file, and neither push --mirror nor a push of it by name is allowed', async () => {
  const f = await publishedEnv();
  write(f.worktree, { 'a.txt': threadLine });
  await committed(f, ['a.txt']);
  f.elsewhere('rel', { 'a.txt': 'one\nrel\nthree\n' }, 'rel edits two');
  assert.equal((await f.next('start')).outcome, 'conflicts');
  write(f.worktree, { '.env': PRIVATE });
  run(f.worktree, 'add', '-f', '.env');
  assert.equal((await f.next('abort')).outcome, 'aborted');
  const after = backupOf('after');
  assert.equal(run(f.repo, 'log', '--all', '--format=%h', '-Sprivate'), '');
  await refusedWhole(f, 'push', ['--mirror', 'origin'], oneForm());
  await refusedWhole(f, 'push', ['origin', `${after}:refs/heads/backup`], oneForm());
  assert.equal(f.remote('backup'), '');
  assert.equal(remoteHolds(f, 'private'), '');
});

test('push --mirror is refused also with no listed file in any unpublished commit', async () => {
  const f = await settled();
  publish(f, { 'out/x': 'shared\n' }, 'shared');
  await refusedWhole(f, 'push', ['--mirror', '--dry-run', 'origin'], oneForm());
});

test("the WIP commit of Archive is refused for other contents at a path GitHub's branch holds", async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, { 'conf/local.log': 'log\n' });
  await newRound(f, { bases: { primary: 'main' } });
  publish(f, { 'conf/local.log': 'shared\n' }, NEXT);
  write(f.worktree, { 'conf/local.log': null });
  await committed(f, ['conf/local.log']);
  write(f.worktree, { 'conf/local.log': PRIVATE });
  await archive(f, f.lead, f.worktree, NEXT);
  await refusedWhole(f, 'push', ['origin', NEXT], refusalOf(`conf/local.log (commit ${short(f)})`, 'was', another('conf/local.log')));
  assert.equal(remoteHolds(f, 'private'), '');
});

test("a raw merge adding private contents at a path GitHub's branch holds is refused by every way of publishing", async t => {
  const f = await publishedEnv();
  const log = shimGh(f, t);
  assert.equal((await f.next('start')).outcome, 'moved');
  await workerBefore(f, '.env');
  write(f.worktree, { '.env': PRIVATE });
  run(f.worktree, 'add', '-f', 'a.txt', '.env');
  run(f.worktree, 'commit', '-q', '-m', 'raw merge');
  const remote = f.remote(BRANCH), file = `.env (commit ${short(f)})`;
  for (const action of ['check', 'push']) {
    const answer = await f.next(action, { commit: f.head() });
    assert.equal(answer.reason, refusalOf(file, 'was', another('.env', REDO)), `${action}: ${JSON.stringify(answer)}`);
  }
  await f.next('clear');
  const expected = refusalOf(file, 'was', another('.env'));
  await refusedWhole(f, 'push', ['origin', BRANCH], expected);
  await refusedWhole(f, 'pr', [], expected);
  const input = { action: 'push', thread_id: ID, project: f.repo, worktree: f.worktree, branch: BRANCH, sha: f.head() };
  await assert.rejects(f.m.handoffAction(input, f.repo), { message: expected });
  assert.equal(f.remote(BRANCH), remote);
  assert.equal(fs.existsSync(log), false, 'gh was not called');
  stillPrivate(f, '.env');
});

test('a published file carried through a switch unchanged is pushed, and so are later edits of it', async () => {
  const f = await publishedEnv();
  assert.equal((await f.next('start')).outcome, 'moved');
  assert.deepEqual(await f.next('check', { commit: f.head() }), { outcome: 'ready' });
  write(f.worktree, { '.env': 'shared env 2\n' });
  await committed(f, ['.env']);
  assert.deepEqual(await f.next('push', { commit: f.head() }), { outcome: 'pushed' });
  await f.next('clear');
  write(f.worktree, { '.env': 'shared env 3\n' });
  await committed(f, ['.env']);
  await pushesByGit(f);
  assert.equal(f.remote(BRANCH), f.head());
});

test('an unpushed edit of a published file stops the finish until it is pushed and the switch is done again', async () => {
  const edits = {
    contents: f => write(f.worktree, { '.env': 'shared env 2\n' }),
    mode: f => fs.chmodSync(path.join(f.worktree, '.env'), 0o755),
  };
  for (const [label, edit] of Object.entries(edits)) {
    const f = await publishedEnv();
    const published = f.remote(BRANCH);
    edit(f);
    await committed(f, ['.env']);
    assert.equal((await f.next('start')).outcome, 'moved', label);
    const expected = refusalOf(`.env (commit ${short(f)})`, 'was', another('.env', REDO));
    for (const action of ['check', 'push']) {
      const answer = await f.next(action, { commit: f.head() });
      assert.equal(answer.reason, expected, `${label} ${action}: ${JSON.stringify(answer)}`);
    }
    assert.equal(f.remote(BRANCH), published, label);
    assert.equal((await f.next('abort')).outcome, 'aborted', label);
    await pushesByGit(f);
    const again = (action, extra) => f.next(action, { operation: 'op3', ...extra });
    assert.equal((await again('start')).outcome, 'moved', label);
    assert.deepEqual(await again('push', { commit: f.head() }), { outcome: 'pushed' }, label);
    assert.equal(f.remote(BRANCH), f.head(), label);
  }
});

test("a merge over an unpushed deletion of a published file is refused by the push, without the commit rule", async () => {
  const f = await thread();
  const name = await publishedThenDeleted(f);
  write(f.worktree, { [name]: PRIVATE });
  run(f.worktree, 'add', '-f', 'a.txt', name);
  run(f.worktree, 'commit', '-q', '-m', 'raw merge');
  await refusedWhole(f, 'push', ['origin', BRANCH], refusalOf(`${name} (commit ${short(f)})`, 'was', another(name)));
  stillPrivate(f, name);
});

test('after a removal staged by merge --squash, cherry-pick -n or revert -n, a private file at that path is not committed', async () => {
  const removals = {
    squash: f => goes(f, 'merge', ['--squash', 'origin/main']),
    'cherry-pick': f => goes(f, 'cherry-pick', ['-n', 'origin/main']),
    revert: (f, adding) => goes(f, 'revert', ['-n', adding]),
  };
  for (const [how, remove] of Object.entries(removals)) {
    for (const [folder, gitIgnores] of [['.', false], ['out', false], ['.', true]]) {
      const label = `${how} ${folder}${gitIgnores ? ', ignored by git' : ''}`;
      const f = await thread();
      await takesIn(f, { 'out/base.txt': 'base\n' });
      const adding = f.remote('main');
      await pushesByGit(f);
      f.elsewhere('main', { 'out/base.txt': null }, 'main drops it');
      run(f.worktree, 'fetch', '-q', 'origin');
      await remove(f, adding);
      assert.equal(exists(f, ':out/base.txt'), false, label);
      if (gitIgnores) fs.appendFileSync(path.join(f.repo, '.git', 'info', 'exclude'), 'out/\n');
      write(f.worktree, { 'out/base.txt': PRIVATE });
      // Git marks only `revert -n` as stopped, where the contents rule answers.
      const before = stateOf(f.worktree);
      const byName = await commitPaths(f, ['out/base.txt']);
      assert.deepEqual([byName.ok, byName.stderr], [false, how === 'revert' ? `${neither('out/base.txt', 'a revert')}.\n` : notByName('out/base.txt', 'was')], label);
      assert.deepEqual(stateOf(f.worktree), before, label);
      const result = await commitPaths(f, [folder]);
      assert.equal(result.ok, true, `${label}: ${result.stderr}`);
      assert.match(result.stdout, /Left out of the commit[^\n]*out\/base\.txt/, label);
      assert.equal(exists(f, 'HEAD:out/base.txt'), false, label);
      await pushesByGit(f);
      assert.equal(f.remote(BRANCH), f.head(), label);
      stillPrivate(f, 'out/base.txt');
    }
  }
});

test('a listed file HEAD holds is edited and deleted after a commit a hook rejected', async () => {
  const f = await thread();
  publish(f, { '.env': 'shared env\n', 'conf/local.log': 'shared\n' });
  const hook = path.join(f.repo, '.git', 'hooks', 'pre-commit');
  const rejectedThen = async (files, paths) => {
    write(f.worktree, files);
    fs.mkdirSync(path.dirname(hook), { recursive: true });
    fs.writeFileSync(hook, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    assert.equal((await commitPaths(f, paths)).ok, false, 'the hook rejects');
    fs.rmSync(hook);
    assert.deepEqual(await committed(f, paths), Object.keys(files).sort());
  };
  await rejectedThen({ '.env': 'shared env 2\n' }, ['.env']);
  await rejectedThen({ 'conf/local.log': 'shared 2\n' }, ['conf']);
  await rejectedThen({ 'conf/local.log': null }, ['conf']);
  write(f.worktree, { '.env': null });
  assert.deepEqual(await committed(f, ['.env']), ['.env']);
  await pushesByGit(f);
  assert.equal(f.remote(BRANCH), f.head());
});

// The one push allowed with files protected.
const oneForm = (branch = BRANCH, member = '') => `files ignored before the thread moved to another base are protected here, so the only push allowed is \`wc.js git push -u origin HEAD:${branch}${member}\`. Another push needs the lead to post a \`command\` card for the user`;
const refsOf = dir => run(dir, 'for-each-ref', '--format=%(objectname) %(refname)');
const inAnyRef = (f, text) => run(f.repo, 'log', '--all', '--format=%h', `-S${text}`);

test('with files protected, a push of any other form is refused and the remote is unchanged', async () => {
  const f = await thread(false);
  run(f.worktree, 'checkout', '-q', '-b', 'leak');
  write(f.worktree, { 'conf/local.log': PRIVATE });
  rawCommit(f, 'conf/local.log');
  const sha = f.head();
  run(f.worktree, 'tag', 'v1');
  const backup = `refs/wheelchair/base-switch/${ID}/op1/after`;
  run(f.worktree, 'update-ref', backup, sha);
  run(f.worktree, 'checkout', '-q', BRANCH);
  const before = refsOf(f.bare);
  const forms = [['--al', 'origin'], ['--all', 'origin'], ['--branch', 'origin'], ['--mirr', 'origin'], ['--mirror', 'origin'],
    ['--tag', 'origin'], ['--tags', 'origin'], ['origin', ':'], ['origin', '+:'], ['origin', ':x'], ['origin', '+HEAD:x'],
    ['origin', 'v1'], ['origin', `${sha}:refs/heads/x`], ['origin', 'leak'], ['origin', `${backup}:refs/heads/x`],
    ['origin', 'refs/heads/*:refs/heads/*'], [f.bare, 'HEAD:x'], ['origin', 'HEAD:x', 'leak'], ['origin', 'HEAD:'], ['origin', 'HEAD:x:y'],
    ['--', 'origin', 'HEAD'], ['--force-with-lease', 'origin', 'HEAD'], ['-o', 'x', 'origin', 'HEAD']];
  for (const args of forms) await refusedWhole(f, 'push', args, oneForm());
  assert.equal(refsOf(f.bare), before);
  assert.equal(remoteHolds(f, 'private'), '');
});

test('with files protected, a push naming no refspec is refused, whatever git would be configured to send', async () => {
  const f = await thread(false);
  for (const [key, value] of [['push.default', 'matching'], ['remote.origin.push', 'refs/heads/*:refs/heads/*'], ['remote.origin.mirror', 'true']]) run(f.repo, 'config', key, value);
  const before = refsOf(f.bare);
  for (const args of [[], ['origin'], ['-u', 'origin']]) await refusedWhole(f, 'push', args, oneForm());
  assert.equal(refsOf(f.bare), before);
});

test('with files protected, the named push goes through with each allowed option, in every checkout', async () => {
  const f = await thread(false);
  const forms = [['-u', 'origin', `HEAD:${BRANCH}`], ['origin', `HEAD:${BRANCH}`], ['origin', 'HEAD'], ['origin', BRANCH]];
  for (const option of ['-u', '--set-upstream', '-q', '--quiet', '-v', '--verbose', '--progress', '-n', '--dry-run', '--porcelain']) forms.push([option, 'origin', 'HEAD']);
  for (const args of forms) await goes(f, 'push', args);
  assert.equal(f.remote(BRANCH), f.head());
  const w = workerCheckout(f);
  for (const args of [['-u', 'origin', `HEAD:${w.branch}`], ['origin', w.branch]]) {
    const result = await f.m.git(w.session, { operation: 'push', args });
    assert.equal(result.ok, true, result.stderr);
  }
  assert.equal(f.remote(w.branch), f.head());
  const refused = await f.m.git(w.session, { operation: 'push', args: ['origin', BRANCH] });
  assert.equal(refused.stderr, `${oneForm(w.branch)}.\n`);
});

test('in a thread with several repositories the refusal names --repo, and the named push goes through', async () => {
  const { f, round } = twoMembers();
  ignoring(f);
  write(f.worktree, IGNORED);
  assert.equal((await round({ a: 'main', b: 'dev' })).outcome, 'finished');
  const gitA = args => f.m.git(f.lead, { operation: 'push', repo: 'a', args });
  const refused = await gitA(['--all', 'origin']);
  assert.deepEqual([refused.ok, refused.stderr], [false, `${oneForm(NEXT, ' --repo a')}.\n`]);
  const pushed = await gitA(['-u', 'origin', `HEAD:${NEXT}`]);
  assert.equal(pushed.ok, true, pushed.stderr);
  assert.equal(f.remote(NEXT), f.head());
});

test('a thread with no protected files pushes with --tags and with no refspec', async () => {
  const f = fixture(); work(f);
  await pushesByGit(f, ['-u', 'origin', BRANCH]);
  run(f.worktree, 'tag', 'v1');
  await pushesByGit(f, ['--tags']);
  assert.notEqual(run(f.bare, 'for-each-ref', 'refs/tags/v1'), '');
  commit(f.worktree, { 'more.txt': 'more\n' }, 'more');
  await pushesByGit(f, []);
  assert.equal(f.remote(BRANCH), f.head());
});

// The thread deleted `out/base.txt`, which both bases track and its ignore rules cover, main then
// edited it, and the switch has stopped on that.
async function stoppedOnDeleted(more = []) {
  const f = fixture();
  const names = ['out/base.txt', ...more];
  const holding = content => Object.fromEntries(names.map(name => [name, content]));
  f.elsewhere('dev', holding('base\n'), 'tracks a file');
  ignoring(f);
  f.elsewhere('main', holding('base\n'), 'tracks it too');
  write(f.worktree, holding(null));
  commit(f.worktree, { 'mine.txt': 'mine\n' }, 'thread work');
  f.elsewhere('main', holding('edited\n'), 'main edits it');
  write(f.worktree, { 'out/x': 'built\n' });
  const started = await f.call('start');
  assert.equal(started.outcome, 'conflicts', JSON.stringify(started));
  return f;
}
const copiesOf = (f, key = 'primary') => path.join(f.stateDir, 'base-switches', 'copies', ID, 'op1', key);
const copy = (f, name) => fs.readFileSync(path.join(copiesOf(f), name), 'utf8');
const modeOf = file => fs.statSync(file).mode & 0o777;

test('an undone switch copies private contents out of git, and no way of bringing the backup back publishes them', async () => {
  const f = await stoppedOnDeleted();
  write(f.worktree, { 'out/base.txt': PRIVATE, 'new.txt': 'new work\n' });
  const answer = await f.call('abort');
  assert.deepEqual(answer, { outcome: 'aborted', new_work: true, ref: `refs/wheelchair/base-switch/${ID}/op1/after`,
    copies: { folder: copiesOf(f), files: ['out/base.txt'] } });
  assert.deepEqual(await f.call('abort'), answer, 'a repeat answers the same');
  assert.equal(copy(f, 'out/base.txt'), PRIVATE);
  assert.equal(modeOf(path.join(copiesOf(f), 'out/base.txt')), 0o600);
  assert.equal(modeOf(copiesOf(f)), 0o700);
  assert.equal(modeOf(path.join(copiesOf(f), 'out')), 0o700);
  assert.equal(disk(f, 'out/base.txt'), null);
  assert.equal(inAnyRef(f, 'private'), '');
  assert.equal(show(f, `${answer.ref}:out/base.txt`), 'edited');
  assert.equal(run(f.repo, 'diff', '--name-status', `${answer.ref}^`, answer.ref), 'A\tnew.txt', 'the shared file is not deleted');
  const before = f.head();
  for (const way of [['merge', '--no-edit'], ['cherry-pick'], ['merge', '--squash']]) {
    const label = way.join(' ');
    run(f.worktree, 'reset', '-q', '--hard', before);
    run(f.worktree, 'clean', '-q', '-f', '-d');
    spawnSync('git', ['-C', f.worktree, ...way, answer.ref]);
    if (way[0] === 'merge') {
      spawnSync('git', ['-C', f.worktree, 'rm', '-q', '--ignore-unmatch', 'out/base.txt']);
      const result = await commitPaths(f, ['.']);
      assert.equal(result.ok, true, `${label}: ${result.stderr}`);
    }
    await pushesByGit(f, ['origin', `HEAD:refs/heads/back-${way.join('')}`]);
    assert.equal(run(f.bare, 'show', `back-${way.join('')}:new.txt`), 'new work', label);
  }
  assert.equal(remoteHolds(f, 'private'), '');
});

test('a staged version that differs from the disk is kept beside it, and neither is in the backup or its parent', async () => {
  const f = await stoppedOnDeleted();
  write(f.worktree, { 'out/base.txt': 'private staged\n', 'new.txt': 'staged work\n' });
  run(f.worktree, 'add', '-f', 'out/base.txt', 'new.txt');
  write(f.worktree, { 'out/base.txt': 'private disk\n', 'new.txt': 'later work\n' });
  const answer = await f.call('abort');
  assert.deepEqual(answer.copies.files, ['out/base.txt', 'out/base.txt.staged']);
  assert.deepEqual([copy(f, 'out/base.txt'), copy(f, 'out/base.txt.staged')], ['private disk\n', 'private staged\n']);
  assert.equal(inAnyRef(f, 'private'), '');
  assert.deepEqual([show(f, `${answer.ref}^:out/base.txt`), show(f, `${answer.ref}^:new.txt`)], ['edited', 'staged work']);
});

test('a private link is copied as a link and its target is not read', async () => {
  const f = await stoppedOnDeleted();
  const file = path.join(f.worktree, 'out/base.txt');
  fs.rmSync(file);
  fs.symlinkSync('/nonexistent/private-target', file);
  const answer = await f.call('abort');
  assert.equal(answer.outcome, 'aborted', JSON.stringify(answer));
  assert.equal(fs.readlinkSync(path.join(copiesOf(f), 'out/base.txt')), '/nonexistent/private-target');
  assert.equal(inAnyRef(f, 'private-target'), '');
});

test('private contents at a file the thread held and the new base lacks are copied, and the backup keeps HEAD', async () => {
  const f = await thread(false);
  publish(f, { 'out/held.txt': 'held\n' });
  branchesAfter(f);
  const next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  const moved = await next('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  write(f.worktree, { 'out/held.txt': PRIVATE });
  const answer = await next('abort');
  assert.deepEqual([answer.new_work, answer.copies?.files], [false, ['out/held.txt']], JSON.stringify(answer));
  assert.equal(fs.readFileSync(path.join(answer.copies.folder, 'out/held.txt'), 'utf8'), PRIVATE);
  assert.equal(show(f, `${answer.ref}:out/held.txt`), 'held');
  assert.equal(disk(f, 'out/held.txt'), 'held\n');
  assert.equal(inAnyRef(f, 'private'), '');
});

// Main's rules take `.env` in again, so what dev ignored is an ordinary untracked file there.
function reincluding(extra = {}) {
  const f = fixture(); ignoring(f);
  f.elsewhere('main', { '.gitignore': '!.env\n', ...extra }, 'main takes .env in');
  work(f);
  write(f.worktree, { '.env': PRIVATE });
  return f;
}

test('a file the new base takes in again with a ! rule is copied, not saved in the backup', async () => {
  const f = reincluding();
  assert.equal((await f.call('start')).outcome, 'moved');
  const answer = await f.call('abort');
  assert.deepEqual([answer.new_work, answer.copies.files], [false, ['.env']]);
  assert.equal(copy(f, '.env'), PRIVATE);
  assert.equal(inAnyRef(f, 'private'), '');
});

test('a contained switch reports the copies, and again on a repeat', async () => {
  const f = reincluding({ 'mine.txt': 'mine\n' });
  const answer = await f.call('start');
  assert.deepEqual([answer.outcome, answer.copies], ['contained', { folder: copiesOf(f), files: ['.env'], in_checkout: ['.env'] }], JSON.stringify(answer));
  assert.equal(disk(f, '.env'), PRIVATE, 'also where the new base takes it in again');
  assert.deepEqual(await f.call('start'), answer);
  assert.equal(inAnyRef(f, 'private'), '');
});

test('a replay that failed reports the copies, and again on a repeat', async () => {
  const f = reincluding();
  run(f.repo, 'config', 'commit.gpgsign', 'true');
  run(f.repo, 'config', 'gpg.program', 'false');
  const answer = await f.call('start');
  assert.deepEqual([answer.outcome, answer.code, answer.copies], ['refused', 'replay_failed', { folder: copiesOf(f), files: ['.env'], in_checkout: ['.env'] }], JSON.stringify(answer));
  const again = await f.call('start');
  assert.deepEqual([again.outcome, again.copies], ['aborted', answer.copies]);
  assert.equal(copy(f, '.env'), PRIVATE);
});

test('a file both sides hold stays in the backup with its conflict text', async () => {
  const f = fixture();
  f.elsewhere('dev', { 'out/base.txt': 'base\n' }, 'tracks a file');
  ignoring(f);
  f.elsewhere('main', { 'out/base.txt': 'main\n' }, 'main has its own');
  write(f.worktree, { 'out/base.txt': 'thread\n' });
  rawCommit(f, 'out/base.txt');
  write(f.worktree, { 'out/x': 'built\n' });
  assert.equal((await f.call('start')).outcome, 'conflicts');
  const answer = await f.call('abort');
  assert.equal(answer.copies, undefined);
  assert.match(show(f, `${answer.ref}:out/base.txt`), /^<<<<<<< /);
});

test('a protected file committed after the move is not pulled out of the backup', async () => {
  const f = await movedWithIgnored();
  write(f.worktree, { 'out/later': 'later\n' });
  rawCommit(f, 'out/later');
  const answer = await f.call('abort');
  assert.equal(answer.copies, undefined, JSON.stringify(answer));
  assert.equal(show(f, `${answer.ref}:out/later`), 'later');
});

test('an abort stopped at any step and repeated loses no version and answers the same', async () => {
  for (const step of ['copied', 'restoring', 'aborted']) {
    const f = await stoppedOnDeleted();
    write(f.worktree, { 'out/base.txt': 'private one\n' });
    await assert.rejects(f.call('abort', {}, { fault: at => { if (at === step) throw new Error('killed'); } }), /killed/);
    f.reboot();
    if (step === 'copied') {
      assert.equal(disk(f, 'out/base.txt'), 'private one\n', 'nothing was touched');
      write(f.worktree, { 'out/base.txt': 'private two\n' });
    }
    const answer = await f.call('abort');
    const files = step === 'copied' ? ['out/base.txt', 'out/base.txt.2'] : ['out/base.txt'];
    assert.deepEqual([answer.outcome, answer.copies], ['aborted', { folder: copiesOf(f), files }], `${step}: ${JSON.stringify(answer)}`);
    assert.deepEqual(files.map(name => copy(f, name)), step === 'copied' ? ['private one\n', 'private two\n'] : ['private one\n'], step);
    assert.deepEqual(await f.call('abort'), answer, step);
    assert.equal(inAnyRef(f, 'private'), '', step);
  }
});

test('a copy that cannot be written refuses the abort with nothing changed', async () => {
  const f = await stoppedOnDeleted(['out/z/f']);
  write(f.worktree, { 'out/base.txt': PRIVATE, 'out/z/f': 'private too\n' });
  // A file where the second copy's folder has to be.
  write(f.stateDir, { 'base-switches/copies/0123456789ab/op1/primary/out/z': 'in the way\n' });
  const before = [stateOf(f.worktree), refsOf(f.repo)];
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.code], ['refused', 'copy_failed'], JSON.stringify(answer));
  assert.match(answer.reason, /nothing was changed/);
  assert.deepEqual([stateOf(f.worktree), refsOf(f.repo)], before);
  assert.equal((await f.call('status')).step, 'conflicts');
  assert.equal(disk(f, 'out/base.txt'), PRIVATE);
  assert.equal(fs.existsSync(path.join(copiesOf(f), 'out/base.txt')), false, 'the first copy is taken away again');
});

// The thread on main, which tracks `out/base.txt` as `rel` does, with that file deleted by the thread
// and private contents then written there.
async function privateAtDeleted() {
  const f = await thread(false);
  await takesIn(f);
  branchesAfter(f);
  write(f.worktree, { 'out/base.txt': null });
  await committed(f, ['out/base.txt']);
  await pushesByGit(f);
  // Only the file at the deleted path is to be found.
  for (const name of ['.env', 'conf/local.log']) fs.rmSync(path.join(f.worktree, name));
  write(f.worktree, { 'out/base.txt': PRIVATE });
  f.next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  return f;
}

for (const [how, edited] of [['the WIP commit of Archive', false], ['the WIP commit of Archive', true], ['a raw commit', false]]) {
  test(`a switch does not start over ${how} holding a private file${edited ? ', also when the new base edited it' : ''}`, async () => {
    const f = await privateAtDeleted();
    if (edited) f.elsewhere('rel', { 'out/base.txt': 'edited\n' }, 'rel edits it');
    if (how === 'a raw commit') rawCommit(f, 'out/base.txt');
    else {
      await archive(f, f.lead, f.worktree, BRANCH);
    }
    const head = f.head(), remote = f.remote(BRANCH);
    const answer = await f.next('start');
    assert.deepEqual(answer, { outcome: 'refused', code: 'ignored_file',
      reason: refusalOf(`out/base.txt (commit ${short(f)})`, 'was', 'Ask the user about out/base.txt before switching') });
    assert.equal(baseSwitch.pending(f.m, ID), false);
    assert.equal((await f.next('status')).step, null);
    assert.equal(f.head(), head);
    assert.equal(f.remote(BRANCH), remote);
    assert.equal(remoteHolds(f, 'private'), '');
  });
}

test('a resumed switch that has moved nothing is asked again, and a refusal leaves nothing pending', async () => {
  const f = await thread(false);
  branchesAfter(f);
  write(f.worktree, { 'out/y': PRIVATE });
  rawCommit(f, 'out/y');
  // On a branch of origin at the start, and no longer when the switch is resumed.
  run(f.worktree, 'push', '-q', 'origin', 'HEAD:refs/heads/shared');
  const next = (action, extra, deps) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra }, deps);
  await assert.rejects(next('start', {}, { fault: at => { if (at === 'backup') throw new Error('killed'); } }), /killed/);
  run(f.worktree, 'push', '-q', 'origin', ':shared');
  const head = f.head();
  const answer = await next('start');
  assert.deepEqual([answer.outcome, answer.code], ['refused', 'ignored_file'], JSON.stringify(answer));
  assert.equal(baseSwitch.pending(f.m, ID), false);
  assert.deepEqual([f.head(), f.branch(), f.lead.default_branch], [head, BRANCH, 'main']);
  assert.equal(remoteHolds(f, 'private'), '');
});

test('a switch with ordinary unpublished edits and deletions of protected files the branch holds starts and finishes', async () => {
  const f = await thread(false);
  await takesIn(f);
  branchesAfter(f);
  write(f.worktree, { 'out/base.txt': 'mine\n', 'out/two.txt': null });
  await committed(f, ['out']);
  const next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  const moved = await next('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  assert.deepEqual(await next('push', { commit: f.head() }), { outcome: 'pushed' });
});

test('a file committed and then untracked and ignored does not stop the finish', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, { 'out/x': 'built\n' });
  rawCommit(f, 'out/x');
  run(f.worktree, 'rm', '-q', '--cached', 'out/x');
  run(f.worktree, 'commit', '-q', '-m', 'untrack it');
  assert.equal((await f.call('start')).outcome, 'moved');
  assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.equal(remoteHolds(f, 'built'), '');
});

// Archive's own commit of a session's checkout, which is then checked out again.
// Such commits stay in local repositories: an earlier Archive committed everything.
async function archive(f, session, worktree, branch) {
  run(worktree, 'add', '-A');
  run(worktree, 'commit', '-q', '-m', 'WIP: archived');
  run(f.repo, 'worktree', 'remove', worktree);
  run(f.repo, 'worktree', 'add', '-q', worktree, branch);
  assert.equal(run(worktree, 'log', '-1', '--format=%s'), 'WIP: archived');
  return shortOf(worktree);
}
// The thread deleted `out/base.txt`, which main tracks, and Archive committed a private file there.
// With `round`, a new round then starts on main, which holds the path.
async function archivedPrivate(round = true) {
  const f = await thread();
  await takesIn(f);
  write(f.worktree, { 'out/base.txt': null });
  await committed(f, ['out/base.txt']);
  for (const name of ['.env', 'conf/local.log']) fs.rmSync(path.join(f.worktree, name));
  write(f.worktree, { 'out/base.txt': PRIVATE });
  const wip = await archive(f, f.lead, f.worktree, BRANCH);
  if (round) await newRound(f, { bases: { primary: 'main' } });
  return { f, wip };
}
const askAbout = (file, sha) => refusalOf(`${file} (commit ${sha})`, 'was', 'Ask the user about it');

test("Archive's commit is not picked or squashed onto a branch that holds the path", async () => {
  const { f, wip } = await archivedPrivate();
  const forms = [['cherry-pick', [wip]], ['cherry-pick', ['-X', 'theirs', wip]], ['cherry-pick', ['-n', wip]], ['cherry-pick', ['-n', '-X', 'theirs', wip]],
    ['merge', ['--squash', BRANCH]], ['merge', ['--squash', '-X', 'theirs', BRANCH]]];
  for (const [operation, args] of forms) await refusedWhole(f, operation, args, askAbout('out/base.txt', wip));
  assert.equal(remoteHolds(f, 'private'), '');
});

test('a pick that would conflict is refused before it starts, so there is nothing to continue', async () => {
  const { f, wip } = await archivedPrivate();
  await refusedWhole(f, 'cherry-pick', [wip], askAbout('out/base.txt', wip));
  assert.equal((await gitOp(f, 'cherry-pick', ['--continue'])).ok, false);
  await pushesByGit(f, ['origin', NEXT]);
  assert.equal(remoteHolds(f, 'private'), '');
});

test("a worker's archived commit is not picked by the lead", async () => {
  const f = await thread();
  await takesIn(f);
  const w = workerCheckout(f);
  write(w.worktree, { 'out/base.txt': null });
  assert.equal((await w.commit(['out/base.txt'])).ok, true);
  write(w.worktree, { 'out/base.txt': PRIVATE });
  const wip = await archive(f, w.session, w.worktree, w.branch);
  await refusedWhole(f, 'cherry-pick', ['-X', 'theirs', wip], askAbout('out/base.txt', wip));
  assert.equal(remoteHolds(f, 'private'), '');
});

test("a revert, or a pick or revert of a merge's side, does not bring the private contents back", async () => {
  const { f, wip } = await archivedPrivate(false);
  // A checkout of the thread at `from`, with one commit of its own.
  const side = (leaf, from) => {
    const w = workerCheckout(f, leaf);
    run(w.worktree, 'reset', '-q', '--hard', from);
    commit(w.worktree, { [`${leaf}.txt`]: 'side\n' }, leaf);
    return w;
  };
  const first = side('w1', `${wip}^`);
  run(first.worktree, 'merge', '-q', '--no-ff', '--no-edit', wip);
  const merge = shortOf(first.worktree);
  const second = side('w2', `${wip}^`);
  run(second.worktree, 'merge', '-q', '--no-ff', '--no-edit', '-s', 'ours', wip);
  const dropped = shortOf(second.worktree);
  const third = workerCheckout(f, 'w3');
  write(third.worktree, { 'out/base.txt': null });
  assert.equal((await third.commit(['out/base.txt'])).ok, true);
  const cleaned = shortOf(third.worktree);
  await goes(f, 'revert', ['--no-edit', wip]);
  const reverted = shortOf(f.worktree);
  await newRound(f, { bases: { primary: 'main' } });
  for (const [operation, args] of [['revert', ['--no-edit', reverted]], ['revert', ['--no-edit', cleaned]],
    ['cherry-pick', ['-m', '1', merge]], ['revert', ['-m', '2', '--no-edit', dropped]]]) {
    await refusedWhole(f, operation, args, askAbout('out/base.txt', wip));
  }
});

test('a commit that only changes a private file an earlier unpublished commit added is not brought in', async () => {
  const { f, wip } = await archivedPrivate(false);
  const w = workerCheckout(f);
  write(w.worktree, { 'out/base.txt': 'private 2\n' });
  assert.equal((await w.commit(['out/base.txt'])).ok, true);
  const edit = shortOf(w.worktree);
  write(f.worktree, { 'out/base.txt': null });
  await committed(f, ['out/base.txt']);
  for (const [operation, args] of [['cherry-pick', [edit]], ['merge', ['--squash', w.branch]], ['revert', ['--no-edit', edit]]]) {
    await refusedWhole(f, operation, args, notBrought('out/base.txt', wip));
  }
});

test('contents and mode equal to what HEAD has pass a pick, a squash merge and a revert; another mode does not', async () => {
  for (const mode of [0o644, 0o755]) {
    const f = await thread();
    await takesIn(f);
    const w = workerCheckout(f);
    write(w.worktree, { 'out/base.txt': null });
    assert.equal((await w.commit(['out/base.txt'])).ok, true);
    write(w.worktree, { 'out/base.txt': 'base\n', 'more.txt': 'more\n' });
    fs.chmodSync(path.join(w.worktree, 'out/base.txt'), mode);
    const wip = await archive(f, w.session, w.worktree, w.branch);
    write(w.worktree, { 'out/base.txt': null, 'a.txt': 'changed\n' });
    assert.equal((await w.commit(['out/base.txt', 'a.txt'])).ok, true);
    const cleaned = shortOf(w.worktree);
    const before = f.head();
    const bring = [['cherry-pick', [wip]], ['merge', ['--squash', wip]]];
    for (const [operation, args] of bring) {
      if (mode !== 0o644) { await refusedWhole(f, operation, args, askAbout('out/base.txt', wip)); continue; }
      await goes(f, operation, args);
      assert.equal(fs.readFileSync(path.join(f.worktree, 'more.txt'), 'utf8'), 'more\n');
      run(f.worktree, 'reset', '-q', '--hard', before);
    }
    write(f.worktree, { 'a.txt': 'changed\n' });
    await committed(f, ['a.txt']);
    if (mode !== 0o644) await refusedWhole(f, 'revert', ['--no-edit', cleaned], askAbout('out/base.txt', wip));
    else await goes(f, 'revert', ['--no-edit', cleaned]);
  }
});

test('an ordinary merge, squash merge, pick and revert of an edit of a tracked protected file go through and are pushed', async () => {
  for (const from of ['worker', 'thread']) {
    const f = await thread();
    await takesIn(f);
    const w = workerCheckout(f);
    const lead = { session: f.lead, dir: f.worktree, branch: BRANCH, commit: paths => commitPaths(f, paths) };
    const worker = { session: w.session, dir: w.worktree, branch: w.branch, commit: w.commit };
    const [source, target] = from === 'worker' ? [worker, lead] : [lead, worker];
    const git = async (operation, args) => {
      const result = await f.m.git(target.session, { operation, args });
      assert.equal(result.ok, true, `${from} ${operation} ${args.join(' ')}: ${result.stderr}`);
    };
    const contents = () => fs.readFileSync(path.join(target.dir, 'out/base.txt'), 'utf8');
    write(source.dir, { 'out/base.txt': 'edited\n' });
    assert.equal((await source.commit(['out/base.txt'])).ok, true);
    const sha = run(source.dir, 'rev-parse', 'HEAD'), before = run(target.dir, 'rev-parse', 'HEAD');
    for (const [operation, args, undo] of [['merge', ['--no-ff', '--no-edit', source.branch], ['-m', '1']],
      ['merge', ['--squash', source.branch], []], ['cherry-pick', [sha], []]]) {
      run(target.dir, 'reset', '-q', '--hard', before);
      await git(operation, args);
      if (args[0] === '--squash') assert.equal((await target.commit(['out/base.txt'])).ok, true);
      assert.equal(contents(), 'edited\n');
      await git('revert', [...undo, '--no-edit', 'HEAD']);
      assert.equal(contents(), 'base\n');
    }
    await git('revert', ['--no-edit', 'HEAD']);
    await git('push', ['origin', target.branch]);
    assert.equal(f.remote(target.branch), run(target.dir, 'rev-parse', 'HEAD'));
  }
});

test('a pick or revert must name its commits, and --skip and --quit still work', async () => {
  const f = await thread();
  const unnamed = (operation, option) => `name the commits to ${operation}${option ? ` and leave out ${option}` : ''}: files ignored before the thread moved to another base are protected here, and only named commits are checked`;
  for (const [operation, args] of [['cherry-pick', []], ['cherry-pick', ['--reflog']], ['revert', ['--reflog', 'HEAD']],
    ['cherry-pick', ['--boundary', 'HEAD~1..HEAD']], ['cherry-pick', ['--all']], ['revert', ['--mainl=1', 'HEAD']]]) {
    await refusedWhole(f, operation, args, unnamed(operation, args[0]));
  }
  const plain = commit(workerCheckout(f, 'w2').worktree, { 'plain.txt': 'plain\n' }, 'plain');
  for (const options of [['-x'], ['-xs', '--allow-empty'], ['--strategy=ort', '-Xtheirs'], ['--strategy', 'ort', '--no-edit'], ['-nX', 'theirs'], ['--ff']]) {
    await goes(f, 'cherry-pick', [...options, plain]);
    run(f.worktree, 'reset', '-q', '--hard', options[0] === '-nX' ? 'HEAD' : 'HEAD~1');
  }
  const w = workerCheckout(f);
  commit(w.worktree, { 'a.txt': 'one\nworker\nthree\n' }, 'worker edits two');
  commit(f.worktree, { 'a.txt': threadLine }, 'thread edits two');
  const before = f.head();
  for (const end of ['--skip', '--quit']) {
    await stops(f, 'cherry-pick', [w.branch]);
    await goes(f, 'cherry-pick', [end]);
    run(f.worktree, 'reset', '-q', '--hard', before);
  }
});

test('a push of HEAD or of the branch name sends the checked-out branch, whatever ref looks like it', async () => {
  const f = await thread(false);
  run(f.worktree, 'checkout', '-q', '-b', 'leak');
  write(f.worktree, { 'conf/local.log': PRIVATE });
  rawCommit(f, 'conf/local.log');
  const leak = f.head();
  run(f.worktree, 'checkout', '-q', BRANCH);
  const forms = [[['origin', 'HEAD'], BRANCH], [['origin', BRANCH], BRANCH], [['-u', 'origin', 'HEAD'], BRANCH], [['-u', 'origin', BRANCH], BRANCH],
    [['origin', 'HEAD:short'], 'short'], [['-u', 'origin', 'HEAD:refs/heads/full'], 'full'], [['origin', `${BRANCH}:other`], 'other']];
  const more = () => run(f.worktree, 'commit', '-q', '--allow-empty', '-m', 'more');
  for (const ref of ['refs/HEAD', 'refs/tags/HEAD', 'refs/heads/HEAD', 'refs/remotes/HEAD', 'refs/remotes/HEAD/HEAD']) {
    run(f.worktree, 'update-ref', ref, leak);
    for (const [args, sent] of forms) {
      const label = `${ref}: ${args.join(' ')}`;
      // New to GitHub, then already there.
      if (f.remote(sent)) run(f.bare, 'update-ref', '-d', `refs/heads/${sent}`);
      for (const state of ['new', 'there']) {
        more();
        await goes(f, 'push', args);
        assert.equal(f.remote(sent), f.head(), `${label}, ${state}`);
      }
      if (args[0] === '-u') assert.equal(run(f.worktree, 'config', `branch.${BRANCH}.merge`), `refs/heads/${sent}`, label);
    }
    run(f.worktree, 'update-ref', '-d', ref);
  }
  assert.equal(remoteHolds(f, 'private'), '');
  run(f.worktree, 'checkout', '-q', '--detach');
  for (const spec of ['HEAD', 'HEAD:loose']) {
    await refusedWhole(f, 'push', ['origin', spec], 'files ignored before the thread moved to another base are protected here, and no branch is checked out, so nothing is pushed. Check out the branch first');
  }
});

test('merging FETCH_HEAD is checked for every fetched commit, and git picks and merges what was checked', async () => {
  const { f, wip } = await archivedPrivate();
  const clean = commit(workerCheckout(f).worktree, { 'clean.txt': 'clean\n' }, 'clean');
  run(f.worktree, 'branch', 'clean', clean);
  await goes(f, 'fetch', ['.', 'clean', BRANCH]);
  await refusedWhole(f, 'merge', ['--squash', '-X', 'theirs', 'FETCH_HEAD'], askAbout('out/base.txt', wip));
  await goes(f, 'fetch', ['.', 'clean', `+${BRANCH}:refs/replace/${clean}`]);
  const before = f.head();
  for (const [operation, args] of [['cherry-pick', ['-X', 'theirs', clean]], ['merge', ['--squash', clean]], ['merge', ['--no-ff', '--no-edit', clean]]]) {
    await goes(f, operation, args);
    assert.equal(fs.readFileSync(path.join(f.worktree, 'clean.txt'), 'utf8'), 'clean\n');
    assert.notEqual(fs.readFileSync(path.join(f.worktree, 'out/base.txt'), 'utf8'), PRIVATE);
    run(f.worktree, 'reset', '-q', '--hard', before);
  }
});

test('a replace ref over the commit that adds a listed file hides it from no check', async () => {
  const f = await thread(false);
  const clean = f.head();
  write(f.worktree, { 'conf/local.log': PRIVATE });
  rawCommit(f, 'conf/local.log');
  const adding = f.head(), sha = short(f);
  const stand = run(f.worktree, 'commit-tree', `${clean}^{tree}`, '-p', clean, '-m', 'stand-in');
  run(f.worktree, 'replace', adding, stand);
  const expected = refusalOf(`conf/local.log (commit ${sha})`, 'was', ASK);
  const input = { action: 'push', thread_id: ID, project: f.repo, worktree: f.worktree, branch: BRANCH, sha: adding };
  for (const state of ['new', 'there']) {
    if (state === 'there') run(f.worktree, 'push', '-q', 'origin', `${clean}:refs/heads/${BRANCH}`);
    await refusedWhole(f, 'push', ['origin', BRANCH], expected);
    await assert.rejects(f.m.handoffAction(input, f.repo), { message: expected }, state);
  }
  run(f.worktree, 'reset', '-q', '--hard', clean);
  await refusedWhole(f, 'cherry-pick', [adding], notBrought('conf/local.log', sha));
  assert.equal(remoteHolds(f, 'private'), '');
});

test('a thread with no protected files pushes, picks and merges with the arguments as given', async () => {
  const f = fixture(); work(f);
  for (const args of [['origin', 'HEAD'], ['-u', 'origin', BRANCH]]) {
    assert.deepEqual(await baseSwitch.pushRefusal(f.m, ID, 'primary', f.worktree, args, commandAsync), { args });
  }
  run(f.worktree, 'checkout', '-q', '--detach');
  await goes(f, 'push', ['origin', 'HEAD:refs/heads/loose']);
  run(f.worktree, 'checkout', '-q', BRANCH);
  const w = workerCheckout(f);
  commit(w.worktree, { 'picked.txt': 'picked\n' }, 'worker');
  const before = f.head();
  for (const [operation, args] of [['cherry-pick', [w.branch]], ['merge', ['--squash', w.branch]]]) {
    await goes(f, operation, args);
    run(f.worktree, 'reset', '-q', '--hard', before);
  }
  assert.doesNotMatch((await gitOp(f, 'cherry-pick', ['--reflog'])).stderr, /name the commits/);
});

// Archive with a list in force.
const teardown = (f, ...sessions) => f.m.teardownWorktrees((sessions.length ? sessions : [f.lead]).map(s => ({ ...s, created_worktree: true })));
const archiveCopies = f => baseSwitch.archiveCopies(f.m, ID);
const copyOf = (entry, name) => fs.readFileSync(path.join(entry.folder, name), 'utf8');
const inRefs = (dir, text) => run(dir, 'log', '--all', '--format=%h', `-S${text}`);
const filesOf = (f, from, to) => run(f.repo, 'diff', '--name-only', from, to).split('\n').filter(Boolean);
// A thread that moved to main with `.env` on disk, which only dev ignores.
async function movedWithEnv() {
  const f = fixture(); ignoring(f);
  write(f.worktree, { '.env': 'secret\n' });
  assert.equal((await f.call('start')).outcome, 'moved');
  return f;
}
const quiet = f => { f.m.tmux = () => ({ ok: true }); f.lead.created_worktree = true; return f; };

test('Archive copies a protected file out of git, and no way of bringing its commit over sends it', async () => {
  const f = quiet(await movedWithEnv());
  write(f.worktree, { 'work.txt': 'unfinished\n' });
  const tip = f.head();
  const answer = await f.m.archive(ID);
  const wip = run(f.repo, 'rev-parse', BRANCH);
  assert.deepEqual(filesOf(f, tip, wip), ['work.txt']);
  assert.equal(fs.existsSync(f.worktree), false);
  assert.deepEqual(answer.copies.map(entry => entry.files), [['.env']]);
  const [entry] = answer.copies;
  assert.ok(entry.folder.startsWith(path.join(f.stateDir, 'base-switches', 'copies', ID, 'archive') + path.sep), entry.folder);
  assert.equal(copyOf(entry, '.env'), 'secret\n');
  assert.equal(modeOf(path.join(entry.folder, '.env')), 0o600);
  assert.equal(modeOf(entry.folder), 0o700);
  for (const way of ['cherry-pick', 'merge', 'squash']) {
    const dir = path.join(path.dirname(f.repo), way), branch = `other-${way}`;
    run(f.repo, 'worktree', 'add', '-q', '--no-track', '-b', branch, dir, 'origin/main');
    if (way === 'squash') { run(dir, 'merge', '-q', '--squash', wip); run(dir, 'commit', '-q', '-m', 'Squash'); }
    else run(dir, way, ...(way === 'merge' ? ['--no-edit', '--no-ff'] : []), wip);
    run(dir, 'push', '-q', 'origin', branch);
    assert.equal(run(f.bare, 'show', `${branch}:work.txt`), 'unfinished', way);
  }
  assert.equal(inRefs(f.repo, 'secret'), '');
  assert.equal(inRefs(f.bare, 'secret'), '');
});

test('Archive keeps protected files out of git after a new round, in a worker checkout and in one repository of several', async () => {
  const round = fixture(); ignoring(round);
  write(round.worktree, { '.env': 'secret\n' });
  await newRound(round, { bases: { primary: 'main' } });
  write(round.worktree, { 'work.txt': 'work\n' });
  const tip = round.head();
  const archived = await teardown(round);
  assert.deepEqual(filesOf(round, tip, archived.committed[0].commit), ['work.txt']);
  assert.deepEqual(archiveCopies(round).map(entry => entry.files), [['.env']]);

  const f = await movedWithEnv();
  const w = workerCheckout(f);
  write(w.worktree, { '.env': 'worker secret\n', 'w.txt': 'w\n' });
  const from = f.head();
  const worker = await teardown(f, w.session);
  assert.deepEqual(filesOf(f, from, worker.committed[0].commit), ['w.txt']);
  assert.deepEqual(archiveCopies(f).map(entry => copyOf(entry, '.env')), ['worker secret\n']);

  const { f: multi, second } = twoMembers();
  ignoring(multi);
  write(multi.worktree, { '.env': 'secret\n' });
  assert.equal((await multi.call('start', { alias: 'a', project: 'multi:group' })).outcome, 'moved');
  write(multi.worktree, { 'a-work.txt': 'a\n' });
  write(second.worktree, { '.env': 'not protected\n' });
  const heads = [multi.head(), run(second.worktree, 'rev-parse', 'HEAD')];
  const both = await teardown(multi);
  assert.deepEqual(both.removed, [multi.worktree, second.worktree]);
  assert.deepEqual(filesOf(multi, heads[0], both.committed[0].commit), ['a-work.txt']);
  assert.equal(run(second.repo, 'diff', '--name-only', heads[1], both.committed[1].commit), '.env');
  assert.deepEqual(archiveCopies(multi).map(entry => entry.files), [['.env']]);
});

test("Archive keeps both copies of the same path in the lead's and a worker's checkout", async () => {
  const f = await movedWithEnv();
  const w = workerCheckout(f);
  write(w.worktree, { '.env': 'worker secret\n' });
  await teardown(f, f.lead, w.session);
  assert.deepEqual(archiveCopies(f).map(entry => copyOf(entry, '.env')).sort(), ['secret\n', 'worker secret\n']);
});

test('Archive copies a staged version that differs, a link and a file in a protected folder', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, { '.env': 'secret\n', 'out/x': 'built\n' });
  fs.symlinkSync('/nonexistent/private-target', path.join(f.worktree, 'a.log'));
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { '.env': 'staged\n', 'out/later': 'later\n' });
  run(f.worktree, 'add', '.env');
  write(f.worktree, { '.env': 'disk\n' });
  const tip = f.head();
  const archived = await teardown(f);
  assert.deepEqual(archived.removed, [f.worktree], JSON.stringify(archived));
  assert.equal(run(f.repo, 'rev-parse', BRANCH), tip);
  const [entry] = archiveCopies(f);
  assert.deepEqual(entry.files, ['.env', '.env.staged', 'a.log', 'out/later', 'out/x']);
  assert.equal(copyOf(entry, '.env'), 'disk\n');
  assert.equal(copyOf(entry, '.env.staged'), 'staged\n');
  assert.equal(fs.readlinkSync(path.join(entry.folder, 'a.log')), '/nonexistent/private-target');
});

test('Archive mid-merge commits a protected file that equals a side and copies one that does not', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, { '.env': 'secret\n', 'out/x': 'built\n' });
  assert.equal((await f.call('start')).outcome, 'moved');
  for (const name of ['.env', 'out']) fs.rmSync(path.join(f.worktree, name), { recursive: true });
  f.elsewhere('main', { '.env': 'theirs\n', 'out/side': 'theirs\n' }, 'main adds both');
  run(f.worktree, 'fetch', '-q', 'origin');
  run(f.worktree, 'merge', '-q', '--no-commit', '--no-ff', 'origin/main');
  write(f.worktree, { 'out/side': 'private\n', 'out/mine': 'private mine\n' });
  const archived = await teardown(f);
  assert.deepEqual(archived.removed, [f.worktree], JSON.stringify(archived));
  const { commit: wip } = archived.committed[0];
  assert.equal(run(f.repo, 'rev-list', '--parents', '-n', '1', wip).split(' ').length, 3);
  assert.equal(run(f.repo, 'show', `${wip}:.env`), 'theirs');
  assert.deepEqual(run(f.repo, 'ls-tree', '-r', '--name-only', wip, '--', 'out').split('\n').filter(Boolean), []);
  assert.deepEqual(archiveCopies(f).map(entry => entry.files), [['out/mine', 'out/side']]);
  assert.equal(inRefs(f.repo, 'private'), '');
});

test('Archive makes no commit when protected files are the only change', async () => {
  const f = await movedWithEnv();
  const tip = f.head();
  const archived = await teardown(f);
  assert.deepEqual([archived.committed, archived.removed, archived.kept], [[], [f.worktree], []]);
  assert.equal(run(f.repo, 'rev-parse', BRANCH), tip);
  assert.deepEqual(archiveCopies(f).map(entry => entry.files), [['.env']]);
});

test('a copy Archive cannot write keeps the checkout as it was, and the next try succeeds', async () => {
  const f = await movedWithEnv();
  write(f.worktree, { 'work.txt': 'work\n' });
  run(f.worktree, 'add', '.env');
  const blocked = path.join(f.stateDir, 'base-switches', 'copies');
  fs.writeFileSync(blocked, '');
  const before = stateOf(f.worktree);
  const failed = await teardown(f);
  assert.deepEqual([failed.committed, failed.removed], [[], []]);
  assert.match(failed.kept[0].reason, /a protected file could not be copied out of the checkout, so nothing was changed \(.+\)/);
  assert.deepEqual(stateOf(f.worktree), before);
  assert.equal(disk(f, '.env'), 'secret\n');
  fs.rmSync(blocked);
  assert.deepEqual((await teardown(f)).removed, [f.worktree]);
  assert.deepEqual(archiveCopies(f).map(entry => entry.files), [['.env']]);
});

test('an Archive stopped at any point and repeated ends the same', async () => {
  for (const step of ['copied', 'committed', 'removed']) {
    const f = await movedWithEnv();
    write(f.worktree, { 'work.txt': 'work\n' });
    const tip = f.head();
    f.m.archiveFault = at => { if (at === step) throw new Error('stopped'); };
    await assert.rejects(teardown(f), /stopped/, step);
    delete f.m.archiveFault;
    assert.equal(fs.existsSync(f.worktree), true, step);
    assert.deepEqual((await teardown(f)).removed, [f.worktree], step);
    assert.equal(run(f.repo, 'rev-list', '--count', `${tip}..${BRANCH}`), '1', step);
    assert.deepEqual(filesOf(f, tip, BRANCH), ['work.txt'], step);
    assert.deepEqual(archiveCopies(f).map(entry => entry.files), [['.env']], step);
    // Reported also once the checkout is gone.
    await teardown(f);
    assert.deepEqual(archiveCopies(f).map(entry => entry.files), [['.env']], step);
  }
});

test('a protected file changed while Archive is stopped keeps both versions and is not removed uncopied', async () => {
  const f = await movedWithEnv();
  f.m.archiveFault = at => { if (at === 'copied') throw new Error('stopped'); };
  await assert.rejects(teardown(f), /stopped/);
  write(f.worktree, { '.env': 'changed\n' });
  f.m.archiveFault = at => { if (at === 'committed') write(f.worktree, { '.env': 'changed again\n' }); };
  const kept = await teardown(f);
  assert.equal(kept.kept[0]?.reason, 'worktree has uncommitted changes', JSON.stringify(kept));
  assert.equal(disk(f, '.env'), 'changed again\n');
  delete f.m.archiveFault;
  assert.deepEqual((await teardown(f)).removed, [f.worktree]);
  const [entry] = archiveCopies(f);
  assert.deepEqual(entry.files.map(name => copyOf(entry, name)), ['secret\n', 'changed\n', 'changed again\n']);
});

test('a thread that never moved is archived as before, with no copies and no new field', async () => {
  const f = quiet(fixture()); ignoring(f);
  write(f.worktree, { ...IGNORED, 'work.txt': 'work\n', 'new/untracked': 'new\n' });
  const tip = f.head();
  const answer = await f.m.archive(ID);
  assert.deepEqual(Object.keys(answer).sort(), ['committed', 'kept', 'kept_uploads', 'removed', 'stopped', 'uploads_removed']);
  assert.deepEqual(filesOf(f, tip, BRANCH), ['new/untracked', 'work.txt']);
  assert.equal(fs.existsSync(f.worktree), false);
  assert.equal(fs.existsSync(path.join(f.stateDir, 'base-switches', 'copies')), false);
});

test('a confirmed Archive completes with the copies in a field of their own', async () => {
  for (const moved of [true, false]) {
    const f = quiet(moved ? await movedWithEnv() : fixture());
    f.m.archiveConfirmed.finalTranscript = async () => ({ state: 'none' });
    const step = name => f.m.archiveConfirmed.request({ thread_id: ID, operation_id: 'op-1', incarnation: 'inc-1', step: name });
    await step('stop');
    const done = await step('preserve');
    assert.equal(done.complete, true, JSON.stringify(done));
    assert.deepEqual([done.pending, done.attention], [[], []]);
    assert.equal('copies' in done, moved);
    if (moved) assert.deepEqual(done.copies.map(entry => entry.files), [['.env']]);
  }
});

// ---- an undone switch keeps its protection, and a check that cannot read its input refuses
const FAKE_GPG = `#!/bin/sh
case "$*" in
  *--verify*) echo '[GNUPG:] GOODSIG 0123456789ABCDEF Test <test@example.com>'; echo '[GNUPG:] VALIDSIG 0123456789ABCDEF 2024-01-01 1700000000 0 4 0 1 8 00 0123456789ABCDEF'; echo 'gpg: Good signature from "Test"' >&2; exit 0;;
  *) cat >/dev/null; echo '[GNUPG:] SIG_CREATED D 1 8 00 1700000000 0123456789ABCDEF' >&2; printf -- '-----BEGIN PGP SIGNATURE-----\\n\\nfake\\n-----END PGP SIGNATURE-----\\n'; exit 0;;
esac
`;
function signing(f) {
  const program = path.join(path.dirname(f.repo), 'fake-gpg.sh');
  fs.writeFileSync(program, FAKE_GPG, { mode: 0o755 });
  for (const [key, value] of [['gpg.program', program], ['user.signingkey', 'KEY'], ['log.showSignature', 'true']]) run(f.worktree, 'config', key, value);
}
const PRIVATE_NOTE = /^these commits add /;
const TOPSECRET = 'top-secret contents\n';
// The thread on dev, moved to main, `.env` and the others on disk, one raw commit adding `.env`.
async function rawOnMoved(extra) {
  const f = await movedWithIgnored();
  run(f.worktree, 'commit', '-q', '-am', 'edit');
  extra?.(f);
  run(f.worktree, 'add', '-f', '--', '.env', 'conf/local.log');
  run(f.worktree, 'commit', '-q', ...(extra ? ['-S'] : []), '-m', 'raw');
  return f;
}
async function refusedEverywhere(f, label) {
  for (const action of ['check', 'push']) {
    const answer = await f.call(action, { commit: f.head() });
    assert.deepEqual([answer.outcome, answer.code], ['refused', 'ignored_file'], `${label} ${action}: ${JSON.stringify(answer)}`);
  }
  await f.call('clear');
  const pushed = await gitPush(f);
  assert.equal(pushed.ok, false, label);
  assert.match(pushed.stderr, PRIVATE_NOTE, label);
  assert.equal(remoteHolds(f, 'secret'), '', label);
}

test('a file only the new base ignores stays out of a folder commit and a push after the switch is undone', async () => {
  for (const how of ['abort', 'contained']) {
    const f = fixture();
    f.elsewhere('main', { '.gitignore': 'private.cfg\n', ...(how === 'contained' ? { 'a.txt': 'one\nmain\nthree\n' } : {}) }, 'main ignores the file');
    let answer;
    if (how === 'abort') {
      work(f);
      assert.equal((await f.call('start')).outcome, 'moved');
      write(f.worktree, { 'dir/private.cfg': TOPSECRET });
      answer = await f.call('abort');
    } else {
      commit(f.worktree, { 'a.txt': 'one\nthread\nthree\n' }, 'thread edits two');
      assert.equal((await f.call('start')).outcome, 'conflicts');
      write(f.worktree, { 'a.txt': 'one\nmain\nthree\n', 'dir/private.cfg': TOPSECRET });
      answer = await f.call('continue');
    }
    assert.equal(answer.outcome, how === 'abort' ? 'aborted' : 'contained', JSON.stringify(answer));
    assert.equal(f.branch(), BRANCH);
    write(f.worktree, { 'dir/ok.txt': 'ok\n' });
    const result = await commitPaths(f, ['dir']);
    assert.equal(result.ok, true, result.stderr);
    assert.deepEqual(changed(f), ['dir/ok.txt'], how);
    assert.match(result.stdout, /Left out of the commit because they were ignored before the thread moved to another base: dir\/private\.cfg\./, how);
    await pushesByGit(f);
    assert.equal(remoteHolds(f, 'top-secret'), '', how);
    assert.equal(disk(f, 'dir/private.cfg'), TOPSECRET, how);
    rawCommit(f, 'dir/private.cfg');
    const refused = await gitPush(f);
    assert.equal(refused.ok, false, how);
    assert.match(refused.stderr, /these commits add dir\/private\.cfg/, how);
    assert.equal(remoteHolds(f, 'top-secret'), '', how);
  }
});

test('the list of an undone switch belongs to the member that switched', async () => {
  const { f, second, commitIn } = twoMembers();
  f.elsewhere('main', { '.gitignore': 'private.cfg\n' }, 'main ignores the file');
  commit(f.worktree, { 'mine.txt': 'mine\n' }, 'add mine');
  assert.equal((await f.call('start', { alias: 'a' })).outcome, 'moved');
  write(f.worktree, { 'dir/private.cfg': TOPSECRET });
  assert.equal((await f.call('abort', { alias: 'a' })).outcome, 'aborted');
  write(f.worktree, { 'dir/ok.txt': 'ok\n' });
  const result = await commitIn('a', ['dir']);
  assert.equal(result.ok, true, result.stderr);
  assert.deepEqual(changed(f), ['dir/ok.txt']);
  // The other member never switched: its folder commit takes the same name.
  write(second.worktree, { 'dir/private.cfg': TOPSECRET, 'dir/ok.txt': 'ok\n' });
  assert.equal((await commitIn('b', ['dir'])).ok, true);
  assert.deepEqual(run(second.worktree, 'diff', '--name-only', 'HEAD^', 'HEAD').split('\n').sort(), ['dir/ok.txt', 'dir/private.cfg']);
  assert.deepEqual(Object.keys(records(f)), ['a']);
});

test('the same file after an earlier finished switch, and through Archive, reaches nothing', async () => {
  const f = quiet(await movedWithEnv());
  await f.call('clear');
  assert.equal((await f.call('start', { operation: 'op2', from_base: 'main', to_base: 'dev' })).outcome, 'moved');
  write(f.worktree, { 'dir/x.log': TOPSECRET });
  assert.equal((await f.call('abort', { operation: 'op2', from_base: 'main', to_base: 'dev' })).outcome, 'aborted');
  write(f.worktree, { 'work.txt': 'unfinished\n' });
  const tip = f.head();
  const answer = await f.m.archive(ID);
  const wip = run(f.repo, 'rev-parse', BRANCH);
  assert.deepEqual(filesOf(f, tip, wip), ['work.txt']);
  assert.deepEqual(answer.copies.map(entry => entry.files).flat().sort(), ['.env', 'dir/x.log']);
  // Another thread's checkout takes the archived commit in.
  const dir = path.join(path.dirname(f.repo), 'other-thread');
  run(f.repo, 'worktree', 'add', '-q', '--no-track', '-b', 'other-thread', dir, 'origin/main');
  run(dir, 'cherry-pick', wip);
  run(dir, 'push', '-q', 'origin', 'other-thread');
  assert.equal(inRefs(f.bare, 'top-secret'), '');
  assert.equal(inRefs(f.bare, 'secret'), '');
});

test('what an undone switch kept at after cannot be brought back or sent, by a pick, a merge, a squash merge or a second switch', async () => {
  for (const how of ['raw commit', 'raw commit, plain rules']) {
    const f = fixture(); ignoring(f); work(f);
    if (how !== 'raw commit') f.elsewhere('main', { '.gitignore': '!.env\n' }, 'main un-ignores the file');
    write(f.worktree, { '.env': TOPSECRET });
    assert.equal((await f.call('start')).outcome, 'moved');
    write(f.worktree, { 'x.txt': 'x\n' });
    const folder = await commitPaths(f, ['.']);
    assert.equal(folder.ok, true, folder.stderr);
    if (how === 'raw commit') {
      assert.doesNotMatch(run(f.worktree, 'ls-tree', '-r', '--name-only', 'HEAD'), /\.env/);
      run(f.worktree, 'add', '-f', '.env');
      run(f.worktree, 'commit', '-q', '-m', 'raw env');
    } else assert.match(run(f.worktree, 'ls-tree', '-r', '--name-only', 'HEAD'), /\.env/, 'a ! rule of .gitignore beats the excludes file, and the check refuses at publishing');
    const finish = await f.call('push', { commit: f.head() });
    assert.equal(finish.code, 'ignored_file', how);
    const answer = await f.call('abort');
    assert.deepEqual([answer.outcome, answer.protected, answer.ref], ['aborted', ['.env'], `refs/wheelchair/base-switch/${ID}/op1/after`], how);
    for (const [operation, args] of [['cherry-pick', [answer.ref]], ['merge', ['--no-ff', '--no-edit', answer.ref]], ['merge', ['--squash', answer.ref]]]) {
      const result = await gitOp(f, operation, args);
      assert.equal(result.ok, false, `${how} ${operation}: ${result.stdout}`);
      assert.match(result.stderr, /^these commits add \.env /, `${how} ${operation}`);
      assert.equal(await gitPush(f).then(r => r.ok), true, how);
      assert.equal(remoteHolds(f, 'top-secret'), '', how);
    }
    // A second switch, and its finish: sent, or held back because the file shows as uncommitted; never the file.
    assert.equal((await f.call('start', { operation: 'op2' })).outcome, 'moved', how);
    const second = await f.call('push', { operation: 'op2', commit: f.head() });
    if (how === 'raw commit') assert.deepEqual(second, { outcome: 'pushed' });
    else assert.ok(['pushed', 'refused'].includes(second.outcome), JSON.stringify(second));
    assert.equal(remoteHolds(f, 'top-secret'), '', how);
    assert.doesNotMatch(run(f.bare, 'ls-tree', '-r', '--name-only', BRANCH), /\.env/, how);
  }
});

test('the way a refused finish advises works from start to finish, and names the file and the kept commit', async () => {
  const f = fixture(); ignoring(f); work(f);
  write(f.worktree, { '.env': TOPSECRET });
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { 'shared.txt': 'shared\n' });
  assert.equal((await commitPaths(f, ['shared.txt'])).ok, true);
  run(f.worktree, 'add', '-f', '.env');
  run(f.worktree, 'commit', '-q', '-m', 'raw');
  const refusal = await f.call('push', { commit: f.head() });
  assert.equal(refusal.reason, refusalOf(`.env (commit ${short(f)})`, 'was', ABORT));
  const answer = await f.call('abort');
  assert.deepEqual(answer.protected, ['.env']);
  assert.equal(run(f.repo, 'rev-parse', '--verify', answer.ref).length, 40);
  // The other changes again on the old base, without the file.
  write(f.worktree, { 'shared.txt': run(f.repo, 'show', `${answer.ref}:shared.txt`) });
  assert.equal((await commitPaths(f, ['shared.txt'])).ok, true);
  assert.equal((await f.call('start', { operation: 'op2' })).outcome, 'moved');
  assert.deepEqual(await f.call('push', { operation: 'op2', commit: f.head() }), { outcome: 'pushed' });
  assert.equal(run(f.bare, 'show', `${BRANCH}:shared.txt`), 'shared');
  assert.doesNotMatch(run(f.bare, 'ls-tree', '-r', '--name-only', BRANCH), /\.env/);
  assert.equal(remoteHolds(f, 'top-secret'), '');
});

test('an abort with nothing protected in the kept work answers as before, and the kept commit can be picked and pushed', async () => {
  const f = fixture(); ignoring(f); work(f);
  write(f.worktree, { '.env': TOPSECRET });
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { 'new.txt': 'new\n' });
  run(f.worktree, 'add', 'new.txt');
  run(f.worktree, 'commit', '-q', '-m', 'new work');
  const answer = await f.call('abort');
  assert.deepEqual(Object.keys(answer).sort(), ['new_work', 'outcome', 'ref']);
  assert.equal(answer.new_work, true);
  await goes(f, 'cherry-pick', [answer.ref]);
  await pushesByGit(f);
  assert.equal(run(f.bare, 'show', `${BRANCH}:new.txt`), 'new');
  assert.equal(remoteHolds(f, 'top-secret'), '');
});

test('a plain abort leaves the files, status and refs as they were, and a file the old side tracks is an ordinary file', async () => {
  const f = fixture();
  f.elsewhere('dev', { 't.log': 'dev\n' }, 'dev tracks a log');
  run(f.worktree, 'fetch', '-q', 'origin');
  run(f.worktree, 'merge', '-q', '--ff-only', 'origin/dev');
  f.elsewhere('main', { '.gitignore': '*.log\n' }, 'main ignores logs');
  const before = work(f);
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { 't.log': 'mine\n', 'x.log': 'x\n' });
  assert.equal((await f.call('abort')).outcome, 'aborted');
  assert.equal(f.head(), before);
  assert.equal(f.branch(), BRANCH);
  assert.equal(f.lead.default_branch, 'dev');
  assert.equal(f.status(), '?? x.log');
  assert.deepEqual([disk(f, 't.log'), disk(f, 'x.log')], ['dev\n', 'x\n']);
  assert.deepEqual(JSON.parse(journal(f)).members.primary.restored.sort(), ['x.log']);
  // x.log is not "uncommitted": a second switch to the same base and to another one starts.
  assert.equal((await f.call('start', { operation: 'op2' })).outcome, 'moved');
  assert.equal((await f.call('abort', { operation: 'op2' })).outcome, 'aborted');
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/rel');
  assert.equal((await f.call('start', { operation: 'op3', to_base: 'rel' })).outcome, 'moved');
  assert.equal((await f.call('abort', { operation: 'op3', to_base: 'rel' })).outcome, 'aborted');
  write(f.worktree, { 't.log': 'edited\n' });
  assert.equal((await commitPaths(f, ['t.log'])).ok, true);
  assert.deepEqual(changed(f), ['t.log']);
  await pushesByGit(f);
  assert.equal(run(f.bare, 'show', `${BRANCH}:t.log`), 'edited');
});

test('in a folder the new base ignores and the old side tracks files in, the other files stay protected after an abort', async () => {
  const f = fixture();
  f.elsewhere('dev', { 'conf/app.txt': 'app\n' }, 'dev tracks a setting');
  run(f.worktree, 'fetch', '-q', 'origin');
  run(f.worktree, 'merge', '-q', '--ff-only', 'origin/dev');
  f.elsewhere('main', { '.gitignore': 'conf/\n' }, 'main ignores conf');
  work(f);
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { 'conf/local.secret': TOPSECRET, 'conf/deep/two.secret': TOPSECRET });
  assert.equal((await f.call('abort')).outcome, 'aborted');
  assert.deepEqual(JSON.parse(journal(f)).members.primary.restored.sort(), ['conf/deep/two.secret', 'conf/local.secret']);
  write(f.worktree, { 'conf/app.txt': 'edited\n', 'conf/new.txt': 'new\n' });
  assert.deepEqual(await committed(f, ['.']), ['conf/app.txt', 'conf/new.txt']);
  await pushesByGit(f);
  assert.equal(run(f.bare, 'show', `${BRANCH}:conf/app.txt`), 'edited');
  assert.equal(run(f.bare, 'log', '--all', '-p', '--format=%B').includes(TOPSECRET.trim()), false);
});

test('a switch whose checkout is refused moved nothing and leaves no list', async () => {
  const f = fixture(); ignoring(f);
  f.elsewhere('main', { 'out/x': 'tracked\n' }, 'main tracks a file dev ignores');
  const before = work(f);
  write(f.worktree, IGNORED);
  assert.equal((await f.call('start')).code, 'replay_failed');
  assert.deepEqual(JSON.parse(journal(f)).members.primary.restored, []);
  assert.equal(f.head(), before);
  onDisk(f);
  await pushesByGit(f, ['origin', `HEAD:refs/heads/${BRANCH}`, '--force']);
});

test('an abort stopped at each saved step and repeated ends with the same list', async () => {
  const lists = [];
  for (const step of [null, 'copied', 'restoring', 'aborted']) {
    const f = fixture(); ignoring(f);
    f.elsewhere('main', { '.gitignore': 'n.cfg\n' }, 'main ignores n.cfg');
    work(f);
    write(f.worktree, { '.env': TOPSECRET });
    assert.equal((await f.call('start')).outcome, 'moved');
    write(f.worktree, { 'n.cfg': TOPSECRET });
    if (step) {
      await f.call('abort', {}, { fault: at => { if (at === step) throw new Error('killed'); } }).catch(() => {});
      f.reboot();
    }
    const answer = await f.call('abort');
    assert.equal(answer.outcome, 'aborted', String(step));
    lists.push(JSON.parse(journal(f)).members.primary.restored.sort());
    assert.deepEqual([disk(f, 'n.cfg'), disk(f, '.env')], [TOPSECRET, TOPSECRET], String(step));
  }
  for (const list of lists) assert.deepEqual(list, ['.env', 'n.cfg']);
});

test('a switch refused before it moved leaves no list, and a push of any form is accepted as before', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, { '.env': TOPSECRET, 'dirty.txt': 'x\n' });
  const answer = await f.call('start');
  assert.equal(answer.code, 'uncommitted', JSON.stringify(answer));
  assert.deepEqual(records(f), {});
  rawCommit(f, '.env');
  await pushesByGit(f, ['origin', 'HEAD:refs/heads/loose']);
  await pushesByGit(f, ['--tags', 'origin']);
});

test('signed commits with log.showSignature, and UTF-16 log encodings, are refused by every way of publishing, and clean ones push', async () => {
  const settings = [['log.showSignature', 'true'], ['i18n.logOutputEncoding', 'UTF-16LE'], ['i18n.logOutputEncoding', 'UTF-16'], ['i18n.logOutputEncoding', 'UTF-32'], ['i18n.logOutputEncoding', 'UTF-7']];
  for (const [key, value] of settings) {
    const f = await rawOnMoved(signing);
    run(f.worktree, 'config', key, value);
    await refusedEverywhere(f, `${key}=${value}`);
    const input = { action: 'push', thread_id: ID, project: f.repo, worktree: f.worktree, branch: BRANCH, sha: f.head() };
    await assert.rejects(f.m.handoffAction(input, f.repo), /these commits add/, key);
    // A squash merge of that commit.
    run(f.worktree, 'branch', 'side', 'HEAD');
    run(f.worktree, 'reset', '-q', '--hard', 'HEAD~1');
    const squash = await gitOp(f, 'merge', ['--squash', 'side']);
    assert.match(squash.stderr, PRIVATE_NOTE, `${key}=${value} squash`);
    assert.equal(remoteHolds(f, 'secret'), '', key);
    // An abort completes with the setting on.
    const g = await rawOnMoved();
    run(g.worktree, 'config', key, value);
    assert.equal((await g.call('abort')).outcome, 'aborted', key);
  }
  const clean = fixture(); signing(clean);
  const sha = commit(clean.worktree, { 'clean.txt': 'clean\n' }, 'signed');
  run(clean.worktree, 'commit', '-q', '--amend', '--no-edit', '-S');
  assert.ok(run(clean.worktree, 'cat-file', 'commit', 'HEAD').includes('gpgsig'), `the commit is signed (was ${sha})`);
  await pushesByGit(clean);
  const switching = fixture(); run(switching.worktree, 'config', 'i18n.logOutputEncoding', 'UTF-16'); work(switching);
  assert.equal((await switching.call('start')).outcome, 'moved');
});

test('settings that change what git prints or does change nothing the checks decide', async () => {
  const table = [['log.showRoot', 'false'], ['log.abbrevCommit', 'true'], ['log.follow', 'true'], ['log.decorate', 'full'], ['log.mailmap', 'true'], ['log.date', 'relative'],
    ['notes.displayRef', 'refs/notes/*'], ['format.pretty', 'short'], ['diff.ignoreSubmodules', 'all'], ['diff.relative', 'true'], ['diff.renames', 'copies'], ['diff.noprefix', 'true'],
    ['color.ui', 'always'], ['column.ui', 'always'], ['core.quotePath', 'false'], ['core.abbrev', '4'], ['core.ignoreCase', 'true'], ['core.autocrlf', 'true'],
    ['status.showUntrackedFiles', 'no'], ['status.renames', 'copies'], ['status.short', 'true'], ['status.branch', 'true'], ['merge.ff', 'only'], ['commit.verbose', 'true'],
    ['push.default', 'matching'], ['push.followTags', 'true'], ['push.recurseSubmodules', 'on-demand'], ['alias.log', 'show'], ['alias.push', 'status']];
  for (const [key, value] of table) {
    const f = await movedWithIgnored();
    run(f.worktree, 'config', key, value);
    const folder = await commitPaths(f, ['conf']);
    assert.equal(folder.ok, true, `${key}: ${folder.stderr}`);
    assert.match(folder.stdout, /conf\/local\.log/, `${key}: the file is named as left out`);
    rawCommit(f, '.env');
    const answer = await f.call('check', { commit: f.head() });
    assert.equal(answer.code, 'ignored_file', `${key}=${value}: ${JSON.stringify(answer)}`);
    run(f.worktree, 'branch', 'side', 'HEAD');
    run(f.worktree, 'reset', '-q', '--hard', 'HEAD~1');
    for (const [operation, args] of [['merge', ['--squash', 'side']], ['cherry-pick', ['side']]]) {
      const result = await gitOp(f, operation, args);
      assert.equal(result.ok, false, `${key}=${value} ${operation}`);
      assert.match(result.stderr, PRIVATE_NOTE, `${key}=${value} ${operation}`);
    }
    assert.equal(remoteHolds(f, 'secret'), '', key);
  }
});

test('a plain merge stays a plain merge while files are protected, and honours branch.<name>.mergeOptions when none are', async () => {
  const parents = f => run(f.worktree, 'rev-list', '--parents', '-1', 'HEAD').split(' ').length - 1;
  for (const [option, branch] of [['--squash', BRANCH], ['--no-commit', BRANCH], ['--squash', 'odd=name'], ['--no-commit', 'odd=name']]) {
    for (const protectedFiles of [true, false]) {
      const f = protectedFiles ? await thread() : fixture();
      if (!protectedFiles) work(f);
      if (branch !== BRANCH) run(f.worktree, 'checkout', '-q', '-b', branch);
      run(f.worktree, 'config', `branch.${branch}.mergeOptions`, option);
      const side = commit(workerCheckout(f).worktree, { 'clean.txt': 'clean\n' }, 'clean');
      run(f.worktree, 'commit', '-q', '--allow-empty', '-m', 'thread moves on');
      const head = f.head();
      await goes(f, 'merge', ['--no-edit', side]);
      const label = `${option} on ${branch}, ${protectedFiles ? 'protected' : 'none protected'}`;
      if (protectedFiles) {
        assert.equal(parents(f), 2, label);
        assert.equal(run(f.worktree, 'status', '--porcelain', '--untracked-files=no'), '', label);
      } else {
        // The user's setting is honoured: no merge commit was made.
        assert.equal(f.head(), head, label);
        assert.equal(run(f.worktree, 'status', '--porcelain', '--untracked-files=no').includes('clean.txt'), true, label);
      }
    }
  }
});

test('with files protected, a merge takes only listed options, spelled in full, and a value is a value', async () => {
  const f = await thread();
  const side = commit(workerCheckout(f).worktree, { 'clean.txt': 'clean\n' }, 'clean subject');
  run(f.worktree, 'branch', 'side', side);
  const message = path.join(path.dirname(f.repo), 'message.txt');
  fs.writeFileSync(message, 'from a file\n');
  const refusedWords = [['--mes', '--abort', 'side'], ['--mes', '--quit', 'side'], ['-F', message, 'side'], ['--file', message, 'side'], ['--continue', 'side'], ['side', '--abort'],
    ['--squa', 'side'], ['--no-ff', '--nonsense', 'side'], ['--cleanup=strip', 'side'], ['-nF', message, 'side'], ['--', 'side']];
  const before = stateOf(f.worktree);
  for (const args of refusedWords) {
    const result = await gitOp(f, 'merge', args);
    assert.equal(result.ok, false, args.join(' '));
    assert.match(result.stderr, /is not an option a merge takes while files|is accepted only as the single word/, args.join(' '));
    assert.deepEqual(stateOf(f.worktree), before, args.join(' '));
  }
  for (const [args, subject] of [[['--no-ff', '-m', '--continue', 'side'], '--continue'], [['--no-ff', '--message', '--skip', 'side'], '--skip'], [['--no-ff', '-m', 'text', 'side'], 'text'],
    [['--no-ff', '--no-edit', 'side'], `Merge branch 'side' into ${BRANCH}`], [['--ff-only', 'side'], 'clean subject'], [['-X', 'theirs', '--no-edit', '--no-ff', 'side'], `Merge branch 'side' into ${BRANCH}`]]) {
    await goes(f, 'merge', args);
    assert.equal(run(f.worktree, 'log', '-1', '--format=%s'), subject, args.join(' '));
    run(f.worktree, 'reset', '-q', '--hard', before[0]);
  }
  // Alone, the words that end a merge are not refused as options.
  assert.doesNotMatch((await gitOp(f, 'merge', ['--abort'])).stderr, /protected here/);
});

test('with files protected, every revision a merge or pick names must resolve, and git runs with what was checked', async () => {
  const f = await thread();
  const w = workerCheckout(f);
  const clean = commit(w.worktree, { 'clean.txt': 'clean\n' }, 'clean subject');
  run(f.worktree, 'branch', 'side', clean);
  run(f.worktree, 'tag', '-a', '-m', 'tag', 'v1', clean);
  const before = stateOf(f.worktree);
  for (const [operation, args] of [['merge', ['--squash', 'nosuch', 'side']], ['merge', ['--squash', ':/no such subject']], ['merge', ['FETCH_HEAD']], ['merge', ['--squash']],
    ['cherry-pick', ['nosuch']], ['cherry-pick', ['side', 'nosuch']], ['revert', ['nosuch..side']]]) {
    const result = await gitOp(f, operation, args);
    assert.equal(result.ok, false, `${operation} ${args.join(' ')}`);
    assert.match(result.stderr, /does not name a commit that can be read|name the commits/, `${operation} ${args.join(' ')}`);
    assert.deepEqual(stateOf(f.worktree), before);
  }
  // A private commit found by a search is refused, and a clean one merges.
  write(w.worktree, { 'out/leak.txt': PRIVATE });
  run(w.worktree, 'add', '-f', 'out/leak.txt');
  run(w.worktree, 'commit', '-q', '-m', 'search me');
  run(f.worktree, 'fetch', '-q', w.worktree, 'HEAD');
  run(f.worktree, 'branch', 'leaking', 'FETCH_HEAD');
  const refused = await gitOp(f, 'merge', ['--squash', ':/search me']);
  assert.equal(refused.ok, false);
  assert.match(refused.stderr, /^these commits add out\/leak\.txt /);
  for (const [operation, args] of [['merge', ['--no-ff', '--no-edit', 'v1']], ['merge', ['--squash', ':/clean subject']], ['cherry-pick', ['v1']]]) {
    const result = await gitOp(f, operation, args);
    assert.equal(result.ok, true, `${operation} ${args.join(' ')}: ${result.stderr}`);
    run(f.worktree, 'reset', '-q', '--hard', before[0]);
  }
  // A commit that makes `:/text` mean another commit between the check and the merge changes nothing.
  const one = run(f.worktree, 'commit-tree', `${clean}^{tree}`, '-p', 'HEAD', '-m', 'zz-unique one');
  run(f.worktree, 'branch', 'first', one);
  const brought = await baseSwitch.bringing(f.m, ID, 'primary', f.worktree, 'merge', ['--squash', ':/zz-unique'], commandAsync);
  assert.deepEqual(brought.args, ['--squash', one]);
  const two = run(f.worktree, 'commit-tree', 'HEAD^{tree}', '-p', 'HEAD', '-m', 'zz-unique two');
  run(f.worktree, 'branch', 'second', two);
  run(f.worktree, 'branch', '-D', 'first');
  assert.equal(run(f.worktree, 'rev-parse', ':/zz-unique'), two);
  run(f.worktree, 'merge', '--squash', ...brought.args.slice(1));
  assert.equal(fs.existsSync(path.join(f.worktree, 'clean.txt')), true);
});

test('a reader that cannot read git output refuses, whatever is wrong with it', async () => {
  const tampers = {
    'rev-list: an extra line': (args, out) => args.includes('rev-list') ? `${out}not a commit\n` : out,
    'rev-list: a cut-off line': (args, out) => args.includes('rev-list') && out ? out.slice(0, -1) : out,
    'diff-tree: an unknown status': (args, out) => args.includes('diff-tree') ? out.replace(/ A\0/g, ' Z\0') : out,
    'diff-tree: a cut-off record': (args, out) => args.includes('diff-tree') && out ? out.slice(0, -1) : out,
    'diff-tree: an extra token': (args, out) => args.includes('diff-tree') && out ? `${out}extra\0` : out,
  };
  for (const [label, change] of Object.entries(tampers)) {
    const f = await rawOnMoved();
    const reading = async (program, args, options) => {
      const result = await commandAsync(program, args, options);
      return result.ok ? { ...result, stdout: change(args, result.stdout) } : result;
    };
    const answer = await f.call('check', { commit: f.head() }, { commandAsync: reading });
    assert.equal(answer.code, 'ignored_file', `${label}: ${JSON.stringify(answer)}`);
    assert.match(answer.reason, /^couldn't check these commits/, label);
    assert.equal(f.remote(BRANCH), '', label);
  }
  // A status line with a letter git does not use stops a switch, never starts it.
  const f = fixture(); ignoring(f); work(f);
  const odd = async (program, args, options) => {
    const result = await commandAsync(program, args, options);
    return args.includes('status') && result.ok ? { ...result, stdout: `${result.stdout}Q  odd\0` } : result;
  };
  await assert.rejects(f.call('start', {}, { commandAsync: odd }), /unexpected output of git status/);
  assert.equal(baseSwitch.pending(f.m, ID), false);
});

test('the readers of a pick and of a squash merge refuse output they cannot read', async () => {
  const f = await thread();
  const w = workerCheckout(f);
  const clean = commit(w.worktree, { 'clean.txt': 'clean\n' }, 'clean');
  write(w.worktree, { 'out/leak.txt': PRIVATE });
  run(w.worktree, 'add', '-f', 'out/leak.txt');
  run(w.worktree, 'commit', '-q', '-m', 'leak');
  const leak = run(w.worktree, 'rev-parse', 'HEAD');
  const tampering = change => async (program, args, options) => {
    const result = await commandAsync(program, args, options);
    return result.ok ? { ...result, stdout: change(args, result.stdout) } : result;
  };
  const cases = [
    ['cherry-pick', [clean], (args, out) => args.includes('--name-status') ? out.replace(/^A/, 'Z') : out, 'an unknown status letter'],
    ['cherry-pick', [clean], (args, out) => args.includes('--name-status') && out ? out.slice(0, -1) : out, 'a cut-off record'],
    ['cherry-pick', [clean], (args, out) => args.includes('--parents') && out ? out.replace('\n', ' zz\n') : out, 'a parent that is no commit'],
    ['merge', ['--squash', leak], (args, out) => args.includes('ls-tree') ? `${out}garbage\0` : out, 'a tree line of no shape'],
    ['merge', ['--squash', leak], (args, out) => args.includes('ls-tree') && out ? out.slice(0, -1) : out, 'a cut-off tree'],
  ];
  for (const [operation, args, change, label] of cases) {
    const brought = await baseSwitch.bringing(f.m, ID, 'primary', f.worktree, operation, args, tampering(change));
    assert.match(brought.refusal, /^couldn't check these commits/, `${operation}: ${label}: ${JSON.stringify(brought)}`);
  }
  // Untouched, the same reads pass for the clean commit and refuse the private one.
  assert.equal((await baseSwitch.bringing(f.m, ID, 'primary', f.worktree, 'cherry-pick', [clean], commandAsync)).refusal, undefined);
  assert.match((await baseSwitch.bringing(f.m, ID, 'primary', f.worktree, 'merge', ['--squash', leak], commandAsync)).refusal, /^these commits add out\/leak\.txt /);
});

test('a failing git command in each check is a refusal', async () => {
  for (const name of ['rev-list', 'diff-tree']) {
    const f = await rawOnMoved();
    const failing = async (program, args, options) => args.includes(name) ? { ok: false, status: 128, stdout: '', stderr: `broken ${name}` } : commandAsync(program, args, options);
    const answer = await f.call('check', { commit: f.head() }, { commandAsync: failing });
    assert.equal(answer.code, 'ignored_file', `${name}: ${JSON.stringify(answer)}`);
    assert.match(answer.reason, new RegExp(`couldn't check.*broken ${name}`), name);
  }
  // A revision git cannot resolve is a refusal, not "nothing found".
  const f = await thread();
  const result = await gitOp(f, 'merge', ['--squash', 'nosuch']);
  assert.equal(result.ok, false);
  assert.match(result.stderr, /does not name a commit that can be read/);
});

test('a thread without protected files runs git with the arguments as given', async () => {
  const f = fixture(); work(f);
  const shim = makeTempSync('git-shim-'), log = path.join(shim, 'log');
  const real = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  fs.writeFileSync(path.join(shim, 'git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`, { mode: 0o755 });
  const sha = commit(workerCheckout(f).worktree, { 'plain.txt': 'plain\n' }, 'plain');
  const message = path.join(shim, 'message.txt');
  fs.writeFileSync(message, 'from a file\n');
  const saved = process.env.PATH;
  process.env.PATH = `${shim}${path.delimiter}${saved}`;
  try {
    const head = f.head();
    for (const [operation, args, expected] of [
      ['merge', ['--no-ff', '-F', message, sha], `merge --no-ff -F ${message} ${sha}`],
      ['cherry-pick', ['--reflog', sha], `cherry-pick --reflog ${sha}`],
      ['push', ['origin', 'HEAD:refs/heads/loose'], 'push origin HEAD:refs/heads/loose'],
    ]) {
      fs.rmSync(log, { force: true });
      const result = await gitOp(f, operation, args);
      const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
      assert.ok(lines.some(line => line === expected), `${operation}: ${lines.join(' | ')} ${result.stderr}`);
      assert.doesNotMatch(result.stderr, /protected here/, operation);
      run(f.worktree, 'reset', '-q', '--hard', head);
    }
    fs.rmSync(log, { force: true });
    write(f.worktree, { 'c.txt': 'c\n' });
    assert.equal((await commitPaths(f, ['c.txt'])).ok, true);
    assert.ok(fs.readFileSync(log, 'utf8').split('\n').some(line => line.startsWith('commit -m Edit -- c.txt')), 'the commit has its arguments as given');
  } finally { process.env.PATH = saved; }
});

test('a native worker merge is checked as the merge command is, and runs without mergeOptions', async () => {
  const f = await settled();
  for (const name of Object.keys(IGNORED)) write(f.worktree, { [name]: null });
  run(f.worktree, 'config', `branch.${BRANCH}.mergeOptions`, '--squash');
  const w = workerCheckout(f);
  run(f.worktree, 'commit', '-q', '--allow-empty', '-m', 'thread moves on');
  commit(w.worktree, { 'clean.txt': 'clean\n' }, 'clean');
  const merged = await nativeMerge(f, w);
  assert.equal(merged.ok, true);
  assert.equal(run(f.worktree, 'rev-list', '--parents', '-1', 'HEAD').split(' ').length - 1, 2, 'a merge commit, not a squash');
});

// Files that only the old base ignores, written during the switch.
const SECRET = 'top-secret\n';
const RULES = '.env\n*.log\n';
const both = { '.env': SECRET, 'conf/run.log': SECRET };
async function during(files = both, rules = RULES, before) {
  const f = fixture(); ignoring(f, rules); work(f); before?.(f);
  f.start = f.head();
  const moved = await f.call('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  f.tip = moved.tip;
  write(f.worktree, files);
  return f;
}
const restoredList = f => [...records(f).primary.restored].sort();
// The remote's whole history and its commit messages.
const sentNothing = (f, label) => assert.doesNotMatch(run(f.bare, 'log', '--all', '-p', '-m', '--format=%B'), /top-secret/, label);
const WAYS = [['cherry-pick'], ['merge', '--no-edit', '--no-ff'], ['merge', '--squash']];
// Brings `what` back onto the old branch in one way, commits and pushes, then starts over.
async function bringBack(f, way, ref, range = ref) {
  const label = way.join(' ');
  run(f.worktree, 'reset', '-q', '--hard', f.start);
  const result = await gitOp(f, way[0], [...way.slice(1), way[0] === 'cherry-pick' ? range : ref]);
  assert.equal(result.ok, true, `${label}: ${result.stderr}`);
  if (way.includes('--squash')) run(f.worktree, 'commit', '-q', '--allow-empty', '-m', 'squashed');
  const branch = `back-${way.join('').replace(/-/g, '')}`;
  await pushesByGit(f, ['origin', `HEAD:refs/heads/${branch}`]);
  return branch;
}

test('a new file only the old base ignores stays on disk, is copied and named, and reaches no commit', async () => {
  const f = await during();
  const answer = await f.call('abort');
  const names = ['.env', 'conf/run.log'];
  assert.deepEqual(answer, { outcome: 'aborted', new_work: false, ref: `refs/wheelchair/base-switch/${ID}/op1/after`,
    copies: { folder: copiesOf(f), files: names, in_checkout: names } });
  onDisk(f, both);
  assert.deepEqual(names.map(name => copy(f, name)), [SECRET, SECRET]);
  assert.equal(f.status(), '');
  assert.deepEqual(restoredList(f), names);
  // Nothing was new but these files, so the ref is the switched tip and holds nothing to bring back.
  assert.equal(run(f.repo, 'rev-parse', answer.ref), f.tip);
  for (const way of WAYS) {
    run(f.worktree, 'reset', '-q', '--hard', f.start);
    spawnSync('git', ['-C', f.worktree, ...way, answer.ref]);
    if (way.includes('--squash')) run(f.worktree, 'commit', '-q', '--allow-empty', '-m', 'squashed');
    spawnSync('git', ['-C', f.worktree, 'cherry-pick', '--abort']);
    await pushesByGit(f, ['origin', `HEAD:refs/heads/back-${WAYS.indexOf(way)}`]);
    sentNothing(f, way.join(' '));
  }
  run(f.worktree, 'reset', '-q', '--hard', f.start);
  assert.equal((await f.call('start', { operation: 'op2' })).outcome, 'moved');
  assert.deepEqual(await f.call('push', { operation: 'op2', commit: f.head() }), { outcome: 'pushed' });
  sentNothing(f);
  onDisk(f, both);
});

test('the other work of such a switch comes back by pick, merge and squash merge and is pushed without the private file', async () => {
  const f = await during();
  write(f.worktree, { 'committed.txt': 'committed\n' });
  assert.deepEqual(await committed(f, ['committed.txt']), ['committed.txt']);
  write(f.worktree, { 'new.txt': 'new\n', 'a.txt': 'edited\n' });
  const answer = await f.call('abort');
  assert.deepEqual([answer.new_work, answer.protected, answer.copies.in_checkout], [true, undefined, ['.env', 'conf/run.log']], JSON.stringify(answer));
  for (const way of WAYS) {
    const branch = await bringBack(f, way, answer.ref, `${f.tip}..${answer.ref}`);
    assert.deepEqual(['committed.txt', 'new.txt', 'a.txt'].map(name => run(f.bare, 'show', `${branch}:${name}`)), ['committed', 'new', 'edited'], way.join(' '));
    sentNothing(f, way.join(' '));
  }
  onDisk(f, both);
});

test('a private file staged by hand or committed during the switch stays on disk, and its commit is not brought back', async () => {
  const f = await during({ '.env': SECRET });
  run(f.worktree, 'add', '-f', '.env');
  run(f.worktree, 'commit', '-q', '-m', 'raw');
  write(f.worktree, { 'conf/run.log': SECRET });
  run(f.worktree, 'add', '-f', 'conf/run.log');
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.protected, answer.copies.files, answer.copies.in_checkout], ['aborted', ['.env'], ['conf/run.log'], ['conf/run.log']], JSON.stringify(answer));
  onDisk(f, both);
  assert.equal(f.status(), '');
  assert.equal(held(f, answer.ref, 'conf/run.log'), null);
  const refused = await gitOp(f, 'cherry-pick', [answer.ref]);
  assert.equal(refused.ok, false);
  assert.match(refused.stderr, /^these commits add \.env /);
  await pushesByGit(f, ['origin', `HEAD:refs/heads/${BRANCH}`]);
  sentNothing(f);
});

test('the old rules are read by git: nested files, a whole folder, and names with a space or a newline', async () => {
  const files = { 'sub/k.txt': SECRET, 'build/one': SECRET, 'build/deep/two': SECRET, 'sp ace.env': SECRET, 'new\nline.env': SECRET };
  const f = await during(files, '*.env\nbuild/\n', g => {
    g.elsewhere('dev', { 'sub/.gitignore': 'k.txt\n' }, 'a nested rule');
    run(g.worktree, 'fetch', '-q', 'origin');
    run(g.worktree, 'merge', '-q', '--no-edit', 'origin/dev');
  });
  write(f.worktree, { 'plain/k.txt': 'ordinary\n' });
  const answer = await f.call('abort');
  assert.deepEqual([answer.new_work, [...answer.copies.in_checkout].sort()], [true, Object.keys(files).sort()], JSON.stringify(answer));
  onDisk(f, files);
  assert.equal(f.status(), '');
  assert.deepEqual(restoredList(f), ['build/', 'new\nline.env', 'sp ace.env', 'sub/k.txt']);
  assert.equal(show(f, `${answer.ref}:plain/k.txt`), 'ordinary');
  for (const name of Object.keys(files)) assert.equal(held(f, answer.ref, name), null, name);
});

test('an uncommitted edit of a path the new base tracks and the old one ignores is only in the copy, and its deletion is ordinary work', async () => {
  for (const edit of ['top-secret\n', null]) {
    const f = fixture();
    f.elsewhere('main', { 'shared.cfg': 'main\n' }, 'main tracks it');
    ignoring(f, 'shared.cfg\n'); work(f);
    assert.equal((await f.call('start')).outcome, 'moved');
    write(f.worktree, { 'shared.cfg': edit });
    const answer = await f.call('abort');
    assert.deepEqual([answer.new_work, answer.copies, answer.protected],
      edit ? [false, { folder: copiesOf(f), files: ['shared.cfg'] }, undefined] : [true, undefined, undefined], JSON.stringify(answer));
    assert.equal(held(f, answer.ref, 'shared.cfg'), edit ? 'main\n' : null);
    if (edit) assert.equal(copy(f, 'shared.cfg'), edit);
    assert.equal(disk(f, 'shared.cfg'), null);
    assert.deepEqual(restoredList(f), []);
  }
});

test('a switch that ends contained after conflicts, or is undone during them or for one repository, keeps private files out too', async () => {
  for (const how of ['contained', 'conflicts', 'member']) {
    let f, extra = {};
    if (how === 'member') {
      f = twoMembers().f; extra = { alias: 'a', project: 'multi:group' };
      ignoring(f, RULES); work(f);
    } else {
      f = fixture(); ignoring(f, RULES); conflicting(f);
    }
    f.start = f.head();
    assert.equal((await f.call('start', extra)).outcome, how === 'member' ? 'moved' : 'conflicts', how);
    write(f.worktree, both);
    if (how === 'contained') write(f.worktree, { 'a.txt': 'one\nmain\nthree\n' });
    const answer = await f.call(how === 'contained' ? 'continue' : 'abort', extra);
    assert.equal(answer.outcome, how === 'contained' ? 'contained' : 'aborted', JSON.stringify(answer));
    assert.deepEqual(answer.copies.in_checkout, ['.env', 'conf/run.log'], how);
    onDisk(f, both);
    assert.equal(f.head(), f.start, how);
    assert.equal(f.status(), '', how);
    for (const name of Object.keys(both)) assert.equal(held(f, answer.ref, name), null, `${how} ${name}`);
  }
});

test('an abort with private files stopped at any saved step or after any command ends with the same list and answer', async () => {
  const check = async (f, answer, label) => {
    assert.deepEqual([answer.outcome, answer.copies.files, answer.copies.in_checkout], ['aborted', ['.env', 'conf/run.log'], ['.env', 'conf/run.log']], label);
    assert.deepEqual(restoredList(f), ['.env', 'conf/run.log'], label);
    onDisk(f, both);
    assert.equal(f.status(), '', label);
    assert.equal(show(f, `${answer.ref}:new.txt`), 'new', label);
  };
  const prepared = async () => {
    const f = await during({ ...both, 'new.txt': 'new\n' });
    run(f.worktree, 'add', '-f', '.env');
    return f;
  };
  for (const step of ['copied', 'restoring', 'aborted']) {
    const f = await prepared();
    await assert.rejects(f.call('abort', {}, { fault: at => { if (at === step) throw new Error('killed'); } }), /killed/);
    f.reboot();
    await check(f, await f.call('abort'), step);
  }
  for (let n = 1; ; n++) {
    const f = await prepared();
    let calls = 0, killed = false;
    const counting = async (...args) => {
      if (killed) throw new Error('killed');
      const result = await commandAsync(...args);
      if (++calls === n) { killed = true; throw new Error('killed'); }
      return result;
    };
    let answer = await f.call('abort', {}, { commandAsync: counting }).catch(() => null);
    // A read that failed refuses with nothing changed; a repeat starts over.
    if (killed) { f.reboot(); answer = await f.call('abort'); }
    await check(f, answer, `kill ${n}`);
    if (!killed) break;
  }
});

test('old rules that cannot be read, or a copy that cannot be written, refuse the abort with nothing changed', async () => {
  for (const how of ['rules', 'copy']) {
    const f = await during();
    if (how === 'copy') write(f.stateDir, { [`base-switches/copies/${ID}/op1/primary/conf`]: 'in the way\n' });
    const failing = async (program, args, options) => args.includes('check-ignore')
      ? { ok: false, status: 128, stdout: '', stderr: 'fatal: broken' } : commandAsync(program, args, options);
    const before = [stateOf(f.worktree), refsOf(f.repo)];
    const answer = await f.call('abort', {}, how === 'rules' ? { commandAsync: failing } : {});
    assert.deepEqual([answer.outcome, answer.code], ['refused', how === 'rules' ? 'check_failed' : 'copy_failed'], JSON.stringify(answer));
    assert.match(answer.reason, /nothing was changed/);
    assert.deepEqual([stateOf(f.worktree), refsOf(f.repo)], before, how);
    onDisk(f, both);
  }
});

// `dev` tracks `conf/local.json`, which `main` ignores.
async function ignoredByNew() {
  const f = fixture();
  f.elsewhere('dev', { 'conf/local.json': 'shared\n' }, 'dev tracks a setting');
  run(f.worktree, 'fetch', '-q', 'origin');
  run(f.worktree, 'merge', '-q', '--ff-only', 'origin/dev');
  f.elsewhere('main', { '.gitignore': 'conf/local.json\n' }, 'main ignores it');
  work(f);
  f.start = f.head();
  assert.equal((await f.call('start')).outcome, 'moved');
  return f;
}

test('private contents at a path the old branch tracks and the new base ignores are only in the copy', async () => {
  const f = await ignoredByNew();
  write(f.worktree, { 'conf/local.json': SECRET });
  const answer = await f.call('abort');
  assert.deepEqual([answer.new_work, answer.copies], [false, { folder: copiesOf(f), files: ['conf/local.json'] }], JSON.stringify(answer));
  assert.equal(copy(f, 'conf/local.json'), SECRET);
  assert.equal(disk(f, 'conf/local.json'), 'shared\n');
  assert.equal(held(f, answer.ref, 'conf/local.json'), null);
  spawnSync('git', ['-C', f.worktree, 'cherry-pick', '-X', 'theirs', answer.ref]);
  spawnSync('git', ['-C', f.worktree, 'cherry-pick', '--abort']);
  await pushesByGit(f, ['origin', `HEAD:refs/heads/${BRANCH}`]);
  sentNothing(f);
  write(f.worktree, { 'conf/local.json': 'edited\n' });
  assert.deepEqual(await committed(f, ['conf/local.json']), ['conf/local.json']);
  await pushesByGit(f);
  assert.equal(run(f.bare, 'show', `${BRANCH}:conf/local.json`), 'edited');

  const g = await ignoredByNew();
  write(g.worktree, { 'conf/local.json': 'shared\n' });
  assert.equal((await g.call('abort')).copies, undefined);
});

test('a path the old branch tracks that the new base does not ignore, or that is in the index, stays in the backup', async () => {
  const f = fixture(); work(f);
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { 'dev-only.txt': 'rewritten\n' });
  const answer = await f.call('abort');
  assert.deepEqual([answer.copies, show(f, `${answer.ref}:dev-only.txt`)], [undefined, 'rewritten']);

  const g = fixture();
  g.elsewhere('main', { '.gitignore': 'a.txt\n' }, 'main ignores a tracked file');
  conflicting(g);
  assert.equal((await g.call('start')).outcome, 'conflicts');
  const left = await g.call('abort');
  assert.equal(left.copies, undefined);
  assert.match(show(g, `${left.ref}:a.txt`), /^<<<<<<< /m);
});

// `dev` ignores `out/` as a whole and tracks `out/.gitkeep`; the thread has moved to `main`, which lacks both.
async function wholeFolder(how = 'switch', files = {}, rules = 'out/\n', before) {
  const f = fixture();
  f.elsewhere('dev', { 'out/.gitkeep': '' }, 'keeps the folder');
  ignoring(f, rules); work(f); before?.(f);
  write(f.worktree, files);
  if (how === 'round') { await newRound(f, { bases: { primary: 'main' } }); f.on = NEXT; }
  else {
    const moved = await f.call('start');
    assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
    await f.call('clear');
    f.on = BRANCH;
  }
  return f;
}
const newIn = { 'out/new': SECRET, 'out/deep/new': SECRET };
// A folder commit takes the other work only, and names what it left.
async function leavesOut(f, label) {
  write(f.worktree, { ...newIn, 'beside.txt': `${label}\n` });
  const result = await commitPaths(f, ['.']);
  assert.equal(result.ok, true, `${label}: ${result.stderr}`);
  assert.ok(result.stdout.includes(`${LEFT_OUT}out/deep/new, out/new`), `${label}: ${result.stdout}`);
  assert.deepEqual(changed(f), ['beside.txt'], label);
}

test('a folder the old base ignores as a whole protects new files in it, after a switch or a round', async () => {
  for (const how of ['switch', 'round']) {
    for (const files of [{}, { 'out/old': SECRET }]) {
      const label = `${how} ${Object.keys(files)}`;
      const f = await wholeFolder(how, files);
      assert.deepEqual([records(f).primary.ignored, records(f).primary.except], [['out/'], ['out/.gitkeep']], label);
      await leavesOut(f, label);
      const named = await commitPaths(f, ['out/new']);
      assert.equal(named.ok, false, label);
      assert.match(named.stderr, /^out\/new was ignored before the thread moved/, label);
      await pushesByGit(f, ['origin', f.on]);
      sentNothing(f, label);
      onDisk(f, { ...newIn, ...files });
    }
  }
});

test('a file the old tip tracks in such a folder is edited, deleted, carried along and pushed like any other', async () => {
  for (const conflict of [false, true]) {
    const f = fixture();
    f.elsewhere('dev', { 'out/.gitkeep': '' }, 'keeps the folder');
    ignoring(f, 'out/\n');
    write(f.worktree, { 'out/a/mine': 'mine\n', ...(conflict ? { 'out/.gitkeep': 'thread\n' } : {}) });
    run(f.worktree, 'add', '-f', '--', 'out/a/mine', 'out/.gitkeep');
    run(f.worktree, 'commit', '-q', '-m', 'thread tracks files there');
    let moved = await f.call('start');
    if (conflict) {
      assert.equal(moved.outcome, 'conflicts', JSON.stringify(moved));
      moved = await f.call('continue');
    }
    assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
    assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
    await f.call('clear');
    write(f.worktree, { 'out/a/mine': 'edited\n' });
    assert.deepEqual(await committed(f, ['.']), ['out/a/mine']);
    write(f.worktree, { 'out/a/mine': null });
    assert.deepEqual(await committed(f, ['out/a/mine']), ['out/a/mine']);
    // Written again it is untracked, and a folder commit still takes it.
    write(f.worktree, { 'out/a/mine': 'again\n', 'out/a/other': SECRET });
    assert.deepEqual(await committed(f, ['.']), ['out/a/mine']);
    await pushesByGit(f);
    assert.equal(run(f.bare, 'show', `${BRANCH}:out/a/mine`), 'again');
    sentNothing(f);
  }
});

test('a folder no rule names stays listed file by file', async () => {
  const f = await wholeFolder('switch', { 'out/old': 'old\n', 'conf/x.log': 'log\n' }, 'out/*\n!out/.gitkeep\nconf/*.log\n');
  assert.deepEqual([ignoredList(f), records(f).primary.except], [['conf/x.log', 'out/old'], []]);
});

test('the folder and its tracked files carry through a second switch, an abort, a round and Archive', async () => {
  const f = quiet(await wholeFolder('switch', {}, 'out/\n', g => {
    write(g.worktree, { 'out/mine': 'mine\n' });
    run(g.worktree, 'add', '-f', 'out/mine');
    run(g.worktree, 'commit', '-q', '-m', 'thread tracks a file there');
  }));
  branchesAfter(f);
  const next = { operation: 'op2', from_base: 'main', to_base: 'rel' };
  assert.equal((await f.call('start', next)).outcome, 'moved');
  await leavesOut(f, 'second switch');
  for (const name of Object.keys(newIn)) fs.rmSync(path.join(f.worktree, name));
  assert.equal((await f.call('abort', next)).outcome, 'aborted');
  await leavesOut(f, 'abort');
  await newRound(f);
  write(f.worktree, { 'out/mine': 'edited\n' });
  assert.deepEqual(await committed(f, ['.']), ['out/mine']);
  assert.deepEqual(records(f).primary.except.sort(), ['out/.gitkeep', 'out/mine']);
  write(f.worktree, { 'out/mine': 'again\n' });
  const tip = f.head();
  const answer = await f.m.archive(ID);
  assert.deepEqual(filesOf(f, tip, run(f.repo, 'rev-parse', NEXT)), ['out/mine']);
  assert.deepEqual(answer.copies.map(entry => entry.files).flat().sort(), ['out/deep/new', 'out/new']);
});

test('where both bases ignore the same files a switch, an abort and a folder commit answer as before', async () => {
  const f = fixture();
  f.elsewhere('main', { '.gitignore': RULES }, 'main has the same rules');
  ignoring(f, RULES); work(f);
  write(f.worktree, both);
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { 'late.log': SECRET });
  const answer = await f.call('abort');
  assert.deepEqual(answer, { outcome: 'aborted', new_work: false, ref: `refs/wheelchair/base-switch/${ID}/op1/after` });
  write(f.worktree, { 'new.txt': 'new\n' });
  const result = await commitPaths(f, ['.']);
  assert.equal(result.ok, true, result.stderr);
  assert.doesNotMatch(result.stdout, /Left out/);
  assert.deepEqual(changed(f), ['new.txt']);
  onDisk(f, { ...both, 'late.log': SECRET });
});

// The new base gains `files`, which the old one ignores, and the lead merges it in during the switch.
const fetchMain = f => run(f.worktree, 'fetch', '-q', 'origin');
async function switched(rules, before) {
  const f = fixture(); ignoring(f, rules); work(f); before?.(f);
  f.start = f.head();
  const moved = await f.call('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  f.tip = moved.tip;
  return f;
}
async function gains(f, files, resolution) {
  f.elsewhere('main', files, 'main gains files');
  fetchMain(f);
  const merged = await gitOp(f, 'merge', ['origin/main']);
  assert.equal(merged.ok, !resolution, merged.stderr);
  if (resolution) {
    write(f.worktree, resolution);
    run(f.worktree, 'add', '-f', '--', ...Object.keys(resolution));
    run(f.worktree, 'commit', '-q', '--no-edit');
  }
  return f;
}
const ownCommit = (f, files, message = 'own file') => {
  write(f.worktree, files);
  run(f.worktree, 'add', '-f', '-A', '--', ...Object.keys(files));
  run(f.worktree, 'commit', '-q', '-m', message);
};
async function startsAgain(f, label) {
  const moved = await f.call('start', { operation: 'op2' });
  assert.equal(moved.outcome, 'moved', `${label}: ${JSON.stringify(moved)}`);
}
// Brings the kept work back every way, pushes what results, and reads what the remote holds.
async function sendsNothing(f, ref, label) {
  for (const [i, way] of [['cherry-pick', '-m', '1'], ...WAYS].entries()) {
    run(f.worktree, 'reset', '-q', '--hard', f.start);
    await gitOp(f, way[0], [...way.slice(1), ref]);
    if (way.includes('--squash')) spawnSync('git', ['-C', f.worktree, 'commit', '-q', '-m', 'squashed']);
    await gitOp(f, way[0], ['--abort']);
    await gitPush(f, ['origin', `HEAD:refs/heads/back-${i}`]);
    sentNothing(f, `${label} ${way.join(' ')}`);
  }
  run(f.worktree, 'reset', '-q', '--hard', f.start);
}
const MERGED = [['*.log\n', 'shared.log'], ['dist/\n', 'dist/app.js']];

test('a file the new base gained and the thread merged leaves with an abort, and the next switch or round starts', async () => {
  for (const [rules, name] of MERGED) {
    for (const next of ['switch', 'round']) {
      const label = `${name} ${next}`;
      const f = await gains(await switched(rules), { [name]: 'public\n' });
      const answer = await f.call('abort');
      assert.deepEqual([answer.outcome, answer.copies, answer.protected], ['aborted', undefined, undefined], `${label} ${JSON.stringify(answer)}`);
      assert.equal(disk(f, name), null, label);
      assert.equal(f.status(), '', label);
      assert.equal(f.head(), f.start, label);
      assert.deepEqual(restoredList(f), [], label);
      if (next === 'switch') await startsAgain(f, label);
      else await newRound(f, { bases: { primary: 'main' } });
      assert.equal(disk(f, name), 'public\n', label);
    }
  }
});

test('a file that a merge of another published branch brought leaves with an abort too', async () => {
  const f = await switched('*.log\n');
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/side');
  f.elsewhere('side', { 'shared.log': 'public\n' }, 'side gains it');
  fetchMain(f);
  assert.equal((await gitOp(f, 'merge', ['origin/side'])).ok, true);
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.copies, answer.protected], ['aborted', undefined, undefined], JSON.stringify(answer));
  assert.deepEqual([disk(f, 'shared.log'), f.status(), restoredList(f)], [null, '', []]);
});

const STAGED = 'top-secret staged\n';
const OVERWRITES = {
  disk: (f, name) => { write(f.worktree, { [name]: SECRET }); return { [name]: SECRET }; },
  staged: (f, name) => {
    write(f.worktree, { [name]: STAGED }); run(f.worktree, 'add', '--', name);
    write(f.worktree, { [name]: 'public\n' });
    return { [`${name}.staged`]: STAGED };
  },
  both: (f, name) => {
    write(f.worktree, { [name]: STAGED }); run(f.worktree, 'add', '--', name);
    write(f.worktree, { [name]: SECRET });
    return { [name]: SECRET, [`${name}.staged`]: STAGED };
  },
};
async function onlyCopied(f, name, expected, label) {
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.copies?.files, answer.copies?.in_checkout, answer.protected],
    ['aborted', Object.keys(expected), undefined, undefined], `${label} ${JSON.stringify(answer)}`);
  for (const [file, content] of Object.entries(expected)) assert.equal(copy(f, file), content, `${label} ${file}`);
  assert.equal(disk(f, name), null, label);
  assert.equal(f.status(), '', label);
  assert.deepEqual(restoredList(f), [], label);
  assert.equal(held(f, answer.ref, name), 'public\n', label);
  assert.doesNotMatch(run(f.repo, 'log', '-p', '-m', `${f.start}..${answer.ref}`), /top-secret/, label);
  return answer;
}

test('private text over a merged file, on disk or staged, is only in the copy', async () => {
  for (const [rules, name] of MERGED) {
    for (const [how, overwrite] of Object.entries(OVERWRITES)) {
      const label = `${name} ${how}`;
      const f = await gains(await switched(rules), { [name]: 'public\n' });
      const answer = await onlyCopied(f, name, overwrite(f, name), label);
      await sendsNothing(f, answer.ref, label);
      await startsAgain(f, label);
    }
  }
});

test('private text over a file the new base tracked from the start is only in the copy, and the other work comes back', async () => {
  for (const [how, overwrite] of Object.entries(OVERWRITES)) {
    const f = await switched('*.log\n', g => g.elsewhere('main', { 'shared.log': 'public\n' }, 'main tracks it'));
    write(f.worktree, { 'new.txt': 'new\n' });
    const answer = await onlyCopied(f, 'shared.log', overwrite(f, 'shared.log'), how);
    assert.equal(answer.new_work, true, how);
    assert.equal(show(f, `${answer.ref}:new.txt`), 'new', how);
    await startsAgain(f, how);
  }
});

// The thread commits a file at a path where the new base has one too.
const COMMITTED = {
  'merged before': async f => {
    await gains(f, { 'shared.log': 'public\n' });
    run(f.worktree, 'rm', '-q', 'shared.log');
    run(f.worktree, 'commit', '-q', '-m', 'takes it away');
    ownCommit(f, { 'shared.log': SECRET });
  },
  'merged after': async f => {
    ownCommit(f, { 'shared.log': SECRET });
    await gains(f, { 'shared.log': 'public\n' }, { 'shared.log': SECRET });
  },
  'not merged': async f => {
    ownCommit(f, { 'shared.log': SECRET });
    f.elsewhere('main', { 'shared.log': 'public\n' }, 'main gains it');
  },
};

test('a file the thread committed where the new base has one is named, not brought back, and lost by no abort', async () => {
  for (const [how, make] of Object.entries(COMMITTED)) {
    const f = await switched('*.log\n');
    await make(f);
    const merged = how !== 'not merged';
    const answer = await f.call('abort');
    assert.deepEqual([answer.outcome, answer.protected, answer.copies?.files], ['aborted', ['shared.log'], merged ? ['shared.log'] : undefined], `${how} ${JSON.stringify(answer)}`);
    assert.deepEqual(restoredList(f), ['shared.log'], how);
    assert.equal(merged ? copy(f, 'shared.log') : disk(f, 'shared.log'), SECRET, how);
    if (merged) assert.equal(disk(f, 'shared.log'), null, how);
    assert.equal(f.status(), '', how);
    for (const args of [[answer.ref], ['--squash', answer.ref]]) {
      const refused = await gitOp(f, 'merge', args);
      assert.equal(refused.ok, false, how);
      assert.match(refused.stderr, /^these commits add shared\.log /, how);
    }
    await pushesByGit(f, ['origin', `HEAD:refs/heads/${BRANCH}`]);
    sentNothing(f, how);
    if (merged) await startsAgain(f, how);
    else {
      const next = await f.call('start', { operation: 'op2' });
      assert.deepEqual([next.outcome, next.code], ['refused', 'replay_failed'], JSON.stringify(next));
      assert.match(next.reason, /shared\.log/);
    }
  }
});

test('a private file in the ignored folder stays beside a file the merge brought there, which leaves', async () => {
  for (const when of ['before the switch', 'during the switch']) {
    const early = when === 'before the switch';
    const f = await switched('dist/\n', early ? g => write(g.worktree, { 'dist/old': SECRET }) : undefined);
    const mine = early ? 'dist/old' : 'dist/new';
    await gains(f, { 'dist/app.js': 'public\n' });
    write(f.worktree, { [mine]: SECRET });
    const answer = await f.call('abort');
    assert.deepEqual([answer.outcome, answer.copies?.files, answer.protected], ['aborted', early ? undefined : [mine], undefined], `${when} ${JSON.stringify(answer)}`);
    assert.deepEqual([disk(f, mine), disk(f, 'dist/app.js'), f.status()], [SECRET, null, ''], when);
    assert.ok(restoredList(f).includes('dist/'), when);
    await startsAgain(f, when);
    assert.equal(disk(f, 'dist/app.js'), 'public\n', when);
    write(f.worktree, { 'beside.txt': 'beside\n' });
    const result = await commitPaths(f, ['.']);
    assert.equal(result.ok, true, result.stderr);
    assert.ok(result.stdout.includes(`${LEFT_OUT}${mine}`), result.stdout);
    assert.deepEqual(changed(f), ['beside.txt'], when);
  }
});

test('a merge of the new base left stopped on conflicts takes its files with an abort, and copies none of them', async () => {
  const f = await switched('dist/\n');
  commit(f.worktree, { 'a.txt': 'one\nthread\nthree\n' }, 'thread edits two');
  f.elsewhere('main', { 'a.txt': 'one\nmain\nthree\n', 'dist/app.js': 'public\n' }, 'main gains files');
  fetchMain(f);
  assert.equal((await gitOp(f, 'merge', ['origin/main'])).ok, false);
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.copies, answer.protected], ['aborted', undefined, undefined], JSON.stringify(answer));
  assert.deepEqual([disk(f, 'dist/app.js'), f.status()], [null, '']);
  await startsAgain(f, 'stopped merge');
});

test('an edit of a merged file committed during the switch stays in the kept commit', async () => {
  const f = await gains(await switched('*.log\n'), { 'shared.log': 'public\n' });
  ownCommit(f, { 'shared.log': 'edited\n' }, 'edit it');
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.new_work, answer.copies, answer.protected], ['aborted', true, undefined, undefined], JSON.stringify(answer));
  assert.equal(show(f, `${answer.ref}:shared.log`), 'edited');
  assert.deepEqual([disk(f, 'shared.log'), f.status()], [null, '']);
});

test('an abort with merged and private files stopped at any saved step or after any command ends the same way', async () => {
  const prepared = async () => {
    const f = await switched('*.log\ndist/\n', g => write(g.worktree, { 'dist/old': SECRET }));
    ownCommit(f, { 'both.log': SECRET });
    await gains(f, { 'shared.log': 'public\n', 'edited.log': 'public\n', 'both.log': 'public\n', 'dist/app.js': 'public\n' }, { 'both.log': SECRET });
    write(f.worktree, { 'edited.log': SECRET, 'dist/new': SECRET });
    return f;
  };
  const check = async (f, answer, label) => {
    assert.deepEqual([answer.outcome, answer.copies?.files, answer.copies?.in_checkout, answer.protected],
      ['aborted', ['both.log', 'edited.log'], undefined, ['both.log']], `${label} ${JSON.stringify(answer)}`);
    assert.deepEqual(restoredList(f), ['both.log', 'dist/', 'dist/new', 'dist/old'], label);
    assert.deepEqual(['both.log', 'edited.log'].map(name => copy(f, name)), [SECRET, SECRET], label);
    assert.deepEqual(['dist/old', 'dist/new', 'both.log', 'edited.log', 'shared.log', 'dist/app.js'].map(name => disk(f, name)),
      [SECRET, SECRET, null, null, null, null], label);
    assert.deepEqual([f.head(), f.status()], [f.start, ''], label);
    await startsAgain(f, label);
  };
  for (const step of ['copied', 'restoring', 'aborted']) {
    const f = await prepared();
    await assert.rejects(f.call('abort', {}, { fault: at => { if (at === step) throw new Error('killed'); } }), /killed/);
    f.reboot();
    await check(f, await f.call('abort'), step);
  }
  for (let n = 1; ; n++) {
    const f = await prepared();
    let calls = 0, killed = false;
    const counting = async (...args) => {
      if (killed) throw new Error('killed');
      const result = await commandAsync(...args);
      if (++calls === n) { killed = true; throw new Error('killed'); }
      return result;
    };
    let answer = await f.call('abort', {}, { commandAsync: counting }).catch(() => null);
    if (killed) { f.reboot(); answer = await f.call('abort'); }
    await check(f, answer, `kill ${n}`);
    if (!killed) break;
  }
});

test('an abort finishes with more files to keep than a command line can name', async () => {
  const f = await switched('*.o\n');
  const folder = Array.from({ length: 8 }, (_, i) => String(i).repeat(240)).join('/');
  // Enough that the names alone pass the system's limit for one command.
  const limit = Number(execFileSync('getconf', ['ARG_MAX'], { encoding: 'utf8' }));
  const count = Math.ceil(limit / (folder.length + 8)) + 50;
  fs.mkdirSync(path.join(f.worktree, folder), { recursive: true });
  const files = Array.from({ length: count }, (_, i) => `${folder}/${i}.o`);
  for (const name of files) fs.writeFileSync(path.join(f.worktree, name), 'object\n');
  run(f.worktree, 'add', '-A');
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.copies?.files.length], ['aborted', count], String(answer.reason));
  assert.ok(files.every(name => fs.existsSync(path.join(f.worktree, name))));
  assert.equal(f.status(), '');
});

test('files with names that patterns and lists could misread stay on disk, also where the new base takes them in again', async () => {
  const odd = ['p_a b', 'p_end ', '#p_hash', '!p_bang', 'p_[x]', 'p_a\\b', 'p_li\nne'];
  const early = Object.fromEntries(odd.map(name => [name, `early ${SECRET}`]));
  const late = Object.fromEntries(odd.map(name => [`sub/${name}`, `late ${SECRET}`]));
  for (const again of [false, true]) {
    const f = await switched('*p_*\n', g => {
      if (again) g.elsewhere('main', { '.gitignore': '!*p_*\n' }, 'main takes them in');
      write(g.worktree, early);
    });
    write(f.worktree, late);
    const answer = await f.call('abort');
    assert.equal(answer.outcome, 'aborted', JSON.stringify(answer));
    onDisk(f, { ...early, ...late });
    assert.equal(f.status(), '', String(again));
  }
});
