'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { appError } = require('./state.js');
const { special } = require('./assistant.js');
const { enforcePairLimit, recordPeerMessage, requireActiveTargetLead } = require('./assistant-actions.js');

const DEFAULT_PAGE_SIZE = 20;
const MAX_OPERATION_KEY_LENGTH = 256;
const MAX_HANDOFF_FILES = 100;

const inflightLocks = new WeakMap();

function withOperationLock(hub, sourceId, operationKey, fn) {
  let map = inflightLocks.get(hub);
  if (!map) {
    map = new Map();
    inflightLocks.set(hub, map);
  }
  const lockKey = `${sourceId}\0${operationKey}`;
  const previous = map.get(lockKey) || Promise.resolve();
  const current = previous.catch(() => {}).then(fn);
  map.set(lockKey, current);
  return current.finally(() => {
    if (map.get(lockKey) === current) map.delete(lockKey);
  });
}

async function snapshotOrNull(hub, id) {
  try {
    return hub.threadSnapshot ? await hub.threadSnapshot(id) : await hub.thread(id);
  } catch (error) {
    if (error?.status === 404 || error?.status === 400) return null;
    throw error;
  }
}

function encodeCursor(operationKey) {
  return Buffer.from(JSON.stringify({ v: 1, key: operationKey }), 'utf8').toString('base64url');
}

function decodeCursor(cursor) {
  if (typeof cursor !== 'string' || !cursor) throw appError(400, 'invalid cursor');
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (!parsed || parsed.v !== 1 || typeof parsed.key !== 'string' || !parsed.key) throw new Error('invalid');
    return parsed.key;
  } catch {
    throw appError(400, 'invalid cursor');
  }
}

function publicHandoffEntry(op) {
  return {
    operation_key: op.operation_key,
    thread: op.thread,
    text: op.text,
    attachment_refs: [...(op.attachment_refs || [])],
    created_at: op.created_at,
    status: op.status,
    ...(op.status === 'accepted' && op.receipt ? { receipt: structuredClone(op.receipt) } : {}),
  };
}

async function listHandoffs(hub, source, cursor, { pageSize = DEFAULT_PAGE_SIZE } = {}) {
  const ordered = [...(source?.project_lead_handoffs || [])].reverse();
  let start = 0;
  if (cursor !== undefined && cursor !== null) {
    const key = decodeCursor(cursor);
    const index = ordered.findIndex(item => item.operation_key === key);
    if (index === -1) throw appError(400, 'invalid cursor');
    start = index + 1;
  }
  const limit = Number.isInteger(pageSize) && pageSize > 0 ? pageSize : DEFAULT_PAGE_SIZE;
  const slice = ordered.slice(start, start + limit);
  const next_cursor = start + slice.length < ordered.length && slice.length > 0
    ? encodeCursor(slice[slice.length - 1].operation_key)
    : null;
  return {
    handoffs: slice.map(publicHandoffEntry),
    next_cursor,
  };
}

function validateHandoffInput(targetId, text, operationKey, attachmentRefs) {
  if (typeof targetId !== 'string' || !targetId.trim()) throw appError(400, 'thread is required');
  if (typeof text !== 'string' || !text.trim()) throw appError(400, 'text is required');
  if (typeof operationKey !== 'string' || !operationKey.trim() || operationKey.length > MAX_OPERATION_KEY_LENGTH || /[\r\n\0]/.test(operationKey)) {
    throw appError(400, 'operation_key is required');
  }
  if (!Array.isArray(attachmentRefs) || attachmentRefs.length === 0 || attachmentRefs.length > MAX_HANDOFF_FILES) {
    throw appError(400, 'attachment_refs must be a non-empty array');
  }
  for (const ref of attachmentRefs) {
    if (typeof ref !== 'string' || !ref.trim()) throw appError(400, 'attachment_refs must contain non-empty strings');
  }
}

function samePayload(op, targetId, text, attachmentRefs) {
  return op.thread === targetId
    && op.text === text
    && Array.isArray(op.attachment_refs)
    && op.attachment_refs.length === attachmentRefs.length
    && op.attachment_refs.every((ref, index) => ref === attachmentRefs[index]);
}

function isAbsoluteMachinePath(value) {
  return typeof value === 'string' && (path.isAbsolute(value) || /^[A-Za-z]:[\\/]/.test(value));
}

function validateCopyResponse(copyResult, expectedCount) {
  if (!copyResult || !Array.isArray(copyResult.files) || copyResult.files.length !== expectedCount) {
    throw appError(502, 'incomplete machine handoff response');
  }
  for (const item of copyResult.files) {
    if (!item || typeof item.file !== 'string' || !item.file || !isAbsoluteMachinePath(item.path)) {
      throw appError(502, 'invalid machine handoff response');
    }
  }
}

function validateResolveResponse(resolveResult, copiedFiles) {
  if (!resolveResult || !Array.isArray(resolveResult.files) || resolveResult.files.length !== copiedFiles.length) {
    throw appError(502, 'target upload resolution mismatch');
  }
  for (let i = 0; i < copiedFiles.length; i++) {
    const resolved = resolveResult.files[i];
    if (!resolved || resolved.file !== copiedFiles[i].file || resolved.path !== copiedFiles[i].path) {
      throw appError(502, 'target upload resolution mismatch');
    }
  }
}

function buildReceipt(op, journalReceipt) {
  return {
    queued: true,
    operation_key: op.operation_key,
    operation_id: op.operation_id,
    message_id: journalReceipt.message_id,
    at: journalReceipt.at,
    files: structuredClone(journalReceipt.files || []),
  };
}

async function markSourceAccepted(hub, sourceId, operationKey, receipt) {
  await hub.withThread(sourceId, async () => {
    const freshSource = await hub.thread(sourceId);
    const freshOp = (freshSource.project_lead_handoffs || []).find(item => item.operation_key === operationKey);
    if (freshOp && freshOp.status !== 'accepted') {
      freshOp.status = 'accepted';
      freshOp.receipt = structuredClone(receipt);
      await hub.save(freshSource);
    }
  });
}

async function sendHandoff(hub, {
  source,
  targetId,
  text,
  operationKey,
  attachmentRefs,
  policy,
  resolveSentAttachmentRefs,
  revalidateAuth,
  wake,
}) {
  validateHandoffInput(targetId, text, operationKey, attachmentRefs);
  const wakeTarget = wake || ((h, id, sessionName) => require('./sessions.js').wakeOrdinary(h, id, sessionName));

  return withOperationLock(hub, source.id, operationKey, async () => {
    let op;
    let existingAccepted = null;

    await hub.withThread(source.id, async () => {
      const currentSource = await hub.thread(source.id);
      const existing = (currentSource.project_lead_handoffs || []).find(item => item.operation_key === operationKey);
      if (existing) {
        if (!samePayload(existing, targetId, text, attachmentRefs)) {
          throw appError(409, 'handoff operation key already used with a different payload');
        }
        if (existing.status === 'accepted' && existing.receipt) {
          existingAccepted = { ok: true, ...structuredClone(existing.receipt) };
          return;
        }
        op = structuredClone(existing);
        return;
      }

      await policy.target(targetId);
      const targetSnap = await snapshotOrNull(hub, targetId);
      if (!targetSnap || special(targetSnap)) throw appError(404, 'thread not found');
      const targetLead = requireActiveTargetLead(hub, targetSnap);

      await enforcePairLimit(hub, currentSource, targetId);

      if (typeof resolveSentAttachmentRefs !== 'function') {
        throw appError(500, 'attachment reference resolver unavailable');
      }
      const resolved = await resolveSentAttachmentRefs(hub, currentSource, attachmentRefs);
      if (!Array.isArray(resolved) || resolved.length !== attachmentRefs.length) {
        throw appError(422, 'invalid attachment reference');
      }
      const resolvedFiles = resolved.map((item, index) => {
        if (!item || typeof item.file !== 'string' || !item.file.trim()) {
          throw appError(422, 'invalid attachment reference');
        }
        return {
          ref: typeof item.ref === 'string' && item.ref ? item.ref : attachmentRefs[index],
          file: item.file,
          name: typeof item.name === 'string' && item.name.trim() ? item.name : item.file,
        };
      });

      op = {
        operation_key: operationKey,
        operation_id: crypto.randomUUID(),
        thread: targetId,
        text,
        attachment_refs: [...attachmentRefs],
        resolved_files: resolvedFiles,
        created_at: new Date().toISOString(),
        status: 'pending',
      };
      recordPeerMessage(currentSource, targetId, targetLead.name, text);
      currentSource.project_lead_handoffs = [...(currentSource.project_lead_handoffs || []), op];
      await hub.save(currentSource);
    });

    if (existingAccepted) return existingAccepted;

    // Recover accepted result from target journal before attempting machine copy.
    const preCheckTarget = await snapshotOrNull(hub, op.thread);
    const recoveredJournal = preCheckTarget?.project_lead_handoff_receipts?.[op.operation_id];
    if (recoveredJournal) {
      const receipt = buildReceipt(op, recoveredJournal);
      await markSourceAccepted(hub, source.id, op.operation_key, receipt);
      return { ok: true, ...receipt };
    }

    // Revalidate authentication and current source/target scope before machine copy.
    await revalidateAuth();
    await policy.target(op.thread);
    const targetBeforeCopy = await snapshotOrNull(hub, op.thread);
    if (!targetBeforeCopy || special(targetBeforeCopy)) throw appError(404, 'thread not found');
    requireActiveTargetLead(hub, targetBeforeCopy);

    const copyResult = await hub.call(source.machine, '/v1/uploads/handoff', 'POST', {
      source_thread_id: source.id,
      target_thread_id: op.thread,
      operation_id: op.operation_id,
      message: op.text,
      files: op.resolved_files.map(item => item.file),
    }, 30000);
    validateCopyResponse(copyResult, op.resolved_files.length);

    const resolveResult = await hub.call(source.machine, '/v1/uploads/resolve', 'POST', {
      thread_id: op.thread,
      files: copyResult.files.map(item => item.file),
    }, 30000);
    validateResolveResponse(resolveResult, copyResult.files);

    const structuredAttachments = op.resolved_files.map((orig, index) => ({
      ref: orig.ref,
      file: copyResult.files[index].file,
      name: orig.name,
      path: copyResult.files[index].path,
    }));

    // Revalidate before taking target admission lock.
    await revalidateAuth();
    await policy.target(op.thread);

    let journalReceipt = null;
    let newlyAdmitted = false;

    await hub.withThread(op.thread, async () => {
      const target = await hub.thread(op.thread);
      const existingReceipt = target.project_lead_handoff_receipts?.[op.operation_id];
      if (existingReceipt) {
        journalReceipt = existingReceipt;
        return;
      }
      if (special(target)) throw appError(404, 'thread not found');
      const targetLead = requireActiveTargetLead(hub, target);
      if (await require('./archive-confirmed.js').closedNow(hub, target.id)) {
        throw appError(409, 'this thread is archived');
      }

      let enqueuedItem;
      const marker = policy.attribution === 'project-lead' ? '[wc:project-lead]' : '[wc:assistant]';
      await hub.enqueue(target, targetLead.name, `${marker} ${op.text}`, 'user', false, {
        save: false,
        deliver: false,
        onEnqueued: (item) => {
          item.attachments = structuredClone(structuredAttachments);
          item.attribution = policy.attribution || 'project-lead';
          item.raw_text = op.text;
          item.handoff_operation_id = op.operation_id;
          enqueuedItem = item;
        },
      });
      journalReceipt = {
        operation_id: op.operation_id,
        source_thread: source.id,
        operation_key: op.operation_key,
        message_id: enqueuedItem.id,
        session: targetLead.name,
        at: enqueuedItem.at,
        files: structuredClone(structuredAttachments),
      };
      target.project_lead_handoff_receipts ||= {};
      target.project_lead_handoff_receipts[op.operation_id] = journalReceipt;
      await hub.save(target);
      newlyAdmitted = true;
    });

    const receipt = buildReceipt(op, journalReceipt);
    await markSourceAccepted(hub, source.id, op.operation_key, receipt);

    if (newlyAdmitted && journalReceipt.session) {
      Promise.resolve(wakeTarget(hub, op.thread, journalReceipt.session)).catch(() => {});
    }

    return { ok: true, ...receipt };
  });
}

module.exports = {
  DEFAULT_PAGE_SIZE,
  listHandoffs,
  sendHandoff,
};
