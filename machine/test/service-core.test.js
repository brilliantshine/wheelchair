'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { MachineService } = require('../service.js');
const {
  hubHeader,
  port,
  readyClaude,
  trustDialog,
  readyCodex,
  createMockGate,
  temp,
  write,
  hubServer,
  restoreEnv,
  service,
  api,
  start,
  log,
  git,
  startedWorktree,
  withEnv,
  agentHeader,
  waitFor,
} = require('./helpers/service');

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
    const priorFakeSessions = process.env.FAKE_SESSIONS;
    process.env.FAKE_SESSIONS = `wc-t-${managed ? 'lead' : 'worker'}`;
    const adapter = require('../../connectors/codex/machine');
    const methods = ['submitBaseline', 'submitCheck', 'managedTurnBaseline', 'observeTerminalState', 'submissionOutcome'];
    const originals = Object.fromEntries(methods.map(key => [key, adapter[key]]));
    const verifier = createMockGate('post-write legacy verifier', { timeoutMs: 30000 });
    const lookup = createMockGate('protected submission status lookup', { timeoutMs: 30000 });
    const atomicWrite = createMockGate('durable intent before paste', { timeoutMs: 30000 });
    let submission, batch, pendingStatus, acquire, reads = 0, checks = 0;
    const duringVerification = async request => {
      let timeout;
      try {
        return await Promise.race([request, new Promise((_, reject) => {
          timeout = setTimeout(() => reject(new Error('request waited for legacy verification')), 30000);
        })]);
      } finally { clearTimeout(timeout); }
    };
    try {
      const started = await start(env, { cli: 'codex', role: managed ? 'lead' : 'worker' });
      const session = env.instance.sessions[started.name];
      assert.equal(await waitFor(() => session.status === 'ready', 30000), true, 'session did not become ready');
      assert.equal(session.status, 'ready');
      env.instance.activity.states.set(session.name, { session, generation: session.pane_generation, lastSample: Infinity, inputVersion: 0 }); // never due: keeps the background sampler out of the read count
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
      restoreEnv({ FAKE_SESSIONS: priorFakeSessions });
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
test('Claude trust dialog is answered Down then Enter', async () => {
  const env = await service(await temp(), { pane: trustDialog }); try { await start(env); const calls = await log(env); assert.match(calls, /send-keys -t wc-t-lead Down/); assert.match(calls, /send-keys -t wc-t-lead Enter/); } finally { await env.close(); }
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
test('done waits beyond five seconds for a hub refusal', async () => {
  const hub = await hubServer(422, { delay: 6000 }); const env = await service(await temp(), { config: { hub_url: hub.url } }); try {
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
