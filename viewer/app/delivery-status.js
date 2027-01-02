'use strict';

// The queued-message delivery status shown beside a lead's queue, and the exact proof a retry needs.
//
// `project` is synchronous and does no machine I/O, so a poll may call it for every thread. It answers
// only `{ state: 'starting' | 'working' | 'delayed', retry_token? }`, or nothing when the ordinary
// queued explanation (a permission prompt, an account limit, a hold, a buffered draft, "waiting for the
// lead to finish its turn") is already the true one.
//
// What it never does: treat a bare idle bit, a roster snapshot or an old generation as completion. A turn the
// hub still shows as unfinished is called delayed only when evidence captured earlier, through
// `captureCompletionProof` or `probeCompletionProof`, still matches the lead's saved launch, pane and
// turn at the moment of the poll. The proof is kept in private memory keyed by hub; nothing here is written
// to a thread record or reaches a poll except the two public fields above.
//
// Delivery itself is untouched: admission is `sessions.canDeliver`, evaluated on a copy of the lead, and a
// retry goes through the existing deliver / event paths (see `resolveRetry`).

const crypto = require('node:crypto');

// Two normal roster intervals (`pollTimer` in hub.js) of startup before a not-ready lead stops being "starting".
const ROSTER_INTERVAL_MS = 10_000;
const STARTUP_GRACE_MS = 2 * ROSTER_INTERVAL_MS;
// How long a reserved, unanswered input may wait before an otherwise deliverable head is called delayed.
const RECEIPT_DEADLINE_MS = 10_000;
// A native runner can be awaiting the first model event. Actual dispatch
// errors still surface immediately, and the deadline runs from the first send.
const NATIVE_RECEIPT_DEADLINE_MS = 30_000;
const PROBE_DEADLINE_MS = 5_000;
const MAX_PROOFS = 256;
const TOKEN_PREFIX = 't1.';

const privateStates = new WeakMap();
function privateState(hub) {
  let state = privateStates.get(hub);
  if (!state) {
    state = { key: crypto.randomBytes(32), proofs: new Map(), readiness: new Map(), probes: new Map() };
    privateStates.set(hub, state);
  }
  return state;
}

function nowMs(hub, options) {
  if (Number.isFinite(options?.now)) return options.now;
  return typeof hub?.now === 'function' ? hub.now() : Date.now();
}
function ms(value) {
  const parsed = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}
const known = (value) => value !== undefined && value !== null;
const text = (value) => typeof value === 'string' && value.length > 0;

function sessionsModule() { return require('./sessions.js'); }

function activeLeadFor(thread, target) {
  if (!thread || thread.archived || !target || target.role !== 'lead' || !target.live) return null;
  const lead = require('./lead-recipient.js').activeLead(thread);
  return lead && lead.name === target.name ? lead : null;
}

// The lead's queue as delivery reads it: the session's own list, else the thread's map entry.
function queueOf(thread, target) {
  if (Array.isArray(target.queue) && target.queue.length) return target.queue;
  const mapped = thread.queues?.[target.name];
  return Array.isArray(mapped) ? mapped : (Array.isArray(target.queue) ? target.queue : []);
}

// The ordinary admission decision, with only the fields the caller names overridden on a copy.
// The copy keeps this function from mutating the lead (canDeliver may expire a stale compaction hold).
function admits(hub, thread, target, queue, overrides = {}) {
  const succession = require('./succession.js');
  const copy = { ...target, queue, ...overrides };
  return sessionsModule().canDeliver(hub, thread, copy, false, Boolean(succession.ownedLimit(thread, target)));
}
// The turn the hub still shows as running is the only gate a proof may lift; every other hold stays.
const WITHOUT_RUNNING_TURN = Object.freeze({
  ready: true, turn_ended: true, active_completion_hold: undefined, active_turns: undefined, legacy_completion_hold: undefined,
});

function trackedHold(target) {
  const turns = target.active_turns && typeof target.active_turns === 'object' ? Object.values(target.active_turns).filter(Boolean) : [];
  const hold = target.active_completion_hold;
  const all = hold && !turns.some((rec) => rec === hold || (hold.submit_id && rec.submit_id === hold.submit_id)) ? [...turns, hold] : turns;
  // A proof for one turn says nothing about a second overlapping turn.
  return all.length === 1 && text(all[0].submit_id) ? all[0] : null;
}

function delivered(thread, deliveryId) {
  return !text(deliveryId) || (Array.isArray(thread.delivered_ids) && thread.delivered_ids.includes(deliveryId));
}

// ---------------------------------------------------------------------------------------------
// Completion proof
// ---------------------------------------------------------------------------------------------

function identityOf(target) {
  return { session: target.name, instance: target.session_instance, pane: target.pane_generation };
}
function unfinishedLead(thread, target) {
  if (!activeLeadFor(thread, target)) return 'not the active live lead';
  if (!target.ready || target.turn_ended !== false) return 'turn is not unfinished';
  if (!known(target.session_instance) || !known(target.pane_generation)) return 'launch or pane not recorded';
  return null;
}
const fail = (reason) => ({ ok: false, reason });

function receiptProof(thread, target, receipt) {
  const hold = trackedHold(target);
  if (!hold) return fail('no single tracked turn');
  if (!receipt || typeof receipt !== 'object') return fail('no receipt');
  if (receipt.id !== hold.submit_id) return fail('receipt is for another input');
  if (receipt.disposition !== 'accepted' || receipt.turn_state !== 'ended') return fail('receipt turn has not ended');
  if (!text(receipt.turn_id) || (known(hold.turn_id) && receipt.turn_id !== hold.turn_id)) return fail('receipt turn does not match');
  if (receipt.session_instance !== target.session_instance || receipt.pane_generation !== target.pane_generation) return fail('receipt launch or pane does not match');
  if (known(hold.session_instance) && hold.session_instance !== target.session_instance) return fail('hold belongs to another launch');
  if (known(hold.pane_generation) && hold.pane_generation !== target.pane_generation) return fail('hold belongs to another pane');
  const done = receipt.completion;
  if (!done || typeof done !== 'object' || done.type !== 'turn-ended' || done.session !== target.name) return fail('no matching completion');
  const completionTurn = done.receipt_turn_id ?? done.turn_id ?? null;
  if (known(completionTurn) && completionTurn !== receipt.turn_id) return fail('completion is for another turn');
  if (known(done.pane_generation) && done.pane_generation !== target.pane_generation) return fail('completion is for another pane');
  if (delivered(thread, done.delivery_id)) return fail('completion already applied or without a delivery id');
  return { ok: true, proof: { seam: 'receipt', ...identityOf(target), submit: hold.submit_id, turn: receipt.turn_id, delivery: done.delivery_id, completion: structuredClone(done) } };
}

function legacyProof(thread, target, submission) {
  if (target.hook_transport === 'structured-stop') return fail('structured turns end through their own completion');
  if (trackedHold(target) || (target.active_turns && Object.keys(target.active_turns).length)) return fail('enrolled turn is tracked');
  if (!text(target.active_submit_id)) return fail('no active submission');
  if (!submission || submission.id !== target.active_submit_id) return fail('submission is not the active one');
  if (submission.state !== 'done') return fail('submission is not done');
  const hold = target.legacy_completion_hold;
  if (hold && hold.submit_id !== target.active_submit_id) return fail('legacy hold is for another input');
  if (known(hold?.pane_generation) && hold.pane_generation !== target.pane_generation) return fail('legacy hold belongs to another pane');
  return { ok: true, proof: { seam: 'legacy', ...identityOf(target), submit: target.active_submit_id } };
}

function managedProof(thread, target, completion) {
  const generation = target.managed_turn_generation;
  if (!text(generation)) return fail('no managed generation');
  if (!completion || completion.type !== 'turn-ended' || completion.session !== target.name) return fail('no matching completion');
  if (completion.generation !== generation) return fail('stale generation');
  if (!Number.isInteger(completion.turn_end_seq)) return fail('completion has no sequence');
  if (known(completion.pane_generation) && completion.pane_generation !== target.pane_generation) return fail('completion is for another pane');
  if (Array.isArray(target.handled_managed_generations) && target.handled_managed_generations.includes(generation)) return fail('generation already handled');
  if (delivered(thread, completion.delivery_id)) return fail('completion already applied or without a delivery id');
  return { ok: true, proof: { seam: 'managed', ...identityOf(target), generation, delivery: completion.delivery_id, completion: structuredClone(completion) } };
}

// Does a stored proof still describe the lead as it is now?
function proofHolds(thread, target, proof) {
  if (unfinishedLead(thread, target)) return false;
  if (proof.session !== target.name || proof.instance !== target.session_instance || proof.pane !== target.pane_generation) return false;
  if (proof.seam === 'receipt') {
    const hold = trackedHold(target);
    return Boolean(hold && hold.submit_id === proof.submit && (!known(hold.turn_id) || hold.turn_id === proof.turn) && !delivered(thread, proof.delivery));
  }
  if (proof.seam === 'legacy') return legacyProof(thread, target, { id: proof.submit, state: 'done' }).ok;
  if (proof.seam === 'managed') return managedProof(thread, target, proof.completion).ok;
  return false;
}

function keyOf(thread, target) { return `${thread.id}\u0000${target.name}`; }

function captureReadiness(hub, thread, target, receipt, observedAt) {
  if (!activeLeadFor(thread, target) || target.ready || !Number.isFinite(observedAt)
      || receipt?.thread_id !== thread.id || receipt.name !== target.name || receipt.managed !== true
      || receipt.running !== true || receipt.status !== 'ready' || !text(target.session_instance)
      || receipt.session_instance !== target.session_instance || !Number.isInteger(target.pane_generation)
      || receipt.pane_generation !== target.pane_generation) return;
  const readiness = privateState(hub).readiness;
  const key = keyOf(thread, target);
  readiness.delete(key);
  readiness.set(key, { ...identityOf(target), observedAt });
  if (readiness.size > MAX_PROOFS) readiness.delete(readiness.keys().next().value);
}

// Validate one observation against the lead as it is now and, when exact, remember it privately.
//   { seam: 'receipt', receipt }       an enrolled receipt read (GET /v1/lead-input/:name/receipts/:id)
//   { seam: 'legacy', submission }     a legacy submission read (lead-recovery.querySubmission)
//   { seam: 'managed', completion }    a managed-turn recover result (POST /v1/managed-turns/:name/recover)
function captureCompletionProof(hub, thread, target, observation) {
  const why = unfinishedLead(thread, target);
  if (why) return fail(why);
  let checked;
  if (observation?.seam === 'receipt') checked = receiptProof(thread, target, observation.receipt);
  else if (observation?.seam === 'legacy') checked = legacyProof(thread, target, observation.submission);
  else if (observation?.seam === 'managed') checked = managedProof(thread, target, observation.completion);
  else checked = fail('unknown evidence');
  const state = privateState(hub);
  const key = keyOf(thread, target);
  if (!checked.ok) {
    // Newer, contradicting evidence withdraws what was kept.
    state.proofs.delete(key);
    return checked;
  }
  state.proofs.delete(key);
  state.proofs.set(key, checked.proof);
  while (state.proofs.size > MAX_PROOFS) state.proofs.delete(state.proofs.keys().next().value);
  return { ok: true, seam: checked.proof.seam };
}

function forgetCompletionProof(hub, thread, target) {
  if (thread && target) privateState(hub).proofs.delete(keyOf(thread, target));
}

function withDeadline(promise, label) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`timed out: ${label}`)), PROBE_DEADLINE_MS); })]).finally(() => clearTimeout(timer));
}

// The legacy submission read as lead-recovery.querySubmission makes it (that function is not exported):
// the known receipt, or nothing when the machine cannot say. An unknown id is never proof.
async function readSubmission(hub, thread, target, submitId) {
  const res = await hub.call(thread.machine, `/v1/sessions/${encodeURIComponent(target.name)}/submit/${encodeURIComponent(submitId)}`, 'GET');
  return res?.submission || res || null;
}

// One bounded, read-only look for proof that the turn the hub shows as running already ended. It reads the
// exact input the hub is tracking (enrolled receipt, or the legacy active submission) and nothing else: no
// pane scan, no idle bit, no recovery write. A structured managed turn has no read-only route, so its
// proof comes from the caller's existing recovery result through `captureCompletionProof`.
// Concurrent probes for one lead share one request. Call it from a bounded, keyed task, never per poll.
function probeCompletionProof(hub, thread, target) {
  const why = unfinishedLead(thread, target);
  if (why) return Promise.resolve({ captured: false, reason: why });
  const state = privateState(hub);
  const key = keyOf(thread, target);
  if (state.probes.has(key)) return state.probes.get(key);
  const run = (async () => {
    try {
      const hold = trackedHold(target);
      let observation;
      if (hold && target._lead_input_enrollment?.state === 'committed') {
        observation = { seam: 'receipt', receipt: await withDeadline(require('./lead-input.js').queryReceipt(hub, thread, target, hold.submit_id), 'receipt read') };
      } else if (!hold && text(target.active_submit_id) && target.hook_transport !== 'structured-stop') {
        observation = { seam: 'legacy', submission: await withDeadline(readSubmission(hub, thread, target, target.active_submit_id), 'submission read') };
      } else return { captured: false, reason: 'no read-only evidence for this turn' };
      const result = captureCompletionProof(hub, thread, target, observation);
      return result.ok ? { captured: true, seam: result.seam } : { captured: false, reason: result.reason };
    } catch (error) {
      return { captured: false, reason: 'read failed' };
    }
  })().finally(() => state.probes.delete(key));
  state.probes.set(key, run);
  return run;
}

// ---------------------------------------------------------------------------------------------
// Head evidence for an ordinary eligible delay
// ---------------------------------------------------------------------------------------------

// A failed attempt or an elapsed unanswered reservation, tied to the head's own reservation.
// A head with no reservation was never attempted: a refusal that cleared its reservation leaves nothing to bind.
function headEvidence(hub, target, head, at, options) {
  if (!text(head.submit_id)) return null;
  const rec = head._lead_input;
  if (rec && rec.id !== head.submit_id) return null;
  const type = rec?.protocol === 'enrolled' || rec?.protocol === 'legacy' ? rec.protocol : 'managed';
  const reservedAt = ms(rec?.reserved_at) ?? ms(rec?.dispatched_at) ?? ms(head.at);
  const failedAt = ms(target.delivery_error?.at);
  if (failedAt !== null && reservedAt !== null && failedAt >= reservedAt) return { kind: 'failed', type, at: failedAt };
  const deadline = options?.receiptDeadlineMs ?? hub?.deliveryReceiptDeadlineMs
    ?? (require('./lead-input').nativeSending(target, head) ? NATIVE_RECEIPT_DEADLINE_MS : RECEIPT_DEADLINE_MS);
  const dispatchedAt = ms(rec?.dispatched_at);
  if (rec && ['possible_dispatch', 'pending'].includes(rec.state) && dispatchedAt !== null && at - dispatchedAt >= deadline) {
    return { kind: 'elapsed', type, at: dispatchedAt };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Projection and retry proof
// ---------------------------------------------------------------------------------------------

function tokenFor(hub, binding) {
  return TOKEN_PREFIX + crypto.createHmac('sha256', privateState(hub).key).update(JSON.stringify(binding)).digest('base64url');
}

function evaluate(hub, thread, target, options) {
  if (!activeLeadFor(thread, target)) return null;
  if (require('./typing-transfers.js').active(hub, thread.id, target.name)) return { state: 'typing_paused' };
  const queue = queueOf(thread, target);
  if (!queue.length || require('./typing-transfers.js').admittedAttempt(thread, target, queue[0])) return null;
  const head = queue[0];
  if (head.source === 'follow_update' || head.source === 'linear-comment') return null;
  if (['typing_paused', 'typing_draft'].includes(target.delivery_error?.code)) return { state: target.delivery_error.code };
  // A buffered draft is the pane's own state and keeps its own explanation.
  if (head._lead_input?.state === 'buffered') return null;
  const at = nowMs(hub, options);
  const entry = { head: head.id ?? null, at: head.at ?? null, submit: head.submit_id ?? null };
  const lead = { thread: thread.id, lead: target.name, instance: target.session_instance ?? null, pane: target.pane_generation ?? null };

  if (!target.ready) {
    const created = ms(target.created_at);
    if (target.status === 'waiting' || created === null || !admits(hub, thread, target, queue, WITHOUT_RUNNING_TURN)) return null;
    if (at - created < STARTUP_GRACE_MS) return { state: 'starting' };
    const proof = privateState(hub).readiness.get(keyOf(thread, target));
    if (!proof || proof.instance !== target.session_instance || proof.pane !== target.pane_generation
        || at - proof.observedAt > ROSTER_INTERVAL_MS) return null;
    if (target.first_message !== false || target.turn_ended !== undefined || target.turn_started_at || target.active_submit_id
        || target.active_completion_hold || target.legacy_completion_hold || target.managed_turn_generation
        || Object.keys(target.active_turns || {}).length || (target.turns || []).some(turn => !turn.ended_at)) return { state: 'delayed' };
    const binding = { v: 1, ...lead, ...entry, kind: 'ready', observed: proof.observedAt };
    return { state: 'delayed', retry_token: tokenFor(hub, binding), retry: { kind: 'ready' } };
  }

  if (target.turn_ended === false) {
    if (!admits(hub, thread, target, queue, WITHOUT_RUNNING_TURN)) return null;
    const state = privateState(hub);
    const key = keyOf(thread, target);
    const proof = state.proofs.get(key);
    if (proof && !proofHolds(thread, target, proof)) state.proofs.delete(key);
    else if (proof) {
      const binding = { v: 1, ...lead, ...entry, kind: 'completion', seam: proof.seam, turn: proof.turn ?? null, proof_submit: proof.submit ?? null, generation: proof.generation ?? null, delivery: proof.delivery ?? null };
      return { state: 'delayed', retry_token: tokenFor(hub, binding), retry: { kind: 'completion', seam: proof.seam, binding, completion: proof.completion ? structuredClone(proof.completion) : null } };
    }
    return { state: 'working' };
  }

  if (!admits(hub, thread, target, queue)) return null;
  const evidence = headEvidence(hub, target, head, at, options);
  if (!evidence) return null;
  const binding = { v: 1, ...lead, ...entry, kind: 'head', type: evidence.type, evidence: evidence.kind, evidence_at: evidence.at };
  return { state: 'delayed', retry_token: tokenFor(hub, binding), retry: { kind: 'head', binding } };
}

// The public projection for the lead's queue status: `{ state, retry_token? }` or undefined.
function project(hub, thread, target, options) {
  const found = evaluate(hub, thread, target, options);
  if (!found) return undefined;
  return found.retry_token ? { state: found.state, retry_token: found.retry_token } : { state: found.state };
}

function publicDelivery(hub, thread, now) {
  const lead = require('./lead-recipient.js').activeLead(thread);
  const delivery = lead ? project(hub, thread, lead, { now }) : undefined;
  const followUpdate = require('./project-follow-delivery.js').status(hub, thread);
  if (!delivery && !followUpdate) return null;
  return {
    ...(lead && delivery ? { name: lead.name, delivery } : {}),
    ...(followUpdate ? { follow_update: followUpdate } : {}),
  };
}

function decorateChat(thread, projected) {
  if (projected?.name && projected?.delivery) {
    const target = thread.sessions?.find(session => session.name === projected.name);
    if (target) target.delivery = projected.delivery;
  }
  if (projected?.follow_update) {
    thread.delivery_status = { ...(thread.delivery_status || {}), follow_update: projected.follow_update };
  }
}

// For an authenticated retry route: recompute the exact token and target from the current thread and
// compare. A mismatch (the head moved, the lead restarted, the evidence changed, the hub restarted) or a
// resolved delay reports the current projection instead of acting.
//   eligible: kind 'head'        deliver the entry again through `sessions.deliver`, same submit identity
//   eligible: kind 'completion'  settle the proven turn through the existing paths, then deliver: for the receipt seam
//                                `lead-input.reconcileCompletionHold` (it re-reads the exact receipt and applies its
//                                completion with `sessions.event`); for the managed seam `completion` is the saved
//                                recovery result for `sessions.event(..., { recovered: true, deliver: false })`; for
//                                the legacy seam the exact active submission (`reconcileLegacySubmit` /
//                                `refreshActiveSubmit`). `completion` carries a copy of the captured event for the first two.
// The caller takes the thread lock first and calls this again under it, so the token is checked against the state it acts on.
function resolveRetry(hub, thread, token, options) {
  const lead = thread && require('./lead-recipient.js').activeLead(thread);
  const found = lead ? evaluate(hub, thread, lead, options) : null;
  const current = found ? (found.retry_token ? { state: found.state, retry_token: found.retry_token } : { state: found.state }) : undefined;
  if (typeof token !== 'string' || !token.startsWith(TOKEN_PREFIX)) return { eligible: false, reason: 'invalid', current };
  if (!found?.retry) return { eligible: false, reason: 'resolved', current };
  const given = Buffer.from(token);
  const wanted = Buffer.from(found.retry_token);
  if (given.length !== wanted.length || !crypto.timingSafeEqual(given, wanted)) return { eligible: false, reason: 'stale', current };
  return {
    eligible: true, kind: found.retry.kind, seam: found.retry.seam ?? null, target: lead, entry: queueOf(thread, lead)[0],
    completion: found.retry.completion ? { ...found.retry.completion, thread_id: thread.id } : null, current,
  };
}

module.exports = {
  ROSTER_INTERVAL_MS,
  STARTUP_GRACE_MS,
  RECEIPT_DEADLINE_MS,
  project,
  publicDelivery,
  decorateChat,
  resolveRetry,
  captureReadiness,
  captureCompletionProof,
  probeCompletionProof,
  forgetCompletionProof,
};
