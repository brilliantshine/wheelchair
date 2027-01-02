'use strict';

const crypto = require('node:crypto');
const { appError } = require('../state');
const settings = require('../settings');
const projectLead = require('../project-lead');
const { Store } = require('./store');
const { isBoardCurrent, isCurrentIssueLink, isMatchingMention, notifReady, ownsScope, resolveScope, captureScopeFence } = require('./scope');
const { isEligibleLiveLead, parseProjectKey, projectLeadHoldReason } = require('./lifecycle');

const ALLOWED_KEYS = new Set(['action', 'ref', 'body']);
const ALLOWED_ACTIONS = new Set(['read', 'decline', 'handoff', 'reply']);

function validateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw appError(400, 'invalid comment action input');
  }
  for (const key of Object.keys(input)) {
    if (!ALLOWED_KEYS.has(key)) {
      throw appError(400, `routing input field "${key}" is not allowed`);
    }
  }
  if (!ALLOWED_ACTIONS.has(input.action)) {
    throw appError(400, 'invalid comment action');
  }
  if (typeof input.ref !== 'string' || !input.ref) {
    throw appError(400, 'opaque comment ref is required');
  }
  if (input.action === 'reply') {
    if (typeof input.body !== 'string' || !input.body.trim()) {
      throw appError(400, 'reply body is required');
    }
  } else if (Object.hasOwn(input, 'body') && input.body !== undefined) {
    throw appError(400, 'body is only allowed for reply');
  }
}

async function authorizeCaller(router, thread, callingSession, ref, retry = true) {
  if (!router.store.loaded || router.store.unreadable) {
    throw appError(503, 'comment routing store unavailable');
  }
  if (!thread?.id) {
    throw appError(403, 'caller thread is required');
  }
  const threadVersion = router.store.getThreadVersion(thread.id);
  const settingsVersion = router.store.getSettingsVersion();
  let freshThread;
  try { freshThread = await router.hub.threadSnapshot(thread.id); }
  catch { throw appError(403, 'caller thread is unavailable'); }
  if (!freshThread || freshThread.archived || freshThread.handed_off) {
    throw appError(409, 'thread is not eligible for comment actions');
  }

  const refMeta = router.store.resolveRef(ref);
  if (!refMeta) {
    throw appError(404, 'comment reference is not current');
  }

  const { workspace_id: workspaceId, comment_id: commentId, revision, offer_id: offerId, project_key: projectKey } = refMeta;
  if (!router.hub.linear.projects.readable()) {
    throw appError(503, 'Linear project state unavailable');
  }
  if (!router.hub.linear.projects.uses(projectKey, workspaceId)) {
    throw appError(409, 'workspace changed for this project');
  }

  const sourceVersion = router.store.getFence(workspaceId, commentId);
  const snap = await router.store.read(data => {
    const ws = data.workspaces[workspaceId];
    const comment = ws?.comments?.[commentId];
    if (!comment) return null;
    if (comment.status === 'posted') return { status: 'posted' };
    if (comment.status === 'closed') return { status: 'closed' };
    if (comment.route_retired) return { status: 'retired' };
    if (comment.revision !== revision || comment.active_offer?.ref !== ref || comment.active_offer?.offer_id !== offerId) {
      return { status: 'stale' };
    }
    return { status: 'ok', comment: structuredClone(comment) };
  });

  if (!snap) throw appError(404, 'comment not found');
  if (snap.status === 'posted') throw appError(409, 'a reply was already posted for this comment');
  if (snap.status === 'closed') throw appError(410, 'comment request is closed');
  if (snap.status === 'retired') throw appError(409, 'comment route was retired');
  if (snap.status === 'stale') throw appError(409, 'comment offer is stale');

  const comment = snap.comment;
  const offer = comment.active_offer;
  if (offer.recipient_thread_id !== freshThread.id || offer.recipient_lead !== callingSession) {
    throw appError(403, 'caller is not the offered lead session');
  }
  const live = isEligibleLiveLead(freshThread, callingSession, { sessionInstance: offer.recipient_instance ?? null });
  if (!live) {
    throw appError(403, 'only the exact active eligible lead session can act on this comment');
  }

  const owner = comment.owner;
  if (!owner || owner.project_key !== projectKey) {
    throw appError(403, 'caller does not own this comment');
  }

  const parts = parseProjectKey(projectKey);
  if (!parts) throw appError(409, 'invalid project key');
  const handle = await router.hub.linear.forProject(parts);
  const identity = handle.identity();
  if (!identity || identity.workspace.id !== workspaceId || (comment.account_person_id && comment.account_person_id !== identity.person.id)) {
    throw appError(409, 'workspace account changed for this comment');
  }

  const value = await settings.load(router.hub);
  const boardEntry = await router.hub.linearBoard.store.get(projectKey);
  const scopeCurrent = captureScopeFence(router, workspaceId, comment.issue_id);
  if (!isBoardCurrent(boardEntry, router.hub, value, projectKey, workspaceId, identity.person.id)) {
    throw appError(409, 'Linear board is no longer active for this project');
  }

  if (owner.role === 'thread') {
    if (value.project_leads === 'on' && comment.mention_verified && !comment.handed_off_from_project) {
      throw appError(409, 'comment was tagged for the project lead');
    }
    if (freshThread.project_lead || freshThread.id !== owner.thread_id) {
      throw appError(403, 'caller does not own this comment');
    }
    if (!isCurrentIssueLink(freshThread, boardEntry.links?.[freshThread.id], comment.issue_id)) {
      throw appError(409, 'thread is no longer linked to this issue');
    }
  } else if (owner.role === 'project') {
    if (!freshThread.project_lead || value.project_leads !== 'on') {
      throw appError(403, 'caller does not own this comment');
    }
    if (projectLeadHoldReason(freshThread)) throw appError(409, 'project lead is not accepting comment actions');
    const canonical = await settings.canonicalMachine(router.hub, freshThread.machine);
    const refusal = projectLead.eligibility(freshThread, value, canonical, router.hub.removingProjects);
    if (refusal) throw appError(refusal.status, refusal.error);
    if (owner.thread_id && freshThread.id !== owner.thread_id) {
      throw appError(403, 'caller does not own this comment');
    }
    if (settings.projectKey(canonical, freshThread.project) !== projectKey) {
      throw appError(403, 'caller does not belong to this project');
    }
  } else {
    throw appError(403, 'invalid comment owner');
  }

  let owns;
  try {
    owns = await ownsScope(router.hub, workspaceId, owner, comment.issue_id, handle, identity.person.id);
  } catch (error) {
    if (error?.kind === 'not-found') throw appError(410, 'issue was deleted in Linear');
    throw appError(503, 'Linear routing scope unavailable');
  }
  const fence = () => {
    if (!scopeCurrent() || !router.hub.linear.projects.uses(projectKey, workspaceId) ||
        router.hub.removingProjects?.has(projectKey)) return false;
    const bound = handle.identity();
    return bound?.workspace.id === workspaceId && bound.person.id === identity.person.id &&
      router.store.getThreadVersion(thread.id) === threadVersion &&
      router.store.getSettingsVersion() === settingsVersion &&
      router.store.getFence(workspaceId, commentId) === sourceVersion;
  };
  if (!fence() && retry) return authorizeCaller(router, thread, callingSession, ref, false);
  if (!owns || !fence()) throw appError(409, 'comment routing scope changed');

  return { workspaceId, commentId, projectKey, comment, handle, identity, parts, live, thread: freshThread, fence };
}

async function readSourceAndIssue(router, ctx) {
  let source;
  try {
    source = await ctx.handle.comment(ctx.commentId);
  } catch (error) {
    if (error?.kind === 'not-found') {
      await router.closeSource(ctx.workspaceId, ctx.commentId, 'source-deleted');
      throw appError(410, 'comment was deleted in Linear');
    }
    throw appError(503, 'Linear could not read the comment');
  }
  if (source.issue_id !== ctx.comment.issue_id) {
    throw appError(409, 'comment issue changed');
  }
  if (source.updated_at !== ctx.comment.revision) {
    await router.recordEditedSource(ctx.workspaceId, source, ctx.identity.person.id);
    throw appError(409, 'comment was edited; wait for the updated notification');
  }
  let issue;
  try {
    issue = await ctx.handle.issue(ctx.comment.issue_id);
  } catch (error) {
    if (error?.kind === 'not-found') {
      await router.closeSource(ctx.workspaceId, ctx.commentId, 'issue-deleted');
      throw appError(410, 'issue was deleted in Linear');
    }
    throw appError(503, 'Linear could not read the issue');
  }
  return { source, issue };
}

async function handleRead(router, thread, callingSession, input) {
  const ctx = await authorizeCaller(router, thread, callingSession, input.ref);
  const { source, issue } = await readSourceAndIssue(router, ctx);

  let canHandoff = false;
  if (ctx.comment.owner.role === 'project') {
    const scope = await resolveScope(router.hub, ctx.workspaceId, ctx.comment.issue_id, {
      isMention: true,
      issue,
      personId: ctx.identity.person.id,
    });
    canHandoff = scope.status === 'unique' && scope.level === 'link' && scope.projectKey === ctx.projectKey && scope.linkThreadIds.length > 0;
  }

  // Recheck exact ownership and eligibility after network reads before returning comment text.
  await authorizeCaller(router, thread, callingSession, input.ref);

  return {
    comment: {
      id: source.id,
      issue_id: source.issue_id,
      parent_id: source.parent_id,
      author: source.author,
      body: source.body,
      created_at: source.created_at,
      updated_at: source.updated_at,
    },
    issue: { id: issue.id, identifier: issue.identifier, url: issue.url, title: issue.title },
    role: ctx.comment.owner.role,
    can_handoff: canHandoff,
  };
}

async function handleDecline(router, thread, callingSession, input) {
  const ctx = await authorizeCaller(router, thread, callingSession, input.ref);
  const { committed, result } = await router.store.mutate(tx => {
    const ws = tx.workspace(ctx.workspaceId);
    const comment = ws.comments[ctx.commentId];
    if (!comment || comment.status === 'posted' || comment.status === 'closed' || comment.route_retired) return 'stale';
    if (comment.revision !== ctx.comment.revision || comment.active_offer?.ref !== input.ref) return 'stale';
    if (comment.claim) return 'claimed';
    comment.status = 'declined';
    comment.declined_revision = comment.revision;
    comment.active_offer = null;
    tx.dropRefsFor(ctx.workspaceId, ctx.commentId);
    tx.bumpFence(ctx.workspaceId, ctx.commentId);
    tx.bumpAuthority(ctx.workspaceId);
    return 'ok';
  }, { fence: ctx.fence });
  if (!committed || result === 'stale') throw appError(409, 'comment offer is no longer current');
  if (result === 'claimed') throw appError(409, 'a reply is already claimed for this comment');
  return { ok: true, action: 'decline' };
}

async function handleHandoff(router, thread, callingSession, input) {
  const ctx = await authorizeCaller(router, thread, callingSession, input.ref);
  if (ctx.comment.owner.role !== 'project') {
    throw appError(403, 'only a project lead can hand off a comment');
  }
  let issue;
  try { issue = await ctx.handle.issue(ctx.comment.issue_id); }
  catch (error) {
    if (error?.kind === 'not-found') {
      await router.closeSource(ctx.workspaceId, ctx.commentId, 'issue-deleted');
      throw appError(410, 'issue was deleted in Linear');
    }
    throw appError(503, 'Linear could not read the issue');
  }
  const scope = await resolveScope(router.hub, ctx.workspaceId, ctx.comment.issue_id, {
    isMention: true,
    issue,
    personId: ctx.identity.person.id,
  });
  if (scope.status !== 'unique' || scope.level !== 'link' || scope.projectKey !== ctx.projectKey || !scope.linkThreadIds.length) {
    throw appError(409, 'no eligible linked thread is available for handoff in this project');
  }

  let targetThread = null;
  let targetLead = null;
  let targetVersion;
  for (const threadId of scope.linkThreadIds) {
    const version = router.store.getThreadVersion(threadId);
    let candidate;
    try { candidate = await router.hub.threadSnapshot(threadId); } catch { continue; }
    if (!isCurrentIssueLink(candidate, scope.entry.links?.[threadId], ctx.comment.issue_id)) continue;
    const lead = isEligibleLiveLead(candidate, null, { allowStarting: true });
    if (lead) {
      targetThread = candidate;
      targetLead = lead;
      targetVersion = version;
      break;
    }
  }
  if (!targetThread || !targetLead) {
    throw appError(409, 'linked thread lead is not currently live');
  }

  const verified = await authorizeCaller(router, thread, callingSession, input.ref);

  const handoffCurrent = () => verified.fence() && router.store.getThreadVersion(targetThread.id) === targetVersion &&
    isCurrentIssueLink(targetThread, router.hub.linearBoard.store.data?.projects[ctx.projectKey]?.links?.[targetThread.id],
      ctx.comment.issue_id);
  const offerId = crypto.randomUUID();
  const { committed, result } = await router.store.mutate(tx => {
    const ws = tx.workspace(ctx.workspaceId);
    const comment = ws.comments[ctx.commentId];
    if (!comment || comment.status === 'posted' || comment.status === 'closed' || comment.route_retired) return 'stale';
    if (comment.revision !== ctx.comment.revision || comment.active_offer?.ref !== input.ref) return 'stale';
    if (comment.claim) return 'claimed';
    comment.owner = { role: 'thread', project_key: ctx.projectKey, thread_id: targetThread.id };
    comment.handed_off_from_project = true;
    comment.status = 'offered';
    tx.dropRefsFor(ctx.workspaceId, ctx.commentId);
    const ref = tx.issueRef({
      workspace_id: ctx.workspaceId,
      comment_id: ctx.commentId,
      revision: comment.revision,
      offer_id: offerId,
      project_key: ctx.projectKey,
      role: 'thread',
      thread_id: targetThread.id,
    });
    comment.active_offer = {
      offer_id: offerId,
      ref,
      revision: comment.revision,
      recipient_thread_id: targetThread.id,
      recipient_lead: targetLead.name,
      recipient_instance: targetLead.session_instance ?? null,
      delivery_state: 'pending',
      delivery_attempts: 0,
      next_retry_at: 0,
      last_error: null,
      delivery_receipt: null,
      enqueued_at: null,
      at: new Date(router.hub.now()).toISOString(),
    };
    tx.bumpFence(ctx.workspaceId, ctx.commentId);
    tx.bumpAuthority(ctx.workspaceId);
    return { offerId, ref };
  }, { fence: handoffCurrent });
  if (!committed || result === 'stale') throw appError(409, 'comment offer is no longer current');
  if (result === 'claimed') throw appError(409, 'a reply is already claimed for this comment');

  const delivered = await router.deliverOffer(ctx.workspaceId, ctx.commentId, result.offerId, { force: true });
  if (delivered?.failed) {
    throw appError(503, `handoff saved, delivery pending retry: ${delivered.error || 'enqueue failed'}`);
  }
  return { ok: true, action: 'handoff', thread_id: targetThread.id };
}

async function handleReply(router, thread, callingSession, input) {
  let ctx = await authorizeCaller(router, thread, callingSession, input.ref);

  // Await notification due catch-up BEFORE reserving an ordinary reply claim or admitting to Writes.
  const isOrdinary = !ctx.comment.mention_verified && !ctx.comment.handed_off_from_project;
  if (isOrdinary) {
    if (!ctx.handle.notifications) {
      throw appError(503, 'notification feed unavailable; try again');
    }
    let status = ctx.handle.notifications.status();
    if (!notifReady(status) || status?.due) {
      try {
        await ctx.handle.notifications.check();
      } catch {
        throw appError(503, 'notification catch-up failed; try again');
      }
      status = ctx.handle.notifications.status();
      if (!notifReady(status)) {
        throw appError(503, 'notification feed unavailable; try again');
      }
    }
    const mentionNow = await router.store.read(data => {
      const ws = data.workspaces[ctx.workspaceId];
      const rec = ws?.comments?.[ctx.commentId];
      return Boolean(
        (rec?.mention_verified && (!rec.account_person_id || rec.account_person_id === ctx.identity.person.id)) ||
        isMatchingMention(ws?.mentions?.[ctx.commentId], { personId: ctx.identity.person.id, issueId: ctx.comment.issue_id })
      );
    });
    const value = await settings.load(router.hub);
    if (mentionNow && value.project_leads === 'on') {
      await router.promoteMention(ctx.workspaceId, ctx.commentId);
      throw appError(409, 'comment was tagged for the project lead');
    }
  }

  // Re-read exact source comment (and root parent) before claiming.
  await readSourceAndIssue(router, ctx);
  const parentId = ctx.comment.parent_id || ctx.comment.id;
  if (parentId !== ctx.commentId) {
    try {
      const parent = await ctx.handle.comment(parentId);
      if (parent.issue_id !== ctx.comment.issue_id) throw appError(409, 'reply root parent issue changed');
    } catch (error) {
      if (error?.status) throw error;
      if (error?.kind === 'not-found') {
        await router.closeSource(ctx.workspaceId, ctx.commentId, 'parent-deleted');
        throw appError(410, 'reply root comment was deleted in Linear');
      }
      throw appError(503, 'Linear could not read the reply root comment');
    }
  }

  // Recheck exact caller/owner/session/revision after network reads before claiming.
  ctx = await authorizeCaller(router, thread, callingSession, input.ref);

  const claimId = crypto.randomUUID();
  router.admittingClaims.add(claimId);
  try {
    return await reserveAndAdmitReply(router, ctx, input, parentId, claimId);
  } finally {
    router.admittingClaims.delete(claimId);
  }
}

async function reserveAndAdmitReply(router, ctx, input, parentId, claimId) {
  const outgoingId = crypto.randomUUID();

  const { committed, result: reserved } = await router.store.mutate(tx => {
    const ws = tx.workspace(ctx.workspaceId);
    const comment = ws.comments[ctx.commentId];
    if (!comment || comment.status === 'posted' || comment.status === 'closed' || comment.route_retired) return 'stale';
    if (comment.revision !== ctx.comment.revision || comment.active_offer?.ref !== input.ref) return 'stale';
    if (comment.claim) return 'already-claimed';
    comment.claim = {
      claim_id: claimId,
      outgoing_id: outgoingId,
      revision: comment.revision,
      issue_id: comment.issue_id,
      parent_id: parentId,
      project_key: ctx.projectKey,
      account_person_id: ctx.identity.person.id,
      owner: { ...comment.owner },
      session_name: ctx.live.name,
      session_instance: ctx.live.session_instance || null,
      admitted: false,
      may_exist: false,
      created_at: new Date(router.hub.now()).toISOString(),
    };
    comment.status = 'claimed';
    tx.bumpFence(ctx.workspaceId, ctx.commentId);
    tx.bumpAuthority(ctx.workspaceId);
    return 'ok';
  }, { fence: ctx.fence });
  if (!committed || reserved === 'stale') throw appError(409, 'comment offer is no longer current');
  if (reserved === 'already-claimed') throw appError(409, 'a reply is already claimed for this comment');

  try {
    const receipt = await ctx.handle.writes.addGuardedComment({
      key: `comment:${claimId}`,
      op: 'createComment',
      id: outgoingId,
      issueId: ctx.comment.issue_id,
      input: {
        body: input.body,
        parent_id: parentId,
      },
      guard: {
        claim_id: claimId,
        source_id: ctx.commentId,
        revision: ctx.comment.revision,
      },
    });
    await router.store.mutate(tx => {
      const comment = tx.workspace(ctx.workspaceId).comments[ctx.commentId];
      if (!comment || comment.claim?.claim_id !== claimId) return Store.NO_CHANGE;
      comment.claim.admitted = true;
      return true;
    }).catch(() => {});
    return { ok: true, action: 'reply', claim_id: claimId, id: receipt?.id || outgoingId };
  } catch (error) {
    // Only release immediately if admission definitely did not happen and Writes holds no entry.
    let existing = null;
    try { existing = ctx.handle.writes.get(`comment:${claimId}`); } catch { existing = 'unknown'; }
    if (error?.sent === false && existing === null) {
      await router.store.mutate(tx => {
        const ws = tx.workspace(ctx.workspaceId);
        const comment = ws.comments[ctx.commentId];
        if (!comment || comment.claim?.claim_id !== claimId || comment.status !== 'claimed') return Store.NO_CHANGE;
        comment.claim = null;
        comment.status = comment.route_retired ? 'closed' : (comment.active_offer ? 'offered' : 'pending');
        if (comment.route_retired) comment.close_reason = comment.route_retired;
        tx.bumpFence(ctx.workspaceId, ctx.commentId);
        tx.bumpAuthority(ctx.workspaceId);
        return true;
      }).catch(() => {});
    }
    throw appError(error?.kind === 'not-allowed' ? 403 : 503, error?.message || 'could not queue Linear reply');
  }
}

async function act(router, thread, callingSession, input) {
  validateInput(input);
  if (input.action === 'read') return handleRead(router, thread, callingSession, input);
  if (input.action === 'decline') return handleDecline(router, thread, callingSession, input);
  if (input.action === 'handoff') return handleHandoff(router, thread, callingSession, input);
  return handleReply(router, thread, callingSession, input);
}

module.exports = { act, validateInput, authorizeCaller };
