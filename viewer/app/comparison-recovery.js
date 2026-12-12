'use strict';

// Private, coordinated mutations only. The caller saves state before machine I/O,
// then revalidates the same identity under the lock when applying a response.
const { isDeepStrictEqual: equal } = require('node:util');
const rounds = require('./comparison-rounds');
const results = require('./comparison-results');
const workflow = require('./comparison-workflow');
const fail = () => { throw Object.assign(new Error('historical recovery identity rejected'), { status: 409 }); };
const copy = structuredClone;

function exact(thread, caller, binding) {
  rounds.authorize(thread, caller);
  if (!binding || binding.role !== 'verifier' || !thread.machine) fail();
  const round = thread.comparison_rounds?.find(r => r.id === binding.round_id);
  const slot = round?.slots?.find(s => s.slot === binding.slot);
  const child = slot?.children?.at(-1);
  const session = thread.sessions.find(s => s.name === binding.reporter && s.attempt_id === binding.attempt_id);
  if (!round || !workflow.historical(thread, round) || !equal(round.build, thread.comparison_build) || round.local_run_id !== thread.local_run_id || slot?.omission || !child || !session || child.name !== session.name || child.attempt_id !== session.attempt_id || child.started_by !== session.started_by || child.machine !== thread.machine || child.replaces !== session.comparison_report?.replaces || !equal(child.revision, round.revision)) fail();
  let actual;
  try { actual = results.binding(thread, session); } catch { fail(); }
  if (!equal(actual, binding) || round.pass !== binding.pass || !equal(round.revision, binding.revision)) fail();
  return { round, session };
}
function request(thread, caller, binding, action) {
  exact(thread, caller, binding);
  if (!['reconcile', 'preserve', 'stop-status'].includes(action)) fail();
  return { action, thread_id: thread.id, binding: copy(binding) };
}
function status(thread, caller, binding) {
  const { round } = exact(thread, caller, binding);
  const entry = (thread._comparison_results || []).find(e => equal(e.binding, binding));
  const registration = entry && round._registrations?.find(r => r.result_id === entry.id);
  if (!registration) return { state: 'unresolved' };
  if (registration.state !== 'accepted') return { state: 'pending' };
  return { state: 'found', result_id: entry.id, ...(registration.receipt ? { receipt: copy(registration.receipt) } : {}) };
}
function read(thread, caller, binding, resultId) {
  const state = status(thread, caller, binding);
  if (state.state !== 'found' || state.result_id !== resultId) fail();
  const round = thread.comparison_rounds.find(r => r.id === binding.round_id);
  const item = round._registrations.find(r => r.result_id === resultId);
  return { result_id: resultId, text: item.payload.report_text, ...(state.receipt ? { receipt: state.receipt } : {}) };
}
module.exports = { request, status, read };
