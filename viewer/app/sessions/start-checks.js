'use strict';
// Rules for who may start what, and how a waiting start is recorded
const { special } = require('../assistant.js');
const { isMultiRepoThread, primaryRepo } = require('../multi-repo.js');
const { matches, idOnly } = require('../../../machine/lib/thread-branch.js');
const planning = require('../planning.js');
const { isDeepStrictEqual } = require('node:util');
const { refusal, appError } = require('../state.js');
const settingsStore = require('../settings.js');
const projectLead = require('../project-lead.js');
const crypto = require('node:crypto');
const comparisonWorkflow = require('../comparison-workflow.js');


const ALLOWED_START = {
  lead: new Set(['mapper', 'designer', 'reviewer', 'sub-lead', 'verifier', 'researcher']),
  'sub-lead': new Set(['worker', 'verifier', 'researcher']),
};
function adoptLeadReceipt(thread, role, started, startInput = {}) {
  const fresh = role === 'lead' && !thread.branch && !thread.checkout_sha && !thread.imported && !startInput.from_remote_branch && !special(thread);
  if (thread.project_lead === true) return;
  if (!isMultiRepoThread(thread)) {
    if (!thread.worktree && started.worktree) { thread.worktree = started.worktree; if (!special(thread)) { thread.branch = (matches(started.branch, thread.id) ? started.branch : idOnly(thread.id)); if (fresh) require('../branch-name.js').markFresh(thread); } }
    // Fill an empty base, never move a recorded one (Spec S1).
    if (started.default_branch && !thread.default_branch) thread.default_branch = started.default_branch;
    if (role === 'lead' && started.repository_default && !thread.repository_default) thread.repository_default = started.repository_default;
    return;
  }
  if (role !== 'lead' || thread.worktree || !started.worktree) return;
  thread.worktree = started.worktree;
  if (!special(thread)) { thread.branch = (matches(started.branch, thread.id) ? started.branch : idOnly(thread.id)); if (fresh) require('../branch-name.js').markFresh(thread); }
  if (isMultiRepoThread(thread)) {
    thread.primary_worktree = started.primary_worktree;
    for (const repo of thread.multi_repo.repos) {
      const received = Array.isArray(started.repos) ? started.repos.find(r => r.alias === repo.alias) : started.repos?.[repo.alias];
      if (!received) continue;
      for (const key of ['worktree', 'origin_slug']) repo[key] = received[key] || null;
      repo.default_branch = repo.default_branch || received.default_branch || null;
      if (received.repository_default) repo.repository_default = received.repository_default;
    }
    thread.default_branch = primaryRepo(thread).default_branch;
  }
}
const hasChosenBase = thread => Boolean(thread.base_branch || thread.multi_repo?.repos.some(repo => repo.base_branch));
const hasUnansweredBuild = session => Boolean(session.unanswered_start
  && ((session.role === 'sub-lead' && !planning.is(session))
    || (isBuildChild(session.role) && session.unanswered_start.body?.comparison_build)));

function isBuildChild(role) {
  return role === 'worker' || role === 'verifier';
}

function assertBuildStarter(thread, name, binding, beforeLaunch = false) {
  const starter = thread.sessions.find(item => item.name === name);
  if (binding.run_id !== thread.local_run_id || !starter?.live || starter.role !== 'sub-lead'
    || !isDeepStrictEqual(starter.comparison_build, binding)) throw (beforeLaunch ? refusal : appError)(409, 'the build that reserved this session is no longer active');
}

function standaloneBuild(runId, press) {
  return { run_id: runId, approval_id: press?.card || 'legacy', mode: 'standalone' };
}

// The public view of a split wait: its pool and both times, explicit null kept, cleared when it ends.
const WAIT_FIELDS = { quota_pool: 'waiting_quota_pool', blocked_until: 'waiting_blocked_until', retry_at: 'waiting_retry_at', kind: 'waiting_kind', problems: 'waiting_problems' };
function setWaitDetail(session, wait) {
  for (const [key, field] of Object.entries(WAIT_FIELDS)) {
    if (wait && Object.hasOwn(wait, key)) session[field] = wait[key];
    else delete session[field];
  }
}
function clearWait(session) {
  for (const field of ['waiting_until', 'waiting_reason', 'waiting_provider', ...Object.values(WAIT_FIELDS)]) delete session[field];
}

// Serialize the final start admission with project removal, including frozen retries.
async function projectLeadStart(hub, thread, start) {
  if (!thread.project_lead) return start();
  return settingsStore.withProjectDispatch(hub, thread.machine, thread.project, async () => {
    await projectLead.checkCurrent(hub, thread);
    return start();
  });
}

// A native runner may have accepted its initial prompt before the machine
// could confirm the turn. Preserve the request, including its original token.
const pendingNativeRole = error => error.status === 503 && error.code === 'native_role_pending';

function applyProjectLeadCapabilities(session, started) {
  session.consultation_supported = started.project_lead_consultation === true;
  const proto = started?.follow_update_protocol;
  if (Number.isInteger(proto) && proto >= 1) session.follow_update_protocol = proto;
  else delete session.follow_update_protocol;
}

function comparisonPlan(input) {
  return input.role === 'worker' ? { task: input.task, ...(input.replaces !== undefined ? { replaces: input.replaces } : {}) } : {
    round_id: input.verification_round, slot: input.verification_slot,
    ...(input.verification_replaces !== undefined ? { replaces: input.verification_replaces } : {}),
  };
}

async function assertWorkerTask(hub, thread, input, binding) {
  if (input.role !== 'worker' || binding?.mode !== 'comparison') return;
  const starter = thread.sessions.find(s => s.name === input.started_by);
  const progress = thread.pinned?.progress;
  const stage = progress?.stage || 'build';
  assertBuildStarter(thread, input.started_by, binding, true);
  if (!isDeepStrictEqual(thread.comparison_build, binding) || !starter?.attempt_id || starter.local_run_id !== thread.local_run_id || !thread.machine) throw refusal(409, 'invalid comparison build');
  if (stage === 'build') {
    if (!progress?.tasks?.some(t => t.id === input.task && ['pending', 'in_progress'].includes(t.status))) throw refusal(409, 'worker task is not active');
  } else if (stage === 'verify') {
    let answer;
    try {
      answer = await hub.call(thread.machine, '/v1/comparison/repair-task', 'POST', { thread_id: thread.id, starter: starter.name, starter_attempt: starter.attempt_id, build: binding, slug: thread.slug, task: input.task }, 10000);
    } catch (error) {
      if (error.status === 409) throw appError(409, error.message || 'worker task is not active');
      throw appError(503, 'repair task evidence is temporarily unavailable');
    }
    if (!answer || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(answer.head || '') || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(answer.revision || '') || answer.status !== 'verifying' || answer.task !== input.task || !['pending', 'in_progress'].includes(answer.task_status)) throw appError(503, 'invalid repair task evidence');
  } else throw refusal(409, 'worker task is not active');
  assertBuildStarter(thread, input.started_by, binding, true);
  if (!isDeepStrictEqual(thread.comparison_build, binding) || thread.pinned?.progress !== progress || (thread.pinned?.progress?.stage || 'build') !== stage || thread.machine !== (starter.machine || thread.machine)) throw refusal(409, 'comparison build changed');
}

function bindComparisonChild(thread, session, input, body, workerEligible = false) {
  if (!isBuildChild(session.role) || session.comparison_build?.mode !== 'comparison') return;
  const caller = thread.sessions.find(s => s.name === session.started_by);
  const plan = comparisonPlan(input);
  if (session._comparison_plan && !isDeepStrictEqual(session._comparison_plan, plan)) throw refusal(409, 'comparison start conflicts');
  const acceptance = session.comparison_report?.acceptance_id || crypto.randomUUID();
  try {
    comparisonWorkflow.bind(thread, caller, session, body, plan, {
      activeTask: session.role === 'worker' ? { task: plan.task, acceptance_id: acceptance, started_by: caller?.name, local_run_id: thread.local_run_id, eligible: workerEligible } : undefined,
    });
  } catch (error) {
    if (error.status === 409 && !session.unanswered_start && !session.retired_dispatches?.length) throw refusal(409, error.message);
    throw error;
  }
  session._comparison_plan = plan;
}

function restoreLeadSelection(thread, session) {
  const previous = session?._previous_lead;
  if (!previous) return;
  for (const field of ['provider', 'cli', 'quota_pool']) {
    if (previous[field] === undefined) delete thread[field]; else thread[field] = previous[field];
  }
  delete session._previous_lead;
}
module.exports = { applyProjectLeadCapabilities, setWaitDetail, clearWait, ALLOWED_START, adoptLeadReceipt, assertBuildStarter, projectLeadStart, restoreLeadSelection, hasUnansweredBuild, standaloneBuild, pendingNativeRole, isBuildChild, assertWorkerTask, bindComparisonChild, hasChosenBase, comparisonPlan };
