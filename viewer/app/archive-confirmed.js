'use strict';

// Confirmed Archive (plan archive-queued-messages): the second tap commits `archived` and a
// private operation record in one write, and a scheduled advance then stops the thread's agents
// and preserves its work on the machine until the machine's receipt says it is complete.
//
// Private thread fields (never projected): `_archive_operation` (this operation, `rev` is
// monotonic), `_archived_queue` (queued input moved out of every delivery queue; read-only),
// `_archive_incarnation` (set by a reopen to retire the old fence; absent for ordinary threads).
// state.js keeps these through stale whole-record saves (`protectArchive`).
const crypto = require('node:crypto');
const { appError } = require('./state.js');

const PROTOCOL = 1;
const MAX_LIST = 20;
const MAX_TEXT = 300;
const BACKOFF_MS = [2_000, 5_000, 15_000, 60_000, 5 * 60_000];
const SETTLE_WAIT_MS = 35_000;

const nowMs = (hub) => (typeof hub?.now === 'function' ? hub.now() : Date.now());
const iso = (hub) => new Date(nowMs(hub)).toISOString();

// The opaque incarnation of an ordinary thread is stable for its whole active life: a hash of
// identity that never changes. A reopen stores a fresh one.
function incarnationOf(thread) {
  if (typeof thread?._archive_incarnation === 'string' && thread._archive_incarnation) return thread._archive_incarnation;
  return crypto.createHash('sha256').update(`${thread.id}\0${thread.created_at || ''}`).digest('base64url').slice(0, 22);
}

// Short, mutually serialized admission and dispatch reservations. Callers never await machine I/O
// inside `fn`; a machine call belongs outside it.
function withAdmission(hub, id, fn) {
  const chains = hub.archiveAdmissions ||= new Map();
  const previous = chains.get(id) || Promise.resolve();
  const work = previous.catch(() => {}).then(fn);
  const retained = work.catch(() => {}).finally(() => { if (chains.get(id) === retained) chains.delete(id); });
  chains.set(id, retained);
  return work;
}

const operationOf = (thread) => thread?._archive_operation || null;
// True while a confirmed Archive owns the thread, complete or not.
const closed = (thread) => Boolean(thread?._archive_operation);
const unfinished = (thread) => Boolean(thread?._archive_operation && !thread._archive_operation.complete);

function clip(list) {
  return (Array.isArray(list) ? list : []).slice(0, MAX_LIST).map((item) => ({
    code: String(item?.code || 'unknown').slice(0, 64),
    message: String(item?.message || '').replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, MAX_TEXT),
    ...(typeof item?.location === 'string' && item.location ? { location: item.location.slice(0, 500) } : {}),
  }));
}

// ---- Public projection -------------------------------------------------------------------

function fileRefs(text) {
  const files = [];
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const kept = lines.filter((line) => {
    const match = /^\[attached:\s+(.+)\]$/.exec(line);
    if (!match) return true;
    files.push(match[1].trim());
    return false;
  });
  return { text: kept.join('\n').trim(), files };
}

function publicQueue(thread) {
  return (thread._archived_queue || []).map((entry) => {
    const { text, files } = fileRefs(entry.text);
    return { text, at: entry.at, state: entry.state === 'uncertain' ? 'uncertain' : 'unsent', files };
  });
}

function publicStatus(thread) {
  const op = operationOf(thread);
  if (!op) return null;
  const pending = op.complete ? [] : clip(op.pending);
  const attention = op.complete ? [] : clip(op.attention);
  return {
    phase: op.complete ? 'complete' : attention.length ? 'attention' : 'pending',
    revision: op.rev,
    last_confirmed: op.last_confirmed || null,
    pending,
    attention,
  };
}

// Strings shown before the second tap, derived only from hub state. Unknown detail falls back to
// a generic shutdown note.
function warnings(thread, { machineOnline } = {}) {
  if (!thread || thread.archived) return [];
  const out = [];
  const queued = queuedUserEntries(thread).length;
  if (queued) out.push(`${queued} queued message${queued === 1 ? '' : 's'} will stop sending and stay in the archived thread.`);
  const leadInput = require('./lead-input.js');
  if (leadInput.archiveBlockReason(thread)) out.push('A message or turn is still settling; it will be kept as unsent or uncertain.');
  const live = (thread.sessions || []).filter((s) => s.live);
  if (live.length) out.push(`${live.length} running agent${live.length === 1 ? '' : 's'} will be stopped.`);
  if (live.some((s) => s.status === 'starting')) out.push('An agent that is still starting will be stopped.');
  if ((thread.asides || []).some((a) => a.status === 'open' || a.turn)) out.push('A running side conversation will be stopped.');
  if ((thread.cards || []).some((c) => c.kind === 'post_verify' && c.state === 'running' && !c.answered && !c.retracted_at)) out.push('Post-verification in progress will be cancelled.');
  const commands = (thread.cards || []).filter((c) => c.kind === 'command' && !c.replaced && ['running', 'starting', 'waiting'].includes(c.state));
  if (commands.length) out.push('A command is running or waiting; it will be cancelled.');
  if (require('./private-secrets.js').hasUnresolvedRequest(thread)) out.push('A private secret request is open; it will be cancelled.');
  if ((thread.cards || []).some((c) => c.kind === 'sudo' && !c.answered && !c.retracted_at)) out.push('A sudo request is open; it will be closed and its Run link hidden.');
  if (machineOnline === false) out.push('The machine is offline or not answering; cleanup will wait until it is reachable.');
  if (thread.worktree || (thread.sessions || []).some((s) => s.worktree)) out.push('Work in the thread\'s checkout is preserved; anything that cannot be removed safely is kept and shown.');
  if (thread.handed_off || thread.handoff_op || Object.values(thread._handoff_exports || {}).some((e) => e && !e.resolved)) out.push('A handoff has not finished; this thread keeps its checkout until ownership is settled.');
  if (thread.package) {
    const open = (thread.package.items || []).filter((i) => i.thread && !i.merged_url && !i.archived);
    if (open.length) out.push(`${open.length} package part${open.length === 1 ? ' is' : 's are'} still open; they keep running.`);
  }
  if (!out.length && live.length === 0 && thread.sessions?.length) out.push('Agents will be shut down and work preserved.');
  return out.slice(0, MAX_LIST);
}

function publicArchive(thread, ctx = {}) {
  return {
    archive_incarnation: incarnationOf(thread),
    archive_warnings: warnings(thread, ctx),
    archive_status: publicStatus(thread),
    archived_queue: publicQueue(thread),
  };
}

// ---- Admission ---------------------------------------------------------------------------

function deliverable(entry) {
  if (!entry || typeof entry !== 'object' || typeof entry.text !== 'string') return false;
  const ft = require('./follow-through-publication.js');
  return !ft.internalEntry(entry) && !['app', 'consultation', 'initialize', 'context'].includes(entry.source) && entry.restart_context !== true && !entry.quiet;
}

function allQueues(thread) {
  const lists = [];
  for (const session of thread.sessions || []) if (Array.isArray(session.queue)) lists.push({ list: session.queue, session });
  for (const [name, queue] of Object.entries(thread.queues || {})) {
    if (Array.isArray(queue)) lists.push({ list: queue, session: (thread.sessions || []).find((s) => s.name === name) || { name } });
  }
  return lists;
}

function queuedUserEntries(thread) {
  const seen = new Set();
  const out = [];
  for (const { list } of allQueues(thread)) for (const entry of list) {
    if (!deliverable(entry) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
  }
  return out;
}

// Moves queued input into private history and empties every delivery queue. Called inside the
// commit; never feeds anything back.
function moveQueues(thread) {
  const history = thread._archived_queue ||= [];
  const known = new Set(history.map((entry) => entry.id));
  for (const { list, session } of allQueues(thread)) {
    for (const entry of list) {
      if (!deliverable(entry) || known.has(entry.id)) continue;
      known.add(entry.id);
      const receipted = Boolean(entry.submit_id && (!entry._lead_input || entry._lead_input.state !== 'queued'));
      history.push({
        id: entry.id,
        text: entry.text,
        at: entry.at,
        state: receipted ? 'uncertain' : 'unsent',
        session: session?.name || null,
        ...(entry.submit_id ? { submit_id: entry.submit_id } : {}),
        ...(entry._lead_input ? { receipt: { state: entry._lead_input.state, protocol: entry._lead_input.protocol || null } } : {}),
      });
    }
    list.length = 0;
  }
  for (const name of Object.keys(thread.queues || {})) thread.queues[name] = [];
  for (const session of thread.sessions || []) if (session.queue) session.queue = [];
}

function newOperation(hub, thread, confirmationId) {
  const leads = new Set((thread.sessions || []).filter((s) => ['lead', 'sub-lead'].includes(s.role)).map((s) => s.name));
  const keep = [...new Set((thread.cards || []).filter((c) => ['file', 'image'].includes(c.kind) && !c.retracted_at && leads.has(c.session) && typeof c.file === 'string').map((c) => c.file))];
  const asideTurns = [...new Set([
    ...(thread.pending_cancels || []),
    ...(thread.asides || []).map((a) => a.turn?.id).filter((id) => typeof id === 'string' && id),
  ])];
  return {
    operation_id: crypto.randomUUID(),
    incarnation: incarnationOf(thread),
    confirmation_ids: [confirmationId],
    committed_at: iso(hub),
    rev: 1,
    keep,
    aside_turn_ids: asideTurns,
    attempts: 0,
    next_at: 0,
    complete: false,
    stopped: false,
    legacy_drained: false,
    released: false,
    receipt_rev: 0,
    stopped_sessions: [],
    kept_files: [],
    worktrees: [],
    cancel_attempts: [],
    pending: [{ code: 'waiting', message: 'Waiting to stop agents and preserve work.' }],
    attention: [],
    last_confirmed: null,
    ...(thread._archive_input_hold ? { superseded_hold: { id: thread._archive_input_hold.id, at: thread._archive_input_hold.at } } : {}),
  };
}

function checkBody(body) {
  const id = body?.confirmation_id;
  const incarnation = body?.incarnation;
  if (typeof id !== 'string' || !/^[A-Za-z0-9._:-]{8,128}$/.test(id)) throw appError(400, 'confirmation_id must be a stable id of 8 to 128 characters');
  if (typeof incarnation !== 'string' || !incarnation || incarnation.length > 128) throw appError(400, 'incarnation is required');
  return { confirmationId: id, incarnation };
}

// The browser's second tap. Returns {status, body}; 202 while cleanup is outstanding, 200 when done.
async function confirm(hub, id, body) {
  const { confirmationId, incarnation } = checkBody(body);
  return withAdmission(hub, id, async () => {
    let replay = false;
    let result = null;
    await hub.updateThread(id, (thread) => {
      const { special } = require('./assistant.js');
      if (special(thread)) throw appError(409, thread.project_lead ? "a project lead can't be archived" : "the assistant can't be archived");
      if (incarnation !== incarnationOf(thread)) throw appError(409, 'This thread was reopened; reload and confirm again.');
      const existing = operationOf(thread);
      if (existing) {
        replay = true;
        if (!existing.confirmation_ids.includes(confirmationId) && existing.confirmation_ids.length < 20) existing.confirmation_ids.push(confirmationId);
        result = { operation_id: existing.operation_id, archived_at: thread.archived_at, incarnation: existing.incarnation, status: publicStatus(thread) };
        return;
      }
      if (thread.archived) throw appError(409, 'this thread is already archived');
      const op = newOperation(hub, thread, confirmationId);
      moveQueues(thread);
      thread.archived = true;
      thread.archived_at = op.committed_at;
      delete thread.archived_by;
      thread._archive_operation = op;
      delete thread._archive_input_hold;
      if (thread.package && !thread.package.finished_at) thread.package.stopped_at ||= op.committed_at;
      const cards = require('./cards.js');
      for (const card of thread.cards || []) {
        if (card.kind === 'merged' && !card.answered) cards.resolveCard(card, 'user', 'Archived');
        if (card.kind === 'post_verify' && card.state === 'running' && !card.answered && !card.retracted_at) cards.retractCard(card, 'app', 'Thread archived');
      }
      const pending = (thread.pending_cancels ||= []);
      for (const aside of thread.asides || []) {
        if (aside.status === 'open') require('./asides.js').close(aside);
        if (aside.turn?.id && !pending.includes(aside.turn.id)) pending.push(aside.turn.id);
        aside.turn = null;
      }
      result = { operation_id: op.operation_id, archived_at: op.committed_at, incarnation: op.incarnation, status: publicStatus(thread) };
    });
    if (!replay) schedule(hub, id);
    return { status: result.status.phase === 'complete' ? 200 : 202, body: result };
  });
}

// ---- Stale save protection (state.js) ------------------------------------------------------

// Called under the thread's file queue with the persisted `previous` and the record about to be
// written. A stale whole-record save can never undo the committed Archive, restore queued input or
// revive a stopped session; a newer `rev` on the operation is an explicit settlement and wins.
function protectArchive(previous, thread) {
  const prev = previous?._archive_operation;
  if (!prev || !thread) return;
  if (typeof thread._archive_incarnation === 'string' && thread._archive_incarnation && thread._archive_incarnation !== prev.incarnation) return; // explicit reopen
  const cur = thread._archive_operation;
  if (!cur || cur.operation_id !== prev.operation_id || !(cur.rev >= prev.rev)) {
    thread._archive_operation = structuredClone(prev);
    thread._archived_queue = structuredClone(previous._archived_queue || []);
  } else if (!Array.isArray(thread._archived_queue) || thread._archived_queue.length < (previous._archived_queue || []).length) {
    thread._archived_queue = structuredClone(previous._archived_queue || []);
  }
  thread.archived = true;
  thread.archived_at = previous.archived_at || thread.archived_at;
  // Anything still queued came from a copy read before the commit (or was queued in the race): keep
  // the user's text in the private history as unsent and never let it be delivered.
  moveQueues(thread);
  const ended = new Map((previous.sessions || []).filter((s) => s.live === false && s.ended_at).map((s) => [s.name, s]));
  for (const session of thread.sessions || []) {
    const before = ended.get(session.name);
    if (before && session.live !== false && (thread._archive_operation.stopped_sessions || []).includes(session.name)) {
      session.live = false;
      session.ended_at ||= before.ended_at;
    }
  }
}

// A fresh-state fence for dispatch and callback boundaries: a caller holding a copy read before the
// Archive commit asks whether the persisted thread is now closed.
async function closedNow(hub, id) {
  try { return closed(await (hub.threadSnapshot ? hub.threadSnapshot(id) : hub.thread(id))); } catch { return false; }
}

// ---- Receipts ----------------------------------------------------------------------------

function strings(value) { return Array.isArray(value) && value.every((v) => typeof v === 'string'); }

function validReceipt(receipt, op, thread) {
  return Boolean(receipt && typeof receipt === 'object'
    && receipt.protocol === PROTOCOL
    && receipt.thread_id === thread.id
    && receipt.operation_id === op.operation_id
    && receipt.incarnation === op.incarnation
    && Number.isInteger(receipt.revision) && receipt.revision >= 0
    && typeof receipt.legacy_drained === 'boolean'
    && typeof receipt.stopped === 'boolean'
    && typeof receipt.complete === 'boolean'
    && Array.isArray(receipt.pending) && Array.isArray(receipt.attention)
    && strings(receipt.stopped_sessions) && strings(receipt.kept_files)
    && Array.isArray(receipt.worktrees)
    && (!receipt.complete || (receipt.stopped && receipt.legacy_drained)));
}

// ---- Scheduler and advance ---------------------------------------------------------------

function schedule(hub, id) {
  if (hub.closed || hub.archiveAutoSchedule === false) return;
  const promise = Promise.resolve().then(() => advance(hub, id, { force: true })).catch(() => {});
  hub.archiveAdvances ||= new Set();
  hub.archiveAdvances.add(promise);
  promise.finally(() => hub.archiveAdvances.delete(promise));
}

async function tick(hub) {
  if (hub.closed) return;
  const { snapshotsFor } = require('./thread-work.js');
  const threads = await snapshotsFor(hub, 'archive_operation');
  await Promise.allSettled(threads.map((thread) => advance(hub, thread.id)));
}

async function mutate(hub, id, operation) {
  let value;
  await hub.updateThread(id, (thread) => {
    const op = operationOf(thread);
    if (!op) return;
    value = operation(thread, op);
    op.rev += 1;
  });
  return value;
}

function setState(op, { pending, attention }) {
  if (pending) op.pending = clip(pending);
  if (attention) op.attention = clip(attention);
}

async function settleLegacy(hub, id) {
  const running = hub.legacyArchives?.get(id);
  if (!running) return;
  await Promise.race([running.catch(() => {}), new Promise((resolve) => { const t = setTimeout(resolve, SETTLE_WAIT_MS); t.unref?.(); })]);
}

async function advance(hub, id, { force = false } = {}) {
  const inflight = hub.archiveInflight ||= new Set();
  if (hub.closed || inflight.has(id)) return null;
  inflight.add(id);
  try {
    let thread = await hub.thread(id).catch(() => null);
    let op = operationOf(thread);
    if (!op || op.complete) return null;
    if (!force && nowMs(hub) < (op.next_at || 0)) return null;
    await settleLegacy(hub, id);
    return await run(hub, id);
  } finally { inflight.delete(id); }
}

function backoff(hub, op, retryable = true) {
  op.attempts = (op.attempts || 0) + 1;
  op.next_at = nowMs(hub) + BACKOFF_MS[Math.min(op.attempts - 1, BACKOFF_MS.length - 1)] * (retryable ? 1 : 2);
}

async function local(hub, id) {
  // Hub-side obligations that never need the machine's archive entry point. Each is retried by
  // the next advance; a failure is pending, never fatal.
  const pending = [];
  let thread = await hub.thread(id);
  try {
    if (!await require('./planning.js').retireForArchive(hub, thread)) pending.push({ code: 'planning', message: 'A planning assignment is still stopping.' });
  } catch { pending.push({ code: 'planning', message: 'A planning assignment could not be stopped yet.' }); }
  try {
    thread = await hub.thread(id);
    const attempts = [];
    const live = require('./live-restart.js').retireForArchive?.(thread);
    if (live) { attempts.push(...live.attempts); if (live.changed) await hub.save(thread); }
    attempts.push(...await require('./succession.js').cancelForArchive(hub, thread));
    if (attempts.length) await mutate(hub, id, (t, op) => {
      for (const a of attempts) if (!op.cancel_attempts.some((x) => x.name === a.name && x.restart_attempt === a.restart_attempt)) op.cancel_attempts.push(a);
    });
  } catch (error) { pending.push({ code: 'restart', message: error?.status === 409 ? 'A lead restart or succession is still settling.' : 'A lead restart could not be retired yet.' }); }
  try {
    thread = await hub.thread(id);
    const secrets = require('./private-secrets.js');
    const ids = Object.values(thread.private_secret_admissions || {}).filter((a) => secrets.ACTIVE_STATES.has(a.state)).map((a) => a.admission_id);
    if (ids.length) {
      await hub.updateThread(id, (t) => {
        for (const admId of ids) {
          const card = (t.cards || []).find((c) => c.kind === 'private_secret' && t.private_secret_admissions?.[admId]?.card_id === c.id);
          const adm = t.private_secret_admissions?.[admId];
          if (!adm || !secrets.ACTIVE_STATES.has(adm.state)) continue;
          adm.cancel_requested = true;
          if (adm.state !== 'pre_dispatch') adm.state = 'cancelling';
          delete adm.code;
          if (card && !card.retracted_at && !card.answered) require('./cards.js').retractCard(card, 'app', 'Thread archived');
        }
      });
      for (const admId of ids) await secrets.reconcileAdmission(hub, id, admId, { allowCreate: false }).catch(() => {});
      thread = await hub.thread(id);
      if (Object.values(thread.private_secret_admissions || {}).some((a) => secrets.ACTIVE_STATES.has(a.state) && a.state !== 'pre_dispatch')) {
        pending.push({ code: 'private_secret', message: 'A private secret request is still being cancelled.' });
      }
    }
  } catch { pending.push({ code: 'private_secret', message: 'A private secret request could not be cancelled yet.' }); }
  return pending;
}

function sudoRequests(thread) {
  const out = [];
  for (const [requestId, cardId] of Object.entries(thread.sudo_index || {})) {
    const card = (thread.cards || []).find((c) => c.id === cardId);
    out.push({ request_id: requestId, ...(cardId ? { card_id: cardId } : {}), ...(card?.session ? { session: card.session } : {}) });
  }
  return out.slice(0, 200);
}

function stepBody(thread, op, step) {
  return {
    thread_id: thread.id,
    operation_id: op.operation_id,
    incarnation: op.incarnation,
    step,
    keep: op.keep,
    ...(op.aside_turn_ids.length ? { aside_turn_ids: op.aside_turn_ids } : {}),
    ...(op.cancel_attempts.length ? { cancel_attempts: op.cancel_attempts } : {}),
    ...((thread.sudo_index && Object.keys(thread.sudo_index).length) ? { sudo_requests: sudoRequests(thread) } : {}),
  };
}

async function callStep(hub, thread, op, step) {
  const reply = await hub.call(thread.machine, '/v1/archive-confirmed', 'POST', stepBody(thread, op, step), 30_000);
  return reply;
}

async function applyReceipt(hub, id, opId, receipt, step) {
  return mutate(hub, id, (thread, op) => {
    if (op.operation_id !== opId) return false;
    if (receipt.revision < op.receipt_rev) return false; // regression: keep the later evidence
    op.receipt_rev = receipt.revision;
    op.stopped = op.stopped || receipt.stopped;
    op.legacy_drained = op.legacy_drained || receipt.legacy_drained;
    for (const name of receipt.stopped_sessions) {
      if (!op.stopped_sessions.includes(name)) op.stopped_sessions.push(name);
      const session = (thread.sessions || []).find((s) => s.name === name);
      if (session) { session.live = false; session.ended_at ||= iso(hub); }
    }
    for (const file of receipt.kept_files) if (!op.kept_files.includes(file)) op.kept_files.push(file);
    op.worktrees = receipt.worktrees;
    op.last_confirmed = iso(hub);
    if (step === 'preserve' && !receipt.complete) op.released = true;
    if (receipt.complete) { op.released = true; op.machine_complete = true; }
    op.machine_pending = clip(receipt.pending);
    op.machine_attention = clip(receipt.attention);
    return true;
  });
}

async function finalize(hub, id, opId) {
  await mutate(hub, id, (thread, op) => {
    if (op.operation_id !== opId || op.complete) return;
    op.complete = true;
    op.pending = [];
    op.attention = [];
    op.last_confirmed = iso(hub);
    thread.archive = { archived: true, confirmed: true, kept: op.worktrees, kept_uploads: op.kept_files, stopped_sessions: op.stopped_sessions };
    thread.kept_files = op.kept_files.slice();
    for (const card of thread.cards || []) if (card.kind === 'command' && !card.replaced && card.state === 'starting') card.state = 'declined';
    require('./planning.js').closeAll(thread, 'cancelled');
    if (op.cancel_attempts.length) require('./succession.js').finishArchiveCancellation(thread, op.cancel_attempts);
    for (const session of thread.sessions || []) { session.live = false; session.ended_at ||= iso(hub); }
    require('./sessions.js').refreshProjectTools(thread);
    require('./peer-log.js').dropHeld(thread);
  });
}

async function ownership(hub, id, legacyDrained) {
  const handoffOps = require('./handoff-ops.js');
  const thread = await hub.thread(id);
  if (typeof handoffOps.archiveOwnership !== 'function') {
    // Conservative stand-in until the handoff module's own decision is wired: any handoff trace keeps custody.
    const exports = Object.values(thread._handoff_exports || {}).filter((e) => e && !e.resolved);
    const traces = thread.handed_off || thread.handoff_op || exports.length;
    return traces
      ? { resolved: false, local: false, reasons: [{ code: 'handoff_unresolved', message: 'A handoff has not settled; the checkout is kept until ownership is known.' }] }
      : { resolved: true, local: true, reasons: [] };
  }
  return handoffOps.archiveOwnership(hub, thread, { legacyDrained });
}

async function run(hub, id) {
  let thread = await hub.thread(id);
  let op = operationOf(thread);
  const opId = op.operation_id;
  const localPending = await local(hub, id);
  thread = await hub.thread(id);
  op = operationOf(thread);
  if (!op || op.operation_id !== opId) return null;

  let status;
  try { status = await hub.call(thread.machine, '/v1/status', 'GET', undefined, 5000); }
  catch {
    await mutate(hub, id, (t, o) => { setState(o, { pending: [...localPending, { code: 'machine_offline', message: `Waiting for ${t.machine} to come back online.` }] }); backoff(hub, o); });
    return null;
  }
  if (status?.archive_confirmed_protocol !== PROTOCOL) {
    await mutate(hub, id, (t, o) => {
      setState(o, { pending: localPending, attention: [{ code: 'machine_upgrade_required', message: `${t.machine} needs an update before it can finish this Archive. Agents and work there are untouched until it does.` }] });
      backoff(hub, o, false);
    });
    return null;
  }

  const outcome = await step(hub, id, opId, 'stop', localPending);
  if (!outcome?.receipt) return null;
  if (!(outcome.receipt.stopped && outcome.receipt.legacy_drained)) return null;

  let owned;
  try { owned = await ownership(hub, id, true); }
  catch { owned = { resolved: false, local: false, reasons: [{ code: 'handoff_unknown', message: 'Handoff ownership could not be checked yet; the checkout is kept.' }] }; }
  if (!owned.resolved) {
    await mutate(hub, id, (t, o) => {
      setState(o, { pending: [...localPending, ...clip(o.machine_pending)], attention: [...clip(o.machine_attention), ...clip(owned.reasons)] });
      backoff(hub, o);
    });
    return null;
  }
  // Preserve/remove never runs while a local external dependency (secret, helper, restart or planning
  // retirement) is unresolved, and only for the same operation after a fresh re-read.
  if (localPending.length) {
    await mutate(hub, id, (t, o) => { setState(o, { pending: [...localPending, ...clip(o.machine_pending)], attention: clip(o.machine_attention) }); backoff(hub, o); });
    return null;
  }
  const reread = operationOf(await hub.thread(id));
  if (!reread || reread.operation_id !== opId || reread.complete) return null;
  const released = await step(hub, id, opId, 'preserve', localPending);
  if (released?.receipt?.complete && !localPending.length) {
    await finalize(hub, id, opId);
    await require('./packages.js').memberEvent(hub, id, 'archived').catch(() => {});
  }
  return released;
}

async function step(hub, id, opId, name, localPending) {
  const thread = await hub.thread(id);
  const op = operationOf(thread);
  if (!op || op.operation_id !== opId) return null;
  let reply;
  try { reply = await callStep(hub, thread, op, name); }
  catch (error) {
    const unsupported = error?.status === 404 || error?.status === 405 || error?.status === 501;
    await mutate(hub, id, (t, o) => {
      if (unsupported) setState(o, { pending: localPending, attention: [{ code: 'machine_upgrade_required', message: `${t.machine} does not support finishing this Archive yet.` }] });
      else setState(o, { pending: [...localPending, { code: error?.status ? 'machine_refused' : 'machine_offline', message: error?.status ? `The machine has not accepted ${name} yet (${error.status}); retrying.` : `Waiting for ${t.machine} to answer.` }] });
      backoff(hub, o, !unsupported);
    });
    return null;
  }
  const receipt = reply?.body && typeof reply.body === 'object' && reply.body.protocol ? reply.body : reply;
  const current = await hub.thread(id);
  const now = operationOf(current);
  if (!now || now.operation_id !== opId) return null;
  if (!validReceipt(receipt, now, current)) {
    await mutate(hub, id, (t, o) => { setState(o, { pending: localPending, attention: [{ code: 'unrecognized_receipt', message: 'The machine answered with a receipt this hub does not recognize; nothing was assumed complete.' }] }); backoff(hub, o); });
    return null;
  }
  await applyReceipt(hub, id, opId, receipt, name);
  if (!receipt.complete) {
    await mutate(hub, id, (t, o) => {
      setState(o, { pending: [...localPending, ...clip(receipt.pending)], attention: clip(receipt.attention) });
      backoff(hub, o);
    });
  } else if (localPending.length) {
    await mutate(hub, id, (t, o) => { setState(o, { pending: localPending, attention: [] }); backoff(hub, o); });
  }
  return { receipt };
}

// ---- Legacy `threads.archive` guard ------------------------------------------------------

// A legacy caller for a thread whose confirmed Archive is committed gets the existing status (or
// a pending conflict) before any cleanup mutation or machine call.
function legacyReply(thread) {
  const op = operationOf(thread);
  if (!op) return null;
  const status = publicStatus(thread);
  if (status.phase === 'complete') return { archived: true, ...status };
  throw appError(409, `Archive is already in progress for this thread (${status.phase}); cleanup continues in the background.`);
}

// Registers an in-flight legacy archive so a confirmed advance can settle it first.
function trackLegacy(hub, id, promise) {
  const map = hub.legacyArchives ||= new Map();
  const retained = promise.catch(() => {}).finally(() => { if (map.get(id) === retained) map.delete(id); });
  map.set(id, retained);
}

module.exports = {
  PROTOCOL, advance, closed, closedNow, confirm, incarnationOf, legacyReply, operationOf, protectArchive, publicArchive, publicQueue, publicStatus,
  queuedUserEntries, schedule, tick, trackLegacy, unfinished, warnings, withAdmission,
};
