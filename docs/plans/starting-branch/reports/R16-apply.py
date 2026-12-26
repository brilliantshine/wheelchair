#!/usr/bin/env python3
"""R16: run once from the repository root. Makes every change by exact replacement; each old text
must occur exactly once. Source and texts are here; R16-apply-tests.py and then
R16-apply-tests-2.py, run from here, hold the tests."""
import pathlib
import runpy


def sub(name, old, new):
    path = pathlib.Path(name)
    text = path.read_text()
    assert text.count(old) == 1, f'{name}: {text.count(old)} matches of {old[:90]!r}'
    path.write_text(text.replace(old, new))


LIB = 'machine/lib/base-switch.js'

sub(LIB, r"""const { randomUUID } = require('node:crypto');
""", r"""const { randomUUID } = require('node:crypto');
const { spawnSync } = require('node:child_process');
""")

sub(LIB, r"""// The git directory of the checkout at `cwd`, where its own markers and index are.
""", r"""// Copies of protected files, kept outside git beside the journals. Nothing deletes them.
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
    for (const { name, make } of items) {
      const folder = folderFor(name), temp = scratch();
      let target = path.join(folder, path.basename(name));
      try {
        make(temp);
        if (!fs.lstatSync(temp).isSymbolicLink()) fs.chmodSync(temp, 0o600);
        for (let n = 2; onDisk(target) && !sameCopy(target, temp); n++) target = path.join(folder, `${path.basename(name)}.${n}`);
        if (!onDisk(target)) { fs.renameSync(temp, target); made.push(target); }
      } finally { fs.rmSync(temp, { force: true }); }
      if (!fs.lstatSync(target).isSymbolicLink()) flush(target);
      for (let dir = folder; dir !== path.dirname(root); dir = path.dirname(dir)) flush(dir);
    }
    return filesUnder(path.join(root, relative));
  } catch (error) {
    for (const file of made) fs.rmSync(file, { force: true });
    throw error;
  }
}

// The git directory of the checkout at `cwd`, where its own markers and index are.
""")

sub(LIB, r"""// there), else `branch`, or the lead's, is read now.
async function publishRefusal(service, id, key, cwd, commits, run, { branch, tip } = {}) {
  const rec = THREAD.test(id) ? read(service, id).members[key] : null;
""", r"""// there), else `branch`, or the lead's, is read now. A switch asks about its own commits before it
// moves, with its `record` not yet saved and its own `advice` on the files refused.
async function publishRefusal(service, id, key, cwd, commits, run, { branch, tip, record, advice } = {}) {
  const rec = record || (THREAD.test(id) ? read(service, id).members[key] : null);
""")

sub(LIB, r"""    if (!found.size) return null;
  }
  const member = key === 'primary' ? '' : ` --repo ${key}`;
""", r"""    if (!found.size) return null;
  }
  if (advice) return `${added(found)} ${other.length ? `GitHub's branch has another version of ${shown(other)}. ` : ''}${advice([...found.keys()])}`;
  const member = key === 'primary' ? '' : ` --repo ${key}`;
""")

# a) Only one form of push.
path = pathlib.Path(LIB)
text = path.read_text()
start = text.index('// The refusal for publishing from `cwd`, by `git push` with `args`')
end = text.index('// The revisions `git merge`, `cherry-pick` or `revert`')
path.write_text(text[:start] + r"""// The options of the one push allowed: none takes a value or sends another ref.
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
// The refs git push takes a source `HEAD` for, sending what they hold instead of the checkout.
const NAMED_HEAD = ['refs/HEAD', 'refs/tags/HEAD', 'refs/heads/HEAD', 'refs/remotes/HEAD'];

// The refusal for publishing from `cwd`, by `git push` with `args` or by a pull request (`args`
// null). With files protected, a push of any other form is refused; what is left sends `HEAD`.
async function pushRefusal(service, id, key, cwd, args, run) {
  if (!THREAD.test(id) || !inForce(read(service, id).members[key]).length) return null;
  if (args) {
    // Not `--short`, which lengthens the name when a tag has it too.
    const head = await run('git', ['-C', cwd, 'symbolic-ref', '-q', 'HEAD']);
    const branch = head.ok ? head.stdout.trim().replace(/^refs\/heads\//, '') : null;
    const member = key === 'primary' ? '' : ` --repo ${key}`;
    const source = namedPush(args, branch);
    if (!source) {
      return `files ${BEFORE} are protected here, so the only push allowed is \`wc.js git push -u origin HEAD:${branch || '<branch>'}${member}\`. Another push needs the lead to post a \`command\` card for the user`;
    }
    for (const ref of source === 'HEAD' ? NAMED_HEAD : []) {
      if ((await run('git', ['-C', cwd, 'rev-parse', '-q', '--verify', ref])).ok) {
        return `${ref} exists, so git would push it instead of \`HEAD\`. Name the branch: \`wc.js git push -u origin ${branch || '<branch>'}${member}\``;
      }
    }
  }
  return publishRefusal(service, id, key, cwd, ['HEAD'], run);
}

""" + text[end:])

sub('machine/service.js', r"""member, cwd, operation === 'push' ? args : [], commandAsync);""", r"""member, cwd, operation === 'push' ? args : null, commandAsync);""")

# c) Before a switch moves anything.
sub(LIB, r"""  async function updateRecords(base) {
""", r"""  // The push check on the thread's own commits, with the list in force before this switch: the
  // switch squashes them, and an added file would reach the new base as an edit the check passes.
  const ownRefusal = () => publishRefusal(service, id, key, rec.worktree, [rec.before], commandAsync,
    { tip: rec.remote_tip, record: { ignored: rec.kept || [] }, advice: files => `Ask the user about ${shown(files)} before switching` });

  async function updateRecords(base) {
""")

sub(LIB, r"""      nothing: await tree(common) === await tree(before), date: `${Math.floor(Date.now() / 1000)} +0000`, files: [], sent: [] });
    return null;
""", r"""      nothing: await tree(common) === await tree(before), date: `${Math.floor(Date.now() / 1000)} +0000`, files: [], sent: [] });
    const unsafe = await ownRefusal();
    return unsafe ? refused('ignored_file', unsafe) : null;
""")

sub(LIB, r"""      if (!detached.ok) return abandon(detached.stderr.trim());
""", r"""      if (!detached.ok) return abandon('replay_failed', detached.stderr.trim() || 'the change could not be replayed');
""")
sub(LIB, r"""          if (!rec.files.length) return abandon(picked.stderr.trim());
""", r"""          if (!rec.files.length) return abandon('replay_failed', picked.stderr.trim() || 'the change could not be replayed');
""")

# b) An undone switch keeps private contents out of git.
sub(LIB, r"""  async function unstageIgnored(extra) {
    const onBase = new Set(await tracked(rec.base));
""", r"""  async function unstageIgnored(extra, held = []) {
    const onBase = new Set([...await tracked(rec.base), ...held]);
""")
sub(LIB, r"""      await unstageIgnored(copy);
      const staged = await scratch""", r"""      // What `HEAD` holds is committed already, so the trees keep it.
      await unstageIgnored(copy, await tracked('HEAD'));
      const staged = await scratch""")

sub(LIB, r"""  // Keeps what the checkout holds now at `after`, then puts the old branch and base back.
""", r"""  const entries = async content => treeEntries(await raw(['ls-tree', '-r', '-z', content]));
  // `content` with each of `files` as `own` (`HEAD`) has it, or gone where `HEAD` has none.
  async function asIn(own, content, files) {
    if (!files.length) return content;
    const file = scratchFile(service, id, 'index');
    const copy = { GIT_INDEX_FILE: file };
    try {
      await git(rec.worktree, ['read-tree', content], copy);
      for (const [name] of files) {
        await git(rec.worktree, own.has(name) ? ['update-index', '--add', '--replace', '--cacheinfo', `${own.get(name).replace(' ', ',')},${name}`]
          : ['update-index', '--force-remove', '--', name], copy);
      }
      return await git(rec.worktree, ['write-tree'], copy);
    } finally { fs.rmSync(file, { force: true }); }
  }
  // A backup is a ref, which can be pushed or merged. So a protected file whose staged or working
  // version is neither side's nor `HEAD`'s is copied outside git, and the trees are answered without
  // it, with what the answer says about the copies. `failed` says why a copy could not be written.
  async function setAside(head, { staged, working }) {
    const own = await entries(head), sides = [await entries(rec.base), await entries(rec.before)];
    const list = inForce(rec);
    const only = async content => [...await entries(content)].filter(([name, entry]) => listed(list, name)
      && !entry.startsWith('160000') && entry !== own.get(name) && standing(sides, name, entry) !== 'edit');
    const inWorking = await only(working), inStaged = await only(staged);
    const disk = new Map(inWorking);
    const root = path.dirname(journalFile(service, id)), relative = path.join('copies', id, input.operation, key);
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    let files;
    try {
      files = keepCopies(root, relative, [
        ...inWorking.map(([name]) => ({ name, make: file => copyDisk(path.join(rec.worktree, name), file) })),
        // A staged version the disk no longer shows is kept too, told apart by name.
        ...inStaged.filter(([name, entry]) => disk.get(name) !== entry)
          .map(([name, entry]) => ({ name: `${name}.staged`, make: file => copyBlob(rec.worktree, name, entry, file) })),
      ], () => scratchFile(service, id, 'copy'));
    } catch (error) { return { failed: error.message }; }
    return { staged: await asIn(own, staged, inStaged), working: await asIn(own, working, inWorking),
      ...(files.length ? { copies: { folder: path.join(root, relative), files } } : {}) };
  }

  // Keeps what the checkout holds now at `after`, then puts the old branch and base back.
""")

sub(LIB, r"""      const { staged, working } = await snapshot();
      const headTree = await tree(head);
""", r"""      // Before the ref, the step and anything on disk: a failure here has changed nothing.
      const { staged, working, copies, failed } = await setAside(head, await snapshot());
      if (failed) return refused('copy_failed', `a protected file could not be copied out of the checkout, so nothing was changed (${failed})`);
      if (copies) fault?.('copied');
      const headTree = await tree(head);
""")

sub(LIB, r"""!trees.includes(working), ref: backup('after') };
""", r"""!trees.includes(working), ref: backup('after'), ...(copies ? { copies } : {}) };
""")

sub(LIB, r"""  // The replay could not run at all: nothing was shown to the lead, so the switch is dropped.
  async function abandon(reason) {
    await restore('aborted');
    return refused('replay_failed', reason || 'the change could not be replayed');
  }
""", r"""  // The switch cannot go on and nothing was shown to the lead, so it is dropped. The refusal still
  // says what the restore kept.
  async function abandon(code, reason) {
    const done = await restore('aborted');
    if (done.outcome !== 'aborted') return done;
    const { outcome, ...left } = done;
    return refused(code, reason, left.new_work || left.copies ? left : {});
  }
""")

sub(LIB, r"""      const held = await busy();
      if (held) return held;
    }
    return forward();
  }
""", r"""      const held = await busy();
      if (held) return held;
    }
    // Nothing has moved yet, so the thread's own commits are asked about again.
    if (['backup', 'replay'].includes(rec.step) && await onBranch() === rec.branch && await rev('HEAD') === rec.before && !await dirty()) {
      const unsafe = await ownRefusal();
      if (unsafe) return abandon('ignored_file', unsafe);
    }
    return forward();
  }
""")

# The lead's texts.
HUB = 'viewer/app/base-switch.js'
sub(HUB, r"""Work done since the switch began is kept at ${reply.ref}.` : ''}`;
""", r"""Work done since the switch began is kept at ${reply.ref}.` : ''}${copiedText(reply)}`;
const copiedText = reply => (reply.copies
  ? ` Protected files were copied out of the checkout to ${reply.copies.folder}: ${listed(reply.copies.files)}. They are now only there, not in the checkout: tell the user, and never commit them.`
  : '');
""")
sub(HUB, r"""  const next = dropped ? ' Nothing changed.' : ` The switch is still pending; fix that and run the command again, or \`${abortCommand(thread, key)}\`.`;
""", r"""  // A switch the machine dropped itself may still have kept something.
  const back = reply.new_work || reply.copies ? ` ${restoredText(mark, reply)}` : '';
  const next = dropped ? back || ' Nothing changed.' : `${back} The switch is still pending; fix that and run the command again, or \`${abortCommand(thread, key)}\`.`;
""")

# Texts.
API = 'machine/API.md'
sub(API, r"""and one still untracked stays on the new list. """, r"""and one still untracked stays on the new list. Before a switch moves anything, the same reading is made of the thread's own commits on no `origin` branch, with the list already in force: `start` then refuses (`ignored_file`), keeps no journal, names the files and commits and says to ask the user about the files. A resumed switch that has moved nothing yet is asked again and, when refused, dropped as a replay that failed is. """)
sub(API, r"""it is refused once GitHub has the moved branch, and `offline_ok:true` skips GitHub when no push was tried. """, r"""it is refused once GitHub has the moved branch, and `offline_ok:true` skips GitHub when no push was tried. Neither `after` nor its staged parent holds a listed file whose contents and mode (or link), staged or on disk, are neither the new base's nor the old tip's nor `HEAD`'s; a listed file `HEAD` holds stays in them. Each such version is first copied to `<stateDir>/base-switches/copies/<thread>/<operation>/<member>/<path>` (folders 0700, files 0600, a link as a link; a staged version that differs from the disk as `<path>.staged`; a copy already there with other contents stays and the new one gets a numbered name), flushed before the ref and the `restoring` step are written, and its path in `after` holds `HEAD`'s version, or nothing. The answer of every restore (`aborted`, `contained`, and the refusal of a switch dropped with `replay_failed` or `ignored_file`) then has `copies: {folder, files}` beside `new_work`, the same on a repeat. A copy that cannot be written refuses with `copy_failed`, with no ref, step or file changed. Nothing ever deletes the copies, as nothing deletes the backup refs. """)
sub(API, r"""`not_pending`, `pending`, `pushed`, `ignored_file`. """, r"""`not_pending`, `pending`, `pushed`, `ignored_file`, `copy_failed`. """)
sub(API, r"""After a finished switch or such a round, `push` and `pr` are refused (`ok: false`, reason in `stderr`; `gh` is not run) when `HEAD` or, for `push`, a source the arguments name (every ref for `--mirror`) has a commit,""", r"""While a list is in force for the member, `push` is refused before git runs unless its arguments are only options among `-u`, `--set-upstream`, `-q`, `--quiet`, `-v`, `--verbose`, `--progress`, `-n`, `--dry-run` and `--porcelain`, the remote `origin` by that name, and exactly one refspec whose source is `HEAD` or the checkout's branch (short name), alone or with a non-empty destination and no `*`; the refusal names `wc.js git push -u origin HEAD:<branch>` and says another push needs the lead to post a `command` card. A source `HEAD` is also refused while a ref git would take it for (`refs/HEAD`, `refs/tags/HEAD`, `refs/heads/HEAD`, `refs/remotes/HEAD`) exists. After a finished switch or such a round, `push` and `pr` are refused (`ok: false`, reason in `stderr`; `gh` is not run) when `HEAD` has a commit,""")

LEAD = 'protocol/app/lead.md'
sub(LEAD, r"""Never publish such a file yourself. """, r"""Never publish such a file yourself. While files are protected, push only as `wc.js git push -u origin HEAD:<branch>` (add `--repo <alias>` with several repositories); any other push needs a `command` card for the user. A switch is refused before it starts when the thread's unpublished commits add such a file: ask the user about the named file before switching. When an abort, contained switch or failed replay lists files copied out of the checkout, tell the user which file is in which folder and never commit it. """)

GUIDE = 'docs/guide/threads.md'
sub(GUIDE, r"""Aborting puts the old branch and base back and keeps anything new in the backup. """, r"""Aborting puts the old branch and base back and keeps anything new in the backup. Private contents written at a protected file are not put in the backup: they are copied to a folder in Wheelchair's own state, and the lead tells you which file is where. """)
sub(GUIDE, r"""If one is meant to be shared, the lead posts a command for you to run;""", r"""A switch does not start while the thread's unpublished commits add such a file; the lead asks you about it. While a thread has such files, agents push only their own checkout's branch to `origin`; any other push is a command for you to run. If one is meant to be shared, the lead posts a command for you to run;""")

for later in ('R16-apply-tests.py', 'R16-apply-tests-2.py'):
    runpy.run_path(str(pathlib.Path(__file__).with_name(later)), init_globals={'sub': sub})
