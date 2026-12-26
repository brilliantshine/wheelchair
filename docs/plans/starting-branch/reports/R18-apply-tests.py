"""R18 test changes. Loaded by R18-apply.py, which provides `edit` and `append`."""

BT = 'machine/test/base-switch.test.js'
# Some tests need a commit that holds a private file, as an Archive made it before this change.
edit(BT, """async function archive(f, session, worktree, branch) {
  const archived = await f.m.teardownWorktrees([{ ...session, created_worktree: true }]);
  assert.deepEqual(archived.removed, [worktree], JSON.stringify(archived));
  run(f.repo, 'worktree', 'add', '-q', worktree, branch);""", """// Such commits stay in local repositories: an earlier Archive committed everything.
async function archive(f, session, worktree, branch) {
  run(worktree, 'add', '-A');
  run(worktree, 'commit', '-q', '-m', 'WIP: archived');
  run(f.repo, 'worktree', 'remove', worktree);
  run(f.repo, 'worktree', 'add', '-q', worktree, branch);""")
edit(BT, """  const archived = await f.m.teardownWorktrees([{ ...f.lead, created_worktree: true }]);
  assert.deepEqual(archived.removed, [f.worktree], JSON.stringify(archived));
  run(f.repo, 'worktree', 'add', '-q', f.worktree, NEXT);
  assert.equal(run(f.worktree, 'log', '-1', '--format=%s'), 'WIP: archived');
  const result""", """  await archive(f, f.lead, f.worktree, NEXT);
  const result""")
edit(BT, """  write(f.worktree, { 'conf/local.log': PRIVATE });
  const archived = await f.m.teardownWorktrees([{ ...f.lead, created_worktree: true }]);
  assert.deepEqual(archived.removed, [f.worktree], JSON.stringify(archived));
  run(f.repo, 'worktree', 'add', '-q', f.worktree, NEXT);
  assert.equal(run(f.worktree, 'log', '-1', '--format=%s'), 'WIP: archived');
""", """  write(f.worktree, { 'conf/local.log': PRIVATE });
  await archive(f, f.lead, f.worktree, NEXT);
""")
edit(BT, """      await f.m.teardownWorktrees([{ ...f.lead, created_worktree: true }]);
      run(f.repo, 'worktree', 'add', '-q', f.worktree, BRANCH);
      assert.equal(run(f.worktree, 'log', '-1', '--format=%s'), 'WIP: archived');
""", """      await archive(f, f.lead, f.worktree, BRANCH);
""")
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
const quiet = f => { f.m.tmux = () => ({ ok: true }); f.lead.created_worktree = true; return f; };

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
  const f = fixture(); ignoring(f);
  write(f.worktree, { '.env': 'secret\n', 'out/x': 'built\n' });
  assert.equal((await f.call('start')).outcome, 'moved');
  for (const name of ['.env', 'out']) fs.rmSync(path.join(f.worktree, name), { recursive: true });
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

append('viewer/test/app-archive-confirmed.test.js', r"""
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
