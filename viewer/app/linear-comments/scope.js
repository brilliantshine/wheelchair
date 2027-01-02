'use strict';

const settings = require('../settings');
const { trackedIssues } = require('../linear-board/store');

const PRIORITY = ['link', 'tracked', 'project', 'team'];

function isSafeLinearIssueUrl(url) {
  if (typeof url !== 'string' || !url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'linear.app' || host.endsWith('.linear.app');
  } catch {
    return false;
  }
}

function isMatchingMention(mention, { personId, issueId } = {}) {
  return Boolean(
    mention &&
    typeof personId === 'string' && personId &&
    typeof issueId === 'string' && issueId &&
    mention.person_id === personId &&
    mention.issue_id === issueId
  );
}

function notifReady(status) {
  return Boolean(status && status.ready === true && !status.incomplete);
}

// Notifications.status() preserves the last completed cycle for the same account while a due
// poll is in flight or after failure; capture it even when ready is false so ordinary routing
// waits for two subsequent successful cycles rather than adding an extra cycle after recovery.
function hasNotifCycle(status) {
  return Boolean(
    status &&
    Number.isInteger(status.cycle) &&
    status.cycle >= 0 &&
    (status.ready === true || status.cycle > 0 || status.due === true)
  );
}

function isEligibleLinkThread(thread) {
  return Boolean(thread && !thread.archived && !thread.handed_off);
}

function isBoardCurrent(entry, hub, value, key, workspaceId, personId) {
  if (!entry || entry.on !== true) return false;
  if (hub.linear.projects.current(key) !== workspaceId) return false;
  if (hub.removingProjects?.has(key)) return false;
  if (settings.isDisconnected(value, entry.machine, entry.path)) return false;
  if (entry.workspace_id !== workspaceId || entry.read_workspace !== workspaceId) return false;
  if (personId && entry.read_person !== personId) return false;
  return true;
}

function sortLinkThreadIds(entry, threadIds) {
  return [...threadIds].sort((a, b) => {
    const roundDiff = (Number(entry.links?.[b]?.round) || 0) - (Number(entry.links?.[a]?.round) || 0);
    return roundDiff || a.localeCompare(b);
  });
}

async function resolveScope(hub, workspaceId, issueId, { isMention = false, issue = null, projectLeadsOn = null, personId = null } = {}) {
  const value = await settings.load(hub);
  const plOn = projectLeadsOn === null ? value.project_leads === 'on' : Boolean(projectLeadsOn);
  const boardsData = await hub.linearBoard.store.load();
  const threadsById = new Map((await hub.pollingThreads()).map(t => [t.id, t]));
  const projectEntries = boardsData?.projects || {};
  const issueRecord = issue && issue.id === issueId ? issue : null;
  const safeUrl = isSafeLinearIssueUrl(issueRecord?.url) ? issueRecord.url : null;
  const byLevel = { link: [], tracked: [], project: [], team: [] };

  for (const [key, entry] of Object.entries(projectEntries)) {
    if (!isBoardCurrent(entry, hub, value, key, workspaceId, personId)) continue;

    const linkThreadIds = [];
    for (const [threadId, link] of Object.entries(entry.links || {})) {
      if (link?.issue_id !== issueId) continue;
      if (isEligibleLinkThread(threadsById.get(threadId))) {
        linkThreadIds.push(threadId);
      }
    }

    if (linkThreadIds.length > 0) {
      byLevel.link.push({ key, entry, linkThreadIds: sortLinkThreadIds(entry, linkThreadIds) });
      continue;
    }

    if (trackedIssues(entry).has(issueId)) {
      byLevel.tracked.push({ key, entry, linkThreadIds: [] });
      continue;
    }

    if (entry.follow && issueRecord) {
      if (entry.follow.kind === 'project' && issueRecord.project_id && entry.follow.id === issueRecord.project_id) {
        byLevel.project.push({ key, entry, linkThreadIds: [] });
        continue;
      }
      if (entry.follow.kind === 'team' && issueRecord.team_id && entry.follow.id === issueRecord.team_id) {
        byLevel.team.push({ key, entry, linkThreadIds: [] });
      }
    }
  }

  for (const level of PRIORITY) {
    const candidates = byLevel[level];
    if (!candidates.length) continue;
    if (candidates.length === 1) {
      return {
        status: 'unique',
        level,
        projectKey: candidates[0].key,
        entry: candidates[0].entry,
        linkThreadIds: candidates[0].linkThreadIds,
        issue: issueRecord,
      };
    }
    let noticeKind = null;
    if (level === 'link') noticeKind = 'competing-links';
    else if (isMention && plOn) noticeKind = 'competing-scopes';
    return {
      status: 'tie',
      level,
      candidates: candidates.map(c => ({ key: c.key, entry: c.entry, linkThreadIds: c.linkThreadIds })),
      projectKeys: candidates.map(c => c.key).sort(),
      noticeKind,
      identifier: issueRecord?.identifier || null,
      url: safeUrl,
      issue: issueRecord,
    };
  }

  return { status: 'none', level: null, candidates: [], projectKeys: [], noticeKind: null, issue: issueRecord };
}

function captureScopeFence(router, workspaceId, issueId) {
  const { linear, linearBoard, removingProjects } = router.hub;
  const boards = linearBoard.store.data;
  const projects = linear.projects.entries;
  const settingsVersion = router.store.getSettingsVersion();
  const candidates = [];
  for (const [key, board] of Object.entries(boards?.projects || {})) {
    if (board.workspace_id !== workspaceId || !board.on) continue;
    const threads = Object.entries(board.links || {})
      .filter(([, link]) => link.issue_id === issueId)
      .map(([id]) => [id, router.store.getThreadVersion(id)]);
    candidates.push({ key, removing: removingProjects?.has(key), threads });
  }
  return () => linear.projects.readable() && linear.projects.entries === projects &&
    linearBoard.store.data === boards && router.store.getSettingsVersion() === settingsVersion &&
    candidates.every(({ key, removing, threads }) => removingProjects?.has(key) === removing &&
      threads.every(([id, version]) => router.store.getThreadVersion(id) === version));
}

async function ownsScope(hub, workspaceId, owner, issueId, handle, personId) {
  const issue = owner.role === 'project' ? await handle.issue(issueId) : null;
  const scope = await resolveScope(hub, workspaceId, issueId, { issue, personId });
  return scope.status === 'unique' && scope.projectKey === owner.project_key &&
    (owner.role !== 'thread' || (scope.level === 'link' && scope.linkThreadIds.includes(owner.thread_id)));
}

async function hasCurrentLink(hub, workspaceId, projectKey, threadId, issueId, personId = null) {
  const value = await settings.load(hub);
  const entry = await hub.linearBoard.store.get(projectKey);
  if (!isBoardCurrent(entry, hub, value, projectKey, workspaceId, personId)) return false;
  if (entry.links?.[threadId]?.issue_id !== issueId) return false;
  let thread;
  try { thread = await hub.threadSnapshot(threadId); } catch { return false; }
  return isEligibleLinkThread(thread);
}

module.exports = {
  PRIORITY,
  isSafeLinearIssueUrl,
  isMatchingMention,
  notifReady,
  hasNotifCycle,
  isEligibleLinkThread,
  isBoardCurrent,
  resolveScope,
  ownsScope,
  captureScopeFence,
  hasCurrentLink,
};
