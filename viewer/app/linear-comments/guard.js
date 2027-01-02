'use strict';

const { LinearError } = require('../linear/client');
const settings = require('../settings');
const { isBoardCurrent, isMatchingMention, notifReady, ownsScope, captureScopeFence } = require('./scope');
const { findProjectLeadThread, isEligibleLiveLead, parseProjectKey, projectLeadHoldReason } = require('./lifecycle');

const sameOwner = (a, b) => Boolean(a && b && a.workspace_id === b.workspace_id && a.person_id === b.person_id);

function readClaimSnapshot(router, entry, { claimId, sourceId, revision, workspaceId, personId, projectKey }) {
  return router.store.read(data => {
    const ws = data.workspaces[workspaceId];
    const comment = ws?.comments?.[sourceId];
    if (!comment) return { error: new LinearError('not-found', { sent: false }) };
    if (comment.status === 'posted') return { error: new LinearError('not-allowed', { sent: false }) };
    if (comment.status === 'closed') return { error: new LinearError('not-found', { sent: false }) };
    if (comment.route_retired) return { error: new LinearError('not-allowed', { sent: false }) };
    if (comment.revision !== revision) return { error: new LinearError('not-allowed', { sent: false }) };
    const claim = comment.claim;
    if (!claim || claim.claim_id !== claimId || claim.outgoing_id !== entry.id || claim.revision !== revision) {
      return { error: new LinearError('not-allowed', { sent: false }) };
    }
    if (entry.issueId !== comment.issue_id) return { error: new LinearError('invalid', { sent: false }) };
    const expectedParent = comment.parent_id || comment.id;
    if (entry.input.parent_id !== expectedParent) return { error: new LinearError('invalid', { sent: false }) };
    if (comment.owner?.project_key !== projectKey || comment.owner?.role !== claim.owner?.role) {
      return { error: new LinearError('not-allowed', { sent: false }) };
    }
    if (!comment.owner?.thread_id || comment.owner.thread_id !== claim.owner?.thread_id) {
      return { error: new LinearError('not-allowed', { sent: false }) };
    }
    if (comment.account_person_id && comment.account_person_id !== personId) {
      return { error: new LinearError('workspace-changed', { sent: false }) };
    }
    if (claim.account_person_id && claim.account_person_id !== personId) {
      return { error: new LinearError('workspace-changed', { sent: false }) };
    }
    const hasMention = Boolean(
      (comment.mention_verified && (!comment.account_person_id || comment.account_person_id === personId)) ||
      isMatchingMention(ws.mentions?.[sourceId], { personId, issueId: comment.issue_id })
    );
    return {
      comment: {
        id: comment.id,
        issue_id: comment.issue_id,
        parent_id: comment.parent_id || null,
        expected_parent: expectedParent,
        revision: comment.revision,
        owner: { ...comment.owner },
        handed_off_from_project: Boolean(comment.handed_off_from_project),
        mention_verified: hasMention,
      },
      claim: {
        claim_id: claim.claim_id,
        outgoing_id: claim.outgoing_id,
        session_name: claim.session_name || null,
        session_instance: claim.session_instance || null,
      },
      fence: router.store.getFence(workspaceId, sourceId),
      authVersion: router.store.getAuthorityVersion(workspaceId),
    };
  }).catch(() => ({ error: new LinearError('offline', { sent: false }) }));
}

async function verifyOwnerAndNotifications(router, ctx, snap, handle) {
  const { workspaceId, personId, projectKey, sourceId } = ctx;
  let value, boardEntry;
  try {
    value = await settings.load(router.hub);
    boardEntry = await router.hub.linearBoard.store.get(projectKey);
  } catch {
    throw new LinearError('offline', { sent: false });
  }
  if (!router.hub.linear.projects.readable()) {
    throw new LinearError('offline', { sent: false });
  }
  if (!isBoardCurrent(boardEntry, router.hub, value, projectKey, workspaceId, personId)) {
    throw new LinearError('not-allowed', { sent: false });
  }

  if (value.project_leads === 'on' && snap.comment.owner.role === 'thread' &&
      snap.comment.mention_verified && !snap.comment.handed_off_from_project) {
    throw new LinearError('not-allowed', { sent: false });
  }
  try {
    if (!await ownsScope(router.hub, workspaceId, snap.comment.owner, snap.comment.issue_id, handle, personId)) {
      throw new LinearError('not-allowed', { sent: false });
    }
  } catch (error) {
    throw new LinearError(error.kind || 'offline', { sent: false, ...(error.retry_at ? { retry_at: error.retry_at } : {}) });
  }

  const targetThreadId = snap.comment.owner.thread_id;
  if (snap.comment.owner.role === 'thread') {
    if (!targetThreadId || boardEntry.links?.[targetThreadId]?.issue_id !== snap.comment.issue_id) {
      throw new LinearError('not-allowed', { sent: false });
    }
    let thread;
    try { thread = await router.hub.threadSnapshot(targetThreadId); }
    catch { throw new LinearError('not-allowed', { sent: false }); }
    if (!isEligibleLiveLead(thread, snap.claim.session_name, { sessionInstance: snap.claim.session_instance })) {
      throw new LinearError('not-allowed', { sent: false });
    }
  } else if (snap.comment.owner.role === 'project') {
    if (value.project_leads !== 'on') throw new LinearError('not-allowed', { sent: false });
    const pl = await findProjectLeadThread(router.hub, projectKey);
    if (!pl?.thread || pl.refusal || pl.off || projectLeadHoldReason(pl.thread)) throw new LinearError('not-allowed', { sent: false });
    if (pl.thread.id !== targetThreadId) {
      throw new LinearError('not-allowed', { sent: false });
    }
    if (!isEligibleLiveLead(pl.thread, snap.claim.session_name, { sessionInstance: snap.claim.session_instance })) {
      throw new LinearError('not-allowed', { sent: false });
    }
  } else {
    throw new LinearError('invalid', { sent: false });
  }

  const isOrdinary = !snap.comment.mention_verified && !snap.comment.handed_off_from_project;
  if (isOrdinary) {
    if (!handle.notifications) throw new LinearError('offline', { sent: false });
    let status = handle.notifications.status();
    if (!notifReady(status) || status?.due) {
      try {
        await handle.notifications.check();
      } catch (error) {
        if (error instanceof LinearError) {
          throw new LinearError(error.kind, { sent: false, ...(error.retry_at ? { retry_at: error.retry_at } : {}) });
        }
        throw new LinearError('offline', { sent: false });
      }
      status = handle.notifications.status();
      if (!notifReady(status)) throw new LinearError('offline', { sent: false });
    }
    const mentionNow = await router.store.read(data => {
      const ws = data.workspaces[workspaceId];
      const rec = ws?.comments?.[sourceId];
      return Boolean(
        (rec?.mention_verified && (!rec.account_person_id || rec.account_person_id === personId)) ||
        isMatchingMention(ws?.mentions?.[sourceId], { personId, issueId: snap.comment.issue_id })
      );
    });
    if (mentionNow && value.project_leads === 'on') {
      await router.promoteMention(workspaceId, sourceId);
      throw new LinearError('not-allowed', { sent: false });
    }
  }
}

async function verifySourceAndParent(router, { workspaceId, sourceId, revision, personId }, snap, handle) {
  let source;
  try {
    source = await handle.comment(sourceId);
  } catch (error) {
    if (error.kind === 'not-found') {
      await router.closeSource(workspaceId, sourceId, 'source-deleted');
      throw new LinearError('not-found', { sent: false });
    }
    throw new LinearError(error.kind || 'offline', { sent: false, ...(error.retry_at ? { retry_at: error.retry_at } : {}) });
  }
  if (source.issue_id !== snap.comment.issue_id) throw new LinearError('not-allowed', { sent: false });
  if (source.updated_at !== revision) {
    await router.recordEditedSource(workspaceId, source, personId);
    throw new LinearError('not-allowed', { sent: false });
  }
  if (snap.comment.expected_parent !== sourceId) {
    try {
      const parent = await handle.comment(snap.comment.expected_parent);
      if (parent.issue_id !== snap.comment.issue_id) throw new LinearError('not-allowed', { sent: false });
    } catch (error) {
      if (error.kind === 'not-found') {
        await router.closeSource(workspaceId, sourceId, 'parent-deleted');
        throw new LinearError('not-found', { sent: false });
      }
      throw new LinearError(error.kind || 'offline', { sent: false, ...(error.retry_at ? { retry_at: error.retry_at } : {}) });
    }
  }
}

function makeFence(router, ctx, entry, snap, targetThreadId) {
  const { workspaceId, sourceId, projectKey, personId, revision, claimId } = ctx;
  const expectedFence = snap.fence;
  const expectedAuthVersion = snap.authVersion;
  const scopeCurrent = captureScopeFence(router, workspaceId, snap.comment.issue_id);
  const expectedThreadVersion = router.store.getThreadVersion(targetThreadId);
  return () => {
    if (router.hub.closed || !router.store.loaded || router.store.unreadable) return false;
    if (router.store.getFence(workspaceId, sourceId) !== expectedFence) return false;
    if (router.store.getAuthorityVersion(workspaceId) !== expectedAuthVersion) return false;
    if (router.store.getThreadVersion(targetThreadId) !== expectedThreadVersion) return false;
    if (!scopeCurrent()) return false;
    if (router.hub.removingProjects?.has(projectKey)) return false;
    if (!router.hub.linear.projects.readable()) return false;
    if (!router.hub.linear.projects.uses(projectKey, workspaceId)) return false;
    const current = router.store.data.workspaces[workspaceId]?.comments?.[sourceId];
    if (!current || current.status === 'posted' || current.status === 'closed' || current.route_retired) return false;
    if (current.revision !== revision) return false;
    if (!current.claim || current.claim.claim_id !== claimId || current.claim.outgoing_id !== entry.id) return false;
    if (current.owner?.project_key !== projectKey || current.owner?.role !== snap.comment.owner.role) return false;
    if (current.owner?.role === 'thread' && current.owner?.thread_id !== snap.comment.owner.thread_id) return false;
    const workspace = router.hub.linear.items.get(workspaceId);
    if (!workspace?.signin?.working?.()) return false;
    return sameOwner(workspace.signin.owner?.(), { workspace_id: workspaceId, person_id: personId });
  };
}

function createGuard(router) {
  return async function commentGuard(entry) {
    if (router.hub.closed) throw new LinearError('signed-out', { sent: false });
    if (!router.store.loaded || router.store.unreadable) throw new LinearError('offline', { sent: false });
    if (!entry || entry.op !== 'createComment' || !entry.guard) throw new LinearError('invalid', { sent: false });

    const ctx = {
      claimId: entry.guard.claim_id,
      sourceId: entry.guard.source_id,
      revision: entry.guard.revision,
      workspaceId: entry.owner?.workspace_id,
      personId: entry.owner?.person_id,
      projectKey: entry.project,
    };
    if (!ctx.claimId || !ctx.sourceId || !ctx.revision || !ctx.workspaceId || !ctx.personId || !ctx.projectKey) {
      throw new LinearError('invalid', { sent: false });
    }
    if (typeof entry.input?.body !== 'string' || !entry.input.body.trim()) {
      throw new LinearError('invalid', { sent: false });
    }
    if (!router.hub.linear.projects.readable()) {
      throw new LinearError('offline', { sent: false });
    }
    if (!router.hub.linear.projects.uses(ctx.projectKey, ctx.workspaceId)) {
      throw new LinearError('workspace-changed', { sent: false });
    }
    if (router.hub.removingProjects?.has(ctx.projectKey)) throw new LinearError('not-allowed', { sent: false });
    const parts = parseProjectKey(ctx.projectKey);
    if (!parts) throw new LinearError('invalid', { sent: false });

    const snap = await readClaimSnapshot(router, entry, ctx);
    if (snap.error) throw snap.error;

    let handle;
    try { handle = await router.hub.linear.forProject(parts); }
    catch (error) {
      if (error instanceof LinearError) throw new LinearError(error.kind, { sent: false });
      throw new LinearError('offline', { sent: false });
    }
    const identity = handle.identity();
    if (!identity || identity.workspace.id !== ctx.workspaceId || identity.person.id !== ctx.personId) {
      throw new LinearError('workspace-changed', { sent: false });
    }

    const fence = makeFence(router, ctx, entry, snap, snap.comment.owner.thread_id);
    await verifyOwnerAndNotifications(router, ctx, snap, handle);
    await verifySourceAndParent(router, ctx, snap, handle);
    if (!fence()) throw new LinearError('workspace-changed', { sent: false });
    return fence;
  };
}

module.exports = { createGuard };
