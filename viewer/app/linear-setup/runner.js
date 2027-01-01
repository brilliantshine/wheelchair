'use strict';

const items = require('./items');
const state = require('./runner-state');
const { isRefusal } = require('../linear/refusals');
const { label } = require('./runner-labels');
const rows = require('./runner-rows');
const active = new WeakMap();

function select(job) {
  const pending = row => !row.result || row.result.status === 'refused';
  const labelIndex = job.labels.findIndex(row => pending(row) && (row.wanted || items.locked(row)) && (job.state === 'running' || items.locked(row)));
  if (labelIndex >= 0) return { kind: 'label', index: labelIndex };
  for (const actions of [['create', 'link', 'leave'], ['merge'], ['drop']]) {
    const index = job.rows.findIndex(row => actions.includes(row.action) && pending(row) && (job.state === 'running' || items.locked(row)));
    if (index >= 0) return { kind: 'row', index };
  }
  return null;
}
async function step(owner, key) {
  await owner.refresh(key);
  const job = await owner.store.get(key);
  if (!job || !['running', 'paused'].includes(job.state) || (job.state === 'paused' && job.reason)) return false;
  const context = await owner.context(state.input(key));
  if (context.hold || !context.on) return false;
  if (job.state === 'running') await state.waiting(owner, key, job, context.linear.status().state === 'trouble' ? 'Waiting for Linear.' : null);
  const selected = select(job);
  if (!selected) {
    if (job.state !== 'running') return false;
    await state.mutate(owner, key, job.id, draft => {
      if (draft.state !== 'running' || select(draft)) return require('./store').Store.NO_CHANGE;
      draft.state = 'finished'; draft.finished_at = state.now(owner); draft.waiting = null;
    });
    await require('./notice').changed(owner, key);
    return false;
  }
  try {
    if (selected.kind === 'label') return await label(owner, key, job, selected.index, context);
    return await (job.rows[selected.index].action === 'create' ? rows.create : rows.other)(owner, key, job, selected.index, context);
  } catch (error) {
    if (error.kind === 'machine-unreachable') {
      await state.waiting(owner, key, job, `Waiting for ${state.input(key).machine}.`);
      return false;
    }
    if (['offline', 'busy', 'linear-error'].includes(error.kind) || error.server) {
      await state.waiting(owner, key, job, 'Waiting for Linear.');
      return false;
    }
    if (['signed-out', 'ended', 'not-connected', 'workspace-changed'].includes(error.kind)) {
      await owner.refresh(key);
      return false;
    }
    if (isRefusal(error.kind)) {
      await state.refusal(owner, key, job, selected.kind, selected.index, error.kind, context);
      return true;
    }
    throw error;
  }
}
function kick(owner, key) {
  if (owner.closed) return null;
  let work = active.get(owner);
  if (!work) { work = new Map(); active.set(owner, work); }
  if (work.has(key)) return work.get(key);
  const run = (async () => { while (!owner.closed && await step(owner, key)) {} })()
    .finally(() => work.delete(key));
  run.catch(() => { console.error('linear setup runner: internal'); });
  work.set(key, run);
  return run;
}
async function tick(owner) {
  await Promise.all((await owner.store.all()).map(([key]) => kick(owner, key)));
}
async function close(owner) {
  await Promise.allSettled(active.get(owner)?.values() || []);
}
module.exports = { kick, tick, close };
