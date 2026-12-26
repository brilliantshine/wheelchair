#!/usr/bin/env python3
"""R12: only a commit in the checkout that moved gives a file its permission. Run from the repository root."""
import pathlib

files = {}


def swap(path, old, new):
    text = files.get(path) or pathlib.Path(path).read_text(encoding='utf-8')
    assert text.count(old) == 1, (path, old[:90], text.count(old))
    files[path] = text.replace(old, new)


CODE = 'machine/lib/base-switch.js'
swap(CODE, """// does, with `note` naming what was left out. Naming a file is a deliberate choice: the caller runs
// `record`, when there is one, once its commit is done, and the name is remembered if the tip then
// holds the file. A folder or pattern leaves out what a switch of that checkout keeps out, also when
// staged already. `command` is the synchronous runner, so no other request comes between this and the commit.
""", """// does, with `note` naming what was left out. Only the checkout that moved holds the files ignored
// before it did, so only a command there leaves any out or gives one its permission by naming it: the
// caller runs `record`, when there is one, once its commit is done, and the name is remembered if the
// tip then holds the file. A folder or pattern leaves out what a switch of that checkout keeps out,
// also when staged already. `command` is the synchronous runner, so no other request comes between
// this and the commit.
""")
swap(CODE, """  if (!list.length) return command('git', add(paths), { cwd });
  const files""", """  if (!list.length || path.resolve(rec.worktree) !== path.resolve(cwd)) return command('git', add(paths), { cwd });
  const files""")
swap(CODE, """  // Only the checkout that moved holds the files ignored before it did.
  if (path.resolve(rec.worktree) !== cwd) return command('git', add(paths), { cwd });
""", "")
swap(CODE, "// `stage` for a checkout with a saved list: `files`", "// `stage` for the checkout that moved: `files`")

API = 'machine/API.md'
swap(API, "A path that is an existing listed file is committed as named. Once the command is done, the name is saved for the member only if the checkout's `HEAD` holds that file,",
     "Only a `commit` in the member's checkout that moved gives a file its permission by naming it; one in any other checkout, a worker's included, commits as git does and records nothing. In the checkout that moved, a path that is an existing listed file is committed as named. Once the command is done, the name is saved for the member only if that checkout's `HEAD` holds the file,")
swap(API, "In the checkout that moved, folders and patterns leave listed files out,", "There, folders and patterns leave listed files out,")
swap(API, "A later switch keeps the names committed by name.",
     "A later switch keeps the names committed by name, which only a `commit` in the member's checkout that moved can give (see `POST /v1/agent/git`).")

LEAD = 'protocol/app/lead.md'
swap(LEAD, "never name a private file to get past the refusal.",
     "never name a private file to get past the refusal. Only a commit that names the file in the thread's own checkout counts, not a worker's: after merging a worker's commit of a file meant to be shared, commit it by name there yourself, also if git says there is nothing to commit.")

GUIDE = 'docs/guide/threads.md'
for lead_in in ('are not backed up, and', 'stay in the checkout, and'):
    swap(GUIDE, f"{lead_in} are committed or published only if one is committed by name,",
         f"{lead_in} are committed or published only if one is committed by name in the thread's own checkout (a worker doing so in its own copy does not count),")

TEST = 'machine/test/base-switch.test.js'
swap(TEST, """  // Named by the worker, it is the member's choice.
  write(worktree, { 'conf/local.log': 'log\\n' });
  await f.m.git(worker, { operation: 'commit', paths: ['conf/local.log'], message: 'Edit' });
  await pushesByGit(f, ['origin', 'side:other']);
});
""", """  // Named by the worker, it stays refused; named in the checkout that moved, it goes through.
  write(worktree, { 'conf/local.log': 'worker\\n' });
  const named = await f.m.git(worker, { operation: 'commit', paths: ['conf/local.log'], message: 'Edit' });
  assert.equal(named.ok, true, named.stderr);
  assert.equal(records(f).primary.named, undefined);
  await refuses(['origin', 'side:other']);
  // Checking the thread's branch out again took the file off its disk.
  write(f.worktree, { 'conf/local.log': 'log\\n' });
  assert.deepEqual(await committed(f, ['conf/local.log']), ['conf/local.log']);
  await pushesByGit(f, ['origin', 'side:other']);
});

// A worker of the thread commits `name` by name in a checkout of its own, with contents of its own.
async function workerCommits(f, name) {
  const worktree = path.join(path.dirname(f.repo), 'worker'), branch = `wc-${ID}-w1`;
  run(f.repo, 'worktree', 'add', '-q', '-b', branch, worktree, f.head());
  write(worktree, { [name]: 'worker\\n' });
  const worker = { name: `wc-${ID}-worker`, role: 'worker', thread_id: ID, worktree };
  const result = await f.m.git(worker, { operation: 'commit', paths: [name], message: 'Worker edit' });
  assert.equal(result.ok, true, result.stderr);
  assert.equal(run(worktree, 'show', `HEAD:${name}`), 'worker');
  return branch;
}

for (const [state, when] of [['pending', 'while a switch is pending'], ['finished', 'after a finished switch'], ['round', 'after a round on another base']]) {
  test(`a worker's commit of a listed file by name gives the thread's own file no permission, ${when}`, async () => {
    const f = fixture(); ignoring(f);
    commit(f.worktree, { 'conf/app.txt': 'app\\n' }, 'add conf');
    write(f.worktree, IGNORED);
    if (state === 'round') await newRound(f, { bases: { primary: 'main' } });
    else assert.equal((await f.call('start')).outcome, 'moved');
    if (state === 'finished') await f.call('clear');
    await workerCommits(f, '.env');
    write(f.worktree, { 'conf/app.txt': 'edited\\n' });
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
  assert.equal(refused.stderr, `${refusalOf(`out/shared.txt (commit ${added})`, 'was', ASK)}.\\n`);
  assert.equal(f.remote(BRANCH), '');
  const named = await commitPaths(f, ['out/shared.txt']);
  assert.equal(named.ok, false, 'the merge already committed it');
  assert.match(named.stdout, /nothing|no changes/);
  await pushesByGit(f);
  assert.equal(f.remote(BRANCH), f.head());
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
});
""")

for path, text in files.items():
    pathlib.Path(path).write_text(text, encoding='utf-8')
print('applied', ', '.join(files))
