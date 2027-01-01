'use strict';

const items = require('./items');
const upkeep = require('./upkeep');

async function view(owner, input) {
  const { key } = await owner.hub.linearBoard.project(input);
  const job = await owner.refresh(key);
  const context = await owner.context(input);
  const listing = await items.list(owner, input, context.entry);
  const merge_targets = [];
  for (const item of listing.linked) {
    const target = await items.mergeTarget(owner, listing.board, context.entry, null, null, item.id);
    if (target.allowed) merge_targets.push({ item: item.id, title: target.title });
  }
  const names = new Map(listing.board.groups.map(group => [group.id, group.name]));
  const counts = job && items.counts(job);
  const existing = job?.state === 'finished' ? new Set(job.rows.map(row => row.item)) : null;
  const new_items = existing ? listing.rows.filter(row => !existing.has(row.item)).length : job?.new_items;
  return {
    project_leads: await require('../project-lead').isOn(owner.hub),
    on: context.on, hold: context.hold, workspace: context.identity?.workspace || null,
    followed: context.entry?.follow || null, teams: context.entry?.teams || [],
    job: job && {
      id: job.id, state: job.state, reason: job.reason, waiting: job.waiting, rev: job.rev,
      can_resume: Boolean(job.approved_at) && !upkeep.scopeChanged(job, context),
      already_linked: job.already_linked, new_items, active_issues: job.active_issues,
      over_limit: job.active_issues !== null && job.active_issues + counts.create > 250,
      counts, wake: job.wake, labels: job.labels.map(label => ({ ...label, locked: items.locked(label), category_name: names.get(label.category) || null })),
      rows: job.rows.map(row => ({ ...row, category_name: names.get(row.category) || null, allowed: items.allowedActions(row), locked: items.locked(row) })),
      approved_at: job.approved_at, finished_at: job.finished_at
    }, merge_targets
  };
}
module.exports = { view };

async function itemPage(owner, input) {
  const { key } = await owner.hub.linearBoard.project(input);
  const job = await owner.refresh(key);
  const listing = await items.list(owner, input);
  const rows = (job?.rows || []).filter(row => !input.missing_only || !row.action);
  const start = input.after ? rows.findIndex(row => row.item === input.after) + 1 : 0;
  const slice = rows.slice(start, start + 25);
  const values = await Promise.all(slice.map(async row => {
    const item = listing.board.items.find(value => value.id === row.item);
    const thread = await owner.hub.thread(row.item);
    return { ...row, category_name: listing.board.groups.find(group => group.id === row.category)?.name || null,
      lane: item?.lane || null, text: row.kind === 'idea' ? require('../threads').stubParts(thread).text.slice(0, 4000) : '', allowed: items.allowedActions(row) };
  }));
  return { items: values, next: start + slice.length < rows.length ? slice.at(-1).item : null };
}
module.exports.items = itemPage;
