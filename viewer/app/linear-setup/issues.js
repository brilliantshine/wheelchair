'use strict';
const boards = require('../boards');
const { issueIsOpen, issueUse } = require('./items');

async function issues(owner, input) {
  const { item, entry, linear } = await owner.hub.linearBoard.scoped(input);
  const filter = { [entry.follow.kind === 'team' ? 'team_id' : 'project_id']: entry.follow.id, text: input.query || '', open: true };
  const page = await linear.issues({ filter, after: input.after || null });
  const board = await boards.getLocalBoard(owner.hub, input);
  const job = await owner.store.get(item.key);
  const teamStates = new Map();
  const open = await Promise.all(page.items.map(record => issueIsOpen(linear, entry, record, teamStates)));
  return { items: page.items.filter((_, index) => open[index]).map(record => ({
    id: record.id, identifier: record.identifier, title: record.title, url: record.url,
    linked_to: issueUse(board, entry, job, record.id)
  })), next: page.next };
}
module.exports = { issues };
