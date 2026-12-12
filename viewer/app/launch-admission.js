'use strict';

const { createHash } = require('node:crypto');
const { appError } = require('./state.js');

const BUDGET_MS = 90_000;
const REQUEST_FIELDS = [
  'role', 'provider', 'not_provider', 'quota_pool', 'cli', 'tier', 'effort',
  'round', 'task', 'replaces', 'verification_round', 'verification_slot',
  'verification_replaces', 'post_verify', 'purpose', 'input_commit', 'brief', 'title',
];
const admissions = new WeakMap();

function requestDigest(payload) {
  return createHash('sha256').update(JSON.stringify(REQUEST_FIELDS.map(field => (
    field === 'round' && payload.round !== undefined ? Number(payload.round) : payload[field]
  )))).digest('hex');
}

function diagnostic(hop, attempt, started, outcome, force = false) {
  const elapsed = Date.now() - started;
  if (!force && elapsed < 1_000) return;
  const safeAttempt = typeof attempt === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(attempt) ? attempt : '-';
  console.error(`launch hop=${hop} action=start attempt=${safeAttempt} elapsed_ms=${elapsed} outcome=${outcome}`);
}

function waitForAdmission(entry, deadline, signal) {
  return new Promise((resolve, reject) => {
    function pending() { finish(reject, appError(503, 'launch receipt pending')); }
    const timer = setTimeout(() => {
      if (!entry.admitted && !entry.loggedQueueDeadline) {
        entry.loggedQueueDeadline = true;
        diagnostic('hub-admission', entry.attempt, entry.entered, 'queued-deadline', true);
      }
      pending();
    }, Math.max(0, deadline - Date.now()));
    function finish(settle, result) {
      if (!entry.waiters.delete(pending)) return;
      clearTimeout(timer);
      signal?.removeEventListener('abort', pending);
      settle(result);
    }
    entry.waiters.add(pending);
    signal?.addEventListener('abort', pending, { once: true });
    if (signal?.aborted) pending();
    entry.work.then(result => finish(resolve, result), error => finish(reject, error));
  });
}

function admit(hub, threadId, caller, payload, transport, launch) {
  const entered = Date.now();
  const deadline = Math.min(
    entered + BUDGET_MS,
    Number.isSafeInteger(transport.deadline) ? transport.deadline : Infinity,
  );
  if (deadline <= entered || transport.signal?.aborted) throw appError(503, 'launch receipt pending');
  const key = JSON.stringify([threadId, caller.name, payload.attempt_id]);
  const digest = requestDigest(payload);
  let active = admissions.get(hub);
  if (!active) { active = new Map(); admissions.set(hub, active); }
  let entry = active.get(key);
  if (entry && entry.digest !== digest) throw appError(409, 'that attempt id binds a different launch request');
  if (!entry) {
    entry = { digest, waiters: new Set(), attempt: payload.attempt_id, entered, admitted: false, loggedQueueDeadline: false };
    active.set(key, entry);
    const admission = entry;
    entry.work = hub.withThread(threadId, async () => {
      if (!admission.waiters.size || hub.closed) throw appError(503, 'launch receipt pending');
      admission.admitted = true;
      diagnostic('hub-admission', payload.attempt_id, entered, 'admitted');
      const started = Date.now();
      try { return await launch(); }
      catch (error) {
        if (error.status && error.status < 500) diagnostic('hub-admission', payload.attempt_id, started, 'terminal-refusal', true);
        throw error;
      }
    }).finally(() => active.delete(key));
  }
  return waitForAdmission(entry, deadline, transport.signal);
}

module.exports = { admit, diagnostic, requestDigest };
