'use strict';

const crypto = require('node:crypto');
const { appError } = require('./state.js');
const { special } = require('./assistant.js');
const completion = require('./completion-merges.js');
const status = require('./status.js');

const privateFields = new Set(['_package_reconcile']);
const LIVE_FINISH = Symbol.for('wheelchair.packageLiveFinish');

function loadMemberCompletion() {
  try {
    return require('./package-completion.js').memberCompletion;
  } catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    return fallbackMemberCompletion;
  }
}

function canonicalSignature(snapshot) {
  if (!snapshot?.prs?.length) return null;
  const entries = snapshot.prs
    .map((p) => ({ repo: p.repo || '', pr_url: p.pr_url || '', head: p.head || '' }))
    .sort((a, b) => a.repo.localeCompare(b.repo) || a.pr_url.localeCompare(b.pr_url) || a.head.localeCompare(b.head));
  return crypto.createHash('sha256').update(JSON.stringify(entries)).digest('hex');
}

function fallbackMemberCompletion(thread) {
  const boundary = status.doneBoundary(thread);
  const canonical = completion.canonical(thread);
  const mergedRaw = completion.isMerged(thread, canonical);
  const activeProg = status.activeProgress(thread, boundary);
  const newerPv = (thread.cards || []).filter((c) => (
    c.kind === 'post_verify' && !c.retracted_at && (!boundary || (Date.parse(c.created_at || c.at) || 0) > boundary.at)
  ));
  const runningPv = newerPv.some((c) => c.state === 'running' && !c.answered);
  const settledPv = newerPv.some((c) => c.state !== 'running' || c.answered);
  const reopened = Boolean(activeProg || newerPv.length > 0);
  const merged = Boolean(mergedRaw && !reopened);
  const stage = runningPv ? 'verifying'
    : activeProg ? (status.progressStage(activeProg)?.key || null)
      : settledPv ? 'awaiting_done'
        : merged ? 'merged'
          : boundary ? 'done'
            : null;
  return { merged, reopened, stage, signature: canonicalSignature(canonical) };
}

function memberCompletion(thread) {
  return loadMemberCompletion()(thread);
}

function canConvert(thread) {
  return !thread.package && !thread.package_of && !thread.parent && !thread.cards.some(c => c.kind === 'done' || (c.kind === 'approval' && c.answered_action === 'start-building'));
}

function hasClosing(thread) {
  const finishedAt = thread?.package?.finished_at;
  if (!finishedAt) return false;
  return (thread.cards || []).some((c) => {
    if (c.kind !== 'package_done' || c.retracted_at || c.replaced) return false;
    if (c.finished_at) return c.finished_at === finishedAt;
    if (thread._package_reconcile?.require_closing_finished_at) return false;
    return c.at >= finishedAt;
  });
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
  const merged = item => ownedHere(item.thread && get(item.thread))
    ? Boolean(memberCompletion(get(item.thread)).merged)
    : Boolean(item.thread && item.merged_url);
  return items.map(item => {
    const member = item.thread && get(item.thread), owned = ownedHere(member);
    const blocking = item.needs.findIndex(id => { const needed = items.find(i => i.id === id); return !needed || !merged(needed); });
    let state = merged(item) ? 'merged' : owned && member.archived || !owned && item.thread && item.archived === true ? 'archived' : owned ? 'open' : item.thread ? 'away' : coordinator.package.stopped_at ? 'stopped' : blocking >= 0 ? 'waiting' : 'not_started';
    const waiting_on = state === 'waiting' ? items.findIndex(i => i.id === item.needs[blocking]) + 1 : null;
    const stage = owned ? (memberStage(member, member._planStatus ?? member.last_status ?? null).key || null) : null;
    return { item_id: item.id, title: item.title, scope: item.scope, needs: item.needs, thread_id: item.thread || null, state, stage, waiting_on, owned };
  });
}

function memberStage(thread, planStatus) {
  const resolved = status.resolveThreadStatus(thread, planStatus);
  if (!ownedHere(thread)) return { key: resolved.key, label: resolved.label };
  const comp = memberCompletion(thread);
  if (comp.stage === 'awaiting_done') return { key: 'awaiting_done', label: 'Awaiting Done' };
  if (comp.reopened) {
    const labels = { building: 'Building', verifying: 'Verifying', verified: 'Verified' };
    if (comp.stage && labels[comp.stage]) return { key: comp.stage, label: labels[comp.stage] };
    if (resolved.key === 'merged') return { key: 'building', label: 'Building' };
  }
  if (comp.merged) return { key: 'merged', label: 'Merged' };
  return { key: resolved.key, label: resolved.label };
}

function pkgWriteSnapshot(pkg) {
  if (!pkg) return null;
  return JSON.stringify({
    rev: pkg.rev,
    confirmed_rev: pkg.confirmed_rev,
    stopped_at: pkg.stopped_at || null,
    items: (pkg.items || []).map(i => ({
      id: i.id, thread: i.thread || null, needs: i.needs || [],
      merged_url: i.merged_url || null, archived: i.archived === true,
    })),
  });
}

function prepareThreadWrite(previous, thread) {
  if (!thread) return;
  if (thread.package_of || previous?.package_of) {
    const prevOwned = ownedHere(previous);
    const nextOwned = ownedHere(thread);
    const prevArch = Boolean(previous?.archived);
    const nextArch = Boolean(thread.archived);
    const prevPkg = previous?.package_of || null;
    const nextPkg = thread.package_of || null;
    const prevItem = previous?.package_item || null;
    const nextItem = thread.package_item || null;
    const prevComp = previous ? memberCompletion(previous) : { merged: false, reopened: false, stage: null, signature: null };
    const nextComp = memberCompletion(thread);
    const nextCanonical = completion.canonical(thread);
    const nextConflict = Boolean(nextCanonical && completion.evidence(thread, nextCanonical)?.conflict);
    const relevantChanged = !previous
      || prevOwned !== nextOwned
      || prevArch !== nextArch
      || prevPkg !== nextPkg
      || prevItem !== nextItem
      || prevComp.merged !== nextComp.merged
      || prevComp.reopened !== nextComp.reopened
      || prevComp.signature !== nextComp.signature
      || nextConflict;
    if (!relevantChanged) return;
    const rec = { ...(thread._package_reconcile || {}) };
    rec.coordinator = nextPkg || prevPkg;
    rec.pending = true;
    rec.seq = (rec.seq || 0) + 1;
    const signatureChanged = prevComp.signature !== nextComp.signature;
    const transitionedOut = prevComp.merged && !nextComp.merged && (nextComp.reopened || nextConflict || signatureChanged);
    const supersededMerged = prevComp.merged && nextComp.merged && signatureChanged;
    const newlyReopened = !prevComp.reopened && nextComp.reopened;
    const ownershipOrArchiveLost = (prevOwned && !nextOwned) || (prevArch && !nextArch) || (prevPkg && prevPkg !== nextPkg);
    if (transitionedOut || supersededMerged || newlyReopened || ownershipOrArchiveLost) {
      rec.invalidation_id = crypto.randomUUID();
    }
    thread._package_reconcile = rec;
    return;
  }
  if (thread.package && pkgWriteSnapshot(previous?.package) !== pkgWriteSnapshot(thread.package)) {
    const rec = { ...(thread._package_reconcile || {}) };
    rec.pending = true;
    rec.seq = (rec.seq || 0) + 1;
    thread._package_reconcile = rec;
  }
}

function effectiveFinishedAt(coordinator, threadsById) {
  if (!coordinator?.package?.finished_at) return null;
  const consumed = coordinator._package_reconcile?.consumed || {};
  for (const item of coordinator.package.items || []) {
    const member = item.thread && (threadsById instanceof Map ? threadsById.get(item.thread) : threadsById[item.thread]);
    if (!ownedHere(member)) continue;
    const inv = member._package_reconcile?.invalidation_id;
    if (inv && inv !== consumed[member.id]) return null;
  }
  const states = itemStates(coordinator, threadsById);
  const finished = coordinator.package.rev === coordinator.package.confirmed_rev
    && states.length > 0
    && states.every(i => ['merged', 'archived'].includes(i.state));
  return finished ? coordinator.package.finished_at : null;
}

async function assertClosing(hub, thread, finishedAt) {
  if (!thread?.package) throw appError(422, 'only a package coordinator can post package_done');
  if (!finishedAt || typeof finishedAt !== 'string') {
    throw appError(422, 'package_done requires finished_at from package status; refresh your coordinator instructions and package status');
  }
  const map = new Map((await hub.allThreads()).map(t => [t.id, t]));
  const current = effectiveFinishedAt(thread, map);
  if (!current || current !== finishedAt) {
    throw appError(409, 'package finish state changed; refresh package status before posting package_done');
  }
}

function sameSignatures(a = {}, b = {}) {
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k, idx) => k === keysB[idx] && a[k] === b[k]);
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
  if (!ownedHere(coordinator) || !coordinator.package || coordinator.archived || special(coordinator)) return;
  let processedMembers = [];
  let deliverLead = null;
  await hub.save(coordinator, {
    shouldCommit: async () => {
      const all = await hub.allThreads();
      const map = new Map(all.map(t => [t.id, t]));
      const linkedIds = new Set((coordinator.package.items || []).map(i => i.thread).filter(Boolean));
      processedMembers = [];
      const prevRec = coordinator._package_reconcile || {};
      const prevFinishedAt = coordinator.package.finished_at || null;
      const processedCoordinatorSeq = prevRec.seq || 0;
      const consumed = { ...(prevRec.consumed || {}) };
      const invalidatedMembers = new Set();
      let anyInvalidation = false;
      let anyPending = Boolean(prevRec.pending);

      for (const t of all) {
        if (t.package_of !== coordinator.id || !t._package_reconcile) continue;
        if (t._package_reconcile.pending) {
          anyPending = true;
          processedMembers.push({ id: t.id, seq: t._package_reconcile.seq });
        }
        if (linkedIds.has(t.id) && t._package_reconcile.invalidation_id && t._package_reconcile.invalidation_id !== consumed[t.id]) {
          consumed[t.id] = t._package_reconcile.invalidation_id;
          invalidatedMembers.add(t.id);
          anyInvalidation = true;
        }
      }

      const states = itemStates(coordinator, map);
      const confirmed = coordinator.package.rev === coordinator.package.confirmed_rev;
      const finished = confirmed && states.length > 0 && states.every(i => ['merged', 'archived'].includes(i.state));
      let changed = anyPending || anyInvalidation;
      let retained = prevRec.retained_finish ? { ...prevRec.retained_finish } : null;
      let lastFinishedAt = prevRec.last_finished_at || retained?.finished_at || prevFinishedAt || null;
      let requireClosingFinishedAt = Boolean(prevRec.require_closing_finished_at);
      let restoredFinishAt = null;
      let finishQueueText = null;
      delete coordinator[LIVE_FINISH];

      if (anyInvalidation) {
        if (coordinator.package.finished_at || retained) requireClosingFinishedAt = true;
        coordinator.package.finished_at = null;
        retained = null;
        changed = true;
      }

      if (finished) {
        const signatures = {};
        for (const item of coordinator.package.items || []) {
          const m = item.thread && map.get(item.thread);
          if (ownedHere(m)) {
            const comp = memberCompletion(m);
            if (comp.signature) signatures[m.id] = comp.signature;
          }
        }
        if (!coordinator.package.finished_at) {
          if (!anyInvalidation && retained && retained.rev === coordinator.package.confirmed_rev && sameSignatures(retained.signatures, signatures)) {
            coordinator.package.finished_at = retained.finished_at;
            restoredFinishAt = retained.finished_at;
          } else {
            let nowMs = hub.now ? hub.now() : Date.now();
            if (lastFinishedAt) {
              const prevMs = Date.parse(lastFinishedAt);
              if (Number.isFinite(prevMs) && nowMs <= prevMs) nowMs = prevMs + 1;
            }
            const nowIso = new Date(nowMs).toISOString();
            coordinator.package.finished_at = nowIso;
            coordinator[LIVE_FINISH] = nowIso;
            lastFinishedAt = nowIso;
            retained = { finished_at: nowIso, rev: coordinator.package.confirmed_rev, signatures };
            finishQueueText = 'every part is merged or archived';
          }
          changed = true;
        } else if (!retained) {
          retained = { finished_at: coordinator.package.finished_at, rev: coordinator.package.confirmed_rev, signatures };
          lastFinishedAt = coordinator.package.finished_at;
          changed = true;
        }
      } else {
        if (coordinator.package.finished_at) {
          coordinator.package.finished_at = null;
          changed = true;
        }
        const canRetain = !anyInvalidation && retained && confirmed && retained.rev === coordinator.package.confirmed_rev
          && states.every((s) => {
            if (['merged', 'archived'].includes(s.state)) return true;
            const m = s.thread_id && map.get(s.thread_id);
            if (!ownedHere(m)) return false;
            const comp = memberCompletion(m);
            const canonical = completion.canonical(m);
            const conflict = Boolean(canonical && completion.evidence(m, canonical)?.conflict);
            return !comp.reopened && !conflict && Boolean(comp.signature) && comp.signature === retained.signatures?.[m.id];
          });
        if (!canRetain && retained) {
          retained = null;
          requireClosingFinishedAt = true;
          changed = true;
        }
      }

      const prevEligible = Array.isArray(prevRec.eligible_items) ? prevRec.eligible_items : null;
      const currentEligible = confirmed && !coordinator.package.stopped_at
        ? states.filter(s => s.state === 'not_started').map(s => s.item_id)
        : [];
      const newlyEligible = [];
      if (confirmed && !coordinator.package.stopped_at) {
        const prevSet = prevEligible ? new Set(prevEligible) : null;
        for (const s of states) {
          if (s.state !== 'not_started') continue;
          const depInvalidated = s.needs.some((depId) => {
            const depItem = coordinator.package.items.find(i => i.id === depId);
            return depItem?.thread && invalidatedMembers.has(depItem.thread);
          });
          if ((prevSet && !prevSet.has(s.item_id)) || depInvalidated) newlyEligible.push(s);
        }
      }
      if (!prevEligible || JSON.stringify(prevEligible) !== JSON.stringify(currentEligible)) changed = true;
      const eligibleText = newlyEligible.length ? `${newlyEligible.map(i => i.title).join(', ')} ready to open` : null;
      if (eligibleText) changed = true;
      if (!changed) return false;

      coordinator._package_reconcile = {
        pending: false,
        seq: processedCoordinatorSeq,
        consumed,
        retained_finish: retained,
        ...(lastFinishedAt ? { last_finished_at: lastFinishedAt } : {}),
        eligible_items: currentEligible,
        ...(requireClosingFinishedAt ? { require_closing_finished_at: true } : {}),
        ...(restoredFinishAt ? { restored_finish_at: restoredFinishAt } : {}),
      };

      const messages = [finishQueueText, eligibleText].filter(Boolean);
      if (messages.length) {
        const lead = [...(coordinator.sessions || [])].reverse().find(s => s.role === 'lead' && s.live)
          || [...(coordinator.sessions || [])].reverse().find(s => s.role === 'lead');
        if (lead) {
          lead.queue ||= [];
          const at = new Date().toISOString();
          for (const text of messages) lead.queue.push({ text: `[wc:from app] package: ${text}`, source: 'session', at });
          coordinator.queues ||= {};
          coordinator.queues[lead.name] = lead.queue;
          if (lead.live) deliverLead = lead.name;
        }
      }
      return true;
    },
  });
  if (deliverLead) await hub.deliver(coordinator, deliverLead).catch(() => {});
  for (const { id, seq } of processedMembers) {
    await hub.withThread(id, () => hub.updateThread(id, (member) => {
      if (member._package_reconcile?.seq === seq) {
        member._package_reconcile.pending = false;
        delete member._package_reconcile.invalidation_id;
      }
    })).catch(() => {});
  }
}

async function reconcileCoordinator(hub, coordinatorId) {
  if (hub.closed) return;
  await hub.withThread(coordinatorId, async () => {
    if (hub.closed) return;
    const coordinator = await hub.thread(coordinatorId).catch(() => null);
    if (!ownedHere(coordinator) || !coordinator.package || coordinator.archived || special(coordinator)) return;
    await recompute(hub, coordinator);
  });
}

async function reconcileAll(hub, { startup = false } = {}) {
  if (hub.closed) return;
  const all = await hub.allThreads();
  const coordinators = new Set();
  for (const t of all) {
    if (t.package && ownedHere(t) && !t.archived && !special(t)) {
      if (startup || t._package_reconcile?.pending || t.package.finished_at) coordinators.add(t.id);
    }
    if (t.package_of && t._package_reconcile?.pending) coordinators.add(t.package_of);
  }
  for (const id of coordinators) {
    if (hub.closed) return;
    await reconcileCoordinator(hub, id);
  }
}

function scheduleReconcile(hub, coordinatorId) {
  if (hub.closed) return;
  hub.reconcileScheduled ||= new Set();
  if (hub.reconcileScheduled.has(coordinatorId)) return;
  hub.reconcileScheduled.add(coordinatorId);
  const timer = setImmediate(() => {
    hub.reconcileTimers?.delete(timer);
    hub.reconcileScheduled.delete(coordinatorId);
    if (hub.closed) return;
    const promise = reconcileCoordinator(hub, coordinatorId).catch(() => {}).finally(() => {
      hub.reconcilePromises?.delete(promise);
    });
    hub.reconcilePromises?.add(promise);
  });
  hub.reconcileTimers?.add(timer);
}

function afterThreadWrite(hub, thread) {
  if (hub.closed) return;
  const rec = thread?._package_reconcile;
  if (!rec?.pending) return;
  const coordinatorId = thread.package ? thread.id : rec.coordinator;
  if (coordinatorId) scheduleReconcile(hub, coordinatorId);
}

async function memberEvent(hub, id, event, { force = false } = {}) {
  let parent;
  await hub.withThread(id, async () => {
    const member = await hub.thread(id);
    if (!ownedHere(member) || !member.package_of || (member.package_noticed?.[event] && !(event === 'merged' && force))) return;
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
    const policy = { source, include: t => t.package_of === source.id && ownedHere(t), target: async id => { const target = threads.find(t => t.id === id); if (!ownedHere(target) && source.package.items.some(i => i.thread === id)) throw appError(403, 'that part is on another machine'); if (!target || target.package_of !== source.id) throw appError(403, 'that thread is not a member of this package'); if (!ownedHere(target)) throw appError(403, 'that part is on another machine'); } };
    return require('./project-lead-actions.js').runPolicy(hub, input, policy);
  }
  if (input.action === 'status') {
    const map = new Map(threads.map(t => [t.id, t]));
    const items = await Promise.all(itemStates(source, map).map(async i => {
      const t = map.get(i.thread_id);
      const planStatus = t?.slug ? await require('./views.js').currentStatus(hub, t) : null;
      const stage = t ? memberStage(t, planStatus).key : null;
      return { ...i, stage: stage || null, lead: t?.sessions.filter(s => s.role === 'lead').at(-1)?.name || null, sessions: t?.sessions.length || 0, archived: Boolean(t?.archived) };
    }));
    const finished_at = effectiveFinishedAt(source, map);
    return { ...source.package, finished_at, items, stubs: threads.filter(t => t.parent === source.id && t.depends_on_parent).map(t => ({ id: t.id, title: t.title, opened: Boolean(t.sessions.length) })) };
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
    if (coordinator.archived) throw appError(409, 'this thread is archived');
    if (pkg.stopped_at) throw appError(422, 'this package was stopped');
    const item = pkg.items.find(i => i.id === input.item);
    if (!item) throw appError(422, 'no such roadmap item');
    let member;
    if (item.thread) {
      member = await hub.thread(item.thread).catch(() => null);
      if (!ownedHere(member)) throw appError(403, 'that part is on another machine');
      if (member.id === coordinator.id || member.package_of !== coordinator.id || member.package_item !== item.id) throw appError(403, 'that thread is not a member of this package');
    } else {
      if (!pkg.rev || pkg.confirmed_rev !== pkg.rev) throw appError(422, 'confirm the current roadmap first');
      const map = new Map((await hub.allThreads()).map(t => [t.id, t]));
      const states = itemStates(coordinator, map);
      const blocked = item.needs.filter(id => states.find(i => i.item_id === id)?.state !== 'merged');
      if (blocked.length) throw appError(422, `waiting on: ${blocked.join(', ')}`);
      const summary = `Package: ${coordinator.title || coordinator.id}\nPart: ${item.title}\n${item.scope}\nCoordinator: ${input.calling_session}\nRoadmap:\n${states.map((i, n) => `${n + 1}. ${i.title}: ${i.scope} (${i.state})`).join('\n')}\nBuilds on: ${item.needs.map(id => { const need = pkg.items.find(i => i.id === id); return `${need.title} (${need.thread})`; }).join(', ') || 'none'}${coordinator.slug ? `\nNotes: git show wc/${coordinator.id}:docs/plans/${coordinator.slug}/` : ''}`;
      const card = { title: item.title, summary, depends_on_parent: false, package_of: coordinator.id, package_item: item.id };
      member = await require('./threads.js').createStub(hub, coordinator, card);
      await hub.save(coordinator, {
        shouldCommit: async () => {
          if (coordinator.archived) throw appError(409, 'this thread is archived');
          if (coordinator.package.stopped_at) throw appError(422, 'this package was stopped');
          if (!coordinator.package.rev || coordinator.package.confirmed_rev !== coordinator.package.rev) throw appError(422, 'confirm the current roadmap first');
          const freshMap = new Map((await hub.allThreads()).map(t => [t.id, t]));
          const freshStates = itemStates(coordinator, freshMap);
          const freshBlocked = item.needs.filter(id => freshStates.find(i => i.item_id === id)?.state !== 'merged');
          if (freshBlocked.length) throw appError(422, `waiting on: ${freshBlocked.join(', ')}`);
          item.thread = member.id;
          return true;
        },
      });
    }
    await hub.withThread(member.id, async () => {
      member = await hub.thread(member.id);
      if (member.archived) throw appError(409, 'this thread is archived');
      if (member.sessions.length) throw appError(422, 'already open');
      await require('./threads.js').openStub(hub, member.id, { _lane: 'up_next' });
    });
    return { thread: member.id };
  });
}

module.exports = {
  privateFields,
  notify,
  ownedHere,
  memberLink,
  canConvert,
  hasClosing,
  assertClosing,
  effectiveFinishedAt,
  itemStates,
  memberStage,
  prepareThreadWrite,
  afterThreadWrite,
  recompute,
  reconcileCoordinator,
  reconcileAll,
  memberEvent,
  dispatch,
};
