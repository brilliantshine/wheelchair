'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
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
    else fs.writeFileSync(path.join(dir, name), content);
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
