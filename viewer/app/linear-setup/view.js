'use strict';

const items = require('./items');
const threads = require('../threads');

async function view(owner, input) {
  const context = await owner.context(input);
  const job = await owner.refresh(context.key);
  const listing = await items.list(owner, input);
  const merge_targets = [];
  for (const item of listing.linked) {
    if (owner.hub.linearBoard.sendingCreate(context.entry, item.id)) continue;
    const thread = await owner.hub.thread(item.id);
    if (threads.isUnopenedStub(owner.hub, thread) && !item.package_of && !item.saving_files) {
      merge_targets.push({ item: item.id, title: item.title });
    }
  }
  const counts = job && items.counts(job);
  return {
    on: context.on, hold: context.hold, workspace: context.identity?.workspace || null,
    follow: context.entry?.follow || null, teams: context.entry?.teams || [],
    job: job && {
      id: job.id, state: job.state, reason: job.reason, waiting: job.waiting, rev: job.rev,
      already_linked: job.already_linked, new_items: job.new_items, active_issues: job.active_issues,
      over_limit: job.active_issues !== null && job.active_issues + counts.create > 250,
      counts, wake: job.wake, labels: job.labels,
      rows: job.rows.map(row => ({ ...row, allowed: items.allowedActions(row), locked: Boolean(row.issue_id && row.attempt && !row.result) })),
      approved_at: job.approved_at, finished_at: job.finished_at
    }, merge_targets
  };
}
module.exports = { view };
