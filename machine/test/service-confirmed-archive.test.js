'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const crypto = require('node:crypto');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { MachineService } = require('../service.js');
const { makeTemp, trackChild } = require('../../test-support/run-dir');
const { closeHttpServer } = require('../../test-support/http-teardown');
const ownership = require('../../test-support/process-ownership');
const {
  noWsl, createMockGate, hubHeader, agentHeader, readyAuto, readyClaude, trustDialog, readyCodex,
  temp, write, port, fakeBin, hubServer, restoreEnv, withEnv, service, api, start, log, git, project,
  startedWorktree, confirm, settled, release, fastDrain, restartOf, nap, waitFor,
} = require('./helpers/service-fixture');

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

test('confirmed archive reports a legacy retirement without an engine as Unity', async () => {
  const root = await temp(); const env = fastDrain(await service(root, { realGit: true })); try {
    const id = 'cf-old-retire'; const { worktree } = await startedWorktree(env, root, id);
    env.instance.win.archiveCheck = () => ({ pending: [] });
    env.instance.win.archiveFailed = () => [{ worktree, copy: path.join(root, 'copy'), retire: true, reason: 'Editor remains open.' }];
    env.instance.win.archiveFinish = async () => {};
    const result = await release(env, id);
    assert.ok(result.body.attention.some(a => a.code === 'unity_open' && /Editor remains open/.test(a.message)), JSON.stringify(result.body));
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
    const recovery = () => restarted.handoff({ action: 'export-state', thread_id: id, project: repo,
      branch, head: sha, repository: 'github.com/fixture/handoff', export_id: 'exp-a', pre_push_remote_tip: null, dispatch_before: 1 });
    assert.deepEqual(await recovery(), { result: 'unknown', drained: false });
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


test('handoff export-state observes only the exact drained export and expires a delayed push', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try {
    const id = '0123456789ab';
    const { repo, worktree } = await startedWorktree(env, root, id);
    const branch = 'wc/' + id, remote = path.join(root, 'origin.git');
    const repository = 'github.com/fixture/handoff', url = 'git@github.com:fixture/handoff.git';
    const ssh = path.join(root, 'test-ssh');
    const writes = path.join(root, 'push-attempted');
    await write(ssh, '#!/bin/sh\ncase "$2" in\n  git-upload-pack*) exec git-upload-pack "$HANDOFF_REMOTE" ;;\n  *) touch "$HANDOFF_WRITES"; exit 1 ;;\nesac\n', 0o755);
    git(['-C', repo, 'remote', 'set-url', 'origin', url]);
    const head = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const moved = git(['-C', repo, 'commit-tree', head + '^{tree}', '-p', head, '-m', 'unrelated movement']).stdout.trim();
    const call = fields => api(env, 'POST', '/v1/handoff', { action: 'export-state', thread_id: id, project: repo,
      branch, head, repository, export_id: 'recovery-1', pre_push_remote_tip: null, dispatch_before: 1, ...fields }, hubHeader);
    const publish = sha => git(['-C', repo, 'push', remote, sha + ':refs/heads/' + branch]);
    await withEnv({ GIT_SSH_COMMAND: ssh, GIT_SSH_VARIANT: 'simple', HANDOFF_REMOTE: remote, HANDOFF_WRITES: writes }, async () => {
      assert.equal((await call({ pre_push_remote_tip: undefined })).status, 422);
      assert.deepEqual((await call()).body, { result: 'unlanded', drained: true, export_id: 'recovery-1', branch, head, repository,
        pre_push_remote_tip: null, dispatch_before: 1, remote_tip: null });
      assert.equal((await call({ dispatch_before: undefined })).body.result, 'unknown');
      assert.equal((await call({ dispatch_before: Date.now() + 60_000 })).body.result, 'unknown');
      assert.equal((await call({ action: 'push', head: undefined, worktree, sha: head })).body.result, 'unknown');
      assert.equal((await call()).body.remote_tip, null);
      publish(head);
      assert.equal((await call()).body.result, 'head-available');
      assert.equal((await call({ pre_push_remote_tip: head })).body.result, 'head-available');
      assert.equal((await call({ head: moved, pre_push_remote_tip: head })).body.result, 'unlanded');
      assert.equal((await call({ repository: 'github.com/fixture/other' })).body.result, 'unknown');
      git(['-C', repo, 'remote', 'set-url', '--push', 'origin', 'git@github.com:fixture/other.git']);
      assert.equal((await call()).body.result, 'unknown');
      git(['-C', repo, 'config', '--unset-all', 'remote.origin.pushurl']);
      publish(moved);
      assert.equal((await call()).body.result, 'unknown');
      await withEnv({ HANDOFF_REMOTE: path.join(root, 'missing.git') }, async () => {
        assert.equal((await call()).body.result, 'unknown');
      });
      await assert.rejects(fs.stat(writes), { code: 'ENOENT' });
    });
  } finally { await env.close(); }
});

test('handoff claim-state proves only a branch-contained exact Linear pickup commit', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try {
    const id = '0123456789ab';
    const { repo, worktree } = await startedWorktree(env, root, id);
    const branch = 'wc/' + id, remote = path.join(root, 'origin.git');
    const parent = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const digest = 'a'.repeat(64);
    const subject = 'handoff: picked up 2027-01-01T12:00:00.000Z 0123abcd';
    const trailer = '\n\nWheelchair-Linear-Pickup: ' + digest;
    const commit = (base, message, tree = base + '^{tree}') => git(['-C', repo, 'commit-tree', tree, '-p', base, '-m', message]).stdout.trim();
    const publish = sha => git(['-C', repo, 'push', remote, '+' + sha + ':refs/heads/' + branch]);
    const call = (sha, fields) => api(env, 'POST', '/v1/handoff', { action: 'claim-state', thread_id: id, project: repo,
      branch, parent, sha, pickup_digest: digest, ...fields }, hubHeader);
    const pickup = commit(parent, subject + trailer);
    const descendant = commit(pickup, 'work after pickup');
    publish(descendant);
    const proven = (await call(pickup)).body;
    assert.deepEqual(proven, { result: 'landed', remote_tip: descendant, drained: true, pickup_matches: true });
    assert.deepEqual((await call(pickup, { pickup_digest: undefined })).body, { result: 'landed', remote_tip: descendant, drained: true });
    assert.equal((await call(pickup, { pickup_digest: digest.toUpperCase() })).status, 422);
    assert.equal((await call(pickup, { pickup_digest: 'b'.repeat(64) })).body.pickup_matches, undefined);
    assert.equal((await call(pickup, { parent: descendant })).body.pickup_matches, undefined);
    assert.equal((await call(descendant)).body.pickup_matches, undefined);
    publish(parent);
    assert.equal((await call(pickup)).body.pickup_matches, undefined, 'an object in the repo is insufficient');
    const changedTree = git(['-C', repo, 'mktree'], { input: '' }).stdout.trim();
    const candidates = [
      commit(parent, 'ordinary commit' + trailer),
      commit(parent, subject.replace('picked up', 'taken back') + trailer),
      commit(parent, subject + trailer + '\nextra line'),
      commit(parent, subject + trailer, changedTree),
      commit(commit(parent, 'intervening parent'), subject + trailer),
    ];
    for (const candidate of candidates) {
      publish(candidate);
      const state = (await call(candidate)).body;
      assert.equal(state.result, 'landed');
      assert.equal(state.pickup_matches, undefined);
      const moved = (await call(pickup)).body;
      assert.equal(moved.result, 'moved');
      assert.equal(moved.pickup_matches, undefined);
    }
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

