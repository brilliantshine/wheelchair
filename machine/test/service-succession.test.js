'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { closeHttpServer } = require('../../test-support/http-teardown');
const {
  createMockGate,
  hubHeader,
  readyClaude,
  readyCodex,
  temp,
  write,
  port,
  hubServer,
  service,
  api,
  start,
  log,
  project,
  agentHeader,
  confirm,
  settled,
  fastDrain,
  nap,
} = require('./helpers/service');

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
    const inputGate = createMockGate('initialization receipt boundary', { timeoutMs: 30000 });
    const stopGate = createMockGate('prior stop draining', { timeoutMs: 30000 });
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
          if (cli === 'claude') env.instance.pasteSettleMs = 1200;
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
      const timer = setInterval(() => response.write(' '), 100);
      response.once('close', () => clearInterval(timer));
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const env = await service(root, { config: { hub_url: `http://127.0.0.1:${hub.address().port}` } });
  try {
    const queued = await env.instance.spool('cards', { kind: 'message', session: 'wc-t-lead', thread_id: 't' });
    const before = Date.now();
    await env.instance.drainSpool('cards');
    assert.ok(Date.now() - before < 7000);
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
