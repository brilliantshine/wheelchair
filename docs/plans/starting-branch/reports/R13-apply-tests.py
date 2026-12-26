#!/usr/bin/env python3
"""R13: the machine tests. Run from the repository root, after R13-apply.py."""
import pathlib

T = 'machine/test/base-switch.test.js'


def load():
    return pathlib.Path(T).read_text()


def save(text):
    pathlib.Path(T).write_text(text)


def sub(old, new, count=1):
    text = load()
    found = text.count(old)
    assert found == count, f'{found} of {count}: {old[:80]!r}'
    save(text.replace(old, new))


def region(start, end, new):
    """Replaces from `start` (included) up to `end` (excluded)."""
    text = load()
    assert text.count(start) == 1, f'start {text.count(start)}: {start[:80]!r}'
    assert text.count(end) == 1, f'end {text.count(end)}: {end[:80]!r}'
    a, b = text.index(start), text.index(end)
    assert a < b, f'order: {start[:60]!r}'
    save(text[:a] + new + text[b:])


sub("const NAMING = 'Committing one by name will publish it: do that only for a file that is meant to be shared.';",
    "const TAIL = 'They stay on disk. If one is meant to be shared, ask the user to publish it.';")
sub("const ABORT = 'run `wc.js", "const ABORT = 'Run `wc.js")
sub("const ASK = 'stop and ask the user';", "const ASK = 'Stop and ask the user';")
sub(r"""which ${were} ignored before the thread moved to another base. Committing a file by name will publish it, so do that only for a file that is meant to be shared (then push again, also if git answers that there is nothing to commit). Otherwise ${otherwise}`;""",
    r"""which ${were} ignored before the thread moved to another base. ${otherwise}`;""")
sub(r"${LEFT_OUT}${skipped}. ${NAMING}\n", r"${LEFT_OUT}${skipped}. ${TAIL}\n")
sub(r"${LEFT_OUT}conf/local.log. ${NAMING}\n", r"${LEFT_OUT}conf/local.log. ${TAIL}\n")

region("test('naming a file that was ignored before the switch commits it", "test('a listed file staged by hand during a conflict", '')

region("test('check and push refuse commits that add a listed file, until", "test('a rename to a listed name and a file a merge alone adds",
       r"""test('check and push refuse commits that add a listed file, also once it is removed again', async () => {
  const f = await movedWithIgnored();
  rawCommit(f, 'conf/app.txt', 'conf/local.log');
  await refusesBoth(f, 'conf/local.log');
  run(f.worktree, 'rm', '-q', '--cached', 'conf/local.log');
  run(f.worktree, 'commit', '-q', '-m', 'take it out');
  await refusesBoth(f, 'conf/local.log');
});

""")

region("  // Named by the worker, it stays refused", "test('both handoff pushes refuse such a commit", "});\n\n")

region("test('nothing is refused for what the new base gained", "  // main gains a listed name",
       "test('nothing is refused for what the new base gained, without a switch or after an abort', async () => {\n")
sub("const merge = await commitPaths(gained, ['conf']);", "// Also by name: the merge under way brings it.\n  const merge = await commitPaths(gained, ['conf', 'conf/local.log']);")
region("\n  // A file named after one switch stays named", "test('without a switch, and after an aborted one", "});\n\n")

sub("test('a second switch that is aborted keeps the list of the first, and a file committed on purpose drops off'",
    "test('a second switch that is aborted keeps the list of the first'")
sub("  assert.deepEqual(await committed(f, ['.env']), ['.env']);\n  const moved = await f.next('start');", "  const moved = await f.next('start');")

region("  // Already committed, so there is nothing to commit; the name is saved all the same.",
       "test('a round after a switch and a switch after a round keep both lists",
       r"""  // Without that commit, both go through.
  run(f.worktree, 'reset', '-q', 'HEAD^');
  const made = await f.m.git(f.lead, { operation: 'pr', args: [] });
  assert.equal(made.ok, true, made.stderr);
  assert.match(fs.readFileSync(log, 'utf8'), /^pr create --base main/);
  await pushesByGit(f, ['origin', NEXT]);
  assert.deepEqual(inHistory(f.bare), []);
});

""")
sub("keep both lists and the names committed by name'", "keep both lists, and a published file stays in the change'")
sub("assert.deepEqual(await committed(first, ['shared.cfg']), ['shared.cfg']);", "publish(first, { 'shared.cfg': 'shared\\n' });")
sub("assert.deepEqual(await committed(second, ['a.txt', 'shared.cfg']), ['a.txt', 'shared.cfg']);",
    "assert.deepEqual(await committed(second, ['a.txt']), ['a.txt']);\n  publish(second, { 'shared.cfg': 'shared\\n' }, NEXT);")
sub("'a file committed by name stays in the change'", "'a published file stays in the change'")

region("test('an abort leaves a file committed by name during the switch on disk'", "// A thread of two repositories;", '')

save(load() + r"""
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
      if (later === 'a second switch') await goes(f, 'push', ['--force', 'origin', branch]);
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
    const before = commit(f.worktree, { 'a.txt': 'one\nthread\nthree\n' }, 'thread edits two');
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
""")
