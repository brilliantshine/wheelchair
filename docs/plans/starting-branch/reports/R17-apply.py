#!/usr/bin/env python3
# R17: run from the repository root. Each old text must occur exactly once.
import pathlib

pending = {}


def sub(path, old, new):
    text = pending.get(path) or pathlib.Path(path).read_text()
    count = text.count(old)
    assert count == 1, f'{path}: expected once, found {count}: {old[:80]!r}'
    pending[path] = text.replace(old, new)


LIB = 'machine/lib/base-switch.js'

sub(LIB, r"""// What the tree of a commit holds: each name with `<mode> <object>`.
const treeArgs = (cwd, commit) => ['-C', cwd, 'ls-tree', '-r', '-z', commit];
""", r"""// How the check of what is published or brought in reads git: the objects as they are, since a push
// sends them so, whatever a replace ref says.
const asStored = cwd => ['--no-replace-objects', '-C', cwd];

// What the tree of a commit holds: each name with `<mode> <object>`.
const treeArgs = (cwd, commit) => [...asStored(cwd), 'ls-tree', '-r', '-z', commit];
""")

start = "// The listed files that commits add, each with the short hash"
end = "const unchecked = reason =>"
text = pathlib.Path(LIB).read_text()
old = text[text.index(start):text.index(end)]
sub(LIB, old, r"""// The listed files that commits add, each with the short hash of a commit that does: every commit of
// `log`, or each of `commits` against its parent number `mainline`, where `revert` takes it from the
// commit back to that parent. A rename adds its new name; a merge in a log adds a file at least one
// parent lacks whose contents or mode match no parent.
// Answers `{found, touched}`, or `{failed}` with git's words. `touched` is every listed file added or
// changed: `commit` to name, `source` whose contents arrive, and whether it `adds` the file.
async function additions(run, cwd, rec, { log, commits = [], mainline, revert }) {
  const git = args => run('git', [...asStored(cwd), ...args], { maxBuffer: MANY });
  // Each name with the commits that add it, the oldest last.
  const found = new Map(), touched = [];
  const note = (name, commit, source, status) => {
    if (!listed(inForce(rec), name) || !/[^D]/.test(status)) return;
    const adds = status.includes('A');
    touched.push({ name, commit, source, adds });
    if (adds) found.set(name, [...(found.get(name) || []), commit]);
  };
  if (log) {
    // git lists a merge's file only when it differs from every parent, with a status per parent.
    const result = await git(['-c', 'log.showRoot=true', 'log', '-z', '--format=%x01%h', '--raw', '--no-renames',
      '--diff-merges=combined', ...log, '--']);
    if (!result.ok) return { failed: result.stderr };
    let commit, status;
    for (const token of names(result.stdout)) {
      if (status !== undefined) {
        note(token, commit, commit, status);
        status = undefined;
      } else if (token.startsWith('\x01')) commit = token.slice(1);
      else status = token.slice(token.lastIndexOf(' ') + 1);
    }
  }
  for (const commit of commits) {
    const parent = `${commit}^${mainline || 1}`;
    const has = (await git(['rev-parse', '-q', '--verify', parent])).ok;
    // Reverting a root commit only removes.
    if (revert && !has) continue;
    const result = await git(['diff-tree', '-r', '-z', '--name-status', '--no-renames',
      ...(!has ? ['--root', '--no-commit-id', commit] : revert ? [commit, parent] : [parent, commit])]);
    if (!result.ok) return { failed: result.stderr };
    const tokens = names(result.stdout);
    for (let i = 0; i < tokens.length; i += 2) note(tokens[i + 1], commit, revert ? parent : commit, tokens[i]);
  }
  return { found, touched };
}

""")

sub(LIB, r"""  const result = await run('git', ['-C', cwd, '--literal-pathspecs', 'ls-tree',""", r"""  const result = await run('git', [...asStored(cwd), '--literal-pathspecs', 'ls-tree',""")

sub(LIB, r"""// The refs git push takes a source `HEAD` for, sending what they hold instead of the checkout.
const NAMED_HEAD = ['refs/HEAD', 'refs/tags/HEAD', 'refs/heads/HEAD', 'refs/remotes/HEAD'];

// The refusal for publishing from `cwd`, by `git push` with `args` or by a pull request (`args`
// null). With files protected, a push of any other form is refused; what is left sends `HEAD`.
async function pushRefusal(service, id, key, cwd, args, run) {
  if (!THREAD.test(id) || !inForce(read(service, id).members[key]).length) return null;
  if (args) {""", r"""// Publishing from `cwd`, by `git push` with `args` or by a pull request (`args` null): `{refusal}`,
// or `{args}` to run git with. With files protected, a push of any other form is refused; what is
// left sends `HEAD`, and names the checked-out branch in full, so that no ref git could take the
// source for is sent instead.
async function pushRefusal(service, id, key, cwd, args, run) {
  if (!THREAD.test(id) || !inForce(read(service, id).members[key]).length) return { args };
  let sent = args;
  if (args) {""")

sub(LIB, r"""    const branch = head.ok ? head.stdout.trim().replace(/^refs\/heads\//, '') : null;
""", r"""    const ref = head.ok ? head.stdout.trim() : '';
    const branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : null;
""")

old = text[text.index("    const source = namedPush(args, branch);"):text.index("// The revisions `git merge`, `cherry-pick` or `revert`")]
sub(LIB, old, r"""    const source = namedPush(args, branch);
    if (!source) {
      return { refusal: `files ${BEFORE} are protected here, so the only push allowed is \`wc.js git push -u origin HEAD:${branch || '<branch>'}${member}\`. Another push needs the lead to post a \`command\` card for the user` };
    }
    if (!branch) return { refusal: `files ${BEFORE} are protected here, and no branch is checked out, so nothing is pushed. Check out the branch first` };
    const spec = args.filter(arg => !PUSH_OPTIONS.includes(arg))[1];
    const [, destination] = spec.split(':');
    // Without a destination, git sends `HEAD` to the branch's own name, and maps a branch as configured.
    const full = destination !== undefined ? `${ref}:${destination}` : source === 'HEAD' ? `${ref}:${ref}` : ref;
    const at = args.lastIndexOf(spec);
    sent = args.map((arg, i) => i === at ? full : arg);
  }
  const refusal = await publishRefusal(service, id, key, cwd, ['HEAD'], run);
  return refusal ? { refusal } : { args: sent };
}

""")

# revisionsIn and bringRefusal.
old = text[text.index("// The revisions `git merge`, `cherry-pick` or `revert`"):text.index("// A round start and a switch start never run side by side")]
sub(LIB, old, r"""// The revisions `git merge`, `cherry-pick` or `revert` with `args` names, the parent `-m` picks,
// whether a merge is a squash, and whether an option has git read commits that no argument names.
// Null when the arguments only go on with or give up what was begun.
function revisionsIn(operation, args) {
  const revisions = [];
  let mainline, squash = false, unnamed = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (['--abort', '--continue', '--skip', '--quit'].includes(arg)) return null;
    if (arg === '-') revisions.push('@{-1}');
    else if (operation === 'merge') {
      if (/^(-[nqve]*[mFsX]|--(message|file|strategy|strategy-option|into-name|cleanup))$/.test(arg)) i++;
      else if (!arg.startsWith('-')) revisions.push(arg);
      else {
        // git takes a long option shortened while it stays unambiguous, here from `--sq` on.
        const [, no, option] = /^--(no-)?(sq[a-z]*)$/.exec(arg) || [];
        if (option && 'squash'.startsWith(option)) squash = !no;
      }
    } else {
      const parent = /^(?:-[enxrs]*m|--mainline(?:=|$))(\d*)$/.exec(arg);
      if (parent) mainline = Number(parent[1] || args[++i]);
      else if (/^(-[enxrs]*X|--(strategy|strategy-option|cleanup|empty))$/.test(arg)) i++;
      else if (/^--(reflog|stdin|alternate-refs|bisect)$/.test(arg)) unnamed = true;
      else if (!arg.startsWith('-') || /^--(all|branches|tags|remotes|glob|not|exclude|max-count)\b/.test(arg)) revisions.push(arg);
    }
  }
  return { revisions, mainline, squash, unnamed };
}

// Why `git merge`, `cherry-pick` or `revert` with `args` in `cwd` is refused for member `key` before it
// runs, or null. It would bring in a listed file `HEAD` does not hold: a merge brings the commits
// neither `HEAD` nor a branch of origin holds; a pick makes new commits, so each picked one counts.
// Or, for a squash merge, pick or revert, which leave the commit that adds the file behind, it would
// put contents or a mode `HEAD` does not have at a listed file that an unpublished commit added.
// `--continue` commits the index, so the commit rule is asked of it.
async function bringRefusal(service, id, key, cwd, operation, args, run) {
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
  if (!inForce(rec).length) return null;
  if (args.includes('--continue')) {
    const stop = stoppedIn(rec, cwd);
    if (!stop) return null;
    const tree = sidesFrom(stop.sides, await Promise.all(stop.sides.map(commit => run('git', treeArgs(cwd, commit), { maxBuffer: MANY }))));
    if (!tree.ok) return unchecked(tree.stderr);
    const listing = await run('git', ['-C', cwd, 'ls-files', '-s', '-z'], { maxBuffer: MANY });
    if (!listing.ok) return unchecked(listing.stderr);
    const refused = broken(inForce(rec), tree.sides, indexEntries(listing.stdout).entries);
    return refused.length ? neither(refused, stop.what) : null;
  }
  const named = revisionsIn(operation, args);
  if (!named) return null;
  const git = argv => run('git', [...asStored(cwd), ...argv], { maxBuffer: MANY });
  let reading;
  if (operation === 'merge') {
    const heads = [];
    for (const revision of named.revisions.length ? named.revisions : ['@{upstream}'])
      if ((await git(['rev-parse', '-q', '--verify', `${revision}^{commit}`])).ok) heads.push(revision);
    if (!heads.length) return null;
    reading = { log: [...heads, '--not', 'HEAD', '--remotes=origin'] };
  } else {
    if (named.unnamed || !named.revisions.length) return `name the commits to ${operation}: files ${BEFORE} are protected here, and only named commits are checked`;
    const list = await git(['rev-list', '--no-walk=unsorted', '--abbrev-commit', ...named.revisions, '--']);
    if (!list.ok) return unchecked(list.stderr);
    reading = { commits: list.stdout.split('\n').filter(Boolean), mainline: named.mainline, revert: operation === 'revert' };
  }
  const { found, touched, failed } = await additions(run, cwd, rec, reading);
  if (!found) return unchecked(failed);
  if (!touched.length) return null;
  const tree = await treeOf(run, cwd, 'HEAD');
  if (!tree.ok) return unchecked(tree.stderr);
  // A plain merge brings the adding commit along, so for a path `HEAD` holds the push check answers.
  if (operation === 'merge' && !named.squash) {
    for (const name of [...found.keys()]) if (tree.entries.has(name)) found.delete(name);
    return found.size ? `${added(found)} ${REDO_ELSEWHERE}` : null;
  }
  const refused = new Map(), histories = new Map();
  let held = false;
  for (const { name, commit, source, adds } of touched) {
    const ours = tree.entries.get(name);
    if (ours !== undefined) {
      const theirs = await treeOf(run, cwd, source, name);
      if (!theirs.ok) return unchecked(theirs.stderr);
      if (theirs.entries.get(name) === ours) continue;
    }
    // What the unpublished history of those contents added, as the push check reads it.
    if (!histories.has(source)) histories.set(source, await additions(run, cwd, rec, { log: [source, '--not', '--remotes=origin'] }));
    const history = histories.get(source);
    if (!history.found) return unchecked(history.failed);
    // A file `HEAD` lacks is named by the commit that brings it, and failing that by the one that added it.
    const adding = ours === undefined && adds ? [commit] : history.found.get(name);
    if (!adding) continue;
    refused.set(name, adding);
    held ||= ours !== undefined;
  }
  return refused.size ? `${added(refused)} ${held ? `Ask the user about ${refused.size === 1 ? 'it' : 'them'}` : REDO_ELSEWHERE}` : null;
}

""")

sub(LIB, r"""// What the tree of `commit` holds, or only""", r"""const REDO_ELSEWHERE = 'Have the work redone with the file at another path, or ask the user to publish it';
// What the tree of `commit` holds, or only""")

SERVICE = 'machine/service.js'
sub(SERVICE, r"""      const refusal = await require('./lib/base-switch').pushRefusal(this, session.thread_id, member, cwd, operation === 'push' ? args : null, commandAsync);
      if (refusal) result = { ok: false, status: 1, stdout: '', stderr: `${refusal}.\n` };
      else if (operation === 'push') result = run('git', ['push', ...args]);""", r"""      const { refusal, args: sent } = await require('./lib/base-switch').pushRefusal(this, session.thread_id, member, cwd, operation === 'push' ? args : null, commandAsync);
      if (refusal) result = { ok: false, status: 1, stdout: '', stderr: `${refusal}.\n` };
      else if (operation === 'push') result = run('git', ['push', ...sent]);""")

API = 'machine/API.md'
sub(API, "`--continue` is refused while the index holds a listed file the stopped-state rule refuses.", "A squash merge (`--squash`, also shortened), `cherry-pick` and `revert` are also refused when they would put other contents or another mode than `HEAD` has at a listed file, whether a brought commit adds or changes it, and a commit that no `origin` branch holds, in the history of those contents, added it; for `revert` the contents and history are the parent's (the one `-m` names). Equal contents and mode pass, and a plain merge onto a branch that holds the path is left to the push check. While a list is in force, a `cherry-pick` or `revert` naming no commit, or using `--reflog`, `--stdin`, `--bisect` or `--alternate-refs`, is refused: name the commits. These reads, and every read of the publish checks, ignore replace refs. `--continue` is refused while the index holds a listed file the stopped-state rule refuses.")
sub(API, "A source `HEAD` is also refused while a ref git would take it for (`refs/HEAD`, `refs/tags/HEAD`, `refs/heads/HEAD`, `refs/remotes/HEAD`) exists.", "The accepted push runs with `refs/heads/<checked-out branch>` as its source, keeping the written destination (`HEAD` alone goes to the branch's own name), and is refused while no branch is checked out. Without a list, git gets the arguments as given.")

LEAD = 'protocol/app/lead.md'
sub(LEAD, "would bring one in; a commit of a folder leaves it out.", "would bring one in; a commit of a folder leaves it out. A squash merge, `cherry-pick` or `revert` is also refused, before git runs, when it would put other contents or another mode at such a path than `HEAD` has and an unpublished commit of what it brings added the file: ask the user about the named file. Name the commits to pick or revert; `--reflog` and the like are refused.")
sub(LEAD, "any other push needs a `command` card for the user.", "any other push needs a `command` card for the user. That push sends the checked-out branch by its full name, and is refused while no branch is checked out.")

GUIDE = 'docs/guide/threads.md'
sub(GUIDE, "a commit, merge or push that would is refused or leaves them out.", "a commit, merge or push that would is refused or leaves them out. Bringing one back from a local commit is refused too: a squash merge, cherry-pick or revert that would put other contents at such a file than the branch has stops before it starts, and the lead asks you about the file.")

RULES = 'viewer/test/protocol-rules.test.js'
sub(RULES, r"""    'tell the user which file is in which folder and never commit it']) assert.ok(section.includes(part), part);""", r"""    'tell the user which file is in which folder and never commit it',
    'would put other contents or another mode at such a path than `HEAD` has and an unpublished commit of what it brings added the file: ask the user about the named file',
    'Name the commits to pick or revert', 'sends the checked-out branch by its full name, and is refused while no branch is checked out']) assert.ok(section.includes(part), part);""")

TEST = 'machine/test/base-switch.test.js'
tests = pathlib.Path(TEST).read_text()
# Replaced by the push test below: a source `HEAD` is no longer refused for a ref of that name.
old = tests[tests.index("test('`HEAD` is not pushed while git would take it for a ref of that name'"):]
sub(TEST, old, r"""// Archive's own commit of a session's checkout, which is then checked out again.
async function archive(f, session, worktree, branch) {
  const archived = await f.m.teardownWorktrees([{ ...session, created_worktree: true }]);
  assert.deepEqual(archived.removed, [worktree], JSON.stringify(archived));
  run(f.repo, 'worktree', 'add', '-q', worktree, branch);
  assert.equal(run(worktree, 'log', '-1', '--format=%s'), 'WIP: archived');
  return shortOf(worktree);
}
// The thread deleted `out/base.txt`, which main tracks, and Archive committed a private file there.
// With `round`, a new round then starts on main, which holds the path.
async function archivedPrivate(round = true) {
  const f = await thread();
  await takesIn(f);
  write(f.worktree, { 'out/base.txt': null });
  await committed(f, ['out/base.txt']);
  for (const name of ['.env', 'conf/local.log']) fs.rmSync(path.join(f.worktree, name));
  write(f.worktree, { 'out/base.txt': PRIVATE });
  const wip = await archive(f, f.lead, f.worktree, BRANCH);
  if (round) await newRound(f, { bases: { primary: 'main' } });
  return { f, wip };
}
const askAbout = (file, sha) => refusalOf(`${file} (commit ${sha})`, 'was', 'Ask the user about it');

test("Archive's commit is not picked or squashed onto a branch that holds the path", async () => {
  const { f, wip } = await archivedPrivate();
  const forms = [['cherry-pick', [wip]], ['cherry-pick', ['-X', 'theirs', wip]], ['cherry-pick', ['-n', wip]], ['cherry-pick', ['-n', '-X', 'theirs', wip]],
    ['merge', ['--squash', BRANCH]], ['merge', ['--squash', '-X', 'theirs', BRANCH]], ['merge', ['--squa', '-X', 'theirs', BRANCH]]];
  for (const [operation, args] of forms) await refusedWhole(f, operation, args, askAbout('out/base.txt', wip));
  assert.equal(remoteHolds(f, 'private'), '');
});

test('a pick that would conflict is refused before it starts, so there is nothing to continue', async () => {
  const { f, wip } = await archivedPrivate();
  await refusedWhole(f, 'cherry-pick', [wip], askAbout('out/base.txt', wip));
  assert.equal((await gitOp(f, 'cherry-pick', ['--continue'])).ok, false);
  await pushesByGit(f, ['origin', NEXT]);
  assert.equal(remoteHolds(f, 'private'), '');
});

test("a worker's archived commit is not picked by the lead", async () => {
  const f = await thread();
  await takesIn(f);
  const w = workerCheckout(f);
  write(w.worktree, { 'out/base.txt': null });
  assert.equal((await w.commit(['out/base.txt'])).ok, true);
  write(w.worktree, { 'out/base.txt': PRIVATE });
  const wip = await archive(f, w.session, w.worktree, w.branch);
  await refusedWhole(f, 'cherry-pick', ['-X', 'theirs', wip], askAbout('out/base.txt', wip));
  assert.equal(remoteHolds(f, 'private'), '');
});

test("a revert, or a pick or revert of a merge's side, does not bring the private contents back", async () => {
  const { f, wip } = await archivedPrivate(false);
  // A checkout of the thread at `from`, with one commit of its own.
  const side = (leaf, from) => {
    const w = workerCheckout(f, leaf);
    run(w.worktree, 'reset', '-q', '--hard', from);
    commit(w.worktree, { [`${leaf}.txt`]: 'side\n' }, leaf);
    return w;
  };
  const first = side('w1', `${wip}^`);
  run(first.worktree, 'merge', '-q', '--no-ff', '--no-edit', wip);
  const merge = shortOf(first.worktree);
  const second = side('w2', `${wip}^`);
  run(second.worktree, 'merge', '-q', '--no-ff', '--no-edit', '-s', 'ours', wip);
  const dropped = shortOf(second.worktree);
  const third = workerCheckout(f, 'w3');
  write(third.worktree, { 'out/base.txt': null });
  assert.equal((await third.commit(['out/base.txt'])).ok, true);
  const cleaned = shortOf(third.worktree);
  await goes(f, 'revert', ['--no-edit', wip]);
  const reverted = shortOf(f.worktree);
  await newRound(f, { bases: { primary: 'main' } });
  for (const [operation, args] of [['revert', ['--no-edit', reverted]], ['revert', ['--no-edit', cleaned]],
    ['cherry-pick', ['-m', '1', merge]], ['revert', ['-m', '2', '--no-edit', dropped]]]) {
    await refusedWhole(f, operation, args, askAbout('out/base.txt', wip));
  }
});

test('a commit that only changes a private file an earlier unpublished commit added is not brought in', async () => {
  const { f, wip } = await archivedPrivate(false);
  const w = workerCheckout(f);
  write(w.worktree, { 'out/base.txt': 'private 2\n' });
  assert.equal((await w.commit(['out/base.txt'])).ok, true);
  const edit = shortOf(w.worktree);
  write(f.worktree, { 'out/base.txt': null });
  await committed(f, ['out/base.txt']);
  for (const [operation, args] of [['cherry-pick', [edit]], ['merge', ['--squash', w.branch]], ['revert', ['--no-edit', edit]]]) {
    await refusedWhole(f, operation, args, notBrought('out/base.txt', wip));
  }
});

test('contents and mode equal to what HEAD has pass a pick, a squash merge and a revert; another mode does not', async () => {
  for (const mode of [0o644, 0o755]) {
    const f = await thread();
    await takesIn(f);
    const w = workerCheckout(f);
    write(w.worktree, { 'out/base.txt': null });
    assert.equal((await w.commit(['out/base.txt'])).ok, true);
    write(w.worktree, { 'out/base.txt': 'base\n', 'more.txt': 'more\n' });
    fs.chmodSync(path.join(w.worktree, 'out/base.txt'), mode);
    const wip = await archive(f, w.session, w.worktree, w.branch);
    write(w.worktree, { 'out/base.txt': null, 'a.txt': 'changed\n' });
    assert.equal((await w.commit(['out/base.txt', 'a.txt'])).ok, true);
    const cleaned = shortOf(w.worktree);
    const before = f.head();
    const bring = [['cherry-pick', [wip]], ['merge', ['--squash', wip]]];
    for (const [operation, args] of bring) {
      if (mode !== 0o644) { await refusedWhole(f, operation, args, askAbout('out/base.txt', wip)); continue; }
      await goes(f, operation, args);
      assert.equal(fs.readFileSync(path.join(f.worktree, 'more.txt'), 'utf8'), 'more\n');
      run(f.worktree, 'reset', '-q', '--hard', before);
    }
    write(f.worktree, { 'a.txt': 'changed\n' });
    await committed(f, ['a.txt']);
    if (mode !== 0o644) await refusedWhole(f, 'revert', ['--no-edit', cleaned], askAbout('out/base.txt', wip));
    else await goes(f, 'revert', ['--no-edit', cleaned]);
  }
});

test('an ordinary merge, squash merge, pick and revert of an edit of a tracked protected file go through and are pushed', async () => {
  for (const from of ['worker', 'thread']) {
    const f = await thread();
    await takesIn(f);
    const w = workerCheckout(f);
    const lead = { session: f.lead, dir: f.worktree, branch: BRANCH, commit: paths => commitPaths(f, paths) };
    const worker = { session: w.session, dir: w.worktree, branch: w.branch, commit: w.commit };
    const [source, target] = from === 'worker' ? [worker, lead] : [lead, worker];
    const git = async (operation, args) => {
      const result = await f.m.git(target.session, { operation, args });
      assert.equal(result.ok, true, `${from} ${operation} ${args.join(' ')}: ${result.stderr}`);
    };
    const contents = () => fs.readFileSync(path.join(target.dir, 'out/base.txt'), 'utf8');
    write(source.dir, { 'out/base.txt': 'edited\n' });
    assert.equal((await source.commit(['out/base.txt'])).ok, true);
    const sha = run(source.dir, 'rev-parse', 'HEAD'), before = run(target.dir, 'rev-parse', 'HEAD');
    for (const [operation, args, undo] of [['merge', ['--no-ff', '--no-edit', source.branch], ['-m', '1']],
      ['merge', ['--squash', source.branch], []], ['cherry-pick', [sha], []]]) {
      run(target.dir, 'reset', '-q', '--hard', before);
      await git(operation, args);
      if (args[0] === '--squash') assert.equal((await target.commit(['out/base.txt'])).ok, true);
      assert.equal(contents(), 'edited\n');
      await git('revert', [...undo, '--no-edit', 'HEAD']);
      assert.equal(contents(), 'base\n');
    }
    await git('revert', ['--no-edit', 'HEAD']);
    await git('push', ['origin', target.branch]);
    assert.equal(f.remote(target.branch), run(target.dir, 'rev-parse', 'HEAD'));
  }
});

test('a pick or revert must name its commits, and --skip and --quit still work', async () => {
  const f = await thread();
  const unnamed = operation => `name the commits to ${operation}: files ignored before the thread moved to another base are protected here, and only named commits are checked`;
  for (const [operation, args] of [['cherry-pick', ['--reflog']], ['cherry-pick', ['--reflog', 'HEAD']], ['revert', ['--reflog']]]) {
    await refusedWhole(f, operation, args, unnamed(operation));
  }
  const w = workerCheckout(f);
  commit(w.worktree, { 'a.txt': 'one\nworker\nthree\n' }, 'worker edits two');
  commit(f.worktree, { 'a.txt': threadLine }, 'thread edits two');
  const before = f.head();
  for (const end of ['--skip', '--quit']) {
    await stops(f, 'cherry-pick', [w.branch]);
    await goes(f, 'cherry-pick', [end]);
    run(f.worktree, 'reset', '-q', '--hard', before);
  }
});

test('a push of HEAD or of the branch name sends the checked-out branch, whatever ref looks like it', async () => {
  const f = await thread(false);
  run(f.worktree, 'checkout', '-q', '-b', 'leak');
  write(f.worktree, { 'conf/local.log': PRIVATE });
  rawCommit(f, 'conf/local.log');
  const leak = f.head();
  run(f.worktree, 'checkout', '-q', BRANCH);
  const forms = [[['origin', 'HEAD'], BRANCH], [['origin', BRANCH], BRANCH], [['-u', 'origin', 'HEAD'], BRANCH], [['-u', 'origin', BRANCH], BRANCH],
    [['origin', 'HEAD:short'], 'short'], [['-u', 'origin', 'HEAD:refs/heads/full'], 'full'], [['origin', `${BRANCH}:other`], 'other']];
  const more = () => run(f.worktree, 'commit', '-q', '--allow-empty', '-m', 'more');
  for (const ref of ['refs/HEAD', 'refs/tags/HEAD', 'refs/heads/HEAD', 'refs/remotes/HEAD', 'refs/remotes/HEAD/HEAD']) {
    run(f.worktree, 'update-ref', ref, leak);
    for (const [args, sent] of forms) {
      const label = `${ref}: ${args.join(' ')}`;
      // New to GitHub, then already there.
      if (f.remote(sent)) run(f.bare, 'update-ref', '-d', `refs/heads/${sent}`);
      for (const state of ['new', 'there']) {
        more();
        await goes(f, 'push', args);
        assert.equal(f.remote(sent), f.head(), `${label}, ${state}`);
      }
      if (args[0] === '-u') assert.equal(run(f.worktree, 'config', `branch.${BRANCH}.merge`), `refs/heads/${sent}`, label);
    }
    run(f.worktree, 'update-ref', '-d', ref);
  }
  assert.equal(remoteHolds(f, 'private'), '');
  run(f.worktree, 'checkout', '-q', '--detach');
  for (const spec of ['HEAD', 'HEAD:loose']) {
    await refusedWhole(f, 'push', ['origin', spec], 'files ignored before the thread moved to another base are protected here, and no branch is checked out, so nothing is pushed. Check out the branch first');
  }
});

test('a replace ref over the commit that adds a listed file hides it from no check', async () => {
  const f = await thread(false);
  const clean = f.head();
  write(f.worktree, { 'conf/local.log': PRIVATE });
  rawCommit(f, 'conf/local.log');
  const adding = f.head(), sha = short(f);
  const stand = run(f.worktree, 'commit-tree', `${clean}^{tree}`, '-p', clean, '-m', 'stand-in');
  run(f.worktree, 'replace', adding, stand);
  const expected = refusalOf(`conf/local.log (commit ${sha})`, 'was', ASK);
  const input = { action: 'push', thread_id: ID, project: f.repo, worktree: f.worktree, branch: BRANCH, sha: adding };
  for (const state of ['new', 'there']) {
    if (state === 'there') run(f.worktree, 'push', '-q', 'origin', `${clean}:refs/heads/${BRANCH}`);
    await refusedWhole(f, 'push', ['origin', BRANCH], expected);
    await assert.rejects(f.m.handoffAction(input, f.repo), { message: expected }, state);
  }
  run(f.worktree, 'reset', '-q', '--hard', clean);
  await refusedWhole(f, 'cherry-pick', [adding], notBrought('conf/local.log', sha));
  assert.equal(remoteHolds(f, 'private'), '');
});

test('a thread with no protected files pushes, picks and merges with the arguments as given', async () => {
  const f = fixture(); work(f);
  for (const args of [['origin', 'HEAD'], ['-u', 'origin', BRANCH]]) {
    assert.deepEqual(await baseSwitch.pushRefusal(f.m, ID, 'primary', f.worktree, args, commandAsync), { args });
  }
  run(f.worktree, 'checkout', '-q', '--detach');
  await goes(f, 'push', ['origin', 'HEAD:refs/heads/loose']);
  run(f.worktree, 'checkout', '-q', BRANCH);
  const w = workerCheckout(f);
  commit(w.worktree, { 'picked.txt': 'picked\n' }, 'worker');
  const before = f.head();
  for (const [operation, args] of [['cherry-pick', [w.branch]], ['merge', ['--squash', w.branch]]]) {
    await goes(f, operation, args);
    run(f.worktree, 'reset', '-q', '--hard', before);
  }
  assert.doesNotMatch((await gitOp(f, 'cherry-pick', ['--reflog'])).stderr, /name the commits/);
});
""")

for path, content in pending.items():
    pathlib.Path(path).write_text(content)
print('applied', ', '.join(pending))
