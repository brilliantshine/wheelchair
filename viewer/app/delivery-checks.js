'use strict';

const leadInput = require('./lead-input.js');
const succession = require('./succession.js');
const { addCard, resolveCard } = require('./cards.js');

async function verdict(hub, thread, target, payload, { held, end }) {
  const record = () => { if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500); };
  const sampledAt = payload.sampled_at ?? payload.idle_since;
  const stale = !target.live || !target.ready
    || (payload.pane_generation != null && target.pane_generation != null && payload.pane_generation !== target.pane_generation)
    || (target.turn_started_at && Date.parse(target.turn_started_at) > Date.parse(sampledAt));
  if (stale) { record(); await hub.save(thread); return { ok: true }; }
  if (payload.type === 'idle-blocked') {
    const open = thread.cards.find(c => c.reason === 'prompt_stuck' && c.session === target.name && !c.answered);
    if (target.queue?.length && !open) {
      const reason = ['prompt', 'draft', 'unknown'].includes(payload.reason) ? payload.reason : 'unknown';
      const action = reason === 'prompt' ? 'its screen is showing a question, so nothing will be typed in. Open it from the Agents tab and answer it'
        : reason === 'draft' ? 'it has unfinished text in its message box, so nothing will be typed in. Open it from the Agents tab and clear or send it'
          : 'its screen shows something the app cannot read, so nothing will be typed in. Open it from the Agents tab and check it';
      const ending = leadInput.hasUnresolvedEnrolledReceipt(thread, target)
        ? ". A message to it may not have gone through; if its messages don't resume, restart the lead."
        : '; messages resume within about 5 minutes once its screen is clear, unless something else is holding them.';
      const card = addCard(thread, { kind: 'needs', title: 'An agent is stuck on its screen', reason: 'prompt_stuck', body: `${target.name} has messages waiting, but ${action}${ending}` }, { system: true, session: target.name });
      target.prompt_hold = { card: card.id, reason };
    }
    record(); await hub.save(thread); return { ok: true };
  }
  if (target.prompt_hold) {
    const card = thread.cards.find(c => c.id === target.prompt_hold.card);
    if (card && !card.answered) resolveCard(card, 'app', 'Cleared');
    delete target.prompt_hold;
  }
  if (target.turn_ended || held(target) || succession.blocksDelivery(thread, target) || succession.gateClosed(target)
    || require('./handoff.js').frozen(hub, thread) || thread._archive_input_hold
    || leadInput.hasUnresolvedEnrolledReceipt(thread, target) || leadInput.hasUnsettledCompletionHold(thread, target)) {
    record(); await hub.save(thread); return { ok: true };
  }
  await hub.save(thread);
  return end();
}
module.exports = { verdict };
