'use strict';

const crypto = require('node:crypto');
const { appError } = require('./state.js');
const { special } = require('./assistant.js');
const { outOfDate } = require('./ready.js');
const { PROVIDERS } = require('./providers.js');
const connectors = require('../../connectors');
const { isMultiRepoThread, primaryRepo } = require('./multi-repo.js');
const settingsStore = require('./settings.js');
const leadInput = require('./lead-input.js');
const { PHYSICAL_PROVIDER, PHYSICAL_CLI, PHYSICAL_ACCOUNT, poolForModel, selectionKeyForPool } = connectors.antigravitySelection;

const START_TIMEOUT_MS = 60_000;
const MODEL_REFUSAL_RETRY_MS = 30_000;
const MODEL_REFUSAL = /model is unavailable on this machine|model availability is unknown or unavailable/;
const HISTORY_MAX = 20;
const ENDED_IDENTITIES_MAX = 50;
const ATTEMPT_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;

const SAFE_RECEIPT_FIELDS = [
  'transport', 'native_runtime', 'native_initial', 'session_instance', 'pane_generation', 'round_capable',
  'status',
  'worktree',
  'created_worktree',
  'branch',
  'default_branch',
  'primary_worktree',
  'repos',
  'multi_repo',
  'cli_session_id',
  'codex_thread_id',
  'agy_conversation_id',
  'created_at',
  'project_tools',
  'follow_update_protocol', 'project_lead_consultation',
  'note',
];

function isPending(thread) {
  return Boolean(thread?._live_restart && thread._live_restart.state === 'pending');
}

function publicOutcome(op) {
  if (!op) return null;
  return {
    attempt_id: op.attempt_id,
    expected_lead: op.expected_lead,
    state: op.state,
    ...(op.replacement ? { replacement: op.replacement } : {}),
    ...(op.error ? { error: op.error } : {}),
    ...(op.recovery !== undefined ? { recovery: Boolean(op.recovery) } : {}),
    ...(op.state === 'pending' && typeof op.waiting_reason === 'string' && op.waiting_reason
      ? { waiting_reason: op.waiting_reason, ...(op.waiting_kind ? { waiting_kind: op.waiting_kind } : {}) } : {}),
  };
}

function latestOutcome(thread) {
  return publicOutcome((isPending(thread) && thread._live_restart) || thread?._gated_restart?.request
    || thread?._live_restart || thread?._live_restart_history?.at(-1) || null);
}

function publicHistory(thread) {
  return (thread?._live_restart_history || []).map(publicOutcome).filter(Boolean);
}

function findAttempt(thread, attemptId) {
  if (!attemptId) return null;
  if (thread?._gated_restart?.request?.attempt_id === attemptId) return thread._gated_restart.request;
  if (thread?._live_restart?.attempt_id === attemptId) return thread._live_restart;
  return (thread?._live_restart_history || []).find((item) => item.attempt_id === attemptId) || null;
}

function heldQueueTarget(thread) {
  if (!isPending(thread)) {
    const gated = thread?._gated_restart;
    return require('./succession.js').gatedPending(thread) && !gated.cancel_for
      ? thread.sessions.find(session => session.name === (gated.name || gated.from)) || null : null;
  }
  const op = thread._live_restart;
  if (op.replacement_name) {
    const replacement = (thread.sessions || []).find((s) => s.name === op.replacement_name);
    if (replacement) return replacement;
  }
  return (thread.sessions || []).find((s) => s.name === op.expected_lead) || null;
}

async function canAcceptHeldInput(hub, thread) {
  if ((!isPending(thread) && !require('./succession.js').gatedPending(thread)) || thread.archived) return false;
  if (require('./handoff.js').frozen(hub, thread)) return false;
  if (!heldQueueTarget(thread)) return false;
  if (!thread.assistant && hub) {
    try {
      await projectAdmission(hub, thread);
    } catch {
      return false;
    }
  }
  return true;
}

function isSendNowBlocked(thread, lead) {
  const leadInput = require('./lead-input.js');
  const hasRestartContextTurn = Boolean(
    lead?.active_completion_hold?.is_restart_context === true
    || Object.values(lead?.active_turns || {}).some((t) => t?.is_restart_context === true),
  );
  return Boolean(
    isPending(thread)
    || require('./succession.js').gateClosed(lead)
    || require('./succession.js').gatedPending(thread)
    || lead?.restart_hold
    || lead?.retain_queue
    || Number.isInteger(lead?.awaiting_turn_end_seq)
    || hasRestartContextTurn
    || (lead?.queue || []).some((entry) => entry.restart_context === true)
    || leadInput.hasUnresolvedOtherLead(thread, lead?.name),
  );
}

function hasLaunchEvidence(lead) {
  if (!lead || lead.role !== 'lead' || lead.live !== true || lead.status === 'waiting') return false;
  if (lead.launch_confirmed === true) return true;
  if (lead.ready === true || lead.status === 'ready') return true;
  if (Object.hasOwn(lead, 'first_message')) return true;
  if (lead.worktree || lead.cli_session_id || lead.codex_thread_id || lead.agy_conversation_id) return true;
  if (lead.turn_ended !== undefined || lead.turn_started_at || lead.last_turn_id) return true;
  if (lead.needs_open || lead.permission_open || lead.context || lead.steps?.length) return true;
  return false;
}

function specialOperationRefusal(hub, thread) {
  if (!thread || !special(thread)) return null;
  if (require('./project-follow-recovery.js').hasActiveRecovery(hub, thread)) {
    return 'A thread-update recovery is in progress; use Resume chat or wait for it';
  }
  if (thread.stop_pending || thread._queued_start) return 'A lead start or stop is in progress';
  return null;
}

function isEligibleLead(thread, lead, { hub } = {}) {
  if (!thread || thread.archived) return false;
  if (specialOperationRefusal(hub, thread)) return false;
  const frozen = hub
    ? require('./handoff.js').frozen(hub, thread)
    : Boolean(thread.handed_off || thread.handoff_op);
  if (frozen) return false;
  if (!hasLaunchEvidence(lead)) return false;
  if (!thread.worktree && !special(thread)) return false;
  if (isPending(thread) || require('./succession.js').gatedPending(thread) || require('./succession.js').gateClosed(lead)) return false;
  if (special(thread) && (require('./succession.js').pending(thread) || (lead.switching && !lead.recovery))) return false;
  return true;
}

// This check is pure so callers can use the settings snapshot held by a commit.
function specialRefusal(thread, value, canonical, removingProjects) {
  if (thread?.assistant && value.assistant !== 'on') return 'The assistant is off';
  if (thread?.project_lead) return require('./project-lead.js').eligibility(thread, value, canonical, removingProjects)?.error || null;
  return null;
}

function withProjectDispatch(hub, thread, fn) {
  return thread.assistant ? fn() : settingsStore.withProjectDispatch(hub, thread.machine, thread.project, fn);
}

async function currentSpecialRefusal(hub, thread) {
  if (!special(thread)) return null;
  const canonical = thread.project_lead ? await settingsStore.canonicalMachine(hub, thread.machine) : null;
  return specialRefusal(thread, settingsStore.normalize(await hub.state.settings(null)), canonical, hub.removingProjects);
}

async function publicRestartState(hub, thread) {
  const eligible = thread && isEligibleLead(thread, latestRootLead(thread), { hub })
    && !await currentSpecialRefusal(hub, thread);
  return { restart_eligible: Boolean(eligible), restart: latestOutcome(thread) };
}

function projectAdmission(hub, thread) {
  if (!thread.assistant) return settingsStore.projectAdmission(hub, thread.machine, thread.project);
}

function isEndedRestartIdentity(thread, sessionName) {
  return Boolean(sessionName && thread?._ended_restart_identities?.includes(sessionName));
}

function closeSessionHolds(thread, sessionName, { replaced = false, now = new Date().toISOString() } = {}) {
  if (!sessionName) return;
  const existing = thread._ended_restart_identities || [];
  if (!existing.includes(sessionName)) {
    thread._ended_restart_identities = [...existing, sessionName].slice(-ENDED_IDENTITIES_MAX);
  }
  const target = (thread.sessions || []).find((s) => s.name === sessionName);
  if (!replaced && leadInput.hasInheritedPermissionHold(thread, target)) return;
  if (target) {
    target.permission_open = false;
    target.needs_open = false;
    delete target.restart_hold;
    require('./lead-recovery.js').clearOnStop(thread, target);
    delete target.managed_turn_generation;
    delete target.managed_turn_guard;
  }
  for (const card of thread.cards || []) {
    if (
      card.session === sessionName
      && card.kind === 'needs'
      && card.system
      && !card.answered
      && ['startup_stuck', 'permission_prompt'].includes(card.reason)
    ) {
      card.answered = true;
      card.resolved_at = now;
      card.resolved_by = 'app';
    }
  }
}

function settleReplacedPermissionHolds(thread, replacement) {
  if (!hasLaunchEvidence(replacement) || replacement.restart_hold) return false;
  let changed = false;
  for (const session of thread.sessions || []) {
    if (session.live || session === replacement || !isEndedRestartIdentity(thread, session.name)
      || !leadInput.hasInheritedPermissionHold(thread, session)) continue;
    closeSessionHolds(thread, session.name, { replaced: true });
    changed = true;
  }
  return changed;
}

function settleAttempt(thread, op, { state, error, replacement, recovery }) {
  if (state === 'succeeded' && replacement) thread.active_lead = replacement;
  const outcome = publicOutcome({
    attempt_id: op.attempt_id,
    expected_lead: op.expected_lead,
    state,
    ...(replacement ? { replacement } : {}),
    ...(error !== undefined ? { error } : {}),
    ...(recovery !== undefined ? { recovery: Boolean(recovery) } : {}),
  });
  const liveLeads = new Set(
    (thread.sessions || []).filter((s) => s.role === 'lead' && s.live).map((s) => s.name),
  );
  const prior = (thread._live_restart_history || []).filter((item) => item.attempt_id !== outcome.attempt_id);
  const retainedForLive = prior.filter((item) => liveLeads.has(item.expected_lead));
  const older = prior.filter((item) => !liveLeads.has(item.expected_lead)).slice(-HISTORY_MAX);
  thread._live_restart_history = [...older, ...retainedForLive, outcome];
  thread._live_restart = outcome;
  return outcome;
}

// A confirmed Archive retires an exact pending restart even before the machine has answered its
// launch: the attempt fails (never succeeds or promotes), and its identity is handed to the machine
// so the pane it may have started is retired too.
function retireForArchive(thread) {
  if (!isPending(thread)) return { attempts: [], changed: false };
  const op = thread._live_restart;
  const attempts = op.replacement_name ? [{ name: op.replacement_name, restart_attempt: op.attempt_id }] : [];
  settleAttempt(thread, op, { state: 'failed', error: 'Thread archived', recovery: false });
  return { attempts, changed: true };
}

const validPool = (pool) => (selectionKeyForPool(pool) ? pool : null);

// The source pool comes from the admitted identity: its saved pool and model, never today's
// pins. An explicit choice is accepted only when that evidence is missing, and it can never
// override it. Resolved before the stop, so the source stays live on any refusal.
async function sourceQuotaPool(hub, session, explicit) {
  if (explicit !== undefined && !validPool(explicit)) throw appError(400, 'invalid quota_pool; use gemini or third-party');
  if (session.provider !== PHYSICAL_PROVIDER && session.cli !== PHYSICAL_CLI) {
    if (explicit !== undefined) throw appError(400, 'quota_pool applies only to Antigravity sessions');
    return null;
  }
  let row = null;
  if (session.model) {
    try { row = ((await settingsStore.models(hub)).agy_visible || []).find((item) => item.value === session.model) || null; }
    catch { row = null; }
  }
  const pools = new Set([validPool(session.quota_pool), poolForModel(session.model, row)].filter(Boolean));
  if (pools.size > 1) throw appError(409, 'The lead model conflicts with its saved Antigravity quota pool; the lead remains running');
  const established = [...pools][0] || null;
  if (established && explicit !== undefined && explicit !== established) {
    throw appError(409, `The lead uses the Antigravity ${established} quota and cannot restart with quota_pool ${explicit}; the lead remains running`);
  }
  const pool = established || explicit || null;
  if (!pool) throw appError(409, 'The lead Antigravity quota pool is unknown; choose quota_pool gemini or third-party. The lead remains running');
  return pool;
}

// The current lead cell of the source pool must resolve, and a target catalog that answered
// must list its model: the same rule as launch admission. Checked before stopping the source.
async function checkSourceLeadCell(hub, pool, thread) {
  if (!pool) return;
  const slot = await require('./balancer.js').slotFor(hub, 'lead', 'top', thread);
  const result = await require('./agy-admission.js').resolveAntigravityAdmission(hub, {
    machine: thread.machine, account: PHYSICAL_ACCOUNT, quota_pool: pool, slot, modelOnly: true,
  });
  if (!result.ok) throw appError(409, `${result.reason}; the lead remains running`);
}

async function checkMachineCompatibility(hub, machineName, lead) {
  let status;
  try {
    status = await hub.call(machineName, '/v1/status', 'GET');
  } catch (error) {
    throw appError(error.status || 502, error.message || `Can't reach ${machineName}.`);
  }
  if (!status || status.live_restart !== 1) {
    throw appError(409, 'machine service does not support live restart; update it first');
  }
  const nativeProtocol = require('./start-problems.js').replacementProtocol(status, lead);
  if (nativeProtocol && (lead.native_runtime?.version !== nativeProtocol || status.native_restart_protocol !== nativeProtocol)) {
    throw appError(409, 'This machine service cannot restart this lead without a terminal; update it first');
  }
  if (await outOfDate(hub, status)) {
    throw appError(409, 'machine service out of date');
  }
  return status;
}

async function findMachineLiveLead(hub, machineName, threadId, leadName, status) {
  const match = (list) => (Array.isArray(list) ? list : []).find((entry) => (
    entry
    && entry.name === leadName
    && entry.managed === true
    && (entry.running === true || (entry.running === undefined && entry.status !== 'stopped'))
    && entry.thread_id === threadId
    && entry.role === 'lead'
  )) || null;
  const fromStatus = match(status?.sessions);
  if (fromStatus) return fromStatus;
  const listed = await hub.call(machineName, '/v1/sessions', 'GET').catch(() => null);
  return match(listed);
}

function latestRootLead(thread, exclude) {
  const leads = (thread.sessions || [])
    .filter(s => s.role === 'lead' && s.name !== exclude && !s.succession_candidate && !s.succession_failed && !s.retired_unadmitted);
  return leads.find(s => s.name === thread.active_lead) || leads
    .reverse()
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0] || null;
}

function permanentIneligibilityError(hub, thread, op) {
  if (thread.archived) return 'this thread is archived';
  try {
    require('./handoff.js').refuseFrozen(hub, thread);
  } catch (error) {
    return error.message || 'thread is frozen';
  }
  const stoppingExpected = ['stop_intent', 'stop_pending'].includes(op.phase);
  const otherLive = (thread.sessions || []).some(
    (s) => s.role === 'lead' && s.live && s.name !== op.replacement_name && !(stoppingExpected && s.name === op.expected_lead),
  );
  if (otherLive) return 'another live lead already exists';
  const latestNonReplacement = latestRootLead(thread, op.replacement_name);
  if (!latestNonReplacement || latestNonReplacement.name !== op.expected_lead) {
    return 'lead has changed; another lead already exists';
  }
  return null;
}

async function checkPermanentEligibility(hub, thread, op, { deferSpecialSettings = false } = {}) {
  const specialError = specialOperationRefusal(hub, thread)
    || (!deferSpecialSettings && await currentSpecialRefusal(hub, thread));
  if (specialError) return specialError;
  const basic = permanentIneligibilityError(hub, thread, op);
  if (basic) return basic;
  try {
    await require('./threads.js').assertPackageMemberStartAllowed(hub, thread);
  } catch (error) {
    return error.message || 'package start not allowed';
  }
  return null;
}

async function isRemovingProject(hub, machine, project) {
  if (!project) return false;
  const canonical = await settingsStore.canonicalMachine(hub, machine);
  const key = settingsStore.projectKey(canonical, project);
  return Boolean(hub?.removingProjects?.has(key));
}

async function failUnlaunchedReplacement(hub, thread, op, error) {
  const now = new Date().toISOString();
  if (op.replacement_name) {
    const replacement = (thread.sessions || []).find((s) => s.name === op.replacement_name);
    if (replacement) {
      replacement.live = false;
      replacement.status = 'failed';
      replacement.ended_at ||= now;
      replacement.error = error.message;
      if (error.code || error.status || !replacement.start_failure) require('./sessions.js').recordStartFailure(replacement, error);
      delete replacement.restart_hold;
      delete replacement.pending_start;
      require('./sessions.js').clearWait(replacement);
      await require('./start-problems.js').syncCard(hub, thread);
    }
  }
  const hasLiveLead = (thread.sessions || []).some((s) => s.role === 'lead' && s.live);
  settleAttempt(thread, op, {
    state: 'failed',
    error: error.message,
    ...(op.replacement_name ? { replacement: op.replacement_name } : {}),
    recovery: !hasLiveLead,
  });
  await require('./quiet.js').leadStartFailed(hub, thread, error);
}

async function sweepAndReserveReplacement(hub, thread, op) {
  const sessions = require('./sessions.js');
  const threads = require('./threads.js');
  const now = new Date().toISOString();
  op.replacement_name ||= sessions.newSessionName(thread, 'lead');
  op.replacement_token ||= crypto.randomBytes(32).toString('hex');
  thread.local_run_id ||= crypto.randomUUID();
  let replacement = (thread.sessions || []).find((s) => s.name === op.replacement_name);
  if (!replacement) {
    replacement = {
      name: op.replacement_name,
      role: 'lead',
      started_by: null,
      token: op.replacement_token,
      attempt_id: op.attempt_id,
      restart_attempt: op.attempt_id,
      restart_hold: true,
      status: 'pending',
      queue: [],
      ready: false,
      live: false,
      created_at: now,
    };
    thread.sessions.push(replacement);
  } else {
    replacement.restart_hold = true;
    replacement.restart_attempt = op.attempt_id;
  }
  replacement.local_run_id ||= thread.local_run_id;
  await require('./follow-through.js').settleOutgoing(hub, thread);
  migrateWithUnresolvedPreserved(hub, thread, replacement);
  return replacement;
}

function migrateWithUnresolvedPreserved(hub, thread, replacement) {
  const leadInput = require('./lead-input.js');
  const threads = require('./threads.js');
  const preserved = [];
  for (const session of thread.sessions || []) {
    if (session.role !== 'lead' || session.live || session.name === replacement.name
      || leadInput.hasInheritedPermissionHold(thread, session)) continue;
    const raw = (session.queue?.length ? session.queue : thread.queues?.[session.name]) || [];
    const unresolved = raw.filter((entry) => leadInput.shouldPreserveOnEndedLead(entry, session));
    if (unresolved.length) preserved.push({ session, unresolved });
  }
  threads.migrateEndedLeadQueues(hub, thread, replacement);
  thread.queues ||= {};
  for (const { session, unresolved } of preserved) {
    const unresolvedIds = new Set(unresolved.map((e) => e.id || e.submit_id));
    replacement.queue = (replacement.queue || []).filter((e) => !unresolvedIds.has(e.id || e.submit_id));
    session.queue = unresolved;
    thread.queues[session.name] = unresolved;
  }
  thread.queues[replacement.name] = replacement.queue;
}

function hasLaunchEvidenceRecord(op) {
  return Boolean(
    op?.launch_permissions
    && typeof op.launch_permissions.permission_mode === 'string'
    && typeof op.launch_permissions.codex_mode === 'string'
    && op.placement?.cli
    && op.placement?.account,
  );
}

function effectivePermissionSetting(thread, placement, settings) {
  const manifest = connectors.byProvider(placement?.provider) || connectors.manifest(placement?.cli);
  const modeKey = manifest?.settings?.permissionMode || null;
  if (!modeKey) return null;
  if (modeKey === 'codex_mode') {
    return { key: modeKey, value: 'unrestricted' };
  }
  return { key: modeKey, value: 'bypass' };
}

function effectivePermissionsMatch(thread, op, currentSettings) {
  const effective = effectivePermissionSetting(thread, op?.placement, currentSettings);
  if (!effective) return true;
  return effective.value === op.launch_permissions[effective.key];
}

function pickSafeReceipt(started) {
  if (!started || typeof started !== 'object') return {};
  const out = {};
  for (const key of SAFE_RECEIPT_FIELDS) {
    if (key !== 'pending_initial' && started[key] !== undefined) out[key] = started[key];
  }
  return out;
}

function matchesExpectedReplacement(id, op, session) {
  if (!session || typeof session !== 'object') return false;
  if (session.name !== op.replacement_name) return false;
  if (session.thread_id !== id) return false;
  if (session.role !== 'lead') return false;
  if (session.restart_attempt !== op.attempt_id) return false;
  if (session.status === 'stopped' || session.retired === true) return false;
  const placement = op.placement;
  if (!placement) return false;
  if (op.native_protocol && (session.transport !== 'native' || session.native_runtime?.version !== op.native_protocol)) return false;
  if (session.cli !== placement.cli) return false;
  if (session.account !== placement.account) return false;
  if ((session.model || null) !== (placement.model || null)) return false;
  return true;
}

function applySafeAdoption(hub, thread, op, receipt, sessions) {
  const replacement = (thread.sessions || []).find((s) => s.name === op.replacement_name);
  if (!replacement) return { ok: false, reason: 'replacement session record missing' };
  const quiet = require('./quiet.js');
  const safe = pickSafeReceipt(receipt);
  const becameReady = Boolean(replacement.ready || safe.status === 'ready');
  const firstMessage = PROVIDERS[op.placement?.provider || replacement.provider]?.typesRoleMessage || false;
  const preservedStatus = replacement.needs_open || replacement.permission_open
    ? replacement.status
    : (becameReady ? 'ready' : 'starting');

  replacement.token = op.replacement_token;
  replacement.attempt_id = replacement.attempt_id || op.attempt_id;
  replacement.restart_attempt = op.attempt_id;
  replacement.provider = op.placement.provider;
  replacement.account = op.placement.account;
  replacement.model = op.placement.model;
  replacement.effort = op.placement.effort ?? null;
  replacement.quota_pool = op.placement.quota_pool || null;
  replacement.sign_in_generation = op.placement.sign_in_generation || null;
  replacement.cli = op.placement.cli;
  if (op.placement.template_id !== undefined) replacement.template_id = op.placement.template_id;
  replacement.live = true;
  replacement.launch_confirmed = true;
  delete replacement.start_failure;
  replacement.ready = becameReady;
  replacement.status = preservedStatus;
  replacement.first_message = firstMessage;
  if (safe.worktree && !replacement.worktree) replacement.worktree = safe.worktree;
  if (safe.created_worktree !== undefined && replacement.created_worktree === undefined) replacement.created_worktree = safe.created_worktree;
  if (safe.branch && !replacement.branch) replacement.branch = safe.branch;
  if (safe.default_branch && !replacement.default_branch) replacement.default_branch = safe.default_branch;
  if (safe.primary_worktree && !replacement.primary_worktree) replacement.primary_worktree = safe.primary_worktree;
  if (safe.repos && !replacement.repos) replacement.repos = safe.repos;
  if (safe.multi_repo && !replacement.multi_repo) replacement.multi_repo = safe.multi_repo;
  if (safe.note && !replacement.note) replacement.note = safe.note;
  if (safe.cli_session_id && !replacement.cli_session_id) replacement.cli_session_id = safe.cli_session_id;
  if (safe.codex_thread_id && !replacement.codex_thread_id) replacement.codex_thread_id = safe.codex_thread_id;
  if (safe.agy_conversation_id && !replacement.agy_conversation_id) replacement.agy_conversation_id = safe.agy_conversation_id;

  delete replacement.restart_hold;
  delete replacement.pending_start;
  delete replacement.pending_initial;
  require('./sessions.js').clearWait(replacement);
  delete replacement.project_tools;
  delete replacement.ended_at;

  if (replacement.first_message && !replacement.turn_started_at && replacement.turn_ended !== true) {
    replacement.turn_started_at = new Date().toISOString();
    sessions.beginTurn(replacement, replacement.turn_started_at);
  }
  if (quiet.watched(replacement) && replacement.first_message && replacement.turn_ended !== true && replacement.owes_reply === undefined) {
    replacement.owes_reply = true;
  }

  if (thread.project_lead) sessions.applyProjectLeadCapabilities(replacement, safe);
  leadInput.adoptNativeLaunch(replacement, safe);
  settleReplacedPermissionHolds(thread, replacement);
  migrateWithUnresolvedPreserved(hub, thread, replacement);
  sessions.adoptLeadReceipt(thread, 'lead', safe);
  sessions.applyProjectTools(thread, safe);
  sessions.refreshProjectTools(thread);
  sessions.markIdleIfFresh(replacement);

  const outcome = settleAttempt(thread, op, {
    state: 'succeeded',
    replacement: replacement.name,
  });
  return { ok: true, replacementName: replacement.name, outcome };
}

async function runRetireStep(hub, id, attemptId) {
  const sessions = require('./sessions.js');
  const archive = require('./archive-confirmed.js');
  const thread = await hub.threadSnapshot(id);
  const replacementName = thread._live_restart?.replacement_name;
  const needed = fresh => {
    const op = fresh._live_restart;
    return !fresh.archived && op?.attempt_id === attemptId && op.state === 'pending'
      && op.phase === 'retiring' && op.replacement_name === replacementName;
  };
  if (!needed(thread)) return;
  if (!replacementName) return;
  try {
    const receipt = await archive.dispatchRestartCleanup(hub, thread, { action: 'retire', target: replacementName, attempt: attemptId }, { needed });
    if (receipt.state !== 'retired') return;
    await hub.withCoordinatedThread(id, () => archive.whileOpen(hub, id, () =>
      hub.updateThread(id, async fresh => {
        if (!needed(fresh)) return;
        const op = fresh._live_restart;
        closeSessionHolds(fresh, replacementName);
        const replacement = fresh.sessions.find(s => s.name === replacementName);
        if (replacement) {
          replacement.live = false;
          replacement.status = 'failed';
          replacement.ended_at ||= new Date().toISOString();
          sessions.endTurn(replacement, replacement.ended_at);
          delete replacement.restart_hold;
          sessions.refreshProjectTools(fresh);
        }
        const error = op.error || 'replacement was retired';
        settleAttempt(fresh, op, {
          state: 'failed', error, replacement: replacementName,
          recovery: !fresh.sessions.some(s => s.role === 'lead' && s.live),
        });
        await require('./quiet.js').leadStartFailed(hub, fresh, { message: error });
      })));
  } catch { /* Keep the exact retirement intent for the next reconciliation. */ }
}

async function tryAdoptWithReceipt(hub, id, attemptId, safeReceipt) {
  const sessions = require('./sessions.js');
  let outcome = null;
  let needsRetire = false;
  let deliverTarget = null;
  let registerWorktree = null;
  let registerSlug = null;

  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const op = thread._live_restart;
    if (!op || op.attempt_id !== attemptId || op.state !== 'pending') {
      outcome = latestOutcome(thread);
      return;
    }
    if (op.phase === 'retiring') {
      needsRetire = true;
      return;
    }
    if (!hasLaunchEvidenceRecord(op)) {
      op.phase = 'retiring';
      op.error = 'missing launch permission evidence';
      await hub.save(thread);
      needsRetire = true;
      return;
    }
    const replacement = (thread.sessions || []).find((s) => s.name === op.replacement_name);
    if (replacement && replacement.live === false && replacement.status !== 'pending') {
      op.phase = 'retiring';
      op.error = replacement.error || 'replacement exited before adoption';
      await hub.save(thread);
      needsRetire = true;
      return;
    }
    const permanentError = await checkPermanentEligibility(hub, thread, op);
    if (permanentError) {
      op.phase = 'retiring';
      op.error = permanentError;
      await hub.save(thread);
      needsRetire = true;
      return;
    }

    const canonicalMachineName = thread.assistant ? null : await settingsStore.canonicalMachine(hub, thread.machine);
    const canonicalKey = settingsStore.projectKey(canonicalMachineName, thread.project);
    let dispatchResult;

    await withProjectDispatch(hub, thread, async () => {
      if (!special(thread) && await isRemovingProject(hub, thread.machine, thread.project)) {
        dispatchResult = { action: 'paused' };
        return;
      }
      try {
        await projectAdmission(hub, thread);
      } catch (error) {
        dispatchResult = { action: 'retire', reason: error.message };
        return;
      }

      const candidate = structuredClone(thread);
      const candOp = candidate._live_restart;
      const applied = applySafeAdoption(hub, candidate, candOp, safeReceipt, sessions);
      if (!applied.ok) {
        dispatchResult = { action: 'retire', reason: applied.reason };
        return;
      }

      await require('./start-problems.js').syncCard(hub, candidate);
      let refusalReason = null;
      let pausedByPublish = false;
      const saved = await hub.save(candidate, {
        shouldCommit: async (rawSettings, previous) => {
          const currentSettings = settingsStore.normalize(rawSettings);
          if ((refusalReason = specialOperationRefusal(hub, previous || candidate)
              || specialRefusal(previous || candidate, currentSettings, canonicalMachineName, hub.removingProjects))) return false;
          if (!candidate.assistant && candidate.project && hub?.removingProjects?.has(canonicalKey)) {
            pausedByPublish = true;
            return false;
          }
          if (!candidate.assistant && candidate.project && settingsStore.isDisconnected(currentSettings, canonicalMachineName, candidate.project)) {
            refusalReason = 'This project is disconnected; add its folder again to reconnect it';
            return false;
          }
          if (!effectivePermissionsMatch(candidate, op, currentSettings)) {
            refusalReason = 'effective permissions changed before adoption';
            return false;
          }
          if (!previous?._live_restart || previous._live_restart.attempt_id !== attemptId || previous._live_restart.state !== 'pending'
              || previous._live_restart.phase === 'retiring' || previous._live_restart.replacement_name !== op.replacement_name) {
            refusalReason = 'restart attempt is no longer pending';
            return false;
          }
          const prevRep = (previous.sessions || []).find((s) => s.name === op.replacement_name);
          if (!prevRep || (prevRep.live === false && prevRep.status !== 'pending')) {
            refusalReason = prevRep?.error || 'replacement exited before adoption';
            return false;
          }
          return true;
        },
        beforeCommit: async (next, _previous, rawSettings) => {
          const currentSettings = settingsStore.normalize(rawSettings);
          const rep = (next.sessions || []).find((s) => s.name === op.replacement_name);
          if (rep && currentSettings.style_version !== undefined && rep.style_version === undefined) {
            rep.style_version = currentSettings.style_version;
          }
        },
        shouldPublish: () => {
          if (!candidate.assistant && candidate.project && hub?.removingProjects?.has(canonicalKey)) {
            pausedByPublish = true;
            return false;
          }
          return true;
        },
      });

      if (!saved) {
        if (pausedByPublish || (!special(thread) && await isRemovingProject(hub, thread.machine, thread.project))) {
          dispatchResult = { action: 'paused' };
          return;
        }
        dispatchResult = { action: 'retire', reason: refusalReason || 'adoption refused' };
        return;
      }

      dispatchResult = { action: 'adopted', name: applied.replacementName, outcome: applied.outcome };
    });

    if (dispatchResult.action === 'paused') {
      const fresh = await hub.thread(id);
      if (fresh._live_restart?.attempt_id === attemptId && fresh._live_restart.state === 'pending') {
        fresh._live_restart.phase = 'adopting_pending';
        await hub.save(fresh);
        outcome = publicOutcome(fresh._live_restart);
      } else {
        outcome = latestOutcome(fresh);
      }
      return;
    }
    if (dispatchResult.action === 'retire') {
      const fresh = await hub.thread(id);
      if (fresh._live_restart?.attempt_id === attemptId && fresh._live_restart.state === 'pending') {
        fresh._live_restart.phase = 'retiring';
        fresh._live_restart.error = dispatchResult.reason;
        await hub.save(fresh);
        needsRetire = true;
      } else {
        outcome = latestOutcome(fresh);
      }
      return;
    }
    deliverTarget = dispatchResult.name;
    if (thread.slug && thread.worktree && hub.registerPlan) {
      registerWorktree = primaryRepo(thread).worktree;
      registerSlug = thread.slug;
    }
    outcome = dispatchResult.outcome;
  });

  if (needsRetire) {
    await runRetireStep(hub, id, attemptId);
    const current = await hub.threadSnapshot(id).catch(() => null);
    return latestOutcome(current);
  }
  if (deliverTarget) {
    await hub.withThread(id, async () => {
      const thread = await hub.thread(id);
      const target = thread.sessions.find((s) => s.name === deliverTarget);
      if (target) await sessions.deliver(hub, thread, target);
    }).catch(() => {});
    if (registerWorktree && registerSlug) {
      try { await hub.registerPlan(require('node:path').join(registerWorktree, 'docs', 'plans', registerSlug)); }
      catch {}
    }
    await require('./project-lead.js').recordStart(hub, id, null).catch(() => {});
    const adopted = await hub.threadSnapshot(id).catch(() => null);
    if (adopted?.project_lead) require('./project-follow-delivery.js').schedule(hub, id);
  }
  return outcome;
}

// Settles a durable safe retirement of the exact unadmitted replacement: the logical attempt and
// its stored pool stay, and the next replacement gets a new name and token.
async function applyPooledRetirement(hub, id, attemptId, replacementName) {
  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const op = thread._live_restart;
    if (!op || op.attempt_id !== attemptId || op.state !== 'pending' || op.replacement_name !== replacementName || op.phase === 'retiring') return;
    const replacement = (thread.sessions || []).find(item => item.name === replacementName);
    if (replacement) {
      Object.assign(replacement, { live: false, status: 'stopped', retired_unadmitted: true, ended_at: new Date().toISOString() });
      delete replacement.restart_hold;
    }
    // The logical attempt and its stored pool stay; the next replacement gets a new name and
    // token, because the machine keeps this name and attempt retired.
    op.phase = 'waiting_slot';
    op.launch_dispatched = false;
    op.retired_replacements = [...(op.retired_replacements || []), replacementName].slice(-20);
    delete op.replacement_name; delete op.replacement_token; delete op.replacement;
    delete op.placement; delete op.launch_permissions; delete op.launch_body; delete op.error;
    delete op.pool_retire_intent;
    await hub.save(thread);
  });
}

// A machine refusal because the model is unavailable: the hub's cached catalog is dropped and the
// next placement waits out a bounded interval in the saved pool before it asks again.
async function noteModelRefusal(hub, id, attemptId, error) {
  if (error?.status !== 409 || !MODEL_REFUSAL.test(String(error.message))) return;
  let machine;
  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const op = thread._live_restart;
    if (!op || op.attempt_id !== attemptId || op.state !== 'pending' || !validPool(op.placement?.quota_pool || op.quota_pool)) return;
    machine = thread.machine;
    op.model_refusal = { until: new Date(Date.now() + MODEL_REFUSAL_RETRY_MS).toISOString(), model: op.placement?.model || op.launch_body?.model || null };
    op.waiting_reason = `Antigravity model ${op.model_refusal.model || 'requested'} is unavailable on ${machine}`;
    await hub.save(thread);
  });
  if (machine) await require('./agy-catalog.js').invalidateModelCatalog(hub, { machine }).catch(() => {});
}

// A split-quota replacement the target has not admitted may still be in flight, or its first
// admission was refused. Retire its exact dispatch: an admitted receipt is adopted, a durable
// retirement lets the attempt place a fresh replacement in its stored pool, and anything
// uncertain keeps reconciling this one. Returns null when the attempt is not pooled, and
// otherwise `{ outcome }`, which ends the caller's step whatever the outcome is.
async function retirePooledReplacement(hub, id, attemptId, machineName, replacementName) {
  const snapshot = await hub.threadSnapshot(id).catch(() => null);
  const currentOp = snapshot?._live_restart;
  if (currentOp?.attempt_id !== attemptId || currentOp.replacement_name !== replacementName || !validPool(currentOp.placement?.quota_pool || currentOp.quota_pool)) return null;
  const latest = async () => ({ outcome: latestOutcome(await hub.threadSnapshot(id).catch(() => null)) });
  // Save the exact intent before the call so a lost reply is recovered from the target's
  // durable retirement, even after a hub restart.
  let intentSaved = false;
  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const op = thread._live_restart;
    if (!op || op.attempt_id !== attemptId || op.state !== 'pending' || op.replacement_name !== replacementName || op.phase === 'retiring') return;
    intentSaved = true;
    if (op.pool_retire_intent?.replacement_name === replacementName) return;
    op.pool_retire_intent = { replacement_name: replacementName, attempt_id: attemptId };
    await hub.save(thread);
  });
  if (!intentSaved) return latest();
  let fenced;
  try {
    if (snapshot.machine !== machineName) return latest();
    fenced = await require('./archive-confirmed.js').dispatchRestartCleanup(hub, snapshot,
      { action: 'retire-if-unadmitted', target: replacementName, attempt: attemptId }, {
        timeout: 10_000,
        needed: fresh => !fresh.archived && fresh._live_restart?.attempt_id === attemptId
          && fresh._live_restart.state === 'pending' && fresh._live_restart.phase !== 'retiring'
          && fresh._live_restart.replacement_name === replacementName
          && fresh._live_restart.pool_retire_intent?.replacement_name === replacementName,
      });
  } catch { return latest(); }
  if (await require('./archive-confirmed.js').closedNow(hub, id)) return latest();
  if (fenced?.state === 'admitted') {
    if (matchesExpectedReplacement(id, currentOp, fenced.session)) {
      return { outcome: await tryAdoptWithReceipt(hub, id, attemptId, pickSafeReceipt(fenced.session)) };
    }
    await hub.withCoordinatedThread(id, async () => {
      const thread = await hub.thread(id);
      const op = thread._live_restart;
      if (!op || op.attempt_id !== attemptId || op.state !== 'pending' || op.phase === 'retiring') return;
      op.phase = 'retiring';
      op.error = 'replacement identity or placement mismatch';
      await hub.save(thread);
    });
    await runRetireStep(hub, id, attemptId);
    return latest();
  }
  if (fenced?.state !== 'retired') {
    await hub.withCoordinatedThread(id, async () => {
      const thread = await hub.thread(id);
      const op = thread._live_restart;
      if (!op || op.attempt_id !== attemptId || op.state !== 'pending' || op.replacement_name !== replacementName || op.phase === 'retiring') return;
      if (op.phase !== 'reconciling_launch') { op.phase = 'reconciling_launch'; await hub.save(thread); }
    });
    return latest();
  }
  await applyPooledRetirement(hub, id, attemptId, replacementName);
  return latest();
}

// Ends a shown wait once the saved request can be sent again.
async function clearReplacementWait(hub, id, attemptId, replacementName) {
  const snapshot = await hub.threadSnapshot(id).catch(() => null);
  const replacement = snapshot?.sessions?.find((item) => item.name === replacementName);
  if (!replacement || replacement.status !== 'waiting' || snapshot._live_restart?.attempt_id !== attemptId) return;
  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const target = thread._live_restart?.attempt_id === attemptId && (thread.sessions || []).find((item) => item.name === replacementName);
    if (!target || target.status !== 'waiting') return;
    require('./sessions.js').clearWait(target);
    await require('./start-problems.js').syncCard(hub, thread);
    delete thread._live_restart.waiting_reason;
    delete thread._live_restart.waiting_kind;
    target.status = 'starting';
    await hub.save(thread);
  });
}

// Shows why a saved, unsent replacement is waiting for room. The request and its phase stay.
async function holdReplacementWait(hub, id, attemptId, replacementName, wait) {
  const sessions = require('./sessions.js');
  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const op = thread._live_restart;
    if (!op || op.attempt_id !== attemptId || op.state !== 'pending' || op.replacement_name !== replacementName || op.phase === 'retiring') return;
    const replacement = (thread.sessions || []).find((item) => item.name === replacementName);
    if (!replacement) return;
    Object.assign(replacement, {
      status: 'waiting',
      waiting_until: wait.until || new Date(Date.now() + 60000).toISOString(),
      waiting_reason: wait.reason,
      ...(wait.provider ? { waiting_provider: wait.provider } : {}),
    });
    sessions.setWaitDetail(replacement, wait);
    await require('./start-problems.js').syncCard(hub, thread);
    op.waiting_reason = wait.reason;
    if (wait.kind) op.waiting_kind = wait.kind; else delete op.waiting_kind;
    if (op.phase !== 'reconciling_launch') op.phase = 'reconciling_launch';
    await hub.save(thread);
  });
}

async function replayPooledReplacement(hub, id, attemptId, machineName, replacementName) {
  const sessions = require('./sessions.js');
  const thread = await hub.threadSnapshot(id).catch(() => null);
  const op = thread?._live_restart;
  if (op?.attempt_id !== attemptId || op.replacement_name !== replacementName || op.phase === 'retiring') return latestOutcome(thread);
  if (!op.launch_body) return (await retirePooledReplacement(hub, id, attemptId, machineName, replacementName))?.outcome;
  const pending = op.launch_body;
  const machine = op.placement.machine || machineName;
  try {
    const placement = await sessions.preparePlacement(hub, structuredClone(thread), 'lead', {
      role: 'lead', cli: op.placement.cli, quota_pool: op.placement.quota_pool || op.quota_pool,
      ...(validPool(op.placement.quota_pool || op.quota_pool) ? { requireModelAvailable: true } : {}),
    }, { saveOnError: false });
    if (special(thread)) {
      const refusal = await checkPermanentEligibility(hub, thread, op);
      if (refusal) return reconcileInFlightAttempt(hub, id, attemptId);
    }
    if (!placement.wait && (placement.selection.account.id !== pending.account.id || placement.resolved.model !== pending.model
      || (placement.sessionEffort || null) !== (pending.effort || null)
      || (placement.selection.sign_in_generation || null) !== (pending.sign_in_generation || null)
      || machine !== machineName)) {
      return (await retirePooledReplacement(hub, id, attemptId, machine, replacementName))?.outcome;
    }
    if (placement.wait) {
      // A wait for room is no evidence against the saved request: send and retire nothing.
      // An exact receipt the target already lists is adopted read-only; else the wait is shown.
      const receipt = await sessions.admittedSplitReceipt(hub, machine, pending);
      if (receipt && matchesExpectedReplacement(id, op, receipt)) return tryAdoptWithReceipt(hub, id, attemptId, pickSafeReceipt(receipt));
      await holdReplacementWait(hub, id, attemptId, replacementName, placement.selection?.wait || placement.wait);
      return latestOutcome(await hub.threadSnapshot(id).catch(() => null));
    }
    await checkMachineCompatibility(hub, machine, thread.sessions.find(s => s.name === op.expected_lead));
    if (!special(thread)) await projectAdmission(hub, thread);
    require('./handoff.js').refuseFrozen(hub, thread);
  } catch { return latestOutcome(await hub.threadSnapshot(id).catch(() => null)); }
  await clearReplacementWait(hub, id, attemptId, replacementName);
  let receipt;
  try {
    if (special(thread)) {
      const archive = require('./archive-confirmed.js');
      const send = await hub.prepareCall(machine, '/v1/sessions', 'POST', pending, START_TIMEOUT_MS);
      const canonical = thread.assistant ? null : await settingsStore.canonicalMachine(hub, thread.machine);
      const quotaMachine = await require('./usage.js').canonicalAgyMachine(hub, machine);
      let refusal;
      let witness;
      const dispatch = await hub.withCoordinatedThread(id, () => withProjectDispatch(hub, thread, () =>
        archive.dispatchPrepared(hub, id, send, {
          beforeDispatch: fresh => {
            const attempt = fresh._live_restart;
            if (fresh.machine !== thread.machine || fresh.project !== thread.project || attempt?.attempt_id !== attemptId
                || attempt.state !== 'pending' || attempt.phase === 'retiring' || !attempt.launch_dispatched
                || attempt.replacement_name !== replacementName || attempt.pool_retire_intent) return false;
            witness = fresh;
            return !permanentIneligibilityError(hub, fresh, attempt);
          },
          checkUnderSettings: async () => {
            const value = settingsStore.normalize(await hub.state.settings(null));
            refusal = specialOperationRefusal(hub, witness)
              || specialRefusal(witness, value, canonical, hub.removingProjects);
            if (refusal) throw appError(409, refusal);
            if (!witness._live_restart.launch_permissions || !effectivePermissionsMatch(witness, witness._live_restart, value)) {
              refusal = 'effective permissions changed before adoption';
              throw appError(409, refusal);
            }
            const hold = require('./quota-pending.js').fence(hub, {
              machine: quotaMachine, account: pending.account?.id, quota_pool: pending.quota_pool,
              sign_in_generation: pending.sign_in_generation,
            });
            if (hold) throw appError(503, hold.reason);
          },
        }))).catch(error => {
        if (!refusal) throw error;
        return null;
      });
      if (refusal) return reconcileInFlightAttempt(hub, id, attemptId);
      if (!dispatch?.promise) return latestOutcome(await hub.threadSnapshot(id));
      receipt = await dispatch.promise;
    } else {
      receipt = await sessions.startOnMachine(hub, machine, pending);
    }
  } catch (error) {
    if (error.status === 409) {
      await noteModelRefusal(hub, id, attemptId, error);
      return (await retirePooledReplacement(hub, id, attemptId, machine, replacementName))?.outcome;
    }
    return latestOutcome(await hub.threadSnapshot(id).catch(() => null));
  }
  if (matchesExpectedReplacement(id, op, receipt)) return tryAdoptWithReceipt(hub, id, attemptId, pickSafeReceipt(receipt));
  return latestOutcome(await hub.threadSnapshot(id).catch(() => null));
}

async function reconcileDispatchedLaunch(hub, id, attemptId, initialReceipt = null) {
  const snapshot = await hub.threadSnapshot(id).catch(() => null);
  if (snapshot && special(snapshot)) {
    const outcome = await reconcileInFlightAttempt(hub, id, attemptId);
    const current = await hub.threadSnapshot(id).catch(() => null);
    if (current?._live_restart?.attempt_id !== attemptId || current._live_restart.state !== 'pending'
        || current._live_restart.phase === 'retiring') return outcome || latestOutcome(current);
  }
  let machineName, replacementName, hasEvidence, retiring = false;
  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const op = thread._live_restart;
    if (!op || op.attempt_id !== attemptId || op.state !== 'pending') return;
    if (op.phase === 'retiring') {
      retiring = true;
      return;
    }
    machineName = thread.machine;
    replacementName = op.replacement_name;
    hasEvidence = hasLaunchEvidenceRecord(op);
    if (!hasEvidence) {
      op.phase = 'retiring';
      op.error = 'missing launch permission evidence';
      await hub.save(thread);
    }
  });
  if (retiring) {
    await runRetireStep(hub, id, attemptId);
    const current = await hub.threadSnapshot(id).catch(() => null);
    return latestOutcome(current);
  }
  if (!replacementName) {
    const current = await hub.threadSnapshot(id).catch(() => null);
    return latestOutcome(current);
  }
  if (!hasEvidence) {
    await runRetireStep(hub, id, attemptId);
    const current = await hub.threadSnapshot(id).catch(() => null);
    return latestOutcome(current);
  }

  let inspectReply;
  try {
    inspectReply = await hub.call(machineName, `/v1/sessions/${encodeURIComponent(replacementName)}/restart`, 'POST', {
      action: 'inspect',
      thread_id: id,
      restart_attempt: attemptId,
    });
  } catch (error) {
    if (error.status === 409) {
      await hub.withCoordinatedThread(id, async () => {
        const thread = await hub.thread(id);
        const op = thread._live_restart;
        if (!op || op.attempt_id !== attemptId || op.state !== 'pending') return;
        if (op.phase !== 'retiring') {
          op.phase = 'retiring';
          op.error = error.message || 'replacement inspection refused';
          await hub.save(thread);
        }
      });
      await runRetireStep(hub, id, attemptId);
      const current = await hub.threadSnapshot(id).catch(() => null);
      return latestOutcome(current);
    }
    let becameRetiring = false;
    await hub.withCoordinatedThread(id, async () => {
      const thread = await hub.thread(id);
      const op = thread._live_restart;
      if (!op || op.attempt_id !== attemptId || op.state !== 'pending') return;
      if (op.phase === 'retiring') {
        becameRetiring = true;
        return;
      }
      if (op.phase !== 'reconciling_launch') {
        op.phase = 'reconciling_launch';
        await hub.save(thread);
      }
    });
    if (becameRetiring) await runRetireStep(hub, id, attemptId);
    const current = await hub.threadSnapshot(id).catch(() => null);
    return latestOutcome(current);
  }

  if (inspectReply?.state === 'running') {
    if (inspectReply.session && typeof inspectReply.session === 'object') {
      let matched = false;
      let becameRetiring = false;
      await hub.withCoordinatedThread(id, async () => {
        const thread = await hub.thread(id);
        const op = thread._live_restart;
        if (!op || op.attempt_id !== attemptId || op.state !== 'pending') return;
        if (op.phase === 'retiring') {
          becameRetiring = true;
          return;
        }
        matched = matchesExpectedReplacement(id, op, inspectReply.session);
        if (!matched) {
          op.phase = 'retiring';
          op.error = 'replacement identity or placement mismatch';
          await hub.save(thread);
        }
      });
      if (becameRetiring || !matched) {
        await runRetireStep(hub, id, attemptId);
        const current = await hub.threadSnapshot(id).catch(() => null);
        return latestOutcome(current);
      }
      const mergedReceipt = {
        ...pickSafeReceipt(initialReceipt),
        ...pickSafeReceipt(inspectReply.session),
      };
      return tryAdoptWithReceipt(hub, id, attemptId, mergedReceipt);
    }
    let becameRetiring = false;
    await hub.withCoordinatedThread(id, async () => {
      const thread = await hub.thread(id);
      const op = thread._live_restart;
      if (!op || op.attempt_id !== attemptId || op.state !== 'pending') return;
      if (op.phase === 'retiring') {
        becameRetiring = true;
        return;
      }
      op.phase = 'reconciling_launch';
      await hub.save(thread);
    });
    if (becameRetiring) await runRetireStep(hub, id, attemptId);
    const current = await hub.threadSnapshot(id).catch(() => null);
    return latestOutcome(current);
  }

  if (['starting', 'unknown'].includes(inspectReply?.state)) {
    let becameRetiring = false;
    await hub.withCoordinatedThread(id, async () => {
      const thread = await hub.thread(id);
      const op = thread._live_restart;
      if (!op || op.attempt_id !== attemptId || op.state !== 'pending') return;
      if (op.phase === 'retiring') {
        becameRetiring = true;
        return;
      }
      op.phase = 'reconciling_launch';
      await hub.save(thread);
    });
    if (becameRetiring) await runRetireStep(hub, id, attemptId);
    const current = await hub.threadSnapshot(id).catch(() => null);
    return latestOutcome(current);
  }

  if (inspectReply?.state === 'absent') {
    const thread = await hub.threadSnapshot(id).catch(() => null);
    const op = thread?._live_restart;
    if (validPool(op?.placement?.quota_pool || op?.quota_pool)) {
      // A saved retirement intent means the fence is already requested: keep settling it
      // (an admitted receipt is still adopted) and never replay a dispatch that may be retired.
      if (op.attempt_id === attemptId && op.state === 'pending' && op.phase !== 'retiring'
        && op.pool_retire_intent?.replacement_name === replacementName && op.pool_retire_intent.attempt_id === attemptId) {
        const pooled = await retirePooledReplacement(hub, id, attemptId, machineName, replacementName);
        if (pooled) return pooled.outcome;
      }
      return replayPooledReplacement(hub, id, attemptId, machineName, replacementName);
    }
  }

  if (inspectReply?.state === 'retired') {
    // A saved retirement intent means this retirement is ours: recover its receipt by asking
    // the target's exact inspection and continue the same logical restart, never failing it.
    const thread = await hub.threadSnapshot(id).catch(() => null);
    const op = thread?._live_restart;
    if (op?.attempt_id === attemptId && op.state === 'pending' && op.phase !== 'retiring'
      && op.pool_retire_intent?.replacement_name === replacementName && op.pool_retire_intent.attempt_id === attemptId
      && validPool(op.placement?.quota_pool || op.quota_pool)) {
      // The exact inspection (name, thread and attempt) is the target's durable receipt.
      await applyPooledRetirement(hub, id, attemptId, replacementName);
      return latestOutcome(await hub.threadSnapshot(id).catch(() => null));
    }
  }

  if (['stopped', 'absent', 'retired'].includes(inspectReply?.state)) {
    await hub.withCoordinatedThread(id, async () => {
      const thread = await hub.thread(id);
      const op = thread._live_restart;
      if (!op || op.attempt_id !== attemptId || op.state !== 'pending') return;
      op.phase = 'retiring';
      op.error ||= inspectReply.state === 'stopped'
        ? 'replacement exited before adoption'
        : 'the machine did not start the replacement session';
      await hub.save(thread);
    });
    await runRetireStep(hub, id, attemptId);
  }
  const current = await hub.threadSnapshot(id).catch(() => null);
  return latestOutcome(current);
}

async function canResumeOutgoingDelivery(hub, thread, outgoing) {
  if (!outgoing || outgoing.live !== true || outgoing.status === 'waiting') return false;
  if (thread.archived || await currentSpecialRefusal(hub, thread)) return false;
  if (require('./handoff.js').frozen(hub, thread)) return false;
  const currentLead = latestRootLead(thread);
  if (!currentLead || currentLead.name !== outgoing.name) return false;
  if (!thread.assistant) {
    try {
      await projectAdmission(hub, thread);
    } catch {
      return false;
    }
  }
  try {
    await require('./threads.js').assertPackageMemberStartAllowed(hub, thread);
  } catch {
    return false;
  }
  return true;
}

async function settleOutgoingHold(hub, thread, expectedLeadName) {
  const outgoing = (thread.sessions || []).find((s) => s.name === expectedLeadName);
  if (!outgoing) return null;
  const canResume = await canResumeOutgoingDelivery(hub, thread, outgoing);
  delete outgoing.restart_hold;
  if (!canResume) {
    outgoing.retain_queue = true;
    return null;
  }
  delete outgoing.retain_queue;
  return outgoing.name;
}

function matchesStopAttempt(thread, attemptId, expectedLead, first) {
  const op = thread._live_restart;
  return !thread.archived && op?.attempt_id === attemptId && op.expected_lead === expectedLead
    && op.state === 'pending' && ['stop_intent', 'stop_pending'].includes(op.phase)
    && Boolean(op.stop_dispatched) !== first;
}

const identity = group => group && { id: group.id, primary: group.primary, repos: group.repos.map(({ alias, path }) => ({ alias, path })) };

function checkNativeSource(status, thread, lead) {
  if (!lead?.session_instance || !Array.isArray(status.native_restart_sessions)
      || !status.native_restart_sessions.some(s => s.name === lead.name && s.instance === lead.session_instance))
    throw appError(409, special(thread) ? "This lead can't be restarted right now. If it was started before the last update, turning the assistant (or project leads) off and on in Settings once fixes that." : "The machine can't restart this lead right now; it is not on its list of leads it can restart");
  const source = status.sessions?.find(s => s.name === lead.name && s.session_instance === lead.session_instance);
  if (source?.multi_repo || isMultiRepoThread(thread)) {
    const expected = require('./sessions').sessionProject(thread);
    if (!source?.multi_repo || source.worktree !== thread.worktree || source.branch !== thread.branch
        // The base may have been recorded after the source started; identity is what must match.
        || !require('node:util').isDeepStrictEqual(identity(source.multi_repo), identity(expected.multi_repo)))
      throw appError(409, 'The native lead workspace changed before restart');
  }
}

async function stopStep(hub, thread, op) {
  const archive = require('./archive-confirmed.js');
  const { id, machine, project } = thread;
  const first = !op.stop_dispatched;
  const needed = fresh => fresh.project === project && matchesStopAttempt(fresh, op.attempt_id, op.expected_lead, first);
  let refusal, paused, committedStop;
  if (first) {
    if (!special(thread) && await isRemovingProject(hub, machine, project)) return { done: true, outcome: publicOutcome(op) };
    try {
      if (op.quota_pool) {
        const checked = await require('./succession-policy.js').checkStartPlacement(hub, thread, { quota_pool: op.quota_pool, inherited_pool: op.inherited_pool });
        if (!(op.inherited_pool && checked.blocked[PHYSICAL_PROVIDER])) await checkSourceLeadCell(hub, op.quota_pool, thread);
      }
      refusal = await checkPermanentEligibility(hub, thread, op);
      if (!refusal) {
        await projectAdmission(hub, thread);
        const lead = thread.sessions.find(s => s.name === op.expected_lead);
        const status = await checkMachineCompatibility(hub, machine, lead);
        if (require('./start-problems.js').replacementProtocol(status, lead)) checkNativeSource(status, thread, lead);
      }
    } catch (error) { refusal = error.message; }
  }
  let settled;
  if (!refusal) {
    const canonical = first && !thread.assistant ? await settingsStore.canonicalMachine(hub, machine) : null;
    const key = settingsStore.projectKey(canonical, project);
    const removing = () => Boolean(!thread.assistant && project && hub.removingProjects?.has(key));
    try {
      const value = await archive.dispatchRestartCleanup(hub, thread, { action: 'stop', target: op.expected_lead, attempt: op.attempt_id }, {
        needed,
        ...(first ? {
          orderDispatch: dispatch => hub.withCoordinatedThread(id, () => withProjectDispatch(hub, thread, dispatch)),
          beforeDispatch: async () => {
            if (!special(thread) && removing()) { paused = true; return false; }
            const fresh = await hub.thread(id);
            if (fresh.machine !== machine || !needed(fresh)) return false;
            if ((refusal = await checkPermanentEligibility(hub, fresh, fresh._live_restart))) return false;
            let protocol;
            try {
              const lead = fresh.sessions.find(s => s.name === op.expected_lead);
              const status = await checkMachineCompatibility(hub, machine, lead);
              protocol = require('./start-problems.js').replacementProtocol(status, lead);
              if (protocol) checkNativeSource(status, fresh, lead);
            } catch (error) { refusal = error.message; return false; }
            await hub.updateThread(id, next => {
              if (!next._live_restart) return;
              if (protocol) next._live_restart.native_protocol = protocol; else delete next._live_restart.native_protocol;
              next._live_restart.stop_dispatched = true;
              next._live_restart.phase = 'stop_pending';
            }, {
              beforeCommit: async (_next, previous) => {
                const currentSettings = project || special(previous) ? settingsStore.normalize(await hub.state.settings(null)) : null;
                if ((refusal = specialOperationRefusal(hub, previous)
                    || specialRefusal(previous, currentSettings, canonical, hub.removingProjects))) return false;
                if (removing()) { paused = true; return false; }
                if (!previous.assistant && project && settingsStore.isDisconnected(currentSettings, canonical, project)) {
                  refusal = 'This project is disconnected; add its folder again to reconnect it';
                  return false;
                }
                return previous.machine === machine && needed(previous);
              },
              shouldPublish: () => {
                if (removing()) { paused = true; return false; }
                return true;
              },
              afterDurable: () => { committedStop = true; },
            });
            return Boolean(committedStop);
          },
        } : {}),
      });
      settled = { ok: true, value };
    } catch (error) { settled = { ok: false, error }; }
  }
  if (paused || (first && !refusal && !thread.assistant && !committedStop && await isRemovingProject(hub, machine, project)) || await archive.closedNow(hub, id)) {
    return { done: true, outcome: latestOutcome(await hub.thread(id)) };
  }
  if (refusal) {
    const result = await hub.withCoordinatedThread(id, () => archive.whileOpen(hub, id, async () => {
      const fresh = await hub.thread(id);
      if (!needed(fresh)) return { done: true, outcome: latestOutcome(fresh) };
      const deliverTo = await settleOutgoingHold(hub, fresh, op.expected_lead);
      const hasLiveLead = fresh.sessions.some(session => session.role === 'lead' && session.live);
      const outcome = settleAttempt(fresh, fresh._live_restart, { state: 'failed', error: refusal, recovery: !hasLiveLead });
      await hub.save(fresh);
      return { done: true, outcome, deliverTo };
    })).catch(async error => {
      if (!await archive.closedNow(hub, id)) throw error;
      return {};
    });
    return result.value || { done: true, outcome: latestOutcome(await hub.thread(id)) };
  }
  return { settled, first, target: op.expected_lead };
}

async function advanceAttemptLocked(hub, id, attemptId) {
  const sessions = require('./sessions.js');
  const quiet = require('./quiet.js');
  const archive = require('./archive-confirmed.js');
  const thread = await hub.threadSnapshot(id);
  const op = thread._live_restart;
  if (thread.archived || op?.attempt_id !== attemptId || op.state !== 'pending') return publicOutcome(op);
  // Transport preparation and all machine checks happen before the short dispatch gates.
  const stepAction = ['stop_intent', 'stop_pending'].includes(op.phase) ? await stopStep(hub, thread, op) : {};

  if (stepAction.deliverTo) {
    await hub.withThread(id, async () => {
      const thread = await hub.thread(id);
      const target = thread.sessions.find((s) => s.name === stepAction.deliverTo);
      if (target) await sessions.deliver(hub, thread, target);
    }).catch(() => {});
  }
  if (stepAction.done) return stepAction.outcome;

  if (stepAction.settled) {
    const settledStop = stepAction.settled;
    const stopReply = settledStop.ok ? settledStop.value : null;
    const stopError = settledStop.ok ? null : settledStop.error;
    let afterStop = null;
    await hub.withCoordinatedThread(id, () => archive.whileOpen(hub, id, async () => {
      const thread = await hub.thread(id);
      const op = thread._live_restart;
      if (!op || op.attempt_id !== attemptId || op.state !== 'pending' || op.expected_lead !== stepAction.target
          || !['stop_intent', 'stop_pending'].includes(op.phase)) {
        afterStop = { done: true, outcome: publicOutcome(op) };
        return;
      }
      if (stopError) {
        const definitiveRefusal = stepAction.first && op.stop_dispatched && stopError.status >= 400 && stopError.status < 500;
        if (definitiveRefusal) {
          const deliverTo = await settleOutgoingHold(hub, thread, op.expected_lead);
          const hasLiveLead = (thread.sessions || []).some((s) => s.role === 'lead' && s.live);
          const outcome = settleAttempt(thread, op, { state: 'failed', error: stopError.message, recovery: !hasLiveLead });
          await hub.save(thread);
          afterStop = { done: true, outcome, deliverTo };
          return;
        }
        op.phase = 'stop_pending';
        await hub.save(thread);
        afterStop = { done: true, outcome: publicOutcome(op) };
        return;
      }
      if (['stopped', 'absent'].includes(stopReply?.state)) {
        const outgoing = (thread.sessions || []).find((s) => s.name === op.expected_lead);
        if (outgoing) {
          if (thread.project_lead) await require('./project-follow-delivery.js').settleStoppedLead(hub, thread, outgoing);
          outgoing.ended_at ||= new Date().toISOString();
          sessions.endTurn(outgoing, outgoing.ended_at);
          outgoing.live = false;
          if (outgoing.internal_agents?.length) require('./internal-agents.js').markRecovered(outgoing, outgoing.ended_at);
          outgoing.status = 'stopped';
          require('./lead-input.js').retireStoppedLegacyHold(outgoing, thread);
          outgoing.compacting = false;
          delete outgoing.compacting_since;
          delete outgoing.restart_hold;
          sessions.refreshProjectTools(thread);
          quiet.reset(thread, outgoing, true);
        }
        closeSessionHolds(thread, op.expected_lead);
        op.phase = 'stopped';
        await hub.save(thread);
        afterStop = { next: 'stopped' };
        return;
      }
      op.phase = 'stop_pending';
      await hub.save(thread);
      afterStop = { done: true, outcome: publicOutcome(op) };
    })).catch(async error => {
      if (!await archive.closedNow(hub, id)) throw error;
    });
    if (!afterStop) return latestOutcome(await hub.thread(id));
    if (afterStop.deliverTo) {
      await hub.withThread(id, async () => {
        const thread = await hub.thread(id);
        const target = thread.sessions.find((s) => s.name === afterStop.deliverTo);
        if (target) await sessions.deliver(hub, thread, target);
      }).catch(() => {});
    }
    if (afterStop.done) return afterStop.outcome;
  }

  // Step 2: Check current phase after stop
  let currentPhase = null;
  let dispatched = false;
  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const op = thread._live_restart;
    if (!op || op.attempt_id !== attemptId || op.state !== 'pending') {
      currentPhase = { done: true, outcome: publicOutcome(op) };
      return;
    }
    currentPhase = { phase: op.phase };
    dispatched = Boolean(op.launch_dispatched);
  });
  if (currentPhase.done) return currentPhase.outcome;

  if (currentPhase.phase === 'retiring') {
    await runRetireStep(hub, id, attemptId);
    const current = await hub.threadSnapshot(id).catch(() => null);
    return latestOutcome(current);
  }
  if (dispatched || ['launching', 'reconciling_launch', 'adopting_pending'].includes(currentPhase.phase)) {
    return reconcileDispatchedLaunch(hub, id, attemptId);
  }

  // Step 3: Prepare immutable identity/account/model/placement, save first, then durable dispatch
  let launchStep = null;
  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const op = thread._live_restart;
    if (!op || op.attempt_id !== attemptId || op.state !== 'pending') {
      launchStep = { done: true, outcome: publicOutcome(op) };
      return;
    }
    if (op.launch_dispatched) {
      launchStep = { reconcile: true };
      return;
    }
    const permanentError = await checkPermanentEligibility(hub, thread, op);
    if (permanentError) {
      await failUnlaunchedReplacement(hub, thread, op, { message: permanentError });
      await hub.save(thread);
      launchStep = { done: true, outcome: publicOutcome(thread._live_restart) };
      return;
    }
    if (!thread.assistant && await isRemovingProject(hub, thread.machine, thread.project)) {
      op.phase = 'waiting_removal';
      await hub.save(thread);
      launchStep = { done: true, outcome: publicOutcome(op) };
      return;
    }
    try {
      await projectAdmission(hub, thread);
    } catch (error) {
      await failUnlaunchedReplacement(hub, thread, op, error);
      await hub.save(thread);
      launchStep = { done: true, outcome: publicOutcome(thread._live_restart) };
      return;
    }

    const replacement = await sweepAndReserveReplacement(hub, thread, op);
    if (op.model_refusal && Date.parse(op.model_refusal.until) <= Date.now()) {
      // The interval is over: a fresh catalog decides, not the one the machine contradicted.
      await require('./agy-catalog.js').invalidateModelCatalog(hub, { machine: thread.machine }).catch(() => {});
      delete op.model_refusal;
    }
    let placement;
    try {
      placement = await sessions.preparePlacement(
        hub,
        thread,
        'lead',
        {
          role: 'lead', cli: thread.cli, _waiting: replacement,
          ...(op.quota_pool ? { quota_pool: op.quota_pool, ...(op.inherited_pool ? { inherited_pool: true } : {}) } : {}),
          ...(validPool(op.quota_pool) ? { requireModelAvailable: true } : {}),
        },
        { saveOnError: false },
      );
      if (!placement.wait && op.model_refusal) {
        placement = { ...placement, wait: {
          until: op.model_refusal.until, provider: placement.selection.provider,
          quota_pool: op.quota_pool,
          reason: `Antigravity model ${op.model_refusal.model || placement.resolved.model} is unavailable on ${thread.machine}`,
        } };
      }
    } catch (error) {
      await failUnlaunchedReplacement(hub, thread, op, error);
      await hub.save(thread);
      launchStep = { done: true, outcome: publicOutcome(thread._live_restart) };
      return;
    }

    if (placement.wait) {
      Object.assign(replacement, {
        live: true,
        status: 'waiting',
        waiting_until: placement.wait.until,
        waiting_reason: placement.wait.reason,
        waiting_provider: placement.wait.provider,
        pending_start: replacement.pending_start || {
          role: 'lead',
          cli: thread.cli,
          brief: '',
          tier: 'top',
          worktree: thread.worktree,
          branch: thread.branch,
          ...(!thread.worktree && thread.checkout_sha ? { from_remote_branch: { sha: thread.checkout_sha } } : {}),
        },
      });
      sessions.setWaitDetail(replacement, placement.wait);
      await require('./start-problems.js').syncCard(hub, thread);
      op.waiting_reason = placement.wait.reason;
      if (placement.wait.kind) op.waiting_kind = placement.wait.kind; else delete op.waiting_kind;
      op.phase = 'waiting_slot';
      op.replacement = replacement.name;
      await require('./signin-requests.js').reconcileSelection(hub, thread, replacement, placement.selection);
      await hub.save(thread);
      launchStep = { done: true, outcome: publicOutcome(op) };
      return;
    }
    if (replacement.sign_in_request?.active) {
      const reconciled = await require('./signin-requests.js').reconcileSelection(hub, thread, replacement, placement.selection);
      if (reconciled.changed) await hub.save(thread);
    }

    try {
      await checkMachineCompatibility(hub, thread.machine, thread.sessions.find(s => s.name === op.expected_lead));
    } catch (error) {
      await failUnlaunchedReplacement(hub, thread, op, error);
      await hub.save(thread);
      launchStep = { done: true, outcome: publicOutcome(thread._live_restart) };
      return;
    }

    // Save immutable identity / account / model / placement BEFORE taking dispatch boundary
    op.placement = {
      provider: placement.selection.provider,
      account: placement.selection.account.id,
      ...(placement.selection.quota_pool ? { machine: thread.machine } : {}),
      cli: placement.cli,
      model: placement.resolved.model,
      effort: placement.sessionEffort,
      quota_pool: placement.selection.quota_pool || null,
      sign_in_generation: placement.selection.sign_in_generation || null,
      template_id: placement.layers.template?.id || null,
      style_version: placement.settings.style_version,
    };
    op.phase = 'prepared';
    delete op.waiting_reason;
    delete op.waiting_kind;
    op.launch_dispatched = false;
    op.replacement = replacement.name;
    Object.assign(replacement, {
      live: false,
      status: 'pending',
      cli: placement.cli,
      provider: placement.selection.provider,
      account: placement.selection.account.id,
      model: placement.resolved.model,
      effort: placement.sessionEffort,
      quota_pool: placement.selection.quota_pool || null,
      sign_in_generation: placement.selection.sign_in_generation || null,
      template_id: placement.layers.template?.id || null,
      style_version: placement.settings.style_version,
      restart_hold: true,
    });
    if (placement.selection.note) replacement.note = placement.selection.note;
    delete replacement.pending_start;
    require('./sessions.js').clearWait(replacement);
    await require('./start-problems.js').syncCard(hub, thread);
    await hub.save(thread);

    const canonicalMachineName = thread.assistant ? null : await settingsStore.canonicalMachine(hub, thread.machine);
    const canonicalKey = settingsStore.projectKey(canonicalMachineName, thread.project);
    let dispatch;

    await withProjectDispatch(hub, thread, async () => {
      if (!special(thread) && await isRemovingProject(hub, thread.machine, thread.project)) {
        dispatch = { paused: true };
        return;
      }
      try {
        await projectAdmission(hub, thread);
        await checkMachineCompatibility(hub, thread.machine, thread.sessions.find(s => s.name === op.expected_lead));
      } catch (error) {
        dispatch = { refused: true, error };
        return;
      }

      const candidate = structuredClone(thread);
      let sendLaunch = null;
      let launchPromise = null;
      let refusalError = null;
      let pausedByPublish = false;

      let saved;
      try {
        saved = await hub.save(candidate, {
          shouldCommit: async (rawSettings, previous) => {
            const finalSettings = settingsStore.normalize(rawSettings);
            if ((refusalError = specialOperationRefusal(hub, previous || candidate)
                || specialRefusal(previous || candidate, finalSettings, canonicalMachineName, hub.removingProjects))) return false;
            if (!candidate.assistant && candidate.project && hub?.removingProjects?.has(canonicalKey)) {
              pausedByPublish = true;
              return false;
            }
            if (!candidate.assistant && candidate.project && settingsStore.isDisconnected(finalSettings, canonicalMachineName, candidate.project)) {
              refusalError = 'This project is disconnected; add its folder again to reconnect it';
              return false;
            }
            if (!previous?._live_restart || previous._live_restart.attempt_id !== attemptId || previous._live_restart.state !== 'pending' || previous._live_restart.launch_dispatched) {
              refusalError = 'restart attempt is no longer ready for dispatch';
              return false;
            }
            return true;
          },
          beforeCommit: async (next, _previous, rawSettings) => {
            const finalSettings = settingsStore.normalize(rawSettings);
            const nextOp = next._live_restart;
            const nextRep = (next.sessions || []).find((s) => s.name === nextOp.replacement_name);
            const finalLayers = settingsStore.roleLayers(
              finalSettings,
              'lead',
              next.project,
              placement.scout,
              placement.selection.provider,
              false,
              {
                projectLead: next.project_lead,
                assistant: Boolean(next.assistant),
                multiRepo: isMultiRepoThread(next) ? next.multi_repo : undefined,
                verification: !special(next) ? settingsStore.effectiveVerification(next, finalSettings) : undefined,
              },
            );
            nextOp.phase = 'launching';
            nextOp.launch_dispatched = true;
            nextOp.replacement = nextRep.name;
            nextOp.placement.template_id = finalLayers.template?.id || null;
            nextOp.placement.style_version = finalSettings.style_version;
            Object.assign(nextRep, {
              live: true,
              status: 'starting',
              template_id: finalLayers.template?.id || null,
              style_version: finalSettings.style_version,
              restart_hold: true,
            });
            const startBody = sessions.buildStartBody(
              next,
              nextRep,
              {
                role: 'lead',
                cli: placement.cli,
                selection: placement.selection,
                resolved: placement.resolved,
                sessionEffort: placement.sessionEffort,
                layersText: finalLayers.text,
              },
              finalSettings,
              {
                worktree: next.worktree,
                branch: next.branch,
                from_remote_branch: !next.worktree && next.checkout_sha ? { sha: next.checkout_sha } : undefined,
                brief: '',
              },
            );
            const status = await checkMachineCompatibility(hub, next.machine, next.sessions.find(s => s.name === nextOp.expected_lead));
            const protocol = require('./start-problems.js').replacementProtocol(status, next.sessions.find(s => s.name === nextOp.expected_lead));
            if (protocol) { nextOp.native_protocol = protocol; startBody.required_native_protocol = protocol; }
            else delete nextOp.native_protocol;
            if (startBody.quota_pool) nextOp.launch_body = startBody;
            nextOp.launch_permissions = {
              permission_mode: startBody.permission_mode,
              codex_mode: startBody.codex_mode,
            };
            sendLaunch = await hub.prepareCall(next.machine, '/v1/sessions', 'POST', startBody, START_TIMEOUT_MS);
          },
          shouldPublish: () => {
            if (!candidate.assistant && candidate.project && hub?.removingProjects?.has(canonicalKey)) {
              pausedByPublish = true;
              return false;
            }
            return true;
          },
          afterDurable: () => {
            launchPromise = sendLaunch().then((value) => ({ ok: true, value }), (error) => ({ ok: false, error }));
          },
        });
      } catch (error) {
        dispatch = { refused: true, error };
        return;
      }

      if (!saved) {
        if (pausedByPublish || (!special(thread) && await isRemovingProject(hub, thread.machine, thread.project))) {
          dispatch = { paused: true };
          return;
        }
        dispatch = { refused: true, error: refusalError || 'launch dispatch refused' };
        return;
      }

      dispatch = { launched: true, promise: launchPromise };
    });

    if (dispatch.paused) {
      const fresh = await hub.thread(id);
      const freshOp = fresh._live_restart;
      const freshRep = (fresh.sessions || []).find((s) => s.name === freshOp?.replacement_name);
      if (freshOp?.attempt_id === attemptId && freshOp.state === 'pending' && !freshOp.launch_dispatched) {
        freshOp.phase = 'waiting_removal';
        freshOp.launch_dispatched = false;
        if (freshRep) {
          freshRep.live = false;
          freshRep.status = 'pending';
        }
        await hub.save(fresh);
        launchStep = { done: true, outcome: publicOutcome(freshOp) };
      } else {
        launchStep = { done: true, outcome: latestOutcome(fresh) };
      }
      return;
    }
    if (dispatch.refused) {
      const fresh = await hub.thread(id);
      const freshOp = fresh._live_restart;
      if (freshOp?.attempt_id === attemptId && freshOp.state === 'pending' && !freshOp.launch_dispatched) {
        await failUnlaunchedReplacement(hub, fresh, freshOp, typeof dispatch.error === 'string' ? { message: dispatch.error } : dispatch.error);
        await hub.save(fresh);
      }
      launchStep = { done: true, outcome: latestOutcome(fresh) };
      return;
    }

    launchStep = { awaitLaunch: dispatch.promise };
  });

  if (launchStep.reconcile) {
    return reconcileDispatchedLaunch(hub, id, attemptId);
  }
  if (launchStep.done) return launchStep.outcome;

  // Await prepared launch OUTSIDE all locks!
  const settledLaunch = await launchStep.awaitLaunch;
  const started = settledLaunch.ok ? settledLaunch.value : null;
  const launchError = settledLaunch.ok ? null : settledLaunch.error;

  if (started) {
    return reconcileDispatchedLaunch(hub, id, attemptId, started);
  }
  await hub.withCoordinatedThread(id, async () => {
    const current = await hub.thread(id);
    const op = current._live_restart;
    if (op?.attempt_id !== attemptId || op.state !== 'pending') return;
    const replacement = current.sessions.find(session => session.name === op.replacement_name);
    if (replacement) { require('./sessions.js').recordStartFailure(replacement, launchError); await hub.save(current); }
  });
  if (special(thread)) {
    const outcome = await reconcileInFlightAttempt(hub, id, attemptId);
    const current = await hub.threadSnapshot(id);
    if (current._live_restart?.attempt_id !== attemptId || current._live_restart.state !== 'pending'
        || current._live_restart.phase === 'retiring') return outcome || latestOutcome(current);
  }

  // A split-quota replacement refused at first admission is retired and placed again in its
  // stored pool; an admitted receipt that raced the refusal is adopted instead.
  if (launchError?.status === 409) {
    await noteModelRefusal(hub, id, attemptId, launchError);
    const snapshot = await hub.threadSnapshot(id).catch(() => null);
    const op = snapshot?._live_restart;
    if (op?.attempt_id === attemptId && op.state === 'pending' && op.phase !== 'retiring' && op.replacement_name) {
      const pooled = await retirePooledReplacement(hub, id, attemptId, snapshot.machine, op.replacement_name);
      if (pooled) return pooled.outcome;
    }
  }

  // Definitive 4xx launch refusal (machine refused to create session)
  if (launchError?.status >= 400 && launchError?.status < 500) {
    let outcome;
    let needsRetire = false;
    await hub.withCoordinatedThread(id, async () => {
      const thread = await hub.thread(id);
      const op = thread._live_restart;
      if (!op || op.attempt_id !== attemptId || op.state !== 'pending') {
        outcome = latestOutcome(thread);
        return;
      }
      if (op.phase === 'retiring') {
        needsRetire = true;
        return;
      }
      await failUnlaunchedReplacement(hub, thread, op, launchError);
      await hub.save(thread);
      outcome = publicOutcome(thread._live_restart);
    });
    if (needsRetire) {
      await runRetireStep(hub, id, attemptId);
      const current = await hub.threadSnapshot(id).catch(() => null);
      return latestOutcome(current);
    }
    return outcome;
  }

  // Unanswered / lost / 5xx launch response -> reconcile via read-only inspect!
  let retiringAfterLaunch = false;
  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const op = thread._live_restart;
    if (!op || op.attempt_id !== attemptId || op.state !== 'pending') return;
    if (op.phase === 'retiring') {
      retiringAfterLaunch = true;
      return;
    }
    op.phase = 'reconciling_launch';
    await hub.save(thread);
  });
  if (retiringAfterLaunch) {
    await runRetireStep(hub, id, attemptId);
    const current = await hub.threadSnapshot(id).catch(() => null);
    return latestOutcome(current);
  }
  return reconcileDispatchedLaunch(hub, id, attemptId);
}

async function reconcileInFlightAttempt(hub, id, attemptId) {
  let shouldRetire = false;
  let targetAttemptId = attemptId || null;
  let outcome = null;

  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const op = thread._live_restart;
    if (!op || (attemptId && op.attempt_id !== attemptId) || op.state !== 'pending') {
      outcome = latestOutcome(thread);
      return;
    }
    targetAttemptId = op.attempt_id;
    if (op.phase === 'retiring') {
      shouldRetire = true;
      return;
    }
    if (!op.launch_dispatched) {
      outcome = publicOutcome(op);
      return;
    }
    if (!special(thread) && await isRemovingProject(hub, thread.machine, thread.project)) {
      outcome = publicOutcome(op);
      return;
    }
    const canonicalMachineName = thread.assistant ? null : await settingsStore.canonicalMachine(hub, thread.machine);
    const canonicalKey = settingsStore.projectKey(canonicalMachineName, thread.project);
    let permanentReason = await checkPermanentEligibility(hub, thread, op, { deferSpecialSettings: special(thread) });

    await withProjectDispatch(hub, thread, async () => {
      if (!special(thread) && thread.project && hub?.removingProjects?.has(canonicalKey)) {
        outcome = publicOutcome(op);
        return;
      }
      const needSettings = (!permanentReason && !special(thread) && thread.project)
        || (!special(thread) && !permanentReason && op.launch_permissions);
      const currentSettings = needSettings ? await settingsStore.load(hub) : null;
      if (!permanentReason && !special(thread) && thread.project) {
        if (settingsStore.isDisconnected(currentSettings, canonicalMachineName, thread.project)) {
          permanentReason = 'This project is disconnected; add its folder again to reconnect it';
        }
      }
      if (!special(thread) && !permanentReason && op.launch_permissions) {
        if (!effectivePermissionsMatch(thread, op, currentSettings)) {
          permanentReason = 'effective permissions changed before adoption';
        }
      }
      if (!permanentReason && !special(thread)) {
        outcome = publicOutcome(op);
        return;
      }
      const candidate = structuredClone(thread);
      const saved = await hub.save(candidate, {
        shouldCommit: (rawSettings, previous) => {
          const prevOp = previous?._live_restart;
          if (prevOp?.attempt_id !== targetAttemptId || prevOp.state !== 'pending'
              || !prevOp.launch_dispatched || prevOp.replacement_name !== op.replacement_name) return false;
          if (special(previous)) {
            const value = settingsStore.normalize(rawSettings);
            permanentReason ||= specialOperationRefusal(hub, previous)
              || specialRefusal(previous, value, canonicalMachineName, hub.removingProjects);
            if (!permanentReason && op.launch_permissions && !effectivePermissionsMatch(previous, op, value)) {
              permanentReason = 'effective permissions changed before adoption';
            }
          }
          if (!permanentReason) return false;
          if (!special(candidate) && candidate.project && hub?.removingProjects?.has(canonicalKey)) {
            return false;
          }
          return true;
        },
        beforeCommit: next => {
          next._live_restart.phase = 'retiring';
          next._live_restart.error = permanentReason;
        },
        shouldPublish: () => {
          if (!special(candidate) && candidate.project && hub?.removingProjects?.has(canonicalKey)) {
            return false;
          }
          return true;
        },
      });
      if (!saved) {
        outcome = publicOutcome(op);
        return;
      }
      shouldRetire = true;
    });
  });

  if (shouldRetire && targetAttemptId) {
    await runRetireStep(hub, id, targetAttemptId);
    const current = await hub.threadSnapshot(id).catch(() => null);
    return latestOutcome(current);
  }
  return outcome;
}

function advanceAttempt(hub, id, attemptId) {
  hub._liveRestartInFlight ||= new Map();
  if (hub._liveRestartInFlight.has(id)) {
    return reconcileInFlightAttempt(hub, id, attemptId);
  }
  const work = advanceAttemptLocked(hub, id, attemptId).finally(() => {
    hub._liveRestartInFlight.delete(id);
  });
  hub._liveRestartInFlight.set(id, work);
  return work;
}

async function startOrReplay(hub, id, { expected_lead: expectedLead, attempt_id: attemptId, quota_pool: explicitPool }, { guard } = {}) {
  if (typeof expectedLead !== 'string' || !expectedLead.trim()) throw appError(400, 'expected_lead is required');
  if (typeof attemptId !== 'string' || !attemptId) throw appError(400, 'attempt_id is required');
  if (!ATTEMPT_ID_RE.test(attemptId)) throw appError(400, 'invalid attempt_id');
  if (explicitPool !== undefined && !validPool(explicitPool)) throw appError(400, 'invalid quota_pool; use gemini or third-party');
  const targetLead = expectedLead.trim();

  const succession = require('./succession.js');
  let action = null;
  await succession.withRestartAdmission(hub, id, async ({ preparationCancelled } = {}) => {
    const thread = await hub.thread(id);
    const existing = findAttempt(thread, attemptId);
    if (existing) {
      if (existing.expected_lead !== targetLead) {
        throw appError(409, 'attempt_id does not match expected_lead');
      }
      if (existing.state === 'pending' && thread._live_restart?.attempt_id === attemptId) {
        action = { advance: true, attemptId };
        return;
      }
      action = { replay: publicOutcome(existing) };
      return;
    }
    succession.checkGuard(guard, thread);
    await require('./branch-name.js').requireSettled(hub, thread);
    if (isPending(thread) || succession.gatedPending(thread)) {
      throw appError(409, 'A lead restart is already in progress');
    }
    if (succession.pending(thread)) throw appError(409, 'Lead succession is settling');
    if (special(thread)) {
      const refusal = specialOperationRefusal(hub, thread) || await currentSpecialRefusal(hub, thread);
      if (refusal) throw appError(409, refusal);
    }
    if (thread.archived) throw appError(409, 'this thread is archived');
    require('./handoff.js').refuseFrozen(hub, thread);
    await projectAdmission(hub, thread);
    await require('./threads.js').assertPackageMemberStartAllowed(hub, thread);
    const currentLead = latestRootLead(thread);
    if (!currentLead || currentLead.name !== targetLead) {
      throw appError(409, 'lead has changed; refresh and try again');
    }
    if (currentLead.live !== true || currentLead.status === 'waiting') {
      throw appError(409, 'lead is not eligible for live restart');
    }
    if (succession.gateClosed(currentLead)) throw appError(409, 'Lead initialization is still gated');
    if (currentLead.switching && !currentLead.recovery) throw appError(409, 'A lead account switch is in progress');
    if (!thread.worktree && !special(thread)) {
      throw appError(409, 'lead has no checkout yet');
    }
    const status = await checkMachineCompatibility(hub, thread.machine, currentLead);
    const nativeProtocol = require('./start-problems.js').replacementProtocol(status, currentLead);
    if (nativeProtocol) checkNativeSource(status, thread, currentLead);
    if (!hasLaunchEvidence(currentLead)) {
      const liveEvidence = await findMachineLiveLead(hub, thread.machine, id, currentLead.name, status);
      if (!liveEvidence) {
        throw appError(409, 'lead has not launched yet');
      }
      currentLead.launch_confirmed = true;
      for (const key of ['cli_session_id', 'codex_thread_id', 'agy_conversation_id']) {
        if (liveEvidence[key] && !currentLead[key]) currentLead[key] = liveEvidence[key];
      }
    }

    if (!preparationCancelled && succession.inSuccessionLineage(thread, currentLead)) {
      if (!require('./succession-policy.js').isReceiptCapableLead(currentLead.provider, status)) {
        throw appError(409, 'Machine cannot initialize a replacement lead');
      }
      // The explicit pool is passed on for gated succession to apply under its own rules.
      const op = await succession.requestGatedRestart(hub, thread, currentLead, { attemptId, quotaPool: explicitPool, guard });
      action = { replay: publicOutcome(op.request) };
      return;
    }

    const quotaPool = await sourceQuotaPool(hub, currentLead, explicitPool);
    const inheritedPool = Boolean(quotaPool && explicitPool === undefined);
    const checked = await require('./succession-policy.js').checkStartPlacement(hub, thread, { ...(quotaPool ? { quota_pool: quotaPool, inherited_pool: inheritedPool } : {}) });
    if (checked.selection?.wait?.kind === 'start_problem') throw appError(409, checked.selection.wait.reason);
    if (!(inheritedPool && checked.blocked[PHYSICAL_PROVIDER])) await checkSourceLeadCell(hub, quotaPool, thread);
    await succession.checkGuardNow(hub, id, guard);
    thread._live_restart = {
      ...(quotaPool ? { quota_pool: quotaPool, ...(inheritedPool ? { inherited_pool: true } : {}) } : {}),
      attempt_id: attemptId,
      expected_lead: targetLead,
      ...(nativeProtocol && { native_protocol: nativeProtocol }),
      state: 'pending',
      phase: 'stop_intent',
      stop_dispatched: false,
      created_at: new Date().toISOString(),
    };
    currentLead.restart_hold = true;
    const canonical = thread.project_lead ? await settingsStore.canonicalMachine(hub, thread.machine) : null;
    const saved = await hub.save(thread, special(thread) ? {
      shouldCommit: (rawSettings, previous) => {
        const refusal = specialOperationRefusal(hub, previous || thread)
          || specialRefusal(previous || thread, settingsStore.normalize(rawSettings), canonical, hub.removingProjects);
        if (refusal) throw appError(409, refusal);
        return true;
      },
    } : undefined);
    if (special(thread) && !saved) throw appError(409, 'Restart admission changed; refresh and try again');
    action = { advance: true, attemptId };
  }, thread => !special(thread) && !findAttempt(thread, attemptId) && latestRootLead(thread)?.name === targetLead,
  thread => require('./branch-name.js').requireSettled(hub, thread), guard);

  if (action.replay) return action.replay;
  return advanceAttempt(hub, id, action.attemptId);
}

async function readSnapshotForWork(hub, id) {
  const probe = hub.threadWork?.beginProbe?.(id);
  try {
    return await hub.threadSnapshot(id);
  } catch (error) {
    if (error?.status === 404) {
      if (probe) hub.threadWork.removeIfUntouched(id, probe);
      else hub.threadWork?.remove(id);
    }
    return null;
  } finally {
    if (probe) hub.threadWork?.endProbe?.(id, probe);
  }
}

async function reconcileThread(hub, id) {
  const snapshot = await readSnapshotForWork(hub, id);
  if (!isPending(snapshot)) return null;
  return advanceAttempt(hub, id, snapshot._live_restart.attempt_id);
}

async function reconcilePending(hub) {
  const candidateIds = hub.threadWork && hub.initialized !== false
    ? await hub.threadWork.candidateIds(hub, 'live_restart')
    : (await hub.allThreads()).filter((t) => isPending(t)).map((t) => t.id);
  for (const id of candidateIds) {
    await reconcileThread(hub, id).catch(() => {});
  }
}

async function reconcileProject(hub, projectKeyValue) {
  const candidateIds = hub.threadWork && hub.initialized !== false
    ? await hub.threadWork.candidateIds(hub, 'live_restart')
    : (await hub.allThreads()).filter((t) => isPending(t)).map((t) => t.id);
  for (const id of candidateIds) {
    const thread = await readSnapshotForWork(hub, id);
    if (!isPending(thread) || !thread.project) continue;
    const canonical = await settingsStore.canonicalMachine(hub, thread.machine);
    if (settingsStore.projectKey(canonical, thread.project) === projectKeyValue) {
      await reconcileThread(hub, thread.id).catch(() => {});
    }
  }
}

async function resumeWaiting(hub, threadOrId, targetOrName, restartAttempt) {
  const id = typeof threadOrId === 'string' ? threadOrId : threadOrId.id;
  const attemptId = restartAttempt || targetOrName?.restart_attempt;
  const snapshot = await hub.threadSnapshot(id).catch(() => null);
  if (!isPending(snapshot) || snapshot._live_restart.attempt_id !== attemptId) return null;
  return advanceAttempt(hub, id, attemptId);
}

module.exports = {
  checkMachineCompatibility, checkNativeSource,
  isPending,
  latestRootLead,
  retireForArchive,
  publicOutcome,
  latestOutcome,
  publicHistory,
  findAttempt,
  heldQueueTarget,
  canAcceptHeldInput,
  isSendNowBlocked,
  hasLaunchEvidence,
  isEligibleLead,
  specialRefusal,
  publicRestartState,
  isEndedRestartIdentity,
  closeSessionHolds,
  settleReplacedPermissionHolds,
  startOrReplay,
  reconcileThread,
  reconcilePending,
  reconcileProject,
  resumeWaiting,
};
