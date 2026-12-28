'use strict';

const { createHash } = require('node:crypto');
const { appError } = require('./state.js');

const BUDGET_MS = 90_000;
const MODEL_REQUEST_FIELDS = ['role', 'provider', 'not_provider', 'quota_pool', 'cli', 'tier', 'effort'];
const VERIFICATION_REQUEST_FIELDS = ['verification_round', 'verification_slot'];
const PLACEMENT_CONTEXT_FIELDS = ['post_verify', 'purpose'];
const PLACEMENT_REQUEST_FIELDS = [...MODEL_REQUEST_FIELDS, ...VERIFICATION_REQUEST_FIELDS, ...PLACEMENT_CONTEXT_FIELDS, 'inherited_pool'];
const REQUEST_FIELDS = [
  ...MODEL_REQUEST_FIELDS, 'round', 'task', 'replaces', ...VERIFICATION_REQUEST_FIELDS,
  'verification_replaces', ...PLACEMENT_CONTEXT_FIELDS, 'input_commit', 'brief', 'title',
];
const admissions = new WeakMap();

function placementRequest(payload) {
  return Object.fromEntries(PLACEMENT_REQUEST_FIELDS.filter(field => payload[field] !== undefined)
    .map(field => [field, payload[field]]));
}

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
    const waiter = { deadline, signal, expire, pending };
    const timer = setTimeout(expire, Math.max(0, deadline - Date.now()));
    function pending() { finish(reject, appError(503, 'launch receipt pending')); }
    function expire() {
      if (!entry.admitted && !entry.loggedQueueDeadline) {
        entry.loggedQueueDeadline = true;
        diagnostic('hub-admission', entry.attempt, entry.entered, 'queued-deadline', true);
      }
      pending();
    }
    function finish(settle, result) {
      if (!entry.waiters.delete(waiter)) return;
      clearTimeout(timer);
      signal?.removeEventListener('abort', pending);
      settle(result);
    }
    function reply(settle, result) {
      if (Date.now() >= deadline) return expire();
      if (signal?.aborted) return pending();
      finish(settle, result);
    }
    entry.waiters.add(waiter);
    signal?.addEventListener('abort', pending, { once: true });
    if (signal?.aborted) pending();
    entry.work.then(result => reply(resolve, result), error => reply(reject, error));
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
  const digest = JSON.stringify([requestDigest(payload), transport.nativeInstance ?? null]);
  let active = admissions.get(hub);
  if (!active) { active = new Map(); admissions.set(hub, active); }
  let entry = active.get(key);
  if (entry && entry.digest !== digest) throw appError(409, 'that attempt id binds a different launch request');
  if (!entry) {
    entry = { digest, waiters: new Set(), attempt: payload.attempt_id, entered, admitted: false, loggedQueueDeadline: false };
    active.set(key, entry);
    const admission = entry;
    entry.work = hub.withThread(threadId, async () => {
      // A lock continuation can beat an expired timer to the event loop.
      const now = Date.now();
      for (const waiter of admission.waiters) {
        if (waiter.deadline <= now) waiter.expire();
        else if (waiter.signal?.aborted) waiter.pending();
      }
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

// Recovery preparation and settlement run under the same thread lock as event
// intake, but the machine call must not hold it while early events arrive.
const recoveries = new WeakMap();
function admitRecovery(hub, threadId, caller, payload, transport, { prepare, dispatch, settle }) {
  let active = recoveries.get(hub);
  if (!active) { active = new Map(); recoveries.set(hub, active); }
  const key = JSON.stringify([threadId, caller.name, payload.attempt_id]);
  const digest = JSON.stringify([requestDigest(payload), transport.nativeInstance ?? null]);
  let entry = active.get(key);
  if (entry && entry.digest !== digest) throw appError(409, 'that attempt id binds a different launch request');
  if (!entry) {
    entry = { digest };
    active.set(key, entry);
    entry.work = admit(hub, threadId, caller, payload, transport, prepare)
      .then(async prepared => {
        const receipt = await dispatch(prepared);
        return hub.withThread(threadId, () => settle(prepared, receipt));
      }).finally(() => active.delete(key));
  }
  return entry.work;
}

module.exports = { admit, admitRecovery, diagnostic, requestDigest, placementRequest, BUDGET_MS };
