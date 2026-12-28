'use strict';

// Durable lead message delivery: hub-side enrollment, queue reservation,
// receipt reconciliation, completion holds, and guard helpers.
const crypto = require('node:crypto');
const connectors = require('../../connectors');
const { appError } = require('./state.js');
const { currentLiveLead } = require('./lead-recipient.js');
const settingsStore = require('./settings.js');
const usage = require('./usage.js');

const { stripStyleTrailer } = require('../../connectors/hub-common');

const ENTER_ONLY_FLAG = 'retry';
const PRIVATE_THREAD_FIELDS = new Set([
  '_deferred_completions',
  '_archive_input_hold',
  '_gated_restart',
  '_receipt_transcript_records',
  '_peer_outbox', '_peer_sequence', '_peer_received',
]);
const PRIVATE_SESSION_FIELDS = new Set([
  '_lead_input_enrollment',
  '_native_verifier_turn',
  '_native_refusal_handled',
  '_native_empty_turn_handled',
  '_native_empty_turn_streak',
  '_last_turn_source',
  'active_completion_hold',
  'legacy_completion_hold',
  'active_turns',
  'deferred_switch',
  '_prompt_guard',
  '_early_prompt_clears',
  '_retired_prompt_ids',
  '_highest_prompt_epoch',
  '_legacy_prompt_clear_acked',
  '_legacy_prompt_guard',
  '_legacy_untracked_prompt_card',
  '_permission_stop_requested',
  '_early_legacy_prompt_clears',
  '_retired_legacy_prompt_ids',
  '_applied_prompt_delivery_ids',
  '_superseded_prompt_delivery_ids',
  'session_instance',
  'limit_observed_at',
]);

function manifestFor(target) {
  if (!target) return null;
  return (target.cli && connectors.manifest(target.cli))
    || (target.provider && connectors.byProvider(target.provider))
    || null;
}

// Pi/OpenRouter is excluded from receipt enrollment in this release and stays
// on the legacy delivery path. `capabilities.spend` is uniquely true on that
// connector manifest, avoiding literal tool names outside `connectors/`.
function isEnrollableLead(thread, target) {
  if (thread && target?.transport === 'native' && target.native_runtime?.version === 1) return true;
  if (!thread || !target || target.role !== 'lead') return false;
  const manifest = manifestFor(target);
  if (!manifest) return false;
  if (manifest.capabilities?.spend === true) return false;
  if (manifest.capabilities?.leadInput === false) return false;
  return true;
}

function hasInheritedPermissionHold(thread, target) {
  return Boolean(isEnrollableLead(thread, target)
    && target.permission_open && target.needs_open
    && !target._prompt_guard && !target._legacy_prompt_guard
    && !(target.needs_card && target._legacy_untracked_prompt_card === target.needs_card));
}

function trackPermissionStopRequests(thread, stopping) {
  let changed = false;
  for (const session of thread.sessions || []) {
    const requested = stopping && session.live && hasInheritedPermissionHold(thread, session);
    if (requested) {
      session._permission_stop_requested = true;
      changed = true;
    } else if (session._permission_stop_requested) {
      delete session._permission_stop_requested;
      changed = true;
    }
  }
  return changed;
}

function isPermanentNoEffect(receipt) {
  return Boolean(
    receipt
    && (receipt.permanent_refusal === true
      || (receipt.disposition === 'no_effect' && receipt.permanent === true)),
  );
}

function nativeSending(session, entry) {
  const rec = entry?._lead_input;
  return session?.transport === 'native' && session.live && entry?.source === 'user'
    && !!entry.submit_id && rec?.id === entry.submit_id && rec.session === session.name
    && !!session.session_instance && rec.session_instance === session.session_instance
    && rec.entry_id === entry.id && !isPermanentNoEffect(rec)
    && ['possible_dispatch', 'pending', 'queued', 'mid_turn_unrecorded'].includes(rec.state);
}

function hasUnresolvedEntryReceipt(entry) {
  if (!entry || !entry.submit_id) return false;
  if (entry.source === 'consultation') return false;
  if (isPermanentNoEffect(entry._lead_input)) return false;
  if (entry._lead_input?.state === 'unsent') return false;
  return true;
}

function isNativeMidTurn(target, entry) {
  return target.transport === 'native' && entry._lead_input?.intent === 'send_now' && Boolean(entry._lead_input.turn_id);
}

function joinsOriginalTurn(target, entry, turnId) {
  return isNativeMidTurn(target, entry) && entry._lead_input.report === true && entry._lead_input.turn_id === turnId;
}

function canRepeatMidTurn(entry, thread, target, turnId) {
  const rec = entry._lead_input;
  return isNativeMidTurn(target, entry) && rec.state === 'mid_turn_unrecorded' && !rec.quiet_withdrawn
    && rec.turn_id === turnId && rec.machine === thread.machine && rec.session === target.name
    && rec.session_instance === target.session_instance && rec.pane_generation === target.pane_generation
    && rec.account === target.account && rec.id === entry.submit_id;
}

function reserveReport(thread, target, entry, { midTurn }) {
  entry.id ||= crypto.randomUUID();
  entry._lead_input.entry_id = entry.id;
  if (!midTurn) return;
  entry.submit_id ||= crypto.randomUUID();
  Object.assign(entry._lead_input, { id: entry.submit_id, report: true });
  target.queue.unshift(...target.queue.splice(target.queue.indexOf(entry), 1));
  (thread.queues ||= {})[target.name] = target.queue;
}

function shouldPreserveOnEndedLead(entry, session = null) {
  if (!hasUnresolvedEntryReceipt(entry)) return false;
  // private-secrets.enqueueNotice pre-assigns submit_id on queued notices before any dispatch;
  // without dispatch state (_lead_input / active_submit_id) it is still unsent and migrates.
  if (entry.private_secret_notice === true && !entry._lead_input && session?.active_submit_id !== entry.submit_id) {
    return false;
  }
  return true;
}

function sessionQueue(thread, session) {
  if (Array.isArray(session?.queue) && session.queue.length) return session.queue;
  const fromMap = thread?.queues?.[session?.name];
  return Array.isArray(fromMap) ? fromMap : (session?.queue || []);
}

function hasUnresolvedSessionReceipt(thread, session) {
  if (!session || session.role !== 'lead') return false;
  if (session.pending_submit_reconcile || session.active_submit_id) return true;
  return sessionQueue(thread, session).some(hasUnresolvedEntryReceipt);
}

function hasUnresolvedEnrolledReceipt(thread, session) {
  if (!session || session.role !== 'lead') return false;
  return sessionQueue(thread, session).some(
    (entry) => hasUnresolvedEntryReceipt(entry) && entry._lead_input?.protocol === 'enrolled',
  );
}

// A confirmed stop settles the accepted legacy hold and proven unsent attempts.
// Ambiguous reservations and enrolled turns retain their own reconciliation.
function retireStoppedLegacyHold(session, thread) {
  if (session?.role !== 'lead' || session.live !== false || !session.ended_at
      || !['stopped', 'ended'].includes(session.status)) return false;
  let changed = false;
  if (session.legacy_completion_hold) {
    delete session.legacy_completion_hold;
    changed = true;
  }
  for (const entry of sessionQueue(thread, session)) {
    if (entry?._lead_input?.protocol !== 'legacy' || entry._lead_input.state !== 'no_effect') continue;
    clearEntryReservation(entry, { preservePriority: true });
    changed = true;
  }
  return changed;
}

function hasUnsettledCompletionHold(thread, session) {
  if (!session || session.role !== 'lead') return false;
  if (session.active_completion_hold || session.legacy_completion_hold) return true;
  return Boolean(session.active_turns && Object.keys(session.active_turns).length > 0);
}

// Once the exact gated pane is terminally retired, its context-only input
// cannot produce work. Ordinary receipts and their completion holds stay pinned.
function retireInitialization(thread, lead) {
  const id = lead.init_gate.submit_id;
  lead.queue = sessionQueue(thread, lead).filter(entry => entry.source !== 'initialize' || entry.id !== id);
  (thread.queues ||= {})[lead.name] = lead.queue;
  clearCompletionHold(lead, { submitId: id, turnId: lead.init_gate.turn_id });
  if (lead.active_submit_id === id) delete lead.active_submit_id;
}

function hasUnresolvedDelivery(thread) {
  if (!thread) return false;
  if (thread._archive_input_hold) return true;
  return (thread.sessions || []).some(
    (s) => hasUnresolvedSessionReceipt(thread, s) || hasUnsettledCompletionHold(thread, s),
  );
}

function hasUnresolvedOtherLead(thread, currentLeadName) {
  if (!thread) return false;
  return (thread.sessions || []).some(
    (s) => s.role === 'lead'
      && s.name !== currentLeadName
      && (hasInheritedPermissionHold(thread, s) || hasUnresolvedSessionReceipt(thread, s) || hasUnsettledCompletionHold(thread, s)),
  );
}

function hasBufferedDraft(session) {
  if (!session) return false;
  return (session.queue || []).some(
    (entry) => entry?.submit_id && entry._lead_input?.state === 'buffered',
  );
}

function hasUnresolvedInputForSwitch(thread, session) {
  if (!session || session.role !== 'lead') return false;
  if (hasInheritedPermissionHold(thread, session)) return true;
  if (hasUnresolvedSessionReceipt(thread, session)) return true;
  if (hasUnsettledCompletionHold(thread, session)) return true;
  if (hasBufferedDraft(session)) return true;
  return false;
}

// Guard helper for Archive (wired by T6).
function archiveBlockReason(thread) {
  if (!thread) return null;
  if (thread._peer_outbox?.length) return 'A cross-thread message is still settling. Wait for delivery to settle.';
  if (thread._archive_input_hold) {
    return 'An archive cleanup is already in progress. Wait for it to finish before archiving again.';
  }
  for (const s of thread.sessions || []) {
    if (s.role !== 'lead') continue;
    if (hasUnresolvedSessionReceipt(thread, s) || hasBufferedDraft(s)) {
      return 'A queued lead message is still settling. Wait for delivery to settle before archiving.';
    }
    if (hasUnsettledCompletionHold(thread, s)) {
      return 'The lead turn completion is still settling. Wait for it to finish before archiving.';
    }
  }
  return null;
}

function hasArchiveReceiptsToRefresh(thread) {
  return (thread.sessions || []).some(session => {
    if (session.role !== 'lead') return false;
    if (sessionQueue(thread, session).some(entry =>
      entry.submit_id && entry._lead_input?.protocol === 'enrolled' && entry._lead_input.state === 'queued'
    )) return true;
    const holds = [session.active_completion_hold, ...Object.values(session.active_turns || {})];
    return holds.some(hold =>
      Number.isInteger(thread._receipt_transcript_records?.[hold?.submit_id]?.inline_request_offset)
    );
  });
}

async function beginArchiveInputHold(hub, thread) {
  if (!thread) return null;
  const reason = archiveBlockReason(thread);
  if (reason) throw appError(409, reason);
  const holdId = crypto.randomUUID();
  thread._archive_input_hold = {
    id: holdId,
    at: new Date().toISOString(),
  };
  await hub.save(thread);
  return holdId;
}

async function clearArchiveInputHold(hub, thread, holdId = null) {
  if (!thread?._archive_input_hold) return false;
  if (holdId && thread._archive_input_hold.id !== holdId) return false;
  delete thread._archive_input_hold;
  await hub.save(thread);
  return true;
}

// Guard helper for Handoff (wired by T6).
function handoffBlockReason(thread) {
  if (!thread) return null;
  if (thread._peer_outbox?.length) return 'A cross-thread message is still settling. Wait for delivery to settle.';
  if (thread._archive_input_hold) return 'The lead is busy';
  for (const s of thread.sessions || []) {
    if (s.role !== 'lead') continue;
    if (hasUnresolvedSessionReceipt(thread, s) || hasBufferedDraft(s)) {
      return 'A queued lead message is still settling';
    }
    if (hasUnsettledCompletionHold(thread, s)) {
      return 'The lead turn completion is still settling';
    }
  }
  if (Array.isArray(thread._deferred_completions) && thread._deferred_completions.length > 0) {
    return 'The lead turn completion is still settling';
  }
  return null;
}

// Guard helpers for browser terminal keys route (wired by T6).
function hasPendingEnrollment(target) {
  return Boolean(target?._lead_input_enrollment?.state === 'pending');
}

function canSendBrowserKey(thread, sessionName, keyInfo = {}) {
  if (thread?._archive_input_hold) {
    return { ok: false, status: 409, error: 'Archive is in progress; terminal input is paused.' };
  }
  const target = (thread?.sessions || []).find((s) => s.name === sessionName);
  if (!target) return { ok: true };
  if (require('./succession.js').gateClosed(target) || (target.restart_hold && require('./succession.js').gatedPending(thread))) {
    return { ok: false, status: 409, error: 'Lead initialization is still gated.' };
  }
  if (target.succession_candidate || target.superseded_at || target.succession_failed) {
    return { ok: false, status: 409, error: 'This session cannot receive terminal input during lead succession.' };
  }
  if (target.role !== 'lead' || !isEnrollableLead(thread, target)) {
    return { ok: true, legacy: true };
  }
  if (hasPendingEnrollment(target)) {
    return { ok: false, status: 409, error: 'Lead enrollment is pending; retry after enrollment settles.', pending_enrollment: true };
  }
  const keys = typeof keyInfo === 'string' ? keyInfo : String(keyInfo.keys || '');
  const isSubmit = keys === 'Enter' || keys === 'C-m' || keys === 'Tab';
  const isEdit = ['BSpace', 'Backspace', 'C-u', 'C-k', 'C-w'].includes(keys);
  if ((isSubmit || isEdit) && hasBufferedDraft(target)) {
    return {
      ok: false,
      status: 409,
      error: 'A queued message owns the composer draft; wait for delivery to settle before editing.',
      owned_draft: true,
    };
  }
  return { ok: true, enrolled: target._lead_input_enrollment?.state === 'committed' };
}

// Guard helpers for private consultations (wired by T6).
function canDispatchConsultation(thread, sessionName) {
  if (thread?._archive_input_hold) {
    return { ok: false, reason: 'archive_in_progress' };
  }
  const target = (thread?.sessions || []).find((s) => s.name === sessionName);
  if (!target) return { ok: false, reason: 'session_not_found' };
  if (target.init_gate && target.init_gate.state !== 'open') return { ok: false, reason: 'lead_initializing' };
  if (hasUnresolvedSessionReceipt(thread, target) || hasBufferedDraft(target)) {
    return { ok: false, reason: 'unresolved_lead_input' };
  }
  if (hasUnsettledCompletionHold(thread, target)) {
    return { ok: false, reason: 'unsettled_completion' };
  }
  return { ok: true };
}

function consultationSubmitRoute(thread, target, payload = {}) {
  const encoded = encodeURIComponent(target.name);
  if (isEnrollableLead(thread, target) && target._lead_input_enrollment?.state === 'committed') {
    return {
      path: `/v1/lead-input/${encoded}/consultation`,
      body: {
        ...payload,
        pane_generation: target.pane_generation ?? null,
        session_instance: target.session_instance ?? null,
        account: target.account ?? null,
      },
      enrolled: true,
    };
  }
  return {
    path: `/v1/sessions/${encoded}/submit`,
    body: payload,
    enrolled: false,
  };
}

function isUnsupportedStatus(error) {
  if (!error) return false;
  if (error.status === 501) {
    const msg = String(error.message || '').toLowerCase();
    return !msg || msg.includes('unsupported');
  }
  if (error.status === 404) {
    const msg = String(error.message || '').toLowerCase();
    return !msg || msg === 'not found';
  }
  return false;
}

async function fetchAdmissionStatus(hub, thread, target) {
  const encoded = encodeURIComponent(target.name);
  return hub.call(thread.machine, `/v1/lead-input/${encoded}`, 'GET', undefined, 5000);
}

function hasIdentityDisagreement(target, status) {
  if (!target || !status || typeof status !== 'object') return false;
  if (target.session_instance != null && status.session_instance != null && status.session_instance !== target.session_instance) {
    return true;
  }
  if (target.pane_generation != null && status.pane_generation != null && status.pane_generation !== target.pane_generation) {
    return true;
  }
  if (target.account != null && !target.switching && status.account != null && status.account !== target.account) {
    return true;
  }
  return false;
}

function syncAdmissionMetadata(target, status) {
  if (!target || !status || typeof status !== 'object') return false;
  if (hasIdentityDisagreement(target, status)) return false;
  if (target.pane_generation == null && status.pane_generation != null) target.pane_generation = status.pane_generation;
  if (target.session_instance == null && status.session_instance != null) target.session_instance = status.session_instance;
  if (target.account == null && !target.switching && status.account != null) target.account = status.account;
  return true;
}

function enrollmentMatchesPending(existing, status) {
  if (!existing || !status) return true;
  if (existing.id && status.enrollment_id && status.enrollment_id !== existing.id) return false;
  if (existing.session_instance != null && status.session_instance != null && status.session_instance !== existing.session_instance) return false;
  if (existing.pane_generation != null && status.pane_generation != null && status.pane_generation !== existing.pane_generation) return false;
  if (existing.account != null && status.account != null && status.account !== existing.account) return false;
  return true;
}

function replayPendingEnrollmentEvents(hub, thread, target, enrollment) {
  const pendingEvents = Array.isArray(enrollment?.pending_events) ? enrollment.pending_events : [];
  if (!pendingEvents.length) return;
  delete enrollment.pending_events;
  for (const ev of pendingEvents) {
    applyPromptEvent(hub, thread, target, ev);
  }
}

async function ensureEnrollment(hub, thread, target, { isCompacting = () => false, admission } = {}) {
  if (!isEnrollableLead(thread, target)) {
    return { mode: 'legacy', reason: 'excluded' };
  }
  const existing = target._lead_input_enrollment;
  if (existing?.state === 'committed') {
    return { mode: 'enrolled', enrollment: existing };
  }
  const hasPendingReservation = Boolean(existing?.state === 'pending');
  const hasEnrolledPinnedOp = hasUnresolvedEnrolledReceipt(thread, target);

  let status;
  try {
    if (admission?.error) throw admission.error;
    status = admission ? admission.value : await fetchAdmissionStatus(hub, thread, target);
  } catch (error) {
    if (!hasPendingReservation && !hasEnrolledPinnedOp && isUnsupportedStatus(error)) {
      if (existing?.state !== 'unsupported') {
        target._lead_input_enrollment = {
          id: existing?.id || crypto.randomUUID(),
          session: target.name,
          state: 'unsupported',
          at: new Date().toISOString(),
        };
        await hub.save(thread);
      }
      return { mode: 'legacy', reason: 'unsupported' };
    }
    return { mode: 'pending', reason: error.message || 'machine unreachable' };
  }

  if (!status || typeof status !== 'object' || status.protocol !== 1) {
    return { mode: 'pending', reason: 'unversioned or malformed admission status' };
  }
  if (hasIdentityDisagreement(target, status) || (existing?.state === 'pending' && !enrollmentMatchesPending(existing, status))) {
    return { mode: 'deferred', reason: 'identity_disagreement', status };
  }
  syncAdmissionMetadata(target, status);
  if (status.enrolled === true) {
    target._lead_input_enrollment = {
      ...(existing || {}),
      id: existing?.id || status.enrollment_id || crypto.randomUUID(),
      session: target.name,
      pane_generation: existing?.pane_generation ?? status.pane_generation ?? target.pane_generation ?? null,
      session_instance: existing?.session_instance ?? status.session_instance ?? target.session_instance ?? null,
      account: existing?.account ?? status.account ?? target.account ?? null,
      protocol: 1,
      state: 'committed',
      committed_at: new Date().toISOString(),
    };
    delete target._legacy_prompt_clear_acked;
    delete target._legacy_prompt_guard;
    replayPendingEnrollmentEvents(hub, thread, target, target._lead_input_enrollment);
    await hub.save(thread);
    return { mode: 'enrolled', enrollment: target._lead_input_enrollment, status };
  }

  // Pane must be ready and free of pre-upgrade prompts, unresolved input, or active compaction.
  if (!target.live || !target.ready || target.permission_open || target.needs_open || isCompacting(target)) {
    return { mode: 'deferred', reason: 'pane not at clean enrollment boundary', status };
  }
  if (hasUnresolvedSessionReceipt(thread, target) && !hasPendingReservation) {
    return { mode: 'deferred', reason: 'unresolved legacy input', status };
  }

  const enrollId = existing?.id || crypto.randomUUID();
  target._lead_input_enrollment = {
    ...(existing || {}),
    id: enrollId,
    session: target.name,
    pane_generation: existing?.pane_generation ?? status.pane_generation ?? target.pane_generation ?? null,
    session_instance: existing?.session_instance ?? status.session_instance ?? target.session_instance ?? null,
    account: existing?.account ?? status.account ?? target.account ?? null,
    protocol: 1,
    state: 'pending',
    created_at: existing?.created_at || new Date().toISOString(),
  };
  await hub.save(thread);

  try {
    const res = await hub.call(
      thread.machine,
      `/v1/lead-input/${encodeURIComponent(target.name)}/enroll`,
      'POST',
      {
        enrollment_id: enrollId,
        pane_generation: target._lead_input_enrollment.pane_generation,
        session_instance: target._lead_input_enrollment.session_instance,
        ...(target._legacy_prompt_clear_acked === true ? { legacy_prompt_acked: true } : {}),
      },
      5000,
    );
    if (hasIdentityDisagreement(target, res) || (res?.enrollment_id && res.enrollment_id !== enrollId)) {
      return { mode: 'deferred', reason: 'identity_disagreement', status: res };
    }
    syncAdmissionMetadata(target, res);
    if (res?.enrolled === true) {
      target._lead_input_enrollment = {
        ...target._lead_input_enrollment,
        pane_generation: target._lead_input_enrollment.pane_generation ?? res.pane_generation ?? null,
        session_instance: target._lead_input_enrollment.session_instance ?? res.session_instance ?? null,
        state: 'committed',
        committed_at: new Date().toISOString(),
      };
      delete target._legacy_prompt_clear_acked;
      replayPendingEnrollmentEvents(hub, thread, target, target._lead_input_enrollment);
      await hub.save(thread);
      return { mode: 'enrolled', enrollment: target._lead_input_enrollment, status: res };
    }
    return { mode: 'deferred', reason: res?.reason || 'enrollment pending' };
  } catch (error) {
    if (!hasPendingReservation && !hasEnrolledPinnedOp && isUnsupportedStatus(error)) {
      target._lead_input_enrollment = {
        id: enrollId,
        session: target.name,
        state: 'unsupported',
        at: new Date().toISOString(),
      };
      await hub.save(thread);
      return { mode: 'legacy', reason: 'unsupported' };
    }
    if (error.status === 409) {
      return { mode: 'deferred', reason: error.message || 'enrollment boundary busy' };
    }
    return { mode: 'pending', reason: error.message || 'enrollment result uncertain' };
  }
}

async function reconcilePendingEnrollment(hub, thread, target) {
  if (!target || target._lead_input_enrollment?.state !== 'pending') {
    return { mode: target?._lead_input_enrollment?.state === 'committed' ? 'enrolled' : 'none' };
  }
  const existing = target._lead_input_enrollment;
  let status;
  try {
    status = await fetchAdmissionStatus(hub, thread, target);
  } catch (error) {
    return { mode: 'pending', reason: error.message || 'machine unreachable' };
  }
  if (!status || status.protocol !== 1) return { mode: 'pending', reason: 'unversioned' };
  if (hasIdentityDisagreement(target, status) || !enrollmentMatchesPending(existing, status)) {
    return { mode: 'ambiguous', reason: 'identity_disagreement', status };
  }
  syncAdmissionMetadata(target, status);
  if (status.enrolled === true) {
    target._lead_input_enrollment = {
      ...existing,
      state: 'committed',
      committed_at: new Date().toISOString(),
    };
    delete target._legacy_prompt_clear_acked;
    delete target._legacy_prompt_guard;
    replayPendingEnrollmentEvents(hub, thread, target, target._lead_input_enrollment);
    await hub.save(thread);
    return { mode: 'enrolled', enrollment: target._lead_input_enrollment, status };
  }
  return { mode: 'deferred', status };
}

function hasRecordedSent(thread, target, submitId) {
  if (!submitId) return false;
  if (Array.isArray(target?.reconciled_submit_ids) && target.reconciled_submit_ids.includes(submitId)) {
    return true;
  }
  if ((thread?.sent || []).some((s) => s.submit_id === submitId)) {
    return true;
  }
  return false;
}

async function hasRecordedSentWithSpill(hub, thread, target, submitId) {
  if (hasRecordedSent(thread, target, submitId)) return true;
  if (!submitId || !thread?.sent_spilled || typeof hub?.state?.readSent !== 'function') return false;
  const spilled = await hub.state.readSent(thread.id).catch(() => []);
  return spilled.some((s) => s.submit_id === submitId);
}

function recordTranscriptCoordinate(thread, submitId, transcriptRecord) {
  if (!thread || !submitId || !transcriptRecord) return;
  thread._receipt_transcript_records ||= {};
  thread._receipt_transcript_records[submitId] = transcriptRecord;
  const inSent = (thread.sent || []).find((s) => s.submit_id === submitId);
  if (inSent) inSent.transcript_record = transcriptRecord;
}

async function settleAcceptedEntry(hub, thread, target, entry, {
  submitted,
  deliveredStyleVersion,
  turnId = null,
  turnState = null,
  completionApplied = false,
  followEndAccepted = false,
  completionReason = null,
  transcriptRecord = null,
  isRestartContext = false,
  at = new Date().toISOString(),
} = {}) {
  const submitId = entry.submit_id;
  const joined = joinsOriginalTurn(target, entry, turnId);
  if (!joined && target.role === 'lead' && entry.source && entry.source !== 'consultation') {
    target._last_turn_source = entry.source;
  }
  if (!joined) {
    if (['user', 'card'].includes(entry.source)) require('./project-follow-delivery.js').clearTurnAuthority(target);
    else require('./project-follow-delivery.js').markPlacingTurn(target, entry);
  }
  if (entry.source === 'initialize' && submitId === target.init_gate?.submit_id && turnId != null) {
    target.init_gate.turn_id = turnId;
  }
  const idx = (target.queue || []).findIndex((q) => q === entry || (entry.id && q.id === entry.id));
  if (idx >= 0) target.queue.splice(idx, 1);
  thread.queues ||= {};
  thread.queues[target.name] = target.queue;

  if (transcriptRecord && submitId) {
    recordTranscriptCoordinate(thread, submitId, transcriptRecord);
  }

  const alreadySent = await hasRecordedSentWithSpill(hub, thread, target, submitId);
  if (!alreadySent && entry.quiet === 'starter') {
    const child = thread.sessions.find(session => session.name === entry.about);
    if (child) child.quiet_starter_at = at;
  }
  if (submitId) {
    target.reconciled_submit_ids ||= [];
    if (!target.reconciled_submit_ids.includes(submitId)) {
      target.reconciled_submit_ids = [...target.reconciled_submit_ids, submitId];
    }
  }

  const styleVer = deliveredStyleVersion !== undefined
    ? deliveredStyleVersion
    : (entry._lead_input?.style_version ?? undefined);

  const helperRecovery = require('./helper-recovery.js');
  helperRecovery.accepted(thread, target, entry, at);
  if (!alreadySent && !helperRecovery.privateEntry(entry) && !entry.private_comparison_report && entry.source !== 'consultation') {
    thread.sent ||= [];
    const payloadText = submitted ?? entry._lead_input?.text ?? entry.text;
    const visibleText = stripStyleTrailer(payloadText);
    const account = target.account ?? entry._lead_input?.account ?? null;
    const binding = {
      ...(target.transport === 'native' && turnId && connectors.manifest(target.cli) && connectors.hub(target.cli).nativeEcho === 'turn' ? { native_turn_id: turnId } : {}),
      ...(target.pane_generation != null ? { pane_generation: target.pane_generation } : {}),
      ...(target.session_instance != null ? { session_instance: target.session_instance } : {}),
      ...(target.cli_session_id ? { cli_session_id: target.cli_session_id } : {}),
      ...(target.codex_thread_id ? { codex_thread_id: target.codex_thread_id } : {}),
      ...(target.agy_conversation_id ? { agy_conversation_id: target.agy_conversation_id } : {}),
    };
    require('./peer-log.js').received(thread, entry, at);
    thread.sent.push({
      to: target.name,
      text: payloadText,
      visible_text: visibleText || entry.text,
      source: entry.source,
      at,
      ...(entry.id ? { queue_id: entry.id } : {}),
      ...(submitId ? { submit_id: submitId } : {}),
      ...(account ? { account } : {}),
      ...(styleVer != null ? { style_version: styleVer } : {}),
      ...(transcriptRecord ? { transcript_record: transcriptRecord } : {}),
      ...(Object.keys(binding).length ? { receipt_binding: binding } : {}),
      ...(entry.private_secret_notice ? { private_secret_notice: true } : {}),
      ...require('./project-lead-attachments.js').sentMetadata(entry),
    });
    const trimmed = thread.sent.splice(0, Math.max(0, thread.sent.length - 500));
    if (trimmed.length) {
      thread.sent_spilled = true;
      await hub.appendSent(thread, trimmed);
    }
  }

  if (styleVer != null && (target.style_version ?? 0) < styleVer) {
    target.style_version = styleVer;
  }

  delete target.delivery_error;

  if (joined) return !alreadySent;

  if (!alreadySent) {
    const followThrough = require('./follow-through.js');
    followThrough.delivered(hub, thread, target, entry, null, {
      midTurn: entry._lead_input?.follow_mid_turn === true,
      show: entry._lead_input?.follow_show || 'chat',
    });
    const record = entry.follow_id && followThrough.find(thread, entry.follow_id);
    if (entry._lead_input?.protocol === 'enrolled' && transcriptRecord
        && record && record.lead === target.name && record.submit_id === submitId) {
      followThrough.confirm(hub, thread, record, 'receipt');
    }
    if (turnState === 'ended' && followEndAccepted) {
      if (completionReason) followThrough.interrupt(thread, target, completionReason);
      else followThrough.boundary(hub, thread, target);
    }
  }

  const isEnded = turnState === 'ended';
  const resolvedTurnId = turnId || entry._lead_input?.turn_id || null;
  // The original submission still owns completion of a turn that took inline input.
  const existingTurnHold = resolvedTurnId && (target.active_turns?.[resolvedTurnId] ||
    (target.active_completion_hold?.turn_id === resolvedTurnId && target.active_completion_hold));
  const keepExistingTurnHold = existingTurnHold && !entry._lead_input?.report
    && (Number.isInteger(transcriptRecord?.inline_request_offset) || (target.transport === 'native' && entry._lead_input?.intent === 'send_now'));
  if (!keepExistingTurnHold && (!isEnded || !completionApplied)) {
    const holdRecord = {
      submit_id: submitId || null,
      turn_id: resolvedTurnId,
      session: target.name,
      pane_generation: target.pane_generation ?? entry._lead_input?.pane_generation ?? null,
      session_instance: target.session_instance ?? entry._lead_input?.session_instance ?? null,
      ended_awaiting_completion: isEnded,
      ...((isRestartContext || entry.restart_context === true) ? { is_restart_context: true } : {}),
      at,
    };
    const turnKey = resolvedTurnId || submitId || `anon-${at}`;
    target.active_turns ||= {};
    target.active_turns[turnKey] = holdRecord;
    target.active_completion_hold = holdRecord;
    if (!isEnded) {
      target.turn_ended = false;
      target.turn_started_at ||= at;
    }
  } else if (!keepExistingTurnHold) {
    clearCompletionHold(target, { turnId: resolvedTurnId, submitId });
  }

  if (!alreadySent) require('./sessions.js').noteVisibility(target, entry._lead_input?.dispatched_at || at);
  return !alreadySent;
}

function clearCompletionHold(target, { turnId = null, submitId = null } = {}) {
  let cleared = false;
  if (target?.active_turns && typeof target.active_turns === 'object') {
    for (const [k, rec] of Object.entries(target.active_turns)) {
      if (rec.kind === 'follow_update' && rec.submit_id && submitId !== rec.submit_id) continue;
      const idMatch = !submitId || !rec.submit_id || rec.submit_id === submitId;
      const turnMatch = !turnId || !rec.turn_id || rec.turn_id === turnId;
      if (idMatch && turnMatch) {
        delete target.active_turns[k];
        cleared = true;
      }
    }
    if (Object.keys(target.active_turns).length === 0) {
      delete target.active_turns;
    }
  }
  const hold = target?.active_completion_hold;
  if (hold) {
    const blockedFollowClear = hold.kind === 'follow_update' && hold.submit_id && submitId !== hold.submit_id;
    const idMatch = !submitId || !hold.submit_id || hold.submit_id === submitId;
    const turnMatch = !turnId || !hold.turn_id || hold.turn_id === turnId;
    if (!blockedFollowClear && idMatch && turnMatch) {
      const remaining = target.active_turns ? Object.values(target.active_turns) : [];
      if (remaining.length) {
        target.active_completion_hold = remaining[remaining.length - 1];
      } else {
        delete target.active_completion_hold;
      }
      cleared = true;
    }
  }
  return cleared;
}

function matchesTrackedTurn(target, payload) {
  if (!target || !payload) return false;
  const turnId = payload.receipt_turn_id || payload.turn_id || null;
  const subId = payload.submission?.id || null;
  if (!turnId && !subId) return false;
  const hold = target.active_completion_hold;
  if (hold && ((turnId && hold.turn_id === turnId) || (subId && hold.submit_id === subId))) return true;
  if (target.active_turns) {
    return Object.values(target.active_turns).some(
      (rec) => (turnId && rec.turn_id === turnId) || (subId && rec.submit_id === subId),
    );
  }
  return false;
}

function eventObservedAt(payload) {
  return payload?.observed_at || payload?.limit_observed_at || payload?.reading?.at || null;
}

function matchesNewerLimit(target, payload, readings = null) {
  const observedAt = eventObservedAt(payload);
  if (!observedAt) return false;
  const obsMs = Date.parse(observedAt);
  if (!Number.isFinite(obsMs)) return false;
  if (target?.limit_observed_at) {
    const currentMs = Date.parse(target.limit_observed_at);
    if (Number.isFinite(currentMs) && obsMs < currentMs) return true;
  }
  const acct = payload?.reading?.account || target?.account;
  if (acct && readings?.[acct]?.at) {
    const acctMs = Date.parse(readings[acct].at);
    if (Number.isFinite(acctMs) && obsMs < acctMs) return true;
  }
  return false;
}

function deferCompletionEvent(thread, payload, receivedAt) {
  thread._deferred_completions ||= [];
  if (payload?.delivery_id && thread._deferred_completions.some((d) => d.payload?.delivery_id === payload.delivery_id)) {
    return false;
  }
  thread._deferred_completions.push({ payload, received_at: receivedAt });
  return true;
}

async function queryReceipt(hub, thread, target, submitId) {
  const encodedName = encodeURIComponent(target.name);
  const encodedId = encodeURIComponent(submitId);
  return hub.call(thread.machine, `/v1/lead-input/${encodedName}/receipts/${encodedId}`, 'GET', undefined, 5000);
}

async function finalizeReceipt(hub, thread, target, submitId, meta = {}) {
  const encodedName = encodeURIComponent(target.name);
  const encodedId = encodeURIComponent(submitId);
  return hub.call(
    thread.machine,
    `/v1/lead-input/${encodedName}/receipts/${encodedId}/finalize`,
    'POST',
    {
      pane_generation: meta.pane_generation ?? target.pane_generation ?? null,
      session_instance: meta.session_instance ?? target.session_instance ?? null,
    },
    5000,
  );
}

function clearEntryReservation(entry, { preservePriority = false } = {}) {
  if (!entry) return;
  delete entry.submit_id;
  delete entry._lead_input;
  delete entry._managed_retry;
  delete entry._file_delivery;
  if (!preservePriority) {
    delete entry.send_now_priority;
    delete entry.send_now_at;
    delete entry._send_now_boundary;
  }
}

function discardWithdrawnQuietNotice(thread, target, entry) {
  const queue = sessionQueue(thread, target);
  const index = queue.indexOf(entry);
  if (index >= 0) queue.splice(index, 1);
  target.queue = queue;
  (thread.queues ||= {})[target.name] = queue;
}

// A live no-row observation permits normal dispatch to repeat the exact reservation.
// Refusals and proof of a closed turn release it. An uncertain journal row cannot be resent.
function applyNativeUnacceptedReceipt(thread, target, entry, receipt, { error = null, retired = false } = {}) {
  if (target.transport !== 'native') return null;
  const rec = entry._lead_input;
  const disp = receipt?.disposition;
  const refused = disp === 'no_effect' || disp === 'unsent';
  if (!isNativeMidTurn(target, entry)) {
    if (!refused || !rec?.quiet_withdrawn) return null;
    clearEntryReservation(entry);
    discardWithdrawnQuietNotice(thread, target, entry);
    return { changed: true };
  }
  const unrecorded = disp === 'pending' && receipt.recorded === false
    && receipt.id === rec.id && receipt.session_instance === rec.session_instance
    && receipt.pane_generation === rec.pane_generation && receipt.account === rec.account
    && (receipt.current_turn_id === null || typeof receipt.current_turn_id === 'string');
  const sameLaunch = !retired && target.live && !target.restart_hold && rec.machine === thread.machine
    && rec.session === target.name && rec.session_instance === target.session_instance
    && rec.pane_generation === target.pane_generation && rec.account === target.account
    && (target.role !== 'lead' || currentLiveLead(thread)?.name === target.name);
  const oldState = rec.state;
  const oldError = target.delivery_error;
  if (rec.report && disp === 'pending' && receipt.uncertain === true && receipt.turn_state === 'ended') {
    clearEntryReservation(entry);
    entry.id = crypto.randomUUID();
    entry.text = `You may already have seen this report.\n\n${entry.text}`;
  } else if (refused || (unrecorded && sameLaunch && receipt.current_turn_id !== rec.turn_id)
      || (error?.status === 409 && ['invalid steering target', 'receipt finalized unsent'].includes(error.message))) {
    clearEntryReservation(entry);
    if (rec.report && refused) entry.report_refused_turn = rec.turn_id;
    if (rec.quiet_withdrawn) discardWithdrawnQuietNotice(thread, target, entry);
  } else if (disp === 'pending') {
    rec.state = unrecorded && sameLaunch ? 'mid_turn_unrecorded' : 'pending';
  } else if (!error || !rec.report) {
    return null;
  }
  // A transport error leaves the report reserved for a receipt lookup.
  if (rec.report || (disp === 'pending' && sameLaunch)) delete target.delivery_error;
  return { changed: entry._lead_input !== rec || rec.state !== oldState || target.delivery_error !== oldError };
}

async function reconcileSessionReceipts(hub, thread, target, helpers = {}) {
  if (require('./typing-transfers.js').active(hub, thread.id, target?.name)) return { changed: false, unresolved: true };
  if (!target || (target.role !== 'lead' && target.transport !== 'native')) return { changed: false, unresolved: false };
  const helperRecovery = require('./helper-recovery.js');
  const queue = sessionQueue(thread, target);
  let changed = false;
  let unresolved = false;

  for (let i = 0; i < queue.length; i++) {
    const entry = queue[i];
    if (!entry.submit_id || entry.source === 'consultation') continue;
    if (entry.source === 'follow_update') {
      const res = await require('./project-follow-delivery.js').reconcileEntry(hub, thread, target, entry);
      if (res.changed) changed = true;
      if (queue[i] !== entry) i--;
      if (res.unresolved) {
        unresolved = true;
        break;
      }
      continue;
    }
    const rec = entry._lead_input;
    // The machine explicitly declined before writing. Keep this exact reservation for
    // the next queue wake instead of finalizing an absent receipt as unsent.
    if (rec?.state === 'no_effect' && rec.typing_refusal === true) {
      if (!target.live) { clearEntryReservation(entry, { preservePriority: Boolean(entry.send_now_priority) }); changed = true; }
      continue;
    }
    if (isPermanentNoEffect(rec)) {
      unresolved = true;
      break;
    }

    // Legacy-pinned operations reconcile only through legacy evidence.
    if (rec?.protocol === 'legacy') {
      if (helpers.reconcileLegacyEntry) {
        const res = await helpers.reconcileLegacyEntry(hub, thread, target, entry);
        if (res.changed) changed = true;
        if (queue[i] !== entry) i--;
        if (res.unresolved) {
          unresolved = true;
          break;
        }
        continue;
      }
      unresolved = true;
      break;
    }

    // Enrolled (or pending enrollment) operation.
    if (!rec && target._lead_input_enrollment?.state !== 'committed') {
      // Pre-enrollment legacy entry without _lead_input: let legacy path query original submission status.
      if (helpers.reconcileLegacyEntry) {
        const res = await helpers.reconcileLegacyEntry(hub, thread, target, entry);
        if (res.changed) changed = true;
        if (queue[i] !== entry) i--;
        if (res.unresolved) {
          unresolved = true;
          break;
        }
        continue;
      }
      unresolved = true;
      break;
    }

    const transfers = require('./typing-transfers.js');
    const admission = transfers.admittedAttempt(thread, target, entry);
    let lookup;
    try {
      lookup = admission ? await transfers.queryAttempt(hub, admission) : await queryReceipt(hub, thread, target, entry.submit_id);
    } catch (error) {
      if (error.status === 404 && error.message === 'not found') {
        // Endpoint unsupported on older machine; cannot finalize enrolled state without it.
        unresolved = true;
        break;
      }
      unresolved = true;
      break;
    }

    if ((admission && transfers.needsHold(admission, lookup))
        || (lookup?.terminal_transferred === true && lookup.id === entry.submit_id)) {
      if (transfers.hold(thread, target, entry)) { changed = true; i--; }
      continue;
    }
    if (helperRecovery.refusedReceipt(thread, target, entry, lookup)) {
      changed = true;
      i--;
      continue;
    }
    const midTurnOutcome = applyNativeUnacceptedReceipt(thread, target, entry, lookup, { retired: helpers.retired });
    if (midTurnOutcome) {
      changed ||= midTurnOutcome.changed;
      if (queue[i] !== entry) i--;
      if (entry._lead_input) { unresolved = true; break; }
      continue;
    }
    const disp = lookup?.disposition;
    const initializing = entry.source === 'initialize' && entry.submit_id === target.init_gate?.submit_id;
    if (disp === 'accepted') {
      const joined = joinsOriginalTurn(target, entry, lookup.turn_id);
      if (!joined) require('./quiet.js').idleStart(target, entry);
      if (lookup.transcript_record) {
        recordTranscriptCoordinate(thread, entry.submit_id, lookup.transcript_record);
      }
      let completionApplied = false;
      let followEndAccepted = false;
      let completionReason = null;
      if (lookup.completion && helpers.applyCompletion) {
        const applied = await helpers.applyCompletion(hub, thread, target, lookup.completion, lookup, initializing ? entry.submit_id : null, joined ? null : entry.id, joined ? null : entry.source || null);
        completionApplied = true;
        followEndAccepted = applied?.accepted_turn_end === true && applied?.recoverable_refusal !== true;
        completionReason = applied?.follow_end_reason || null;
      }
      await settleAcceptedEntry(hub, thread, target, entry, {
        submitted: rec?.text ?? entry.text,
        deliveredStyleVersion: rec?.style_version,
        turnId: lookup.turn_id || null,
        turnState: lookup.turn_state || null,
        completionApplied,
        followEndAccepted,
        completionReason,
        transcriptRecord: lookup.transcript_record || null,
      });
      changed = true;
      i--; // Entry was removed from queue.
      continue;
    }

    // While the initialization gate is pending, a pre-dispatch crash may leave
    // only the hub's reservation. Retry that same id without finalizing it.
    if (initializing && target.live && target.init_gate.state === 'pending'
        && (disp === 'absent' || (disp === 'no_effect' && lookup.permanent !== true))) {
      if (rec && rec.state !== 'no_effect') { rec.state = 'no_effect'; changed = true; }
      unresolved = true;
      break;
    }

    if (disp === 'absent' || (disp === 'no_effect' && lookup.permanent !== true) || (disp === 'buffered' && target.live === false)) {
      let finalized;
      try {
        finalized = await finalizeReceipt(hub, thread, target, entry.submit_id, rec || {});
      } catch {
        unresolved = true;
        break;
      }
      if (helperRecovery.refusedReceipt(thread, target, entry, finalized)) {
        changed = true;
        i--;
        continue;
      }
      const finalMidTurnOutcome = applyNativeUnacceptedReceipt(thread, target, entry, finalized, { retired: helpers.retired });
      if (finalMidTurnOutcome) {
        changed ||= finalMidTurnOutcome.changed;
        if (queue[i] !== entry) i--;
        if (entry._lead_input) { unresolved = true; break; }
        continue;
      }
      const finalDisp = finalized?.disposition;
      if (finalDisp === 'unsent') {
        if (initializing) require('./succession.js').recoverInitialization(target, 'initialization receipt was finalized unsent');
        clearEntryReservation(entry, { preservePriority: Boolean(entry.send_now_priority) });
        changed = true;
        continue;
      }
      if (finalDisp === 'no_effect' && finalized?.permanent === true) {
        entry._lead_input = {
          ...(rec || { id: entry.submit_id }),
          state: 'no_effect',
          permanent_refusal: true,
          reason: finalized.reason || lookup?.reason || 'refused',
        };
        target.delivery_error = { text: entry._lead_input.reason, at: new Date().toISOString() };
        changed = true;
        unresolved = true;
        break;
      }
      if (finalDisp === 'accepted') {
        const joined = joinsOriginalTurn(target, entry, finalized.turn_id);
        let completionApplied = false;
        let followEndAccepted = false;
        let completionReason = null;
        if (finalized.completion && helpers.applyCompletion) {
          const applied = await helpers.applyCompletion(hub, thread, target, finalized.completion, finalized, initializing ? entry.submit_id : null, joined ? null : entry.id, joined ? null : entry.source || null);
          completionApplied = true;
          followEndAccepted = applied?.accepted_turn_end === true && applied?.recoverable_refusal !== true;
          completionReason = applied?.follow_end_reason || null;
        }
        await settleAcceptedEntry(hub, thread, target, entry, {
          submitted: rec?.text ?? entry.text,
          deliveredStyleVersion: rec?.style_version,
          turnId: finalized.turn_id || null,
          turnState: finalized.turn_state || null,
          completionApplied,
          followEndAccepted,
          completionReason,
          transcriptRecord: finalized.transcript_record || null,
        });
        changed = true;
        i--;
        continue;
      }
      unresolved = true;
      break;
    }

    if (disp === 'no_effect' && lookup.permanent === true) {
      if (initializing) require('./succession.js').recoverInitialization(target, 'initialization input was refused');
      entry._lead_input = {
        ...(rec || { id: entry.submit_id }),
        state: 'no_effect',
        permanent_refusal: true,
        reason: lookup.reason || 'refused',
      };
      target.delivery_error = { text: entry._lead_input.reason, at: new Date().toISOString() };
      changed = true;
      unresolved = true;
      break;
    }

    if (disp === 'unsent') {
      if (initializing) require('./succession.js').recoverInitialization(target, 'initialization receipt was finalized unsent');
      clearEntryReservation(entry, { preservePriority: Boolean(entry.send_now_priority) });
      changed = true;
      continue;
    }

    if (disp === 'buffered') {
      if (rec) rec.state = 'buffered';
      else entry._lead_input = { id: entry.submit_id, state: 'buffered', text: entry.text };
      await surfaceBufferedReason(hub, thread, target, entry, lookup.reason);
      changed = true;
      // Buffered draft remains owned by this entry; deliver() will retry Enter-only when ready.
      unresolved = true;
      break;
    }

    if (disp === 'queued') {
      if (rec) rec.state = 'queued';
      else entry._lead_input = { id: entry.submit_id, state: 'queued', text: entry.text };
      changed = true;
      unresolved = true;
      break;
    }

    // 'pending' or unknown disposition
    if (initializing && disp === 'pending' && rec && rec.state !== 'pending') {
      rec.state = 'pending';
      changed = true;
    }
    unresolved = true;
    break;
  }

  for (const detached of [...(target._follow_update_detached || [])]) {
    if (!detached?.submit_id) continue;
    const res = await require('./project-follow-delivery.js').reconcileEntry(hub, thread, target, detached);
    if (res.changed) changed = true;
  }

  if (changed) {
    thread.queues ||= {};
    thread.queues[target.name] = target.queue;
  }
  return { changed, unresolved };
}

async function reconcileCompletionHold(hub, thread, target, helpers = {}) {
  const holds = [];
  if (target?.active_turns && typeof target.active_turns === 'object') {
    holds.push(...Object.values(target.active_turns));
  }
  if (target?.active_completion_hold && !holds.some((h) => h.submit_id && h.submit_id === target.active_completion_hold.submit_id)) {
    holds.push(target.active_completion_hold);
  }
  if (!holds.length) return false;
  let changed = false;
  for (const hold of holds) {
    if (hold.kind === 'follow_update') continue;
    if (!hold.submit_id) {
      if (target.live === false && target.turn_ended === true) {
        if (clearCompletionHold(target, { turnId: hold.turn_id || null, submitId: null })) changed = true;
      }
      continue;
    }
    let lookup;
    try {
      lookup = await queryReceipt(hub, thread, target, hold.submit_id);
    } catch {
      continue;
    }
    if (lookup?.transcript_record) {
      recordTranscriptCoordinate(thread, hold.submit_id, lookup.transcript_record);
    }
    if (lookup?.completion) {
      if (!helpers.applyCompletion) continue;
      await helpers.applyCompletion(hub, thread, target, lookup.completion, hold.submit_id === target.init_gate?.submit_id ? hold.submit_id : null);
      clearCompletionHold(target, { turnId: hold.turn_id || lookup.turn_id || null, submitId: hold.submit_id });
      changed = true;
      continue;
    }
    if (lookup?.no_completion_due === true || (target.live === false && lookup?.completion_due === false)) {
      if (clearCompletionHold(target, { turnId: hold.turn_id || lookup.turn_id || null, submitId: hold.submit_id })) changed = true;
    }
  }
  return changed;
}

function isTaggedPromptEvent(payload) {
  return Boolean(payload && typeof payload.prompt_id === 'string' && payload.prompt_id && Number.isInteger(payload.epoch));
}

function recordAppliedPromptDeliveryId(target, deliveryId) {
  if (!target || !deliveryId) return;
  target._applied_prompt_delivery_ids ||= [];
  if (!target._applied_prompt_delivery_ids.includes(deliveryId)) {
    target._applied_prompt_delivery_ids = [...target._applied_prompt_delivery_ids, deliveryId].slice(-200);
  }
}

function recordSupersededPromptDeliveryId(target, deliveryId) {
  if (!target || !deliveryId) return;
  target._superseded_prompt_delivery_ids ||= [];
  if (!target._superseded_prompt_delivery_ids.includes(deliveryId)) {
    target._superseded_prompt_delivery_ids = [...target._superseded_prompt_delivery_ids, deliveryId].slice(-200);
  }
}

function retireLegacyPromptId(target, legacyPromptId, deliveryId = null) {
  if (!target || !legacyPromptId) return;
  target._retired_legacy_prompt_ids ||= [];
  const existing = target._retired_legacy_prompt_ids.find((r) => r.legacy_prompt_id === legacyPromptId);
  if (existing) {
    if (deliveryId && !existing.delivery_id) existing.delivery_id = deliveryId;
    return;
  }
  target._retired_legacy_prompt_ids = [
    ...target._retired_legacy_prompt_ids,
    { legacy_prompt_id: legacyPromptId, ...(deliveryId ? { delivery_id: deliveryId } : {}) },
  ].slice(-100);
}

function retirePromptId(target, promptId) {
  if (!target || !promptId) return;
  target._retired_prompt_ids ||= [];
  if (!target._retired_prompt_ids.includes(promptId)) {
    target._retired_prompt_ids.push(promptId);
  }
}

function closePromptCard(thread, cardId) {
  if (!thread || !cardId) return;
  const card = (thread.cards || []).find((c) => c.id === cardId);
  if (card) card.answered = true;
}

function hasPositiveClosedLegacyPromptState(thread, target) {
  if (
    !target
    || target.permission_open !== false
    || target.needs_open !== false
    || target._legacy_prompt_guard
    || target._prompt_guard
    || typeof target.needs_card !== 'string'
    || !target.needs_card
  ) {
    return false;
  }
  const cards = thread.cards || [];
  const hasOpenPermissionCard = cards.some(
    (c) => c.kind === 'needs' && !c.answered && c.session === target.name && c.reason === 'permission_prompt',
  );
  if (hasOpenPermissionCard) return false;
  const card = cards.find((c) => c.id === target.needs_card);
  return Boolean(
    card
    && card.kind === 'needs'
    && card.reason === 'permission_prompt'
    && card.session === target.name
    && card.answered === true,
  );
}

function hasProvablyNewerScopedLegacyHold(target, legacyPromptId, payload) {
  const guard = target?._legacy_prompt_guard;
  if (!guard?.legacy_prompt_id || guard.legacy_prompt_id === legacyPromptId) {
    return false;
  }
  const observedMs = payload?.observed_at ? Date.parse(payload.observed_at) : NaN;
  const guardObservedMs = guard.observed_at ? Date.parse(guard.observed_at) : NaN;
  return Number.isFinite(observedMs) && Number.isFinite(guardObservedMs) && observedMs < guardObservedMs;
}

/**
 * Resolve a duplicate prompt event whose delivery_id is already in thread.delivered_ids.
 * Recovers legacy prompt-cleared acknowledgments applied by an older Hub that saved only
 * thread.delivered_ids, without clearing unrelated active prompts or migrating untagged prompts.
 */
function resolveDuplicatePromptEvent(thread, target, payload) {
  if (!target) {
    return { result: { ok: true, duplicate: true, applied: false }, changed: false };
  }
  const existingApplied = Boolean(
    payload?.delivery_id
    && Array.isArray(target._applied_prompt_delivery_ids)
    && target._applied_prompt_delivery_ids.includes(payload.delivery_id),
  );
  const existingSuperseded = Boolean(
    payload?.delivery_id
    && Array.isArray(target._superseded_prompt_delivery_ids)
    && target._superseded_prompt_delivery_ids.includes(payload.delivery_id),
  );
  if (existingApplied || existingSuperseded) {
    return {
      result: { ok: true, duplicate: true, applied: existingApplied, ...(existingSuperseded ? { superseded: true } : {}) },
      changed: false,
    };
  }

  const isPromptClear = payload?.type === 'prompt-cleared' || payload?.type === 'permission-cleared';
  const legacyPromptId = (typeof payload?.legacy_prompt_id === 'string' && payload.legacy_prompt_id)
    ? payload.legacy_prompt_id
    : null;
  if (!isPromptClear || isTaggedPromptEvent(payload) || !legacyPromptId || !payload?.delivery_id) {
    return { result: { ok: true, duplicate: true, applied: false }, changed: false };
  }
  if (
    Number.isInteger(payload.pane_generation)
    && Number.isInteger(target.pane_generation)
    && payload.pane_generation !== target.pane_generation
  ) {
    return { result: { ok: true, duplicate: true, applied: false }, changed: false };
  }
  if (target._lead_input_enrollment?.state === 'committed' || target._early_legacy_prompt_clears?.[legacyPromptId]) {
    return { result: { ok: true, duplicate: true, applied: false }, changed: false };
  }

  const retired = (target._retired_legacy_prompt_ids || []).find((r) => r.legacy_prompt_id === legacyPromptId);
  if (retired) {
    if (retired.delivery_id && retired.delivery_id === payload.delivery_id) {
      recordAppliedPromptDeliveryId(target, payload.delivery_id);
      return { result: { ok: true, duplicate: true, applied: true }, changed: true };
    }
    recordSupersededPromptDeliveryId(target, payload.delivery_id);
    return { result: { ok: true, duplicate: true, applied: false, superseded: true }, changed: true };
  }

  if (hasPositiveClosedLegacyPromptState(thread, target)) {
    retireLegacyPromptId(target, legacyPromptId, payload.delivery_id);
    recordAppliedPromptDeliveryId(target, payload.delivery_id);
    target._legacy_prompt_clear_acked = true;
    return { result: { ok: true, duplicate: true, applied: true }, changed: true };
  }

  if (hasProvablyNewerScopedLegacyHold(target, legacyPromptId, payload)) {
    retireLegacyPromptId(target, legacyPromptId, null);
    recordSupersededPromptDeliveryId(target, payload.delivery_id);
    return { result: { ok: true, duplicate: true, applied: false, superseded: true }, changed: true };
  }

  return { result: { ok: true, duplicate: true, applied: false }, changed: false };
}

function applyPromptEvent(hub, thread, target, payload, { addCard } = {}) {
  const type = payload?.type;
  // Defensive: the machine keeps Codex model picker observations local; one that reaches the hub is never a permission card or hold.
  if (payload?.scope === 'model_picker' && (type === 'prompt' || type === 'prompt-cleared' || type === 'permission-cleared')) {
    return { handled: true, applied: false, ignored: true, scope: 'model_picker' };
  }
  const isPromptOpen = type === 'prompt' && payload.notification_type === 'permission_prompt';
  const isPromptClear = type === 'prompt-cleared' || type === 'permission-cleared';
  if (!isPromptOpen && !isPromptClear) return { handled: false };

  if (payload.delivery_id && Array.isArray(target._applied_prompt_delivery_ids) && target._applied_prompt_delivery_ids.includes(payload.delivery_id)) {
    return { handled: true, applied: true, duplicate: true };
  }
  if (payload.delivery_id && Array.isArray(target._superseded_prompt_delivery_ids) && target._superseded_prompt_delivery_ids.includes(payload.delivery_id)) {
    return { handled: true, applied: false, superseded: true, duplicate: true };
  }

  const tagged = isTaggedPromptEvent(payload);
  const enrollment = target._lead_input_enrollment;
  const endedRestartIdentity = require('./live-restart.js').isEndedRestartIdentity(thread, target.name);
  const inheritedHold = hasInheritedPermissionHold(thread, target);

  if (!tagged) {
    const legacyPromptId = (typeof payload.legacy_prompt_id === 'string' && payload.legacy_prompt_id)
      ? payload.legacy_prompt_id
      : null;

    // Untagged/legacy prompt/clear stay legacy until commit; reject after enrollment despite missing fields.
    if (enrollment?.state === 'committed') {
      return { handled: true, applied: false, ignored: true };
    }
    if (isPromptOpen) {
      // An old Hub did not record which open created its current card.
      // A replay cannot replace or retroactively identify that card.
      if (endedRestartIdentity || inheritedHold) {
        return { handled: true, applied: false, ignored: true };
      }
      const observedMs = payload.observed_at ? Date.parse(payload.observed_at) : NaN;
      const activeGuardObservedMs = target._legacy_prompt_guard?.observed_at
        ? Date.parse(target._legacy_prompt_guard.observed_at)
        : NaN;
      if (legacyPromptId) {
        const guard = target._legacy_prompt_guard;
        if (guard?.legacy_prompt_id === legacyPromptId && Number.isInteger(guard.pane_generation)
            && Number.isInteger(payload.pane_generation) && payload.pane_generation < guard.pane_generation) {
          recordSupersededPromptDeliveryId(target, payload.delivery_id);
          return { handled: true, applied: false, superseded: true };
        }
        if (target._legacy_prompt_guard?.legacy_prompt_id === legacyPromptId && target.needs_open && (payload.pane_generation == null || target._legacy_prompt_guard.pane_generation == null || payload.pane_generation === target._legacy_prompt_guard.pane_generation)) {
          return { handled: true, applied: false, duplicate: true };
        }
        if ((target._retired_legacy_prompt_ids || []).some((r) => r.legacy_prompt_id === legacyPromptId)) {
          recordSupersededPromptDeliveryId(target, payload.delivery_id);
          return { handled: true, applied: false, superseded: true };
        }
        // Unrelated older open arriving late must not supersede a newer active hold.
        if (
          target._legacy_prompt_guard?.legacy_prompt_id
          && target._legacy_prompt_guard.legacy_prompt_id !== legacyPromptId
          && Number.isFinite(observedMs)
          && Number.isFinite(activeGuardObservedMs)
          && observedMs < activeGuardObservedMs
        ) {
          retireLegacyPromptId(target, legacyPromptId, null);
          recordSupersededPromptDeliveryId(target, payload.delivery_id);
          return { handled: true, applied: false, superseded: true };
        }
        const earlyLegacyClear = target._early_legacy_prompt_clears?.[legacyPromptId];
        if (Number.isInteger(earlyLegacyClear?.pane_generation) && Number.isInteger(payload.pane_generation)
            && earlyLegacyClear.pane_generation < payload.pane_generation) {
          delete target._early_legacy_prompt_clears[legacyPromptId];
          if (!Object.keys(target._early_legacy_prompt_clears).length) delete target._early_legacy_prompt_clears;
          recordSupersededPromptDeliveryId(target, earlyLegacyClear.delivery_id);
        }
        if (earlyLegacyClear && (earlyLegacyClear.pane_generation == null || payload.pane_generation == null || earlyLegacyClear.pane_generation === payload.pane_generation)) {
          delete target._early_legacy_prompt_clears[legacyPromptId];
          if (Object.keys(target._early_legacy_prompt_clears).length === 0) {
            delete target._early_legacy_prompt_clears;
          }
          retireLegacyPromptId(target, legacyPromptId, earlyLegacyClear.delivery_id || null);
          recordAppliedPromptDeliveryId(target, earlyLegacyClear.delivery_id);
          recordAppliedPromptDeliveryId(target, payload.delivery_id);
          if (!target._legacy_prompt_guard && !target.needs_open) {
            target.permission_open = false;
            target.needs_open = false;
            target._legacy_prompt_clear_acked = true;
          }
          return { handled: true, applied: true };
        }
      } else if (target._legacy_prompt_guard?.legacy_prompt_id) {
        // An unidentified untagged open cannot retire or replace an active identified legacy hold.
        recordSupersededPromptDeliveryId(target, payload.delivery_id);
        return { handled: true, applied: false, superseded: true };
      }
      // Reset legacy ack on a new open so an older clear cannot satisfy the new hold.
      delete target._legacy_prompt_clear_acked;
      if (target._legacy_prompt_guard?.legacy_prompt_id) {
        retireLegacyPromptId(target, target._legacy_prompt_guard.legacy_prompt_id, null);
      }
      if (target.needs_open && target.needs_card) {
        closePromptCard(thread, target.needs_card);
      }
      const cardBuilder = addCard || require('./cards.js').addCard;
      target.needs_open = true;
      target.permission_open = true;
      const card = cardBuilder(
        thread,
        { kind: 'needs', title: 'Permission needed', body: `${target.name} needs attention before messages can continue.`, reason: 'permission_prompt' },
        { system: true, session: target.name },
      );
      target.needs_card = card.id;
      if (legacyPromptId) {
        delete target._legacy_untracked_prompt_card;
        target._legacy_prompt_guard = {
          legacy_prompt_id: legacyPromptId,
          pane_generation: payload.pane_generation ?? null,
          card_id: card.id,
          ...(payload.observed_at ? { observed_at: payload.observed_at } : {}),
        };
      } else {
        delete target._legacy_prompt_guard;
        target._legacy_untracked_prompt_card = card.id;
      }
      recordAppliedPromptDeliveryId(target, payload.delivery_id);
      return { handled: true, applied: true };
    }
    if (isPromptClear) {
      if (legacyPromptId) {
        if (target._legacy_prompt_guard?.legacy_prompt_id === legacyPromptId) {
          const currentPane = target._legacy_prompt_guard.pane_generation;
          if (payload.pane_generation != null && currentPane != null && payload.pane_generation !== currentPane) {
            if (Number.isInteger(payload.pane_generation) && Number.isInteger(currentPane) && payload.pane_generation < currentPane) {
              recordSupersededPromptDeliveryId(target, payload.delivery_id);
              return { handled: true, applied: false, superseded: true };
            }
            return { handled: true, applied: false, stale: true };
          }
          closePromptCard(thread, target._legacy_prompt_guard.card_id || target.needs_card);
          delete target._legacy_prompt_guard;
          target.permission_open = false;
          target.needs_open = false;
          target._legacy_prompt_clear_acked = true;
          retireLegacyPromptId(target, legacyPromptId, payload.delivery_id || null);
          recordAppliedPromptDeliveryId(target, payload.delivery_id);
          return { handled: true, applied: true };
        }
        const retired = (target._retired_legacy_prompt_ids || []).find((r) => r.legacy_prompt_id === legacyPromptId);
        if (retired) {
          if (retired.delivery_id && payload.delivery_id && retired.delivery_id === payload.delivery_id) {
            recordAppliedPromptDeliveryId(target, payload.delivery_id);
            return { handled: true, applied: true, duplicate: true };
          }
          recordSupersededPromptDeliveryId(target, payload.delivery_id);
          return { handled: true, applied: false, superseded: true };
        }
        // Unknown ID with no durable retirement: stage so its delayed open can match and apply it,
        // without altering any current active hold or Needs card.
        target._early_legacy_prompt_clears ||= {};
        target._early_legacy_prompt_clears[legacyPromptId] ||= {
          legacy_prompt_id: legacyPromptId,
          pane_generation: payload.pane_generation ?? null,
          delivery_id: payload.delivery_id || null,
          at: new Date().toISOString(),
        };
        return { handled: true, applied: false, staged: true };
      }
      if (target._legacy_prompt_guard?.legacy_prompt_id || inheritedHold || endedRestartIdentity) {
        return { handled: true, applied: false, ignored: true };
      }
      target.permission_open = false;
      if (target.needs_open) {
        target.needs_open = false;
        closePromptCard(thread, target.needs_card);
      }
      delete target._legacy_untracked_prompt_card;
      target._legacy_prompt_clear_acked = true;
      recordAppliedPromptDeliveryId(target, payload.delivery_id);
      return { handled: true, applied: true };
    }
    return { handled: true, applied: false };
  }

  // Tagged T5 prompt event.
  if (inheritedHold) return { handled: true, applied: false, ignored: true };
  if (enrollment?.state === 'pending') {
    if (payload.enrollment_id && payload.enrollment_id === enrollment.id) {
      // Machine committed this enrollment_id before emitting tagged events; commit idempotently or stage.
      const pendingEvents = enrollment.pending_events ||= [];
      if (!payload.delivery_id || !pendingEvents.some((e) => e.delivery_id === payload.delivery_id)) {
        pendingEvents.push(payload);
      }
      // If pane_generation matches or is unset, commit idempotently and apply immediately.
      if (target.pane_generation == null || payload.pane_generation == null || payload.pane_generation === target.pane_generation) {
        enrollment.state = 'committed';
        enrollment.committed_at ||= new Date().toISOString();
        delete target._legacy_prompt_clear_acked;
        delete enrollment.pending_events;
        let lastRes = { handled: true, applied: true };
        for (const ev of pendingEvents) {
          lastRes = applyPromptEvent(hub, thread, target, ev, { addCard });
        }
        return lastRes;
      }
      return { handled: true, applied: false, staged: true };
    }
    return { handled: true, applied: false, ignored: true };
  }

  if (enrollment?.state === 'committed' && payload.enrollment_id && payload.enrollment_id !== enrollment.id) {
    return { handled: true, applied: false, ignored: true };
  }

  const promptId = payload.prompt_id;
  const epoch = payload.epoch;

  if (Number.isInteger(target._highest_prompt_epoch) && epoch < target._highest_prompt_epoch) {
    return { handled: true, applied: false, stale: true };
  }
  if (Array.isArray(target._retired_prompt_ids) && target._retired_prompt_ids.includes(promptId)) {
    return { handled: true, applied: false, duplicate: true };
  }

  if (isPromptOpen) {
    if (endedRestartIdentity) return { handled: true, applied: false, ignored: true };

    // If an early clear already arrived for this prompt_id, apply atomically without reopening.
    const earlyClear = target._early_prompt_clears?.[promptId];
    if (earlyClear && (earlyClear.pane_generation == null || payload.pane_generation == null || earlyClear.pane_generation === payload.pane_generation)) {
      delete target._early_prompt_clears[promptId];
      if (Object.keys(target._early_prompt_clears).length === 0) delete target._early_prompt_clears;
      retirePromptId(target, promptId);
      target._highest_prompt_epoch = Math.max(target._highest_prompt_epoch || 0, epoch, earlyClear.epoch || 0);
      if (target._prompt_guard && target._prompt_guard.epoch < epoch) {
        retirePromptId(target, target._prompt_guard.prompt_id);
        closePromptCard(thread, target._prompt_guard.card_id || target.needs_card);
        delete target._prompt_guard;
        target.permission_open = false;
        target.needs_open = false;
      }
      recordAppliedPromptDeliveryId(target, earlyClear.delivery_id);
      recordAppliedPromptDeliveryId(target, payload.delivery_id);
      return { handled: true, applied: true };
    }

    if (target._prompt_guard && target._prompt_guard.prompt_id === promptId && target._prompt_guard.epoch === epoch) {
      return { handled: true, applied: false, duplicate: true };
    }

    // Greater epoch supersedes old hold/Needs in the same save.
    if (target._prompt_guard) {
      retirePromptId(target, target._prompt_guard.prompt_id);
      closePromptCard(thread, target._prompt_guard.card_id || target.needs_card);
    } else if (target.needs_open && target.needs_card) {
      closePromptCard(thread, target.needs_card);
    }

    target._highest_prompt_epoch = Math.max(target._highest_prompt_epoch || 0, epoch);
    const cardBuilder = addCard || require('./cards.js').addCard;
    target.needs_open = true;
    target.permission_open = true;
    const card = cardBuilder(
      thread,
      { kind: 'needs', title: 'Permission needed', body: `${target.name} needs attention before messages can continue.`, reason: 'permission_prompt' },
      { system: true, session: target.name },
    );
    target.needs_card = card.id;
    target._prompt_guard = {
      enrollment_id: payload.enrollment_id || enrollment?.id || null,
      prompt_id: promptId,
      epoch,
      pane_generation: payload.pane_generation ?? null,
      turn_id: payload.turn_id ?? null,
      action: payload.action ?? null,
      card_id: card.id,
    };
    recordAppliedPromptDeliveryId(target, payload.delivery_id);
    return { handled: true, applied: true };
  }

  // Tagged prompt-cleared
  if (target._prompt_guard && target._prompt_guard.prompt_id === promptId) {
    if (payload.pane_generation != null && target._prompt_guard.pane_generation != null && payload.pane_generation !== target._prompt_guard.pane_generation) {
      return { handled: true, applied: false, stale: true };
    }
    retirePromptId(target, promptId);
    target._highest_prompt_epoch = Math.max(target._highest_prompt_epoch || 0, epoch);
    closePromptCard(thread, target._prompt_guard.card_id || target.needs_card);
    delete target._prompt_guard;
    target.permission_open = false;
    target.needs_open = false;
    recordAppliedPromptDeliveryId(target, payload.delivery_id);
    return { handled: true, applied: true };
  }

  // Clear arrived before its own open: save durably and mark staged.
  target._early_prompt_clears ||= {};
  if (target._early_prompt_clears[promptId]) {
    return { handled: true, applied: false, duplicate: true };
  }
  target._early_prompt_clears[promptId] = {
    prompt_id: promptId,
    epoch,
    enrollment_id: payload.enrollment_id || null,
    pane_generation: payload.pane_generation ?? null,
    turn_id: payload.turn_id ?? null,
    delivery_id: payload.delivery_id || null,
    at: new Date().toISOString(),
  };
  target._highest_prompt_epoch = Math.max(target._highest_prompt_epoch || 0, epoch);
  return { handled: true, applied: false, staged: true };
}

async function recordDeferredSwitch(thread, target, reason) {
  if (!target) return;
  target.deferred_switch = {
    account: target.account || null,
    limited_until: target.limited_until || null,
    reason: reason || 'receipt_unsettled',
    at: new Date().toISOString(),
  };
}

async function evaluateDeferredSwitch(hub, thread, target, helpers = {}) {
  const def = target?.deferred_switch;
  if (!def) return false;
  if (require('./handoff.js').frozen(hub, thread)) return false;
  if (hasUnresolvedInputForSwitch(thread, target)) return false;
  if (!target.live || target.restart_hold || target.switching) {
    if (!target.live || target.account !== def.account) {
      delete target.deferred_switch;
      return true;
    }
    return false;
  }
  if (def.account && target.account !== def.account) {
    delete target.deferred_switch;
    return true;
  }
  const limitMs = Date.parse(target.limited_until || def.limited_until || '');
  if (!Number.isFinite(limitMs) || limitMs <= Date.now()) {
    delete target.deferred_switch;
    return true;
  }
  delete target.deferred_switch;
  if (helpers.trySwitch) {
    await helpers.trySwitch(hub, thread, target);
  }
  return true;
}

async function surfaceBufferedReason(hub, thread, target, entry, reason) {
  if (!thread || !target || !entry?._lead_input || !target.live) return;
  const now = hub.now?.() ?? Date.now();
  const receipt = entry._lead_input;
  receipt.enter_retry_started_at ??= now;
  delete target.delivery_error;
  if (now - receipt.enter_retry_started_at < 60_000 || !target.turn_ended
      || require('./typing-transfers.js').active(hub, thread.id, target.name)) return;
  const draft = ['foreign_text', 'draft_not_empty', 'draft_mismatch'].includes(reason);
  await require('./quiet.js').report(hub, thread, target, draft ? 'draft' : 'queue', { delivery: 'not_sent' });
}

// A fresh idle replacement has a conversation and enrollment before it
// receives its first turn. A regular launch also owns a role turn.
function adoptNativeLaunch(session, started) {
  if (started.transport !== 'native' || started.native_runtime?.version !== 1) return;
  const { session_instance, pane_generation } = started;
  Object.assign(session, { transport: 'native', native_runtime: started.native_runtime, session_instance, pane_generation });
  if (started.round_capable) session.round_capable = true;
  if (started.codex_thread_id) session.codex_thread_id = started.codex_thread_id;
  const scope = { session: session.name, session_instance, pane_generation };
  session._lead_input_enrollment = { ...scope, state: 'committed', id: session_instance, protocol: 1, account: session.account };
  delete session.native_initial;
  // This binding outlives the transient completion hold, including after restart.
  if (session.role === 'verifier' && session.comparison_report)
    session._native_verifier_turn = started.native_initial?.turn_id || null;
  if (!started.native_initial?.turn_id || session.turn_ended === true) return;
  session.active_completion_hold = { ...scope, ...started.native_initial, initial_role: true, at: session.turn_started_at };
  session.active_turns = { [started.native_initial.turn_id]: session.active_completion_hold };
  session.turn_ended = false;
}

module.exports = {
  nativeSending,
  adoptNativeLaunch,
  ENTER_ONLY_FLAG,
  PRIVATE_THREAD_FIELDS,
  PRIVATE_SESSION_FIELDS,
  isEnrollableLead,
  hasInheritedPermissionHold,
  trackPermissionStopRequests,
  isPermanentNoEffect,
  hasUnresolvedEntryReceipt,
  shouldPreserveOnEndedLead,
  hasUnresolvedSessionReceipt,
  hasUnresolvedEnrolledReceipt,
  hasUnsettledCompletionHold,
  retireStoppedLegacyHold,
  retireInitialization,
  hasUnresolvedDelivery,
  hasUnresolvedOtherLead,
  hasBufferedDraft,
  hasUnresolvedInputForSwitch,
  archiveBlockReason,
  hasArchiveReceiptsToRefresh,
  beginArchiveInputHold,
  clearArchiveInputHold,
  handoffBlockReason,
  canSendBrowserKey,
  hasPendingEnrollment,
  reconcilePendingEnrollment,
  canDispatchConsultation,
  consultationSubmitRoute,
  fetchAdmissionStatus,
  hasIdentityDisagreement,
  syncAdmissionMetadata,
  ensureEnrollment,
  hasRecordedSent,
  hasRecordedSentWithSpill,
  recordTranscriptCoordinate,
  reserveReport,
  isNativeMidTurn,
  joinsOriginalTurn,
  canRepeatMidTurn,
  applyNativeUnacceptedReceipt,
  settleAcceptedEntry,
  clearCompletionHold,
  matchesTrackedTurn,
  eventObservedAt,
  matchesNewerLimit,
  deferCompletionEvent,
  queryReceipt,
  finalizeReceipt,
  clearEntryReservation,
  reconcileSessionReceipts,
  reconcileCompletionHold,
  resolveDuplicatePromptEvent,
  applyPromptEvent,
  recordDeferredSwitch,
  evaluateDeferredSwitch,
  surfaceBufferedReason,
};
