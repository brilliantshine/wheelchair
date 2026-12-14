'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const VALID_INTENTS = new Set(['ordinary', 'send_now']);
const TERMINAL_EVENT_TYPES = new Set(['turn-ended', 'turn-failed', 'limit-hit']);

function ensureLeadInputState(session) {
  session.lead_input ||= {
    enrolled: false,
    enrollment_id: null,
    enrolled_at: null,
    legacy_prompt_pending: false,
    legacy_clear_ack_required: false,
    active_turn_id: null,
    idle_boundary: null,
    receipts: {},
    prepared_completions: {},
    retired_candidates: {},
    pending_candidates: {},
  };
  const li = session.lead_input;
  li.receipts ||= {};
  li.prepared_completions ||= {};
  li.retired_candidates ||= {};
  li.pending_candidates ||= {};
  return li;
}

function isLeadInputEligible(session, manifest, adapter) {
  return Boolean(
    session &&
    session.role === 'lead' &&
    typeof adapter?.leadInputEvidence === 'function' &&
    !manifest?.capabilities?.spend &&
    !adapter?.retryStartupEnter
  );
}

function isEnrolled(session) {
  return Boolean(session?.lead_input?.enrolled);
}

function supportsRecallGuard(service, session, adapter) {
  return Boolean(
    adapter?.supportsRecallGuard ||
    (!adapter?.turnPoller &&
      !adapter?.managedTurnBaseline &&
      typeof adapter?.usageFrom === 'function' &&
      !service.manifestFor(session.cli)?.capabilities?.spend)
  );
}

function fingerprintText(key, text) {
  return crypto.createHmac('sha256', String(key || '')).update(String(text || ''), 'utf8').digest('hex');
}

function isProviderLocalCommand(session, adapter, text) {
  if (typeof adapter?.leadInputCommandRefusal === 'function') {
    return Boolean(adapter.leadInputCommandRefusal(session, text));
  }
  const trimmed = String(text || '').trimStart();
  return trimmed.startsWith('/') || trimmed.startsWith('!');
}

function formatFollowUpdate(rec) {
  if (!rec) return { state: 'uncertain', turn_ended: false };
  if (rec.disposition === 'accepted' || rec.disposition === 'queued') {
    return { state: 'consumed', turn_ended: rec.turn_state === 'ended' };
  }
  if (rec.disposition === 'unsent' || rec.disposition === 'no_effect' || (rec.disposition === 'buffered' && !rec.enter_attempted)) {
    return { state: 'no_effect', turn_ended: false };
  }
  return { state: 'uncertain', turn_ended: false };
}

function formatReceipt(session, id, rec, defaultAcct) {
  const formatted = {
    protocol: 1,
    id,
    disposition: rec ? rec.disposition : 'absent',
    pane_generation: rec ? rec.pane_generation : (session.pane_generation || 1),
    account: rec ? rec.account : (session.account || defaultAcct),
    session_instance: rec ? rec.session_instance : session.session_instance,
    turn_id: rec?.turn_id ?? null,
    turn_state: rec?.turn_state ?? null,
    completion: rec?.completion ?? null,
    transcript_record: rec?.transcript_record ?? null,
    reason: rec?.reason ?? null,
    permanent: Boolean(rec?.permanent),
    follow_update: formatFollowUpdate(rec),
    ...(rec?.terminal_transferred ? { terminal_transferred: true } : {}),
  };
  if (
    rec?.disposition === 'accepted'
    && rec.turn_state === 'ended'
    && rec.no_completion_due === true
    && !rec.completion
  ) {
    formatted.no_completion_due = true;
  }
  return formatted;
}

function hasUnsettledLeadInput(session, { excludeId = null } = {}) {
  const li = session?.lead_input;
  if (!li) return false;
  for (const rec of Object.values(li.receipts || {})) {
    if (!rec || rec.terminal_transferred || (excludeId && rec.id === excludeId)) continue;
    if (rec.disposition === 'pending' || rec.disposition === 'buffered' || rec.disposition === 'queued') {
      return true;
    }
    if (rec.disposition === 'accepted' && rec.turn_state !== 'ended') {
      return true;
    }
  }
  if (Object.keys(li.pending_candidates || {}).length > 0) return true;
  return false;
}

function isFollowUpdateFenced(session) {
  if (!session) return false;
  for (const rec of Object.values(session.lead_input?.receipts || {})) {
    if (!rec || rec.kind !== 'follow_update' || rec.terminal_transferred) continue;
    if (rec.disposition === 'pending' || rec.disposition === 'queued') return true;
    if (rec.disposition === 'buffered' && rec.enter_attempted) return true;
    if (rec.disposition === 'accepted' && rec.turn_state !== 'ended') return true;
  }
  for (const rec of Object.values(session.follow_updates || {})) {
    if (!rec) continue;
    if (rec.fenced) return true;
  }
  return false;
}

function archiveInputClosed(service, threadId) {
  return service.archiveFenced?.(threadId) || service.closingThreads?.has(threadId)
    || service.archivingThreads?.has(threadId) || service.archivedThreads?.has(threadId);
}

function owningReceipt(session, excludeId = null) {
  const li = session?.lead_input;
  if (!li) return null;
  for (const rec of Object.values(li.receipts || {})) {
    if (!rec || rec.terminal_transferred || rec.id === excludeId) continue;
    if (rec.disposition === 'pending' || rec.disposition === 'buffered' || rec.disposition === 'queued') {
      return rec;
    }
  }
  return null;
}

// Terminal gate reasons that mean a modal or prompt owns the pane. They block
// automated input even when a composer-like row is still visible.
const OVERLAY_REASONS = new Set(['prompt_open', 'modal_obscured']);

function draftDigest(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex');
}

// The visible draft is exactly the owned text, read straight from the adapter's
// terminal observation. Used only when the observation carries no draft digest.
function observedDraftIsExact(session, adapter, pane, text) {
  const evidence = typeof adapter?.observeTerminalState === 'function'
    ? adapter.observeTerminalState(session, pane)
    : null;
  return Boolean(evidence?.focus === 'composer'
    && evidence.composer?.found && evidence.composer?.focused
    && typeof evidence.composer.draft_text === 'string'
    && evidence.composer.draft_text === text);
}

// Synchronous live-pane recapture used at the final checkpoints. Nothing here
// awaits: callers run it with no await between it and the pane command. It
// refuses a stale pane instance, generation or account the same way before paste
// and before Enter. For an adapter that opts into evidence-only Enter handling
// the whole composer is rechecked, not only the modal reasons.
function liveSubmitBlock(service, session, input, name, adapter, { enter = false, retry = false, defaultAcct = null } = {}) {
  if (session.end_reason || session.status !== 'ready') return session.end_reason || 'session_not_ready';
  if (session.compacting) return 'compacting';
  if (session.prompt_open || session.lead_terminal?.active_prompt) return 'prompt_open';
  if (session.active_switch || service.protectedReadiness?.has(session)) return 'switching';
  if (input.session_instance !== session.session_instance
      || input.pane_generation !== (session.pane_generation || 1)
      || input.account !== (session.account || defaultAcct)) return 'stale_pane_identity';
  const pane = safePane(service, name);
  if (pane === null) return 'pane_unavailable';
  if (!service.leadTerminal) return null;
  if (!enter) {
    const gate = service.leadTerminal.checkComposerForPasteLocked?.(session, pane, adapter);
    return gate && !gate.ok ? (gate.reason || 'composer_not_empty') : null;
  }
  const gate = service.leadTerminal.checkComposerForEnterLocked?.(session, pane, adapter, retry
    ? { expectedDraftDigest: draftDigest(input.text), allowPasteIndicator: false }
    : { allowPasteIndicator: true });
  if (!gate || gate.ok) return null;
  const reason = gate.reason || 'draft_unverified';
  if (OVERLAY_REASONS.has(reason)) return reason;
  if (!adapter?.leadInputEnterEvidenceOnly) return null;
  if (retry && reason === 'draft_unverified' && observedDraftIsExact(session, adapter, pane, input.text)) return null;
  return reason;
}

function assertTypingAvailable(service, session) {
  if (typeof service.typing?.assertUnattended !== 'function' ||
      typeof service.typing?.hasTakenOver !== 'function') {
    throw Object.assign(new Error('terminal typing state unavailable'), { status: 409, code: 'typing_paused' });
  }
  service.typing.assertUnattended(session);
}

function assertSafeResume(service, session, composer) {
  if (service.typing.hasTakenOver(session) &&
      (!composer?.focused || composer.empty !== true || composer.pasteIndicator)) {
    throw Object.assign(new Error('terminal composer must be empty and focused'), { status: 409, code: 'typing_draft' });
  }
}

function safePane(service, name) {
  try { return service.pane(name); } catch { return null; }
}

async function getComposer(session, adapter, pane, service) {
  if (pane === null) return null;
  if (typeof adapter?.leadInputComposer === 'function') {
    return await adapter.leadInputComposer(session, pane);
  }
  if (typeof adapter?.submitBaseline === 'function') {
    const base = adapter.submitBaseline(session, pane);
    if (!base) return null;
    return {
      focused: true,
      empty: !base.hasPendingText,
      pasteIndicator: Boolean(base.hasPendingText),
    };
  }
  const pending = service?.pendingPastes?.get(session.name);
  return {
    focused: true,
    empty: !pending,
    ...(pending ? { pasteIndicator: true } : {}),
  };
}

async function getBoundary(session, adapter, pane, kind = null) {
  if (typeof adapter?.leadInputBoundary === 'function') {
    return await adapter.leadInputBoundary(session, pane, { kind, unbound_boundary: session.lead_input?.idle_boundary || null });
  }
  return { turn_end_seq: session.turn_end_seq || 0 };
}

function buildAdapterState(li, event = null, stableIdleTurnId = null) {
  const turnId = event?.turn_id ?? event?.turnId ?? li?.active_turn_id ?? null;
  let boundary = null;
  const receipts = Object.values(li?.receipts || {}).filter(Boolean);
  if (turnId !== null && turnId !== undefined) {
    const match = receipts.find(r => r.turn_id !== null && r.turn_id !== undefined && String(r.turn_id) === String(turnId));
    if (match?.boundary) boundary = match.boundary;
  }
  if (!boundary) {
    const active = receipts.filter(r => r.disposition === 'accepted' && r.turn_state !== 'ended');
    if (active.length === 1 && active[0].boundary) boundary = active[0].boundary;
  }
  return {
    ...li,
    ...(turnId !== null && turnId !== undefined ? { turn_id: turnId } : {}),
    ...(boundary ? { boundary } : {}),
    ...(stableIdleTurnId !== null && stableIdleTurnId !== undefined ? { stable_idle_turn_id: stableIdleTurnId } : {}),
  };
}

async function getTurnState(session, adapter, pane, li) {
  if (typeof adapter?.leadInputTurn === 'function' && pane !== null) {
    return await adapter.leadInputTurn(session, pane, buildAdapterState(li));
  }
  if (session.turn_active) {
    return {
      turn_id: li.active_turn_id || session.managed_turn?.generation || `seq:${session.turn_end_seq || 0}`,
      turn_state: 'active',
    };
  }
  return { turn_id: null, turn_state: 'ended' };
}

function isPaneDefinitivelyGone(service, session) {
  const live = service.liveTmux();
  return Boolean(live && !live.has(session.name));
}

function markLegacyPromptObserved(session) {
  if (!session) return;
  const li = ensureLeadInputState(session);
  if (!li.enrolled) {
    li.legacy_prompt_pending = true;
  }
}

function markLegacyPromptCleared(session, acked = false) {
  if (!session) return;
  const li = ensureLeadInputState(session);
  li.legacy_prompt_pending = false;
  if (!li.enrolled) {
    li.legacy_clear_ack_required = !acked;
  }
}

function markLegacyClearAcknowledged(session) {
  if (!session?.lead_input) return;
  const li = session.lead_input;
  if (session.prompt_open || li.legacy_prompt_pending || li.legacy_prompt_id || li.legacy_clears?.length) {
    return;
  }
  li.legacy_clear_ack_required = false;
}

async function reconcileReceiptLocked(service, session, rec, adapter, defaultAcct, { revisit = true, evidence = null, turnEvidence = null, structuredEvidence = null, structuredObserved = false, applyingEvidence = false } = {}) {
  if (!rec || rec.terminal_transferred || (!applyingEvidence && service.leadInputVerifying?.has(rec))) return false;
  const li = ensureLeadInputState(session);
  let changed = false;
  const pane = safePane(service, session.name);

  if (rec.disposition === 'pending' || rec.disposition === 'buffered' || rec.disposition === 'queued') {
    if (evidence) {
      const ev = evidence;
      if (ev && ev.disposition && ev.disposition !== rec.disposition) {
        if (ev.disposition === 'accepted') {
          rec.disposition = 'accepted';
          rec.turn_id = ev.turn_id ?? rec.turn_id ?? `turn:${rec.id}`;
          rec.turn_state = ev.turn_state || 'active';
          if (ev.transcript_record !== undefined) rec.transcript_record = ev.transcript_record;
          if (ev.boundary !== undefined) rec.boundary = ev.boundary;
          rec.reason = null;
          if (rec.turn_state === 'active') {
            li.active_turn_id = rec.turn_id;
            session.turn_active = true;
          }
          await service.leadTerminal?.clearOwnedDraftLocked?.(session, rec.id);
          if (supportsRecallGuard(service, session, adapter)) {
            await service.leadTerminal?.setClaudeRecallGuardLocked?.(session, { receipt_id: rec.id, turn_id: rec.turn_id, state: 'consumed' });
          }
          changed = true;
        } else if (ev.disposition === 'queued') {
          rec.disposition = 'queued';
          if (ev.transcript_record !== undefined) rec.transcript_record = ev.transcript_record;
          if (ev.boundary !== undefined) rec.boundary = ev.boundary;
          rec.reason = null;
          await service.leadTerminal?.clearOwnedDraftLocked?.(session, rec.id);
          if (supportsRecallGuard(service, session, adapter)) {
            await service.leadTerminal?.setClaudeRecallGuardLocked?.(session, { receipt_id: rec.id, turn_id: rec.intended_turn_id || null, state: 'queued_in_provider' });
          }
          changed = true;
        } else if (ev.disposition === 'unsent' && rec.disposition === 'pending' && !rec.enter_attempted && !rec.paste_possible) {
          rec.disposition = 'unsent';
          rec.permanent = true;
          rec.reason = ev.reason || 'confirmed_unsent';
          delete rec.text;
          await service.leadTerminal?.clearOwnedDraftLocked?.(session, rec.id);
          if (supportsRecallGuard(service, session, adapter)) {
            await service.leadTerminal?.setClaudeRecallGuardLocked?.(session, { receipt_id: rec.id, turn_id: null, state: 'none' });
          }
          changed = true;
        }
      } else if (ev?.disposition === 'accepted' && ev.turn_state && ev.turn_state !== rec.turn_state) {
        rec.turn_state = ev.turn_state;
        if (ev.turn_id) rec.turn_id = ev.turn_id;
        changed = true;
      }
    }
  }

  const inlineOffset = rec.transcript_record?.inline_request_offset;
  const inline = Number.isInteger(inlineOffset);
  if (rec.disposition === 'accepted' && rec.turn_state !== 'ended') {
    if (typeof adapter?.leadInputTurn === 'function' && (pane !== null || inline)) {
      const turn = turnEvidence;
      if (turn && turn.turn_id === rec.turn_id && turn.turn_state === 'ended') {
        rec.turn_state = 'ended';
        delete rec.text;
        if (li.active_turn_id === rec.turn_id) li.active_turn_id = null;
        changed = true;
      }
    }
  }

  // Inline input joins the existing turn and has no Stop event of its own.
  if (inline && needsEndedReceiptSettlement(rec)) {
    rec.no_completion_due = true;
    delete rec.text;
    changed = true;
  }

  if (rec.disposition === 'accepted' && !rec.completion && session.hook_transport === 'structured-stop') {
    const prepared = Object.values(session.structured_completions || {}).find(({ event, durable }) =>
      durable && event.receipt_turn_id === rec.turn_id
        && event.account === rec.account && event.pane_generation === rec.pane_generation);
    if (prepared) {
      rec.turn_state = 'ended';
      rec.completion = prepared.event;
      rec.completion_applied = true;
      delete rec.no_completion_due;
      delete rec.text;
      if (li.active_turn_id === rec.turn_id) li.active_turn_id = null;
      changed = true;
    } else if (structuredObserved && rec.turn_state === 'ended' && !rec.no_completion_due && rec.account === (session.account || defaultAcct)
        && rec.pane_generation === (session.pane_generation || 1) && rec.session_instance === session.session_instance
        && rec.boundary?.thread_id && rec.boundary.thread_id === session.codex_thread_id
        && rec.transcript_record?.file && adapter?.verifyStructuredStop && service.prepareStructuredCompletion
        && !Object.values(session.structured_stops || {}).some(item => item.observation?.turn_id === rec.turn_id)
        && !(await hasRawStructuredStop(service, session))) {
      const evidence = structuredEvidence;
      if (evidence?.status === 'pending') {
        rec.structured_recovery_cursor = evidence.cursor;
        changed = true;
      } else {
        if (rec.structured_recovery_cursor) {
          delete rec.structured_recovery_cursor;
          changed = true;
        }
        if (evidence?.status === 'terminal' && ['success', 'limited', 'interrupted'].includes(evidence.outcome)
            && evidence.dev === rec.transcript_record.dev && evidence.ino === rec.transcript_record.ino
            && evidence.terminal_offset > rec.transcript_record.offset) {
          await service.prepareStructuredCompletion(session, evidence, { recovered: true });
          changed = true;
        }
      }
    }
  }

  if (changed) {
    rec.updated_at = new Date().toISOString();
    if (revisit) await revisitPendingCandidates(service, session);
  }
  return changed;
}

async function getLeadInputStatus(service, name, { adapters, defaultAccount }) {
  return service.withSessionLock(name, () => service.withHookLock(name, async () => {
    const session = service.managed(name);
    const adapter = adapters[session.cli];
    const manifest = service.manifestFor(session.cli);
    if (!isLeadInputEligible(session, manifest, adapter)) {
      throw Object.assign(new Error('lead input unsupported'), { status: 501 });
    }
    const li = ensureLeadInputState(session);
    const defaultAcct = defaultAccount(session.cli);
    const pane = safePane(service, name);
    const turn = await getTurnState(session, adapter, pane, li);
    const turnId = turn.turn_state === 'active' ? turn.turn_id : null;
    const idleBoundary = !turnId && pane !== null ? await getBoundary(session, adapter, pane, session.idle_start && !Object.keys(li.receipts).length ? 'initialize' : null) : null;
    return {
      protocol: 1,
      enrolled: Boolean(li.enrolled),
      enrollment_id: li.enrollment_id || null,
      pane_generation: session.pane_generation || 1,
      account: session.account || defaultAcct,
      session_instance: session.session_instance,
      turn_id: turnId,
      idle_boundary: idleBoundary,
    };
  }));
}

async function enrollLeadInput(service, name, input, { adapters, defaultAccount }) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.enrollment_id !== 'string' || !input.enrollment_id) {
    throw Object.assign(new Error('enrollment_id required'), { status: 400 });
  }
  return service.withSessionLock(name, () => service.withHookLock(name, async () => {
    const session = service.managed(name);
    service.assertSuccessionInput?.(session);
    const adapter = adapters[session.cli];
    const manifest = service.manifestFor(session.cli);
    if (!isLeadInputEligible(session, manifest, adapter)) {
      throw Object.assign(new Error('lead input unsupported'), { status: 501 });
    }
    const defaultAcct = defaultAccount(session.cli);
    if (input.session_instance !== undefined && input.session_instance !== session.session_instance) {
      throw Object.assign(new Error('session_instance mismatch'), { status: 409 });
    }
    if (input.pane_generation !== undefined && input.pane_generation !== (session.pane_generation || 1)) {
      throw Object.assign(new Error('pane_generation mismatch'), { status: 409 });
    }
    const li = ensureLeadInputState(session);
    if (li.enrolled) {
      if (li.enrollment_id !== input.enrollment_id) {
        throw Object.assign(new Error('already enrolled with different id'), { status: 409 });
      }
      return {
        protocol: 1,
        enrolled: true,
        enrollment_id: li.enrollment_id,
        pane_generation: session.pane_generation || 1,
        account: session.account || defaultAcct,
        session_instance: session.session_instance,
      };
    }
    if (session.status !== 'ready' || session.end_reason || session.compacting || session.active_switch ||
        service.submitting?.has(name) || service.pendingPastes?.get(name)) {
      throw Object.assign(new Error('session is not at a clean enrollment boundary'), { status: 409 });
    }
    if (session.prompt_open || li.legacy_prompt_pending || li.legacy_prompt_id) {
      throw Object.assign(new Error('legacy prompt is still open'), { status: 409 });
    }
    if (li.legacy_clears?.length) {
      throw Object.assign(new Error('legacy prompt clear not acknowledged'), { status: 409 });
    }
    if (li.legacy_clear_ack_required) {
      if (input.legacy_prompt_acked === true) {
        li.legacy_clear_ack_required = false;
      } else {
        throw Object.assign(new Error('legacy prompt clear not acknowledged'), { status: 409 });
      }
    }
    if (Object.keys(session.protected_submits || {}).length > 0 ||
        Object.values(session.accepted_submits || {}).some(s => s && s.accepted === false)) {
      throw Object.assign(new Error('unresolved legacy submission'), { status: 409 });
    }
    const pane = safePane(service, name);
    if (pane === null || adapter?.promptText?.(pane)) {
      throw Object.assign(new Error('pane unavailable or prompt visible'), { status: 409 });
    }
    if (session.idle_start && !Object.keys(li.receipts).length) {
      li.idle_boundary = await getBoundary(session, adapter, pane, 'initialize');
    }
    li.enrolled = true;
    li.enrollment_id = input.enrollment_id;
    li.enrolled_at = new Date().toISOString();
    await service.persistSessions();
    return {
      protocol: 1,
      enrolled: true,
      enrollment_id: li.enrollment_id,
      pane_generation: session.pane_generation || 1,
      account: session.account || defaultAcct,
      session_instance: session.session_instance,
    };
  }));
}

// Snapshot and reserve the exact receipt under the mutation locks; provider reads
// never own those locks. A transfer, replacement, or new attempt fences the result.
async function readReceiptEvidence(service, name, id, adapters, defaultAccount) {
  // Each phase is independently fenced. Acceptance can reveal a turn, and an
  // ended turn can reveal a structured Stop, so observe them in that order.
  for (const phase of ['evidence', 'turnEvidence', 'structuredEvidence']) {
    const staged = await service.withSessionLock(name, () => service.withHookLock(name, async () => {
      const session = service.managed(name);
      const rec = session.lead_input?.receipts?.[id];
      const adapter = adapters[session.cli];
      if (!rec || rec.terminal_transferred || service.leadInputVerifying?.has(rec)) return null;
      const pane = safePane(service, name);
      const inline = Number.isInteger(rec.transcript_record?.inline_request_offset);
      if (phase === 'evidence' && (!['pending', 'buffered', 'queued'].includes(rec.disposition) || typeof adapter?.leadInputEvidence !== 'function')) return null;
      if (phase === 'turnEvidence' && (rec.disposition !== 'accepted' || rec.turn_state === 'ended' || typeof adapter?.leadInputTurn !== 'function' || (pane === null && !inline))) return null;
      if (phase === 'structuredEvidence' && (rec.disposition !== 'accepted' || rec.turn_state !== 'ended' || rec.completion || rec.no_completion_due || session.hook_transport !== 'structured-stop' || rec.account !== (session.account || defaultAccount(session.cli)) || rec.pane_generation !== (session.pane_generation || 1) || rec.session_instance !== session.session_instance || !rec.boundary?.thread_id || rec.boundary.thread_id !== session.codex_thread_id || !rec.transcript_record?.file || !adapter?.verifyStructuredStop || !service.prepareStructuredCompletion || Object.values(session.structured_stops || {}).some(item => item.observation?.turn_id === rec.turn_id) || await hasRawStructuredStop(service, session))) return null;
      service.leadInputVerifying ||= new Set();
      service.leadInputVerifying.add(rec);
      return { session, rec, adapter, pane, sessionSnapshot: structuredClone(session), receiptSnapshot: structuredClone(rec), instance: session.session_instance, generation: session.pane_generation || 1, account: session.account, defaultAcct: defaultAccount(session.cli) };
    }));
    if (!staged) continue;
    const { session, rec, adapter, pane, sessionSnapshot, receiptSnapshot, instance, generation, account, defaultAcct } = staged;
    try {
      let observed;
      const observedReceipt = structuredClone(receiptSnapshot);
      if (phase === 'evidence') observed = await adapter.leadInputEvidence(sessionSnapshot, observedReceipt, pane);
      if (phase === 'turnEvidence') {
        const state = buildAdapterState(sessionSnapshot.lead_input, { turn_id: receiptSnapshot.turn_id });
        if (Number.isInteger(receiptSnapshot.transcript_record?.inline_request_offset)) {
          state.inline_request_offset = receiptSnapshot.transcript_record.inline_request_offset;
          state.boundary = receiptSnapshot.boundary;
        }
        observed = await adapter.leadInputTurn(sessionSnapshot, pane, state);
      }
      if (phase === 'structuredEvidence') observed = await adapter.verifyStructuredStop(sessionSnapshot, {
        session_id: receiptSnapshot.boundary.thread_id, turn_id: receiptSnapshot.turn_id,
        transcript_path: receiptSnapshot.transcript_record.file,
      }, receiptSnapshot.structured_recovery_cursor);
      await service.withSessionLock(name, () => service.withHookLock(name, async () => {
        const current = service.managed(name);
        if (current !== session || current.session_instance !== instance || (current.pane_generation || 1) !== generation || current.account !== account || current.lead_input?.receipts?.[id] !== rec || rec.terminal_transferred || JSON.stringify(rec) !== JSON.stringify(receiptSnapshot)) return;
        for (const key of ['source_transcript', 'codex_thread_id', 'kimi_session_id', 'kimi_log_id', 'agy_conversation_id']) {
          if (JSON.stringify(current[key]) !== JSON.stringify(sessionSnapshot[key])) return;
        }
        let changed = false;
        if (phase === 'evidence' && JSON.stringify(observedReceipt.boundary) !== JSON.stringify(receiptSnapshot.boundary)) {
          rec.boundary = observedReceipt.boundary;
          changed = true;
        }
        changed = await reconcileReceiptLocked(service, current, rec, adapter, defaultAcct, { [phase]: observed, structuredObserved: phase === 'structuredEvidence', applyingEvidence: true }) || changed;
        if (changed) await service.persistSessions();
      }));
    } finally {
      service.leadInputVerifying.delete(rec);
    }
  }
}

function pendingInitializeReceipts(session, defaultAcct) {
  if (!session.idle_start) return [];
  return Object.values(session.lead_input?.receipts || {}).filter(r =>
    r && !r.terminal_transferred && r.kind === 'initialize' && r.boundary?.was_unbound
    && r.session_instance === session.session_instance && r.pane_generation === (session.pane_generation || 1)
    && r.account === (session.account || defaultAcct) && ['pending', 'buffered', 'queued'].includes(r.disposition));
}

function snapshotInitializeReceipt(service, session, rec, adapter, defaultAcct) {
  return { session, rec, adapter, defaultAcct, pane: safePane(service, session.name),
    sessionSnapshot: structuredClone(session), receiptSnapshot: structuredClone(rec) };
}

function initializeBindingMatches(session, { session: original, sessionSnapshot }) {
  return session === original && [
    'session_instance', 'pane_generation', 'account', 'account_dir', 'cli', 'restart_attempt',
    'source_transcript', 'codex_thread_id', 'kimi_session_id', 'kimi_log_id', 'agy_conversation_id',
  ].every(key => JSON.stringify(session[key]) === JSON.stringify(sessionSnapshot[key]));
}

async function observeInitializeReceipt(stage) {
  if (!stage) return null;
  const { adapter, sessionSnapshot, receiptSnapshot, pane } = stage;
  const receipt = structuredClone(receiptSnapshot);
  const evidence = await adapter.leadInputEvidence(sessionSnapshot, receipt, pane);
  return { stage, evidence, boundary: receipt.boundary };
}

async function applyInitializeReceiptLocked(service, session, observation) {
  if (!observation) return;
  const { stage, evidence, boundary } = observation;
  const { rec, receiptSnapshot, adapter, defaultAcct } = stage;
  if (service.sessions[session.name] !== session || !initializeBindingMatches(session, stage)
      || !pendingInitializeReceipts(session, defaultAcct).includes(rec)
      || session.lead_input.receipts[rec.id] !== rec || JSON.stringify(rec) !== JSON.stringify(receiptSnapshot)) return;
  const bound = JSON.stringify(boundary) !== JSON.stringify(receiptSnapshot.boundary);
  if (bound) rec.boundary = boundary;
  const changed = await reconcileReceiptLocked(service, session, rec, adapter, defaultAcct, {
    revisit: false, evidence, applyingEvidence: true,
  });
  if (bound || changed) await service.persistSessions();
}

// A lock-held hook on a live pane can save its candidate for the ordinary
// revisit. Refresh that exact initialize receipt before taking the locks.
async function refreshPendingInitializeReceipt(service, name, { adapters, defaultAccount }) {
  const stage = await service.withSessionLock(name, () => service.withHookLock(name, () => {
    const session = service.managed(name);
    if (!Object.keys(session.lead_input?.pending_candidates || {}).length) return null;
    const defaultAcct = defaultAccount(session.cli);
    const [rec] = pendingInitializeReceipts(session, defaultAcct);
    const adapter = adapters[session.cli];
    if (!rec || typeof adapter?.leadInputEvidence !== 'function') return null;
    return snapshotInitializeReceipt(service, session, rec, adapter, defaultAcct);
  }));
  if (!stage) return;
  const observation = await observeInitializeReceipt(stage);
  await service.withSessionLock(name, () => service.withHookLock(name, () =>
    applyInitializeReceiptLocked(service, service.managed(name), observation)));
}

async function submitLeadInput(service, name, input, { adapters, defaultAccount }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw Object.assign(new Error('invalid submit body'), { status: 400 });
  }
  if (typeof input.id !== 'string' || !input.id) throw Object.assign(new Error('id required'), { status: 400 });
  if (typeof input.text !== 'string') throw Object.assign(new Error('text must be a string'), { status: 400 });
  if (typeof input.kind !== 'string' || !input.kind) throw Object.assign(new Error('kind required'), { status: 400 });
  if (!Number.isInteger(input.pane_generation) || input.pane_generation < 1) throw Object.assign(new Error('pane_generation required'), { status: 400 });
  if (typeof input.session_instance !== 'string' || !input.session_instance) throw Object.assign(new Error('session_instance required'), { status: 400 });
  if (typeof input.account !== 'string' || !input.account) throw Object.assign(new Error('account required'), { status: 400 });
  if (!VALID_INTENTS.has(input.intent)) throw Object.assign(new Error('invalid intent'), { status: 400 });

  await readReceiptEvidence(service, name, input.id, adapters, defaultAccount);
  const result = await service.withSessionLock(name, () => service.withHookLock(name, async () => {
    const session = service.managed(name);
    service.assertSuccessionInput?.(session);
    const adapter = adapters[session.cli];
    const manifest = service.manifestFor(session.cli);
    if (!isLeadInputEligible(session, manifest, adapter)) {
      throw Object.assign(new Error('lead input unsupported'), { status: 501 });
    }
    const li = ensureLeadInputState(session);
    if (!li.enrolled) {
      throw Object.assign(new Error('session is not enrolled'), { status: 409 });
    }
    const defaultAcct = defaultAccount(session.cli);
    const currentAccount = session.account || defaultAcct;
    const currentGen = session.pane_generation || 1;
    const key = await service.getManagedTurnKey();
    const fp = fingerprintText(key, input.text);
    if (input.kind === 'initialize') input = { ...input, text: adapter.firstMessage({ role: session.role, brief: input.text }, path.join(service.stateDir, 'prompts', `${name}.md`), name) };
    const nowIso = () => new Date().toISOString();

    const existing = Object.hasOwn(li.receipts, input.id) ? li.receipts[input.id] : null;
    if (existing) {
      if (existing.session_instance !== input.session_instance ||
          existing.pane_generation !== input.pane_generation ||
          existing.account !== input.account ||
          existing.kind !== input.kind ||
          existing.text_fingerprint !== fp) {
        throw Object.assign(new Error('receipt identity mismatch'), { status: 409 });
      }
      if (existing.terminal_transferred || service.leadInputVerifying?.has(existing)) return formatReceipt(session, input.id, existing, defaultAcct);
      if (existing.disposition === 'unsent') {
        throw Object.assign(new Error('receipt finalized unsent'), { status: 409, disposition: 'unsent' });
      }
      if (existing.disposition === 'no_effect' && existing.permanent) {
        return formatReceipt(session, input.id, existing, defaultAcct);
      }
      if (existing.disposition === 'accepted' || existing.disposition === 'queued' || existing.disposition === 'pending') {
        const changed = await reconcileReceiptLocked(service, session, existing, adapter, defaultAcct);
        if (changed) await service.persistSessions();
        if (existing.disposition !== 'buffered') {
          return formatReceipt(session, input.id, existing, defaultAcct);
        }
      }
      let allowOrdinaryRetry = false;
      if (existing.disposition === 'buffered') {
        allowOrdinaryRetry = input.retry === true && existing.initial_intent === 'send_now' && input.intent === 'ordinary';
        if (existing.intent !== input.intent && !allowOrdinaryRetry) {
          throw Object.assign(new Error('receipt intent mismatch'), { status: 409 });
        }
      }
    } else {
      if (input.session_instance !== session.session_instance ||
          input.pane_generation !== currentGen ||
          input.account !== currentAccount) {
        throw Object.assign(new Error('stale pane identity'), { status: 409 });
      }
    }

    const createOrUpdateNoEffect = async (reason, permanent = false) => {
      const rec = existing || {
        id: input.id,
        kind: input.kind,
        initial_intent: input.intent,
        intent: input.intent,
        session_instance: input.session_instance,
        pane_generation: input.pane_generation,
        account: input.account,
        text_fingerprint: fp,
        intended_turn_id: input.turn_id ?? null,
        intended_idle_boundary: input.idle_boundary ?? null,
        boundary: null,
        enter_attempted: false,
        paste_succeeded: false,
        turn_id: null,
        turn_state: null,
        transcript_record: null,
        completion: null,
        completion_applied: false,
        created_at: nowIso(),
      };
      rec.disposition = 'no_effect';
      rec.permanent = permanent;
      rec.reason = reason;
      delete rec.text;
      rec.updated_at = nowIso();
      li.receipts[input.id] = rec;
      await service.persistSessions();
      return formatReceipt(session, input.id, rec, defaultAcct);
    };

    if (!existing && isProviderLocalCommand(session, adapter, input.text)) {
      return createOrUpdateNoEffect('provider_local_command', true);
    }

    if (archiveInputClosed(service, session.thread_id)) {
      throw Object.assign(new Error('thread is archiving'), { status: 409 });
    }
    if (session.end_reason || session.status !== 'ready') {
      return existing?.disposition === 'buffered'
        ? formatReceipt(session, input.id, existing, defaultAcct)
        : createOrUpdateNoEffect(session.end_reason || 'session_not_ready', false);
    }
    if (session.compacting) {
      return existing?.disposition === 'buffered'
        ? formatReceipt(session, input.id, existing, defaultAcct)
        : createOrUpdateNoEffect('compacting', false);
    }
    if (session.prompt_open) {
      return existing?.disposition === 'buffered'
        ? formatReceipt(session, input.id, existing, defaultAcct)
        : createOrUpdateNoEffect('prompt_open', false);
    }
    if (session.active_switch || service.protectedReadiness?.has(session)) {
      return existing?.disposition === 'buffered'
        ? formatReceipt(session, input.id, existing, defaultAcct)
        : createOrUpdateNoEffect('switching', false);
    }
    if (input.session_instance !== session.session_instance || input.pane_generation !== currentGen || input.account !== currentAccount) {
      throw Object.assign(new Error('stale pane identity'), { status: 409 });
    }

    assertTypingAvailable(service, session);
    const owner = owningReceipt(session, input.id);
    if (owner) {
      return existing?.disposition === 'buffered'
        ? formatReceipt(session, input.id, existing, defaultAcct)
        : createOrUpdateNoEffect('pane_owned_by_receipt', false);
    }

    const pane = safePane(service, name);
    if (pane === null) {
      return existing?.disposition === 'buffered'
        ? formatReceipt(session, input.id, existing, defaultAcct)
        : createOrUpdateNoEffect('pane_unavailable', false);
    }

    const composer = await getComposer(session, adapter, pane, service);
    const isRetryBuffered = existing?.disposition === 'buffered';
    assertSafeResume(service, session, composer);

    let priorManagedTurn = null;
    let pendingManagedBaseline = null;
    if (isRetryBuffered) {
      if (service.leadTerminal?.checkComposerForEnterLocked) {
        const enterGate = service.leadTerminal.checkComposerForEnterLocked(session, pane, adapter, {
          expectedDraftDigest: draftDigest(input.text),
          allowPasteIndicator: false,
        });
        if (!enterGate.ok && OVERLAY_REASONS.has(enterGate.reason)) {
          existing.reason = enterGate.reason;
          existing.updated_at = nowIso();
          await service.persistSessions();
          return formatReceipt(session, input.id, existing, defaultAcct);
        }
        if (!enterGate.ok && (!composer || !composer.focused || typeof composer.draft !== 'string' || composer.draft !== input.text)) {
          existing.reason = enterGate.reason || (!composer?.focused ? 'focus_lost' : 'draft_unverified');
          existing.updated_at = nowIso();
          await service.persistSessions();
          return formatReceipt(session, input.id, existing, defaultAcct);
        }
      }
      if (!composer || !composer.focused || typeof composer.draft !== 'string' || composer.draft !== input.text) {
        existing.reason = !composer?.focused ? 'focus_lost' : 'draft_unverified';
        existing.updated_at = nowIso();
        await service.persistSessions();
        return formatReceipt(session, input.id, existing, defaultAcct);
      }
      if (existing.initial_intent === 'send_now' && input.intent === 'ordinary' && input.retry === true) {
        const predTurn = await getTurnState(session, adapter, pane, li);
        const predUnsettledReceipt = existing.intended_turn_id
          ? Object.values(li.receipts || {}).some(r => r && r.turn_id === existing.intended_turn_id && r.turn_state !== 'ended')
          : false;
        const predStillActive = (existing.intended_turn_id && predTurn.turn_id === existing.intended_turn_id && predTurn.turn_state !== 'ended') ||
          (predTurn.turn_state === 'active' && !existing.intended_turn_id) ||
          predUnsettledReceipt ||
          Object.keys(li.pending_candidates || {}).length > 0;
        if (predStillActive) {
          existing.reason = 'predecessor_turn_unsettled';
          existing.updated_at = nowIso();
          await service.persistSessions();
          return formatReceipt(session, input.id, existing, defaultAcct);
        }
        if (typeof adapter?.managedTurnPreSubmitCheck === 'function' && session.managed_turn && !session.managed_turn.invalidated && !session.managed_turn.genuine_ended) {
          if (!session.managed_turn.prepared) {
            existing.reason = 'predecessor_turn_unsettled';
            existing.updated_at = nowIso();
            await service.persistSessions();
            return formatReceipt(session, input.id, existing, defaultAcct);
          }
          const guardCheck = adapter.managedTurnPreSubmitCheck(session, pane, session.managed_turn, key, { ownedDraft: input.text });
          if (guardCheck.status !== 'ok') {
            existing.reason = guardCheck.reason || 'predecessor_turn_unsettled';
            existing.updated_at = nowIso();
            await service.persistSessions();
            return formatReceipt(session, input.id, existing, defaultAcct);
          }
          if (typeof adapter?.managedTurnBaseline === 'function') {
            pendingManagedBaseline = adapter.managedTurnBaseline(session, pane, input.text, key, { ownedDraft: input.text });
            priorManagedTurn = session.managed_turn;
          }
        }
        existing.intent = 'ordinary';
        existing.updated_at = nowIso();
      }
    } else {
      if (service.leadTerminal?.checkComposerForPasteLocked) {
        const pasteGate = service.leadTerminal.checkComposerForPasteLocked(session, pane, adapter);
        if (!pasteGate.ok) {
          return createOrUpdateNoEffect(pasteGate.reason || 'composer_not_empty', false);
        }
      }
      if (!composer || !composer.focused) {
        return createOrUpdateNoEffect('composer_unfocused', false);
      }
      if (!composer.empty) {
        return createOrUpdateNoEffect('composer_not_empty', false);
      }
    }

    const boundary = await getBoundary(session, adapter, pane, input.kind === 'initialize' && session.idle_start && (!Object.keys(li.receipts).length || li.receipts[input.id]) ? 'initialize' : null);
    if (typeof adapter?.leadInputBoundary === 'function' && boundary === null) {
      if (isRetryBuffered) {
        existing.reason = 'missing_boundary';
        existing.updated_at = nowIso();
        await service.persistSessions();
        return formatReceipt(session, input.id, existing, defaultAcct);
      }
      return createOrUpdateNoEffect('missing_boundary', false);
    }

    if (input.intent === 'send_now' || (!isRetryBuffered && input.idle_boundary !== undefined)) {
      const turn = await getTurnState(session, adapter, pane, li);
      if (input.intent === 'send_now' && input.turn_id) {
        if (turn.turn_state === 'ended' || (turn.turn_id && turn.turn_id !== input.turn_id)) {
          if (isRetryBuffered) {
            existing.reason = 'intended_turn_ended';
            existing.updated_at = nowIso();
            await service.persistSessions();
            return formatReceipt(session, input.id, existing, defaultAcct);
          }
          return createOrUpdateNoEffect('intended_turn_ended', false);
        }
        if (turn.turn_state !== 'active' || turn.turn_id !== input.turn_id) {
          if (isRetryBuffered) {
            existing.reason = 'turn_uncertain';
            existing.updated_at = nowIso();
            await service.persistSessions();
            return formatReceipt(session, input.id, existing, defaultAcct);
          }
          return createOrUpdateNoEffect('turn_uncertain', false);
        }
      } else if (input.idle_boundary !== undefined) {
        const boundaryMatches = boundary !== null && JSON.stringify(boundary) === JSON.stringify(input.idle_boundary);
        if (turn.turn_state === 'active' || !boundaryMatches) {
          if (isRetryBuffered) {
            existing.reason = 'intended_boundary_changed';
            existing.updated_at = nowIso();
            await service.persistSessions();
            return formatReceipt(session, input.id, existing, defaultAcct);
          }
          return createOrUpdateNoEffect('intended_boundary_changed', false);
        }
      }
    }

    const rec = existing || {
      id: input.id,
      kind: input.kind,
      initial_intent: input.intent,
      intent: input.intent,
      session_instance: input.session_instance,
      pane_generation: input.pane_generation,
      account: input.account,
      text_fingerprint: fp,
      text: input.text,
      intended_turn_id: input.turn_id ?? null,
      intended_idle_boundary: input.idle_boundary ?? null,
      boundary,
      paste_possible: false,
      enter_attempted: false,
      paste_succeeded: false,
      turn_id: null,
      turn_state: null,
      transcript_record: null,
      completion: null,
      completion_applied: false,
      created_at: nowIso(),
    };
    rec.text ||= input.text;
    rec.attempt_id = crypto.randomUUID();
    rec.boundary = boundary;
    if (!isRetryBuffered) rec.paste_possible = true;
    rec.disposition = isRetryBuffered ? 'buffered' : 'pending';
    rec.reason = null;
    rec.permanent = false;
    rec.updated_at = nowIso();
    li.receipts[input.id] = rec;
    await service.leadTerminal?.setOwnedDraftLocked?.(session, {
      receipt_id: input.id,
      draft_text: input.text,
      possible_enter: false,
    });
    await service.persistSessions();

    service.submitting ||= new Set();
    service.submitting.add(name);
    service.idleSince?.delete(name);
    try {
      if (!isRetryBuffered) {
        if (archiveInputClosed(service, session.thread_id)) {
          rec.paste_possible = false;
          rec.disposition = 'unsent';
          rec.permanent = true;
          rec.reason = 'archive_before_paste';
          delete rec.text;
          rec.updated_at = nowIso();
          await service.leadTerminal?.clearOwnedDraftLocked?.(session, input.id);
          await service.persistSessions();
          return formatReceipt(session, input.id, rec, defaultAcct);
        }
        const buffer = `wc-${crypto.randomUUID()}`;
        const loaded = service.tmux(['load-buffer', '-b', buffer, '-'], { input: input.text }).ok;
        // Final recapture: no await between these checks and paste-buffer. The pane
        // is recaptured first and the Archive fence is read last, immediately
        // before the paste. A loaded buffer is not pane input, so a refusal only
        // discards it.
        const finalPasteBlock = loaded
          ? (liveSubmitBlock(service, session, input, name, adapter, { defaultAcct })
            || (archiveInputClosed(service, session.thread_id) ? 'archive_before_paste' : null))
          : null;
        if (finalPasteBlock) {
          service.tmux(['delete-buffer', '-b', buffer]);
          rec.paste_possible = false;
          if (finalPasteBlock === 'archive_before_paste') {
            rec.disposition = 'unsent';
            rec.permanent = true;
          } else {
            rec.disposition = 'no_effect';
          }
          rec.reason = finalPasteBlock;
          delete rec.text;
          rec.updated_at = nowIso();
          await service.leadTerminal?.clearOwnedDraftLocked?.(session, input.id);
          await service.persistSessions();
          return formatReceipt(session, input.id, rec, defaultAcct);
        }
        if (!loaded) {
          rec.paste_possible = false;
          rec.disposition = 'no_effect';
          rec.reason = 'tmux_buffer_failed';
          delete rec.text;
          rec.updated_at = nowIso();
          await service.leadTerminal?.clearOwnedDraftLocked?.(session, input.id);
          await service.persistSessions();
          return formatReceipt(session, input.id, rec, defaultAcct);
        }
        if (!service.tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', name]).ok) {
          service.tmux(['delete-buffer', '-b', buffer]);
          rec.paste_possible = false;
          rec.disposition = 'no_effect';
          rec.reason = 'tmux_paste_failed';
          delete rec.text;
          rec.updated_at = nowIso();
          await service.leadTerminal?.clearOwnedDraftLocked?.(session, input.id);
          await service.persistSessions();
          return formatReceipt(session, input.id, rec, defaultAcct);
        }
        if ((service.pasteSettleMs ?? 50) > 0) {
          await new Promise(resolve => setTimeout(resolve, service.pasteSettleMs ?? 50));
        }
        const postPastePane = safePane(service, name);
        const postPasteComposer = await getComposer(session, adapter, postPastePane, service);
        rec.paste_succeeded = true;
        const postPasteGate = postPastePane !== null
          ? service.leadTerminal?.checkComposerForEnterLocked?.(session, postPastePane, adapter, { allowPasteIndicator: true })
          : null;
        if (postPasteGate && !postPasteGate.ok && OVERLAY_REASONS.has(postPasteGate.reason)) {
          rec.disposition = 'buffered';
          rec.reason = `${postPasteGate.reason}_after_paste`;
          rec.updated_at = nowIso();
          await service.persistSessions();
          return formatReceipt(session, input.id, rec, defaultAcct);
        }
        if (!postPasteComposer || !postPasteComposer.focused || (postPasteComposer.empty && !postPasteComposer.pasteIndicator)) {
          rec.disposition = 'buffered';
          rec.reason = !postPasteComposer?.focused ? 'focus_lost_after_paste' : 'paste_unconfirmed';
          rec.updated_at = nowIso();
          await service.persistSessions();
          return formatReceipt(session, input.id, rec, defaultAcct);
        }
        rec.disposition = 'buffered';
        rec.updated_at = nowIso();
        await service.persistSessions();
      }

      // Persist Enter intent before rechecking fresh focus/turn immediately prior to keypress.
      const preEnterBoundaryPane = safePane(service, name);
      const enterBoundary = await getBoundary(session, adapter, preEnterBoundaryPane, input.kind === 'initialize' && session.idle_start ? 'initialize' : null);
      if (enterBoundary !== null) rec.boundary = enterBoundary;
      if (pendingManagedBaseline) {
        const newGeneration = crypto.randomUUID();
        const suppressed = priorManagedTurn?.suppressed_turn_ids ? [...priorManagedTurn.suppressed_turn_ids] : [];
        session.managed_turn = {
          generation: newGeneration,
          submit_id: input.id,
          text_digest: pendingManagedBaseline.text_digest,
          in_flight: false,
          genuine_ended: false,
          invalidated: false,
          reason: 'enrolled',
          scan: {
            file: pendingManagedBaseline.file,
            dev: pendingManagedBaseline.dev,
            ino: pendingManagedBaseline.ino,
            boundary_offset: pendingManagedBaseline.boundary_offset,
            scan_offset: pendingManagedBaseline.boundary_offset,
            scanned_in_line: 0,
            status: 'scanning',
            reason: 'init',
            active_turn_id: null,
            first_candidate_turn_id: null,
            candidate_turn_id: null,
            last_started_turn_id: null,
            last_ended_turn_id: null,
            matched_turn_id: null,
            matched_start: false,
            matched_user: false,
            matched_end: false,
            matched_aborted: false,
            matched_reading: null,
            superseded: false,
          },
          prepared: null,
          suppressed_turn_ids: suppressed,
        };
      }
      rec.enter_attempted = true;
      rec.disposition = 'pending';
      rec.updated_at = nowIso();
      await service.leadTerminal?.setOwnedDraftLocked?.(session, {
        receipt_id: input.id,
        draft_text: input.text,
        possible_enter: true,
      });
      if (supportsRecallGuard(service, session, adapter) && rec.intent === 'send_now') {
        await service.leadTerminal?.setClaudeRecallGuardLocked?.(session, {
          receipt_id: input.id,
          turn_id: rec.intended_turn_id || null,
          state: 'possible_enter',
        });
      }
      await service.persistSessions();

      // Recheck focused composer, prompt ownership, and active turn immediately after persisting Enter intent and before sending Enter.
      const preEnterPane = safePane(service, name);
      if (preEnterPane !== null && service.leadTerminal?.observePaneLocked) {
        await service.leadTerminal.observePaneLocked(session, preEnterPane, adapter);
      }
      const preEnterComposer = preEnterPane !== null ? await getComposer(session, adapter, preEnterPane, service) : null;
      const composerOkForEnter = isRetryBuffered
        ? Boolean(preEnterComposer?.focused && typeof preEnterComposer.draft === 'string' && preEnterComposer.draft === input.text)
        : Boolean(preEnterComposer?.focused && (!preEnterComposer.empty || preEnterComposer.pasteIndicator));
      const promptActive = Boolean(session.prompt_open || session.lead_terminal?.active_prompt);
      const bufferWithoutEnter = async reason => {
        rec.enter_attempted = false;
        rec.disposition = 'buffered';
        rec.reason = reason;
        rec.updated_at = nowIso();
        if (priorManagedTurn) session.managed_turn = priorManagedTurn;
        await service.leadTerminal?.setOwnedDraftLocked?.(session, {
          receipt_id: input.id,
          draft_text: input.text,
          possible_enter: false,
        });
        if (supportsRecallGuard(service, session, adapter) && rec.intent === 'send_now') {
          await service.leadTerminal?.setClaudeRecallGuardLocked?.(session, { receipt_id: input.id, turn_id: null, state: 'none' });
        }
        await service.persistSessions();
        return formatReceipt(session, input.id, rec, defaultAcct);
      };
      if (session.end_reason || session.status !== 'ready' || promptActive || session.compacting || !composerOkForEnter) {
        return await bufferWithoutEnter(promptActive ? 'prompt_open_before_enter'
          : (!preEnterComposer?.focused ? 'focus_lost_before_enter' : 'draft_unverified_before_enter'));
      }
      if (input.intent === 'send_now') {
        const turnBeforeEnter = await getTurnState(session, adapter, preEnterPane, li);
        if (input.turn_id && (turnBeforeEnter.turn_state !== 'active' || turnBeforeEnter.turn_id !== input.turn_id)) {
          rec.enter_attempted = false;
          rec.disposition = 'buffered';
          rec.reason = turnBeforeEnter.turn_state === 'ended' ? 'intended_turn_ended' : 'turn_uncertain';
          rec.updated_at = nowIso();
          await service.leadTerminal?.setOwnedDraftLocked?.(session, {
            receipt_id: input.id,
            draft_text: input.text,
            possible_enter: false,
          });
          if (supportsRecallGuard(service, session, adapter)) {
            await service.leadTerminal?.setClaudeRecallGuardLocked?.(session, { receipt_id: input.id, turn_id: null, state: 'none' });
          }
          await service.persistSessions();
          return formatReceipt(session, input.id, rec, defaultAcct);
        }
      }

      // Final recapture of the live pane after every awaited check above. No await
      // sits between it and the Enter keypress. Stale instance or generation, a
      // picker, and (on an evidence-only adapter) any unconfirmed composer stop
      // here with no keypress.
      const finalEnterBlock = liveSubmitBlock(service, session, input, name, adapter, { enter: true, retry: isRetryBuffered, defaultAcct });
      if (finalEnterBlock) return await bufferWithoutEnter(`${finalEnterBlock}_before_enter`);

      // Archive installs its fence synchronously. Keep this check and Enter in
      // the same turn, after all persistence and composer checks have finished.
      if (archiveInputClosed(service, session.thread_id)) return await bufferWithoutEnter('archive_before_enter');
      const evidenceOnlyEnter = Boolean(adapter?.leadInputEnterEvidenceOnly);
      let enterOk;
      try {
        enterOk = service.tmux(['send-keys', '-t', name, 'Enter']).ok;
      } catch (error) {
        if (!evidenceOnlyEnter) throw error;
        enterOk = false;
      }
      if (!enterOk && evidenceOnlyEnter) {
        // The key may have reached the pane. Keep the write-ahead Enter intent and
        // wait for provider evidence even if the draft is still visible.
        rec.disposition = 'pending';
        rec.reason = 'tmux_enter_uncertain';
        rec.updated_at = nowIso();
        await service.persistSessions();
        return formatReceipt(session, input.id, rec, defaultAcct);
      }
      if (!enterOk) {
        const postFailPane = safePane(service, name);
        const postFailComposer = postFailPane !== null ? await getComposer(session, adapter, postFailPane, service) : null;
        const stillBuffered = Boolean(
          postFailComposer && (
            (isRetryBuffered && postFailComposer.draft === input.text) ||
            (!isRetryBuffered && (!postFailComposer.empty || postFailComposer.pasteIndicator))
          )
        );
        if (stillBuffered) {
          rec.enter_attempted = false;
          rec.disposition = 'buffered';
          rec.reason = 'tmux_enter_failed';
          if (priorManagedTurn) session.managed_turn = priorManagedTurn;
          await service.leadTerminal?.setOwnedDraftLocked?.(session, {
            receipt_id: input.id,
            draft_text: input.text,
            possible_enter: false,
          });
          if (supportsRecallGuard(service, session, adapter) && rec.intent === 'send_now') {
            await service.leadTerminal?.setClaudeRecallGuardLocked?.(session, { receipt_id: input.id, turn_id: null, state: 'none' });
          }
        } else {
          rec.disposition = 'pending';
          rec.reason = 'tmux_enter_uncertain';
        }
        rec.updated_at = nowIso();
        await service.persistSessions();
        return formatReceipt(session, input.id, rec, defaultAcct);
      }

      if (typeof adapter?.leadInputEvidence === 'function') {
        service.leadInputVerifying ||= new Set();
        service.leadInputVerifying.add(rec);
        return { verify: { session, rec, adapter, defaultAcct, priorManagedTurn } };
      } else {
        rec.disposition = 'accepted';
        rec.turn_id = rec.intended_turn_id || `turn:${rec.id}`;
        rec.turn_state = 'active';
        li.active_turn_id = rec.turn_id;
        session.turn_active = true;
        await service.leadTerminal?.clearOwnedDraftLocked?.(session, input.id);
      }
      rec.updated_at = nowIso();
      await service.persistSessions();
      return formatReceipt(session, input.id, rec, defaultAcct);
    } finally {
      service.submitting.delete(name);
    }
  }));
  if (!result?.verify) return result;
  return verifyLeadInputReceipt(service, name, input.id, input.text, result.verify);
}

async function verifyLeadInputReceipt(service, name, receiptId, text, { session, rec, adapter, defaultAcct, priorManagedTurn }) {
  const sessionSnapshot = structuredClone(session);
  const receiptSnapshot = structuredClone(rec);
  const observedReceipt = structuredClone(receiptSnapshot);
  const attemptId = rec.attempt_id;
  let ev = null;
  try {
    const deadline = Date.now() + (service.submitVerifyTimeoutMs ?? 1000);
    do {
      ev = await adapter.leadInputEvidence(sessionSnapshot, observedReceipt, safePane(service, name));
      if (ev && ['accepted', 'queued', 'unsent'].includes(ev.disposition)) break;
      if (Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, Math.min(service.submitVerifyPollMs ?? 100, Math.max(0, deadline - Date.now()))));
    } while (Date.now() < deadline);
    return await service.withSessionLock(name, () => service.withHookLock(name, async () => {
      const current = service.managed(name);
      const currentRec = current.lead_input?.receipts?.[receiptId];
      if (current !== session || currentRec !== rec || current.session_instance !== rec.session_instance ||
          (current.pane_generation || 1) !== rec.pane_generation || (current.account || defaultAcct) !== rec.account ||
          rec.attempt_id !== attemptId || rec.terminal_transferred || JSON.stringify(rec) !== JSON.stringify(receiptSnapshot)) {
        return formatReceipt(current, receiptId, currentRec, defaultAcct);
      }
      for (const key of ['source_transcript', 'codex_thread_id', 'kimi_session_id', 'kimi_log_id', 'agy_conversation_id']) {
        if (JSON.stringify(current[key]) !== JSON.stringify(sessionSnapshot[key])) return formatReceipt(current, receiptId, rec, defaultAcct);
      }
      if (JSON.stringify(observedReceipt.boundary) !== JSON.stringify(receiptSnapshot.boundary)) rec.boundary = observedReceipt.boundary;
      const li = ensureLeadInputState(current);
      const nowIso = () => new Date().toISOString();
      if (ev?.disposition === 'accepted') {
        rec.disposition = 'accepted';
        rec.turn_id = ev.turn_id ?? rec.intended_turn_id ?? `turn:${rec.id}`;
        rec.turn_state = ev.turn_state || 'active';
        if (ev.transcript_record !== undefined) rec.transcript_record = ev.transcript_record;
        if (ev.boundary !== undefined) rec.boundary = ev.boundary;
        rec.reason = null;
        if (rec.turn_state === 'ended' && Number.isInteger(rec.transcript_record?.inline_request_offset)) {
          rec.no_completion_due = true;
          delete rec.text;
        }
        if (rec.turn_state === 'active') {
          li.active_turn_id = rec.turn_id;
          session.turn_active = true;
        }
        await service.leadTerminal?.clearOwnedDraftLocked?.(session, receiptId);
        if (supportsRecallGuard(service, session, adapter) && rec.intent === 'send_now') {
          await service.leadTerminal?.setClaudeRecallGuardLocked?.(session, { receipt_id: receiptId, turn_id: rec.turn_id, state: 'consumed' });
        }
      } else if (ev?.disposition === 'queued') {
        rec.disposition = 'queued';
        if (ev.transcript_record !== undefined) rec.transcript_record = ev.transcript_record;
        if (ev.boundary !== undefined) rec.boundary = ev.boundary;
        rec.reason = null;
        await service.leadTerminal?.clearOwnedDraftLocked?.(session, receiptId);
        if (supportsRecallGuard(service, session, adapter)) {
          await service.leadTerminal?.setClaudeRecallGuardLocked?.(session, { receipt_id: receiptId, turn_id: rec.intended_turn_id || null, state: 'queued_in_provider' });
        }
      } else if (ev?.disposition === 'unsent') {
        rec.enter_attempted = false;
        rec.disposition = 'buffered';
        rec.reason = ev.reason || 'enter_no_effect';
        if (priorManagedTurn) session.managed_turn = priorManagedTurn;
        await service.leadTerminal?.setOwnedDraftLocked?.(session, {
          receipt_id: receiptId,
          draft_text: text,
          possible_enter: false,
        });
        if (supportsRecallGuard(service, session, adapter) && rec.intent === 'send_now') {
          await service.leadTerminal?.setClaudeRecallGuardLocked?.(session, { receipt_id: receiptId, turn_id: null, state: 'none' });
        }
      } else {
        rec.disposition = 'pending';
        rec.reason = 'evidence_pending';
      }
      rec.updated_at = nowIso();
      await service.persistSessions();
      return formatReceipt(current, receiptId, rec, defaultAcct);
    }));
  } finally {
    service.leadInputVerifying.delete(rec);
  }
}

async function getLeadInputReceipt(service, name, id, { adapters, defaultAccount }) {
  if (typeof id !== 'string' || !id) throw Object.assign(new Error('id required'), { status: 400 });
  await readReceiptEvidence(service, name, id, adapters, defaultAccount);
  return service.withSessionLock(name, () => service.withHookLock(name, async () => {
    const session = service.managed(name);
    const adapter = adapters[session.cli];
    const manifest = service.manifestFor(session.cli);
    if (!isLeadInputEligible(session, manifest, adapter)) {
      throw Object.assign(new Error('lead input unsupported'), { status: 501 });
    }
    const li = ensureLeadInputState(session);
    const defaultAcct = defaultAccount(session.cli);
    const rec = Object.hasOwn(li.receipts, id) ? li.receipts[id] : null;
    let changed = await reconcileReceiptLocked(service, session, rec, adapter, defaultAcct);
    const stopped = !session.active_switch && session.status === 'stopped'
      && isPaneDefinitivelyGone(service, session);
    const noAcceptedReceipt = !rec || (rec.permanent && ['unsent', 'no_effect'].includes(rec.disposition));
    if (stopped && noAcceptedReceipt && !rec?.completion) {
      const receipt = formatReceipt(session, id, rec, defaultAcct);
      if (!(await hasPendingStopCompletion(service, session))) receipt.completion_due = false;
      return receipt;
    }
    // Receipt lookup also repairs records already marked ended before the pane stopped.
    if (stopped && needsEndedReceiptSettlement(rec)
        && !rec.structured_recovery_cursor && !(await hasPendingStopCompletion(service, session, rec.turn_id))) {
      settleStoppedReceipt(li, rec);
      changed = true;
    }
    if (changed) await service.persistSessions();
    return formatReceipt(session, id, rec, defaultAcct);
  }));
}

async function finalizeLeadInputReceipt(service, name, id, input, { adapters, defaultAccount }) {
  if (typeof id !== 'string' || !id) throw Object.assign(new Error('id required'), { status: 400 });
  if (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input))) {
    throw Object.assign(new Error('invalid finalize body'), { status: 400 });
  }
  await readReceiptEvidence(service, name, id, adapters, defaultAccount);
  return service.withSessionLock(name, () => service.withHookLock(name, async () => {
    const session = service.managed(name);
    const adapter = adapters[session.cli];
    const manifest = service.manifestFor(session.cli);
    if (!isLeadInputEligible(session, manifest, adapter)) {
      throw Object.assign(new Error('lead input unsupported'), { status: 501 });
    }
    const li = ensureLeadInputState(session);
    const defaultAcct = defaultAccount(session.cli);
    const rec = Object.hasOwn(li.receipts, id) ? li.receipts[id] : null;
    if (input?.session_instance !== undefined && input.session_instance !== (rec ? rec.session_instance : session.session_instance)) {
      throw Object.assign(new Error('session_instance mismatch'), { status: 409 });
    }
    if (input?.pane_generation !== undefined && input.pane_generation !== (rec ? rec.pane_generation : (session.pane_generation || 1))) {
      throw Object.assign(new Error('pane_generation mismatch'), { status: 409 });
    }

    const now = new Date().toISOString();
    if (rec?.terminal_transferred) return formatReceipt(session, id, rec, defaultAcct);
    if (!rec) {
      const fenced = {
        id,
        kind: 'unknown',
        initial_intent: 'ordinary',
        intent: 'ordinary',
        session_instance: input?.session_instance || session.session_instance,
        pane_generation: input?.pane_generation || (session.pane_generation || 1),
        account: session.account || defaultAcct,
        text_fingerprint: null,
        disposition: 'unsent',
        permanent: true,
        reason: 'finalized_absent',
        turn_id: null,
        turn_state: null,
        transcript_record: null,
        completion: null,
        completion_applied: false,
        created_at: now,
        updated_at: now,
      };
      li.receipts[id] = fenced;
      await service.persistSessions();
      return formatReceipt(session, id, fenced, defaultAcct);
    }

    if (rec.disposition === 'unsent' || rec.disposition === 'accepted' || rec.disposition === 'queued') {
      const changed = await reconcileReceiptLocked(service, session, rec, adapter, defaultAcct);
      if (changed) await service.persistSessions();
      return formatReceipt(session, id, rec, defaultAcct);
    }

    if (rec.disposition === 'no_effect') {
      rec.disposition = 'unsent';
      rec.permanent = true;
      rec.reason ||= 'finalized_no_effect';
      delete rec.text;
      rec.updated_at = now;
      await service.leadTerminal?.clearOwnedDraftLocked?.(session, id);
      await service.persistSessions();
      return formatReceipt(session, id, rec, defaultAcct);
    }

    if (rec.disposition === 'buffered') {
      await reconcileReceiptLocked(service, session, rec, adapter, defaultAcct);
      if (rec.disposition === 'buffered') {
        const gone = isPaneDefinitivelyGone(service, session);
        const pane = gone ? null : safePane(service, name);
        const composer = pane !== null ? await getComposer(session, adapter, pane, service) : null;
        const draftGone = Boolean(composer && composer.empty && !rec.enter_attempted);
        if ((gone && !rec.enter_attempted) || draftGone) {
          rec.disposition = 'unsent';
          rec.permanent = true;
          rec.reason = gone ? 'pane_stopped_unsubmitted' : 'draft_absent_unsubmitted';
          delete rec.text;
          rec.updated_at = now;
          await service.leadTerminal?.clearOwnedDraftLocked?.(session, id);
        }
      }
      await service.persistSessions();
      return formatReceipt(session, id, rec, defaultAcct);
    }

    // rec.disposition === 'pending'
    await reconcileReceiptLocked(service, session, rec, adapter, defaultAcct);
    if (rec.disposition === 'pending' && !rec.enter_attempted && !rec.paste_succeeded && !rec.paste_possible) {
      rec.disposition = 'unsent';
      rec.permanent = true;
      rec.reason = 'finalized_before_paste';
      delete rec.text;
      rec.updated_at = now;
      await service.leadTerminal?.clearOwnedDraftLocked?.(session, id);
    }
    await service.persistSessions();
    return formatReceipt(session, id, rec, defaultAcct);
  }));
}

async function submitFollowUpdateConsultation(service, name, input, { adapters, defaultAccount }) {
  if (typeof input.submit_id !== 'string' || !input.submit_id) throw Object.assign(new Error('submit_id required'), { status: 400 });
  if (typeof input.text !== 'string' || !input.text) throw Object.assign(new Error('text required'), { status: 400 });
  if (input.text.split(/\r?\n/, 1)[0] !== `[wc:follow-update ${input.submit_id}]`) {
    throw Object.assign(new Error('follow_update text must start with [wc:follow-update <submit_id>]'), { status: 400 });
  }
  if (!Number.isInteger(input.pane_generation) || input.pane_generation < 1) throw Object.assign(new Error('pane_generation required'), { status: 400 });
  if (typeof input.session_instance !== 'string' || !input.session_instance) throw Object.assign(new Error('session_instance required'), { status: 400 });
  if (typeof input.account !== 'string' || !input.account) throw Object.assign(new Error('account required'), { status: 400 });
  if (input.deadline !== undefined && !Number.isFinite(input.deadline)) throw Object.assign(new Error('deadline must be finite'), { status: 400 });

  await readReceiptEvidence(service, name, input.submit_id, adapters, defaultAccount);
  const result = await service.withSessionLock(name, () => service.withHookLock(name, async () => {
    const session = service.managed(name);
    service.assertSuccessionOpen?.(session.thread_id);
    service.assertSuccessionInput?.(session);
    const adapter = adapters[session.cli];
    const manifest = service.manifestFor(session.cli);
    if (!isLeadInputEligible(session, manifest, adapter) || !session.project_lead) {
      throw Object.assign(new Error('consultation unsupported'), { status: 501 });
    }
    if (session.follow_update_protocol !== 1) {
      throw Object.assign(new Error('session does not support follow_update_protocol'), { status: 409 });
    }
    const li = ensureLeadInputState(session);
    if (!li.enrolled) {
      throw Object.assign(new Error('session is not enrolled'), { status: 409 });
    }
    const defaultAcct = defaultAccount(session.cli);
    const currentAccount = session.account || defaultAcct;
    const currentGen = session.pane_generation || 1;
    if (input.session_instance !== session.session_instance || input.pane_generation !== currentGen) {
      throw Object.assign(new Error('stale pane identity'), { status: 409 });
    }
    if (input.account !== currentAccount) {
      throw Object.assign(new Error('account mismatch'), { status: 409 });
    }
    if (input.deadline !== undefined && Date.now() >= input.deadline) {
      throw Object.assign(new Error('consultation deadline expired'), { status: 409 });
    }
    if (archiveInputClosed(service, session.thread_id)) {
      throw Object.assign(new Error('thread is archiving'), { status: 409 });
    }

    const fp = fingerprintText(li.enrollment_id, input.text);
    const nowIso = () => new Date().toISOString();
    const prior = Object.hasOwn(li.receipts, input.submit_id) ? li.receipts[input.submit_id] : null;
    let isRetryBuffered = false;
    if (prior) {
      if (prior.kind !== 'follow_update' ||
          prior.session_instance !== input.session_instance ||
          prior.pane_generation !== input.pane_generation ||
          prior.account !== input.account ||
          prior.text_fingerprint !== fp) {
        throw Object.assign(new Error('follow_update attempt mismatch'), { status: 409 });
      }
      if (prior.terminal_transferred || service.leadInputVerifying?.has(prior)) {
        return formatReceipt(session, input.submit_id, prior, defaultAcct);
      }
      await reconcileReceiptLocked(service, session, prior, adapter, defaultAcct);
      if (prior.disposition === 'accepted' || prior.disposition === 'queued' || prior.disposition === 'pending' || (prior.disposition === 'buffered' && prior.enter_attempted)) {
        await service.persistSessions();
        return formatReceipt(session, input.submit_id, prior, defaultAcct);
      }
      if (prior.disposition === 'buffered' && !prior.enter_attempted) {
        const pane = safePane(service, name);
        const composer = pane !== null ? await getComposer(session, adapter, pane, service) : null;
        if (composer?.focused && typeof composer.draft === 'string' && composer.draft === input.text) {
          isRetryBuffered = true;
        }
      }
    }

    if (session.end_reason || session.status !== 'ready' || session.compacting || session.prompt_open || session.active_switch) {
      throw Object.assign(new Error('session is not ready for consultation'), { status: 409 });
    }
    if (owningReceipt(session, input.submit_id) || hasUnsettledLeadInput(session, { excludeId: input.submit_id }) || session.managed_turn?.in_flight) {
      throw Object.assign(new Error('pane owned by enrolled operation'), { status: 409 });
    }
    const pane = safePane(service, name);
    if (pane === null) throw Object.assign(new Error('pane unavailable'), { status: 409 });
    const turnState = await getTurnState(session, adapter, pane, li);
    if (session.turn_active || turnState.turn_state === 'active') {
      throw Object.assign(new Error('session is not idle'), { status: 409 });
    }

    assertTypingAvailable(service, session);
    const composer = await getComposer(session, adapter, pane, service);
    assertSafeResume(service, session, composer);
    if (!isRetryBuffered && (!composer || !composer.focused || !composer.empty)) {
      throw Object.assign(new Error('composer is not empty or focused'), { status: 409 });
    }

    service.submitting ||= new Set();
    if (service.submitting.has(name)) {
      throw Object.assign(new Error('submission already in progress'), { status: 409 });
    }
    service.submitting.add(name);
    try {
      const boundary = await getBoundary(session, adapter, pane);
      const rec = prior || {
        id: input.submit_id,
        attempt_id: crypto.randomUUID(),
        kind: 'follow_update',
        initial_intent: 'ordinary',
        intent: 'ordinary',
        session_instance: session.session_instance,
        pane_generation: currentGen,
        account: currentAccount,
        text_fingerprint: fp,
        text: input.text,
        disposition: 'pending',
        permanent: false,
        reason: null,
        boundary,
        turn_id: null,
        turn_state: null,
        transcript_record: null,
        completion: null,
        completion_applied: false,
        paste_attempted: false,
        paste_succeeded: false,
        paste_possible: false,
        enter_attempted: false,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      rec.disposition = 'pending';
      rec.permanent = false;
      rec.reason = null;
      rec.text = input.text;
      if (boundary !== null) rec.boundary = boundary;
      rec.updated_at = nowIso();
      // Persist binding and fence before paste.
      li.receipts[input.submit_id] = rec;
      await service.persistSessions();

      const markNoEffect = async (reason) => {
        rec.disposition = 'no_effect';
        rec.permanent = true;
        rec.reason = reason;
        rec.enter_attempted = false;
        delete rec.text;
        rec.updated_at = nowIso();
        await service.leadTerminal?.clearOwnedDraftLocked?.(session, input.submit_id);
        await service.persistSessions();
        return formatReceipt(session, input.submit_id, rec, defaultAcct);
      };

      if (!isRetryBuffered) {
        const prePasteBlock = liveSubmitBlock(service, session, input, name, adapter, { enter: false, defaultAcct });
        if (prePasteBlock) return await markNoEffect(`${prePasteBlock}_before_paste`);
        if (archiveInputClosed(service, session.thread_id)) return await markNoEffect('archive_before_paste');
        const buffer = `wc-${crypto.randomUUID()}`;
        if (!service.tmux(['load-buffer', '-b', buffer, '-'], { input: input.text }).ok) {
          return await markNoEffect('tmux_buffer_failed');
        }
        rec.paste_attempted = true;
        rec.paste_possible = true;
        if (!service.tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', name]).ok) {
          service.tmux(['delete-buffer', '-b', buffer]);
          const checkPane = safePane(service, name);
          const checkComposer = checkPane !== null ? await getComposer(session, adapter, checkPane, service) : null;
          if (checkComposer?.focused && checkComposer.empty) return await markNoEffect('tmux_paste_failed');
          rec.disposition = 'buffered';
          rec.reason = 'tmux_paste_uncertain';
          rec.updated_at = nowIso();
          await service.persistSessions();
          return formatReceipt(session, input.submit_id, rec, defaultAcct);
        }
        rec.paste_succeeded = true;
        if ((service.pasteSettleMs ?? 50) > 0) {
          await new Promise(resolve => setTimeout(resolve, service.pasteSettleMs ?? 50));
        }
        const postPastePane = safePane(service, name);
        const postPasteComposer = postPastePane !== null ? await getComposer(session, adapter, postPastePane, service) : null;
        if (!postPasteComposer || !postPasteComposer.focused || (postPasteComposer.empty && !postPasteComposer.pasteIndicator)) {
          rec.disposition = 'buffered';
          rec.reason = !postPasteComposer?.focused ? 'focus_lost_after_paste' : 'paste_unconfirmed';
          rec.updated_at = nowIso();
          await service.persistSessions();
          return formatReceipt(session, input.submit_id, rec, defaultAcct);
        }
        rec.disposition = 'buffered';
        rec.updated_at = nowIso();
        await service.persistSessions();
      }

      const preEnterBoundaryPane = safePane(service, name);
      const enterBoundary = await getBoundary(session, adapter, preEnterBoundaryPane);
      if (enterBoundary !== null) rec.boundary = enterBoundary;
      rec.enter_attempted = true;
      rec.disposition = 'pending';
      rec.updated_at = nowIso();
      await service.leadTerminal?.setOwnedDraftLocked?.(session, {
        receipt_id: input.submit_id,
        draft_text: input.text,
        possible_enter: true,
      });
      await service.persistSessions();

      const preEnterPane = safePane(service, name);
      if (preEnterPane !== null && service.leadTerminal?.observePaneLocked) {
        await service.leadTerminal.observePaneLocked(session, preEnterPane, adapter);
      }
      const preEnterComposer = preEnterPane !== null ? await getComposer(session, adapter, preEnterPane, service) : null;
      const composerOkForEnter = isRetryBuffered
        ? Boolean(preEnterComposer?.focused && typeof preEnterComposer.draft === 'string' && preEnterComposer.draft === input.text)
        : Boolean(preEnterComposer?.focused && (!preEnterComposer.empty || preEnterComposer.pasteIndicator));
      const promptActive = Boolean(session.prompt_open || session.lead_terminal?.active_prompt);
      const bufferWithoutEnter = async reason => {
        rec.enter_attempted = false;
        rec.disposition = 'buffered';
        rec.reason = reason;
        rec.updated_at = nowIso();
        await service.leadTerminal?.setOwnedDraftLocked?.(session, {
          receipt_id: input.submit_id,
          draft_text: input.text,
          possible_enter: false,
        });
        await service.persistSessions();
        return formatReceipt(session, input.submit_id, rec, defaultAcct);
      };
      if (session.end_reason || session.status !== 'ready' || promptActive || session.compacting || !composerOkForEnter) {
        return await bufferWithoutEnter(promptActive ? 'prompt_open_before_enter'
          : (!preEnterComposer?.focused ? 'focus_lost_before_enter' : 'draft_unverified_before_enter'));
      }
      const finalEnterBlock = liveSubmitBlock(service, session, input, name, adapter, { enter: true, retry: isRetryBuffered, defaultAcct });
      if (finalEnterBlock) return await bufferWithoutEnter(`${finalEnterBlock}_before_enter`);
      if (archiveInputClosed(service, session.thread_id)) return await bufferWithoutEnter('archive_before_enter');

      const evidenceOnlyEnter = Boolean(adapter?.leadInputEnterEvidenceOnly);
      let enterOk;
      try {
        enterOk = service.tmux(['send-keys', '-t', name, 'Enter']).ok;
      } catch (error) {
        if (!evidenceOnlyEnter) throw error;
        enterOk = false;
      }
      if (!enterOk) {
        if (!evidenceOnlyEnter) {
          const postFailPane = safePane(service, name);
          const postFailComposer = postFailPane !== null ? await getComposer(session, adapter, postFailPane, service) : null;
          const stillBuffered = Boolean(postFailComposer && (
            (isRetryBuffered && postFailComposer.draft === input.text) ||
            (!isRetryBuffered && (!postFailComposer.empty || postFailComposer.pasteIndicator))
          ));
          if (stillBuffered) return await bufferWithoutEnter('tmux_enter_failed');
        }
        rec.disposition = 'pending';
        rec.reason = 'tmux_enter_uncertain';
        rec.updated_at = nowIso();
        await service.persistSessions();
        return formatReceipt(session, input.submit_id, rec, defaultAcct);
      }

      service.leadInputVerifying ||= new Set();
      service.leadInputVerifying.add(rec);
      return { verify: { session, rec, adapter, defaultAcct, priorManagedTurn: null } };
    } finally {
      service.submitting.delete(name);
    }
  }));
  if (!result?.verify) return result;
  return verifyLeadInputReceipt(service, name, input.submit_id, input.text, result.verify);
}

async function submitConsultation(service, name, input, { adapters, defaultAccount }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw Object.assign(new Error('invalid consultation body'), { status: 400 });
  }
  if (input.follow_update === true) {
    return submitFollowUpdateConsultation(service, name, input, { adapters, defaultAccount });
  }
  if (typeof input.request_id !== 'string' || !input.request_id) throw Object.assign(new Error('request_id required'), { status: 400 });
  if (typeof input.text !== 'string') throw Object.assign(new Error('text must be a string'), { status: 400 });
  if (!Number.isFinite(input.deadline)) throw Object.assign(new Error('deadline required'), { status: 400 });
  if (!Number.isInteger(input.pane_generation) || input.pane_generation < 1) throw Object.assign(new Error('pane_generation required'), { status: 400 });
  if (typeof input.session_instance !== 'string' || !input.session_instance) throw Object.assign(new Error('session_instance required'), { status: 400 });

  return service.withSessionLock(name, () => service.withHookLock(name, async () => {
    const session = service.managed(name);
    service.assertSuccessionInput?.(session);
    const adapter = adapters[session.cli];
    const manifest = service.manifestFor(session.cli);
    if (!isLeadInputEligible(session, manifest, adapter) || !session.project_lead) {
      throw Object.assign(new Error('consultation unsupported'), { status: 501 });
    }
    const defaultAcct = defaultAccount(session.cli);
    if (input.session_instance !== session.session_instance || input.pane_generation !== (session.pane_generation || 1)) {
      throw Object.assign(new Error('stale pane identity'), { status: 409 });
    }
    if (input.account !== undefined && input.account !== (session.account || defaultAcct)) {
      throw Object.assign(new Error('account mismatch'), { status: 409 });
    }
    if (Date.now() >= input.deadline) {
      throw Object.assign(new Error('consultation deadline expired'), { status: 409 });
    }
    if (archiveInputClosed(service, session.thread_id)) {
      throw Object.assign(new Error('thread is archiving'), { status: 409 });
    }
    if (session.end_reason || session.status !== 'ready' || session.compacting || session.prompt_open || session.active_switch) {
      throw Object.assign(new Error('session is not ready for consultation'), { status: 409 });
    }
    if (hasUnsettledLeadInput(session) || session.managed_turn?.in_flight) {
      throw Object.assign(new Error('pane owned by enrolled operation'), { status: 409 });
    }

    assertTypingAvailable(service, session);
    const pane = safePane(service, name);
    if (pane === null) throw Object.assign(new Error('pane unavailable'), { status: 409 });
    const composer = await getComposer(session, adapter, pane, service);
    assertSafeResume(service, session, composer);

    service.pendingConsultations ||= new Map();
    const prior = service.pendingConsultations.get(name);
    const isSameLiveRetry = Boolean(
      prior &&
      prior.request_id === input.request_id &&
      prior.text === input.text &&
      prior.deadline === input.deadline &&
      Date.now() < prior.deadline &&
      composer?.focused &&
      typeof composer.draft === 'string' &&
      composer.draft === input.text
    );

    if (!isSameLiveRetry) {
      if (!composer || !composer.focused || !composer.empty) {
        throw Object.assign(new Error('composer is not empty or focused'), { status: 409 });
      }
      if (archiveInputClosed(service, session.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
      const buffer = `wc-${crypto.randomUUID()}`;
      if (!service.tmux(['load-buffer', '-b', buffer, '-'], { input: input.text }).ok) {
        throw Object.assign(new Error('tmux buffer failed'), { status: 409 });
      }
      if (!service.tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', name]).ok) {
        service.tmux(['delete-buffer', '-b', buffer]);
        throw Object.assign(new Error('tmux paste failed'), { status: 409 });
      }
      if ((service.pasteSettleMs ?? 50) > 0) {
        await new Promise(resolve => setTimeout(resolve, service.pasteSettleMs ?? 50));
      }
      if (Date.now() >= input.deadline) {
        throw Object.assign(new Error('consultation deadline expired'), { status: 409 });
      }
    }

    service.pendingConsultations.set(name, { request_id: input.request_id, text: input.text, deadline: input.deadline });
    if (archiveInputClosed(service, session.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
    if (!service.tmux(['send-keys', '-t', name, 'Enter']).ok) {
      throw Object.assign(new Error('tmux enter failed'), { status: 409 });
    }
    service.pendingConsultations.delete(name);
    return { ok: true, request_id: input.request_id };
  }));
}

async function prepareCompletionForHook(service, session, event, adapter, { receivedAt = null, deliveryId = null, limitedUntil, defaultAccount, stableIdleTurnId = null, canStageInitialize = false, stoppedReconcile = false, initializeObservation = null }) {
  if (!session?.lead_input) return null;
  const li = ensureLeadInputState(session);
  const sourceId = typeof event.source_id === 'string' && event.source_id ? event.source_id : deliveryId;

  if (sourceId) {
    if (li.retired_candidates?.[sourceId]) {
      return { ignored: true };
    }
    const existing = li.prepared_completions?.[sourceId];
    if (existing) {
      return { replay: true, event: existing.event };
    }
  }

  let comp = null;
  if (typeof adapter?.leadInputCompletion === 'function' && TERMINAL_EVENT_TYPES.has(event.type)) {
    const pane = safePane(service, session.name);
    const resolvedStableIdle = stableIdleTurnId ?? (sourceId ? li.pending_candidates?.[sourceId]?.stable_idle_turn_id ?? null : null);
    comp = await adapter.leadInputCompletion(session, event, buildAdapterState(li, event, resolvedStableIdle), pane);
    if (comp?.disposition === 'continued') {
      if (sourceId) {
        li.retired_candidates[sourceId] = { retired_at: new Date().toISOString(), reason: comp.reason || 'continued' };
      }
      for (const cand of Object.values(li.pending_candidates || {})) {
        if (cand) {
          cand.idle_since_ms = null;
          cand.idle_observations = 0;
          cand.stable_idle_turn_id = null;
        }
      }
      if (sourceId || Object.keys(li.pending_candidates || {}).length > 0) {
        await service.persistSessions();
      }
      return { ignored: true };
    }
    if (comp?.disposition === 'pending') {
      const stageId = sourceId || crypto.randomUUID();
      const prev = li.pending_candidates[stageId];
      if (!prev) {
        li.pending_candidates[stageId] = {
          source_id: stageId,
          event: event.source_id ? event : { ...event, source_id: stageId },
          staged_at: new Date().toISOString(),
          staged_turn_id: event.turn_id ?? comp?.turn_id ?? null,
          idle_since_ms: null,
          idle_observations: 0,
          stable_idle_turn_id: null,
        };
        await service.persistSessions();
      }
      return { deferred: true };
    }
  }

  // A first-turn completion may bind the transcript before any receipt poll has
  // reconciled the unbound initialize submission. Attach that receipt before
  // preparing the completion, or hold the event until evidence is available.
  const defaultAcct = defaultAccount(session.cli);
  await applyInitializeReceiptLocked(service, session, initializeObservation);
  let [initializing] = pendingInitializeReceipts(session, defaultAcct);
  const canObserve = initializing && typeof adapter?.leadInputEvidence === 'function';
  if (canObserve && stoppedReconcile && isPaneDefinitivelyGone(service, session)) {
    // An offline Stop must settle before pane-loss finalization. The absent
    // pane cannot admit a manual mutation while this terminal evidence is read.
    const stage = snapshotInitializeReceipt(service, session, initializing, adapter, defaultAcct);
    await applyInitializeReceiptLocked(service, session, await observeInitializeReceipt(stage));
    [initializing] = pendingInitializeReceipts(session, defaultAcct);
  }
  if (initializing) {
    const stageId = sourceId || crypto.randomUUID();
    li.pending_candidates[stageId] ||= {
      source_id: stageId, event: event.source_id ? event : { ...event, source_id: stageId },
      staged_at: new Date().toISOString(), staged_turn_id: event.turn_id ?? comp?.turn_id ?? null,
      idle_since_ms: null, idle_observations: 0, stable_idle_turn_id: null,
    };
    await service.persistSessions();
    return { deferred: true, sourceId: stageId,
      initializeStage: canStageInitialize && canObserve
        ? snapshotInitializeReceipt(service, session, initializing, adapter, defaultAcct) : null };
  }

  const resolvedDeliveryId = deliveryId || crypto.randomUUID();
  const compTurnId = comp?.turn_id ?? event.turn_id ?? null;
  let matchedReceipts = [];
  if (compTurnId !== null && compTurnId !== undefined) {
    matchedReceipts = Object.values(li.receipts || {}).filter(
      r => r && !r.terminal_transferred && r.turn_id !== null && r.turn_id !== undefined && String(r.turn_id) === String(compTurnId)
    );
  } else if (!comp?.predecessor && comp?.disposition !== 'ambiguous' && comp?.disposition !== 'unattributed') {
    const activeReceipts = Object.values(li.receipts || {}).filter(r => r && !r.terminal_transferred && r.disposition === 'accepted' && r.turn_state !== 'ended');
    if (activeReceipts.length === 1) matchedReceipts = [activeReceipts[0]];
  }
  const matchedReceipt = matchedReceipts[0] || null;

  const anchorRaw = event.observed_at || event.source_evidence?.observed_at || comp?.observed_at || receivedAt;
  const anchorParsed = typeof anchorRaw === 'string' ? Date.parse(anchorRaw) : anchorRaw;
  const anchorMs = Number.isFinite(anchorParsed) ? anchorParsed : Date.now();

  let reading = comp?.reading || event.source_evidence?.reading || event.reading || null;
  if (reading) {
    const { reached, ...rest } = reading;
    rest.account ||= session.account || defaultAccount(session.cli);
    if (reached && !rest.limited_until) {
      rest.limited_until = limitedUntil(rest, anchorMs);
    }
    reading = rest;
  }

  const extra = {};
  if (matchedReceipt) {
    extra.receipt_turn_id = matchedReceipt.turn_id || compTurnId;
  } else if (compTurnId) {
    extra.receipt_turn_id = compTurnId;
  }
  extra.delivery_id = resolvedDeliveryId;
  if (reading) extra.reading = reading;
  if (comp?.limited_until || event.source_evidence?.limited_until) {
    extra.limited_until = comp?.limited_until || event.source_evidence.limited_until;
  } else if (event.type === 'limit-hit') {
    extra.limited_until = event.limited_until || limitedUntil(reading || null, anchorMs);
  }

  return {
    prepared: true,
    sourceId,
    compTurnId,
    matchedReceipt,
    matchedReceipts,
    extra,
    commitPrepared(forwarded, { applyExtra } = {}) {
      if (sourceId) delete li.pending_candidates[sourceId];
      for (const rec of matchedReceipts) {
        rec.turn_state = 'ended';
        rec.completion_applied = true;
        delete rec.text;
        if (li.active_turn_id === rec.turn_id) li.active_turn_id = null;
        rec.completion = forwarded;
      }
      if (compTurnId && li.active_turn_id === compTurnId) {
        li.active_turn_id = null;
      }
      if (typeof applyExtra === 'function') applyExtra();
      if (sourceId) {
        li.prepared_completions[sourceId] = {
          delivery_id: forwarded.delivery_id || resolvedDeliveryId,
          turn_end_seq: forwarded.turn_end_seq ?? null,
          event: forwarded,
          prepared_at: new Date().toISOString(),
        };
      }
    },
  };
}

async function isSessionObservablyIdle(service, session, adapter) {
  if (!session || session.status !== 'ready' || session.end_reason || session.compacting || session.prompt_open || service.submitting?.has(session.name)) {
    return false;
  }
  const pane = safePane(service, session.name);
  if (pane === null) return false;
  if (typeof adapter?.leadInputTurn === 'function') {
    try {
      const turn = await adapter.leadInputTurn(session, pane, buildAdapterState(ensureLeadInputState(session)));
      if (turn?.turn_state === 'ended') return true;
      if (turn?.turn_state === 'active') return false;
    } catch {
      return false;
    }
  }
  if (typeof adapter?.observeTerminalState === 'function') {
    try {
      const obs = adapter.observeTerminalState(session, pane);
      if (obs?.run?.active === true || obs?.focus === 'prompt' || obs?.focus === 'modal') return false;
      if (obs?.focus === 'composer' && obs?.composer?.found && obs?.composer?.idle_footer !== false) return true;
    } catch {
      return false;
    }
  }
  return Boolean(service.readyText?.(session, pane));
}

async function revisitPendingCandidates(service, session, { adapter = null } = {}) {
  const li = session?.lead_input;
  if (!li || !li.pending_candidates) return false;
  const entries = Object.entries(li.pending_candidates).sort((a, b) => {
    const ta = Date.parse(a[1]?.staged_at || 0) || 0;
    const tb = Date.parse(b[1]?.staged_at || 0) || 0;
    return ta - tb;
  });
  if (!entries.length) return false;
  let changed = false;
  const nowMs = Date.now();
  const graceMs = service.idleTurnGraceMs ?? 20_000;
  const idleNow = adapter ? await isSessionObservablyIdle(service, session, adapter) : null;
  for (const [stageId, entry] of entries) {
    if (!entry?.event) { delete li.pending_candidates[stageId]; changed = true; continue; }
    if (idleNow !== null) {
      const candidateTurn = entry.staged_turn_id ?? entry.event.turn_id ?? null;
      const newerTurnActive = Boolean(
        li.active_turn_id &&
        candidateTurn !== null &&
        String(li.active_turn_id) !== String(candidateTurn)
      );
      if (idleNow && !newerTurnActive) {
        if (!Number.isFinite(entry.idle_since_ms)) {
          entry.idle_since_ms = nowMs;
          entry.idle_observations = 1;
          changed = true;
        } else {
          entry.idle_observations = (entry.idle_observations || 0) + 1;
          changed = true;
        }
        if (entry.idle_observations >= 2 && (nowMs - entry.idle_since_ms) >= graceMs) {
          const resolvedTurn = candidateTurn ?? li.active_turn_id ?? `turn:${stageId}`;
          if (entry.stable_idle_turn_id !== resolvedTurn) {
            entry.stable_idle_turn_id = resolvedTurn;
            changed = true;
          }
        }
      } else if (entry.idle_since_ms !== null || entry.idle_observations || entry.stable_idle_turn_id !== null) {
        entry.idle_since_ms = null;
        entry.idle_observations = 0;
        entry.stable_idle_turn_id = null;
        changed = true;
      }
    }
    const res = await service.hook(session.name, entry.event, {
      spooled: true,
      receivedAt: entry.staged_at || null,
      deliveryId: entry.event.delivery_id || stageId,
      lockHeld: true,
      stableIdleTurnId: entry.stable_idle_turn_id ?? null,
    });
    if (res?.deferred) continue;
    delete li.pending_candidates[stageId];
    changed = true;
    if (res?.ok && res.event) {
      await service.spool('events', res.event);
    }
  }
  if (changed) await service.persistSessions();
  return changed;
}

// An unattributed genuine candidate may belong to this turn; a distinct coordinate cannot.
function hasApplicablePendingCandidate(session, turnId) {
  return Object.values(session?.lead_input?.pending_candidates || {}).some(candidate => {
    if (!candidate?.event || candidate.event.implicit || candidate.event.synthetic) return false;
    const candidateTurn = candidate.staged_turn_id ?? candidate.event.turn_id ?? null;
    return candidateTurn === null || turnId === null || turnId === undefined || String(candidateTurn) === String(turnId);
  });
}

function preparedGenuineCompletion(session, turnId) {
  return Object.values(session?.lead_input?.prepared_completions || {}).find(item => {
    const event = item?.event;
    return event && !event.implicit && !event.synthetic && turnId != null &&
      String(event.receipt_turn_id ?? event.turn_id ?? '') === String(turnId);
  })?.event || null;
}

async function hasSpooledEvent(service, kind, matches) {
  const dir = path.join(service.stateDir, 'spool', kind);
  try {
    for (const file of await fs.readdir(dir)) {
      if (!file.endsWith('.json')) continue;
      const body = await fs.readFile(path.join(dir, file), 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (body && matches(JSON.parse(body))) return true;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') return true;
  }
  return false;
}

function hasRawStructuredStop(service, session) {
  return hasSpooledEvent(service, 'structured-hooks', event => event.session === session.name);
}

async function hasPendingStopCompletion(service, session, turnId = null) {
  if (Object.keys(session.lead_input?.pending_candidates || {}).length
      || Object.keys(session.structured_stops || {}).length) return true;
  if (session.hook_transport === 'structured-stop') {
    if (Object.values(session.structured_completions || {}).some(entry => !entry.acknowledged
        && (turnId == null || entry.event?.receipt_turn_id === turnId))) return true;
    if (await hasRawStructuredStop(service, session)) return true;
  }
  return hasSpooledEvent(service, 'events', event => {
    if (event.session !== session.name || !TERMINAL_EVENT_TYPES.has(event.type)) return false;
    const eventTurn = event.receipt_turn_id ?? event.turn_id;
    return event.prepared !== true || turnId == null || eventTurn == null || String(eventTurn) === String(turnId);
  });
}

function needsEndedReceiptSettlement(rec) {
  return rec?.disposition === 'accepted' && rec.turn_state === 'ended'
    && !rec.completion && rec.no_completion_due !== true;
}

function settleStoppedReceipt(li, rec, now = new Date().toISOString()) {
  rec.turn_state = 'ended';
  rec.no_completion_due = true;
  rec.reason ||= 'pane_stopped';
  delete rec.text;
  rec.updated_at = now;
  if (li.active_turn_id === rec.turn_id) li.active_turn_id = null;
}

// Caller holds the session and hook locks, before the first manual mutation.
async function transferForManualLocked(service, session) {
  const li = ensureLeadInputState(session);
  let changed = false;
  for (const rec of Object.values(li.receipts)) {
    if (!rec || rec.terminal_transferred || !['pending', 'buffered'].includes(rec.disposition)) continue;
    if (!rec.paste_possible && !rec.paste_succeeded && !rec.enter_attempted) continue;
    rec.terminal_transferred = true;
    rec.updated_at = new Date().toISOString();
    await service.leadTerminal?.clearOwnedDraftLocked?.(session, rec.id);
    changed = true;
  }
  if (changed) await service.persistSessions();
  return changed;
}

async function finalizeOnStop(service, session, { adapter = null, stopConfirmed = true } = {}) {
  if (!session?.lead_input) return false;
  const li = ensureLeadInputState(session);
  let changed = false;
  const now = new Date().toISOString();
  for (const rec of Object.values(li.receipts || {})) {
    if (!rec || rec.terminal_transferred) continue;
    if (rec.disposition === 'buffered' && !rec.enter_attempted) {
      rec.disposition = 'unsent';
      rec.permanent = true;
      rec.reason = 'pane_stopped_unsubmitted';
      delete rec.text;
      rec.updated_at = now;
      await service.leadTerminal?.clearOwnedDraftLocked?.(session, rec.id);
      changed = true;
    } else if (rec.disposition === 'accepted'
        && (rec.turn_state !== 'ended'
          || (session.hook_transport !== 'structured-stop' && needsEndedReceiptSettlement(rec)))) {
      let noCompletionDue = stopConfirmed;
      if (adapter?.turnPoller && (!session.source_transcript || !session.kimi_log_id)) {
        noCompletionDue = false;
      }
      if (!noCompletionDue || await hasPendingStopCompletion(service, session, rec.turn_id)) continue;
      settleStoppedReceipt(li, rec, now);
      changed = true;
    }
  }
  return changed;
}

module.exports = {
  ensureLeadInputState,
  isLeadInputEligible,
  isEnrolled,
  hasUnsettledLeadInput,
  isFollowUpdateFenced,
  markLegacyPromptObserved,
  markLegacyPromptCleared,
  markLegacyClearAcknowledged,
  getLeadInputStatus,
  enrollLeadInput,
  submitLeadInput,
  getLeadInputReceipt,
  finalizeLeadInputReceipt,
  submitConsultation,
  prepareCompletionForHook,
  initializeBindingMatches,
  observeInitializeReceipt,
  refreshPendingInitializeReceipt,
  revisitPendingCandidates,
  hasApplicablePendingCandidate,
  preparedGenuineCompletion,
  finalizeOnStop,
  transferForManualLocked,
  buildAdapterState,
};
