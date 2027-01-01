'use strict';

const { emptyPart } = require('../linear-board/store');
const { ensureRun, scope } = require('./runs');
const rounds = require('../rounds');
const { describe } = require('./steps');
const { reserveCreate } = require('../linear-board/actions');
const changes = require('../linear-board/changes');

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

function cancelRemoved(draft, thread) {
  const pkg = thread.package;
  if (!pkg?.rev || pkg.rev !== pkg.confirmed_rev) return [];
  const records = draft.updates.parts[thread.id] || {};
  const present = new Set(pkg.items.map(item => item.id));
  const changed = [];
  for (const [item, record] of Object.entries(records)) {
    if (present.has(item) || record.cancelled) continue;
    if (!record.issue_id) { delete records[item]; continue; }
    record.cancelled = true;
    if (record.finish_refused) continue;
    changes.finish(draft, record.issue_id, 'canceled', { run: { coordinator: thread.id, item } });
    changed.push(record.issue_id);
  }
  return changed;
}

function moveStarted(draft, coordinator, item, member) {
  const records = draft.updates.parts[coordinator];
  const part = records?.[item];
  if (!part || part.cancelled) return false;
  const link = draft.links[member.id];
  if (link && part.issue_id && link.issue_id !== part.issue_id) return false;
  const run = ensureRun(draft, member);
  if (run.issue_id && part.issue_id && run.issue_id !== part.issue_id) return false;
  run.text = { ...part.text, ...run.text };
  if (part.issue_id) {
    run.issue_id = part.issue_id;
    run.made_here = true;
    run.linear = { ...part.linear, ...run.linear };
    run.tried = { ...part.tried, ...run.tried };
    run.hands_off = [...new Set([...part.hands_off, ...run.hands_off])];
    run.suffix = part.suffix || run.suffix;
    if (part.finish_refused) run.finish_refused = true;
    draft.links[member.id] = { issue_id: part.issue_id, round: rounds.number(member) };
  }
  for (const row of draft.updates.outbox) {
    if (row.owner.coordinator === coordinator && row.owner.item === item) row.owner = { thread: member.id, round: rounds.number(member) };
  }
  delete records[item];
  return true;
}

function missing(entry, thread, run, stopped) {
  if (!thread.package || stopped || scope(entry, thread) !== 'saved' || run?.unlinked || rounds.imported(thread)) return [];
  const records = entry.updates?.parts?.[thread.id] || {};
  return thread.package.items.filter(item => {
    if (item.thread) return false;
    const part = records[item.id];
    return !part?.text.title || !part?.text.description || part.create_refused;
  }).map(item => item.id);
}

module.exports = { reserveParts, cancelRemoved, moveStarted, missing };
