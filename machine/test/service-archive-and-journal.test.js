'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { MachineService } = require('../service.js');
const { trackChild } = require('../../test-support/run-dir');
const { closeHttpServer } = require('../../test-support/http-teardown');
const {
  noWsl,
  createMockGate,
  hubHeader,
  readyCodex,
  temp,
  write,
  port,
  hubServer,
  service,
  api,
  start,
  log,
  git,
  project,
  startedWorktree,
  confirm,
  settled,
  fastDrain,
  nap,
  waitFor,
} = require('./helpers/service');

// ---- Confirmed Archive: durable fence, stop evidence, custody, handoff drain and reopen ----
// Preserve is only accepted once a stop has durably confirmed stopped sessions and a drained legacy archive.
const release = async (env, id, extra = {}, tries = 60) => { const stopped = await settled(env, id, extra, tries); assert.equal(stopped.body.stopped, true, JSON.stringify(stopped.body)); return confirm(env, id, 'preserve', extra); };
async function restartOf(env) {
  const restarted = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() }); await restarted.init();
  restarted.archiveConfirmed.drainWaitMs = 40;
  return restarted;
}

test('confirmed archive: status capability, stop observes only, preserve is a monotonic exact release', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    assert.equal((await api(env, 'GET', '/v1/status', undefined, hubHeader)).body.archive_confirmed_protocol, 1);
    const id = 'cf-a'; const { repo, worktree } = await startedWorktree(env, root, id);
    await write(path.join(worktree, 'dirty.txt'), 'unsaved');
    const upload = path.join(env.state, 'uploads', id, '1-a.txt'); await write(upload, 'kept bytes');
    const first = await confirm(env, id, 'stop'); assert.equal(first.status, 202, JSON.stringify(first.body));
    assert.deepEqual(Object.keys(first.body).sort(), ['attention', 'complete', 'incarnation', 'kept_files', 'legacy_drained', 'operation_id', 'pending', 'protocol', 'revision', 'stopped', 'stopped_sessions', 'thread_id', 'worktrees']);
    assert.equal(first.body.protocol, 1); assert.equal(first.body.legacy_drained, true); assert.equal(first.body.stopped, true); assert.equal(first.body.complete, false);
    assert.deepEqual(first.body.stopped_sessions, [`wc-${id}-lead`]); assert.deepEqual(first.body.worktrees, []);
    // Stop observes only: checkout, uploads and the session record are untouched.
    assert.equal(await fs.readFile(path.join(worktree, 'dirty.txt'), 'utf8'), 'unsaved'); assert.equal(await fs.readFile(upload, 'utf8'), 'kept bytes');
    assert.ok(env.instance.sessions[`wc-${id}-lead`]);
    const replay = await confirm(env, id, 'stop'); assert.deepEqual(replay.body, first.body);
    assert.equal((await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-2', incarnation: 'inc-1', step: 'stop' }, hubHeader)).status, 409);
    assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader)).status, 409);
    assert.equal((await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'bogus' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'stop' })).status, 401);
    const done = await confirm(env, id, 'preserve', { keep: ['1-a.txt'] }); assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.complete, true); assert.deepEqual(done.body.pending, []); assert.deepEqual(done.body.attention, []); assert.deepEqual(done.body.kept_files, ['1-a.txt']);
    const head = git(['-C', repo, 'rev-parse', `wc/${id}`]).stdout.trim();
    assert.deepEqual(done.body.worktrees, [{ worktree, removed: true, commit: head }]);
    assert.match(git(['-C', repo, 'log', '-1', '--format=%s', `wc/${id}`]).stdout, /^WIP: archived\n$/);
    await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
    assert.equal(await fs.readFile(path.join(env.state, 'kept', id, '1-a.txt'), 'utf8'), 'kept bytes'); await assert.rejects(fs.stat(upload), { code: 'ENOENT' });
    assert.equal(env.instance.sessions[`wc-${id}-lead`], undefined); assert.equal(env.instance.archivedThreads.has(id), true);
    // A later stop never un-releases a finished operation.
    assert.deepEqual((await confirm(env, id, 'stop')).body, done.body);
  } finally { await env.close(); }
});

test('confirmed archive drains an admitted legacy handler, refuses a later one, and inspects custody when the legacy call left no marker', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-legacy'; const { worktree } = await startedWorktree(env, root, id);
    const gate = createMockGate('thread lock'); const held = env.instance.withThreadLock(id, () => gate.hold()); await gate.waitForReady(held);
    const unlock = setTimeout(() => gate.release(), 4000); unlock.unref(); // a regression fails the assertions instead of hanging the suite
    // Admitted before the fence, parked behind the lock: it has written no marker yet.
    const legacy = api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader);
    await new Promise(resolve => setTimeout(resolve, 80));
    const early = await confirm(env, id, 'stop'); assert.equal(early.status, 202);
    assert.equal(early.body.legacy_drained, false); assert.equal(early.body.stopped, false); assert.ok(early.body.pending.some(p => p.code === 'legacy_archive_running'), JSON.stringify(early.body));
    assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader)).status, 409);
    assert.equal(env.instance.archivingThreads.has(id), true);
    gate.release(); await held; assert.equal((await legacy).status, 200);
    // Whatever the legacy call did, the fence survives it (its cleanup no longer owns the marker).
    assert.equal(env.instance.archivingThreads.has(id), true);
    const after = await settled(env, id); assert.equal(after.body.legacy_drained, true); assert.equal(after.body.stopped, true);
    const done = await confirm(env, id, 'preserve'); assert.equal(done.status, 200, JSON.stringify(done.body));
    await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
    // A drained call that refused without any marker: surviving custody is still inspected and released.
    const other = 'cf-nomarker'; const second = await startedWorktree(env, await temp(), other);
    const refused = await api(env, 'POST', '/v1/archive', { thread_id: other, cancel_attempts: 'bad' }, hubHeader); assert.equal(refused.status, 400);
    assert.equal(env.instance.archivingThreads.has(other), false);
    const swept = await release(env, other); assert.equal(swept.status, 200, JSON.stringify(swept.body)); assert.equal(swept.body.complete, true);
    assert.equal(env.instance.sessions[`wc-${other}-lead`], undefined); await assert.rejects(fs.stat(second.worktree), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('confirmed archive holds starts, uploads, keys, cards and commands at every boundary', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-hold'; await start(env, { thread_id: id, token: 'hold-token' });
    const gate = createMockGate('version gate'); const realGate = env.instance.versionGate.bind(env.instance);
    env.instance.versionGate = async cli => { await gate.hold(); return realGate(cli); };
    // A start admitted before the fence, held before it launches anything.
    const lateStart = api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'claude', thread_id: id, token: 'late', worktree: path.join(root, 'late-wt') }, hubHeader);
    await gate.waitForReady(Promise.race([lateStart, new Promise(r => setTimeout(r, 1000))]));
    const early = await confirm(env, id, 'stop'); assert.equal(early.status, 202); assert.ok(early.body.pending.some(p => p.code === 'start_in_progress'), JSON.stringify(early.body));
    gate.release(); const landed = await lateStart; assert.equal(landed.status, 409, JSON.stringify(landed.body)); assert.match(landed.body.error, /archiving/);
    assert.doesNotMatch(await log(env), /new-session -d -s wc-cf-hold-worker/);
    assert.equal(env.instance.sessions['wc-cf-hold-worker'], undefined);
    const settledReceipt = await settled(env, id); assert.equal(settledReceipt.body.stopped, true, JSON.stringify(settledReceipt.body));
    // New starts, uploads, keys, cards and commands refuse once fenced.
    assert.equal((await api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'claude', thread_id: id, token: 'again', worktree: root }, hubHeader)).status, 409);
    const upload = await fetch(`${env.base}/v1/uploads?thread_id=${id}&name=x.txt&vouched=1`, { method: 'POST', headers: hubHeader, body: 'x' }); assert.equal(upload.status, 409);
    assert.equal((await api(env, 'POST', `/v1/sessions/wc-${id}-lead/keys`, { keys: 'Enter' }, hubHeader)).status, 409);
    assert.equal((await api(env, 'POST', '/v1/commands/start', { id: 'c1', thread_id: id, command: 'true', cwd: root }, hubHeader)).status, 409);
    const image = path.join(root, 'p.png'); await write(image, 'img');
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: image, title: 'x' }, { 'x-wheelchair-session-token': 'hold-token' })).status, 409);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'sudo', command: 'id', does: 'a', why: 'b' }, { 'x-wheelchair-session-token': 'hold-token' })).status, 409);
    // A card copy held before the fence cannot land after it.
    const other = 'cf-hold2'; await start(env, { thread_id: other, token: 'hold2' }); await write(image, 'img');
    let release; const wait = new Promise(r => { release = r; }); let entered; const inside = new Promise(r => { entered = r; });
    env.instance.options.afterUploadOpen = async () => { entered(); await wait; };
    const held = api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: image, title: 'late' }, { 'x-wheelchair-session-token': 'hold2' }); await inside;
    const fencing = confirm(env, other, 'stop'); release(); assert.equal((await held).status, 409); await fencing;
    await assert.rejects(fs.readdir(path.join(env.state, 'uploads', other)).then(names => { assert.deepEqual(names, []); throw Object.assign(new Error('empty'), { code: 'EMPTY' }); }), error => ['ENOENT', 'EMPTY'].includes(error.code));
  } finally { await env.close(); }
});

test('confirmed archive cancels admitted commands by ledger and process group and awaits their end', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-cmd'; await start(env, { thread_id: id, token: 'cmd-token' });
    const started = await api(env, 'POST', '/v1/commands/start', { id: 'sleeper', thread_id: id, command: 'echo $$ > pid; exec sleep 30', cwd: root }, hubHeader); assert.equal(started.status, 200);
    for (let i = 0; i < 100 && !await fs.stat(path.join(root, 'pid')).then(() => true, () => false); i++) await new Promise(resolve => setTimeout(resolve, 20));
    const first = await confirm(env, id, 'stop'); assert.equal(first.status, 202); assert.ok(first.body.pending.some(p => p.code === 'command_running' && p.location === 'sleeper'), JSON.stringify(first.body));
    const done = await settled(env, id); assert.equal(done.body.stopped, true, JSON.stringify(done.body));
    assert.equal(env.instance.commands.entries.sleeper?.state === 'running', false);
    const pid = Number((await fs.readFile(path.join(root, 'pid'), 'utf8')).trim()); assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    assert.equal((await api(env, 'POST', '/v1/commands/start', { id: 'next', thread_id: id, command: 'true', cwd: root }, hubHeader)).status, 409);
  } finally { await env.close(); }
});

test('confirmed archive fence and progress survive a kill mid-stop, replay and reply loss', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-kill'; const { worktree } = await startedWorktree(env, root, id);
    process.env.FAKE_SESSIONS = `wc-${id}-lead`;
    try {
      const first = await confirm(env, id, 'stop'); assert.equal(first.status, 202); assert.ok(first.body.pending.some(p => p.code === 'session_stop')); assert.equal(first.body.stopped, false);
      const lost = await confirm(env, id, 'stop'); assert.equal(lost.body.operation_id, 'op-1'); // a replay after a lost reply resumes the same operation
      const restarted = await restartOf(env);
      try {
        assert.equal(restarted.archiveConfirmed.fenced(id), true); assert.equal(restarted.archivingThreads.has(id), true); assert.equal(restarted.closingThreads.get(id), 1);
        assert.equal(restarted.archiveConfirmed.record(id).revision, lost.body.revision);
        await assert.rejects(restarted.upload(id, 'a.txt', null, true), /not writable/);
        await assert.rejects(restarted.start({ role: 'worker', cli: 'claude', thread_id: id, token: 'x', worktree }), /archiving/);
        process.env.FAKE_SESSIONS = '';
        await restarted.archiveConfirmed.tick();
        await restarted.archiveConfirmed.running.get(id);
        assert.equal(restarted.archiveConfirmed.record(id).stopped, true);
        const done = await restarted.archiveConfirmed.request({ thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' });
        assert.equal(done.complete, true, JSON.stringify(done)); await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
      } finally { clearInterval(restarted.pollTimer); clearInterval(restarted.stepsTimer); clearInterval(restarted.trustTimer); }
    } finally { delete process.env.FAKE_SESSIONS; }
  } finally { await env.close(); }
});

test('confirmed archive resumes a kill between the WIP commit and the removal without a second commit', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-mid'; const { repo, worktree } = await startedWorktree(env, root, id);
    await write(path.join(worktree, 'work.txt'), 'precious'); await settled(env, id);
    const real = env.instance.archiveCommit.bind(env.instance);
    env.instance.archiveCommit = (dir, message) => { real(dir, message); throw new Error('killed after commit'); };
    const crashed = await confirm(env, id, 'preserve'); assert.equal(crashed.status, 202); assert.ok(crashed.body.pending.some(p => p.code === 'machine_error'), JSON.stringify(crashed.body));
    assert.equal(await fs.readFile(path.join(worktree, 'work.txt'), 'utf8'), 'precious');
    const commitAtKill = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const restarted = await restartOf(env);
    try {
      const done = await restarted.archiveConfirmed.request({ thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' });
      assert.equal(done.complete, true, JSON.stringify(done)); assert.deepEqual(done.worktrees, [{ worktree, removed: true, commit: commitAtKill }]);
      assert.equal(git(['-C', repo, 'rev-parse', `wc/${id}`]).stdout.trim(), commitAtKill); assert.equal(git(['-C', repo, 'rev-list', '--count', `wc/${id}`]).stdout.trim(), '2');
      await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
    } finally { clearInterval(restarted.pollTimer); clearInterval(restarted.stepsTimer); clearInterval(restarted.trustTimer); }
  } finally { await env.close(); }
});

test('confirmed archive keeps unconfirmed stops pending while independent steps progress, including fatal stops and aside errors', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-stops'; await start(env, { thread_id: id, token: 'stops-lead' }); await start(env, { thread_id: id, role: 'worker', token: 'stops-worker' });
    const turn = '11111111-1111-4111-8111-111111111111'; const unknown = 'not-a-turn'; const stray = '33333333-3333-4333-8333-333333333333';
    const realStop = env.instance.asideTurns.stop.bind(env.instance.asideTurns); let mode = 500;
    env.instance.asideTurns.stop = async value => {
      if (value === turn) throw Object.assign(new Error('aside backend failed'), { status: mode });
      if (value === unknown) throw Object.assign(new Error('invalid turn_id'), { status: 400 });
      if (value === stray) throw Object.assign(new Error('something unfamiliar'), { status: 400 });
      return realStop(value);
    };
    process.env.FAKE_SESSIONS = `wc-${id}-lead wc-${id}-worker`;
    try {
      env.instance.sessions[`wc-${id}-worker`].end_reason = 'fatal provider error';
      const first = await confirm(env, id, 'stop', { aside_turn_ids: [turn, unknown, stray] });
      assert.equal(first.status, 202); assert.equal(first.body.stopped, false);
      const codes = first.body.pending.map(p => `${p.code}:${p.location}`).sort();
      assert.deepEqual(codes, [`aside_stop:${stray}`, `aside_stop:${turn}`, `session_stop:wc-${id}-lead`, `session_stop:wc-${id}-worker`].sort(), JSON.stringify(first.body));
      // Only the exact refusal of a malformed id proves nothing was started; any other 400 is unfamiliar and proves nothing.
      assert.equal(env.instance.archiveConfirmed.record(id).manifest.asides[unknown], 'never_started');
      assert.match(first.body.pending.find(p => p.code === 'aside_stop').message, /500/);
      assert.equal(env.instance.sessions[`wc-${id}-worker`].end_reason, 'fatal provider error'); assert.deepEqual(first.body.stopped_sessions, []);
      // The lead's pane dies; the fatal one is still unconfirmed, and so is the aside.
      process.env.FAKE_SESSIONS = `wc-${id}-worker`;
      const second = await confirm(env, id, 'stop'); assert.deepEqual(second.body.stopped_sessions, [`wc-${id}-lead`]);
      assert.deepEqual(second.body.pending.map(p => p.code).sort(), ['aside_stop', 'aside_stop', 'session_stop']);
      process.env.FAKE_SESSIONS = ''; mode = 'ok'; env.instance.asideTurns.stop = realStop;
      const third = await settled(env, id); assert.equal(third.body.stopped, true, JSON.stringify(third.body)); assert.deepEqual(third.body.stopped_sessions.sort(), [`wc-${id}-lead`, `wc-${id}-worker`]);
    } finally { delete process.env.FAKE_SESSIONS; }
  } finally { await env.close(); }
});

test('confirmed archive copies a fatally ended Kimi session\'s final record before the session is forgotten', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-kimi'; const name = `wc-${id}-lead`; const source = path.join(root, 'kimi-wire.jsonl');
    await write(source, '{"n":1}\n{"n":2,"final":true}\n'); const stat = await fs.stat(source);
    const record = () => ({ name, thread_id: id, role: 'lead', cli: 'kimi', status: 'stopped', end_reason: 'fatal', source_transcript: source, kimi_log_id: { dev: stat.dev, ino: stat.ino }, transcript_source: { path: source, offset: 0, ino: stat.ino }, token: 'k', session_instance: 'i1' });
    env.instance.sessions[name] = record();
    await settled(env, id);
    // The live copier skips an ended provider with a poller; the preserve step copies the final record.
    const done = await confirm(env, id, 'preserve'); assert.equal(done.status, 200, JSON.stringify(done.body));
    const kept = await fs.readFile(path.join(env.state, 'transcripts', id, `${name}.jsonl`), 'utf8'); assert.equal(kept, '{"n":1}\n{"n":2,"final":true}\n');
    assert.equal(env.instance.sessions[name], undefined);
    // A copy that cannot be verified keeps the identity, source and copy metadata and is not complete.
    const again = 'cf-kimi2'; const name2 = `wc-${again}-lead`;
    env.instance.sessions[name2] = { ...record(), name: name2, thread_id: again, source_transcript: path.join(root, 'missing.jsonl'), transcript_source: { path: path.join(root, 'missing.jsonl'), offset: 0, ino: 1 } };
    await settled(env, again, {}); const stuck = await api(env, 'POST', '/v1/archive-confirmed', { thread_id: again, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' }, hubHeader);
    assert.equal(stuck.status, 202, JSON.stringify(stuck.body)); assert.equal(stuck.body.complete, false); assert.ok(stuck.body.pending.some(p => p.code === 'transcript_copy' && p.location === name2), JSON.stringify(stuck.body));
    const retained = env.instance.sessions[name2]; assert.ok(retained, 'session record retained'); assert.equal(retained.source_transcript, path.join(root, 'missing.jsonl')); assert.equal(retained.transcript_source.offset, 0); assert.equal(retained.archived_pending, true);
    const proof = env.instance.archiveConfirmed.record(again).manifest.transcripts[name2]; assert.equal(proof.state, 'retained'); assert.equal(proof.source, path.join(root, 'missing.jsonl'));
    // The source appears: the retry copies it, verifies it, and completes.
    await write(path.join(root, 'missing.jsonl'), '{"n":9,"final":true}\n'); const st2 = await fs.stat(path.join(root, 'missing.jsonl'));
    retained.kimi_log_id = { dev: st2.dev, ino: st2.ino }; retained.transcript_source.ino = st2.ino;
    const healed = await confirm(env, again, 'preserve'); assert.equal(healed.status, 200, JSON.stringify(healed.body));
    assert.equal(await fs.readFile(path.join(env.state, 'transcripts', again, `${name2}.jsonl`), 'utf8'), '{"n":9,"final":true}\n'); assert.equal(env.instance.sessions[name2], undefined);
  } finally { await env.close(); }
});

test('confirmed archive reports Windows sync held then failed and keeps both sides', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-win'; const { worktree } = await startedWorktree(env, root, id); const copy = path.join(root, 'win-copy');
    let held = [`wc-${id}-lead`]; let failed = [];
    env.instance.win.archiveCheck = () => ({ pending: held }); env.instance.win.archiveFailed = () => failed; env.instance.win.archiveFinish = async () => {};
    const first = await confirm(env, id, 'stop'); assert.equal(first.status, 202); assert.equal(first.body.stopped, false);
    assert.ok(first.body.pending.some(p => p.code === 'windows_sync' && p.location === `wc-${id}-lead`), JSON.stringify(first.body));
    assert.equal((await fs.stat(worktree)).isDirectory(), true); assert.deepEqual(first.body.stopped_sessions, [`wc-${id}-lead`]);
    // A held bridge is not stop evidence, so the release is refused outright.
    assert.equal((await confirm(env, id, 'preserve')).status, 409);
    held = []; failed = [{ worktree, copy }];
    const second = await release(env, id); assert.equal(second.status, 202, JSON.stringify(second.body)); assert.equal(second.body.complete, false);
    assert.ok(second.body.attention.some(a => a.code === 'windows_reconcile_failed' && a.location === worktree), JSON.stringify(second.body));
    assert.deepEqual(second.body.worktrees, [{ worktree, removed: false, reason: 'Windows reconciliation failed; checkout kept with its Windows copy' }]);
    assert.equal((await fs.stat(worktree)).isDirectory(), true); assert.ok(env.instance.sessions[`wc-${id}-lead`].archived_pending);
    failed = []; const third = await confirm(env, id, 'preserve'); assert.equal(third.status, 200, JSON.stringify(third.body)); await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('confirmed archive retains unsafe Git states with reasons and removes them once safe', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    // Rebase in progress: kept with its reason; uploads stay; the session is archived_pending.
    const id = 'cf-git'; const { worktree } = await startedWorktree(env, root, id);
    const marker = path.resolve(worktree, git(['-C', worktree, 'rev-parse', '--git-path', 'rebase-merge']).stdout.trim()); await fs.mkdir(marker, { recursive: true });
    const upload = path.join(env.state, 'uploads', id, '1-f.txt'); await write(upload, 'u');
    const rebase = await release(env, id, { keep: ['1-f.txt'] }); assert.equal(rebase.status, 202);
    assert.ok(rebase.body.attention.some(a => a.code === 'rebase_in_progress' && a.location === worktree), JSON.stringify(rebase.body));
    assert.equal(await fs.readFile(upload, 'utf8'), 'u'); assert.equal(env.instance.archivedThreads.has(id), false); assert.equal(env.instance.sessions[`wc-${id}-lead`].archived_pending, true);
    await fs.rm(marker, { recursive: true }); const resolved = await confirm(env, id, 'preserve', { keep: ['1-f.txt'] }); assert.equal(resolved.status, 200, JSON.stringify(resolved.body));
    // Commit failure, locked tree (remove failure), broken status and a dirty detached verifier.
    for (const [suffix, prepare, code, reason] of [
      ['commit', async (w, i) => { await write(path.join(w, 'dirty'), 'x'); i.archiveCommit = () => ({ ok: false, reason: 'cannot commit' }); }, 'commit_failed', 'cannot commit'],
      ['lock', async (w, i, r) => { git(['-C', r, 'worktree', 'lock', w]); }, 'remove_failed', null],
      ['status', async w => { await fs.writeFile(path.join(w, '.git'), 'gitdir: /nonexistent/gitdir\n'); }, 'status_failed', null],
      ['verifier', async (w, i, r, session) => { session.role = 'verifier'; await write(path.join(w, 'dirty'), 'x'); }, 'worktree_dirty', null],
    ]) {
      const thread = `cf-git-${suffix}`; const made = await startedWorktree(env, await temp(), thread); const session = env.instance.sessions[`wc-${thread}-lead`];
      const real = env.instance.archiveCommit; await prepare(made.worktree, env.instance, made.repo, session);
      const result = await release(env, thread); env.instance.archiveCommit = real;
      assert.equal(result.status, 202, `${suffix}: ${JSON.stringify(result.body)}`); assert.equal(result.body.complete, false);
      const entry = result.body.attention.find(a => a.code === code); assert.ok(entry, `${suffix}: ${JSON.stringify(result.body)}`); assert.equal(entry.location, made.worktree); if (reason) assert.equal(entry.message, reason);
      assert.equal((await fs.stat(made.worktree)).isDirectory(), true);
      assert.deepEqual(result.body.worktrees.map(w => [w.worktree, w.removed]), [[made.worktree, false]]);
    }
  } finally { await env.close(); }
});

test('confirmed archive preserves uploads: matching kept copies, conflicts, failures and verified retry', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-up'; await start(env, { thread_id: id, token: 'up-token' });
    const uploads = path.join(env.state, 'uploads', id); const kept = path.join(env.state, 'kept', id);
    await write(path.join(uploads, '1-same.txt'), 'same'); await write(path.join(kept, '1-same.txt'), 'same');
    await write(path.join(uploads, '2-clash.txt'), 'new bytes'); await write(path.join(kept, '2-clash.txt'), 'old bytes');
    await write(path.join(uploads, '3-fresh.txt'), 'fresh'); await write(path.join(uploads, '4-skip.txt'), 'not requested'); await write(path.join(kept, '5-prior.txt'), 'prior');
    const keep = ['1-same.txt', '2-clash.txt', '3-fresh.txt', '5-prior.txt'];
    const first = await release(env, id, { keep }); assert.equal(first.status, 202, JSON.stringify(first.body));
    assert.ok(first.body.attention.some(a => a.code === 'kept_file_conflict' && a.location === path.join(kept, '2-clash.txt')), JSON.stringify(first.body));
    assert.equal(await fs.readFile(path.join(uploads, '2-clash.txt'), 'utf8'), 'new bytes'); assert.equal(await fs.readFile(path.join(kept, '2-clash.txt'), 'utf8'), 'old bytes');
    await assert.rejects(fs.stat(path.join(uploads, '1-same.txt')), { code: 'ENOENT' }); assert.equal(await fs.readFile(path.join(kept, '3-fresh.txt'), 'utf8'), 'fresh');
    assert.deepEqual(first.body.kept_files.sort(), ['1-same.txt', '3-fresh.txt', '5-prior.txt']); assert.equal(env.instance.archivedThreads.has(id), false);
    // An unwritable kept folder: the copy fails, the original stays, and a retry succeeds with verified bytes.
    await fs.rm(path.join(kept, '2-clash.txt')); await fs.chmod(kept, 0o500);
    await write(path.join(uploads, '6-late.txt'), 'late'); const failing = await confirm(env, id, 'preserve', { keep: [...keep, '6-late.txt'] });
    if (process.getuid?.() !== 0) { assert.equal(failing.status, 202, JSON.stringify(failing.body)); assert.ok(failing.body.pending.some(p => p.code === 'upload_preserve' && p.location === '2-clash.txt'), JSON.stringify(failing.body)); assert.equal(await fs.readFile(path.join(uploads, '6-late.txt'), 'utf8'), 'late'); }
    await fs.chmod(kept, 0o700);
    const done = await confirm(env, id, 'preserve'); assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(await fs.readFile(path.join(kept, '2-clash.txt'), 'utf8'), 'new bytes'); assert.equal(await fs.readFile(path.join(kept, '6-late.txt'), 'utf8'), 'late');
    assert.deepEqual((await fs.readdir(kept)).sort(), ['1-same.txt', '2-clash.txt', '3-fresh.txt', '5-prior.txt', '6-late.txt']);
    await assert.rejects(fs.stat(uploads), { code: 'ENOENT' }); assert.equal(env.instance.archivedThreads.has(id), true);
  } finally { await env.close(); }
});

test('handoff export push: exact versioned reply, drain order and per-attempt verdicts', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`;
    const call = (action, fields) => api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader);
    const sha = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const pushed = await call('push', { worktree, branch, sha, export_id: 'exp-1', pre_push_remote_tip: null }); assert.equal(pushed.status, 200, JSON.stringify(pushed.body));
    assert.deepEqual(pushed.body, { export_id: 'exp-1', drained: true, result: 'pushed', remote_tip: sha, head: sha, repository: pushed.body.repository });
    for (const bad of [{ export_id: 'bad id' }, { export_id: 'x', pre_push_remote_tip: 'nope' }, { export_id: 'x' }, { pre_push_remote_tip: null }]) assert.equal((await call('push', { worktree, branch, sha, ...bad })).status, 422);
    assert.equal((await call('status', { worktree, export_id: 'x', pre_push_remote_tip: null })).status, 422);
    // A hook refuses the next push: a verified unchanged remote is a definitive rejection for that attempt only.
    await write(path.join(worktree, 'n.txt'), 'n'); git(['-C', worktree, 'add', '.']); git(['-C', worktree, 'commit', '-m', 'next']); const next = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const hook = path.join(root, 'origin.git', 'hooks', 'pre-receive'); await write(hook, '#!/bin/sh\necho refused >&2\nexit 1\n', 0o755);
    const rejected = await call('push', { worktree, branch, sha: next, export_id: 'exp-2', pre_push_remote_tip: sha });
    assert.deepEqual(rejected.body, { export_id: 'exp-2', drained: true, result: 'rejected', remote_tip: sha, error: 'remote: refused' === rejected.body.error ? 'remote: refused' : rejected.body.error });
    const doubtful = await call('push', { worktree, branch, sha: next, export_id: 'exp-3', pre_push_remote_tip: null }); assert.equal(doubtful.body.result, 'unknown'); assert.equal(doubtful.body.remote_tip, sha); assert.equal(doubtful.body.export_id, 'exp-3');
    const unfetchable = await call('push', { worktree, branch, sha: next, export_id: 'exp-4', pre_push_remote_tip: sha, project: path.join(root, 'project') });
    assert.equal(unfetchable.body.result, 'rejected');
    await fs.rm(hook);
    // Legacy exact success is unchanged and carries no drain claim.
    assert.deepEqual(await call('push', { worktree, branch, sha: next }).then(r => r.body), { head: next, repository: pushed.body.repository });
    // Admission order: a push admitted first finishes before a claim-state admitted after it reads the remote.
    await write(path.join(worktree, 'm.txt'), 'm'); git(['-C', worktree, 'add', '.']); git(['-C', worktree, 'commit', '-m', 'claim parent']); const parent = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const gate = createMockGate('git push'); const realFetch = env.instance.fetchHandoffBranch.bind(env.instance); let first = true;
    env.instance.fetchHandoffBranch = async (...args) => { if (first) { first = false; await gate.hold(); } return realFetch(...args); };
    const pushing = call('push', { worktree, branch, sha: parent, export_id: 'exp-5', pre_push_remote_tip: next });
    await gate.waitForReady(Promise.race([pushing, new Promise(r => setTimeout(r, 1000))]));
    let claimDone = false; const claiming = call('claim-state', { branch, parent: next, sha: parent }).then(r => { claimDone = true; return r; });
    await new Promise(resolve => setTimeout(resolve, 100)); assert.equal(claimDone, false);
    gate.release(); const order = await pushing; const claim = await claiming;
    assert.equal(order.body.result, 'pushed'); assert.equal(claim.body.drained, true); assert.equal(claim.body.result, 'landed'); assert.equal(claim.body.remote_tip, parent);
  } finally { await env.close(); }
});

test('handoff reopen retires the exact confirmed fence only after the thread stopped, rejects replay of the old confirmation', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const head = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    const reopen = fields => api(env, 'POST', '/v1/handoff', { action: 'reopen', thread_id: id, ...fields }, hubHeader);
    const exact = { archive_operation_id: 'op-1', archive_incarnation: 'inc-1', next_incarnation: 'inc-2' };
    process.env.FAKE_SESSIONS = `wc-${id}-lead`;
    try {
      assert.equal((await confirm(env, id, 'stop')).body.stopped, false);
      let refused = await reopen(exact); assert.equal(refused.body.result, 'failed'); assert.match(refused.body.error, /not retired|stopping/);
    } finally { delete process.env.FAKE_SESSIONS; }
    assert.equal((await settled(env, id)).body.stopped, true);
    assert.equal((await confirm(env, id, 'preserve')).status, 200);
    assert.equal((await reopen({})).body.result, 'failed'); assert.equal(env.instance.archiveConfirmed.fenced(id), true);
    assert.equal((await reopen({ ...exact, archive_operation_id: 'other' })).body.result, 'failed');
    assert.equal((await reopen({ archive_operation_id: 'op-1' })).status, 422);
    const ok = await reopen(exact); assert.deepEqual(ok.body, { ok: true, fence_retired: true }, JSON.stringify(ok.body));
    assert.equal(env.instance.archiveConfirmed.fenced(id), false); assert.equal(env.instance.archivingThreads.has(id), false); assert.equal(env.instance.archivedThreads.has(id), false); assert.equal(env.instance.closingThreads.has(id), false);
    const markers = JSON.parse(await fs.readFile(path.join(env.state, 'archive-markers.json'), 'utf8')); assert.deepEqual(markers, { archiving: [], archived: [] });
    assert.deepEqual((await reopen(exact)).body, { ok: true, fence_retired: true, replay: true });
    // The old confirmation cannot close the reopened thread; the next incarnation can, and it gets a fresh operation.
    assert.equal((await confirm(env, id, 'stop')).status, 409);
    assert.equal((await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-2', step: 'stop' }, hubHeader)).status, 409);
    const again = await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-2', incarnation: 'inc-2', step: 'stop' }, hubHeader); assert.equal(again.status, 202, JSON.stringify(again.body)); assert.equal(again.body.incarnation, 'inc-2');
    // Retirement survives a restart.
    const restarted = await restartOf(env); try { assert.equal(restarted.archiveConfirmed.retired.get(id).length, 1); assert.equal(restarted.archiveConfirmed.fenced(id), true); } finally { clearInterval(restarted.pollTimer); clearInterval(restarted.stepsTimer); clearInterval(restarted.trustTimer); }
    assert.ok(head && worktree);
  } finally { await env.close(); }
});

// ---- Confirmed Archive, second attempt: release gate, restart evidence, push verdicts, reopen preflight, asides ----
const ledgerEntries = async env => Object.values(JSON.parse(await fs.readFile(path.join(env.state, 'writer-ledger.json'), 'utf8').catch(() => '{"entries":{}}')).entries);
const until = async (check, tries = 100) => { for (let i = 0; i < tries; i++) { const value = await check(); if (value) return value; await nap(30); } return null; };
const fakeScan = state => async arg => { state.calls.push(arg); if (state.mode === 'unknown') return { ok: false, writers: [] }; return { ok: true, writers: state.mode === 'survivor' ? [{ pid: 4242, comm: 'git' }] : [] }; };
const orphan = (id, kind, worktree, extra = {}) => ({ id: `o-${kind}-${id}`, kind, thread_id: id, admitted_at: new Date().toISOString(), paths: [worktree], heads: {}, pids: [], ...extra });
const quiet = instance => { clearInterval(instance.pollTimer); clearInterval(instance.stepsTimer); clearInterval(instance.trustTimer); };

test('confirmed archive: preserve never creates an operation and releases only a durably confirmed, drained, exact stop', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-gate'; const { worktree } = await startedWorktree(env, root, id); const archive = env.instance.archiveConfirmed;
    // 1. Preserve first never creates an operation or a fence.
    const none = await confirm(env, id, 'preserve'); assert.equal(none.status, 409, JSON.stringify(none.body));
    assert.equal(archive.fenced(id), false); assert.equal(env.instance.archivingThreads.has(id), false); assert.equal((await fs.stat(worktree)).isDirectory(), true);
    // 2. A cleanup an earlier run admitted still has a writer: stopped, but undrained, so nothing is released.
    const scan = { mode: 'survivor', calls: [] }; env.instance.writers.scan = fakeScan(scan); const planted = orphan(id, 'archive', worktree); env.instance.writers.orphans.set(planted.id, planted);
    const first = await confirm(env, id, 'stop'); assert.equal(first.body.legacy_drained, false); assert.equal(first.body.stopped, true, JSON.stringify(first.body));
    assert.ok(first.body.pending.some(p => p.code === 'legacy_writer_active' && p.location === 'pid 4242'), JSON.stringify(first.body));
    const undrained = await confirm(env, id, 'preserve'); assert.equal(undrained.status, 409, JSON.stringify(undrained.body)); assert.equal(archive.record(id).released, false);
    assert.equal((await fs.stat(worktree)).isDirectory(), true);
    // 3. The survivor is gone but a pane is not: still no release.
    scan.mode = 'clear'; process.env.FAKE_SESSIONS = `wc-${id}-lead`;
    try {
      const held = await confirm(env, id, 'stop'); assert.equal(held.body.legacy_drained, true); assert.equal(held.body.stopped, false);
      assert.equal((await confirm(env, id, 'preserve')).status, 409); assert.equal(archive.record(id).released, false);
    } finally { delete process.env.FAKE_SESSIONS; }
    assert.equal((await settled(env, id)).body.stopped, true); assert.equal(env.instance.writers.orphansOf(id, 'archive').length, 0);
    // 4. Inputs that widen the protective scope make the stop evidence stale: nothing is authorized.
    const turn = '11111111-1111-4111-8111-111111111111';
    const stale = await confirm(env, id, 'preserve', { aside_turn_ids: [turn] }); assert.equal(stale.status, 409, JSON.stringify(stale.body)); assert.match(stale.body.error, /send the stop step/);
    assert.equal(archive.record(id).released, false); assert.equal(archive.record(id).stopped, false); assert.equal((await fs.stat(worktree)).isDirectory(), true);
    assert.equal((await confirm(env, id, 'preserve', { aside_turn_ids: [turn] })).status, 409, 'the stop has not yet confirmed the widened scope');
    // 5. The exact scope, stopped and drained, releases; a replay returns the terminal receipt.
    const done = await release(env, id, { aside_turn_ids: [turn] }); assert.equal(done.status, 200, JSON.stringify(done.body)); await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
    assert.deepEqual((await confirm(env, id, 'preserve', { aside_turn_ids: [turn] })).body, done.body);
    // 6. The evidence must be on disk: a failed write refuses the release instead of trusting memory.
    const other = 'cf-gate2'; await start(env, { thread_id: other, token: 'gate2' }); await settled(env, other);
    const realWrite = archive.atomicWrite; archive.atomicWrite = async () => { throw new Error('disk full'); };
    try { await assert.rejects(archive.request({ thread_id: other, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' }), /disk full/); } finally { archive.atomicWrite = realWrite; }
    assert.equal(archive.record(other).released, false);
    assert.equal((await confirm(env, other, 'preserve')).status, 200);
  } finally { await env.close(); }
});

test('confirmed archive: a legacy cleanup admitted before a restart stays unresolved until the process table is clear, then reconciles surviving custody', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); let restarted; let legacy;
  const gate = createMockGate('thread lock'); const unlock = setTimeout(() => gate.release(), 8000); unlock.unref();
  try {
    const id = 'cf-orphan'; const { worktree } = await startedWorktree(env, root, id); const admittedHead = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const held = env.instance.withThreadLock(id, () => gate.hold()); await gate.waitForReady(held);
    // Admitted: its ownership is on disk (with the checkout and head it was admitted at) before any mutation.
    legacy = api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader);
    const entry = (await until(async () => (await ledgerEntries(env)).find(item => item.kind === 'archive' && item.thread_id === id))); assert.ok(entry, 'legacy ownership was persisted at admission');
    assert.ok(entry.paths.includes(worktree)); assert.equal(entry.heads[worktree], admittedHead);
    // The old call made a WIP commit and then died with its parent.
    await write(path.join(worktree, 'late.txt'), 'late'); git(['-C', worktree, 'add', '.']); git(['-C', worktree, 'commit', '-m', 'WIP: archived']); const movedHead = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    restarted = await restartOf(env); const scan = { mode: 'survivor', calls: [] }; restarted.writers.scan = fakeScan(scan);
    assert.equal(restarted.writers.orphansOf(id, 'archive').length, 1);
    const request = step => restarted.archiveConfirmed.request({ thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step });
    // A surviving child: pending, not drained, exact scope scanned, and nothing is released.
    const first = await request('stop'); assert.equal(first.legacy_drained, false); assert.ok(first.pending.some(p => p.code === 'legacy_writer_active'), JSON.stringify(first));
    assert.ok(scan.calls[0].paths.includes(worktree) && scan.calls[0].paths.includes(path.join(env.state, 'uploads', id)), 'the scan covers the exact checkout and uploads');
    await assert.rejects(request('preserve'), /durably confirmed/); assert.equal((await fs.stat(worktree)).isDirectory(), true);
    // An unreadable process table is not "drained": custody is kept and attention is reported.
    scan.mode = 'unknown'; const unknown = await request('stop'); assert.equal(unknown.legacy_drained, false); assert.ok(unknown.attention.some(a => a.code === 'legacy_drain_unverified'), JSON.stringify(unknown));
    await assert.rejects(request('preserve'), /durably confirmed/);
    // Drained: progress resumes, the surviving checkout is reconciled and the dead call's commit is recorded.
    scan.mode = 'clear'; await request('stop'); await restarted.archiveConfirmed.running.get(id);
    const ready = await request('stop'); assert.equal(ready.legacy_drained, true); assert.equal(ready.stopped, true, JSON.stringify(ready)); assert.equal(restarted.writers.orphansOf(id).length, 0);
    const done = await request('preserve'); assert.equal(done.complete, true, JSON.stringify(done)); assert.deepEqual(done.worktrees, [{ worktree, removed: true, commit: movedHead }]);
    await assert.rejects(fs.stat(worktree), { code: 'ENOENT' }); assert.deepEqual((await ledgerEntries({ state: env.state })).filter(item => item.kind === 'archive' && item.thread_id === id && item.id === entry.id), []);
  } finally { gate.release(); await Promise.resolve(legacy).catch(() => {}); await env.close(); if (restarted) quiet(restarted); }
});

test('writer scanner names Git writers and recorded children from the process table and treats an unreadable table as unknown', async () => {
  const { createScanner } = require('../lib/writer-ledger.js'); const table = await temp(); const roots = ['/w/wt'];
  const proc = async (pid, { comm, argv, cwd, state = 'S', ppid = 1, start = '100' }) => {
    const dir = path.join(table, String(pid)); await fs.mkdir(dir, { recursive: true });
    const fields = Array(20).fill('0'); fields[0] = state; fields[1] = String(ppid); fields[19] = start;
    await write(path.join(dir, 'stat'), `${pid} (${comm}) ${fields.join(' ')}\n`); await write(path.join(dir, 'comm'), `${comm}\n`); await write(path.join(dir, 'cmdline'), `${argv.join('\0')}\0`);
    if (cwd) await fs.symlink(cwd, path.join(dir, 'cwd'));
  };
  await proc(11, { comm: 'git', argv: ['git', 'push'], cwd: '/w/wt/sub' });
  await proc(12, { comm: 'git', argv: ['git', '-C', '/repo', 'worktree', 'remove', '/w/wt'], cwd: '/' });
  await proc(13, { comm: 'vim', argv: ['vim', 'a'], cwd: '/w/wt' });
  await proc(14, { comm: 'git', argv: ['git', 'status'], cwd: '/elsewhere' });
  await proc(15, { comm: 'sleep', argv: ['sleep', '9'], cwd: '/', start: '555' });
  await proc(16, { comm: 'sleep', argv: ['sleep', '9'], cwd: '/', start: '777' });
  await proc(17, { comm: 'git', argv: ['git', 'push'], cwd: '/w/wt', state: 'Z' });
  await proc(18, { comm: 'git', argv: ['git', 'push'], cwd: '/w/wt', ppid: 999 });
  await proc(19, { comm: 'git-remote-https', argv: ['git-remote-https', 'origin', '--work-tree=/w/wt'], cwd: '/' });
  await fs.mkdir(path.join(table, 'self'), { recursive: true });
  const scanner = createScanner({ procRoot: table, selfPid: 999 });
  const found = await scanner.scan({ paths: roots, pids: [{ pid: 15, start: '555' }, { pid: 16, start: '123' }] });
  assert.equal(found.ok, true); assert.deepEqual(found.writers.map(w => w.pid).sort((a, b) => a - b), [11, 12, 15, 19], 'git under the scope and the exactly recorded child, nothing else');
  assert.deepEqual(await createScanner({ procRoot: path.join(table, 'absent'), selfPid: 999, exec: () => { throw new Error('no ps'); } }).scan({ paths: roots }), { ok: false, writers: [] });
});

test('handoff claim-state and export push report drained only once a previous run\'s pushes are gone', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); let restarted;
  try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`;
    const sha = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim(); const go = path.join(root, 'go');
    await write(path.join(repo, '.git', 'hooks', 'pre-push'), `#!/bin/sh\nwhile [ ! -f "${go}" ]; do sleep 0.05; done\n`, 0o755);
    const call = (action, fields) => api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader);
    const pushing = call('push', { worktree, branch, sha, export_id: 'exp-a', pre_push_remote_tip: null });
    // The push is on disk before it starts, with the exact child it spawned.
    const held = await until(async () => (await ledgerEntries(env)).find(item => item.kind === 'push' && item.thread_id === id && item.pids.length)); assert.ok(held, 'the push and its child were recorded');
    assert.equal(typeof held.pids[0].pid, 'number'); assert.equal(typeof held.pids[0].start, 'string'); assert.ok(held.paths.includes(worktree));
    restarted = await restartOf(env); const scan = { mode: 'survivor', calls: [] }; restarted.writers.scan = fakeScan(scan);
    assert.equal(restarted.writers.orphansOf(id, 'push').length, 1);
    const claim = () => restarted.handoff({ action: 'claim-state', thread_id: id, project: repo, branch, parent: sha, sha });
    assert.equal((await claim()).drained, false, 'a push left by the previous run may still land');
    assert.deepEqual(scan.calls[0].pids.map(p => p.pid), held.pids.map(p => p.pid), 'the scan names the recorded child');
    scan.mode = 'unknown'; assert.equal((await claim()).drained, false);
    scan.mode = 'clear'; assert.equal((await claim()).drained, true); assert.equal(restarted.writers.orphansOf(id, 'push').length, 0);
    // Export pushes carry the same evidence in their reply and never claim a drain they cannot show.
    await write(go, 'go'); const landed = await pushing; assert.equal(landed.body.result, 'pushed', JSON.stringify(landed.body)); assert.equal(landed.body.drained, true);
    const exportPush = (exportId, tip) => restarted.handoff({ action: 'push', thread_id: id, project: repo, worktree, branch, sha, export_id: exportId, pre_push_remote_tip: tip });
    const planted = orphan(id, 'push', worktree); restarted.writers.orphans.set(planted.id, planted); scan.mode = 'survivor';
    const blocked = await exportPush('exp-b', sha); assert.equal(blocked.result, 'pushed'); assert.equal(blocked.drained, false);
    scan.mode = 'clear'; const clear = await exportPush('exp-c', sha); assert.equal(clear.drained, true); assert.equal(clear.result, 'pushed');
  } finally { await write(path.join(root, 'go'), 'go'); await env.close(); if (restarted) quiet(restarted); }
});

test('handoff export push tells a refused, landed and ambiguous push apart and handles verified absence', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`;
    const call = (fields, thread = id, project = repo, tree = worktree) => api(env, 'POST', '/v1/handoff', { action: 'push', thread_id: thread, project, worktree: tree, branch: `wc/${thread}`, ...fields }, hubHeader);
    const sha = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    assert.equal((await call({ sha, export_id: 'e1', pre_push_remote_tip: null })).body.result, 'pushed');
    // Same head again, the push is refused (the push URL is unreachable) and the remote is verifiably where it was: rejected.
    git(['-C', repo, 'config', 'remote.origin.pushurl', path.join(root, 'nowhere.git')]);
    const same = await call({ sha, export_id: 'e2', pre_push_remote_tip: sha }); assert.deepEqual([same.body.result, same.body.remote_tip, same.body.drained], ['rejected', sha, true], JSON.stringify(same.body));
    assert.ok(same.body.error);
    // A refused push whose baseline differs from a remote that already holds the commit: the commit is there, so it landed.
    const landed = await call({ sha, export_id: 'e3', pre_push_remote_tip: 'a'.repeat(40) }); assert.deepEqual([landed.body.result, landed.body.remote_tip], ['pushed', sha], JSON.stringify(landed.body));
    git(['-C', repo, 'config', '--unset', 'remote.origin.pushurl']);
    // A push the machine killed mid-way says nothing about the remote, even when the tip matches the baseline.
    await write(path.join(worktree, 'k.txt'), 'k'); git(['-C', worktree, 'add', '.']); git(['-C', worktree, 'commit', '-m', 'k']); const next = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    await write(path.join(repo, '.git', 'hooks', 'pre-push'), '#!/bin/sh\nkill -9 $PPID\n', 0o755);
    const killed = await call({ sha: next, export_id: 'e4', pre_push_remote_tip: sha }); assert.deepEqual([killed.body.result, killed.body.remote_tip], ['unknown', sha], JSON.stringify(killed.body));
    await fs.rm(path.join(repo, '.git', 'hooks', 'pre-push'));
    assert.equal((await call({ sha: next, export_id: 'e5', pre_push_remote_tip: sha })).body.result, 'pushed');
    // Verified absence is explicit: a refused push to a branch that does not exist stays rejected only against a null baseline.
    const second = '123456789abc'; const made = await startedWorktree(env, await temp(), second); const base = git(['-C', made.worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const hook = path.join(await fs.realpath(path.join(made.repo, '..')), 'origin.git', 'hooks', 'pre-receive'); await write(hook, '#!/bin/sh\necho refused >&2\nexit 1\n', 0o755);
    const absent = await call({ sha: base, export_id: 'a1', pre_push_remote_tip: null }, second, made.repo, made.worktree); assert.deepEqual([absent.body.result, absent.body.remote_tip, absent.body.drained], ['rejected', null, true], JSON.stringify(absent.body));
    const mismatch = await call({ sha: base, export_id: 'a2', pre_push_remote_tip: sha }, second, made.repo, made.worktree); assert.equal(mismatch.body.result, 'unknown', 'a remote that is absent while a tip was expected is not a verified unchanged baseline');
    await fs.rm(hook); assert.equal((await call({ sha: base, export_id: 'a3', pre_push_remote_tip: null }, second, made.repo, made.worktree)).body.result, 'pushed');
    assert.ok(branch);
  } finally { await env.close(); }
});

test('handoff reopen-check preflights the exact fence read-only, names every overlapping custody, and reopen revalidates', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = '123456789abc'; const { worktree } = await startedWorktree(env, root, id); const archive = env.instance.archiveConfirmed;
    const exact = { archive_operation_id: 'op-1', archive_incarnation: 'inc-1', next_incarnation: 'inc-2' };
    const act = (action, fields = exact) => api(env, 'POST', '/v1/handoff', { action, thread_id: id, ...fields }, hubHeader).then(r => r.body);
    assert.match((await act('reopen-check')).error, /no archive fence/);
    assert.equal((await api(env, 'POST', '/v1/handoff', { action: 'reopen-check', thread_id: id, archive_operation_id: 'op-1' }, hubHeader)).status, 422);
    // Stopped is not enough: the checkout and the session record that holds it are still in custody.
    await settled(env, id); const stopped = await act('reopen-check'); assert.equal(stopped.result, 'failed'); assert.match(stopped.error, /retained/);
    assert.equal((await act('reopen')).result, 'failed'); assert.equal(archive.fenced(id), true); assert.equal((await fs.stat(worktree)).isDirectory(), true);
    assert.equal((await confirm(env, id, 'preserve')).status, 200);
    const before = JSON.stringify([...archive.records], (key, value) => key === 'revision' ? undefined : value);
    assert.deepEqual(await act('reopen-check'), { ok: true });
    assert.equal(archive.fenced(id), true); assert.equal(archive.retired.get(id), undefined, 'the preflight retires nothing'); assert.equal(JSON.stringify([...archive.records], (key, value) => key === 'revision' ? undefined : value), before);
    assert.equal(env.instance.archivingThreads.has(id), true);
    // Each overlapping custody refuses both the preflight and the reopen, and clears again.
    const record = archive.record(id); const uploads = path.join(env.state, 'uploads', id); const planted = orphan(id, 'push', worktree); const realFailed = env.instance.win.archiveFailed;
    const cases = [
      ['command', () => { env.instance.commands.entries.held = { thread_id: id, state: 'running' }; }, () => { delete env.instance.commands.entries.held; }, /command/],
      ['aside', () => { env.instance.asideTurns.turns.held = { thread_id: id, state: 'running', input: null }; }, () => { delete env.instance.asideTurns.turns.held; }, /aside/],
      ['uploads', () => { fsSync.mkdirSync(uploads, { recursive: true }); }, () => { fsSync.rmSync(uploads, { recursive: true }); }, /upload/],
      ['helper request', () => { record.holds = ['a'.repeat(32)]; }, () => { record.holds = []; }, /helper request|aside/],
      ['bridge', () => { env.instance.win.archiveFailed = () => [{ worktree, copy: path.join(root, 'copy') }]; }, () => { env.instance.win.archiveFailed = realFailed; }, /Windows/],
      ['writer', () => { env.instance.writers.orphans.set(planted.id, planted); }, () => { env.instance.writers.orphans.delete(planted.id); }, /archive or handoff push/],
      ['retained checkout', () => { record.manifest.worktrees[worktree] = { state: 'kept' }; fsSync.mkdirSync(worktree, { recursive: true }); }, () => { delete record.manifest.worktrees[worktree]; fsSync.rmSync(worktree, { recursive: true }); }, /checkout/],
      ['retained session', () => { env.instance.sessions[`wc-${id}-lead`] = { name: `wc-${id}-lead`, thread_id: id, role: 'lead' }; }, () => { delete env.instance.sessions[`wc-${id}-lead`]; }, /session record/],
    ];
    for (const [name, plant, clear, message] of cases) {
      plant();
      try {
        const check = await act('reopen-check'); assert.equal(check.result, 'failed', name); assert.match(check.error, message, name);
        const reopen = await act('reopen'); assert.equal(reopen.result, 'failed', name); assert.equal(archive.fenced(id), true, name); assert.equal(archive.retired.get(id), undefined, name);
      } finally { clear(); }
      assert.deepEqual(await act('reopen-check'), { ok: true }, `${name} cleared`);
    }
    // A pane that appears after the preflight is caught by the reopen itself.
    assert.deepEqual(await act('reopen-check'), { ok: true });
    process.env.FAKE_SESSIONS = `wc-${id}-lead`;
    try { assert.equal((await act('reopen')).result, 'failed'); assert.equal(archive.fenced(id), true); } finally { delete process.env.FAKE_SESSIONS; }
    assert.deepEqual(await act('reopen'), { ok: true, fence_retired: true }); assert.equal(archive.fenced(id), false);
    assert.deepEqual(await act('reopen-check'), { ok: true }, 'a retired exact fence answers as a replay');
    assert.match((await act('reopen-check', { ...exact, archive_incarnation: 'inc-9' })).error, /no archive fence/);
    assert.match((await act('reopen-check', { ...exact, next_incarnation: 'inc-9' })).error, /no archive fence/);
  } finally { await env.close(); }
});

test('handoff after the confirmed fence accepts only reads, stops and ref association for the exact fence', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`; const head = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const call = (action, fields) => api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader).then(r => r.body);
    const exact = { archive_operation_id: 'op-1', archive_incarnation: 'inc-1' };
    // A request naming a fence that does not exist is refused outright.
    assert.match((await call('set-branch', { branch, sha: head, ...exact })).error, /No archive fence/);
    await settled(env, id);
    const refused = [['push', { worktree, branch, sha: head }], ['push', { worktree, branch, sha: head, export_id: 'x', pre_push_remote_tip: null }], ['claim-push', { branch, parent: head, sha: head }],
      ['claim-revoke', { branch, parent: head, sha: head }], ['claim-commit', { parent: head, message: 'm' }], ['fast-forward', { worktree, branch, head }], ['set-branch', { branch, sha: head }],
      ['fast-forward', { worktree, branch, head, archive_operation_id: 'other', archive_incarnation: 'inc-1' }], ['set-branch', { branch, sha: head, archive_operation_id: 'op-1', archive_incarnation: 'other' }]];
    for (const [action, fields] of refused) { const body = await call(action, fields); assert.equal(body.result, 'failed', `${action} ${JSON.stringify(fields)}`); assert.match(body.error, /archived|fence/); }
    assert.deepEqual(await fs.readdir(path.join(root, 'origin.git', 'refs', 'heads')).catch(() => []), ['main'], 'nothing reached the remote');
    // Reads, the drain question, stops and the reopen preflight stay open.
    assert.equal((await call('claim-state', { branch, parent: head, sha: head })).drained, true);
    assert.equal(typeof (await call('known', { head })).known, 'boolean'); assert.ok(Array.isArray((await call('running', {})).names));
    assert.equal((await call('inspect', { branch, head })).repository === undefined, false);
    // Finishing ref association for the exact fence is allowed once the checkout no longer holds the branch.
    assert.equal((await confirm(env, id, 'preserve')).status, 200);
    assert.deepEqual(await call('set-branch', { branch, sha: head, ...exact }), { result: 'ok' });
    const retired = await call('reopen', { archive_operation_id: 'op-1', archive_incarnation: 'inc-1', next_incarnation: 'inc-2' }); assert.equal(retired.fence_retired, true);
    assert.match((await call('set-branch', { branch, sha: head, ...exact })).error, /No archive fence/);
    assert.deepEqual(await call('set-branch', { branch, sha: head }), { result: 'ok' }, 'an unfenced thread keeps its ordinary behaviour');
  } finally { await env.close(); }
});

test('aside starts are attributable to a thread, fenced, tracked while admitted and stopped by exact evidence', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-aside'; await start(env, { thread_id: id, token: 'aside-lead' }); const asides = env.instance.asideTurns; const cwd = env.instance.sessions[`wc-${id}-lead`].worktree;
    asides.run = async () => {}; // never spawn a CLI
    const uuid = () => crypto.randomUUID();
    const body = (turn, extra = {}) => ({ turn_id: turn, provider: 'claude', mode: 'fork', from: 'parent', new_id: uuid(), cwd, model: 'test-model', prompt: 'hi', account_dir: null, ...extra });
    const post = payload => api(env, 'POST', '/v1/aside-turns', payload, hubHeader);
    // Admitted before the fence, with the hub's thread: tracked by exact scope and stopped by it, though the hub never named it.
    const named = uuid(); const first = await post(body(named, { thread_id: id })); assert.equal(first.status, 202, JSON.stringify(first.body));
    // Attributable without a hub field too: the checkout it runs in names the thread.
    const derived = uuid(); assert.equal((await post(body(derived))).status, 202);
    assert.deepEqual(asides.forThread(id).sort(), [named, derived].sort());
    assert.equal((await post(body(uuid(), { thread_id: 'someone-else' }))).status, 400, 'a thread that disagrees with the checkout is refused');
    const stopped = await settled(env, id); assert.equal(stopped.body.stopped, true, JSON.stringify(stopped.body));
    for (const turn of [named, derived]) { assert.equal(asides.turns[turn].state, 'failed'); assert.equal(asides.turns[turn].error, 'stopped'); assert.equal(env.instance.archiveConfirmed.record(id).manifest.asides[turn], 'stopped'); }
    // Fenced: neither the hub's thread nor the checkout can start another.
    for (const extra of [{ thread_id: id }, {}]) { const late = uuid(); const refused = await post(body(late, extra)); assert.equal(refused.status, 409, JSON.stringify(refused.body)); assert.equal(asides.turns[late], undefined); }
    // An unknown id from the hub is recorded stopped, so a later start under it does nothing.
    const ghost = uuid(); assert.equal((await settled(env, id, { aside_turn_ids: [ghost] })).body.stopped, true); assert.equal(asides.turns[ghost].state, 'failed');

    // Admitted before the fence but still being admitted when it lands: the stop waits, and the start ends without a turn.
    const other = 'cf-aside2'; await start(env, { thread_id: other, token: 'aside-lead2' }); const cwd2 = env.instance.sessions[`wc-${other}-lead`].worktree;
    const gate = createMockGate('aside admission'); const timer = setTimeout(() => gate.release(), 4000); timer.unref(); asides.admit = async () => { await gate.hold(); };
    const slow = uuid(); const starting = post(body(slow, { cwd: cwd2, thread_id: other })); await gate.waitForReady(Promise.race([starting, nap(1000)]));
    const waiting = await confirm(env, other, 'stop'); assert.equal(waiting.body.stopped, false); assert.equal(waiting.body.legacy_drained, false);
    assert.ok(waiting.body.pending.some(p => p.code === 'admission_in_flight'), JSON.stringify(waiting.body));
    assert.equal((await confirm(env, other, 'preserve')).status, 409);
    gate.release(); const landed = await starting; assert.equal(landed.status, 409, JSON.stringify(landed.body)); assert.equal(asides.turns[slow], undefined);
    assert.equal((await settled(env, other)).body.stopped, true);
    assert.deepEqual(asides.forThread(other), []);
  } finally { await env.close(); }
});

test('confirmed Archive drains a scoped handoff stop and refuses another cleanup after its fence', async () => {
  const env = fastDrain(await service(await temp()));
  const gate = createMockGate('handoff cleanup');
  try {
    const id = 'cf-handoff-stop';
    const lead = await start(env, { thread_id: id, token: 'lead-handoff-stop' });
    const stop = env.instance.stop.bind(env.instance);
    let stops = 0;
    env.instance.stop = async name => { stops++; await gate.hold(); return stop(name); };
    const route = `/v1/sessions/${lead.name}?cleanup_thread_id=${id}`;
    assert.equal((await api(env, 'DELETE', route.replace(`=${id}`, '=foreign'), undefined, hubHeader)).status, 409);
    const stopping = api(env, 'DELETE', route, undefined, hubHeader);
    await gate.waitForReady(Promise.race([stopping, nap(1000)]));
    const aside = crypto.randomUUID();
    const waiting = await confirm(env, id, 'stop', { aside_turn_ids: [aside] });
    assert.equal(waiting.body.stopped, false);
    assert.equal(waiting.body.legacy_drained, false);
    assert.ok(waiting.body.pending.some(item => item.code === 'admission_in_flight'));
    assert.equal((await api(env, 'DELETE', route, undefined, hubHeader)).status, 409);
    assert.equal((await api(env, 'DELETE', `/v1/aside-turns/${aside}?cleanup_thread_id=${id}`, undefined, hubHeader)).status, 409);
    assert.equal(env.instance.asideTurns.turns[aside], undefined);
    assert.equal(stops, 1, 'the late DELETE never entered the stop handler');
    gate.release();
    assert.equal((await stopping).status, 200);
    const settledStop = await settled(env, id, { aside_turn_ids: [aside] });
    assert.equal(settledStop.body.stopped, true);
    assert.equal(settledStop.body.legacy_drained, true);
    assert.equal(env.instance.archiveConfirmed.record(id).manifest.asides[aside], 'stopped');
  } finally { gate.release(); await env.close(); }
});

test('confirmed Archive drains an unscoped restart stop once and refuses every late retirement entry point', async () => {
  const env = fastDrain(await service(await temp()));
  const gate = createMockGate('restart stop before its final receipt');
  try {
    const id = 'cf-restart-stop', attempt = 'replacement-attempt';
    const lead = await start(env, { thread_id: id, token: 'restart-source' });
    const next = `wc-${id}-lead-2`;
    const post = (name, body, suffix = '') => api(env, 'POST', `/v1/sessions/${name}/restart${suffix}`, { thread_id: id, ...body }, hubHeader);
    const stop = env.instance.finalizeConfirmedStop.bind(env.instance);
    let finalizations = 0;
    env.instance.finalizeConfirmedStop = async (session, options) => {
      if (session.name === lead.name) { finalizations++; await gate.hold(); }
      return stop(session, options);
    };
    assert.equal((await post(lead.name, { action: 'stop', thread_id: 'another-thread' })).status, 409);
    const admitted = post(lead.name, { action: 'stop' });
    await gate.waitForReady(Promise.race([admitted, nap(1000)]));
    const waiting = await confirm(env, id, 'stop');
    assert.equal(waiting.body.legacy_drained, false);
    assert.equal(waiting.body.stopped, false);
    assert.ok(waiting.body.pending.some(entry => entry.code === 'admission_in_flight'));
    assert.equal((await post(lead.name, { action: 'stop' })).status, 409);
    assert.equal((await post(next, { action: 'retire', restart_attempt: attempt })).status, 409);
    assert.equal((await post(next, { action: 'retire', restart_attempt: attempt }, '?cleanup_thread_id=another-thread')).status, 409);
    assert.equal((await api(env, 'POST', `/v1/sessions/${next}/succession`, { action: 'abort', thread_id: id, attempt_id: attempt }, hubHeader)).status, 409);
    assert.equal((await api(env, 'POST', '/v1/sessions/retire-if-unadmitted', { name: next, thread_id: id, attempt_id: attempt }, hubHeader)).status, 409);
    assert.equal((await api(env, 'DELETE', `/v1/sessions/${lead.name}`, undefined, hubHeader)).status, 409);
    assert.equal((await post(next, { action: 'inspect', restart_attempt: attempt })).status, 200);
    assert.equal(env.instance.isRetiredStart(next, id, attempt), false);
    gate.release();
    assert.equal((await admitted).body.state, 'stopped');
    const done = await settled(env, id);
    assert.equal(done.body.legacy_drained, true);
    assert.equal(done.body.stopped, true);
    assert.equal(finalizations, 1);
  } finally { gate.release(); await env.close(); }
});

test('confirmed archive holds preservation while an admitted writer could still write, around each destructive step', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-late'; const { worktree } = await startedWorktree(env, root, id); const uploads = path.join(env.state, 'uploads', id); await write(path.join(uploads, '1-a.txt'), 'a');
    await settled(env, id); const archive = env.instance.archiveConfirmed; const lead = `wc-${id}-lead`;
    // A keyed tool run admitted before the fence is still finishing: nothing is touched.
    env.instance.toolRuns.set(lead, new Set([{ abort() {} }]));
    const tool = await confirm(env, id, 'preserve', { keep: ['1-a.txt'] }); assert.equal(tool.status, 202); assert.ok(tool.body.pending.some(p => p.code === 'tool_running' && p.location === lead), JSON.stringify(tool.body));
    assert.equal(archive.record(id).released, true); assert.equal((await fs.stat(worktree)).isDirectory(), true); assert.equal(await fs.readFile(path.join(uploads, '1-a.txt'), 'utf8'), 'a');
    env.instance.toolRuns.delete(lead);
    // A writer that appears while the checkout is being removed holds the uploads (asked again after the awaits).
    const realFinish = env.instance.win.archiveFinish.bind(env.instance.win);
    env.instance.win.archiveFinish = async (...args) => { env.instance.uploadRequests.set(id, new Set([{ destroy() {} }])); return realFinish(...args); };
    const held = await confirm(env, id, 'preserve'); assert.equal(held.status, 202, JSON.stringify(held.body)); assert.ok(held.body.pending.some(p => p.code === 'upload_in_flight'), JSON.stringify(held.body));
    await assert.rejects(fs.stat(worktree), { code: 'ENOENT' }); assert.equal(await fs.readFile(path.join(uploads, '1-a.txt'), 'utf8'), 'a'); assert.equal(env.instance.archivedThreads.has(id), false);
    env.instance.win.archiveFinish = realFinish; env.instance.uploadRequests.delete(id);
    const done = await confirm(env, id, 'preserve'); assert.equal(done.status, 200, JSON.stringify(done.body)); assert.deepEqual(done.body.kept_files, ['1-a.txt']); await assert.rejects(fs.stat(uploads), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('legacy archive ownership is on disk before its first mutation and leaves nothing behind when it is refused or finished', async () => {
  const root = await temp(); const env = fastDrain(await service(root)); try {
    const id = 'cf-ledger'; await start(env, { thread_id: id, token: 'ledger-lead' });
    const gate = createMockGate('thread lock'); const held = env.instance.withThreadLock(id, () => gate.hold()); await gate.waitForReady(held); const unlock = setTimeout(() => gate.release(), 4000); unlock.unref();
    const legacy = api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader);
    const entry = await until(async () => (await ledgerEntries(env)).find(item => item.kind === 'archive' && item.thread_id === id)); assert.ok(entry, 'persisted while the call has made no change');
    assert.doesNotMatch(await log(env), /kill-session/);
    gate.release(); await held; assert.equal((await legacy).status, 200); assert.deepEqual(await ledgerEntries(env), []);
    // A call the fence refuses never registers.
    await start(env, { thread_id: 'cf-ledger2', token: 'ledger-lead2' }); await settled(env, 'cf-ledger2');
    assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: 'cf-ledger2' }, hubHeader)).status, 409); assert.deepEqual(await ledgerEntries(env), []);
    // If ownership cannot be made durable the call is refused before it changes anything.
    await start(env, { thread_id: 'cf-ledger3', token: 'ledger-lead3' }); env.instance.log = () => {};
    const realWrite = env.instance.writers.atomicWrite; env.instance.writers.atomicWrite = async () => { throw new Error('disk full'); };
    try { const failed = await api(env, 'POST', '/v1/archive', { thread_id: 'cf-ledger3' }, hubHeader); assert.notEqual(failed.status, 200); } finally { env.instance.writers.atomicWrite = realWrite; }
    assert.ok(env.instance.sessions['wc-cf-ledger3-lead']); assert.doesNotMatch(await log(env), /kill-session -t wc-cf-ledger3-lead/);
  } finally { await env.close(); }
});

test('claim-commit and claim-push run under the old fence only with its exact identity and the next incarnation, after the reopen custody check', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = '0123456789ab'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`; const archive = env.instance.archiveConfirmed;
    const head = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const call = (action, fields) => api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader);
    assert.equal((await call('push', { worktree, branch, sha: head })).body.head, head);
    await settled(env, id);
    const exact = { archive_operation_id: 'op-1', archive_incarnation: 'inc-1', next_incarnation: 'inc-2' };
    // Ordinary claims stay fenced, and so does a claim missing any of the three fields or naming another fence.
    assert.equal((await call('claim-commit', { parent: head, message: 'claim' })).body.result, 'failed');
    assert.equal((await call('claim-commit', { parent: head, message: 'claim', archive_operation_id: 'op-1', archive_incarnation: 'inc-1' })).status, 422);
    assert.equal((await call('claim-commit', { parent: head, message: 'claim', ...exact, archive_operation_id: 'other' })).body.result, 'failed');
    assert.equal((await call('claim-revoke', { branch, parent: head, sha: head, ...exact })).status, 422);
    // The checkout is still in custody: the reopen check refuses the claim too, and nothing is committed.
    const early = await call('claim-commit', { parent: head, message: 'claim', ...exact }); assert.equal(early.body.result, 'failed'); assert.match(early.body.error, /not settled/);
    assert.equal((await confirm(env, id, 'preserve')).status, 200);
    const made = await call('claim-commit', { parent: head, message: 'claim', ...exact }); assert.match(made.body.sha, /^[0-9a-f]{40}$/, JSON.stringify(made.body));
    assert.equal(archive.fenced(id), true, 'the fence stays until the association succeeded');
    // A conflict that appears before the push is caught under the lock.
    env.instance.commands.entries.held = { thread_id: id, state: 'running' };
    try { assert.equal((await call('claim-push', { branch, parent: head, sha: made.body.sha, ...exact })).body.result, 'failed'); } finally { delete env.instance.commands.entries.held; }
    assert.equal(git(['-C', path.join(root, 'origin.git'), 'rev-parse', branch]).stdout.trim(), head);
    const pushed = await call('claim-push', { branch, parent: head, sha: made.body.sha, ...exact }); assert.equal(pushed.body.result, 'landed', JSON.stringify(pushed.body));
    assert.equal(git(['-C', path.join(root, 'origin.git'), 'rev-parse', branch]).stdout.trim(), made.body.sha);
    assert.equal((await call('reopen', exact)).body.fence_retired, true);
    assert.equal((await call('claim-commit', { parent: head, message: 'claim', ...exact })).body.result, 'failed');
  } finally { await env.close(); }
});

test('confirmed archive retains an unbound fatal Kimi session while discovery is inaccessible', async () => {
  const root = await temp(); const env = fastDrain(await service(root));
  const readDir = fs.readdir;
  try {
    const id = 'cf-kimi-discovery';
    const name = `wc-${id}-lead`;
    const accountDir = path.join(root, 'kimi');
    const source = path.join(accountDir, 'sessions/project/provider/agents/main/wire.jsonl');
    const transcript = [
      { type: 'metadata', protocol_version: '1.5' },
      { type: 'turn.prompt', origin: { kind: 'user' }, input: `[wc:role] Lead\nSession: ${name}` },
      { type: 'turn.end', final: true },
    ].map(row => JSON.stringify(row)).join('\n') + '\n';
    await write(source, transcript);
    env.instance.sessions[name] = {
      name, thread_id: id, role: 'lead', cli: 'kimi', status: 'stopped', end_reason: 'fatal',
      account_dir: accountDir, created_at: new Date(Date.now() - 1000).toISOString(), token: 'k', session_instance: 'kimi-held',
    };
    await settled(env, id);
    fs.readdir = async (dir, options) => {
      if (dir === path.join(accountDir, 'sessions')) throw Object.assign(Error('transient access failure'), { code: 'EACCES' });
      return readDir(dir, options);
    };
    const pending = await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' }, hubHeader);
    assert.equal(pending.status, 202, JSON.stringify(pending.body));
    assert.equal(env.instance.sessions[name].session_instance, 'kimi-held');
    assert.equal(env.instance.archiveConfirmed.record(id).manifest.transcripts[name].state, 'retained');
    fs.readdir = readDir;
    const done = await confirm(env, id, 'preserve');
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(await fs.readFile(path.join(env.state, 'transcripts', id, `${name}.jsonl`), 'utf8'), transcript);
    assert.equal(env.instance.sessions[name], undefined);
  } finally { fs.readdir = readDir; await env.close(); }
});

test('confirmed Archive retains Claude transcript custody while discovery is inaccessible', async () => {
  const root = await temp(); const env = fastDrain(await service(root));
  const readDir = fs.readdir;
  try {
    const id = 'archive-claude-discovery';
    const name = `wc-${id}-lead`;
    const accountDir = path.join(root, 'claude');
    const cliId = 'claude-archive-session';
    const projects = path.join(accountDir, 'projects');
    const source = path.join(projects, 'project', `${cliId}.jsonl`);
    const transcript = '{"type":"assistant","uuid":"final","message":{"content":"Kept on retry"}}\n';
    await write(source, transcript);
    env.instance.sessions[name] = {
      name, thread_id: id, role: 'lead', cli: 'claude', status: 'stopped', end_reason: 'fatal',
      account_dir: accountDir, cli_session_id: cliId, session_instance: 'claude-held', token: 'test-claude',
    };
    await settled(env, id);
    fs.readdir = async (dir, options) => {
      if (dir === projects) throw Object.assign(Error('temporary project access failure'), { code: 'EACCES' });
      return readDir(dir, options);
    };
    const pending = await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' }, hubHeader);
    assert.equal(pending.status, 202, JSON.stringify(pending.body));
    assert.equal(env.instance.sessions[name].session_instance, 'claude-held');
    const proof = env.instance.archiveConfirmed.record(id).manifest.transcripts[name];
    assert.equal(proof.state, 'retained');
    assert.match(proof.reason, /EACCES/);
    fs.readdir = readDir;
    const done = await confirm(env, id, 'preserve');
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(await fs.readFile(path.join(env.state, 'transcripts', id, `${name}.jsonl`), 'utf8'), transcript);
    assert.equal(env.instance.sessions[name], undefined);
  } finally { fs.readdir = readDir; await env.close(); }
});

test('confirmed Archive retains the Codex session while transcript discovery is inaccessible', async () => {
  const root = await temp(); const env = fastDrain(await service(root));
  const readDir = fs.readdir;
  try {
    const id = 'archive-codex-discovery';
    const name = `wc-${id}-lead`;
    const accountDir = path.join(root, 'codex');
    const codexId = '201f9228-d27e-4a2a-aebd-b4aa243cb81f';
    const nested = path.join(accountDir, 'sessions', '2026', '12');
    const source = path.join(nested, `rollout-${codexId}.jsonl`);
    const transcript = '{"type":"event_msg","payload":{"type":"agent_message","message":"Final Codex record"}}\n';
    await write(source, transcript);
    env.instance.sessions[name] = {
      name, thread_id: id, role: 'lead', cli: 'codex', status: 'stopped', end_reason: 'fatal', account_dir: accountDir,
      codex_thread_id: codexId, session_instance: 'codex-held', token: 'test-codex',
    };
    await settled(env, id);
    fs.readdir = async (dir, options) => {
      if (dir === nested) throw Object.assign(Error('temporary Codex directory access failure'), { code: 'EACCES' });
      return readDir(dir, options);
    };
    const pending = await api(env, 'POST', '/v1/archive-confirmed', { thread_id: id, operation_id: 'op-1', incarnation: 'inc-1', step: 'preserve' }, hubHeader);
    assert.equal(pending.status, 202, JSON.stringify(pending.body));
    assert.equal(env.instance.sessions[name].session_instance, 'codex-held');
    const proof = env.instance.archiveConfirmed.record(id).manifest.transcripts[name];
    assert.equal(proof.state, 'retained');
    assert.match(proof.reason, /EACCES/);
    assert.equal(await fs.readFile(source, 'utf8'), transcript);
    fs.readdir = readDir;
    const done = await confirm(env, id, 'preserve');
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(await fs.readFile(path.join(env.state, 'transcripts', id, `${name}.jsonl`), 'utf8'), transcript);
    assert.equal(env.instance.sessions[name], undefined);
  } finally { fs.readdir = readDir; await env.close(); }
});

test('confirmed Archive reads remote checkout plan status before the machine removes it', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true }));
  const { Hub } = require('../../viewer/app/hub.js');
  const archive = require('../../viewer/app/archive-confirmed.js');
  const stateDir = path.join(root, 'viewer');
  const { port: machinePort } = new URL(env.base);
  await write(path.join(stateDir, 'machines.json'), JSON.stringify({ remote: { name: 'remote', address: '127.0.0.1', port: Number(machinePort), secret: hubHeader['x-wheelchair-machine-secret'] } }));
  const hub = new Hub({ stateDir, root: path.resolve(__dirname, '../..') });
  hub.archiveAutoSchedule = false;
  try {
    await hub.state.init();
    const id = '1234abcde567';
    const slug = 'remote-archive';
    const { repo, session, worktree } = await startedWorktree(env, root, id);
    const plan = path.join('docs', 'plans', slug, 'PLAN.md');
    await write(path.join(worktree, plan), 'status: planning\n');
    git(['-C', worktree, 'add', plan]);
    git(['-C', worktree, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-m', 'Plan']);
    await write(path.join(worktree, plan), 'status: verifying\n');
    const invalid = await api(env, 'POST', '/v1/plan-files', { thread_id: id, project: repo, worktree: repo, slug, action: 'read-worktree-plan' }, hubHeader);
    assert.deepEqual(invalid.body, { unsafe: true });
    const thread = {
      id, machine: 'remote', title: 'Remote archive', slug, project: repo, branch: `wc/${id}`, worktree,
      default_branch: 'main', last_status: 'planning', cards: [], sent: [], queues: {}, asides: [],
      sessions: [{ ...session, name: session.name, role: 'lead', cli: 'claude', live: true }],
    };
    await hub.save(thread);
    const result = await archive.confirm(hub, id, { confirmation_id: 'remote-plan-archive', incarnation: archive.incarnationOf(await hub.thread(id)) });
    assert.equal(result.status, 202);
    for (let i = 0; i < 10 && !(await hub.thread(id))._archive_operation.complete; i++) await archive.advance(hub, id, { force: true });
    const saved = await hub.thread(id);
    assert.equal(saved._archive_operation.complete, true, JSON.stringify(saved._archive_operation.pending));
    assert.equal(saved.last_status, 'verifying');
    await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
    assert.equal(git(['-C', repo, 'show', `wc/${id}:${plan}`]).stdout, 'status: verifying\n');
  } finally { await hub.close(); await env.close(); }
});

test('staged tracked clear leaves event FIFO and survives a service restart until its original receipt', async () => {
  const root = await temp(); const calls = []; let opened = false;
  const hub = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const event = JSON.parse(body); calls.push(event);
      if (event.type === 'prompt') opened = true;
      const answer = event.type === 'prompt-cleared'
        ? { delivery_id: event.delivery_id, ...(opened ? { applied: true } : { staged: true }) }
        : { ok: true };
      response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(answer));
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const config = { hub_url: `http://127.0.0.1:${hub.address().port}` };
  let env = await service(root, { config });
  try {
    const clear = await env.instance.spool('events', { type: 'prompt-cleared', legacy_prompt_id: 'p', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.spool('events', { type: 'ready', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events');
    assert.ok(calls.some(event => event.type === 'ready'));
    assert.deepEqual(await fs.readdir(path.join(env.state, 'spool', 'staged-clears')), [path.basename(clear.file)]);
    await env.close(); env = await service(root, { config });
    await env.instance.spool('events', { type: 'prompt', notification_type: 'permission_prompt', legacy_prompt_id: 'p', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events');
    await env.instance.drainSpool('staged-clears');
    assert.deepEqual(await fs.readdir(path.join(env.state, 'spool', 'staged-clears')), []);
    assert.ok(calls.filter(event => event.type === 'prompt-cleared').every(event => event.delivery_id === clear.payload.delivery_id));
  } finally { await env.close(); await closeHttpServer(hub); }
});

test('journal worker retries isolate threads and retain order within each thread', async () => {
  const root = await temp(); const gate = createMockGate('journal thread a'); const calls = [];
  const reports = ['a1', 'a2', 'b1'].map(id => ({ kind: 'worker', key: id, delivery_id: id, payload: { kind: 'result' }, scope: { thread_id: id[0], reporter: `wc-${id[0]}-worker`, revision: 'rev', report_path: 'report.md' } }));
  const hub = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const card = JSON.parse(body); calls.push(card.delivery_id);
      const reply = () => { response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify({ id: card.delivery_id })); };
      if (card.delivery_id === 'a1') gate.hold().then(reply); else reply();
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const env = await service(root, { config: { hub_url: `http://127.0.0.1:${hub.address().port}` } });
  const original = env.instance.comparison.journal;
  env.instance.comparison.journal = { status: async () => ({ reports }), bindResult: async ({ worker_key, hiddenResultId }) => { reports.find(r => r.key === worker_key).result_id = hiddenResultId; } };
  try {
    const retry = env.instance.retryComparisonWorkerResults(); await gate.waitForReady(retry);
    const deadline = Date.now() + 3000;
    while (!reports[2].result_id && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(reports[2].result_id, 'b1'); assert.ok(!calls.includes('a2'));
    gate.release(); await retry;
    assert.deepEqual(calls.filter(id => id.startsWith('a')), ['a1', 'a2']);
    assert.deepEqual(reports.map(r => r.result_id), ['a1', 'a2', 'b1']);
  } finally { gate.release(); env.instance.comparison.journal = original; await env.close(); await closeHttpServer(hub); }
});

// A hub for the journal tests: authenticated, idempotent by thread and delivery ID, and able to hold or lose a reply.
async function journalHub({ hold = () => null, lose = () => false } = {}) {
  const calls = [], applied = new Map(); let inflight = 0, peak = 0; const perThread = new Map(); let perThreadPeak = 0;
  const server = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', async () => {
      if (request.headers['x-wheelchair-machine-secret'] !== 'correct-secret') { response.writeHead(401); response.end('{}'); return; }
      const card = JSON.parse(body || '{}'); calls.push({ url: request.url, id: card.delivery_id, thread: card.thread_id, kind: card.kind });
      inflight++; peak = Math.max(peak, inflight);
      const now = (perThread.get(card.thread_id) || 0) + 1; perThread.set(card.thread_id, now); perThreadPeak = Math.max(perThreadPeak, now);
      const key = `${card.thread_id}:${card.delivery_id}`; const duplicate = applied.has(key);
      if (!duplicate) applied.set(key, calls.length);
      try {
        const gate = hold(card); if (gate) await gate;
        if (lose(card)) { request.socket.destroy(); return; }
        response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify({ id: card.delivery_id, ...(duplicate ? { duplicate: true } : {}) }));
      } finally { inflight--; perThread.set(card.thread_id, perThread.get(card.thread_id) - 1); }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, applied, peak: () => peak, perThreadPeak: () => perThreadPeak, close: () => closeHttpServer(server) };
}
const stubReport = (id, created) => ({ kind: 'worker', key: id, delivery_id: id, payload: { kind: 'result' }, created_at: created, scope: { thread_id: id[0], reporter: `wc-${id[0]}-worker`, revision: 'rev', report_path: 'report.md' } });
function stubJournal(env, reports) {
  const original = env.instance.comparison.journal;
  env.instance.comparison.journal = { status: async () => ({ reports }), bindResult: async ({ worker_key, hiddenResultId }) => { reports.find(r => r.key === worker_key).result_id = hiddenResultId; }, rejectWorkerResult: async key => { reports.find(r => r.key === key).abandoned = true; } };
  return () => { env.instance.comparison.journal = original; };
}

test('journal relay admits at most two threads, rotates fairly and gives a freed slot to the next thread at once', async () => {
  const root = await temp(); const gates = { a1: createMockGate('a1'), b1: createMockGate('b1') };
  const hub = await journalHub({ hold: card => gates[card.delivery_id]?.hold() });
  const reports = [stubReport('a1', 1), stubReport('a2', 2), stubReport('a3', 3), stubReport('b1', 4), stubReport('c1', 5), stubReport('d1', 6)];
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    const pass = env.instance.drainSpool('cards');
    await waitFor(() => hub.calls.length >= 2); await new Promise(resolve => setTimeout(resolve, 250));
    // A and B hold both slots: nothing else is admitted, and A's next report waits behind a1.
    // Two workers send concurrently (machine/service.js:6375,6401), so hub arrival order between a1 and b1 is not guaranteed.
    assert.deepEqual(hub.calls.map(call => call.id).sort(), ['a1', 'b1']);
    gates.b1.release();
    await waitFor(() => reports.find(r => r.key === 'c1').result_id);
    // B's slot goes to C at once while A is still stalled, and A's second report still waits.
    assert.equal(reports.find(r => r.key === 'c1').result_id, 'c1'); assert.ok(!hub.calls.some(call => call.id === 'a2'));
    await waitFor(() => reports.find(r => r.key === 'd1').result_id);
    assert.equal(reports.find(r => r.key === 'd1').result_id, 'd1'); assert.ok(!hub.calls.some(call => call.id === 'a2'));
    gates.a1.release(); await pass;
    await env.instance.drainSpool('cards');
    // The long queue did not go ahead of the single report of another thread, and each thread was one at a time.
    assert.ok(hub.calls.findIndex(call => call.id === 'd1') < hub.calls.findIndex(call => call.id === 'a2'));
    assert.deepEqual(hub.calls.filter(call => call.thread === 'a').map(call => call.id), ['a1', 'a2', 'a3']);
    assert.ok(hub.peak() <= 2, `peak ${hub.peak()}`); assert.equal(hub.perThreadPeak(), 1);
    assert.deepEqual(reports.map(r => r.result_id), reports.map(r => r.key));
  } finally { gates.a1.release(); gates.b1.release(); restore(); await env.close(); await hub.close(); }
});

test('one journal pass schedules a bounded number of heads and leaves the rest for the next wake', async () => {
  const root = await temp(); const hub = await journalHub();
  const reports = Array.from({ length: 40 }, (_, i) => { const r = stubReport(`t${i}`, i + 1); r.scope.thread_id = `t${String(i).padStart(2, '0')}`; return r; });
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    await env.instance.drainSpool('cards');
    assert.equal(hub.calls.length, 32); assert.equal(reports.filter(r => r.result_id).length, 32);
    await env.instance.drainSpool('cards');
    assert.equal(hub.calls.length, 40); assert.equal(reports.filter(r => !r.result_id).length, 0);
  } finally { restore(); await env.close(); await hub.close(); }
});

test('a pending journal result and ordinary cards of one thread send in stored order and a direct-only card is refused behind them', async () => {
  const root = await temp(); const gate = createMockGate('card c1');
  const hub = await journalHub({ hold: card => (card.kind === 'idea' ? gate.hold() : null) });
  const reports = [];
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    await start(env, { role: 'lead', thread_id: 't', token: 'tok' });
    const header = { 'x-wheelchair-session-token': 'tok' };
    const first = await env.instance.spool('cards', { kind: 'idea', session: 'wc-t-lead', thread_id: 't' });
    const result = stubReport('t1', env.instance.orderTime()); result.scope.thread_id = 't'; result.scope.reporter = 'wc-t-worker'; reports.push(result);
    const second = await env.instance.spool('cards', { kind: 'message', session: 'wc-t-lead', thread_id: 't' });
    const other = stubReport('u1', env.instance.orderTime()); other.scope.thread_id = 'u'; reports.push(other);
    const pass = env.instance.drainSpool('cards'); await gate.waitForReady(pass);
    // The older card is held at the hub: the thread's result and later card wait, the other thread's result does not.
    await waitFor(() => other.result_id); assert.equal(other.result_id, 'u1'); assert.equal(result.result_id, undefined);
    // A direct-only card is refused truthfully while older items of its thread are pending; another thread is not.
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, header)).status, 503);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'x', text: 'x' }] }, header)).body.spooled, true);
    // A pending journal result alone, with no card file ahead, also refuses a direct-only card and queues an ordinary one.
    await start(env, { role: 'lead', thread_id: 'v', token: 'vtok' });
    const lone = stubReport('v1', env.instance.orderTime()); lone.scope.thread_id = 'v'; lone.scope.reporter = 'wc-v-worker'; reports.push(lone);
    const alone = { 'x-wheelchair-session-token': 'vtok' };
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, alone)).status, 503);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'y', text: 'y' }] }, alone)).body.spooled, true);
    gate.release();
    await pass;
    const drained = await waitFor(async () => {
      await env.instance.drainSpool('cards');
      const files = await fs.readdir(path.join(env.state, 'spool', 'cards'));
      return files.length === 0 && result.result_id && lone.result_id;
    });
    assert.ok(drained, 'the queued cards and both journal receipts settle');
    const order = hub.calls.filter(call => call.thread === 't' && call.url.endsWith('/cards')).map(call => call.id);
    assert.equal(order[0], first.payload.delivery_id); assert.equal(order[1], 't1'); assert.equal(order[2], second.payload.delivery_id);
    assert.equal(order.length, 4); assert.equal(result.result_id, 't1');
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
  } finally { gate.release(); restore(); await env.close(); await hub.close(); }
});

test('real durable journal: B gets a bound receipt while A is stalled, and A replays its exact lost report once after a restart', async () => {
  const root = await temp(); const gate = createMockGate('worker a1 at the hub');
  let lost = true;
  // The hub records A's first report durably, holds it, then drops the reply.
  const hub = await journalHub({ hold: card => (card.thread_id === 'ta' && card.comparison_result?.revision && lost ? gate.hold() : null), lose: card => { if (card.thread_id === 'ta' && lost) { return true; } return false; } });
  const config = { hub_url: hub.url };
  const repos = {};
  for (const thread of ['ta', 'tb']) {
    const repo = path.join(root, `repo-${thread}`); await fs.mkdir(repo, { recursive: true });
    git(['-C', repo, 'init', '-q']); git(['-C', repo, 'config', 'user.name', 'Test']); git(['-C', repo, 'config', 'user.email', 'test@example.test']);
    repos[thread] = repo;
  }
  const commit = async (thread, text) => { await fs.writeFile(path.join(repos[thread], 'report.md'), `# Report\n${text}\n`); git(['-C', repos[thread], 'add', 'report.md']); git(['-C', repos[thread], 'commit', '-qm', text]); return git(['-C', repos[thread], 'rev-parse', 'HEAD']).stdout.trim(); };
  let env = await service(root, { config, realGit: true });
  const build = { mode: 'comparison', run_id: 'run', approval_id: 'approval' };
  const worker = thread => ({ name: `wc-${thread}-worker`, thread_id: thread, role: 'worker', cli: 'claude', status: 'ready', token: `${thread}-token`, attempt_id: `${thread}-attempt`, started_by: `wc-${thread}-sub`, session_instance: `${thread}-instance`, worktree: repos[thread], comparison_launch: 'started', comparison_build: build, comparison_report: { task: 'T1', acceptance_id: `${thread}-accept` }, created_at: '2026-01-01T00:00:00Z' });
  const arm = async e => {
    e.instance.sessions = { 'wc-ta-worker': worker('ta'), 'wc-tb-worker': worker('tb') };
    e.instance.liveTmux = () => new Set(['wc-ta-worker', 'wc-tb-worker']); e.instance.comparisonPaneMatches = () => true;
    await e.instance.persistSessions();
  };
  const post = (e, thread, body) => api(e, 'POST', '/v1/agent/cards', body, { 'x-wheelchair-session-token': `${thread}-token` });
  const result = (rev, summary) => ({ kind: 'result', task: 'T1', outcome: 'done', summary, report: 'report.md', commit: rev });
  const state = async e => (await e.instance.comparison.journal.status()).reports;
  try {
    await arm(env);
    const a1 = await commit('ta', 'a1'), b1 = await commit('tb', 'b1');
    const heldA = post(env, 'ta', result(a1, 'A one'));
    await gate.waitForReady(heldA);
    // B is a separate thread: it is answered and bound while A is held at the hub.
    const bAnswer = await post(env, 'tb', result(b1, 'B one'));
    assert.equal(bAnswer.status, 200, JSON.stringify(bAnswer.body));
    let reports = await state(env);
    const b = reports.find(r => r.scope.thread_id === 'tb'), a = reports.find(r => r.scope.thread_id === 'ta');
    assert.equal(b.result_id, b.delivery_id); assert.equal(bAnswer.body.id, b.delivery_id); assert.equal(a.result_id, null);
    // A's next result is journaled at once but does not overtake a1 or send while a1 is in flight.
    const a2 = await commit('ta', 'a2');
    const second = await post(env, 'ta', result(a2, 'A two'));
    assert.equal(second.status, 202); assert.equal(second.body.spooled, true);
    assert.equal(hub.calls.filter(call => call.thread === 'ta').length, 1);
    // The hub already has a1; the reply is lost.
    gate.release(); const first = await heldA; assert.equal(first.status, 202); assert.equal(first.body.spooled, true);
    reports = await state(env);
    assert.equal(reports.filter(r => r.scope.thread_id === 'ta' && !r.result_id).length, 2);
    assert.equal(hub.applied.size, 2);
    // Restart: the reports are replayed from disk with the same identities, one hub application each.
    await env.close(); lost = false; env = await service(root, { config, realGit: true }); await arm(env);
    await env.instance.drainSpool('cards');
    reports = await state(env);
    assert.equal(reports.length, 3); assert.ok(reports.every(r => r.result_id === r.delivery_id), JSON.stringify(reports.map(r => [r.scope.thread_id, r.result_id])));
    const aIds = reports.filter(r => r.scope.thread_id === 'ta').map(r => r.delivery_id);
    assert.deepEqual(hub.calls.filter(call => call.thread === 'ta').map(call => call.id), [aIds[0], aIds[0], aIds[1]]);
    assert.equal(hub.applied.size, 3); assert.equal(new Set(hub.calls.map(call => call.id)).size, 3);
    const total = hub.calls.length; await env.instance.drainSpool('cards'); assert.equal(hub.calls.length, total);
    assert.equal(JSON.stringify(hub.calls).includes('A one'), false);
  } finally { gate.release(); await env.close(); await hub.close(); }
});

test('staged clear keeps its exact identity and generation, holds for an unrelated or missing open, and ends once after a lost reply and restart', async () => {
  const root = await temp(); const calls = []; const opened = new Set(); const applied = new Set(); let lose = false;
  const hub = http.createServer((request, response) => {
    if (request.method !== 'POST' || request.url !== '/api/machine/events') {
      response.writeHead(404); response.end(); return;
    }
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const event = JSON.parse(body); calls.push(event);
      if (event.type === 'prompt') opened.add(`${event.legacy_prompt_id}:${event.pane_generation}`);
      let answer = { ok: true };
      if (event.type === 'prompt-cleared') {
        const matched = opened.has(`${event.legacy_prompt_id}:${event.pane_generation}`) || applied.has(event.delivery_id);
        if (matched) applied.add(event.delivery_id);
        answer = { delivery_id: event.delivery_id, legacy_prompt_id: event.legacy_prompt_id, ...(matched ? { applied: true } : { staged: true }) };
        if (matched && lose) { request.socket.destroy(); return; }
      }
      response.writeHead(200, { 'content-type': 'application/json' }); response.end(JSON.stringify(answer));
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const config = { hub_url: `http://127.0.0.1:${hub.address().port}` };
  const staged = e => path.join(e.state, 'spool', 'staged-clears');
  let env = await service(root, { config });
  try {
    const unrelated = await fetch(`${config.hub_url}/unrelated`, { signal: AbortSignal.timeout(5000) });
    assert.equal(unrelated.status, 404);
    const clear = await env.instance.spool('events', { type: 'prompt-cleared', legacy_prompt_id: 'p1', pane_generation: 7, session: 'wc-t-lead', thread_id: 't', prepared: true });
    const clears = () => calls.filter(event => event.type === 'prompt-cleared');
    await env.instance.spool('events', { type: 'ready', session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events');
    // The clear left the ordinary FIFO and the event behind it was not held up.
    assert.ok(calls.some(event => event.type === 'ready'));
    assert.deepEqual(await fs.readdir(staged(env)), [path.basename(clear.file)]); assert.deepEqual(await fs.readdir(path.join(env.state, 'spool', 'events')), []);
    // An unrelated prompt (another ID, another generation) and repeated passes without a match change nothing.
    for (const open of [{ legacy_prompt_id: 'other', pane_generation: 7 }, { legacy_prompt_id: 'p1', pane_generation: 6 }]) {
      await env.instance.spool('events', { type: 'prompt', notification_type: 'permission_prompt', session: 'wc-t-lead', thread_id: 't', prepared: true, ...open });
      await env.instance.drainSpool('events'); await env.instance.drainSpool('staged-clears'); await env.instance.drainSpool('staged-clears');
    }
    assert.deepEqual(await fs.readdir(staged(env)), [path.basename(clear.file)]);
    assert.ok(clears().length >= 3); assert.ok(clears().every(event => event.delivery_id === clear.payload.delivery_id && event.pane_generation === 7 && event.legacy_prompt_id === 'p1'));
    assert.equal(applied.size, 0);
    // The matching open arrives, but the hub's terminal reply is lost, and the service restarts.
    await env.instance.spool('events', { type: 'prompt', notification_type: 'permission_prompt', legacy_prompt_id: 'p1', pane_generation: 7, session: 'wc-t-lead', thread_id: 't', prepared: true });
    await env.instance.drainSpool('events'); lose = true;
    await env.instance.drainSpool('staged-clears');
    assert.equal(applied.size, 1); assert.deepEqual(await fs.readdir(staged(env)), [path.basename(clear.file)]);
    await env.close(); lose = false; env = await service(root, { config });
    await env.instance.drainSpool('staged-clears');
    // The replay is the original clear and ends it terminally, once.
    assert.deepEqual(await fs.readdir(staged(env)), []); assert.deepEqual([...applied], [clear.payload.delivery_id]);
    const total = calls.length; await env.instance.drainSpool('staged-clears'); await env.instance.drainSpool('events'); assert.equal(calls.length, total);
  } finally { await env.close(); await closeHttpServer(hub); }
});

test('journal relay takes one report from each waiting thread before a long queue sends its second', async () => {
  const root = await temp(); const hub = await journalHub();
  const reports = ['a1', 'a2', 'a3', 'a4', 'a5', 'b1', 'c1', 'd1'].map((id, i) => stubReport(id, i + 1));
  const env = await service(root, { config: { hub_url: hub.url } }); const restore = stubJournal(env, reports);
  try {
    await env.instance.drainSpool('cards');
    const order = hub.calls.map(call => call.id);
    assert.deepEqual(new Set(order.slice(0, 4)), new Set(['a1', 'b1', 'c1', 'd1']), order.join());
    assert.deepEqual(order.filter(id => id[0] === 'a'), ['a1', 'a2', 'a3', 'a4', 'a5']);
    assert.ok(hub.peak() <= 2);
  } finally { restore(); await env.close(); await hub.close(); }
});

test('Codex original-turn reader requires exact raw source and ignores later answers', async () => {
  const { readOriginalTurn } = require('../../connectors/codex/original-turn');
  const root = await temp();
  const file = path.join(root, 'sessions', '2026', 'rollout-original-session.jsonl');
  const args = { accountDir: root, file, sessionId: 'original-session', turnId: 'original-turn', cwd: '/checkout' };
  const row = (type, payload) => JSON.stringify({ type, payload }) + '\n';
  const meta = row('session_meta', { id: 'original-session', cwd: '/checkout' });
  const start = row('event_msg', { type: 'task_started', turn_id: 'original-turn' });
  const finish = row('event_msg', { type: 'task_complete', turn_id: 'original-turn', last_agent_message: 'original report' });
  const later = row('event_msg', { type: 'task_started', turn_id: 'later' })
    + row('event_msg', { type: 'task_complete', turn_id: 'later', last_agent_message: 'later answer' });
  assert.equal((await readOriginalTurn(args)).state, 'pending');
  await write(file, meta + start);
  assert.equal((await readOriginalTurn(args)).state, 'pending');
  await write(file, meta + start + finish + later);
  assert.deepEqual(await readOriginalTurn(args), { state: 'found', text: 'original report' });
  assert.equal((await readOriginalTurn({ ...args, baseline: Buffer.byteLength(meta + start) })).state, 'unresolved');
  assert.equal((await readOriginalTurn({ ...args, baseline: 1 })).state, 'unresolved');
  assert.equal((await readOriginalTurn({ ...args, sourceIdentity: { dev: -1, ino: -1 } })).state, 'unresolved');
  await write(file, meta + finish + later);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
  await write(file, meta + start + row('event_msg', { type: 'task_complete', turn_id: 'original-turn' }) + later);
  assert.equal((await readOriginalTurn(args)).state, 'pending');
  await write(file, row('session_meta', { id: 'original-session', session_id: 'other-session', cwd: '/checkout' }) + start + finish + later);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
  await write(file, row('session_meta', { id: 'other-session', cwd: '/checkout' }) + start + finish + later);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
  await write(file, meta + start + row('event_msg', { type: 'task_complete', turn_id: 'later', last_agent_message: 'wrong' }) + finish);
  assert.equal((await readOriginalTurn(args)).state, 'unresolved');
});

test('legacy verifier Stop preserves its original delivery across competing hooks and restart', async () => {
  const root = await temp(), hub = await hubServer();
  const config = { hub_url: hub.url };
  let env = await service(root, { pane: readyCodex, config });
  const verifierThread = 'originalreport';
  const reporter = 'wc-originalreport-verifier';
  const token = 'verifier-token';
  const auth = { 'x-wheelchair-session-token': token };
  const revision = 'a'.repeat(40);
  const binding = {
    run_id: 'run', approval_id: 'approval', role: 'verifier', reporter, attempt_id: 'attempt',
    started_by: 'wc-originalreport-sub-lead', revision, round_id: 'round', slot: 1, pass: 1,
  };
  const originalId = crypto.randomUUID();
  const row = (type, payload) => JSON.stringify({ type, payload }) + '\n';
  const events = () => hub.calls.filter(call => call.path.endsWith('/events')).map(call => JSON.parse(call.body));
  try {
    await start(env, { thread_id: verifierThread, role: 'verifier', name: reporter, cli: 'codex', token });
    const session = env.instance.sessions[reporter];
    session.account_dir = path.join(root, 'account');
    session.attempt_id = binding.attempt_id;
    session.started_by = binding.started_by;
    session.comparison_build = { mode: 'comparison', run_id: binding.run_id, approval_id: binding.approval_id };
    session.comparison_report = { revision, round_id: binding.round_id, slot: 1, pass: 1, slot_count: 1 };
    await env.instance.persistSessions();
    await start(env, { thread_id: 'otherowner', token: 'other-token' });
    const rollout = path.join(session.account_dir, 'sessions', '2026', 'rollout-provider-session.jsonl');
    const stop = (turn, overrides = {}) => ({
      type: 'turn-ended', 'thread-id': 'provider-session', 'turn-id': turn,
      'input-messages': ['[wc:role] Role: verifier\nCheck the build.'],
      session_instance: session.session_instance, origin: { account: session.account, generation: session.pane_generation },
      ...overrides,
    });
    const spoolDir = path.join(env.state, 'spool', 'events');
    const stage = async (turn, deliveryId, offset, overrides = {}) => {
      const filename = `${String(Date.now() + offset).padStart(15, '0')}-${deliveryId}.json`;
      await write(path.join(spoolDir, filename), JSON.stringify({ ...stop(turn, overrides), session: reporter }));
    };
    session.managed_turn = { suppressed_turn_ids: ['suppressed'] };
    // Keep the older original staged until the competing live POST has arrived.
    const drain = env.instance.drainSpool.bind(env.instance);
    env.instance.drainSpool = async () => {};
    await stage('stale', crypto.randomUUID(), -100, { session_instance: crypto.randomUUID() });
    await stage('suppressed', crypto.randomUUID(), -75);
    await stage('original', originalId, -50);
    const later = await api(env, 'POST', '/v1/agent/hooks', stop('live-later'), auth);
    assert.equal(later.status, 202);
    assert.equal(later.body.deferred, true);
    env.instance.drainSpool = drain;
    await stage('raw-later', crypto.randomUUID(), 0);
    await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended' }, { 'x-wheelchair-session-token': 'other-token' });
    await env.instance.drainSpool('events');
    assert.ok(events().some(event => event.thread_id === 'otherowner' && event.type === 'turn-ended'));
    assert.equal(events().some(event => event.session === reporter && event.type === 'turn-ended'), false);

    const request = { thread_id: verifierThread, session: reporter, event_id: originalId, binding };
    const lookup = (body = request, headers = hubHeader) => api(env, 'POST', '/v1/report-lookup', body, headers);
    assert.equal((await lookup()).body.state, 'pending');
    assert.equal((await lookup(request, auth)).status, 401);
    env.instance.closingThreads.set(verifierThread, 1);
    assert.equal((await api(env, 'POST', '/v1/agent/hooks', stop('archived-later'), auth)).body.ignored, true);
    await env.instance.drainSpool('events');
    assert.equal((await lookup()).body.state, 'unresolved');
    env.instance.closingThreads.delete(verifierThread);
    await write(rollout, '');
    await env.close();
    env = await service(root, { pane: readyCodex, config });
    await write(rollout, '{broken json}\n');
    await env.instance.drainSpool('events');
    assert.equal((await lookup()).body.state, 'pending');

    const turn = (id, answer, marker = '') => row('event_msg', { type: 'task_started', turn_id: id })
      + (marker ? row('event_msg', { type: 'user_message', message: marker }) : '')
      + row('event_msg', { type: 'task_complete', turn_id: id, last_agent_message: answer });
    await write(rollout, row('session_meta', { id: 'provider-session', cwd: session.worktree })
      + turn('original', 'VERDICT: PASSED\nOriginal evidence', '[wc:role] Role: verifier\nCheck the build.')
      + turn('live-later', 'Wrong live answer') + turn('raw-later', 'Wrong replay answer'));
    await env.instance.drainSpool('events');
    const completions = events().filter(event => event.session === reporter && event.type === 'turn-ended');
    assert.equal(completions.length, 1);
    assert.deepEqual(completions[0].report_lookup, { event_id: originalId });
    assert.equal(completions[0].delivery_id, originalId);
    assert.doesNotMatch(JSON.stringify(completions), /Original evidence|Wrong live answer|Wrong replay answer|rollout-provider-session/);
    assert.deepEqual((await lookup()).body, { state: 'found', text: 'VERDICT: PASSED\nOriginal evidence' });
    assert.equal((await lookup({ ...request, binding: { ...binding, slot: 2 } })).body.state, 'unresolved');
    assert.equal((await lookup({ ...request, event_id: crypto.randomUUID() })).body.state, 'unresolved');
  } finally { await env.close(); await hub.close(); }
});

test('legacy verifier Stop exhaustion after a verifier stops relays one observation and retains exact lookup', async () => {
  const root = await temp(), hub = await hubServer();
  const config = { hub_url: hub.url };
  let env = await service(root, { pane: readyCodex, config });
  const threadId = 'exhaustedreport', reporter = 'wc-exhaustedreport-verifier', token = 'exhausted-token';
  const binding = {
    role: 'verifier', reporter, attempt_id: 'exhausted-attempt', started_by: 'wc-exhaustedreport-sub-lead',
    run_id: 'exhausted-run', approval_id: 'approval', revision: 'b'.repeat(40), round_id: 'round', slot: 1, pass: 1,
  };
  const deliveries = () => hub.calls.filter(call => call.path.endsWith('/events'))
    .map(call => ({ ...JSON.parse(call.body), status: call.status })).filter(event => event.session === reporter);
  const row = (type, payload) => JSON.stringify({ type, payload }) + '\n';
  try {
    await start(env, { thread_id: threadId, role: 'verifier', name: reporter, cli: 'codex', token });
    const session = env.instance.sessions[reporter];
    session.account_dir = path.join(root, 'account');
    session.attempt_id = binding.attempt_id;
    session.started_by = binding.started_by;
    session.comparison_build = { mode: 'comparison', run_id: binding.run_id, approval_id: binding.approval_id };
    session.comparison_report = { revision: binding.revision, round_id: binding.round_id, slot: 1, pass: 1, slot_count: 1 };
    session.codex_thread_id = 'bound-session';
    session.source_transcript = path.join(session.account_dir, 'sessions', '2026', 'rollout-bound-session.jsonl');
    await write(session.source_transcript, '');
    await env.instance.persistSessions();

    // Exercise the real notify bridge. Its live POST must adopt the raw spool receipt it staged.
    const packet = JSON.stringify({
      type: 'agent-turn-complete', 'thread-id': 'bound-session', 'turn-id': 'original',
      'last-assistant-message': 'Inline answer must stay private.', transcript_path: session.source_transcript,
    });
    await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.join(__dirname, '../lib/hook-post.js'), env.state, token, 'codex', reporter], {
        env: { ...process.env, TMUX_PANE: '%4', WHEELCHAIR_ACCOUNT: session.account, WHEELCHAIR_PANE_GENERATION: String(session.pane_generation) },
        stdio: ['pipe', 'ignore', 'inherit'],
      });
      trackChild(child);
      child.on('error', reject);
      child.on('exit', code => code === 0 ? resolve() : reject(new Error(`notify exited ${code}`)));
      child.stdin.end(packet);
    });
    await env.instance.drainSpool('events');
    const original = await env.instance.verifierReports.find(threadId, binding);
    assert.equal(original.phase, 'reserved');
    assert.equal(original.launch.pane_id, '%4');
    assert.equal(original.source.turnId, 'original');
    assert.ok(original.source.sourceIdentity?.ino);
    const spoolDir = path.join(env.state, 'spool', 'events');
    assert.deepEqual((await fs.readdir(spoolDir)).filter(name => name.endsWith('.json')), [original.raw_file]);

    session.compacting = { started_at: new Date().toISOString() };
    await env.instance.drainSpool('events');
    assert.ok((await fs.readdir(spoolDir)).includes(original.raw_file));
    session.compacting = null;
    session.status = 'switching';
    session.pane_generation += 1;
    await env.instance.drainSpool('events');
    assert.ok((await fs.readdir(spoolDir)).includes(original.raw_file));
    session.status = 'ready';
    const newer = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended', 'thread-id': 'bound-session', 'turn-id': 'newer-pane-turn',
      session_instance: session.session_instance, origin: { account: session.account, generation: session.pane_generation },
    }, { 'x-wheelchair-session-token': token });
    assert.equal(newer.body.ignored, true);
    assert.equal((await env.instance.verifierReports.find(threadId, binding)).event_id, original.event_id);
    session.status = 'stopped';
    session.stopped_at = new Date().toISOString();
    await env.instance.persistSessions();
    await env.close();
    env = await service(root, { pane: readyCodex, config });
    env.instance.verifierReports.now = () => original.retry_until - 1;
    await env.instance.drainSpool('events');
    assert.ok((await fs.readdir(spoolDir)).includes(original.raw_file));
    assert.equal(deliveries().some(event => ['turn-ended', 'verifier-report-unresolved'].includes(event.type)), false);

    await write(session.source_transcript, '{unreadable}\n');
    let time = original.retry_until + 1;
    env.instance.verifierReports.now = () => time;
    hub.setStatus(503);
    await env.instance.drainSpool('events');
    const observation = deliveries().find(event => event.type === 'verifier-report-unresolved');
    assert.equal(observation.status, 503);
    assert.notEqual(observation.delivery_id, original.event_id);
    assert.deepEqual(observation.report_lookup, { event_id: original.event_id });
    assert.deepEqual(observation.binding, binding);
    assert.equal(observation.session_instance, session.session_instance);
    assert.equal(Object.hasOwn(observation, 'turn_end_seq'), false);
    assert.doesNotMatch(JSON.stringify(observation), /Inline answer|rollout-bound-session|\{unreadable\}/);
    assert.equal((await fs.readdir(spoolDir)).some(name => name === original.raw_file), false);
    assert.equal(env.instance.sessions[reporter].turn_end_seq || 0, 0);

    await env.close();
    hub.setStatus(200);
    env = await service(root, { pane: readyCodex, config });
    env.instance.verifierReports.now = () => time;
    const resumed = await env.instance.verifierReports.find(threadId, binding);
    assert.equal(resumed.notice.acknowledged, true);
    const late = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended', 'thread-id': 'bound-session', 'turn-id': 'later', 'last-assistant-message': 'Wrong answer',
      session_instance: session.session_instance, origin: { account: session.account, generation: session.pane_generation },
    }, { 'x-wheelchair-session-token': token });
    assert.equal(late.status, 202);
    const notices = deliveries().filter(event => event.type === 'verifier-report-unresolved');
    assert.ok(notices.some(event => event.status === 200));
    assert.deepEqual(new Set(notices.map(event => event.delivery_id)), new Set([observation.delivery_id]));

    const request = { thread_id: threadId, session: reporter, event_id: original.event_id, binding };
    const lookup = (body = request) => api(env, 'POST', '/v1/report-lookup', body, hubHeader);
    assert.equal((await lookup()).body.state, 'unresolved');
    assert.equal((await lookup({ ...request, event_id: observation.delivery_id })).body.state, 'unresolved');
    const turn = (turn_id, last_agent_message) => row('event_msg', { type: 'task_started', turn_id })
      + row('event_msg', { type: 'task_complete', turn_id, last_agent_message });
    await write(session.source_transcript, row('session_meta', { id: 'bound-session', cwd: session.worktree })
      + turn('original', 'Bound original report') + turn('later', 'Later report'));
    time = resumed.next_probe_at + 1;
    await env.instance.verifierReports.tick();
    assert.ok((await env.instance.verifierReports.find(threadId, binding)).proof?.digest);
    assert.deepEqual((await lookup({ ...request, file: path.join(root, 'wrong.jsonl') })).body, { state: 'found', text: 'Bound original report' });
    assert.equal(deliveries().some(event => event.type === 'turn-ended'), false);
    time = resumed.expires_at;
    assert.deepEqual((await lookup()).body, { state: 'unresolved', reason: 'Original source recovery expired.' });
    const expired = await env.instance.verifierReports.find(threadId, binding);
    assert.equal(expired.event_id, original.event_id);
    assert.equal(expired.phase, 'expired');
    assert.equal(expired.source, undefined);
  } finally { await env.close(); await hub.close(); }
});

test('launch replies before a same-thread ready callback can acquire the hub lock', { timeout: 15000 }, async () => {
  const env = await service(await temp());
  let release, started;
  const pending = new Promise(resolve => { release = resolve; });
  const attempted = new Promise(resolve => { started = resolve; });
  const original = env.instance.drainSpool.bind(env.instance);
  env.instance.drainSpool = async kind => {
    if (kind !== 'events') return original(kind);
    started();
    await pending;
  };
  // Simulate the hub holding the thread lock until POST /sessions answers.
  // The timer only bounds a regression that would otherwise deadlock teardown.
  const fallback = setTimeout(release, 8000);
  let released = false;
  pending.then(() => { released = true; });
  try {
    const lead = await start(env);
    assert.equal(lead.status, 'ready');
    await attempted;
    assert.equal(released, false, 'launch waited for its own event');
    const dir = path.join(env.state, 'spool', 'events');
    const files = (await fs.readdir(dir)).filter(file => file.endsWith('.json'));
    const saved = await Promise.all(files.map(async file => JSON.parse(await fs.readFile(path.join(dir, file), 'utf8'))));
    assert.equal(saved.filter(event => event.type === 'ready' && event.session === lead.name).length, 1);
  } finally {
    clearTimeout(fallback);
    release();
    await env.close();
  }
});

test('one event spool pass reads each large payload once for scheduling and once for dispatch', async t => {
  const stateDir = await temp();
  const machine = new MachineService({ stateDir, win: noWsl });
  machine.config = { hub_url: 'http://unused.invalid' };
  machine.startingUp = false;
  const dir = path.join(stateDir, 'spool', 'events');
  await fs.mkdir(dir, { recursive: true });
  const count = 27;
  for (let i = 0; i < count; i++) await machine.spool('events',
    { prepared: true, thread_id: 'test', order: i, text: 'x'.repeat(256 * 1024) });
  const read = fs.readFile;
  let reads = 0;
  t.mock.method(fs, 'readFile', async (file, ...args) => {
    if (typeof file === 'string' && path.dirname(file) === dir) reads++;
    return read(file, ...args);
  });
  const sent = [];
  machine.drainSpoolNow = async (kind, file) => {
    const target = path.join(dir, file);
    sent.push(JSON.parse(await fs.readFile(target, 'utf8')).order);
    await fs.unlink(target);
    if (sent.length === 2) await machine.spool(kind, { prepared: true, thread_id: 'test', order: count });
  };
  const start = performance.now();
  await machine.drainSpool('events');
  t.diagnostic(JSON.stringify({ files: sent.length, reads, elapsedMs: Math.round(performance.now() - start) }));
  assert.deepEqual(sent, Array.from({ length: count + 1 }, (_, i) => i));
  assert.equal(reads, 2 * sent.length);
});

test('an event with changed ownership cannot use the earlier thread reservation', async () => {
  const stateDir = await temp();
  const machine = new MachineService({ stateDir, win: noWsl });
  machine.config = { hub_url: 'http://unused.invalid' };
  const queued = await machine.spool('events', { prepared: true, thread_id: 'new' });
  for (const old of [null, 'prior']) {
    assert.equal(await machine.drainSpoolNow('events', path.basename(queued.file), old), 'reroute');
    assert.deepEqual(JSON.parse(await fs.readFile(queued.file, 'utf8')), queued.payload);
  }
});

test('failed worker launch removes its newly created orphan worktree and branch', async () => {
  const root = await temp();
  const repo = path.join(root, 'repo');
  const origin = path.join(root, 'origin.git');
  await fs.mkdir(repo, { recursive: true });
  const git = args => {
    const res = require('node:child_process').spawnSync('/usr/bin/git', args, { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr);
    return res.stdout.trim();
  };
  git(['init', '--bare', origin]);
  git(['init', '--initial-branch=main', repo]);
  git(['-C', repo, 'config', 'user.name', 'Test']);
  git(['-C', repo, 'config', 'user.email', 'test@example.test']);
  await write(path.join(repo, 'README.md'), 'hello\n');
  git(['-C', repo, 'add', '.']);
  git(['-C', repo, 'commit', '-m', 'init']);
  git(['-C', repo, 'remote', 'add', 'origin', origin]);
  git(['-C', repo, 'push', '-u', 'origin', 'main']);

  const env = await service(root, { realGit: true });
  try {
    const lead = await start(env, { cli: 'codex', role: 'lead', thread_id: 'orphan', token: 'lead-tok', project_dir: repo, project: 'repo' });
    const workerBranch = 'wc/orphan/w-fail';
    const workerWorktree = path.join(env.state, 'worktrees', 'repo', 'orphan-w-fail');
    const result = await api(env, 'POST', '/v1/sessions', {
      role: 'worker',
      cli: 'codex',
      thread_id: 'orphan',
      token: 'worker-tok',
      started_by: lead.name,
      project_dir: repo,
      project: 'repo',
      branch: workerBranch,
      from_branch: lead.branch,
      worktree: workerWorktree,
      required_native_protocol: 1,
    }, hubHeader);
    assert.equal(result.status, 409, JSON.stringify(result.body));
    await assert.rejects(fs.stat(workerWorktree), { code: 'ENOENT' });
    const branchCheck = require('node:child_process').spawnSync('/usr/bin/git', ['-C', repo, 'rev-parse', '--verify', `refs/heads/${workerBranch}`], { encoding: 'utf8' });
    assert.notEqual(branchCheck.status, 0, 'orphan worker branch should be deleted');
  } finally {
    await env.close();
  }
});
