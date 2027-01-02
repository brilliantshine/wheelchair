'use strict';
// Sends with a saved receipt
module.exports = { deliverInitialization, deliverEnrolled, publishSubmission, applyEnrolledResult, enrolledAccountLimit };
const helperRecovery = require('../helper-recovery.js');
const { REFUSAL_RECOVERY_SOURCE, EMPTY_TURN_RECOVERY_SOURCE } = require('./follow-up-prompts');
const followThrough = require('../follow-through.js');
const { splitProvider } = require('./quota-pools');
const usage = require('../usage.js');
const { splitState, wakeOrdinary } = require('./delivery-wakes');
const succession = require('../succession.js');
const leadInput = require('../lead-input.js');
const settingsStore = require('../settings.js');
const crypto = require('node:crypto');
const turnInput = require('../turn-input.js');
const projectLead = require('../project-lead.js');
const quiet = require('../quiet.js');
const { event } = require('./event');
const { endTurn, beginTurn } = require('./turns');
const { isCompacting } = require('./delivery-gates');


function publishSubmission(thread, target, entry, record, text, show) {
  // Project leads and special/package leads do not participate in ordinary follow-through. Their automatic continuations still need a trailer.
  if (helperRecovery.privateEntry(entry) || entry.source === 'linear-comment' || (thread.project_lead && ((entry.source === 'app' && entry.text === 'Continue.') || entry.source === REFUSAL_RECOVERY_SOURCE || entry.source === EMPTY_TURN_RECOVERY_SOURCE))
      || ((thread.assistant || thread.package) && entry.source === EMPTY_TURN_RECOVERY_SOURCE)) {
    return require('../follow-through-publication.js').appendTrailer(thread, text, { show, ref: entry.submit_id });
  }
  return followThrough.publish(thread, target, entry, record, text, { show });
}

async function enrolledAccountLimit(hub, target) {
  // The Antigravity account reading describes Gemini, even on a split sign-in.
  if (!target.account || (splitProvider(target.provider) && target.quota_pool === 'third-party')) return null;
  const readings = await usage.readings(hub);
  const limit = readings[target.account]?.limited_until;
  return limit && Date.parse(limit) > (hub.now?.() ?? Date.now()) ? limit : null;
}

async function loadEnrolledStyleTrailer(hub, target, next, initializing, isFollowUpdate, submitted) {
  let deliveredStyleVersion = next._lead_input?.style_version;
  if (!initializing && !isFollowUpdate && next.source !== 'linear-comment' && !next._lead_input && target.role === 'lead' && target.live) {
    const settings = await settingsStore.load(hub);
    if ((target.style_version ?? 0) < settings.style_version) {
      submitted += `\n\n[wc:style]\nThis replaces any earlier writing style.\n${settingsStore.renderStyle(settings.style)}`;
      deliveredStyleVersion = settings.style_version;
    }
  }
  return { submitted, deliveredStyleVersion };
}

async function dispatchEnrolledAttempt(hub, thread, target, next, route, body, fresh) {
  const lcd = require('../linear-comment-delivery.js');
  const send = () => lcd.runFreshDispatch(hub, thread, target, next, fresh, () => hub.call(thread.machine, route, 'POST', body, 10_000));
  if (!thread.project_lead) return send();
  return settingsStore.withProjectDispatch(hub, thread.machine, thread.project, async () => {
    await projectLead.checkCurrent(hub, thread);
    return send();
  });
}

async function deliverEnrolled(hub, thread, target, next, { midTurn = false, admissionStatus = null, split = null, report = false } = {}) {
  const initializing = next.source === 'initialize';
  const pending = splitState(hub).inflight.get(thread.id);
  if (!initializing && !midTurn && !(next.send_now_priority && !target.turn_ended)
      && pending && (split || pending.name === target.name)) return false;
  const limit = await enrolledAccountLimit(hub, target);
  if (limit) {
    target.limited_until = limit;
    if (initializing) succession.recoverInitialization(target, 'initialization hit an account limit');
    await hub.save(thread);
    return false;
  }

  const sendNowMode = Boolean(midTurn || (next.send_now_priority && !target.turn_ended));
  let status = admissionStatus;
  if (sendNowMode && !status) {
    status = split?.status ? split.status.value : await leadInput.fetchAdmissionStatus(hub, thread, target).catch(() => null);
    if (!status) return false;
  }
  if (status) {
    if (leadInput.hasIdentityDisagreement(target, status)) return false;
    if (target.transport === 'native' && ['pausing', 'manual', 'manual_ended', 'starting'].includes(status.native_work)) return false;
    leadInput.syncAdmissionMetadata(target, status);
  }

  if (sendNowMode) {
    if (target.turn_ended === false && !status.turn_id && status.idle_boundary) {
      return false;
    }
    if (next._send_now_boundary?.turn_id && status.turn_id !== next._send_now_boundary.turn_id) {
      return false;
    }
    if (next._send_now_boundary?.idle_boundary && status.idle_boundary !== next._send_now_boundary.idle_boundary) {
      return false;
    }
    if (!target.turn_ended && !status.turn_id) {
      return false;
    }
  }

  if (leadInput.isNativeMidTurn(target, next)
      && (!sendNowMode || !leadInput.canRepeatMidTurn(next, thread, target, status?.turn_id))) return false;

  const isFollowUpdate = next.source === 'follow_update';
  if (!await require('../linear-comment-delivery.js').gateDelivery(hub, thread, target, next)) return false;
  const linearCommentFresh = next.source === 'linear-comment' && !next._lead_input && !next.submit_id;
  const baseText = next._lead_input?.text ?? require('../project-lead-attachments.js').deliveryText(next.text, next.attachments);
  const { submitted: styledText, deliveredStyleVersion } = await loadEnrolledStyleTrailer(hub, target, next, initializing, isFollowUpdate, baseText);
  let submitted = styledText;

  const now = new Date().toISOString();
  const safeTypingRefusal = (!next._lead_input && !next.submit_id) || next._lead_input?.typing_refusal === true;
  const isEnterOnlyRetry = next._lead_input?.state === 'buffered';
  if (isEnterOnlyRetry) {
    const time = hub.now?.() ?? Date.now();
    if (!require('../message-start.js').enterRetryDue(next._lead_input.enter_retry_started_at, next._lead_input.last_enter_only_at, time)) return false;
    next._lead_input.last_enter_only_at = time;
  }
  const sendOrdinaryBufferedRetry = Boolean(isEnterOnlyRetry && !sendNowMode && target.turn_ended);
  const submitIntent = isEnterOnlyRetry
    ? (sendOrdinaryBufferedRetry ? 'ordinary' : (next._lead_input.initial_intent || next._lead_input.intent || 'ordinary'))
    : (sendNowMode ? 'send_now' : 'ordinary');
  if (!next._lead_input) {
    const retrying = Boolean(next.submit_id);
    let followUpdateDelegated = false;
    let delegatedTargets = [];
    let scheduleRunId = null;
    if (isFollowUpdate) {
      const reserved = await require('../project-follow-delivery.js').reserveForDelivery(hub, thread, target, next);
      if (!reserved.ok) {
        await hub.save(thread);
        return false;
      }
      submitted = reserved.submitted;
      followUpdateDelegated = Boolean(reserved.follow_update_delegated);
      delegatedTargets = Array.isArray(reserved.delegated_targets) ? reserved.delegated_targets : [];
      scheduleRunId = reserved.schedule_run_id;
    } else if (next.source === 'linear-comment') { submitted = publishSubmission(thread, target, next, null, submitted, 'private', next.submit_id ||= crypto.randomUUID()); } else if (!report) {
      next.submit_id ||= crypto.randomUUID();
      const record = followThrough.reserve(thread, target, next, { retrying, midTurn: sendNowMode });
      const show = followThrough.publication(thread, target, next, { midTurn: sendNowMode });
      submitted = publishSubmission(thread, target, next, record, submitted, show);
    }
    next._lead_input = {
      id: next.submit_id,
      protocol: 'enrolled',
      machine: thread.machine,
      session: target.name,
      session_instance: target.session_instance ?? null,
      pane_generation: target.pane_generation ?? null,
      account: target.account ?? null,
      kind: next.source,
      initial_intent: submitIntent,
      intent: submitIntent,
      ...(isFollowUpdate
        ? (followUpdateDelegated ? { follow_update_delegated: true, delegated_targets: delegatedTargets, ...(scheduleRunId ? { schedule_run_id: scheduleRunId } : {}) } : {})
        : { follow_show: next.source === 'linear-comment' ? 'private' : followThrough.publication(thread, target, next, { midTurn: sendNowMode }), follow_mid_turn: sendNowMode }),
      text: submitted,
      ...(deliveredStyleVersion !== undefined ? { style_version: deliveredStyleVersion } : {}),
      entry_id: next.id,
      state: isFollowUpdate ? 'reserved' : 'possible_dispatch',
      turn_id: sendNowMode ? (status?.turn_id || next._send_now_boundary?.turn_id || null) : null,
      idle_boundary: (sendNowMode && !status?.turn_id) ? (status?.idle_boundary || next._send_now_boundary?.idle_boundary || null) : null,
      reserved_at: now,
      dispatched_at: now,
    };
    if (target.transport === 'native' && turnInput.isHelperReport(next, thread)) {
      leadInput.reserveReport(thread, target, next, { midTurn: report });
    }
  } else {
    if (isFollowUpdate && !isEnterOnlyRetry && !(next._lead_input.state === 'no_effect' && next._lead_input.typing_refusal === true)) {
      return false;
    }
    if (isFollowUpdate && !isEnterOnlyRetry) {
      if (!await require('../project-follow-delivery.js').maySendPrepared(hub, thread, target, next)) {
        await hub.save(thread);
        return false;
      }
    }
    next.submit_id ||= next._lead_input.id || crypto.randomUUID();
    next._lead_input.id = next.submit_id;
    next._lead_input.protocol = 'enrolled';
    next._lead_input.initial_intent ||= next._lead_input.intent || submitIntent;
    next._lead_input.intent = submitIntent;
    if (!isEnterOnlyRetry) next._lead_input.state = isFollowUpdate ? 'reserved' : 'possible_dispatch';
    delete next._lead_input.typing_refusal;
    next._lead_input.dispatched_at ||= now;
  }

  if (initializing) target.init_gate.dispatched_at ||= now;
  if (initializing) {
    const saved = await hub.save(thread, { shouldCommit: (_settings, previous) => {
      const current = previous?.sessions.find(session => session.name === target.name && session.restart_attempt === target.restart_attempt);
      return !previous?.archived && previous?.active_lead === target.name && current?.live
        && current.init_gate?.state === 'pending' && !current.init_gate.stop_decision && current.init_gate.submit_id === next.submit_id;
    } });
    if (!saved) return false;
  } else await hub.save(thread);
  // Input fence after the awaited setup: an Archive committed from another copy moved this entry to
  // the private history in that save, and nothing is sent.
  if (require('../archive-confirmed.js').closed(thread)) {
    await require('../archive-confirmed.js').provenUnsent(hub, thread.id, next.id);
    return false;
  }

  const body = {
    id: next.submit_id,
    text: next._lead_input.text,
    kind: next._lead_input.kind,
    ...(target.transport === 'native' && next.restart_context ? { restart_context: true } : {}),
    pane_generation: next._lead_input.pane_generation,
    session_instance: next._lead_input.session_instance,
    account: next._lead_input.account,
    intent: submitIntent,
    ...(next._lead_input.report ? { report: true } : {}),
    ...(next._lead_input.follow_update_delegated ? { follow_update_delegated: true } : {}),
    ...(next._lead_input.turn_id ? { turn_id: next._lead_input.turn_id } : {}),
    ...(next._lead_input.idle_boundary ? { idle_boundary: next._lead_input.idle_boundary } : {}),
    ...(isEnterOnlyRetry ? { [leadInput.ENTER_ONLY_FLAG]: true } : {}),
  };

  const route = `/v1/lead-input/${encodeURIComponent(target.name)}/submit`;
  // Ordinary queue wakes hand the machine call to the caller, which makes it after the thread lock is
  // released and settles the outcome under a fresh read (runSplitJob).
  if (split && !initializing) {
    const job = {
      threadId: thread.id,
      machine: thread.machine,
      projectDispatch: thread.project_lead ? { machine: thread.machine, project: thread.project } : null,
      ...(linearCommentFresh ? { linearCommentFresh: true } : {}),
      name: target.name,
      route,
      body,
      safeTypingRefusal, sendNowMode,
      fence: {
        entry_id: next.id,
        state: next._lead_input.state,
        session_instance: target.session_instance ?? null,
        pane_generation: target.pane_generation ?? null,
        restart_attempt: target.restart_attempt ?? null,
      },
    };
    splitState(hub).inflight.set(thread.id, job);
    split.jobs.push(job);
    return false;
  }

  let res;
  try {
    if (initializing) {
      const archive = require('../archive-confirmed.js');
      const send = await hub.prepareCall(thread.machine, route, 'POST', body, 10_000);
      const admit = () => archive.dispatchPrepared(hub, thread.id, send, { beforeDispatch: async fresh => {
        if (fresh.project_lead) { try { await projectLead.checkCurrent(hub, fresh); } catch { return false; } }
        const current = fresh.sessions.find(session => session.name === target.name && session.restart_attempt === target.restart_attempt);
        return fresh.active_lead === target.name && fresh.machine === thread.machine && current?.live
          && current.init_gate?.state === 'pending' && !current.init_gate.stop_decision && current.init_gate.submit_id === body.id;
      } });
      const dispatch = thread.project_lead ? await settingsStore.withProjectDispatch(hub, thread.machine, thread.project, admit) : await admit();
      if (!dispatch.promise) return false;
      res = await dispatch.promise;
      if (await archive.closedNow(hub, thread.id)) return false;
    } else {
      const checked = await dispatchEnrolledAttempt(hub, thread, target, next, route, body, linearCommentFresh);
      if (!checked.ok) return require('../linear-comment-delivery.js').settleUnsentFresh(hub, thread, target, next, checked.verdict);
      res = checked.value;
    }
  } catch (error) {
    if (initializing && await require('../archive-confirmed.js').closedNow(hub, thread.id)) return false;
    return applyEnrolledResult(hub, thread, target, next, { initializing, sendNowMode, safeTypingRefusal, error });
  }
  return applyEnrolledResult(hub, thread, target, next, { initializing, sendNowMode, safeTypingRefusal, res });
}

// The outcome of one enrolled submit: a thrown error or the machine reply. It mutates the thread it
// is given, so a split caller passes a fresh read taken under the lock.
async function applyEnrolledResult(hub, thread, target, next, { initializing, sendNowMode, safeTypingRefusal = false, res = null, error = null }) {
  if (!error && helperRecovery.refusedReceipt(thread, target, next, res)) {
    await hub.save(thread);
    return false;
  }
  if (next.source === 'follow_update') {
    return require('../project-follow-delivery.js').applyEnrolledResponse(hub, thread, target, next, { res, error, safeTypingRefusal });
  }
  if (error) {
    if (!next._lead_input.report && ['typing_paused', 'typing_draft'].includes(error.code)) {
      if (safeTypingRefusal) { next._lead_input.state = 'no_effect'; next._lead_input.typing_refusal = true; }
      target.delivery_error = { text: error.message, code: error.code, at: new Date().toISOString() };
      await hub.save(thread);
      return false;
    }
    if (require('../typing-transfers.js').active(hub, thread.id, target.name)) return false;
    if (error.status === 409 && error.message?.includes('session is compacting')) {
      target.compacting = true;
      target.compacting_since = new Date().toISOString();
      delete target.delivery_error;
      await hub.save(thread);
      return false;
    }
    if (leadInput.applyNativeUnacceptedReceipt(thread, target, next, null, { error })) {
      await hub.save(thread);
      return false;
    }
    if (error.status === 409 && error.message?.includes('finalized unsent')) {
      if (initializing) succession.recoverInitialization(target, 'initialization receipt was finalized unsent');
      leadInput.clearEntryReservation(next, { preservePriority: Boolean(next.send_now_priority) });
      await hub.save(thread);
      return false;
    }
    target.delivery_error = { text: error.message || String(error), at: new Date().toISOString() };
    await hub.save(thread);
    return false;
  }

  if (require('../typing-transfers.js').active(hub, thread.id, target.name)) return false;

  if (res?.terminal_transferred === true && res.id === next.submit_id) {
    if (require('../typing-transfers.js').hold(thread, target, next)) await hub.save(thread);
    return true;
  }
  if (leadInput.applyNativeUnacceptedReceipt(thread, target, next, res)) {
    await hub.save(thread);
    return false;
  }

  const disp = res?.disposition;
  const joined = leadInput.joinsOriginalTurn(target, next, res?.turn_id);
  if (!joined && sendNowMode && Number.isInteger(res?.turn_end_seq)) {
    target.min_turn_end_seq = Math.max(target.min_turn_end_seq || 0, res.turn_end_seq);
  }
  if (disp === 'accepted') {
    if (target.role === 'lead') quiet.idleStart(target, next);
    if (res.transcript_record) {
      leadInput.recordTranscriptCoordinate(thread, next.submit_id, res.transcript_record);
    }
    let completionApplied = false;
    let followEndAccepted = false;
    let completionReason = null;
    let deliveryTargets = [];
    if (res.completion) {
      const matchesReceipt = Boolean(res.turn_id && res.completion.receipt_turn_id === res.turn_id);
      const applied = await event(hub, { ...res.completion, thread_id: thread.id }, new Date().toISOString(), {
        deliver: false, thread, skipDefer: matchesReceipt, skipFollowBoundary: matchesReceipt && res.turn_state === 'ended', receiptResult: true,
        receiptSubmitId: initializing ? next.submit_id : null, settlingEntryId: joined ? null : next.id, settlingEntrySource: joined ? null : next.source || null,
      });
      completionApplied = applied?.deferred !== true;
      followEndAccepted = applied?.accepted_turn_end === true && applied?.recoverable_refusal !== true;
      completionReason = applied?.follow_end_reason || null;
      if (Array.isArray(applied?.delivery_targets)) deliveryTargets = applied.delivery_targets;
    }
    await leadInput.settleAcceptedEntry(hub, thread, target, next, {
      submitted: next._lead_input.text,
      deliveredStyleVersion: next._lead_input.style_version,
      turnId: res.turn_id || (!next._lead_input.report ? next._lead_input.turn_id : null) || null,
      turnState: res.turn_state || null,
      completionApplied,
      followEndAccepted,
      completionReason,
      transcriptRecord: res.transcript_record || null,
      isRestartContext: Boolean(next.restart_context),
    });
    if (!joined) {
      if (res.turn_state !== 'ended' && quiet.watched(target) && !helperRecovery.privateEntry(next) && next.source !== 'linear-comment') target.owes_reply = true;
      delete target.awaiting_answer;
      delete target.quiet_check_at;
      if (res.turn_state === 'ended' && !target.active_completion_hold) {
        target.turn_ended = true;
        target.turn_ended_at = new Date().toISOString();
        endTurn(target, target.turn_ended_at);
      } else if (res.turn_state !== 'ended') {
        target.turn_ended = false;
        target.turn_started_at = new Date().toISOString();
        beginTurn(target, target.turn_started_at);
      }
    }
    await hub.save(thread);
    if (res.turn_state === 'ended' && deliveryTargets.length && !hub.closed) {
      for (const name of deliveryTargets) {
        setImmediate(() => { if (!hub.closed) wakeOrdinary(hub, thread.id, name).catch(() => {}); });
      }
    }
    return true;
  }

  if (disp === 'buffered') {
    next._lead_input.state = 'buffered';
    await leadInput.surfaceBufferedReason(hub, thread, target, next, res.reason);
    await hub.save(thread);
    return false;
  }

  if (disp === 'queued') {
    next._lead_input.state = 'queued';
    delete target.delivery_error;
    await hub.save(thread);
    return false;
  }

  if (disp === 'no_effect') {
    if (res.permanent === true) {
      next._lead_input.state = 'no_effect';
      next._lead_input.permanent_refusal = true;
      next._lead_input.reason = res.reason || 'refused';
      target.delivery_error = { text: next._lead_input.reason, at: new Date().toISOString() };
      if (initializing) succession.recoverInitialization(target, 'initialization input was refused');
    } else {
      if (initializing) next._lead_input.state = 'no_effect';
      else leadInput.clearEntryReservation(next, { preservePriority: Boolean(next.send_now_priority) });
      target.delivery_error = { text: res.reason || 'no effect', at: new Date().toISOString() };
    }
    await hub.save(thread);
    return false;
  }

  if (disp === 'unsent') {
    if (initializing) succession.recoverInitialization(target, 'initialization receipt was finalized unsent');
    leadInput.clearEntryReservation(next, { preservePriority: Boolean(next.send_now_priority) });
    await hub.save(thread);
    return false;
  }

  if (disp === 'pending' && leadInput.nativeSending(target, next) && res.id === next.submit_id
      && res.session_instance === target.session_instance && res.pane_generation === target.pane_generation
      && res.account === target.account) {
    next._lead_input.state = 'pending';
    delete target.delivery_error;
    await hub.save(thread);
    return false;
  }
  if (initializing && disp === 'pending') next._lead_input.state = 'pending';
  target.delivery_error = { text: res?.reason || 'delivery pending', at: new Date().toISOString() };
  await hub.save(thread);
  return false;
}

async function deliverInitialization(hub, thread, target) {
  const gate = target.init_gate;
  if (gate?.state !== 'pending' || !gate.deadline_at || gate.stop_decision || thread.archived || thread._archive_input_hold
      || require('../handoff.js').frozen(hub, thread)) return;
  const failure = Date.parse(gate.deadline_at) <= Date.now() ? 'initialization deadline expired'
    : target.permission_open ? 'initialization needs permission'
    : Date.parse(target.limited_until) > Date.now() ? 'initialization hit an account limit' : null;
  if (failure) {
    succession.recoverInitialization(target, failure);
    await hub.save(thread);
    return;
  }
  const op = thread._succession;
  if (!target.live || !target.ready || (op?.candidate === target.name && op.state === 'promoted' && !op.activated_at)
      || (thread._gated_restart?.name === target.name && !gate.activated_at)) return;
  const entry = target.queue.find(item => item.id === gate.submit_id && item.source === 'initialize');
  if (!entry || (entry._lead_input && !['buffered', 'no_effect', 'possible_dispatch'].includes(entry._lead_input.state))) return;
  if (leadInput.isPermanentNoEffect(entry._lead_input)) return;
  const enrollment = await leadInput.ensureEnrollment(hub, thread, target, { isCompacting });
  if (Date.parse(gate.deadline_at) <= Date.now()) {
    succession.recoverInitialization(target, 'initialization deadline expired');
    await hub.save(thread);
    return;
  }
  if (enrollment.mode !== 'enrolled') return;
  const status = enrollment.status || await leadInput.fetchAdmissionStatus(hub, thread, target).catch(() => null);
  if (Date.parse(gate.deadline_at) <= Date.now()) {
    succession.recoverInitialization(target, 'initialization deadline expired');
    await hub.save(thread);
    return;
  }
  if (status?.protocol !== 1 || !status.enrolled || status.turn_id
      || (!status.idle_boundary && entry._lead_input?.state !== 'buffered')
      || (status.enrollment_id && status.enrollment_id !== enrollment.enrollment.id)) return;
  entry.submit_id = gate.submit_id;
  await deliverEnrolled(hub, thread, target, entry, { admissionStatus: status });
}
