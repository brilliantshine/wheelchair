T = 'viewer/test/app-base-switch.test.js'

edit(T,
     (r"""test('R4 8: a file only the old base ignores is never published and stays on disk; a stray file is named',""",
      r"""test('a file only the old base ignores is never published, even staged, and stays on disk; a stray file is named',"""),
     (r"""  fs.writeFileSync(stray, 'notes\n');
  const moved = await f.request({ step: 'continue' });
""", r"""  fs.writeFileSync(stray, 'notes\n');
  // main does not ignore it, so a plain add stages it.
  f.git('add', '.env');
  const moved = await f.request({ step: 'continue' });
"""),
     (r"""  assert.match(moved.message, /These files were not committed: scratch\.tmp; commit them with `wc\.js git commit`/);
  assert.match((await f.to('main')).message, /not committed: scratch\.tmp/, 'a repeat names it too');
""", r"""  assert.match(moved.message, /These files were not committed: \.env, scratch\.tmp; commit them with `wc\.js git commit`/);
  assert.match((await f.to('main')).message, /not committed: \.env, scratch\.tmp/, 'a repeat names them too');
"""),
     (r"""test('R4 9: a merged pull request""", r"""test('a merged pull request"""),
     (r"""test('R4 9: a push that landed""", r"""test('a push that landed"""),
     (r"""// The `clear` request never reaches the machine.
""", r"""test('the files left uncommitted are named up to ten and the rest counted', { timeout: 90000 }, async t => {
  const f = await world(t, { conflict: true });
  assert.equal((await f.to('main')).outcome, 'conflicts');
  fs.writeFileSync(path.join(f.members.main, 'README'), 'resolved\n');
  const strays = Array.from({ length: 12 }, (_, i) => `stray${String(i + 1).padStart(2, '0')}`);
  for (const name of strays) fs.writeFileSync(path.join(f.members.main, name), 'x\n');
  const moved = await f.request({ step: 'continue' });
  assert.equal(moved.outcome, 'moved', moved.message);
  assert.ok(moved.message.includes(`These files were not committed: ${strays.slice(0, 10).join(', ')} and 2 more; commit them with \`wc.js git commit\` if they belong to the change, otherwise move them out of the checkout before \`--finish\`.`), moved.message);
});

// The `clear` request never reaches the machine.
"""))
