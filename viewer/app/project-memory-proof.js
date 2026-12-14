'use strict';

const { appError } = require('./state.js');

// This runs under the project/thread lock after the machine relay is admitted.
async function correctionProof(hub, thread, liveLead, correctedText, machineProof) {
  const refuse = () => { throw appError(422, 'the current user correction could not be verified; the entry has not changed'); };
  const p = machineProof, s = liveLead;
  if (!p || !s || s.status !== 'ready' || s.live !== true || s.turn_ended === true || p.session !== s.name || !p.submit_id || !p.active ||
      p.session_instance == null || p.pane_generation == null ||
      p.session_instance !== s.session_instance || p.pane_generation !== s.pane_generation) refuse();
  const sent = (thread.sent || []).filter(e => e.to === s.name).at(-1);
  if (!sent || !sent.queue_id || !sent.submit_id || sent.submit_id !== p.submit_id ||
      sent.private || sent.hidden || sent.private_secret_notice || sent.retracted_at || sent.imported || sent.system) refuse();
  if (p.turn_id) {
    const hold = s.active_completion_hold;
    if (!hold || hold.submit_id !== sent.submit_id || hold.session !== s.name || hold.ended_awaiting_completion ||
        hold.session_instance !== p.session_instance || hold.pane_generation !== p.pane_generation || hold.turn_id !== p.turn_id ||
        sent.receipt_binding?.session_instance !== p.session_instance || sent.receipt_binding?.pane_generation !== p.pane_generation) refuse();
  } else {
    const hold = s.legacy_completion_hold;
    if (!Number.isInteger(p.turn_end_seq) || !Number.isInteger(p.forwarded_turn_end_seq) || !hold ||
        hold.submit_id !== sent.submit_id || hold.pane_generation !== p.pane_generation ||
        (Number.isInteger(hold.start_seq) && hold.start_seq !== p.forwarded_turn_end_seq) ||
        (Number.isInteger(hold.prior_seq) && hold.prior_seq > p.forwarded_turn_end_seq)) refuse();
  }
  let text = sent.visible_text || sent.text;
  if (typeof text !== 'string') refuse();
  if (sent.source === 'card') {
    const match = /^\[card ([^\]]+)\] (answered|picked): ([\s\S]+)$/.exec(text);
    const card = match && (thread.cards || []).find(c => c.id === match[1]);
    if (!card || card.kind !== 'question' || card.session !== s.name || !card.answered || card.answered_by != null ||
        card.retracted_at || card.replaced || card.system || card.imported || card.answered_action !== match[2] || card.answered_value !== match[3]) refuse();
    text = match[3];
  } else if (sent.source !== 'user' || /^\s*\[(?:wc:|card\s)/i.test(text)) refuse();
  const normalize = value => typeof value === 'string' ? value.normalize('NFKC').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim().toLowerCase() : '';
  const detail = normalize(correctedText);
  if (!detail || !normalize(text).includes(detail)) refuse();
  return { session: s.name, queue_id: sent.queue_id, submit_id: sent.submit_id };
}
module.exports = { correctionProof };
