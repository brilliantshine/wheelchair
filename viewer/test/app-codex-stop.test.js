'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub.js');
const sessions = require('../app/sessions.js');
const { splitFollowTrailer, followHash } = require('../../connectors/hub-common.js');
const { makeDir } = require('./helpers/server.js');

async function fixture() {
  const hub = new Hub({ stateDir: await makeDir('structured-stop-') });
  await hub.state.init();
  hub.call = async () => ({});
  const target = { name: 'agent', role: 'worker', cli: 'codex', provider: 'gpt', account: 'default-gpt', pane_generation: 1, live: true, ready: true, turn_ended: false, managed_turn_generation: 'new', queue: [] };
  const thread = { id: 'stop-test', machine: 'hub', sessions: [target], cards: [], queues: {}, sent: [] };
  await hub.save(thread);
  return { hub, thread, target };
}

test('older structured failure cannot end the successor or create a failure card', async () => {
  const { hub, thread } = await fixture();
  await sessions.event(hub, { thread_id: thread.id, session: 'agent', type: 'turn-failed', structured_stop: true, owns_turn: false, pane_generation: 1, generation: 'old', delivery_id: 'old', error: 'failed' }, undefined, { deliver: false });
  const saved = await hub.thread(thread.id);
  assert.equal(saved.sessions[0].turn_ended, false);
  assert.equal(saved.sessions[0].managed_turn_generation, 'new');
  assert.equal(saved.cards.length, 0);
});

test('successful structured quota expiry releases without adding Continue', async () => {
  const { hub, thread, target } = await fixture();
  target.turn_ended = true;
  target.limited_until = new Date(Date.now() - 1000).toISOString();
  target.limit_resume = false;
  target.queue.push({ text: 'next', source: 'user' });
  await sessions.settleExpiredLimit(hub, thread, target);
  assert.deepEqual(target.queue.map(item => item.text), ['next']);
  assert.equal(target.limited_until, undefined);
});

function completion(overrides = {}) {
  return {
    session: 'agent', type: 'turn-ended', structured_stop: true, owns_turn: true,
    account: 'default-gpt', pane_generation: 1, generation: 'new',
    delivery_id: 'completion-new', turn_end_seq: 1, ...overrides,
  };
}
function ordinaryLimit() {
  return { account: 'default-gpt', quota_bucket: 'ordinary', at: new Date().toISOString(), limited_until: new Date(Date.now() + 3600000).toISOString() };
}

test('recovered ordinary limit with downgrade owns reset and guarded Continue', async () => {
  const { hub, thread, target } = await fixture();
  Object.assign(target, { role: 'lead', model: 'gpt-6.1-sol', active_submit_id: 'submit-new', source_effort: 'low' });
  target.queue.push({ text: 'later', source: 'user' });
  await hub.save(thread);
  const reading = ordinaryLimit();
  const event = completion({ reading, quota_interrupted: true, submission: { id: 'submit-new', state: 'done' }, model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1, launch_effort: 'high' } });
  await sessions.event(hub, { ...event, thread_id: thread.id }, undefined, { recovered: true, deliver: false });
  let saved = await hub.thread(thread.id), lead = saved.sessions[0];
  assert.equal(lead.source_effort, 'high');
  assert.equal(lead.structured_model_reassessment.model, 'gpt-6-luna');
  assert.equal(lead.structured_model_reassessment.expected_effort, 'high');
  assert.equal(lead.limited_until, reading.limited_until);
  assert.equal(lead.recovery, undefined);
  assert.equal(lead.switching, undefined);
  assert.deepEqual(lead.managed_turn_guard, { generation: 'new', delivery_id: 'completion-new' });
  await sessions.event(hub, { ...event, delivery_id: 'late-stop', thread_id: thread.id }, undefined, { deliver: false });
  saved = await hub.thread(thread.id); lead = saved.sessions[0];
  lead.limited_until = new Date(Date.now() - 1000).toISOString();
  await sessions.settleExpiredLimit(hub, saved, lead);
  assert.deepEqual(lead.queue.map(item => item.text), ['Continue.', 'later']);
  assert.deepEqual(lead.managed_turn_guard, { generation: 'new', delivery_id: 'completion-new' });
  assert.equal(lead.recovery, undefined);
});

test('old structured downgrade cannot change successor hold, account, or failure card', async () => {
  const { hub, thread, target } = await fixture();
  const until = new Date(Date.now() + 7200000).toISOString();
  Object.assign(target, { role: 'lead', model: 'gpt-6.1-sol', active_submit_id: 'new-submit', limited_until: until, source_effort: 'high' });
  thread.cards.push({ id: 'failure', kind: 'needs', title: "The lead's turn failed", session: 'agent', answered: false });
  await hub.save(thread);
  await sessions.event(hub, { ...completion({ generation: 'old', delivery_id: 'old-stop', submission: { id: 'old-submit', state: 'done' }, reading: ordinaryLimit(), model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1, source_effort: 'low' } }), thread_id: thread.id }, undefined, { deliver: false });
  const saved = await hub.thread(thread.id), lead = saved.sessions[0];
  assert.equal(lead.active_submit_id, 'new-submit');
  assert.equal(lead.managed_turn_generation, 'new');
  assert.equal(lead.turn_ended, false);
  assert.equal(lead.limited_until, until);
  assert.equal(lead.account, 'default-gpt');
  assert.equal(lead.source_effort, 'high');
  assert.equal(lead.recovery, undefined);
  assert.equal(saved.cards[0].answered, false);
});

test('verified successful report is delivered once while quota holds later work', async () => {
  const { hub, thread, target } = await fixture();
  Object.assign(target, { role: 'reviewer', started_by: 'lead' });
  target.queue.push({ text: 'later', source: 'user' });
  thread.sessions.push({ name: 'lead', role: 'lead', live: true, ready: true, turn_ended: false, queue: [] });
  await hub.save(thread);
  const reading = ordinaryLimit();
  const event = completion({ reading, verified_answer: 'VERDICT: PASS', quota_interrupted: false });
  await sessions.event(hub, { ...event, thread_id: thread.id }, undefined, { deliver: false });
  await sessions.event(hub, { ...event, delivery_id: 'late-stop', thread_id: thread.id }, undefined, { deliver: false });
  const saved = await hub.thread(thread.id), reviewer = saved.sessions[0], lead = saved.sessions[1];
  assert.equal(reviewer.limited_until, reading.limited_until);
  assert.equal(reviewer.limit_resume, false);
  assert.deepEqual(reviewer.queue.map(item => item.text), ['later']);
  assert.equal(saved.cards.filter(card => card.kind === 'result').length, 1);
  assert.deepEqual(lead.queue.map(item => item.text), ['[wc:from agent] result: VERDICT: PASS']);
});

test('structured downgrade without ordinary evidence compares model and effort once without quota action', async () => {
  const { hub, thread, target } = await fixture();
  Object.assign(target, { role: 'lead', model: 'gpt-6.1-sol', active_submit_id: 'submit-new', source_effort: 'low' });
  await hub.save(thread);
  const event = completion({ type: 'turn-failed', error: 'quota error', submission: { id: 'submit-new', state: 'done' }, model_evidence: { model: 'gpt-6-luna', effort: 'medium', account: 'default-gpt', generation: 1, launch_effort: 'high' } });
  const observed = '2026-01-01T00:00:00.000Z';
  await sessions.event(hub, { ...event, thread_id: thread.id }, observed, { deliver: false });
  let saved = await hub.thread(thread.id), lead = saved.sessions[0];
  assert.deepEqual(lead.structured_model_reassessment, {
    model: 'gpt-6-luna', effort: 'medium', expected_model: 'gpt-6.1-sol', expected_effort: 'high', model_matches: false, effort_matches: false,
    account: 'default-gpt', pane_generation: 1, turn_generation: 'new', at: observed,
  });
  assert.equal(lead.source_effort, 'high');
  assert.equal(lead.turn_ended, true);
  assert.equal(lead.active_submit_id, undefined);
  assert.equal(lead.limited_until, undefined);
  assert.equal(lead.recovery, undefined);
  assert.equal(lead.switching, undefined);
  assert.equal(saved.cards.some(card => card.kind === 'needs'), false);
  assert.deepEqual(lead.queue.map(entry => entry.text), ['[wc:from app] Your turn failed before it finished. Carry on from where you stopped.']);
  assert.equal(lead._stall, undefined);
  const carryOnAt = lead._carry_on_at;
  assert.ok(carryOnAt);
  assert.deepEqual(await require('../app/usage.js').readings(hub), {});
  assert.equal(Object.hasOwn(sessions.publicSession(lead), 'structured_model_reassessment'), false);
  await sessions.event(hub, { ...event, delivery_id: 'other-stop', thread_id: thread.id, model_evidence: { ...event.model_evidence, effort: 'low' } }, '2026-01-02T00:00:00.000Z', { deliver: false });
  saved = await hub.thread(thread.id); lead = saved.sessions[0];
  assert.equal(lead.structured_model_reassessment.effort, 'medium');
  assert.equal(lead.structured_model_reassessment.at, observed);
  assert.equal(saved.cards.some(card => card.kind === 'needs'), false);
  assert.equal(lead._carry_on_at, carryOnAt);
  assert.equal(lead.queue.length, 1);
  assert.equal(lead._stall, undefined);
});


test('structured reserve reading cannot impose an ordinary hold or placement limit', async () => {
  const { hub, thread, target } = await fixture();
  Object.assign(target, { role: 'lead', model: 'gpt-6.1-sol' });
  await hub.save(thread);
  const event = completion({ type: 'turn-failed', error: 'quota error',
    reading: { ...ordinaryLimit(), quota_bucket: 'reserve' },
    model_evidence: { model: 'gpt-6-luna', account: 'default-gpt', generation: 1, launch_effort: 'high' } });
  await sessions.event(hub, { ...event, thread_id: thread.id }, undefined, { deliver: false });
  const saved = await hub.thread(thread.id), lead = saved.sessions[0];
  assert.equal(lead.structured_model_reassessment.model, 'gpt-6-luna');
  assert.equal(lead.limited_until, undefined);
  assert.equal(lead.recovery, undefined);
  assert.equal(lead.switching, undefined);
  assert.deepEqual(await require('../app/usage.js').readings(hub), {});
});

test('provider turn IDs can run in reverse lexical order', async () => {
  const { hub, thread } = await fixture();
  await sessions.event(hub, { ...completion({ provider_turn_id: 'z9' }), thread_id: thread.id }, undefined, { deliver: false });
  const saved = await hub.thread(thread.id);
  assert.equal(saved.sessions[0].applied_turn_end_seq, 1);
  Object.assign(saved.sessions[0], { turn_ended: false, managed_turn_generation: 'later' });
  await hub.save(saved);
  const second = completion({ provider_turn_id: 'a1', turn_end_seq: 2, generation: 'later', delivery_id: 'ordered-second' });
  await sessions.event(hub, { ...second, thread_id: thread.id }, undefined, { deliver: false });
  const final = await hub.thread(thread.id);
  assert.deepEqual(final.delivered_ids, ['completion-new', 'ordered-second']);
  assert.equal(final.sessions[0].applied_turn_end_seq, 2);
  assert.equal(final.sessions[0].turn_ended, true);
});

test('relayed recovered limit after reset gets one guarded Continue', async () => {
  const { hub, thread, target } = await fixture();
  Object.assign(target, { role: 'lead', model: 'gpt-6.1-sol' });
  target.queue.push({ text: 'next', source: 'user' });
  await hub.save(thread);
  const reading = { ...ordinaryLimit(), at: '2026-01-01T00:00:00.000Z', limited_until: '2026-01-01T01:00:00.000Z' };
  const event = { ...completion({ recovered: true, quota_interrupted: true, reading }), thread_id: thread.id };
  await sessions.event(hub, event, undefined, { deliver: false });
  await sessions.event(hub, event, undefined, { deliver: false });
  const saved = await hub.thread(thread.id);
  const lead = saved.sessions[0];
  assert.deepEqual(lead.queue.map(entry => entry.text), ['Continue.', 'next']);
  assert.deepEqual(lead.managed_turn_guard, { generation: 'new', delivery_id: 'completion-new' });
  assert.equal(lead.limited_until, undefined);
});

test('continued Stop uses the rollout clock for shared-account ordering', async () => {
  const { hub, thread } = await fixture();
  const usage = require('../app/usage.js');
  const reading = ordinaryLimit();
  const at = new Date().toISOString();
  const intermediate = new Date(Date.parse(at) + 1000).toISOString();
  const final = new Date(Date.parse(at) + 2000).toISOString();
  await usage.record(hub, { ...reading, machine: 'hub', at: intermediate, five_hour: { used: 21, resets_at: reading.limited_until } });
  const stop = completion({ reading: { ...reading, at: final, five_hour: { used: 100, resets_at: reading.limited_until } }, verified_answer: 'final' });
  await sessions.event(hub, { ...stop, thread_id: thread.id }, new Date(Date.parse(final) + 10_000).toISOString(), { deliver: false });
  await sessions.event(hub, { ...stop, thread_id: thread.id }, new Date(Date.parse(final) + 20_000).toISOString(), { deliver: false });
  const persisted = (await usage.readings(hub))['default-gpt'];
  assert.equal(persisted.at, final);
  assert.equal(persisted.five_hour.used, 100);
});

for (const sweepFirst of [false, true]) {
  test(`hub restart releases a completed quota hold through ${sweepFirst ? 'expiry sweep' : 'queue retry'} in order`, async () => {
    const { hub, thread, target } = await fixture();
    target.queue.push({ text: 'first', source: 'user' }, { text: 'second', source: 'user' });
    await hub.save(thread);
    const event = { ...completion({ reading: ordinaryLimit(), verified_answer: 'done' }), thread_id: thread.id };
    await sessions.event(hub, event, undefined, { deliver: false });
    const saved = await hub.thread(thread.id);
    saved.sessions[0].limited_until = new Date(Date.now() - 1000).toISOString();
    await hub.save(saved);
    const restarted = new Hub({ stateDir: hub.state.dir });
    await restarted.state.init();
    const sent = [];
    restarted.call = async (machine, url, method, body) => {
      if (method === 'GET' && /^\/v1\/sessions\/[^/]+\/message-start\/v1\/capability$/.test(url)) {
        throw Object.assign(new Error('not found'), { status: 404 });
      }
      sent.push(body.text);
      return { ok: true };
    };
    if (sweepFirst) await sessions.releaseLimits(restarted);
    await sessions.retryQueues(restarted);
    await sessions.releaseLimits(restarted);
    const [busy] = (await restarted.thread(thread.id)).sessions;
    assert.deepEqual(sent, ['first']);
    assert.deepEqual(busy.queue.map(entry => entry.text), ['second']);
    assert.equal(busy.limited_until, undefined);
    assert.equal(busy.limit_resume, undefined);
    assert.equal((await restarted.thread(thread.id)).cards.filter(card => card.kind === 'result').length, 0);
  });
}

test('independent account switch releases a successful hold without changing the queue', async () => {
  const { hub, thread, target } = await fixture();
  target.hook_transport = 'structured-stop';
  target.queue.push({ text: 'first', source: 'user' }, { text: 'second', source: 'user' });
  await hub.save(thread);
  await sessions.event(hub, { ...completion({ reading: ordinaryLimit(), verified_answer: 'done' }), thread_id: thread.id }, undefined, { deliver: false });
  const saved = await hub.thread(thread.id);
  saved.sessions[0].account = 'another';
  saved.sessions[0].switching = { id: 'independent', from: 'default-gpt', to: 'another' };
  saved.sessions[0].limited_until = new Date(Date.now() - 1000).toISOString();
  await hub.save(saved);
  await sessions.releaseLimits(hub);
  assert.equal((await hub.thread(thread.id)).sessions[0].limit_resume, false);
  await sessions.event(hub, { thread_id: thread.id, session: 'agent', type: 'ready', pane_generation: 2, hook_transport: 'structured-stop', switch_id: 'independent' }, undefined, { deliver: false });
  const [after] = (await hub.thread(thread.id)).sessions;
  assert.equal(after.limited_until, undefined);
  assert.deepEqual(after.queue.map(entry => entry.text), ['first', 'second']);
});

test('late successful report uses its verified answer, and empty answers do not read an adjacent turn', async () => {
  const { hub, thread, target } = await fixture();
  Object.assign(target, { role: 'reviewer', started_by: 'lead', pane_generation: 2 });
  thread.sessions.push({ name: 'lead', role: 'lead', live: true, ready: true, turn_ended: false, queue: [] });
  await hub.save(thread);
  hub.call = async () => { throw new Error('must not request an unscoped transcript'); };
  const reading = { ...ordinaryLimit(), at: '2026-01-01T00:00:00.000Z', limited_until: '2026-01-01T01:00:00.000Z' };
  const prior = { ...completion({ reading, owns_turn: false }), thread_id: thread.id };
  await sessions.event(hub, { ...prior, delivery_id: 'empty', verified_answer: null, 'last-assistant-message': 'adjacent' }, undefined, { deliver: false });
  assert.equal((await hub.thread(thread.id)).cards.length, 0);
  await sessions.event(hub, { ...prior, verified_answer: 'original report', 'last-assistant-message': 'adjacent' }, undefined, { deliver: false });
  await sessions.event(hub, { ...prior, verified_answer: 'original report' }, undefined, { deliver: false });
  const saved = await hub.thread(thread.id);
  assert.equal(saved.sessions[0].turn_ended, false);
  assert.equal(saved.cards.filter(card => card.kind === 'result').length, 1);
  assert.deepEqual(saved.sessions[1].queue.map(item => item.text), ['[wc:from agent] result: original report']);
});

for (const [source, show] of [['user', 'replies'], ['result', 'private']]) test(`same-ID acceptance on an empty queue survives restart and recovers the original ordinary limit (${source} input)`, async () => {
  const { hub, thread, target } = await fixture();
  Object.assign(target, { role: 'lead', model: 'gpt-6.1-sol', hook_transport: 'structured-stop', turn_ended: true });
  delete target.managed_turn_generation;
  target.queue.push({ text: 'original', source });
  await hub.save(thread);
  const texts = [];
  hub.call = async (machine, url, method, body) => {
    if (url.startsWith('/v1/lead-input/')) throw Object.assign(new Error('not found'), { status: 404 });
    texts.push({ url, body });
    if (texts.length === 1) throw new Error('lost reply after acceptance');
    return { ok: true, duplicate: true, hook_transport: 'structured-stop', generation: 'accepted-turn',
      submission: { id: body.submit_id, state: 'running' }, turn_end_seq: 0 };
  };
  await sessions.deliver(hub, thread, target);
  await sessions.deliver(hub, thread, target);
  assert.equal(texts.length, 2);
  assert.equal(texts[0].body.submit_id, texts[1].body.submit_id);
  assert.equal(texts[0].body.text, texts[1].body.text);
  const saved = await hub.thread(thread.id);
  assert.equal(saved.sessions[0].queue.length, 0);
  assert.equal(saved.sessions[0].managed_turn_retry_generation, 'accepted-turn');
  const restarted = new Hub({ stateDir: hub.state.dir });
  await restarted.state.init();
  const reading = { ...ordinaryLimit(), at: '2026-01-01T00:00:00.000Z', limited_until: '2026-01-01T01:00:00.000Z' };
  const submitting = [];
  const recovering = [];
  restarted.call = async (machine, url, method, body) => {
    if (url.endsWith('/recover')) {
      recovering.push(body);
      if (body.generation === 'next') return { completion: null };
      return { completion: completion({ generation: 'accepted-turn', recovered: true,
        quota_interrupted: true, reading, submission: { id: texts[0].body.submit_id, state: 'aborted' } }) };
    }
    if (url.startsWith('/v1/lead-input/')) throw Object.assign(new Error('not found'), { status: 404 });
    if (url.endsWith('/submit')) { submitting.push(body); return { ok: true, generation: 'next' }; }
    throw new Error('unexpected machine call ' + url);
  };
  await sessions.retryQueues(restarted);
  await sessions.retryQueues(restarted);
  assert.deepEqual(recovering, [{ generation: 'accepted-turn' }, { generation: 'next' }]);
  const continued = submitting.map(item => splitFollowTrailer(item.text));
  assert.deepEqual(continued.map(item => item.text), ['Continue.']);
  // The `Continue.` itself is never shown; its output keeps the interrupted turn's visibility.
  assert.equal((await restarted.thread(thread.id)).follow_publication[followHash(continued[0].trailer)], show);
  assert.deepEqual(submitting[0].guard, { generation: 'accepted-turn', delivery_id: 'completion-new' });
});

test('a structured ordinary hold survives the earlier of two exhausted resets', async t => {
  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  const { hub, thread, target } = await fixture();
  const early = new Date(now + 60_000).toISOString();
  const late = new Date(now + 120_000).toISOString();
  target.queue.push({ text: 'waiting', source: 'user' });
  await hub.save(thread);
  const reading = { ...ordinaryLimit(), limited_until: late, five_hour: { used: 100, resets_at: early },
    week: { used: 100, resets_at: late } };
  await sessions.event(hub, { ...completion({ reading, verified_answer: 'done' }), thread_id: thread.id }, undefined, { deliver: false });
  now += 61_000;
  await sessions.releaseLimits(hub);
  const [stillHeld] = (await hub.thread(thread.id)).sessions;
  assert.equal(stillHeld.limited_until, late);
  assert.deepEqual(stillHeld.queue.map(item => item.text), ['waiting']);
});

test('a retried receipt already settled by Stop does not block the next direct completion', async () => {
  for (const generation of ['first-gen', undefined]) {
    const { hub, thread, target } = await fixture();
    Object.assign(target, { role: 'lead', model: 'gpt-6.1-sol', turn_ended: true, hook_transport: 'structured-stop' });
    delete target.managed_turn_generation;
    target.queue.push({ text: 'original', source: 'user' });
    await hub.save(thread);
    const calls = [];
    hub.call = async (_, route, method, body) => {
      if (route.startsWith('/v1/lead-input/')) throw Object.assign(new Error('not found'), { status: 404 });
      calls.push(body);
      if (calls.length === 1) throw new Error('reply lost after paste');
      return { ok: true, duplicate: true, hook_transport: 'structured-stop', generation,
        submission: { id: body.submit_id, state: 'done' } };
    };
    await sessions.deliver(hub, thread, target);
    const end = { ...completion({ generation, submission: { id: calls[0].submit_id, state: 'done' } }), thread_id: thread.id };
    await sessions.event(hub, end, undefined, { deliver: false });
    const saved = await hub.thread(thread.id);
    await sessions.deliver(hub, saved, saved.sessions[0]);
    const [afterRetry] = (await hub.thread(thread.id)).sessions;
    assert.equal(afterRetry.active_submit_id, undefined);
    assert.equal(afterRetry.turn_ended, true);
    await sessions.event(hub, { ...end, delivery_id: 'direct-stop', provider_turn_id: 'direct',
      generation: undefined, submission: undefined, turn_end_seq: 2 }, undefined, { deliver: false });
    assert.equal((await hub.thread(thread.id)).sessions[0].applied_turn_end_seq, 2);
  }
});

test('a startup Stop uses its own verified guard when queuing Continue for an expired limit', async () => {
  const { hub, thread, target } = await fixture();
  delete target.managed_turn_generation;
  await hub.save(thread);
  const calls = [];
  hub.call = async (_, route, method, body) => { calls.push({ route, body }); return { ok: true }; };
  const reading = { ...ordinaryLimit(), at: '2026-01-01T00:00:00.000Z', limited_until: '2026-01-01T01:00:00.000Z' };
  await sessions.event(hub, {
    ...completion({ generation: 'startup-guard', quota_interrupted: true, guarded: true, reading }),
    thread_id: thread.id,
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].route, '/v1/managed-turns/agent/submit');
  assert.equal(calls[0].body.text, 'Continue.');
  assert.deepEqual(calls[0].body.guard, { generation: 'startup-guard', delivery_id: 'completion-new' });
});

test('a structured interruption without a verified guard cannot auto-submit Continue', async () => {
  const { hub, thread, target } = await fixture();
  delete target.managed_turn_generation;
  await hub.save(thread);
  let calls = 0;
  hub.call = async () => { calls++; return { ok: true }; };
  const reading = { ...ordinaryLimit(), at: '2026-01-01T00:00:00.000Z', limited_until: '2026-01-01T01:00:00.000Z' };
  await sessions.event(hub, { ...completion({ generation: undefined, quota_interrupted: true, reading }), thread_id: thread.id });
  assert.equal(calls, 0);
  assert.deepEqual((await hub.thread(thread.id)).sessions[0].queue, []);
});
