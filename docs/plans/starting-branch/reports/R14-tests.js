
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
  if (pushed) await pushesByGit(f);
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
  publish(f, { 'conf/local.log': 'shared\n' });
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
    await keptOut(f, await deletedHere(f), folder, folder === '.' ? '.env, conf/local.log, out/base.txt' : 'out/base.txt');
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
    await keptOut(f, await deletedThere(f), folder, folder === '.' ? '.env, conf/local.log, out/base.txt' : 'out/base.txt');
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
    'published, deleted and pushed': f => publishedThenDeleted(f, { pushed: true }),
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
    run(f.other, 'update-index', '--chmod=+x', 'out/tool.sh');
    run(f.other, 'commit', '-q', '-m', 'executable');
    run(f.other, 'push', '-q', 'origin', 'HEAD:refs/heads/main');
    await takesIn(f, {});
    write(f.worktree, { 'out/base.txt': null, 'out/tool.sh': null });
    await committed(f, ['out/base.txt', 'out/tool.sh']);
    await stopsOnMain(f);
    resolve(f);
    // The repository's own rules ignore the folder too.
    fs.appendFileSync(path.join(f.repo, '.git', 'info', 'exclude'), 'out/\n');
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
