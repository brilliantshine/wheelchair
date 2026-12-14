'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const { appError } = require('./state.js');
const { special } = require('./assistant.js');
const archiveConfirmed = require('./archive-confirmed.js');
const { enforcePairLimit, pairLimitState, recordPeerMessage } = require('./assistant-actions.js');

const DEFAULT_PAGE_SIZE = 20;
const MAX_OPERATION_KEY_LENGTH = 256;
const MAX_HANDOFF_FILES = 100;
const PERMANENT_REFUSAL_STATUSES = new Set([403, 404, 409, 422]);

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

function requireActiveTargetLead(hub, target) {
  if (!target) throw appError(404, 'thread not found');
  require('./handoff.js').refuseFrozen(hub, target);
  if (target.archived || archiveConfirmed.closed(target)) throw appError(409, 'this thread is archived');
  const targetLead = require('./lead-recipient.js').currentLiveLead(target);
  if (!targetLead || ['waiting', 'pending'].includes(targetLead.status)) throw appError(409, 'that thread has no live lead; restart it first');
  return targetLead;
}

function findMatchingTargetReceipt(targetSnap, sourceId, op) {
  if (!targetSnap || !op?.operation_id || !op?.operation_key) return null;
  const receipt = targetSnap.project_lead_handoff_receipts?.[op.operation_id];
  if (!receipt || typeof receipt !== 'object') return null;
  if (receipt.operation_id !== op.operation_id) return null;
  if (receipt.source_thread !== sourceId) return null;
  if (receipt.operation_key !== op.operation_key) return null;
  return receipt;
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

function publicHandoffEntry(op) {
  return {
    operation_key: op.operation_key,
    thread: op.thread,
    text: op.text,
    attachment_refs: [...(op.attachment_refs || [])],
    created_at: op.created_at,
    status: op.status,
    ...(op.status === 'accepted' && op.receipt ? { receipt: structuredClone(op.receipt) } : {}),
    ...(op.status === 'failed' && op.error ? { error: op.error } : {}),
  };
}

async function listHandoffs(hub, source, cursor, { pageSize = DEFAULT_PAGE_SIZE } = {}) {
  const freshSource = (await snapshotOrNull(hub, source.id)) || source;
  const ordered = [...(freshSource?.project_lead_handoffs || [])].reverse();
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

  const targetCache = new Map();
  const handoffs = [];
  for (const op of slice) {
    if (op.status === 'pending' && op.thread && op.operation_id && op.operation_key) {
      let targetSnap;
      if (targetCache.has(op.thread)) {
        targetSnap = targetCache.get(op.thread);
      } else {
        targetSnap = await snapshotOrNull(hub, op.thread);
        targetCache.set(op.thread, targetSnap);
      }
      const journalReceipt = findMatchingTargetReceipt(targetSnap, freshSource.id, op);
      if (journalReceipt) {
        handoffs.push(publicHandoffEntry({
          ...op,
          status: 'accepted',
          receipt: buildReceipt(op, journalReceipt),
        }));
        continue;
      }
    }
    handoffs.push(publicHandoffEntry(op));
  }

  return {
    handoffs,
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

function reservationTimestamp(item) {
  return Date.parse(item?.reserved_at || item?.created_at);
}

function isReservationActive(item, source, now = Date.now()) {
  if (!item || item.status !== 'pending' || item.peer_log_recorded) return false;
  const { PAIR_WINDOW_MS } = require('./peer-log.js');
  const since = Date.parse(source?.user_at) || 0;
  const cutoff = now - PAIR_WINDOW_MS;
  const at = reservationTimestamp(item);
  return Number.isFinite(at) && at > since && at > cutoff;
}

function countPendingReservations(source, targetId, { excludeOperationKey, now = Date.now() } = {}) {
  return (source?.project_lead_handoffs || []).filter((item) => {
    if (!item || item.thread !== targetId) return false;
    if (excludeOperationKey !== undefined && item.operation_key === excludeOperationKey) return false;
    return isReservationActive(item, source, now);
  }).length;
}

async function ensurePendingReservation(hub, sourceId, op) {
  let accepted = null;
  let failed = null;
  await hub.withThread(sourceId, async () => {
    const currentSource = await hub.thread(sourceId);
    const freshOp = (currentSource.project_lead_handoffs || []).find(item => item.operation_key === op.operation_key);
    if (!freshOp) throw Object.assign(appError(409, 'handoff operation missing'), { keepPending: true });
    if (freshOp.status === 'accepted' && freshOp.receipt) {
      accepted = { ok: true, ...structuredClone(freshOp.receipt) };
      return;
    }
    if (freshOp.status === 'failed') {
      failed = structuredClone(freshOp);
      return;
    }
    const now = Date.now();
    const otherReserved = countPendingReservations(currentSource, freshOp.thread, {
      excludeOperationKey: freshOp.operation_key,
      now,
    });
    await enforcePairLimit(hub, currentSource, freshOp.thread, {
      reservedCount: otherReserved,
      keepPending: true,
      now,
    });
    const { PAIR_WINDOW_MS } = require('./peer-log.js');
    const reservedAt = reservationTimestamp(freshOp);
    if (!isReservationActive(freshOp, currentSource, now) || now - reservedAt >= PAIR_WINDOW_MS - 60_000) {
      freshOp.reserved_at = new Date(now).toISOString();
      await hub.save(currentSource);
      op.reserved_at = freshOp.reserved_at;
    }
  });
  if (accepted) return accepted;
  if (failed) {
    const checkTarget = await snapshotOrNull(hub, failed.thread);
    const recoveredReceipt = findMatchingTargetReceipt(checkTarget, sourceId, failed);
    if (recoveredReceipt) {
      const receipt = buildReceipt(failed, recoveredReceipt);
      await markSourceAccepted(hub, sourceId, failed.operation_key, receipt, recoveredReceipt);
      return { ok: true, ...receipt };
    }
    throw Object.assign(appError(failed.error_status || 409, failed.error || 'handoff failed'), { keepPending: true });
  }
  return null;
}

async function markSourceAccepted(hub, sourceId, operationKey, receipt, journalReceipt) {
  await hub.withThread(sourceId, async () => {
    const freshSource = await hub.thread(sourceId);
    const freshOp = (freshSource.project_lead_handoffs || []).find(item => item.operation_key === operationKey);
    if (!freshOp) return;
    let changed = false;
    if (freshOp.status !== 'accepted') {
      freshOp.status = 'accepted';
      freshOp.receipt = structuredClone(receipt);
      delete freshOp.error;
      delete freshOp.error_status;
      changed = true;
    }
    if (!freshOp.peer_log_recorded) {
      const sessionName = journalReceipt?.session || '';
      const at = journalReceipt?.at || freshOp.created_at || new Date().toISOString();
      recordPeerMessage(freshSource, freshOp.thread, sessionName, freshOp.text, at);
      freshOp.peer_log_recorded = true;
      changed = true;
    }
    if (changed) await hub.save(freshSource);
  });
}

async function markSourceFailed(hub, sourceId, operationKey, error) {
  await hub.withThread(sourceId, async () => {
    const freshSource = await hub.thread(sourceId);
    const freshOp = (freshSource.project_lead_handoffs || []).find(item => item.operation_key === operationKey);
    if (freshOp && freshOp.status === 'pending') {
      freshOp.status = 'failed';
      freshOp.error_status = error.status;
      freshOp.error = error.message;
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
  attribution = 'project-lead',
  resolveSentAttachmentRefs,
  revalidateAuth,
  checkTargetScope,
  wake,
}) {
  validateHandoffInput(targetId, text, operationKey, attachmentRefs);
  const wakeTarget = wake || ((h, id, sessionName) => require('./sessions.js').wakeOrdinary(h, id, sessionName));

  return withOperationLock(hub, source.id, operationKey, async () => {
    let op;
    let isNewOp = false;
    let existingAccepted = null;
    let existingFailed = null;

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
        if (existing.status === 'failed') {
          existingFailed = structuredClone(existing);
          return;
        }
        op = structuredClone(existing);
        return;
      }

      const auth = await revalidateAuth(currentSource);
      const targetSnap = await snapshotOrNull(hub, targetId);
      await checkTargetScope(targetSnap, auth);
      requireActiveTargetLead(hub, targetSnap);
      if (await archiveConfirmed.closedNow(hub, targetId)) {
        throw appError(409, 'this thread is archived');
      }

      const reservedCount = countPendingReservations(currentSource, targetId);
      await enforcePairLimit(hub, currentSource, targetId, { reservedCount });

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
      currentSource.project_lead_handoffs = [...(currentSource.project_lead_handoffs || []), op];
      await hub.save(currentSource);
      isNewOp = true;
    });

    if (existingAccepted) return existingAccepted;

    if (existingFailed) {
      const checkTarget = await snapshotOrNull(hub, existingFailed.thread);
      const recoveredReceipt = findMatchingTargetReceipt(checkTarget, source.id, existingFailed);
      if (recoveredReceipt) {
        const receipt = buildReceipt(existingFailed, recoveredReceipt);
        await markSourceAccepted(hub, source.id, existingFailed.operation_key, receipt, recoveredReceipt);
        return { ok: true, ...receipt };
      }
      throw appError(existingFailed.error_status || 409, existingFailed.error || 'handoff failed');
    }

    // Recover accepted result from target journal before checking target state or copying.
    const preCheckTarget = await snapshotOrNull(hub, op.thread);
    const recoveredJournal = findMatchingTargetReceipt(preCheckTarget, source.id, op);
    if (recoveredJournal) {
      const receipt = buildReceipt(op, recoveredJournal);
      await markSourceAccepted(hub, source.id, op.operation_key, receipt, recoveredJournal);
      return { ok: true, ...receipt };
    }

    let journalReceipt = null;
    let newlyAdmitted = false;

    try {
      // Recheck current source rights, target scope, liveness, and archive/incarnation before longer machine copy.
      const preCopyAuth = await revalidateAuth();
      const targetBeforeCopy = await snapshotOrNull(hub, op.thread);
      await checkTargetScope(targetBeforeCopy, preCopyAuth);
      requireActiveTargetLead(hub, targetBeforeCopy);
      if (await archiveConfirmed.closedNow(hub, op.thread)) {
        throw appError(409, 'this thread is archived');
      }
      const expectedTargetIncarnation = archiveConfirmed.incarnationOf(targetBeforeCopy);

      if (!isNewOp) {
        const recoveredPreCopy = await ensurePendingReservation(hub, source.id, op);
        if (recoveredPreCopy) return recoveredPreCopy;
      }

      // Keep ordinary thread write locks unheld during the longer machine copy.
      const copyResult = await hub.call(preCopyAuth.source.machine, '/v1/uploads/handoff', 'POST', {
        source_thread_id: source.id,
        target_thread_id: op.thread,
        operation_id: op.operation_id,
        message: op.text,
        files: op.resolved_files.map(item => item.file),
      }, 30000);
      validateCopyResponse(copyResult, op.resolved_files.length);

      // Recover from target journal before rechecking source rate limit or acquiring target lock.
      const postCopyTarget = await snapshotOrNull(hub, op.thread);
      const postCopyReceipt = findMatchingTargetReceipt(postCopyTarget, source.id, op);
      if (postCopyReceipt) {
        journalReceipt = postCopyReceipt;
      } else {
        const recoveredBeforeResolve = await ensurePendingReservation(hub, source.id, op);
        if (recoveredBeforeResolve) return recoveredBeforeResolve;

        // Final admission under target write lock: recheck replay, incarnation/fence, archive,
        // target liveness, current source rights, target scope, rate limit, and actual destination files.
        await hub.withThread(op.thread, async () => {
          const target = await hub.thread(op.thread);
          const existingReceipt = findMatchingTargetReceipt(target, source.id, op);
          if (existingReceipt) {
            journalReceipt = existingReceipt;
            return;
          }
          if (special(target)) throw appError(403, 'that thread is in another project; ask your assistant');
          if (archiveConfirmed.incarnationOf(target) !== expectedTargetIncarnation) {
            throw appError(409, 'target thread was reopened');
          }
          const targetLead = requireActiveTargetLead(hub, target);
          if (await archiveConfirmed.closedNow(hub, target.id)) {
            throw appError(409, 'this thread is archived');
          }
          const finalAuth = await revalidateAuth();
          await checkTargetScope(target, finalAuth);

          const resolveResult = await hub.call(finalAuth.source.machine, '/v1/uploads/resolve', 'POST', {
            thread_id: op.thread,
            files: copyResult.files.map(item => item.file),
          }, 30000);
          validateResolveResponse(resolveResult, copyResult.files);

          const latestSource = (await snapshotOrNull(hub, source.id)) || finalAuth.source;
          const now = Date.now();
          const otherReserved = countPendingReservations(latestSource, op.thread, {
            excludeOperationKey: op.operation_key,
            now,
          });
          const limitState = pairLimitState(latestSource, op.thread, { reservedCount: otherReserved, now });
          if (limitState.committedLimited || limitState.reservedLimited) {
            throw Object.assign(appError(422, 'message limit reached: 20 messages within an hour'), {
              keepPending: true,
              recordPause: limitState.committedLimited && !limitState.paused,
            });
          }

          const structuredAttachments = op.resolved_files.map((orig, index) => ({
            ref: orig.ref,
            file: resolveResult.files[index].file,
            name: orig.name,
            path: resolveResult.files[index].path,
          }));

          let enqueuedItem;
          const marker = attribution === 'project-lead' ? '[wc:project-lead]' : '[wc:assistant]';
          await hub.enqueue(target, targetLead.name, `${marker} ${op.text}`, 'user', false, {
            save: false,
            deliver: false,
            onEnqueued: (item) => {
              item.attachments = structuredClone(structuredAttachments);
              item.attribution = attribution;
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
      }
    } catch (error) {
      if (error?.recordPause) {
        await hub.withThread(source.id, async () => {
          const currentSource = await hub.thread(source.id);
          const state = pairLimitState(currentSource, op.thread);
          if (state.committedLimited && !state.paused) {
            currentSource.peer_pauses ||= {};
            currentSource.peer_pauses[op.thread] = new Date().toISOString();
            await hub.save(currentSource);
          }
        }).catch(() => {});
      }
      if (PERMANENT_REFUSAL_STATUSES.has(error?.status) && !error?.keepPending) {
        const lateTarget = await snapshotOrNull(hub, op.thread).catch(() => null);
        const lateReceipt = findMatchingTargetReceipt(lateTarget, source.id, op);
        if (lateReceipt) {
          const receipt = buildReceipt(op, lateReceipt);
          await markSourceAccepted(hub, source.id, op.operation_key, receipt, lateReceipt);
          return { ok: true, ...receipt };
        }
        await markSourceFailed(hub, source.id, op.operation_key, error).catch(() => {});
      }
      throw error;
    }

    // Wake queue immediately after durable target save, independent of source status update.
    if (newlyAdmitted && journalReceipt?.session) {
      Promise.resolve(wakeTarget(hub, op.thread, journalReceipt.session)).catch(() => {});
    }

    const receipt = buildReceipt(op, journalReceipt);
    await markSourceAccepted(hub, source.id, op.operation_key, receipt, journalReceipt);

    return { ok: true, ...receipt };
  });
}

module.exports = {
  DEFAULT_PAGE_SIZE,
  countPendingReservations,
  listHandoffs,
  sendHandoff,
};
