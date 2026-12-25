T = 'machine/test/base-switch.test.js'
edit(T, r"""test('R4 7: an abort killed after restoring was saved resumes with the same after', async () => {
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
""", r"""test('R4 7: an abort killed after any git command resumes and keeps the same after', async () => {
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

test('R4: the excludes file of the user still applies beside the saved list', async () => {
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
""")
