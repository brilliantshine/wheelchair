#!/usr/bin/env python3
"""R13: a protected file is never published from a thread; no permission is saved.

Run once from the repository root. Every old text must occur the expected number of times.
"""
import pathlib


def load(path):
    return pathlib.Path(path).read_text()


def save(path, text):
    pathlib.Path(path).write_text(text)


def sub(path, old, new, count=1):
    text = load(path)
    found = text.count(old)
    assert found == count, f'{path}: {found} of {count}: {old[:80]!r}'
    save(path, text.replace(old, new))


def region(path, start, end, new):
    """Replaces from `start` (included) up to `end` (excluded)."""
    text = load(path)
    assert text.count(start) == 1, f'{path}: start {text.count(start)}: {start[:80]!r}'
    assert text.count(end) == 1, f'{path}: end {text.count(end)}: {end[:80]!r}'
    a, b = text.index(start), text.index(end)
    assert a < b, f'{path}: order: {start[:60]!r}'
    save(path, text[:a] + new + text[b:])


S = 'machine/lib/base-switch.js'

region(S, '// Listed, and not committed by name since:', '// Ten names at most, then how many more.\n', '')
sub(S, "const shown = list => `${list.slice(0, 10).join(', ')}${list.length > 10 ? ` and ${list.length - 10} more` : ''}`;\n",
    r"""const shown = list => `${list.slice(0, 10).join(', ')}${list.length > 10 ? ` and ${list.length - 10} more` : ''}`;
const were = count => count === 1 ? 'was' : 'were';
const BEFORE = 'ignored before the thread moved to another base';
""")

sub(S, r"""  rec.step = step;
  const journal = read(service, id);
  // A switch being undone (`end`) takes back the names given during it. Otherwise the names on disk
  // are read again: the commit command saves them while a step runs, and a later change of base keeps them.
  const named = rec.end ? rec.named_before || []
    : [...new Set([...(journal.members[key]?.named || []), ...(rec.named || [])])];
  if (named.length) rec.named = named;
  else delete rec.named;
  journal.members[key] = rec;
""", r"""  rec.step = step;
  const journal = read(service, id);
  journal.members[key] = rec;
""")

region(S, "// Takes out of the index the kept-out files staged under `paths`", '// A round start and a switch start never run side by side', r"""// Whether a merge or pick under way brings `name`: such a file is not from this disk.
const arriving = (cwd, name, command) => ['MERGE_HEAD', 'CHERRY_PICK_HEAD'].some(ref => command('git', ['cat-file', '-e', `${ref}:${name}`], { cwd }).ok);

// Takes out of the index the listed files staged under `paths` (anywhere, when there are none) that
// `HEAD` does not hold. They stay on disk. Answers `{ok, held}` with their names, or git's failure.
function unstageKept(rec, cwd, paths, command) {
  const staged = command('git', ['diff', '--cached', '--name-only', '-z', '--no-renames', '--diff-filter=A', 'HEAD', '--', ...paths], { cwd, maxBuffer: MANY });
  if (!staged.ok) return staged;
  const held = names(staged.stdout).filter(name => listed(inForce(rec), name) && !arriving(cwd, name, command));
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

// Stages the paths a session of member `key` names in the checkout `cwd`, any checkout of the thread,
// answering as `command` does, with `note` naming what was left out. A listed file `HEAD` does not
// hold is new to the commit: naming one refuses the whole commit before anything is staged, and a
// folder or pattern leaves it out, also when staged already. `command` is the synchronous runner, so
// no other request comes between this and the commit.
async function stage(service, id, { key, cwd }, paths, { command }) {
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
  const list = inForce(rec);
  const add = items => ['add', '--', ...items];
  if (!list.length) return command('git', add(paths), { cwd });
  const tree = command('git', ['ls-tree', '-r', '-z', '--name-only', 'HEAD'], { cwd, maxBuffer: MANY });
  if (!tree.ok) return tree;
  const inHead = new Set(names(tree.stdout));
  const isNew = name => listed(list, name) && !inHead.has(name) && !arriving(cwd, name, command);
  const files = paths.filter(name => isFile(cwd, String(name)));
  const chosen = [...new Set(files.map(name => path.relative(cwd, path.resolve(cwd, String(name))).split(path.sep).join('/')))].filter(isNew);
  if (chosen.length) return { ok: false, status: 1, stdout: '',
    stderr: `${shown(chosen)} ${were(chosen.length)} ${BEFORE}, so it is not committed from this thread. Use another path, or ask the user to publish it.\n` };
  const others = paths.filter(name => !files.includes(name));
  let skipped = [];
  if (others.length) {
    const untracked = command('git', ['ls-files', '-o', '--exclude-standard', '-z', '--', ...others], { cwd, maxBuffer: MANY });
    if (!untracked.ok) return untracked;
    const unstaged = unstageKept(rec, cwd, others, command);
    if (!unstaged.ok) return unstaged;
    skipped = [...new Set([...names(untracked.stdout).filter(isNew), ...unstaged.held])];
  }
  let result;
  if (files.length) {
    result = command('git', add(files), { cwd });
    if (!result.ok) return result;
  }
  if (others.length) {
    // Git refuses to add from a folder it was told to ignore, so where `HEAD` holds something under a
    // listed folder only the new files in it are excluded, by name.
    const held = [...inHead].filter(name => listed(list, name));
    const whole = list.filter(entry => !held.some(name => listed([entry], name)));
    const exclude = [...whole, ...skipped.filter(name => !listed(whole, name))];
    result = await keepingIgnored(command, cwd, exclude, scratchFile(service, id, 'exclude'), add(others), { cwd });
  }
  return { ...result, note: skipped.length
    ? `Left out of the commit because they were ${BEFORE}: ${shown(skipped)}. They stay on disk. If one is meant to be shared, ask the user to publish it.\n` : '' };
}

// The listed files that commits add, each with the short hash of a commit that does: every commit of
// `log`, or each of `commits` against its parent number `mainline`, where `filter` D is what reverting
// it brings back. A rename adds its new name; a merge in a log adds only what none of its parents has.
// Answers `{found}`, or `{failed}` with git's words.
async function additions(run, cwd, rec, { log, commits = [], mainline, filter }) {
  const git = args => run('git', ['-C', cwd, ...args], { maxBuffer: MANY });
  let output = '';
  if (log) {
    const result = await git(['-c', 'log.showRoot=true', 'log', '-z', '--format=%x01%h', '--name-only', '--no-renames',
      '--diff-merges=combined', '--diff-filter=A', ...log, '--']);
    if (!result.ok) return { failed: result.stderr };
    output = result.stdout;
  }
  for (const commit of commits) {
    const parent = `${commit}^${mainline || 1}`;
    const has = (await git(['rev-parse', '-q', '--verify', parent])).ok;
    const result = await git(['diff-tree', '-r', '-z', '--name-only', '--no-renames', `--diff-filter=${filter}`,
      ...(has ? [parent, commit] : ['--root', '--no-commit-id', commit])]);
    if (!result.ok) return { failed: result.stderr };
    output += `\x01${commit}\0${result.stdout}`;
  }
  // Each name with the oldest commit that adds it. A commit's hash is followed by its names.
  const found = new Map();
  let commit, first;
  for (const token of names(output)) {
    if (token.startsWith('\x01')) { commit = token.slice(1); first = true; continue; }
    const name = first ? token.replace(/^\n/, '') : token;
    first = false;
    if (listed(inForce(rec), name)) found.set(name, commit);
  }
  return { found };
}

const unchecked = reason => `couldn't check these commits for files ${BEFORE} (${String(reason || '').trim().split('\n')[0] || 'git failed'})`;
const added = found => `these commits add ${shown([...found].map(([name, sha]) => `${name} (commit ${sha})`))}, which ${were(found.size)} ${BEFORE}.`;
// The names the tree of `commit` holds, as git's result with `held` added.
async function treeOf(run, cwd, commit) {
  const result = await run('git', ['-C', cwd, 'ls-tree', '-r', '-z', '--name-only', commit], { maxBuffer: MANY });
  return { ...result, held: new Set(names(result.stdout || '')) };
}

// The thread's lead, whose checkouts are the thread's own: the live one, else the latest.
function threadLead(service, id) {
  const isLive = s => s.status === 'starting' || service.isAgentLive(s, service.liveTmux()) !== false;
  return Object.values(service.sessions).filter(s => s.thread_id === id && s.role === 'lead' && s.worktree && !s.project_lead && !s.assistant)
    .sort((a, b) => isLive(b) - isLive(a) || String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
}

// Why publishing `commits` from `cwd` is refused for member `key`, or null. Every commit no branch of
// origin holds is read, since a file added and later removed is published too. A listed file is
// accepted only when the thread's branch on GitHub already holds that path: `tip` when the caller has
// just read it (null when the branch is not there), else `branch`, or the lead's, is read now.
async function publishRefusal(service, id, key, cwd, commits, run, { branch, tip } = {}) {
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
  if (!inForce(rec).length) return null;
  const { found, failed } = await additions(run, cwd, rec, { log: [...commits, '--not', '--remotes=origin'] });
  if (!found) return unchecked(failed);
  if (!found.size) return null;
  let at = tip;
  if (at === undefined) {
    const lead = branch ? null : threadLead(service, id);
    const thread = branch || (lead?.repos ? lead.repos[key]?.branch : lead?.branch);
    if (thread) {
      try { at = (await service.fetchHandoffBranch(cwd, thread)).remote_tip; }
      catch (error) { return unchecked(error.message); }
    }
  }
  if (at) {
    const tree = await treeOf(run, cwd, at);
    if (!tree.ok) return unchecked(tree.stderr);
    for (const name of [...found.keys()]) if (tree.held.has(name)) found.delete(name);
    if (!found.size) return null;
  }
  const member = key === 'primary' ? '' : ` --repo ${key}`;
  // Agents cannot rewrite history, so only a switch done again drops a commit.
  const otherwise = DONE.includes(rec.step) ? 'Stop and ask the user'
    : `Run \`wc.js session switch-base --abort${member}\`, then \`wc.js session switch-base ${rec.to}${member}\` to switch again`;
  return `${added(found)} ${otherwise}`;
}

// The refusal for publishing from `cwd`, by `git push` with `args` or by a pull request (no `args`):
// HEAD and every source the arguments name are read.
async function pushRefusal(service, id, key, cwd, args, run) {
  if (!THREAD.test(id) || !inForce(read(service, id).members[key]).length) return null;
  const commits = ['HEAD'];
  for (const arg of args) {
    if (['--all', '--branches', '--mirror'].includes(arg)) commits.push('--branches');
    if (arg === '--tags' || arg === '--mirror') commits.push('--tags');
    if (arg.startsWith('-')) continue;
    const source = arg.replace(/^\+/, '').split(':')[0];
    if (source.includes('*')) commits.push(`--glob=${source}`);
    else if (source && (await run('git', ['-C', cwd, 'rev-parse', '-q', '--verify', `${source}^{commit}`])).ok) commits.push(source);
  }
  return publishRefusal(service, id, key, cwd, commits, run);
}

// The revisions `git merge`, `cherry-pick` or `revert` with `args` names, and the parent `-m` picks.
// Null when the arguments only go on with or give up what was begun.
function revisionsIn(operation, args) {
  const revisions = [];
  let mainline;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (['--abort', '--continue', '--skip', '--quit'].includes(arg)) return null;
    if (arg === '-') revisions.push('@{-1}');
    else if (operation === 'merge') {
      if (/^(-[nqve]*[mFsX]|--(message|file|strategy|strategy-option|into-name|cleanup))$/.test(arg)) i++;
      else if (!arg.startsWith('-')) revisions.push(arg);
    } else {
      const parent = /^(?:-[enxrs]*m|--mainline(?:=|$))(\d*)$/.exec(arg);
      if (parent) mainline = Number(parent[1] || args[++i]);
      else if (/^(-[enxrs]*X|--(strategy|strategy-option|cleanup|empty))$/.test(arg)) i++;
      else if (!arg.startsWith('-') || /^--(all|branches|tags|remotes|glob|not|exclude|max-count)\b/.test(arg)) revisions.push(arg);
    }
  }
  return { revisions, mainline };
}

// Why `git merge`, `cherry-pick` or `revert` with `args` in `cwd` is refused for member `key` before it
// runs, or null: it would bring in a listed file `HEAD` does not hold. A merge brings the commits
// neither `HEAD` nor a branch of origin holds; a pick makes new commits, so each picked one counts.
async function bringRefusal(service, id, key, cwd, operation, args, run) {
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
  if (!inForce(rec).length) return null;
  const named = revisionsIn(operation, args);
  if (!named) return null;
  const git = argv => run('git', ['-C', cwd, ...argv], { maxBuffer: MANY });
  let reading;
  if (operation === 'merge') {
    const heads = [];
    for (const revision of named.revisions.length ? named.revisions : ['@{upstream}'])
      if ((await git(['rev-parse', '-q', '--verify', `${revision}^{commit}`])).ok) heads.push(revision);
    if (!heads.length) return null;
    reading = { log: [...heads, '--not', 'HEAD', '--remotes=origin'] };
  } else {
    if (!named.revisions.length) return null;
    const list = await git(['rev-list', '--no-walk=unsorted', '--abbrev-commit', ...named.revisions, '--']);
    if (!list.ok) return unchecked(list.stderr);
    reading = { commits: list.stdout.split('\n').filter(Boolean), mainline: named.mainline, filter: operation === 'revert' ? 'D' : 'A' };
  }
  const { found, failed } = await additions(run, cwd, rec, reading);
  if (!found) return unchecked(failed);
  if (!found.size) return null;
  const tree = await treeOf(run, cwd, 'HEAD');
  if (!tree.ok) return unchecked(tree.stderr);
  for (const name of [...found.keys()]) if (tree.held.has(name)) found.delete(name);
  return found.size ? `${added(found)} Have the work redone with the file at another path, or ask the user to publish it` : null;
}

""")

sub(S, r"""  const sessions = () => Object.values(service.sessions).filter(s => s.thread_id === id);
  const isLive = s => s.status === 'starting' || service.isAgentLive(s, service.liveTmux()) !== false;
  const lead = sessions().filter(s => s.role === 'lead' && s.worktree && !s.project_lead && !s.assistant)
    .sort((a, b) => isLive(b) - isLive(a) || String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
""", r"""  const sessions = () => Object.values(service.sessions).filter(s => s.thread_id === id);
  const isLive = s => s.status === 'starting' || service.isAgentLive(s, service.liveTmux()) !== false;
  const lead = threadLead(service, id);
""")

sub(S, r"""  // first saved at `after`. A file committed by name before the switch (`own`) is the thread's change.
  const wasIgnored = name => listed(rec.ignored || [], name) && !(rec.own || []).includes(name);
""", r"""  // first saved at `after`. A listed file the branch held when the switch began is the thread's change.
  async function ignoredAtStart() {
    const before = new Set(rec.before ? await tracked(rec.before) : []);
    return name => listed(rec.ignored || [], name) && !before.has(name);
  }
""")
sub(S, r"""  async function unstageIgnored(extra) {
    const onBase = new Set(await tracked(rec.base));
""", r"""  async function unstageIgnored(extra) {
    const onBase = new Set(await tracked(rec.base));
    const wasIgnored = await ignoredAtStart();
""")
sub(S, r"""  const dirty = async () => names(await looking(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']))
    .some(line => line[0] !== 'A' || !wasIgnored(line.slice(3)));
""", r"""  const dirty = async () => {
    const wasIgnored = await ignoredAtStart();
    return names(await looking(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']))
      .some(line => line[0] !== 'A' || !wasIgnored(line.slice(3)));
  };
""")
sub(S, r"""    const onBranchNow = new Set(await tracked(before));
    const own = (rec.named || []).filter(name => onBranchNow.has(name));
""", '')
sub(S, "base: found.target, common, commits, own,\n", "base: found.target, common, commits,\n")
sub(S, "    const ignored = await publishRefusal(service, id, key, rec.worktree, [input.commit], commandAsync);\n",
    "    const ignored = await publishRefusal(service, id, key, rec.worktree, [input.commit], commandAsync, { tip: first.sha });\n")
sub(S, r"""worktree: member.worktree, kept: inForce(saved), ignored: inForce(saved),
        named_before: saved?.named || [], ...(saved?.named ? { named: saved.named } : {}) };
""", r"""worktree: member.worktree, kept: inForce(saved), ignored: inForce(saved) };
""")
sub(S, "stage, savingGit, saveIgnored, publishRefusal, pushRefusal };", "stage, savingGit, saveIgnored, publishRefusal, pushRefusal, bringRefusal };")

V = 'machine/service.js'
sub(V, r"""    let note = '', recordNamed;
    if (operation === 'commit') {
      result = await require('./lib/base-switch').stage(this, session.thread_id, { key: member, cwd }, input.paths, { command });
      note = result.note || '';
      recordNamed = result.record;
    }
""", r"""    let note = '';
    if (operation === 'commit') {
      result = await require('./lib/base-switch').stage(this, session.thread_id, { key: member, cwd }, input.paths, { command });
      note = result.note || '';
    }
""")
sub(V, r"""    // Whatever git answered: the base switch decides by what the tip holds now.
    recordNamed?.();
""", '')
sub(V, r"""    if (operation === 'merge') result = await this.win.withMergeCheck(session, cwd, args, () => run('git', [...gitIdentityArgs(cwd), 'merge', ...args]));
    if (operation === 'cherry-pick') result = run('git', [...gitIdentityArgs(cwd), 'cherry-pick', ...args]);
    if (operation === 'revert') result = run('git', [...gitIdentityArgs(cwd), 'revert', ...args]);
""", r"""    // Bringing in a file ignored before the thread moved is refused before anything happens.
    const bringing = ['merge', 'cherry-pick', 'revert'].includes(operation)
      && await require('./lib/base-switch').bringRefusal(this, session.thread_id, member, cwd, operation, args, commandAsync);
    if (bringing) result = { ok: false, status: 1, stdout: '', stderr: `${bringing}.\n` };
    else if (operation === 'merge') result = await this.win.withMergeCheck(session, cwd, args, () => run('git', [...gitIdentityArgs(cwd), 'merge', ...args]));
    else if (operation === 'cherry-pick') result = run('git', [...gitIdentityArgs(cwd), 'cherry-pick', ...args]);
    else if (operation === 'revert') result = run('git', [...gitIdentityArgs(cwd), 'revert', ...args]);
""")
sub(V, "publishRefusal(this, input.thread_id, 'primary', worktree, [input.sha], commandAsync);",
    "publishRefusal(this, input.thread_id, 'primary', worktree, [input.sha], commandAsync, { branch });", 2)

I = 'machine/lib/native/integration.js'
sub(I, r"""    const result = await service.win.withMergeCheck(caller, cwd, [sha],""", r"""    const refusal = await require('../base-switch').bringRefusal(service, caller.thread_id, multi ? alias : 'primary', cwd, 'merge', [sha], run);
    check(!refusal, refusal);
    const result = await service.win.withMergeCheck(caller, cwd, [sha],""")

A = 'machine/API.md'
region(A, 'The list holds for `commit`, `push` and `pr` on the git route', 'A later switch starts from that list:',
       "The list holds for `commit`, `merge`, `cherry-pick`, `revert`, `push` and `pr` on the git route, for the native worker merge and for the handoff pushes while the switch is under way, stopped on conflicts included, and after it, also once cleared (not after `aborted` or `contained`, which leave only the list of an earlier finished switch). No permission is saved: every answer is read from git. A listed file the thread's branch holds when a switch begins is the thread's change: it is carried over, and `continue` and `abort` keep it. `check` with `commit` and `push` refuse (`ignored_file`) when a commit on no `origin` branch adds a listed file, unless the thread's branch on GitHub, read at that moment, already holds that path. GitHub is read for this only when such a file is found; when it cannot be read the refusal says the commits could not be checked. The reason names each file with the short hash of a commit that adds it (ten at most, then how many more) and says what to do: abort and switch again while the switch is under way, stop and ask the user once it is finished or after a round. `git` `push` and `pr` and the handoff pushes give the same text. ")
sub(A, "A listed file not committed by name is not unsaved work: it is never committed and stays on disk,",
    "A listed file that `HEAD` does not hold is not unsaved work: it is never committed and stays on disk,")
region(A, 'After a base switch of the member (see `POST /v1/base-switch`), also while it is stopped', '`pr` adds `--base <the session',
       "After a base switch of the member (see `POST /v1/base-switch`), also while it is stopped on conflicts, or a round start that changed its base, a listed file is one ignored before the thread moved, and it is new to a commit when `HEAD` does not hold it. No permission is saved, and the rules below hold in every checkout of the thread, a worker's included. A listed file that `HEAD` holds is committed like any other: edited, deleted, by name or with its folder. A `commit` naming a new listed file is refused whole (`ok: false`, reason in `stderr`), with nothing staged or committed. Folders and patterns leave new listed files out, take out of the index those already staged (they stay on disk), and the output names what was left out (ten at most, then how many more) and says to ask the user if one is meant to be shared. A file that a merge or cherry-pick under way brings is neither refused nor left out. Git still refuses a wholly ignored folder. `merge`, `cherry-pick`, `revert` and the native worker merge are refused before anything happens when they would newly bring in a listed file that `HEAD` does not hold: `merge` by a commit that neither `HEAD` nor any `origin` branch holds, `cherry-pick` by any picked commit, `revert` by what a reverted commit deleted; ranges and `-m` are honoured, and `--abort`, `--continue`, `--skip` and `--quit` are never refused. After a finished switch or such a round, `push` and `pr` are refused (`ok: false`, reason in `stderr`; `gh` is not run) when `HEAD` or, for `push`, a source the arguments name has a commit, on no `origin` branch, that adds a listed file (a rename adds its new name; a merge only what no parent has) which the thread's branch on GitHub does not hold, or when git or GitHub cannot be read to tell. ")
sub(A, "Both forms push nothing when `sha` would publish a file ignored before the thread moved to another base (see `POST /v1/base-switch`):",
    "Both forms push nothing when `sha` would publish a file ignored before the thread moved to another base that the thread's branch on GitHub does not already hold (see `POST /v1/base-switch`):")

L = 'protocol/app/lead.md'
region(L, 'A push (`--finish` or `wc.js git push`), `wc.js git pr` or a handoff is refused', '\n\nIf the running base disappears',
       "Files ignored before the thread moved to another base, by a switch or by a new round, are protected. A push (`--finish` or `wc.js git push`), `wc.js git pr` or a handoff is refused when a commit adds one that the thread's branch on GitHub does not already hold. So are a commit that names a new one and a `wc.js git merge`, `cherry-pick`, `revert` or worker merge that would bring one in; a commit of a folder leaves it out. Never publish such a file yourself. If it is meant to be shared, only the lead posts a `command` card with the exact commit and push for that one file; the card names the file and warns that everyone who can see the repository will see it. While a switch is pending, finish it first. For a refused push, run `--abort` and switch again while a switch is pending; after a finished switch or a round, stop and ask the user. If the same refusal comes back after an abort and a new switch, abort, stay on the old base and ask the user. After a worker's merge is refused, have the work redone with the file at another path.")

G = 'docs/guide/threads.md'
sub(G, "stay in the checkout through the switch and later new rounds, are not backed up, and are committed or published only if one is committed by name in the thread's own checkout (a worker doing so in its own copy does not count), which is meant only for a file you want to share. Once GitHub",
    "stay in the checkout through the switch and later new rounds, are not backed up, and agents never publish them: a commit, merge or push that would is refused or leaves them out. If one is meant to be shared, the lead posts a command for you to run; it names the file and warns that everyone who can see the repository will see it. Once the thread's branch on GitHub holds it, it is edited and pushed like any other file. Once GitHub")
sub(G, "stay in the checkout, and are committed or published only if one is committed by name in the thread's own checkout (a worker doing so in its own copy does not count), which is meant only for a file you want to share. The same holds",
    "stay in the checkout, and agents never publish them; if one is meant to be shared, the lead posts a command for you to run, which names the file and warns who can see it. The same holds")

T = 'viewer/test/app-base-switch.test.js'
sub(T, "Committing a file by name will publish it, so do that only for a file that is meant to be shared (then push again, also if git answers that there is nothing to commit). Otherwise run \\\\`wc.js session switch-base --abort",
    "Run \\`wc.js session switch-base --abort") if False else None
sub(T, "Committing a file by name will publish it, so do that only for a file that is meant to be shared (then push again, also if git answers that there is nothing to commit). Otherwise run \\`wc.js session switch-base --abort",
    "Run \\`wc.js session switch-base --abort")

P = 'viewer/test/protocol-rules.test.js'
region(P, "  for (const part of ['`--finish` or `wc.js git push`), `wc.js git pr` or a handoff is refused'", "test('thread base rules name command syntax",
       r"""  for (const part of ['`--finish` or `wc.js git push`), `wc.js git pr` or a handoff is refused', 'by a switch or by a new round', 'Never publish such a file yourself',
    'only the lead posts a `command` card', 'everyone who can see the repository will see it', 'While a switch is pending, finish it first',
    'run `--abort` and switch again while a switch is pending', 'after a finished switch or a round, stop and ask the user',
    'abort, stay on the old base and ask the user', 'have the work redone with the file at another path']) assert.ok(section.includes(part), part);
  assert.doesNotMatch(section, /by name/);
});

""")
