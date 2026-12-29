'use strict';
const crypto = require('node:crypto');

function isProtectedSubmit(session, adapter) {
  return session?.role === 'lead' && typeof adapter?.submissionBoundary === 'function';
}
function consumedStructuredSubmission(session, id, boundary, outcome) {
  if (session.hook_transport !== 'structured-stop' || outcome?.id !== id) return false;
  if (!(outcome.consumed || outcome.state === 'done' || outcome.state === 'aborted') || !boundary.turn_id) return false;
  const record = session.accepted_submits?.[id];
  if (record?.state === 'done' || record?.state === 'aborted') return false;
  if (record) {
    record.accepted = true;
    record.state = 'running';
    record.provider_turn_id = boundary.turn_id;
  }
  for (const tracked of [session.protected_submits?.[id], session.protected_submit]) {
    if (tracked?.id === id && tracked.state !== 'done' && tracked.state !== 'aborted') {
      tracked.turn_id = boundary.turn_id;
      tracked.state = 'running';
    }
  }
  return true;
}
function legacyAttempt(session, id) {
  return id && session.legacy_submit_attempts?.find(attempt => attempt.id === id);
}
function legacySubmission(attempt) {
  return {
    id: attempt.id,
    state: attempt.state === 'terminal_transferred' ? 'unknown' : 'pending',
    session_instance: attempt.session_instance,
    pane_generation: attempt.pane_generation,
    ...(attempt.state === 'terminal_transferred' ? { terminal_transferred: true } : {}),
  };
}
function legacyTransferResult(attempt) {
  return { ok: true, duplicate: true, submission: legacySubmission(attempt) };
}
function submitBinding(session) {
  return { session_instance: session.session_instance ?? null, pane_generation: session.pane_generation || 1 };
}
function sameSubmitBinding(session, binding) {
  return (session.session_instance ?? null) === binding.session_instance && (session.pane_generation || 1) === binding.pane_generation;
}
function textDigest(text) { return crypto.createHash('sha256').update(text).digest('hex'); }
// Positive proof that this exact input reached the tool, apart from the delivery verdict.
function submitEvidence(id) { return { submit_evidence: { id, kind: 'transcript' } }; }
function recordSessionSubmit(session, id, entry) {
  session.accepted_submits ||= {};
  session.accepted_submits[id] = entry;
  const keys = Object.keys(session.accepted_submits);
  while (keys.length > 20) delete session.accepted_submits[keys.shift()];
}
module.exports = { isProtectedSubmit, consumedStructuredSubmission, legacyAttempt, legacySubmission, legacyTransferResult, submitBinding, sameSubmitBinding, textDigest, submitEvidence, recordSessionSubmit };
