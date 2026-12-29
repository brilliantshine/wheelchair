'use strict';
// Start an agent
module.exports = { startSession };
const { restoreLeadSelection, clearWait, standaloneBuild, isBuildChild, assertBuildStarter, assertWorkerTask, setWaitDetail, bindComparisonChild, hasChosenBase, comparisonPlan, projectLeadStart, pendingNativeRole, applyProjectLeadCapabilities, adoptLeadReceipt } = require('./start-checks');
const { refusal, appError, isAgentRefusal } = require('../state.js');
const projectLead = require('../project-lead.js');
const { splitStart, splitProvider, validPool } = require('./quota-pools');
const { resumeUnanswered } = require('./start-resume');
const { matches } = require('../../../machine/lib/thread-branch.js');
const { SESSION_ROLES, checkWorkerTier, preparePlacement } = require('./placement');
const settingsStore = require('../settings.js');
const crypto = require('node:crypto');
const planning = require('../planning.js');
const { isDeepStrictEqual } = require('node:util');
const { newSessionName, buildStartBody, provisionBuild, startOnMachine, recordStartFailure, UNANSWERED } = require('./start-request');
const { placementRequest } = require('../launch-admission.js');
const { special } = require('../assistant.js');
const { enqueue } = require('./queue');
const { outOfDate } = require('../ready.js');
const { isMultiRepoThread, primaryRepo } = require('../multi-repo.js');
const helperRecovery = require('../helper-recovery.js');
const { PROVIDERS } = require('../providers.js');
const comparisonWorkflow = require('../comparison-workflow.js');
const quotaPending = require('../quota-pending.js');
const usage = require('../usage.js');
const { holdSplitStart, heldSplitStart } = require('./start-split');
const { currentLiveLead } = require('../lead-recipient.js');
const { wakeOrdinary } = require('./delivery-wakes');
const { refreshProjectTools, applyProjectTools } = require('./tool-status');
const { beginTurn } = require('./turns');
const quiet = require('../quiet.js');
const { markIdleIfFresh } = require('./readiness');
const leadInput = require('../lead-input.js');


async function startSession(hub, thread, input, options = {}) {
  const placementState = {};
  try {
    return await startSessionAttempt(hub, thread, input, { ...options, placementState });
  } catch (error) {
    if (!placementState.dispatched && placementState.previousLead) {
      restoreLeadSelection(thread, placementState.session || { _previous_lead: placementState.previousLead });
      await hub.save(thread);
    }
    // An existing reservation may still run, or already have an unanswered launch.
    if (input._waiting && (input._waiting.unanswered_start || (input._waiting.live && input._waiting.pending_start))) delete error.agent_reason;
    throw error;
  }
}

async function startSessionAttempt(hub, thread, input, { backgroundLead = false, placementState = {} } = {}) {
  if (input.role !== 'lead' && require('../round-start.js').pending(thread)) throw refusal(409, 'a new round is starting');
  if (input.role !== 'lead' && require('../base-switch.js').preparing(thread)) throw refusal(409, require('../base-switch.js').refusal(thread));
  if (thread.project_lead) await projectLead.checkCurrent(hub, thread);
  // A frozen split dispatch is reconciled before anything is placed again.
  if (input._waiting?.unanswered_start && splitStart(input._waiting.unanswered_start.body) && input._waiting.unanswered_start.input) return resumeUnanswered(hub, thread, input._waiting);
  if (input.role !== 'lead' && !input._waiting?.unanswered_start) {
    await require('../branch-name.js').requireSettled(hub, thread);
    if (!thread.project_lead && !thread.assistant) {
      const branch = require('../branch-name.js').savedBranch(thread);
      input = { ...input };
      for (const key of ['branch', 'base', 'verify_ref']) {
        if (matches(input[key], thread.id)) input[key] = branch;
      }
      if (input._waiting?.pending_start) {
        for (const key of ['branch', 'base', 'verify_ref']) {
          if (matches(input._waiting.pending_start[key], thread.id)) input._waiting.pending_start[key] = branch;
        }
      }
    }
  }
  if (input.post_verify) {
    const card = thread.cards.find(c => c.id === input.post_verify && c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at);
    if (!card) {
      if (input._waiting) { Object.assign(input._waiting, { live: false, status: 'stopped', ended_at: new Date().toISOString() }); delete input._waiting.pending_start; clearWait(input._waiting); await hub.save(thread); return input._waiting; }
      throw refusal(422, 'that post-verification card is no longer running');
    }
  }
  // A confirmed Archive closes the thread to every start, including one admitted from an older copy.
  if (await require('../archive-confirmed.js').closedNow(hub, thread.id) || require('../archive-confirmed.js').closed(thread)) throw refusal(409, 'this thread is archived');
  const role = input.role;
  if (!SESSION_ROLES.has(role)) throw refusal(400, 'unknown role');
  if (!thread.assistant) await settingsStore.projectAdmission(hub, thread.machine, thread.project);
  if (thread.project_lead) await projectLead.guard(hub, thread);
  require('../handoff.js').refuseFrozen(hub, thread);
  const title = typeof input.title === 'string' ? input.title.trim().slice(0, 80) : '';
  // Spec §2: check the highest tier before a provider is chosen or a wait is queued.
  await checkWorkerTier(hub, role, input.tier);
  thread.local_run_id ||= crypto.randomUUID();
  const reserved = input._waiting;
  if (role === 'sub-lead' && reserved) {
    if (!Object.hasOwn(reserved.pending_start, 'build_press')) {
      reserved.pending_start.build_press = planning.pressAtReservation(thread, reserved);
      input.build_press = reserved.pending_start.build_press;
      if (input.build_press) reserved.comparison_build ||= standaloneBuild(reserved.local_run_id || thread.local_run_id, input.build_press);
    }
    try { await planning.assertBuild(hub, thread, { waiting: input._waiting }); }
    catch (error) {
      if (error.status === 409) {
        Object.assign(input._waiting, { live: false, status: 'stopped', ended_at: new Date().toISOString(), error: error.message });
        delete input._waiting.pending_start; clearWait(input._waiting);
        await hub.save(thread);
      }
      throw error;
    }
  }
  const approval = input.build_press && thread.cards.find(card => card.id === input.build_press.card);
  const roundSessions = require('../rounds.js').currentSessions(thread);
  const priorBuild = role === 'sub-lead' && thread.comparison_build?.run_id === thread.local_run_id
    && roundSessions.some(s => s.role === 'sub-lead' && !planning.is(s) && s.local_run_id === thread.local_run_id && (s.launch_confirmed || s.worktree) && isDeepStrictEqual(s.comparison_build, thread.comparison_build)) ? thread.comparison_build : null;
  const legacyStarted = role === 'sub-lead' && roundSessions.some(s => s.role === 'sub-lead' && !planning.is(s) && s.local_run_id === thread.local_run_id && !s.comparison_build && (s.launch_confirmed || s.worktree));
  const binding = reserved?.comparison_build || input.comparison_build || priorBuild || (approval
    ? (legacyStarted ? standaloneBuild(thread.local_run_id, input.build_press) : approval._comparison_build || standaloneBuild(thread.local_run_id, input.build_press))
    : legacyStarted ? standaloneBuild(thread.local_run_id, null) : null);
  // Retired split dispatches are owned by the interrupted-start recovery path, including
  // any subsequent placement waits. Their original report binding remains authoritative.
  const retiredDispatch = Boolean(reserved?.retired_dispatches?.length);
  const undispatchedWorker = role === 'worker' && reserved && !reserved.unanswered_start && !retiredDispatch
    && (binding?.mode === 'comparison' || input.comparison_build?.mode === 'comparison' || reserved.comparison_report);
  const refuseWorkerWait = async (error) => {
    if (undispatchedWorker && error.status === 409) {
      Object.assign(reserved, { live: false, status: 'stopped', ended_at: new Date().toISOString(), error: error.message, _launch_failure: { status: 409, message: error.message } });
      delete reserved.pending_start; clearWait(reserved); await hub.save(thread);
    }
  };
  try {
    if (binding && (binding.run_id !== thread.local_run_id || !['standalone', 'comparison'].includes(binding.mode))) throw refusal(409, 'stale build binding');
    if (binding && isBuildChild(role)) assertBuildStarter(thread, input.started_by, binding, true);
  } catch (error) {
    if (undispatchedWorker) await refuseWorkerWait(error);
    else if (reserved && binding && isBuildChild(role) && binding.run_id === thread.local_run_id && ['standalone', 'comparison'].includes(binding.mode)) {
      Object.assign(reserved, { live: false, status: 'stopped', ended_at: new Date().toISOString(), error: error.message });
      delete reserved.pending_start; clearWait(reserved);
      await hub.save(thread);
    }
    throw error;
  }
  if (role === 'sub-lead' && binding) {
    if (priorBuild && !isDeepStrictEqual(priorBuild, binding)) throw refusal(409, 'build binding conflicts');
    thread.comparison_build = structuredClone(binding);
    await hub.save(thread);
  }
  const checkWorker = async () => {
    if (retiredDispatch) return false;
    try { await assertWorkerTask(hub, thread, input, binding); return true; }
    catch (error) { await refuseWorkerWait(error); throw error; }
  };
  const placement = await preparePlacement(hub, thread, role, { ...input, comparison_build: binding || input.comparison_build });
  if (placement.wait && input._recovery) throw appError(503, 'replacement placement is pending');
  if (placement.wait) {
    const workerEligible = await checkWorker();
    const { selection } = placement;
    const waiting = input._waiting || {
      name: input.name || newSessionName(thread, role), role, started_by: input.started_by || null,
      token: crypto.randomBytes(32).toString('hex'), attempt_id: input.attempt_id || null,
      queue: [], ready: false, live: true, created_at: new Date().toISOString(),
    };
    waiting._placement ??= placementRequest(input);
    if (input._launch_binding) waiting._launch_binding = input._launch_binding;
    waiting.local_run_id ||= thread.local_run_id;
    if (binding) waiting.comparison_build = binding;
    if (input.post_verify) waiting.post_verify_card = input.post_verify;
    if (input.round !== undefined && waiting.round === undefined) waiting.round = input.round;
    if (title) waiting.title = title;
    if (typeof input.brief === 'string') waiting.brief = input.brief;
    const { _waiting, _first_message, ...startInput } = input;
    Object.assign(waiting, { live: true, status: 'waiting', waiting_until: selection.wait.until, waiting_reason: selection.wait.reason, waiting_provider: selection.wait.provider, pending_start: waiting.pending_start || startInput });
    setWaitDetail(waiting, selection.wait);
    if (!input._waiting) thread.sessions.push(waiting);
    if (!input._waiting && role === 'lead' && !special(thread)) waiting.launch_confirmed ??= false;
    try {
      bindComparisonChild(thread, waiting, input, { thread_id: thread.id, role, name: waiting.name, attempt_id: waiting.attempt_id, started_by: waiting.started_by }, workerEligible);
    } catch (error) { if (!input._waiting) thread.sessions.splice(thread.sessions.indexOf(waiting), 1); throw error; }
    if (role === 'lead' && _first_message) {
      await enqueue(hub, thread, waiting.name, _first_message.text, _first_message.source, false, { _entry: _first_message, save: false, deliver: false });
      waiting._first_message_id = _first_message.id;
    }
    if (role === 'lead') await require('../signin-requests.js').reconcileSelection(hub, thread, waiting, selection);
    await require('../start-problems.js').syncCard(hub, thread);
    if (role === 'lead' && !thread.lead_name) await hub.saveWithLeadName(thread);
    else await hub.save(thread);
    return waiting;
  }
  const { selection, cli, resolved, settings, layers, sessionEffort, previousLead } = placement;
  placementState.previousLead = previousLead;
  // Spec "Machine service on the hub": no new sessions while that service runs another commit.
  // A service that can't be reached falls through to the start, which records the failure.
  const current = await hub.call(thread.machine, '/v1/status', 'GET').catch(() => null);
  if (current && await outOfDate(hub, current)) throw refusal(409, 'machine service out of date');
  // An older machine ignores base_branch, so a chosen base needs a status to check it by.
  if ((binding || hasChosenBase(thread)) && !current) {
    throw appError(503, 'machine service status unavailable');
  }
  if (binding && current.comparison_launch !== 1) {
    throw refusal(409, 'machine service does not support guarded build launches');
  }
  if (role === 'lead' && isMultiRepoThread(thread) && !thread.worktree && thread.sessions.some(s => s !== input._waiting && s.role === 'lead')) {
    const running = await hub.client.handoff(thread.machine, { action: 'running', thread_id: thread.id });
    const prefix = `wc-${thread.id}-lead`;
    const names = (running.names || []).filter(name => name === prefix || (name.startsWith(prefix) && /^-\d+$/.test(name.slice(prefix.length))));
    if (names.length) { const killed = await hub.client.handoff(thread.machine, { action: 'kill', thread_id: thread.id, names }); if ((killed.names || []).some(name => names.includes(name))) throw appError(409, 'The previous agent is still stopping; try again in a minute'); }
  }
  if (role === 'sub-lead' && (input._waiting || input.build_press)) {
    // Placement can launch now. Revalidate once more, against the committed plan, immediately
    // before this builder's first machine request, whether it ran straight on or waited.
    const waiting = input._waiting;
    try { await planning.assertBuild(hub, thread, { waiting: waiting || { pending_start: { build_press: input.build_press } } }); }
    catch (error) {
      if (error.status === 409 && waiting) {
        Object.assign(waiting, { live: false, status: 'stopped', ended_at: new Date().toISOString(), error: error.message });
        delete waiting.pending_start; clearWait(waiting);
        await hub.save(thread);
      }
      throw error;
    }
  }
  const workerEligible = await checkWorker();
  const token = input._waiting?.token || crypto.randomBytes(32).toString('hex');
  const session = input._waiting || {
    name: input.name || newSessionName(thread, role),
    role,
    started_by: input.started_by || null,
    token,
    cli,
    attempt_id: input.attempt_id || null,
    local_run_id: thread.local_run_id,
    status: 'starting',
    queue: [],
    ready: false,
    live: true,
    created_at: new Date().toISOString(),
    template_id: layers.template?.id || null,
    ...(role === 'lead' ? { style_version: settings.style_version } : {}),
  };
  if (previousLead) session._previous_lead ||= previousLead;
  placementState.session = session;
  session._placement ??= placementRequest(input);
  if (input._launch_binding) session._launch_binding = input._launch_binding;
  if (input.task) session._helper_task = input.task;
  if (input.role === 'worker' && input.replaces) {
    const original = thread.sessions.find(item => item.name === input.replaces);
    if (original) session._helper_replacement = {
      original: helperRecovery.identity(original), task: input.task, run: thread.local_run_id,
    };
  }
  session.local_run_id ||= thread.local_run_id;
  if (input.post_verify) session.post_verify_card = input.post_verify;
  if (input.round !== undefined && session.round === undefined) session.round = input.round;
  if (title) session.title = title;
  if (typeof input.brief === 'string') session.brief = input.brief;
  if (!input._waiting) thread.sessions.push(session);
  const split = splitProvider(selection.provider) && validPool(selection.quota_pool);
  // Retirement needs an exact dispatch ID, so a split start without a caller attempt gets one.
  if (split && !session.attempt_id) session.dispatch_attempt_id ||= crypto.randomUUID();
  // A provider without an effort setting (Kimi) never carries one, even when the start request did.
  Object.assign(session, { live: true, model: resolved.model, effort: sessionEffort, ...(split ? { quota_pool: selection.quota_pool, sign_in_generation: selection.sign_in_generation || null } : {}), status: 'starting', cli, provider: selection.provider, account: selection.account.id, template_id: layers.template?.id || null, ...(role === 'lead' ? { style_version: settings.style_version } : {}) });
  if (selection.note) session.note = selection.note;
  delete session.pending_start; clearWait(session);
  await require('../start-problems.js').syncCard(hub, thread);
  const firstMessage = PROVIDERS[selection.provider].typesRoleMessage || Boolean(input.brief);
  const startBody = buildStartBody(thread, session, { role, cli, selection, resolved, sessionEffort, layers }, settings, input);
  if (binding) {
    if (session.dispatch_attempt_id) {
      startBody.dispatch_attempt_id = session.dispatch_attempt_id;
      startBody.attempt_id = session.attempt_id;
    }
    session.comparison_build = binding;
    try {
      if (input._recovery) {
        const recovery = input._recovery;
        const round = thread.comparison_rounds.find(r => r.id === recovery.binding.round_id);
        const child = { name: session.name, attempt_id: session.attempt_id, started_by: session.started_by, machine: thread.machine, revision: structuredClone(round.revision), replaces: recovery.binding.reporter };
        session.comparison_report = { round_id: round.id, slot: recovery.binding.slot, pass: round.pass, revision: structuredClone(round.revision), slot_count: round.slots.length, replaces: recovery.binding.reporter };
        session._comparison_plan = comparisonPlan(input);
        startBody.comparison_report = structuredClone(session.comparison_report);
        startBody.recovery_replaces = { binding: structuredClone(recovery.binding) };
        require('../comparison-replacement.js').reserve(thread, thread.sessions.find(s => s.name === session.started_by), { binding: recovery.binding, child, request: input._recovery.request, custody: recovery.custody, stop: recovery.stop });
      } else bindComparisonChild(thread, session, input, startBody, workerEligible);
    } catch (error) { if (!input._waiting) thread.sessions.splice(thread.sessions.indexOf(session), 1); throw error; }
    if (role === 'sub-lead' && !session.comparison_capture_grant) {
      const predecessor = [...roundSessions].reverse().find(s => s !== session && s.role === 'sub-lead' && !s.live && s.status === 'stopped' && !planning.is(s) && !s.post_verify_card && s.local_run_id === thread.local_run_id && (!s.machine || s.machine === thread.machine) && (isDeepStrictEqual(s.comparison_build, binding) || (!s.comparison_build && binding.mode === 'standalone')) && s.worktree && s.worktree === thread.worktree && (s.attempt_id || binding.mode === 'standalone'));
      if (predecessor) {
        const grant = comparisonWorkflow.captureGrant(thread, session, predecessor, { thread_id: thread.id, machine: thread.machine, local_run_id: thread.local_run_id, name: predecessor.name, attempt_id: predecessor.attempt_id, replacement_name: session.name, replacement_attempt_id: session.attempt_id, build: binding });
        grant.predecessors = grant.predecessors.filter(parent => thread.sessions.some(s => s.name === parent.name && s.attempt_id === parent.attempt_id && s.status === 'stopped' && !s.live && s.worktree === thread.worktree));
        for (const parent of grant.predecessors) parent.reporters = parent.reporters.filter(reporter => thread.sessions.some(s => s.name === reporter.name && s.attempt_id === reporter.attempt_id && s.status === 'stopped' && !s.live));
        session.comparison_capture_grant = grant;
      }
    }
    if (session.comparison_capture_grant) startBody.comparison_capture_grant = session.comparison_capture_grant;
    startBody.comparison_build = binding;
    startBody.expected_version = hub.codeVersion;
    session.comparison_build = binding;
    session.unanswered_start = { body: startBody, build_press: input.build_press, from_waiting: Boolean(reserved),
      first_message: firstMessage };
  }
  // A split start is frozen before its first POST: account, machine, pool, model, effort,
  // generation and the exact request. A crash or lost reply can only repeat or retire it.
  if (split) {
    const { _waiting, _first_message, ...request } = input;
    session.unanswered_start = { ...session.unanswered_start, body: startBody, machine: thread.machine, input: request, first_message: firstMessage };
  }
  if (session._launch_binding && !session.unanswered_start) {
    session.unanswered_start = { body: startBody, first_message: firstMessage };
  }
  if (role === 'lead' && input._first_message) {
    await enqueue(hub, thread, session.name, input._first_message.text, input._first_message.source, false, { _entry: input._first_message, save: false, deliver: false });
    session._first_message_id = input._first_message.id;
  }
  if (role === 'lead' && !special(thread)) {
    session.launch_confirmed ??= false;
    session.start_unconfirmed = true;
  }
  if (role === 'lead' && !thread.lead_name) await hub.saveWithLeadName(thread);
  else await hub.save(thread);

  if (input._recovery) return { thread_id: thread.id, machine: thread.machine, name: session.name, attempt_id: session.attempt_id, body: structuredClone(startBody), binding: structuredClone(input._recovery.binding) };

  // The writes above awaited: a pending quota saved meanwhile for this exact scope still fences the start.
  const lateFence = split && quotaPending.fence(hub, { machine: await usage.canonicalAgyMachine(hub, thread.machine), account: selection.account.id, quota_pool: selection.quota_pool, sign_in_generation: selection.sign_in_generation });
  if (lateFence) {
    delete session.start_unconfirmed;
    holdSplitStart(session, lateFence.reason, { provider: selection.provider, quota_pool: selection.quota_pool, retry_at: lateFence.retry_at, blocked_until: null });
    await hub.save(thread);
    return heldSplitStart(session);
  }
  const startObservedAt = Date.now();
  const onDispatch = () => { placementState.dispatched = true; };
  const launch = () => binding ? provisionBuild(hub, thread, startBody, onDispatch) : startOnMachine(hub, thread.machine, startBody, { onDispatch });
  const context = { split, startBody, input, firstMessage, resolved, sessionEffort, token, selection, role, startObservedAt, placementState };
  if (backgroundLead && thread.project_lead && role === 'lead' && !binding) {
    // Start under the removal fence, then settle against the saved launch. Never
    // overwrite a message, stop or machine event that arrived during the POST.
    const pending = await settingsStore.withProjectDispatch(hub, thread.machine, thread.project, async () => {
      await projectLead.checkCurrent(hub, thread);
      return { result: launch().then(started => ({ started }), error => ({ error })) };
    });
    hub.trackDelivery(async () => {
      const outcome = await pending.result;
      const wake = await hub.withThread(thread.id, async () => {
        const fresh = await hub.thread(thread.id);
        const current = currentLiveLead(fresh);
        if (fresh.archived || fresh.machine !== thread.machine || fresh.stop_pending
            || current?.name !== session.name || current.token !== token
            || current.status !== 'starting' || current.attempt_id !== session.attempt_id) return false;
        try {
          await finishStart(hub, fresh, current, context, outcome);
          await projectLead.recordStart(hub, fresh.id, null);
          return true;
        } catch (error) {
          await projectLead.recordStart(hub, fresh.id, error, { publish: true });
          return false;
        }
      });
      if (wake && !hub.closed) await wakeOrdinary(hub, thread.id, session.name);
    });
    return session;
  }
  const outcome = await projectLeadStart(hub, thread, launch).then(started => ({ started }), error => ({ error }));
  return finishStart(hub, thread, session, context, outcome);
}

async function finishStart(hub, thread, session, context, { started, error }) {
  const { split, startBody, input, firstMessage, resolved, sessionEffort, token, selection, role, startObservedAt, placementState } = context;
  const { diagnostic: launchDiagnostic } = require('../launch-admission.js');
  if (error) {
    recordStartFailure(session, error);
    const splitHeld = split && (!error.status || error.status >= 500 || error.status === 409);
    if (!placementState.dispatched && !splitHeld) {
      restoreLeadSelection(thread, session);
      delete session.start_unconfirmed; delete session.unanswered_start;
      Object.assign(session, { status: 'failed', live: false, ended_at: new Date().toISOString(), error: error.message });
      refreshProjectTools(thread);
      if (session._launch_binding) session._launch_failure = { status: error.status || 500, message: error.message, ...(isAgentRefusal(error) ? { agent_reason: true } : {}) };
      await hub.save(thread);
      throw error;
    }
    if (session._launch_binding) {
      launchDiagnostic('hub-machine-start', session.attempt_id, startObservedAt, !error.status || error.status >= 500 ? 'absent-receipt' : 'terminal-refusal', true);
    }
    if ((error.status >= 400 && error.status < 500 && !(split && error.status === 409))
        || ['base_missing', 'unreachable'].includes(error.code)) restoreLeadSelection(thread, session);
    // Spec S5: a first start that cannot get its branch is a definite refusal the user can answer.
    const baseProblem = role === 'lead' && !thread.worktree && !special(thread) && Boolean(error.status)
      && ['base_missing', 'unreachable'].includes(error.code);
    if (baseProblem) {
      delete session.start_unconfirmed;
      Object.assign(session, { status: 'failed', live: false, ended_at: new Date().toISOString(), error: error.message });
      if (session._launch_binding) session._launch_failure = { status: error.status, message: error.message, ...(isAgentRefusal(error) ? { agent_reason: true } : {}) };
      delete session.unanswered_start;
      thread.base_problem = { code: error.code, message: error.message, branch: error.branch, ...(error.alias ? { alias: error.alias } : {}) };
      // A start that waited for an account already had messages queued on it.
      const queued = (session.queue || []).filter(message => message.source === 'user' || message.source === 'context');
      if (queued.length) (thread._base_held ||= []).push(...queued);
      session.queue = [];
      if (thread.queues?.[session.name]) thread.queues[session.name] = session.queue;
      await hub.save(thread);
      error.baseProblem = true;
      throw error;
    }
    if (splitHeld) {
      // Still open: the waiting retry repeats it, or retires it after a refusal or a change.
      const reason = error.body?.error || error.message;
      if (error.status === 409) session.unanswered_start.refused = String(reason).slice(0, 300);
      holdSplitStart(session, reason);
      await hub.save(thread);
      return heldSplitStart(session);
    }
    // Leave no session claiming to be "starting" forever: record why it never started.
    Object.assign(session, { status: 'failed', live: false, ended_at: new Date().toISOString(), error: error.message });
    refreshProjectTools(thread);
    if (!error.status || pendingNativeRole(error) || (session._launch_binding && error.status >= 500)) {
      session.unanswered_start ||= { body: startBody, build_press: input.build_press, first_message: firstMessage };
      await hub.save(thread);
      throw appError(503, UNANSWERED);
    }
    if (error.status >= 400 && error.status < 500 && !pendingNativeRole(error)) delete session.start_unconfirmed;
    if (session._launch_binding) session._launch_failure = { status: error.status, message: error.message, ...(isAgentRefusal(error) ? { agent_reason: true } : {}) };
    delete session.unanswered_start;
    await hub.save(thread);
    throw error;
  }
  delete session.start_failure;
  if (session._launch_binding) launchDiagnostic('hub-machine-start', session.attempt_id, startObservedAt, 'success');
  delete session.start_unconfirmed;
  delete session.unanswered_start;
  delete session._previous_lead;
  applyProjectTools(thread, started);
  const identity = { name: session.name, attempt_id: session.attempt_id, started_by: session.started_by, queue: session.queue };
  Object.assign(session, started, {
    ...identity,
    model: resolved.model, effort: sessionEffort,
    token,
    provider: selection.provider,
    account: selection.account.id,
    queue: identity.queue || [],
    launch_confirmed: true,
    ready: started.status === 'ready',
    live: true,
    // A native role turn can be active even when the terminal provider
    // would have started idle with the role supplied on the command line.
    first_message: (started.transport === 'native' && !!started.native_initial?.turn_id) || firstMessage,
  });
  if (thread.project_lead) applyProjectLeadCapabilities(session, started);
  delete session.project_tools;
  if (session.first_message) { session.turn_started_at = new Date().toISOString(); beginTurn(session, session.turn_started_at); }
  delete session.ended_at;
  if (quiet.watched(session) && session.first_message) session.owes_reply = true;
  markIdleIfFresh(session);
  leadInput.adoptNativeLaunch(session, started);
  adoptLeadReceipt(thread, role, started, input);
  if (role === 'lead') delete thread.base_problem;
  const wakeFirstMessage = session._first_message_id && session.queue?.some(item => item.id === session._first_message_id);
  delete session._first_message_id;
  await hub.save(thread);
  if (role === 'lead' && thread.slug && thread.worktree && hub.registerPlan) {
    try { await hub.registerPlan(require('node:path').join(primaryRepo(thread).worktree, 'docs', 'plans', thread.slug)); }
    catch (error) { console.error('Could not register plan:', error); }
  }
  if (wakeFirstMessage) hub.trackDelivery(() => wakeOrdinary(hub, thread.id, session.name));
  return session;
}
