'use strict';

const { appError } = require('./state.js');

async function pressReach(hub, thread, card, input, { prefix, attribute, recoveryHoldTarget }) {
  if (input.action !== 'picked' || !['allow', "don't allow"].includes(input.value)) throw appError(400, 'unknown card press');
  if (card.answered) throw appError(422, 'card is already answered');
  const { recoveryHold, lead } = recoveryHoldTarget(thread);
  let text = `picked: ${input.value}`;
  if (input.value === 'allow') {
    const peers = require('./peers.js');
    const { target, reason } = await peers.reachTarget(hub, thread, card.thread);
    if (reason) { card.allow_failed = reason; text = `allow failed: ${reason}`; }
    else if (!peers.linked(thread, target)) {
      thread.lead_links ||= [];
      thread.lead_links.push(target.id);
    }
  }
  card.answered = true;
  card.answered_at = new Date().toISOString();
  attribute();
  card.answered_action = 'picked';
  card.answered_value = input.value;
  thread.user_at = new Date().toISOString();
  await hub.enqueue(thread, lead.name, `${prefix}[card ${card.id}] ${text}`, 'card', false, recoveryHold ? { deliver: false } : {});
  return { queued: true, text };
}

async function pressPermit(hub, thread, card, input, { prefix, attribute, recoveryHoldTarget }) {
  if (input.action !== 'picked' || !['allow', "don't allow"].includes(input.value)) throw appError(400, 'unknown card press');
  if (card.answered) throw appError(422, 'card is already answered');
  const { recoveryHold, lead } = recoveryHoldTarget(thread);
  let text = `picked: ${input.value}`;
  if (input.value === 'allow') {
    const { others, multiMachines } = await require('./cards.js').permitContext(hub, thread);
    // No await from here to the assignment: the checks and the claim are one step.
    const reason = require('./cards.js').permitConflict(thread, others, card.pr_url, card.head_branch, multiMachines);
    if (reason) { card.allow_failed = reason; text = `allow failed: ${reason}`; }
    else thread.target_pr = { url: card.pr_url, number: card.pr_number, head_branch: card.head_branch, title: card.pr_title, author: card.pr_author, card: card.id, allowed_at: new Date().toISOString() };
  }
  card.answered = true;
  card.answered_at = new Date().toISOString();
  attribute();
  card.answered_action = 'picked';
  card.answered_value = input.value;
  thread.user_at = new Date().toISOString();
  await hub.enqueue(thread, lead.name, `${prefix}[card ${card.id}] ${text}`, 'card', false, recoveryHold ? { deliver: false } : {});
  return { queued: true, text };
}

module.exports = { pressReach, pressPermit };
