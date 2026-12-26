# Loaded by R21-apply.py, which defines `change` and `pathlib`.
TESTS = 'machine/test/base-switch.test.js'

# A path the new base tracks and the old one ignores is no ordinary file while it is uncommitted.
start = "test('a path the new base tracks and the old one ignores is an ordinary file', async () => {"
end = "test('a switch that ends contained after conflicts, or is undone during them or for one repository, keeps private files out too'"
file = pathlib.Path(TESTS)
text = file.read_text()
assert text.count(start) == 1 and text.count(end) == 1
text = text[:text.index(start)] + r"""test('an uncommitted edit of a path the new base tracks and the old one ignores is only in the copy, and its deletion is ordinary work', async () => {
  for (const edit of ['top-secret\n', null]) {
    const f = fixture();
    f.elsewhere('main', { 'shared.cfg': 'main\n' }, 'main tracks it');
    ignoring(f, 'shared.cfg\n'); work(f);
    assert.equal((await f.call('start')).outcome, 'moved');
    write(f.worktree, { 'shared.cfg': edit });
    const answer = await f.call('abort');
    assert.deepEqual([answer.new_work, answer.copies, answer.protected],
      edit ? [false, { folder: copiesOf(f), files: ['shared.cfg'] }, undefined] : [true, undefined, undefined], JSON.stringify(answer));
    assert.equal(held(f, answer.ref, 'shared.cfg'), edit ? 'main\n' : null);
    if (edit) assert.equal(copy(f, 'shared.cfg'), edit);
    assert.equal(disk(f, 'shared.cfg'), null);
    assert.deepEqual(restoredList(f), []);
  }
});

""" + text[text.index(end):]

text += r"""
// The new base gains `files`, which the old one ignores, and the lead merges it in during the switch.
const fetchMain = f => run(f.worktree, 'fetch', '-q', 'origin');
async function switched(rules, before) {
  const f = fixture(); ignoring(f, rules); work(f); before?.(f);
  f.start = f.head();
  const moved = await f.call('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  f.tip = moved.tip;
  return f;
}
async function gains(f, files, resolution) {
  f.elsewhere('main', files, 'main gains files');
  fetchMain(f);
  const merged = await gitOp(f, 'merge', ['origin/main']);
  assert.equal(merged.ok, !resolution, merged.stderr);
  if (resolution) {
    write(f.worktree, resolution);
    run(f.worktree, 'add', '-f', '--', ...Object.keys(resolution));
    run(f.worktree, 'commit', '-q', '--no-edit');
  }
  return f;
}
const ownCommit = (f, files, message = 'own file') => {
  write(f.worktree, files);
  run(f.worktree, 'add', '-f', '-A', '--', ...Object.keys(files));
  run(f.worktree, 'commit', '-q', '-m', message);
};
async function startsAgain(f, label) {
  const moved = await f.call('start', { operation: 'op2' });
  assert.equal(moved.outcome, 'moved', `${label}: ${JSON.stringify(moved)}`);
}
// Brings the kept work back every way, pushes what results, and reads what the remote holds.
async function sendsNothing(f, ref, label) {
  for (const [i, way] of [['cherry-pick', '-m', '1'], ...WAYS].entries()) {
    run(f.worktree, 'reset', '-q', '--hard', f.start);
    await gitOp(f, way[0], [...way.slice(1), ref]);
    if (way.includes('--squash')) spawnSync('git', ['-C', f.worktree, 'commit', '-q', '-m', 'squashed']);
    await gitOp(f, way[0], ['--abort']);
    await gitPush(f, ['origin', `HEAD:refs/heads/back-${i}`]);
    sentNothing(f, `${label} ${way.join(' ')}`);
  }
  run(f.worktree, 'reset', '-q', '--hard', f.start);
}
const MERGED = [['*.log\n', 'shared.log'], ['dist/\n', 'dist/app.js']];

test('a file the new base gained and the thread merged leaves with an abort, and the next switch or round starts', async () => {
  for (const [rules, name] of MERGED) {
    for (const next of ['switch', 'round']) {
      const label = `${name} ${next}`;
      const f = await gains(await switched(rules), { [name]: 'public\n' });
      const answer = await f.call('abort');
      assert.deepEqual([answer.outcome, answer.copies, answer.protected], ['aborted', undefined, undefined], `${label} ${JSON.stringify(answer)}`);
      assert.equal(disk(f, name), null, label);
      assert.equal(f.status(), '', label);
      assert.equal(f.head(), f.start, label);
      assert.deepEqual(restoredList(f), [], label);
      if (next === 'switch') await startsAgain(f, label);
      else await newRound(f, { bases: { primary: 'main' } });
      assert.equal(disk(f, name), 'public\n', label);
    }
  }
});

test('a file that a merge of another published branch brought leaves with an abort too', async () => {
  const f = await switched('*.log\n');
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/side');
  f.elsewhere('side', { 'shared.log': 'public\n' }, 'side gains it');
  fetchMain(f);
  assert.equal((await gitOp(f, 'merge', ['origin/side'])).ok, true);
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.copies, answer.protected], ['aborted', undefined, undefined], JSON.stringify(answer));
  assert.deepEqual([disk(f, 'shared.log'), f.status(), restoredList(f)], [null, '', []]);
});

const STAGED = 'top-secret staged\n';
const OVERWRITES = {
  disk: (f, name) => { write(f.worktree, { [name]: SECRET }); return { [name]: SECRET }; },
  staged: (f, name) => {
    write(f.worktree, { [name]: STAGED }); run(f.worktree, 'add', '--', name);
    write(f.worktree, { [name]: 'public\n' });
    return { [`${name}.staged`]: STAGED };
  },
  both: (f, name) => {
    write(f.worktree, { [name]: STAGED }); run(f.worktree, 'add', '--', name);
    write(f.worktree, { [name]: SECRET });
    return { [name]: SECRET, [`${name}.staged`]: STAGED };
  },
};
async function onlyCopied(f, name, expected, label) {
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.copies?.files, answer.copies?.in_checkout, answer.protected],
    ['aborted', Object.keys(expected), undefined, undefined], `${label} ${JSON.stringify(answer)}`);
  for (const [file, content] of Object.entries(expected)) assert.equal(copy(f, file), content, `${label} ${file}`);
  assert.equal(disk(f, name), null, label);
  assert.equal(f.status(), '', label);
  assert.deepEqual(restoredList(f), [], label);
  assert.equal(held(f, answer.ref, name), 'public\n', label);
  assert.doesNotMatch(run(f.repo, 'log', '-p', '-m', `${f.start}..${answer.ref}`), /top-secret/, label);
  return answer;
}

test('private text over a merged file, on disk or staged, is only in the copy', async () => {
  for (const [rules, name] of MERGED) {
    for (const [how, overwrite] of Object.entries(OVERWRITES)) {
      const label = `${name} ${how}`;
      const f = await gains(await switched(rules), { [name]: 'public\n' });
      const answer = await onlyCopied(f, name, overwrite(f, name), label);
      await sendsNothing(f, answer.ref, label);
      await startsAgain(f, label);
    }
  }
});

test('private text over a file the new base tracked from the start is only in the copy, and the other work comes back', async () => {
  for (const [how, overwrite] of Object.entries(OVERWRITES)) {
    const f = await switched('*.log\n', g => g.elsewhere('main', { 'shared.log': 'public\n' }, 'main tracks it'));
    write(f.worktree, { 'new.txt': 'new\n' });
    const answer = await onlyCopied(f, 'shared.log', overwrite(f, 'shared.log'), how);
    assert.equal(answer.new_work, true, how);
    assert.equal(show(f, `${answer.ref}:new.txt`), 'new', how);
    await startsAgain(f, how);
  }
});

// The thread commits a file at a path where the new base has one too.
const COMMITTED = {
  'merged before': async f => {
    await gains(f, { 'shared.log': 'public\n' });
    run(f.worktree, 'rm', '-q', 'shared.log');
    run(f.worktree, 'commit', '-q', '-m', 'takes it away');
    ownCommit(f, { 'shared.log': SECRET });
  },
  'merged after': async f => {
    ownCommit(f, { 'shared.log': SECRET });
    await gains(f, { 'shared.log': 'public\n' }, { 'shared.log': SECRET });
  },
  'not merged': async f => {
    ownCommit(f, { 'shared.log': SECRET });
    f.elsewhere('main', { 'shared.log': 'public\n' }, 'main gains it');
  },
};

test('a file the thread committed where the new base has one is named, not brought back, and lost by no abort', async () => {
  for (const [how, make] of Object.entries(COMMITTED)) {
    const f = await switched('*.log\n');
    await make(f);
    const merged = how !== 'not merged';
    const answer = await f.call('abort');
    assert.deepEqual([answer.outcome, answer.protected, answer.copies?.files], ['aborted', ['shared.log'], merged ? ['shared.log'] : undefined], `${how} ${JSON.stringify(answer)}`);
    assert.deepEqual(restoredList(f), ['shared.log'], how);
    assert.equal(merged ? copy(f, 'shared.log') : disk(f, 'shared.log'), SECRET, how);
    if (merged) assert.equal(disk(f, 'shared.log'), null, how);
    assert.equal(f.status(), '', how);
    for (const args of [[answer.ref], ['--squash', answer.ref]]) {
      const refused = await gitOp(f, 'merge', args);
      assert.equal(refused.ok, false, how);
      assert.match(refused.stderr, /^these commits add shared\.log /, how);
    }
    await pushesByGit(f, ['origin', `HEAD:refs/heads/${BRANCH}`]);
    sentNothing(f, how);
    if (merged) await startsAgain(f, how);
    else {
      const next = await f.call('start', { operation: 'op2' });
      assert.deepEqual([next.outcome, next.code], ['refused', 'replay_failed'], JSON.stringify(next));
      assert.match(next.reason, /shared\.log/);
    }
  }
});

test('a private file in the ignored folder stays beside a file the merge brought there, which leaves', async () => {
  for (const when of ['before the switch', 'during the switch']) {
    const early = when === 'before the switch';
    const f = await switched('dist/\n', early ? g => write(g.worktree, { 'dist/old': SECRET }) : undefined);
    const mine = early ? 'dist/old' : 'dist/new';
    await gains(f, { 'dist/app.js': 'public\n' });
    write(f.worktree, { [mine]: SECRET });
    const answer = await f.call('abort');
    assert.deepEqual([answer.outcome, answer.copies?.files, answer.protected], ['aborted', early ? undefined : [mine], undefined], `${when} ${JSON.stringify(answer)}`);
    assert.deepEqual([disk(f, mine), disk(f, 'dist/app.js'), f.status()], [SECRET, null, ''], when);
    assert.ok(restoredList(f).includes('dist/'), when);
    await startsAgain(f, when);
    assert.equal(disk(f, 'dist/app.js'), 'public\n', when);
    write(f.worktree, { 'beside.txt': 'beside\n' });
    const result = await commitPaths(f, ['.']);
    assert.equal(result.ok, true, result.stderr);
    assert.ok(result.stdout.includes(`${LEFT_OUT}${mine}`), result.stdout);
    assert.deepEqual(changed(f), ['beside.txt'], when);
  }
});

test('a merge of the new base left stopped on conflicts takes its files with an abort, and copies none of them', async () => {
  const f = await switched('dist/\n');
  commit(f.worktree, { 'a.txt': 'one\nthread\nthree\n' }, 'thread edits two');
  f.elsewhere('main', { 'a.txt': 'one\nmain\nthree\n', 'dist/app.js': 'public\n' }, 'main gains files');
  fetchMain(f);
  assert.equal((await gitOp(f, 'merge', ['origin/main'])).ok, false);
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.copies, answer.protected], ['aborted', undefined, undefined], JSON.stringify(answer));
  assert.deepEqual([disk(f, 'dist/app.js'), f.status()], [null, '']);
  await startsAgain(f, 'stopped merge');
});

test('an edit of a merged file committed during the switch stays in the kept commit', async () => {
  const f = await gains(await switched('*.log\n'), { 'shared.log': 'public\n' });
  ownCommit(f, { 'shared.log': 'edited\n' }, 'edit it');
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.new_work, answer.copies, answer.protected], ['aborted', true, undefined, undefined], JSON.stringify(answer));
  assert.equal(show(f, `${answer.ref}:shared.log`), 'edited');
  assert.deepEqual([disk(f, 'shared.log'), f.status()], [null, '']);
});

test('an abort with merged and private files stopped at any saved step or after any command ends the same way', async () => {
  const prepared = async () => {
    const f = await switched('*.log\ndist/\n', g => write(g.worktree, { 'dist/old': SECRET }));
    ownCommit(f, { 'both.log': SECRET });
    await gains(f, { 'shared.log': 'public\n', 'edited.log': 'public\n', 'both.log': 'public\n', 'dist/app.js': 'public\n' }, { 'both.log': SECRET });
    write(f.worktree, { 'edited.log': SECRET, 'dist/new': SECRET });
    return f;
  };
  const check = async (f, answer, label) => {
    assert.deepEqual([answer.outcome, answer.copies?.files, answer.copies?.in_checkout, answer.protected],
      ['aborted', ['both.log', 'edited.log'], undefined, ['both.log']], `${label} ${JSON.stringify(answer)}`);
    assert.deepEqual(restoredList(f), ['both.log', 'dist/', 'dist/new', 'dist/old'], label);
    assert.deepEqual(['both.log', 'edited.log'].map(name => copy(f, name)), [SECRET, SECRET], label);
    assert.deepEqual(['dist/old', 'dist/new', 'both.log', 'edited.log', 'shared.log', 'dist/app.js'].map(name => disk(f, name)),
      [SECRET, SECRET, null, null, null, null], label);
    assert.deepEqual([f.head(), f.status()], [f.start, ''], label);
    await startsAgain(f, label);
  };
  for (const step of ['copied', 'restoring', 'aborted']) {
    const f = await prepared();
    await assert.rejects(f.call('abort', {}, { fault: at => { if (at === step) throw new Error('killed'); } }), /killed/);
    f.reboot();
    await check(f, await f.call('abort'), step);
  }
  for (let n = 1; ; n++) {
    const f = await prepared();
    let calls = 0, killed = false;
    const counting = async (...args) => {
      if (killed) throw new Error('killed');
      const result = await commandAsync(...args);
      if (++calls === n) { killed = true; throw new Error('killed'); }
      return result;
    };
    let answer = await f.call('abort', {}, { commandAsync: counting }).catch(() => null);
    if (killed) { f.reboot(); answer = await f.call('abort'); }
    await check(f, answer, `kill ${n}`);
    if (!killed) break;
  }
});

test('an abort finishes with more files to keep than a command line can name', async () => {
  const f = await switched('*.o\n');
  const folder = Array.from({ length: 8 }, (_, i) => String(i).repeat(240)).join('/');
  // Enough that the names alone pass the system's limit for one command.
  const limit = Number(execFileSync('getconf', ['ARG_MAX'], { encoding: 'utf8' }));
  const count = Math.ceil(limit / (folder.length + 8)) + 50;
  fs.mkdirSync(path.join(f.worktree, folder), { recursive: true });
  const files = Array.from({ length: count }, (_, i) => `${folder}/${i}.o`);
  for (const name of files) fs.writeFileSync(path.join(f.worktree, name), 'object\n');
  run(f.worktree, 'add', '-A');
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.copies?.files.length], ['aborted', count], String(answer.reason));
  assert.ok(files.every(name => fs.existsSync(path.join(f.worktree, name))));
  assert.equal(f.status(), '');
});

test('files with names that patterns and lists could misread stay on disk, also where the new base takes them in again', async () => {
  const odd = ['p_a b', 'p_end ', '#p_hash', '!p_bang', 'p_[x]', 'p_a\\b', 'p_li\nne'];
  const early = Object.fromEntries(odd.map(name => [name, `early ${SECRET}`]));
  const late = Object.fromEntries(odd.map(name => [`sub/${name}`, `late ${SECRET}`]));
  for (const again of [false, true]) {
    const f = await switched('*p_*\n', g => {
      if (again) g.elsewhere('main', { '.gitignore': '!*p_*\n' }, 'main takes them in');
      write(g.worktree, early);
    });
    write(f.worktree, late);
    const answer = await f.call('abort');
    assert.equal(answer.outcome, 'aborted', JSON.stringify(answer));
    onDisk(f, { ...early, ...late });
    assert.equal(f.status(), '', String(again));
  }
});
"""
file.write_text(text)
