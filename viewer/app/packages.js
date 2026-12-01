'use strict';

const { appError } = require('./state.js');

function canConvert(thread) {
  return !thread.package && !thread.package_of && !thread.parent && !thread.cards.some(c => c.kind === 'done' || (c.kind === 'approval' && c.answered_action === 'start-building'));
}
function hasClosing(thread) {
  return thread.cards.some(c => c.kind === 'package_done' && c.at >= thread.package.finished_at);
}
// A thread is owned here when this hub has its record and that record is not handed off.
function ownedHere(thread) { return Boolean(thread) && !thread.handed_off; }
// The link a member carries in a handoff file: { id, title, item, item_title, scope }.
// Taken from the coordinator's record here when this hub has one (even handed off), otherwise
// from the member's carried `package_of_info` ({ title, item_title, scope }).
function memberLink(member, threadsById) {
  if (!member?.package_of) return null;
  const get = id => threadsById instanceof Map ? threadsById.get(id) : threadsById[id];
  const coordinator = get(member.package_of), info = member.package_of_info || {};
  const item = coordinator?.package?.items?.find(i => i.id === member.package_item);
  if (coordinator?.package) return { id: member.package_of, title: coordinator.title || coordinator.id, item: member.package_item, item_title: item?.title ?? info.item_title ?? '', scope: item?.scope ?? info.scope ?? '' };
  return { id: member.package_of, title: info.title || '', item: member.package_item, item_title: info.item_title || '', scope: info.scope || '' };
}
function itemStates(coordinator, threadsById) {
  const items = coordinator.package.items;
  const get = id => threadsById instanceof Map ? threadsById.get(id) : threadsById[id];
  const merged = item => ownedHere(item.thread && get(item.thread)) ? Boolean(get(item.thread).merge_noticed_url) : Boolean(item.thread && item.merged_url);
  return items.map(item => {
    const member = item.thread && get(item.thread), owned = ownedHere(member);
    const blocking = item.needs.findIndex(id => { const needed = items.find(i => i.id === id); return !needed || !merged(needed); });
    let state = merged(item) ? 'merged' : owned && member.archived || !owned && item.thread && item.archived === true ? 'archived' : owned ? 'open' : item.thread ? 'away' : coordinator.package.stopped_at ? 'stopped' : blocking >= 0 ? 'waiting' : 'not_started';
    const waiting_on = state === 'waiting' ? items.findIndex(i => i.id === item.needs[blocking]) + 1 : null;
    return { item_id: item.id, title: item.title, scope: item.scope, needs: item.needs, thread_id: item.thread || null, state, waiting_on, owned };
  });
}
async function notify(hub, coordinator, text) {
  const lead = [...coordinator.sessions].reverse().find(s => s.role === 'lead' && s.live) || [...coordinator.sessions].reverse().find(s => s.role === 'lead');
  if (!lead) return;
  lead.queue ||= [];
  lead.queue.push({ text: `[wc:from app] package: ${text}`, source: 'session', at: new Date().toISOString() });
  coordinator.queues ||= {}; coordinator.queues[lead.name] = lead.queue;
  await hub.save(coordinator);
  if (lead.live) await hub.deliver(coordinator, lead.name);
}
async function recompute(hub, coordinator) {
  const map = new Map((await hub.allThreads()).map(t => [t.id, t]));
  const states = itemStates(coordinator, map);
  const finished = coordinator.package.rev === coordinator.package.confirmed_rev && states.length > 0 && states.every(i => ['merged', 'archived'].includes(i.state));
  if (finished && !coordinator.package.finished_at) {
    coordinator.package.finished_at = new Date().toISOString();
    await hub.save(coordinator);
    await notify(hub, coordinator, 'every part is merged or archived');
  } else if (!finished && coordinator.package.finished_at) { coordinator.package.finished_at = null; await hub.save(coordinator); }
}
async function memberEvent(hub, id, event) {
  let parent;
  await hub.withThread(id, async () => {
    const member = await hub.thread(id);
    if (!ownedHere(member) || !member.package_of || member.package_noticed?.[event]) return;
    const coordinator = await hub.thread(member.package_of).catch(() => null);
    if (!ownedHere(coordinator)) return;
    member.package_noticed ||= {}; member.package_noticed[event] = new Date().toISOString();
    parent = { id: member.package_of, title: member.title || member.id };
    await hub.save(member);
  });
  if (!parent) return;
  await hub.withThread(parent.id, async () => {
    const coordinator = await hub.thread(parent.id);
    if (!ownedHere(coordinator)) return;
    await notify(hub, coordinator, `${parent.title} ${event}`);
    await recompute(hub, coordinator);
  });
}
async function dispatch(hub, input) {
  const threads = await hub.allThreads();
  const source = threads.find(t => t.package && t.sessions.filter(s => s.role === 'lead' && s.live).at(-1)?.name === input.calling_session);
  if (!source) throw appError(403, "only a package's coordinator may do that");
  if (['thread', 'press', 'restart', 'archive'].includes(input.action)) {
    const policy = { source, include: t => t.package_of === source.id, target: async id => { const target = threads.find(t => t.id === id); if (!ownedHere(target) && source.package.items.some(i => i.thread === id)) throw appError(403, 'that part is on another machine'); if (!target || target.package_of !== source.id) throw appError(403, 'that thread is not a member of this package'); if (!ownedHere(target)) throw appError(403, 'that part is on another machine'); } };
    return require('./project-lead-actions.js').runPolicy(hub, input, policy);
  }
  if (input.action === 'status') {
    const map = new Map(threads.map(t => [t.id, t]));
    const items = await Promise.all(itemStates(source, map).map(async i => {
      const t = map.get(i.thread_id), progress = t?.pinned?.progress;
      let stage = null;
      if (t?.slug) stage = await require('./views.js').currentStatus(hub, t);
      else if (t?.cards.some(c => c.kind === 'done' && !c.replaced)) stage = 'done';
      else if (progress && (progress.stage || 'build') === 'build') stage = 'building';
      else if (progress?.stage === 'verify') stage = progress.phase === 'clean' ? 'verified' : 'verifying';
      return { ...i, stage: stage || null, lead: t?.sessions.filter(s => s.role === 'lead').at(-1)?.name || null, sessions: t?.sessions.length || 0, archived: Boolean(t?.archived) };
    }));
    return { ...source.package, items, stubs: threads.filter(t => t.parent === source.id && t.depends_on_parent).map(t => ({ id: t.id, title: t.title, opened: Boolean(t.sessions.length) })) };
  }
  if (!['roadmap', 'open', 'stop'].includes(input.action)) throw appError(400, 'unsupported package action');
  return hub.withThread(source.id, async () => {
    const coordinator = await hub.thread(source.id), pkg = coordinator.package;
    if (input.action === 'stop') { pkg.stopped_at ||= new Date().toISOString(); await hub.save(coordinator); return { ok: true, stopped_at: pkg.stopped_at }; }
    if (input.action === 'roadmap') {
      const items = input.items;
      if (!Array.isArray(items) || !items.length) throw appError(422, 'roadmap must have at least one item');
      const seen = new Set();
      for (const item of items) {
        if (!item || Object.keys(item).some(k => !['id', 'title', 'scope', 'needs'].includes(k)) || !['id', 'title', 'scope'].every(k => typeof item[k] === 'string' && item[k].trim()) || !Array.isArray(item.needs) || item.needs.some(n => !seen.has(n)) || seen.has(item.id)) throw appError(422, 'invalid roadmap item or dependency');
        seen.add(item.id);
      }
      for (const old of pkg.items.filter(i => i.thread)) {
        const next = items.find(i => i.id === old.id);
        if (!next || next.title !== old.title || next.scope !== old.scope || JSON.stringify(next.needs) !== JSON.stringify(old.needs)) throw appError(422, 'started items cannot be removed or changed');
      }
      pkg.items = items.map(i => { const old = pkg.items.find(o => o.id === i.id); return { ...i, thread: old?.thread || null, ...(old && Object.hasOwn(old, 'merged_url') ? { merged_url: old.merged_url } : {}), ...(old && Object.hasOwn(old, 'archived') ? { archived: old.archived } : {}) }; });
      pkg.rev++; await hub.save(coordinator); await recompute(hub, coordinator); return { rev: pkg.rev };
    }
    if (pkg.stopped_at) throw appError(422, 'this package was stopped');
    if (!pkg.rev || pkg.confirmed_rev !== pkg.rev) throw appError(422, 'confirm the current roadmap first');
    const item = pkg.items.find(i => i.id === input.item);
    if (!item) throw appError(422, 'no such roadmap item');
    const map = new Map((await hub.allThreads()).map(t => [t.id, t]));
    const states = itemStates(coordinator, map);
    const blocked = item.needs.filter(id => states.find(i => i.item_id === id)?.state !== 'merged');
    if (blocked.length) throw appError(422, `waiting on: ${blocked.join(', ')}`);
    let member;
    if (item.thread) {
      member = map.get(item.thread);
      if (!ownedHere(member)) throw appError(403, 'that part is on another machine');
      if (member.id === coordinator.id || member.package_of !== coordinator.id || member.package_item !== item.id) throw appError(403, 'that thread is not a member of this package');
    }
    else {
      const states = itemStates(coordinator, map);
      const summary = `Package: ${coordinator.title || coordinator.id}\nPart: ${item.title}\n${item.scope}\nCoordinator: ${input.calling_session}\nRoadmap:\n${states.map((i, n) => `${n + 1}. ${i.title}: ${i.scope} (${i.state})`).join('\n')}\nBuilds on: ${item.needs.map(id => { const need = pkg.items.find(i => i.id === id); return `${need.title} (${need.thread})`; }).join(', ') || 'none'}${coordinator.slug ? `\nNotes: git show wc/${coordinator.id}:docs/plans/${coordinator.slug}/` : ''}`;
      const card = { title: item.title, summary, depends_on_parent: false, package_of: coordinator.id, package_item: item.id };
      member = await require('./threads.js').createStub(hub, coordinator, card);
      item.thread = member.id; await hub.save(coordinator);
    }
    await hub.withThread(member.id, async () => {
      member = await hub.thread(member.id);
      if (member.archived) throw appError(409, 'this thread is archived');
      if (member.sessions.length) throw appError(422, 'already open');
      await require('./threads.js').openStub(hub, member.id);
    });
    return { thread: member.id };
  });
}
module.exports = { notify, ownedHere, memberLink, canConvert, hasClosing, itemStates, recompute, memberEvent, dispatch };
