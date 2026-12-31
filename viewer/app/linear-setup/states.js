'use strict';

const { appError } = require('../state');
const { prepare, requireJob, CHANGED } = require('./edits');
const { HOLD } = require('./upkeep');
const labels = require('./labels');
const notice = require('./notice');
const runner = require('./runner');
const wake = require('./wake');

function ready(ctx, job, input) {
  requireJob(job, input.id);
  if (job.rev !== input.rev) throw appError(409, CHANGED);
  if (ctx.hold) throw appError(409, HOLD[ctx.hold]);
  if (!ctx.on) throw appError(409, HOLD['linear-off']);
  if (job.state === 'stopped' && job.reason === 'The board now follows something else in Linear. Start again to compare with it.') throw appError(409, job.reason);
}
async function approve(owner, input) {
  const ctx = await prepare(owner, input);
  await owner.refresh(ctx.key);
  await owner.store.change(ctx.key, job => {
    ready(ctx, job, input);
    if (job.state !== 'ready' || job.approved_at) throw appError(409, 'This setup is not ready to approve.');
    job.labels = labels.derive(job, ctx.board, ctx.entry);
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
  const ctx = await owner.context(input);
  await owner.refresh(ctx.key);
  await owner.store.change(ctx.key, job => {
    ready(ctx, job, input);
    if (!job.approved_at || !['paused', 'stopped'].includes(job.state)) throw appError(409, 'This setup has not been approved.');
    job.state = 'running'; job.reason = null; job.waiting = null;
  });
  await notice.changed(owner, ctx.key); runner.kick(owner, ctx.key);
  return { ok: true };
}
async function compareNew(owner, input) {
  const ctx = await prepare(owner, input);
  await owner.store.change(ctx.key, job => {
    requireJob(job, input.id);
    if (job.state !== 'ready' || job.approved_at) throw appError(409, 'This setup has already started.');
    const existing = new Set(job.rows.map(row => row.item));
    const added = ctx.listing.rows.filter(row => !existing.has(row.item));
    if (added.length) { job.rows.push(...added); job.rev++; }
    job.state = 'comparing'; job.new_items = 0; job.wake.attempts = 0;
  });
  await notice.changed(owner, ctx.key); await wake.started(owner, ctx.key);
  return { ok: true };
}
module.exports = { approve, pause, resume, compareNew };
