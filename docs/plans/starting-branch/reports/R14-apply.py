#!/usr/bin/env python3
# Run from the repository root. Every old text must occur exactly once.
import pathlib


def read(name):
    return pathlib.Path(name).read_text()


def once(text, old, name):
    assert text.count(old) == 1, f'{name}: {text.count(old)} of {old!r}'
    return text.index(old)


def replace(name, old, new):
    text = read(name)
    once(text, old, name)
    pathlib.Path(name).write_text(text.replace(old, new))


def between(name, start, end, new):
    text = read(name)
    a, b = once(text, start, name), once(text, end, name)
    assert a < b
    pathlib.Path(name).write_text(text[:a] + new + text[b:])


LIB = 'machine/lib/base-switch.js'

between(LIB, '// Whether a merge or pick under way brings `name`', '// The listed files that commits add, each with', r'''// The git directory of the checkout at `cwd`, where its own markers and index are.
function gitDir(cwd) {
  const dot = path.join(cwd, '.git');
  return fs.statSync(dot).isDirectory() ? dot : path.resolve(cwd, fs.readFileSync(dot, 'utf8').replace(/^gitdir: |\r?\n$/g, ''));
}
// The first commit a marker such as `MERGE_HEAD` names, or null.
function marker(cwd, name) {
  try { return fs.readFileSync(path.join(gitDir(cwd), name), 'utf8').split('\n')[0]; }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
// Copies the index of `cwd` to `file`. An older time makes git read again any file changed just as the
// index was written.
function copyIndex(cwd, file) {
  const index = path.join(gitDir(cwd), 'index');
  const saved = fs.statSync(index);
  fs.copyFileSync(index, file);
  fs.utimesSync(file, saved.atime, new Date((Math.floor(saved.mtimeMs / 1000) - 1) * 1000));
}

// What is stopped in the checkout `cwd`, with the commits of its two sides, or null. A stopped switch
// stays one until `--continue` or `--abort`, also once a commit has ended its cherry-pick.
function stoppedIn(rec, cwd) {
  const merge = marker(cwd, 'MERGE_HEAD');
  if (merge) return { what: 'a merge', sides: ['HEAD', merge], merge: true };
  const revert = marker(cwd, 'REVERT_HEAD');
  if (revert) return { what: 'a revert', sides: ['HEAD', `${revert}^`] };
  if (rec?.step === 'conflicts' && path.resolve(rec.worktree) === path.resolve(cwd)) return { what: 'a switch', sides: [rec.base, rec.before] };
  const pick = marker(cwd, 'CHERRY_PICK_HEAD');
  return pick ? { what: 'a cherry-pick', sides: ['HEAD', pick] } : null;
}

// What the tree of a commit holds: each name with `<mode> <object>`.
const treeArgs = (cwd, commit) => ['-C', cwd, 'ls-tree', '-r', '-z', commit];
const treeEntries = output => new Map(names(output).map(line => {
  const tab = line.indexOf('\t'), [mode, , object] = line.slice(0, tab).split(' ');
  return [line.slice(tab + 1), `${mode} ${object}`];
}));
// The same for what an index holds resolved, from `ls-files -s`, with `all` naming every path in it.
function indexEntries(output) {
  const entries = new Map(), all = new Set();
  for (const line of names(output)) {
    const tab = line.indexOf('\t'), [mode, object, stage] = line.slice(0, tab).split(' '), name = line.slice(tab + 1);
    all.add(name);
    if (stage === '0') entries.set(name, `${mode} ${object}`);
  }
  return { entries, all };
}
// The sides from git's listing of each of `commits`, or git's failure. The parent of a root commit
// holds nothing.
function sidesFrom(commits, results) {
  const failed = results.find((result, i) => !result.ok && !commits[i].endsWith('^'));
  return failed || { ok: true, commits: commits.filter((commit, i) => results[i].ok), sides: results.map(result => treeEntries(result.ok ? result.stdout : '')) };
}

// The one rule for committing a listed file, by its contents: `entry` is what git would store for
// `name`, and `sides` what each side holds (`HEAD` alone with nothing stopped). 'edit' is an ordinary
// edit, 'new' a file no side holds, and 'other' neither version of a file only one side holds.
function standing(sides, name, entry) {
  const holding = sides.filter(side => side.has(name));
  if (!holding.length) return 'new';
  return holding.length === sides.length || holding.some(side => side.get(name) === entry) ? 'edit' : 'other';
}
// The listed names of index `entries` that the rule refuses.
const broken = (list, sides, entries) => [...entries].filter(([name, entry]) => listed(list, name) && standing(sides, name, entry) !== 'edit').map(([name]) => name);
function neither(files, what) {
  const one = files.length === 1;
  return `${shown(files)} ${were(files.length)} ${BEFORE}, and ${one ? 'its' : 'their'} contents are not those of either side, so ${one ? 'it is' : 'they are'} not committed while ${what} is stopped. Put back the version of the side that has it and finish first, then edit it. If it is a private file, move it out of the way or ask the user`;
}

// Takes out of the index the listed files staged under `paths` (anywhere, when there are none) that
// `HEAD` does not hold and the rule refuses. They stay on disk. Answers `{ok, held}` with their names,
// or git's failure.
function unstageKept(rec, cwd, paths, command) {
  const commits = stoppedIn(rec, cwd)?.sides || ['HEAD'];
  const read = sidesFrom(commits, commits.map(commit => command('git', treeArgs(cwd, commit), { maxBuffer: MANY })));
  if (!read.ok) return read;
  const staged = command('git', ['diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=A', 'HEAD', '--', ...paths], { cwd, maxBuffer: MANY });
  if (!staged.ok) return staged;
  const listing = command('git', ['ls-files', '-s', '-z'], { cwd, maxBuffer: MANY });
  if (!listing.ok) return listing;
  const { entries } = indexEntries(listing.stdout);
  const held = names(staged.stdout).filter(name => listed(inForce(rec), name) && standing(read.sides, name, entries.get(name)) !== 'edit');
  if (held.length) {
    const removed = command('git', ['--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--', ...held], { cwd });
    if (!removed.ok) return removed;
  }
  return { ok: true, held };
}

// How a round start's save of member `key`, checked out at `cwd`, runs git: what `stage` keeps out of
// a folder is kept out here too, once anything of it staged by hand is out of the index. `command` is
// the synchronous runner. Answers `{ok, git}`, or git's failure.
function savingGit(service, id, key, cwd, { command }) {
  const git = args => command('git', ['-C', cwd, ...args]);
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
  const list = inForce(rec);
  if (!list.length || path.resolve(rec.worktree) !== path.resolve(cwd)) return { ok: true, git };
  const unstaged = unstageKept(rec, cwd, [], command);
  if (!unstaged.ok) return unstaged;
  return { ok: true, git: args => keepingIgnored(command, cwd, list, scratchFile(service, id, 'exclude'), args) };
}

// What `git add` would store for `files`, filters and mode applied, tried on a copy of the index.
function wouldStore(service, id, cwd, files, command) {
  if (!files.length) return { ok: true, entries: new Map() };
  const copy = scratchFile(service, id, 'index');
  try {
    copyIndex(cwd, copy);
    const git = args => command('git', args, { cwd, maxBuffer: MANY, env: { ...process.env, GIT_INDEX_FILE: copy } });
    const added = git(['--literal-pathspecs', 'add', '-f', '--', ...files]);
    if (!added.ok) return added;
    const listing = git(['ls-files', '-s', '-z']);
    return listing.ok ? { ok: true, entries: indexEntries(listing.stdout).entries } : listing;
  } finally { fs.rmSync(copy, { force: true }); }
}

// Stages the paths a session of member `key` names in the checkout `cwd`, any checkout of the thread,
// answering as `command` does, with `note` naming what was left out and `whole` set when the commit
// has to take the whole index. A listed file no side holds is new to the commit: naming one refuses
// the whole commit before anything is staged, and a folder or pattern leaves it out. While something
// is stopped, a listed file the rule refuses also refuses the commit when it is named or in the index.
// `command` is the synchronous runner, so no other request comes between this and the commit.
async function stage(service, id, { key, cwd }, paths, { command }) {
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
  const list = inForce(rec);
  const add = items => ['add', '--', ...items];
  if (!list.length) return command('git', add(paths), { cwd });
  const git = args => command('git', args, { cwd, maxBuffer: MANY });
  const refuse = stderr => ({ ok: false, status: 1, stdout: '', stderr: `${stderr}\n` });
  const stop = stoppedIn(rec, cwd);
  const commits = stop ? stop.sides : ['HEAD'];
  const tree = sidesFrom(commits, commits.map(commit => git(treeArgs(cwd, commit))));
  if (!tree.ok) return tree;
  const { sides } = tree;
  const isNew = name => listed(list, name) && standing(sides, name) === 'new';
  const newNamed = chosen => refuse(`${shown(chosen)} ${were(chosen.length)} ${BEFORE}, so it is not committed from this thread. Use another path, or ask the user to publish it.`);
  const files = paths.filter(name => isFile(cwd, String(name)));
  const named = [...new Set(files.map(name => path.relative(cwd, path.resolve(cwd, String(name))).split(path.sep).join('/')))];
  const others = paths.filter(name => !files.includes(name));
  let skipped = [], forced = [], held = [], whole = false;
  if (!stop) {
    const chosen = named.filter(isNew);
    if (chosen.length) return newNamed(chosen);
    if (others.length) {
      const untracked = git(['ls-files', '-o', '--exclude-standard', '-z', '--', ...others]);
      if (!untracked.ok) return untracked;
      const unstaged = unstageKept(rec, cwd, others, command);
      if (!unstaged.ok) return unstaged;
      skipped = [...new Set([...names(untracked.stdout).filter(isNew), ...unstaged.held])];
      held = [...sides[0].keys()];
    }
  } else {
    const listing = git(['ls-files', '-s', '-z']);
    if (!listing.ok) return listing;
    const index = indexEntries(listing.stdout);
    // Every listed file the add could put in: named, or under a folder or pattern and in the index,
    // on a side, or untracked and not ignored.
    const under = [];
    if (others.length) {
      for (const which of [...tree.commits.map(commit => [`--with-tree=${commit}`]), ['-o', '--exclude-standard']]) {
        const found = git(['ls-files', '-z', ...which, '--', ...others]);
        if (!found.ok) return found;
        under.push(...names(found.stdout));
      }
    }
    const all = [...new Set([...named, ...under])].filter(name => listed(list, name) && isFile(cwd, name));
    // Only a file one side holds is judged by what would be stored.
    const would = wouldStore(service, id, cwd, all.filter(name => standing(sides, name) === 'other'), command);
    if (!would.ok) return would;
    const bad = new Set(all.filter(name => standing(sides, name, would.entries.get(name)) !== 'edit'));
    const fresh = named.filter(name => bad.has(name) && isNew(name) && !index.all.has(name));
    if (fresh.length) return newNamed(fresh);
    // What is staged already and is not about to be replaced is judged as it is.
    const refused = [...new Set([...[...bad].filter(name => named.includes(name) || index.all.has(name)),
      ...broken(list, sides, index.entries).filter(name => !all.includes(name))])];
    if (refused.length) return refuse(`${neither(refused, stop.what)}.`);
    skipped = [...bad];
    forced = all.filter(name => !bad.has(name) && !index.all.has(name));
    held = [...sides.flatMap(side => [...side.keys()]), ...index.all];
    // A commit of paths reads every file of theirs that `HEAD` holds, one left out too.
    whole = skipped.some(name => sides[0].has(name));
  }
  let result = { ok: true, status: 0, stdout: '', stderr: '' };
  if (forced.length) {
    result = git(['--literal-pathspecs', 'add', '-f', '--', ...forced]);
    if (!result.ok) return result;
  }
  if (files.length) {
    result = command('git', add(files), { cwd });
    if (!result.ok) return result;
  }
  if (others.length) {
    // Git refuses to add from a folder it was told to ignore, so where a side holds something under a
    // listed folder only the files left out of it are excluded, by name.
    const tracked = held.filter(name => listed(list, name));
    const folders = list.filter(entry => !tracked.some(name => listed([entry], name)));
    const exclude = [...folders, ...skipped.filter(name => !listed(folders, name))];
    result = await keepingIgnored(command, cwd, exclude, scratchFile(service, id, 'exclude'), add(others), { cwd });
  }
  return { ...result, whole, note: skipped.length
    ? `Left out of the commit because they were ${BEFORE}: ${shown(skipped)}. They stay on disk. If one is meant to be shared, ask the user to publish it.\n` : '' };
}

''')

# The push check: what a merge commit adds. It does not use the commit rule above.
replace(LIB, "it brings back. A rename adds its new name; a merge in a log adds only what none of its parents has.\n",
        "it brings back. A rename adds its new name; a merge in a log adds a file at least one parent lacks whose\n// contents or mode match no parent.\n")
between(LIB, "  let output = '';\n  if (log) {", "const unchecked = reason =>", r'''  // Each name with the oldest commit that adds it.
  const found = new Map();
  const note = (name, commit) => { if (listed(inForce(rec), name)) found.set(name, commit); };
  if (log) {
    // git lists a merge's file only when it differs from every parent, with a status per parent.
    const result = await git(['-c', 'log.showRoot=true', 'log', '-z', '--format=%x01%h', '--raw', '--no-renames',
      '--diff-merges=combined', ...log, '--']);
    if (!result.ok) return { failed: result.stderr };
    let commit, status;
    for (const token of names(result.stdout)) {
      if (status !== undefined) {
        if (status.includes('A')) note(token, commit);
        status = undefined;
      } else if (token.startsWith('\x01')) commit = token.slice(1);
      else status = token.slice(token.lastIndexOf(' ') + 1);
    }
  }
  for (const commit of commits) {
    const parent = `${commit}^${mainline || 1}`;
    const has = (await git(['rev-parse', '-q', '--verify', parent])).ok;
    const result = await git(['diff-tree', '-r', '-z', '--name-only', '--no-renames', `--diff-filter=${filter}`,
      ...(has ? [parent, commit] : ['--root', '--no-commit-id', commit])]);
    if (!result.ok) return { failed: result.stderr };
    for (const name of names(result.stdout)) note(name, commit);
  }
  return { found };
}

''')

# `--continue` of a merge, pick or revert.
replace(LIB, "// neither `HEAD` nor a branch of origin holds; a pick makes new commits, so each picked one counts.\n",
        "// neither `HEAD` nor a branch of origin holds; a pick makes new commits, so each picked one counts.\n// `--continue` commits the index, so the commit rule is asked of it.\n")
replace(LIB, "  if (!inForce(rec).length) return null;\n  const named = revisionsIn(operation, args);\n", r'''  if (!inForce(rec).length) return null;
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
''')

# `switch-base --continue`.
replace(LIB, r'''      const index = path.resolve(rec.worktree, await here('rev-parse', '--git-path', 'index'));
      const saved = fs.statSync(index);
      fs.copyFileSync(index, file);
      // An older time makes git read again any file changed just as the index was written.
      fs.utimesSync(file, saved.atime, new Date((Math.floor(saved.mtimeMs / 1000) - 1) * 1000));
''', "      copyIndex(rec.worktree, file);\n")
replace(LIB, "  async function proceed() {\n", r'''  // The files the rule refuses in what `continue` would commit, tried on a copy of the index.
  async function refusedByContents() {
    const file = scratchFile(service, id, 'index');
    const copy = { GIT_INDEX_FILE: file };
    try {
      copyIndex(rec.worktree, file);
      await git(rec.worktree, ['add', '-u'], copy);
      await unstageIgnored(copy);
      const commits = [rec.base, rec.before];
      const trees = sidesFrom(commits, await Promise.all(commits.map(commit => commandAsync('git', treeArgs(rec.worktree, commit), { env: env(), maxBuffer: MANY }))));
      if (!trees.ok) throw new Error(trees.stderr.trim() || 'git ls-tree failed');
      const listing = await commandAsync('git', ['-C', rec.worktree, 'ls-files', '-s', '-z'], { env: env(copy), maxBuffer: MANY });
      if (!listing.ok) throw new Error(listing.stderr.trim() || 'git ls-files failed');
      return broken(rec.ignored || [], trees.sides, indexEntries(listing.stdout).entries);
    } finally { fs.rmSync(file, { force: true }); }
  }

  async function proceed() {
''')
replace(LIB, "    // Tracked files only (conflicted, edited, deleted), beside whatever the lead staged.\n", r'''    const wrong = await refusedByContents();
    if (wrong.length) return refused('ignored_file', neither(wrong, 'a switch'));
    // Tracked files only (conflicted, edited, deleted), beside whatever the lead staged.
''')

replace('machine/service.js', "...(merging ? [] : ['--', ...input.paths])", "...(merging || result.whole ? [] : ['--', ...input.paths])")

API = 'machine/API.md'
replace(API, 'A file that a merge or cherry-pick under way brings is neither refused nor left out.',
        "While a merge, cherry-pick, revert or switch is stopped there are two sides (`HEAD` and `MERGE_HEAD`, `CHERRY_PICK_HEAD` or the parent of `REVERT_HEAD`; for a switch the new base and the branch as it was): a listed file both hold is an ordinary edit, and one only one side holds is accepted only with that side's exact contents and mode, as git would store them. Otherwise `commit` is refused whole when the file is named or in the index, and a folder or pattern leaves out one that is not in the index; a commit that would read a left-out file `HEAD` holds takes the whole index instead of the paths.")
replace(API, '`--abort`, `--continue`, `--skip` and `--quit` are never refused.',
        "`--abort`, `--skip` and `--quit` are never refused; `--continue` is refused while the index holds a listed file the stopped-state rule refuses. For `push`, `pr`, handoffs and these refusals, a merge commit adds a listed file when at least one parent lacks it and its contents or mode match no parent.")
replace(API, 'and by `abort`.', "and by `abort`. `continue` refuses with code `ignored_file`, changing nothing, when it would commit a listed file that only the new base or only the branch holds with other contents or mode than that side's.")

replace('protocol/app/lead.md', 'a commit of a folder leaves it out.',
        "a commit of a folder leaves it out. While a merge, cherry-pick, revert or switch is stopped, such a file that only one side holds is committed only with that side's exact contents and mode; otherwise the commit or `--continue` is refused, or a folder leaves it out.")
replace('viewer/test/protocol-rules.test.js', "'by a switch or by a new round', ", "'by a switch or by a new round', 'committed only with that side\\'s exact contents and mode', ")
replace('docs/guide/threads.md', 'a commit, merge or push that would is refused or leaves them out. If one is meant to be shared, the lead posts',
        'a commit, merge or push that would is refused or leaves them out. While a merge or switch is stopped on conflicts, one that only one side has is committed only as that side has it. If one is meant to be shared, the lead posts')

tests = pathlib.Path(__file__).with_name('R14-tests.js')
target = pathlib.Path('machine/test/base-switch.test.js')
assert '// While a merge, pick, revert or switch is stopped, a listed file counts by its contents.' not in target.read_text()
target.write_text(target.read_text() + tests.read_text())
