'use strict';

// These functions consume machine-owned snapshots only. Their results are private
// adapter inputs, never an agent-facing response.
const { isDeepStrictEqual: equal } = require('node:util');
const clone = value => structuredClone(value);
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\x00-\x1f\x7f]/.test(value);
const fail = () => { throw Object.assign(new Error('comparison authority refused'), { status: 403 }); };
const validBuild = b => b && Object.keys(b).length === 3 && id(b.run_id) && id(b.approval_id) && b.mode === 'comparison';
const revision = value => {
  const sha = x => typeof x === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(x);
  return sha(value) || !!(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length && Object.entries(value).every(([k, v]) => id(k) && sha(v)));
};
const time = session => {
  const n = Date.parse(session.created_at);
  if (!Number.isFinite(n)) fail();
  return n;
};
const nonplanning = s => !s.planning && (s.purpose === undefined || s.purpose === 'build');

function normalizeActiveAgent(session, sessions) {
  if (!session || !Array.isArray(sessions) || session.role !== 'sub-lead' || !nonplanning(session) || session.status !== 'ready' || session.started === false || session.stopped || session.archived_pending || session.end_reason || session.stopped_at || session.recovered || !id(session.name) || !id(session.thread_id) || !id(session.attempt_id) || !id(session.session_instance) || !validBuild(session.comparison_build)) fail();
  const candidates = sessions.filter(s => s.thread_id === session.thread_id && s.role === 'sub-lead' && nonplanning(s));
  const exact = candidates.filter(s => s.name === session.name && s.attempt_id === session.attempt_id && s.session_instance === session.session_instance);
  if (exact.length !== 1 || !equal(exact[0], session)) fail();
  const created = time(session);
  if (candidates.some(s => s !== exact[0] && time(s) >= created)) fail();
  return { role: 'sub-lead', active: true, thread_id: session.thread_id, local_run_id: session.comparison_build.run_id, session: session.name, attempt: session.attempt_id, build: clone(session.comparison_build) };
}

function reporterSessions(agent, sessions, kind) {
  return sessions.filter(s => s.thread_id === agent.thread_id && s.role === kind && s.started_by === agent.session && equal(s.comparison_build, agent.build));
}
function matchReport(agent, session, report, requireBinding = true) {
  const s = report.scope, binding = session.comparison_report;
  if (!s || !binding || report.kind !== session.role || (requireBinding && !id(report.result_id)) || report.abandoned || s.thread_id !== agent.thread_id || s.local_run_id !== agent.local_run_id || !equal(s.build, agent.build) || s.reporter !== session.name || s.attempt !== session.attempt_id || !id(session.name) || !id(session.attempt_id) || !id(session.session_instance) || !revision(s.revision) || !Array.isArray(report.entries)) return false;
  if (report.kind === 'worker') return id(binding.task) && id(binding.acceptance_id) && s.task === binding.task && s.acceptance_id === binding.acceptance_id;
  return id(binding.round_id) && Number.isSafeInteger(binding.slot) && binding.slot > 0 && Number.isSafeInteger(binding.pass) && binding.pass > 0 && s.round_id === binding.round_id && s.slot === binding.slot && s.pass === binding.pass && equal(s.revision, binding.revision) && s.replaces === binding.replaces;
}
function member(report) { return { kind: report.kind, result_id: report.result_id, scope: clone(report.scope) }; }
function omittedSlot(sessions, subject, slot) {
  const binding = subject.comparison_report;
  return slot === 2 && binding?.slot_count === 2 && sessions.some(session => {
    const omission = session.comparison_omission;
    return omission?.omitted === true && omission.slot === 2 && omission.session === session.name && omission.attempt_id === session.attempt_id
      && session.role === 'verifier' && session.thread_id === subject.thread_id && omission.thread_id === subject.thread_id
      && session.started_by === subject.started_by && session.started_by_instance === subject.started_by_instance
      && session.comparison_report?.slot === 1 && session.comparison_report?.round_id === binding.round_id && omission.round_id === binding.round_id
      && omission.local_run_id === subject.comparison_build?.run_id && equal(session.comparison_build, subject.comparison_build);
  });
}
function resolveReport(sharer, resultId, sessions, journalState) {
  const agent = normalizeActiveAgent(sharer, sessions);
  if (!id(resultId) || !Array.isArray(journalState?.reports)) fail();
  const reports = journalState.reports.filter(r => r.result_id === resultId);
  if (reports.length !== 1 || !['worker', 'verifier'].includes(reports[0].kind)) fail();
  const report = reports[0];
  const matches = reporterSessions(agent, sessions, report.kind).filter(s => matchReport(agent, s, report));
  if (matches.length !== 1) fail();
  if (report.kind === 'verifier' && !roundSessions(agent, report.scope.round_id, sessions).latest.includes(matches[0])) fail();
  return member(report);
}
function roundSessions(agent, roundId, sessions) {
  const all = reporterSessions(agent, sessions, 'verifier').filter(s => s.comparison_report?.round_id === roundId);
  if (!all.length) fail();
  const first = all[0].comparison_report;
  if (!id(roundId) || !Number.isSafeInteger(first.pass) || first.pass < 1 || !Number.isSafeInteger(first.slot_count) || first.slot_count < 1 || first.slot_count > 2 || !revision(first.revision)) fail();
  const names = new Set(), attempts = new Set();
  for (const s of all) {
    const b = s.comparison_report;
    if (!id(s.name) || !id(s.attempt_id) || !id(s.session_instance) || names.has(s.name) || attempts.has(s.attempt_id) || b.pass !== first.pass || b.slot_count !== first.slot_count || !equal(b.revision, first.revision) || !Number.isSafeInteger(b.slot) || b.slot < 1 || b.slot > first.slot_count || (b.replaces !== undefined && !id(b.replaces))) fail();
    names.add(s.name); attempts.add(s.attempt_id); time(s);
  }
  const latest = [];
  for (let slot = 1; slot <= first.slot_count; slot++) {
    if (omittedSlot(all, all[0], slot)) continue;
    const group = all.filter(s => s.comparison_report.slot === slot);
    const roots = group.filter(s => s.comparison_report.replaces === undefined);
    if (roots.length !== 1) fail();
    let current = roots[0], visited = new Set([current.name]);
    while (true) {
      const children = group.filter(s => s.comparison_report.replaces === current.name);
      if (children.length > 1) fail();
      if (!children.length) break;
      const child = children[0];
      if (visited.has(child.name) || time(child) <= time(current)) fail();
      visited.add(child.name); current = child;
    }
    if (visited.size !== group.length) fail();
    latest.push(current);
  }
  return { all, latest, pass: first.pass, revision: first.revision };
}
function resolveCohort(sharer, cohortId, sessions, journalState) {
  const agent = normalizeActiveAgent(sharer, sessions);
  if (!id(cohortId) || !Array.isArray(journalState?.reports)) fail();
  const workers = reporterSessions(agent, sessions, 'worker').filter(s => s.comparison_report?.acceptance_id === cohortId);
  const verifiers = reporterSessions(agent, sessions, 'verifier').filter(s => s.comparison_report?.round_id === cohortId);
  if ((workers.length && verifiers.length) || workers.length > 1 || (!workers.length && !verifiers.length)) fail();
  const base = { id: cohortId, thread_id: agent.thread_id, local_run_id: agent.local_run_id, build: clone(agent.build), sealed: true };
  const resolveSession = session => {
    const reports = journalState.reports.filter(r => r.scope?.reporter === session.name && r.scope?.attempt === session.attempt_id && r.kind === session.role && r.scope?.thread_id === agent.thread_id && r.scope?.local_run_id === agent.local_run_id && equal(r.scope?.build, agent.build));
    if (reports.length !== 1 || !matchReport(agent, session, reports[0]) || journalState.reports.filter(r => r.result_id === reports[0].result_id).length !== 1) fail();
    return member(reports[0]);
  };
  if (workers.length) return { ...base, kind: 'worker', members: [resolveSession(workers[0])] };
  const round = roundSessions(agent, cohortId, sessions);
  return { ...base, kind: 'verifier', members: round.latest.map(resolveSession), round_id: cohortId, pass: round.pass, revision: clone(round.revision) };
}

// Lifecycle may pass these scopes to its journal only after this read-only check.
function resolveAbandonment(sharer, olderRoundId, newerRoundId, sessions, journalState) {
  const agent = normalizeActiveAgent(sharer, sessions);
  if (!id(olderRoundId) || !id(newerRoundId) || olderRoundId === newerRoundId || !Array.isArray(journalState?.reports)) fail();
  const older = roundSessions(agent, olderRoundId, sessions);
  const newer = roundSessions(agent, newerRoundId, sessions);
  if (Math.max(...older.all.map(time)) >= Math.min(...newer.all.map(time))) fail();
  const reports = journalState.reports.filter(r => r.kind === 'verifier' && r.scope?.round_id === olderRoundId && r.scope?.thread_id === agent.thread_id && r.scope?.local_run_id === agent.local_run_id && equal(r.scope?.build, agent.build));
  if (!reports.length || reports.some(r => r.checkpoint_id || r.abandoned || !older.all.some(s => matchReport(agent, s, r, false)))) fail();
  return reports.map(r => clone(r.scope));
}
module.exports = { normalizeActiveAgent, resolveReport, resolveCohort, resolveAbandonment, omittedSlot };
