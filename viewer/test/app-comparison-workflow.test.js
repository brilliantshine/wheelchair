'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const workflow = require('../app/comparison-workflow');
const cli = require('../app/wc');
const revision = 'a'.repeat(40);
function fixture() {
  const build = { run_id: 'run', approval_id: 'approval', mode: 'comparison' };
  const caller = { name: 'builder', attempt_id: 'build-attempt', role: 'sub-lead', live: true, local_run_id: 'run', comparison_build: build };
  return { caller, thread: { id: 'thread', machine: 'machine', local_run_id: 'run', comparison_build: build, sessions: [caller], cards: [] } };
}
test('private roster opens under authenticated build and exact retries retain checked revision', async () => {
  const {thread, caller} = fixture();
  const input = { attempt: 'open', pass: 1, slots: 2, revision: 'caller revision is ignored' };
  const deps = { slotLimit: 2, resolveRevision: async () => revision };
  const first = await workflow.open(thread, caller, input, deps);
  assert.deepEqual(first.slots, [1, 2]);
  assert.deepEqual(await workflow.open(thread, caller, input, deps), first);
  assert.equal(thread.comparison_rounds[0].revision, revision);
  assert.deepEqual(await workflow.open(thread, caller, input, { ...deps, resolveRevision: async () => 'b'.repeat(40) }), first);
  await assert.rejects(workflow.open(thread, caller, {...input, slots: 3}, deps), /slot count/);
  caller.local_run_id = 'old';
  await assert.rejects(workflow.open(thread, caller, input, deps), /stale/);
});
test('CLI sends roster and launch flags through private session namespace', () => {
  assert.deepEqual(cli.sessionRequest('verification-open', ['--attempt','key','--pass','2','--slots','2']), {path:'/session',body:{action:'verification-open',attempt:'key',pass:2,slots:2}});
  assert.throws(() => cli.sessionRequest('verification-open', ['--attempt','key','--pass','1','--slots','3']), /slots/);
});

function launch(f, name, role = 'verifier', attempt = name) {
  const session = { name, role, attempt_id: attempt, started_by: f.caller.name, local_run_id: 'run' };
  const body = { thread_id: f.thread.id, name, role, attempt_id: attempt, started_by: f.caller.name };
  f.thread.sessions.push(session); return { session, body };
}
async function opened(f, attempt = 'round', revisionValue = revision) {
  return workflow.open(f.thread, f.caller, { attempt, pass: 1, slots: 1 }, { slotLimit: 2, resolveRevision: async request => {
    assert.deepEqual(request, { thread_id: 'thread', session: 'builder', attempt_id: 'build-attempt', local_run_id: 'run' }); return revisionValue;
  } });
}
test('an open receipt survives a later HEAD change or machine outage', async () => {
  const f = fixture(), initial = await opened(f);
  const resolveRevision = () => assert.fail('exact replay must use the recorded revision');
  const input = { attempt: 'round', pass: 1, slots: 1 };
  const authority = { slotLimit: 2, resolveRevision };
  assert.deepEqual(await workflow.open(f.thread, f.caller, input, authority), initial);
  await assert.rejects(workflow.open(f.thread, f.caller, { ...input, pass: 2 }, authority), /conflicts/);
});
test('binds trusted alias heads, exact child and blocked replacement atomically', async () => {
  const f = fixture(), heads = { one: revision, two: 'b'.repeat(40) };
  const { round_id } = await opened(f, 'open', heads), one = launch(f, 'one');
  const input = { round_id, slot: 1 };
  assert.deepEqual(workflow.bind(f.thread, f.caller, one.session, one.body, input), { round_id, slot: 1, pass: 1, revision: heads, slot_count: 1 });
  assert.deepEqual(workflow.bind(f.thread, f.caller, one.session, one.body, input), one.session.comparison_report);
  const two = launch(f, 'two'); two.body.comparison_report = { wrong: true };
  let before = structuredClone(f.thread);
  assert.throws(() => workflow.bind(f.thread, f.caller, two.session, two.body, { ...input, replaces: 'one' }), /conflicts/);
  assert.deepEqual(f.thread, before);
  delete two.body.comparison_report;
  assert.throws(() => workflow.bind(f.thread, f.caller, two.session, two.body, { ...input, replaces: 'one', replaced_outcome: 'blocked' }), /blocked/);
  one.session.status = 'blocked';
  two.body.attempt_id = 'wrong'; before = structuredClone(f.thread);
  assert.throws(() => workflow.bind(f.thread, f.caller, two.session, two.body, { ...input, replaces: 'one' }), /launch/);
  assert.deepEqual(f.thread, before); two.body.attempt_id = 'two';
  assert.equal(workflow.bind(f.thread, f.caller, two.session, two.body, { ...input, replaces: 'one' }).replaces, 'one');
  assert.equal(f.thread.comparison_rounds[0].slots[0].children.length, 2);
});
test('worker task and exact starter are authoritative; legacy and standalone remain untouched', () => {
  const f = fixture(); f.thread.pinned = { progress: { tasks: [{ id: 'T1', status: 'in_progress' }] } };
  const w = launch(f, 'worker', 'worker'), input = { task: 'T1' };
  const activeTask = { task: 'T1', acceptance_id: 'accepted', started_by: 'builder', local_run_id: 'run' };
  assert.throws(() => workflow.bind(f.thread, f.caller, w.session, w.body, input, { activeTask: { ...activeTask, started_by: 'other' } }), /active/);
  assert.deepEqual(workflow.bind(f.thread, f.caller, w.session, w.body, input, { activeTask }), { task: 'T1', acceptance_id: 'accepted' });
  const wrong = launch(f, 'wrong', 'worker'); wrong.session.started_by = 'other';
  assert.throws(() => workflow.bind(f.thread, f.caller, wrong.session, wrong.body, input, { activeTask }), /launch/);
  for (const build of [undefined, { run_id: 'run', approval_id: 'approval', mode: 'standalone' }]) {
    f.caller.comparison_build = build; const legacy = launch(f, `legacy-${!!build}`, 'worker');
    const before = structuredClone(legacy); assert.equal(workflow.bind(f.thread, f.caller, legacy.session, legacy.body, input), null); assert.deepEqual(legacy, before);
  }
});
test('capture grant requires exact saved machine proof and carries same-run ancestry', () => {
  const f = fixture(); f.caller.live = false;
  const replacement = { name: 'next', attempt_id: 'next-attempt', role: 'sub-lead', local_run_id: 'run', comparison_build: f.thread.comparison_build };
  f.thread.sessions.push(replacement);
  const worker = launch(f, 'worker', 'worker'); worker.session.comparison_build = f.thread.comparison_build;
  const proof = { thread_id: 'thread', machine: 'machine', local_run_id: 'run', name: 'builder', attempt_id: 'build-attempt', replacement_name: 'next', replacement_attempt_id: 'next-attempt', build: f.thread.comparison_build };
  for (const wrong of [{ ...proof, machine: 'other' }, { ...proof, local_run_id: 'old' }, { ...proof, attempt_id: 'other' }]) assert.throws(() => workflow.captureGrant(f.thread, replacement, f.caller, wrong), /predecessor/);
  delete f.caller.comparison_build; // verified pre-upgrade record
  const grant = workflow.captureGrant(f.thread, replacement, f.caller, proof);
  assert.deepEqual(grant.predecessors[0].reporters, [{ name: 'worker', attempt_id: 'worker' }]);
  replacement.comparison_capture_grant = grant; replacement.live = false;
  const next = { ...replacement, name: 'last', attempt_id: 'last-attempt' }; delete next.comparison_capture_grant; f.thread.sessions.push(next);
  const second = workflow.captureGrant(f.thread, next, replacement, { ...proof, name: 'next', attempt_id: 'next-attempt', replacement_name: 'last', replacement_attempt_id: 'last-attempt' });
  assert.deepEqual(second.predecessors[0], grant.predecessors[0]);
  f.thread.local_run_id = 'old'; assert.throws(() => workflow.captureGrant(f.thread, next, replacement, proof), /predecessor/);
  f.thread.local_run_id = 'run';
  const standalone = { ...f.thread.comparison_build, mode: 'standalone' };
  f.thread.comparison_build = replacement.comparison_build = standalone;
  delete worker.session.comparison_build;
  delete worker.session.attempt_id;
  assert.deepEqual(workflow.captureGrant(f.thread, replacement, f.caller, { ...proof, build: standalone }), {
    thread_id: 'thread', local_run_id: 'run', predecessors: [{ name: 'builder', attempt_id: 'build-attempt', reporters: [{ name: 'worker' }] }],
  });
});
test('selected transcript registration is private, stable and requires exact receipt', async () => {
  const f = fixture(), { round_id } = await opened(f), one = launch(f, 'one');
  workflow.bind(f.thread, f.caller, one.session, one.body, { round_id, slot: 1 });
  const selected = { event_id: 'event', report_text: 'private report' };
  const result = workflow.selectVerifier(f.thread, one.session, 'machine', selected);
  assert.deepEqual(workflow.selectVerifier(f.thread, one.session, 'machine', selected), result);
  const pending = workflow.registration(f.thread, round_id, result.id);
  assert.deepEqual(pending.payload, { thread_id: 'thread', local_run_id: 'run', session: 'one', attempt_id: 'one', result_id: result.id, report_text: 'private report' });
  assert.equal(f.thread.comparison_rounds[0]._registrations.length, 1);
  assert.throws(() => workflow.selectVerifier(f.thread, one.session, 'machine', { ...selected, report_text: 'changed' }), /conflicts/);
  assert.throws(() => workflow.reconcile(f.thread, round_id, result.id, { accepted: true, result_id: 'other' }), /receipt/);
  assert.equal(workflow.reconcile(f.thread, round_id, result.id, { accepted: true, result_id: result.id }).state, 'accepted');
  assert.equal(workflow.reconcile(f.thread, round_id, result.id, { accepted: true, result_id: result.id }).state, 'accepted');
  const newer = await opened(f, 'new');
  let closed; await workflow.closeAttempt(f.thread, round_id, one.session, async x => { closed = x; });
  assert.equal(closed.round_id, round_id); assert.notEqual(closed.round_id, newer.round_id);
  const two = launch(f, 'two'); workflow.bind(f.thread, f.caller, two.session, two.body, { round_id: newer.round_id, slot: 1 });
  const second = workflow.selectVerifier(f.thread, two.session, 'machine', selected);
  assert.notEqual(second.id, result.id);
  two.session.status = 'blocked';
  const replacement = launch(f, 'replacement');
  workflow.bind(f.thread, f.caller, replacement.session, replacement.body, { round_id: newer.round_id, slot: 1, replaces: 'two' });
  assert.notEqual(workflow.selectVerifier(f.thread, replacement.session, 'machine', selected).id, second.id);
});
test('CLI builds planned child flags with numeric slot', () => {
  const file = require('node:path').join(__dirname, 'app-comparison-workflow.test.js');
  const req = cli.sessionRequest('start', ['--role', 'verifier', '--attempt', 'a', '--brief-file', file, '--verification-round', 'r', '--verification-slot', '2', '--verification-replaces', 'old']);
  assert.equal(req.body.verification_round, 'r'); assert.equal(req.body.verification_slot, 2); assert.equal(req.body.verification_replaces, 'old');
  assert.throws(() => cli.sessionRequest('start', ['--role', 'verifier', '--attempt', 'a', '--brief-file', file, '--verification-slot', '3']), /slot/);
  const worker = cli.sessionRequest('start', ['--role', 'worker', '--attempt', 'a', '--brief-file', file, '--task', 'T1']); assert.equal(worker.body.task, 'T1');
});

test('historical settlement preserves identity and private receipt across owner change', async () => {
  const recovery = require('../app/comparison-recovery');
  const results = require('../app/comparison-results');
  const f = fixture(), { round_id } = await opened(f), one = launch(f, 'one');
  workflow.bind(f.thread, f.caller, one.session, one.body, { round_id, slot: 1 });
  const binding = results.binding(f.thread, one.session);
  const selected = { event_id: 'original', report_text: 'private' };
  const entry = workflow.selectVerifier(f.thread, one.session, 'machine', selected);
  f.caller.live = false;
  assert.equal(workflow.classifyRegistration(f.thread, round_id, entry.id).payload.history_only, true);
  workflow.reconcile(f.thread, round_id, entry.id, { accepted: true, result_id: entry.id });
  const next = { ...f.caller, name: 'next', attempt_id: 'next', live: true };
  f.thread.sessions.push(next);
  assert.equal(recovery.status(f.thread, next, binding).result_id, entry.id);
  assert.equal(recovery.read(f.thread, next, binding, entry.id).text, 'private');
  assert.deepEqual(recovery.request(f.thread, next, binding, 'preserve'), { action: 'preserve', thread_id: 'thread', binding });
  assert.throws(() => recovery.read(f.thread, f.caller, binding, entry.id));
  assert.throws(() => recovery.read(f.thread, next, { ...binding, slot: 2 }, entry.id));
  assert.throws(() => recovery.read(f.thread, next, binding, 'other'));
  assert.equal(workflow.selectVerifier(f.thread, one.session, 'machine', selected).id, entry.id);
});

test('private recovery CLI carries an exact tuple and rejects missing or extra arguments', () => {
  for (const action of ['verification-reconcile', 'verification-report', 'verification-settle']) {
    const args = ['--verification-round', 'r', '--verification-slot', '2', '--attempt', 'a', ...(action === 'verification-report' ? ['--result', 'id'] : [])];
    assert.deepEqual(cli.sessionRequest(action, args), { path: '/session', body: { action, verification_round: 'r', verification_slot: 2, attempt: 'a', ...(action === 'verification-report' ? { result: 'id' } : {}) } });
    assert.throws(() => cli.sessionRequest(action, args.slice(0, 5)));
    assert.throws(() => cli.sessionRequest(action, [...args, '--extra', 'x']));
    assert.throws(() => cli.sessionRequest(action, args.map(x => x === '2' ? '3' : x)));
  }
  assert.throws(() => cli.sessionRequest('verification-report', ['--verification-round', 'r', '--verification-slot', '1', '--attempt', 'a', '--result']));
});

test('historical recovery fences old responses and gates fresh work on custody and exact stop', async () => {
  const recovery = require('../app/comparison-recovery'), results = require('../app/comparison-results');
  const f = fixture(), { round_id } = await opened(f), one = launch(f, 'one');
  workflow.bind(f.thread, f.caller, one.session, one.body, { round_id, slot: 1 });
  const binding = results.binding(f.thread, one.session);
  f.caller.live = false;
  const next = { ...f.caller, name: 'next', attempt_id: 'next', live: true };
  f.thread.sessions.push(next);
  assert.equal(recovery.list(f.thread, next)[0].state, 'unresolved');
  assert.throws(() => recovery.prepareFresh(f.thread, next));
  const old = recovery.begin(f.thread, next, binding, 'reconcile');
  const current = recovery.begin(f.thread, next, binding, 'reconcile');
  assert.throws(() => recovery.apply(f.thread, next, binding, 'reconcile', old.token, { state: 'found', event_id: 'old', text: 'old' }));
  recovery.apply(f.thread, next, binding, 'reconcile', current.token, { state: 'pending', reason: 'waiting' });
  assert.equal(recovery.status(f.thread, next, binding).state, 'pending');
  const preserve = recovery.begin(f.thread, next, binding, 'preserve');
  recovery.apply(f.thread, next, binding, 'preserve', preserve.token, { state: 'preserved', stop_required: true });
  assert.throws(() => recovery.prepareFresh(f.thread, next));
  const stop = recovery.begin(f.thread, next, binding, 'stop-status');
  recovery.apply(f.thread, next, binding, 'stop-status', stop.token, { state: 'pending' });
  assert.throws(() => recovery.prepareFresh(f.thread, next));
  const stopped = recovery.begin(f.thread, next, binding, 'stop-status');
  recovery.apply(f.thread, next, binding, 'stop-status', stopped.token, { state: 'stopped' });
  recovery.prepareFresh(f.thread, next);
  const saved = structuredClone(f.thread.comparison_rounds[0].slots);
  const newer = await workflow.open(f.thread, next, { attempt: 'fresh', pass: 2, slots: 1 }, { slotLimit: 2, resolveRevision: async () => 'b'.repeat(40) });
  assert.notEqual(newer.round_id, round_id);
  assert.deepEqual(f.thread.comparison_rounds[0].slots, saved);
  const found = recovery.begin(f.thread, next, binding, 'reconcile');
  recovery.apply(f.thread, next, binding, 'reconcile', found.token, { state: 'found', event_id: 'original', text: 'saved private report' });
  const pending = recovery.status(f.thread, next, binding);
  assert.equal(pending.state, 'pending');
  const resultId = f.thread.comparison_rounds[0]._registrations[0].result_id;
  assert.throws(() => recovery.read(f.thread, next, binding, resultId));
  assert.equal(workflow.registration(f.thread, round_id, resultId).payload.history_only, true);
  workflow.reconcile(f.thread, round_id, resultId, { accepted: true, result_id: resultId });
  assert.equal(recovery.read(f.thread, next, binding, resultId).text, 'saved private report');
  assert.equal(workflow.selectVerifier(f.thread, one.session, 'machine', { event_id: 'original', report_text: 'saved private report' }).id, resultId);
  for (const patch of [{ round_id: 'wrong' }, { slot: 2 }, { attempt_id: 'wrong' }, { reporter: 'wrong' }, { approval_id: 'wrong' }, { pass: 2 }]) assert.throws(() => recovery.read(f.thread, next, { ...binding, ...patch }, resultId));
  const another = { ...next, name: 'another', attempt_id: 'another' }; f.thread.sessions.push(another);
  assert.throws(() => recovery.list(f.thread, next));
  another.live = false;
  const stale = recovery.begin(f.thread, next, binding, 'preserve');
  next.live = false; another.live = true;
  assert.throws(() => recovery.apply(f.thread, another, binding, 'preserve', stale.token, { state: 'preserved', stop_required: false }));
  assert.equal(recovery.read(f.thread, another, binding, resultId).text, 'saved private report');
});

test('legacy accepted unread registration stays visible without a saved receipt', async () => {
  const recovery = require('../app/comparison-recovery'), results = require('../app/comparison-results');
  const f = fixture(), { round_id } = await opened(f), one = launch(f, 'one');
  workflow.bind(f.thread, f.caller, one.session, one.body, { round_id, slot: 1 });
  const binding = results.binding(f.thread, one.session);
  const entry = workflow.selectVerifier(f.thread, one.session, 'machine', { event_id: 'e', report_text: 'unread' });
  workflow.reconcile(f.thread, round_id, entry.id, { accepted: true, result_id: entry.id });
  delete f.thread.comparison_rounds[0]._registrations[0].receipt;
  f.caller.live = false;
  const next = { ...f.caller, name: 'next', attempt_id: 'next', live: true }; f.thread.sessions.push(next);
  assert.equal(recovery.status(f.thread, next, binding).result_id, entry.id);
  assert.equal(recovery.read(f.thread, next, binding, entry.id).text, 'unread');
});

test('custody and outstanding replies are fenced to the saved verifier instance and pane', async () => {
  const recovery = require('../app/comparison-recovery'), results = require('../app/comparison-results');
  const f = fixture(), { round_id } = await opened(f), one = launch(f, 'one');
  one.session.session_instance = 'instance'; one.session.pane_generation = 'pane';
  workflow.bind(f.thread, f.caller, one.session, one.body, { round_id, slot: 1 });
  const binding = results.binding(f.thread, one.session); f.caller.live = false;
  const next = { ...f.caller, name: 'next', attempt_id: 'next', live: true }; f.thread.sessions.push(next);
  const pending = recovery.begin(f.thread, next, binding, 'preserve');
  one.session.pane_generation = 'new-pane';
  assert.throws(() => recovery.apply(f.thread, next, binding, 'preserve', pending.token, { state: 'preserved', stop_required: false }));
  const fresh = recovery.begin(f.thread, next, binding, 'preserve');
  recovery.apply(f.thread, next, binding, 'preserve', fresh.token, { state: 'preserved', stop_required: false });
  recovery.prepareFresh(f.thread, next);
  one.session.session_instance = 'new-instance';
  assert.throws(() => recovery.prepareFresh(f.thread, next));
});
