T = 'machine/test/base-switch.test.js'
edit(T, r"""    else fs.writeFileSync(path.join(dir, name), content);""", r"""    else { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), content); }""")
edit(T, r"""for (const multi of [false, true]) {
  test(`the document tool""", r"""// `dev`, and so the thread's branch, ignores these; `main` does not.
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

test('R4 1: continue commits none of the files only the old base ignored, and they stay on disk', async () => {
  const f = fixture(); ignoredConflict(f);
  assert.equal((await f.call('start')).outcome, 'conflicts');
  write(f.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  const moved = await f.call('continue');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  assert.equal(moved.untracked, undefined);
  assert.deepEqual(run(f.worktree, 'diff', '--name-only', 'origin/main', 'HEAD').split('\n'), ['a.txt', 'conf/app.txt']);
  onDisk(f);
  assert.deepEqual(await f.call('check', { commit: moved.tip }), { outcome: 'ready' });
});

test('R4 2: a file made while resolving is left uncommitted and named, also on a repeat', async () => {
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

test('R4 3: ignored files survive an abort from a conflict, an abort after a move and a contained change', async () => {
  const same = async (f, answer, before) => {
    assert.equal(answer.new_work, false, JSON.stringify(answer));
    assert.equal(f.head(), before);
    onDisk(f);
    assert.deepEqual(tracked(f, answer.ref).filter(name => Object.hasOwn(IGNORED, name)), []);
  };
  const conflicted = fixture(), one = ignoredConflict(conflicted);
  assert.equal((await conflicted.call('start')).outcome, 'conflicts');
  await same(conflicted, await conflicted.call('abort'), one);

  const clean = fixture(); ignoring(clean);
  const two = commit(clean.worktree, { 'conf/app.txt': 'app\n' }, 'add conf');
  write(clean.worktree, IGNORED);
  assert.equal((await clean.call('start')).outcome, 'moved');
  onDisk(clean);
  await same(clean, await clean.call('abort'), two);

  const had = fixture(); ignoring(had);
  const three = commit(had.worktree, { 'conf/app.txt': 'app\n' }, 'add conf');
  had.elsewhere('main', { 'conf/app.txt': 'app\n' }, 'same change on main');
  write(had.worktree, IGNORED);
  const answer = await had.call('start');
  assert.equal(answer.outcome, 'contained', JSON.stringify(answer));
  await same(had, answer, three);
});

test('R4 4: an ignored name with pattern characters and a space is that one file only', async () => {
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

test('R4 5: an abort keeps staged versions, also of deleted and force-added files', async () => {
  const f = fixture(); ignoring(f); work(f);
  write(f.worktree, { '.env': 'secret\n' });
  await f.call('start');
  write(f.worktree, { 'a.txt': 'staged\n', 'new.txt': 'new\n', 'x.log': 'forced\n' });
  run(f.worktree, 'add', 'a.txt', 'new.txt');
  run(f.worktree, 'add', '-f', 'x.log', '.env');
  write(f.worktree, { 'a.txt': 'working\n', 'new.txt': null });
  const answer = await f.call('abort');
  assert.equal(answer.new_work, true);
  assert.equal(show(f, `${answer.ref}:a.txt`), 'working');
  assert.equal(show(f, `${answer.ref}^:a.txt`), 'staged');
  assert.equal(show(f, `${answer.ref}^:new.txt`), 'new');
  assert.equal(show(f, `${answer.ref}:x.log`), 'forced');
  onDisk(f, { '.env': 'secret\n' });

  // Only the index differs.
  const g = fixture(); work(g);
  await g.call('start');
  write(g.worktree, { 'mine.txt': 'staged\n' });
  run(g.worktree, 'add', 'mine.txt');
  write(g.worktree, { 'mine.txt': 'mine\n' });
  const only = await g.call('abort');
  assert.equal(only.new_work, true);
  assert.equal(show(g, `${only.ref}^:mine.txt`), 'staged');
});

test('R4 6: an abort with unmerged paths keeps a staged and edited file in both versions', async () => {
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

test('R4 7: an abort killed after restoring was saved resumes with the same after', async () => {
  const f = fixture(); ignoring(f);
  const before = work(f);
  write(f.worktree, { '.env': 'secret\n' });
  await f.call('start');
  write(f.worktree, { 'a.txt': 'staged\n' });
  run(f.worktree, 'add', 'a.txt');
  write(f.worktree, { 'a.txt': 'working\n' });
  await assert.rejects(f.call('abort', {}, killAt('restoring')), /killed at/);
  const after = run(f.repo, 'rev-parse', `refs/wheelchair/base-switch/${ID}/op1/after`);
  f.reboot();
  const answer = await f.call('abort');
  assert.equal(run(f.repo, 'rev-parse', answer.ref), after);
  assert.equal(show(f, `${answer.ref}^:a.txt`), 'staged');
  restored(f, before);
  onDisk(f, { '.env': 'secret\n' });
});

for (const multi of [false, true]) {
  test(`the document tool""")

H = 'viewer/test/app-base-switch.test.js'
edit(H, r"""function pushBranch(repo, name, readme) {
  gitIn(repo, 'checkout', '-qb', name);
""", r"""function pushBranch(repo, name, readme, ignore) {
  gitIn(repo, 'checkout', '-qb', name);
  if (ignore) fs.writeFileSync(path.join(repo, '.gitignore'), ignore);
""")
edit(H, r"""push = true, conflict = false } = {}) {""", r"""push = true, conflict = false, ignore } = {}) {""")
edit(H, r"""    pushBranch(project, 'dev', conflict ? 'dev\n' : undefined);""", r"""    pushBranch(project, 'dev', conflict ? 'dev\n' : undefined, ignore);""")
edit(H, r"""// The `clear` request never reaches the machine.""", r"""test('R4 8: a file only the old base ignores is never published and stays on disk; a stray file is named', { timeout: 90000 }, async t => {
  const f = await world(t, { conflict: true, ignore: '.env\n' });
  const env = path.join(f.members.main, '.env'), stray = path.join(f.members.main, 'scratch.tmp');
  fs.writeFileSync(env, 'secret\n');
  assert.equal((await f.to('main')).outcome, 'conflicts');
  fs.writeFileSync(path.join(f.members.main, 'README'), 'resolved\n');
  fs.writeFileSync(stray, 'notes\n');
  const moved = await f.request({ step: 'continue' });
  assert.equal(moved.outcome, 'moved', moved.message);
  assert.match(moved.message, /These files were not committed: scratch\.tmp; commit them with `wc\.js git commit`/);
  assert.match((await f.to('main')).message, /not committed: scratch\.tmp/, 'a repeat names it too');
  fs.rmSync(stray);
  const finished = await f.finish();
  assert.equal(finished.outcome, 'finished', finished.message);
  assert.equal(f.remote(), f.git('rev-parse', 'HEAD'));
  const published = gitIn(path.join(f.root, 'origin.git'), 'ls-tree', '-r', '--name-only', f.branch).split('\n');
  assert.deepEqual([published.includes('README'), published.includes('.env')], [true, false]);
  assert.equal(fs.readFileSync(env, 'utf8'), 'secret\n');
});

test('R4 9: a merged pull request whose branch was deleted is reported as merged; a moved branch is not', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  gitIn(f.repos.main, 'push', '-q', 'origin', `:refs/heads/${f.branch}`);
  f.pr({ state: 'MERGED' });
  let result = await f.finish();
  assert.equal(result.ok, false);
  assert.match(result.message, /merged meanwhile.*switch-base --abort/s);
  assert.doesNotMatch(f.gh(), /pr edit/);
  assert.equal(f.remote(), '');
  f.pr();
  result = await f.finish();
  assert.deepEqual([result.ok, result.remote], [false, 'other'], result.message);
  assert.match(result.message, /Someone else moved/);
  assert.doesNotMatch(f.gh(), /pr edit/);
});

test('R4 9: a push that landed with its reply lost finishes after the merge deleted the branch', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  const commit = f.git('rev-parse', 'HEAD');
  const restore = loseReply(f, 'push');
  assert.equal((await f.finish(commit)).outcome, 'unanswered');
  restore();
  // The machine saw its push land; put its journal back to the moment before it did.
  const journal = path.join(f.context.instance.stateDir, 'base-switches', `${f.id}.json`);
  const saved = JSON.parse(fs.readFileSync(journal, 'utf8'));
  saved.members.primary.step = 'pushing';
  fs.writeFileSync(journal, JSON.stringify(saved));
  gitIn(f.repos.main, 'push', '-q', 'origin', `:refs/heads/${f.branch}`);
  f.pr({ state: 'MERGED', baseRefName: 'main', headRefOid: commit });
  const result = await f.finish(commit);
  assert.equal(result.outcome, 'finished', result.message);
  assert.equal((await f.read())._base_switch, undefined);
  assert.equal(f.remote(), '');
});

// The `clear` request never reaches the machine.""")
