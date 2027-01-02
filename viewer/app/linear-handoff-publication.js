'use strict';

const { createHash } = require('node:crypto');
const { appError } = require('./state');
const { bindingOf, exactSource, liveContext, stale } = require('./linear-handoff-context');

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const publishKey = attempt => `linear-handoff:publish:${attempt.export_id}`;
const removalKey = (attempt, revision) => `linear-handoff:remove:${attempt.export_id}:${revision}`;

// Scalar v1 metadata on the Linear attachment. The returned attachment ID is
// authoritative. A reader must check attachment_id against it if present.
function metadataOf(attempt, file) {
  return {
    wheelchair_handoff: 1, ...bindingOf(attempt), export_id: attempt.export_id, sha256: attempt.sha256,
    sender_id: attempt.sender_id, thread_id: attempt.thread_id, head: file.head,
    branch: file.branch, repository: file.repository
  };
}

function matchesAttachment(attempt, attachment) {
  const data = attachment?.metadata;
  return Boolean(attempt.metadata) && data?.wheelchair_handoff === 1 && attachment.issue_id === attempt.issue_id &&
    attachment.asset_url === attempt.assetUrl && (!attempt.attachment_id || attempt.attachment_id === attachment.id) &&
    (data.attachment_id === undefined || data.attachment_id === attachment.id) &&
    ['thread_id', 'sender_id', 'workspace_id', 'issue_id', 'assignee_id', 'export_id', 'sha256', 'head', 'branch', 'repository']
      .every(key => data[key] === attempt.metadata?.[key]);
}

async function confirmPublished(owner, attempt, record) {
  if (!record?.id || !matchesAttachment(attempt, record)) throw appError(409, 'The Linear attachment could not be verified.');
  await owner.patch(attempt, { attachment_id: record.id, shared_at: attempt.shared_at || owner.now() });
}

async function publicationReceipt(owner, attempt, linear, cancelling = false) {
  const receipt = await linear.files.receipt(publishKey(attempt));
  if (receipt?.status === 'settled' && receipt.ok) {
    await confirmPublished(owner, attempt, receipt.record);
    return 'published';
  }
  if (receipt && receipt.status !== 'settled' || !receipt && !cancelling) return 'pending';
  // An account switch or a lost reply may leave a failed or missing receipt
  // for bytes already attached. Look up the exact stable asset before retiring it.
  const attachment = await linear.files.find({ issueId: attempt.issue_id, assetUrl: attempt.assetUrl });
  if (attachment) {
    await confirmPublished(owner, attempt, attachment);
    return 'published';
  }
  if (receipt?.may_exist || !receipt && attempt.publish_admitted) return 'pending';
  if (!cancelling) {
    await owner.patch(attempt, { publish_refused: true, reason: 'Linear refused the attachment. You can undo the handoff.' });
    return 'refused';
  }

  return 'absent';
}

async function publish(owner, attempt) {
  const { hub, native } = owner;
  const check = async (frozen = false) => {
    const context = await owner.check(attempt);
    if (frozen && !exactSource(await hub.thread(attempt.thread_id), attempt)) throw stale();
    return context;
  };
  let { linear } = await check();
  if (attempt.publishing_attachment) {
    const settled = await publicationReceipt(owner, attempt, linear);
    if (settled !== 'pending') return;
    if (attempt.publish_admitted) throw appError(503, 'The Linear attachment is still pending.');
  }
  const { export_id, sha256 } = attempt;
  const file = await native.publishLinearExport(hub, attempt.thread_id, bindingOf(attempt), { export_id, sha256 }, { recheck: () => check() });
  if (file.export_id !== attempt.export_id || file.sha256 !== attempt.sha256 || digest(file.bytes) !== attempt.sha256) throw stale();
  ({ linear } = await check(true));
  const metadata = metadataOf(attempt, JSON.parse(file.bytes.toString('utf8')));
  await owner.patch(attempt, { metadata });
  const { assetUrl } = await linear.files.upload({
    issueId: attempt.issue_id, assigneeId: attempt.assignee_id, bytes: file.bytes, filename: file.filename,
    ...(attempt.assetUrl ? { assetUrl: attempt.assetUrl } : {}),
    onAsset: async asset => {
      if (attempt.assetUrl && attempt.assetUrl !== asset) throw appError(409, 'The saved Linear upload URL changed.');
      await owner.patch(attempt, { assetUrl: asset });
      await check(true);
    }
  });
  ({ linear } = await check(true));
  if (digest(await linear.files.download({ assetUrl })) !== attempt.sha256) throw appError(503, 'Linear could not verify the uploaded handoff.');
  ({ linear } = await check(true));
  const current = await owner.patch(attempt, { publishing_attachment: true });
  if (current.invalidated || current.assetUrl !== assetUrl) throw stale();
  ({ linear } = await check(true));
  await linear.files.publish({
    key: publishKey(attempt), issueId: attempt.issue_id, assigneeId: attempt.assignee_id, assetUrl,
    title: 'Wheelchair handoff', subtitle: 'Open the file in Wheelchair to pick up the work.', metadata
  });
  await owner.patch(attempt, { publish_admitted: true });
  if (await publicationReceipt(owner, current, linear) === 'pending') throw appError(503, 'The Linear attachment is still pending.');
}

async function remove(owner, attempt) {
  const { hub } = owner;
  if (!attempt.publishing_attachment) return owner.patch(attempt, { removed: true });
  let { linear } = await liveContext(hub, attempt);
  if (!attempt.attachment_id) {
    const outcome = await publicationReceipt(owner, attempt, linear, true);
    if (outcome === 'absent') return owner.patch(attempt, { removed: true });
    if (outcome === 'pending') throw appError(503, 'Waiting for Linear to confirm the earlier attachment write.');
    attempt = await owner.verifyReceipt(await owner.find(attempt), await liveContext(hub, attempt));
    if (attempt.picked_up_at) return;
  }
  const current = await liveContext(hub, attempt);
  linear = current.linear;
  const assigneeId = current.assigneeId;
  // A changed guard uses a new remove key. An uncertain send under that same
  // guard keeps its key, including when Linear has already deleted the attachment.
  const guard = attempt.removal;
  if (guard) {
    const receipt = await linear.files.receipt(removalKey(attempt, guard.revision));
    if (receipt?.status === 'settled' && receipt.ok && receipt.record?.id === attempt.attachment_id && receipt.record.removed) {
      return owner.patch(attempt, { removed: true });
    }
    if (receipt && receipt.status !== 'settled') throw appError(503, 'The Linear attachment removal is still pending.');
  }
  const row = await linear.files.find({ issueId: attempt.issue_id, assetUrl: attempt.assetUrl, attachmentId: attempt.attachment_id });
  if (!row) return owner.patch(attempt, { removed: true });
  if (!matchesAttachment(attempt, row)) throw appError(409, 'The earlier Linear attachment must be verified before removing it.');
  const removal = { assignee_id: assigneeId, revision: (guard?.revision || 0) + 1 };
  await owner.patch(attempt, { removal });
  const fresh = await liveContext(hub, attempt);
  if (fresh.assigneeId !== assigneeId) throw stale();
  attempt = await owner.verifyReceipt(await owner.find(attempt), fresh);
  if (attempt.picked_up_at) return;
  if (!await owner.receipts.canRemove(attempt)) {
    await owner.patch(attempt, { ownership_pending: true });
    throw appError(503, 'Waiting to reconcile GitHub ownership before removing the attachment.');
  }
  if (attempt.ownership_pending) await owner.patch(attempt, { ownership_pending: false });
  linear = fresh.linear;
  const key = removalKey(attempt, removal.revision);
  await linear.files.remove({
    key, issueId: attempt.issue_id, assigneeId,
    assetUrl: attempt.assetUrl, attachmentId: attempt.attachment_id,
    expectedUpdatedAt: row.updated_at, unlessPickedUp: !attempt.undone
  });
  const result = await linear.files.receipt(key);
  if (result?.status !== 'settled' || !result.ok || result.record?.id !== attempt.attachment_id || !result.record.removed) {
    throw appError(503, 'The Linear attachment removal is still pending.');
  }
  return owner.patch(attempt, { removed: true });
}

module.exports = { matchesAttachment, publish, remove };
