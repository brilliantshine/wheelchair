'use strict';
const boards = require('../boards');
const match = require('../linear-board/match');

async function issues(owner, input) {
  const { entry, linear } = await owner.hub.linearBoard.scoped(input);
  const filter = { [entry.follow.kind === 'team' ? 'team_id' : 'project_id']: entry.follow.id, text: input.query || '', open: true };
  const page = await linear.issues({ filter, after: input.after || null });
  const board = await boards.getLocalBoard(owner.hub, input);
  const job = await owner.store.get((await owner.hub.linearBoard.project(input)).key);
  return { items: page.items.filter(record => match.isInScope(record, entry.follow) && match.issueStatus(record, entry.states.find(state => state.id === record.state_id)) === 'open').map(record => {
    const item = board.items.find(candidate => entry.links[candidate.id]?.issue_id === record.id);
    const row = job?.rows.find(candidate => candidate.action === 'link' && candidate.issue?.id === record.id);
    return { id: record.id, identifier: record.identifier, title: record.title, url: record.url,
      linked_to: item ? { item: item.id, title: item.title } : row ? { item: row.item, title: row.title } : null };
  }), next: page.next };
}
module.exports = { issues };
