'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { correctionProof } = require('../app/project-memory-proof.js');

function fixture() {
  const binding = { session_instance: 'instance', pane_generation: 1 };
  const lead = { name: 'lead', status: 'ready', live: true, turn_ended: false, ...binding, active_completion_hold: { session: 'lead', submit_id: 'submit', turn_id: 'turn', ...binding } };
  const entry = { to: 'lead', source: 'user', text: 'Correction: the color is blue', queue_id: 'queue', submit_id: 'submit', receipt_binding: binding };
  return { lead, entry, thread: { sent: [entry], cards: [] }, proof: { session: 'lead', submit_id: 'submit', turn_id: 'turn', active: true, ...binding } };
}
const check = f => correctionProof({}, f.thread, f.lead, 'the color is blue', f.proof);
test('delivered current user input and verified human question answers', async () => {
  const f = fixture(); assert.equal((await check(f)).queue_id, 'queue');
  f.entry.source = 'card'; f.entry.text = '[card q] answered: The color is blue';
  f.thread.cards.push({ id: 'q', kind: 'question', session: 'lead', answered: true, answered_action: 'answered', answered_value: 'The color is blue' });
  assert.equal((await check(f)).submit_id, 'submit');
});
test('rejects forged, stale, private, queued and other-session input', async () => {
  const mutations = [
    f => { f.proof = null; }, f => { f.proof.session = 'other'; },
    f => { f.proof.submit_id = 'old'; }, f => { f.proof.turn_id = 'old'; },
    f => { f.proof.active = false; }, f => { f.lead.active_completion_hold.ended_awaiting_completion = true; },
    f => { delete f.entry.queue_id; }, f => { delete f.entry.submit_id; },
    f => { f.entry.private = true; }, f => { f.entry.source = 'system'; },
    f => { f.entry.text = '[wc:project-lead] the color is blue'; },
    f => { f.thread.sent.push({ to: 'lead', source: 'user', text: 'later' }); },
    f => { f.entry.receipt_binding = { session_instance: 'other', pane_generation: 1 }; },
    f => { f.entry.source = 'card'; f.entry.text = '[card q] answered: The color is blue'; f.thread.cards.push({ id: 'q', kind: 'question', session: 'lead', answered: true, answered_by: 'assistant', answered_action: 'answered', answered_value: 'The color is blue' }); },
    f => { f.entry.source = 'card'; f.entry.text = '[card q] answered: The color is blue'; f.thread.cards.push({ id: 'q', kind: 'question', session: 'other', answered: true, answered_action: 'answered', answered_value: 'The color is blue' }); },
    f => { f.entry.source = 'card'; f.entry.text = '[card q] answered: The color is blue'; f.thread.cards.push({ id: 'q', kind: 'question', session: 'lead', answered: true, answered_action: 'answered', answered_value: 'different' }); },
  ];
  for (const mutate of mutations) { const f = fixture(); mutate(f); await assert.rejects(check(f)); }
});
test('legacy delivered submission requires a matching active hold and machine turn', async () => {
  const legacy = () => {
    const f = fixture();
    delete f.proof.turn_id; f.proof.turn_end_seq = 4; f.proof.forwarded_turn_end_seq = 4;
    delete f.lead.active_completion_hold;
    f.lead.legacy_completion_hold = { submit_id: 'submit', pane_generation: 1, prior_seq: 4 };
    delete f.entry.receipt_binding;
    return f;
  };
  const f = legacy(); assert.equal((await check(f)).submit_id, 'submit');
  f.lead.legacy_completion_hold.start_seq = 4; assert.equal((await check(f)).queue_id, 'queue');
  const mutations = [
    f => { f.proof.turn_end_seq = undefined; },
    f => { f.proof.forwarded_turn_end_seq = undefined; },
    f => { f.lead.legacy_completion_hold.start_seq = 5; },
    f => { f.lead.legacy_completion_hold.prior_seq = 5; },
    f => { f.lead.legacy_completion_hold.pane_generation = 2; },
    f => { f.lead.legacy_completion_hold.submit_id = 'other'; },
    f => { f.proof.pane_generation = 2; },
    f => { f.lead.turn_ended = true; },
    f => { delete f.lead.legacy_completion_hold; },
    f => { f.entry.submit_id = 'other'; },
    f => { f.thread.sent.push({ to: 'lead', source: 'user', text: 'later', queue_id: 'q2' }); },
  ];
  for (const mutate of mutations) { const g = legacy(); mutate(g); await assert.rejects(check(g)); }
});
