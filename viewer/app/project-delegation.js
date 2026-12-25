'use strict';

const crypto = require('node:crypto');
const { appError } = require('./state.js');
const { currentDone } = require('./cards.js');
const { resolveThreadStatus } = require('./status.js');
const completion = require('./completion-merges.js');
const projectLead = require('./project-lead.js');
const projectFollow = require('./project-follow.js');

const TARGET_FINISHES = Object.freeze([
  'plan_ready',
  'plan_approved',
  'pr_built',
  'merged_done',
  'custom',
]);

const DEFAULT_LABELS = Object.freeze({
  plan_ready: 'Plan ready for review',
  plan_approved: 'Approved plan',
  pr_built: 'Built PR',
  merged_done: 'Merged / done',
});

const VALID_STOP_REASONS = new Set(['user_stop', 'lead_stop', 'finish_reached', 'schedule_cancelled']);
const VALID_ORIGINS = new Set(['chat', 'schedule']);
const MAX_LABEL_LEN = 120;
const MAX_BOUNDARY_LEN = 300;

function isSingleLine(str) {
  return !/[\r\n]/.test(str);
}

function normalizeTarget({ target_finish, target_finish_label, boundary_note } = {}) {
  if (typeof target_finish !== 'string' || !TARGET_FINISHES.includes(target_finish)) {
    throw appError(400, 'invalid target_finish');
  }

  let label;
  if (target_finish_label === undefined || target_finish_label === null) {
    if (target_finish === 'custom') {
      throw appError(400, 'custom target_finish requires target_finish_label');
    }
    label = DEFAULT_LABELS[target_finish];
  } else {
    if (typeof target_finish_label !== 'string') {
      throw appError(400, 'target_finish_label must be a string');
    }
    const trimmed = target_finish_label.trim();
    if (!isSingleLine(trimmed)) {
      throw appError(400, 'target_finish_label must be a single line');
    }
    if (!trimmed) {
      if (target_finish === 'custom') {
        throw appError(400, 'custom target_finish requires target_finish_label');
      }
      label = DEFAULT_LABELS[target_finish];
    } else {
      if (trimmed.length > MAX_LABEL_LEN) {
        throw appError(400, `target_finish_label must be at most ${MAX_LABEL_LEN} characters`);
      }
      label = trimmed;
    }
  }

  let note = null;
  if (boundary_note !== undefined && boundary_note !== null) {
    if (typeof boundary_note !== 'string') {
      throw appError(400, 'boundary_note must be a string');
    }
    const trimmed = boundary_note.trim();
    if (!isSingleLine(trimmed)) {
      throw appError(400, 'boundary_note must be a single line');
    }
    if (trimmed.length > MAX_BOUNDARY_LEN) {
      throw appError(400, `boundary_note must be at most ${MAX_BOUNDARY_LEN} characters`);
    }
    note = trimmed || null;
  }

  return {
    target_finish,
    target_finish_label: label,
    boundary_note: note,
  };
}

function isFinishSatisfied(source, planStatus, target_finish) {
  if (!source) return false;
  if (target_finish === 'custom') return false;

  const cards = require('./rounds.js').currentCards(source);
  const hasOpenApproval = cards.some(
    (c) => c.kind === 'approval' && !c.replaced && !c.retracted_at && !c.answered,
  );
  const hasStartBuildingApproval = cards.some((c) => projectFollow.isStartBuildingApprovalCard(c));
  const activeDone = Boolean(currentDone(source));
  const isPackageFinished = Boolean(source.package?.finished_at && !source.package?.stopped_at);
  const resolved = resolveThreadStatus(source, planStatus);
  const isMerged = Boolean(resolved.merged || completion.isMerged(source) || isPackageFinished);

  if (target_finish === 'merged_done') {
    return isMerged;
  }
  if (target_finish === 'pr_built') {
    return Boolean(activeDone || isMerged);
  }
  const pastPlanning = Boolean(
    hasStartBuildingApproval
    || ['implementing', 'verifying', 'done'].includes(planStatus)
    || ['building', 'verifying', 'verified', 'done', 'merged'].includes(resolved.key)
    || activeDone
    || isMerged,
  );
  if (target_finish === 'plan_approved') {
    return pastPlanning;
  }
  if (target_finish === 'plan_ready') {
    return Boolean(
      hasOpenApproval
      || planStatus === 'approved'
      || resolved.key === 'ready'
      || pastPlanning,
    );
  }
  return false;
}

function isRecordActive(d) {
  return Boolean(d && d.status === 'active');
}

function effectiveLimitPausedAt(dest, d) {
  if (!isRecordActive(d) || !d.limit_paused_at) return null;
  if (!dest) return d.limit_paused_at;
  const budget = pairBudget(dest, d.thread_id);
  const pausedMs = Date.parse(d.limit_paused_at) || 0;
  return budget && pausedMs > budget.resetAt ? d.limit_paused_at : null;
}

function reconcileLimitPauses(dest) {
  if (!dest?.project_lead || !dest._project_delegations || typeof dest._project_delegations !== 'object') return false;
  let changed = false;
  for (const d of Object.values(dest._project_delegations)) {
    if (isRecordActive(d) && d.limit_paused_at != null && effectiveLimitPausedAt(dest, d) === null) {
      d.limit_paused_at = null;
      changed = true;
    }
  }
  return changed;
}

function publicDelegationRow(d, source = null, dest = null) {
  if (!d) return null;
  const limitPausedAt = effectiveLimitPausedAt(dest, d);
  return {
    delegation_id: d.delegation_id,
    thread_id: d.thread_id,
    ...(source?.title ? { thread_title: source.title } : {}),
    status: d.status,
    target_finish: d.target_finish,
    target_finish_label: d.target_finish_label,
    boundary_note: d.boundary_note ?? null,
    origin: d.origin,
    schedule_id: d.schedule_id ?? null,
    follow_generation: d.follow_generation,
    activated_at: d.activated_at,
    updated_at: d.updated_at,
    ended_at: d.ended_at ?? null,
    end_reason: d.end_reason ?? null,
    limit_paused_at: limitPausedAt,
  };
}

function activeDelegation(dest, sourceId) {
  const d = dest?._project_delegations?.[sourceId];
  return isRecordActive(d) ? d : null;
}

function activeDelegationFor(dest, sourceId, delegationId = null) {
  const d = activeDelegation(dest, sourceId);
  if (!d) return null;
  if (delegationId && d.delegation_id !== delegationId) return null;
  return d;
}

function isActive(dest, sourceId) {
  return Boolean(activeDelegation(dest, sourceId));
}

function isDelegationActive(dest, sourceId, delegationId) {
  return Boolean(delegationId && activeDelegationFor(dest, sourceId, delegationId));
}

function list(dest) {
  const map = dest?._project_delegations;
  if (!map || typeof map !== 'object') return [];
  return Object.values(map)
    .filter(Boolean)
    .map((d) => publicDelegationRow(d, null, dest))
    .sort((a, b) =>
      String(b.activated_at || '').localeCompare(String(a.activated_at || ''))
      || String(b.updated_at || '').localeCompare(String(a.updated_at || ''))
      || String(a.thread_id || '').localeCompare(String(b.thread_id || '')));
}

function cleanupDelegationPending(dest, sourceId, delegationId = null) {
  const pendingMap = dest?._project_follow_pending;
  if (!pendingMap || typeof pendingMap !== 'object') return 0;
  let changed = 0;
  for (const [key, entry] of Object.entries(pendingMap)) {
    if (!entry || entry.source_thread_id !== sourceId) continue;
    if (entry.delegation_only !== true && !(delegationId && entry.delegation_id === delegationId)) continue;
    if (entry.status === 'pending') {
      delete pendingMap[key];
      changed += 1;
    } else if (entry.status === 'reserved' || entry.status === 'uncertain') {
      if (!entry.cancelled_by_stop) {
        entry.cancelled_by_stop = true;
        changed += 1;
      }
    }
  }
  return changed;
}

function onFollowRetired(dest, sourceId, reason, nowIso) {
  const delegation = activeDelegation(dest, sourceId);
  if (!delegation) return false;
  const effectiveNowIso = nowIso || new Date().toISOString();
  delegation.status = 'retired';
  delegation.end_reason = reason;
  delegation.ended_at = effectiveNowIso;
  delegation.updated_at = effectiveNowIso;
  delegation.limit_paused_at = null;
  cleanupDelegationPending(dest, sourceId, delegation.delegation_id);
  return true;
}

function stopScheduleInPlace(dest, delegation, nowIso) {
  if (!isRecordActive(delegation)) return false;
  delegation.status = 'stopped';
  delegation.ended_at = delegation.updated_at = nowIso;
  delegation.end_reason = 'schedule_cancelled';
  delegation.limit_paused_at = null;
  cleanupDelegationPending(dest, delegation.thread_id, delegation.delegation_id);
  return true;
}

function scheduleDeliveryAfterLock(hub, destId) {
  if (!hub || hub.closed || !destId) return;
  try {
    const delivery = hub.followDelivery || require('./project-follow-delivery.js');
    if (typeof delivery?.schedule === 'function') delivery.schedule(hub, destId);
  } catch (error) {
    if (error?.code !== 'MODULE_NOT_FOUND') throw error;
  }
}

async function delegate(hub, destId, sourceId, {
  target_finish,
  target_finish_label,
  boundary_note,
  origin = 'chat',
  schedule_id = null,
  nowIso,
  authorize,
} = {}) {
  let normalized = origin === 'schedule' && target_finish === undefined ? null : normalizeTarget({ target_finish, target_finish_label, boundary_note });
  if (!VALID_ORIGINS.has(origin)) {
    throw appError(400, 'invalid origin');
  }
  if (destId === sourceId) {
    throw appError(409, 'cannot delegate thread (special_thread)');
  }

  let result;
  await projectFollow.withFollowAndSourceLock(hub, destId, sourceId, async () => {
    const [dest, source] = await Promise.all([
      hub.thread(destId),
      hub.thread(sourceId).catch(() => null),
    ]);

    const check = await projectFollow.eligibility(hub, dest, source, { requireSource: true });
    if (!check.eligible) {
      if (check.reason === 'outside_project') {
        throw appError(403, 'that thread is in another project; ask your assistant');
      }
      if (check.reason === 'unopened_stub') {
        throw appError(409, 'cannot delegate an unopened stub; run open-stub first');
      }
      throw appError(409, `cannot delegate thread (${check.reason})`);
    }

    const scope = await authorize?.(dest);
    if (scope?.run || origin === 'schedule') {
      if (scope?.run) normalized = normalizeTarget(scope.run.threads.find(t => t.thread_id === sourceId));
      const active = activeDelegation(dest, sourceId);
      if (active) { result = { ok: true, already_active: true, delegation: publicDelegationRow(active, source, dest) }; return; }
      const isRemote = await require('./remote-plan.js').isRemote(hub, source).catch(() => false);
      const status = await require('./views.js').readStatus(source, { isRemote }).catch(() => source.last_status || null);
      if (isFinishSatisfied(source, status, normalized.target_finish) && projectFollow.collectOpenBaselineFacts(source, nowIso ? Date.parse(nowIso) : hub.now(), { includeDelegationOnly: true }).length === 0) {
        result = { ok: true, already_satisfied: true }; return;
      }
      if (Date.parse(dest.peer_pauses?.[sourceId]) > (Date.parse(dest.user_at) || 0)) throw appError(409, 'message limit paused until Collin writes');
      if (scope?.run) scope.run.must_report = true;
    } else if (origin === 'chat') {
      require('./project-schedule.js').clearStoppedInPlace(dest, sourceId);
    }
    const effectiveNowMs = nowIso ? Date.parse(nowIso) : hub.now();
    const effectiveNowIso = nowIso || new Date(effectiveNowMs).toISOString();

    const { follow } = projectFollow.ensureFollowActiveInPlace(dest, source, effectiveNowMs);

    dest._project_delegations ||= {};
    dest._project_follow_pending ||= {};
    const prev = dest._project_delegations[sourceId];
    const alreadyActive = isRecordActive(prev);

    const delegation = alreadyActive
      ? {
          ...prev,
          target_finish: normalized.target_finish,
          target_finish_label: normalized.target_finish_label,
          boundary_note: normalized.boundary_note,
          origin,
          schedule_id: origin === 'chat' ? null : schedule_id,
          follow_generation: follow.generation,
          updated_at: effectiveNowIso,
          budget_reset_at: effectiveNowIso,
          limit_paused_at: null,
        }
      : {
          delegation_id: crypto.randomUUID(),
          thread_id: sourceId,
          status: 'active',
          target_finish: normalized.target_finish,
          target_finish_label: normalized.target_finish_label,
          boundary_note: normalized.boundary_note,
          origin,
          schedule_id: schedule_id ?? null,
          follow_generation: follow.generation,
          activated_at: effectiveNowIso,
          updated_at: effectiveNowIso,
          ended_at: null,
          end_reason: null,
          budget_reset_at: effectiveNowIso,
          limit_paused_at: null,
        };

    dest._project_delegations[sourceId] = delegation;
    if (dest.peer_pauses && Object.hasOwn(dest.peer_pauses, sourceId)) {
      delete dest.peer_pauses[sourceId];
    }

    const isRemote = await require('./remote-plan.js').isRemote(hub, source).catch(() => false);
    const planStatus = await require('./views.js').readStatus(source, { isRemote }).catch(() => source.last_status || null);
    const baselineFacts = projectFollow.collectOpenBaselineFacts(source, effectiveNowMs, { includeDelegationOnly: true });
    const already_satisfied = isFinishSatisfied(source, planStatus, delegation.target_finish) && baselineFacts.length === 0;
    for (const fact of baselineFacts) {
      const pKey = `${sourceId}:${follow.generation}:del:${delegation.delegation_id}:${fact.key}`;
      const hasPendingSameFact = Object.values(dest._project_follow_pending).some(
        (e) => e
          && e.source_thread_id === sourceId
          && e.generation === follow.generation
          && e.fact_id === fact.fact_id
          && e.status === 'pending',
      );
      if (!dest._project_follow_pending[pKey] && !hasPendingSameFact) {
        dest._project_follow_pending[pKey] = {
          key: pKey,
          source_thread_id: sourceId,
          generation: follow.generation,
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
          ...(fact.kind ? { kind: fact.kind } : {}),
          baseline: true,
          delegation_only: true,
          delegation_id: delegation.delegation_id,
          status: 'pending',
          retry_count: 0,
        };
      }
    }


    projectFollow.authorizeFollowWrite(dest);
    await hub.save(dest);

    result = {
      ok: true,
      already_satisfied,
      delegation: publicDelegationRow(delegation, source, dest),
      follow: projectFollow.publicFollowSummary(follow, source, dest._project_follow_pending),
    };
  });

  scheduleDeliveryAfterLock(hub, destId);
  return result;
}

async function stop(hub, destId, sourceId, {
  reason = 'lead_stop',
  summary = null,
  nowIso,
  authorize,
} = {}) {
  if (!VALID_STOP_REASONS.has(reason)) {
    throw appError(400, 'invalid stop reason');
  }
  const trimmedSummary = typeof summary === 'string' ? summary.trim() : '';
  const sourceSnap = await hub.threadSnapshot(sourceId).catch(() => null);

  let result;
  await hub.withThread(destId, async () => {
    const dest = await hub.thread(destId);
    const delegation = dest._project_delegations?.[sourceId] || null;

    const scope = await authorize?.(dest, delegation);
    const effectiveNowIso = nowIso || new Date(hub.now()).toISOString();
    const mark = (reason === 'user_stop' || (reason === 'lead_stop' && !scope?.run)) && require('./project-schedule.js').markStoppedInPlace(dest, sourceId, effectiveNowIso);

    if (!isRecordActive(delegation)) {
      if (mark) { projectFollow.authorizeFollowWrite(dest); await hub.save(dest); }
      result = {
        ok: true,
        already_stopped: true,
        delegation: delegation ? publicDelegationRow(delegation, sourceSnap, dest) : null,
      };
      return;
    }

    delegation.status = reason === 'finish_reached' ? 'completed' : 'stopped';
    delegation.ended_at = effectiveNowIso;
    delegation.updated_at = effectiveNowIso;
    delegation.end_reason = reason;
    delegation.limit_paused_at = null;

    cleanupDelegationPending(dest, sourceId, delegation.delegation_id);

    if (reason === 'finish_reached' && trimmedSummary) {
      dest._project_lead_notices ||= [];
      dest._project_lead_notices.push({
        id: crypto.randomUUID(),
        ts: effectiveNowIso,
        kind: 'delegation_finished',
        thread_id: sourceId,
        thread_title: sourceSnap?.title || 'Untitled thread',
        target_finish_label: delegation.target_finish_label,
        summary: trimmedSummary,
      });
    }

    projectFollow.authorizeFollowWrite(dest);
    await hub.save(dest);

    result = {
      ok: true,
      already_stopped: false,
      delegation: publicDelegationRow(delegation, sourceSnap, dest),
    };
  });

  return result;
}

function stopFromUi(hub, destId, sourceId, opts = {}) {
  return stop(hub, destId, sourceId, { ...opts, reason: 'user_stop' });
}

// `threads`: polling rows the caller already scanned in this request. With them no hub-wide scan runs; rows that
// are not candidate project leads are skipped in memory, and candidates are still re-read fresh below.
async function publicForTarget(hub, targetId, { threads: given } = {}) {
  if (!hub || !targetId) return null;
  const target = await hub.threadSnapshot(targetId).catch(() => null);
  if (!target || target.archived || target.handed_off || target.project_lead || target.assistant) return null;
  // Chat rechecks this key several times per poll. Keep list ordering and
  // external-write detection without loading every archived transcript.
  const { POLLING_FACTS } = require('./polling.js');
  const threads = Array.isArray(given) ? given : hub.pollingThreads ? await hub.pollingThreads() : await hub.allThreads();
  const registry = await hub.machines().catch(() => null);
  const targetKey = registry ? await projectLead.identity(hub, registry, target.machine, target.project) : null;

  for (const row of threads) {
    if (!row.project_lead || row.archived || row.handed_off) continue;
    const facts = row[POLLING_FACTS];
    if (facts && !facts.projectLeadHandoffs?.drivingIds.includes(targetId)) continue;
    const t = hub.pollingThreads ? await hub.threadSnapshot(row.id).catch(error => {
      if (error.status !== 404) throw error;
      return null;
    }) : row;
    if (!t?.project_lead || t.archived || t.handed_off) continue;
    const d = activeDelegation(t, targetId);
    if (!d) continue;
    if (targetKey) {
      const plKey = await projectLead.identity(hub, registry, t.machine, t.project);
      if (plKey !== targetKey) continue;
    } else if (t.machine !== target.machine || t.project !== target.project) {
      continue;
    }
    return {
      project_lead_thread_id: t.id,
      delegation_id: d.delegation_id,
      status: 'active',
      target_finish: d.target_finish,
      target_finish_label: d.target_finish_label,
      boundary_note: d.boundary_note ?? null,
      activated_at: d.activated_at,
      updated_at: d.updated_at,
      origin: d.origin,
    };
  }
  return null;
}

function cacheKeyOf(info) {
  if (!info) return '';
  return `${info.delegation_id}|${info.updated_at || info.activated_at || ''}|${info.status}`;
}

async function cacheKeyForTarget(hub, targetId, options) {
  return cacheKeyOf(await publicForTarget(hub, targetId, options));
}

function pairBudget(dest, targetId) {
  const d = activeDelegation(dest, targetId);
  if (!d) return null;
  const resetAt = Math.max(
    Date.parse(dest.user_at) || 0,
    Date.parse(d.budget_reset_at) || 0,
    Date.parse(d.activated_at) || 0,
  );
  return { resetAt };
}

function markLimitPaused(dest, targetId, nowIso) {
  const d = activeDelegation(dest, targetId);
  if (!d) return false;
  d.limit_paused_at = nowIso || new Date().toISOString();
  return true;
}

function clearLimitPaused(dest, targetId) {
  const d = activeDelegation(dest, targetId);
  if (!d || d.limit_paused_at == null) return false;
  d.limit_paused_at = null;
  return true;
}

module.exports = {
  TARGET_FINISHES,
  DEFAULT_LABELS,
  normalizeTarget,
  stopScheduleInPlace,
  isFinishSatisfied,
  delegate,
  stop,
  stopFromUi,
  list,
  isActive,
  isDelegationActive,
  activeDelegation,
  activeDelegationFor,
  onFollowRetired,
  publicForTarget,
  cacheKeyOf,
  cacheKeyForTarget,
  pairBudget,
  effectiveLimitPausedAt,
  reconcileLimitPauses,
  markLimitPaused,
  clearLimitPaused,
};
