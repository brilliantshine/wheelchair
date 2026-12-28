'use strict';
const { matches, idOnly } = require('../../machine/lib/thread-branch.js');

// Spec "Agents start and stop sessions", "Prompts mid-run", and Edge cases.
const crypto = require('node:crypto');
const connectors = require('../../connectors');
const { addCard } = require('./cards.js');
const { DESIGNER_FEEDBACK_MARKER, currentLiveLead, resolveLeadRecipient } = require('./lead-recipient.js');
const quiet = require('./quiet.js');
const helperRecovery = require('./helper-recovery.js');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { isDeepStrictEqual, promisify } = require('node:util');
const { appError, refusal, isAgentRefusal } = require('./state.js');
const { special } = require('./assistant.js');
const { outOfDate } = require('./ready.js');
const planning = require('./planning.js');
const comparisonWorkflow = require('./comparison-workflow.js');
const comparisonFallback = require('./comparison-fallback.js');
const { isPlanningNotice } = require('./planning-contract.js');
const { placementRequest } = require('./launch-admission.js');
const settingsStore = require('./settings.js');
const projectLead = require('./project-lead.js');
const { isMultiRepoThread, primaryRepo } = require('./multi-repo.js');
const usage = require('./usage.js');
const balancer = require('./balancer.js');
const { chooseSwitch, slotFor, reviewFamilies } = balancer;
const { PROVIDERS, cliOf, providerOf } = require('./providers.js');
const leadRecovery = require('./lead-recovery.js');
const followThrough = require('./follow-through.js');
const turnInput = require('./turn-input.js');
const { publicContext, publicSteps } = require('./follow-through-publication.js');
const leadInput = require('./lead-input.js');
const succession = require('./succession.js');
const agyPlacement = require('./agy-placement.js');
const { PHYSICAL_PROVIDER, PHYSICAL_CLI, poolForModel, selectionKeyForPool } = connectors.antigravitySelection;
const { nowIso, sanitizeHookTiming, createAsyncTraceLogger, resolveHookProvider, isTimingConsistent } = require('../../machine/lib/hook-timing.js');

const execFileAsync = promisify(execFile);
const validPool = (pool) => (selectionKeyForPool(pool) ? pool : null);
// A start of a split-quota connector that names its pool. Only these may change an uncertain
// dispatch, and only through retire-if-unadmitted; every other start is repeated exactly.
const splitStart = (body) => Boolean(connectors.manifest(body?.cli)?.usage?.splitQuotas && validPool(body.quota_pool));
const quotaPending = require('./quota-pending.js');
const splitProvider = (provider) => Boolean(connectors.byProvider(provider)?.usage?.splitQuotas);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
let defaultTraceLogger = null;
function traceLoggerFor(hub) {
  return hub?.traceLogger || (defaultTraceLogger ||= createAsyncTraceLogger());
}
function isConsistentTiming(target, type, turnEnded, timing) {
  if (!timing || !timing.trace_id || !timing.bridge_started_at || !timing.machine_received_at || !timing.receipt_source) return false;
  const targetCli = resolveHookProvider(target.provider);
  if (!targetCli || timing.provider !== targetCli) return false;
  const translatedType = turnEnded ? 'turn-ended' : type;
  return isTimingConsistent(targetCli, timing.provider_event, translatedType);
}
function emitAppliedTrace(hub, target, type, turnEnded, payload, appliedAt) {
  if (typeof payload.delivery_id !== 'string' || !UUID_RE.test(payload.delivery_id)) return false;
  const timing = sanitizeHookTiming(payload.hook_timing);
  if (!isConsistentTiming(target, type, turnEnded, timing)) return false;
  try {
    return traceLoggerFor(hub).log('applied', {
      session: target.name,
      delivery_id: payload.delivery_id,
      applied_at: appliedAt,
      hook_timing: timing,
    });
  } catch {
    return false;
  }
}
const COMPACT_HOLD_TIMEOUT_MS = 300_000;
const KINDS = ['files', 'shell', 'helpers', 'web', 'starter', 'thinking'];
function counts(s) { s.step_counts ||= {}; for (const k of KINDS) s.step_counts[k] ||= 0; }
function launchDiffers(session, event) {
  return ['session_instance', 'pane_generation'].some(key => session[key] != null && event[key] != null && session[key] !== event[key]);
}
function running(s) { return (s.steps || []).filter(step => !step.ended_at); }
function trimSteps(s) {
  s.steps.sort((a, b) => a.started_at.localeCompare(b.started_at));
  // Hidden steps have their own allowance, so they never push public ones out.
  const finished = s.steps.filter(step => step.ended_at);
  const drop = new Set([false, true].flatMap(hidden => finished.filter(step => Boolean(step.internal) === hidden).slice(0, -30)));
  s.steps = s.steps.filter(step => !drop.has(step));
}
function thinkingSince(s) {
  const start = s.turn_started_at;
  if (!start) return null;
  return (s.steps || []).filter(step => step.ended_at && step.ended_at >= start).map(step => step.ended_at).sort().pop() || start;
}
function countThinking(s, at) {
  if (s.live && s.turn_started_at && !s.turn_ended && !running(s).length && Date.parse(at) - Date.parse(thinkingSince(s)) >= 5000) { counts(s); s.step_counts.thinking++; }
}
function beginTurn(s, at) {
  s.turns ||= [];
  if (!s.turns.some(t => t.started_at === at)) {
    const last = s.turns.at(-1);
    if (last && !last.ended_at && last.started_at < at) last.ended_at = at;
    s.turns.push({ started_at: at, ended_at: null });
  }
  s.turns = s.turns.slice(-20);
}
function closeSteps(s, at) {
  for (const step of running(s)) if (step.started_at <= at) Object.assign(step, { ended_at: at, failed: null, clean: false });
  if (s.steps) trimSteps(s);
}
// When a lead's turn was private, so a step relayed after it is still attributed to it.
function closePrivateSpan(s, at) {
  const span = s.private_spans?.at(-1);
  if (span && !span.to) span.to = at;
}
function noteVisibility(s, submittedAt) {
  if (s.turn_visibility !== 'private') return closePrivateSpan(s, submittedAt);
  const span = s.private_spans?.at(-1);
  if (!span || span.to) s.private_spans = [...(s.private_spans || []), { from: submittedAt }].slice(-20);
  if (s.turn_ended) closePrivateSpan(s, new Date().toISOString());
}
function privateStep(s, step) {
  if (s.role !== 'lead') return false;
  if (s.turn_visibility === 'private' && !s.turn_ended) return true;
  if (s._follow_update_turn?.state === 'active') return true;
  // Private submissions can produce activity before their receipt makes it back.
  if (s.queue?.some((entry) => {
    const receipt = entry._lead_input;
    const isPrivateSource = entry.source === 'follow_update' || ['input', 'private'].includes(receipt?.follow_show);
    return isPrivateSource && receipt?.state !== 'no_effect'
      && leadInput.hasUnresolvedEntryReceipt(entry) && (!receipt.dispatched_at || step.started_at >= receipt.dispatched_at);
  })) return true;
  return Boolean(s.private_spans?.some(span => step.started_at >= span.from && (!span.to || step.started_at <= span.to)));
}
function endTurn(s, at) {
  delete s._working_after_finish;
  closePrivateSpan(s, at);
  countThinking(s, at);
  if (s.turn_started_at) {
    beginTurn(s, s.turn_started_at);
    const turn = s.turns.find(t => t.started_at === s.turn_started_at);
    if (turn && !turn.ended_at) turn.ended_at = at;
  }
  closeSteps(s, at);
}
async function activityEvent(hub, thread, s, payload) {
  if (s.live !== false && !require('./live-restart.js').isEndedRestartIdentity(thread, s.name)) {
    s.launch_confirmed = true;
  }
  if (payload.type === 'context') {
    if (payload.context && (!s.context || Date.parse(payload.context.at) > Date.parse(s.context.at))) s.context = payload.context;
    return;
  }
  const now = new Date().toISOString();
  s.steps ||= []; s.pending_ends ||= {};
  for (const [id, end] of Object.entries(s.pending_ends)) if (Date.now() - Date.parse(end.received_at) >= 600000) delete s.pending_ends[id];
  const incoming = payload.step;
  if (!incoming?.id) return;
  let step = s.steps.find(x => x.id === incoming.id);
  if (payload.phase === 'start' && !step) {
    countThinking(s, incoming.started_at);
    step = { ...incoming, ...(incoming.internal || privateStep(s, incoming) || require('./follow-through-publication.js').privateResultStep(thread, incoming) ? { internal: true } : {}) };
    counts(s); if (!step.internal && KINDS.includes(step.kind) && step.kind !== 'thinking') s.step_counts[step.kind]++;
    const pending = s.pending_ends[step.id];
    if (pending) { Object.assign(step, pending.step); delete s.pending_ends[step.id]; }
    else {
      const turns = s.turns || [];
      const turn = turns.find(t => t.started_at <= step.started_at && (!t.ended_at || step.started_at <= t.ended_at));
      let end = turn?.ended_at;
      if (turns.length && step.started_at < turns[0].started_at) end = step.started_at;
      if ((!s.live || s.ended_at) && s.ended_at && (!end || s.ended_at < end)) end = s.ended_at;
      if ((!s.live || s.ended_at) && !end) end = s.ended_at || now;
      if (end) Object.assign(step, { ended_at: end, failed: null, clean: false });
    }
    s.steps.push(step);
    const active = running(s).sort((a, b) => a.started_at.localeCompare(b.started_at));
    for (const excess of active.slice(0, Math.max(0, active.length - 50))) Object.assign(excess, { ended_at: now, failed: null, clean: false });
    trimSteps(s);
  } else if (payload.phase === 'end') {
    if (!step) {
      if (!s.pending_ends[incoming.id]) s.pending_ends[incoming.id] = { step: incoming, received_at: now };
      const ids = Object.keys(s.pending_ends).sort((a, b) => s.pending_ends[a].received_at.localeCompare(s.pending_ends[b].received_at));
      for (const id of ids.slice(0, Math.max(0, ids.length - 50))) delete s.pending_ends[id];
    } else if (!step.ended_at || (step.clean === false && incoming.clean === true)) {
      Object.assign(step, incoming);
      trimSteps(s);
    }
  }
}


// Spec "How the hub picks a session's model": model cells are per provider and role.
async function resolveModel(hub, cli, role, requestedTier = 'top', thread = null, resolvedSlot = null) {
  if (!providerOf(cli)) throw refusal(400, `unknown cli: ${cli}`);
  const slot = resolvedSlot || await slotFor(hub, role, requestedTier, thread);
  const provider = providerOf(cli);
  try {
    const model = (await settingsStore.modelCommand(hub, [provider, slot])).stdout.trim();
    let effort;
    if (PROVIDERS[provider].effort) effort = (await settingsStore.modelCommand(hub, ['effort', provider, slot])).stdout.trim() || undefined;
    return { model, effort, slot };
  } catch (error) {
    if (error.code === 3) throw refusal(400, `${provider} is not used at ${slot}; use the other CLI`);
    throw appError(400, (error.stderr || error.message).trim());
  }
}

async function resolveScout(hub, provider, tier) {
  const args = connectors.byProvider(provider)?.models.familyCommand ? ['family', provider, tier] : [provider, tier];
  try {
    let model = (await settingsStore.modelCommand(hub, args)).stdout.trim();
    // A level model's scout is named by its member id, when the saved list has that member.
    if (provider === settingsStore.levelTool()?.provider) {
      const effort = (await settingsStore.modelCommand(hub, ['effort', provider, tier])).stdout.trim();
      const levels = effort ? await settingsStore.modelLevels(hub, provider, model) : null;
      if (levels?.length >= 2 && levels.includes(effort)) model = `${model}-${effort}`;
    }
    return model.length > settingsStore.MODEL_MAX ? null : model;
  } catch (error) {
    if (error.code === 3) return null;
    throw appError(400, (error.stderr || error.message).trim());
  }
}

const SESSION_ROLES = new Set([
  'lead',
  'sub-lead',
  'mapper',
  'designer',
  'worker',
  'reviewer',
  'verifier',
  'researcher',
]);

const ALLOWED_START = {
  lead: new Set(['mapper', 'designer', 'reviewer', 'sub-lead', 'verifier', 'researcher']),
  'sub-lead': new Set(['worker', 'verifier', 'researcher']),
};

// Spec §8: the machine's project-tool problems for a thread, shown as one "Project tools problem"
// card. The caller holds the thread lock; this never takes it.
const PROJECT_TOOLS_TITLE = 'Project tools problem';
function projectToolProblems(state, sessions = []) {
  if (!state) return [];
  const lines = [...(state.file || []), ...(state.programs || []), ...(state.folder || [])];
  for (const key of Object.keys(state.clis || {}).sort()) lines.push(...(state.clis[key].lines || []));
  for (const session of sessions) if (session.live && !session.ended_at) lines.push(...(state.keyed?.[session.name] || []));
  const seen = new Set();
  return lines.filter((line) => !seen.has(line.text) && seen.add(line.text));
}
function applyProjectTools(thread, started) {
  const incoming = started && started.project_tools;
  if (!incoming) return;
  if (!thread.project_tools) thread.project_tools = { boot: null, seq: 0, created_at: null, state: null, card: null, card_names: [] };
  const stored = thread.project_tools;
  const same = incoming.boot === stored.boot;
  const newer = same
    ? incoming.seq > stored.seq
    : !stored.created_at || (started.created_at && Date.parse(started.created_at) >= Date.parse(stored.created_at));
  if (!newer) return;
  stored.boot = incoming.boot;
  stored.seq = incoming.seq;
  stored.created_at = started.created_at || stored.created_at;
  stored.state = { file: incoming.file || [], programs: incoming.programs || [], folder: incoming.folder || [], clis: incoming.clis || {} };
  const keyed = incoming.keyed;
  const plain = keyed && typeof keyed === 'object' && !Array.isArray(keyed) && (Object.getPrototypeOf(keyed) === Object.prototype || Object.getPrototypeOf(keyed) === null);
  stored.state.keyed = plain && Object.values(keyed).every((lines) => Array.isArray(lines) && lines.every((line) => line && typeof line.text === 'string' && Array.isArray(line.names) && line.names.every((name) => typeof name === 'string'))) ? keyed : {};
  refreshProjectTools(thread);
}
function refreshProjectTools(thread) {
  const stored = thread.project_tools;
  if (!stored?.state) return;
  let lines = projectToolProblems(stored.state, thread.sessions);
  const open = stored.card ? thread.cards.find((item) => item.id === stored.card && !item.answered) : null;
  if (!lines.length) {
    if (open) open.answered = true;
    stored.card = null;
    stored.card_names = [];
    stored.card_texts = [];
    stored.priority_texts = [];
    return;
  }
  const names = [...new Set(lines.flatMap((line) => (line.names.length ? line.names : ['file'])))].sort();
  const dismissed = stored.card && thread.cards.find((item) => item.id === stored.card && item.answered && item.resolved_by === 'user');
  const liveKeyed = projectToolProblems({ keyed: stored.state.keyed }, thread.sessions);
  const shown = new Set(stored.card_texts || dismissed?.items?.filter((item) => !/^and \d+ more$/.test(item)) || []);
  const newKeyed = dismissed ? liveKeyed.filter((line) => !shown.has(line.text)).map((line) => line.text) : [];
  if (dismissed && names.every((name) => (stored.card_names || []).includes(name)) && !newKeyed.length) return;
  const present = new Set(liveKeyed.map((line) => line.text));
  stored.priority_texts = [...new Set([...(stored.priority_texts || []).filter((text) => present.has(text)), ...newKeyed])];
  const priority = new Set(stored.priority_texts);
  lines = [...lines.filter((line) => priority.has(line.text)), ...lines.filter((line) => !priority.has(line.text))];
  const items = lines.slice(0, 20).map((line) => line.text);
  stored.card_texts = [...items];
  if (lines.length > 20) items.push(`and ${lines.length - 20} more`);
  const body = "Some project tools won't work for agents in this thread:";
  if (open && JSON.stringify(names) === JSON.stringify(stored.card_names)) {
    if (open.body !== body) open.body = body;
    if (JSON.stringify(open.items) !== JSON.stringify(items)) open.items = items;
    return;
  }
  if (open) open.answered = true;
  stored.card = addCard(thread, { kind: 'needs', title: PROJECT_TOOLS_TITLE, body, items }, { system: true }).id;
  stored.card_names = names;
}

const REFUSAL_RECOVERY_SOURCE = 'native_refusal';
const EMPTY_TURN_RECOVERY_SOURCE = 'native_empty_turn';
const REFUSAL_CONTEXT_TOOLS = new Set(['wheelchair_read_context', 'wheelchair_ack_context']);

function emptyTurnFollowUpText() {
  return '[wc:from app] Your last turn ended without any visible reply. Check what already happened without repeating completed work or tool effects, then send your reply in chat (or explain if you are blocked).';
}

function refusalFollowUpText(refusal) {
  const rawTool = typeof refusal?.tool === 'string' ? refusal.tool.trim() : '';
  const tool = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(rawTool) ? rawTool : 'a tool';
  const tools = [...new Set((Array.isArray(refusal?.tools) ? refusal.tools : [])
    .filter(name => typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(name)
      && name !== rawTool && !REFUSAL_CONTEXT_TOOLS.has(name)))];
  const wheelchair = tools.filter(name => /^wheelchair_[a-z0-9_]+$/.test(name));
  const own = tools.filter(name => !name.startsWith('wheelchair_'));
  const toolsClause = (wheelchair.length ? ` Available Wheelchair tools: ${wheelchair.join(', ')}.` : '')
    + (own.length ? ` Available program's own tools: ${own.join(', ')}.` : '')
    || ' Use only the tools available in this session.';
  const intro = refusal?.declined === true
    ? `[wc:from app] The user declined ${tool}. Carry on with your current task without repeating that action or any completed work.`
    : `[wc:from app] ${tool} is not available in this session and calling it ended your turn. Carry on with your current task without repeating that action or any completed work.`;
  return `${intro}${toolsClause} If the task cannot continue without that action, stop and report through your role's normal path (a blocked result, a question to your starter, or your final answer saying why) rather than trying something similar.`;
}

function isRealQueuedInput(entry, ignoreId = null) {
  if (!entry || (ignoreId && entry.id === ignoreId)) return false;
  if (entry.source === REFUSAL_RECOVERY_SOURCE || entry.source === EMPTY_TURN_RECOVERY_SOURCE || entry.source === followThrough.SOURCE) return false;
  if (entry.quiet === 'agent') return false;
  return true;
}

function isPinnedQueueEntry(entry) {
  return Boolean(
    isUnresolvedPinnedEntry(entry)
    || (entry?._lead_input && entry._lead_input.state !== 'no_effect' && leadInput.hasUnresolvedEntryReceipt(entry)),
  );
}

function dropUnpinnedRefusalFollowUps(thread, target) {
  if (!Array.isArray(target?.queue)) return false;
  const before = target.queue.length;
  target.queue = target.queue.filter(entry => ![REFUSAL_RECOVERY_SOURCE, EMPTY_TURN_RECOVERY_SOURCE].includes(entry.source) || isPinnedQueueEntry(entry));
  if (target.queue.length !== before) {
    if (thread?.queues) thread.queues[target.name] = target.queue;
    return true;
  }
  return false;
}

const isPublicEntry = (entry) => !helperRecovery.privateEntry(entry) && !entry._idle_lead_reminder && !entry.private_comparison_report && !['consultation', 'initialize', followThrough.SOURCE, 'follow_update', REFUSAL_RECOVERY_SOURCE, EMPTY_TURN_RECOVERY_SOURCE].includes(entry.source) && !isPlanningNotice(entry);

function refusedBeforeTypingWrite(entry) {
  const receipt = entry._lead_input;
  return Boolean(entry.submit_id && receipt?.id === entry.submit_id
    && receipt.state === 'no_effect' && receipt.typing_refusal === true);
}

function publicQueueEntry(entry) {
  if (!entry || typeof entry !== 'object') return entry;
  const { _managed_retry, _lead_input, _send_now_boundary, _idle_lead_reminder, _message_start_submit, _message_sender, _helper_card_id, _refusal_origin, _empty_turn_origin, follow, follow_id, inherited, ...rest } = entry;
  const publicEntry = require('./project-lead-attachments.js').publicStructuredEntry(rest);
  if (entry.source === 'app' && !entry.quiet) delete publicEntry.about;
  // Keep the private reservation for retry. The app uses the public ID to mark uncertain delivery.
  if (_message_start_submit || refusedBeforeTypingWrite(entry)) delete publicEntry.submit_id;
  if (leadInput.isPermanentNoEffect(_lead_input)) {
    publicEntry.permanent_refusal = true;
    if (_lead_input.reason) publicEntry.refusal_reason = _lead_input.reason;
  }
  return publicContext(publicEntry);
}

function publicQueues(queues) {
  if (!queues || typeof queues !== 'object') return queues;
  return Object.fromEntries(
    Object.entries(queues).map(([name, queue]) => [
      name,
      Array.isArray(queue) ? queue.filter(isPublicEntry).map(publicQueueEntry) : queue,
    ]),
  );
}

function publicSession(session) {
  const { token, brief, pending_initial, pending_start, recovery_start, unanswered_start: unanswered, dispatch_attempt_id, retired_dispatches, internal_agents, internal_agent_pending, sign_in_request, recovery, last_switch, completed_switch_ids, active_submit_id, reconciled_submit_ids, source_effort, pending_submit_reconcile, managed_turn_generation, managed_turn_guard, handled_managed_generations, local_run_id, restart_hold, retain_queue, restart_attempt, launch_confirmed, awaiting_turn_end_seq, awaiting_restart_context_start_seq, restart_context_min_turn_end_seq, applied_turn_end_seq, applied_turn_end_seqs, applied_restart_submit_id, _lead_input_enrollment, active_completion_hold, legacy_completion_hold, active_turns, deferred_switch, _prompt_guard, _early_prompt_clears, _retired_prompt_ids, _highest_prompt_epoch, _legacy_prompt_clear_acked, _legacy_prompt_guard, _legacy_untracked_prompt_card, _permission_stop_requested, _early_legacy_prompt_clears, _retired_legacy_prompt_ids, _applied_prompt_delivery_ids, _superseded_prompt_delivery_ids, session_instance, roster_ready_pending, roster_startup_completion, limit_observed_at, brief_ref, brief_title, applied_structured_submit_ids, structured_model_reassessment, managed_turn_retry_generation, follow_check_at, turn_visibility, private_spans, planning: _assignment, inheriting, ...value } = session;
  if (value.init_gate) value.init_gate = { state: value.init_gate.state };
  for (const key of ['_placement', '_comparison_build', 'comparison_build', 'comparison_report', 'comparison_launch', 'comparison_instance', 'capture_grant', 'comparison_capture_grant', 'comparison_capture_sources', '_comparison_plan', 'expected_version']) delete value[key];
  delete value._native_stop;
  delete value._native_build_limit;
  delete value._native_verifier_turn;
  delete value._native_refusal_handled;
  delete value._native_empty_turn_handled;
  delete value._native_empty_turn_streak;
  delete value._last_turn_source;
  if (session.transport === 'native') {
    const key = require('./native-control').turnKey(session);
    if (key) value.native_turn = { key, stopping: session._native_stop?.key === key };
  }
  delete value._helper_recovery;
  delete value._helper_recovery_draft;
  delete value._helper_stop_pending;
  delete value._stall;
  delete value._idle_check_at;
  delete value._idle_nudged;
  delete value._helper_task;
  delete value._helper_replacement;
  delete value._previous_lead;
  delete value._launch_binding;
  delete value._launch_failure;
  delete value._first_message_id;
  delete value._message_start;
  delete value._message_start_busy;
  delete value._message_start_acks;
  delete value._message_start_gate;
  delete value._follow_update_turn;
  delete value._follow_update_detached;
  delete value._watchdog_stalled;
  delete value.quiet_card;
  delete value._carry_on_at;
  delete value._watchdog_busy_told_at;
  delete value._finished_at;
  delete value._working_after_finish;
  if (value.steps) value.steps = publicSteps(value.steps);
  if (value.queue) value.queue = value.queue.filter(isPublicEntry).map(entry => {
    const visible = publicQueueEntry(entry);
    return leadInput.nativeSending(session, entry) ? { ...visible, native_sending: true } : visible;
  });
  if (sign_in_request?.active) value.waiting_for_sign_in = true;
  return value;
}

function isCodexSession(target) {
  const manifest = (target?.cli && connectors.manifest(target.cli)) || (target?.provider && connectors.byProvider(target.provider));
  return Boolean(manifest?.cli && connectors.hub(manifest.cli)?.managedTurnRecovery === true);
}

function isManagedTurnEligibleSession(thread, target) {
  return Boolean(thread && target && !special(thread) && target.role === 'lead' && isCodexSession(target));
}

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

// Spec §2: a requested worker effort, checked once the provider is known and before preflight.
function checkEffort(settings, role, cli, effort) {
  if (role !== 'worker' || effort === undefined) return;
  if (PROVIDERS[providerOf(cli)]?.effort === false) return;
  const manifest = connectors.manifest(cli);
  const supported = manifest.models.efforts;
  const highest = supported.at(-1);
  const efforts = ['low', 'medium', 'high', 'xhigh', 'max'];
  if (!supported.includes(effort)) {
    if (efforts.indexOf(effort) > efforts.indexOf(highest)) throw refusal(400, `${manifest.label}'s highest effort is ${highest}`);
    throw refusal(400, `${manifest.label} has no ${effort} effort`);
  }
  const ceiling = settings.escalation.max_effort;
  const max = ceiling === 'max' && !supported.includes(ceiling) ? highest : ceiling;
  if (efforts.indexOf(effort) > efforts.indexOf(max)) throw refusal(400, `effort ${effort} is above the highest effort in Settings (${max})`);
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
  await require('./archive-confirmed.js').refuse(hub, body?.thread_id, 'the start');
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
function adoptLeadReceipt(thread, role, started, startInput = {}) {
  const fresh = role === 'lead' && !thread.branch && !thread.checkout_sha && !thread.imported && !startInput.from_remote_branch && !special(thread);
  if (thread.project_lead === true) return;
  if (!isMultiRepoThread(thread)) {
    if (!thread.worktree && started.worktree) { thread.worktree = started.worktree; if (!special(thread)) { thread.branch = (matches(started.branch, thread.id) ? started.branch : idOnly(thread.id)); if (fresh) require('./branch-name.js').markFresh(thread); } }
    // Fill an empty base, never move a recorded one (Spec S1).
    if (started.default_branch && !thread.default_branch) thread.default_branch = started.default_branch;
    if (role === 'lead' && started.repository_default && !thread.repository_default) thread.repository_default = started.repository_default;
    return;
  }
  if (role !== 'lead' || thread.worktree || !started.worktree) return;
  thread.worktree = started.worktree;
  if (!special(thread)) { thread.branch = (matches(started.branch, thread.id) ? started.branch : idOnly(thread.id)); if (fresh) require('./branch-name.js').markFresh(thread); }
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
// The recorded base goes to the machine on every start, under its own field.
function baseField(record) {
  const base = record.default_branch || record.base_branch;
  return base ? { base_branch: base } : {};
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

// The admission tuple of a split start: a change in any field is a different start for the machine.
const SPLIT_TUPLE = ['cli', 'account', 'machine', 'quota_pool', 'model', 'effort', 'sign_in_generation'];
const dispatchAttempt = body => body.dispatch_attempt_id || body.attempt_id;

const frozenTuple = (pending, thread) => ({
  cli: pending.body.cli, account: pending.body.account?.id, machine: pending.machine || thread.machine,
  quota_pool: pending.body.quota_pool, model: pending.body.model, effort: pending.body.effort, sign_in_generation: pending.body.sign_in_generation,
});
// A fresh placement either confirms the frozen start, identifies a change, or keeps it waiting.
async function splitPlacement(hub, thread, session, pending) {
  let candidate;
  try { candidate = await preparePlacement(hub, structuredClone(thread), session.role, pending.input, { saveOnError: false }); }
  catch (error) { return { changed: false, wait: { provider: PHYSICAL_PROVIDER, quota_pool: pending.body.quota_pool, reason: error.message } }; }
  if (candidate.wait) return { changed: false, wait: candidate.selection?.wait || candidate.wait };
  const fresh = {
    cli: candidate.cli, account: candidate.selection.account.id, machine: thread.machine,
    quota_pool: candidate.selection.quota_pool, model: candidate.resolved.model, effort: candidate.sessionEffort, sign_in_generation: candidate.selection.sign_in_generation,
  };
  const stored = frozenTuple(pending, thread);
  return { changed: SPLIT_TUPLE.some((field) => (stored[field] ?? null) !== (fresh[field] ?? null)), wait: null };
}

// Asks the target to admit nothing more under the exact frozen dispatch. Only an admitted
// receipt for that dispatch or a durable retirement is an answer; anything else keeps it.
async function retireSplitStart(hub, thread, pending) {
  const { body } = pending;
  try {
    const answer = await hub.call(pending.machine || thread.machine, '/v1/sessions/retire-if-unadmitted', 'POST', { name: body.name, thread_id: body.thread_id, attempt_id: dispatchAttempt(body) }, 10_000);
    const admitted = answer?.session;
    if (answer?.state === 'admitted' && admitted && typeof admitted === 'object' && admitted.name === body.name && (admitted.attempt_id ?? body.attempt_id) === body.attempt_id) return answer;
    if (answer?.state === 'retired') return answer;
    return { state: 'unknown', error: 'the machine gave no retirement receipt' };
  } catch (error) { return { state: 'unknown', error: error.body?.error || error.message }; }
}

// Spec 5: a saved split dispatch is sent, replayed or retired only while its physical target
// runs this hub's commit. Null when it may proceed, else why it is held; no answer holds it.
async function splitTargetGate(hub, machine) {
  let status;
  try { status = await hub.call(machine, '/v1/status', 'GET'); }
  catch (error) { return `machine service status unavailable: ${error.body?.error || error.message}`; }
  if (!status || typeof status !== 'object') return 'machine service status unavailable';
  if (await outOfDate(hub, status)) return 'machine service out of date';
  return null;
}

// Read-only: the target's own listing of this exact dispatch, if it was admitted. It launches
// and retires nothing, so a held start can still collect a receipt during an upgrade.
async function admittedSplitReceipt(hub, machine, body) {
  if (body.comparison_build) {
    try {
      const { status, body: receipt } = await hub.client.startReceipt(machine, body);
      return status === 200 && receipt.state === 'started' && receipt.name === body.name
        && receipt.thread_id === body.thread_id && receipt.role === body.role && receipt.attempt_id === dispatchAttempt(body)
        && isDeepStrictEqual(receipt.comparison_build, body.comparison_build) ? checkedBuildStart(body, receipt.session) : null;
    } catch { return null; }
  }
  let listed;
  try { listed = await hub.call(machine, '/v1/sessions', 'GET'); } catch { return null; }
  if (!Array.isArray(listed)) return null;
  const entry = listed.find((item) => item && typeof item === 'object' && item.managed !== false
    && item.name === body.name && item.thread_id === body.thread_id && item.attempt_id === body.attempt_id);
  if (!entry) return null;
  const { managed: _managed, running: _running, ...receipt } = entry;
  return receipt;
}

// Leaves a split start whose dispatch is still open to the waiting retry, which repeats it.
function holdSplitStart(session, reason, wait = null) {
  Object.assign(session, { live: true, status: 'waiting', waiting_until: wait?.until || new Date(Date.now() + 60000).toISOString(), waiting_reason: reason, error: reason });
  if (wait?.provider) session.waiting_provider = wait.provider;
  else delete session.waiting_provider;
  setWaitDetail(session, wait);
  delete session.ended_at;
}

// A caller with an attempt runs the same command again; a start without one is left waiting.
function heldSplitStart(session) {
  if (!session.attempt_id) return session;
  throw appError(503, UNANSWERED);
}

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

function applyProjectLeadCapabilities(session, started) {
  session.consultation_supported = started.project_lead_consultation === true;
  const proto = started?.follow_update_protocol;
  if (Number.isInteger(proto) && proto >= 1) session.follow_update_protocol = proto;
  else delete session.follow_update_protocol;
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

const helperEligible = (provider) => connectors.byProvider(provider)?.readOnlyHelper === true;
const HELPER_PROVIDER_ERROR = 'project-chat researcher helpers require a provider with enforced read-only mode (codex, claude, or openrouter)';

function sessionProject(thread, { helper = false } = {}) {
  if (thread.assistant) return { assistant: true };
  const primary = primaryRepo(thread);
  return {
    project: path.basename(primary.path), project_dir: primary.path,
    ...(isMultiRepoThread(thread) ? { multi_repo: { id: thread.multi_repo.id, primary: thread.multi_repo.primary, repos: thread.multi_repo.repos.map(repo => ({ alias: repo.alias, path: repo.path, ...(thread.project_lead ? {} : baseField(repo)) })) } } : baseField(thread.project_lead ? {} : thread)),
    ...(thread.project_lead && !helper ? { project_lead: true } : {}),
  };
}

async function checkWorkerTier(hub, role, tier) {
  if (role !== 'worker') return;
  const maxTier = (await settingsStore.load(hub)).escalation.max_tier;
  const slot = await slotFor(hub, role, tier);
  if (settingsStore.WORK_TIERS.indexOf(slot) > settingsStore.WORK_TIERS.indexOf(maxTier)) {
    throw refusal(400, `tier ${slot} is above the highest tier in Settings (${maxTier})`);
  }
}

function choosePlacement(hub, thread, role, input) {
  const constraints = thread.project_lead && role === 'researcher'
    ? { ...input, providerFilter: provider => helperEligible(provider) && (!input.providerFilter || input.providerFilter(provider)) }
    : input;
  return balancer.choose(hub, thread, role, input.tier, constraints);
}

async function replacementPlacement(hub, thread, target) {
  if (!target.account || !Object.hasOwn(PROVIDERS, target.provider) || !SESSION_ROLES.has(target.role)) return null;
  const request = target._placement || placementRequest({
    role: target.role, cli: target.cli, quota_pool: target.quota_pool,
    provider: ['worker', 'reviewer', 'verifier'].includes(target.role) ? target.provider : undefined,
    verification_round: target.comparison_report?.round_id, verification_slot: target.comparison_report?.slot,
    post_verify: target.post_verify_card,
  });
  if (request.role !== target.role || (splitProvider(target.provider) && !validPool(target.quota_pool))
      || (target.comparison_build && !isDeepStrictEqual(target.comparison_build, thread.comparison_build))) return null;
  if (target.role === 'verifier' && target.comparison_report
      && (request.verification_round !== target.comparison_report.round_id || request.verification_slot !== target.comparison_report.slot)) return null;
  // Old settings need their normal migration before the decision can be made read-only.
  try {
    const saved = await hub.state.settings(null);
    if (saved && saved.agy_order_split !== true) return null;
    const replacement = structuredClone(thread);
    if (target.role === 'sub-lead' && target.comparison_build) {
      const previous = replacement.sessions.find(session => session.name === target.name);
      if (!previous) return null;
      Object.assign(previous, { live: false, status: 'stopped' });
    }
    await checkWorkerTier(hub, target.role, request.tier);
    const requiredProvider = request.provider ?? (target._placement ? null : target.provider);
    const constraints = {
      ...request,
      started_by: target.started_by, comparison_build: target.comparison_build, purpose: target.purpose,
      freshInventory: true,
      providerFilter: provider => (!requiredProvider || provider === requiredProvider) && provider !== request.not_provider,
      ...(splitProvider(target.provider)
        ? { excludeQuotaPool: target.quota_pool }
        : { excludeAccounts: [target.account] }),
    };
    const selection = await usage.withPlacementSnapshot(hub, () => choosePlacement(hub, replacement, target.role, constraints));
    if (!selection.account || selection.account.id === target.account) return null;
    const settings = await settingsStore.load(hub);
    checkEffort(settings, target.role, cliOf(selection.provider), request.effort);
    return selection;
  } catch {
    // Model, settings or inventory evidence can be unavailable. Keep the original hold.
    return null;
  }
}

async function preparePlacement(hub, thread, role, input = {}, { saveOnError = true } = {}) {
  if (input.quota_pool !== undefined) {
    // An explicit entry request: refuse a bad pool or a conflicting provider or CLI before
    // anything is chosen or saved. Without a pool, the Antigravity CLI stays a legacy request.
    if (input.not_provider !== undefined) throw (input._waiting ? appError : refusal)(400, `quota_pool "${input.quota_pool}" conflicts with not_provider "${input.not_provider}"`);
    await agyPlacement.resolveSelection(hub, { quota_pool: input.quota_pool, provider: input.provider, cli: input.cli });
  }
  if (input._waiting) input._waiting._placement ??= placementRequest({ ...(input._waiting.pending_start || input), role });
  if (role === 'lead' && input._waiting?.sign_in_request?.active) {
    const local = await require('./signin-requests.js').reconcileLocal(hub, thread, input._waiting, input.tier);
    if (local.changed && saveOnError) await hub.save(thread);
  }
  let selection = await choosePlacement(hub, thread, role, input);
  if (selection.wait) {
    if (thread.project_lead && role === 'researcher' && (
      selection.wait.reason === "No enabled provider in this role's provider ladder in Settings → Models"
      || /Not used for /.test(selection.wait.reason || '')
    )) {
      throw refusal(400, HELPER_PROVIDER_ERROR);
    }
    return { wait: selection.wait, selection };
  }
  if (role === 'lead' && input._waiting?.sign_in_request?.active) {
    const reconciled = await require('./signin-requests.js').reconcileSelection(hub, thread, input._waiting, selection);
    if (reconciled.changed && saveOnError) await hub.save(thread);
  }
  let cli = cliOf(selection.provider);
  checkEffort(await settingsStore.load(hub), role, cli, input.effort);
  if (PROVIDERS[selection.provider].preflight) {
    const dir = selection.account.id === `default-${selection.provider}` ? null : `~/.wheelchair/accounts/${selection.account.id}`;
    try { await hub.call(thread.machine, '/v1/preflight', 'POST', { dir }); }
    catch (error) {
      const machineState = await usage.machineAccounts(hub);
      const configured = await hub.machines();
      const resolvedMachine = await hub.state.resolveMachine(configured, thread.machine);
      const machineName = Object.keys(configured).find((name) => configured[name] === resolvedMachine || configured[name].name === resolvedMachine?.name) || thread.machine;
      if (machineState[machineName]) machineState[machineName].accounts[selection.account.id] = false;
      selection = await choosePlacement(hub, thread, role, input);
      // Fallback selection can observe a newer machine snapshot. Only reconcile clearance here.
      if (role === 'lead' && input._waiting?.sign_in_request?.active) {
        const reconciled = await require('./signin-requests.js').reconcileSelection(hub, thread, input._waiting, selection, { offerRequest: false });
        if (reconciled.changed && !selection.wait && saveOnError) await hub.save(thread);
      }
      if (selection.wait) {
        if (role === 'lead') {
          addCard(thread, { kind: 'needs', title: 'Codex preflight failed', body: `Codex preflight failed: ${error.message}`, ...(input._waiting ? { waiting_session: input._waiting.name, blocker_type: 'codex_preflight' } : {}) }, { system: true });
          if (saveOnError) await hub.save(thread);
        }
        throw (error.machine_response ? refusal : appError)(409, `Codex preflight failed: ${error.message}`);
      }
      cli = cliOf(selection.provider);
      checkEffort(await settingsStore.load(hub), role, cli, input.effort);
      if (PROVIDERS[selection.provider].preflight) {
        const retryDir = selection.account.id === `default-${selection.provider}` ? null : `~/.wheelchair/accounts/${selection.account.id}`;
        try { await hub.call(thread.machine, '/v1/preflight', 'POST', { dir: retryDir }); }
        catch (retryError) { throw (retryError.machine_response ? refusal : appError)(409, `Codex preflight failed: ${retryError.message}`); }
      }
    }
  }
  await usage.recordChosen(hub, selection.provider, selection.account.id);
  const previousLead = role === 'lead' && selection.pinned_blocked ? { provider: thread.provider, cli: thread.cli, quota_pool: thread.quota_pool } : null;
  if (role === 'lead' && (!thread.provider || thread.assistant || thread.project_lead)) { thread.provider = selection.provider; thread.cli = cli; }
  let resolved;
  if (splitProvider(selection.provider) && validPool(selection.quota_pool)) {
    // Recheck the model placement chose on the target itself, just before the start.
    const effort = input.effort ?? selection.effort;
    const admission = await require('./agy-admission.js').resolveAntigravityAdmission(hub, {
      machine: thread.machine, account: selection.account.id, quota_pool: selection.quota_pool, slot: selection.slot,
      ...(selection.model ? { model: selection.model } : {}),
      ...(input.requireModelAvailable === true ? { requireModelAvailable: true } : {}),
      ...(effort != null ? { effort } : {}),
    });
    if (!admission.ok) {
      const wait = { provider: selection.provider, quota_pool: selection.quota_pool, until: new Date(Date.now() + 60000).toISOString(), reason: admission.reason, ...('blocked_until' in admission ? { blocked_until: admission.blocked_until } : {}), ...('retry_at' in admission ? { retry_at: admission.retry_at } : {}) };
      return { wait, selection: { ...selection, wait } };
    }
    selection.model = admission.model;
    selection.effort = admission.effort;
    if (admission.sign_in_generation) selection.sign_in_generation = admission.sign_in_generation;
    else delete selection.sign_in_generation;
    resolved = { model: admission.model, effort: admission.effort, slot: selection.slot };
  } else resolved = await resolveModel(hub, cli, role, input.tier, thread, selection.slot);
  const settings = await settingsStore.load(hub);
  // Worked out before the scouts, so they read the list this may refresh.
  const levels = role === 'sub-lead' ? await settingsStore.levelLines(hub, settings) : [];
  let scout;
  if (role === 'lead' || role === 'sub-lead') {
    scout = { light: await resolveScout(hub, selection.provider, settings.other_agents.scout), heavy: null };
    if (role === 'sub-lead') scout.heavy = await resolveScout(hub, selection.provider, settings.other_agents['scout-heavy']);
  }
  const layers = settingsStore.roleLayers(settings, role, thread.project, scout, selection.provider, false, { projectLead: thread.project_lead, assistant: Boolean(thread.assistant), multiRepo: isMultiRepoThread(thread) ? thread.multi_repo : undefined, levels, verification: !special(thread) && ['lead', 'sub-lead'].includes(role) ? settingsStore.effectiveVerification(thread, settings) : undefined });
  const sessionEffort = PROVIDERS[selection.provider].effort ? (splitProvider(selection.provider) && validPool(selection.quota_pool) ? (resolved.effort || null) : (input.effort || resolved.effort || null)) : null;
  if (previousLead) {
    thread.provider = selection.provider; thread.cli = cli;
    if (selection.quota_pool) thread.quota_pool = selection.quota_pool; else delete thread.quota_pool;
  }
  return { wait: null, selection, cli, resolved, settings, scout, levels, layers, sessionEffort, previousLead };
}

function buildStartBody(thread, session, placement, settings, input = {}) {
  const role = placement.role || session.role;
  const nativeStart = require('./start-problems').nativeStart(null, thread, role, { ...input, started_by: session.started_by, comparison_build: session.comparison_build || input.comparison_build, purpose: session.purpose || input.purpose });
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
    ...(connectors.byProvider(provider)?.settings?.compaction?.mode === 'launch' ? { compaction_limit: settings.compaction_limits?.[provider] ?? null } : {}),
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
  await require('./archive-confirmed.js').refuse(hub, thread.id, 'the start');
  await assertLaunchQuota(hub, thread.machine, body);
  onDispatch?.();
  return checkedBuildStart(body, await hub.call(thread.machine, '/v1/sessions', 'POST', body, START_TIMEOUT_MS).catch(error => { throw invalidateNativeProgram(hub, error); }));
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
  if (input.role !== 'lead' && require('./round-start.js').pending(thread)) throw refusal(409, 'a new round is starting');
  if (input.role !== 'lead' && require('./base-switch.js').preparing(thread)) throw refusal(409, require('./base-switch.js').refusal(thread));
  if (thread.project_lead) await projectLead.checkCurrent(hub, thread);
  // A frozen split dispatch is reconciled before anything is placed again.
  if (input._waiting?.unanswered_start && splitStart(input._waiting.unanswered_start.body) && input._waiting.unanswered_start.input) return resumeUnanswered(hub, thread, input._waiting);
  if (input.role !== 'lead' && !input._waiting?.unanswered_start) {
    await require('./branch-name.js').requireSettled(hub, thread);
    if (!thread.project_lead && !thread.assistant) {
      const branch = require('./branch-name.js').savedBranch(thread);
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
  if (await require('./archive-confirmed.js').closedNow(hub, thread.id) || require('./archive-confirmed.js').closed(thread)) throw refusal(409, 'this thread is archived');
  const role = input.role;
  if (!SESSION_ROLES.has(role)) throw refusal(400, 'unknown role');
  if (!thread.assistant) await settingsStore.projectAdmission(hub, thread.machine, thread.project);
  if (thread.project_lead) await projectLead.guard(hub, thread);
  require('./handoff.js').refuseFrozen(hub, thread);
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
  const roundSessions = require('./rounds.js').currentSessions(thread);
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
    if (role === 'lead') await require('./signin-requests.js').reconcileSelection(hub, thread, waiting, selection);
    await require('./start-problems.js').syncCard(hub, thread);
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
  await require('./start-problems.js').syncCard(hub, thread);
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
        require('./comparison-replacement.js').reserve(thread, thread.sessions.find(s => s.name === session.started_by), { binding: recovery.binding, child, request: input._recovery.request, custody: recovery.custody, stop: recovery.stop });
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
  const { diagnostic: launchDiagnostic } = require('./launch-admission.js');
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

// Reviewers and verifiers never post cards: the last assistant message of their turn is their
// report, delivered to the session that started them as their result (Spec "Cards").
async function deliverReport(hub, thread, target, payload) {
  if (!['reviewer', 'verifier', 'researcher'].includes(target.role) || !target.started_by || target.finished) return;
  const chat = require('./chat.js');
  let text = payload.structured_stop ? String(payload.verified_answer || '').trim() : connectors.manifest(target.cli)?.report?.useHookText !== false ? String(payload['last-assistant-message'] || payload.payload?.last_assistant_message || '').trim() : '';
  if (target.transport === 'native') {
    // Native report text is verified by the runner at settlement. Never fall
    // back to the last transcript entry, which may be progress from another turn.
    text = String(payload['last-assistant-message'] || '').trim();
    if (!text || payload.native_outcome !== 'completed') return;
  }
  if (!text && !payload.structured_stop && !require('./report-lookup.js').eligible(target, payload)) {
    const now = hub.reportNow || Date.now;
    const sleep = hub.reportSleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
    const deadline = now() + 4000;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) {
        if (deadline - now() < 750) break;
        await sleep(500);
      }
      const remaining = deadline - now();
      if (remaining <= 0) break;
      try {
        const raw = await chat.sessionTranscript(hub, thread, target, { strict: true, timeout: Math.min(attempt ? 1000 : 3000, remaining) });
        const report = connectors.hub(target.cli).readReport(raw, payload);
        text = report.text;
        if (report.settled) break;
      } catch { /* retry transient read failures within the recovery budget */ }
    }
  }
  if (!text) return;
  const planned = target.role === 'verifier' && target.comparison_build?.mode === 'comparison' && target.comparison_report;
  let comparisonResult;
  if (planned) {
    try {
      require('./comparison-replacement.js').guardSelection(thread, require('./comparison-results.js').binding(thread, target));
      comparisonResult = require('./comparison-workflow.js').selectVerifier(thread, target, thread.machine, { event_id: payload.delivery_id || target.name, report_text: text });
      if (/^VERDICT: BLOCKED\s*$/m.test(text)) target.outcome = 'blocked';
    } catch (error) {
      if (payload._matched_report) throw error;
      return;
    }
    const workflow = require('./comparison-workflow.js');
    if (comparisonResult && workflow.registration(thread, comparisonResult.binding.round_id, comparisonResult.id).historical) {
      target.finished = true;
      target._finished_at = new Date().toISOString();
      delete target._working_after_finish;
      target.owes_reply = false;
      quiet.reset(thread, target);
      return { historical: true };
    }
  }
  const commit = text.match(/^COMMIT:\s*([0-9a-f]{7,40})/m)?.[1];
  const card = addCard(
    thread,
    { kind: 'result', task: target.role, outcome: 'done', summary: text, ...(commit ? { commit } : {}) },
    { session: target.name, ...(comparisonResult ? { deliveryId: comparisonResult.id } : {}) },
  );
  if (planned) card._comparison_private_report = true;
  target.finished = true;
  target._finished_at = card.created_at;
  delete target._working_after_finish;
  target.owes_reply = false; quiet.reset(thread, target);
  let recipient = resolveLeadRecipient(thread, target.started_by);
  if (target.role === 'researcher') {
    const starter = thread.sessions.find(session => session.name === recipient);
    if (starter?.role === 'sub-lead' && !starter.live && !helperRecovery.terminal(starter)) {
      recipient = [...thread.sessions].reverse().find(session => session.role === 'sub-lead' && session.live && !planning.is(session))?.name || recipient;
    }
  }
  const rawReport = `[wc:from ${target.name}] result: ${text}${comparisonResult ? `\n\nComparison result ${comparisonResult.id} in cohort ${comparisonResult.binding.round_id}.` : ''}`;
  const deliveredReport = thread.project_lead
    ? require('./follow-through-publication.js').appendTrailer(thread, rawReport, { show: 'replies', ref: require('./follow-through-publication.js').newToken() })
    : rawReport;
  return enqueue(
    hub,
    thread,
    recipient,
    deliveredReport,
    'result',
    false,
    { save: false, deliver: false, onEnqueued: message => {
      message._helper_card_id = card.id;
      message._message_sender = { name: target.name, session_instance: target.session_instance || null };
      if (planned) message.private_comparison_report = true;
    } },
  );
}

// Settlement is deliberately separate from admission: the caller supplies the saved
// original identity, never a newly arrived completion or a transcript fallback.
async function settleMatchedReport(hub, thread, work, text) {
  const target = thread.sessions.find(s => s.name === work.session && s.attempt_id === work.binding.attempt_id);
  if (!target || target.finished) return false;
  try {
    const current = require('./comparison-results.js').binding(thread, target);
    if (!isDeepStrictEqual(current, work.binding)) return false;
    const result = await deliverReport(hub, thread, target, { delivery_id: work.event_id, 'last-assistant-message': text, _matched_report: true });
    if (result && !result.historical && typeof target.session_instance === 'string' && target.session_instance.length > 0
        && Number.isSafeInteger(target.pane_generation) && work.launch?.session_instance === target.session_instance
        && work.launch?.pane_generation === target.pane_generation) quiet.clear(thread, target, 'report', hub);
    if (result && !work.completion && !result.historical) {
      endTurn(target, new Date().toISOString());
      target.turn_ended = true;
      work.completion = true;
    }
    return Boolean(result);
  } catch { return false; }
}

// A session that has just become ready, with no first message of its own, has had no turn
// to end, so no turn-ended event will ever arrive to release its queue.
function markIdleIfFresh(target) {
  if (target.ready && target.turn_ended === undefined && target.first_message === false) {
    target.turn_ended = true;
    target.turn_ended_at = new Date().toISOString();
  }
}

function session(thread, name) {
  const found = thread.sessions.find((item) => item.name === name);
  if (!found) throw appError(404, 'session not found in thread');
  return found;
}

function restoreUnresolvedEntriesToOriginals(hub, thread, target) {
  if (!thread || !target?.queue?.length) return false;
  const threads = require('./threads.js');
  const preservedList = hub?._restartPreserved?.get(thread.id) || [];
  const originByEntryKey = new Map();
  for (const item of preservedList) {
    for (const entry of item.unresolved || []) {
      const key = entry.id || entry.submit_id;
      if (key) originByEntryKey.set(key, item.sessionName);
    }
  }
  const movedByOrigin = new Map();
  const kept = [];
  for (const entry of target.queue) {
    if (!leadInput.shouldPreserveOnEndedLead(entry, null)) {
      kept.push(entry);
      continue;
    }
    const key = entry.id || entry.submit_id;
    const owner = (entry._lead_input?.session && entry._lead_input.session !== target.name ? entry._lead_input.session : null)
      || (key && originByEntryKey.get(key) !== target.name ? originByEntryKey.get(key) : null);
    if (owner && (thread.sessions || []).some((s) => s.name === owner && s.role === 'lead' && !s.live)) {
      if (!movedByOrigin.has(owner)) movedByOrigin.set(owner, []);
      movedByOrigin.get(owner).push(entry);
    } else {
      kept.push(entry);
    }
  }
  if (!movedByOrigin.size) return false;
  target.queue = kept;
  thread.queues ||= {};
  thread.queues[target.name] = target.queue;
  for (const [owner, entries] of movedByOrigin) {
    const orig = (thread.sessions || []).find((s) => s.name === owner);
    if (!orig) continue;
    orig.queue ||= [];
    const seen = new Set(orig.queue.map((e) => e.id || e.submit_id).filter(Boolean));
    for (const entry of entries) {
      const k = entry.id || entry.submit_id;
      if (!k || !seen.has(k)) {
        orig.queue.push(entry);
        if (k) seen.add(k);
      }
    }
    thread.queues[orig.name] = orig.queue;
  }
  if (typeof threads.migrateEndedLeadQueues === 'function' || typeof threads.buildRestartContext === 'function') {
    refreshRestartContextEntry(hub, thread, target, { threads });
  }
  return true;
}

function refreshRestartContextEntry(hub, thread, target, { threads = require('./threads.js') } = {}) {
  const ctx = target?.queue?.[0];
  if (!ctx || (ctx.restart_context !== true && !(ctx.source === 'context' && /^\[wc:context import\]/.test(ctx.text || ''))) || ctx.submit_id || ctx._lead_input) return false;
  if (leadInput.hasUnresolvedOtherLead(thread, target.name)) return false;
  let by = null;
  try {
    const parsed = JSON.parse(String(ctx.text || '').replace(/^\[wc:context (?:restart|import)\] Thread state:\n/, ''));
    if (parsed?.by === 'assistant') by = 'assistant';
  } catch {}
  let nextText = null;
  if (typeof threads.buildRestartContext === 'function') {
    nextText = threads.buildRestartContext(thread, by, target.queue.slice(1));
  } else if (typeof threads.migrateEndedLeadQueues === 'function') {
    const tempTarget = { ...target, queue: target.queue.slice(1) };
    const tempThread = { ...thread, sessions: [tempTarget], queues: { [target.name]: tempTarget.queue } };
    nextText = threads.migrateEndedLeadQueues(hub, tempThread, tempTarget, by)?.context || null;
  }
  if (nextText && nextText !== ctx.text) {
    ctx.text = nextText;
    return true;
  }
  return false;
}

function isUnresolvedPinnedEntry(entry) {
  return Boolean(
    (entry?._message_start_submit && entry?.submit_id) || (leadInput.hasUnresolvedEntryReceipt(entry)
    && (entry?._lead_input?.protocol === 'enrolled' || entry?._lead_input?.protocol === 'legacy')),
  );
}

async function enqueue(hub, thread, name, text, source = 'app', first = false, { save = true, deliver: deliverNow = true, quiet: quietTag, about, autoGroup = false, restartContext = false, onEnqueued, followThrough: tracked, _entry } = {}) {
  const target = session(thread, name);
  if (require('./handoff.js').frozen(hub, thread)) return target;
  target.queue ||= [];
  if (_entry && target.queue.some(item => item.id === _entry.id)) return target;
  thread.queues ||= {};
  if (source !== REFUSAL_RECOVERY_SOURCE && source !== EMPTY_TURN_RECOVERY_SOURCE && source !== followThrough.SOURCE && quietTag !== 'agent') {
    dropUnpinnedRefusalFollowUps(thread, target);
    delete target._native_empty_turn_streak;
  }
  const message = _entry || { id: crypto.randomUUID(), text, source, at: new Date().toISOString(), ...(source === 'follow_update' ? { private: true } : {}), ...(quietTag ? { quiet: quietTag } : {}), ...(about ? { about } : {}), ...(autoGroup === true ? { auto_group: true } : {}), ...(restartContext === true ? { restart_context: true } : {}) };
  onEnqueued?.(message);
  if (source !== 'follow_update') {
    if (tracked) followThrough.prepare(message, { ...tracked, kind: tracked.first ? 'first' : 'card' });
    followThrough.continuation(thread, target, message);
    if (text === 'Continue.' && source === 'app') {
      const lastRun = thread._project_schedule_runs?.[target._follow_update_turn?.schedule_run_id];
      if (lastRun?.outcome === 'interrupted' && !lastRun.quiet) message.private = false;
    }
    require('./follow-through-consent.js').associate(thread, target, message);
  }
  // The thread list orders threads by when the user last wrote or pressed a card in them (see threads.js press), not by any activity.
  if (source === 'user') thread.user_at = message.at;
  if (first) {
    let lastPinnedIdx = -1;
    for (let i = target.queue.length - 1; i >= 0; i -= 1) {
      if (isUnresolvedPinnedEntry(target.queue[i])) {
        lastPinnedIdx = i;
        break;
      }
    }
    const minIndex = lastPinnedIdx + 1;
    let insertAt;
    if (restartContext) {
      insertAt = minIndex;
    } else {
      const rel = target.queue.slice(minIndex).findIndex((entry) => entry.restart_context !== true && !(source === 'app' && entry.send_now_priority === true));
      insertAt = rel < 0 ? -1 : minIndex + rel;
    }
    if (insertAt < 0) target.queue.push(message);
    else target.queue.splice(insertAt, 0, message);
  } else if (source !== 'follow_update') {
    const unreservedFollowIdx = target.queue.findIndex((entry) => entry.source === 'follow_update' && !entry.submit_id && !entry._lead_input);
    if (unreservedFollowIdx >= 0) target.queue.splice(unreservedFollowIdx, 0, message);
    else target.queue.push(message);
  } else target.queue.push(message);
  thread.queues[name] = target.queue;
  helperRecovery.capture(thread, target);
  if (restartContext) restoreUnresolvedEntriesToOriginals(hub, thread, target);
  if (save) await hub.save(thread);
  // Archive committed from another copy while this one was being prepared: the saved text went to the
  // archive history and nothing is delivered.
  if (deliverNow && !(await require('./archive-confirmed.js').closedNow(hub, thread.id))) await deliver(hub, thread, target);
  return target;
}

function needsRestartEndEvidence(target) {
  return Boolean(
    Number.isInteger(target.awaiting_turn_end_seq)
    || (target.queue || []).some((entry) => entry.restart_context === true && Boolean(entry.submit_id))
  );
}

function isCompacting(target) {
  if (!target.compacting) return false;
  if (Date.now() - Date.parse(target.compacting_since || 0) < COMPACT_HOLD_TIMEOUT_MS) return true;
  target.compacting = false;
  delete target.compacting_since;
  return false;
}
function held(target) {
  return Boolean(target.native_limit || isCompacting(target) || target.switching || target.recovery || target.pending_submit_reconcile || target.permission_open || target.needs_open || target.restart_hold || target.retain_queue || leadInput.hasUnsettledCompletionHold(null, target) || Number.isInteger(target.awaiting_turn_end_seq) || (target.limited_until && Date.parse(target.limited_until) > Date.now()));
}

function isLegacyAmbiguousHead(head) {
  return Boolean(
    head?._lead_input?.protocol === 'legacy'
    && head._lead_input.state !== 'no_effect'
    && head._lead_input.state !== 'unsent'
    && !head._managed_retry?.managed_ambiguous,
  );
}

function isDefiniteLegacyPreEffectError(error) {
  if (!error) return false;
  if (!error.status && (error.code === 'ECONNREFUSED' || error.cause?.code === 'ECONNREFUSED')) return true;
  if (error.status === 400 || error.status === 404 || error.status === 422) return true;
  if (error.status === 409) {
    const msg = error.message || '';
    return msg === 'session is compacting'
      || msg === 'session is enrolled in lead-input'
      || msg === 'thread is archiving'
      || msg === 'receipt finalized unsent';
  }
  return false;
}

// `midTurn` skips only the wait for the turn to end; a held or unready session still waits.
function deliveryBlockReason(hub, thread, target, midTurn = false, ignoreLimit = false, revalidatingSuccession = false, { head = target.queue?.[0], ignoreRetainQueue = false } = {}) {
  const hasAmbiguousRetry = Boolean(head?.submit_id && head._managed_retry?.ambiguous && head._managed_retry.session === target.name);
  const legacyAmbiguousHead = isLegacyAmbiguousHead(head);
  const foreignUnresolvedHead = Boolean(head?._lead_input?.session && head._lead_input.session !== target.name && leadInput.hasUnresolvedEntryReceipt(head));
  const hasRestartContextHold = Boolean(
    target.active_completion_hold?.is_restart_context === true
    || Object.values(target.active_turns || {}).some((rec) => rec?.is_restart_context === true),
  );
  const blockedByCompletionHold = Boolean(
    leadInput.hasUnsettledCompletionHold(thread, target)
    && (!midTurn || target.active_completion_hold?.ended_awaiting_completion || hasRestartContextHold),
  );
  const followDelivery = require('./project-follow-delivery.js');
  const blockedByFollowUpdate = head?.source === 'follow_update'
    ? (midTurn || followDelivery.blocksDelivery(hub, thread, target, head))
    : (Boolean(head) && followDelivery.blocksOrdinaryDelivery(hub, thread, target));
  if (require('./handoff.js').frozen(hub, thread)) return 'handoff.frozen';
  if (thread._archive_input_hold) return 'archive_input_hold';
  if (blockedByFollowUpdate) return 'follow_update';
  if (!revalidatingSuccession && succession.blocksDelivery(thread, target)) return 'succession';
  if (target.role === 'lead' && leadInput.hasUnresolvedOtherLead(thread, target.name)) return 'unresolved_other_lead';
  if (foreignUnresolvedHead) return 'foreign_unresolved_head';
  if (!target.live) return 'not_live';
  if (target._helper_stop_pending) return 'helper_stop_pending';
  if (!target.ready) return 'not_ready';
  if (!target.turn_ended && !midTurn) return 'turn_active';
  if (!midTurn && !head?.send_now_priority && target.prompt_hold) return 'prompt_hold';
  if (isCompacting(target)) return 'compacting';
  if (target._native_stop) return 'stopping';
  if (target.native_limit) return 'native_limit';
  if (target.switching) return 'switching';
  if (target.recovery) return 'recovery';
  if (target.pending_submit_reconcile) return 'pending_submit_reconcile';
  if (target.permission_open) return 'permission_open';
  if (target.needs_open) return 'needs_open';
  if (target.restart_hold) return 'restart_hold';
  if (target.retain_queue && !ignoreRetainQueue && !(midTurn && target._message_start_gate === target._message_start?.chain_id && target._message_start_gate)) return 'retain_queue';
  if (blockedByCompletionHold) return 'completion_hold';
  if (Number.isInteger(target.awaiting_turn_end_seq)) return 'awaiting_turn_end_seq';
  if (!ignoreLimit && target.limited_until && Date.parse(target.limited_until) > Date.now()) return 'limited_until';
  if (!midTurn && target.managed_turn_guard?.superseded && !hasAmbiguousRetry) return 'managed_turn_guard.superseded';
  if (!head) return 'no_head';
  if (legacyAmbiguousHead) return 'legacy_ambiguous_head';
  if (leadInput.isPermanentNoEffect(head._lead_input)) return 'lead_input.no_effect';
  if (head._lead_input?.state === 'queued') return 'lead_input.queued';
  return null;
}

function canDeliver(hub, thread, target, midTurn = false, ignoreLimit = false, revalidatingSuccession = false, { head = target.queue?.[0], ignoreRetainQueue = false } = {}) {
  return !deliveryBlockReason(hub, thread, target, midTurn, ignoreLimit, revalidatingSuccession, { head, ignoreRetainQueue });
}

function hasNativeUsageHold(target) {
  return target.transport === 'native' && target.native_limit?.key
    && !target.native_limit.authentication && !target.native_limit.context;
}

async function restoreNativeUsageDeadline(hub, thread, target) {
  if (!hasNativeUsageHold(target) || target.limited_until) return;
  const reading = splitProvider(target.provider) && target.quota_pool !== PHYSICAL_PROVIDER
    ? null : (await usage.readings(hub))[target.account];
  const at = target.native_limit.at;
  const resolved = reading ? await leadRecovery.resolveOrdinaryLimit(hub, target.account, { ...reading, quota_bucket: 'ordinary' }, Date.parse(at)) : {};
  target.limited_until = resolved.quotaBucket ? resolved.limitedUntil : new Date(Date.parse(at) + 3600000).toISOString();
  target.limit_observed_at = at;
  await hub.save(thread);
}

// Asking for room reads every sign-in on the machine, so a held agent asks once a minute, not every pass.
const LIMIT_ROOM_MS = 60_000;
const limitRoomAsked = new WeakMap();
function limitRoomDue(hub, thread, target) {
  if (!limitRoomAsked.has(hub)) limitRoomAsked.set(hub, new Map());
  const asked = limitRoomAsked.get(hub);
  const now = hub.now?.() ?? Date.now();
  for (const [key, at] of asked) if (at + LIMIT_ROOM_MS <= now) asked.delete(key);
  const key = `${thread.id} ${target.name} ${target.native_limit.key}`;
  if (asked.has(key)) return false;
  asked.set(key, now);
  return true;
}

async function checkNativeUsageHold(hub, thread, target) {
  if (require('./handoff.js').frozen(hub, thread) || thread._archive_input_hold) return;
  await restoreNativeUsageDeadline(hub, thread, target);
  if (await settleExpiredLimit(hub, thread, target)) return;
  if (target.recovery || target.pending_submit_reconcile
      || target._helper_stop_pending || (target.role === 'lead' && target._stall?.reason === 'limit')) return;
  if (target.role === 'lead' && (thread.active_lead && target.name !== thread.active_lead)) return;
  if (!limitRoomDue(hub, thread, target)) return;
  const selection = await replacementPlacement(hub, thread, target);
  if (!selection || selection.account.id === target.account) return;
  if (Date.parse(target.limited_until) <= (hub.now?.() ?? Date.now())) {
    await settleExpiredLimit(hub, thread, target);
    return;
  }
  if (target._stall?.reason !== 'limit') {
    await quiet.report(hub, thread, target, 'limit', { delivery: 'may_have_been_received' });
    await hub.save(thread);
  }
  if (target.role !== 'lead' && await quiet.stopStalled(hub, thread, target, { wait: false })) await hub.save(thread);
}

async function settleExpiredLimit(hub, thread, target, { deliver: deliverNow = false } = {}) {
  if (!target.live || target.recovery || !target.limited_until || !(Date.parse(target.limited_until) <= (hub.now?.() ?? Date.now()))) return false;
  if (require('./handoff.js').frozen(hub, thread)) return false;
  if (target.switching && target.limit_resume === false) return false;
  const nativeUsage = hasNativeUsageHold(target);
  delete target.limited_until;
  if (nativeUsage) {
    delete target.native_limit;
    if (target._stall?.reason === 'limit') quiet.clear(thread, target, 'turn', hub);
  }
  const resume = nativeUsage || target.limit_resume !== false;
  delete target.limit_resume;
  if (resume) await enqueue(hub, thread, target.name, 'Continue.', 'app', true, { save: true, deliver: deliverNow });
  else {
    // The held turn completed, so no later turn end will look at earlier unfinished requests.
    if (target.role === 'lead') followThrough.wake(hub, thread);
    await hub.save(thread);
    if (deliverNow) await deliver(hub, thread, target);
  }
  return true;
}

function isValidGeneration(value) {
  return typeof value === 'string' && value.length > 0;
}

function canRecover(hub, thread, target) {
  const hasRetainedTurn = Boolean(leadInput.hasUnsettledCompletionHold(thread, target));
  const blockedByHold = Boolean(
    isCompacting(target)
    || target.switching
    || target.recovery
    || target.pending_submit_reconcile
    || target.permission_open
    || target.needs_open
    || target.restart_hold
    || target.retain_queue
    || Number.isInteger(target.awaiting_turn_end_seq)
    || (target.limited_until && Date.parse(target.limited_until) > Date.now()),
  );
  return Boolean(
    isManagedTurnEligibleSession(thread, target)
    && !require('./handoff.js').frozen(hub, thread)
    && target.live
    && target.ready
    && target.turn_ended === false
    && isValidGeneration(target.managed_turn_generation)
    && !blockedByHold
    && (target.queue?.length || hasRetainedTurn || target.managed_turn_retry_generation === target.managed_turn_generation)
  );
}

async function recoverManagedTurn(hub, thread, target) {
  if (!canRecover(hub, thread, target)) return false;
  const gen = target.managed_turn_generation;
  let result;
  try {
    result = await hub.call(
      thread.machine,
      `/v1/managed-turns/${encodeURIComponent(target.name)}/recover`,
      'POST',
      { generation: gen },
      10_000,
    );
  } catch {
    return false;
  }
  const completion = result?.completion;
  if (!completion || !isValidGeneration(completion.delivery_id) || !Number.isInteger(completion.turn_end_seq)) return false;
  if (completion.type !== 'turn-ended' || completion.session !== target.name || completion.generation !== gen) return false;
  if (!target.live || !target.ready || target.turn_ended !== false || target.managed_turn_generation !== gen) return false;
  require('./delivery-status.js').captureCompletionProof(hub, thread, target, { seam: 'managed', completion });
  await event(hub, { ...completion, thread_id: thread.id }, new Date().toISOString(), { recovered: true, deliver: false, thread });
  return true;
}

// Ordinary enrolled submits made outside the thread lock. `inflight` holds the one job per thread
// between its saved reservation and its settlement, so another wake cannot send the same entry twice;
// `wakes` coalesces repeated wakes of a thread into one running pass.
const splitStates = new WeakMap();
const MAX_ORDINARY_WAKES = 32;
function splitState(hub) {
  let state = splitStates.get(hub);
  if (!state) { state = { inflight: new Map(), wakes: new Map() }; splitStates.set(hub, state); }
  return state;
}

function publishSubmission(thread, target, entry, record, text, show) {
  // Project leads and special/package leads do not participate in ordinary follow-through. Their automatic continuations still need a trailer.
  if (helperRecovery.privateEntry(entry)
      || (thread.project_lead && ((entry.source === 'app' && entry.text === 'Continue.') || entry.source === REFUSAL_RECOVERY_SOURCE || entry.source === EMPTY_TURN_RECOVERY_SOURCE))
      || ((thread.assistant || thread.package) && entry.source === EMPTY_TURN_RECOVERY_SOURCE)) {
    return require('./follow-through-publication.js').appendTrailer(thread, text, { show, ref: entry.submit_id });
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
  let submitted = next._lead_input?.text ?? require('./project-lead-attachments.js').deliveryText(next.text, next.attachments);
  let deliveredStyleVersion = next._lead_input?.style_version;
  if (!initializing && !isFollowUpdate && !next._lead_input && target.role === 'lead' && target.live) {
    const settings = await settingsStore.load(hub);
    const version = target.style_version ?? 0;
    if (version < settings.style_version) {
      submitted += `\n\n[wc:style]\nThis replaces any earlier writing style.\n${settingsStore.renderStyle(settings.style)}`;
      deliveredStyleVersion = settings.style_version;
    }
  }

  const now = new Date().toISOString();
  const safeTypingRefusal = (!next._lead_input && !next.submit_id) || next._lead_input?.typing_refusal === true;
  const isEnterOnlyRetry = next._lead_input?.state === 'buffered';
  if (isEnterOnlyRetry) {
    const time = hub.now?.() ?? Date.now();
    if (!require('./message-start.js').enterRetryDue(next._lead_input.enter_retry_started_at, next._lead_input.last_enter_only_at, time)) return false;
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
      const reserved = await require('./project-follow-delivery.js').reserveForDelivery(hub, thread, target, next);
      if (!reserved.ok) {
        await hub.save(thread);
        return false;
      }
      submitted = reserved.submitted;
      followUpdateDelegated = Boolean(reserved.follow_update_delegated);
      delegatedTargets = Array.isArray(reserved.delegated_targets) ? reserved.delegated_targets : [];
      scheduleRunId = reserved.schedule_run_id;
    } else if (!report) {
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
        : { follow_show: followThrough.publication(thread, target, next, { midTurn: sendNowMode }), follow_mid_turn: sendNowMode }),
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
      if (!await require('./project-follow-delivery.js').maySendPrepared(hub, thread, target, next)) {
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
  if (require('./archive-confirmed.js').closed(thread)) {
    await require('./archive-confirmed.js').provenUnsent(hub, thread.id, next.id);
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
      const archive = require('./archive-confirmed.js');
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
    } else if (thread.project_lead) {
      res = await settingsStore.withProjectDispatch(hub, thread.machine, thread.project, async () => {
        await projectLead.checkCurrent(hub, thread);
        return hub.call(thread.machine, route, 'POST', body, 10_000);
      });
    } else res = await hub.call(thread.machine, route, 'POST', body, 10_000);
  } catch (error) {
    if (initializing && await require('./archive-confirmed.js').closedNow(hub, thread.id)) return false;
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
    return require('./project-follow-delivery.js').applyEnrolledResponse(hub, thread, target, next, { res, error, safeTypingRefusal });
  }
  if (error) {
    if (!next._lead_input.report && ['typing_paused', 'typing_draft'].includes(error.code)) {
      if (safeTypingRefusal) { next._lead_input.state = 'no_effect'; next._lead_input.typing_refusal = true; }
      target.delivery_error = { text: error.message, code: error.code, at: new Date().toISOString() };
      await hub.save(thread);
      return false;
    }
    if (require('./typing-transfers.js').active(hub, thread.id, target.name)) return false;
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

  if (require('./typing-transfers.js').active(hub, thread.id, target.name)) return false;

  if (res?.terminal_transferred === true && res.id === next.submit_id) {
    if (require('./typing-transfers.js').hold(thread, target, next)) await hub.save(thread);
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
      if (res.turn_state !== 'ended' && quiet.watched(target) && !helperRecovery.privateEntry(next)) target.owes_reply = true;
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

// The saved reservation must still be exactly the one the job sent: same thread machine, session
// instance and pane, the same head entry and submit ID, and the same receipt state. Anything else
// (an archive, a restart, a hold, a new head) leaves the entry for its own reconciliation.
function splitFence(hub, fresh, job) {
  if (!fresh || fresh.archived || fresh._archive_input_hold || fresh.machine !== job.machine
      || require('./archive-confirmed.js').closed(fresh) || require('./handoff.js').frozen(hub, fresh)) return null;
  const target = fresh.sessions.find(item => item.name === job.name);
  if (!target || !target.live || target.restart_hold
      || (target.session_instance ?? null) !== job.fence.session_instance
      || (target.pane_generation ?? null) !== job.fence.pane_generation
      || (target.restart_attempt ?? null) !== job.fence.restart_attempt
      || (target.role === 'lead' && currentLiveLead(fresh)?.name !== target.name) || succession.blocksDelivery(fresh, target)) return null;
  const next = target.queue?.[0];
  const submitId = job.legacy ? job.fence.submit_id : job.body.id;
  if (!next || next.id !== job.fence.entry_id || next.submit_id !== submitId) return null;
  if (job.legacy) {
    if (next._lead_input?.protocol !== job.fence.protocol || next._lead_input?.state !== job.fence.state
        || (next._lead_input && next._lead_input.id !== submitId)) return null;
    const guard = target.managed_turn_guard;
    const sentGuard = job.legacy.request.guard;
    if (job.legacy.request.managedEligible
        && (guard?.generation !== sentGuard?.generation || guard?.delivery_id !== sentGuard?.delivery_id)) return null;
  } else if (next._lead_input?.id !== submitId || next._lead_input.protocol !== 'enrolled'
      || next._lead_input.state !== job.fence.state) return null;
  return { target, next };
}

// Make one collected ordinary submit with no thread lock held, then settle it under a fresh
// coordinated read. A pending or ambiguous outcome keeps the saved submit ID for the next retry.
async function runSplitJob(hub, job) {
  const state = splitState(hub);
  let outcome;
  const dispatch = async () => {
    if (job.legacy) return performLegacySubmit(hub, job.legacy.request);
    try { return { res: await hub.call(job.machine, job.route, 'POST', job.body, 10_000) }; }
    catch (error) { return { error }; }
  };
  let more = false, accepted = false;
  try {
    try {
      if (job.projectDispatch) {
        const started = await settingsStore.withProjectDispatch(hub, job.projectDispatch.machine, job.projectDispatch.project, async () => {
          const fresh = await hub.thread(job.threadId);
          if (!fresh.project_lead || fresh.machine !== job.projectDispatch.machine || fresh.project !== job.projectDispatch.project) {
            throw appError(409, 'project dispatch scope changed');
          }
          await projectLead.checkCurrent(hub, fresh);
          return { result: dispatch() };
        });
        outcome = await started.result;
      } else outcome = await dispatch();
    } catch (error) { outcome = { error }; }
    await hub.withCoordinatedThread(job.threadId, async () => {
      try {
        if (hub.closed) return;
        const fresh = await hub.thread(job.threadId);
        const found = splitFence(hub, fresh, job);
        if (!found) return;
        const applied = job.legacy
          ? await applyLegacyResult(hub, fresh, found.target, found.next, job.legacy.details, outcome, { split: true })
          : await applyEnrolledResult(hub, fresh, found.target, found.next, { initializing: false, sendNowMode: job.sendNowMode, safeTypingRefusal: job.safeTypingRefusal, ...outcome });
        accepted = Boolean(applied);
        more = Boolean(!job.manual && found.target.queue?.length && (applied
          || (job.body?.report && !found.next.submit_id && (found.target.turn_ended || found.target.queue[0] !== found.next))
          || (found.next.source === 'follow_update' && found.target.queue[0] !== found.next)));
      } finally { if (state.inflight.get(job.threadId) === job) state.inflight.delete(job.threadId); }
    });
  } finally { if (state.inflight.get(job.threadId) === job) state.inflight.delete(job.threadId); }
  if (more && !hub.closed) setImmediate(() => { if (!hub.closed) wakeOrdinary(hub, job.threadId, job.name).catch(() => {}); });
  else if (!hub.closed) setImmediate(() => { if (!hub.closed) require('./project-follow-delivery.js').schedule(hub, job.threadId); });
  return accepted;
}

function selectTurnInput(hub, thread, target) {
  return turnInput.select(hub, thread, target, { canDeliver, inFlight: splitState(hub).inflight.has(thread.id) });
}

async function collectTurnInput(hub, thread, target, split) {
  const input = selectTurnInput(hub, thread, target);
  if (!input) return false;
  if (input.notice) {
    if (await enrolledAccountLimit(hub, target)) return false;
    split.notices.push({ thread, name: target.name, body: input.notice });
  } else {
    const { entry, turnId, report } = input;
    if (!report) {
      target.queue.unshift(...target.queue.splice(target.queue.indexOf(entry), 1));
      (thread.queues ||= {})[target.name] = target.queue;
    }
    // The runner checks the committed native launch and turn before writing.
    await deliverEnrolled(hub, thread, target, entry, { midTurn: true, report, split, admissionStatus: {
      turn_id: turnId, session_instance: target.session_instance, pane_generation: target.pane_generation, account: target.account,
    } });
  }
  return true;
}

// Deliver on a fresh read. Repeated wakes join the running pass, which goes round again once.
function wakeOrdinary(hub, threadId, name) {
  const state = splitState(hub);
  const running = state.wakes.get(threadId);
  // A wake that joins a running pass returns at once: the pass picks its name up on the next round,
  // and the joiner's caller must not wait on another delivery's machine call.
  if (running) {
    running.names.add(name);
    running.again = true;
    return Promise.resolve();
  }
  if (state.wakes.size >= MAX_ORDINARY_WAKES) return Promise.resolve();
  const record = { names: new Set([name]), again: false, promise: null };
  state.wakes.set(threadId, record);
  record.promise = (async () => {
    try {
      while (!hub.closed) {
        record.again = false;
        const names = [...record.names];
        record.names.clear();
        const split = { jobs: [], notices: [] };
        try {
          // The plain thread lock, taken at once, as the event and message wakes always took it.
          await hub.withThread(threadId, async () => {
            const current = await hub.thread(threadId);
            if (current.archived) return;
            for (const wanted of names) {
              const recipient = current.sessions.find(item => item.name === wanted);
              if (!recipient) continue;
              if (!await collectTurnInput(hub, current, recipient, split)) await deliver(hub, current, recipient, { split });
            }
          });
        } catch { /* the periodic retry reaches it again */ }
        for (const notice of split.notices) turnInput.sendNotice(hub, notice.thread, notice.name, notice.body);
        for (const job of split.jobs) { record.job = job; await runSplitJob(hub, job).catch(() => {}); record.job = null; }
        if (record.retired || !record.again) break;
      }
    } finally { if (state.wakes.get(threadId) === record) state.wakes.delete(threadId); }
  })();
  return record.promise;
}

function isFollowUpdateDispatching(hub, thread, target, entry) {
  const job = splitState(hub).inflight.get(thread.id);
  return job?.name === target.name && job.fence.entry_id === entry.id
    && (job.legacy ? job.fence.submit_id : job.body.id) === entry.submit_id;
}

// A transferred exact attempt no longer owns the automatic dispatch slot. The old
// network reply remains fenced by splitFence and cannot settle the new queue head.
function releaseTransferred(hub, threadId, name, entry) {
  const state = splitState(hub);
  const job = state.inflight.get(threadId);
  if (!job || job.name !== name || job.fence.entry_id !== entry.id
      || (job.legacy ? job.fence.submit_id : job.body.id) !== entry.submit_id) return;
  state.inflight.delete(threadId);
  const wake = state.wakes.get(threadId);
  if (wake?.job === job) { wake.retired = true; state.wakes.delete(threadId); }
}

function retryHeadIdentity(thread, target, entry) {
  return [
    thread.machine, target.session_instance ?? null, target.pane_generation ?? null,
    target.restart_attempt ?? null, entry.submit_id ?? null,
  ];
}

// Retry only the requested head, sharing normal admission and split transport with queue wakes.
async function retryOrdinaryHead(hub, threadId, name, entryId, identity) {
  const split = { jobs: [] };
  await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const target = currentLiveLead(thread);
    const entry = target?.queue?.[0];
    if (target?.name !== name || entry?.id !== entryId || thread.archived
        || !isDeepStrictEqual(retryHeadIdentity(thread, target, entry), identity)) return;
    await deliver(hub, thread, target, { coordinated: true, split, expectedEntry: entryId });
  });
  for (const job of split.jobs) await runSplitJob(hub, job);
}

async function retryRosterReadiness(hub, threadId, token, name, entryId) {
  const before = await readSnapshotForWork(hub, threadId);
  if (!before || before.archived) return;
  const observedAt = Date.now();
  const listed = await hub.call(before.machine, '/v1/sessions', 'GET', undefined, 5000).catch(() => []);
  if (!Array.isArray(listed)) return;
  const remote = listed.find(item => item.name === name);
  const repaired = await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    if (thread.machine !== before.machine || thread.archived) return null;
    const action = require('./delivery-status.js').resolveRetry(hub, thread, token);
    if (!action.eligible || action.kind !== 'ready' || action.target.name !== name || action.entry.id !== entryId) return null;
    if (!recoverRosterReady(hub, thread, action.target, remote, observedAt)) return null;
    await hub.save(thread);
    return retryHeadIdentity(thread, action.target, action.entry);
  });
  if (repaired) await retryOrdinaryHead(hub, threadId, name, entryId, repaired);
}

async function deliverInitialization(hub, thread, target) {
  const gate = target.init_gate;
  if (gate?.state !== 'pending' || !gate.deadline_at || gate.stop_decision || thread.archived || thread._archive_input_hold
      || require('./handoff.js').frozen(hub, thread)) return;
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

async function filterDeliveryHead(hub, thread, target, midTurn = false) {
  if (target.queue?.some((entry) => entry.follow?.carried)) {
    target.queue = followThrough.firstLast(thread, target.queue);
    (thread.queues ||= {})[target.name] = target.queue;
  }
  let dropped = false;
  while (target.queue?.length) {
    const head = target.queue[0];
    const obsoleteGroup = thread.project_lead && head.auto_group === true && require('./project-lead.js').hasPendingUserDecision(thread);
    const invalidConsultation = head.source === 'consultation' && (!hub.consultations.has(head.request_id) || Date.now() >= head.deadline);
    const pinnedFollow = head._lead_input && head._lead_input.state !== 'no_effect' && leadInput.hasUnresolvedEntryReceipt(head);
    const staleFollow = head.source === followThrough.SOURCE && !pinnedFollow && !followThrough.mayDispatch(thread, target, head, { midTurn });
    const staleRefusal = head.source === REFUSAL_RECOVERY_SOURCE && !pinnedFollow && (
      midTurn || !target.live || target.finished || target._native_stop || target.restart_hold
      || succession.gateClosed(target) || thread.archived || thread._archive_input_hold
      || !head._refusal_origin
      || head._refusal_origin.session_instance !== target.session_instance
      || head._refusal_origin.pane_generation !== target.pane_generation
      || target.queue.some((entry) => entry !== head && isRealQueuedInput(entry))
    );
    const staleEmptyTurn = head.source === EMPTY_TURN_RECOVERY_SOURCE && !pinnedFollow && (
      midTurn || !target.live || target.finished || target._native_stop || target.restart_hold
      || succession.gateClosed(target) || thread.archived || thread._archive_input_hold
      || !head._empty_turn_origin
      || head._empty_turn_origin.session_instance !== target.session_instance
      || head._empty_turn_origin.pane_generation !== target.pane_generation
      || target.queue.some((entry) => entry !== head && isRealQueuedInput(entry))
    );
    const deferredUnreservedFollowUpdate = head.source === 'follow_update' && !head.submit_id && !head._lead_input
      && target.queue.some((entry) => entry.source !== 'follow_update');
    if (!obsoleteGroup && !invalidConsultation && !staleFollow && !staleRefusal && !staleEmptyTurn && !deferredUnreservedFollowUpdate) break;
    if (staleFollow) followThrough.drop(thread, head);
    target.queue.shift(); thread.queues[target.name] = target.queue; dropped = true;
    quiet.headLeft(thread, target, head, hub);
  }
  if (dropped) await hub.save(thread);
}

async function hasSuccessionWork(hub, thread, predecessor) {
  await filterDeliveryHead(hub, thread, predecessor);
  return predecessor.queue?.[0]?.source !== 'consultation'
    && canDeliver(hub, thread, predecessor, false, Boolean(succession.ownedLimit(thread, predecessor)), true);
}

const activeWatchCalls = new WeakMap();

function watchedRoute(target, operation, payload) {
  const base = `/v1/sessions/${encodeURIComponent(target.name)}/message-start/v1/${operation}`;
  return operation === 'status' ? `${base}?${new URLSearchParams(payload)}` : base;
}

async function messageStartCapability(hub, thread, target) {
  try {
    const result = await hub.call(thread.machine, watchedRoute(target, 'capability'), 'GET');
    if (result?.version !== 1 || typeof result.supported !== 'boolean'
      || typeof result.session_instance !== 'string' || !result.session_instance
      || !Number.isInteger(result.pane_generation) || result.pane_generation < 1
      || (target.session_instance && target.session_instance !== result.session_instance)
      || (target.pane_generation && target.pane_generation !== result.pane_generation)) return null;
    return result;
  } catch (error) {
    if (error.status === 404 && error.message === 'not found') return { supported: false };
    return null;
  }
}

function watchPolicy(hub) {
  return require('./message-start.js').create({
    now: () => hub.now?.() ?? Date.now(),
    save: thread => hub.save(thread),
    call: (thread, target, operation, input) => hub.call(thread.machine, watchedRoute(target, operation, input),
      operation === 'status' ? 'GET' : 'POST', operation === 'status' ? undefined : input, 5000),
    admit(thread, target, chain, attempt) {
      if (require('./typing-transfers.js').active(hub, thread.id, target.name)) return false;
      if (target.session_instance !== chain.session_instance || target.pane_generation !== attempt.payload.pane_generation
        || (!chain.first_delivered && target.queue?.[0]?.id !== chain.entry.id)) return false;
      const head = chain.first_delivered ? { id: chain.entry.id } : target.queue[0];
      return canDeliver(hub, thread, target, false, false, false, {
        head, ignoreRetainQueue: target._message_start_gate === chain.chain_id,
      });
    },
    async firstDelivery(thread, target, original, payload, evidence) {
      const index = (target.queue || []).findIndex(entry => entry.id === original.id);
      if (index !== -1) target.queue.splice(index, 1);
      applyFirstDeliveryEffects(thread, target, original, evidence.turn_state === 'ended', undefined);
      await recordDelivery(hub, thread, target, original, {
        submitted: payload.text, submitResult: evidence, show: followThrough.publication(thread, target, original),
        ended: evidence.turn_state === 'ended' ? 'done' : null, watch: true,
        watchLaunch: { session_instance: payload.session_instance, pane_generation: payload.pane_generation },
      });
    },
    provisional(_thread, target, _chain, attempt) {
      if (target.turn_ended && (!target.turn_ended_at || target.turn_ended_at < attempt.dispatched_at)) {
        target.turn_ended = false;
        target._message_start_busy = attempt.payload.attempt_id;
      }
    },
    releaseBusy: (_thread, target, _chain, attempt) => releaseWatchBusy(target, attempt),
    beginTurn(_thread, target, chain, attempt, evidence) {
      if (evidence.state === 'started' && target.live && target.session_instance === chain.session_instance
          && attempt.payload.pane_generation === target.pane_generation) quiet.clear(_thread, target, 'message', hub);
      releaseWatchBusy(target, attempt);
      if (!target.live || target.session_instance !== chain.session_instance || attempt.payload.pane_generation !== target.pane_generation
        || evidence.turn_state === 'ended'
        || (target.turn_ended_at && target.turn_ended_at >= attempt.dispatched_at)
        || (!target.turn_ended && target.turn_started_at && target.turn_started_at >= attempt.dispatched_at)) return;
      target.turn_ended = false;
      target.turn_started_at = attempt.dispatched_at || new Date().toISOString();
      beginTurn(target, target.turn_started_at);
    },
    blockedInitial(_thread, target, _chain, _attempt, evidence) {
      if (evidence.reason === 'not_ready') return;
      require('./delivery-checks.js').blocked(_thread, target,
        ['draft_not_empty', 'draft_mismatch'].includes(evidence.reason) ? 'draft' : 'unknown');
    },
    report: (thread, target, _chain, reason, detail) => quiet.report(hub, thread, target, reason, detail),
  });
}

function releaseWatchBusy(target, attempt) {
  if (target._message_start_busy !== attempt.payload.attempt_id) return;
  delete target._message_start_busy;
  if (!target.turn_started_at || target.turn_started_at < attempt.dispatched_at) target.turn_ended = true;
}

async function tickMessageStart(hub, thread, target) {
  const policy = watchPolicy(hub);
  const chain = policy.get(target);
  await policy.retryAcks(thread, target);
  if (!chain) return;
  if (chain.ack_pending) { await policy.acknowledge(thread, target); return; }
  const attempt = chain.attempts[chain.current];
  if (attempt.state !== 'reserved' || !target.live) {
    await policy.lookup(thread, target, { scan: true });
    if (chain.ack_pending) { await policy.acknowledge(thread, target); return; }
  }
  if (!target.live) return;
  if (chain.attempts[chain.current].state === 'reserved') await policy.reportDue(thread, target);
  await policy.bind(thread, target, target.pane_generation);
  let inflight = activeWatchCalls.get(hub);
  if (!inflight) { inflight = new Set(); activeWatchCalls.set(hub, inflight); }
  if (inflight.has(chain.chain_id)) return;
  const payload = await policy.prepareSubmit(thread, target);
  if (!payload) return;
  inflight.add(chain.chain_id);
  const request = new Promise(resolve => setImmediate(resolve)).then(async () => {
    let response;
    try { response = await hub.call(thread.machine, watchedRoute(target, 'submit'), 'POST', payload, 5000); } catch { /* use status after ambiguity */ }
    await hub.withThread(thread.id, async () => {
      const fresh = await hub.thread(thread.id);
      const current = fresh.sessions.find(item => item.name === target.name);
      if (current?._message_start?.chain_id !== payload.chain_id) return;
      if (current._message_start.ack_pending) { await policy.acknowledge(fresh, current); return; }
      if (!response || !await policy.settle(fresh, current, response)) await policy.failure(fresh, current);
      if (current._message_start?.ack_pending) await policy.acknowledge(fresh, current);
    });
  }).catch(() => {}).finally(() => { inflight.delete(chain.chain_id); hub.queueRetryRuns?.delete(request); });
  hub.queueRetryRuns?.add(request);
}

async function startWatchedDelivery(hub, thread, target, next, { managedEligible, coordinated, midTurn }) {
  if (target.role === 'lead' || managedEligible || midTurn || next.restart_context || next.send_now_priority
    || helperRecovery.privateEntry(next) || next.source === 'consultation' || next.submit_id || next._managed_retry || next._lead_input) return false;
  const capability = await messageStartCapability(hub, thread, target);
  if (!capability) return true;
  if (!capability.supported) return false;
  if (!coordinated && hub.scheduleBackground) {
    hub.scheduleBackground(`message-start:${thread.id}:${target.name}`, thread.id, async () => {
      const fresh = await hub.thread(thread.id);
      const current = fresh.sessions.find(item => item.name === target.name);
      if (current) await deliver(hub, fresh, current, { coordinated: true });
    });
    return true;
  }
  if (!canDeliver(hub, thread, target)) return true;
  const { session_instance: sessionInstance, pane_generation: paneGeneration } = capability;
  target.session_instance ??= sessionInstance;
  target.pane_generation ??= paneGeneration;
  next.id ||= crypto.randomUUID();
  next._message_start_submit = true;
  const chain = await watchPolicy(hub).reserve(thread, target, next, { sessionInstance, paneGeneration, sender: next._message_sender });
  if (chain) await tickMessageStart(hub, thread, target);
  return true;
}

async function deliver(hub, thread, target, { midTurn = false, successionOnly = false, skipSuccession = false, coordinated = false, split = null, expectedEntry = null } = {}) {
  if (thread.project_lead) { try { await projectLead.checkCurrent(hub, thread); } catch { return false; } }
  // Do not create a new reservation while a manual mutation is identifying the
  // attempts it may have transferred. The reconciliation completion wakes us.
  if (require('./typing-transfers.js').active(hub, thread.id, target.name)) return false;
  // Card and notice creators can call deliver while saving other thread state.
  // Wake the split path to dispatch active-turn input after that lock is released.
  if (!split && !midTurn && !successionOnly && target.transport === 'native' && target.turn_ended === false
      && target.queue?.some(entry => turnInput.isHelperReport(entry, thread))) {
    setImmediate(() => { if (!hub.closed) wakeOrdinary(hub, thread.id, target.name).catch(() => {}); });
  }
  if (!midTurn && !successionOnly && target._message_start && !target.queue?.[0]?.send_now_priority) return false;
  if (succession.blocksDelivery(thread, target) || target.queue?.[0]?.source === 'initialize') return false;
  const checkSuccession = !midTurn && !skipSuccession;
  const ignoreLimit = checkSuccession && Boolean(succession.ownedLimit(thread, target));
  const maySettleLimit = target.managed_turn_guard || target.limit_resume !== undefined;
  if (!successionOnly && !midTurn && maySettleLimit) {
    await settleExpiredLimit(hub, thread, target, { deliver: false });
  } else if (!successionOnly && maySettleLimit && await settleExpiredLimit(hub, thread, target, { deliver: false })) {
    return deliver(hub, thread, target, { midTurn: false });
  }
  if (!canDeliver(hub, thread, target, midTurn, ignoreLimit)) return false;
  const protectedLead = leadRecovery.isProtectedLead(target);
  await filterDeliveryHead(hub, thread, target, midTurn);
  const next = target.queue[0];
  if (expectedEntry && next?.id !== expectedEntry) return false;
  if (checkSuccession) {
    const queueDeliverable = next?.source !== 'consultation' && !(target.init_gate && next?.restart_context)
      && canDeliver(hub, thread, target, false, ignoreLimit);
    const reserved = await succession.tryReserve(hub, thread, target, { queueDeliverable, coordinated });
    if (reserved === 'coordinate') {
      setImmediate(() => {
        const queued = split && { jobs: [] };
        hub.withCoordinatedThread(thread.id, async () => {
          const fresh = await hub.thread(thread.id);
          const lead = currentLiveLead(fresh);
          if (lead?.name === target.name) {
            await deliver(hub, fresh, lead, { coordinated: true, successionOnly, split: queued, expectedEntry });
          }
        }).catch(() => {}).then(async () => {
          for (const job of queued?.jobs || []) await runSplitJob(hub, job).catch(() => {});
        });
      });
    }
    if (reserved) return false;
  }
  if (successionOnly || !canDeliver(hub, thread, target, midTurn)) return false;
  const pending = splitState(hub).inflight.get(thread.id);
  if (next.source !== 'consultation' && pending && (split || pending.name === target.name)) return false;
  const transfers = require('./typing-transfers.js');
  const admission = transfers.admittedAttempt(thread, target, next);
  if (admission && transfers.needsHold(admission, await transfers.queryAttempt(hub, admission))) {
    if (transfers.hold(thread, target, next)) await hub.save(thread);
    if (target.queue?.length) setImmediate(() => wakeOrdinary(hub, thread.id, target.name).catch(() => {}));
    return false;
  }
  // Newer input may start a turn only after the inheritance has been seen to end.
  if (target.inheriting && !midTurn) planning.adopt(hub, thread);
  if (next.restart_context && !next.submit_id && !next._lead_input) {
    refreshRestartContextEntry(hub, thread, target);
  }
  if (next.source === 'follow_update') {
    const followDelivery = require('./project-follow-delivery.js');
    if (!(Number(target.follow_update_protocol) >= followDelivery.PROTOCOL_VERSION)) return false;
    const proto = await followDelivery.checkMachineProtocol(hub, thread);
    if (!proto.ok) {
      if (proto.changed) await hub.save(thread);
      return false;
    }
  }
  const enrollable = next.source !== 'consultation' && leadInput.isEnrollableLead(thread, target);
  let pinLegacy = false;
  if (next._lead_input?.protocol === 'enrolled') {
    if (!enrollable) return false;
    const enrollment = await leadInput.ensureEnrollment(hub, thread, target, { isCompacting, admission: split?.status });
    if (enrollment.mode !== 'enrolled') return false;
    return deliverEnrolled(hub, thread, target, next, { midTurn, admissionStatus: enrollment.status || null, split });
  }
  if (enrollable && next._lead_input?.protocol === 'legacy' && midTurn) {
    return false;
  }
  if (enrollable && next._lead_input?.protocol !== 'legacy') {
    const enrollment = await leadInput.ensureEnrollment(hub, thread, target, { isCompacting, admission: split?.status });
    if (enrollment.mode === 'pending' || enrollment.mode === 'deferred') {
      return false;
    }
    if (enrollment.mode === 'legacy') {
      if (midTurn) {
        if (!canDeliver(hub, thread, target, false)) return false;
        midTurn = false;
      }
      pinLegacy = !next._lead_input;
    } else if (enrollment.mode === 'enrolled') {
      return deliverEnrolled(hub, thread, target, next, { midTurn, admissionStatus: enrollment.status || null, split });
    }
  }
  if (next.source === 'follow_update' && !next._lead_input) {
    pinLegacy = true;
  }
  const existingLegacyPin = next._lead_input?.protocol === 'legacy' ? next._lead_input : null;
  const guardedResume = target.hook_transport === 'structured-stop' && target.managed_turn_guard
    && next.source === 'app' && next.text === 'Continue.';
  const managedEligible = next.source !== 'follow_update' && !next.restart_context && !midTurn && (isManagedTurnEligibleSession(thread, target) || guardedResume);
  if (await startWatchedDelivery(hub, thread, target, next, { managedEligible, coordinated, midTurn })) return false;
  const retryState = next._managed_retry && next._managed_retry.session === target.name ? next._managed_retry : null;
  if (existingLegacyPin && existingLegacyPin.state !== 'no_effect' && existingLegacyPin.state !== 'unsent' && !retryState?.managed_ambiguous) {
    return false;
  }
  let backfilledLegacyPin = false;
  if (existingLegacyPin && existingLegacyPin.text === undefined) {
    if (retryState?.text !== undefined) {
      existingLegacyPin.text = retryState.text;
      if (retryState.style_version !== undefined) existingLegacyPin.style_version = retryState.style_version;
      backfilledLegacyPin = true;
    } else {
      return false;
    }
  }
  const savedPayload = existingLegacyPin ?? retryState;
  let submitted = savedPayload ? savedPayload.text : require('./project-lead-attachments.js').deliveryText(next.text, next.attachments);
  let deliveredStyleVersion = savedPayload ? savedPayload.style_version : undefined;
  if (!savedPayload && next.source !== 'consultation' && next.source !== 'follow_update' && target.role === 'lead' && target.live) {
    const settings = await settingsStore.load(hub);
    const version = target.style_version ?? 0;
    if (version < settings.style_version) {
      submitted += `\n\n[wc:style]\nThis replaces any earlier writing style.\n${settingsStore.renderStyle(settings.style)}`;
      deliveredStyleVersion = settings.style_version;
    }
  }
  if (midTurn && target.managed_turn_generation !== undefined) {
    delete target.managed_turn_generation;
    await hub.save(thread);
  }
  // Submission is the acknowledgement.  Do not discard a message or mark the session busy
  // until the machine accepted it; a transient service failure must leave it retryable.
  const hadSubmitId = Boolean(next.submit_id) && (!next._managed_retry || next._managed_retry.session === target.name);
  const wasLegacyNoEffect = existingLegacyPin?.state === 'no_effect';
  const hadAmbiguous = Boolean(
    retryState?.ambiguous
    || (hadSubmitId && !wasLegacyNoEffect),
  );
  const isFollowUpdate = next.source === 'follow_update';
  if (!hadSubmitId && !isFollowUpdate) {
    delete next._managed_retry;
    next.submit_id = crypto.randomUUID();
  }
  const cli = target.cli || cliOf(target.provider);
  const handoff = !special(thread) && next.attribution === 'project-lead' && next.handoff_operation_id
    && thread.project_lead_handoff_receipts?.[next.handoff_operation_id]?.message_id === next.id;
  const directProjectFile = thread.project_lead && !next.attribution;
  const deliveryMarker = !managedEligible && !thread.assistant && (directProjectFile || handoff) && target.role === 'lead'
    && next.source === 'user' && next.attachments?.length
    && next.attachments.every(item => item?.ref && item.file && typeof item.path === 'string' && item.path)
    && cli && connectors.hub(cli).fileDeliveryMarker;
  const priorDelivery = next._file_delivery;
  if (priorDelivery && (!deliveryMarker || priorDelivery.submit_id !== next.submit_id
    || priorDelivery.session !== target.name || priorDelivery.machine !== thread.machine
    || priorDelivery.thread !== thread.id || priorDelivery.entry_id !== next.id
    || priorDelivery.session_instance !== (target.session_instance ?? null))) return false;
  // A submit with an unknown legacy outcome must replay its original bytes.
  const reserveFileDelivery = deliveryMarker && !hadSubmitId;
  const correlation = reserveFileDelivery ? crypto.randomBytes(24).toString('hex') : null;
  const marker = correlation ? deliveryMarker(correlation) : '';
  if (marker) submitted += marker;
  const followRecord = isFollowUpdate ? null : followThrough.reserve(thread, target, next, { retrying: hadSubmitId, midTurn });
  const show = isFollowUpdate ? 'private' : followThrough.publication(thread, target, next, { midTurn });
  const unmarked = submitted;
  let followUpdateDelegated = Boolean(savedPayload?.follow_update_delegated);
  let delegatedTargets = Array.isArray(savedPayload?.delegated_targets) ? savedPayload.delegated_targets : [];
  let scheduleRunId = savedPayload?.schedule_run_id;
  if (priorDelivery) {
    submitted = priorDelivery.payload;
    deliveredStyleVersion = priorDelivery.style_version;
  } else if (isFollowUpdate && !savedPayload) {
    const reserved = await require('./project-follow-delivery.js').reserveForDelivery(hub, thread, target, next);
    if (!reserved.ok) {
      await hub.save(thread);
      return false;
    }
    submitted = reserved.submitted;
    followUpdateDelegated = Boolean(reserved.follow_update_delegated);
    delegatedTargets = Array.isArray(reserved.delegated_targets) ? reserved.delegated_targets : [];
    scheduleRunId = reserved.schedule_run_id;
  } else if (!savedPayload && next.submit_id) {
    submitted = publishSubmission(thread, target, next, followRecord, submitted, show);
  }
  const marked = priorDelivery?.marked ?? (Boolean(followRecord) || typeof next.private === 'boolean' || submitted !== unmarked);
  if (reserveFileDelivery) {
    next.raw_text ??= next.text;
    next._file_delivery = {
      thread: thread.id, machine: thread.machine, session: target.name,
      session_instance: target.session_instance ?? null, entry_id: next.id, submit_id: next.submit_id,
      correlation, payload: submitted, marked, style_version: deliveredStyleVersion,
    };
  }
  const submittedAt = new Date().toISOString();
  let legacyTransitionToDispatch = false;
  const now = new Date().toISOString();
  if (pinLegacy) {
    next._lead_input = {
      id: next.submit_id,
      protocol: 'legacy',
      machine: thread.machine,
      session: target.name,
      session_instance: target.session_instance ?? null,
      pane_generation: target.pane_generation ?? null,
      account: target.account ?? null,
      kind: next.source,
      intent: (midTurn || next.send_now_priority) ? 'send_now' : 'ordinary',
      ...(isFollowUpdate && followUpdateDelegated ? { follow_update_delegated: true, delegated_targets: delegatedTargets, ...(scheduleRunId ? { schedule_run_id: scheduleRunId } : {}) } : {}),
      text: submitted,
      ...(deliveredStyleVersion !== undefined ? { style_version: deliveredStyleVersion } : {}),
      entry_id: next.id,
      state: isFollowUpdate ? 'reserved' : 'possible_dispatch',
      reserved_at: now,
      dispatched_at: now,
    };
  } else if (existingLegacyPin) {
    existingLegacyPin.state = isFollowUpdate ? 'reserved' : 'possible_dispatch';
    delete existingLegacyPin.typing_refusal;
    existingLegacyPin.dispatched_at = now;
    legacyTransitionToDispatch = true;
  }
  const pinNotice = next.source === 'helper_recovery_notice' && next._helper_notice_dispatch?.id !== next.submit_id;
  if (pinNotice) next._helper_notice_dispatch = helperRecovery.dispatchCoordinates(thread, target, next);
  const splitOrdinary = split && (split.manual || (!midTurn && !next.send_now_priority)) && !next.restart_context
    && next.source !== 'consultation' && (target.role !== 'lead' || currentLiveLead(thread)?.name === target.name);
  if (pinNotice || reserveFileDelivery || (splitOrdinary && !hadSubmitId) || (marked && next.source !== 'consultation') || pinLegacy || legacyTransitionToDispatch || backfilledLegacyPin || (!hadSubmitId && (protectedLead || (!special(thread) && target.role === 'lead') || next.restart_context) && next.source !== 'consultation')) await hub.save(thread);
  const guard = managedEligible && target.managed_turn_guard
    ? { generation: target.managed_turn_guard.generation, delivery_id: target.managed_turn_guard.delivery_id }
    : undefined;
  const details = {
    submitted, deliveredStyleVersion, hadSubmitId, hadAmbiguous, managedEligible,
    protectedLead, midTurn, marked, followRecord, show, submittedAt,
  };
  const request = {
    id: next.submit_id, name: target.name, machine: thread.machine,
    text: submitted, guard, midTurn,
    managedEligible, managedAmbiguous: retryState?.managed_ambiguous,
    restartContext: next.restart_context,
    ...(isFollowUpdate ? {
      followUpdate: true,
      ...(next._lead_input?.follow_update_delegated ? { follow_update_delegated: true } : {}),
      session_instance: target.session_instance ?? null,
      pane_generation: target.pane_generation ?? null,
      account: target.account ?? null,
    } : {}),
  };
  if (splitOrdinary) {
    const job = {
      threadId: thread.id, machine: thread.machine, name: target.name, legacy: { request, details },
      projectDispatch: thread.project_lead ? { machine: thread.machine, project: thread.project } : null,
      fence: {
        submit_id: next.submit_id, entry_id: next.id,
        session_instance: target.session_instance ?? null, pane_generation: target.pane_generation ?? null,
        restart_attempt: target.restart_attempt ?? null, protocol: next._lead_input?.protocol,
        state: next._lead_input?.state,
      },
    };
    splitState(hub).inflight.set(thread.id, job);
    split.jobs.push(job);
    return false;
  }
  let outcome;
  if (next.source === 'consultation') {
    const payload = { text: submitted, submit_id: next.submit_id, ...(midTurn ? { mid_turn: true } : {}) };
    try {
      const result = await require('./consultation.js').submit(hub, thread, target, next, payload);
      if (result === null) {
        target.queue.shift(); thread.queues[target.name] = target.queue;
        quiet.headLeft(thread, target, next, hub);
        await hub.save(thread);
        return deliver(hub, thread, target, { midTurn });
      }
      outcome = { submitResult: result };
    } catch (error) { outcome = { error }; }
  } else if (thread.project_lead) {
    outcome = await settingsStore.withProjectDispatch(hub, thread.machine, thread.project, async () => {
      try { await projectLead.checkCurrent(hub, thread); } catch (error) { return { error }; }
      return performLegacySubmit(hub, request);
    });
  } else outcome = await performLegacySubmit(hub, request);
  return applyLegacyResult(hub, thread, target, next, details, outcome, { split: false });
}

async function performLegacySubmit(hub, request) {
  const { name, machine, text, id, guard, midTurn, managedEligible, managedAmbiguous, restartContext, followUpdate, session_instance, pane_generation, account } = request;
  const stem = encodeURIComponent(name);
  let usedLegacyFallback = false;
  try {
    if (followUpdate) {
      const payload = {
        submit_id: id,
        text,
        follow_update: true,
        ...(request.follow_update_delegated ? { follow_update_delegated: true } : {}),
        session_instance: session_instance ?? null,
        pane_generation: pane_generation ?? null,
        account: account ?? null,
      };
      const submitResult = await hub.call(machine, `/v1/sessions/${stem}/submit`, 'POST', payload, 10_000);
      return { submitResult };
    }
    if (managedEligible) {
      try {
        const submitResult = await hub.call(machine, `/v1/managed-turns/${stem}/submit`, 'POST', { text, submit_id: id, ...(guard ? { guard } : {}) }, 10_000);
        return { submitResult };
      } catch (error) {
        const canFallback = !guard && !managedAmbiguous && (
          (error.status === 404 && error.message === 'not found')
          || (error.status === 501 && error.message === 'managed turns unsupported')
        );
        if (!canFallback) throw error;
        usedLegacyFallback = true;
      }
    }
    const payload = {
      text, submit_id: id, ...(restartContext ? { restart_context: true } : {}), ...(midTurn ? { mid_turn: true } : {}),
    };
    const submitResult = await hub.call(machine, `/v1/sessions/${stem}/submit`, 'POST', payload, 10_000);
    return { submitResult, usedLegacyFallback };
  } catch (error) { return { error, usedLegacyFallback }; }
}

async function applyLegacyResult(hub, thread, target, next, details, outcome, { split }) {
  if (next.source === 'follow_update') {
    return require('./project-follow-delivery.js').applyLegacyResponse(hub, thread, target, next, outcome);
  }
  const { submitted, deliveredStyleVersion, hadSubmitId, hadAmbiguous, managedEligible,
    protectedLead, midTurn, marked, followRecord, show, submittedAt } = details;
  const { submitResult, error, usedLegacyFallback = false } = outcome;
  if (require('./typing-transfers.js').active(hub, thread.id, target.name)
      && !['typing_paused', 'typing_draft'].includes(error?.code)) return false;
  let alreadyHandled = false;
  if (submitResult?.submission?.terminal_transferred === true && submitResult.submission.id === next.submit_id) {
    if (require('./typing-transfers.js').hold(thread, target, next)) await hub.save(thread);
    return true;
  }
  if (error) {
    if (!hadAmbiguous && [400, 404].includes(error.status) && helperRecovery.refused(thread, target, next)) {
      await hub.save(thread);
      return false;
    }
    if (['typing_paused', 'typing_draft'].includes(error.code)) {
      if (hadAmbiguous) {
        target.delivery_error = { text: error.message, code: error.code, at: new Date().toISOString() };
        await hub.save(thread);
        return false;
      }
      next._lead_input ||= { id: next.submit_id, protocol: 'legacy', machine: thread.machine,
        session: target.name, session_instance: target.session_instance ?? null,
        pane_generation: target.pane_generation ?? null, kind: next.source, text: submitted,
        ...(deliveredStyleVersion !== undefined ? { style_version: deliveredStyleVersion } : {}), entry_id: next.id };
      next._lead_input.state = 'no_effect'; next._lead_input.typing_refusal = true;
      target.delivery_error = { text: error.message, code: error.code, at: new Date().toISOString() };
      await hub.save(thread);
      return false;
    }
    const initialRefusedConn = !error.status && (error.code === 'ECONNREFUSED' || error.cause?.code === 'ECONNREFUSED');
    if (error.status === 409 && error.message?.includes('session is compacting')) {
      if (!hadSubmitId && !hadAmbiguous) leadInput.clearEntryReservation(next, { preservePriority: true });
      else if (!hadAmbiguous && next._lead_input?.protocol === 'legacy') {
        next._lead_input.state = 'no_effect';
        next._lead_input.reason = error.message;
      }
      target.compacting = true;
      target.compacting_since = new Date().toISOString();
      delete target.managed_turn_generation;
      delete target.delivery_error;
      await hub.save(thread);
      return false;
    }
    if (error.status === 409 && error.message?.includes('finalized unsent')) {
      leadInput.clearEntryReservation(next, { preservePriority: Boolean(next.send_now_priority) });
      await hub.save(thread);
      return false;
    }
    if (managedEligible) {
      const guardTempBlocked = error.status === 409 && error.message === 'managed turn guard temporarily blocked';
      const guardSuperseded = error.status === 409 && error.message === 'managed turn guard superseded';
      if (guardSuperseded && target.managed_turn_guard) {
        target.managed_turn_guard.superseded = true;
      }
      if (usedLegacyFallback) {
        if (isDefiniteLegacyPreEffectError(error) && !hadAmbiguous) {
          if (initialRefusedConn && !hadSubmitId) {
            leadInput.clearEntryReservation(next, { preservePriority: true });
          } else if (next._lead_input?.protocol === 'legacy') {
            next._lead_input.state = 'no_effect';
            next._lead_input.reason = error.message || 'refused';
          }
        } else {
          next._managed_retry = {
            session: target.name,
            text: submitted,
            ...(deliveredStyleVersion !== undefined ? { style_version: deliveredStyleVersion } : {}),
            ambiguous: true,
          };
        }
      } else {
        const definiteRefusal = initialRefusedConn
          || guardTempBlocked
          || guardSuperseded
          || error.status === 400
          || error.status === 404;
        if (definiteRefusal) {
          if (!hadSubmitId && !hadAmbiguous) {
            leadInput.clearEntryReservation(next, { preservePriority: true });
          } else if (!hadAmbiguous && next._lead_input?.protocol === 'legacy') {
            next._lead_input.state = 'no_effect';
            next._lead_input.reason = error.message || 'refused';
          }
        } else {
          next._managed_retry = {
            session: target.name,
            text: submitted,
            ...(deliveredStyleVersion !== undefined ? { style_version: deliveredStyleVersion } : {}),
            ambiguous: true,
            managed_ambiguous: true,
          };
        }
      }
    } else if (next._lead_input?.protocol === 'legacy') {
      if (isDefiniteLegacyPreEffectError(error) && !hadAmbiguous) {
        if (initialRefusedConn && !hadSubmitId) {
          leadInput.clearEntryReservation(next, { preservePriority: true });
        } else if (!hadSubmitId && !next.restart_context && protectedLead && error.status >= 400 && error.status < 500) {
          leadInput.clearEntryReservation(next, { preservePriority: true });
        } else {
          next._lead_input.state = 'no_effect';
          next._lead_input.reason = error.message || 'refused';
        }
      }
    } else if (next.source !== 'consultation' && !hadSubmitId && (initialRefusedConn || (!next.restart_context && protectedLead && error.status >= 400 && error.status < 500))) {
      leadInput.clearEntryReservation(next, { preservePriority: true });
    }
    target.delivery_error = { text: error.message || String(error), at: new Date().toISOString() };
    await hub.save(thread);
    return false;
  }
  if (managedEligible) {
    const result = submitResult;
    if (result?.hook_transport === 'structured-stop') target.hook_transport = result.hook_transport;
    if (target.hook_transport === 'structured-stop' && next._managed_retry?.ambiguous && isValidGeneration(result?.generation)) target.managed_turn_retry_generation = result.generation;
    delete next._managed_retry;
    delete target.managed_turn_guard;
    if (!usedLegacyFallback && Number.isInteger(result?.turn_end_seq)) {
      target.min_turn_end_seq = Math.max(target.min_turn_end_seq || 0, result.turn_end_seq);
    }
    if (!usedLegacyFallback && isValidGeneration(result?.generation)) {
      if (Array.isArray(target.handled_managed_generations) && target.handled_managed_generations.includes(result.generation)) {
        alreadyHandled = true;
      } else if (target.hook_transport === 'structured-stop' || !['done', 'aborted'].includes(result.submission?.state)) {
        target.managed_turn_generation = result.generation;
      }
    } else {
      delete target.managed_turn_generation;
    }
  } else if (midTurn && Number.isInteger(submitResult?.turn_end_seq)) {
    target.min_turn_end_seq = Math.max(target.min_turn_end_seq || 0, submitResult.turn_end_seq);
  }
  target.queue.shift();
  const receipt = protectedLead && next.source !== 'consultation' ? submitResult?.submission : null;
  if (target.applied_structured_submit_ids?.includes(next.submit_id)) alreadyHandled = true;
  const terminalReceipt = target.hook_transport !== 'structured-stop' && receipt?.id === next.submit_id && ['done', 'aborted'].includes(receipt.state);
  if (terminalReceipt) {
    if (target.active_submit_id === receipt.id) delete target.active_submit_id;
  } else if (receipt?.id && (target.hook_transport !== 'structured-stop' || !alreadyHandled)) {
    target.active_submit_id = receipt.id;
  }
  applyFirstDeliveryEffects(thread, target, next, alreadyHandled || terminalReceipt, deliveredStyleVersion);
  if (!midTurn && target.role === 'lead') quiet.idleStart(target, next);
  const hasStartBaseline = Number.isInteger(submitResult?.turn_start_seq);
  if (next.restart_context && hasStartBaseline) {
    target.min_turn_end_seq = Math.max(Number.isInteger(target.min_turn_end_seq) ? target.min_turn_end_seq : -Infinity, submitResult.turn_start_seq);
    target.restart_context_min_turn_end_seq = Math.max(Number.isInteger(target.restart_context_min_turn_end_seq) ? target.restart_context_min_turn_end_seq : -Infinity, submitResult.turn_start_seq);
  }
  const hasEndBoundary = Number.isInteger(submitResult?.turn_end_seq) && (!hasStartBaseline || submitResult.turn_end_seq > submitResult.turn_start_seq);
  const endMatched = hasEndBoundary && (
    (Number.isInteger(target.min_turn_end_seq) && submitResult.turn_end_seq <= target.min_turn_end_seq)
    || (Array.isArray(target.applied_turn_end_seqs) && target.applied_turn_end_seqs.includes(submitResult.turn_end_seq))
  );
  const alreadyEndedRestart = Boolean(
    next.restart_context
    && (
      target.applied_restart_submit_id === next.submit_id
      || submitResult?.turn_ended === true
      || hasEndBoundary
    )
  );
  if (next.restart_context) {
    target.applied_restart_submit_id = next.submit_id;
    if (alreadyEndedRestart) {
      delete target.awaiting_restart_context_start_seq;
      if (hasEndBoundary) {
        if (endMatched) {
          target.min_turn_end_seq = Math.max(Number.isInteger(target.min_turn_end_seq) ? target.min_turn_end_seq : -Infinity, submitResult.turn_end_seq);
          target.restart_context_min_turn_end_seq = Math.max(Number.isInteger(target.restart_context_min_turn_end_seq) ? target.restart_context_min_turn_end_seq : -Infinity, submitResult.turn_end_seq);
        } else {
          target.awaiting_turn_end_seq = submitResult.turn_end_seq;
        }
      }
    } else if (hasStartBaseline) {
      target.awaiting_restart_context_start_seq = submitResult.turn_start_seq;
    }
    if (!needsRestartEndEvidence(target)) delete target.applied_turn_end_seqs;
  }
  if (terminalReceipt) {
    if (!target.active_submit_id) {
      target.turn_ended_at = new Date().toISOString();
      endTurn(target, target.turn_ended_at);
      target.turn_ended = true;
    }
  } else if (!alreadyHandled && !alreadyEndedRestart) {
    target.turn_ended = false;
    target.turn_started_at = new Date().toISOString();
    beginTurn(target, target.turn_started_at);
    if (next._lead_input?.protocol === 'legacy' && !midTurn) {
      target.legacy_completion_hold = {
        submit_id: next.submit_id,
        ...(Number.isInteger(submitResult?.turn_start_seq) ? { start_seq: submitResult.turn_start_seq } : {}),
        ...(Number.isInteger(target.applied_turn_end_seq) ? { prior_seq: target.applied_turn_end_seq } : {}),
        ...(target.pane_generation != null ? { pane_generation: target.pane_generation } : {}),
      };
    }
  }
  await recordDelivery(hub, thread, target, next, {
    submitted, submitResult, midTurn, show, marked, protectedLead, followRecord,
    ended: terminalReceipt ? (receipt.state === 'aborted' ? 'aborted' : 'done') : (alreadyHandled || alreadyEndedRestart) ? 'done' : null,
    submittedAt,
  });
  await hub.save(thread);
  if (!split && alreadyHandled && canDeliver(hub, thread, target, midTurn)) {
    await deliver(hub, thread, target, { midTurn });
  }
  return true;
}

function applyFirstDeliveryEffects(thread, target, next, ended, deliveredStyleVersion) {
  require('./peer-log.js').received(thread, next);
  if (!ended && quiet.watched(target) && !helperRecovery.privateEntry(next)) target.owes_reply = true;
  if (target.role === 'designer' && target.finished && next.source === 'session') {
    const reopen = Object.hasOwn(next, DESIGNER_FEEDBACK_MARKER)
      ? next[DESIGNER_FEEDBACK_MARKER] === true
      : Boolean(target.started_by && next.text.startsWith(`[wc:from ${target.started_by}] `));
    if (reopen) target.finished = false;
  }
  if (!ended && target.finished) target._working_after_finish = true;
  delete target.awaiting_answer;
  delete target.quiet_check_at;
  if (next.quiet === 'starter') { const about = thread.sessions.find(s => s.name === next.about); if (about) about.quiet_starter_at = new Date().toISOString(); }
  if (deliveredStyleVersion !== undefined) target.style_version = deliveredStyleVersion;
}

async function recordDelivery(hub, thread, target, next, {
  submitted, submitResult, midTurn = false, show, marked, protectedLead, followRecord, ended, submittedAt, watch = false, watchLaunch,
}) {
  if (!watch || (watchLaunch?.session_instance === target.session_instance && watchLaunch?.pane_generation === target.pane_generation)) {
    quiet.clear(thread, target, 'queue', hub);
  }
  delete target.delivery_error;
  thread.queues ||= {};
  thread.queues[target.name] = target.queue;
  followThrough.delivered(hub, thread, target, next, submitResult, { midTurn, show, ended });
  if (target.role === 'lead') {
    noteVisibility(target, submittedAt);
    if (next.source && next.source !== 'consultation') target._last_turn_source = next.source;
    if (['user', 'card'].includes(next.source)) require('./project-follow-delivery.js').clearTurnAuthority(target);
    else require('./project-follow-delivery.js').markPlacingTurn(target, next);
  }
  thread.sent ||= [];
  helperRecovery.accepted(thread, target, next);
  if (!helperRecovery.privateEntry(next) && !next.private_comparison_report && next.source !== 'consultation' && next.source !== followThrough.SOURCE && next.source !== 'follow_update' && next.source !== REFUSAL_RECOVERY_SOURCE && next.source !== EMPTY_TURN_RECOVERY_SOURCE) {
    if (submitResult?.transcript_record && next.submit_id) {
      leadInput.recordTranscriptCoordinate(thread, next.submit_id, submitResult.transcript_record);
    }
    thread.sent.push({
      to: target.name,
      text: next._file_delivery ? next.text : marked ? followThrough.strip(submitted) : submitted,
      ...(followRecord ? { follow_id: followRecord.id } : {}),
      ...(typeof next.private === 'boolean' ? { private: next.private } : {}),
      source: next.source,
      at: new Date().toISOString(),
      ...(next.id ? { queue_id: next.id } : {}),
      ...((!watch && (protectedLead || next.submit_id)) ? { submit_id: next.submit_id } : {}),
      ...(submitResult?.transcript_record ? { transcript_record: submitResult.transcript_record } : {}),
      ...(next.private_secret_notice ? { private_secret_notice: true } : {}),
      ...require('./project-lead-attachments.js').sentMetadata(next),
    });
  }
  const trimmed = thread.sent.splice(0, Math.max(0, thread.sent.length - 500));
  if (trimmed.length) thread.sent_spilled = true;
  await hub.appendSent(thread, trimmed);
}

function isTakeBackableUserEntry(entry, thread) {
  return Boolean(
    entry
    && entry.source === 'user'
    && !entry.attribution
    && !entry.handoff_operation_id
    && ((thread && (thread.project_lead || Array.isArray(entry.attachments) || typeof entry.raw_text === 'string')) || !/^\[wc:(?:assistant|project-lead)\](?:\s|$)/.test(String(entry.text || ''))),
  );
}

async function takeBack(hub, thread, { id, at, ack }) {
  if (thread.project_lead) await projectLead.checkCurrent(hub, thread);
  if (thread.archived) throw appError(409, 'thread is archived');
  if (thread.project_lead) {
    await require('./settings.js').projectAdmission(hub, thread.machine, thread.project);
    await projectLead.guard(hub, thread);
  }
  const msgId = typeof id === 'string' && id.trim() ? id.trim() : '';
  const msgAt = typeof at === 'string' && at.trim() ? at.trim() : '';
  if (!msgId && !msgAt) throw appError(400, 'missing message id or timestamp');
  if (thread.project_lead && msgId) {
    const recoveryMap = thread._take_back_recovery;
    const recovery = recoveryMap && typeof recoveryMap === 'object' && !Array.isArray(recoveryMap) && Object.hasOwn(recoveryMap, msgId)
      ? recoveryMap[msgId]
      : null;
    if (ack === true) {
      if (recovery) {
        delete recoveryMap[msgId];
        await hub.save(thread);
      }
      return { acknowledged: true };
    }
    if (recovery) return { taken_back: true, text: recovery.text, attachments: require('./project-lead-attachments.js').publicAttachments(recovery.attachments) };
    if ((thread.taken_back || []).some(entry => entry.id === msgId)) return { disposition: 'already_taken_back' };
  }
  if (require('./typing-transfers.js').matches(thread, msgId, msgAt)) throw appError(409, 'this message may already have been sent to the lead');
  const leads = [...thread.sessions].reverse().filter(s => s.role === 'lead');
  for (const lead of [...leads.filter(s => s.live), ...leads.filter(s => !s.live)]) {
    if (require('./typing-transfers.js').active(hub, thread.id, lead.name)) throw appError(409, 'terminal input is being reconciled');
    const index = (lead.queue || []).findIndex(item => isTakeBackableUserEntry(item, thread) && (msgId ? item.id === msgId : item.at === msgAt));
    if (index < 0) continue;
    const candidate = lead.queue[index];
    if (candidate.submit_id && !refusedBeforeTypingWrite(candidate)) {
      const canFinalizeEnrolled = candidate._lead_input?.protocol === 'enrolled' || lead._lead_input_enrollment?.state === 'committed';
      const alreadyFinal = leadInput.isPermanentNoEffect(candidate._lead_input) || candidate._lead_input?.state === 'unsent';
      if (!alreadyFinal) {
        if (!canFinalizeEnrolled) throw appError(409, 'this message may already have been sent to the lead');
        let finalized;
        try {
          finalized = await leadInput.finalizeReceipt(hub, thread, lead, candidate.submit_id, candidate._lead_input || {});
        } catch {
          throw appError(409, 'this message may already have been sent to the lead');
        }
        const disp = finalized?.disposition;
        if (disp === 'accepted') {
          await leadInput.settleAcceptedEntry(hub, thread, lead, candidate, {
            submitted: candidate._lead_input?.text ?? candidate.text,
            deliveredStyleVersion: candidate._lead_input?.style_version,
            turnId: finalized.turn_id || null,
            turnState: finalized.turn_state || null,
            transcriptRecord: finalized.transcript_record || null,
          });
          await hub.save(thread);
          if (thread.project_lead && msgId) return { disposition: 'delivered' };
          throw appError(409, 'this message may already have been sent to the lead');
        }
        if (!['unsent', 'no_effect', 'absent'].includes(disp)) {
          throw appError(409, 'this message may already have been sent to the lead');
        }
      }
    }
    const [removed] = lead.queue.splice(index, 1);
    if (index === 0 || lead._stall?.head) quiet.headLeft(thread, lead, removed, hub);
    thread.queues ||= {};
    thread.queues[lead.name] = lead.queue;
    thread.taken_back = [...(thread.taken_back || []), { id: removed.id || null, at: removed.at, taken_back_at: new Date().toISOString() }].slice(-50);
    if (thread.project_lead) {
      const recovery = { text: removed.text, attachments: Array.isArray(removed.attachments) ? removed.attachments : [] };
      thread._take_back_recovery ||= {};
      if (removed.id) {
        Object.defineProperty(thread._take_back_recovery, removed.id, {
          value: recovery,
          writable: true,
          enumerable: true,
          configurable: true,
        });
      }
      await hub.save(thread);
      return { taken_back: true, text: recovery.text, attachments: require('./project-lead-attachments.js').publicAttachments(recovery.attachments) };
    }
    await hub.save(thread);
    return { taken_back: true, text: removed.text };
  }
  if (thread.project_lead && msgId) {
    if (leads.some(lead => (lead.queue || []).some(entry => entry.id === msgId))) throw appError(409, 'this message cannot be taken back');
    return { disposition: (thread.sent || []).some(entry => entry.queue_id === msgId) ? 'delivered' : 'missing' };
  }
  throw appError(404, 'message is no longer queued');
}

// The user's "Send now" on one of their queued messages: it goes to the lead at once instead of
// at the turn's end. Both CLIs take input typed mid-turn and read it at their next step, so
// the message joins the running turn rather than interrupting it.
// Save priority first. Status reads and submits run without the thread lock. Recheck
// the exact queue head and launch on every re-entry, including after restart context.
async function requestSendNow(hub, id, at, { background = false } = {}) {
  const plan = await hub.withThread(id, async () => {
    const thread = await hub.thread(id);
    require('./handoff.js').refuseFrozen(hub, thread);
    return prioritize(hub, thread, at);
  });
  if (!plan) return false;
  const execute = async () => {
    for (const entry of plan.entries) {
      if (hub.closed) return false;
      const split = { jobs: [], manual: true };
      if (plan.enrollable) {
        try { split.status = { value: await leadInput.fetchAdmissionStatus(hub, plan, plan) }; }
        catch (error) { split.status = { error }; }
      }
      const result = await hub.withThread(id, async () => {
        const thread = await hub.thread(id);
        const lead = currentLiveLead(thread);
        if (thread.archived || thread._archive_input_hold || require('./handoff.js').frozen(hub, thread)
            || thread.machine !== plan.machine || !lead || lead.name !== plan.name
            || lead.session_instance !== plan.session_instance || lead.pane_generation !== plan.pane_generation
            || lead.restart_attempt !== plan.restart_attempt || lead.account !== plan.account
            || lead.queue?.[0]?.id !== entry || splitState(hub).inflight.has(id)
            || require('./live-restart.js').isSendNowBlocked(thread, lead)
            || require('./project-follow-delivery.js').blocksSendNow(thread, lead)) return false;
        return deliver(hub, thread, lead, { midTurn: true, split, expectedEntry: entry });
      });
      const job = split.jobs[0];
      if (job) job.manual = true;
      if (!(job ? await runSplitJob(hub, job) : result)) return false;
    }
    return true;
  };
  if (!background) return execute();
  hub.trackDelivery(execute);
  return { queued: true };
}

// For internal callers that already own the thread lock.
async function sendNow(hub, thread, at) {
  const plan = await prioritize(hub, thread, at);
  if (!plan) return false;
  for (const expectedEntry of plan.entries) {
    if (!await deliver(hub, thread, currentLiveLead(thread), { midTurn: true, expectedEntry })) return false;
  }
  return true;
}

async function prioritize(hub, thread, at) {
  if (thread.project_lead) await projectLead.checkCurrent(hub, thread);
  if (require('./typing-transfers.js').matches(thread, '', at)) throw appError(409, 'this message may already have been sent to the lead');
  const lead = currentLiveLead(thread);
  if (!lead) throw appError(409, 'no live lead');
  if (require('./typing-transfers.js').active(hub, thread.id, lead.name)) throw appError(409, 'terminal input is being reconciled');
  if (succession.blocksDelivery(thread, lead)) throw appError(409, 'cannot send now during lead succession');
  if (require('./live-restart.js').isSendNowBlocked(thread, lead)) throw appError(409, 'cannot send now while restart is in progress');
  if (require('./project-follow-delivery.js').blocksSendNow(thread, lead)) {
    throw appError(409, 'cannot send now while a thread update is active or unresolved');
  }
  const index = (lead.queue || []).findIndex((item) => item.source === 'user' && item.at === at);
  if (index < 0) throw appError(404, 'message is no longer queued');
  const hasOtherUnresolvedPinned = (lead.queue || []).some(
    (entry, idx) => idx !== index && isUnresolvedPinnedEntry(entry),
  );
  if (hasOtherUnresolvedPinned) {
    throw appError(409, 'an unresolved message already owns the next dispatch');
  }
  if (isUnresolvedPinnedEntry(lead.queue[index]) && lead.queue[index]._lead_input?.protocol === 'legacy') {
    return false;
  }
  const blockedForSendNow = Boolean(
    isCompacting(lead)
    || lead.native_limit || lead._native_stop
    || lead.switching
    || lead.recovery
    || lead.pending_submit_reconcile
    || lead.permission_open
    || lead.needs_open
    || lead.restart_hold
    || lead.retain_queue
    || lead.active_completion_hold?.ended_awaiting_completion
    || Number.isInteger(lead.awaiting_turn_end_seq)
    || (lead.limited_until && Date.parse(lead.limited_until) > Date.now()),
  );
  if (!lead.ready || blockedForSendNow) throw appError(409, 'the lead cannot take a message right now');
  if (splitState(hub).inflight.has(thread.id)) return false;
  const targetEntry = lead.queue[index];
  targetEntry.send_now_priority = true;
  if (targetEntry._lead_input) delete targetEntry._lead_input.last_enter_only_at;
  targetEntry.send_now_at ||= new Date().toISOString();
  if (!targetEntry._send_now_boundary && lead.active_completion_hold?.turn_id) {
    targetEntry._send_now_boundary = { turn_id: lead.active_completion_hold.turn_id };
  }
  const restartIndex = thread.project_lead ? lead.queue.findIndex((item) => item.source === 'context' && item.text.startsWith('[wc:context restart]')) : -1;
  if (restartIndex >= 0 && restartIndex < index) {
    const [userMsg] = lead.queue.splice(index, 1);
    const [restartEntry] = lead.queue.splice(restartIndex, 1);
    lead.queue.unshift(restartEntry, userMsg);
  } else lead.queue.unshift(...lead.queue.splice(index, 1));
  thread.queues ||= {};
  thread.queues[lead.name] = lead.queue;
  await hub.save(thread);
  return {
    machine: thread.machine, name: lead.name, session_instance: lead.session_instance,
    pane_generation: lead.pane_generation, restart_attempt: lead.restart_attempt, account: lead.account,
    enrollable: leadInput.isEnrollableLead(thread, lead),
    entries: lead.queue.slice(0, lead.queue.indexOf(targetEntry) + 1).map(item => item.id),
  };
}

const CARRY_ON = '[wc:context switch] Your account hit its usage limit, so this conversation was moved to another account. Carry on from where you stopped.';
async function restoreSwitchLimit(hub, target, account) {
  const reading = (await usage.readings(hub))[account];
  if (reading?.limited_until) target.limited_until = reading.limited_until;
}
async function rollbackOrdinarySwitch(hub, thread, target, fallbackFrom, receivedAt) {
  const last = target.switches?.at(-1);
  const from = target.switching?.from || fallbackFrom || (last?.to === target.switching?.to ? last.from : target.account);
  const swDowngrade = target.switching?.downgrade_evidence;
  target.account = from;
  delete target.switching;
  if (swDowngrade && leadRecovery.isProtectedLead(target)) {
    const retryAt = swDowngrade.retry_at || (await leadRecovery.resolveOrdinaryLimit(hub, from, swDowngrade.reading)).limitedUntil;
    await leadRecovery.beginHold(hub, thread, target, {
      source: from,
      since: swDowngrade.at || receivedAt || new Date().toISOString(),
      generation: swDowngrade.generation ?? target.pane_generation ?? null,
      effort: swDowngrade.effort ?? target.source_effort ?? target.effort ?? null,
      retryAt,
      reassessDestination: false,
    });
  } else {
    await restoreSwitchLimit(hub, target, from);
  }
}
async function requestSwitch(hub, threadId, name, switchId, from, account, request) {
  await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const target = thread.sessions.find(s => s.name === name);
    if (!target || target.switching?.id !== switchId) return;
    if (succession.blocksDelivery(thread, target)) {
      await rollbackOrdinarySwitch(hub, thread, target, from);
      await hub.save(thread);
      return;
    }
    let accepted = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (thread.project_lead && (!target.live || !await projectLead.isOn(hub))) break;
      try { await hub.call(request.machine, `/v1/sessions/${encodeURIComponent(name)}/switch`, 'POST', request.body); accepted = true; break; }
      catch (error) { if (error.status || attempt === 2) break; await new Promise(resolve => setTimeout(resolve, 2000)); }
    }
    if (accepted) {
      target.account = account.id;
      (target.switches ||= []).push({ from, to: account.id, at: target.switching.at });
      await usage.recordChosen(hub, target.provider, account.id);
    } else {
      await rollbackOrdinarySwitch(hub, thread, target, from);
    }
    await hub.save(thread);
  });
}
async function requestCompact(hub, threadId, name, turnEndedAt, machine) {
  let accepted = false;
  try {
    await hub.call(machine, `/v1/sessions/${encodeURIComponent(name)}/compact`, 'POST', {}, 15_000);
    accepted = true;
  } catch (error) {
    accepted = error.status === 409 && error.message?.includes('session is compacting');
  }
  await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const target = thread.sessions.find(s => s.name === name);
    if (!target) return;
    if (accepted) {
      target.last_compacted_turn_at = turnEndedAt;
      delete target.managed_turn_generation;
    } else {
      target.compacting = false;
      delete target.compacting_since;
    }
    await hub.save(thread);
    if (!accepted) await deliver(hub, thread, target);
  });
}
// The machine submits the initial prompt itself, before the hub owns any submit ID.
function hasUntrackedStartupTurn(target) {
  return target.first_message === true && target.turn_ended !== true && Boolean(target.turn_started_at)
    && !target.active_submit_id && !target.active_completion_hold && !target.legacy_completion_hold
    && !target.managed_turn_generation && !Object.keys(target.active_turns || {}).length
    && (target.turns || []).length <= 1 && !(target.turns || []).some(turn => turn.ended_at);
}

function matchesStartupCompletion(target, payload) {
  return payload.type === 'turn-ended' && payload.turn_end_seq === 1 && hasUntrackedStartupTurn(target)
    && typeof target.session_instance === 'string' && payload.session_instance === target.session_instance
    && Number.isInteger(target.pane_generation) && payload.pane_generation === target.pane_generation;
}

async function event(hub, payload, receivedAt = new Date().toISOString(), { recovered = false, deliver: shouldDeliver = true, deferDelivery = false, thread: loadedThread = null, skipDefer = false, skipFollowBoundary = false, receiptResult = false, receiptSubmitId = null, settlingEntryId = null, settlingEntrySource = null, skipRecoveryStage = false, authenticateMachine = null } = {}) {
  const thread = loadedThread || await hub.thread(payload.thread_id);
  const requiresRecoveryAuthority = authenticateMachine && (payload.report_lookup !== undefined || payload.type === 'verifier-report-unresolved'
    || thread.comparison_rounds?.some(round => round.slots?.some(slot => slot._recovery?.state === 'pending' && slot._recovery.child.name === payload.session)));
  if (requiresRecoveryAuthority) {
    const machine = await authenticateMachine();
    if (!machine || machine !== thread.machine) throw appError(403, 'comparison machine authority required');
  }
  thread.delivered_ids ||= [];
  if (payload.type === 'message-start-verdict') {
    if (!authenticateMachine || await authenticateMachine() !== thread.machine) throw appError(403, 'message-start machine authority required');
    const owner = (thread.sessions || []).find(item => item.name === payload.session);
    if (owner) {
      const policy = watchPolicy(hub);
      if (await policy.settle(thread, owner, payload, { event: true }) && owner._message_start?.ack_pending) {
        await policy.acknowledge(thread, owner);
      }
    }
    return { ok: true };
  }
  if (payload.delivery_id && thread.delivered_ids.includes(payload.delivery_id)) {
    const isPromptEvent = (payload.type === 'prompt' && payload.notification_type === 'permission_prompt')
      || payload.type === 'prompt-cleared'
      || payload.type === 'permission-cleared';
    if (isPromptEvent) {
      const existingTarget = (thread.sessions || []).find((s) => s.name === payload.session);
      const { result, changed } = leadInput.resolveDuplicatePromptEvent(thread, existingTarget, payload);
      if (changed) await hub.save(thread);
      return result;
    }
    return { ok: true, duplicate: true };
  }
  const target = session(thread, payload.session);
  // Startup notifications can outlive a confirmed stop in the machine spool.
  if (payload.type === 'ready' && target.live === false && ['ended', 'stopped'].includes(target.status)
      && !target.restart_hold && !target.switching) return { ok: true, ignored: 'session ended' };
  if (payload.native_outcome && (target.transport !== 'native' || target.session_instance !== payload.session_instance
      || target.pane_generation !== payload.pane_generation || target.account !== payload.account)) {
    // A replacement can finish before the launch response. Keep its event
    // in the durable machine spool until we can check the admitted identity.
    if (!skipRecoveryStage && requiresRecoveryAuthority && target.comparison_report && !target.launch_confirmed
        && thread.comparison_rounds?.some(r => r.slots.some(slot => slot._recovery?.state === 'pending'
          && slot._recovery.child.name === target.name && slot._recovery.child.attempt_id === target.attempt_id)))
      throw appError(503, 'waiting for native verifier launch receipt');
    // A role can finish while the caller still has only a start reservation.
    // Retry delivery after admission, when the exact instance can be checked.
    if (!target.launch_confirmed && !target.session_instance && payload.account === target.account
        && (target.status === 'starting' || target.unanswered_start?.body?.name === target.name))
      throw appError(503, 'waiting for native launch receipt');
    return { ok: true, ignored: 'stale native launch' };
  }
  if (target.transport === 'native' && target.role === 'verifier' && target.comparison_report
      && payload.native_outcome === 'completed'
      && (!target._native_verifier_turn || payload.receipt_turn_id !== target._native_verifier_turn))
    return { ok: true, ignored: 'stale native verifier turn' };
  if (!skipRecoveryStage && target.comparison_report) {
    const slot = thread.comparison_rounds?.find(r => r.id === target.comparison_report.round_id)?.slots?.find(s => s.slot === target.comparison_report.slot);
    const entry = [slot?._recovery, ...(slot?._recovery_history || [])].find(r => r?.child.name === target.name && r.child.attempt_id === target.attempt_id);
    if (entry && entry.state !== 'started') {
      if (entry.state === 'pending' && (payload.type === 'turn-ended' || payload.type === 'verifier-report-unresolved')) {
        const binding = require('./comparison-results.js').binding(thread, target);
        if (payload.type === 'verifier-report-unresolved' && (!isDeepStrictEqual(payload.binding, binding) || !payload.report_lookup?.event_id || payload.delivery_id === payload.report_lookup.event_id)) return { ok: true, ignored: 'invalid recovery event' };
        if (payload.type === 'turn-ended' && payload.report_lookup && payload.report_lookup.event_id !== payload.delivery_id) return { ok: true, ignored: 'invalid recovery event' };
        const other = entry.completion || entry.unresolved;
        if (other?.session_instance && payload.session_instance && other.session_instance !== payload.session_instance) return { ok: true, ignored: 'invalid recovery instance' };
        require('./comparison-replacement.js').stage(thread, { binding, machine: thread.machine, kind: payload.type === 'turn-ended' ? 'completion' : 'unresolved', event: payload });
        await hub.save(thread);
      }
      return { ok: true, ignored: 'recovery launch not admitted' };
    }
  }
  if (payload.type === 'verifier-report-unresolved') {
    if (!require('./report-lookup.js').eligible(target, payload)) return { ok: true, ignored: 'ineligible' };
    try { require('./report-lookup.js').admit(thread, target, payload, true); } catch { return { ok: true, ignored: 'invalid' }; }
    if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
    await hub.save(thread);
    return { ok: true };
  }
  const reservedReport = (thread._report_lookup_work || []).find(x => x.session === target.name && x.binding.attempt_id === target.attempt_id);
  if (reservedReport && ['turn-ended', 'turn_ended', 'turn ended'].includes(payload.type)
      && require('./report-lookup.js').eligible(target, payload)
      && payload.delivery_id !== reservedReport.event_id) return { ok: true, ignored: 'reserved report identity' };
  // After a confirmed Archive a late callback is evidence only: terminal turn/step/context evidence is
  // kept, but no ready event, delivery or follow-up work comes of it.
  if (require('./archive-confirmed.js').closed(thread)) {
    if (['ready', 'switch-failed'].includes(payload.type)) {
      if (payload.delivery_id) { thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500); await hub.save(thread); }
      return { ok: true, ignored: 'archived' };
    }
    shouldDeliver = false;
    const archivedId = payload.submission?.id || payload.submit_id;
    const archivedEntry = (thread._archived_queue || []).find(item => item.submit_id === archivedId && item.session === target.name);
    const admission = archivedEntry?._typing_admission;
    const typingReceipt = admission && !archivedEntry.terminal_transferred
      ? await require('./typing-transfers.js').queryAttempt(hub, admission) : null;
    if (require('./archive-confirmed.js').lateEvidence(thread, payload, typingReceipt)) await hub.save(thread);
  }
  if (payload.type === 'idle' || payload.type === 'idle-blocked') {
    return require('./delivery-checks.js').verdict(hub, thread, target, payload, {
      held,
      end: () => event(hub, {
        type: 'turn-ended', session: payload.session, thread_id: payload.thread_id,
        pane_generation: payload.pane_generation, delivery_id: payload.delivery_id, end_reason: 'idle',
        ...(payload.session_instance !== undefined ? { session_instance: payload.session_instance } : {}),
        ...(Number.isInteger(payload.context_tokens) ? { context_tokens: payload.context_tokens } : {}),
        ...(target.active_submit_id ? { submission: { id: target.active_submit_id, state: 'done' } } : {}),
      }, receivedAt, { thread, deliver: shouldDeliver, deferDelivery }),
      deliver: () => {
        if (!shouldDeliver || !target.queue?.length) return;
        if (deferDelivery) {
          setImmediate(() => {
            if (hub.closed) return;
            wakeOrdinary(hub, thread.id, target.name).catch(() => {});
          });
          return;
        }
        return deliver(hub, thread, target);
      },
    });
  }
  if (await succession.candidateEvent(hub, thread, target, payload)
      || await succession.gatedEvent(hub, thread, target, payload)) return { ok: true };
  const endedRestartIdentity = require('./live-restart.js').isEndedRestartIdentity(thread, target.name);
  if ((target.live || target.restart_hold) && !endedRestartIdentity) target.launch_confirmed = true;
  if (payload.type === 'internal_agent') {
    // Invalid, stale and duplicate evidence is accepted and ignored so delivery never wedges.
    require('./internal-agents.js').ingest(target, payload);
    if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
    await hub.save(thread);
    return { ok: true };
  }
  if (payload.type === 'step' || payload.type === 'context') {
    await activityEvent(hub, thread, target, payload);
    if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
    await hub.save(thread);
    return { ok: true };
  }
  const deliveryTargets = new Set();
  const type = payload.type;
  const structured = payload.structured_stop === true;
  recovered ||= structured && payload.recovered === true;
  const turnEnded = ['turn-ended', 'turn_ended', 'turn ended'].includes(type);
  const idleBackstopEnd = turnEnded && payload.end_reason === 'idle';
  const lateIdleEnd = turnEnded && !idleBackstopEnd && target.turn_end_reason === 'idle' && (!target.turn_started_at || Date.parse(target.turn_started_at) <= Date.parse(target.idle_ended_at));
  const hasContextTokens = Number.isInteger(payload.context_tokens);
  const isTurnHook = ['turn-ended', 'turn_ended', 'turn ended', 'turn-failed', 'limit-hit'].includes(type);
  const staleStartupLaunch = target.first_message === true && (target.status === 'starting' || target.roster_ready_pending)
    && typeof target.session_instance === 'string' && typeof payload.session_instance === 'string'
    && payload.session_instance !== target.session_instance;
  // The bridge and its spool can report one completion in either order. Only the
  // first sequence can witness the initial turn before readiness is observed.
  const laterStartupSequence = target.role === 'lead' && !target.ready && target.status === 'starting'
    && turnEnded && Number.isInteger(payload.turn_end_seq) && payload.turn_end_seq > 1
    && typeof target.session_instance === 'string' && payload.session_instance === target.session_instance
    && hasUntrackedStartupTurn(target);
  if (isTurnHook && (staleStartupLaunch || laterStartupSequence)) {
    if (payload.delivery_id) {
      thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
      await hub.save(thread);
    }
    return { ok: true };
  }
  const matchesTrackedTurn = leadInput.matchesTrackedTurn(target, payload);
  const matchesHoldTurn = Boolean(
    (target.active_completion_hold
      && payload.receipt_turn_id
      && target.active_completion_hold.turn_id === payload.receipt_turn_id)
    || matchesTrackedTurn,
  );
  const matchesActiveSubmission = Boolean(
    target.active_submit_id
    && payload.submission?.id === target.active_submit_id,
  );
  const startupCompletion = target.live && !endedRestartIdentity && !thread.archived && matchesStartupCompletion(target, payload);
  // Readiness alone is not completion. A roster-recovered turn needs either an
  // exact tracked input or the machine's first completion for the initial prompt.
  if (isTurnHook && target.roster_ready_pending
      && (target.session_instance !== target.roster_ready_pending.session_instance
          || payload.pane_generation !== target.roster_ready_pending.pane_generation
          || !(startupCompletion || matchesHoldTurn || matchesActiveSubmission
            || (structured && isValidGeneration(target.managed_turn_generation)
              && payload.generation === target.managed_turn_generation)))) return { ok: true };
  if (
    isTurnHook
    && !skipDefer
    && leadInput.hasUnresolvedEnrolledReceipt(thread, target)
    && !matchesActiveSubmission
    && !matchesHoldTurn
    && !(succession.gateClosed(target) && (type === 'limit-hit' || payload.limited_until || payload.reading?.limited_until))
  ) {
    leadInput.deferCompletionEvent(thread, payload, receivedAt);
    await hub.save(thread);
    return { ok: true, deferred: true };
  }
  const nativeUsageLimit = type === 'turn-failed' && target.transport === 'native'
    && payload.native_outcome === 'failed' && payload.native_limit === true
    && !payload.native_auth_failed && !payload.native_context_failed;
  if (nativeUsageLimit && (!target.live || endedRestartIdentity || !payload.receipt_turn_id
      || !(matchesHoldTurn || (receiptResult && skipFollowBoundary))
      || (target.active_completion_hold?.turn_id && target.active_completion_hold.turn_id !== payload.receipt_turn_id))) {
    return { ok: true, ignored: 'stale native usage turn' };
  }
  const alreadyAppliedSeq = needsRestartEndEvidence(target) && Number.isInteger(payload.turn_end_seq) && Array.isArray(target.applied_turn_end_seqs) && target.applied_turn_end_seqs.includes(payload.turn_end_seq);
  if ((type === 'ready' || type === 'switch-failed') && ((target.switching && payload.switch_id !== target.switching.id) || (!target.switching && type === 'switch-failed'))) return { ok: true };
  const restartContextReplay = isTurnHook && !matchesTrackedTurn && Number.isInteger(payload.turn_end_seq) && (
    (Number.isInteger(target.restart_context_min_turn_end_seq) && payload.turn_end_seq <= target.restart_context_min_turn_end_seq)
    || alreadyAppliedSeq
  );
  if (restartContextReplay) {
    if (payload.delivery_id) {
      thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
    }
    await hub.save(thread);
    return { ok: true };
  }
  if (type === 'ready' && !target.switching && payload.pane_generation != null && target.pane_generation != null && payload.pane_generation < target.pane_generation) return { ok: true };
  if (type === 'ready') {
    if (payload.hook_transport) target.hook_transport = payload.hook_transport;
    else if (payload.pane_generation !== undefined && payload.pane_generation !== target.pane_generation) delete target.hook_transport;
  }
  // The verifier sends only ordinary readings or its explicitly reached bucketless
  // compatibility reading. Do not publish other meters as ordinary placement data.
  if (structured && payload.reading && payload.reading.quota_bucket !== 'ordinary'
    && !(payload.reading.quota_bucket === 'unknown' && payload.reading.reached === true)) {
    payload = { ...payload, reading: undefined };
  }
  if (structured && isValidGeneration(payload.generation) && target.handled_managed_generations?.includes(payload.generation)) {
    if (payload.delivery_id) thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
    await hub.save(thread);
    return { ok: true, duplicate: true };
  }
  const staleTurnEndRaw = isTurnHook && !matchesTrackedTurn && Number.isInteger(payload.turn_end_seq) && Number.isInteger(target.min_turn_end_seq) && payload.turn_end_seq <= target.min_turn_end_seq;
  let pendingSwitch;
  if (!structured && ['turn-ended', 'turn-failed', 'limit-hit'].includes(type) && payload.turn_id != null) {
    if (!matchesTrackedTurn && target.last_turn_id != null && payload.turn_id <= target.last_turn_id) return { ok: true, duplicate: true };
    if (target.last_turn_id == null || payload.turn_id > target.last_turn_id) target.last_turn_id = payload.turn_id;
  }
  if (type === 'ready' && payload.pane_generation !== undefined) {
    target.pane_generation = payload.pane_generation;
  } else if (['turn-ended', 'turn_ended', 'turn ended', 'turn-failed', 'limit-hit'].includes(type) && target.pane_generation === undefined && payload.pane_generation !== undefined) {
    target.pane_generation = payload.pane_generation;
  }
  const stalePaneEvent = type !== 'ready' && payload.pane_generation != null && target.pane_generation != null && payload.pane_generation !== target.pane_generation;
  const legacyHold = target.legacy_completion_hold;
  const legacyId = payload.submission?.id || payload.submit_id;
  const legacySeqFloor = Math.max(legacyHold?.start_seq ?? -Infinity, legacyHold?.prior_seq ?? -Infinity, target.min_turn_end_seq ?? -Infinity);
  const legacyCompletion = Boolean(legacyHold && isTurnHook
    && (payload.receipt_turn_id ? legacyId === legacyHold.submit_id : !legacyId || legacyId === legacyHold.submit_id)
    && (!payload.submission?.state || ['done', 'aborted'].includes(payload.submission.state))
    && (!Number.isInteger(payload.turn_end_seq) || payload.turn_end_seq > legacySeqFloor)
    && !stalePaneEvent
    && (legacyHold.pane_generation == null || payload.pane_generation == null || payload.pane_generation === legacyHold.pane_generation)
    && !target.active_completion_hold && !target.active_turns);
  let delayedOlderTurn = Boolean(legacyHold && isTurnHook && !legacyCompletion);
  let endedActiveSubmission = false;
  if (target.active_submit_id) {
    const legacyActive = legacyHold?.submit_id === target.active_submit_id;
    const ownsStructuredSubmission = !structured || (
      payload.owns_turn !== false && !stalePaneEvent
      && (!payload.account || !target.account || payload.account === target.account)
      && (!isValidGeneration(payload.generation) || !isValidGeneration(target.managed_turn_generation)
        || payload.generation === target.managed_turn_generation)
    );
    const terminalSubmission = matchesActiveSubmission && ['done', 'aborted'].includes(payload.submission.state);
    if ((legacyActive ? legacyCompletion : terminalSubmission) && ownsStructuredSubmission) {
      delete target.active_submit_id;
      endedActiveSubmission = true;
    } else if (isTurnHook) {
      delayedOlderTurn = true;
    }
  }
  if (
    target.active_completion_hold
    && payload.receipt_turn_id
    && target.active_completion_hold.turn_id
    && payload.receipt_turn_id !== target.active_completion_hold.turn_id
    && isTurnHook
  ) {
    delayedOlderTurn = true;
  }
  let readingsPromise = null;
  const loadReadings = () => (readingsPromise ||= usage.readings(hub));
  const observedAtForLimit = leadInput.eventObservedAt(payload);
  const hasObservedAccountLimit = Boolean(
    (payload.reading || type === 'limit-hit')
    && observedAtForLimit
    && Number.isFinite(Date.parse(observedAtForLimit))
    && (payload.reading?.account || target.account),
  );
  const staleTurnEnd = endedActiveSubmission ? false : staleTurnEndRaw;
  const mismatchedReadingAccount = Boolean((payload.reading?.account || (structured && payload.account)) && target.account && (payload.reading?.account || payload.account) !== target.account);
  const effectiveStaleTurnEnd = staleTurnEnd || delayedOlderTurn || (structured && (payload.owns_turn === false || stalePaneEvent || mismatchedReadingAccount || (isValidGeneration(payload.generation) && isValidGeneration(target.managed_turn_generation) && payload.generation !== target.managed_turn_generation))) || (leadRecovery.isProtectedLead(target) && stalePaneEvent);
  let reportWork;
  const existingReportWork = (thread._report_lookup_work || []).some(x => x.session === target.name && x.binding.attempt_id === target.attempt_id);
  const lookupRequested = payload.report_lookup !== undefined || existingReportWork || !(payload['last-assistant-message'] || payload.payload?.last_assistant_message);
  if (turnEnded && !effectiveStaleTurnEnd && !stalePaneEvent && !lateIdleEnd && !payload.interrupted && lookupRequested && require('./report-lookup.js').eligible(target, payload)) {
    try { reportWork = require('./report-lookup.js').admit(thread, target, payload); } catch { return { ok: true, ignored: 'invalid report identity' }; }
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
  if (type === 'turn-failed') {
    const failure = { delivery: 'may_have_been_received', error: payload.error };
    const canReportLeadFailure = target.role === 'lead' && !endedRestartIdentity && !succession.gateClosed(target);
    async function carryOnOrReport({ retry = true } = {}) {
      if (!retry || target._carry_on_at) {
        await quiet.report(hub, thread, target, 'turn_failed', failure);
      } else {
        await enqueue(hub, thread, target.name, '[wc:from app] Your turn failed before it finished. Carry on from where you stopped.', 'app', false, { save: false, deliver: false });
        target._carry_on_at = new Date(hub.now?.() ?? Date.now()).toISOString();
        deliveryTargets.add(target.name);
      }
    }
    if (!effectiveStaleTurnEnd) {
      const endedAt = nativeUsageLimit ? new Date(hub.now?.() ?? Date.now()).toISOString() : new Date().toISOString();
      endTurn(target, endedAt);
      target.turn_ended = true;
      target.turn_ended_at = endedAt;
      dropUnpinnedRefusalFollowUps(thread, target);
      delete target._native_empty_turn_streak;
    }
    if (nativeUsageLimit) {
      quiet.clear(thread, target, 'turn', hub);
      quiet.reset(thread, target);
    } else if (target.role === 'lead' && (payload.native_context_failed || payload.native_auth_failed) && payload.native_outcome === 'failed' && target.transport === 'native') {
      // A failed turn consumed its submission. Preserve subsequent input and
      // wait for the owner. No inferred reset time, account switch or resubmit.
      if (!effectiveStaleTurnEnd && !stalePaneEvent && payload.receipt_turn_id
          && (payload.receipt_turn_id === target.active_completion_hold?.turn_id || (receiptResult && skipFollowBoundary))) {
        target.native_limit = payload.native_context_failed ? { context: true, at: receivedAt }
          : { key: crypto.randomUUID(), at: receivedAt, ...(payload.native_auth_failed ? { authentication: true } : {}) };
        if (payload.native_context_failed && canReportLeadFailure) await quiet.report(hub, thread, target, 'turn_failed', failure);
      }
    } else if (!stalePaneEvent && (!structured || !effectiveStaleTurnEnd)) {
      if (target.started_by) {
        const starterName = resolveLeadRecipient(thread, target.started_by);
        const isPinnedComparisonVerifierFailure = Boolean(
          target.role === 'verifier' && target.comparison_report
          && (payload.native_refusal || payload.native_missing_report || target.transport === 'native'),
        );
        const failText = isPinnedComparisonVerifierFailure
          ? `[wc:from app] your session ${target.name}'s turn failed: ${payload.error}. This comparison verifier is pinned to its launch turn and cannot recover on a later turn; reconcile and replace round ${target.comparison_report.round_id} slot ${target.comparison_report.slot} attempt ${target.attempt_id} using the comparison recovery procedure.`
          : `[wc:from app] your session ${target.name}'s turn failed: ${payload.error}`;
        const direct = isPinnedComparisonVerifierFailure || payload.native_auth_failed || payload.native_context_failed || planning.is(target);
        if (direct) {
          const starter = await enqueue(hub, thread, starterName, failText, 'app', false, { save: false, deliver: false, about: target.name });
          deliveryTargets.add(starter.name);
          await quiet.report(hub, thread, target, 'turn_failed', failure);
        } else {
          await carryOnOrReport();
        }
      } else if (canReportLeadFailure) {
        // A restricted follow-update refusal cannot continue in an ordinary turn.
        const restrictedRefusal = payload.follow_update && payload.native_refusal?.outcome === 'not_retried';
        await carryOnOrReport({ retry: !restrictedRefusal });
      }
    }
  }
  if (type === 'switch-failed') {
    if (target.switching?.protected || target.recovery?.attempt?.id === target.switching?.id) {
      await leadRecovery.reconcileFailure(hub, thread, target, payload.error || 'switch failed');
    } else {
      await rollbackOrdinarySwitch(hub, thread, target, undefined, receivedAt);
    }
  }
  if (type === 'ready' && !endedRestartIdentity) {
    // A normal ready event resumes the usual event path for this pane.
    delete target.roster_startup_completion;
    if (target.roster_ready_pending && payload.pane_generation === target.roster_ready_pending.pane_generation
        && target.session_instance === target.roster_ready_pending.session_instance) delete target.roster_ready_pending;
    const releaseCompletedLimit = Boolean(target.switching && target.limit_resume === false);
    if (releaseCompletedLimit) {
      delete target.limited_until;
      delete target.limit_resume;
      if (target.role === 'lead') followThrough.wake(hub, thread);
    }
    if (target.switching && (target.switching.protected || target.recovery?.attempt?.id === target.switching.id)) {
      await leadRecovery.reconcileReady(hub, thread, target, payload, { applyProjectTools, enqueue, suppressCarryOn: releaseCompletedLimit });
    } else {
      applyProjectTools(thread, payload);
      if (target.switching) {
        delete target.managed_turn_guard;
        delete target.managed_turn_generation;
        const ls = {
          id: target.switching.id,
          from: target.switching.from || target.account,
          to: target.account,
          source_generation: target.switching.source_generation ?? null,
          dest_generation: payload.pane_generation ?? null,
          at: target.switching.at,
          completed_at: new Date().toISOString(),
          confirmed: leadRecovery.isConfirmedAssignment(target, payload),
          model: payload.model ?? null,
          effort: payload.effort ?? null,
        };
        if (leadRecovery.isProtectedLead(target)) target.last_switch = ls;
        if (target.switching.downgrade_evidence && !ls.confirmed && leadRecovery.isProtectedLead(target)) {
          if (!releaseCompletedLimit) ls.needs_carry_on = true;
          await leadRecovery.beginHold(hub, thread, target, {
            source: null,
            since: receivedAt,
            generation: payload.pane_generation ?? target.pane_generation ?? null,
            effort: target.switching.downgrade_evidence.effort ?? null,
            retryAt: null,
            reassessDestination: true,
          });
          delete target.switching;
        } else {
          if (!releaseCompletedLimit) await enqueue(hub, thread, target.name, CARRY_ON, 'app', true, { save: false, deliver: false });
          delete target.switching;
        }
      }
      target.ready = true;
      target.status = 'ready';
      markIdleIfFresh(target);
    }
  }
  const recoverableRefusal = Boolean(
    turnEnded && !effectiveStaleTurnEnd && !lateIdleEnd && !stalePaneEvent && !payload.interrupted
    && target.transport === 'native' && connectors.manifest(target.cli)?.nativeRefusalRecovery
    && payload.native_outcome === 'completed' && payload.native_refusal?.outcome === 'recoverable'
    && payload.receipt_turn_id && target.session_instance && target.pane_generation != null
  );
  if (turnEnded) {
    // A project update may end without text. Only a turn that owed a reply counts as empty.
    const emptyLeadReply = target.role === 'lead' && target.transport === 'native' && payload.native_empty_output === true && !payload.follow_update;
    if (!effectiveStaleTurnEnd && !lateIdleEnd && !stalePaneEvent && !payload.interrupted
        && !limitEnded && !payload.native_limit && payload.native_outcome !== 'failed'
        && !launchDiffers(target, payload) && (!idleBackstopEnd || target._stall?.reason === 'progress')) {
      if (!emptyLeadReply || target._stall?.reason !== 'turn_failed') quiet.clear(thread, target, 'turn', hub);
      if (!idleBackstopEnd) delete target._carry_on_at;
    }
    if (!effectiveStaleTurnEnd && !lateIdleEnd) {
      endTurn(target, new Date().toISOString());
      target.turn_ended = true;
      target.turn_ended_at = new Date().toISOString();
      if (payload.interrupted) {
        dropUnpinnedRefusalFollowUps(thread, target);
        delete target._native_empty_turn_streak;
      }
    }
    if (!stalePaneEvent && (!structured || !effectiveStaleTurnEnd)) {
      if (hasContextTokens) target.context_tokens = payload.context_tokens;
      else if (!idleBackstopEnd && !lateIdleEnd) target.context_tokens = null;
      for (const key of ['cli_session_id', 'codex_thread_id', 'agy_conversation_id']) if (payload[key]) target[key] = payload[key];
      if (target.role === 'lead' && !endedRestartIdentity) {
        const isCurrentLiveLead = currentLiveLead(thread)?.name === target.name && !target.restart_hold;
        for (const card of thread.cards) {
          if (card.kind !== 'needs' || card.answered) continue;
          const closeFailure = card.title === "The lead's turn failed";
          const closeEmpty = card.reason === 'lead_empty_turn' && payload.native_empty_output !== true && !payload.interrupted;
          if (!closeFailure && !closeEmpty) continue;
          if (card.session ? card.session === target.name : isCurrentLiveLead) card.answered = true;
        }
        if (payload.native_empty_output !== true && !payload.interrupted) delete target._native_empty_turn_streak;
      }
    }
    if ((structured || !stalePaneEvent) && !recoverableRefusal) {
      const reportTarget = payload.interrupted || (!lateIdleEnd && !structured && (limitEnded || Date.parse(target.limited_until) > Date.now())) ? null : await deliverReport(hub, thread, target, payload);
      if (reportWork && reportTarget) { reportWork.state = 'settled'; delete reportWork.reason; delete reportWork.observed_unresolved; }
      if (reportTarget?.name) deliveryTargets.add(reportTarget.name);
    }
    if (!effectiveStaleTurnEnd && !lateIdleEnd && !payload.interrupted && !recoverableRefusal) quiet.arm(hub, target);
    if (!effectiveStaleTurnEnd && !lateIdleEnd && !stalePaneEvent && !payload.interrupted
        && !recoverableRefusal && !limitEnded && !payload.native_limit && payload.native_outcome !== 'failed'
        && !launchDiffers(target, payload)) quiet.idleEnd(hub, target);
    if (recoverableRefusal) {
      delete target.quiet_check_at;
      delete target.follow_check_at;
      if (Array.isArray(target.queue)) {
        target.queue = target.queue.filter(entry => !(entry.quiet === 'agent' && !isPinnedQueueEntry(entry)));
        if (thread.queues) thread.queues[target.name] = target.queue;
      }
      const originKey = `${target.session_instance}:${target.pane_generation}:${payload.receipt_turn_id}`;
      target._native_refusal_handled ||= [];
      if (!target._native_refusal_handled.includes(originKey)) {
        target._native_refusal_handled = [...target._native_refusal_handled, originKey].slice(-200);
        const canFollowUp = target.live && !target.finished && !target._native_stop && !target.restart_hold
          && !thread.archived && !thread._archive_input_hold && !require('./handoff.js').frozen(hub, thread)
          && !succession.gateClosed(target) && !endedRestartIdentity
          && !(target.queue || []).some(entry => isRealQueuedInput(entry, settlingEntryId))
          && !(target.queue || []).some(entry => entry.source === REFUSAL_RECOVERY_SOURCE && entry._refusal_origin?.key === originKey);
        if (canFollowUp) {
          target.queue ||= [];
          for (const item of target.queue) {
            if (item.source === followThrough.SOURCE && !isPinnedQueueEntry(item)) followThrough.drop(thread, item);
          }
          target.queue = target.queue.filter(item => item.source !== followThrough.SOURCE || isPinnedQueueEntry(item));
          const followUpEntry = {
            id: crypto.randomUUID(),
            text: refusalFollowUpText(payload.native_refusal),
            source: REFUSAL_RECOVERY_SOURCE,
            at: new Date().toISOString(),
            ...(target.role === 'lead' ? { private: target.turn_visibility !== 'public' } : {}),
            _refusal_origin: {
              key: originKey,
              session_instance: target.session_instance,
              pane_generation: target.pane_generation,
              turn_id: payload.receipt_turn_id,
            },
          };
          target.queue.push(followUpEntry);
          thread.queues ||= {};
          thread.queues[target.name] = target.queue;
          deliveryTargets.add(target.name);
        }
      }
    }
    const emptyLeadTurn = Boolean(
      !effectiveStaleTurnEnd && !lateIdleEnd && !stalePaneEvent && !payload.interrupted && !recoverableRefusal
      && emptyLeadReply && payload.native_outcome === 'completed'
      && payload.receipt_turn_id && target.session_instance && target.pane_generation != null
      && !endedRestartIdentity && !succession.gateClosed(target),
    );
    if (emptyLeadTurn) {
      const turnSource = settlingEntrySource || target._last_turn_source || null;
      const recoverableEmptySource = !followThrough.eligible(thread, target)
        && ['user', 'card', EMPTY_TURN_RECOVERY_SOURCE].includes(turnSource);
      if (recoverableEmptySource) {
        const originKey = `${target.session_instance}:${target.pane_generation}:${payload.receipt_turn_id}`;
        target._native_empty_turn_handled ||= [];
        if (!target._native_empty_turn_handled.includes(originKey)) {
          target._native_empty_turn_handled = [...target._native_empty_turn_handled, originKey].slice(-200);
          const canFollowUp = target.live && !target.finished && !target._native_stop && !target.restart_hold
            && !thread.archived && !thread._archive_input_hold && !require('./handoff.js').frozen(hub, thread)
            && !(target.queue || []).some(entry => isRealQueuedInput(entry, settlingEntryId))
            && !(target.queue || []).some(entry => entry.source === EMPTY_TURN_RECOVERY_SOURCE && entry._empty_turn_origin?.key === originKey);
          if (canFollowUp) {
            if (!target._native_empty_turn_streak) {
              target._native_empty_turn_streak = 1;
              target.queue ||= [];
              target.queue.push({
                id: crypto.randomUUID(),
                text: emptyTurnFollowUpText(),
                source: EMPTY_TURN_RECOVERY_SOURCE,
                at: new Date().toISOString(),
                private: target.turn_visibility !== 'public',
                _empty_turn_origin: {
                  key: originKey,
                  session_instance: target.session_instance,
                  pane_generation: target.pane_generation,
                  turn_id: payload.receipt_turn_id,
                },
              });
              thread.queues ||= {};
              thread.queues[target.name] = target.queue;
              deliveryTargets.add(target.name);
            } else {
              await quiet.report(hub, thread, target, 'turn_failed', {
                delivery: 'may_have_been_received', error: 'it ended without a reply',
              });
            }
          }
        }
      }
    }
  }
  if (type === 'compact-ended') {
    target.compacting = false;
    delete target.compacting_since;
    delete target.managed_turn_generation;
    target.context_tokens = Number.isInteger(payload.context_tokens) ? payload.context_tokens : null;
  }
  const promptResult = leadInput.applyPromptEvent(hub, thread, target, payload, { addCard });
  const inheritedPermissionHold = leadInput.hasInheritedPermissionHold(thread, target);
  if (type === 'stuck' && !inheritedPermissionHold && !endedRestartIdentity) {
    target.needs_open = true;
    target.permission_open = false;
    await quiet.report(hub, thread, target, 'startup', { delivery: 'not_sent' });
  }
  const enrolledCommitted = target._lead_input_enrollment?.state === 'committed';
  if (!promptResult.handled && !inheritedPermissionHold) {
    if (type === 'ready' && !enrolledCommitted && !target._prompt_guard && !target._legacy_prompt_guard) {
      target.permission_open = false;
      if (target.needs_open) {
        target.needs_open = false;
        const card = thread.cards.find((item) => item.id === target.needs_card);
        if (card) card.answered = true;
      }
    } else if (turnEnded && !effectiveStaleTurnEnd && target.permission_open && !target._prompt_guard && !target._legacy_prompt_guard && !enrolledCommitted) {
      target.permission_open = false;
      if (target.needs_open) {
        target.needs_open = false;
        const card = thread.cards.find((item) => item.id === target.needs_card);
        if (card) card.answered = true;
      }
    }
  }
  // The event and its delivery id become durable before any submit is attempted. A failed
  // submit is retried by the queue timer rather than asking the sender to replay the event.
  // Staged or rejected prompt events skip delivered_ids so the machine can replay the original delivery_id.
  if (payload.delivery_id && (!promptResult.handled || promptResult.applied || promptResult.superseded)) {
    thread.delivered_ids = [...thread.delivered_ids, payload.delivery_id].slice(-500);
  }
  if (legacyCompletion && !effectiveStaleTurnEnd && type === 'limit-hit' && !limit) {
    target.turn_ended_at = new Date().toISOString();
    endTurn(target, target.turn_ended_at);
    target.turn_ended = true;
  }
  const appliedLimit = Boolean(limit && Number.isFinite(Date.parse(limit)));
  const appliedTurnEnd = !lateIdleEnd && !effectiveStaleTurnEnd && (turnEnded || type === 'turn-failed' || (type === 'limit-hit' && legacyCompletion) || appliedLimit);
  // A native usage failure holds later input until reset and records which account
  // the comparison build exhausted. The failed submission has already been consumed.
  if (appliedTurnEnd && !stalePaneEvent && payload.native_outcome && target.role === 'sub-lead' && target.comparison_build) {
    if (payload.native_outcome === 'failed' && payload.native_limit === true) target._native_build_limit = target.account;
    else if (payload.native_outcome === 'completed') delete target._native_build_limit;
  }
  if (appliedTurnEnd && payload.native_outcome && target._native_stop?.turn === payload.receipt_turn_id) {
    delete target._native_stop;
  }
  if (Number.isInteger(target.awaiting_turn_end_seq) && appliedTurnEnd && payload.turn_end_seq === target.awaiting_turn_end_seq) {
    delete target.awaiting_turn_end_seq;
    target.min_turn_end_seq = Math.max(Number.isInteger(target.min_turn_end_seq) ? target.min_turn_end_seq : -Infinity, payload.turn_end_seq);
    target.restart_context_min_turn_end_seq = Math.max(Number.isInteger(target.restart_context_min_turn_end_seq) ? target.restart_context_min_turn_end_seq : -Infinity, payload.turn_end_seq);
  }
  if (
    Number.isInteger(target.awaiting_restart_context_start_seq)
    && appliedTurnEnd
    && Number.isInteger(payload.turn_end_seq)
    && payload.turn_end_seq > target.awaiting_restart_context_start_seq
  ) {
    delete target.awaiting_restart_context_start_seq;
    target.min_turn_end_seq = Math.max(Number.isInteger(target.min_turn_end_seq) ? target.min_turn_end_seq : -Infinity, payload.turn_end_seq);
    target.restart_context_min_turn_end_seq = Math.max(Number.isInteger(target.restart_context_min_turn_end_seq) ? target.restart_context_min_turn_end_seq : -Infinity, payload.turn_end_seq);
  }
  if (appliedTurnEnd && Number.isInteger(payload.turn_end_seq)) {
    target.applied_turn_end_seq = Math.max(target.applied_turn_end_seq || 0, payload.turn_end_seq);
    if (needsRestartEndEvidence(target)) {
      target.applied_turn_end_seqs = [...new Set([...(target.applied_turn_end_seqs || []), payload.turn_end_seq])].slice(-50);
    }
  }
  if (!needsRestartEndEvidence(target)) delete target.applied_turn_end_seqs;
  const eventSubmitId = receiptSubmitId || payload.submission?.id || payload.follow_update?.submit_id || payload.submit_id || null;
  const matchesFollowHoldSubmit = Boolean(eventSubmitId && legacyHold?.submit_id && eventSubmitId === legacyHold.submit_id);
  if (appliedTurnEnd && legacyCompletion && (legacyHold?.kind !== 'follow_update' || matchesFollowHoldSubmit)) {
    delete target.legacy_completion_hold;
  }
  if (appliedTurnEnd || matchesTrackedTurn) {
    if (appliedTurnEnd || turnEnded || type === 'turn-failed' || appliedLimit) {
      leadInput.clearCompletionHold(target, {
        turnId: payload.receipt_turn_id || payload.turn_id || null,
        submitId: payload.submission?.id || null,
      });
    }
  }
  const wasInitializing = succession.gateClosed(target);
  succession.applyInitializationEvent(thread, target, payload, {
    appliedTurnEnd, receiptSubmitId,
    held: !staleOrMismatchedLimit && (Date.parse(limit) > (nativeUsageLimit ? (hub.now?.() ?? Date.now()) : Date.now()) || type === 'limit-hit' || (appliedTurnEnd && appliedLimit)),
  });
  const followEndReason = nativeUsageLimit ? 'limit' : type === 'turn-failed' ? 'failed'
    : type === 'limit-hit' || downgradeHandled || target.recovery || (limit && !staleOrMismatchedLimit) ? 'limit'
      : payload.interrupted ? 'stopped' : null;
  if (appliedTurnEnd && eventSubmitId) {
    const entry = (target.queue || []).find(item => item.submit_id === eventSubmitId && item.schedule_run_id);
    if (entry) { entry._follow_update_ended = true; entry._follow_update_end_reason = followEndReason; }
  }
  if (!wasInitializing && target.role === 'lead' && !endedRestartIdentity && appliedTurnEnd) {
    const reason = followEndReason;
    if (reason) followThrough.interrupt(thread, target, reason);
    else if (!stalePaneEvent && !skipFollowBoundary && !recoverableRefusal) followThrough.boundary(hub, thread, target);
    // A completed turn whose hold had already lapsed leaves the expiry sweep nothing to clear.
    if (reason === 'limit' && structured && turnEnded && payload.quota_interrupted !== true && !payload.interrupted
      && !target.limited_until && !target.recovery) followThrough.wake(hub, thread);
  }
  let compact = false;
  // runtimeCompact requires a terminal prompt. A native turn cannot
  // release that hold through a pane-based compact-ended event.
  if (target.transport !== 'native' && (!lateIdleEnd || hasContextTokens) && !effectiveStaleTurnEnd
      && turnEnded && target.live && target.ready && target.turn_ended && !held(target)
      && !succession.blocksDelivery(thread, target) && !target.finished
      && connectors.byProvider(target.provider)?.capabilities.runtimeCompact === true) {
    const settings = await settingsStore.load(hub);
    const limit = settings.compaction_limits?.[target.provider] ?? null;
    if (Number.isInteger(limit) && limit > 0 && Number.isInteger(target.context_tokens) && target.context_tokens >= limit && target.last_compacted_turn_at !== target.turn_ended_at) {
      target.compacting = true;
      target.compacting_since = new Date().toISOString();
      delete target.managed_turn_generation;
      compact = true;
    }
  }
  if (appliedTurnEnd) {
    if ((recovered || target.managed_turn_guard || target.managed_turn_generation || isValidGeneration(payload.generation)) && Number.isInteger(payload.turn_end_seq)) {
      target.min_turn_end_seq = Math.max(target.min_turn_end_seq || 0, payload.turn_end_seq);
    }
    delete target.managed_turn_generation;
    delete target.managed_turn_retry_generation;
    if (structured && isValidGeneration(payload.generation)) target.handled_managed_generations = [...(target.handled_managed_generations || []).filter(g => g !== payload.generation), payload.generation].slice(-20);
    if (recovered || (structured && payload.guarded === true)) {
      if (turnEnded && isValidGeneration(payload.generation) && typeof payload.delivery_id === 'string') {
        target.managed_turn_guard = { generation: payload.generation, delivery_id: payload.delivery_id };
      }
    } else {
      delete target.managed_turn_guard;
      if (isValidGeneration(payload.generation)) {
        target.handled_managed_generations = [...(target.handled_managed_generations || []).filter(g => g !== payload.generation), payload.generation].slice(-20);
      }
    }
  }
  // A replacement lead that has dealt with what it inherited now hears about a waiting draft.
  if (appliedTurnEnd && target.role === 'lead' && !endedRestartIdentity) planning.adopt(hub, thread);
  // A current end of any kind replaces the idle marker (a late real end consumes it); stale events leave it alone.
  if ((turnEnded ? !effectiveStaleTurnEnd : appliedTurnEnd) && !stalePaneEvent) {
    if (idleBackstopEnd) { target.turn_end_reason = 'idle'; target.idle_ended_at = target.turn_ended_at; }
    else delete target.turn_end_reason;
    if (target._follow_update_turn?.state === 'active') {
      const expectedId = target._follow_update_turn.submit_id;
      const matchesFollowPayload = !payload.follow_update
        || (payload.follow_update.state === 'consumed' && payload.follow_update.turn_ended === true);
      const matchesSubmissionState = !payload.submission?.state || ['done', 'aborted'].includes(payload.submission.state);
      const matchesExactEvent = Boolean(
        eventSubmitId && expectedId && eventSubmitId === expectedId && matchesFollowPayload && matchesSubmissionState,
      );
      if (matchesExactEvent) {
        target._follow_update_turn.state = 'ended';
        target._follow_update_turn.end_reason = followEndReason;
        require('./project-follow-delivery.js').settleScheduleTurn(thread, target._follow_update_turn, new Date(hub.now()).toISOString());
      }
    }
  }
  if (resumeExpiredLimit) await enqueue(hub, thread, target.name, 'Continue.', 'app', true, { save: false, deliver: false });
  await hub.save(thread);
  if (shouldDeliver && thread.project_lead && (appliedTurnEnd || type === 'ready' || type === 'prompt-cleared' || type === 'permission-cleared')) {
    setImmediate(() => { if (!hub.closed) require('./project-follow-delivery.js').schedule(hub, thread.id); });
  }
  if (appliedTurnEnd) {
    emitAppliedTrace(hub, target, type, turnEnded, payload, nowIso());
  }
  if (compact) {
    const turnEndedAt = target.turn_ended_at;
    setImmediate(() => requestCompact(hub, thread.id, target.name, turnEndedAt, thread.machine).catch(() => {}));
    return {
    ok: true,
    ...(receiptResult ? {
      accepted_turn_end: appliedTurnEnd && !stalePaneEvent,
      follow_end_reason: followEndReason,
      ...(recoverableRefusal ? { recoverable_refusal: true } : {}),
      ...(deliveryTargets.size ? { delivery_targets: [...deliveryTargets] } : {}),
    } : {}),
  };
  }
  if (pendingSwitch) setImmediate(() => requestSwitch(hub, thread.id, target.name, pendingSwitch.id, pendingSwitch.from, pendingSwitch.account, pendingSwitch.request).catch(() => {}));
  else if (target.recovery && !target.restart_hold) setImmediate(() => hub.withThread(thread.id, async () => {
    const freshThread = await hub.thread(thread.id);
    const freshTarget = freshThread.sessions.find((s) => s.name === target.name);
    if (freshTarget?.recovery && !freshTarget.restart_hold) await leadRecovery.tick(hub, freshThread, freshTarget, { applyProjectTools, enqueue, deliver });
  }).catch(() => {}));
  if (!nativeUsageLimit && !effectiveStaleTurnEnd && !lateIdleEnd) deliveryTargets.add(target.name);
  if (shouldDeliver && deferDelivery) {
    for (const name of deliveryTargets) setImmediate(() => {
      if (hub.closed) return;
      wakeOrdinary(hub, thread.id, name).catch(() => {});
    });
  } else if (shouldDeliver) for (const name of deliveryTargets) await deliver(hub, thread, session(thread, name));
  if (promptResult.handled) {
    return {
      ok: true,
      applied: Boolean(promptResult.applied),
      ...(promptResult.staged ? { staged: true } : {}),
      ...(promptResult.staged && payload.legacy_prompt_id && payload.delivery_id
        ? { legacy_prompt_id: payload.legacy_prompt_id, delivery_id: payload.delivery_id }
        : {}),
      ...(promptResult.superseded ? { superseded: true } : {}),
      ...(promptResult.duplicate ? { duplicate: true } : {}),
      ...(promptResult.ignored ? { ignored: true } : {}),
      ...(promptResult.stale ? { stale: true } : {}),
    };
  }
  return {
    ok: true,
    ...(receiptResult ? {
      accepted_turn_end: appliedTurnEnd && !stalePaneEvent,
      follow_end_reason: followEndReason,
      ...(recoverableRefusal ? { recoverable_refusal: true } : {}),
      ...(deliveryTargets.size ? { delivery_targets: [...deliveryTargets] } : {}),
    } : {}),
  };
}

async function verificationOpen(hub, threadId, payload) {
  const prepared = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const caller = session(thread, payload.calling_session);
    const existing = thread.comparison_rounds?.find(r => r.starter === caller.name && r.starter_attempt === caller.attempt_id && r.open_attempt === payload.attempt);
    const slotLimit = existing ? existing.slots.length : (await reviewFamilies(hub, thread)) === 'both' ? 2 : 1;
    const trial = structuredClone(thread), trialCaller = trial.sessions[thread.sessions.indexOf(caller)];
    const result = await comparisonWorkflow.open(trial, trialCaller, payload, { slotLimit, resolveRevision: async () => 'a'.repeat(40) });
    return { existing: existing ? result : null, slotLimit, machine: thread.machine, run: thread.local_run_id, caller: { name: caller.name, attempt_id: caller.attempt_id, token: caller.token, created_at: caller.created_at }, build: structuredClone(thread.comparison_build) };
  });
  const response = prepared.existing ? null : await hub.call(prepared.machine, '/v1/comparisons/heads', 'POST', { thread_id: threadId, session: prepared.caller.name, attempt_id: prepared.caller.attempt_id, local_run_id: prepared.run });
  return hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId), caller = session(thread, payload.calling_session);
    if (thread.machine !== prepared.machine || thread.local_run_id !== prepared.run || caller.name !== prepared.caller.name || caller.attempt_id !== prepared.caller.attempt_id || caller.token !== prepared.caller.token || caller.created_at !== prepared.caller.created_at || !isDeepStrictEqual(thread.comparison_build, prepared.build)) throw appError(409, 'verification starter changed');
    if (!prepared.existing) require('./comparison-recovery.js').prepareFresh(thread, caller);
    const result = await comparisonWorkflow.open(thread, caller, payload, { slotLimit: prepared.slotLimit, resolveRevision: async () => response?.revision });
    await hub.save(thread);
    return result;
  });
}

function applyOmissionReceipt(thread, roundId, expectedOmission, reply) {
  const verified = comparisonFallback.verifyOmitReply(expectedOmission.request, reply);
  const round = (thread.comparison_rounds || []).find(r => r.id === roundId);
  const slot2 = round?.slots?.[1];
  if (!round || !Array.isArray(round.slots) || round.slots.length !== 2 || slot2?.slot !== 2) {
    throw appError(409, 'comparison omission target changed');
  }
  if (slot2.omission?.state === 'accepted' && isDeepStrictEqual(slot2.omission.receipt, verified)
    && comparisonFallback.isAuthenticatedOmission(thread, round, slot2)) {
    return { alreadyAccepted: true, receipt: structuredClone(slot2.omission.receipt) };
  }
  if (!slot2.omission || slot2.omission.state !== 'pending' || !isDeepStrictEqual(slot2.omission, expectedOmission)) {
    throw appError(409, 'comparison omission state changed');
  }
  slot2.omission = { ...structuredClone(expectedOmission), state: 'accepted', receipt: verified };
  round._closed_children ||= [];
  for (const child of slot2.children || []) {
    if (!round._closed_children.includes(child.name)) round._closed_children.push(child.name);
    for (const reg of round._registrations || []) {
      if (reg.payload?.session === child.name && reg.payload?.attempt_id === child.attempt_id && reg.state !== 'abandoned') {
        reg.state = 'abandoned';
      }
    }
  }
  if (!comparisonFallback.isAuthenticatedOmission(thread, round, slot2)) {
    throw appError(409, 'comparison omission failed authentication');
  }
  return { alreadyAccepted: false, receipt: verified };
}

async function confirmSlot2Stopped(hub, machine, slot2Sessions) {
  if (!slot2Sessions.length) return;
  let listed;
  try {
    listed = await hub.call(machine, '/v1/sessions', 'GET');
  } catch (error) {
    const status = Number(error?.status);
    if (status === 400 || status === 403 || status === 409 || status === 422) throw error;
    throw appError(503, error?.message || 'machine unavailable');
  }
  for (const child of slot2Sessions) {
    if (!exactStopped(listed, child.name)) throw appError(409, `slot 2 verifier ${child.name} is still running on machine`);
  }
}

async function deliverComparisonOmission(hub, machine, threadSnapshot, roundId, omission, slot2Sessions) {
  for (const child of slot2Sessions) {
    const abandoned = await comparisonWorkflow.closeAttempt(threadSnapshot, roundId, child,
      body => hub.call(machine, '/v1/comparisons/abandon', 'POST', body));
    if (abandoned?.abandoned !== true) throw appError(503, 'slot 2 abandonment not confirmed');
  }
  const reply = await hub.call(machine, '/v1/comparisons/omit', 'POST', omission.request);
  return comparisonFallback.verifyOmitReply(omission.request, reply);
}

async function verificationOmit(hub, threadId, payload) {
  const prepared = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const caller = session(thread, payload.calling_session);
    return comparisonFallback.authorizeOmission(thread, caller, payload);
  });
  if (prepared.replay) return prepared.reply;
  await confirmSlot2Stopped(hub, prepared.machine, prepared.slot2Sessions);
  const saved = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const caller = session(thread, payload.calling_session);
    const current = comparisonFallback.authorizeOmission(thread, caller, payload);
    if (current.replay) return { replay: true, reply: current.reply };
    if (current.machine !== prepared.machine || !isDeepStrictEqual(current.omission, prepared.omission)) {
      throw appError(409, 'comparison omission target changed');
    }
    const round = thread.comparison_rounds.find(r => r.id === current.roundId);
    const slot2 = round.slots[1];
    if (!slot2.omission) {
      slot2.omission = structuredClone(current.omission);
      await hub.save(thread);
    }
    const snapshot = structuredClone(thread);
    const slot2Sessions = current.slot2Sessions.map(item =>
      (snapshot.sessions || []).find(s => s.name === item.name && s.attempt_id === item.attempt_id));
    return { ...current, slot2Sessions, snapshot };
  });
  if (saved.replay) return saved.reply;
  let reply;
  try {
    reply = await deliverComparisonOmission(hub, saved.machine, saved.snapshot, saved.roundId, saved.omission, saved.slot2Sessions);
  } catch (error) {
    const status = Number(error?.status);
    const permanent = status === 400 || status === 403 || status === 422 || (status === 409 && !saved.pending);
    if (permanent) {
      await hub.withThread(threadId, async () => {
        const thread = await hub.thread(threadId);
        const round = (thread.comparison_rounds || []).find(r => r.id === saved.roundId);
        if (round?.slots?.[1]?.omission?.state === 'pending' && isDeepStrictEqual(round.slots[1].omission, saved.omission)) {
          delete round.slots[1].omission;
          await hub.save(thread);
        }
      }).catch(() => {});
      throw error;
    }
    if (status === 409) throw error;
    throw appError(503, error?.message || 'machine unavailable');
  }
  return hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const applied = applyOmissionReceipt(thread, saved.roundId, saved.omission, reply);
    if (!applied.alreadyAccepted) await hub.save(thread);
    return applied.receipt;
  });
}

// A recovery is recognized only from saved exact unresolved work, never a caller claim.
function recoveryForStart(thread, caller, payload) {
  if (payload.action !== 'start' || payload.role !== 'verifier' || !payload.verification_replaces) return null;
  const round = thread.comparison_rounds?.find(r => r.id === payload.verification_round);
  const slot = round?.slots?.find(s => s.slot === payload.verification_slot);
  const reservation = slot?._recovery;
  if (reservation?.state === 'pending') {
    if (reservation.child.attempt_id !== payload.attempt_id || reservation.binding.reporter !== payload.verification_replaces || reservation.child.started_by !== caller.name) throw appError(409, 'recovery launch pending');
    return reservation.binding;
  }
  const previous = slot?.children?.at(-1);
  const original = thread.sessions.find(s => s.name === previous?.name && s.attempt_id === previous?.attempt_id);
  if (!original || original.name !== payload.verification_replaces || original.outcome === 'blocked' || original.status === 'blocked') return null;
  const binding = require('./comparison-results.js').binding(thread, original);
  const unresolved = (thread._report_lookup_work || []).some(w => isDeepStrictEqual(w.binding, binding) && w.state === 'unresolved')
    || slot._report_recovery?.some(w => isDeepStrictEqual(w.binding, binding) && w.reconcile?.state === 'unresolved');
  return unresolved ? binding : null;
}

async function prepareRecovery(hub, payload) {
  const thread = await hub.threadBySession(payload.calling_session);
  const caller = session(thread, payload.calling_session);
  const binding = recoveryForStart(thread, caller, payload);
  if (!binding) throw appError(409, 'unresolved replacement no longer available');
  const { slot } = require('./comparison-replacement.js').context(thread, caller, binding);
  const existing = slot._recovery;
  if (existing?.state === 'pending') {
    if (existing.digest !== require('./launch-admission.js').requestDigest(payload)) throw appError(409, 'recovery reservation conflicts');
    const child = thread.sessions.find(s => s.name === existing.child.name && s.attempt_id === existing.child.attempt_id);
    if (!child?.unanswered_start?.body) throw appError(503, 'replacement launch receipt pending');
    return { thread_id: thread.id, machine: thread.machine, name: child.name, attempt_id: child.attempt_id, body: structuredClone(child.unanswered_start.body), binding: structuredClone(binding) };
  }
  const identity = { thread_id: thread.id, binding };
  const custodyReply = await hub.call(thread.machine, '/v1/comparisons/recovery', 'POST', { action: 'preserve', ...identity });
  if (custodyReply?.state !== 'preserved' || typeof custodyReply.stop_required !== 'boolean') throw appError(503, 'replacement custody pending');
  let stop;
  if (custodyReply.stop_required) {
    const proof = await hub.call(thread.machine, '/v1/comparisons/recovery', 'POST', { action: 'stop-status', ...identity });
    if (proof?.state !== 'stopped') throw appError(409, 'replacement requires exact stop confirmation');
    stop = { state: 'stopped', ...identity };
  }
  return sessionRequest(hub, payload, { recovery: { binding, request: payload, custody: { state: 'preserved', ...identity, stop_required: custodyReply.stop_required === true }, stop } });
}

function exactRecoveryReceipt(prepared, receipt) {
  return receipt && receipt.thread_id === prepared.thread_id && receipt.role === 'verifier' && receipt.name === prepared.name && receipt.attempt_id === prepared.attempt_id && ['started', 'refused', 'retired'].includes(receipt.state);
}
async function dispatchRecovery(hub, prepared) {
  let reply;
  try { reply = await hub.call(prepared.machine, '/v1/sessions', 'POST', prepared.body, START_TIMEOUT_MS); } catch { /* Generic HTTP errors are not receipts. */ }
  if (exactRecoveryReceipt(prepared, reply)) return reply;
  try {
    const found = await hub.client.startReceipt(prepared.machine, prepared.body);
    if (found.status === 200 && exactRecoveryReceipt(prepared, found.body)) return found.body;
  } catch { /* Leave the reservation pending. */ }
  throw appError(503, 'replacement launch receipt pending');
}
async function applyStagedRecovery(hub, thread, child, entry) {
  const matches = event => event && child.session_instance && Number.isInteger(child.pane_generation)
    && event.session_instance === child.session_instance && event.pane_generation === child.pane_generation;
  const completion = matches(entry.completion) ? entry.completion : null;
  const unresolved = matches(entry.unresolved) && (!completion || entry.unresolved.report_lookup?.event_id === completion.delivery_id) ? entry.unresolved : null;
  for (const staged of [unresolved, completion]) {
    if (staged) await event(hub, staged, new Date().toISOString(), { thread, deferDelivery: true, skipRecoveryStage: true });
  }
}
async function settleRecovery(hub, prepared, receipt) {
  const thread = await hub.thread(prepared.thread_id);
  const slot = thread.comparison_rounds?.find(r => r.id === prepared.binding.round_id)?.slots?.find(s => s.slot === prepared.binding.slot);
  const reservation = slot?._recovery;
  const caller = thread.sessions.find(s => s.name === reservation?.child.started_by);
  if (!reservation || !exactRecoveryReceipt(prepared, receipt)) throw appError(409, 'recovery receipt mismatch');
  if (receipt.transport === 'native' && (receipt.state !== 'started' || receipt.native_runtime?.version !== 1
      || !receipt.session_instance || !Number.isSafeInteger(receipt.pane_generation)
      || receipt.account !== thread.sessions.find(s => s.name === prepared.name)?.account
      || !receipt.native_initial?.turn_id || receipt.native_initial.submit_id !== 'role-' + receipt.session_instance))
    throw appError(409, 'native verifier receipt mismatch');
  const wasPending = reservation.state === 'pending';
  const entry = require('./comparison-replacement.js').settle(thread, caller, { binding: prepared.binding, child: reservation.child, receipt });
  const child = thread.sessions.find(s => s.name === prepared.name && s.attempt_id === prepared.attempt_id);
  if (wasPending) {
    if (receipt.state === 'started') {
      child.launch_confirmed = true; child.live = true; child.status = 'starting';
      if (typeof receipt.session_instance === 'string' && Number.isSafeInteger(receipt.pane_generation)) {
        child.session_instance = receipt.session_instance;
        child.pane_generation = receipt.pane_generation;
      }
      if (receipt.transport === 'native') {
        child.status = 'ready';
        child.ready = true;
        leadInput.adoptNativeLaunch(child, receipt);
      }
      child.first_message = child.unanswered_start?.first_message === true;
      if (child.first_message && !child.turn_started_at) { child.turn_started_at = new Date().toISOString(); beginTurn(child, child.turn_started_at); }
    } else { child.live = false; child.status = receipt.state; }
    delete child.unanswered_start;
  }
  await hub.save(thread);
  if (entry.state === 'started') await applyStagedRecovery(hub, thread, child, entry);
  return { session: publicSession(child) };
}
async function replayRecoveryStarts(hub) {
  for (const snapshot of await hub.allThreads()) {
    if (!(snapshot.comparison_rounds || []).some(r => r.slots?.some(s => s._recovery?.state === 'started' && (s._recovery.completion || s._recovery.unresolved)))) continue;
    await hub.withCoordinatedThread(snapshot.id, async () => {
      const thread = await hub.thread(snapshot.id);
      for (const round of thread.comparison_rounds || []) for (const slot of round.slots || []) {
        const entry = slot._recovery;
        const child = thread.sessions.find(s => s.name === entry?.child.name && s.attempt_id === entry.child.attempt_id);
        if (entry?.state !== 'started' || !entry.receipt || !child) continue;
        await applyStagedRecovery(hub, thread, child, entry);
      }
    }).catch(() => {});
  }
}
async function verificationSettle(hub, threadId, payload) {
  const prepared = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId), caller = session(thread, payload.calling_session);
    const round = thread.comparison_rounds?.find(r => r.id === payload.verification_round);
    const entry = round?.slots?.find(s => s.slot === payload.verification_slot)?._recovery;
    if (!entry || entry.child.started_by !== caller.name || !caller.live || entry.child.attempt_id !== payload.attempt_id) throw appError(409, 'recovery reservation not found');
    const child = thread.sessions.find(s => s.name === entry.child.name && s.attempt_id === entry.child.attempt_id);
    return { thread_id: thread.id, machine: thread.machine, name: entry.child.name, attempt_id: entry.child.attempt_id, binding: entry.binding, receipt: entry.receipt, reserved_at: entry.reserved_at, body: child.unanswered_start?.body || { thread_id: thread.id, role: 'verifier', name: entry.child.name, attempt_id: entry.child.attempt_id } };
  });
  let receipt = prepared.receipt;
  try { if (!receipt) { const found = await hub.client.startReceipt(prepared.machine, prepared.body); if (found.status === 200 && exactRecoveryReceipt(prepared, found.body)) receipt = found.body; } } catch { /* pending */ }
  if (!receipt && Date.now() >= prepared.reserved_at + require('./launch-admission.js').BUDGET_MS) {
    try {
      const proof = await hub.call(prepared.machine, '/v1/sessions/retire-if-unadmitted', 'POST', {
        name: prepared.name, thread_id: threadId, attempt_id: dispatchAttempt(prepared.body), verifier_attempt_id: prepared.attempt_id,
        recovery_replaces: { binding: prepared.binding },
      }, 10_000);
      if (exactRecoveryReceipt(prepared, proof)) receipt = proof;
    } catch { /* Retain the reservation until there is an exact receipt. */ }
  }
  if (!receipt) throw appError(503, 'replacement launch receipt pending');
  return hub.withThread(threadId, () => settleRecovery(hub, prepared, receipt));
}

async function sessionRequest(hub, payload, options = {}) {
  if (Object.hasOwn(payload, 'inherited_pool')) { payload = { ...payload }; delete payload.inherited_pool; }
  const thread = await hub.threadBySession(payload.calling_session);
  const caller = session(thread, payload.calling_session);
  if (['recovery-read', 'recovery-settle'].includes(payload.action)) return helperRecovery.request(hub, thread, caller, payload);
  if (thread.project_lead) {
    if (!['start', 'list', 'stop'].includes(payload.action)) throw appError(403, "a project lead can't do that");
    if (payload.action === 'list') return { sessions: thread.sessions.map(publicSession) };
    const currentLead = require('./lead-recipient.js').currentLiveLead(thread);
    if (caller.role !== 'lead' || caller.name !== currentLead?.name) {
      throw (payload.action === 'start' ? refusal : appError)(403, 'only the current live project lead may start or stop helpers');
    }
    await require('./project-lead.js').checkCurrent(hub, thread);
    if (require('./project-follow-delivery.js').followTurnScope(thread, caller.name).fenced) {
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
  if (['start', 'stop', 'planning-close', 'planning-supersede', 'switch-base', 'create-branch'].includes(payload.action) && require('./succession.js').gateClosed(caller)) throw (payload.action === 'start' ? refusal : appError)(409, 'Lead initialization is still gated: finish the context-only turn first.');
  if (['switch-base', 'create-branch'].includes(payload.action)) return require('./base-switch.js').request(hub, thread, caller, payload);
  if (['start', 'stop'].includes(payload.action) && planning.is(caller)) throw (payload.action === 'start' ? refusal : appError)(403, 'a planning assignment cannot start or stop sessions');
  if (payload.action === 'planning-result') return planning.lookup(thread, caller, payload.id);
  if (payload.action === 'planning-close') return planning.closeRequest(hub, thread, caller, payload.id, payload.as);
  if (payload.action === 'planning-supersede') return planning.supersede(hub, thread, caller, payload.id);
  if (payload.action === 'history') {
    if (caller.role !== 'lead' || (payload.thread && payload.thread !== thread.id)) throw appError(403, 'history is for the thread lead');
    return require('./history.js').threadHistory(hub, thread, { before: payload.before, limit: payload.limit });
  }
  if (payload.action === 'leads') {
    if (caller.role !== 'lead') throw appError(403, 'only a lead may list other leads');
    return require('./peers.js').listLeads(hub, thread, { allProjects: payload.all_projects === true });
  }
  if (payload.action === 'list') {
    const problems = projectToolProblems(thread.project_tools && thread.project_tools.state, thread.sessions).map((line) => line.text);
    const leadEntry = require('./lead-recipient.js').currentLiveLead(thread) || [...thread.sessions].reverse().find((item) => item.role === 'lead' && !item.succession_candidate && !item.succession_failed);
    const listed = thread.sessions.map((item) => (item === leadEntry ? { ...publicSession(item), project_tools: { problems } }
      : caller.role === 'lead' && planning.is(item) ? { ...publicSession(item), assignment: planning.metadata(item) } : publicSession(item)));
    const config = await settingsStore.load(hub);
    const mode = settingsStore.projectPrCiWaitFor(config, thread.project);
    const pr_ci_wait = thread.multi_repo
      ? { mode, ci_seen_repos: thread.multi_repo.repos.filter(r => settingsStore.projectCiSeenFor(config, r.path)).map(r => r.alias).sort() }
      : { mode, ci_seen: settingsStore.projectCiSeenFor(config, thread.project) };
    const pv = require('./rounds.js').currentCards(thread).reverse().find(c => c.kind === 'post_verify' && !c.retracted_at);
    const post_verify = pv ? { id: pv.id, state: pv.state, head: pv.head, commits: pv.commits } : null;
    const comparison_mode = caller.role === 'sub-lead' && caller.live && !planning.is(caller)
      ? (caller.local_run_id === thread.local_run_id && caller.comparison_build?.mode === 'comparison' ? 'comparison' : 'standalone') : undefined;
    let verification_recovery;
    if (comparison_mode === 'comparison') {
      try { verification_recovery = require('./comparison-recovery.js').list(thread, caller); }
      catch { /* A stale or ambiguous build owner cannot read recovery status. */ }
    }
    return { ...require('./threads.js').baseBranchField(thread), ...require('./base-switch.js').contextField(thread), post_verify, sessions: listed, review_families: await reviewFamilies(hub, thread), verification: settingsStore.effectiveVerification(thread, config), pr_ci_wait, ...(comparison_mode ? { comparison_mode } : {}), ...(verification_recovery?.length ? { verification_recovery } : {}) };
  }
  if (payload.action === 'stop') return stopSession(hub, thread, caller, payload.name);
  if (payload.action === 'start' && payload.post_verify !== undefined && (payload.role !== 'verifier' || caller.role !== 'lead')) throw refusal(422, 'post_verify is only allowed for a lead-started verifier');
  if (payload.action === 'start' && special(thread) && !(thread.project_lead && payload.role === 'researcher')) throw refusal(403, 'the assistant starts threads, not helpers');
  if (payload.action === 'start') require('./handoff.js').refuseFrozen(hub, thread);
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
  if (payload.role === 'verifier' && payload.verification_round && !options.recovery) require('./comparison-replacement.js').guardLaunch(thread, payload.verification_round, payload.verification_slot);
  const launchBinding = {
    request: require('./launch-admission.js').requestDigest(payload),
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

async function stopSession(hub, thread, caller, name) {
  const target = session(thread, name);
  const starter = target.started_by && thread.sessions.find((item) => item.name === target.started_by);
  const canResumeRole = ['lead', 'sub-lead'].includes(caller.role) && starter?.role === caller.role;
  const canStop = target.started_by === caller.name || canResumeRole || (
    caller.role === 'lead' && target.started_by && target.role !== 'lead'
  );
  if (!canStop) throw appError(403, 'only the starter may stop this session');
  if (caller.role === 'sub-lead' && caller.comparison_build?.mode === 'comparison' && target.role === 'verifier' && target.comparison_report) {
    const recovery = require('./comparison-recovery.js');
    const binding = require('./comparison-results.js').binding(thread, target);
    const slot = thread.comparison_rounds?.find(item => item.id === binding.round_id)?.slots.find(item => item.slot === binding.slot);
    const relevant = slot?._report_recovery?.some(item => isDeepStrictEqual(item.binding, binding))
      || (thread._report_lookup_work || []).some(item => isDeepStrictEqual(item.binding, binding) && item.state !== 'settled');
    if (relevant) {
      const saved = recovery.status(thread, caller, binding);
      if (saved.state !== 'found') {
        if (saved.custody?.state !== 'preserved') throw appError(409, 'Confirm recovery custody before stopping this verifier.');
        const route = `/v1/sessions/${encodeURIComponent(target.name)}?recovery_stop=1`;
        const receipt = await hub.call(thread.machine, route, 'DELETE', { thread_id: thread.id, binding });
        if (receipt?.state !== 'stopped') return { pending: true, state: 'unknown' };
        const current = recovery.begin(thread, caller, binding, 'stop-status');
        recovery.apply(thread, caller, binding, 'stop-status', current.token, receipt);
        return finishManagedStop(hub, thread, target, receipt, {
          kind: 'comparison-recovery-stop', ...helperRecovery.identity(target),
          pane_generation: target.pane_generation ?? null,
        });
      }
    }
  }
  return stopManagedSession(hub, thread, target);
}

// Receipt-dependent stop transitions require a fresh, unambiguous listing of the original
// session while the thread lock is held. A missing record or unknown tmux state is not proof.
function legacyStopNeedsProof(thread, target) {
  if (target.role !== 'lead') return false;
  const queue = target.queue?.length ? target.queue : (thread.queues?.[target.name] || []);
  return Boolean(leadInput.hasInheritedPermissionHold(thread, target)
    || target.legacy_completion_hold || queue.some(entry => entry.submit_id && entry._lead_input?.protocol === 'legacy')
    || (leadInput.hasUnresolvedSessionReceipt(thread, target) && !leadInput.hasUnresolvedEnrolledReceipt(thread, target)));
}

function exactStopped(listed, name) {
  if (!Array.isArray(listed)) return false;
  const matches = listed.filter(item => item && item.name === name);
  return matches.length === 1 && matches[0].running === false;
}

async function confirmOriginalStopped(hub, thread, target) {
  try { return exactStopped(await hub.call(thread.machine, '/v1/sessions', 'GET'), target.name); }
  catch { return false; }
}

// The caller holds the thread lock. Authorization is checked by sessionRequest; export
// stops its own sessions through the same lifecycle without needing a session caller.
async function stopManagedSession(hub, thread, target, { cleanup = false } = {}) {
  if (require('./typing-transfers.js').active(hub, thread.id, target.name)) return { pending: true };
  if (succession.gateClosed(target) && target.restart_attempt && require('./handoff.js').frozen(hub, thread)) {
    return { pending: true }; // The gated lifecycle owns exact retirement on Freeze.
  }
  // A planning attempt is released only by its own exact retirement.
  if (planning.is(target)) return planning.stop(hub, thread, target, { legacy: cleanup });
  const route = `/v1/sessions/${encodeURIComponent(target.name)}`;
  if (cleanup) {
    const archive = require('./archive-confirmed.js');
    const find = fresh => fresh.sessions.find(session => session.name === target.name && session.attempt_id === target.attempt_id);
    const apply = (fresh, result) => {
      const current = find(fresh);
      if (current?.live) return finishManagedStop(hub, fresh, current, result);
    };
    if (target.status === 'waiting') {
      return archive.whileOpen(hub, thread.id, async () => {
        const fresh = await hub.thread(thread.id);
        if (find(fresh)?.live && find(fresh).status === 'waiting') return apply(fresh);
      });
    }
    return archive.dispatchCleanup(hub, thread, { kind: 'session', target: target.name, attempt: target.attempt_id },
      `${route}?cleanup_thread_id=${encodeURIComponent(thread.id)}`, {
        needed: fresh => Boolean(find(fresh)?.live),
        proved: (result, error) => !error && result?.ok === true && !result.pending
          && (!legacyStopNeedsProof(thread, target) || confirmOriginalStopped(hub, thread, target)),
        apply,
      });
  }
  let result;
  if (helperRecovery.terminal(target)) return { ok: true };
  if (helperRecovery.helper(target)) {
    if (target.status === 'waiting' && !target.unanswered_start && !target.session_instance) {
      return finishManagedStop(hub, thread, target, null, { kind: 'cancelled-before-launch', attempt: target.attempt_id });
    }
    try { result = await hub.call(thread.machine, route, 'DELETE'); }
    catch (error) {
      if (error.status && error.status !== 404 && error.status < 500) throw error;
    }
    return stopHelperWithRoster(hub, thread, target, result);
  }
  if (target.status !== 'waiting') {
    result = await hub.call(thread.machine, route, 'DELETE');
    if (result?.pending) return result;
  }
  if (legacyStopNeedsProof(thread, target) && !(await confirmOriginalStopped(hub, thread, target))) {
    throw appError(409, `cannot confirm ${target.name} stopped; try again`);
  }
  return finishManagedStop(hub, thread, target, result);
}

async function stopHelperWithRoster(hub, thread, target, result) {
  if (!result?.pending) {
    const roster = await hub.call(thread.machine, '/v1/sessions', 'GET').catch(() => null);
    const remote = helperRecovery.exactObservation(thread, target, roster);
    if (remote?.running === false) {
      return finishManagedStop(hub, thread, target, { ...remote, ...result }, helperRecovery.rosterProof(target, remote));
    }
  }
  target._helper_stop_pending = true;
  await hub.save(thread);
  const matches = result?.name === target.name && result.thread_id === thread.id
    && result.session_instance === target.session_instance && result.pane_generation === target.pane_generation;
  return { pending: true, state: matches && result.state === 'running' ? 'running' : 'unknown', name: target.name,
    thread_id: thread.id, session_instance: target.session_instance, pane_generation: target.pane_generation };
}

async function finishManagedStop(hub, thread, target, result, proof, { unexpected = false } = {}) {
  const wasLive = target.live === true;
  const inheritedPermissionHold = leadInput.hasInheritedPermissionHold(thread, target);
  if (result?.end_reason) target.end_reason = result.end_reason;
  if (hasUnansweredBuild(target)) delete target.unanswered_start;
  target.ended_at = new Date().toISOString();
  endTurn(target, target.ended_at);
  target.live = false;
  quiet.clear(thread, target, 'ended', hub);
  if (target.internal_agents?.length) require('./internal-agents.js').markRecovered(target, target.ended_at);
  target.status = unexpected ? 'ended' : 'stopped';
  delete target.pending_start; clearWait(target);
  await require('./start-problems.js').syncCard(hub, thread);
  if (proof) {
    delete target._helper_stop_pending;
    helperRecovery.capture(thread, target, proof);
  }
  if (inheritedPermissionHold) require('./live-restart.js').closeSessionHolds(thread, target.name);
  if (result && target.role === 'lead') leadInput.retireStoppedLegacyHold(target, thread);
  target.compacting = false;
  delete target.compacting_since;
  leadRecovery.clearOnStop(thread, target);
  delete target.managed_turn_generation;
  delete target.managed_turn_guard;
  dropUnpinnedRefusalFollowUps(thread, target);
  refreshProjectTools(thread);
  quiet.reset(thread, target, true);
  if (wasLive && (result?.end_reason || unexpected)) await notifyEnded(hub, thread, target);
  if (proof && !require('./handoff.js').frozen(hub, thread)) await helperRecovery.reconcile(hub, thread);
  await hub.save(thread);
  return { ok: true };
}

// tmux decides: a listed session with `running: true` is live even if recorded stopped (a failed
// kill records stopped too). Without `running` the machine could not check tmux, so only its record
// can say stopped.
function liveNames(listed) {
  return new Set(
    listed
      .filter((item) => item.running === true || (item.running === undefined && item.status !== 'stopped'))
      .map((item) => item.name),
  );
}

async function notifyEnded(hub, thread, target) {
  if (helperRecovery.helper(target)) {
    const text = `[wc:from app] your session ${target.name} ended${target.end_reason ? `: ${target.end_reason}` : ''}`;
    if (planning.is(target)) {
      await enqueue(hub, thread, resolveLeadRecipient(thread, target.started_by), text, helperRecovery.EXIT_NOTICE);
    } else {
      helperRecovery.capture(thread, target);
      const record = target._helper_recovery;
      if (record && !record.items.length && !target.end_reason) {
        const recipient = helperRecovery.owner(thread, target);
        if (recipient) await enqueue(hub, thread, recipient.name, text, helperRecovery.EXIT_NOTICE);
      }
    }
    return;
  }
  if (target.started_by) {
    const text = `[wc:from app] your session ${target.name} ended${target.end_reason ? `: ${target.end_reason}` : ''}`;
    await enqueue(hub, thread, resolveLeadRecipient(thread, target.started_by), text, 'app', false, { about: target.name });
  } else if (target.role === 'lead' && !target.restart_hold) {
    await quiet.report(hub, thread, target, 'ended', { delivery: 'may_have_been_received' });
  }
}

async function cancelPostVerifySessions(hub, threadId, cardId) {
  await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    for (const target of thread.sessions.filter(s => s.post_verify_card === cardId && s.post_verify_cancel_pending)) {
      try {
        const result = await stopManagedSession(hub, thread, target);
        if (!result?.pending) { delete target.post_verify_cancel_pending; delete target.unanswered_start; await hub.save(thread); }
      } catch { /* retain cancellation intent for the next sweep */ }
    }
  });
}

function needsQueueRetry(thread) {
  if (!thread || !Array.isArray(thread.sessions)) return false;
  if (succession.needsReconcile(thread) || succession.needsGatedReconcile(null, thread)) return true;
  if (thread.archived) return false;
  if (thread._queued_start || thread._peer_outbox?.length || helperRecovery.needsWork(thread)) return true;
  if (require('./report-lookup.js').needsWork(thread)) return true;
  if (thread._deferred_completions?.length || planning.needsWork(thread)) return true;
  if ((thread.comparison_rounds || []).some(round => (round._registrations || []).some(item => item.state === 'pending'))) return true;
  if ((thread.comparison_rounds || []).some(round => round.slots?.some(slot => slot.omission?.state === 'pending'))) return true;
  if (comparisonAttemptsToClose(thread).length) return true;
  return thread.sessions.some((target) => {
    if (!target) return false;
    if (target._message_start || target._message_start_acks?.length) return true;
    if (target.init_gate?.state === 'pending' || succession.gatedRecoveryPending(thread, target)) return true;
    if (target.role === 'lead' && (
      leadInput.hasUnresolvedSessionReceipt(thread, target) || leadInput.hasUnsettledCompletionHold(thread, target)
      || target.deferred_switch || (!target.live && leadInput.hasInheritedPermissionHold(thread, target))
      || target._follow_update_turn?.state === 'active'
      || target._follow_update_detached?.some(leadInput.hasUnresolvedEntryReceipt)
    )) return true;
    if (target.transport === 'native' && (
      leadInput.hasUnresolvedSessionReceipt(thread, target) || leadInput.hasUnsettledCompletionHold(thread, target)
    )) return true;
    if (target.restart_hold) return false;
    if (target.live && (target.recovery || target.pending_submit_reconcile || target.limit_resume === true || hasNativeUsageHold(target))) return true;
    if (target.managed_turn_guard) return true;
    if (target.live && target.turn_ended === false && isValidGeneration(target.managed_turn_generation)
      && target.managed_turn_retry_generation === target.managed_turn_generation) return true;
    return Boolean(target.live && target.queue?.length);
  });
}

function needsPostVerifyCancel(thread) {
  return Boolean(thread && Array.isArray(thread.sessions) && thread.sessions.some((s) => s.post_verify_cancel_pending));
}

async function readThreadForWork(hub, id) {
  const probe = hub.threadWork?.beginProbe?.(id);
  try {
    return await hub.thread(id);
  } catch (error) {
    if (error?.status === 404) {
      if (probe) hub.threadWork.removeIfUntouched(id, probe);
      else hub.threadWork?.remove(id);
      return null;
    }
    throw error;
  } finally {
    if (probe) hub.threadWork?.endProbe?.(id, probe);
  }
}

async function readSnapshotForWork(hub, id) {
  const probe = hub.threadWork?.beginProbe?.(id);
  try {
    return hub.threadSnapshot ? await hub.threadSnapshot(id) : await hub.thread(id);
  } catch (error) {
    if (error?.status === 404) {
      if (probe) hub.threadWork.removeIfUntouched(id, probe);
      else hub.threadWork?.remove(id);
      return null;
    }
    throw error;
  } finally {
    if (probe) hub.threadWork?.endProbe?.(id, probe);
  }
}

function recoverRosterReady(hub, thread, target, remote, observedAt) {
  // The saved launch and pane must match the fresh, positive machine observation.
  // A roster cannot complete an initial or active turn; only the no-prompt launch
  // has no turn whose completion must be observed.
  const freshIdle = target.first_message === false && target.turn_ended === undefined && !target.turn_started_at
    && !target.active_submit_id && !target.active_completion_hold && !target.legacy_completion_hold
    && !target.managed_turn_generation && !Object.keys(target.active_turns || {}).length
    && !(target.turns || []).some(turn => !turn.ended_at);
  // An active launch can become ready, but remains held for its normal completion.
  const awaitingCompletion = typeof target.first_message === 'boolean' && target.turn_ended !== true && !freshIdle;
  const completedStartup = target.first_message === true && target.turn_ended === true
    && target.roster_startup_completion?.session_instance === target.session_instance
    && target.roster_startup_completion?.pane_generation === target.pane_generation;
  if (!target.ready && target.live && target.status === 'starting'
      && (freshIdle || awaitingCompletion || completedStartup)
      && (target.role !== 'lead' || currentLiveLead(thread)?.name === target.name)
      && !target.switching && !target.restart_hold && !target.superseded_at
      && !target.succession_candidate && !succession.ownsStartup(thread, target)
      && !succession.blocksDelivery(thread, target) && !succession.gateClosed(target)
      && !require('./live-restart.js').isEndedRestartIdentity(thread, target.name)
      && !require('./handoff.js').frozen(hub, thread) && !thread._archive_input_hold
      && !require('./archive-confirmed.js').closed(thread)
      && remote?.managed === true && remote.running === true && remote.status === 'ready'
      && remote.thread_id === thread.id && remote.name === target.name
      && typeof target.session_instance === 'string' && target.session_instance.length > 0
      && remote.session_instance === target.session_instance
      && Number.isInteger(target.pane_generation) && remote.pane_generation === target.pane_generation
      && Date.now() - observedAt <= 10_000) {
    target.ready = true;
    target.status = 'ready';
    if (freshIdle) markIdleIfFresh(target);
    else if (awaitingCompletion) target.roster_ready_pending = { session_instance: target.session_instance, pane_generation: target.pane_generation };
    delete target.roster_startup_completion;
    return true;
  }
  return false;
}

// Polls overlap, but each machine request and thread application has its own slot.
// The lock never decides whether to look: other timers take it at the same moments, so a busy thread
// could be passed over at every poll. It only spares a thread whose agents are all there the wait.
const rosterWork = new WeakMap();
const MAX_ROSTER_SLOTS = 32;
async function pollDead(hub) {
  let state = rosterWork.get(hub);
  if (!state) { state = { machines: new Map(), threads: new Map(), threadCursor: 0, reconcile: null }; rosterWork.set(hub, state); }
  const recovering = id => hub._recoveries?.has(id);
  const useIndex = hub.threadWork && hub.initialized !== false;
  const all = useIndex ? null : await hub.allThreads();
  const cancelIds = useIndex ? await hub.threadWork.candidateIds(hub, 'post_verify_cancel') : all.filter(t => t.sessions?.some(s => s.post_verify_cancel_pending)).map(t => t.id);
  const activeIds = useIndex ? await hub.threadWork.candidateIds(hub, 'non_archived') : all.filter(t => !t.archived).map(t => t.id);
  const admit = (id, work) => {
    if (state.threads.has(id) || state.threads.size >= MAX_ROSTER_SLOTS || recovering(id)) return null;
    const promise = Promise.resolve().then(work).catch(() => {}).finally(() => state.threads.delete(id));
    state.threads.set(id, promise);
    return promise;
  };
  // A cancellation can wait for the next poll; its slot and its thread's turn go to the roster check.
  const cancellations = cancelIds.map(id => hub.isThreadLocked?.(id) ? null : admit(id, async () => {
    const thread = await readSnapshotForWork(hub, id);
    if (!thread || hub.isThreadLocked?.(id)) return;
    for (const cardId of new Set((thread.sessions || []).filter(s => s.post_verify_cancel_pending).map(s => s.post_verify_card))) await cancelPostVerifySessions(hub, id, cardId).catch(() => {});
  })).filter(Boolean);
  const getRoster = machine => {
    if (state.machines.has(machine)) return state.machines.get(machine);
    if (state.machines.size >= MAX_ROSTER_SLOTS) return null;
    const observedAt = Date.now();
    const request = Promise.resolve().then(() => hub.call(machine, '/v1/sessions', 'GET'))
      .then(listed => ({ listed, observedAt }))
      .finally(() => state.machines.delete(machine));
    state.machines.set(machine, request);
    return request;
  };
  const offset = activeIds.length ? state.threadCursor % activeIds.length : 0;
  state.threadCursor = activeIds.length ? (offset + MAX_ROSTER_SLOTS) % activeIds.length : 0;
  const jobs = activeIds.slice(offset).concat(activeIds.slice(0, offset)).map(id => admit(id, async () => {
    const snapshot = await readSnapshotForWork(hub, id);
    if (!snapshot || snapshot.archived) return;
    const machine = snapshot.machine;
    const request = getRoster(machine);
    if (!request) return;
    const { listed, observedAt } = await request;
    const snapshotLead = currentLiveLead(snapshot);
    if (snapshotLead && !snapshotLead.ready) {
      require('./delivery-status.js').captureReadiness(hub, snapshot, snapshotLead, listed.find(item => item.name === snapshotLead.name), observedAt);
    }
    const early = liveNames(listed);
    const gone = snapshot.sessions.some((item) => item.live && item.status !== 'waiting' && !early.has(item.name));
    if (!gone && hub.isThreadLocked?.(id)) return;
    const missing = (thread, live) => thread.sessions.filter((item) => (
      (!helperRecovery.helper(item) || planning.is(item)) && item.live && item.status !== 'waiting' && !hasUnansweredBuild(item) && !planning.unsettled(item) && !item.restart_hold && !item.succession_candidate && !item.superseded_at && !succession.ownsStartup(thread, item) && !live.has(item.name)
    ));
    await hub.withThread(id, async () => {
        const thread = await readThreadForWork(hub, id);
        if (!thread || thread.archived || thread.machine !== machine) return;
        let changed = false;
        let wakeDelivery = false;
        for (const target of thread.sessions) {
          if (target.succession_candidate || succession.ownsStartup(thread, target) || hasUnansweredBuild(target)) continue;
          const remote = listed.find((item) => item.name === target.name);
          require('./native-activity').remember(hub, thread, target, remote);
          if (target.live && early.has(target.name) && (!target.launch_confirmed || target.start_unconfirmed)) { target.launch_confirmed = true; delete target.start_unconfirmed; delete target._previous_lead; changed = true; }
          for (const key of ['cli_session_id', 'codex_thread_id', 'agy_conversation_id']) if (remote?.[key] && remote[key] !== target[key]) { target[key] = remote[key]; changed = true; }
          if (remote?.recovered === true && target.live && target.internal_agents?.length && require('./internal-agents.js').markRecovered(target)) changed = true;
          if (recoverRosterReady(hub, thread, target, remote, observedAt)) {
            changed = true;
            wakeDelivery ||= target.turn_ended === true;
          }
        }
        const helpersNeedCheck = thread.sessions.some(target => helperRecovery.helper(target) && !helperRecovery.terminal(target)
          && !planning.is(target) && !hasUnansweredBuild(target) && target.status !== 'waiting'
          && (target._helper_stop_pending || (!target.live && (target.queue?.length || thread.queues?.[target.name]?.length))
            || (target.live && !early.has(target.name))));
        if (!helpersNeedCheck && !missing(thread, early).length) {
          if (changed) await hub.save(thread);
          if (wakeDelivery) setImmediate(() => { if (!hub.closed) hub.retryQueues().catch(() => {}); });
          return;
        }
        // The early listing was taken before this thread's lock, and the wait for the lock can
        // be long; a session started meanwhile is absent from it. Ask again under the lock, where
        // no start for this thread can be in flight, and act only on that answer.
        let fresh, confirming;
        try {
          confirming = await hub.call(machine, '/v1/sessions', 'GET');
          fresh = liveNames(confirming);
        } catch {
          if (changed) await hub.save(thread);
          if (wakeDelivery) setImmediate(() => { if (!hub.closed) hub.retryQueues().catch(() => {}); });
          return;
        }
        if (helpersNeedCheck) {
          for (const target of thread.sessions) {
            if (!helperRecovery.helper(target) || helperRecovery.terminal(target) || planning.is(target)
                || target.status === 'waiting' || hasUnansweredBuild(target)) continue;
            const remote = helperRecovery.exactObservation(thread, target, confirming);
            if (!remote) continue;
            if (!remote.running && (target.live || target._helper_stop_pending || target.queue?.length || thread.queues?.[target.name]?.length)) {
              await finishManagedStop(hub, thread, target, remote, helperRecovery.rosterProof(target, remote),
                { unexpected: !target._helper_stop_pending });
            } else if (remote.running && (target._helper_stop_pending || (!target.live && (target.queue?.length || thread.queues?.[target.name]?.length)))) {
              delete target._helper_stop_pending;
              target.live = true;
              if (!target.queue?.length && thread.queues?.[target.name]?.length) target.queue = thread.queues[target.name];
              thread.queues[target.name] = target.queue;
              if (remote.status === 'ready') target.ready = true;
              target.status = target.ready ? 'ready' : 'starting';
              if (remote.turn_active === true) target.turn_ended = false;
              delete target.ended_at;
              delete target.end_reason;
              changed = true;
              wakeDelivery = true;
            }
          }
        }
        const recover = [];
        for (const target of missing(thread, fresh)) {
          const promotedExit = await succession.confirmPromotedExit(hub, thread, target);
          if (promotedExit === false) continue;
          if (legacyStopNeedsProof(thread, target) && !exactStopped(confirming, target.name)) continue;
          if (planning.is(target)) {
            if (planning.exited(hub, thread, target, confirming.find((item) => item.name === target.name)?.end_reason)) changed = true;
            continue;
          }
          if (thread.project_lead && target.role === 'lead') recover.push(thread.id);
          target.end_reason = confirming.find((item) => item.name === target.name)?.end_reason;
          target.ended_at = new Date().toISOString();
          endTurn(target, target.ended_at);
          target.live = false;
          if (target.internal_agents?.length) require('./internal-agents.js').markRecovered(target, target.ended_at);
          target.status = 'ended';
          if (leadInput.hasInheritedPermissionHold(thread, target)) {
            require('./live-restart.js').closeSessionHolds(thread, target.name);
          }
          leadInput.retireStoppedLegacyHold(target, thread);
          refreshProjectTools(thread);
          leadRecovery.clearOnStop(thread, target);
          delete target.managed_turn_generation;
          delete target.managed_turn_guard;
          dropUnpinnedRefusalFollowUps(thread, target);
          quiet.reset(thread, target, true);
          changed = true;
          if (!promotedExit || !await succession.recordPromotedExit(hub, thread, target)) await notifyEnded(hub, thread, target);
        }
        if (changed) await hub.save(thread);
        if (wakeDelivery) setImmediate(() => { if (!hub.closed) hub.retryQueues().catch(() => {}); });
        // Detached from this sweep: the start may be slow and runs under its own lock turn.
        if (recover.length) {
          projectLead.scheduleRecovery(hub, thread.id);
          require('./project-follow-delivery.js').schedule(hub, thread.id);
        }
    });
  })).filter(Boolean);
  if (!state.reconcile) {
    state.reconcile = require('./live-restart.js').reconcilePending(hub).catch(() => {}).finally(() => { state.reconcile = null; });
  }
  await Promise.allSettled([...cancellations, ...jobs, state.reconcile]);
}

const awaitingWaitingReceipt = target => Boolean(hasUnansweredBuild(target) && target.unanswered_start.from_waiting);

async function retryWaiting(hub) {
  // Only the retry_waiting bucket's records: the predicate covers every branch below.
  const threads = await require('./thread-work.js').snapshotsFor(hub, 'retry_waiting');
  const awaitingReceipt = awaitingWaitingReceipt;
  // Once capacity freed the reservation, no foreground command remained to retry its lost reply.
  for (const snapshot of threads.filter(thread => !thread.archived && thread.sessions.some(awaitingReceipt))) {
    await hub.withThread(snapshot.id, async () => {
      const thread = await hub.thread(snapshot.id);
      if (thread.archived || require('./handoff.js').frozen(hub, thread)) return;
      for (const target of thread.sessions.filter(awaitingReceipt)) {
        if (target.role !== 'lead' && (require('./round-start.js').pending(thread) || require('./base-switch.js').preparing(thread))) continue;
        await resumeUnanswered(hub, thread, target).catch(() => {});
      }
    }).catch(() => {});
  }
  const waiting = threads.flatMap((t) => t.sessions.filter((s) => s.live && s.status === 'waiting').map((s) => ({ thread: t.id, name: s.name, role: s.role, package_of: t.package_of || null, restart_attempt: s.restart_attempt || null, at: s.created_at }))).sort((a, b) => a.at.localeCompare(b.at));
  for (const item of waiting) {
    if (item.role !== 'lead' && threads.some(t => t.id === item.thread && (require('./round-start.js').pending(t) || require('./base-switch.js').preparing(t)))) continue;
    if (threads.some((t) => t.id === item.thread && t.sessions.some((s) => s.name === item.name && planning.is(s)))) {
      // Not awaited: slow placement must not hold up other waiting starts and queue retries.
      planning.launch(hub, item.thread, item.name).catch(() => {});
      continue;
    }
    if (item.role === 'lead' && item.restart_attempt) {
      await require('./live-restart.js').resumeWaiting(hub, item.thread, item.name, item.restart_attempt).catch(() => {});
      continue;
    }
    const retry = async () => {
      const thread = await hub.thread(item.thread);
      const target = thread.sessions.find((s) => s.name === item.name && s.live && s.status === 'waiting');
      if (target) {
        if (target.role === 'lead' && thread.package_of) {
          if (thread.archived) throw appError(409, 'this thread is archived');
          await require('./threads.js').assertPackageMemberStartAllowed(hub, thread);
        }
        let started;
        try { started = await startSession(hub, thread, { ...target.pending_start, _waiting: target }); }
        catch (error) { await projectLead.waitingStart(hub, thread.id, item.name, error).catch(() => {}); throw error; }
        finally { await require('./start-problems.js').closeEnded(hub, thread.id); }
        await projectLead.waitingStart(hub, thread.id, item.name, null);
        if (thread.imported && started.role === 'lead' && started.status !== 'waiting') await deliver(hub, thread, started);
      }
    };
    const start = item.role === 'lead' && item.package_of
      ? hub.withCoordinatedThread(item.thread, retry)
      : hub.withThread(item.thread, retry);
    await start.catch(() => {});
  }
  await Promise.all(threads.map(async snapshot => {
    if (succession.needsGatedReconcile(hub, snapshot)) await succession.reconcileGated(hub, snapshot.id);
    if (succession.needsReconcile(snapshot)) {
      await succession.reconcile(hub, snapshot.id, snapshot._succession.attempt_id);
      return;
    }
    const target = currentLiveLead(snapshot);
    if (snapshot.archived || !target?.queue?.length) return;
    await hub.withCoordinatedThread(snapshot.id, async () => {
      const thread = await hub.thread(snapshot.id);
      const lead = currentLiveLead(thread);
      if (lead) {
        if (succession.ownedLimit(thread, lead)) await succession.refreshOwnedLimit(hub, thread, lead);
        await deliver(hub, thread, lead, { successionOnly: true, coordinated: true });
      }
    }).catch(() => {});
  }));
  for (const t of threads.filter((item) => !item.archived && item.sessions.some((s) => s.live && s.recovery))) {
    await hub.withThread(t.id, async () => {
      const thread = await hub.thread(t.id);
      for (const target of thread.sessions) {
        if (target.live && target.recovery && !target.restart_hold) {
          await leadRecovery.tick(hub, thread, target, { applyProjectTools, enqueue, deliver });
        }
      }
    }).catch(() => {});
  }
}
async function releaseLimits(hub) {
  for (const listed of await require('./thread-work.js').snapshotsFor(hub, 'limited_live')) await hub.withThread(listed.id, async () => {
    const thread = await hub.thread(listed.id);
    if (require('./handoff.js').frozen(hub, thread)) return;
    for (const target of thread.sessions) if (target.live && !target.restart_hold && !succession.blocksDelivery(thread, target)) {
      await restoreNativeUsageDeadline(hub, thread, target);
      if (!target.limited_until || Date.parse(target.limited_until) > (hub.now?.() ?? Date.now())) continue;
      if (target.recovery) {
        delete target.limited_until;
        await leadRecovery.tick(hub, thread, target, { applyProjectTools, enqueue, deliver });
      } else {
        await settleExpiredLimit(hub, thread, target, { deliver: true });
      }
    }
  });
}

async function tryDeferredAutoSwitch(hub, thread, target) {
  if (!target?.live || target.restart_hold || target.switching || succession.blocksDelivery(thread, target) || succession.ownedLimit(thread, target)) return false;
  if (!connectors.byProvider(target.provider)?.capabilities.liveSwitch) return false;
  const selection = await chooseSwitch(hub, thread, target);
  if (!selection) return false;
  const id = crypto.randomUUID(), from = target.account, account = selection.account;
  target.switching = { id, to: account.id, at: new Date().toISOString(), from, source_generation: target.pane_generation ?? null };
  delete target.limited_until;
  delete target.quiet_check_at;
  delete target.managed_turn_generation;
  const body = { switch_id: id, account: { id: account.id, dir: account.id === `default-${target.provider}` ? null : `~/.wheelchair/accounts/${account.id}` }, model: target.model ?? null, ...sessionProject(thread) };
  await hub.save(thread);
  setImmediate(() => requestSwitch(hub, thread.id, target.name, id, from, account, { machine: thread.machine, body }).catch(() => {}));
  return true;
}

function migrateSettledEndedLeadQueues(hub, thread) {
  const liveLead = currentLiveLead(thread);
  if (!liveLead || liveLead.restart_hold) return false;
  const threads = require('./threads.js');
  let migrated = false;
  for (const s of thread.sessions || []) {
    if (s.role !== 'lead' || s.live || s.name === liveLead.name || leadInput.hasInheritedPermissionHold(thread, s)) continue;
    const raw = (s.queue?.length ? s.queue : thread.queues?.[s.name]) || [];
    if (!raw.length) continue;
    const settled = [];
    const stillUnresolved = [];
    for (const entry of raw) {
      if (leadInput.hasUnresolvedEntryReceipt(entry)) stillUnresolved.push(entry);
      else if (entry.source !== 'follow_update') settled.push(entry);
    }
    if (!settled.length && stillUnresolved.length === raw.length) continue;
    const filtered = threads.filterLeadQueueItems(thread, settled);
    s.queue = stillUnresolved;
    thread.queues ||= {};
    if (stillUnresolved.length) thread.queues[s.name] = stillUnresolved;
    else delete thread.queues[s.name];

    liveLead.queue ||= [];
    const hasRestartContext = liveLead.queue[0]?.restart_context === true || ['context', 'initialize'].includes(liveLead.queue[0]?.source);
    const insertAt = hasRestartContext ? 1 : 0;
    liveLead.queue.splice(insertAt, 0, ...filtered);
    if (filtered.some((entry) => ['user', 'card'].includes(entry.source))) planning.inherit(liveLead, filtered);
    thread.queues[liveLead.name] = liveLead.queue;
    migrated = true;
  }
  if (refreshRestartContextEntry(hub, thread, liveLead, { threads })) {
    migrated = true;
  }
  return migrated;
}

async function retirementFenced(hub, thread) {
  if (!thread.project_lead) return false;
  const canonical = await settingsStore.canonicalMachine(hub, thread.machine);
  return hub.removingProjects?.has(settingsStore.projectKey(canonical, thread.project))
    || await projectLead.deleted(hub, thread.project)
    || (thread.project_lead_generation || 0) !== (await projectLead.currentGeneration(hub, thread)).generation;
}

async function reconcileLeadThread(hub, thread, { pendingOrdinary } = {}) {
  const liveRestart = require('./live-restart.js');
  let changed = false;
  const retirementFence = await retirementFenced(hub, thread);
  const applyCompletion = async (h, t, target, completion, receiptSubmitId = null) => {
    return event(h, { ...completion, thread_id: t.id }, new Date().toISOString(), { deliver: false, thread: t, skipDefer: true, receiptSubmitId });
  };
  const applyReceiptCompletion = async (h, t, target, completion, receipt, receiptSubmitId = null, settlingEntryId = null, settlingEntrySource = null) => {
    const sameEndedTurn = receipt?.turn_state === 'ended' && receipt.turn_id && receipt.turn_id === (completion.receipt_turn_id || completion.turn_id);
    return event(h, { ...completion, thread_id: t.id }, new Date().toISOString(), { deliver: false, thread: t, skipDefer: true, skipFollowBoundary: Boolean(sameEndedTurn), receiptResult: true, receiptSubmitId, settlingEntryId, settlingEntrySource });
  };

  for (const target of thread.sessions || []) {
    if (target.role !== 'lead' && target.transport !== 'native') continue;
    // The live ordinary dispatch still owns this reservation. A compatibility receipt
    // can show the paste before the submit reply delivers its managed turn generation.
    if (target.name === pendingOrdinary?.name) continue;
    if (target.role === 'lead') {
      const queue = target.queue?.length ? target.queue : (thread.queues?.[target.name] || []);
      const inheritedPermissionHold = leadInput.hasInheritedPermissionHold(thread, target)
        && !liveRestart.isEndedRestartIdentity(thread, target.name);
      const hasConfirmedStopWork = target.legacy_completion_hold
        || inheritedPermissionHold
        || queue.some(entry => entry?._lead_input?.protocol === 'legacy' && entry._lead_input.state === 'no_effect');
      if (hasConfirmedStopWork && target.live === false && target.ended_at
          && await confirmOriginalStopped(hub, thread, target)) {
        if (inheritedPermissionHold) {
          liveRestart.closeSessionHolds(thread, target.name);
          changed = true;
        }
        if (leadInput.retireStoppedLegacyHold(target, thread)) changed = true;
      }
    }
    const res = await leadInput.reconcileSessionReceipts(hub, thread, target, {
      retired: retirementFence,
      applyCompletion: applyReceiptCompletion,
      reconcileLegacyEntry: async (h, t, tgt, entry) => {
        if (entry?._managed_retry && (entry._lead_input?.protocol !== 'legacy' || entry._managed_retry.managed_ambiguous) && !tgt.pending_submit_reconcile && !tgt.recovery && tgt.live && !retirementFence) {
          return { changed: false, unresolved: false };
        }
        return leadRecovery.reconcileLegacySubmit(h, t, tgt, entry, {
          allowUnknownClear: Boolean(
            !retirementFence && leadRecovery.isProtectedLead(tgt)
            && entry?._lead_input?.protocol !== 'legacy'
            && (tgt.live || tgt.pending_submit_reconcile || tgt.recovery),
          ),
        });
      },
    });
    if (res.changed) changed = true;

    if (target.role === 'lead' && !target.live && target.active_submit_id && await leadRecovery.refreshActiveSubmit(hub, thread, target)) {
      changed = true;
    }

    if (await leadInput.reconcileCompletionHold(hub, thread, target, { applyCompletion })) {
      changed = true;
    }

    if (target.role === 'lead' && target._follow_update_turn?.state === 'active'
        && await require('./project-follow-delivery.js').reconcileActiveTurn(hub, thread, target)) {
      changed = true;
    }
  }

  if (Array.isArray(thread._deferred_completions) && thread._deferred_completions.length) {
    const remaining = [];
    for (const item of thread._deferred_completions) {
      const tgt = thread.sessions.find((s) => s.name === item.payload?.session);
      if (tgt && leadInput.hasUnresolvedEnrolledReceipt(thread, tgt)) {
        remaining.push(item);
        continue;
      }
      await event(hub, { ...item.payload, thread_id: thread.id }, item.received_at || new Date().toISOString(), { deliver: false, thread, skipDefer: true });
      changed = true;
    }
    if (remaining.length) thread._deferred_completions = remaining;
    else if (thread._deferred_completions) { delete thread._deferred_completions; changed = true; }
  }

  if (retirementFence) {
    if (changed) await hub.save(thread);
    return changed;
  }

  if (liveRestart.settleReplacedPermissionHolds(thread, currentLiveLead(thread))) changed = true;
  const replacement = currentLiveLead(thread);
  if (replacement && !leadInput.hasUnresolvedOtherLead(thread, replacement.name)
      && followThrough.records(thread).some((record) => record.lead !== replacement.name && record.state !== 'settled')) {
    // A late receipt may establish the old lead's answer after restart was requested.
    // Weigh that answer before transferring ownership or refreshing the queued context.
    const before = JSON.stringify(thread.follow_through);
    await followThrough.settleOutgoing(hub, thread);
    followThrough.transfer(thread, replacement.name);
    if (JSON.stringify(thread.follow_through) !== before) changed = true;
  }
  if (migrateSettledEndedLeadQueues(hub, thread)) {
    changed = true;
  }

  for (const target of thread.sessions || []) {
    if (target.role !== 'lead' || !target.deferred_switch) continue;
    if (target.name === pendingOrdinary?.name) continue;
    if (succession.blocksDelivery(thread, target) || succession.ownedLimit(thread, target)) continue;
    if (await leadInput.evaluateDeferredSwitch(hub, thread, target, { trySwitch: tryDeferredAutoSwitch })) {
      changed = true;
    }
  }

  planning.reconcile(hub, thread);
  if (planning.adopt(hub, thread)) changed = true;

  if (changed) await hub.save(thread);
  return changed;
}

async function reconcileStartup(hub) {
  const threads = await hub.allThreads();
  for (const listed of threads) {
    if (listed.archived) continue;
    if (succession.needsReconcile(listed)) await succession.reconcile(hub, listed.id, listed._succession.attempt_id);
    if (succession.needsGatedReconcile(hub, listed)) await succession.reconcileGated(hub, listed.id);
    await hub.withThread(listed.id, async () => {
      const thread = await hub.thread(listed.id);
      if (thread.archived) return;
      await reconcileLeadThread(hub, thread);
      const lead = currentLiveLead(thread);
      if (lead?.init_gate?.state === 'pending') await deliverInitialization(hub, thread, lead);
      if (succession.gatedRecoveryPending(thread, lead)) await hub.save(thread);
    }).catch(() => {});
  }
}

function comparisonAttemptsToClose(thread) {
  const rounds = (thread.comparison_rounds || []).filter(round => round.local_run_id === thread.local_run_id && isDeepStrictEqual(round.build, thread.comparison_build));
  const latest = rounds.at(-1)?.id;
  return rounds.flatMap(round => round.slots.flatMap(slot => {
    if (slot.omission?.state === 'pending') return [];
    const retired = latest === round.id && !slot.omission ? slot.children.slice(0, -1) : slot.children;
    return retired.filter(child => !(round._closed_children || []).includes(child.name)).flatMap(child => {
      const reporter = thread.sessions.find(s => s.name === child.name && s.attempt_id === child.attempt_id);
      return reporter && !reporter.live && reporter.launch_confirmed !== false ? [{ round, reporter }] : [];
    });
  }));
}

async function closeComparisonAttempts(hub, id, snapshot) {
  const workflow = require('./comparison-workflow.js');
  await Promise.all(comparisonAttemptsToClose(snapshot).map(async ({ round, reporter }) => {
    let receipt;
    try {
      receipt = await workflow.closeAttempt(snapshot, round.id, reporter, payload => hub.call(snapshot.machine, '/v1/comparisons/abandon', 'POST', payload));
    } catch { return; }
    if (receipt?.abandoned !== true) return;
    await hub.withCoordinatedThread(id, async () => {
      const current = await readThreadForWork(hub, id);
      if (!current || current.machine !== snapshot.machine) return;
      const pending = comparisonAttemptsToClose(current).find(item => item.round.id === round.id && item.reporter.name === reporter.name && item.reporter.attempt_id === reporter.attempt_id);
      if (!pending) return;
      (pending.round._closed_children ||= []).push(reporter.name);
      for (const registration of pending.round._registrations || []) {
        if (registration.state !== 'pending' || registration.payload.session !== reporter.name || registration.payload.attempt_id !== reporter.attempt_id) continue;
        if (!workflow.classifyRegistration(current, pending.round.id, registration.result_id).historical) registration.state = 'abandoned';
      }
      await hub.save(current);
    });
  }));
}

// Keep transport outside the coordinated thread lock, then verify the saved registration.
async function retryVerifierRegistrations(hub, id, snapshot) {
  const closing = new Set(comparisonAttemptsToClose(snapshot).map(item => item.reporter.name));
  const omitted = new Set((snapshot?.comparison_rounds || []).flatMap(round => {
    const slot2 = round?.slots?.[1];
    return slot2?.omission ? (slot2.children || []).map(child => `${round.id}\0${child.name}\0${child.attempt_id}`) : [];
  }));
  const candidates = (snapshot?.comparison_rounds || []).flatMap(round =>
    (round._registrations || []).filter(item => item.state === 'pending' && (item.historical || require('./comparison-workflow.js').historical(snapshot, round) || !closing.has(item.payload.session))
      && !omitted.has(`${round.id}\0${item.payload.session}\0${item.payload.attempt_id}`))
      .map(item => ({ round: round.id, item: structuredClone(item) })));
  for (const { round, item } of candidates) {
    const workflow = require('./comparison-workflow.js');
    const dispatched = await hub.withCoordinatedThread(id, async () => {
      const thread = await readThreadForWork(hub, id);
      if (!thread || thread.machine !== item.machine) return null;
      let current;
      try { current = workflow.registration(thread, round, item.result_id); } catch { return null; }
      if (!isDeepStrictEqual(current, item) || current.state !== 'pending') return null;
      const classified = workflow.classifyRegistration(thread, round, item.result_id);
      if (!isDeepStrictEqual(current, classified)) await hub.save(thread);
      return classified;
    });
    if (!dispatched) continue;
    let receipt;
    try { receipt = await hub.call(dispatched.machine, '/v1/comparisons/verifier-report', 'POST', dispatched.payload); }
    catch { continue; }
    await hub.withCoordinatedThread(id, async () => {
      const thread = await readThreadForWork(hub, id);
      if (!thread) return;
      let current;
      try { current = workflow.registration(thread, round, item.result_id); } catch { return; }
      if (!isDeepStrictEqual(current, dispatched) || thread.machine !== dispatched.machine) return;
      const classified = workflow.classifyRegistration(thread, round, item.result_id);
      if (!isDeepStrictEqual(current, classified)) { await hub.save(thread); return; }
      try { workflow.reconcile(thread, round, item.result_id, receipt); } catch { return; }
      await hub.save(thread);
    });
  }
}

async function retryComparisonOmissions(hub, id, snapshot) {
  if (!snapshot || snapshot.archived || snapshot.frozen) return;
  const rounds = (snapshot.comparison_rounds || []).filter(round =>
    round.local_run_id === snapshot.local_run_id
    && isDeepStrictEqual(round.build, snapshot.comparison_build)
    && round.slots?.[1]?.omission?.state === 'pending');
  for (const round of rounds) {
    const omission = structuredClone(round.slots[1].omission);
    const slot2Sessions = (round.slots[1].children || []).map(child =>
      (snapshot.sessions || []).find(s => s.name === child.name && s.attempt_id === child.attempt_id));
    if (slot2Sessions.some(s => !s || s.live || s.status !== 'stopped' || s.role !== 'verifier')) continue;
    let reply;
    try {
      await confirmSlot2Stopped(hub, snapshot.machine, slot2Sessions);
      reply = await deliverComparisonOmission(hub, snapshot.machine, snapshot, round.id, omission, slot2Sessions);
    } catch (error) {
      const status = Number(error?.status);
      if (status === 400 || status === 403 || status === 422) {
        await hub.withCoordinatedThread(id, async () => {
          const current = await readThreadForWork(hub, id);
          const target = (current?.comparison_rounds || []).find(r => r.id === round.id);
          if (current && current.machine === snapshot.machine && target?.slots?.[1]?.omission?.state === 'pending'
            && isDeepStrictEqual(target.slots[1].omission, omission)) {
            delete target.slots[1].omission;
            await hub.save(current);
          }
        }).catch(() => {});
      }
      continue;
    }
    await hub.withCoordinatedThread(id, async () => {
      const current = await readThreadForWork(hub, id);
      if (!current || current.archived || current.frozen || current.machine !== snapshot.machine
        || current.local_run_id !== snapshot.local_run_id
        || !isDeepStrictEqual(current.comparison_build, snapshot.comparison_build)) return;
      const target = (current.comparison_rounds || []).find(r => r.id === round.id);
      if (target?.slots?.[1]?.omission?.state !== 'pending') return;
      let applied;
      try { applied = applyOmissionReceipt(current, round.id, omission, reply); } catch { return; }
      if (!applied.alreadyAccepted) await hub.save(current);
    });
  }
}

// Retry only queues that could have accepted a message now. Each thread gets its existing
// lock, and one bad machine must not stop the timer from reaching another thread.
const queueRetrySlots = new WeakMap();
const MAX_QUEUE_RETRY_SLOTS = 32;
async function retryQueues(hub) {
  const candidateIds = hub.threadWork && hub.initialized !== false
    ? await hub.threadWork.candidateIds(hub, 'queue_retry')
    : (await hub.allThreads()).filter(needsQueueRetry).map((thread) => thread.id);
  let state = queueRetrySlots.get(hub);
  if (!state) { state = { slots: new Map(), cursor: 0 }; queueRetrySlots.set(hub, state); }
  const { slots } = state;
  const offset = candidateIds.length ? state.cursor % candidateIds.length : 0;
  const ordered = candidateIds.slice(offset).concat(candidateIds.slice(0, offset));
  state.cursor = candidateIds.length ? (offset + MAX_QUEUE_RETRY_SLOTS) % candidateIds.length : 0;
  await Promise.all(ordered.map((id) => {
    if (slots.has(id)) return null;
    if (slots.size >= MAX_QUEUE_RETRY_SLOTS || hub.isThreadLocked?.(id)) return null;
    const work = (async () => {
      try {
        const snapshot = await readSnapshotForWork(hub, id);
        if (snapshot) await Promise.all([
          require('./peer-log.js').retry(hub, snapshot),
          require('./report-lookup.js').retry(hub, id, snapshot, settleMatchedReport),
          retryVerifierRegistrations(hub, id, snapshot),
          closeComparisonAttempts(hub, id, snapshot),
          retryComparisonOmissions(hub, id, snapshot),
        ]);
        const lead = snapshot && currentLiveLead(snapshot);
        if (lead?._native_stop && !lead._native_stop.ack) require('./native-control').schedule(hub, id, lead._native_stop.id);
        if (lead?.ready && lead.transport !== 'native' && lead.turn_ended === false && lead.queue?.length) {
          await require('./delivery-status.js').probeCompletionProof(hub, snapshot, lead);
        }
        if (snapshot && succession.needsReconcile(snapshot)) await succession.reconcile(hub, id, snapshot._succession.attempt_id);
        if (snapshot && succession.needsGatedReconcile(hub, snapshot)) await succession.reconcileGated(hub, id);
        const split = { jobs: [], notices: [] };
        let followReconcileWake = false;
        try {
          await hub.withCoordinatedThread(id, async () => {
            const thread = await readThreadForWork(hub, id);
            if (!thread || thread.archived) return;
            if (thread._queued_start) return projectLead.startQueued(hub, thread);
            const pendingOrdinary = splitState(hub).inflight.get(id);
            const reconciled = await reconcileLeadThread(hub, thread, { pendingOrdinary });
            if (reconciled && thread.project_lead) followReconcileWake = true;
            if (await retirementFenced(hub, thread)) return;
            if (await helperRecovery.reconcile(hub, thread)) await hub.save(thread);
            const lead = thread.sessions.find(target => target.name === thread.active_lead);
            if (succession.gatedRecoveryPending(thread, lead)) await hub.save(thread);
            for (const target of thread.sessions) {
              if (!target._helper_stop_pending && (target._message_start || target._message_start_acks?.length)
                  && (!helperRecovery.terminal(target) || target._message_start?.ack_pending || target._message_start_acks?.length)) await tickMessageStart(hub, thread, target);
              if (target.init_gate?.state === 'pending') await deliverInitialization(hub, thread, target);
              if (target.name !== pendingOrdinary?.name && !target.restart_hold && !succession.blocksDelivery(thread, target)) {
                if (target.live && target.recovery) {
                  await leadRecovery.tick(hub, thread, target, { applyProjectTools, enqueue, deliver });
                } else if (target.live && target.pending_submit_reconcile) {
                  const subReconcile = await leadRecovery.reconcileQueuedSubmits(hub, thread, target);
                  if (!subReconcile.unresolved) {
                    delete target.pending_submit_reconcile;
                    await hub.save(thread);
                  } else if (subReconcile.changed) {
                    await hub.save(thread);
                  }
                }
                const previous = thread._succession;
                const ownedReset = target.limited_until && previous?.predecessor === target.name
                  && previous.limit_owned?.limited_until === target.limited_until;
                if (target.live && hasNativeUsageHold(target)) await checkNativeUsageHold(hub, thread, target);
                else if (ownedReset || target.managed_turn_guard || target.limit_resume !== undefined) await settleExpiredLimit(hub, thread, target, { deliver: false });
                if (canRecover(hub, thread, target)) await recoverManagedTurn(hub, thread, target);
                if (!await collectTurnInput(hub, thread, target, split)
                    && canDeliver(hub, thread, target, false, Boolean(succession.ownedLimit(thread, target)))) {
                  await deliver(hub, thread, target, { coordinated: true, split });
                }
              }
              const blockReason = deliveryBlockReason(hub, thread, target, false, Boolean(succession.ownedLimit(thread, target)));
              const watchdogChanged = await require('./delivery-checks.js').checkQueueWatchdog(hub, thread, target, {
                canDeliver: !blockReason,
                blockReason,
                isCompacting,
              });
              if (watchdogChanged) await hub.save(thread);
            }
          });
        } finally {
          // The machine call runs only after the thread lock is released.
          for (const notice of split.notices) turnInput.sendNotice(hub, notice.thread, notice.name, notice.body);
          for (const job of split.jobs) await runSplitJob(hub, job).catch(() => {});
          if (followReconcileWake && !split.jobs.length && !hub.closed) {
            setImmediate(() => { if (!hub.closed) require('./project-follow-delivery.js').schedule(hub, id); });
          }
        }
      } catch {
        // The next interval retries this queue; timer failures never escape the hub.
      }
    })().finally(() => slots.delete(id));
    slots.set(id, work);
    return work;
  }));
}

module.exports = {
  applyProjectLeadCapabilities,
  awaitingWaitingReceipt,
  setWaitDetail,
  clearWait,
  COMPACT_HOLD_TIMEOUT_MS,
  isCompacting,
  ALLOWED_START,
  SESSION_ROLES,
  deliver,
  deliverInitialization,
  retryOrdinaryHead,
  retryRosterReadiness,
  retryHeadIdentity,
  wakeOrdinary,
  isFollowUpdateDispatching,
  releaseTransferred,
  canDeliver,
  deliveryBlockReason,
  hasSuccessionWork,
  enqueue,
  event,
  cancelPostVerifySessions,
  needsPostVerifyCancel,
  needsQueueRetry,
  pollDead,
  reconcileLeadThread,
  reconcileStartup,
  retryQueues,
  settleMatchedReport, recoveryForStart, prepareRecovery, dispatchRecovery, settleRecovery, verificationSettle, replayRecoveryStarts,
  retryWaiting,
  applyProjectTools,
  refreshProjectTools,
  startOnMachine,
  recordStartFailure,
  splitTargetGate,
  admittedSplitReceipt,
  notifyEnded,
  sendNow, requestSendNow,
  takeBack,
  isTakeBackableUserEntry,
  releaseLimits,
  settleExpiredLimit,
  publicQueues,
  publicSession,
  newSessionName,
  resolveModel,
  resolveScout,
  preparePlacement,
  replacementPlacement,
  buildStartBody,
  sessionProject,
  adoptLeadReceipt,
  beginTurn,
  endTurn,
  noteVisibility,
  markIdleIfFresh,
  session,
  sessionRequest,
  verificationOpen,
  verificationOmit,
  startSession,
  resumeUnanswered,
  stopManagedSession,
  exactStopped,
  confirmOriginalStopped,
  restoreUnresolvedEntriesToOriginals,
  migrateSettledEndedLeadQueues,
  refreshRestartContextEntry,
};
