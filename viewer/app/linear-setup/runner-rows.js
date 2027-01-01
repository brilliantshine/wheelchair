'use strict';

const items = require('./items');
const state = require('./runner-state');
const threads = require('../threads');

async function create(owner, key, job, index, context) {
  const row = job.rows[index], board = owner.hub.linearBoard, handle = context.linear;
  const entry = await board.store.get(key), link = entry.links[row.item];
  if (row.result?.status === 'refused') {
    if (link && board.sendingCreate(entry, row.item)) return false;
    const checked = await items.checkRow(owner, key, job, row);
    if (checked?.wait) return false;
    if (checked) { await state.result(owner, key, job, 'row', index, checked.status, checked.text); return true; }
    return state.reserve(owner, key, job, 'row', index);
  }
  if (!row.attempt) {
    const checked = await items.checkRow(owner, key, job, row);
    if (checked?.wait) return false;
    if (checked) { await state.result(owner, key, job, 'row', index, checked.status, checked.text); return true; }
    return state.reserve(owner, key, job, 'row', index);
  }
  const writeKey = state.keyFor(job, 'row', index, row.attempt);
  const receipt = handle.writes.get(writeKey);
  if (receipt && receipt.status !== 'settled') return false;
  if (receipt && !receipt.ok) {
    await state.refusal(owner, key, job, 'row', index, receipt.kind, context);
    return true;
  }
  if (receipt?.ok) {
    await state.result(owner, key, job, 'row', index, 'done', 'Created.');
    return true;
  }
  if (link) {
    if (board.sendingCreate(entry, row.item)) return false;
    if (link.issue_id === row.issue_id) await state.result(owner, key, job, 'row', index, 'done', 'Created.');
    else {
      const record = entry.issues[link.issue_id]?.record || await handle.issue(link.issue_id);
      await state.result(owner, key, job, 'row', index, 'done', `Already has ${record.identifier}.`);
    }
    return true;
  }
  let existing;
  try { existing = await handle.issue(row.issue_id); }
  catch (error) { if (error.kind !== 'not-found') throw error; }
  if (existing) {
    await board.link({ ...state.input(key), thread: row.item, issue: existing.id }, { owner: state.identity(job) });
    await state.result(owner, key, job, 'row', index, 'done', 'Created.');
    return true;
  }
  const checked = await items.checkRow(owner, key, job, row);
  if (checked?.wait) return false;
  if (checked) { await state.result(owner, key, job, 'row', index, checked.status, checked.text); return true; }
  if (job.state !== 'running') return false;
  await board.create({ ...state.input(key), thread: row.item, team_id: row.team_id, title: row.title_new, description: row.description },
    { issue_id: row.issue_id, write_key: writeKey, agent: true, owner: state.identity(job) });
  return false;
}

async function archive(owner, row) {
  try {
    if ((await owner.hub.thread(row.item)).archived) return null;
    await owner.hub.archive(row.item, 'user');
    const thread = await owner.hub.thread(row.item);
    return thread.archived ? null : { wait: true };
  } catch (error) {
    if (error.status >= 500) throw Object.assign(error, { kind: 'machine-unreachable' });
    if (error.status) return error.message;
    throw error;
  }
}
async function other(owner, key, job, index) {
  const row = job.rows[index];
  if (job.state !== 'running' && !row.step) return false;
  if (!row.step) {
    const checked = await items.checkRow(owner, key, job, row);
    if (checked?.wait) return false;
    if (checked) { await state.result(owner, key, job, 'row', index, checked.status, checked.text); return true; }
    let started = false;
    await state.mutate(owner, key, job.id, draft => {
      const current = draft.rows[index];
      if (draft.state !== 'running' || !current || current.rev !== row.rev || current.action !== row.action) return require('./store').Store.NO_CHANGE;
      current.step = 'starting'; current.result = null; started = true;
    });
    if (!started) return false;
  }
  if (row.step && row.action !== 'leave') {
    const entry = await owner.hub.linearBoard.store.get(key);
    const source = await owner.hub.thread(row.item);
    const target = row.action === 'merge' ? await owner.hub.thread(row.into) : null;
    const applied = row.action === 'link' ? Boolean(entry.links[row.item]) :
      source.archived || (target && (target.merged_from || []).includes(row.item));
    if (!applied) {
      const checked = await items.checkRow(owner, key, job, row);
      if (checked?.wait) return false;
      if (checked) { await state.result(owner, key, job, 'row', index, checked.status, checked.text); return true; }
    }
  }
  if (row.action === 'leave') {
    await state.result(owner, key, job, 'row', index, 'done', 'Kept.');
    return true;
  }
  if (row.action === 'link') {
    const board = owner.hub.linearBoard, entry = await board.store.get(key), link = entry.links[row.item];
    if (link) {
      if (board.sendingCreate(entry, row.item)) return false;
      if (link.issue_id === row.issue.id) await state.result(owner, key, job, 'row', index, 'done', 'Linked.');
      else {
        const checked = await items.checkRow(owner, key, job, row);
        if (checked?.wait) return false;
        if (checked) await state.result(owner, key, job, 'row', index, checked.status, checked.text);
      }
      return true;
    }
    await board.link({ ...state.input(key), thread: row.item, issue: row.issue.id }, { owner: state.identity(job) });
    await state.result(owner, key, job, 'row', index, 'done', 'Linked.');
    return true;
  }
  if (row.action === 'merge' && row.step !== 'appended') {
    const source = await owner.hub.thread(row.item);
    const target = await owner.hub.thread(row.into);
    try {
      if (!(target.merged_from || []).includes(row.item)) await require('../stub-append').append(owner.hub, row.into, { title: row.title,
        date: (source.created_at || state.now(owner)).slice(0, 10), text: threads.stubParts(source).text,
        label: 'Added from', source: row.item });
    } catch (error) {
      if (!error.credential) throw error;
      await state.result(owner, key, job, 'row', index, 'skipped', "This idea's text looks like it holds a password or key, so it was kept.");
      return true;
    }
    await state.mutate(owner, key, job.id, draft => {
      const current = draft.rows[index];
      if (!current || current.item !== row.item || current.action !== 'merge') return require('./store').Store.NO_CHANGE;
      current.step = 'appended';
    });
  }
  const error = await archive(owner, row);
  if (error?.wait) return false;
  await state.result(owner, key, job, 'row', index, error ? 'skipped' : 'done', error || (row.action === 'merge' ? 'Merged.' : 'Dropped.'));
  return true;
}
module.exports = { create, other };
