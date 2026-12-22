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

test('GET /v1/status advertises live_restart: 1', async () => {
  const env = await service(await temp());
  try {
    const res = await api(env, 'GET', '/v1/status', undefined, hubHeader);
    assert.equal(res.status, 200);
    assert.equal(res.body.live_restart, 1);
  } finally { await env.close(); }
});

test('restart route refuses wrong thread, role, name, or attempt without kill', async () => {
  const env = await service(await temp());
  try {
    await start(env, { role: 'lead', thread_id: 't1', token: 'tok-1', name: 'wc-t1-lead', restart_attempt: 'att-1', model: 'm-lead' });
    await start(env, { role: 'worker', thread_id: 't1', token: 'tok-w', name: 'wc-t1-worker' });
    const realLive = env.instance.liveTmux.bind(env.instance);
    env.instance.liveTmux = () => new Set([...(realLive() || []), 'wc-unmanaged-lead']);
    const beforeLog = await log(env);

    const wrongThread = await api(env, 'POST', '/v1/sessions/wc-t1-lead/restart', { action: 'stop', thread_id: 'other' }, hubHeader);
    assert.equal(wrongThread.status, 409);

    const wrongRole = await api(env, 'POST', '/v1/sessions/wc-t1-worker/restart', { action: 'stop', thread_id: 't1' }, hubHeader);
    assert.equal(wrongRole.status, 409);

    const unmanaged = await api(env, 'POST', '/v1/sessions/wc-unmanaged-lead/restart', { action: 'stop', thread_id: 'unmanaged' }, hubHeader);
    assert.equal(unmanaged.status, 409);

    const badName = await api(env, 'POST', '/v1/sessions/plain-tmux/restart', { action: 'stop', thread_id: 't1' }, hubHeader);
    assert.equal(badName.status, 400);

    const attemptOnStop = await api(env, 'POST', '/v1/sessions/wc-t1-lead/restart', { action: 'stop', thread_id: 't1', restart_attempt: 'att-1' }, hubHeader);
    assert.equal(attemptOnStop.status, 400);

    const wrongAttempt = await api(env, 'POST', '/v1/sessions/wc-t1-lead/restart', { action: 'inspect', thread_id: 't1', restart_attempt: 'wrong' }, hubHeader);
    assert.equal(wrongAttempt.status, 409);

    const afterLog = await log(env);
    assert.equal(afterLog.slice(beforeLog.length).includes('kill-session'), false);
    assert.equal(env.instance.sessions['wc-t1-lead'].status, 'ready');
  } finally { await env.close(); }
});

test('exact stop pending with terminal still running and unsuccessful stop preserves pending submit state', async () => {
  const env = await service(await temp());
  try {
    await start(env, { role: 'lead', thread_id: 't2', token: 'tok-2', name: 'wc-t2-lead' });
    env.instance.pendingPastes.set('wc-t2-lead', 'pending-paste-text');
    env.instance.acceptedSubmits.set('wc-t2-lead', new Map([['sub-1', { turnEndSeq: 1 }]]));
    env.instance.sessions['wc-t2-lead'].restart_submit = { submit_id: 'rc-0', turn_start_seq: 0, turn_end_seq: null };

    // Terminal still running after kill-session -> state: running, submit state preserved
    env.instance.liveTmux = () => new Set(['wc-t2-lead']);
    const pending = await api(env, 'POST', '/v1/sessions/wc-t2-lead/restart', { action: 'stop', thread_id: 't2' }, hubHeader);
    assert.equal(pending.status, 200);
    assert.equal(pending.body.state, 'running');
    assert.equal(env.instance.sessions['wc-t2-lead'].status, 'ready');
    assert.equal(env.instance.pendingPastes.get('wc-t2-lead'), 'pending-paste-text');
    assert.equal(env.instance.acceptedSubmits.get('wc-t2-lead')?.get('sub-1')?.turnEndSeq, 1);

    // Tmux unavailable -> state: unknown, submit state preserved
    env.instance.liveTmux = () => null;
    const unknown = await api(env, 'POST', '/v1/sessions/wc-t2-lead/restart', { action: 'stop', thread_id: 't2' }, hubHeader);
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.state, 'unknown');
    assert.equal(env.instance.sessions['wc-t2-lead'].status, 'ready');
    assert.equal(env.instance.pendingPastes.get('wc-t2-lead'), 'pending-paste-text');
    assert.equal(env.instance.acceptedSubmits.get('wc-t2-lead')?.get('sub-1')?.turnEndSeq, 1);

    // Exact confirmed stop -> state: stopped, submit state cleared and persisted
    env.instance.liveTmux = () => new Set();
    const confirmed = await api(env, 'POST', '/v1/sessions/wc-t2-lead/restart', { action: 'stop', thread_id: 't2' }, hubHeader);
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.body.state, 'stopped');
    assert.equal(confirmed.body.session.status, 'stopped');
    assert.equal(env.instance.sessions['wc-t2-lead'].status, 'stopped');
    assert.equal(env.instance.pendingPastes.has('wc-t2-lead'), false);
    assert.equal(env.instance.acceptedSubmits.has('wc-t2-lead'), false);
    const persisted = JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'));
    assert.equal(persisted['wc-t2-lead'].status, 'stopped');
    assert.match(await log(env), /kill-session -t =wc-t2-lead/);
  } finally { await env.close(); }
});

test('retire while starting and delayed launch after retirement', async () => {
  const root = await temp();
  const env = await service(root);
  let releasePrep;
  try {
    let enterPrep;
    const prepEntered = new Promise(resolve => { enterPrep = resolve; });
    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => {
      enterPrep();
      await prepWait;
      return origPrepare(...args);
    };

    const worktree = path.join(root, 'work-t3-lead-2');
    await fs.mkdir(worktree, { recursive: true });
    const startReq = api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't3', token: 'tok-3',
      name: 'wc-t3-lead-2', worktree, restart_attempt: 'att-retire', model: 'm-rep',
    }, hubHeader);

    await Promise.race([
      prepEntered,
      startReq.then(result => assert.fail(`launch finished before preparation was held: ${result.status}`)),
    ]);

    env.instance.liveTmux = () => new Set();
    const retiring = await api(env, 'POST', '/v1/sessions/wc-t3-lead-2/restart', {
      action: 'retire', thread_id: 't3', restart_attempt: 'att-retire',
    }, hubHeader);
    assert.equal(retiring.status, 200);
    assert.equal(retiring.body.state, 'starting');

    releasePrep();
    const startRes = await startReq;
    assert.equal(startRes.status, 409);
    assert.equal(env.instance.sessions['wc-t3-lead-2'], undefined);

    const retired = await api(env, 'POST', '/v1/sessions/wc-t3-lead-2/restart', {
      action: 'retire', thread_id: 't3', restart_attempt: 'att-retire',
    }, hubHeader);
    assert.equal(retired.status, 200);
    assert.equal(retired.body.state, 'retired');

    // Delayed POST for the same retired replacement is fenced, even after reloading service
    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    await reloaded.init();
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't3', token: 'tok-3b', name: 'wc-t3-lead-2', worktree, restart_attempt: 'att-retire' }),
      err => err.status === 409
    );
    assert.equal(reloaded.sessions['wc-t3-lead-2'], undefined);
  } finally {
    releasePrep?.();
    await env.close();
  }
});

test('read-only inspect distinguishes preparation, running, and exit', async () => {
  const root = await temp();
  const env = await service(root);
  try {
    const absent = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(absent.status, 200);
    assert.equal(absent.body.state, 'absent');

    let releasePrep;
    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await prepWait; return origPrepare(...args); };

    const worktree = path.join(root, 'work-t4-lead-2');
    await fs.mkdir(worktree, { recursive: true });
    const startReq = api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't4', token: 'tok-4',
      name: 'wc-t4-lead-2', worktree, restart_attempt: 'att-4', model: 'claude-test-model',
    }, hubHeader);

    const deadline = Date.now() + 2000;
    while (!env.instance.startingNames.has('wc-t4-lead-2') && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 10));
    }

    const preparing = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(preparing.status, 200);
    assert.equal(preparing.body.state, 'starting');
    assert.equal(preparing.body.session, undefined);

    env.instance.liveTmux = () => new Set(['wc-t4-lead-2']);
    releasePrep();
    const startRes = await startReq;
    assert.equal(startRes.status, 201);

    const running = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(running.status, 200);
    assert.equal(running.body.state, 'running');
    assert.equal(running.body.session.name, 'wc-t4-lead-2');
    assert.equal(running.body.session.restart_attempt, 'att-4');
    assert.equal(running.body.session.cli, 'claude');
    assert.equal(running.body.session.model, 'claude-test-model');
    assert.ok(running.body.session.account);

    env.instance.liveTmux = () => new Set();
    const exited = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(exited.status, 200);
    assert.equal(exited.body.state, 'stopped');
    assert.equal(exited.body.session.name, 'wc-t4-lead-2');
  } finally { await env.close(); }
});

test('restart-context submit ignores connector-discarded events and locks duplicate receipt to matching forwarded boundary', async () => {
  const root = await temp();
  const svc = new MachineService({ stateDir: root, pasteSettleMs: 0 });
  const session = { name: 'wc-rc-lead', cli: 'codex', status: 'ready', thread_id: 't5', codex_thread_id: 'real-thread' };
  svc.sessions[session.name] = session;
  let rcPane = readyCodex;
  svc.tmux = args => { if (args[0] === 'paste-buffer') rcPane = '› [wc:context restart]\n'; if (args[0] === 'send-keys') rcPane = readyCodex; return { ok: true }; };
  svc.pane = () => rcPane;
  const events = [];
  svc.emitEvent = async event => events.push(event);
  const secret = path.join(root, 'secret');
  await fs.writeFile(secret, 'correct-secret');
  svc.config.secret_file = secret;
  const server = http.createServer((req, res) => svc.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const post = async body => (await fetch(`http://127.0.0.1:${server.address().port}/v1/sessions/wc-rc-lead/submit`, {
    method: 'POST', headers: { ...hubHeader, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })).json();
  try {
    const first = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(first, { ok: true, turn_start_seq: 0 });

    // Connector-discarded terminal event (wrong codex thread-id) increments raw turn_end_seq
    // but must NOT establish a restart-context end boundary.
    const discarded = await svc.hook(session.name, { type: 'turn-ended', 'thread-id': 'other-thread' });
    assert.deepEqual(discarded, { ignored: true });
    assert.equal(session.turn_end_seq, 1);

    const dupAfterDiscard = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(dupAfterDiscard, { ok: true, duplicate: true, turn_start_seq: 0 });

    // Accepted forwarded terminal event establishes the matching boundary.
    const accepted = await svc.hook(session.name, { type: 'turn-ended', 'thread-id': 'real-thread' });
    assert.deepEqual(accepted, { ok: true });
    assert.equal(events.length, 1);
    assert.equal(events[0].turn_end_seq, 2);

    const dupAfterAccept = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(dupAfterAccept, { ok: true, duplicate: true, turn_start_seq: 0, turn_end_seq: 2 });

    // Subsequent turn end does not overwrite the earlier restart-context turn boundary.
    await svc.hook(session.name, { type: 'turn-ended', 'thread-id': 'real-thread' });
    assert.equal(events.length, 2);
    assert.equal(events[1].turn_end_seq, 3);

    const dupAfterLaterTurn = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(dupAfterLaterTurn, { ok: true, duplicate: true, turn_start_seq: 0, turn_end_seq: 2 });

    // Persisted across service reload
    const reloaded = new MachineService({ win: noWsl, stateDir: root, pasteSettleMs: 0 });
    reloaded.tmux = args => { if (args[0] === 'paste-buffer') rcPane = '› [wc:context restart]\n'; return { ok: true, stdout: '' }; };
    reloaded.pane = () => rcPane;
    await reloaded.init();
    assert.deepEqual(await reloaded.submit('wc-rc-lead', '[wc:context restart]', { submitId: 'rc-1', restartContext: true }), {
      ok: true, duplicate: true, turn_start_seq: 0, turn_end_seq: 2,
    });
  } finally {
    await closeHttpServer(server);
  }
});

test('retire fences launches immediately but awaits durable save across overlapping retire and inspect', async () => {
  const root = await temp();
  const env = await service(root);
  let releaseSave;
  try {
    env.instance.liveTmux = () => new Set();
    const worktree = path.join(root, 'work-t6-lead-2');
    await fs.mkdir(worktree, { recursive: true });

    const saveGate = new Promise(resolve => { releaseSave = resolve; });
    let markSaveStarted;
    const saveStarted = new Promise(resolve => { markSaveStarted = resolve; });
    let saveCalls = 0;
    const origPersist = env.instance.persistRetiredRestarts.bind(env.instance);
    env.instance.persistRetiredRestarts = async () => {
      saveCalls++;
      if (saveCalls === 1) {
        markSaveStarted();
        await saveGate;
      }
      return origPersist();
    };

    let settled1 = false;
    let settled2 = false;
    const retire1 = api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'retire', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader).then(res => { settled1 = true; return res; });
    await saveStarted;

    // Late launch is fenced immediately in memory while save is deferred.
    const lateStart = await api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't6', token: 'tok-6',
      name: 'wc-t6-lead-2', worktree, restart_attempt: 'att-defer',
    }, hubHeader);
    assert.equal(lateStart.status, 409);

    let markSecondEntered;
    const secondEntered = new Promise(resolve => { markSecondEntered = resolve; });
    const origEnsure = env.instance.ensureRetiredPersisted.bind(env.instance);
    env.instance.ensureRetiredPersisted = key => {
      const promise = origEnsure(key);
      markSecondEntered();
      return promise;
    };

    // Concurrent repeat retire and read-only inspect must not confirm 'retired' before durability completes.
    const retire2 = api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'retire', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader).then(res => { settled2 = true; return res; });
    await Promise.race([secondEntered, retire2, new Promise((_, reject) => setTimeout(() => reject(new Error('retire2 did not enter persistence')), 2000))]);

    const inspectPending = await api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'inspect', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader);
    assert.equal(inspectPending.status, 200);
    assert.equal(inspectPending.body.state, 'unknown');
    assert.equal(settled1, false);
    assert.equal(settled2, false);

    releaseSave();
    const [res1, res2] = await Promise.all([retire1, retire2]);
    assert.equal(res1.status, 200);
    assert.equal(res1.body.state, 'retired');
    assert.equal(res2.status, 200);
    assert.equal(res2.body.state, 'retired');
    assert.equal(saveCalls, 1);

    const inspectDone = await api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'inspect', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader);
    assert.equal(inspectDone.status, 200);
    assert.equal(inspectDone.body.state, 'retired');

    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    reloaded.liveTmux = () => new Set();
    await reloaded.init();
    assert.deepEqual(await reloaded.restartSession('wc-t6-lead-2', {
      action: 'inspect', thread_id: 't6', restart_attempt: 'att-defer',
    }), { state: 'retired' });
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't6', token: 'tok-6b', name: 'wc-t6-lead-2', worktree, restart_attempt: 'att-defer' }),
      err => err.status === 409
    );
  } finally { releaseSave?.(); await env.close(); }
});

test('failed first retire marker save keeps launch fenced, rejects overlapping/inspect confirmation, and succeeds on retry', async () => {
  const root = await temp();
  const env = await service(root);
  let rejectFirst;
  try {
    env.instance.liveTmux = () => new Set();
    const worktree = path.join(root, 'work-t7-lead-2');
    await fs.mkdir(worktree, { recursive: true });

    const firstGate = new Promise((_, reject) => { rejectFirst = reject; });
    let markFirstStarted;
    const firstStarted = new Promise(resolve => { markFirstStarted = resolve; });
    let saveCalls = 0;
    const origPersist = env.instance.persistRetiredRestarts.bind(env.instance);
    env.instance.persistRetiredRestarts = async () => {
      saveCalls++;
      if (saveCalls === 1) {
        markFirstStarted();
        return firstGate;
      }
      return origPersist();
    };

    const retire1 = api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'retire', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    await firstStarted;

    let markSecondEntered;
    const secondEntered = new Promise(resolve => { markSecondEntered = resolve; });
    const origEnsure = env.instance.ensureRetiredPersisted.bind(env.instance);
    env.instance.ensureRetiredPersisted = key => {
      const promise = origEnsure(key);
      markSecondEntered();
      return promise;
    };

    const retire2 = api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'retire', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    await Promise.race([secondEntered, retire2, new Promise((_, reject) => setTimeout(() => reject(new Error('retire2 did not enter persistence')), 2000))]);

    rejectFirst(new Error('disk write failed'));
    const [res1, res2] = await Promise.all([retire1, retire2]);
    assert.equal(res1.status, 500);
    assert.equal(res2.status, 500);
    assert.equal(saveCalls, 1);

    // Marker is not on disk yet, inspect does not return retired, and in-memory fence holds.
    await assert.rejects(fs.readFile(env.instance.retiredRestartsPath, 'utf8'), err => err.code === 'ENOENT');
    const inspectAfterFail = await api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'inspect', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(inspectAfterFail.status, 200);
    assert.equal(inspectAfterFail.body.state, 'unknown');

    const lateStart = await api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't7', token: 'tok-7',
      name: 'wc-t7-lead-2', worktree, restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(lateStart.status, 409);

    // Repeat retirement retries persistence and confirms retired once saved.
    const retry = await api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'retire', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.state, 'retired');
    assert.equal(saveCalls, 2);

    const inspectAfterRetry = await api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'inspect', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(inspectAfterRetry.status, 200);
    assert.equal(inspectAfterRetry.body.state, 'retired');

    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    reloaded.liveTmux = () => new Set();
    await reloaded.init();
    assert.deepEqual(await reloaded.restartSession('wc-t7-lead-2', {
      action: 'inspect', thread_id: 't7', restart_attempt: 'att-fail',
    }), { state: 'retired' });
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't7', token: 'tok-7b', name: 'wc-t7-lead-2', worktree, restart_attempt: 'att-fail' }),
      err => err.status === 409
    );
  } finally { rejectFirst?.(new Error('cleanup')); await env.close(); }
});

test('ordinary untagged start retry and cancellation stay compatible while restart-tagged incarnations enforce identity', async () => {
  const root = await temp();
  const env = await service(root);
  let releasePrep;
  try {
    // Legacy persisted record without role still allows ordinary untagged retry (201),
    // but rejects a restart-tagged request (409).
    env.instance.sessions['wc-legacy-worker'] = {
      name: 'wc-legacy-worker', cli: 'claude', thread_id: 'legacy-t', token: 'tok-leg', status: 'ready',
    };
    const legacyRetry = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-legacy-worker', role: 'worker', cli: 'claude', thread_id: 'legacy-t', token: 'tok-leg',
    }, hubHeader);
    assert.equal(legacyRetry.status, 201);
    assert.equal(legacyRetry.body.name, 'wc-legacy-worker');

    const taggedOnLegacy = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-legacy-worker', role: 'lead', cli: 'claude', thread_id: 'legacy-t', token: 'tok-leg', restart_attempt: 'att-leg',
    }, hubHeader);
    assert.equal(taggedOnLegacy.status, 409);

    // Restart-tagged existing session rejects untagged retry and mismatched restart_attempt (409),
    // while matching restart_attempt retries idempotently (201).
    const taggedWorktree = path.join(root, 'work-tagged');
    await fs.mkdir(taggedWorktree, { recursive: true });
    const taggedStart = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8',
      worktree: taggedWorktree, restart_attempt: 'att-8',
    }, hubHeader);
    assert.equal(taggedStart.status, 201);

    const untaggedOnTagged = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8', worktree: taggedWorktree,
    }, hubHeader);
    assert.equal(untaggedOnTagged.status, 409);

    const wrongAttemptOnTagged = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8',
      worktree: taggedWorktree, restart_attempt: 'att-other',
    }, hubHeader);
    assert.equal(wrongAttemptOnTagged.status, 409);

    const sameTaggedRetry = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8',
      worktree: taggedWorktree, restart_attempt: 'att-8',
    }, hubHeader);
    assert.equal(sameTaggedRetry.status, 201);

    // Ordinary untagged in-flight start: tracks startingMeta for restart route validation,
    // allows untagged retry to join, rejects tagged retry (409), and returns 400 on ordinary cancellation.
    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await prepWait; return origPrepare(...args); };

    const ordinaryWorktree = path.join(root, 'work-ord');
    await fs.mkdir(ordinaryWorktree, { recursive: true });
    const first = api(env, 'POST', '/v1/sessions', {
      name: 'wc-ord-lead', role: 'lead', cli: 'claude', thread_id: 't-ord', token: 'tok-ord', worktree: ordinaryWorktree,
    }, hubHeader);
    const deadline = Date.now() + 2000;
    while (!env.instance.startingNames.has('wc-ord-lead') && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 10));
    }
    assert.ok(env.instance.startingNames.has('wc-ord-lead'));
    assert.equal(env.instance.startingMeta.get('wc-ord-lead')?.thread_id, 't-ord');

    const wrongThreadStop = await api(env, 'POST', '/v1/sessions/wc-ord-lead/restart', {
      action: 'stop', thread_id: 'wrong-thread',
    }, hubHeader);
    assert.equal(wrongThreadStop.status, 409);

    const taggedJoin = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-ord-lead', role: 'lead', cli: 'claude', thread_id: 't-ord', token: 'tok-ord',
      worktree: ordinaryWorktree, restart_attempt: 'att-ord',
    }, hubHeader);
    assert.equal(taggedJoin.status, 409);

    const untaggedJoin = api(env, 'POST', '/v1/sessions', {
      name: 'wc-ord-lead', role: 'lead', cli: 'claude', thread_id: 't-ord', token: 'tok-ord', worktree: ordinaryWorktree,
    }, hubHeader);
    releasePrep();
    const [firstRes, joinedRes] = await Promise.all([first, untaggedJoin]);
    assert.equal(firstRes.status, 201);
    assert.equal(joinedRes.status, 201);

    // Ordinary untagged cancellation returns 400.
    env.instance.cancelledStarts.add('wc-cancel-lead');
    const cancelled = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-cancel-lead', role: 'lead', cli: 'claude', thread_id: 't-cancel', token: 'tok-cancel', worktree: ordinaryWorktree,
    }, hubHeader);
    assert.equal(cancelled.status, 400);
    assert.equal(cancelled.body.error, 'session start was cancelled');
  } finally { releasePrep?.(); await env.close(); }
});

test('stale retire waking after gated save refuses different in-flight or started incarnation and keeps original durable fence', async () => {
  const root = await temp();
  const env = await service(root);
  let releaseSave1;
  let releaseSave2;
  let releasePrep;
  try {
    const worktree = path.join(root, 'work-t9-lead-2');
    await fs.mkdir(worktree, { recursive: true });

    let saveCalls = 0;
    let markSave1Started;
    const save1Started = new Promise(resolve => { markSave1Started = resolve; });
    const save1Gate = new Promise(resolve => { releaseSave1 = resolve; });
    let markSave2Started;
    const save2Started = new Promise(resolve => { markSave2Started = resolve; });
    const save2Gate = new Promise(resolve => { releaseSave2 = resolve; });
    const origPersist = env.instance.persistRetiredRestarts.bind(env.instance);
    env.instance.persistRetiredRestarts = async () => {
      saveCalls++;
      if (saveCalls === 1) {
        markSave1Started();
        await save1Gate;
      } else if (saveCalls === 2) {
        markSave2Started();
        await save2Gate;
      }
      return origPersist();
    };

    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await prepWait; return origPrepare(...args); };

    // Case 1: old attempt starts retiring while absent; during gated save, a different attempt enters start.
    const retireOld = api(env, 'POST', '/v1/sessions/wc-t9-lead-2/restart', {
      action: 'retire', thread_id: 't9', restart_attempt: 'att-old',
    }, hubHeader);
    await save1Started;

    const startNew = api(env, 'POST', '/v1/sessions', {
      name: 'wc-t9-lead-2', role: 'lead', cli: 'claude', thread_id: 't9', token: 'tok-new',
      worktree, restart_attempt: 'att-new',
    }, hubHeader);
    const deadline = Date.now() + 2000;
    while (!env.instance.startingNames.has('wc-t9-lead-2') && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 10));
    }
    assert.ok(env.instance.startingNames.has('wc-t9-lead-2'));

    releaseSave1();
    const retireOldRes = await retireOld;
    assert.equal(retireOldRes.status, 409);
    assert.match(retireOldRes.body.error, /restart_attempt mismatch/);
    assert.equal(env.instance.cancelledStarts.has('wc-t9-lead-2'), false);

    releasePrep();
    const startNewRes = await startNew;
    assert.equal(startNewRes.status, 201);
    assert.equal(startNewRes.body.restart_attempt, 'att-new');
    assert.equal(env.instance.sessions['wc-t9-lead-2']?.restart_attempt, 'att-new');

    // Original fence is durably preserved, both in memory and after reload.
    const lateOldStart = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t9-lead-2', role: 'lead', cli: 'claude', thread_id: 't9', token: 'tok-old',
      worktree, restart_attempt: 'att-old',
    }, hubHeader);
    assert.equal(lateOldStart.status, 409);
    assert.match(lateOldStart.body.error, /retired/);

    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    reloaded.liveTmux = () => new Set();
    await reloaded.init();
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't9', token: 'tok-old-2', name: 'wc-t9-lead-2', worktree, restart_attempt: 'att-old' }),
      err => err.status === 409 && /retired/.test(err.message)
    );

    // Case 2: during gated save, a nonmatching lead finishes starting (session exists) and an unmanaged tmux appears.
    const retireOther = api(env, 'POST', '/v1/sessions/wc-t10-lead-2/restart', {
      action: 'retire', thread_id: 't10', restart_attempt: 'att-10-old',
    }, hubHeader);
    await save2Started;

    const otherLeadStart = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t10-lead-2', role: 'lead', cli: 'claude', thread_id: 't10-other', token: 'tok-other',
      worktree,
    }, hubHeader);
    assert.equal(otherLeadStart.status, 201);

    releaseSave2();
    const retireOtherRes = await retireOther;
    assert.equal(retireOtherRes.status, 409);
    assert.match(retireOtherRes.body.error, /session identity mismatch/);
    assert.equal(env.instance.sessions['wc-t10-lead-2']?.thread_id, 't10-other');
    assert.equal(env.instance.sessions['wc-t10-lead-2']?.status, 'ready');
    assert.equal(env.instance.isDurablyRetired('wc-t10-lead-2', 't10', 'att-10-old'), true);

    // Case 3: unmanaged tmux session appears during gated save while no session/starting exists.
    let releaseSave3;
    const save3Gate = new Promise(resolve => { releaseSave3 = resolve; });
    let markSave3Started;
    const save3Started = new Promise(resolve => { markSave3Started = resolve; });
    env.instance.persistRetiredRestarts = async () => {
      markSave3Started();
      await save3Gate;
      return origPersist();
    };
    let liveSet = new Set();
    env.instance.liveTmux = () => liveSet;
    const retireUnmanaged = api(env, 'POST', '/v1/sessions/wc-t11-lead-2/restart', {
      action: 'retire', thread_id: 't11', restart_attempt: 'att-11-old',
    }, hubHeader);
    await save3Started;
    liveSet = new Set(['wc-t11-lead-2']);
    releaseSave3();
    const retireUnmanagedRes = await retireUnmanaged;
    assert.equal(retireUnmanagedRes.status, 409);
    assert.match(retireUnmanagedRes.body.error, /not a managed lead/);
    assert.equal(env.instance.isDurablyRetired('wc-t11-lead-2', 't11', 'att-11-old'), true);
  } finally {
    releaseSave1?.();
    releaseSave2?.();
    releasePrep?.();
    await env.close();
  }
});

test('codex hook-post subprocess preserves origin and hook_timing on direct POST and raw spool', async t => {
  const root = await temp();
  const state = path.join(root, 'state');
  const received = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      received.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
      res.writeHead(202);
      res.end();
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const listenPort = server.address().port;
  t.after(() => closeHttpServer(server));
  await write(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: listenPort }));

  const threadId = '11111111-2222-4333-8444-555555555555';
  const turnId = '42';
  const hookPayload = JSON.stringify({ type: 'agent-turn-complete', 'thread-id': threadId, 'turn-id': turnId });
  const runBridge = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '../lib/hook-post.js'), state, 'tok', 'codex', 'wc-test-lead'], {
      stdio: ['pipe', 'ignore', 'inherit'],
      env: { ...process.env, WHEELCHAIR_ACCOUNT: 'acct-a', WHEELCHAIR_PANE_GENERATION: '1' },
    });
    trackChild(child);
    child.on('exit', resolve);
    child.on('error', reject);
    child.stdin.end(hookPayload);
  });

  // 1. Direct POST includes both origin and hook_timing
  assert.equal(await runBridge(), 0);
  assert.equal(received.length, 1);
  assert.deepEqual(received[0].body.origin, { account: 'acct-a', generation: 1 });
  assert.equal(received[0].body.hook_timing?.provider, 'codex');
  assert.equal(received[0].body.hook_timing?.provider_event, 'agent-turn-complete');
  assert.equal(received[0].body.hook_timing?.provider_thread_id, threadId);
  assert.equal(received[0].body.hook_timing?.provider_turn_id, turnId);

  // 2. Raw spool when service is unreachable includes both origin and hook_timing
  await closeHttpServer(server);
  assert.equal(await runBridge(), 0);
  const files = await fs.readdir(path.join(state, 'spool', 'events'));
  assert.equal(files.length, 1);
  const spooled = JSON.parse(await fs.readFile(path.join(state, 'spool', 'events', files[0]), 'utf8'));
  assert.equal(spooled.session, 'wc-test-lead');
  assert.deepEqual(spooled.origin, { account: 'acct-a', generation: 1 });
  assert.equal(spooled.hook_timing?.provider, 'codex');
  assert.equal(spooled.hook_timing?.provider_event, 'agent-turn-complete');
  assert.equal(spooled.hook_timing?.provider_thread_id, threadId);
  assert.equal(spooled.hook_timing?.provider_turn_id, turnId);
});

test('raw and spooled hooks carry origin stamps, prove legacy baseline, and pass model_evidence, quota fields, and pane_generation', async t => {
  const root = await temp();
  const codexHome = path.join(root, '.codex');
  const priorCodex = process.env.CODEX_HOME;
  process.env.CODEX_HOME = codexHome;
  t.after(() => { if (priorCodex === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = priorCodex; });
  const rollout = path.join(codexHome, 'sessions', '2026', '12', '05', 'rollout-1-thread-1.jsonl');
  await write(rollout, '{"type":"session_meta"}\n');

  const hub = await hubServer();
  const env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
  const codexAdapter = require('../../connectors/codex/machine');
  const origOnTurnEnded = codexAdapter.onTurnEnded;
  t.after(async () => { codexAdapter.onTurnEnded = origOnTurnEnded; await env.close(); await hub.close(); });

  codexAdapter.onTurnEnded = async () => ({
    model_evidence: { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh' },
    reading: { at: '2026-12-05T00:00:00.000Z', five_hour: { used: 100, resets_at: '2026-12-05T05:00:00.000Z' }, week: null, quota_bucket: 'ordinary', ordinary_allowed: false },
  });

  const started = await start(env, { cli: 'codex', role: 'lead', token: 'alpha', model: 'gpt-5.4' });
  const session = env.instance.sessions[started.name];
  session.codex_thread_id = 'thread-1';
  session.source_transcript = rollout;
  assert.equal(session.pane_generation, 1);

  // 1. Direct live hook gets current account and generation.
  const direct = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', transcript_path: rollout }, { 'x-wheelchair-session-token': 'alpha' });
  assert.equal(direct.status, 202);
  const directEv = JSON.parse(hub.calls.filter(c => c.path.endsWith('/events')).pop().body);
  assert.equal(directEv.pane_generation, 1);
  assert.deepEqual(directEv.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'default-gpt', generation: 1 });
  assert.equal(directEv.reading.quota_bucket, 'ordinary');
  assert.equal(directEv.reading.ordinary_allowed, false);
  assert.equal(session.source_effort, 'xhigh');

  // 2. Legacy raw spooled hook at gen 1 (no relaunch) with matching rollout is proven.
  const legacyGen1 = await env.instance.hook(session.name, { type: 'turn-ended', transcript_path: rollout }, { spooled: true, spooledAt: Date.now() });
  assert.equal(legacyGen1.event.pane_generation, 1);
  assert.deepEqual(legacyGen1.event.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'default-gpt', generation: 1 });

  // 3. Advance pane generation & relaunched_at:
  session.pane_generation = 2;
  session.account = 'other-gpt';
  session.account_dir = path.join(root, '.wheelchair', 'accounts', 'other-gpt');
  const otherRollout = path.join(session.account_dir, 'sessions', '2026', '12', '05', 'rollout-1-thread-1.jsonl');
  await write(otherRollout, '{"type":"session_meta"}\n');
  session.source_transcript = otherRollout;
  const relaunchedAt = Date.now();
  session.relaunched_at = new Date(relaunchedAt).toISOString();

  // Stamped raw spooled hook from gen 1 preserves its origin account & generation even after relaunch,
  // and its reading is tagged with the emitting account without overwriting the destination's last_reading.
  session.last_reading = { account: 'other-gpt', five_hour: { used: 10, resets_at: '2026-12-05T05:00:00.000Z' } };
  const stampedOld = await env.instance.hook(session.name, { type: 'turn-ended', origin: { account: 'default-gpt', generation: 1 } }, { spooled: true, spooledAt: relaunchedAt - 5000 });
  assert.equal(stampedOld.event.pane_generation, 1);
  assert.deepEqual(stampedOld.event.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'default-gpt', generation: 1 });
  assert.equal(stampedOld.event.reading.account, 'default-gpt');
  assert.equal(session.last_reading.account, 'other-gpt');
  assert.equal(session.last_reading.five_hour.used, 10);

  // Legacy raw spooled hook before relaunched_at is unproven -> model_evidence omitted.
  const legacyOld = await env.instance.hook(session.name, { type: 'turn-ended', transcript_path: otherRollout }, { spooled: true, spooledAt: relaunchedAt - 5000 });
  assert.equal(legacyOld.event.model_evidence, undefined);

  // Legacy raw spooled hook at/after relaunched_at with matching rollout is proven at gen 2.
  const legacyNew = await env.instance.hook(session.name, { type: 'turn-ended', transcript_path: otherRollout }, { spooled: true, spooledAt: relaunchedAt + 100 });
  assert.equal(legacyNew.event.pane_generation, 2);
  assert.deepEqual(legacyNew.event.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'other-gpt', generation: 2 });
});

test('protected submission boundary persists across restart and GET /submit/:id observes abort without hook', async t => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
  const codexAdapter = require('../../connectors/codex/machine');
  const origBoundary = codexAdapter.submissionBoundary;
  const origOutcome = codexAdapter.submissionOutcome;
  const origOnTurnEnded = codexAdapter.onTurnEnded;

  let boundaryCalls = 0;
  let outcomeState = 'running';
  codexAdapter.submissionBoundary = async (session, text, id) => {
    boundaryCalls++;
    session.protected_submit = { id, state: 'running', text, model: session.model, generation: session.pane_generation || 1, offset: 42 };
  };
  codexAdapter.submissionOutcome = async (session) => {
    if (!session.protected_submit) return null;
    return { id: session.protected_submit.id, state: outcomeState };
  };

  let env2 = null;
  t.after(async () => {
    codexAdapter.submissionBoundary = origBoundary;
    codexAdapter.submissionOutcome = origOutcome;
    codexAdapter.onTurnEnded = origOnTurnEnded;
    if (env2) await closeHttpServer(env2.server);
    await env.close();
    await hub.close();
  });

  const started = await start(env, { cli: 'codex', role: 'lead', token: 'alpha', model: 'gpt-5.4' });
  const session = env.instance.sessions[started.name];
  process.env.FAKE_SESSIONS = session.name;
  t.after(() => { delete process.env.FAKE_SESSIONS; });

  // 1. Submit with submit_id captures boundary and returns running submission.
  const sub = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'do work', submit_id: 'sub-1' }, hubHeader);
  assert.equal(sub.status, 200);
  assert.deepEqual(sub.body, { ok: true, submission: { id: 'sub-1', state: 'running' } });
  assert.equal(boundaryCalls, 1);
  assert.equal(session.protected_submit.id, 'sub-1');
  assert.equal(session.protected_submit.offset, 42);

  // Unknown submit ID returns 404.
  assert.equal((await api(env, 'GET', `/v1/sessions/${session.name}/submit/unknown-id`, undefined, hubHeader)).status, 404);
  const runningStatus = await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-1`, undefined, hubHeader);
  assert.equal(runningStatus.status, 200);
  assert.deepEqual(runningStatus.body, { submission: { id: 'sub-1', state: 'running' } });

  // Non-terminal onTurnEnded does NOT mark submission terminal.
  codexAdapter.onTurnEnded = async () => ({ submission: { id: 'sub-1', state: 'running' } });
  await env.instance.hook(session.name, { type: 'turn-ended' });
  assert.equal(session.accepted_submits['sub-1'].state, 'running');

  // 2. Restart machine service on the same stateDir.
  await closeHttpServer(env.instance.server);
  const listenPort = await port();
  env2 = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: listenPort });
  await env2.listen();
  const base2 = `http://127.0.0.1:${listenPort}`;
  const api2 = async (method, endpoint, body) => {
    const res = await fetch(`${base2}${endpoint}`, { method, headers: { 'content-type': 'application/json', ...hubHeader }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };

  // Duplicate submit after restart returns duplicate without re-typing.
  const dup = await api2('POST', `/v1/sessions/${session.name}/submit`, { text: 'do work', submit_id: 'sub-1' });
  assert.equal(dup.status, 200);
  assert.deepEqual(dup.body, { ok: true, duplicate: true, submission: { id: 'sub-1', state: 'running' } });
  assert.equal(boundaryCalls, 1);

  // Observe abort without hook via GET /submit/:id.
  outcomeState = 'aborted';
  const aborted = await api2('GET', `/v1/sessions/${session.name}/submit/sub-1`);
  assert.equal(aborted.status, 200);
  assert.deepEqual(aborted.body, { submission: { id: 'sub-1', state: 'aborted' } });
  assert.equal(env2.sessions[session.name].accepted_submits['sub-1'].state, 'aborted');
});

test('POST /v1/usage preserves quota_bucket and ordinary_allowed fields', async t => {
  const root = await temp();
  const env = await service(root, { pane: readyCodex });
  const codexAdapter = require('../../connectors/codex/machine');
  const origProbe = codexAdapter.usageProbe;
  t.after(async () => { codexAdapter.usageProbe = origProbe; await env.close(); });
  codexAdapter.usageProbe = async () => ({
    five_hour: { used: 25, resets_at: '2026-12-05T05:00:00.000Z' },
    week: { used: 10, resets_at: '2026-12-10T00:00:00.000Z' },
    quota_bucket: 'ordinary',
    ordinary_allowed: true,
  });
  const res = await api(env, 'POST', '/v1/usage', { account: 'default-gpt', cli: 'codex', dir: null }, hubHeader);
  assert.equal(res.status, 200);
  assert.equal(res.body.reading.quota_bucket, 'ordinary');
  assert.equal(res.body.reading.ordinary_allowed, true);
});

test('overlapping managed Send Now IDs reconcile independently and Enter-to-ack retry checks consumption', async t => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
  const codexAdapter = require('../../connectors/codex/machine');
  const origBoundary = codexAdapter.submissionBoundary;
  const origOutcome = codexAdapter.submissionOutcome;
  const outcomes = new Map();
  let boundaryCount = 0;

  codexAdapter.submissionBoundary = async (session, text, id) => {
    boundaryCount++;
    session.protected_submit = { id, state: 'running', text, model: session.model, generation: session.pane_generation || 1, offset: boundaryCount * 10 };
  };
  codexAdapter.submissionOutcome = async (session) => {
    const id = session.protected_submit?.id;
    return id ? (outcomes.get(id) || { id, state: 'running' }) : null;
  };
  t.after(async () => {
    codexAdapter.submissionBoundary = origBoundary;
    codexAdapter.submissionOutcome = origOutcome;
    delete process.env.FAKE_SESSIONS;
    await env.close();
    await hub.close();
  });

  const started = await start(env, { cli: 'codex', role: 'lead', token: 'alpha', model: 'gpt-5.4' });
  const session = env.instance.sessions[started.name];
  process.env.FAKE_SESSIONS = session.name;

  // 1. Overlapping Send Now IDs: sub-1 followed by sub-2 before sub-1 finishes
  assert.equal((await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'first', submit_id: 'sub-1' }, hubHeader)).status, 200);
  assert.equal((await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'second', submit_id: 'sub-2', mid_turn: true }, hubHeader)).status, 200);
  assert.equal(session.protected_submit.id, 'sub-2');
  assert.ok(session.protected_submits['sub-1']);
  assert.ok(session.protected_submits['sub-2']);

  // sub-1 completes/aborts even though protected_submit now points to sub-2
  outcomes.set('sub-1', { id: 'sub-1', state: 'done' });
  const get1 = await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-1`, undefined, hubHeader);
  assert.deepEqual(get1.body, { submission: { id: 'sub-1', state: 'done' } });
  assert.equal(session.accepted_submits['sub-1'].state, 'done');
  assert.equal(session.protected_submits['sub-1'], undefined);
  assert.deepEqual((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-2`, undefined, hubHeader)).body, { submission: { id: 'sub-2', state: 'running' } });

  // 2. Enter-to-ack gap retry: consumed intent is NOT retyped; merely prepared unapplied intent IS submitted
  session.accepted_submits['sub-consumed'] = { id: 'sub-consumed', state: 'running', accepted: false, turnEndSeq: null, at: new Date().toISOString() };
  session.protected_submits['sub-consumed'] = { id: 'sub-consumed', state: 'running', offset: 99 };
  outcomes.set('sub-consumed', { id: 'sub-consumed', state: 'done' });
  const beforeConsumedCount = boundaryCount;
  const retryConsumed = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'already consumed', submit_id: 'sub-consumed' }, hubHeader);
  assert.equal(retryConsumed.status, 200);
  assert.deepEqual(retryConsumed.body, { ok: true, duplicate: true, submission: { id: 'sub-consumed', state: 'done' } });
  assert.equal(boundaryCount, beforeConsumedCount);

  session.accepted_submits['sub-unapplied'] = { id: 'sub-unapplied', state: 'running', accepted: false, turnEndSeq: null, at: new Date().toISOString() };
  session.protected_submits['sub-unapplied'] = { id: 'sub-unapplied', state: 'running', offset: 100 };
  outcomes.set('sub-unapplied', { id: 'sub-unapplied', state: 'running' });
  const retryUnapplied = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'not yet sent', submit_id: 'sub-unapplied' }, hubHeader);
  assert.equal(retryUnapplied.status, 200);
  assert.equal(retryUnapplied.body.duplicate, undefined);
  assert.equal(boundaryCount, beforeConsumedCount + 1);
  assert.equal(session.accepted_submits['sub-unapplied'].accepted, true);

  // 3. Unbound boundary created_at (ISO string) advances past millisecond tie before Enter
  let enterTime = 0;
  let boundCreatedAt = '';
  const origTmux = env.instance.tmux.bind(env.instance);
  env.instance.tmux = (args, opts) => {
    if (args[0] === 'send-keys' && args.includes('Enter')) enterTime = Date.now();
    return origTmux(args, opts);
  };
  codexAdapter.submissionBoundary = async (s, text, id) => {
    boundCreatedAt = new Date(Date.now() + 200).toISOString();
    s.protected_submit = { id, state: 'running', text, unbound: true, created_at: boundCreatedAt };
  };
  const unboundRes = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'first turn unbound', submit_id: 'sub-unbound' }, hubHeader);
  assert.equal(unboundRes.status, 200);
  assert.ok(enterTime > Date.parse(boundCreatedAt), `expected Enter (${enterTime}) > created_at (${boundCreatedAt})`);

  // 4. Unaccepted intent returns 'pending' on GET /submit/:id until consumed or acknowledged; tmux Enter rejection retires it
  session.accepted_submits['sub-pending'] = { id: 'sub-pending', state: 'running', accepted: false, turnEndSeq: null, at: new Date().toISOString() };
  session.protected_submits['sub-pending'] = { id: 'sub-pending', state: 'running', unbound: true, created_at: 1111 };
  outcomes.set('sub-pending', { id: 'sub-pending', state: 'running' });
  assert.deepEqual((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-pending`, undefined, hubHeader)).body, { submission: { id: 'sub-pending', state: 'pending' } });
  outcomes.set('sub-pending', { id: 'sub-pending', state: 'running', consumed: true });
  assert.deepEqual((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-pending`, undefined, hubHeader)).body, { submission: { id: 'sub-pending', state: 'running' } });
  assert.equal(session.accepted_submits['sub-pending'].accepted, true);

  // A failed Enter rolls back the protected boundary and retains the possible draft.
  env.instance.tmux = (args, opts) => (args[0] === 'send-keys' && args.includes('Enter')) ? { ok: false, status: 1, stdout: '', stderr: 'pane dead' } : origTmux(args, opts);
  codexAdapter.submissionBoundary = async (s, text, id) => {
    s.protected_submit = { id, state: 'running', text, unbound: true, created_at: Date.now() };
  };
  const rejectedEnter = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'enter fails', submit_id: 'sub-enter-fail' }, hubHeader);
  assert.equal(rejectedEnter.status, 409);
  assert.equal((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-enter-fail`, undefined, hubHeader)).body.submission.state, 'pending');
  env.instance.tmux = origTmux;

  // 5. Startup-hook-proven conversation binds all pending unbound boundaries, preserving individual times
  const origOnTurnEnded = codexAdapter.onTurnEnded;
  t.after(() => { codexAdapter.onTurnEnded = origOnTurnEnded; });
  delete session.codex_thread_id;
  delete session.source_transcript;
  session.protected_submits = {
    'ub-1': { id: 'ub-1', unbound: true, created_at: 2001 },
    'ub-2': { id: 'ub-2', unbound: true, created_at: 2002 },
  };
  session.protected_submit = { id: 'ub-2', unbound: true, created_at: 2002 };
  codexAdapter.onTurnEnded = async (s) => {
    s.codex_thread_id = 'thread-bound';
    s.source_transcript = '/tmp/rollout-bound.jsonl';
    return {};
  };
  await env.instance.hook(session.name, { type: 'turn-ended' });
  assert.equal(session.protected_submits['ub-1'].unbound, false);
  assert.equal(session.protected_submits['ub-1'].thread_id, 'thread-bound');
  assert.equal(session.protected_submits['ub-1'].transcript_path, '/tmp/rollout-bound.jsonl');
  assert.equal(session.protected_submits['ub-1'].created_at, 2001);
  assert.equal(session.protected_submits['ub-2'].unbound, false);
  assert.equal(session.protected_submits['ub-2'].thread_id, 'thread-bound');
  assert.equal(session.protected_submits['ub-2'].created_at, 2002);
});

test('a delayed old session write cannot roll back a durably ready protected switch', async t => {
  const machine = Object.create(MachineService.prototype);
  machine.sessionsPath = path.join(await temp(), 'sessions.json');
  const lead = { account: 'source', switches: { recover: { state: 'running' } } };
  machine.sessions = { 'wc-fixture-lead': lead };
  const rename = fs.rename;
  let first = true;
  let entered;
  let release;
  const firstRename = new Promise(resolve => { entered = resolve; });
  const allowRename = new Promise(resolve => { release = resolve; });
  t.mock.method(fs, 'rename', async (from, to) => {
    if (to === machine.sessionsPath && first) {
      first = false;
      entered();
      await allowRename;
    }
    return rename(from, to);
  });

  const before = machine.persistSessions();
  await firstRename;
  lead.account = 'destination';
  lead.switches.recover.state = 'done';
  const ready = machine.persistSessions();
  let timeout;
  try {
    await Promise.race([ready, new Promise(resolve => { timeout = setTimeout(resolve, 1000); })]);
  } finally {
    clearTimeout(timeout);
    release();
  }
  await Promise.all([before, ready]);
  const disk = JSON.parse(await fs.readFile(machine.sessionsPath, 'utf8'));
  assert.equal(disk['wc-fixture-lead'].account, 'destination');
  assert.equal(disk['wc-fixture-lead'].switches.recover.state, 'done');
});

test('mock synchronization gate reports rejected and missing callbacks with operation diagnostics', async () => {
  const rejectedGate = createMockGate('env.instance.stop', { timeoutMs: 500 });
  const failingOp = Promise.reject(new Error('stop exploded'));
  failingOp.catch(() => {});
  await assert.rejects(
    rejectedGate.waitForReady(failingOp),
    /env\.instance\.stop: operation rejected before invoking mocked callback: stop exploded/,
  );

  const settledGate = createMockGate('env.instance.createWorktree', { timeoutMs: 500 });
  await assert.rejects(
    settledGate.waitForReady(Promise.resolve({ status: 400 })),
    /env\.instance\.createWorktree: operation settled before invoking mocked callback/,
  );

  const missingGate = createMockGate('env.instance.missingCallback', { timeoutMs: 60 });
  await assert.rejects(
    missingGate.waitForReady(new Promise(() => {})),
    /env\.instance\.missingCallback: timed out waiting for mocked callback after 60ms/,
  );
});

test('machine service and hub fixture close disposes a held active HTTP request', async () => {
  const root = await temp();
  const env = await service(root);
  const hub = await hubServer(200, { delay: 10_000 });
  try {
    env.instance.sessions['wc-held-req-lead'] = { name: 'wc-held-req-lead', thread_id: 'held-req' };
    let stopArrived;
    const stopEntered = new Promise((resolve) => { stopArrived = resolve; });
    env.instance.stop = () => {
      stopArrived();
      return new Promise(() => {});
    };
    const heldServiceReq = fetch(`${env.base}/v1/archive`, {
      method: 'POST',
      headers: { ...hubHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ thread_id: 'held-req' }),
    }).catch((error) => error);
    const heldHubReq = fetch(`${hub.url}/cards`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ thread_id: 't', session: 'wc-t-lead', kind: 'idea' }),
    }).catch((error) => error);
    const deadline = Date.now() + 5000;
    await Promise.race([
      stopEntered,
      new Promise((_, reject) => setTimeout(() => reject(new Error('archive stop was not entered')), 5000)),
    ]);
    while (!hub.calls.some((c) => c.path.endsWith('/cards'))) {
      if (Date.now() >= deadline) throw new Error('hub /cards request was not received');
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const start = Date.now();
    await env.close();
    await hub.close();
    assert.ok(Date.now() - start < 2000, 'close should not stall on held active requests');

    const [serviceOutcome, hubOutcome] = await Promise.all([heldServiceReq, heldHubReq]);
    assert.ok(serviceOutcome instanceof Error, 'held service request should be disposed on close');
    assert.ok(hubOutcome instanceof Error, 'held hub request should be disposed on close');
  } finally {
    await env.close().catch(() => {});
    await hub.close().catch(() => {});
  }
});

test('service fixture close stops listener before draining held startup and restores env', async () => {
  const root = await temp();
  const env = await service(root);
  const gate = createMockGate('env.instance.createWorktree');
  env.instance.createWorktree = () => gate.hold();
  let closePromise;
  try {
    const heldStart = fetch(`${env.base}/v1/sessions`, {
      method: 'POST',
      headers: { ...hubHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'lead', cli: 'claude', thread_id: 'held-start', token: 'alpha', project: 'project', project_dir: root }),
    }).catch((error) => error);
    await gate.waitForReady(heldStart);
    assert.ok(env.instance.startingNames.has('wc-held-start-lead'));

    closePromise = env.close();
    assert.equal(env.instance.server.listening, false, 'listener should stop accepting connections immediately on close');

    const statusOutcome = await fetch(`${env.base}/v1/status`, {
      headers: hubHeader,
      signal: AbortSignal.timeout(1000),
    }).catch((error) => error);
    assert.ok(statusOutcome instanceof Error, `expected connection error after close, got ${statusOutcome?.status}`);
    assert.notEqual(statusOutcome.name, 'TimeoutError', 'status check should fail with connection error rather than timing out');
    assert.equal(statusOutcome.cause?.code, 'ECONNREFUSED', `expected ECONNREFUSED after close, got ${statusOutcome.cause?.code || statusOutcome.message}`);

    let heldTimer;
    let heldOutcome;
    try {
      heldOutcome = await Promise.race([
        heldStart,
        new Promise((_, reject) => {
          heldTimer = setTimeout(() => reject(new Error('held start HTTP request did not settle on close')), 2000);
        }),
      ]);
    } finally {
      clearTimeout(heldTimer);
    }
    assert.ok(heldOutcome instanceof Error, 'held start HTTP request should be disposed on close');
    assert.ok(process.env.PATH.startsWith(`${env.fake.bin}:`), 'fake PATH should remain active until pending start drains');
  } finally {
    gate.abort(new Error('fixture intentionally aborts held start'));
    await (closePromise || env.close());
  }
  assert.equal(env.instance.startingNames.size, 0);
  assert.equal(process.env.PATH.startsWith(`${env.fake.bin}:`), false, 'fake PATH should be restored after close settles');
});

test('succession idle candidate gates input and emits attempt readiness', async () => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url } });
  try {
    assert.equal((await api(env, 'GET', '/v1/status', undefined, hubHeader)).body.lead_succession, 1);
    const candidate = await start(env, { idle_start: true, restart_attempt: 'attempt-idle', brief: 'must not start' });
    const session = env.instance.sessions[candidate.name];
    assert.equal(session.pending_initial, '');
    assert.doesNotMatch(await log(env), /must not start/);
    await env.instance.checkReady(session);
    assert.equal(session.status, 'ready');
    const ready = hub.calls.map(c => JSON.parse(c.body)).find(e => e.type === 'ready');
    assert.equal(ready.restart_attempt, 'attempt-idle');
    assert.equal(ready.idle_start, true);
    for (const endpoint of [`/v1/lead-input/${candidate.name}/enroll`, `/v1/sessions/${candidate.name}/submit`, `/v1/sessions/${candidate.name}/keys`]) {
      const body = endpoint.endsWith('enroll') ? { enrollment_id: 'enroll' } : endpoint.endsWith('keys') ? { keys: 'Enter' } : { text: 'hello' };
      const result = await api(env, 'POST', endpoint, body, hubHeader);
      assert.equal(result.status, 409);
      assert.equal(result.body.error, 'succession candidate not activated');
    }
    const activation = await api(env, 'POST', `/v1/sessions/${candidate.name}/succession`, { action: 'activate', attempt_id: 'attempt-idle', thread_id: 't' }, hubHeader);
    assert.equal(activation.body.state, 'activated');
    assert.equal((await api(env, 'POST', `/v1/lead-input/${candidate.name}/enroll`, { enrollment_id: 'enroll' }, hubHeader)).status, 200);
    env.instance.liveTmux = () => new Set([candidate.name]);
    assert.equal((await api(env, 'POST', `/v1/sessions/${candidate.name}/succession`, { action: 'abort', attempt_id: 'attempt-idle', thread_id: 't' }, hubHeader)).body.state, 'aborted');
    assert.equal((await api(env, 'POST', `/v1/sessions/${candidate.name}/keys`, { keys: 'Enter' }, hubHeader)).body.error, 'succession attempt aborted');
    for (const request of [{ idle_start: true }, { idle_start: true, restart_attempt: 'x', role: 'worker' }]) {
      const result = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 't', token: 'a', ...request }, hubHeader);
      assert.equal(result.status, 400);
    }
  } finally { await env.close(); await hub.close(); }
});

for (const admitted of [false, true]) {
  test(`confirmed Archive refuses succession activation ${admitted ? 'waiting on the session lock' : 'while a prior stop drains'}`, async () => {
    const env = fastDrain(await service(await temp()));
    const stopGate = createMockGate('restart stop draining');
    const activationGate = createMockGate('activation waiting on session ownership');
    let priorStop, activation, locked;
    try {
      const id = 'cf-succession-activation', attempt = 'candidate-activation';
      const original = await start(env, { thread_id: id, token: 'source-token' });
      const candidate = await start(env, { name: `wc-${id}-lead-2`, thread_id: id, token: 'candidate-token', idle_start: true, restart_attempt: attempt });
      const act = action => api(env, 'POST', `/v1/sessions/${candidate.name}/succession`, { action, thread_id: id, attempt_id: attempt }, hubHeader);
      const finalize = env.instance.finalizeConfirmedStop.bind(env.instance);
      env.instance.finalizeConfirmedStop = async (session, options) => {
        if (session.name === original.name) await stopGate.hold();
        return finalize(session, options);
      };
      priorStop = api(env, 'POST', `/v1/sessions/${original.name}/restart`, { action: 'stop', thread_id: id }, hubHeader);
      await stopGate.waitForReady(Promise.race([priorStop, nap(1000)]));
      if (admitted) {
        locked = env.instance.withSessionLock(candidate.name, () => activationGate.hold());
        await activationGate.waitForReady(locked);
        activation = act('activate');
        const deadline = Date.now() + 2000;
        while (env.instance.archiveConfirmed.admissions.get(id)?.size !== 2 && Date.now() < deadline) await nap(10);
        assert.equal(env.instance.archiveConfirmed.admissions.get(id)?.size, 2, 'activation reached machine admission');
      }
      const waiting = await confirm(env, id, 'stop');
      assert.equal(waiting.status, 202);
      assert.equal(waiting.body.legacy_drained, false);
      const savedFence = JSON.parse(await fs.readFile(env.instance.archiveConfirmed.file, 'utf8'));
      assert.equal(savedFence.records[id].operation_id, waiting.body.operation_id);
      if (admitted) activationGate.release();
      else activation = act('activate');
      assert.equal((await activation).status, 409);
      assert.equal((await act('release')).status, 409);
      assert.equal((await act('status')).body.state, 'none');
      assert.equal(env.instance.sessions[candidate.name].succession_activated, undefined);
      assert.equal((await api(env, 'POST', `/v1/lead-input/${candidate.name}/enroll`, { enrollment_id: 'late-enrollment' }, hubHeader)).status, 409);
      stopGate.release();
      assert.equal((await priorStop).body.state, 'stopped');
      assert.equal((await settled(env, id)).body.legacy_drained, true);
    } finally {
      activationGate.release(); stopGate.release();
      await Promise.allSettled([locked, activation, priorStop]);
      await env.close();
    }
  });
}

for (const phase of ['without Archive', 'before paste', 'before Enter', 'after Enter']) {
  test(`confirmed Archive orders successor initialization ${phase}`, async () => {
    const env = fastDrain(await service(await temp(), { serviceOptions: { handoffSettleMs: 0, pasteLandTimeoutMs: 50, pasteStableMs: 0, pastePollMs: 0 } }));
    const inputGate = createMockGate('initialization receipt boundary');
    const stopGate = createMockGate('prior stop draining');
    const id = 'cf-initialize-held', attempt = 'attempt-init', submitId = 'init-id';
    const adapter = require('../../connectors').machine('claude');
    let pasted = false, enters = 0, submit, priorStop;
    const hooks = {
      leadInputBoundary: () => ({ file: 'fixture-log', offset: 0 }),
      leadInputTurn: () => ({ turn_state: 'ended', turn_id: null }),
      leadInputComposer: () => ({ focused: true, empty: !pasted, pasteIndicator: pasted }),
      leadInputEvidence: async () => {
        if (enters && phase === 'after Enter') await inputGate.hold();
        return enters ? { disposition: 'accepted', turn_state: 'active', turn_id: 'fixture-turn' } : { disposition: 'pending' };
      },
    };
    const originalHooks = Object.fromEntries(Object.keys(hooks).map(name => [name, adapter[name]]));
    Object.assign(adapter, hooks);
    try {
      const original = await start(env, { thread_id: id });
      const candidate = await start(env, { name: `wc-${id}-lead-2`, thread_id: id, idle_start: true, restart_attempt: attempt });
      const lead = env.instance.sessions[candidate.name];
      await env.instance.checkReady(lead);
      const activation = await api(env, 'POST', `/v1/sessions/${candidate.name}/succession`, { action: 'activate', thread_id: id, attempt_id: attempt }, hubHeader);
      assert.equal(activation.body.state, 'activated');
      const url = `/v1/lead-input/${candidate.name}`;
      const enrolled = await api(env, 'POST', `${url}/enroll`, { enrollment_id: 'init-enrollment' }, hubHeader);
      assert.equal(enrolled.status, 200);
      const body = { id: submitId, text: 'Initialize replacement', kind: 'initialize', intent: 'ordinary',
        session_instance: enrolled.body.session_instance, pane_generation: enrolled.body.pane_generation, account: enrolled.body.account };
      const tmux = env.instance.tmux.bind(env.instance);
      env.instance.tmux = (args, options) => {
        if (args[0] === 'paste-buffer' && args.includes(candidate.name)) pasted = true;
        if (args[0] === 'send-keys' && args.includes(candidate.name) && args.at(-1) === 'Enter') enters++;
        return tmux(args, options);
      };
      if (phase !== 'without Archive') {
        const persist = env.instance.persistSessions.bind(env.instance);
        env.instance.persistSessions = async (...args) => {
          const result = await persist(...args);
          const receipt = lead.lead_input?.receipts?.[submitId];
          if ((phase === 'before paste' && receipt?.paste_possible && !pasted)
              || (phase === 'before Enter' && receipt?.enter_attempted && !enters)) await inputGate.hold();
          return result;
        };
        const finalize = env.instance.finalizeConfirmedStop.bind(env.instance);
        env.instance.finalizeConfirmedStop = async (session, options) => {
          if (session.name === original.name) await stopGate.hold();
          return finalize(session, options);
        };
        priorStop = api(env, 'POST', `/v1/sessions/${original.name}/restart`, { action: 'stop', thread_id: id }, hubHeader);
        await stopGate.waitForReady(priorStop);
      }
      const send = () => api(env, 'POST', `${url}/submit`, body, hubHeader);
      const read = () => api(env, 'GET', `${url}/receipts/${submitId}`, undefined, hubHeader);
      submit = send();
      if (phase !== 'without Archive') {
        await inputGate.waitForReady(submit);
        assert.equal(enters, phase === 'after Enter' ? 1 : 0);
        const waiting = await confirm(env, id);
        assert.equal(waiting.status, 202);
        assert.equal(waiting.body.legacy_drained, false);
        const durable = JSON.parse(await fs.readFile(env.instance.archiveConfirmed.file, 'utf8'));
        assert.equal(durable.records[id].operation_id, waiting.body.operation_id);
        inputGate.release();
      }
      const reply = await submit;
      const keys = (await log(env)).split('\n').filter(line => line.includes('send-keys') && line.includes(candidate.name) && line.endsWith('Enter'));
      assert.equal(reply.status, 200);
      if (phase === 'before paste' || phase === 'before Enter') {
        assert.equal(keys.length, 0);
        assert.equal(reply.body.turn_id, null);
        assert.equal(lead.lead_input.receipts[submitId].enter_attempted, false);
        assert.ok(!lead.turn_active);
        if (phase === 'before paste') {
          assert.equal(pasted, false);
          assert.equal(reply.body.disposition, 'unsent');
          assert.equal(reply.body.permanent, true);
          assert.equal(lead.lead_terminal.owned_draft, null);
        } else {
          assert.equal(pasted, true);
          assert.equal(reply.body.disposition, 'buffered');
          assert.equal(reply.body.reason, 'archive_before_enter');
          assert.equal(reply.body.permanent, false);
          assert.equal(lead.lead_terminal.owned_draft.receipt_id, submitId);
          assert.equal(lead.lead_terminal.owned_draft.possible_enter, false);
        }
        assert.equal((await send()).status, 409);
        assert.equal((await read()).body.disposition, reply.body.disposition);
      } else {
        assert.equal(keys.length, 1);
        assert.equal(reply.body.disposition, 'accepted');
        assert.equal(reply.body.turn_id, 'fixture-turn');
        const replay = await (phase === 'without Archive' ? send() : read());
        assert.equal(replay.body.disposition, 'accepted');
        assert.equal(replay.body.turn_id, reply.body.turn_id);
        assert.equal(enters, 1);
      }
      if (priorStop) {
        stopGate.release();
        assert.equal((await priorStop).body.state, 'stopped');
        assert.equal((await settled(env, id)).body.stopped, true);
        if (phase === 'before Enter') {
          const stopped = await read();
          assert.equal(stopped.body.disposition, 'unsent');
          assert.equal(stopped.body.reason, 'pane_stopped_unsubmitted');
        }
      }
    } finally {
      inputGate.release(); stopGate.release();
      await Promise.allSettled([submit, priorStop]);
      Object.assign(adapter, originalHooks);
      await env.close();
    }
  });
}

test('confirmed Archive fences a legacy restart input after its protected boundary', async () => {
  const env = fastDrain(await service(await temp()));
  const inputGate = createMockGate('legacy protected boundary');
  const stopGate = createMockGate('prior stop draining');
  const id = 'cf-legacy-restart-input', attempt = 'legacy-restart-input', submitId = 'restart-context';
  const adapter = require('../../connectors').machine('claude');
  const before = adapter.submissionBoundary;
  let submit, priorStop;
  adapter.submissionBoundary = async (session, _text, trackingId) => {
    assert.equal(trackingId, submitId);
    session.protected_submit = { id: trackingId, state: 'running' };
    await inputGate.hold();
  };
  try {
    const original = await start(env, { thread_id: id });
    const candidate = await start(env, { name: `wc-${id}-lead-2`, thread_id: id, idle_start: true, restart_attempt: attempt });
    const lead = env.instance.sessions[candidate.name];
    await env.instance.checkReady(lead);
    assert.equal((await api(env, 'POST', `/v1/sessions/${candidate.name}/succession`, { action: 'activate', thread_id: id, attempt_id: attempt }, hubHeader)).body.state, 'activated');
    const finalize = env.instance.finalizeConfirmedStop.bind(env.instance);
    env.instance.finalizeConfirmedStop = async (session, options) => {
      if (session.name === original.name) await stopGate.hold();
      return finalize(session, options);
    };
    priorStop = api(env, 'POST', `/v1/sessions/${original.name}/restart`, { action: 'stop', thread_id: id }, hubHeader);
    await stopGate.waitForReady(priorStop);
    submit = api(env, 'POST', `/v1/sessions/${candidate.name}/submit`, { text: 'Resume the previous work', submit_id: submitId, restart_context: true }, hubHeader);
    await inputGate.waitForReady(submit);
    assert.equal((await confirm(env, id)).status, 202);
    inputGate.release();
    const refused = await submit;
    assert.equal(refused.status, 409);
    assert.equal(refused.body.error, 'thread is archiving');
    const wire = (await log(env)).split('\n');
    assert.ok(wire.some(line => line.includes('paste-buffer') && line.includes(candidate.name)));
    assert.ok(!wire.some(line => line.includes('send-keys') && line.includes(candidate.name) && line.endsWith('Enter')));
    assert.equal(lead.restart_submit, undefined);
    assert.equal(lead.accepted_submits[submitId], undefined);
  } finally {
    inputGate.release(); stopGate.release();
    await Promise.allSettled([submit, priorStop]);
    adapter.submissionBoundary = before;
    await env.close();
  }
});

for (const cli of ['claude', 'codex']) {
  for (const archive of [false, true]) {
    test(`ordinary legacy ${cli} submit ${archive ? 'held across the confirmed Archive fence' : 'sends and replays normally'}`, async () => {
      const env = fastDrain(await service(await temp(), { pane: cli === 'codex' ? readyCodex : readyClaude }));
      const inputGate = createMockGate('ordinary legacy input preparation');
      const stopGate = createMockGate('prior stop draining');
      const id = `cf-ordinary-${cli}`, submitId = 'ordinary-submit';
      const adapter = require('../../connectors').machine(cli);
      const priorCheck = adapter.submitCheck, priorOutcome = adapter.submissionOutcome;
      let submit, priorStop, pasted = 0, enters = 0;
      if (cli === 'codex') adapter.submissionOutcome = async () => ({ id: submitId, consumed: true });
      if (priorCheck) adapter.submitCheck = () => enters ? 'accepted' : 'pending-enter';
      try {
        const target = await start(env, { cli, thread_id: id });
        const lead = env.instance.sessions[target.name];
        lead.status = 'ready';
        lead.pending_initial = '';
        lead.turn_active = false;
        const url = `/v1/sessions/${target.name}/submit`;
        const read = () => api(env, 'GET', `${url}/${submitId}`, undefined, hubHeader);
        const send = () => api(env, 'POST', url, { text: 'Ordinary message', submit_id: submitId }, hubHeader);
        const tmux = env.instance.tmux.bind(env.instance);
        env.instance.tmux = (args, options) => {
          const result = tmux(args, options);
          if (result.ok && args[0] === 'paste-buffer' && args.includes(`=${target.name}:@1.%2`)) {
            pasted++;
            if (archive && cli === 'claude') void inputGate.hold();
          }
          if (result.ok && args[0] === 'send-keys' && args.includes(`=${target.name}:@1.%2`) && args.at(-1) === 'Enter') enters++;
          return result;
        };
        if (archive) {
          const blocker = await start(env, { thread_id: id, name: `wc-${id}-lead-2` });
          const stop = env.instance.finalizeConfirmedStop.bind(env.instance);
          env.instance.finalizeConfirmedStop = async (session, options) => {
            if (session.name === blocker.name) await stopGate.hold();
            return stop(session, options);
          };
          priorStop = api(env, 'POST', `/v1/sessions/${blocker.name}/restart`, { action: 'stop', thread_id: id }, hubHeader);
          await stopGate.waitForReady(priorStop);
          if (cli === 'claude') { env.instance.pasteSettleMs = 300; env.instance.pasteStableMs = 300; env.instance.pastePollMs = 50; env.instance.pasteLandTimeoutMs = 1500; }
          else {
            const save = env.instance.persistSessions.bind(env.instance);
            env.instance.persistSessions = async (...args) => {
              const result = await save(...args);
              if (lead.protected_submits?.[submitId] && enters === 0) await inputGate.hold();
              return result;
            };
          }
        }
        submit = send();
        if (archive) {
          await inputGate.waitForReady(submit);
          assert.equal(pasted, 1);
          assert.equal(enters, 0);
          const waiting = await confirm(env, id);
          assert.equal(waiting.status, 202);
          const durable = JSON.parse(await fs.readFile(env.instance.archiveConfirmed.file, 'utf8'));
          assert.equal(durable.records[id].operation_id, waiting.body.operation_id);
          if (cli === 'codex') assert.equal((await read()).body.submission.state, 'pending');
          inputGate.release();
        }
        const response = await submit;
        assert.equal(pasted, 1);
        if (archive) {
          assert.equal(response.status, 409, JSON.stringify(response));
          assert.equal(response.body.error, 'thread is archiving');
          assert.equal(enters, 0);
          assert.ok(!lead.turn_active);
          assert.equal(lead.accepted_submits?.[submitId], undefined);
          assert.equal(lead.protected_submits?.[submitId], undefined);
          assert.equal((await read()).body.submission.state, 'pending');
          assert.equal(lead.legacy_submit_attempts[0].text, 'Ordinary message');
        } else {
          assert.equal(response.status, 200, JSON.stringify(response));
          assert.equal(enters, 1);
          assert.equal(lead.turn_active, true);
          assert.equal((await send()).body.duplicate, true);
          assert.equal(enters, 1);
        }
      } finally {
        inputGate.release(); stopGate.release();
        await Promise.allSettled([submit, priorStop]);
        adapter.submitCheck = priorCheck;
        adapter.submissionOutcome = priorOutcome;
        await env.close();
      }
    });
  }
}

test('confirmed Archive orders managed tmux input without fencing the detached login pane', async () => {
  const env = fastDrain(await service(await temp()));
  const stopGate = createMockGate('prior stop draining');
  const threadId = 'cf-tmux-effects';
  const login = 'wc-login-detached';
  let priorStop;
  try {
    const target = await start(env, { thread_id: threadId });
    const blocker = await start(env, { thread_id: threadId, name: `wc-${threadId}-lead-2` });
    const stop = env.instance.finalizeConfirmedStop.bind(env.instance);
    env.instance.finalizeConfirmedStop = async (session, options) => {
      if (session.name === blocker.name) await stopGate.hold();
      return stop(session, options);
    };
    priorStop = api(env, 'POST', `/v1/sessions/${blocker.name}/restart`, { action: 'stop', thread_id: threadId }, hubHeader);
    await stopGate.waitForReady(priorStop);
    const tmux = args => env.instance.tmux(args);
    assert.equal(tmux(['send-keys', '-t', `=${target.name}:`, 'Left']).ok, true);
    assert.equal((await confirm(env, threadId)).status, 202);
    assert.equal(tmux(['send-keys', '-t', `=${target.name}:`, 'Enter']).stderr, 'thread is archiving');
    assert.equal(tmux(['paste-buffer', '-b', 'pending-input', '-t', target.name]).stderr, 'thread is archiving');
    assert.equal(tmux(['send-keys', '-t', login, 'Enter']).ok, true);
    const wire = await log(env);
    assert.match(wire, /send-keys.*cf-tmux-effects-lead.*Left\n/);
    assert.doesNotMatch(wire, /send-keys.*cf-tmux-effects-lead.*Enter\n|paste-buffer.*pending-input/);
    assert.match(wire, /send-keys.*wc-login-detached Enter\n/);
  } finally {
    stopGate.release();
    await Promise.allSettled([priorStop]);
    await env.close();
  }
});

test('a delayed Codex hook completes the sent receipt when Archive refuses the prepared duplicate text', async () => {
  const root = await temp();
  const hub = await hubServer();
  const env = fastDrain(await service(root, { pane: readyCodex, config: { hub_url: hub.url } }));
  const prepared = createMockGate('prepared Codex boundary on disk');
  const waitingHook = createMockGate('earlier hook arrived');
  const drainingStop = createMockGate('prior stop draining');
  const id = 'cf-codex-prepared-hook', threadId = 'codex-thread', message = 'Continue.';
  let submit, priorStop, callback;
  try {
    const target = await start(env, { thread_id: id, cli: 'codex', idle_start: false });
    const lead = env.instance.sessions[target.name];
    lead.pending_initial = '';
    lead.status = 'ready';
    lead.turn_active = false;
    const rollout = path.join(root, 'prior-rollout.jsonl');
    const line = payload => `${JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload })}\n`;
    await fs.writeFile(rollout, `${JSON.stringify({ type: 'session_meta', payload: { id: threadId } })}\n`);
    lead.codex_thread_id = threadId;
    lead.source_transcript = rollout;
    const url = `/v1/sessions/${target.name}/submit`;
    const send = submitId => api(env, 'POST', url, { text: message, submit_id: submitId }, hubHeader);
    const read = submitId => api(env, 'GET', `${url}/${submitId}`, undefined, hubHeader);
    const enters = async () => (await log(env)).split('\n').filter(line => {
      const [tool, command, flag, pane, key, ...rest] = line.split(' ');
      return tool === 'tmux' && command === 'send-keys' && flag === '-t' && key === 'Enter' && rest.length === 0
        && (pane === target.name || pane.startsWith(`=${target.name}:`));
    }).length;
    const initialEnters = await enters();
    assert.equal((await send('first')).status, 200);
    assert.equal(await enters(), initialEnters + 1);
    const blocker = await start(env, { thread_id: id, name: `${target.name}-2` });
    const stop = env.instance.finalizeConfirmedStop.bind(env.instance);
    env.instance.finalizeConfirmedStop = async (session, options) => {
      if (session.name === blocker.name) await drainingStop.hold();
      return stop(session, options);
    };
    priorStop = api(env, 'POST', `/v1/sessions/${blocker.name}/restart`, { action: 'stop', thread_id: id }, hubHeader);
    await drainingStop.waitForReady(priorStop);
    const persist = env.instance.persistSessions.bind(env.instance);
    env.instance.persistSessions = async (...args) => {
      const result = await persist(...args);
      if (lead.protected_submits?.second) await prepared.hold();
      return result;
    };
    submit = send('second');
    await prepared.waitForReady(submit);
    const archive = await confirm(env, id);
    assert.equal(archive.status, 202);
    const durable = JSON.parse(await fs.readFile(env.instance.archiveConfirmed.file, 'utf8'));
    assert.equal(durable.records[id].operation_id, archive.body.operation_id);
    await fs.appendFile(rollout, line({ type: 'task_started', turn_id: 'first-turn' })
      + line({ type: 'user_message', message }) + line({ type: 'task_complete', turn_id: 'first-turn' }));
    const hookLock = env.instance.withHookLock.bind(env.instance);
    env.instance.withHookLock = (name, fn) => {
      if (name === target.name) void waitingHook.hold();
      return hookLock(name, fn);
    };
    callback = api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', 'thread-id': threadId }, { 'x-wheelchair-session-token': 'alpha' });
    await waitingHook.waitForReady(callback);
    assert.deepEqual(await read('second'), { status: 200, body: { submission: { id: 'second', state: 'pending' } } });
    assert.equal(await enters(), initialEnters + 1);
    prepared.release();
    assert.equal((await submit).status, 409);
    assert.ok([200, 202].includes((await callback).status));
    const completions = hub.calls.filter(call => call.path.endsWith('/events')).map(call => JSON.parse(call.body).submission).filter(Boolean);
    assert.deepEqual(completions, [{ id: 'first', state: 'done' }]);
    assert.equal(lead.accepted_submits.first.state, 'done');
    const second = { id: 'second', state: 'pending', session_instance: lead.session_instance, pane_generation: lead.pane_generation };
    assert.deepEqual(await read('second'), { status: 200, body: { submission: second } });
    assert.equal(lead.protected_submits.second, undefined);
    const sessions = JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'));
    const draft = sessions[target.name].legacy_submit_attempts.find(attempt => attempt.id === 'second');
    assert.deepEqual({ id: draft.id, state: draft.state, session_instance: draft.session_instance, pane_generation: draft.pane_generation, text: draft.text }, { ...second, text: message });
    assert.equal(await enters(), initialEnters + 1);
  } finally {
    prepared.release(); waitingHook.release(); drainingStop.release();
    await Promise.allSettled([submit, priorStop, callback]);
    await env.close();
    await hub.close();
  }
});

test('succession fence and terminal abort survive repeated requests', async () => {
  const env = await service(await temp());
  try {
    const started = await start(env, { brief: 'ordinary first turn' });
    assert.match(await log(env), /ordinary first turn/);
    const session = env.instance.sessions[started.name];
    session.status = 'ready'; session.pending_initial = ''; session.turn_active = true;
    const action = (action, attempt_id = 'a') => api(env, 'POST', `/v1/sessions/${started.name}/succession`, { action, attempt_id, thread_id: 't' }, hubHeader);
    assert.equal((await action('fence')).body.state, 'busy');
    assert.equal((await action('status')).body.state, 'none');
    session.turn_active = false;
    assert.equal((await api(env, 'POST', `/v1/lead-input/${started.name}/enroll`, { enrollment_id: 'fence-enroll' }, hubHeader)).status, 200);
    session.lead_input.receipts.unsettled = { disposition: 'pending' };
    assert.equal((await action('fence')).body.state, 'busy');
    assert.equal((await action('status')).body.state, 'none');
    delete session.lead_input.receipts.unsettled;
    const fenced = await action('fence');
    assert.equal(fenced.body.state, 'fenced');
    const submit = { id: 'after-fence', text: 'hello', kind: 'user', intent: 'ordinary', account: session.account, pane_generation: 1, session_instance: session.session_instance };
    assert.equal((await api(env, 'POST', `/v1/lead-input/${started.name}/submit`, submit, hubHeader)).body.error, 'succession fence');
    assert.equal((await api(env, 'POST', `/v1/sessions/${started.name}/switch`, {}, hubHeader)).body.error, 'succession fence');
    session.status = 'starting';
    assert.equal((await api(env, 'POST', `/v1/managed-turns/${started.name}/submit`, { text: 'hello', submit_id: 'managed' }, hubHeader)).body.error, 'succession fence');
    session.status = 'ready';
    assert.equal((await api(env, 'POST', `/v1/sessions/${started.name}/compact`, {}, hubHeader)).body.error, 'succession fence');
    assert.equal((await api(env, 'POST', `/v1/lead-input/${started.name}/consultation`, { request_id: 'consult', text: 'hello', deadline: Date.now() + 5000, pane_generation: 1, session_instance: session.session_instance }, hubHeader)).body.error, 'succession fence');
    assert.equal(fenced.body.cards_pending, 0);
    assert.equal((await api(env, 'POST', `/v1/sessions/${started.name}/submit`, { text: 'hello' }, hubHeader)).body.error, 'succession fence');
    assert.equal((await api(env, 'POST', `/v1/sessions/${started.name}/keys`, { keys: 'Enter' }, hubHeader)).body.error, 'succession fence');
    for (const keys of ['C-m', 'KP_Enter', 'C-j']) assert.equal((await api(env, 'POST', `/v1/sessions/${started.name}/keys`, { keys }, hubHeader)).body.error, 'succession fence');
    assert.equal((await action('release')).body.state, 'released');
    assert.equal((await action('release')).body.state, 'released');
    assert.equal((await action('fence')).status, 409);
    assert.equal((await action('release', 'released-first')).body.state, 'released');
    assert.equal((await action('fence', 'released-first')).status, 409);
    assert.equal((await action('fence', 'abort-fenced')).body.state, 'fenced');
    assert.equal((await action('abort', 'abort-fenced')).body.state, 'aborted');
    assert.equal((await action('release', 'abort-fenced')).body.state, 'aborted');
    assert.doesNotThrow(() => env.instance.assertSuccessionInput(session));
    assert.equal((await action('abort', 'b')).body.state, 'aborted');
    assert.equal((await action('fence', 'b')).body.error, 'succession attempt aborted');
    assert.equal((await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 't', token: 'a', name: 'wc-t-lead-2', idle_start: true, restart_attempt: 'b' }, hubHeader)).body.error, 'succession attempt aborted');
    assert.doesNotMatch(await log(env), /new-session -d -s wc-t-lead-2/);
  } finally { await env.close(); }
});

test('background card delivery times out despite a streaming partial response', async () => {
  const root = await temp();
  const hub = http.createServer((request, response) => {
    request.resume();
    request.on('end', () => {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.write('{');
      const timer = setInterval(() => response.write(' '), 30);
      response.once('close', () => clearInterval(timer));
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const env = await service(root, { config: { hub_url: `http://127.0.0.1:${hub.address().port}` }, serviceOptions: { cardTimeoutMs: 250 } });
  try {
    const queued = await env.instance.spool('cards', { kind: 'message', session: 'wc-t-lead', thread_id: 't' });
    const before = Date.now();
    await env.instance.drainSpool('cards');
    assert.ok(Date.now() - before < 2000);
    assert.ok(await fs.stat(queued.file), 'unacknowledged card remains durable');
  } finally { await env.close(); await closeHttpServer(hub); }
});

test('spool schedules other threads and legacy files while preserving a stalled thread order', async () => {
  const root = await temp();
  const gate = createMockGate('partial card');
  const calls = [];
  const hub = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const card = JSON.parse(body); calls.push(card);
      if (card.text === 'a1') {
        response.writeHead(200, { 'content-type': 'application/json' }); response.write('{');
        gate.hold().then(() => response.end('}'));
      } else { response.writeHead(200, { 'content-type': 'application/json' }); response.end('{}'); }
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const env = await service(root, { config: { hub_url: `http://127.0.0.1:${hub.address().port}` } });
  try {
    await env.instance.spool('cards', { kind: 'message', thread_id: 'a', text: 'a1' });
    await env.instance.spool('cards', { kind: 'message', thread_id: 'a', text: 'a2' });
    await env.instance.spool('cards', { kind: 'message', text: 'legacy' });
    await env.instance.spool('cards', { kind: 'message', thread_id: 'b', text: 'b1' });
    const draining = env.instance.drainSpool('cards');
    await gate.waitForReady(draining);
    const deadline = Date.now() + 3000;
    while ((!calls.some(c => c.text === 'b1') || !calls.some(c => c.text === 'legacy')) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(calls.some(c => c.text === 'b1'));
    assert.ok(calls.some(c => c.text === 'legacy'));
    assert.ok(!calls.some(c => c.text === 'a2'));
    gate.release(); await draining;
    assert.deepEqual(calls.filter(c => c.thread_id === 'a').map(c => c.text), ['a1', 'a2']);
  } finally { gate.release(); await env.close(); await closeHttpServer(hub); }
});

test('direct card admission isolates threads and refuses a synchronous card behind its own head', async () => {
  const root = await temp(); const gate = createMockGate('thread a card');
  const directGate = createMockGate('direct thread a card');
  const calls = [];
  const hub = http.createServer((request, response) => {
    let body = ''; request.on('data', chunk => { body += chunk; });
    request.on('end', () => {
      const card = JSON.parse(body); calls.push(card);
      const reply = () => { response.writeHead(200, { 'content-type': 'application/json' }); response.end('{}'); };
      if (card.text === 'a1') gate.hold().then(reply);
      else if (card.text === 'a3') directGate.hold().then(reply);
      else reply();
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const env = await service(root, { config: { hub_url: `http://127.0.0.1:${hub.address().port}` } });
  try {
    await start(env, { thread_id: 'a', token: 'a-token' });
    await start(env, { thread_id: 'b', token: 'b-token' });
    const first = await env.instance.spool('cards', { kind: 'message', thread_id: 'a', session: 'wc-a-lead', text: 'a1' });
    const draining = env.instance.drainSpool('cards'); await gate.waitForReady(draining);
    const other = await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('b-token'));
    assert.equal(other.status, 200);
    const refused = await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('a-token'));
    assert.equal(refused.status, 503);
    const queued = await api(env, 'POST', '/v1/agent/cards', { kind: 'message', text: 'a2' }, agentHeader('a-token'));
    assert.equal(queued.status, 202);
    assert.ok(!calls.some(c => c.text === 'a2'));
    gate.release(); await draining;
    const deadline = Date.now() + 3000;
    while (!calls.some(c => c.text === 'a2') && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(calls.filter(c => c.text === 'a1').map(c => c.delivery_id), [first.payload.delivery_id]);
    assert.deepEqual(calls.filter(c => c.text === 'a1' || c.text === 'a2').map(c => c.text), ['a1', 'a2']);
    const direct = api(env, 'POST', '/v1/agent/cards', { kind: 'message', text: 'a3' }, agentHeader('a-token'));
    await directGate.waitForReady(direct);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('a-token'))).status, 503);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('b-token'))).status, 200);
    directGate.release(); assert.equal((await direct).status, 200);
  } finally { gate.release(); directGate.release(); await env.close(); await closeHttpServer(hub); }
});

test('succession fence counts an unacknowledged in-flight card and excludes another session', async () => {
  const root = await temp();
  const gate = createMockGate('card relay');
  const hub = await hubServer(200, { cardGate: gate });
  const env = await service(root, { config: { hub_url: hub.url } });
  try {
    const started = await start(env, { brief: '' });
    const session = env.instance.sessions[started.name];
    session.status = 'ready'; session.pending_initial = ''; session.turn_active = false;
    const request = { action: 'fence', attempt_id: 'cards', thread_id: 't' };
    const first = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, request, hubHeader);
    assert.equal(first.body.cards_pending, 0);
    // Post after the fence is recorded, while a hub response is held.
    const posting = api(env, 'POST', '/v1/agent/cards', { kind: 'message', to: 'wc-t-worker', text: 'hello' }, agentHeader('alpha'));
    await gate.waitForReady(posting);
    await env.instance.spool('cards', { kind: 'message', session: 'wc-t-worker', thread_id: 't' });
    const pending = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, request, hubHeader);
    assert.ok(pending.body.cards_pending >= 1);
    gate.release();
    await posting;
    const deadline = Date.now() + 5000;
    let again;
    do {
      again = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, request, hubHeader);
      if (!again.body.cards_pending) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < deadline);
    assert.equal(again.body.cards_pending, 0);
    await env.instance.drainSpool('cards');
    await env.instance.drainSpool('cards');
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).filter(file => file.endsWith('.json')).length, 0);
    hub.setStatus(503);
    const spooled = await env.instance.spool('cards', { kind: 'message', session: started.name, thread_id: 't' });
    await env.instance.drainSpool('cards');
    await env.instance.drainSpool('cards');
    assert.ok(hub.calls.some(call => call.status === 503 && JSON.parse(call.body).delivery_id === spooled.payload.delivery_id));
    const outage = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, request, hubHeader);
    assert.ok(outage.body.cards_pending >= 1);
    hub.setStatus(200);
    const recoveryDeadline = Date.now() + 5000;
    do {
      again = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, request, hubHeader);
      if (!again.body.cards_pending) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    } while (Date.now() < recoveryDeadline);
    assert.equal(again.body.cards_pending, 0);
  } finally { gate.release(); await env.close(); await hub.close(); }
});

test('succession decisions survive closing and reopening the machine service', async () => {
  const root = await temp();
  let env = await service(root);
  try {
    const predecessor = await start(env, { name: 'wc-t-lead' });
    const candidate = await start(env, { name: 'wc-t-lead-2', idle_start: true, restart_attempt: 'takeover' });
    const outgoing = env.instance.sessions[predecessor.name];
    outgoing.status = 'ready'; outgoing.pending_initial = ''; outgoing.turn_active = false;
    const action = (name, action, attempt_id) => api(env, 'POST', `/v1/sessions/${name}/succession`, { action, thread_id: 't', attempt_id }, hubHeader);
    assert.equal((await action(predecessor.name, 'fence', 'takeover')).body.state, 'fenced');
    assert.equal((await action(candidate.name, 'activate', 'takeover')).body.state, 'activated');
    assert.equal((await action('wc-t-lead-3', 'abort', 'aborted')).body.state, 'aborted');
    await env.close();
    env = await service(root);
    assert.equal((await action(predecessor.name, 'status', 'takeover')).body.state, 'fenced');
    assert.equal((await action(candidate.name, 'status', 'takeover')).body.state, 'activated');
    assert.equal((await action('wc-t-lead-3', 'status', 'aborted')).body.state, 'aborted');
  } finally { await env.close(); }
});

test('aborted idle start kills a pane that becomes ready late without emitting ready', async () => {
  const hub = await hubServer();
  const env = await service(await temp(), { pane: 'booting', config: { hub_url: hub.url } });
  try {
    const started = await start(env, { idle_start: true, restart_attempt: 'late-ready' });
    const session = env.instance.sessions[started.name];
    env.instance.liveTmux = () => new Set();
    const aborted = await api(env, 'POST', `/v1/sessions/${started.name}/succession`, { action: 'abort', thread_id: 't', attempt_id: 'late-ready' }, hubHeader);
    assert.equal(aborted.body.state, 'aborted');
    await write(env.fake.pane, readyClaude);
    await env.instance.checkReady(session);
    assert.match(await log(env), /kill-session -t =wc-t-lead/);
    assert.equal(hub.calls.map(call => JSON.parse(call.body)).some(event => event.type === 'ready'), false);
  } finally { await env.close(); await hub.close(); }
});

test('archive cancels a dispatched but unregistered gated launch before removing checkout', async () => {
  const root = await temp();
  const env = await service(root);
  const gate = createMockGate('prepare gated launch');
  try {
    const original = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await gate.hold(); return original(...args); };
    env.instance.liveTmux = () => new Set();
    const name = 'wc-t-lead-2', attempt = 'archive-launch';
    const worktree = path.join(root, 'worktree');
    await fs.mkdir(worktree, { recursive: true });
    const launch = api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 't', token: 'alpha', name, worktree, idle_start: true, restart_attempt: attempt }, hubHeader);
    await gate.waitForReady(launch);
    const body = { thread_id: 't', cancel_attempts: [{ name, restart_attempt: attempt }] };
    const pending = await api(env, 'POST', '/v1/archive', body, hubHeader);
    assert.equal(pending.body.pending, true);
    gate.release();
    assert.equal((await launch).status, 409);
    assert.equal(env.instance.sessions[name], undefined);
    const retry = await api(env, 'POST', '/v1/archive', body, hubHeader);
    assert.notEqual(retry.body.pending, true);
    assert.equal((await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 't', token: 'alpha', name, worktree, idle_start: true, restart_attempt: attempt }, hubHeader)).status, 409);
  } finally { gate.release(); await env.close(); }
});

test('limit hooks remain deliverable for fenced and idle-start leads', async () => {
  const hub = await hubServer();
  const env = await service(await temp(), { config: { hub_url: hub.url } });
  try {
    const predecessor = await start(env, { name: 'wc-t-lead' });
    const candidate = await start(env, { name: 'wc-t-lead-2', idle_start: true, restart_attempt: 'limit' });
    const session = env.instance.sessions[predecessor.name];
    session.status = 'ready'; session.pending_initial = ''; session.turn_active = false;
    const fenced = await api(env, 'POST', `/v1/sessions/${predecessor.name}/succession`, { action: 'fence', thread_id: 't', attempt_id: 'limit' }, hubHeader);
    assert.equal(fenced.body.state, 'fenced');
    for (const name of [predecessor.name, candidate.name]) {
      await env.instance.hook(name, { type: 'limit-hit', error: 'rate limited' });
      assert.ok(hub.calls.map(call => JSON.parse(call.body)).some(event => event.session === name && event.type === 'limit-hit'));
    }
  } finally { await env.close(); await hub.close(); }
});

test('Codex idle start emits attempt readiness without a role turn', async () => {
  const hub = await hubServer();
  const env = await service(await temp(), { pane: readyCodex, config: { hub_url: hub.url } });
  try {
    const candidate = await start(env, { cli: 'codex', idle_start: true, restart_attempt: 'codex-idle', brief: 'do not submit' });
    const session = env.instance.sessions[candidate.name];
    await env.instance.checkReady(session);
    assert.equal(session.status, 'ready');
    assert.equal(session.pending_initial, '');
    assert.doesNotMatch(await log(env), /do not submit/);
    const ready = hub.calls.map(call => JSON.parse(call.body)).find(event => event.type === 'ready');
    assert.equal(ready.restart_attempt, 'codex-idle');
    assert.equal(ready.idle_start, true);
  } finally { await env.close(); await hub.close(); }
});

test('kept transcript tail proofs read only appended bytes and reject revisions', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'range.jsonl');
    const prefix = '{"value":"' + 'x'.repeat(100000) + '"}\n'; const suffix = '{"value":"é"}\n';
    await write(source, prefix); await env.instance.copyTranscript(session, source); session.source_transcript = source;
    const route = `/v1/sessions/${session.name}/transcript`; const get = async q => (await api(env, 'GET', route + q, undefined, hubHeader)).body;
    const first = await get(''); assert.equal(first.start, undefined); assert.equal(first.data, prefix);
    const proof = value => encodeURIComponent(`${value.gen}:${value.end}`);
    let bytes = 0; const open = fs.open;
    fs.open = async (file, ...args) => { const handle = await open(file, ...args); if (file === session.transcript_path) { const read = handle.read.bind(handle); handle.read = async (...params) => { const result = await read(...params); bytes += result.bytesRead; return result; }; } return handle; };
    try {
      const unchanged = await get(`?tail=1&offset=${first.end}&known=${proof(first)}`); assert.deepEqual(unchanged, { unchanged: true, gen: first.gen, end: first.end }); assert.equal(bytes, 0);
      await fs.appendFile(source, suffix); const tail = await get(`?tail=1&offset=${first.end}&known=${proof(first)}`);
      assert.equal(tail.start, first.end); assert.equal(tail.data, suffix); assert.equal(bytes, Buffer.byteLength(suffix)); assert.equal(tail.gen, first.gen);
      bytes = 0; const legacy = await get(`?offset=${first.end}`); assert.equal(legacy.data, suffix); assert.equal(bytes, Buffer.byteLength(prefix + suffix));
      await fs.truncate(session.transcript_path, 0); await fs.appendFile(session.transcript_path, '{"changed":true}\n' + prefix + suffix);
      bytes = 0; const reset = await get(`?tail=1&offset=${tail.end}&known=${proof(tail)}`); assert.equal(reset.start, 0); assert.notEqual(reset.gen, tail.gen); assert.equal(bytes, reset.end);
      const mismatch = await get(`?tail=1&offset=3&known=${encodeURIComponent(`${reset.gen}:1`)}`); assert.equal(mismatch.start, 0); assert.equal(mismatch.data, reset.data);
      const unissued = await get(`?tail=1&offset=3&known=${encodeURIComponent(`${reset.gen}:3`)}`);
      assert.equal(unissued.start, 0);
      assert.equal(unissued.data, reset.data);
      env.instance.transcriptProofs.clear(); const restart = await get(`?tail=1&offset=${reset.end}&known=${proof(reset)}`); assert.equal(restart.start, 0); assert.notEqual(restart.gen, reset.gen);
      await fs.unlink(session.transcript_path); await write(session.transcript_path, prefix + suffix);
      const recreated = await get(`?tail=1&offset=${restart.end}&known=${proof(restart)}`); assert.equal(recreated.start, 0); assert.notEqual(recreated.gen, restart.gen);
      await fs.appendFile(session.transcript_path, '{"partial":');
      const complete = await env.instance.readTranscript(session.transcript_path, 0, null, true);
      assert.equal(complete.data, prefix + suffix);
      assert.equal(complete.end, Buffer.byteLength(prefix + suffix));
    } finally { fs.open = open; }
  } finally { await env.close(); }
});
test('gallery relay is synchronous, lead-only and never spooled', async () => {
  const hub = await hubServer(200, { answer: { version_id: 'v1', error: 'refused by hub' } }); const env = await service(await temp(), { config: { hub_url: hub.url } });
  try {
    const lead = await start(env); await start(env, { role: 'worker', token: 'worker-token' }); await start(env, { role: 'designer', token: 'designer-token' });
    const post = token => api(env, 'POST', '/v1/agent/gallery', { op: 'publish', result_id: 'r1' }, agentHeader(token));
    assert.deepEqual(await post('alpha'), { status: 200, body: { version_id: 'v1', error: 'refused by hub' } });
    const call = hub.calls.find(c => c.path === '/api/machine/gallery'); assert.deepEqual(JSON.parse(call.body), { session: lead.name, thread_id: 't', op: 'publish', result_id: 'r1' });
    const lastBody = () => JSON.parse(hub.calls.filter(c => c.path === '/api/machine/gallery').at(-1).body);
    await api(env, 'POST', '/v1/agent/gallery', { op: 'publish', result_id: 'r2', caption: 'Phone', reply_to: 'u-1', notes: { two: 'Bigger' }, bogus: 1 }, agentHeader('alpha'));
    assert.deepEqual(lastBody(), { session: lead.name, thread_id: 't', op: 'publish', result_id: 'r2', caption: 'Phone', reply_to: 'u-1', notes: { two: 'Bigger' } });
    await api(env, 'POST', '/v1/agent/gallery', { op: 'agree', question_id: 'q', decision: 'D6', message_id: 'u-2', session: 'forged' }, agentHeader('alpha'));
    assert.deepEqual(lastBody(), { session: lead.name, thread_id: 't', op: 'agree', question_id: 'q', decision: 'D6', message_id: 'u-2' });
    await api(env, 'POST', '/v1/agent/gallery', { op: 'restore-agreed', question_id: 'q' }, agentHeader('alpha'));
    assert.deepEqual(lastBody(), { session: lead.name, thread_id: 't', op: 'restore-agreed', question_id: 'q' });
    await api(env, 'POST', '/v1/agent/gallery', { op: 'restore-baseline', version_id: 'gv-1', group_id: 'ga-1', bogus: 1 }, agentHeader('alpha'));
    assert.deepEqual(lastBody(), { session: lead.name, thread_id: 't', op: 'restore-baseline', version_id: 'gv-1', group_id: 'ga-1' });
    const count = hub.calls.length; for (const token of ['worker-token', 'designer-token']) assert.equal((await post(token)).status, 403); assert.equal(hub.calls.length, count);
    hub.setStatus(422); assert.deepEqual(await post('alpha'), { status: 422, body: { version_id: 'v1', error: 'refused by hub' } }); hub.setStatus(500); assert.equal((await post('alpha')).status, 503); await hub.close(); assert.equal((await post('alpha')).status, 503);
    async function files(dir) { const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []); return (await Promise.all(entries.map(entry => entry.isDirectory() ? files(path.join(dir, entry.name)) : [entry.name]))).flat(); }
    assert.deepEqual(await files(path.join(env.state, 'spool')), []);
  } finally { await env.close(); await hub.close().catch(() => {}); }
});
