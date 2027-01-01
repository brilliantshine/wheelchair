'use strict';
const { savedBranch } = require('./branch-name.js');

const crypto = require('node:crypto');
const { appError } = require('./state.js');
const { special } = require('./assistant.js');
const completion = require('./completion-merges.js');
const status = require('./status.js');

const privateFields = new Set(['_package_reconcile', '_handoff_exports', '_handoff_export_revision', '_handed_off_export']);
const LIVE_FINISH = Symbol.for('wheelchair.packageLiveFinish');

const { memberCompletion, completionSignature, isSameHeadMatch } = require('./package-completion.js');

// A thread that finished a round, or was ever built in, stays an ordinary thread.
function canConvert(thread) {
  return !thread.package && !thread.package_of && !thread.parent && !thread.round && !(thread.cards || []).some(c => c.kind === 'done' || (c.kind === 'approval' && c.answered_action === 'start-building'));
}

function closingCard(thread) {
  const finishedAt = thread?.package?.finished_at;
  if (!finishedAt) return null;
  return (thread.cards || []).find((c) => {
    if (c.kind !== 'package_done' || c.retracted_at || c.replaced) return false;
    if (c.finished_at) return c.finished_at === finishedAt;
    if (thread._package_reconcile?.require_closing_finished_at) return false;
    return c.at >= finishedAt;
  }) || null;
}

function hasClosing(thread) { return Boolean(closingCard(thread)); }

// A thread is owned here when this hub has its record and that record is not handed off.
function ownedHere(thread) { return Boolean(thread) && !thread.handed_off; }
// An archived member counts as Archived for its package only once no export, import or undo can still move its ownership.
function archivedOutcome(thread) { return Boolean(thread?.archived) && !require('./handoff.js').ownershipUnresolved(thread); }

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
  const unresolved = require('./handoff.js').ownershipUnresolved;
  const merged = item => {
    const member = item.thread && get(item.thread);
    if (unresolved(member)) return false;
    return ownedHere(member) ? Boolean(memberCompletion(member).merged) : Boolean(item.thread && item.merged_url);
  };
  return items.map(item => {
    const member = item.thread && get(item.thread), owned = ownedHere(member);
    const needs = item.needs || [];
    const blocking = needs.findIndex(id => { const needed = items.find(i => i.id === id); return !needed || !merged(needed); });
    // A member whose export, import or undo could still move ownership stays open, even when old state says it is archived or away.
    const pending = unresolved(member);
    const state = pending ? 'open' : merged(item) ? 'merged' : owned && archivedOutcome(member) || !owned && item.thread && item.archived === true ? 'archived' : owned ? 'open' : item.thread ? 'away' : coordinator.package.stopped_at ? 'stopped' : blocking >= 0 ? 'waiting' : 'not_started';
    const waiting_on = state === 'waiting' ? items.findIndex(i => i.id === needs[blocking]) + 1 : null;
    const stage = owned ? (memberStage(member, member._planStatus ?? member.last_status ?? null).key || null) : null;
    return { item_id: item.id, title: item.title, scope: item.scope, needs: item.needs, thread_id: item.thread || null, state, stage, waiting_on, owned };
  });
}

async function archivePartWarnings(hub, thread) {
  const counts = { running: 0, open: 0, stoppedUnsettled: 0 };
  if (thread.archived || !thread.package?.items?.length) return counts;
  const ids = [...new Set(thread.package.items.map(item => item.thread).filter(Boolean))];
  const entries = await Promise.all(ids.map(async id => [id, await hub.threadSnapshot(id).catch(() => null)]));
  const members = new Map(entries);
  for (const item of itemStates(thread, members)) {
    if (item.state !== 'open') continue;
    const member = members.get(item.thread_id);
    const operation = require('./archive-confirmed.js').operationOf(member);
    if (operation?.stopped && require('./handoff.js').ownershipUnresolved(member)) counts.stoppedUnsettled += 1;
    else if (item.owned) {
      if ((member.sessions || []).some(session => session.live)) counts.running += 1;
      else counts.open += 1;
    }
  }
  return counts;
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

function conflictingMerge(thread) {
  if (!thread) return false;
  const snapshot = completion.canonical(thread);
  const evidence = completion.evidence(thread, snapshot);
  return Boolean(completion.sameSnapshot(evidence?.snapshot, snapshot) && (evidence.conflict || evidence.anyMismatch));
}

function prepareThreadWrite(previous, thread) {
  if (!thread) return;
  if (thread.package_of || previous?.package_of) {
    const prevOwned = ownedHere(previous);
    const nextOwned = ownedHere(thread);
    const prevArch = Boolean(previous?.archived);
    const nextArch = Boolean(thread.archived);
    const handoffs = require('./handoff.js');
    const settlementChanged = handoffs.ownershipUnresolved(previous) !== handoffs.ownershipUnresolved(thread);
    const prevPkg = previous?.package_of || null;
    const nextPkg = thread.package_of || null;
    const prevItem = previous?.package_item || null;
    const nextItem = thread.package_item || null;
    const prevComp = previous ? memberCompletion(previous) : { merged: false, reopened: false, stage: null, signature: null };
    const nextComp = memberCompletion(thread);
    const prevConflict = conflictingMerge(previous);
    const nextConflict = conflictingMerge(thread);
    const relevantChanged = !previous
      || prevOwned !== nextOwned
      || prevArch !== nextArch
      || settlementChanged
      || prevPkg !== nextPkg
      || prevItem !== nextItem
      || prevComp.merged !== nextComp.merged
      || prevComp.reopened !== nextComp.reopened
      || prevComp.signature !== nextComp.signature
      || prevConflict !== nextConflict;
    if (!relevantChanged) return;
    const rec = { ...(thread._package_reconcile || {}) };
    rec.coordinator = nextPkg || prevPkg;
    rec.pending = true;
    rec.seq = (rec.seq || 0) + 1;
    const signatureChanged = prevComp.signature !== nextComp.signature;
    const transitionedOut = prevComp.merged && !nextComp.merged && (nextComp.reopened || nextConflict || signatureChanged);
    const supersededMerged = prevComp.merged && nextComp.merged && signatureChanged;
    const newlyReopened = !prevComp.reopened && nextComp.reopened;
    const hadUntrackedReopen = prevComp.reopened && !previous?._package_reconcile?.seq;
    // Archive-only satisfaction survives a later PR observation. A member losing
    // an accepted merge still goes through transitionedOut, including after archive.
    const newConflict = !prevConflict && nextConflict && !(prevArch && nextArch);
    const materialSignature = Boolean(prevComp.signature && nextComp.signature && prevComp.signature !== nextComp.signature);
    const ownershipOrArchiveLost = (prevOwned && !nextOwned) || (prevArch && !nextArch) || (prevPkg && prevPkg !== nextPkg);
    if (prevComp.merged && !nextComp.merged) {
      rec.dep_blocked_id = crypto.randomUUID();
    }
    if (transitionedOut || supersededMerged || newlyReopened || hadUntrackedReopen || newConflict || materialSignature || ownershipOrArchiveLost) {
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
    if (!member) continue;
    const inv = member._package_reconcile?.invalidation_id;
    if (inv && inv !== consumed[member.id]) return null;
  }
  const states = itemStates(coordinator, threadsById);
  const confirmed = coordinator.package.rev === coordinator.package.confirmed_rev;
  const finished = confirmed
    && states.length > 0
    && states.every(i => ['merged', 'archived'].includes(i.state));
  if (!finished) return null;
  const finishedAt = coordinator.package.finished_at;
  const retained = coordinator._package_reconcile?.retained_finish;
  if (retained?.finished_at === finishedAt && retained.rev !== coordinator.package.confirmed_rev) return null;
  if (retained?.finished_at !== finishedAt) {
    const map = threadsById instanceof Map ? threadsById : new Map(Object.entries(threadsById));
    if (staleStamp(coordinator, map, finishedAt, states, confirmed).stale) return null;
  }
  return finishedAt;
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
  if (hasClosing(thread)) throw appError(422, 'already posted');
}

function sameSignatures(a = {}, b = {}) {
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  return keysA.every((k, idx) => k === keysB[idx] && a[k] === b[k]);
}

async function notify(hub, coordinator, text) {
  const lead = [...(coordinator.sessions || [])].reverse().find(s => s.role === 'lead' && s.live) || [...(coordinator.sessions || [])].reverse().find(s => s.role === 'lead');
  if (!lead) return;
  lead.queue ||= [];
  lead.queue.push({ text: `[wc:from app] package: ${text}`, source: 'session', at: new Date().toISOString() });
  coordinator.queues ||= {}; coordinator.queues[lead.name] = lead.queue;
  await hub.save(coordinator);
  if (lead.live) await hub.deliver(coordinator, lead.name);
}

const timeOf = item => Date.parse(item?.created_at || item?.at) || 0;

// The completion signature a member carried when `stampMs` was written: the latest done card
// (or imported done) at or before the stamp, counting a card retracted only after it.
function priorSignature(member, stampMs) {
  let best = null;
  (member.cards || []).forEach((c, index) => {
    if (c.kind !== 'done') return;
    if (c.retracted_at && (Date.parse(c.retracted_at) || 0) <= stampMs) return;
    if (member.imported?.at && timeOf(c) <= timeOf(member.imported)) return;
    const at = timeOf(c);
    if (at <= stampMs && (!best || at >= best.at)) best = { card: c, index, at };
  });
  if (best) return completionSignature(completion.snapshot(member, best.card, best.index));
  if (member.imported?.stage === 'done' && timeOf(member.imported) <= stampMs) {
    return completionSignature(completion.snapshot(member, member.imported, -1, true));
  }
  return null;
}

function reopenedSinceStamp(thread, stampMs) {
  const cards = thread.cards || [];
  return cards.some((card, index) => {
    if (timeOf(card) <= stampMs) return false;
    if (card.kind === 'progress') return true;
    if (card.kind !== 'post_verify') return false;
    const previous = { ...thread, cards: cards.slice(0, index) };
    return !isSameHeadMatch(previous, status.doneBoundary(previous), card);
  });
}

// An old stamp survives an equivalent repost or a temporary lack of positive merge evidence.
function staleStamp(coordinator, map, finishedAt, states, confirmed) {
  if (!confirmed || !states.length) return { stale: true };
  const stampMs = Date.parse(finishedAt) || 0;
  const signatures = {};
  for (const item of coordinator.package.items || []) {
    const m = item.thread && map.get(item.thread);
    if (m && !ownedHere(m) && require('./handoff.js').ownershipUnresolved(m)) return { stale: true };
    if (!ownedHere(m)) continue;
    const comp = memberCompletion(m);
    if (comp.signature) signatures[m.id] = comp.signature;
    const prior = priorSignature(m, stampMs);
    // A later archive can satisfy the roadmap again. It cannot revive the old finish.
    if (reopenedSinceStamp(m, stampMs) || (prior && comp.signature && prior !== comp.signature)) return { stale: true };
    if (archivedOutcome(m)) {
      if (Date.parse(m.archived_at) > stampMs && (comp.reopened || conflictingMerge(m))) return { stale: true };
      continue;
    }
    if (comp.reopened || conflictingMerge(m) || !prior || prior !== comp.signature) return { stale: true };
  }
  return { stale: false, signatures };
}

// Applies every pending reconciliation mark to `coordinator`, a fresh record read under the
// file queue. Runs in State.updateThread's beforeCommit under the settings lock. Returns
// { processed, deliverLead } when the record changed, null when nothing needs writing.
// The records that can matter here: each linked member, plus every thread with a pending mark
// (a non-linked thread only counts while pending). Falls back to a scan before the index exists.
async function reconcileRecords(hub, coordinator) {
  const work = require('./thread-work.js');
  if (!work.indexReady(hub)) return hub.allThreads();
  const linked = [...new Set((coordinator.package.items || []).map(i => i.thread).filter(Boolean))];
  const pendingIds = await hub.threadWork.candidateIds(hub, 'package_reconcile_pending');
  const ids = [...new Set([...linked, ...pendingIds])].filter(id => id !== coordinator.id);
  const read = id => (hub.threadSnapshot ? hub.threadSnapshot(id) : hub.thread(id)).catch(error => { if (error?.status === 404) return null; throw error; });
  return (await Promise.all(ids.map(read))).filter(Boolean);
}

async function reconcileInto(hub, coordinator, { startup }) {
  const all = await reconcileRecords(hub, coordinator);
  const map = new Map(all.map(t => [t.id, t]));
  map.set(coordinator.id, coordinator);
  const linkedIds = new Set((coordinator.package.items || []).map(i => i.thread).filter(Boolean));
  const processed = [];
  const prevRec = coordinator._package_reconcile || {};
  const prevFinishedAt = coordinator.package.finished_at || null;
  const processedCoordinatorSeq = prevRec.seq || 0;
  const consumed = { ...(prevRec.consumed || {}) };
  const consumedDepBlocks = { ...(prevRec.consumed_dep_blocks || {}) };
  const depBlockedMembers = new Set();
  let anyInvalidation = Boolean(prevRec.retained_finish && prevRec.retained_finish.rev !== coordinator.package.rev);
  let anyPending = Boolean(prevRec.pending);

  for (const t of all) {
    const rec = t._package_reconcile;
    if (!rec || t.id === coordinator.id) continue;
    if (t.package_of !== coordinator.id && rec.coordinator !== coordinator.id && !linkedIds.has(t.id)) continue;
    if (rec.pending) {
      anyPending = true;
      processed.push({ id: t.id, seq: rec.seq });
    }
    if (linkedIds.has(t.id) && rec.invalidation_id && rec.invalidation_id !== consumed[t.id]) {
      consumed[t.id] = rec.invalidation_id;
      anyInvalidation = true;
    }
    if (linkedIds.has(t.id) && rec.dep_blocked_id && rec.dep_blocked_id !== consumedDepBlocks[t.id]) {
      consumedDepBlocks[t.id] = rec.dep_blocked_id;
      depBlockedMembers.add(t.id);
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
  let liveFinish = null;
  delete coordinator[LIVE_FINISH];

  // A stamp from before reconciliation existed is checked once; clearing a stale one is silent.
  const baselineMode = Boolean(prevFinishedAt) && retained?.finished_at !== prevFinishedAt && !anyInvalidation;
  if (baselineMode) {
    const check = staleStamp(coordinator, map, prevFinishedAt, states, confirmed);
    if (check.stale) {
      coordinator.package.finished_at = null;
      retained = null;
      requireClosingFinishedAt = true;
    } else if (!finished) {
      retained = { finished_at: prevFinishedAt, rev: coordinator.package.confirmed_rev, signatures: check.signatures };
    }
    changed = true;
  }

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
        requireClosingFinishedAt = true;
        lastFinishedAt = nowIso;
        retained = { finished_at: nowIso, rev: coordinator.package.confirmed_rev, signatures };
        finishQueueText = 'every part is merged or archived';
        if (!baselineMode && (!startup || anyPending)) liveFinish = nowIso;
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
        return !comp.reopened && !conflictingMerge(m) && Boolean(comp.signature) && comp.signature === retained.signatures?.[m.id];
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
      // Only a dependency that was actually blocked (merged, then not) wakes an item again.
      const depBlocked = s.needs.some((depId) => {
        const depItem = coordinator.package.items.find(i => i.id === depId);
        return depItem?.thread && depBlockedMembers.has(depItem.thread);
      });
      if ((prevSet && !prevSet.has(s.item_id)) || depBlocked) newlyEligible.push(s);
    }
  }
  if (!prevEligible || JSON.stringify(prevEligible) !== JSON.stringify(currentEligible)) changed = true;
  const eligibleText = newlyEligible.length ? `${newlyEligible.map(i => i.title).join(', ')} ready to open` : null;
  if (eligibleText) changed = true;
  if (!changed) return null;

  coordinator._package_reconcile = {
    pending: false,
    seq: processedCoordinatorSeq,
    consumed,
    consumed_dep_blocks: consumedDepBlocks,
    retained_finish: retained,
    ...(lastFinishedAt ? { last_finished_at: lastFinishedAt } : {}),
    eligible_items: currentEligible,
    ...(requireClosingFinishedAt ? { require_closing_finished_at: true } : {}),
    ...(restoredFinishAt ? { restored_finish_at: restoredFinishAt } : {}),
  };
  if (liveFinish) coordinator[LIVE_FINISH] = liveFinish;

  let deliverLead = null;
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
  return { processed, deliverLead };
}

// Reconciles a coordinator against a fresh read of its record: the mutation, finish stamp and
// wake queue are one atomic write under the file queue and settings lock. The caller's object
// is refreshed afterwards, so it can keep using it.
async function recompute(hub, coordinator, { startup = false } = {}) {
  if (!ownedHere(coordinator) || !coordinator.package || coordinator.archived || special(coordinator)) return;
  let outcome = null;
  await hub.updateThread(coordinator.id, () => {}, {
    beforeCommit: async (fresh) => {
      if (!ownedHere(fresh) || !fresh.package || fresh.archived || special(fresh)) return false;
      outcome = await reconcileInto(hub, fresh, { startup });
      return outcome ? true : false;
    },
  });
  if (!outcome) return;
  const saved = await hub.thread(coordinator.id).catch(() => null);
  if (saved) {
    for (const key of Object.keys(coordinator)) delete coordinator[key];
    Object.assign(coordinator, saved);
  }
  // Delivery follows the durable write; each member's mark clears only if it is still the one processed.
  for (const { id, seq } of outcome.processed) {
    await hub.updateThread(id, (member) => {
      if (member._package_reconcile?.seq === seq) {
        member._package_reconcile.pending = false;
        delete member._package_reconcile.invalidation_id;
        delete member._package_reconcile.dep_blocked_id;
      }
    }).catch(() => {});
  }
  if (outcome.deliverLead) await hub.deliver(coordinator, outcome.deliverLead).catch(() => {});
}

async function reconcileCoordinator(hub, coordinatorId, { startup = false } = {}) {
  if (hub.closed) return;
  await hub.withThread(coordinatorId, async () => {
    if (hub.closed) return;
    const coordinator = await hub.thread(coordinatorId).catch(() => null);
    if (!ownedHere(coordinator) || !coordinator.package || coordinator.archived || special(coordinator)) return;
    await recompute(hub, coordinator, { startup });
  });
}

// Startup and the periodic sweep: every coordinator with a stamp or a pending mark, so a mark
// left by a crash or a lost schedule is still processed.
async function reconcileAll(hub, { startup = false } = {}) {
  if (hub.closed) return;
  // Startup keeps its full scan (every coordinator is recomputed once); the periodic sweep reads
  // only the package_reconcile bucket.
  const all = startup ? await hub.allThreads() : await require('./thread-work.js').snapshotsFor(hub, 'package_reconcile');
  const coordinators = new Set();
  for (const t of all) {
    if (t.package && ownedHere(t) && !t.archived && !special(t)) {
      if (startup || t._package_reconcile?.pending || t.package.finished_at) coordinators.add(t.id);
    }
    const target = t.package_of || t._package_reconcile?.coordinator;
    if (target && t._package_reconcile?.pending) coordinators.add(target);
    if (t._package_reconcile?.coordinator && t._package_reconcile.pending) coordinators.add(t._package_reconcile.coordinator);
  }
  for (const id of coordinators) {
    if (hub.closed) return;
    await reconcileCoordinator(hub, id, { startup }).catch(() => {});
  }
}

// Runs once the writing thread's own lock is released, so reconciliation never waits on a
// member operation that is still running; the sweep retries anything missed.
function scheduleReconcile(hub, coordinatorId, sourceId) {
  if (hub.closed) return;
  hub.reconcileScheduled ||= new Set();
  if (hub.reconcileScheduled.has(coordinatorId)) return;
  hub.reconcileScheduled.add(coordinatorId);
  const sourceLock = sourceId && hub.threadLocks?.get(sourceId);
  const promise = (async () => {
    if (sourceLock) await sourceLock.catch(() => {});
    await new Promise(resolve => setImmediate(resolve));
    hub.reconcileScheduled.delete(coordinatorId);
    if (hub.closed) return;
    await reconcileCoordinator(hub, coordinatorId);
  })().catch(() => { hub.reconcileScheduled.delete(coordinatorId); }).finally(() => {
    hub.reconcilePromises?.delete(promise);
  });
  hub.reconcilePromises?.add(promise);
}

function afterThreadWrite(hub, thread) {
  if (hub.closed) return;
  const rec = thread?._package_reconcile;
  if (!rec?.pending) return;
  const coordinatorId = thread.package ? thread.id : rec.coordinator;
  if (coordinatorId) scheduleReconcile(hub, coordinatorId, thread.id);
}

async function memberEvent(hub, id, event, { force = false } = {}) {
  let parent;
  await hub.withThread(id, async () => {
    const member = await hub.thread(id);
    if (!ownedHere(member) || !member.package_of || (event === 'archived' && require('./handoff.js').ownershipUnresolved(member)) || (member.package_noticed?.[event] && !(event === 'merged' && force))) return;
    const coordinator = await hub.thread(member.package_of).catch(() => null);
    if (!ownedHere(coordinator)) return;
    if (!(coordinator.package?.items || []).some(i => i.thread === id && i.id === member.package_item)) return;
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
  const source = threads.find(t => t.package && (t.sessions || []).filter(s => s.role === 'lead' && s.live).at(-1)?.name === input.calling_session);
  if (!source) throw appError(403, "only a package's coordinator may do that");
  if (['thread', 'press', 'restart', 'archive'].includes(input.action)) {
    const linkedIds = new Set((source.package.items || []).map(i => i.thread).filter(Boolean));
    const policy = { source, include: t => linkedIds.has(t.id) && t.package_of === source.id && ownedHere(t), target: async id => { const target = threads.find(t => t.id === id); if (!ownedHere(target) && linkedIds.has(id)) throw appError(403, 'that part is on another machine'); if (!target || !linkedIds.has(id) || target.package_of !== source.id) throw appError(403, 'that thread is not a member of this package'); if (!ownedHere(target)) throw appError(403, 'that part is on another machine'); } };
    return require('./project-lead-actions.js').runPolicy(hub, input, policy);
  }
  if (input.action === 'status') {
    const map = new Map(threads.map(t => [t.id, t]));
    const items = await Promise.all(itemStates(source, map).map(async i => {
      const t = map.get(i.thread_id);
      const planStatus = t?.slug ? await require('./views.js').currentStatus(hub, t) : null;
      const stage = t ? memberStage(t, planStatus).key : null;
      return { ...i, stage: stage || null, lead: (t?.sessions || []).filter(s => s.role === 'lead').at(-1)?.name || null, sessions: (t?.sessions || []).length, archived: Boolean(t?.archived) };
    }));
    const finished_at = effectiveFinishedAt(source, map);
    return { ...source.package, finished_at, items, stubs: threads.filter(t => t.parent === source.id && t.depends_on_parent).map(t => ({ id: t.id, title: t.title, opened: Boolean((t.sessions || []).length) })) };
  }
  if (!['roadmap', 'open', 'stop'].includes(input.action)) throw appError(400, 'unsupported package action');
  let restart = false;
  const result = await hub.withThread(source.id, async () => {
    const coordinator = await hub.thread(source.id), pkg = coordinator.package;
    if (coordinator.archived) throw appError(409, 'this thread is archived');
    if (input.action === 'stop') {
      return hub.updateThread(coordinator.id, (fresh) => {
        if (fresh.archived) throw appError(409, 'this thread is archived');
        fresh.package.stopped_at ||= new Date().toISOString();
        return { ok: true, stopped_at: fresh.package.stopped_at };
      });
    }
    if (input.action === 'roadmap') {
      const items = input.items;
      if (!Array.isArray(items) || !items.length) throw appError(422, 'roadmap must have at least one item');
      const seen = new Set();
      for (const item of items) {
        if (!item || Object.keys(item).some(k => !['id', 'title', 'scope', 'needs'].includes(k)) || !['id', 'title', 'scope'].every(k => typeof item[k] === 'string' && item[k].trim()) || !Array.isArray(item.needs) || item.needs.some(n => !seen.has(n)) || seen.has(item.id)) throw appError(422, 'invalid roadmap item or dependency');
        seen.add(item.id);
      }
      const result = await hub.updateThread(coordinator.id, (fresh) => {
        if (fresh.archived) throw appError(409, 'this thread is archived');
        const current = fresh.package;
        for (const old of current.items.filter(i => i.thread)) {
          const next = items.find(i => i.id === old.id);
          if (!next || next.title !== old.title || next.scope !== old.scope || JSON.stringify(next.needs) !== JSON.stringify(old.needs)) throw appError(422, 'started items cannot be removed or changed');
        }
        current.items = items.map(i => { const old = current.items.find(o => o.id === i.id); return { ...i, thread: old?.thread || null, ...(old && Object.hasOwn(old, 'merged_url') ? { merged_url: old.merged_url } : {}), ...(old && Object.hasOwn(old, 'archived') ? { archived: old.archived } : {}) }; });
        current.rev++;
        return { rev: current.rev };
      });
      await recompute(hub, coordinator);
      return result;
    }
    if (pkg.stopped_at) throw appError(422, 'this package was stopped');
    const item = pkg.items.find(i => i.id === input.item);
    if (!item) throw appError(422, 'no such roadmap item');
    let member;
    if (item.thread) {
      // A linked part may be retried even if the roadmap moved on or a dependency reopened.
      member = await hub.thread(item.thread).catch(() => null);
      if (!ownedHere(member)) throw appError(403, 'that part is on another machine');
      if (member.id === coordinator.id || member.package_of !== coordinator.id || member.package_item !== item.id) throw appError(403, 'that thread is not a member of this package');
    } else {
      if (!pkg.rev || pkg.confirmed_rev !== pkg.rev) throw appError(422, 'confirm the current roadmap first');
      const map = new Map((await hub.allThreads()).map(t => [t.id, t]));
      const states = itemStates(coordinator, map);
      const blocked = item.needs.filter(id => states.find(i => i.item_id === id)?.state !== 'merged');
      if (blocked.length) throw appError(422, `waiting on: ${blocked.join(', ')}`);
      // Provisional stubs can predate edits to this roadmap item. Prepare from the confirmed revision.
      const summary = `Package: ${coordinator.title || coordinator.id}\nPart: ${item.title}\n${item.scope}\nCoordinator: ${input.calling_session}\nRoadmap:\n${states.map((i, n) => `${n + 1}. ${i.title}: ${i.scope} (${i.state})`).join('\n')}\nBuilds on: ${item.needs.map(id => { const need = pkg.items.find(i => i.id === id); return `${need.title} (${need.thread})`; }).join(', ') || 'none'}${coordinator.slug ? `\nNotes: git show ${savedBranch(coordinator)}:docs/plans/${coordinator.slug}/` : ''}`;
      const card = { title: item.title, summary, depends_on_parent: false, package_of: coordinator.id, package_item: item.id };
      member = await require('./threads.js').createStub(hub, coordinator, card);
      await hub.updateThread(coordinator.id, (fresh) => {
        const target = fresh.package.items.find(i => i.id === item.id);
        if (!target || (target.thread && target.thread !== member.id)) throw appError(409, 'the roadmap changed; refresh package status');
        target.thread = member.id;
      }, {
        beforeCommit: async (fresh) => {
          if (fresh.archived) throw appError(409, 'this thread is archived');
          if (fresh.package.stopped_at) throw appError(422, 'this package was stopped');
          if (!fresh.package.rev || fresh.package.confirmed_rev !== fresh.package.rev) throw appError(422, 'confirm the current roadmap first');
          const freshMap = new Map((await hub.allThreads()).map(t => [t.id, t]));
          const freshStates = itemStates(fresh, freshMap);
          const target = fresh.package.items.find(i => i.id === item.id);
          const freshBlocked = target.needs.filter(id => freshStates.find(i => i.item_id === id)?.state !== 'merged');
          if (freshBlocked.length) throw appError(422, `waiting on: ${freshBlocked.join(', ')}`);
        },
      });
    }
    try { await hub.linearUpdates?.partStarted(coordinator.id, item.id, member.id); }
    catch { console.error('Linear updates: part handover failed'); }
    await hub.withThread(member.id, async () => {
      member = await hub.thread(member.id);
      if (member.archived) throw appError(409, 'this thread is archived');
      const threadsModule = require('./threads.js');
      if ((member.sessions || []).length) {
        if (member.sessions.some(session => session.role === 'lead' && session.live) || !threadsModule.firstStartQueueTarget(member)) throw appError(422, 'already open');
        restart = true;
        return;
      }
      await threadsModule.openStub(hub, member.id, { _lane: 'up_next', _throw_start_error: true });
    });
    return { thread: member.id };
  });
  // A lead restart takes its own locks, so it runs after the coordinator's and the part's are released.
  if (restart) await hub.restartLead(result.thread, 'assistant');
  return result;
}

module.exports = {
  privateFields,
  notify,
  ownedHere,
  memberLink,
  canConvert,
  hasClosing,
  closingCard,
  assertClosing,
  effectiveFinishedAt,
  itemStates,
  archivePartWarnings,
  memberStage,
  prepareThreadWrite,
  afterThreadWrite,
  recompute,
  reconcileCoordinator,
  reconcileAll,
  memberEvent,
  dispatch,
};
