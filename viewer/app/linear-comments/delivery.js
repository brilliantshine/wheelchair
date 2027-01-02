'use strict';

const crypto = require('node:crypto');
const settings = require('../settings');
const projectLead = require('../project-lead');
const handoff = require('../handoff');
const { Store } = require('./store');
const { isBoardCurrent, isCurrentIssueLink, ownsScope, captureScopeFence } = require('./scope');
const { isEligibleLiveLead, enqueueDelivery, parseProjectKey, projectLeadHoldReason } = require('./lifecycle');

const DELIVERY_FIRST_RETRY_MS = 5000;
const DELIVERY_MAX_RETRY_MS = 300000;

function hasExactQueuedRef(thread, leadName, ref) {
  if (!thread || !leadName || !ref) return false;
  const delivery = require('../linear-comment-delivery.js');
  const session = (thread.sessions || []).find(s => s.name === leadName);
  const queues = [session?.queue, thread.queues?.[leadName]].filter(Array.isArray);
  for (const queue of queues) {
    if (queue.some(entry => delivery.isLinearCommentEntry(entry) && entry.linear_comment_ref === ref)) {
      return true;
    }
  }
  return false;
}

function receiptFromLedger(thread, ref) {
  const delivery = require('../linear-comment-delivery.js');
  const ledgerEntry = thread?.[delivery.OFFER_LEDGER_FIELD]?.[ref] || null;
  return ledgerEntry
    ? { id: ledgerEntry.entry_id || null, queue_key: ledgerEntry.queue_key || null, at: ledgerEntry.at || null }
    : { queued: true };
}

// Tri-state contract for T3 session delivery:
// true = eligible, false = definitively stale/invalid, null = insufficient/temporarily unavailable.
async function canDeliver(router, thread, leadName, ref) {
  if (!router.store.loaded || router.store.unreadable) return null;
  if (!thread?.id || !leadName || typeof ref !== 'string' || !ref) return false;

  const threadVersion = router.store.getThreadVersion(thread.id);
  const settingsVersion = router.store.getSettingsVersion();
  let freshThread;
  try { freshThread = await router.hub.threadSnapshot(thread.id); }
  catch (error) { return error?.status === 404 ? false : null; }
  if (!freshThread || freshThread.archived || freshThread.handed_off) return false;
  if (handoff.unfinished(router.hub, freshThread)) return null;

  let record;
  try {
    record = await router.store.read(data => {
      if (!Object.hasOwn(data.refs, ref)) return { missingRef: true };
      const refMeta = data.refs[ref];
      if (!refMeta || typeof refMeta.workspace_id !== 'string' || typeof refMeta.comment_id !== 'string') {
        return { missingRef: true };
      }
      const ws = data.workspaces[refMeta.workspace_id];
      const rec = ws?.comments?.[refMeta.comment_id];
      if (!rec) return { missingRef: true };
      if (rec.status !== 'offered' || rec.route_retired || rec.revision !== refMeta.revision) return null;
      if (rec.active_offer?.ref !== ref || rec.active_offer?.offer_id !== refMeta.offer_id) return null;
      return {
        workspaceId: refMeta.workspace_id,
        projectKey: refMeta.project_key,
        role: refMeta.role,
        issue_id: rec.issue_id,
        owner: { ...rec.owner },
        mention_verified: rec.mention_verified,
        handed_off_from_project: rec.handed_off_from_project,
        authorityVersion: router.store.getAuthorityVersion(refMeta.workspace_id),
        account_person_id: rec.account_person_id || null,
        recipient_thread_id: rec.active_offer.recipient_thread_id,
        recipient_lead: rec.active_offer.recipient_lead,
        recipient_instance: rec.active_offer.recipient_instance ?? null,
      };
    });
  } catch { return null; }
  if (!record || record.missingRef) return false;

  const { workspaceId, projectKey, role } = record;
  const scopeCurrent = captureScopeFence(router, workspaceId, record.issue_id);
  if (!router.hub.linear.projects.readable()) return null;
  if (!router.hub.linear.projects.uses(projectKey, workspaceId)) return false;
  if (record.owner.role !== role || record.owner.project_key !== projectKey) return false;
  if (record.recipient_thread_id !== freshThread.id || record.recipient_lead !== leadName) return false;

  const live = isEligibleLiveLead(freshThread, leadName, {
    sessionInstance: record.recipient_instance,
    allowStarting: true,
  });
  if (!live) return false;

  const workspace = router.hub.linear.items.get(workspaceId);
  if (!workspace || workspace.signin?.storageUnreadable?.()) return null;
  const signinRecord = workspace.signin?.record;
  if (workspace.signin?.signingOut || signinRecord?.signing_out || signinRecord?.ended) return false;
  if (!signinRecord) return null;
  if (signinRecord.cleaning_owner) {
    return record.account_person_id && signinRecord.person?.id !== record.account_person_id ? false : null;
  }
  const activeOwner = workspace.signin?.owner?.();
  if (!activeOwner || activeOwner.workspace_id !== workspaceId || !workspace.signin?.working?.()) return null;
  if (record.account_person_id && record.account_person_id !== activeOwner.person_id) return false;

  let value, boardEntry;
  try {
    value = await settings.load(router.hub);
    boardEntry = await router.hub.linearBoard.store.get(projectKey);
  } catch { return null; }
  if (!isBoardCurrent(boardEntry, router.hub, value, projectKey, workspaceId, activeOwner.person_id)) return false;

  if (role === 'thread') {
    if (freshThread.project_lead || freshThread.id !== record.owner.thread_id) return false;
    if (value.project_leads === 'on' && record.mention_verified && !record.handed_off_from_project) return false;
    if (!isCurrentIssueLink(freshThread, boardEntry.links?.[freshThread.id], record.issue_id)) return false;
  } else if (role === 'project') {
    if (!freshThread.project_lead || value.project_leads !== 'on') return false;
    if (projectLeadHoldReason(freshThread)) return null;
    let canonical;
    try { canonical = await settings.canonicalMachine(router.hub, freshThread.machine); }
    catch { return null; }
    if (settings.projectKey(canonical, freshThread.project) !== projectKey) return false;
    if (record.owner.thread_id && freshThread.id !== record.owner.thread_id) return false;
    if (projectLead.eligibility(freshThread, value, canonical, router.hub.removingProjects)) return false;
  } else {
    return false;
  }

  try {
    const handle = role === 'project' ? await router.hub.linear.forProject(parseProjectKey(projectKey)) : null;
    const owns = await ownsScope(router.hub, workspaceId, record.owner, record.issue_id, handle, activeOwner.person_id);
    const current = workspace.signin?.owner?.();
    if (threadVersion !== router.store.getThreadVersion(thread.id) ||
        settingsVersion !== router.store.getSettingsVersion() || !scopeCurrent() ||
        record.authorityVersion !== router.store.getAuthorityVersion(workspaceId) ||
        current?.person_id !== activeOwner.person_id || !workspace.signin?.working?.()) return null;
    return owns;
  } catch (error) {
    return error?.kind === 'not-found' ? false : null;
  }
}

async function deliverOffer(router, workspaceId, commentId, expectedOfferId, { force = false } = {}) {
  const now = router.hub.now();
  let offer;
  try {
    offer = await router.store.read(data => {
      const rec = data.workspaces[workspaceId]?.comments?.[commentId];
      if (!rec || rec.status !== 'offered' || rec.route_retired) return null;
      if (!rec.active_offer || rec.active_offer.offer_id !== expectedOfferId) return null;
      if (rec.active_offer.delivery_state === 'enqueued') return { alreadyEnqueued: true };
      if (!force && (rec.active_offer.next_retry_at || 0) > now) return { waiting: true };
      return structuredClone(rec.active_offer);
    });
  } catch (error) {
    return { ok: false, failed: true, error: error.message };
  }
  if (!offer) return { ok: false, stale: true };
  if (offer.alreadyEnqueued) return { ok: true, alreadyEnqueued: true };
  if (offer.waiting) return { ok: false, waiting: true };

  // Acquire the thread lock strictly outside router.store.queue to match consumer lock order
  // (hub.withThread -> router.store.read) and prevent overwriting concurrent thread saves/handoffs.
  const outcome = await router.hub.withThread(offer.recipient_thread_id, async () => {
    let currentThread;
    try { currentThread = await router.hub.thread(offer.recipient_thread_id); }
    catch (error) {
      return error?.status === 404
        ? { ok: false, stale: true }
        : { ok: false, waiting: true, indeterminate: true };
    }
    const verdict = await canDeliver(router, currentThread, offer.recipient_lead, offer.ref);
    if (verdict !== true) {
      return verdict === false
        ? { ok: false, stale: true }
        : { ok: false, waiting: true, indeterminate: true };
    }
    const lead = isEligibleLiveLead(currentThread, offer.recipient_lead, {
      sessionInstance: offer.recipient_instance ?? null,
      allowStarting: true,
    });
    if (!lead) return { ok: false, stale: true };

    const delivery = require('../linear-comment-delivery.js');
    // Coalesce replays using T3's durable private offer receipt or an exact internal queue entry.
    if (delivery.hasOffered(currentThread, lead, offer.ref, expectedOfferId)
        || hasExactQueuedRef(currentThread, lead.name, offer.ref)) {
      return { ok: true, deduplicated: true, deliveryReceipt: receiptFromLedger(currentThread, offer.ref) };
    }

    let target;
    try {
      target = await enqueueDelivery(router.hub, currentThread, lead, offer.ref, { offer: expectedOfferId });
    } catch (error) {
      const saved = await router.hub.threadSnapshot(currentThread.id).catch(() => null);
      if (saved && delivery.hasOffered(saved, lead, offer.ref, expectedOfferId)) {
        return { ok: true, deduplicated: true, deliveryReceipt: receiptFromLedger(saved, offer.ref) };
      }
      return { ok: false, failed: true, error: error?.message || 'enqueue failed' };
    }
    if (!target) return { ok: false, stale: true };
    return { ok: true, receipt: target, deliveryReceipt: receiptFromLedger(currentThread, offer.ref) };
  });

  if (outcome.ok) {
    await router.store.mutate(tx => {
      const rec = tx.workspace(workspaceId).comments[commentId];
      if (!rec || rec.active_offer?.offer_id !== expectedOfferId) return Store.NO_CHANGE;
      rec.active_offer.delivery_state = 'enqueued';
      rec.active_offer.enqueued_at = new Date(router.hub.now()).toISOString();
      rec.active_offer.last_error = null;
      rec.active_offer.delivery_receipt = outcome.deliveryReceipt;
      return true;
    });
    return outcome.deduplicated ? { ok: true, deduplicated: true } : { ok: true, receipt: outcome.receipt };
  }

  if (outcome.failed) {
    const failedAt = router.hub.now();
    const attempts = (offer.delivery_attempts || 0) + 1;
    const delay = Math.min(DELIVERY_FIRST_RETRY_MS * (2 ** (attempts - 1)), DELIVERY_MAX_RETRY_MS);
    await router.store.mutate(tx => {
      const rec = tx.workspace(workspaceId).comments[commentId];
      if (!rec || rec.active_offer?.offer_id !== expectedOfferId) return Store.NO_CHANGE;
      rec.active_offer.delivery_state = 'failed';
      rec.active_offer.delivery_attempts = attempts;
      rec.active_offer.next_retry_at = failedAt + delay;
      rec.active_offer.last_error = String(outcome.error || 'enqueue failed').slice(0, 200);
      return true;
    }).catch(() => {});
    return { ok: false, failed: true, error: outcome.error };
  }

  return outcome;
}

async function offerTo(router, workspaceId, commentId, revision, projectKey, role, thread, lead) {
  const { committed, result } = await router.store.mutate(tx => {
    const ws = tx.workspace(workspaceId);
    const rec = ws.comments[commentId];
    if (!rec || rec.status === 'posted' || rec.status === 'closed' || rec.status === 'claimed' || rec.route_retired) return Store.NO_CHANGE;
    if (rec.revision !== revision) return Store.NO_CHANGE;
    if (rec.declined_revision && rec.declined_revision === revision) return Store.NO_CHANGE;
    const sameRecipient = rec.status === 'offered' &&
      rec.active_offer &&
      rec.active_offer.revision === revision &&
      rec.active_offer.recipient_thread_id === thread.id &&
      rec.active_offer.recipient_lead === lead.name &&
      (rec.active_offer.recipient_instance ?? null) === (lead.session_instance ?? null);
    if (sameRecipient) {
      if (rec.active_offer.delivery_state === 'enqueued') return Store.NO_CHANGE;
      return { offerId: rec.active_offer.offer_id, retry: true };
    }
    const offerId = crypto.randomUUID();
    rec.owner = { role, project_key: projectKey, thread_id: thread.id };
    rec.status = 'offered';
    delete rec.hold_reason;
    tx.dropRefsFor(workspaceId, commentId);
    const ref = tx.issueRef({
      workspace_id: workspaceId,
      comment_id: commentId,
      revision,
      offer_id: offerId,
      project_key: projectKey,
      role,
      thread_id: thread.id,
    });
    rec.active_offer = {
      offer_id: offerId,
      ref,
      revision,
      recipient_thread_id: thread.id,
      recipient_lead: lead.name,
      recipient_instance: lead.session_instance ?? null,
      delivery_state: 'pending',
      delivery_attempts: 0,
      next_retry_at: 0,
      last_error: null,
      delivery_receipt: null,
      enqueued_at: null,
      at: new Date(router.hub.now()).toISOString(),
    };
    tx.bumpFence(workspaceId, commentId);
    tx.bumpAuthority(workspaceId);
    return { offerId, retry: false };
  });
  if (!committed || !result) return { ok: false, skipped: true };
  return deliverOffer(router, workspaceId, commentId, result.offerId, { force: !result.retry });
}

module.exports = {
  DELIVERY_FIRST_RETRY_MS,
  DELIVERY_MAX_RETRY_MS,
  canDeliver,
  deliverOffer,
  offerTo,
};
