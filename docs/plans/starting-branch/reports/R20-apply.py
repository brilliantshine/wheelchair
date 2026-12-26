#!/usr/bin/env python3
# R20. Run from the repository root: python3 docs/plans/starting-branch/reports/R20-apply.py
# Every old text must occur exactly once. R20-apply-tests.py holds the test changes.
import os
import runpy

FILES = {}


def sub(file, old, new):
    if file not in FILES:
        with open(file, encoding='utf-8') as handle:
            FILES[file] = handle.read()
    count = FILES[file].count(old)
    assert count == 1, f'{file}: {count} of {old[:90]!r}'
    FILES[file] = FILES[file].replace(old, new)


SWITCH = 'machine/lib/base-switch.js'


def js(old, new):
    sub(SWITCH, old, new)


# --- The list, and the files it never covers ---
js(r"""// Whether `name` is on a saved list; an entry ending in `/` covers what is under it.
const listed = (list, name) => list.some(entry => entry.endsWith('/') ? name.startsWith(entry) : name === entry);
""", r"""// A list with `except`: the files an old tip tracked under its folders, which are ordinary files.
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
""")

js(r"""const inForce = rec => !rec ? [] : (rec.restored || (['aborted', 'contained'].includes(rec.step) ? rec.kept : rec.ignored)) || [];
""", r"""const inForce = rec => withExcept(rec && (rec.restored || (['aborted', 'contained'].includes(rec.step) ? rec.kept : rec.ignored)), rec?.except);
""")

js(r"""// is `command` or `commandAsync`, and the answer is its own.
async function keepingIgnored(run, worktree, list, file, args, options) {
  const git = argv => run('git', ['-C', worktree, ...argv], options);
""", r"""// is `command` or `commandAsync`, and the answer is its own. `options.feed` names a file git reads
// as its input.
async function keepingIgnored(run, worktree, list, file, args, { feed, ...options } = {}) {
  const git = argv => run('git', ['-C', worktree, ...argv], options);
""")

js(r"""  fs.writeFileSync(file, [theirs, ...list.map(excluded), ''].join('\n'), { mode: 0o600 });
  try { return await git(['-c', `core.excludesFile=${file}`, ...reads(args)]); }
  finally { fs.rmSync(file, { force: true }); }
}
""", r"""  fs.writeFileSync(file, [theirs, ...patterns(list), ''].join('\n'), { mode: 0o600 });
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
""")

js(r"""// list in force for member `key`, and `rec` is saved with it at `step`. A folder is one entry only
// when a rule names the folder itself. `run` is `command` or `commandAsync`; answers git's result.
""", r"""// list in force for member `key`, and `rec` is saved with it at `step`. A folder is one entry only
// when a rule names the folder itself, also one that holds tracked files; those stay ordinary files,
// saved in `rec.except`. `run` is `command` or `commandAsync`; answers git's result.
""")

js(r"""  rec.ignored = [...new Set([...earlier, ...result.ignored])];
  saveRecord""", r"""  rec.ignored = [...new Set([...earlier, ...result.ignored])];
  rec.except = [...new Set([...earlier.except, ...result.except])];
  saveRecord""")

js(r"""// Answers git's result with `ignored` added, or a failure.
async function readIgnored(run, service, id, worktree, earlier, options) {
  const result = await keepingIgnored(run, worktree, earlier, scratchFile(service, id, 'exclude'),
    ['status', '--porcelain', '-z', '--no-renames', '--ignored=matching', '--untracked-files=all'], { ...options, maxBuffer: MANY });
  if (!result.ok) return result;
  try { return { ...result, ignored: statusLines(result.stdout).filter(line => line.startsWith('!! ')).map(line => line.slice(3)) }; }
  catch (error) { return asFailure(error); }
}
""", r"""// Answers git's result with `ignored` added, and `except`, or a failure. With `whole`, a folder a rule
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
""")

# --- Every file the commits of a log add ---
js(r"""async function additions(run, cwd, rec, { log, commits = [], mainline, revert }) {""",
   r"""async function additions(run, cwd, rec, { log, commits = [], mainline, revert, all }) {""")
js(r"""    if (!listed(inForce(rec), name) || !/[^D]/.test(status)) return;""",
   r"""    if ((!all && !listed(inForce(rec), name)) || !/[^D]/.test(status)) return;""")

# --- Folder commits ---
js(r"""    const exclude = [...folders, ...skipped.filter(name => !listed(folders, name))];
""", r"""    const exclude = withExcept([...folders, ...skipped.filter(name => !listed(folders, name))], list.except);
""")

# --- The switch ---
js(r"""  async function ignoredAtStart() {
    const before = new Set(rec.before ? await tracked(rec.before) : []);
    return name => listed(rec.ignored || [], name) && !before.has(name);
  }
""", r"""  const atStart = () => withExcept(rec.ignored, rec.except);
  async function ignoredAtStart(list = atStart()) {
    const before = new Set(rec.before ? await tracked(rec.before) : []);
    return name => listed(list, name) && !before.has(name);
  }
""")
js(r"""  async function unstageIgnored(extra, held = []) {
    const onBase = new Set([...await tracked(rec.base), ...held]);
    const wasIgnored = await ignoredAtStart();
""", r"""  async function unstageIgnored(extra, held = [], list) {
    const onBase = new Set([...await tracked(rec.base), ...held]);
    const wasIgnored = await ignoredAtStart(list);
""")
js(r"""    const result = await keepingIgnored(commandAsync, rec.worktree, rec.ignored || [], scratchFile(service, id, 'exclude'), args, { env: env(extra), timeout: 120000 });""",
   r"""    const result = await keepingIgnored(commandAsync, rec.worktree, atStart(), scratchFile(service, id, 'exclude'), args, { env: env(extra), timeout: 120000 });""")

js(r"""      // A path the old tip tracks and this index lacks is overwritten by checking the old branch out,
      // also when the new base ignores what was written there.
      const indexed = new Set(names(await raw(['ls-files', '-z'], copy)));
      const overwritten = (await tracked(rec.before)).filter(name => !indexed.has(name) && isFile(rec.worktree, name));
      if (overwritten.length) await scratch(['--literal-pathspecs', 'add', '-f', '--', ...overwritten]);
      await looking(['add', '-A'], copy);
      return { staged, working: await scratch(['write-tree']) };
""", r"""      // A path the old tip tracks and this index lacks is overwritten by checking the old branch out,
      // also when the new base ignores what was written there. Where it does and the file differs, it
      // may be private: it is `hidden`, in no tree, and copied by `setAside`.
      const indexed = new Set(names(await raw(['ls-files', '-z'], copy)));
      const overwritten = (await tracked(rec.before)).filter(name => !indexed.has(name) && isFile(rec.worktree, name));
      let hidden = [];
      if (overwritten.length) {
        await scratch(['--literal-pathspecs', 'add', '-f', '--', ...overwritten]);
        const old = await entries(rec.before), present = indexEntries(await raw(['ls-files', '-s', '-z'], copy)).entries;
        const changed = overwritten.filter(name => present.get(name) !== old.get(name));
        const answer = await ruledOut(commandAsync, service, id, rec.worktree, changed, { env: env(), timeout: 120000 });
        if (!answer.ok) throw new Error(answer.stderr.trim() || 'git check-ignore failed');
        hidden = answer.ignored;
        if (hidden.length) await scratch(['update-index', '--force-remove', '--', ...hidden]);
      }
      await looking(['add', '-A'], copy);
      return { staged, working: await scratch(['write-tree']), hidden };
""")

js(r"""    { tip: rec.remote_tip, record: { ignored: rec.kept || [] }, advice:""",
   r"""    { tip: rec.remote_tip, record: { ignored: rec.kept || [], except: rec.except }, advice:""")

js(r"""  // A backup is a ref, which can be pushed or merged. So a protected file whose staged or working""",
   r"""  // The files only the old branch's rules take, among what was written during the switch: staged, on
  // disk, or added by its commits. A file either side tracks is an ordinary file. Git reads the rules,
  // from the old tip's `.gitignore` files alone in a scratch folder. Answers `{ok, stays, except}`,
  // the list entries and the files the old tip tracks under its folders, or `{ok: false, stderr}`.
  async function ignoredBefore(head, { staged, working }, old) {
    const oldSide = new Set(old);
    const folder = scratchFile(service, id, 'rules'), index = scratchFile(service, id, 'index');
    const copy = { GIT_INDEX_FILE: index };
    try {
      const added = await additions(commandAsync, rec.worktree, {}, { log: [head, '--not', rec.before, rec.base, '--remotes=origin'], all: true });
      if (!added.found) return { ok: false, stderr: added.failed };
      const onBase = new Set(await tracked(rec.base));
      const asked = [...new Set([...await tracked(staged), ...await tracked(working), ...added.found.keys()])]
        .filter(name => !oldSide.has(name) && !onBase.has(name));
      if (!asked.length) return { ok: true, stays: [], except: [] };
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
      const stays = [...new Set(asked.flatMap(name => {
        const above = ancestors(name).find(part => taken.has(part));
        return above ? [`${above}/`] : taken.has(name) ? [name] : [];
      }))];
      return { ok: true, stays, except: old.filter(name => stays.some(entry => entry.endsWith('/') && name.startsWith(entry)) && !listed(atStart(), name)) };
    } catch (error) { return { ok: false, stderr: error.message }; }
    finally {
      fs.rmSync(folder, { recursive: true, force: true });
      fs.rmSync(index, { force: true });
    }
  }

  // A backup is a ref, which can be pushed or merged. So a protected file whose staged or working""")

js(r"""  async function setAside(head, { staged, working }) {
    const own = await entries(head), sides = [await entries(rec.base), await entries(rec.before)];
    const list = inForce(rec);
    const only""", r"""  // `hidden` is copied too (see `snapshot`). The copies of `stays` are `in_checkout`: the restore
  // leaves those files where they are, unless the old branch `old` has something else at the path.
  async function setAside(head, { staged, working, hidden }, list, stays, old) {
    const own = await entries(head), sides = [await entries(rec.base), await entries(rec.before)];
    const only""")

js(r"""    let files;
    try {
      files = keepCopies(root, relative, [
        ...inWorking.map(([name]) => ({ name, make: file => copyDisk(path.join(rec.worktree, name), file) })),
""", r"""    const fromDisk = name => ({ name, make: file => copyDisk(path.join(rec.worktree, name), file) });
    const onDiskItems = inWorking.map(([name]) => fromDisk(name));
    let files;
    try {
      files = keepCopies(root, relative, [
        ...onDiskItems,
        ...hidden.map(fromDisk),
""")

js(r"""    } catch (error) { return { failed: error.message }; }
    return { staged: await asIn(own, staged, inStaged), working: await asIn(own, working, inWorking),
      ...(files.length ? { copies: { folder: path.join(root, relative), files } } : {}) };
""", r"""    } catch (error) { return { failed: error.message }; }
    const oldSide = new Set(old), folder = path.join(root, relative);
    const replaced = name => ancestors(name).some(above => oldSide.has(above)) || old.some(other => other.startsWith(`${name}/`));
    const inCheckout = onDiskItems.filter(item => listed(stays, item.name) && !replaced(item.name))
      .map(item => path.relative(folder, item.target).split(path.sep).join('/')).sort();
    return { staged: await asIn(own, staged, inStaged), working: await asIn(own, working, inWorking),
      ...(files.length ? { copies: { folder, files, ...(inCheckout.length ? { in_checkout: inCheckout } : {}) } } : {}) };
""")

start = r"""      const head = await rev('HEAD');
      // Before the ref, the step and anything on disk: a failure here has changed nothing.
      const { staged, working, copies, failed } = await setAside(head, await snapshot());
      if (failed) return refused('copy_failed', `a protected file could not be copied out of the checkout, so nothing was changed (${failed})`);
"""
js(start, r"""      const head = await rev('HEAD');
      const seen = await snapshot();
""")
js(r"""      const now = await readIgnored(commandAsync, service, id, rec.worktree, rec.ignored || [], { env: env(), timeout: 120000 });
      if (!now.ok) throw new Error(now.stderr.trim() || 'git status failed');
""", r"""      const now = await readIgnored(commandAsync, service, id, rec.worktree, atStart(), { env: env(), timeout: 120000 }, false);
      if (!now.ok) throw new Error(now.stderr.trim() || 'git status failed');
""")
js(r"""      rec.restored = still ? rec.kept || [] : [...new Set([...(rec.ignored || []), ...now.ignored.flatMap(apart).filter(name => !oldSide.has(name))])];
      if (copies) fault?.('copied');
""", r"""      // What only the old base ignores joins the list too, and `stays` on disk.
      const before = still ? { ok: true, stays: [], except: [] } : await ignoredBefore(head, seen, old);
      if (!before.ok) return refused('check_failed', `the old branch's ignore rules could not be read, so nothing was changed (${String(before.stderr).trim().split('\n')[0]})`);
      const except = [...new Set([...atStart().except, ...before.except])];
      // Before the ref, the step and anything on disk: a failure here has changed nothing.
      const { staged, working, copies, failed } = await setAside(head, seen,
        withExcept([...new Set([...atStart(), ...before.stays])], except), withExcept(before.stays, except), old);
      if (failed) return refused('copy_failed', `a protected file could not be copied out of the checkout, so nothing was changed (${failed})`);
      rec.restored = still ? rec.kept || [] : [...new Set([...(rec.ignored || []), ...now.ignored.flatMap(apart).filter(name => !oldSide.has(name)), ...before.stays])];
      rec.stays = before.stays;
      rec.except = except;
      if (copies) fault?.('copied');
""")
js(r"""      const adds = await additions(commandAsync, rec.worktree, { restored: rec.restored }, { log: [kept, '--not', '--remotes=origin'] });""",
   r"""      const adds = await additions(commandAsync, rec.worktree, { restored: rec.restored, except: rec.except }, { log: [kept, '--not', '--remotes=origin'] });""")
js(r"""    await looking(['clean', '-q', '-f', '-d']);
    // So the reset leaves them on disk.
    await unstageIgnored();
""", r"""    // `-e` also beats a `!` rule of the new base.
    const stays = rec.stays || [];
    await looking(['clean', '-q', '-f', '-d', ...stays.flatMap(entry => ['-e', excluded(entry)])]);
    // So the reset leaves them on disk.
    await unstageIgnored(undefined, [], withExcept([...(rec.ignored || []), ...stays], rec.except));
""")
js(r"""      return broken(rec.ignored || [], trees.sides, indexEntries(listing.stdout).entries);""",
   r"""      return broken(atStart(), trees.sides, indexEntries(listing.stdout).entries);""")
js(r"""      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree, kept: inForce(saved), ignored: inForce(saved) };
""", r"""      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree, kept: inForce(saved), ignored: inForce(saved), except: saved?.except };
""")
js(r"""      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree, kept: inForce(saved), answer: { new_work: false, ref: null } };
""", r"""      rec = { operation: input.operation, from: input.from_base, to: input.to_base, worktree: member.worktree, kept: inForce(saved), except: saved?.except, answer: { new_work: false, ref: null } };
""")

# --- The hub's text ---
HUB = 'viewer/app/base-switch.js'
sub(HUB, r"""const restoredText = (mark, reply) => `The thread is back on \`${mark.from}\`.${reply.new_work && reply.ref ? ` Work done since the switch began is kept at ${reply.ref}.` : ''}${copiedText(reply)}${keptText(mark, reply)}`;
""", r"""const restoredText = (mark, reply) => `The thread is back on \`${mark.from}\`.${reply.new_work && reply.ref ? ` Work done since the switch began is kept at ${reply.ref}.${reply.copies && !reply.protected?.length ? ' Bring that work back from there.' : ''}` : ''}${copiedText(reply)}${keptText(mark, reply)}`;
""")
sub(HUB, r"""const copiedText = reply => (reply.copies
  ? ` Protected files were copied out of the checkout to ${reply.copies.folder}: ${listed(reply.copies.files)}. They are now only there, not in the checkout: tell the user, and never commit them.`
  : '');
""", r"""// Copies of private files: those the checkout still holds, and those that are now only copies.
const copiedText = reply => {
  if (!reply.copies) return '';
  const { folder, files, in_checkout: stays = [] } = reply.copies;
  const only = files.filter(file => !stays.includes(file));
  return ` Protected files were copied out of the checkout to ${folder}.${stays.length
    ? ` Still in the checkout, and also copied there: ${listed(stays)}.` : ''}${only.length
    ? ` Now only there, not in the checkout: ${listed(only)}.` : ''} Tell the user where the copies are, and never commit these files.`;
};
""")

# --- Texts ---
sub('protocol/app/lead.md', "When an abort, contained switch or failed replay lists files copied out of the checkout, tell the user which file is in which folder and never commit it.",
    "An abort, contained switch or failed replay copies private files written during the switch outside git and names them: those still in the checkout, and those now only in the copy. Tell the user which file is in which folder, never commit it, and bring the other work back from the ref the answer names. A folder that a rule of the old branch ignores as a whole is protected as a whole, apart from the files the branch tracked in it: a new file there is left out of a folder commit and named.")
sub('machine/API.md', "A round start that changes a member's base saves it the same way (see `POST /v1/thread-round`).",
    "A folder a rule names is one entry also when it holds tracked files, or nothing ignored; the files the old tip tracks in it stay ordinary files (saved beside the list), and a new file there is left out of a folder commit and named. A round start that changes a member's base saves it the same way (see `POST /v1/thread-round`).")
sub('machine/API.md', "Nothing ever deletes the copies, as nothing deletes the backup refs.",
    "Nothing ever deletes the copies, as nothing deletes the backup refs. An abort also lists, and copies the same way, the files written during the switch that only the old tip's ignore rules take (staged, on disk or added by its commits, and tracked by neither side): these stay in the checkout, and `copies.in_checkout` names the copies whose file is still there (absent when none is). A file at a path the old tip tracks, missing from the index, that the new base ignores and that differs, is copied and is then only in the copy, the old branch's version taking its place. When the old rules cannot be read, the restore refuses with `check_failed` and changes nothing.")
sub('machine/API.md', "`ignored_file`, `copy_failed`. Each step is saved first", "`ignored_file`, `copy_failed`, `check_failed`. Each step is saved first")
sub('docs/guide/threads.md', "Private contents written at a protected file are not put in the backup: they are copied to a folder in Wheelchair's own state, and the lead tells you which file is where.",
    "Private files written during the switch are not put in the backup: they are copied to a folder in Wheelchair's own state, and the lead tells you which file is where. A file the old branch ignores, such as a new `.env`, also stays in the checkout; a private version of a file the old branch tracks is then only in the copy. A new file in a folder the old branch ignores as a whole is left out of commits and named.")

for name, text in FILES.items():
    with open(name, 'w', encoding='utf-8') as handle:
        handle.write(text)

tests = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'R20-apply-tests.py')
if os.path.exists(tests):
    runpy.run_path(tests, run_name='__main__')
