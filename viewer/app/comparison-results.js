'use strict';
const workRounds = require('./rounds.js');

// Private state only. Call under the thread lock; the adapter authenticates the
// machine and supplies the machine's durable result key and report identity.
const crypto = require('node:crypto');
const { isDeepStrictEqual: equal } = require('node:util');
const path = require('node:path');
const { isAuthenticatedOmission, eligibleRoundSlots, orderedEligibleCohort } = require('./comparison-fallback');
function reject() { const e = new Error('comparison result identity rejected'); e.status = 409; throw e; }
function string(x) { return typeof x === 'string' && x.length > 0; }
function revision(x) {
  const sha = s => typeof s === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(s);
  return sha(x) || !!(x && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length && Object.entries(x).every(([k,v]) => string(k) && sha(v)));
}
function build(thread, session) {
  const b = thread.comparison_build;
  if (!b || b.mode !== 'comparison' || !string(b.run_id) || !string(b.approval_id) || thread.local_run_id !== b.run_id || session.local_run_id !== b.run_id || !equal(session.comparison_build, b)) reject();
  return b;
}
function binding(thread, session, checkedWorkerRevision) {
  const b = build(thread, session), r = session.comparison_report;
  const checkedRevision = session.role === 'worker' ? checkedWorkerRevision : r?.revision;
  if (!r || !revision(checkedRevision) || !string(session.name) || !string(session.attempt_id) || !string(session.started_by)) reject();
  const common = { run_id: b.run_id, approval_id: b.approval_id, role: session.role, reporter: session.name, attempt_id: session.attempt_id, started_by: session.started_by, revision: structuredClone(checkedRevision) };
  if (session.role === 'worker' && string(r.task) && string(r.acceptance_id)) return { ...common, task: r.task, acceptance_id: r.acceptance_id };
  if (session.role === 'verifier' && string(r.round_id) && Number.isSafeInteger(r.slot) && r.slot > 0 && Number.isSafeInteger(r.pass) && r.pass > 0) return { ...common, round_id: r.round_id, slot: r.slot, pass: r.pass };
  reject();
}
function reportIdentity(report, rev) {
  if (!report || !string(report.path) || path.posix.isAbsolute(report.path) || report.path.split('/').some(x => !x || x === '.' || x === '..') || report.path.includes('\\')) reject();
  if (typeof rev === 'string') { if (report.alias !== undefined) reject(); }
  else if (!string(report.alias) || !Object.hasOwn(rev, report.alias)) reject();
  return { path: report.path, ...(report.alias === undefined ? {} : { alias: report.alias }) };
}
function reserveWorker(thread, session, card, adjunct) {
  const b = binding(thread, session, adjunct?.revision);
  if (b.role !== 'worker' || card.kind !== 'result' || card.outcome !== 'done' || card.task !== b.task || !equal(card.commits ?? card.commit, b.revision) || !adjunct || !string(adjunct.machine) || adjunct.machine !== thread.machine || !string(adjunct.key) || !string(adjunct.id)) reject();
  const report = reportIdentity(adjunct.report, b.revision);
  if (card.report !== report.path && card.report !== (report.alias ? `${report.alias}:${report.path}` : report.path)) reject();
  const entries = thread._comparison_results || [];
  const existing = entries.find(x => x.key === adjunct.key || x.id === adjunct.id || (x.binding?.role === 'worker' && equal(x.binding, b) && equal(x.report, report)));
  const candidate = { id: adjunct.id, key: adjunct.key, machine: adjunct.machine, report, binding: b, payload: structuredClone(card) };
  if (existing) { if (!equal(existing, candidate)) reject(); return { entry: existing, replay: true }; }
  if (thread.cards.some(c => c.id === adjunct.id)) reject();
  (thread._comparison_results ||= []).push(candidate);
  return { entry: candidate, replay: false };
}
function verifierAttempt(thread, session, machine) {
  const b = binding(thread, session);
  if (b.role !== 'verifier' || machine !== thread.machine) reject();
  const round = (thread.comparison_rounds || []).find(r => r.id === b.round_id);
  const slotEntry = round?.slots?.find(s => s.slot === b.slot);
  const child = slotEntry?.children?.at(-1);
  if (!round || slotEntry?.omission || round.local_run_id !== b.run_id || round.pass !== b.pass || !equal(round.revision, b.revision) || !equal(round.build, thread.comparison_build) || !child || child.name !== b.reporter || child.attempt_id !== b.attempt_id || child.started_by !== b.started_by || child.machine !== machine || !equal(child.revision, b.revision) || child.replaces !== session.comparison_report.replaces) reject();
  return b;
}
function reserveVerifier(thread, session, machine, selected) {
  const b = verifierAttempt(thread, session, machine);
  if (!selected || !string(selected.event_id)) reject();
  const report = selected.report ? reportIdentity(selected.report, b.revision) : null;
  const entries = thread._comparison_results ||= [];
  const old = entries.find(x => x.binding?.role === 'verifier' && x.binding.attempt_id === b.attempt_id && (x.event_id === selected.event_id || (equal(x.binding, b) && equal(x.report, report))));
  const data = { machine, report, binding: b, event_id: selected.event_id };
  if (old) { const { id, ...rest } = old; if (!equal(rest, data)) reject(); return structuredClone(old); }
  const entry = { id: crypto.randomUUID(), ...data }; entries.push(entry); return structuredClone(entry);
}
function resolve(thread, machine, id, sharing, checkpoint) {
  const e = (thread._comparison_results || []).find(x => x.id === id);
  if (!e || !string(machine) || e.machine !== machine || thread.machine !== machine || !sharing || !workRounds.currentSessions(thread).includes(sharing) || sharing.role !== 'sub-lead' || sharing.local_run_id !== e.binding.run_id || thread.local_run_id !== e.binding.run_id || !equal(sharing.comparison_build, thread.comparison_build) || !checkpoint || checkpoint.machine !== machine || checkpoint.sharing_session !== sharing.name || checkpoint.run_id !== e.binding.run_id || !Array.isArray(checkpoint.result_ids) || !checkpoint.result_ids.includes(id)) reject();
  const s = workRounds.currentSessions(thread).find(x => x.name === e.binding.reporter && x.attempt_id === e.binding.attempt_id);
  if (!s || !equal(binding(thread, s, e.binding.revision), e.binding)) reject();
  if (e.binding.role === 'worker') {
    const card = workRounds.currentCards(thread).find(c => c.id === id && c.kind === 'result' && c.session === s.name);
    if (!card || card.outcome !== 'done' || card.task !== e.binding.task || !equal(card.commits ?? card.commit, e.binding.revision) || !Object.entries(e.payload).every(([key, value]) => equal(card[key], value))) reject();
  } else {
    const r = (thread.comparison_rounds || []).find(x => x.id === e.binding.round_id);
    if (r?.slots?.some(s => s.omission && !isAuthenticatedOmission(thread, r, s))) reject();
    const eligible = r ? eligibleRoundSlots(thread, r) : [];
    const child = eligible.find(x => x.slot === e.binding.slot)?.children?.at(-1);
    if (!r?.sealed || r.local_run_id !== e.binding.run_id || r.pass !== e.binding.pass || !equal(r.revision, e.binding.revision) || !equal(r.build, thread.comparison_build) || !child || child.name !== s.name || child.attempt_id !== s.attempt_id || child.machine !== machine || child.replaces !== s.comparison_report.replaces || !equal(child.revision, e.binding.revision) || !Array.isArray(checkpoint.cohort) || !equal(checkpoint.cohort, orderedEligibleCohort(thread, r))) reject();
  }
  return structuredClone(e);
}
module.exports = { binding, reserveWorker, verifierAttempt, reserveVerifier, resolve };
