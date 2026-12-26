#!/usr/bin/env python3
"""R19: an undone switch keeps its protection, and a check that cannot read its input refuses.

Run from the repository root. Every replacement asserts that its old text occurs exactly once.
Loads R19-apply-tests.py (beside this file) when it exists, for the test and document changes.
"""
import os
import pathlib
import sys

ROOT = pathlib.Path('.')


def load(path):
    return pathlib.Path(path).read_text()


def save(path, text):
    pathlib.Path(path).write_text(text)


def sub(src, old, new):
    assert src.count(old) == 1, f'old text occurs {src.count(old)} times: {old[:80]!r}'
    return src.replace(old, new)


def between(src, start, end, new):
    assert src.count(start) == 1, f'start occurs {src.count(start)} times: {start[:80]!r}'
    i = src.index(start)
    assert src.count(end, i) >= 1, f'end not found: {end[:80]!r}'
    j = src.index(end, i)
    return src[:i] + new + src[j:]


# ---------------------------------------------------------------- machine/lib/base-switch.js
p = 'machine/lib/base-switch.js'
s = load(p)

s = sub(s, r"""// The names in git's NUL-separated output.
const names = output => output.split('\0').filter(Boolean);
""", r"""// Git's output in a shape a reader does not know is no answer: it throws, and the check that asked
// refuses. It never takes what it cannot read for "nothing found".
class Unreadable extends Error {}
const unreadable = what => { throw new Unreadable(`unexpected output of git ${what}`); };
const asFailure = error => {
  if (!(error instanceof Unreadable)) throw error;
  return { ok: false, status: 1, stdout: '', stderr: error.message };
};
const FULL = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
// The names in git's NUL-separated output, which ends in NUL.
const names = output => {
  if (output && !output.endsWith('\0')) unreadable('(the output was cut off)');
  return output.split('\0').filter(Boolean);
};
// Each line of `git status --porcelain -z --no-renames` is two status letters, a space and a name.
const STATUS_LINE = /^[ MTADU?!][ MTADU?!] [^]+$/;
const statusLines = output => names(output).map(line => STATUS_LINE.test(line) ? line : unreadable('status'));
// Full object names, one to a line.
const shaLines = output => {
  if (output && !output.endsWith('\n')) unreadable('(the output was cut off)');
  const lines = output ? output.slice(0, -1).split('\n') : [];
  return lines.every(line => FULL.test(line)) ? lines : unreadable('rev-list');
};
// The reads a decision about protected files rests on. Each runs with the settings of the user's git
// that change what it prints or means switched off, whatever the repository or the machine has set.
const READING = new Set(['log', 'diff-tree', 'diff', 'ls-tree', 'ls-files', 'status', 'rev-list', 'rev-parse', 'cat-file']);
const READ_SETTINGS = ['--no-pager', ...Object.entries({
  'color.ui': 'false', 'color.diff': 'false', 'color.status': 'false', 'column.ui': 'never',
  'core.quotePath': 'false', 'core.abbrev': 'no', 'core.fsmonitor': 'false',
  'diff.renames': 'false', 'diff.ignoreSubmodules': 'none', 'diff.relative': 'false', 'diff.noprefix': 'false', 'diff.mnemonicPrefix': 'false',
  'i18n.logOutputEncoding': 'UTF-8', 'i18n.commitEncoding': 'UTF-8',
  'log.showSignature': 'false', 'log.decorate': 'no', 'log.abbrevCommit': 'false', 'log.follow': 'false', 'log.mailmap': 'false', 'log.showRoot': 'true',
  'status.renames': 'false', 'status.short': 'false', 'status.branch': 'false', 'status.relativePaths': 'false', 'status.showStash': 'false',
  'status.showUntrackedFiles': 'all', 'status.aheadBehind': 'false',
}).flatMap(([name, value]) => ['-c', `${name}=${value}`])];
// `argv` for git, with those settings off in front when it only reads.
const reads = argv => READING.has(argv[0]) ? [...READ_SETTINGS, '--no-replace-objects', ...argv] : argv;
""")

s = sub(s, "  try { return await git(['-c', `core.excludesFile=${file}`, ...args]); }",
          "  try { return await git(['-c', `core.excludesFile=${file}`, ...reads(args)]); }")

s = sub(s, "const inForce = rec => !rec ? [] : (['aborted', 'contained'].includes(rec.step) ? rec.kept : rec.ignored) || [];",
          """const inForce = rec => !rec ? [] : (rec.restored || (['aborted', 'contained'].includes(rec.step) ? rec.kept : rec.ignored)) || [];""")
s = sub(s, """// applies for the same reason. An aborted or
// contained switch is back on the old base, so what a finished switch before it left applies.""",
          """// applies for the same reason. An undone switch (aborted, contained, or dropped after it moved
// anything) keeps its protection: `restored` is what was in force during it, with the files the new base
// ignored on disk, saved before anything moved back. One refused before it moved leaves none, so what
// a finished switch before it left applies (`kept`).""")

s = between(s, "async function saveIgnored(", "// Copies of protected files, kept outside git", r"""async function saveIgnored(run, service, id, key, rec, step, options) {
  const earlier = inForce(read(service, id).members[key]);
  const result = await readIgnored(run, service, id, rec.worktree, earlier, options);
  if (!result.ok) return result;
  rec.ignored = [...new Set([...earlier, ...result.ignored])];
  saveRecord(service, id, key, rec, step);
  return result;
}
// The files git reports ignored in `worktree`, by the rules checked out now and by the list `earlier`.
// Answers git's result with `ignored` added, or a failure.
async function readIgnored(run, service, id, worktree, earlier, options) {
  const result = await keepingIgnored(run, worktree, earlier, scratchFile(service, id, 'exclude'),
    ['status', '--porcelain', '-z', '--no-renames', '--ignored=matching', '--untracked-files=all'], { ...options, maxBuffer: MANY });
  if (!result.ok) return result;
  try { return { ...result, ignored: statusLines(result.stdout).filter(line => line.startsWith('!! ')).map(line => line.slice(3)) }; }
  catch (error) { return asFailure(error); }
}

""")

s = sub(s, "      const result = command('git', args, { cwd, maxBuffer: MANY, ...(env ? { env } : {}) });",
          "      const result = command('git', reads(args), { cwd, maxBuffer: MANY, ...(env ? { env } : {}) });")

s = sub(s, "const asStored = cwd => ['--no-replace-objects', '-C', cwd];",
          "const asStored = cwd => [...READ_SETTINGS, '--no-replace-objects', '-C', cwd];")

s = between(s, "const treeEntries = output => new Map(names(output).map(line => {", "// The one rule for committing a listed file, by its contents", r"""const TREE_LINE = /^([0-7]{6}) (?:blob|commit|tree) ((?:[0-9a-f]{40}|[0-9a-f]{64}))\t([^]+)$/;
const treeEntries = output => new Map(names(output).map(line => {
  const found = TREE_LINE.exec(line) || unreadable('ls-tree');
  return [found[3], `${found[1]} ${found[2]}`];
}));
// The same for what an index holds resolved, from `ls-files -s`, with `all` naming every path in it.
const INDEX_LINE = /^([0-7]{6}) ((?:[0-9a-f]{40}|[0-9a-f]{64})) ([0-3])\t([^]+)$/;
function indexEntries(output) {
  const entries = new Map(), all = new Set();
  for (const line of names(output)) {
    const found = INDEX_LINE.exec(line) || unreadable('ls-files');
    all.add(found[4]);
    if (found[3] === '0') entries.set(found[4], `${found[1]} ${found[2]}`);
  }
  return { entries, all };
}
// The sides from git's listing of each of `commits`, or git's failure. The parent of a root commit
// holds nothing.
function sidesFrom(commits, results) {
  const failed = results.find((result, i) => !result.ok && !commits[i].endsWith('^'));
  if (failed) return failed;
  try { return { ok: true, commits: commits.filter((commit, i) => results[i].ok), sides: results.map(result => treeEntries(result.ok ? result.stdout : '')) }; }
  catch (error) { return asFailure(error); }
}

""")

s = between(s, "// Takes out of the index the listed files staged under", "// How a round start's save of member", r"""// Takes out of the index the listed files staged under `paths` (anywhere, when there are none) that
// `HEAD` does not hold and the rule refuses. They stay on disk. Answers `{ok, held}` with their names,
// or git's failure.
function unstageKept(rec, cwd, paths, command) {
  try {
    const commits = stoppedIn(rec, cwd)?.sides || ['HEAD'];
    const read = sidesFrom(commits, commits.map(commit => command('git', treeArgs(cwd, commit), { maxBuffer: MANY })));
    if (!read.ok) return read;
    const staged = command('git', [...asStored(cwd), 'diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=A', 'HEAD', '--', ...paths], { maxBuffer: MANY });
    if (!staged.ok) return staged;
    const listing = command('git', [...asStored(cwd), 'ls-files', '-s', '-z'], { maxBuffer: MANY });
    if (!listing.ok) return listing;
    const { entries } = indexEntries(listing.stdout);
    const held = names(staged.stdout).filter(name => listed(inForce(rec), name) && standing(read.sides, name, entries.get(name)) !== 'edit');
    if (held.length) {
      const removed = command('git', ['--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--', ...held], { cwd });
      if (!removed.ok) return removed;
    }
    return { ok: true, held };
  } catch (error) { return asFailure(error); }
}

""")

s = sub(s, "    const git = args => command('git', args, { cwd, maxBuffer: MANY, env: { ...process.env, GIT_INDEX_FILE: copy } });",
          "    const git = args => command('git', reads(args), { cwd, maxBuffer: MANY, env: { ...process.env, GIT_INDEX_FILE: copy } });")
s = sub(s, "async function stage(service, id, { key, cwd }, paths, { command }) {",
          "async function stageFiles(service, id, { key, cwd }, paths, { command }) {")
s = sub(s, "  const git = args => command('git', args, { cwd, maxBuffer: MANY });\n  const refuse = stderr =>",
          "  const git = args => command('git', reads(args), { cwd, maxBuffer: MANY });\n  const refuse = stderr =>")

# additions, with the stage wrapper in front of it
s = between(s, "// The listed files that commits add, each with the short hash of a commit that does", "const unchecked = reason =>", r"""// Stages the paths of a commit; git's output in a shape it does not know refuses the commit.
async function stage(service, id, where, paths, deps) {
  try { return await stageFiles(service, id, where, paths, deps); }
  catch (error) { return asFailure(error); }
}

// One raw line of `diff-tree` for a commit with `parents` parents: a colon, mode and object name for each
// parent and the result, and a status letter for each parent.
const RAW_RECORD = /^(:+)((?:[0-7]{6} )+)((?:(?:[0-9a-f]{40}|[0-9a-f]{64}) )+)([ADMT]+)$/;
// The tokens of git's NUL-ended output.
function tokensOf(output, what) {
  if (output === '') return [];
  if (!output.endsWith('\0')) unreadable(`${what} (the output was cut off)`);
  return output.slice(0, -1).split('\0');
}

// The listed files that commits add, each with a commit that does: every commit of `log` (the
// arguments of `git rev-list`), or each of `commits` (full object names) against its parent number
// `mainline`, where `revert` takes it from the commit back to that parent. A rename adds its new name; a
// merge in a log adds a file at least one parent lacks whose contents or mode match no parent.
// Answers `{found, touched}`, or `{failed}` with git's words, also when its output is of a shape it does
// not know. `touched` is every listed file added or changed: `commit` to name, `source` whose contents
// arrive, and whether it `adds` the file.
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
  // Every commit of `args`, each with its parents.
  const walk = async args => {
    const result = await git(['rev-list', '--parents', ...args]);
    if (!result.ok) return { failed: result.stderr };
    if (result.stdout && !result.stdout.endsWith('\n')) unreadable('rev-list (the output was cut off)');
    return { list: (result.stdout ? result.stdout.slice(0, -1).split('\n') : []).map(line => {
      const words = line.split(' ');
      if (!words.every(word => FULL.test(word))) unreadable('rev-list');
      return { commit: words[0], parents: words.slice(1) };
    }) };
  };
  // git lists a merge's file only when it differs from every parent, with a status per parent.
  const raw = async ({ commit, parents }) => {
    const result = await git(['diff-tree', '-r', '-z', '--no-renames', '--raw', '-c', '--root', '--no-commit-id', commit]);
    if (!result.ok) return { failed: result.stderr };
    const tokens = tokensOf(result.stdout, 'diff-tree');
    if (tokens.length % 2) unreadable('diff-tree (the output was cut off)');
    const colons = Math.max(1, parents.length), records = [];
    for (let i = 0; i < tokens.length; i += 2) {
      const line = RAW_RECORD.exec(tokens[i]);
      if (!line || line[1].length !== colons || line[4].length !== colons || !tokens[i + 1]
        || line[2].trim().split(' ').length !== colons + 1 || line[3].trim().split(' ').length !== colons + 1) unreadable('diff-tree');
      records.push({ status: line[4], name: tokens[i + 1] });
    }
    return { records };
  };
  const statuses = async argv => {
    const result = await git(['diff-tree', '-r', '-z', '--no-renames', '--name-status', ...argv]);
    if (!result.ok) return { failed: result.stderr };
    const tokens = tokensOf(result.stdout, 'diff-tree');
    if (tokens.length % 2) unreadable('diff-tree (the output was cut off)');
    const records = [];
    for (let i = 0; i < tokens.length; i += 2) {
      if (!/^[ADMT]$/.test(tokens[i]) || !tokens[i + 1]) unreadable('diff-tree');
      records.push({ status: tokens[i], name: tokens[i + 1] });
    }
    return { records };
  };
  try {
    if (log) {
      const walked = await walk([...log, '--']);
      if (walked.failed !== undefined) return { failed: walked.failed };
      for (let i = 0; i < walked.list.length; i += 16) {
        const batch = walked.list.slice(i, i + 16);
        const answers = await Promise.all(batch.map(raw));
        for (const [n, answer] of answers.entries()) {
          if (answer.failed !== undefined) return { failed: answer.failed };
          for (const { status, name } of answer.records) note(name, batch[n].commit, batch[n].commit, status);
        }
      }
    }
    if (commits.length) {
      const walked = await walk(['--no-walk=unsorted', ...commits, '--']);
      if (walked.failed !== undefined) return { failed: walked.failed };
      for (const { commit, parents } of walked.list) {
        const number = mainline || 1, parent = parents[number - 1];
        // Reverting a root commit only removes.
        if (revert && !parents.length) continue;
        if (parents.length && !parent) return { failed: `commit ${commit} has no parent ${number}` };
        const answer = await statuses(!parents.length ? ['--root', '--no-commit-id', commit] : revert ? [commit, parent] : [parent, commit]);
        if (answer.failed !== undefined) return { failed: answer.failed };
        for (const { status, name } of answer.records) note(name, commit, revert ? parent : commit, status);
      }
    }
  } catch (error) { return { failed: asFailure(error).stderr }; }
  return { found, touched };
}

""")

s = sub(s, "`${name} (commit ${shas.at(-1)})`", "`${name} (commit ${shas.at(-1).slice(0, 7)})`")

s = between(s, "// What the tree of `commit` holds, or only `name` of it, as git's result with `entries` added.", "// The thread's lead, whose checkouts are the thread's own", r"""// What the tree of `commit` holds, or only `name` of it, as git's result with `entries` added.
async function treeOf(run, cwd, commit, name) {
  const only = name === undefined ? [] : ['--', name];
  const result = await run('git', [...asStored(cwd), '--literal-pathspecs', 'ls-tree', '-r', '-z', commit, ...only], { maxBuffer: MANY });
  if (!result.ok) return { ...result, entries: new Map() };
  try { return { ...result, entries: treeEntries(result.stdout) }; }
  catch (error) { return { ...asFailure(error), entries: new Map() }; }
}
// Drops from `found` each file that GitHub's branch tip `at` holds with the contents and mode every
// commit adding it has. Answers the files of which it holds another version, or `{failed}`.
async function againstTip(run, cwd, found, at) {
  const tree = await treeOf(run, cwd, at);
  if (!tree.ok) return { failed: tree.stderr };
  const other = [];
  for (const [name, commits] of found) {
    const theirs = tree.entries.get(name);
    if (theirs === undefined) continue;
    const wrong = [];
    for (const commit of commits) {
      const own = await treeOf(run, cwd, commit, name);
      if (!own.ok) return { failed: own.stderr };
      if (own.entries.get(name) !== theirs) wrong.push(commit);
    }
    if (!wrong.length) { found.delete(name); continue; }
    found.set(name, wrong);
    other.push(name);
  }
  return { other };
}

""")

s = between(s, "  // The files GitHub's branch holds with other contents or mode than a commit adds.", "  if (advice) return", r"""  // The files GitHub's branch holds with other contents or mode than a commit adds.
  let other = [];
  if (at) {
    const against = await againstTip(run, cwd, found, at);
    if (against.failed !== undefined) return unchecked(against.failed);
    other = against.other;
    if (!found.size) return null;
  }
""")

s = sub(s, r"""    : `Run \`wc.js session switch-base --abort${member}\`, then \`wc.js session switch-base ${rec.to}${member}\` to switch again`;""",
          r"""    : `Run \`wc.js session switch-base --abort${member}\`, which keeps this work at ${keptRef(id, rec.operation)}. Do its other changes again on ${rec.from} without the named files (\`git show <that ref>:<path>\` reads them there), never bring that commit back whole (no pick, merge or revert of it), then run \`wc.js session switch-base ${rec.to}${member}\` to switch again`;""")
s = sub(s, "const unchecked = reason =>", "// Where a switch keeps the work it undid.\nconst keptRef = (id, operation) => `refs/wheelchair/base-switch/${id}/${operation}/after`;\nconst unchecked = reason =>")

# merge, pick and revert
s = between(s, "// The revisions `git merge`, `cherry-pick` or `revert` with `args` names", "// A round start and a switch start never run side by side", r"""// The words of a merge, pick or revert that are taken. Only these, spelled in full: git also takes
// shortened options and, for a pick, every option of `git log`, some of which choose commits or read a
// file (`-F` puts a file's text in a message). `value` words take the next word as their value, whatever
// it looks like. One owner for all three operations.
const WORDS = {
  merge: {
    plain: /^(?:-[nqve]+|-S.*|-[msX].+|--(?:stat|no-stat|quiet|verbose|progress|edit|no-edit|commit|no-commit|ff|no-ff|ff-only|squash|no-squash|signoff|no-signoff|allow-unrelated-histories|gpg-sign|no-gpg-sign)|--(?:message|strategy|strategy-option|gpg-sign)=.*)$/,
    value: /^(?:-m|-s|-X|--message|--strategy|--strategy-option)$/,
  },
  pick: { plain: PICK_OPTIONS, value: /^(?:-[enxrs]*X|--(?:strategy|strategy-option|cleanup|empty))$/ },
};
const ENDINGS = ['--abort', '--continue', '--skip', '--quit'];

// What `git merge`, `cherry-pick` or `revert` with `args` asks: `{ending}` when it only goes on with or
// gives up what was begun, `{refusal}` for a word a merge does not take, `{option}` for one a pick or
// revert does not, or `{revisions, mainline, squash}`, each revision with its place in `args`.
function revisionsIn(operation, args) {
  if (args.length === 1 && ENDINGS.includes(args[0])) return { ending: args[0] };
  const words = WORDS[operation === 'merge' ? 'merge' : 'pick'];
  const revisions = [];
  let mainline, squash = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (ENDINGS.includes(arg)) return { refusal: `${arg} is accepted only as the single word while files ${BEFORE} are protected here` };
    if (arg === '-') revisions.push({ text: '@{-1}', index: i });
    else if (!arg.startsWith('-')) revisions.push({ text: arg, index: i });
    else if (operation !== 'merge' && /^(?:-[enxrs]*m|--mainline(?:=|$))(\d*)$/.test(arg)) mainline = Number(/(\d*)$/.exec(arg)[1] || args[++i]);
    else if (words.value.test(arg)) i++;
    else if (words.plain.test(arg)) {
      if (arg === '--squash') squash = true;
      else if (arg === '--no-squash') squash = false;
    } else return operation === 'merge' ? { refusal: `${arg} is not an option a merge takes while files ${BEFORE} are protected here` } : { option: arg };
  }
  return { revisions, mainline, squash };
}

// The commits git merges for `FETCH_HEAD`: every one the last fetch marked for merging.
function fetchedHeads(cwd) {
  try { return fs.readFileSync(path.join(gitDir(cwd), 'FETCH_HEAD'), 'utf8').split('\n').filter(line => line && !line.includes('\tnot-for-merge\t')).map(line => line.split('\t')[0]); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

// Settings given to git through the environment, for a name `-c` cannot take (a branch name can hold `=`).
function configEnv(pairs) {
  const start = Number.parseInt(process.env.GIT_CONFIG_COUNT || '0', 10), base = Number.isInteger(start) && start > 0 ? start : 0;
  return { GIT_CONFIG_COUNT: String(base + pairs.length),
    ...Object.fromEntries(pairs.flatMap(([name, value], n) => [[`GIT_CONFIG_KEY_${base + n}`, name], [`GIT_CONFIG_VALUE_${base + n}`, value]])) };
}

// How git runs `operation` ('merge', 'cherry-pick', 'revert', 'commit' or 'push') for member `key` at
// `cwd`: `{prefix, env}`, with the settings that change what it does switched off while files are
// protected. A merge reads the current branch's `mergeOptions` (`--squash` there turns a plain merge into
// one the check does not read as a squash); a push is not told to follow tags or push submodules. With
// none protected, nothing is added.
async function bringOptions(service, id, key, cwd, run, operation) {
  if (!THREAD.test(id) || !inForce(read(service, id).members[key]).length) return { prefix: [], env: undefined };
  const prefix = operation === 'push' ? ['-c', 'push.followTags=false', '-c', 'push.recurseSubmodules=no'] : operation === 'commit' ? [] : ['--no-replace-objects'];
  if (operation !== 'merge') return { prefix, env: undefined };
  const head = await run('git', ['-C', cwd, 'symbolic-ref', '-q', 'HEAD']);
  const ref = head.ok ? head.stdout.trim() : '';
  const heads = 'refs/heads/';
  return { prefix, env: ref.startsWith(heads) ? configEnv([[`branch.${ref.slice(heads.length)}.mergeoptions`, '']]) : undefined };
}

// What git runs for `git merge`, `cherry-pick` or `revert` with `args` in `cwd`, for member `key`:
// `{refusal}` before anything happens, or `{prefix, args, env}` to run it with. With no file protected, the
// arguments as given. Otherwise every revision named must resolve to a commit, and git is run with what
// was checked: the full object name, except for a name of a ref (a branch, a tag, `FETCH_HEAD`, the
// upstream), which is left so the default message of a merge stays, and which only another git command
// moves. It would bring in a listed file `HEAD` does not hold: a merge brings the commits neither `HEAD`
// nor a branch of origin holds; a pick makes new commits, so each picked one counts. Or, for a squash
// merge, pick or revert, which leave the commit that adds the file behind, it would put contents or a
// mode `HEAD` does not have at a listed file that an unpublished commit added. `--continue` commits the
// index, so the commit rule is asked of it.
async function bringing(service, id, key, cwd, operation, args, run) {
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
  if (!inForce(rec).length) return { args, prefix: [], env: undefined };
  const options = await bringOptions(service, id, key, cwd, run, operation);
  let checked;
  try { checked = await checkedBring(rec, cwd, operation, args, run); }
  catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    checked = { refusal: unchecked(error.message) };
  }
  return checked.refusal ? { refusal: checked.refusal } : { ...options, args: checked.args };
}

async function checkedBring(rec, cwd, operation, args, run) {
  const named = revisionsIn(operation, args);
  if (named.refusal) return named;
  if (named.ending) {
    if (named.ending !== '--continue') return { args };
    const stop = stoppedIn(rec, cwd);
    if (!stop) return { args };
    const tree = sidesFrom(stop.sides, await Promise.all(stop.sides.map(commit => run('git', treeArgs(cwd, commit), { maxBuffer: MANY }))));
    if (!tree.ok) return { refusal: unchecked(tree.stderr) };
    const listing = await run('git', [...asStored(cwd), 'ls-files', '-s', '-z'], { maxBuffer: MANY });
    if (!listing.ok) return { refusal: unchecked(listing.stderr) };
    const refused = broken(inForce(rec), tree.sides, indexEntries(listing.stdout).entries);
    return refused.length ? { refusal: neither(refused, stop.what) } : { args };
  }
  if (named.option || (operation !== 'merge' && !named.revisions.length)) return { refusal: `name the commits to ${operation}${named.option ? ` and leave out ${named.option}` : ''}: files ${BEFORE} are protected here, and only named commits are checked` };
  const git = argv => run('git', [...asStored(cwd), ...argv], { maxBuffer: MANY });
  const unresolved = text => ({ refusal: `${text} does not name a commit that can be read, and files ${BEFORE} are protected here, so only commits that can be read are brought in` });
  // The commit an object name or revision names, as its full object name, or null. The revision is
  // read as it is: `:/text` is a search that a suffix would change.
  const resolve = async text => {
    const object = await git(['rev-parse', '-q', '--verify', text]);
    if (!object.ok) return null;
    const [named] = shaLines(object.stdout);
    const commit = await git(['rev-parse', '-q', '--verify', `${named}^{commit}`]);
    return commit.ok ? shaLines(commit.stdout)[0] || null : null;
  };
  const resolved = new Map();
  const wanted = named.revisions.length ? named.revisions : [{ text: '@{upstream}', index: -1, keep: true }];
  for (const revision of wanted) {
    if (operation === 'merge' && revision.text === 'FETCH_HEAD') {
      const shas = [];
      for (const head of fetchedHeads(cwd)) {
        const sha = FULL.test(head) ? await resolve(head) : null;
        if (!sha) return unresolved('FETCH_HEAD');
        shas.push(sha);
      }
      if (!shas.length) return unresolved('FETCH_HEAD');
      resolved.set(revision.index, { shas, keep: true });
      continue;
    }
    const sha = await resolve(revision.text);
    if (sha) {
      const symbolic = await git(['rev-parse', '--symbolic-full-name', revision.text]);
      resolved.set(revision.index, { shas: [sha], keep: revision.keep || (operation === 'merge' && symbolic.ok && /^(?:refs\/|HEAD$)/.test(symbolic.stdout.trim())) });
      continue;
    }
    if (operation !== 'merge' && /\.\.|^\^/.test(revision.text)) {
      // A range is every commit it covers, in the order git picks or reverts them.
      const listing = await git(['rev-list', ...(operation === 'cherry-pick' ? ['--reverse'] : []), revision.text, '--']);
      const shas = listing.ok ? shaLines(listing.stdout) : [];
      if (!shas.length) return unresolved(revision.text);
      resolved.set(revision.index, { shas, keep: false });
      continue;
    }
    return unresolved(revision.text);
  }
  const rewritten = args.flatMap((arg, i) => !resolved.has(i) || resolved.get(i).keep ? [arg] : resolved.get(i).shas);
  const shas = [...new Set([...resolved.values()].flatMap(entry => entry.shas))];
  const reading = operation === 'merge' ? { log: [...shas, '--not', 'HEAD', '--remotes=origin'] }
    : { commits: shas, mainline: named.mainline, revert: operation === 'revert' };
  const { found, touched, failed } = await additions(run, cwd, rec, reading);
  if (!found) return { refusal: unchecked(failed) };
  if (!touched.length) return { args: rewritten };
  const tree = await treeOf(run, cwd, 'HEAD');
  if (!tree.ok) return { refusal: unchecked(tree.stderr) };
  // A plain merge brings the adding commit along, so for a path `HEAD` holds the push check answers.
  if (operation === 'merge' && !named.squash) {
    for (const name of [...found.keys()]) if (tree.entries.has(name)) found.delete(name);
    return found.size ? { refusal: `${added(found)} ${REDO_ELSEWHERE}` } : { args: rewritten };
  }
  const refused = new Map(), histories = new Map();
  let held = false;
  for (const { name, commit, source, adds } of touched) {
    const ours = tree.entries.get(name);
    if (ours !== undefined) {
      const theirs = await treeOf(run, cwd, source, name);
      if (!theirs.ok) return { refusal: unchecked(theirs.stderr) };
      if (theirs.entries.get(name) === ours) continue;
    }
    // What the unpublished history of those contents added, as the push check reads it.
    if (!histories.has(source)) histories.set(source, await additions(run, cwd, rec, { log: [source, '--not', '--remotes=origin'] }));
    const history = histories.get(source);
    if (!history.found) return { refusal: unchecked(history.failed) };
    // A file `HEAD` lacks is named by the commit that brings it, and failing that by the one that added it.
    const adding = ours === undefined && adds ? [commit] : history.found.get(name);
    if (!adding) continue;
    refused.set(name, adding);
    held ||= ours !== undefined;
  }
  return refused.size ? { refusal: `${added(refused)} ${held ? `Ask the user about ${refused.size === 1 ? 'it' : 'them'}` : REDO_ELSEWHERE}` } : { args: rewritten };
}

""")

# the switch itself
s = sub(s, "  const tryGit = (dir, args, extra) => commandAsync('git', ['-C', dir, ...args], { env: env(extra), timeout: 120000 });",
          "  const tryGit = (dir, args, extra) => commandAsync('git', ['-C', dir, ...(READING.has(args[0]) ? [...READ_SETTINGS, '--no-replace-objects'] : []), ...args], { env: env(extra), timeout: 120000 });")
s = sub(s, """    return names(await looking(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']))
      .some(line => line[0] !== 'A' || !wasIgnored(line.slice(3)));""",
          """    return statusLines(await looking(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']))
      .some(line => line[0] !== 'A' || !wasIgnored(line.slice(3)));""")
s = sub(s, """      if (failed) return refused('copy_failed', `a protected file could not be copied out of the checkout, so nothing was changed (${failed})`);
""", """      if (failed) return refused('copy_failed', `a protected file could not be copied out of the checkout, so nothing was changed (${failed})`);
      // What the new base ignores on disk now, read while it is still checked out, joins what was in force
      // during the switch, except what the old side tracks. Saved with the step that follows, before
      // anything moves back, so a repeated abort ends with the same list.
      const now = await readIgnored(commandAsync, service, id, rec.worktree, rec.ignored || [], { env: env(), timeout: 120000 });
      if (!now.ok) throw new Error(now.stderr.trim() || 'git status failed');
      const old = await tracked(rec.before);
      const oldSide = new Set(old);
      rec.restored = [...new Set([...(rec.ignored || []), ...now.ignored.filter(name => !(name.endsWith('/') ? old.some(file => file.startsWith(name)) : oldSide.has(name)))])];
""")
s = sub(s, """      await here('update-ref', backup('after'), kept);
      rec.answer = { new_work: !heads.includes(head) || !trees.includes(staged) || !trees.includes(working), ref: backup('after'), ...(copies ? { copies } : {}) };""",
          """      await here('update-ref', backup('after'), kept);
      // The protected files the commits kept at `after` add, which GitHub's branch does not hold the same.
      const adds = await additions(commandAsync, rec.worktree, { restored: rec.restored }, { log: [kept, '--not', '--remotes=origin'] });
      if (!adds.found) throw new Error(unchecked(adds.failed));
      if (adds.found.size && rec.remote_tip) {
        const against = await againstTip(commandAsync, rec.worktree, adds.found, rec.remote_tip);
        if (against.failed !== undefined) throw new Error(unchecked(against.failed));
      }
      rec.answer = { new_work: !heads.includes(head) || !trees.includes(staged) || !trees.includes(working), ref: backup('after'), ...(copies ? { copies } : {}),
        ...(adds.found.size ? { protected: [...adds.found.keys()] } : {}) };""")
s = sub(s, "    return refused(code, reason, left.new_work || left.copies ? left : {});",
          "    return refused(code, reason, left.new_work || left.copies || left.protected ? left : {});")
s = sub(s, "commandAsync('git', ['-C', rec.worktree, 'ls-files', '-s', '-z'], { env: env(copy), maxBuffer: MANY });",
          "commandAsync('git', [...asStored(rec.worktree), 'ls-files', '-s', '-z'], { env: env(copy), maxBuffer: MANY });")
s = sub(s, "publishRefusal, pushRefusal, bringRefusal, bringOptions,", "publishRefusal, pushRefusal, bringing, bringOptions,")
save(p, s)

# ---------------------------------------------------------------- machine/service.js
p = 'machine/service.js'
s = load(p)
s = sub(s, """    const run = (program, argv) => command(program, argv, { cwd });
    let result;
    // The member a base switch's journal keys its state by.
    const member = session.repos ? input.repo : 'primary';""", """    const run = (program, argv, env) => command(program, argv, { cwd, ...(env ? { env: { ...process.env, ...env } } : {}) });
    let result;
    // The member a base switch's journal keys its state by.
    const member = session.repos ? input.repo : 'primary';
    // How git runs this operation while files are protected: the settings that change it are off.
    const protection = what => require('./lib/base-switch').bringOptions(this, session.thread_id, member, cwd, commandAsync, what);""")
s = sub(s, """      result = run('git', [...gitIdentityArgs(cwd), 'commit', '-m', input.message, ...(merging || result.whole ? [] : ['--', ...input.paths])]);""",
          """      const options = await protection('commit');
      result = run('git', [...options.prefix, ...gitIdentityArgs(cwd), 'commit', '-m', input.message, ...(merging || result.whole ? [] : ['--', ...input.paths])], options.env);""")
s = between(s, "    // Bringing in a file ignored before the thread moved is refused before anything happens.", "    if (operation === 'push' || operation === 'pr') {", """    // Bringing in a file ignored before the thread moved is refused before anything happens, and git runs
    // with what was checked.
    const brought = ['merge', 'cherry-pick', 'revert'].includes(operation)
      ? await require('./lib/base-switch').bringing(this, session.thread_id, member, cwd, operation, args, commandAsync) : null;
    if (brought?.refusal) result = { ok: false, status: 1, stdout: '', stderr: `${brought.refusal}.\\n` };
    else if (operation === 'merge') result = await this.win.withMergeCheck(session, cwd, args, () => run('git', [...brought.prefix, ...gitIdentityArgs(cwd), 'merge', ...brought.args], brought.env));
    else if (operation === 'cherry-pick') result = run('git', [...brought.prefix, ...gitIdentityArgs(cwd), 'cherry-pick', ...brought.args], brought.env);
    else if (operation === 'revert') result = run('git', [...brought.prefix, ...gitIdentityArgs(cwd), 'revert', ...brought.args], brought.env);
""")
s = sub(s, "      else if (operation === 'push') result = run('git', ['push', ...sent]);",
          "      else if (operation === 'push') {\n        const options = await protection('push');\n        result = run('git', [...options.prefix, 'push', ...sent], options.env);\n      }")
save(p, s)

# ---------------------------------------------------------------- machine/lib/native/integration.js
p = 'machine/lib/native/integration.js'
s = load(p)
s = sub(s, """    const { bringRefusal, bringOptions } = require('../base-switch'), member = multi ? alias : 'primary';
    const refusal = await bringRefusal(service, caller.thread_id, member, cwd, 'merge', [sha], run);
    check(!refusal, refusal);
    const result = await service.win.withMergeCheck(caller, cwd, [sha], () => run('git', [...bringOptions(service, caller.thread_id, member), ...identity(cwd), 'merge', '--no-edit', sha], { cwd }));""",
          """    const { bringing } = require('../base-switch'), member = multi ? alias : 'primary';
    const brought = await bringing(service, caller.thread_id, member, cwd, 'merge', [sha], run);
    check(!brought.refusal, brought.refusal);
    const result = await service.win.withMergeCheck(caller, cwd, [sha], () => run('git', [...brought.prefix, ...identity(cwd), 'merge', '--no-edit', ...brought.args],
      { cwd, ...(brought.env ? { env: { ...process.env, ...brought.env } } : {}) }));""")
save(p, s)

# ---------------------------------------------------------------- viewer/app/base-switch.js
p = 'viewer/app/base-switch.js'
s = load(p)
s = sub(s, "const restoredText = (mark, reply) => `The thread is back on \\`${mark.from}\\`.${reply.new_work && reply.ref ? ` Work done since the switch began is kept at ${reply.ref}.` : ''}${copiedText(reply)}`;",
          "const restoredText = (mark, reply) => `The thread is back on \\`${mark.from}\\`.${reply.new_work && reply.ref ? ` Work done since the switch began is kept at ${reply.ref}.` : ''}${copiedText(reply)}${keptText(mark, reply)}`;\n"
          "// The kept commits add a protected file: bringing them back whole would publish it.\n"
          "const keptText = (mark, reply) => (reply.protected?.length\n"
          "  ? ` The commits kept at ${reply.ref} add ${listed(reply.protected)}, which ${reply.protected.length === 1 ? 'was' : 'were'} ignored before the thread moved to another base, so ${reply.protected.length === 1 ? 'it stays' : 'they stay'} protected: do not pick, merge or revert that commit back whole. Do the other changes again on \\`${mark.from}\\` without ${reply.protected.length === 1 ? 'that file' : 'those files'} (\\`git show ${reply.ref}:<path>\\` reads them), then switch again.`\n"
          "  : '');")
s = sub(s, "  const back = reply.new_work || reply.copies ? ` ${restoredText(mark, reply)}` : '';",
          "  const back = reply.new_work || reply.copies || reply.protected ? ` ${restoredText(mark, reply)}` : '';")
save(p, s)

# ---------------------------------------------------------------- tests and documents
extra = pathlib.Path(__file__).with_name('R19-apply-tests.py')
if extra.exists():
    exec(compile(extra.read_text(), str(extra), 'exec'), {'sub': sub, 'between': between, 'load': load, 'save': save})
print('R19 applied')
