'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const results = require('../app/comparison-results');
const sha = 'a'.repeat(40);
function fixture() {
  const comparison_build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
  const builder = { name: 'builder', role: 'sub-lead', local_run_id: 'run', comparison_build };
  const worker = { name: 'worker', role: 'worker', attempt_id: 'attempt', started_by: 'builder', local_run_id: 'run', comparison_build, comparison_report: { task: 'T1', acceptance_id: 'accept', revision: sha } };
  const thread = { machine: 'machine', local_run_id: 'run', comparison_build, sessions: [builder, worker], cards: [] };
  const card = { kind: 'result', task: 'T1', outcome: 'done', report: 'reports/T1.md', commit: sha };
  const adjunct = { machine: 'machine', key: 'key', id: 'result', revision: sha, report: { path: 'reports/T1.md' } };
  const checkpoint = { machine: 'machine', sharing_session: 'builder', run_id: 'run', result_ids: ['result'] };
  return { thread, builder, worker, card, adjunct, checkpoint };
}
test('worker reservation survives rolling eviction and rejects changed retries', () => {
  const f = fixture();
  assert.equal(results.reserveWorker(f.thread, f.worker, f.card, f.adjunct).replay, false);
  f.thread.cards.push({ ...f.card, id: 'result', session: 'worker' });
  f.thread.delivered_ids = Array.from({ length: 500 }, (_, i) => String(i));
  assert.equal(results.reserveWorker(f.thread, f.worker, f.card, f.adjunct).replay, true);
  assert.equal(results.resolve(f.thread, 'machine', 'result', f.builder, f.checkpoint).id, 'result');
  assert.throws(() => results.reserveWorker(f.thread, f.worker, { ...f.card, summary: 'changed' }, f.adjunct));
  for (const mutation of [x => x.machine = 'wrong', x => x.run_id = 'wrong', x => x.result_ids = []]) {
    const c = structuredClone(f.checkpoint); mutation(c); assert.throws(() => results.resolve(f.thread, 'machine', 'result', f.builder, c));
  }
  assert.throws(() => results.resolve(f.thread, 'other', 'result', f.builder, f.checkpoint));
  assert.throws(() => results.resolve(f.thread, 'machine', 'unknown', f.builder, f.checkpoint));
  f.worker.role = 'verifier'; assert.throws(() => results.resolve(f.thread, 'machine', 'result', f.builder, f.checkpoint));
});
test('different committed report and replacement reserve distinct identities', () => {
  const f = fixture(); results.reserveWorker(f.thread, f.worker, f.card, f.adjunct);
  const next = 'b'.repeat(40);
  assert.throws(() => results.reserveWorker(f.thread, f.worker, { ...f.card, commit: next }, f.adjunct));
  assert.equal(results.reserveWorker(f.thread, f.worker, { ...f.card, commit: next }, { ...f.adjunct, id: 'next', key: 'next', revision: next }).entry.id, 'next');
  f.worker.attempt_id = 'replacement';
  assert.equal(results.reserveWorker(f.thread, f.worker, { ...f.card, commit: next }, { ...f.adjunct, id: 'replacement', key: 'replacement', revision: next }).entry.id, 'replacement');
});
test('same revision verifiers have distinct identities and sealed final cohort', () => {
  const f = fixture();
  const make = (name, slot) => ({ name, role: 'verifier', attempt_id: name, started_by: 'builder', local_run_id: 'run', comparison_build: f.thread.comparison_build, comparison_report: { round_id: 'round', slot, pass: 1, revision: sha } });
  const one = make('one', 1), two = make('two', 2);
  f.thread.sessions.push(one, two);
  const child = s => ({ name: s.name, attempt_id: s.attempt_id, started_by: s.started_by, machine: 'machine', revision: sha });
  const round = { id: 'round', local_run_id: 'run', build: f.thread.comparison_build, pass: 1, revision: sha, sealed: true, slots: [{ slot: 1, children: [child(one)] }, { slot: 2, children: [child(two)] }] };
  f.thread.comparison_rounds = [round];
  const a = results.reserveVerifier(f.thread, one, 'machine', { event_id: 'event1', report: { path: 'one.md' } });
  const b = results.reserveVerifier(f.thread, two, 'machine', { event_id: 'event2' });
  assert.notEqual(a.id, b.id);
  const checkpoint = { ...f.checkpoint, result_ids: [a.id, b.id], cohort: round.slots.map(s => ({ slot: s.slot, ...s.children.at(-1) })) };
  assert.equal(results.resolve(f.thread, 'machine', a.id, f.builder, checkpoint).id, a.id);
  assert.throws(() => results.resolve(f.thread, 'machine', a.id, f.builder, { ...checkpoint, cohort: checkpoint.cohort.slice(0, 1) }));
  const replacement = make('replacement', 1); replacement.comparison_report.replaces = 'one'; f.thread.sessions.push(replacement);
  round.sealed = false;
  round.slots[0].children.push({ ...child(replacement), replaces: 'one' });
  round.sealed = true;
  assert.throws(() => results.resolve(f.thread, 'machine', a.id, f.builder, checkpoint));
  const c = results.reserveVerifier(f.thread, replacement, 'machine', { event_id: 'event3', report: { path: 'replacement.md' } });
  assert.notEqual(a.id, c.id);
});

test('real card acceptance uses private receipt before rolling dedup and keeps legacy results', async () => {
  const { acceptCard } = require('../app/cards');
  const f = fixture();
  Object.assign(f.thread, { id: 'thread', pinned: {}, queues: {}, delivered_ids: [] });
  f.builder.queue = [];
  const hub = { thread: async () => f.thread, updateThread: async (_id, fn) => fn(f.thread), session: (thread, name) => thread.sessions.find(s => s.name === name), deliver: async () => {} };
  const payload = { ...f.card, summary: 'Completed.', thread_id: 'thread', session: 'worker', delivery_id: 'result', comparison: { private: 'private-machine-path' } };
  const first = await acceptCard(hub, payload, null, null, null, f.adjunct);
  assert.equal(first.id, 'result');
  f.thread.delivered_ids = Array.from({ length: 500 }, (_, i) => String(i));
  const again = await acceptCard(hub, payload, null, null, null, f.adjunct);
  assert.equal(again.id, first.id);
  assert.equal(f.thread.cards.length, 1);
  assert.doesNotMatch(JSON.stringify(f.thread.cards), /private-machine-path/);
  await assert.rejects(acceptCard(hub, { ...payload, summary: 'Changed.' }, null, null, null, f.adjunct));
  const legacy = { name: 'legacy', role: 'worker', started_by: 'builder' }; f.thread.sessions.push(legacy);
  const ordinary = await acceptCard(hub, { kind: 'result', task: 'T2', outcome: 'done', summary: 'Done.', thread_id: 'thread', session: 'legacy', delivery_id: 'legacy-id' });
  assert.equal(ordinary.id, 'legacy-id');
});

test('multi-repository report binds its alias and full revision map', () => {
  const f = fixture();
  const revisions = { app: sha, lib: 'b'.repeat(40) };
  f.worker.comparison_report.revision = revisions;
  const card = { ...f.card, report: 'app:reports/T1.md', commits: revisions }; delete card.commit;
  const adjunct = { ...f.adjunct, revision: revisions, report: { alias: 'app', path: 'reports/T1.md' } };
  assert.equal(results.reserveWorker(f.thread, f.worker, card, adjunct).entry.id, 'result');
  assert.throws(() => results.reserveWorker(f.thread, f.worker, card, { ...adjunct, report: { alias: 'other', path: 'reports/T1.md' } }));
});
