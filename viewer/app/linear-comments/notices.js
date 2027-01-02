'use strict';

const { Store } = require('./store');
const { isSafeLinearIssueUrl, isMatchingMention, resolveScope } = require('./scope');

const NOTICE_BATCH_SIZE = 25;

function noticeSignature(notice) {
  if (!notice) return null;
  return JSON.stringify([notice.kind, notice.identifier, notice.url, [...(notice.project_keys || [])].sort()]);
}

function upsertNotice(data, workspaceId, issueId, { kind, identifier, url, projectKeys, sourceId, nowIso }) {
  const safeUrl = isSafeLinearIssueUrl(url) ? url : null;
  const ws = data.workspaces[workspaceId] || (data.workspaces[workspaceId] = { comments: {}, notices: {}, notice_cursor: 0, mentions: {} });
  const existing = ws.notices[issueId];
  const resolvedUrl = safeUrl || (isSafeLinearIssueUrl(existing?.url) ? existing.url : null);
  if (!identifier && !existing?.identifier) return false;
  if (!resolvedUrl) return false;
  const before = noticeSignature(existing);
  const sources = new Set(existing?.source_ids || []);
  if (sourceId) sources.add(sourceId);
  const next = {
    kind,
    identifier: identifier || existing.identifier,
    url: resolvedUrl,
    project_keys: [...projectKeys].sort(),
    source_ids: [...sources].sort(),
    updated_at: nowIso,
  };
  ws.notices[issueId] = next;
  return before !== noticeSignature(next);
}

function removeNotice(data, workspaceId, issueId) {
  const ws = data.workspaces[workspaceId];
  if (!ws || !Object.hasOwn(ws.notices, issueId)) return false;
  delete ws.notices[issueId];
  return true;
}

function removeSourceFromNotice(data, workspaceId, issueId, sourceId) {
  const ws = data.workspaces[workspaceId];
  const existing = ws?.notices?.[issueId];
  if (!existing) return false;
  const remaining = (existing.source_ids || []).filter(id => id !== sourceId);
  if (remaining.length === (existing.source_ids || []).length) return false;
  if (remaining.length === 0) {
    delete ws.notices[issueId];
    return true;
  }
  existing.source_ids = remaining;
  return false;
}

function noticesForProject(store, projectKey) {
  if (!store.loaded || store.unreadable) return [];
  const rows = [];
  for (const ws of Object.values(store.data.workspaces || {})) {
    for (const notice of Object.values(ws?.notices || {})) {
      if (!notice || !Array.isArray(notice.project_keys)) continue;
      if (!notice.project_keys.includes(projectKey)) continue;
      if (!notice.identifier || !isSafeLinearIssueUrl(notice.url)) continue;
      if (notice.kind !== 'competing-links' && notice.kind !== 'competing-scopes') continue;
      rows.push({ kind: notice.kind, identifier: notice.identifier, url: notice.url });
    }
  }
  rows.sort((a, b) => a.identifier.localeCompare(b.identifier) || a.kind.localeCompare(b.kind));
  return rows;
}

function handleMatchesWorkspace(handle, workspaceId) {
  try {
    return Boolean(handle && handle.identity?.()?.workspace?.id === workspaceId);
  } catch {
    return false;
  }
}

async function checkOpenNoticeSources(router, workspaceId, handle) {
  if (!handle || typeof handle.commentIds !== 'function') return false;
  if (!router.hub.linear.projects.readable() || !handleMatchesWorkspace(handle, workspaceId)) return false;
  let snapshot;
  try {
    snapshot = await router.store.read(data => {
      const ws = data.workspaces[workspaceId];
      if (!ws) return null;
      const allIds = [];
      const seen = new Set();
      for (const notice of Object.values(ws.notices || {})) {
        for (const id of notice.source_ids || []) {
          if (!seen.has(id)) {
            seen.add(id);
            allIds.push(id);
          }
        }
      }
      allIds.sort();
      if (!allIds.length) return null;
      const start = (ws.notice_cursor || 0) % allIds.length;
      const batch = [];
      for (let i = 0; i < Math.min(NOTICE_BATCH_SIZE, allIds.length); i++) {
        batch.push(allIds[(start + i) % allIds.length]);
      }
      const nextCursor = (start + batch.length) % allIds.length;
      return { batch, nextCursor, prevCursor: ws.notice_cursor || 0 };
    });
  } catch { return false; }
  if (!snapshot) return false;

  let existingIds;
  try {
    const result = await handle.commentIds(snapshot.batch);
    if (!handleMatchesWorkspace(handle, workspaceId)) return false;
    if (!Array.isArray(result)) return false;
    existingIds = new Set(result);
  } catch {
    return false;
  }

  const missing = snapshot.batch.filter(id => !existingIds.has(id));
  const { committed, result: bumped } = await router.store.mutate(ctx => {
    const ws = ctx.workspace(workspaceId);
    let changed = false;
    let noticeChanged = false;
    if (ws.notice_cursor !== snapshot.nextCursor) {
      ws.notice_cursor = snapshot.nextCursor;
      changed = true;
    }
    if (missing.length) {
      const missingSet = new Set(missing);
      for (const [issueId, notice] of Object.entries(ws.notices || {})) {
        const beforeCount = (notice.source_ids || []).length;
        const remaining = (notice.source_ids || []).filter(id => !missingSet.has(id));
        if (remaining.length === beforeCount) continue;
        changed = true;
        if (remaining.length === 0) {
          delete ws.notices[issueId];
          noticeChanged = true;
        } else {
          notice.source_ids = remaining;
        }
      }
      for (const commentId of missing) {
        const record = ws.comments[commentId];
        if (record && record.status !== 'posted' && record.status !== 'closed') {
          record.status = 'closed';
          record.close_reason = 'source-deleted';
          record.active_offer = null;
          ctx.dropRefsFor(workspaceId, commentId);
          ctx.bumpFence(workspaceId, commentId);
          ctx.bumpAuthority(workspaceId);
          changed = true;
        }
      }
    }
    return changed ? noticeChanged : Store.NO_CHANGE;
  }, { fence: () => router.hub.linear.projects.readable() && handleMatchesWorkspace(handle, workspaceId) });
  if (committed && bumped) router.hub.bumpSettingsRevision('linear');
  return Boolean(committed && bumped);
}

async function revalidateOpenNotices(router, workspaceId, handle = null) {
  if (!handle || !router.hub.linear.projects.readable() || !handleMatchesWorkspace(handle, workspaceId)) return false;
  let openEntries;
  let personId = null;
  try { personId = handle.identity?.()?.person?.id || null; } catch { return false; }
  try {
    openEntries = await router.store.read(data => {
      const ws = data.workspaces[workspaceId];
      if (!ws) return [];
      return Object.entries(ws.notices || {}).map(([issueId, notice]) => ({
        issueId,
        kind: notice.kind,
        sourceIds: [...(notice.source_ids || [])],
        hasMention: (notice.source_ids || []).some(id => {
          const rec = ws.comments?.[id];
          if (rec?.mention_verified && (!personId || rec.account_person_id === personId)) return true;
          return personId ? isMatchingMention(ws.mentions?.[id], { personId, issueId }) : false;
        }),
      }));
    });
  } catch { return false; }
  if (!openEntries.length) return false;

  const updates = [];
  for (const item of openEntries) {
    let issueRecord = null;
    if (handle) {
      try {
        if (!handleMatchesWorkspace(handle, workspaceId)) return false;
        issueRecord = await handle.issue(item.issueId);
        if (!handleMatchesWorkspace(handle, workspaceId)) return false;
      } catch (error) {
        if (error?.kind === 'not-found') {
          updates.push({ action: 'clear', issueId: item.issueId });
          continue;
        }
        // Keep notice open on transient read failure instead of falling back to stale cache.
        continue;
      }
    } else {
      continue;
    }
    const scope = await resolveScope(router.hub, workspaceId, item.issueId, {
      isMention: item.hasMention,
      issue: issueRecord,
      personId,
    });
    if (scope.status !== 'tie' || !scope.noticeKind) {
      updates.push({ action: 'clear', issueId: item.issueId });
    } else if (scope.identifier && scope.url) {
      updates.push({
        action: 'update',
        issueId: item.issueId,
        kind: scope.noticeKind,
        identifier: scope.identifier,
        url: scope.url,
        projectKeys: scope.projectKeys,
      });
    }
  }
  if (!updates.length) return false;

  const { committed, result: bumped } = await router.store.mutate(ctx => {
    const nowIso = new Date(router.hub.now()).toISOString();
    let changed = false;
    for (const u of updates) {
      if (u.action === 'clear') {
        if (removeNotice(ctx.data, workspaceId, u.issueId)) changed = true;
      } else if (upsertNotice(ctx.data, workspaceId, u.issueId, {
        kind: u.kind, identifier: u.identifier, url: u.url, projectKeys: u.projectKeys, nowIso,
      })) {
        changed = true;
      }
    }
    return changed ? true : Store.NO_CHANGE;
  }, { fence: () => router.hub.linear.projects.readable() && handleMatchesWorkspace(handle, workspaceId) });
  if (committed && bumped) router.hub.bumpSettingsRevision('linear');
  return Boolean(committed && bumped);
}

module.exports = {
  NOTICE_BATCH_SIZE,
  upsertNotice,
  removeNotice,
  removeSourceFromNotice,
  noticesForProject,
  checkOpenNoticeSources,
  revalidateOpenNotices,
};
