#!/usr/bin/env python3
"""R18: Archive keeps protected files out of git. Run from the repository root.

The test changes are in R18-apply-tests.py, beside this file.
"""
import pathlib

EDITS = {}


def edit(file, old, new):
    EDITS.setdefault(file, []).append((old, new))


def append(file, text):
    EDITS.setdefault(file, []).append((None, text))


# ---- machine/lib/base-switch.js ----------------------------------------------------------
BS = 'machine/lib/base-switch.js'
edit(BS, "const { randomUUID } = require('node:crypto');", "const { createHash, randomUUID } = require('node:crypto');")
edit(BS, """    for (const { name, make } of items) {
      const folder""", """    for (const item of items) {
      const { name, make } = item;
      const folder""")
edit(BS, """      } finally { fs.rmSync(temp, { force: true }); }
      if (!fs.lstatSync(target).isSymbolicLink()) flush(target);""", """      } finally { fs.rmSync(temp, { force: true }); }
      item.target = target;
      if (!fs.lstatSync(target).isSymbolicLink()) flush(target);""")
edit(BS, """// The git directory of the checkout at `cwd`, where its own markers and index are.
""", """// Where Archive's copies of a thread's protected files are: one folder per checkout.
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
      const result = command('git', args, { cwd, maxBuffer: MANY, ...(env ? { env } : {}) });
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
    return { ok: false, reason: `a protected file could not be copied out of the checkout, so nothing was changed (${error.message.split('\\n')[0]})` };
  }
}

// The git directory of the checkout at `cwd`, where its own markers and index are.
""")
edit(BS, "bringRefusal, bringOptions };", "bringRefusal, bringOptions, keepFromArchive, archiveCopies };")

# ---- machine/service.js ------------------------------------------------------------------
SV = 'machine/service.js'
edit(SV, """  archiveCommit(worktree, message) {
    const added = command('git', ['-C', worktree, 'add', '-A']);
    if (!added.ok) return { ok: false, reason: added.stderr.trim() || 'git add failed' };
    const committed = command('git', ['-C', worktree, ...gitIdentityArgs(worktree), 'commit', '-m', message]);
    if (!committed.ok) return { ok: false, reason: committed.stderr.trim() || 'git commit failed' };
    const head = command('git', ['-C', worktree, 'rev-parse', 'HEAD']);
    return head.ok ? { ok: true, commit: head.stdout.trim() } : { ok: false, reason: head.stderr.trim() || 'git rev-parse failed' };
  }""", """  // Answers `{ok, commit}`, with no `commit` when the files kept out of git were the only change.
  archiveCommit(worktree, message, session) {
    const key = Object.entries(session?.repos || {}).find(([, member]) => path.resolve(member.worktree) === worktree)?.[0] || 'primary';
    const kept = require('./lib/base-switch').keepFromArchive(this, session?.thread_id, { key, cwd: worktree }, { command });
    if (!kept.ok) return { ok: false, reason: kept.reason, code: 'copy_failed' };
    this.archiveFault?.('copied');
    const added = command('git', ['-C', worktree, 'add', '-A']);
    if (!added.ok) return { ok: false, reason: added.stderr.trim() || 'git add failed' };
    if (kept.names.length) {
      const removed = command('git', ['-C', worktree, '--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--ignore-unmatch', '--', ...kept.names]);
      if (!removed.ok) return { ok: false, reason: removed.stderr.trim() || 'git rm failed' };
    }
    let commit;
    if (!kept.copied || this.mergeInProgress(worktree) || !command('git', ['-C', worktree, 'diff', '--cached', '--quiet']).ok) {
      const committed = command('git', ['-C', worktree, ...gitIdentityArgs(worktree), 'commit', '-m', message]);
      if (!committed.ok) return { ok: false, reason: committed.stderr.trim() || 'git commit failed' };
      const head = command('git', ['-C', worktree, 'rev-parse', 'HEAD']);
      if (!head.ok) return { ok: false, reason: head.stderr.trim() || 'git rev-parse failed' };
      commit = head.stdout.trim();
    }
    this.archiveFault?.('committed');
    kept.remove();
    this.archiveFault?.('removed');
    return { ok: true, commit };
  }""")
edit(SV, """          const result = this.archiveCommit(worktree, 'WIP: archived (mid-merge)');
          if (!result.ok) { return { gone: false, reason: await keep(worktree, result.reason, 'commit_failed'), alreadyKept: true }; }
          committed.push({ worktree, commit: result.commit });""", """          const result = this.archiveCommit(worktree, 'WIP: archived (mid-merge)', session);
          if (!result.ok) { return { gone: false, reason: await keep(worktree, result.reason, result.code || 'commit_failed'), alreadyKept: true }; }
          committed.push({ worktree, commit: result.commit });""")
edit(SV, """            const result = this.archiveCommit(worktree, 'WIP: archived');
            if (!result.ok) { return { gone: false, reason: await keep(worktree, result.reason, 'commit_failed'), alreadyKept: true }; }
            committed.push({ worktree, commit: result.commit });
            await after?.(worktree, { commit: result.commit });""", """            const result = this.archiveCommit(worktree, 'WIP: archived', session);
            if (!result.ok) { return { gone: false, reason: await keep(worktree, result.reason, result.code || 'commit_failed'), alreadyKept: true }; }
            if (result.commit) {
              committed.push({ worktree, commit: result.commit });
              await after?.(worktree, { commit: result.commit });
            }""")
edit(SV, """    return { stopped, committed, removed, kept, kept_uploads, uploads_removed, ...""", """    const copies = require('./lib/base-switch').archiveCopies(this, threadId);
    return { stopped, committed, removed, kept, kept_uploads, uploads_removed, ...(copies.length ? { copies } : {}), ...""")

# ---- machine/lib/archive-confirmed.js ----------------------------------------------------
MA = 'machine/lib/archive-confirmed.js'
edit(MA, """      kept_files: record.kept_files, worktrees: record.worktrees,
    };""", """      kept_files: record.kept_files, worktrees: record.worktrees,
      ...(record.copies ? { copies: record.copies } : {}),
    };""")
edit(MA, """    // The manifest is the cumulative truth: a commit made before""", """    // Its own field, since an attention or pending item would keep the Archive from completing.
    const copies = require('./base-switch').archiveCopies(service, id);
    if (copies.length) record.copies = copies;
    // The manifest is the cumulative truth: a commit made before""")

# ---- viewer/app/archive-confirmed.js -----------------------------------------------------
VA = 'viewer/app/archive-confirmed.js'
edit(VA, """function publicStatus(thread) {
  const op = operationOf(thread);
  if (!op) return null;
  const pending = op.complete ? [] : clip(op.pending);
  const attention = op.complete ? [] : clip(op.attention);
  return {""", """// The private copies a machine's Archive made instead of committing files, from its receipt.
const copyList = (copies) => (Array.isArray(copies) ? copies : [])
  .filter((entry) => typeof entry?.folder === 'string' && strings(entry.files))
  .map((entry) => ({ folder: entry.folder, files: [...entry.files] }));

// The names that fit in `limit` characters, then how many more.
function namesWithin(files, limit) {
  let count = 0;
  const text = () => `${files.slice(0, count).join(', ')}${count < files.length ? ` and ${files.length - count} more` : ''}`;
  for (count = files.length; count > 0; count--) if (text().length <= limit) return text();
  return `${files.length} file${files.length === 1 ? '' : 's'}`;
}

const COPIES_TEXT = 'Private copies outside git, not saved on the branch: ';
function copyItems(copies) {
  const list = copyList(copies);
  const shown = list.length > MAX_LIST ? list.slice(0, MAX_LIST - 1) : list;
  const items = shown.map(({ folder, files }) => ({ code: 'private_copies', message: `${COPIES_TEXT}${namesWithin(files, MAX_TEXT - COPIES_TEXT.length - 1)}.`, location: folder }));
  if (shown.length < list.length) items.push({ code: 'private_copies', message: `Private copies from ${list.length - shown.length} more checkouts are in other folders beside these.`, location: path.dirname(list[0].folder) });
  return clip(items);
}

// What a lead of a reopened thread is told about them.
function copiesContext(thread) {
  const list = copyList(thread.archive?.copies);
  return list.length ? { archived_private_copies: {
    note: 'Archive did not commit these private files. It copied them outside git, on the machine that archived the thread, and nothing was put back in the checkout. Tell the user the files and their folder. Never commit them.',
    checkouts: list.map(({ folder, files }) => ({ folder, files: namesWithin(files, 2000) })),
  } } : {};
}

function publicStatus(thread) {
  const op = operationOf(thread);
  if (!op) {
    // A legacy Archive has no operation; its copies are still shown.
    const items = thread?.archived ? copyItems(thread.archive?.copies) : [];
    return items.length ? { phase: 'complete', revision: 0, last_confirmed: thread.archived_at || null, pending: [], attention: items } : null;
  }
  const pending = op.complete ? [] : clip(op.pending);
  const open = op.complete ? [] : clip(op.attention);
  // The copies join a finished Archive, or a list that already needs attention: they change no phase.
  const attention = op.complete || open.length ? [...open, ...copyItems(op.copies)] : open;
  return {""")
edit(VA, "    phase: op.complete ? 'complete' : attention.length ? 'attention' : 'pending',", "    phase: op.complete ? 'complete' : open.length ? 'attention' : 'pending',")
edit(VA, """    op.worktrees = receipt.worktrees;
""", """    op.worktrees = receipt.worktrees;
    // Absent from an older machine's receipt.
    if (receipt.copies) op.copies = copyList(receipt.copies);
""")
edit(VA, """kept_uploads: op.kept_files, stopped_sessions: op.stopped_sessions };""", """kept_uploads: op.kept_files, stopped_sessions: op.stopped_sessions, ...(op.copies?.length ? { copies: op.copies } : {}) };""")
edit(VA, """  PROTOCOL, advance, checkoutState, closed, closedNow, confirm,""", """  PROTOCOL, advance, checkoutState, closed, closedNow, confirm, copiesContext,""")

# ---- viewer/app/threads.js ---------------------------------------------------------------
edit('viewer/app/threads.js', """    ...require('./base-switch.js').contextField(thread),
""", """    ...require('./base-switch.js').contextField(thread),
    ...require('./archive-confirmed.js').copiesContext(thread),
""")

# ---- Text --------------------------------------------------------------------------------
LEAD = 'protocol/app/lead.md'
edit(LEAD, """used by agents and project disconnect still applies its cleanup refusal rules. Archive
and its cleanup are the app's responsibility.
""", """used by agents and project disconnect still applies its cleanup refusal rules. Archive
and its cleanup are the app's responsibility.

Archive does not commit a file that is protected after a change of base: it copies it to a
private folder outside git. A reopened thread does not get it back by itself: tell the user
which file is in which folder, and never commit it.
""")
edit(LEAD, "tell the user which file is in which folder and never commit it. If it is meant to be shared,", "tell the user which file is in which folder and never commit it. Archive likewise copies a protected file out of git instead of committing it, and a reopened thread does not get it back by itself. If it is meant to be shared,")

edit('docs/guide/threads.md', "The app can commit ordinary local changes before removing a clean checkout.", "The app can commit ordinary local changes before removing a clean checkout. A file protected after a change of base is not committed: it is copied to a private folder in Wheelchair's own state, and the archived thread names the file and the folder. Reopening the thread does not put it back by itself.")

API = 'machine/API.md'
edit(API, "an unconfirmed or still-starting pane yields `pending: true` until stopped or unable to launch. |", "an unconfirmed or still-starting pane yields `pending: true` until stopped or unable to launch. A file protected after a change of base is not committed: it is copied to a private folder outside git, and `copies: [{folder, files}]`, one entry per checkout and present only when there are some, names them. A reopened thread does not get them back by itself. |")
edit(API, "worktrees: [{worktree, removed, commit?, reason?}]}`: `202` while incomplete", "worktrees: [{worktree, removed, commit?, reason?}], copies?: [{folder, files}]}` (`copies` names the protected files copied outside git instead of committed, as for `POST /v1/archive`; a reopened thread does not get them back by itself): `202` while incomplete")

# ---- Tests -------------------------------------------------------------------------------
exec(pathlib.Path(__file__).with_name('R18-apply-tests.py').read_text())

pending = {}
for file, changes in EDITS.items():
    path = pathlib.Path(file)
    body = path.read_text()
    for old, new in changes:
        if old is None:
            body += new
            continue
        count = body.count(old)
        assert count == 1, f'{file}: {count} matches for {old[:80]!r}'
        body = body.replace(old, new)
    pending[path] = body
for path, body in pending.items():
    path.write_text(body)
print(f'applied {len(pending)} files')
