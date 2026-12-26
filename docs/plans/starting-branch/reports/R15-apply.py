#!/usr/bin/env python3
"""Applies R15. Run once from the repository root."""
import pathlib


def change(file, pairs):
    path = pathlib.Path(file)
    text = path.read_text()
    for old, new in pairs:
        assert text.count(old) == 1, f'{file}: {text.count(old)} of {old[:80]!r}'
        text = text.replace(old, new)
    path.write_text(text)


change('machine/lib/base-switch.js', [
    # The commit rule with nothing stopped.
    ("""  const isNew = name => listed(list, name) && standing(sides, name) === 'new';
""", """  const listing = git(['ls-files', '-s', '-z']);
  if (!listing.ok) return listing;
  const index = indexEntries(listing.stdout);
  // With nothing stopped, an edit is of a file both `HEAD` and the index hold. Where a removal is
  // staged, as `merge --squash` and `cherry-pick -n` leave it, what is on disk is a new file.
  const isNew = name => listed(list, name) && (standing(sides, name) === 'new' || (!stop && !index.all.has(name)));
"""),
    ("""      const unstaged = unstageKept(rec, cwd, others, command);
      if (!unstaged.ok) return unstaged;
      skipped = [...new Set([...names(untracked.stdout).filter(isNew), ...unstaged.held])];
      held = [...sides[0].keys()];
""", """      const reach = git(['ls-files', '-z', '--with-tree=HEAD', '--', ...others]);
      if (!reach.ok) return reach;
      // A commit of paths reads a left-out file back when `HEAD` holds it, ignored by git or not, so
      // the whole index is committed, and every new listed file staged by hand leaves it first.
      const gone = names(reach.stdout).filter(name => sides[0].has(name) && isNew(name) && isFile(cwd, name));
      whole = gone.length > 0;
      const unstaged = unstageKept(rec, cwd, whole ? [] : others, command);
      if (!unstaged.ok) return unstaged;
      skipped = [...new Set([...names(untracked.stdout).filter(isNew), ...gone, ...unstaged.held])];
      held = [...sides[0].keys()];
"""),
    ("""  } else {
    const listing = git(['ls-files', '-s', '-z']);
    if (!listing.ok) return listing;
    const index = indexEntries(listing.stdout);
    // Every listed file""", """  } else {
    // Every listed file"""),
    # Every adding commit is kept, so each one's contents can be compared.
    ("""  // Each name with the oldest commit that adds it.
  const found = new Map();
  const note = (name, commit) => { if (listed(inForce(rec), name)) found.set(name, commit); };
""", """  // Each name with the commits that add it, the oldest last.
  const found = new Map();
  const note = (name, commit) => { if (listed(inForce(rec), name)) found.set(name, [...(found.get(name) || []), commit]); };
"""),
    ("""const added = found => `these commits add ${shown([...found].map(([name, sha]) => `${name} (commit ${sha})`))}, which ${were(found.size)} ${BEFORE}.`;
// The names the tree of `commit` holds, as git's result with `held` added.
async function treeOf(run, cwd, commit) {
  const result = await run('git', ['-C', cwd, 'ls-tree', '-r', '-z', '--name-only', commit], { maxBuffer: MANY });
  return { ...result, held: new Set(names(result.stdout || '')) };
}
""", """const added = found => `these commits add ${shown([...found].map(([name, shas]) => `${name} (commit ${shas.at(-1)})`))}, which ${were(found.size)} ${BEFORE}.`;
// What the tree of `commit` holds, or only `name` of it, as git's result with `entries` added.
async function treeOf(run, cwd, commit, name) {
  const only = name === undefined ? [] : ['--', name];
  const result = await run('git', ['-C', cwd, '--literal-pathspecs', 'ls-tree', '-r', '-z', commit, ...only], { maxBuffer: MANY });
  return { ...result, entries: treeEntries(result.stdout || '') };
}
"""),
    ("""// origin holds is read, since a file added and later removed is published too. A listed file is
// accepted only when the thread's branch on GitHub already holds that path: `tip` when the caller has
// just read it (null when the branch is not there), else `branch`, or the lead's, is read now.
""", """// origin holds is read, since a file added and later removed is published too. A listed file is
// accepted only when every commit that adds it holds the contents and mode the thread's branch on
// GitHub has at that path: `tip` when the caller has just read that branch (null when it is not
// there), else `branch`, or the lead's, is read now.
"""),
    ("""  if (at) {
    const tree = await treeOf(run, cwd, at);
    if (!tree.ok) return unchecked(tree.stderr);
    for (const name of [...found.keys()]) if (tree.held.has(name)) found.delete(name);
    if (!found.size) return null;
  }
""", """  // The files GitHub's branch holds with other contents or mode than a commit adds.
  const other = [];
  if (at) {
    const tree = await treeOf(run, cwd, at);
    if (!tree.ok) return unchecked(tree.stderr);
    for (const [name, commits] of found) {
      const theirs = tree.entries.get(name);
      if (theirs === undefined) continue;
      const wrong = [];
      for (const commit of commits) {
        const own = await treeOf(run, cwd, commit, name);
        if (!own.ok) return unchecked(own.stderr);
        if (own.entries.get(name) !== theirs) wrong.push(commit);
      }
      if (!wrong.length) { found.delete(name); continue; }
      found.set(name, wrong);
      other.push(name);
    }
    if (!found.size) return null;
  }
"""),
    ("""  const otherwise = DONE.includes(rec.step) ? 'Stop and ask the user'
    : `Run""", """  const finished = DONE.includes(rec.step);
  const otherwise = other.length ? `GitHub's branch has another version of ${shown(other)}. ${finished ? 'Ask the user'
    : 'If that is an edit of the shared file, abort the switch, push the edit and switch again; otherwise ask the user'}`
    : finished ? 'Stop and ask the user'
    : `Run"""),
    ("""    if (['--all', '--branches', '--mirror'].includes(arg)) commits.push('--branches');
    if (arg === '--tags' || arg === '--mirror') commits.push('--tags');
""", """    if (['--all', '--branches'].includes(arg)) commits.push('--branches');
    if (arg === '--tags') commits.push('--tags');
    // A mirror sends every ref, an abort's backup refs among them.
    if (arg === '--mirror') commits.push('--all');
"""),
    ("""  for (const name of [...found.keys()]) if (tree.held.has(name)) found.delete(name);
  return found.size""", """  for (const name of [...found.keys()]) if (tree.entries.has(name)) found.delete(name);
  return found.size"""),
])

change('machine/API.md', [
    ("adds a listed file, unless the thread's branch on GitHub, read at that moment, already holds that path. GitHub is read",
     "adds a listed file, unless the thread's branch on GitHub, read at that moment, holds that path with exactly the contents and mode that commit adds (every adding commit is compared, a merge's own additions included). GitHub is read"),
    ("abort and switch again while the switch is under way, stop and ask the user once it is finished or after a round. `git` `push`",
     "abort and switch again while the switch is under way, stop and ask the user once it is finished or after a round. When a file is refused although GitHub's branch holds that path with other contents or mode, it says instead `GitHub's branch has another version of <files>. If that is an edit of the shared file, abort the switch, push the edit and switch again; otherwise ask the user`, or `... Ask the user` when no switch is under way. `git` `push`"),
    ("and it is new to a commit when `HEAD` does not hold it. No permission is saved",
     "and it is new to a commit when `HEAD` does not hold it or, with nothing stopped, when the index does not (a removal staged by `merge --squash` or `cherry-pick -n`). No permission is saved"),
    ("A listed file that `HEAD` holds is committed like any other: edited, deleted, by name or with its folder.",
     "A listed file that is not new is committed like any other: edited, deleted, by name or with its folder. When a folder leaves out a file that `HEAD` holds, the commit takes the whole index instead of the paths, so the file is not read back."),
    ("when `HEAD` or, for `push`, a source the arguments name has a commit",
     "when `HEAD` or, for `push`, a source the arguments name (every ref for `--mirror`) has a commit"),
    ("a merge only what no parent has) which the thread's branch on GitHub does not hold, or when",
     "a merge only what no parent has) which the thread's branch on GitHub does not hold with the same contents and mode, or when"),
    ("that the thread's branch on GitHub does not already hold (see `POST /v1/base-switch`)",
     "that the thread's branch on GitHub does not already hold with the same contents and mode (see `POST /v1/base-switch`)"),
])

change('protocol/app/lead.md', [
    ("is refused when a commit adds one that the thread's branch on GitHub does not already hold. So are",
     "is refused when a commit adds one, unless the thread's branch on GitHub holds that path with exactly the contents and mode that commit adds. So are"),
    ("after a finished switch or a round, stop and ask the user. If the same refusal",
     "after a finished switch or a round, stop and ask the user. When the refusal says GitHub's branch has another version: if that is an edit of the shared file, abort the switch, push the edit and switch again; otherwise, or with no switch pending, ask the user. If the same refusal"),
])

change('docs/guide/threads.md', [
    ("Once the thread's branch on GitHub holds it, it is edited and pushed like any other file.",
     "Once the thread's branch on GitHub holds it, it is edited and pushed like any other file. A switch can only push it with the contents GitHub's branch has when the switch is finished, or as a later edit: an edit you had not pushed before the switch stops the finish, so the lead aborts, pushes the edit and switches again."),
])

tests = pathlib.Path('machine/test/base-switch.test.js')
tests.write_text(tests.read_text() + r"""
const another = (name, then = 'Ask the user') => `GitHub's branch has another version of ${name}. ${then}`;
const REDO = 'If that is an edit of the shared file, abort the switch, push the edit and switch again; otherwise ask the user';
const backupOf = leaf => `refs/wheelchair/base-switch/${ID}/op2/${leaf}`;

test('an abort backup holding a private file is refused by push --mirror and by name', async () => {
  const f = await publishedEnv();
  write(f.worktree, { 'a.txt': threadLine });
  await committed(f, ['a.txt']);
  f.elsewhere('rel', { 'a.txt': 'one\nrel\nthree\n' }, 'rel edits two');
  assert.equal((await f.next('start')).outcome, 'conflicts');
  write(f.worktree, { '.env': PRIVATE });
  run(f.worktree, 'add', '-f', '.env');
  assert.equal((await f.next('abort')).outcome, 'aborted');
  const after = backupOf('after');
  assert.equal(run(f.repo, 'show', `${after}:.env`), 'private');
  const expected = refusalOf(`.env (commit ${shortOf(f.worktree, after)})`, 'was', another('.env'));
  await refusedWhole(f, 'push', ['--mirror', 'origin'], expected);
  await refusedWhole(f, 'push', ['origin', `${after}:refs/heads/backup`], expected);
  assert.equal(f.remote('backup'), '');
  assert.equal(remoteHolds(f, 'private'), '');
});

test('push --mirror with no listed file in any unpublished commit goes through', async () => {
  const f = await settled();
  publish(f, { 'out/x': 'shared\n' }, 'shared');
  await pushesByGit(f, ['--mirror', '--dry-run', 'origin']);
});

test("the WIP commit of Archive is refused for other contents at a path GitHub's branch holds", async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, { 'conf/local.log': 'log\n' });
  await newRound(f, { bases: { primary: 'main' } });
  publish(f, { 'conf/local.log': 'shared\n' }, NEXT);
  write(f.worktree, { 'conf/local.log': null });
  await committed(f, ['conf/local.log']);
  write(f.worktree, { 'conf/local.log': PRIVATE });
  const archived = await f.m.teardownWorktrees([{ ...f.lead, created_worktree: true }]);
  assert.deepEqual(archived.removed, [f.worktree], JSON.stringify(archived));
  run(f.repo, 'worktree', 'add', '-q', f.worktree, NEXT);
  assert.equal(run(f.worktree, 'log', '-1', '--format=%s'), 'WIP: archived');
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
""")
