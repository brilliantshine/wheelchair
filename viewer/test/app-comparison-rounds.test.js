'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const rounds = require('../app/comparison-rounds');
const sha = 'a'.repeat(40);
function fixture(revision = sha) {
  const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
  const caller = { name: 'builder', attempt_id: 'builder-attempt', role: 'sub-lead', live: true, local_run_id: 'run', comparison_build: { ...build } };
  return { thread: { local_run_id: 'run', comparison_build: build, sessions: [caller] }, caller, input: { attempt: 'open', pass: 1, slots: 2, revision } };
}
test('open replay is immutable and fresh same-revision rounds are distinct', () => {
  const { thread, caller, input } = fixture();
  const a = rounds.open(thread, caller, input);
  a.slots[0].children.push({ name: 'tamper' });
  assert.equal(rounds.open(thread, caller, input).slots[0].children.length, 0);
  assert.notEqual(rounds.open(thread, caller, { ...input, attempt: 'next' }).id, a.id);
  assert.throws(() => rounds.open(thread, caller, { ...input, slots: 3 }), /conflicts/);
});
test('two slots, explicit blocked replacement, replay and seal', () => {
  const { thread, caller, input } = fixture();
  const id = rounds.open(thread, caller, input).id;
  const child = (slot, name) => ({ round_id: id, slot, name, attempt_id: name, machine: 'm', revision: sha });
  rounds.bind(thread, caller, child(1, 'one'));
  rounds.bind(thread, caller, child(2, 'two'));
  assert.throws(() => rounds.bind(thread, caller, child(1, 'new')), /replacement/);
  const replacement = { ...child(1, 'new'), replaces: 'one', replaced_outcome: 'blocked' };
  assert.deepEqual(rounds.bind(thread, caller, replacement), rounds.bind(thread, caller, replacement));
  assert.throws(() => rounds.bind(thread, caller, { ...child(2, 'new'), replaces: 'two', replaced_outcome: 'blocked' }), /conflicts/);
  assert.deepEqual(rounds.roster(thread, caller, id, true).children.map(c => c.name), ['new', 'two']);
  assert.equal(rounds.verifierReport(thread, caller, id, 1).replaces, 'one');
  assert.throws(() => rounds.bind(thread, caller, { ...child(2, 'third'), replaces: 'two', replaced_outcome: 'blocked' }), /sealed/);
});
test('trusted revision maps and report identity', () => {
  const map = { app: sha, lib: 'b'.repeat(40) };
  const { thread, caller, input } = fixture(map);
  const id = rounds.open(thread, caller, input).id;
  rounds.bind(thread, caller, { round_id: id, slot: 1, name: 'one', attempt_id: 'a', machine: 'm', revision: { ...map } });
  assert.deepEqual(rounds.workerReport({ task: 'T1', acceptance_id: 'accept', revision: map }), { task: 'T1', acceptance_id: 'accept', revision: map });
  assert.deepEqual(rounds.verifierReport(thread, caller, id, 1).revision, map);
  assert.throws(() => rounds.open(thread, caller, { ...input, attempt: 'bad', revision: 'abcd' }), /revision/);
});
test('reject stale, wrong self, role, planning, post-verification and mode', () => {
  for (const mutate of [({caller}) => { caller.local_run_id = 'old'; }, ({thread, caller}) => { thread.sessions = [{ ...caller }]; }, ({caller}) => { caller.role = 'lead'; }, ({caller}) => { caller.planning = {}; }, ({caller}) => { caller.post_verify_card = 'pv'; }, ({thread}) => { thread.comparison_build.mode = 'standalone'; }]) {
    const f = fixture(); mutate(f); assert.throws(() => rounds.open(f.thread, f.caller, f.input));
  }
});

test('finished-round comparison remains visible and new builds cannot pair its mockup', async () => {
  const t = require('./helpers/finished-round').finishedRound();
  t.slug = 'second'; t.local_run_id = 'run-2';
  t.comparison_groups = [{ id: 'old-group', local_run_id: 'run-1', shared_at: '2026-01-01T00:01:00Z', entries: [] }];
  assert.equal(require('../app/chat-comparisons').rows(t).length, 1);
  await assert.rejects(require('../app/comparison-media').prepare({}, t, { id: 'mockup' }), e => e.status === 422);
});

test('an earlier round builder cannot open a comparison in the current round', () => {
  const t = require('./helpers/finished-round').finishedRound();
  const old = t.sessions.find(s => s.name === 'sub');
  old.live = true; old.attempt_id = 'old'; old.local_run_id = 'run-2';
  old.comparison_build = t.comparison_build = { run_id: 'run-2', approval_id: 'new', mode: 'comparison' };
  t.local_run_id = 'run-2';
  assert.throws(() => rounds.open(t, old, { attempt: 'a', pass: 1, slots: 1, revision: sha }), /active build/);
});
