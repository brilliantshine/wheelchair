'use strict';

const { emptyPart } = require('../linear-board/store');
const { describe } = require('./steps');
const { reserveCreate } = require('../linear-board/actions');

function reserveParts(owner, draft, thread, run) {
  const pkg = thread.package;
  if (!pkg?.rev || pkg.rev !== pkg.confirmed_rev || pkg.stopped_at || thread.archived || run.unlinked) return [];
  const parent = run.issue_id;
  if (!parent || !draft.issues[parent] || draft.changes[parent]?.sending?.request.op === 'createIssue') return [];
  const team = owner.newIssueTeam(draft);
  if (!team) return [];
  const records = draft.updates.parts[thread.id] || {};
  const created = [];
  for (const item of pkg.items) {
    let record = records[item.id];
    if (item.thread || !record || record.create_refused || !record.text.title || !record.text.description) continue;
    if (record.cancelled) {
      record = records[item.id] = { ...emptyPart(), text: record.text };
    }
    if (record.issue_id) continue;
    created.push(reserveCreate(owner, draft, null, { target: { coordinator: thread.id, item: item.id },
      team_id: team, parent_id: parent, title: record.text.title,
      description: describe({ description: record.text.description, suffix: record.suffix }) }));
  }
  return created;
}

module.exports = { reserveParts };
