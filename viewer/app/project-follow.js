'use strict';

const { createHash } = require('node:crypto');
const { collectNeeds, doneBoundary, resolveThreadStatus } = require('./status.js');
const completion = require('./completion-merges.js');
const { appError } = require('./state.js');
const { special } = require('./assistant.js');
const projectLead = require('./project-lead.js');

const PRIVATE_KEYS = Object.freeze(['_project_follow_journal', '_project_follows', '_project_follow_pending']);
const ALLOW_FOLLOW_WRITE = Symbol('wheelchair.projectFollowWrite');
const LIVE_FINISH = Symbol.for('wheelchair.packageLiveFinish');
const HISTORY_LIMIT = 50;
const COMPACT_THRESHOLD = 100;
const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 60_000;

const REASONS = {
  startup_stuck: 'Session stuck at startup',
  permission_prompt: 'Permission needed',
  lead_turn_failure: 'Lead turn failed',
  sessions_ended: 'Sessions ended',
  quiet_agent: 'Agent needs attention',
};

function waitCategory(reason) {
  if (/left out in Settings/i.test(reason || '')) return 'provider';
  if (/Settings → Models/i.test(reason || '')) return 'models';
  return 'other';
}

function waitText(category) {
  return category === 'provider'
    ? 'Provider is left out in Settings'
    : category === 'models'
      ? 'Check provider settings in Models'
      : 'Lead is waiting to start';
}

function mergeText(snapshot, earlier, stage) {
  const base = snapshot.prs.length > 1 ? 'Pull requests merged' : 'Pull request merged';
  if (!earlier) return base;
  const refs = snapshot.prs
    .map(({ pr_url }) => /^https:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/pull\/(\d+)$/.exec(pr_url))
    .filter(Boolean)
    .map(([, repo, number]) => `${repo}#${number}`)
    .join(', ');
  return `${base} for earlier work${refs ? ` (${refs})` : ''}${stage ? ` · ${stage} now` : ''}`;
}

function makeFactId(threadId, key) {
  return createHash('sha256').update(JSON.stringify([threadId, key])).digest('hex');
}

function pendingKey(sourceId, generation, factId) {
  return `${sourceId}:${generation}:${factId}`;
}

function scheduleDelivery(hub, threadId) {
  if (!hub || hub.closed || !threadId) return;
  try {
    const delivery = require('./project-follow-delivery.js');
    if (typeof delivery?.schedule === 'function') delivery.schedule(hub, threadId);
  } catch (error) {
    if (error?.code !== 'MODULE_NOT_FOUND') throw error;
  }
}

function ensureJournal(previous, thread) {
  const base = (thread?.[ALLOW_FOLLOW_WRITE] && thread?._project_follow_journal)
    || previous?._project_follow_journal
    || (!previous && thread?._project_follow_journal)
    || null;
  if (!base || typeof base !== 'object') {
    return { seq: 0, compacted_before_seq: 0, facts: [], episodes: {} };
  }
  return {
    seq: Number.isInteger(base.seq) && base.seq >= 0 ? base.seq : 0,
    compacted_before_seq: Number.isInteger(base.compacted_before_seq) && base.compacted_before_seq >= 0 ? base.compacted_before_seq : 0,
    facts: Array.isArray(base.facts) ? structuredClone(base.facts) : [],
    episodes: base.episodes && typeof base.episodes === 'object' ? structuredClone(base.episodes) : {},
  };
}

function protectDestinationState(previous, thread) {
  if (!previous || !thread || thread[ALLOW_FOLLOW_WRITE]) return;
  if (Object.hasOwn(previous, '_project_follows')) {
    thread._project_follows = structuredClone(previous._project_follows);
  } else {
    delete thread._project_follows;
  }
  if (Object.hasOwn(previous, '_project_follow_pending')) {
    thread._project_follow_pending = structuredClone(previous._project_follow_pending);
  } else {
    delete thread._project_follow_pending;
  }
}

function deriveCompletionFacts(previous, after, emit) {
  if (after.package) return;
  const current = completion.canonical(after);
  const done = doneBoundary(after)?.card;
  const accepted = Boolean(done?.id && !(previous.cards || []).some((c) => c.id === done.id));
  const prevCanonical = completion.canonical(previous);
  for (const [identity, evidence] of Object.entries(after._completion_evidence || {})) {
    if (!evidence.merged || previous._completion_evidence?.[identity]?.merged || evidence.historical) continue;
    if (current?.identity === identity && accepted) continue;
    if (completion.sameSnapshot(prevCanonical, evidence.snapshot) && completion.isMerged(previous, prevCanonical)) continue;
    const status = resolveThreadStatus(after);
    const earlier = current?.identity !== identity || status.key !== 'merged';
    emit(`merge:${identity}`, {
      category: 'completion',
      milestone: 'merged',
      completion_identity: identity,
      label: mergeText(evidence.snapshot, earlier, status.label),
    });
  }
  if (accepted) {
    if (current && completion.isMerged(after, current)) {
      emit(`merge:${current.identity}`, {
        category: 'completion',
        milestone: 'merged',
        completion_identity: current.identity,
        card_id: done.id,
        card_kind: 'done',
        label: mergeText(current, false),
      });
    } else {
      emit(`done:${done.id}`, {
        category: 'completion',
        milestone: 'done',
        card_id: done.id,
        card_kind: 'done',
        label: 'Lead posted Done',
      });
    }
  }
}

function derivePackageFacts(previous, after, emit) {
  if (!after.package) return;
  const finishedAt = after.package.finished_at;
  if (!finishedAt) return;
  if (after[LIVE_FINISH] !== finishedAt) return;
  if (previous?.package?.finished_at === finishedAt) return;
  if (after._package_reconcile?.restored_finish_at === finishedAt) return;
  emit(`package-finish:${finishedAt}`, {
    category: 'completion',
    milestone: after.package.stopped_at ? 'package_stopped' : 'package_finished',
    label: after.package.stopped_at ? 'Package stopped' : 'Package finished',
  });
}

/**
 * Derive source-thread follow facts atomically with the thread write and preserve
 * journal/destination follow state across stale full saves.
 */
function deriveSourceFacts(previous, thread, now = Date.now()) {
  if (!thread || typeof thread !== 'object') return;
  protectDestinationState(previous, thread);
  const journal = ensureJournal(previous, thread);
  const old = previous || {};
  const eligible = Boolean(
    previous
    && !thread.assistant
    && !thread.project_lead
    && !thread.archived
    && !thread.handed_off
    && !old.handed_off
    && !old.handoff_op
    && !thread.handoff_op
    && !(thread.stub && !(thread.sessions || []).length),
  );

  if (!eligible) {
    thread._project_follow_journal = journal;
    return;
  }

  const atIso = new Date(now).toISOString();
  const emit = (key, fields) => {
    if (journal.episodes[key]) return;
    journal.episodes[key] = true;
    journal.seq += 1;
    journal.facts.push({
      seq: journal.seq,
      fact_id: makeFactId(thread.id, key),
      key,
      at: atIso,
      ...fields,
    });
  };

  const emitRecurring = (baseKey, active, fields, extraEpisode = {}) => {
    const prevEp = journal.episodes[baseKey];
    const count = typeof prevEp === 'object' && prevEp ? (prevEp.count || 0) : 0;
    const wasActive = typeof prevEp === 'object' && prevEp ? Boolean(prevEp.active) : false;
    if (active) {
      if (!wasActive) {
        const nextCount = count + 1;
        journal.episodes[baseKey] = { count: nextCount, active: true, ...extraEpisode };
        const key = `${baseKey}:${nextCount}`;
        journal.seq += 1;
        journal.facts.push({
          seq: journal.seq,
          fact_id: makeFactId(thread.id, key),
          key,
          at: atIso,
          ...fields,
        });
      }
    } else if (wasActive) {
      journal.episodes[baseKey] = { count, active: false };
    }
  };

  deriveCompletionFacts(old, thread, emit);
  derivePackageFacts(old, thread, emit);

  const previousNeeds = new Set(collectNeeds(old).map((n) => n.card_id));
  const currentNeeds = collectNeeds(thread);
  const currentNeedIds = new Set(currentNeeds.map((n) => n.card_id));

  for (const [epKey, epVal] of Object.entries(journal.episodes)) {
    if (epKey.startsWith('blocker:') && epVal && typeof epVal === 'object' && epVal.active && epVal.card_id && !currentNeedIds.has(epVal.card_id)) {
      journal.episodes[epKey] = { count: epVal.count || 0, active: false };
    }
  }

  const signInWaitSessions = new Set();
  for (const need of currentNeeds) {
    if (!need.card_id) continue;
    const card = (thread.cards || []).find((c) => c.id === need.card_id);
    if (card?.blocker_type === 'sign_in' && card.waiting_session) {
      signInWaitSessions.add(card.waiting_session);
    }
    if (previousNeeds.has(need.card_id)) continue;
    if (card?.blocker_type === 'sign_in') {
      emit(`need:${need.card_id}`, {
        category: 'blocker',
        card_id: need.card_id,
        card_kind: card.kind,
        blocker_type: 'sign_in',
        ...(card.waiting_session ? { session: card.waiting_session } : {}),
        label: card.body || need.title,
      });
      continue;
    }
    if (card?.waiting_session && card?.blocker_type) {
      const baseKey = `blocker:${card.waiting_session}:${card.blocker_type}`;
      emitRecurring(baseKey, true, {
        category: 'blocker',
        card_id: need.card_id,
        card_kind: card.kind,
        ...(card.reason ? { reason: card.reason } : {}),
        blocker_type: card.blocker_type,
        session: card.waiting_session,
        label: REASONS[card.reason] || card.body || need.title,
      }, { card_id: need.card_id });
      continue;
    }
    const isNeedsCard = need.kind === 'needs';
    emit(`need:${need.card_id}`, {
      category: isNeedsCard ? 'blocker' : 'decision',
      card_id: need.card_id,
      card_kind: need.kind,
      ...(card?.reason ? { reason: card.reason } : {}),
      label: (isNeedsCard && REASONS[card?.reason]) || need.title,
    });
  }

  const priorSessions = new Map((old.sessions || []).map((s) => [s.name, s]));
  for (const session of thread.sessions || []) {
    if (session.role !== 'lead' || !session.name) continue;
    const prior = priorSessions.get(session.name);

    const isWaiting = session.status === 'waiting';
    const wCat = isWaiting ? waitCategory(session.waiting_reason) : null;
    for (const cat of ['provider', 'models', 'other']) {
      const active = isWaiting && wCat === cat && !(cat === 'other' && signInWaitSessions.has(session.name));
      emitRecurring(`wait:${session.name}:${cat}`, active, {
        category: 'blocker',
        blocker_type: `wait_${cat}`,
        session: session.name,
        label: waitText(cat),
      });
    }

    const isFailed = session.status === 'failed' && !session.live;
    emitRecurring(`failed:${session.name}`, isFailed, {
      category: 'blocker',
      blocker_type: 'failed_start',
      session: session.name,
      label: session.unanswered_start ? "Couldn't confirm the lead started" : "Lead couldn't start",
    });

    const paused = Boolean(session.live && session.limited_until && Date.parse(session.limited_until) > now);
    const deadline = Date.parse(prior?.limited_until);
    const resumed = deadline <= now && (old.sent || []).some((m) => m.to === session.name && Date.parse(m.at) >= deadline);
    const wasPaused = Boolean(prior?.limited_until && !resumed);
    if (paused && !wasPaused) {
      emitRecurring(`pause:${session.name}`, true, {
        category: 'blocker',
        blocker_type: 'usage_limit',
        session: session.name,
        label: 'Lead paused at a usage limit',
      });
    } else if (!paused && (!session.limited_until || !wasPaused || resumed)) {
      emitRecurring(`pause:${session.name}`, false, {});
    }
  }

  thread._project_follow_journal = journal;
}

function isHandoffInFlight(hub, thread) {
  if (!thread) return false;
  if (thread.handoff_op) return true;
  try {
    return Boolean(require('./handoff.js').hasUnresolvedExport(thread));
  } catch {
    return false;
  }
}

function isUnopenedStub(hub, thread) {
  return Boolean(thread?.stub && !(thread.sessions || []).length);
}

/**
 * Validate destination (and optional source) eligibility and canonical project scope.
 */
async function eligibility(hub, destination, source = null, ctx = {}) {
  if (!destination || !destination.project_lead || destination.assistant || destination.archived || destination.handed_off) {
    return { eligible: false, reason: 'invalid_destination' };
  }
  const settingsValue = ctx.settingsValue || await require('./settings.js').load(hub);
  const registry = ctx.registry || await hub.machines();
  const canonical = await require('./settings.js').canonicalMachine(hub, destination.machine, registry);
  const destErr = projectLead.eligibility(destination, settingsValue, canonical, hub.removingProjects);
  if (destErr) {
    return { eligible: false, reason: destErr.error };
  }
  const destKey = await projectLead.identity(hub, registry, destination.machine, destination.project);
  if (!destKey) {
    return { eligible: false, reason: 'missing_project_identity' };
  }
  if (!source) {
    return { eligible: true, destination_key: destKey };
  }
  if (special(source)) return { eligible: false, reason: 'special_thread', destination_key: destKey };
  if (isUnopenedStub(hub, source)) return { eligible: false, reason: 'unopened_stub', destination_key: destKey };
  if (source.archived) return { eligible: false, reason: 'archived', destination_key: destKey };
  if (source.handed_off) return { eligible: false, reason: 'handed_off', destination_key: destKey };
  if (isHandoffInFlight(hub, source)) return { eligible: false, reason: 'handoff_in_flight', destination_key: destKey };
  const sourceKey = await projectLead.identity(hub, registry, source.machine, source.project);
  if (!sourceKey || sourceKey !== destKey) {
    return { eligible: false, reason: 'outside_project', destination_key: destKey, source_key: sourceKey };
  }
  return { eligible: true, destination_key: destKey, source_key: sourceKey };
}

function collectOpenBaselineFacts(source, now) {
  const facts = [];
  const seenCardIds = new Set();
  const journalFacts = source._project_follow_journal?.facts || [];
  const byCardId = new Map();
  for (const f of journalFacts) {
    if (f.card_id) byCardId.set(f.card_id, f);
  }
  const signInWaitSessions = new Set();

  for (const need of collectNeeds(source)) {
    if (!need.card_id || seenCardIds.has(need.card_id)) continue;
    seenCardIds.add(need.card_id);
    const card = (source.cards || []).find((c) => c.id === need.card_id);
    if (card?.blocker_type === 'sign_in' && card.waiting_session) signInWaitSessions.add(card.waiting_session);
    const existing = byCardId.get(need.card_id);
    if (existing) {
      facts.push({ ...existing, baseline: true });
      continue;
    }
    const isNeedsCard = need.kind === 'needs';
    const key = `need:${need.card_id}`;
    facts.push({
      seq: 0,
      fact_id: makeFactId(source.id, key),
      key,
      category: isNeedsCard ? 'blocker' : 'decision',
      at: card?.created_at || card?.at || new Date(now).toISOString(),
      card_id: need.card_id,
      card_kind: need.kind,
      ...(card?.reason ? { reason: card.reason } : {}),
      ...(card?.blocker_type ? { blocker_type: card.blocker_type } : {}),
      ...(card?.waiting_session ? { session: card.waiting_session } : {}),
      label: card?.blocker_type === 'sign_in'
        ? (card.body || need.title)
        : ((isNeedsCard && REASONS[card?.reason]) || need.title),
      baseline: true,
    });
  }

  const latestLead = [...(source.sessions || [])].reverse().find((s) => s.role === 'lead' && s.name);
  if (latestLead) {
    if (latestLead.status === 'waiting') {
      const cat = waitCategory(latestLead.waiting_reason);
      if (!(cat === 'other' && signInWaitSessions.has(latestLead.name))) {
        const key = `baseline:wait:${latestLead.name}:${cat}`;
        facts.push({
          seq: 0,
          fact_id: makeFactId(source.id, key),
          key,
          category: 'blocker',
          at: new Date(now).toISOString(),
          blocker_type: `wait_${cat}`,
          session: latestLead.name,
          label: waitText(cat),
          baseline: true,
        });
      }
    } else if (latestLead.status === 'failed' && !latestLead.live) {
      const key = `baseline:failed:${latestLead.name}`;
      facts.push({
        seq: 0,
        fact_id: makeFactId(source.id, key),
        key,
        category: 'blocker',
        at: latestLead.ended_at || new Date(now).toISOString(),
        blocker_type: 'failed_start',
        session: latestLead.name,
        label: latestLead.unanswered_start ? "Couldn't confirm the lead started" : "Lead couldn't start",
        baseline: true,
      });
    } else if (latestLead.live && latestLead.limited_until && Date.parse(latestLead.limited_until) > now) {
      const key = `baseline:pause:${latestLead.name}`;
      facts.push({
        seq: 0,
        fact_id: makeFactId(source.id, key),
        key,
        category: 'blocker',
        at: new Date(now).toISOString(),
        blocker_type: 'usage_limit',
        session: latestLead.name,
        label: 'Lead paused at a usage limit',
        baseline: true,
      });
    }
  }

  return facts;
}

/**
 * Remove unreserved (`status === 'pending'`) records for (sourceId, generation)
 * while leaving reserved/uncertain records intact so they can settle for their old generation.
 */
function cancelUnreserved(destination, sourceId, generation, reason = 'unfollow', now = Date.now()) {
  if (!destination?._project_follow_pending || typeof destination._project_follow_pending !== 'object') return 0;
  let removed = 0;
  for (const [key, entry] of Object.entries(destination._project_follow_pending)) {
    if (!entry || entry.source_thread_id !== sourceId) continue;
    if (generation != null && entry.generation !== generation) continue;
    if (entry.status === 'pending') {
      delete destination._project_follow_pending[key];
      removed += 1;
    }
  }
  if (removed > 0) destination[ALLOW_FOLLOW_WRITE] = true;
  return removed;
}

function appendRecentFact(follow, fact, deliveredAt) {
  follow.recent_facts ||= [];
  if (follow.recent_facts.some((f) => f.fact_id === fact.fact_id)) return;
  follow.recent_facts.push({
    fact_id: fact.fact_id,
    seq: fact.seq,
    key: fact.key,
    category: fact.category,
    at: fact.at,
    label: fact.label,
    ...(fact.card_id ? { card_id: fact.card_id } : {}),
    ...(fact.card_kind ? { card_kind: fact.card_kind } : {}),
    ...(fact.reason ? { reason: fact.reason } : {}),
    ...(fact.blocker_type ? { blocker_type: fact.blocker_type } : {}),
    ...(fact.session ? { session: fact.session } : {}),
    ...(fact.milestone ? { milestone: fact.milestone } : {}),
    ...(fact.baseline ? { baseline: true } : {}),
    delivered_at: deliveredAt,
  });
  if (follow.recent_facts.length > HISTORY_LIMIT) {
    follow.recent_facts.splice(0, follow.recent_facts.length - HISTORY_LIMIT);
    follow.truncated = true;
  }
}

function computeFactOpenState(fact, source) {
  if (!source) return false;
  if (fact.category === 'completion') return false;
  if (fact.card_id) {
    return collectNeeds(source).some((n) => n.card_id === fact.card_id);
  }
  if (fact.session && fact.blocker_type) {
    const session = (source.sessions || []).find((s) => s.name === fact.session);
    if (!session) return false;
    if (fact.blocker_type.startsWith('wait_')) {
      const cat = fact.blocker_type.slice(5);
      return session.status === 'waiting' && waitCategory(session.waiting_reason) === cat;
    }
    if (fact.blocker_type === 'failed_start') {
      return session.status === 'failed' && !session.live;
    }
    if (fact.blocker_type === 'usage_limit') {
      return Boolean(session.live && session.limited_until && Date.parse(session.limited_until) > Date.now());
    }
  }
  return false;
}

function publicFollowSummary(follow, source, pendingMap) {
  const pendingCount = Object.values(pendingMap || {}).filter(
    (p) => p && p.source_thread_id === follow.thread_id && p.generation === follow.generation,
  ).length;
  return {
    thread_id: follow.thread_id,
    title: source?.title || 'Untitled thread',
    generation: follow.generation,
    status: follow.status,
    ...(follow.pause_reason ? { pause_reason: follow.pause_reason } : {}),
    ...(follow.retire_reason ? { retire_reason: follow.retire_reason } : {}),
    followed_at: follow.followed_at,
    updated_at: follow.updated_at,
    pending_count: pendingCount,
    url: `/wheelchair/app/thread?id=${follow.thread_id}`,
  };
}

/**
 * Start following a source thread from a project-lead destination.
 */
async function follow(hub, destinationId, sourceId) {
  const now = hub.now();
  const nowIso = new Date(now).toISOString();
  let result;
  await hub.withThread(destinationId, async () => {
    const [dest, source] = await Promise.all([hub.thread(destinationId), hub.thread(sourceId)]);
    const check = await eligibility(hub, dest, source);
    if (!check.eligible) {
      if (check.reason === 'outside_project') throw appError(403, 'that thread is in another project; ask your assistant');
      throw appError(409, `cannot follow thread (${check.reason})`);
    }

    dest._project_follows ||= {};
    dest._project_follow_pending ||= {};
    const existing = dest._project_follows[sourceId];
    if (existing && existing.status === 'active') {
      result = {
        ok: true,
        already_following: true,
        follow: publicFollowSummary(existing, source, dest._project_follow_pending),
      };
      return;
    }

    const generation = (existing?.generation || 0) + 1;
    const baselineSeq = source._project_follow_journal?.seq || 0;
    const baselineFacts = collectOpenBaselineFacts(source, now);
    const entry = {
      thread_id: sourceId,
      generation,
      status: 'active',
      followed_at: nowIso,
      updated_at: nowIso,
      baseline_seq: baselineSeq,
      observed_through_seq: baselineSeq,
      recent_facts: [],
      truncated: false,
    };
    dest._project_follows[sourceId] = entry;

    for (const fact of baselineFacts) {
      const pKey = pendingKey(sourceId, generation, fact.fact_id);
      dest._project_follow_pending[pKey] = {
        key: pKey,
        source_thread_id: sourceId,
        generation,
        fact_id: fact.fact_id,
        seq: fact.seq,
        category: fact.category,
        at: fact.at,
        label: fact.label,
        ...(fact.card_id ? { card_id: fact.card_id } : {}),
        ...(fact.card_kind ? { card_kind: fact.card_kind } : {}),
        ...(fact.reason ? { reason: fact.reason } : {}),
        ...(fact.blocker_type ? { blocker_type: fact.blocker_type } : {}),
        ...(fact.session ? { session: fact.session } : {}),
        ...(fact.milestone ? { milestone: fact.milestone } : {}),
        baseline: true,
        status: 'pending',
        retry_count: 0,
      };
    }

    dest[ALLOW_FOLLOW_WRITE] = true;
    await hub.save(dest);
    result = {
      ok: true,
      already_following: false,
      follow: publicFollowSummary(entry, source, dest._project_follow_pending),
    };
  });

  scheduleReconcile(hub, sourceId);
  if (result?.follow?.pending_count > 0) scheduleDelivery(hub, destinationId);
  return result;
}

/**
 * Stop following a source thread, cancelling unreserved updates for the current generation.
 */
async function unfollow(hub, destinationId, sourceId, { expected_generation } = {}) {
  const now = hub.now();
  const nowIso = new Date(now).toISOString();
  let result;
  let sourceSnapshot = null;
  try { sourceSnapshot = await hub.threadSnapshot(sourceId); } catch {}
  await hub.withThread(destinationId, async () => {
    const dest = await hub.thread(destinationId);
    const check = await eligibility(hub, dest);
    if (!check.eligible) throw appError(409, `cannot unfollow (${check.reason})`);
    dest._project_follows ||= {};
    dest._project_follow_pending ||= {};
    const existing = dest._project_follows[sourceId];
    if (!existing || !['active', 'paused'].includes(existing.status)) {
      result = {
        ok: true,
        already_unfollowed: true,
        follow: existing ? publicFollowSummary(existing, sourceSnapshot, dest._project_follow_pending) : null,
      };
      return;
    }
    if (expected_generation != null && existing.generation !== expected_generation) {
      result = {
        ok: true,
        stale: true,
        follow: publicFollowSummary(existing, sourceSnapshot, dest._project_follow_pending),
      };
      return;
    }
    existing.status = 'unfollowed';
    existing.retire_reason = 'unfollow';
    existing.unfollowed_at = nowIso;
    existing.updated_at = nowIso;
    delete existing.pause_reason;
    cancelUnreserved(dest, sourceId, existing.generation, 'unfollow', now);
    dest[ALLOW_FOLLOW_WRITE] = true;
    await hub.save(dest);
    result = {
      ok: true,
      already_unfollowed: false,
      follow: publicFollowSummary(existing, sourceSnapshot, dest._project_follow_pending),
    };
  });
  scheduleDelivery(hub, destinationId);
  return result;
}

/**
 * Read-only scoped follow list and pending records for browser GET and queue reservation.
 */
async function list(hub, destinationOrId) {
  const dest = typeof destinationOrId === 'string'
    ? await hub.threadSnapshot(destinationOrId).catch(() => null)
    : destinationOrId;
  if (!dest) return { eligible: false, reason: 'destination_not_found', follows: [], pending: [] };
  const [settingsValue, registry] = await Promise.all([require('./settings.js').load(hub), hub.machines()]);
  const destCheck = await eligibility(hub, dest, null, { settingsValue, registry });
  if (!destCheck.eligible) {
    return { eligible: false, reason: destCheck.reason, follows: [], pending: [] };
  }

  const followsMap = dest._project_follows || {};
  const pendingMap = dest._project_follow_pending || {};
  const follows = [];
  for (const followEntry of Object.values(followsMap)) {
    if (!['active', 'paused'].includes(followEntry.status)) continue;
    const source = await hub.threadSnapshot(followEntry.thread_id).catch(() => null);
    if (!source) continue;
    if (source.archived || source.handed_off || special(source) || isUnopenedStub(hub, source)) continue;
    const sourceKey = await projectLead.identity(hub, registry, source.machine, source.project);
    if (sourceKey !== destCheck.destination_key) continue;
    follows.push(publicFollowSummary(followEntry, source, pendingMap));
  }
  follows.sort((a, b) => a.followed_at.localeCompare(b.followed_at) || a.thread_id.localeCompare(b.thread_id));

  const pending = Object.values(pendingMap)
    .filter(Boolean)
    .sort((a, b) => (a.seq - b.seq) || a.at.localeCompare(b.at) || a.key.localeCompare(b.key));
  return { eligible: true, follows, pending };
}

/**
 * Read-only recent qualifying facts for the current follow generation (up to 50 delivered + all pending).
 */
async function followHistory(hub, destinationOrId, { thread: filterThreadId } = {}) {
  const dest = typeof destinationOrId === 'string'
    ? await hub.threadSnapshot(destinationOrId).catch(() => null)
    : destinationOrId;
  if (!dest) throw appError(404, 'destination thread not found');
  const [settingsValue, registry] = await Promise.all([require('./settings.js').load(hub), hub.machines()]);
  const destCheck = await eligibility(hub, dest, null, { settingsValue, registry });
  if (!destCheck.eligible) throw appError(409, `cannot read follow history (${destCheck.reason})`);

  const followsMap = dest._project_follows || {};
  const pendingMap = dest._project_follow_pending || {};
  const targetIds = filterThreadId ? [filterThreadId] : Object.keys(followsMap);
  const results = [];

  for (const sourceId of targetIds) {
    const followEntry = followsMap[sourceId];
    if (!followEntry) {
      if (filterThreadId) {
        results.push({ thread_id: sourceId, title: 'Untitled thread', generation: 0, status: 'none', truncated: false, facts: [] });
      }
      continue;
    }
    if (!filterThreadId && !['active', 'paused'].includes(followEntry.status)) continue;
    const source = await hub.threadSnapshot(sourceId).catch(() => null);
    if (source) {
      const sourceKey = await projectLead.identity(hub, registry, source.machine, source.project);
      if (sourceKey !== destCheck.destination_key) continue;
    }

    const activePending = Object.values(pendingMap).filter(
      (p) => p && p.source_thread_id === sourceId && p.generation === followEntry.generation,
    );
    const byFactId = new Map();
    for (const f of (followEntry.recent_facts || []).slice(-HISTORY_LIMIT)) {
      byFactId.set(f.fact_id, {
        fact_id: f.fact_id,
        seq: f.seq,
        category: f.category,
        at: f.at,
        label: f.label,
        ...(f.card_id ? { card_id: f.card_id } : {}),
        ...(f.card_kind ? { card_kind: f.card_kind } : {}),
        ...(f.reason ? { reason: f.reason } : {}),
        ...(f.blocker_type ? { blocker_type: f.blocker_type } : {}),
        ...(f.session ? { session: f.session } : {}),
        ...(f.milestone ? { milestone: f.milestone } : {}),
        delivered: true,
        delivered_at: f.delivered_at || null,
        open: computeFactOpenState(f, source),
      });
    }
    for (const p of activePending) {
      if (byFactId.has(p.fact_id)) continue;
      byFactId.set(p.fact_id, {
        fact_id: p.fact_id,
        seq: p.seq,
        category: p.category,
        at: p.at,
        label: p.label,
        ...(p.card_id ? { card_id: p.card_id } : {}),
        ...(p.card_kind ? { card_kind: p.card_kind } : {}),
        ...(p.reason ? { reason: p.reason } : {}),
        ...(p.blocker_type ? { blocker_type: p.blocker_type } : {}),
        ...(p.session ? { session: p.session } : {}),
        ...(p.milestone ? { milestone: p.milestone } : {}),
        delivered: false,
        delivered_at: null,
        status: p.status,
        open: computeFactOpenState(p, source),
      });
    }
    const facts = [...byFactId.values()].sort((a, b) => (a.seq - b.seq) || a.at.localeCompare(b.at) || a.fact_id.localeCompare(b.fact_id));
    results.push({
      thread_id: sourceId,
      title: source?.title || 'Untitled thread',
      generation: followEntry.generation,
      status: followEntry.status,
      truncated: Boolean(followEntry.truncated),
      facts,
    });
  }

  results.sort((a, b) => a.thread_id.localeCompare(b.thread_id));
  return { ok: true, follows: results };
}

/**
 * Reserve pending records under the destination thread lock before calling the machine.
 */
async function reservePending(hub, destinationId, keys, { attempt_id, session_name, now = hub.now() } = {}) {
  const keySet = new Set(keys || []);
  const reserved = [];
  const skipped = [];
  const nowIso = new Date(now).toISOString();
  await hub.withThread(destinationId, async () => {
    const dest = await hub.thread(destinationId);
    const check = await eligibility(hub, dest);
    if (!check.eligible) {
      for (const key of keySet) skipped.push({ key, reason: check.reason });
      return;
    }
    dest._project_follow_pending ||= {};
    let changed = false;
    for (const key of keySet) {
      const entry = dest._project_follow_pending[key];
      if (!entry || entry.status !== 'pending') {
        skipped.push({ key, reason: entry ? `status_${entry.status}` : 'missing' });
        continue;
      }
      const followEntry = dest._project_follows?.[entry.source_thread_id];
      if (!followEntry || followEntry.generation !== entry.generation || followEntry.status !== 'active') {
        skipped.push({ key, reason: 'inactive_generation' });
        continue;
      }
      const source = await hub.threadSnapshot(entry.source_thread_id).catch(() => null);
      const srcCheck = await eligibility(hub, dest, source);
      if (!srcCheck.eligible) {
        skipped.push({ key, reason: srcCheck.reason });
        continue;
      }
      entry.status = 'reserved';
      entry.attempt_id = attempt_id;
      entry.session_name = session_name;
      entry.reserved_at = nowIso;
      reserved.push(structuredClone(entry));
      changed = true;
    }
    if (changed) {
      dest[ALLOW_FOLLOW_WRITE] = true;
      await hub.save(dest);
    }
  });
  return { reserved, skipped };
}

/**
 * Mark a reserved attempt as uncertain (pinned to originating session).
 */
async function markUncertain(hub, destinationId, attemptId, { now = hub.now() } = {}) {
  let updated = 0;
  await hub.withThread(destinationId, async () => {
    const dest = await hub.thread(destinationId);
    dest._project_follow_pending ||= {};
    for (const entry of Object.values(dest._project_follow_pending)) {
      if (entry && entry.attempt_id === attemptId && entry.status === 'reserved') {
        entry.status = 'uncertain';
        entry.uncertain_at = new Date(now).toISOString();
        updated += 1;
      }
    }
    if (updated > 0) {
      dest[ALLOW_FOLLOW_WRITE] = true;
      await hub.save(dest);
    }
  });
  return updated;
}

/**
 * Settle a reserved or uncertain attempt atomically as 'delivered' or 'unsent'.
 */
async function settleAttempt(hub, destinationId, attemptId, { outcome, now = hub.now() } = {}) {
  const nowIso = new Date(now).toISOString();
  let settled = 0;
  let needsDelivery = false;
  await hub.withThread(destinationId, async () => {
    const dest = await hub.thread(destinationId);
    dest._project_follows ||= {};
    dest._project_follow_pending ||= {};
    for (const [key, entry] of Object.entries(dest._project_follow_pending)) {
      if (!entry || entry.attempt_id !== attemptId) continue;
      if (!['reserved', 'uncertain'].includes(entry.status)) continue;
      settled += 1;
      const followEntry = dest._project_follows[entry.source_thread_id];
      if (outcome === 'delivered') {
        if (followEntry && followEntry.generation === entry.generation) {
          appendRecentFact(followEntry, entry, nowIso);
        }
        delete dest._project_follow_pending[key];
      } else if (outcome === 'unsent') {
        if (followEntry && followEntry.generation === entry.generation && followEntry.status === 'active') {
          entry.status = 'pending';
          delete entry.attempt_id;
          delete entry.session_name;
          delete entry.reserved_at;
          delete entry.uncertain_at;
          entry.retry_count = (entry.retry_count || 0) + 1;
          const backoff = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * (2 ** Math.min(entry.retry_count - 1, 4)));
          entry.next_retry_at = new Date(now + backoff).toISOString();
          needsDelivery = true;
        } else {
          delete dest._project_follow_pending[key];
        }
      }
    }
    if (settled > 0) {
      dest[ALLOW_FOLLOW_WRITE] = true;
      await hub.save(dest);
    }
  });
  if (needsDelivery) scheduleDelivery(hub, destinationId);
  return { settled, needsDelivery };
}

/**
 * Reconcile a single source thread's journal and lifecycle state into all destinations following it.
 */
async function reconcileSource(hub, sourceId, { allThreadsSnapshot } = {}) {
  if (!hub || hub.closed || !sourceId) return;
  const threads = allThreadsSnapshot || await hub.allThreads();
  const source = threads.find((t) => t.id === sourceId) || await hub.threadSnapshot(sourceId).catch(() => null);
  const destinations = threads.filter(
    (t) => t.project_lead && !t.archived && !t.handed_off && t._project_follows?.[sourceId],
  );
  if (!destinations.length) return;

  const [settingsValue, registry] = await Promise.all([require('./settings.js').load(hub), hub.machines()]);
  const now = hub.now();
  const nowIso = new Date(now).toISOString();
  const toScheduleDelivery = [];

  for (const destSnap of destinations) {
    let shouldSchedule = false;
    await hub.withThread(destSnap.id, async () => {
      const dest = await hub.thread(destSnap.id).catch(() => null);
      if (!dest) return;
      const followEntry = dest._project_follows?.[sourceId];
      if (!followEntry || !['active', 'paused'].includes(followEntry.status)) return;

      dest._project_follow_pending ||= {};
      let changed = false;

      if (!source) {
        followEntry.status = 'retired';
        followEntry.retire_reason = 'deleted';
        followEntry.unfollowed_at = nowIso;
        followEntry.updated_at = nowIso;
        delete followEntry.pause_reason;
        cancelUnreserved(dest, sourceId, followEntry.generation, 'deleted', now);
        changed = true;
      } else {
        const check = await eligibility(hub, dest, source, { settingsValue, registry });
        if (!check.eligible) {
          if (check.reason === 'handoff_in_flight') {
            if (followEntry.status !== 'paused') {
              followEntry.status = 'paused';
              followEntry.pause_reason = 'handoff_in_flight';
              followEntry.updated_at = nowIso;
              changed = true;
            }
          } else {
            followEntry.status = 'retired';
            followEntry.retire_reason = ['archived', 'handed_off'].includes(check.reason) ? check.reason : 'project_changed';
            followEntry.unfollowed_at = nowIso;
            followEntry.updated_at = nowIso;
            delete followEntry.pause_reason;
            cancelUnreserved(dest, sourceId, followEntry.generation, followEntry.retire_reason, now);
            changed = true;
          }
        } else {
          if (followEntry.status === 'paused' && followEntry.pause_reason === 'handoff_in_flight') {
            followEntry.status = 'active';
            delete followEntry.pause_reason;
            followEntry.updated_at = nowIso;
            changed = true;
          }
          const facts = source._project_follow_journal?.facts || [];
          const observedSeq = followEntry.observed_through_seq || 0;
          const fresh = facts
            .filter((f) => f.seq > observedSeq)
            .sort((a, b) => a.seq - b.seq);
          for (const fact of fresh) {
            const pKey = pendingKey(sourceId, followEntry.generation, fact.fact_id);
            const alreadyRecent = (followEntry.recent_facts || []).some((r) => r.fact_id === fact.fact_id);
            if (!dest._project_follow_pending[pKey] && !alreadyRecent) {
              dest._project_follow_pending[pKey] = {
                key: pKey,
                source_thread_id: sourceId,
                generation: followEntry.generation,
                fact_id: fact.fact_id,
                seq: fact.seq,
                category: fact.category,
                at: fact.at,
                label: fact.label,
                ...(fact.card_id ? { card_id: fact.card_id } : {}),
                ...(fact.card_kind ? { card_kind: fact.card_kind } : {}),
                ...(fact.reason ? { reason: fact.reason } : {}),
                ...(fact.blocker_type ? { blocker_type: fact.blocker_type } : {}),
                ...(fact.session ? { session: fact.session } : {}),
                ...(fact.milestone ? { milestone: fact.milestone } : {}),
                status: 'pending',
                retry_count: 0,
              };
              shouldSchedule = true;
            }
            if (fact.seq > followEntry.observed_through_seq) {
              followEntry.observed_through_seq = fact.seq;
            }
            followEntry.updated_at = nowIso;
            changed = true;
          }
        }
      }

      if (changed) {
        dest[ALLOW_FOLLOW_WRITE] = true;
        await hub.save(dest);
      }
    });
    if (shouldSchedule) toScheduleDelivery.push(destSnap.id);
  }

  for (const destId of toScheduleDelivery) {
    scheduleDelivery(hub, destId);
  }
}

/**
 * Compact source facts ONLY when we have durable proof from allThreads that
 * those facts are outside every active/paused destination's intake range.
 */
async function compactSourceFacts(hub, sourceId) {
  if (!hub || hub.closed || !sourceId) return false;
  let threads;
  try {
    threads = await hub.allThreads();
  } catch {
    return false;
  }
  const activeFollows = [];
  for (const t of threads) {
    if (!t.project_lead || t.archived || t.handed_off) continue;
    const f = t._project_follows?.[sourceId];
    if (f && ['active', 'paused'].includes(f.status)) activeFollows.push(f);
  }

  let compacted = false;
  await hub.withThread(sourceId, async () => {
    const source = await hub.thread(sourceId).catch(() => null);
    const journal = source?._project_follow_journal;
    if (!journal || !Array.isArray(journal.facts) || !journal.facts.length) return;

    const minObserved = activeFollows.length
      ? Math.min(...activeFollows.map((f) => Number(f.observed_through_seq) || 0))
      : journal.seq;
    if (minObserved <= (journal.compacted_before_seq || 0)) return;

    const kept = journal.facts.filter((f) => f.seq > minObserved);
    if (kept.length === journal.facts.length) return;
    journal.facts = kept;
    journal.compacted_before_seq = minObserved;
    source[ALLOW_FOLLOW_WRITE] = true;
    await hub.save(source);
    compacted = true;
  });
  return compacted;
}

/**
 * Reconcile all followed sources from disk (used at hub startup and background retry).
 */
async function reconcileAll(hub, { startup = false } = {}) {
  if (!hub || hub.closed) return;
  const threads = await hub.allThreads();
  const followedSourceIds = new Set();
  const deliveryTargets = new Set();

  for (const t of threads) {
    if (!t.project_lead || t.archived || t.handed_off) continue;
    for (const [sourceId, followEntry] of Object.entries(t._project_follows || {})) {
      if (['active', 'paused'].includes(followEntry.status)) followedSourceIds.add(sourceId);
    }
    if (Object.keys(t._project_follow_pending || {}).length > 0) {
      deliveryTargets.add(t.id);
    }
  }

  for (const sourceId of followedSourceIds) {
    if (hub.closed) return;
    await reconcileSource(hub, sourceId, { allThreadsSnapshot: threads });
  }
  for (const destId of deliveryTargets) {
    if (hub.closed) return;
    scheduleDelivery(hub, destId);
  }
  if (!startup) {
    for (const sourceId of followedSourceIds) {
      if (hub.closed) return;
      const src = threads.find((t) => t.id === sourceId);
      if ((src?._project_follow_journal?.facts?.length || 0) > COMPACT_THRESHOLD) {
        await compactSourceFacts(hub, sourceId).catch(() => {});
      }
    }
  }
}

function scheduleReconcile(hub, sourceId) {
  if (!hub || hub.closed || !sourceId) return;
  hub._projectFollowOps ||= new Set();
  hub._projectFollowScheduled ||= new Set();
  if (hub._projectFollowScheduled.has(sourceId)) return;
  hub._projectFollowScheduled.add(sourceId);
  const timer = setImmediate(() => {
    hub._projectFollowScheduled.delete(sourceId);
    if (hub.closed) return;
    const work = reconcileSource(hub, sourceId)
      .catch(() => {})
      .finally(() => hub._projectFollowOps?.delete(work));
    hub._projectFollowOps.add(work);
  });
  if (typeof timer.unref === 'function') timer.unref();
}

function afterThreadWrite(hub, thread, meta = {}) {
  if (!hub || hub.closed || !thread?.id) return;
  if (thread.project_lead) {
    if (Object.keys(thread._project_follow_pending || {}).length > 0) {
      const timer = setImmediate(() => {
        if (!hub.closed) scheduleDelivery(hub, thread.id);
      });
      if (typeof timer.unref === 'function') timer.unref();
    }
    return;
  }
  if (!thread.assistant) {
    scheduleReconcile(hub, thread.id);
  }
}

function onThreadDelete(hub, id) {
  if (!hub || hub.closed || !id) return;
  scheduleReconcile(hub, id);
}

async function whenIdle(hub) {
  if (!hub?._projectFollowOps) return;
  await Promise.allSettled([...hub._projectFollowOps]);
}

module.exports = {
  PRIVATE_KEYS,
  HISTORY_LIMIT,
  deriveSourceFacts,
  eligibility,
  follow,
  unfollow,
  list,
  followHistory,
  reservePending,
  markUncertain,
  settleAttempt,
  cancelUnreserved,
  reconcileSource,
  reconcileAll,
  compactSourceFacts,
  scheduleReconcile,
  afterThreadWrite,
  onThreadDelete,
  whenIdle,
};
