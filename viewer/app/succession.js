'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const policy = require('./succession-policy.js');
const settingsStore = require('./settings.js');
const usage = require('./usage.js');
const leadInput = require('./lead-input.js');
const { currentLiveLead } = require('./lead-recipient.js');
const { special } = require('./assistant.js');
const { isMultiRepoThread, primaryRepo } = require('./multi-repo.js');
const { cliOf, PROVIDERS } = require('./providers.js');
const { appError } = require('./state.js');
const connectors = require('../../connectors');
const { PHYSICAL_PROVIDER, selectionKeyForPool } = connectors.antigravitySelection;

const PREPARATION_MS = 60_000;
const INITIALIZATION_MS = 120_000;
// ACP handoffs use sequential 32 KiB pages and can need a separate
// one-time decision for each. Keep the normal two-minute deadline,
// and allow bounded extra time for large native handoffs.
function initializationDeadline(now, lead, text) {
  const pages = lead.transport === 'native' && connectors.manifest(lead.cli)?.nativeAcp
    ? Math.ceil(text.length / 32768) : 0;
  const extra = Math.min(13 * 60000, Math.max(0, pages - 1) * 30000);
  return new Date(now + INITIALIZATION_MS + extra).toISOString();
}
const CALL_MS = 5_000;
// Between launches of a restart whose model the machine refused: the hub's catalog and the
// machine disagree until a fresh catalog settles it, so at most one attempt per interval.
const UNAVAILABLE_RETRY_MS = 30_000;
const advancing = new WeakMap();
const cleaning = new WeakMap();
const restarting = new WeakMap();
const gatedWork = new WeakMap();
// Pooled gated start POSTs this hub process has outstanding, by launch id. A lost POST of an
// earlier process is not here, so its saved dispatch is looked up and may be repeated.
const gatedPosts = new WeakMap();

function pending(thread) {
  return thread?._succession?.state === 'pending';
}

function blocksDelivery(thread, lead) {
  return Boolean(lead.succession_candidate || lead.succession_failed || lead.superseded_at || gateClosed(lead)
    || (pending(thread) && thread._succession.predecessor === lead.name)
    || (gatedPending(thread) && thread._gated_restart.phase === 'stopping' && thread._gated_restart.from === lead.name));
}

function gateClosed(lead) {
  return Boolean(lead?.init_gate && lead.init_gate.state !== 'open');
}

function needsReconcile(thread) {
  const op = thread._succession;
  return pending(thread) || Boolean(!thread.archived && op?.state === 'promoted'
    && (!op.predecessor_stopped_at || op.recovery_required));
}

function ownedLimit(thread, lead) {
  const op = thread._succession;
  return op?.predecessor === lead.name && Date.parse(op.limit_owned?.limited_until) > Date.now()
    ? op.limit_owned.limited_until : null;
}

function recordOwnedLimit(thread, lead, limitedUntil) {
  if (thread._succession?.predecessor !== lead.name || (!pending(thread) && !ownedLimit(thread, lead))) return false;
  thread._succession.limit_owned = { limited_until: limitedUntil };
  return true;
}

async function refreshOwnedLimit(hub, thread, predecessor) {
  // The physical account's reading is the Gemini pool's; it says nothing of a third-party lead.
  if (!predecessor?.account || policy.leadQuotaPool(predecessor) === 'third-party') return;
  const reading = (await usage.readings(hub))[predecessor.account];
  if (!(Date.parse(reading?.limited_until) > Date.now())
      || reading.limited_until === predecessor.limited_until
      || Date.parse(reading.at) < Date.parse(predecessor.limit_observed_at)) return;
  if (recordOwnedLimit(thread, predecessor, reading.limited_until)) {
    predecessor.limited_until = reading.limited_until;
    predecessor.limit_observed_at = reading.at;
    await hub.save(thread);
  }
}

function admitted(hub, thread, lead) {
  return !special(thread) && !thread.package && !thread.archived && !thread._archive_input_hold && !require('./handoff.js').frozen(hub, thread)
    && !require('./live-restart.js').isPending(thread)
    && lead?.live && lead.ready && lead.turn_ended === true && currentLiveLead(thread)?.name === lead.name
    && !lead.switching && !lead.deferred_switch && (!lead.init_gate || lead.init_gate.state === 'open');
}

function settled(thread, lead) {
  return !leadInput.hasUnresolvedDelivery(thread)
    && !leadInput.hasBufferedDraft(lead) && !leadInput.hasInheritedPermissionHold(thread, lead);
}

function idleEnrollment(lead, status) {
  return lead._lead_input_enrollment?.state === 'committed'
    && status?.protocol === 1 && status.enrolled === true && !status.turn_id && status.idle_boundary
    && !leadInput.hasIdentityDisagreement(lead, status)
    && (!status.enrollment_id || status.enrollment_id === lead._lead_input_enrollment.id);
}

// The usage that can trigger succession of this lead: a third-party Antigravity lead reads
// its own pool on its own machine and admission generation, never the Gemini account.
async function leadReading(hub, thread, lead, readings, settings) {
  if (policy.leadQuotaPool(lead) !== 'third-party') return readings[lead.account];
  if (typeof lead.sign_in_generation !== 'string' || !lead.sign_in_generation) return null;
  const decision = await usage.thirdPartyEligibility(hub, {
    account: lead.account, machine: lead.machine || thread.machine,
    sign_in_generation: lead.sign_in_generation, leave: settings.leave,
  }).catch(() => null);
  return decision?.reading || null;
}

// The durable start identity of an Antigravity placement: its pool, admission generation and
// target machine, saved on the session and sent explicitly in the start body.
function poolIdentity(selection, machine) {
  if (!selection?.quota_pool) return {};
  return {
    quota_pool: selection.quota_pool, machine,
    ...(selection.sign_in_generation ? { sign_in_generation: selection.sign_in_generation } : {}),
  };
}

function poolBody(session) {
  if (!session?.quota_pool) return {};
  return { quota_pool: session.quota_pool, ...(session.sign_in_generation ? { sign_in_generation: session.sign_in_generation } : {}) };
}

// Only a pooled start of a split-quota connector goes through retire-if-unadmitted.
function splitStart(session) {
  return Boolean(session?.quota_pool && connectors.manifest(session.cli)?.usage?.splitQuotas);
}

async function projectAdmitted(hub, thread) {
  try {
    await settingsStore.projectAdmission(hub, thread.machine, thread.project);
    if (thread.package_of) await require('./threads.js').assertPackageMemberStartAllowed(hub, thread);
    return true;
  } catch (error) {
    if (error.status) return false;
    throw error;
  }
}

async function assessApproval(hub, thread) {
  const approval = (!thread.round && thread.pinned?.approval) || require('./rounds.js').currentCards(thread).findLast(card => card.kind === 'approval');
  if (!approval) return {};
  const remote = require('./remote-plan.js');
  let status;
  if (thread.slug && await remote.isRemote(hub, thread)) {
    const snapshot = await planStatus(hub, thread);
    if (snapshot?.dirty === false) status = snapshot.plan_status;
  } else {
    // An unreadable plan does not prove the approval was invalidated.
    status = await require('./views.js').readStatus({ ...thread, last_status: undefined });
  }
  const after = Date.parse(approval.answered_at || approval.created_at || approval.at);
  const buildOwner = approval.answered_action === 'start-building' && require('./rounds.js').currentSessions(thread).some(session =>
    session.role === 'sub-lead' && session.purpose !== 'planning' && session.started_by === approval.session && session.ready
    && Date.parse(session.created_at) >= after);
  return { approval_card: approval, plan_status: status, build_owner: buildOwner };
}

function planStatus(hub, thread) {
  return hub.client.handoff(thread.machine, {
    action: 'status', thread_id: thread.id, project: primaryRepo(thread).path,
    worktree: primaryRepo(thread).worktree, slug: thread.slug, ...require('./branch-name.js').branchField(thread),
  }).catch(() => null);
}

// Delivery callers already own the thread lock. A package member also needs its
// coordinator lock, so its caller re-enters the delivery boundary with both locks.
function successorMatches(op, session) {
  return op.native_protocol == null || (op.native_protocol === 1 && session?.transport === 'native'
    && session.native_runtime?.version === op.native_protocol && !!session.session_instance && !!session.pane_generation);
}

function requireTransport(op) {
  return op.native_protocol == null ? {} : { required_native_protocol: op.native_protocol };
}

async function tryReserve(hub, thread, lead, { queueDeliverable, coordinated = false }) {
  if (require('./typing-transfers.js').active(hub, thread.id, lead.name)) return false;
  if (!queueDeliverable || !lead.account || gatedPending(thread) || needsReconcile(thread) || lead.role !== 'lead' || !admitted(hub, thread, lead)
      || !leadInput.isEnrollableLead(thread, lead) || !settled(thread, lead)) return false;
  const [settings, readings] = await Promise.all([settingsStore.load(hub), usage.readings(hub)]);
  const reading = await leadReading(hub, thread, lead, readings, settings);
  const limit = ownedLimit(thread, lead);
  if (!limit && !policy.usageTrigger({ ...reading, provider: lead.provider }, settings).trigger) return false;

  if (!await require('./branch-name.js').settleForAutomatic(hub, thread)) return false;
  const machineStatus = await hub.call(thread.machine, '/v1/status', 'GET', undefined, CALL_MS).catch(() => null);
  const nativeProtocol = require('./start-problems.js').replacementProtocol(machineStatus, lead);
  if (nativeProtocol) {
    if (lead.native_runtime?.version !== nativeProtocol || machineStatus?.native_restart_protocol !== nativeProtocol) return false;
    try { require('./live-restart.js').checkNativeSource(machineStatus, thread, lead); }
    catch (error) { if (error.status === 409) return false; throw error; }
  }
  const assessment = await assessApproval(hub, thread);
  if (!policy.shouldAttempt(thread, lead, { reading, settings, machineStatus, queueDeliverable, assessment }).attempt
      || await require('./ready.js').outOfDate(hub, machineStatus)) return false;
  const selected = await policy.chooseSuccessor(hub, thread, lead, { machineStatus });
  if (!selected.account) return false;
  const previous = thread._succession;
  if (!limit && previous?.state === 'aborted' && previous.predecessor === lead.name && previous.account.id === selected.account.id
      && Date.parse(previous.retry_at) > Date.now()) return false;
  if (thread.package_of && !coordinated) return 'coordinate';

  const sessions = require('./sessions.js');
  if (lead._lead_input_enrollment?.state !== 'committed') {
    const enrollment = await leadInput.ensureEnrollment(hub, thread, lead, { isCompacting: sessions.isCompacting });
    if (enrollment.mode !== 'enrolled') return false;
  }
  const status = await leadInput.fetchAdmissionStatus(hub, thread, lead).catch(() => null);
  if (!idleEnrollment(lead, status)) return false;
  leadInput.syncAdmissionMetadata(lead, status);
  if (!await projectAdmitted(hub, thread)) return false;

  const now = Date.now(), id = crypto.randomUUID();
  const { account, provider, model, effort } = selected;
  const name = sessions.newSessionName(thread, 'lead');
  const pool = poolIdentity(selected, thread.machine);
  const candidate = {
    name, role: 'lead', started_by: null, token: crypto.randomBytes(32).toString('hex'),
    succession_candidate: id, restart_attempt: id, provider, cli: cliOf(provider),
    account: account.id, model: model ?? null, effort: effort ?? null, ...(selected.note ? { note: selected.note } : {}), ...pool,
    worktree: thread.worktree || lead.worktree, branch: thread.branch || lead.branch, local_run_id: thread.local_run_id,
    status: 'starting', live: true, ready: false, first_message: false, queue: [],
    created_at: new Date(now).toISOString(),
  };
  thread._succession = {
    attempt_id: id, state: 'pending', phase: 'reserved', predecessor: lead.name, candidate: name,
    ...(nativeProtocol ? { native_protocol: nativeProtocol } : {}),
    account: { id: account.id, name: account.name }, provider, model: candidate.model, effort: candidate.effort,
    ...(pool.quota_pool ? { quota_pool: pool.quota_pool, ...(pool.sign_in_generation ? { sign_in_generation: pool.sign_in_generation } : {}) } : {}),
    deadline_at: new Date(now + PREPARATION_MS).toISOString(), decision: null,
    ...(limit ? { limit_owned: { limited_until: limit } } : {}),
  };
  thread.sessions.push(candidate);
  const saved = await require('./archive-confirmed.js').withAdmission(hub, thread.id, async () => {
    const fresh = await require('./archive-confirmed.js').freshThread(hub, thread.id);
    if (require('./typing-transfers.js').active(hub, thread.id, lead.name)
        || !admitted(hub, fresh, fresh.sessions.find(item => item.name === lead.name))) return false;
    return Boolean(await hub.save(thread));
  });
  if (!saved) { thread.sessions.pop(); thread._succession = previous; return false; }
  schedule(hub, thread.id, id);
  return true;
}

function matching(thread, id) {
  return pending(thread) && thread._succession.attempt_id === id ? thread._succession : null;
}

function decideAbort(op, reason) {
  if (op.decision) return false;
  op.decision = 'aborted';
  op.abort_reason = reason;
  return true;
}

function expired(op) {
  return Date.parse(op.deadline_at) <= Date.now();
}

async function markReady(hub, thread, op, candidate, info) {
  if (thread.archived || op.phase !== 'launch_dispatched' || op.decision) return;
  if (!successorMatches(op, info)) return markAbort(hub, thread, op, 'native candidate identity unavailable');
  if (expired(op)) {
    await markAbort(hub, thread, op, 'preparation deadline expired');
    return;
  }
  delete candidate.start_failure;
  Object.assign(candidate, {
    ready: true, status: 'ready', launch_confirmed: true, turn_ended: true,
    turn_ended_at: new Date().toISOString(),
  });
  for (const key of ['pane_generation', 'session_instance', 'hook_transport']) {
    if (info[key] != null) candidate[key] = info[key];
  }
  leadInput.adoptNativeLaunch(candidate, info);
  op.phase = 'candidate_ready';
  if (await hub.save(thread, { shouldCommit: (_settings, previous) => !previous?.archived
    && matching(previous, op.attempt_id)?.phase === 'launch_dispatched' && !previous._succession.decision })) {
    schedule(hub, thread.id, op.attempt_id);
  }
}

async function revalidationFailure(hub, thread, op, fence, inspection) {
  const predecessor = currentLiveLead(thread);
  const candidate = thread.sessions.find(session => session.name === op.candidate);
  const pane = inspection.session;
  if (predecessor?.name !== op.predecessor || !admitted(hub, thread, predecessor)
      || !await projectAdmitted(hub, thread)) return 'predecessor or thread no longer admitted';
  if (!candidate?.live || !candidate.ready || candidate.succession_candidate !== op.attempt_id
      || candidate.account !== op.account.id || candidate.provider !== op.provider
      || !successorMatches(op, pane) || inspection.state !== 'running' || pane?.name !== candidate.name || pane.restart_attempt !== op.attempt_id
      || pane.idle_start !== true || pane.status !== 'ready' || leadInput.hasIdentityDisagreement(candidate, pane)) {
    return 'candidate no longer ready';
  }
  const assessment = await assessApproval(hub, thread);
  if (policy.approvalHold(thread, assessment)) return 'build approval holds succession';
  if (!settled(thread, predecessor)) return 'predecessor delivery unsettled';
  const status = await leadInput.fetchAdmissionStatus(hub, thread, predecessor);
  if (!idleEnrollment(predecessor, status) || fence.pane_generation !== status.pane_generation) {
    return 'predecessor fence no longer matches admission';
  }
  const machineStatus = await hub.call(thread.machine, '/v1/status', 'GET', undefined, CALL_MS);
  const cli = cliOf(op.provider);
  const signedIn = machineStatus[cli]?.installed && (Array.isArray(machineStatus.accounts)
    ? machineStatus.accounts.some(account => account.id === op.account.id && account.cli === cli && account.logged_in === true)
    : op.account.id === `default-${op.provider}` && machineStatus[cli]?.logged_in === true);
  if (!signedIn) return 'candidate account no longer signed in';
  const settings = await settingsStore.load(hub);
  // Recheck the reserved account on its own. A change in ranking does not make
  // an otherwise eligible running candidate invalid.
  const excludeAccounts = [predecessor.account, ...settings.accounts.filter(account => account.id !== op.account.id).map(account => account.id)];
  const selected = await policy.chooseSuccessor(hub, thread, predecessor, { machineStatus, excludeAccounts, quotaPool: op.quota_pool });
  if (selected.account?.id !== op.account.id || selected.provider !== op.provider
      || await require('./ready.js').outOfDate(hub, machineStatus)) return 'candidate account no longer eligible';
  // A candidate admitted under an earlier sign-in cannot carry the new sign-in's quota.
  if (op.quota_pool === 'third-party' && selected.sign_in_generation !== op.sign_in_generation) return 'candidate sign-in changed';
  if (!await require('./sessions.js').hasSuccessionWork(hub, thread, predecessor)) return 'no deliverable work remains';
  return null;
}

async function afterCandidateReady(hub, threadId, attemptId) {
  const thread = await hub.thread(threadId);
  const op = matching(thread, attemptId);
  if (hub.closed || op?.phase !== 'fencing' || op.decision) return;
  let failure;
  let fence;
  try {
    const remaining = Date.parse(op.deadline_at) - Date.now();
    if (remaining <= 0) throw new Error('preparation deadline expired');
    fence = await dispatchSuccession(hub, thread, {
      name: op.predecessor, attempt: op.attempt_id, action: 'fence', state: 'fenced',
      needed: fresh => matching(fresh, attemptId)?.phase === 'fencing' && fresh._succession.predecessor === op.predecessor
        && !fresh._succession.decision && !expired(fresh._succession),
      timeout: Math.min(CALL_MS, remaining),
    });
    if (fence.state !== 'fenced' || !Number.isInteger(fence.cards_pending) || fence.cards_pending < 0) {
      failure = 'predecessor fence not confirmed';
    } else if (fence.cards_pending > 0) {
      // The queue sweep retries this same attempt after allowing card relay to run.
      return;
    }
  } catch (error) {
    failure = `could not confirm predecessor fence: ${error.message}`;
  }
  if (hub.closed) return;
  let ready;
  await hub.withCoordinatedThread(threadId, async () => {
    if (hub.closed) return;
    const fresh = await hub.thread(threadId);
    const current = matching(fresh, attemptId);
    if (fresh.archived || current?.phase !== 'fencing' || current.decision) return;
    const predecessor = fresh.sessions.find(session => session.name === current.predecessor);
    await refreshOwnedLimit(hub, fresh, predecessor);
    if (hub.closed) return;
    if (expired(current) || failure) return markAbort(hub, fresh, current, expired(current) ? 'preparation deadline expired' : failure);
    current.phase = 'ready_to_promote';
    current.fence_pane_generation = fence.pane_generation;
    ready = Boolean(await hub.save(fresh, { shouldCommit: (_settings, previous) => !previous?.archived
      && matching(previous, attemptId)?.phase === 'fencing' && !previous._succession.decision }));
  });
  if (ready && !hub.closed) await module.exports.promote(hub, threadId, attemptId);
}

function accountSnapshot(accounts, id) {
  const account = accounts.find(entry => entry.id === id);
  return { id, name: settingsStore.accountDisplayName(accounts, account) || id };
}

function childrenContext(thread) {
  const reports = new Map();
  for (const card of require('./rounds.js').currentCards(thread)) {
    if (card.kind === 'result' && card.summary) reports.set(card.session, card.summary);
  }
  return require('./rounds.js').currentSessions(thread).filter(session => session.live).map(session => ({
    name: session.name, role: session.role, title: session.title || session.brief_title || session.role,
    started_by: session.started_by, status: session.finished ? 'finished' : session.status,
    result_summary: reports.get(session.name) || null,
  }));
}

async function planContext(hub, thread) {
  const documents = require('./documents.js');
  if (!documents.validSlug(thread.slug)) return { status: {}, files: [] };
  const remote = require('./remote-plan.js');
  const worktree = primaryRepo(thread).worktree;
  const dir = path.join('docs', 'plans', thread.slug);
  const statusOf = text => text?.toString().match(/^status:\s*([^\s#]+)/m)?.[1] || null;
  const remotePlan = await remote.isRemote(hub, thread);
  const read = file => (remotePlan
    ? remote.read(hub, thread, file) : documents.readLive(thread, file)).catch(() => null);
  const [idea, plan, map, completion, snapshot] = await Promise.all([
    read('IDEA.md'), read('PLAN.md'), read('MAP.md'),
    remotePlan ? read('COMPLETION.md').then(content => content != null) : worktree ? fs.lstat(path.join(worktree, dir, 'COMPLETION.md')).then(stat => stat.isFile()).catch(() => false) : false,
    planStatus(hub, thread),
  ]);
  const files = [
    ...(idea != null ? ['IDEA.md'] : []), ...(plan != null ? ['PLAN.md'] : []),
    ...(map != null ? ['MAP.md'] : []), ...(completion ? ['COMPLETION.md'] : []),
  ];
  return {
    status: { idea_status: statusOf(idea), plan_status: statusOf(plan), map_committed: snapshot?.map_committed },
    files: files.map(file => path.join(dir, file)),
  };
}

async function handoffContext(hub, thread, predecessor) {
  const chat = require('./chat.js');
  const [plan, transcript] = await Promise.all([
    planContext(hub, thread),
    chat.sessionTranscript(hub, thread, predecessor, { strict: true }).catch(() => ''),
  ]);
  const state = require('./threads.js').restartContextState(thread);
  const recent = state.recent_messages.map(message => ({
    id: message.queue_id || message.id || message.submit_id || message.at,
    at: message.at, text: message.visible_text || message.text, source: message.source,
  }));
  for (const [index, item] of (transcript ? chat.transcriptItems(predecessor.cli, transcript, thread, predecessor.name) : []).entries()) {
    if (item.type !== 'assistant' && (item.type !== 'human' || recent.some(message => message.text === item.text))) continue;
    recent.push({ id: item.id || item._transcript_record?.uuid || `${predecessor.name}:${index}`,
      at: item.at, text: item.text, source: item.type === 'assistant' ? 'assistant' : 'user' });
  }
  const recentMessages = recent.sort((a, b) => String(a.at).localeCompare(String(b.at))).slice(-20);
  const history = await require('./history.js').threadHistory(hub, thread, { limit: 200 }).catch(() => ({ items: [] }));
  return {
    ...state,
    predecessor: { name: predecessor.name },
    step: { slug: thread.slug || null, plan_status: plan.status.plan_status || null, stage: require('./handoff.js').stageFor(thread, plan.status) },
    plan_files: plan.files,
    open_cards: state.cards.filter(card => !card.retracted_at && (!card.answered || card.answered_action || card.answered_value)),
    children: childrenContext(thread),
    recent_messages: recentMessages,
    history: { command: `node ${hub.root}/viewer/app/wc.js session history`, before: (history.items.find(item => item.id === recentMessages[0]?.id) || (recentMessages[0] && history.items.find(item => item.order_at >= recentMessages[0].at)))?.cursor || null },
    initialization: 'Read the required role rules and this context, then finish the turn. Read only the required role rules. Leave project work, card posts, board placement, and restart duties for the next turn.',
  };
}

async function promote(hub, threadId, attemptId) {
  await hub.withCoordinatedThread(threadId, async () => {
    if (hub.closed) return;
    const thread = await hub.thread(threadId);
    const op = matching(thread, attemptId);
    if (thread.archived || op?.phase !== 'ready_to_promote' || op.decision) return;
    const predecessor = thread.sessions.find(session => session.name === op.predecessor);
    const successor = thread.sessions.find(session => session.name === op.candidate);
    let failure;
    let context;
    try {
      if (expired(op)) return markAbort(hub, thread, op, 'preparation deadline expired');
      context = await handoffContext(hub, thread, predecessor);
      await refreshOwnedLimit(hub, thread, predecessor);
      const inspection = await inspectRestart(hub, thread, op);
      failure = await revalidationFailure(hub, thread, op, { pane_generation: op.fence_pane_generation }, inspection);
    } catch (error) {
      failure = `could not revalidate succession: ${error.message}`;
    }
    if (hub.closed) return;
    if (expired(op) || failure) return markAbort(hub, thread, op, expired(op) ? 'preparation deadline expired' : failure);

    const now = Date.now();
    const at = new Date(now).toISOString();
    const submitId = crypto.randomUUID();
    const moving = [];
    const pinned = [];
    for (const entry of predecessor.queue || []) {
      if (leadInput.shouldPreserveOnEndedLead(entry, predecessor)) pinned.push(entry);
      else {
        if (entry._lead_input?.state === 'unsent') leadInput.clearEntryReservation(entry, { preservePriority: Boolean(entry.send_now_priority) });
        // The new lead is told about a waiting draft after what it inherits.
        if (!require('./planning.js').unsentNotice(entry)) moving.push(entry);
      }
    }
    predecessor.queue = pinned;
    predecessor.superseded_at = at;
    predecessor.superseded_by = successor.name;
    delete successor.succession_candidate;
    successor.init_gate = { submit_id: submitId, deadline_at: new Date(now + INITIALIZATION_MS).toISOString(), state: 'pending' };
    const initialization = { id: submitId, source: 'initialize', at };
    require('./planning.js').inherit(successor, moving);
    successor.queue = [initialization, ...moving, ...(successor.queue || [])];
    thread.queues ||= {};
    thread.queues[predecessor.name] = pinned;
    thread.queues[successor.name] = successor.queue;
    thread.active_lead = successor.name;
    thread.provider = successor.provider;
    thread.cli = successor.cli;
    const edge = { attempt_id: attemptId, from: predecessor.name, to: successor.name, at };
    (thread.lead_succession ||= []).push(edge);
    Object.assign(op, { state: 'promoted', decision: 'promoted', phase: 'promoted', promoted_at: at });
    const canonicalMachine = await settingsStore.canonicalMachine(hub, thread.machine);
    // A third-party successor is measured by its own pool, not the Gemini account's reading.
    const thirdParty = op.quota_pool === 'third-party';
    const poolRoom = thirdParty && (await usage.thirdPartyEligibility(hub, {
      account: op.account.id, machine: thread.machine, sign_in_generation: op.sign_in_generation,
      leave: (await settingsStore.load(hub)).leave,
    }).catch(() => null))?.eligible === true;
    const saved = await hub.save(thread, {
      shouldCommit: async (raw, previous) => {
        const settings = settingsStore.normalize(raw);
        const account = settings.accounts.find(item => item.id === op.account.id);
        const reading = (await usage.placementReadings(hub))[account?.id];
        return !hub.closed && !previous?.archived && !expired(op) && matching(previous, attemptId)?.phase === 'ready_to_promote'
          && !settingsStore.isDisconnected(settings, canonicalMachine, thread.project)
          && !hub.removingProjects?.has(settingsStore.projectKey(canonicalMachine, thread.project))
          && account?.provider === op.provider && !account.paused && settings.harnesses[op.provider] !== false
          && (thirdParty ? poolRoom : !(Date.parse(reading?.limited_until) > Date.now())
            && usage.hasRoom(account, reading, { loggedIn: true, leave: settings.leave }));
      },
      beforeCommit: (_record, _previous, raw) => {
        const { accounts } = settingsStore.normalize(raw);
        edge.from_account = accountSnapshot(accounts, predecessor.account);
        edge.to_account = accountSnapshot(accounts, successor.account);
        op.account = edge.to_account;
        thread._succession_history = [...(thread._succession_history || []), { ...op }].slice(-20);
        context.predecessor.account = edge.from_account.name;
        initialization.text = '[wc:init]\n[wc:context succession]\n' + JSON.stringify(context);
        successor.init_gate.deadline_at = initializationDeadline(now, successor, initialization.text);
        successor.brief = initialization.text;
      },
    });
    if (!saved) {
      if (hub.closed) return;
      const fresh = await hub.thread(threadId);
      const current = matching(fresh, attemptId);
      if (current?.phase === 'ready_to_promote' && !current.decision) await markAbort(hub, fresh, current, 'succession admission changed before promotion');
      return;
    }
    schedule(hub, threadId, attemptId);
  });
}

function recoverInitialization(lead, reason, { detail = false } = {}) {
  if (lead.init_gate?.state !== 'pending') return false;
  Object.assign(lead.init_gate, { state: 'recovering', failure: reason, ...(detail ? { failure_detail: reason } : {}) });
  return true;
}

// Apply this after the event's receipt and limit effects, in the same save as
// completion. The restart entry is released only by this exact successful turn.
function applyInitializationEvent(thread, lead, payload, { appliedTurnEnd, receiptSubmitId, held }) {
  const gate = lead.init_gate;
  if (thread.archived || gate?.state !== 'pending' || gate.stop_decision) return;
  if (gate.deadline_at && expired(gate)) return recoverInitialization(lead, 'initialization deadline expired');
  if (lead.permission_open) return recoverInitialization(lead, 'initialization needs permission');
  if (held) return recoverInitialization(lead, 'initialization hit an account limit');
  if (!appliedTurnEnd) return;
  const submitId = receiptSubmitId || payload.submission?.id;
  const turnId = payload.receipt_turn_id;
  const ownsTurn = submitId ? submitId === gate.submit_id && !(gate.turn_id != null && turnId != null && gate.turn_id !== turnId)
    : turnId != null && turnId === gate.turn_id;
  if (!ownsTurn) return;
  if (payload.interrupted || payload.quota_interrupted || payload.submission?.state === 'aborted'
      || payload.type === 'turn-failed' || payload.type === 'limit-hit') {
    if (payload.type === 'turn-failed' && payload.native_refusal && typeof payload.error === 'string' && payload.error.trim()) {
      return recoverInitialization(lead, payload.error.trim(), { detail: true });
    }
    return recoverInitialization(lead, 'initialization did not complete');
  }
  if (!['turn-ended', 'turn_ended', 'turn ended'].includes(payload.type)) return;
  gate.state = 'open';
  const replacement = thread._gated_restart;
  if (replacement?.name === lead.name && replacement.phase === 'initializing') {
    replacement.phase = 'settled';
    finishGatedRequest(replacement, 'succeeded');
  }
  if (gate.restart_entry) {
    if (!lead.queue.some(entry => entry.id === gate.restart_entry.id)) {
      const init = lead.queue.findIndex(entry => entry.source === 'initialize' && entry.id === gate.submit_id);
      lead.queue.splice(init >= 0 ? init + 1 : 0, 0, gate.restart_entry);
      thread.queues[lead.name] = lead.queue;
    }
    delete gate.restart_entry;
  }
}

function promotedAttempt(thread, attemptId) {
  const op = thread._succession;
  return !thread.archived && op?.state === 'promoted' && op.attempt_id === attemptId ? op : null;
}

async function reconcilePromotion(hub, thread, op) {
  const needsActivation = fresh => {
    const current = promotedAttempt(fresh, op.attempt_id);
    return current?.candidate === op.candidate && !current.activated_at && activationLead(hub, fresh, op.candidate, op.attempt_id);
  };
  if (needsActivation(thread)) {
    await dispatchSuccession(hub, thread, {
      name: op.candidate, attempt: op.attempt_id, action: 'activate', state: 'activated', needed: needsActivation,
      apply: fresh => { fresh._succession.activated_at = new Date().toISOString(); },
    }).catch(() => {});
  }
  if (hub.closed) return;
  const canStop = await hub.withCoordinatedThread(thread.id, async () => {
    const fresh = await hub.thread(thread.id);
    const current = promotedAttempt(fresh, op.attempt_id);
    if (!current) return;
    const lead = currentLiveLead(fresh);
    if (lead?.name === current.candidate) {
      const sessions = require('./sessions.js');
      await sessions.deliverInitialization(hub, fresh, lead);
      if (lead.init_gate.state === 'open') await sessions.deliver(hub, fresh, lead, { coordinated: true });
      return lead.init_gate.state !== 'pending' || Boolean(lead.init_gate.dispatched_at);
    }
    return true;
  });
  if (hub.closed || !canStop) return;
  if (!op.predecessor_stopped_at) {
    const stop = await require('./archive-confirmed.js').dispatchRestartCleanup(hub, thread,
      { action: 'stop', target: op.predecessor, attempt: op.attempt_id }, {
        timeout: CALL_MS,
        needed: fresh => Boolean(promotedAttempt(fresh, op.attempt_id) && !fresh._succession.predecessor_stopped_at),
      }).catch(() => null);
    if (!['stopped', 'absent'].includes(stop?.state) || hub.closed) return;
    await hub.withCoordinatedThread(thread.id, async () => {
      const fresh = await hub.thread(thread.id);
      const current = promotedAttempt(fresh, op.attempt_id);
      if (!current) return;
      const predecessor = fresh.sessions.find(session => session.name === current.predecessor);
      const at = new Date().toISOString();
      Object.assign(predecessor, { live: false, ready: false, status: 'ended', ended_at: at });
      require('./live-restart.js').closeSessionHolds(fresh, predecessor.name);
      Object.assign(current, { predecessor_stopped_at: at, phase: 'settled' });
      const followThrough = require('./follow-through.js');
      const lead = currentLiveLead(fresh);
      if (lead && !leadInput.hasUnresolvedOtherLead(fresh, lead.name)) {
        await followThrough.settleOutgoing(hub, fresh);
        followThrough.transfer(fresh, lead.name);
        followThrough.wake(hub, fresh);
      }
      await hub.save(fresh);
    });
  }
  if (hub.closed) return;
  const fresh = await hub.thread(thread.id);
  const current = promotedAttempt(fresh, op.attempt_id);
  if (current?.recovery_required && fresh.active_lead === current.candidate
      && !require('./handoff.js').frozen(hub, fresh) && !fresh._archive_input_hold) {
    await hub.withCoordinatedThread(fresh.id, async () => {
      const latest = await hub.thread(fresh.id);
      const lead = latest.sessions.find(item => item.name === current.candidate);
      if (!lead || latest.active_lead !== lead.name || !latest._succession?.recovery_required || gatedPending(latest)) return;
      await requestGatedRestart(hub, latest, lead, { automatic: true });
    });
  }
}

async function confirmPromotedExit(hub, thread, lead) {
  const op = promotedAttempt(thread, lead.restart_attempt);
  if (lead.name !== thread.active_lead || !lead.restart_attempt || (!lead.init_gate && lead.name !== op?.candidate)) return null;
  const result = await inspectRestart(hub, thread, { candidate: lead.name, attempt_id: lead.restart_attempt }).catch(() => null);
  if (result?.state === 'stopped' && result.session?.restart_attempt === lead.restart_attempt && result.session.name === lead.name) return true;
  return result?.state === 'retired' || (result?.state === 'absent' && lead.launch_confirmed === true);
}

async function recordPromotedExit(hub, thread, lead) {
  if (lead.name !== thread.active_lead || lead.init_gate?.stop_decision) return false;
  if (!gateClosed(lead) && !await require('./branch-name.js').settleForAutomatic(hub, thread)) return false;
  const op = promotedAttempt(thread, lead.restart_attempt);
  recoverInitialization(lead, 'initialization pane exited');
  if (lead.name === op?.candidate) {
    op.recovery_required = true;
    schedule(hub, thread.id, op.attempt_id);
  } else if (gateClosed(lead)) {
    // This replacement had initialized no ordinary work. Hold the queue and let the
    // user decide whether to retry its failed initialization.
    return true;
  } else if (lead.init_gate) {
    if (!await requestGatedRestart(hub, thread, lead, { automatic: true })) return false;
  } else {
    return false;
  }
  return true;
}

async function markAbort(hub, thread, op, reason) {
  if (thread.archived || !decideAbort(op, reason)) return;
  if (await hub.save(thread, { shouldCommit: (_settings, previous) => {
    const current = matching(previous, op.attempt_id);
    return !previous?.archived && current && !current.decision;
  } })) {
    schedule(hub, thread.id, op.attempt_id);
  }
}

async function candidateEvent(hub, thread, candidate, payload) {
  const id = candidate.succession_candidate || candidate.succession_failed;
  if (!id) return false;
  const op = matching(thread, id);
  if (!op || op.candidate !== candidate.name || op.decision
      || (payload.restart_attempt && payload.restart_attempt !== id)) return true;
  if (payload.type === 'ready' && payload.restart_attempt === id && payload.idle_start === true) {
    await markReady(hub, thread, op, candidate, payload);
  } else if (payload.type === 'stuck' && op.phase !== 'reserved') {
    await markAbort(hub, thread, op, 'candidate stuck at startup');
  }
  return true;
}

function inspectRestart(hub, thread, op) {
  return hub.call(thread.machine, `/v1/sessions/${encodeURIComponent(op.candidate)}/restart`, 'POST',
    { action: 'inspect', thread_id: thread.id, restart_attempt: op.attempt_id }, CALL_MS);
}

function activationLead(hub, thread, name, attempt) {
  const lead = thread.sessions.find(session => session.name === name && session.restart_attempt === attempt);
  const gate = lead?.init_gate;
  if (!hub.closed && !thread.archived && !thread._archive_input_hold && thread.active_lead === name && lead?.live && lead.ready
      && gate?.state === 'pending' && !gate.stop_decision && !expired(gate) && !require('./handoff.js').frozen(hub, thread)) return lead;
  return null;
}

function dispatchSuccession(hub, thread, { name, attempt, action, state, needed, apply, timeout = CALL_MS }) {
  return require('./archive-confirmed.js').dispatchCleanup(hub, thread, { kind: 'succession', action, target: name, attempt },
    `/v1/sessions/${encodeURIComponent(name)}/succession?cleanup_thread_id=${encodeURIComponent(thread.id)}`, {
      method: 'POST', body: { action, thread_id: thread.id, attempt_id: attempt }, timeout,
      needed: fresh => !hub.closed && !fresh.archived && needed(fresh),
      proved: (result, error) => !error && result?.state === state,
      apply: apply && (() => hub.updateThread(thread.id, fresh => { if (needed(fresh)) apply(fresh); })),
    });
}

async function confirmAbort(hub, thread, op) {
  // Both sessions share the machine and its thread/attempt abort record. Aborting
  // via the candidate releases the predecessor fence and retires the exact launch.
  let inspection = await inspectRestart(hub, thread, op).catch(() => null);
  const alreadyAborted = inspection?.state === 'retired'
    && (await hub.call(thread.machine, `/v1/sessions/${encodeURIComponent(op.candidate)}/succession`, 'POST',
      { action: 'status', thread_id: thread.id, attempt_id: op.attempt_id }, CALL_MS).catch(() => null))?.state === 'aborted';
  if (!alreadyAborted) {
    const aborted = await require('./archive-confirmed.js').dispatchCleanup(hub, thread,
      { kind: 'succession-abort', target: op.candidate, attempt: op.attempt_id },
      `/v1/sessions/${encodeURIComponent(op.candidate)}/succession?cleanup_thread_id=${encodeURIComponent(thread.id)}`, {
        method: 'POST', timeout: CALL_MS, body: { action: 'abort', thread_id: thread.id, attempt_id: op.attempt_id },
        needed: fresh => matching(fresh, op.attempt_id)?.decision === 'aborted',
        proved: (result, error) => !error && result?.state === 'aborted',
      });
    if (aborted.state !== 'aborted') return false;
    inspection = await inspectRestart(hub, thread, op);
    if (inspection?.state !== 'retired') return false;
  }
  return true;
}

function clean(hub, thread, op) {
  if (!cleaning.has(hub)) cleaning.set(hub, new Map());
  const active = cleaning.get(hub);
  if (!active.has(op.attempt_id)) {
    const work = confirmAbort(hub, thread, op).finally(() => active.delete(op.attempt_id));
    active.set(op.attempt_id, work);
  }
  return active.get(op.attempt_id);
}

async function settleAbort(hub, thread, current) {
  const candidate = thread.sessions.find(session => session.name === current.candidate);
  delete candidate.succession_candidate;
  Object.assign(candidate, {
    succession_failed: current.attempt_id, live: false, ready: false, status: 'ended',
    ended_at: new Date().toISOString(), error: current.abort_reason,
  });
  Object.assign(current, { state: 'aborted', phase: 'settled', retry_at: new Date(Date.now() + PREPARATION_MS).toISOString() });
  thread._succession_history = [...(thread._succession_history || []), { ...current }].slice(-20);
  await hub.save(thread);
}

async function abort(hub, thread, op) {
  if (!await clean(hub, thread, op) || hub.closed) return;
  await hub.withCoordinatedThread(thread.id, async () => {
    if (hub.closed) return;
    const fresh = await hub.thread(thread.id);
    if (require('./archive-confirmed.js').closed(fresh)) return;
    const current = matching(fresh, op.attempt_id);
    if (current?.decision !== 'aborted') return;
    if (current.cancel_for === 'restart' && restarting.get(hub)?.has(thread.id)) return;
    await settleAbort(hub, fresh, current);
    const lead = currentLiveLead(fresh);
    if (lead?.name === current.predecessor && !fresh.archived && !current.cancel_for) {
      await require('./sessions.js').deliver(hub, fresh, lead, { skipSuccession: true });
    }
  });
}

// Only the Restart lead press passes a guard. It may have waited for admission while the
// reason for the restart went away, so it is asked again before anything stops or starts.
function checkGuard(guard, thread) {
  if (guard && !guard(thread)) throw Object.assign(appError(409, 'The lead no longer needs this restart'), { restartNotNeeded: true });
}

async function checkGuardNow(hub, id, guard) {
  if (guard) checkGuard(guard, await require('./archive-confirmed.js').freshThread(hub, id));
}

async function withRestartAdmission(hub, threadId, operation, canCancel = () => true, beforeCancel = async () => {}, guard) {
  if (!restarting.has(hub)) restarting.set(hub, new Set());
  const active = restarting.get(hub);
  let cancellation;
  try {
    const result = await hub.withCoordinatedThread(threadId, async () => {
      const thread = await hub.thread(threadId);
      if (!pending(thread) || !canCancel(thread)) return operation();
      checkGuard(guard, thread);
      await beforeCancel(thread);
      const op = thread._succession;
      if (active.has(threadId) || op.cancel_for === 'archive' || (op.decision && op.decision !== 'aborted')) {
        throw appError(409, 'Lead succession is settling');
      }
      active.add(threadId);
      cancellation = { thread, op };
      decideAbort(op, 'manual Restart requested');
      op.cancel_for = 'restart';
      await hub.save(thread);
    });
    if (!cancellation) return result;
    const { thread, op } = cancellation;
    if (!await clean(hub, thread, op).catch(() => false)) {
      throw appError(409, 'Cannot confirm succession candidate stopped; retry Restart');
    }
    return await hub.withCoordinatedThread(threadId, async () => {
      const fresh = await hub.thread(threadId);
      const current = matching(fresh, op.attempt_id);
      if (current?.decision !== 'aborted' || current.cancel_for !== 'restart') {
        throw appError(409, 'Lead succession changed; retry Restart');
      }
      await refreshOwnedLimit(hub, fresh, fresh.sessions.find(session => session.name === current.predecessor));
      await settleAbort(hub, fresh, current);
      return operation({ preparationCancelled: true });
    });
  } finally {
    if (cancellation) active.delete(threadId);
  }
}

async function cancelForArchive(hub, thread) {
  const attempts = [];
  const replacement = thread._gated_restart;
  if (gatedPending(thread) || replacement?.cancel_for === 'archive') {
    replacement.cancel_for = 'archive';
    await hub.save(thread);
    if (replacement.name) attempts.push({ name: replacement.name, restart_attempt: replacement.launch_id });
    if (replacement.phase === 'stopping') {
      const source = thread.sessions.find(lead => lead.name === replacement.from);
      if (source?.init_gate && source.restart_attempt) attempts.push({ name: source.name, restart_attempt: source.restart_attempt });
    }
  }
  const active = thread.sessions.find(lead => lead.name === thread.active_lead);
  if (gateClosed(active) && active.restart_attempt && !attempts.some(item => item.name === active.name)) {
    attempts.push({ name: active.name, restart_attempt: active.restart_attempt });
  }
  if (attempts.length && gateClosed(active)) {
    active.init_gate.stop_decision = 'archive';
    await hub.save(thread);
  }
  if (!pending(thread)) return attempts;
  const op = thread._succession;
  if (op.decision && op.decision !== 'aborted') throw appError(409, 'Lead succession is settling');
  decideAbort(op, 'thread is archiving');
  op.cancel_for = 'archive';
  await hub.save(thread);
  if (!require('./archive-confirmed.js').closed(thread)) schedule(hub, thread.id, op.attempt_id);
  return [...attempts, { name: op.candidate, restart_attempt: op.attempt_id }];
}

function finishArchiveCancellation(thread, attempts) {
  for (const attempt of attempts) {
    const lead = thread.sessions.find(item => item.name === attempt.name && item.restart_attempt === attempt.restart_attempt);
    if (lead?.init_gate) markGatedStopped(thread, lead);
  }
  const op = thread._gated_restart;
  if (op?.cancel_for === 'archive') {
    op.phase = 'cancelled';
    finishGatedRequest(op, 'failed', 'Thread archived');
  }
  const succession = thread._succession;
  if (require('./archive-confirmed.js').closed(thread) && succession?.cancel_for === 'archive'
      && attempts.some(attempt => attempt.name === succession.candidate && attempt.restart_attempt === succession.attempt_id)) {
    Object.assign(succession, { state: 'aborted', phase: 'settled' });
  }
}

async function inspectLaunch(hub, thread, op) {
  const inspected = await inspectRestart(hub, thread, op);
  const receipt = inspected?.session;
  const exact = receipt?.restart_attempt === op.attempt_id && receipt?.name === op.candidate && receipt?.idle_start === true;
  if (!['stopped', 'retired'].includes(inspected?.state) && !(exact && ['ready', 'stuck'].includes(receipt.status))) return;
  await hub.withCoordinatedThread(thread.id, async () => {
    const fresh = await hub.thread(thread.id);
    const current = matching(fresh, op.attempt_id);
    if (!current || current.decision) return;
    if (['stopped', 'retired'].includes(inspected.state) || receipt.status === 'stuck') {
      await markAbort(hub, fresh, current, 'candidate stopped or stuck at startup');
    } else if (inspected.state === 'running') {
      const candidate = fresh.sessions.find(session => session.name === current.candidate);
      await markReady(hub, fresh, current, candidate, receipt);
    }
  });
}

async function launch(hub, thread, op, body) {
  try {
    await require('./archive-confirmed.js').refuse(hub, thread.id, 'the replacement launch');
    await hub.call(thread.machine, '/v1/sessions', 'POST', body, PREPARATION_MS);
  } catch (error) {
    await hub.withCoordinatedThread(thread.id, async () => {
      const fresh = await hub.thread(thread.id);
      const current = matching(fresh, op.attempt_id);
      if (current) {
        const candidate = fresh.sessions.find(session => session.name === current.candidate);
        if (candidate) require('./sessions.js').recordStartFailure(candidate, error);
        if (error.status >= 400 && error.status < 500) await markAbort(hub, fresh, current, error.message);
        else await hub.save(fresh);
      }
    });
  }
  // A lost response, including a timeout before registration, is ambiguous.
  // Subsequent sweeps inspect the exact attempt without firing another start.
  schedule(hub, thread.id, op.attempt_id);
}

async function advance(hub, id, attemptId) {
  let work;
  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    if (require('./archive-confirmed.js').closed(thread)) return;
    const promoted = promotedAttempt(thread, attemptId);
    if (promoted) { work = () => reconcilePromotion(hub, thread, promoted); return; }
    const op = matching(thread, attemptId);
    if (!op) return;
    const predecessor = thread.sessions.find(session => session.name === op.predecessor);
    await refreshOwnedLimit(hub, thread, predecessor);
    if (!op.decision && (expired(op) || !predecessor?.live || thread.archived || require('./handoff.js').frozen(hub, thread))) {
      decideAbort(op, expired(op) ? 'preparation deadline expired' : 'predecessor or thread unavailable');
      await hub.save(thread);
    }
    if (op.decision === 'aborted') { work = () => abort(hub, thread, op); return; }
    if (op.decision) return;
    if (op.phase === 'launch_dispatched') { work = () => inspectLaunch(hub, thread, op); return; }
    if (op.phase === 'candidate_ready') {
      op.phase = 'fencing';
      await hub.save(thread);
    }
    if (op.phase === 'fencing') { work = () => afterCandidateReady(hub, id, attemptId); return; }
    if (op.phase === 'ready_to_promote') { work = () => module.exports.promote(hub, id, attemptId); return; }
    if (op.phase !== 'reserved') return;
    if (!admitted(hub, thread, predecessor)) {
      decideAbort(op, 'predecessor no longer admitted');
      await hub.save(thread);
      work = () => abort(hub, thread, op);
      return;
    }
    const sessions = require('./sessions.js');
    const candidate = thread.sessions.find(session => session.name === op.candidate);
    const settings = await settingsStore.load(hub);
    const scout = { light: await sessions.resolveScout(hub, op.provider, settings.other_agents.scout), heavy: null };
    const layers = settingsStore.roleLayers(settings, 'lead', thread.project, scout, op.provider, false, {
      multiRepo: isMultiRepoThread(thread) ? thread.multi_repo : undefined,
      verification: settingsStore.effectiveVerification(thread, settings),
    });
    Object.assign(candidate, { template_id: layers.template?.id || null, style_version: settings.style_version });
    if (expired(op)) {
      decideAbort(op, 'preparation deadline expired');
      await hub.save(thread);
      work = () => abort(hub, thread, op);
      return;
    }
    const body = sessions.buildStartBody(thread, candidate, {
      ...candidate, layers, effort: PROVIDERS[op.provider].effort ? candidate.effort : null,
    }, settings, { worktree: candidate.worktree, branch: candidate.branch });
    const status = await hub.call(thread.machine, '/v1/status', 'GET', undefined, CALL_MS);
    const protocol = require('./start-problems.js').replacementProtocol(status, predecessor);
    if (protocol) op.native_protocol = protocol; else delete op.native_protocol;
    op.phase = 'launch_dispatched';
    await hub.save(thread);
    // Let the next sweep expire or cancel the attempt even if this POST hangs.
    work = () => { launch(hub, thread, op, { ...body, ...poolBody(candidate), ...requireTransport(op), idle_start: true }).catch(() => {}); };
  });
  if (work && !hub.closed) await work();
}

function reconcile(hub, id, attemptId) {
  if (hub.closed) return;
  if (!advancing.has(hub)) advancing.set(hub, new Map());
  const active = advancing.get(hub);
  if (active.has(id)) return active.get(id);
  const work = advance(hub, id, attemptId).catch(() => {}).finally(() => active.delete(id));
  active.set(id, work);
  return work;
}

function schedule(hub, id, attemptId) {
  setImmediate(async () => {
    await advancing.get(hub)?.get(id);
    await reconcile(hub, id, attemptId);
  });
}

function gatedPending(thread) {
  return ['stopping', 'placement', 'reserved', 'dispatched', 'retiring', 'initializing'].includes(thread?._gated_restart?.phase);
}

function gatedStartWait(thread) {
  const op = thread?._gated_restart;
  return gatedPending(thread) && Array.isArray(op.waiting_problems) && op.waiting_problems.length ? op.waiting_reason || null : null;
}

function ownsStartup(thread, lead) {
  const op = thread._gated_restart;
  return op?.name === lead.name && ['reserved', 'dispatched', 'retiring'].includes(op.phase);
}

function inSuccessionLineage(thread, lead) {
  if (!lead || lead.name !== thread.active_lead) return false;
  if (lead.init_gate || thread._gated_restart?.name === lead.name) return true;
  const to = thread.lead_succession?.at(-1)?.to;
  const position = thread.sessions.findIndex(session => session.name === to);
  return position >= 0 && thread.sessions.indexOf(lead) >= position;
}

// The wait shown to the user: public-safe text on the request, cleared when the wait ends.
function setGatedWait(op, reason) {
  const text = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!text) return clearGatedWait(op);
  const pending = op.request?.state === 'pending';
  if (op.waiting_reason === text && (!pending || op.request.waiting_reason === text)) return false;
  op.waiting_reason = text;
  if (pending) op.request.waiting_reason = text;
  return true;
}

function clearGatedWait(op) {
  delete op.waiting_reason;
  delete op.waiting_problems;
  if (op.request) { delete op.request.waiting_reason; delete op.request.waiting_kind; }
}

function finishGatedRequest(op, state, error) {
  if (op.request?.state !== 'pending') return;
  op.request.state = state;
  clearGatedWait(op);
  if (error) Object.assign(op.request, { error, recovery: true });
}

function gatedRecoveryPending(thread, lead) {
  const op = thread._gated_restart;
  return lead?.init_gate?.state === 'recovering' && lead.name === thread.active_lead
    && op?.name === lead.name && op.phase === 'initializing' && !op.cancel_for;
}

function syncRecoveryNotice(thread) {
  const lead = thread.sessions?.find(session => session.name === thread.active_lead);
  const gate = lead?.init_gate;
  if (!gate || !thread.cards) return;
  const { resolveCard } = require('./cards.js');
  const closed = thread.archived || thread.handed_off;
  const op = thread._gated_restart;
  if (gatedRecoveryPending(thread, lead)) {
    op.phase = 'recovery';
    finishGatedRequest(op, 'failed', gate.failure);
    require('./start-problems.js').closeIfEnded(thread);
  }
  for (const card of thread.cards) {
    if (!card.system || card.kind !== 'needs' || card.answered) continue;
    const exact = card.session === lead.name && card.init_submit_id === gate.submit_id;
    if (card.reason === 'initialization_recovery' && (closed || !exact || gate.state === 'open')) {
      resolveCard(card, card.answered_by === 'project-lead' ? 'project-lead' : 'app', null);
    } else if (!closed && card.reason === 'permission_prompt' && card.session === lead.name && gateClosed(lead)) {
      card.init_submit_id = gate.submit_id;
    }
  }
}

async function pressRecovery(hub, thread, card, { by } = {}) {
  const lead = thread.sessions.find(item => item.name === thread.active_lead);
  if (thread.archived || card.answered || card.retracted_at || !card.system
      || !['initialization_recovery', 'permission_prompt'].includes(card.reason)
      || !card.init_submit_id || card.session !== lead?.name || card.init_submit_id !== lead.init_gate?.submit_id
      || lead.init_gate.state !== 'recovering' || gatedPending(thread) || pending(thread)
      || lead.init_gate.stop_decision) return { ok: true };
  await requestGatedRestart(hub, thread, lead, { recovery: true, by, recoveryCardId: card.id });
  return { ok: true };
}

async function requestGatedRestart(hub, thread, lead, { by, attemptId, recovery = false, automatic = false, quotaPool: requestedPool, recoveryCardId, guard } = {}) {
  if (require('./typing-transfers.js').active(hub, thread.id, lead.name)) throw appError(409, 'terminal input is being reconciled');
  if (gatedPending(thread)) throw appError(409, 'A gated lead restart is already in progress');
  if (thread.archived || thread._archive_input_hold || thread._gated_restart?.cancel_for === 'archive') {
    throw appError(409, 'Thread is archiving or archived');
  }
  require('./handoff.js').refuseFrozen(hub, thread);
  const names = require('./branch-name.js');
  if (automatic) {
    if (!await names.settleForAutomatic(hub, thread)) return null;
  } else await names.requireSettled(hub, thread);
  // Resolved before the stop is saved: a refusal leaves the source lead running.
  let quotaPool = await gatedQuotaPool(hub, thread, lead, { check: false, requestedPool });
  if (lead.live) {
    const { selection } = await policy.checkStartPlacement(hub, thread, { ...(quotaPool ? { quota_pool: quotaPool } : {}), ignorePin: !quotaPool });
    if (selection?.wait?.kind === 'start_problem') throw appError(409, selection.wait.reason);
  }
  if (!automatic) quotaPool = await gatedQuotaPool(hub, thread, lead, { check: true, requestedPool });
  const restart = require('./live-restart.js');
  // A terminal lead that already ended has nothing to stop, so its recovery waits for no version check.
  const status = lead.live || lead.transport === 'native'
    ? await restart.checkMachineCompatibility(hub, thread.machine, lead) : null;
  const nativeProtocol = require('./start-problems.js').replacementProtocol(status, lead);
  if (nativeProtocol && lead.live) restart.checkNativeSource(status, thread, lead);
  const previous = thread._gated_restart;
  if (previous?.request) {
    const history = thread._live_restart_history ||= [];
    history.push(previous.request);
    thread._live_restart_history = history.slice(-20);
  }
  const working = lead.init_gate?.restart_entry || (lead.init_gate && (lead.queue || []).find(entry =>
    entry.restart_context && !leadInput.shouldPreserveOnEndedLead(entry, lead)));
  const restartEntry = working || (!recovery && !automatic ? {
    id: crypto.randomUUID(), source: 'context', restart_context: true, at: new Date().toISOString(),
    text: require('./threads.js').buildRestartContext(thread, by),
  } : null);
  if (gateClosed(lead)) lead.init_gate.stop_decision = 'restart';
  if (lead.live) lead.restart_hold = true;
  if (thread._succession?.candidate === lead.name) delete thread._succession.recovery_required;
  thread._gated_restart = {
    from: lead.name, phase: 'stopping', by,
    ...(nativeProtocol ? { native_protocol: nativeProtocol } : {}),
    ...(quotaPool ? { quota_pool: quotaPool } : {}),
    ...(!lead.live && requestedPool === undefined && quotaPool ? { inherited_pool: true } : {}),
    ...(restartEntry ? { restart_entry: restartEntry } : {}),
    ...(attemptId ? { request: { attempt_id: attemptId, expected_lead: lead.name, state: 'pending' } } : {}),
  };
  const saved = await require('./archive-confirmed.js').withAdmission(hub, thread.id, async () => {
    const fresh = await require('./archive-confirmed.js').freshThread(hub, thread.id);
    checkGuard(guard, fresh);
    if (require('./typing-transfers.js').active(hub, thread.id, lead.name) || fresh.archived
        || fresh._archive_input_hold || require('./handoff.js').frozen(hub, fresh)) return false;
    const recoveryCard = recoveryCardId ? (thread.cards || []).find((c) => c.id === recoveryCardId) : null;
    if (recoveryCard) {
      if (by === 'project-lead') recoveryCard.answered_by = 'project-lead';
      else delete recoveryCard.answered_by;
    }
    return Boolean(await hub.save(thread));
  });
  if (!saved) throw appError(409, 'terminal input or thread state changed');
  scheduleGated(hub, thread.id);
  return thread._gated_restart;
}

// The Antigravity pool a gated replacement must stay in. A requested restart also checks,
// before anything stops, that the current lead cell of that pool resolves and that the
// target has not confirmed its model missing. An automatic recovery, whose source already
// exited, keeps the pool it can prove and otherwise waits for evidence.
async function gatedQuotaPool(hub, thread, lead, { check, requestedPool }) {
  if (requestedPool !== undefined && !selectionKeyForPool(requestedPool)) throw appError(400, 'invalid quota_pool; use gemini or third-party');
  if (!policy.isAntigravityLead(lead)) {
    if (requestedPool !== undefined) throw appError(400, 'quota_pool applies only to Antigravity sessions');
    return null;
  }
  const bound = policy.leadQuotaPool(lead);
  if (bound && requestedPool && bound !== requestedPool) throw appError(409, `Antigravity session belongs to ${bound} and cannot restart with quota_pool ${requestedPool}`);
  const pool = bound || requestedPool;
  if (!check) return pool;
  if (!pool) throw appError(409, 'Cannot restart: this Antigravity lead has no saved model or pool to keep');
  if (!lead.live) {
    const checked = await policy.checkStartPlacement(hub, thread, { quota_pool: pool, inherited_pool: requestedPool === undefined });
    if (checked.blocked[PHYSICAL_PROVIDER]) return pool;
  }
  const slot = await require('./balancer.js').slotFor(hub, 'lead', 'top', thread);
  const admission = await require('./agy-admission.js').resolveAntigravityAdmission(hub, {
    machine: thread.machine, quota_pool: pool, slot, modelOnly: true,
  });
  if (!admission.ok) throw appError(409, `Cannot restart: ${admission.reason || `Antigravity (${pool}) has no usable lead model`}`);
  return pool;
}

// Asks the target to admit nothing more under this exact dispatch. Only `admitted` with its
// session or `retired` is an answer; anything else leaves the old identity to reconcile.
async function retireIfUnadmitted(hub, thread, op) {
  try {
    const answer = await require('./archive-confirmed.js').dispatchRestartCleanup(hub, thread,
      { action: 'retire-if-unadmitted', target: op.name, attempt: op.launch_id }, {
        timeout: CALL_MS,
        needed: fresh => !fresh.archived && fresh._gated_restart?.launch_id === op.launch_id
          && fresh._gated_restart.name === op.name && fresh._gated_restart.phase === 'dispatched'
          && !fresh._gated_restart.cancel_for && !fresh._gated_restart.admitted,
      });
    if (answer?.state === 'admitted' && answer.session && typeof answer.session === 'object') return answer;
    if (answer?.state === 'retired') return { state: 'retired' };
  } catch {}
  return { state: 'unknown' };
}

// A pooled replacement whose first admission was refused, or whose uncertain dispatch outlived
// its deadline before any admission was seen, is settled without stopping admitted work: an
// admitted receipt is reconciled as the replacement, and only a retirement receipt ends it.
// The intent is saved before the call, so a lost reply, or a hub restart, recovers the same
// receipt from a retired lookup of the exact launch instead of failing the restart.
async function settleUnadmitted(hub, thread, op, fallbackReason = 'Lead startup deadline expired', { rerank = false } = {}) {
  let saved = false;
  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const active = current._gated_restart;
    if (hub.closed || active?.launch_id !== op.launch_id || active.phase !== 'dispatched' || active.cancel_for || active.admitted) return;
    saved = true;
    if (active.fence) return;
    active.fence = {
      // A changed pin, or a refusal because the model is unavailable, goes on in the saved pool.
      rerank: Boolean(active.unavailable || active.stale_generation || (rerank && !active.unadmitted)),
      unavailable: Boolean(active.unavailable),
      reason: active.unadmitted || fallbackReason,
    };
    await hub.save(current);
  });
  if (!saved) return;
  const answer = await retireIfUnadmitted(hub, thread, op);
  if (hub.closed) return;
  // A lost reply is answered by the exact lookup: a retired launch is this intent's receipt.
  if (answer.state === 'unknown') return void await inspectGatedLaunch(hub, thread, op);
  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const active = current._gated_restart;
    if (hub.closed || active?.launch_id !== op.launch_id || active.phase !== 'dispatched' || active.cancel_for) return;
    const lead = current.sessions.find(item => item.name === op.name);
    // The original dispatch won admission: it is the replacement, under one more startup window.
    if (answer.state === 'admitted') markGatedAdmitted(active);
    else applyGatedFence(current, active, lead, fallbackReason);
    await require('./start-problems.js').syncCard(hub, current);
    await hub.save(current);
    scheduleGated(hub, thread.id);
  });
}

// Accepts the retirement receipt of an unadmitted candidate, from its own reply or from a
// retired lookup of the exact launch. The stopped source stays the predecessor; the retired
// candidate never started, so it is only the lead that currently holds the queue.
function applyGatedFence(current, active, lead, fallbackReason) {
  const fence = active.fence || {};
  if (fence.rerank) {
    const restartEntry = lead.init_gate?.restart_entry;
    markGatedStopped(current, lead);
    for (const key of ['name', 'launch_id', 'deadline_at', 'dispatch', 'unadmitted', 'unavailable', 'stale_generation', 'fence', 'admitted', 'posts']) delete active[key];
    const refused = fence.unavailable ? active.waiting_reason : null;
    clearGatedWait(active);
    if (refused) {
      // The refusal stays the visible wait, and no new launch starts before the retry interval.
      setGatedWait(active, refused);
      active.retry_after = new Date(Date.now() + UNAVAILABLE_RETRY_MS).toISOString();
    }
    if (active.request) delete active.request.replacement;
    if (restartEntry) active.restart_entry = restartEntry;
    if (lead.init_gate) delete lead.init_gate.restart_entry;
    active.source = lead.name;
    active.phase = 'placement';
  } else {
    const reason = fence.reason || fallbackReason;
    for (const key of ['unadmitted', 'unavailable', 'stale_generation', 'fence', 'dispatch']) delete active[key];
    recoverInitialization(lead, reason);
    finishGatedRequest(active, 'failed', reason);
    markGatedStopped(current, lead);
    active.phase = 'recovery';
  }
}

function markGatedAdmitted(op) {
  for (const key of ['unadmitted', 'unavailable', 'stale_generation', 'fence', 'dispatch']) delete op[key];
  clearGatedWait(op);
  op.admitted = true;
  if (expired(op)) op.deadline_at = new Date(Date.now() + PREPARATION_MS).toISOString();
}

// An exact lookup of the running launch is itself the admission receipt.
async function adoptInspectedAdmission(hub, thread, op) {
  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const active = current._gated_restart;
    if (hub.closed || active?.launch_id !== op.launch_id || active.phase !== 'dispatched' || active.cancel_for || active.admitted) return;
    markGatedAdmitted(active);
    await require('./start-problems.js').syncCard(hub, current);
    await hub.save(current);
    scheduleGated(hub, thread.id);
  });
}

function retirement(hub, thread, lead, { op, phase } = {}) {
  const exact = lead.init_gate && lead.restart_attempt;
  const matches = fresh => {
    const saved = fresh._gated_restart;
    if (op) {
      if (saved?.phase !== phase || saved.from !== op.from || saved.launch_id !== op.launch_id
          || saved.request?.attempt_id !== op.request?.attempt_id) return false;
    } else if (!require('./handoff.js').frozen(hub, fresh) || fresh.active_lead !== lead.name) return false;
    return !fresh.archived && fresh.sessions.some(session => session.name === lead.name && session.restart_attempt === lead.restart_attempt);
  };
  return require('./archive-confirmed.js').dispatchRestartCleanup(hub, thread, {
    action: exact ? 'retire' : 'stop', target: lead.name, attempt: exact || op?.request?.attempt_id || op?.launch_id,
  }, { timeout: CALL_MS, needed: matches });
}

function markGatedStopped(thread, lead) {
  const at = new Date().toISOString();
  Object.assign(lead, { live: false, ready: false, status: 'ended', ended_at: at, turn_ended: true, turn_ended_at: at });
  require('./live-restart.js').closeSessionHolds(thread, lead.name, { replaced: true, now: at });
  leadInput.retireStoppedLegacyHold(lead, thread);
  if (gateClosed(lead)) leadInput.retireInitialization(thread, lead);
}

function failGatedLaunch(thread, op, lead, reason) {
  delete op.dispatch;
  recoverInitialization(lead, reason);
  op.phase = 'retiring';
  finishGatedRequest(op, 'failed', reason);
}

async function gatedReady(hub, thread, op, lead, info) {
  if (op.phase !== 'dispatched' || op.cancel_for || thread.archived || require('./handoff.js').frozen(hub, thread)) return;
  // A late pooled start is first reconciled through retire-if-unadmitted, which keeps it.
  if (expired(op) && splitStart(lead) && !op.admitted) return scheduleGated(hub, thread.id);
  if (!successorMatches(op, info)) {
    failGatedLaunch(thread, op, lead, 'native candidate identity unavailable');
  } else if (expired(op)) {
    failGatedLaunch(thread, op, lead, 'Lead startup deadline expired');
  } else {
    delete lead.start_failure;
    const origin = thread.sessions.find(session => session.name === op.from);
    const context = await handoffContext(hub, thread, origin);
    if (expired(op)) failGatedLaunch(thread, op, lead, 'Lead startup deadline expired');
    else {
      const now = Date.now();
      Object.assign(lead, { ready: true, status: 'ready', launch_confirmed: true, turn_ended: true, turn_ended_at: new Date(now).toISOString() });
      for (const key of ['pane_generation', 'session_instance', 'hook_transport']) {
        if (info[key] != null) lead[key] = info[key];
      }
      leadInput.adoptNativeLaunch(lead, info);
      const gate = lead.init_gate;
      const entry = { id: gate.submit_id, source: 'initialize', at: new Date(now).toISOString(),
        text: '[wc:init]\n[wc:context restart]\n' + JSON.stringify(context) };
      gate.deadline_at = initializationDeadline(now, lead, entry.text);
      lead.brief = entry.text;
      lead.queue.unshift(entry);
      thread.queues[lead.name] = lead.queue;
      op.phase = 'initializing';
      delete op.dispatch;
    }
  }
  await require('./start-problems.js').syncCard(hub, thread);
  if (await hub.save(thread, { shouldCommit: (_settings, previous) => !previous?.archived
    && previous._gated_restart?.launch_id === op.launch_id && previous._gated_restart.phase === 'dispatched'
    && !previous._gated_restart.cancel_for })) scheduleGated(hub, thread.id);
}

async function gatedEvent(hub, thread, lead, payload) {
  if (!ownsStartup(thread, lead)) {
    return Boolean(lead.init_gate && payload.restart_attempt
      && ((!lead.live && payload.restart_attempt === lead.restart_attempt)
        || (payload.type === 'ready' && payload.idle_start === true)));
  }
  const op = thread._gated_restart;
  if (op.phase !== 'dispatched' || op.cancel_for
      || (payload.restart_attempt && payload.restart_attempt !== op.launch_id)
      || thread.archived || require('./handoff.js').frozen(hub, thread)) return true;
  if (payload.type === 'ready' && payload.restart_attempt === op.launch_id && payload.idle_start === true) {
    await gatedReady(hub, thread, op, lead, payload);
  } else if (payload.type === 'stuck') {
    failGatedLaunch(thread, op, lead, 'Lead stuck at startup');
    await require('./start-problems.js').syncCard(hub, thread);
    await hub.save(thread);
    scheduleGated(hub, thread.id);
  }
  return true;
}

async function recoveryAdmitted(hub, thread) {
  return !hub.closed && !thread.archived && !thread._archive_input_hold && !pending(thread)
    && !require('./handoff.js').frozen(hub, thread) && !require('./live-restart.js').isPending(thread)
    && await projectAdmitted(hub, thread);
}

async function reserveGatedLaunch(hub, thread, op) {
  if (!await recoveryAdmitted(hub, thread)) return;
  // After a retired, never-started candidate the stopped source stays `from` (the predecessor
  // for initialization); `source` is the retired lead that holds the queue and the active seat.
  const origin = thread.sessions.find(lead => lead.name === (op.source || op.from));
  if (thread.active_lead !== origin?.name || thread.sessions.some(lead => lead.role === 'lead' && lead.live && !lead.superseded_at)) return;
  const predecessor = thread._succession;
  if (predecessor?.state === 'promoted' && !predecessor.predecessor_stopped_at) return;
  if (op.retry_after) {
    if (Date.parse(op.retry_after) > Date.now()) return;
    // The interval is over: a fresh catalog decides, not the one the machine just contradicted.
    await require('./agy-catalog.js').invalidateModelCatalog(hub, { machine: thread.machine });
    delete op.retry_after;
    await hub.save(thread);
  }
  const status = await hub.call(thread.machine, '/v1/status', 'GET', undefined, CALL_MS).catch(() => null);
  if (!policy.isReceiptCapableLead(origin.provider, status) || await require('./ready.js').outOfDate(hub, status)) return;
  const excluded = Date.parse(origin.limited_until) > Date.now() ? [origin.account] : [];
  // An Antigravity replacement waits in its source's pool; it never moves to the other entry.
  const pooled = policy.isAntigravityLead(origin);
  const placement = pooled && !op.quota_pool
    ? { none: true, reason: 'Antigravity quota pool of the previous lead is unknown' }
    : await policy.chooseSuccessor(hub, thread, origin, {
      machineStatus: status, excludeAccounts: excluded, ...(pooled ? { quotaPool: op.quota_pool, pinned: true, requireModelAvailable: true, inheritedPool: op.inherited_pool === true } : {}),
    });
  if (!placement.account) {
    const wait = placement.wait;
    let changed = false;
    if (wait?.kind === 'start_problem') {
      changed = setGatedWait(op, placement.reason);
      if (JSON.stringify(op.waiting_problems) !== JSON.stringify(wait.problems)) {
        op.waiting_problems = wait.problems;
        changed = true;
      }
      if (op.request && op.request.waiting_kind !== 'start_problem') {
        op.request.waiting_kind = 'start_problem';
        changed = true;
      }
    } else {
      if (op.waiting_problems !== undefined) { delete op.waiting_problems; changed = true; }
      if (op.request?.waiting_kind !== undefined) { delete op.request.waiting_kind; changed = true; }
      if (pooled) changed = setGatedWait(op, placement.reason) || changed;
      else if (changed) clearGatedWait(op);
    }
    if (changed) {
      await require('./start-problems.js').syncCard(hub, thread);
      await hub.save(thread);
    }
    return;
  }
  const hadProblems = op.waiting_problems !== undefined || op.request?.waiting_kind !== undefined;
  if (hadProblems) {
    delete op.waiting_problems;
    if (op.request) delete op.request.waiting_kind;
    await require('./start-problems.js').syncCard(hub, thread);
  }
  if (!await recoveryAdmitted(hub, thread)) {
    if (hadProblems) await hub.save(thread);
    return;
  }

  const sessions = require('./sessions.js');
  const now = Date.now();
  const name = sessions.newSessionName(thread, 'lead');
  const id = crypto.randomUUID();
  const lead = {
    name, role: 'lead', started_by: null, token: crypto.randomBytes(32).toString('hex'),
    restart_attempt: id, provider: placement.provider, cli: cliOf(placement.provider), account: placement.account.id,
    model: placement.model ?? null, effort: placement.effort ?? null, ...(placement.note ? { note: placement.note } : {}), local_run_id: thread.local_run_id,
    ...poolIdentity(placement, thread.machine),
    worktree: thread.worktree || origin.worktree, branch: thread.branch || origin.branch,
    status: 'starting', live: true, ready: false, first_message: false, turn_ended: true, queue: [],
    created_at: new Date(now).toISOString(),
    init_gate: { submit_id: crypto.randomUUID(), deadline_at: null, state: 'pending' },
  };
  if (op.restart_entry) lead.init_gate.restart_entry = op.restart_entry;
  delete op.restart_entry;
  if (origin.init_gate) delete origin.init_gate.restart_entry;
  thread.sessions.push(lead);
  require('./threads.js').migrateEndedLeadQueues(hub, thread, lead, op.by, { contextEntry: false });
  thread.active_lead = name;
  thread.provider = lead.provider;
  thread.cli = lead.cli;
  Object.assign(op, { phase: 'reserved', name, launch_id: id, deadline_at: new Date(now + PREPARATION_MS).toISOString() });
  delete op.source;
  clearGatedWait(op);
  if (op.request) op.request.replacement = name;
  if (await hub.save(thread, { shouldCommit: (_settings, previous) => !previous?.archived && previous.active_lead === origin.name
    && previous._gated_restart?.phase === 'placement' && !previous._gated_restart.cancel_for
    && previous._gated_restart.from === op.from && previous._gated_restart.request?.attempt_id === op.request?.attempt_id })) {
    scheduleGated(hub, thread.id);
  }
}

async function performGatedStop(hub, thread, op, target, phase) {
  const matches = saved => saved?.phase === phase && saved.from === op.from && saved.launch_id === op.launch_id
    && saved.request?.attempt_id === op.request?.attempt_id;
  // Once the stop is sent, a lead still closing no longer counts as restartable. Only the first try checks.
  if (phase === 'stopping' && target.live && !op.cancel_for && !op.stop_dispatched) {
    const restart = require('./live-restart.js');
    try {
      const status = await restart.checkMachineCompatibility(hub, thread.machine, target);
      if (require('./start-problems.js').replacementProtocol(status, target)) restart.checkNativeSource(status, thread, target);
    } catch (error) {
      if (error.status !== 409) return;
      await hub.withCoordinatedThread(thread.id, async () => {
        const current = await hub.thread(thread.id);
        const saved = current._gated_restart;
        if (!matches(saved) || saved.cancel_for) return;
        const lead = current.sessions.find(item => item.name === target.name && item.restart_attempt === target.restart_attempt);
        if (!lead) return;
        saved.phase = 'cancelled';
        finishGatedRequest(saved, 'failed', error.message);
        delete lead.restart_hold;
        if (lead.init_gate?.stop_decision === 'restart') delete lead.init_gate.stop_decision;
        await hub.save(current);
      });
      return;
    }
    const recorded = await hub.withCoordinatedThread(thread.id, async () => {
      const current = await hub.thread(thread.id);
      if (!matches(current._gated_restart) || current._gated_restart.cancel_for) return false;
      current._gated_restart.stop_dispatched = true;
      return Boolean(await hub.save(current));
    });
    if (!recorded) return;
  }
  const result = await retirement(hub, thread, target, { op, phase }).catch(() => null);
  if (!result || !(target.init_gate && target.restart_attempt ? result.state === 'retired' : ['stopped', 'absent'].includes(result.state))) return;
  await hub.withCoordinatedThread(thread.id, async () => {
    if (hub.closed) return;
    const archive = require('./archive-confirmed.js');
    return archive.whileOpen(hub, thread.id, async () => {
      const current = await hub.thread(thread.id);
      const saved = current._gated_restart;
      if (!matches(saved)) return;
      const lead = current.sessions.find(item => item.name === target.name && item.restart_attempt === target.restart_attempt);
      if (!lead) return;
      markGatedStopped(current, lead);
      if (saved.cancel_for) {
        if (saved.cancel_for === 'freeze' && lead.init_gate) lead.init_gate.freeze_retired_at = new Date().toISOString();
        saved.phase = 'cancelled';
        finishGatedRequest(saved, 'failed', 'Thread is archiving or frozen');
      } else {
        saved.phase = phase === 'stopping' ? 'placement' : 'recovery';
      }
      await require('./start-problems.js').syncCard(hub, current);
      await hub.save(current);
      if (saved.phase === 'placement') scheduleGated(hub, thread.id);
    });
  });
}

function inspectGated(hub, thread, op) {
  return inspectRestart(hub, thread, { candidate: op.name, attempt_id: op.launch_id }).catch(() => null);
}

// Acts on a ready, stuck, stopped or retired lookup of the exact launch; true when it did.
async function inspectGatedLaunch(hub, thread, op, looked) {
  const result = looked === undefined ? await inspectGated(hub, thread, op) : looked;
  const pane = result?.session;
  const exact = pane?.name === op.name && pane.restart_attempt === op.launch_id && pane.idle_start === true;
  if (!['retired', 'stopped'].includes(result?.state) && !(exact && ['ready', 'stuck'].includes(pane.status))) return false;
  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const active = current._gated_restart;
    if (hub.closed || active?.launch_id !== op.launch_id || active.phase !== 'dispatched' || active.cancel_for) return;
    const lead = current.sessions.find(item => item.name === op.name);
    if (result.state === 'running' && exact && pane.status === 'ready') return gatedReady(hub, current, active, lead, pane);
    // A retired lookup of a launch this hub asked to retire is that retirement's receipt.
    if (result.state === 'retired' && active.fence && !active.admitted) {
      applyGatedFence(current, active, lead, 'Lead startup deadline expired');
      await hub.save(current);
      scheduleGated(hub, thread.id);
      return;
    }
    failGatedLaunch(current, active, lead, 'Lead stopped or got stuck at startup');
    await hub.save(current);
    scheduleGated(hub, thread.id);
  });
  return true;
}

function postingGated(hub) {
  if (!gatedPosts.has(hub)) gatedPosts.set(hub, new Set());
  return gatedPosts.get(hub);
}

// One in-process sender per launch, held across its status check and POST: a replay that sees
// no admission cannot post on a precheck made while an earlier sender is still working.
const gatedSenders = new WeakMap();
function sendingGated(hub) {
  if (!gatedSenders.has(hub)) gatedSenders.set(hub, new Set());
  return gatedSenders.get(hub);
}

async function launchGated(hub, thread, op, body) {
  const posting = postingGated(hub);
  posting.add(op.launch_id);
  try {
    await require('./archive-confirmed.js').refuse(hub, thread.id, 'the replacement launch');
    await hub.call(thread.machine, '/v1/sessions', 'POST', body, PREPARATION_MS);
  } catch (error) {
    await hub.withCoordinatedThread(thread.id, async () => {
      const current = await hub.thread(thread.id);
      const active = current._gated_restart;
      if (hub.closed || active?.launch_id !== op.launch_id || active.phase !== 'dispatched' || active.cancel_for) return;
      const lead = current.sessions.find(item => item.name === op.name);
      if (lead) require('./sessions.js').recordStartFailure(lead, error);
      if (!(error.status >= 400 && error.status < 500)) { await hub.save(current); return; }
      // Kept, not failed: retire-if-unadmitted settles a refused pooled start first.
      if (splitStart(lead) && !active.admitted) {
        active.unadmitted = String(error.message).slice(0, 300);
        // The sign-in moved on before first admission: fence this identity and wait in the
        // current pool for evidence, then continue the same restart with a fresh dispatch.
        if (/sign-in generation changed or is unknown/.test(error.message)) {
          active.stale_generation = true;
          setGatedWait(active, `Antigravity sign-in changed on ${thread.machine}; waiting for current quota evidence`);
        }
        if (/model is unavailable on this machine|model availability is unknown or unavailable/.test(error.message)) {
          // Published at once; the cached catalog the hub trusted is dropped so placement asks again.
          active.unavailable = true;
          setGatedWait(active, `Antigravity model ${lead.model} is unavailable on ${thread.machine}`);
          await require('./agy-catalog.js').invalidateModelCatalog(hub, { machine: thread.machine });
        }
      }
      else failGatedLaunch(current, active, lead, error.message);
      await hub.save(current);
    });
  } finally {
    posting.delete(op.launch_id);
  }
  scheduleGated(hub, thread.id);
}

// The admission tuple of a pooled gated start: a change in any field is a different start.
const GATED_TUPLE = ['cli', 'account', 'machine', 'quota_pool', 'model', 'effort', 'sign_in_generation'];
function gatedTuple(session, machine) {
  return {
    cli: session.cli, account: session.account, machine, quota_pool: session.quota_pool,
    model: session.model ?? null, effort: session.effort ?? null, sign_in_generation: session.sign_in_generation ?? null,
  };
}

// A successful same-pool placement can confirm the frozen tuple or identify a change.
// A wait or unavailable placement keeps the original dispatch without posting it.
async function gatedTupleChange(hub, thread, op, status) {
  const origin = thread.sessions.find(lead => lead.name === op.from);
  if (!origin) return { wait: 'The original lead is unavailable for the Antigravity quota check' };
  let placement;
  try {
    const excluded = Date.parse(origin.limited_until) > Date.now() ? [origin.account] : [];
    placement = await policy.chooseSuccessor(hub, thread, origin, {
      machineStatus: status, excludeAccounts: excluded, quotaPool: op.quota_pool, pinned: true, requireModelAvailable: true,
    });
  } catch { return { wait: 'Antigravity availability could not be checked' }; }
  if (!placement?.account) return { wait: placement?.reason || `Antigravity (${op.quota_pool}) has no room yet` };
  const fresh = gatedTuple({
    cli: cliOf(placement.provider), account: placement.account.id, quota_pool: placement.quota_pool,
    model: placement.model, effort: placement.effort, sign_in_generation: placement.sign_in_generation,
  }, op.dispatch.machine);
  const changed = GATED_TUPLE.filter(field => (op.dispatch.tuple[field] ?? null) !== (fresh[field] ?? null));
  return changed.length ? { changed: changed.join(', ') } : null;
}

// Sends the saved pooled dispatch, exactly, once the target runs the hub's commit. Nothing is
// posted while the target is unreachable or on another commit; the lookup sweep tries again.
async function sendGatedDispatch(hub, thread, op, { replay }) {
  const senders = sendingGated(hub);
  if (senders.has(op.launch_id)) return;
  senders.add(op.launch_id);
  try { await sendGatedDispatchOnce(hub, thread, op, { replay }); } finally { senders.delete(op.launch_id); }
}

async function sendGatedDispatchOnce(hub, thread, op, { replay }) {
  const status = await hub.call(op.dispatch.machine, '/v1/status', 'GET', undefined, CALL_MS).catch(() => null);
  if (!status || await require('./ready.js').outOfDate(hub, status)) return;
  if (replay) {
    const change = await gatedTupleChange(hub, thread, op, status);
    // A changed tuple never authorizes a new dispatch here: the exact one is fenced first.
    if (change?.changed) return settleUnadmitted(hub, thread, op, `Lead placement changed before admission (${change.changed})`, { rerank: true });
    // No room in the pool now: keep the frozen request, post nothing, and say why.
    if (change?.wait) {
      await hub.withCoordinatedThread(thread.id, async () => {
        const current = await hub.thread(thread.id);
        const active = current._gated_restart;
        if (hub.closed || active?.launch_id !== op.launch_id || active.phase !== 'dispatched' || active.cancel_for || active.admitted || active.fence) return;
        if (!setGatedWait(active, change.wait)) return;
        await hub.save(current);
      });
      return;
    }
  }
  let body;
  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const active = current._gated_restart;
    if (hub.closed || active?.launch_id !== op.launch_id || active.phase !== 'dispatched' || active.cancel_for
        || active.admitted || active.unadmitted || active.fence || !active.dispatch || postingGated(hub).has(op.launch_id)
        || current.archived || require('./handoff.js').frozen(hub, current)) return;
    if (replay && !await recoveryAdmitted(hub, current)) return;
    active.posts = (active.posts || 0) + 1;
    clearGatedWait(active);
    await require('./start-problems.js').syncCard(hub, current);
    // A replay gives the repeated dispatch its own startup window.
    if (replay) active.deadline_at = new Date(Date.now() + PREPARATION_MS).toISOString();
    await hub.save(current);
    body = active.dispatch.body;
  });
  if (body && !hub.closed) await launchGated(hub, thread, op, body);
}

// A saved pooled dispatch with no outstanding POST in this process: look up the exact launch.
// A definite absence repeats the exact dispatch while its tuple is unchanged; an uncertain
// lookup changes nothing. Past its deadline, an exact running launch is adopted from the lookup;
// one still starting, or not exactly identified, is settled through retire-if-unadmitted.
async function reconcileGatedDispatch(hub, thread, op) {
  const looked = await inspectGated(hub, thread, op);
  if (!looked || hub.closed) return;
  if (looked.state === 'absent') return sendGatedDispatch(hub, thread, op, { replay: true });
  if (await inspectGatedLaunch(hub, thread, op, looked) || !expired(op)) return;
  const pane = looked.session;
  if (looked.state === 'running' && pane?.name === op.name && pane.restart_attempt === op.launch_id) return adoptInspectedAdmission(hub, thread, op);
  if (['running', 'starting'].includes(looked.state)) return settleUnadmitted(hub, thread, op);
}

async function activateGated(hub, thread, op) {
  const currentLead = fresh => {
    const active = fresh._gated_restart;
    return active?.name === op.name && active.launch_id === op.launch_id && active.phase === 'initializing'
      && !active.cancel_for && activationLead(hub, fresh, op.name, op.launch_id);
  };
  const needed = fresh => { const lead = currentLead(fresh); return lead && !lead.init_gate.activated_at; };
  const result = await dispatchSuccession(hub, thread, {
    name: op.name, attempt: op.launch_id, action: 'activate', state: 'activated', needed,
    apply: fresh => { currentLead(fresh).init_gate.activated_at = new Date().toISOString(); },
  }).catch(() => null);
  if (result?.state !== 'activated' || hub.closed) return;
  await hub.withCoordinatedThread(thread.id, async () => {
    const current = await hub.thread(thread.id);
    const lead = currentLead(current);
    if (lead?.init_gate.activated_at) await require('./sessions.js').deliverInitialization(hub, current, lead);
  });
}

async function advanceGated(hub, id) {
  let work;
  await hub.withCoordinatedThread(id, async () => {
    if (hub.closed) return;
    const thread = await hub.thread(id);
    const archive = require('./archive-confirmed.js');
    if (archive.closed(thread)) return;
    const op = thread._gated_restart;
    const active = thread.sessions.find(lead => lead.name === thread.active_lead);
    const frozen = require('./handoff.js').frozen(hub, thread);
    if (!gatedPending(thread)) {
      if (frozen && gateClosed(active) && active.restart_attempt && !active.init_gate.freeze_retired_at) {
        await archive.whileOpen(hub, id, async () => {
          active.init_gate.stop_decision = 'freeze';
          await hub.save(thread);
        });
        work = async () => {
          if ((await retirement(hub, thread, active).catch(() => null))?.state !== 'retired') return;
          await hub.withCoordinatedThread(id, async () => {
            return archive.whileOpen(hub, id, async () => {
              const current = await hub.thread(id);
              const lead = current.sessions.find(item => item.name === active.name);
              if (lead?.init_gate.stop_decision !== 'freeze') return;
              markGatedStopped(current, lead);
              lead.init_gate.freeze_retired_at = new Date().toISOString();
              await hub.save(current);
            });
          });
        };
      }
      return;
    }
    const target = thread.sessions.find(lead => lead.name === (op.name || op.source || op.from));
    if (op.cancel_for || frozen || thread.archived) {
      await archive.whileOpen(hub, id, async () => {
        op.cancel_for ||= frozen ? 'freeze' : 'archive';
        if (target.init_gate) target.init_gate.stop_decision = op.cancel_for;
        if (!op.name && op.phase !== 'stopping') {
          op.phase = 'cancelled';
          finishGatedRequest(op, 'failed', 'Thread is archiving or frozen');
        } else if (op.phase !== 'stopping') {
          op.phase = 'retiring';
        }
        await require('./start-problems.js').syncCard(hub, thread);
        await hub.save(thread);
        if (op.phase !== 'cancelled') work = () => performGatedStop(hub, thread, op, target, op.phase);
      });
      return;
    }
    if (op.phase === 'stopping' || op.phase === 'retiring') {
      work = () => performGatedStop(hub, thread, op, target, op.phase);
      return;
    }
    if (op.phase === 'placement') return reserveGatedLaunch(hub, thread, op);
    if (op.phase === 'dispatched' && splitStart(target) && !op.admitted) {
      const posting = postingGated(hub).has(op.launch_id) || sendingGated(hub).has(op.launch_id);
      if (op.unadmitted || op.fence || ((posting || !op.dispatch) && expired(op))) work = () => settleUnadmitted(hub, thread, op);
      else if (op.dispatch && !posting) work = () => reconcileGatedDispatch(hub, thread, op);
      else work = () => inspectGatedLaunch(hub, thread, op);
      return;
    }
    if (ownsStartup(thread, target) && expired(op)) {
      failGatedLaunch(thread, op, target, 'Lead startup deadline expired');
      await require('./start-problems.js').syncCard(hub, thread);
      await hub.save(thread);
      work = () => performGatedStop(hub, thread, op, target, 'retiring');
      return;
    }
    if (op.phase === 'dispatched') {
      work = () => inspectGatedLaunch(hub, thread, op);
      return;
    }
    if (op.phase === 'initializing') {
      await require('./sessions.js').deliverInitialization(hub, thread, target);
      if (target.init_gate.state === 'recovering') {
        op.phase = 'recovery';
        finishGatedRequest(op, 'failed', target.init_gate.failure);
        await require('./start-problems.js').syncCard(hub, thread);
        await hub.save(thread);
      } else if (target.init_gate.state === 'pending' && !target.init_gate.activated_at && await recoveryAdmitted(hub, thread)) {
        work = () => activateGated(hub, thread, op);
      }
      return;
    }
    if (!await recoveryAdmitted(hub, thread)) return;
    const sessions = require('./sessions.js');
    const settings = await settingsStore.load(hub);
    const scout = { light: await sessions.resolveScout(hub, target.provider, settings.other_agents.scout), heavy: null };
    const layers = settingsStore.roleLayers(settings, 'lead', thread.project, scout, target.provider, false, {
      multiRepo: isMultiRepoThread(thread) ? thread.multi_repo : undefined,
      verification: settingsStore.effectiveVerification(thread, settings),
    });
    if (expired(op)) return;
    const body = sessions.buildStartBody(thread, target, { ...target, layers }, settings, {
      worktree: target.worktree, branch: target.branch,
      ...(!target.worktree && thread.checkout_sha ? { from_remote_branch: { sha: thread.checkout_sha } } : {}),
    });
    const status = await hub.call(thread.machine, '/v1/status', 'GET', undefined, CALL_MS);
    const source = thread.sessions.find(session => session.name === op.from);
    const protocol = require('./start-problems.js').replacementProtocol(status, source);
    if (protocol) op.native_protocol = protocol; else delete op.native_protocol;
    Object.assign(target, { template_id: layers.template?.id || null, style_version: settings.style_version });
    op.phase = 'dispatched';
    const dispatch = { ...body, ...poolBody(target), ...requireTransport(op), idle_start: true };
    // A pooled start saves its exact dispatch first, so a lost POST is repeated byte for byte,
    // even by a later hub process. The record is private: it carries the session token.
    if (splitStart(target)) op.dispatch = { machine: thread.machine, body: dispatch, tuple: gatedTuple(target, thread.machine) };
    await hub.save(thread);
    // Machine callbacks can acquire the lock while the start is in flight.
    work = op.dispatch
      ? () => { sendGatedDispatch(hub, thread, op, { replay: false }).catch(() => {}); }
      : () => { launchGated(hub, thread, op, dispatch).catch(() => {}); };
  });
  if (work && !hub.closed) await work();
}

function needsGatedReconcile(hub, thread) {
  if (gatedPending(thread)) return true;
  const gate = thread.sessions?.find(lead => lead.name === thread.active_lead)?.init_gate;
  return Boolean(!thread.archived && gate && gate.state !== 'open' && !gate.freeze_retired_at
    && require('./handoff.js').frozen(hub || {}, thread));
}

function reconcileGated(hub, id) {
  if (hub.closed) return;
  if (!gatedWork.has(hub)) gatedWork.set(hub, new Map());
  const active = gatedWork.get(hub);
  if (active.has(id)) return active.get(id);
  const work = advanceGated(hub, id).catch(() => {}).finally(() => active.delete(id));
  active.set(id, work);
  return work;
}

function scheduleGated(hub, id) {
  setImmediate(async () => {
    await gatedWork.get(hub)?.get(id);
    await reconcileGated(hub, id);
  });
}

module.exports = {
  pending, blocksDelivery, ownedLimit, recordOwnedLimit, assessApproval, tryReserve, needsReconcile, gateClosed,
  recoverInitialization, applyInitializationEvent, confirmPromotedExit, recordPromotedExit, childrenContext,
  candidateEvent, reconcile, afterCandidateReady, promote, withRestartAdmission, cancelForArchive, refreshOwnedLimit,
  gatedPending, gatedStartWait, gatedRecoveryPending, ownsStartup, inSuccessionLineage, syncRecoveryNotice, pressRecovery, requestGatedRestart,
  checkGuard, checkGuardNow,
  gatedEvent, needsGatedReconcile, reconcileGated, finishArchiveCancellation,
};
