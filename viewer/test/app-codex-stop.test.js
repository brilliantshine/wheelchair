'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub.js');
const sessions = require('../app/sessions.js');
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
  assert.equal(saved.cards.filter(card => card.reason === 'lead_turn_failure').length, 1);
  assert.deepEqual(await require('../app/usage.js').readings(hub), {});
  assert.equal(Object.hasOwn(sessions.publicSession(lead), 'structured_model_reassessment'), false);
  await sessions.event(hub, { ...event, delivery_id: 'other-stop', thread_id: thread.id, model_evidence: { ...event.model_evidence, effort: 'low' } }, '2026-01-02T00:00:00.000Z', { deliver: false });
  saved = await hub.thread(thread.id); lead = saved.sessions[0];
  assert.equal(lead.structured_model_reassessment.effort, 'medium');
  assert.equal(lead.structured_model_reassessment.at, observed);
  assert.equal(saved.cards.filter(card => card.reason === 'lead_turn_failure').length, 1);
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
