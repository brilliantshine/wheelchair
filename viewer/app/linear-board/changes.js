'use strict';

const crypto = require('node:crypto');
const boards = require('../boards');
const { applyIssue } = require('./sync');
const { Store, holdersOf } = require('./store');
const steps = require('../linear-updates/steps');
const match = require('./match');

const fields = { lane: 'state_id', category: 'label_ids', owner: 'assignee_id' };
const same = (a, b) => Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every(id => b.includes(id)) : a === b;

function savedIssue(entry, id) {
  if (entry.issues[id]) return entry.issues[id];
  const creation = entry.changes[id]?.sending;
  if (creation?.request.op !== 'createIssue') return null;
  const input = creation.request.input;
  const record = { id, identifier: null, url: null, title: input.title, description: input.description,
    team_id: input.team_id, project_id: input.project_id || null, parent_id: input.parent_id || null, state_id: input.state_id || null,
    assignee_id: input.assignee_id || null, label_ids: input.label_ids || [], trashed: false, archived_at: null };
  return { record, applied_state: record.state_id, applied_labels: record.label_ids, matching: [] };
}

function heading(entry, id, field) {
  const sending = entry.changes[id]?.sending;
  if (sending?.wishes[field] && (field === 'owner' || sending.wishes[field].value !== null)) return sending.wishes[field].value;
  if (sending?.wishes.take_on && ['lane', 'owner'].includes(field) &&
      Object.hasOwn(sending.request.input, fields[field])) return sending.request.input[fields[field]];
  return savedValue(entry, id, field);
}
function savedValue(entry, id, field) {
  const saved = savedIssue(entry, id);
  return field === 'category' ? saved.applied_labels : saved.record[fields[field]];
}

function wish(entry, id, wishes, seen, place) {
  const state = entry.changes[id] ||= { sending: null, waiting: null, settled: {} };
  const waiting = state.waiting ||= { key: null, wishes: {}, expect: {}, request: null, place: null };
  for (const [field, value] of Object.entries(wishes)) {
    if (field === 'take_on') {
      waiting.wishes.take_on = value;
      delete waiting.wishes.owner;
      delete waiting.wishes.lane;
      waiting.expect = { ...seen };
      continue;
    }
    const name = fields[field];
    if (field === 'lane' && (waiting.wishes.finish || state.sending?.wishes.finish)) continue;
    if (waiting.wishes.take_on) {
      waiting.wishes[field] = { value: value ?? null };
      continue;
    }
    if (value === undefined || same(value, heading(entry, id, field))) {
      delete waiting.wishes[field];
      delete waiting.expect[name];
    } else {
      waiting.wishes[field] = { value };
      if (!Object.hasOwn(waiting.expect, name)) {
        const before = seen[name];
        const last = state.settled[field];
        waiting.expect[name] = Object.hasOwn(state.sending?.expect || {}, name) ? state.sending.expect[name] :
          last && same(last.from, before) && same(last.to, savedValue(entry, id, field)) ? last.to : before;
      }
    }
  }
  waiting.place = place;
  if (!Object.keys(waiting.wishes).length && !place) state.waiting = null;
}

function cancelWaitingFinish(entry, id, owner) {
  const waiting = entry.changes[id]?.waiting;
  const wish = waiting?.wishes.finish;
  if (wish?.type !== 'completed' || wish.run?.thread !== owner.thread || wish.run?.round !== owner.round) return;
  delete waiting.wishes.finish;
  if (!Object.keys(waiting.wishes).length && !waiting.place) entry.changes[id].waiting = null;
}

function finish(entry, id, type, { state_id, run } = {}) {
  const state = entry.changes[id] ||= { sending: null, waiting: null, settled: {} };
  const waiting = state.waiting ||= { key: null, wishes: {}, expect: {}, request: null, place: null };
  delete waiting.wishes.lane;
  if (!waiting.wishes.take_on) delete waiting.expect.state_id;
  waiting.wishes.finish = { type, ...(type === 'started' ? { state_id } : {}), ...(run ? { run } : {}) };
  promote(entry, id);
}

function promote(entry, id, board) {
  const state = entry.changes[id];
  // A move back to where Linear is heading leaves nothing to send once its placement is written.
  if (state?.waiting && !state.waiting.place && !Object.keys(state.waiting.wishes).length) state.waiting = null;
  if (!state || state.sending || !state.waiting) return;
  const waiting = state.waiting;
  state.waiting = null;
  if (waiting.wishes.finish) {
    const wish = waiting.wishes.finish;
    delete waiting.wishes.finish;
    if (Object.keys(waiting.wishes).length || waiting.place) state.waiting = waiting;
    const record = savedIssue(entry, id)?.record;
    if (!record) return;
    const states = entry.states.filter(row => row.team_id === record.team_id);
    const current = states.find(row => row.id === record.state_id);
    const lanes = entry.lanes[record.team_id] || match.defaultLanes(states);
    const target = match.finishState(states, lanes, wish.type);
    if (!target || current?.type === wish.type ||
        (wish.type === 'started' ? record.state_id !== wish.state_id : match.issueStatus(record, current) !== 'open')) {
      promote(entry, id, board);
      return;
    }
    const expect = { state_id: record.state_id };
    state.sending = { key: `board:${crypto.randomUUID()}`, wishes: { finish: wish }, expect,
      request: { op: 'updateIssue', input: { state_id: target }, expect }, place: null };
    return;
  }
  const input = {}, expect = {};
  const takeOn = waiting.wishes.take_on;
  if (takeOn) {
    const saved = entry.issues[id], record = saved.record;
    const thread = Object.keys(entry.links).find(key => entry.links[key].issue_id === id);
    const lane = board?.items.find(row => row.id === thread)?.lane;
    const states = entry.states.filter(row => row.team_id === record.team_id);
    const lanes = entry.lanes[record.team_id] || match.defaultLanes(states);
    const state = states.find(row => row.id === record.state_id);
    const intended = match.takeOn({ record, state, lane, lanes, me: entry.read_person });
    if (!intended) return;
    Object.assign(input, intended);
    expect.assignee_id = waiting.expect.assignee_id;
    expect.state_id = waiting.expect.state_id;
    if (takeOn.category && !waiting.wishes.category && board) {
      const matching = match.matchingLabels(board.groups, entry.labels, record.team_id);
      const present = match.seenLabelIds(record, matching);
      if (same(present, waiting.expect.label_ids)) {
        const target = match.labelMove({ group_id: takeOn.category.value, matching, labels: entry.labels,
          groups: board.groups, team_id: record.team_id, heading_label_ids: present, status: 'open' });
        if (target) waiting.wishes.category = { value: target.target_label_ids };
      }
    }
  }
  if (waiting.wishes.owner) {
    input.assignee_id = waiting.wishes.owner.value;
    expect.assignee_id = waiting.expect.assignee_id;
  }
  if (waiting.wishes.lane) {
    if (waiting.wishes.lane.value === null) delete input.state_id;
    else input.state_id = waiting.wishes.lane.value;
    expect.state_id = waiting.expect.state_id;
  }
  if (waiting.wishes.category && waiting.wishes.category.value !== null) {
    const saved = entry.issues[id];
    const matching = board ? match.matchingLabels(board.groups, entry.labels, saved.record.team_id) : saved.matching;
    const among = [...new Set(matching.map(row => row.label_id))];
    const present = match.seenLabelIds(saved.record, matching);
    const target = waiting.wishes.category.value;
    input.add_label_ids = target.filter(label => !present.includes(label));
    input.remove_label_ids = present.filter(label => !target.includes(label));
    expect.labels = { among, present: waiting.expect.label_ids.filter(label => among.includes(label)) };
  }
  if (!Object.keys(input).length) return;
  waiting.key = `board:${crypto.randomUUID()}`;
  waiting.request = { op: 'updateIssue', input, expect };
  state.sending = waiting;
}

function releaseCreate(draft, id, info, refused) {
  for (const holder of holdersOf(draft, id)) {
    if (holder.kind === 'link') {
      delete draft.links[holder.thread];
      if (refused) draft.problems[id] = [{ field: 'create', kind: 'refused', name: null, ...info, thread: holder.thread }];
    } else {
      holder.record.issue_id = null;
      if (refused) holder.record.create_refused = true;
    }
  }
}

async function handOver(owner, item, id) {
  const entry = await owner.store.get(item.key);
  const sending = entry?.changes[id]?.sending;
  if (!sending || !await owner.on(item, entry)) return;
  const linear = await owner.handle(item);
  if (!linear) return;
  try {
    await linear.writes.add({ key: sending.key, ...(sending.request.op === 'createIssue' ? { id } : { issueId: id }), ...sending.request,
      owner: sending.owner || { workspace_id: entry.read_workspace, person_id: entry.read_person } });
  } catch (error) {
    if (error.kind === 'workspace-changed') {
      await owner.store.change(item.key, draft => {
        if (draft.changes[id]?.sending?.key !== sending.key) return Store.NO_CHANGE;
        if (sending.request.op === 'createIssue') releaseCreate(draft, id, sending.wishes.create, false);
        delete draft.changes[id];
        delete draft.problems[id];
      });
    } else if (!['signed-out', 'ended', 'linear-error'].includes(error.kind)) throw error;
  }
}

// The value each field has once this change has been applied, a take-on included.
function settledValues({ request, wishes }, record) {
  const set = {};
  if (Object.hasOwn(request.input, 'assignee_id')) set.owner = request.input.assignee_id;
  if (Object.hasOwn(request.input, 'state_id')) set.lane = request.input.state_id;
  if (wishes.category && wishes.category.value !== null) set.category = wishes.category.value;
  // Linear chooses the state when a creation names none.
  if (request.op === 'createIssue') Object.assign(set, { lane: record.state_id, category: request.input.label_ids || [] });
  return set;
}

// Which guard stopped a take-on, so its note names what really changed.
function takeOnCause(request, record, me) {
  if (record.assignee_id !== request.expect.assignee_id && record.assignee_id !== me) return 'owner';
  if (record.state_id !== request.expect.state_id) return 'lane';
  return request.expect.labels ? 'category' : 'owner';
}

async function currentAssignmentOwner(owner, item, draft, workspace) {
  if (!workspace || workspace !== draft.read_workspace || owner.sync.fresh.has(item.key) || !await owner.on(item, draft)) return false;
  try {
    const identity = (await owner.handle(item))?.identity();
    return identity?.workspace.id === workspace && identity.person.id === draft.read_person;
  } catch (error) {
    if (error.kind !== 'workspace-changed') throw error;
    return false;
  }
}

async function settle(owner, result) {
  const item = await owner.project({ machine: result.machine, project: result.project });
  const entry = await owner.store.get(item.key);
  const id = Object.keys(entry?.changes || {}).find(key => entry.changes[key].sending?.key === result.key);
  if (!id) return;
  const board = await boards.getLocalBoard(owner.hub, { machine: item.machine, project: item.path });
  let record = result.record;
  const creating = entry.changes[id].sending.request.op === 'createIssue';
  if (!creating && !result.ok && ['invalid', 'not-allowed', 'linear-error'].includes(result.kind)) {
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
    if (creating && !result.ok) {
      const info = sending.wishes.create;
      const parent = sending.request.input.parent_id;
      if (parent && ['invalid', 'not-allowed', 'not-found'].includes(result.kind)) {
        const suffix = steps.partOfSuffix(draft.issues[parent]?.record.url);
        for (const holder of holdersOf(draft, id)) if (holder.record) holder.record.suffix = suffix;
        const input = { ...sending.request.input };
        delete input.parent_id;
        input.description = steps.describe({ description: info.description, suffix });
        change.sending = { ...sending, key: `board:${crypto.randomUUID()}`, request: { ...sending.request, input } };
        return;
      }
      releaseCreate(draft, id, info, result.kind !== 'workspace-changed');
      delete draft.changes[id];
      return;
    }
    if (result.ok && result.record) {
      if (creating) for (const holder of holdersOf(draft, id)) if (holder.record) {
        holder.record.linear = { title: result.record.title, description: result.record.description };
        holder.record.tried = { title: sending.request.input.title, description: sending.request.input.description };
      }
      const finishWish = sending.wishes.finish;
      if (finishWish?.type === 'completed' && finishWish.run) {
        const target = finishWish.run;
        for (const holder of holdersOf(draft, id)) if (holder.kind === 'run' && holder.thread === target.thread && holder.round === target.round) holder.record.finished = { state_id: result.record.state_id };
      }
      const set = settledValues(sending, result.record);
      const own = sending.wishes.finish ? ['lane', 'finish'] : creating ? ['owner', 'lane', 'category'] : sending.wishes.take_on ? ['take-on', 'owner', 'lane', ...Object.keys(set)] : Object.keys(set);
      if (draft.problems[id]) {
        draft.problems[id] = draft.problems[id].filter(problem => !own.includes(problem.field));
        if (!draft.problems[id].length) delete draft.problems[id];
      }
      for (const [field, value] of Object.entries(set)) {
        const name = fields[field];
        change.settled[field] = { from: sending.expect[name], to: value };
        if (change.waiting?.wishes[field] || change.waiting?.wishes.take_on) change.waiting.expect[name] = value;
      }
      const assignmentConfirmed = await currentAssignmentOwner(owner, item, draft, result.workspace_id);
      await applyIssue(owner.hub, draft, result.record, board, { own, assignmentConfirmed });
    } else if (result.kind === 'not-found') {
      if (record) await applyIssue(owner.hub, draft, record, board);
      delete draft.changes[id];
      delete draft.problems[id];
      return;
    } else if (record && ['conflict', 'invalid', 'not-allowed', 'linear-error'].includes(result.kind)) {
      if (sending.wishes.finish && result.kind === 'conflict') {
        await applyIssue(owner.hub, draft, record, board, { own: ['lane'], assignmentConfirmed: false });
        if (!change.waiting?.wishes.finish && sending.wishes.finish.type !== 'started') finish(draft, id, sending.wishes.finish.type, sending.wishes.finish);
        promote(draft, id, board);
        return;
      }
      if (sending.wishes.finish && ['invalid', 'not-allowed'].includes(result.kind)) {
        const target = sending.wishes.finish.run;
        for (const holder of holdersOf(draft, id)) if (holder.record && (holder.kind === 'run' && holder.thread === target?.thread && holder.round === target.round || holder.kind === 'part' && holder.coordinator === target?.coordinator && holder.item === target.item)) holder.record.finish_refused = true;
      }
      const affected = sending.wishes.take_on ? ['take-on'] : Object.keys(sending.wishes);
      const visible = board.items.some(row => draft.links[row.id]?.issue_id === id) || Boolean(draft.placements[id]);
      const report = affected.filter(field => !change.waiting?.wishes[field] && (field !== 'finish' || visible));
      draft.problems[id] = [...(draft.problems[id] || []).filter(problem => !affected.includes(problem.field)),
        ...report.map(field => ({ field, kind: result.kind === 'conflict' ? 'conflict' : 'refused',
          name: draft.people.find(person => person.id === record.assignee_id)?.name || null, wish: sending.wishes[field === 'take-on' ? 'take_on' : field],
          ...(field === 'take-on' && result.kind === 'conflict' ? { about: takeOnCause(sending.request, record, draft.read_person) } : {}) }))];
      if (!draft.problems[id].length) delete draft.problems[id];
      const options = sending.wishes.take_on ? { baseline: true } : sending.wishes.finish ? { own: ['lane'] } : { force: report };
      await applyIssue(owner.hub, draft, record, board, { ...options, assignmentConfirmed: false });
    }
    promote(draft, id, board);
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
          promote(draft, id, board);
        });
      }
      await handOver(owner, item, id);
    }
  }
}

async function resolve(owner, input, retrying) {
  if (input.field === 'create' && !retrying) {
    const { item, entry } = await owner.scoped(input);
    const problem = entry.problems[input.issue]?.find(value => value.field === 'create');
    const local = await boards.getLocalBoard(owner.hub, input);
    if (!problem || !local.items.some(row => row.id === problem.thread)) throw require('../state').appError(404, 'Problem not found');
    await owner.store.change(item.key, async (draft, exists) => {
      if (!exists || draft.rev !== entry.rev || !await owner.on(item, draft)) throw require('../state').appError(409, 'Board changed');
      const current = await boards.getLocalBoard(owner.hub, input);
      if (!draft.problems[input.issue]?.some(value => value.field === 'create' && value.thread === problem.thread) ||
          !current.items.some(row => row.id === problem.thread)) throw require('../state').appError(409, 'Board changed');
      delete draft.problems[input.issue];
    });
    return { ok: true };
  }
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
    if (!problem || retrying && !problem.wish) throw require('../state').appError(404, 'Problem not found');
    draft.problems[id] = draft.problems[id].filter(value => value !== problem);
    if (!draft.problems[id].length) delete draft.problems[id];
    const saved = draft.issues[id], record = saved.record;
    if (retrying) {
      const seen = { assignee_id: record.assignee_id, state_id: record.state_id,
        label_ids: match.seenLabelIds(record, match.matchingLabels(local.groups, draft.labels, record.team_id)) };
      const place = { thread: row.id };
      const placing = ['lane', 'category'].includes(input.field);
      if (input.field === 'lane') {
        const state = draft.states.find(value => value.id === problem.wish.value);
        place.lane = match.laneForState(state, draft.lanes[record.team_id] || match.defaultLanes(draft.states.filter(value => value.team_id === record.team_id)));
      } else if (input.field === 'category') {
        place.group = match.groupForNewCard({ now: problem.wish.value, matching: saved.matching });
      }
      if (input.field === 'finish') {
        const target = problem.wish.run;
        for (const holder of holdersOf(draft, id)) if (holder.kind === 'run' && holder.thread === target?.thread && holder.round === target.round) delete holder.record.finish_refused;
        finish(draft, id, problem.wish.type, problem.wish);
      } else if (input.field === 'take-on') {
        wish(draft, id, { take_on: problem.wish }, seen, null);
      } else {
        wish(draft, id, { [input.field]: problem.wish.value }, seen, placing ? place : null);
        if (draft.changes[id].waiting?.wishes[input.field]) draft.changes[id].waiting.expect[fields[input.field]] = seen[fields[input.field]];
      }
      await save();
      if (placing) {
        if (row.is_issue) draft.placements[id] = { lane: place.lane ?? row.lane, group: Object.hasOwn(place, 'group') ? place.group : row.group };
        else await boards.moveItems(owner.hub, { ...input, moves: [place] });
        draft.changes[id].waiting.place = null;
      }
      promote(draft, id, local);
    } else {
      await applyIssue(owner.hub, draft, record, local, { assignmentConfirmed: false });
    }
  });
  if (retrying) await handOver(owner, item, input.issue);
  return { ok: true };
}

module.exports = { savedIssue, heading, wish, finish, cancelWaitingFinish, promote, handOver, settle, resume,
  retry: (owner, input) => resolve(owner, input, true),
  dismiss: (owner, input) => resolve(owner, input, false) };
