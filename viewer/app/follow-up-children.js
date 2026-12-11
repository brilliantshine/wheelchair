'use strict';

// Private board ledger. All transitions use boards.change, never the parent thread queue.
const crypto = require('node:crypto');
const boards = require('./boards.js');
const { appError } = require('./state.js');

const entry = (board, parent, proposal) => board.follow_up_reservations?.[parent]?.[proposal];
const witness = (thread, parent, proposal) => thread?._proposal?.parent === parent && thread._proposal.proposal === proposal;
function retireOnBoard(board, reservation) {
  if (reservation.state === 'published') return;
  reservation.state = 'retired';
  delete board.items[reservation.child_id];
}
async function key(hub, parent) { return (await boards.resolveProject(hub, parent.machine, parent.project)).identityKey; }

// reserve(hub, parent, proposal, groupId, deliveryId, decisionId): stable IDs for one approved decision.
async function reserve(hub, parent, proposal, groupId, deliveryId, decisionId) {
  return boards.change(hub, await key(hub, parent), board => {
    const reservations = ((board.follow_up_reservations ||= {})[parent.id] ||= {});
    const old = reservations[proposal];
    if (old) {
      if (old.state === 'retired') throw appError(422, 'the approved group no longer exists; offer fresh scope');
      if (old.group_id !== groupId || old.decision_id !== decisionId) throw appError(409, 'the reserved follow-up is unavailable; offer fresh scope');
      return { ...old };
    }
    if (groupId !== null && !board.groups.some(g => g.id === groupId)) throw appError(422, 'the approved group no longer exists; offer fresh scope');
    return { ...(reservations[proposal] = { child_id: crypto.randomBytes(6).toString('hex'), card_id: deliveryId || crypto.randomUUID(), group_id: groupId, decision_id: decisionId, state: 'reserved' }) };
  });
}
async function transition(hub, parent, proposal, action) {
  const result = await boards.change(hub, await key(hub, parent), board => {
    const r = entry(board, parent.id, proposal);
    if (!r) throw appError(409, 'follow-up reservation missing');
    if (r.state === 'published') return { ...r };
    if (r.state === 'retired') return { ...r };
    if (r.group_id !== null && !board.groups.some(g => g.id === r.group_id)) {
      retireOnBoard(board, r); return { ...r };
    }
    if (action === 'place') {
      board.items[r.child_id] = { lane: 'up_next', group: r.group_id, group_explicit: false };
      r.state = 'placed';
    } else if (action === 'publish') {
      const item = board.items[r.child_id];
      if (r.state !== 'placed' || !item || item.group !== r.group_id) throw appError(409, 'approved follow-up placement is missing');
      r.state = 'published';
    }
    return { ...r };
  });
  if (result.state === 'retired') throw appError(422, 'the approved group no longer exists; offer fresh scope');
  return result;
}
// retire(hub, parent, proposal) removes unpublished placement; published children stay published.
async function retire(hub, parent, proposal) {
  return boards.change(hub, await key(hub, parent), board => {
    const r = entry(board, parent.id, proposal);
    if (!r) throw appError(409, 'follow-up reservation missing');
    retireOnBoard(board, r);
    return { ...r };
  });
}
// place/publish(hub, parent, proposal) commit separately; deletion shares their queue.
const place = (hub, parent, proposal) => transition(hub, parent, proposal, 'place');
const publish = (hub, parent, proposal) => transition(hub, parent, proposal, 'publish');
// snapshot(hub) is loaded once per discovery request; visible(snapshot, thread) is synchronous.
const snapshot = hub => boards.load(hub);
function visible(data, thread) {
  const mark = thread?._proposal;
  if (!mark) return true;
  for (const board of Object.values(data.projects || {})) {
    const r = entry(board, mark.parent, mark.proposal);
    if (r && r.child_id === thread.id && r.state === 'published') return true;
  }
  return false;
}
async function assertPublished(hub, thread) {
  if (!thread?._proposal) return;
  if (!visible(await snapshot(hub), thread)) throw appError(409, 'this follow-up is not yet available');
}
// firstEffect(hub, parent, card, proposal, reservation) creates or recovers the
// witnessed child, then durably places and publishes it. Caller already reserved
// and validated authority; the returned child and reservation.card_id link the effect.
async function firstEffect(hub, parent, card, proposal, reservation) {
  const child = await require('./threads.js').createStub(hub, parent, card, { ...reservation, proposal });
  await module.exports.place(hub, parent, proposal);
  await module.exports.publish(hub, parent, proposal);
  return child;
}
// Check that recovery keeps the approved destination and does not overwrite another placement.
async function placement(hub, parent, reservation) {
  const board = boards.boardOf(await snapshot(hub), await key(hub, parent));
  if (reservation.group_id !== null && !board.groups.some(group => group.id === reservation.group_id)) return false;
  const item = board.items[reservation.child_id];
  return reservation.state === 'placed' ? Boolean(item && item.group === reservation.group_id && item.lane === 'up_next') : !item;
}
// lookup(hub, parent, proposal) gives T6 the original IDs and publication state as link evidence.
async function lookup(hub, parent, proposal) {
  const board = boards.boardOf(await snapshot(hub), await key(hub, parent));
  const r = entry(board, parent.id, proposal);
  return r ? { ...r } : null;
}
module.exports = { reserve, place, publish, retire, retireOnBoard, firstEffect, lookup, placement, snapshot, visible, assertPublished, witness };
