'use strict';

const state = require('./runner-state');

async function label(owner, key, job, index, context) {
  const row = job.labels[index], handle = context.linear;
  if (!row.wanted) {
    await state.result(owner, key, job, 'label', index, 'skipped', 'Not created.');
    return true;
  }
  if (row.result?.status === 'refused') {
    if (job.state !== 'running') return false;
    if (!await state.reserve(owner, key, job, 'label', index)) return false;
    return true;
  }
  if (!row.attempt) {
    if (job.state !== 'running') return false;
    const found = await handle.findExisting('label', { name: row.name, team_id: row.team_id });
    if (found) {
      await state.mutate(owner, key, job.id, draft => { draft.labels[index].id = found.id; });
      await owner.hub.linearBoard.addLabel(state.input(key), found);
      await state.result(owner, key, job, 'label', index, 'done', 'Already there.');
      return true;
    }
    return state.reserve(owner, key, job, 'label', index);
  }
  const writeKey = state.keyFor(job, 'label', index, row.attempt);
  const receipt = handle.writes.get(writeKey);
  if (receipt && receipt.status !== 'settled') return false;
  if (receipt && !receipt.ok) {
    await state.refusal(owner, key, job, 'label', index, receipt.kind, context);
    return true;
  }
  let record = receipt?.record;
  if (!record) {
    const labels = await require('../linear-board').allPages(after => handle.labels({ after }));
    record = labels.find(value => value.id === row.id);
  }
  if (record) {
    await owner.hub.linearBoard.addLabel(state.input(key), record);
    await state.result(owner, key, job, 'label', index, 'done', 'Created.');
    return true;
  }
  if (job.state !== 'running') return false;
  await handle.writes.add({ key: writeKey, id: row.id, op: 'createLabel',
    input: { name: row.name, ...(row.team_id ? { team_id: row.team_id } : {}) }, owner: state.identity(job) });
  return false;
}
module.exports = { label };
