'use strict';

// The Git half of switching a running thread to another base (Spec S7). The hub owns the pending
// switch; this journals each step before it happens, so a repeated request resumes it. It also owns
// the list of files ignored before a change of base, which a round start saves here too.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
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
// Git's output in a shape a reader does not know is no answer: it throws, and the check that asked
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
// A list with `except`: the files an old tip tracked under its folders, which are ordinary files.
const withExcept = (list, except) => Object.assign([...(list || [])], { except: new Set(except || []) });
// Whether `name` is on a saved list; an entry ending in `/` covers what is under it.
const listed = (list, name) => list.some(entry => entry.endsWith('/') ? name.startsWith(entry) && !list.except?.has(name) : name === entry);
// The folders above `name`, the topmost first.
const ancestors = name => name.split('/').slice(0, -1).map((part, i, parts) => parts.slice(0, i + 1).join('/'));
// The exclude patterns of a list. Git cannot take a file back from an excluded folder, so where a
// folder has exceptions what is in it is excluded instead, level by level.
const patterns = list => list.flatMap(entry => {
  const held = entry.endsWith('/') ? [...(list.except || [])].filter(name => name.startsWith(entry)) : [];
  if (!held.length) return [excluded(entry)];
  const inner = [...new Set(held.flatMap(name => ancestors(name).map(folder => `${folder}/`)
    .filter(folder => folder.length > entry.length)))].sort((a, b) => a.length - b.length);
  return [`${excluded(entry)}*`, ...inner.flatMap(folder => [`!${excluded(folder)}`, `${excluded(folder)}*`]), ...held.map(name => `!${excluded(name)}`)];
});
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
// applies for the same reason. An undone switch (aborted, contained, or dropped after it moved
// anything) keeps its protection: `restored` is what was in force during it, with the files the new base
// ignored on disk, saved before anything moved back. One refused before it moved leaves none, so what
// a finished switch before it left applies (`kept`).
const inForce = rec => withExcept(rec && (rec.restored || (['aborted', 'contained'].includes(rec.step) ? rec.kept : rec.ignored)), rec?.except);

// Runs git with the files on `list` ignored, beside what the user's own excludes file names. `run`
// is `command` or `commandAsync`, and the answer is its own. `options.feed` names a file git reads
// as its input.
async function keepingIgnored(run, worktree, list, file, args, { feed, ...options } = {}) {
  const git = argv => run('git', ['-C', worktree, ...argv], options);
  const configured = await git(['config', '--path', '--get', 'core.excludesFile']);
  const own = configured.ok ? configured.stdout.replace(/\r?\n$/, '')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'git', 'ignore');
  let theirs = '';
  if (own) {
    try { theirs = fs.readFileSync(path.resolve(worktree, own), 'utf8'); }
    catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
  }
  fs.writeFileSync(file, [theirs, ...patterns(list), ''].join('\n'), { mode: 0o600 });
  const argv = ['-c', `core.excludesFile=${file}`, ...reads(args)];
  try {
    return await (feed ? run('sh', ['-c', 'input=$1; shift; exec git "$@" < "$input"', 'sh', feed, '-C', worktree, ...argv], options) : git(argv));
  } finally { fs.rmSync(file, { force: true }); }
}

// Which of the paths `asked` the ignore rules take, as git reads them: the rules checked out in
// `worktree`, or those of the folder that `at` points git to. A folder is asked about by its name
// without a slash, and has to exist there. Answers `{ok, ignored}`, or git's failure.
async function ruledOut(run, service, id, worktree, asked, options, at = []) {
  if (!asked.length) return { ok: true, ignored: [] };
  const feed = scratchFile(service, id, 'paths');
  // `./` keeps a name that starts with `:` from being read as a pattern.
  fs.writeFileSync(feed, asked.map(name => `./${name}\0`).join(''), { mode: 0o600 });
  try {
    const result = await keepingIgnored(run, worktree, [], scratchFile(service, id, 'exclude'),
      [...at, 'check-ignore', '--no-index', '-z', '--stdin'], { ...options, maxBuffer: MANY, feed });
    // Exit 1: the rules take none of them.
    if (!result.ok && result.status !== 1) return result;
    return { ok: true, ignored: names(result.stdout).map(name => name.slice(2)) };
  } catch (error) { return asFailure(error); }
  finally { fs.rmSync(feed, { force: true }); }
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
// when a rule names the folder itself, also one that holds tracked files; those stay ordinary files,
// saved in `rec.except`. `run` is `command` or `commandAsync`; answers git's result.
async function saveIgnored(run, service, id, key, rec, step, options) {
  const earlier = inForce(read(service, id).members[key]);
  const result = await readIgnored(run, service, id, rec.worktree, earlier, options);
  if (!result.ok) return result;
  rec.ignored = [...new Set([...earlier, ...result.ignored])];
  rec.except = [...new Set([...earlier.except, ...result.except])];
  saveRecord(service, id, key, rec, step);
  return result;
}
// The files git reports ignored in `worktree`, by the rules checked out now and by the list `earlier`.
// Answers git's result with `ignored` added, and `except`, or a failure. With `whole`, a folder a rule
// names is the entry also when git names the files in it one by one, or none of them.
async function readIgnored(run, service, id, worktree, earlier, options, whole = true) {
  const result = await keepingIgnored(run, worktree, earlier, scratchFile(service, id, 'exclude'),
    ['status', '--porcelain', '-z', '--no-renames', '--ignored=matching', '--untracked-files=all'], { ...options, maxBuffer: MANY });
  if (!result.ok) return result;
  try {
    const ignored = statusLines(result.stdout).filter(line => line.startsWith('!! ')).map(line => line.slice(3));
    if (!whole) return { ...result, ignored, except: [] };
    const tree = await run('git', [...asStored(worktree), 'ls-tree', '-r', '-z', '--name-only', 'HEAD'], { ...options, maxBuffer: MANY });
    if (!tree.ok) return tree;
    const tracked = names(tree.stdout);
    const folders = [...new Set([...tracked, ...ignored.map(name => name.replace(/\/$/, ''))].flatMap(ancestors))]
      .filter(folder => isFolder(worktree, folder));
    const answer = await ruledOut(run, service, id, worktree, folders, options);
    if (!answer.ok) return answer;
    const taken = new Set(answer.ignored);
    const named = answer.ignored.filter(folder => !ancestors(folder).some(above => taken.has(above))).map(folder => `${folder}/`);
    return { ...result, ignored: [...named, ...ignored.filter(name => !named.some(folder => name.startsWith(folder)))],
      // What an earlier list protects stays protected.
      except: tracked.filter(name => named.some(folder => name.startsWith(folder)) && !listed(earlier, name)) };
  } catch (error) { return asFailure(error); }
}
function isFolder(worktree, name) {
  try { return fs.lstatSync(path.resolve(worktree, name)).isDirectory(); }
  catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return false; throw error; }
}

// Copies of protected files, kept outside git beside the journals. Nothing deletes them.
function copyDisk(source, file) {
  if (fs.lstatSync(source).isSymbolicLink()) fs.symlinkSync(fs.readlinkSync(source, { encoding: 'buffer' }), file);
  else fs.copyFileSync(source, file);
}
// The same for what an index holds, `entry` being `<mode> <object>`.
function copyBlob(cwd, name, entry, file) {
  const [mode, object] = entry.split(' ');
  const link = mode === '120000';
  const target = link ? `${file}.link` : file;
  const fd = fs.openSync(target, 'wx', 0o600);
  try {
    const result = spawnSync('git', ['-C', cwd, 'cat-file', ...(link ? ['blob'] : ['--filters', `--path=${name}`]), object],
      { stdio: ['ignore', fd, 'pipe'], timeout: 120000 });
    if (result.status !== 0) throw new Error(String(result.stderr || result.error?.message || 'git cat-file failed').trim());
  } finally { fs.closeSync(fd); }
  if (link) { fs.symlinkSync(fs.readFileSync(target), file); fs.rmSync(target); }
}
function onDisk(file) {
  try { fs.lstatSync(file); return true; }
  catch (error) { if (error.code === 'ENOENT') return false; throw error; }
}
// A link's target is compared as written and never read.
function sameCopy(a, b) {
  const [x, y] = [a, b].map(file => fs.lstatSync(file));
  const target = file => fs.readlinkSync(file, { encoding: 'buffer' });
  if (x.isSymbolicLink() || y.isSymbolicLink()) return x.isSymbolicLink() && y.isSymbolicLink() && target(a).equals(target(b));
  return x.isFile() && y.isFile() && x.size === y.size && fs.readFileSync(a).equals(fs.readFileSync(b));
}
function flush(file) {
  const fd = fs.openSync(file, 'r');
  try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
}
function filesUnder(folder, prefix = '') {
  let entries;
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  return entries.flatMap(entry => entry.isDirectory() ? filesUnder(path.join(folder, entry.name), `${prefix}${entry.name}/`) : [`${prefix}${entry.name}`]).sort();
}
// Writes each item's copy to `relative` under `root`, flushed, in folders only the service's user
// opens. A copy already there with other contents stays, and the new one goes beside it. On a failure
// what this call wrote is taken away again. Answers every file the folder now holds.
function keepCopies(root, relative, items, scratch) {
  const made = [];
  const folderFor = name => {
    let folder = root;
    for (const part of path.join(relative, path.dirname(name)).split(path.sep)) {
      folder = path.join(folder, part);
      try { fs.mkdirSync(folder, { mode: 0o700 }); fs.chmodSync(folder, 0o700); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      // Never through a link, which would lead out of the folder.
      if (!fs.lstatSync(folder).isDirectory()) throw new Error(`${folder} is not a folder`);
    }
    return folder;
  };
  try {
    for (const item of items) {
      const { name, make } = item;
      const folder = folderFor(name), temp = scratch();
      let target = path.join(folder, path.basename(name));
      try {
        make(temp);
        if (!fs.lstatSync(temp).isSymbolicLink()) fs.chmodSync(temp, 0o600);
        for (let n = 2; onDisk(target) && !sameCopy(target, temp); n++) target = path.join(folder, `${path.basename(name)}.${n}`);
        if (!onDisk(target)) { fs.renameSync(temp, target); made.push(target); }
      } finally { fs.rmSync(temp, { force: true }); }
      item.target = target;
      if (!fs.lstatSync(target).isSymbolicLink()) flush(target);
      for (let dir = folder; dir !== path.dirname(root); dir = path.dirname(dir)) flush(dir);
    }
    return filesUnder(path.join(root, relative));
  } catch (error) {
    for (const file of made) fs.rmSync(file, { force: true });
    throw error;
  }
}

// Where Archive's copies of a thread's protected files are: one folder per checkout.
const archiveRoot = (service, id) => path.join(path.dirname(journalFile(service, id)), 'copies', id, 'archive');

// Every copy Archive has made for the thread, also for checkouts that are gone by now.
function archiveCopies(service, id) {
  if (!THREAD.test(id)) return [];
  const root = archiveRoot(service, id);
  let folders;
  try { folders = fs.readdirSync(root).sort(); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  return folders.map(name => ({ folder: path.join(root, name), files: filesUnder(path.join(root, name)) })).filter(entry => entry.files.length);
}

// Asked before Archive commits the checkout `cwd` of member `key`. Every listed file that the commit
// would newly take, by the rule `stage` uses, is copied out of git, with a staged version that differs.
// Answers `{ok, copied, names, remove}`: `names` stay out of the commit, and `remove`, called after
// it, takes each off the disk while it still equals its copy. Or `{ok: false, reason}` with the
// checkout, its index and its branch as they were.
function keepFromArchive(service, id, { key, cwd }, { command }) {
  const nothing = { ok: true, copied: false, names: [], remove() {} };
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
  const list = inForce(rec);
  if (!list.length) return nothing;
  try {
    const git = (args, env) => {
      const result = command('git', reads(args), { cwd, maxBuffer: MANY, ...(env ? { env } : {}) });
      if (!result.ok) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
      return result.stdout;
    };
    const stop = stoppedIn(rec, cwd);
    const commits = stop ? stop.sides : ['HEAD'];
    const tree = sidesFrom(commits, commits.map(commit => command('git', treeArgs(cwd, commit), { maxBuffer: MANY })));
    if (!tree.ok) throw new Error(tree.stderr.trim() || 'git ls-tree failed');
    const { sides } = tree;
    const index = indexEntries(git(['ls-files', '-s', '-z']));
    // What `git add -A` would commit, tried on a copy of the index.
    const scratch = scratchFile(service, id, 'index');
    let would;
    try {
      copyIndex(cwd, scratch);
      const env = { ...process.env, GIT_INDEX_FILE: scratch };
      git(['add', '-A'], env);
      would = indexEntries(git(['ls-files', '-s', '-z'], env)).entries;
    } finally { fs.rmSync(scratch, { force: true }); }
    // A gitlink has no contents to copy.
    const refused = ([name, entry]) => listed(list, name) && !entry.startsWith('160000') && (stop
      ? standing(sides, name, entry) !== 'edit'
      : entry !== sides[0].get(name) && (standing(sides, name) === 'new' || !index.all.has(name)));
    const disk = [...would].filter(refused);
    const staged = [...index.entries].filter(([name, entry]) => would.get(name) !== entry && refused([name, entry]));
    if (!disk.length && !staged.length) return nothing;
    const root = path.dirname(journalFile(service, id));
    const checkout = `${path.basename(cwd)}-${createHash('sha256').update(path.resolve(cwd)).digest('hex').slice(0, 12)}`;
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const onDiskItems = disk.map(([name]) => ({ name, make: file => copyDisk(path.join(cwd, name), file) }));
    keepCopies(root, path.relative(root, path.join(archiveRoot(service, id), checkout)), [...onDiskItems,
      ...staged.map(([name, entry]) => ({ name: `${name}.staged`, make: file => copyBlob(cwd, name, entry, file) }))],
    () => scratchFile(service, id, 'copy'));
    return { ok: true, copied: true, names: disk.map(([name]) => name), remove() {
      for (const { name, target } of onDiskItems) {
        const file = path.join(cwd, name);
        if (onDisk(file) && sameCopy(file, target)) fs.rmSync(file);
      }
    } };
  } catch (error) {
    return { ok: false, reason: `a protected file could not be copied out of the checkout, so nothing was changed (${error.message.split('\n')[0]})` };
  }
}

// The git directory of the checkout at `cwd`, where its own markers and index are.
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

// What git has stopped in the checkout `cwd`, with the commits of its two sides, or null. A switch
// stops in a cherry-pick.
function stoppedIn(rec, cwd) {
  const merge = marker(cwd, 'MERGE_HEAD');
  if (merge) return { what: 'a merge', sides: ['HEAD', merge], merge: true };
  const revert = marker(cwd, 'REVERT_HEAD');
  if (revert) return { what: 'a revert', sides: ['HEAD', `${revert}^`] };
  const pick = marker(cwd, 'CHERRY_PICK_HEAD');
  if (!pick) return null;
  const switching = rec?.step === 'conflicts' && path.resolve(rec.worktree) === path.resolve(cwd);
  return { what: switching ? 'a switch' : 'a cherry-pick', sides: ['HEAD', pick] };
}

// How the check of what is published or brought in reads git: the objects as they are, since a push
// sends them so, whatever a replace ref says.
const asStored = cwd => [...READ_SETTINGS, '--no-replace-objects', '-C', cwd];

// What the tree of a commit holds: each name with `<mode> <object>`.
const treeArgs = (cwd, commit) => [...asStored(cwd), 'ls-tree', '-r', '-z', commit];
const TREE_LINE = /^([0-7]{6}) (?:blob|commit|tree) ((?:[0-9a-f]{40}|[0-9a-f]{64}))\t([^]+)$/;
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
    const git = args => command('git', reads(args), { cwd, maxBuffer: MANY, env: { ...process.env, GIT_INDEX_FILE: copy } });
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
async function stageFiles(service, id, { key, cwd }, paths, { command }) {
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
  const list = inForce(rec);
  const add = items => ['add', '--', ...items];
  if (!list.length) return command('git', add(paths), { cwd });
  const git = args => command('git', reads(args), { cwd, maxBuffer: MANY });
  const refuse = stderr => ({ ok: false, status: 1, stdout: '', stderr: `${stderr}\n` });
  const stop = stoppedIn(rec, cwd);
  const commits = stop ? stop.sides : ['HEAD'];
  const tree = sidesFrom(commits, commits.map(commit => git(treeArgs(cwd, commit))));
  if (!tree.ok) return tree;
  const { sides } = tree;
  const listing = git(['ls-files', '-s', '-z']);
  if (!listing.ok) return listing;
  const index = indexEntries(listing.stdout);
  // With nothing stopped, an edit is of a file both `HEAD` and the index hold. Where a removal is
  // staged, as `merge --squash` and `cherry-pick -n` leave it, what is on disk is a new file.
  const isNew = name => listed(list, name) && (standing(sides, name) === 'new' || (!stop && !index.all.has(name)));
  const newNamed = chosen => refuse(`${shown(chosen)} ${were(chosen.length)} ${BEFORE}, so it is not committed from this thread. Use another path, or ask the user to publish it.`);
  const inCheckout = name => path.relative(cwd, path.resolve(cwd, String(name))).split(path.sep).join('/');
  const files = paths.filter(name => isFile(cwd, String(name)));
  const named = [...new Set(files.map(inCheckout))];
  const others = paths.filter(name => !files.includes(name));
  let skipped = [], forced = [], held = [], whole = false;
  if (!stop) {
    const chosen = named.filter(isNew);
    if (chosen.length) return newNamed(chosen);
    if (others.length) {
      const untracked = git(['ls-files', '-o', '--exclude-standard', '-z', '--', ...others]);
      if (!untracked.ok) return untracked;
      const reach = git(['ls-files', '-z', '--with-tree=HEAD', '--', ...others]);
      if (!reach.ok) return reach;
      // A commit of paths reads a left-out file back when `HEAD` holds it, ignored by git or not, so
      // the whole index is committed, and every new listed file staged by hand leaves it first.
      const gone = names(reach.stdout).filter(name => sides[0].has(name) && isNew(name) && isFile(cwd, name));
      whole = gone.length > 0;
      const unstaged = unstageKept(rec, cwd, whole ? [] : others, command);
      if (!unstaged.ok) return unstaged;
      skipped = [...new Set([...names(untracked.stdout).filter(isNew), ...gone, ...unstaged.held])];
      held = [...sides[0].keys()];
    }
  } else {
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
    // What is staged already and is not about to be replaced is judged as it is. A file that was moved
    // away from a path of this commit is about to leave the index.
    const inside = new Set([...under, ...others.map(inCheckout)]);
    const refused = [...new Set([...[...bad].filter(name => named.includes(name) || index.all.has(name)),
      ...broken(list, sides, index.entries).filter(name => !all.includes(name) && !(inside.has(name) && !isFile(cwd, name)))])];
    if (refused.length) return refuse(`${neither(refused, stop.what)}.`);
    skipped = [...bad];
    // Added with `-f`: git's own rules may ignore a path a side holds.
    forced = all.filter(name => !bad.has(name) && (named.includes(name) || !index.all.has(name)));
    held = [...sides.flatMap(side => [...side.keys()]), ...index.all];
    // A commit of paths reads every file of theirs that `HEAD` holds, one left out too.
    whole = skipped.some(name => sides[0].has(name));
  }
  let result = { ok: true, status: 0, stdout: '', stderr: '' };
  if (forced.length) {
    result = git(['--literal-pathspecs', 'add', '-f', '--', ...forced]);
    if (!result.ok) return result;
  }
  const plain = files.filter(name => !forced.includes(inCheckout(name)));
  if (plain.length) {
    result = command('git', add(plain), { cwd });
    if (!result.ok) return result;
  }
  if (others.length) {
    // Git refuses to add from a folder it was told to ignore, so where a side holds something under a
    // listed folder only the files left out of it are excluded, by name.
    const tracked = held.filter(name => listed(list, name));
    const folders = list.filter(entry => !tracked.some(name => listed([entry], name)));
    const exclude = withExcept([...folders, ...skipped.filter(name => !listed(folders, name))], list.except);
    result = await keepingIgnored(command, cwd, exclude, scratchFile(service, id, 'exclude'), add(others), { cwd });
  }
  return { ...result, whole, note: skipped.length
    ? `Left out of the commit because they were ${BEFORE}: ${shown(skipped)}. They stay on disk. If one is meant to be shared, ask the user to publish it.\n` : '' };
}

// Stages the paths of a commit; git's output in a shape it does not know refuses the commit.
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
async function additions(run, cwd, rec, { log, commits = [], mainline, revert, all }) {
  const git = args => run('git', [...asStored(cwd), ...args], { maxBuffer: MANY });
  // Each name with the commits that add it, the oldest last.
  const found = new Map(), touched = [];
  const note = (name, commit, source, status) => {
    if ((!all && !listed(inForce(rec), name)) || !/[^D]/.test(status)) return;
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

// Where a switch keeps the work it undid.
const keptRef = (id, operation) => `refs/wheelchair/base-switch/${id}/${operation}/after`;
const unchecked = reason => `couldn't check these commits for files ${BEFORE} (${String(reason || '').trim().split('\n')[0] || 'git failed'})`;
const added = found => `these commits add ${shown([...found].map(([name, shas]) => `${name} (commit ${shas.at(-1).slice(0, 7)})`))}, which ${were(found.size)} ${BEFORE}.`;
const REDO_ELSEWHERE = 'Have the work redone with the file at another path, or ask the user to publish it';
// What the tree of `commit` holds, or only `name` of it, as git's result with `entries` added.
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

// The thread's lead, whose checkouts are the thread's own: the live one, else the latest.
function threadLead(service, id) {
  const isLive = s => s.status === 'starting' || service.isAgentLive(s, service.liveTmux()) !== false;
  return Object.values(service.sessions).filter(s => s.thread_id === id && s.role === 'lead' && s.worktree && !s.project_lead && !s.assistant)
    .sort((a, b) => isLive(b) - isLive(a) || String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
}

// Why publishing `commits` from `cwd` is refused for member `key`, or null. Every commit no branch of
// origin holds is read, since a file added and later removed is published too. A listed file is
// accepted only when every commit that adds it holds the contents and mode the thread's branch on
// GitHub has at that path: `tip` when the caller has just read that branch (null when it is not
// there), else `branch`, or the lead's, is read now. A switch asks about its own commits before it
// moves, with its `record` not yet saved and its own `advice` on the files refused.
async function publishRefusal(service, id, key, cwd, commits, run, { branch, tip, record, advice } = {}) {
  const rec = record || (THREAD.test(id) ? read(service, id).members[key] : null);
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
  // The files GitHub's branch holds with other contents or mode than a commit adds.
  let other = [];
  if (at) {
    const against = await againstTip(run, cwd, found, at);
    if (against.failed !== undefined) return unchecked(against.failed);
    other = against.other;
    if (!found.size) return null;
  }
  if (advice) return `${added(found)} ${other.length ? `GitHub's branch has another version of ${shown(other)}. ` : ''}${advice([...found.keys()])}`;
  const member = key === 'primary' ? '' : ` --repo ${key}`;
  // Agents cannot rewrite history, so only a switch done again drops a commit.
  const finished = DONE.includes(rec.step);
  const otherwise = other.length ? `GitHub's branch has another version of ${shown(other)}. ${finished ? 'Ask the user'
    : 'If that is an edit of the shared file, abort the switch, push the edit and switch again; otherwise ask the user'}`
    : finished ? 'Stop and ask the user'
    : `Run \`wc.js session switch-base --abort${member}\`, which keeps this work at ${keptRef(id, rec.operation)}. Do its other changes again on ${rec.from} without the named files (\`git show <that ref>:<path>\` reads them there), never bring that commit back whole (no pick, merge or revert of it), then run \`wc.js session switch-base ${rec.to}${member}\` to switch again`;
  return `${added(found)} ${otherwise}`;
}

// The options of the one push allowed: none takes a value or sends another ref.
const PUSH_OPTIONS = ['-u', '--set-upstream', '-q', '--quiet', '-v', '--verbose', '--progress', '-n', '--dry-run', '--porcelain'];
// The source `git push` with `args` sends, when that is only what `HEAD` of a checkout on `branch`
// holds: `origin`, by that name, and one refspec from `HEAD` or `branch`. Anything else is not read
// but refused, with null.
function namedPush(args, branch) {
  const words = args.filter(arg => !PUSH_OPTIONS.includes(arg));
  if (words.length !== 2 || words[0] !== 'origin' || words[1].includes('*')) return null;
  const [source, destination, ...more] = words[1].split(':');
  return (source === 'HEAD' || (!!branch && source === branch)) && destination !== '' && !more.length ? source : null;
}
// Publishing from `cwd`, by `git push` with `args` or by a pull request (`args` null): `{refusal}`,
// or `{args}` to run git with. With files protected, a push of any other form is refused; what is
// left sends `HEAD`, and names the checked-out branch in full, so that no ref git could take the
// source for is sent instead.
async function pushRefusal(service, id, key, cwd, args, run) {
  if (!THREAD.test(id) || !inForce(read(service, id).members[key]).length) return { args };
  let sent = args;
  if (args) {
    // Not `--short`, which lengthens the name when a tag has it too.
    const head = await run('git', ['-C', cwd, 'symbolic-ref', '-q', 'HEAD']);
    const ref = head.ok ? head.stdout.trim() : '';
    const branch = ref.startsWith('refs/heads/') ? ref.slice('refs/heads/'.length) : null;
    const member = key === 'primary' ? '' : ` --repo ${key}`;
    const source = namedPush(args, branch);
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

// The options of a pick or revert that choose no commits. Git also takes there every option of `git log`,
// some of which add commits to the named ones, so any other is refused.
const PICK_OPTIONS = new RegExp('^(-[enxrs]+|-S.*|-[enxrs]*X.+|--(strategy|strategy-option|cleanup|empty|gpg-sign)=.*'
  + '|--(no-)?(commit|edit|signoff|ff|allow-empty|allow-empty-message|keep-redundant-commits|rerere-autoupdate|reference|gpg-sign))$');

// The words of a merge, pick or revert that are taken. Only these, spelled in full: git also takes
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
  const tryGit = (dir, args, extra) => commandAsync('git', ['-C', dir, ...(READING.has(args[0]) ? [...READ_SETTINGS, '--no-replace-objects'] : []), ...args], { env: env(extra), timeout: 120000 });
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
  const atStart = () => withExcept(rec.ignored, rec.except);
  async function ignoredAtStart(list = atStart()) {
    const before = new Set(rec.before ? await tracked(rec.before) : []);
    return name => listed(list, name) && !before.has(name);
  }
  const tracked = async commit => names(await raw(['ls-tree', '-r', '-z', '--name-only', commit]));
  // Runs git on `files`, which it reads from a file: there may be more than a command line holds.
  async function onPaths(args, files, extra) {
    const feed = scratchFile(service, id, 'paths');
    fs.writeFileSync(feed, files.map(name => `${name}\0`).join(''), { mode: 0o600 });
    try { await git(rec.worktree, ['--literal-pathspecs', ...args, `--pathspec-from-file=${feed}`, '--pathspec-file-nul'], extra); }
    finally { fs.rmSync(feed, { force: true }); }
  }
  // Takes files ignored at the start out of an index, never off the disk. Answers their names.
  async function unstageIgnored(extra, held = [], list) {
    const onBase = new Set([...await tracked(rec.base), ...held]);
    const wasIgnored = await ignoredAtStart(list);
    const staged = [...new Set(names(await raw(['ls-files', '-z'], extra)))].filter(name => wasIgnored(name) && !onBase.has(name));
    if (staged.length) await onPaths(['rm', '--cached', '-q', '-f'], staged, extra);
    return staged;
  }
  // Every command that looks at untracked files runs through here.
  async function looking(args, extra, list = atStart()) {
    const result = await keepingIgnored(commandAsync, rec.worktree, list, scratchFile(service, id, 'exclude'), args, { env: env(extra), timeout: 120000 });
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
    return statusLines(await looking(['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']))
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
      copyIndex(rec.worktree, file);
      const unmerged = names(await raw(['diff', '--name-only', '-z', '--diff-filter=U'], copy));
      if (unmerged.length) await onPaths(['add', '-A', '-f'], unmerged, copy);
      // What `HEAD` holds is committed already, so the trees keep it.
      await unstageIgnored(copy, await tracked('HEAD'));
      const staged = await scratch(['write-tree']);
      // A path the old tip tracks and this index lacks is overwritten by checking the old branch out,
      // also when the new base ignores what was written there. Where it does and the file differs, it
      // may be private: it is `hidden`, in no tree, and copied by `setAside`.
      const indexed = new Set(names(await raw(['ls-files', '-z'], copy)));
      const overwritten = (await tracked(rec.before)).filter(name => !indexed.has(name) && isFile(rec.worktree, name));
      let hidden = [];
      if (overwritten.length) {
        await onPaths(['add', '-f'], overwritten, copy);
        const old = await entries(rec.before), present = indexEntries(await raw(['ls-files', '-s', '-z'], copy)).entries;
        const changed = overwritten.filter(name => present.get(name) !== old.get(name));
        const answer = await ruledOut(commandAsync, service, id, rec.worktree, changed, { env: env(), timeout: 120000 });
        if (!answer.ok) throw new Error(answer.stderr.trim() || 'git check-ignore failed');
        hidden = answer.ignored;
        if (hidden.length) await onPaths(['rm', '--cached', '-q', '-f'], hidden, copy);
      }
      await looking(['add', '-A'], copy);
      return { staged, working: await scratch(['write-tree']), hidden };
    } finally { fs.rmSync(file, { force: true }); }
  }

  // The push check on the thread's own commits, with the list in force before this switch: the
  // switch squashes them, and an added file would reach the new base as an edit the check passes.
  const ownRefusal = () => publishRefusal(service, id, key, rec.worktree, [rec.before], commandAsync,
    { tip: rec.remote_tip, record: { ignored: rec.kept || [], except: rec.except }, advice: files => `Ask the user about ${shown(files)} before switching` });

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
    const unsafe = await ownRefusal();
    return unsafe ? refused('ignored_file', unsafe) : null;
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
      if (!detached.ok) return abandon('replay_failed', detached.stderr.trim() || 'the change could not be replayed');
      if (pick) {
        const picked = await tryGit(rec.worktree, [...identity(), 'cherry-pick', '--keep-redundant-commits', pick], dates());
        if (!picked.ok) {
          rec.files = (await here('diff', '--name-only', '-z', '--diff-filter=U')).split('\0').filter(Boolean);
          if (!rec.files.length) return abandon('replay_failed', picked.stderr.trim() || 'the change could not be replayed');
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

  const entries = async content => treeEntries(await raw(['ls-tree', '-r', '-z', content]));
  // `content` with each of `files` as `own` (`HEAD`) has it, or gone where `HEAD` has none.
  async function asIn(own, content, files) {
    if (!files.length) return content;
    const file = scratchFile(service, id, 'index');
    const copy = { GIT_INDEX_FILE: file };
    const feed = scratchFile(service, id, 'paths');
    try {
      await git(rec.worktree, ['read-tree', content], copy);
      // Mode 0 takes a path out.
      fs.writeFileSync(feed, files.map(([name, entry]) => `${own.get(name) || `0 ${'0'.repeat(entry.split(' ')[1].length)}`}\t${name}\0`).join(''), { mode: 0o600 });
      const set = await commandAsync('sh', ['-c', 'exec git -C "$1" update-index -z --index-info < "$2"', 'sh', rec.worktree, feed], { env: env(copy), timeout: 120000 });
      if (!set.ok) throw new Error(set.stderr.trim() || 'git update-index failed');
      return await git(rec.worktree, ['write-tree'], copy);
    } finally { fs.rmSync(file, { force: true }); fs.rmSync(feed, { force: true }); }
  }
  // The files the switch's own commits up to `head` add; what else it holds came with a base or from
  // GitHub.
  async function addedSince(head) {
    const added = await additions(commandAsync, rec.worktree, {}, { log: [head, '--not', rec.before, rec.base, '--remotes=origin'], all: true });
    if (!added.found) throw new Error(added.failed);
    return new Set(added.found.keys());
  }
  // The paths the new base holds in the checkout: what it tracked when the switch began, what `HEAD`
  // or an unfinished merge (`incoming`) has from a commit that is not the thread's own, and what the
  // merged part of the new base tracks, also where the thread added the path too. A path with
  // conflicts (`conflicted`) counts only as far as the first. `added` is what the thread's own
  // commits add.
  async function newBaseHolds(head) {
    const added = await addedSince(head), incoming = marker(rec.worktree, 'MERGE_HEAD');
    const holds = new Set();
    const tip = await rev(`refs/remotes/origin/${rec.to}`);
    for (const side of incoming ? [head, incoming] : [head]) {
      const own = side === head ? added : await addedSince(side);
      for (const name of await tracked(side)) if (!own.has(name)) holds.add(name);
      const merged = tip ? await tryGit(rec.worktree, ['merge-base', '--all', side, tip]) : null;
      // Exit 1: they share no commit.
      if (merged && !merged.ok && merged.status !== 1) throw new Error(merged.stderr.trim() || 'git merge-base failed');
      for (const commit of merged?.ok ? shaLines(merged.stdout) : []) for (const name of await tracked(commit)) holds.add(name);
    }
    const conflicted = new Set(names(await raw(['diff', '--name-only', '-z', '--diff-filter=U'])));
    for (const name of conflicted) holds.delete(name);
    for (const name of await tracked(rec.base)) holds.add(name);
    return { holds, conflicted, added, incoming };
  }
  // What the old branch's rules ignore, or the list held already, among what was written during the
  // switch: staged, on disk, or added by its commits. A file the old tip tracks is an ordinary file.
  // Git reads the rules from the old tip's `.gitignore` files alone in a scratch folder. Answers
  // `{ok, stays, except, gone, both, incoming}`: the list entries for what the new base does not hold
  // and the files the old tip tracks under their folders; the files the new base holds, which leave
  // the checkout with it (`gone`), and those of them the thread's commits added too (`both`), which
  // stay listed. Or `{ok: false, stderr}`.
  async function ignoredBefore(head, { staged, working }, old) {
    const oldSide = new Set(old);
    const folder = scratchFile(service, id, 'rules'), index = scratchFile(service, id, 'index');
    const copy = { GIT_INDEX_FILE: index };
    try {
      const { holds, conflicted, added, incoming } = await newBaseHolds(head);
      const asked = [...new Set([...await tracked(staged), ...await tracked(working), ...added])]
        .filter(name => !oldSide.has(name));
      if (!asked.length) return { ok: true, stays: [], except: [], gone: [], both: [], incoming };
      fs.mkdirSync(folder, { mode: 0o700 });
      await git(rec.worktree, ['read-tree', rec.before], copy);
      const rules = names(await raw(['ls-files', '-z'], copy)).filter(name => path.posix.basename(name) === '.gitignore');
      for (let i = 0; i < rules.length; i += 100) await git(rec.worktree, ['checkout-index', '-f', `--prefix=${folder}/`, '--', ...rules.slice(i, i + 100)], copy);
      const folders = [...new Set(asked.flatMap(ancestors))];
      for (const name of folders) {
        try { fs.mkdirSync(path.join(folder, name), { recursive: true }); }
        catch (error) { if (!['EEXIST', 'ENOTDIR'].includes(error.code)) throw error; }
      }
      const answer = await ruledOut(commandAsync, service, id, rec.worktree, [...folders, ...asked], { env: env(), timeout: 120000 },
        ['-C', folder, `--git-dir=${gitDir(rec.worktree)}`, `--work-tree=${folder}`]);
      if (!answer.ok) return answer;
      const taken = new Set(answer.ignored);
      const entryOf = name => {
        const above = ancestors(name).find(part => taken.has(part));
        return above ? `${above}/` : taken.has(name) ? name : null;
      };
      const stays = [...new Set(asked.filter(name => !holds.has(name)).map(entryOf).filter(Boolean))];
      const held = asked.filter(name => holds.has(name) && !conflicted.has(name) && (entryOf(name) || listed(atStart(), name))).sort();
      return { ok: true, stays, except: old.filter(name => stays.some(entry => entry.endsWith('/') && name.startsWith(entry)) && !listed(atStart(), name)),
        gone: held.filter(name => !added.has(name)), both: held.filter(name => added.has(name)), incoming };
    } catch (error) { return { ok: false, stderr: error.message }; }
    finally {
      fs.rmSync(folder, { recursive: true, force: true });
      fs.rmSync(index, { force: true });
    }
  }

  // A backup is a ref, which can be pushed or merged. So a protected file whose staged or working
  // version is neither side's nor `HEAD`'s is copied outside git, and the trees are answered without
  // it, with what the answer says about the copies. `failed` says why a copy could not be written.
  // `hidden` is copied too (see `snapshot`). The copies of `stays` are `in_checkout`: the restore
  // leaves those files where they are, unless the old branch `old` has something else at the path.
  // What leaves with the new base (see `ignoredBefore`) is kept as `HEAD` has it: any other version
  // is copied, and of a file in `both` the one on disk is copied whatever it holds.
  async function setAside(head, { staged, working, hidden }, list, { stays, gone, both, incoming }, old) {
    const own = await entries(head), sides = [await entries(rec.base), await entries(rec.before)];
    const merged = incoming ? await entries(incoming) : new Map();
    const goes = new Set(gone), twice = new Set(both);
    // Of one tree: what is taken back to `HEAD`'s version, and what is copied.
    const split = async content => {
      const back = [], copied = [];
      for (const [name, entry] of await entries(content)) {
        if (entry.startsWith('160000')) continue;
        const differs = entry !== own.get(name);
        if (goes.has(name)) {
          if (!differs) continue;
          back.push([name, entry]);
          // What an unfinished merge brought is the new base's.
          if (entry !== merged.get(name)) copied.push([name, entry]);
        } else if (twice.has(name) || (differs && listed(list, name) && standing(sides, name, entry) !== 'edit')) {
          back.push([name, entry]);
          copied.push([name, entry]);
        }
      }
      return { back, copied };
    };
    const worked = await split(working), indexed = await split(staged);
    const inWorking = worked.copied, inStaged = indexed.copied;
    const disk = new Map(inWorking);
    const root = path.dirname(journalFile(service, id)), relative = path.join('copies', id, input.operation, key);
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const fromDisk = name => ({ name, make: file => copyDisk(path.join(rec.worktree, name), file) });
    const onDiskItems = inWorking.map(([name]) => fromDisk(name));
    let files;
    try {
      files = keepCopies(root, relative, [
        ...onDiskItems,
        ...hidden.map(fromDisk),
        // A staged version the disk no longer shows is kept too, told apart by name.
        ...inStaged.filter(([name, entry]) => disk.get(name) !== entry)
          .map(([name, entry]) => ({ name: `${name}.staged`, make: file => copyBlob(rec.worktree, name, entry, file) })),
      ], () => scratchFile(service, id, 'copy'));
    } catch (error) { return { failed: error.message }; }
    const oldSide = new Set(old), folder = path.join(root, relative);
    const replaced = name => ancestors(name).some(above => oldSide.has(above)) || old.some(other => other.startsWith(`${name}/`));
    const inCheckout = onDiskItems.filter(item => listed(stays, item.name) && !goes.has(item.name) && !twice.has(item.name) && !replaced(item.name))
      .map(item => path.relative(folder, item.target).split(path.sep).join('/')).sort();
    return { staged: await asIn(own, staged, indexed.back), working: await asIn(own, working, worked.back),
      ...(files.length ? { copies: { folder, files, ...(inCheckout.length ? { in_checkout: inCheckout } : {}) } } : {}) };
  }

  // Keeps what the checkout holds now at `after`, then puts the old branch and base back.
  async function restore(end) {
    if (rec.step !== 'restoring') {
      const head = await rev('HEAD');
      const seen = await snapshot();
      // What the new base ignores on disk now, read while it is still checked out, joins what was in force
      // during the switch, except what the old side tracks. Saved with the step that follows, before
      // anything moves back, so a repeated abort ends with the same list.
      const now = await readIgnored(commandAsync, service, id, rec.worktree, atStart(), { env: env(), timeout: 120000 }, false);
      if (!now.ok) throw new Error(now.stderr.trim() || 'git status failed');
      const old = await tracked(rec.before), oldSide = new Set(old);
      // Of an ignored folder the old side tracks files in, each other file on disk counts by itself.
      const apart = name => name.endsWith('/') && old.some(file => file.startsWith(name)) ? filesUnder(path.join(rec.worktree, name), name) : [name];
      // A switch whose checkout never left the old branch adds nothing to what an earlier one left.
      const still = ['backup', 'replay'].includes(rec.step) && await onBranch() === rec.branch && head === rec.before && !await dirty();
      // What only the old base ignores joins the list too, and `stays` on disk.
      const before = still ? { ok: true, stays: [], except: [], gone: [], both: [] } : await ignoredBefore(head, seen, old);
      if (!before.ok) return refused('check_failed', `the old branch's ignore rules could not be read, so nothing was changed (${String(before.stderr).trim().split('\n')[0]})`);
      const except = [...new Set([...atStart().except, ...before.except])];
      // Before the ref, the step and anything on disk: a failure here has changed nothing.
      const { staged, working, copies, failed } = await setAside(head, seen,
        withExcept([...new Set([...atStart(), ...before.stays])], except), { ...before, stays: withExcept(before.stays, except) }, old);
      if (failed) return refused('copy_failed', `a protected file could not be copied out of the checkout, so nothing was changed (${failed})`);
      const gone = new Set(before.gone);
      rec.restored = still ? rec.kept || [] : [...new Set([...(rec.ignored || []),
        ...now.ignored.flatMap(apart).filter(name => !oldSide.has(name) && !gone.has(name)), ...before.stays, ...before.both])];
      rec.stays = before.stays;
      rec.leaving = [...before.gone, ...before.both];
      rec.except = except;
      if (copies) fault?.('copied');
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
      // The protected files the commits kept at `after` add, which GitHub's branch does not hold the same.
      const adds = await additions(commandAsync, rec.worktree, { restored: rec.restored, except: rec.except }, { log: [kept, '--not', '--remotes=origin'] });
      if (!adds.found) throw new Error(unchecked(adds.failed));
      if (adds.found.size && rec.remote_tip) {
        const against = await againstTip(commandAsync, rec.worktree, adds.found, rec.remote_tip);
        if (against.failed !== undefined) throw new Error(unchecked(against.failed));
      }
      rec.answer = { new_work: !heads.includes(head) || !trees.includes(staged) || !trees.includes(working), ref: backup('after'), ...(copies ? { copies } : {}),
        ...(adds.found.size ? { protected: [...adds.found.keys()] } : {}) };
      rec.end = end;
      save('restoring');
    }
    await tryGit(rec.worktree, ['cherry-pick', '--quit']);
    await tryGit(rec.worktree, ['merge', '--quit']);
    // What goes is in `after`: cleaned while the checkout still has the rules `after` was made by.
    // What leaves with the new base is on no list while the checkout is cleaned and reset.
    const stays = rec.stays || [], leaving = new Set(rec.leaving);
    const keep = withExcept([...(rec.ignored || []), ...stays].filter(entry => !leaving.has(entry)), [...(rec.except || []), ...leaving]);
    // Git reads the list from a file. Only what a `!` rule of the new base takes in again is named
    // with `-e`, which alone beats such a rule.
    const again = names(await looking(['ls-files', '-z', '--others', '--exclude-standard'], undefined, keep)).filter(name => listed(keep, name));
    await looking(['clean', '-q', '-f', '-d', ...again.flatMap(name => ['-e', excluded(name)])], undefined, keep);
    // So the reset leaves them on disk.
    await unstageIgnored(undefined, [], keep);
    // Detached first, so the reset moves no branch.
    await here('update-ref', '--no-deref', 'HEAD', await rev('HEAD'));
    await here('reset', '-q', '--hard', rec.before);
    await here('checkout', '-q', '-f', '-B', rec.branch, rec.before);
    await updateRecords(input.from_base);
    const answer = { outcome: rec.end, ...rec.answer };
    save(rec.end);
    return answer;
  }
  // The switch cannot go on and nothing was shown to the lead, so it is dropped. The refusal still
  // says what the restore kept.
  async function abandon(code, reason) {
    const done = await restore('aborted');
    if (done.outcome !== 'aborted') return done;
    const { outcome, ...left } = done;
    return refused(code, reason, left.new_work || left.copies || left.protected ? left : {});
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
    // Nothing has moved yet, so the thread's own commits are asked about again.
    if (['backup', 'replay'].includes(rec.step) && await onBranch() === rec.branch && await rev('HEAD') === rec.before && !await dirty()) {
      const unsafe = await ownRefusal();
      if (unsafe) return abandon('ignored_file', unsafe);
    }
    return forward();
  }

  // The files the rule refuses in what `continue` would commit, tried on a copy of the index.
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
      const listing = await commandAsync('git', [...asStored(rec.worktree), 'ls-files', '-s', '-z'], { env: env(copy), maxBuffer: MANY });
      if (!listing.ok) throw new Error(listing.stderr.trim() || 'git ls-files failed');
      return broken(atStart(), trees.sides, indexEntries(listing.stdout).entries);
    } finally { fs.rmSync(file, { force: true }); }
  }

  async function proceed() {
    if (rec.step !== 'conflicts') return resume();
    const held = await busy();
    if (held) return held;
    if (await onBranch() || !(await tryGit(rec.worktree, ['merge-base', '--is-ancestor', rec.base, 'HEAD'])).ok)
      return refused('workspace', 'the checkout moved away from the switch; abort it');
    const wrong = await refusedByContents();
    if (wrong.length) return refused('ignored_file', neither(wrong, 'a switch'));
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
      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree, kept: inForce(saved), ignored: inForce(saved), except: saved?.except };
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
      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree, kept: inForce(saved), except: saved?.except, answer: { new_work: false, ref: null } };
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

module.exports = { run, pending, preparing, guardRound, stage, savingGit, saveIgnored, publishRefusal, pushRefusal, bringing, bringOptions, keepFromArchive, archiveCopies };
