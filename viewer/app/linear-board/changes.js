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
  if (waiting.wishes.owner) {
    input.assignee_id = waiting.wishes.owner.value;
    expect.assignee_id = waiting.expect.assignee_id;
  }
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
    if (error.kind === 'workspace-changed') {
      await owner.store.change(item.key, draft => {
        if (draft.changes[id]?.sending?.key !== sending.key) return Store.NO_CHANGE;
        delete draft.changes[id];
        delete draft.problems[id];
      });
    } else if (!['signed-out', 'ended', 'linear-error'].includes(error.kind)) throw error;
  }
}

async function settle(owner, result) {
  const item = await owner.project({ machine: result.machine, project: result.project });
  const entry = await owner.store.get(item.key);
  const id = Object.keys(entry?.changes || {}).find(key => entry.changes[key].sending?.key === result.key);
  if (!id) return;
  const board = await boards.getLocalBoard(owner.hub, { machine: item.machine, project: item.path });
  let record = result.record;
  if (!result.ok && ['invalid', 'not-allowed', 'linear-error'].includes(result.kind)) {
    try { record = await (await owner.handle(item)).issue(id); }
    catch (error) { if (error.kind === 'not-found') result.kind = 'not-found'; else throw error; }
  }
  if (result.kind === 'not-found' && entry.issues[id]) record = { ...entry.issues[id].record, trashed: true };
  owner.sync.touch(item.key, id);
  await owner.store.change(item.key, async (draft, exists) => {
    const change = draft.changes[id];
    if (!exists || change?.sending?.key !== result.key) return Store.NO_CHANGE;
    const sending = change.sending;
    change.sending = null;
    if (result.ok && result.record) {
      if (draft.problems[id]) {
        draft.problems[id] = draft.problems[id].filter(problem => !sending.wishes[problem.field]);
        if (!draft.problems[id].length) delete draft.problems[id];
      }
      for (const [field, desired] of Object.entries(sending.wishes)) {
        const name = fields[field];
        change.settled[field] = { from: sending.expect[name], to: desired.value };
        if (change.waiting?.wishes[field]) change.waiting.expect[name] = desired.value;
      }
      await applyIssue(owner.hub, draft, result.record, board, { baseline: true });
    } else if (result.kind === 'not-found') {
      if (record) await applyIssue(owner.hub, draft, record, board);
      delete draft.changes[id];
      delete draft.problems[id];
      return;
    } else if (record && ['conflict', 'invalid', 'not-allowed', 'linear-error'].includes(result.kind)) {
      const affected = Object.keys(sending.wishes);
      const report = affected.filter(field => !change.waiting?.wishes[field]);
      draft.problems[id] = [...(draft.problems[id] || []).filter(problem => !affected.includes(problem.field)),
        ...report.map(field => ({ field, kind: result.kind === 'conflict' ? 'conflict' : 'refused',
          name: draft.people.find(person => person.id === record.assignee_id)?.name || null, wish: sending.wishes[field] }))];
      if (!draft.problems[id].length) delete draft.problems[id];
      await applyIssue(owner.hub, draft, record, board, { force: report });
    }
    promote(draft, id);
  });
  await handOver(owner, item, id);
}

async function resume(owner, onlyItem) {
  const data = await owner.store.load();
  const entries = onlyItem ? [[onlyItem.key, data.projects[onlyItem.key]]] : Object.entries(data.projects);
  for (const [key, entry] of entries) {
    if (!entry) continue;
    const item = { key, machine: entry.machine, path: entry.path };
    if (!await owner.on(item, entry)) continue;
    const linear = await owner.handle(item);
    const identity = linear?.identity();
    if (!identity || identity.workspace.id !== entry.read_workspace || identity.person.id !== entry.read_person) continue;
    const ids = Object.keys(entry.changes);
    for (const id of ids) {
      if (entry.changes[id]?.waiting?.place || entry.changes[id]?.sending?.place) {
        const board = await boards.getLocalBoard(owner.hub, { machine: item.machine, project: item.path });
        await owner.store.change(key, async draft => {
          for (const change of [draft.changes[id]?.sending, draft.changes[id]?.waiting]) {
            const place = change?.place;
            if (!place) continue;
            if (place.thread.startsWith('linear:')) {
              const saved = draft.issues[id];
              if (!saved) continue;
              const state = draft.states.find(value => value.id === saved.record.state_id);
              const lanes = draft.lanes[saved.record.team_id] || match.defaultLanes(draft.states.filter(value => value.team_id === saved.record.team_id));
              const current = draft.placements[id] || { lane: match.laneForState(state, lanes),
                group: match.groupForNewCard({ now: saved.record.label_ids, matching: saved.matching }) };
              draft.placements[id] = { lane: place.lane ?? current.lane,
                group: Object.hasOwn(place, 'group') ? place.group : current.group };
            } else if (board.items.some(row => row.id === place.thread)) {
              await boards.moveItems(owner.hub, { machine: item.machine, project: item.path, moves: [place] });
            }
            change.place = null;
          }
          promote(draft, id);
        });
      }
      await handOver(owner, item, id);
    }
  }
}

async function resolve(owner, input, retrying) {
  await owner.boardIssue(input, input.issue);
  const { item, entry } = await owner.scoped(input);
  const local = await boards.getLocalBoard(owner.hub, input);
  const board = await owner.join(input, local);
  const row = board.items.find(value => value.issue?.id === input.issue);
  owner.sync.touch(item.key, input.issue);
  await owner.store.change(item.key, async (draft, exists, save) => {
    const id = input.issue;
    if (!exists || draft.rev !== entry.rev || !draft.issues[id] || !await owner.on(item, draft)) throw require('../state').appError(409, 'Board changed');
    const problem = draft.problems[id]?.find(value => value.field === input.field);
    if (!problem) throw require('../state').appError(404, 'Problem not found');
    draft.problems[id] = draft.problems[id].filter(value => value !== problem);
    if (!draft.problems[id].length) delete draft.problems[id];
    const saved = draft.issues[id], record = saved.record;
    if (retrying) {
      const seen = { assignee_id: record.assignee_id, state_id: record.state_id,
        label_ids: match.seenLabelIds(record, match.matchingLabels(local.groups, draft.labels, record.team_id)) };
      const place = { thread: row.id };
      if (input.field === 'lane') {
        const state = draft.states.find(value => value.id === problem.wish.value);
        place.lane = match.laneForState(state, draft.lanes[record.team_id] || match.defaultLanes(draft.states.filter(value => value.team_id === record.team_id)));
      } else if (input.field === 'category') {
        place.group = match.groupForNewCard({ now: problem.wish.value, matching: saved.matching });
      }
      wish(draft, id, { [input.field]: problem.wish.value }, seen, place);
      if (draft.changes[id].waiting?.wishes[input.field]) draft.changes[id].waiting.expect[fields[input.field]] = seen[fields[input.field]];
      await save();
      if (row.is_issue) draft.placements[id] = { lane: place.lane ?? row.lane, group: Object.hasOwn(place, 'group') ? place.group : row.group };
      else if (place.lane !== undefined || Object.hasOwn(place, 'group')) await boards.moveItems(owner.hub, { ...input, moves: [place] });
      draft.changes[id].waiting.place = null;
      promote(draft, id);
    } else {
      await applyIssue(owner.hub, draft, record, local);
    }
  });
  if (retrying) await handOver(owner, item, input.issue);
  return { ok: true };
}

module.exports = { heading, wish, promote, handOver, settle, resume,
  retry: (owner, input) => resolve(owner, input, true),
  dismiss: (owner, input) => resolve(owner, input, false) };
