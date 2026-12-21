'use strict';

const leadInput = require('./lead-input.js');
const succession = require('./succession.js');
const { addCard, resolveCard } = require('./cards.js');

const WATCHDOG_DEFAULTS = {
  idleMs: 3 * 60 * 1000,
  endedMs: 3 * 60 * 1000,
  busyMs: 30 * 60 * 1000,
};
const PROVIDER_QUEUED_BOUND_MS = 10 * 60 * 1000;

function lastTranscriptActivityMs(target, nowMs = Date.now()) {
  if ((target.steps || []).some(step => step?.started_at && !step.ended_at)) return nowMs;
  const candidates = [target.turn_started_at, target.turn_ended_at, target.context?.at, target.created_at];
  for (const step of target.steps || []) {
    if (step?.ended_at) candidates.push(step.ended_at);
    if (step?.started_at) candidates.push(step.started_at);
  }
  for (const turn of target.turns || []) {
    if (turn?.ended_at) candidates.push(turn.ended_at);
    if (turn?.started_at) candidates.push(turn.started_at);
  }
  let latest = null;
  for (const raw of candidates) {
    if (!raw) continue;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms) && (latest === null || ms > latest)) latest = ms;
  }
  return latest;
}

function hasLegitimateWatchdogHold(hub, thread, target, head, nowMs, isCompacting) {
  if (target.limited_until && Date.parse(target.limited_until) > nowMs) return true;
  const compacting = typeof isCompacting === 'function'
    ? isCompacting(target)
    : Boolean(target.compacting || (target.compact_hold_until && Date.parse(target.compact_hold_until) > nowMs));
  if (compacting || target.switching || target.recovery || target.restart_hold) return true;
  if (target.pending_submit_reconcile || Number.isInteger(target.awaiting_turn_end_seq)) return true;
  if (succession.blocksDelivery(thread, target)) return true;
  if (require('./live-restart.js').isPending(thread)) return true;
  if (require('./handoff.js').frozen(hub, thread) || thread._archive_input_hold) return true;
  const followDelivery = require('./project-follow-delivery.js');
  const followBlocked = head?.source === 'follow_update'
    ? followDelivery.blocksDelivery(hub, thread, target, head)
    : (Boolean(head) && followDelivery.blocksOrdinaryDelivery(hub, thread, target));
  if (followBlocked || target.permission_open || target.prompt_hold || target.needs_open) return true;
  const chain = target._message_start;
  if (chain?.alert) return true;
  if ((thread.cards || []).some(c => !c.answered
    && (c.session === target.name || (target.role === 'lead' && c.reason === 'sessions_ended'))
    && ['prompt_stuck', 'message_start_failed', 'sessions_ended'].includes(c.reason))) return true;
  if (chain && !chain.settled) {
    if (chain.provider_queued_at) return (nowMs - chain.provider_queued_at) < PROVIDER_QUEUED_BOUND_MS;
    return true;
  }
  return false;
}

// An ended session cannot take its queue again, so the user's or project lead's dismissal of its
// stall notice holds for that head. A notice dismissed while the session was live does not count.
function endedStallDismissed(thread, target) {
  const head = target.queue?.[0];
  return Boolean(head && !target.live && (thread.cards || []).some(c => c.reason === 'queue_stalled'
    && c.session === target.name && c.stall_case === 'ended' && c.head_id === head.id
    && c.answered && (c.resolved_by === 'user' || c.resolved_by === 'project-lead')));
}

function checkQueueWatchdog(hub, thread, target, opts = {}) {
  const nowMs = opts.now ?? hub.now?.() ?? Date.now();
  const thresholds = { ...WATCHDOG_DEFAULTS, ...(hub.watchdogThresholds || {}), ...(opts.thresholds || {}) };
  const head = target.queue?.[0] || null;
  let open = (thread.cards || []).find(c => c.kind === 'needs' && c.reason === 'queue_stalled' && c.session === target.name && !c.answered);
  let changed = false;
  const clearStall = () => {
    if (target._watchdog_stalled) {
      delete target._watchdog_stalled;
      changed = true;
    }
  };
  const native = require('./native-activity').get(hub, thread, target, nowMs);
  if (open?.stall_case === 'busy' && native && native.updated > Date.parse(open.created_at)
      && nowMs - native.updated < thresholds.busyMs) {
    resolveCard(open, 'app', 'Agent activity resumed');
    open = null;
    changed = true;
  }
  if (open && (!head || (open.head_id && head.id !== open.head_id))) {
    resolveCard(open, 'app', 'Queue head resolved');
    open = null;
    changed = true;
  }
  if (!head || open) {
    clearStall();
    return changed;
  }
  if (hasLegitimateWatchdogHold(hub, thread, target, head, nowMs, opts.isCompacting) || opts.canDeliver === true) {
    clearStall();
    return changed;
  }

  let kind = null;
  if (!target.live) {
    if (target.role === 'lead' || endedStallDismissed(thread, target)) {
      clearStall();
      return changed;
    }
    kind = 'ended';
  } else if (target.ready && target.turn_ended) {
    kind = 'idle';
  } else if (!target.turn_ended) {
    kind = 'busy';
  } else {
    clearStall();
    return changed;
  }

  let body = null;
  if (kind === 'busy') {
    const transcript = lastTranscriptActivityMs(target, nowMs);
    const lastActivity = native ? Math.max(transcript || 0, native.updated) : transcript;
    const activitySince = lastActivity
      ?? (target._watchdog_stalled?.case === 'busy' && target._watchdog_stalled?.head_id === head.id
        ? target._watchdog_stalled.since
        : nowMs);
    // When transcript activity is present, the busy timer is derived directly without writing
    // thread state on every queued message. Only persist a baseline when no activity timestamp exists.
    if (lastActivity === null) {
      if (!target._watchdog_stalled || target._watchdog_stalled.case !== 'busy'
          || target._watchdog_stalled.head_id !== head.id) {
        target._watchdog_stalled = { case: 'busy', head_id: head.id, since: activitySince };
        changed = true;
      }
    } else if (target._watchdog_stalled) {
      delete target._watchdog_stalled;
      changed = true;
    }
    if (nowMs - activitySince >= thresholds.busyMs) {
      body = target.transport === 'native'
        ? `${target.name} has ${target.queue.length} queued message(s). No new output or agent activity for 30 minutes. A quiet command may still be running.`
        : `${target.name} has been busy for over 30 minutes with no transcript activity and ${target.queue.length} message(s) waiting.`;
    }
  } else {
    if (!target._watchdog_stalled || target._watchdog_stalled.case !== kind || target._watchdog_stalled.head_id !== head.id) {
      target._watchdog_stalled = { case: kind, head_id: head.id, since: nowMs };
      changed = true;
    }
    const stalledMs = nowMs - target._watchdog_stalled.since;
    if (kind === 'ended' && stalledMs >= thresholds.endedMs) {
      body = `${target.name} ended with ${target.queue.length} message(s) waiting in its queue.`;
    } else if (kind === 'idle' && stalledMs >= thresholds.idleMs) {
      const reason = opts.blockReason
        || require('./sessions.js').deliveryBlockReason(hub, thread, target, false, Boolean(succession.ownedLimit(thread, target)), false, { head })
        || 'canDeliver_false';
      body = `${target.name} is idle with ${target.queue.length} message(s) waiting, but delivery is blocked by ${reason}.`;
    }
  }
  if (!body) return changed;
  addCard(thread, { kind: 'needs', title: 'Queued messages are stalled', reason: 'queue_stalled', body, head_id: head.id, stall_case: kind }, { system: true, session: target.name });
  return true;
}

function blocked(thread, target, requestedReason) {
  const open = thread.cards.find(c => c.reason === 'prompt_stuck' && c.session === target.name && !c.answered);
  if (target.queue?.length || open) {
    const reason = ['prompt', 'model_picker', 'draft', 'unknown'].includes(requestedReason) ? requestedReason : 'unknown';
    const waiting = leadInput.hasUnresolvedEnrolledReceipt(thread, target);
    const action = reason === 'prompt' ? 'its screen is showing a question, so nothing will be typed in. Open it from the Agents tab and answer it'
      : reason === 'model_picker' ? 'its screen is showing the model picker, so nothing will be typed in. Open it from the Agents tab and choose Back'
        : reason === 'draft' ? (waiting
          ? 'it has unfinished text in its message box, so nothing will be typed in. Open it from the Agents tab to inspect it, but do not change or resend it'
          : 'it has unfinished text in its message box, so nothing will be typed in. Open it from the Agents tab and clear or send it')
          : 'its screen shows something the app cannot read, so nothing will be typed in. Open it from the Agents tab and check it';
    const ending = waiting
      ? ". Wheelchair is still checking whether the lead received an earlier message, so messages stay held until that settles."
      : '; messages resume within about 5 minutes once its screen is clear, unless something else is holding them.';
    const body = `${target.name} has messages waiting, but ${action}${ending}`;
    const card = open || addCard(thread, { kind: 'needs', title: 'An agent is stuck on its screen', reason: 'prompt_stuck', body }, { system: true, session: target.name });
    if (open) open.body = body;
    target.prompt_hold = { card: card.id, reason };
  }
}

async function verdict(hub, thread, target, payload, { held, end, deliver }) {
  const record = () => { if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500); };
  const sampledAt = payload.sampled_at ?? payload.idle_since;
  const stale = !target.live || !target.ready
    || (payload.pane_generation != null && target.pane_generation != null && payload.pane_generation !== target.pane_generation)
    || (target.turn_started_at && Date.parse(target.turn_started_at) > Date.parse(sampledAt));
  if (stale) { record(); await hub.save(thread); return { ok: true }; }
  if (payload.type === 'idle-blocked') {
    if (!target._message_start?.alert) blocked(thread, target, payload.reason);
    record(); await hub.save(thread); return { ok: true };
  }
  const clearedPromptHold = Boolean(target.prompt_hold);
  if (target.prompt_hold) {
    const card = thread.cards.find(c => c.id === target.prompt_hold.card);
    if (card && !card.answered) resolveCard(card, 'app', 'Cleared');
    delete target.prompt_hold;
  }
  const otherHold = held(target, payload.submission?.id || target.active_submit_id) || succession.blocksDelivery(thread, target) || succession.gateClosed(target)
    || require('./handoff.js').frozen(hub, thread) || thread._archive_input_hold
    || leadInput.hasUnresolvedEnrolledReceipt(thread, target) || leadInput.hasUnsettledCompletionHold(thread, target);
  if (target.turn_ended || otherHold) {
    record(); await hub.save(thread);
    if (target.turn_ended && clearedPromptHold && !otherHold && typeof deliver === 'function') {
      await deliver();
    }
    return { ok: true };
  }
  await hub.save(thread);
  return end();
}
module.exports = { blocked, verdict, WATCHDOG_DEFAULTS, checkQueueWatchdog, endedStallDismissed, lastTranscriptActivityMs };
