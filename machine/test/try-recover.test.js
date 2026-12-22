'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { TryService, wayPaths } = require('../lib/try');
const { noWsl, service, copyTemplateRepo, tryFixture } = require('./helpers/try-fixture');

test('unexpected status exposes the current HEAD', async () => {
  const f = await tryFixture(); const record = await f.instance.read(f.repo);
  record.identity = await f.instance.identity(f.repo);
  record.pending = { op: 'try', thread_id: f.request.thread_id, from: { branch: 'refs/heads/elsewhere', sha: 'a' }, to: { branch: null, sha: 'b' } };
  await f.instance.write(f.repo, record);
  const status = await f.instance.handle({ ...f.request, action: 'status' });
  assert.equal(status.state, 'unexpected');
  assert.deepEqual(status.head, { branch: 'main', sha: f.git('rev-parse', 'HEAD') });
});

test('runSwitch journals process identity, signal exit and unlink warning', async () => {
  const f = await tryFixture(); const record = await f.instance.read(f.repo);
  record.pending = { op: 'try' }; const writes = []; const write = f.instance.write.bind(f.instance);
  f.instance.write = async (folder, value) => { writes.push(JSON.parse(JSON.stringify(value))); await write(folder, value); };
  f.instance.runGit = async (folder, args, timeout, onSpawn) => { onSpawn(process.pid); return { code: null, signal: 'SIGTERM', stderr: Buffer.from("warning: unable to unlink 'x'\n") }; };
  const result = await f.instance.runSwitch(f.repo, record, ['--detach', 'HEAD']);
  assert.equal(result.exit, 'killed'); assert.ok(writes.some(w => w.pending.pgid === process.pid && w.pending.pgid_start));
  assert.equal(record.pending.exit, 'killed'); assert.equal(record.pending.unlink_warning, true); assert.equal(record.pending.pgid, undefined);
});
test('active Try backs up changes before updating', async () => {
  const fs = require('node:fs/promises'), path = require('node:path'); const f = await tryFixture({ withAgent: true });
  await f.instance.handle(f.request); await f.done();
  await fs.writeFile(path.join(f.agent, 'new'), 'new'); f.agentGit('add', 'new'); f.agentGit('commit', '-m', 'new');
  await fs.writeFile(path.join(f.repo, 'file'), 'local'); await f.instance.handle(f.request); const result = await f.done();
  assert.equal(result.last.outcome, 'success'); assert.equal(f.git('show', `${result.last.backed_up.ref}:file`), 'local');
});
test('backup HEAD guard refuses a moved copy without clearing', async () => {
  const fs = require('node:fs/promises'), path = require('node:path'); const f = await tryFixture();
  await f.instance.handle(f.request); await f.done(); const record = await f.instance.read(f.repo);
  await fs.writeFile(path.join(f.repo, 'file'), 'local'); const wrong = { branch: null, sha: 'wrong' };
  const result = await f.instance.backupAndClear(f.repo, record, f.request.thread_id, new Set(), 'test', wrong);
  assert.equal(result.reason, 'Your copy moved while backing up files.'); assert.equal(await fs.readFile(path.join(f.repo, 'file'), 'utf8'), 'local');
});
test('Back preflight distinguishes branch timeout from absence', async () => {
  const f = await tryFixture(); await f.instance.handle(f.request); const trial = await f.done(); const git = f.instance.git.bind(f.instance);
  f.instance.git = (folder, args, timeout) => args[0] === 'show-ref' ? Promise.resolve({ status: 1, error: new Error('timeout') }) : git(folder, args, timeout);
  const reply = await f.instance.handle({ ...f.request, action: 'back', version: trial.version }); assert.equal(reply.reason, 'Git could not check your earlier branch.');
});

test('backup journals and retires clearing around restore and rm', async () => {
  const fs = require('node:fs/promises'), path = require('node:path'); const f = await tryFixture();
  await f.instance.handle(f.request); const trial = await f.done();
  await fs.writeFile(path.join(f.repo, 'file'), 'changed'); await fs.writeFile(path.join(f.repo, 'added'), 'added'); f.git('add', 'added');
  const writes = []; const write = f.instance.write.bind(f.instance);
  f.instance.write = async (folder, record) => { writes.push(JSON.parse(JSON.stringify(record))); await write(folder, record); };
  await f.instance.handle({ ...f.request, action: 'back', version: trial.version }); assert.equal((await f.done()).last.outcome, 'success');
  assert.ok(writes.filter(w => w.clearing?.pgid && w.clearing.pgid_start).length >= 2); assert.equal((await f.instance.read(f.repo)).clearing, null);
});
test('Back preserves half state if its branch disappears after detach', async () => {
  const f = await tryFixture(); await f.instance.handle(f.request); const trial = await f.done();
  const runSwitch = f.instance.runSwitch.bind(f.instance); let legs = 0;
  f.instance.runSwitch = async (...args) => { const result = await runSwitch(...args); if (++legs === 1) f.git('branch', '-D', 'main'); return result; };
  await f.instance.handle({ ...f.request, action: 'back', version: trial.version }); const status = await f.done();
  assert.equal(status.state, 'half'); assert.equal(status.unrecoverable, true); assert.equal(status.last.reason, 'Your earlier branch no longer exists.');
  const record = await f.instance.read(f.repo); assert.ok(record.active.return_ref); assert.equal(legs, 1);
});
test('Back keeps pending when branch attach does not move', async () => {
  const f = await tryFixture(); await f.instance.handle(f.request); const trial = await f.done();
  const runSwitch = f.instance.runSwitch.bind(f.instance); let legs = 0;
  f.instance.runSwitch = async (...args) => { if (++legs === 1) return runSwitch(...args); return { exit: 1, unlinkWarning: false, result: { stderr: Buffer.from('fatal: attach failed') } }; };
  await f.instance.handle({ ...f.request, action: 'back', version: trial.version }); const result = await f.done();
  assert.equal(result.state, 'half'); assert.match(result.last.reason, /attach failed/); const record = await f.instance.read(f.repo); assert.ok(record.pending); assert.ok(record.active.return_ref);
});
test('same HEAD Try updates state without a pending write', async () => {
  const f = await tryFixture(); f.git('switch', '--detach'); const head = await f.instance.head(f.repo), record = await f.instance.read(f.repo);
  const writes = []; const write = f.instance.write.bind(f.instance); f.instance.write = async (folder, value) => { writes.push(JSON.parse(JSON.stringify(value))); await write(folder, value); };
  await f.instance.performTry(f.request, f.repo, record, head, head.sha);
  assert.equal(writes.length, 1); assert.equal(writes[0].pending, null); assert.equal(writes[0].last.outcome, 'success');
});
test('backup refuses unsafe directory entries before pinning', async () => {
  const fs = require('node:fs/promises'), path = require('node:path'); const f = await tryFixture(); await f.instance.handle(f.request); await f.done();
  const record = await f.instance.read(f.repo), head = await f.instance.head(f.repo); await fs.mkdir(path.join(f.repo, 'unsafe'));
  f.instance.scan = async () => [{ path: 'unsafe', untracked: true }];
  const result = await f.instance.backupAndClear(f.repo, record, f.request.thread_id, new Set(), 'test', head);
  assert.equal(result.reason, "These changes can't be backed up safely"); assert.equal(record.kept.length, 0); await fs.access(path.join(f.repo, 'unsafe'));
});

test('backup refuses an unmerged index and a symlink parent', async () => {
  const fs = require('node:fs/promises'), path = require('node:path'); const f = await tryFixture(); await f.instance.handle(f.request); await f.done();
  const record = await f.instance.read(f.repo), head = await f.instance.head(f.repo), scan = f.instance.scan.bind(f.instance), git = f.instance.git.bind(f.instance);
  f.instance.scan = async () => [{ kind: 'u', path: 'file', untracked: false }];
  assert.equal((await f.instance.backupAndClear(f.repo, record, f.request.thread_id, new Set(), 'test', head)).reason, "These changes can't be backed up safely");
  await fs.symlink(f.root, path.join(f.repo, 'parent')); f.instance.scan = async () => [{ path: 'parent/file', untracked: false }];
  assert.equal((await f.instance.backupAndClear(f.repo, record, f.request.thread_id, new Set(), 'test', head)).reason, "These changes can't be backed up safely");
  f.instance.scan = scan; f.instance.git = git; assert.equal(record.kept.length, 0);
});
test('backup keeps dirty bytes pinned when required restore filter fails', async () => {
  const fs = require('node:fs/promises'), path = require('node:path'); const f = await tryFixture({ withAgent: true });
  await fs.writeFile(path.join(f.agent, '.gitattributes'), 'file filter=bad\n'); f.agentGit('add', '.gitattributes'); f.agentGit('commit', '-m', 'filter');
  await f.instance.handle(f.request); const trial = await f.done(); await fs.writeFile(path.join(f.repo, 'file'), 'local bytes');
  f.git('config', 'filter.bad.smudge', 'exit 1'); f.git('config', 'filter.bad.required', 'true');
  await f.instance.handle({ ...f.request, action: 'back', version: trial.version }); const result = await f.done();
  assert.equal(result.last.outcome, 'refused'); assert.match(result.last.reason, /could not restore/); assert.equal(f.git('show', `${result.last.backed_up.ref}:file`), 'local bytes');
  assert.equal(await fs.readFile(path.join(f.repo, 'file'), 'utf8'), 'local bytes');
});
test('Back leg one hook-created untracked files are reported', async () => {
  const fs = require('node:fs/promises'), path = require('node:path'); const f = await tryFixture(); await f.instance.handle(f.request); const trial = await f.done();
  const marker = path.join(f.root, 'once'); await fs.writeFile(path.join(f.repo, '.git', 'hooks', 'post-checkout'), `#!/bin/sh\nif [ ! -f '${marker}' ]; then touch '${marker}'; echo new > appeared; fi\n`, { mode: 0o755 });
  await f.instance.handle({ ...f.request, action: 'back', version: trial.version }); const result = await f.done();
  assert.equal(result.last.outcome, 'warning'); assert.deepEqual(result.last.appeared, ['appeared']); assert.equal(f.git('branch', '--show-current'), 'main');
});
test('Back refuses a branch moving to submodule changes between legs', async () => {
  const f = await tryFixture(); await f.instance.handle(f.request); const trial = await f.done(); const run = f.instance.runSwitch.bind(f.instance); let legs = 0;
  f.instance.runSwitch = async (...args) => { const result = await run(...args); if (++legs === 1) { const tree = f.git('rev-parse', 'main^{tree}'); const { spawnSync } = require('node:child_process'); const commit = spawnSync('git', ['-C', f.repo, 'commit-tree', tree, '-p', 'main', '-m', 'advanced'], { encoding: 'utf8' }).stdout.trim(); f.git('update-ref', 'refs/heads/main', commit); } return result; };
  const changed = f.instance.gitlinkChanged.bind(f.instance); let calls = 0; f.instance.gitlinkChanged = (...args) => ++calls === 2 ? Promise.resolve(true) : changed(...args);
  await f.instance.handle({ ...f.request, action: 'back', version: trial.version }); const status = await f.done(); assert.equal(status.state, 'half'); assert.equal(status.unrecoverable, true); assert.match(status.last.reason, /submodule changes/); assert.equal(legs, 1);
});
test('same HEAD Back updates state without pending write', async () => {
  const fs = require('node:fs/promises'); const f = await tryFixture(); await f.instance.handle(f.request); await f.done(); const record = await f.instance.read(f.repo), head = await f.instance.head(f.repo);
  record.active.return_point = head; const writes = []; const write = f.instance.write.bind(f.instance); f.instance.write = async (folder, value) => { writes.push(JSON.parse(JSON.stringify(value))); await write(folder, value); };
  await f.instance.performBack(f.request, f.repo, record, head, head.sha); assert.equal(writes.length, 1); assert.equal(writes[0].pending, null); assert.equal(writes[0].active, null); assert.equal(writes[0].last.outcome, 'success'); await assert.rejects(fs.access(f.instance.protectedPath(f.repo)));
});

test('Finish completes or undoes a first interrupted Try, backing up dirty files', async () => {
  const fs = require('node:fs/promises'), path = require('node:path');
  for (const atTarget of [false, true]) {
    const f = await tryFixture(), from = await f.instance.head(f.repo), sha = f.git('rev-parse', 'wc/0123456789ab');
    if (atTarget) f.git('switch', '--detach', sha);
    const record = await f.instance.read(f.repo); record.identity = await f.instance.identity(f.repo);
    const ref = 'refs/wheelchair/return/test'; f.git('update-ref', ref, from.sha);
    record.pending = { op: 'try', first: true, thread_id: f.request.thread_id, from, to: { branch: null, sha }, return_point: from, return_ref: ref, half: true, exit: 0, unlink_warning: true };
    await f.instance.writeProtected(f.repo, Buffer.alloc(0)); await f.instance.write(f.repo, record);
    await fs.writeFile(path.join(f.repo, 'file'), 'local');
    const originalStatus = f.instance.status.bind(f.instance); f.instance.status = () => { throw new Error('status called'); };
    const reply = await f.instance.handle({ ...f.request, action: 'recover', version: record.version }); assert.equal(reply.accepted, true); assert.equal(reply.status.state, 'busy'); assert.equal(reply.status.head, null); f.instance.status = originalStatus;
    const result = await f.done(); const final = await f.instance.read(f.repo);
    assert.equal(final.pending, null); assert.equal(!!final.active, atTarget); assert.match(result.last.backed_up.label, /files from a stopped switch to thread/); assert.equal(f.git('show', `${result.last.backed_up.ref}:file`), 'local');
    if (!atTarget) { await assert.rejects(fs.access(f.instance.protectedPath(f.repo))); assert.equal(require('node:child_process').spawnSync('git', ['-C', f.repo, 'show-ref', '--verify', '--quiet', ref]).status, 1); }
  }
});
test('Finish at Back mid attaches branch and preserves pending on failed attach', async () => {
  for (const failed of [false, true]) {
    const f = await tryFixture(); await f.instance.handle(f.request); await f.done(); const record = await f.instance.read(f.repo);
    const from = await f.instance.head(f.repo), point = record.active.return_point; f.git('switch', '--detach', point.sha);
    record.pending = { op: 'back', thread_id: f.request.thread_id, from, mid: { branch: null, sha: point.sha }, to: point, half: true, before_paths: [] }; await f.instance.write(f.repo, record);
    if (failed) f.instance.runSwitch = async () => ({ exit: 1, unlinkWarning: false, result: { stderr: Buffer.from('fatal: failed') } });
    const reply = await f.instance.handle({ ...f.request, action: 'recover', version: record.version }); assert.equal(reply.accepted, true); await f.done();
    const final = await f.instance.read(f.repo); assert.equal(!!final.pending, failed); assert.equal(!!final.active, failed);
    if (failed) { assert.equal(final.pending.half, true); assert.equal(final.pending.unrecoverable, undefined); assert.equal(final.last.outcome, 'nothing-moved'); }
    else assert.equal(f.git('branch', '--show-current'), 'main');
  }
});
test('orphan identity guards and clearing process are non-blocking', async () => {
  const { spawn } = require('node:child_process'), { readProcStart } = require('../lib/try'); const f = await tryFixture();
  const child = spawn('sleep', ['30'], { detached: true, stdio: 'ignore' });
  try {
    const token = readProcStart(child.pid); assert.ok(token);
    assert.equal(f.instance.groupAlive({ pgid: child.pid }), false); assert.equal(f.instance.groupAlive({ pgid: child.pid, pgid_start: 'wrong' }), false);
    const record = await f.instance.read(f.repo); record.clearing = { pgid: child.pid, pgid_start: token, started_at: Date.now() - 5000 }; await f.instance.write(f.repo, record);
    f.instance.switchTimeout = 500; f.instance.killGrace = 100;
    const begin = Date.now(), reply = await f.instance.handle(f.request); assert.equal(reply.reason, 'A switch is already running'); assert.ok(Date.now() - begin < 500);
    await new Promise(resolve => { if (child.exitCode !== null || child.signalCode) return resolve(); const timer = setTimeout(resolve, 2000); child.once('exit', () => { clearTimeout(timer); resolve(); }); });
    assert.equal(f.instance.groupAlive(record.clearing), false);
  } finally { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
});
test('lightweight accepted, stale, busy and unreadable snapshots avoid status; dismiss preserves pin on timeout or low budget', async () => {
  const f = await tryFixture(); const status = f.instance.status.bind(f.instance); f.instance.status = () => { throw new Error('status called'); };
  f.instance.acquire(f.repo); let reply = await f.instance.handle(f.request); assert.equal(reply.status.state, 'busy'); assert.equal(reply.status.head, null); f.instance.release(f.repo);
  const realHead = f.instance.head.bind(f.instance); f.instance.head = async () => null;
  reply = await f.instance.handle(f.request); assert.equal(reply.status.state, 'error'); assert.equal(reply.status.head, null); f.instance.head = realHead;
  const accepted = await f.instance.handle(f.request); assert.equal(accepted.status.state, 'busy'); assert.equal(accepted.status.head, null);
  f.instance.status = status; const trial = await f.done(); f.instance.status = () => { throw new Error('status called'); };
  const stale = await f.instance.handle({ ...f.request, action: 'back', version: 'stale' }); assert.equal(stale.status.head, null);
  const backAccepted = await f.instance.handle({ ...f.request, action: 'back', version: trial.version }); assert.equal(backAccepted.accepted, true); assert.equal(backAccepted.status.state, 'busy'); assert.equal(backAccepted.status.head, null);
  f.instance.status = status; assert.equal((await f.done()).state, 'none');
  await f.instance.handle(f.request); await f.done(); f.git('switch', 'main');
  const record1 = await f.instance.read(f.repo), ref1 = record1.active.return_ref;
  const git = f.instance.git.bind(f.instance);
  let ancestry = false;
  f.instance.git = (folder, args, timeout) => { if (args[0] === 'merge-base') ancestry = true; return git(folder, args, timeout); };
  assert.equal(await f.instance.dismiss(f.repo, record1, Date.now() + 1400), null); assert.equal(ancestry, false); assert.ok(record1.kept.some(entry => entry.ref === ref1));
  f.instance.git = git;
  await f.instance.handle(f.request); await f.done(); f.git('switch', 'main');
  const record2 = await f.instance.read(f.repo), ref2 = record2.active.return_ref;
  f.instance.git = (folder, args, timeout) => args[0] === 'merge-base' ? Promise.resolve({ status: 1, error: new Error('timeout') }) : git(folder, args, timeout);
  assert.equal(await f.instance.dismiss(f.repo, record2), null); assert.ok(record2.kept.some(item => item.ref === ref2)); assert.equal(f.git('rev-parse', ref2), f.git('rev-parse', 'main'));
});
test('Finish marks broken filter unrecoverable and retains the pinned backup', async () => {
  const fs = require('node:fs/promises'), path = require('node:path'); const f = await tryFixture({ withAgent: true });
  await fs.writeFile(path.join(f.agent, '.gitattributes'), 'file filter=bad\n'); f.agentGit('add', '.gitattributes'); f.agentGit('commit', '-m', 'filter');
  const from = await f.instance.head(f.repo), sha = f.agentGit('rev-parse', 'HEAD'); f.git('switch', '--detach', sha);
  const record = await f.instance.read(f.repo); record.identity = await f.instance.identity(f.repo); record.pending = { op: 'try', first: true, thread_id: f.request.thread_id, from, to: { branch: null, sha }, return_point: from, return_ref: 'refs/wheelchair/return/test', half: true };
  f.git('update-ref', record.pending.return_ref, from.sha); await f.instance.writeProtected(f.repo, Buffer.alloc(0)); await f.instance.write(f.repo, record);
  await fs.writeFile(path.join(f.repo, 'file'), 'local'); f.git('config', 'filter.bad.smudge', 'exit 1'); f.git('config', 'filter.bad.required', 'true');
  assert.equal((await f.instance.handle({ ...f.request, action: 'recover', version: record.version })).accepted, true); const status = await f.done();
  assert.equal(status.unrecoverable, true); assert.match(status.last.reason, /could not restore/); assert.doesNotMatch(status.last.reason, /press Done/i); assert.equal(f.git('show', `${status.last.backed_up.ref}:file`), 'local');
  assert.equal((await f.instance.handle({ ...f.request, action: 'recover', version: status.version })).reason, 'Check your copy at your computer, then press Done.');
});
test('Finish at deleted Back branch is unrecoverable and dismiss at mid preserves active', async () => {
  const f = await tryFixture(); await f.instance.handle(f.request); await f.done(); const record = await f.instance.read(f.repo), from = await f.instance.head(f.repo), point = record.active.return_point;
  f.git('switch', '--detach', point.sha); record.pending = { op: 'back', thread_id: f.request.thread_id, from, mid: { branch: null, sha: point.sha }, to: point, half: true }; await f.instance.write(f.repo, record);
  const ref = record.active.return_ref; f.git('branch', '-D', 'main');
  assert.equal((await f.instance.handle({ ...f.request, action: 'recover', version: record.version })).accepted, true); const status = await f.done(); assert.equal(status.unrecoverable, true); assert.match(status.last.reason, /no longer exists/);
  f.git('branch', 'main', point.sha); const after = await f.instance.read(f.repo); assert.equal(await f.instance.dismiss(f.repo, after), null); assert.ok(after.active); assert.equal(after.pending, null);
  const before = after.kept.length; await f.instance.keepMoved(f.repo, after, { branch: null, sha: point.sha }); assert.equal(after.kept.length, before); assert.equal(f.git('rev-parse', ref), point.sha);
  assert.equal((await f.instance.handle({ ...f.request, action: 'back', version: after.version })).accepted, true); await f.done(); const final = await f.instance.read(f.repo); assert.equal(final.active, null); assert.equal(final.kept.length, before);
});
test('unreadable and unexpected HEAD refuse Finish and Done', async () => {
  const f = await tryFixture(), record = await f.instance.read(f.repo), head = await f.instance.head(f.repo); record.identity = await f.instance.identity(f.repo);
  record.pending = { op: 'try', from: { branch: null, sha: 'other' }, to: { branch: null, sha: 'another' }, thread_id: f.request.thread_id }; await f.instance.write(f.repo, record);
  assert.equal((await f.instance.handle({ ...f.request, action: 'status' })).state, 'unexpected'); assert.match((await f.instance.handle({ ...f.request, action: 'recover', version: record.version })).reason, /unexpected state/);
  f.instance.head = async () => null; assert.equal((await f.instance.handle({ ...f.request, action: 'status' })).state, 'error'); assert.equal(await f.instance.dismiss(f.repo, record), 'Git could not read the current commit.'); assert.ok(head.sha);
});
test('Finish Back mid refuses branch tip with submodule changes', async () => {
  const f = await tryFixture(); await f.instance.handle(f.request); await f.done(); const record = await f.instance.read(f.repo), from = await f.instance.head(f.repo), point = record.active.return_point;
  f.git('switch', '--detach', point.sha); record.pending = { op: 'back', thread_id: f.request.thread_id, from, mid: { branch: null, sha: point.sha }, to: { ...point }, half: true }; await f.instance.write(f.repo, record);
  const tree = f.git('rev-parse', 'main^{tree}'); const { spawnSync } = require('node:child_process'); const commit = spawnSync('git', ['-C', f.repo, 'commit-tree', tree, '-p', 'main', '-m', 'advanced'], { encoding: 'utf8' }).stdout.trim(); f.git('update-ref', 'refs/heads/main', commit);
  f.instance.gitlinkChanged = async () => true;
  assert.equal((await f.instance.handle({ ...f.request, action: 'recover', version: record.version })).accepted, true); const status = await f.done(); assert.equal(status.unrecoverable, true); assert.match(status.last.reason, /submodule changes/); assert.ok((await f.instance.read(f.repo)).active);
});
test('Finish Back mid reports newly appeared unprotected files on successful attach', async () => {
  const fs = require('node:fs/promises'), path = require('node:path'); const f = await tryFixture(); await f.instance.handle(f.request); await f.done(); const record = await f.instance.read(f.repo), from = await f.instance.head(f.repo), point = record.active.return_point;
  f.git('switch', '--detach', point.sha); record.pending = { op: 'back', thread_id: f.request.thread_id, from, mid: { branch: null, sha: point.sha }, to: { ...point }, half: true, before_paths: ['old'] }; await f.instance.write(f.repo, record);
  await fs.writeFile(path.join(f.repo, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\necho new > appeared\n', { mode: 0o755 });
  assert.equal((await f.instance.handle({ ...f.request, action: 'recover', version: record.version })).accepted, true); const status = await f.done(); assert.deepEqual(status.last.appeared, ['appeared']); assert.equal(status.last.appeared_count, 1); assert.equal((await f.instance.read(f.repo)).active, null);
});
test('persisted unlink warning remains half-switched until clean Finish', async () => {
  const f = await tryFixture(), from = await f.instance.head(f.repo), sha = f.git('rev-parse', 'wc/0123456789ab'); f.git('switch', '--detach', sha); const to = await f.instance.head(f.repo);
  assert.equal(f.instance.judgeOutcome(from, to, to, [], 0, '', true).outcome, 'half-switched'); const record = await f.instance.read(f.repo); record.identity = await f.instance.identity(f.repo);
  record.pending = { op: 'try', first: true, thread_id: f.request.thread_id, from, to, return_point: from, return_ref: 'refs/wheelchair/return/test', unlink_warning: true, half: true, exit: 0 }; f.git('update-ref', record.pending.return_ref, from.sha); await f.instance.write(f.repo, record);
  assert.equal((await f.instance.handle({ ...f.request, action: 'recover', version: record.version })).accepted, true); const status = await f.done(); assert.equal(status.last.outcome, 'success'); assert.equal((await f.instance.read(f.repo)).pending, null);
});
test('clean Finish at Back from or to retains or clears the active trial', async () => {
  for (const atTarget of [false, true]) {
    const f = await tryFixture(); await f.instance.handle(f.request); await f.done(); const record = await f.instance.read(f.repo), from = await f.instance.head(f.repo), to = record.active.return_point;
    if (atTarget) f.git('switch', 'main');
    const ref = record.active.return_ref; record.pending = { op: 'back', thread_id: f.request.thread_id, from, to, half: true }; await f.instance.write(f.repo, record);
    assert.equal((await f.instance.handle({ ...f.request, action: 'recover', version: record.version })).accepted, true); const status = await f.done(), final = await f.instance.read(f.repo);
    assert.equal(final.pending, null); assert.equal(!!final.active, !atTarget); assert.equal(status.last.outcome, 'success');
    assert.equal(require('node:child_process').spawnSync('git', ['-C', f.repo, 'show-ref', '--verify', '--quiet', ref]).status, atTarget ? 1 : 0);
  }
});
test('tokenless and mismatched process journals never signal the process', async () => {
  const { spawn } = require('node:child_process'); const f = await tryFixture(); const child = spawn('sleep', ['30'], { detached: true, stdio: 'ignore' });
  try {
    for (const journal of [{ pgid: child.pid }, { pgid: child.pid, pgid_start: 'wrong' }]) {
      const record = await f.instance.read(f.repo); record.clearing = { ...journal, started_at: Date.now() - 10000 }; await f.instance.write(f.repo, record);
      f.instance.switchTimeout = 1000; assert.equal(f.instance.activeOrphan(record), null); assert.notEqual((await f.instance.handle({ ...f.request, action: 'status' })).state, 'busy');
      assert.equal(child.exitCode, null); assert.equal(child.signalCode, null);
    }
  } finally { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
});
test('Done refuses a folder check timeout', async () => {
  const f = await tryFixture(); await f.instance.handle(f.request); const trial = await f.done(); const git = f.instance.git.bind(f.instance);
  f.instance.git = (folder, args, timeout) => args[0] === 'ls-files' && args[1] === '-u' ? Promise.resolve({ status: 1, stdout: '', error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }) }) : git(folder, args, timeout);
  const answer = await f.instance.handle({ ...f.request, action: 'dismiss', version: trial.version }); assert.equal(answer.accepted, false); assert.equal(answer.reason, 'Git did not answer in time. Try again.'); assert.equal(answer.status.state, 'error'); assert.ok((await f.instance.read(f.repo)).active);
});
test('backup preserves non-UTF-8 symlink target bytes', async () => {
  const fs = require('node:fs'), path = require('node:path');
  const f = await tryFixture(); await f.instance.handle(f.request); const trial = await f.done();
  const target = Buffer.from([0x62, 0xff, 0x79]); fs.symlinkSync(target, path.join(f.repo, 'raw-link'));
  assert.equal((await f.instance.handle({ ...f.request, action: 'back', version: trial.version })).accepted, true);
  const status = await f.done(); assert.equal(status.last.outcome, 'success'); assert.ok(status.last.backed_up?.ref);
  const saved = require('node:child_process').spawnSync('git', ['-C', f.repo, 'cat-file', 'blob', `${status.last.backed_up.ref}:raw-link`]).stdout;
  assert.deepEqual(saved, target); assert.equal(fs.existsSync(path.join(f.repo, 'raw-link')), false);
});
test('Finish reuses an identical backup pin instead of creating a duplicate', async () => {
  const fs = require('node:fs'), path = require('node:path');
  const f = await tryFixture(); await f.instance.handle(f.request); const trial = await f.done();
  fs.writeFileSync(path.join(f.repo, 'dirty.txt'), 'same-content\n');
  const record = await f.instance.read(f.repo), head = await f.instance.head(f.repo);
  const first = await f.instance.backupAndClear(f.repo, record, f.request.thread_id, new Set(), 'first backup', head);
  assert.ok(first.backedUp?.ref);
  fs.writeFileSync(path.join(f.repo, 'dirty.txt'), 'same-content\n');
  const second = await f.instance.backupAndClear(f.repo, record, f.request.thread_id, new Set(), 'second backup', head);
  assert.equal(second.backedUp?.ref, first.backedUp.ref);
  assert.equal(record.kept.filter(e => e.ref === first.backedUp.ref).length, 1);
  assert.equal(record.kept.length, 1);
  // Different base HEAD with identical worktree+index must create a distinct backup ref
  f.git('commit', '--allow-empty', '-m', 'second base');
  const head2 = await f.instance.head(f.repo);
  fs.writeFileSync(path.join(f.repo, 'dirty.txt'), 'same-content\n');
  const third = await f.instance.backupAndClear(f.repo, record, f.request.thread_id, new Set(), 'third backup', head2);
  assert.notEqual(third.backedUp?.ref, first.backedUp.ref);
  assert.equal(record.kept.length, 2);
});
test('Status reports a timed-out target lookup or ancestry check as an error', async () => {
  const f = await tryFixture(); const git = f.instance.git.bind(f.instance);
  f.instance.git = (folder, args, timeout) => args[0] === 'rev-parse' && String(args[3] || '').includes('refs/heads/wc/')
    ? Promise.resolve({ status: 1, stdout: '', stderr: '', error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }) })
    : git(folder, args, timeout);
  let status = await f.instance.handle({ ...f.request, action: 'status' });
  assert.equal(status.state, 'error');
  assert.equal(status.refused, 'Git did not answer in time. Try again.');
  f.instance.git = (folder, args, timeout) => args[0] === 'merge-base' && args[1] === '--is-ancestor'
    ? Promise.resolve({ status: 1, stdout: '', stderr: '', error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }) })
    : git(folder, args, timeout);
  status = await f.instance.handle({ ...f.request, action: 'status' });
  assert.equal(status.state, 'error');
  assert.equal(status.refused, 'Git did not answer in time. Try again.');
});
test('Forget shares one request deadline across identity and ref deletion', async () => {
  const fs = require('node:fs'), path = require('node:path');
  const f = await tryFixture(); await f.instance.handle(f.request); const trial = await f.done();
  fs.writeFileSync(path.join(f.repo, 'keep.txt'), 'keep\n');
  await f.instance.handle({ ...f.request, action: 'back', version: trial.version });
  const afterBack = await f.done(); const keptRef = afterBack.kept[0].ref;
  f.instance.requestBudget = 120; f.instance.metadataTimeout = 100;
  const identity = f.instance.identity.bind(f.instance); const git = f.instance.git.bind(f.instance);
  let delTimeout = null;
  f.instance.identity = async (folder, timeout) => { await new Promise(r => setTimeout(r, 80)); return identity(folder, timeout); };
  f.instance.git = async (folder, args, timeout) => {
    if (args[0] === 'update-ref' && args[1] === '-d') { delTimeout = timeout; return { status: 1, stdout: '', stderr: '', error: Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' }) }; }
    return git(folder, args, timeout);
  };
  const reply = await f.instance.handle({ ...f.request, action: 'forget', version: afterBack.version, kept: keptRef });
  assert.equal(reply.accepted, false); assert.equal(reply.reason, 'Git did not answer in time. Try again.');
  assert.equal(reply.status.state, 'error'); assert.ok(delTimeout !== null && delTimeout <= 50);
  assert.ok((await f.instance.read(f.repo)).kept.some(e => e.ref === keptRef));
});
test('Status skips optional ancestry check when request budget is below 500ms', async () => {
  const f = await tryFixture();
  const headSha = f.git('rev-parse', 'HEAD');
  const targetSha = f.git('rev-parse', 'wc/0123456789ab');
  const git = f.instance.git.bind(f.instance);
  let mergeBaseCalled = false;
  f.instance.head = async () => ({ branch: 'refs/heads/main', sha: headSha });
  f.instance.folderCheck = async () => null;
  f.instance.indexLock = async () => null;
  f.instance.git = (folder, args, timeout) => {
    if (args[0] === 'rev-parse') return Promise.resolve({ status: 0, stdout: `${targetSha}\n`, stderr: '' });
    if (args[0] === 'merge-base') mergeBaseCalled = true;
    return git(folder, args, timeout);
  };
  const status = await f.instance.status(f.request, f.repo, Date.now() + 200);
  assert.equal(mergeBaseCalled, false);
  assert.equal(status.target_available, true);
  assert.equal(status.state, 'none');
  assert.equal(status.nothing_new, false);
});
test('performBack refuses cleanly if return branch disappears before detaching', async () => {
  const f = await tryFixture(); await f.instance.handle(f.request); const trial = await f.done();
  const record = await f.instance.read(f.repo), from = await f.instance.head(f.repo);
  const target = f.git('rev-parse', 'main');
  f.git('branch', '-D', 'main');
  await f.instance.performBack(f.request, f.repo, record, from, target);
  const after = await f.instance.read(f.repo);
  assert.equal(after.pending, null); assert.equal(after.last.outcome, 'refused');
  assert.equal((await f.instance.head(f.repo)).sha, from.sha);
});
test('Finish Back reports newly unignored protected file in appeared', async () => {
  const fs = require('node:fs'), path = require('node:path');
  const f = await tryFixture();
  fs.writeFileSync(path.join(f.repo, '.gitignore'), 'protected.txt\n'); f.git('add', '.gitignore'); f.git('commit', '-m', 'ignore protected');
  fs.writeFileSync(path.join(f.repo, 'protected.txt'), 'mine\n');
  await f.instance.handle(f.request); await f.done();
  // Return branch stops ignoring protected.txt
  const mainSha = f.git('rev-parse', 'main');
  f.git('branch', 'tmp-unignore', mainSha);
  const record = await f.instance.read(f.repo), from = await f.instance.head(f.repo);
  // Create a commit on main that removes .gitignore
  f.git('switch', 'main'); f.git('rm', '.gitignore'); f.git('commit', '-m', 'unignore'); const newMain = f.git('rev-parse', 'main');
  f.git('switch', '--detach', mainSha);
  record.pending = { op: 'back', thread_id: f.request.thread_id, from, mid: { branch: null, sha: mainSha }, to: { branch: 'refs/heads/main', sha: newMain }, half: true, before_paths: [] };
  await f.instance.write(f.repo, record);
  assert.equal((await f.instance.handle({ ...f.request, action: 'recover', version: record.version })).accepted, true);
  const status = await f.done();
  assert.equal(status.last.outcome, 'success');
  assert.ok(status.last.appeared.includes('protected.txt'));
});
test('forget clears last.backed_up when deleting the backed-up ref', async () => {
  const fs = require('node:fs'), path = require('node:path');
  const f = await tryFixture();
  await f.instance.handle(f.request); const trial = await f.done();
  fs.writeFileSync(path.join(f.repo, 'a.txt'), 'edited during trial\n');
  assert.equal((await f.instance.handle({ ...f.request, action: 'back', version: trial.version })).accepted, true);
  const backed = await f.done();
  assert.equal(backed.state, 'none');
  assert.ok(backed.last.backed_up?.ref);
  assert.equal(backed.kept.length, 1);
  const res = await f.instance.handle({ ...f.request, action: 'forget', version: backed.version, kept: backed.kept[0].ref });
  assert.equal(res.ok, true);
  assert.equal(res.status.kept.length, 0);
  assert.equal(res.status.last.backed_up, undefined);
  assert.equal(res.status.last.outcome, 'success');
});
