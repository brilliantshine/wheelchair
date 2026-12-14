'use strict';

const crypto = require('node:crypto');
const { currentLiveLead } = require('./lead-recipient.js');
const { followUpdateHash } = require('../../connectors/hub-common');

const SOURCE = 'follow_update';
const PROTOCOL_VERSION = 1;
const MARKER_PREFIX = '[wc:follow-update ';
const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

const scheduleStates = new WeakMap();
function scheduleState(hub) {
  let state = scheduleStates.get(hub);
  if (!state) {
    state = new Map();
    scheduleStates.set(hub, state);
  }
  return state;
}

function getFollowModule(hub = null) {
  if (hub?.followModule) return hub.followModule;
  try { return require('./project-follow.js'); } catch { return null; }
}

function getRecoveryModule(hub) {
  if (hub?.followRecovery) return hub.followRecovery;
  try { return require('./project-follow-recovery.js'); } catch { return null; }
}

function isRecoveryActive(hub, thread) {
  const recovery = getRecoveryModule(hub);
  if (typeof recovery?.isActive === 'function') return Boolean(recovery.isActive(thread));
  if (typeof recovery?.isPending === 'function') return Boolean(recovery.isPending(thread));
  if (typeof recovery?.hasActiveOperation === 'function') return Boolean(recovery.hasActiveOperation(thread));
  for (const field of ['_project_follow_recovery', '_follow_update_recovery']) {
    const op = thread?.[field];
    if (op && typeof op === 'object' && !['done', 'completed', 'cancelled', 'failed'].includes(op.status)) {
      return true;
    }
  }
  return false;
}

function hasTransferredInputs(hub, thread, target) {
  if (!target?.name) return false;
  const transfers = require('./typing-transfers.js');
  return Boolean(transfers.active(hub, thread.id, target.name) || transfers.rows(thread, target.name).length > 0);
}

function sessionQueue(thread, session) {
  if (Array.isArray(session?.queue) && session.queue.length) return session.queue;
  const fromMap = thread?.queues?.[session?.name];
  return Array.isArray(fromMap) ? fromMap : (session?.queue || []);
}

function factKey(fact) {
  if (!fact || typeof fact !== 'object') return null;
  if (typeof fact.key === 'string' && fact.key && fact.source_thread_id) return fact.key;
  const source = fact.source_thread_id || fact.thread_id || fact.source_thread || '';
  const gen = fact.generation ?? fact.follow_generation ?? '';
  const id = fact.fact_id || fact.id || '';
  return source && id ? `${source}\u0000${gen}\u0000${id}` : null;
}

function detachedFactKeys(thread) {
  const list = thread?._follow_update_delivery?.detached_facts;
  return new Set(Array.isArray(list) ? list : []);
}

function compareFactsSameSource(a, b) {
  return ((a.seq ?? 0) - (b.seq ?? 0))
    || String(a.at || '').localeCompare(String(b.at || ''))
    || String(a.fact_id || a.id || '').localeCompare(String(b.fact_id || b.id || ''))
    || String(a.key || '').localeCompare(String(b.key || ''));
}

function pendingFacts(thread, now = Date.now()) {
  if (!thread?.project_lead) return [];
  const detached = detachedFactKeys(thread);
  if (thread._project_follow_pending && typeof thread._project_follow_pending === 'object') {
    const follows = thread._project_follows;
    const candidates = Object.values(thread._project_follow_pending).filter((entry) => {
      if (!entry || entry.status !== 'pending') return false;
      if (follows) {
        const followEntry = follows[entry.source_thread_id];
        if (!followEntry || followEntry.generation !== entry.generation || followEntry.status !== 'active') return false;
      }
      if (entry.next_retry_at && Date.parse(entry.next_retry_at) > now) return false;
      const key = factKey(entry);
      return !key || !detached.has(key);
    });
    candidates.sort(compareFactsSameSource);
    return candidates;
  }
  const follow = getFollowModule();
  let items = [];
  if (typeof follow?.pendingUpdates === 'function') {
    items = follow.pendingUpdates(thread) || [];
  } else if (Array.isArray(thread.project_follow?.pending)) {
    items = thread.project_follow.pending;
  } else if (Array.isArray(thread._project_follow?.pending)) {
    items = thread._project_follow.pending;
  }
  return items.filter((item) => {
    if (item?.detached_unresolved === true || item?.delivered_at) return false;
    const key = factKey(item);
    return !key || !detached.has(key);
  });
}

function appendRecentFactFallback(followEntry, fact, deliveredAt) {
  followEntry.recent_facts ||= [];
  if (followEntry.recent_facts.some((f) => f.fact_id === fact.fact_id)) return;
  followEntry.recent_facts.push({
    fact_id: fact.fact_id,
    seq: fact.seq,
    key: fact.key,
    category: fact.category,
    at: fact.at,
    label: fact.label,
    ...(fact.card_id ? { card_id: fact.card_id } : {}),
    ...(fact.card_kind ? { card_kind: fact.card_kind } : {}),
    ...(fact.reason ? { reason: fact.reason } : {}),
    ...(fact.blocker_type ? { blocker_type: fact.blocker_type } : {}),
    ...(fact.session ? { session: fact.session } : {}),
    ...(fact.milestone ? { milestone: fact.milestone } : {}),
    ...(fact.baseline ? { baseline: true } : {}),
    delivered_at: deliveredAt,
  });
  if (followEntry.recent_facts.length > 50) {
    followEntry.recent_facts.splice(0, followEntry.recent_facts.length - 50);
    followEntry.truncated = true;
  }
}

function markFactsDelivered(thread, entry, at = new Date().toISOString(), hub = null) {
  const follow = getFollowModule(hub);
  const submitId = entry?.submit_id;
  const nowMs = Date.parse(at) || Date.now();
  let changed = false;

  if (submitId && typeof follow?.settleAttemptInPlace === 'function') {
    const res = follow.settleAttemptInPlace(thread, submitId, { outcome: 'delivered', now: nowMs });
    if (res?.settled > 0) changed = true;
  } else if (submitId && thread._project_follow_pending && typeof thread._project_follow_pending === 'object') {
    for (const [key, pending] of Object.entries(thread._project_follow_pending)) {
      if (!pending || pending.attempt_id !== submitId) continue;
      if (!['reserved', 'uncertain'].includes(pending.status)) continue;
      const followEntry = thread._project_follows?.[pending.source_thread_id];
      if (followEntry && followEntry.generation === pending.generation) {
        appendRecentFactFallback(followEntry, pending, at);
      }
      delete thread._project_follow_pending[key];
      changed = true;
    }
    if (changed) follow?.authorizeFollowWrite?.(thread);
  }

  const facts = Array.isArray(entry?.follow_update_facts) ? entry.follow_update_facts : [];
  if (facts.length) {
    const keys = new Set(facts.map(factKey).filter(Boolean));
    const ids = facts.map((f) => f.fact_id || f.id).filter(Boolean);
    if (typeof follow?.markDelivered === 'function') {
      follow.markDelivered(thread, facts, { submit_id: submitId, at });
      changed = true;
    } else {
      const containers = [thread.project_follow, thread._project_follow].filter(Boolean);
      for (const store of containers) {
        if (Array.isArray(store.pending)) {
          const before = store.pending.length;
          store.pending = store.pending.filter((item) => {
            const k = factKey(item);
            const id = item.fact_id || item.id;
            return !(k && keys.has(k)) && !ids.includes(id);
          });
          if (store.pending.length !== before) changed = true;
        }
      }
    }
    if (thread._follow_update_delivery?.detached_facts?.length) {
      thread._follow_update_delivery.detached_facts = thread._follow_update_delivery.detached_facts.filter((k) => !keys.has(k));
    }
  }
  return changed;
}

function sanitizeLine(value, fallback = '') {
  const cleaned = String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
  return cleaned || fallback;
}

function formatUpdateText(submitId, items) {
  const lines = items.map((item) => {
    const rawId = item.source_thread_id || item.thread_id || item.source_thread || '';
    const id = SAFE_ID_RE.test(String(rawId)) ? String(rawId) : 'unknown';
    const title = sanitizeLine(item.title || item.source_title || id, id);
    const label = sanitizeLine(item.label || item.text || item.summary || item.kind || 'Update', 'Update');
    if (item.open === false && item.category !== 'completion') {
      return `- [${id}] ${title}: Earlier event — ${label} (no longer needs attention)`;
    }
    return `- [${id}] ${title}: ${label}`;
  });
  return `${MARKER_PREFIX}${submitId}]\n[wc:from app]\nFollowed thread updates (informational only; no state-changing actions or cards):\n${lines.join('\n')}`;
}

function normalizeEvidence(raw, target, submitId, entry = null) {
  const ev = raw?.follow_update ?? raw?.submission?.follow_update ?? null;
  if (!ev || typeof ev !== 'object') return null;
  if (!['consumed', 'no_effect', 'uncertain'].includes(ev.state)) return null;
  if (typeof ev.turn_ended !== 'boolean') return null;

  const topId = raw?.id ?? null;
  const subId = raw?.submission?.id ?? null;
  const evId = ev.submit_id ?? null;
  if (topId !== null && subId !== null && topId !== subId) return null;
  const responseId = topId ?? subId ?? evId;
  if (typeof responseId !== 'string' || !responseId || responseId !== submitId) return null;

  const binding = entry?._lead_input || {};
  const expectedSession = binding.session ?? target?.name ?? null;
  if (ev.session != null && expectedSession && ev.session !== expectedSession) return null;
  if (raw?.session != null && expectedSession && raw.session !== expectedSession) return null;

  const expectedInstance = binding.session_instance ?? target?.session_instance ?? null;
  const expectedPaneGen = binding.pane_generation ?? target?.pane_generation ?? null;
  const expectedAccount = binding.account ?? target?.account ?? null;

  const actualInstance = raw?.session_instance ?? ev.session_instance ?? null;
  const actualPaneGen = raw?.pane_generation ?? ev.pane_generation ?? null;
  const actualAccount = raw?.account ?? ev.account ?? null;

  if (typeof actualInstance !== 'string' || !actualInstance || actualInstance !== expectedInstance) return null;
  if (!Number.isInteger(actualPaneGen) || actualPaneGen !== expectedPaneGen) return null;
  if (typeof actualAccount !== 'string' || !actualAccount || actualAccount !== expectedAccount) return null;

  return { state: ev.state, turn_ended: ev.turn_ended };
}

function isFollowUpdateEntry(entry) {
  return entry?.source === SOURCE;
}

function entryState(entry, session = null) {
  if (!isFollowUpdateEntry(entry)) return null;
  const rec = entry._lead_input;
  if (!entry.submit_id && !rec) return 'queued';
  if (rec?.state === 'no_effect' && rec.typing_refusal === true) return 'queued';
  if (rec?.state === 'no_effect') return 'no_effect';
  if (rec?.state === 'unsent') return 'unsent';
  if (session && session.live === false && entry.submit_id) return 'uncertain';
  if (rec?.state === 'reserved' || rec?.state === 'queued' || rec?.state === 'buffered') return 'reserved';
  if (entry.submit_id || ['possible_dispatch', 'uncertain'].includes(rec?.state)) return 'uncertain';
  return 'queued';
}

function findEntries(thread) {
  const results = [];
  for (const session of thread?.sessions || []) {
    if (session.role !== 'lead') continue;
    for (const entry of sessionQueue(thread, session)) {
      if (isFollowUpdateEntry(entry)) results.push({ session, entry, detached: false });
    }
    for (const entry of session._follow_update_detached || []) {
      if (isFollowUpdateEntry(entry)) results.push({ session, entry, detached: true });
    }
  }
  return results;
}

function hasActiveFollowTurn(session) {
  if (!session || session.role !== 'lead') return false;
  if (session._follow_update_turn?.state === 'active') return true;
  if (session.active_completion_hold?.kind === SOURCE) return true;
  if (session.legacy_completion_hold?.kind === SOURCE) return true;
  return Boolean(session.active_turns && Object.values(session.active_turns).some((t) => t?.kind === SOURCE));
}

function deniesAuthority(thread, session) {
  if (!thread?.project_lead || !session || session.role !== 'lead') return false;
  if (hasActiveFollowTurn(session)) return true;
  if (session._follow_update_turn?.state === 'ended') return true;
  if (sessionQueue(thread, session).some((e) => isFollowUpdateEntry(e) && Boolean(e.submit_id))) return true;
  if ((session._follow_update_detached || []).some((e) => isFollowUpdateEntry(e) && Boolean(e.submit_id))) return true;
  return false;
}

function isBoundUpdateSession(thread, sessionName) {
  if (!thread?.project_lead || typeof sessionName !== 'string' || !sessionName) return false;
  const session = (thread.sessions || []).find((s) => s.name === sessionName);
  return Boolean(session && deniesAuthority(thread, session));
}

function clearTurnAuthority(session) {
  if (!session) return;
  delete session._follow_update_turn;
}

function pausedReasonText(reason) {
  if (reason === 'incompatible_machine') {
    return 'Thread update delivery is paused until the machine service is updated.';
  }
  if (reason === 'incompatible_role') {
    return 'Thread update delivery is paused until the project lead restarts with the updated role.';
  }
  return 'Thread update delivery is paused.';
}

function status(_hub, thread) {
  if (!thread?.project_lead) return null;
  const entries = findEntries(thread);
  const uncertain = entries.find(({ session, entry, detached }) => !detached && entryState(entry, session) === 'uncertain');
  if (uncertain) {
    return {
      state: 'uncertain',
      text: 'A thread update could not be confirmed. Resume chat to continue.',
      resume_chat: true,
      blocks_send_now: true,
    };
  }
  const liveLead = currentLiveLead(thread);
  if (liveLead && hasActiveFollowTurn(liveLead)) {
    return {
      state: 'active',
      text: 'The project lead is reading a thread update.',
      resume_chat: false,
      blocks_send_now: true,
    };
  }
  const reserved = liveLead && entries.find(({ session, entry, detached }) => !detached && session.name === liveLead.name && entryState(entry, session) === 'reserved');
  if (reserved) {
    return {
      state: 'reserved',
      text: 'Delivering a thread update to the project lead.',
      resume_chat: false,
      blocks_send_now: true,
    };
  }
  const paused = thread._follow_update_delivery?.paused;
  const pending = pendingFacts(thread);
  const hasQueued = entries.some(({ detached }) => !detached);
  if (liveLead && liveLead.follow_update_protocol !== PROTOCOL_VERSION && (pending.length > 0 || hasQueued)) {
    return {
      state: 'paused',
      text: pausedReasonText('incompatible_role'),
      resume_chat: false,
      blocks_send_now: false,
    };
  }
  if (paused?.reason && (pending.length > 0 || hasQueued)) {
    return {
      state: 'paused',
      text: pausedReasonText(paused.reason),
      resume_chat: false,
      blocks_send_now: false,
    };
  }
  return null;
}

async function deliveryStatus(hub, dest) {
  if (!dest?.project_lead) return null;
  const liveLead = currentLiveLead(dest);
  if (liveLead && liveLead.follow_update_protocol !== PROTOCOL_VERSION) {
    return {
      paused: true,
      delivery_paused: true,
      reason: 'incompatible_role',
      paused_reason: 'incompatible_role',
      text: pausedReasonText('incompatible_role'),
    };
  }
  const recorded = dest._follow_update_delivery?.paused?.reason;
  if (recorded && !(recorded === 'incompatible_role' && liveLead?.follow_update_protocol === PROTOCOL_VERSION)) {
    return {
      paused: true,
      delivery_paused: true,
      reason: recorded,
      paused_reason: recorded,
      text: pausedReasonText(recorded),
    };
  }
  if (hub?.call && dest.machine) {
    try {
      const machineStatus = await hub.call(dest.machine, '/v1/status', 'GET');
      if (machineStatus?.follow_update_protocol !== PROTOCOL_VERSION) {
        return {
          paused: true,
          delivery_paused: true,
          reason: 'incompatible_machine',
          paused_reason: 'incompatible_machine',
          text: pausedReasonText('incompatible_machine'),
        };
      }
    } catch {
      return null;
    }
  }
  return null;
}

function blocksSendNow(thread, _lead) {
  return Boolean(status(null, thread)?.blocks_send_now);
}

function blocksDelivery(hub, thread, target, head) {
  if (!isFollowUpdateEntry(head)) return false;
  if (!thread?.project_lead || thread.archived || thread.handed_off || thread.handoff_op || thread.stop_pending) return true;
  if (isRecoveryActive(hub, thread)) return true;
  if (hasTransferredInputs(hub, thread, target)) return true;
  if (!target || target.role !== 'lead' || !target.live || !target.ready) return true;
  if (target.turn_ended !== true) return true;
  if (target.follow_update_protocol !== PROTOCOL_VERSION) return true;
  if (hasActiveFollowTurn(target)) return true;
  const state = entryState(head, target);
  if (state === 'uncertain') return true;
  const otherBlocking = findEntries(thread).some(({ session, entry, detached }) => !detached && entry !== head && ['uncertain', 'reserved'].includes(entryState(entry, session)));
  if (otherBlocking) return true;
  if (sessionQueue(thread, target).some((e) => !isFollowUpdateEntry(e))) return true;
  return false;
}

function blocksOrdinaryDelivery(_hub, thread, target) {
  if (!thread?.project_lead || !target || target.role !== 'lead') return false;
  if (hasActiveFollowTurn(target)) return true;
  return sessionQueue(thread, target).some((e) => isFollowUpdateEntry(e) && ['uncertain', 'reserved'].includes(entryState(e, target)));
}

async function checkMachineProtocol(hub, thread) {
  try {
    const machineStatus = await hub.call(thread.machine, '/v1/status', 'GET');
    if (machineStatus?.follow_update_protocol === PROTOCOL_VERSION) {
      if (thread._follow_update_delivery?.paused?.reason === 'incompatible_machine') {
        delete thread._follow_update_delivery.paused;
      }
      return { ok: true };
    }
    thread._follow_update_delivery ||= {};
    thread._follow_update_delivery.paused = { reason: 'incompatible_machine', at: new Date().toISOString() };
    return { ok: false, reason: 'incompatible_machine' };
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
}

function prepareSubmissionText(entry) {
  if (entry._lead_input?.text) return entry._lead_input.text;
  const facts = Array.isArray(entry.follow_update_facts) ? entry.follow_update_facts : [];
  if (facts.length) return formatUpdateText(entry.submit_id, facts);
  if (typeof entry.text === 'string' && entry.text.startsWith(MARKER_PREFIX)) return entry.text;
  return `${MARKER_PREFIX}${entry.submit_id}]\n[wc:from app]\n${entry.text || ''}`;
}

function removeEntryFromSession(thread, target, entry) {
  const queue = sessionQueue(thread, target);
  const idx = queue.findIndex((q) => q === entry || (entry.id && q.id === entry.id));
  if (idx >= 0) queue.splice(idx, 1);
  target.queue = queue;
  thread.queues ||= {};
  thread.queues[target.name] = queue;
  if (Array.isArray(target._follow_update_detached)) {
    const dIdx = target._follow_update_detached.findIndex((q) => q === entry || (entry.id && q.id === entry.id));
    if (dIdx >= 0) target._follow_update_detached.splice(dIdx, 1);
    if (!target._follow_update_detached.length) delete target._follow_update_detached;
  }
}

function recordTrustedPublication(thread, submitId, submittedText) {
  if (!thread || !submitId || typeof submittedText !== 'string') return;
  thread._follow_update_publications ||= {};
  thread._follow_update_publications[submitId] = followUpdateHash(submittedText);
}

/**
 * Lock-held single-fact reservation for a follow_update queue item.
 * Must be called under the destination thread lock right before persisting the queue reservation.
 */
async function reserveForDelivery(hub, thread, target, next) {
  if (!next || next.source !== SOURCE) return { ok: false, reason: 'not_follow_update' };
  if (next.submit_id && next._lead_input?.text) {
    recordTrustedPublication(thread, next.submit_id, next._lead_input.text);
    return { ok: true, submitted: next._lead_input.text, reused: true };
  }
  const now = hub?.now?.() ?? Date.now();
  const submitId = next.submit_id || crypto.randomUUID();
  const follow = getFollowModule(hub);

  if (typeof follow?.reserveNextPendingInPlace === 'function') {
    const res = await follow.reserveNextPendingInPlace(hub, thread, {
      attempt_id: submitId,
      session_name: target.name,
      now,
    });
    if (!res?.reserved || !res.entry) {
      removeEntryFromSession(thread, target, next);
      return { ok: false, reason: res?.reason || 'none_eligible' };
    }
    const fact = {
      ...res.entry,
      title: res.source?.title || res.entry.title || 'Untitled thread',
      open: res.open,
    };
    next.submit_id = submitId;
    next.follow_update_facts = [fact];
    const submitted = formatUpdateText(submitId, next.follow_update_facts);
    recordTrustedPublication(thread, submitId, submitted);
    return { ok: true, submitted };
  }

  if (thread._project_follow_pending && typeof thread._project_follow_pending === 'object') {
    const candidates = pendingFacts(thread, now);
    const chosen = candidates[0] || null;
    if (!chosen) {
      removeEntryFromSession(thread, target, next);
      return { ok: false, reason: 'none_eligible' };
    }
    chosen.status = 'reserved';
    chosen.attempt_id = submitId;
    chosen.session_name = target.name;
    chosen.reserved_at = new Date(now).toISOString();
    follow?.authorizeFollowWrite?.(thread);
    next.submit_id = submitId;
    next.follow_update_facts = [{ ...chosen }];
    const submitted = formatUpdateText(submitId, next.follow_update_facts);
    recordTrustedPublication(thread, submitId, submitted);
    return { ok: true, submitted };
  }

  // Pre-merge standalone seam using thread.project_follow.pending or pre-populated facts:
  // still reserve only ONE fact in order rather than batching all pending facts.
  const fallbackPool = (Array.isArray(next.follow_update_facts) && next.follow_update_facts.length
    ? next.follow_update_facts
    : pendingFacts(thread, now)).slice().sort(compareFactsSameSource);
  const oneFact = fallbackPool[0] || null;
  if (!oneFact) {
    removeEntryFromSession(thread, target, next);
    return { ok: false, reason: 'none_eligible' };
  }
  next.submit_id = submitId;
  next.follow_update_facts = [{ ...oneFact }];
  const submitted = prepareSubmissionText(next);
  recordTrustedPublication(thread, submitId, submitted);
  return { ok: true, submitted };
}

function applyConsumed(hub, thread, target, entry, evidence, at = new Date().toISOString()) {
  removeEntryFromSession(thread, target, entry);
  markFactsDelivered(thread, entry, at, hub);
  if (thread._follow_update_delivery?.paused) delete thread._follow_update_delivery.paused;
  const submitId = entry.submit_id;
  if (submitId) {
    target.reconciled_submit_ids ||= [];
    if (!target.reconciled_submit_ids.includes(submitId)) {
      target.reconciled_submit_ids = [...target.reconciled_submit_ids, submitId];
    }
  }
  if (target.active_submit_id === submitId) delete target.active_submit_id;
  if (target.pending_submit_reconcile) delete target.pending_submit_reconcile;
  if (target.live) {
    const protocol = entry._lead_input?.protocol || 'enrolled';
    target.turn_visibility = 'private';
    if (evidence.turn_ended) {
      target._follow_update_turn = {
        submit_id: submitId,
        protocol,
        session_instance: entry._lead_input?.session_instance ?? target.session_instance ?? null,
        pane_generation: entry._lead_input?.pane_generation ?? target.pane_generation ?? null,
        account: entry._lead_input?.account ?? target.account ?? null,
        state: 'ended',
        at,
      };
      target.turn_ended = true;
      target.turn_ended_at = at;
      require('./lead-input.js').clearCompletionHold(target, { submitId });
    } else {
      target._follow_update_turn = {
        submit_id: submitId,
        protocol,
        session_instance: entry._lead_input?.session_instance ?? target.session_instance ?? null,
        pane_generation: entry._lead_input?.pane_generation ?? target.pane_generation ?? null,
        account: entry._lead_input?.account ?? target.account ?? null,
        state: 'active',
        at,
      };
      target.turn_ended = false;
      target.turn_started_at ||= at;
      const holdRecord = {
        submit_id: submitId,
        kind: SOURCE,
        session: target.name,
        pane_generation: target.pane_generation ?? entry._lead_input?.pane_generation ?? null,
        session_instance: target.session_instance ?? entry._lead_input?.session_instance ?? null,
        ...(Number.isInteger(target.applied_turn_end_seq) ? { prior_seq: target.applied_turn_end_seq } : {}),
        ended_awaiting_completion: false,
        at,
      };
      if (protocol === 'legacy') {
        target.legacy_completion_hold = holdRecord;
      } else {
        target.active_turns ||= {};
        target.active_turns[submitId] = holdRecord;
        target.active_completion_hold = holdRecord;
      }
    }
    require('./sessions.js').noteVisibility(target, entry._lead_input?.dispatched_at || at);
  }
  delete target.delivery_error;
}

function markUncertain(hub, thread, target, entry, reason = 'uncertain follow update delivery') {
  const now = hub?.now?.() ?? Date.now();
  entry._lead_input = {
    ...(entry._lead_input || { id: entry.submit_id, machine: thread?.machine ?? null, session: target.name, kind: SOURCE }),
    id: entry.submit_id,
    session: target.name,
    session_instance: entry._lead_input?.session_instance ?? target.session_instance ?? null,
    pane_generation: entry._lead_input?.pane_generation ?? target.pane_generation ?? null,
    account: entry._lead_input?.account ?? target.account ?? null,
    state: 'uncertain',
    reason,
  };
  const follow = getFollowModule(hub);
  if (entry.submit_id && typeof follow?.markUncertainInPlace === 'function') {
    follow.markUncertainInPlace(thread, entry.submit_id, { now });
  } else if (entry.submit_id && thread?._project_follow_pending) {
    let updated = 0;
    const nowIso = new Date(now).toISOString();
    for (const pending of Object.values(thread._project_follow_pending)) {
      if (pending && pending.attempt_id === entry.submit_id && pending.status === 'reserved') {
        pending.status = 'uncertain';
        pending.uncertain_at = nowIso;
        updated += 1;
      }
    }
    if (updated > 0) follow?.authorizeFollowWrite?.(thread);
  }
}

function clearNoEffect(hub, thread, target, entry, { removeFromEnded = false } = {}) {
  const now = hub?.now?.() ?? Date.now();
  const follow = getFollowModule(hub);
  if (entry.follow_update_facts?.length && thread._follow_update_delivery?.detached_facts?.length) {
    const keys = new Set(entry.follow_update_facts.map(factKey).filter(Boolean));
    thread._follow_update_delivery.detached_facts = thread._follow_update_delivery.detached_facts.filter((k) => !keys.has(k));
  }
  if (entry.submit_id && typeof follow?.settleAttemptInPlace === 'function') {
    follow.settleAttemptInPlace(thread, entry.submit_id, { outcome: 'unsent', now });
  } else if (entry.submit_id && thread?._project_follow_pending) {
    let changed = false;
    for (const [key, pending] of Object.entries(thread._project_follow_pending)) {
      if (!pending || pending.attempt_id !== entry.submit_id) continue;
      if (!['reserved', 'uncertain'].includes(pending.status)) continue;
      const followEntry = thread._project_follows?.[pending.source_thread_id];
      if (followEntry && followEntry.generation === pending.generation && followEntry.status === 'active') {
        pending.status = 'pending';
        delete pending.attempt_id;
        delete pending.session_name;
        delete pending.reserved_at;
        delete pending.uncertain_at;
        pending.retry_count = (pending.retry_count || 0) + 1;
        pending.next_retry_at = new Date(now + Math.min(60_000, 5_000 * (2 ** Math.min(pending.retry_count - 1, 4)))).toISOString();
      } else {
        delete thread._project_follow_pending[key];
      }
      changed = true;
    }
    if (changed) follow?.authorizeFollowWrite?.(thread);
  }
  if (removeFromEnded || !target.live || thread._project_follow_pending || typeof follow?.settleAttemptInPlace === 'function') {
    removeEntryFromSession(thread, target, entry);
  } else {
    require('./lead-input.js').clearEntryReservation(entry);
  }
}

function matchesBufferedIdentity(res, target, entry) {
  if (!res || typeof res !== 'object') return false;
  if (res.id !== entry.submit_id) return false;
  const binding = entry?._lead_input || {};
  const expectedInstance = binding.session_instance ?? target?.session_instance ?? null;
  const expectedPaneGen = binding.pane_generation ?? target?.pane_generation ?? null;
  const expectedAccount = binding.account ?? target?.account ?? null;
  if (res.session_instance != null && res.session_instance !== expectedInstance) return false;
  if (res.pane_generation != null && res.pane_generation !== expectedPaneGen) return false;
  if (res.account != null && res.account !== expectedAccount) return false;
  return true;
}

async function applyEnrolledResponse(hub, thread, target, next, { res = null, error = null, safeTypingRefusal = false } = {}) {
  if (error) {
    if (['typing_paused', 'typing_draft'].includes(error.code)) {
      if (safeTypingRefusal) {
        clearNoEffect(hub, thread, target, next);
      }
      target.delivery_error = { text: error.message, code: error.code, at: new Date().toISOString() };
      await hub.save(thread);
      return false;
    }
    if (error.status === 409 && error.message?.includes('session is compacting')) {
      target.compacting = true;
      target.compacting_since = new Date().toISOString();
      delete target.delivery_error;
      await hub.save(thread);
      return false;
    }
    if (error.status === 409 && error.message?.includes('finalized unsent')) {
      clearNoEffect(hub, thread, target, next);
      await hub.save(thread);
      return false;
    }
    markUncertain(hub, thread, target, next, error.message || String(error));
    target.delivery_error = { text: next._lead_input.reason, at: new Date().toISOString() };
    await hub.save(thread);
    return false;
  }

  const evidence = normalizeEvidence(res, target, next.submit_id, next);
  const disp = res?.disposition;
  if (evidence?.state === 'consumed') {
    applyConsumed(hub, thread, target, next, evidence);
    await hub.save(thread);
    return true;
  }
  if (disp === 'buffered' && target.live && matchesBufferedIdentity(res, target, next)) {
    next._lead_input.state = 'buffered';
    await hub.save(thread);
    return false;
  }
  if (evidence?.state === 'no_effect') {
    if (res?.permanent === true) {
      next._lead_input.state = 'no_effect';
      next._lead_input.permanent_refusal = true;
      next._lead_input.reason = res.reason || 'refused';
    } else {
      clearNoEffect(hub, thread, target, next);
    }
    await hub.save(thread);
    return false;
  }
  if (disp === 'queued' && matchesBufferedIdentity(res, target, next)) {
    next._lead_input.state = 'queued';
    await hub.save(thread);
    return false;
  }
  markUncertain(hub, thread, target, next, res?.reason || 'ambiguous follow update receipt');
  await hub.save(thread);
  return false;
}

async function applyLegacyResponse(hub, thread, target, next, outcome = {}) {
  const { submitResult = null, error = null } = outcome;
  if (error) {
    if (['typing_paused', 'typing_draft'].includes(error.code)) {
      clearNoEffect(hub, thread, target, next);
      target.delivery_error = { text: error.message, code: error.code, at: new Date().toISOString() };
      await hub.save(thread);
      return false;
    }
    if (error.status === 409 && error.message?.includes('session is compacting')) {
      clearNoEffect(hub, thread, target, next);
      target.compacting = true;
      target.compacting_since = new Date().toISOString();
      await hub.save(thread);
      return false;
    }
    if (error.status === 409 && error.message?.includes('finalized unsent')) {
      clearNoEffect(hub, thread, target, next);
      await hub.save(thread);
      return false;
    }
    markUncertain(hub, thread, target, next, error.message || String(error));
    await hub.save(thread);
    return false;
  }
  const evidence = normalizeEvidence(submitResult, target, next.submit_id, next);
  if (evidence?.state === 'consumed') {
    applyConsumed(hub, thread, target, next, evidence);
    await hub.save(thread);
    return true;
  }
  if (evidence?.state === 'no_effect') {
    clearNoEffect(hub, thread, target, next);
    await hub.save(thread);
    return false;
  }
  markUncertain(hub, thread, target, next, 'missing or ambiguous follow_update evidence');
  await hub.save(thread);
  return false;
}

async function queryEntryStatus(hub, thread, target, entry) {
  const rec = entry._lead_input;
  const encoded = encodeURIComponent(target.name);
  const submitId = encodeURIComponent(entry.submit_id);
  if (rec?.protocol === 'legacy') {
    return hub.call(thread.machine, `/v1/sessions/${encoded}/submit/${submitId}?follow_update=1`, 'GET');
  }
  return hub.call(thread.machine, `/v1/lead-input/${encoded}/receipts/${submitId}`, 'GET');
}

async function reconcileEntry(hub, thread, target, entry) {
  if (!entry?.submit_id || !isFollowUpdateEntry(entry)) return { changed: false, unresolved: false, outcome: 'none' };
  const rec = entry._lead_input;
  if (rec?.state === 'no_effect' && rec.typing_refusal === true) {
    clearNoEffect(hub, thread, target, entry, { removeFromEnded: !target.live });
    return { changed: true, unresolved: false, outcome: 'no_effect' };
  }
  if (rec?.permanent_refusal === true) {
    return { changed: false, unresolved: true, outcome: 'no_effect' };
  }
  let lookup;
  try {
    lookup = await queryEntryStatus(hub, thread, target, entry);
  } catch {
    return { changed: false, unresolved: true, outcome: 'uncertain' };
  }
  const evidence = normalizeEvidence(lookup, target, entry.submit_id, entry);
  if (evidence?.state === 'consumed') {
    applyConsumed(hub, thread, target, entry, evidence);
    return { changed: true, unresolved: false, outcome: 'consumed', turn_ended: evidence.turn_ended };
  }
  if (rec?.protocol !== 'legacy' && lookup?.disposition === 'buffered' && target.live && matchesBufferedIdentity(lookup, target, entry)) {
    if (rec.state !== 'buffered') {
      rec.state = 'buffered';
      return { changed: true, unresolved: true, outcome: 'buffered' };
    }
    return { changed: false, unresolved: true, outcome: 'buffered' };
  }
  if (evidence?.state === 'no_effect') {
    clearNoEffect(hub, thread, target, entry, { removeFromEnded: !target.live });
    return { changed: true, unresolved: false, outcome: 'no_effect' };
  }
  if (rec?.state !== 'uncertain') {
    markUncertain(hub, thread, target, entry, 'ambiguous follow update evidence');
    return { changed: true, unresolved: true, outcome: 'uncertain' };
  }
  return { changed: false, unresolved: true, outcome: 'uncertain' };
}

async function reconcileActiveTurn(hub, thread, target) {
  const turn = target?._follow_update_turn;
  if (!target?.live || !turn || turn.state !== 'active' || !turn.submit_id) return false;
  const syntheticEntry = {
    submit_id: turn.submit_id,
    _lead_input: {
      id: turn.submit_id,
      protocol: turn.protocol || 'enrolled',
      session: target.name,
      session_instance: turn.session_instance ?? target.session_instance ?? null,
      pane_generation: turn.pane_generation ?? target.pane_generation ?? null,
      account: turn.account ?? target.account ?? null,
    },
  };
  let lookup;
  try {
    lookup = await queryEntryStatus(hub, thread, target, syntheticEntry);
  } catch {
    return false;
  }
  const evidence = normalizeEvidence(lookup, target, turn.submit_id, syntheticEntry);
  if (evidence?.state === 'consumed' && evidence.turn_ended === true) {
    const at = new Date(hub?.now?.() ?? Date.now()).toISOString();
    turn.state = 'ended';
    target.turn_ended = true;
    target.turn_ended_at ||= at;
    require('./lead-input.js').clearCompletionHold(target, { submitId: turn.submit_id });
    if (target.legacy_completion_hold?.submit_id === turn.submit_id) delete target.legacy_completion_hold;
    require('./sessions.js').noteVisibility(target, at);
    return true;
  }
  return false;
}

async function reconcileAttempt(hub, threadId, { sessionName = null, submitId = null } = {}) {
  return hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    if (!thread?.project_lead) return { resolved: true, outcome: 'none' };
    const candidates = findEntries(thread).filter(({ session, entry }) => {
      if (sessionName && session.name !== sessionName) return false;
      if (submitId && entry.submit_id !== submitId) return false;
      return Boolean(entry.submit_id);
    });
    if (!candidates.length) return { resolved: true, outcome: 'none' };
    const { session, entry } = candidates[0];
    const res = await reconcileEntry(hub, thread, session, entry);
    if (res.changed) await hub.save(thread);
    return {
      resolved: !res.unresolved,
      outcome: res.outcome,
      ...(typeof res.turn_ended === 'boolean' ? { turn_ended: res.turn_ended } : {}),
      session: session.name,
      submit_id: entry.submit_id,
    };
  });
}

function releaseUncertainForReplacement(thread, sessionName = null, submitId = null) {
  if (!thread?.project_lead) return false;
  let changed = false;
  for (const session of thread.sessions || []) {
    if (session.role !== 'lead' || session.live) continue;
    if (sessionName && session.name !== sessionName) continue;
    const queue = sessionQueue(thread, session);
    const keep = [];
    for (const entry of queue) {
      if (isFollowUpdateEntry(entry) && (!submitId || entry.submit_id === submitId)) {
        entry._follow_update_detached = true;
        session._follow_update_detached ||= [];
        session._follow_update_detached.push(entry);
        const facts = Array.isArray(entry.follow_update_facts) ? entry.follow_update_facts : [];
        if (facts.length) {
          thread._follow_update_delivery ||= {};
          const existing = new Set(thread._follow_update_delivery.detached_facts || []);
          for (const fact of facts) {
            const k = factKey(fact);
            if (k) existing.add(k);
          }
          thread._follow_update_delivery.detached_facts = [...existing];
        }
        if (session.active_submit_id === entry.submit_id) delete session.active_submit_id;
        changed = true;
      } else {
        keep.push(entry);
      }
    }
    if (keep.length !== queue.length) {
      session.queue = keep;
      thread.queues ||= {};
      thread.queues[session.name] = keep;
      if (!keep.length && session.pending_submit_reconcile) delete session.pending_submit_reconcile;
    }
  }
  return changed;
}

async function runSchedule(hub, threadId) {
  let wakeSession = null;
  let needsUnexpectedRecovery = false;
  let needsRecoverySchedule = false;
  await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    if (!thread?.project_lead || thread.archived || thread.handed_off || thread.handoff_op || require('./handoff.js').frozen(hub, thread)) return;

    let changed = false;
    for (const { session, entry } of findEntries(thread)) {
      if (!entry.submit_id) continue;
      const res = await reconcileEntry(hub, thread, session, entry);
      if (res.changed) changed = true;
    }
    const currentLive = currentLiveLead(thread);
    if (currentLive && await reconcileActiveTurn(hub, thread, currentLive)) {
      changed = true;
    }
    if (changed) await hub.save(thread);

    if (isRecoveryActive(hub, thread)) {
      needsRecoverySchedule = true;
      return;
    }

    try { await require('./project-lead.js').guard(hub, thread); }
    catch { return; }
    if (thread.stop_pending) return;

    const entries = findEntries(thread);
    if (entries.some(({ session, entry, detached }) => !detached && entryState(entry, session) === 'uncertain')) return;

    const now = hub?.now?.() ?? Date.now();
    const leads = (thread.sessions || []).filter((s) => s.role === 'lead');
    const liveLead = currentLiveLead(thread);
    const pending = pendingFacts(thread, now);

    if (!liveLead) {
      if (!pending.length) return;
      if (leads.length && !leads.some((s) => s.live) && leads.at(-1).status === 'ended') {
        needsUnexpectedRecovery = true;
      }
      return;
    }

    if (hasActiveFollowTurn(liveLead)) return;
    const hasNonDetached = entries.some(({ detached }) => !detached);
    if (!pending.length && !hasNonDetached) {
      if (thread._follow_update_delivery?.paused) {
        delete thread._follow_update_delivery.paused;
        await hub.save(thread);
      }
      return;
    }
    if (liveLead.follow_update_protocol !== PROTOCOL_VERSION) {
      thread._follow_update_delivery ||= {};
      thread._follow_update_delivery.paused = { reason: 'incompatible_role', at: new Date(now).toISOString() };
      await hub.save(thread);
      return;
    }

    const queue = sessionQueue(thread, liveLead);
    if (queue.some((e) => isFollowUpdateEntry(e))) {
      if (queue[0]?.source === SOURCE && !hasTransferredInputs(hub, thread, liveLead)) {
        wakeSession = liveLead.name;
      }
      return;
    }
    if (queue.length > 0 || hasTransferredInputs(hub, thread, liveLead)) return;

    const candidateHead = { source: SOURCE, private: true };
    if (!require('./sessions.js').canDeliver(hub, thread, liveLead, false, false, false, { head: candidateHead })) return;

    const proto = await checkMachineProtocol(hub, thread);
    if (!proto.ok) {
      if (proto.reason === 'incompatible_machine') await hub.save(thread);
      return;
    }

    const message = {
      id: crypto.randomUUID(),
      text: 'Followed thread updates',
      source: SOURCE,
      private: true,
      at: new Date(now).toISOString(),
    };
    liveLead.queue ||= [];
    liveLead.queue.push(message);
    thread.queues ||= {};
    thread.queues[liveLead.name] = liveLead.queue;
    await hub.save(thread);
    wakeSession = liveLead.name;
  });

  const recovery = getRecoveryModule(hub);
  if (needsRecoverySchedule) {
    if (typeof recovery?.schedule === 'function') {
      recovery.schedule(hub, threadId);
    }
  } else if (needsUnexpectedRecovery) {
    if (typeof recovery?.scheduleUnexpected === 'function') {
      recovery.scheduleUnexpected(hub, threadId);
    }
  } else if (wakeSession && !hub.closed) {
    require('./sessions.js').wakeOrdinary(hub, threadId, wakeSession).catch(() => {});
  }
}

function schedule(hub, threadId) {
  if (!hub || !threadId || hub.closed) return;
  const states = scheduleState(hub);
  const running = states.get(threadId);
  if (running) {
    running.again = true;
    return;
  }
  const state = { again: false, promise: null };
  state.promise = (async () => {
    do {
      state.again = false;
      try { await runSchedule(hub, threadId); } catch (error) { console.error('project-follow-delivery:', error.message); }
    } while (state.again && !hub.closed);
  })().finally(() => {
    if (states.get(threadId) === state) states.delete(threadId);
  });
  states.set(threadId, state);
}

async function whenIdle(hub) {
  await Promise.allSettled([...scheduleState(hub).values()].map((s) => s.promise));
}

module.exports = {
  SOURCE,
  PROTOCOL_VERSION,
  MARKER_PREFIX,
  status,
  deliveryStatus,
  schedule,
  whenIdle,
  reconcileAttempt,
  reconcileEntry,
  releaseUncertainForReplacement,
  blocksSendNow,
  blocksDelivery,
  blocksOrdinaryDelivery,
  deniesAuthority,
  isBoundUpdateSession,
  clearTurnAuthority,
  checkMachineProtocol,
  prepareSubmissionText,
  normalizeEvidence,
  reserveForDelivery,
  applyEnrolledResponse,
  applyLegacyResponse,
  pendingFacts,
  markFactsDelivered,
  formatUpdateText,
};
