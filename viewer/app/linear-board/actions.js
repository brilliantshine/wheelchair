'use strict';

const { appError } = require('../state');
const crypto = require('node:crypto');
const boards = require('../boards');
const match = require('./match');
const { applyIssue } = require('./sync');
const { Store, runOf, partOf, unstartedPart } = require('./store');
const rounds = require('../rounds');

function writeLink(draft, thread, issueId, round) {
  draft.links[thread] = { issue_id: issueId, round };
}

function reservationOf(entry, thread, issueId) {
  return Object.values(entry.handoff_reservations || {}).find(row => row.thread === thread || row.issue_id === issueId);
}

async function linkConflict(owner, draft, thread, issueId, { reservation, returning } = {}) {
  const held = reservationOf(draft, thread, issueId);
  if (held && held !== reservation) return 'A handoff is reserving this issue or thread.';
  const link = draft.links[thread];
  if (link && (!(reservation || returning) || link.issue_id !== issueId)) return 'This item already has an issue.';
  for (const [id, existing] of Object.entries(draft.links)) {
    if (id === thread || existing.issue_id !== issueId) continue;
    const snapshot = await owner.hub.threadSnapshot(id).catch(error => {
      if (error.status === 404) return null;
      throw error;
    });
    if (snapshot && !snapshot.archived) return `Already linked to ${snapshot.title || snapshot.slug || id}.`;
  }
  return null;
}

function clearInactiveLinks(draft, thread, issueId) {
  for (const [id, link] of Object.entries(draft.links)) {
    if (id !== thread && link.issue_id === issueId) delete draft.links[id];
  }
}

function handoffRefusal(kind, message) {
  return Object.assign(appError(409, message), { kind });
}

function handoffWorkspaceRequired() {
  return Object.assign(handoffRefusal('linear-access', "Connect this project's Linear workspace in Settings, then retry the handoff."),
    { code: 'linear-workspace-required' });
}

function checkHandoffIdentity(linear, pickup) {
  const identity = linear?.identity();
  if (!identity) throw handoffWorkspaceRequired();
  if (identity.workspace.id !== pickup.workspace_id || identity.person.id !== pickup.assignee_id) {
    throw handoffRefusal('linear-mismatch', 'The connected Linear workspace or account does not match the handoff.');
  }
}

function checkHandoffWorkspace(owner, item, entry, pickup) {
  const workspace = owner.hub.linear.projects.current(item.key);
  if (!workspace) throw handoffWorkspaceRequired();
  if (workspace !== pickup.workspace_id ||
      entry.workspace_id && entry.workspace_id !== pickup.workspace_id) {
    throw handoffRefusal('linear-access', "Connect this project's Linear workspace in Settings, then retry the handoff.");
  }
}

function checkHandoffIssue(record, state, pickup) {
  if (!record || record.id !== pickup.issue_id || record.assignee_id !== pickup.assignee_id ||
      record.state_id && !state ||
      match.issueStatus(record, state) !== 'open') {
    throw handoffRefusal('linear-mismatch', 'The Linear issue is no longer open and assigned to the intended recipient.');
  }
}

async function admitHandoff(owner, thread, pickup, { returning, saveOperation } = {}) {
  const input = { machine: thread.machine, project: thread.project };
  const item = await owner.project(input);
  if (item.key !== pickup.board_key) throw handoffRefusal('linear-mismatch', 'The handoff project changed.');
  const linear = await owner.handle(item);
  checkHandoffIdentity(linear, pickup);
  const record = await linear.issue(pickup.issue_id).catch(error => {
    if (error.kind === 'not-found') throw handoffRefusal('linear-access', 'The Linear issue is unavailable to this account.');
    throw error;
  });
  const entry = await owner.store.get(item.key);
  let state = entry?.states.find(state => state.id === record?.state_id);
  let states = [];
  if (record?.state_id && !state) {
    const { allPages } = require('./index');
    states = await allPages(after => linear.workflowStates({ teamId: record.team_id, after }));
    state = states.find(state => state.id === record.state_id);
  }
  await owner.store.change(item.key, async draft => {
    checkHandoffWorkspace(owner, item, draft, pickup);
    checkHandoffIssue(record, state, pickup);
    const reservations = draft.handoff_reservations ||= {};
    const saved = reservations[thread.id];
    const same = saved?.digest === pickup.digest;
    const conflict = await linkConflict(owner, draft, thread.id, pickup.issue_id, { reservation: same ? saved : null, returning });
    if (conflict) throw handoffRefusal('linear-link-conflict', conflict);
    if (returning && draft.links[thread.id]?.issue_id !== pickup.issue_id) throw handoffRefusal('linear-link-conflict', 'The handed-off thread is no longer linked to this Linear issue.');
    if (unstartedPart(draft, pickup.issue_id)) throw handoffRefusal('linear-link-conflict', "The package's coordinator starts this part.");
    checkHandoffIdentity(linear, pickup);
    if (saveOperation) await saveOperation();
    draft.workspace_id ||= pickup.workspace_id;
    reservations[thread.id] = { ...pickup, thread: thread.id, record, states };
  });
}

async function commitHandoff(owner, thread, pickup) {
  const input = { machine: thread.machine, project: thread.project };
  const item = await owner.project(input);
  if (item.key !== pickup.board_key) throw handoffRefusal('linear-mismatch', 'The handoff project changed.');
  await owner.store.change(item.key, async draft => {
    const saved = draft.handoff_reservations?.[thread.id];
    if (saved?.digest !== pickup.digest) throw handoffRefusal('linear-link-conflict', 'The handoff issue reservation is missing.');
    checkHandoffWorkspace(owner, item, draft, pickup);
    const conflict = await linkConflict(owner, draft, thread.id, pickup.issue_id, { reservation: saved });
    if (conflict) throw handoffRefusal('linear-link-conflict', conflict);
    const board = await boards.getLocalBoard(owner.hub, input);
    clearInactiveLinks(draft, thread.id, pickup.issue_id);
    writeLink(draft, thread.id, pickup.issue_id, rounds.number(thread));
    clearCreateFailure(draft, thread.id);
    const run = runOf(draft, thread.id, rounds.number(thread));
    if (run) run.unlinked = false;
    delete draft.placements[pickup.issue_id];
    for (const state of saved.states || []) {
      if (!draft.states.some(current => current.id === state.id)) draft.states.push(state);
    }
    await applyIssue(owner.hub, draft, saved.record, board, { baseline: true });
    checkHandoffWorkspace(owner, item, draft, pickup);
  });
}

async function releaseHandoff(owner, thread, pickup) {
  await owner.store.change(pickup.board_key, draft => {
    if (draft.handoff_reservations?.[thread.id]?.digest !== pickup.digest) return Store.NO_CHANGE;
    delete draft.handoff_reservations[thread.id];
  });
}

async function link(owner, input, options = {}) {
  const item = await owner.project(input);
  const entry = await owner.store.get(item.key);
  if (!await owner.on(item, entry)) throw appError(409, 'Linear board is off');
  const linear = await owner.handle(item);
  const checkOwner = () => {
    if (!options.owner) return;
    const identity = linear.identity();
    if (identity?.workspace.id !== options.owner.workspace_id || identity?.person.id !== options.owner.person_id) {
      throw Object.assign(appError(409, 'Linear workspace changed'), { kind: 'workspace-changed' });
    }
  };
  checkOwner();
  const record = await linear.issue(input.issue);
  if (!match.isInScope(record, entry.follow)) throw appError(422, 'Issue is outside the followed set');
  const board = await boards.getLocalBoard(owner.hub, input);
  const target = board.items.find(row => row.id === input.thread);
  if (!target) throw appError(404, 'Thread not found on this board');
  const round = rounds.number(await owner.hub.threadSnapshot(input.thread));
  owner.sync.touch(item.key, record.id);
  await owner.store.change(item.key, async draft => {
    if (draft.rev !== entry.rev || !await owner.on(item, draft)) throw appError(409, 'Settings changed');
    checkOwner();
    const conflict = await linkConflict(owner, draft, input.thread, record.id);
    if (conflict) throw appError(409, conflict);
    if (unstartedPart(draft, record.id)) throw appError(409, "The package's coordinator starts this part.");
    clearInactiveLinks(draft, input.thread, record.id);
    clearCreateFailure(draft, input.thread);
    writeLink(draft, input.thread, record.id, round);
    const run = runOf(draft, input.thread, round);
    if (run) run.unlinked = false;
    delete draft.placements[record.id];
    await applyIssue(owner.hub, draft, record, board, { baseline: true });
    if (target.is_stub) {
      const state = draft.states.find(row => row.id === record.state_id);
      const lanes = draft.lanes[record.team_id] || match.defaultLanes(draft.states.filter(row => row.team_id === record.team_id));
      const matching = match.matchingLabels(board.groups, draft.labels, record.team_id);
      const group = match.groupForNewCard({ now: record.label_ids, matching });
      const move = { thread: input.thread, lane: match.laneForState(state, lanes) };
      if (group !== null) move.group = group;
      await boards.moveItems(owner.hub, { ...input, moves: [move] });
    }
  });
  return { ok: true };
}

async function unlink(owner, input) {
  const item = await owner.project(input);
  const entry = await owner.store.get(item.key);
  if (!await owner.on(item, entry)) throw appError(409, 'Linear board is off');
  const board = await boards.getLocalBoard(owner.hub, input);
  if (!board.items.some(row => row.id === input.thread)) throw appError(404, 'Thread not found on this board');
  const id = entry.links[input.thread]?.issue_id;
  const thread = await owner.hub.threadSnapshot(input.thread);
  const round = rounds.number(thread);
  if (!id) throw appError(404, 'Issue not linked');
  owner.sync.touch(item.key, id);
  await owner.store.change(item.key, async draft => {
    if (draft.rev !== entry.rev || draft.links[input.thread]?.issue_id !== id || !await owner.on(item, draft)) throw appError(409, 'Link changed');
    if (reservationOf(draft, input.thread, id)) throw appError(409, 'A handoff is reserving this issue or thread.');
    const linkedRound = draft.links[input.thread].round || 1;
    delete draft.links[input.thread];
    const linkedRun = runOf(draft, input.thread, linkedRound);
    if (linkedRun) linkedRun.unlinked = true;
    const { scope, ensureRun } = require('../linear-updates/runs');
    const run = runOf(draft, input.thread, round) || (scope(draft, thread) === 'saved' && ensureRun(draft, thread));
    if (run) run.unlinked = true;
    if (draft.updates) draft.updates.outbox = draft.updates.outbox.filter(row => !(row.issue_id === id && row.owner?.thread === input.thread && [linkedRound, round].includes(row.owner.round)));
    if (draft.changes[id]) draft.changes[id].waiting = null;
    const saved = draft.issues[id];
    if (saved) await applyIssue(owner.hub, draft, saved.record, board, { baseline: true });
  });
  return { ok: true };
}
module.exports = { link, unlink, writeLink, linkConflict, admitHandoff, commitHandoff, releaseHandoff };

function checkSeen(seen) {
  if (seen !== undefined && (!seen || typeof seen !== 'object' || Array.isArray(seen) ||
      Object.keys(seen).sort().join() !== 'assignee_id,label_ids,state_id' ||
      !['assignee_id', 'state_id'].every(key => seen[key] === null || typeof seen[key] === 'string' && seen[key].length > 0) ||
      !Array.isArray(seen.label_ids) || seen.label_ids.some(id => typeof id !== 'string' || !id))) throw appError(400, 'Invalid seen values');
}

async function move(owner, input, { allowAuto = false } = {}) {
  const { project, thread, seen } = input;
  const machine = input.machine || 'hub';
  if (typeof thread !== 'string' || !thread.trim() ||
      !Object.hasOwn(input, 'lane') && !Object.hasOwn(input, 'group')) throw appError(400, 'invalid moves');
  checkSeen(seen);
  if (allowAuto && input.if_auto === true) {
    const move = { thread, group: input.group, if_auto: true };
    return (await boards.moveItems(owner.hub, { machine, project, moves: [move] })).updated[0];
  }
  if (Object.hasOwn(input, 'lane') && !boards.LANES.includes(input.lane)) throw appError(400, 'invalid lane');
  const place = { thread, ...(Object.hasOwn(input, 'lane') ? { lane: input.lane } : {}),
    ...(Object.hasOwn(input, 'group') ? { group: input.group } : {}) };
  let item;
  try { item = await owner.project({ machine, project }); }
  catch (error) {
    if (error.status !== 400) throw error;
    return (await boards.moveItems(owner.hub, { machine, project, moves: [place] })).updated[0];
  }
  const entry = await owner.store.get(item.key);
  const local = await boards.getLocalBoard(owner.hub, { machine, project });
  const board = await owner.join({ machine, project }, local);
  const row = board.items.find(value => value.id === thread);
  const id = row?.issue?.id;
  if (!id) {
    const result = await boards.moveItems(owner.hub, { machine, project, moves: [place] });
    return result.updated[0];
  }
  if (Object.hasOwn(place, 'group')) {
    const group = place.group;
    if (group === null || group === '' || group === 'none') place.group = null;
    else {
      const found = boards.resolveGroup(local, group);
      if (!found) throw appError(404, 'group not found');
      place.group = found.id;
    }
  }
  let result;
  owner.sync.touch(item.key, id);
  await owner.store.change(item.key, async (draft, exists, save) => {
    if (!exists || draft.rev !== entry.rev || !require('./changes').savedIssue(draft, id) || !await owner.on(item, draft) ||
        (!row.is_issue && draft.links[thread]?.issue_id !== id)) throw appError(409, 'Link changed');
    const saved = require('./changes').savedIssue(draft, id), record = saved.record;
    const state = draft.states.find(value => value.id === record.state_id);
    const lanes = draft.lanes[record.team_id] || match.defaultLanes(draft.states.filter(value => value.team_id === record.team_id));
    const changes = require('./changes');
    const wants = {};
    const status = match.issueStatus(record, state);
    if (Object.hasOwn(place, 'lane')) {
      const headingState = draft.states.find(value => value.id === changes.heading(draft, id, 'lane'));
      wants.lane = match.laneMove({ lane: place.lane, lanes, heading_state: headingState, status }) || undefined;
    }
    if (Object.hasOwn(place, 'group')) {
      const matching = match.matchingLabels(local.groups, draft.labels, record.team_id);
      const target = match.labelMove({ group_id: place.group, matching, labels: draft.labels, groups: local.groups,
        team_id: record.team_id, heading_label_ids: changes.heading(draft, id, 'category'), status });
      wants.category = target?.target_label_ids;
    }
    const observed = seen || { assignee_id: record.assignee_id, state_id: record.state_id,
      label_ids: match.seenLabelIds(record, match.matchingLabels(local.groups, draft.labels, record.team_id)) };
    changes.wish(draft, id, wants, observed, place);
    await save();
    if (row.is_issue) {
      const current = draft.placements[id] || { lane: row.lane, group: row.group };
      draft.placements[id] = { lane: place.lane ?? current.lane,
        group: Object.hasOwn(place, 'group') ? place.group : current.group };
      result = { thread_id: thread, ...draft.placements[id] };
    } else {
      result = (await boards.moveItems(owner.hub, { machine, project, moves: [place] })).updated[0];
    }
    draft.changes[id].waiting.place = null;
    changes.promote(draft, id, local);
  });
  await require('./changes').handOver(owner, item, id);
  return result;
}

module.exports.move = move;

async function assign(owner, input) {
  checkSeen(input.seen);
  await owner.boardIssue(input, input.issue);
  const { item, entry } = await owner.scoped(input);
  const local = await boards.getLocalBoard(owner.hub, input);
  const board = await owner.join(input, local);
  if (!board.items.some(row => row.issue?.id === input.issue)) throw appError(404, 'Issue not found on this board');
  const changes = require('./changes');
  owner.sync.touch(item.key, input.issue);
  await owner.store.change(item.key, async (draft, exists) => {
    const saved = require('./changes').savedIssue(draft, input.issue);
    if (!exists || draft.rev !== entry.rev || !saved || !await owner.on(item, draft)) throw appError(409, 'Board changed');
    const record = saved.record;
    const seen = input.seen || { assignee_id: record.assignee_id, state_id: record.state_id,
      label_ids: match.seenLabelIds(record, match.matchingLabels(local.groups, draft.labels, record.team_id)) };
    changes.wish(draft, input.issue, { owner: input.assignee_id }, seen, null);
    if (draft.problems[input.issue]) {
      draft.problems[input.issue] = draft.problems[input.issue].filter(problem => problem.field !== 'owner');
      if (!draft.problems[input.issue].length) delete draft.problems[input.issue];
    }
    changes.promote(draft, input.issue);
  });
  await changes.handOver(owner, item, input.issue);
  return { ok: true };
}
module.exports.assign = assign;

async function takeOn(owner, input) {
  if (!input.seen) throw appError(400, 'Seen values are required');
  checkSeen(input.seen);
  const { item, entry } = await owner.scoped(input);
  const id = entry.links[input.thread]?.issue_id;
  if (!id || !entry.issues[id]) throw appError(404, 'Issue not linked');
  const board = await boards.getLocalBoard(owner.hub, input);
  if (!board.items.some(row => row.id === input.thread)) throw appError(404, 'Thread not found on this board');
  const changes = require('./changes');
  owner.sync.touch(item.key, id);
  await owner.store.change(item.key, async (draft, exists) => {
    if (!exists || draft.rev !== entry.rev || draft.links[input.thread]?.issue_id !== id ||
        !draft.issues[id] || !await owner.on(item, draft)) throw appError(409, 'Link changed');
    queueTakeOn(changes, draft, id, input.seen, input.category, board);
  });
  await changes.handOver(owner, item, id);
  return { ok: true };
}
module.exports.takeOn = takeOn;

function clearCreateFailure(entry, thread) {
  for (const [id, problems] of Object.entries(entry.problems)) {
    entry.problems[id] = problems.filter(problem => problem.field !== 'create' || problem.thread !== thread);
    if (!entry.problems[id].length) delete entry.problems[id];
  }
}

// Opens the saved-board change for callers that are not already in one; `reserveCreate` holds the rules.
async function reserveIssue(owner, item, thread, fields, options = {}) {
  const { rev, ...request } = fields, { issue_id: id = crypto.randomUUID(), ...rest } = options;
  const round = rounds.number(await owner.hub.threadSnapshot(thread));
  owner.sync.touch(item.key, id);
  await owner.store.change(item.key, async (draft, exists) => {
    if (!exists || draft.rev !== rev || !await owner.on(item, draft)) throw appError(409, 'Settings changed');
    const board = await boards.getLocalBoard(owner.hub, { machine: item.machine, project: item.path });
    reserveCreate(owner, draft, board, { ...request, by_user: true, ...rest, issue_id: id, target: { thread, round } });
  });
  return id;
}
module.exports.reserveIssue = reserveIssue;

async function create(owner, input, options = {}) {
  const { item, entry } = await owner.scoped(input);
  const board = await boards.getLocalBoard(owner.hub, input);
  if (!board.items.some(row => row.id === input.thread)) throw appError(404, 'Thread not found on this board');
  const team = input.team_id || (entry.teams.length === 1 ? entry.teams[0].id : null);
  if (!team || !entry.teams.some(row => row.id === team)) throw appError(400, 'Choose a team');
  const id = await reserveIssue(owner, item, input.thread,
    { rev: entry.rev, team_id: team, title: input.title, description: input.description },
    { issue_id: options.issue_id, write_key: options.write_key, by_user: !options.agent, owner: options.owner });
  await require('./changes').handOver(owner, item, id);
  return { ok: true };
}
module.exports.create = create;

function reserveCreate(owner, draft, board, options) {
  const { target, team_id: team, title, description, parent_id, by_user,
    issue_id: id = crypto.randomUUID(), write_key: key = `board:${crypto.randomUUID()}`, owner: approvedOwner } = options;
  if (typeof key !== 'string' || !key.startsWith('board:')) throw appError(400, 'Invalid board write key');
  const part = target.coordinator !== undefined;
  const current = part ? null : board.items.find(row => row.id === target.thread);
  if (!part && !current) throw appError(404, 'Thread not found on this board');
  const record = part && partOf(draft, target.coordinator, target.item);
  if (part && (!record || record.issue_id) || !part && draft.links[target.thread])
    throw appError(409, 'This item already has an issue.');
  if (reservationOf(draft, target.thread, id)) throw appError(409, 'A handoff is reserving this issue or thread.');
  const lanes = draft.lanes[team] || match.defaultLanes(draft.states.filter(row => row.team_id === team));
  const state = match.stateForLane(part ? 'backlog' : current.lane, lanes);
  const group = !part && board.groups.find(row => row.id === current.group);
  const label = group && match.labelForCategory(group.name, draft.labels, team);
  const fields = { team_id: team, title, description, assignee_id: part || current.is_stub ? null : draft.read_person };
  if (draft.follow.kind === 'project') fields.project_id = draft.follow.id;
  if (state) fields.state_id = state;
  if (label) fields.label_ids = [label.id];
  if (parent_id) fields.parent_id = parent_id;
  if (part) record.issue_id = id;
  else {
    clearCreateFailure(draft, target.thread);
    writeLink(draft, target.thread, id, target.round);
  }
  const info = { ...(part ? { coordinator: target.coordinator, item: target.item } : { thread: target.thread }), id, title, description, team_id: team };
  draft.changes[id] = { sending: { key, ...(approvedOwner ? { owner: approvedOwner } : {}),
    wishes: { create: info }, expect: {}, request: { op: 'createIssue', input: fields, ...(by_user ? { by_user: true } : {}) }, place: null }, waiting: null, settled: {} };
  return id;
}
module.exports.reserveCreate = reserveCreate;

function queueTakeOn(changes, draft, id, seen, category, board) {
  const value = category === undefined ? {} : { category: { value: category } };
  changes.wish(draft, id, { take_on: value }, seen, null);
  changes.promote(draft, id, board);
}

function unavailable(reason) {
  const detail = { moved: 'This issue moved to another team or project.', finished: 'This issue is finished.',
    deleted: 'This issue was deleted or is no longer accessible.', linked: 'This issue is already linked to another item.' }[reason];
  return { error: 'issue-unavailable', reason, detail };
}

async function checkStart(owner, input) {
  const linearInput = input.linear;
  if (!linearInput || typeof linearInput !== 'object' || Array.isArray(linearInput) ||
      Object.keys(linearInput).some(key => !['issue_id', 'seen'].includes(key)) ||
      typeof linearInput.issue_id !== 'string' || !linearInput.issue_id) throw appError(400, 'Invalid Linear issue');
  checkSeen(linearInput.seen);
  const { item, entry, linear } = await owner.scoped(input);
  const board = await boards.getLocalBoard(owner.hub, input);
  const id = linearInput.issue_id;
  if (unstartedPart(entry, id)) throw appError(409, "The package's coordinator starts this part.");
  const saved = entry.issues[id]?.record;
  let record, offline = false;
  try { record = await linear.issue(id); }
  catch (error) {
    if (error.kind === 'not-found') {
      if (saved) await owner.sync.event(item, { type: 'change', kind: 'issue', record: { ...saved, trashed: true }, workspace_id: entry.workspace_id, current: () => true });
      return { failure: unavailable('deleted') };
    }
    if (!['offline', 'busy', 'ended', 'signed-out'].includes(error.kind)) throw error;
    if (!saved || !(await owner.join(input, board)).items.some(row => row.issue?.id === id)) return { failure: unavailable('deleted') };
    record = saved;
    offline = true;
  }
  if (!offline) await owner.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: entry.workspace_id, current: () => true });
  const refreshed = await owner.store.get(item.key);
  if (!refreshed || refreshed.rev !== entry.rev) throw appError(409, 'Settings changed');
  const state = refreshed.states.find(row => row.id === record.state_id);
  if (!match.isInScope(record, entry.follow)) return { failure: unavailable('moved') };
  const status = match.issueStatus(record, state);
  if (status === 'deleted') return { failure: unavailable('deleted') };
  if (status !== 'open') return { failure: unavailable('finished') };
  if (await linkConflict(owner, refreshed, null, id)) return { failure: unavailable('linked') };
  const matching = match.matchingLabels(board.groups, entry.labels, record.team_id);
  const fresh = { assignee_id: record.assignee_id, state_id: record.state_id, label_ids: match.seenLabelIds(record, matching) };
  const seen = linearInput.seen || (saved && { assignee_id: saved.assignee_id, state_id: saved.state_id,
    label_ids: match.seenLabelIds(saved, matching) }) || fresh;
  if (!offline && !input.stub && record.assignee_id !== entry.read_person && record.assignee_id !== seen.assignee_id) {
    const person = entry.people.find(row => row.id === record.assignee_id);
    return { failure: { error: 'owner-changed', owner: record.assignee_id ? { id: record.assignee_id, name: person?.name || '', me: false } : null,
      seen: fresh, identifier: record.identifier } };
  }
  return { item, revision: entry.rev, record, seen: offline ? seen : { ...fresh, label_ids: seen.label_ids }, stub: input.stub === true };
}

async function start(owner, thread, checked, category) {
  if (!checked) return;
  const { item, record, seen } = checked;
  const changes = require('./changes');
  owner.sync.touch(item.key, record.id);
  let linked = false;
  await owner.store.change(item.key, async (draft, exists) => {
    if (!exists || draft.rev !== checked.revision || !await owner.on(item, draft)) return;
    const board = await boards.getLocalBoard(owner.hub, { machine: item.machine, project: item.path });
    const row = board.items.find(value => value.id === thread.id);
    if (!row || await linkConflict(owner, draft, thread.id, record.id) || unstartedPart(draft, record.id)) return;
    clearInactiveLinks(draft, thread.id, record.id);
    writeLink(draft, thread.id, record.id, rounds.number(thread));
    delete draft.placements[record.id];
    clearCreateFailure(draft, thread.id);
    await applyIssue(owner.hub, draft, record, board, { baseline: true });
    const matching = match.matchingLabels(board.groups, draft.labels, record.team_id);
    const currentLabels = match.seenLabelIds(record, matching);
    const changedLabels = currentLabels.length !== seen.label_ids.length || currentLabels.some(id => !seen.label_ids.includes(id));
    const move = { thread: thread.id };
    if (checked.stub) move.lane = match.laneForState(draft.states.find(value => value.id === record.state_id), draft.lanes[record.team_id] || match.defaultLanes(draft.states.filter(value => value.team_id === record.team_id)));
    if (changedLabels && !checked.stub) {
      const group = match.groupForNewCard({ now: currentLabels, matching });
      if (group !== null) move.group = group;
    }
    if (Object.keys(move).length > 1) await boards.moveItems(owner.hub, { machine: item.machine, project: item.path, moves: [move] });
    if (!checked.stub) queueTakeOn(changes, draft, record.id, seen, category, board);
    linked = true;
  });
  if (linked && !checked.stub) await changes.handOver(owner, item, record.id);
}
module.exports.checkStart = checkStart;
module.exports.start = start;

const savedIssue = (entry, id) => require('./changes').savedIssue(entry, id);

async function checkOpen(owner, id, linearInput) {
  if (linearInput !== undefined && (!linearInput || typeof linearInput !== 'object' || Array.isArray(linearInput) ||
      Object.keys(linearInput).some(key => key !== 'seen'))) throw appError(400, 'Invalid Linear issue');
  checkSeen(linearInput?.seen);
  const thread = await owner.hub.threadSnapshot(id);
  const item = await owner.project({ machine: thread.machine, project: thread.project });
  const entry = await owner.store.get(item.key);
  if (!await owner.on(item, entry)) return { click: true, skip: true };
  const issue = entry.links[id]?.issue_id;
  const saved = issue && savedIssue(entry, issue)?.record;
  if (!saved) return { click: true, skip: true };
  // An issue still being created cannot be read; taking it on waits until it exists.
  if (owner.sendingCreate(entry, id)) {
    return { click: true, item, revision: entry.rev, issue,
      seen: linearInput?.seen || { assignee_id: saved.assignee_id, state_id: saved.state_id, label_ids: saved.label_ids } };
  }
  const linear = await owner.handle(item);
  const board = await boards.getLocalBoard(owner.hub, { machine: item.machine, project: item.path });
  let record, offline = false;
  try { record = await linear.issue(issue); }
  catch (error) {
    if (error.kind === 'not-found') {
      await owner.sync.event(item, { type: 'change', kind: 'issue', record: { ...saved, trashed: true }, workspace_id: entry.workspace_id, current: () => true });
      return { click: true, skip: true };
    }
    record = saved;
    offline = true;
  }
  if (!offline) await owner.sync.event(item, { type: 'change', kind: 'issue', record, workspace_id: entry.workspace_id, current: () => true });
  const refreshed = await owner.store.get(item.key);
  if (!refreshed || refreshed.rev !== entry.rev) throw appError(409, 'Settings changed');
  const matching = match.matchingLabels(board.groups, refreshed.labels, record.team_id);
  const fresh = { assignee_id: record.assignee_id, state_id: record.state_id, label_ids: match.seenLabelIds(record, matching) };
  const seen = linearInput?.seen || { assignee_id: saved.assignee_id, state_id: saved.state_id, label_ids: match.seenLabelIds(saved, matching) };
  const state = refreshed.states.find(value => value.id === record.state_id);
  if (match.issueStatus(record, state) !== 'open') return { click: true, skip: true };
  if (!offline && record.assignee_id !== entry.read_person && record.assignee_id !== seen.assignee_id) {
    const person = entry.people.find(row => row.id === record.assignee_id);
    return { failure: { error: 'owner-changed', owner: record.assignee_id ? { id: record.assignee_id, name: person?.name || '', me: false } : null,
      seen: fresh, identifier: record.identifier } };
  }
  return { click: true, item, revision: entry.rev, issue, seen: offline ? seen : fresh };
}

async function open(owner, thread, checked, pickup) {
  if (checked?.skip) return;
  let item, entry;
  if (checked) {
    item = checked.item;
    entry = await owner.store.get(item.key);
  } else {
    item = await owner.project({ machine: thread.machine, project: thread.project });
    entry = await owner.store.get(item.key);
  }
  if (!await owner.on(item, entry)) return;
  const id = entry.links[thread.id]?.issue_id;
  const saved = id && savedIssue(entry, id);
  if (!saved || checked && (checked.issue !== id || checked.revision !== entry.rev)) return;
  const record = saved.record;
  const state = entry.states.find(value => value.id === record.state_id);
  const mayTake = (current, person) => pickup
    ? id === pickup.issue_id && current.assignee_id === pickup.assignee_id && current.assignee_id === person
    : checked || !current.assignee_id || current.assignee_id === person;
  if (match.issueStatus(record, state) !== 'open' || !mayTake(record, entry.read_person)) return;
  const board = await boards.getLocalBoard(owner.hub, { machine: item.machine, project: item.path });
  const seen = checked?.seen || { assignee_id: record.assignee_id, state_id: record.state_id,
    label_ids: match.seenLabelIds(record, match.matchingLabels(board.groups, entry.labels, record.team_id)) };
  const changes = require('./changes');
  owner.sync.touch(item.key, id);
  let queued = false;
  await owner.store.change(item.key, async (draft, exists) => {
    if (!exists || draft.rev !== entry.rev || draft.links[thread.id]?.issue_id !== id || !savedIssue(draft, id) || !await owner.on(item, draft)) return;
    const latest = savedIssue(draft, id).record;
    const latestState = draft.states.find(value => value.id === latest.state_id);
    if (match.issueStatus(latest, latestState) !== 'open' || !mayTake(latest, draft.read_person)) return;
    const current = await boards.getLocalBoard(owner.hub, { machine: item.machine, project: item.path });
    const guard = checked ? seen : { assignee_id: latest.assignee_id, state_id: latest.state_id,
      label_ids: match.seenLabelIds(latest, match.matchingLabels(current.groups, draft.labels, latest.team_id)) };
    queueTakeOn(changes, draft, id, guard, undefined, current);
    queued = true;
  });
  if (queued) await changes.handOver(owner, item, id);
}
module.exports.checkOpen = checkOpen;
module.exports.open = open;
