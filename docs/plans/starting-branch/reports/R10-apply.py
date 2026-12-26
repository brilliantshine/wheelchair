#!/usr/bin/env python3
"""Task R10. Run once from the repository root: python3 -I docs/plans/starting-branch/reports/R10-apply.py"""
import pathlib

FILES = {}


def read(path):
    if path not in FILES:
        FILES[path] = pathlib.Path(path).read_text(encoding='utf-8')
    return FILES[path]


def sub(path, old, new):
    text = read(path)
    count = text.count(old)
    assert count == 1, f'{path}: expected one of {old!r}, found {count}'
    FILES[path] = text.replace(old, new)


def every(path, old, new, expected):
    text = read(path)
    count = text.count(old)
    assert count == expected, f'{path}: expected {expected} of {old!r}, found {count}'
    FILES[path] = text.replace(old, new)


def append(path, text):
    FILES[path] = read(path) + text


LIB = 'machine/lib/base-switch.js'
sub(LIB, r'''// switch; this journals each step before it happens, so a repeated request resumes it.
''', r'''// switch; this journals each step before it happens, so a repeated request resumes it. It also owns
// the list of files ignored before a change of base, which a round start saves here too.
''')
sub(LIB, r'''// A journal in one of these steps is only an answer kept for a repeated request.
const DONE = ['aborted', 'contained', 'cleared'];''', r'''// A journal in one of these steps is no switch under way: an answer kept for a repeated request, or
// the list a round start saved (`round`).
const DONE = ['aborted', 'contained', 'cleared', 'round'];''')
sub(LIB, r'''// stopped on conflicts too, and once finished: the new base still lacks the rules. An aborted or''', r'''// stopped on conflicts too, and once finished: the new base still lacks the rules. A round's list
// applies for the same reason. An aborted or''')
sub(LIB, r'''// Takes out of the index the kept-out files staged under''', r'''// Writes `rec` as member `key`'s record at `step`.
function saveRecord(service, id, key, rec, step) {
  rec.step = step;
  // Read again: the commit command saves names while a step runs, and a later change of base keeps them.
  const journal = read(service, id);
  const named = [...new Set([...(journal.members[key]?.named || []), ...(rec.named || [])])];
  if (named.length) rec.named = named;
  journal.members[key] = rec;
  write(service, id, journal);
}

// The one place the files ignored before a change of base are read and saved, for a switch and for a
// round start, while the checkout `rec.worktree` is still on the old base. They are added to the
// list in force for member `key`, and `rec` is saved with it at `step`. A folder is one entry only
// when a rule names the folder itself. `run` is `command` or `commandAsync`; answers git's result.
async function saveIgnored(run, service, id, key, rec, step, options) {
  const earlier = inForce(read(service, id).members[key]);
  const result = await keepingIgnored(run, rec.worktree, earlier, scratchFile(service, id, 'exclude'),
    ['status', '--porcelain', '-z', '--no-renames', '--ignored=matching', '--untracked-files=all'], { ...options, maxBuffer: MANY });
  if (!result.ok) return result;
  const ignored = names(result.stdout).filter(line => line.startsWith('!! ')).map(line => line.slice(3));
  rec.ignored = [...new Set([...earlier, ...ignored])];
  saveRecord(service, id, key, rec, step);
  return result;
}

// Takes out of the index the kept-out files staged under''')
sub(LIB, r'''  // Only the checkout the switch moved holds the files ignored before it.''', r'''  // Only the checkout that moved holds the files ignored before it did.''')
sub(LIB, r'''because they were ignored before the switch: ''', r'''because they were ignored before the thread moved to another base: ''')
sub(LIB, r'''these commits for files ignored before the switch (''', r'''these commits for files ignored before the thread moved to another base (''')
sub(LIB, r'''ignored before the switch. Committing a file by name''', r'''ignored before the thread moved to another base. Committing a file by name''')
sub(LIB, r'''// The refusal for a `git push` with `args`: HEAD and every source the arguments name are read.''', r'''// The refusal for publishing from `cwd`, by `git push` with `args` or by a pull request (no `args`):
// HEAD and every source the arguments name are read.''')
sub(LIB, r'''  let journal, rec;
''', r'''  let rec;
''')
sub(LIB, r'''  const save = step => {
    rec.step = step;
    // Read again: the commit command saves names while a step runs, and a later switch keeps them.
    journal = read(service, id);
    const named = [...new Set([...(journal.members[key]?.named || []), ...(rec.named || [])])];
    if (named.length) rec.named = named;
    journal.members[key] = rec;
    write(service, id, journal);
    fault?.(step);
  };''', r'''  const save = step => {
    saveRecord(service, id, key, rec, step);
    fault?.(step);
  };''')
# A file committed by name is part of the thread's change, also when an earlier list holds it.
sub(LIB, r'''  const wasIgnored = name => listed(rec.ignored || [], name);''', r'''  const wasIgnored = name => keptOut(rec, name);''')
sub(LIB, r'''    // A wholly ignored folder is one entry.
    const ignored = names(await looking(['ls-files', '-o', '-i', '--exclude-standard', '--directory', '-z']));
    Object.assign(rec, { branch, before, remote_tip: found.remote, base: found.target, common, commits, ignored,''', r'''    Object.assign(rec, { branch, before, remote_tip: found.remote, base: found.target, common, commits,''')
sub(LIB, r'''    journal = read(service, id);
    const slot''', r'''    const journal = read(service, id);
    const slot''')
sub(LIB, r'''      // `prepare` works with the previous list in force, then saves its own as `ignored`.
      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree, kept: inForce(saved), ignored: inForce(saved) };
      const refusal = await prepare();
      if (refusal) return refusal;
      save('backup');
''', r'''      // `prepare` works with the previous list in force; what is ignored now is then added to it.
      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree, kept: inForce(saved), ignored: inForce(saved),
        ...(saved?.named ? { named: saved.named } : {}) };
      const refusal = await prepare();
      if (refusal) return refusal;
      const read = await saveIgnored(commandAsync, service, id, key, rec, 'backup', { env: env(), timeout: 120000 });
      if (!read.ok) throw new Error(read.stderr.trim() || 'git status failed');
      fault?.('backup');
''')
sub(LIB, r'''module.exports = { run, pending, preparing, guardRound, stage, savingGit, publishRefusal, pushRefusal };''', r'''module.exports = { run, pending, preparing, guardRound, stage, savingGit, saveIgnored, publishRefusal, pushRefusal };''')

ROUND = 'machine/lib/thread-round.js'
sub(ROUND, r'''          journal.members[m.alias] = { base: base.stdout.trim(), tip, kept, step: 'base' };''', r'''          // Compared with the base recorded for the member; with none recorded it counts as another.
          const moves = baseBranch !== (lead.repos ? lead.repos[m.alias].default_branch : lead.default_branch);
          journal.members[m.alias] = { base: base.stdout.trim(), tip, kept, step: 'base', ...(moves ? { moved_to: baseBranch } : {}) };''')
sub(ROUND, r'''        rec.step = 'switching'; write(`checkout:${m.alias}`);''', r'''        // Listed while the old base is still checked out, and after the save, which used the earlier list.
        if (rec.moved_to) {
          const listed = await require('./base-switch').saveIgnored(commandAsync, service, input.thread_id, m.alias, { worktree: m.worktree }, 'round', { timeout: 120000 });
          if (!listed.ok) return refuse('status failed');
          write(`listed:${m.alias}`);
        }
        rec.step = 'switching'; write(`checkout:${m.alias}`);''')
sub(ROUND, r'''        const base = input.bases?.[m.alias];
        if (!base) continue;''', r'''        // A base named for the member, or the default it moved to.
        const base = input.bases?.[m.alias] || journal.members[m.alias].moved_to;
        if (!base) continue;''')

SERVICE = 'machine/service.js'
sub(SERVICE, r'''    if (operation === 'push') {
      const refusal = await require('./lib/base-switch').pushRefusal(this, session.thread_id, member, cwd, args, commandAsync);
      result = refusal ? { ok: false, status: 1, stdout: '', stderr: `${refusal}.\n` } : run('git', ['push', ...args]);
    }
    if (operation === 'pr') {
      const argv = base ? prBaseArgs(args, base) : args;
      result = (base && await failedBase()) || run('gh', ['pr', 'create', ...argv]);
    }''', r'''    if (operation === 'push' || operation === 'pr') {
      // A pull request can publish the branch too, so it gets the push's check, on HEAD.
      const refusal = await require('./lib/base-switch').pushRefusal(this, session.thread_id, member, cwd, operation === 'push' ? args : [], commandAsync);
      if (refusal) result = { ok: false, status: 1, stdout: '', stderr: `${refusal}.\n` };
      else if (operation === 'push') result = run('git', ['push', ...args]);
      else {
        const argv = base ? prBaseArgs(args, base) : args;
        result = (base && await failedBase()) || run('gh', ['pr', 'create', ...argv]);
      }
    }''')

API = 'machine/API.md'
sub(API, 'A file ignored when the switch began stays on disk through everything,', 'A file on the list stays on disk through everything,')
sub(API, 'The list holds for `commit` and `push` on the git route and for the handoff pushes while the switch is under way,', 'The list is what `git status --ignored=matching` reports when the switch begins (a folder is one entry only when a rule names the folder itself), added to the list already in force; a list never replaces an earlier one. A round start that changes a member\'s base saves it the same way (see `POST /v1/thread-round`). The list holds for `commit`, `push` and `pr` on the git route and for the handoff pushes while the switch is under way,')
sub(API, 'abort and switch again while the switch is under way, ask the user once it is finished. `git` `push` and the handoff pushes give the same text.', 'abort and switch again while the switch is under way, ask the user once it is finished or after a round. `git` `push` and `pr` and the handoff pushes give the same text.')
sub(API, 'After a base switch, a file ignored before it and not committed by name is not unsaved work:', 'A member whose base changes, whether the new one is named or is the default, compared with the base recorded for it (none recorded counts as a change), has its ignored files listed after that save and before its checkout moves, added to the list of `POST /v1/base-switch`; that record is not a pending switch. The base it moved to is then recorded for the lead. A listed file not committed by name is not unsaved work:')
sub(API, 'After a base switch of the member (see `POST /v1/base-switch`), also while it is stopped on conflicts, a listed file is one ignored before the switch.', 'After a base switch of the member (see `POST /v1/base-switch`), also while it is stopped on conflicts, or a round start that changed its base, a listed file is one ignored before the thread moved.')
sub(API, 'In the switched checkout,', 'In the checkout that moved,')
sub(API, 'After a finished switch, `push` is refused (`ok: false`, reason in `stderr`) when `HEAD` or a source the arguments name', 'After a finished switch or such a round, `push` and `pr` are refused (`ok: false`, reason in `stderr`; `gh` is not run) when `HEAD` or, for `push`, a source the arguments name')
sub(API, 'Both forms push nothing when `sha` would publish a file ignored before a base switch', 'Both forms push nothing when `sha` would publish a file ignored before the thread moved to another base')

LEAD = 'protocol/app/lead.md'
sub(LEAD, 'A push (`--finish` or `wc.js git push`) or a handoff is refused when a commit adds a file that was ignored before the switch.', 'A push (`--finish` or `wc.js git push`), `wc.js git pr` or a handoff is refused when a commit adds a file that was ignored before the thread moved to another base, by a switch or by a new round.')
sub(LEAD, 'For a private file, run `--abort` and switch again while the switch is pending; after a finished switch, stop and ask the user.', 'For a private file, run `--abort` and switch again while a switch is pending; after a finished switch or a round, stop and ask the user.')

GUIDE = 'docs/guide/threads.md'
sub(GUIDE, 'Work merged in earlier rounds does not come along to a different branch.\n', 'Work merged in earlier rounds does not come along to a different branch. Files that only the old branch ignored, such as a `.env`, stay in the checkout, and are committed or published only if one is committed by name, which is meant only for a file you want to share. The same holds when a round moves because the project\'s default branch changed.\n')

TESTS = 'machine/test/base-switch.test.js'
every(TESTS, 'ignored before the switch: ', 'ignored before the thread moved to another base: ', 1)
every(TESTS, '${were} ignored before the switch. Committing', '${were} ignored before the thread moved to another base. Committing', 1)
sub(TESTS, r'''async function newRound(f) {
  const result = await require('../lib/thread-round').startRound(f.m, { operation: 'round', thread_id: ID, n: 2, from: BRANCH, to: NEXT,
    project: f.repo, slug: null, heads: { primary: f.head() } }, { command: commandSync, commandAsync });
  assert.equal(result.outcome, 'finished', JSON.stringify(result));''', r'''const startRound = (f, extra = {}, deps = {}) => require('../lib/thread-round').startRound(f.m, { operation: 'round', thread_id: ID, n: 2, from: BRANCH, to: NEXT,
  project: f.repo, slug: null, heads: { primary: f.head() }, ...extra }, { command: commandSync, commandAsync, ...deps });
async function newRound(f, extra) {
  const result = await startRound(f, extra);
  assert.equal(result.outcome, 'finished', JSON.stringify(result));''')
append(TESTS, r'''
// The member records of the thread's journal; none when nothing was ever saved.
const records = f => fs.existsSync(path.join(f.stateDir, 'base-switches', `${ID}.json`)) ? JSON.parse(journal(f)).members : {};
const ignoredList = (f, key = 'primary') => [...records(f)[key].ignored].sort();
const changed = f => run(f.worktree, 'diff', '--name-only', 'HEAD^', 'HEAD').split('\n').sort();
// `rel` is main as it is now, with no ignore rule; then main gets `rules`.
function branchesAfter(f, rules) {
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/rel');
  if (rules) f.elsewhere('main', { '.gitignore': rules }, 'main ignores others');
}

test('a round start on a named base, or on a new project default, keeps what was ignored before it out of commits and pushes', async () => {
  for (const bases of [{ primary: 'main' }, undefined]) {
    const f = fixture(); ignoring(f);
    write(f.worktree, IGNORED);
    await newRound(f, bases && { bases });
    assert.equal(f.lead.default_branch, 'main');
    write(f.worktree, { 'conf/new.txt': 'new\n' });
    const folder = await commitPaths(f, ['conf']);
    assert.ok(folder.stdout.includes(`${LEFT_OUT}conf/local.log. ${NAMING}\n`), folder.stdout + folder.stderr);
    assert.deepEqual(changed(f), ['conf/new.txt']);
    write(f.worktree, { 'new.txt': 'new\n' });
    const all = await commitPaths(f, ['.']);
    assert.ok(all.stdout.includes(`${LEFT_OUT}.env, conf/local.log, out/x. `), all.stdout + all.stderr);
    assert.deepEqual(changed(f), ['new.txt']);
    await pushesByGit(f, ['origin', NEXT]);
    assert.equal(f.remote(NEXT), f.head());
    assert.deepEqual(inHistory(f.bare), []);
    onDisk(f);
    // A further round on that base saves nothing new.
    const saved = records(f);
    write(f.worktree, { 'later.log': 'log\n' });
    fs.appendFileSync(path.join(run(f.worktree, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'info', 'exclude'), 'later.log\n');
    assert.equal((await startRound(f, { operation: 'again', n: 3, from: NEXT, to: `wc/more-r3/${ID}`, ...(bases ? { bases } : {}) })).outcome, 'finished');
    assert.deepEqual(records(f), saved);
  }
});

test('after a round that changed the base, a raw commit of a listed file is refused by push, both handoff pushes and pr', async t => {
  const f = await (async () => { const made = fixture(); ignoring(made); write(made.worktree, IGNORED); await newRound(made, { bases: { primary: 'main' } }); return made; })();
  const bin = path.join(path.dirname(f.repo), 'bin'), log = path.join(bin, 'gh.log');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho "$*" >> '${log}'\n`, { mode: 0o755 });
  const before = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${before}`;
  t.after(() => { process.env.PATH = before; });
  rawCommit(f, '.env');
  const expected = refusalOf(`.env (commit ${short(f)})`, 'was', ASK);
  for (const operation of ['push', 'pr']) {
    const result = await f.m.git(f.lead, { operation, args: operation === 'push' ? ['origin', NEXT] : [] });
    assert.deepEqual([result.ok, result.stderr], [false, `${expected}.\n`], operation);
  }
  const input = { action: 'push', thread_id: ID, project: f.repo, worktree: f.worktree, branch: NEXT, sha: f.head() };
  const reply = await f.m.handoffAction({ ...input, export_id: 'e1', pre_push_remote_tip: null }, f.repo);
  assert.deepEqual([reply.result, reply.error], ['rejected', expected], JSON.stringify(reply));
  await assert.rejects(f.m.handoffAction(input, f.repo), { message: expected });
  assert.equal(fs.existsSync(log), false, 'gh was not called');
  assert.equal(f.remote(NEXT), '');
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
  // Already committed, so there is nothing to commit; the name is saved all the same.
  assert.equal((await commitPaths(f, ['.env'])).ok, false);
  const made = await f.m.git(f.lead, { operation: 'pr', args: [] });
  assert.equal(made.ok, true, made.stderr);
  assert.match(fs.readFileSync(log, 'utf8'), /^pr create --base main/);
  await pushesByGit(f, ['origin', NEXT]);
  assert.deepEqual(inHistory(f.bare), ['.env']);
});

test('a round after a switch and a switch after a round keep both lists and the names committed by name', async () => {
  const rules = '.env\nshared.cfg\n';
  const files = { '.env': 'secret\n', 'shared.cfg': 'shared\n' };
  const kept = { '.env': 'secret\n', 'other.key': 'key\n' };
  const leftOut = async f => {
    write(f.worktree, { 'new.txt': 'new\n', 'shared.cfg': 'again\n' });
    const result = await commitPaths(f, ['.']);
    assert.ok(result.stdout.includes(`${LEFT_OUT}.env, other.key. `), result.stdout + result.stderr);
    assert.deepEqual(changed(f), ['new.txt', 'shared.cfg']);
    assert.deepEqual(ignoredList(f), ['.env', 'other.key', 'shared.cfg']);
    onDisk(f, kept);
  };

  const first = fixture(); ignoring(first, rules); branchesAfter(first, 'other.key\n');
  write(first.worktree, files);
  assert.equal((await first.call('start')).outcome, 'moved');
  await first.call('clear');
  assert.deepEqual(await committed(first, ['shared.cfg']), ['shared.cfg']);
  write(first.worktree, { 'other.key': 'key\n' });
  await newRound(first, { bases: { primary: 'rel' } });
  await leftOut(first);
  await pushesByGit(first, ['origin', NEXT]);
  assert.deepEqual(run(first.bare, 'ls-tree', '-r', '--name-only', NEXT).split('\n').filter(name => Object.hasOwn(kept, name)), []);

  const second = fixture(); ignoring(second, rules); branchesAfter(second, 'other.key\n');
  write(second.worktree, files);
  await newRound(second, { bases: { primary: 'main' } });
  write(second.worktree, { 'other.key': 'key\n', 'a.txt': 'one\nthread\nthree\n' });
  assert.deepEqual(await committed(second, ['a.txt', 'shared.cfg']), ['a.txt', 'shared.cfg']);
  second.elsewhere('rel', { 'a.txt': 'one\nrel\nthree\n' }, 'rel edits two');
  const next = (action, extra = {}) => second.call(action, { operation: 'op2', from_base: 'main', to_base: 'rel', ...extra });
  const stopped = await next('start');
  assert.equal(stopped.outcome, 'conflicts', JSON.stringify(stopped));
  write(second.worktree, { 'a.txt': 'one\nboth\nthree\n' });
  const moved = await next('continue');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  assert.equal(tracked(second, moved.tip).includes('shared.cfg'), true, 'a file committed by name stays in the change');
  await leftOut(second);
});

// A thread of two repositories; the lead's checkout of `a` is the fixture's.
function twoMembers() {
  const f = fixture(), second = repository(path.dirname(f.repo), 'two');
  const members = [{ alias: 'a', path: f.repo, default_branch: 'dev', base_branch: 'dev' }, { alias: 'b', path: second.repo, default_branch: 'dev', base_branch: 'dev' }];
  Object.assign(f.lead, { multi_repo: { id: 'group', primary: 'a', repos: members }, primary_worktree: f.worktree,
    repos: { a: { path: f.repo, worktree: f.worktree, branch: BRANCH, default_branch: 'dev' }, b: { path: second.repo, worktree: second.worktree, branch: BRANCH, default_branch: 'dev' } } });
  const round = (bases, deps) => startRound(f, { project: 'multi:group', multi_repo: { id: 'group', primary: 'a' }, heads: { a: f.head(), b: run(second.worktree, 'rev-parse', 'HEAD') }, bases }, deps);
  const commitIn = async (alias, paths) => f.m.git(f.lead, { operation: 'commit', repo: alias, paths, message: 'Edit' });
  return { f, second, round, commitIn };
}

test('only the repository that changes base gets a list', async () => {
  const { f, second, round, commitIn } = twoMembers();
  ignoring(f);
  write(f.worktree, IGNORED);
  fs.appendFileSync(path.join(second.repo, '.git', 'info', 'exclude'), '.env\n');
  write(second.worktree, { '.env': 'secret\n' });
  assert.equal((await round({ a: 'main', b: 'dev' })).outcome, 'finished');
  assert.deepEqual(Object.keys(records(f)), ['a']);
  write(f.worktree, { 'new.txt': 'new\n' });
  assert.equal((await commitIn('a', ['.'])).ok, true);
  assert.deepEqual(changed(f), ['new.txt']);
  const pushed = await f.m.git(f.lead, { operation: 'push', repo: 'a', args: ['origin', NEXT] });
  assert.equal(pushed.ok, true, pushed.stderr);
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
});

test('a round refused by a later repository keeps the earlier list in force', async () => {
  const { f, second, round, commitIn } = twoMembers();
  ignoring(f);
  write(f.worktree, IGNORED);
  branchesAfter(f);
  assert.equal((await f.call('start', { alias: 'a', project: 'multi:group' })).outcome, 'moved');
  await f.call('clear', { alias: 'a', project: 'multi:group' });
  const failing = (bin, args, options) => args[1] === second.worktree && args.includes('checkout') && args.includes('-b')
    ? { ok: false, status: 1, stdout: '', stderr: 'failed' } : commandSync(bin, args, options);
  assert.equal((await round({ a: 'rel', b: 'dev' }, { command: failing })).outcome, 'refused');
  assert.equal(f.branch(), BRANCH);
  assert.deepEqual(ignoredList(f, 'a'), ['.env', 'conf/local.log', 'out/']);
  write(f.worktree, { 'new.txt': 'new\n' });
  assert.equal((await commitIn('a', ['.'])).ok, true);
  assert.deepEqual(changed(f), ['new.txt']);
  onDisk(f);
});

test('after archive, a push of the WIP commit from a reopened checkout is refused', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, IGNORED);
  await newRound(f, { bases: { primary: 'main' } });
  const archived = await f.m.teardownWorktrees([{ ...f.lead, created_worktree: true }]);
  assert.deepEqual(archived.removed, [f.worktree], JSON.stringify(archived));
  run(f.repo, 'worktree', 'add', '-q', f.worktree, NEXT);
  assert.equal(run(f.worktree, 'log', '-1', '--format=%s'), 'WIP: archived');
  const result = await gitPush(f, ['origin', NEXT]);
  assert.equal(result.ok, false);
  assert.match(result.stderr, /^these commits add .*\.env \(commit .*ignored before the thread moved to another base/);
  assert.equal(f.remote(NEXT), '');
  assert.deepEqual(inHistory(f.bare), []);
  onDisk(f);
});

test('a round stopped after the list was saved, or after the checkout moved, keeps the first list', async () => {
  for (const step of ['listed:primary', 'switched:primary']) {
    const f = fixture(); ignoring(f);
    f.elsewhere('main', { '.gitignore': 'main-only.ign\n' }, 'main ignores others');
    write(f.worktree, IGNORED);
    const bases = { primary: 'main' };
    await assert.rejects(startRound(f, { bases }, { fault: saved => { if (saved === step) throw new Error('stopped'); } }), /stopped/);
    const first = records(f).primary.ignored;
    assert.deepEqual([...first].sort(), ['.env', 'conf/local.log', 'out/']);
    // Ignored by the new base only, so a second reading from there would add it.
    if (step === 'switched:primary') write(f.worktree, { 'main-only.ign': 'theirs\n' });
    assert.equal((await startRound(f, { bases })).outcome, 'finished', step);
    assert.deepEqual(records(f).primary.ignored, first, step);
    write(f.worktree, { 'new.txt': 'new\n' });
    assert.equal((await commitPaths(f, ['.'])).ok, true);
    assert.equal(changed(f).some(name => Object.hasOwn(IGNORED, name)), false);
    await pushesByGit(f, ['origin', NEXT]);
    assert.deepEqual(inHistory(f.bare), []);
    onDisk(f);
  }
});

test('a round on the same base saves no list, so a file no longer ignored on purpose is committed', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, IGNORED);
  await newRound(f, { bases: { primary: 'dev' } });
  assert.deepEqual(records(f), {});
  write(f.worktree, { '.gitignore': '.env\nout/\n' });
  assert.deepEqual(await committed(f, ['.']), ['.gitignore', 'conf/local.log']);
});

test('after a round, no switch is pending, and a push and a new switch go ahead', async () => {
  const f = fixture(); ignoring(f); branchesAfter(f);
  write(f.worktree, IGNORED);
  await newRound(f, { bases: { primary: 'main' } });
  assert.deepEqual([baseSwitch.pending(f.m, ID), baseSwitch.preparing(f.m, ID)], [false, false]);
  const extra = { operation: 'op2', from_base: 'main', to_base: 'rel' };
  assert.deepEqual(await f.call('status', extra), { outcome: 'status', step: null, pending: false });
  assert.deepEqual(await f.call('check', extra), { outcome: 'ready' });
  assert.equal((await f.call('continue', extra)).code, 'not_pending');
  assert.equal((await f.call('push', { ...extra, commit: f.head() })).code, 'not_pending');
  await pushesByGit(f, ['origin', NEXT]);
  const moved = await f.call('start', extra);
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  onDisk(f);
});

test('a folder that only held ignored files is listed file by file, after a switch or a round', async () => {
  const odd = { 'conf/sp ace.log': 'a\n', 'conf/qu"ote.log': 'b\n', 'conf/new\nline.log': 'c\n' };
  for (const move of ['switch', 'round']) {
    const f = fixture(); ignoring(f, '.env\nout/\n*.log\n*.nest\n');
    f.elsewhere('main', { 'conf/app.txt': 'app\n' }, 'main tracks the folder');
    write(f.worktree, { ...IGNORED, ...odd });
    run(f.worktree, 'init', '-q', 'x.nest');
    if (move === 'round') await newRound(f, { bases: { primary: 'main' } });
    else {
      assert.equal((await f.call('start')).outcome, 'moved');
      await f.call('clear');
    }
    assert.deepEqual(ignoredList(f), ['.env', 'conf/local.log', ...Object.keys(odd), 'out/', 'x.nest/'].sort(), move);
    write(f.worktree, { 'conf/app.txt': 'edited\n', 'conf/new.txt': 'new\n' });
    assert.deepEqual(await committed(f, ['conf']), ['conf/app.txt', 'conf/new.txt'], move);
    await pushesByGit(f, ['origin', move === 'round' ? NEXT : BRANCH]);
    assert.deepEqual(inHistory(f.bare), []);
    onDisk(f, { ...IGNORED, ...odd });
  }
});
''')

HUB = 'viewer/test/app-base-switch.test.js'
every(HUB, 'ignored before the switch', 'ignored before the thread moved to another base', 1) if False else None
sub(HUB, r'''Left out of the commit because they were ignored before the switch: \\.env\\. These''' if False else r'''  assert.match(moved.message, /Left out of the commit because''', r'''  assert.match(moved.message, /Left out of the commit because''')
sub(HUB, r'''which was ignored before the switch. Committing''', r'''which was ignored before the thread moved to another base. Committing''')
append(HUB, r'''
test('a round started on another base keeps what only the old one ignored off GitHub', { timeout: 90000 }, async t => {
  const f = await world(t, { ignore: '.env\n' });
  const env = path.join(f.members.main, '.env');
  fs.writeFileSync(env, 'secret\n');
  f.pr({ state: 'MERGED' });
  // The user's request, the lead's question with a round option, the press and its delivery.
  await f.edit(thread => (thread.follow_through ||= []).push({ id: 'request', kind: 'chat', text: 'More please', input_id: 'input-request', at: '2026-01-01T12:00:00Z',
    lead: f.lead, submit_id: 's-request', proof: 'proof-request', state: 'confirmed', budget: 1, waits: [], receipts: ['proof-request'] }));
  const question = await f.hub.acceptCard({ thread_id: f.id, session: f.lead, kind: 'question', fits: 'Next', question: 'Where?', why: 'Close', leaning: 'keep',
    options: [{ id: 'keep', label: 'Keep it', consequence: 'Same thread' }, { id: 'leave', label: 'Leave it', consequence: 'Nothing' }],
    consent: { record: 'request', proof: 'proof-request', actions: { keep: 'round', leave: 'none' } },
    round: { option: 'keep', when: 'now', title: 'Next', work: 'fix', summary: 'Next fix', base: ['main'] } });
  await f.hub.press(f.id, question.id, { action: 'picked', value: 'Keep it' });
  let record;
  await f.edit(thread => {
    const follow = require('../app/follow-through.js');
    const lead = thread.sessions.find(s => s.name === f.lead), entry = lead.queue.find(item => item.follow?.card_id === question.id);
    entry.submit_id = `submit-${entry.id}`;
    record = follow.reserve(thread, lead, entry);
    follow.publish(thread, lead, entry, record, entry.text);
    if (record.state === 'pending') record.state = 'confirmed';
    record.delivered_at = new Date().toISOString();
    lead.queue = thread.queues[lead.name] = lead.queue.filter(item => item !== entry);
    record = structuredClone(record);
  });
  const started = await require('../app/round-start.js').start(f.hub, f.id, f.lead, { record: record.id, proof: record.proof, title: 'Next', work: 'fix', base: ['main'] });
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal(f.git('symbolic-ref', '--short', 'HEAD'), started.branch);
  assert.equal(f.session().default_branch, 'main');
  fs.writeFileSync(path.join(f.members.main, 'fix'), 'fix\n');
  const git = input => f.context.instance.git(f.session(), input);
  const committed = await git({ operation: 'commit', paths: ['.'], message: 'fix' });
  assert.equal(committed.ok, true, committed.stderr);
  assert.match(committed.stdout, /ignored before the thread moved to another base: \.env\./);
  const pushed = await git({ operation: 'push', args: ['origin', started.branch] });
  assert.equal(pushed.ok, true, pushed.stderr);
  const published = gitIn(path.join(f.root, 'origin.git'), 'ls-tree', '-r', '--name-only', started.branch).split('\n');
  assert.deepEqual([published.includes('fix'), published.includes('.env')], [true, false]);
  assert.equal(fs.readFileSync(env, 'utf8'), 'secret\n');
});
''')

for path, text in FILES.items():
    pathlib.Path(path).write_text(text, encoding='utf-8')
print('applied', len(FILES), 'files')
