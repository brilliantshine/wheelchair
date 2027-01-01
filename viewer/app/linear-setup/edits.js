'use strict';

const { appError } = require('../state');
const match = require('../linear-board/match');
const boards = require('../boards');
const items = require('./items');
const labels = require('./labels');
const notice = require('./notice');
const { Store } = require('./store');
const { HOLD } = require('./upkeep');
const CHANGED = 'The proposal changed while you were looking. Check it and approve again.';
const EDITABLE_STATES = ['comparing', 'ready', 'paused', 'stopped'];
const ROW_CHANGED = 'Your project lead changed this row. Check it and save again.';

function requireJob(job, id) {
  if (!job || id && job.id !== id) throw appError(409, CHANGED);
}
function editable(job, row, name = 'row') {
  if (items.locked(row)) throw appError(409, 'Being sent to Linear.');
  if (!EDITABLE_STATES.includes(job.state)) throw appError(409, 'This setup cannot be edited now.');
  if (['done', 'skipped'].includes(row.result?.status)) throw appError(409, `This ${name} is already finished.`);
}
async function prepare(owner, input) {
  const ctx = await owner.context(input);
  const listing = await items.list(owner, input, ctx.entry);
  return { ...ctx, board: listing.board, listing };
}
async function readIssue(ctx, fields) {
  if (fields.action !== 'link') return null;
  if (typeof fields.issue !== 'string' || !fields.issue) throw appError(400, 'Choose an issue.');
  if (!ctx.linear) throw appError(409, HOLD['signed-out']);
  const record = await ctx.linear.issue(fields.issue);
  return { record, open: await items.issueIsOpen(ctx.linear, ctx.entry, record) };
}
async function applyRow(owner, ctx, job, row, fields) {
  editable(job, row);
  if (!items.allowedActions(row).includes(fields.action)) throw appError(422, 'This action is not allowed for this item.');
  if (['merge', 'drop'].includes(fields.action)) {
    const source = job.rows.find(other => other.action === 'merge' && other.into === row.item);
    if (source) throw appError(409, `${source.title} is being merged into this item. Change that first.`);
  }
  const next = { ...row, action: fields.action, reason: fields.reason ?? row.reason,
    issue: null, team_id: null, title_new: null, description: null, into: null };
  if (fields.action === 'create') Object.assign(next, { team_id: fields.team_id ?? fields.team, title_new: fields.title, description: fields.description });
  if (fields.action === 'link') {
    const issue = fields.record;
    const entry = await owner.hub.linearBoard.store.get(ctx.key);
    const board = await boards.getLocalBoard(owner.hub, { machine: ctx.item.machine, project: ctx.item.path });
    if (entry.links[row.item]) throw appError(409, 'This item already has an issue.');
    if (!fields.open || !match.isInScope(issue, entry.follow)) throw appError(422, 'Choose an open issue in the followed scope.');
    if (items.issueUse(board, entry, job, issue.id, row.item)) throw appError(409, 'This issue is already in use.');
    next.issue = { id: issue.id, identifier: issue.identifier, title: issue.title, url: issue.url };
  }
  if (fields.action === 'merge') {
    const target = await items.mergeTarget(owner, ctx.board, ctx.entry, job, row.item, fields.into);
    if (!target.allowed) throw appError(422, 'Choose a saved idea that is being kept.');
    next.into = fields.into;
  }
  if (!items.validateRow(next, ctx.entry)) throw appError(422, 'Complete the fields for this action.');
  Object.assign(row, next);
}
function recalculate(job, ctx, category) {
  job.labels = labels.derive(job, ctx.board, ctx.entry, category);
  if (job.state === 'comparing' && job.rows.every(row => row.action)) { job.state = 'ready'; job.wake.problem = null; }
  job.rev++;
}
async function saveRow(owner, input) {
  const ctx = await prepare(owner, input), issue = await readIssue(ctx, input);
  await owner.store.change(ctx.key, async job => {
    requireJob(job, input.id);
    const row = job.rows.find(value => value.item === input.item);
    if (!row) throw appError(404, 'Item not found.');
    if (row.rev !== input.row_rev) throw appError(409, ROW_CHANGED);
    const old = structuredClone(row);
    await applyRow(owner, ctx, job, row, { ...input, ...issue });
    if (!row.user_edited && old.action) row.original_action = old.original_action || old.action;
    row.user_edited = true; row.rev++;
    recalculate(job, ctx, old.action !== 'create' && row.action === 'create' ? row.category : undefined);
  });
  await notice.changed(owner, ctx.key);
  return { ok: true };
}
function proposalError(error) {
  if (error.kind === 'not-found') return 'Linear has no such issue.';
  if (error.server || ['offline', 'busy'].includes(error.kind)) return 'Linear is unavailable.';
  if (['signed-out', 'ended', 'not-connected'].includes(error.kind)) return HOLD['signed-out'];
  return error.message;
}

async function saveProposals(owner, input) {
  if (!Array.isArray(input.rows) || input.rows.length < 1 || input.rows.length > 50) throw appError(400, 'Choose 1–50 rows.');
  const ctx = await prepare(owner, input);
  const records = await Promise.all(input.rows.map(async (fields, index) => {
    const item = typeof fields?.item === 'string' && !Array.isArray(fields) ? fields.item : '';
    if (!item) return { item: null };
    try { if (input.lookupErrors?.[index]) throw input.lookupErrors[index]; return { item, issue: await readIssue(ctx, fields) }; }
    catch (error) { return { item, error }; }
  }));
  const results = [];
  await owner.store.change(ctx.key, async job => {
    requireJob(job, input.id);
    if (!['comparing', 'ready'].includes(job.state) || job.approved_at) throw appError(409, 'This setup has already started.');
    for (let i = 0; i < input.rows.length; i++) {
      const fields = input.rows[i];
      const { item, issue, error: readError } = records[i];
      const row = job.rows.find(value => value.item === item);
      try {
        if (!item) throw appError(422, 'Choose an item for this proposal.');
        if (!row) throw appError(404, 'Item not found.');
        if (row.user_edited) throw appError(409, 'The user changed this row. Leave it.');
        if (readError) throw readError;
        if (typeof fields.reason !== 'string' || !fields.reason.trim() || fields.reason.length > 200) throw appError(422, 'Give a reason of 1–200 characters.');
        await applyRow(owner, ctx, job, row, { ...fields, ...issue });
        row.rev++; recalculate(job, ctx);
        results.push({ item: fields.item, saved: true });
      } catch (error) {
        if (!error.status && !error.kind) throw error;
        results.push({ item, saved: false, error: proposalError(error) });
      }
    }
    if (results.some(result => result.saved)) {
      job.wake.saved_at = new Date(owner.hub.now()).toISOString();
      job.wake.problem = null;
    }
  });
  await notice.changed(owner, ctx.key);
  return { rows: results };
}
async function setLabel(owner, input) {
  const ctx = await prepare(owner, input);
  await owner.store.change(ctx.key, job => {
    requireJob(job, input.id);
    if (job.rev !== input.rev) throw appError(409, CHANGED);
    const label = job.labels.find(value => value.category === input.category);
    if (!label) throw appError(404, 'Label not found.');
    editable(job, label, 'label');
    if (label.wanted === input.wanted) return Store.NO_CHANGE;
    label.wanted = input.wanted; recalculate(job, ctx);
  });
  return { ok: true };
}
module.exports = { applyRow, saveRow, saveProposals, setLabel, prepare, requireJob, CHANGED };
