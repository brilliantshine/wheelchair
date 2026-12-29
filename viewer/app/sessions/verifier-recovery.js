'use strict';
// Open, settle and recover verification rounds
module.exports = { recoveryForStart, prepareRecovery, dispatchRecovery, settleRecovery, verificationSettle, replayRecoveryStarts, verificationOpen, verificationOmit, comparisonAttemptsToClose, retryVerifierRegistrations, closeComparisonAttempts, retryComparisonOmissions };
const { session } = require('./session-lookup');
const { reviewFamilies } = require('../balancer.js');
const comparisonWorkflow = require('../comparison-workflow.js');
const { isDeepStrictEqual } = require('node:util');
const { appError } = require('../state.js');
const comparisonFallback = require('../comparison-fallback.js');
const { exactStopped } = require('./stop');
const { sessionRequest } = require('./agent-requests');
const { START_TIMEOUT_MS } = require('./start-request');
const { event } = require('./event');
const leadInput = require('../lead-input.js');
const { beginTurn } = require('./turns');
const { publicSession } = require('./public-view');
const { dispatchAttempt } = require('./start-split');
const { readThreadForWork } = require('./work-reads');


async function verificationOpen(hub, threadId, payload) {
  const prepared = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const caller = session(thread, payload.calling_session);
    const existing = thread.comparison_rounds?.find(r => r.starter === caller.name && r.starter_attempt === caller.attempt_id && r.open_attempt === payload.attempt);
    const slotLimit = existing ? existing.slots.length : (await reviewFamilies(hub, thread)) === 'both' ? 2 : 1;
    const trial = structuredClone(thread), trialCaller = trial.sessions[thread.sessions.indexOf(caller)];
    const result = await comparisonWorkflow.open(trial, trialCaller, payload, { slotLimit, resolveRevision: async () => 'a'.repeat(40) });
    return { existing: existing ? result : null, slotLimit, machine: thread.machine, run: thread.local_run_id, caller: { name: caller.name, attempt_id: caller.attempt_id, token: caller.token, created_at: caller.created_at }, build: structuredClone(thread.comparison_build) };
  });
  const response = prepared.existing ? null : await hub.call(prepared.machine, '/v1/comparisons/heads', 'POST', { thread_id: threadId, session: prepared.caller.name, attempt_id: prepared.caller.attempt_id, local_run_id: prepared.run });
  return hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId), caller = session(thread, payload.calling_session);
    if (thread.machine !== prepared.machine || thread.local_run_id !== prepared.run || caller.name !== prepared.caller.name || caller.attempt_id !== prepared.caller.attempt_id || caller.token !== prepared.caller.token || caller.created_at !== prepared.caller.created_at || !isDeepStrictEqual(thread.comparison_build, prepared.build)) throw appError(409, 'verification starter changed');
    if (!prepared.existing) require('../comparison-recovery.js').prepareFresh(thread, caller);
    const result = await comparisonWorkflow.open(thread, caller, payload, { slotLimit: prepared.slotLimit, resolveRevision: async () => response?.revision });
    await hub.save(thread);
    return result;
  });
}

function applyOmissionReceipt(thread, roundId, expectedOmission, reply) {
  const verified = comparisonFallback.verifyOmitReply(expectedOmission.request, reply);
  const round = (thread.comparison_rounds || []).find(r => r.id === roundId);
  const slot2 = round?.slots?.[1];
  if (!round || !Array.isArray(round.slots) || round.slots.length !== 2 || slot2?.slot !== 2) {
    throw appError(409, 'comparison omission target changed');
  }
  if (slot2.omission?.state === 'accepted' && isDeepStrictEqual(slot2.omission.receipt, verified)
    && comparisonFallback.isAuthenticatedOmission(thread, round, slot2)) {
    return { alreadyAccepted: true, receipt: structuredClone(slot2.omission.receipt) };
  }
  if (!slot2.omission || slot2.omission.state !== 'pending' || !isDeepStrictEqual(slot2.omission, expectedOmission)) {
    throw appError(409, 'comparison omission state changed');
  }
  slot2.omission = { ...structuredClone(expectedOmission), state: 'accepted', receipt: verified };
  round._closed_children ||= [];
  for (const child of slot2.children || []) {
    if (!round._closed_children.includes(child.name)) round._closed_children.push(child.name);
    for (const reg of round._registrations || []) {
      if (reg.payload?.session === child.name && reg.payload?.attempt_id === child.attempt_id && reg.state !== 'abandoned') {
        reg.state = 'abandoned';
      }
    }
  }
  if (!comparisonFallback.isAuthenticatedOmission(thread, round, slot2)) {
    throw appError(409, 'comparison omission failed authentication');
  }
  return { alreadyAccepted: false, receipt: verified };
}

async function confirmSlot2Stopped(hub, machine, slot2Sessions) {
  if (!slot2Sessions.length) return;
  let listed;
  try {
    listed = await hub.call(machine, '/v1/sessions', 'GET');
  } catch (error) {
    const status = Number(error?.status);
    if (status === 400 || status === 403 || status === 409 || status === 422) throw error;
    throw appError(503, error?.message || 'machine unavailable');
  }
  for (const child of slot2Sessions) {
    if (!exactStopped(listed, child.name)) throw appError(409, `slot 2 verifier ${child.name} is still running on machine`);
  }
}

async function deliverComparisonOmission(hub, machine, threadSnapshot, roundId, omission, slot2Sessions) {
  for (const child of slot2Sessions) {
    const abandoned = await comparisonWorkflow.closeAttempt(threadSnapshot, roundId, child,
      body => hub.call(machine, '/v1/comparisons/abandon', 'POST', body));
    if (abandoned?.abandoned !== true) throw appError(503, 'slot 2 abandonment not confirmed');
  }
  const reply = await hub.call(machine, '/v1/comparisons/omit', 'POST', omission.request);
  return comparisonFallback.verifyOmitReply(omission.request, reply);
}

async function verificationOmit(hub, threadId, payload) {
  const prepared = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const caller = session(thread, payload.calling_session);
    return comparisonFallback.authorizeOmission(thread, caller, payload);
  });
  if (prepared.replay) return prepared.reply;
  await confirmSlot2Stopped(hub, prepared.machine, prepared.slot2Sessions);
  const saved = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const caller = session(thread, payload.calling_session);
    const current = comparisonFallback.authorizeOmission(thread, caller, payload);
    if (current.replay) return { replay: true, reply: current.reply };
    if (current.machine !== prepared.machine || !isDeepStrictEqual(current.omission, prepared.omission)) {
      throw appError(409, 'comparison omission target changed');
    }
    const round = thread.comparison_rounds.find(r => r.id === current.roundId);
    const slot2 = round.slots[1];
    if (!slot2.omission) {
      slot2.omission = structuredClone(current.omission);
      await hub.save(thread);
    }
    const snapshot = structuredClone(thread);
    const slot2Sessions = current.slot2Sessions.map(item =>
      (snapshot.sessions || []).find(s => s.name === item.name && s.attempt_id === item.attempt_id));
    return { ...current, slot2Sessions, snapshot };
  });
  if (saved.replay) return saved.reply;
  let reply;
  try {
    reply = await deliverComparisonOmission(hub, saved.machine, saved.snapshot, saved.roundId, saved.omission, saved.slot2Sessions);
  } catch (error) {
    const status = Number(error?.status);
    const permanent = status === 400 || status === 403 || status === 422 || (status === 409 && !saved.pending);
    if (permanent) {
      await hub.withThread(threadId, async () => {
        const thread = await hub.thread(threadId);
        const round = (thread.comparison_rounds || []).find(r => r.id === saved.roundId);
        if (round?.slots?.[1]?.omission?.state === 'pending' && isDeepStrictEqual(round.slots[1].omission, saved.omission)) {
          delete round.slots[1].omission;
          await hub.save(thread);
        }
      }).catch(() => {});
      throw error;
    }
    if (status === 409) throw error;
    throw appError(503, error?.message || 'machine unavailable');
  }
  return hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const applied = applyOmissionReceipt(thread, saved.roundId, saved.omission, reply);
    if (!applied.alreadyAccepted) await hub.save(thread);
    return applied.receipt;
  });
}

// A recovery is recognized only from saved exact unresolved work, never a caller claim.
function recoveryForStart(thread, caller, payload) {
  if (payload.action !== 'start' || payload.role !== 'verifier' || !payload.verification_replaces) return null;
  const round = thread.comparison_rounds?.find(r => r.id === payload.verification_round);
  const slot = round?.slots?.find(s => s.slot === payload.verification_slot);
  const reservation = slot?._recovery;
  if (reservation?.state === 'pending') {
    if (reservation.child.attempt_id !== payload.attempt_id || reservation.binding.reporter !== payload.verification_replaces || reservation.child.started_by !== caller.name) throw appError(409, 'recovery launch pending');
    return reservation.binding;
  }
  const previous = slot?.children?.at(-1);
  const original = thread.sessions.find(s => s.name === previous?.name && s.attempt_id === previous?.attempt_id);
  if (!original || original.name !== payload.verification_replaces || original.outcome === 'blocked' || original.status === 'blocked') return null;
  const binding = require('../comparison-results.js').binding(thread, original);
  const unresolved = (thread._report_lookup_work || []).some(w => isDeepStrictEqual(w.binding, binding) && w.state === 'unresolved')
    || slot._report_recovery?.some(w => isDeepStrictEqual(w.binding, binding) && w.reconcile?.state === 'unresolved');
  return unresolved ? binding : null;
}

async function prepareRecovery(hub, payload) {
  const thread = await hub.threadBySession(payload.calling_session);
  const caller = session(thread, payload.calling_session);
  const binding = recoveryForStart(thread, caller, payload);
  if (!binding) throw appError(409, 'unresolved replacement no longer available');
  const { slot } = require('../comparison-replacement.js').context(thread, caller, binding);
  const existing = slot._recovery;
  if (existing?.state === 'pending') {
    if (existing.digest !== require('../launch-admission.js').requestDigest(payload)) throw appError(409, 'recovery reservation conflicts');
    const child = thread.sessions.find(s => s.name === existing.child.name && s.attempt_id === existing.child.attempt_id);
    if (!child?.unanswered_start?.body) throw appError(503, 'replacement launch receipt pending');
    return { thread_id: thread.id, machine: thread.machine, name: child.name, attempt_id: child.attempt_id, body: structuredClone(child.unanswered_start.body), binding: structuredClone(binding) };
  }
  const identity = { thread_id: thread.id, binding };
  const custodyReply = await hub.call(thread.machine, '/v1/comparisons/recovery', 'POST', { action: 'preserve', ...identity });
  if (custodyReply?.state !== 'preserved' || typeof custodyReply.stop_required !== 'boolean') throw appError(503, 'replacement custody pending');
  let stop;
  if (custodyReply.stop_required) {
    const proof = await hub.call(thread.machine, '/v1/comparisons/recovery', 'POST', { action: 'stop-status', ...identity });
    if (proof?.state !== 'stopped') throw appError(409, 'replacement requires exact stop confirmation');
    stop = { state: 'stopped', ...identity };
  }
  return sessionRequest(hub, payload, { recovery: { binding, request: payload, custody: { state: 'preserved', ...identity, stop_required: custodyReply.stop_required === true }, stop } });
}

function exactRecoveryReceipt(prepared, receipt) {
  return receipt && receipt.thread_id === prepared.thread_id && receipt.role === 'verifier' && receipt.name === prepared.name && receipt.attempt_id === prepared.attempt_id && ['started', 'refused', 'retired'].includes(receipt.state);
}
async function dispatchRecovery(hub, prepared) {
  let reply;
  try { reply = await hub.call(prepared.machine, '/v1/sessions', 'POST', prepared.body, START_TIMEOUT_MS); } catch { /* Generic HTTP errors are not receipts. */ }
  if (exactRecoveryReceipt(prepared, reply)) return reply;
  try {
    const found = await hub.client.startReceipt(prepared.machine, prepared.body);
    if (found.status === 200 && exactRecoveryReceipt(prepared, found.body)) return found.body;
  } catch { /* Leave the reservation pending. */ }
  throw appError(503, 'replacement launch receipt pending');
}
async function applyStagedRecovery(hub, thread, child, entry) {
  const matches = event => event && child.session_instance && Number.isInteger(child.pane_generation)
    && event.session_instance === child.session_instance && event.pane_generation === child.pane_generation;
  const completion = matches(entry.completion) ? entry.completion : null;
  const unresolved = matches(entry.unresolved) && (!completion || entry.unresolved.report_lookup?.event_id === completion.delivery_id) ? entry.unresolved : null;
  for (const staged of [unresolved, completion]) {
    if (staged) await event(hub, staged, new Date().toISOString(), { thread, deferDelivery: true, skipRecoveryStage: true });
  }
}
async function settleRecovery(hub, prepared, receipt) {
  const thread = await hub.thread(prepared.thread_id);
  const slot = thread.comparison_rounds?.find(r => r.id === prepared.binding.round_id)?.slots?.find(s => s.slot === prepared.binding.slot);
  const reservation = slot?._recovery;
  const caller = thread.sessions.find(s => s.name === reservation?.child.started_by);
  if (!reservation || !exactRecoveryReceipt(prepared, receipt)) throw appError(409, 'recovery receipt mismatch');
  if (receipt.transport === 'native' && (receipt.state !== 'started' || receipt.native_runtime?.version !== 1
      || !receipt.session_instance || !Number.isSafeInteger(receipt.pane_generation)
      || receipt.account !== thread.sessions.find(s => s.name === prepared.name)?.account
      || !receipt.native_initial?.turn_id || receipt.native_initial.submit_id !== 'role-' + receipt.session_instance))
    throw appError(409, 'native verifier receipt mismatch');
  const wasPending = reservation.state === 'pending';
  const entry = require('../comparison-replacement.js').settle(thread, caller, { binding: prepared.binding, child: reservation.child, receipt });
  const child = thread.sessions.find(s => s.name === prepared.name && s.attempt_id === prepared.attempt_id);
  if (wasPending) {
    if (receipt.state === 'started') {
      child.launch_confirmed = true; child.live = true; child.status = 'starting';
      if (typeof receipt.session_instance === 'string' && Number.isSafeInteger(receipt.pane_generation)) {
        child.session_instance = receipt.session_instance;
        child.pane_generation = receipt.pane_generation;
      }
      if (receipt.transport === 'native') {
        child.status = 'ready';
        child.ready = true;
        leadInput.adoptNativeLaunch(child, receipt);
      }
      child.first_message = child.unanswered_start?.first_message === true;
      if (child.first_message && !child.turn_started_at) { child.turn_started_at = new Date().toISOString(); beginTurn(child, child.turn_started_at); }
    } else { child.live = false; child.status = receipt.state; }
    delete child.unanswered_start;
  }
  await hub.save(thread);
  if (entry.state === 'started') await applyStagedRecovery(hub, thread, child, entry);
  return { session: publicSession(child) };
}
async function replayRecoveryStarts(hub) {
  for (const snapshot of await hub.allThreads()) {
    if (!(snapshot.comparison_rounds || []).some(r => r.slots?.some(s => s._recovery?.state === 'started' && (s._recovery.completion || s._recovery.unresolved)))) continue;
    await hub.withCoordinatedThread(snapshot.id, async () => {
      const thread = await hub.thread(snapshot.id);
      for (const round of thread.comparison_rounds || []) for (const slot of round.slots || []) {
        const entry = slot._recovery;
        const child = thread.sessions.find(s => s.name === entry?.child.name && s.attempt_id === entry.child.attempt_id);
        if (entry?.state !== 'started' || !entry.receipt || !child) continue;
        await applyStagedRecovery(hub, thread, child, entry);
      }
    }).catch(() => {});
  }
}
async function verificationSettle(hub, threadId, payload) {
  const prepared = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId), caller = session(thread, payload.calling_session);
    const round = thread.comparison_rounds?.find(r => r.id === payload.verification_round);
    const entry = round?.slots?.find(s => s.slot === payload.verification_slot)?._recovery;
    if (!entry || entry.child.started_by !== caller.name || !caller.live || entry.child.attempt_id !== payload.attempt_id) throw appError(409, 'recovery reservation not found');
    const child = thread.sessions.find(s => s.name === entry.child.name && s.attempt_id === entry.child.attempt_id);
    return { thread_id: thread.id, machine: thread.machine, name: entry.child.name, attempt_id: entry.child.attempt_id, binding: entry.binding, receipt: entry.receipt, reserved_at: entry.reserved_at, body: child.unanswered_start?.body || { thread_id: thread.id, role: 'verifier', name: entry.child.name, attempt_id: entry.child.attempt_id } };
  });
  let receipt = prepared.receipt;
  try { if (!receipt) { const found = await hub.client.startReceipt(prepared.machine, prepared.body); if (found.status === 200 && exactRecoveryReceipt(prepared, found.body)) receipt = found.body; } } catch { /* pending */ }
  if (!receipt && Date.now() >= prepared.reserved_at + require('../launch-admission.js').BUDGET_MS) {
    try {
      const proof = await hub.call(prepared.machine, '/v1/sessions/retire-if-unadmitted', 'POST', {
        name: prepared.name, thread_id: threadId, attempt_id: dispatchAttempt(prepared.body), verifier_attempt_id: prepared.attempt_id,
        recovery_replaces: { binding: prepared.binding },
      }, 10_000);
      if (exactRecoveryReceipt(prepared, proof)) receipt = proof;
    } catch { /* Retain the reservation until there is an exact receipt. */ }
  }
  if (!receipt) throw appError(503, 'replacement launch receipt pending');
  return hub.withThread(threadId, () => settleRecovery(hub, prepared, receipt));
}

function comparisonAttemptsToClose(thread) {
  const rounds = (thread.comparison_rounds || []).filter(round => round.local_run_id === thread.local_run_id && isDeepStrictEqual(round.build, thread.comparison_build));
  const latest = rounds.at(-1)?.id;
  return rounds.flatMap(round => round.slots.flatMap(slot => {
    if (slot.omission?.state === 'pending') return [];
    const retired = latest === round.id && !slot.omission ? slot.children.slice(0, -1) : slot.children;
    return retired.filter(child => !(round._closed_children || []).includes(child.name)).flatMap(child => {
      const reporter = thread.sessions.find(s => s.name === child.name && s.attempt_id === child.attempt_id);
      return reporter && !reporter.live && reporter.launch_confirmed !== false ? [{ round, reporter }] : [];
    });
  }));
}

async function closeComparisonAttempts(hub, id, snapshot) {
  const workflow = require('../comparison-workflow.js');
  await Promise.all(comparisonAttemptsToClose(snapshot).map(async ({ round, reporter }) => {
    let receipt;
    try {
      receipt = await workflow.closeAttempt(snapshot, round.id, reporter, payload => hub.call(snapshot.machine, '/v1/comparisons/abandon', 'POST', payload));
    } catch { return; }
    if (receipt?.abandoned !== true) return;
    await hub.withCoordinatedThread(id, async () => {
      const current = await readThreadForWork(hub, id);
      if (!current || current.machine !== snapshot.machine) return;
      const pending = comparisonAttemptsToClose(current).find(item => item.round.id === round.id && item.reporter.name === reporter.name && item.reporter.attempt_id === reporter.attempt_id);
      if (!pending) return;
      (pending.round._closed_children ||= []).push(reporter.name);
      for (const registration of pending.round._registrations || []) {
        if (registration.state !== 'pending' || registration.payload.session !== reporter.name || registration.payload.attempt_id !== reporter.attempt_id) continue;
        if (!workflow.classifyRegistration(current, pending.round.id, registration.result_id).historical) registration.state = 'abandoned';
      }
      await hub.save(current);
    });
  }));
}

// Keep transport outside the coordinated thread lock, then verify the saved registration.
async function retryVerifierRegistrations(hub, id, snapshot) {
  const closing = new Set(comparisonAttemptsToClose(snapshot).map(item => item.reporter.name));
  const omitted = new Set((snapshot?.comparison_rounds || []).flatMap(round => {
    const slot2 = round?.slots?.[1];
    return slot2?.omission ? (slot2.children || []).map(child => `${round.id}\0${child.name}\0${child.attempt_id}`) : [];
  }));
  const candidates = (snapshot?.comparison_rounds || []).flatMap(round =>
    (round._registrations || []).filter(item => item.state === 'pending' && (item.historical || require('../comparison-workflow.js').historical(snapshot, round) || !closing.has(item.payload.session))
      && !omitted.has(`${round.id}\0${item.payload.session}\0${item.payload.attempt_id}`))
      .map(item => ({ round: round.id, item: structuredClone(item) })));
  for (const { round, item } of candidates) {
    const workflow = require('../comparison-workflow.js');
    const dispatched = await hub.withCoordinatedThread(id, async () => {
      const thread = await readThreadForWork(hub, id);
      if (!thread || thread.machine !== item.machine) return null;
      let current;
      try { current = workflow.registration(thread, round, item.result_id); } catch { return null; }
      if (!isDeepStrictEqual(current, item) || current.state !== 'pending') return null;
      const classified = workflow.classifyRegistration(thread, round, item.result_id);
      if (!isDeepStrictEqual(current, classified)) await hub.save(thread);
      return classified;
    });
    if (!dispatched) continue;
    let receipt;
    try { receipt = await hub.call(dispatched.machine, '/v1/comparisons/verifier-report', 'POST', dispatched.payload); }
    catch { continue; }
    await hub.withCoordinatedThread(id, async () => {
      const thread = await readThreadForWork(hub, id);
      if (!thread) return;
      let current;
      try { current = workflow.registration(thread, round, item.result_id); } catch { return; }
      if (!isDeepStrictEqual(current, dispatched) || thread.machine !== dispatched.machine) return;
      const classified = workflow.classifyRegistration(thread, round, item.result_id);
      if (!isDeepStrictEqual(current, classified)) { await hub.save(thread); return; }
      try { workflow.reconcile(thread, round, item.result_id, receipt); } catch { return; }
      await hub.save(thread);
    });
  }
}

async function retryComparisonOmissions(hub, id, snapshot) {
  if (!snapshot || snapshot.archived || snapshot.frozen) return;
  const rounds = (snapshot.comparison_rounds || []).filter(round =>
    round.local_run_id === snapshot.local_run_id
    && isDeepStrictEqual(round.build, snapshot.comparison_build)
    && round.slots?.[1]?.omission?.state === 'pending');
  for (const round of rounds) {
    const omission = structuredClone(round.slots[1].omission);
    const slot2Sessions = (round.slots[1].children || []).map(child =>
      (snapshot.sessions || []).find(s => s.name === child.name && s.attempt_id === child.attempt_id));
    if (slot2Sessions.some(s => !s || s.live || s.status !== 'stopped' || s.role !== 'verifier')) continue;
    let reply;
    try {
      await confirmSlot2Stopped(hub, snapshot.machine, slot2Sessions);
      reply = await deliverComparisonOmission(hub, snapshot.machine, snapshot, round.id, omission, slot2Sessions);
    } catch (error) {
      const status = Number(error?.status);
      if (status === 400 || status === 403 || status === 422) {
        await hub.withCoordinatedThread(id, async () => {
          const current = await readThreadForWork(hub, id);
          const target = (current?.comparison_rounds || []).find(r => r.id === round.id);
          if (current && current.machine === snapshot.machine && target?.slots?.[1]?.omission?.state === 'pending'
            && isDeepStrictEqual(target.slots[1].omission, omission)) {
            delete target.slots[1].omission;
            await hub.save(current);
          }
        }).catch(() => {});
      }
      continue;
    }
    await hub.withCoordinatedThread(id, async () => {
      const current = await readThreadForWork(hub, id);
      if (!current || current.archived || current.frozen || current.machine !== snapshot.machine
        || current.local_run_id !== snapshot.local_run_id
        || !isDeepStrictEqual(current.comparison_build, snapshot.comparison_build)) return;
      const target = (current.comparison_rounds || []).find(r => r.id === round.id);
      if (target?.slots?.[1]?.omission?.state !== 'pending') return;
      let applied;
      try { applied = applyOmissionReceipt(current, round.id, omission, reply); } catch { return; }
      if (!applied.alreadyAccepted) await hub.save(current);
    });
  }
}
