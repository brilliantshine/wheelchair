from pathlib import Path

TEST = Path('machine/test/base-switch.test.js')


def between(start, end, new):
    """Replace from `start` up to, not including, `end`."""
    text = TEST.read_text()
    assert text.count(start) == 1 and text.count(end) == 1, (start[:90], end[:90])
    head, rest = text.split(start)
    TEST.write_text(head + new + end + rest.split(end)[1])


between("test('R4 1: continue commits none", "test('R4 2: a file made while resolving", r"""// Files that are not plainly committed, as a table: a row is the file's state, a column a command.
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
  assert.deepEqual([...moved.untracked].sort(), ROWS.map(r => r.cont.named).filter(Boolean).sort());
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

""")
between("test('R4 3: ignored files survive", "test('R4 4: an ignored name", '')
between("test('R4 5: an abort keeps staged versions", "test('R4 6: an abort with unmerged paths",
        r"""test('an abort counts a change that is only staged, and keeps a new ignored file added by force', async () => {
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

""")

for old, new in [('R4 2: a file made', 'a file made'), ('R4 4: an ignored name', 'an ignored name'),
                 ('R4 6: an abort with', 'an abort with'), ('R4 7: an abort killed', 'an abort killed'),
                 ('R4: the excludes file', 'the excludes file')]:
    edit(str(TEST), (f"test('{old}", f"test('{new}"))
