'use strict';
// Readings and usage limits
module.exports = { recordReadings, attributeLimit, applyLimit };
const { isValidGeneration } = require('./delivery-gates');
const leadRecovery = require('../lead-recovery.js');
const { splitProvider, validPool } = require('./quota-pools');
const connectors = require('../../../connectors');
const { antigravitySelection: { poolForModel, PHYSICAL_PROVIDER } } = require('../../../connectors');
const leadInput = require('../lead-input.js');
const usage = require('../usage.js');
const { enqueue } = require('./queue');
const { CARRY_ON } = require('./switching');
const succession = require('../succession.js');
const { CONTINUE } = require('./event-continue');
const crypto = require('node:crypto');
const quotaPending = require('../quota-pending.js');
const { endTurn } = require('./turns');
const { chooseSwitch } = require('../balancer.js');
const { sessionProject } = require('./start-request');

async function recordReadings(ctx) {
  const { hub, payload, receivedAt, recovered, thread, target, endedRestartIdentity, deliveryTargets, structured, turnEnded, lateIdleEnd, isTurnHook, startupCompletion, stalePaneEvent, loadReadings, hasObservedAccountLimit, mismatchedReadingAccount, effectiveStaleTurnEnd } = ctx;

  let reportWork;
  const existingReportWork = (thread._report_lookup_work || []).some(x => x.session === target.name && x.binding.attempt_id === target.attempt_id);
  const lookupRequested = payload.report_lookup !== undefined || existingReportWork || !(payload['last-assistant-message'] || payload.payload?.last_assistant_message);
  if (turnEnded && !effectiveStaleTurnEnd && !stalePaneEvent && !lateIdleEnd && !payload.interrupted && lookupRequested && require('../report-lookup.js').eligible(target, payload)) {
    try { reportWork = require('../report-lookup.js').admit(thread, target, payload); } catch { return { ok: true, ignored: 'invalid report identity' }; }
    if (!reportWork) return { ok: true, ignored: 'reserved report identity' };
  }
  if (isTurnHook && !effectiveStaleTurnEnd && !lateIdleEnd) {
    delete target.roster_ready_pending;
    if (startupCompletion && !target.ready) {
      target.roster_startup_completion = { session_instance: target.session_instance, pane_generation: target.pane_generation };
    }
  }
  const resumeGuard = structured && (recovered || payload.guarded === true)
    && isValidGeneration(payload.generation) && isValidGeneration(payload.delivery_id);
  if (structured && !effectiveStaleTurnEnd) target.hook_transport = 'structured-stop';
  if (structured && payload.submission?.id && ['done', 'aborted'].includes(payload.submission.state)) {
    const accepted = target.applied_structured_submit_ids || [];
    target.applied_structured_submit_ids = [...accepted.filter(id => id !== payload.submission.id), payload.submission.id].slice(-50);
  }
  const unstampedPostSwitch = Boolean(leadRecovery.isProtectedLead(target) && (target.last_switch || target.switching) && payload.reading && (!payload.reading.account || payload.pane_generation == null));
  // A split-quota session charges only the pool its bound identity names. Trusted actual-model
  // evidence that disagrees withholds attribution, and the account reading is Gemini's own.
  const splitTarget = splitProvider(target.provider);
  const evidence = payload.model_evidence;
  const trustedModel = evidence?.model && evidence.account === target.account && evidence.generation != null
    && (target.pane_generation == null || evidence.generation === target.pane_generation) ? evidence.model : null;
  const boundPools = splitTarget ? new Set([validPool(target.quota_pool), poolForModel(target.model), trustedModel && poolForModel(trustedModel)].filter(Boolean)) : null;
  const accountReading = !splitTarget || (boundPools.size === 1 && boundPools.has(PHYSICAL_PROVIDER));
  const olderThanCurrentLimit = accountReading && leadInput.matchesNewerLimit(
    mismatchedReadingAccount ? null : target,
    payload,
    hasObservedAccountLimit ? await loadReadings() : null,
  );
  const staleOrMismatchedLimit = stalePaneEvent || mismatchedReadingAccount || unstampedPostSwitch || olderThanCurrentLimit;
  // A reported account can update its own usage, but cannot change the emitting pane's limit.
  if (accountReading && payload.reading && !stalePaneEvent && !unstampedPostSwitch && !olderThanCurrentLimit) {
    await usage.record(hub, { ...payload.reading, machine: thread.machine }, { receivedAt });
  }
  if ((!structured || !effectiveStaleTurnEnd) && payload.model_evidence && leadRecovery.isProtectedLead(target) && !leadRecovery.isDowngradedModel(target, payload.model_evidence.model)) {
    const ev = payload.model_evidence;
    if (ev.account && ev.generation != null && ev.account === target.account && (target.pane_generation == null || ev.generation === target.pane_generation)) {
      if (target.pane_generation == null) target.pane_generation = ev.generation;
      if (leadRecovery.confirmDestinationFromEvidence(thread, target, ev)) {
        if (target.last_switch?.needs_carry_on) {
          delete target.last_switch.needs_carry_on;
          await enqueue(hub, thread, target.name, CARRY_ON, 'app', true, { save: false, deliver: false });
        }
        deliveryTargets.add(target.name);
      } else if (!target.recovery && ev.effort && ev.model === target.model) {
        target.source_effort = ev.effort;
      }
    }
  }
  const downgradeHandled = (!recovered || structured) && (!structured || !effectiveStaleTurnEnd) && !target.restart_hold && !endedRestartIdentity && !succession.blocksDelivery(thread, target)
    && await leadRecovery.handleDowngradeEvent(hub, thread, target, structured ? { ...payload, recovered } : payload, receivedAt);
  Object.assign(ctx, { reportWork, resumeGuard, splitTarget, trustedModel, accountReading, olderThanCurrentLimit, staleOrMismatchedLimit, downgradeHandled });
  return CONTINUE;
}

async function attributeLimit(ctx) {
  const { hub, payload, receivedAt, thread, target, type, structured, lateIdleEnd, nativeUsageLimit, loadReadings, observedAtForLimit, effectiveStaleTurnEnd, splitTarget, trustedModel, accountReading, staleOrMismatchedLimit } = ctx;

  let limit = structured ? payload.reading?.limited_until : type === 'limit-hit' ? payload.limited_until : payload.reading?.limited_until;
  if (nativeUsageLimit) {
    if (staleOrMismatchedLimit || effectiveStaleTurnEnd || lateIdleEnd) return { ok: true, ignored: 'stale native usage limit' };
    const observedAt = observedAtForLimit || receivedAt;
    const reading = accountReading ? ((await loadReadings())[target.account] || payload.reading) : null;
    const { limitedUntil } = await leadRecovery.resolveOrdinaryLimit(hub, accountReading ? target.account : null,
      reading && { ...reading, quota_bucket: 'ordinary' }, Date.parse(observedAt));
    limit = limitedUntil;
    target.native_limit = { key: crypto.randomUUID(), at: observedAt };
    target.limited_until = limit;
    target.limit_observed_at = observedAt;
    if (!splitTarget) await usage.recordRecoveryLimit(hub, { account: target.account, at: observedAt, limited_until: limit });
  }
  const limitEnded = nativeUsageLimit || (structured ? Boolean(limit) : type === 'limit-hit' || Boolean(limit));
  if (splitTarget && limitEnded && !staleOrMismatchedLimit && !effectiveStaleTurnEnd) {
    // A third-party pool needs a fresh inventory to attribute. Save the exact tuple with this
    // event's delivery id and let the background drain attribute it; the saved entry fences
    // launches for its scope from the same write that acknowledges the event.
    const pending = quotaPending.build(thread, target, {
      deliveryId: payload.delivery_id, payload, observedAt: leadInput.eventObservedAt(payload) || receivedAt, limit, trustedModel,
      canonicalMachine: await usage.canonicalAgyMachine(hub, thread.machine),
    });
    if (pending) quotaPending.save(thread, pending);
    // The bound identity names the pool; usage scopes the requested probe to this target.
    const result = pending ? null : await usage.recordPoolEvent(hub, {
      account: target.account, machine: thread.machine,
      ...(validPool(target.quota_pool) ? { quota_pool: target.quota_pool } : {}),
      ...(target.model ? { model: target.model } : {}),
      ...(trustedModel ? { actual_model: trustedModel } : {}),
      ...(target.sign_in_generation ? { sign_in_generation: target.sign_in_generation } : {}),
      at: leadInput.eventObservedAt(payload) || receivedAt,
      ...(limit ? { limited_until: limit } : { retry_hold: true }),
    });
    // Shown with the session: its limit was not charged to either quota.
    if (result?.conflict) target.quota_attribution_error = `Hit the usage limit; ${result.reason || 'model evidence conflicts with quota pool'}, so quota was not attributed`;
    else if (result?.recorded) delete target.quota_attribution_error;
  }
  Object.assign(ctx, { limit, limitEnded });
  return CONTINUE;
}

async function applyLimit(ctx) {
  const { hub, payload, receivedAt, recovered, thread, target, type, structured, turnEnded, lateIdleEnd, nativeUsageLimit, loadReadings, effectiveStaleTurnEnd, resumeGuard, splitTarget, olderThanCurrentLimit, staleOrMismatchedLimit, downgradeHandled, limit, limitEnded } = ctx;
  let { pendingSwitch } = ctx;

  let resumeExpiredLimit = false;
  if (downgradeHandled || target.recovery) {
    if (!effectiveStaleTurnEnd && !lateIdleEnd && (turnEnded || type === 'limit-hit')) {
      endTurn(target, new Date().toISOString());
      target.turn_ended = true;
      target.turn_ended_at = new Date().toISOString();
    }
  } else if (staleOrMismatchedLimit || (structured && effectiveStaleTurnEnd)) {
    if (!effectiveStaleTurnEnd && !lateIdleEnd && (turnEnded || type === 'limit-hit')) {
      endTurn(target, new Date().toISOString());
      target.turn_ended = true;
      target.turn_ended_at = new Date().toISOString();
    }
  } else if (!nativeUsageLimit && limit && Date.parse(limit) > Date.now()) {
    if (!effectiveStaleTurnEnd && !lateIdleEnd) endTurn(target, new Date().toISOString());
    const observedAt = leadInput.eventObservedAt(payload) || receivedAt;
    const readings = await loadReadings();
    const prior = readings[target.account] || { account: target.account, machine: thread.machine, five_hour: null, week: null };
    if (!structured && !splitTarget) await usage.record(hub, { ...prior, at: observedAt, limited_until: limit }, { receivedAt, limitOnly: true });
    target.limited_until = limit;
    target.limit_observed_at = observedAt;
    if (structured && !succession.gateClosed(target)) target.limit_resume = payload.quota_interrupted === true && resumeGuard;
    const successionOwnsLimit = succession.recordOwnedLimit(thread, target, limit) || succession.ownedLimit(thread, target);
    if (!successionOwnsLimit && !succession.blocksDelivery(thread, target) && !structured && !recovered && target.live && !target.restart_hold && !target.switching && connectors.byProvider(target.provider)?.capabilities.liveSwitch) {
      if (leadInput.hasInheritedPermissionHold(thread, target)
        || leadInput.hasUnresolvedEnrolledReceipt(thread, target) || leadInput.hasBufferedDraft(target)) {
        await leadInput.recordDeferredSwitch(thread, target, 'receipt_unsettled');
      } else {
        const selection = await chooseSwitch(hub, thread, target);
        if (selection) {
          const id = crypto.randomUUID(), from = target.account, account = selection.account;
          target.switching = { id, to: account.id, at: new Date().toISOString(), from, source_generation: target.pane_generation ?? null };
          delete target.limited_until;
          delete target.quiet_check_at;
          delete target.managed_turn_generation;
          pendingSwitch = { id, from, account, request: { machine: thread.machine, body: { switch_id: id, account: { id: account.id, dir: account.id === `default-${target.provider}` ? null : `~/.wheelchair/accounts/${account.id}` }, model: target.model ?? null, ...sessionProject(thread) } } };
        }
      }
    }
    if (!effectiveStaleTurnEnd && !lateIdleEnd) {
      target.turn_ended = true;
      target.turn_ended_at = new Date().toISOString();
    }
  } else if (!nativeUsageLimit && limitEnded && limit && Date.parse(limit) <= Date.now()) {
    let hasNewerHold = Boolean(target.limited_until && Date.parse(target.limited_until) > Date.now());
    if (!hasNewerHold && target.account) {
      const readings = await loadReadings();
      hasNewerHold = Boolean(readings[target.account]?.limited_until && Date.parse(readings[target.account].limited_until) > Date.now());
    }
    if (!hasNewerHold && !olderThanCurrentLimit) {
      delete target.limited_until;
      if (structured) delete target.limit_resume;
      if (!effectiveStaleTurnEnd && !lateIdleEnd) {
        endTurn(target, new Date().toISOString());
        target.turn_ended = true;
        target.turn_ended_at = new Date().toISOString();
        resumeExpiredLimit = target.live && !succession.gateClosed(target)
          && (!structured || (payload.quota_interrupted === true && resumeGuard));
        if (resumeExpiredLimit && !target._follow_update_turn?.schedule_run_id) {
          await enqueue(hub, thread, target.name, 'Continue.', 'app', true, { save: false, deliver: false });
          resumeExpiredLimit = false;
        }
      }
    } else if (!effectiveStaleTurnEnd && !lateIdleEnd) {
      endTurn(target, new Date().toISOString());
      target.turn_ended = true;
      target.turn_ended_at = new Date().toISOString();
    }
  }
  Object.assign(ctx, { pendingSwitch, resumeExpiredLimit });
  return CONTINUE;
}

