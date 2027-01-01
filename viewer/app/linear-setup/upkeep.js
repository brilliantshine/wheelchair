'use strict';

const { Store } = require('./store');
const items = require('./items');
const labels = require('./labels');
const notice = require('./notice');
const SCOPE_CHANGED = 'The board now follows something else in Linear. Start again to compare with it.';
const HOLD = { 'linear-off': 'Turn Linear on for this project first.', 'signed-out': 'Sign in to Linear again first.' };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function scopeChanged(job, context) {
  if (!context.identity || context.signedOut) return false;
  const { workspace, person } = context.identity;
  const follow = context.entry?.follow;
  return workspace.id !== job.workspace_id || person.id !== job.person?.id ||
    follow?.kind !== job.follow?.kind || follow?.id !== job.follow?.id;
}

function scheduleCount(owner, key, job, context) {
  if (owner.closed || context.hold || !context.on || !['comparing', 'ready'].includes(job.state)) return;
  const now = owner.hub.now();
  const countKey = job.id;
  if (owner.countRunning.has(countKey) || now - (owner.counts.get(countKey) ?? -Infinity) < 300000) return;
  owner.counts.set(countKey, now);
  const run = Promise.resolve().then(() => context.linear.activeIssueCount(251)).then(count => owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || !['comparing', 'ready'].includes(draft.state) || draft.active_issues === count) return Store.NO_CHANGE;
    draft.active_issues = count;
  })).catch(error => { if (!error.kind && !Number.isInteger(error.status)) console.error('linear setup count: internal'); }).finally(() => owner.countRunning.delete(countKey));
  owner.countRunning.set(countKey, run);
}

async function refreshOnce(owner, key) {
  const job = await owner.store.get(key);
  if (!job) return null;
  const [machine, project] = JSON.parse(key);
  const input = { machine, project };
  const context = await owner.context(input);
  const different = scopeChanged(job, context);
  const eligible = !different && !context.hold && context.on && ['comparing', 'ready'].includes(job.state);
  const countFinished = !different && !context.hold && context.on && job.state === 'finished';
  const listing = eligible || countFinished ? await items.list(owner, input, context.entry) : null;
  let stateChanged = false;
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id) return Store.NO_CHANGE;
    const before = JSON.stringify(draft);
    const oldState = draft.state;
    const oldReason = draft.reason;
    if (different && draft.state !== 'finished') {
      draft.state = 'stopped'; draft.reason = SCOPE_CHANGED;
    } else if (context.hold && draft.state === 'running') {
      draft.state = 'paused';
      draft.reason = HOLD[context.hold];
    }
    let changedProposal = false;
    if (listing && ['comparing', 'ready'].includes(draft.state)) {
      const existing = new Map(draft.rows.map(row => [row.item, row]));
      const fresh = new Map(listing.rows.map(row => [row.item, row]));
      const boardIds = new Set(listing.board.items.map(row => row.id));
      const next = draft.rows.filter(row => boardIds.has(row.item) && fresh.has(row.item));
      for (const row of next) {
        const updated = fresh.get(row.item);
        if (!updated) continue;
        let rowChanged = false;
        for (const field of ['title', 'kind', 'category', 'attachments', 'package_part']) if (!same(row[field], updated[field])) {
          row[field] = updated[field]; rowChanged = true;
        }
        if (row.action && !items.allowedActions(row).includes(row.action)) {
          row.original_action ||= row.action; row.action = 'leave'; rowChanged = true;
        }
        if (rowChanged) { row.rev++; changedProposal = true; }
      }
      if (draft.state === 'comparing') next.push(...listing.rows.filter(row => !existing.has(row.item)));
      const newItems = listing.rows.filter(row => !existing.has(row.item)).length;
      if (!same(draft.rows.map(row => row.item), next.map(row => row.item))) changedProposal = true;
      draft.rows = next;
      draft.already_linked = listing.already_linked;
      draft.new_items = draft.state === 'ready' ? newItems : 0;
      if (!draft.approved_at) {
        const nextLabels = labels.derive(draft, listing.board, context.entry);
        if (!same(draft.labels, nextLabels)) { draft.labels = nextLabels; changedProposal = true; }
      }
      if (draft.state === 'comparing' && draft.rows.every(row => row.action)) draft.state = 'ready';
    } else if (listing && draft.state === 'finished') {
      const existing = new Set(draft.rows.map(row => row.item));
      draft.new_items = listing.rows.filter(row => !existing.has(row.item)).length;
    }
    if (changedProposal) draft.rev++;
    stateChanged = oldState !== draft.state || (draft.state === 'stopped' && oldReason !== draft.reason);
    if (JSON.stringify(draft) === before) return Store.NO_CHANGE;
  });
  if (stateChanged) await notice.changed(owner, key);
  const updated = await owner.store.get(key);
  if (eligible) scheduleCount(owner, key, updated, context);
  return updated;
}

function queue(owner, key, operation, isRefresh = false) {
  const previous = owner.upkeepQueue.get(key);
  const run = (previous ? previous.run.catch(() => {}) : Promise.resolve())
    .then(operation).finally(() => {
      if (owner.upkeepQueue.get(key)?.run === run) owner.upkeepQueue.delete(key);
    });
  owner.upkeepQueue.set(key, { run, isRefresh });
  return run;
}

function refresh(owner, key, { share = false } = {}) {
  const pending = owner.upkeepQueue.get(key);
  if (share && pending?.isRefresh) return pending.run;
  return queue(owner, key, () => refreshOnce(owner, key), true);
}

async function tick(owner) {
  for (const [key] of await owner.store.all()) {
    try { await refresh(owner, key, { share: true }); }
    catch { console.error('linear setup refresh: internal'); }
  }
  for (const name of ['runner', 'wake', 'notice', 'creations']) {
    try { await require(`./${name}`).tick(owner); }
    catch { console.error(`linear setup ${name}: internal`); }
  }
}
function requireReady(context) {
  if (context.hold || !context.on) throw require('../state').appError(409, HOLD[context.hold || 'linear-off']);
}
module.exports = { refresh, queue, tick, HOLD, SCOPE_CHANGED, scopeChanged, requireReady };
