#!/usr/bin/env python3
"""R6: apply by exact text replacement. Run from the repository root."""
import pathlib
import sys

edits = {}


def replace(file, old, new):
    text = edits.get(file) or pathlib.Path(file).read_text()
    count = text.count(old)
    if count != 1:
        sys.exit(f'{file}: expected once, found {count}: {old[:80]!r}')
    edits[file] = text.replace(old, new)


SWITCH = 'machine/lib/base-switch.js'

replace(SWITCH, """function journalFile(service, id) { return path.join(service.stateDir, 'base-switches', `${id}.json`); }
""", """function journalFile(service, id) { return path.join(service.stateDir, 'base-switches', `${id}.json`); }
// A new name for a short-lived file beside the journals.
function scratchFile(service, id, kind) {
  const file = path.join(path.dirname(journalFile(service, id)), `${randomUUID()}.${kind}`);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  return file;
}
""")

replace(SWITCH, """// A round start and a switch start never run side by side""", """function isFile(worktree, name) {
  try { return !fs.lstatSync(path.resolve(worktree, name)).isDirectory(); }
  catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return false; throw error; }
}

// The saved list that applies to a member's checkout. From phase 1 done it is the switch's own, also
// once finished: the new base still lacks the rules. Otherwise it is what a finished switch before
// this one left, since an aborted or contained switch is back on that base.
const inForce = rec => !rec ? [] : ([...MOVED, 'cleared'].includes(rec.step) ? rec.ignored : rec.kept) || [];

// Runs git with the files on `list` ignored, beside what the user's own excludes file names. `run`
// is `command` or `commandAsync`, and the answer is its own.
async function keepingIgnored(run, worktree, list, file, args, options) {
  const git = argv => run('git', ['-C', worktree, ...argv], options);
  const configured = await git(['config', '--path', '--get', 'core.excludesFile']);
  const own = configured.ok ? configured.stdout.replace(/\\r?\\n$/, '')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'git', 'ignore');
  let theirs = '';
  if (own) {
    try { theirs = fs.readFileSync(path.resolve(worktree, own), 'utf8'); }
    catch (error) { if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error; }
  }
  fs.writeFileSync(file, [theirs, ...list.map(excluded), ''].join('\\n'), { mode: 0o600 });
  try { return await git(['-c', `core.excludesFile=${file}`, ...args]); }
  finally { fs.rmSync(file, { force: true }); }
}

// Stages the paths a session names in the checkout `cwd`, answering as `command` does. Naming a
// file is a deliberate choice; a folder or pattern leaves out what a switch of that checkout keeps out.
// `command` is the synchronous runner, so no other request comes between this and the commit.
async function stage(service, id, cwd, paths, { command }) {
  const rec = THREAD.test(id) ? Object.values(read(service, id).members).find(r => path.resolve(r.worktree) === cwd) : null;
  const list = inForce(rec);
  const add = items => ['add', '--', ...items];
  if (!list.length) return command('git', add(paths), { cwd });
  const files = paths.filter(name => isFile(cwd, String(name)));
  const others = paths.filter(name => !files.includes(name));
  if (files.length) {
    const result = command('git', add(files), { cwd });
    if (!result.ok || !others.length) return result;
  }
  return keepingIgnored(command, cwd, list, scratchFile(service, id, 'exclude'), add(others), { cwd });
}

// A round start and a switch start never run side by side""")

replace(SWITCH, """  const scratchFile = kind => {
    const file = path.join(path.dirname(journalFile(service, id)), `${randomUUID()}.${kind}`);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    return file;
  };
""", "")

replace(SWITCH, """  const isFile = name => {
    try { return !fs.lstatSync(path.join(rec.worktree, name)).isDirectory(); }
    catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return false; throw error; }
  };
""", "")

text = edits[SWITCH]
start = text.index('  // Every command that looks at untracked files runs through here.\n')
end = text.index('  const rev = async ref => {\n')
edits[SWITCH] = text[:start] + """  // Every command that looks at untracked files runs through here.
  async function looking(args, extra) {
    const result = await keepingIgnored(commandAsync, rec.worktree, rec.ignored || [], scratchFile(service, id, 'exclude'), args, { env: env(extra), timeout: 120000 });
    if (!result.ok) throw new Error(result.stderr.trim() || `git ${args[0]} failed`);
    return result.stdout;
  }
""" + text[end:]

replace(SWITCH, "names(await keepingIgnored(['status',", "names(await looking(['status',")
replace(SWITCH, "    const file = scratchFile('index');\n", "    const file = scratchFile(service, id, 'index');\n")
replace(SWITCH, "!indexed.has(name) && isFile(name));", "!indexed.has(name) && isFile(rec.worktree, name));")
replace(SWITCH, "      await keepingIgnored(['add', '-A'], copy);\n", "      await looking(['add', '-A'], copy);\n")
replace(SWITCH, "    await keepingIgnored(['clean', '-q', '-f', '-d']);\n", "    await looking(['clean', '-q', '-f', '-d']);\n")
replace(SWITCH, "rec.untracked = names(await keepingIgnored(['ls-files',", "rec.untracked = names(await looking(['ls-files',")

# The new list is read with the previous one in force.
replace(SWITCH, """    const ignored = names(await raw(['ls-files', '-o', '-i', '--exclude-standard', '--directory', '-z']));
""", """    const ignored = names(await looking(['ls-files', '-o', '-i', '--exclude-standard', '--directory', '-z']));
""")

replace(SWITCH, """      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree };
      const refusal""", """      // `prepare` works with the previous list in force, then saves its own as `ignored`.
      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree, kept: inForce(saved), ignored: inForce(saved) };
      const refusal""")

replace(SWITCH, """worktree: member.worktree, answer: { new_work: false, ref: null } };
""", """worktree: member.worktree, kept: inForce(saved), answer: { new_work: false, ref: null } };
""")

replace(SWITCH, "module.exports = { run, pending, preparing, guardRound };", "module.exports = { run, pending, preparing, guardRound, stage };")

replace('machine/service.js', """    if (operation === 'commit') result = run('git', ['add', '--', ...input.paths,]);
""", """    if (operation === 'commit') result = await require('./lib/base-switch').stage(this, session.thread_id, cwd, input.paths, { command });
""")

API = 'machine/API.md'
replace(API, "one staged meanwhile is taken out of the index by `continue` (which names it in `unstaged`) and by `abort`. ",
        "one staged meanwhile is taken out of the index by `continue` (which names it in `unstaged`) and by `abort`. "
        "The list also holds after the switch, also once cleared, for `commit` on the git route in that checkout (not after `aborted` or `contained`, "
        "which leave only the list of an earlier finished switch). A later switch starts from that list: those files do not count as uncommitted, "
        "and one still untracked stays on the new list. ")
replace(API, "`{operation,args,paths,message}` in that agent's worktree only. `commit` requires `paths`. ",
        "`{operation,args,paths,message}` in that agent's worktree only. `commit` requires `paths`. In a checkout a base switch moved, "
        "a path that is an existing file is staged as named; folders and patterns leave out the files ignored before the switch "
        "(see `POST /v1/base-switch`), and git still refuses a wholly ignored folder. ")

TESTS = 'machine/test/base-switch.test.js'
replace(TESTS, """for (const multi of [false, true]) {
  test(`the document tool""", """// The commit handler, as the lead uses it.
const commitPaths = (f, paths) => f.m.git(f.lead, { operation: 'commit', paths, message: 'Edit' });
async function committed(f, paths) {
  const result = await commitPaths(f, paths);
  assert.equal(result.ok, true, result.stderr);
  return run(f.worktree, 'diff', '--name-only', 'HEAD^', 'HEAD').split('\\n').sort();
}
// A thread with tracked `conf/app.txt`, files only dev ignores on disk, moved onto main.
async function movedWithIgnored() {
  const f = fixture(); ignoring(f);
  commit(f.worktree, { 'conf/app.txt': 'app\\n' }, 'add conf');
  write(f.worktree, IGNORED);
  const moved = await f.call('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  write(f.worktree, { 'conf/app.txt': 'edited\\n' });
  return f;
}
async function pushesWithout(f) {
  assert.deepEqual(await f.call('check', { commit: f.head() }), { outcome: 'ready' });
  assert.deepEqual(await f.call('push', { commit: f.head() }), { outcome: 'pushed' });
  assert.equal(f.remote(BRANCH), f.head());
  assert.deepEqual(tracked(f, f.remote(BRANCH)).filter(name => Object.hasOwn(IGNORED, name)), []);
  onDisk(f);
}

test('committing a folder or a pattern after a switch leaves out what was ignored before it', async () => {
  for (const paths of [['conf'], ['.'], [':(glob)conf/*']]) {
    const f = await movedWithIgnored();
    assert.deepEqual(await committed(f, paths), ['conf/app.txt'], paths[0]);
    await pushesWithout(f);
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

test('a finished switch still keeps what was ignored out of a folder commit', async () => {
  const f = await movedWithIgnored();
  assert.deepEqual(await f.call('clear'), { outcome: 'cleared' });
  assert.deepEqual(await committed(f, ['conf']), ['conf/app.txt']);
  onDisk(f);
});

test('naming a file that was ignored before the switch commits it', async () => {
  const f = await movedWithIgnored();
  assert.deepEqual(await committed(f, ['conf/local.log']), ['conf/local.log']);
  // Beside a folder too.
  assert.deepEqual(await committed(f, ['conf', '.env']), ['.env', 'conf/app.txt']);
});

test('without a switch, and after an aborted one, a folder is committed as before', async () => {
  const plain = fixture(); ignoring(plain);
  write(plain.worktree, { 'conf/app.txt': 'app\\n', 'conf/local.log': 'log\\n' });
  assert.deepEqual(await committed(plain, ['conf']), ['conf/app.txt']);

  const f = fixture(); ignoring(f);
  write(f.worktree, IGNORED);
  await f.call('start');
  assert.equal((await f.call('abort')).outcome, 'aborted');
  // With the rule gone, nothing but a saved list could still leave the log out.
  write(f.worktree, { '.gitignore': '.env\\nout/\\n' });
  assert.deepEqual(await committed(f, ['.gitignore', 'conf']), ['.gitignore', 'conf/local.log']);
});

// `rel` is main under another name: it has none of dev's ignore rules.
async function finishedThen(to) {
  const f = await movedWithIgnored();
  await committed(f, ['conf']);
  await f.call('clear');
  run(f.other, 'fetch', '-q', 'origin');
  run(f.other, 'push', '-q', 'origin', 'origin/main:refs/heads/rel');
  f.next = (action, extra) => f.call(action, { operation: 'op2', from_base: 'main', to_base: to, ...extra });
  return f;
}

test('a second switch is not refused for what was ignored before the first, and commits none of it', async () => {
  const f = await finishedThen('dev');
  movedOnto(f, await f.next('start'), 'dev');
  onDisk(f);
  const everything = run(f.repo, 'log', '--all', '--name-only', '--format=').split('\\n');
  assert.deepEqual(everything.filter(name => Object.hasOwn(IGNORED, name)), []);

  const g = await finishedThen('rel');
  const moved = await g.next('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  write(g.worktree, { 'conf/app.txt': 'again\\n' });
  assert.deepEqual(await committed(g, ['conf']), ['conf/app.txt'], 'a file still untracked stays protected');
  onDisk(g);
});

test('a second switch that is aborted keeps the list of the first, and a file committed on purpose drops off', async () => {
  const f = await finishedThen('rel');
  assert.deepEqual(await committed(f, ['.env']), ['.env']);
  const moved = await f.next('start');
  assert.equal(moved.outcome, 'moved', JSON.stringify(moved));
  const answer = await f.next('abort');
  assert.deepEqual([answer.outcome, answer.new_work], ['aborted', false], JSON.stringify(answer));
  onDisk(f);
  write(f.worktree, { 'conf/app.txt': 'again\\n' });
  assert.deepEqual(await committed(f, ['conf']), ['conf/app.txt']);
});

for (const multi of [false, true]) {
  test(`the document tool""")

for file, text in edits.items():
    pathlib.Path(file).write_text(text)
    print('wrote', file)
