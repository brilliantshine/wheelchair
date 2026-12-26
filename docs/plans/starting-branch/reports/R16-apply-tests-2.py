"""R16 tests, second part: run by R16-apply.py after R16-apply-tests.py, whose setups it corrects."""
import pathlib

T = 'machine/test/base-switch.test.js'

# The held file is published first and copied by the next switch: the earlier list covers it.
path = pathlib.Path(T)
text = path.read_text()
start = text.index("test('private contents at a file the thread held")
end = text.index("// Main's rules take")
path.write_text(text[:start] + r"""test('private contents at a file the thread held and the new base lacks are copied, and the backup keeps HEAD', async () => {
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

""" + text[end:])

# A second deleted file, for a copy that fails after the first was written.
sub(T, r"""async function stoppedOnDeleted() {""", r"""async function stoppedOnDeleted(more = []) {""")
sub(T, r"""  f.elsewhere('dev', { 'out/base.txt': 'base\n' }, 'tracks a file');
  ignoring(f);
  f.elsewhere('main', { 'out/base.txt': 'base\n' }, 'tracks it too');
  write(f.worktree, { 'out/base.txt': null });""", r"""  const names = ['out/base.txt', ...more];
  const holding = content => Object.fromEntries(names.map(name => [name, content]));
  f.elsewhere('dev', holding('base\n'), 'tracks a file');
  ignoring(f);
  f.elsewhere('main', holding('base\n'), 'tracks it too');
  write(f.worktree, holding(null));""")
sub(T, r"""f.elsewhere('main', { 'out/base.txt': 'edited\n' }, 'main edits it');""", r"""f.elsewhere('main', holding('edited\n'), 'main edits it');""")
sub(T, r"""  const f = await stoppedOnDeleted();
  write(f.worktree, { 'out/base.txt': PRIVATE, 'out/z/f': 'private too\n' });
  run(f.worktree, 'add', '-f', 'out/z/f');
""", r"""  const f = await stoppedOnDeleted(['out/z/f']);
  write(f.worktree, { 'out/base.txt': PRIVATE, 'out/z/f': 'private too\n' });
""")

sub(T, r"""  await pushesByGit(f);
  write(f.worktree, { 'out/base.txt': PRIVATE });""", r"""  await pushesByGit(f);
  // Only the file at the deleted path is to be found.
  for (const name of ['.env', 'conf/local.log']) fs.rmSync(path.join(f.worktree, name));
  write(f.worktree, { 'out/base.txt': PRIVATE });""")

path.write_text(path.read_text() + r"""
test('`HEAD` is not pushed while git would take it for a ref of that name', async () => {
  const f = await thread(false);
  run(f.worktree, 'checkout', '-q', '-b', 'leak');
  write(f.worktree, { 'conf/local.log': PRIVATE });
  rawCommit(f, 'conf/local.log');
  run(f.worktree, 'checkout', '-q', BRANCH);
  await goes(f, 'fetch', ['.', 'leak:refs/tags/HEAD']);
  await refusedWhole(f, 'push', ['origin', 'HEAD:refs/heads/x'],
    `refs/tags/HEAD exists, so git would push it instead of \`HEAD\`. Name the branch: \`wc.js git push -u origin ${BRANCH}\``);
  assert.equal(remoteHolds(f, 'private'), '');
  await goes(f, 'push', ['-u', 'origin', BRANCH]);
  assert.equal(f.remote(BRANCH), f.head());
  // A tag named as the branch does not change what the refusal offers.
  run(f.worktree, 'tag', BRANCH, 'leak');
  await refusedWhole(f, 'push', ['--all', 'origin'], oneForm());
});
""")
