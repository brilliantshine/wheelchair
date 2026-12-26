'use strict';

// The Git half of switching a running thread to another base (Spec S7). The hub owns the pending
// switch; this journals each step before it happens, so a repeated request resumes it. It also owns
// the list of files ignored before a change of base, which a round start saves here too.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const branches = require('./branches');
const { matches } = require('./thread-branch');

const THREAD = /^[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{40,64}$/;
const ACTIONS = ['start', 'continue', 'check', 'push', 'abort', 'clear', 'status'];
// A journal in one of these steps is no switch under way: an answer kept for a repeated request, or
// the list a round start saved (`round`).
const DONE = ['aborted', 'contained', 'cleared', 'round'];
// Phase 1 is complete from here on.
const MOVED = ['moved', 'pushing', 'pushed'];

// A path as an exclude pattern that names that path and no other.
const excluded = name => `/${name.replace(/[\\*?[]/g, '\\$&').replace(/ +$/, spaces => '\\ '.repeat(spaces.length)).replace(/[\r\n]/g, '?')}`;
// The names in git's NUL-separated output.
const names = output => output.split('\0').filter(Boolean);
// Whether `name` is on a saved list; an entry ending in `/` covers what is under it.
const listed = (list, name) => list.some(entry => entry.endsWith('/') ? name.startsWith(entry) : name === entry);
// Ten names at most, then how many more.
const shown = list => `${list.slice(0, 10).join(', ')}${list.length > 10 ? ` and ${list.length - 10} more` : ''}`;
const were = count => count === 1 ? 'was' : 'were';
const BEFORE = 'ignored before the thread moved to another base';
// Room for the names of a large checkout or history.
const MANY = 64 * 1024 * 1024;

function journalFile(service, id) { return path.join(service.stateDir, 'base-switches', `${id}.json`); }
// A new name for a short-lived file beside the journals.
function scratchFile(service, id, kind) {
  const file = path.join(path.dirname(journalFile(service, id)), `${randomUUID()}.${kind}`);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  return file;
}
function read(service, id) {
  try { return JSON.parse(fs.readFileSync(journalFile(service, id), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return { members: {} }; throw error; }
}
function write(service, id, journal) {
  const file = journalFile(service, id);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = path.join(path.dirname(file), randomUUID());
  fs.writeFileSync(temp, JSON.stringify(journal), { mode: 0o600 });
  fs.renameSync(temp, file);
}
function open(service, id) {
  return THREAD.test(id) ? Object.values(read(service, id).members).filter(rec => !DONE.includes(rec.step)) : [];
}
function pending(service, id) { return open(service, id).length > 0; }
function preparing(service, id) { return open(service, id).some(rec => !MOVED.includes(rec.step)); }

function isFile(worktree, name) {
  try { return !fs.lstatSync(path.resolve(worktree, name)).isDirectory(); }
  catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return false; throw error; }
}

// The saved list that applies to a member's checkout. It is the switch's own while that is under way,
// stopped on conflicts too, and once finished: the new base still lacks the rules. A round's list
// applies for the same reason. An aborted or
// contained switch is back on the old base, so what a finished switch before it left applies.
const inForce = rec => !rec ? [] : (['aborted', 'contained'].includes(rec.step) ? rec.kept : rec.ignored) || [];

// Runs git with the files on `list` ignored, beside what the user's own excludes file names. `run`
// is `command` or `commandAsync`, and the answer is its own.
async function keepingIgnored(run, worktree, list, file, args, options) {
  const git = argv => run('git', ['-C', worktree, ...argv], options);
  const configured = await git(['config', '--path', '--get', 'core.excludesFile']);
  const own = configured.ok ? configured.stdout.replace(/\r?\n$/, '')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'git', 'ignore');
  let theirs = '';
  if (own) {
    try { theirs = fs.readFileSync(path.resolve(worktree, own), 'utf8'); }
    catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
  }
  fs.writeFileSync(file, [theirs, ...list.map(excluded), ''].join('\n'), { mode: 0o600 });
  try { return await git(['-c', `core.excludesFile=${file}`, ...args]); }
  finally { fs.rmSync(file, { force: true }); }
}

// Writes `rec` as member `key`'s record at `step`.
function saveRecord(service, id, key, rec, step) {
  rec.step = step;
  const journal = read(service, id);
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

// Whether a merge or pick under way brings `name`: such a file is not from this disk.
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

// A round start and a switch start never run side by side: each looks for the other under this lock.
function exclusive(service, id, work) { return service.withThreadLock(`\0base-switch:${id}`, work); }
function guardRound(service, input, work) {
  const id = String(input?.thread_id);
  return exclusive(service, id, () => {
    if (pending(service, id)) throw Object.assign(new Error('a base switch is pending'), { status: 409 });
    return work();
  });
}

function invalid() { throw Object.assign(new Error('invalid base switch request'), { status: 400 }); }
function refused(code, reason, extra = {}) { return { outcome: 'refused', code, reason, ...extra }; }

async function run(service, input, { commandAsync, gitIdentityArgs, fault } = {}) {
  const name = value => typeof value === 'string' && value && !value.startsWith('-') && !value.includes('\0');
  if (!input || !THREAD.test(input.thread_id) || !ACTIONS.includes(input.action)
      || typeof input.operation !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(input.operation)
      || (input.alias !== undefined && !name(input.alias)) || !name(input.project)
      || !name(input.from_base) || !name(input.to_base)
      || (input.action === 'push' && !SHA.test(input.commit))
      || (input.action === 'check' && input.commit !== undefined && !SHA.test(input.commit))) invalid();
  // A repeated request joins the running one.
  const key = JSON.stringify([input.thread_id, input.alias, input.action, input.operation, input.from_base, input.to_base, input.commit, input.offline_ok]);
  service.baseSwitchRunning ||= new Map();
  const running = service.baseSwitchRunning.get(key);
  if (running) return running;
  const context = switcher(service, input, { commandAsync, gitIdentityArgs, fault });
  const work = () => service.withThreadLock(input.thread_id, context.act);
  const started = input.action === 'start' ? exclusive(service, input.thread_id, work) : work();
  service.baseSwitchRunning.set(key, started);
  try { return await started; }
  finally { service.baseSwitchRunning.delete(key); }
}

function switcher(service, input, { commandAsync, gitIdentityArgs, fault }) {
  const id = input.thread_id;
  const sessions = () => Object.values(service.sessions).filter(s => s.thread_id === id);
  const isLive = s => s.status === 'starting' || service.isAgentLive(s, service.liveTmux()) !== false;
  const lead = threadLead(service, id);
  const key = lead?.repos ? input.alias : 'primary';
  const member = !lead ? null : lead.repos
    ? (Object.hasOwn(lead.repos, input.alias || '') ? lead.repos[input.alias] : null)
    : (input.alias === undefined && path.isAbsolute(input.project) ? { path: input.project, worktree: lead.worktree, branch: lead.branch } : null);
  const env = extra => ({ ...process.env, GIT_TERMINAL_PROMPT: '0', ...extra });
  const tryGit = (dir, args, extra) => commandAsync('git', ['-C', dir, ...args], { env: env(extra), timeout: 120000 });
  const git = async (dir, args, extra) => {
    const result = await tryGit(dir, args, extra);
    if (!result.ok) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
    return result.stdout.trim();
  };

  let rec;
  // Every step is saved before it happens.
  const save = step => {
    saveRecord(service, id, key, rec, step);
    fault?.(step);
  };

  const here = (...args) => git(rec.worktree, args);
  // Untrimmed, for lists of names.
  const raw = async (args, extra) => {
    const result = await tryGit(rec.worktree, args, extra);
    if (!result.ok) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
    return result.stdout;
  };
  // The rule for files that are not plainly committed. What was ignored when the switch began stays
  // on disk through everything and goes into no commit and no ref, whichever base is checked out and
  // even if it is staged meanwhile. `continue` commits the conflicted files, edits and deletions of
  // tracked files and what else the lead staged. `abort` removes or overwrites nothing that it has not
  // first saved at `after`. A listed file the branch held when the switch began is the thread's change.
  async function ignoredAtStart() {
    const before = new Set(rec.before ? await tracked(rec.before) : []);
    return name => listed(rec.ignored || [], name) && !before.has(name);
  }
  const tracked = async commit => names(await raw(['ls-tree', '-r', '-z', '--name-only', commit]));
  // Takes files ignored at the start out of an index, never off the disk. Answers their names.
  async function unstageIgnored(extra) {
    const onBase = new Set(await tracked(rec.base));
    const wasIgnored = await ignoredAtStart();
    const staged = [...new Set(names(await raw(['ls-files', '-z'], extra)))].filter(name => wasIgnored(name) && !onBase.has(name));
    if (staged.length) await git(rec.worktree, ['--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--', ...staged], extra);
    return staged;
  }
  // Every command that looks at untracked files runs through here.
  async function looking(args, extra) {
    const result = await keepingIgnored(commandAsync, rec.worktree, rec.ignored || [], scratchFile(service, id, 'exclude'), args, { env: env(extra), timeout: 120000 });
    if (!result.ok) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
    return result.stdout;
  }
  const rev = async ref => {
    const result = await tryGit(rec.worktree, ['rev-parse', '-q', '--verify', `${ref}^{commit}`]);
    return result.ok ? result.stdout.trim() : null;
  };
  const tree = commit => here('rev-parse', `${commit}^{tree}`);
  const onBranch = async () => {
    const result = await tryGit(rec.worktree, ['symbolic-ref', '-q', '--short', 'HEAD']);
    return result.ok ? result.stdout.trim() : null;
  };
  const inProgress = async () => {
    for (const marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply']) {
      if (fs.existsSync(path.resolve(rec.worktree, await here('rev-parse', '--git-path', marker)))) return true;
    }
    return false;
  };
  // A file ignored at the start and staged since is not part of the change.
  const dirty = async () => {
    const wasIgnored = await ignoredAtStart();
    return names(await looking(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']))
      .some(line => line[0] !== 'A' || !wasIgnored(line.slice(3)));
  };
  const identity = () => gitIdentityArgs(rec.worktree);
  const dates = () => ({ GIT_AUTHOR_DATE: rec.date, GIT_COMMITTER_DATE: rec.date });
  const backup = leaf => `refs/wheelchair/base-switch/${id}/${input.operation}/${leaf}`;

  // The trees of what is staged (unmerged paths taken from the working files) and of everything in
  // the checkout, worked out on a copy of its index. Files ignored at the start are in neither.
  async function snapshot() {
    const file = scratchFile(service, id, 'index');
    const copy = { GIT_INDEX_FILE: file };
    const scratch = args => git(rec.worktree, args, copy);
    try {
      const index = path.resolve(rec.worktree, await here('rev-parse', '--git-path', 'index'));
      const saved = fs.statSync(index);
      fs.copyFileSync(index, file);
      // An older time makes git read again any file changed just as the index was written.
      fs.utimesSync(file, saved.atime, new Date((Math.floor(saved.mtimeMs / 1000) - 1) * 1000));
      const unmerged = names(await raw(['diff', '--name-only', '-z', '--diff-filter=U'], copy));
      if (unmerged.length) await scratch(['--literal-pathspecs', 'add', '-A', '-f', '--', ...unmerged]);
      await unstageIgnored(copy);
      const staged = await scratch(['write-tree']);
      // A path the old tip tracks and this index lacks is overwritten by checking the old branch out,
      // also when the new base ignores what was written there.
      const indexed = new Set(names(await raw(['ls-files', '-z'], copy)));
      const overwritten = (await tracked(rec.before)).filter(name => !indexed.has(name) && isFile(rec.worktree, name));
      if (overwritten.length) await scratch(['--literal-pathspecs', 'add', '-f', '--', ...overwritten]);
      await looking(['add', '-A'], copy);
      return { staged, working: await scratch(['write-tree']) };
    } finally { fs.rmSync(file, { force: true }); }
  }

  async function updateRecords(base) {
    for (const session of sessions()) {
      if (session.project_lead || session.assistant || session.project_lead_helper) continue;
      if (lead.repos) {
        const members = [session.repos?.[key], ...(session.multi_repo?.repos || []).filter(repo => repo.alias === key)].filter(Boolean);
        for (const repo of members) {
          repo.default_branch = base;
          if (repo.base_branch) repo.base_branch = base;
        }
        if (session.repos && session.multi_repo?.primary === key) session.default_branch = base;
      } else if (session.default_branch) {
        session.default_branch = base;
        if (session.base_branch) session.base_branch = base;
      }
    }
    await service.persistSessions();
  }

  // Why the thread cannot take a new mutating step now.
  async function busy() {
    if (service.gitBusy(id) || !(await service.pushesDrained(id)).clear) return refused('git_busy', 'a git operation is still running');
    return null;
  }

  const conflicts = () => ({ outcome: 'conflicts', files: rec.files, remote_tip: rec.remote_tip });
  const moved = () => ({ outcome: 'moved', before: rec.before, tip: rec.tip, remote_tip: rec.remote_tip, commits: rec.commits,
    ...(rec.nothing ? { nothing_to_replay: true } : {}), ...(rec.untracked?.length ? { untracked: rec.untracked } : {}), ...(rec.unstaged?.length ? { unstaged: rec.unstaged } : {}) });

  async function prepare() {
    const problem = branches.nameProblem(input.to_base);
    if (problem) return refused(problem.code, problem.message);
    if (input.to_base === input.from_base) return refused('same_base', `the thread's base is already ${input.to_base}`);
    if (require('./thread-round').pending(service, id)) return refused('round_pending', 'a new round is starting');
    if (service.archiveFenced(id) || service.closingThreads.has(id) || service.archivingThreads.has(id) || service.archivedThreads.has(id))
      return refused('archiving', 'thread is archiving');
    const others = sessions().filter(s => s !== lead && !s.aside && !s.name?.startsWith('wc-login-') && isLive(s));
    if (others.length || [...service.startingNames.keys()].some(n => n.startsWith(`wc-${id}-`)))
      return refused('live_session', 'another session of this thread is still running');
    const held = await busy();
    if (held) return held;
    // Before the branch check: a rebase leaves HEAD detached.
    if (await inProgress()) return refused('operation_in_progress', 'a merge, cherry-pick, revert or rebase is in progress');
    const branch = await onBranch();
    if (!branch || branch !== member.branch || !matches(branch, id)) return refused('workspace', "the checkout is not on the thread's branch");
    if (await dirty()) return refused('uncommitted', 'the checkout has uncommitted changes');

    const found = await service.inRepoQueue(path.resolve(member.path), async () => {
      const target = await branches.fetchBase(member.path, input.to_base);
      if (!target.ok) return { refusal: refused(target.code, target.code === 'base_missing' ? branches.missingMessage(input.to_base, input.alias) : target.message) };
      const old = await branches.fetchBase(member.path, input.from_base);
      // A deleted old base is read from its last fetched copy.
      const oldTip = old.ok ? old.commit : old.code === 'base_missing' ? await rev(`refs/remotes/origin/${input.from_base}`) : null;
      if (!oldTip) return { refusal: refused(old.code, old.code === 'base_missing' ? branches.missingMessage(input.from_base, input.alias) : old.message) };
      try { return { target: target.commit, old: oldTip, remote: (await service.fetchHandoffBranch(member.path, branch)).remote_tip }; }
      catch { return { refusal: refused('unreachable', "Couldn't reach GitHub.") }; }
    });
    if (found.refusal) return found.refusal;
    const before = await rev('HEAD');
    if (found.remote && !(await tryGit(rec.worktree, ['merge-base', '--is-ancestor', found.remote, before])).ok)
      return refused('remote_ahead', "the thread's branch on GitHub has commits this checkout lacks; merge them in first");
    const common = await here('merge-base', before, found.old);
    const commits = (await here('log', '--reverse', '--no-merges', '--format=%H%x09%s', `${found.old}..${before}`)).split('\n').filter(Boolean)
      .map(line => ({ sha: line.slice(0, line.indexOf('\t')), subject: line.slice(line.indexOf('\t') + 1) }));
    Object.assign(rec, { branch, before, remote_tip: found.remote, base: found.target, common, commits,
      message: [`Move this thread's changes onto ${input.to_base}`, '', ...commits.map(c => `- ${c.subject}`)].join('\n'),
      nothing: await tree(common) === await tree(before), date: `${Math.floor(Date.now() / 1000)} +0000`, files: [], sent: [] });
    return null;
  }

  // Phase 1 from wherever it was saved.
  async function forward() {
    if (rec.step === 'backup') {
      await here('update-ref', backup('before'), rec.before);
      save('replay');
    }
    if (rec.step === 'replay') {
      // The branch has not moved, so whatever an interrupted try left while detached is ours to redo.
      if (await onBranch()) {
        if (await rev('HEAD') !== rec.before || await dirty()) return refused('uncommitted', 'the checkout changed during the switch; abort it');
      } else {
        await tryGit(rec.worktree, ['cherry-pick', '--quit']);
        await here('reset', '-q', '--hard', 'HEAD');
      }
      const pick = rec.nothing ? null
        : await git(rec.worktree, [...identity(), 'commit-tree', await tree(rec.before), '-p', rec.common, '-m', rec.message], dates());
      const detached = await tryGit(rec.worktree, ['checkout', '-q', '--no-overwrite-ignore', '--detach', rec.base]);
      if (!detached.ok) return abandon(detached.stderr.trim());
      if (pick) {
        const picked = await tryGit(rec.worktree, [...identity(), 'cherry-pick', '--keep-redundant-commits', pick], dates());
        if (!picked.ok) {
          rec.files = (await here('diff', '--name-only', '-z', '--diff-filter=U')).split('\0').filter(Boolean);
          if (!rec.files.length) return abandon(picked.stderr.trim());
          const left = await snapshot();
          Object.assign(rec, { conflict_tree: left.working, conflict_staged: left.staged });
          save('conflicts');
          return conflicts();
        }
        if (await tree('HEAD') === await tree(rec.base)) return restore('contained');
      }
      rec.tip = await rev('HEAD');
      save('move');
    }
    if (rec.step === 'conflicts') return conflicts();
    if (rec.step === 'move') {
      if (await onBranch() !== rec.branch || await rev('HEAD') !== rec.tip) {
        if (![rec.before, rec.tip].includes(await rev(`refs/heads/${rec.branch}`))) return refused('workspace', "the thread's branch changed during the switch");
        await here('reset', '-q', '--hard', rec.tip);
        await here('update-ref', `refs/heads/${rec.branch}`, rec.tip);
        await here('symbolic-ref', 'HEAD', `refs/heads/${rec.branch}`);
      }
      save('record');
    }
    if (rec.step === 'record') {
      await updateRecords(input.to_base);
      save('moved');
    }
    return moved();
  }

  // Keeps what the checkout holds now at `after`, then puts the old branch and base back.
  async function restore(end) {
    if (rec.step !== 'restoring') {
      const head = await rev('HEAD');
      const { staged, working } = await snapshot();
      const headTree = await tree(head);
      const keep = (content, parent, message) => git(rec.worktree, [...identity(), 'commit-tree', content, '-p', parent, '-m', message]);
      // A staged version the checkout no longer shows is kept under the working one.
      const under = staged !== headTree && staged !== working ? await keep(staged, head, 'Staged edits kept when the base switch was undone') : head;
      const kept = under === head && working === headTree ? head : await keep(working, under, 'Uncommitted edits kept when the base switch was undone');
      // What the switch itself left there, so anything else is new work.
      let heads = [rec.before], trees = [await tree(rec.before)];
      if (rec.step === 'conflicts') { heads = [rec.base]; trees = [rec.conflict_tree, rec.conflict_staged, await tree(rec.base)]; }
      else if (['move', 'record', ...MOVED].includes(rec.step)) { heads = [rec.tip]; trees = [await tree(rec.tip)]; }
      // An interrupted replay left only its own work while detached.
      else if (rec.step === 'replay' && !await onBranch()) { heads = [head]; trees = [staged, working]; }
      await here('update-ref', backup('after'), kept);
      rec.answer = { new_work: !heads.includes(head) || !trees.includes(staged) || !trees.includes(working), ref: backup('after') };
      rec.end = end;
      save('restoring');
    }
    await tryGit(rec.worktree, ['cherry-pick', '--quit']);
    await tryGit(rec.worktree, ['merge', '--quit']);
    // What goes is in `after`: cleaned while the checkout still has the rules `after` was made by.
    await looking(['clean', '-q', '-f', '-d']);
    // So the reset leaves them on disk.
    await unstageIgnored();
    // Detached first, so the reset moves no branch.
    await here('update-ref', '--no-deref', 'HEAD', await rev('HEAD'));
    await here('reset', '-q', '--hard', rec.before);
    await here('checkout', '-q', '-f', '-B', rec.branch, rec.before);
    await updateRecords(input.from_base);
    const answer = { outcome: rec.end, ...rec.answer };
    save(rec.end);
    return answer;
  }
  // The replay could not run at all: nothing was shown to the lead, so the switch is dropped.
  async function abandon(reason) {
    await restore('aborted');
    return refused('replay_failed', reason || 'the change could not be replayed');
  }

  async function finished() {
    if (rec.step === 'restoring') return restore(rec.end);
    if (rec.step === 'contained') return { outcome: 'contained', ...rec.answer };
    if (rec.step === 'aborted') return { outcome: 'aborted', ...rec.answer };
    if (rec.step === 'cleared') return { outcome: 'cleared' };
    return null;
  }
  async function resume() {
    const answer = await finished();
    if (answer) return answer;
    if (!MOVED.includes(rec.step) && rec.step !== 'conflicts') {
      const held = await busy();
      if (held) return held;
    }
    return forward();
  }

  async function proceed() {
    if (rec.step !== 'conflicts') return resume();
    const held = await busy();
    if (held) return held;
    if (await onBranch() || !(await tryGit(rec.worktree, ['merge-base', '--is-ancestor', rec.base, 'HEAD'])).ok)
      return refused('workspace', 'the checkout moved away from the switch; abort it');
    // Tracked files only (conflicted, edited, deleted), beside whatever the lead staged.
    await here('add', '-u');
    const check = await tryGit(rec.worktree, ['--literal-pathspecs', 'diff', '--check', rec.base, await here('write-tree'), '--', ...rec.files]);
    const marked = [...new Set(check.stdout.split('\n').map(line => /^(.+):\d+: leftover conflict marker$/.exec(line)?.[1]).filter(Boolean))];
    if (marked.length) return refused('conflict_markers', `conflict markers are left in ${marked.join(', ')}`, { files: marked });
    rec.unstaged = await unstageIgnored();
    const resolved = await here('write-tree');
    if (resolved === await tree(rec.base)) return restore('contained');
    rec.tip = await git(rec.worktree, [...identity(), 'commit-tree', resolved, '-p', rec.base, '-m', rec.message], dates());
    // A wholly untracked folder is one entry.
    rec.untracked = names(await looking(['ls-files', '-o', '--exclude-standard', '--directory', '--no-empty-directory', '-z']));
    save('move');
    return forward();
  }

  // What the thread's branch holds on GitHub: `sha` null when it is not there, or a failure.
  async function remoteBranch() {
    const ref = `refs/heads/${rec.branch}`;
    const listed = await tryGit(rec.worktree, ['ls-remote', 'origin', ref]);
    if (!listed.ok) return { ok: false, reason: listed.stderr.trim() || "Couldn't reach GitHub." };
    const line = listed.stdout.split('\n').map(row => row.split(/\s+/)).find(parts => parts[1] === ref);
    return { ok: true, sha: line?.[0] || null };
  }

  // Everything `push` reads and refuses before it sends anything; `check` asks the same. Null: send.
  async function beforePush() {
    if (!MOVED.includes(rec.step)) return refused('not_moved', 'phase 1 of the switch is not complete');
    const first = await remoteBranch();
    if (!first.ok) return { outcome: 'not_pushed', remote: 'unreadable', reason: first.reason };
    // Only what this switch sent counts: the old tip is on GitHub already.
    if (await onGitHub(first.sha)) {
      if (rec.step !== 'pushed') save('pushed');
      return { outcome: 'pushed' };
    }
    if ((first.sha || null) !== (rec.remote_tip || null)) return { outcome: 'not_pushed', remote: 'other', reason: 'the branch on GitHub has moved' };
    const held = await busy();
    if (held) return held;
    if (await onBranch() !== rec.branch || await rev('HEAD') !== input.commit) return refused('not_tip', "that commit is not the tip of the thread's branch");
    if (await inProgress() || await dirty()) return refused('uncommitted', 'the checkout has uncommitted changes');
    const ignored = await publishRefusal(service, id, key, rec.worktree, [input.commit], commandAsync, { tip: first.sha });
    return ignored ? refused('ignored_file', ignored) : null;
  }
  // A journal already closed has nothing left to send.
  const closedPush = () => rec.step === 'cleared' ? { outcome: 'pushed' } : refused('not_pending', 'no base switch is pending');

  async function push() {
    const stopped = await beforePush();
    if (stopped) return stopped;
    if (!rec.sent.includes(input.commit)) rec.sent.push(input.commit);
    save('pushing');
    const ref = `refs/heads/${rec.branch}`;
    const pushed = await tryGit(rec.worktree, ['push', '--no-follow-tags', `--force-with-lease=${ref}:${rec.remote_tip || ''}`, 'origin', `${input.commit}:${ref}`]);
    if (!pushed.ok) {
      const now = await remoteBranch();
      if (now.sha !== input.commit) {
        const reason = pushed.stderr.trim() || 'git push failed';
        if (!now.ok) return { outcome: 'not_pushed', remote: 'unreadable', reason };
        return { outcome: 'not_pushed', remote: now.sha === rec.remote_tip ? 'old' : 'other', reason };
      }
    }
    save('pushed');
    return { outcome: 'pushed' };
  }

  // Whether GitHub's copy is, or was built on, something this switch pushed.
  async function onGitHub(sha) {
    if (!sha || sha === rec.remote_tip) return false;
    if (rec.sent.includes(sha)) return true;
    const fetched = await tryGit(rec.worktree, ['fetch', 'origin', `refs/heads/${rec.branch}`]);
    if (!fetched.ok) return false;
    const under = async old => (await tryGit(rec.worktree, ['merge-base', '--is-ancestor', old, sha])).ok;
    if (rec.remote_tip && await under(rec.remote_tip)) return false;
    for (const sent of rec.sent) if (await under(sent)) return true;
    return false;
  }

  const alreadyFinished = () => refused('pushed', 'the switch is already finished');
  // What `abort` refuses before it restores anything; `check` asks the same. Null: restore.
  async function beforeAbort() {
    const onlyFinish = () => refused('pushed', 'GitHub has the moved branch; only finishing is possible');
    if (rec.step === 'pushed') return onlyFinish();
    // offline_ok says finishing never began; a saved push says it did.
    if (!(input.offline_ok === true && !rec.sent.length)) {
      const remote = await remoteBranch();
      if (!remote.ok) return refused('unreachable', "Couldn't reach GitHub.");
      if (await onGitHub(remote.sha)) return onlyFinish();
    }
    const held = await busy();
    if (held) return held;
    if (MOVED.includes(rec.step) && await onBranch() !== rec.branch) return refused('workspace', "the checkout is not on the thread's branch");
    return null;
  }

  async function abort() {
    const answer = await finished();
    if (answer) return answer.outcome === 'cleared' ? alreadyFinished() : { ...answer, outcome: 'aborted' };
    return await beforeAbort() || restore('aborted');
  }

  // With `commit`, whether `push` would send it; without, whether `abort` would restore.
  async function check() {
    const ready = { outcome: 'ready' };
    if (input.commit) return (DONE.includes(rec.step) ? closedPush() : await beforePush()) || ready;
    if (rec.step === 'cleared') return alreadyFinished();
    // A restore already begun is only resumed.
    if (DONE.includes(rec.step) || rec.step === 'restoring') return ready;
    return await beforeAbort() || ready;
  }

  async function status() {
    if (!rec) return { outcome: 'status', step: null, pending: false };
    const saved = { outcome: 'status', step: rec.step, pending: !DONE.includes(rec.step), from_base: rec.from, to_base: rec.to,
      before: rec.before || null, tip: rec.tip || null, remote_tip: rec.remote_tip || null, files: rec.files || [] };
    if (!fs.existsSync(rec.worktree)) return saved;
    return { ...saved, head: await rev('HEAD'), branch: await onBranch(), branch_tip: rec.branch ? await rev(`refs/heads/${rec.branch}`) : null, clean: !await dirty() };
  }

  async function act() {
    const journal = read(service, id);
    const slot = member ? key : input.alias || 'primary';
    const saved = journal.members[slot] || null;
    rec = saved?.operation === input.operation ? saved : null;
    if (input.action === 'status') return status();
    if (rec && (rec.from !== input.from_base || rec.to !== input.to_base)) throw Object.assign(new Error('base switch operation changed'), { status: 409 });
    if (!rec && saved && !DONE.includes(saved.step)) return refused('pending', 'another base switch of this repository is unfinished');
    if (input.action === 'clear') {
      if (!rec || DONE.includes(rec.step)) return { outcome: 'cleared' };
      if (!MOVED.includes(rec.step)) return refused('not_moved', 'phase 1 of the switch is not complete');
      save('cleared');
      return { outcome: 'cleared' };
    }
    if (!member) return refused('workspace', 'workspace is incomplete');
    if (input.action === 'start') {
      if (rec) return resume();
      // `prepare` works with the previous list in force; what is ignored now is then added to it.
      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree, kept: inForce(saved), ignored: inForce(saved) };
      const refusal = await prepare();
      if (refusal) return refusal;
      const listing = await saveIgnored(commandAsync, service, id, key, rec, 'backup', { env: env(), timeout: 120000 });
      if (!listing.ok) throw new Error(listing.stderr.trim() || 'git status failed');
      fault?.('backup');
      return forward();
    }
    if (!rec) {
      // An abort with nothing recorded is never refused.
      if (input.action === 'check' && !input.commit) return { outcome: 'ready' };
      if (input.action !== 'abort') return refused('not_pending', 'no base switch is pending');
      // Nothing was recorded, so nothing moved. Keeping the answer stops a late start.
      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree, kept: inForce(saved), answer: { new_work: false, ref: null } };
      save('aborted');
      return { outcome: 'aborted', ...rec.answer };
    }
    if (input.action === 'continue') return proceed();
    if (input.action === 'check') return check();
    if (input.action === 'push') return DONE.includes(rec.step) ? closedPush() : push();
    return abort();
  }
  return { act };
}

module.exports = { run, pending, preparing, guardRound, stage, savingGit, saveIgnored, publishRefusal, pushRefusal, bringRefusal };
