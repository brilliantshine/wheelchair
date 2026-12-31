'use strict';

const { Store } = require('./store');
const items = require('./items');
const labels = require('./labels');
const notice = require('./notice');
const CHANGED = 'The board now follows something else in Linear. Start again to compare with it.';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function scheduleCount(owner, key, job, context) {
  if (owner.closed || context.hold || !context.on || !['comparing', 'ready'].includes(job.state)) return;
  const now = owner.hub.now();
  if (owner.countRunning.has(key) || now - (owner.counts.get(key) ?? -Infinity) < 300000) return;
  owner.counts.set(key, now);
  const run = Promise.resolve().then(() => context.linear.activeIssueCount(251)).then(count => owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || !['comparing', 'ready'].includes(draft.state) || draft.active_issues === count) return Store.NO_CHANGE;
    draft.active_issues = count;
  })).catch(error => { if (!error.kind && !Number.isInteger(error.status)) console.error('linear setup count: internal'); }).finally(() => owner.countRunning.delete(key));
  owner.countRunning.set(key, run);
}

async function refresh(owner, key) {
  const job = await owner.store.get(key);
  if (!job) return null;
  const [machine, project] = JSON.parse(key);
  const input = { machine, project };
  const context = await owner.context(input);
  const different = context.hold !== 'signed-out' && context.identity && (context.identity.workspace.id !== job.workspace_id || context.identity.person.id !== job.person.id || context.entry?.follow?.kind !== job.follow?.kind || context.entry?.follow?.id !== job.follow?.id);
  const eligible = !different && !context.hold && context.on && ['comparing', 'ready'].includes(job.state);
  const listing = eligible ? await items.list(owner, input) : null;
  let stateChanged = false;
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id) return Store.NO_CHANGE;
    const before = JSON.stringify(draft);
    const oldState = draft.state;
    if (different && !['finished', 'stopped'].includes(draft.state)) {
      draft.state = 'stopped'; draft.reason = CHANGED;
    } else if (context.hold && draft.state === 'running') {
      draft.state = 'paused';
      draft.reason = context.hold === 'linear-off' ? 'Turn Linear on for this project first.' : 'Sign in to Linear again first.';
    }
    let changedProposal = false;
    if (listing && ['comparing', 'ready'].includes(draft.state)) {
      const existing = new Map(draft.rows.map(row => [row.item, row]));
      const fresh = new Map(listing.rows.map(row => [row.item, row]));
      const boardIds = new Set(listing.board.items.map(row => row.id));
      const next = draft.rows.filter(row => boardIds.has(row.item) && (fresh.has(row.item) || owner.hub.linearBoard.sendingCreate(context.entry, row.item)));
      for (const row of next) {
        const updated = fresh.get(row.item);
        if (!updated) continue;
        for (const field of ['title', 'kind', 'category', 'attachments', 'package_part']) if (!same(row[field], updated[field])) {
          row[field] = updated[field]; row.rev++; changedProposal = true;
        }
      }
      if (draft.state === 'comparing') next.push(...listing.rows.filter(row => !existing.has(row.item)));
      const newItems = listing.rows.filter(row => !existing.has(row.item)).length;
      if (!same(draft.rows.map(row => row.item), next.map(row => row.item))) changedProposal = true;
      draft.rows = next;
      if (draft.already_linked !== listing.already_linked || draft.new_items !== (draft.state === 'ready' ? newItems : 0)) changedProposal = true;
      draft.already_linked = listing.already_linked;
      draft.new_items = draft.state === 'ready' ? newItems : 0;
      if (!draft.approved_at) {
        const nextLabels = labels.derive(draft, listing.board, context.entry);
        if (!same(draft.labels, nextLabels)) { draft.labels = nextLabels; changedProposal = true; }
      }
      if (draft.state === 'comparing' && draft.rows.every(row => row.action)) draft.state = 'ready';
    }
    if (changedProposal) draft.rev++;
    stateChanged = oldState !== draft.state;
    if (JSON.stringify(draft) === before) return Store.NO_CHANGE;
  });
  if (stateChanged) await notice.changed(owner, key);
  const updated = await owner.store.get(key);
  if (eligible) scheduleCount(owner, key, updated, context);
  return updated;
}

async function tick(owner) {
  for (const [key] of await owner.store.all()) {
    try { await refresh(owner, key); }
    catch { console.error('linear setup refresh: internal'); }
  }
  for (const name of ['runner', 'wake', 'notice', 'creations']) {
    try { await require(`./${name}`).tick(owner); }
    catch { console.error(`linear setup ${name}: internal`); }
  }
}
module.exports = { refresh, tick };
