'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { Hub } = require('../app/hub.js');
const sessions = require('../app/sessions.js');
const usage = require('../app/usage.js');
const { makeDir } = require('./helpers/server.js');

async function assertPredecessorLimit({ oldResetOffset, newerSessionHold, readingOffset = -60_000 }) {
  const stateDir = await makeDir('receipt-predecessor-limit-');
  const calls = [];
  const openHub = async () => {
    const hub = new Hub({ stateDir });
    await hub.state.init();
    hub.machines = async () => ({ hub: { name: 'hub' } });
    hub.call = async (machine, endpoint, method) => {
      calls.push({ machine, endpoint, method });
      throw new Error('fixture machine is offline');
    };
    return hub;
  };

  const now = Date.now();
  const at = (offset) => new Date(now + offset).toISOString();
  const account = 'default-claude';
  const threadId = 'predecessor-limit';
  const predecessor = {
    name: 'wc-predecessor-limit-lead',
    role: 'lead',
    provider: 'claude',
    account,
    pane_generation: 1,
    live: false,
    ready: false,
    turn_ended: false,
    queue: [],
    ...(newerSessionHold ? { limited_until: at(90_000), limit_observed_at: at(-1_000) } : {}),
    active_completion_hold: {
      submit_id: 'old-input',
      turn_id: 'old-turn',
      session: 'wc-predecessor-limit-lead',
      pane_generation: 1,
      ended_awaiting_completion: true,
    },
  };
  const waiting = { id: 'saved-report', source: 'report', text: 'Saved reviewer report.', at: at(-2_000) };
  const successor = {
    name: 'wc-predecessor-limit-lead-2',
    role: 'lead',
    provider: 'claude',
    account,
    pane_generation: 1,
    live: true,
    ready: true,
    turn_ended: false,
    queue: [waiting],
    active_completion_hold: {
      submit_id: 'new-input',
      turn_id: 'new-turn',
      session: 'wc-predecessor-limit-lead-2',
      pane_generation: 1,
      ended_awaiting_completion: false,
    },
  };
  const initial = await openHub();
  await initial.save({
    id: threadId,
    machine: 'hub',
    sessions: [predecessor, successor],
    queues: { [predecessor.name]: [], [successor.name]: [waiting] },
    sent: [{ submit_id: 'old-input', to: predecessor.name, text: 'Already accepted.' }],
    cards: [],
  });
  const newerReading = {
    account,
    machine: 'hub',
    at: at(-1_000),
    five_hour: { used: 100, resets_at: at(180_000) },
    limited_until: at(180_000),
  };
  await usage.record(initial, newerReading);

  const event = {
    type: 'limit-hit',
    thread_id: threadId,
    session: predecessor.name,
    pane_generation: 1,
    receipt_turn_id: 'old-turn',
    delivery_id: 'original-predecessor-failure',
    observed_at: at(-60_000),
    limited_until: at(oldResetOffset),
    reading: {
      account,
      at: at(readingOffset),
      five_hour: { used: 100, resets_at: at(oldResetOffset) },
      limited_until: at(oldResetOffset),
    },
  };

  const hub = await openHub();
  assert.equal((await hub.thread(threadId)).delivered_ids?.includes(event.delivery_id) ?? false, false);
  await hub.event(event);
  assert.equal((await hub.event(event)).duplicate, true);

  const restarted = await openHub();
  const settled = await restarted.thread(threadId);
  const [oldLead, liveLead] = settled.sessions;
  assert.equal(oldLead.active_completion_hold, undefined, 'original turn settles');
  assert.equal(oldLead.turn_ended, true);
  if (newerSessionHold) {
    assert.equal(oldLead.limited_until, predecessor.limited_until, 'newer session hold remains exact');
    assert.equal(oldLead.limit_observed_at, predecessor.limit_observed_at);
  }
  assert.deepEqual((await usage.readings(restarted))[account], newerReading, 'newer account hold remains exact');
  assert.equal(liveLead.turn_ended, false);
  assert.deepEqual(liveLead.active_completion_hold, successor.active_completion_hold);
  assert.deepEqual(liveLead.queue, [waiting]);
  assert.deepEqual(settled.sent.map(item => item.submit_id), ['old-input']);
  assert.deepEqual(calls.filter(({ method, endpoint }) => method === 'POST' && /\/(?:submit|switch|keys)$/.test(endpoint)), []);
}

test('first delivery of an expired predecessor limit settles its turn and preserves newer holds', () => {
  return assertPredecessorLimit({ oldResetOffset: -10_000, newerSessionHold: true });
});

test('an applicable predecessor limit does not replace a newer account hold', () => {
  return assertPredecessorLimit({ oldResetOffset: 60_000, newerSessionHold: false });
});

test('a delayed predecessor with a later reading timestamp preserves the newer account hold', () => {
  return assertPredecessorLimit({ oldResetOffset: -10_000, newerSessionHold: false, readingOffset: -500 });
});

test('untagged limit-hit defers while enrolled receipt is unresolved, survives Hub restart, and applies once after receipt settles', async () => {
  const stateDir = await makeDir('receipt-defer-no-submit-');
  const calls = [];
  let receiptDisposition = 'reserved';
  const openHub = async () => {
    const hub = new Hub({ stateDir });
    await hub.state.init();
    hub.machines = async () => ({ hub: { name: 'hub' } });
    hub.call = async (machine, endpoint, method, body) => {
      calls.push({ machine, endpoint, method, body });
      if (method === 'GET' && endpoint.endsWith('/receipts/sub-1')) {
        if (receiptDisposition === 'offline') throw new Error('fixture machine is offline');
        return {
          ok: true,
          disposition: receiptDisposition,
          turn_id: receiptDisposition === 'accepted' ? 'turn-sub-1' : null,
          turn_state: receiptDisposition === 'accepted' ? 'running' : null,
        };
      }
      throw new Error(`unexpected machine call ${method} ${endpoint}`);
    };
    return hub;
  };

  const now = Date.now();
  const at = (offset) => new Date(now + offset).toISOString();
  const account = 'default-claude';
  const threadId = 'defer-no-submit-id';
  const leadName = 'wc-defer-no-submit-id-lead';
  const entry1 = {
    id: 'msg-1',
    submit_id: 'sub-1',
    source: 'user',
    text: 'First enrolled message',
    at: at(-40_000),
    _lead_input: {
      protocol: 'enrolled',
      state: 'reserved',
      attempt: 1,
      text: 'First enrolled message',
    },
  };
  const entry2 = {
    id: 'msg-2',
    source: 'user',
    text: 'Queued next message',
    at: at(-35_000),
  };

  const initial = await openHub();
  await initial.save({
    id: threadId,
    machine: 'hub',
    sessions: [{
      name: leadName,
      role: 'lead',
      provider: 'claude',
      account,
      pane_generation: 1,
      live: true,
      ready: true,
      turn_ended: false,
      _lead_input_enrollment: { state: 'committed', protocol: 'enrolled' },
      queue: [entry1, entry2],
    }],
    queues: { [leadName]: [entry1, entry2] },
    sent: [],
    cards: [],
  });

  const limitEvent = {
    type: 'limit-hit',
    thread_id: threadId,
    session: leadName,
    pane_generation: 1,
    delivery_id: 'deferred-limit-no-submit-id',
    observed_at: at(-30_000),
    limited_until: at(120_000),
    reading: {
      account,
      at: at(-30_000),
      five_hour: { used: 100, resets_at: at(120_000) },
      limited_until: at(120_000),
    },
  };
  const originalReceivedAt = at(-29_500);

  const hub1 = await openHub();
  const firstResult = await sessions.event(hub1, limitEvent, originalReceivedAt);
  assert.deepEqual(firstResult, { ok: true, deferred: true });

  const afterDefer = await hub1.thread(threadId);
  assert.equal(afterDefer.delivered_ids?.includes(limitEvent.delivery_id) ?? false, false);
  assert.equal(afterDefer._deferred_completions?.length, 1);
  assert.equal(afterDefer._deferred_completions[0].received_at, originalReceivedAt);
  assert.deepEqual(afterDefer._deferred_completions[0].payload, limitEvent);
  assert.equal(afterDefer.sessions[0].limited_until, undefined, 'no session hold while deferred');
  assert.equal(afterDefer.sessions[0].turn_ended, false, 'no turn end while deferred');
  assert.equal((await usage.readings(hub1))[account], undefined, 'no usage recorded while deferred');
  assert.deepEqual(calls.filter(({ method, endpoint }) => method === 'POST' && /\/(?:submit|switch|keys)$/.test(endpoint)), []);

  // Restart while receipt is still unresolved: deferred event must stay pending.
  receiptDisposition = 'offline';
  const hubPendingRestart = await openHub();
  await sessions.reconcileStartup(hubPendingRestart);
  const stillDeferred = await hubPendingRestart.thread(threadId);
  assert.equal(stillDeferred._deferred_completions?.length, 1);
  assert.equal(stillDeferred.sessions[0].limited_until, undefined);
  assert.equal(stillDeferred.sessions[0].turn_ended, false);
  assert.equal((await usage.readings(hubPendingRestart))[account], undefined);

  // Receipt settles on next Hub restart: deferred event replays once with original clock and clears hold.
  receiptDisposition = 'accepted';
  const hubSettledRestart = await openHub();
  await sessions.reconcileStartup(hubSettledRestart);
  const settled = await hubSettledRestart.thread(threadId);
  const settledLead = settled.sessions[0];
  assert.equal(settled._deferred_completions, undefined);
  assert.equal(settled.delivered_ids?.includes(limitEvent.delivery_id), true);
  assert.equal(settledLead.limited_until, limitEvent.limited_until);
  assert.equal(settledLead.limit_observed_at, limitEvent.observed_at);
  assert.equal(settledLead.turn_ended, true);
  assert.equal(settledLead.active_completion_hold, undefined, 'queue/completion hold clears after settled replay');
  assert.deepEqual(settledLead.queue.map((e) => e.id), ['msg-2']);
  assert.equal((await usage.readings(hubSettledRestart))[account]?.limited_until, limitEvent.limited_until);
  assert.equal((await usage.readings(hubSettledRestart))[account]?.at, limitEvent.observed_at);

  // Duplicate delivery of the original event is a no-op.
  assert.equal((await hubSettledRestart.event(limitEvent)).duplicate, true);
  assert.deepEqual(calls.filter(({ method, endpoint }) => method === 'POST' && /\/(?:submit|switch|keys)$/.test(endpoint)), []);
});
