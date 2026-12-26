'use strict';

const { makeTemp } = require('../../test-support/run-dir');

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { Hub } = require('../app/hub.js');
const { api, card, close, event, setup, sharedSetup, thread, waitForHubEffect } = require('./helpers/app.js');
const { withoutAppTrailer } = require('./helpers/app-machine.js');

function waitForSubmitted(context, name, count = 1) {
  return waitForHubEffect(() => context.machine.sessions.get(name)?.submits?.length >= count, `${count} machine submits for ${name}`);
}

const shared = sharedSetup();
async function withContext(work, options) {
  if (options && Object.keys(options).length > 0) {
    const context = await setup(options);
    try { await work(context); } finally { await close(context); }
    return;
  }
  const context = await shared.setup();
  await work(context);
}

async function midTurnFixture(context, response = { ok: true, turn_end_seq: 7 }) {
  const made = await thread(context);
  const hub = new Hub({ stateDir: context.state });
  const stored = await hub.thread(made.id);
  const lead = stored.sessions[0];
  lead.ready = true; lead.turn_ended = false;
  lead._lead_input_enrollment = { id: 'e1', session: lead.name, state: 'committed', protocol: 1 };
  lead.queue = [{ text: 'Steer.', source: 'user', at: 'first' }, { text: 'Later.', source: 'user', at: 'second' }];
  stored.queues[lead.name] = lead.queue;
  await hub.save(stored);
  const calls = [];
  hub.call = async (...args) => {
    if (args[1].startsWith('/v1/lead-input/') && args[2] === 'GET') {
      return { protocol: 1, enrolled: true, pane_generation: 1, session_instance: 'inst-1', account: lead.account, turn_id: 'turn-1' };
    }
    calls.push(args);
    if (args[1].endsWith('/lead-input/' + encodeURIComponent(lead.name) + '/submit')) {
      const custom = typeof response === 'function' ? response(...args) : response;
      return { disposition: 'accepted', turn_id: 'turn-1', turn_state: 'active', ...custom };
    }
    return typeof response === 'function' ? response(...args) : response;
  };
  return { hub, made, lead, calls };
}

function parseAppliedLines(stderrText) {
  return String(stderrText || '')
    .split(/\r?\n/)
    .filter(line => line.startsWith('hook_timing applied '))
    .map(line => JSON.parse(line.slice('hook_timing applied '.length)));
}

async function waitForAppliedLines(readStderr, count, timeoutMs = 2000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const parsed = parseAppliedLines(readStderr());
    if (parsed.length >= count) return parsed;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return parseAppliedLines(readStderr());
}

test('applied trace emits metadata-only record on stderr after durable save and releases queued submit', async () => {
  await withContext(async context => {
    let stderr = '';
    const onStderr = chunk => { stderr += chunk; };
    context.server.child.stderr.on('data', onStderr);
    try {
    const made = await thread(context, { cli: 'codex' });
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'ready');
    const queued = await api(context, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'Next workflow input' } });
    assert.equal(queued.status, 202);
    assert.equal(queued.body.queued, true);

    const deliveryId = '11111111-1111-4111-8111-111111111111';
    const traceId = '22222222-2222-4222-8222-222222222222';
    const bridgeStartedAt = '2026-12-05T18:00:00.000Z';
    const machineReceivedAt = '2026-12-05T18:00:00.050Z';
    const res = await event(context, made.id, lead.name, 'turn-ended', {
      delivery_id: deliveryId,
      reading: { account: lead.account, at: new Date().toISOString(), five_hour: 10, week: 20 },
      hook_timing: {
        trace_id: traceId,
        bridge_started_at: bridgeStartedAt,
        machine_received_at: machineReceivedAt,
        receipt_source: 'direct',
        provider: 'codex',
        provider_event: 'agent-turn-complete',
        provider_thread_id: '00000000-0000-4000-8000-000000000101',
        provider_turn_id: '00000000-0000-4000-8000-000000000102',
        secret_prompt: 'must-not-leak',
        synthetic_extra_field: 'must-be-excluded',
      },
    });
    assert.equal(res.status, 202);
    assert.equal(res.body.ok, true);

    await waitForSubmitted(context, lead.name);
    assert.ok(context.machine.sessions.get(lead.name).submits.includes('Next workflow input'));

    const records = await waitForAppliedLines(() => stderr, 1);
    assert.equal(records.length, 1);
    const rec = records[0];
    assert.equal(rec.stage, 'applied');
    assert.equal(rec.session, lead.name);
    assert.equal(rec.delivery_id, deliveryId);
    assert.ok(Number.isFinite(Date.parse(rec.applied_at)));
    assert.equal(rec.trace_id, traceId);
    assert.equal(rec.bridge_started_at, bridgeStartedAt);
    assert.equal(rec.machine_received_at, machineReceivedAt);
    assert.equal(rec.receipt_source, 'direct');
    assert.equal(rec.provider, 'codex');
    assert.equal(rec.provider_event, 'agent-turn-complete');
    assert.equal(rec.provider_thread_id, '00000000-0000-4000-8000-000000000101');
    assert.equal(rec.provider_turn_id, '00000000-0000-4000-8000-000000000102');
    assert.equal(Object.hasOwn(rec, 'secret_prompt'), false);
    assert.equal(Object.hasOwn(rec, 'synthetic_extra_field'), false);
    } finally { context.server.child.stderr.off('data', onStderr); }
  });
});

test('applied trace persists turn end and delivery before next submit even when diagnostic sink stalls or fails', async () => {
  const { createAsyncTraceLogger } = require('../../machine/lib/hook-timing.js');
  for (const mode of ['stall', 'fail', 'sync-throw']) {
    await withContext(async context => {
      const made = await thread(context, { cli: 'codex' });
      let stalled = true;
      const pendingWrites = [];
      const dropped = [];
      const traceLogger = mode === 'sync-throw'
        ? { log() { throw new Error('sync logger failure'); }, flush: async () => {}, stats: () => ({ queued: 0, inFlight: 0, written: 0, dropped: 1 }) }
        : createAsyncTraceLogger({
            maxQueue: 1,
            onDrop: reason => dropped.push(reason),
            write: mode === 'stall'
              ? () => new Promise(resolve => { if (!stalled) resolve(); else pendingWrites.push(resolve); })
              : async () => { throw new Error('sink failed'); },
          });
      const hub = new Hub({ stateDir: context.state, traceLogger });
      const stored = await hub.thread(made.id);
      const lead = stored.sessions[0];
      lead.ready = true;
      lead.turn_ended = false;
      lead._lead_input_enrollment = { state: 'unsupported' };
      lead.queue = [{ text: 'Queued after end.', source: 'user', at: 'q1' }];
      stored.queues[lead.name] = lead.queue;
      await hub.save(stored);

      const deliveryId = '33333333-3333-4333-8333-333333333333';
      let persistedAtSubmit = null;
      let queuedStatsAtSubmit = null;
      const calls = [];
      hub.call = async (...args) => {
        if (args[1] === `/v1/lead-input/${encodeURIComponent(lead.name)}` && args[2] === 'GET') {
          throw Object.assign(new Error('not found'), { status: 404 });
        }
        calls.push(args);
        if (args[1].endsWith('/submit')) {
          persistedAtSubmit = JSON.parse(await fs.readFile(hub.threadPath(made.id), 'utf8'));
          queuedStatsAtSubmit = traceLogger.stats();
        }
        return { ok: true };
      };

      const result = await hub.event({
        thread_id: made.id,
        session: lead.name,
        type: 'turn-ended',
        delivery_id: deliveryId,
        hook_timing: {
          trace_id: '44444444-4444-4444-8444-444444444444',
          bridge_started_at: '2026-12-05T18:01:00.000Z',
          machine_received_at: '2026-12-05T18:01:00.050Z',
          receipt_source: 'raw-spool',
          provider: 'codex',
          provider_event: 'agent-turn-complete',
        },
      });
      assert.deepEqual(result, { ok: true });
      await waitForHubEffect(() => persistedAtSubmit, 'the next submit reads the saved receipt');
      assert.equal(calls.length, 1);
      assert.equal(withoutAppTrailer(calls[0][3].text), 'Queued after end.');
      assert.ok(persistedAtSubmit, 'submit must see persisted thread');
      assert.equal(persistedAtSubmit.sessions[0].turn_ended, true);
      assert.ok(persistedAtSubmit.delivered_ids.includes(deliveryId));
      assert.ok(queuedStatsAtSubmit.queued + queuedStatsAtSubmit.inFlight + queuedStatsAtSubmit.written + queuedStatsAtSubmit.dropped >= 1);

      if (mode === 'stall') {
        // Fill and overflow the bounded queue while stalled; hub.event must still succeed immediately.
        const second = await hub.event({
          thread_id: made.id,
          session: lead.name,
          type: 'turn-ended',
          delivery_id: '55555555-5555-4555-8555-555555555555',
          hook_timing: {
            trace_id: '66666666-6666-4666-8666-666666666666',
            bridge_started_at: '2026-12-05T18:01:01.000Z',
            machine_received_at: '2026-12-05T18:01:01.050Z',
            receipt_source: 'direct',
            provider: 'codex',
            provider_event: 'agent-turn-complete',
          },
        });
        assert.deepEqual(second, { ok: true });
        stalled = false;
        while (pendingWrites.length) pendingWrites.shift()();
      }
      await traceLogger.flush();
      if (mode === 'fail') assert.ok(dropped.includes('write-error'));
    });
  }
});

test('applied trace covers Claude turn-failed and valid limit-hit, and skips invalid limit-hit and unrecognized types', async () => {
  await withContext(async context => {
    let stderr = '';
    const onStderr = chunk => { stderr += chunk; };
    context.server.child.stderr.on('data', onStderr);
    try {
    const made = await thread(context, { cli: 'claude' });
    const lead = made.sessions[0];
    await event(context, made.id, lead.name, 'ready');

    const failId = '77777777-7777-4777-8777-777777777777';
    const failRes = await event(context, made.id, lead.name, 'turn-failed', {
      delivery_id: failId,
      error: 'API error',
      hook_timing: {
        trace_id: '88888888-8888-4888-8888-888888888888',
        bridge_started_at: '2026-12-05T18:02:00.000Z',
        machine_received_at: '2026-12-05T18:02:00.050Z',
        receipt_source: 'direct',
        provider: 'claude',
        provider_event: 'StopFailure',
        provider_session_id: '00000000-0000-4000-8000-000000000201',
      },
    });
    assert.equal(failRes.status, 202);
    const hub = new Hub({ stateDir: context.state });
    await waitForHubEffect(async () => (await hub.thread(made.id)).sent.some(entry =>
      entry.to === lead.name && entry.source === 'app' && entry.text.includes('Carry on from where you stopped')),
    'the carry-on to start');
    assert.equal((await event(context, made.id, lead.name, 'turn-ended')).status, 202);

    const limitId = '99999999-9999-4999-8999-999999999999';
    const limitRes = await event(context, made.id, lead.name, 'limit-hit', {
      delivery_id: limitId,
      limited_until: new Date(Date.now() + 3600_000).toISOString(),
      hook_timing: {
        trace_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        bridge_started_at: '2026-12-05T18:02:05.000Z',
        machine_received_at: '2026-12-05T18:02:05.050Z',
        receipt_source: 'raw-spool',
        provider: 'claude',
        provider_event: 'StopFailure',
        provider_session_id: '00000000-0000-4000-8000-000000000201',
      },
    });
    assert.equal(limitRes.status, 202);

    // Invalid limit-hit (no usable limited_until) and unrecognized type must not trace.
    await event(context, made.id, lead.name, 'limit-hit', {
      delivery_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      limited_until: 'not-a-date',
      hook_timing: {
        trace_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        bridge_started_at: '2026-12-05T18:02:10.000Z',
        machine_received_at: '2026-12-05T18:02:10.050Z',
        receipt_source: 'direct',
        provider: 'claude',
        provider_event: 'StopFailure',
      },
    });
    await event(context, made.id, lead.name, 'unrecognized-event', {
      delivery_id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      hook_timing: {
        trace_id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        bridge_started_at: '2026-12-05T18:02:15.000Z',
        machine_received_at: '2026-12-05T18:02:15.050Z',
        receipt_source: 'direct',
        provider: 'claude',
        provider_event: 'Stop',
      },
    });

    const records = await waitForAppliedLines(() => stderr, 2);
    assert.deepEqual(records.map(r => r.delivery_id), [failId, limitId]);
    assert.deepEqual(records.map(r => r.provider_event), ['StopFailure', 'StopFailure']);
    } finally { context.server.child.stderr.off('data', onStderr); }
  });
});

test('stale end, failure, and limit events do not emit applied trace even when they record side effects', async () => {
  const { createAsyncTraceLogger } = require('../../machine/lib/hook-timing.js');
  await withContext(async context => {
    const lines = [];
    const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
    const { hub, made, lead } = await midTurnFixture(context);
    hub.traceLogger = traceLogger;
    await hub.sendNow(made.id, 'first');

    const baseTiming = {
      trace_id: '12121212-1212-4121-8121-121212121212',
      bridge_started_at: '2026-12-05T18:03:00.000Z',
      machine_received_at: '2026-12-05T18:03:00.050Z',
      receipt_source: 'direct',
    };
    const reading = { account: lead.account, at: new Date().toISOString(), five_hour: 42, week: 55 };
    await hub.event({
      thread_id: made.id,
      session: lead.name,
      type: 'turn-ended',
      turn_end_seq: 7,
      delivery_id: '13131313-1313-4131-8131-131313131313',
      context_tokens: 456,
      reading,
      hook_timing: { ...baseTiming, provider: 'codex', provider_event: 'agent-turn-complete' },
    });
    await hub.event({
      thread_id: made.id,
      session: lead.name,
      type: 'turn-failed',
      turn_end_seq: 6,
      delivery_id: '14141414-1414-4141-8141-141414141414',
      error: 'stale oops',
      hook_timing: { ...baseTiming, provider: 'codex', provider_event: 'agent-turn-complete' },
    });
    await hub.event({
      thread_id: made.id,
      session: lead.name,
      type: 'limit-hit',
      turn_end_seq: 7,
      delivery_id: '15151515-1515-4151-8151-151515151515',
      limited_until: new Date(Date.now() + 3600_000).toISOString(),
      reading,
      hook_timing: { ...baseTiming, provider: 'codex', provider_event: 'agent-turn-complete' },
    });

    await traceLogger.flush();
    assert.equal(lines.length, 0);
    const stored = await hub.thread(made.id);
    assert.equal(stored.sessions[0].turn_ended, false);
    assert.equal(stored.sessions[0].context_tokens, 456);
    assert.ok(stored.sessions[0].queue.some(entry => entry.text === '[wc:from app] Your turn failed before it finished. Carry on from where you stopped.'));
    assert.equal(stored.sessions[0]._stall, undefined);
    assert.equal(stored.cards.some(card => card.kind === 'needs'), false);
  });
});

test('duplicate delivery_id and turn_id do not trace, and native provider IDs do not alter lifecycle or deduplication', async () => {
  const { createAsyncTraceLogger } = require('../../machine/lib/hook-timing.js');
  await withContext(async context => {
    const lines = [];
    const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
    const made = await thread(context, { cli: 'codex' });
    const hub = new Hub({ stateDir: context.state, traceLogger });
    const lead = (await hub.thread(made.id)).sessions[0];

    const d1 = '16161616-1616-4161-8161-161616161616';
    const d2 = '17171717-1717-4171-8171-171717171717';
    const d3 = '18181818-1818-4181-8181-181818181818';
    const timing = {
      trace_id: '19191919-1919-4191-8191-191919191919',
      bridge_started_at: '2026-12-05T18:04:00.000Z',
      machine_received_at: '2026-12-05T18:04:00.050Z',
      receipt_source: 'direct',
      provider: 'codex',
      provider_event: 'agent-turn-complete',
      provider_thread_id: '00000000-0000-4000-8000-000000000301',
      provider_turn_id: '00000000-0000-4000-8000-000000000302',
    };

    assert.deepEqual(await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: d1, turn_id: 5, hook_timing: timing }), { ok: true });
    assert.deepEqual(await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: d1, turn_id: 6, hook_timing: timing }), { ok: true, duplicate: true });
    assert.deepEqual(await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: d2, turn_id: 5, hook_timing: timing }), { ok: true, duplicate: true });
    // Same native provider_turn_id with new delivery_id and higher turn_id is accepted and traced.
    assert.deepEqual(await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: d3, turn_id: 6, hook_timing: timing }), { ok: true });

    await traceLogger.flush();
    const parsed = lines.map(line => JSON.parse(line.slice('hook_timing applied '.length)));
    assert.deepEqual(parsed.map(r => r.delivery_id), [d1, d3]);
    assert.equal(parsed[0].provider_turn_id, '00000000-0000-4000-8000-000000000302');
  });
});

test('applied trace enforces target provider consistency and required UUID/timestamp guards', async () => {
  const { createAsyncTraceLogger } = require('../../machine/lib/hook-timing.js');
  await withContext(async context => {
    const lines = [];
    const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
    const made = await thread(context, { cli: 'codex' });
    const hub = new Hub({ stateDir: context.state, traceLogger });
    const lead = (await hub.thread(made.id)).sessions[0];

    const validTiming = {
      trace_id: '20202020-2020-4202-8202-202020202020',
      bridge_started_at: '2026-12-05T18:05:00.000Z',
      machine_received_at: '2026-12-05T18:05:00.050Z',
      receipt_source: 'direct',
      provider: 'codex',
      provider_event: 'agent-turn-complete',
    };

    // Provider mismatch ('claude' on viewer 'gpt' target)
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: '21212121-2121-4212-8212-212121212121', hook_timing: { ...validTiming, provider: 'claude', provider_event: 'Stop' } });
    // Non-UUID delivery_id
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: 'not-a-uuid', hook_timing: validTiming });
    // Missing machine_received_at
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: '22222222-2222-4222-8222-222222222221', hook_timing: { ...validTiming, machine_received_at: undefined } });
    // Missing trace_id
    await hub.event({ thread_id: made.id, session: lead.name, type: 'turn-ended', delivery_id: '23232323-2323-4232-8232-232323232323', hook_timing: { ...validTiming, trace_id: undefined } });

    await traceLogger.flush();
    assert.equal(lines.length, 0);
  });
});

test('sign-in requests: (1) concurrent retry, (2) dismiss & restart, (5) unknown evidence, (6) supersede, (7) capacity disproval', async (t) => {
  await withContext(async (context) => {
    const balancer = require('../app/balancer.js');
    const settings = require('../app/settings.js');
    const sessions = require('../app/sessions.js');
    const threads = require('../app/threads.js');
    const hub = new Hub({ stateDir: context.state });
    await settings.update(hub, s => {
      s.assistant = 'on';
      s.accounts.push({ id: 'gpt-two', provider: 'gpt', name: 'work', plan: 'unknown', weight: 1, paused: false });
    });
    const machines = await hub.machines();
    const machineKey = Object.keys(machines)[0];
    let mode = 'target-claude';
    t.mock.method(balancer, 'choose', async (_hub, _thread, role) => {
      if (role !== 'lead') return { wait: { provider: null, until: new Date(Date.now() + 60000).toISOString(), reason: 'no account has room' } };
      if (mode === 'target-claude') {
        return {
          wait: { provider: 'claude', until: new Date(Date.now() + 60000).toISOString(), reason: 'no claude account has room' },
          signIn: { target: { provider: 'claude', account: 'default-claude', machine: machineKey }, disproved: false, signedIn: [] },
        };
      }
      if (mode === 'unknown') {
        return {
          wait: { provider: 'claude', until: new Date(Date.now() + 60000).toISOString(), reason: 'no claude account has room' },
          signIn: { target: null, disproved: false, signedIn: [] },
        };
      }
      if (mode === 'supersede-gpt') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: { provider: 'gpt', account: 'gpt-two', machine: machineKey }, disproved: false, signedIn: [] },
        };
      }
      if (mode === 'capacity-disproved') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: null, disproved: true, signedIn: ['default-gpt'] },
        };
      }
      return { wait: { provider: null, until: new Date(Date.now() + 60000).toISOString(), reason: 'no account has room' } };
    });

    const record = threads.emptyThread({ project: '/tmp/signin-lifecycle', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      const current = await hub.thread(record.id);
      await sessions.startSession(hub, current, { role: 'lead', brief: '', tier: 'top' });
    });

    // (1) Concurrent/overlapping retries keep one request card ID and one notice.
    await Promise.all([sessions.retryWaiting(hub), sessions.retryWaiting(hub)]);
    let stored = await hub.thread(record.id);
    const firstCardId = stored.sessions[0].sign_in_request.card_id;
    assert.ok(firstCardId);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'sign_in').length, 1);
    assert.equal(stored._assistant_notices.length, 1);

    // (2) Dismiss closes card, keeps request active across retry and hub restart.
    await hub.dismiss(record.id, firstCardId);
    const restartedHub = new Hub({ stateDir: context.state });
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    const dismissedCard = stored.cards.find(c => c.id === firstCardId);
    assert.equal(dismissedCard.answered, true);
    assert.equal(dismissedCard.resolved_by, 'user');
    assert.equal(stored.sessions[0].sign_in_request.card_id, firstCardId);
    assert.equal(stored.sessions[0].sign_in_request.active, true);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);
    assert.equal(stored._assistant_notices.length, 1);

    // (5) Temporary unknown evidence preserves the active occurrence.
    mode = 'unknown';
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.card_id, firstCardId);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);

    // (6) Superseding a target closes the old card (if open) and creates a new request & notice.
    mode = 'supersede-gpt';
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    const secondCardId = stored.sessions[0].sign_in_request.card_id;
    assert.notEqual(secondCardId, firstCardId);
    const secondCard = stored.cards.find(c => c.id === secondCardId);
    assert.equal(secondCard.answered, false);
    assert.match(secondCard.body, /GPT/);
    assert.match(secondCard.body, /work/);
    assert.match(secondCard.body, /Settings → AI providers → Accounts → Sign in/);
    assert.equal(stored._assistant_notices.length, 2);

    // (7) Another ready account signs in at capacity -> disproved closes the open request.
    mode = 'capacity-disproved';
    await sessions.retryWaiting(restartedHub);
    stored = await restartedHub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, undefined);
    assert.equal(stored.cards.find(c => c.id === secondCardId).answered, true);
    assert.equal(stored.cards.find(c => c.id === secondCardId).resolved_by, 'app');
  });
});

test('sign-in requests: (4) confirmed sign-in before preflight refusal and version mismatch', async (t) => {
  await withContext(async (context) => {
    const balancer = require('../app/balancer.js');
    const sessions = require('../app/sessions.js');
    const threads = require('../app/threads.js');
    const hub = new Hub({ stateDir: context.state });
    const machines = await hub.machines();
    const machineKey = Object.keys(machines)[0];
    let phase = 'wait';
    t.mock.method(balancer, 'choose', async () => {
      if (phase === 'wait') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: { provider: 'gpt', account: 'default-gpt', machine: machineKey }, disproved: false, signedIn: [] },
        };
      }
      return {
        provider: 'gpt',
        account: { id: 'default-gpt', provider: 'gpt', name: 'default' },
        slot: 'heavy',
        signIn: { target: null, disproved: true, signedIn: ['default-gpt'] },
      };
    });

    const record = threads.emptyThread({ project: '/tmp/signin-preflight', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });

    // Preflight refusal after confirmed sign-in: request must already be closed.
    phase = 'select';
    const origCall = hub.call.bind(hub);
    let failMode = 'preflight';
    hub.call = async (machine, route, method, body, ...rest) => {
      if (route === '/v1/preflight' && failMode === 'preflight') {
        const err = new Error('preflight failed');
        err.status = 409;
        err.body = { output: 'refresh failed' };
        throw err;
      }
      if (route === '/v1/status' && failMode === 'version') {
        return { version: '0.0.0-old', commit: '0000000' };
      }
      return origCall(machine, route, method, body, ...rest);
    };

    await assert.rejects(
      hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      }),
      /Codex preflight failed/,
    );
    let stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.blocker_type === 'sign_in').answered, true);

    // Re-create request, then fail on version mismatch (/v1/status outOfDate).
    phase = 'wait';
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    const card2 = stored.sessions[0].sign_in_request.card_id;
    assert.ok(card2);

    phase = 'select';
    failMode = 'version';
    await assert.rejects(
      hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      }),
      /machine service out of date/,
    );
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === card2).answered, true);
  });
});

test('sign-in requests: (8) offline pause/removal/recurrence, (9) rename/collision refresh, (10) local label, (11) terminal/promotion', async (t) => {
  await withContext(async (context) => {
    const balancer = require('../app/balancer.js');
    const settings = require('../app/settings.js');
    const sessions = require('../app/sessions.js');
    const threads = require('../app/threads.js');
    const hub = new Hub({ stateDir: context.state });
    // Register local machine as 'hearth' in machines.json while thread.machine is 'hub'.
    const machines = await hub.machines();
    const firstKey = Object.keys(machines)[0];
    const entry = machines[firstKey];
    await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hearth: { ...entry, name: 'hearth' } }));
    await fs.writeFile(path.join(context.state, 'machine.json'), JSON.stringify({ host: entry.address, port: entry.port, secret_file: entry.secret_file }));
    await settings.update(hub, s => {
      s.assistant = 'on';
      s.accounts.push({ id: 'gpt-work', provider: 'gpt', name: 'work', plan: 'unknown', weight: 1, paused: false });
    });

    const origEligibilityDesc = Object.getOwnPropertyDescriptor(balancer, 'signInEligibility');
    balancer.signInEligibility = async (_hub, thread) => {
      const s = await settings.load(_hub);
      return {
        settings: s,
        machine: 'hearth',
        accounts: s.accounts.filter(a => !a.paused && s.harnesses[a.provider]),
      };
    };
    t.after(() => {
      if (origEligibilityDesc) Object.defineProperty(balancer, 'signInEligibility', origEligibilityDesc);
      else delete balancer.signInEligibility;
    });

    let machineCallsDuringRetry = 0;
    let offline = false;
    const origCall = hub.call.bind(hub);
    hub.call = async (...args) => {
      if (offline) { machineCallsDuringRetry++; throw new Error('ECONNREFUSED'); }
      return origCall(...args);
    };

    let chooseMode = 'target-work';
    t.mock.method(balancer, 'choose', async () => {
      if (chooseMode === 'target-work') {
        return {
          wait: { provider: 'gpt', until: new Date(Date.now() + 60000).toISOString(), reason: 'no gpt account has room' },
          signIn: { target: { provider: 'gpt', account: 'gpt-work', machine: 'hearth' }, disproved: false, signedIn: [] },
        };
      }
      if (chooseMode === 'promote') {
        return {
          provider: 'claude',
          account: { id: 'default-claude', provider: 'claude', name: 'default' },
          slot: 'heavy',
          signIn: { target: null, disproved: false, signedIn: ['default-claude'] },
        };
      }
      return { wait: { provider: null, until: new Date(Date.now() + 60000).toISOString(), reason: 'no account has room' } };
    });

    const record = threads.emptyThread({ project: '/tmp/signin-local', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });

    // (10) Registered local label 'hearth' appears in both card and notice.
    let stored = await hub.thread(record.id);
    const card1 = stored.cards.find(c => c.blocker_type === 'sign_in');
    assert.match(card1.body, /on hearth in Settings → AI providers → Accounts → Sign in/);
    assert.match(stored._assistant_notices[0].text, /on hearth in Settings → AI providers → Accounts → Sign in/);

    // (9) Rename + new collision refreshes active card text without changing ID or duplicating notice.
    await settings.update(hub, s => {
      s.accounts.find(a => a.id === 'gpt-work').name = 'shared';
      s.accounts.push({ id: 'gpt-other', provider: 'gpt', name: 'shared', plan: 'unknown', weight: 1, paused: false });
    });
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.card_id, card1.id);
    const refreshedCard = stored.cards.find(c => c.id === card1.id);
    assert.match(refreshedCard.body, /shared \(gpt-work\)/);
    assert.equal(stored._assistant_notices.length, 1);

    // (8) Dismiss, then pause while machine is offline -> local reconciliation closes occurrence before machine call.
    await hub.dismiss(record.id, card1.id);
    offline = true;
    chooseMode = 'none';
    await settings.update(hub, s => { s.accounts.find(a => a.id === 'gpt-work').paused = true; });
    machineCallsDuringRetry = 0;
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, undefined);

    // Unpause and bring machine back online -> recurrence creates new card ID and new notice.
    offline = false;
    chooseMode = 'target-work';
    await settings.update(hub, s => { s.accounts.find(a => a.id === 'gpt-work').paused = false; });
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    const card2Id = stored.sessions[0].sign_in_request.card_id;
    assert.notEqual(card2Id, card1.id);
    assert.equal(stored._assistant_notices.length, 2);

    // Remove account while offline -> clears occurrence.
    offline = true;
    chooseMode = 'none';
    await settings.update(hub, s => { s.accounts = s.accounts.filter(a => a.id !== 'gpt-work'); });
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === card2Id).answered, true);

    // (11a) Alternate promotion closes request in same save.
    offline = false;
    await settings.update(hub, s => { s.accounts.push({ id: 'gpt-work', provider: 'gpt', name: 'work', plan: 'unknown', weight: 1, paused: false }); });
    chooseMode = 'target-work';
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    const card3Id = stored.sessions[0].sign_in_request.card_id;
    chooseMode = 'promote';
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].status, 'ready');
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === card3Id).answered, true);

    // (11b) Stopping a waiting session closes its sign-in request in same save.
    const record2 = threads.emptyThread({ project: '/tmp/signin-stop', machine: 'hub' });
    await hub.save(record2);
    chooseMode = 'target-work';
    await hub.withThread(record2.id, async () => {
      await sessions.startSession(hub, await hub.thread(record2.id), { role: 'lead', brief: '', tier: 'top' });
    });
    let stoppedStored = await hub.thread(record2.id);
    const stopCardId = stoppedStored.sessions[0].sign_in_request.card_id;
    await hub.withThread(record2.id, async () => {
      const current = await hub.thread(record2.id);
      await sessions.stopManagedSession(hub, current, current.sessions[0]);
    });
    stoppedStored = await hub.thread(record2.id);
    assert.equal(stoppedStored.sessions[0].status, 'stopped');
    assert.equal(stoppedStored.sessions[0].sign_in_request, undefined);
    assert.equal(stoppedStored.cards.find(c => c.id === stopCardId).answered, true);
  });
});

test('sign-in requests: real balancer and fake machine status drive the request and card pair as evidence changes', async (t) => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    const entry = Object.values(await hub.machines())[0];
    // Registry key 'hearth' differs from the entry's own name; the key is the label.
    await fs.writeFile(hub.state.machinesPath, JSON.stringify({ hearth: { ...entry, name: 'Hearth Box' } }));
    await fs.writeFile(path.join(context.state, 'machine.json'), JSON.stringify({ host: entry.address, port: entry.port, secret_file: entry.secret_file }));
    await settings.update(hub, (s) => {
      s.assistant = 'on';
      s.lead_order = ['claude', 'gpt'];
    });
    const status = context.machine.status;
    const evidence = ({ claudeTool = 'ready', claude = 'signed_out', gpt = 'signed_out' }) => {
      status.claude = { installed: true, logged_in: claude === 'signed_in', tool_observation: claudeTool };
      status.codex = { installed: true, logged_in: gpt === 'signed_in', tool_observation: 'ready' };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', logged_in: claude === 'signed_in', login_observation: claude },
        { id: 'default-gpt', cli: 'codex', logged_in: gpt === 'signed_in', login_observation: gpt },
      ];
      usage.clearCache(hub);
    };
    const request = async (id) => {
      const stored = await hub.thread(id);
      const req = stored.sessions[0].sign_in_request;
      return { stored, req, card: req && stored.cards.find((c) => c.id === req.card_id) };
    };

    evidence({});
    const record = threads.emptyThread({ project: '/tmp/signin-integrated', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });
    let seen = await request(record.id);
    assert.equal(seen.stored.sessions[0].status, 'waiting');
    assert.deepEqual({ provider: seen.req.provider, account: seen.req.account, machine: seen.req.machine }, { provider: 'claude', account: 'default-claude', machine: 'hearth' });
    assert.match(seen.card.body, /default on hearth in Settings/);
    assert.doesNotMatch(seen.card.body, /Hearth Box/);
    assert.equal(seen.stored._assistant_notices.length, 1);
    const firstCard = seen.card.id;

    // The same evidence again keeps the same pair and adds no notice.
    usage.clearCache(hub);
    await sessions.retryWaiting(hub);
    seen = await request(record.id);
    assert.equal(seen.card.id, firstCard);
    assert.equal(seen.stored._assistant_notices.length, 1);

    // The claude tool goes missing: the target moves to gpt, the old card closes, a new pair appears.
    evidence({ claudeTool: 'missing' });
    await sessions.retryWaiting(hub);
    seen = await request(record.id);
    assert.deepEqual({ provider: seen.req.provider, account: seen.req.account }, { provider: 'gpt', account: 'default-gpt' });
    assert.notEqual(seen.card.id, firstCard);
    assert.equal(seen.stored.cards.find((c) => c.id === firstCard).answered, true);
    assert.equal(seen.stored.cards.filter((c) => c.blocker_type === 'sign_in' && !c.answered).length, 1);
    assert.match(seen.card.body, /on hearth in Settings/);
    assert.equal(seen.stored._assistant_notices.length, 2);

    // gpt signs in and has room: the lead starts and the request closes with its card.
    evidence({ claudeTool: 'missing', gpt: 'signed_in' });
    await sessions.retryWaiting(hub);
    seen = await request(record.id);
    assert.notEqual(seen.stored.sessions[0].status, 'waiting');
    assert.equal(seen.req, undefined);
    assert.equal(seen.stored.cards.filter((c) => c.blocker_type === 'sign_in' && !c.answered).length, 0);
  });
});

test('sign-in requests: fresh fallback selection clears the request before preflight refusal', async (t) => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    const status = context.machine.status;

    await settings.update(hub, (s) => {
      s.assistant = 'on';
      s.lead_order = ['claude', 'gpt'];
    });
    const evidence = (claude, gpt, gptLoggedIn = gpt === 'signed_in') => {
      status.claude = { installed: true, logged_in: claude === 'signed_in', tool_observation: 'ready' };
      status.codex = { installed: true, logged_in: gptLoggedIn, tool_observation: 'ready' };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: claude },
        { id: 'default-gpt', cli: 'codex', login_observation: gpt },
      ];
      usage.clearCache(hub);
    };

    evidence('signed_out', 'signed_out');
    const record = threads.emptyThread({ project: '/tmp/signin-fallback', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => {
      await sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' });
    });
    const waiting = await hub.thread(record.id);
    const request = waiting.sessions[0].sign_in_request;
    assert.equal(request.account, 'default-claude');
    assert.equal(waiting.cards.find(c => c.id === request.card_id).answered, false);

    const now = new Date();
    await usage.record(hub, {
      account: 'default-claude',
      at: now.toISOString(),
      five_hour: { used: 100, resets_at: new Date(now.getTime() + 3600000).toISOString() },
    });
    // The original selection sees an admissible GPT account, and only unknown explicit evidence
    // for it. While that preflight is running, Claude signs in but has no room to start.
    evidence('signed_out', undefined, true);
    const originalCall = hub.call.bind(hub);
    t.mock.method(hub, 'call', async (machine, route, ...args) => {
      if (route === '/v1/preflight') {
        evidence('signed_in', undefined, true);
        throw new Error('fixture preflight refusal');
      }
      return originalCall(machine, route, ...args);
    });
    await assert.rejects(hub.withThread(record.id, async () => {
      const current = await hub.thread(record.id);
      const target = current.sessions[0];
      await sessions.startSession(hub, current, { ...target.pending_start, _waiting: target });
    }), /Codex preflight failed/);

    const stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === request.card_id).answered, true);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'codex_preflight' && !c.answered).length, 1);
  });
});

test('sign-in requests: fallback closes a different explicit target without offering it until retry', async (t) => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    const status = context.machine.status;
    await settings.update(hub, s => { s.assistant = 'on'; s.lead_order = ['claude', 'gpt']; });
    const evidence = (gpt, gptLoggedIn) => {
      status.claude = { installed: true, logged_in: false, tool_observation: 'ready' };
      status.codex = { installed: true, logged_in: gptLoggedIn, tool_observation: 'ready' };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', login_observation: gpt },
      ];
      usage.clearCache(hub);
    };
    evidence('signed_out', false);
    const record = threads.emptyThread({ project: '/tmp/signin-fallback-target', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' }));
    const initial = await hub.thread(record.id);
    const request = initial.sessions[0].sign_in_request;
    assert.equal(request.account, 'default-claude');
    const now = new Date();
    await usage.record(hub, { account: 'default-claude', at: now.toISOString(), five_hour: { used: 100, resets_at: new Date(now.getTime() + 3600000).toISOString() } });
    evidence(undefined, true);
    const originalCall = hub.call.bind(hub);
    t.mock.method(hub, 'call', async (machine, route, ...args) => {
      if (route === '/v1/preflight') {
        evidence('signed_out', false);
        throw new Error('fixture preflight refusal');
      }
      return originalCall(machine, route, ...args);
    });
    await assert.rejects(hub.withThread(record.id, async () => {
      const current = await hub.thread(record.id);
      await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
    }), /Codex preflight failed/);
    let stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === request.card_id).answered, true);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'sign_in').length, 1);
    assert.equal(stored.cards.filter(c => c.blocker_type === 'codex_preflight' && !c.answered).length, 1);
    await sessions.retryWaiting(hub);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.account, 'default-gpt');
    assert.notEqual(stored.sessions[0].sign_in_request.card_id, request.card_id);
  });
});

test('sign-in requests: suppressed fallback retains the same target and unknown evidence', async () => {
  const { reconcileSelection } = require('../app/signin-requests.js');
  const target = { provider: 'claude', account: 'default-claude', machine: 'hub' };
  const waiting = { sign_in_request: { ...target, card_id: 'card', active: true } };
  const thread = { cards: [{ id: 'card', answered: false }] };
  for (const selection of [{ wait: {}, signIn: { target } }, { wait: {}, signIn: {} }]) {
    assert.deepEqual(await reconcileSelection({}, thread, waiting, selection, { offerRequest: false }), { changed: false });
    assert.equal(waiting.sign_in_request.card_id, 'card');
    assert.equal(thread.cards[0].answered, false);
  }
});

test('sign-in requests: unavailable target clears despite unknown fallback, while unknown target remains', async () => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    await settings.update(hub, s => { s.lead_order = ['claude', 'gpt']; });
    const status = context.machine.status;
    const evidence = (claudeTool, gptTool) => {
      status.claude = { installed: claudeTool !== 'missing', logged_in: false, tool_observation: claudeTool };
      status.codex = { installed: true, logged_in: false, tool_observation: gptTool };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', login_observation: 'signed_out' },
      ];
      usage.clearCache(hub);
    };
    for (const unavailable of ['missing', 'outdated']) {
      evidence('ready', 'ready');
      const record = threads.emptyThread({ project: `/tmp/signin-${unavailable}`, machine: 'hub' });
      await hub.save(record);
      await hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' }));
      let stored = await hub.thread(record.id);
      const cardId = stored.sessions[0].sign_in_request.card_id;
      evidence('failed', 'ready');
      await hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      });
      stored = await hub.thread(record.id);
      assert.equal(stored.sessions[0].sign_in_request.card_id, cardId);
      assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);
      evidence(unavailable, 'failed');
      await hub.withThread(record.id, async () => {
        const current = await hub.thread(record.id);
        await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
      });
      stored = await hub.thread(record.id);
      const publicSession = sessions.publicSession(stored.sessions[0]);
      assert.equal(stored.sessions[0].sign_in_request, undefined);
      assert.equal(stored.cards.find(c => c.id === cardId).answered, true);
      assert.equal(publicSession.waiting_for_sign_in, undefined);
      assert.equal(publicSession.waiting_reason, 'no account has room');
    }
  });
});

test('sign-in requests: capacity loss clears the target despite an unknown fallback and can recur', async () => {
  await withContext(async (context) => {
    const sessions = require('../app/sessions.js');
    const settings = require('../app/settings.js');
    const threads = require('../app/threads.js');
    const usage = require('../app/usage.js');
    const hub = new Hub({ stateDir: context.state });
    await settings.update(hub, s => { s.lead_order = ['claude', 'gpt']; });
    const status = context.machine.status;
    const evidence = (gptTool) => {
      status.claude = { installed: true, logged_in: false, tool_observation: 'ready' };
      status.codex = { installed: true, logged_in: false, tool_observation: gptTool };
      status.accounts = [
        { id: 'default-claude', cli: 'claude', login_observation: 'signed_out' },
        { id: 'default-gpt', cli: 'codex', login_observation: 'signed_out' },
      ];
      usage.clearCache(hub);
    };
    const retry = async (id) => hub.withThread(id, async () => {
      const current = await hub.thread(id);
      await sessions.startSession(hub, current, { ...current.sessions[0].pending_start, _waiting: current.sessions[0] });
    });
    evidence('ready');
    const record = threads.emptyThread({ project: '/tmp/signin-capacity', machine: 'hub' });
    await hub.save(record);
    await hub.withThread(record.id, async () => sessions.startSession(hub, await hub.thread(record.id), { role: 'lead', brief: '', tier: 'top' }));
    let stored = await hub.thread(record.id);
    const cardId = stored.sessions[0].sign_in_request.card_id;
    evidence('failed');
    await retry(record.id);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.card_id, cardId);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, true);
    await usage.record(hub, { account: 'default-claude', at: new Date().toISOString(), week: { used: 100, resets_at: new Date(Date.now() + 3600000).toISOString() } });
    usage.clearCache(hub);
    await retry(record.id);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request, undefined);
    assert.equal(stored.cards.find(c => c.id === cardId).answered, true);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_for_sign_in, undefined);
    assert.equal(sessions.publicSession(stored.sessions[0]).waiting_reason, 'no account has room');
    await usage.record(hub, { account: 'default-claude', at: new Date(Date.now() + 1000).toISOString(), week: { used: 0, resets_at: new Date(Date.now() + 3600000).toISOString() } });
    evidence('ready');
    await retry(record.id);
    stored = await hub.thread(record.id);
    assert.equal(stored.sessions[0].sign_in_request.account, 'default-claude');
    assert.notEqual(stored.sessions[0].sign_in_request.card_id, cardId);
  });
});

test('usage event receipt time is captured before waiting for the thread lock', async (t) => {
  const now = Date.now(); t.mock.timers.enable({ apis: ['Date'], now });
  const hub = new Hub({ stateDir: await makeTemp('hub-receipt-') }); await hub.state.init();
  const sessions = require('../app/sessions.js');
  const originalEvent = sessions.event, originalRetry = sessions.retryWaiting;
  let received;
  try {
    sessions.event = async (_hub, _payload, receipt) => { received = receipt; return {}; };
    sessions.retryWaiting = async () => {};
    hub.withThread = async (_id, callback) => { t.mock.timers.setTime(now + 60000); return callback(); };
    await hub.event({ thread_id: 'queued', reading: { account: 'default-gpt' } });
    assert.equal(received, new Date(now).toISOString());
  } finally { sessions.event = originalEvent; sessions.retryWaiting = originalRetry; }
});

test('steady-state private-secret, queue-retry, quiet, live-restart, and pollDead ticks do zero archive reads above cache capacity', async () => {
  const dir = await makeTemp('hub-steady-archive-');
  const hub = new Hub({ stateDir: dir, maxCacheEntries: 5 });
  await hub.state.init();

  await hub.save({
    id: 'active-hot',
    title: 'Active Hot',
    archived: false,
    machine: 'hub',
    sessions: [{ name: 'wc-active-lead', role: 'lead', live: true, status: 'ready', queue: [] }],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  for (let i = 0; i < 12; i += 1) {
    await fs.writeFile(
      hub.threadPath(`archived-${i}`),
      JSON.stringify({
        id: `archived-${i}`,
        title: `Archived ${i}`,
        archived: true,
        machine: 'hub',
        sessions: [{ name: `s-${i}`, role: 'lead', live: false, status: 'ended', queue: [{ text: 'old' }] }],
        private_secret_admissions: { a1: { admission_id: 'a1', state: 'waiting' } },
        cards: [],
        pinned: {},
        queues: {},
        sent: [],
      }),
    );
  }

  let listedCalls = 0;
  hub.call = async (machine, route, method) => {
    if (machine === 'hub' && route === '/v1/sessions' && method === 'GET') {
      listedCalls += 1;
      return [{ name: 'wc-active-lead', running: true, cli_session_id: 'remote-cli-1' }];
    }
    return {};
  };

  await hub.init();
  // One warm pollDead populates remote metadata on active-hot so steady-state pollDead is a pure read check.
  await hub.pollDead();
  assert.equal((await hub.threadSnapshot('active-hot')).sessions[0].cli_session_id, 'remote-cli-1');

  let readdirs = 0;
  let archiveStats = 0;
  let archiveReads = 0;
  let activeReads = 0;
  const origReaddir = fs.readdir;
  const origStat = fs.stat;
  const origRead = fs.readFile;
  fs.readdir = async (...args) => {
    if (String(args[0]).startsWith(hub.threadsDir)) readdirs += 1;
    return origReaddir(...args);
  };
  fs.stat = async (...args) => {
    const target = String(args[0]);
    if (target.startsWith(hub.threadsDir) && !target.endsWith('/active-hot.json')) archiveStats += 1;
    return origStat(...args);
  };
  fs.readFile = async (...args) => {
    const target = String(args[0]);
    if (target.startsWith(hub.threadsDir)) {
      if (target.endsWith('/active-hot.json')) activeReads += 1;
      else archiveReads += 1;
    }
    return origRead(...args);
  };

  try {
    const beforeListed = listedCalls;
    await require('../app/private-secrets.js').reconcileAll(hub);
    await hub.retryQueues();
    await require('../app/quiet.js').checkQuiet(hub);
    await require('../app/live-restart.js').reconcilePending(hub);
    // The four work-indexed sweeps touch neither the archive nor the idle active thread.
    assert.equal(activeReads, 0);

    await hub.pollDead();

    assert.equal(listedCalls, beforeListed + 1);
    assert.equal(readdirs, 0);
    assert.equal(archiveStats, 0);
    assert.equal(archiveReads, 0);
    // pollDead locks and reads only non-archived threads (1 active thread, 0 archived threads).
    assert.equal(activeReads, 1);
    assert.ok(hub.state.threadCache.size <= 5);
    const readsBeforeHotSnap = activeReads;
    assert.equal((await hub.threadSnapshot('active-hot')).title, 'Active Hot');
    assert.equal(activeReads, readsBeforeHotSnap);
  } finally {
    fs.readdir = origReaddir;
    fs.stat = origStat;
    fs.readFile = origRead;
    await hub.close();
  }
});

test('pollDead processes archived explicit post_verify cancellations without scanning idle archive', async () => {
  const dir = await makeTemp('hub-polldead-pv-cancel-');
  const hub = new Hub({ stateDir: dir, maxCacheEntries: 4 });
  await hub.state.init();

  for (let i = 0; i < 10; i += 1) {
    await fs.writeFile(
      hub.threadPath(`idle-arch-${i}`),
      JSON.stringify({
        id: `idle-arch-${i}`,
        archived: true,
        machine: 'hub',
        sessions: [{ name: `s-${i}`, role: 'lead', live: false, status: 'ended' }],
        cards: [],
        pinned: {},
        queues: {},
        sent: [],
      }),
    );
  }
  const verifier = { name: 'pv-1', session_instance: 'pv-1-instance', pane_generation: 1 };
  await hub.save({
    id: 'arch-cancel',
    archived: true,
    machine: 'hub',
    sessions: [
      { ...verifier, role: 'verifier', live: true, status: 'ready', post_verify_card: 'card-1', post_verify_cancel_pending: true, unanswered_start: { body: {} }, queue: [] },
    ],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });

  const deletes = [];
  hub.call = async (_machine, route, method) => {
    if (method === 'DELETE') {
      deletes.push(route);
      return { ok: true };
    }
    assert.equal(route, '/v1/sessions');
    return [{ ...verifier, thread_id: 'arch-cancel', managed: true, running: !deletes.length }];
  };

  await hub.init();

  let readdirs = 0;
  let idleArchiveReads = 0;
  const origReaddir = fs.readdir;
  const origRead = fs.readFile;
  fs.readdir = async (...args) => {
    if (String(args[0]).startsWith(hub.threadsDir)) readdirs += 1;
    return origReaddir(...args);
  };
  fs.readFile = async (...args) => {
    const target = String(args[0]);
    if (target.startsWith(hub.threadsDir) && target.includes('idle-arch-')) idleArchiveReads += 1;
    return origRead(...args);
  };

  try {
    await hub.pollDead();
    assert.equal(readdirs, 0);
    assert.equal(idleArchiveReads, 0);
    assert.deepEqual(deletes, ['/v1/sessions/pv-1']);
    const after = await hub.thread('arch-cancel');
    assert.equal(after.sessions[0].live, false);
    assert.equal(after.sessions[0].post_verify_cancel_pending, undefined);
    assert.equal(hub.threadWork.has('post_verify_cancel', 'arch-cancel'), false);
  } finally {
    fs.readdir = origReaddir;
    fs.readFile = origRead;
    await hub.close();
  }
});

test('scheduled queue, quiet, private-secret, and poll timers enforce non-overlap with failing and slow siblings and scope 404 pruning', async () => {
  const dir = await makeTemp('hub-scheduled-nonoverlap-');
  const intervals = new Map();
  const origSetInterval = global.setInterval;
  global.setInterval = (fn, ms) => {
    const handle = origSetInterval(fn, ms);
    if (!intervals.has(ms)) intervals.set(ms, []);
    intervals.get(ms).push(fn);
    return handle;
  };
  const hub = new Hub({ stateDir: dir, queueRetryInterval: 5123 });
  hub.privateSecretInterval = 3123;
  let slowQueueEntered, releaseSlowQueue;
  let slowSecretEntered, releaseSlowSecret;
  let slowPollEntered, releaseSlowPoll;
  try {
    await hub.state.init();
    await hub.save({
      id: 'fail-cand',
      archived: false,
      machine: 'missing-machine',
      sessions: [
        { name: 'w-fail', role: 'worker', live: true, ready: true, turn_ended: true, started_by: 'lead', owes_reply: true, quiet_check_at: '2020-01-01T00:00:00Z', queue: [{ text: 'hi' }] },
      ],
      private_secret_admissions: {
        a1: { admission_id: 'a1', state: 'waiting', machine: 'missing-machine', dispatch: { instance: 'i1', broker_deadline: 9999999999999 } },
      },
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });
    await hub.save({
      id: 'slow-cand',
      archived: false,
      machine: 'hub',
      sessions: [
        { name: 'w-slow', role: 'worker', live: true, ready: true, turn_ended: true, started_by: 'lead', owes_reply: true, quiet_check_at: '2020-01-01T00:00:00Z', queue: [{ text: 'slow' }] },
      ],
      private_secret_admissions: {
        a2: { admission_id: 'a2', state: 'waiting', machine: 'hub', dispatch: { instance: 'i2', broker_deadline: 9999999999999 } },
      },
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });

    const slowQueueStarted = new Promise((r) => { slowQueueEntered = r; });
    const slowQueueGate = new Promise((r) => { releaseSlowQueue = r; });
    const slowSecretStarted = new Promise((r) => { slowSecretEntered = r; });
    const slowSecretGate = new Promise((r) => { releaseSlowSecret = r; });
    const slowPollStarted = new Promise((r) => { slowPollEntered = r; });
    const slowPollGate = new Promise((r) => { releaseSlowPoll = r; });

    let holdSlow = false;
    let queueSubmits = 0;
    let secretCalls = 0;
    let pollCalls = 0;
    hub.client.privateSecret = async (machine) => {
      if (machine === 'missing-machine') {
        const err = new Error('unknown machine');
        err.status = 404;
        throw err;
      }
      secretCalls += 1;
      if (holdSlow) {
        slowSecretEntered();
        await slowSecretGate;
      }
      return { ok: true, instance: 'i2', state: 'pending', code: '1234' };
    };
    hub.call = async (machine, route, method) => {
      if (method === 'GET' && /^\/v1\/sessions\/[^/]+\/message-start\/v1\/capability$/.test(route)) throw Object.assign(new Error('not found'), { status: 404 });
      if (machine === 'missing-machine') {
        const err = new Error('unknown machine');
        err.status = 404;
        throw err;
      }
      if (route.includes('/submit')) {
        queueSubmits += 1;
        if (holdSlow) {
          slowQueueEntered();
          await slowQueueGate;
        }
        return {};
      }
      if (route === '/v1/sessions' && method === 'GET') {
        pollCalls += 1;
        if (holdSlow) {
          slowPollEntered();
          await slowPollGate;
        }
        return [{ name: 'w-slow', running: true }];
      }
      return {};
    };

    await hub.init();
    await hub.privateSecretPromise;
    holdSlow = true;
    queueSubmits = 0;
    secretCalls = 0;
    pollCalls = 0;

    // Non-thread 404 from missing-machine must not prune fail-cand from threadWork.
    const queueTick = intervals.get(5123)[0];
    const secretTick = intervals.get(3123)[0];
    const pollTick = intervals.get(10_000)[0];

    queueTick();
    await slowQueueStarted;
    assert.equal(hub.queueRetryRuns.size, 1);
    queueTick();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(queueSubmits, 1);
    releaseSlowQueue();
    await Promise.all(hub.queueRetryRuns);

    secretTick();
    await slowSecretStarted;
    assert.ok(hub.privateSecretPromise);
    secretTick();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(secretCalls, 1);
    releaseSlowSecret();
    await hub.privateSecretPromise;

    pollTick();
    await slowPollStarted;
    assert.equal(hub.pollRuns.size, 1);
    pollTick();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(pollCalls, 1);
    releaseSlowPoll();
    await Promise.all(hub.pollRuns);

    await hub.close();

    assert.equal(hub.threadWork.has('queue_retry', 'fail-cand'), true);
    assert.equal(hub.threadWork.has('private_secret', 'fail-cand'), true);
  } finally {
    releaseSlowQueue?.();
    releaseSlowSecret?.();
    releaseSlowPoll?.();
    global.setInterval = origSetInterval;
    await hub.close();
  }
});

test('state deleteThread fires afterThreadDelete and removes thread from threadWork', async () => {
  const dir = await makeTemp('hub-delete-signal-');
  const hub = new Hub({ stateDir: dir });
  await hub.state.init();
  await hub.save({
    id: 'doomed',
    archived: false,
    machine: 'hub',
    sessions: [],
    asides: [],
    pending_cancels: ['turn-1'],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  assert.equal(hub.threadWork.has('aside_cancel', 'doomed'), true);

  const deleted = [];
  const prevDelete = hub.state.afterThreadDelete;
  hub.state.afterThreadDelete = (id) => {
    deleted.push(id);
    prevDelete?.(id);
  };

  await hub.state.deleteThread('doomed');
  assert.deepEqual(deleted, ['doomed']);
  assert.equal(hub.threadWork.has('aside_cancel', 'doomed'), false);
  await hub.close();
});

test('live HTTP GET /threads/:id/chat supports ETag 304, auth/404 guards, stub fields, and cross-thread dependencies', async () => {
  const binDir = await makeTemp('hub-fake-gh-');
  await fs.writeFile(
    path.join(binDir, 'gh'),
    `#!/bin/sh
case "$3" in
  */42) B=$(cat "${binDir}/b42"); O="${'a'.repeat(40)}" ;;
  */43) B=$(cat "${binDir}/b43"); O="${'b'.repeat(40)}" ;;
  *) B="main"; O="${'0'.repeat(40)}" ;;
esac
echo "{\\"number\\":42,\\"title\\":\\"PR\\",\\"state\\":\\"OPEN\\",\\"mergeStateStatus\\":\\"CLEAN\\",\\"statusCheckRollup\\":[],\\"author\\":{\\"login\\":\\"u\\"},\\"headRefName\\":\\"$B\\",\\"headRefOid\\":\\"$O\\",\\"baseRefName\\":\\"main\\",\\"isCrossRepository\\":false,\\"isDraft\\":false}"
`,
    { mode: 0o755 },
  );
  await withContext(async (context) => {
    const fetchChat = async (id, { token = context.server.token, ifNoneMatch } = {}) => {
      const url = new URL(`${context.server.url}/api/threads/${id}/chat`);
      if (token) url.searchParams.set('token', token);
      const headers = {};
      if (ifNoneMatch !== undefined) headers['if-none-match'] = ifNoneMatch;
      const res = await fetch(url, { headers });
      const buf = Buffer.from(await res.arrayBuffer());
      return {
        status: res.status,
        headers: res.headers,
        body: buf,
        json: buf.length ? JSON.parse(buf.toString('utf8')) : null,
      };
    };

    const parent = await thread(context, { title: 'Parent' });
    await fs.writeFile(path.join(binDir, 'b42'), `wc/${parent.id}`);
    const parentLead = parent.sessions[0].name;
    const stubCardRes = await card(context, parent.id, parentLead, {
      kind: 'stub',
      title: 'Stub Child',
      summary: 'Follow-up work',
      depends_on_parent: false,
    });
    assert.equal(stubCardRes.status, 202);
    const listRes = await api(context, '/threads');
    const childId = listRes.body.threads.find((t) => t.parent === parent.id)?.id;
    assert.ok(childId);

    // 1. Ordinary one-shot GET returns 200 with ETag, no-store, stub fields, and no private keys
    const r1 = await fetchChat(childId);
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('cache-control'), 'no-store');
    assert.match(r1.headers.get('content-type') || '', /^application\/json/);
    const etag1 = r1.headers.get('etag');
    assert.ok(etag1);
    assert.equal(r1.json.thread.stub_text, 'Follow-up work');
    assert.deepEqual(r1.json.thread.stub_attachments, []);
    assert.equal(r1.json.thread._live_restart, undefined);
    assert.equal(r1.json.thread._assistant_notices, undefined);
    assert.equal(r1.json.thread.parent_pr_url, null);

    // 2. Repeated poll with matching If-None-Match returns empty 304
    const r2 = await fetchChat(childId, { ifNoneMatch: etag1 });
    assert.equal(r2.status, 304);
    assert.equal(r2.headers.get('cache-control'), 'no-store');
    assert.equal(r2.headers.get('etag'), etag1);
    assert.equal(r2.body.length, 0);

    // 3. Bad auth and missing thread never return 304 even with matching/wildcard If-None-Match
    const badAuth = await fetchChat(childId, { token: 'wrong-token', ifNoneMatch: '*' });
    assert.ok(badAuth.status === 401 || badAuth.status === 403);
    const missing = await fetchChat('no-such-thread', { ifNoneMatch: '*' });
    assert.equal(missing.status, 404);

    // 4. Cross-thread dependency (parent done card PR) invalidates child without writing child
    const doneRes = await card(context, parent.id, parentLead, {
      kind: 'done',
      title: 'Parent finished.',
      can_do: ['Merge'],
      left_as_is: ['None'],
      pr_url: 'https://github.com/o/r/pull/42',
      head: 'a'.repeat(40),
    });
    assert.equal(doneRes.status, 202, JSON.stringify(doneRes.body));
    const r3 = await fetchChat(childId, { ifNoneMatch: etag1 });
    assert.equal(r3.status, 200);
    assert.equal(r3.json.thread.parent_pr_url, 'https://github.com/o/r/pull/42');
    const r4 = await fetchChat(childId, { ifNoneMatch: r3.headers.get('etag') });
    assert.equal(r4.status, 304);
    assert.equal(r4.body.length, 0);

    // 5. Cross-thread assistant notice write and deletion without writing assistant thread
    await api(context, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
    const assistantRes = await api(context, '/assistant');
    assert.equal(assistantRes.status, 200);
    const assistantId = assistantRes.body.thread;
    const a1 = await fetchChat(assistantId);
    assert.equal(a1.status, 200);
    const aEtag1 = a1.headers.get('etag');
    const a2 = await fetchChat(assistantId, { ifNoneMatch: aEtag1 });
    assert.equal(a2.status, 304);

    const src = await thread(context, { title: 'Notice Source' });
    await fs.writeFile(path.join(binDir, 'b43'), `wc/${src.id}`);
    const srcDone = await card(context, src.id, src.sessions[0].name, {
      kind: 'done',
      title: 'Source done.',
      can_do: ['Merge'],
      left_as_is: ['None'],
      pr_url: 'https://github.com/o/r/pull/43',
      head: 'b'.repeat(40),
    });
    assert.equal(srcDone.status, 202);
    const a3 = await fetchChat(assistantId, { ifNoneMatch: aEtag1 });
    assert.equal(a3.status, 200);
    assert.ok(a3.json.items.some((item) => item.type === 'notice' && item.thread === src.id));
    const aEtag2 = a3.headers.get('etag');
    const a4 = await fetchChat(assistantId, { ifNoneMatch: aEtag2 });
    assert.equal(a4.status, 304);
    assert.equal(a4.body.length, 0);
  }, { env: { PATH: `${binDir}:${process.env.PATH}` } });
});

test('Hub conditionalChat skips assembly/serialization on repeated large 304s, preserves handoff/transcript locks, and cleans up on close', async () => {
  const { PassThrough } = require('node:stream');
  const chatModule = require('../app/chat.js');
  const chatCacheModule = require('../app/chat-cache.js');
  const { handle: handleRoute } = require('../app/routes.js');
  const dir = await makeTemp('hub-cond-chat-');
  const worktree = path.join(dir, 'repo');
  await fs.mkdir(path.join(worktree, 'docs', 'plans', 'large-slug'), { recursive: true });
  await fs.writeFile(path.join(worktree, 'docs', 'plans', 'large-slug', 'PLAN.md'), '---\nstatus: planning\n---\n');
  const hub = new Hub({ stateDir: dir });

  const largeLines = Array.from({ length: 200 }, (_, i) => JSON.stringify({
    type: 'user',
    origin: { kind: 'human' },
    timestamp: `2026-01-01T00:00:${String(i % 60).padStart(2, '0')}Z`,
    message: { content: `msg-${i}-${'x'.repeat(200)}` },
  })).join('\n');

  await hub.save({
    id: 'large-t',
    archived: false,
    machine: 'm',
    project: worktree,
    worktree,
    slug: 'large-slug',
    sessions: [{ name: 'wc-large-t-lead', role: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01T00:00:00Z' }],
    asides: [],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  await hub.save({
    id: 'assistant-t',
    assistant: true,
    archived: false,
    machine: 'm',
    sessions: [],
    asides: [],
    cards: [],
    pinned: {},
    queues: {},
    sent: [],
  });
  for (let i = 0; i < 10; i++) {
    await hub.save({
      id: `arch-${i}`,
      archived: true,
      machine: 'm',
      sessions: [],
      asides: [],
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });
  }

  await hub.init();
  assert.equal(hub.assistantNotices.isReady(), true);

  hub.call = async (_m, route) => (
    route.includes('?known=g1:') ? { unchanged: true, gen: 'g1', end: 200 } : { gen: 'g1', end: 200, data: largeLines }
  );

  let assembleCount = 0;
  let serializeCount = 0;
  let chatThreadLockCount = 0;
  let transcriptReadLockCount = 0;
  const origAssemble = chatModule.assembleChatFromDeps;
  const origSerialize = chatCacheModule.serializeChatResponse;
  const origWithChatThread = hub.withChatThread.bind(hub);
  const origWithTranscriptRead = hub.withTranscriptRead.bind(hub);
  hub.withChatThread = (id, op) => { chatThreadLockCount += 1; return origWithChatThread(id, op); };
  hub.withTranscriptRead = (id, op) => { transcriptReadLockCount += 1; return origWithTranscriptRead(id, op); };

  const invoke = async (id, ifNoneMatch) => {
    const req = Object.assign(new PassThrough(), {
      method: 'GET',
      headers: ifNoneMatch ? { 'if-none-match': ifNoneMatch } : {},
    });
    req.end();
    let status = 0;
    let headers = {};
    const chunks = [];
    const res = {
      writeHead(code, hdrs) { status = code; headers = hdrs; },
      end(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)); },
    };
    await handleRoute(hub, req, res, new URL(`http://127.0.0.1/wheelchair/api/threads/${id}/chat`));
    return { status, headers, body: Buffer.concat(chunks) };
  };

  try {
    // Spy on hub.chatCache / conditionalChat via hub.conditionalChat
    const origCond = hub.conditionalChat.bind(hub);
    hub.conditionalChat = async (id, opts) => {
      const res = await origCond(id, opts);
      if (!res.cacheHit && res.status === 200) assembleCount += 1;
      if (res.status === 200 && !res.cacheHit) serializeCount += 1;
      return res;
    };

    const first = await invoke('large-t');
    assert.equal(first.status, 200);
    assert.equal(assembleCount, 1);
    assert.equal(serializeCount, 1);
    assert.equal(transcriptReadLockCount, 1);
    assert.equal(chatThreadLockCount, 0);

    for (let i = 0; i < 5; i++) {
      const hit = await invoke('large-t', first.headers.etag);
      assert.equal(hit.status, 304);
      assert.equal(hit.body.length, 0);
    }
    assert.equal(assembleCount, 1);
    assert.equal(serializeCount, 1);

    // Preserves withChatThread when runningHandoffOps has id
    hub.handoffStatus.set('large-t', { branch: 'wc/large-t', repository: 'github.com/o/r', dirty: true });
    const withHandoffStatus = await invoke('large-t', first.headers.etag);
    assert.equal(withHandoffStatus.status, 200);
    hub.runningHandoffOps.add('large-t');
    await invoke('large-t', withHandoffStatus.headers.etag);
    assert.equal(chatThreadLockCount, 2);
    hub.runningHandoffOps.delete('large-t');

    // Assistant 304 poll does zero readdir calls on the archive
    await require('../app/settings.js').update(hub, (s) => { s.assistant = 'on'; });
    const aFirst = await invoke('assistant-t');
    assert.equal(aFirst.status, 200);
    const origReaddir = fs.readdir;
    let readdirs = 0;
    fs.readdir = async (...args) => { readdirs += 1; return origReaddir(...args); };
    try {
      const aHit = await invoke('assistant-t', aFirst.headers.etag);
      assert.equal(aHit.status, 304);
      assert.equal(readdirs, 0);
    } finally {
      fs.readdir = origReaddir;
    }

    // Cross-thread notice write + deleteThread invalidates assistant chat without writing assistant-t
    await hub.save({
      id: 'notice-src',
      archived: false,
      machine: 'm',
      project: '/tmp/p',
      sessions: [{ name: 'wc-notice-src-lead', role: 'lead', cli: 'claude', live: true }],
      asides: [],
      cards: [],
      pinned: {},
      queues: {},
      sent: [],
    });
    await hub.updateThread('notice-src', (t) => { t.cards.push({ id: 'done-src-1', kind: 'done' }); });
    const aWrite = await invoke('assistant-t', aFirst.headers.etag);
    assert.equal(aWrite.status, 200);
    assert.ok(JSON.parse(aWrite.body.toString('utf8')).items.some((i) => i.type === 'notice' && i.thread === 'notice-src'));
    await hub.state.deleteThread('notice-src');
    const aDelete = await invoke('assistant-t', aWrite.headers.etag);
    assert.equal(aDelete.status, 200);
    assert.equal(JSON.parse(aDelete.body.toString('utf8')).items.some((i) => i.type === 'notice' && i.thread === 'notice-src'), false);

    // Preserve one-shot hub.chat() contract
    const direct = await hub.chat('large-t');
    assert.equal(direct.items.length, 200);
    assert.equal(direct.thread.stub_text, undefined);

    await hub.close();
    assert.equal(hub.chatCache.stats().entries, 0);
    assert.equal(hub.assistantNotices.isReady(), false);
  } finally {
    chatModule.assembleChatFromDeps = origAssemble;
    chatCacheModule.serializeChatResponse = origSerialize;
    if (!hub.closed) await hub.close();
  }
});

