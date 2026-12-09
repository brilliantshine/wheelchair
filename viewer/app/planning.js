'use strict';

// Background planning assignments: a sub-lead started with `purpose: 'planning'`.
//
// Everything about one assignment lives on its session record under `planning`, which
// `publicSession` strips, and its result is never a card, so no public projection can carry
// the draft. The launch is reserved under the thread lock, then placed and provisioned outside
// it; the saved `unanswered_start` (name, token, attempt) is the only identity ever sent to the
// machine for that attempt. Once sent, only the machine's exact retirement releases the slot.
const crypto = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { planState } = require('../../machine/lib/plan-revision.js');
const execFileAsync = promisify(execFile);
const { appError } = require('./state.js');
const { currentLiveLead, resolveLeadRecipient } = require('./lead-recipient.js');
const { isMultiRepoThread, primaryRepo } = require('./multi-repo.js');
const { PRIVATE_PLANNING_RESULT } = require('../../connectors/hub-common.js');
const { REPORT_MAX, NOTICE_TAG } = require('./planning-contract.js');

const STATUSES = new Set(['planning', 'ready-for-review']);
const CLOSINGS = new Set(['adopted', 'set-aside']);
const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
// Input from the user, which a replacement lead takes over from its predecessor.
const FROM_USER = new Set(['user', 'card']);
// Entries a replacement lead must have dealt with before it is asked to adopt a draft.
const inherited = (entry) => entry.inherited === true || entry.restart_context === true || ['context', 'initialize'].includes(entry.source);

const is = (session) => session?.purpose === 'planning' && Boolean(session.planning);
const unsettled = (session) => is(session) && ['reserved', 'sent'].includes(session.planning.launch);
// The machine may hold something of this attempt.
const dispatched = (session) => ['sent', 'launched'].includes(session.planning.launch);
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

async function discoverRemoteSlug(hub, thread) {
  if (thread.target_pr || !primaryRepo(thread).worktree) return null;
  let found;
  try { found = await require('./remote-plan.js').call(hub, thread, 'discover'); }
  catch (error) {
    if (error.status) return null;
    throw appError(503, 'the machine did not answer; run the same command again');
  }
  return require('./documents.js').validSlug(found?.slug) ? found.slug : null;
}

const unreadable = () => appError(503, 'the plan could not be read right now; try again');
// The machine answered but does not report plan revisions: retryable once it is updated, never a launch.
const outdated = () => appError(503, 'this machine service does not report committed plan revisions; update the machine service, then try again');

// The committed primary plan, with its status and revision read from one fixed commit: the
// primary checkout's HEAD locally, the machine's pinned head on a remote one. A read that fails
// to reach the plan throws 503, so a caller keeps its reservation and retries; a plan that is
// readable but absent answers `status: null`. `since` and `card` ask whether the plan is still at
// the revision an approval was bound to (`accepted`).
async function readPlan(hub, thread, { since, card } = {}) {
  const views = require('./views.js');
  const remotePlan = require('./remote-plan.js');
  const remote = await remotePlan.isRemote(hub, thread);
  if (!thread.slug) thread.slug = remote ? await discoverRemoteSlug(hub, thread) : await views.discoverSlug(thread, hub);
  if (!thread.slug) return { status: null, revision: null };
  const pinned = (answer) => (typeof answer?.plan_head === 'string'
    ? { status: answer.status ?? null, revision: answer.revision ?? null, accepted: answer.accepted === true } : null);
  if (remote && isMultiRepoThread(thread)) {
    // The machine's handoff status validates its worktree against the workspace root, which a
    // multi-repo primary checkout is not: read the committed primary plan instead.
    const listed = await remotePlan.call(hub, thread, 'list', { slug: thread.slug, revision: true, ...(since ? { since } : {}), ...(card ? { card } : {}) }).catch(() => null);
    if (!listed) throw unreadable();
    const answer = pinned({ plan_head: listed.plan_head, status: listed.status, revision: listed.plan_revision, accepted: listed.plan_accepted });
    if (!answer) throw outdated();
    return answer;
  }
  if (remote) {
    const snapshot = await hub.client.handoff(thread.machine, {
      action: 'status', thread_id: thread.id, project: primaryRepo(thread).path,
      worktree: primaryRepo(thread).worktree, slug: thread.slug, plan_revision: true,
      ...(since ? { plan_since: since } : {}), ...(card ? { plan_card: card } : {}),
    }).catch(() => null);
    if (!snapshot || snapshot.result === 'failed') throw unreadable();
    const answer = pinned({ plan_head: snapshot.plan_head, status: snapshot.plan_status, revision: snapshot.plan_revision, accepted: snapshot.plan_accepted });
    if (!answer) throw outdated();
    return answer;
  }
  const worktree = primaryRepo(thread).worktree;
  if (!worktree) return { status: null, revision: null };
  const git = async (...args) => (await execFileAsync('git', ['-C', worktree, ...args], { maxBuffer: 4 * 1024 * 1024 })).stdout;
  const state = await planState(git, 'HEAD', thread.slug, { since, card }).catch(() => null);
  return state ? { status: state.status, revision: state.revision, accepted: state.accepted === true } : { status: null, revision: null };
}

const planStatus = async (hub, thread) => (await readPlan(hub, thread)).status;

// A builder that actually reached a machine under the press, as opposed to a reservation that was
// stopped before it acquired a checkout. Older launched sessions may only record their worktree.
const began = (thread, since) => thread.sessions.some((session) => session.role === 'sub-lead' && !is(session)
  && (session.launch_confirmed || session.worktree) && session.status !== 'failed' && Date.parse(session.created_at) >= since);

function approvalHolds(thread, status) {
  const approval = (thread.cards || []).findLast((card) => card.kind === 'approval' && !card.replaced && !card.retracted_at);
  if (!approval) return false;
  if (!approval.answered) return true;
  if (approval.answered_action !== 'start-building' || require('./cards.js').currentDone(thread)) return false;
  // Pressed Start building, and nothing has sent the plan back to planning since. A plan reopened
  // for review has left the approved plan behind, so its answered approval no longer holds the slot
  // unless the build had already started under that press.
  if (status === 'ready-for-review') return began(thread, Date.parse(approval._build_approved_at || approval.answered_at));
  return status !== 'planning';
}

const delegated = (thread) => list(thread).length > 0;

// An approval card on a delegated thread is bound to the committed plan revision the user is shown.
// Called under the thread lock as the card is posted.
async function captureRevision(hub, thread) {
  if (!delegated(thread)) return null;
  const { revision, status } = await readPlan(hub, thread);
  if (!revision) throw appError(409, 'the plan has no committed revision to approve; commit PLAN.md before asking for approval');
  if (status !== 'approved') throw appError(409, `the committed plan reads ${status}, not approved; commit it as approved before asking for approval`);
  return revision;
}

// A press on a delegated thread's approval is accepted only for the revision the card was posted on.
async function bindPress(hub, thread, card) {
  if (!delegated(thread)) return null;
  const latest = (thread.cards || []).findLast((item) => item.kind === 'approval' && !item.replaced && !item.retracted_at);
  if (latest?.id !== card.id || card.answered) throw appError(409, 'this is not the current approval card; press Start building on the newest one');
  if (!card._plan_revision) throw appError(409, 'this approval card was not bound to a plan revision; ask the lead for a new approval card');
  // Status and revision come from one read of one commit: the plan the user was shown must still read approved.
  const { revision, status } = await readPlan(hub, thread);
  if (revision !== card._plan_revision || status !== 'approved') throw appError(409, 'the plan changed after this approval card was posted, so this press does not accept it; wait for the lead to post a new approval');
  return revision;
}

// Once a thread has delegated planning, a build needs the user's press on the plan as it now
// stands: the latest approval, pressed Start building after the last assignment was reserved, on
// the committed plan revision that press was bound to, and a plan that still reads approved. A
// correction handled after the press resets that status or moves the revision. Replacing a
// builder that already started under the same press may find the status its build wrote.
async function assertBuild(hub, thread, { waiting } = {}) {
  const drafts = list(thread);
  if (!drafts.length) return;
  const approval = (thread.cards || []).findLast((card) => card.kind === 'approval' && !card.replaced && !card.retracted_at);
  const approvedAt = approval?._build_approved_at || approval?.answered_at;
  const pressed = Date.parse(approvedAt);
  if (approval?.answered_action !== 'start-building' || !drafts.every((session) => Date.parse(session.created_at) <= pressed)) {
    throw appError(409, 'this thread delegated planning, so a build needs an approval card on which the user pressed Start building');
  }
  const press = { card: approval.id, at: approvedAt };
  const reservedPress = waiting?.pending_start?.build_press;
  if (waiting && (reservedPress?.card !== press.card || reservedPress?.at !== press.at)) {
    throw appError(409, 'the Start building press this build waited under has been superseded, so the waiting build does not start');
  }
  const bound = approval._plan_revision_pressed;
  if (!bound) throw appError(409, 'this approval was not bound to a plan revision, so the earlier Start building press does not start a build; ask for a new approval card');
  const { status, accepted } = await readPlan(hub, thread, { since: bound, card: approval.id });
  // A stopped reservation never acquired a checkout, so it is no evidence that a build was under way.
  if (['implementing', 'verifying'].includes(status) && began(thread, pressed)) return press;
  if (status === 'approved' && accepted) return press;
  if (status === 'approved') throw appError(409, 'the plan changed after the approval the user pressed Start building on, so the earlier press does not start a build');
  throw appError(409, `the plan is no longer approved (${status || 'its status could not be read'}), so the earlier Start building press does not start a build`);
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
  // The snapshot must pin the requested commit and name exactly this thread's repositories.
  const members = answer?.input_members ?? {};
  const aliases = isMultiRepoThread(thread) ? thread.multi_repo.repos.map((repo) => repo.alias) : [];
  if (answer?.input_commit !== inputCommit || typeof members !== 'object' || Array.isArray(members)
    || Object.keys(members).length !== aliases.length
    || !aliases.every((alias) => Object.hasOwn(members, alias) && SHA.test(members[alias]))
    || (aliases.length && members[thread.multi_repo.primary] !== inputCommit)) {
    throw appError(409, 'This machine returned an invalid planning snapshot');
  }
  return { input_commit: inputCommit, ...(aliases.length ? { input_members: members } : {}) };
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

// Releases the slot. For a dispatched attempt, call this only after its exact retirement.
function settle(thread, session, status = 'stopped') {
  const sessions = require('./sessions.js');
  const at = session.ended_at || now();
  sessions.endTurn(session, at);
  Object.assign(session, { live: false, status, ended_at: at, compacting: false });
  if (unsettled(session)) session.planning.launch = 'cancelled';
  for (const field of ['unanswered_start', 'pending_start', 'error', 'waiting_until', 'waiting_reason', 'waiting_provider', 'compacting_since', 'managed_turn_generation', 'managed_turn_guard']) delete session[field];
  if (session.internal_agents?.length) require('./internal-agents.js').markRecovered(session, at);
  sessions.refreshProjectTools(thread);
  require('./quiet.js').reset(thread, session, true);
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

// Cancels or stops one attempt on its machine, even one the machine has not received. Only the
// explicit retirement counts: a pending answer, a refusal or silence leaves the slot held.
async function requestRetirement(hub, machine, threadId, name, attemptId) {
  const query = new URLSearchParams({ thread_id: threadId, attempt_id: attemptId });
  try {
    const answer = await hub.call(machine, `/v1/sessions/${encodeURIComponent(name)}?${query}`, 'DELETE', undefined, 10_000);
    return answer?.ok === true && answer.state === 'retired';
  } catch { return false; }
}

// Slow: provider placement and the machine's preflight. Runs without the thread lock, on a copy.
async function place(hub, thread, input) {
  const placement = await require('./sessions.js').preparePlacement(hub, thread, 'sub-lead', input, { saveOnError: false });
  if (placement.wait) return placement;
  const status = await hub.call(thread.machine, '/v1/status', 'GET').catch(() => null);
  if (status && await require('./ready.js').outOfDate(hub, status)) throw appError(409, 'machine service out of date');
  return placement;
}

// The caller holds the thread lock. Returns the start body, saved before it is sent.
async function applyPlacement(hub, thread, session, placement) {
  if (placement.wait) {
    const { wait } = placement.selection;
    Object.assign(session, { status: 'waiting', waiting_until: wait.until, waiting_reason: wait.reason, waiting_provider: wait.provider });
    await hub.save(thread);
    return null;
  }
  const sessions = require('./sessions.js');
  const input = session.pending_start || {};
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

// Runs one step under the thread lock on a fresh copy of the assignment.
function locked(hub, threadId, name, step) {
  return hub.withThread(threadId, async () => {
    if (hub.closed) return null;
    const thread = await hub.thread(threadId);
    const session = thread.sessions.find((item) => item.name === name);
    return session ? step(thread, session) : null;
  });
}

// Places and provisions one reserved attempt. The thread lock is held only to read and apply.
async function launch(hub, threadId, name) {
  const launches = hub.planningLaunches;
  const slot = `${threadId}\0${name}`;
  if (launches.has(slot) || hub.closed) return;
  launches.add(slot);
  const delivery = [];
  let retiring = false;
  // True when nothing is left to send: cancelled before dispatch, or handed to retirement.
  const cancelled = async (thread, session) => {
    if (!cancelWanted(hub, thread, session)) return false;
    if (dispatched(session)) { session.planning.stop_requested = true; retiring = true; }
    else settle(thread, session);
    await hub.save(thread);
    return true;
  };
  const failed = async (thread, session, reason) => {
    const recipient = fail(hub, thread, session, reason);
    await hub.save(thread);
    if (recipient) delivery.push(recipient);
  };
  try {
    const step = await locked(hub, threadId, name, async (thread, session) => {
      if (!session.live || !unsettled(session) || await cancelled(thread, session)) return null;
      if (session.unanswered_start) return { body: session.unanswered_start.body };
      return { thread: structuredClone(thread), input: { ...session.pending_start }, token: session.token };
    });
    let body = step?.body;
    if (step && !body) {
      let placement, failure;
      try { placement = await place(hub, step.thread, step.input); }
      catch (error) { failure = error; }
      // Applied only while this reservation is still the one that was prepared.
      body = await locked(hub, threadId, name, async (thread, session) => {
        if (!session.live || !unsettled(session) || session.unanswered_start || session.token !== step.token) return null;
        if (await cancelled(thread, session)) return null;
        if (!failure) {
          try { return await applyPlacement(hub, thread, session, placement); }
          catch (error) { failure = error; }
        }
        await failed(thread, session, failure.message);
        return null;
      });
    }
    if (body) {
      const machine = (await hub.thread(threadId)).machine;
      let started, failure;
      try { started = await require('./sessions.js').startOnMachine(hub, machine, body); }
      catch (error) { failure = error; }
      await locked(hub, threadId, name, async (thread, session) => {
        if (session.unanswered_start?.body.token !== body.token) return;
        if (!failure) {
          confirmLaunch(thread, session, started);
          if (await cancelled(thread, session)) return;
          delivery.push(session.name);
        } else {
          if (await cancelled(thread, session)) return;
          if (failure.status) return failed(thread, session, failure.body?.error || failure.message);
          session.error = failure.message;
        }
        await hub.save(thread);
      });
    }
  } finally { launches.delete(slot); }
  if (retiring) await retire(hub, threadId, name);
  for (const target of delivery) {
    await locked(hub, threadId, target, (thread, session) => require('./sessions.js').deliver(hub, thread, session));
  }
}

// Repeats the retirement of an attempt that is stopping. The machine is asked without the lock.
async function retire(hub, threadId, name) {
  const slot = `retire\0${threadId}\0${name}`;
  if (hub.planningLaunches.has(slot) || hub.closed) return;
  hub.planningLaunches.add(slot);
  const stopping = (session) => session.live && dispatched(session) && session.planning.stop_requested;
  try {
    const target = await locked(hub, threadId, name, (thread, session) => (stopping(session) ? { machine: thread.machine, attempt: session.attempt_id } : null));
    if (!target || !await requestRetirement(hub, target.machine, threadId, name, target.attempt)) return;
    await locked(hub, threadId, name, async (thread, session) => {
      if (!stopping(session) || session.attempt_id !== target.attempt) return;
      const { exited } = session.planning;
      settle(thread, session, exited ? 'ended' : 'stopped');
      if (exited) {
        if (exited.end_reason) session.end_reason = exited.end_reason;
        await require('./sessions.js').notifyEnded(hub, thread, session);
      }
      await hub.save(thread);
    });
  } finally { hub.planningLaunches.delete(slot); }
}

// The dead sweep found no pane. The checkout may remain, so the attempt is retired like any
// other, and each sweep repeats a pending one. The caller holds the thread lock and saves.
function exited(hub, thread, session, endReason) {
  schedule(hub, thread, session, retire);
  if (session.planning.stop_requested) return false;
  session.planning.stop_requested = true;
  session.planning.exited = endReason ? { end_reason: endReason } : {};
  return true;
}

// Called by the stop lifecycle, under the thread lock. A saved result stays readable.
async function stop(hub, thread, session) {
  if (!session.live) return { ok: true };
  if (!session.planning.result) close(thread, session, 'cancelled');
  session.planning.stop_requested = true;
  if (dispatched(session)) {
    // Saved first, so a retirement the machine cannot confirm yet is retried.
    await hub.save(thread);
    if (!await requestRetirement(hub, thread.machine, thread.id, session.name, session.attempt_id)) return { pending: true };
  }
  settle(thread, session);
  await hub.save(thread);
  return { ok: true };
}

// Archive must not leave a drafting checkout behind.
async function retireForArchive(hub, thread) {
  let settled = true;
  for (const session of list(thread).filter((item) => item.live)) {
    if ((await stop(hub, thread, session)).pending) settled = false;
  }
  return settled;
}

// --- Results ---------------------------------------------------------------------------

// The caller is inside the card transaction.
function acceptResult(hub, thread, session, card, deliveryId) {
  const p = session.planning;
  const id = deliveryId || crypto.randomUUID();
  const body = { outcome: card.outcome, summary: card.summary, ...(card.report !== undefined ? { report: card.report } : {}) };
  if (card.task !== 'planning') throw appError(422, 'a planning assignment reports task planning');
  // One result per assignment: a replay is acknowledged, anything else is refused.
  if (p.result && ['outcome', 'summary', 'report'].every((field) => p.result[field] === body[field])) return { replay: { ok: true, duplicate: true, id: p.result.id } };
  if (p.result) throw appError(422, 'this planning assignment already returned its result; the saved one is kept');
  if (card.commit !== undefined || card.commits !== undefined || card.manifest !== undefined) throw appError(422, 'a planning result carries no commit or manifest');
  if (card.outcome === 'done' && !card.report?.trim()) throw appError(422, 'a planning result needs its report');
  if (Buffer.byteLength(card.report || '', 'utf8') > REPORT_MAX) throw appError(422, `a planning report is at most ${REPORT_MAX} bytes`);
  if (p.closed) throw appError(422, `this planning assignment is already ${p.closed.as}; the result was not saved`);
  p.result = { id, ...body, at: now() };
  session.finished = true;
  session.owes_reply = false;
  delete session.awaiting_answer;
  require('./quiet.js').reset(thread, session);
  const recipient = resolveLeadRecipient(thread, session.started_by);
  const lead = currentLiveLead(thread);
  // A replacement lead still working through what it inherited hears of this afterwards.
  if (lead && lead.name === recipient && !inheritanceSettled(thread, lead)) return { card: { ok: true, id, kind: 'result' }, targetName: null };
  const targetName = notice(thread, recipient, session.name,
    `planning result ${id} (${card.outcome}). Read it with \`${command(hub, `planning-result ${id}`)}\` and check the current idea and decisions before using it.`,
    { kind: 'result', session: session.name, result: id });
  if (lead && lead.name === targetName) p.noticed = lead.name;
  return { card: { ok: true, id, kind: 'result' }, targetName };
}

// Marks a replacement lead, and the user's input it takes over. Its restart context counts too.
function inherit(lead, entries) {
  lead.inheriting = true;
  for (const entry of entries) if (FROM_USER.has(entry.source)) entry.inherited = true;
}

// Ends the inheritance at the first boundary after its last input: that input has left the queue,
// its turn has completed and every receipt has settled. Anything sent later is ordinary.
function inheritanceSettled(thread, lead) {
  if (!lead.inheriting) return true;
  const leadInput = require('./lead-input.js');
  // A predecessor's input whose receipt settled as unsent still has to move here.
  const unmoved = () => thread.sessions.some((item) => item.role === 'lead' && !item.live && item.name !== lead.name
    && !leadInput.hasInheritedPermissionHold(thread, item) && (item.queue || []).some((entry) => FROM_USER.has(entry.source)));
  const settled = lead.live && lead.ready && lead.turn_ended === true && !lead.restart_hold
    && !require('./succession.js').gateClosed(lead)
    && !(lead.queue || []).some(inherited)
    && !unmoved()
    && !leadInput.hasUnresolvedOtherLead(thread, lead.name)
    && !leadInput.hasUnresolvedSessionReceipt(thread, lead)
    && !leadInput.hasUnsettledCompletionHold(thread, lead)
    && !Number.isInteger(lead.awaiting_turn_end_seq)
    && !Number.isInteger(lead.awaiting_restart_context_start_seq);
  if (settled) delete lead.inheriting;
  return Boolean(settled);
}

// A saved draft this lead has not been told about.
function awaiting(thread, lead) {
  return list(thread).filter((session) => session.planning.result && !session.planning.closed && session.planning.noticed !== lead.name);
}

// The caller holds the thread lock and saves. Ends a settled inheritance, then queues one
// adoption notice per draft and lead. True when either changed the thread.
function adopt(hub, thread) {
  const lead = currentLiveLead(thread);
  if (!lead || thread.archived) return false;
  const ending = Boolean(lead.inheriting);
  if (!inheritanceSettled(thread, lead)) return false;
  if (lead.restart_hold || require('./succession.js').gateClosed(lead)) return ending;
  const waiting = awaiting(thread, lead);
  for (const session of waiting) {
    const { id } = session.planning.result;
    session.planning.noticed = lead.name;
    if (lead.queue?.some((entry) => entry.planning?.result === id)) continue;
    notice(thread, lead.name, 'app',
      `planning result ${id} from ${session.name} is still waiting for you. Read it with \`${command(hub, `planning-result ${id}`)}\`, check it against the latest decisions, then close it with \`session planning-close ${id} --as adopted|set-aside\`.`,
      { kind: 'adopt', session: session.name, result: id });
  }
  return ending || waiting.length > 0;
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
    if (session.planning.stop_requested) schedule(hub, thread, session, retire);
    else if (unsettled(session) && session.status !== 'waiting' && !hub.planningLaunches.has(key(thread, session))) schedule(hub, thread, session);
  }
}

function find(thread, id) {
  const session = list(thread).find((item) => item.planning.result?.id === id) || list(thread).find((item) => item.name === id);
  if (!session) throw appError(404, 'no planning assignment or result by that id in this thread');
  return session;
}

function requireCurrentLead(thread, caller, action) {
  if (caller.role !== 'lead' || currentLiveLead(thread)?.name !== caller.name) throw appError(403, `only the current lead may ${action}`);
}

function lookup(thread, caller, id) {
  requireCurrentLead(thread, caller, 'read a planning result');
  const session = find(thread, id);
  const { result, closed, plan_slug } = session.planning;
  return { [PRIVATE_PLANNING_RESULT]: true, ...(result || {}), ...metadata(session), plan_slug, current: Boolean(result && !closed) };
}

async function closeRequest(hub, thread, caller, id, as) {
  requireCurrentLead(thread, caller, 'close a planning result');
  if (!CLOSINGS.has(as)) throw appError(400, '--as must be adopted or set-aside');
  const session = find(thread, id);
  if (!session.planning.result && !session.planning.closed) throw appError(409, 'this assignment has no result yet; use planning-supersede to invalidate it');
  if (close(thread, session, as, caller.name)) await hub.save(thread);
  return { ok: true, ...metadata(session) };
}

// A correction: the draft, saved or still being written, may no longer update the plan.
async function supersede(hub, thread, caller, id) {
  requireCurrentLead(thread, caller, 'supersede a planning assignment');
  const session = find(thread, id);
  if (session.planning.closed?.as !== 'superseded') {
    session.planning.closed = { as: 'superseded', at: now(), by: caller.name };
    dropNotices(thread, session);
    await hub.save(thread);
  }
  const { pending } = await stop(hub, thread, session);
  return { ok: true, ...(pending ? { pending: true } : {}), ...metadata(session) };
}

module.exports = {
  acceptResult, adopt, assertBuild, bindPress, captureRevision, assignments, closeAll, closeRequest, exited, inherit, is, launch,
  lookup, metadata, needsWork, reconcile, retireForArchive, start, stop, supersede, unsentNotice, unsettled,
};
