'use strict';

const crypto = require('node:crypto');
const boards = require('../boards');
const { applyIssue } = require('./sync');
const { Store } = require('./store');
const match = require('./match');

const fields = { lane: 'state_id', category: 'label_ids', owner: 'assignee_id' };
const same = (a, b) => Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every(id => b.includes(id)) : a === b;

function heading(entry, id, field) {
  const sending = entry.changes[id]?.sending;
  if (sending?.wishes[field]) return sending.wishes[field].value;
  const saved = entry.issues[id];
  return field === 'category' ? saved.applied_labels : saved.record[fields[field]];
}

function wish(entry, id, wishes, seen, place) {
  const state = entry.changes[id] ||= { sending: null, waiting: null, settled: {} };
  const waiting = state.waiting ||= { key: null, wishes: {}, expect: {}, request: null, place: null };
  for (const [field, value] of Object.entries(wishes)) {
    const name = fields[field];
    if (value === undefined || same(value, heading(entry, id, field))) {
      delete waiting.wishes[field];
      delete waiting.expect[name];
    } else {
      waiting.wishes[field] = { value };
      if (!Object.hasOwn(waiting.expect, name)) {
        const before = seen[name];
        const last = state.settled[field];
        waiting.expect[name] = Object.hasOwn(state.sending?.expect || {}, name) ? state.sending.expect[name] :
          last && same(last.from, before) ? last.to : before;
      }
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
  const input = {}, expect = {};
  if (waiting.wishes.lane) {
    input.state_id = waiting.wishes.lane.value;
    expect.state_id = waiting.expect.state_id;
  }
  if (waiting.wishes.category) {
    const saved = entry.issues[id];
    const among = [...new Set(saved.matching.map(row => row.label_id))];
    const present = match.seenLabelIds(saved.record, saved.matching);
    const target = waiting.wishes.category.value;
    input.add_label_ids = target.filter(label => !present.includes(label));
    input.remove_label_ids = present.filter(label => !target.includes(label));
    expect.labels = { among, present: waiting.expect.label_ids };
  }
  if (!Object.keys(input).length) return;
  waiting.key = `board:${crypto.randomUUID()}`;
  waiting.request = { op: 'updateIssue', input, expect };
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
      for (const [field, desired] of Object.entries(sending.wishes)) {
        const name = fields[field];
        change.settled[field] = { from: sending.expect[name], to: desired.value };
        if (change.waiting?.wishes[field]) change.waiting.expect[name] = desired.value;
      }
      await applyIssue(owner.hub, draft, result.record, board, { baseline: true });
    } else if (result.kind === 'conflict' && result.record) {
      const affected = Object.keys(sending.wishes);
      await applyIssue(owner.hub, draft, result.record, board, { force: affected });
      draft.problems[id] = affected.map(field => ({ field, kind: 'conflict', name: null, wish: sending.wishes[field] }));
    }
    promote(draft, id);
  });
  await handOver(owner, item, id);
}

module.exports = { heading, wish, promote, handOver, settle };
