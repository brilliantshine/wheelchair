'use strict';
// Requests agents make about other agents
module.exports = { sessionRequest };
const { session } = require('./session-lookup');
const helperRecovery = require('../helper-recovery.js');
const { appError, refusal } = require('../state.js');
const { publicSession } = require('./public-view');
const { stopSession } = require('./stop');
const planning = require('../planning.js');
const { projectToolProblems } = require('./tool-status');
const settingsStore = require('../settings.js');
const { reviewFamilies } = require('../balancer.js');
const { special } = require('../assistant.js');
const quiet = require('../quiet.js');
const { ALLOWED_START, comparisonPlan, hasUnansweredBuild, isBuildChild } = require('./start-checks');
const { isDeepStrictEqual } = require('node:util');
const { resumeUnanswered } = require('./start-resume');
const { startSession } = require('./start');
const { antigravitySelection: { PHYSICAL_CLI } } = require('../../../connectors');


async function sessionRequest(hub, payload, options = {}) {
  if (Object.hasOwn(payload, 'inherited_pool')) { payload = { ...payload }; delete payload.inherited_pool; }
  const thread = await hub.threadBySession(payload.calling_session);
  const caller = session(thread, payload.calling_session);
  if (['recovery-read', 'recovery-settle'].includes(payload.action)) return helperRecovery.request(hub, thread, caller, payload);
  if (thread.project_lead) {
    if (!['start', 'list', 'stop'].includes(payload.action)) throw appError(403, "a project lead can't do that");
    if (payload.action === 'list') return { sessions: thread.sessions.map(publicSession) };
    const currentLead = require('../lead-recipient.js').currentLiveLead(thread);
    if (caller.role !== 'lead' || caller.name !== currentLead?.name) {
      throw (payload.action === 'start' ? refusal : appError)(403, 'only the current live project lead may start or stop helpers');
    }
    await require('../project-lead.js').checkCurrent(hub, thread);
    if (require('../project-follow-delivery.js').followTurnScope(thread, caller.name).fenced) {
      throw (payload.action === 'start' ? refusal : appError)(403, 'cannot start or stop helpers during a follow-update turn');
    }
    if (payload.action === 'stop') {
      const target = session(thread, payload.name);
      if (target.role !== 'researcher') throw appError(403, 'a project lead may only stop researcher helpers');
      return stopSession(hub, thread, caller, payload.name);
    }
    if (payload.role !== 'researcher') throw refusal(403, 'a project lead may only start researcher helpers');
    const disallowed = ['purpose', 'input_commit', 'post_verify', 'round', 'effort', 'replaces'];
    if (disallowed.some((k) => payload[k] !== undefined) || Object.keys(payload).some((k) => k.startsWith('verification_') && payload[k] !== undefined)) {
      throw refusal(400, 'a project lead researcher helper cannot set that option');
    }
  }
  if (['start', 'stop', 'planning-close', 'planning-supersede', 'switch-base', 'create-branch'].includes(payload.action) && require('../succession.js').gateClosed(caller)) throw (payload.action === 'start' ? refusal : appError)(409, 'Lead initialization is still gated: finish the context-only turn first.');
  if (['switch-base', 'create-branch'].includes(payload.action)) return require('../base-switch.js').request(hub, thread, caller, payload);
  if (['start', 'stop'].includes(payload.action) && planning.is(caller)) throw (payload.action === 'start' ? refusal : appError)(403, 'a planning assignment cannot start or stop sessions');
  if (payload.action === 'planning-result') return planning.lookup(thread, caller, payload.id);
  if (payload.action === 'planning-close') return planning.closeRequest(hub, thread, caller, payload.id, payload.as);
  if (payload.action === 'planning-supersede') return planning.supersede(hub, thread, caller, payload.id);
  if (payload.action === 'history') {
    if (caller.role !== 'lead' || (payload.thread && payload.thread !== thread.id)) throw appError(403, 'history is for the thread lead');
    return require('../history.js').threadHistory(hub, thread, { before: payload.before, limit: payload.limit });
  }
  if (payload.action === 'leads') {
    if (caller.role !== 'lead') throw appError(403, 'only a lead may list other leads');
    return require('../peers.js').listLeads(hub, thread, { allProjects: payload.all_projects === true });
  }
  if (payload.action === 'list') {
    const problems = projectToolProblems(thread.project_tools && thread.project_tools.state, thread.sessions).map((line) => line.text);
    const leadEntry = require('../lead-recipient.js').currentLiveLead(thread) || [...thread.sessions].reverse().find((item) => item.role === 'lead' && !item.succession_candidate && !item.succession_failed);
    const listed = thread.sessions.map((item) => (item === leadEntry ? { ...publicSession(item), project_tools: { problems } }
      : caller.role === 'lead' && planning.is(item) ? { ...publicSession(item), assignment: planning.metadata(item) } : publicSession(item)));
    const config = await settingsStore.load(hub);
    const mode = settingsStore.projectPrCiWaitFor(config, thread.project);
    const pr_ci_wait = thread.multi_repo
      ? { mode, ci_seen_repos: thread.multi_repo.repos.filter(r => settingsStore.projectCiSeenFor(config, r.path)).map(r => r.alias).sort() }
      : { mode, ci_seen: settingsStore.projectCiSeenFor(config, thread.project) };
    const pv = require('../rounds.js').currentCards(thread).reverse().find(c => c.kind === 'post_verify' && !c.retracted_at);
    const post_verify = pv ? { id: pv.id, state: pv.state, head: pv.head, commits: pv.commits } : null;
    const comparison_mode = caller.role === 'sub-lead' && caller.live && !planning.is(caller)
      ? (caller.local_run_id === thread.local_run_id && caller.comparison_build?.mode === 'comparison' ? 'comparison' : 'standalone') : undefined;
    let verification_recovery;
    if (comparison_mode === 'comparison') {
      try { verification_recovery = require('../comparison-recovery.js').list(thread, caller); }
      catch { /* A stale or ambiguous build owner cannot read recovery status. */ }
    }
    const linear = caller.role === 'lead' ? await hub.linearUpdates.sessionField(thread) : undefined;
    return { ...(linear ? { linear } : {}), ...require('../threads.js').baseBranchField(thread), ...require('../base-switch.js').contextField(thread), post_verify, sessions: listed, review_families: await reviewFamilies(hub, thread), verification: settingsStore.effectiveVerification(thread, config), pr_ci_wait, ...(comparison_mode ? { comparison_mode } : {}), ...(verification_recovery?.length ? { verification_recovery } : {}) };
  }
  if (payload.action === 'stop') return stopSession(hub, thread, caller, payload.name);
  if (payload.action === 'start' && payload.post_verify !== undefined && (payload.role !== 'verifier' || caller.role !== 'lead')) throw refusal(422, 'post_verify is only allowed for a lead-started verifier');
  if (payload.action === 'start' && special(thread) && !(thread.project_lead && payload.role === 'researcher')) throw refusal(403, 'the assistant starts threads, not helpers');
  if (payload.action === 'start') require('../handoff.js').refuseFrozen(hub, thread);
  if (payload.action === 'start' && (payload.purpose !== undefined || payload.input_commit !== undefined)) {
    if (payload.purpose !== 'planning') throw refusal(400, 'the only purpose is planning, which takes --input-commit');
    const result = await planning.start(hub, thread, caller, payload);
    if (quiet.revive(hub, thread, caller)) await hub.save(thread);
    return result;
  }
  if (payload.action === 'start' && payload.round !== undefined && (payload.role !== 'reviewer' || !((typeof payload.round === 'number' && Number.isInteger(payload.round)) || (typeof payload.round === 'string' && /^[0-9]+$/.test(payload.round))) || !Number.isSafeInteger(Number(payload.round)) || Number(payload.round) < 1)) throw refusal(400, '--round requires a positive integer and is only allowed for reviewers');
  if (payload.action === 'start' && payload.effort !== undefined && (caller.role !== 'sub-lead' || payload.role !== 'worker')) throw refusal(400, 'effort can only be set for a worker');
  if (payload.action !== 'start' || !ALLOWED_START[caller.role]?.has(payload.role)) {
    throw refusal(403, `${caller.role} may not start that session`);
  }
  // The provider is chosen at start; a GPT worker refuses max there (startSession).
  if (payload.effort !== undefined && !['low', 'medium', 'high', 'xhigh', 'max'].includes(payload.effort)) throw refusal(400, 'effort must be one of low, medium, high, xhigh, max');
  if (typeof payload.attempt_id !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(payload.attempt_id)) throw refusal(400, 'a valid attempt_id is required');
  if (payload.role === 'verifier' && payload.verification_round && !options.recovery) require('../comparison-replacement.js').guardLaunch(thread, payload.verification_round, payload.verification_slot);
  const launchBinding = {
    request: require('../launch-admission.js').requestDigest(payload),
    caller_instance: caller.session_instance || null,
  };
  const sameAttempt = (item) => item.started_by === caller.name && item.attempt_id === payload.attempt_id;
  const finishStart = async (result) => {
    if (quiet.revive(hub, thread, caller)) await hub.save(thread);
    return result;
  };
  if (thread.sessions.some((item) => sameAttempt(item) && planning.is(item))) throw appError(409, 'that attempt id already names a planning assignment');
  const unanswered = thread.sessions.find((item) => sameAttempt(item) && item.unanswered_start);
  const duplicate = thread.sessions.find((item) => sameAttempt(item) && item.live);
  const prior = unanswered || duplicate || thread.sessions.find(sameAttempt);
  // The prior attempt can still launch or may already have launched. Only its saved
  // definite refusal proves that a conflict cannot conceal an existing effect.
  const priorConflict = prior?._launch_failure?.agent_reason && !prior.unanswered_start && !prior.launch_confirmed && !(prior.live && prior.pending_start) ? refusal : appError;
  if (prior?._launch_binding && !isDeepStrictEqual(prior._launch_binding, launchBinding)) throw priorConflict(409, 'that attempt id binds a different launch request');
  if (prior?._comparison_plan && (prior.role !== payload.role || !isDeepStrictEqual(prior._comparison_plan, comparisonPlan(payload)))) throw priorConflict(409, 'comparison start conflicts');
  if (prior?._launch_failure) throw (prior._launch_failure.agent_reason ? refusal : appError)(prior._launch_failure.status, prior._launch_failure.message);
  if (!unanswered && prior?._launch_binding && (prior.launch_confirmed || prior.status === 'waiting')) return finishStart({ session: publicSession(prior), duplicate: true });
  if (unanswered && unanswered.role !== payload.role) throw appError(409, 'that attempt id names a different role');
  if (unanswered) return finishStart({ session: publicSession(await resumeUnanswered(hub, thread, unanswered)), duplicate: true });
  // A legacy ended record does not prove the original request.  Never turn an
  // attempt whose outcome cannot be bound back to that request into a new start.
  if (thread.sessions.some(sameAttempt)) throw appError(409, 'that attempt id has an ambiguous historical launch');
  if (payload.role === 'worker' && payload.replaces) {
    const original = session(thread, payload.replaces);
    if (original._helper_task && original._helper_task !== payload.task) throw refusal(409, 'replacement names a different task');
  }
  if (payload.role === 'sub-lead' && thread.sessions.some(item => item.role === 'sub-lead' && hasUnansweredBuild(item))) {
    throw refusal(409, 'a previous build launch is still unanswered');
  }
  if (payload.role === 'sub-lead' && thread.sessions.some((item) => item.role === 'sub-lead' && item.live)) {
    throw refusal(409, 'a live sub-lead already exists');
  }
  // After delegated planning, an accepted press holds only while the plan still reads approved.
  // Duplicate and unanswered attempts have returned above, so this admits new builds only.
  const build_press = payload.role === 'sub-lead' ? await planning.assertBuild(hub, thread) : undefined;
  const started = await startSession(hub, thread, {
    role: payload.role,
    post_verify: payload.post_verify,
    provider: payload.provider,
    not_provider: payload.not_provider,
    ...(payload.quota_pool !== undefined ? { quota_pool: payload.quota_pool } : {}),
    ...(payload.cli === PHYSICAL_CLI || (payload.quota_pool !== undefined && payload.cli !== undefined) ? { cli: payload.cli } : {}),
    started_by: caller.name,
    attempt_id: payload.attempt_id,
    _launch_binding: launchBinding,
    ...(options.recovery ? { _recovery: options.recovery } : {}),
    ...(payload.round !== undefined ? { round: Number(payload.round) } : {}),
    ...(payload.task !== undefined ? { task: payload.task } : {}),
    ...(payload.replaces !== undefined ? { replaces: payload.replaces } : {}),
    ...(payload.verification_round !== undefined ? { verification_round: payload.verification_round } : {}),
    ...(payload.verification_slot !== undefined ? { verification_slot: payload.verification_slot } : {}),
    ...(payload.verification_replaces !== undefined ? { verification_replaces: payload.verification_replaces } : {}),
    brief: payload.brief,
    ...(payload.role === 'sub-lead' ? { build_press } : {}),
    ...(caller.role === 'sub-lead' && isBuildChild(payload.role) && caller.comparison_build ? { comparison_build: caller.comparison_build } : {}),
    title: payload.title,
    tier: payload.tier,
    effort: payload.effort,
    // Spec "Branches and checkouts": the mapper, designer, reviewers and the sub-lead run in the thread's
    // own worktree; a worker gets a branch cut from the thread's branch; a verifier checks the
    // thread's branch as it stands, commits not yet pushed included.
    ...(['mapper', 'designer', 'reviewer', 'sub-lead', 'researcher'].includes(payload.role) && !thread.project_lead ? { worktree: thread.worktree, branch: thread.branch } : {}),
    base: payload.role === 'worker' ? thread.branch : undefined,
    verify_ref: payload.role === 'verifier' ? thread.branch : undefined,
    ...(payload.role === 'worker' && payload.replaces ? await replacedWorker(hub, thread, payload.replaces, caller, payload.task) : {}),
  });
  if (options.recovery) return started;
  return finishStart({ session: publicSession(started), ...(started.note ? { note: started.note } : {}) });
}

// A replacement worker shares the old worker's worktree, so the old one must really be gone: the
// hub's own record can say "ended" while its tmux session still runs. Unknown counts as running.
async function replacedWorker(hub, thread, name, caller, task) {
  const replaced = session(thread, name);
  if (replaced.role !== 'worker' || replaced.live) throw appError(400, 'replacement must be a dead worker in this thread');
  if (caller.comparison_build?.mode === 'comparison') {
    const starter = thread.sessions.find(item => item.name === replaced.started_by);
    if (replaced.local_run_id !== thread.local_run_id || !isDeepStrictEqual(replaced.comparison_build, caller.comparison_build)
      || replaced.comparison_report?.task !== task || (replaced.machine !== undefined && replaced.machine !== thread.machine)
      || !starter || starter.role !== 'sub-lead' || planning.is(starter) || starter.local_run_id !== thread.local_run_id
      || !isDeepStrictEqual(starter.comparison_build, caller.comparison_build) || (starter.machine !== undefined && starter.machine !== thread.machine)) {
      throw appError(409, 'replacement does not own this task and build');
    }
  }
  let listed;
  try {
    listed = await hub.call(thread.machine, '/v1/sessions', 'GET');
  } catch {
    throw appError(409, `cannot check whether ${name} is still running; try again`);
  }
  const running = (other) => {
    const entry = listed.find((item) => item.name === other);
    return Boolean(entry) && entry.running !== false;
  };
  if (running(name)) {
    throw appError(409, `${name} is still running in tmux; send it a message, or stop it with session stop before replacing it`);
  }
  // An earlier replacement of the same worker may already be working there.
  const occupant = thread.sessions.find((item) => (
    item.name !== name && item.role === 'worker' && item.worktree && item.worktree === replaced.worktree
    && (item.live || running(item.name))
  ));
  if (occupant) throw appError(409, `${occupant.name} is already working in that worktree`);
  return { worktree: replaced.worktree, branch: replaced.branch };
}
