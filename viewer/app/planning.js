'use strict';

// Background planning assignments: a sub-lead started with `purpose: 'planning'`.
//
// Everything about one assignment lives on its session record under `planning`, which
// `publicSession` strips, and its result is never a card, so no public projection can carry
// the draft. The launch is reserved under the thread lock and provisioned outside it; the
// saved `unanswered_start` (name, token, attempt) is the only identity ever sent to the
// machine for that attempt.
const crypto = require('node:crypto');
const { appError } = require('./state.js');
const { currentLiveLead, resolveLeadRecipient } = require('./lead-recipient.js');
const { isMultiRepoThread, primaryRepo } = require('./multi-repo.js');
const { REPORT_MAX, NOTICE_TAG } = require('./planning-contract.js');

const STATUSES = new Set(['planning', 'ready-for-review']);
const CARD_KINDS = new Set(['message', 'result', 'lesson']);
const CLOSINGS = new Set(['adopted', 'set-aside']);
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
// Entries a replacement lead must have dealt with before it is asked to adopt a draft.
const INHERITED = new Set(['context', 'initialize', 'user', 'card']);

const is = (session) => session?.purpose === 'planning' && Boolean(session.planning);
const unsettled = (session) => is(session) && ['reserved', 'sent'].includes(session.planning.launch);
const list = (thread) => (thread.sessions || []).filter(is);
const key = (thread, session) => `${thread.id}\0${session.name}`;
const now = () => new Date().toISOString();

function state(session) {
  const p = session.planning;
  if (p.closed) return p.closed.as;
  if (p.result) return p.result.outcome === 'done' ? 'returned' : 'blocked';
  if (p.launch === 'failed') return 'failed';
  if (!session.live) return 'lost';
  if (session.status === 'waiting') return 'waiting';
  return p.launch === 'launched' ? 'running' : 'starting';
}

// Metadata only: safe for the restart context and the lead's session list. Never the report.
function metadata(session) {
  const p = session.planning;
  return {
    session: session.name, ...(session.title ? { title: session.title } : {}), attempt_id: session.attempt_id,
    input_commit: p.input_commit, ...(p.input_members ? { input_members: p.input_members } : {}),
    state: state(session), live: Boolean(session.live), ...(p.result ? { result_id: p.result.id } : {}),
    ...(p.failure ? { failure: p.failure } : {}),
  };
}

const assignments = (thread) => list(thread).map(metadata);
const command = (hub, args) => `node ${hub.root}/viewer/app/wc.js session ${args}`;

function notice(thread, recipient, from, text, tag) {
  const target = thread.sessions.find((item) => item.name === recipient);
  if (!target) return null;
  const entry = { id: crypto.randomUUID(), text: `[wc:from ${from}] ${NOTICE_TAG} ${text}`, source: 'result', at: now(), planning: tag };
  target.queue ||= [];
  target.queue.push(entry);
  thread.queues ||= {};
  thread.queues[target.name] = target.queue;
  return target.name;
}

// A notice that has not been dispatched may be withdrawn; a dispatched one settles by receipt.
const unsentNotice = (entry) => Boolean(entry?.planning && entry.planning.kind !== 'failure' && !entry.submit_id && !entry._lead_input);

function dropNotices(thread, session) {
  for (const target of thread.sessions) {
    if (!target.queue?.some((entry) => unsentNotice(entry) && entry.planning.session === session.name)) continue;
    target.queue = target.queue.filter((entry) => !(unsentNotice(entry) && entry.planning.session === session.name));
    thread.queues[target.name] = target.queue;
  }
}

function close(thread, session, as, by = null) {
  if (session.planning.closed) return false;
  session.planning.closed = { as, at: now(), ...(by ? { by } : {}) };
  dropNotices(thread, session);
  return true;
}

// An approval or a finished thread has moved past every draft.
function closeAll(thread, as) {
  for (const session of list(thread)) close(thread, session, as);
}

// --- Admission -------------------------------------------------------------------------

async function planStatus(hub, thread) {
  const views = require('./views.js');
  if (!thread.slug) thread.slug = await views.discoverSlug(thread, hub);
  if (!thread.slug) return null;
  const remote = require('./remote-plan.js');
  if (await remote.isRemote(hub, thread)) {
    const snapshot = await hub.client.handoff(thread.machine, {
      action: 'status', thread_id: thread.id, project: primaryRepo(thread).path,
      worktree: primaryRepo(thread).worktree, slug: thread.slug,
    }).catch(() => null);
    return snapshot?.plan_status || null;
  }
  return views.readStatus({ ...thread, last_status: undefined });
}

function approvalHolds(thread, status) {
  const approval = (thread.cards || []).findLast((card) => card.kind === 'approval' && !card.replaced && !card.retracted_at);
  if (!approval) return false;
  if (!approval.answered) return true;
  // Pressed Start building, and nothing has sent the plan back to planning since.
  return approval.answered_action === 'start-building' && status !== 'planning' && !require('./cards.js').currentDone(thread);
}

async function inputSnapshot(hub, thread, inputCommit) {
  const { multi_repo } = require('./sessions.js').sessionProject(thread);
  let answer;
  try {
    answer = await hub.call(thread.machine, '/v1/planning-input', 'POST', {
      thread_id: thread.id, worktree: thread.worktree, ...(multi_repo ? { multi_repo } : {}), input_commit: inputCommit, plan_slug: thread.slug,
    }, 30_000);
  } catch (error) {
    if (error.status === 404) throw appError(409, 'This machine cannot run planning assignments. Plan directly, or update the machine service.');
    if (error.status) throw appError(409, `The planning assignment was refused: ${error.body?.error || error.message}`);
    throw appError(503, 'the machine did not answer; run the same command again');
  }
  const members = answer?.input_members;
  if (typeof answer?.input_commit !== 'string' || !SHA.test(answer.input_commit)
    || (members !== undefined && members !== null && (typeof members !== 'object' || Array.isArray(members) || !Object.values(members).every((sha) => SHA.test(sha))))
    || (isMultiRepoThread(thread) && !Object.keys(members || {}).length)) {
    throw appError(409, 'This machine returned an invalid planning snapshot');
  }
  return { input_commit: answer.input_commit, ...(members && Object.keys(members).length ? { input_members: members } : {}) };
}

// The caller holds the thread lock. Returns once the reservation is saved.
async function start(hub, thread, caller, payload) {
  const { publicSession, newSessionName } = require('./sessions.js');
  if (caller.role !== 'lead' || payload.role !== 'sub-lead') throw appError(403, 'only a lead may start a planning assignment, as a sub-lead');
  if (!payload.attempt_id) throw appError(400, 'attempt_id is required');
  if (typeof payload.input_commit !== 'string' || !SHA.test(payload.input_commit)) throw appError(400, '--input-commit must be a full commit id');
  const answer = (session, extra = {}) => ({ session: { ...publicSession(session), assignment: metadata(session) }, ...extra });
  // One attempt, one assignment, whichever lead asks and whatever became of it.
  const same = thread.sessions.find((item) => item.attempt_id === payload.attempt_id && (is(item) || item.started_by === caller.name));
  if (same) {
    if (!is(same) || same.planning.requested_commit !== payload.input_commit) throw appError(409, 'that attempt id already names a different start');
    if (unsettled(same) && same.live && same.status !== 'waiting') schedule(hub, thread, same);
    return answer(same, { duplicate: true });
  }
  if (currentLiveLead(thread)?.name !== caller.name) throw appError(403, 'only the current lead may start a planning assignment');
  if (thread.sessions.some((item) => item.role === 'sub-lead' && item.live)) throw appError(409, 'a live sub-lead already exists');
  await require('./settings.js').projectAdmission(hub, thread.machine, thread.project);
  const status = await planStatus(hub, thread);
  if (!STATUSES.has(status)) throw appError(409, `a planning assignment needs a plan in planning or ready-for-review (this one is ${status || 'missing'})`);
  if (approvalHolds(thread, status)) throw appError(409, 'an approval is open or the build was accepted; planning cannot take the sub-lead slot');
  const snapshot = await inputSnapshot(hub, thread, payload.input_commit);
  const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 80) : '';
  thread.local_run_id ||= crypto.randomUUID();
  const session = {
    name: newSessionName(thread, 'sub-lead'), role: 'sub-lead', purpose: 'planning', started_by: caller.name,
    token: crypto.randomBytes(32).toString('hex'), attempt_id: payload.attempt_id, local_run_id: thread.local_run_id,
    status: 'starting', queue: [], ready: false, live: true, created_at: now(),
    ...(title ? { title } : {}), ...(typeof payload.brief === 'string' ? { brief: payload.brief } : {}),
    pending_start: {
      role: 'sub-lead', started_by: caller.name, attempt_id: payload.attempt_id, brief: payload.brief, title: payload.title,
      tier: payload.tier, provider: payload.provider, not_provider: payload.not_provider,
    },
    planning: { launch: 'reserved', plan_slug: thread.slug, requested_commit: payload.input_commit, ...snapshot },
  };
  thread.sessions.push(session);
  await hub.save(thread);
  schedule(hub, thread, session);
  return answer(session);
}

// --- Launch ----------------------------------------------------------------------------

function schedule(hub, thread, session, work = launch) {
  const id = thread.id, name = session.name;
  setImmediate(() => work(hub, id, name).catch((error) => console.error('Planning assignment:', error.message)));
}

function settleCancelled(thread, session) {
  Object.assign(session, { live: false, status: 'stopped', ended_at: session.ended_at || now() });
  if (unsettled(session)) session.planning.launch = 'cancelled';
  delete session.unanswered_start; delete session.pending_start; delete session.error;
  delete session.waiting_until; delete session.waiting_reason; delete session.waiting_provider;
  require('./sessions.js').refreshProjectTools(thread);
}

// The failure and the lead's notice are saved together.
function fail(hub, thread, session, reason) {
  Object.assign(session, { live: false, status: 'failed', ended_at: now(), error: reason });
  session.planning.launch = 'failed';
  session.planning.failure = reason;
  delete session.unanswered_start; delete session.pending_start;
  require('./sessions.js').refreshProjectTools(thread);
  return notice(thread, resolveLeadRecipient(thread, session.started_by), 'app',
    `planning assignment ${session.name} (attempt ${session.attempt_id}) did not start: ${String(reason).slice(0, 300)}. You can plan directly or start a new attempt.`,
    { kind: 'failure', session: session.name });
}

const cancelWanted = (hub, thread, session) => Boolean(session.planning.stop_requested || !session.live || thread.archived || require('./handoff.js').frozen(hub, thread));

// Asks the machine to kill a start nobody here is waiting on. True only once it is gone.
async function confirmCancelled(hub, thread, session) {
  try {
    const killed = await hub.call(thread.machine, '/v1/handoff', 'POST', { action: 'kill', thread_id: thread.id, names: [session.name] }, 10_000);
    if (!Array.isArray(killed?.names) || killed.names.includes(session.name)) return false;
    try {
      const removed = await hub.call(thread.machine, `/v1/sessions/${encodeURIComponent(session.name)}`, 'DELETE');
      if (removed?.pending) return false;
    } catch (error) { if (error.status !== 404) return false; }
    return true;
  } catch { return false; }
}

async function prepare(hub, thread, session) {
  const sessions = require('./sessions.js');
  const input = session.pending_start || {};
  const placement = await sessions.preparePlacement(hub, thread, 'sub-lead', input);
  if (placement.wait) {
    const { wait } = placement.selection;
    Object.assign(session, { status: 'waiting', waiting_until: wait.until, waiting_reason: wait.reason, waiting_provider: wait.provider });
    await hub.save(thread);
    return null;
  }
  const status = await hub.call(thread.machine, '/v1/status', 'GET').catch(() => null);
  if (status && await require('./ready.js').outOfDate(hub, status)) throw appError(409, 'machine service out of date');
  const { selection, cli, resolved, settings, layers, sessionEffort } = placement;
  delete session.waiting_until; delete session.waiting_reason; delete session.waiting_provider;
  Object.assign(session, { status: 'starting', cli, provider: selection.provider, account: selection.account.id, model: resolved.model, effort: sessionEffort, template_id: layers.template?.id || null });
  if (selection.note) session.note = selection.note;
  const body = {
    ...sessions.buildStartBody(thread, session, { role: 'sub-lead', cli, selection, resolved, sessionEffort, layers }, settings, { brief: input.brief }),
    purpose: 'planning',
    input_commit: session.planning.input_commit,
    ...(session.planning.input_members ? { input_members: session.planning.input_members } : {}),
  };
  const firstMessage = require('./providers.js').PROVIDERS[selection.provider].typesRoleMessage || Boolean(input.brief);
  // Saved before the call: from here the machine may hold this attempt, even across a restart.
  session.unanswered_start = { body, first_message: firstMessage };
  session.planning.launch = 'sent';
  session.first_message = firstMessage;
  if (firstMessage) { session.turn_started_at = now(); sessions.beginTurn(session, session.turn_started_at); }
  await hub.save(thread);
  return body;
}

// Events and the result card may have arrived while the start was unanswered; keep them.
function confirmLaunch(thread, session, started) {
  const sessions = require('./sessions.js');
  const kept = ['name', 'role', 'purpose', 'planning', 'attempt_id', 'started_by', 'queue', 'token', 'provider', 'account', 'model', 'effort', 'first_message', 'created_at', 'title', 'brief', 'finished', 'owes_reply', 'turn_ended', 'turn_ended_at', 'turn_started_at', 'pane_generation'];
  const identity = Object.fromEntries(kept.filter((field) => session[field] !== undefined).map((field) => [field, session[field]]));
  const ready = session.ready || started.status === 'ready';
  const status = session.ready ? session.status : started.status;
  Object.assign(session, started, identity, { ready, status, live: true, launch_confirmed: true });
  session.planning.launch = 'launched';
  delete session.unanswered_start; delete session.pending_start; delete session.error; delete session.ended_at; delete session.project_tools;
  sessions.applyProjectTools(thread, started);
  sessions.refreshProjectTools(thread);
  if (require('./quiet.js').watched(session) && session.first_message && !session.finished) session.owes_reply = true;
  sessions.markIdleIfFresh(session);
}

// Provisions one reserved attempt. The thread lock is not held while the machine works.
async function launch(hub, threadId, name) {
  const launches = hub.planningLaunches;
  const slot = `${threadId}\0${name}`;
  if (launches.has(slot) || hub.closed) return;
  launches.add(slot);
  let delivery = [];
  try {
    const body = await hub.withThread(threadId, async () => {
      if (hub.closed) return null;
      const thread = await hub.thread(threadId);
      const session = thread.sessions.find((item) => item.name === name);
      if (!session || !unsettled(session)) return null;
      if (cancelWanted(hub, thread, session)) {
        // Nothing was sent, or the machine confirms nothing of it remains.
        if (!session.unanswered_start || await confirmCancelled(hub, thread, session)) { settleCancelled(thread, session); await hub.save(thread); }
        return null;
      }
      if (session.unanswered_start) return session.unanswered_start.body;
      try { return await prepare(hub, thread, session); }
      catch (error) {
        const recipient = fail(hub, thread, session, error.message);
        await hub.save(thread);
        if (recipient) delivery.push(recipient);
        return null;
      }
    });
    if (body) {
      const machine = (await hub.thread(threadId)).machine;
      let started, failure;
      try { started = await require('./sessions.js').startOnMachine(hub, machine, body); }
      catch (error) { failure = error; }
      if (hub.closed) return;
      await hub.withThread(threadId, async () => {
        const thread = await hub.thread(threadId);
        const session = thread.sessions.find((item) => item.name === name);
        if (!session || session.unanswered_start?.body.token !== body.token) return;
        const cancel = cancelWanted(hub, thread, session);
        if (failure) {
          if (!failure.status) session.error = failure.message;
          else if (cancel) settleCancelled(thread, session);
          else {
            const recipient = fail(hub, thread, session, failure.body?.error || failure.message);
            if (recipient) delivery.push(recipient);
          }
        } else if (cancel) {
          let removed;
          try { removed = await hub.call(thread.machine, `/v1/sessions/${encodeURIComponent(name)}`, 'DELETE'); }
          catch (error) { removed = error.status === 404 ? { ok: true } : { pending: true }; }
          if (!removed?.pending) settleCancelled(thread, session);
          else if (!thread.archived) { confirmLaunch(thread, session, started); session.planning.stop_requested = true; }
        } else {
          confirmLaunch(thread, session, started);
          delivery.push(session.name);
        }
        await hub.save(thread);
      });
    }
  } finally { launches.delete(slot); }
  for (const target of delivery) {
    await hub.withThread(threadId, async () => {
      const thread = await hub.thread(threadId);
      const session = thread.sessions.find((item) => item.name === target);
      if (session) await require('./sessions.js').deliver(hub, thread, session);
    });
  }
}

// A stop that reached a launched assignment but could not be confirmed yet.
async function retire(hub, threadId, name) {
  await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const session = thread.sessions.find((item) => item.name === name);
    if (session?.live && session.planning?.stop_requested && !unsettled(session)) await require('./sessions.js').stopManagedSession(hub, thread, session);
  });
}

// Called by the stop lifecycle, under the thread lock. Returns a result when the launch is
// still unsettled; null lets the ordinary machine stop run.
async function stop(hub, thread, session) {
  if (!session.planning.result) close(thread, session, 'cancelled');
  session.planning.stop_requested = true;
  // Saved first, so a stop the machine cannot confirm yet is retried.
  if (!unsettled(session)) { await hub.save(thread); return null; }
  if (!session.unanswered_start) {
    settleCancelled(thread, session);
    await hub.save(thread);
    return { ok: true };
  }
  await hub.save(thread);
  if (hub.planningLaunches.has(key(thread, session))) {
    // The launch in flight settles the attempt; this only asks the machine to give up early.
    await hub.call(thread.machine, '/v1/handoff', 'POST', { action: 'kill', thread_id: thread.id, names: [session.name] }, 10_000).catch(() => {});
    return { pending: true };
  }
  if (!await confirmCancelled(hub, thread, session)) return { pending: true };
  settleCancelled(thread, session);
  await hub.save(thread);
  return { ok: true };
}

// Archive must not leave a drafting checkout behind a start still in flight.
async function retireForArchive(hub, thread) {
  let settled = true;
  for (const session of list(thread).filter((item) => unsettled(item) && item.live)) {
    if ((await stop(hub, thread, session))?.pending) settled = false;
  }
  return settled;
}

// --- Results ---------------------------------------------------------------------------

// The caller is inside the card transaction.
function acceptResult(hub, thread, session, card, deliveryId) {
  const p = session.planning;
  const id = deliveryId || crypto.randomUUID();
  const body = { outcome: card.outcome, summary: card.summary, ...(card.report !== undefined ? { report: card.report } : {}) };
  if (p.result && ['outcome', 'summary', 'report'].every((field) => p.result[field] === body[field])) return { replay: { ok: true, duplicate: true, id: p.result.id } };
  if (card.task !== 'planning') throw appError(422, 'a planning assignment reports task planning');
  if (card.commit !== undefined || card.commits !== undefined || card.manifest !== undefined) throw appError(422, 'a planning result carries no commit or manifest');
  if (card.outcome === 'done' && !card.report?.trim()) throw appError(422, 'a planning result needs its report');
  if (Buffer.byteLength(card.report || '', 'utf8') > REPORT_MAX) throw appError(422, `a planning report is at most ${REPORT_MAX} bytes`);
  if (p.closed) throw appError(422, `this planning assignment is already ${p.closed.as}; the result was not saved`);
  dropNotices(thread, session);
  p.result = { id, ...body, at: now() };
  delete p.noticed;
  session.finished = true;
  session.owes_reply = false;
  delete session.awaiting_answer;
  require('./quiet.js').reset(thread, session);
  const recipient = resolveLeadRecipient(thread, session.started_by);
  const lead = currentLiveLead(thread);
  // A replacement lead still working through what it inherited hears of this afterwards.
  if (lead && lead.name === recipient && recipient !== session.started_by && !inheritedSettled(thread, lead)) return { card: { ok: true, id, kind: 'result' }, targetName: null };
  const targetName = notice(thread, recipient, session.name,
    `planning result ${id} (${card.outcome}). Read it with \`${command(hub, `planning-result ${id}`)}\` and check the current idea and decisions before using it.`,
    { kind: 'result', session: session.name, result: id });
  if (lead && lead.name === targetName) p.noticed = lead.name;
  return { card: { ok: true, id, kind: 'result' }, targetName };
}

function inheritedSettled(thread, lead) {
  const leadInput = require('./lead-input.js');
  return Boolean(lead.live && lead.ready && lead.turn_ended === true && !lead.restart_hold
    && !require('./succession.js').gateClosed(lead)
    && !(lead.queue || []).some((entry) => entry.restart_context === true || INHERITED.has(entry.source))
    && !leadInput.hasUnresolvedOtherLead(thread, lead.name)
    && !leadInput.hasUnresolvedSessionReceipt(thread, lead)
    && !leadInput.hasUnsettledCompletionHold(thread, lead)
    && !Number.isInteger(lead.awaiting_turn_end_seq)
    && !Number.isInteger(lead.awaiting_restart_context_start_seq));
}

// A saved draft this lead has not been told about.
function awaiting(thread, lead) {
  return list(thread).filter((session) => session.planning.result && !session.planning.closed && session.planning.noticed !== lead.name);
}

// The caller holds the thread lock and saves. Queues one adoption notice per draft and lead.
function adopt(hub, thread) {
  const lead = currentLiveLead(thread);
  if (!lead || thread.archived) return false;
  const waiting = awaiting(thread, lead);
  if (!waiting.length || !inheritedSettled(thread, lead)) return false;
  for (const session of waiting) {
    const { id } = session.planning.result;
    session.planning.noticed = lead.name;
    if (lead.queue?.some((entry) => entry.planning?.result === id)) continue;
    notice(thread, lead.name, 'app',
      `planning result ${id} from ${session.name} is still waiting for you. Read it with \`${command(hub, `planning-result ${id}`)}\`, check it against the latest decisions, then close it with \`session planning-close ${id} --as adopted|set-aside\`.`,
      { kind: 'adopt', session: session.name, result: id });
  }
  return true;
}

function needsWork(thread) {
  const sessions = list(thread);
  if (!sessions.length) return false;
  if (sessions.some((s) => s.live && ((unsettled(s) && s.status !== 'waiting') || s.planning.stop_requested))) return true;
  const lead = currentLiveLead(thread);
  return Boolean(lead && awaiting(thread, lead).length);
}

// The caller holds the thread lock. Picks up launches and stops no process is working on.
function reconcile(hub, thread) {
  if (thread.archived) return;
  for (const session of list(thread)) {
    if (!session.live) continue;
    if (unsettled(session)) { if (session.status !== 'waiting' && !hub.planningLaunches.has(key(thread, session))) schedule(hub, thread, session); }
    else if (session.planning.stop_requested) schedule(hub, thread, session, retire);
  }
}

function find(thread, id) {
  const session = list(thread).find((item) => item.planning.result?.id === id) || list(thread).find((item) => item.name === id);
  if (!session) throw appError(404, 'no planning assignment or result by that id in this thread');
  return session;
}

function lookup(thread, caller, id) {
  if (caller.role !== 'lead' || !caller.live) throw appError(403, 'planning results are for the thread lead');
  const session = find(thread, id);
  const { result, closed, plan_slug } = session.planning;
  return { ...(result || {}), ...metadata(session), plan_slug, current: Boolean(result && !closed) };
}

async function closeRequest(hub, thread, caller, id, as) {
  if (caller.role !== 'lead' || currentLiveLead(thread)?.name !== caller.name) throw appError(403, 'only the current lead may close a planning result');
  if (!CLOSINGS.has(as)) throw appError(400, '--as must be adopted or set-aside');
  const session = find(thread, id);
  if (!session.planning.result && !session.planning.closed) throw appError(409, 'this assignment has no result yet; stop it to supersede it');
  if (close(thread, session, as, caller.name)) await hub.save(thread);
  return { ok: true, ...metadata(session) };
}

module.exports = {
  CARD_KINDS, acceptResult, adopt, assignments, closeAll, closeRequest, is, launch, lookup, metadata,
  needsWork, reconcile, retireForArchive, start, stop, unsentNotice, unsettled,
};
