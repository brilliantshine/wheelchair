'use strict';
// Build a start and send it to the machine
const { splitStart } = require('./quota-pools');
const usage = require('../usage.js');
const quotaPending = require('../quota-pending.js');
const { appError } = require('../state.js');
const { primaryRepo, isMultiRepoThread } = require('../multi-repo.js');
const path = require('node:path');
const connectors = require('../../../connectors');


function newSessionName(thread, role) {
  const base = `wc-${thread.id}-${role}`;
  let name = base;
  let sequence = 1;
  while (thread.sessions.some((session) => session.name === name)) {
    sequence += 1;
    name = `${base}-${sequence}`;
  }
  return name;
}

// A start creates a worktree and launches a CLI, which can take well over the usual 5 seconds.
// No answer is not a refusal: the machine may still be starting it. Asking again under the same
// name joins that start (machine/service.js start), so the session is recorded once, not
// marked failed while it runs and then started a second time by a retried request.
const START_TIMEOUT_MS = 60_000;
async function assertLaunchQuota(hub, machine, body) {
  if (!splitStart(body)) return;
  const scope = {
    machine: await usage.canonicalAgyMachine(hub, machine), account: body.account?.id,
    quota_pool: body.quota_pool, sign_in_generation: body.sign_in_generation,
  };
  const pending = quotaPending.fence(hub, scope);
  if (pending) throw appError(503, pending.reason);
}

function recordStartFailure(session, error) {
  const codes = ['native_program', 'native_settings', 'native_model', 'native_exit'];
  session.start_failure = {
    code: codes.includes(error?.code) ? error.code : null,
    status: Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599 ? error.status : null,
  };
}

function invalidateNativeProgram(hub, error) {
  if (error.status === 422 && error.code === 'native_program') usage.clearCache(hub);
  return error;
}

async function startOnMachine(hub, machine, body, { retryOnTransportError = true, onDispatch } = {}) {
  let started;
  await require('../archive-confirmed.js').refuse(hub, body?.thread_id, 'the start');
  await assertLaunchQuota(hub, machine, body);
  try {
    onDispatch?.();
    started = await hub.call(machine, '/v1/sessions', 'POST', body, START_TIMEOUT_MS);
  } catch (error) {
    if (error.status || !retryOnTransportError) throw invalidateNativeProgram(hub, error);
    await assertLaunchQuota(hub, machine, body);
    started = await hub.call(machine, '/v1/sessions', 'POST', body, START_TIMEOUT_MS).catch(error => { throw invalidateNativeProgram(hub, error); });
  }
  if (started && typeof started === 'object' && Object.hasOwn(started, 'pending_initial')) {
    const { pending_initial: _pendingInitial, ...sanitized } = started;
    return sanitized;
  }
  return started;
}

// Asked twice and still no answer, the machine may yet bring the session up. Keep what was
// sent, so a retry of the same attempt asks again under the same name and token (the machine
// answers with that session if it came up), and answer 503 so the caller's retry happens.
const UNANSWERED = 'the machine did not answer the start; run the same command again';
// The recorded base goes to the machine on every start, under its own field.
function baseField(record) {
  const base = record.default_branch || record.base_branch;
  return base ? { base_branch: base } : {};
}

function sessionProject(thread, { helper = false } = {}) {
  if (thread.assistant) return { assistant: true };
  const primary = primaryRepo(thread);
  return {
    project: path.basename(primary.path), project_dir: primary.path,
    ...(isMultiRepoThread(thread) ? { multi_repo: { id: thread.multi_repo.id, primary: thread.multi_repo.primary, repos: thread.multi_repo.repos.map(repo => ({ alias: repo.alias, path: repo.path, ...(thread.project_lead ? {} : baseField(repo)) })) } } : baseField(thread.project_lead ? {} : thread)),
    ...(thread.project_lead && !helper ? { project_lead: true } : {}),
  };
}

function buildStartBody(thread, session, placement, settings, input = {}) {
  const role = placement.role || session.role;
  const nativeStart = require('../start-problems').nativeStart(null, thread, role, { ...input, started_by: session.started_by, comparison_build: session.comparison_build || input.comparison_build, purpose: session.purpose || input.purpose });
  const isHelper = Boolean(thread.project_lead && role === 'researcher');
  const provider = placement.selection?.provider || placement.provider;
  const accountId = placement.selection?.account?.id || placement.account;
  const cli = placement.cli;
  const model = placement.resolved ? placement.resolved.model : placement.model;
  const sessionEffort = placement.sessionEffort !== undefined ? placement.sessionEffort : placement.effort;
  const layersText = placement.layers ? placement.layers.text : placement.layersText;
  const replacing = session.name && thread._succession?.candidate === session.name ? thread._succession.predecessor
    : session.name && thread._gated_restart?.name === session.name ? thread._gated_restart.from
    : session.name && thread._live_restart?.replacement_name === session.name ? thread._live_restart.expected_lead : null;
  const terminalLeads = (thread.sessions || []).filter(old => old.role === 'lead' && old !== session && old.transport !== 'native'
    && old.worktree === thread.worktree && old.branch === thread.branch);
  return {
    role,
    ...(role === 'lead' && thread.package ? { package_coordinator: true } : {}),
    // Never take an existing document assignment from agent-supplied launch arguments.
    ...(thread.slug && !thread.assistant && !thread.project_lead
      && ['lead', 'sub-lead', 'mapper', 'designer'].includes(role)
      && terminalLeads.some(old => !old.live || (role === 'lead' && old.name === replacing))
      && !terminalLeads.some(old => old.live && !(role === 'lead' && old.name === replacing))
      ? { resume_plan: thread.slug } : {}),
    cli,
    ...(connectors.byProvider(provider)?.settings?.compaction ? { compaction_limit: settings.compaction_limits?.[provider] ?? null } : {}),
    account: { id: accountId, dir: accountId === `default-${provider}` ? null : `~/.wheelchair/accounts/${accountId}` },
    thread_id: thread.id,
    token: session.token,
    name: session.name,
    // A retired split dispatch is replaced under a new ID; the logical attempt never changes.
    attempt_id: session.dispatch_attempt_id || session.attempt_id,
    ...(session.restart_attempt ? { restart_attempt: session.restart_attempt } : {}),
    started_by: session.started_by,
    ...((nativeStart.required || placement.selection?.native_start?.required) ? { required_native_protocol: 1 } : {}),
    ...sessionProject(thread, { helper: isHelper }),
    ...(isHelper
      ? { project_lead_helper: true, project_machine: thread.machine }
      : thread.project_lead
        ? { prompt_role: 'project-lead', project_machine: thread.machine }
        : {
            ...(thread.assistant ? { prompt_role: 'assistant' } : { worktree: input.worktree }),
            from_remote_branch: input.from_remote_branch,
            branch: input.branch,
          }),
    brief: input.brief || '',
    model,
    ...((placement.selection?.quota_pool || placement.quota_pool) ? { quota_pool: placement.selection?.quota_pool || placement.quota_pool } : {}),
    ...((placement.selection?.sign_in_generation || placement.sign_in_generation) ? { sign_in_generation: placement.selection?.sign_in_generation || placement.sign_in_generation } : {}),
    ...(sessionEffort ? { effort: sessionEffort } : {}),
    permission_mode: 'bypass',
    codex_mode: 'unrestricted',
    ...(settings.shared_tools_repo && ['lead', 'sub-lead', 'worker', 'verifier', 'researcher'].includes(role) && !thread.assistant && !thread.project_lead ? { shared_tools: { repo: settings.shared_tools_repo, candidates: settings.saved_dirs.filter(entry => entry.machine === thread.machine).map(entry => entry.path) } } : {}),
    role_layers: layersText,
    verify_ref: input.verify_ref,
    base: input.base,
    ...(thread.project_lead === true ? {} : { default_branch: thread.default_branch }),
  };
}

function checkedBuildStart(body, started) {
  if (started?.name !== body.name || started.role !== body.role || started.thread_id !== body.thread_id
    || typeof started.status !== 'string') throw appError(503, UNANSWERED);
  return started;
}

async function provisionBuild(hub, thread, body, onDispatch) {
  await require('../archive-confirmed.js').refuse(hub, thread.id, 'the start');
  await assertLaunchQuota(hub, thread.machine, body);
  onDispatch?.();
  return checkedBuildStart(body, await hub.call(thread.machine, '/v1/sessions', 'POST', body, START_TIMEOUT_MS).catch(error => { throw invalidateNativeProgram(hub, error); }));
}
module.exports = { startOnMachine, recordStartFailure, newSessionName, buildStartBody, sessionProject, checkedBuildStart, UNANSWERED, provisionBuild, START_TIMEOUT_MS };
