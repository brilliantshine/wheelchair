'use strict';
// Resume a start the machine never answered
module.exports = { resumeUnanswered };
const { admittedSplitReceipt, splitTargetGate, holdSplitStart, heldSplitStart, splitPlacement, retireSplitStart, dispatchAttempt } = require('./start-split');
const crypto = require('node:crypto');
const { startSession } = require('./start');
const planning = require('../planning.js');
const { assertBuildStarter, projectLeadStart, restoreLeadSelection, clearWait, hasUnansweredBuild, standaloneBuild, pendingNativeRole, applyProjectLeadCapabilities, adoptLeadReceipt } = require('./start-checks');
const { provisionBuild, startOnMachine, recordStartFailure, UNANSWERED, checkedBuildStart } = require('./start-request');
const { splitStart } = require('./quota-pools');
const { isDeepStrictEqual } = require('node:util');
const { appError } = require('../state.js');
const { outOfDate } = require('../ready.js');
const { beginTurn } = require('./turns');
const { applyProjectTools, refreshProjectTools } = require('./tool-status');
const quiet = require('../quiet.js');
const { markIdleIfFresh } = require('./readiness');
const leadInput = require('../lead-input.js');
const { primaryRepo } = require('../multi-repo.js');
const path = require('node:path');


// A split start whose reply never came, or whose first admission was refused. The frozen
// request is repeated while its tuple is unchanged; otherwise the exact dispatch is retired.
// An admitted receipt is adopted, and only a durable retirement lets a new dispatch ID run
// a fresh placement. The logical session, its caller's attempt and its queue stay the same.
async function resumeSplitStart(hub, thread, session) {
  const pending = session.unanswered_start;
  const machine = pending.machine || thread.machine;
  // Nothing is sent or retired while the target is unknown or on another commit; an admitted
  // receipt it already lists is still adopted, and the frozen dispatch waits for its return.
  const admitted = pending.body.comparison_build ? await admittedSplitReceipt(hub, machine, pending.body) : null;
  if (admitted) return adoptUnanswered(hub, thread, session, pending, admitted);
  const gate = await splitTargetGate(hub, machine);
  if (gate) {
    const receipt = await admittedSplitReceipt(hub, machine, pending.body);
    if (receipt) return adoptUnanswered(hub, thread, session, pending, receipt);
    holdSplitStart(session, gate);
    await hub.save(thread);
    return heldSplitStart(session);
  }
  let started;
  const fresh = await splitPlacement(hub, thread, session, pending);
  // Fresh placement saying wait is no evidence against the frozen dispatch: nothing is sent or
  // retired. An admitted receipt the target already lists is still adopted, read-only.
  if (fresh.wait && !pending.refused) {
    const receipt = await admittedSplitReceipt(hub, machine, pending.body);
    if (receipt) return adoptUnanswered(hub, thread, session, pending, receipt);
    holdSplitStart(session, fresh.wait.reason, fresh.wait);
    await hub.save(thread);
    return heldSplitStart(session);
  }
  if (pending.refused || fresh.changed) {
    const answer = await retireSplitStart(hub, thread, pending);
    if (answer.state === 'retired') {
      session.retired_dispatches = [...(session.retired_dispatches || []), { attempt_id: dispatchAttempt(pending.body), at: new Date().toISOString() }];
      session.dispatch_attempt_id = crypto.randomUUID();
      session.pending_start = pending.input;
      delete session.start_unconfirmed;
      delete session.unanswered_start; delete session.error;
      await hub.save(thread);
      return startSession(hub, thread, { ...pending.input, _waiting: session });
    }
    if (answer.state !== 'admitted') {
      holdSplitStart(session, answer.error);
      await hub.save(thread);
      return heldSplitStart(session);
    }
    started = answer.session;
  } else {
    try {
      if (pending.body.comparison_build) {
        if (session.role === 'sub-lead') await planning.assertBuild(hub, thread, { waiting: { pending_start: { build_press: pending.build_press } } });
        else assertBuildStarter(thread, session.started_by, pending.body.comparison_build);
        started = await provisionBuild(hub, thread, pending.body);
      } else started = await projectLeadStart(hub, thread, () => startOnMachine(hub, machine, pending.body));
    } catch (error) {
      recordStartFailure(session, error);
      const reason = error.body?.error || error.message;
      if (error.machine_response && error.status >= 400 && error.status < 500 && error.status !== 409) {
        Object.assign(session, { status: 'failed', live: false, ended_at: new Date().toISOString(), error: reason });
        delete session.start_unconfirmed;
        restoreLeadSelection(thread, session);
        delete session.unanswered_start; clearWait(session);
        await hub.save(thread);
        throw error;
      }
      // A refusal at first admission is kept: retirement settles it before any replacement.
      if (error.status === 409) pending.refused = String(reason).slice(0, 300);
      holdSplitStart(session, reason);
      await hub.save(thread);
      return heldSplitStart(session);
    }
  }
  return adoptUnanswered(hub, thread, session, pending, started);
}

async function resumeUnanswered(hub, thread, session) {
  const pending = session.unanswered_start;
  if (splitStart(pending.body) && pending.input) return resumeSplitStart(hub, thread, session);
  const build = hasUnansweredBuild(session);
  let started;
  const repeatStart = async (body) => {
    try { return await projectLeadStart(hub, thread, () => startOnMachine(hub, thread.machine, body)); }
    catch (error) {
      if (error.machine_response && error.status >= 400 && error.status < 500) { delete session.start_unconfirmed; restoreLeadSelection(thread, session); }
      throw error;
    }
  };
  try {
    if (build) {
      const body = pending.body;
      const receipt = await hub.client.startReceipt(thread.machine, body);
      if (receipt.status === 200) {
        const found = receipt.body;
        if (found?.thread_id !== body.thread_id || found.role !== body.role || found.name !== body.name || found.attempt_id !== dispatchAttempt(body)
          || !isDeepStrictEqual(found.comparison_build, body.comparison_build)) throw appError(409, 'start receipt identity mismatch');
        if (found.state !== 'started') throw appError(503, UNANSWERED);
        started = checkedBuildStart(body, found.session);
      } else if (receipt.status === 404) {
        const status = await hub.call(thread.machine, '/v1/status', 'GET');
        if (status.comparison_launch !== 1 || await outOfDate(hub, status)) throw appError(503, UNANSWERED);
        // A generic 404 from a replaced or legacy service proves nothing about this start.
        if (receipt.body?.error !== 'start receipt not found') throw appError(503, UNANSWERED);
        const press = Object.hasOwn(pending, 'build_press') ? pending.build_press : planning.pressAtReservation(thread, session);
        try {
          if (session.role === 'sub-lead') {
            await planning.assertBuild(hub, thread, { waiting: { pending_start: { build_press: press } } });
          } else assertBuildStarter(thread, session.started_by, body.comparison_build);
        } catch (error) {
          if (error.status === 409) {
            delete session.unanswered_start;
            Object.assign(session, { status: 'stopped', live: false, ended_at: new Date().toISOString() });
          }
          throw error;
        }
        thread.local_run_id ||= crypto.randomUUID();
        session.local_run_id ||= thread.local_run_id;
        body.comparison_build ||= standaloneBuild(session.local_run_id, press);
        session.comparison_build = body.comparison_build;
        pending.build_press = press;
        body.expected_version = hub.codeVersion;
        await hub.save(thread);
        started = await provisionBuild(hub, thread, body);
      } else throw appError(receipt.status === 409 ? 409 : 503, UNANSWERED);
    } else if (session._launch_binding) {
      const body = pending.body;
      const proof = await hub.client.startReceipt(thread.machine, {
        ...body, started_by_instance: session._launch_binding.caller_instance,
      });
      if (proof.status === 200) {
        const found = proof.body;
        if (found?.thread_id !== body.thread_id || found.role !== body.role || found.name !== body.name
          || found.attempt_id !== dispatchAttempt(body) || found.started_by !== body.started_by
          || (session._launch_binding.caller_instance && found.started_by_instance !== session._launch_binding.caller_instance)) {
          throw appError(409, 'start receipt identity mismatch');
        }
        if (found.state !== 'started' || found.session?.name !== body.name || found.session.role !== body.role
          || found.session.thread_id !== body.thread_id) throw appError(503, UNANSWERED);
        started = found.session;
      } else if (proof.status === 404 && proof.body?.error === 'start receipt not found') {
        const status = await hub.call(thread.machine, '/v1/status', 'GET');
        if (status.comparison_launch !== 1 || await outOfDate(hub, status)) throw appError(503, UNANSWERED);
        started = await repeatStart(body);
      } else throw appError(503, UNANSWERED);
    } else started = await repeatStart(pending.body);
  } catch (error) {
    session.error = error.message;
    recordStartFailure(session, error);
    if (error.status && !pendingNativeRole(error) && !build && !session._launch_binding) delete session.unanswered_start;
    await hub.save(thread);
    throw error.status ? error : appError(503, UNANSWERED);
  }
  return adoptUnanswered(hub, thread, session, pending, started);
}

async function adoptUnanswered(hub, thread, session, pending, started) {
  const build = hasUnansweredBuild(session); delete session.unanswered_start;
  delete session._previous_lead;
  delete session.start_unconfirmed;
  delete session.error;
  delete session.start_failure;
  delete session.pending_start; clearWait(session);
  const identity = { name: session.name, attempt_id: session.attempt_id, started_by: session.started_by, queue: session.queue || [] };
  delete session._carry_on_at;
  Object.assign(session, started, identity, {
    token: pending.body.token,
    // The admitted identity is the frozen dispatch, never a later reading of the pins.
    ...(splitStart(pending.body) ? { model: pending.body.model, effort: pending.body.effort || null, quota_pool: pending.body.quota_pool, sign_in_generation: pending.body.sign_in_generation || null, account: pending.body.account?.id } : {}),
    launch_confirmed: true,
    ready: started.status === 'ready',
    live: true,
    first_message: (started.transport === 'native' && !!started.native_initial?.turn_id) || pending.first_message,
  });
  if (thread.project_lead) applyProjectLeadCapabilities(session, started);
  delete session.project_tools;
  if ((build || session._launch_binding) && ['stopped', 'ended'].includes(started.status)) {
    session.live = false;
    session.ended_at = started.stopped_at || new Date().toISOString();
  } else {
    if (session.first_message) { session.turn_started_at = new Date().toISOString(); beginTurn(session, session.turn_started_at); }
    delete session.ended_at;
  }
  adoptLeadReceipt(thread, session.role, started, pending.body);
  applyProjectTools(thread, started);
  refreshProjectTools(thread);
  if (session.live && quiet.watched(session) && session.first_message) session.owes_reply = true;
  markIdleIfFresh(session);
  leadInput.adoptNativeLaunch(session, started);
  await hub.save(thread);
  if (session.role === 'lead' && thread.slug && primaryRepo(thread).worktree && hub.registerPlan) {
    try { await hub.registerPlan(path.join(primaryRepo(thread).worktree, 'docs', 'plans', thread.slug)); }
    catch (error) { console.error('Could not register plan:', error); }
  }
  return session;
}
