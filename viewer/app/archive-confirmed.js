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
const fs = require('node:fs/promises');
const path = require('node:path');
const { appError } = require('./state.js');
const { primaryRepo } = require('./multi-repo.js');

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

// Read-only view of the queued input the Archive took out of delivery. A row proven delivered is
// already in the transcript, so it is not shown a second time; the rest are unsent or uncertain.
function publicQueue(thread) {
  if (!operationOf(thread)) return [];
  return (thread._archived_queue || []).filter((entry) => entry.state !== 'delivered').map((entry) => {
    const state = entry.state === 'uncertain' ? 'uncertain' : 'unsent';
    if (Array.isArray(entry.attachments) && typeof entry.raw_text === 'string') {
      const attachments = verifiedAttachments(thread, entry);
      return { text: entry.raw_text, at: entry.at, state, by: entry.attribution, attachments: require('./project-lead-attachments.js').publicChatAttachments(attachments) };
    }
    const { text, files } = fileRefs(entry.text);
    return { text, at: entry.at, state, files };
  });
}

// The private copies a machine's Archive made instead of committing files, from its receipt.
const copyList = (copies) => (Array.isArray(copies) ? copies : [])
  .filter((entry) => typeof entry?.folder === 'string' && strings(entry.files))
  .map((entry) => ({ folder: entry.folder, files: [...entry.files] }));

// The names that fit in `limit` characters, then how many more.
function namesWithin(files, limit) {
  let count = 0;
  const text = () => `${files.slice(0, count).join(', ')}${count < files.length ? ` and ${files.length - count} more` : ''}`;
  for (count = files.length; count > 0; count--) if (text().length <= limit) return text();
  return `${files.length} file${files.length === 1 ? '' : 's'}`;
}

const COPIES_TEXT = 'Private copies outside git, not saved on the branch: ';
function copyItems(copies) {
  const list = copyList(copies);
  const shown = list.length > MAX_LIST ? list.slice(0, MAX_LIST - 1) : list;
  const items = shown.map(({ folder, files }) => ({ code: 'private_copies', message: `${COPIES_TEXT}${namesWithin(files, MAX_TEXT - COPIES_TEXT.length - 1)}.`, location: folder }));
  if (shown.length < list.length) items.push({ code: 'private_copies', message: `Private copies from ${list.length - shown.length} more checkouts are in other folders beside these.`, location: path.dirname(list[0].folder) });
  return clip(items);
}

// What a lead of a reopened thread is told about them.
function copiesContext(thread) {
  const list = copyList(thread.archive?.copies);
  return list.length ? { archived_private_copies: {
    note: 'Archive did not commit these private files. It copied them outside git, on the machine that archived the thread, and nothing was put back in the checkout. Tell the user the files and their folder. Never commit them.',
    checkouts: list.map(({ folder, files }) => ({ folder, files: namesWithin(files, 2000) })),
  } } : {};
}

function publicStatus(thread) {
  const op = operationOf(thread);
  if (!op) {
    // A legacy Archive has no operation; its copies are still shown.
    const items = thread?.archived ? copyItems(thread.archive?.copies) : [];
    return items.length ? { phase: 'complete', revision: 0, last_confirmed: thread.archived_at || null, pending: [], attention: items } : null;
  }
  const pending = op.complete ? [] : clip(op.pending);
  const open = op.complete ? [] : clip(op.attention);
  // The copies join a finished Archive, or a list that already needs attention: they change no phase.
  const attention = op.complete || open.length ? [...open, ...copyItems(op.copies)] : open;
  return {
    phase: op.complete ? 'complete' : open.length ? 'attention' : 'pending',
    revision: op.rev,
    last_confirmed: op.last_confirmed || null,
    pending,
    attention,
  };
}

// Strings shown before the second tap, derived only from hub state. Unknown detail falls back to
// a generic shutdown note.
function warnings(thread, { machine, packageParts } = {}) {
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
  if (thread.next_round) out.push(`The next round "${thread.next_round.title}" is saved; it will not start while archived.`);
  for (const list of (thread.cards || []).filter(require('./round-start.js').listWaits)) {
    const n = (list.bullets || []).length;
    out.push(`A saved list of ${n} thing${n === 1 ? '' : 's'} is still open; it will not start while archived.`);
  }
  if (machine === 'offline') out.push('The machine is offline or not answering; cleanup will wait until it is reachable.');
  else if (machine === 'unknown') out.push('The machine has not answered yet; cleanup will wait until it does.');
  if (thread.worktree || (thread.sessions || []).some((s) => s.worktree)) out.push('Work in the thread\'s checkout is preserved; anything that cannot be removed safely is kept and shown.');
  if (require('./handoff.js').ownershipUnresolved(thread)) {
    out.push('A handoff has not finished; this thread keeps its checkout until ownership is settled.');
  } else if (thread.handed_off) {
    out.push('Archive closes this local copy only. Work at the handoff destination is unaffected.');
  }
  if (thread.package) {
    const { running = 0, open = 0, stoppedUnsettled = 0 } = packageParts || {};
    if (running) out.push(running === 1 ? '1 package part is still open and will keep running.' : `${running} package parts are still open and will keep running.`);
    if (open) out.push(open === 1 ? '1 package part is still open.' : `${open} package parts are still open.`);
    if (stoppedUnsettled) out.push(stoppedUnsettled === 1 ? '1 package part has stopped and is waiting for handoff ownership to settle.' : `${stoppedUnsettled} package parts have stopped and are waiting for handoff ownership to settle.`);
    if (!require('./packages.js').hasClosing(thread)) out.push('The package has no closing summary yet.');
  }
  if (!out.length && live.length === 0 && thread.sessions?.length) out.push('Agents will be shut down and work preserved.');
  return out.slice(0, MAX_LIST);
}

// The thread's own checkout while the Archive still holds it (cleanup pending, or kept with a reason):
// only the thread's own recorded worktree, as an absolute path without control characters. Null once
// the machine has removed it, for a legacy Archive and for an active thread.
function retainedWorktree(thread) {
  const held = checkoutState(thread);
  const own = held.state === 'retained' ? held.path : null;
  return typeof own === 'string' && own.length <= 1024 && path.isAbsolute(own) && !/[\x00-\x1f\x7f]/.test(own) ? own : null;
}

// The upload names the files route accepts (`GET /threads/:id/files/:file`).
const UPLOAD_NAME = /^[0-9]+-[A-Za-z0-9._-]+$/;
const MAX_FILES = 200;

// Names of this thread's own uploads that a reader can open from the archived thread right now.
// Kept files are the survivors the machine reported (or a legacy Archive recorded) and stay available.
// While custody is pending and the machine has not been released to remove anything, every upload the
// thread already refers to is still on the machine: file and image cards, the lead's keeps and queued
// attachments. A private comparison upload counts only where the files route would serve it.
function availableFiles(thread) {
  if (!thread?.archived) return [];
  const op = operationOf(thread);
  const names = new Set();
  const add = (name) => { if (typeof name === 'string' && UPLOAD_NAME.test(name)) names.add(name); };
  for (const name of [...(Array.isArray(thread.kept_files) ? thread.kept_files : []), ...(op?.kept_files || [])]) add(name);
  if (op && !op.machine_complete && !op.preserve_started) {
    for (const card of thread.cards || []) if (['file', 'image'].includes(card.kind) && !card.retracted_at) add(card.file);
    for (const name of op.keep || []) add(name);
    for (const entry of thread._archived_queue || []) {
      for (const ref of fileRefs(entry.text).files) {
        const match = /(?:^|\/)uploads\/([^/]+)\/([^/]+)$/.exec(ref);
        if (match && match[1] === thread.id) add(match[2]);
      }
    }
  }
  const media = require('./comparison-media.js');
  return [...names].filter((name) => !media.reservedUpload(name) || media.canReadUpload(thread, name)).sort().slice(0, MAX_FILES);
}

function publicArchive(thread, ctx = {}) {
  return {
    archive_incarnation: incarnationOf(thread),
    archive_warnings: warnings(thread, ctx),
    archive_status: publicStatus(thread),
    archived_queue: publicQueue(thread),
    archive_retained_worktree: retainedWorktree(thread),
    archive_available_files: availableFiles(thread),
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
  const transfers = require('./typing-transfers.js');
  const history = thread._archived_queue ||= [];
  const known = new Set(history.map((entry) => entry.id));
  for (const { list, session } of allQueues(thread)) {
    for (const entry of list) {
      if (!deliverable(entry) || known.has(entry.id)) continue;
      known.add(entry.id);
      const admission = transfers.admittedAttempt(thread, session, entry);
      const receipted = admission || Boolean(entry.submit_id && (!entry._lead_input || entry._lead_input.state !== 'queued') && entry._lead_input?.typing_refusal !== true);
      history.push({
        id: entry.id,
        text: entry.text,
        ...(Array.isArray(entry.attachments) && typeof entry.raw_text === 'string' ? {
          attachments: structuredClone(entry.attachments), raw_text: entry.raw_text, attribution: entry.attribution,
          ...(entry.handoff_operation_id ? { handoff_operation_id: entry.handoff_operation_id } : {}),
        } : {}),
        at: entry.at,
        state: receipted ? 'uncertain' : 'unsent',
        v: 1,
        session: session?.name || null,
        ...(entry.submit_id ? { submit_id: entry.submit_id } : {}),
        ...(admission ? { _typing_admission: admission } : {}),
        ...(entry._lead_input ? { receipt: structuredClone(entry._lead_input) } : {}),
        ...(entry._managed_retry ? { managed_retry: structuredClone(entry._managed_retry) } : {}),
      });
    }
    list.length = 0;
  }
  for (const name of Object.keys(thread.queues || {})) thread.queues[name] = [];
  for (const session of thread.sessions || []) if (session.queue) session.queue = [];
}

// Structured associations are trusted only when the recorded path names this thread's upload.
function verifiedAttachments(thread, entry) {
  if (!Array.isArray(entry?.attachments)) return [];
  return entry.attachments.filter(item => item && typeof item.file === 'string' && UPLOAD_NAME.test(item.file)
    && typeof item.path === 'string' && path.isAbsolute(item.path) && path.normalize(item.path) === item.path
    && path.basename(item.path) === item.file && path.basename(path.dirname(item.path)) === thread.id
    && path.basename(path.dirname(path.dirname(item.path))) === 'uploads');
}

function uploadReferences(thread, entries) {
  const names = [];
  for (const entry of entries) {
    if (Array.isArray(entry?.attachments)) {
      names.push(...verifiedAttachments(thread, entry).map(item => item.file));
      continue;
    }
    for (const text of [entry?.text, entry?.visible_text]) {
      for (const ref of fileRefs(text).files) {
        const match = /(?:^|\/)uploads\/([^/]+)\/([^/]+)$/.exec(ref);
        if (match?.[1] === thread.id && UPLOAD_NAME.test(match[2])) names.push(match[2]);
      }
    }
  }
  return names;
}

function newOperation(hub, thread, confirmationId) {
  const leads = new Set((thread.sessions || []).filter((s) => ['lead', 'sub-lead'].includes(s.role)).map((s) => s.name));
  const cardFiles = (thread.cards || []).filter((c) => ['file', 'image'].includes(c.kind) && !c.retracted_at && leads.has(c.session)).map((c) => c.file);
  const keep = [...new Set([
    ...[...cardFiles, ...asList(thread.kept_files)].filter(name => typeof name === 'string' && UPLOAD_NAME.test(name)),
    ...uploadReferences(thread, [...asList(thread.sent), ...queuedUserEntries(thread)]),
  ])];
  const cleanupDispatches = [...(hub.archiveCleanup?.get(thread.id)?.values() || [])];
  const asideTurns = [...new Set([
    ...(thread.pending_cancels || []),
    ...(thread.asides || []).map((a) => a.turn?.id).filter((id) => typeof id === 'string' && id),
    ...cleanupDispatches.filter(entry => ['aside', 'aside-retire'].includes(entry.kind)).map(entry => entry.target),
  ])];
  return {
    operation_id: crypto.randomUUID(),
    incarnation: incarnationOf(thread),
    confirmation_ids: [confirmationId],
    committed_at: iso(hub),
    rev: 1,
    keep,
    aside_turn_ids: asideTurns,
    cleanup_dispatches: cleanupDispatches,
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
    const roundStart = require('./round-start.js');
    await roundStart.settleForArchive(hub, id);
    await require('./base-switch.js').settleForArchive(hub, id);
    let replay = false;
    let result = null;
    await hub.updateThread(id, (thread) => {
      const { special } = require('./assistant.js');
      if (special(thread)) throw appError(409, thread.project_lead ? "a project lead can't be archived" : "the assistant can't be archived");
      if (incarnation !== incarnationOf(thread)) throw appError(409, 'This thread was reopened; reload and confirm again.');
      const existing = operationOf(thread);
      if (existing) {
        replay = true;
        if (!existing.confirmation_ids.includes(confirmationId) && existing.confirmation_ids.length < 20) { existing.confirmation_ids.push(confirmationId); existing.rev += 1; }
        result = { operation_id: existing.operation_id, archived_at: thread.archived_at, incarnation: existing.incarnation, status: publicStatus(thread) };
        return;
      }
      if (thread.archived) throw appError(409, 'this thread is already archived');
      if (roundStart.pending(thread)) throw appError(409, 'a new round is starting');
      if (require('./base-switch.js').pendingAny(thread)) throw appError(409, require('./base-switch.js').refusal(thread));
      const op = newOperation(hub, thread, confirmationId);
      // A manual mutation already admitted at the machine may have taken custody before
      // its receipt can be read. Preserve every exact outstanding attempt through Archive.
      const transfers = require('./typing-transfers.js');
      for (const target of thread.sessions || []) {
        if (!transfers.active(hub, id, target.name)) continue;
        const queue = target.queue?.length ? target.queue : thread.queues?.[target.name] || [];
        for (const entry of [...queue]) {
          if (transfers.admittedAttempt(thread, target, entry)) transfers.hold(thread, target, entry);
        }
      }
      op.cancel_attempts.push(...require('./live-restart.js').retireForArchive(thread).attempts);
      moveQueues(thread);
      thread.archived = true;
      require('./start-problems.js').closeForArchive(thread);
      thread.archived_at = op.committed_at;
      delete thread.archived_by;
      thread._archive_operation = op;
      delete thread._archive_input_hold;
      if (thread.package && !thread.package.finished_at) thread.package.stopped_at ||= op.committed_at;
      const cards = require('./cards.js');
      for (const card of thread.cards || []) {
        if (card.kind === 'merged' && !card.answered) cards.resolveCard(card, 'user', 'Archived');
        require('./quiet.js').closeForArchive(card);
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

const union = (a, b) => [...new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])];
const resolvedCard = (card) => Boolean(card && (card.answered || card.retracted_at));

// Once a reopen has recorded a fresh incarnation, it moves again only through another explicit reopen
// (the thread archived, then written unarchived with a valid new id and no operation). A copy read before
// the reopen carries no id or an older one; it must not roll the thread back to a retired incarnation, or
// the old confirmation would close the reopened thread.
function guardIncarnation(previous, thread) {
  const stored = previous?._archive_incarnation;
  if (typeof stored !== 'string' || !stored || thread._archive_incarnation === stored) return;
  const next = thread._archive_incarnation;
  const reopening = typeof next === 'string' && next.length > 0 && next.length <= 128
    && previous.archived === true && thread.archived !== true && !thread._archive_operation;
  if (!reopening) thread._archive_incarnation = stored;
}

// An operation belongs to one incarnation. A copy whose operation names a different incarnation than the
// persisted record's current one comes from an older archived life of the thread (a reopen has since
// retired it) and is never authoritative; only an operation of the current incarnation carries durable
// evidence. Newer incarnations arise only through an explicit reopen, which carries no operation.
function olderIncarnation(previous, thread) {
  const cur = thread._archive_operation;
  if (!previous || !cur || typeof cur.incarnation !== 'string') return false;
  return cur.incarnation !== (previous._archive_operation?.incarnation ?? incarnationOf(previous));
}

// The archive-owned fields of the persisted record replace the stale copy's. Used both for a reopened
// thread (nothing archived any more) and for the current operation of a re-archived one.
function adoptStoredArchive(previous, thread) {
  for (const key of ['archived', 'archived_at', 'archived_by', 'archive', 'kept_files', '_archived_queue', '_archive_incarnation', 'handed_off', '_handed_off_export']) {
    if (previous[key] === undefined) delete thread[key]; else thread[key] = structuredClone(previous[key]);
  }
  if (thread.package) {
    if (previous.package?.stopped_at) thread.package.stopped_at = previous.package.stopped_at; else delete thread.package.stopped_at;
  }
  if (previous._archive_operation) thread._archive_operation = structuredClone(previous._archive_operation); else delete thread._archive_operation;
}

// A reopen is one explicit write: it carries a fresh opaque incarnation, drops the operation and
// leaves the thread unarchived. Anything less is a stale copy of the closed record.
function explicitReopen(prev, thread) {
  const next = thread._archive_incarnation;
  return typeof next === 'string' && next.length > 0 && next.length <= 128 && next !== prev.incarnation
    && !thread._archive_operation && thread.archived !== true;
}

// The next incarnation for a reopen, plus the identity the machine needs to retire the old fence.
// The caller applies the returned fields to the thread in the same write that unarchives it.
function reopen(thread) {
  const op = operationOf(thread);
  const next = crypto.randomBytes(16).toString('base64url');
  const retire = op ? { archive_operation_id: op.operation_id, archive_incarnation: op.incarnation, next_incarnation: next } : null;
  thread._archive_incarnation = next;
  delete thread._archive_operation;
  return retire;
}

const asList = (value) => (Array.isArray(value) ? value : []);

function mergeQueue(previous, thread) {
  const merged = new Map();
  for (const entry of asList(previous._archived_queue)) if (entry && typeof entry === 'object') merged.set(entry.id, structuredClone(entry));
  for (const entry of asList(thread._archived_queue)) {
    if (!entry || typeof entry !== 'object') continue;
    const before = merged.get(entry.id);
    if (!before || (entry.v || 0) > (before.v || 0)) merged.set(entry.id, structuredClone(entry));
  }
  thread._archived_queue = [...merged.values()];
}

// Called under the thread's file queue with the persisted `previous` and the record about to be
// written. A stale whole-record save (a copy read before the commit, or a callback from an earlier
// write) never undoes the committed Archive: queued input, achieved stops, resolved cards, the
// coordinator stop, kept-file evidence and unreleased gates stay as persisted. A newer `rev` on the
// operation is an explicit settlement and wins; evidence lists only ever grow.
function protectArchive(previous, thread) {
  if (!thread) return;
  require('./handoff.js').protectExports(previous, thread);
  guardIncarnation(previous, thread);
  const prev = previous?._archive_operation;
  // A copy from an older archived life of the thread never restores that archive, its queue history or
  // its kept files, whether the thread has since been reopened or has been archived again.
  if (olderIncarnation(previous, thread)) {
    adoptStoredArchive(previous, thread);
    if (!prev) return;
  }
  if (!prev) return;
  if (explicitReopen(prev, thread)) return;
  if (previous.active_lead === undefined) delete thread.active_lead;
  else thread.active_lead = previous.active_lead;
  const gated = previous._gated_restart;
  const nextGated = thread._gated_restart;
  if (!gated || nextGated?.cancel_for !== 'archive' || nextGated.launch_id !== gated.launch_id || nextGated.from !== gated.from
      || (nextGated.phase !== gated.phase && nextGated.phase !== 'cancelled')) {
    if (gated) thread._gated_restart = structuredClone(gated);
    else delete thread._gated_restart;
  }
  const previousRestart = previous._live_restart;
  const nextRestart = thread._live_restart;
  const retiringOldRestart = previousRestart?.state === 'pending' && nextRestart?.state === 'failed'
    && nextRestart.attempt_id === previousRestart.attempt_id && nextRestart.error === 'Thread archived';
  if (!retiringOldRestart) {
    for (const key of ['_live_restart', '_live_restart_history']) {
      if (previous[key] === undefined) delete thread[key];
      else thread[key] = structuredClone(previous[key]);
    }
  }
  const cur = thread._archive_operation;
  // A record that lacks a revision (an older or reconstructed one) counts as revision 0. The operation
  // identity is still compared exactly.
  const explicit = Boolean(cur && cur.operation_id === prev.operation_id && (Number(cur.rev) || 0) > (Number(prev.rev) || 0));
  if (!explicit) thread._archive_operation = structuredClone(prev);
  else {
    const op = thread._archive_operation;
    for (const key of ['stopped_sessions', 'kept_files', 'keep', 'aside_turn_ids', 'confirmation_ids']) op[key] = union(prev[key], op[key]);
    for (const attempt of asList(prev.cancel_attempts)) {
      if (!(op.cancel_attempts ||= []).some((x) => x.name === attempt.name && x.restart_attempt === attempt.restart_attempt)) op.cancel_attempts.push(attempt);
    }
    op.complete = Boolean(op.complete || prev.complete);
    op.stopped = Boolean(op.stopped || prev.stopped);
    op.legacy_drained = Boolean(op.legacy_drained || prev.legacy_drained);
    op.released = Boolean(op.released || prev.released);
  }
  const operation = thread._archive_operation;
  const cleanup = new Map(asList(prev.cleanup_dispatches).map(entry => [entry.id, entry]));
  for (const entry of asList(operation.cleanup_dispatches)) {
    if (!cleanup.get(entry.id)?.confirmed_at) cleanup.set(entry.id, entry);
  }
  if (cleanup.size) operation.cleanup_dispatches = [...cleanup.values()];
  if (previous.pending_cancels?.length || thread.pending_cancels?.length) {
    const settled = new Set(operation.complete ? operation.aside_turn_ids : []);
    for (const entry of cleanup.values()) if (entry.kind === 'aside' && entry.confirmed_at) settled.add(entry.target);
    thread.pending_cancels = union(previous.pending_cancels, thread.pending_cancels).filter(turn => !settled.has(turn));
  }
  mergeQueue(previous, thread);
  thread.archived = true;
  if (thread._archive_operation.last_plan_status) thread.last_status = thread._archive_operation.last_plan_status;
  thread.archived_at = previous.archived_at || thread.archived_at;
  // Anything still queued came from a copy read before the commit (or was queued in the race): keep
  // the user's text in the private history as unsent and never let it be delivered.
  moveQueues(thread);
  const before = new Map((previous.sessions || []).map((s) => [s.name, s]));
  for (const session of thread.sessions || []) {
    const was = before.get(session.name);
    if (!was) {
      // A launch that landed from an earlier copy: it is never live in an Archived thread.
      session.live = false; session.ready = false; session.ended_at ||= thread._archive_operation.last_confirmed || previous.archived_at;
      continue;
    }
    if (was.live === false && was.ended_at) {
      session.live = false; session.ready = false; session.ended_at ||= was.ended_at;
    } else if (asList(thread._archive_operation.stopped_sessions).includes(session.name) && session.live !== false) {
      session.live = false; session.ended_at ||= was.ended_at || thread._archive_operation.last_confirmed;
    }
    // A late save cannot release an initialization gate that the persisted record still holds closed.
    if (was.init_gate && session.init_gate) {
      if (was.init_gate.state !== 'open' && session.init_gate.state === 'open') session.init_gate = structuredClone(was.init_gate);
      else if (was.init_gate.stop_decision && !session.init_gate.stop_decision) session.init_gate.stop_decision = was.init_gate.stop_decision;
      for (const key of ['activated_at', 'dispatched_at']) {
        if (was.init_gate[key] === undefined) delete session.init_gate[key];
        else session.init_gate[key] = was.init_gate[key];
      }
    }
  }
  const cards = new Map((thread.cards || []).map((card, index) => [card.id, index]));
  for (const card of previous.cards || []) {
    const index = cards.get(card.id);
    if (index !== undefined && resolvedCard(card) && !resolvedCard(thread.cards[index])) thread.cards[index] = structuredClone(card);
  }
  if (previous.package?.stopped_at && thread.package && !thread.package.stopped_at) thread.package.stopped_at = previous.package.stopped_at;
  if (previous.kept_files?.length || thread.kept_files?.length) thread.kept_files = union(previous.kept_files, thread.kept_files);
  if (previous.archive && !thread.archive) thread.archive = structuredClone(previous.archive);
}

// A fresh-state fence for dispatch and callback boundaries: a caller holding a copy read before the
// Archive commit asks whether the persisted thread is now closed.
async function freshThread(hub, id) {
  return hub.threadSnapshot ? hub.threadSnapshot(id) : hub.thread(id);
}
async function closedNow(hub, id) {
  try { return closed(await freshThread(hub, id)); } catch { return false; }
}
// The reusable dispatch fence: call it right before an irreversible send, after any awaited setup.
async function refuse(hub, id, what = 'this') {
  if (id && await closedNow(hub, id)) throw appError(409, `this thread is archived; ${what} was not sent`);
}

function whileOpen(hub, id, apply) {
  return withAdmission(hub, id, async () => {
    const thread = await freshThread(hub, id);
    const taken = legacyReply(thread);
    return taken ? { taken } : { value: await apply(thread) };
  });
}

// `send` is already prepared. Invoking it starts transport synchronously. Only local
// bookkeeping runs before that point under the same admission lock as confirmed Archive.
async function dispatchPrepared(hub, id, send, { beforeDispatch, checkUnderSettings } = {}) {
  const { taken, value } = await whileOpen(hub, id, async (thread) => {
    if (beforeDispatch && await beforeDispatch(thread) === false) return {};
    const launch = () => {
      const promise = send();
      promise.catch(() => {});
      return { promise };
    };
    if (checkUnderSettings) return hub.state.withSettingsLock(async () => { await checkUnderSettings(); return launch(); });
    return launch();
  });
  return taken ? { taken } : value;
}

// A cleanup request registers its exact identity at dispatch. Confirmation copies those
// identities into the durable operation while taking ownership of every unsent obligation.
async function dispatchCleanup(hub, thread, identity, route, {
  machine = thread.machine, method = 'DELETE', body, timeout, needed, proved, apply,
  beforeDispatch, orderDispatch = dispatch => dispatch(),
} = {}) {
  const { id } = thread;
  const incarnation = incarnationOf(thread);
  const key = JSON.stringify([machine, incarnation, identity.kind, identity.action, identity.target, identity.attempt]);
  const registry = hub.archiveCleanup ||= new Map();
  const send = await hub.prepareCall(machine, route, method, body, timeout);
  let started;
  const release = () => {
    if (!started) return;
    const active = registry.get(id);
    active.delete(key);
    if (!active.size) registry.delete(id);
    started = null;
  };
  try {
    const dispatch = await orderDispatch(() => dispatchPrepared(hub, id, () => {
      const active = registry.get(id) || new Map();
      started = { id: crypto.randomUUID(), machine, ...identity };
      active.set(key, started);
      registry.set(id, active);
      return send();
    }, { beforeDispatch: async fresh => {
      if (fresh.machine !== thread.machine || incarnationOf(fresh) !== incarnation
          || registry.get(id)?.has(key) || (needed && !needed(fresh))) return false;
      return beforeDispatch ? beforeDispatch(fresh) : true;
    } }));
    if (!dispatch.promise) return { pending: true };
    let value, failure;
    try { value = await dispatch.promise; } catch (error) { failure = error; }
    const proven = await proved(value, failure);
    return await withAdmission(hub, id, async () => {
      try {
        const fresh = await hub.thread(id);
        if (fresh.machine !== thread.machine || incarnationOf(fresh) !== incarnation) return { pending: true };
        if (closed(fresh)) {
          if (proven && value?.state !== 'admitted') await mutate(hub, id, (current, op) => {
            const evidence = op.cleanup_dispatches?.find(entry => entry.id === started.id);
            if (!evidence) return;
            evidence.confirmed_at = iso(hub);
            if (identity.kind === 'aside') current.pending_cancels = asList(current.pending_cancels).filter(turn => turn !== identity.target);
          });
          return { pending: true };
        }
        if (proven && apply) await apply(fresh, value);
        if (failure && !proven) throw failure;
        return proven ? value || { ok: true } : { pending: true };
      } finally { release(); }
    });
  } catch (error) {
    if (await closedNow(hub, id)) return { pending: true };
    throw error;
  } finally {
    if (started) await withAdmission(hub, id, release);
    if (await closedNow(hub, id)) schedule(hub, id);
  }
}

function dispatchRestartCleanup(hub, thread, { action, target, attempt }, options = {}) {
  const unadmitted = action === 'retire-if-unadmitted';
  const route = unadmitted ? '/v1/sessions/retire-if-unadmitted' : `/v1/sessions/${encodeURIComponent(target)}/restart`;
  const body = unadmitted ? { name: target, thread_id: thread.id, attempt_id: attempt }
    : { action, thread_id: thread.id, ...(action === 'retire' ? { restart_attempt: attempt } : {}) };
  return dispatchCleanup(hub, thread, { kind: 'restart', action, target, attempt },
    route, {
      method: 'POST', body, ...options,
      proved: (value, error) => {
        if (error || !value) return false;
        const accepted = action === 'stop' ? ['stopped', 'absent'] : unadmitted ? ['retired', 'admitted'] : ['retired'];
        const session = value.session;
        return accepted.includes(value.state) && (!session || ((!session.name || session.name === target)
          && (!session.thread_id || session.thread_id === thread.id)
          && (action === 'stop' || !session.restart_attempt || session.restart_attempt === attempt)));
      },
    });
}

// Late callback evidence for an exactly admitted submission: it updates the private archived history
// and never delivers or enqueues anything. Delivered is terminal; evidence of no effect only ever
// turns an uncertain row into a proven unsent one.
function lateEvidence(thread, payload, typingReceipt = null) {
  if (!closed(thread) || !payload || typeof payload !== 'object') return false;
  const submitId = payload.submission?.id || payload.submit_id;
  if (typeof submitId !== 'string' || !submitId) return false;
  if ((thread._typing_transferred || []).some(item => item.entry?.submit_id === submitId)) return false;
  const entry = (thread._archived_queue || []).find((item) => item.submit_id === submitId && (!payload.session || !item.session || item.session === payload.session));
  if (!entry || entry.terminal_transferred) return false;
  if (entry._typing_admission) {
    const transfers = require('./typing-transfers.js');
    if (transfers.exactReceipt(entry._typing_admission, typingReceipt) && typingReceipt.terminal_transferred === true) {
      entry.terminal_transferred = true;
      entry.v = (entry.v || 0) + 1;
      return true;
    }
    if (transfers.needsHold(entry._typing_admission, typingReceipt)) return false;
  }
  const substate = payload.submission?.state;
  const state = payload.type === 'turn-ended' || ['done', 'accepted', 'delivered'].includes(substate) ? 'delivered'
    : ['no_effect', 'rejected'].includes(substate) ? 'unsent' : null;
  return settleEntry(entry, state);
}

function settleEntry(entry, state) {
  if (!state || entry.terminal_transferred || entry.state === 'delivered' || entry.state === state) return false;
  if (state === 'unsent' && entry.state !== 'uncertain') return false;
  entry.state = state;
  entry.v = (entry.v || 0) + 1;
  return true;
}

// A dispatch refused at its own fence never reached the machine: its row is proven unsent.
async function provenUnsent(hub, id, entryId) {
  await hub.updateThread(id, (thread) => {
    const entry = (thread._archived_queue || []).find((item) => item.id === entryId);
    if (entry && !entry._typing_admission) settleEntry(entry, 'unsent');
  }).catch(() => {});
}

// After the machine has stopped every session, ask it for the final receipt of each uncertain
// admitted submission and record only what the receipt proves.
async function reconcileQueue(hub, id) {
  const thread = await hub.thread(id);
  const leadInput = require('./lead-input.js');
  const transfers = require('./typing-transfers.js');
  const settled = [], transferred = [];
  for (const entry of thread._archived_queue || []) {
    if (entry.state !== 'uncertain' || entry.terminal_transferred || !entry.submit_id || !entry.session) continue;
    const admission = entry._typing_admission;
    let lookup;
    if (admission) {
      lookup = await transfers.queryAttempt(hub, admission);
      if (!transfers.exactReceipt(admission, lookup)) continue;
    } else {
      try { lookup = await leadInput.queryReceipt(hub, thread, { name: entry.session }, entry.submit_id); } catch { continue; }
    }
    if (lookup?.terminal_transferred === true && lookup.id === entry.submit_id) { transferred.push(entry.id); continue; }
    if (admission && transfers.needsHold(admission, lookup)) continue;
    const disp = lookup?.disposition;
    const state = disp === 'accepted' ? 'delivered' : (disp === 'absent' || (disp === 'no_effect' && lookup.permanent === true)) ? 'unsent' : null;
    if (state) settled.push([entry.id, state]);
  }
  if (!settled.length && !transferred.length) return;
  await hub.updateThread(id, (t) => {
    for (const entryId of transferred) {
      const entry = (t._archived_queue || []).find(item => item.id === entryId);
      if (entry && !entry.terminal_transferred) { entry.terminal_transferred = true; entry.v = (entry.v || 0) + 1; }
    }
    for (const [entryId, state] of settled) {
      const entry = (t._archived_queue || []).find((item) => item.id === entryId);
      if (entry) settleEntry(entry, state);
    }
  });
}

// The thread's own checkout as the Archive left it: retained (not yet removed, or kept with a
// reason) or known removed. Only the thread's own recorded worktree counts.
function checkoutState(thread) {
  const op = operationOf(thread);
  const own = thread?.worktree;
  if (!op || !own) return { state: 'none' };
  const result = (op.worktrees || []).find((item) => [item?.worktree, item?.path].includes(own));
  if (result?.removed === true || (op.machine_complete && !result)) return { state: 'removed' };
  return { state: 'retained', path: own };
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
    // An admitted DELETE can still be in transport. The machine drains it as well if the
    // connection is lost, so the hub can release this wait when the transport settles.
    if (hub.archiveCleanup?.get(id)?.size) return null;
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
      if (Object.values(thread.private_secret_admissions || {}).some((a) => secrets.ACTIVE_STATES.has(a.state))) {
        pending.push({ code: 'private_secret', message: 'A private secret request is still being cancelled.' });
      }
    }
  } catch { pending.push({ code: 'private_secret', message: 'A private secret request could not be cancelled yet.' }); }
  return pending;
}

const SUDO_TERMINAL_STATES = new Set(['ran', 'declined', 'expired', 'failed']);

function sudoRequests(thread) {
  const active = [];
  const settled = [];
  for (const [requestId, cardId] of Object.entries(thread.sudo_index || {})) {
    const card = (thread.cards || []).find((c) => c.id === cardId);
    if (card && SUDO_TERMINAL_STATES.has(card.state)) {
      settled.push(requestId);
      continue;
    }
    active.push({ request_id: requestId, ...(cardId ? { card_id: cardId } : {}), ...(card?.session ? { session: card.session } : {}) });
  }
  return { active: active.slice(0, 200), settled: settled.slice(0, 200) };
}

function stepBody(thread, op, step) {
  const sudo = sudoRequests(thread);
  return {
    thread_id: thread.id,
    operation_id: op.operation_id,
    incarnation: op.incarnation,
    step,
    keep: op.keep,
    ...(op.aside_turn_ids.length ? { aside_turn_ids: op.aside_turn_ids } : {}),
    ...(op.cancel_attempts.length ? { cancel_attempts: op.cancel_attempts } : {}),
    ...(sudo.active.length ? { sudo_requests: sudo.active } : {}),
    ...(sudo.settled.length ? { settled_sudo_requests: sudo.settled } : {}),
  };
}

async function callStep(hub, thread, op, step) {
  const reply = await hub.call(thread.machine, '/v1/archive-confirmed', 'POST', stepBody(thread, op, step), 30_000);
  return reply;
}

async function applyReceipt(hub, id, opId, receipt, step, localPending) {
  return mutate(hub, id, (thread, op) => {
    if (op.operation_id !== opId || op.complete) return false;
    if (receipt.revision < op.receipt_rev) {
      backoff(hub, op);
      return false;
    }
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
    // Absent from an older machine's receipt.
    if (receipt.copies) op.copies = copyList(receipt.copies);
    op.last_confirmed = iso(hub);
    if (step === 'preserve' && !receipt.complete) op.released = true;
    if (receipt.complete) { op.released = true; op.machine_complete = true; }
    op.machine_pending = clip(receipt.pending);
    op.machine_attention = clip(receipt.attention);
    if (!receipt.complete || localPending.length) {
      setState(op, { pending: [...localPending, ...op.machine_pending], attention: op.machine_attention });
      backoff(hub, op);
    }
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
    thread.archive = { archived: true, confirmed: true, kept: op.worktrees, kept_uploads: op.kept_files, stopped_sessions: op.stopped_sessions, ...(op.copies?.length ? { copies: op.copies } : {}) };
    thread.kept_files = op.kept_files.slice();
    thread.pending_cancels = asList(thread.pending_cancels).filter(turn => !op.aside_turn_ids.includes(turn));
    for (const card of thread.cards || []) if (card.kind === 'command' && !card.replaced && card.state === 'starting') card.state = 'declined';
    require('./planning.js').closeAll(thread, 'cancelled');
    if (op.cancel_attempts.length) require('./succession.js').finishArchiveCancellation(thread, op.cancel_attempts);
    for (const session of thread.sessions || []) { session.live = false; session.ended_at ||= iso(hub); }
    require('./sessions.js').refreshProjectTools(thread);
    require('./peer-log.js').dropHeld(thread);
  });
}

async function ownership(hub, id, legacyDrained) {
  return require('./handoff-ops.js').archiveOwnership(hub, await hub.thread(id), { legacyDrained });
}

async function archivePlanStatus(hub, thread) {
  const documents = require('./documents.js');
  if (!documents.validSlug(thread.slug)) return null;
  const remotePlan = require('./remote-plan.js');
  const remote = await remotePlan.isRemote(hub, thread);
  const worktree = primaryRepo(thread).worktree;
  if (!worktree) return null;
  let content;
  if (remote) {
    const reply = await remotePlan.call(hub, thread, 'read-worktree-plan', { slug: thread.slug, worktree });
    content = reply?.content;
  }
  else {
    const file = await documents.retainedFile(worktree, thread.slug, ['PLAN.md']);
    if (!file) return null;
    content = await fs.readFile(file, 'utf8');
  }
  return typeof content === 'string' ? content.match(/^status:\s*([^\s#]+)/m)?.[1] || null : null;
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
  await reconcileQueue(hub, id).catch(() => {});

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
  const beforePreserve = await hub.thread(id);
  const reread = operationOf(beforePreserve);
  if (!reread || reread.operation_id !== opId || reread.complete) return null;
  let spilled = [];
  if (beforePreserve.sent_spilled) {
    try { spilled = await hub.readSent(beforePreserve); }
    catch {
      await mutate(hub, id, (t, o) => {
        if (o.operation_id !== opId || o.complete) return;
        setState(o, { pending: [{ code: 'upload_references', message: 'Reading attachment references before preserving uploads.' }] });
        backoff(hub, o);
      });
      return null;
    }
  }
  const observedStatus = await archivePlanStatus(hub, beforePreserve).catch(() => null);
  const prepared = await mutate(hub, id, (t, o) => {
    if (o.operation_id !== opId || o.complete) return false;
    o.keep = union(o.keep, uploadReferences(t, [...spilled, ...asList(t.sent), ...asList(t._archived_queue)]));
    const currentRepo = primaryRepo(t);
    const observedRepo = primaryRepo(beforePreserve);
    if (observedStatus && t.machine === beforePreserve.machine && t.slug === beforePreserve.slug
      && currentRepo.path === observedRepo.path && currentRepo.worktree === observedRepo.worktree) {
      o.last_plan_status = observedStatus;
      t.last_status = observedStatus;
    }
    return true;
  });
  if (!prepared) return null;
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
  // Durable mark made before the machine can start removing anything: from here the hub no longer
  // claims an upload is readable unless a receipt proves it was kept.
  if (name === 'preserve' && !op.preserve_started) await mutate(hub, id, (t, o) => { if (o.operation_id === opId) o.preserve_started = true; });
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
  return await applyReceipt(hub, id, opId, receipt, name, localPending) ? { receipt } : null;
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
  PROTOCOL, advance, checkoutState, closed, closedNow, confirm, copiesContext, dispatchPrepared, freshThread, incarnationOf, lateEvidence, legacyReply, operationOf, protectArchive,
  dispatchCleanup, dispatchRestartCleanup, provenUnsent, publicArchive, publicQueue, publicStatus, queuedUserEntries, refuse, reopen, schedule, tick, trackLegacy, unfinished, warnings, whileOpen, withAdmission,
};
