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
  if (leadInput.isPermanentNoEffect(entry._lead_input) || entry._lead_input?.state === 'unsent') return false;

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

  const enrolled = entry._lead_input?.protocol === 'enrolled' || lead._lead_input_enrollment?.state === 'committed';
  if (enrolled) {
    let lookup;
    try {
      lookup = await leadInput.queryReceipt(hub, thread, lead, entry.submit_id);
    } catch {
      return false;
    }
    return Boolean(
      lookup
      && lookup.disposition === 'accepted'
      && lookup.terminal_transferred !== true
      && (!lookup.id || lookup.id === entry.submit_id),
    );
  }

  let sub;
  try {
    sub = await leadRecovery.querySubmission(hub, thread, lead, entry.submit_id);
  } catch {
    return false;
  }
  return Boolean(
    sub
    && sub.terminal_transferred !== true
    && (!sub.id || sub.id === entry.submit_id)
    && (sub.state === 'running' || sub.state === 'done' || sub.state === 'aborted'),
  );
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
  let text = entry?.text;
  if (entry?.text_ref) {
    if (typeof hub?.state?.readSentBody === 'function') {
      text = await hub.state.readSentBody(thread.id, entry);
    } else if (typeof hub?.readSentBody === 'function') {
      text = await hub.readSentBody(thread.id, entry);
    }
  }
  return typeof text === 'string' ? text : '';
}

async function collectAcceptedRecords(hub, thread) {
  if (!thread || typeof thread !== 'object') throw appError(404, 'thread not found');
  if (!thread.project_lead) return [];

  const spilled = await readSpilledSent(hub, thread);
  const inline = Array.isArray(thread.sent) ? thread.sent : [];
  const byId = new Map();

  const addRecord = (entry) => {
    if (!entry || entry.source !== 'user') return;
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
      if (await isAcceptedQueueEntry(hub, thread, liveLead, entry)) {
        addRecord(entry);
      }
    }
  }

  return [...byId.values()].sort(compareDesc);
}

async function callResolveUploads(hub, thread, files) {
  if (typeof hub?.client?.passThrough === 'function') {
    return hub.client.passThrough(thread.machine, '/v1/uploads/resolve', 'POST', {
      thread_id: thread.id,
      files,
    });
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

async function resolveFilesForListing(hub, thread, uniqueFiles) {
  const resolved = new Map();
  for (let i = 0; i < uniqueFiles.length; i += MAX_ATTACHMENTS) {
    const chunk = uniqueFiles.slice(i, i + MAX_ATTACHMENTS);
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

    if (batchError && !batchError.status) {
      const reason = `${thread.machine} isn't reachable.`;
      for (const file of chunk) resolved.set(file, { path: null, error: reason });
      continue;
    }

    if (batchResult?.status === 409) {
      const reason = batchResult.body?.error || 'thread is archiving';
      for (const file of chunk) resolved.set(file, { path: null, error: reason });
      continue;
    }

    for (const file of chunk) {
      try {
        const single = await callResolveUploads(hub, thread, [file]);
        const item = single?.status === 200 && Array.isArray(single.body?.files) ? single.body.files[0] : null;
        if (item && item.file === file && typeof item.path === 'string' && item.path) {
          resolved.set(file, { path: item.path, error: null });
        } else {
          resolved.set(file, { path: null, error: single?.body?.error || 'attachment unavailable' });
        }
      } catch (error) {
        resolved.set(file, { path: null, error: error?.status ? error.message : `${thread.machine} isn't reachable.` });
      }
    }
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
