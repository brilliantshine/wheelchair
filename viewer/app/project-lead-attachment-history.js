'use strict';

const path = require('node:path');
const { appError } = require('./state.js');
const { safeDisplayName } = require('./project-lead-attachments.js');
const { currentLiveLead } = require('./lead-recipient.js');
const leadInput = require('./lead-input.js');
const leadRecovery = require('./lead-recovery.js');
const transfers = require('./typing-transfers.js');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_ATTACHMENTS = 100;
const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;
const MAX_FALLBACK_CONCURRENCY = 8;
const MAX_FALLBACK_FILES = 400;

function compareString(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareDesc(a, b) {
  return compareString(b.order_at, a.order_at) || compareString(b.id, a.id);
}

function isValidStoredFile(file) {
  return typeof file === 'string' && file.length > 0 && path.basename(file) === file && file !== '.' && file !== '..';
}

function normalizeEntryAttachments(attachments) {
  if (!Array.isArray(attachments) || attachments.length === 0) return null;
  const out = [];
  for (const item of attachments) {
    if (!item || typeof item !== 'object') return null;
    if (typeof item.ref !== 'string' || !UUID_RE.test(item.ref)) return null;
    if (!isValidStoredFile(item.file)) return null;
    out.push({
      ref: item.ref,
      file: item.file,
      name: safeDisplayName(item.name, item.file),
    });
  }
  return out;
}

function entryId(entry) {
  if (!entry || typeof entry !== 'object') return '';
  for (const field of [entry.queue_id, entry.id, entry.submit_id, entry.at]) {
    if (typeof field === 'string' && field.length > 0) return field;
  }
  return '';
}

function decodeCursor(cursor, threadId) {
  if (cursor === undefined || cursor === null) return null;
  if (typeof cursor !== 'string' || !cursor) throw appError(400, 'invalid cursor');
  let parsed;
  try {
    parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw appError(400, 'invalid cursor');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw appError(400, 'invalid cursor');
  if (parsed.v !== 1 || typeof parsed.thread_id !== 'string' || typeof parsed.order_at !== 'string' || typeof parsed.id !== 'string' || !parsed.id) {
    throw appError(400, 'invalid cursor');
  }
  if (parsed.thread_id !== threadId) throw appError(400, 'invalid cursor');
  return { order_at: parsed.order_at, id: parsed.id };
}

function encodeCursor(threadId, item) {
  return Buffer.from(JSON.stringify({
    v: 1,
    thread_id: threadId,
    order_at: item.order_at,
    id: item.id,
  }), 'utf8').toString('base64url');
}

function sessionQueue(thread, session) {
  if (Array.isArray(session?.queue) && session.queue.length) return session.queue;
  const fromMap = thread?.queues?.[session?.name];
  return Array.isArray(fromMap) ? fromMap : (session?.queue || []);
}

async function isAcceptedQueueEntry(hub, thread, lead, entry) {
  if (!entry || entry.source !== 'user') return false;
  if (!normalizeEntryAttachments(entry.attachments)) return false;
  if (typeof entry.submit_id !== 'string' || !entry.submit_id) return false;
  const rec = entry._lead_input;
  if (leadInput.isPermanentNoEffect(rec) || rec?.state === 'unsent') return false;
  if (rec?.id && rec.id !== entry.submit_id) return false;
  if (rec?.entry_id && entry.id && rec.entry_id !== entry.id) return false;
  if (rec?.machine != null && rec.machine !== thread.machine) return false;
  if (rec?.session != null && rec.session !== lead.name) return false;
  const enrollment = lead._lead_input_enrollment;
  if (enrollment?.session != null && enrollment.session !== lead.name) return false;

  const admission = transfers.admittedAttempt(thread, lead, entry);
  if (admission) {
    let attempt;
    try {
      attempt = await transfers.queryAttempt(hub, admission);
    } catch {
      return false;
    }
    if (transfers.needsHold(admission, attempt) || attempt?.terminal_transferred === true) return false;
  }

  const enrolled = rec?.protocol !== 'legacy' && (rec?.protocol === 'enrolled' || enrollment?.state === 'committed');
  if (enrolled) {
    if (rec?.session_instance != null && lead.session_instance != null && rec.session_instance !== lead.session_instance) return false;
    if (enrollment?.session_instance != null && lead.session_instance != null && enrollment.session_instance !== lead.session_instance) return false;
    if (rec?.pane_generation != null && lead.pane_generation != null && rec.pane_generation !== lead.pane_generation) return false;
    if (enrollment?.pane_generation != null && lead.pane_generation != null && enrollment.pane_generation !== lead.pane_generation) return false;

    const expectedInstance = rec?.session_instance ?? lead.session_instance ?? enrollment?.session_instance ?? null;
    const expectedPaneGen = rec?.pane_generation ?? lead.pane_generation ?? enrollment?.pane_generation ?? null;
    const expectedAccount = rec?.account ?? (!lead.switching ? lead.account : null) ?? (!lead.switching ? enrollment?.account : null) ?? null;

    let lookup;
    try {
      lookup = await leadInput.queryReceipt(hub, thread, lead, entry.submit_id);
    } catch {
      return false;
    }
    if (!lookup || typeof lookup !== 'object') return false;
    if (lookup.protocol !== undefined && lookup.protocol !== 1) return false;
    if (lookup.id !== entry.submit_id) return false;
    if (lookup.disposition !== 'accepted' || lookup.terminal_transferred === true) return false;
    if (lookup.session != null && lookup.session !== lead.name) return false;
    if (enrollment?.id && lookup.enrollment_id != null && lookup.enrollment_id !== enrollment.id) return false;
    if (expectedInstance != null && lookup.session_instance !== expectedInstance) return false;
    if (expectedPaneGen != null && lookup.pane_generation !== expectedPaneGen) return false;
    if (expectedAccount != null && lookup.account != null && lookup.account !== expectedAccount) return false;
    if (!lead.switching && lead.account != null && lookup.account != null && lookup.account !== lead.account) return false;
    return true;
  }

  let sub;
  try {
    sub = await leadRecovery.querySubmission(hub, thread, lead, entry.submit_id);
  } catch {
    return false;
  }
  if (!sub || typeof sub !== 'object') return false;
  if (sub.terminal_transferred === true) return false;
  if (sub.id !== entry.submit_id) return false;
  if (sub.state !== 'running' && sub.state !== 'done' && sub.state !== 'aborted') return false;
  if (sub.session != null && sub.session !== lead.name) return false;
  const expectedInstance = rec?.session_instance ?? lead.session_instance ?? null;
  if (expectedInstance != null && sub.session_instance != null && sub.session_instance !== expectedInstance) return false;
  const expectedPaneGen = rec?.pane_generation ?? lead.pane_generation ?? null;
  if (expectedPaneGen != null && sub.pane_generation != null && sub.pane_generation !== expectedPaneGen) return false;
  return true;
}

async function readSpilledSent(hub, thread) {
  if (typeof hub?.readSent === 'function') {
    const res = await hub.readSent(thread);
    return Array.isArray(res) ? res : [];
  }
  if (typeof hub?.state?.readSent === 'function') {
    const res = await hub.state.readSent(thread.id);
    return Array.isArray(res) ? res : [];
  }
  return [];
}

async function readEntryBody(hub, thread, entry) {
  if (typeof entry?.raw_text === 'string') return entry.raw_text;
  if (entry?.text_ref) {
    let offloaded;
    if (typeof hub?.state?.readSentBody === 'function') {
      offloaded = await hub.state.readSentBody(thread.id, entry);
    } else if (typeof hub?.readSentBody === 'function') {
      offloaded = await hub.readSentBody(thread.id, entry);
    }
    if (typeof offloaded === 'string') return offloaded;
  }
  if (typeof entry?.visible_text === 'string') return entry.visible_text;
  return typeof entry?.text === 'string' ? entry.text : '';
}

async function collectAcceptedRecords(hub, thread) {
  if (!thread || typeof thread !== 'object') throw appError(404, 'thread not found');
  if (!thread.project_lead) return [];

  const spilled = await readSpilledSent(hub, thread);
  const inline = Array.isArray(thread.sent) ? thread.sent : [];
  const byId = new Map();
  const seenSubmitIds = new Set();

  const addRecord = (entry) => {
    if (!entry || entry.source !== 'user') return;
    if (typeof entry.submit_id === 'string' && entry.submit_id) {
      seenSubmitIds.add(entry.submit_id);
    }
    const attachments = normalizeEntryAttachments(entry.attachments);
    if (!attachments) return;
    const id = entryId(entry);
    if (!id) return;
    const order_at = typeof entry.at === 'string' ? entry.at : '';
    byId.set(id, { id, order_at, entry, attachments });
  };

  for (const entry of spilled) addRecord(entry);
  for (const entry of inline) addRecord(entry);

  const liveLead = currentLiveLead(thread);
  if (liveLead) {
    const queue = sessionQueue(thread, liveLead);
    for (const entry of queue) {
      const id = entryId(entry);
      if (!id || byId.has(id)) continue;
      if (typeof entry?.submit_id === 'string' && entry.submit_id && seenSubmitIds.has(entry.submit_id)) continue;
      if (await isAcceptedQueueEntry(hub, thread, liveLead, entry)) {
        addRecord(entry);
      }
    }
  }

  return [...byId.values()].sort(compareDesc);
}

async function callResolveUploads(hub, thread, files) {
  if (typeof hub?.client?.passThrough === 'function') {
    try {
      return await hub.client.passThrough(thread.machine, '/v1/uploads/resolve', 'POST', {
        thread_id: thread.id,
        files,
      });
    } catch (error) {
      if (error?.status) return { status: error.status, body: { error: error.message } };
      throw error;
    }
  }
  if (typeof hub?.call === 'function') {
    try {
      const body = await hub.call(thread.machine, '/v1/uploads/resolve', 'POST', {
        thread_id: thread.id,
        files,
      });
      return { status: 200, body };
    } catch (error) {
      if (error?.status) return { status: error.status, body: { error: error.message } };
      throw error;
    }
  }
  throw appError(502, `${thread.machine} isn't reachable.`);
}

async function resolveChunkPerFile(hub, thread, chunk, resolved, state) {
  let cursor = 0;
  let abortReason = null;
  const workerCount = Math.min(MAX_FALLBACK_CONCURRENCY, chunk.length);

  async function worker() {
    while (!abortReason) {
      const idx = cursor++;
      if (idx >= chunk.length) return;
      const file = chunk[idx];
      if (state.fallbackCalls >= MAX_FALLBACK_FILES) {
        resolved.set(file, { path: null, error: 'attachment unavailable' });
        continue;
      }
      state.fallbackCalls += 1;
      try {
        const single = await callResolveUploads(hub, thread, [file]);
        if (single?.status === 409) {
          abortReason = single.body?.error || 'thread is archiving';
          state.fatalError = abortReason;
          resolved.set(file, { path: null, error: abortReason });
          return;
        }
        if (single?.status >= 500) {
          abortReason = single.body?.error || 'attachment unavailable';
          state.fatalError = abortReason;
          resolved.set(file, { path: null, error: abortReason });
          return;
        }
        const item = single?.status === 200 && Array.isArray(single.body?.files) ? single.body.files[0] : null;
        if (item && item.file === file && typeof item.path === 'string' && item.path) {
          resolved.set(file, { path: item.path, error: null });
        } else {
          resolved.set(file, { path: null, error: single?.body?.error || 'attachment unavailable' });
        }
      } catch (error) {
        const reason = error?.status ? error.message : `${thread.machine} isn't reachable.`;
        if (!error?.status || error.status >= 500 || error.status === 409) {
          abortReason = reason;
          state.fatalError = reason;
        }
        resolved.set(file, { path: null, error: reason });
        if (abortReason) return;
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  if (abortReason) {
    for (const file of chunk) {
      if (!resolved.has(file)) resolved.set(file, { path: null, error: abortReason });
    }
  }
}

async function resolveFilesForListing(hub, thread, uniqueFiles) {
  const resolved = new Map();
  const state = { fallbackCalls: 0, fatalError: null };

  for (let i = 0; i < uniqueFiles.length; i += MAX_ATTACHMENTS) {
    const chunk = uniqueFiles.slice(i, i + MAX_ATTACHMENTS);
    if (state.fatalError) {
      for (const file of chunk) resolved.set(file, { path: null, error: state.fatalError });
      continue;
    }

    let batchResult = null;
    let batchError = null;
    try {
      batchResult = await callResolveUploads(hub, thread, chunk);
    } catch (error) {
      batchError = error;
    }

    if (
      batchResult
      && batchResult.status === 200
      && Array.isArray(batchResult.body?.files)
      && batchResult.body.files.length === chunk.length
      && batchResult.body.files.every((item, idx) => item && item.file === chunk[idx] && typeof item.path === 'string' && item.path)
    ) {
      for (let idx = 0; idx < chunk.length; idx++) {
        resolved.set(chunk[idx], { path: batchResult.body.files[idx].path, error: null });
      }
      continue;
    }

    if (batchError) {
      const reason = batchError.status ? batchError.message : `${thread.machine} isn't reachable.`;
      if (!batchError.status || batchError.status === 409 || batchError.status >= 500) {
        state.fatalError = reason;
      }
      for (const file of chunk) resolved.set(file, { path: null, error: reason });
      continue;
    }

    const status = batchResult?.status;
    if (status === 409) {
      const reason = batchResult.body?.error || 'thread is archiving';
      state.fatalError = reason;
      for (const file of chunk) resolved.set(file, { path: null, error: reason });
      continue;
    }

    // Only fall back to per-file resolution when the batch failed with not-found (404) or unsafe (422)
    // and contained multiple files; single-file and non-per-file failures already have their answer.
    if ((status === 404 || status === 422) && chunk.length > 1) {
      await resolveChunkPerFile(hub, thread, chunk, resolved, state);
      continue;
    }

    const reason = batchResult?.body?.error || 'attachment unavailable';
    if (status >= 500) state.fatalError = reason;
    for (const file of chunk) resolved.set(file, { path: null, error: reason });
  }
  return resolved;
}

async function listAttachmentMessages(hub, thread, cursor, options = {}) {
  if (!thread || typeof thread !== 'object') throw appError(404, 'thread not found');
  const boundary = decodeCursor(cursor, thread.id);
  let limit = options?.limit === undefined ? DEFAULT_PAGE_SIZE : options.limit;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
    throw appError(400, 'invalid limit');
  }
  if (!thread.project_lead) return { messages: [], next_cursor: null };

  const records = await collectAcceptedRecords(hub, thread);
  const eligible = boundary ? records.filter(item => compareDesc(item, boundary) > 0) : records;
  const page = eligible.slice(0, limit);

  const uniqueFiles = [...new Set(page.flatMap(item => item.attachments.map(att => att.file)))];
  const fileResolution = uniqueFiles.length ? await resolveFilesForListing(hub, thread, uniqueFiles) : new Map();

  const messages = await Promise.all(page.map(async (item) => {
    const text = await readEntryBody(hub, thread, item.entry);
    const attachments = item.attachments.map((att) => {
      const info = fileResolution.get(att.file);
      if (info && typeof info.path === 'string' && info.path) {
        return { ref: att.ref, file: att.file, name: att.name, path: info.path };
      }
      return {
        ref: att.ref,
        file: att.file,
        name: att.name,
        path: null,
        error: info?.error || 'attachment unavailable',
      };
    });
    return { id: item.id, text, attachments };
  }));

  const next_cursor = eligible.length > page.length && page.length > 0
    ? encodeCursor(thread.id, page[page.length - 1])
    : null;

  return { messages, next_cursor };
}

async function resolveSentAttachmentRefs(hub, thread, refs) {
  if (refs === undefined) return [];
  if (!Array.isArray(refs) || refs.length > MAX_ATTACHMENTS || refs.some(ref => typeof ref !== 'string' || !UUID_RE.test(ref))) {
    throw appError(400, 'invalid attachment references');
  }
  if (!refs.length) return [];
  if (!thread || typeof thread !== 'object') throw appError(404, 'thread not found');
  if (!thread.project_lead) throw appError(400, 'attachment reference not found');

  const records = await collectAcceptedRecords(hub, thread);
  const byRef = new Map();
  for (const record of records) {
    for (const att of record.attachments) {
      if (!byRef.has(att.ref)) byRef.set(att.ref, att);
    }
  }

  const ordered = refs.map((ref) => {
    const found = byRef.get(ref);
    if (!found) throw appError(400, 'attachment reference not found');
    return found;
  });

  let result;
  try {
    result = await callResolveUploads(hub, thread, ordered.map(entry => entry.file));
  } catch (error) {
    if (error?.status) throw error;
    throw appError(502, `${thread.machine} isn't reachable.`);
  }

  if (result.status === 409) {
    throw appError(409, result.body?.error || 'thread is archiving');
  }
  if (result.status >= 500) {
    throw appError(502, result.body?.error || `${thread.machine} isn't reachable.`);
  }
  if (
    result.status !== 200
    || !Array.isArray(result.body?.files)
    || result.body.files.length !== ordered.length
    || result.body.files.some((item, i) => !item || item.file !== ordered[i].file || typeof item.path !== 'string' || !item.path)
  ) {
    throw appError(400, result.body?.error || 'attachment unavailable');
  }

  return ordered.map((entry, i) => ({
    ref: entry.ref,
    file: entry.file,
    name: safeDisplayName(entry.name, entry.file),
    path: result.body.files[i].path,
  }));
}

module.exports = {
  listAttachmentMessages,
  resolveSentAttachmentRefs,
};
