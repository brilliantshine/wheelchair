'use strict';

const crypto = require('node:crypto');
const connectors = require('../../connectors');
const { addCard } = require('./cards.js');
const { isMultiRepoThread, primaryRepo } = require('./multi-repo.js');
const projectLead = require('./project-lead.js');
const usage = require('./usage.js');
const balancer = require('./balancer.js');
const leadInput = require('./lead-input.js');

const FALLBACK_WAIT_MS = 3_600_000;
const NEEDS_TITLE = 'Model recovery paused';
const NEEDS_REASON = 'lead_recovery_failed';

function isDowngradedModel(target, model) {
  const pattern = connectors.byProvider(target?.provider)?.leadRecoveryFallbackPattern;
  return !!pattern && typeof model === 'string' && new RegExp(pattern, 'i').test(model.trim());
}

function isProtectedLead(target) {
  return Boolean(
    target
    && target.role === 'lead'
    && connectors.byProvider(target.provider)?.leadRecoveryFallbackPattern
    && target.model
    && !isDowngradedModel(target, target.model),
  );
}

function sessionProject(thread) {
  if (thread.assistant) return { assistant: true };
  const primary = primaryRepo(thread);
  const projectDir = primary?.path || thread.project;
  return {
    project: projectDir ? require('node:path').basename(projectDir) : undefined,
    project_dir: projectDir,
    ...(isMultiRepoThread(thread) ? { multi_repo: { id: thread.multi_repo.id, primary: thread.multi_repo.primary, repos: thread.multi_repo.repos.map(({ alias, path }) => ({ alias, path })) } } : {}),
    ...(thread.project_lead ? { project_lead: true } : {}),
  };
}

function isConfirmedAssignment(target, payload) {
  if (!payload || payload.model !== target.model) return false;
  const expectedEffort = target.effort || target.source_effort || null;
  if (expectedEffort) return payload.effort === expectedEffort;
  return payload.effort !== undefined;
}

function futureIso(iso, now) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > now ? new Date(ms).toISOString() : null;
}

function fallbackWaitIso(now = Date.now()) {
  return new Date(now + FALLBACK_WAIT_MS).toISOString();
}

function ordinaryResetFromReading(reading, now) {
  if (!reading) return null;
  const direct = futureIso(reading.limited_until, now);
  if (direct) return direct;
  const windows = ['five_hour', 'week'].map((k) => reading[k]).filter(Boolean);
  const exhausted = windows
    .filter((w) => w.used >= 100)
    .map((w) => futureIso(w.resets_at, now))
    .filter(Boolean)
    .sort();
  if (exhausted.length) return exhausted[0];
  const anyReset = windows
    .map((w) => futureIso(w.resets_at, now))
    .filter(Boolean)
    .sort();
  return anyReset[0] || null;
}

// `hitAt` is when the limit was hit. A late event may name a reset that has passed since: that
// limit is over, and must not be mistaken for one whose reset is unknown.
async function resolveOrdinaryLimit(hub, accountId, reading, hitAt) {
  const now = hub.now?.() ?? Date.now();
  const since = Number.isFinite(hitAt) ? Math.min(hitAt, now) : now;
  if (reading?.quota_bucket === 'ordinary') {
    const direct = ordinaryResetFromReading(reading, since);
    if (direct) return { limitedUntil: direct, quotaBucket: 'ordinary' };
  }
  if (typeof usage.recoveryReading === 'function' && accountId) {
    const persisted = await usage.recoveryReading(hub, accountId);
    const fromPersisted = ordinaryResetFromReading(persisted, since);
    if (fromPersisted) return { limitedUntil: fromPersisted, quotaBucket: 'ordinary' };
  }
  return { limitedUntil: fallbackWaitIso(now), quotaBucket: null };
}

async function recordSourceLimit(hub, thread, accountId, at, reading) {
  const { limitedUntil, quotaBucket } = await resolveOrdinaryLimit(hub, accountId, reading);
  if (typeof usage.recordRecoveryLimit === 'function' && accountId) {
    await usage.recordRecoveryLimit(hub, {
      account: accountId,
      machine: thread.machine,
      at: at || new Date().toISOString(),
      limited_until: limitedUntil,
      ...(quotaBucket === 'ordinary' ? { quota_bucket: 'ordinary' } : {}),
    });
  }
  return limitedUntil;
}

function lastConfirmedSwitchEffort(target, evidence) {
  const ls = target.last_switch;
  if (!ls?.confirmed || !ls.effort || !evidence?.account || evidence.generation == null) return null;
  if (ls.to && ls.to !== evidence.account) return null;
  if (ls.dest_generation != null && ls.dest_generation !== evidence.generation) return null;
  return ls.effort;
}

function resolveRecoveryEffort(target, evidence, { allowLastSwitch = false } = {}) {
  if (target.effort) return target.effort;
  if (evidence?.launch_effort) return evidence.launch_effort;
  if (allowLastSwitch) {
    const confirmedEffort = lastConfirmedSwitchEffort(target, evidence);
    if (confirmedEffort) return confirmedEffort;
  }
  if (evidence?.source_effort) return evidence.source_effort;
  if (target.source_effort) return target.source_effort;
  if (target.recovery?.effort) return target.recovery.effort;
  return null;
}

function continuationText({ from, to, model, effort, reassess }) {
  const action = reassess || from === to
    ? 'was relaunched on the same account'
    : 'was moved to another account';
  const base = reassess
    ? `[wc:context switch] This conversation ${action} and restored to ${model}`
    : `[wc:context switch] Your account hit its usage limit and Codex switched to a reserve model, so this conversation ${action} and restored to ${model}`;
  if (!effort) {
    return `${base}; Codex chose the default effort because a source effort was unavailable. Carry on from where you stopped.`;
  }
  return `${base} with ${effort} effort. Carry on from where you stopped.`;
}

function resolveNeedsCard(thread, target, by = 'app') {
  const cardId = target.recovery?.needs_card;
  if (!cardId) return;
  const card = (thread.cards || []).find((c) => c.id === cardId);
  if (card && !card.answered) {
    card.answered = true;
    card.resolved_by = by;
    card.resolved_at = new Date().toISOString();
  }
  if (target.recovery) target.recovery.needs_card = null;
}

function upsertFailureCard(thread, target, errorText) {
  const body = `Could not restore ${target.recovery?.model || target.model} (${errorText}). Messages remain paused while Wheelchair retries.`;
  const existingId = target.recovery?.needs_card;
  const existing = existingId ? (thread.cards || []).find((c) => c.id === existingId && !c.answered) : null;
  if (existing) {
    existing.body = body;
    return existing.id;
  }
  const card = addCard(
    thread,
    { kind: 'needs', title: NEEDS_TITLE, reason: NEEDS_REASON, body },
    { system: true, session: target.name },
  );
  if (target.recovery) target.recovery.needs_card = card.id;
  return card.id;
}

function clearOnStop(thread, target) {
  if (!target) return;
  resolveNeedsCard(thread, target, 'app');
  delete target.recovery;
  delete target.switching;
  delete target.active_submit_id;
}

function confirmDestinationFromEvidence(thread, target, evidence) {
  if (!target?.recovery?.reassess_destination || !evidence) return false;
  if (!evidenceMatchesActivePane(target, evidence)) return false;
  if (evidence.model !== target.model) return false;
  const expectedEffort = target.effort || target.recovery.effort || target.source_effort || null;
  if (expectedEffort && evidence.effort !== expectedEffort) return false;
  if (evidence.effort) target.source_effort = evidence.effort;
  if (target.last_switch) {
    target.last_switch.confirmed = true;
    target.last_switch.model = evidence.model;
    if (evidence.effort !== undefined) target.last_switch.effort = evidence.effort;
  }
  resolveNeedsCard(thread, target, 'app');
  delete target.recovery;
  delete target.limited_until;
  return true;
}

function evidenceMatchesActivePane(target, evidence) {
  if (!evidence || !evidence.account || evidence.generation == null) return false;
  if (!target.account || evidence.account !== target.account) return false;
  if (target.pane_generation != null && evidence.generation !== target.pane_generation) return false;
  return true;
}

function evidenceMatchesSwitching(target, evidence) {
  if (!target.switching || !evidence || !evidence.account || evidence.generation == null) return false;
  const sw = target.switching;
  const swFrom = sw.from || target.account;
  if (!swFrom || evidence.account !== swFrom) return false;
  if (sw.source_generation == null || evidence.generation !== sw.source_generation) return false;
  return true;
}

function evidenceMatchesLastSwitch(target, evidence) {
  if (!target.last_switch || !evidence || !evidence.account || evidence.generation == null) return false;
  const ls = target.last_switch;
  if (!ls.from || evidence.account !== ls.from) return false;
  if (ls.source_generation == null || evidence.generation !== ls.source_generation) return false;
  return true;
}

async function beginHold(hub, thread, target, {
  source,
  since,
  generation,
  effort,
  retryAt,
  reassessDestination = false,
}) {
  if (effort) target.source_effort = effort;
  if (target.recovery) {
    if (effort && !target.recovery.effort) target.recovery.effort = effort;
    if (target.recovery.reassess_destination && !reassessDestination) {
      target.recovery.reassess_destination = false;
      target.recovery.source = source;
      target.recovery.since = since;
      if (retryAt) target.recovery.retry_at = retryAt;
    }
    return;
  }
  target.recovery = {
    id: crypto.randomUUID(),
    source: reassessDestination ? null : source,
    since: since || new Date().toISOString(),
    model: target.model,
    effort: effort || null,
    source_generation: generation ?? target.pane_generation ?? null,
    retry_at: retryAt || null,
    reassess_destination: Boolean(reassessDestination),
    attempt: null,
    needs_card: null,
  };
  if (retryAt && !reassessDestination) target.limited_until = retryAt;
}

async function handleDowngradeEvent(hub, thread, target, payload, receivedAt) {
  const evidence = payload.model_evidence;
  if (!isProtectedLead(target) || !evidence || !isDowngradedModel(target, evidence.model)) return false;

  if (payload.structured_stop) {
    if (!evidenceMatchesActivePane(target, evidence)) return false;
    const effort = resolveRecoveryEffort(target, evidence, { allowLastSwitch: true });
    if (effort) target.source_effort = effort;
    // Compare the verified original assignment once, independently of quota settlement.
    // The managed-generation completion fence suppresses subsequent observations.
    target.structured_model_reassessment = {
      model: evidence.model,
      effort: evidence.effort ?? null,
      expected_model: target.model,
      expected_effort: effort,
      model_matches: evidence.model === target.model,
      effort_matches: effort && evidence.effort ? evidence.effort === effort : null,
      account: evidence.account,
      pane_generation: evidence.generation,
      turn_generation: payload.generation ?? null,
      at: receivedAt,
    };
    const limit = payload.reading?.limited_until;
    // A recovered limit owns reset. A completed turn can only pause subsequent work.
    if (!payload.quota_interrupted || !(Date.parse(limit) > Date.now()) || payload.recovered || target.switching) return false;
    if (target.pane_generation == null) target.pane_generation = evidence.generation;
    await beginHold(hub, thread, target, {
      source: evidence.account,
      since: payload.reading.at,
      generation: evidence.generation,
      effort,
      retryAt: null,
      reassessDestination: false,
    });
    if (!target.recovery.attempt) {
      target.limited_until = limit;
      target.limit_resume = true;
    }
    return true;
  }

  if (target.switching) {
    if (evidenceMatchesSwitching(target, evidence)) {
      const effort = resolveRecoveryEffort(target, evidence, {
        allowLastSwitch: target.last_switch?.dest_generation != null && target.last_switch.dest_generation === evidence.generation,
      });
      if (effort) target.source_effort = effort;
      const from = target.switching.from || target.account;
      const retryAt = await recordSourceLimit(hub, thread, from, receivedAt, payload.reading);
      target.switching.downgrade_evidence = {
        ...evidence,
        at: receivedAt,
        effort,
        reading: payload.reading || null,
        retry_at: retryAt,
      };
      return true;
    }
    return false;
  }

  if (evidenceMatchesLastSwitch(target, evidence)) {
    const ls = target.last_switch;
    const effort = resolveRecoveryEffort(target, evidence, { allowLastSwitch: false });
    await recordSourceLimit(hub, thread, ls.from, receivedAt, payload.reading);
    const stillConfirmed = Boolean(
      ls.confirmed
      && ls.model === target.model
      && (!effort || ls.effort === effort),
    );
    if (stillConfirmed) {
      // Destination is already running the confirmed assignment; close out old evidence.
      return true;
    }
    ls.confirmed = false;
    await beginHold(hub, thread, target, {
      source: null,
      since: receivedAt,
      generation: target.pane_generation ?? ls.dest_generation ?? null,
      effort,
      retryAt: null,
      reassessDestination: true,
    });
    return true;
  }

  if (!evidenceMatchesActivePane(target, evidence)) {
    return false;
  }

  if (target.pane_generation == null && evidence.generation != null) {
    target.pane_generation = evidence.generation;
  }
  const effort = resolveRecoveryEffort(target, evidence, { allowLastSwitch: true });
  const source = evidence.account;
  const limit = await recordSourceLimit(hub, thread, source, receivedAt, payload.reading);
  await beginHold(hub, thread, target, {
    source,
    since: receivedAt,
    generation: evidence.generation,
    effort,
    retryAt: null,
    reassessDestination: false,
  });
  // Store the ordinary limit on target.limited_until only if we don't have an active attempt;
  // tick() will immediately try chooseRecovery for an alternate account if one is eligible.
  if (!target.recovery.attempt) target.limited_until = limit;
  return true;
}

function markSubmittedSent(thread, target, entry, at = new Date().toISOString()) {
  target.reconciled_submit_ids ||= [];
  if (entry.submit_id && target.reconciled_submit_ids.includes(entry.submit_id)) return false;
  if (entry.submit_id && (thread.sent || []).some((s) => s.submit_id === entry.submit_id)) {
    target.reconciled_submit_ids = [...target.reconciled_submit_ids, entry.submit_id].slice(-500);
    return false;
  }
  if (entry.submit_id) target.reconciled_submit_ids = [...target.reconciled_submit_ids, entry.submit_id].slice(-500);
  if (entry.source !== 'consultation') {
    const renderedText = entry._file_delivery ? entry.text : entry._lead_input?.text ?? entry.text;
    const styleVer = entry._lead_input?.style_version;
    if (styleVer != null && (target.style_version ?? 0) < styleVer) {
      target.style_version = styleVer;
    }
    thread.sent ||= [];
    require('./peer-log.js').received(thread, entry, at);
    thread.sent.push({
      to: target.name,
      text: renderedText,
      source: entry.source,
      ...(entry.id ? { queue_id: entry.id } : {}),
      ...(entry.submit_id ? { submit_id: entry.submit_id } : {}),
      ...(entry.private_secret_notice ? { private_secret_notice: true } : {}),
      ...require('./project-lead-attachments.js').sentMetadata(entry),
      at,
    });
  }
  return true;
}

async function querySubmission(hub, thread, target, submitId) {
  if (!submitId) return null;
  try {
    const res = await hub.call(
      thread.machine,
      `/v1/sessions/${encodeURIComponent(target.name)}/submit/${encodeURIComponent(submitId)}`,
      'GET',
    );
    return res?.submission || res || null;
  } catch (error) {
    if (error.status === 404) return { state: 'unknown' };
    return null;
  }
}

async function reconcileLegacySubmit(hub, thread, target, entry, { allowUnknownClear = false, allowUnpinnedPrivateNoticeUnknown = false } = {}) {
  if (require('./typing-transfers.js').active(hub, thread.id, target?.name)) return { changed: false, unresolved: true };
  if (!entry?.submit_id || entry._lead_input?.protocol === 'enrolled') {
    return { changed: false, unresolved: false };
  }
  const transfers = require('./typing-transfers.js');
  const admission = transfers.admittedAttempt(thread, target, entry);
  const sub = admission ? await transfers.queryAttempt(hub, admission) : await querySubmission(hub, thread, target, entry.submit_id);
  if ((admission && transfers.needsHold(admission, sub)) || (sub?.terminal_transferred === true && sub.id === entry.submit_id)) {
    const changed = transfers.hold(thread, target, entry);
    return { changed, unresolved: false };
  }
  if (!sub) {
    return { changed: false, unresolved: true };
  }
  if (sub.state === 'running' || sub.state === 'done' || sub.state === 'aborted') {
    markSubmittedSent(thread, target, entry);
    if (sub.transcript_record) {
      const recorded = (thread.sent || []).find((s) => s.submit_id === entry.submit_id);
      if (recorded) recorded.transcript_record = sub.transcript_record;
    }
    if (Array.isArray(thread.sent) && thread.sent.length > 500) {
      const trimmed = thread.sent.splice(0, Math.max(0, thread.sent.length - 500));
      if (trimmed.length && hub?.appendSent) {
        thread.sent_spilled = true;
        await hub.appendSent(thread, trimmed);
      }
    }
    const q = Array.isArray(target.queue) && target.queue.length
      ? target.queue
      : (Array.isArray(thread.queues?.[target.name]) ? (target.queue = thread.queues[target.name]) : (target.queue ||= []));
    const idx = q.findIndex((e) => e === entry || (entry.id && e.id === entry.id) || (entry.submit_id && e.submit_id === entry.submit_id));
    if (idx >= 0) q.splice(idx, 1);
    thread.queues ||= {};
    thread.queues[target.name] = q;
    if (target.applied_structured_submit_ids?.includes(entry.submit_id)) return { changed: true, unresolved: false };
    if (sub.state === 'running' || target.hook_transport === 'structured-stop') {
      target.active_submit_id = entry.submit_id;
      target.turn_ended = false;
      return { changed: true, unresolved: !target.live };
    }
    if (target.active_submit_id === entry.submit_id) delete target.active_submit_id;
    target.turn_ended = true;
    target.turn_ended_at ||= new Date().toISOString();
    return { changed: true, unresolved: false };
  }
  if (sub.state === 'unknown' && allowUnknownClear) {
    if (entry.private_secret_notice) {
      return { changed: false, unresolved: !allowUnpinnedPrivateNoticeUnknown };
    }
    delete entry.submit_id;
    delete entry._file_delivery;
    return { changed: true, unresolved: false };
  }
  return { changed: false, unresolved: true };
}

async function reconcileQueuedSubmits(hub, thread, target) {
  if (!isProtectedLead(target) || !Array.isArray(target.queue) || !target.queue.length) {
    return { changed: false, unresolved: false };
  }
  let changed = false;
  let unresolved = false;
  for (let i = 0; i < target.queue.length; i++) {
    const entry = target.queue[i];
    if (!entry.submit_id || entry.source === 'consultation') {
      continue;
    }
    if (entry._lead_input?.protocol === 'enrolled') {
      if (leadInput.hasUnresolvedEntryReceipt(entry)) {
        unresolved = true;
        break;
      }
      continue;
    }
    const unpinnedLegacy = entry._lead_input?.protocol !== 'legacy';
    const res = await reconcileLegacySubmit(hub, thread, target, entry, {
      allowUnknownClear: unpinnedLegacy,
      allowUnpinnedPrivateNoticeUnknown: unpinnedLegacy,
    });
    if (res.changed) changed = true;
    if (target.queue[i] !== entry) i--;
    if (res.unresolved) {
      unresolved = true;
      break;
    }
  }
  return { changed, unresolved };
}

async function refreshActiveSubmit(hub, thread, target) {
  if (!target.active_submit_id) return false;
  const sub = await querySubmission(hub, thread, target, target.active_submit_id);
  if (!sub) return false;
  if ((sub.state === 'done' || sub.state === 'aborted') && target.hook_transport === 'structured-stop') return false;
  if (sub.state === 'done' || sub.state === 'aborted') {
    delete target.active_submit_id;
    target.turn_ended = true;
    target.turn_ended_at ||= new Date().toISOString();
    return true;
  }
  if (sub.state === 'running') {
    target.turn_ended = false;
  }
  return false;
}

async function reconcileReady(hub, thread, target, outcome, helpers = {}) {
  const rec = target.recovery;
  const switchId = outcome.switch_id || target.switching?.id || rec?.attempt?.id;
  if (!switchId) return false;

  target.completed_switch_ids ||= [];
  if (target.completed_switch_ids.includes(switchId)) return false;

  const attempt = rec?.attempt?.id === switchId ? rec.attempt : null;
  const from = attempt?.from || target.switching?.from || rec?.source || target.account;
  const to = attempt?.to || target.switching?.to || target.account;
  const model = attempt?.model || rec?.model || target.model;
  const effort = attempt ? attempt.effort : (rec ? rec.effort : (target.effort ?? null));
  const sourceGeneration = attempt?.source_generation ?? target.switching?.source_generation ?? rec?.source_generation ?? null;
  const reassess = Boolean(rec?.reassess_destination);
  const suppressCarryOn = helpers.suppressCarryOn || target.limit_resume === false;

  target.completed_switch_ids = [...target.completed_switch_ids, switchId].slice(-20);

  if (helpers.applyProjectTools && outcome.project_tools) {
    helpers.applyProjectTools(thread, outcome);
  }
  if (outcome.pane_generation !== undefined) {
    target.pane_generation = outcome.pane_generation;
  }
  target.ready = true;
  target.status = 'ready';
  target.turn_ended = true;
  target.turn_ended_at ||= new Date().toISOString();

  if (from && to && from !== to) {
    const alreadyRecorded = (target.switches || []).some((s) => s.switch_id === switchId);
    if (!alreadyRecorded) {
      (target.switches ||= []).push({
        switch_id: switchId,
        from,
        to,
        at: target.switching?.at || attempt?.dispatched_at || new Date().toISOString(),
      });
      await usage.recordChosen(hub, target.provider, to);
    }
  }
  target.account = to;

  const restoredModel = outcome.model ?? model;
  const restoredEffort = outcome.effort !== undefined ? outcome.effort : effort;
  if (restoredEffort) {
    target.source_effort = restoredEffort;
  } else if (outcome.effort === null) {
    delete target.source_effort;
  }

  target.last_switch = {
    id: switchId,
    from,
    to,
    source_generation: sourceGeneration,
    dest_generation: outcome.pane_generation ?? target.pane_generation ?? null,
    at: target.switching?.at || attempt?.dispatched_at || new Date().toISOString(),
    completed_at: new Date().toISOString(),
    confirmed: true,
    model: restoredModel,
    effort: restoredEffort,
  };

  resolveNeedsCard(thread, target, 'app');
  delete target.switching;
  delete target.managed_turn_guard;
  delete target.managed_turn_generation;
  delete target.limited_until;
  delete target.limit_resume;
  delete target.recovery;
  delete target.quiet_check_at;

  const subReconcile = await reconcileQueuedSubmits(hub, thread, target);
  if (subReconcile.unresolved) {
    target.pending_submit_reconcile = true;
  } else {
    delete target.pending_submit_reconcile;
  }

  if (helpers.enqueue && !suppressCarryOn) {
    const text = continuationText({ from, to, model: restoredModel, effort: restoredEffort, reassess });
    await helpers.enqueue(hub, thread, target.name, text, 'app', true, { save: false, deliver: false });
  }
  return true;
}

async function reconcileFailure(hub, thread, target, errorText) {
  const rec = target.recovery;
  if (!rec) return false;
  const attempt = rec.attempt;
  const restoreAccount = attempt?.from || rec.source || target.account;
  target.account = restoreAccount;
  delete target.switching;
  rec.attempt = null;

  const retryAt = rec.reassess_destination
    ? fallbackWaitIso()
    : (await resolveOrdinaryLimit(hub, restoreAccount, null)).limitedUntil;
  rec.retry_at = retryAt;
  target.limited_until = retryAt;

  if (target.live) {
    upsertFailureCard(thread, target, errorText || 'switch failed');
  }
  return true;
}

async function hasPositiveOrdinaryProbe(hub, rec) {
  if (!rec?.source || rec.reassess_destination || typeof usage.recoveryReading !== 'function') return false;
  const reading = await usage.recoveryReading(hub, rec.source);
  if (!reading || reading.ordinary_allowed !== true) return false;
  if (rec.since && !(Date.parse(reading.at) > Date.parse(rec.since))) return false;
  if (reading.limited_until && Date.parse(reading.limited_until) > Date.now()) return false;
  return true;
}

async function tick(hub, thread, target, helpers = {}) {
  if (!target?.live || !target.recovery || thread.archived) return false;
  if (require('./handoff.js').frozen(hub, thread)) return false;
  if (thread.project_lead && !await projectLead.isOn(hub)) return false;

  let changed = false;
  const subReconcile = await reconcileQueuedSubmits(hub, thread, target);
  if (subReconcile.changed) changed = true;
  if (subReconcile.unresolved) {
    if (changed) await hub.save(thread);
    return false;
  }
  if (await refreshActiveSubmit(hub, thread, target)) changed = true;

  const rec = target.recovery;
  const probeInterval = hub.queueRetryInterval || 5000;
  let recheckDestination = null;

  if (rec.attempt) {
    const attempt = rec.attempt;
    if (attempt.state === 'pending_dispatch' || attempt.state === 'ambiguous' || attempt.state === 'accepted') {
      if (attempt.last_probe_at && Date.now() - Date.parse(attempt.last_probe_at) < probeInterval) {
        if (changed) await hub.save(thread);
        return false;
      }
      attempt.last_probe_at = new Date().toISOString();
      changed = true;
      let statusRes;
      try {
        statusRes = await hub.call(
          thread.machine,
          `/v1/sessions/${encodeURIComponent(target.name)}/switch/${encodeURIComponent(attempt.id)}`,
          'GET',
        );
      } catch (error) {
        if (error.status === 404) {
          statusRes = { state: 'unknown' };
        } else {
          await hub.save(thread);
          return false;
        }
      }

      if (statusRes?.state === 'done') {
        await reconcileReady(hub, thread, target, { ...statusRes, switch_id: attempt.id }, helpers);
        await hub.save(thread);
        if (helpers.deliver) await helpers.deliver(hub, thread, target);
        return true;
      }
      if (statusRes?.state === 'failed') {
        await reconcileFailure(hub, thread, target, statusRes.error || 'switch failed');
        await hub.save(thread);
        return true;
      }
      if (statusRes?.state === 'running') {
        attempt.state = 'accepted';
        target.switching ||= { id: attempt.id, to: attempt.to, at: attempt.dispatched_at || new Date().toISOString(), protected: true, from: attempt.from, source_generation: attempt.source_generation };
        await hub.save(thread);
        return true;
      }
      if (statusRes?.state === 'unknown') {
        // Never accepted by machine: revalidate destination and reuse ID if still eligible.
        const stillEligible = typeof balancer.chooseRecovery === 'function'
          ? await balancer.chooseRecovery(hub, thread, target, {
              source: rec.reassess_destination ? null : rec.source,
              since: rec.since,
              destination: attempt.to,
            })
          : null;
        if (stillEligible && stillEligible.account?.id === attempt.to && attempt.model === rec.model && (attempt.effort ?? null) === (rec.effort ?? null)) {
          attempt.state = 'pending_dispatch';
          changed = true;
        } else {
          target.account = attempt.from;
          delete target.switching;
          rec.attempt = null;
          const retryAt = rec.reassess_destination
            ? fallbackWaitIso()
            : (await resolveOrdinaryLimit(hub, rec.source, null)).limitedUntil;
          rec.retry_at = retryAt;
          target.limited_until = retryAt;
          await hub.save(thread);
          return false;
        }
      }
    }
  }

  // Wait for any newer running turn or unsettled completion hold to finish before dispatching a new respawn.
  if (target.active_submit_id || leadInput.hasUnsettledCompletionHold(thread, target) || target.turn_ended === false) {
    if (changed) await hub.save(thread);
    return false;
  }

  if (!rec.attempt) {
    if (rec.retry_at && Date.now() < Date.parse(rec.retry_at) && !await hasPositiveOrdinaryProbe(hub, rec)) {
      if (changed) await hub.save(thread);
      return false;
    }
    let selection = null;
    if (typeof balancer.chooseRecovery === 'function') {
      const targetDest = rec.reassess_destination ? target.account : recheckDestination;
      if (targetDest) {
        selection = await balancer.chooseRecovery(hub, thread, target, {
          source: rec.reassess_destination ? null : rec.source,
          since: rec.since,
          destination: targetDest,
        });
      }
      if (!selection && !rec.reassess_destination) {
        selection = await balancer.chooseRecovery(hub, thread, target, {
          source: rec.source,
          since: rec.since,
        });
      }
    }

    if (!selection) {
      const nextRetry = rec.reassess_destination
        ? fallbackWaitIso()
        : (await resolveOrdinaryLimit(hub, rec.source, null)).limitedUntil;
      rec.retry_at = nextRetry;
      target.limited_until = nextRetry;
      await hub.save(thread);
      return false;
    }

    const switchId = crypto.randomUUID();
    const from = target.account;
    const to = selection.account.id;
    const now = new Date().toISOString();
    rec.attempt = {
      id: switchId,
      from,
      to,
      source_generation: target.pane_generation ?? rec.source_generation ?? null,
      model: rec.model,
      effort: rec.effort ?? null,
      state: 'pending_dispatch',
      dispatched_at: null,
      last_probe_at: null,
    };
    target.switching = {
      id: switchId,
      to,
      at: now,
      protected: true,
      from,
      source_generation: rec.attempt.source_generation,
    };
    delete target.limited_until;
    delete target.quiet_check_at;
    // Persist the protected request with its switch ID before dispatch.
    await hub.save(thread);
  }

  const attempt = rec.attempt;
  if (attempt && attempt.state === 'pending_dispatch') {
    // Settings and usage can change while the request becomes durable.
    const selected = await balancer.chooseRecovery(hub, thread, target, {
      source: rec.reassess_destination ? null : rec.source,
      since: rec.since,
      destination: attempt.to,
    });
    if (selected?.account.id !== attempt.to) {
      rec.attempt = null;
      rec.retry_at = new Date(Date.now() + probeInterval).toISOString();
      target.limited_until = rec.retry_at;
      delete target.switching;
      await hub.save(thread);
      return false;
    }

    const body = {
      switch_id: attempt.id,
      account: {
        id: attempt.to,
        dir: attempt.to === `default-${target.provider}` ? null : `~/.wheelchair/accounts/${attempt.to}`,
      },
      model: attempt.model,
      effort: attempt.effort ?? null,
      protected: true,
      from: attempt.from,
      source_generation: attempt.source_generation,
      ...sessionProject(thread),
    };

    try {
      const res = await hub.call(thread.machine, `/v1/sessions/${encodeURIComponent(target.name)}/switch`, 'POST', body);
      if (res?.state === 'done') {
        await reconcileReady(hub, thread, target, { ...res, switch_id: attempt.id }, helpers);
        await hub.save(thread);
        if (helpers.deliver) await helpers.deliver(hub, thread, target);
        return true;
      }
      if (res?.state === 'failed') {
        await reconcileFailure(hub, thread, target, res.error || 'switch failed');
        await hub.save(thread);
        return true;
      }
      attempt.state = 'accepted';
      attempt.dispatched_at ||= new Date().toISOString();
      attempt.last_probe_at = attempt.dispatched_at;
      await hub.save(thread);
      return true;
    } catch (error) {
      if (error.status === 409 && String(error.message || '').toLowerCase().includes('busy')) {
        delete target.switching;
        rec.attempt = null;
        await hub.save(thread);
        return false;
      }
      if (error.status >= 400 && error.status < 500) {
        await reconcileFailure(hub, thread, target, error.message || `HTTP ${error.status}`);
        await hub.save(thread);
        return true;
      }
      attempt.state = 'ambiguous';
      attempt.last_probe_at = new Date().toISOString();
      await hub.save(thread);
      return false;
    }
  }

  if (changed) await hub.save(thread);
  return false;
}

module.exports = {
  isDowngradedModel,
  isProtectedLead,
  isConfirmedAssignment,
  resolveOrdinaryLimit,
  continuationText,
  clearOnStop,
  confirmDestinationFromEvidence,
  beginHold,
  handleDowngradeEvent,
  querySubmission,
  reconcileLegacySubmit,
  reconcileQueuedSubmits,
  reconcileReady,
  reconcileFailure,
  tick,
};
