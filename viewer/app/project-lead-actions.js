'use strict';

const { performance } = require('node:perf_hooks');
const { appError } = require('./state.js');
const projectLead = require('./project-lead.js');
const { special } = require('./assistant.js');

// A URL prefix is not a match when the next character continues the URL.
function containsTrimmedUrl(text, url) {
  let index = text.indexOf(url);
  while (index !== -1) {
    const rest = text.slice(index + url.length);
    if (!/^(?:[a-z0-9\/_?#=&%\-]|\.[a-z0-9])/i.test(rest)) return true;
    index = text.indexOf(url, index + 1);
  }
  return false;
}

async function dispatch(hub, input) {
  const threads = await hub.allThreads();
  const source = threads.find((thread) => thread.project_lead &&
    thread.sessions.filter((s) => s.role === 'lead' && s.live).at(-1)?.name === input.calling_session);
  if (source && await projectLead.deleted(hub, source.project)) throw appError(422, 'this multi-repo project was deleted');
  if (!await projectLead.isOn(hub)) throw appError(403, 'project leads are off');
  if (!source) throw appError(403, 'only a project lead may do that');
  const registry = await hub.machines();
  const key = await projectLead.identity(hub, registry, source.machine, source.project);
  const allowed = new Set();
  for (const thread of threads) {
    if (!special(thread) && key && await projectLead.identity(hub, registry, thread.machine, thread.project) === key) allowed.add(thread.id);
  }
  const outside = threads.filter((thread) => !allowed.has(thread.id));
  const forbidden = new Set(outside.flatMap((thread) => [thread.id, thread.project, ...thread.sessions.map((s) => s.name)].filter(Boolean)));
  const outsideUrls = new Set(outside.flatMap((thread) => [thread.pr_url,
    typeof thread.target_pr === 'string' && /^https?:\/\//i.test(thread.target_pr) ? thread.target_pr : thread.target_pr?.url,
    ...(require('./multi-repo.js').isMultiRepoThread(thread) ? (thread.cards || []).filter(c => c.kind === 'done').flatMap(c => (c.prs || []).map(p => p.pr_url)) : [require('./handoff.js').donePr(thread)])].filter((url) => typeof url === 'string' && url)));
  // Cross-thread queues and cards can contain the other lead's message without its id.
  for (const thread of threads.filter((t) => allowed.has(t.id))) {
    for (const entry of thread.peer_log || []) if (!allowed.has(entry.thread)) {
      for (const value of [entry.text, entry.session]) if (value) forbidden.add(value);
    }
  }
  for (const value of forbidden) {
    if (value === source.project || source.project.includes(value)) forbidden.delete(value);
  }
  const forbiddenList = [...forbidden].filter((part) => typeof part === 'string' && part.length >= 8);
  const outsideUrlList = [...outsideUrls].map((url) => url.replace(/\/$/, ''));
  const containsOutside = (value) => {
    if (typeof value !== 'string') return false;
    const trimmed = outsideUrlList.length > 0 ? value.replace(/\/$/, '') : value;
    return forbiddenList.some((part) => value.includes(part)) || (outsideUrlList.length > 0 && outsideUrlList.some((url) => containsTrimmedUrl(trimmed, url)));
  };
  let sliceStart = performance.now();
  async function clean(value, field) {
    if (typeof value === 'string') return containsOutside(value) ? undefined : value;
    if (Array.isArray(value)) {
      const result = [];
      for (const item of value) {
        if (performance.now() - sliceStart >= 10) { await new Promise((resolve) => setImmediate(resolve)); sliceStart = performance.now(); }
        if (field === 'cards' && (item.replaced || item.answered || item.retracted_at)) continue;
        const filtered = await clean(item, field);
        if (filtered !== undefined) result.push(filtered);
      }
      return result;
    }
    if (!value || typeof value !== 'object') return value;
    if (['reach', 'permit'].includes(value.kind)) return { id: value.id, kind: value.kind, text: value.kind === 'reach' ? "a request to talk to another project's lead" : "a request to push to someone else's pull request" };
    if ((value.thread && containsOutside(value.thread)) || (value.thread_id && containsOutside(value.thread_id)) || (value.to && containsOutside(value.to)) || (value.text && containsOutside(value.text))) return undefined;
    const result = {};
    for (const [name, item] of Object.entries(value)) {
      if (performance.now() - sliceStart >= 10) { await new Promise((resolve) => setImmediate(resolve)); sliceStart = performance.now(); }
      if (containsOutside(name)) continue;
      const filtered = await clean(item, name);
      if (filtered !== undefined) result[name] = filtered;
    }
    return result;
  }
  const policy = {
    source,
    attribution: 'project-lead',
    include: (thread) => allowed.has(thread.id),
    target: async (id) => {
      if (!allowed.has(id)) throw appError(403, 'that thread is in another project; ask your assistant');
    },
    clean,
    cleanChat: (items) => clean(items),
    waitingText: (n) => n.kind === 'reach' ? "a request to talk to another project's lead" : n.kind === 'permit' ? "a request to push to someone else's pull request" : null,
    start: { project: source.project, machine: source.machine },

  };
  if (!['threads', 'thread', 'start', 'message', 'press', 'restart', 'archive', 'refresh', 'board', 'board-group', 'board-move', 'save-idea'].includes(input.action)) throw appError(400, 'unsupported project lead action');
  if (['board', 'board-group', 'board-move', 'save-idea'].includes(input.action)) {
    const boards = require('./boards.js');
    const scope = { machine: source.machine, project: source.project };
    const cleanGroups = async groups => Promise.all(groups.map(async g => ({ id: g.id, name: (await clean(g.name)) ?? '[redacted]' })));
    const cleanItems = async items => Promise.all(items.map(async item => ({ ...await clean(item), title: (await clean(item.title)) ?? '[redacted]', package_of: item.package_of && allowed.has(item.package_of) ? item.package_of : null })));
    if (input.action === 'board') {
      const result = await boards.getBoard(hub, scope);
      return { ok: true, ...result, groups: await cleanGroups(result.groups), items: await cleanItems(result.items) };
    }
    if (input.action === 'board-group') {
      const methods = { create: boards.createGroup, rename: boards.renameGroup, delete: boards.deleteGroup };
      if (!Object.hasOwn(methods, input.op)) throw appError(400, 'invalid group operation');
      const result = await methods[input.op](hub, { ...scope, groupRef: input.group, name: input.name });
      return { ok: true, ...result, groups: await cleanGroups(result.groups), ...(result.group ? { group: (await cleanGroups([result.group]))[0] } : {}) };
    }
    if (input.action === 'board-move') {
      const { updated } = await boards.moveItems(hub, { ...scope, moves: input.moves, allowedIds: allowed });
      return { ok: true, updated };
    }
    if (typeof input.message !== 'string' || !input.message.trim()) throw appError(400, 'message is required');
    const lane = input.lane === undefined ? 'backlog' : input.lane;
    if (!boards.LANES.includes(lane)) throw appError(400, 'invalid lane');
    let group = null;
    if (input.group != null && input.group !== '' && input.group !== 'none') {
      group = boards.resolveGroup(await boards.getBoard(hub, scope), input.group)?.id;
      if (!group) throw appError(404, 'group not found');
    }
    const thread = await hub.createThread({ ...scope, stub: true, _skip_auto_group: true, message: input.message.trim(), ...(input.title ? { title: input.title } : {}) });
    const url = `/wheelchair/app/thread?id=${thread.id}`;
    try { await boards.moveItems(hub, { ...scope, moves: [{ thread: thread.id, lane, ...(input.group !== undefined ? { group } : {}) }] }); }
    catch (err) { return { ok: false, error: err.message, thread: thread.id, url }; }
    return { ok: true, thread: thread.id, url, lane, group };
  }
  if (input.action === 'refresh') {
    try {
      const multi = require('./multi-repo.js');
      const group = multi.isMultiRepoKey(source.project) ? await require('./settings.js').getMultiRepoProject(hub, multi.multiRepoId(source.project)) : null;
      if (multi.isMultiRepoKey(source.project) && !group) throw appError(422, 'this multi-repo project was deleted');
      const primary = group ? group.repos.find(repo => repo.alias === group.primary) : null;
      const result = await hub.call(source.machine, '/v1/project-lead/refresh', 'POST', { thread_id: source.id, project_dir: primary?.path || source.project, ...(group ? { multi_repo: group } : {}) }, 100000);
      return { ok: true, ...(result.commits ? { commits: result.commits } : { commit: result.commit }) };
    } catch (error) { if (error.status === 422 && require('./multi-repo.js').isMultiRepoKey(source.project)) throw error; return { ok: false, error: error.message }; }
  }
  return runPolicy(hub, input, policy);
}
async function runPolicy(hub, input, policy) {
  policy.press = async (request) => {
    const target = await hub.thread(request.thread);
    if (['sudo', 'command', 'reach', 'permit'].includes(target.cards.find(card => card.id === request.card)?.kind)) throw appError(403, 'that needs you');
  };
  return require('./assistant-actions.js').run(hub, input, policy);
}
module.exports = { dispatch, runPolicy };
