'use strict';

const crypto = require('node:crypto');
const leadInput = require('./lead-input.js');
const succession = require('./succession.js');
const { addCard, resolveCard } = require('./cards.js');

const WATCHDOG_DEFAULTS = {
  idleMs: 3 * 60 * 1000,
  busyMs: 30 * 60 * 1000,
};
const PROVIDER_QUEUED_BOUND_MS = 10 * 60 * 1000;

function queueHeadKey(head) {
  if (!head) return null;
  if (head.id) return String(head.id);
  if (head._helper_card_id) return `card:${head._helper_card_id}`;
  return `hash:${crypto.createHash('sha256').update(JSON.stringify([head.source || '', head.at || '', head.text || ''])).digest('hex').slice(0, 16)}`;
}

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
  if (followBlocked || target.permission_open) return true;
  const chain = target._message_start;
  if (chain?.alert) return true;
  if ((thread.cards || []).some(c => !c.answered
    && c.session === target.name && c.reason === 'message_start_failed')) return true;
  if (chain && !chain.settled) {
    if (chain.provider_queued_at) return (nowMs - chain.provider_queued_at) < PROVIDER_QUEUED_BOUND_MS;
    return true;
  }
  return false;
}

async function checkQueueWatchdog(hub, thread, target, opts = {}) {
  const nowMs = opts.now ?? hub.now?.() ?? Date.now();
  const thresholds = { ...WATCHDOG_DEFAULTS, ...(hub.watchdogThresholds || {}), ...(opts.thresholds || {}) };
  const head = target.queue?.[0] || null;
  const headKey = queueHeadKey(head);
  let changed = false;
  const drop = key => { if (target[key] !== undefined) { delete target[key]; changed = true; } };
  drop('_watchdog_rearmed');
  if (!target.live || target._helper_stop_pending || require('./helper-recovery.js').privateEntry(head) || !head
      || hasLegitimateWatchdogHold(hub, thread, target, head, nowMs, opts.isCompacting)) {
    drop('_watchdog_stalled'); drop('_watchdog_busy_told_at');
    return changed;
  }
  const kind = target.ready && target.turn_ended ? 'idle' : !target.turn_ended ? 'busy' : null;
  if (!kind) { drop('_watchdog_stalled'); drop('_watchdog_busy_told_at'); return changed; }
  if (target._watchdog_stalled?.case !== kind || target._watchdog_stalled?.head_id !== headKey) {
    target._watchdog_stalled = { case: kind, head_id: headKey, since: nowMs };
    drop('_watchdog_busy_told_at');
    changed = true;
  }
  const clock = target._watchdog_stalled;
  if (kind === 'busy') {
    if ((target.steps || []).some(step => step?.started_at && !step.ended_at)) {
      drop('_watchdog_busy_told_at');
      return changed;
    }
    const native = require('./native-activity').get(hub, thread, target, nowMs);
    const transcript = lastTranscriptActivityMs(target, nowMs);
    const lastActivity = native ? Math.max(transcript || 0, native.updated) : transcript;
    if (lastActivity !== null && lastActivity > clock.since) {
      clock.since = lastActivity;
      drop('_watchdog_busy_told_at');
      changed = true;
    }
    if (nowMs - clock.since < thresholds.busyMs) return changed;
    if (target.role !== 'lead') {
      if (target._watchdog_busy_told_at === undefined || nowMs - target._watchdog_busy_told_at >= thresholds.busyMs) {
        await require('./quiet.js').tellBusyQueue(hub, thread, target);
        target._watchdog_busy_told_at = nowMs;
        changed = true;
      }
      return changed;
    }
  } else if (nowMs - clock.since < thresholds.idleMs) return changed;
  const before = target._stall && structuredClone(target._stall);
  await require('./quiet.js').report(hub, thread, target, 'queue', { delivery: 'not_sent', case: kind, since: clock.since });
  return changed || !require('node:util').isDeepStrictEqual(before, target._stall);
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
  const otherHold = held(target) || succession.blocksDelivery(thread, target) || succession.gateClosed(target)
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
module.exports = { blocked, verdict, WATCHDOG_DEFAULTS, checkQueueWatchdog, lastTranscriptActivityMs, queueHeadKey };
