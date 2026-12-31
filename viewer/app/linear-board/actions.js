'use strict';

const { appError } = require('../state');
const boards = require('../boards');
const match = require('./match');
const { applyIssue } = require('./sync');

async function link(owner, input) {
  const item = await owner.project(input);
  const entry = await owner.store.get(item.key);
  if (!await owner.on(item, entry)) throw appError(409, 'Linear board is off');
  const linear = await owner.handle(item);
  const record = await linear.issue(input.issue);
  if (!match.isInScope(record, entry.follow)) throw appError(422, 'Issue is outside the followed set');
  const board = await boards.getLocalBoard(owner.hub, input);
  const target = board.items.find(row => row.id === input.thread);
  if (!target) throw appError(404, 'Thread not found on this board');
  const snapshots = new Map();
  for (const id of Object.keys(entry.links)) snapshots.set(id, await owner.hub.threadSnapshot(id));
  owner.sync.touch(item.key, record.id);
  await owner.store.change(item.key, async draft => {
    if (draft.rev !== entry.rev || !await owner.on(item, draft)) throw appError(409, 'Settings changed');
    if (draft.links[input.thread]) throw appError(409, 'This item already has an issue.');
    for (const [id, link] of Object.entries(draft.links)) {
      if (link.issue_id !== record.id) continue;
      const existing = snapshots.get(id);
      if (existing && !existing.archived) throw appError(409, `Already linked to ${existing.title || existing.slug || id}.`);
      delete draft.links[id];
    }
    draft.links[input.thread] = { issue_id: record.id };
    delete draft.placements[record.id];
    await applyIssue(owner.hub, draft, record, board, { baseline: true });
    if (target.is_stub) {
      const state = draft.states.find(row => row.id === record.state_id);
      const lanes = draft.lanes[record.team_id] || match.defaultLanes(draft.states.filter(row => row.team_id === record.team_id));
      const matching = match.matchingLabels(board.groups, draft.labels, record.team_id);
      const group = match.groupForNewCard({ now: record.label_ids, matching });
      const move = { thread: input.thread, lane: match.laneForState(state, lanes) };
      if (group !== null) move.group = group;
      await boards.moveItems(owner.hub, { ...input, moves: [move] });
    }
  });
  return { ok: true };
}

async function unlink(owner, input) {
  const item = await owner.project(input);
  const entry = await owner.store.get(item.key);
  if (!await owner.on(item, entry)) throw appError(409, 'Linear board is off');
  const board = await boards.getLocalBoard(owner.hub, input);
  if (!board.items.some(row => row.id === input.thread)) throw appError(404, 'Thread not found on this board');
  const id = entry.links[input.thread]?.issue_id;
  if (!id) throw appError(404, 'Issue not linked');
  owner.sync.touch(item.key, id);
  await owner.store.change(item.key, async draft => {
    if (draft.rev !== entry.rev || draft.links[input.thread]?.issue_id !== id || !await owner.on(item, draft)) throw appError(409, 'Link changed');
    delete draft.links[input.thread];
    if (draft.changes[id]) draft.changes[id].waiting = null;
    const saved = draft.issues[id];
    if (saved) await applyIssue(owner.hub, draft, saved.record, board, { baseline: true });
  });
  return { ok: true };
}
module.exports = { link, unlink };

async function move(owner, input) {
  const { project, thread, seen } = input;
  const machine = input.machine || 'hub';
  if (seen !== undefined && (!seen || typeof seen !== 'object' || Array.isArray(seen) ||
      Object.keys(seen).sort().join() !== 'assignee_id,label_ids,state_id' ||
      !['assignee_id', 'state_id'].every(key => seen[key] === null || typeof seen[key] === 'string' && seen[key].length > 0) ||
      !Array.isArray(seen.label_ids) || seen.label_ids.some(id => typeof id !== 'string' || !id))) throw appError(400, 'Invalid seen values');
  if (Object.hasOwn(input, 'lane') && !boards.LANES.includes(input.lane)) throw appError(400, 'invalid lane');
  const place = { thread, ...(Object.hasOwn(input, 'lane') ? { lane: input.lane } : {}),
    ...(Object.hasOwn(input, 'group') ? { group: input.group } : {}) };
  let item;
  try { item = await owner.project({ machine, project }); }
  catch (error) {
    if (error.status !== 400) throw error;
    return (await boards.moveItems(owner.hub, { machine, project, moves: [place] })).updated[0];
  }
  const entry = await owner.store.get(item.key);
  if (!await owner.on(item, entry) || !entry.links[thread]?.issue_id) {
    const result = await boards.moveItems(owner.hub, { machine, project, moves: [place] });
    return result.updated[0];
  }
  const id = entry.links[thread].issue_id;
  const local = await boards.getLocalBoard(owner.hub, input);
  if (!local.items.some(row => row.id === thread)) throw appError(404, 'Thread not found on this board');
  let result;
  await owner.store.change(item.key, async (draft, exists, save) => {
    if (!exists || draft.rev !== entry.rev || draft.links[thread]?.issue_id !== id || !await owner.on(item, draft)) throw appError(409, 'Link changed');
    const record = draft.issues[id].record;
    const state = draft.states.find(row => row.id === record.state_id);
    const lanes = draft.lanes[record.team_id] || match.defaultLanes(draft.states.filter(row => row.team_id === record.team_id));
    const changes = require('./changes');
    const targetState = draft.states.find(row => row.id === changes.heading(draft, id, 'lane'));
    const target = Object.hasOwn(place, 'lane') ? match.laneMove({ lane: place.lane, lanes, heading_state: targetState, status: match.issueStatus(record, state) }) : undefined;
    if (target !== undefined) changes.wish(draft, id, { lane: target }, seen || { state_id: record.state_id }, place);
    if (draft.changes[id]?.waiting) await save();
    result = (await boards.moveItems(owner.hub, { machine, project, moves: [place] })).updated[0];
    if (draft.changes[id]?.waiting) {
      draft.changes[id].waiting.place = null;
      changes.promote(draft, id);
    }
  });
  await require('./changes').handOver(owner, item, id);
  return result;
}

module.exports.move = move;
