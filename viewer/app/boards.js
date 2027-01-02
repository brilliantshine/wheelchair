'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { appError, atomicWrite, readJson, normalizeProjectPath } = require('./state.js');
const settings = require('./settings.js');
const multi = require('./multi-repo.js');
const peers = require('./peers.js');
const projectLead = require('./project-lead.js');
const { special } = require('./assistant.js');
const views = require('./views.js');
const remotePlan = require('./remote-plan.js');
const statusMod = require('./status.js');

const LANES = ['active', 'up_next', 'backlog', 'someday'];
const DEFAULT_VISIBLE_LANES = ['active', 'up_next'];
const visibleLanesOf = board => Array.isArray(board?.visible_lanes) ? LANES.filter(l => board.visible_lanes.includes(l)) : [...DEFAULT_VISIBLE_LANES];
const fileOf = hub => path.join(hub.state.dir, 'boards.json');
const load = hub => readJson(fileOf(hub), { version: 1, projects: {} });
const boardOf = (data, key) => data.projects[key] || { groups: [], items: {} };
const validGroup = (board, id) => board.groups.some(g => g.id === id) ? id : null;
const isStub = t => Boolean(t.stub && (!Array.isArray(t.sessions) || !t.sessions.length));
const defaultLane = t => isStub(t) ? 'backlog' : 'active';
const write = (hub, data) => atomicWrite(fileOf(hub), `${JSON.stringify(data, null, 2)}\n`);

async function resolveProject(hub, machine, project) {
  if (typeof project !== 'string' || !project.trim()) throw appError(400, 'project is required');
  machine ||= 'hub';
  const registry = await hub.machines();
  if (multi.isMultiRepoKey(project)) {
    const group = await settings.getMultiRepoProject(hub, multi.multiRepoId(project));
    if (!group) throw appError(404, 'project not found');
    if (!await peers.sameMachine(hub, registry, machine, group.machine)) throw appError(400, 'project belongs to another machine');
  }
  const identityKey = await projectLead.identity(hub, registry, machine, project);
  if (!identityKey) throw appError(404, 'machine not found');
  return { identityKey, registry, machine, project: multi.isMultiRepoKey(project) ? project : normalizeProjectPath(project) };
}
function resolveGroup(board, ref) {
  if (typeof ref !== 'string') return null;
  return board.groups.find(g => g.id === ref) || board.groups.find(g => g.name.toLowerCase() === ref.trim().toLowerCase()) || null;
}
function groupName(name) {
  if (typeof name !== 'string' || /[\x00-\x1f\x7f]/.test(name) || !name.trim() || name.trim().length > 60) throw appError(400, 'invalid group name');
  name = name.trim();
  if (['none', 'ungrouped'].includes(name.toLowerCase())) throw appError(400, 'group name is reserved');
  return name;
}
function uniqueName(board, name, except) {
  if (board.groups.some(g => g.id !== except && g.name.toLowerCase() === name.toLowerCase())) throw appError(409, 'a group with that name already exists');
}
async function getLocalBoard(hub, { machine, project }) {
  const resolved = await resolveProject(hub, machine, project);
  const board = boardOf(await load(hub), resolved.identityKey);
  const allThreads = await hub.pollingThreads();
  const byId = new Map(allThreads.map(t => [t.id, t]));
  const { isUnlinkedPackageStub } = require('./threads.js');
  const items = [];
  for (const t of allThreads) {
    if (!require('./follow-up-children.js').visible({ projects: { [resolved.identityKey]: board } }, t) || t.archived || special(t) || isUnlinkedPackageStub(t, byId) || await projectLead.identity(hub, resolved.registry, t.machine, t.project) !== resolved.identityKey) continue;
    const stub = isStub(t), stored = board.items[t.id];
    const status = statusMod.resolveThreadStatus(t, await views.readStatus(t, { isRemote: await remotePlan.isRemote(hub, t) }));
    items.push({ id: t.id, title: t.title || t.slug || t.id, lane: LANES.includes(stored?.lane) ? stored.lane : defaultLane(t), group: validGroup(board, stored?.group), group_explicit: Boolean(stored?.group_explicit), is_stub: stub, package_of: t.package_of || null, saving_files: Boolean(t.saving_files), stage: stub ? 'Saved for later' : status.needs_you ? 'Needs you' : (status.label || 'Active'), needs_you: Boolean(status.needs_you), waiting_on_parent: Boolean(t.waiting_on_parent), depends_on_parent: Boolean(t.depends_on_parent), ready: Boolean(t.ready), updated_at: t.updated_at || t.created_at || '', created_at: t.created_at || '' });
  }
  items.sort((a, b) => b.updated_at.localeCompare(a.updated_at) || a.id.localeCompare(b.id));
  return { machine: resolved.machine, project: resolved.project, lanes: LANES, visible_lanes: visibleLanesOf(board), groups: board.groups, items };
}
async function getBoard(hub, input) {
  const board = await getLocalBoard(hub, input);
  return hub.linearBoard.join({ machine: board.machine, project: board.project }, board);
}
async function change(hub, key, fn) {
  return hub.state.queued(fileOf(hub), async () => {
    const data = await load(hub), board = boardOf(data, key);
    const result = fn(board);
    data.projects[key] = board;
    await write(hub, data);
    return result;
  });
}
async function setLaneVisibility(hub, { machine, project, lane, visible }) {
  const { identityKey } = await resolveProject(hub, machine, project);
  if (!LANES.includes(lane)) throw appError(400, 'invalid lane');
  if (typeof visible !== 'boolean') throw appError(400, 'visible must be a boolean');
  return change(hub, identityKey, board => {
    const next = new Set(visibleLanesOf(board));
    if (visible) next.add(lane); else next.delete(lane);
    board.visible_lanes = LANES.filter(l => next.has(l));
    return { lane, visible, visible_lanes: board.visible_lanes };
  });
}
async function threadListVisibility(hub, registry, threads) {
  const data = await load(hub), keys = new Map(), result = new Map();
  for (const t of threads) {
    if (special(t)) continue;
    const pair = JSON.stringify([t.machine, t.project]);
    if (!keys.has(pair)) {
      const deleted = multi.isMultiRepoKey(t.project) && !await settings.getMultiRepoProject(hub, multi.multiRepoId(t.project));
      keys.set(pair, { deleted, key: deleted ? null : await projectLead.identity(hub, registry, t.machine, t.project) });
    }
    const { deleted, key } = keys.get(pair), board = key ? boardOf(data, key) : null;
    const board_lane = board && LANES.includes(board.items[t.id]?.lane) ? board.items[t.id].lane : defaultLane(t);
    result.set(t.id, { board_lane, show_in_threads: deleted || visibleLanesOf(board).includes(board_lane) });
  }
  return result;
}
async function createGroup(hub, { machine, project, name }) {
  const { identityKey } = await resolveProject(hub, machine, project); name = groupName(name);
  return change(hub, identityKey, board => {
    if (board.groups.length >= 50) throw appError(422, 'at most 50 groups per project');
    uniqueName(board, name);
    let id; do { id = crypto.randomBytes(4).toString('hex'); } while (board.groups.some(g => g.id === id));
    const group = { id, name }; board.groups.push(group); return { group, groups: board.groups };
  });
}
async function renameGroup(hub, { machine, project, groupRef, name }) {
  const { identityKey } = await resolveProject(hub, machine, project); name = groupName(name);
  return change(hub, identityKey, board => {
    const group = resolveGroup(board, groupRef); if (!group) throw appError(404, 'group not found');
    uniqueName(board, name, group.id); group.name = name; return { group, groups: board.groups };
  });
}
async function deleteGroup(hub, { machine, project, groupRef }) {
  const { identityKey } = await resolveProject(hub, machine, project);
  return change(hub, identityKey, board => {
    const group = resolveGroup(board, groupRef); if (!group) throw appError(404, 'group not found');
    board.groups = board.groups.filter(g => g.id !== group.id);
    for (const proposals of Object.values(board.follow_up_reservations || {})) {
      for (const reservation of Object.values(proposals)) {
        if (reservation.group_id === group.id && reservation.state !== 'published' && reservation.state !== 'retired') {
          require('./follow-up-children.js').retireOnBoard(board, reservation);
        }
      }
    }
    for (const item of Object.values(board.items)) if (item.group === group.id) { item.group = null; delete item.group_explicit; }
    return { ok: true, deleted: group.id, groups: board.groups };
  });
}
async function checkMoves(hub, { machine, project, moves, allowedIds }) {
  const resolved = await resolveProject(hub, machine, project);
  if (!Array.isArray(moves) || !moves.length || moves.length > 100 || moves.some(m => !m || typeof m.thread !== 'string' || !m.thread.trim() || (!Object.hasOwn(m, 'lane') && !Object.hasOwn(m, 'group')) || (Object.hasOwn(m, 'lane') && !LANES.includes(m.lane)) || (Object.hasOwn(m, 'if_auto') && typeof m.if_auto !== 'boolean') || (m.if_auto === true && (!Object.hasOwn(m, 'group') || Object.hasOwn(m, 'lane') || typeof m.group !== 'string' || !m.group.trim() || ['none', 'ungrouped'].includes(m.group.trim().toLowerCase()))))) throw appError(400, 'invalid moves');
  const allThreads = await hub.pollingThreads();
  const byId = new Map(allThreads.map(t => [t.id, t]));
  const { isUnlinkedPackageStub } = require('./threads.js');
  const publication = await require('./follow-up-children.js').snapshot(hub);
  const threads = [];
  for (const m of moves) {
    if (allowedIds && !allowedIds.has(m.thread)) throw appError(403, 'that thread is in another project; ask your assistant');
    const t = await hub.threadSnapshot(m.thread); if (!t) throw appError(404, 'thread not found');
    if (!require('./follow-up-children.js').visible(publication, t)) throw appError(409, 'this follow-up is not yet available');
    if (special(t) || (t.archived && m.if_auto !== true)) throw appError(422, 'archived or special threads cannot be placed on the board');
    if (isUnlinkedPackageStub(t, byId) && m.if_auto !== true) throw appError(422, 'unlinked package stubs cannot be placed on the board');
    if (await projectLead.identity(hub, resolved.registry, t.machine, t.project) !== resolved.identityKey) throw appError(allowedIds ? 403 : 422, allowedIds ? 'that thread is in another project; ask your assistant' : 'thread does not belong to this project');
    threads.push(t);
  }
  const board = structuredClone(boardOf(await load(hub), resolved.identityKey));
  applyMoves(hub, board, moves, threads, byId);
  return { resolved, threads, byId };
}
function applyMoves(hub, board, moves, threads, byId) {
  const { isUnopenedStub, isUnlinkedPackageStub } = require('./threads.js');
  const groups = moves.map(m => {
    if (m.if_auto === true || !Object.hasOwn(m, 'group')) return undefined;
    if (m.group === null || m.group === '' || m.group === 'none') return null;
    const group = resolveGroup(board, m.group); if (!group) throw appError(404, 'group not found'); return group.id;
  });
  const updated = moves.map((m, i) => {
    const existing = board.items[m.thread];
    if (m.if_auto === true) {
      const current = validGroup(board, existing?.group), lane = LANES.includes(existing?.lane) ? existing.lane : defaultLane(threads[i]);
      if (!board.groups.length || current !== null || existing?.group_explicit === true || !isUnopenedStub(hub, threads[i]) || isUnlinkedPackageStub(threads[i], byId)) {
        return { thread_id: m.thread, lane, group: current, group_explicit: Boolean(existing?.group_explicit), skipped: true };
      }
      const group = resolveGroup(board, m.group); if (!group) throw appError(404, 'group not found');
      board.items[m.thread] = { lane, group: group.id, group_explicit: false };
      return { thread_id: m.thread, ...board.items[m.thread] };
    }
    const item = { lane: m.lane ?? (LANES.includes(existing?.lane) ? existing.lane : defaultLane(threads[i])), group: groups[i] === undefined ? validGroup(board, existing?.group) : groups[i], group_explicit: groups[i] === undefined ? Boolean(existing?.group_explicit) : true };
    board.items[m.thread] = item; return { thread_id: m.thread, ...item };
  });
  return { updated };
}
async function moveItems(hub, input) {
  const { resolved, threads, byId } = await checkMoves(hub, input);
  return change(hub, resolved.identityKey, board => applyMoves(hub, board, input.moves, threads, byId));
}
async function getThreadGroup(hub, thread) {
  let resolved;
  try { resolved = await resolveProject(hub, thread.machine, thread.project); }
  catch (error) { if (error.status === 404) return { groups: [], group: null, group_explicit: false }; throw error; }
  const board = boardOf(await load(hub), resolved.identityKey), stored = board.items[thread.id];
  return { groups: board.groups, group: validGroup(board, stored?.group), group_explicit: Boolean(stored?.group_explicit) };
}
async function placeThreadIfAuto(hub, thread, groupRef) {
  await require('./follow-up-children.js').assertPublished(hub, thread);
  if (thread.archived || special(thread)) throw appError(422, 'archived or special threads cannot be placed on the board');
  if (typeof groupRef !== 'string' || !groupRef.trim() || ['none', 'ungrouped'].includes(groupRef.trim().toLowerCase())) throw appError(400, 'invalid group');
  const { identityKey } = await resolveProject(hub, thread.machine, thread.project);
  return change(hub, identityKey, board => {
    const existing = board.items[thread.id], group = validGroup(board, existing?.group), explicit = Boolean(existing?.group_explicit);
    if (!board.groups.length) return { placed: false, reason: 'no-groups', group: null, group_explicit: explicit };
    if (group !== null || existing?.group_explicit === true) return { placed: false, reason: 'already-set', group, group_explicit: explicit };
    const resolved = resolveGroup(board, groupRef); if (!resolved) throw appError(404, 'group not found');
    board.items[thread.id] = { lane: LANES.includes(existing?.lane) ? existing.lane : defaultLane(thread), group: resolved.id, group_explicit: false };
    return { placed: true, group: resolved.id, group_name: resolved.name };
  });
}
async function setThreadBoard(hub, thread, { lane, group, group_explicit, ifAuto = false }) {
  if (lane !== undefined && !LANES.includes(lane)) throw appError(400, 'invalid lane');
  const { identityKey } = await resolveProject(hub, thread.machine, thread.project);
  return change(hub, identityKey, board => {
    const existing = board.items[thread.id], current = validGroup(board, existing?.group);
    const nextLane = lane === undefined ? (LANES.includes(existing?.lane) ? existing.lane : defaultLane(thread)) : lane;
    if (ifAuto === true && (current !== null || existing?.group_explicit === true)) {
      board.items[thread.id] = { lane: nextLane, group: current, group_explicit: Boolean(existing?.group_explicit) };
    } else if (group !== null && group !== undefined && validGroup(board, group) === null) {
      board.items[thread.id] = { lane: nextLane, group: null, group_explicit: false };
    } else {
      board.items[thread.id] = { lane: nextLane, group: group ?? null, group_explicit: Boolean(group_explicit) };
    }
  });
}
async function setThreadLane(hub, thread, lane) {
  try {
    if (!LANES.includes(lane)) throw appError(400, 'invalid lane');
    const { identityKey } = await resolveProject(hub, thread.machine, thread.project);
    await change(hub, identityKey, board => { const existing = board.items[thread.id]; board.items[thread.id] = { lane, group: validGroup(board, existing?.group), group_explicit: Boolean(existing?.group_explicit) }; });
  } catch (error) { console.error('board lane:', error.message); }
}
async function activateStub(hub, thread, { checked, restart = false }) {
  if (restart && thread.depends_on_parent && !thread.ready) throw appError(409, 'this thread is waiting on its parent');
  await setThreadLane(hub, thread, 'active');
  await hub.linearBoard.open(thread, checked);
}

module.exports = { activateStub, load, boardOf, change, LANES, DEFAULT_VISIBLE_LANES, visibleLanesOf, setLaneVisibility, threadListVisibility, resolveProject, resolveGroup, getBoard, getLocalBoard, getThreadGroup, placeThreadIfAuto, setThreadBoard, createGroup, renameGroup, deleteGroup, checkMoves, moveItems, setThreadLane };
