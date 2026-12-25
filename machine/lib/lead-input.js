'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const ownPaste = require('./own-paste');
const handoffFile = require('./handoff-file');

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

// A provider's queue attachment records custody, not input consumption.
// Accepted evidence is useful here only when the connector located the input.
function hasFollowInputProof(rec) {
  const record = rec?.transcript_record;
  return Number.isInteger(record?.offset) && record.offset >= 0
    && (record.type !== 'queued_command' || Number.isInteger(record.inline_request_offset));
}

function hasBoundQueueDiscard(rec, ev) {
  const bound = rec?.transcript_record;
  const observed = ev?.transcript_record;
  if (rec?.kind !== 'follow_update' || hasFollowInputProof(rec)
      || ev?.disposition !== 'unsent' || ev.reason !== 'queued_discarded'
      || observed?.type !== 'queued_command'
      || !Number.isSafeInteger(observed.offset) || observed.offset < 0
      || !Number.isSafeInteger(observed.end_offset) || observed.end_offset <= observed.offset) return false;
  if (bound != null) {
    return bound.type === 'queued_command'
      && bound.offset === observed.offset && bound.end_offset === observed.end_offset
      && bound.queued_id === observed.queued_id;
  }
  const savedBoundary = rec.boundary;
  const boundary = savedBoundary?.kind === 'absent' ? ev.boundary : savedBoundary;
  if (savedBoundary?.kind === 'absent' && (boundary?.cli_session_id !== savedBoundary.cli_session_id
      || boundary?.account !== rec.account)) return false;
  return Boolean(rec.attempt_id && rec.enter_attempted && boundary?.kind === 'file'
    && typeof boundary.file === 'string' && boundary.file
    && Number.isSafeInteger(boundary.dev) && Number.isSafeInteger(boundary.ino)
    && Number.isSafeInteger(boundary.offset) && boundary.offset >= 0
    && observed.offset >= boundary.offset);
}

function formatFollowUpdate(rec) {
  if (!rec) return { state: 'uncertain', turn_ended: false };
  if (rec.disposition === 'accepted' && hasFollowInputProof(rec)) {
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
    ...(rec?.kind === 'follow_update' ? { follow_update: formatFollowUpdate(rec) } : {}),
    ...(rec?.terminal_transferred ? { terminal_transferred: true } : {}),
    ...(rec?.handoff ? { handoff: { id, state: handoffFile.readState(rec) } } : {}),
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

function activeFollowUpdateReceipts(session, { excludeId = null } = {}) {
  const active = [];
  for (const rec of Object.values(session?.lead_input?.receipts || {})) {
    if (!rec || rec.kind !== 'follow_update' || rec.terminal_transferred || (excludeId && rec.id === excludeId)) continue;
    if (rec.disposition === 'pending' || rec.disposition === 'queued'
        || (rec.disposition === 'buffered' && rec.enter_attempted)
        || (rec.disposition === 'accepted' && (!hasFollowInputProof(rec) || rec.turn_state !== 'ended'))) {
      active.push({ kind: 'enrolled', rec });
    }
  }
  for (const rec of Object.values(session?.follow_updates || {})) {
    if (!rec || (excludeId && rec.id === excludeId)) continue;
    if (rec.fenced) active.push({ kind: 'legacy', rec });
  }
  return active;
}

function isFollowUpdateFenced(session, { excludeId = null } = {}) {
  if (!session) return false;
  if (session.follow_update_recovery_stop) return true;
  return activeFollowUpdateReceipts(session, { excludeId }).length > 0;
}

async function followUpdateFenceMode(session, { service = null, adapters = null, defaultAccount = null } = {}) {
  if (!session) return { mode: 'none', submit_id: null };
  if (session.transport === 'native' && session.project_lead) {
    const closed = { mode: 'read-only', submit_id: null };
    const owners = service?.nativeOwners;
    const handle = owners?.owners.get(session.name);
    if (session.follow_update_recovery_stop || !handle || !owners.matches(handle, session)) return closed;
    const state = await owners.inspect(handle.launch).catch(() => null);
    if (state?.process !== 'running') return closed;
    if (!state.follow) return { mode: 'none', submit_id: null };
    return { mode: state.follow.confirmed && state.follow.mode === 'delegated' ? 'delegated' : 'read-only',
      submit_id: state.follow.id };
  }
  const active = activeFollowUpdateReceipts(session);
  if (session.follow_update_recovery_stop) {
    return { mode: 'read-only', submit_id: session.follow_update_recovery_stop.submit_id || active[0]?.rec?.id || null };
  }
  if (active.length === 0) return { mode: 'none', submit_id: null };
  if (active.length > 1) return { mode: 'read-only', submit_id: active[0].rec.id || null };
  const { kind, rec } = active[0];
  const submitId = rec.id || null;
  if (rec.follow_update_delegated !== true) {
    return { mode: 'read-only', submit_id: submitId };
  }
  if (kind === 'enrolled') {
    if (rec.disposition === 'accepted' && hasFollowInputProof(rec) && rec.turn_state !== 'ended') {
      return { mode: 'delegated', submit_id: submitId };
    }
    if (service && adapters && defaultAccount && (rec.disposition === 'pending' || rec.disposition === 'queued' || (rec.disposition === 'accepted' && !hasFollowInputProof(rec)))) {
      try {
        await readReceiptEvidence(service, session.name, rec.id, adapters, defaultAccount);
      } catch {}
      const updated = session.lead_input?.receipts?.[rec.id];
      if (!updated || updated.terminal_transferred || updated.disposition === 'unsent' || updated.disposition === 'no_effect'
          || (updated.disposition === 'accepted' && hasFollowInputProof(updated) && updated.turn_state === 'ended')) {
        return { mode: 'none', submit_id: null };
      }
      if (updated.disposition === 'accepted' && hasFollowInputProof(updated) && updated.turn_state !== 'ended') {
        return { mode: 'delegated', submit_id: submitId };
      }
    }
    return { mode: 'read-only', submit_id: submitId };
  }
  if (rec.state === 'consumed' && !rec.turn_ended) {
    return { mode: 'delegated', submit_id: submitId };
  }
  if (service && adapters && rec.state === 'uncertain') {
    try {
      const adapter = adapters[session.cli];
      const ev = await service.checkFollowUpdateEvidence(session, rec, adapter);
      if (ev?.consumed) {
        await service.withSessionLock(session.name, () => service.withHookLock(session.name, async () => {
          if (session.follow_updates?.[rec.id] === rec && rec.state === 'uncertain') {
            rec.state = 'consumed';
            rec.turn_ended = Boolean(ev.turn_ended);
            rec.fenced = !rec.turn_ended;
            if (ev.transcript_path) rec.transcript_path = ev.transcript_path;
            if (rec.turn_ended) delete rec.text;
            rec.updated_at = new Date().toISOString();
            await service.persistSessions();
          }
        }));
        if (rec.turn_ended) return { mode: 'none', submit_id: null };
        if (rec.state === 'consumed' && !rec.turn_ended) return { mode: 'delegated', submit_id: submitId };
      }
    } catch {}
  }
  return { mode: 'read-only', submit_id: submitId };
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

function readClientActivity(service, target) {
  const res = service.tmux?.(['display', '-p', '-t', target, ownPaste.CLIENT_ACTIVITY_FORMAT]);
  return res?.ok ? ownPaste.parseClientActivity(res.stdout) : null;
}

function buildContinuityCurrent(service, session, target) {
  return {
    session_instance: session.session_instance,
    pane_generation: session.pane_generation || 1,
    physical: { server: service.tmuxServer ?? null, target },
    typing_stamp: session.typing_takeover?.stamp ?? null,
    client_activity: readClientActivity(service, target),
  };
}

function buildPasteRecord(service, session, target, landedObservation) {
  return ownPaste.pasteRecord({
    session_instance: session.session_instance,
    pane_generation: session.pane_generation || 1,
    physical: { server: service.tmuxServer ?? null, target },
    typing_stamp: session.typing_takeover?.stamp ?? null,
    client_activity: readClientActivity(service, target),
    landed_observation: landedObservation ?? null,
  });
}

async function observeForOwnPaste(session, adapter, pane, service) {
  if (typeof pane !== 'string') {
    return ownPaste.normalize(null, pane);
  }
  const rawObs = typeof adapter?.observeTerminalState === 'function'
    ? adapter.observeTerminalState(session, pane)
    : null;
  const norm = rawObs ? ownPaste.normalize(rawObs, pane) : null;
  if (typeof adapter?.leadInputComposer === 'function') {
    const comp = await adapter.leadInputComposer(session, pane);
    if (!norm) {
      return {
        readable: pane.trim().length > 0,
        empty: comp?.empty === true,
        focused: comp?.focused === true,
        working: false,
        overlay: false,
        paste_indicator: comp?.pasteIndicator === true,
        text: typeof comp?.draft === 'string' ? comp.draft : null,
      };
    }
    if (comp) {
      return {
        ...norm,
        empty: comp.empty === true,
        focused: comp.focused === true,
        paste_indicator: Boolean(comp.pasteIndicator || norm.paste_indicator),
        text: typeof comp.draft === 'string' ? comp.draft : norm.text,
      };
    }
  }
  if (norm) return norm;
  const comp = await getComposer(session, adapter, pane, service);
  return {
    readable: pane.trim().length > 0,
    empty: comp?.empty === true,
    focused: comp?.focused === true,
    working: false,
    overlay: false,
    paste_indicator: comp?.pasteIndicator === true,
    text: typeof comp?.draft === 'string' ? comp.draft : null,
  };
}

function observeSyncForOwnPaste(session, adapter, pane) {
  if (typeof pane !== 'string') return ownPaste.normalize(null, pane);
  const rawObs = typeof adapter?.observeTerminalState === 'function'
    ? adapter.observeTerminalState(session, pane)
    : null;
  return rawObs ? ownPaste.normalize(rawObs, pane) : null;
}

function ownPasteTimings(service) {
  return {
    settleMs: service.handoffSettleMs ?? 1500,
    timeoutMs: service.pasteLandTimeoutMs ?? 3000,
    stableMs: service.pasteStableMs ?? 150,
    pollMs: service.pastePollMs ?? 100,
  };
}

function isTakeoverBroken(contRes, rec) {
  return rec?.reason === 'held_takeover'
    || contRes?.reason === 'typed'
    || contRes?.reason === 'client_keys';
}

// Synchronous live-pane recapture used at the final checkpoints. Nothing here
// awaits: callers run it with no await between it and the pane command. It
// refuses a stale pane instance, generation or account the same way before paste
// and before Enter. For an adapter that opts into evidence-only Enter handling
// the whole composer is rechecked, not only the modal reasons.
function liveSubmitBlock(service, session, input, name, adapter, { enter = false, retry = false, defaultAcct = null, pasteRecord = null } = {}) {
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
  const gate = service.leadTerminal.checkComposerForEnterLocked?.(session, pane, adapter, { allowPasteIndicator: true });
  if (gate && !gate.ok) {
    const reason = gate.reason || 'draft_unverified';
    if (OVERLAY_REASONS.has(reason)) return reason;
    if (!adapter?.leadInputEnterEvidenceOnly) return null;
    return reason;
  }
  const obs = observeSyncForOwnPaste(session, adapter, pane);
  if (obs && ownPaste.contradicts(obs.text, input.text)) {
    return 'draft_unverified';
  }
  if (pasteRecord) {
    const cont = ownPaste.continuity(buildContinuityCurrent(service, session, name), pasteRecord);
    if (!cont.ok) return cont.reason || 'continuity_lost';
  }
  return null;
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

  if (rec.disposition === 'pending' || rec.disposition === 'buffered' || rec.disposition === 'queued' ||
      (rec.kind === 'follow_update' && rec.disposition === 'accepted' && !hasFollowInputProof(rec))) {
    if (evidence) {
      const ev = evidence;
      if (ev && ev.disposition && (ev.disposition !== rec.disposition ||
          (rec.kind === 'follow_update' && ev.disposition === 'accepted' && !hasFollowInputProof(rec)))) {
        if (ev.disposition === 'accepted' && (rec.kind !== 'follow_update' || hasFollowInputProof(ev))) {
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
        } else if (hasBoundQueueDiscard(rec, ev) || (ev.disposition === 'unsent' && rec.disposition === 'pending' && !rec.enter_attempted && !rec.paste_possible)) {
          rec.disposition = 'unsent';
          rec.permanent = true;
          rec.reason = ev.reason || 'confirmed_unsent';
          if (ev.reason === 'queued_discarded') rec.transcript_record = ev.transcript_record;
          if (ev.boundary !== undefined) rec.boundary = ev.boundary;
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
      if (rec.handoff) rec.handoff.state ||= handoffFile.readState(rec);
      rec.completion = rec.handoff && !prepared.event.handoff ? { ...prepared.event, handoff: { id: rec.id, state: rec.handoff.state } } : prepared.event;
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
      handoff: 1,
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
        handoff: 1,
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
      handoff: 1,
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
      if (phase === 'evidence' && (!( ['pending', 'buffered', 'queued'].includes(rec.disposition) ||
        (rec.kind === 'follow_update' && rec.disposition === 'accepted' && !hasFollowInputProof(rec))) || typeof adapter?.leadInputEvidence !== 'function')) return null;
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

async function observeInitializeReceipt(stage, stopped = undefined) {
  if (!stage) return null;
  const { adapter, sessionSnapshot, receiptSnapshot, pane } = stage;
  const receipt = structuredClone(receiptSnapshot);
  const evidence = await adapter.leadInputEvidence(sessionSnapshot, receipt, pane, stopped);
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
  if (input.handoff !== undefined && input.handoff !== 1) throw Object.assign(new Error('invalid handoff flag'), { status: 400 });
  if (input.handoff === 1 && !['initialize', 'context'].includes(input.kind)) {
    throw Object.assign(new Error('handoff requires a context message'), { status: 400 });
  }
  if (input.handoff === 1 && !handoffFile.isContextMessage(input.text)) {
    throw Object.assign(new Error('handoff requires a context message'), { status: 400 });
  }
  if (input.kind === 'follow_update') {
    if (input.intent !== 'ordinary') throw Object.assign(new Error('follow_update requires ordinary intent'), { status: 400 });
    if (!input.text || input.text.split(/\r?\n/, 1)[0] !== `[wc:follow-update ${input.id}]`) {
      throw Object.assign(new Error('follow_update text must start with [wc:follow-update <id>]'), { status: 400 });
    }
  }

  await readReceiptEvidence(service, name, input.id, adapters, defaultAccount);
  const result = await service.withSessionLock(name, () => service.withHookLock(name, async () => {
    const session = service.managed(name);
    service.assertSuccessionInput?.(session);
    if (session.follow_update_recovery_stop) {
      throw Object.assign(new Error('session is fenced by follow update recovery'), { status: 409 });
    }
    const adapter = adapters[session.cli];
    const manifest = service.manifestFor(session.cli);
    if (!isLeadInputEligible(session, manifest, adapter)) {
      throw Object.assign(new Error('lead input unsupported'), { status: 501 });
    }
    if (input.kind === 'follow_update') {
      if (!session.project_lead) throw Object.assign(new Error('follow_update is only supported for project leads'), { status: 403 });
      if (!Number.isInteger(session.follow_update_protocol) || session.follow_update_protocol < 1) {
        throw Object.assign(new Error('session does not support follow_update_protocol'), { status: 409 });
      }
      if (input.follow_update_delegated === true && session.follow_update_protocol < 2) {
        throw Object.assign(new Error('session does not support delegated follow_update_protocol v2'), { status: 409 });
      }
    }
    const li = ensureLeadInputState(session);
    if (!li.enrolled) {
      throw Object.assign(new Error('session is not enrolled'), { status: 409 });
    }
    const defaultAcct = defaultAccount(session.cli);
    const currentAccount = session.account || defaultAcct;
    const currentGen = session.pane_generation || 1;
    const key = await service.getManagedTurnKey();
    const originalText = input.text;
    const fp = fingerprintText(key, originalText);
    if (input.kind === 'initialize' && (!input.handoff || Object.hasOwn(li.receipts, input.id))) input = { ...input, text: adapter.firstMessage({ role: session.role, brief: input.text }, path.join(service.stateDir, 'prompts', `${name}.md`), name) };
    const nowIso = () => new Date().toISOString();

    const existing = Object.hasOwn(li.receipts, input.id) ? li.receipts[input.id] : null;
    if (existing) {
      if (existing.session_instance !== input.session_instance ||
          existing.pane_generation !== input.pane_generation ||
          existing.account !== input.account ||
          existing.kind !== input.kind ||
          existing.text_fingerprint !== fp ||
          (input.kind === 'follow_update' && Boolean(existing.follow_update_delegated) !== Boolean(input.follow_update_delegated))) {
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
        ...(input.kind === 'follow_update' ? { follow_update_delegated: Boolean(input.follow_update_delegated) } : {}),
        initial_intent: input.intent,
        intent: input.intent,
        session_instance: input.session_instance,
        pane_generation: input.pane_generation,
        account: input.account,
        text_fingerprint: fp,
        ...(input.handoff === 1 ? { handoff_requested: true } : {}),
        ...(input._handoff ? { handoff: input._handoff } : {}),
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
      if (input._handoff) rec.handoff = input._handoff;
      rec.permanent = permanent;
      rec.reason = reason;
      delete rec.text;
      rec.updated_at = nowIso();
      li.receipts[input.id] = rec;
      await service.persistSessions();
      return formatReceipt(session, input.id, rec, defaultAcct);
    };

    if (input.handoff === 1 && (!existing || existing.handoff_requested === true) && !existing?.handoff) {
      try { handoffFile.parseContextMessage(originalText); }
      catch { return createOrUpdateNoEffect('handoff_invalid', true); }
    }

    if (existing?.handoff) {
      const state = await handoffFile.checkHandoff(existing.handoff);
      if (state !== 'unread') return createOrUpdateNoEffect(state === 'missing' ? 'handoff_missing' : state === 'changed' ? 'handoff_changed' : 'handoff_missing', true);
      input = { ...input, text: existing.handoff.prompt };
      if (input.kind === 'initialize') input.text = adapter.firstMessage({ role: session.role, brief: input.text }, path.join(service.stateDir, 'prompts', `${name}.md`), name);
      input._handoff = existing.handoff;
    }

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

    const isRetryBuffered = existing?.disposition === 'buffered';
    if (isRetryBuffered && Boolean(service.typing?.isActive?.(session) || service.typing?.hasPendingAcquire?.(session))) {
      existing.enter_attempted = false;
      existing.disposition = 'buffered';
      existing.reason = 'held_takeover';
      existing.updated_at = nowIso();
      await service.persistSessions();
      return formatReceipt(session, input.id, existing, defaultAcct);
    }
    assertTypingAvailable(service, session);
    const owner = owningReceipt(session, input.id);
    if (owner || (input.kind === 'follow_update' && hasUnsettledLeadInput(session, { excludeId: input.id }))) {
      return existing?.disposition === 'buffered'
        ? formatReceipt(session, input.id, existing, defaultAcct)
        : createOrUpdateNoEffect('pane_owned_by_receipt', false);
    }

    let pane = safePane(service, name);
    if (pane === null) {
      return existing?.disposition === 'buffered'
        ? formatReceipt(session, input.id, existing, defaultAcct)
        : createOrUpdateNoEffect('pane_unavailable', false);
    }
    if (!isRetryBuffered && await service.dismissSafeOverlay?.(session, name)) {
      pane = safePane(service, name);
      if (pane === null) return createOrUpdateNoEffect('pane_unavailable', false);
    }

    if (input.kind === 'follow_update') {
      const promptActive = Boolean(session.lead_terminal?.active_prompt || adapter?.promptText?.(pane));
      if (promptActive) {
        return existing?.disposition === 'buffered'
          ? formatReceipt(session, input.id, existing, defaultAcct)
          : createOrUpdateNoEffect('prompt_open', false);
      }
      const turn = await getTurnState(session, adapter, pane, li);
      const obsBusy = adapter?.observeTerminalState?.(session, pane)?.run?.active === true;
      const idleBusy = typeof adapter?.idleTurnState === 'function' && (await adapter.idleTurnState(session, pane))?.state === 'busy';
      if (session.managed_turn?.in_flight || session.turn_active || turn.turn_state === 'active' || obsBusy || idleBusy) {
        return existing?.disposition === 'buffered'
          ? formatReceipt(session, input.id, existing, defaultAcct)
          : createOrUpdateNoEffect('session_not_idle', false);
      }
    }

    const composer = await getComposer(session, adapter, pane, service);
    if (!isRetryBuffered) assertSafeResume(service, session, composer);

    let priorManagedTurn = null;
    let pendingManagedBaseline = null;
    if (isRetryBuffered) {
      const pasteRecord = existing.paste_record || session.lead_terminal?.owned_draft?.paste_record || null;
      const obs = await observeForOwnPaste(session, adapter, pane, service);
      const cont = ownPaste.continuity(buildContinuityCurrent(service, session, name), pasteRecord);
      if (isTakeoverBroken(cont, existing)) {
        existing.reason = 'takeover_ended';
        existing.updated_at = nowIso();
        await service.persistSessions();
        return formatReceipt(session, input.id, existing, defaultAcct);
      }
      if (service.leadTerminal?.checkComposerForEnterLocked) {
        const enterGate = service.leadTerminal.checkComposerForEnterLocked(session, pane, adapter, {
          allowPasteIndicator: true,
        });
        if (!enterGate.ok && OVERLAY_REASONS.has(enterGate.reason)) {
          existing.reason = enterGate.reason;
          existing.updated_at = nowIso();
          await service.persistSessions();
          return formatReceipt(session, input.id, existing, defaultAcct);
        }
        if (!enterGate.ok) {
          existing.reason = enterGate.reason || (!obs?.focused ? 'focus_lost' : 'draft_unverified');
          existing.updated_at = nowIso();
          await service.persistSessions();
          return formatReceipt(session, input.id, existing, defaultAcct);
        }
      }
      const landed = Boolean(obs?.readable && obs.focused && !obs.overlay && (!obs.empty || obs.paste_indicator));
      const may = ownPaste.mayEnter({
        settledBefore: true,
        landed,
        continuity: cont,
        visible: obs?.text,
        payload: input.text,
      });
      if (!may.ok) {
        existing.reason = !obs?.focused ? 'focus_lost' : (may.reason === 'foreign_text' || may.reason === 'paste_unconfirmed' ? 'draft_unverified' : may.reason);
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
      const timings = ownPasteTimings(service);
      const settledRes = await ownPaste.settled(
        () => observeForOwnPaste(session, adapter, safePane(service, name), service),
        { settleMs: timings.settleMs, pollMs: timings.pollMs, sendNow: input.intent === 'send_now' },
      );
      if (!settledRes.ok) {
        return createOrUpdateNoEffect(settledRes.detail === 'working' ? 'not_ready' : (settledRes.detail || 'not_ready'), false);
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

    if (input.handoff === 1 && (!existing || existing.handoff_requested === true) && !existing?.handoff) {
      try {
        const saved = await handoffFile.writeHandoff(service.stateDir, name, originalText);
        input = { ...input, text: saved.handoff.prompt, _handoff: saved.handoff };
        if (input.kind === 'initialize') input.text = adapter.firstMessage({ role: session.role, brief: input.text }, path.join(service.stateDir, 'prompts', `${name}.md`), name);
      } catch (error) {
        return createOrUpdateNoEffect(error.message === 'handoff_invalid' ? 'handoff_invalid' : 'handoff_write_failed', true);
      }
    }

    const rec = existing || {
      id: input.id,
      kind: input.kind,
      ...(input.kind === 'follow_update' ? { follow_update_delegated: Boolean(input.follow_update_delegated) } : {}),
      initial_intent: input.intent,
      intent: input.intent,
      session_instance: input.session_instance,
      pane_generation: input.pane_generation,
      account: input.account,
      text_fingerprint: fp,
      ...(input.handoff === 1 ? { handoff_requested: true } : {}),
      ...(input._handoff ? { handoff: input._handoff } : {}),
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
    if (input._handoff) rec.handoff = input._handoff;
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
        const timings = ownPasteTimings(service);
        const landedRes = await ownPaste.pasteLanded(
          () => observeForOwnPaste(session, adapter, safePane(service, name), service),
          { timeoutMs: timings.timeoutMs, stableMs: timings.stableMs, pollMs: timings.pollMs },
        );
        const postPastePane = safePane(service, name);
        rec.paste_succeeded = true;
        rec.paste_record = buildPasteRecord(service, session, name, landedRes.observation);
        const postPasteGate = postPastePane !== null
          ? service.leadTerminal?.checkComposerForEnterLocked?.(session, postPastePane, adapter, { allowPasteIndicator: true })
          : null;
        if (postPasteGate && !postPasteGate.ok && OVERLAY_REASONS.has(postPasteGate.reason)) {
          rec.disposition = 'buffered';
          rec.reason = `${postPasteGate.reason}_after_paste`;
          rec.updated_at = nowIso();
          await service.leadTerminal?.setOwnedDraftLocked?.(session, {
            receipt_id: input.id,
            draft_text: input.text,
            possible_enter: false,
            paste_record: rec.paste_record,
          });
          await service.persistSessions();
          return formatReceipt(session, input.id, rec, defaultAcct);
        }
        if (!landedRes.landed) {
          rec.disposition = 'buffered';
          rec.reason = !landedRes.observation?.focused ? 'focus_lost_after_paste' : (landedRes.reason || 'paste_unconfirmed');
          rec.updated_at = nowIso();
          await service.persistSessions();
          return formatReceipt(session, input.id, rec, defaultAcct);
        }
        if (Boolean(service.typing?.isActive?.(session) || service.typing?.hasPendingAcquire?.(session))) {
          rec.disposition = 'buffered';
          rec.reason = 'held_takeover';
          rec.updated_at = nowIso();
          await service.leadTerminal?.setOwnedDraftLocked?.(session, {
            receipt_id: input.id,
            draft_text: input.text,
            possible_enter: false,
            paste_record: rec.paste_record,
          });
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
        paste_record: rec.paste_record,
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
      const preEnterObs = preEnterPane !== null ? await observeForOwnPaste(session, adapter, preEnterPane, service) : null;
      const pasteRecord = rec.paste_record || session.lead_terminal?.owned_draft?.paste_record || null;
      const preEnterCont = ownPaste.continuity(buildContinuityCurrent(service, session, name), pasteRecord);
      const preEnterLanded = Boolean(preEnterObs?.focused && !preEnterObs.overlay && (!preEnterObs.empty || preEnterObs.paste_indicator));
      const preEnterMay = ownPaste.mayEnter({
        settledBefore: true,
        landed: preEnterLanded,
        continuity: preEnterCont,
        visible: preEnterObs?.text,
        payload: input.text,
      });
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
      if (Boolean(service.typing?.isActive?.(session) || service.typing?.hasPendingAcquire?.(session))) {
        return await bufferWithoutEnter('held_takeover');
      }
      if (input.session_instance !== session.session_instance
          || input.pane_generation !== (session.pane_generation || 1)
          || input.account !== (session.account || defaultAcct)) {
        return await bufferWithoutEnter('stale_pane_identity_before_enter');
      }
      if (session.end_reason || session.status !== 'ready' || promptActive || session.compacting || !preEnterMay.ok) {
        if (isTakeoverBroken(preEnterCont, rec)) {
          return await bufferWithoutEnter('takeover_ended');
        }
        return await bufferWithoutEnter(promptActive ? 'prompt_open_before_enter'
          : (!preEnterObs?.focused ? 'focus_lost_before_enter' : 'draft_unverified_before_enter'));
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
      const finalEnterBlock = liveSubmitBlock(service, session, input, name, adapter, { enter: true, retry: isRetryBuffered, defaultAcct, pasteRecord });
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
        const postFailObs = postFailPane !== null ? await observeForOwnPaste(session, adapter, postFailPane, service) : null;
        const stillBuffered = Boolean(
          postFailObs && postFailObs.focused && !postFailObs.overlay
          && (!postFailObs.empty || postFailObs.paste_indicator)
          && !ownPaste.contradicts(postFailObs.text, input.text)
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
      if (ev?.disposition === 'accepted' && (rec.kind !== 'follow_update' || hasFollowInputProof(ev))) {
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
      } else if (hasBoundQueueDiscard(rec, ev)) {
        rec.disposition = 'unsent';
        rec.permanent = true;
        rec.reason = ev.reason;
        rec.transcript_record = ev.transcript_record;
        if (ev.boundary !== undefined) rec.boundary = ev.boundary;
        delete rec.text;
        await service.leadTerminal?.clearOwnedDraftLocked?.(session, receiptId);
        if (supportsRecallGuard(service, session, adapter)) {
          await service.leadTerminal?.setClaudeRecallGuardLocked?.(session, { receipt_id: receiptId, turn_id: null, state: 'none' });
        }
      } else if (ev?.disposition === 'unsent' && !(rec.kind === 'follow_update' && ev.reason === 'queued_discarded')) {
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

async function submitConsultation(service, name, input, { adapters, defaultAccount }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw Object.assign(new Error('invalid consultation body'), { status: 400 });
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
    let pane = safePane(service, name);
    if (pane === null) throw Object.assign(new Error('pane unavailable'), { status: 409 });
    if (await service.dismissSafeOverlay?.(session, name)) {
      pane = safePane(service, name);
      if (pane === null) throw Object.assign(new Error('pane unavailable'), { status: 409 });
    }
    const composer = await getComposer(session, adapter, pane, service);
    assertSafeResume(service, session, composer);

    service.pendingConsultations ||= new Map();
    const prior = service.pendingConsultations.get(name);
    const obsNow = await observeForOwnPaste(session, adapter, pane, service);
    const priorCont = prior?.paste_record
      ? ownPaste.continuity(buildContinuityCurrent(service, session, name), prior.paste_record)
      : { ok: false, reason: 'no_paste_record' };
    const isSameLiveRetry = Boolean(
      prior &&
      prior.request_id === input.request_id &&
      prior.text === input.text &&
      prior.deadline === input.deadline &&
      Date.now() < prior.deadline &&
      obsNow?.focused &&
      !obsNow.overlay &&
      (!obsNow.empty || obsNow.paste_indicator) &&
      (prior.paste_record
        ? (priorCont.ok && !ownPaste.contradicts(obsNow.text, input.text))
        : (typeof composer?.draft === 'string' && composer.draft === input.text))
    );

    let consultPasteRecord = prior?.paste_record || null;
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
      const timings = ownPasteTimings(service);
      const remainingMs = Math.max(1, input.deadline - Date.now());
      const landedRes = await ownPaste.pasteLanded(
        () => observeForOwnPaste(session, adapter, safePane(service, name), service),
        {
          timeoutMs: Math.min(timings.timeoutMs, remainingMs),
          stableMs: timings.stableMs,
          pollMs: timings.pollMs,
        },
      );
      consultPasteRecord = buildPasteRecord(service, session, name, landedRes.observation);
      service.pendingConsultations.set(name, {
        request_id: input.request_id,
        text: input.text,
        deadline: input.deadline,
        paste_record: consultPasteRecord,
      });
      if (Date.now() >= input.deadline) {
        throw Object.assign(new Error('consultation deadline expired'), { status: 409 });
      }
      if (!landedRes.landed) {
        throw Object.assign(new Error(landedRes.reason || 'paste_unconfirmed'), { status: 409 });
      }
    }

    service.pendingConsultations.set(name, {
      request_id: input.request_id,
      text: input.text,
      deadline: input.deadline,
      paste_record: consultPasteRecord,
    });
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
    const stopped = comp?.disposition === 'terminal' && comp.turn_id
      ? { stoppedEvent: event, turnId: comp.turn_id } : undefined;
    await applyInitializeReceiptLocked(service, session, await observeInitializeReceipt(stage, stopped));
    [initializing] = pendingInitializeReceipts(session, defaultAcct);
  }
  if (initializing) {
    const stageId = sourceId || crypto.randomUUID();
    if (!li.pending_candidates[stageId]) {
      li.pending_candidates[stageId] = {
        source_id: stageId, event: event.source_id ? event : { ...event, source_id: stageId },
        staged_at: new Date().toISOString(), staged_turn_id: event.turn_id ?? comp?.turn_id ?? null,
        idle_since_ms: null, idle_observations: 0, stable_idle_turn_id: null,
      };
      try { await service.persistSessions(); }
      catch (error) {
        // A retry must still attempt the first durable write.
        delete li.pending_candidates[stageId];
        throw error;
      }
    }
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
  const matchedReceipt = matchedReceipts.find(receipt => receipt?.handoff) || matchedReceipts[0] || null;
  for (const receipt of matchedReceipts) if (receipt?.handoff) receipt.handoff.state ||= handoffFile.readState(receipt);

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
    if (matchedReceipt.handoff) extra.handoff = { id: matchedReceipt.id, state: matchedReceipt.handoff.state };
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
        } else if ((entry.idle_observations || 0) < 2) {
          // Two observations suffice. Keep checking elapsed time and new evidence
          // without serializing the registry on every unchanged idle sample.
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

// At startup, an archived lead has no active hub queue left to request its
// final receipt. Reconcile only an unambiguous completed result, once, without
// resubmission or manufacturing a completion event.
async function recoverArchivedResult(service, session, adapter) {
  if (typeof adapter?.archivedResultEvidence !== 'function' || session.transport === 'native'
      || !session.lead_input?.enrolled || session.role !== 'lead' || session.status !== 'stopped'
      || !service.archivedThreads.has(session.thread_id)) return false;
  return service.withSessionLock(session.name, () => service.withHookLock(session.name, async () => {
    if (service.sessions[session.name] !== session || !session.lead_input?.enrolled) return false;
    const li = session.lead_input;
    const pending = Object.values(li.receipts || {}).filter(r => r && !r.terminal_transferred
      && ['pending', 'buffered', 'queued', 'unknown'].includes(r.disposition));
    if (pending.length !== 1) return false;
    const rec = pending[0];
    const paste = rec.paste_record;
    if (rec.disposition !== 'pending' || rec.kind !== 'result' || rec.intent !== 'ordinary'
        || !rec.id || li.receipts[rec.id] !== rec || !rec.attempt_id || !rec.enter_attempted || !rec.paste_succeeded
        || !session.session_instance || !session.account || !Number.isInteger(session.pane_generation)
        || paste?.physical?.target !== session.name || paste.session_instance !== session.session_instance
        || paste.pane_generation !== session.pane_generation || rec.session_instance !== session.session_instance
        || rec.account !== session.account || rec.pane_generation !== session.pane_generation
        || typeof rec.text !== 'string' || !rec.text.trim() || rec.completion || rec.turn_id || rec.transcript_record
        || !rec.text_fingerprint || Object.values(li.receipts).some(other => other && other !== rec
          && (other.text_fingerprint === rec.text_fingerprint || other.text === rec.text))) return false;
    if (session.status !== 'stopped' || session.active_switch || session.turn_active || li.active_turn_id
        || service.leadInputVerifying?.has(rec) || !service.archivedThreads.has(session.thread_id)
        || !isPaneDefinitivelyGone(service, session) || await hasPendingStopCompletion(service, session)) return false;
    const evidence = adapter.archivedResultEvidence(session, rec);
    if (!evidence?.turn_id || !Number.isSafeInteger(evidence.transcript_record?.offset)) return false;
    const settled = { ...rec, ...evidence, disposition: 'accepted', reason: 'archived_result_confirmed' };
    settleStoppedReceipt(li, settled);
    li.receipts[rec.id] = settled;
    try { await service.persistSessions(); }
    catch (error) { li.receipts[rec.id] = rec; throw error; }
    return true;
  }));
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
  getHandoffReadState: handoffFile.readState,
  isLeadInputEligible,
  isEnrolled,
  hasUnsettledLeadInput,
  hasFollowInputProof,
  formatFollowUpdate,
  isFollowUpdateFenced,
  followUpdateFenceMode,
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
  recoverArchivedResult,
  finalizeOnStop,
  transferForManualLocked,
  buildAdapterState,
};
