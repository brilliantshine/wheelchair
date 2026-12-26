#!/usr/bin/env python3
# R20 test changes, run by R20-apply.py. Every old text must occur exactly once.
FILES = {}


def sub(file, old, new):
    if file not in FILES:
        with open(file, encoding='utf-8') as handle:
            FILES[file] = handle.read()
    count = FILES[file].count(old)
    assert count == 1, f'{file}: {count} of {old[:90]!r}'
    FILES[file] = FILES[file].replace(old, new)


def append(file, text):
    if file not in FILES:
        with open(file, encoding='utf-8') as handle:
            FILES[file] = handle.read()
    FILES[file] += text


MACHINE = 'machine/test/base-switch.test.js'

# --- Tests that stated the earlier behaviour ---
# A file the old tip tracks, rewritten where the new base ignores it, is now only in the copy.
sub(MACHINE, r"""cont: { disk: 'rewritten\n', tip: null }, abort: { disk: 'dev\n', after: 'rewritten\n', parent: null }""",
    r"""cont: { disk: 'rewritten\n', tip: null }, abort: { disk: 'dev\n', after: null, parent: null }""")
sub(MACHINE, r"""['quiet', false], ['overwritten', true]]""", r"""['quiet', false], ['overwritten', false]]""")
# A new file only the old base ignores, added by force, stays on disk and out of the backup.
sub(MACHINE, r"""test('an abort counts a change that is only staged, and keeps a new ignored file added by force', async () => {""",
    r"""test('an abort counts a change that is only staged, and leaves a new ignored file added by force on disk, out of the backup', async () => {""")
sub(MACHINE, r"""  const answer = await f.call('abort');
  assert.equal(answer.new_work, true);
  assert.equal(show(f, `${answer.ref}:x.log`), 'forced');
""", r"""  const answer = await f.call('abort');
  assert.deepEqual([answer.new_work, answer.copies.in_checkout, disk(f, 'x.log'), f.status()], [false, ['x.log'], 'forced\n', '']);
  assert.equal(held(f, answer.ref, 'x.log'), null);
""")
# The copies say which files the checkout still holds.
sub(MACHINE, r"""  assert.deepEqual([answer.outcome, answer.copies], ['contained', { folder: copiesOf(f), files: ['.env'] }], JSON.stringify(answer));""",
    r"""  assert.deepEqual([answer.outcome, answer.copies], ['contained', { folder: copiesOf(f), files: ['.env'], in_checkout: ['.env'] }], JSON.stringify(answer));
  assert.equal(disk(f, '.env'), PRIVATE, 'also where the new base takes it in again');""")
sub(MACHINE, r"""['refused', 'replay_failed', { folder: copiesOf(f), files: ['.env'] }]""",
    r"""['refused', 'replay_failed', { folder: copiesOf(f), files: ['.env'], in_checkout: ['.env'] }]""")

append(MACHINE, r"""
// Files that only the old base ignores, written during the switch.
const SECRET = 'top-secret\n';
const RULES = '.env\n*.log\n';
const both = { '.env': SECRET, 'conf/run.log': SECRET };
async function during(files = both, rules = RULES, before) {
  const f = fixture(); ignoring(f, rules); work(f); before?.(f);
  f.start = f.head();
  const moved = await f.call('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  f.tip = moved.tip;
  write(f.worktree, files);
  return f;
}
const restoredList = f => [...records(f).primary.restored].sort();
// The remote's whole history and its commit messages.
const sentNothing = (f, label) => assert.doesNotMatch(run(f.bare, 'log', '--all', '-p', '-m', '--format=%B'), /top-secret/, label);
const WAYS = [['cherry-pick'], ['merge', '--no-edit', '--no-ff'], ['merge', '--squash']];
// Brings `what` back onto the old branch in one way, commits and pushes, then starts over.
async function bringBack(f, way, ref, range = ref) {
  const label = way.join(' ');
  run(f.worktree, 'reset', '-q', '--hard', f.start);
  const result = await gitOp(f, way[0], [...way.slice(1), way[0] === 'cherry-pick' ? range : ref]);
  assert.equal(result.ok, true, `${label}: ${result.stderr}`);
  if (way.includes('--squash')) run(f.worktree, 'commit', '-q', '--allow-empty', '-m', 'squashed');
  const branch = `back-${way.join('').replace(/-/g, '')}`;
  await pushesByGit(f, ['origin', `HEAD:refs/heads/${branch}`]);
  return branch;
}

test('a new file only the old base ignores stays on disk, is copied and named, and reaches no commit', async () => {
  const f = await during();
  const answer = await f.call('abort');
  const names = ['.env', 'conf/run.log'];
  assert.deepEqual(answer, { outcome: 'aborted', new_work: false, ref: `refs/wheelchair/base-switch/${ID}/op1/after`,
    copies: { folder: copiesOf(f), files: names, in_checkout: names } });
  onDisk(f, both);
  assert.deepEqual(names.map(name => copy(f, name)), [SECRET, SECRET]);
  assert.equal(f.status(), '');
  assert.deepEqual(restoredList(f), names);
  // Nothing was new but these files, so the ref is the switched tip and holds nothing to bring back.
  assert.equal(run(f.repo, 'rev-parse', answer.ref), f.tip);
  for (const way of WAYS) {
    run(f.worktree, 'reset', '-q', '--hard', f.start);
    spawnSync('git', ['-C', f.worktree, ...way, answer.ref]);
    if (way.includes('--squash')) run(f.worktree, 'commit', '-q', '--allow-empty', '-m', 'squashed');
    spawnSync('git', ['-C', f.worktree, 'cherry-pick', '--abort']);
    await pushesByGit(f, ['origin', `HEAD:refs/heads/back-${WAYS.indexOf(way)}`]);
    sentNothing(f, way.join(' '));
  }
  run(f.worktree, 'reset', '-q', '--hard', f.start);
  assert.equal((await f.call('start', { operation: 'op2' })).outcome, 'moved');
  assert.deepEqual(await f.call('push', { operation: 'op2', commit: f.head() }), { outcome: 'pushed' });
  sentNothing(f);
  onDisk(f, both);
});

test('the other work of such a switch comes back by pick, merge and squash merge and is pushed without the private file', async () => {
  const f = await during();
  write(f.worktree, { 'committed.txt': 'committed\n' });
  assert.deepEqual(await committed(f, ['committed.txt']), ['committed.txt']);
  write(f.worktree, { 'new.txt': 'new\n', 'a.txt': 'edited\n' });
  const answer = await f.call('abort');
  assert.deepEqual([answer.new_work, answer.protected, answer.copies.in_checkout], [true, undefined, ['.env', 'conf/run.log']], JSON.stringify(answer));
  for (const way of WAYS) {
    const branch = await bringBack(f, way, answer.ref, `${f.tip}..${answer.ref}`);
    assert.deepEqual(['committed.txt', 'new.txt', 'a.txt'].map(name => run(f.bare, 'show', `${branch}:${name}`)), ['committed', 'new', 'edited'], way.join(' '));
    sentNothing(f, way.join(' '));
  }
  onDisk(f, both);
});

test('a private file staged by hand or committed during the switch stays on disk, and its commit is not brought back', async () => {
  const f = await during({ '.env': SECRET });
  run(f.worktree, 'add', '-f', '.env');
  run(f.worktree, 'commit', '-q', '-m', 'raw');
  write(f.worktree, { 'conf/run.log': SECRET });
  run(f.worktree, 'add', '-f', 'conf/run.log');
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.protected, answer.copies.files, answer.copies.in_checkout], ['aborted', ['.env'], ['conf/run.log'], ['conf/run.log']], JSON.stringify(answer));
  onDisk(f, both);
  assert.equal(f.status(), '');
  assert.equal(held(f, answer.ref, 'conf/run.log'), null);
  const refused = await gitOp(f, 'cherry-pick', [answer.ref]);
  assert.equal(refused.ok, false);
  assert.match(refused.stderr, /^these commits add \.env /);
  await pushesByGit(f, ['origin', `HEAD:refs/heads/${BRANCH}`]);
  sentNothing(f);
});

test('the old rules are read by git: nested files, a whole folder, and names with a space or a newline', async () => {
  const files = { 'sub/k.txt': SECRET, 'build/one': SECRET, 'build/deep/two': SECRET, 'sp ace.env': SECRET, 'new\nline.env': SECRET };
  const f = await during(files, '*.env\nbuild/\n', g => {
    g.elsewhere('dev', { 'sub/.gitignore': 'k.txt\n' }, 'a nested rule');
    run(g.worktree, 'fetch', '-q', 'origin');
    run(g.worktree, 'merge', '-q', '--no-edit', 'origin/dev');
  });
  write(f.worktree, { 'plain/k.txt': 'ordinary\n' });
  const answer = await f.call('abort');
  assert.deepEqual([answer.new_work, [...answer.copies.in_checkout].sort()], [true, Object.keys(files).sort()], JSON.stringify(answer));
  onDisk(f, files);
  assert.equal(f.status(), '');
  assert.deepEqual(restoredList(f), ['build/', 'new\nline.env', 'sp ace.env', 'sub/k.txt']);
  assert.equal(held(f, answer.ref, 'plain/k.txt'), 'ordinary\n\n'.slice(0, -1));
  for (const name of Object.keys(files)) assert.equal(held(f, answer.ref, name), null, name);
});

test('a path the new base tracks and the old one ignores is an ordinary file', async () => {
  const f = fixture();
  f.elsewhere('main', { 'shared.cfg': 'main\n' }, 'main tracks it');
  ignoring(f, 'shared.cfg\n'); work(f);
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { 'shared.cfg': 'edited\n' });
  const answer = await f.call('abort');
  assert.deepEqual([answer.new_work, answer.copies, answer.protected], [true, undefined, undefined], JSON.stringify(answer));
  assert.equal(show(f, `${answer.ref}:shared.cfg`), 'edited');
  assert.deepEqual(restoredList(f), []);
});

test('a switch that ends contained after conflicts, or is undone during them or for one repository, keeps private files out too', async () => {
  for (const how of ['contained', 'conflicts', 'member']) {
    let f, extra = {};
    if (how === 'member') {
      f = twoMembers().f; extra = { alias: 'a', project: 'multi:group' };
      ignoring(f, RULES); work(f);
    } else {
      f = fixture(); ignoring(f, RULES); conflicting(f);
    }
    f.start = f.head();
    assert.equal((await f.call('start', extra)).outcome, how === 'member' ? 'moved' : 'conflicts', how);
    write(f.worktree, both);
    if (how === 'contained') write(f.worktree, { 'a.txt': 'one\nmain\nthree\n' });
    const answer = await f.call(how === 'contained' ? 'continue' : 'abort', extra);
    assert.equal(answer.outcome, how === 'contained' ? 'contained' : 'aborted', JSON.stringify(answer));
    assert.deepEqual(answer.copies.in_checkout, ['.env', 'conf/run.log'], how);
    onDisk(f, both);
    assert.equal(f.head(), f.start, how);
    assert.equal(f.status(), '', how);
    for (const name of Object.keys(both)) assert.equal(held(f, answer.ref, name), null, `${how} ${name}`);
  }
});

test('an abort with private files stopped at any saved step or after any command ends with the same list and answer', async () => {
  const check = async (f, answer, label) => {
    assert.deepEqual([answer.outcome, answer.copies.files, answer.copies.in_checkout], ['aborted', ['.env', 'conf/run.log'], ['.env', 'conf/run.log']], label);
    assert.deepEqual(restoredList(f), ['.env', 'conf/run.log'], label);
    onDisk(f, both);
    assert.equal(f.status(), '', label);
    assert.equal(show(f, `${answer.ref}:new.txt`), 'new', label);
  };
  const prepared = async () => {
    const f = await during({ ...both, 'new.txt': 'new\n' });
    run(f.worktree, 'add', '-f', '.env');
    return f;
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
    // A read that failed refuses with nothing changed; a repeat starts over.
    if (killed) { f.reboot(); answer = await f.call('abort'); }
    await check(f, answer, `kill ${n}`);
    if (!killed) break;
  }
});

test('old rules that cannot be read, or a copy that cannot be written, refuse the abort with nothing changed', async () => {
  for (const how of ['rules', 'copy']) {
    const f = await during();
    if (how === 'copy') write(f.stateDir, { [`base-switches/copies/${ID}/op1/primary/conf`]: 'in the way\n' });
    const failing = async (program, args, options) => args.includes('check-ignore')
      ? { ok: false, status: 128, stdout: '', stderr: 'fatal: broken' } : commandAsync(program, args, options);
    const before = [stateOf(f.worktree), refsOf(f.repo)];
    const answer = await f.call('abort', {}, how === 'rules' ? { commandAsync: failing } : {});
    assert.deepEqual([answer.outcome, answer.code], ['refused', how === 'rules' ? 'check_failed' : 'copy_failed'], JSON.stringify(answer));
    assert.match(answer.reason, /nothing was changed/);
    assert.deepEqual([stateOf(f.worktree), refsOf(f.repo)], before, how);
    onDisk(f, both);
  }
});

// `dev` tracks `conf/local.json`, which `main` ignores.
async function ignoredByNew() {
  const f = fixture();
  f.elsewhere('dev', { 'conf/local.json': 'shared\n' }, 'dev tracks a setting');
  run(f.worktree, 'fetch', '-q', 'origin');
  run(f.worktree, 'merge', '-q', '--ff-only', 'origin/dev');
  f.elsewhere('main', { '.gitignore': 'conf/local.json\n' }, 'main ignores it');
  work(f);
  f.start = f.head();
  assert.equal((await f.call('start')).outcome, 'moved');
  return f;
}

test('private contents at a path the old branch tracks and the new base ignores are only in the copy', async () => {
  const f = await ignoredByNew();
  write(f.worktree, { 'conf/local.json': SECRET });
  const answer = await f.call('abort');
  assert.deepEqual([answer.new_work, answer.copies], [false, { folder: copiesOf(f), files: ['conf/local.json'] }], JSON.stringify(answer));
  assert.equal(copy(f, 'conf/local.json'), SECRET);
  assert.equal(disk(f, 'conf/local.json'), 'shared\n');
  assert.equal(held(f, answer.ref, 'conf/local.json'), null);
  spawnSync('git', ['-C', f.worktree, 'cherry-pick', '-X', 'theirs', answer.ref]);
  spawnSync('git', ['-C', f.worktree, 'cherry-pick', '--abort']);
  await pushesByGit(f, ['origin', `HEAD:refs/heads/${BRANCH}`]);
  sentNothing(f);
  write(f.worktree, { 'conf/local.json': 'edited\n' });
  assert.deepEqual(await committed(f, ['conf/local.json']), ['conf/local.json']);
  await pushesByGit(f);
  assert.equal(run(f.bare, 'show', `${BRANCH}:conf/local.json`), 'edited');

  const g = await ignoredByNew();
  write(g.worktree, { 'conf/local.json': 'shared\n' });
  assert.equal((await g.call('abort')).copies, undefined);
});

test('a path the old branch tracks that the new base does not ignore, or that is in the index, stays in the backup', async () => {
  const f = fixture(); work(f);
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { 'dev-only.txt': 'rewritten\n' });
  const answer = await f.call('abort');
  assert.deepEqual([answer.copies, show(f, `${answer.ref}:dev-only.txt`)], [undefined, 'rewritten']);

  const g = fixture();
  g.elsewhere('main', { '.gitignore': 'a.txt\n' }, 'main ignores a tracked file');
  conflicting(g);
  assert.equal((await g.call('start')).outcome, 'conflicts');
  const left = await g.call('abort');
  assert.equal(left.copies, undefined);
  assert.match(show(g, `${left.ref}:a.txt`), /^<<<<<<< /m);
});

// `dev` ignores `out/` as a whole and tracks `out/.gitkeep`; the thread has moved to `main`, which lacks both.
async function wholeFolder(how = 'switch', files = {}, rules = 'out/\n', before) {
  const f = fixture();
  f.elsewhere('dev', { 'out/.gitkeep': '' }, 'keeps the folder');
  ignoring(f, rules); work(f); before?.(f);
  write(f.worktree, files);
  if (how === 'round') { await newRound(f, { bases: { primary: 'main' } }); f.on = NEXT; }
  else {
    const moved = await f.call('start');
    assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
    await f.call('clear');
    f.on = BRANCH;
  }
  return f;
}
const newIn = { 'out/new': SECRET, 'out/deep/new': SECRET };
// A folder commit takes the other work only, and names what it left.
async function leavesOut(f, label) {
  write(f.worktree, { ...newIn, 'beside.txt': `${label}\n` });
  const result = await commitPaths(f, ['.']);
  assert.equal(result.ok, true, `${label}: ${result.stderr}`);
  assert.ok(result.stdout.includes(`${LEFT_OUT}out/deep/new, out/new. ${TAIL}`), `${label}: ${result.stdout}`);
  assert.deepEqual(changed(f), ['beside.txt'], label);
}

test('a folder the old base ignores as a whole protects new files in it, after a switch or a round', async () => {
  for (const how of ['switch', 'round']) {
    for (const files of [{}, { 'out/old': SECRET }]) {
      const label = `${how} ${Object.keys(files)}`;
      const f = await wholeFolder(how, files);
      assert.deepEqual([records(f).primary.ignored, records(f).primary.except], [['out/'], ['out/.gitkeep']], label);
      await leavesOut(f, label);
      const named = await commitPaths(f, ['out/new']);
      assert.equal(named.ok, false, label);
      assert.match(named.stderr, /^out\/new was ignored before the thread moved/, label);
      await pushesByGit(f, ['origin', f.on]);
      sentNothing(f, label);
      onDisk(f, { ...newIn, ...files });
    }
  }
});

test('a file the old tip tracks in such a folder is edited, deleted, carried along and pushed like any other', async () => {
  for (const conflict of [false, true]) {
    const f = fixture();
    f.elsewhere('dev', { 'out/.gitkeep': '' }, 'keeps the folder');
    ignoring(f, 'out/\n');
    write(f.worktree, { 'out/a/mine': 'mine\n', ...(conflict ? { 'out/.gitkeep': 'thread\n' } : {}) });
    run(f.worktree, 'add', '-f', '--', 'out/a/mine', 'out/.gitkeep');
    run(f.worktree, 'commit', '-q', '-m', 'thread tracks files there');
    let moved = await f.call('start');
    if (conflict) {
      assert.equal(moved.outcome, 'conflicts', JSON.stringify(moved));
      moved = await f.call('continue');
    }
    assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
    assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
    await f.call('clear');
    write(f.worktree, { 'out/a/mine': 'edited\n' });
    assert.deepEqual(await committed(f, ['.']), ['out/a/mine']);
    write(f.worktree, { 'out/a/mine': null });
    assert.deepEqual(await committed(f, ['out/a/mine']), ['out/a/mine']);
    // Written again it is untracked, and a folder commit still takes it.
    write(f.worktree, { 'out/a/mine': 'again\n', 'out/a/other': SECRET });
    assert.deepEqual(await committed(f, ['.']), ['out/a/mine']);
    await pushesByGit(f);
    assert.equal(run(f.bare, 'show', `${BRANCH}:out/a/mine`), 'again');
    sentNothing(f);
  }
});

test('a folder no rule names stays listed file by file', async () => {
  const f = await wholeFolder('switch', { 'out/old': 'old\n', 'conf/x.log': 'log\n' }, 'out/*\n!out/.gitkeep\nconf/*.log\n',
    g => write(g.worktree, {}));
  assert.deepEqual([ignoredList(f), records(f).primary.except], [['conf/x.log', 'out/old'], []]);
});

test('the folder and its tracked files carry through a second switch, an abort, a round and Archive', async () => {
  const f = quiet(await wholeFolder('switch', {}, 'out/\n', g => {
    write(g.worktree, { 'out/mine': 'mine\n' });
    run(g.worktree, 'add', '-f', 'out/mine');
    run(g.worktree, 'commit', '-q', '-m', 'thread tracks a file there');
  }));
  branchesAfter(f);
  const next = { operation: 'op2', from_base: 'main', to_base: 'rel' };
  assert.equal((await f.call('start', next)).outcome, 'moved');
  await leavesOut(f, 'second switch');
  for (const name of Object.keys(newIn)) fs.rmSync(path.join(f.worktree, name));
  assert.equal((await f.call('abort', next)).outcome, 'aborted');
  await leavesOut(f, 'abort');
  await newRound(f);
  write(f.worktree, { 'out/mine': 'edited\n' });
  assert.deepEqual(await committed(f, ['.']), ['out/mine']);
  assert.deepEqual(records(f).primary.except.sort(), ['out/mine']);
  write(f.worktree, { 'out/mine': 'again\n' });
  const tip = f.head();
  const answer = await f.m.archive(ID);
  assert.deepEqual(filesOf(f, tip, run(f.repo, 'rev-parse', NEXT)), ['out/mine']);
  assert.deepEqual(answer.copies.map(entry => entry.files).flat().sort(), ['out/deep/new', 'out/new']);
});

test('where both bases ignore the same files a switch, an abort and a folder commit answer as before', async () => {
  const f = fixture();
  f.elsewhere('main', { '.gitignore': RULES }, 'main has the same rules');
  ignoring(f, RULES); work(f);
  write(f.worktree, both);
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { 'late.log': SECRET });
  const answer = await f.call('abort');
  assert.deepEqual(answer, { outcome: 'aborted', new_work: false, ref: `refs/wheelchair/base-switch/${ID}/op1/after` });
  write(f.worktree, { 'new.txt': 'new\n' });
  const result = await commitPaths(f, ['.']);
  assert.equal(result.ok, true, result.stderr);
  assert.doesNotMatch(result.stdout, /Left out/);
  assert.deepEqual(changed(f), ['new.txt']);
  onDisk(f, { ...both, 'late.log': SECRET });
});
""")

VIEWER = 'viewer/test/app-base-switch.test.js'
sub(VIEWER, r"""': .env. They are now only there, not in the checkout: tell the user, and never commit them.'""",
    r"""': .env. Tell the user where the copies are, and never commit these files.'""") if False else None
sub(VIEWER, r"""  assert.ok(result.message.includes(': .env. They are now only there, not in the checkout: tell the user, and never commit them.'), result.message);
""", r"""  assert.ok(result.message.includes('. Still in the checkout, and also copied there: .env. Tell the user where the copies are, and never commit these files.'), result.message);
  assert.doesNotMatch(result.message, /Now only there/);
""")
append(VIEWER, r"""
test('an abort tells files still in the checkout from those only in the copy, alone and together', { timeout: 90000 }, async t => {
  const f = await world(t, { ignore: '.env\n*.key\n' });
  // `dev` tracks `conf.json`, which `main` ignores.
  const dir = path.join(f.root, 'two-kinds');
  execFileSync('git', ['clone', '-q', path.join(f.root, 'origin.git'), dir], { stdio: 'ignore' });
  gitIn(dir, 'config', 'user.name', 'Test'); gitIn(dir, 'config', 'user.email', 'test@example.test');
  for (const [branch, name, content] of [['dev', 'conf.json', 'shared\n'], ['main', '.gitignore', 'conf.json\n']]) {
    gitIn(dir, 'checkout', '-q', '-B', branch, `origin/${branch}`);
    fs.writeFileSync(path.join(dir, name), content);
    gitIn(dir, 'add', '-f', name); gitIn(dir, 'commit', '-qm', `${branch} ${name}`); gitIn(dir, 'push', '-q', 'origin', branch);
  }
  f.git('fetch', '-q', 'origin');
  f.git('merge', '-q', '--ff-only', 'origin/dev');
  const put = (name, content) => fs.writeFileSync(path.join(f.members.main, name), content);
  assert.equal((await f.to('main')).outcome, 'moved');
  put('conf.json', 'private\n');
  const only = await f.abort();
  assert.ok(only.message.includes('. Now only there, not in the checkout: conf.json. Tell the user'), only.message);
  assert.doesNotMatch(only.message, /Still in the checkout/);

  assert.equal((await f.to('main')).outcome, 'moved');
  put('.env', 'secret\n');
  f.git('add', '-f', '.env');
  f.git('commit', '-qm', 'raw');
  put('a.key', 'secret\n');
  put('conf.json', 'private two\n');
  const all = await f.abort();
  assert.match(all.message, /Still in the checkout, and also copied there: a\.key\. Now only there, not in the checkout: conf\.json\./);
  assert.match(all.message, /The commits kept at [^ ]+ add \.env, /);
  assert.doesNotMatch(all.message, /Bring that work back from there/);
});
""")

sub('viewer/test/protocol-rules.test.js', r"""test('thread base rules name command syntax and define the base once', () => {""", r"""test('the switch rules say what an undone switch does with private files and whole folders', () => {
  const text = file => require('node:fs').readFileSync(require('node:path').join(__dirname, '../..', file), 'utf8').replace(/\s+/g, ' ');
  for (const part of ['copies private files written during the switch outside git and names them: those still in the checkout, and those now only in the copy',
    'bring the other work back from the ref the answer names', 'a new file there is left out of a folder commit and named']) assert.ok(text('protocol/app/lead.md').includes(part), part);
  for (const part of ['`copies.in_checkout`', '`check_failed`', 'A folder a rule names is one entry also when it holds tracked files']) assert.ok(text('machine/API.md').includes(part), part);
  for (const part of ['Private files written during the switch are not put in the backup', 'also stays in the checkout', 'is left out of commits and named']) assert.ok(text('docs/guide/threads.md').includes(part), part);
});

test('thread base rules name command syntax and define the base once', () => {""")

for name, text in FILES.items():
    with open(name, 'w', encoding='utf-8') as handle:
        handle.write(text)
