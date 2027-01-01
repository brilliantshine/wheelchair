'use strict';

const { appError } = require('../state');
const { prepare, requireJob, CHANGED } = require('./edits');
const { HOLD, SCOPE_CHANGED, scopeChanged, queue } = require('./upkeep');
const labels = require('./labels');
const notice = require('./notice');
const runner = require('./runner');
const wake = require('./wake');

function ready(ctx, job, input) {
  requireJob(job, input.id);
  if (job.rev !== input.rev) throw appError(409, CHANGED);
  if (scopeChanged(job, ctx)) throw appError(409, SCOPE_CHANGED);
  if (ctx.hold || !ctx.on) throw appError(409, HOLD[ctx.hold || 'linear-off']);
}
async function approve(owner, input) {
  const { key } = await owner.hub.linearBoard.project(input);
  await owner.refresh(key);
  const ctx = await prepare(owner, input);
  await owner.store.change(ctx.key, job => {
    ready(ctx, job, input);
    if (job.state !== 'ready' || job.approved_at) throw appError(409, 'This setup is not ready to approve.');
    const latestLabels = labels.derive(job, ctx.board, ctx.entry);
    if (JSON.stringify(job.labels) !== JSON.stringify(latestLabels)) throw appError(409, CHANGED);
    job.person = ctx.identity.person; job.workspace_id = ctx.identity.workspace.id;
    job.approved_at = new Date(owner.hub.now()).toISOString();
    job.state = 'running'; job.reason = null; job.waiting = null;
  });
  await notice.changed(owner, ctx.key); runner.kick(owner, ctx.key);
  return { ok: true };
}
async function pause(owner, input) {
  const ctx = await owner.context(input);
  await owner.store.change(ctx.key, job => {
    requireJob(job, input.id);
    if (job.state !== 'running') throw appError(409, 'This setup is not running.');
    job.state = 'paused'; job.reason = null; job.waiting = null;
  });
  await notice.changed(owner, ctx.key); return { ok: true };
}
async function resume(owner, input) {
  const { key } = await owner.hub.linearBoard.project(input);
  await owner.refresh(key);
  const ctx = await owner.context(input);
  await owner.store.change(key, job => {
    ready(ctx, job, input);
    if (!job.approved_at) throw appError(409, 'This setup has not been approved.');
    if (job.state === 'running') throw appError(409, 'This setup is already running.');
    if (!['paused', 'stopped'].includes(job.state)) throw appError(409, 'This setup cannot be resumed now.');
    job.state = 'running'; job.reason = null; job.waiting = null;
  });
  await notice.changed(owner, ctx.key); runner.kick(owner, ctx.key);
  return { ok: true };
}
async function compareNew(owner, input) {
  const { key } = await owner.hub.linearBoard.project(input);
  await queue(owner, key, async () => {
    const ctx = await prepare(owner, input);
    await owner.store.change(key, job => {
      requireJob(job, input.id);
      if (job.state === 'comparing') throw appError(409, 'This setup is still comparing.');
      if (job.state !== 'ready' || job.approved_at) throw appError(409, 'This setup has already started.');
      const existing = new Set(job.rows.map(row => row.item));
      const added = ctx.listing.rows.filter(row => !existing.has(row.item));
      if (added.length) { job.rows.push(...added); job.rev++; }
      job.state = 'comparing'; job.new_items = 0;
      Object.assign(job.wake, { sent_at: null, saved_at: null, attempts: 0, problem: null });
      delete job.wake.restart; delete job.wake.cycle;
    });
  });
  await notice.changed(owner, key); await wake.started(owner, key);
  return { ok: true };
}
module.exports = { approve, pause, resume, compareNew };
