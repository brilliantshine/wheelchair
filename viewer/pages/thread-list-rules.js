(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WCThreadListRules = api;
})(typeof window === 'object' ? window : null, function () {
  'use strict';

  const openAfterDone = new Set(['building', 'review', 'verifying', 'verified', 'awaiting_done']);
  const isUnopenedStub = t => !!t?.stub && !(t.sessions || []).length;
  const isBlockedStub = t => isUnopenedStub(t) && !t.ready && (t.depends_on_parent || t.waiting_on_parent);
  const needsYouOf = (t, waiting = {}) => !!t && (t.status ? !!t.status.needs_you : waiting[t.id] > 0);
  const isWorking = t => !!t && (t.status ? !!t.status.working
    : !t.archived && (t.sessions || []).some(s => s.role === 'lead' && s.live && s.ready && s.turn_ended === false));

  function orderGroups(groups) {
    return [...groups].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'accent' })
      || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  function hasNewerWork(t, stage) {
    return !!t?.status?.done && (openAfterDone.has(t.status.key) || openAfterDone.has(stage));
  }

  function isFinished(t, stage) {
    const status = t.status;
    return !!(t.done_card || status?.done || status?.merged || ['done', 'merged'].includes(status?.key))
      && !hasNewerWork(t, stage);
  }

  function isReopenedMerge(item, member) {
    return item.state === 'merged' && item.owned && !member?.archived && hasNewerWork(member, item.stage);
  }

  function memberSection(item, member) {
    if (isReopenedMerge(item, member)) return 'active';
    if (['merged', 'archived'].includes(item.state)) return 'done';
    if (item.state === 'waiting' || (item.state === 'open' && isBlockedStub(member))) return 'waiting';
    if (item.state === 'open' && item.owned && member && !member.archived && !isUnopenedStub(member)) {
      if (isFinished(member, item.stage)) return 'done';
      return 'active';
    }
    return 'other';
  }

  function classifyPackage(items, byId, currentId, waiting) {
    const visible = [];
    const hidden = { waiting: [], done: [], other: [] };
    const counts = { active: 0, waiting: 0, done: 0, other: 0 };
    for (const item of items) {
      const member = byId.get(item.thread_id);
      const section = memberSection(item, member);
      counts[section]++;
      if (section === 'active' || (member && (member.id === currentId || (!member.archived && needsYouOf(member, waiting))))) {
        visible.push(item);
      } else {
        hidden[section].push(item);
      }
    }
    return { visible, hidden, counts };
  }

  function groupSignals(members, lead, byId, waiting) {
    const reachable = new Map();
    const active = new Set();
    for (const t of members) {
      reachable.set(t.id, t);
      if (t.package) {
        for (const item of t.package.items || []) {
          const member = byId.get(item.thread_id);
          if (!member) continue;
          reachable.set(member.id, member);
          if (!member.assistant && !member.project_lead && !member.package && memberSection(item, member) === 'active') active.add(member.id);
        }
      } else if (!t.assistant && !t.project_lead && !t.archived && !t.handed_off && t.sessions?.length && !isFinished(t)) {
        active.add(t.id);
      }
    }
    if (lead) reachable.set(lead.id, lead);
    let attention = 0;
    let working = false;
    for (const t of reachable.values()) {
      if (t.archived || t.assistant) continue;
      if (needsYouOf(t, waiting)) attention++;
      if (isWorking(t)) working = true;
    }
    return { active: active.size, attention, working, signal: attention ? 'attention' : working ? 'working' : '' };
  }

  return { orderGroups, groupSignals, classifyPackage, isReopenedMerge, isUnopenedStub, isBlockedStub, isWorking, needsYouOf };
});
