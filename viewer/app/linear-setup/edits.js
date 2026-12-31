'use strict';

const { appError } = require('../state');
const match = require('../linear-board/match');
const boards = require('../boards');
const items = require('./items');
const labels = require('./labels');
const notice = require('./notice');
const { Store } = require('./store');
const CHANGED = 'The proposal changed while you were looking. Check it and approve again.';
const ROW_CHANGED = 'Your project lead changed this row. Check it and save again.';

function requireJob(job, id) {
  if (!job || id && job.id !== id) throw appError(409, CHANGED);
}
function editable(row) {
  if (row.result?.status === 'done' || row.result?.status === 'skipped') throw appError(409, 'This row is already finished.');
  if (row.issue_id && row.attempt && !row.result) throw appError(409, 'Being sent to Linear.');
}
async function prepare(owner, input) {
  const ctx = await owner.context(input);
  const listing = await items.list(owner, input, ctx.entry);
  return { ...ctx, board: listing.board, listing };
}
async function readIssue(ctx, fields) {
  if (fields.action !== 'link') return null;
  if (typeof fields.issue !== 'string' || !fields.issue) throw appError(400, 'Choose an issue.');
  if (!ctx.linear) throw appError(409, 'Sign in to Linear again first.');
  const record = await ctx.linear.issue(fields.issue);
  return { record, open: await items.issueIsOpen(ctx.linear, ctx.entry, record) };
}
async function applyRow(owner, ctx, job, row, fields) {
  editable(row);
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
    if (Object.entries(entry.links).some(([id, link]) => id !== row.item && link.issue_id === issue.id && board.items.some(item => item.id === id)) ||
        job.rows.some(other => other.item !== row.item && other.action === 'link' && other.issue?.id === issue.id)) throw appError(409, 'This issue is already in use.');
    next.issue = { id: issue.id, identifier: issue.identifier, title: issue.title, url: issue.url };
  }
  if (fields.action === 'merge') {
    const target = ctx.board.items.find(item => item.id === fields.into);
    const targetRow = job.rows.find(other => other.item === fields.into);
    const targetThread = target && await owner.hub.thread(target.id);
    if (!target || target.id === row.item || !items.canTakeMerge(items.kindOf(owner.hub, target, targetThread)) ||
        targetRow && !['create', 'link', 'leave'].includes(targetRow.action) || !targetRow && !ctx.entry.links[target.id]) throw appError(422, 'Choose a saved idea that is being kept.');
    next.into = target.id;
  }
  if (!items.validateRow(next, ctx.entry)) throw appError(422, 'Complete the fields for this action.');
  Object.assign(row, next);
}
function recalculate(job, ctx) {
  job.labels = labels.derive(job, ctx.board, ctx.entry);
  if (job.state === 'comparing' && job.rows.every(row => row.action)) job.state = 'ready';
  job.rev++;
}
async function saveRow(owner, input) {
  const ctx = await prepare(owner, input), issue = await readIssue(ctx, input);
  await owner.store.change(ctx.key, async job => {
    requireJob(job, input.id);
    if (!['comparing', 'ready', 'paused', 'stopped'].includes(job.state)) throw appError(409, 'This setup cannot be edited now.');
    const row = job.rows.find(value => value.item === input.item);
    if (!row) throw appError(404, 'Item not found.');
    if (row.rev !== input.row_rev) throw appError(409, ROW_CHANGED);
    const old = structuredClone(row);
    await applyRow(owner, ctx, job, row, { ...input, ...issue });
    if (!row.user_edited && old.action) row.original_action = old.original_action || old.action;
    row.user_edited = true; row.rev++;
    recalculate(job, ctx);
  });
  await notice.changed(owner, ctx.key);
  return { ok: true };
}
async function saveProposals(owner, input) {
  if (!Array.isArray(input.rows) || input.rows.length < 1 || input.rows.length > 50) throw appError(400, 'Choose 1–50 rows.');
  const ctx = await prepare(owner, input);
  const records = await Promise.all(input.rows.map(async fields => {
    try { return { issue: await readIssue(ctx, fields) }; } catch (error) { return { error }; }
  }));
  const results = [];
  await owner.store.change(ctx.key, async job => {
    requireJob(job, input.id);
    if (!['comparing', 'ready'].includes(job.state) || job.approved_at) throw appError(409, 'This setup has already started.');
    for (let i = 0; i < input.rows.length; i++) {
      const fields = input.rows[i], row = job.rows.find(value => value.item === fields.item);
      try {
        if (!row) throw appError(404, 'Item not found.');
        if (row.user_edited) throw appError(409, 'The user changed this row. Leave it.');
        if (typeof fields.reason !== 'string' || !fields.reason.trim() || fields.reason.length > 200) throw appError(422, 'Give a reason of 1–200 characters.');
        if (records[i].error) throw records[i].error;
        await applyRow(owner, ctx, job, row, { ...fields, ...records[i].issue });
        row.rev++; recalculate(job, ctx);
        results.push({ item: fields.item, saved: true });
      } catch (error) {
        if (!error.status && !error.kind) throw error;
        results.push({ item: fields.item, saved: false, error: error.status ? error.message : 'Linear is unavailable.' });
      }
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
    if (!['comparing', 'ready', 'paused', 'stopped'].includes(job.state)) throw appError(409, 'This setup cannot be edited now.');
    const label = job.labels.find(value => value.category === input.category);
    if (!label) throw appError(404, 'Label not found.');
    if (label.id && label.attempt && !label.result) throw appError(409, 'Being sent to Linear.');
    if (label.wanted === input.wanted) return Store.NO_CHANGE;
    label.wanted = input.wanted; recalculate(job, ctx);
  });
  return { ok: true };
}
module.exports = { applyRow, saveRow, saveProposals, setLabel, prepare, requireJob, CHANGED };
