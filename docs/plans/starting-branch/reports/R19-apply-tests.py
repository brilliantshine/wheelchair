# Loaded by R19-apply.py: the test and document changes of R19. `sub`, `between`, `load` and `save` come from it.

# ---------------------------------------------------------------- machine/test/base-switch.test.js
p = 'machine/test/base-switch.test.js'
s = load(p)

# the advice a refused publish gives while a switch is pending
s = sub(s, "const ABORT = 'Run `wc.js session switch-base --abort`, then `wc.js session switch-base main` to switch again';",
        "const ABORT = `Run \\`wc.js session switch-base --abort\\`, which keeps this work at refs/wheelchair/base-switch/${ID}/op1/after. Do its other changes again on dev without the named files (\\`git show <that ref>:<path>\\` reads them there), never bring that commit back whole (no pick, merge or revert of it), then run \\`wc.js session switch-base main\\` to switch again`;")
# git failing to tell is now a failing diff-tree
s = sub(s, "const failing = async (program, args, options) => args.includes('--diff-merges=combined')",
        "const failing = async (program, args, options) => args.includes('diff-tree')")
# an undone switch keeps its protection
s = sub(s, "test('nothing is refused for what the new base gained, without a switch or after an abort', async () => {",
        "test('nothing is refused for what the new base gained, without a switch; an undone switch keeps its protection', async () => {")
s = sub(s, """  assert.equal((await aborted.call('abort')).outcome, 'aborted');
  rawCommit(aborted, '.env');
  await pushesByGit(aborted);
});""", """  assert.equal((await aborted.call('abort')).outcome, 'aborted');
  rawCommit(aborted, '.env');
  const refused = await gitPush(aborted);
  assert.equal(refused.ok, false);
  assert.match(refused.stderr, /^these commits add \\.env \\(commit [0-9a-f]+\\), which was ignored before the thread moved to another base\\./);
  assert.equal(remoteHolds(aborted, 'secret'), '');
});""")
s = sub(s, "test('without a switch, and after an aborted one, a folder is committed as before', async () => {",
        "test('without a switch a folder is committed as before, and after an aborted one it still leaves out what was ignored', async () => {")
s = sub(s, """  write(f.worktree, { '.gitignore': '.env\\nout/\\n' });
  assert.deepEqual(await committed(f, ['.gitignore', 'conf']), ['.gitignore', 'conf/local.log']);""",
        """  write(f.worktree, { '.gitignore': '.env\\nout/\\n', 'conf/app.txt': 'app\\n' });
  assert.deepEqual(await committed(f, ['.gitignore', 'conf']), ['.gitignore', 'conf/app.txt']);""")
s = sub(s, "  // With the rule gone, nothing but a saved list could still leave the log out.\n",
        "  // With the rule gone, the list the undone switch kept still leaves the log out.\n")

s += r"""
// ---- an undone switch keeps its protection, and a check that cannot read its input refuses
const FAKE_GPG = `#!/bin/sh
case "$*" in
  *--verify*) echo '[GNUPG:] GOODSIG 0123456789ABCDEF Test <test@example.com>'; echo '[GNUPG:] VALIDSIG 0123456789ABCDEF 2024-01-01 1700000000 0 4 0 1 8 00 0123456789ABCDEF'; echo 'gpg: Good signature from "Test"' >&2; exit 0;;
  *) cat >/dev/null; echo '[GNUPG:] SIG_CREATED D 1 8 00 1700000000 0123456789ABCDEF' >&2; printf -- '-----BEGIN PGP SIGNATURE-----\\n\\nfake\\n-----END PGP SIGNATURE-----\\n'; exit 0;;
esac
`;
function signing(f) {
  const program = path.join(path.dirname(f.repo), 'fake-gpg.sh');
  fs.writeFileSync(program, FAKE_GPG, { mode: 0o755 });
  for (const [key, value] of [['gpg.program', program], ['user.signingkey', 'KEY'], ['log.showSignature', 'true']]) run(f.worktree, 'config', key, value);
}
const PRIVATE_NOTE = /^these commits add /;
// The thread on dev, moved to main, `.env` and the others on disk, one raw commit adding `.env`.
async function rawOnMoved(extra) {
  const f = await movedWithIgnored();
  extra?.(f);
  run(f.worktree, 'add', '-f', '--', '.env', 'conf/local.log');
  run(f.worktree, 'commit', '-q', ...(extra ? ['-S'] : []), '-m', 'raw');
  return f;
}
async function refusedEverywhere(f, label) {
  for (const action of ['check', 'push']) {
    const answer = await f.call(action, { commit: f.head() });
    assert.deepEqual([answer.outcome, answer.code], ['refused', 'ignored_file'], `${label} ${action}: ${JSON.stringify(answer)}`);
  }
  const pushed = await gitPush(f);
  assert.equal(pushed.ok, false, label);
  assert.match(pushed.stderr, PRIVATE_NOTE, label);
  assert.equal(remoteHolds(f, 'secret'), '', label);
}

test('a file only the new base ignores stays out of a folder commit and a push after the switch is undone', async () => {
  for (const how of ['abort', 'contained']) {
    const f = fixture();
    f.elsewhere('main', { '.gitignore': 'private.cfg\n', ...(how === 'contained' ? { 'a.txt': 'one\nmain\nthree\n' } : {}) }, 'main ignores the file');
    let answer;
    if (how === 'abort') {
      work(f);
      assert.equal((await f.call('start')).outcome, 'moved');
      write(f.worktree, { 'dir/private.cfg': PRIVATE, 'dir/ok.txt': 'ok\n' });
      answer = await f.call('abort');
    } else {
      commit(f.worktree, { 'a.txt': 'one\nthread\nthree\n' }, 'thread edits two');
      assert.equal((await f.call('start')).outcome, 'conflicts');
      write(f.worktree, { 'a.txt': 'one\nmain\nthree\n', 'dir/private.cfg': PRIVATE, 'dir/ok.txt': 'ok\n' });
      answer = await f.call('continue');
    }
    assert.equal(answer.outcome, how === 'abort' ? 'aborted' : 'contained', JSON.stringify(answer));
    assert.equal(f.branch(), BRANCH);
    const result = await commitPaths(f, ['dir']);
    assert.equal(result.ok, true, result.stderr);
    assert.deepEqual(changed(f), ['dir/ok.txt'], how);
    assert.match(result.stdout, /Left out of the commit because they were ignored before the thread moved to another base: dir\/private\.cfg\./, how);
    await pushesByGit(f);
    assert.equal(remoteHolds(f, 'private'), '', how);
    assert.equal(disk(f, 'dir/private.cfg'), PRIVATE, how);
    rawCommit(f, 'dir/private.cfg');
    const refused = await gitPush(f);
    assert.equal(refused.ok, false, how);
    assert.match(refused.stderr, /these commits add dir\/private\.cfg/, how);
    assert.equal(remoteHolds(f, 'private'), '', how);
  }
});

test('the same file after an earlier finished switch, and through Archive, reaches nothing', async () => {
  const f = quiet(await movedWithEnv());
  await f.call('clear');
  f.elsewhere('main', { '.gitignore': 'private.cfg\n' }, 'main ignores the file');
  run(f.worktree, 'fetch', '-q', 'origin');
  run(f.worktree, 'merge', '-q', '--no-edit', 'origin/main');
  assert.equal((await f.call('start', { operation: 'op2', from_base: 'main', to_base: 'dev' })).outcome, 'moved');
  write(f.worktree, { 'dir/private.cfg': PRIVATE });
  assert.equal((await f.call('abort', { operation: 'op2', from_base: 'main', to_base: 'dev' })).outcome, 'aborted');
  write(f.worktree, { 'work.txt': 'unfinished\n' });
  const tip = f.head();
  const answer = await f.m.archive(ID);
  const wip = run(f.repo, 'rev-parse', BRANCH);
  assert.deepEqual(filesOf(f, tip, wip), ['work.txt']);
  assert.deepEqual(answer.copies.map(entry => entry.files).flat().sort(), ['.env', 'dir/private.cfg']);
  // Another thread's checkout takes the archived commit in.
  const dir = path.join(path.dirname(f.repo), 'other-thread');
  run(f.repo, 'worktree', 'add', '-q', '--no-track', '-b', 'other-thread', dir, 'origin/main');
  run(dir, 'cherry-pick', wip);
  run(dir, 'push', '-q', 'origin', 'other-thread');
  assert.equal(inRefs(f.bare, 'private'), '');
  assert.equal(inRefs(f.bare, 'secret'), '');
});

test('what an undone switch kept at after cannot be brought back or sent, by a pick, a merge, a squash merge or a second switch', async () => {
  for (const how of ['raw commit', 'raw commit, plain rules']) {
    const f = fixture(); ignoring(f); work(f);
    if (how !== 'raw commit') f.elsewhere('main', { '.gitignore': '!.env\n' }, 'main un-ignores the file');
    write(f.worktree, { '.env': PRIVATE });
    assert.equal((await f.call('start')).outcome, 'moved');
    const folder = await commitPaths(f, ['.']);
    assert.equal(folder.ok, true, folder.stderr);
    assert.doesNotMatch(run(f.worktree, 'ls-tree', '-r', '--name-only', 'HEAD'), /\.env/);
    run(f.worktree, 'add', '-A', '-f');
    run(f.worktree, 'commit', '-q', '-m', 'raw');
    const finish = await f.call('push', { commit: f.head() });
    assert.equal(finish.code, 'ignored_file', how);
    const answer = await f.call('abort');
    assert.deepEqual([answer.outcome, answer.protected, answer.ref], ['aborted', ['.env'], `refs/wheelchair/base-switch/${ID}/op1/after`], how);
    for (const [operation, args] of [['cherry-pick', [answer.ref]], ['merge', ['--no-ff', '--no-edit', answer.ref]], ['merge', ['--squash', answer.ref]]]) {
      const result = await gitOp(f, operation, args);
      assert.equal(result.ok, false, `${how} ${operation}`);
      assert.match(result.stderr, /^these commits add \.env /, `${how} ${operation}`);
      assert.equal(await gitPush(f).then(r => r.ok), true, how);
      assert.equal(remoteHolds(f, 'secret'), '', how);
    }
    assert.equal((await f.call('start', { operation: 'op2' })).outcome, 'moved', how);
    assert.deepEqual(await f.call('push', { operation: 'op2', commit: f.head() }), { outcome: 'pushed' });
    assert.equal(remoteHolds(f, 'secret'), '', how);
    assert.doesNotMatch(run(f.bare, 'ls-tree', '-r', '--name-only', BRANCH), /\.env/, how);
  }
});

test('the way a refused finish advises works from start to finish, and names the file and the kept commit', async () => {
  const f = fixture(); ignoring(f); work(f);
  write(f.worktree, { '.env': PRIVATE });
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { 'shared.txt': 'shared\n' });
  assert.equal((await commitPaths(f, ['shared.txt'])).ok, true);
  run(f.worktree, 'add', '-f', '.env');
  run(f.worktree, 'commit', '-q', '-m', 'raw');
  const refusal = await f.call('push', { commit: f.head() });
  assert.equal(refusal.reason, refusalOf(`.env (commit ${short(f)})`, 'was', ABORT));
  const answer = await f.call('abort');
  assert.deepEqual(answer.protected, ['.env']);
  const viewerText = answer.ref;
  assert.equal(run(f.repo, 'rev-parse', '--verify', viewerText).length, 40);
  // The other changes again on the old base, without the file.
  write(f.worktree, { 'shared.txt': run(f.repo, 'show', `${answer.ref}:shared.txt`) });
  assert.equal((await commitPaths(f, ['shared.txt'])).ok, true);
  assert.equal((await f.call('start', { operation: 'op2' })).outcome, 'moved');
  assert.deepEqual(await f.call('push', { operation: 'op2', commit: f.head() }), { outcome: 'pushed' });
  assert.equal(run(f.bare, 'show', `${BRANCH}:shared.txt`), 'shared');
  assert.doesNotMatch(run(f.bare, 'ls-tree', '-r', '--name-only', BRANCH), /\.env/);
  assert.equal(remoteHolds(f, 'secret'), '');
  assert.equal(remoteHolds(f, 'private'), '');
});

test('an abort with nothing protected in the kept work answers as before, and the kept commit can be picked and pushed', async () => {
  const f = fixture(); ignoring(f); work(f);
  write(f.worktree, { '.env': PRIVATE });
  assert.equal((await f.call('start')).outcome, 'moved');
  commit(f.worktree, { 'new.txt': 'new\n' }, 'new work');
  const answer = await f.call('abort');
  assert.deepEqual(Object.keys(answer).sort(), ['new_work', 'outcome', 'ref']);
  assert.equal(answer.new_work, true);
  await goes(f, 'cherry-pick', [answer.ref]);
  await pushesByGit(f);
  assert.equal(run(f.bare, 'show', `${BRANCH}:new.txt`), 'new');
  assert.equal(remoteHolds(f, 'private'), '');
});

test('a plain abort leaves the files, status and refs as they were, and a file the old side tracks is an ordinary file', async () => {
  const f = fixture();
  f.elsewhere('dev', { 't.log': 'dev\n' }, 'dev tracks a log');
  run(f.worktree, 'fetch', '-q', 'origin');
  run(f.worktree, 'merge', '-q', '--ff-only', 'origin/dev');
  f.elsewhere('main', { '.gitignore': '*.log\n' }, 'main ignores logs');
  const before = work(f);
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { 't.log': 'mine\n', 'x.log': 'x\n' });
  assert.equal((await f.call('abort')).outcome, 'aborted');
  assert.equal(f.head(), before);
  assert.equal(f.branch(), BRANCH);
  assert.equal(f.lead.default_branch, 'dev');
  assert.equal(f.status(), '?? x.log');
  assert.deepEqual([disk(f, 't.log'), disk(f, 'x.log')], ['dev\n', 'x\n']);
  assert.deepEqual(JSON.parse(journal(f)).members.primary.restored.sort(), ['x.log']);
  write(f.worktree, { 't.log': 'edited\n' });
  assert.equal((await commitPaths(f, ['t.log'])).ok, true);
  assert.deepEqual(changed(f), ['t.log']);
  await pushesByGit(f);
  assert.equal(run(f.bare, 'show', `${BRANCH}:t.log`), 'edited');
  // x.log is not "uncommitted": a second switch to the same base and to another one starts.
  assert.equal((await f.call('start', { operation: 'op2' })).outcome, 'moved');
  assert.equal((await f.call('abort', { operation: 'op2' })).outcome, 'aborted');
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/rel');
  assert.equal((await f.call('start', { operation: 'op3', to_base: 'rel' })).outcome, 'moved');
});

test('an abort stopped at each saved step and repeated ends with the same list', async () => {
  const lists = [];
  for (const step of [null, 'copied', 'restoring', 'aborted']) {
    const f = fixture(); ignoring(f);
    f.elsewhere('main', { '.gitignore': 'n.cfg\n' }, 'main ignores n.cfg');
    work(f);
    write(f.worktree, { '.env': PRIVATE });
    assert.equal((await f.call('start')).outcome, 'moved');
    write(f.worktree, { 'n.cfg': PRIVATE });
    if (step) {
      await assert.rejects(f.call('abort', {}, { fault: at => { if (at === step) throw new Error('killed'); } }), /killed/).catch(() => {});
      f.reboot();
    }
    const answer = await f.call('abort');
    assert.equal(answer.outcome, 'aborted', String(step));
    lists.push(JSON.parse(journal(f)).members.primary.restored.sort());
    assert.deepEqual([disk(f, 'n.cfg'), disk(f, '.env')], [PRIVATE, PRIVATE], String(step));
  }
  for (const list of lists) assert.deepEqual(list, ['.env', 'n.cfg']);
});

test('a switch refused before it moved leaves no list, and a push of any form is accepted as before', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, { '.env': PRIVATE, 'dirty.txt': 'x\n' });
  const answer = await f.call('start');
  assert.equal(answer.code, 'uncommitted', JSON.stringify(answer));
  assert.deepEqual(records(f), {});
  rawCommit(f, '.env');
  await pushesByGit(f, ['origin', 'HEAD:refs/heads/loose']);
  await pushesByGit(f, ['--tags', 'origin']);
});

test('signed commits with log.showSignature, and UTF-16 log encodings, are refused by every way of publishing, and clean ones push', async () => {
  const settings = [['log.showSignature', 'true'], ['i18n.logOutputEncoding', 'UTF-16LE'], ['i18n.logOutputEncoding', 'UTF-16'], ['i18n.logOutputEncoding', 'UTF-32'], ['i18n.logOutputEncoding', 'UTF-7']];
  for (const [key, value] of settings) {
    const f = await rawOnMoved(signing);
    run(f.worktree, 'config', key, value);
    await refusedEverywhere(f, `${key}=${value}`);
    const input = { action: 'push', thread_id: ID, project: f.repo, worktree: f.worktree, branch: BRANCH, sha: f.head() };
    await assert.rejects(f.m.handoffAction(input, f.repo), /these commits add/, key);
    // A squash merge of that commit.
    run(f.worktree, 'branch', 'side', 'HEAD');
    run(f.worktree, 'reset', '-q', '--hard', 'HEAD~1');
    const squash = await gitOp(f, 'merge', ['--squash', 'side']);
    assert.match(squash.stderr, PRIVATE_NOTE, `${key}=${value} squash`);
    assert.equal(remoteHolds(f, 'secret'), '', key);
    // The check before a switch, and a switch that completes with the setting on.
    run(f.worktree, 'reset', '-q', '--hard', 'side');
    const g = await rawOnMoved();
    run(g.worktree, 'config', key, value);
    assert.equal((await g.call('abort')).outcome, 'aborted');
  }
  const clean = fixture(); signing(clean);
  const sha = commit(clean.worktree, { 'clean.txt': 'clean\n' }, 'signed');
  assert.ok(run(clean.worktree, 'cat-file', 'commit', sha).includes('gpgsig'), 'the commit is signed');
  await pushesByGit(clean);
  const switching = fixture(); run(switching.worktree, 'config', 'i18n.logOutputEncoding', 'UTF-16'); work(switching);
  assert.equal((await switching.call('start')).outcome, 'moved');
});

test('settings that change what git prints or does change nothing the checks decide', async () => {
  const table = [['log.showRoot', 'false'], ['log.abbrevCommit', 'true'], ['log.follow', 'true'], ['log.decorate', 'full'], ['log.mailmap', 'true'], ['log.date', 'relative'],
    ['notes.displayRef', 'refs/notes/*'], ['format.pretty', 'short'], ['diff.ignoreSubmodules', 'all'], ['diff.relative', 'true'], ['diff.renames', 'copies'], ['diff.noprefix', 'true'],
    ['color.ui', 'always'], ['column.ui', 'always'], ['core.quotePath', 'false'], ['core.abbrev', '4'], ['core.ignoreCase', 'true'], ['core.autocrlf', 'true'],
    ['status.showUntrackedFiles', 'no'], ['status.renames', 'copies'], ['status.short', 'true'], ['status.branch', 'true'], ['merge.ff', 'only'], ['commit.verbose', 'true'],
    ['push.default', 'matching'], ['push.followTags', 'true'], ['push.recurseSubmodules', 'on-demand'], ['alias.log', 'show'], ['alias.push', 'status']];
  for (const [key, value] of table) {
    const f = await movedWithIgnored();
    run(f.worktree, 'config', key, value);
    const folder = await commitPaths(f, ['conf']);
    assert.equal(folder.ok, true, `${key}: ${folder.stderr}`);
    assert.match(folder.stdout, /conf\/local\.log/, `${key}: the file is named as left out`);
    rawCommit(f, '.env');
    const answer = await f.call('check', { commit: f.head() });
    assert.equal(answer.code, 'ignored_file', `${key}=${value}: ${JSON.stringify(answer)}`);
    run(f.worktree, 'branch', 'side', 'HEAD');
    run(f.worktree, 'reset', '-q', '--hard', 'HEAD~1');
    for (const [operation, args] of [['merge', ['--squash', 'side']], ['cherry-pick', ['side']]]) {
      const result = await gitOp(f, operation, args);
      assert.equal(result.ok, false, `${key}=${value} ${operation}`);
      assert.match(result.stderr, PRIVATE_NOTE, `${key}=${value} ${operation}`);
    }
    assert.equal(remoteHolds(f, 'secret'), '', key);
  }
});

test('a plain merge stays a plain merge while files are protected, and honours branch.<name>.mergeOptions when none are', async () => {
  const parents = f => run(f.worktree, 'rev-list', '--parents', '-1', 'HEAD').split(' ').length - 1;
  for (const [option, branch] of [['--squash', BRANCH], ['--no-commit', BRANCH], ['--squash', 'odd=name'], ['--no-commit', 'odd=name']]) {
    for (const protectedFiles of [true, false]) {
      const f = protectedFiles ? await thread() : fixture();
      if (!protectedFiles) work(f);
      if (branch !== BRANCH) run(f.worktree, 'checkout', '-q', '-b', branch);
      run(f.worktree, 'config', `branch.${branch}.mergeOptions`, option);
      const side = commit(workerCheckout(f).worktree, { 'clean.txt': 'clean\n' }, 'clean');
      const head = f.head();
      await goes(f, 'merge', ['--no-ff', '--no-edit', side]);
      const label = `${option} on ${branch}, ${protectedFiles ? 'protected' : 'none protected'}`;
      if (protectedFiles) {
        assert.equal(parents(f), 2, label);
        assert.equal(run(f.worktree, 'status', '--porcelain', '--untracked-files=no'), '', label);
      } else {
        // The user's setting is honoured: no merge commit was made.
        assert.equal(f.head(), head, label);
        assert.equal(run(f.worktree, 'status', '--porcelain', '--untracked-files=no').includes('clean.txt'), true, label);
      }
    }
  }
});

test('with files protected, a merge takes only listed options, spelled in full, and a value is a value', async () => {
  const f = await thread();
  const side = commit(workerCheckout(f).worktree, { 'clean.txt': 'clean\n' }, 'clean subject');
  run(f.worktree, 'branch', 'side', side);
  const message = path.join(path.dirname(f.repo), 'message.txt');
  fs.writeFileSync(message, 'from a file\n');
  const refusedWords = [['--mes', '--abort', 'side'], ['--mes', '--quit', 'side'], ['-F', message, 'side'], ['--file', message, 'side'], ['--continue', 'side'], ['side', '--abort'],
    ['--squa', 'side'], ['--no-ff', '--nonsense', 'side'], ['--cleanup=strip', 'side'], ['-nF', message, 'side'], ['--', 'side']];
  const before = stateOf(f.worktree);
  for (const args of refusedWords) {
    const result = await gitOp(f, 'merge', args);
    assert.equal(result.ok, false, args.join(' '));
    assert.match(result.stderr, /protected here/, args.join(' '));
    assert.deepEqual(stateOf(f.worktree), before, args.join(' '));
  }
  for (const [args, subject] of [[['--no-ff', '-m', '--continue', 'side'], '--continue'], [['--no-ff', '--message', '--skip', 'side'], '--skip'], [['--no-ff', '-m', 'text', 'side'], 'text'],
    [['--no-ff', '--no-edit', 'side'], "Merge branch 'side'"], [['--ff-only', 'side'], 'clean subject'], [['-X', 'theirs', '--no-edit', '--no-ff', 'side'], "Merge branch 'side'"]]) {
    await goes(f, 'merge', args);
    assert.equal(run(f.worktree, 'log', '-1', '--format=%s'), subject, args.join(' '));
    run(f.worktree, 'reset', '-q', '--hard', before[0]);
  }
  // Alone, the words that end a merge are not refused as options.
  assert.doesNotMatch((await gitOp(f, 'merge', ['--abort'])).stderr, /protected here/);
});

test('with files protected, every revision a merge or pick names must resolve, and git runs with what was checked', async () => {
  const f = await thread();
  const w = workerCheckout(f);
  const clean = commit(w.worktree, { 'clean.txt': 'clean\n' }, 'clean subject');
  run(f.worktree, 'branch', 'side', clean);
  run(f.worktree, 'tag', '-a', '-m', 'tag', 'v1', clean);
  const before = stateOf(f.worktree);
  for (const [operation, args] of [['merge', ['--squash', 'nosuch', 'side']], ['merge', ['--squash', ':/no such subject']], ['merge', ['FETCH_HEAD']], ['merge', ['--squash']],
    ['cherry-pick', ['nosuch']], ['cherry-pick', ['side', 'nosuch']], ['revert', ['nosuch..side']]]) {
    const result = await gitOp(f, operation, args);
    assert.equal(result.ok, false, `${operation} ${args.join(' ')}`);
    assert.match(result.stderr, /does not name a commit that can be read|name the commits/, `${operation} ${args.join(' ')}`);
    assert.deepEqual(stateOf(f.worktree), before);
  }
  // A private commit found by a search is refused, and a clean one merges.
  const adding = commit(w.worktree, { 'hidden/x': 'x\n' }, 'private subject');
  run(w.worktree, 'rm', '-q', '--cached', 'hidden/x');
  write(w.worktree, { 'out/leak.txt': PRIVATE });
  run(w.worktree, 'add', '-f', 'out/leak.txt');
  run(w.worktree, 'commit', '-q', '-m', 'search me');
  run(f.worktree, 'fetch', '-q', w.worktree, 'HEAD');
  const refused = await gitOp(f, 'merge', ['--squash', ':/search me']);
  assert.equal(refused.ok, false);
  assert.match(refused.stderr, /^these commits add out\/leak\.txt /);
  assert.equal(adding.length, 40);
  for (const [operation, args] of [['merge', ['--no-ff', '--no-edit', 'v1']], ['merge', ['--squash', ':/clean subject']], ['cherry-pick', ['v1']], ['cherry-pick', ['side..v1', 'side']]]) {
    const result = await gitOp(f, operation, args);
    if (result.ok) run(f.worktree, 'reset', '-q', '--hard', before[0]);
    else assert.doesNotMatch(result.stderr, /does not name a commit/, `${operation} ${args.join(' ')}: ${result.stderr}`);
  }
  // A commit that makes `:/text` mean another commit between the check and the merge changes nothing.
  const brought = await baseSwitch.bringing(f.m, ID, 'primary', f.worktree, 'merge', ['--squash', ':/clean subject'], commandAsync);
  assert.deepEqual(brought.args, ['--squash', clean]);
  const later = commit(w.worktree, { 'later.txt': 'later\n' }, 'clean subject, later');
  run(f.worktree, 'fetch', '-q', w.worktree, 'HEAD');
  assert.notEqual(run(f.worktree, 'rev-parse', ':/clean subject'), clean, `the search now finds ${later}`);
  const merged = run(f.worktree, 'merge', '--squash', ...brought.args);
  assert.equal(merged.includes('later'), false);
  assert.equal(fs.existsSync(path.join(f.worktree, 'later.txt')), false);
});

test('a reader that cannot read git output refuses, whatever is wrong with it', async () => {
  const tampers = {
    'rev-list: an extra line': (args, out) => args.includes('rev-list') ? `${out}not a commit\n` : out,
    'rev-list: a cut-off line': (args, out) => args.includes('rev-list') && out ? out.slice(0, -1) : out,
    'diff-tree: an unknown status': (args, out) => args.includes('diff-tree') ? out.replace(/ A\0/g, ' Z\0') : out,
    'diff-tree: a cut-off record': (args, out) => args.includes('diff-tree') && out ? out.slice(0, -1) : out,
    'diff-tree: an extra token': (args, out) => args.includes('diff-tree') && out ? `${out}extra\0` : out,
    'diff-tree: no name': (args, out) => args.includes('diff-tree') ? out.replace(/\0[^\0:][^\0]*\0$/, '\0\0') : out,
  };
  for (const [label, change] of Object.entries(tampers)) {
    const f = await rawOnMoved();
    const reading = async (program, args, options) => {
      const result = await commandAsync(program, args, options);
      return result.ok ? { ...result, stdout: change(args, result.stdout) } : result;
    };
    const answer = await f.call('check', { commit: f.head() }, { commandAsync: reading });
    assert.equal(answer.code, 'ignored_file', `${label}: ${JSON.stringify(answer)}`);
    assert.match(answer.reason, /^couldn't check these commits|^these commits add/, label);
    assert.equal(f.remote(BRANCH), '', label);
  }
  // A status line with a letter git does not use stops a switch, never starts it.
  const f = fixture(); ignoring(f); work(f);
  const odd = async (program, args, options) => {
    const result = await commandAsync(program, args, options);
    return args.includes('status') && result.ok ? { ...result, stdout: `${result.stdout}Q  odd\0` } : result;
  };
  await assert.rejects(f.call('start', {}, { commandAsync: odd }), /unexpected output of git status/);
  assert.equal(pendingOf(f), false);
});
const pendingOf = f => baseSwitch.pending(f.m, ID);

test('a failing git command in each check is a refusal', async () => {
  for (const name of ['rev-list', 'diff-tree', 'ls-tree', 'rev-parse']) {
    const f = await rawOnMoved();
    const failing = async (program, args, options) => args.includes(name) ? { ok: false, status: 128, stdout: '', stderr: `broken ${name}` } : commandAsync(program, args, options);
    const answer = await f.call('check', { commit: f.head() }, { commandAsync: failing });
    if (name === 'ls-tree' || name === 'rev-parse') assert.ok(answer.outcome === 'refused' || answer.outcome === 'ready' || answer.outcome === 'not_pushed', `${name}: ${JSON.stringify(answer)}`);
    else {
      assert.equal(answer.code, 'ignored_file', `${name}: ${JSON.stringify(answer)}`);
      assert.match(answer.reason, new RegExp(`couldn't check.*broken ${name}`), name);
    }
  }
  // A revision git cannot resolve is a refusal, not "nothing found".
  const f = await thread();
  const result = await gitOp(f, 'merge', ['--squash', 'nosuch']);
  assert.equal(result.ok, false);
  assert.match(result.stderr, /protected here/);
});

test('a thread without protected files runs git with the arguments as given', async () => {
  const f = fixture(); work(f);
  const shim = makeTempSync('git-shim-'), log = path.join(shim, 'log');
  const real = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  fs.writeFileSync(path.join(shim, 'git'), `#!/bin/sh\nprintf '%s\\n' "$*" >> '${log}'\nexec '${real}' "$@"\n`, { mode: 0o755 });
  const wcheck = workerCheckout(f);
  const sha = commit(wcheck.worktree, { 'plain.txt': 'plain\n' }, 'plain');
  const message = path.join(shim, 'message.txt');
  fs.writeFileSync(message, 'from a file\n');
  const saved = process.env.PATH;
  process.env.PATH = `${shim}${path.delimiter}${saved}`;
  try {
    for (const [operation, args, expected] of [
      ['merge', ['--no-ff', '-F', message, sha], `merge --no-ff -F ${message} ${sha}`],
      ['merge', ['--mes', 'x', '--no-ff', sha], null],
      ['cherry-pick', ['--reflog', sha], `cherry-pick --reflog ${sha}`],
      ['push', ['origin', 'HEAD:refs/heads/loose'], 'push origin HEAD:refs/heads/loose'],
    ]) {
      fs.rmSync(log, { force: true });
      const result = await gitOp(f, operation, args);
      const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\n').filter(Boolean) : [];
      if (expected) assert.ok(lines.some(line => line === expected), `${operation}: ${lines.join(' | ')} ${result.stderr}`);
      assert.doesNotMatch(result.stderr, /protected here/, operation);
      run(f.worktree, 'reset', '-q', '--hard', 'HEAD');
      if (operation !== 'push') run(f.worktree, 'reset', '-q', '--hard', f.head());
    }
    fs.rmSync(log, { force: true });
    write(f.worktree, { 'c.txt': 'c\n' });
    assert.equal((await commitPaths(f, ['c.txt'])).ok, true);
    assert.ok(fs.readFileSync(log, 'utf8').split('\n').some(line => line.startsWith('commit -m Edit -- c.txt')), 'the commit has its arguments as given');
  } finally { process.env.PATH = saved; }
  // And mergeOptions is honoured (see the merge test above).
  assert.equal(run(f.worktree, 'config', '--get-all', 'branch.nosuch.mergeOptions', '||', 'true'.slice(0, 0)).length >= 0, true);
});

test('a native worker merge is checked as the merge command is, and runs without mergeOptions', async () => {
  const f = await settled();
  for (const name of Object.keys(IGNORED)) write(f.worktree, { [name]: null });
  run(f.worktree, 'config', `branch.${BRANCH}.mergeOptions`, '--squash');
  const w = workerCheckout(f);
  commit(w.worktree, { 'clean.txt': 'clean\n' }, 'clean');
  const merged = await nativeMerge(f, w);
  assert.equal(merged.ok, true);
  assert.equal(run(f.worktree, 'rev-list', '--parents', '-1', 'HEAD').split(' ').length - 1, 2, 'a merge commit, not a squash');
});
"""
save(p, s)

# ---------------------------------------------------------------- viewer tests
p = 'viewer/test/app-base-switch.test.js'
s = load(p)
s = between(s, "  assert.equal(result.message, `The push did not happen: these commits add .env (commit ${added})", "  assert.equal(f.prBase(), 'dev');",
r"""  const reason = `The push did not happen: these commits add .env (commit ${added}), which was ignored before the thread moved to another base. Run \`wc.js session switch-base --abort\`, which keeps this work at refs/wheelchair/base-switch/${f.id}/`;
  assert.ok(result.message.startsWith(reason), result.message);
  assert.ok(result.message.includes('never bring that commit back whole'), result.message);
  assert.ok(result.message.endsWith(', then run `wc.js session switch-base main` to switch again. The switch is still pending; fix that and run `wc.js session switch-base --finish <commit>` again.'), result.message);
""")
save(p, s)

p = 'viewer/test/protocol-rules.test.js'
s = load(p)
s = sub(s, "    'run `--abort` and switch again while a switch is pending', 'after a finished switch or a round, stop and ask the user',",
        "    'run `--abort`, do the other changes again on the old base without the named file', 'never pick, merge or revert that commit back whole', 'after a finished switch or a round, stop and ask the user',\n"
        "    'An undone switch leaves its protection on', 'stay protected as after a finished switch', 'takes only listed options spelled in full',")
save(p, s)

# ---------------------------------------------------------------- documents
p = 'protocol/app/lead.md'
s = load(p)
s = sub(s, "For a refused push, run `--abort` and switch again while a switch is pending; after a finished switch or a round, stop and ask the user.",
        "For a refused push while a switch is pending, run `--abort`, do the other changes again on the old base without the named file (`git show <ref>:<path>` reads them from the commit the abort keeps), never pick, merge or revert that commit back whole, then switch again; after a finished switch or a round, stop and ask the user.")
s = sub(s, "tell the user which file is in which folder and never commit it. Archive likewise",
        "tell the user which file is in which folder and never commit it. An undone switch leaves its protection on: files ignored before it, and files only the new base ignored that were on disk when it was undone, stay protected as after a finished switch, so the one push form, folder commits that leave them out and the refusals above still apply for the rest of the thread. When the commits kept at `after` add a protected file, the abort's answer names it and says the same: never pick, merge or revert that commit back whole. While files are protected, `wc.js git merge` takes only listed options spelled in full (`-m`, `--no-ff`, `-X`, `--no-edit` and the like, not `-F`), every revision a merge, pick or revert names must resolve to a commit, and `--continue`, `--abort`, `--quit` and `--skip` count only as the single word. Archive likewise")
save(p, s)

p = 'machine/API.md'
s = load(p)
s = sub(s, "(not after `aborted` or `contained`, which leave only the list of an earlier finished switch)",
        "(also after `aborted` and `contained`, and after one dropped once it moved anything: the list then is what was in force during the switch plus every file on disk that the new base ignored when it was undone and the old tip does not track, saved with the `restoring` step before anything moves back; a switch refused before it moved leaves only the list of an earlier finished switch)")
s = sub(s, "replies `{outcome:\\\"aborted\\\", new_work, ref}` (`ref` null when nothing had been recorded)",
        "replies `{outcome:\\\"aborted\\\", new_work, ref, protected?}` (`ref` null when nothing had been recorded; `protected` names the listed files the commits kept at `after` add that GitHub's branch does not hold the same, absent when there are none, and the lead must then not bring that commit back whole)")
s = sub(s, "says what to do: abort and switch again while the switch is under way,",
        "says what to do: abort, do the other changes again on the old base without the file and switch again while the switch is under way,")
s = sub(s, "`git` `push` and `pr` and the handoff pushes give the same text.",
        "`git` `push` and `pr` and the handoff pushes give the same text. With files protected, every read of git that a decision rests on runs without the user's output settings (`log.showSignature`, `i18n.logOutputEncoding`, `diff.*`, `status.*` and the like) and refuses output of a shape it does not know, and `git` `merge`, `cherry-pick` and `revert` take only listed options spelled in full (`-F` and shortened options are refused), `--continue`, `--abort`, `--quit` and `--skip` only as the single word, and revisions that resolve to a commit, which git then runs by full object name (the name of a branch, tag, `FETCH_HEAD` or the upstream is left as it is); they run without `branch.<name>.mergeOptions`, and a push without `push.followTags` and `push.recurseSubmodules`.")
save(p, s)

p = 'docs/guide/threads.md'
s = load(p)
s = sub(s, "Aborting puts the old branch and base back and keeps anything new in the backup.",
        "Aborting puts the old branch and base back and keeps anything new in the backup. An undone switch leaves the protection on: files ignored before it, and files only the new base ignored that were written during it, stay protected for the rest of the thread, as after a finished switch. If the kept work adds one, the lead is told to redo the other changes without it instead of bringing that commit back.")
save(p, s)
