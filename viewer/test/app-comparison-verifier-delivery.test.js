'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const sessions = require('../app/sessions');
const { Hub } = require('../app/hub');

test('new recovery events require the registered machine before event processing', async () => {
  let reads = 0;
  const hub = {
    withCoordinatedThread: async (_id, fn) => fn(),
    thread: async () => { reads++; return { machine: 'registered-machine' }; },
  };
  for (const payload of [
    { thread_id: 'thread', type: 'turn-ended', report_lookup: { event_id: 'original' } },
    { thread_id: 'thread', type: 'verifier-report-unresolved' },
  ]) {
    for (const source of [undefined, 'other-machine']) {
      await assert.rejects(Hub.prototype.event.call(hub, payload, source), { status: 403 });
    }
  }
  assert.equal(reads, 4);
});

function fixture() {
  const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
  const revision = 'a'.repeat(40);
  const starter = { name: 'builder', role: 'sub-lead', live: true, attempt_id: 'owner', local_run_id: 'run', comparison_build: build, queue: [] };
  const verifier = { name: 'verifier', role: 'verifier', started_by: 'builder', attempt_id: 'attempt', local_run_id: 'run', comparison_build: build, comparison_report: { round_id: 'round', slot: 1, pass: 1, revision }, cli: 'claude', live: false };
  const child = { name: verifier.name, attempt_id: verifier.attempt_id, started_by: starter.name, machine: 'machine', revision };
  let thread = { id: 'thread', machine: 'machine', local_run_id: 'run', comparison_build: build, sessions: [starter, verifier], cards: [], comparison_rounds: [{ id: 'round', starter: 'builder', starter_attempt: 'owner', local_run_id: 'run', pass: 1, revision, build, slots: [{ slot: 1, children: [child] }] }] };
  let locked = false, response = null, calls = [];
  const hub = {
    thread: async () => thread, allThreads: async () => [thread], save: async () => {},
    withCoordinatedThread: async (_id, fn) => { assert.equal(locked, false); locked = true; try { return await fn(); } finally { locked = false; } },
    call: async (machine, path, method, body) => { assert.equal(locked, false); calls.push({ machine, path, method, body: structuredClone(body) }); if (!response) throw Error('offline'); return response(body); },
  };
  return { hub, get thread() { return thread; }, restart() { thread = structuredClone(thread); }, setResponse(fn) { response = fn; }, calls };
}

test('selected report is durable before independent retry, and receipts must match', async () => {
  const f = fixture();
  await sessions.event(f.hub, { thread_id: 'thread', session: 'verifier', type: 'turn-ended', delivery_id: 'event', 'last-assistant-message': 'VERDICT: BLOCKED\nEvidence' }, undefined, { deliver: false });
  assert.equal(f.calls.length, 0);
  assert.equal(f.thread.sessions[1].outcome, 'blocked');
  const item = f.thread.comparison_rounds[0]._registrations[0];
  assert.equal(item.payload.report_text, 'VERDICT: BLOCKED\nEvidence');
  assert.equal(f.thread.sessions[0].queue[0].text, '[wc:from verifier] result: VERDICT: BLOCKED\nEvidence\n\nComparison result ' + item.result_id + ' in cohort round.');
  assert.deepEqual(sessions.publicSession(f.thread.sessions[0]).queue, []);
  assert.deepEqual(sessions.publicQueues(f.thread.queues).builder, []);
  assert.equal(f.thread.cards[0].summary, item.payload.report_text);
  await sessions.retryQueues(f.hub);
  assert.equal(item.state, 'pending');
  f.restart();
  f.setResponse(() => ({ accepted: true }));
  await sessions.retryQueues(f.hub);
  assert.equal(f.thread.comparison_rounds[0]._registrations[0].state, 'pending');
  f.setResponse(body => ({ accepted: true, result_id: body.result_id }));
  await sessions.retryQueues(f.hub);
  assert.equal(f.thread.comparison_rounds[0]._registrations[0].state, 'accepted');
  assert.deepEqual(f.calls.map(c => c.body), [item.payload, item.payload, item.payload]);
  assert.equal(f.calls[0].path, '/v1/comparisons/verifier-report');
});

test('standalone reports stay on the existing delivery path', async () => {
  const f = fixture();
  f.thread.sessions[1].comparison_build = { mode: 'standalone' };
  await sessions.event(f.hub, { thread_id: 'thread', session: 'verifier', type: 'turn-ended', delivery_id: 'event', 'last-assistant-message': 'VERDICT: PASS' }, undefined, { deliver: false });
  assert.equal(f.thread.comparison_rounds[0]._registrations, undefined);
  assert.equal(f.thread.sessions[0].queue[0].text, '[wc:from verifier] result: VERDICT: PASS');
});

test('a new exact round closes stopped older attempts without registering a late report', async () => {
  const f = fixture();
  await sessions.event(f.hub, { thread_id: 'thread', session: 'verifier', type: 'turn-ended', delivery_id: 'event', 'last-assistant-message': 'VERDICT: BLOCKED' }, undefined, { deliver: false });
  const older = f.thread.comparison_rounds[0];
  older.starter = 'builder';
  f.thread.comparison_rounds.push({ ...older, id: 'fresh', slots: [{ slot: 1, children: [] }], _registrations: [] });
  await sessions.retryQueues(f.hub);
  assert.equal(older._registrations[0].state, 'pending');
  assert.equal(f.calls[0].path, '/v1/comparisons/abandon');
  f.restart();
  f.setResponse(() => ({ abandoned: true }));
  await sessions.retryQueues(f.hub);
  assert.deepEqual(f.thread.comparison_rounds[0]._closed_children, ['verifier']);
  assert.equal(f.thread.comparison_rounds[0]._registrations[0].state, 'abandoned');
  await sessions.retryQueues(f.hub);
  assert.deepEqual(f.calls.map(x => x.path), ['/v1/comparisons/abandon', '/v1/comparisons/abandon']);
  assert.deepEqual(f.calls[0].body, f.calls[1].body);
});

test('exact report lookup survives restart and excludes a later completion', async () => {
  const f = fixture();
  f.thread.sessions[1].cli = 'codex';
  const first = { thread_id: 'thread', session: 'verifier', type: 'turn-ended', delivery_id: 'original', report_lookup: { event_id: 'original' } };
  await sessions.event(f.hub, first, undefined, { deliver: false });
  assert.equal(f.calls.length, 0);
  assert.equal(f.thread._report_lookup_work[0].state, 'pending');
  await sessions.event(f.hub, first, undefined, { deliver: false });
  await sessions.event(f.hub, { ...first, delivery_id: 'later', report_lookup: { event_id: 'later' }, 'last-assistant-message': 'VERDICT: PASS\nlater' }, undefined, { deliver: false });
  assert.equal(f.thread.cards.length, 0);
  f.restart();
  f.setResponse(body => body.event_id === 'original' ? { state: 'found', text: 'VERDICT: BLOCKED\noriginal' } : { state: 'unresolved' });
  await sessions.retryQueues(f.hub);
  assert.equal(f.thread._report_lookup_work[0].state, 'settled');
  assert.equal(f.thread.cards.length, 1);
  assert.match(f.thread.cards[0].summary, /original/);
  assert.equal(f.thread.comparison_rounds[0]._registrations[0].payload.report_text, 'VERDICT: BLOCKED\noriginal');
  assert.equal(f.calls[0].path, '/v1/report-lookup');
  assert.equal(f.calls[0].body.event_id, 'original');
});

test('unresolved observation does not end a turn and later exact proof clears it', async () => {
  const f = fixture();
  f.thread.sessions[1].cli = 'codex';
  const binding = require('../app/comparison-results.js').binding(f.thread, f.thread.sessions[1]);
  const observation = { thread_id: 'thread', session: 'verifier', type: 'verifier-report-unresolved', delivery_id: 'notice', report_lookup: { event_id: 'original' }, binding, reason: 'unavailable' };
  await sessions.event(f.hub, observation, undefined, { deliver: false });
  assert.equal(f.thread.sessions[1].turn_ended, undefined);
  assert.equal(f.thread.sessions[1].finished, undefined);
  assert.equal(f.thread.cards.length, 0);
  assert.equal(f.thread._report_lookup_work[0].observed_unresolved, true);
  f.restart();
  await sessions.event(f.hub, { thread_id: 'thread', session: 'verifier', type: 'turn-ended', delivery_id: 'original', report_lookup: { event_id: 'original' } }, undefined, { deliver: false });
  f.setResponse(() => ({ state: 'unresolved', reason: 'private source path' }));
  await sessions.retryQueues(f.hub);
  assert.equal(f.thread._report_lookup_work[0].state, 'unresolved');
  assert.doesNotMatch(f.thread._report_lookup_work[0].reason, /private source/);
  f.restart();
  f.setResponse(() => ({ state: 'found', text: 'VERDICT: PASS\nrestored' }));
  await sessions.retryQueues(f.hub);
  assert.equal(f.thread._report_lookup_work[0].state, 'settled');
  assert.equal(f.thread._report_lookup_work[0].observed_unresolved, undefined);
  await sessions.event(f.hub, { ...observation, delivery_id: 'notice-again' }, undefined, { deliver: false });
  assert.equal(f.thread._report_lookup_work[0].state, 'settled');
  assert.equal(f.thread.cards.length, 1);
});

test('a lookup response cannot settle a changed saved binding', async () => {
  const f = fixture();
  f.thread.sessions[1].cli = 'codex';
  await sessions.event(f.hub, { thread_id: 'thread', session: 'verifier', type: 'turn-ended', delivery_id: 'original', report_lookup: { event_id: 'original' } }, undefined, { deliver: false });
  let release;
  f.setResponse(() => new Promise(resolve => { release = resolve; }));
  const retry = sessions.retryQueues(f.hub);
  const deadline = Date.now() + 2000;
  while (!release && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(release);
  f.thread._report_lookup_work[0].binding.attempt_id = 'different';
  release({ state: 'found', text: 'VERDICT: PASS' });
  await retry;
  assert.equal(f.thread.cards.length, 0);
  assert.equal(f.thread._report_lookup_work[0].state, 'pending');
});

test('lookup expiry preserves unresolved status and stops background reads', async () => {
  const f = fixture();
  f.thread.sessions[1].cli = 'codex';
  await sessions.event(f.hub, { thread_id: 'thread', session: 'verifier', type: 'turn-ended', delivery_id: 'original', report_lookup: { event_id: 'original' } }, undefined, { deliver: false });
  const work = f.thread._report_lookup_work[0];
  f.hub.reportNow = () => work.admitted_at + 24 * 60 * 60 * 1000 + 1;
  f.setResponse(() => ({ state: 'found', text: 'VERDICT: PASS' }));
  await sessions.retryQueues(f.hub);
  assert.equal(work.state, 'unresolved');
  assert.equal(work.expired, true);
  assert.equal(work.event_id, 'original');
  assert.ok(work.reason);
  f.restart();
  await sessions.retryQueues(f.hub);
  assert.equal(f.calls.length, 0);
  assert.equal(f.thread.cards.length, 0);
});
