'use strict';

const leadInput = require('./lead-input.js');
const succession = require('./succession.js');
const { addCard, resolveCard } = require('./cards.js');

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
module.exports = { blocked, verdict };
