'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../app/message-start');

function fixture() {
  let clock = 0, serial = 0;
  const counts = { saved: 0, sent: 0, begun: 0, busy: 0, alerts: [], notices: 0, resolved: 0, resolvedCards: [], calls: [] };
  const thread = {};
  const entry = { id: 'entry', text: 'hello', source: 'session', sender: 'sender' };
  const target = { name: 'worker', live: true, queue: [entry] };
  let reply;
  const api = create({
    now: () => clock, uuid: () => `id-${++serial}`,
    save: async () => { counts.saved++; }, admit: async () => !target.independent_hold,
    firstDelivery: (_t, s, original) => { counts.sent++; s.queue = s.queue.filter(e => e.id !== original.id); },
    beginTurn: () => { counts.begun++; }, releaseBusy: () => { counts.busy++; }, blockedInitial: () => {},
    report: (_t, _s, _chain, reason, detail) => { counts.alerts.push({ reason, detail }); },
    resolveAlert: (_t, _s, _c, alert) => { counts.resolved++; counts.resolvedCards.push(alert.card_id); },
    call: async (_t, _s, action, body) => { counts.calls.push({ action, body: structuredClone(body) }); if (reply instanceof Error) throw reply; return reply; },
  });
  const reserve = () => api.reserve(thread, target, entry, { sessionInstance: 'instance', paneGeneration: 'pane', sender: { session: 'sender' } });
  const envelope = (state, attempt = api.get(target).current) => ({ version: 1, session_instance: 'instance', chain_id: 'id-1', attempt_id: attempt, state });
  const verdict = (state, attempt, delivery) => ({ ...envelope(state, attempt), type: 'message-start-verdict', delivery_id: delivery });
  return { thread, target, entry, counts, api, reserve, envelope, verdict, setReply: r => { reply = r; }, advance: n => { clock += n; } };
}

test('reservation is durable, fenced and preserves the original entry and legacy identity', async () => {
  const f = fixture(); const c = await f.reserve();
  assert.equal(f.counts.saved, 1); assert.equal(f.entry.submit_id, c.chain_id);
  assert.equal(c.entry.sender, 'sender'); assert.equal(f.target.queue[0], f.entry);
  assert.equal(f.api.ownsGate(f.target, c), true);
  f.target._message_start_gate = 'other';
  assert.equal(f.api.releaseGate(f.target, c), false); assert.equal(f.target.retain_queue, true);
});

test('prior proof outranks a duplicate negative after an automatic retry and resolves once', async () => {
  const f = fixture(); const c = await f.reserve();
  await f.api.settle(f.thread, f.target, f.envelope('unstarted'));
  const next = await f.api.bind(f.thread, f.target, 'pane2');
  assert.equal(next.payload.kind, 'automatic'); assert.equal(f.counts.busy, 1);
  await f.api.settle(f.thread, f.target, f.envelope('unstarted', next.payload.attempt_id));
  assert.deepEqual(f.counts.alerts, []);
  const negative = f.verdict('unstarted', next.payload.attempt_id, 'neg');
  negative.verdicts = [f.verdict('started', 'id-1', 'proof')];
  await f.api.settle(f.thread, f.target, negative, { event: true });
  await f.api.settle(f.thread, f.target, negative, { event: true });
  assert.equal(c.result, 'started'); assert.equal(f.counts.sent, 1); assert.equal(f.counts.begun, 1);
  assert.equal(f.target.retain_queue, undefined);
  assert.equal(c.ack_pending, true);
});

test('dispatch failure requires a positive absent status and fresh admission, including after alert', async () => {
  const f = fixture(); const c = await f.reserve(); f.setReply(new Error('lost'));
  await f.api.replay(f.thread, f.target); await f.api.replay(f.thread, f.target);
  assert.equal(f.counts.calls.length, 1); assert.equal(c.lookup_failed_at, 0);
  f.advance(60_000); await f.api.failure(f.thread, f.target); assert.deepEqual(f.counts.alerts, [{ reason: 'queue', detail: { delivery: 'not_sent' } }]);
  f.setReply(f.envelope('absent')); await f.api.lookup(f.thread, f.target);
  assert.equal(c.lookup_failed_at, undefined);
  assert.equal(f.counts.calls.length, 2);
  await f.api.bind(f.thread, f.target, 'pane'); f.target.independent_hold = true;
  await f.api.replay(f.thread, f.target); assert.equal(f.counts.calls.length, 2);
  f.target.independent_hold = false; f.setReply(f.envelope('watching')); await f.api.replay(f.thread, f.target);
  assert.equal(f.counts.calls[2].body.attempt_id, 'id-1'); assert.equal(f.counts.sent, 1);
});

test('wrong identities and malformed verdicts do not mutate state; unavailable awaits status', async () => {
  const f = fixture(); await f.reserve();
  assert.equal(await f.api.settle(f.thread, f.target, { ...f.envelope('started'), session_instance: 'other' }), false);
  assert.equal(await f.api.settle(f.thread, f.target, { ...f.envelope('watching'), verdicts: [{ state: 'started' }] }, { status: true }), false);
  await f.api.settle(f.thread, f.target, f.envelope('unavailable'));
  assert.equal(await f.api.bind(f.thread, f.target, 'pane'), null);
  await f.api.settle(f.thread, f.target, f.envelope('unstarted'), { status: true });
  const a = await f.api.bind(f.thread, f.target, 'pane');
  assert.equal(a.payload.kind, 'automatic'); assert.equal(f.counts.sent, 1);
});

test('stopped absent chains alert without dispatch and ACK work survives an empty queue', async () => {
  const f = fixture(); const c = await f.reserve(); f.target.live = false;
  f.setReply(f.envelope('absent')); await f.api.lookup(f.thread, f.target, { scan: true });
  assert.deepEqual(f.counts.alerts, []); assert.equal(f.counts.calls[0].body.scan, 1);
  await f.api.replay(f.thread, f.target); assert.equal(f.counts.calls.length, 1);
  await f.api.settle(f.thread, f.target, f.verdict('started', 'id-1', 'proof'), { event: true });
  assert.equal(f.target.queue.length, 0);
  f.setReply({ version: 1, session_instance: 'instance', chain_id: 'id-1', acknowledged: true });
  assert.equal(await f.api.acknowledge(f.thread, f.target), true); assert.equal(f.api.get(f.target), null);
});


test('only an explicit pre-key initial refusal releases the reservation', async () => {
  const f = fixture(); const c = await f.reserve();
  await f.api.settle(f.thread, f.target, { ...f.envelope('blocked'), reason: 'paste_uncertain' });
  assert.equal(c.settled, false); assert.equal(f.target.retain_queue, true);
  assert.deepEqual(f.counts.alerts, []);
  const g = fixture(); const d = await g.reserve();
  await g.api.settle(g.thread, g.target, { ...g.envelope('blocked'), no_keys: true });
  assert.equal(d.result, 'no-effect'); assert.equal(g.target.queue[0], g.entry);
  assert.equal(g.target.retain_queue, undefined);
  g.setReply({ version: 1, session_instance: 'instance', chain_id: 'id-1', acknowledged: true });
  await g.api.acknowledge(g.thread, g.target); assert.equal(g.entry.submit_id, undefined);
});


test('an unavailable lookup waits for a positive absent result before replay', async () => {
  const f = fixture(); await f.reserve();
  await f.api.settle(f.thread, f.target, f.envelope('unavailable'));
  assert.equal(await f.api.bind(f.thread, f.target, 'pane'), null);
  await f.api.settle(f.thread, f.target, f.envelope('absent'), { status: true });
  assert.equal((await f.api.prepareSubmit(f.thread, f.target)).attempt_id, 'id-1');
});

test('malformed optional evidence is rejected before applying proof', async () => {
  const f = fixture(); await f.reserve();
  for (const extra of [{reason: 1}, {no_keys: 'true'}, {pane_generation: '1'}, {turn_end_seq: -1}]) {
    assert.equal(await f.api.settle(f.thread, f.target, { ...f.envelope('started'), ...extra }), false);
  }
  assert.equal(f.counts.sent, 0);
});

test('a lost settlement acknowledgement is retried without owning the ordinary queue', async () => {
  const f = fixture();
  await f.reserve();
  await f.api.settle(f.thread, f.target, f.envelope('started'));
  f.setReply(new Error('ack timeout'));
  assert.equal(await f.api.acknowledge(f.thread, f.target), false);
  assert.equal(f.api.get(f.target), null);
  assert.equal(f.target.retain_queue, undefined);
  assert.deepEqual(f.target._message_start_acks, [{ session_instance: 'instance', chain_id: 'id-1' }]);
  f.setReply({ version: 1, session_instance: 'instance', chain_id: 'id-1', acknowledged: true });
  await f.api.retryAcks(f.thread, f.target);
  assert.equal(f.target._message_start_acks, undefined);
  assert.equal(f.counts.sent, 1);
  assert.deepEqual(f.counts.calls.map(item => item.action), ['ack', 'ack']);
});


test('unavailable recovery keeps looking up and late proof settles once', async () => {
  const f = fixture(); const c = await f.reserve();
  await f.api.settle(f.thread, f.target, f.envelope('unavailable'));
  f.setReply(f.envelope('unavailable'));
  await f.api.lookup(f.thread, f.target, { scan: true });
  await f.api.lookup(f.thread, f.target, { scan: true });
  assert.deepEqual(f.counts.alerts, []);
  assert.equal(await f.api.bind(f.thread, f.target, 'pane'), null);
  assert.deepEqual(f.counts.calls.map(call => call.action), ['status', 'status']);
  await f.api.settle(f.thread, f.target, f.verdict('started', 'id-1', 'late'), { event: true });
  assert.equal(c.result, 'started'); assert.equal(f.counts.sent, 1); assert.equal(f.target.retain_queue, undefined);
});

test('lookup deadline reports and a positive absent result permits admission', async () => {
  const f = fixture(); await f.reserve();
  await f.api.settle(f.thread, f.target, f.envelope('unavailable'));
  f.setReply(new Error('offline'));
  await f.api.lookup(f.thread, f.target); f.advance(59_999); await f.api.lookup(f.thread, f.target);
  assert.deepEqual(f.counts.alerts, []);
  f.advance(1); await f.api.lookup(f.thread, f.target);
  assert.deepEqual(f.counts.alerts, [{ reason: 'queue', detail: { delivery: 'not_sent' } }]);
  assert.equal(await f.api.bind(f.thread, f.target, 'pane'), null);
  f.setReply(f.envelope('absent')); await f.api.lookup(f.thread, f.target);
  f.target.independent_hold = true;
  assert.equal(await f.api.prepareSubmit(f.thread, f.target), null);
  f.target.independent_hold = false;
  assert.equal((await f.api.prepareSubmit(f.thread, f.target)).attempt_id, 'id-1');
});

test('chain remembers a paste when a later attempt says it pasted nothing', async () => {
  const f = fixture(); const chain = await f.reserve();
  await f.api.settle(f.thread, f.target, { ...f.envelope('blocked'), reason: 'paste_pending', pasted: true });
  const retry = await f.api.bind(f.thread, f.target, 'pane');
  assert.deepEqual(retry.payload.allow, { enter_only: true, paste: false });
  await f.api.settle(f.thread, f.target, { ...f.envelope('blocked', retry.payload.attempt_id), reason: 'not_ready', no_keys: true, pasted: false });
  assert.equal(chain.pasted, true);
  assert.equal(chain.settled, false);
  assert.equal(f.target.retain_queue, true);
});

test('enter retry schedule changes cadence without a retry limit', () => {
  const { enterRetryDue } = require('../app/message-start');
  for (const [now, last, due] of [[4999, 0, false], [5000, 0, true], [60000, 55000, false],
    [85000, 55000, true], [660000, 655000, false], [2455000, 655000, true]]) {
    assert.equal(enterRetryDue(0, last, now), due, `${now}/${last}`);
  }
});

test('a retained draft reports at sixty seconds and a changed pane reports immediately', async () => {
  const f = fixture(); await f.reserve();
  const pending = { ...f.envelope('blocked'), reason: 'paste_pending', pasted: true };
  await f.api.settle(f.thread, f.target, pending);
  f.advance(59_000); await f.api.settle(f.thread, f.target, pending);
  assert.equal(f.counts.alerts.length, 0);
  f.advance(1000); await f.api.settle(f.thread, f.target, pending);
  assert.deepEqual(f.counts.alerts, [{ reason: 'queue', detail: { delivery: 'not_sent' } }]);
  const g = fixture(); await g.reserve();
  await g.api.settle(g.thread, g.target, { ...g.envelope('blocked'), reason: 'pane_changed', pasted: true });
  assert.deepEqual(g.counts.alerts, [{ reason: 'queue', detail: { delivery: 'may_have_been_received' } }]);
});

test('legacy alert and exhausted counters cannot block an automatic retry', async () => {
  const f = fixture(); const chain = await f.reserve();
  Object.assign(chain, { alert: { card_id: 'old' }, authorization: null, automatic_attempts: 99, enter_only_count: 99, consumed_cards: ['old'] });
  await f.api.settle(f.thread, f.target, { ...f.envelope('blocked'), reason: 'paste_pending', pasted: true });
  const next = await f.api.bind(f.thread, f.target, 'pane');
  assert.equal(next.payload.kind, 'automatic');
  assert.deepEqual(next.payload.allow, { enter_only: true, paste: false });
});

test('machine and hub send an owned draft once despite unreadable evidence or a missing boundary', async () => {
  const { createMessageStart } = require('../../machine/lib/message-start');
  for (const missingBoundary of [false, true]) {
    const f = fixture();
    const chain = await f.api.reserve(f.thread, f.target, f.entry, { sessionInstance: 'instance', paneGeneration: 1 });
    let data, machineClock = 0, pastes = 0, enters = 0, boundaries = 0;
    const screen = { text: '', focused: true, readable: true, overlay: false, working: false };
    const machine = createMessageStart({
      now: () => machineClock, pollNow: () => machineClock, sleep: async ms => { machineClock += ms; },
      settleMs: 0, pasteLandStableMs: 0, cadenceMs: 10000, boundaryTimeoutMs: 0,
      load: async () => data, save: async (_, d) => { data = d; }, spool: async () => {},
      boundary: async () => missingBoundary && ++boundaries === 1 ? null : { offset: 1 },
      evidence: async (_, attempt) => attempt.id === chain.chain_id
        ? { disposition: 'unavailable' } : { disposition: 'started', turn_id: 'one-turn' },
      observe: async () => ({ ...screen, session_instance: 'instance', pane_generation: 1, eligible: true, empty: !screen.text }),
      paste: async (_, __, text) => { pastes++; screen.text = text; screen.working = true; },
      enter: async () => { enters++; screen.text = ''; },
      canRecoverDraft: () => true,
    });
    const first = await f.api.prepareSubmit(f.thread, f.target);
    const blocked = await machine.submit(first);
    assert.equal(blocked.reason, 'paste_pending'); assert.equal(blocked.pasted, true);
    await f.api.settle(f.thread, f.target, blocked);
    screen.working = false;
    const retry = await f.api.bind(f.thread, f.target, 1);
    assert.deepEqual(retry.payload.allow, { enter_only: true, paste: false });
    const sent = await machine.submit(await f.api.prepareSubmit(f.thread, f.target));
    await f.api.settle(f.thread, f.target, sent);
    assert.equal(sent.state, 'started'); assert.equal(chain.result, 'started');
    assert.equal(pastes, 1); assert.equal(enters, 1); assert.equal(f.counts.sent, 1);
    assert.deepEqual(f.counts.alerts, []);
  }
});

test('retained draft attempts follow all three retry intervals with an injected clock', async () => {
  const f = fixture(); await f.reserve();
  await f.api.settle(f.thread, f.target, { ...f.envelope('blocked'), reason: 'paste_pending', pasted: true });
  const counts = [0, 0, 0];
  for (let time = 0; time <= 7_860_000; time += 5000) {
    const attempt = await f.api.bind(f.thread, f.target, 1);
    if (attempt) {
      counts[time < 60_000 ? 0 : time < 660_000 ? 1 : 2]++;
      await f.api.prepareSubmit(f.thread, f.target);
      await f.api.settle(f.thread, f.target, { ...f.envelope('blocked', attempt.payload.attempt_id), reason: 'paste_pending', pasted: false });
    }
    f.advance(5000);
  }
  assert.deepEqual(counts, [12, 20, 4]);
});

test('one unlucky refusal never ends the retries for a pasted message', async () => {
  const bindAfter = async (state, reason, pasted = true) => {
    const f = fixture(); await f.reserve();
    await f.api.settle(f.thread, f.target, { ...f.envelope('blocked'), reason: 'paste_pending', pasted });
    const retry = await f.api.bind(f.thread, f.target, 1);
    await f.api.prepareSubmit(f.thread, f.target);
    await f.api.settle(f.thread, f.target, { ...f.envelope(state, retry.payload.attempt_id), reason, pasted: false });
    f.advance(5000);
    return f.api.bind(f.thread, f.target, 1);
  };
  for (const [state, reason] of [['blocked', 'screen_unavailable'], ['blocked', 'screen_unsafe'], ['blocked', 'interrupted_before_enter'],
    ['blocked', 'paste_uncertain'], ['unavailable', 'enter_uncertain'], ['unavailable', 'evidence_unavailable']]) {
    assert.deepEqual((await bindAfter(state, reason))?.payload.allow, { enter_only: true, paste: false }, reason);
  }
  for (const [state, reason] of [['blocked', 'foreign_text'], ['blocked', 'draft_not_empty'], ['blocked', 'pane_changed'],
    ['blocked', 'session_changed'], ['unavailable', 'provider_queued']]) {
    assert.equal(await bindAfter(state, reason), null, reason);
  }
});

test('a paste that never landed is pasted once more, and only once', async () => {
  const f = fixture(); await f.reserve();
  await f.api.settle(f.thread, f.target, { ...f.envelope('blocked'), reason: 'paste_unconfirmed', action: 'paste', pasted: true });
  const allows = [];
  for (let i = 0; i < 6; i++) {
    const next = await f.api.bind(f.thread, f.target, 1);
    allows.push(next.payload.allow.paste);
    await f.api.prepareSubmit(f.thread, f.target);
    // The machine reads an empty box and a complete scan without a start.
    await f.api.settle(f.thread, f.target, { ...f.envelope('blocked', next.payload.attempt_id),
      ...(next.payload.allow.paste ? { reason: 'paste_unconfirmed', action: 'paste', pasted: true } : { reason: 'budget_exhausted', pasted: false }) });
    f.advance(5000);
  }
  assert.deepEqual(allows, [false, true, false, false, false, false]);
});

test('an unstarted message follows the retry schedule after its one re-paste', async () => {
  const f = fixture(); const chain = await f.reserve();
  await f.api.settle(f.thread, f.target, { ...f.envelope('unstarted'), pasted: true });
  const paste = await f.api.bind(f.thread, f.target, 1);
  assert.equal(paste.payload.allow.paste, true);
  await f.api.prepareSubmit(f.thread, f.target);
  await f.api.settle(f.thread, f.target, { ...f.envelope('unstarted', paste.payload.attempt_id), action: 'paste', pasted: true });
  assert.equal(await f.api.bind(f.thread, f.target, 1), null);
  f.advance(4999); assert.equal(await f.api.bind(f.thread, f.target, 1), null);
  f.advance(1); assert.deepEqual((await f.api.bind(f.thread, f.target, 1)).payload.allow, { enter_only: true, paste: false });
  assert.equal(Object.keys(chain.attempts).length, 3);
});

test('late paste evidence removes re-paste permission from an undispatched retry', async () => {
  const f = fixture(); const chain = await f.reserve();
  await f.api.settle(f.thread, f.target, { ...f.envelope('unstarted'), pasted: true });
  const first = await f.api.bind(f.thread, f.target, 1);
  await f.api.settle(f.thread, f.target, { ...f.envelope('unstarted', first.payload.attempt_id), pasted: false });
  const next = await f.api.bind(f.thread, f.target, 1);
  assert.equal(next.payload.allow.paste, true);
  await f.api.settle(f.thread, f.target, { ...f.verdict('blocked', first.payload.attempt_id, 'late-paste'), reason: 'paste_pending', pasted: true }, { event: true });
  assert.equal(chain.automatic_used, true);
  assert.equal(next.payload.allow.paste, false);
});

test('an old held-takeover refusal remains held when pasted evidence is absent', async () => {
  const f = fixture(); const chain = await f.reserve();
  await f.api.settle(f.thread, f.target, { ...f.envelope('blocked'), reason: 'held_takeover', no_keys: true });
  assert.equal(chain.settled, false); assert.equal(f.target.retain_queue, true);
});

test('a reserved retry still reports its hold after one minute', async () => {
  const f = fixture(); const chain = await f.reserve();
  await f.api.settle(f.thread, f.target, { ...f.envelope('blocked'), reason: 'typed', pasted: true });
  const retry = await f.api.bind(f.thread, f.target, 1);
  f.target.independent_hold = true;
  assert.equal(await f.api.prepareSubmit(f.thread, f.target), null);
  f.advance(60_000); await f.api.reportDue(f.thread, f.target);
  assert.equal(chain.current, retry.payload.attempt_id);
  assert.deepEqual(f.counts.alerts, [{ reason: 'queue', detail: { delivery: 'may_have_been_received' } }]);
});

test('machine pre-paste not_ready requeues and the next chain pastes once', async () => {
  const f = fixture(); const { createMessageStart } = require('../../machine/lib/message-start');
  let data, clock = 0, pastes = 0, enters = 0;
  const screen = { text: '', focused: true, readable: true, overlay: false, working: true };
  const machine = createMessageStart({
    now: () => clock, pollNow: () => clock, sleep: async ms => { clock += ms; },
    settleMs: 0, pasteLandStableMs: 0, cadenceMs: 10000, boundaryTimeoutMs: 0,
    load: async () => data, save: async (_, d) => { data = d; }, spool: async () => {},
    boundary: async () => ({ offset: 1 }), evidence: async () => ({ disposition: 'started', turn_id: 'one' }),
    observe: async () => ({ ...screen, session_instance: 'instance', pane_generation: 1, eligible: true, empty: !screen.text }),
    paste: async (_, __, text) => { pastes++; screen.text = text; },
    enter: async () => { enters++; screen.text = ''; },
  });
  const first = await f.api.reserve(f.thread, f.target, f.entry, { sessionInstance: 'instance', paneGeneration: 1 });
  const refusal = await machine.submit(await f.api.prepareSubmit(f.thread, f.target));
  assert.equal(refusal.reason, 'not_ready'); assert.equal(refusal.pasted, false); assert.equal(refusal.no_keys, true);
  await f.api.settle(f.thread, f.target, refusal);
  assert.equal(first.result, 'no-effect'); assert.equal(f.target.queue.length, 1);
  f.setReply({ version: 1, session_instance: 'instance', chain_id: first.chain_id, acknowledged: true });
  await f.api.acknowledge(f.thread, f.target);
  screen.working = false;
  const second = await f.api.reserve(f.thread, f.target, f.entry, { sessionInstance: 'instance', paneGeneration: 1 });
  const accepted = await machine.submit(await f.api.prepareSubmit(f.thread, f.target));
  await f.api.settle(f.thread, f.target, accepted);
  assert.notEqual(second.chain_id, first.chain_id);
  assert.equal(pastes, 1); assert.equal(enters, 1); assert.equal(f.counts.sent, 1);
});

test('machine and hub never re-paste an empty box with unreadable evidence', async () => {
  const f = fixture(); const { createMessageStart } = require('../../machine/lib/message-start');
  let data, clock = 0, pastes = 0, enters = 0;
  const screen = { text: '', focused: true, readable: true, overlay: false, working: false };
  const machine = createMessageStart({
    now: () => clock, pollNow: () => clock, sleep: async ms => { clock += ms; },
    settleMs: 0, pasteLandStableMs: 0, cadenceMs: 10000, boundaryTimeoutMs: 0,
    load: async () => data, save: async (_, d) => { data = d; }, spool: async () => {},
    boundary: async () => ({ offset: 1 }), evidence: async () => ({ disposition: 'unavailable' }),
    observe: async () => ({ ...screen, session_instance: 'instance', pane_generation: 1, eligible: true, empty: !screen.text }),
    paste: async (_, __, text) => { pastes++; screen.text = text; },
    enter: async () => { enters++; screen.text = ''; },
  });
  const chain = await f.api.reserve(f.thread, f.target, f.entry, { sessionInstance: 'instance', paneGeneration: 1 });
  const payload = await f.api.prepareSubmit(f.thread, f.target);
  await f.api.settle(f.thread, f.target, await machine.submit(payload));
  assert.equal(screen.text, '');
  for (let i = 0; i < 720; i++) {
    clock += 10_000; f.advance(10_000);
    await machine.sample('instance');
    const result = await machine.status({ session_instance: 'instance', chain_id: chain.chain_id, attempt_id: chain.current, scan: true });
    await f.api.settle(f.thread, f.target, result, { status: true });
    const retry = await f.api.bind(f.thread, f.target, 1);
    assert.equal(retry?.payload.allow.paste ?? false, false);
    if (retry) await f.api.settle(f.thread, f.target, await machine.submit(await f.api.prepareSubmit(f.thread, f.target)));
  }
  assert.ok(Object.keys(chain.attempts).length > 1, 'retries really reached the machine');
  assert.equal(pastes, 1); assert.equal(enters, 1); assert.equal(chain.settled, false);
});

test('machine and hub leave a foreign draft untouched and report draft', async () => {
  const f = fixture(); const { createMessageStart } = require('../../machine/lib/message-start');
  let data, clock = 0, pastes = 0, enters = 0;
  const screen = { text: '', focused: true, readable: true, overlay: false, working: false, client_activity: 1 };
  const machine = createMessageStart({
    now: () => clock, pollNow: () => clock, sleep: async ms => { clock += ms; },
    settleMs: 0, pasteLandStableMs: 0, cadenceMs: 10000, boundaryTimeoutMs: 0,
    load: async () => data, save: async (_, d) => { data = d; }, spool: async () => {},
    boundary: async () => ({ offset: 1 }), evidence: async () => ({ disposition: 'unavailable' }),
    observe: async () => ({ ...screen, session_instance: 'instance', pane_generation: 1, eligible: true, empty: !screen.text,
      continuityNow: { session_instance: 'instance', pane_generation: 1, physical: { server: null, target: null }, typing_stamp: null, client_activity: screen.client_activity } }),
    paste: async (_, __, text) => { pastes++; screen.text = text; screen.working = true; },
    enter: async () => { enters++; screen.text = ''; }, canRecoverDraft: () => true,
  });
  const chain = await f.api.reserve(f.thread, f.target, f.entry, { sessionInstance: 'instance', paneGeneration: 1 });
  await f.api.settle(f.thread, f.target, await machine.submit(await f.api.prepareSubmit(f.thread, f.target)));
  screen.working = false; screen.text = 'another draft'; screen.client_activity = 2;
  const retry = await f.api.bind(f.thread, f.target, 1);
  const result = await machine.submit(await f.api.prepareSubmit(f.thread, f.target));
  assert.equal(result.reason, 'foreign_text');
  await f.api.settle(f.thread, f.target, result);
  f.advance(60_000);
  await f.api.settle(f.thread, f.target, await machine.status({ session_instance: 'instance', chain_id: chain.chain_id, attempt_id: retry.payload.attempt_id, scan: true }), { status: true });
  assert.equal(screen.text, 'another draft'); assert.equal(pastes, 1); assert.equal(enters, 0);
  assert.equal(f.counts.alerts.at(-1).reason, 'draft');
});

test('machine and hub send once with an unknown footer or an authored ellipsis', async () => {
  const { createMessageStart } = require('../../machine/lib/message-start');
  const adapter = require('../../connectors').machine('codex');
  const ownPaste = require('../../machine/lib/own-paste');
  for (const scenario of ['footer', 'ellipsis']) {
    const f = fixture();
    f.entry.text = scenario === 'ellipsis' ? 'Use this … then continue' : 'hello';
    const chain = await f.api.reserve(f.thread, f.target, f.entry, { sessionInstance: 'instance', paneGeneration: 1 });
    let data, clock = 0, draft = '', working = false, pastes = 0, enters = 0;
    const received = [];
    const footer = '  GPT-6.1 Terra medium · /example\n' + (scenario === 'footer' ? '  Workspace indexing paused\n' : '');
    const machine = createMessageStart({
      now: () => clock, pollNow: () => clock, sleep: async ms => { clock += ms; },
      settleMs: 0, pasteLandStableMs: 0, cadenceMs: 10000, boundaryTimeoutMs: 0,
      load: async () => data, save: async (_, d) => { data = d; }, spool: async () => {},
      boundary: async () => ({ offset: 1 }),
      evidence: async (_, attempt) => attempt.id === chain.chain_id ? { disposition: 'unavailable' } : { disposition: 'started', turn_id: 'one' },
      observe: async () => {
        const pane = `${working ? '• Working\n' : ''}› ${draft || 'Ask Codex to do anything'}\n\n${footer}`;
        return { ...ownPaste.normalize(adapter.observeTerminalState({ cli: 'codex' }, pane), pane),
          session_instance: 'instance', pane_generation: 1, eligible: true };
      },
      paste: async (_, __, text) => { pastes++; draft = text; working = true; },
      enter: async () => { enters++; received.push(draft); draft = ''; }, canRecoverDraft: () => true,
    });
    const first = await machine.submit(await f.api.prepareSubmit(f.thread, f.target));
    assert.equal(first.reason, 'paste_pending');
    await f.api.settle(f.thread, f.target, first); working = false;
    await f.api.bind(f.thread, f.target, 1);
    const result = await machine.submit(await f.api.prepareSubmit(f.thread, f.target));
    await f.api.settle(f.thread, f.target, result);
    assert.equal(result.state, 'started'); assert.equal(pastes, 1); assert.equal(enters, 1); assert.equal(f.counts.sent, 1);
    assert.deepEqual(received, [f.entry.text]);
    assert.deepEqual(f.counts.alerts, []);
  }
});
