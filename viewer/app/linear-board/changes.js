'use strict';

const crypto = require('node:crypto');
const boards = require('../boards');
const { applyIssue } = require('./sync');
const { Store } = require('./store');

function heading(entry, id, field) {
  const sending = entry.changes[id]?.sending;
  if (sending?.wishes[field]) return sending.wishes[field].value;
  const record = entry.issues[id].record;
  return field === 'lane' ? record.state_id : null;
}

function wish(entry, id, wishes, seen, place) {
  const state = entry.changes[id] ||= { sending: null, waiting: null, settled: {} };
  const waiting = state.waiting ||= { key: null, wishes: {}, expect: {}, request: null, place: null };
  for (const [field, value] of Object.entries(wishes)) {
    if (value === null || value === heading(entry, id, field)) {
      delete waiting.wishes[field];
      delete waiting.expect.state_id;
    } else {
      waiting.wishes[field] = { value };
      waiting.expect.state_id ??= state.sending?.expect.state_id ?? seen.state_id;
    }
  }
  waiting.place = place;
  if (!Object.keys(waiting.wishes).length && !place) state.waiting = null;
}

function promote(entry, id) {
  const state = entry.changes[id];
  if (!state || state.sending || !state.waiting) return;
  const waiting = state.waiting;
  state.waiting = null;
  if (!waiting.wishes.lane) return;
  waiting.key = `board:${crypto.randomUUID()}`;
  waiting.request = { op: 'updateIssue', input: { state_id: waiting.wishes.lane.value }, expect: { state_id: waiting.expect.state_id } };
  state.sending = waiting;
}

async function handOver(owner, item, id) {
  const entry = await owner.store.get(item.key);
  const sending = entry?.changes[id]?.sending;
  if (!sending || !await owner.on(item, entry)) return;
  const linear = await owner.handle(item);
  if (!linear) return;
  try {
    await linear.writes.add({ key: sending.key, issueId: id, ...sending.request,
      owner: { workspace_id: entry.read_workspace, person_id: entry.read_person } });
  } catch (error) {
    if (!['workspace-changed', 'signed-out', 'ended', 'linear-error'].includes(error.kind)) throw error;
  }
}

async function settle(owner, result) {
  const item = await owner.project({ machine: result.machine, project: result.project });
  const entry = await owner.store.get(item.key);
  const id = Object.keys(entry?.changes || {}).find(key => entry.changes[key].sending?.key === result.key);
  if (!id) return;
  const board = await boards.getLocalBoard(owner.hub, { machine: item.machine, project: item.path });
  owner.sync.touch(item.key, id);
  await owner.store.change(item.key, async (draft, exists) => {
    const change = draft.changes[id];
    if (!exists || change?.sending?.key !== result.key) return Store.NO_CHANGE;
    const sending = change.sending;
    change.sending = null;
    if (result.ok && result.record) {
      await applyIssue(owner.hub, draft, result.record, board, { baseline: true });
    } else if (result.kind === 'conflict' && result.record) {
      await applyIssue(owner.hub, draft, result.record, board, { force: ['lane'] });
      draft.problems[id] = [{ field: 'lane', kind: 'conflict', name: null, wish: sending.wishes.lane }];
    }
    promote(draft, id);
  });
  await handOver(owner, item, id);
}

module.exports = { heading, wish, promote, handOver, settle };
