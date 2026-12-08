'use strict';

const crypto = require('node:crypto');
const policy = require('./succession-policy.js');
const settingsStore = require('./settings.js');
const usage = require('./usage.js');
const leadInput = require('./lead-input.js');
const { currentLiveLead } = require('./lead-recipient.js');
const { special } = require('./assistant.js');
const { isMultiRepoThread } = require('./multi-repo.js');
const { cliOf, PROVIDERS } = require('./providers.js');

const PREPARATION_MS = 60_000;
const CALL_MS = 5_000;
const advancing = new WeakMap();

function pending(thread) {
  return thread._succession?.state === 'pending';
}

function blocksDelivery(thread, lead) {
  return Boolean(lead.succession_candidate || lead.succession_failed
    || (pending(thread) && thread._succession.predecessor === lead.name));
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

function admitted(hub, thread, lead) {
  return !special(thread) && !thread.package && !thread.archived && !thread._archive_input_hold && !require('./handoff.js').frozen(hub, thread)
    && !require('./live-restart.js').isPending(thread)
    && lead?.live && lead.ready && lead.turn_ended === true && currentLiveLead(thread)?.name === lead.name
    && !lead.switching && !lead.deferred_switch && (!lead.init_gate || lead.init_gate.state === 'open');
}

async function assessApproval(hub, thread) {
  const approval = thread.pinned?.approval || [...(thread.cards || [])].reverse().find(card =>
    card.kind === 'approval' && !card.replaced && !card.retracted_at && card.answered_action === 'start-building');
  if (!approval) return {};
  const remote = require('./remote-plan.js');
  let status;
  if (thread.slug && await remote.isRemote(hub, thread)) {
    const content = await remote.read(hub, thread, 'PLAN.md').catch(() => null);
    status = content?.match(/^status:\s*([^\s#]+)/m)?.[1];
  } else {
    // An unreadable plan does not prove the approval was invalidated.
    status = await require('./views.js').readStatus({ ...thread, last_status: undefined });
  }
  const after = Date.parse(approval.answered_at || approval.created_at || approval.at);
  const buildOwner = approval.answered_action === 'start-building' && (thread.sessions || []).some(session =>
    session.role === 'sub-lead' && session.started_by === approval.session && session.ready
    && Date.parse(session.created_at) >= after);
  return { approval_card: approval, plan_status: status, build_owner: buildOwner };
}

// Delivery callers already own the thread lock. A package member also needs its
// coordinator lock, so its caller re-enters the delivery boundary with both locks.
async function tryReserve(hub, thread, lead, { queueDeliverable, coordinated = false }) {
  if (!queueDeliverable || !lead.account || pending(thread) || lead.role !== 'lead' || !admitted(hub, thread, lead)
      || !leadInput.isEnrollableLead(thread, lead) || leadInput.hasUnresolvedDelivery(thread)
      || leadInput.hasBufferedDraft(lead) || leadInput.hasInheritedPermissionHold(thread, lead)) return false;
  const [settings, readings] = await Promise.all([settingsStore.load(hub), usage.readings(hub)]);
  const reading = readings[lead.account];
  const limit = ownedLimit(thread, lead);
  if (!limit && !policy.usageTrigger({ ...reading, provider: lead.provider }, settings).trigger) return false;

  const machineStatus = await hub.call(thread.machine, '/v1/status', 'GET', undefined, CALL_MS).catch(() => null);
  const assessment = await assessApproval(hub, thread);
  if (!policy.shouldAttempt(thread, lead, { reading, settings, machineStatus, queueDeliverable, assessment }).attempt
      || await require('./ready.js').outOfDate(hub, machineStatus)) return false;
  const selected = await policy.chooseSuccessor(hub, thread, lead, { machineStatus });
  if (!selected.account) return false;
  const previous = thread._succession;
  if (previous?.state === 'aborted' && previous.predecessor === lead.name && previous.account.id === selected.account.id
      && Date.parse(previous.retry_at) > Date.now()) return false;
  if (thread.package_of && !coordinated) return 'coordinate';

  const sessions = require('./sessions.js');
  if (lead._lead_input_enrollment?.state !== 'committed') {
    const enrollment = await leadInput.ensureEnrollment(hub, thread, lead, { isCompacting: sessions.isCompacting });
    if (enrollment.mode !== 'enrolled') return false;
  }
  const status = await leadInput.fetchAdmissionStatus(hub, thread, lead).catch(() => null);
  if (status?.protocol !== 1 || status.enrolled !== true || status.turn_id || !status.idle_boundary
      || leadInput.hasIdentityDisagreement(lead, status)
      || (status.enrollment_id && status.enrollment_id !== lead._lead_input_enrollment.id)) return false;
  leadInput.syncAdmissionMetadata(lead, status);
  try {
    await settingsStore.projectAdmission(hub, thread.machine, thread.project);
    if (thread.package_of) await require('./threads.js').assertPackageMemberStartAllowed(hub, thread);
  } catch (error) {
    if (error.status) return false;
    throw error;
  }

  const now = Date.now(), id = crypto.randomUUID();
  const { account, provider, model, effort } = selected;
  const name = sessions.newSessionName(thread, 'lead');
  const candidate = {
    name, role: 'lead', started_by: null, token: crypto.randomBytes(32).toString('hex'),
    succession_candidate: id, restart_attempt: id, provider, cli: cliOf(provider),
    account: account.id, model: model ?? null, effort: effort ?? null,
    worktree: thread.worktree || lead.worktree, branch: thread.branch || lead.branch, local_run_id: thread.local_run_id,
    status: 'starting', live: true, ready: false, first_message: false, queue: [],
    created_at: new Date(now).toISOString(),
  };
  thread._succession = {
    attempt_id: id, state: 'pending', phase: 'reserved', predecessor: lead.name, candidate: name,
    account: { id: account.id, name: account.name }, provider, model: candidate.model, effort: candidate.effort,
    deadline_at: new Date(now + PREPARATION_MS).toISOString(), decision: null,
    ...(limit ? { limit_owned: { limited_until: limit } } : {}),
  };
  thread.sessions.push(candidate);
  await hub.save(thread);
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
  if (op.phase !== 'launch_dispatched' || op.decision) return;
  if (expired(op)) {
    await markAbort(hub, thread, op, 'preparation deadline expired');
    return;
  }
  Object.assign(candidate, {
    ready: true, status: 'ready', launch_confirmed: true, turn_ended: true,
    turn_ended_at: new Date().toISOString(),
  });
  for (const key of ['pane_generation', 'session_instance', 'hook_transport']) {
    if (info[key] != null) candidate[key] = info[key];
  }
  op.phase = 'candidate_ready';
  await hub.save(thread);
  setImmediate(() => afterCandidateReady(hub, thread.id, op.attempt_id).catch(() => {}));
}

// T5a2 adds the outgoing fence and readiness revalidation here. The caller has
// already persisted candidate_ready. Do not activate or submit work in this step.
async function afterCandidateReady(_hub, _threadId, _attemptId) {}

async function markAbort(hub, thread, op, reason) {
  if (!decideAbort(op, reason)) return;
  await hub.save(thread);
  schedule(hub, thread.id, op.attempt_id);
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

function restartCall(hub, thread, op, action) {
  return hub.call(thread.machine, `/v1/sessions/${encodeURIComponent(op.candidate)}/restart`, 'POST',
    { action, thread_id: thread.id, restart_attempt: op.attempt_id }, CALL_MS);
}

function successionCall(hub, thread, op, action) {
  return hub.call(thread.machine, `/v1/sessions/${encodeURIComponent(op.candidate)}/succession`, 'POST',
    { action, thread_id: thread.id, attempt_id: op.attempt_id }, CALL_MS);
}

async function abort(hub, thread, op) {
  // Both sessions share the machine and its thread/attempt abort record. Aborting
  // via the candidate releases the predecessor fence and retires the exact launch.
  let inspection = await restartCall(hub, thread, op, 'inspect').catch(() => null);
  const alreadyAborted = inspection?.state === 'retired'
    && (await successionCall(hub, thread, op, 'status').catch(() => null))?.state === 'aborted';
  if (!alreadyAborted) {
    if ((await successionCall(hub, thread, op, 'abort')).state !== 'aborted') return;
    inspection = await restartCall(hub, thread, op, 'inspect');
    if (inspection?.state !== 'retired') return;
  }

  await hub.withCoordinatedThread(thread.id, async () => {
    const fresh = await hub.thread(thread.id);
    const current = matching(fresh, op.attempt_id);
    if (current?.decision !== 'aborted') return;
    const candidate = fresh.sessions.find(session => session.name === current.candidate);
    delete candidate.succession_candidate;
    Object.assign(candidate, {
      succession_failed: current.attempt_id, live: false, ready: false, status: 'ended',
      ended_at: new Date().toISOString(), error: current.abort_reason,
    });
    Object.assign(current, { state: 'aborted', phase: 'settled', retry_at: new Date(Date.now() + PREPARATION_MS).toISOString() });
    fresh._succession_history = [...(fresh._succession_history || []), { ...current }].slice(-20);
    await hub.save(fresh);
    const lead = currentLiveLead(fresh);
    if (lead?.name === current.predecessor && !hub.closed) await require('./sessions.js').deliver(hub, fresh, lead, { skipSuccession: true });
  });
}

async function inspectLaunch(hub, thread, op) {
  const inspected = await restartCall(hub, thread, op, 'inspect');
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
    await hub.call(thread.machine, '/v1/sessions', 'POST', body, PREPARATION_MS);
  } catch (error) {
    if (error.status >= 400 && error.status < 500) {
      await hub.withCoordinatedThread(thread.id, async () => {
        const fresh = await hub.thread(thread.id);
        const current = matching(fresh, op.attempt_id);
        if (current) await markAbort(hub, fresh, current, error.message);
      });
    }
  }
  // A lost response, including a timeout before registration, is ambiguous.
  // Subsequent sweeps inspect the exact attempt without firing another start.
  schedule(hub, thread.id, op.attempt_id);
}

async function advance(hub, id, attemptId) {
  let work;
  await hub.withCoordinatedThread(id, async () => {
    const thread = await hub.thread(id);
    const op = matching(thread, attemptId);
    if (!op) return;
    const predecessor = thread.sessions.find(session => session.name === op.predecessor);
    if (!op.decision && (expired(op) || !predecessor?.live || thread.archived || require('./handoff.js').frozen(hub, thread))) {
      decideAbort(op, expired(op) ? 'preparation deadline expired' : 'predecessor or thread unavailable');
      await hub.save(thread);
    }
    if (op.decision === 'aborted') { work = () => abort(hub, thread, op); return; }
    if (op.decision) return;
    if (['launch_dispatched', 'candidate_ready'].includes(op.phase)) { work = () => inspectLaunch(hub, thread, op); return; }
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
    op.phase = 'launch_dispatched';
    await hub.save(thread);
    // Let the next sweep expire or cancel the attempt even if this POST hangs.
    work = () => { launch(hub, thread, op, { ...body, idle_start: true }).catch(() => {}); };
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
  setImmediate(() => reconcile(hub, id, attemptId));
}

module.exports = { pending, blocksDelivery, ownedLimit, recordOwnedLimit, assessApproval, tryReserve, candidateEvent, reconcile, afterCandidateReady };
