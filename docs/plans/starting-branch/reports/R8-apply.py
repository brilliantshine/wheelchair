#!/usr/bin/env python3
"""R8: run from the repository root. Each old text must occur exactly once."""
import sys

EDITS = {}


def edit(file, old, new):
    EDITS.setdefault(file, []).append((old, new))


LIB = 'machine/lib/base-switch.js'
SERVICE = 'machine/service.js'
API = 'machine/API.md'
TESTS = 'machine/test/base-switch.test.js'
HUB = 'viewer/test/app-base-switch.test.js'

# --- machine/lib/base-switch.js -------------------------------------------------------------
edit(LIB, """// The names in git's NUL-separated output.
const names = output => output.split('\\0').filter(Boolean);
""", """// The names in git's NUL-separated output.
const names = output => output.split('\\0').filter(Boolean);
// Whether `name` is on a saved list; an entry ending in `/` covers what is under it.
const listed = (list, name) => list.some(entry => entry.endsWith('/') ? name.startsWith(entry) : name === entry);
// Listed, and not committed by name since: what a commit of a folder and a publish keep out.
const keptOut = (rec, name) => listed(inForce(rec), name) && !(rec.named || []).includes(name);
// Ten names at most, then how many more.
const shown = list => `${list.slice(0, 10).join(', ')}${list.length > 10 ? ` and ${list.length - 10} more` : ''}`;
// Room for the names of a large checkout or history.
const MANY = 64 * 1024 * 1024;
""")

edit(LIB, """function open(service, id) {""", """function write(service, id, journal) {
  const file = journalFile(service, id);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = path.join(path.dirname(file), randomUUID());
  fs.writeFileSync(temp, JSON.stringify(journal), { mode: 0o600 });
  fs.renameSync(temp, file);
}
function open(service, id) {""")

edit(LIB, """// The saved list that applies to a member's checkout. From phase 1 done it is the switch's own, also
// once finished: the new base still lacks the rules. Otherwise it is what a finished switch before
// this one left, since an aborted or contained switch is back on that base.
const inForce = rec => !rec ? [] : ([...MOVED, 'cleared'].includes(rec.step) ? rec.ignored : rec.kept) || [];
""", """// The saved list that applies to a member's checkout. It is the switch's own while that is under way,
// stopped on conflicts too, and once finished: the new base still lacks the rules. An aborted or
// contained switch is back on the old base, so what a finished switch before it left applies.
const inForce = rec => !rec ? [] : (['aborted', 'contained'].includes(rec.step) ? rec.kept : rec.ignored) || [];
""")

start = """// Stages the paths a session names in the checkout `cwd`, answering as `command` does. Naming a"""
end = """// A round start and a switch start never run side by side"""
NEW_STAGE = """// Stages the paths a session of member `key` names in the checkout `cwd`, answering as `command`
// does, with `note` naming what was left out. Naming a file is a deliberate choice and is remembered;
// a folder or pattern leaves out what a switch of that checkout keeps out, also when staged already.
// `command` is the synchronous runner, so no other request comes between this and the commit.
async function stage(service, id, { key, cwd }, paths, { command }) {
  const journal = THREAD.test(id) ? read(service, id) : null;
  const rec = journal?.members[key];
  const list = inForce(rec);
  const add = items => ['add', '--', ...items];
  if (!list.length) return command('git', add(paths), { cwd });
  const files = paths.filter(name => isFile(cwd, String(name)));
  const chosen = files.map(name => path.relative(cwd, path.resolve(cwd, String(name))).split(path.sep).join('/'))
    .filter(name => listed(list, name));
  if (chosen.length) {
    rec.named = [...new Set([...(rec.named || []), ...chosen])];
    write(service, id, journal);
  }
  // Only the checkout the switch moved holds the files ignored before it.
  if (path.resolve(rec.worktree) !== cwd) return command('git', add(paths), { cwd });
  const others = paths.filter(name => !files.includes(name));
  let skipped = [];
  if (others.length) {
    const listing = args => command('git', args, { cwd, maxBuffer: MANY });
    const staged = listing(['diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=A', 'HEAD', '--', ...others]);
    if (!staged.ok) return staged;
    const untracked = listing(['ls-files', '-o', '--exclude-standard', '-z', '--', ...others]);
    if (!untracked.ok) return untracked;
    // A merge or pick under way brings files of its own, which are not from this disk.
    const arriving = name => ['MERGE_HEAD', 'CHERRY_PICK_HEAD'].some(ref => command('git', ['cat-file', '-e', `${ref}:${name}`], { cwd }).ok);
    const held = names(staged.stdout).filter(name => keptOut(rec, name) && !arriving(name));
    if (held.length) {
      const removed = command('git', ['--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--', ...held], { cwd });
      if (!removed.ok) return removed;
    }
    skipped = [...new Set([...names(untracked.stdout).filter(name => keptOut(rec, name)), ...held])];
  }
  let result;
  if (files.length) {
    result = command('git', add(files), { cwd });
    if (!result.ok) return result;
  }
  if (others.length) {
    const exclude = list.filter(entry => !(rec.named || []).includes(entry));
    result = await keepingIgnored(command, cwd, exclude, scratchFile(service, id, 'exclude'), add(others), { cwd });
  }
  return { ...result, note: skipped.length
    ? `Left out of the commit because they were ignored before the switch: ${shown(skipped)}. Commit one by name if it should be published.\\n` : '' };
}

// Why publishing `commits` from `cwd` is refused for member `key`, or null. Every commit no branch of
// origin holds is read, since a file added and later removed is published too. A rename adds its new
// name; a merge adds only what none of its parents has.
async function publishRefusal(service, id, key, cwd, commits, run) {
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
  if (!inForce(rec).length) return null;
  const result = await run('git', ['-C', cwd, '-c', 'log.showRoot=true', 'log', '-z', '--format=', '--name-only', '--no-renames',
    '--diff-merges=combined', '--diff-filter=A', ...commits, '--not', '--remotes=origin', '--'], { maxBuffer: MANY });
  if (!result.ok) return `couldn't check these commits for files ignored before the switch (${result.stderr.trim().split('\\n')[0] || 'git log failed'})`;
  const found = [...new Set(names(result.stdout).filter(name => keptOut(rec, name)))];
  if (!found.length) return null;
  const [were, they, them] = found.length === 1 ? ['was', 'it', 'it'] : ['were', 'they', 'them'];
  return `these commits add ${shown(found)}, which ${were} ignored before the switch. If ${they} should be published, commit ${them} by name first (git may answer that there is nothing to commit; push again all the same); otherwise take ${them} out of those commits`;
}

// The refusal for a `git push` with `args`: HEAD and every source the arguments name are read.
async function pushRefusal(service, id, key, cwd, args, run) {
  if (!THREAD.test(id) || !inForce(read(service, id).members[key]).length) return null;
  const commits = ['HEAD'];
  for (const arg of args) {
    if (['--all', '--branches', '--mirror'].includes(arg)) commits.push('--branches');
    if (arg === '--tags' || arg === '--mirror') commits.push('--tags');
    if (arg.startsWith('-')) continue;
    const source = arg.replace(/^\\+/, '').split(':')[0];
    if (source.includes('*')) commits.push(`--glob=${source}`);
    else if (source && (await run('git', ['-C', cwd, 'rev-parse', '-q', '--verify', `${source}^{commit}`])).ok) commits.push(source);
  }
  return publishRefusal(service, id, key, cwd, commits, run);
}

"""
REPLACE_SPAN = (start, end, NEW_STAGE)

edit(LIB, """  const save = step => {
    rec.step = step;
    journal.members[key] = rec;
    const file = journalFile(service, id);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const temp = path.join(path.dirname(file), randomUUID());
    fs.writeFileSync(temp, JSON.stringify(journal), { mode: 0o600 });
    fs.renameSync(temp, file);
    fault?.(step);
  };
""", """  const save = step => {
    rec.step = step;
    // Read again: the commit command saves names while a step runs, and a later switch keeps them.
    journal = read(service, id);
    const named = [...new Set([...(journal.members[key]?.named || []), ...(rec.named || [])])];
    if (named.length) rec.named = named;
    journal.members[key] = rec;
    write(service, id, journal);
    fault?.(step);
  };
""")

edit(LIB, """  const wasIgnored = name => (rec.ignored || []).some(entry => entry.endsWith('/') ? name.startsWith(entry) : name === entry);
""", """  const wasIgnored = name => listed(rec.ignored || [], name);
""")

edit(LIB, """    if (await inProgress() || await dirty()) return refused('uncommitted', 'the checkout has uncommitted changes');
    return null;
  }
""", """    if (await inProgress() || await dirty()) return refused('uncommitted', 'the checkout has uncommitted changes');
    const ignored = await publishRefusal(service, id, key, rec.worktree, [input.commit], commandAsync);
    return ignored ? refused('ignored_file', ignored) : null;
  }
""")

edit(LIB, "module.exports = { run, pending, preparing, guardRound, stage };",
     "module.exports = { run, pending, preparing, guardRound, stage, publishRefusal, pushRefusal };")

# --- machine/service.js ---------------------------------------------------------------------
edit(SERVICE, """    if (operation === 'commit') result = await require('./lib/base-switch').stage(this, session.thread_id, cwd, input.paths, { command });
""", """    // The member a base switch's journal keys its state by.
    const member = session.repos ? input.repo : 'primary';
    let note = '';
    if (operation === 'commit') {
      result = await require('./lib/base-switch').stage(this, session.thread_id, { key: member, cwd }, input.paths, { command });
      note = result.note || '';
    }
""")

edit(SERVICE, """    if (operation === 'push') result = run('git', ['push', ...args]);
""", """    if (operation === 'push') {
      const refusal = await require('./lib/base-switch').pushRefusal(this, session.thread_id, member, cwd, args, commandAsync);
      result = refusal ? { ok: false, status: 1, stdout: '', stderr: `${refusal}.\\n` } : run('git', ['push', ...args]);
    }
""")

edit(SERVICE, """      await this.publishCommittedProgress(session, cwd, input.paths, result);
    }
""", """      await this.publishCommittedProgress(session, cwd, input.paths, result);
    }
    if (note) result[result.ok ? 'stdout' : 'stderr'] += note;
""")

edit(SERVICE, """      const reply = (result, remote_tip, extra = {}) => ({ export_id: input.export_id, drained: drained.clear, result, remote_tip, ...extra });
      const pushed = await guardedPush(['origin', `${input.sha}:refs/heads/${branch}`], worktree);
""", """      const reply = (result, remote_tip, extra = {}) => ({ export_id: input.export_id, drained: drained.clear, result, remote_tip, ...extra });
      // This publishes the thread's branch, so a base switch's last check applies. Handoff has one repository.
      const ignored = await require('./lib/base-switch').publishRefusal(this, input.thread_id, 'primary', worktree, [input.sha], commandAsync);
      const pushed = ignored ? { ok: false } : await guardedPush(['origin', `${input.sha}:refs/heads/${branch}`], worktree);
""")

edit(SERVICE, """      const baseline = input.pre_push_remote_tip;
""", """      const baseline = input.pre_push_remote_tip;
      // Nothing was sent.
      if (ignored) return reply('rejected', tip ?? null, { error: ignored });
""")

edit(SERVICE, """    if (action === 'push') {
      const owned = this.writers.admit('push', input.thread_id, { paths: [worktree, repo] });
""", """    if (action === 'push') {
      const ignored = await require('./lib/base-switch').publishRefusal(this, input.thread_id, 'primary', worktree, [input.sha], commandAsync);
      if (ignored) throw new Error(ignored);
      const owned = this.writers.admit('push', input.thread_id, { paths: [worktree, repo] });
""")

# --- machine/API.md -------------------------------------------------------------------------
edit(API, "In a checkout a base switch moved, a path that is an existing file is staged as named; folders and patterns leave out the files ignored before the switch (see `POST /v1/base-switch`), and git still refuses a wholly ignored folder.",
     "After a base switch of the member (see `POST /v1/base-switch`), also while it is stopped on conflicts, a listed file is one ignored before the switch. A path that is an existing listed file is committed as named, and the name is saved for the member, also when git finds nothing to commit; from then on it is not listed for `commit` or `push`. In the switched checkout, folders and patterns leave listed files out, take out of the index those already staged that `HEAD` does not hold (they stay on disk; files a merge or cherry-pick brings are kept), and the output names what was left out (ten at most, then how many more). Git still refuses a wholly ignored folder. After a finished switch, `push` is refused (`ok: false`, reason in `stderr`) when `HEAD` or a source the arguments name has a commit, on no `origin` branch, that adds a listed file (a rename adds its new name; a merge only what no parent has), or when git cannot tell.")

edit(API, "The list also holds after the switch, also once cleared, for `commit` on the git route in that checkout (not after `aborted` or `contained`, which leave only the list of an earlier finished switch).",
     "The list holds for `commit` and `push` on the git route and for the handoff pushes while the switch is under way, stopped on conflicts included, and after it, also once cleared (not after `aborted` or `contained`, which leave only the list of an earlier finished switch). A later switch keeps the names committed by name. `check` with `commit` and `push` refuse (`ignored_file`, naming the files) when a commit on no `origin` branch adds a listed file.")

edit(API, "`conflict_markers`, `not_moved`, `not_tip`, `not_pending`, `pending`, `pushed`.",
     "`conflict_markers`, `not_moved`, `not_tip`, `not_pending`, `pending`, `pushed`, `ignored_file`.")

edit(API, "anything else, including a failed fetch or a killed child, is `unknown`. |",
     "anything else, including a failed fetch or a killed child, is `unknown`. Both forms push nothing when `sha` would publish a file ignored before a base switch (see `POST /v1/base-switch`): the versioned reply is `rejected` with the reason in `error` (`remote_tip` null if unreadable), the other fails with it. |")

# --- machine/test/base-switch.test.js -------------------------------------------------------
edit(TESTS, """async function pushesWithout(f) {
  assert.deepEqual(await f.call('check', { commit: f.head() }), { outcome: 'ready' });
  assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.equal(f.remote(BRANCH), f.head());
  assert.deepEqual(tracked(f, f.remote(BRANCH)).filter(name => Object.hasOwn(IGNORED, name)), []);
  onDisk(f);
}
""", """// The listed files that any commit reachable from any ref of `dir` names.
const inHistory = dir => [...new Set(run(dir, 'log', '--all', '--name-only', '--format=').split('\\n'))].filter(name => Object.hasOwn(IGNORED, name)).sort();
const gitPush = (f, args = ['origin', BRANCH], session = f.lead) => f.m.git(session, { operation: 'push', args });
async function pushesByGit(f, args, session) {
  const result = await gitPush(f, args, session);
  assert.equal(result.ok, true, result.stderr);
}
async function pushesWithout(f, finished = false) {
  if (finished) await pushesByGit(f);
  else {
    assert.deepEqual(await f.call('check', { commit: f.head() }), { outcome: 'ready' });
    assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  }
  assert.equal(f.remote(BRANCH), f.head());
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
}
const LEFT_OUT = 'Left out of the commit because they were ignored before the switch: ';
""")

OLD_FOLDER_START = """test('committing a folder or a pattern after a switch leaves out what was ignored before it', async () => {"""
OLD_NAMING_END = """test('without a switch, and after an aborted one, a folder is committed as before', async () => {"""
NEW_FOLDER = """test('committing a folder or a pattern after a switch leaves out and names what was ignored before it', async () => {
  for (const finished of [false, true]) {
    for (const [paths, skipped] of [[['conf'], 'conf/local.log'], [['.'], '.env, conf/local.log, out/x'], [[':(glob)conf/*'], 'conf/local.log']]) {
      const f = await movedWithIgnored();
      if (finished) await f.call('clear');
      const result = await commitPaths(f, paths);
      assert.equal(result.ok, true, result.stderr);
      assert.ok(result.stdout.includes(`${LEFT_OUT}${skipped}. `), result.stdout);
      assert.equal(run(f.worktree, 'diff', '--name-only', 'HEAD^', 'HEAD'), 'conf/app.txt', paths[0]);
      await pushesWithout(f, finished);
    }
  }
  const f = await movedWithIgnored();
  write(f.worktree, { 'conf/new.txt': 'new\\n' });
  assert.deepEqual(await committed(f, ['conf']), ['conf/app.txt', 'conf/new.txt']);
  await pushesWithout(f);
  // Git's own refusal of a wholly ignored folder.
  const tip = f.head();
  assert.equal((await commitPaths(f, ['out'])).ok, false);
  assert.equal(f.head(), tip);
});

test('a listed file staged by hand is taken out of a folder commit, and named', async () => {
  for (const finished of [false, true]) {
    const f = await movedWithIgnored();
    if (finished) await f.call('clear');
    run(f.worktree, 'add', '--', 'conf');
    const result = await commitPaths(f, ['conf']);
    assert.equal(result.ok, true, result.stderr);
    assert.ok(result.stdout.includes(`${LEFT_OUT}conf/local.log. `), result.stdout);
    assert.equal(run(f.worktree, 'diff', '--name-only', 'HEAD^', 'HEAD'), 'conf/app.txt');
    await pushesWithout(f, finished);
  }
  // Ten names at most; a file the new base ignores anyway is not one git would have committed.
  const f = await movedWithIgnored();
  write(f.worktree, { '.gitignore': 'out/\\n', ...Object.fromEntries(Array.from({ length: 12 }, (_, n) => [`m/${n + 10}.log`, 'x\\n'])) });
  const journalPath = path.join(f.stateDir, 'base-switches', `${ID}.json`);
  const saved = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  saved.members.primary.ignored.push('m/');
  fs.writeFileSync(journalPath, JSON.stringify(saved));
  const result = await commitPaths(f, ['m', '.gitignore']);
  assert.match(result.stdout, /: m\\/10\\.log, .*m\\/19\\.log and 2 more\\. /);
  assert.doesNotMatch((await commitPaths(f, ['.'])).stdout, /out\\/x/);
});

test('naming a file that was ignored before the switch commits it, and it can be published', async () => {
  const f = await movedWithIgnored();
  assert.deepEqual(await committed(f, ['conf/local.log']), ['conf/local.log']);
  // Named in an earlier commit, it now goes with its folder.
  write(f.worktree, { 'conf/local.log': 'more\\n' });
  assert.deepEqual(await committed(f, ['conf']), ['conf/app.txt', 'conf/local.log']);
  // Beside a folder too, also when staged by hand.
  run(f.worktree, 'add', '.env');
  assert.deepEqual(await committed(f, ['.', '.env']), ['.env']);
  assert.deepEqual(await f.call('check', { commit: f.head() }), { outcome: 'ready' });
  assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.deepEqual(inHistory(f.bare), ['.env', 'conf/local.log']);
  onDisk(f, { '.env': 'secret\\n', 'out/x': 'built\\n', 'conf/local.log': 'more\\n' });
});

test('a listed file staged by hand during a conflict is left out by --continue', async () => {
  const f = fixture(); ignoredConflict(f);
  await f.call('start');
  write(f.worktree, { 'a.txt': 'one\\nboth\\nthree\\n' });
  run(f.worktree, 'add', 'conf/local.log', 'a.txt');
  const moved = await f.call('continue');
  assert.deepEqual(moved.unstaged, ['conf/local.log'], JSON.stringify(moved));
  assert.equal(tracked(f, moved.tip).includes('conf/local.log'), false);
  await pushesWithout(f);
  assert.deepEqual(inHistory(f.repo), []);
});

test('a folder commit while stopped on conflicts keeps listed files out of every commit', async () => {
  const f = fixture(), before = ignoredConflict(f);
  assert.equal((await f.call('start')).outcome, 'conflicts');
  write(f.worktree, { 'conf/app.txt': 'resolving\\n' });
  run(f.worktree, 'add', 'conf/local.log');
  // Git refuses a partial commit during a cherry-pick; the staging has happened.
  assert.equal((await commitPaths(f, ['conf'])).ok, false);
  write(f.worktree, { 'a.txt': 'one\\nboth\\nthree\\n' });
  run(f.worktree, 'add', 'a.txt');
  run(f.worktree, '-c', 'core.editor=true', 'cherry-pick', '--continue');
  write(f.worktree, { 'conf/app.txt': 'by hand\\n' });
  assert.deepEqual(await committed(f, ['conf']), ['conf/app.txt']);
  const answer = await f.call('abort');
  assert.equal(answer.outcome, 'aborted', JSON.stringify(answer));
  assert.equal(f.head(), before);
  assert.equal(show(f, `${answer.ref}:conf/app.txt`), 'by hand');
  assert.deepEqual(inHistory(f.repo), []);
  onDisk(f);
});

// Raw git, as no command of the machine's would: a commit that adds a listed file.
const rawCommit = (f, ...paths) => { run(f.worktree, 'add', '-f', '--', ...paths); run(f.worktree, 'commit', '-q', '-m', 'raw'); };
async function refusesBoth(f, name) {
  for (const action of ['check', 'push']) {
    const answer = await f.call(action, { commit: f.head() });
    assert.deepEqual([answer.outcome, answer.code], ['refused', 'ignored_file'], JSON.stringify(answer));
    assert.ok(answer.reason.startsWith(`these commits add ${name}, which was ignored before the switch.`), answer.reason);
  }
  assert.equal(f.remote(BRANCH), '');
}

test('check and push refuse commits that add a listed file, until it is committed by name', async () => {
  for (const removed of [false, true]) {
    const f = await movedWithIgnored();
    rawCommit(f, 'conf/app.txt', 'conf/local.log');
    await refusesBoth(f, 'conf/local.log');
    if (removed) {
      run(f.worktree, 'rm', '-q', '--cached', 'conf/local.log');
      run(f.worktree, 'commit', '-q', '-m', 'take it out');
      await refusesBoth(f, 'conf/local.log');
    }
    const named = await commitPaths(f, ['conf/local.log']);
    assert.equal(named.ok, removed, 'a file already committed leaves nothing to commit');
    assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  }
});

test('a rename to a listed name and a file a merge alone adds are refused, and so is git failing to tell', async () => {
  const renamed = await movedWithIgnored();
  run(renamed.worktree, 'commit', '-q', '-am', 'edit');
  fs.rmSync(path.join(renamed.worktree, '.env'));
  run(renamed.worktree, 'mv', 'conf/app.txt', '.env');
  run(renamed.worktree, 'commit', '-q', '-m', 'rename');
  await refusesBoth(renamed, '.env');

  const merged = await movedWithIgnored();
  run(merged.worktree, 'commit', '-q', '-am', 'edit');
  run(merged.worktree, 'checkout', '-q', '-b', 'side', 'HEAD^');
  commit(merged.worktree, {}, 'side');
  run(merged.worktree, 'checkout', '-q', BRANCH);
  run(merged.worktree, 'merge', '-q', '--no-ff', '--no-commit', 'side');
  rawCommit(merged, '.env');
  assert.equal(run(merged.worktree, 'rev-list', '--count', '--min-parents=2', '-1', 'HEAD'), '1');
  await refusesBoth(merged, '.env');

  const f = await movedWithIgnored();
  run(f.worktree, 'commit', '-q', '-am', 'edit');
  const failing = async (program, args, options) => args.includes('--diff-merges=combined')
    ? { ok: false, status: 128, stdout: '', stderr: 'broken' } : commandAsync(program, args, options);
  const answer = await f.call('push', { commit: f.head() }, { commandAsync: failing });
  assert.equal(answer.code, 'ignored_file', JSON.stringify(answer));
  assert.match(answer.reason, /couldn't check.*broken/);
  assert.equal(f.remote(BRANCH), '');
});

test('after a finished switch, git push refuses such commits from every session and branch', async () => {
  const f = await movedWithIgnored();
  await f.call('clear');
  run(f.worktree, 'commit', '-q', '-am', 'edit');
  run(f.worktree, 'checkout', '-q', '-b', 'side');
  rawCommit(f, 'conf/local.log');
  run(f.worktree, 'checkout', '-q', BRANCH);
  const worktree = path.join(path.dirname(f.repo), 'worker');
  run(f.repo, 'worktree', 'add', '-q', '-b', `wc-${ID}-w1`, worktree, 'side');
  const worker = { name: `wc-${ID}-worker`, role: 'worker', thread_id: ID, worktree };
  const refuses = async (args, session) => {
    const result = await gitPush(f, args, session);
    assert.equal(result.ok, false, args.join(' '));
    assert.match(result.stderr, /^these commits add conf\\/local\\.log, which was ignored before the switch\\./);
  };
  await refuses(['origin', 'HEAD'], worker);
  await refuses(['origin', 'side:other']);
  await refuses(['origin', '+refs/heads/side']);
  await refuses(['--all', 'origin']);
  assert.equal(run(f.bare, 'for-each-ref', 'refs/heads/other', `refs/heads/${BRANCH}`), '');
  assert.deepEqual(inHistory(f.bare), []);
  await pushesByGit(f);
  // Named by the worker, it is the member's choice.
  write(worktree, { 'conf/local.log': 'log\\n' });
  await f.m.git(worker, { operation: 'commit', paths: ['conf/local.log'], message: 'Edit' });
  await pushesByGit(f, ['origin', 'side:other']);
});

test('both handoff pushes refuse such a commit and push nothing', async () => {
  const f = await movedWithIgnored();
  await f.call('clear');
  rawCommit(f, 'conf/local.log');
  const input = { action: 'push', thread_id: ID, project: f.repo, worktree: f.worktree, branch: BRANCH, sha: f.head() };
  const reply = await f.m.handoffAction({ ...input, export_id: 'e1', pre_push_remote_tip: null }, f.repo);
  assert.deepEqual([reply.result, reply.remote_tip, reply.drained, reply.export_id], ['rejected', null, true, 'e1'], JSON.stringify(reply));
  assert.match(reply.error, /these commits add conf\\/local\\.log/);
  await assert.rejects(f.m.handoffAction(input, f.repo), /these commits add conf\\/local\\.log/);
  assert.equal(f.remote(BRANCH), '');
});

test('nothing is refused for what the new base gained, without a switch, after an abort or for a named file', async () => {
  // main gains a listed name, and is merged in with a folder commit.
  const gained = await movedWithIgnored();
  await gained.call('clear');
  run(gained.worktree, 'commit', '-q', '-am', 'edit');
  gained.elsewhere('main', { 'conf/local.log': 'theirs\\n' }, 'main tracks the log');
  fs.rmSync(path.join(gained.worktree, 'conf/local.log'));
  run(gained.worktree, 'fetch', '-q', 'origin');
  run(gained.worktree, 'merge', '-q', '--no-ff', '--no-commit', 'origin/main');
  const merge = await commitPaths(gained, ['conf']);
  assert.equal(merge.ok, true, merge.stderr);
  assert.equal(tracked(gained, 'HEAD').includes('conf/local.log'), true);
  await pushesByGit(gained);

  const plain = fixture(); ignoring(plain);
  write(plain.worktree, IGNORED);
  rawCommit(plain, '.env');
  await pushesByGit(plain);

  const aborted = fixture(); ignoring(aborted);
  write(aborted.worktree, IGNORED);
  await aborted.call('start');
  assert.equal((await aborted.call('abort')).outcome, 'aborted');
  rawCommit(aborted, '.env');
  await pushesByGit(aborted);

  // A file named after one switch stays named through the next and its abort.
  const f = await finishedThen('rel');
  assert.deepEqual(await committed(f, ['.env']), ['.env']);
  assert.equal((await f.next('start')).outcome, 'moved');
  assert.deepEqual(await f.next('check', { commit: f.head() }), { outcome: 'ready' });
  assert.equal((await f.next('abort')).outcome, 'aborted');
  await pushesByGit(f);
  assert.deepEqual(inHistory(f.bare), ['.env']);
});

"""
TEST_SPAN = (OLD_FOLDER_START, OLD_NAMING_END, NEW_FOLDER)

# The older finished-switch test is now the `finished` half of the first one above.

# --- viewer/test/app-base-switch.test.js ----------------------------------------------------
edit(HUB, """test('a merged pull request whose branch was deleted is reported as merged; a moved branch is not',""",
     """test('--finish on a tip that adds a file ignored before the switch changes nothing and names it', { timeout: 90000 }, async t => {
  const f = await world(t, { ignore: '.env\\n' });
  fs.writeFileSync(path.join(f.members.main, '.env'), 'secret\\n');
  assert.equal((await f.to('main')).outcome, 'moved');
  f.git('add', '.env');
  f.git('commit', '-qm', 'raw');
  const result = await f.finish();
  assert.equal(result.ok, false);
  assert.match(result.message, /^The push did not happen: these commits add \\.env, which was ignored before the switch\\..*take it out of those commits\\. The switch is still pending/);
  assert.equal(f.prBase(), 'dev');
  assert.doesNotMatch(f.gh(), /pr edit/);
  assert.equal(f.remote(), f.heads.main);
  assert.ok((await f.read())._base_switch.primary);
});

test('a merged pull request whose branch was deleted is reported as merged; a moved branch is not',""")


def span(text, spec, file):
    start, end, new = spec
    assert text.count(start) == 1 and text.count(end) == 1, (file, start)
    a, b = text.index(start), text.index(end)
    assert a < b, (file, start)
    return text[:a] + new + text[b:]


results = {}
for file, edits in EDITS.items():
    text = open(file, encoding='utf-8').read()
    for old, new in edits:
        assert text.count(old) == 1, (file, old[:100], text.count(old))
        text = text.replace(old, new)
    if file == LIB:
        text = span(text, REPLACE_SPAN, file)
    if file == TESTS:
        text = span(text, TEST_SPAN, file)
    results[file] = text

for file, text in results.items():
    open(file, 'w', encoding='utf-8').write(text)
print('applied', ', '.join(results))
