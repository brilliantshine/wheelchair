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
