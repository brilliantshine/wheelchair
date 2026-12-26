"""R16 tests, run by R16-apply.py, which hands in `sub`."""
import pathlib

T = 'machine/test/base-switch.test.js'

# Tests that pushed forms now refused, or committed private files with `add -A` by accident.
sub(T, r"""    const before = commit(f.worktree, { 'a.txt': 'one\nthread\nthree\n' }, 'thread edits two');
    f.elsewhere('rel', { 'a.txt': 'one\nrel\nthree\n' }, 'rel edits two');
    assert.equal((await f.next('start')).outcome, 'conflicts', end);
""", r"""    // Committed alone: a raw `add -A` would take the private files, which now refuses the switch.
    write(f.worktree, { 'a.txt': 'one\nthread\nthree\n' });
    await committed(f, ['a.txt']);
    const before = f.head();
    f.elsewhere('rel', { 'a.txt': 'one\nrel\nthree\n' }, 'rel edits two');
    assert.equal((await f.next('start')).outcome, 'conflicts', end);
""")
sub(T, r"""  await refuses(['origin', 'side:other']);
  await refuses(['origin', '+refs/heads/side']);
  await refuses(['--all', 'origin']);
""", r"""  for (const args of [['origin', 'side:other'], ['origin', '+refs/heads/side'], ['--all', 'origin']]) await refusedWhole(f, 'push', args, oneForm());
""")
sub(T, r"""      if (later === 'a second switch') await goes(f, 'push', ['--force', 'origin', branch]);
""", r"""      // The switch rewrote the branch, and a forced push is not one of the allowed forms.
      if (later === 'a second switch') await goes(f, 'push', ['origin', 'HEAD:refs/heads/after-switch']);
""")
sub(T, r"""test('an abort backup holding a private file is refused by push --mirror and by name', async () => {""",
    r"""test('an abort backup holds no private file, and neither push --mirror nor a push of it by name is allowed', async () => {""")
sub(T, r"""  assert.equal(run(f.repo, 'show', `${after}:.env`), 'private');
  const expected = refusalOf(`.env (commit ${shortOf(f.worktree, after)})`, 'was', another('.env'));
  await refusedWhole(f, 'push', ['--mirror', 'origin'], expected);
  await refusedWhole(f, 'push', ['origin', `${after}:refs/heads/backup`], expected);
""", r"""  assert.equal(run(f.repo, 'log', '--all', '--format=%h', '-Sprivate'), '');
  await refusedWhole(f, 'push', ['--mirror', 'origin'], oneForm());
  await refusedWhole(f, 'push', ['origin', `${after}:refs/heads/backup`], oneForm());
""")
sub(T, r"""test('push --mirror with no listed file in any unpublished commit goes through', async () => {
  const f = await settled();
  publish(f, { 'out/x': 'shared\n' }, 'shared');
  await pushesByGit(f, ['--mirror', '--dry-run', 'origin']);
});""", r"""test('push --mirror is refused also with no listed file in any unpublished commit', async () => {
  const f = await settled();
  publish(f, { 'out/x': 'shared\n' }, 'shared');
  await refusedWhole(f, 'push', ['--mirror', '--dry-run', 'origin'], oneForm());
});""")

path = pathlib.Path(T)
path.write_text(path.read_text() + r"""
// The one push allowed with files protected.
const oneForm = (branch = BRANCH, member = '') => `files ignored before the thread moved to another base are protected here, so the only push allowed is \`wc.js git push -u origin HEAD:${branch}${member}\`. Another push needs the lead to post a \`command\` card for the user`;
const refsOf = dir => run(dir, 'for-each-ref', '--format=%(objectname) %(refname)');
const inAnyRef = (f, text) => run(f.repo, 'log', '--all', '--format=%h', `-S${text}`);

test('with files protected, a push of any other form is refused and the remote is unchanged', async () => {
  const f = await thread(false);
  run(f.worktree, 'checkout', '-q', '-b', 'leak');
  write(f.worktree, { 'conf/local.log': PRIVATE });
  rawCommit(f, 'conf/local.log');
  const sha = f.head();
  run(f.worktree, 'tag', 'v1');
  const backup = `refs/wheelchair/base-switch/${ID}/op1/after`;
  run(f.worktree, 'update-ref', backup, sha);
  run(f.worktree, 'checkout', '-q', BRANCH);
  const before = refsOf(f.bare);
  const forms = [['--al', 'origin'], ['--all', 'origin'], ['--branch', 'origin'], ['--mirr', 'origin'], ['--mirror', 'origin'],
    ['--tag', 'origin'], ['--tags', 'origin'], ['origin', ':'], ['origin', '+:'], ['origin', ':x'], ['origin', '+HEAD:x'],
    ['origin', 'v1'], ['origin', `${sha}:refs/heads/x`], ['origin', 'leak'], ['origin', `${backup}:refs/heads/x`],
    ['origin', 'refs/heads/*:refs/heads/*'], [f.bare, 'HEAD:x'], ['origin', 'HEAD:x', 'leak'], ['origin', 'HEAD:'], ['origin', 'HEAD:x:y'],
    ['--', 'origin', 'HEAD'], ['--force-with-lease', 'origin', 'HEAD'], ['-o', 'x', 'origin', 'HEAD']];
  for (const args of forms) await refusedWhole(f, 'push', args, oneForm());
  assert.equal(refsOf(f.bare), before);
  assert.equal(remoteHolds(f, 'private'), '');
});

test('with files protected, a push naming no refspec is refused, whatever git would be configured to send', async () => {
  const f = await thread(false);
  for (const [key, value] of [['push.default', 'matching'], ['remote.origin.push', 'refs/heads/*:refs/heads/*'], ['remote.origin.mirror', 'true']]) run(f.repo, 'config', key, value);
  const before = refsOf(f.bare);
  for (const args of [[], ['origin'], ['-u', 'origin']]) await refusedWhole(f, 'push', args, oneForm());
  assert.equal(refsOf(f.bare), before);
});

test('with files protected, the named push goes through with each allowed option, in every checkout', async () => {
  const f = await thread(false);
  const forms = [['-u', 'origin', `HEAD:${BRANCH}`], ['origin', `HEAD:${BRANCH}`], ['origin', 'HEAD'], ['origin', BRANCH]];
  for (const option of ['-u', '--set-upstream', '-q', '--quiet', '-v', '--verbose', '--progress', '-n', '--dry-run', '--porcelain']) forms.push([option, 'origin', 'HEAD']);
  for (const args of forms) await goes(f, 'push', args);
  assert.equal(f.remote(BRANCH), f.head());
  const w = workerCheckout(f);
  for (const args of [['-u', 'origin', `HEAD:${w.branch}`], ['origin', w.branch]]) {
    const result = await f.m.git(w.session, { operation: 'push', args });
    assert.equal(result.ok, true, result.stderr);
  }
  assert.equal(f.remote(w.branch), f.head());
  const refused = await f.m.git(w.session, { operation: 'push', args: ['origin', BRANCH] });
  assert.equal(refused.stderr, `${oneForm(w.branch)}.\n`);
});

test('in a thread with several repositories the refusal names --repo, and the named push goes through', async () => {
  const { f, round } = twoMembers();
  ignoring(f);
  write(f.worktree, IGNORED);
  assert.equal((await round({ a: 'main', b: 'dev' })).outcome, 'finished');
  const gitA = args => f.m.git(f.lead, { operation: 'push', repo: 'a', args });
  const refused = await gitA(['--all', 'origin']);
  assert.deepEqual([refused.ok, refused.stderr], [false, `${oneForm(NEXT, ' --repo a')}.\n`]);
  const pushed = await gitA(['-u', 'origin', `HEAD:${NEXT}`]);
  assert.equal(pushed.ok, true, pushed.stderr);
  assert.equal(f.remote(NEXT), f.head());
});

test('a thread with no protected files pushes with --tags and with no refspec', async () => {
  const f = fixture(); work(f);
  await pushesByGit(f, ['-u', 'origin', BRANCH]);
  run(f.worktree, 'tag', 'v1');
  await pushesByGit(f, ['--tags']);
  assert.notEqual(run(f.bare, 'for-each-ref', 'refs/tags/v1'), '');
  commit(f.worktree, { 'more.txt': 'more\n' }, 'more');
  await pushesByGit(f, []);
  assert.equal(f.remote(BRANCH), f.head());
});

// The thread deleted `out/base.txt`, which both bases track and its ignore rules cover, main then
// edited it, and the switch has stopped on that.
async function stoppedOnDeleted() {
  const f = fixture();
  f.elsewhere('dev', { 'out/base.txt': 'base\n' }, 'tracks a file');
  ignoring(f);
  f.elsewhere('main', { 'out/base.txt': 'base\n' }, 'tracks it too');
  write(f.worktree, { 'out/base.txt': null });
  commit(f.worktree, { 'mine.txt': 'mine\n' }, 'thread work');
  f.elsewhere('main', { 'out/base.txt': 'edited\n' }, 'main edits it');
  write(f.worktree, { 'out/x': 'built\n' });
  const started = await f.call('start');
  assert.equal(started.outcome, 'conflicts', JSON.stringify(started));
  return f;
}
const copiesOf = (f, key = 'primary') => path.join(f.stateDir, 'base-switches', 'copies', ID, 'op1', key);
const copy = (f, name) => fs.readFileSync(path.join(copiesOf(f), name), 'utf8');
const modeOf = file => fs.statSync(file).mode & 0o777;

test('an undone switch copies private contents out of git, and no way of bringing the backup back publishes them', async () => {
  const f = await stoppedOnDeleted();
  write(f.worktree, { 'out/base.txt': PRIVATE, 'new.txt': 'new work\n' });
  const answer = await f.call('abort');
  assert.deepEqual(answer, { outcome: 'aborted', new_work: true, ref: `refs/wheelchair/base-switch/${ID}/op1/after`,
    copies: { folder: copiesOf(f), files: ['out/base.txt'] } });
  assert.deepEqual(await f.call('abort'), answer, 'a repeat answers the same');
  assert.equal(copy(f, 'out/base.txt'), PRIVATE);
  assert.equal(modeOf(path.join(copiesOf(f), 'out/base.txt')), 0o600);
  assert.equal(modeOf(copiesOf(f)), 0o700);
  assert.equal(modeOf(path.join(copiesOf(f), 'out')), 0o700);
  assert.equal(disk(f, 'out/base.txt'), null);
  assert.equal(inAnyRef(f, 'private'), '');
  assert.equal(show(f, `${answer.ref}:out/base.txt`), 'edited');
  assert.equal(run(f.repo, 'diff', '--name-status', `${answer.ref}^`, answer.ref), 'A\tnew.txt', 'the shared file is not deleted');
  const before = f.head();
  for (const way of [['merge', '--no-edit'], ['cherry-pick'], ['merge', '--squash']]) {
    const label = way.join(' ');
    run(f.worktree, 'reset', '-q', '--hard', before);
    run(f.worktree, 'clean', '-q', '-f', '-d');
    spawnSync('git', ['-C', f.worktree, ...way, answer.ref]);
    if (way[0] === 'merge') {
      spawnSync('git', ['-C', f.worktree, 'rm', '-q', '--ignore-unmatch', 'out/base.txt']);
      const result = await commitPaths(f, ['.']);
      assert.equal(result.ok, true, `${label}: ${result.stderr}`);
    }
    await pushesByGit(f, ['origin', `HEAD:refs/heads/back-${way.join('')}`]);
    assert.equal(run(f.bare, 'show', `back-${way.join('')}:new.txt`), 'new work', label);
  }
  assert.equal(remoteHolds(f, 'private'), '');
});

test('a staged version that differs from the disk is kept beside it, and neither is in the backup or its parent', async () => {
  const f = await stoppedOnDeleted();
  write(f.worktree, { 'out/base.txt': 'private staged\n', 'new.txt': 'staged work\n' });
  run(f.worktree, 'add', '-f', 'out/base.txt', 'new.txt');
  write(f.worktree, { 'out/base.txt': 'private disk\n', 'new.txt': 'later work\n' });
  const answer = await f.call('abort');
  assert.deepEqual(answer.copies.files, ['out/base.txt', 'out/base.txt.staged']);
  assert.deepEqual([copy(f, 'out/base.txt'), copy(f, 'out/base.txt.staged')], ['private disk\n', 'private staged\n']);
  assert.equal(inAnyRef(f, 'private'), '');
  assert.deepEqual([show(f, `${answer.ref}^:out/base.txt`), show(f, `${answer.ref}^:new.txt`)], ['edited', 'staged work']);
});

test('a private link is copied as a link and its target is not read', async () => {
  const f = await stoppedOnDeleted();
  const file = path.join(f.worktree, 'out/base.txt');
  fs.rmSync(file);
  fs.symlinkSync('/nonexistent/private-target', file);
  const answer = await f.call('abort');
  assert.equal(answer.outcome, 'aborted', JSON.stringify(answer));
  assert.equal(fs.readlinkSync(path.join(copiesOf(f), 'out/base.txt')), '/nonexistent/private-target');
  assert.equal(inAnyRef(f, 'private-target'), '');
});

test('private contents at a file the thread held and the new base lacks are copied, and the backup keeps HEAD', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, { 'out/held.txt': 'held\n' });
  rawCommit(f, 'out/held.txt');
  write(f.worktree, { 'out/x': 'built\n' });
  const moved = await f.call('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  write(f.worktree, { 'out/held.txt': PRIVATE });
  const answer = await f.call('abort');
  assert.deepEqual([answer.new_work, answer.copies.files], [false, ['out/held.txt']]);
  assert.equal(copy(f, 'out/held.txt'), PRIVATE);
  assert.equal(show(f, `${answer.ref}:out/held.txt`), 'held');
  assert.equal(disk(f, 'out/held.txt'), 'held\n');
  assert.equal(inAnyRef(f, 'private'), '');
});

// Main's rules take `.env` in again, so what dev ignored is an ordinary untracked file there.
function reincluding(extra = {}) {
  const f = fixture(); ignoring(f);
  f.elsewhere('main', { '.gitignore': '!.env\n', ...extra }, 'main takes .env in');
  work(f);
  write(f.worktree, { '.env': PRIVATE });
  return f;
}

test('a file the new base takes in again with a ! rule is copied, not saved in the backup', async () => {
  const f = reincluding();
  assert.equal((await f.call('start')).outcome, 'moved');
  const answer = await f.call('abort');
  assert.deepEqual([answer.new_work, answer.copies.files], [false, ['.env']]);
  assert.equal(copy(f, '.env'), PRIVATE);
  assert.equal(inAnyRef(f, 'private'), '');
});

test('a contained switch reports the copies, and again on a repeat', async () => {
  const f = reincluding({ 'mine.txt': 'mine\n' });
  const answer = await f.call('start');
  assert.deepEqual([answer.outcome, answer.copies], ['contained', { folder: copiesOf(f), files: ['.env'] }], JSON.stringify(answer));
  assert.deepEqual(await f.call('start'), answer);
  assert.equal(inAnyRef(f, 'private'), '');
});

test('a replay that failed reports the copies, and again on a repeat', async () => {
  const f = reincluding();
  run(f.repo, 'config', 'commit.gpgsign', 'true');
  run(f.repo, 'config', 'gpg.program', 'false');
  const answer = await f.call('start');
  assert.deepEqual([answer.outcome, answer.code, answer.copies], ['refused', 'replay_failed', { folder: copiesOf(f), files: ['.env'] }], JSON.stringify(answer));
  const again = await f.call('start');
  assert.deepEqual([again.outcome, again.copies], ['aborted', answer.copies]);
  assert.equal(copy(f, '.env'), PRIVATE);
});

test('a file both sides hold stays in the backup with its conflict text', async () => {
  const f = fixture();
  f.elsewhere('dev', { 'out/base.txt': 'base\n' }, 'tracks a file');
  ignoring(f);
  f.elsewhere('main', { 'out/base.txt': 'main\n' }, 'main has its own');
  write(f.worktree, { 'out/base.txt': 'thread\n' });
  rawCommit(f, 'out/base.txt');
  write(f.worktree, { 'out/x': 'built\n' });
  assert.equal((await f.call('start')).outcome, 'conflicts');
  const answer = await f.call('abort');
  assert.equal(answer.copies, undefined);
  assert.match(show(f, `${answer.ref}:out/base.txt`), /^<<<<<<< /);
});

test('a protected file committed after the move is not pulled out of the backup', async () => {
  const f = await movedWithIgnored();
  write(f.worktree, { 'out/later': 'later\n' });
  rawCommit(f, 'out/later');
  const answer = await f.call('abort');
  assert.equal(answer.copies, undefined, JSON.stringify(answer));
  assert.equal(show(f, `${answer.ref}:out/later`), 'later');
});

test('an abort stopped at any step and repeated loses no version and answers the same', async () => {
  for (const step of ['copied', 'restoring', 'aborted']) {
    const f = await stoppedOnDeleted();
    write(f.worktree, { 'out/base.txt': 'private one\n' });
    await assert.rejects(f.call('abort', {}, { fault: at => { if (at === step) throw new Error('killed'); } }), /killed/);
    f.reboot();
    if (step === 'copied') {
      assert.equal(disk(f, 'out/base.txt'), 'private one\n', 'nothing was touched');
      write(f.worktree, { 'out/base.txt': 'private two\n' });
    }
    const answer = await f.call('abort');
    const files = step === 'copied' ? ['out/base.txt', 'out/base.txt.2'] : ['out/base.txt'];
    assert.deepEqual([answer.outcome, answer.copies], ['aborted', { folder: copiesOf(f), files }], `${step}: ${JSON.stringify(answer)}`);
    assert.deepEqual(files.map(name => copy(f, name)), step === 'copied' ? ['private one\n', 'private two\n'] : ['private one\n'], step);
    assert.deepEqual(await f.call('abort'), answer, step);
    assert.equal(inAnyRef(f, 'private'), '', step);
  }
});

test('a copy that cannot be written refuses the abort with nothing changed', async () => {
  const f = await stoppedOnDeleted();
  write(f.worktree, { 'out/base.txt': PRIVATE, 'out/z/f': 'private too\n' });
  run(f.worktree, 'add', '-f', 'out/z/f');
  // A file where the second copy's folder has to be.
  write(f.stateDir, { 'base-switches/copies/0123456789ab/op1/primary/out/z': 'in the way\n' });
  const before = [stateOf(f.worktree), refsOf(f.repo)];
  const answer = await f.call('abort');
  assert.deepEqual([answer.outcome, answer.code], ['refused', 'copy_failed'], JSON.stringify(answer));
  assert.match(answer.reason, /nothing was changed/);
  assert.deepEqual([stateOf(f.worktree), refsOf(f.repo)], before);
  assert.equal((await f.call('status')).step, 'conflicts');
  assert.equal(disk(f, 'out/base.txt'), PRIVATE);
  assert.equal(fs.existsSync(path.join(copiesOf(f), 'out/base.txt')), false, 'the first copy is taken away again');
});

// The thread on main, which tracks `out/base.txt` as `rel` does, with that file deleted by the thread
// and private contents then written there.
async function privateAtDeleted() {
  const f = await thread(false);
  await takesIn(f);
  branchesAfter(f);
  write(f.worktree, { 'out/base.txt': null });
  await committed(f, ['out/base.txt']);
  await pushesByGit(f);
  write(f.worktree, { 'out/base.txt': PRIVATE });
  f.next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  return f;
}

for (const [how, edited] of [['the WIP commit of Archive', false], ['the WIP commit of Archive', true], ['a raw commit', false]]) {
  test(`a switch does not start over ${how} holding a private file${edited ? ', also when the new base edited it' : ''}`, async () => {
    const f = await privateAtDeleted();
    if (edited) f.elsewhere('rel', { 'out/base.txt': 'edited\n' }, 'rel edits it');
    if (how === 'a raw commit') rawCommit(f, 'out/base.txt');
    else {
      await f.m.teardownWorktrees([{ ...f.lead, created_worktree: true }]);
      run(f.repo, 'worktree', 'add', '-q', f.worktree, BRANCH);
      assert.equal(run(f.worktree, 'log', '-1', '--format=%s'), 'WIP: archived');
    }
    const head = f.head(), remote = f.remote(BRANCH);
    const answer = await f.next('start');
    assert.deepEqual(answer, { outcome: 'refused', code: 'ignored_file',
      reason: refusalOf(`out/base.txt (commit ${short(f)})`, 'was', 'Ask the user about out/base.txt before switching') });
    assert.equal(baseSwitch.pending(f.m, ID), false);
    assert.equal((await f.next('status')).step, null);
    assert.equal(f.head(), head);
    assert.equal(f.remote(BRANCH), remote);
    assert.equal(remoteHolds(f, 'private'), '');
  });
}

test('a resumed switch that has moved nothing is asked again, and a refusal leaves nothing pending', async () => {
  const f = await thread(false);
  branchesAfter(f);
  write(f.worktree, { 'out/y': PRIVATE });
  rawCommit(f, 'out/y');
  // On a branch of origin at the start, and no longer when the switch is resumed.
  run(f.worktree, 'push', '-q', 'origin', 'HEAD:refs/heads/shared');
  const next = (action, extra, deps) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra }, deps);
  await assert.rejects(next('start', {}, { fault: at => { if (at === 'backup') throw new Error('killed'); } }), /killed/);
  run(f.worktree, 'push', '-q', 'origin', ':shared');
  const head = f.head();
  const answer = await next('start');
  assert.deepEqual([answer.outcome, answer.code], ['refused', 'ignored_file'], JSON.stringify(answer));
  assert.equal(baseSwitch.pending(f.m, ID), false);
  assert.deepEqual([f.head(), f.branch(), f.lead.default_branch], [head, BRANCH, 'main']);
  assert.equal(remoteHolds(f, 'private'), '');
});

test('a switch with ordinary unpublished edits and deletions of protected files the branch holds starts and finishes', async () => {
  const f = await thread(false);
  await takesIn(f);
  branchesAfter(f);
  write(f.worktree, { 'out/base.txt': 'mine\n', 'out/two.txt': null });
  await committed(f, ['out']);
  const next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  const moved = await next('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  assert.deepEqual(await next('push', { commit: f.head() }), { outcome: 'pushed' });
});

test('a file committed and then untracked and ignored does not stop the finish', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, { 'out/x': 'built\n' });
  rawCommit(f, 'out/x');
  run(f.worktree, 'rm', '-q', '--cached', 'out/x');
  run(f.worktree, 'commit', '-q', '-m', 'untrack it');
  assert.equal((await f.call('start')).outcome, 'moved');
  assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.equal(remoteHolds(f, 'built'), '');
});
""")

sub('viewer/test/protocol-rules.test.js', r"""    'otherwise, or with no switch pending, ask the user']) assert.ok(section.includes(part), part);
""", r"""    'otherwise, or with no switch pending, ask the user',
    'push only as `wc.js git push -u origin HEAD:<branch>` (add `--repo <alias>` with several repositories)', 'any other push needs a `command` card for the user',
    'refused before it starts when the thread\'s unpublished commits add such a file: ask the user about the named file',
    'tell the user which file is in which folder and never commit it']) assert.ok(section.includes(part), part);
""")

V = 'viewer/test/app-base-switch.test.js'
path = pathlib.Path(V)
path.write_text(path.read_text() + r"""
// A world whose main takes `.env` in again, with private contents there.
async function reincluding(t, extra = {}) {
  const f = await world(t, { ignore: '.env\n' });
  const dir = path.join(f.root, 'reinclude');
  execFileSync('git', ['clone', '-q', path.join(f.root, 'origin.git'), dir], { stdio: 'ignore' });
  gitIn(dir, 'config', 'user.name', 'Test'); gitIn(dir, 'config', 'user.email', 'test@example.test');
  gitIn(dir, 'checkout', '-q', '-B', 'main', 'origin/main');
  for (const [name, content] of Object.entries({ '.gitignore': '!.env\n', ...extra })) fs.writeFileSync(path.join(dir, name), content);
  gitIn(dir, 'add', '-A'); gitIn(dir, 'commit', '-qm', 'main takes .env in'); gitIn(dir, 'push', '-q', 'origin', 'main');
  fs.writeFileSync(path.join(f.members.main, '.env'), 'private\n');
  return f;
}
const copied = f => ` Protected files were copied out of the checkout to ${path.join(f.context.instance.stateDir, 'base-switches', 'copies', f.id)}`;
const assertCopied = (f, result) => {
  assert.ok(result.message.includes(copied(f)), result.message);
  assert.ok(result.message.includes(': .env. They are now only there, not in the checkout: tell the user, and never commit them.'), result.message);
};

test('an abort tells the lead which files were copied out of the checkout', { timeout: 90000 }, async t => {
  const f = await reincluding(t);
  const moved = await f.to('main');
  assert.equal(moved.outcome, 'moved', moved.message);
  const result = await f.abort();
  assert.equal(result.outcome, 'aborted', result.message);
  assertCopied(f, result);
  assert.equal((await f.abort()).message, result.message);
});

test('a contained switch tells the lead which files were copied out of the checkout', { timeout: 90000 }, async t => {
  const f = await reincluding(t, { mine: 'mine\n' });
  const result = await f.to('main');
  assert.equal(result.outcome, 'contained', result.message);
  assertCopied(f, result);
});

test('a failed replay tells the lead which files were copied out of the checkout', { timeout: 90000 }, async t => {
  const f = await reincluding(t);
  f.git('config', 'commit.gpgsign', 'true');
  f.git('config', 'gpg.program', 'false');
  const result = await f.to('main');
  assert.deepEqual([result.ok, result.code], [false, 'replay_failed'], result.message);
  assertCopied(f, result);
  assert.equal((await f.read())._base_switch, undefined);
});
""")
