'use strict';

// Dedicated project-lead follow-update restart lifecycle and D19 Resume chat operation.
// Persists conversation-level recovery state (`thread._project_follow_recovery`), insists on
// exact stopped-session identity confirmation before replacement, preserves open decisions and
// answered card provenance across restarts without creating a restart divider or second bubble,
// and keeps ordinary user inputs + card answers queued cleanly without launching when recovery
// or update uncertainty is active.
const crypto = require('node:crypto');
const settings = require('./settings.js');
const { currentLiveLead } = require('./lead-recipient.js');
const { appError } = require('./state.js');
const leadInput = require('./lead-input.js');

const FOLLOW_UPDATE_SOURCE = 'follow_update';
const START_TIMEOUT_MS = 60_000;
const RESTART_ATTEMPT_RE = /^[A-Za-z0-9._-]{1,128}$/;

function isValidRestartAttempt(value) {
  return typeof value === 'string' && RESTART_ATTEMPT_RE.test(value);
}

function optionalRequire(id) {
  try {
    return require(id);
  } catch (error) {
    if (error && error.code === 'MODULE_NOT_FOUND') return null;
    throw error;
  }
}

function followDeliveryModule(hub) {
  return hub?.followDelivery || optionalRequire('./project-follow-delivery.js');
}

function sessionQueue(thread, session) {
  if (Array.isArray(session?.queue) && session.queue.length) return session.queue;
  const fromMap = thread?.queues?.[session?.name];
  return Array.isArray(fromMap) ? fromMap : (session?.queue || []);
}

function isUncertainEntry(entry, session = null) {
  if (!entry || entry.source !== FOLLOW_UPDATE_SOURCE || entry._follow_update_detached) return false;
  const rec = entry._lead_input;
  if (!entry.submit_id && !rec) return false;
  if (rec?.state === 'no_effect' || rec?.state === 'unsent') return false;
  if (session && session.live === false && entry.submit_id) return true;
  if (rec?.state === 'reserved' || rec?.state === 'queued' || rec?.state === 'buffered') return false;
  return Boolean(entry.submit_id || ['possible_dispatch', 'uncertain'].includes(rec?.state));
}

function findUncertainEntry(thread) {
  for (const session of thread?.sessions || []) {
    if (session.role !== 'lead') continue;
    for (const entry of sessionQueue(thread, session)) {
      if (isUncertainEntry(entry, session)) return { session, entry };
    }
  }
  return null;
}

function hasUncertainFollowUpdate(thread) {
  if (!thread?.project_lead) return false;
  if (findUncertainEntry(thread)) return true;
  const delivery = optionalRequire('./project-follow-delivery.js');
  return Boolean(delivery?.status?.(null, thread)?.state === 'uncertain');
}

function hasPendingRecovery(thread) {
  return Boolean(thread?.project_lead && thread?._project_follow_recovery);
}

function hasActiveRecovery(hub, thread) {
  return Boolean(
    hasPendingRecovery(thread)
    || (thread?.id && (hub?._followRecoveries?.has(thread.id) || hub?._followUnexpectedRecoveries?.has(thread.id))),
  );
}

function factKey(fact) {
  if (!fact) return null;
  if (fact.key) return fact.key;
  if (fact.fact_id) return fact.fact_id;
  if (fact.source_thread_id && fact.seq != null) return `${fact.source_thread_id}:${fact.seq}`;
  return null;
}

function hasPendingFollowUpdates(thread, hub = null) {
  if (!thread?.project_lead) return false;
  const delivery = followDeliveryModule(hub);
  if (typeof delivery?.pendingFacts === 'function') {
    const facts = delivery.pendingFacts(thread);
    if (Array.isArray(facts) && facts.length > 0) return true;
  }
  const detached = new Set(thread._follow_update_delivery?.detached_facts || []);
  if (thread._project_follow_pending && typeof thread._project_follow_pending === 'object') {
    const follows = thread._project_follows;
    const now = Date.now();
    for (const entry of Object.values(thread._project_follow_pending)) {
      if (!entry || entry.status !== 'pending') continue;
      if (follows) {
        const followEntry = follows[entry.source_thread_id];
        if (!followEntry || followEntry.generation !== entry.generation || followEntry.status !== 'active') continue;
      }
      if (entry.next_retry_at && Date.parse(entry.next_retry_at) > now) continue;
      const key = factKey(entry);
      if (!key || !detached.has(key)) return true;
    }
  }
  for (const store of [thread.project_follow, thread._project_follow].filter(Boolean)) {
    for (const item of store.pending || []) {
      if (!item || item.detached_unresolved === true || item.delivered_at) continue;
      const key = factKey(item);
      if (!key || !detached.has(key)) return true;
    }
  }
  for (const session of thread.sessions || []) {
    if (session.role !== 'lead') continue;
    for (const entry of sessionQueue(thread, session)) {
      if (!entry || entry.source !== FOLLOW_UPDATE_SOURCE || entry._follow_update_detached) continue;
      const rec = entry._lead_input;
      if (rec?.state === 'no_effect' && rec.typing_refusal !== true) continue;
      return true;
    }
  }
  return false;
}

function heldQueueTarget(thread) {
  if (!thread?.project_lead) return null;
  const live = currentLiveLead(thread);
  if (live) return live;
  const leads = (thread.sessions || []).filter((s) => s.role === 'lead' && !s.succession_candidate && !s.succession_failed);
  const op = thread._project_follow_recovery;
  if (op?.replacement_name) {
    const replacement = leads.find((s) => s.name === op.replacement_name);
    if (replacement) return replacement;
  }
  if (op?.original_session) {
    const original = leads.find((s) => s.name === op.original_session);
    if (original) return original;
  }
  return leads.at(-1) || null;
}

function publicStatus(hub, thread) {
  if (!hasPendingRecovery(thread)) return null;
  const op = thread._project_follow_recovery;
  const inFlight = Boolean(thread?.id && hub?._followRecoveries?.has(thread.id));
  if (inFlight) {
    return {
      state: 'recovering',
      paused_reason: 'uncertain_delivery',
      text: 'Resuming the project lead after an interrupted thread update…',
      resume_chat: false,
      blocks_send_now: true,
    };
  }
  if (op?.last_error) {
    return {
      state: 'uncertain',
      paused_reason: 'uncertain_delivery',
      text: 'Could not resume chat. Choose Resume chat to retry.',
      resume_chat: true,
      blocks_send_now: true,
    };
  }
  return {
    state: 'uncertain',
    paused_reason: 'uncertain_delivery',
    text: 'A thread update could not be confirmed. Resume chat to continue.',
    resume_chat: true,
    blocks_send_now: true,
  };
}

function buildOriginalBinding(thread, session, entry) {
  const rec = entry?._lead_input && typeof entry._lead_input === 'object' ? entry._lead_input : null;
  const sessionInstance = rec?.session_instance
    || session?.session_instance
    || session?._lead_input_enrollment?.session_instance
    || null;
  const rawGen = rec?.pane_generation
    ?? session?.pane_generation
    ?? session?._lead_input_enrollment?.pane_generation
    ?? 1;
  const paneGeneration = Number.isInteger(rawGen) && rawGen >= 1 ? rawGen : 1;
  const protocol = rec?.protocol === 'enrolled' || rec?.protocol === 'legacy'
    ? rec.protocol
    : (session?._lead_input_enrollment?.state === 'committed' ? 'enrolled' : 'legacy');
  const submitId = entry?.submit_id || rec?.submit_id || null;
  return {
    session_name: session?.name || null,
    thread_id: thread?.id || null,
    session_instance: typeof sessionInstance === 'string' && sessionInstance.trim() ? sessionInstance : null,
    pane_generation: paneGeneration,
    submit_id: submitId,
    protocol,
  };
}

function resolveStopBinding(thread, op, session = null) {
  const saved = op?.original_binding && typeof op.original_binding === 'object' ? op.original_binding : null;
  const fallback = buildOriginalBinding(thread, session, null);
  const rawGen = saved?.pane_generation ?? fallback.pane_generation ?? 1;
  const paneGeneration = Number.isInteger(rawGen) && rawGen >= 1 ? rawGen : 1;
  return {
    session_name: saved?.session_name || op?.original_session || fallback.session_name || null,
    thread_id: saved?.thread_id || thread?.id || null,
    session_instance: saved?.session_instance || fallback.session_instance || null,
    pane_generation: paneGeneration,
    submit_id: saved?.submit_id || op?.submit_id || null,
    protocol: saved?.protocol === 'enrolled' || saved?.protocol === 'legacy' ? saved.protocol : fallback.protocol,
  };
}

function matchesSessionIdentity(item, thread, target, { requireSessionInstance = true } = {}) {
  if (!item || !target || item.name !== target.name) return false;
  if (item.thread_id !== thread.id) return false;
  if (item.role !== (target.role || 'lead')) return false;
  if (requireSessionInstance) {
    if (typeof target.session_instance !== 'string' || !target.session_instance.trim()) return false;
    if (item.session_instance !== target.session_instance) return false;
  } else if (target.session_instance && item.session_instance !== target.session_instance) {
    return false;
  }
  if (target.pane_generation != null && (item.pane_generation ?? 1) !== target.pane_generation) return false;
  if (target.attempt_id != null && item.attempt_id !== target.attempt_id) return false;
  if (target.restart_attempt != null && item.restart_attempt != null && item.restart_attempt !== target.restart_attempt) {
    return false;
  }
  return true;
}

function exactIdentityStopped(listed, thread, target, options = {}) {
  if (!Array.isArray(listed) || !target) return false;
  const matches = listed.filter((item) => item && item.name === target.name);
  if (matches.length !== 1) return false;
  return matches[0].running === false && matchesSessionIdentity(matches[0], thread, target, options);
}

async function listMachineSessions(hub, machineName) {
  return hub.call(machineName, '/v1/sessions', 'GET');
}

function matchesSettledBinding(reply, thread, op, binding) {
  if (!reply || reply.state !== 'settled') return false;
  if (!['consumed', 'no_effect'].includes(reply.outcome)) return false;
  if (reply.operation_id !== op.op_id) return false;
  if (reply.thread_id !== (binding.thread_id || thread.id)) return false;
  if (reply.session_instance !== binding.session_instance) return false;
  if (reply.pane_generation !== binding.pane_generation) return false;
  if (reply.submit_id !== binding.submit_id) return false;
  return true;
}

async function stopAndConfirmExact(hub, thread, op, original) {
  const binding = resolveStopBinding(thread, op, original);
  const sessionName = binding.session_name;
  if (!sessionName) {
    throw appError(409, 'missing original session name for follow-update recovery stop');
  }
  if (!binding.session_instance || !binding.submit_id) {
    throw appError(409, `missing original session binding for ${sessionName}; try again`);
  }
  const identityTarget = {
    name: sessionName,
    role: 'lead',
    session_instance: binding.session_instance,
    pane_generation: binding.pane_generation,
    attempt_id: original?.attempt_id,
    restart_attempt: original?.restart_attempt,
  };

  let listed;
  try {
    listed = await listMachineSessions(hub, thread.machine);
  } catch (error) {
    throw appError(error.status || 503, error.message || `cannot query machine ${thread.machine} for ${sessionName}`);
  }
  const existing = Array.isArray(listed) ? listed.filter((item) => item && item.name === sessionName) : [];
  if (existing.length > 1) {
    throw appError(409, `duplicate machine entries found for ${sessionName}; cannot confirm stopped`);
  }
  if (existing.length !== 1) {
    throw appError(409, `cannot confirm ${sessionName} identity before stop; try again`);
  }
  if (!matchesSessionIdentity(existing[0], thread, identityTarget)) {
    throw appError(409, `cannot confirm ${sessionName} identity before stop; try again`);
  }
  if (existing[0].running === false && op.stop_admitted === true) {
    return { stopped: true, admitted: true };
  }

  let stopRes;
  try {
    stopRes = await hub.call(
      thread.machine,
      `/v1/sessions/${encodeURIComponent(sessionName)}/follow-update-recovery`,
      'DELETE',
      {
        operation_id: op.op_id,
        thread_id: binding.thread_id || thread.id,
        session_instance: binding.session_instance,
        pane_generation: binding.pane_generation,
        submit_id: binding.submit_id,
        protocol: binding.protocol,
      },
    );
  } catch (error) {
    throw appError(error.status || 503, error.message || `failed to stop ${sessionName}`);
  }

  if (stopRes?.state === 'settled') {
    if (!matchesSettledBinding(stopRes, thread, op, binding)) {
      throw appError(409, 'follow-update recovery settled reply does not match operation binding');
    }
    if (op.stop_admitted || op.stop_confirmed) {
      throw appError(409, 'unexpected settled reply after machine stop admission');
    }
    return { settled: true, outcome: stopRes.outcome, binding: stopRes };
  }

  if (stopRes?.pending === true) {
    const admitted = stopRes.operation_id === op.op_id && stopRes.session_instance === binding.session_instance;
    return { stopped: false, admitted, pending: true };
  }

  if (stopRes?.state !== 'stopped') {
    throw appError(502, `unexpected follow-update recovery stop response for ${sessionName}`);
  }
  if (stopRes.operation_id !== op.op_id || stopRes.session_instance !== binding.session_instance) {
    throw appError(409, `follow-update recovery stop confirmation identity mismatch for ${sessionName}`);
  }

  try {
    listed = await listMachineSessions(hub, thread.machine);
  } catch (error) {
    return { stopped: false, admitted: true, errorMessage: error.message || `cannot confirm ${sessionName} stopped` };
  }
  if (!exactIdentityStopped(listed, thread, identityTarget)) {
    return { stopped: false, admitted: true, errorMessage: `cannot confirm ${sessionName} stopped with exact identity; try again` };
  }
  return { stopped: true, admitted: true };
}

async function confirmExistingStopped(hub, thread, target) {
  try {
    const listed = await listMachineSessions(hub, thread.machine);
    return exactIdentityStopped(listed, thread, target, {
      requireSessionInstance: Boolean(target?.session_instance),
    });
  } catch {
    return false;
  }
}

function matchesReplacementIdentity(item, thread, op) {
  if (!item || typeof item !== 'object' || !thread || !op) return false;
  if (item.name !== op.replacement_name) return false;
  if (item.thread_id !== thread.id) return false;
  if (item.role !== 'lead') return false;
  if (!isValidRestartAttempt(op.replacement_attempt)) return false;
  if (item.restart_attempt !== op.replacement_attempt) return false;
  if (typeof item.session_instance !== 'string' || !item.session_instance.trim()) return false;
  return true;
}

function replacementStopped(item) {
  return item?.running === false || ['stopped', 'ended', 'failed'].includes(item?.status);
}

function requireLiveReplacement(item, thread, op) {
  if (!matchesReplacementIdentity(item, thread, op)) {
    throw taggedError('start', appError(409, `replacement session identity mismatch for ${op.replacement_name}`));
  }
  if (replacementStopped(item)) {
    const error = taggedError('start', appError(409, 'replacement stopped before chat resumed; choose Resume chat to retry'));
    error.stoppedReplacement = op.replacement_attempt;
    throw error;
  }
}

async function findExistingReplacement(hub, thread, op) {
  if (!op?.replacement_name || !isValidRestartAttempt(op.replacement_attempt)) return null;
  const listed = await listMachineSessions(hub, thread.machine);
  if (!Array.isArray(listed)) return null;
  const matches = listed.filter((item) => item && item.name === op.replacement_name);
  if (matches.length === 0) return null;
  if (matches.length > 1) {
    throw appError(409, `duplicate replacement session entries found for ${op.replacement_name}`);
  }
  const item = matches[0];
  if (!matchesReplacementIdentity(item, thread, op)) {
    if (item.running !== false && !['stopped', 'ended', 'failed'].includes(item.status)) {
      throw appError(409, `replacement session identity mismatch for ${op.replacement_name}`);
    }
    return null;
  }
  return item;
}

async function assertRecoveryPreconditions(hub, thread) {
  if (!thread?.project_lead) throw appError(404, 'thread is not a project lead');
  if (thread.archived) throw appError(409, 'thread is archived');
  require('./handoff.js').refuseFrozen(hub, thread);
  if (thread.stop_pending) throw appError(409, 'lead stop is pending');
  const liveRestart = require('./live-restart.js');
  const succession = require('./succession.js');
  if (liveRestart.isPending(thread) || succession.gatedPending(thread) || succession.pending(thread)) {
    throw appError(409, 'a lead restart is already in progress');
  }
  if (thread.sessions.some((s) => s.role === 'lead' && s.live && s.switching)) {
    throw appError(409, 'a lead account switch is in progress');
  }
  await settings.projectAdmission(hub, thread.machine, thread.project);
  await require('./project-lead.js').guard(hub, thread);
  await require('./threads.js').assertPackageMemberStartAllowed(hub, thread);
}

function checkTypingHold(hub, thread, targetName) {
  if (targetName && require('./typing-transfers.js').active(hub, thread.id, targetName)) {
    throw appError(409, 'typing is active for the project lead; finish typing and try again');
  }
}

function recordFailurePhase(error) {
  if (!error) return 'unknown';
  if (error.recoveryPhase) return error.recoveryPhase;
  return 'unknown';
}

function taggedError(phase, error) {
  if (error && typeof error === 'object' && !error.recoveryPhase) {
    error.recoveryPhase = phase;
  }
  return error;
}

async function recordFailure(hub, threadId, opId, error) {
  await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const now = new Date().toISOString();
    thread.lead_start_error = { message: error.message, at: now };
    if (thread._project_follow_recovery && (!opId || thread._project_follow_recovery.op_id === opId)) {
      thread._project_follow_recovery.last_error = error.message;
      thread._project_follow_recovery.last_error_phase = recordFailurePhase(error);
      if (error.stoppedReplacement && error.stoppedReplacement === thread._project_follow_recovery.replacement_attempt) {
        thread._project_follow_recovery.replacement_stopped = error.stoppedReplacement;
      }
      thread._project_follow_recovery.updated_at = now;
    }
    // Keep each queue on its source session until the confirmed handoff.
    await hub.save(thread);
  }).catch(() => {});
}

async function cancelSettledOp(hub, delivery, sessions, threadId, opId, outcome) {
  const cancelled = await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const op = thread._project_follow_recovery;
    if (!op || op.op_id !== opId || op.stop_admitted || op.stop_confirmed) {
      return { didCancel: false };
    }
    delete thread._project_follow_recovery;
    if (thread.lead_start_error) delete thread.lead_start_error;
    await hub.save(thread);
    const live = currentLiveLead(thread);
    return { didCancel: true, wakeLead: live ? live.name : null };
  });
  if (cancelled.didCancel) {
    if (cancelled.wakeLead) await sessions.wakeOrdinary(hub, threadId, cancelled.wakeLead).catch(() => {});
    delivery?.schedule?.(hub, threadId);
    return { resumed: false, cancelled: true, reason: outcome };
  }
  return null;
}

async function commitReplacement(hub, delivery, sessions, threads, liveRestart, threadId, opId, {
  started = null,
  waitingOutcome = null,
  placementMeta = null,
} = {}) {
  const committed = await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const op = thread._project_follow_recovery;
    if (!op || op.op_id !== opId) throw appError(409, 'recovery operation is no longer pending');
    if (!waitingOutcome) requireLiveReplacement(started, thread, op);
    const now = new Date().toISOString();
    thread.local_run_id ||= crypto.randomUUID();

    let replacement = thread.sessions.find((s) => s.name === op.replacement_name);
    if (!replacement) {
      replacement = {
        name: op.replacement_name,
        role: 'lead',
        started_by: null,
        token: op.replacement_token,
        attempt_id: null,
        local_run_id: thread.local_run_id,
        created_at: now,
        queue: [],
      };
      thread.sessions.push(replacement);
    }

    if (waitingOutcome) {
      const { selection, startInput } = waitingOutcome;
      Object.assign(replacement, {
        live: true,
        ready: false,
        status: 'waiting',
        waiting_until: selection.wait.until,
        waiting_reason: selection.wait.reason,
        waiting_provider: selection.wait.provider,
        pending_start: replacement.pending_start || startInput,
        recovery_start: true,
        follow_update_recovery_waiting: true,
      });
      require('./sessions.js').setWaitDetail(replacement, selection.wait);
      await require('./start-problems.js').syncCard(hub, thread);
      delete replacement.restart_attempt;
      if (selection.wait.reason) {
        replacement.waiting_detail = selection.wait.detail || selection.wait.reason;
      }
      await require('./signin-requests.js').reconcileSelection(hub, thread, replacement, selection);
    } else {
      const existingQueue = replacement.queue || [];
      const sanitized = started && typeof started === 'object' ? { ...started } : {};
      delete sanitized.pending_initial;
      delete sanitized.restart_context;
      Object.assign(replacement, sanitized, {
        name: op.replacement_name,
        role: 'lead',
        token: op.replacement_token,
        restart_attempt: op.replacement_attempt,
        live: true,
        ready: replacement.status === 'ready' || sanitized.status === 'ready' || Boolean(sanitized.ready),
        ...(placementMeta ? {
          cli: placementMeta.cli,
          model: placementMeta.model,
          effort: placementMeta.effort,
          provider: placementMeta.provider,
          account: placementMeta.account,
          ...(placementMeta.quota_pool ? { quota_pool: placementMeta.quota_pool } : {}),
          ...(placementMeta.sign_in_generation ? { sign_in_generation: placementMeta.sign_in_generation } : {}),
        } : {}),
        launch_confirmed: true,
        queue: existingQueue,
      });
      if (!replacement.status) replacement.status = 'ready';
      if (thread.project_lead) replacement.consultation_supported = sanitized.project_lead_consultation === true;
      delete replacement.project_tools;
      delete replacement.ended_at;
      delete replacement.unanswered_start;
      delete replacement.recovery_start;
      delete replacement.follow_update_recovery_waiting;
      const { PROVIDERS } = require('./providers.js');
      const firstMessage = Boolean(PROVIDERS[replacement.provider]?.typesRoleMessage);
      replacement.first_message = firstMessage;
      if (firstMessage && !replacement.turn_started_at) {
        replacement.turn_started_at = now;
        sessions.beginTurn(replacement, replacement.turn_started_at);
      }
      sessions.markIdleIfFresh(replacement);
      sessions.adoptLeadReceipt(thread, 'lead', sanitized);
    }

    const original = thread.sessions.find((s) => s.name === op.original_session);
    if (original && original !== replacement) {
      original.live = false;
      original.status = original.status === 'ended' ? 'ended' : 'stopped';
      original.ended_at ||= now;
      delete original.pending_start;
    }

    threads.recordRestartLead(thread, replacement);
    liveRestart.settleReplacedPermissionHolds(thread, replacement);
    const submitId = op.original_binding?.submit_id || op.submit_id;
    const origName = op.original_binding?.session_name || op.original_session;
    if (typeof delivery?.releaseUncertainForReplacement === 'function') {
      delivery.releaseUncertainForReplacement(thread, origName, submitId, hub.now());
    }

    for (const card of thread.cards || []) {
      if (card.kind === 'needs' && ['Sessions ended', "The lead's turn failed"].includes(card.title) && !card.answered) {
        card.answered = true;
      }
    }

    threads.migrateEndedLeadQueues(hub, thread, replacement, null, {
      contextEntry: false,
      followUpdateRecovery: true,
    });

    delete thread._project_follow_recovery;
    delete thread.lead_start_error;
    if (!thread.lead_name) await hub.saveWithLeadName(thread);
    else await hub.save(thread);

    return {
      waiting: replacement.status === 'waiting',
      session: sessions.publicSession(replacement),
    };
  });

  if (!committed.waiting) {
    await sessions.wakeOrdinary(hub, threadId, committed.session.name).catch(() => {});
    delivery?.schedule?.(hub, threadId);
  }

  return {
    resumed: true,
    cancelled: false,
    ...(committed.waiting ? { waiting: true } : {}),
    session: committed.session,
  };
}

async function runManualOperation(hub, threadId, { createIfMissing = false } = {}) {
  const delivery = followDeliveryModule(hub);
  const sessions = require('./sessions.js');
  const threads = require('./threads.js');
  const liveRestart = require('./live-restart.js');

  const init = await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    await assertRecoveryPreconditions(hub, thread);
    let op = thread._project_follow_recovery;
    if (!op) {
      if (!createIfMissing) return { noop: true };
      const found = findUncertainEntry(thread);
      if (!found) throw appError(409, 'no uncertain thread update to resume');
      checkTypingHold(hub, thread, found.session.name);
      const now = new Date().toISOString();
      const binding = buildOriginalBinding(thread, found.session, found.entry);
      op = {
        op_id: crypto.randomUUID(),
        created_at: now,
        updated_at: now,
        original_session: binding.session_name,
        original_binding: binding,
        submit_id: binding.submit_id,
        stop_dispatched: false,
        stop_admitted: false,
        stop_confirmed: false,
        replacement_name: null,
        replacement_attempt: null,
        replacement_token: null,
        replacement_body: null,
        replacement_placement: null,
        last_error: null,
        last_error_phase: null,
      };
      thread._project_follow_recovery = op;
      await hub.save(thread);
    } else {
      let updatedOp = false;
      if (!op.op_id) {
        op.op_id = crypto.randomUUID();
        updatedOp = true;
      }
      const origName = op.original_binding?.session_name || op.original_session;
      const orig = thread.sessions.find((s) => s.name === origName);
      if (!op.original_binding) {
        const found = findUncertainEntry(thread);
        const matchedEntry = found && (!origName || found.session.name === origName) ? found.entry : null;
        op.original_binding = buildOriginalBinding(thread, orig || found?.session || null, matchedEntry);
        if (!op.original_session && op.original_binding.session_name) {
          op.original_session = op.original_binding.session_name;
        }
        if (!op.submit_id && op.original_binding.submit_id) {
          op.submit_id = op.original_binding.submit_id;
        }
        updatedOp = true;
      }
      if (updatedOp) {
        op.updated_at = new Date().toISOString();
        await hub.save(thread);
      }
      if (createIfMissing && orig?.live) checkTypingHold(hub, thread, orig.name);
    }
    return {
      noop: false,
      opId: op.op_id,
      hasLastError: Boolean(op.last_error),
      stopDispatched: Boolean(op.stop_dispatched),
      stopAdmitted: Boolean(op.stop_admitted),
      stopConfirmed: Boolean(op.stop_confirmed),
      originalSession: op.original_binding?.session_name || op.original_session,
      submitId: op.original_binding?.submit_id || op.submit_id,
      replacementName: op.replacement_name || null,
      replacementAttempt: op.replacement_attempt || null,
      threadSnapshot: structuredClone(thread),
      opSnapshot: structuredClone(op),
    };
  });

  if (init.noop) return { resumed: false, cancelled: false, reason: 'no-operation' };

  // In background schedule, do not retry a proven failed side effect; only reconcile any
  // already-admitted replacement on the machine.
  if (!createIfMissing && init.hasLastError) {
    if (init.replacementName && isValidRestartAttempt(init.replacementAttempt)) {
      const existing = await findExistingReplacement(hub, init.threadSnapshot, init.opSnapshot).catch(() => null);
      if (existing && !replacementStopped(existing)) {
        let stopConfirmed = init.stopConfirmed;
        if (!stopConfirmed) {
          const binding = resolveStopBinding(init.threadSnapshot, init.opSnapshot);
          const orig = init.threadSnapshot.sessions?.find((s) => s.name === binding.session_name);
          stopConfirmed = await confirmExistingStopped(hub, init.threadSnapshot, {
            name: binding.session_name,
            role: 'lead',
            session_instance: binding.session_instance,
            pane_generation: binding.pane_generation,
            attempt_id: orig?.attempt_id,
            restart_attempt: orig?.restart_attempt,
          });
          if (stopConfirmed) {
            await hub.withCoordinatedThread(threadId, async () => {
              const thread = await hub.thread(threadId);
              const op = thread._project_follow_recovery;
              if (!op || op.op_id !== init.opId) return;
              op.stop_admitted = true;
              op.stop_confirmed = true;
              const o = thread.sessions.find((s) => s.name === op.original_session);
              if (o) {
                o.live = false;
                o.status = o.status === 'ended' ? 'ended' : 'stopped';
                o.ended_at ||= new Date().toISOString();
                delete o.pending_start;
              }
              await hub.save(thread);
            });
          }
        }
        if (stopConfirmed) {
          return commitReplacement(hub, delivery, sessions, threads, liveRestart, threadId, init.opId, {
            started: existing,
            waitingOutcome: null,
            placementMeta: init.opSnapshot.replacement_placement || null,
          });
        }
      }
    }
    return { resumed: false, cancelled: false, waitingForResume: true, reason: 'failed-requires-resume' };
  }

  try {
    // Once stop intent is saved, only the exact machine stop route can distinguish
    // an admitted stop with a lost reply from a stop request that never arrived.
    if (!init.stopDispatched && !init.stopAdmitted && !init.stopConfirmed
      && typeof delivery?.reconcileAttempt === 'function') {
      const rec = await delivery.reconcileAttempt(hub, threadId, {
        sessionName: init.originalSession,
        submitId: init.submitId,
      });
      if (rec && (rec.outcome === 'consumed' || rec.outcome === 'no_effect')) {
        const cancelled = await cancelSettledOp(hub, delivery, sessions, threadId, init.opId, rec.outcome);
        if (cancelled) return cancelled;
      }
    }

    // Phase: stop original & inherited permission holds with exact identity confirmation.
    const stopSnapshot = await hub.withCoordinatedThread(threadId, async () => {
      const thread = await hub.thread(threadId);
      await assertRecoveryPreconditions(hub, thread);
      const op = thread._project_follow_recovery;
      if (!op || op.op_id !== init.opId) throw appError(409, 'recovery operation is no longer pending');
      const binding = resolveStopBinding(thread, op);
      const original = thread.sessions.find((s) => s.name === (binding.session_name || op.original_session));
      const holds = thread.sessions.filter(
        (s) => s.name !== op.replacement_name
          && s.name !== (binding.session_name || op.original_session)
          && leadInput.hasInheritedPermissionHold(thread, s)
          && !liveRestart.isEndedRestartIdentity(thread, s.name),
      );
      if (!op.stop_dispatched) {
        if (original?.live) checkTypingHold(hub, thread, original.name);
        op.stop_dispatched = true;
        op.updated_at = new Date().toISOString();
        await hub.save(thread);
      }
      return {
        threadSnapshot: structuredClone(thread),
        opSnapshot: structuredClone(op),
        original: original ? structuredClone(original) : null,
        holds: holds.map((s) => structuredClone(s)),
      };
    });

    if (!stopSnapshot.opSnapshot.stop_confirmed || stopSnapshot.holds.length > 0) {
      for (const held of stopSnapshot.holds) {
        const ok = await confirmExistingStopped(hub, stopSnapshot.threadSnapshot, held);
        if (!ok) {
          throw taggedError('stop', appError(409, `cannot confirm ${held.name} stopped; try again`));
        }
      }
      if (stopSnapshot.holds.length > 0) {
        await hub.withCoordinatedThread(threadId, async () => {
          const thread = await hub.thread(threadId);
          for (const held of stopSnapshot.holds) {
            liveRestart.closeSessionHolds(thread, held.name);
          }
          await hub.save(thread);
        });
      }

      if (!stopSnapshot.opSnapshot.stop_confirmed) {
        const stopOutcome = await stopAndConfirmExact(
          hub,
          stopSnapshot.threadSnapshot,
          stopSnapshot.opSnapshot,
          stopSnapshot.original,
        ).catch((error) => {
          throw taggedError('stop', error);
        });

        if (stopOutcome?.settled) {
          if (typeof delivery?.reconcileAttempt === 'function') {
            const binding = resolveStopBinding(stopSnapshot.threadSnapshot, stopSnapshot.opSnapshot, stopSnapshot.original);
            await delivery.reconcileAttempt(hub, threadId, {
              sessionName: binding.session_name,
              submitId: binding.submit_id,
            });
          }
          const cancelled = await cancelSettledOp(hub, delivery, sessions, threadId, init.opId, stopOutcome.outcome);
          if (cancelled) return cancelled;
          throw taggedError('stop', appError(409, 'recovery operation cannot cancel after stop admission'));
        }

        if (stopOutcome?.pending || !stopOutcome?.stopped) {
          if (stopOutcome?.admitted) {
            await hub.withCoordinatedThread(threadId, async () => {
              const thread = await hub.thread(threadId);
              const op = thread._project_follow_recovery;
              if (!op || op.op_id !== init.opId) return;
              op.stop_admitted = true;
              op.updated_at = new Date().toISOString();
              await hub.save(thread);
            });
          }
          throw taggedError(
            'stop',
            appError(409, stopOutcome?.errorMessage || `follow-update recovery stop for ${init.originalSession} is still pending; retry`),
          );
        }

        await hub.withCoordinatedThread(threadId, async () => {
          const thread = await hub.thread(threadId);
          const op = thread._project_follow_recovery;
          if (!op || op.op_id !== init.opId) throw appError(409, 'recovery operation is no longer pending');
          const orig = thread.sessions.find((s) => s.name === (op.original_binding?.session_name || op.original_session));
          if (orig) {
            orig.live = false;
            orig.status = orig.status === 'ended' ? 'ended' : 'stopped';
            orig.ended_at ||= new Date().toISOString();
            delete orig.pending_start;
          }
          op.stop_admitted = true;
          op.stop_confirmed = true;
          delete op.last_error;
          delete op.last_error_phase;
          op.updated_at = new Date().toISOString();
          await hub.save(thread);
        });
      }
    }

    // Phase: prepare stable identity or adopt existing replacement on machine (C3).
    const launchPlan = await hub.withCoordinatedThread(threadId, async () => {
      const thread = await hub.thread(threadId);
      await assertRecoveryPreconditions(hub, thread);
      const op = thread._project_follow_recovery;
      if (!op || op.op_id !== init.opId) throw appError(409, 'recovery operation is no longer pending');
      const otherLive = thread.sessions.find((s) => s.role === 'lead' && s.live && s.name !== op.replacement_name);
      if (otherLive) throw appError(409, `another live lead (${otherLive.name}) already exists`);

      if (createIfMissing && op.replacement_stopped === op.replacement_attempt && op.replacement_stopped) {
        const stopped = await findExistingReplacement(hub, thread, op);
        if (stopped?.running !== false) {
          throw taggedError('start', appError(409, 'cannot confirm the replacement stopped; choose Resume chat to retry'));
        }
        op.retired_replacement_names ||= [];
        op.retired_replacement_names.push(op.replacement_name);
        op.replacement_name = null;
        op.replacement_attempt = null;
        op.replacement_token = null;
        op.replacement_body = null;
        op.replacement_placement = null;
        delete op.replacement_stopped;
      }
      if (!op.replacement_name) {
        op.replacement_name = sessions.newSessionName({
          ...thread,
          sessions: [...thread.sessions, ...(op.retired_replacement_names || []).map((name) => ({ name }))],
        }, 'lead');
      }
      if (!isValidRestartAttempt(op.replacement_attempt)) {
        op.replacement_attempt = crypto.randomUUID();
      }
      if (!op.replacement_token) {
        op.replacement_token = crypto.randomBytes(32).toString('hex');
      }
      op.updated_at = new Date().toISOString();
      await hub.save(thread);
      return {
        thread: structuredClone(thread),
        op: structuredClone(op),
      };
    });

    let started = null;
    let waitingOutcome = null;
    let placementMeta = launchPlan.op.replacement_placement || null;

    if (launchPlan.op.replacement_body) {
      started = await findExistingReplacement(hub, launchPlan.thread, launchPlan.op)
        .catch((error) => { throw taggedError('start', error); });
      if (!started) {
        started = await sessions.startOnMachine(hub, launchPlan.thread.machine, launchPlan.op.replacement_body, { retryOnTransportError: false })
          .catch((error) => { throw taggedError('start', error); });
      }
      requireLiveReplacement(started, launchPlan.thread, launchPlan.op);
    } else {
      const nonCandidateLeads = (launchPlan.thread.sessions || []).filter(
        (s) => s.role === 'lead' && !s.succession_candidate && !s.succession_failed,
      );
      const previousLead = launchPlan.thread.sessions.find((s) => s.name === launchPlan.op.original_session)
        || nonCandidateLeads.at(-1) || null;
      const quotaPool = await threads.resolveStoppedRestartQuotaPool(hub, launchPlan.thread, previousLead);
      const { PHYSICAL_PROVIDER } = require('../../connectors').antigravitySelection;
      const startInput = {
        role: 'lead',
        cli: launchPlan.thread.cli,
        ...(quotaPool ? { provider: PHYSICAL_PROVIDER, quota_pool: quotaPool } : {}),
        brief: '',
        tier: 'top',
      };
      const placement = await sessions.preparePlacement(hub, launchPlan.thread, 'lead', startInput)
        .catch((error) => { throw taggedError('start', error); });
      if (placement.wait) {
        waitingOutcome = {
          selection: placement.selection,
          startInput,
        };
      } else {
        const currentStatus = await hub.call(launchPlan.thread.machine, '/v1/status', 'GET').catch(() => null);
        if (currentStatus && await require('./ready.js').outOfDate(hub, currentStatus)) {
          throw taggedError('start', appError(409, 'machine service out of date'));
        }
        const replacementStub = {
          name: launchPlan.op.replacement_name,
          role: 'lead',
          started_by: null,
          token: launchPlan.op.replacement_token,
          attempt_id: null,
          restart_attempt: launchPlan.op.replacement_attempt,
          cli: placement.cli,
          local_run_id: launchPlan.thread.local_run_id,
        };
        const startBody = sessions.buildStartBody(launchPlan.thread, replacementStub, placement, placement.settings, startInput);
        placementMeta = {
          cli: placement.cli,
          model: placement.resolved.model,
          effort: placement.sessionEffort,
          provider: placement.selection.provider,
          account: placement.selection.account.id,
          quota_pool: placement.selection.quota_pool,
          sign_in_generation: placement.selection.sign_in_generation || null,
        };
        await hub.withCoordinatedThread(threadId, async () => {
          const thread = await hub.thread(threadId);
          await assertRecoveryPreconditions(hub, thread);
          const op = thread._project_follow_recovery;
          if (!op || op.op_id !== init.opId) throw appError(409, 'recovery operation is no longer pending');
          op.replacement_body = startBody;
          op.replacement_placement = placementMeta;
          op.updated_at = new Date().toISOString();
          await hub.save(thread);
        });
        started = await sessions.startOnMachine(hub, launchPlan.thread.machine, startBody, { retryOnTransportError: false })
          .catch((error) => { throw taggedError('start', error); });
        requireLiveReplacement(started, launchPlan.thread, launchPlan.op);
      }
    }

    return await commitReplacement(hub, delivery, sessions, threads, liveRestart, threadId, init.opId, {
      started,
      waitingOutcome,
      placementMeta,
    });
  } catch (error) {
    await recordFailure(hub, threadId, init.opId, error);
    throw error;
  }
}

function coalesceManualRecovery(hub, threadId, { createIfMissing = false } = {}) {
  hub._followRecoveries ||= new Map();
  const existing = hub._followRecoveries.get(threadId);
  if (existing) {
    if (!createIfMissing) return existing;
    return existing.then((result) => (result.waitingForResume || result.reason === 'no-operation'
      ? coalesceManualRecovery(hub, threadId, { createIfMissing: true })
      : result));
  }
  const promise = runManualOperation(hub, threadId, { createIfMissing })
    .finally(() => {
      if (hub._followRecoveries?.get(threadId) === promise) {
        hub._followRecoveries.delete(threadId);
      }
    });
  hub._followRecoveries.set(threadId, promise);
  return promise;
}

function resume(hub, id) {
  return coalesceManualRecovery(hub, id, { createIfMissing: true });
}

function schedule(hub, threadId) {
  return coalesceManualRecovery(hub, threadId, { createIfMissing: false })
    .catch((error) => {
      console.error('project-follow recovery:', error.message);
      return { resumed: false, error: error.message };
    });
}

async function recoverUnexpected(hub, threadId) {
  const delivery = followDeliveryModule(hub);
  const projectLead = require('./project-lead.js');
  const sessions = require('./sessions.js');
  const threads = require('./threads.js');

  let wakeLead = null;
  const result = await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    if (!thread?.project_lead || thread.archived || thread.stop_pending) {
      return { started: false, reason: 'not-eligible' };
    }
    if (hasPendingRecovery(thread) || hub._followRecoveries?.has(threadId)) {
      return { started: false, reason: 'manual-recovery-pending' };
    }
    if (hasUncertainFollowUpdate(thread)) {
      return { started: false, reason: 'uncertain-follow-update' };
    }
    try {
      await settings.projectAdmission(hub, thread.machine, thread.project);
      await projectLead.guard(hub, thread);
    } catch {
      return { started: false, reason: 'not-eligible' };
    }
    const leads = thread.sessions.filter((s) => s.role === 'lead');
    if (!leads.length || leads.some((s) => s.live) || leads.at(-1).status !== 'ended') {
      return { started: false, reason: 'not-eligible' };
    }
    if (!hasPendingFollowUpdates(thread, hub)) {
      return { started: false, reason: 'no-pending-follow-updates' };
    }
    const latest = leads.at(-1);
    if (latest.follow_update_recovery_attempted === true) {
      return { started: false, reason: 'already-attempted' };
    }
    latest.follow_update_recovery_attempted = true;
    await hub.save(thread);

    let lead;
    try {
      lead = await threads.restartLead(hub, threadId, undefined, { followUpdateRecovery: true });
    } catch (error) {
      const failed = await hub.thread(threadId);
      projectLead.consolidateQueues(failed);
      failed.lead_start_error = { message: error.message, at: new Date().toISOString() };
      await require('./quiet.js').leadStartFailed(hub, failed, error);
      await hub.save(failed);
      return { started: false, reason: 'start-failed', error: error.message };
    }

    if (lead.status === 'waiting') {
      const current = await hub.thread(threadId);
      const waiting = current.sessions.find((s) => s.name === lead.name);
      if (waiting) {
        waiting.recovery_start = true;
        waiting.follow_update_recovery_waiting = true;
        delete waiting.restart_attempt;
        await hub.save(current);
      }
      return { started: false, reason: 'waiting' };
    }

    await projectLead.recordStart(hub, threadId, null);
    wakeLead = lead.name;
    return { started: true, session: lead.name };
  });

  if (wakeLead) {
    await sessions.wakeOrdinary(hub, threadId, wakeLead).catch(() => {});
    delivery?.schedule?.(hub, threadId);
  }
  return result;
}

function scheduleUnexpected(hub, threadId) {
  hub._followUnexpectedRecoveries ||= new Map();
  const running = hub._followUnexpectedRecoveries.get(threadId);
  if (running) {
    running.again = true;
    return running.done;
  }
  const state = { again: false, done: null };
  state.done = (async () => {
    do {
      state.again = false;
      try {
        await recoverUnexpected(hub, threadId);
      } catch (error) {
        console.error('project-follow unexpected recovery:', error.message);
      }
    } while (state.again && !hub.closed);
  })().finally(() => {
    if (hub._followUnexpectedRecoveries?.get(threadId) === state) {
      hub._followUnexpectedRecoveries.delete(threadId);
    }
  });
  hub._followUnexpectedRecoveries.set(threadId, state);
  return state.done;
}

async function whenIdle(hub) {
  const manual = [...(hub?._followRecoveries?.values() || [])];
  const unexpected = [...(hub?._followUnexpectedRecoveries?.values() || [])].map((s) => s.done);
  await Promise.allSettled([...manual, ...unexpected]);
}

module.exports = {
  resume,
  schedule,
  scheduleUnexpected,
  whenIdle,
  publicStatus,
  hasPendingRecovery,
  hasActiveRecovery,
  hasUncertainFollowUpdate,
  hasPendingFollowUpdates,
  heldQueueTarget,
};
