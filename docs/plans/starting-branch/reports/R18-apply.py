#!/usr/bin/env python3
"""R18: Archive keeps protected files out of git. Run from the repository root."""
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
text = None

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
BT = 'machine/test/base-switch.test.js'
# The R17 tests need a commit that holds a private file, as an Archive made it before this change.
edit(BT, """async function archive(f, session, worktree, branch) {
  const archived = await f.m.teardownWorktrees([{ ...session, created_worktree: true }]);
  assert.deepEqual(archived.removed, [worktree], JSON.stringify(archived));
  run(f.repo, 'worktree', 'add', '-q', worktree, branch);""", """// Such commits stay in local repositories: an earlier Archive committed everything.
async function archive(f, session, worktree, branch) {
  run(worktree, 'add', '-A');
  run(worktree, 'commit', '-q', '-m', 'WIP: archived');
  run(f.repo, 'worktree', 'remove', worktree);
  run(f.repo, 'worktree', 'add', '-q', worktree, branch);""")
append(BT, r"""
// Archive with a list in force.
const teardown = (f, ...sessions) => f.m.teardownWorktrees((sessions.length ? sessions : [f.lead]).map(s => ({ ...s, created_worktree: true })));
const archiveCopies = f => baseSwitch.archiveCopies(f.m, ID);
const copyOf = (entry, name) => fs.readFileSync(path.join(entry.folder, name), 'utf8');
const inRefs = (dir, text) => run(dir, 'log', '--all', '--format=%h', `-S${text}`);
const filesOf = (f, from, to) => run(f.repo, 'diff', '--name-only', from, to).split('\n').filter(Boolean);
// A thread that moved to main with `.env` on disk, which only dev ignores.
async function movedWithEnv() {
  const f = fixture(); ignoring(f);
  write(f.worktree, { '.env': 'secret\n' });
  assert.equal((await f.call('start')).outcome, 'moved');
  return f;
}
const quiet = f => { f.m.tmux = () => ({ ok: true }); return f; };

test('Archive copies a protected file out of git, and no way of bringing its commit over sends it', async () => {
  const f = quiet(await movedWithEnv());
  write(f.worktree, { 'work.txt': 'unfinished\n' });
  const tip = f.head();
  const answer = await f.m.archive(ID);
  const wip = run(f.repo, 'rev-parse', BRANCH);
  assert.deepEqual(filesOf(f, tip, wip), ['work.txt']);
  assert.equal(fs.existsSync(f.worktree), false);
  assert.deepEqual(answer.copies.map(entry => entry.files), [['.env']]);
  const [entry] = answer.copies;
  assert.ok(entry.folder.startsWith(path.join(f.stateDir, 'base-switches', 'copies', ID, 'archive') + path.sep), entry.folder);
  assert.equal(copyOf(entry, '.env'), 'secret\n');
  assert.equal(modeOf(path.join(entry.folder, '.env')), 0o600);
  assert.equal(modeOf(entry.folder), 0o700);
  for (const way of ['cherry-pick', 'merge', 'squash']) {
    const dir = path.join(path.dirname(f.repo), way), branch = `other-${way}`;
    run(f.repo, 'worktree', 'add', '-q', '--no-track', '-b', branch, dir, 'origin/main');
    if (way === 'squash') { run(dir, 'merge', '-q', '--squash', wip); run(dir, 'commit', '-q', '-m', 'Squash'); }
    else run(dir, way, ...(way === 'merge' ? ['--no-edit', '--no-ff'] : []), wip);
    run(dir, 'push', '-q', 'origin', branch);
    assert.equal(run(f.bare, 'show', `${branch}:work.txt`), 'unfinished', way);
  }
  assert.equal(inRefs(f.repo, 'secret'), '');
  assert.equal(inRefs(f.bare, 'secret'), '');
});

test('Archive keeps protected files out of git after a new round, in a worker checkout and in one repository of several', async () => {
  const round = fixture(); ignoring(round);
  write(round.worktree, { '.env': 'secret\n' });
  await newRound(round, { bases: { primary: 'main' } });
  write(round.worktree, { 'work.txt': 'work\n' });
  const tip = round.head();
  const archived = await teardown(round);
  assert.deepEqual(filesOf(round, tip, archived.committed[0].commit), ['work.txt']);
  assert.deepEqual(archiveCopies(round).map(entry => entry.files), [['.env']]);

  const f = await movedWithEnv();
  const w = workerCheckout(f);
  write(w.worktree, { '.env': 'worker secret\n', 'w.txt': 'w\n' });
  const from = f.head();
  const worker = await teardown(f, w.session);
  assert.deepEqual(filesOf(f, from, worker.committed[0].commit), ['w.txt']);
  assert.deepEqual(archiveCopies(f).map(entry => copyOf(entry, '.env')), ['worker secret\n']);

  const { f: multi, second } = twoMembers();
  ignoring(multi);
  write(multi.worktree, { '.env': 'secret\n' });
  assert.equal((await multi.call('start', { alias: 'a', project: 'multi:group' })).outcome, 'moved');
  write(multi.worktree, { 'a-work.txt': 'a\n' });
  write(second.worktree, { '.env': 'not protected\n' });
  const heads = [multi.head(), run(second.worktree, 'rev-parse', 'HEAD')];
  const both = await teardown(multi);
  assert.deepEqual(both.removed, [multi.worktree, second.worktree]);
  assert.deepEqual(filesOf(multi, heads[0], both.committed[0].commit), ['a-work.txt']);
  assert.equal(run(second.repo, 'diff', '--name-only', heads[1], both.committed[1].commit), '.env');
  assert.deepEqual(archiveCopies(multi).map(entry => entry.files), [['.env']]);
});

test("Archive keeps both copies of the same path in the lead's and a worker's checkout", async () => {
  const f = await movedWithEnv();
  const w = workerCheckout(f);
  write(w.worktree, { '.env': 'worker secret\n' });
  await teardown(f, f.lead, w.session);
  assert.deepEqual(archiveCopies(f).map(entry => copyOf(entry, '.env')).sort(), ['secret\n', 'worker secret\n']);
});

test('Archive copies a staged version that differs, a link and a file in a protected folder', async () => {
  const f = fixture(); ignoring(f);
  write(f.worktree, { '.env': 'secret\n', 'out/x': 'built\n' });
  fs.symlinkSync('/nonexistent/private-target', path.join(f.worktree, 'a.log'));
  assert.equal((await f.call('start')).outcome, 'moved');
  write(f.worktree, { '.env': 'staged\n', 'out/later': 'later\n' });
  run(f.worktree, 'add', '.env');
  write(f.worktree, { '.env': 'disk\n' });
  const tip = f.head();
  const archived = await teardown(f);
  assert.deepEqual(archived.removed, [f.worktree], JSON.stringify(archived));
  assert.equal(run(f.repo, 'rev-parse', BRANCH), tip);
  const [entry] = archiveCopies(f);
  assert.deepEqual(entry.files, ['.env', '.env.staged', 'a.log', 'out/later', 'out/x']);
  assert.equal(copyOf(entry, '.env'), 'disk\n');
  assert.equal(copyOf(entry, '.env.staged'), 'staged\n');
  assert.equal(fs.readlinkSync(path.join(entry.folder, 'a.log')), '/nonexistent/private-target');
});

test('Archive mid-merge commits a protected file that equals a side and copies one that does not', async () => {
  const f = await movedWithEnv();
  fs.rmSync(path.join(f.worktree, '.env'));
  f.elsewhere('main', { '.env': 'theirs\n', 'out/side': 'theirs\n' }, 'main adds both');
  run(f.worktree, 'fetch', '-q', 'origin');
  run(f.worktree, 'merge', '-q', '--no-commit', '--no-ff', 'origin/main');
  write(f.worktree, { 'out/side': 'private\n', 'out/mine': 'private mine\n' });
  const archived = await teardown(f);
  assert.deepEqual(archived.removed, [f.worktree], JSON.stringify(archived));
  const { commit: wip } = archived.committed[0];
  assert.equal(run(f.repo, 'rev-list', '--parents', '-n', '1', wip).split(' ').length, 3);
  assert.equal(run(f.repo, 'show', `${wip}:.env`), 'theirs');
  assert.deepEqual(run(f.repo, 'ls-tree', '-r', '--name-only', wip, '--', 'out').split('\n').filter(Boolean), []);
  assert.deepEqual(archiveCopies(f).map(entry => entry.files), [['out/mine', 'out/side']]);
  assert.equal(inRefs(f.repo, 'private'), '');
});

test('Archive makes no commit when protected files are the only change', async () => {
  const f = await movedWithEnv();
  const tip = f.head();
  const archived = await teardown(f);
  assert.deepEqual([archived.committed, archived.removed, archived.kept], [[], [f.worktree], []]);
  assert.equal(run(f.repo, 'rev-parse', BRANCH), tip);
  assert.deepEqual(archiveCopies(f).map(entry => entry.files), [['.env']]);
});

test('a copy Archive cannot write keeps the checkout as it was, and the next try succeeds', async () => {
  const f = await movedWithEnv();
  write(f.worktree, { 'work.txt': 'work\n' });
  run(f.worktree, 'add', '.env');
  const blocked = path.join(f.stateDir, 'base-switches', 'copies');
  fs.writeFileSync(blocked, '');
  const before = stateOf(f.worktree);
  const failed = await teardown(f);
  assert.deepEqual([failed.committed, failed.removed], [[], []]);
  assert.match(failed.kept[0].reason, /a protected file could not be copied out of the checkout, so nothing was changed \(.+\)/);
  assert.deepEqual(stateOf(f.worktree), before);
  assert.equal(disk(f, '.env'), 'secret\n');
  fs.rmSync(blocked);
  assert.deepEqual((await teardown(f)).removed, [f.worktree]);
  assert.deepEqual(archiveCopies(f).map(entry => entry.files), [['.env']]);
});

test('an Archive stopped at any point and repeated ends the same', async () => {
  for (const step of ['copied', 'committed', 'removed']) {
    const f = await movedWithEnv();
    write(f.worktree, { 'work.txt': 'work\n' });
    const tip = f.head();
    f.m.archiveFault = at => { if (at === step) throw new Error('stopped'); };
    await assert.rejects(teardown(f), /stopped/, step);
    delete f.m.archiveFault;
    assert.equal(fs.existsSync(f.worktree), true, step);
    assert.deepEqual((await teardown(f)).removed, [f.worktree], step);
    assert.equal(run(f.repo, 'rev-list', '--count', `${tip}..${BRANCH}`), '1', step);
    assert.deepEqual(filesOf(f, tip, BRANCH), ['work.txt'], step);
    assert.deepEqual(archiveCopies(f).map(entry => entry.files), [['.env']], step);
    // Reported also once the checkout is gone.
    await teardown(f);
    assert.deepEqual(archiveCopies(f).map(entry => entry.files), [['.env']], step);
  }
});

test('a protected file changed while Archive is stopped keeps both versions and is not removed uncopied', async () => {
  const f = await movedWithEnv();
  f.m.archiveFault = at => { if (at === 'copied') throw new Error('stopped'); };
  await assert.rejects(teardown(f), /stopped/);
  write(f.worktree, { '.env': 'changed\n' });
  f.m.archiveFault = at => { if (at === 'committed') write(f.worktree, { '.env': 'changed again\n' }); };
  const kept = await teardown(f);
  assert.equal(kept.kept[0]?.reason, 'worktree has uncommitted changes', JSON.stringify(kept));
  assert.equal(disk(f, '.env'), 'changed again\n');
  delete f.m.archiveFault;
  assert.deepEqual((await teardown(f)).removed, [f.worktree]);
  const [entry] = archiveCopies(f);
  assert.deepEqual(entry.files.map(name => copyOf(entry, name)), ['secret\n', 'changed\n', 'changed again\n']);
});

test('a thread that never moved is archived as before, with no copies and no new field', async () => {
  const f = quiet(fixture()); ignoring(f);
  write(f.worktree, { ...IGNORED, 'work.txt': 'work\n', 'new/untracked': 'new\n' });
  const tip = f.head();
  const answer = await f.m.archive(ID);
  assert.deepEqual(Object.keys(answer).sort(), ['committed', 'kept', 'kept_uploads', 'removed', 'stopped', 'uploads_removed']);
  assert.deepEqual(filesOf(f, tip, BRANCH), ['new/untracked', 'work.txt']);
  assert.equal(fs.existsSync(f.worktree), false);
  assert.equal(fs.existsSync(path.join(f.stateDir, 'base-switches', 'copies')), false);
});

test('a confirmed Archive completes with the copies in a field of their own', async () => {
  for (const moved of [true, false]) {
    const f = quiet(moved ? await movedWithEnv() : fixture());
    f.m.archiveConfirmed.finalTranscript = async () => ({ state: 'none' });
    const step = name => f.m.archiveConfirmed.request({ thread_id: ID, operation_id: 'op-1', incarnation: 'inc-1', step: name });
    await step('stop');
    const done = await step('preserve');
    assert.equal(done.complete, true, JSON.stringify(done));
    assert.deepEqual([done.pending, done.attention], [[], []]);
    assert.equal('copies' in done, moved);
    if (moved) assert.deepEqual(done.copies.map(entry => entry.files), [['.env']]);
  }
});
""")

VT = 'viewer/test/app-archive-confirmed.test.js'
append(VT, r"""
test('private copies are saved with the finished Archive, shown with their folder and named to a reopened lead', async (t) => {
  const f = await fixture(t);
  const folder = '/state/base-switches/copies/arch-t1/archive/wc-arch-lead-0123456789ab';
  const files = ['.env', ...Array.from({ length: 60 }, (_, n) => `out/private-${n}.log`)];
  f.machine.archiveConfirmed.override = (input) => ({ status: 200, body: {
    protocol: 1, thread_id: ID, operation_id: input.operation_id, incarnation: input.incarnation, revision: input.step === 'preserve' ? 2 : 1,
    legacy_drained: true, stopped: true, complete: input.step === 'preserve', pending: [], attention: [], stopped_sessions: ['wc-arch-lead'],
    kept_files: [], worktrees: [], ...(input.step === 'preserve' ? { copies: [{ folder, files }] } : {}),
  } });
  assert.equal((await f.confirm()).status, 202);
  for (let i = 0; i < 10 && !(await f.thread())._archive_operation.complete; i++) await archive.advance(f.hub, ID, { force: true });
  const saved = await f.thread();
  assert.equal(saved._archive_operation.complete, true);
  assert.deepEqual(saved.archive.copies, [{ folder, files }]);
  const status = archive.publicStatus(saved);
  assert.equal(status.phase, 'complete');
  assert.equal(status.attention.length, 1);
  const [shown] = status.attention;
  assert.equal(shown.location, folder);
  assert.ok(shown.message.length <= 300, shown.message);
  assert.match(shown.message, /^Private copies outside git, not saved on the branch: \.env, out\/private-0\.log, .* and \d+ more\.$/);
  const named = shown.message.split(': ')[1].split(', ').length;
  assert.equal(named + Number(/ and (\d+) more/.exec(shown.message)[1]), files.length);
  // A legacy Archive keeps them on the thread only.
  assert.deepEqual(archive.publicStatus({ archived: true, archive: { copies: [{ folder, files: ['.env'] }] } }).attention.map(item => item.location), [folder]);
  assert.equal(archive.publicStatus({ archived: false, archive: { copies: [{ folder, files: ['.env'] }] } }), null);

  await f.hub.updateThread(ID, (thread) => { archive.reopen(thread); thread.archived = false; delete thread.archived_at; });
  const reopened = await f.thread();
  assert.equal(reopened.archived, false);
  const context = require('../app/threads.js').buildRestartContext(reopened);
  const told = JSON.parse(context.slice(context.indexOf('\n') + 1)).archived_private_copies;
  assert.equal(told.checkouts[0].folder, folder);
  assert.match(told.checkouts[0].files, /^\.env, out\/private-0\.log, /);
  assert.match(told.note, /nothing was put back in the checkout\. Tell the user the files and their folder\. Never commit them\./);
});
""")

append('viewer/test/protocol-rules.test.js', r"""
test('the Archive rules say protected files are copied out of git and not put back', () => {
  const text = file => require('node:fs').readFileSync(require('node:path').join(__dirname, '../..', file), 'utf8').replace(/\s+/g, ' ');
  const lead = text('protocol/app/lead.md');
  for (const part of ['Archive does not commit a file that is protected after a change of base: it copies it to a private folder outside git.',
    'A reopened thread does not get it back by itself: tell the user which file is in which folder, and never commit it.',
    'Archive likewise copies a protected file out of git instead of committing it']) assert.ok(lead.includes(part), part);
  const api = text('machine/API.md');
  for (const part of ['`copies: [{folder, files}]`, one entry per checkout', '`copies` names the protected files copied outside git instead of committed']) assert.ok(api.includes(part), part);
  assert.ok(text('docs/guide/threads.md').includes("A file protected after a change of base is not committed: it is copied to a private folder in Wheelchair's own state"));
});
""")

append('viewer/test/app-archive-handoff.spec.js', r"""
test('a finished Archive shows the private copies and their folder', async ({ page }) => {
  const ctx = await startWorld({ allowReset: true });
  try {
    await signIn(page, ctx);
    const made = await ctx.make({ cli: 'claude', title: 'Private copies' });
    const folder = '/state/base-switches/copies/abc/archive/wc-abc-lead-0123456789ab';
    const status = require('../app/archive-confirmed').publicStatus({ archived: true, archived_at: '2030-01-01T00:00:00Z', archive: { copies: [{ folder, files: ['.env'] }] } });
    await archiveFixture(page, made.id, { fields: { archived: true, archived_at: '2030-01-01T00:00:00Z', archive_status: status } });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const box = page.locator('#chat .archive-status.complete');
    await expect(box).toContainText('Private copies outside git, not saved on the branch: .env.');
    await expect(box.locator('.archive-reasons code')).toHaveText(folder);
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  }
});
""")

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
