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

test('submission and compaction HTTP routes preserve typing holds only', async () => {
  const env = await service(await temp());
  const leadInput = require('../lib/lead-input');
  const original = leadInput.submitLeadInput;
  let code = 'typing_paused';
  const fail = async () => { throw Object.assign(new Error('hold'), { status: 409, code }); };
  try {
    env.instance.submit = fail;
    env.instance.managedSubmit = fail;
    env.instance.compact = fail;
    leadInput.submitLeadInput = fail;
    for (const path of ['/v1/sessions/wc-t-lead/submit', '/v1/managed-turns/wc-t-lead/submit', '/v1/lead-input/wc-t-lead/submit', '/v1/sessions/wc-t-lead/compact']) {
      for (code of ['typing_paused', 'typing_draft', 'OTHER']) {
        const result = await api(env, 'POST', path, {}, hubHeader);
        assert.equal(result.status, 409);
        assert.deepEqual(result.body, { error: 'hold', ...(code === 'OTHER' ? {} : { code }) });
      }
    }
  } finally { leadInput.submitLeadInput = original; await env.close(); }
});

test('legacy keys cannot bypass another view owning a lead or worker pane', async () => {
  const { createTerminalTyping } = require('../lib/terminal-typing');
  const instance = Object.create(MachineService.prototype);
  instance.sessions = {};
  instance.managed = name => instance.sessions[name];
  instance.withSessionLock = async (_name, fn) => fn();
  instance.withHookLock = async (_name, fn) => fn();
  instance.archiveInputClosed = () => false;
  instance.assertSuccessionInput = () => {};
  const writes = [];
  instance.tmux = args => {
    if (args[0] === 'display-message') return { ok: true, stdout: `${args[3].slice(1, -1)}\t123\t@1\t%2\t0\n` };
    writes.push(args); return { ok: true };
  };
  instance.pane = () => { throw new Error('unexpected pane observation'); };
  instance.typing = createTerminalTyping(instance, { randomUUID: () => 'epoch' });
  for (const role of ['lead', 'worker']) {
    const name = `wc-typing-${role}`;
    const session = instance.sessions[name] = { name, role, cli: 'pi', session_instance: `instance-${role}`, pane_generation: 1, status: 'ready', thread_id: 'typing' };
    const meta = instance.typing.metadata(session);
    const input = { op: 'acquire', session_instance: session.session_instance, pane_generation: 1, epoch: meta.epoch, revision: meta.revision, view: 'view', generation: 'generation' };
    const acquired = await instance.typing.execute(name, input);
    await assert.rejects(instance.rawKeys(name, 'x'), { status: 409, code: 'typing_paused' });
    assert.equal(writes.length, 0);
    await instance.typing.execute(name, { ...input, op: 'release', revision: acquired.typing.revision });
    assert.deepEqual(await instance.rawKeys(name, 'x'), { ok: true, compacting: false });
    assert.deepEqual(writes.pop(), ['send-keys', '-t', name, 'x']);
  }
});

for (const managed of [false, true]) {
  test(`manual Typing transfers the exact ${managed ? 'managed-turn' : 'legacy worker'} write while verification waits`, async () => {
    const env = await service(await temp(), { pane: readyCodex, serviceOptions: { pasteSettleMs: 0, submitVerifyTimeoutMs: 0 } });
    const adapter = require('../../connectors/codex/machine');
    const methods = ['submitBaseline', 'submitCheck', 'managedTurnBaseline', 'observeTerminalState', 'submissionOutcome'];
    const originals = Object.fromEntries(methods.map(key => [key, adapter[key]]));
    const verifier = createMockGate('post-write legacy verifier');
    const lookup = createMockGate('protected submission status lookup');
    const atomicWrite = createMockGate('durable intent before paste');
    let submission, batch, pendingStatus, acquire, reads = 0, checks = 0;
    const duringVerification = async request => {
      let timeout;
      try {
        return await Promise.race([request, new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('request waited for legacy verification')), 5000);
        })]);
      } finally { clearTimeout(timeout); }
    };
    try {
      const started = await start(env, { cli: 'codex', role: managed ? 'lead' : 'worker' });
      const session = env.instance.sessions[started.name];
      assert.equal(session.status, 'ready');
      session.turn_active = false;
      const binding = { session_instance: session.session_instance, pane_generation: session.pane_generation };
      const legacyUrl = `/v1/sessions/${session.name}/submit`;
      const submitUrl = managed ? `/v1/managed-turns/${session.name}/submit` : legacyUrl;
      const send = id => api(env, 'POST', submitUrl, { text: 'Original input', submit_id: id }, hubHeader);
      const status = id => api(env, 'GET', `${legacyUrl}/${id}`, undefined, hubHeader);
      const type = (op, data = {}) => api(env, 'POST', `/v1/sessions/${session.name}/typing`, { ...owner, op, ...data }, hubHeader);
      const meta = env.instance.typing.metadata(session);
      const owner = { ...binding, view: 'view', generation: 'generation', epoch: meta.epoch, revision: meta.revision };
      adapter.submitBaseline = () => ({ transcriptSize: 17 });
      adapter.managedTurnBaseline = () => ({ file: 'rollout', dev: 1, ino: 1, boundary_offset: 17, text_digest: 'digest' });
      adapter.submitCheck = async () => ++checks === 1 ? verifier.hold() : 'accepted';
      adapter.submissionOutcome = async observed => {
        const result = await lookup.hold();
        if (result) observed.protected_submit.turn_id = 'old-turn';
        return result;
      };
      let composer = { found: true, focused: true, empty: true };
      adapter.observeTerminalState = () => { reads++; return { focus: composer.focused ? 'composer' : 'other', composer }; };
      const tmux = env.instance.tmux.bind(env.instance);
      const writes = [];
      env.instance.tmux = (args, options) => {
        if (['paste-buffer', 'send-keys'].includes(args[0])) writes.push(args);
        if (args[0] === 'paste-buffer') composer = { found: true, focused: true, empty: false };
        if (args[0] === 'send-keys' && args.includes('Enter')) composer = { found: true, focused: true, empty: true };
        return tmux(args, options);
      };
      if (managed) {
        const save = env.instance.persistSessions.bind(env.instance);
        env.instance.persistSessions = async () => {
          await save();
          if (session.legacy_submit_attempts?.[0]?.id === 'original' && !writes.length) await atomicWrite.hold();
        };
      }
      submission = send('original');
      if (managed) {
        await atomicWrite.waitForReady(submission);
        assert.equal(writes.length, 0);
        const queued = env.instance.submitQueues.get(session.name);
        acquire = env.instance.typing.execute(session.name, { ...owner, op: 'acquire' });
        assert.notEqual(env.instance.submitQueues.get(session.name), queued);
        assert.equal(env.instance.typing.isActive(session), false);
        atomicWrite.release();
      }
      await verifier.waitForReady(submission);
      assert.deepEqual(writes.map(args => args[0]), ['paste-buffer', 'send-keys']);
      const persisted = async () => JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'))[session.name];
      const intent = (await persisted()).legacy_submit_attempts[0];
      assert.equal(intent.id, 'original');
      assert.equal(intent.text, 'Original input');
      assert.equal(intent.transcript_offset, 17);
      assert.deepEqual({ session_instance: intent.session_instance, pane_generation: intent.pane_generation }, binding);
      if (managed) {
        const pending = await persisted();
        assert.equal(pending.managed_turn.submit_id, 'original');
        assert.equal(pending.managed_turn.in_flight, true);
        assert.equal(pending.protected_submits.original.id, 'original');
        for (const [id, generation, state] of [['older', binding.pane_generation, 'running'],
          ['other-pane', binding.pane_generation - 1, 'running'], ['confirmed', binding.pane_generation, 'done']]) {
          session.accepted_submits[id] = { id, accepted: state === 'done', state };
          session.protected_submits[id] = { id, pane_generation: generation, text: id, state };
        }
        pendingStatus = status('original');
        await lookup.waitForReady(pendingStatus);
        owner.revision = (await duringVerification(acquire)).typing.revision;
      } else {
        assert.equal((await duringVerification(send('competing'))).status, 503);
        const acquired = await duringVerification(type('acquire'));
        assert.equal(acquired.status, 200);
        owner.revision = acquired.body.typing.revision;
      }
      assert.equal((await duringVerification(send('no-effect'))).body.code, 'typing_paused');
      const readsBeforeBatch = reads;
      batch = type('batch', { seq: 1, entries: [{ text: 'manual draft' }, { key: 'Left' }] });
      const typed = await duringVerification(batch);
      assert.equal(typed.status, 200, JSON.stringify(typed.body));
      assert.equal(reads, readsBeforeBatch);
      assert.deepEqual(writes.map(args => args.at(-1)), [`=${session.name}:@1.%2`, 'Enter', 'manual draft', 'Left']);
      const transferred = { id: 'original', state: 'unknown', ...binding, terminal_transferred: true };
      const held = (await persisted()).legacy_submit_attempts[0];
      assert.equal(held.state, 'terminal_transferred');
      assert.equal(held.attempt_id, intent.attempt_id);
      assert.equal(held.text, intent.text);
      assert.deepEqual((await duringVerification(status('original'))).body.submission, transferred);
      assert.deepEqual((await duringVerification(send('original'))).body.submission, transferred);
      if (managed) {
        assert.equal(held.evidence.id, 'original');
        assert.equal(session.managed_turn.invalidated, true);
        assert.equal((await status('older')).body.submission.terminal_transferred, true);
        assert.equal(session.protected_submits['other-pane'].state, 'running');
        assert.equal((await status('confirmed')).body.submission.state, 'done');
        lookup.release({ id: 'original', state: 'done', consumed: true });
        assert.deepEqual((await pendingStatus).body.submission, transferred);
      }
      assert.equal((await type('release')).status, 200);
      assert.equal(writes.length, 4);
      assert.equal(Boolean(session.turn_active), false);

      composer = { found: true, focused: false, empty: true };
      assert.equal((await send('next')).body.code, 'typing_draft');
      composer = { found: true, focused: true, empty: false };
      assert.equal((await send('next')).body.code, 'typing_draft');
      assert.equal(writes.length, 4);
      assert.equal((await status('next')).status, 404);
      composer = { found: true, focused: true, empty: true };
      assert.equal((await duringVerification(send('next'))).status, 200);
      assert.equal(writes.length, 6);
      const laterTurn = session.managed_turn;
      if (managed) verifier.release('accepted');
      else verifier.release('pending-enter');
      assert.deepEqual((await submission).body.submission, transferred);
      assert.equal(writes.length, 6);
      assert.equal(checks, 2);
      assert.equal(session.managed_turn, laterTurn);
      assert.deepEqual((await status('original')).body.submission, transferred);

      assert.equal((await api(env, 'DELETE', `/v1/sessions/${session.name}`, undefined, hubHeader)).status, 200);
      assert.deepEqual((await status('original')).body.submission, transferred);
      assert.deepEqual((await send('original')).body.submission, transferred);
      // Archive forgets the stopped worker, but its transferred receipt survives.
      if (managed) delete env.instance.sessions[session.name];
      else assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: session.thread_id }, hubHeader)).status, 200);
      assert.equal(env.instance.sessions[session.name], undefined);
      assert.deepEqual((await status('original')).body.submission, transferred);
      env.instance.sessions[session.name] = { ...started, status: 'ready', session_instance: 'replacement', pane_generation: 2 };
      assert.deepEqual((await send('original')).body.submission, transferred);
      assert.equal(writes.length, 6);
    } finally {
      atomicWrite.release();
      lookup.release(null);
      verifier.release('dropped');
      await Promise.allSettled([submission, batch, pendingStatus, acquire]);
      for (const key of methods) {
        if (originals[key] === undefined) delete adapter[key];
        else adapter[key] = originals[key];
      }
      await env.close();
    }
  });
}

test('compaction refuses an idle pane while legacy submit verification is held', async () => {
  const root = await temp();
  const pane = await fs.readFile(path.join(__dirname, 'fixtures/agy/idle.txt'), 'utf8');
  const env = await service(root, { pane, serviceOptions: { pasteSettleMs: 0, submitVerifyTimeoutMs: 0, submitMaxRetries: 0 } });
  const adapter = require('../../connectors/agy/machine');
  const originalCheck = adapter.submitCheck;
  const verifier = createMockGate('post-write legacy verifier');
  const name = 'wc-compaction-legacy-worker', url = `/v1/sessions/${name}`;
  let submission;
  try {
    const transcript = path.join(root, 'agy-transcript.jsonl');
    await fs.writeFile(transcript, '');
    const session = env.instance.sessions[name] = {
      name, role: 'worker', cli: 'agy', thread_id: 'compaction-legacy', status: 'ready',
      session_instance: 'compaction-legacy-pane', pane_generation: 1, turn_active: false, source_transcript: transcript,
    };
    assert.equal(adapter.compactReady(session, pane), true);
    adapter.submitCheck = () => verifier.hold();
    const paneWrites = async () => (await log(env)).split('\n').filter(line => /^tmux (load-buffer|paste-buffer|send-keys) /.test(line));
    await withEnv({ FAKE_SESSIONS: name }, async () => {
      submission = api(env, 'POST', `${url}/submit`, { text: 'Original input', submit_id: 'legacy' }, hubHeader);
      await verifier.waitForReady(submission);
      assert.equal(session.turn_active, false);
      const originalWrites = await paneWrites();
      assert.equal(originalWrites.length, 3);
      assert.equal(originalWrites.at(-1), `tmux send-keys -t =${name}:@1.%2 Enter`);

      const compaction = await fetch(`${env.base}${url}/compact`, { method: 'POST', headers: hubHeader, signal: AbortSignal.timeout(5000) });
      const result = await compaction.json();
      assert.equal(compaction.status, 409, JSON.stringify(result));
      assert.deepEqual(result, { error: 'session is not ready for compaction' });
      assert.equal(session.compacting, undefined);
      assert.deepEqual(await paneWrites(), originalWrites);

      verifier.release('accepted');
      assert.equal((await submission).status, 200);
    });
  } finally {
    verifier.release('accepted');
    await Promise.allSettled([submission]);
    adapter.submitCheck = originalCheck;
    env.instance.stopCompactionWatcher(name);
    await env.close();
  }
});

test('legacy submit uses the Pi live composer seam after manual Typing', async () => {
  const env = await service(await temp(), { serviceOptions: { pasteSettleMs: 0 } });
  const adapter = require('../../connectors/pi/machine');
  const original = adapter.manualResumeComposer;
  try {
    const started = await start(env, { role: 'worker' });
    const session = env.instance.sessions[started.name];
    session.cli = 'pi';
    const binding = { session_instance: session.session_instance, pane_generation: session.pane_generation };
    session.typing_takeover = { ...binding, stamp: 'test-takeover' };
    const drafts = ['ready footer, unknown editor', 'ready footer, draft', 'ready footer, empty editor'];
    let inspections = 0;
    adapter.manualResumeComposer = (observed, pane, screen) => {
      assert.equal(observed, session);
      assert.deepEqual(screen, { cursorX: 0, cursorY: 3, paneHeight: 5, inMode: false });
      const i = drafts.indexOf(pane.trim());
      assert.ok(i >= 0);
      inspections++;
      return [null, { focused: true, empty: false }, { focused: true, empty: true }][i];
    };
    const before = (await log(env)).split('\n').length;
    for (const [i, pane] of drafts.entries()) {
      await write(env.fake.pane, pane);
      const result = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'queued', submit_id: 'queue-id' }, hubHeader);
      assert.equal(result.status, i < 2 ? 409 : 200, JSON.stringify(result.body));
      if (i < 2) assert.equal(result.body.code, 'typing_draft');
    }
    const writes = (await log(env)).split('\n').slice(before - 1).filter(line => /paste-buffer|send-keys/.test(line));
    assert.equal(writes.length, 2);
    assert.equal(inspections, 4);
  } finally {
    if (original === undefined) delete adapter.manualResumeComposer;
    else adapter.manualResumeComposer = original;
    await env.close();
  }
});

test('hub route refuses a session token', async () => {
  const env = await service(await temp()); try { assert.equal((await api(env, 'GET', '/v1/sessions', undefined, { 'x-wheelchair-session-token': 'alpha' })).status, 401); } finally { await env.close(); }
});
test('archive stops the thread sessions and not another thread', async () => {
  const env = await service(await temp()); try {
    await start(env, { role: 'lead', thread_id: 'archive', token: 'archive-token' });
    await start(env, { role: 'worker', thread_id: 'archive', token: 'archive-worker-token' });
    await start(env, { role: 'lead', thread_id: 'other', token: 'other-token' });
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 'archive' }, hubHeader);
    assert.equal(result.status, 200); assert.deepEqual(result.body.stopped.sort(), ['wc-archive-lead', 'wc-archive-worker']);
    assert.equal(env.instance.sessions['wc-archive-lead'], undefined);
    assert.equal(env.instance.sessions['wc-other-lead'].thread_id, 'other');
    assert.match(await log(env), /kill-session -t =wc-archive-lead/);
    assert.match(await log(env), /kill-session -t =wc-archive-worker/);
    assert.doesNotMatch(await log(env), /kill-session -t =wc-other-lead/);
  } finally { await env.close(); }
});
test('archive commits a dirty worktree and removes it while retaining its branch', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'archive-dirty');
    await write(path.join(worktree, 'dirty.txt'), 'unfinished\n');
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-dirty' }, hubHeader);
    assert.equal(result.status, 200); assert.deepEqual(result.body.removed, [worktree]);
    assert.equal(result.body.committed[0].worktree, worktree);
    assert.match(git(['-C', repo, 'log', '-1', '--format=%s', 'wc/archive-dirty']).stdout, /^WIP: archived\n$/);
    assert.equal(git(['-C', repo, 'branch', '--list', 'wc/archive-dirty']).stdout.trim(), 'wc/archive-dirty');
    await assert.rejects(fs.access(worktree));
  } finally { await env.close(); }
});
test('archive forgets sessions whose worktree was already removed', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'archive-gone');
    git(['-C', repo, 'worktree', 'remove', '--force', worktree]);
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-gone' }, hubHeader);
    assert.equal(result.status, 200); assert.deepEqual(result.body.kept, []);
    assert.equal(env.instance.sessions['wc-archive-gone-lead'], undefined);
  } finally { await env.close(); }
});
test('archive commits a worktree mid-merge as it stands', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'archive-merge');
    await write(path.join(worktree, 'conflict.txt'), 'worktree\n');
    git(['-C', worktree, 'add', 'conflict.txt']); git(['-C', worktree, 'commit', '-m', 'worktree change']);
    git(['-C', repo, 'checkout', '-b', 'archive-merge-conflict']);
    await write(path.join(repo, 'conflict.txt'), 'other\n');
    git(['-C', repo, 'add', 'conflict.txt']); git(['-C', repo, 'commit', '-m', 'other change']);
    assert.equal(git(['-C', worktree, 'merge', 'archive-merge-conflict'], { allowFailure: true }).status, 1);
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-merge' }, hubHeader);
    assert.equal(result.status, 200); assert.deepEqual(result.body.removed, [worktree]);
    assert.match(git(['-C', repo, 'log', '-1', '--format=%s', 'wc/archive-merge']).stdout, /^WIP: archived \(mid-merge\)\n$/);
  } finally { await env.close(); }
});
test('archive keeps and reports a worktree mid-rebase', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'archive-rebase');
    await write(path.join(worktree, 'rebase.txt'), 'worktree\n');
    git(['-C', worktree, 'add', 'rebase.txt']); git(['-C', worktree, 'commit', '-m', 'worktree change']);
    await write(path.join(repo, 'rebase.txt'), 'main\n');
    git(['-C', repo, 'add', 'rebase.txt']); git(['-C', repo, 'commit', '-m', 'main change']);
    assert.equal(git(['-C', worktree, 'rebase', 'main'], { allowFailure: true }).status, 1);
    await write(path.join(env.state, 'uploads', 'archive-rebase', '1-file'), 'saved');
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-rebase' }, hubHeader);
    assert.equal(result.body.uploads_removed, null);
    assert.equal(await fs.readFile(path.join(env.state, 'uploads', 'archive-rebase', '1-file'), 'utf8'), 'saved');
    assert.equal(env.instance.archivedThreads.has('archive-rebase'), false);
    assert.equal(result.status, 200); assert.deepEqual(result.body.removed, []);
    assert.deepEqual(result.body.kept, [{ worktree, reason: 'rebase in progress' }]);
    await fs.access(worktree);
  } finally { await env.close(); }
});
test('a retained rebase worktree is removed by archive after the rebase is aborted', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'archive-rebase-retry');
    const mapper = await start(env, { role: 'mapper', thread_id: 'archive-rebase-retry', token: 'archive-rebase-retry-mapper', worktree });
    await write(path.join(worktree, 'rebase.txt'), 'worktree\n');
    git(['-C', worktree, 'add', 'rebase.txt']); git(['-C', worktree, 'commit', '-m', 'worktree change']);
    await write(path.join(repo, 'rebase.txt'), 'main\n');
    git(['-C', repo, 'add', 'rebase.txt']); git(['-C', repo, 'commit', '-m', 'main change']);
    assert.equal(git(['-C', worktree, 'rebase', 'main'], { allowFailure: true }).status, 1);
    const first = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-rebase-retry' }, hubHeader);
    assert.deepEqual(first.body.kept, [{ worktree, reason: 'rebase in progress' }]);
    const name = 'wc-archive-rebase-retry-lead';
    assert.equal(env.instance.sessions[name].archived_pending, true);
    assert.equal(env.instance.sessions[name].status, 'stopped');
    assert.equal(env.instance.sessions[mapper.name].archived_pending, true);
    git(['-C', worktree, 'rebase', '--abort']);
    const second = await api(env, 'POST', '/v1/archive', { thread_id: 'archive-rebase-retry' }, hubHeader);
    assert.deepEqual(second.body.kept, []);
    assert.deepEqual(second.body.removed, [worktree]);
    assert.equal(env.instance.sessions[name], undefined);
    await assert.rejects(fs.access(worktree));
  } finally { await env.close(); }
});
test('archive route refuses a session token', async () => {
  const env = await service(await temp()); try { await start(env); assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: 't' }, { 'x-wheelchair-session-token': 'alpha' })).status, 401); } finally { await env.close(); }
});
test('agent route refuses the machine secret', async () => {
  const env = await service(await temp()); try { await start(env); assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, hubHeader)).status, 401); } finally { await env.close(); }
});
test('Claude command line has session, hooks, bypass permission, and appended role prompt', async () => {
  const env = await service(await temp(), { pane: trustDialog }); try { await start(env); const calls = await log(env); assert.match(calls, /'claude' '--session-id' .* '--settings' .* '--permission-mode' 'bypassPermissions' '--append-system-prompt-file'/); assert.match(calls, /'WHEELCHAIR_MACHINE_ORIGIN=http:\/\/127\.0\.0\.1:\d+'/); const settings = await fs.readdir(path.join(env.state, 'settings')); const text = await fs.readFile(path.join(env.state, 'settings', settings[0]), 'utf8'); assert.match(text, /"Stop"/); assert.match(text, /"Notification"/); assert.match(text, /"cleanupPeriodDays":30/); assert.match(text, /"promptSuggestionEnabled":false/); } finally { await env.close(); }
});
test('Codex command line has session-name notify and inline projects trust', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try { await start(env, { cli: 'codex', role: 'worker', token: 'beta', brief: 'build it' }); const calls = await log(env); assert.match(calls, /'codex' '--dangerously-bypass-approvals-and-sandbox'/); assert.match(calls, /notify=\[.*"codex","wc-t-worker"\]/); assert.match(calls, /projects=\{.*trust_level/); assert.match(calls, /check_for_update_on_startup=false/); assert.match(calls, /\[wc:role\]/); } finally { await env.close(); }
});
// Captured from Claude Code 2.1.358 in a linked worktree.
const worktreeTrust = 'Trust this repository?\n\n /work/repo\n Opened from /work/tree\n\n Files here can run code without asking. Learn more\n\n ❯ No, exit\n   Yes, I trust this repository\n\n enter to confirm · esc to cancel\n';
const selectYes = pane => pane.replace(' ❯ No, exit\n   Yes', '   No, exit\n ❯ Yes');
test('Claude trust screens are confirmed only once Yes is shown selected', async () => {
  for (const pane of [trustDialog, worktreeTrust]) {
    const env = await service(await temp(), { pane }); try {
      await start(env); const session = env.instance.sessions['wc-t-lead'];
      await env.instance.checkReady(session); await env.instance.checkReady(session);
      let calls = await log(env);
      assert.equal(calls.match(/send-keys -t wc-t-lead Down/g).length, 1, 'a slow screen gets no second move');
      assert.doesNotMatch(calls, /send-keys -t wc-t-lead Enter/); assert.equal(session.trust_answered, undefined);
      env.instance.trustMoveRetryMs = 0; await env.instance.checkReady(session);
      assert.ok((await log(env)).match(/send-keys -t wc-t-lead Down/g).length >= 2, 'a lost move is retried');
      await write(env.fake.pane, selectYes(pane)); await env.instance.checkReady(session);
      calls = await log(env); assert.match(calls, /send-keys -t wc-t-lead Enter/); assert.equal(session.trust_answered, true);
    } finally { await env.close(); }
  }
});
test('Claude leaves wider trust grants and unknown layouts to the user', () => {
  const adapter = require('../../connectors/claude/machine.js');
  const ready = '⏵⏵ bypass permissions on\n❯ \n';
  assert.deepEqual(adapter.answerPrompts({}, '❯ 1. Yes, I trust this folder\n  2. No, exit\n'), { step: 'trust', keys: ['Enter'] });
  assert.deepEqual(adapter.answerPrompts({}, '  1. Yes, I trust this folder\n❯ 2. No, exit\n'), { step: 'trust-select', keys: ['Up'] });
  for (const pane of [
    worktreeTrust.replace('this repository\n\n enter', 'this repository and my home folder\n\n enter'),
    worktreeTrust.replace('this repository\n\n enter', 'this repository\n   and my home folder\n\n enter'),
    selectYes(worktreeTrust).replace('this repository\n\n enter', 'this repository\n   and my home folder\n\n enter'),
    selectYes(worktreeTrust).replace('this repository\n\n enter', 'this repository\n   Something new\n\n enter'),
    selectYes(worktreeTrust).replace('   No, exit', '   Something new\n   No, exit'),
    worktreeTrust.replace(' ❯ No', '   No'),
    worktreeTrust.replace('   Yes', ' ❯ Yes'),
    worktreeTrust.replace('   Yes, I trust', '   Something new\n   Yes, I trust'),
    'I would pick "Yes, I trust this repository" there.\n',
  ]) assert.equal(adapter.answerPrompts({}, pane), null, pane);
  for (const pane of [worktreeTrust, worktreeTrust.replace('this repository\n\n enter', 'this repository and my home folder\n\n enter')]) {
    assert.equal(adapter.readyText({ permission_mode: 'bypass' }, pane + ready), false);
  }
});
test('every provider starts a thread agent with its worktree trusted', async () => {
  const connectors = require('../../connectors');
  const context = { stateDir: await temp(), promptPath: '/prompt', tools: false, kimiExecutable: 'kimi' };
  const command = cli => connectors.machine(cli).command({ role: 'lead' }, { name: 'wc-t-lead', role: 'lead', cli_session_id: 'id', permission_mode: 'bypass', codex_mode: 'unrestricted' }, '/work', context);
  const kimiTrust = connectors.machine('kimi').answerPrompts({}, 'Trust this folder?\n❯ Trust and continue\n  Exit');
  const trusted = {
    claude: () => connectors.machine('claude').answerPrompts({}, selectYes(worktreeTrust))?.step === 'trust',
    codex: () => command('codex').argv.includes('projects={"/work"={trust_level="trusted"}}'),
    agy: () => command('agy').settings.trustedWorkspaces.includes('/work'),
    pi: () => command('pi').argv.includes('--approve'),
    kimi: () => kimiTrust?.step === 'trust',
  };
  for (const cli of ['claude', 'codex', 'agy', 'kimi', 'pi']) assert.equal(trusted[cli](), true, cli);
});
test('startup keys and the first message wait while someone types in a starting terminal', async () => {
  const env = await service(await temp(), { pane: 'loading' }); try {
    await start(env, { brief: 'first job' }); const session = env.instance.sessions['wc-t-lead'];
    assert.equal(session.status, 'starting');
    const typing = (await api(env, 'GET', '/v1/sessions/wc-t-lead/pane', undefined, hubHeader)).body.typing;
    const { state: _state, ...scope } = typing; const view = { ...scope, view: 'v', generation: 'g' };
    const post = body => api(env, 'POST', '/v1/sessions/wc-t-lead/typing', body, hubHeader);
    const acquired = await post({ ...view, op: 'acquire' }); assert.equal(acquired.status, 200, JSON.stringify(acquired.body));
    const owned = { ...view, revision: acquired.body.typing.revision };
    await write(env.fake.pane, worktreeTrust); await env.instance.checkReady(session);
    assert.doesNotMatch(await log(env), /send-keys/);
    assert.equal((await post({ ...owned, op: 'batch', seq: 1, entries: [{ key: 'Down' }] })).status, 200);
    assert.match(await log(env), /send-keys -t =wc-t-lead:@1\.%2 -- Down/);
    await write(env.fake.pane, readyClaude); await env.instance.checkReady(session);
    assert.equal(session.status, 'starting'); assert.doesNotMatch(await log(env), /paste-buffer/);
    assert.equal((await post({ ...owned, op: 'release' })).body.typing.state, 'idle');
    await env.instance.checkReady(session);
    assert.ok(await waitFor(() => session.status === 'ready')); assert.match(await log(env), /paste-buffer/);
  } finally { await env.close(); }
});
test('a draft left after typing in a starting Pi terminal is never sent with the first message', async () => {
  const pane = draft => `escape interrupt · ctrl+c/ctrl+d clear/exit • medium\n─────\n${draft}\n─────\n/scratch\n0.0%/2.0M (auto)     openrouter/auto • medium\n`;
  const pi = require('../../connectors/pi/machine.js'), original = pi.manualResumeComposer;
  // The fake tmux reports a fixed cursor and height, so hand the real check this pane's own.
  pi.manualResumeComposer = (session, text) => original(session, text, { cursorX: 0, cursorY: 2, paneHeight: 6, inMode: false });
  const env = await service(await temp(), { pane: 'loading' }); try {
    await start(env); const session = env.instance.sessions['wc-t-lead'];
    session.cli = 'pi'; session.pending_initial = 'first job';
    session.typing_takeover = { session_instance: session.session_instance, pane_generation: session.pane_generation || 1, stamp: 's' };
    await write(env.fake.pane, pane('my draft')); await env.instance.checkReady(session);
    assert.equal(session.status, 'starting'); assert.equal(session.pending_initial, 'first job');
    assert.doesNotMatch(await log(env), /paste-buffer|send-keys/);
    await write(env.fake.pane, pane(''));
    const tmux = env.instance.tmux.bind(env.instance);
    env.instance.tmux = (args, options) => {
      const result = tmux(args, options);
      if (args[0] === 'send-keys' && args.at(-1) === 'Enter') require('node:fs').writeFileSync(env.fake.pane, 'Working ─\n');
      return result;
    };
    await env.instance.checkReady(session);
    assert.equal(session.status, 'ready'); assert.equal((await log(env)).match(/paste-buffer/g).length, 1);
  } finally { pi.manualResumeComposer = original; await env.close(); }
});
test('an unconfirmed first message never sends what someone typed while it was pending', async () => {
  for (const end of ['release', 'expiry']) {
    const env = await service(await temp(), { pane: 'loading' }); try {
      const m = env.instance; clearInterval(m.pollTimer); clearInterval(m.trustTimer);
      await start(env, { brief: 'first job' }); await Promise.all([...m.startingNames.values()]);
      const session = m.sessions['wc-t-lead'];
      Object.assign(m, { pasteLandTimeoutMs: 20, pasteStableMs: 0, pastePollMs: 1, handoffSettleMs: 0 });
      const tmux = m.tmux.bind(m); let landing = false, pastes = 0;
      m.tmux = (args, options) => { if (args[0] !== 'paste-buffer') return tmux(args, options); pastes++; return landing ? tmux(args, options) : { ok: true }; };
      await write(env.fake.pane, readyClaude); await m.checkReady(session);
      assert.equal(m.pendingPastes.get(session.name), 'first job'); assert.equal(pastes, 1);
      const { state: _state, ...scope } = (await api(env, 'GET', '/v1/sessions/wc-t-lead/pane', undefined, hubHeader)).body.typing;
      const post = body => api(env, 'POST', '/v1/sessions/wc-t-lead/typing', { ...scope, view: 'v', generation: 'g', ...body }, hubHeader);
      const revision = (await post({ op: 'acquire' })).body.typing.revision;
      assert.equal((await post({ op: 'batch', revision, seq: 1, entries: [{ text: 'my draft' }] })).status, 200);
      await write(env.fake.pane, readyClaude.replace('❯ ', '❯ my draft'));
      if (end === 'release') assert.equal((await post({ op: 'release', revision })).body.typing.state, 'idle');
      else m.typing.isActive = () => false;
      await m.checkReady(session); await m.checkReady(session);
      assert.equal(session.pending_initial, 'first job'); assert.equal(session.status, 'starting');
      assert.equal(pastes, 1); assert.doesNotMatch(await log(env), /send-keys -t wc-t-lead Enter/);
      landing = true; await write(env.fake.pane, readyClaude); await m.checkReady(session);
      assert.equal(session.status, 'ready'); assert.equal(pastes, 2); assert.match(await log(env), /send-keys -t wc-t-lead Enter/);
    } finally { await env.close(); }
  }
});
const themePicker = " Let's get started.\n\n Choose the text style that looks best with your terminal\n To change this later, run /theme\n\n     Auto (match terminal)\n ❯ ✔ Dark mode\n     Light mode\n";
const securityNotes = ' Security notes:\n 1. Claude can make mistakes.\n Press Enter to continue…\n';
test('Claude first-run theme picker and security notes are answered with Enter alone, and are not ready', async () => {
  for (const pane of [themePicker, securityNotes]) {
    const env = await service(await temp(), { pane }); try { await start(env); const calls = await log(env); assert.match(calls, /send-keys -t wc-t-lead Enter/); assert.doesNotMatch(calls, /send-keys -t wc-t-lead Down/); assert.notEqual(env.instance.sessions['wc-t-lead'].status, 'ready'); } finally { await env.close(); }
  }
  const adapter = require('../../connectors/claude/machine.js');
  assert.equal(adapter.readyText({ permission_mode: 'bypass' }, themePicker + '⏵⏵ bypass permissions on\n❯ \n'), false);
});
test('session is stuck after 30 seconds then becomes ready', async () => {
  const env = await service(await temp(), { pane: 'loading' }); try { await start(env); const session = env.instance.sessions['wc-t-lead']; session.created_at = new Date(Date.now() - 31_000).toISOString(); await env.instance.checkReady(session); assert.equal(session.status, 'stuck'); await write(env.fake.pane, readyClaude); await env.instance.checkReady(session); assert.equal(session.status, 'ready'); } finally { await env.close(); }
});
test('submit is bracketed paste followed by one Enter', async () => {
  const env = await service(await temp()); try { await start(env); await api(env, 'POST', '/v1/sessions/wc-t-lead/submit', { text: 'first\nsecond' }, hubHeader); const calls = await log(env); assert.match(calls, /load-buffer -b/); assert.match(calls, /paste-buffer -p -d -b .* -t =wc-t-lead:@1.%2/); assert.match(calls, /send-keys -t =wc-t-lead:@1.%2 Enter/); } finally { await env.close(); }
});
test('raw keys add no Enter', async () => {
  const env = await service(await temp()); try { await start(env); const before = (await log(env)).split('\n').length; await api(env, 'POST', '/v1/sessions/wc-t-lead/keys', { keys: 'C-c' }, hubHeader); const after = (await log(env)).split('\n').slice(before - 1).join('\n'); assert.match(after, /send-keys -t wc-t-lead C-c/); assert.doesNotMatch(after, /C-c Enter/); } finally { await env.close(); }
});
test('hook posts a turn-ended event', async () => {
  const env = await service(await temp()); try { await start(env); const before = (await fs.readdir(path.join(env.state, 'spool', 'events'))).length; const result = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended' }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.status, 202); assert.equal((await fs.readdir(path.join(env.state, 'spool', 'events'))).length, before + 1); } finally { await env.close(); }
});
test('hook posts a permission prompt', async () => {
  const env = await service(await temp()); try { await start(env); const result = await api(env, 'POST', '/v1/agent/hooks', { type: 'prompt', notification_type: 'permission_prompt' }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.body.ok, true); } finally { await env.close(); }
});
test('hook ignores an idle prompt', async () => {
  const env = await service(await temp()); try { await start(env); const result = await api(env, 'POST', '/v1/agent/hooks', { type: 'prompt', notification_type: 'idle_prompt' }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.body.ignored, true); } finally { await env.close(); }
});
test('down-service hook is rebound to its session and drained when service starts', async () => {
  const root = await temp(); const first = await service(root); await start(first); await first.close();
  const state = path.join(root, 'state'); const configured = JSON.parse(await fs.readFile(path.join(state, 'machine.json'), 'utf8')); await write(path.join(state, 'machine.json'), JSON.stringify({ ...configured, host: '127.0.0.1', port: 1 }));
  const hook = path.join(process.cwd(), 'machine', 'hook.sh'); const priorState = process.env.WHEELCHAIR_STATE_DIR; const priorToken = process.env.WHEELCHAIR_SESSION_TOKEN;
  process.env.WHEELCHAIR_STATE_DIR = state; process.env.WHEELCHAIR_SESSION_TOKEN = 'alpha'; spawnSync(hook, ['claude', 'wc-t-lead'], { input: JSON.stringify({ hook_event_name: 'Stop' }), encoding: 'utf8' }); restoreEnv({ WHEELCHAIR_STATE_DIR: priorState, WHEELCHAIR_SESSION_TOKEN: priorToken });
  const spooled = await Promise.all((await fs.readdir(path.join(state, 'spool', 'events'))).map(async file => JSON.parse(await fs.readFile(path.join(state, 'spool', 'events', file), 'utf8'))));
  // The first service's own ready event spooled too (no hub then); the hook's event has no thread_id until drained.
  const hooked = spooled.filter(event => event.type === 'turn-ended'); assert.equal(hooked.length, 1); assert.equal(hooked[0].thread_id, undefined);
  const hub = await hubServer(); const env = await service(root, { config: { hub_url: hub.url } }); try { await new Promise(resolve => setTimeout(resolve, 15)); assert.equal((await fs.readdir(path.join(env.state, 'spool', 'events'))).length, 0); const call = hub.calls.find(entry => entry.path === '/api/machine/events' && JSON.parse(entry.body).type === 'turn-ended'); assert.ok(call); const posted = JSON.parse(call.body); assert.equal(posted.thread_id, 't'); assert.match(posted.delivery_id, /^[0-9a-f-]{36}$/); } finally { await env.close(); await hub.close(); }
});
test('Codex binding rejects title notify and requires literal role marker plus rollout', async () => {
  const env = await service(await temp(), { pane: readyCodex }); const prior = process.env.CODEX_HOME;
  try {
    await start(env, { cli: 'codex' }); process.env.CODEX_HOME = path.join(path.dirname(env.state), 'codex');
    let result = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', 'thread-id': 'title', 'input-messages': ['Generate a concise title'] }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.body.ignored, true);
    result = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', 'thread-id': 'none', 'input-messages': ['[wc:role] work'] }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.body.ignored, true);
    await write(path.join(process.env.CODEX_HOME, 'sessions', '2026', '11', '14', 'rollout-x-real.jsonl'), '{}\n');
    result = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', 'thread-id': 'real', 'input-messages': ['[wc:role] work'] }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.body.ok, true); assert.equal(env.instance.sessions['wc-t-lead'].codex_thread_id, 'real');
  } finally { if (prior === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = prior; await env.close(); }
});
test('transcript copy dedupes content after source shrinks', async () => {
  const env = await service(await temp()); try { await start(env); const source = path.join(path.dirname(env.state), 'source.jsonl'); await write(source, '{"one":1}\n{"two":2}\n'); const session = env.instance.sessions['wc-t-lead']; await env.instance.copyTranscript(session, source); await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source); assert.equal((await fs.readFile(session.transcript_path, 'utf8')).trim().split('\n').length, 2); } finally { await env.close(); }
});
test('card spool keeps order and retries until acknowledged', async () => {
  const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try { await start(env); const first = await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'one', text: 'one' }] }, { 'x-wheelchair-session-token': 'alpha' }); const second = await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'two', text: 'two' }] }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(first.body.spooled, true); assert.equal(second.body.spooled, true); assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 2); hub.setStatus(200); await env.instance.drainSpool('cards'); assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0); const cards = hub.calls.filter(call => call.path.endsWith('/cards')); assert.equal(JSON.parse(cards.at(-2).body).delivery_id, first.body.id); assert.equal(JSON.parse(cards.at(-1).body).delivery_id, second.body.id); assert.match(cards.at(-2).body, /"id":"one"/); assert.match(cards.at(-1).body, /"id":"two"/); } finally { await env.close(); await hub.close(); }
});
test('a card stored before a hub 500 is queued and deduplicated on drain', async () => {
  const hub = await hubServer(200, { failAfterStore: true }); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env);
    const result = await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'one', text: 'one' }] }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(result.status, 202);
    assert.equal(result.body.spooled, true);
    await env.instance.drainSpool('cards');
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
    assert.equal(hub.delivered.size, 1);
    const cards = hub.calls.filter(call => call.path.endsWith('/cards')).map(call => JSON.parse(call.body));
    assert.equal(cards.length, 2);
    assert.ok(cards[0].delivery_id);
    assert.equal(cards[0].delivery_id, cards[1].delivery_id);
  } finally { await env.close(); await hub.close(); }
});
test('a refused card is returned to its worker, retained as rejected, and does not stop a following result', async () => {
  const hub = await hubServer(); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env); await start(env, { role: 'worker', token: 'worker-token' });
    const refused = await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, agentHeader('worker-token'));
    assert.equal(refused.status, 422); assert.match(refused.body.error, /worker may not post idea/);
    const rejected = await fs.readdir(path.join(env.state, 'spool', 'rejected', 'cards'));
    assert.equal(rejected.length, 1);
    const accepted = await api(env, 'POST', '/v1/agent/cards', { kind: 'result' }, agentHeader('worker-token'));
    assert.equal(accepted.status, 200);
    assert.equal(JSON.parse(hub.calls.filter(call => call.path.endsWith('/cards')).at(-1).body).kind, 'result');
  } finally { await env.close(); await hub.close(); }
});
test('a refused spooled card moves aside and the following card drains', async () => {
  const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env); await start(env, { role: 'worker', token: 'worker-token' });
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, agentHeader('worker-token'))).status, 202);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'result' }, agentHeader('worker-token'))).status, 202);
    hub.setStatus(200); await env.instance.drainSpool('cards');
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'rejected', 'cards'))).length, 1);
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
    const delivered = hub.calls.filter(call => call.path.endsWith('/cards') && call.status === 200).map(call => JSON.parse(call.body).kind);
    assert.deepEqual(delivered, ['result']);
  } finally { await env.close(); await hub.close(); }
});
test('done is never spooled when the hub is unavailable or earlier cards are waiting', async () => {
  const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env);
    const cards = path.join(env.state, 'spool', 'cards');
    const done = () => api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('alpha'));
    const first = await done(); assert.equal(first.status, 503); assert.match(first.body.error, /try again in a minute/);
    assert.equal((await fs.readdir(cards)).length, 0);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, agentHeader('alpha'))).status, 202);
    const second = await done(); assert.equal(second.status, 503); assert.match(second.body.error, /try again in a minute/);
    assert.equal((await fs.readdir(cards)).length, 1);
  } finally { await env.close(); await hub.close(); }
  const offline = await service(await temp()); try {
    await start(offline);
    assert.equal((await api(offline, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('alpha'))).status, 503);
    assert.equal((await fs.readdir(path.join(offline.state, 'spool', 'cards'))).length, 0);
  } finally { await offline.close(); }
});
test('permit is never spooled when the hub is unavailable or earlier cards are waiting', async () => {
  const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env);
    const cards = path.join(env.state, 'spool', 'cards');
    const permit = () => api(env, 'POST', '/v1/agent/cards', { kind: 'permit' }, agentHeader('alpha'));
    const first = await permit(); assert.equal(first.status, 503); assert.match(first.body.error, /the permit card was not recorded; try again in a minute/);
    assert.equal((await fs.readdir(cards)).length, 0);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, agentHeader('alpha'))).status, 202);
    const second = await permit(); assert.equal(second.status, 503); assert.match(second.body.error, /the permit card was not recorded; try again in a minute/);
    assert.equal((await fs.readdir(cards)).length, 1);
  } finally { await env.close(); await hub.close(); }
  const offline = await service(await temp()); try {
    await start(offline);
    const result = await api(offline, 'POST', '/v1/agent/cards', { kind: 'permit' }, agentHeader('alpha'));
    assert.equal(result.status, 503); assert.match(result.body.error, /the permit card was not recorded; try again in a minute/);
    assert.equal((await fs.readdir(path.join(offline.state, 'spool', 'cards'))).length, 0);
  } finally { await offline.close(); }
});
test('permit is relayed synchronously and returns the hub\'s answer', async () => {
  const hub = await hubServer(200, { answer: { id: 'permit-card-1' }, delay: 100 });
  const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env);
    const pending = api(env, 'POST', '/v1/agent/cards', { kind: 'permit', pr_url: 'https://github.com/o/r/pull/7', why: 'fix it' }, agentHeader('alpha'));
    let settled = false; pending.then(() => { settled = true; }, () => { settled = true; });
    const deadline = Date.now() + 5000;
    while (!hub.calls.some(call => call.path.endsWith('/cards')) && !settled && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    assert.ok(hub.calls.some(call => call.path.endsWith('/cards')), 'the machine must contact the hub before answering a permit card');
    const cardsWhileWaiting = await fs.readdir(path.join(env.state, 'spool', 'cards')).catch(() => []);
    assert.equal(cardsWhileWaiting.filter(file => file.endsWith('.json')).length, 0);
    const result = await pending;
    assert.equal(result.status, 200);
    assert.equal(result.body.id, 'permit-card-1');
    const cards = await fs.readdir(path.join(env.state, 'spool', 'cards')).catch(() => []);
    assert.equal(cards.filter(file => file.endsWith('.json')).length, 0);
    const calls = hub.calls.filter(call => call.path.endsWith('/cards'));
    assert.equal(calls.length, 1);
    assert.equal(JSON.parse(calls[0].body).kind, 'permit');
  } finally { await env.close(); await hub.close(); }

  const refusedHub = await hubServer(422, { answer: { error: 'that pull request is closed' } });
  const refusedEnv = await service(await temp(), { config: { hub_url: refusedHub.url } }); try {
    await start(refusedEnv);
    const result = await api(refusedEnv, 'POST', '/v1/agent/cards', { kind: 'permit', pr_url: 'https://github.com/o/r/pull/7', why: 'fix it' }, agentHeader('alpha'));
    assert.equal(result.status, 422);
    assert.equal(result.body.error, 'that pull request is closed');
    const cards = await fs.readdir(path.join(refusedEnv.state, 'spool', 'cards')).catch(() => []);
    assert.equal(cards.filter(file => file.endsWith('.json')).length, 0);
  } finally { await refusedEnv.close(); await refusedHub.close(); }
});
for (const kind of ['post_verify', 'resolve', 'package_done', 'disposition']) {
  test(`${kind} is never spooled when the hub is unavailable or earlier cards are waiting`, async () => {
    const message = `the ${kind} card was not recorded; try again in a minute`;
    const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
      await start(env);
      const cards = path.join(env.state, 'spool', 'cards');
      const post = () => api(env, 'POST', '/v1/agent/cards', { kind }, agentHeader('alpha'));
      const first = await post(); assert.equal(first.status, 503); assert.match(first.body.error, new RegExp(message));
      assert.equal((await fs.readdir(cards)).length, 0);
      assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, agentHeader('alpha'))).status, 202);
      const second = await post(); assert.equal(second.status, 503); assert.match(second.body.error, new RegExp(message));
      assert.equal((await fs.readdir(cards)).length, 1);
    } finally { await env.close(); await hub.close(); }
    const offline = await service(await temp()); try {
      await start(offline);
      const result = await api(offline, 'POST', '/v1/agent/cards', { kind }, agentHeader('alpha'));
      assert.equal(result.status, 503); assert.match(result.body.error, new RegExp(message));
      assert.equal((await fs.readdir(path.join(offline.state, 'spool', 'cards'))).length, 0);
    } finally { await offline.close(); }
  });
  test(`${kind} is relayed synchronously and returns the hub's exact answer`, async () => {
    const hub = await hubServer(200, { answer: { id: `${kind}-card-1`, exact: true }, delay: 100 });
    const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
      await start(env);
      const pending = api(env, 'POST', '/v1/agent/cards', { kind }, agentHeader('alpha'));
      let settled = false; pending.then(() => { settled = true; }, () => { settled = true; });
      const deadline = Date.now() + 5000;
      while (!hub.calls.some(call => call.path.endsWith('/cards')) && !settled && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
      assert.ok(hub.calls.some(call => call.path.endsWith('/cards')));
      assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards')).catch(() => [])).filter(file => file.endsWith('.json')).length, 0);
      const result = await pending;
      assert.equal(result.status, 200); assert.deepEqual(result.body, { id: `${kind}-card-1`, exact: true });
      assert.equal(JSON.parse(hub.calls.find(call => call.path.endsWith('/cards')).body).kind, kind);
      assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards')).catch(() => [])).filter(file => file.endsWith('.json')).length, 0);
    } finally { await env.close(); await hub.close(); }
    const refusedHub = await hubServer(422, { answer: { error: `${kind} exact refusal` } });
    const refusedEnv = await service(await temp(), { config: { hub_url: refusedHub.url } }); try {
      await start(refusedEnv);
      const result = await api(refusedEnv, 'POST', '/v1/agent/cards', { kind }, agentHeader('alpha'));
      assert.equal(result.status, 422); assert.deepEqual(result.body, { error: `${kind} exact refusal` });
      assert.equal((await fs.readdir(path.join(refusedEnv.state, 'spool', 'cards')).catch(() => [])).filter(file => file.endsWith('.json')).length, 0);
    } finally { await refusedEnv.close(); await refusedHub.close(); }
  });
}
test('done waits beyond ordinary card timeout for a hub refusal', async () => {
  const hub = await hubServer(422, { delay: 250 }); const env = await service(await temp(), { config: { hub_url: hub.url }, serviceOptions: { cardTimeoutMs: 100, syncCardTimeoutMs: 1000 } }); try {
    await start(env);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'done' }, agentHeader('alpha'))).status, 422);
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
  } finally { await env.close(); await hub.close(); }
});
test('concurrent card drains send each spooled card exactly once', async () => {
  const hub = await hubServer(); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
    await start(env);
    await env.instance.spool('cards', { kind: 'idea', bullets: [{ id: 'one', text: 'one' }], session: 'wc-t-lead', thread_id: 't' });
    await Promise.all([env.instance.drainSpool('cards'), env.instance.drainSpool('cards')]);
    assert.equal(hub.calls.filter(call => call.path.endsWith('/cards')).length, 1);
  } finally { await env.close(); await hub.close(); }
});
test('status keeps the version read when the service was constructed', async () => {
  await withEnv({ FAKE_GIT_VERSION: 'boot-commit' }, async () => {
    const env = await service(await temp()); try {
      process.env.FAKE_GIT_VERSION = 'after-pull';
      const status = await api(env, 'GET', '/v1/status', undefined, hubHeader);
      assert.equal(status.body.version, 'boot-commit');
    } finally { await env.close(); }
  });
});
test('two starts of one name at once launch one tmux session', async () => {
  const root = await temp(); const env = await service(root); try {
    const worktree = path.join(root, 'work-twice'); await fs.mkdir(worktree, { recursive: true });
    const body = { role: 'worker', cli: 'claude', thread_id: 't', token: 'twice', name: 'wc-t-worker-1', worktree };
    const [first, second] = await Promise.all([env.instance.start(body), env.instance.start(body)]);
    assert.equal(first.name, second.name);
    const launches = (await log(env)).split('\n').filter(line => line.startsWith('tmux new-session') && line.includes('wc-t-worker-1'));
    assert.equal(launches.length, 1);
  } finally { await env.close(); }
});
test('a worktree starts from origin trunk and records trunk as its default branch', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const repo = await project(root, 'trunk');
    const session = await start(env, { thread_id: 'trunk', token: 'trunk-token', project_dir: repo, project: 'project', serviceWorktree: true });
    assert.equal(session.default_branch, 'trunk');
    assert.equal(git(['-C', repo, 'merge-base', '--is-ancestor', 'origin/trunk', session.branch]).status, 0);
  } finally { await env.close(); }
});
for (const [what, variable] of [['git fetch', 'FAKE_FETCH_SLEEP'], ['systemd-run', 'FAKE_SCOPE_SLEEP']]) test(`a slow ${what} in a session start does not hold up a status check`, async () => {
  const root = await temp(); const env = await service(root); process.env[variable] = '0.8'; try {
    const repo = path.join(root, 'project'); await fs.mkdir(repo, { recursive: true });
    // The status check runs in its own process: a service that blocks would also freeze a timer
    // in this one, and the check would then only begin once the fetch was over.
    const probe = `setTimeout(async () => { const began = Date.now(); const r = await fetch(${JSON.stringify(`${env.base}/v1/status`)}, { headers: ${JSON.stringify(hubHeader)} }); await r.text(); console.log(JSON.stringify({ status: r.status, waited: Date.now() - began })); }, 150);`;
    const checked = new Promise((resolve, reject) => { let out = ''; const child = spawn(process.execPath, ['-e', probe]); child.stdout.on('data', c => { out += c; }); child.on('error', reject); child.on('close', () => resolve(out)); });
    const starting = start(env, { thread_id: 'slow', token: 'slow-token', project_dir: repo, project: 'project', serviceWorktree: true });
    const { status, waited } = JSON.parse(await checked);
    assert.equal(status, 200);
    // A blocked service would make the check wait ~650 ms+; 400 ms leaves room for a busy machine.
    assert.ok(waited < 400, `status took ${waited} ms while it ran`);
    assert.equal((await starting).name, 'wc-slow-lead');
  } finally { delete process.env[variable]; await env.close(); }
});
test('a worker start after an overlapping failed one skips the branch the other took', async () => {
  const root = await temp(); const env = await service(root); try {
    const repo = path.join(root, 'project'); await fs.mkdir(repo, { recursive: true });
    const input = (n) => ({ role: 'worker', thread_id: 'gap', token: `gap-${n}`, name: `wc-gap-worker-${n}`, project_dir: repo, project: 'project', serviceWorktree: true });
    process.env.FAKE_FETCH_FAIL_ONCE = path.join(root, 'fetch-failed');
    // Hold the first fetch until both starts have reserved their branches. Request order
    // alone does not determine which start finishes its asynchronous preparation first.
    const createWorktree = env.instance.createWorktree.bind(env.instance);
    const allocated = new Map();
    const allocation = (name) => new Promise(resolve => allocated.set(name, resolve));
    const firstAllocated = allocation('wc-gap-worker-1');
    const secondAllocated = allocation('wc-gap-worker-2');
    const within = (promise, what) => Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`timed out waiting for ${what}`)), 10000).unref())]);
    env.instance.createWorktree = (body, name) => {
      const result = createWorktree(body, name);
      allocated.get(name)?.();
      return result;
    };
    const inRepoQueue = env.instance.inRepoQueue.bind(env.instance);
    let releaseFetch;
    const fetchGate = new Promise(resolve => { releaseFetch = resolve; });
    let firstQueue = true;
    env.instance.inRepoQueue = (repoPath, run) => {
      if (!firstQueue) return inRepoQueue(repoPath, run);
      firstQueue = false;
      return inRepoQueue(repoPath, async () => { await fetchGate; return run(); });
    };
    const firstStart = api(env, 'POST', '/v1/sessions', { cli: 'claude', ...input(1) }, hubHeader);
    let secondStart;
    try {
      await within(firstAllocated, 'the first branch allocation');
      secondStart = start(env, input(2));
      await within(secondAllocated, 'the second branch allocation');
    } finally { releaseFetch(); }
    const [failed, second] = await Promise.all([firstStart, secondStart]);
    assert.notEqual(failed.status, 201);
    assert.equal(second.branch, 'wc-gap-w2');
    assert.equal((await start(env, input(3))).branch, 'wc-gap-w3');
  } finally { delete process.env.FAKE_FETCH_FAIL_ONCE; await env.close(); }
});
test('two worker starts in one thread overlapping in git get different branches', async () => {
  const root = await temp(); const env = await service(root); process.env.FAKE_FETCH_SLEEP = '0.15'; try {
    const repo = path.join(root, 'project'); await fs.mkdir(repo, { recursive: true });
    const input = (n) => ({ role: 'worker', thread_id: 'pair', token: `pair-${n}`, name: `wc-pair-worker-${n}`, project_dir: repo, project: 'project', serviceWorktree: true });
    const [first, second] = await Promise.all([start(env, input(1)), start(env, input(2))]);
    assert.notEqual(first.branch, second.branch);
    assert.deepEqual([first.branch, second.branch].sort(), ['wc-pair-w1', 'wc-pair-w2']);
  } finally { delete process.env.FAKE_FETCH_SLEEP; await env.close(); }
});
test('a worker restart reuses its worktree and branch, while a missing worktree is refused', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo } = await startedWorktree(env, root, 'reuse');
    const first = await start(env, { role: 'worker', thread_id: 'reuse', token: 'worker-one', project_dir: repo, project: 'project', serviceWorktree: true });
    const before = git(['-C', repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/wc-reuse-w']).stdout;
    const replacement = await start(env, { role: 'worker', name: 'wc-reuse-worker-2', thread_id: 'reuse', token: 'worker-two', worktree: first.worktree, branch: first.branch });
    assert.equal(replacement.worktree, first.worktree); assert.equal(replacement.branch, first.branch);
    assert.equal(git(['-C', repo, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/wc-reuse-w']).stdout, before);
    const missing = await api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'claude', thread_id: 'reuse', token: 'worker-three', name: 'wc-reuse-worker-3', worktree: path.join(root, 'missing-worker-worktree'), branch: first.branch }, hubHeader);
    assert.equal(missing.status, 400); assert.match(missing.body.error, /does not exist/);
  } finally { await env.close(); }
});
test('transcript copies wait for a complete JSONL line before advancing their offset', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'partial.jsonl');
    await write(source, '{"one":1}\n{"two":'); await env.instance.copyTranscript(session, source);
    assert.deepEqual((await fs.readFile(session.transcript_path, 'utf8')).trim().split('\n').map(JSON.parse), [{ one: 1 }]);
    await fs.appendFile(source, '2}\n'); await env.instance.copyTranscript(session, source);
    assert.deepEqual((await fs.readFile(session.transcript_path, 'utf8')).trim().split('\n').map(JSON.parse), [{ one: 1 }, { two: 2 }]);
  } finally { await env.close(); }
});
test('overlapping transcript copies append each new line once', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'busy.jsonl');
    await write(source, '{"one":1}\n{"two":2}\n');
    await Promise.all(Array.from({ length: 8 }, () => env.instance.copyTranscript(session, source)));
    assert.deepEqual((await fs.readFile(session.transcript_path, 'utf8')).trim().split('\n').map(JSON.parse), [{ one: 1 }, { two: 2 }]);
  } finally { await env.close(); }
});

test('a live session serves its kept transcript copy after the source transcript disappears', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'gone.jsonl');
    await write(source, '{"kept":true}\n'); await env.instance.copyTranscript(session, source); session.source_transcript = source;
    await fs.rename(source, `${source}.gone`);
    const transcript = await env.instance.transcript(session.name);
    assert.equal(transcript.data, '{"kept":true}\n');
  } finally { await env.close(); }
});
test('Claude trust is checked within a second instead of waiting for the two-second readiness poll', async () => {
  const env = await service(await temp(), { pane: 'loading' }); try {
    await start(env); await write(env.fake.pane, trustDialog); const deadline = Date.now() + 1_000;
    let calls = '';
    while (Date.now() < deadline) {
      calls = await log(env);
      if (calls.includes('send-keys -t wc-t-lead Down')) break;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    assert.match(calls, /send-keys -t wc-t-lead Down/);
  } finally { await env.close(); }
});
test('agent session forward retries then reports hub unavailable', async () => {
  const hub = await hubServer(503); const env = await service(await temp(), { config: { hub_url: hub.url } }); try { await start(env); env.instance.retryWindow = 500; env.instance.retryDelay = 5; await assert.rejects(() => env.instance.forwardSession(env.instance.sessions['wc-t-lead'], { action: 'start', attempt_id: 'a' }), /hub unavailable/); assert.ok(hub.calls.filter(call => call.path.endsWith('/session')).length > 1); } finally { await env.close(); await hub.close(); }
});
test('git refuses paths outside the calling worktree', async () => {
  const env = await service(await temp()); try { await start(env); const result = await api(env, 'POST', '/v1/agent/git', { operation: 'commit', paths: ['../outside'], message: 'm' }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.status, 403); } finally { await env.close(); }
});
test('git commit completes a resolved merge and refuses remaining conflicts', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'commit-merge');
    for (const file of ['one.txt', 'two.txt']) await write(path.join(worktree, file), 'worktree\n');
    git(['-C', worktree, 'add', 'one.txt', 'two.txt']); git(['-C', worktree, 'commit', '-m', 'worktree']);
    for (const file of ['one.txt', 'two.txt']) await write(path.join(repo, file), 'main\n');
    git(['-C', repo, 'add', 'one.txt', 'two.txt']); git(['-C', repo, 'commit', '-m', 'main']);
    assert.equal(git(['-C', worktree, 'merge', 'main'], { allowFailure: true }).status, 1);
    await write(path.join(worktree, 'one.txt'), 'resolved one\n');
    const commit = paths => api(env, 'POST', '/v1/agent/git', { operation: 'commit', paths, message: 'resolve merge' }, agentHeader('commit-merge-token'));
    const refused = await commit(['one.txt']); assert.equal(refused.body.ok, false);
    assert.equal(git(['-C', worktree, 'rev-parse', '-q', '--verify', 'MERGE_HEAD']).status, 0);
    await write(path.join(worktree, 'two.txt'), 'resolved two\n');
    const completed = await commit(['two.txt']); assert.equal(completed.body.ok, true, completed.body.stderr);
    assert.notEqual(git(['-C', worktree, 'rev-parse', '-q', '--verify', 'MERGE_HEAD'], { allowFailure: true }).status, 0);
    assert.equal(git(['-C', worktree, 'rev-list', '--parents', '-n', '1', 'HEAD']).stdout.trim().split(' ').length, 3);
  } finally { await env.close(); }
});
test('git commit refuses no paths', async () => {
  const env = await service(await temp()); try { await start(env); const result = await api(env, 'POST', '/v1/agent/git', { operation: 'commit' }, { 'x-wheelchair-session-token': 'alpha' }); assert.equal(result.status, 400); } finally { await env.close(); }
});
test('sub-lead plan commits publish build progress without a separate card post', async () => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { realGit: true, config: { hub_url: hub.url } });
  try {
    const { worktree } = await startedWorktree(env, root, 'build-progress');
    const first = await start(env, { role: 'sub-lead', thread_id: 'build-progress', worktree, token: 'build-first' });
    const plan = 'docs/plans/example/PLAN.md';
    const posts = () => hub.calls.filter(call => call.path.endsWith('/cards') && call.status === 200).map(call => JSON.parse(call.body));
    const save = async (token, statuses, { stage = 'implementing', owner = first.name, blankBeforeRows = false } = {}) => {
      const rows = statuses.map((status, i) => `| T${i + 1} | Task ${i + 1} | ${owner} | ${status} |`);
      await write(path.join(worktree, plan), [
        `status: ${stage}`, '', '## Implementation Tasks', '', '| # | Objective | Session id | Status |',
        '|---|---|---|---|', ...(blankBeforeRows ? [''] : []), ...rows, '', '## Log', '',
      ].join('\n'));
      const response = await api(env, 'POST', '/v1/agent/git',
        { operation: 'commit', paths: [plan], message: 'Update implementation tasks' }, agentHeader(token));
      assert.equal(response.body.ok, true, response.body.stderr);
      await env.instance.drainSpool('cards');
    };
    const dispatched = Array(7).fill('in_progress');
    await save('build-first', dispatched);
    assert.equal(posts().at(-1).done, 0);
    assert.deepEqual(posts().at(-1).tasks.map(task => task.status), dispatched);

    await save('build-first', dispatched, { owner: 'replacement-worker' });
    assert.equal(posts().at(-1).done, 0);
    git(['-C', worktree, 'switch', '-c', 'worker-result']);
    await write(path.join(worktree, 'worker-result.txt'), 'worker result\n');
    git(['-C', worktree, 'add', 'worker-result.txt']);
    git(['-C', worktree, 'commit', '-m', 'Worker result']);
    git(['-C', worktree, 'switch', '-']);
    const merged = await api(env, 'POST', '/v1/agent/git', { operation: 'merge', args: ['worker-result'] }, agentHeader('build-first'));
    assert.equal(merged.body.ok, true);
    assert.equal(posts().at(-1).done, 0);

    await api(env, 'DELETE', `/v1/sessions/${first.name}`, undefined, hubHeader);
    const restarted = await start(env, { role: 'sub-lead', name: 'wc-build-progress-sub-lead-2',
      thread_id: 'build-progress', worktree, token: 'build-restarted' });
    const reconciled = ['done', 'done', 'done', 'done', 'done', 'pending', 'in_progress'];
    hub.setStatus(503);
    await save('build-restarted', reconciled, { owner: restarted.name, blankBeforeRows: true });
    assert.equal(posts().at(-1).done, 0);
    hub.setStatus(200);
    await env.instance.drainSpool('cards');
    const updated = posts().at(-1);
    assert.equal(updated.session, restarted.name);
    assert.equal(updated.done, 5);
    assert.equal(updated.total, 7);
    assert.deepEqual(updated.tasks.map(task => task.status), reconciled);

    await save('build-restarted', reconciled, { stage: 'verifying' });
    assert.equal(posts().at(-1).delivery_id, updated.delivery_id);
  } finally { await env.close(); await hub.close(); }
});
test('a verifier gets its own detached worktree at the lead\'s unpushed commit', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'verify');
    await write(path.join(worktree, 'fix.txt'), 'fixed\n');
    git(['-C', worktree, 'add', 'fix.txt']); git(['-C', worktree, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-m', 'fix']);
    const head = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const verifier = await start(env, { role: 'verifier', cli: 'codex', name: 'wc-verify-verifier', thread_id: 'verify', token: 'v-token', project_dir: repo, project: 'project', default_branch: 'main', verify_ref: 'wc/verify', serviceWorktree: true });
    assert.notEqual(verifier.worktree, worktree);
    assert.equal(git(['-C', verifier.worktree, 'rev-parse', 'HEAD']).stdout.trim(), head);
  } finally { await env.close(); }
});
test('stopping a verifier removes its throwaway worktree even with untracked files', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'verify-stop');
    const verifier = await start(env, { role: 'verifier', cli: 'codex', name: 'wc-verify-stop-verifier', thread_id: 'verify-stop', token: 'verify-stop-token', project_dir: repo, project: 'project', default_branch: 'main', verify_ref: 'wc/verify-stop', serviceWorktree: true });
    assert.notEqual(verifier.worktree, worktree);
    await write(path.join(verifier.worktree, 'left-by-test.txt'), 'untracked\n');
    const stopped = await api(env, 'DELETE', `/v1/sessions/${verifier.name}`, undefined, hubHeader);
    assert.equal(stopped.status, 200);
    await assert.rejects(fs.access(verifier.worktree));
  } finally { await env.close(); }
});
test('a hub refusal reaches the agent at once, without retries', async () => {
  const hub = await hubServer(400); const env = await service(await temp(), { config: { hub_url: hub.url } }); try { await start(env); env.instance.retryWindow = 2000; env.instance.retryDelay = 5; await assert.rejects(() => env.instance.forwardSession(env.instance.sessions['wc-t-lead'], { action: 'start', attempt_id: 'a' }), (error) => error.status === 400); assert.equal(hub.calls.filter(call => call.path.endsWith('/session')).length, 1); } finally { await env.close(); await hub.close(); }
});
test('a hub refusal detail reaches the agent', async () => {
  const detail = '--round requires a positive integer and is only allowed for reviewers';
  const hub = await hubServer(400, { answer: { error: 'app-error', detail } }); const env = await service(await temp(), { config: { hub_url: hub.url } });
  try { await start(env); await assert.rejects(() => env.instance.forwardSession(env.instance.sessions['wc-t-lead'], { action: 'start', attempt_id: 'a' }), (error) => error.message === detail); } finally { await env.close(); await hub.close(); }
});
test('a commit with no message is refused rather than titled for the agent', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { worktree, session } = await startedWorktree(env, root, 'nomsg');
    await write(path.join(worktree, 'a.txt'), 'a\n');
    const result = await api(env, 'POST', '/v1/agent/git', { operation: 'commit', paths: ['a.txt'] }, { 'x-wheelchair-session-token': 'nomsg-token' });
    assert.equal(result.status, 400); assert.match(JSON.stringify(result.body), /message/);
    assert.ok(session);
  } finally { await env.close(); }
});
test('a thread branch made from origin/main tracks nothing', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { worktree } = await startedWorktree(env, root, 'track');
    const upstream = git(['-C', worktree, 'rev-parse', '--abbrev-ref', '@{upstream}'], { allowFailure: true });
    assert.notEqual(upstream.status, 0, upstream.stdout);
  } finally { await env.close(); }
});
test('a new worktree links the clone\'s installed packages and git ignores the link', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const repo = await project(root);
    await write(path.join(repo, 'viewer', 'package.json'), '{}\n');
    git(['-C', repo, 'add', 'viewer/package.json']); git(['-C', repo, 'commit', '-m', 'viewer']); git(['-C', repo, 'push']);
    await write(path.join(repo, 'viewer', 'node_modules', 'dep', 'index.js'), 'x\n');
    const session = await start(env, { thread_id: 'pkgs', token: 'pkgs-token', project_dir: repo, project: 'project', default_branch: 'main', serviceWorktree: true });
    const link = path.join(session.worktree, 'viewer', 'node_modules');
    assert.equal(await fs.readlink(link), path.join(repo, 'viewer', 'node_modules'));
    assert.equal(await fs.readFile(path.join(link, 'dep', 'index.js'), 'utf8'), 'x\n');
    assert.equal(git(['-C', session.worktree, 'status', '--porcelain']).stdout, '');
  } finally { await env.close(); }
});
test('a hub 500 reaches the agent at once; a 502 is retried', async () => {
  const hub = await hubServer(500); const env = await service(await temp(), { config: { hub_url: hub.url } }); try { await start(env); env.instance.retryWindow = 2000; env.instance.retryDelay = 5; await assert.rejects(() => env.instance.forwardSession(env.instance.sessions['wc-t-lead'], { action: 'start', attempt_id: 'a' }), (error) => error.status === 500); assert.equal(hub.calls.filter(call => call.path.endsWith('/session')).length, 1); hub.setStatus(502); env.instance.retryWindow = 500; await assert.rejects(() => env.instance.forwardSession(env.instance.sessions['wc-t-lead'], { action: 'start', attempt_id: 'b' }), /hub unavailable/); assert.ok(hub.calls.filter(call => call.path.endsWith('/session')).length > 2); } finally { await env.close(); await hub.close(); }
});
test('a refused start is a 400 with the reason', async () => {
  const env = await service(await temp()); try { const result = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 't', token: 'alpha' }, hubHeader); assert.equal(result.status, 400); assert.match(result.body.error, /worktree or project_dir required/); } finally { await env.close(); }
});
test('a Codex notify payload is posted as turn-ended, keeping its last message', async () => {
  const root = await temp(); const state = path.join(root, 'state'); const bodies = [];
  const server = http.createServer((request, response) => { let body = ''; request.on('data', c => { body += c; }); request.on('end', () => { bodies.push(JSON.parse(body)); response.writeHead(202); response.end('{}'); }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    await write(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: server.address().port }));
    const notify = JSON.stringify({ type: 'agent-turn-complete', 'thread-id': 'x', 'last-assistant-message': 'No findings.' });
    await new Promise((resolve, reject) => { const child = spawn(process.execPath, [path.join(process.cwd(), 'machine', 'lib', 'hook-post.js'), state, 'tok', 'codex', 'wc-t-reviewer'], { stdio: ['pipe', 'ignore', 'inherit'] }); trackChild(child); child.on('exit', resolve); child.on('error', reject); child.stdin.end(notify); });
    assert.equal(bodies[0].type, 'turn-ended'); assert.equal(bodies[0]['last-assistant-message'], 'No findings.');
  } finally { await closeHttpServer(server); }
});
test('an archived session\'s kept transcript is still served; an unknown one is not', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { session } = await startedWorktree(env, root, 'kept');
    await write(path.join(env.state, 'transcripts', 'kept', `${session.name}.jsonl`), '{"line":1}\n');
    const archived = await api(env, 'POST', '/v1/archive', { thread_id: 'kept' }, hubHeader);
    assert.equal(archived.status, 200, JSON.stringify(archived.body));
    const result = await api(env, 'GET', `/v1/sessions/${session.name}/transcript`, undefined, hubHeader);
    assert.equal(result.status, 200); assert.equal(result.body.data, '{"line":1}\n');
    const unknown = await api(env, 'GET', '/v1/sessions/wc-nope-lead/transcript', undefined, hubHeader);
    assert.equal(unknown.status, 404);
  } finally { await env.close(); }
});
test('a stopped session is not reported stuck while it shuts down', async () => {
  const hub = await hubServer(); const env = await service(await temp(), { pane: 'shutting down', config: { hub_url: hub.url } }); try {
    await start(env); const session = env.instance.sessions['wc-t-lead'];
    session.status = 'stopped'; session.created_at = new Date(Date.now() - 60_000).toISOString();
    await env.instance.pollReadiness();
    assert.equal(session.status, 'stopped');
    assert.equal(hub.calls.filter(call => call.body.includes('"stuck"')).length, 0);
  } finally { await env.close(); await hub.close(); }
});

test('a relayed permission prompt is reported cleared when the pane shows input again', async () => {
  const hub = await hubServer(200, { answer: { applied: true } }); const env = await service(await temp(), { pane: 'Do you want to proceed?\n❯ 1. Yes\n', config: { hub_url: hub.url } }); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; session.status = 'ready';
    await api(env, 'POST', '/v1/agent/hooks', { type: 'prompt', notification_type: 'permission_prompt' }, agentHeader('alpha'));
    assert.equal(session.prompt_open, true);
    await env.instance.pollReadiness();
    assert.equal(hub.calls.filter(call => call.body.includes('prompt-cleared')).length, 0);
    await write(env.fake.pane, readyClaude); await env.instance.pollReadiness();
    await env.instance.drainSpool('events');
    const cleared = hub.calls.filter(call => call.body.includes('prompt-cleared'));
    assert.equal(cleared.length, 1); assert.equal(JSON.parse(cleared[0].body).session, 'wc-t-lead'); assert.equal(session.prompt_open, false);
    await env.instance.pollReadiness();
    assert.equal(hub.calls.filter(call => call.body.includes('prompt-cleared')).length, 1);
    assert.equal(hub.calls.filter(call => call.body.includes('"ready"')).length, 0);
  } finally { await env.close(); await hub.close(); }
});
test('a Claude transcript is found by session id before any Stop hook', async () => {
  const root = await temp(); const config = path.join(root, 'claude-config');
  await withEnv({ CLAUDE_CONFIG_DIR: config }, async () => {
    const env = await service(root); try {
      await start(env); const session = env.instance.sessions['wc-t-lead'];
      assert.equal((await api(env, 'GET', '/v1/sessions/wc-t-lead/transcript', undefined, hubHeader)).body.data, '');
      await write(path.join(config, 'projects', '-some-project', `${session.cli_session_id}.jsonl`), '{"a":1}\n');
      const result = await api(env, 'GET', '/v1/sessions/wc-t-lead/transcript', undefined, hubHeader);
      assert.equal(result.body.data, '{"a":1}\n'); assert.match(session.source_transcript, /-some-project/);
    } finally { await env.close(); }
  });
});
test('the spool is retried on a timer until the hub acknowledges', async () => {
  const hub = await hubServer(503);
  await withEnv({ WHEELCHAIR_SPOOL_INTERVAL_MS: '20' }, async () => {
    const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
      await start(env); await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'one', text: 'one' }] }, agentHeader('alpha'));
      assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 1);
      hub.setStatus(200);
      for (let i = 0; i < 50 && (await fs.readdir(path.join(env.state, 'spool', 'cards'))).length; i += 1) await new Promise(resolve => setTimeout(resolve, 20));
      assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
    } finally { await env.close(); await hub.close(); }
  });
});
test('a failed tmux listing reports running as unknown, and "no server" as not running', async () => {
  await withEnv({ FAKE_SESSIONS: 'wc-t-lead scratch' }, async () => {
    const env = await service(await temp()); try {
      await start(env);
      const listed = async () => (await api(env, 'GET', '/v1/sessions', undefined, hubHeader)).body;
      assert.equal((await listed()).find(s => s.name === 'wc-t-lead').running, true);
      await withEnv({ FAKE_LS_ERR: 'server exited unexpectedly' }, async () => {
        const sessions = await listed();
        assert.equal('running' in sessions.find(s => s.name === 'wc-t-lead'), false);
        assert.equal(sessions.some(s => s.name === 'scratch'), false);
      });
      await withEnv({ FAKE_LS_ERR: 'no server running on /tmp/tmux-1000/default' }, async () => {
        assert.equal((await listed()).find(s => s.name === 'wc-t-lead').running, false);
      });
      await withEnv({ FAKE_LS_ERR: 'error connecting to /tmp/tmux-1000/default (Permission denied)' }, async () => {
        assert.equal('running' in (await listed()).find(s => s.name === 'wc-t-lead'), false);
      });
    } finally { await env.close(); }
  });
});
test('a replacement worker is refused while another worker still runs in its worktree', async () => {
  await withEnv({ FAKE_GIT_VERSION: 'wc-t-w1' }, async () => {
    const env = await service(await temp()); try {
      const worktree = path.join(path.dirname(env.state), 'work-shared');
      const first = await start(env, { role: 'worker', cli: 'codex', name: 'wc-t-worker', worktree, branch: 'wc-t-w1' });
      const replace = (name) => api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'codex', thread_id: 't', token: 'beta', name, worktree, branch: 'wc-t-w1' }, hubHeader);
      await withEnv({ FAKE_SESSIONS: first.name }, async () => {
        const refused = await replace('wc-t-worker-2');
        assert.equal(refused.status, 409); assert.match(refused.body.error, /in use \(wc-t-worker\)/);
      });
      await withEnv({ FAKE_LS_ERR: 'server exited unexpectedly' }, async () => {
        assert.equal((await replace('wc-t-worker-2')).status, 409);
      });
      // Recorded as stopped while tmux still has it (a failed kill) is still in use.
      env.instance.sessions[first.name].status = 'stopped';
      await withEnv({ FAKE_SESSIONS: first.name }, async () => {
        assert.equal((await replace('wc-t-worker-2')).status, 409);
      });
      assert.equal((await replace('wc-t-worker-2')).status, 201);
      await withEnv({ FAKE_SESSIONS: 'wc-t-worker-2' }, async () => {
        const second = await replace('wc-t-worker-3');
        assert.equal(second.status, 409); assert.match(second.body.error, /wc-t-worker-2/);
      });
      await withEnv({ FAKE_SESSIONS: 'wc-t-worker-2' }, async () => {
        const noBranch = await api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'codex', thread_id: 't', token: 'gamma', name: 'wc-t-worker-4', worktree }, hubHeader);
        assert.equal(noBranch.status, 409);
      });
    } finally { await env.close(); }
  });
});
test('status lists other tmux sessions read-only and typing into them is refused', async () => {
  await withEnv({ FAKE_SESSIONS: 'wc-t-lead scratch' }, async () => {
    const env = await service(await temp()); try {
      await start(env);
      const sessions = (await api(env, 'GET', '/v1/sessions', undefined, hubHeader)).body;
      assert.equal(sessions.find(s => s.name === 'wc-t-lead').managed, true);
      assert.deepEqual(sessions.find(s => s.name === 'scratch'), { name: 'scratch', managed: false, running: true });
      assert.equal((await api(env, 'POST', '/v1/sessions/scratch/keys', { keys: 'C-c' }, hubHeader)).status, 404);
      assert.equal((await api(env, 'POST', '/v1/sessions/scratch/submit', { text: 'x' }, hubHeader)).status, 404);
      assert.equal((await api(env, 'DELETE', '/v1/sessions/scratch', undefined, hubHeader)).status, 404);
      assert.doesNotMatch(await log(env), /kill-session -t scratch|send-keys -t scratch/);
    } finally { await env.close(); }
  });
});
test('failed and unknown legacy helper stops preserve the original message-start chain', async () => {
  const env = await service(await temp(), {
    pane: readyAuto,
    ownBin: true,
    // Landing requires two pane observations, each of which runs multiple tmux shims.
    serviceOptions: { pasteLandTimeoutMs: 5000, pastePollMs: 10 },
  });
  try {
    const name = 'wc-t-worker';
    const roster = async () => {
      const result = await api(env, 'GET', '/v1/sessions', undefined, hubHeader);
      assert.equal(result.status, 200);
      return result.body.find(item => item.name === name);
    };
    const tmux = path.join(env.fake.bin, 'tmux');
    const shim = await fs.readFile(tmux, 'utf8');
    await fs.writeFile(tmux, shim.replace('  tmux:list-sessions)',
      '  tmux:kill-session) exit "${FAKE_KILL_EXIT:-0}" ;;\n  tmux:list-sessions)'));
    const transcript = path.join(path.dirname(env.state), 'helper.jsonl');
    await write(transcript, '{"type":"prior"}\n');
    const started = await start(env, { role: 'worker', permission_mode: 'auto' });
    assert.equal(started.name, name);
    const session = env.instance.sessions[name];
    session.source_transcript = transcript;
    const binding = { session_instance: session.session_instance, pane_generation: session.pane_generation };
    const route = `/v1/sessions/${name}`;
    const messageStart = `${route}/message-start/v1`;
    const input = { version: 1, ...binding, chain_id: 'original', attempt_id: 'original',
      text: 'Resume this message', kind: 'initial', window_ms: 60000 };
    const status = `${messageStart}/status?version=1&session_instance=${binding.session_instance}&chain_id=original&attempt_id=original`;
    const stop = () => api(env, 'DELETE', route, undefined, hubHeader);
    const tool = new AbortController();
    const pendingPaste = { id: 'existing-submit' };
    const journal = env.instance.messageStartFile(binding.session_instance);

    await withEnv({ FAKE_SESSIONS: name, FAKE_KILL_EXIT: '1' }, async () => {
      const initial = await api(env, 'POST', `${messageStart}/submit`, input, hubHeader);
      assert.equal(initial.status, 200, JSON.stringify(initial.body));
      assert.equal(initial.body.state, 'watching', JSON.stringify(initial.body));
      const savedChain = await fs.readFile(journal, 'utf8');
      env.instance.pendingPastes.set(name, pendingPaste);
      (env.instance.toolRuns ||= new Map()).set(name, new Set([tool]));
      const identity = { name, thread_id: 't', ...binding };
      assert.deepEqual(await stop(), { status: 202, body: { pending: true, state: 'running', ...identity } });
      await withEnv({ FAKE_LS_ERR: 'fake tmux connection failure' }, async () => {
        assert.deepEqual(await stop(), { status: 202, body: { pending: true, state: 'unknown', ...identity } });
        assert.equal((await roster()).running, undefined);
      });

      const observed = await roster();
      for (const [field, value] of Object.entries({ ...identity, managed: true, running: true, status: 'ready' })) {
        assert.equal(observed[field], value, field);
      }
      assert.equal(observed.stopped_at, undefined);
      assert.equal(env.instance.pendingPastes.get(name), pendingPaste);
      assert.equal(tool.signal.aborted, false);
      assert.equal(await fs.readFile(journal, 'utf8'), savedChain);
      const savedSession = JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'))[name];
      assert.equal(savedSession.status, 'ready');
      assert.equal(savedSession.stopped_at, undefined);

      await fs.appendFile(transcript, JSON.stringify({ type: 'user', origin: { kind: 'human' },
        sessionId: session.cli_session_id, uuid: 'original-turn', message: { role: 'user', content: input.text } }) + '\n');
      const resumed = await api(env, 'GET', `${status}&scan=1`, undefined, hubHeader);
      assert.equal(resumed.status, 200);
      assert.equal(resumed.body.state, 'started');
      assert.deepEqual(resumed.body.verdicts.map(verdict => [verdict.attempt_id, verdict.state, verdict.turn_id]),
        [['original', 'started', 'original-turn']]);
      const commands = await log(env);
      assert.equal(commands.split('\n').filter(line => line === `tmux kill-session -t =${name}`).length, 2);
      assert.equal(commands.split('\n').filter(line => line.startsWith('tmux send-keys ') && line.endsWith(' Enter')).length, 1);
    });

    await withEnv({ FAKE_SESSIONS: `${name}-2` }, async () => {
      assert.deepEqual(await stop(), { status: 200, body: { ok: true } });
      assert.equal((await roster()).running, false);
      assert.equal(env.instance.pendingPastes.has(name), false);
      assert.equal(tool.signal.aborted, true);
    });
  } finally { await env.close(); }
});
test('a live wc-* tmux session missing from sessions.json is rebuilt and tokenless', async () => {
  await withEnv({ FAKE_SESSIONS: 'wc-abc-worker-2 other' }, async () => {
    const env = await service(await temp()); try {
      const recovered = env.instance.sessions['wc-abc-worker-2'];
      assert.equal(recovered.thread_id, 'abc'); assert.equal(recovered.role, 'worker'); assert.equal(recovered.status, 'ready'); assert.equal(recovered.recovered, true);
      assert.equal(env.instance.sessions.other, undefined);
      assert.equal((await api(env, 'POST', '/v1/sessions/wc-abc-worker-2/keys', { keys: 'C-c' }, hubHeader)).status, 200);
      assert.equal((await api(env, 'GET', '/v1/sessions/wc-abc-worker-2/pane', undefined, hubHeader)).status, 200);
      assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'idea' }, {})).status, 401);
      assert.equal(JSON.parse(await fs.readFile(path.join(env.state, 'sessions.json'), 'utf8'))['wc-abc-worker-2'].recovered, true);
      await withEnv({ FAKE_SESSIONS: 'other' }, async () => {
        assert.equal((await api(env, 'DELETE', '/v1/sessions/wc-abc-worker-2', undefined, hubHeader)).status, 200);
      });
    } finally { await env.close(); }
  });
});
test('pane history captures requested scrollback and rejects invalid values', async () => {
  const env = await service(await temp()); try {
    await start(env);
    assert.equal((await api(env, 'GET', '/v1/sessions/wc-t-lead/pane?history=2000', undefined, hubHeader)).status, 200);
    assert.match(await log(env), /tmux capture-pane -p -e -S -2000 -t =wc-t-lead:/);
    await fs.writeFile(env.fake.log, '');
    assert.equal((await api(env, 'GET', '/v1/sessions/wc-t-lead/pane', undefined, hubHeader)).status, 200);
    assert.doesNotMatch(await log(env), /capture-pane.* -S /);
    for (const value of ['2001', 'abc']) {
      const response = await api(env, 'GET', `/v1/sessions/wc-t-lead/pane?history=${value}`, undefined, hubHeader);
      assert.equal(response.status, 400); assert.deepEqual(response.body, { error: 'history must be 0-2000' });
    }
  } finally { await env.close(); }
});
test('worktree-remove: only a merged, finished worker of the same thread, called by a sub-lead', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const { repo, worktree } = await startedWorktree(env, root, 'wr');
    const common = { thread_id: 'wr', project_dir: repo, project: 'project', default_branch: 'main', serviceWorktree: true };
    const lead = agentHeader('wr-token'); const remove = (header, args) => api(env, 'POST', '/v1/agent/git', { operation: 'worktree-remove', args }, header);
    const worker = await start(env, { ...common, role: 'worker', token: 'w-token' });
    assert.equal((await remove(agentHeader('w-token'), [worker.name])).status, 400);
    env.instance.sessions['wc-wr-lead'].role = 'sub-lead';
    assert.equal((await remove(lead, ['wc-other-worker'])).status, 400);
    assert.equal((await remove(lead, ['wc-wr-lead'])).status, 400);
    await withEnv({ FAKE_SESSIONS: worker.name }, async () => { const r = await remove(lead, [worker.name]); assert.equal(r.status, 400); assert.match(r.body.error, /running/); });
    await write(path.join(worker.worktree, 'w.txt'), 'w\n');
    git(['-C', worker.worktree, 'add', 'w.txt']); git(['-C', worker.worktree, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-m', 'w']);
    const unmerged = await remove(lead, [worker.name]); assert.equal(unmerged.status, 400); assert.match(unmerged.body.error, /not fully merged/);
    await fs.access(worker.worktree);
    git(['-C', worktree, '-c', 'user.name=t', '-c', 'user.email=t@example.test', 'merge', 'wc-wr-w1']);
    const done = await remove(lead, [worker.name]); assert.equal(done.status, 200); assert.equal(done.body.ok, true, JSON.stringify(done.body));
    await assert.rejects(fs.access(worker.worktree));
    assert.equal(env.instance.sessions[worker.name].worktree_removed, true);
  } finally { await env.close(); }
});
test('a Claude session gets the model the hub chose, and none when it chose none', async () => {
  const env = await service(await temp()); try {
    await start(env, { model: 'haiku' }); assert.match(await log(env), /'--model' 'haiku'/);
  } finally { await env.close(); }
  const plain = await service(await temp()); try { await start(plain); assert.doesNotMatch(await log(plain), /--model/); } finally { await plain.close(); }
});
test('Claude login comes from claude auth status', async () => {
  const env = await service(await temp()); const prior = process.env.FAKE_CLAUDE_AUTH; try {
    assert.equal(env.instance.cliStatus('claude').logged_in, true);
    process.env.FAKE_CLAUDE_AUTH = '{"loggedIn":false}';
    assert.equal(env.instance.cliStatus('claude').logged_in, false);
    process.env.FAKE_CLAUDE_AUTH = 'not json';
    assert.equal(env.instance.cliStatus('claude').logged_in, false);
  } finally { if (prior === undefined) delete process.env.FAKE_CLAUDE_AUTH; else process.env.FAKE_CLAUDE_AUTH = prior; await env.close(); }
});

const readyBypass = '⏵⏵ bypass permissions on (shift+tab to cycle)\n❯ \n';
const bypassWarning = 'WARNING: Claude Code running in Bypass Permissions mode\n❯ 1. No, exit\n  2. Yes, I accept\n';
const argvOf = (env, name = 'wc-t-lead') => env.instance.sessions[name].command;
const flagValue = (argv, flag) => argv[argv.indexOf(flag) + 1];

test('permission_mode: bypass by default and when named, auto maps to auto, anything else is refused', async () => {
  const env = await service(await temp()); try {
    await start(env, { thread_id: 'a', token: 'a' });
    assert.equal(flagValue(argvOf(env, 'wc-a-lead'), '--permission-mode'), 'bypassPermissions');
    assert.equal(env.instance.sessions['wc-a-lead'].permission_mode, 'bypass');
    const defaultSettings = JSON.parse(await fs.readFile(path.join(env.state, 'settings', 'wc-a-lead.json'), 'utf8'));
    assert.equal(defaultSettings.skipDangerousModePermissionPrompt, true);
    env.fake.pane && await fs.writeFile(env.fake.pane, readyAuto);
    await start(env, { thread_id: 'b', token: 'b', permission_mode: 'auto' });
    assert.equal(flagValue(argvOf(env, 'wc-b-lead'), '--permission-mode'), 'auto');
    assert.equal(env.instance.sessions['wc-b-lead'].permission_mode, 'auto');
    const autoSettings = JSON.parse(await fs.readFile(path.join(env.state, 'settings', 'wc-b-lead.json'), 'utf8'));
    assert.equal(autoSettings.skipDangerousModePermissionPrompt, undefined);
    env.fake.pane && await fs.writeFile(env.fake.pane, readyBypass);
    await start(env, { thread_id: 'c', token: 'c', permission_mode: 'bypass' });
    assert.equal(flagValue(argvOf(env, 'wc-c-lead'), '--permission-mode'), 'bypassPermissions');
    assert.equal(env.instance.sessions['wc-c-lead'].permission_mode, 'bypass');
    for (const bad of ['bypassPermissions', 'yolo', 5, '']) {
      const result = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'd', token: 'd', worktree: env.state, permission_mode: bad }, hubHeader);
      assert.equal(result.status, 400, String(bad)); assert.match(result.body.error, /permission_mode/);
    }
    assert.equal(env.instance.sessions['wc-d-lead'], undefined);
  } finally { await env.close(); }
});
test('permission_mode does not change Codex', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', token: 'beta', permission_mode: 'bypass', codex_mode: 'sandboxed', effort: 'max' });
    const argv = argvOf(env, 'wc-t-worker');
    assert.deepEqual(argv.slice(0, 6), ['codex', '-s', 'workspace-write', '-a', 'never', '-c']);
    assert.ok(!argv.some(a => /bypass|--effort|--permission-mode/.test(a)));
  } finally { await env.close(); }
});
test('codex_mode: unrestricted by default for all roles, sandboxed isolates workers and keeps reviewers read-only, anything else is refused', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', token: 'a', thread_id: 'a' });
    const free = argvOf(env, 'wc-a-worker');
    assert.deepEqual(free.slice(0, 2), ['codex', '--dangerously-bypass-approvals-and-sandbox']);
    assert.ok(!free.includes('-s') && !free.includes('-a'));
    assert.ok(free.some(a => /^notify=/.test(a)) && free.some(a => /trust_level/.test(a)));
    assert.equal(env.instance.sessions['wc-a-worker'].codex_mode, 'unrestricted');
    await start(env, { cli: 'codex', role: 'worker', token: 'b', thread_id: 'b', codex_mode: 'sandboxed' });
    assert.deepEqual(argvOf(env, 'wc-b-worker').slice(0, 7), ['codex', '-s', 'workspace-write', '-a', 'never', '-c', 'sandbox_workspace_write.network_access=true']);
    assert.equal(env.instance.sessions['wc-b-worker'].codex_mode, 'sandboxed');
    await start(env, { cli: 'codex', role: 'reviewer', token: 'c', thread_id: 'c', codex_mode: 'unrestricted' });
    assert.deepEqual(argvOf(env, 'wc-c-reviewer').slice(0, 2), ['codex', '--dangerously-bypass-approvals-and-sandbox']);
    await start(env, { cli: 'codex', role: 'reviewer', token: 'r', thread_id: 'r', codex_mode: 'sandboxed' });
    const reviewer = argvOf(env, 'wc-r-reviewer');
    assert.deepEqual(reviewer.slice(0, 5), ['codex', '-s', 'read-only', '-a', 'never']);
    assert.ok(!reviewer.includes('--dangerously-bypass-approvals-and-sandbox'));
    for (const bad of ['yolo', '', 1, null]) {
      const result = await api(env, 'POST', '/v1/sessions', { role: 'worker', cli: 'codex', thread_id: 'd', token: 'd', worktree: env.state, codex_mode: bad }, hubHeader);
      assert.equal(result.status, 400, String(bad)); assert.match(result.body.error, /codex_mode/);
    }
  } finally { await env.close(); }
});
test('codex_mode does not change Claude', async () => {
  const env = await service(await temp()); try {
    await start(env, { thread_id: 'u', token: 'u', codex_mode: 'unrestricted' });
    assert.ok(!argvOf(env, 'wc-u-lead').some(a => /dangerously|sandbox/.test(a)));
  } finally { await env.close(); }
});
test('Codex effort is passed as model_reasoning_effort when set', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', thread_id: 'effort', token: 'effort', effort: 'xhigh' });
    const argv = argvOf(env, 'wc-effort-worker');
    const index = argv.indexOf('model_reasoning_effort=xhigh');
    assert.ok(index > 0);
    assert.deepEqual(argv.slice(index - 1, index + 1), ['-c', 'model_reasoning_effort=xhigh']);
  } finally { await env.close(); }
});
test('Codex without effort has no model_reasoning_effort setting', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    await start(env, { cli: 'codex', role: 'worker', thread_id: 'noeffort', token: 'noeffort' });
    assert.ok(!argvOf(env, 'wc-noeffort-worker').some(a => a.startsWith('model_reasoning_effort')));
  } finally { await env.close(); }
});
test('a bypass session is ready on the bypass status line, not on the auto one, and an auto session the reverse', async () => {
  const env = await service(await temp(), { pane: readyBypass }); try {
    const bypass = await start(env, { thread_id: 'x', token: 'x', permission_mode: 'bypass' });
    assert.equal(bypass.status, 'ready');
    const auto = await start(env, { thread_id: 'y', token: 'y', permission_mode: 'auto' });
    assert.equal(auto.status, 'starting');
    await fs.writeFile(env.fake.pane, readyAuto);
    const other = await start(env, { thread_id: 'z', token: 'z', permission_mode: 'bypass' });
    assert.equal(other.status, 'starting');
  } finally { await env.close(); }
});
test('a Bypass Permissions confirmation is answered Down then Enter, and the session is not ready until it clears', async () => {
  const env = await service(await temp(), { pane: bypassWarning }); try {
    const session = await start(env, { permission_mode: 'bypass' });
    assert.equal(session.status, 'starting');
    const calls = await log(env);
    assert.match(calls, /send-keys -t wc-t-lead Down\nbash|send-keys -t wc-t-lead Down/);
    assert.match(calls, /send-keys -t wc-t-lead Enter/);
    await fs.writeFile(env.fake.pane, readyBypass);
    assert.equal(await env.instance.checkReady(env.instance.sessions['wc-t-lead']), true);
  } finally { await env.close(); }
});
test('effort adds --effort for Claude and is refused when unknown', async () => {
  const env = await service(await temp()); try {
    for (const effort of ['low', 'medium', 'high', 'xhigh', 'max']) {
      await start(env, { thread_id: `e${effort}`, token: effort, effort });
      assert.equal(flagValue(argvOf(env, `wc-e${effort}-lead`), '--effort'), effort);
    }
    await start(env, { thread_id: 'none', token: 'none' });
    assert.ok(!argvOf(env, 'wc-none-lead').includes('--effort'));
    const bad = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'bad', token: 'bad', worktree: env.state, effort: 'ultra' }, hubHeader);
    assert.equal(bad.status, 400); assert.match(bad.body.error, /effort/);
  } finally { await env.close(); }
});
test('composed prompts, provider pointers, and ledger', async () => {
  const env = await service(await temp()); try {
    const root = path.resolve(__dirname, '../..');
    const names = ['Artifact','Workflow','ScheduleWakeup','SendFeedback','ShareOnboardingGuide','ReportFindings','ListAgents','ArtifactComments','ArtifactData','CronCreate','CronDelete','CronList','RemoteTrigger','PushNotification','PublishPlugin','DesignSync','EnterWorktree','ExitWorktree','EnterPlanMode','ExitPlanMode','AskUserQuestion','EndConversation'];
    for (const role of ['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier']) {
      const session = await start(env, { role, thread_id: role, role_layers: '  final layer  ' });
      const file = path.join(env.state, 'prompts', `${session.name}.md`), prompt = await fs.readFile(file, 'utf8');
      const cards = !['reviewer', 'verifier'].includes(role);
      const realism = ['lead', 'sub-lead', 'reviewer', 'verifier'].includes(role);
      const repoLaw = ['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier'].includes(role);
      assert.ok(prompt.startsWith(`Role: ${role}\nYour role rules${cards ? ' and card rules' : ''} are below, already loaded: do not read these files again unless this text is no longer in your context. \`<root>\` is \`${root}\`.`));
      assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app', `${role}.md`), 'utf8')).trimEnd()));
      assert.equal(prompt.includes('--- realism.md ---'), realism);
      if (realism) {
        assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app/realism.md'), 'utf8')).trimEnd()));
        if (cards) assert.ok(prompt.indexOf('--- realism.md ---') < prompt.indexOf('--- cards.md ---'));
      }
      assert.equal(prompt.includes('--- repo-law.md ---'), repoLaw);
      if (repoLaw) {
        assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app/repo-law.md'), 'utf8')).trimEnd()));
        const lawIndex = prompt.indexOf('--- repo-law.md ---');
        if (realism) assert.ok(prompt.indexOf('--- realism.md ---') < lawIndex);
        if (cards) assert.ok(lawIndex < prompt.indexOf('--- cards.md ---'));
      }
      assert.equal(prompt.includes('--- cards.md ---'), cards);
      if (role === 'designer') assert.ok(prompt.includes((await fs.readFile(path.join(root, 'protocol/app/cards.md'), 'utf8')).trimEnd()));
      assert.equal(prompt.includes('--- cards-lead.md ---'), role === 'lead');
      assert.ok(prompt.endsWith('\n\nfinal layer'));
      assert.equal(flagValue(session.command, '--append-system-prompt-file'), file);
      assert.equal(flagValue(session.command, '--disallowedTools'), names.join(','));
      for (const flag of ['--append-system-prompt', '--strict-mcp-config', '--disable-slash-commands']) assert.ok(!session.command.includes(flag));
      if (role === 'lead') { assert.ok(Buffer.byteLength(prompt) > 30000); assert.ok(session.command.join(' ').length < 8192); }
    }
    const custom = await start(env, { thread_id: 'custom', role_prompt: 'custom prompt', role_layers: 'ignored' });
    assert.equal(await fs.readFile(path.join(env.state, 'prompts', `${custom.name}.md`), 'utf8'), 'Role: lead\ncustom prompt');
    assert.ok(!(await fs.readFile(path.join(env.state, 'prompts', `${custom.name}.md`), 'utf8')).includes('repo-law.md'));
    const ledger = (await fs.readFile(path.join(env.state, 'session-ledger.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
    assert.equal(ledger.length, 8); assert.deepEqual(Object.keys(ledger[0]), ['at','name','role','provider','model','account_dir','cli_session_id','thread_id']);
    assert.equal(ledger[0].account_dir, null); assert.equal(ledger[0].provider, 'claude');
    await fs.unlink(path.join(env.state, 'session-ledger.jsonl')); await fs.mkdir(path.join(env.state, 'session-ledger.jsonl'));
    await start(env, { thread_id: 'ledger-error' });
    const bad = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'bad', token: 'bad', worktree: env.state, role_layers: 5 }, hubHeader); assert.equal(bad.status, 400);
  } finally { await env.close(); }
});
test('Codex and Antigravity first messages point to prompt files', async () => {
  // Antigravity's prepare writes ~/.gemini/config/hooks.json; keep it off the real home.
  const home = await temp(); const oldHome = process.env.HOME; process.env.HOME = home;
  try { for (const cli of ['codex', 'agy']) {
    const env = await service(await temp(), { pane: cli === 'codex' ? readyCodex : '? for shortcuts' }); try {
      const brief = 'x'.repeat(100000);
      const session = await start(env, { cli, role: 'worker', brief, ...(cli === 'agy' ? { model: 'gemini-3-pro' } : {}) });
      const message = env.instance.sessions[session.name].pending_initial || await log(env);
      const pointer = `[wc:role] Role: worker\nRead ${path.join(env.state, 'prompts', `${session.name}.md`)} before responding: it holds your role rules and card rules. Read it again only if it is no longer in your context.\n\n${brief}`;
      assert.ok(message.includes(pointer)); assert.ok(pointer.length - brief.length < 1000);
    } finally { await env.close(); }
  } } finally { process.env.HOME = oldHome; }
});
test('prompt failures precede worktree creation and permit retry', async () => {
  const root = await temp(), env = await service(root, { realGit: true }); try {
    const repo = await project(root);
    const body = { role: 'worker', cli: 'claude', thread_id: 'failure', token: 'x', project_dir: repo, project: 'project', name: 'wc-failure-worker' };
    const originalRead = require('node:fs').readFileSync;
    require('node:fs').readFileSync = function(file, ...args) { if (String(file).endsWith('/protocol/app/worker.md')) throw new Error(`missing ${file}`); return originalRead.call(this, file, ...args); };
    try { const result = await api(env, 'POST', '/v1/sessions', body, hubHeader); assert.notEqual(result.status, 201); assert.match(result.body.error, /worker.md/); } finally { require('node:fs').readFileSync = originalRead; }
    await fs.mkdir(path.join(env.state, 'prompts', 'wc-failure-worker.md'), { recursive: true });
    assert.notEqual((await api(env, 'POST', '/v1/sessions', body, hubHeader)).status, 201);
    assert.equal(git(['-C', repo, 'worktree', 'list', '--porcelain']).stdout.match(/^worktree /gm).length, 1);
    assert.equal(git(['-C', repo, 'branch', '--list', 'wc-failure*']).stdout.trim(), '');
    await fs.rmdir(path.join(env.state, 'prompts', 'wc-failure-worker.md'));
    assert.equal((await api(env, 'POST', '/v1/sessions', body, hubHeader)).status, 201);
  } finally { await env.close(); }
});

test('/v1/preview runs claude -p with the prompt on stdin and returns trimmed stdout', async () => {
  const env = await service(await temp()); try {
    const result = await withEnv({ FAKE_PREVIEW_OUT: '  rewritten sample  ' }, () => api(env, 'POST', '/v1/preview', { prompt: 'rewrite this', model: 'claude-haiku-5-5' }, hubHeader));
    assert.equal(result.status, 200); assert.deepEqual(result.body, { text: 'rewritten sample' });
    const calls = await log(env);
    assert.match(calls, /claude -p --model claude-haiku-5-5 --permission-mode dontAsk/);
    assert.match(calls, /lane=1/);
    assert.equal(await fs.readFile(`${env.fake.log}.stdin`, 'utf8'), 'rewrite this');
  } finally { await env.close(); }
});
test('/v1/preview refuses a bad request, a session token, and reports a non-zero exit with the last stderr line', async () => {
  const env = await service(await temp()); try {
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, { 'x-wheelchair-session-token': 'alpha' })).status, 401);
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: 'x' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: 'x', model: '--bad flag' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/preview', { prompt: '  ', model: 'm' }, hubHeader)).status, 400);
    let result = await withEnv({ FAKE_PREVIEW_EXIT: '3', FAKE_PREVIEW_ERR: 'first\nNot logged in' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    assert.equal(result.status, 502); assert.deepEqual(result.body, { error: 'Not logged in' });
    result = await withEnv({ FAKE_PREVIEW_EXIT: '4' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    assert.equal(result.status, 502); assert.deepEqual(result.body, { error: 'claude exited 4' });
  } finally { await env.close(); }
});
test('/v1/preview times out with 504 without blocking the service, and reports claude not installed with 503', async () => {
  const env = await service(await temp()); try {
    env.instance.previewTimeoutMs = 300;
    const slow = withEnv({ FAKE_PREVIEW_SLEEP: '5' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal((await api(env, 'GET', '/health')).status, 200); // the loop is free while the preview waits
    const result = await slow;
    assert.equal(result.status, 504); assert.deepEqual(result.body, { error: 'preview timed out after 60 s' });
    const missing = await withEnv({ PATH: '/nonexistent-wheelchair-test' }, () => api(env, 'POST', '/v1/preview', { prompt: 'x', model: 'm' }, hubHeader));
    assert.equal(missing.status, 503); assert.deepEqual(missing.body, { error: 'claude is not installed' });
  } finally { await env.close(); }
});

test('account starts bind the CLI environment, validate directories, and report account status', async () => {
  const root = await temp(); const oldHome = process.env.HOME; process.env.HOME = root;
  const env = await service(root);
  try {
    for (const [cli, variable, id] of [['claude', 'CLAUDE_CONFIG_DIR', 'one'], ['codex', 'CODEX_HOME', 'two']]) {
      await start(env, { cli, thread_id: id, account: { id, dir: `~/.wheelchair/accounts/${id}` } });
      assert.match(await log(env), new RegExp(`${variable}=${root}/\\.wheelchair/accounts/${id}`));
    }
    const defaultSession = await start(env, { thread_id: 'default' });
    assert.equal(defaultSession.account, 'default-claude');
    const invalid = await api(env, 'POST', '/v1/sessions', { role: 'lead', cli: 'claude', thread_id: 'bad', token: 'x', worktree: root, account: { id: 'bad', dir: '~/elsewhere/bad' } }, hubHeader);
    assert.equal(invalid.status, 400);
    const status = await api(env, 'GET', '/v1/status', undefined, hubHeader);
    assert.deepEqual(status.body.accounts.map(a => a.id).sort(), ['default-claude', 'default-gemini', 'default-gpt', 'default-kimi', 'default-openrouter', 'one', 'two']);
    const preflight = await api(env, 'POST', '/v1/preflight', { dir: '~/elsewhere/bad' }, hubHeader); assert.equal(preflight.status, 400);
  } finally { await env.close(); process.env.HOME = oldHome; }
});

test('usage and failures are forwarded with account and limit time', async () => {
  const root = await temp(); const hub = await hubServer(); const env = await service(root, { config: { hub_url: hub.url } });
  try {
    const session = await start(env);
    const headers = { 'x-wheelchair-session-token': 'alpha' };
    await api(env, 'POST', '/v1/agent/hooks', { type: 'usage-source', payload: { rate_limits: { five_hour: { used_percentage: 100, resets_at: 2000000000 }, seven_day: { used_percentage: 40, resets_at: 2100000000 } } } }, headers);
    await api(env, 'POST', '/v1/agent/hooks', { type: 'limit-hit', error: 'rate_limit' }, headers);
    await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-failed', error: 'broken' }, headers);
    const events = hub.calls.map(c => JSON.parse(c.body)).filter(x => x.session === session.name);
    assert.equal(events.find(e => e.type === 'usage').reading.account, 'default-claude');
    assert.equal(events.find(e => e.type === 'limit-hit').limited_until, new Date(2000000000 * 1000).toISOString());
    assert.equal(events.find(e => e.type === 'turn-failed').error, 'broken');
  } finally { await env.close(); await hub.close(); }
});

test('statusline posts a live reading and preflight accepts an account directory', async () => {
  const root = await temp(); const oldHome = process.env.HOME; process.env.HOME = root;
  const hub = await hubServer(); const env = await service(root, { config: { hub_url: hub.url } });
  try {
    await start(env);
    const payload = JSON.stringify({ model: { display_name: 'opus' }, rate_limits: { five_hour: { used_percentage: 42, resets_at: 2000000000 } } });
    const child = spawn(path.join(__dirname, '../statusline.sh'), ['claude', 'wc-t-lead'], { env: { ...process.env, WHEELCHAIR_STATE_DIR: env.state, WHEELCHAIR_SESSION_TOKEN: 'alpha' }, stdio: ['pipe', 'pipe', 'pipe'] });
    trackChild(child);
    let output = ''; child.stdout.on('data', chunk => { output += chunk; }); child.stdin.end(payload);
    assert.equal(await new Promise(resolve => child.on('close', resolve)), 0);
    assert.equal(output.trim(), 'opus · 5h 42%');
    const second = spawn(path.join(__dirname, '../statusline.sh'), ['claude', 'wc-t-lead'], { env: { ...process.env, WHEELCHAIR_STATE_DIR: env.state, WHEELCHAIR_SESSION_TOKEN: 'alpha' }, stdio: ['pipe', 'pipe', 'pipe'] });
    trackChild(second);
    second.stdin.end(payload);
    assert.equal(await new Promise(resolve => second.on('close', resolve)), 0);
    assert.equal(hub.calls.map(c => JSON.parse(c.body)).filter(e => e.type === 'usage').length, 1);
    assert.equal(hub.calls.map(c => JSON.parse(c.body)).find(e => e.type === 'usage').reading.five_hour.used, 42);
    const dir = path.join(root, '.wheelchair/accounts/test'); await write(path.join(dir, 'auth.json'), '{}');
    const preflight = await api(env, 'POST', '/v1/preflight', { dir: '~/.wheelchair/accounts/test' }, hubHeader);
    assert.equal(preflight.status, 200); assert.deepEqual(preflight.body, { ok: true, status: 0, stdout: 'preflight: no OAuth tokens (API-key auth?); nothing to do\n', stderr: '' }); assert.ok((await fs.stat(path.join(dir, '.wheelchair-refresh.lock'))).isFile());
  } finally { await env.close(); await hub.close(); process.env.HOME = oldHome; }
});
test('preflight preserves its wire shape for success, refusal and spawn failure', async () => {
  const root = await temp(); const fake = await fakeBin(root, readyClaude);
  const secret = path.join(root, 'secret'); await write(secret, 'correct-secret\n');
  const script = `
    const { MachineService } = require('./machine/service.js');
    const { closeHttpServer } = require('./test-support/http-teardown.js');
    const connectors = require('./connectors');
    const adapter = connectors.machine('codex');
    const root = process.argv[1];
    const service = new MachineService({ stateDir: root + '/state', host: '127.0.0.1', port: 0, secretFile: root + '/secret', win: { procRoot: root, etcRoot: root, runRoot: root } });
    (async () => {
      await service.listen();
      const responses = [];
      for (const mode of ['success', 'refusal', 'renew', 'spawn']) {
        adapter.preflightCommand = () => mode === 'spawn'
          ? { file: root + '/missing-preflight', args: [] }
          : { file: process.execPath, args: ['-e', mode === 'success' ? "process.stdout.write('passed')" : "process.stdout.write('secret-out'); process.stderr.write('secret-err'); process.exit(" + (mode === 'refusal' ? 2 : 1) + ")"] };
        const response = await fetch('http://127.0.0.1:' + service.server.address().port + '/v1/preflight', {
          method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'correct-secret' }, body: JSON.stringify({ dir: '~/.wheelchair/accounts/test' })
        });
        responses.push({ status: response.status, body: await response.json() });
      }
      console.log('RESULT ' + JSON.stringify(responses));
      await closeHttpServer(service.server);
    })().catch(error => { console.error(error); process.exitCode = 1; });
  `;
  const child = spawnSync(process.execPath, ['-e', script, root], { encoding: 'utf8', env: { ...process.env, HOME: root, PATH: `${fake.bin}:${process.env.PATH}`, FAKE_LOG: fake.log, FAKE_PANE: fake.pane }, timeout: 30000 });
  assert.equal(child.status, 0, child.stderr);
  const line = child.stdout.split('\n').find(value => value.startsWith('RESULT '));
  assert.ok(line, child.stdout);
  const [success, refusal, renew, failure] = JSON.parse(line.slice(7));
  assert.deepEqual(success, { status: 200, body: { ok: true, status: 0, stdout: 'passed', stderr: '' } });
  assert.deepEqual(refusal, { status: 409, body: { ok: false, status: 2, stdout: 'secret-out', stderr: 'secret-err', error: 'Codex is signed out. Sign in under Settings → AI providers → Accounts.' } });
  assert.deepEqual(renew, { status: 409, body: { ok: false, status: 1, stdout: 'secret-out', stderr: 'secret-err', error: 'Codex could not renew its sign-in. Try again in a minute.' } });
  for (const result of [refusal, renew, failure]) assert.doesNotMatch(result.body.error, /secret|missing-preflight/);
  assert.equal(failure.status, 409);
  assert.deepEqual(failure.body, { ok: false, status: 127, stdout: '', stderr: `spawnSync ${root}/missing-preflight ENOENT`, error: 'Codex could not renew its sign-in. Try again in a minute.' });
});
test('login sessions start, expose state, accept code and stay out of session recovery', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const env = await service(root); try {
    const started = await api(env, 'POST', '/v1/logins', { account: 'test', cli: 'claude', dir: '~/.wheelchair/accounts/test' }, hubHeader);
    assert.equal(started.status, 201); const cmd = await log(env); assert.doesNotMatch(cmd.split('\n').find(line => line.includes('new-session') && line.includes('wc-login-test')), / -c /); assert.match(cmd.split('\n').find(line => line.includes('new-session') && line.includes('wc-login-test')), /PATH=/); assert.match(cmd, /CLAUDE_CONFIG_DIR=/); assert.match(cmd, /auth.*login/); assert.doesNotMatch(cmd, /WHEELCHAIR_SESSION_TOKEN/);
    await write(env.fake.pane, 'starting'); assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'starting');
    await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/login/claude.txt'), 'utf8'));
    assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'waiting');
    assert.equal((await api(env, 'POST', '/v1/logins/test/code', { code: 'test-code' }, hubHeader)).status, 200);
    assert.match(await log(env), /test-code[\s\S]*paste-buffer -p -d -b \S+ -t =wc-login-test:[\s\S]*send-keys -t =wc-login-test: Enter/);
    await write(env.fake.pane, '__wc_login_exit 0'); assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'done');
    process.env.FAKE_CLAUDE_AUTH = '{"loggedIn":false}'; assert.equal((await api(env, 'GET', '/v1/logins/test', undefined, hubHeader)).body.state, 'failed'); delete process.env.FAKE_CLAUDE_AUTH;
    process.env.FAKE_SESSIONS = 'wc-login-test'; await env.instance.recoverFromTmux(); assert.equal(env.instance.sessions['wc-login-test'], undefined);
    assert.equal((await api(env, 'GET', '/v1/sessions', undefined, hubHeader)).body.some(s => s.name === 'wc-login-test'), false);
    assert.equal((await api(env, 'POST', '/v1/logins', { account: 'test', cli: 'claude', dir: '~/bad/test' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/logins', { account: 'default-gpt', cli: 'codex', dir: null }, hubHeader)).status, 201);
    const codexCommand = (await log(env)).split('\n').find(line => line.includes('new-session') && line.includes('wc-login-default-gpt'));
    assert.doesNotMatch(codexCommand, / -c \/[^ ]/); assert.match(codexCommand, /codex.*login.*--device-auth/); assert.doesNotMatch(codexCommand, /WHEELCHAIR_SESSION_TOKEN/);
    assert.equal((await api(env, 'POST', '/v1/logins', { account: 'other', cli: 'codex', dir: '~/.wheelchair/accounts/other' }, hubHeader)).status, 201);
    assert.match(await log(env), /CODEX_HOME=.*accounts\/other/);
  } finally { delete process.env.FAKE_SESSIONS; delete process.env.FAKE_CLAUDE_AUTH; if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; await env.close(); }
});
test('Claude login menu is answered once across repeated login state reads', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const env = await service(root); try {
    const started = await api(env, 'POST', '/v1/logins', { account: 'menu', cli: 'claude', dir: '~/.wheelchair/accounts/menu' }, hubHeader);
    assert.equal(started.status, 201);
    await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/login/claude-menu.txt'), 'utf8'));
    const first = await api(env, 'GET', '/v1/logins/menu', undefined, hubHeader);
    assert.equal(first.body.state, 'starting');
    await api(env, 'GET', '/v1/logins/menu', undefined, hubHeader);
    const commands = (await log(env)).split('\n').filter(line => line.includes('send-keys -t wc-login-menu Enter'));
    assert.equal(commands.length, 1);
    await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/login/claude.txt'), 'utf8'));
    assert.equal((await api(env, 'GET', '/v1/logins/menu', undefined, hubHeader)).body.state, 'waiting');
  } finally { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; await env.close(); }
});
test('default Claude start preserves complete command and settings', async () => {
  const root = await temp(), env = await service(root); try {
    const session = await start(env, { cli_session_id: 'fixed', role_prompt: 'role' });
    const settingsPath = path.join(env.state, 'settings', 'wc-t-lead.json');
    assert.equal(flagValue(session.command, '--append-system-prompt-file'), path.join(env.state, 'prompts', 'wc-t-lead.md'));
    assert.equal(await fs.readFile(flagValue(session.command, '--append-system-prompt-file'), 'utf8'), 'Role: lead\nrole');
    const hook = `'${path.resolve(__dirname, '../hook.sh')}' claude 'wc-t-lead'`;
    const entry = [{ hooks: [{ type: 'command', command: hook }] }];
    assert.deepEqual(JSON.parse(await fs.readFile(settingsPath, 'utf8')), { cleanupPeriodDays: 30, promptSuggestionEnabled: false, skipDangerousModePermissionPrompt: true, hooks: { Stop: entry, Notification: entry, StopFailure: entry, SubagentStart: entry, SubagentStop: entry, ...Object.fromEntries(['PreToolUse', 'PostToolUse', 'PostToolUseFailure'].map(name => [name, [{ matcher: '*', hooks: [{ type: 'command', command: hook, async: true }] }]])) }, statusLine: { type: 'command', command: `'${path.resolve(__dirname, '../statusline.sh')}' claude 'wc-t-lead'` } });
    const sessionTmpDir = env.instance.tmpCleanup.sessionDir('wc-t-lead');
    const expected = ['env', `PATH=${process.env.PATH || ''}`, 'WHEELCHAIR_LANE=1', 'WHEELCHAIR_SESSION_TOKEN=alpha', `WHEELCHAIR_STATE_DIR=${env.state}`, `WHEELCHAIR_MACHINE_ORIGIN=http://127.0.0.1:${env.instance.config.port}`, `TMPDIR=${sessionTmpDir}`, `CLAUDE_CODE_TMPDIR=${path.join(sessionTmpDir, 'claude-tmp')}`, ...session.command].map(x => `'${x}'`).join(' ');
    assert.ok((await log(env)).includes(`tmux new-session -d -s wc-t-lead -x 200 -y 50 -c ${session.worktree} ${expected}`));
  } finally { await env.close(); }
});
test('Codex account turn ends read only new rollout lines and report limits', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const hub = await hubServer(), env = await service(root, { config: { hub_url: hub.url } });
  try {
    const session = await start(env, { cli: 'codex', account: { id: 'acct', dir: '~/.wheelchair/accounts/acct' } });
    const file = path.join(root, '.wheelchair/accounts/acct/sessions/2026/rollout-abc.jsonl');
    const line = (used, reached = null) => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', payload: { rate_limits: { primary: { used_percent: used, window_minutes: 300, resets_at: 2100000000 }, rate_limit_reached_type: reached } } }) + '\n';
    await write(file, line(20));
    const event = { type: 'turn-ended', 'thread-id': 'abc', 'input-messages': ['[wc:role] hi'] };
    await env.instance.hook(session.name, event); await env.instance.hook(session.name, event);
    await fs.appendFile(file, line(100, 'primary')); await env.instance.hook(session.name, event);
    const events = hub.calls.map(c => JSON.parse(c.body));
    const ends = events.filter(e => e.type === 'turn-ended');
    assert.equal(events.filter(e => e.type === 'usage').length, 0); assert.equal(ends.length, 3);
    assert.equal(ends[0].reading.account, 'acct'); assert.equal(ends[0].reading.five_hour.used, 20); assert.equal(ends[2].reading.limited_until, new Date(2100000000 * 1000).toISOString());
  } finally { await env.close(); await hub.close(); if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
});

test('spooled Codex turn end carries its limit reading on drain', async () => {
  const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
  const first = await service(root); await start(first, { cli: 'codex', account: { id: 'acct', dir: '~/.wheelchair/accounts/acct' } }); await first.close();
  try {
    const state = path.join(root, 'state');
    const configured = JSON.parse(await fs.readFile(path.join(state, 'machine.json'), 'utf8'));
    await write(path.join(state, 'machine.json'), JSON.stringify({ ...configured, host: '127.0.0.1', port: 1 }));
    await write(path.join(root, '.wheelchair/accounts/acct/sessions/2026/rollout-abc.jsonl'), JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', payload: { rate_limits: { primary: { used_percent: 100, window_minutes: 300, resets_at: 2100000000 }, rate_limit_reached_type: 'primary' } } }) + '\n');
    const hook = path.join(process.cwd(), 'machine', 'hook.sh');
    const result = spawnSync(hook, ['codex', 'wc-t-lead', JSON.stringify({ type: 'agent-turn-complete', 'thread-id': 'abc', 'input-messages': ['[wc:role] hi'] })], { encoding: 'utf8', env: { ...process.env, WHEELCHAIR_STATE_DIR: state, WHEELCHAIR_SESSION_TOKEN: 'alpha' } });
    assert.equal(result.status, 0);
    const hub = await hubServer(), env = await service(root, { config: { hub_url: hub.url } });
    try {
      await env.instance.drainSpool('events');
      const events = hub.calls.map(c => JSON.parse(c.body));
      const ends = events.filter(e => e.type === 'turn-ended');
      assert.equal(ends.length, 1); assert.equal(ends[0].reading.limited_until, new Date(2100000000 * 1000).toISOString());
      assert.equal(events.filter(e => e.type === 'usage').length, 0);
    } finally { await env.close(); await hub.close(); }
  } finally { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
});

for (const source of ['raw spool', 'live hook']) {
  test(`Codex ${source} retries the same prepared reading`, async () => {
    const root = await temp(), previous = process.env.HOME; process.env.HOME = root;
    const hub = await hubServer(), env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
    try {
      const session = await start(env, { cli: 'codex', account: { id: 'acct', dir: '~/.wheelchair/accounts/acct' } });
      const rollout = path.join(root, '.wheelchair/accounts/acct/sessions/2026/rollout-abc.jsonl');
      const line = (used, reset) => JSON.stringify({ timestamp: '2026-01-01T00:00:00Z', payload: { rate_limits: { primary: { used_percent: used, window_minutes: 300, resets_at: reset }, rate_limit_reached_type: 'primary' } } }) + '\n';
      await write(rollout, line(100, 2100000000));
      const event = { type: 'turn-ended', 'thread-id': 'abc', 'input-messages': ['[wc:role] hi'] };
      // The outage is for Stop delivery. Initial readiness now drains after
      // POST /sessions returns, so establish its delivery before the outage.
      assert.ok(await waitFor(() => hub.calls.some(call => call.status === 200
        && call.path.endsWith('/events') && JSON.parse(call.body).type === 'ready')));
      hub.setStatus(503);
      const dir = path.join(env.state, 'spool', 'events');
      if (source === 'raw spool') {
        await write(path.join(dir, '000000000000001-12345678-1234-1234-1234-123456789abc.json'), JSON.stringify({ ...event, session: session.name }) + '\n');
        await env.instance.drainSpool('events');
      } else {
        await env.instance.hook(session.name, event);
      }
      const files = await fs.readdir(dir); assert.equal(files.length, 1);
      const stored = JSON.parse(await fs.readFile(path.join(dir, files[0]), 'utf8'));
      assert.equal(stored.prepared, true);
      assert.equal(stored.reading.limited_until, new Date(2100000000 * 1000).toISOString());
      await fs.appendFile(rollout, line(100, 2200000000));
      hub.setStatus(200); await env.instance.drainSpool('events');
      const ends = hub.calls.filter(c => c.path.endsWith('/events')).map(c => JSON.parse(c.body)).filter(e => e.type === 'turn-ended');
      assert.equal(ends.length, 2); assert.deepEqual(ends[0], ends[1]);
      assert.equal(ends[1].reading.limited_until, new Date(2100000000 * 1000).toISOString());
      assert.equal(Object.hasOwn(ends[0], 'prepared'), false);
      assert.deepEqual(await fs.readdir(dir), []);
    } finally { await env.close(); await hub.close(); if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
  });
}
test('/v1/projects lists git folders, expands ~, and checks paths', async () => {
  const root = await temp(); const env = await service(root); const home = path.join(root, 'home'); const code = path.join(home, 'code');
  try {
    await fs.mkdir(path.join(code, 'alpha', '.git'), { recursive: true });
    await write(path.join(code, 'filegit', '.git'), 'gitdir: x\n');
    await fs.mkdir(path.join(code, 'plain'), { recursive: true });
    await fs.mkdir(path.join(code, '.hidden', '.git'), { recursive: true });
    await fs.mkdir(path.join(code, 'bad name', '.git'), { recursive: true });
    await fs.mkdir(path.join(code, 'a..b', '.git'), { recursive: true });
    await write(path.join(code, 'afile'), 'x');
    await fs.mkdir(path.join(root, 'elsewhere', '.git'), { recursive: true });
    await fs.symlink(path.join(root, 'elsewhere'), path.join(code, 'linked'));
    await withEnv({ HOME: home }, async () => {
      const get = query => api(env, 'GET', `/v1/projects?${query}`, undefined, hubHeader);
      const listed = await get(`folder=${encodeURIComponent('~/code')}`);
      assert.equal(listed.status, 200);
      assert.deepEqual(listed.body, { found: ['alpha', 'filegit'].map(name => ({ name, path: path.join(code, name) })) });
      assert.deepEqual((await get('folder=~')).body.found.map(p => p.name), ['alpha', 'filegit']);
      assert.deepEqual((await get(`folder=${encodeURIComponent(path.join(code, 'nope'))}`)).body, { found: [], folder_error: 'does not exist' });
      assert.deepEqual((await get(`folder=${encodeURIComponent(path.join(code, 'afile'))}`)).body, { found: [], folder_error: 'is not a directory' });
      assert.equal((await get('folder=relative/dir')).status, 400);
      assert.equal((await get('folder=~root')).status, 400);
      assert.equal((await get('')).status, 400);
      assert.equal((await api(env, 'GET', '/v1/projects?folder=~', undefined, {})).status, 401);
      const check = async value => (await get(`check=${encodeURIComponent(value)}`)).body.checked;
      assert.deepEqual(await check('~/code/alpha'), { path: path.join(code, 'alpha'), ok: true });
      assert.deepEqual(await check('~/code/alpha/'), { path: path.join(code, 'alpha'), ok: true });
      assert.deepEqual(await check(path.join(code, 'filegit')), { path: path.join(code, 'filegit'), ok: true });
      assert.deepEqual(await check(`${path.join(code, 'filegit')}///`), { path: path.join(code, 'filegit'), ok: true });
      assert.equal((await check(path.join(code, 'plain'))).reason, 'is not a git repository');
      assert.equal((await check(path.join(code, 'nope'))).reason, 'does not exist');
      assert.equal((await check(path.join(code, 'afile'))).reason, 'is not a directory');
      assert.equal((await check('rel/path')).reason, 'must be an absolute path');
      assert.deepEqual(await check('~root/x'), { path: '~root/x', ok: false, reason: 'must be an absolute path' });
      assert.equal((await check(path.join(code, 'bad name'))).reason, "has characters a thread can't use in its name");
      const both = (await get(`folder=${encodeURIComponent(code)}&check=~/code/alpha`)).body;
      assert.ok(both.found && both.checked.ok);
      assert.equal('checked' in listed.body, false);
    });
  } finally { await env.close(); }
});

test('a vouched upload is admitted without a lead session, but not for a closing or archived thread', async () => {
  const env = await service(await temp());
  const upload = (id, pending) => fetch(`${env.base}/v1/uploads?thread_id=${id}&name=x${pending ? '&vouched=1' : ''}`, { method: 'POST', headers: hubHeader, body: 'hi' });
  try {
    assert.equal((await upload('w', false)).status, 409);
    assert.equal((await upload('w', true)).status, 201);
    await start(env);
    env.instance.sessions['wc-t-lead'].status = 'stopped';
    assert.equal((await upload('t', false)).status, 409);
    assert.equal((await upload('t', true)).status, 201);
    env.instance.closingThreads.set('w', 1);
    assert.equal((await upload('w', true)).status, 409);
    env.instance.closingThreads.delete('w');
    assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: 'w' }, hubHeader)).body.uploads_removed, true);
    assert.equal((await upload('w', true)).status, 409);
    await assert.rejects(fs.stat(path.join(env.state, 'uploads', 'w')), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('uploads sanitize, stream, serve, and enforce admission and size', async () => {
  const env = await service(await temp());
  const upload = async (name, body = 'hello') => fetch(`${env.base}/v1/uploads?thread_id=t&name=${encodeURIComponent(name)}`, { method: 'POST', headers: hubHeader, body });
  try {
    assert.equal((await upload('x')).status, 409);
    await start(env);
    for (const [name, expected] of [['name', '1-name'], ['name', '2-name'], ['...é x.txt', '3---x.txt'], ['...', '4-file'], ['a'.repeat(116) + '.png', `5-${'a'.repeat(96)}.png`]]) {
      const r = await upload(name); assert.equal(r.status, 201); assert.equal(path.basename((await r.json()).path), expected);
    }
    const dir = path.join(env.state, 'uploads', 't');
    const over = await upload('huge', Buffer.alloc(25 * 1024 * 1024 + 1)); assert.equal(over.status, 413);
    assert.equal((await fs.readdir(dir)).length, 5);
    await write(path.join(dir, '6-image.png'), 'png');
    let r = await fetch(`${env.base}/v1/uploads/t/6-image.png`, { headers: hubHeader });
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); assert.equal(r.headers.get('content-disposition'), null); assert.equal(await r.text(), 'png');
    await write(path.join(dir, '3-report.pdf'), 'pdf');
    r = await fetch(`${env.base}/v1/uploads/t/3-report.pdf`, { headers: hubHeader }); assert.equal(r.headers.get('content-type'), 'application/octet-stream'); assert.equal(r.headers.get('content-disposition'), 'attachment; filename="report.pdf"'); assert.equal(r.headers.get('x-content-type-options'), 'nosniff'); await r.text();
    assert.equal((await fetch(`${env.base}/v1/uploads/t/1-missing`, { headers: hubHeader })).status, 404);
    assert.equal((await fetch(`${env.base}/v1/uploads/t/bad`, { headers: hubHeader })).status, 400);
    env.instance.sessions['wc-t-lead'].archived_pending = true; assert.equal((await upload('x')).status, 409);
    env.instance.sessions['wc-t-lead'].archived_pending = false; env.instance.sessions['wc-t-lead'].status = 'stopped'; assert.equal((await upload('x')).status, 409);
    const archived = await api(env, 'POST', '/v1/archive', { thread_id: 't' }, hubHeader); assert.equal(archived.body.uploads_removed, true); await assert.rejects(fs.stat(dir), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('image cards are validated and copied before spooling, including archive ordering', async () => {
  const root = await temp(); const env = await service(root); const headers = { 'x-wheelchair-session-token': 'alpha' };
  try {
    await start(env); const png = path.join(root, 'picture.PNG'); await write(png, 'image'); const txt = path.join(root, 'picture.txt'); await write(txt, 'text');
    const relative = await api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: 'shot.png', title: 'x' }, headers);
    assert.equal(relative.status, 422); assert.match(JSON.stringify(relative.body), /image path must be absolute/);
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
    await assert.rejects(fs.stat(path.join(env.state, 'uploads', 't')), { code: 'ENOENT' });
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: txt, title: 'x' }, headers)).status, 422);
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: png, title: 'x' }, headers)).status, 202);
    const spool = await fs.readdir(path.join(env.state, 'spool', 'cards')); const card = JSON.parse(await fs.readFile(path.join(env.state, 'spool', 'cards', spool[0]), 'utf8'));
    assert.equal(await fs.readFile(card.path, 'utf8'), 'image'); assert.notEqual(card.path, png);
    let release, entered; const gate = new Promise(r => { release = r; }); const started = new Promise(r => { entered = r; });
    env.instance.options.beforeImageLock = async () => { entered(); await gate; };
    const late = api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: png, title: 'late' }, headers); await started;
    assert.equal((await api(env, 'POST', '/v1/archive', { thread_id: 't' }, hubHeader)).body.uploads_removed, true); release(); assert.equal((await late).status, 409);
    await assert.rejects(fs.stat(path.join(env.state, 'uploads', 't')), { code: 'ENOENT' });
  } finally { await env.close(); }
});

test('file cards validate before copying and forward sanitized names and sizes', async () => {
  const root = await temp(); const env = await service(root);
  try {
    await start(env); await start(env, { role: 'worker', thread_id: 't', token: 'worker-token' });
    const txt = path.join(root, 'hello world.txt'); const pdf = path.join(root, 'report.pdf');
    const secret = path.join(env.state, 'secret-file'); const worktreeFile = path.join(env.state, 'worktrees', 'checkout', 'work.txt');
    const link = path.join(root, 'link'); const big = path.join(root, 'big');
    await write(txt, 'hello'); await write(pdf, '%PDF'); await write(secret, 'secret'); await write(worktreeFile, 'work');
    await fs.symlink(txt, link); await write(big, ''); await fs.truncate(big, 25 * 1024 * 1024 + 1);
    const base = { kind: 'file', path: txt, title: 'Document' };
    const cases = [
      [{ ...base, path: 'relative' }, 'alpha', 422, 'file path must be absolute'],
      [{ ...base, path: path.join(root, 'missing') }, 'alpha', 422, 'file does not exist'],
      [{ ...base, path: root }, 'alpha', 422, 'file is not a regular file'],
      [{ ...base, path: link }, 'alpha', 422, 'file is not a regular file'],
      [{ ...base, path: big }, 'alpha', 422, 'file exceeds 25 MB'],
      [{ ...base, path: secret }, 'alpha', 422, 'file is inside the wheelchair state folder'],
      [base, 'worker-token', 403, 'only a lead may post a file card'],
      [{ ...base, extra: true }, 'alpha', 422, 'field extra is not allowed'],
      [{ ...base, warnings: [] }, 'alpha', 422, 'field warnings is not allowed'],
      [{ ...base, title: '  \t ' }, 'alpha', 422, 'title is required'],
      [{ kind: 'file', path: txt }, 'alpha', 422, 'title is required'],
    ];
    for (const [input, token, status, message] of cases) {
      const response = await api(env, 'POST', '/v1/agent/cards', input, agentHeader(token));
      assert.equal(response.status, status); assert.equal(response.body.error, message);
      await assert.rejects(fs.stat(path.join(env.state, 'uploads', 't')), { code: 'ENOENT' });
    }
    for (const [source, name, contents] of [[txt, 'hello-world.txt', 'hello'], [pdf, 'report.pdf', '%PDF'], [worktreeFile, 'work.txt', 'work']]) {
      const response = await api(env, 'POST', '/v1/agent/cards', { ...base, path: source }, agentHeader('alpha'));
      assert.equal(response.status, 202);
      const spool = await fs.readdir(path.join(env.state, 'spool', 'cards'));
      const cards = await Promise.all(spool.map(file => fs.readFile(path.join(env.state, 'spool', 'cards', file), 'utf8').then(JSON.parse)));
      const card = cards.find(item => item.name === name);
      assert.equal(card.title, 'Document'); assert.equal(card.size, Buffer.byteLength(contents)); assert.equal(path.basename(card.path).replace(/^\d+-/, ''), name); assert.equal(await fs.readFile(card.path, 'utf8'), contents);
    }
  } finally { await env.close(); }
});

test('archive cancels a paused upload before acquiring the lock', async () => {
  const env = await service(await temp()); try {
    await start(env); let began; const started = new Promise(r => { began = r; });
    const upload = new Promise(resolve => {
      const req = http.request(`${env.base}/v1/uploads?thread_id=t&name=slow`, { method: 'POST', headers: hubHeader }, res => { res.resume(); res.on('end', () => resolve(res.statusCode)); });
      req.on('error', () => resolve('dropped')); req.write('partial');
      const poll = setInterval(() => { if (env.instance.uploadRequests.get('t')?.size) { clearInterval(poll); began(); } }, 5);
    });
    await started; const at = Date.now(); const result = await api(env, 'POST', '/v1/archive', { thread_id: 't' }, hubHeader);
    assert.ok(Date.now() - at < 5000); assert.equal(result.body.uploads_removed, true); assert.ok([409, 'dropped'].includes(await upload));
    await assert.rejects(fs.stat(path.join(env.state, 'uploads', 't')), { code: 'ENOENT' });
  } finally { await env.close(); }
});


test('a retained non-rebase session cannot post an image after archive', async () => {
  const root = await temp(); const env = await service(root); try {
    const session = await start(env); const record = env.instance.sessions[session.name];
    record.created_worktree = true; env.instance.mergeInProgress = () => false; env.instance.rebaseInProgress = () => false;
    // Force a non-rebase retention without relying on a real checkout.
    env.instance.archiveCommit = () => ({ ok: false, reason: 'cannot commit' });
    env.instance.mergeInProgress = () => true;
    const image = path.join(root, 'image.png'); await write(image, 'image');
    const result = await api(env, 'POST', '/v1/archive', { thread_id: 't' }, hubHeader);
    assert.equal(result.body.kept[0].reason, 'cannot commit'); assert.equal(result.body.uploads_removed, true);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'image', path: image, title: 'x' }, { 'x-wheelchair-session-token': 'alpha' })).status, 409);
    assert.equal((await fs.readdir(path.join(env.state, 'spool', 'cards'))).length, 0);
  } finally { await env.close(); }
});


test('Antigravity start, prompt polling, status and login completion', async () => {
  const root = await temp();
  await withEnv({ HOME: root }, async () => {
    const hub = await hubServer(); const env = await service(root, { pane: await fs.readFile(path.join(__dirname, 'fixtures/agy/idle.txt'), 'utf8'), config: { hub_url: hub.url } });
    try {
      const tmux = env.instance.tmux.bind(env.instance);
      env.instance.tmux = (args, options) => { const result = tmux(args, options); if (args[0] === 'send-keys' && args.at(-1) === 'Enter' && ['wc-t-lead', '=wc-t-lead:@1.%2'].includes(args[2])) require('node:fs').writeFileSync(env.fake.pane, require('node:fs').readFileSync(path.join(__dirname, 'fixtures/agy/working.txt'))); return result; };
      const session = await start(env, { cli: 'agy', model: 'gemini-3-pro' });
      assert.deepEqual(JSON.parse(await fs.readFile(path.join(env.state, 'settings', `${session.name}.json`))), { trustedWorkspaces: [session.worktree], queuedMessages: 'send-immediately' });
      assert.match(await log(env), /WHEELCHAIR_SESSION_NAME=wc-t-lead/);
      assert.ok(JSON.parse(await fs.readFile(path.join(root, '.gemini/config/hooks.json'))).wheelchair);
      await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/agy/permission-prompt.txt')));
      await env.instance.pollReadiness(); assert.equal(env.instance.sessions[session.name].prompt_open, true);
      assert.ok(env.instance.status().agy);
      await env.instance.startLogin({ account: 'default-gemini', cli: 'agy' });
      const launch = (await log(env)).split('\n').find(line => line.includes('new-session') && line.includes('wc-login-default-gemini'));
      assert.ok(launch.includes(` -c ${path.join(env.state, 'agy-login')} `));
      assert.equal((await fs.stat(path.join(env.state, 'agy-login'))).mode & 0o777, 0o700);
      const before = (await log(env)).split('\n').filter(line => line.includes('kill-session -t wc-login-default-gemini')).length;
      for (const name of ['login-menu.txt', 'login-link-joined.txt', 'login-success.txt', 'onboard-1-theme.txt', 'onboard-2-data.txt', 'onboard-3-trust.txt']) {
        await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/agy', name)));
        assert.notEqual(env.instance.loginState('default-gemini').state, 'done');
        assert.notEqual(env.instance.loginState('default-gemini').state, 'done');
        assert.equal((await log(env)).split('\n').filter(line => line.includes('kill-session -t wc-login-default-gemini')).length, before);
      }
      const sends = (await log(env)).split('\n').filter(line => line.includes('send-keys -t wc-login-default-gemini ')).map(line => line.split(' ').at(-1));
      assert.deepEqual(sends, ['Enter', 'Enter', 'Enter', 'Down', 'Right', 'Enter', 'Enter']);
      await write(env.fake.pane, await fs.readFile(path.join(__dirname, 'fixtures/agy/idle.txt')));
      assert.equal(env.instance.loginState('default-gemini').state, 'done');
      assert.equal((await log(env)).split('\n').filter(line => line.includes('kill-session -t wc-login-default-gemini')).length, before + 1);
    } finally { await env.close(); await hub.close(); }
  });
});

test('idle usage probes isolate Claude and send only Codex rate-limit RPCs', async () => {
  const root = await temp(), env = await service(root, { ownBin: true });
  try {
    const record = path.join(root, 'probe.json');
    await write(path.join(env.fake.bin, 'claude'), `#!/usr/bin/env node\nconst fs = require('fs'); fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify({ args: process.argv.slice(2), env: process.env.ANTHROPIC_BASE_URL })); console.log(JSON.stringify({ num_turns: 0, result: 'Current session: 100% used' }));\n`, 0o755);
    const request = { account: 'default-claude', cli: 'claude', dir: null };
    assert.equal((await api(env, 'POST', '/v1/usage', request)).status, 401);
    assert.equal((await api(env, 'POST', '/v1/usage', { ...request, cli: 'agy' }, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', '/v1/usage', { ...request, account: 'other' }, hubHeader)).status, 400);
    const result = await api(env, 'POST', '/v1/usage', request, hubHeader);
    assert.equal(result.status, 200); assert.equal(result.body.reading.five_hour.used, 100); assert.ok(result.body.reading.limited_until);
    const capture = JSON.parse(await fs.readFile(record)); const args = capture.args;
    assert.equal(capture.env, 'http://127.0.0.1:9'); assert.equal(args[args.indexOf('--setting-sources') + 1], '');
    assert.equal(JSON.parse(args[args.indexOf('--settings') + 1]).env.ANTHROPIC_BASE_URL, capture.env);
    await write(path.join(env.fake.bin, 'codex'), `#!/usr/bin/env node\nconst fs = require('fs'); let data = ''; process.stdin.on('data', c => { data += c; if (data.trim().split('\\n').length >= 3) { fs.writeFileSync(${JSON.stringify(record)}, data); console.log(JSON.stringify({method:'notice'})); console.log(JSON.stringify({id:2,result:{rateLimits:{primary:{windowDurationMins:10080,usedPercent:42,resetsAt:1800000000}}}})); } });\n`, 0o755);
    const codex = await api(env, 'POST', '/v1/usage', { account: 'default-gpt', cli: 'codex', dir: null }, hubHeader);
    assert.equal(codex.status, 200); assert.equal(codex.body.reading.week.used, 42);
    assert.deepEqual((await fs.readFile(record, 'utf8')).trim().split('\n').map(line => JSON.parse(line).method), ['initialize', 'initialized', 'account/rateLimits/read']);
    await write(path.join(env.fake.bin, 'agy'), `#!/usr/bin/env node\nconst fs = require('fs'); fs.writeFileSync(${JSON.stringify(record)}, JSON.stringify(process.argv.slice(2))); console.log(JSON.stringify({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [{ name: 'Gemini Models', buckets: [{ id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.7, reset_time: '2026-12-05T01:52:30Z' }, { id: 'gemini-5h', window: '5h', remaining_fraction: 0.8, reset_time: '2026-11-28T06:52:30Z' }] }] } } }));\n`, 0o755);
    const agy = await api(env, 'POST', '/v1/usage', { account: 'default-gemini', cli: 'agy', dir: null }, hubHeader);
    assert.equal(agy.status, 200); assert.equal(Math.round(agy.body.reading.week.used), 30); assert.equal(Math.round(agy.body.reading.five_hour.used), 20);
    assert.deepEqual(JSON.parse(await fs.readFile(record, 'utf8')), ['-p', '/usage', '--output-format', 'json']);
  } finally { await env.close(); }
});
test('idle usage timeout kills the child without blocking status', async () => {
  const root = await temp(), env = await service(root, { ownBin: true });
  let identity = null;
  try {
    env.instance.options.usageProbeTimeout = 350;
    const pidfile = path.join(root, 'pid');
    await write(path.join(env.fake.bin, 'claude'), `#!/bin/sh\n[ "$1" = -p ] || exit 0\necho $$ > '${pidfile}.tmp' && mv '${pidfile}.tmp' '${pidfile}'\nexec sleep 30\n`, 0o755);
    let pendingSettled = false;
    const pending = api(env, 'POST', '/v1/usage', { account: 'default-claude', cli: 'claude', dir: null }, hubHeader)
      .then(res => { pendingSettled = true; return res; }, err => { pendingSettled = true; throw err; });
    let pid = 0;
    const readyDeadline = Date.now() + 300;
    while (Date.now() < readyDeadline && !pendingSettled) {
      try {
        const raw = await fs.readFile(pidfile, 'utf8');
        const parsed = Number(raw.trim());
        if (Number.isInteger(parsed) && parsed > 0) { pid = parsed; break; }
      } catch {}
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.ok(pid > 0, 'idle usage child did not write pidfile before timeout');
    identity = ownership.captureIdentity(pid);
    assert.ok(identity && ownership.verifyIdentity(identity), 'idle usage child identity must be live before timeout');
    const statusRes = await api(env, 'GET', '/v1/status', undefined, hubHeader);
    assert.equal(statusRes.status, 200);
    assert.equal(pendingSettled, false, 'GET /v1/status must return before usage probe times out');
    assert.equal((await pending).status, 502);
    const stopped = await ownership.waitStoppedAsync([identity], 1500);
    assert.ok(stopped && !ownership.verifyIdentity(identity), 'idle usage child must be stopped after timeout');
  } finally {
    if (identity) { try { ownership.signalVerified(identity, 'SIGKILL'); } catch {} }
    await env.close();
  }
});
test('step hooks reach the hub with session and thread unchanged', async () => {
  const hub = await hubServer(); const env = await service(await temp(), { config: { hub_url: hub.url } });
  try {
    await start(env);
    const step = { id: 'call', kind: 'files', label: 'Read a', key: 'files:Read .', started_at: '2026-01-01T00:00:00.000Z' };
    await api(env, 'POST', '/v1/agent/hooks', { type: 'step', phase: 'start', step }, agentHeader('alpha'));
    await env.instance.drainSpool('events');
    const event = hub.calls.map(c => JSON.parse(c.body)).find(c => c.type === 'step');
    assert.deepEqual(event.step, step); assert.equal(event.phase, 'start'); assert.equal(event.session, 'wc-t-lead'); assert.equal(event.thread_id, 't'); assert.ok(event.delivery_id);
  } finally { await env.close(); await hub.close(); }
});
test('hook-post sends both status events individually to the service', async () => {
  const env = await service(await temp());
  try {
    await start(env);
    const child = spawn(process.execPath, [path.join(__dirname, '../lib/hook-post.js'), env.state, 'alpha', 'claude', 'wc-t-lead'], { stdio: ['pipe', 'ignore', 'ignore'] });
    child.stdin.end(JSON.stringify({ rate_limits: { five_hour: { used_percentage: 12 } }, context_window: { used_percentage: 34 } }));
    assert.equal(await new Promise(resolve => child.on('exit', resolve)), 0);
    const files = await fs.readdir(path.join(env.state, 'spool/events'));
    const events = await Promise.all(files.map(async f => JSON.parse(await fs.readFile(path.join(env.state, 'spool/events', f), 'utf8'))));
    assert.ok(events.some(e => e.type === 'usage')); assert.ok(events.some(e => e.type === 'context' && e.context.percent === 34));
  } finally { await env.close(); }
});

test('Codex rollout reads persist complete lines, serialize reads, and flush before turn end', async () => {
  const root = await temp(), file = path.join(root,'rollout.jsonl');
  const svc = new MachineService({ win: noWsl, stateDir:root});
  const session = {name:'wc-test',cli:'codex',thread_id:'thread',codex_thread_id:'codex-id',source_transcript:file};
  svc.sessions[session.name] = session;
  const seen = []; let active=0, peak=0;
  svc.spool = async (kind, event) => { active++; peak=Math.max(peak,active); await new Promise(resolve=>setTimeout(resolve,5)); seen.push(event); active--; };
  svc.emitEvent = async event => { seen.push(event); };
  svc.liveTmux = () => new Set(['wc-test','wc-unbound']);
  svc.sessions['wc-unbound'] = {name:'wc-unbound',cli:'codex',thread_id:'thread',source_transcript:file};
  const row = (id,type,extra={}) => JSON.stringify({timestamp:'2026-01-01T00:00:00Z',type:'response_item',payload:{type,call_id:id,...extra}});
  const start = row('a','custom_tool_call',{name:'exec',input:'tools.exec_command({cmd:"npm test"})'});
  const end = row('a','custom_tool_call_output',{output:'Script running with cell ID 1'});
  await write(file,start+'\n'+end);
  await Promise.all([svc.pollSteps(),svc.readSteps(session)]);
  assert.equal(peak,1); assert.deepEqual(seen.map(e=>e.phase),['start']); assert.equal(session.steps_offset,Buffer.byteLength(start+'\n'));
  assert.equal(svc.sessions['wc-unbound'].steps_offset,undefined);
  await fs.appendFile(file,'\n'); await svc.readSteps(session);
  const saved=JSON.parse(await fs.readFile(svc.sessionsPath,'utf8')); assert.equal(saved['wc-test'].steps_state.yielded,'a');
  const restarted=new MachineService({ win: noWsl, stateDir:root}); restarted.sessions=saved; restarted.emitEvent=svc.emitEvent; restarted.spool=svc.spool;
  const poll=row('p','function_call',{name:'wait',arguments:'{}'}), finish=row('p','function_call_output',{output:'Script completed'});
  await fs.appendFile(file,poll+'\n'+finish+'\n');
  await restarted.hook('wc-test',{type:'turn-ended',thread_id:'codex-id'});
  assert.deepEqual(seen.map(e=>e.type+':'+(e.phase||'')),['step:start','step:end','turn-ended:']);
  assert.equal(seen[1].step.clean,true); assert.equal(restarted.sessions['wc-test'].steps_offset,(await fs.stat(file)).size);
});

test('Codex rollout reader tails bounded chunks, reads appends once, and resets after truncation', async () => {
  const root = await temp(), file = path.join(root,'rollout.jsonl');
  const svc = new MachineService({ win: noWsl, stateDir:root});
  const session = {name:'wc-tail',cli:'codex',thread_id:'thread',codex_thread_id:'codex-id',source_transcript:file};
  svc.sessions[session.name] = session; svc.emitEvent = async () => {};
  const row = (id,type,extra={}) => JSON.stringify({timestamp:'2026-01-01T00:00:00Z',type:'response_item',payload:{type,call_id:id,...extra}});
  const pair = id => row(id,'custom_tool_call',{name:'exec_command',input:{cmd:'true'}})+'\n'+row(id,'custom_tool_call_output',{output:'Script completed'})+'\n';
  await write(file,pair('one'));
  await svc.readSteps(session); const firstOffset = session.steps_offset;
  await fs.appendFile(file,pair('two'));
  await svc.readSteps(session); assert.equal(session.steps_offset, (await fs.stat(file)).size);
  assert.equal(session.steps_state.open.two, undefined);
  await svc.readSteps(session); assert.equal(session.steps_offset, (await fs.stat(file)).size);
  // A full chunk without a newline is skipped, so one pathological line cannot stall the tail.
  await write(file,'x'.repeat(8 * 1024 * 1024));
  session.steps_offset = 0;
  await svc.readSteps(session); assert.equal(session.steps_offset, 8 * 1024 * 1024);
  // Replacing the file with a shorter rollout resets the offset and parser state.
  session.steps_state = {open:{stale:{poll:false}},yielded:'stale'};
  await write(file,pair('replacement'));
  await svc.readSteps(session);
  assert.equal(session.steps_offset, (await fs.stat(file)).size);
  assert.deepEqual(session.steps_state, {open:{},yielded:null});
  assert.ok(firstOffset > 0);
});


test('spooled Codex turn end drains without blocking later Claude events', async () => {
  const root = await temp(), file = path.join(root, 'rollout.jsonl'), hub = await hubServer();
  const svc = new MachineService({ win: noWsl, stateDir: root}); svc.config.hub_url = hub.url; svc.secret = async () => 'secret';
  const session = {name:'wc-x-worker',cli:'codex',thread_id:'t',codex_thread_id:'cid',source_transcript:file};
  svc.sessions[session.name] = session;
  svc.sessions['wc-x-lead'] = {name:'wc-x-lead',cli:'claude',thread_id:'t'};
  const row = JSON.stringify({timestamp:'2026-01-01T00:00:00Z',type:'response_item',payload:{type:'function_call',call_id:'a',name:'exec_command',arguments:'{"cmd":"npm test"}'}}) + '\n';
  try {
    await write(file, row);
    await svc.spool('events', {type:'turn-ended','thread-id':'cid',session:session.name});
    await svc.spool('events', {type:'prompt',notification_type:'permission_prompt',session:'wc-x-lead'});
    let timer;
    try {
      await Promise.race([svc.drainSpool('events'), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('drain timed out')), 3000); })]);
    } finally { clearTimeout(timer); }
    await svc.drainSpool('events');
    const events = hub.calls.map(c => JSON.parse(c.body));
    assert.ok(events.some(e => e.type === 'turn-ended' && e.session === session.name));
    assert.ok(events.some(e => e.type === 'step' && e.session === session.name));
    assert.ok(events.some(e => e.type === 'prompt' && e.session === 'wc-x-lead'));
    assert.deepEqual(await fs.readdir(path.join(root, 'spool/events')), []);
    assert.equal(JSON.parse(await fs.readFile(svc.sessionsPath, 'utf8'))[session.name].steps_offset, Buffer.byteLength(row));
  } finally { await hub.close(); }
});

test('an event timeout holds its own thread while another lead becomes ready', async () => {
  const root = await temp();
  const service = new MachineService({ win: noWsl, stateDir: root, cardTimeoutMs: 150 });
  const lead = { name: 'wc-other-lead', cli: 'claude', thread_id: 'other' };
  service.sessions[lead.name] = lead;
  const received = [];
  let stall = true;
  const hub = http.createServer(async (request, response) => {
    let body = '';
    for await (const chunk of request) body += chunk;
    const event = JSON.parse(body);
    received.push(event.delivery_id);
    if (stall && event.thread_id === 'slow') return;
    response.writeHead(202);
    response.end('{}');
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  service.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
  service.secret = async () => 'test-secret';
  try {
    const step = await service.spool('events', { type: 'step', session: 'wc-slow-worker', thread_id: 'slow', prepared: true });
    const turnEnd = await service.spool('events', { type: 'turn-ended', session: 'wc-slow-lead', thread_id: 'slow', prepared: true });
    const ready = await service.spool('events', { type: 'ready', session: lead.name, thread_id: lead.thread_id });
    await service.drainSpool('events');
    assert.deepEqual(received, [step.payload.delivery_id, ready.payload.delivery_id]);
    assert.deepEqual((await fs.readdir(path.dirname(step.file))).sort(), [path.basename(step.file), path.basename(turnEnd.file)]);

    stall = false;
    await service.drainSpool('events');
    assert.deepEqual(received, [step.payload.delivery_id, ready.payload.delivery_id, step.payload.delivery_id, turnEnd.payload.delivery_id]);
    assert.deepEqual(await fs.readdir(path.dirname(step.file)), []);
  } finally { await closeHttpServer(hub); }
});

test('live Codex turn end flushes every bounded chunk before the turn event', async (t) => {
  const root = await temp(), file = path.join(root, 'rollout.jsonl'), hub = await hubServer();
  const svc = new MachineService({ win: noWsl, stateDir:root, codexStepChunkSize:256}); svc.config.hub_url = hub.url; svc.secret = async () => 'secret';
  const session = {name:'wc-x-worker',cli:'codex',thread_id:'t',codex_thread_id:'cid',source_transcript:file}; svc.sessions[session.name] = session;
  const row = id => JSON.stringify({timestamp:'2026-01-01T00:00:00Z',type:'response_item',payload:{type:'function_call',call_id:id,name:'exec_command',arguments:'{"cmd":"npm test"}'}}) + '\n';
  const data = row('one') + row('two') + row('three');
  try {
    await write(file, data); assert.ok(Buffer.byteLength(data) > svc.codexStepChunkSize);
    const timestamp = Date.now();
    t.mock.method(Date, 'now', () => timestamp);
    const ids = [4, 3, 2, 1].map(n => `00000000-0000-4000-8000-00000000000${n}`);
    const spool = svc.spool.bind(svc);
    let index = 0;
    svc.spool = (kind, payload) => spool(kind, { ...payload, delivery_id: ids[index++] });
    await svc.hook(session.name, {type:'turn-ended','thread-id':'cid'});
    const events = hub.calls.map(c => JSON.parse(c.body));
    assert.deepEqual(events.map(e => e.delivery_id), ids);
    assert.deepEqual(events.map(e => e.type), ['step','step','step','turn-ended']);
    assert.equal(session.steps_offset, Buffer.byteLength(data));
  } finally { await hub.close(); }
});

test('handoff normalizes GitHub origins', () => {
  const { normalizeGithubOrigin } = require('../service');
  for (const [origin, expected] of [
    ['git@github.com:Owner/Repo.git', 'github.com/owner/repo'],
    ['https://github.com/Owner/Repo', 'github.com/owner/repo'],
    ['https://github.com/Owner/Repo.git', 'github.com/owner/repo'],
    ['ssh://git@github.com/Owner/Repo.git', 'github.com/owner/repo'],
    ['ssh://git@github.com/Owner/Repo', 'github.com/owner/repo'],
    ['https://example.com/Owner/Repo', null], ['', null], [null, null],
  ]) assert.equal(normalizeGithubOrigin(origin), expected, String(origin));
});

test('handoff validates input, authorization, and waits for the archive lock', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const repo = await project(root); const id = '012345abcdef';
    const call = body => api(env, 'POST', '/v1/handoff', body, hubHeader);
    assert.equal((await api(env, 'POST', '/v1/handoff', { action: 'running', thread_id: id })).status, 401);
    const malformed = await fetch(`${env.base}/v1/handoff`, { method: 'POST', headers: hubHeader, body: '{' }); const badJson = await malformed.json();
    assert.equal(malformed.status, 422, JSON.stringify(badJson)); assert.equal(badJson.result, 'failed', JSON.stringify(badJson));
    for (const body of [
      { action: 'running', thread_id: 'bad' }, { action: 'running', thread_id: 123456789012 }, { action: 'bogus', thread_id: id },
      { action: 'inspect', thread_id: id, project: repo, branch: 'main', head: 'a'.repeat(40), slug: 'ok' },
      { action: 'inspect', thread_id: id, project: repo, branch: `wc/${id}`, head: 'bad', slug: 'ok' },
      { action: 'inspect', thread_id: id, project: repo, branch: `wc/${id}`, head: 'a'.repeat(40), slug: '../bad' },
      { action: 'status', thread_id: id, project: repo, worktree: repo, slug: 'ok' },
      { action: 'known', thread_id: id, project: '/missing', head: 'a'.repeat(40) },
      { action: 'kill', thread_id: id, names: ['wc-other-lead'] },
    ]) { const result = await call(body); assert.equal(result.status, 422, JSON.stringify(result.body)); assert.equal(result.body.result, 'failed', JSON.stringify(result.body)); }
    env.instance.sessions[`wc-${id}-lead`] = { name: `wc-${id}-lead`, thread_id: id };
    const stopGate = createMockGate('env.instance.stop');
    const originalStop = env.instance.stop.bind(env.instance);
    env.instance.stop = async name => { await stopGate.hold(); return originalStop(name); };
    const held = env.instance.archive(id);
    try {
      await stopGate.waitForReady(held);
      let finished = false; const pending = call({ action: 'running', thread_id: id }).then(result => { finished = true; return result; });
      await new Promise(resolve => setTimeout(resolve, 50)); assert.equal(finished, false);
      stopGate.release(); await held; assert.equal((await pending).status, 200);
    } finally {
      stopGate.abort();
      await Promise.allSettled([held]);
    }
  } finally { await env.close(); }
});

test('handoff fetch checks exact remote ref and updates a single-branch clone', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const repo = await project(root); const id = '012345abcdef'; const branch = `wc/${id}`;
    git(['-C', repo, 'push', 'origin', `HEAD:refs/heads/backup/${branch}`]);
    const clone = path.join(root, 'single');
    git(['clone', '--single-branch', '--branch', 'main', `file://${path.join(root, 'origin.git')}`, clone]);
    let state = await env.instance.fetchHandoffBranch(clone, branch);
    assert.deepEqual(state, { remote_has_branch: false, remote_tip: null }, JSON.stringify(state));
    git(['-C', repo, 'push', 'origin', `HEAD:refs/heads/${branch}`]);
    state = await env.instance.fetchHandoffBranch(clone, branch);
    const head = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    assert.deepEqual(state, { remote_has_branch: true, remote_tip: head }, JSON.stringify(state));
    assert.equal(git(['-C', clone, 'rev-parse', `refs/remotes/origin/${branch}`]).stdout.trim(), head);
  } finally { await env.close(); }
});

test('handoff status, exact push, and inspect read committed state and ancestry', async () => {
  const root = await temp(); const env = await service(root, { realGit: true, ownBin: true }); try {
    const id = '012345abcdef'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/readable/${id}`; git(['-C', worktree, 'branch', '-m', branch]);
    const call = async (action, fields) => { const response = await api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader); assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body; };
    await write(path.join(worktree, 'docs/plans/sample/IDEA.md'), '---\nstatus: confirmed\n---\n');
    await write(path.join(worktree, 'docs/plans/sample/PLAN.md'), '---\nstatus: approved\n---\n');
    await write(path.join(worktree, 'docs/plans/sample/MAP.md'), 'map\n');
    git(['-C', worktree, 'add', '.']); git(['-C', worktree, 'commit', '-m', 'plan']);
    const old = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    await write(path.join(worktree, 'docs/plans/sample/IDEA.md'), 'status: draft\n');
    const badUrl = await api(env, 'POST', '/v1/handoff', { action: 'status', thread_id: id, project: repo, worktree, slug: 'sample', pr_url: '--help' }, hubHeader);
    assert.equal(badUrl.status, 422, JSON.stringify(badUrl.body));
    let body = await call('status', { worktree, slug: 'sample' });
    assert.equal(body.dirty, true, JSON.stringify(body)); assert.equal(body.idea_status, 'confirmed', JSON.stringify(body));
    assert.equal(body.plan_status, 'approved', JSON.stringify(body)); assert.equal(body.map_committed, true, JSON.stringify(body));
    assert.equal(body.remote_has_branch, false, JSON.stringify(body)); assert.equal(body.pr_state, null, JSON.stringify(body));
    body = await call('status', { worktree }); assert.equal(body.idea_status, null); assert.equal(body.plan_status, null); assert.equal(body.map_committed, false);
    assert.equal(body.plan_revision, undefined); assert.equal(body.plan_head, undefined);
    body = await call('known', { head: old, branch }); assert.equal(body.local_branch, true); assert.deepEqual(body.checked_out, [worktree]);
    body = await call('known', { head: old }); assert.equal(body.local_branch, false);
    for (const action of ['status', 'known', 'push', 'inspect', 'claim-state', 'claim-push', 'claim-revoke', 'fast-forward', 'set-branch']) {
      const foreign = await api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, worktree, head: old, sha: old, parent: old, branch: 'wc/readable/111111111111' }, hubHeader);
      assert.equal(foreign.status, 422, action);
    }
    git(['-C', worktree, 'checkout', '--', 'docs/plans/sample/IDEA.md']);
    body = await call('push', { worktree, branch, sha: old }); assert.equal(body.head, old, JSON.stringify(body));
    await write(path.join(env.fake.bin, 'gh'), '#!/bin/sh\necho unavailable >&2\nexit 1\n', 0o755);
    body = await call('status', { worktree, branch, slug: 'sample', pr_url: 'https://github.com/owner/repo/pull/1' });
    assert.equal(body.dirty, false, JSON.stringify(body)); assert.equal(body.remote_tip, old, JSON.stringify(body));
    assert.equal(body.pr_state, null, JSON.stringify(body)); assert.ok(body.pr_error, JSON.stringify(body));
    await write(path.join(env.fake.bin, 'gh'), '#!/bin/sh\nprintf "gh %s\\n" "$*" >> "$FAKE_LOG"\necho "{\\"state\\":\\"OPEN\\"}"\n', 0o755);
    body = await call('status', { worktree, branch, slug: 'sample', pr_url: 'https://github.com/owner/repo/pull/1' }); assert.equal(body.pr_state, 'OPEN', JSON.stringify(body));
    assert.match(await log(env), /gh pr view --json state -- https:\/\/github\.com\/owner\/repo\/pull\/1/);
    git(['-C', worktree, 'commit', '--allow-empty', '-m', 'next']); const newer = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    body = await call('push', { worktree, branch, sha: old }); assert.equal(body.head, old, JSON.stringify(body));
    assert.equal(git(['--git-dir', path.join(root, 'origin.git'), 'rev-parse', `refs/heads/${branch}`]).stdout.trim(), old);
    await call('push', { worktree, branch, sha: newer });
    body = await call('inspect', { branch, head: old, worktree, slug: 'sample' });
    assert.equal(body.relation, 'behind', JSON.stringify(body)); assert.equal(body.remote_contains_head, true, JSON.stringify(body)); assert.ok(body.picked_up_at, JSON.stringify(body));
    body = await call('inspect', { branch, head: newer, worktree }); assert.equal(body.idea_status, null); assert.equal(body.plan_status, null); assert.equal(body.map_committed, false);
    body = await call('inspect', { branch, head: newer, worktree, slug: 'sample' }); assert.equal(body.relation, 'same', JSON.stringify(body));
    git(['-C', worktree, 'checkout', '--detach', old]);
    body = await call('inspect', { branch, head: newer, worktree, slug: 'sample' }); assert.equal(body.relation, 'ahead', JSON.stringify(body));
    git(['-C', worktree, 'commit', '--allow-empty', '-m', 'diverge']);
    body = await call('inspect', { branch, head: newer, worktree, slug: 'missing' }); assert.equal(body.relation, 'diverged', JSON.stringify(body)); assert.equal(body.idea_status, null, JSON.stringify(body)); assert.equal(body.map_committed, false, JSON.stringify(body));
    body = await call('inspect', { branch, head: old, slug: 'sample' }); assert.equal(body.local_head, newer, JSON.stringify(body));
    git(['-C', repo, 'branch', '-D', branch]);
    body = await call('inspect', { branch, head: old, slug: 'sample', fallback_head: old }); assert.equal(body.local_head, old, JSON.stringify(body)); assert.equal(body.worktree_exists, false, JSON.stringify(body));
  } finally { await env.close(); }
});

test('handoff claims use exact leases, state checks, and safe revocation', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const repo = await project(root); const branch = `wc/readable/${id}`;
    const parent = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    git(['-C', repo, 'push', 'origin', `HEAD:refs/heads/${branch}`]);
    const call = async (action, fields) => { const response = await api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader); assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body; };
    const first = await call('claim-commit', { parent, message: 'pickup nonce1' });
    const second = await call('claim-commit', { parent, message: 'pickup nonce2' });
    assert.notEqual(first.sha, second.sha, JSON.stringify({ first, second }));
    const args = { branch, parent, sha: first.sha };
    let body = await call('claim-state', args); assert.equal(body.result, 'parent', JSON.stringify(body)); assert.equal(body.remote_tip, parent, JSON.stringify(body));
    body = await call('claim-revoke', args); assert.equal(body.result, 'waiting', JSON.stringify(body));
    body = await call('claim-push', args); assert.equal(body.result, 'landed', JSON.stringify(body)); assert.equal(body.remote_tip, first.sha, JSON.stringify(body));
    const hook = path.join(root, 'origin.git/hooks/pre-receive'); await write(hook, '#!/bin/sh\necho denied >&2\nexit 1\n', 0o755);
    body = await call('claim-revoke', args); assert.equal(body.result, 'failed', JSON.stringify(body)); assert.ok(body.error, JSON.stringify(body));
    await fs.unlink(hook);
    body = await call('claim-revoke', args); assert.equal(body.result, 'revoked', JSON.stringify(body));
    const replacement = await call('claim-push', { branch, parent, sha: second.sha }); assert.equal(replacement.result, 'landed', JSON.stringify(replacement));
    body = await call('claim-state', args); assert.equal(body.result, 'moved', JSON.stringify(body)); assert.ok(body.picked_up_at, JSON.stringify(body));
    body = await call('claim-push', args); assert.equal(body.result, 'moved', JSON.stringify(body)); assert.equal(body.remote_tip, second.sha, JSON.stringify(body)); assert.ok(body.picked_up_at, JSON.stringify(body));
    body = await call('claim-revoke', args); assert.equal(body.result, 'gone', JSON.stringify(body));
    const child = await call('claim-commit', { parent: second.sha, message: 'child' });
    git(['-C', repo, 'push', 'origin', `${child.sha}:refs/heads/${branch}`]);
    body = await call('claim-revoke', { branch, parent, sha: second.sha }); assert.equal(body.result, 'gone', JSON.stringify(body));
    git(['-C', repo, 'push', '--force', 'origin', `${parent}:refs/heads/${branch}`]);
    body = await call('claim-push', { branch, parent: second.sha, sha: child.sha }); assert.equal(body.result, 'moved', JSON.stringify(body)); assert.equal(body.remote_tip, parent, JSON.stringify(body));
    git(['-C', repo, 'push', 'origin', `:refs/heads/${branch}`]);
    body = await call('claim-push', args); assert.equal(body.result, 'unknown', JSON.stringify(body));
  } finally { await env.close(); }
});

test('handoff claim commits even when git on the machine has no name or email set', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const repo = await project(root);
    git(['-C', repo, 'config', '--unset', 'user.name']); git(['-C', repo, 'config', '--unset', 'user.email']);
    const parent = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim(); const emptyConfig = path.join(root, 'empty-gitconfig'); await write(emptyConfig, '');
    await withEnv({ GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_NOSYSTEM: '1' }, async () => {
      const response = await api(env, 'POST', '/v1/handoff', { action: 'claim-commit', thread_id: id, project: repo, parent, message: 'pickup' }, hubHeader);
      assert.equal(response.status, 200, JSON.stringify(response.body)); assert.match(response.body.sha || '', /^[0-9a-f]{40}$/, JSON.stringify(response.body));
    });
  } finally { await env.close(); }
});

test('handoff local branch operations guard divergence and report ownership', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/readable/${id}`; git(['-C', worktree, 'branch', '-m', branch]);
    const call = async (action, fields) => { const response = await api(env, 'POST', '/v1/handoff', { action, thread_id: id, project: repo, ...fields }, hubHeader); assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body; };
    const old = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    git(['-C', repo, 'commit', '--allow-empty', '-m', 'new']); const next = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    let body = await call('known', { head: next, branch }); assert.deepEqual(body, { known: true, local_branch: true, local_ancestor: true, checked_out: [worktree] }, JSON.stringify(body));
    const duplicate = path.join(root, 'second\ncheckout');
    git(['-C', repo, 'worktree', 'add', '--force', duplicate, branch]);
    body = await call('known', { head: next, branch }); assert.deepEqual(new Set(body.checked_out), new Set([worktree, duplicate]), JSON.stringify(body));
    git(['-C', repo, 'worktree', 'remove', '--force', duplicate]);
    await write(path.join(worktree, 'dirty'), 'x'); body = await call('fast-forward', { worktree, branch, head: next }); assert.equal(body.result, 'failed', JSON.stringify(body)); await fs.unlink(path.join(worktree, 'dirty'));
    body = await call('fast-forward', { worktree, branch, head: next }); assert.equal(body.result, 'ok', JSON.stringify(body));
    assert.equal(git(['-C', worktree, 'config', `branch.${branch}.remote`]).stdout.trim(), 'origin'); assert.equal(git(['-C', worktree, 'config', `branch.${branch}.merge`]).stdout.trim(), `refs/heads/${branch}`);
    body = await call('fast-forward', { worktree, branch, head: old }); assert.equal(body.result, 'failed', JSON.stringify(body));
    git(['-C', worktree, 'checkout', '--detach']); body = await call('fast-forward', { worktree, branch, head: next }); assert.equal(body.result, 'failed', JSON.stringify(body));
    body = await call('set-branch', { branch, sha: old }); assert.equal(body.result, 'failed', JSON.stringify(body));
    body = await call('set-branch', { branch, sha: next }); assert.equal(body.result, 'ok', JSON.stringify(body));
    body = await call('known', { head: old, branch }); assert.equal(body.local_ancestor, false, JSON.stringify(body)); assert.deepEqual(body.checked_out, [], JSON.stringify(body));
    git(['-C', repo, 'branch', '-D', branch]); body = await call('known', { head: old, branch }); assert.equal(body.local_branch, false, JSON.stringify(body)); assert.equal(body.local_ancestor, null, JSON.stringify(body));
    const orphan = '999999999999'; const orphanPath = path.join(env.state, 'worktrees', 'project', `wc-${orphan}-w1`);
    git(['-C', repo, 'worktree', 'add', '--detach', orphanPath, old]);
    const orphanResult = await api(env, 'POST', '/v1/handoff', { action: 'known', thread_id: orphan, project: repo, head: old }, hubHeader);
    assert.equal(orphanResult.body.known, true, JSON.stringify(orphanResult.body));
  } finally { await env.close(); }
});

test('handoff kills exact session names and cancels starts before tmux', async () => {
  const root = await temp(); const env = await service(root); const oldSessions = process.env.FAKE_SESSIONS; try {
    const id = '012345abcdef'; const lead = `wc-${id}-lead`; const sub = `wc-${id}-sub-lead`; const lead2 = `${lead}-2`;
    process.env.FAKE_SESSIONS = `${lead} ${sub} ${lead2}`;
    const call = async (action, fields = {}) => { const response = await api(env, 'POST', '/v1/handoff', { action, thread_id: id, ...fields }, hubHeader); assert.equal(response.status, 200, JSON.stringify(response.body)); return response.body; };
    let body = await call('running'); assert.deepEqual(body.names.sort(), [lead, lead2, sub].sort(), JSON.stringify(body));
    await call('kill', { names: [lead] }); const recorded = await log(env);
    assert.match(recorded, new RegExp(`kill-session -t =${lead}\\n`)); assert.doesNotMatch(recorded, new RegExp(`kill-session -t =${lead2}\\n|kill-session -t =${sub}\\n`));
    process.env.FAKE_SESSIONS = '';
    const worktreeGate = createMockGate('env.instance.createWorktree');
    const original = env.instance.createWorktree.bind(env.instance);
    env.instance.createWorktree = async (...args) => { await worktreeGate.hold(); return original(...args); };
    const worktree = path.join(root, 'waiting'); await fs.mkdir(worktree);
    const pending = api(env, 'POST', '/v1/sessions', { name: lead, role: 'lead', cli: 'claude', thread_id: id, token: 'token', worktree }, hubHeader);
    try {
      await worktreeGate.waitForReady(pending);
      body = await call('running'); assert.ok(body.names.includes(lead), JSON.stringify(body));
      body = await call('kill', { names: [lead] }); assert.ok(body.names.includes(lead), JSON.stringify(body));
      worktreeGate.release(); const result = await pending; assert.notEqual(result.status, 201, JSON.stringify(result.body)); assert.match(result.body.error, /cancelled/);
      const after = await log(env); assert.doesNotMatch(after, new RegExp(`new-session .* -s ${lead}(?: |\\n)`));
    } finally {
      worktreeGate.abort();
      await Promise.allSettled([pending]);
    }
  } finally { if (oldSessions === undefined) delete process.env.FAKE_SESSIONS; else process.env.FAKE_SESSIONS = oldSessions; await env.close(); }
});

test('archive ownership markers survive restart and reopening clears them', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const repo = await project(root); const head = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    let response = await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader); assert.equal(response.status, 200, JSON.stringify(response.body));
    const restarted = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() }); await restarted.init();
    try {
      assert.equal(restarted.archivedThreads.has(id), true);
      let result = await restarted.handoff({ action: 'known', thread_id: id, project: repo, head }); assert.equal(result.known, true, JSON.stringify(result));
      await assert.rejects(restarted.upload(id, 'a.txt', null, true), /not writable/);
      result = await restarted.handoff({ action: 'reopen', thread_id: id }); assert.deepEqual(result, { ok: true }, JSON.stringify(result));
      result = await restarted.handoff({ action: 'known', thread_id: id, project: repo, head }); assert.equal(result.known, false, JSON.stringify(result));
      const markers = JSON.parse(await fs.readFile(path.join(env.state, 'archive-markers.json'), 'utf8')); assert.deepEqual(markers, { archiving: [], archived: [] });
    } finally { clearInterval(restarted.pollTimer); clearInterval(restarted.stepsTimer); clearInterval(restarted.trustTimer); }
  } finally { await env.close(); }
});

test('a kept-open archive clears archiving and continues to accept uploads', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const { worktree } = await startedWorktree(env, root, id);
    const marker = git(['-C', worktree, 'rev-parse', '--git-path', 'rebase-merge']).stdout.trim();
    await fs.mkdir(path.resolve(worktree, marker), { recursive: true });
    const archived = await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader); assert.equal(archived.body.kept[0].reason, 'rebase in progress', JSON.stringify(archived.body));
    assert.equal(env.instance.archivingThreads.has(id), false); assert.equal(env.instance.archivedThreads.has(id), false);
    const uploaded = await fetch(`${env.base}/v1/uploads?thread_id=${id}&name=test.txt&vouched=1`, { method: 'POST', headers: hubHeader, body: 'hello' }); assert.equal(uploaded.status, 201, await uploaded.text());
  } finally { await env.close(); }
});

test('imported worktree creates, advances, reuses, and rejects unsafe states', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const repo = await project(root); const parent = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    git(['-C', repo, 'commit', '--allow-empty', '-m', 'remote tip']); const tip = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
    const create = (id, sha) => env.instance.createWorktree({ role: 'lead', thread_id: id, project_dir: repo, project: 'project', from_remote_branch: { sha } }, `wc-${id}-lead`);
    const push = id => git(['-C', repo, 'push', 'origin', `${tip}:refs/heads/wc/${id}`]);
    const a = '111111111111'; push(a); let result = await create(a, tip); assert.equal(git(['-C', result.worktree, 'rev-parse', 'HEAD']).stdout.trim(), tip);
    assert.equal(git(['-C', result.worktree, 'config', `branch.wc/${a}.merge`]).stdout.trim(), `refs/heads/wc/${a}`);
    result = await create(a, tip); assert.equal(git(['-C', result.worktree, 'config', `branch.wc/${a}.remote`]).stdout.trim(), 'origin');
    const b = '222222222222'; push(b); git(['-C', repo, 'branch', `wc/${b}`, parent]); result = await create(b, tip); assert.equal(git(['-C', result.worktree, 'rev-parse', 'HEAD']).stdout.trim(), tip);
    const c = '333333333333'; push(c); git(['-C', repo, 'checkout', '--detach', parent]); git(['-C', repo, 'commit', '--allow-empty', '-m', 'diverged']); git(['-C', repo, 'branch', `wc/${c}`, 'HEAD']);
    await assert.rejects(create(c, tip), /already exists and differs/);
    const d = '444444444444'; push(d); await assert.rejects(create(d, 'f'.repeat(40)), /not on the remote branch/);
    const e = '555555555555'; push(e); await fs.mkdir(path.join(env.state, 'worktrees', 'project', 'wc', e), { recursive: true }); await assert.rejects(create(e, tip), /unexpected state/);
    const wrong = '777777777777'; push(wrong); const wrongPath = path.join(env.state, 'worktrees', 'project', 'wc', wrong);
    git(['-C', repo, 'worktree', 'add', '-b', 'wrong-branch', wrongPath, parent]);
    await assert.rejects(create(wrong, tip), /unexpected state/);
    const namedId = '888888888888', named = `wc/readable/${namedId}`;
    git(['-C', repo, 'push', 'origin', `${tip}:refs/heads/${named}`]);
    const namedInput = { role: 'lead', thread_id: namedId, project_dir: repo, project: 'project', branch: named, from_remote_branch: { sha: tip } };
    const namedResult = await env.instance.createWorktree(namedInput, 'named-lead');
    assert.equal(namedResult.worktree, path.join(env.state, 'worktrees', 'project', 'wc', namedId));
    assert.equal(git(['-C', namedResult.worktree, 'branch', '--show-current']).stdout.trim(), named);
    assert.equal((await env.instance.createWorktree(namedInput, 'named-lead')).worktree, namedResult.worktree);
    await assert.rejects(env.instance.createWorktree({ ...namedInput, thread_id: '999999999999' }, 'foreign'), /invalid remote branch checkout/);
    const f = '666666666666'; push(f); const session = await start(env, { thread_id: f, token: 'remote-token', project_dir: repo, project: 'project', serviceWorktree: true, from_remote_branch: { sha: tip } });
    assert.equal(session.created_worktree, true); const archived = await api(env, 'POST', '/v1/archive', { thread_id: f }, hubHeader); assert.ok(archived.body.removed.includes(session.worktree), JSON.stringify(archived.body));
  } finally { await env.close(); }
});

test('inspect accepts the thread checkout after archive and falls back to the local ref or supplied head', async () => {
  const root = await temp(); const env = await service(root, { realGit: true }); try {
    const id = '012345abcdef'; const { repo, worktree } = await startedWorktree(env, root, id); const branch = `wc/${id}`;
    const fallback = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    git(['-C', worktree, 'commit', '--allow-empty', '-m', 'thread update']);
    const head = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    git(['-C', worktree, 'push', 'origin', `${head}:refs/heads/${branch}`]);
    const archived = await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader);
    assert.equal(archived.status, 200, JSON.stringify(archived.body)); assert.ok(archived.body.removed.includes(worktree), JSON.stringify(archived.body));
    const inspect = () => api(env, 'POST', '/v1/handoff', { action: 'inspect', thread_id: id, project: repo, worktree, branch, head, slug: 'sample', fallback_head: fallback }, hubHeader);
    let response = await inspect(); assert.equal(response.status, 200, JSON.stringify(response.body)); assert.equal(response.body.worktree_exists, false, JSON.stringify(response.body)); assert.equal(response.body.local_head, head, JSON.stringify(response.body));
    await fs.mkdir(worktree, { recursive: true });
    response = await inspect(); assert.equal(response.status, 200, JSON.stringify(response.body)); assert.equal(response.body.worktree_exists, false, JSON.stringify(response.body));
    git(['-C', repo, 'branch', '-D', branch]); response = await inspect(); assert.equal(response.status, 200, JSON.stringify(response.body)); assert.equal(response.body.local_head, fallback, JSON.stringify(response.body));
    const bad = await api(env, 'POST', '/v1/handoff', { action: 'status', thread_id: id, project: repo, worktree, slug: 'sample' }, hubHeader); assert.equal(bad.status, 422, JSON.stringify(bad.body));
  } finally { await env.close(); }
});

test('archive saves the in-progress marker before stopping and clears it on failure', async () => {
  const root = await temp(); const env = await service(root); try {
    const id = '012345abcdef'; await start(env, { thread_id: id });
    let observed = null;
    env.instance.stop = async () => { observed = JSON.parse(await fs.readFile(path.join(env.state, 'archive-markers.json'), 'utf8')); throw new Error('forced stop failure'); };
    const response = await api(env, 'POST', '/v1/archive', { thread_id: id }, hubHeader);
    assert.equal(response.status, 500, JSON.stringify(response.body)); assert.match(response.body.error, /forced stop failure/);
    assert.ok(observed.archiving.includes(id), JSON.stringify(observed));
    const markers = JSON.parse(await fs.readFile(path.join(env.state, 'archive-markers.json'), 'utf8'));
    assert.equal(markers.archiving.includes(id), false, JSON.stringify(markers)); assert.equal(env.instance.archivingThreads.has(id), false);
  } finally { await env.close(); }
});

test('agents cannot set approval warnings', async () => {
  const env = await service(await temp());
  try {
    await start(env);
    await start(env, { role: 'worker', thread_id: 'w', token: 'worker-token' });
    env.instance.platform = 'darwin';
    const headers = agentHeader('alpha');
    await api(env, 'POST', '/v1/agent/cards', { kind: 'approval', warnings: ['forged'] }, headers);
    await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', warnings: ['forged'] }, headers);
    await api(env, 'POST', '/v1/agent/cards', { kind: 'approval', warnings: ['forged'] }, agentHeader('worker-token'));
    const files = (await fs.readdir(path.join(env.state, 'spool', 'cards'))).sort();
    const cards = await Promise.all(files.map(file => fs.readFile(path.join(env.state, 'spool', 'cards', file), 'utf8').then(JSON.parse)));
    assert.equal(cards.length, 3);
    assert.equal(cards.filter(c => !('warnings' in c)).length, 3);
  } finally { await env.close(); }
});

test('idle and unfinished transcript copies avoid kept reads and registry writes; failed saves retry', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'idle.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source);
    const readFile = fs.readFile; const persist = env.instance.persistSessions; let writes = 0;
    fs.readFile = async (file, ...args) => { if (file === session.transcript_path) throw new Error('kept read'); return readFile(file, ...args); };
    env.instance.persistSessions = async () => { writes++; return persist.call(env.instance); };
    try {
      await env.instance.copyTranscript(session, source); await fs.appendFile(source, '{"two":'); await env.instance.copyTranscript(session, source); assert.equal(writes, 0);
      await fs.appendFile(source, '2}\n');
    } finally { fs.readFile = readFile; }
    env.instance.persistSessions = async () => { writes++; throw new Error('save failed'); };
    await assert.rejects(env.instance.copyTranscript(session, source), /save failed/); assert.equal(session.transcript_unsaved, true);
    await persist.call(env.instance); assert.equal(JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'))[session.name].transcript_unsaved, undefined);
    env.instance.persistSessions = async () => { writes++; return persist.call(env.instance); };
    await env.instance.copyTranscript(session, source); assert.equal(session.transcript_unsaved, undefined); assert.equal(writes, 2);
  } finally { await env.close(); }
});

test('copier cuts a crash fragment before replaying a complete source row', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'crash.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source);
    await fs.appendFile(session.transcript_path, '{"two":'); await fs.appendFile(source, '{"two":2}\n');
    await env.instance.copyTranscript(session, source); assert.equal(await fs.readFile(session.transcript_path, 'utf8'), '{"one":1}\n{"two":2}\n');
  } finally { await env.close(); }
});

test('busy transcript copies reuse in-memory hashes and drop them when idle or stopped', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'busy-hashes.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source);
    const readFile = fs.readFile; let keptReads = 0;
    fs.readFile = async (file, ...args) => { if (file === session.transcript_path) keptReads++; return readFile(file, ...args); };
    try {
      await fs.appendFile(source, '{"two":2}\n'); await env.instance.copyTranscript(session, source);
      await fs.appendFile(source, '{"three":3}\n{"three":3}\n'); await env.instance.copyTranscript(session, source);
      assert.equal(keptReads, 0);
      assert.equal(await readFile(session.transcript_path, 'utf8'), '{"one":1}\n{"two":2}\n{"three":3}\n');
      const appendFile = fs.appendFile; fs.appendFile = async (file, ...args) => { if (file === session.transcript_path) { await appendFile(file, '{"fo'); throw new Error('disk full'); } return appendFile(file, ...args); };
      await fs.appendFile(source, '{"four":4}\n');
      try { await assert.rejects(env.instance.copyTranscript(session, source), /disk full/); } finally { fs.appendFile = appendFile; }
      assert.equal(env.instance.copyHashes.has(session.name), false);
      session.transcript_source.offset = 0; await env.instance.copyTranscript(session, source);
      assert.equal(keptReads, 1);
      assert.equal(await readFile(session.transcript_path, 'utf8'), '{"one":1}\n{"two":2}\n{"three":3}\n{"four":4}\n');
      env.instance.copyHashes.get(session.name).used -= 11 * 60_000;
      await env.instance.copyTranscript(session, source);
      assert.equal(env.instance.copyHashes.has(session.name), false);
      await fs.appendFile(source, '{"five":5}\n'); await env.instance.copyTranscript(session, source);
      assert.equal(env.instance.copyHashes.has(session.name), true);
      await env.instance.stop(session.name);
      assert.equal(env.instance.copyHashes.has(session.name), false);
    } finally { fs.readFile = readFile; }
  } finally { await env.close(); }
});

test('idle hash timer sweeps without a copy and is cleared on close', async () => {
  const env = await service(await temp());
  const timer = env.instance.copyHashesTimer;
  const clear = global.clearInterval; const cleared = [];
  try {
    assert.ok(timer);
    env.instance.copyHashes = new Map([
      ['old', { used: Date.now() - 11 * 60_000 }],
      ['fresh', { used: Date.now() }],
    ]);
    timer._onTimeout();
    assert.equal(env.instance.copyHashes.has('old'), false);
    assert.equal(env.instance.copyHashes.has('fresh'), true);
  } finally {
    global.clearInterval = value => { cleared.push(value); return clear(value); };
    try { await env.close(); } finally { global.clearInterval = clear; }
  }
  assert.ok(cleared.includes(timer));
});

test('transcript stamps avoid all content reads on a match and detect replacement', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'stamp.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source); session.source_transcript = source;
    const route = `/v1/sessions/${session.name}/transcript`; const first = (await api(env, 'GET', route, undefined, hubHeader)).body;
    assert.equal(first.data, '{"one":1}\n'); assert.equal(first.end, Buffer.byteLength(first.data));
    const readFile = fs.readFile; const open = fs.open;
    fs.readFile = async (file, ...args) => { if (file === session.transcript_path) throw new Error('kept readFile'); return readFile(file, ...args); };
    fs.open = async (file, ...args) => { const handle = await open(file, ...args); if (file === session.transcript_path) handle.read = async () => { throw new Error('kept handle read'); }; return handle; };
    try {
      const match = (await api(env, 'GET', `${route}?known=${encodeURIComponent(`${first.gen}:${first.end}`)}`, undefined, hubHeader)).body;
      assert.deepEqual(match, { unchanged: true, gen: first.gen, end: first.end });
    } finally { fs.readFile = readFile; fs.open = open; }
    for (const known of ['bad', `${first.gen}:999`, `stale:${first.end}`]) {
      const result = (await api(env, 'GET', `${route}?known=${encodeURIComponent(known)}`, undefined, hubHeader)).body;
      assert.equal(result.data, first.data); assert.equal(result.gen, first.gen); assert.equal(result.end, first.end);
    }
    const sliced = (await api(env, 'GET', `${route}?offset=2`, undefined, hubHeader)).body; assert.equal(sliced.data, first.data.slice(2));
    await fs.rename(session.transcript_path, `${session.transcript_path}.old`); await write(session.transcript_path, first.data);
    const replaced = (await api(env, 'GET', `${route}?known=${encodeURIComponent(`${first.gen}:${first.end}`)}`, undefined, hubHeader)).body;
    assert.equal(replaced.data, first.data); assert.notEqual(replaced.gen, first.gen);
    delete env.instance.sessions[session.name];
    const archived = (await api(env, 'GET', `${route}?known=${encodeURIComponent(`${replaced.gen}:${replaced.end}`)}`, undefined, hubHeader)).body;
    assert.deepEqual(archived, { unchanged: true, gen: replaced.gen, end: replaced.end });
  } finally { await env.close(); }
});

test('Kimi usage route protects credentials and reports usage failures', async () => {
  const root = await temp();
  await withEnv({ HOME: root, KIMI_CODE_HOME: path.join(root, 'kimi-home') }, async () => {
    const env = await service(root), requests = [], token = 'dummy-route-token';
    let status = 200, payload = JSON.stringify({ usages: { limit_7d: { used_ratio: '1', reset_time: '2030-01-01T00:00:00Z' }, limit_5h: { used_ratio: 0.2, reset_time: '2030-01-02T00:00:00Z' } } });
    const server = http.createServer((req, res) => { requests.push({ method: req.method, path: req.url, headers: req.headers }); res.writeHead(status, status === 302 ? { location: '/redirected' } : {}); res.end(payload); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    env.instance.options.kimiUsageUrl = `http://127.0.0.1:${server.address().port}/coding/v1/usages`;
    const config = path.join(root, 'kimi-home/config.toml'), credential = path.join(root, 'kimi-home/credentials/dummy.json');
    const setConfig = host => write(config, `[providers."managed:kimi-code".oauth]\nkey = "oauth/dummy"\noauth_host = "${host}"\n`);
    const setCredential = expires_at => write(credential, JSON.stringify({ access_token: token, expires_at }));
    const request = () => api(env, 'POST', '/v1/usage', { account: 'default-kimi', cli: 'kimi', dir: null }, hubHeader);
    try {
      await setConfig('https://auth.kimi.ai'); await setCredential(Date.now() / 1000 + 600);
      let result = await request(); assert.equal(result.status, 200); assert.equal(result.body.reading.week.used, 100); assert.equal(result.body.reading.five_hour.used, 20); assert.ok(result.body.reading.limited_until);
      assert.equal(requests[0].method, 'GET'); assert.equal(requests[0].path, '/coding/v1/usages'); assert.equal(requests[0].headers.authorization, `Bearer ${token}`);
      await setCredential(Date.now() / 1000 - 1); let count = requests.length; result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count);
      await setCredential(Date.now() / 1000 + 600); await setConfig('https://auth.kimi.cn'); result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count);
      await write(config, ''); result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count);
      await setConfig('https://auth.kimi.ai'); status = 401; payload = token; result = await request(); assert.equal(result.status, 502); assert.equal(result.body.error, 'Kimi usage request failed (HTTP 401)'); assert.ok(!JSON.stringify(result).includes(token));
      status = 200; payload = 'dummy-secret-not-json'; result = await request(); assert.equal(result.status, 502); assert.equal(result.body.error, 'invalid usage response'); assert.ok(!JSON.stringify(result).includes(payload));
      status = 302; count = requests.length; result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count + 1);
      assert.equal((await api(env, 'POST', '/v1/usage', { account: 'default-kimi', cli: 'agy', dir: null }, hubHeader)).status, 400);
    } finally { await closeHttpServer(server); await env.close(); }
  });
});

test('spooled receipt id becomes the drained hub card id', async () => {
  const { acceptCard } = require('../../viewer/app/cards');
  const thread = { id: 't', sessions: [{ name: 'wc-t-lead', role: 'lead' }], cards: [], queues: {}, pinned: {} };
  const hub = { updateThread: async (_, fn) => fn(thread), session: (t, name) => t.sessions.find(s => s.name === name) };
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', async () => {
      try {
        const result = req.url.endsWith('/cards') ? await acceptCard(hub, JSON.parse(body)) : { ok: true };
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(result));
      } catch (error) { res.writeHead(500); res.end(JSON.stringify({ error: error.message })); }
    });
  });
  const env = await service(await temp());
  try {
    await start(env);
    const result = await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'one', text: 'one' }] }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(result.body.spooled, true);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    env.instance.config.hub_url = `http://127.0.0.1:${server.address().port}`;
    await env.instance.drainSpool('cards');
    assert.equal(thread.cards.length, 1);
    assert.equal(thread.cards[0].id, result.body.id);
  } finally { await env.close(); await closeHttpServer(server); }
});
test('project setup routes require hub authorization and object bodies', async () => {
  const root = await temp(); const env = await service(root);
  try {
    const endpoints = ['/v1/projects/check-duplicate', '/v1/projects/clone', '/v1/projects/init'];
    for (const endpoint of endpoints) {
      for (const headers of [{}, { 'x-wheelchair-session-token': 'alpha' }]) {
        assert.equal((await api(env, 'POST', endpoint, {}, headers)).status, 401);
      }
      for (const body of [null, [], 'text', 1]) {
        assert.equal((await api(env, 'POST', endpoint, body, hubHeader)).status, 400);
      }
    }
    for (const headers of [{}, { 'x-wheelchair-session-token': 'alpha' }]) {
      assert.equal((await api(env, 'GET', '/v1/projects/browse', undefined, headers)).status, 401);
    }
    const query = value => `/v1/projects/browse?${new URLSearchParams(value)}`;
    assert.equal((await api(env, 'GET', query({ root: path.join(root, 'missing') }), undefined, hubHeader)).status, 400);
    const repo = path.join(root, 'repo'); await fs.mkdir(path.join(repo, '.git'), { recursive: true });
    const outside = await temp(); await fs.symlink(outside, path.join(root, 'outside'));
    const listing = await api(env, 'GET', query({ root }), undefined, hubHeader);
    assert.equal(listing.status, 200); assert.equal(listing.body.parent, null);
    assert.equal(listing.body.dirs.find(d => d.name === 'repo').is_git, true);
    assert.equal(listing.body.dirs.some(d => d.name === 'outside'), false);
    const subdir = await api(env, 'GET', query({ root, path: repo }), undefined, hubHeader);
    assert.equal(subdir.body.parent, root);
    assert.equal((await api(env, 'GET', query({ root, path: outside }), undefined, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', endpoints[0], { path: root }, hubHeader)).status, 400);
  } finally { await env.close(); }
});

test('project setup HTTP routes run git and handle collisions and failures', async () => {
  const root = await temp(); const env = await service(root, { ownBin: true });
  const git = `#!/bin/sh
printf 'git %s\n' "$*" >> "$FAKE_LOG"
case "$*" in
  clone*) mkdir -p "$3/.git"; [ "\${PROJECT_FAIL:-}" != clone ] || { echo auth-failed >&2; exit 1; } ;;
  *'remote get-url origin'*) echo https://github.com/user/repo.git ;;
  *'init -b main'*) mkdir -p "$2/.git"; [ "\${PROJECT_FAIL:-}" != init ] || { echo init-failed >&2; exit 1; } ;;
  *'config user.name'*|*'config user.email'*) exit 1 ;;
  *'commit -m'*) [ "\${PROJECT_FAIL:-}" != commit ] || { echo commit-failed >&2; exit 1; } ;;
  *'push -u origin main'*) [ "\${PROJECT_FAIL:-}" != push ] || { echo push-failed >&2; exit 1; } ;;
esac
`;
  const gh = `#!/bin/sh
printf 'gh %s\n' "$*" >> "$FAKE_LOG"
case "$*" in
  'api user --jq .login') echo user ;;
  'config get git_protocol --host github.com') echo https ;;
  *isEmpty*) [ "\${PROJECT_FAIL:-}" != inaccessible ] || exit 1; [ "\${PROJECT_FAIL:-}" != empty ] || { echo '{"nameWithOwner":"user/repo","isEmpty":true}'; exit; }; echo '{"nameWithOwner":"user/repo","isEmpty":false,"defaultBranchRef":{"name":"main"}}' ;;
  'repo view '*) [ "\${PROJECT_FAIL:-}" != collision ] || exit 0; [ "\${PROJECT_FAIL:-}" != network ] || { echo network-failed >&2; exit 1; }; echo 404-not-found >&2; exit 1 ;;
  'repo create '*) [ "\${PROJECT_FAIL:-}" != create ] || { echo create-failed >&2; exit 1; } ;;
esac
`;
  const prior = process.env.PROJECT_FAIL;
  try {
    await write(path.join(env.fake.bin, 'git'), git, 0o755); await write(path.join(env.fake.bin, 'gh'), gh, 0o755);
    const post = (route, body) => api(env, 'POST', `/v1/projects/${route}`, body, hubHeader);
    assert.equal((await post('clone', { url: 'invalid', default_folder: root })).status, 400);
    for (const failure of ['inaccessible', 'empty']) { process.env.PROJECT_FAIL = failure; assert.equal((await post('clone', { url: 'user/repo', default_folder: root })).status, 400); }
    process.env.PROJECT_FAIL = 'clone'; const empty = path.join(root, 'empty'); await fs.mkdir(empty);
    assert.equal((await post('clone', { url: 'user/repo', folder: empty, default_folder: root })).status, 502); assert.deepEqual(await fs.readdir(empty), []);
    delete process.env.PROJECT_FAIL;
    assert.equal((await post('clone', { url: 'user/repo', default_folder: root })).status, 201);
    const duplicate = await post('check-duplicate', { path: path.join(root, 'repo'), default_folder: root, saved_paths: [] }); assert.equal(duplicate.body.duplicate, true);
    assert.equal((await post('clone', { url: 'user/repo', folder: 'other', default_folder: root })).body.duplicate, true);
    assert.equal((await post('init', { path: 'bad', default_folder: root, visibility: 'internal' })).status, 400);
    const occupied = path.join(root, 'occupied'); await fs.mkdir(occupied); await fs.writeFile(path.join(occupied, 'file'), 'x');
    assert.equal((await post('init', { path: occupied })).status, 409);
    for (const [failure, status] of [['collision', 409], ['network', 502], ['init', 502], ['commit', 502], ['create', 502]]) {
      process.env.PROJECT_FAIL = failure; const dest = path.join(root, `new-${failure}`);
      assert.equal((await post('init', { path: dest })).status, status);
      await assert.rejects(fs.stat(dest), { code: 'ENOENT' });
    }
    process.env.PROJECT_FAIL = 'push'; const pushDest = path.join(root, 'push-fail');
    const pushed = await post('init', { path: pushDest, visibility: 'public' }); assert.equal(pushed.status, 502); assert.match(pushed.body.error, /https:\/\/github.com\/user\/push-fail/); assert.match(pushed.body.error, /push-fail/); assert.ok((await fs.stat(path.join(pushDest, '.git'))).isDirectory());
    delete process.env.PROJECT_FAIL;
    const created = await post('init', { path: path.join(root, 'success') }); assert.equal(created.status, 201);
    const commands = await log(env); assert.match(commands, /git clone https:\/\/github.com\/user\/repo.git/); assert.doesNotMatch(commands, /gh repo clone/); assert.match(commands, /commit.gpgsign=false/); assert.match(commands, /user.name=wheelchair/); assert.match(commands, /gh repo create user\/success --private/); assert.match(commands, /gh repo create user\/push-fail --public/);
  } finally { if (prior === undefined) delete process.env.PROJECT_FAIL; else process.env.PROJECT_FAIL = prior; await env.close(); }
});

test('researcher git and multi-repo Windows guards run before operations', async () => {
  const env = await service(await temp()); try {
    await start(env, { role: 'researcher', role_prompt: 'Research only.', token: 'research-token' });
    const headers = { 'x-wheelchair-session-token': 'research-token' };
    const before = await log(env);
    for (const operation of ['commit', 'fetch', 'pr', 'worktree-remove']) {
      const result = await api(env, 'POST', '/v1/agent/git', { operation, paths: ['a'], message: 'test' }, headers);
      assert.deepEqual(result, { status: 403, body: { error: 'researchers cannot run git write operations' } });
    }
    assert.equal(await log(env), before);
    env.instance.sessions['wc-t-researcher'].repos = { primary: { worktree: env.state } };
    const win = await api(env, 'POST', '/v1/agent/win', { op: 'info', args: [] }, headers);
    assert.deepEqual(win, { status: 422, body: { error: 'Windows bridge is not supported on multi-repo threads yet' } });
  } finally { await env.close(); }
});

test('Codex researcher receives project tools and follows codex_mode', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    for (const mode of ['sandboxed', 'unrestricted']) {
      const worktree = path.join(env.state, `research-${mode}`);
      await write(path.join(worktree, '.mcp.json'), JSON.stringify({ mcpServers: { local: { command: 'node' } } }));
      const session = await start(env, { cli: 'codex', role: 'researcher', thread_id: mode, token: mode, worktree, codex_mode: mode });
      const argv = argvOf(env, session.name);
      if (mode === 'sandboxed') assert.deepEqual(argv.slice(0, 5), ['codex', '-s', 'read-only', '-a', 'never']);
      else assert.deepEqual(argv.slice(0, 2), ['codex', '--dangerously-bypass-approvals-and-sandbox']);
      assert.ok(argv.includes('mcp_servers.project_local.command=<redacted>'));
      assert.equal(env.instance.sessions[session.name].codex_mode, mode);
    }
  } finally { await env.close(); }
});

test('submit route replays mid-turn sequence and preserves normal responses', async () => {
  const root = await temp(); const service = new MachineService({ stateDir: root, pasteSettleMs: 0 });
  const session = { name: 'wc-test', cli: 'claude', status: 'ready', turn_end_seq: 4 }; service.sessions[session.name] = session;
  let fakePane = 'auto mode on\n❯ \n'; service.pane = () => fakePane;
  service.tmux = args => { if (args[0] === 'paste-buffer') fakePane = 'auto mode on\n❯ x\n'; if (args[0] === 'send-keys') fakePane = 'auto mode on\n❯ \n'; return { ok: true }; }; service.persistSessions = async () => {};
  const secret = path.join(root, 'secret'); await fs.writeFile(secret, 'correct-secret'); service.config.secret_file = secret;
  const server = http.createServer((req, res) => service.handle(req, res)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const post = async body => (await fetch(`http://127.0.0.1:${server.address().port}/v1/sessions/wc-test/submit`, { method: 'POST', headers: { ...hubHeader, 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    assert.deepEqual(await post({ text: 'x', submit_id: 'mid', mid_turn: true }), { ok: true, turn_end_seq: 4 });
    session.turn_end_seq = 5;
    assert.deepEqual(await post({ text: 'x', submit_id: 'mid', mid_turn: true }), { ok: true, duplicate: true, turn_end_seq: 4 });
    assert.deepEqual(await post({ text: 'x', submit_id: 'normal' }), { ok: true });
    assert.deepEqual(await post({ text: 'x', submit_id: 'normal' }), { ok: true, duplicate: true });
  } finally { await closeHttpServer(server); }
});
test('turn hooks reserve sequences before asynchronous preparation and persist them', async () => {
  const root = await temp(); const service = new MachineService({ stateDir: root, pasteSettleMs: 0 });
  const session = { name: 'wc-test', cli: 'claude', status: 'ready', thread_id: 't' }; service.sessions[session.name] = session;
  let release; const wait = new Promise(resolve => { release = resolve; }); service.copyTranscript = async () => wait;
  const events = []; service.emitEvent = async event => events.push(event);
  let fakePane = 'auto mode on\n❯ \n'; service.pane = () => fakePane;
  service.tmux = args => { if (args[0] === 'paste-buffer') fakePane = 'auto mode on\n❯ x\n'; return { ok: true }; };
  const pending = service.hook(session.name, { type: 'turn-ended', transcript_path: '/transcript' });
  assert.equal(session.turn_end_seq, 1);
  assert.deepEqual(await service.submit(session.name, 'x', { midTurn: true }), { ok: true, turn_end_seq: 1 });
  release(); await pending;
  for (const type of ['turn-failed', 'limit-hit']) await service.hook(session.name, { type });
  assert.deepEqual(events.map(e => [e.type, e.turn_end_seq]), [['turn-ended', 1], ['turn-failed', 2], ['limit-hit', 3]]);
  assert.equal(JSON.parse(await fs.readFile(service.sessionsPath, 'utf8'))[session.name].turn_end_seq, 3);
});

test('verifier prompt renders scratch, comparison clone and isolated server guidance', async () => {
  const env = await service(await temp());
  try {
    await start(env, { role: 'verifier' });
    const prompt = await fs.readFile(path.join(env.state, 'prompts', 'wc-t-verifier.md'), 'utf8');
    assert.ok(prompt.includes('${TMPDIR:-/tmp}/wc-scratch-'));
    assert.match(prompt, /git clone --quiet/);
    assert.match(prompt, /--cache-root/);
    assert.match(prompt, /--state-dir/);
  } finally { await env.close(); }
});

test('direct hook receipt is captured after authentication and before body buffering with authoritative allowlist', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url }, serviceOptions: { traceLogger } });
  try {
    await start(env, { role: 'lead', cli: 'claude', token: 'alpha' });

    // Unauthenticated request must emit no receipt.
    const unauth = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', hook_timing: { trace_id: '11111111-2222-4333-8444-555555555555' } }, { 'x-wheelchair-session-token': 'wrong' });
    assert.equal(unauth.status, 401);
    await traceLogger.flush();
    assert.equal(lines.length, 0);

    // Send authenticated headers first, delay body by 250ms.
    const url = new URL(`${env.base}/v1/agent/hooks`);
    let beforeBodyMs;
    const response = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-wheelchair-session-token': 'alpha',
        },
      }, res => {
        let body = '';
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
      });
      req.on('error', reject);
      req.flushHeaders();
      setTimeout(() => {
        beforeBodyMs = Date.now();
        req.end(JSON.stringify({
          type: 'turn-ended',
          hook_timing: {
            trace_id: '11111111-2222-4333-8444-555555555555',
            bridge_started_at: '2026-12-06T01:00:00.000Z',
            machine_received_at: '1999-01-01T00:00:00.000Z',
            receipt_source: 'raw-spool',
            provider: 'spoofed',
            provider_event: 'Stop',
            provider_session_id: '11111111-2222-4333-8444-555555555501',
            prompt: 'secret-prompt',
          },
        }));
      }, 250);
    });
    assert.equal(response.status, 202);
    assert.equal(response.body.ok, true);
    await traceLogger.flush();

    assert.equal(lines.length, 1);
    assert.ok(lines[0].startsWith('hook_timing receipt '));
    const logged = JSON.parse(lines[0].slice('hook_timing receipt '.length));
    assert.equal(logged.stage, 'receipt');
    assert.equal(logged.session, 'wc-t-lead');
    assert.equal(logged.trace_id, '11111111-2222-4333-8444-555555555555');
    assert.equal(logged.provider, 'claude');
    assert.equal(logged.receipt_source, 'direct');
    assert.equal(logged.provider_session_id, '11111111-2222-4333-8444-555555555501');
    assert.equal(logged.prompt, undefined);
    assert.ok(Date.parse(logged.machine_received_at) < beforeBodyMs, 'machine_received_at must be captured before body arrived');

    const forwarded = hub.calls.map(c => JSON.parse(c.body)).find(e => e.type === 'turn-ended');
    assert.ok(forwarded?.hook_timing);
    assert.equal(forwarded.hook_timing.receipt_source, 'direct');
    assert.equal(forwarded.hook_timing.provider, 'claude');
    assert.equal(forwarded.hook_timing.machine_received_at, logged.machine_received_at);
    assert.equal(forwarded.hook_timing.prompt, undefined);
  } finally {
    await env.close();
    await hub.close();
  }
});

test('switching session still emits receipt for validated incoming eligible hook', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const svc = new MachineService({ win: noWsl, stateDir: root, traceLogger });
  svc.sessions['wc-switch-lead'] = { name: 'wc-switch-lead', cli: 'claude', thread_id: 't', status: 'switching' };
  const result = await svc.hook('wc-switch-lead', {
    type: 'turn-ended',
    hook_timing: {
      trace_id: '99999999-aaaa-4bbb-8ccc-dddddddddddd',
      bridge_started_at: '2026-12-06T02:00:00.000Z',
      provider_event: 'Stop',
    },
  }, { receivedAt: '2026-12-06T02:00:01.000Z', receiptSource: 'direct' });
  assert.deepEqual(result, { ignored: true });
  await traceLogger.flush();
  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0].slice('hook_timing receipt '.length));
  assert.equal(parsed.session, 'wc-switch-lead');
  assert.equal(parsed.trace_id, '99999999-aaaa-4bbb-8ccc-dddddddddddd');
  assert.equal(parsed.receipt_source, 'direct');
});

test('raw offline receipt shares trace_id with lost live post under different delivery_ids', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const hub = await hubServer();
  const svc = new MachineService({ win: noWsl, stateDir: root, traceLogger });
  svc.config.hub_url = hub.url;
  svc.secret = async () => 'secret';
  const session = { name: 'wc-x-lead', cli: 'claude', thread_id: 't' };
  svc.sessions[session.name] = session;

  const traceId = '22222222-3333-4444-8555-666666666666';
  const bridgeStartedAt = '2026-12-06T01:30:00.000Z';
  try {
    // 1. Live delivery succeeds on machine (e.g. response lost to bridge) -> delivery_id #1, receipt_source: 'direct'.
    await svc.hook(session.name, {
      type: 'turn-ended',
      hook_timing: {
        trace_id: traceId,
        bridge_started_at: bridgeStartedAt,
        provider: 'claude',
        provider_event: 'Stop',
        provider_session_id: '11111111-2222-4333-8444-555555555502',
      },
    }, { receivedAt: '2026-12-06T01:30:01.000Z', receiptSource: 'direct' });

    // 2. Bridge falls back to raw spool with its own filename UUID and the same trace_id.
    const rawDeliveryId = '33333333-4444-4555-8666-777777777777';
    const rawFile = path.join(root, 'spool', 'events', `000000000000001-${rawDeliveryId}.json`);
    await write(rawFile, JSON.stringify({
      type: 'turn-ended',
      session: session.name,
      hook_timing: {
        trace_id: traceId,
        bridge_started_at: bridgeStartedAt,
        provider: 'claude',
        provider_event: 'Stop',
        provider_session_id: '11111111-2222-4333-8444-555555555502',
      },
    }) + '\n');

    await svc.drainSpool('events');
    await traceLogger.flush();

    const hubEvents = hub.calls.map(c => JSON.parse(c.body));
    assert.equal(hubEvents.length, 2);
    assert.equal(hubEvents[0].hook_timing.trace_id, traceId);
    assert.equal(hubEvents[1].hook_timing.trace_id, traceId);
    assert.notEqual(hubEvents[0].delivery_id, hubEvents[1].delivery_id);
    assert.equal(hubEvents[1].delivery_id, rawDeliveryId);
    assert.equal(hubEvents[0].hook_timing.receipt_source, 'direct');
    assert.equal(hubEvents[1].hook_timing.receipt_source, 'raw-spool');

    assert.equal(lines.length, 2);
    const r0 = JSON.parse(lines[0].slice('hook_timing receipt '.length));
    const r1 = JSON.parse(lines[1].slice('hook_timing receipt '.length));
    assert.equal(r0.receipt_source, 'direct');
    assert.equal(r0.delivery_id, undefined);
    assert.equal(r1.receipt_source, 'raw-spool');
    assert.equal(r1.delivery_id, rawDeliveryId);
  } finally {
    await hub.close();
  }
});

test('machine startup raw replay records raw-spool receipt once and skips already-prepared entries', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const state = path.join(root, 'state');
  const rawId = '44444444-5555-4666-8777-888888888888';
  const prepId = '55555555-6666-4777-8888-999999999999';
  const traceRaw = '66666666-7777-4888-8999-000000000000';
  const tracePrep = '77777777-8888-4999-8000-111111111111';

  await write(path.join(state, 'sessions.json'), JSON.stringify({
    'wc-startup-lead': { name: 'wc-startup-lead', cli: 'claude', thread_id: 't-start', status: 'ready' },
  }));
  // Raw unprepared spool entry
  await write(path.join(state, 'spool', 'events', `000000000000001-${rawId}.json`), JSON.stringify({
    type: 'turn-failed',
    error: 'boom',
    session: 'wc-startup-lead',
    hook_timing: {
      trace_id: traceRaw,
      bridge_started_at: '2026-12-06T01:40:00.000Z',
      provider: 'claude',
      provider_event: 'StopFailure',
      provider_session_id: '11111111-2222-4333-8444-555555555503',
    },
  }) + '\n');
  // Already-prepared spool entry
  await write(path.join(state, 'spool', 'events', `000000000000002-${prepId}.json`), JSON.stringify({
    type: 'turn-ended',
    session: 'wc-startup-lead',
    thread_id: 't-start',
    delivery_id: prepId,
    prepared: true,
    hook_timing: {
      trace_id: tracePrep,
      bridge_started_at: '2026-12-06T01:39:00.000Z',
      machine_received_at: '2026-12-06T01:39:01.000Z',
      receipt_source: 'direct',
      provider: 'claude',
      provider_event: 'Stop',
    },
  }) + '\n');

  const svc = new MachineService({ win: noWsl, stateDir: state, traceLogger });
  await svc.init();
  await traceLogger.flush();

  // Only the raw entry gets a receipt; prepared entry gets no new receipt.
  assert.equal(lines.length, 1);
  const rec = JSON.parse(lines[0].slice('hook_timing receipt '.length));
  assert.equal(rec.trace_id, traceRaw);
  assert.equal(rec.delivery_id, rawId);
  assert.equal(rec.receipt_source, 'raw-spool');

  const preparedRaw = JSON.parse(await fs.readFile(path.join(state, 'spool', 'events', `000000000000001-${rawId}.json`), 'utf8'));
  assert.equal(preparedRaw.prepared, true);
  assert.equal(preparedRaw.delivery_id, rawId);
  assert.equal(preparedRaw.hook_timing.trace_id, traceRaw);
  assert.equal(preparedRaw.hook_timing.receipt_source, 'raw-spool');
  assert.ok(preparedRaw.hook_timing.machine_received_at);

  const untouchedPrep = JSON.parse(await fs.readFile(path.join(state, 'spool', 'events', `000000000000002-${prepId}.json`), 'utf8'));
  assert.equal(untouchedPrep.hook_timing.receipt_source, 'direct');
  assert.equal(untouchedPrep.hook_timing.machine_received_at, '2026-12-06T01:39:01.000Z');
});

test('async trace logger bounds queue under stalled sink, drops on error, and never blocks hook delivery', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const drops = [];
  let releaseWrite;
  let concurrent = 0;
  let maxConcurrent = 0;
  const stalledLogger = createAsyncTraceLogger({
    maxQueue: 2,
    onDrop: reason => drops.push(reason),
    write: () => new Promise(resolve => {
      concurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      releaseWrite = () => { concurrent -= 1; resolve(); };
    }),
  });

  const sample = i => ({
    session: 'wc-sink-test',
    hook_timing: {
      trace_id: `00000000-0000-4000-8000-00000000000${i}`,
      bridge_started_at: '2026-12-06T02:00:00.000Z',
      machine_received_at: '2026-12-06T02:00:01.000Z',
      receipt_source: 'direct',
      provider: 'claude',
      provider_event: 'Stop',
    },
  });

  // 1. Bounded queue + single in-flight write under stalled sink
  assert.equal(stalledLogger.log('receipt', sample(1)), true);
  await new Promise(resolve => setImmediate(resolve)); // starts write 1 (now in-flight)
  assert.equal(stalledLogger.stats().inFlight, true);
  assert.equal(stalledLogger.log('receipt', sample(2)), true);
  assert.equal(stalledLogger.log('receipt', sample(3)), true);
  assert.equal(stalledLogger.log('receipt', sample(4)), false); // queue full (maxQueue=2) -> dropped
  assert.deepEqual(drops, ['queue-full']);
  assert.equal(maxConcurrent, 1);

  // Release stalled writes one by one
  for (let i = 0; i < 3; i++) {
    if (releaseWrite) { const fn = releaseWrite; releaseWrite = null; fn(); }
    await new Promise(resolve => setImmediate(resolve));
  }
  await stalledLogger.flush();
  assert.equal(stalledLogger.stats().written, 3);
  assert.equal(stalledLogger.stats().dropped, 1);

  // 2. Failing sink does not throw or block /v1/agent/hooks delivery
  const failDrops = [];
  const failingLogger = createAsyncTraceLogger({
    onDrop: reason => failDrops.push(reason),
    write: async () => { throw new Error('sink down'); },
  });
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url }, serviceOptions: { traceLogger: failingLogger } });
  try {
    await start(env, { role: 'lead', cli: 'claude', token: 'alpha' });
    const res = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '88888888-9999-4000-8111-222222222222',
        bridge_started_at: '2026-12-06T02:00:00.000Z',
        provider_event: 'Stop',
      },
    }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(res.status, 202);
    assert.equal(res.body.ok, true);
    await failingLogger.flush();
    assert.deepEqual(failDrops, ['write-error']);
    assert.ok(hub.calls.some(c => JSON.parse(c.body).type === 'turn-ended'));
  } finally {
    await env.close();
    await hub.close();
  }
});

test('legacy, partial, mismatched, invalid-calendar, internal, and compact-ended hooks emit no fabricated timing', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url }, serviceOptions: { traceLogger } });
  try {
    await start(env, { role: 'lead', cli: 'claude', token: 'alpha' });
    const session = env.instance.sessions['wc-t-lead'];

    // 1. Old hook with no hook_timing (live POST) is processed and forwarded without timing.
    const legacyTranscript = path.join(root, 'legacy.jsonl');
    await write(legacyTranscript, '{"type":"assistant","message":{"content":[{"type":"text","text":"done"}]}}\n');
    const legacyLive = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', transcript_path: legacyTranscript }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(legacyLive.status, 202);
    assert.equal(legacyLive.body.ok, true);

    // 2. Old hook with no hook_timing (raw spool) is processed and forwarded without timing.
    const legacyRawId = '12121212-3434-4567-89ab-cccccccccccc';
    await write(path.join(env.state, 'spool', 'events', `000000000000001-${legacyRawId}.json`), JSON.stringify({
      type: 'turn-ended',
      session: session.name,
    }) + '\n');
    await env.instance.drainSpool('events');

    // 3. Partial metadata (missing trace_id, missing bridge_started_at, or missing provider_event)
    for (const partial of [
      { bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude', provider_event: 'Stop' },
      { trace_id: '11111111-2222-4333-8444-555555555511', provider: 'claude', provider_event: 'Stop' },
      { trace_id: '11111111-2222-4333-8444-555555555512', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude' },
    ]) {
      const res = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', hook_timing: partial }, { 'x-wheelchair-session-token': 'alpha' });
      assert.equal(res.status, 202);
      assert.equal(res.body.ok, true);
    }

    // 4. Mismatched native event-to-translated-type or wrong connector event
    for (const [type, timing] of [
      ['turn-failed', { trace_id: '11111111-2222-4333-8444-555555555513', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude', provider_event: 'Stop' }],
      ['turn-ended', { trace_id: '11111111-2222-4333-8444-555555555514', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude', provider_event: 'StopFailure' }],
      ['turn-ended', { trace_id: '11111111-2222-4333-8444-555555555515', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'codex', provider_event: 'agent-turn-complete' }],
    ]) {
      const res = await api(env, 'POST', '/v1/agent/hooks', { type, hook_timing: timing }, { 'x-wheelchair-session-token': 'alpha' });
      assert.equal(res.status, 202);
      assert.equal(res.body.ok, true);
    }

    // 5. Invalid calendar timestamp in bridge_started_at is excluded rather than normalized.
    const badCalendar = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '11111111-2222-4333-8444-555555555516',
        bridge_started_at: '2026-02-30T00:00:00.000Z',
        provider: 'claude',
        provider_event: 'Stop',
      },
    }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(badCalendar.status, 202);
    assert.equal(badCalendar.body.ok, true);

    // 6. Internal hook() call without ingress receipt context must never synthesize a direct receipt.
    await env.instance.hook(session.name, {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '11111111-2222-4333-8444-555555555517',
        bridge_started_at: '2026-12-06T02:00:00.000Z',
        provider: 'claude',
        provider_event: 'Stop',
      },
    });

    await traceLogger.flush();
    assert.equal(lines.length, 0, 'none of the legacy/partial/mismatched/invalid/internal calls may emit receipts');
    const forwarded = hub.calls
      .filter(c => c.path === '/api/machine/events')
      .map(c => JSON.parse(c.body))
      .filter(e => e.type === 'turn-ended' || e.type === 'turn-failed');
    assert.equal(forwarded.length, 10);
    for (const item of forwarded) {
      assert.equal(Object.hasOwn(item, 'hook_timing'), false, `unexpected hook_timing on ${item.type}`);
    }

    // 7. Legitimate turn-failed during ready compaction logs receipt before returning compact-ended without hook_timing.
    const claudeAdapter = require('../../connectors/claude/machine');
    const hadCompactReady = Object.hasOwn(claudeAdapter, 'compactReady');
    const origCompactReady = claudeAdapter.compactReady;
    const hadContextTokens = Object.hasOwn(claudeAdapter, 'contextTokens');
    const origContextTokens = claudeAdapter.contextTokens;
    claudeAdapter.compactReady = () => true;
    claudeAdapter.contextTokens = () => 123;
    try {
      session.compacting = { started_at: '2026-12-06T02:00:00.000Z' };
      const compactTrace = '11111111-2222-4333-8444-555555555518';
      const compactRes = await api(env, 'POST', '/v1/agent/hooks', {
        type: 'turn-failed',
        error: 'compaction aborted',
        hook_timing: {
          trace_id: compactTrace,
          bridge_started_at: '2026-12-06T02:00:00.000Z',
          provider: 'claude',
          provider_event: 'StopFailure',
        },
      }, { 'x-wheelchair-session-token': 'alpha' });
      assert.equal(compactRes.status, 202);
      assert.equal(compactRes.body.ok, true);
      await traceLogger.flush();
      assert.equal(lines.length, 1);
      const receipt = JSON.parse(lines[0].slice('hook_timing receipt '.length));
      assert.equal(receipt.trace_id, compactTrace);
      assert.equal(receipt.provider_event, 'StopFailure');
      const compactEvent = hub.calls.map(c => JSON.parse(c.body)).find(e => e.type === 'compact-ended');
      assert.ok(compactEvent);
      assert.equal(Object.hasOwn(compactEvent, 'hook_timing'), false);
    } finally {
      if (hadCompactReady) claudeAdapter.compactReady = origCompactReady; else delete claudeAdapter.compactReady;
      if (hadContextTokens) claudeAdapter.contextTokens = origContextTokens; else delete claudeAdapter.contextTokens;
    }
  } finally {
    await env.close();
    await hub.close();
  }

  // 8. Synchronous traceLogger.log() throw must never break hook processing or forwarding.
  const throwingRoot = await temp();
  const throwingHub = await hubServer();
  const throwingEnv = await service(throwingRoot, {
    config: { hub_url: throwingHub.url },
    serviceOptions: { traceLogger: { log() { throw new Error('logger failure'); } } },
  });
  try {
    await start(throwingEnv, { role: 'lead', cli: 'claude', token: 'alpha' });
    const res = await api(throwingEnv, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '11111111-2222-4333-8444-555555555519',
        bridge_started_at: '2026-12-06T02:00:00.000Z',
        provider: 'claude',
        provider_event: 'Stop',
      },
    }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(res.status, 202);
    assert.equal(res.body.ok, true);
    assert.ok(throwingHub.calls.some(c => JSON.parse(c.body).type === 'turn-ended'));
  } finally {
    await throwingEnv.close();
    await throwingHub.close();
  }
});

test('status reports explicit login_observation, tool_observation and account_inventory without seeding', async t => {
  const root = await temp();
  const home = path.join(root, 'home');
  const bin = path.join(root, 'bin');
  await fs.mkdir(home, { recursive: true });
  await fs.mkdir(bin, { recursive: true });
  const priorHome = process.env.HOME;
  const priorPath = process.env.PATH;
  const priorClaude = process.env.CLAUDE_CONFIG_DIR;
  const priorCodex = process.env.CODEX_HOME;
  const priorKimi = process.env.KIMI_CODE_HOME;
  const priorPi = process.env.PI_CODING_AGENT_DIR;
  process.env.HOME = home;
  delete process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CODEX_HOME;
  delete process.env.KIMI_CODE_HOME;
  delete process.env.PI_CODING_AGENT_DIR;
  const writeExe = async (name, body) => write(path.join(bin, name), `#!/bin/sh\n${body}\n`, 0o755);
  await writeExe('sh', 'exec /bin/sh "$@"');
  await writeExe('tmux', 'exit 1');
  await writeExe('claude', 'if [ "$1" = "--version" ]; then if [ -n "${TEST_CLAUDE_VER:-}" ]; then printf "%s\\n" "$TEST_CLAUDE_VER"; else echo "2.1.337 (Claude Code)"; fi; exit 0; fi\nif [ "$1" = "auth" ]; then if [ -n "${TEST_CLAUDE_AUTH:-}" ]; then printf "%s\\n" "$TEST_CLAUDE_AUTH"; else echo \'{"loggedIn":true}\'; fi; exit "${TEST_CLAUDE_EXIT:-0}"; fi');
  await writeExe('codex', 'if [ "$1" = "--version" ]; then if [ -n "${TEST_CODEX_EMPTY_VER:-}" ]; then exit 0; fi; if [ -n "${TEST_CODEX_SIG_VER:-}" ]; then kill -TERM $$; fi; if [ -n "${TEST_CODEX_STDERR_VER:-}" ]; then echo "diagnostic stderr" >&2; exit 0; fi; if [ -n "${TEST_CODEX_BAD_VER:-}" ]; then echo fail >&2; exit 1; fi; if [ -n "${TEST_CODEX_VER:-}" ]; then printf "%s\\n" "$TEST_CODEX_VER"; else echo "codex-cli 0.172.0"; fi; exit 0; fi\nif [ "$1" = "login" ]; then if [ -n "${TEST_CODEX_SIG_LOGIN:-}" ]; then kill -TERM $$; fi; if [ -n "${TEST_CODEX_OUT:-}" ]; then printf "%s\\n" "$TEST_CODEX_OUT"; fi; if [ -n "${TEST_CODEX_STDERR:-}" ]; then printf "%s\\n" "$TEST_CODEX_STDERR" >&2; fi; exit "${TEST_CODEX_EXIT:-0}"; fi');
  await writeExe('agy', 'if [ "$1" = "--version" ]; then echo "1.5.25"; exit 0; fi\nif [ "$1" = "models" ]; then if [ -n "${TEST_AGY_SIG_LOGIN:-}" ]; then kill -TERM $$; fi; if [ -n "${TEST_AGY_OUT:-}" ]; then printf "%s\\n" "$TEST_AGY_OUT"; fi; if [ -n "${TEST_AGY_ERR:-}" ]; then printf "%s\\n" "$TEST_AGY_ERR" >&2; fi; exit "${TEST_AGY_EXIT:-0}"; fi');
  process.env.PATH = bin;
  const machine = new MachineService({ win: noWsl, stateDir: path.join(root, 'state') });
  try {
    // 1. Absent ~/.wheelchair/accounts root is complete with empty slots and never seeded by status.
    process.env.TEST_CODEX_OUT = 'Logged in using ChatGPT';
    process.env.TEST_AGY_OUT = 'Fetching available models...\ngemini-3.8-flash-high\tGemini 3.8 Flash (High)';
    let s = machine.status();
    assert.deepEqual(s.account_inventory, { complete: true, slots: [] });
    assert.equal(await fs.access(path.join(home, '.wheelchair', 'accounts')).then(() => true, () => false), false);
    assert.equal(s.claude.tool_observation, 'ready');
    assert.equal(s.codex.tool_observation, 'ready');
    assert.equal(s.agy.tool_observation, 'ready');
    assert.equal(s.kimi.tool_observation, 'missing');
    assert.equal(s.pi.tool_observation, 'missing');
    const byId = id => s.accounts.find(a => a.id === id);
    assert.equal(byId('default-claude').login_observation, 'signed_in');
    assert.equal(byId('default-gpt').login_observation, 'signed_in');
    assert.equal(byId('default-gemini').login_observation, 'signed_in');
    assert.equal('login_observation' in byId('default-kimi'), false);
    assert.equal(byId('default-kimi').logged_in, false);
    assert.equal(byId('default-openrouter').login_observation, 'signed_out');

    // Codex API key sign-in form.
    process.env.TEST_CODEX_OUT = 'Logged in using an API key';
    s = machine.status();
    assert.equal(byId('default-gpt').logged_in, true);
    assert.equal(byId('default-gpt').login_observation, 'signed_in');

    for (const line of ['API key configured - sk-...fake', 'Logged in using an API key - sk-...fake', 'Logged in using access token', 'Logged in using personal access token', 'Logged in using Amazon Bedrock API key', 'Logged in using Amazon Bedrock AWS access keys']) {
      delete process.env.TEST_CODEX_OUT;
      process.env.TEST_CODEX_STDERR = line;
      s = machine.status();
      assert.equal(byId('default-gpt').login_observation, 'signed_in');
      assert.equal(JSON.stringify(byId('default-gpt')).includes('sk-...fake'), false);
    }
    delete process.env.TEST_CODEX_STDERR;

    // 2. Provider-specific sign-out formats (exit 1 with JSON loggedIn:false, exact Not logged in, agy fixture).
    delete process.env.TEST_CODEX_OUT;
    delete process.env.TEST_AGY_OUT;
    process.env.TEST_CLAUDE_AUTH = '{"loggedIn":false}';
    process.env.TEST_CLAUDE_EXIT = '1';
    process.env.TEST_CODEX_STDERR = 'Not logged in';
    process.env.TEST_CODEX_EXIT = '1';
    process.env.TEST_AGY_ERR = 'Fetching available models...\nError: Please sign in to view available models. Launch the CLI without arguments to sign in.';
    process.env.TEST_AGY_EXIT = '1';
    s = machine.status();
    assert.equal(byId('default-claude').logged_in, false);
    assert.equal(byId('default-claude').login_observation, 'signed_out');
    assert.equal(byId('default-gpt').logged_in, false);
    assert.equal(byId('default-gpt').login_observation, 'signed_out');
    assert.equal(byId('default-gemini').logged_in, false);
    assert.equal(byId('default-gemini').login_observation, 'signed_out');

    // 3. Malformed/failed/signaled/empty/broad-substring probe and version outputs remain unknown (omitted), keeping legacy logged_in.
    process.env.TEST_CLAUDE_AUTH = 'not-json';
    process.env.TEST_CLAUDE_EXIT = '1';
    process.env.TEST_CODEX_STDERR = 'Error: Not logged in to proxy';
    process.env.TEST_CODEX_EXIT = '1';
    process.env.TEST_AGY_ERR = 'Error: Please sign in later';
    process.env.TEST_AGY_EXIT = '1';
    process.env.TEST_CODEX_BAD_VER = '1';
    process.env.TEST_CLAUDE_VER = 'not a version';
    s = machine.status();
    assert.equal('login_observation' in byId('default-claude'), false);
    assert.equal('login_observation' in byId('default-gpt'), false);
    assert.equal('login_observation' in byId('default-gemini'), false);
    assert.equal('tool_observation' in s.codex, false);
    assert.equal(s.claude.installed, true);
    assert.equal(s.claude.version, 'not a version');
    assert.equal('tool_observation' in s.claude, false);
    delete process.env.TEST_CODEX_BAD_VER;
    delete process.env.TEST_CLAUDE_VER;

    process.env.TEST_CODEX_EMPTY_VER = '1';
    process.env.TEST_CODEX_OUT = '';
    process.env.TEST_CODEX_STDERR = '';
    process.env.TEST_CODEX_EXIT = '0';
    process.env.TEST_AGY_OUT = '';
    process.env.TEST_AGY_ERR = '';
    process.env.TEST_AGY_EXIT = '0';
    s = machine.status();
    assert.equal('tool_observation' in s.codex, false);
    assert.equal(byId('default-gpt').logged_in, true);
    assert.equal('login_observation' in byId('default-gpt'), false);
    assert.equal(byId('default-gemini').logged_in, true);
    assert.equal('login_observation' in byId('default-gemini'), false);
    delete process.env.TEST_CODEX_EMPTY_VER;

    // Antigravity retains stdout-only logged_in when stderr has Please sign in, but omits login_observation.
    process.env.TEST_AGY_OUT = 'Fetching available models...\ngemini-3.8-flash-high\tGemini 3.8 Flash (High)';
    process.env.TEST_AGY_ERR = 'Please sign in';
    process.env.TEST_AGY_EXIT = '0';
    process.env.TEST_CODEX_STDERR_VER = '1';
    s = machine.status();
    assert.equal(byId('default-gemini').logged_in, true);
    assert.equal('login_observation' in byId('default-gemini'), false);
    assert.equal(s.codex.version, 'diagnostic stderr');
    assert.equal('tool_observation' in s.codex, false);
    delete process.env.TEST_CODEX_STDERR_VER;
    delete process.env.TEST_AGY_ERR;

    // Signaled version and login checks stay unknown.
    process.env.TEST_CODEX_SIG_VER = '1';
    process.env.TEST_CODEX_SIG_LOGIN = '1';
    process.env.TEST_AGY_SIG_LOGIN = '1';
    s = machine.status();
    assert.equal('tool_observation' in s.codex, false);
    assert.equal(byId('default-gpt').logged_in, false);
    assert.equal('login_observation' in byId('default-gpt'), false);
    assert.equal(byId('default-gemini').logged_in, false);
    assert.equal('login_observation' in byId('default-gemini'), false);
    delete process.env.TEST_CODEX_SIG_VER;
    delete process.env.TEST_CODEX_SIG_LOGIN;
    delete process.env.TEST_AGY_SIG_LOGIN;

    // Signaled or non-1 command -v exit does not claim missing.
    await writeExe('sh', 'exit 2');
    const nonOne = machine.cliStatus('claude', { logged_in: false });
    assert.deepEqual(nonOne, { installed: false, logged_in: false });
    await writeExe('sh', 'kill -TERM $$');
    const signaled = machine.cliStatus('claude', { logged_in: false });
    assert.deepEqual(signaled, { installed: false, logged_in: false });
    await writeExe('sh', 'exec /bin/sh "$@"');

    // 4. Valid seeded slot + unverified valid-name entries (missing marker, bad JSON, regular file) + invalid names.
    const accountsRoot = path.join(home, '.wheelchair', 'accounts');
    await write(path.join(accountsRoot, 'work', 'wheelchair-account.json'), JSON.stringify({ id: 'work', cli: 'codex' }));
    await fs.mkdir(path.join(accountsRoot, 'unseeded-dir'), { recursive: true });
    await write(path.join(accountsRoot, 'bad-marker', 'wheelchair-account.json'), '{not-json');
    await write(path.join(accountsRoot, 'file-slot'), 'blocking-file');
    await fs.mkdir(path.join(accountsRoot, 'INVALID_NAME'), { recursive: true });
    s = machine.status();
    assert.deepEqual(s.account_inventory, { complete: true, slots: ['bad-marker', 'file-slot', 'unseeded-dir', 'work'] });
    assert.ok(s.accounts.some(a => a.id === 'work' && a.cli === 'codex'));
    assert.equal(s.accounts.some(a => ['bad-marker', 'file-slot', 'unseeded-dir', 'INVALID_NAME'].includes(a.id)), false);

    // 5. Unreadable accounts root marks inventory incomplete.
    if (process.getuid?.() !== 0) {
      await fs.chmod(accountsRoot, 0o000);
      s = machine.status();
      assert.deepEqual(s.account_inventory, { complete: false, slots: [] });
      await fs.chmod(accountsRoot, 0o755);
    } else t.diagnostic('chmod unreadable accounts root check skipped as root');
  } finally {
    delete process.env.TEST_CLAUDE_AUTH;
    delete process.env.TEST_CLAUDE_EXIT;
    delete process.env.TEST_CODEX_STDERR;
    delete process.env.TEST_CODEX_EXIT;
    delete process.env.TEST_AGY_OUT;
    delete process.env.TEST_AGY_EXIT;
    delete process.env.TEST_CODEX_BAD_VER;
    delete process.env.TEST_CODEX_EMPTY_VER;
    process.env.HOME = priorHome;
    process.env.PATH = priorPath;
    for (const [k, v] of [['CLAUDE_CONFIG_DIR', priorClaude], ['CODEX_HOME', priorCodex], ['KIMI_CODE_HOME', priorKimi], ['PI_CODING_AGENT_DIR', priorPi]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});

test('version observations require complete strict semver for each CLI format', () => {
  const adapters = [
    [require('../../connectors/agy/machine'), v => v, v => `Antigravity ${v}`],
    [require('../../connectors/claude/machine'), v => `${v} (Claude Code)`],
    [require('../../connectors/codex/machine'), v => `codex-cli ${v}`],
  ];
  for (const [adapter, ...formats] of adapters) for (const format of formats) {
    for (const value of ['1.5.25', '1.2.3-rc.1+build.02', '0.0.0-alpha-01']) assert.equal(adapter.versionObservation({ stdout: format(value) }), 'ready', format(value));
    for (const value of ['1.05.2', '1.2.3-01', '1.2.3-alpha..1', '1.2.3+', '1.2.3+build.', '1.2.3 trailing', '1.2.3\nextra']) assert.equal(adapter.versionObservation({ stdout: format(value) }), null, format(value));
  }
});


test('launch routes wait for their provider install, with a bounded limit', async () => {
  const install = require('../lib/harness-install');
  const original = install.state;
  const env = await service(await temp(), { serviceOptions: { installWaitLimitMs: 2000 } });
  let running = true, launches = [];
  install.state = provider => ({ state: provider === 'claude' && running ? 'running' : 'idle' });
  env.instance.start = async input => { launches.push(input.cli); return {}; };
  env.instance.asideTurns.start = async input => { launches.push(input.provider); return { status: 201, body: {} }; };
  try {
    const session = api(env, 'POST', '/v1/sessions', { cli: 'claude' }, hubHeader);
    await waitFor(() => false, 100).catch(() => {});
    assert.deepEqual(launches, []);
    running = false;
    assert.equal((await session).status, 201);
    assert.deepEqual(launches, ['claude']);
    running = true;
    const aside = api(env, 'POST', '/v1/aside-turns', { provider: 'claude' }, hubHeader);
    await waitFor(() => false, 100).catch(() => {});
    assert.deepEqual(launches, ['claude']);
    running = false;
    assert.equal((await aside).status, 201);
    assert.deepEqual(launches, ['claude', 'claude']);
    running = true;
    assert.equal((await api(env, 'POST', '/v1/sessions', { cli: 'codex' }, hubHeader)).status, 201);
    assert.deepEqual(launches, ['claude', 'claude', 'codex']);
    const timed = api(env, 'POST', '/v1/native/sessions', { cli: 'claude', required_native_protocol: 1 }, hubHeader);
    await waitFor(() => false, 100).catch(() => {});
    assert.equal(launches.length, 3);
    assert.equal((await timed).status, 201);
    assert.equal(launches.length, 4);
  } finally { install.state = original; await env.close(); }
});

test('failed lead start rolls back its newly created branch and worktree so restart succeeds', async () => {
  const dir = await temp();
  const repo = await project(dir);
  const gitOutput = (...args) => {
    const result = spawnSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout;
  };
  gitOutput('branch', 'unrelated');
  const snapshot = () => [gitOutput('rev-parse', 'HEAD'), gitOutput('status', '--porcelain'), gitOutput('for-each-ref', 'refs/heads')];
  const before = snapshot();
  const env = await service(dir, { realGit: true, ownBin: true, serviceOptions: { nativePilotProject: repo, nativePilotProviders: ['claude'] } });
  await write(path.join(env.fake.bin, 'claude'), `#!/usr/bin/env node
const readline = require('node:readline');
readline.createInterface({ input: process.stdin }).on('line', line => {
  const event = JSON.parse(line);
  const send = value => process.stdout.write(JSON.stringify(value) + '\\n');
  if (event.type === 'control_request' && event.request_id === 'init') send({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } });
  if (event.type === 'user') { send(event); send({ type: 'result', subtype: 'success', is_error: false, result: 'ok', session_id: event.session_id }); }
});
`, 0o755);
  let failVersion = '99.99.99 (Claude Code)';
  let allocated = false;
  let failedWorktree;
  env.instance.cliStatus = () => {
    if (failVersion) {
      const refs = gitOutput('for-each-ref', '--format=%(refname)', 'refs/heads/wc/aabbccddeeff');
      const entries = gitOutput('worktree', 'list', '--porcelain');
      const match = entries.match(/worktree (.+)\n(?:[^\n]+\n)*branch refs\/heads\/wc\/aabbccddeeff/);
      if (refs.trim() && match && fsSync.existsSync(match[1])) { allocated = true; failedWorktree = match[1]; }
    }
    return { installed: true, logged_in: true, version: failVersion || '2.1.357 (Claude Code)' };
  };
  try {
    const first = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-aabbccddeeff-lead', thread_id: 'aabbccddeeff', role: 'lead', cli: 'claude',
      project_dir: repo, token: 'tok-1', required_native_protocol: 1,
    }, hubHeader);
    assert.equal(first.status, 422);
    assert.match(first.body.error, /Wheelchair does not support Claude Code 99\.99\.99 yet\. Update Wheelchair/);
    assert.equal(first.body.code, 'native_program');
    assert.equal(first.body.agent_reason, true);
    assert.equal(env.instance.nativeOwners.reserved('wc-aabbccddeeff-lead'), false);
    assert.ok(allocated, 'failure must occur after branch and worktree allocation');
    assert.equal(spawnSync('git', ['-C', repo, 'rev-parse', '--verify', 'refs/heads/wc/aabbccddeeff']).status !== 0, true);
    assert.equal(fsSync.existsSync(failedWorktree), false);
    assert.ok(!gitOutput('worktree', 'list', '--porcelain').includes(`worktree ${failedWorktree}\n`));
    assert.equal(env.instance.sessions['wc-aabbccddeeff-lead'], undefined);
    assert.deepEqual(snapshot(), before);
    failVersion = '2.1.347 (Claude Code)';
    const tooOld = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-aabbccddeeff-lead', thread_id: 'aabbccddeeff', role: 'lead', cli: 'claude',
      project_dir: repo, token: 'tok-1', required_native_protocol: 1,
    }, hubHeader);
    assert.equal(tooOld.status, 422);
    assert.equal(tooOld.body.error, `Claude Code on ${require('node:os').hostname()} is 2.1.347. Agents need 2.1.348 or newer.`);
    assert.equal(tooOld.body.code, 'native_program');
    assert.equal(tooOld.body.agent_reason, true);
    assert.equal(env.instance.nativeOwners.reserved('wc-aabbccddeeff-lead'), false);
    assert.deepEqual(snapshot(), before);
    failVersion = false;
    const retry = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-aabbccddeeff-lead-2', thread_id: 'aabbccddeeff', role: 'lead', cli: 'claude',
      project_dir: repo, token: 'tok-2', required_native_protocol: 1,
    }, hubHeader);
    assert.equal(retry.status, 201, retry.body?.error);
    assert.equal(retry.body.transport, 'native');
    assert.equal(retry.body.round_capable, true);
    const owner = env.instance.nativeOwners.owners.get('wc-aabbccddeeff-lead-2');
    assert.ok(owner);
    assert.ok(await waitFor(async () => (await env.instance.nativeOwners.inspect(owner.launch)).work === 'settled'));
    assert.equal((await env.instance.nativeOwners.inspect(owner.launch)).process, 'running');
    const settleStart = () => api(env, 'POST', '/v1/sessions/wc-aabbccddeeff-lead-2/settle-start', { thread_id: 'aabbccddeeff' }, hubHeader);
    const settledStart = await settleStart();
    assert.deepEqual(settledStart.body, { state: 'stopped' });
    assert.equal(env.instance.sessions['wc-aabbccddeeff-lead-2'].status, 'stopped');
  } finally {
    assert.ok(await waitFor(() => env.instance.nativeOwners.stopThread('aabbccddeeff')));
    await env.close();
  }
});

test('thread branch rename preserves work and completes a lost reply (1, 2)', async () => {
  const root = await temp();
  const env = await service(root, { realGit: true });
  try {
    const id = '123456789abc';
    const { repo, session, worktree } = await startedWorktree(env, root, id);
    env.instance.liveTmux = () => new Set([session.name]);
    await write(path.join(worktree, 'committed'), 'committed work');
    git(['-C', worktree, 'add', 'committed']);
    git(['-C', worktree, 'commit', '-m', 'work before rename']);
    await write(path.join(worktree, 'uncommitted'), 'working');
    const before = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const request = { thread_id: id, project: repo, from: `wc/${id}`, to: `wc/readable/${id}` };
    const rename = () => api(env, 'POST', '/v1/thread-branch', request, hubHeader);
    let result = await rename();
    assert.deepEqual(result.body, { result: 'named', branch: request.to });
    assert.equal(git(['-C', worktree, 'branch', '--show-current']).stdout.trim(), request.to);
    assert.equal(git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim(), before);
    assert.equal(await fs.readFile(path.join(worktree, 'uncommitted'), 'utf8'), 'working');
    const record = env.instance.sessions[session.name];
    assert.equal(record.branch, request.to);
    assert.equal(JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'))[session.name].branch, request.to);
    record.branch = request.from;
    await env.instance.persistSessions();
    result = await rename();
    assert.deepEqual(result.body, { result: 'named', branch: request.to });
    assert.equal(JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'))[session.name].branch, request.to);
  } finally { await env.close(); }
});

test('thread branch rename refuses unsafe states (3, 4, 5, 6, 7, 8, 9, 10)', async () => {
  const root = await temp();
  const env = await service(root, { realGit: true });
  try {
    const id = '123456789abc';
    const { repo, session, worktree } = await startedWorktree(env, root, id);
    const record = env.instance.sessions[session.name];
    const from = `wc/${id}`, to = `wc/readable/${id}`;
    const request = { thread_id: id, project: repo, from, to };
    const rename = () => api(env, 'POST', '/v1/thread-branch', request, hubHeader);
    env.instance.liveTmux = () => new Set();
    for (const branch of [from, to]) {
      git(['-C', repo, 'push', 'origin', `HEAD:refs/heads/${branch}`]);
      assert.equal((await rename()).body.result, 'keep');
      git(['-C', repo, 'push', 'origin', `:refs/heads/${branch}`]);
    }
    record.status = 'starting';
    assert.equal((await rename()).body.result, 'later');
    record.status = 'busy'; env.instance.liveTmux = () => new Set([record.name]);
    assert.equal((await rename()).body.result, 'later');
    record.status = 'ready';
    const other = { name: `wc-${id}-worker`, thread_id: id, role: 'worker', status: 'starting' };
    env.instance.sessions[other.name] = other;
    assert.equal((await rename()).body.result, 'later');
    other.status = 'ready'; env.instance.liveTmux = () => new Set([record.name, other.name]);
    assert.equal((await rename()).body.result, 'later');
    delete env.instance.sessions[other.name]; env.instance.liveTmux = () => new Set();
    env.instance.archiveConfirmed.records.set(id, { operation_id: 'test-fence' });
    assert.equal((await rename()).body.result, 'later');
    env.instance.archiveConfirmed.records.delete(id);
    git(['-C', repo, 'remote', 'set-url', 'origin', path.join(root, 'missing-origin')]);
    assert.equal((await rename()).body.result, 'later');
    git(['-C', repo, 'remote', 'set-url', 'origin', path.join(root, 'origin.git')]);
    for (const marker of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'rebase-merge']) {
      const markerPath = git(['-C', worktree, 'rev-parse', '--git-path', marker]).stdout.trim();
      const absolute = path.resolve(worktree, markerPath);
      await fs.writeFile(absolute, 'marker');
      assert.equal((await rename()).body.result, 'later');
      await fs.unlink(absolute);
    }
    git(['-C', worktree, 'checkout', '--detach']);
    assert.equal((await rename()).body.result, 'later');
    git(['-C', worktree, 'checkout', from]);
    git(['-C', worktree, 'checkout', '-b', 'other']);
    assert.equal((await rename()).body.result, 'later');
    git(['-C', worktree, 'checkout', from]);
    record.worktree = path.join(root, 'missing-checkout');
    assert.equal((await rename()).body.result, 'later');
    record.worktree = worktree;
    // Only the held-queue cases below may run out of time; the ones above must be refused for their own reason.
    env.instance.branchRenameLimitMs = 150;
    let releaseQueue;
    let entered;
    const acquired = new Promise(resolve => { entered = resolve; });
    const gate = new Promise(resolve => { releaseQueue = resolve; });
    const holding = env.instance.inRepoQueue(path.resolve(repo), async () => { entered(); await gate; });
    await acquired;
    const heldTail = env.instance.repoQueues.get(path.resolve(repo));
    const waiting = rename();
    assert.equal(await waitFor(() => env.instance.repoQueues.get(path.resolve(repo)) !== heldTail), true);
    const deadline = Date.now() + 200;
    assert.equal(await waitFor(() => Date.now() >= deadline, 500), true);
    releaseQueue(); await holding;
    assert.equal((await waiting).body.result, 'later');
    assert.equal(git(['-C', worktree, 'branch', '--show-current']).stdout.trim(), from);
    git(['-C', worktree, 'branch', '-m', from, to]);
    let releaseAgain;
    let enteredAgain;
    const acquiredAgain = new Promise(resolve => { enteredAgain = resolve; });
    const gateAgain = new Promise(resolve => { releaseAgain = resolve; });
    const holdingAgain = env.instance.inRepoQueue(path.resolve(repo), async () => { enteredAgain(); await gateAgain; });
    await acquiredAgain;
    const heldAgain = env.instance.repoQueues.get(path.resolve(repo));
    const waitingAgain = rename();
    assert.equal(await waitFor(() => env.instance.repoQueues.get(path.resolve(repo)) !== heldAgain), true);
    const deadlineAgain = Date.now() + 200;
    assert.equal(await waitFor(() => Date.now() >= deadlineAgain, 500), true);
    releaseAgain(); await holdingAgain;
    assert.deepEqual((await waitingAgain).body, { result: 'named', branch: to });
    assert.equal(JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'))[session.name].branch, to);
    assert.equal((await api(env, 'POST', '/v1/thread-branch', { ...request, thread_id: 'bad' }, hubHeader)).status, 400);
    assert.notEqual((await api(env, 'POST', '/v1/thread-branch', request, agentHeader(session.token))).status, 200);
  } finally { await env.close(); }
});

test('thread branch rename kills a hanging remote and frees locks (6)', async () => {
  const root = await temp();
  const env = await service(root, { realGit: true, ownBin: true, serviceOptions: { branchRenameLimitMs: 1200 } });
  try {
    const id = '123456789abc';
    const { repo, worktree } = await startedWorktree(env, root, id);
    env.instance.liveTmux = () => new Set();
    const shim = path.join(env.fake.bin, 'git');
    const request = { thread_id: id, project: repo, from: `wc/${id}`, to: `wc/readable/${id}` };
    await fs.writeFile(shim, '#!/bin/sh\nif [ "$3" = show-ref ]; then exit 128; else exec /usr/bin/git "$@"; fi\n', { mode: 0o755 });
    assert.equal((await api(env, 'POST', '/v1/thread-branch', request, hubHeader)).body.result, 'later');
    assert.equal(git(['-C', worktree, 'branch', '--show-current']).stdout.trim(), request.from);
    await fs.writeFile(shim, '#!/bin/sh\nif [ "$3" = ls-remote ]; then sleep 30 & wait; else exec /usr/bin/git "$@"; fi\n', { mode: 0o755 });
    const result = await api(env, 'POST', '/v1/thread-branch', request, hubHeader);
    assert.equal(result.body.result, 'later');
    assert.equal(git(['-C', worktree, 'branch', '--show-current']).stdout.trim(), request.from);
    await fs.unlink(shim);
    assert.deepEqual((await api(env, 'POST', '/v1/thread-branch', request, hubHeader)).body, { result: 'named', branch: request.to });
  } finally { await env.close(); }
});

test('thread round route is hub authorized and advertised', async () => {
  const env = await service(await temp());
  try {
    assert.equal(env.instance.status().thread_rounds, 1);
    assert.equal((await api(env, 'POST', '/v1/thread-round', {}, hubHeader)).status, 400);
    assert.notEqual((await api(env, 'POST', '/v1/thread-round', {}, agentHeader('bad'))).status, 200);
  } finally { await env.close(); }
});

test('round relay permits only a thread lead and forwards its request', async () => {
  const hub = await hubServer(200); const env = await service(await temp(), { config: { hub_url: hub.url } });
  try {
    const started = await start(env); const lead = env.instance.sessions[started.name];
    const body = { action: 'start', record: 'x', proof: 'p', title: 'Next', work: 'fix' };
    const response = await api(env, 'POST', '/v1/agent/round', body, agentHeader(lead.token));
    assert.equal(response.status, 200); assert.ok(hub.calls.some(call => call.path === '/api/machine/round'));
    lead.role = 'worker';
    assert.equal((await api(env, 'POST', '/v1/agent/round', body, agentHeader(lead.token))).status, 403);
  } finally { await env.close(); await hub.close(); }
});

test('native start availability appears identically in both status paths', async () => {
  const env = await service(await temp());
  try {
    for (const projects of [[], ['/one'], ['/one', '/two']]) {
      env.instance.options.nativePilotProject = projects;
      env.instance.options.nativeRequired = true;
      env.instance.options.nativePilotSpecial = true;
      const sync = env.instance.status();
      const response = await api(env, 'GET', '/v1/status', undefined, hubHeader);
      assert.equal(response.status, 200);
      assert.deepEqual(response.body.native_starts, sync.native_starts);
      if (!projects.length) assert.equal(response.body.native_starts, undefined);
      else {
        assert.deepEqual(Object.keys(response.body.native_starts.projects), projects);
        assert.equal(response.body.native_starts.assistant.required, true);
        for (const project of projects) {
          assert.equal(response.body.native_starts.projects[project].lead.required, true);
          assert.equal(Object.keys(response.body.native_starts.projects[project]).length, 11);
          assert.ok(response.body.native_starts.projects[project].lead.clis.includes('codex'));
        }
      }
    }
  } finally { await env.close(); }
});

test('settle-start waits, validates ownership, and needs confirmed stop', async () => {
  const env = await service(await temp());
  const name = 'wc-t-lead', thread = 't';
  const url = `/v1/sessions/${name}/settle-start`;
  const call = (id = thread, headers = hubHeader) => api(env, 'POST', url, { thread_id: id }, headers);
  try {
    assert.equal((await call(thread, {})).status, 401);
    assert.deepEqual((await call()).body, { state: 'absent' });
    const nativeOwners = env.instance.nativeOwners;
    env.instance.settleStopTimeoutMs = 30;
    const launch = { name, instance: 'instance', generation: 1, version: 1 };
    const owner = { launch, thread, role: 'lead' };
    nativeOwners.owners.set(name, owner);
    let stopped;
    nativeOwners.stop = async value => { stopped = value; return true; };
    assert.deepEqual((await call()).body, { state: 'stopped' });
    assert.equal(stopped, launch);
    assert.deepEqual((await call('wrong')).body, { state: 'unknown' });
    let attempts = 0;
    nativeOwners.stop = async () => { attempts++; return false; };
    const stopStarted = Date.now();
    assert.deepEqual((await call()).body, { state: 'unknown' });
    assert.ok(attempts >= 1);
    assert.ok(Date.now() - stopStarted < 1000);
    nativeOwners.stop = async () => { nativeOwners.owners.set(name, { ...owner, launch: { ...launch } }); return false; };
    assert.deepEqual((await call()).body, { state: 'unknown' });
    nativeOwners.owners.set(name, owner);
    nativeOwners.invalid.add(require('../lib/native/journal').digest(name));
    assert.deepEqual((await call()).body, { state: 'unknown' });
    nativeOwners.invalid.clear(); nativeOwners.owners.delete(name);
    const session = env.instance.sessions[name] = { name, thread_id: thread, role: 'lead', status: 'ready', transport: 'native' };
    env.instance.stop = async () => ({ state: 'running' });
    assert.deepEqual((await call()).body, { state: 'unknown' });
    env.instance.stop = async () => { session.status = 'stopped'; };
    assert.deepEqual((await call()).body, { state: 'stopped' });
    delete env.instance.sessions[name];
    let release;
    const pending = new Promise((_, reject) => { release = reject; });
    env.instance.startingNames.set(name, pending);
    env.instance.startingMeta.set(name, { role: 'lead', thread_id: thread });
    let finished = false;
    const settlement = call().then(result => { finished = true; return result; });
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(finished, false);
    release(Error('start failed'));
    assert.deepEqual((await settlement).body, { state: 'absent' });
    env.instance.startingNames.delete(name); env.instance.startingMeta.delete(name);
  } finally { env.instance.startingNames.clear(); await env.close(); }
});

test('marked hub refusals survive session forwarding and synchronous cards', async () => {
  for (const [status, answer, expected] of [
    [422, { error: 'fixed refusal', agent_reason: true }, true],
    [400, { error: 'unmarked refusal' }, false],
    [500, { error: 'server failure', agent_reason: true }, false],
  ]) {
    const hub = await hubServer(status, { answer });
    const env = await service(await temp(), { config: { hub_url: hub.url } });
    try {
      await start(env);
      await assert.rejects(() => env.instance.forwardSession(env.instance.sessions['wc-t-lead'], { action: 'start', attempt_id: 'a' }), error => {
        assert.equal(error.status, status);
        assert.equal(error.agent_reason === true, expected);
        return true;
      });
      const sessionResult = await api(env, 'POST', '/v1/agent/session', { action: 'start', attempt_id: 'b' }, agentHeader('alpha'));
      assert.equal(sessionResult.status, status);
      assert.equal(sessionResult.body.agent_reason === true, expected);
      const card = await api(env, 'POST', '/v1/agent/cards', { kind: 'permit' }, agentHeader('alpha'));
      assert.equal(card.status, status === 500 ? 503 : status);
      assert.equal(card.body.agent_reason === true, expected);
    } finally { await env.close(); await hub.close(); }
  }
});

test('settle-start stops a saved terminal lead through the real stop path', async () => {
  const env = await service(await temp());
  try {
    const session = await start(env);
    const result = await api(env, 'POST', `/v1/sessions/${session.name}/settle-start`, { thread_id: session.thread_id }, hubHeader);
    assert.deepEqual(result.body, { state: 'stopped' });
    assert.equal(env.instance.sessions[session.name].status, 'stopped');
    assert.match(await log(env), /tmux kill-session/);
  } finally { await env.close(); }
});

test('adapter settings refusal returns a definite reason over HTTP before owner reservation', async () => {
  const root = await temp();
  const repo = await project(root);
  const env = await service(root, { realGit: true, serviceOptions: { nativePilotProject: repo } });
  env.instance.cliStatus = () => ({ installed: true, logged_in: true, version: '0.180.0' });
  try {
    const result = await api(env, 'POST', '/v1/sessions', { name: 'wc-aabbccddeeff-lead', thread_id: 'aabbccddeeff',
      role: 'lead', cli: 'codex', project_dir: repo, token: 'fixture', codex_mode: 'unrestricted', required_native_protocol: 1 }, hubHeader);
    assert.equal(result.status, 422);
    assert.equal(result.body.error, 'Codex could not use these settings. Check the model for this role in Settings.');
    assert.equal(result.body.agent_reason, true);
    assert.equal(result.body.code, undefined);
    assert.equal(env.instance.nativeOwners.reserved('wc-aabbccddeeff-lead'), false);
    const fixed = await api(env, 'POST', '/v1/sessions', {}, hubHeader);
    assert.equal(fixed.status, 400);
    assert.equal(fixed.body.agent_reason, true);
  } finally { await env.close(); }
});

test('reusing a lead checkout preserves uncommitted work when the replacement fails', async () => {
  const root = await temp();
  const repo = await project(root);
  const env = await service(root, { realGit: true });
  const thread = 'aabbccddeeff';
  const input = { name: `wc-${thread}-lead-2`, role: 'lead', cli: 'claude', thread_id: thread,
    token: 'fixture-token', project_dir: repo, project: 'project', default_branch: 'main' };
  try {
    const created = await env.instance.createWorktree(input, `wc-${thread}-lead`);
    const committed = path.join(created.worktree, 'committed.txt');
    await fs.writeFile(committed, 'committed work');
    git(['-C', created.worktree, 'add', 'committed.txt']);
    git(['-C', created.worktree, 'commit', '-m', 'preserve work']);
    const head = git(['-C', created.worktree, 'rev-parse', 'HEAD']).stdout.trim();
    const file = path.join(created.worktree, 'uncommitted.txt');
    await fs.writeFile(file, 'keep this work');
    const reused = await env.instance.createWorktree(input, input.name);
    assert.equal(reused.reused, true);
    assert.equal(reused.created_branch, false);
    assert.equal(reused.worktree, created.worktree);
    assert.equal(reused.branch, created.branch);
    env.instance.startIn = async () => { throw Object.assign(Error('fixture launch refused'), { status: 422 }); };
    const answer = await api(env, 'POST', '/v1/sessions', input, hubHeader);
    assert.equal(answer.status, 422);
    assert.match(answer.body.error, /fixture launch refused/);
    assert.equal(await fs.readFile(file, 'utf8'), 'keep this work');
    assert.equal(await fs.readFile(committed, 'utf8'), 'committed work');
    assert.equal(git(['-C', created.worktree, 'rev-parse', 'HEAD']).stdout.trim(), head);
    assert.equal(git(['-C', created.worktree, 'branch', '--show-current']).stdout.trim(), created.branch);
    assert.equal(git(['-C', repo, 'worktree', 'list', '--porcelain']).stdout.includes(`worktree ${created.worktree}\n`), true);
  } finally { await env.close(); }
});

test('a lead checkout on another branch or used by a live session is refused intact', async () => {
  const root = await temp();
  const repo = await project(root);
  const env = await service(root, { realGit: true });
  const thread = 'aabbccddeeff';
  const input = { role: 'lead', cli: 'claude', thread_id: thread, project_dir: repo, project: 'project', default_branch: 'main' };
  try {
    const created = await env.instance.createWorktree(input, `wc-${thread}-lead`);
    const file = path.join(created.worktree, 'uncommitted.txt');
    await fs.writeFile(file, 'keep this work');
    git(['-C', created.worktree, 'checkout', '-b', 'other-branch']);
    await assert.rejects(env.instance.createWorktree(input, `wc-${thread}-lead-2`), { status: 409 });
    assert.equal(await fs.readFile(file, 'utf8'), 'keep this work');
    assert.equal(git(['-C', created.worktree, 'branch', '--show-current']).stdout.trim(), 'other-branch');
    git(['-C', created.worktree, 'checkout', created.branch]);
    const name = `wc-${thread}-worker`;
    env.instance.sessions[name] = { name, thread_id: thread, worktree: created.worktree, status: 'ready', role: 'worker' };
    env.instance.liveTmux = () => new Set([name]);
    await assert.rejects(env.instance.createWorktree(input, `wc-${thread}-lead-2`), { status: 409, message: /in use/ });
    assert.equal(await fs.readFile(file, 'utf8'), 'keep this work');
    assert.equal(git(['-C', created.worktree, 'branch', '--show-current']).stdout.trim(), created.branch);
    delete env.instance.sessions[name];
    const nativeName = `wc-${thread}-lead-native`;
    const session = env.instance.sessions[nativeName] = { name: nativeName, role: 'lead', worktree: created.worktree,
      status: 'ready', transport: 'native', thread_id: thread, account: 'default-gpt', session_instance: 'instance', pane_generation: 1 };
    env.instance.nativeOwners.owners.set(nativeName, { launch: { name: nativeName, instance: 'instance', generation: 1 }, thread, account: session.account });
    env.instance.nativeOwners.inspect = async () => ({ process: 'running' });
    await assert.rejects(env.instance.createWorktree(input, `wc-${thread}-lead-2`), { status: 409, message: /native session/ });
    assert.equal(await fs.readFile(file, 'utf8'), 'keep this work');
  } finally { await env.close(); }
});

test('a lead branch without its checkout is not reused', async () => {
  const root = await temp();
  const repo = await project(root);
  const env = await service(root, { realGit: true });
  const thread = 'aabbccddeeff';
  const input = { role: 'lead', cli: 'claude', thread_id: thread, project_dir: repo, project: 'project', default_branch: 'main' };
  try {
    const created = await env.instance.createWorktree(input, `wc-${thread}-lead`);
    git(['-C', repo, 'worktree', 'remove', created.worktree]);
    await assert.rejects(env.instance.createWorktree(input, `wc-${thread}-lead-2`), /already exists/);
    assert.equal(git(['-C', repo, 'show-ref', '--verify', `refs/heads/${created.branch}`]).status, 0);
  } finally { await env.close(); }
});

test('reused lead checkout remains owned when replacement fails after its session is saved', async () => {
  const root = await temp();
  const env = await service(root, { realGit: true });
  const thread = 'aabbccddeeff';
  try {
    const { repo, session, worktree } = await startedWorktree(env, root, thread);
    await env.instance.stop(session.name);
    await fs.writeFile(path.join(worktree, 'committed.txt'), 'committed work');
    git(['-C', worktree, 'add', 'committed.txt']);
    git(['-C', worktree, 'commit', '-m', 'preserve work']);
    const head = git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim();
    await fs.writeFile(path.join(worktree, 'uncommitted.txt'), 'keep this work');
    env.instance.checkReady = async () => { throw Object.assign(Error('failure after save'), { status: 422 }); };
    const name = `wc-${thread}-lead-2`;
    const answer = await api(env, 'POST', '/v1/sessions', { name, role: 'lead', cli: 'claude', thread_id: thread,
      token: 'fixture-token', project_dir: repo, project: 'project', default_branch: 'main' }, hubHeader);
    assert.equal(answer.status, 422);
    assert.match(answer.body.error, /failure after save/);
    const persisted = JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'));
    assert.equal(persisted[session.name].created_worktree, true);
    assert.equal(persisted[name].created_worktree, false);
    assert.equal(Object.values(persisted).filter(item => item.worktree === worktree && item.created_worktree).length, 1);
    assert.equal(await fs.readFile(path.join(worktree, 'uncommitted.txt'), 'utf8'), 'keep this work');
    assert.equal(await fs.readFile(path.join(worktree, 'committed.txt'), 'utf8'), 'committed work');
    assert.equal(git(['-C', worktree, 'rev-parse', 'HEAD']).stdout.trim(), head);
    assert.equal(git(['-C', worktree, 'branch', '--show-current']).stdout.trim(), session.branch);
  } finally { await env.close(); }
});

test('archive finds a reused lead checkout exactly once with or without the original session record', async t => {
  for (const prior of ['owned', 'unowned', 'absent']) await t.test(prior, async () => {
    const root = await temp();
    const env = await service(root, { realGit: true });
    const thread = 'aabbccddeeff';
    try {
      const { repo, session, worktree } = await startedWorktree(env, root, thread);
      await env.instance.stop(session.name);
      if (prior === 'absent') delete env.instance.sessions[session.name];
      else if (prior === 'unowned') env.instance.sessions[session.name].created_worktree = false;
      const replacement = await start(env, { name: `wc-${thread}-lead-2`, thread_id: thread, project_dir: repo,
        project: 'project', default_branch: 'main', serviceWorktree: true });
      assert.equal(replacement.worktree, worktree);
      const owners = Object.values(env.instance.sessions).filter(item => item.worktree === worktree && item.created_worktree);
      assert.deepEqual(owners.map(item => item.name), [prior === 'absent' ? replacement.name : session.name]);
      await fs.writeFile(path.join(worktree, 'uncommitted.txt'), 'archive this work');
      const archived = await api(env, 'POST', '/v1/archive', { thread_id: thread }, hubHeader);
      assert.equal(archived.status, 200, JSON.stringify(archived.body));
      assert.equal(archived.body.removed.filter(item => item === worktree).length, 1);
      assert.equal(git(['-C', repo, 'show', `${session.branch}:uncommitted.txt`]).stdout, 'archive this work');
      await assert.rejects(fs.stat(worktree), { code: 'ENOENT' });
    } finally { await env.close(); }
  });
});

test('a lead checkout owned by another thread or repository is refused intact', async () => {
  const root = await temp();
  const repo = await project(root);
  const env = await service(root, { realGit: true });
  const thread = 'aabbccddeeff';
  const input = { role: 'lead', cli: 'claude', thread_id: thread, project_dir: repo, project: 'project', default_branch: 'main' };
  try {
    const created = await env.instance.createWorktree(input, `wc-${thread}-lead`);
    const file = path.join(created.worktree, 'uncommitted.txt');
    await fs.writeFile(file, 'keep this work');
    env.instance.sessions['wc-foreign-lead'] = { name: 'wc-foreign-lead', role: 'lead', thread_id: '112233445566',
      worktree: created.worktree, status: 'stopped', created_worktree: true };
    await assert.rejects(env.instance.createWorktree(input, `wc-${thread}-lead-2`), { status: 409, message: /another thread/ });
    assert.equal(await fs.readFile(file, 'utf8'), 'keep this work');
    delete env.instance.sessions['wc-foreign-lead'];
    const otherRepo = path.join(root, 'other-project');
    git(['clone', path.join(root, 'origin.git'), otherRepo]);
    await assert.rejects(env.instance.createWorktree({ ...input, project_dir: otherRepo }, `wc-${thread}-lead-2`), { status: 409 });
    assert.equal(await fs.readFile(file, 'utf8'), 'keep this work');
    assert.equal(git(['-C', created.worktree, 'branch', '--show-current']).stdout.trim(), created.branch);
  } finally { await env.close(); }
});

test('a lead checkout is not reused while another session in its thread is starting', async () => {
  const root = await temp();
  const repo = await project(root);
  const env = await service(root, { realGit: true });
  const thread = 'aabbccddeeff';
  const name = `wc-${thread}-lead-2`;
  const input = { role: 'lead', cli: 'claude', thread_id: thread, project_dir: repo, project: 'project', default_branch: 'main' };
  try {
    const created = await env.instance.createWorktree(input, `wc-${thread}-lead`);
    const file = path.join(created.worktree, 'uncommitted.txt');
    await fs.writeFile(file, 'keep this work');
    env.instance.startingMeta.set(name, { name, thread_id: thread, role: 'lead' });
    env.instance.startingMeta.set(`wc-${thread}-worker`, { thread_id: thread, role: 'worker' });
    await assert.rejects(env.instance.createWorktree(input, name), { status: 409, message: /starting/ });
    assert.equal(await fs.readFile(file, 'utf8'), 'keep this work');
    assert.equal(git(['-C', created.worktree, 'branch', '--show-current']).stdout.trim(), created.branch);
    env.instance.startingMeta.delete(`wc-${thread}-worker`);
    assert.equal((await env.instance.createWorktree(input, name)).reused, true, 'the current start does not block itself');
  } finally { await env.close(); }
});

test('lead checkout reuse requires same-thread native owners to be confirmed stopped', async () => {
  const root = await temp();
  const repo = await project(root);
  const env = await service(root, { realGit: true });
  const thread = 'aabbccddeeff';
  const name = `wc-${thread}-lead-2`;
  const input = { role: 'lead', cli: 'claude', thread_id: thread, project_dir: repo, project: 'project', default_branch: 'main' };
  try {
    const created = await env.instance.createWorktree(input, `wc-${thread}-lead`);
    const file = path.join(created.worktree, 'uncommitted.txt');
    await fs.writeFile(file, 'keep this work');
    const owners = env.instance.nativeOwners;
    const orphan = { launch: { name: `wc-${thread}-lead` }, thread };
    const other = { launch: { name: 'wc-112233445566-lead' }, thread: '112233445566' };
    owners.owners.set(orphan.launch.name, orphan);
    owners.owners.set(other.launch.name, other);
    let process = 'running';
    const inspected = [];
    owners.inspect = async launch => { inspected.push(launch.name); if (process === 'error') throw Error('unavailable'); return { process }; };
    for (const state of ['running', 'unknown', 'error']) {
      process = state;
      await assert.rejects(env.instance.createWorktree(input, name), { status: 409, message: /native session/ });
      assert.equal(await fs.readFile(file, 'utf8'), 'keep this work');
    }
    assert.deepEqual(inspected, [orphan.launch.name, orphan.launch.name, orphan.launch.name]);
    process = 'stopped';
    assert.equal((await env.instance.createWorktree(input, name)).reused, true);
    assert.equal(inspected.at(-1), orphan.launch.name);
    orphan.stopped = true;
    owners.owners.set(name, { launch: { name }, thread });
    const before = inspected.length;
    assert.equal((await env.instance.createWorktree(input, name)).reused, true);
    assert.equal(inspected.length, before, 'confirmed stopped owners, the current start and other threads are not inspected');
    const lostName = `wc-${thread}-worker`;
    env.instance.sessions[lostName] = { name: lostName, thread_id: thread, role: 'worker' };
    owners.invalid.add(require('../lib/native/journal').digest(lostName));
    await assert.rejects(env.instance.createWorktree(input, name), { status: 409, message: /could not be checked/ });
    delete env.instance.sessions[lostName];
    assert.equal((await env.instance.createWorktree(input, name)).reused, true, 'unassociated unreadable records do not block');
    assert.equal(await fs.readFile(file, 'utf8'), 'keep this work');
  } finally { await env.close(); }
});
