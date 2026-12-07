'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { Hub } = require('../app/hub.js');
const usage = require('../app/usage.js');
const { makeDir } = require('./helpers/server.js');

async function assertPredecessorLimit({ oldResetOffset, newerSessionHold }) {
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
      at: at(-60_000),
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
