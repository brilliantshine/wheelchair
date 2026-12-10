'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeActiveAgent, resolveReport, resolveCohort, resolveAbandonment } = require('../lib/comparison-authority');

function fixture() {
  const build = { run_id: 'run', approval_id: 'approved', mode: 'comparison' };
  const revision = 'a'.repeat(40);
  const sub = { name: 'sub', role: 'sub-lead', thread_id: 'thread', attempt_id: 'sub-attempt', started_by: 'lead', session_instance: 'sub-instance', created_at: '2026-01-01T00:00:00Z', status: 'ready', comparison_build: build };
  const sessions = [sub], reports = [];
  function add(kind, name, attempt, binding, result, created = '2026-01-01T00:01:00Z', entries = []) {
    const session = { name, role: kind, thread_id: 'thread', attempt_id: attempt, started_by: 'sub', session_instance: `${attempt}-instance`, created_at: created, status: 'stopped', comparison_build: structuredClone(build), comparison_report: structuredClone(binding) };
    const scope = { thread_id: 'thread', local_run_id: 'run', reporter: name, attempt, build: structuredClone(build), revision, ...structuredClone(binding) };
    delete scope.slot_count;
    const report = { kind, result_id: result, scope, entries, disposition: entries.length ? 'evidence' : 'no_evidence' };
    sessions.push(session); reports.push(report);
    return { session, report };
  }
  const worker = add('worker', 'worker', 'wa', { task: 'T1', acceptance_id: 'accept' }, 'worker-result', undefined, [{ entry: { id: 'screen', screenshot: { path: '/private/screenshot.png' } }, state: 'ready' }]);
  const one = add('verifier', 'v1', 'v1a', { round_id: 'round', slot: 1, pass: 1, revision, slot_count: 2 }, 'v1-result');
  const two = add('verifier', 'v2', 'v2a', { round_id: 'round', slot: 2, pass: 1, revision, slot_count: 2 }, 'v2-result');
  return { build, revision, sub, sessions, state: { reports }, add, worker, one, two };
}
const denied = fn => assert.throws(fn, { status: 403 });

test('complete ordered cohort includes evidence and no-evidence reports without leaking entries', () => {
  const f = fixture();
  f.one.report.entries = [{ entry: { id: 'secret', screenshot: { path: '/private/source.png' } } }];
  const before = structuredClone({ sessions: f.sessions, state: f.state });
  const agent = normalizeActiveAgent(f.sub, f.sessions);
  assert.deepEqual(agent, { role: 'sub-lead', active: true, thread_id: 'thread', local_run_id: 'run', session: 'sub', attempt: 'sub-attempt', build: f.build });
  const cohort = resolveCohort(f.sub, 'round', f.sessions, f.state);
  assert.deepEqual(cohort.members.map(m => m.result_id), ['v1-result', 'v2-result']);
  assert.deepEqual(Object.keys(cohort.members[0]).sort(), ['kind', 'result_id', 'scope']);
  assert.equal(JSON.stringify(cohort).includes('/private/'), false);
  assert.equal(cohort.sealed, true);
  assert.deepEqual(resolveReport(f.sub, 'worker-result', f.sessions, f.state), resolveCohort(f.sub, 'accept', f.sessions, f.state).members[0]);
  cohort.members[0].scope.reporter = 'changed';
  assert.deepEqual({ sessions: f.sessions, state: f.state }, before);
});

test('missing slot, mismatched round metadata, ambiguous or unbound reports are refused', () => {
  for (const change of [
    f => f.sessions.splice(f.sessions.indexOf(f.two.session), 1),
    f => { f.two.session.comparison_report.slot_count = 1; },
    f => { f.two.session.comparison_report.pass = 2; },
    f => { f.two.session.comparison_report.revision = 'b'.repeat(40); },
    f => { f.two.report.result_id = null; },
    f => { f.two.report.abandoned = true; },
    f => f.state.reports.push(structuredClone(f.one.report)),
    f => { f.worker.report.result_id = null; },
  ]) {
    const f = fixture(); change(f);
    denied(() => resolveCohort(f.sub, f.worker.report.result_id === null ? 'accept' : 'round', f.sessions, f.state));
  }
});

test('replacement must identify its predecessor and have its own bound result', () => {
  const f = fixture();
  const replacement = f.add('verifier', 'v1-new', 'v1-new-attempt', { round_id: 'round', slot: 1, pass: 1, revision: f.revision, slot_count: 2, replaces: 'v1' }, null, '2026-01-01T00:02:00Z');
  denied(() => resolveCohort(f.sub, 'round', f.sessions, f.state));
  replacement.report.result_id = 'new-result';
  assert.deepEqual(resolveCohort(f.sub, 'round', f.sessions, f.state).members.map(m => m.result_id), ['new-result', 'v2-result']);
  denied(() => resolveReport(f.sub, 'v1-result', f.sessions, f.state));
  replacement.session.comparison_report.replaces = 'unknown';
  denied(() => resolveCohort(f.sub, 'round', f.sessions, f.state));
  replacement.session.comparison_report.replaces = 'v1';
  replacement.session.attempt_id = 'v1a';
  denied(() => resolveCohort(f.sub, 'round', f.sessions, f.state));
});

test('same revision does not combine rounds; only older uncheckpointed round may be abandoned', () => {
  const f = fixture();
  const next = f.add('verifier', 'next', 'next-a', { round_id: 'fresh', slot: 1, pass: 2, revision: f.revision, slot_count: 1 }, 'next-result', '2026-01-01T00:03:00Z');
  assert.deepEqual(resolveCohort(f.sub, 'fresh', f.sessions, f.state).members.map(m => m.result_id), ['next-result']);
  assert.equal(resolveAbandonment(f.sub, 'round', 'fresh', f.sessions, f.state).length, 2);
  denied(() => resolveAbandonment(f.sub, 'fresh', 'round', f.sessions, f.state));
  f.one.report.checkpoint_id = 'checkpoint';
  denied(() => resolveAbandonment(f.sub, 'round', 'fresh', f.sessions, f.state));
  next.session.started_by = 'other';
  denied(() => resolveCohort(f.sub, 'fresh', f.sessions, f.state));
});

test('wrong run, wrong starter, stopped or older sharer and private result scope are refused', () => {
  for (const change of [
    f => { f.sub.status = 'stopped'; },
    f => { f.sub.archived_pending = true; },
    f => { f.sub.purpose = 'planning'; },
    f => { f.worker.report.scope.local_run_id = 'other'; },
    f => { f.worker.session.started_by = 'other'; },
    f => { f.worker.report.scope.acceptance_id = 'other'; },
    f => { f.worker.report.scope.attempt = 'other'; },
    f => { f.worker.session.comparison_build.run_id = 'other'; },
    f => f.sessions.push({ ...structuredClone(f.sub), name: 'replacement', attempt_id: 'replacement', session_instance: 'replacement', created_at: '2026-01-01T00:04:00Z', status: 'stopped' }),
  ]) {
    const f = fixture(); change(f);
    denied(() => resolveReport(f.sub, 'worker-result', f.sessions, f.state));
  }
  const f = fixture();
  const result = resolveReport(f.sub, 'worker-result', f.sessions, f.state);
  assert.equal(JSON.stringify(result).includes('/private/screenshot.png'), false);
  denied(() => resolveReport(f.sub, 'unknown', f.sessions, f.state));
});
