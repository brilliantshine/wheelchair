'use strict';

const settings = require('../settings');
const { Store } = require('./store');
const { isBoardCurrent, isMatchingMention, notifReady, hasNotifCycle, resolveScope } = require('./scope');
const {
  upsertNotice,
  removeNotice,
  removeSourceFromNotice,
  noticesForProject,
  checkOpenNoticeSources,
  revalidateOpenNotices,
} = require('./notices');
const {
  parseProjectKey,
  resolveThreadLead,
  findProjectLeadThread,
  projectLeadHoldReason,
  wakeProjectLead,
} = require('./lifecycle');
const { canDeliver, deliverOffer, offerTo } = require('./delivery');
const { createGuard } = require('./guard');
const { act } = require('./actions');

const WATCHER_NAME = 'comments';

class LinearComments {
  constructor(hub) {
    this.hub = hub;
    this.store = new Store(hub);
    this.guard = createGuard(this);
    this.watchedProjects = new Set();
    this.wakingProjects = new Map();
    this.processing = false;
    this.closed = false;
    this.registered = false;
    this.unsubMentions = null;
  }

  register() {
    if (this.registered) return;
    this.registered = true;
    this.hub.linear.setCommentGuard(this.guard);
    this.hub.linear.onSettled('comment:', result => this.onSettled(result));
    this.hub.linear.onWorkspaceLost(key => this.workspaceLost(key));
  }

  syncMentionSubscription(enabled) {
    if (enabled && !this.unsubMentions) {
      this.unsubMentions = this.hub.linear.onCommentMentions(payload => this.onMentions(payload));
    } else if (!enabled && this.unsubMentions) {
      const unsub = this.unsubMentions;
      this.unsubMentions = null;
      unsub();
    }
  }

  async load() {
    await this.store.init();
    try {
      const boardsData = await this.hub.linearBoard.store.load();
      const hasEnabledBoard = Object.values(boardsData?.projects || {}).some(b => b && b.on === true);
      this.syncMentionSubscription(hasEnabledBoard);
    } catch { /* syncWatchers retries on tick */ }
  }

  async init() {
    this.register();
    if (!this.store.loaded) await this.store.init();
    await this.syncWatchers();
  }

  noteThreadChanged(threadId) {
    this.store.noteThreadChanged(threadId);
  }

  noteSettingsChanged() {
    this.store.noteSettingsChanged();
  }

  notices(projectKey) {
    return noticesForProject(this.store, projectKey);
  }

  act(thread, callingSession, input) {
    return act(this, thread, callingSession, input);
  }

  canDeliver(thread, leadName, ref) {
    return canDeliver(this, thread, leadName, ref);
  }

  deliverOffer(workspaceId, commentId, offerId, options) {
    return deliverOffer(this, workspaceId, commentId, offerId, options);
  }

  async boardTurnedOff(projectKey) {
    await this.retireProject(projectKey, 'board-off');
    await this.syncWatchers().catch(() => {});
  }

  async syncWatchers() {
    if (this.closed) return;
    const entries = this.hub.linear.projects.entries || {};
    let value, boardsData;
    try {
      value = await settings.load(this.hub);
      boardsData = await this.hub.linearBoard.store.load();
    } catch { return; }
    const boards = boardsData?.projects || {};
    const wanted = new Set();
    for (const [key, item] of Object.entries(entries)) {
      if (!item?.workspace_id) continue;
      if (this.hub.removingProjects?.has(key)) continue;
      if (settings.isDisconnected(value, item.machine, item.path)) continue;
      const board = boards[key];
      if (!board || board.on !== true || board.workspace_id !== item.workspace_id) continue;
      wanted.add(key);
      if (!this.watchedProjects.has(key)) {
        try {
          await this.hub.linear.watch({ machine: item.machine, project: item.path, name: WATCHER_NAME }, event => this.onWatcherEvent(event));
          this.watchedProjects.add(key);
        } catch { /* Retry on next tick. */ }
      }
    }
    for (const key of [...this.watchedProjects]) {
      if (wanted.has(key)) continue;
      const parts = parseProjectKey(key);
      if (parts) {
        await this.hub.linear.unwatch({ machine: parts.machine, project: parts.project, name: WATCHER_NAME }).catch(() => {});
      }
      this.watchedProjects.delete(key);
      await this.retireProject(key, 'board-off').catch(() => {});
    }
    this.syncMentionSubscription(wanted.size > 0);
  }

  isOutgoing(record, handle) {
    return record.agent_written === true || handle.writes.hasOutgoingComment(record.id);
  }

  async onWatcherEvent(event) {
    if (this.closed || !event || typeof event.current !== 'function' || !event.current()) return;
    if (event.type === 'reset') return;
    if (event.type !== 'change' || event.kind !== 'comment') return;
    const record = event.record;
    if (!record?.id || !record.issue_id || !record.updated_at) return;

    const workspaceId = event.workspace_id;
    let handle;
    try {
      handle = await this.hub.linear.forProject({ machine: event.machine, project: event.project });
    } catch { return; }
    if (!event.current()) return;

    let identity;
    try { identity = handle.identity(); } catch { return; }
    if (!identity || identity.workspace.id !== workspaceId) return;
    const personId = identity.person.id;

    // Writes owns outgoing comment ID suppression (alongside exact AGENT_LINE suffix).
    if (this.isOutgoing(record, handle)) return;

    const notifStatus = handle.notifications?.status?.() || null;
    const hasCycle = hasNotifCycle(notifStatus);
    const nowIso = new Date(this.hub.now()).toISOString();
    const fence = () => {
      if (this.closed || !event.current()) return false;
      const ws = this.hub.linear.items.get(workspaceId);
      const owner = ws?.signin?.owner?.();
      return Boolean(owner && owner.workspace_id === workspaceId && owner.person_id === personId);
    };

    const { committed } = await this.store.mutate(tx => {
      const ws = tx.workspace(workspaceId);
      const existing = ws.comments[record.id];
      const hasMention = isMatchingMention(ws.mentions?.[record.id], { personId, issueId: record.issue_id });

      if (!existing) {
        ws.comments[record.id] = {
          id: record.id,
          issue_id: record.issue_id,
          parent_id: record.parent_id || null,
          author_id: record.author?.id || null,
          revision: record.updated_at,
          account_person_id: personId,
          mention_verified: hasMention,
          handed_off_from_project: false,
          status: 'pending',
          owner: null,
          claim: null,
          active_offer: null,
          declined_revision: null,
          observed_cycle: hasCycle ? notifStatus.cycle : null,
          wait_until_cycle: hasCycle && !hasMention ? notifStatus.cycle + 2 : null,
          updated_at: nowIso,
        };
        tx.bumpFence(workspaceId, record.id);
        tx.bumpAuthority(workspaceId);
        return true;
      }

      if (existing.revision === record.updated_at && existing.account_person_id === personId) {
        return Store.NO_CHANGE;
      }
      if (Date.parse(record.updated_at) < Date.parse(existing.revision)) {
        return Store.NO_CHANGE;
      }
      if (existing.status === 'posted') {
        return Store.NO_CHANGE;
      }
      if (existing.status === 'claimed') {
        if (existing.revision === record.updated_at) return Store.NO_CHANGE;
        // Preserve route_retired, owner, claim, and claimant account while a claim is unresolved;
        // advancing revision forces the send-time guard to refuse the stale draft.
        existing.revision = record.updated_at;
        existing.updated_at = nowIso;
        if (hasMention && existing.account_person_id === personId) existing.mention_verified = true;
        existing.active_offer = null;
        existing.declined_revision = null;
        tx.dropRefsFor(workspaceId, record.id);
        tx.bumpFence(workspaceId, record.id);
        tx.bumpAuthority(workspaceId);
        return true;
      }

      const accountChanged = existing.account_person_id !== personId;
      existing.revision = record.updated_at;
      existing.issue_id = record.issue_id;
      existing.parent_id = record.parent_id || existing.parent_id || null;
      existing.account_person_id = personId;
      existing.updated_at = nowIso;
      delete existing.route_retired;
      if (hasMention) existing.mention_verified = true;
      else if (accountChanged) {
        existing.mention_verified = false;
        existing.handed_off_from_project = false;
        existing.owner = null;
      }
      existing.active_offer = null;
      existing.declined_revision = null;
      existing.status = 'pending';
      if (!existing.mention_verified && hasCycle) {
        existing.observed_cycle = notifStatus.cycle;
        existing.wait_until_cycle = notifStatus.cycle + 2;
      } else if (!existing.mention_verified) {
        existing.observed_cycle = null;
        existing.wait_until_cycle = null;
      }
      tx.dropRefsFor(workspaceId, record.id);
      tx.bumpFence(workspaceId, record.id);
      tx.bumpAuthority(workspaceId);
      return true;
    }, { fence });

    if (committed) {
      await this.processComment(workspaceId, record.id, handle).catch(() => {});
    }
  }

  async onMentions(payload) {
    if (this.closed || !payload || typeof payload.current !== 'function' || !payload.current()) return;
    const { workspace_id: workspaceId, person_id: personId, items } = payload;
    if (!workspaceId || !personId || !Array.isArray(items) || !items.length) return;

    const nowIso = new Date(this.hub.now()).toISOString();
    const fence = () => {
      if (this.closed || !payload.current()) return false;
      const ws = this.hub.linear.items.get(workspaceId);
      const owner = ws?.signin?.owner?.();
      return Boolean(owner && owner.workspace_id === workspaceId && owner.person_id === personId);
    };

    const { committed, result: toPromote } = await this.store.mutate(tx => {
      const ws = tx.workspace(workspaceId);
      let changed = false;
      const promote = [];
      for (const item of items) {
        if (!item || !item.comment_id || !item.issue_id || item.person_id !== personId) continue;
        const prev = ws.mentions[item.comment_id];
        if (prev && prev.id === item.id && prev.updated_at === item.updated_at && prev.person_id === item.person_id && prev.issue_id === item.issue_id) continue;
        if (prev && prev.person_id === personId && Date.parse(prev.updated_at) > Date.parse(item.updated_at)) continue;
        ws.mentions[item.comment_id] = {
          id: item.id,
          comment_id: item.comment_id,
          issue_id: item.issue_id,
          person_id: item.person_id,
          created_at: item.created_at || null,
          updated_at: item.updated_at || null,
          received_at: nowIso,
        };
        changed = true;
        const existing = ws.comments[item.comment_id];
        if (existing && existing.status !== 'posted' && existing.status !== 'closed' && existing.issue_id === item.issue_id && existing.account_person_id === personId) {
          promote.push(item.comment_id);
        }
      }
      if (!changed) return Store.NO_CHANGE;
      tx.bumpAuthority(workspaceId);
      return promote;
    }, { fence });

    if (committed && Array.isArray(toPromote)) {
      for (const commentId of toPromote) {
        await this.promoteMention(workspaceId, commentId);
      }
    }
  }

  async promoteMention(workspaceId, commentId) {
    const value = await settings.load(this.hub);
    const plOn = value.project_leads === 'on';
    const { committed } = await this.store.mutate(tx => {
      const ws = tx.workspace(workspaceId);
      const comment = ws.comments[commentId];
      if (!comment || comment.status === 'posted' || comment.status === 'closed') return Store.NO_CHANGE;
      if (!isMatchingMention(ws.mentions[commentId], { personId: comment.account_person_id, issueId: comment.issue_id })) {
        return Store.NO_CHANGE;
      }
      const alreadyMention = comment.mention_verified;
      comment.mention_verified = true;
      if (plOn && !comment.handed_off_from_project && comment.owner?.role !== 'project') {
        if (!comment.claim?.may_exist) comment.owner = null;
        comment.active_offer = null;
        comment.declined_revision = null;
        if (comment.status !== 'claimed') comment.status = 'pending';
        tx.dropRefsFor(workspaceId, commentId);
        tx.bumpFence(workspaceId, commentId);
        tx.bumpAuthority(workspaceId);
        return true;
      }
      if (!alreadyMention) {
        comment.wait_until_cycle = null;
        tx.bumpFence(workspaceId, commentId);
        tx.bumpAuthority(workspaceId);
        return true;
      }
      return Store.NO_CHANGE;
    });
    if (committed) await this.processComment(workspaceId, commentId).catch(() => {});
  }

  async recordEditedSource(workspaceId, source, personId) {
    if (!source?.id || !source.updated_at) return;
    const nowIso = new Date(this.hub.now()).toISOString();
    await this.store.mutate(tx => {
      const ws = tx.workspace(workspaceId);
      const comment = ws.comments[source.id];
      if (!comment || comment.status === 'posted' || comment.status === 'closed') return Store.NO_CHANGE;
      if (Date.parse(source.updated_at) <= Date.parse(comment.revision)) return Store.NO_CHANGE;
      comment.revision = source.updated_at;
      comment.account_person_id = personId || comment.account_person_id;
      comment.active_offer = null;
      comment.declined_revision = null;
      if (comment.status !== 'claimed') comment.status = 'pending';
      comment.updated_at = nowIso;
      tx.dropRefsFor(workspaceId, source.id);
      tx.bumpFence(workspaceId, source.id);
      tx.bumpAuthority(workspaceId);
      return true;
    }).catch(() => {});
  }

  async closeSource(workspaceId, commentId, reason) {
    const { committed, result: bumped } = await this.store.mutate(tx => {
      const ws = tx.workspace(workspaceId);
      const comment = ws.comments[commentId];
      if (!comment || comment.status === 'posted' || comment.status === 'closed') return Store.NO_CHANGE;
      comment.status = 'closed';
      comment.close_reason = reason;
      comment.active_offer = null;
      tx.dropRefsFor(workspaceId, commentId);
      tx.bumpFence(workspaceId, commentId);
      tx.bumpAuthority(workspaceId);
      return comment.issue_id ? removeSourceFromNotice(tx.data, workspaceId, comment.issue_id, commentId) : false;
    }).catch(() => ({ committed: false, result: false }));
    if (committed && bumped) this.hub.bumpSettingsRevision('linear');
  }

  async onSettled(result) {
    if (!result?.key?.startsWith('comment:')) return;
    const claimId = result.key.slice('comment:'.length);
    const workspaceId = result.workspace_id;
    if (!workspaceId || !claimId) return;

    await this.store.mutate(tx => {
      const ws = tx.data.workspaces[workspaceId];
      if (!ws) return Store.NO_CHANGE;
      for (const comment of Object.values(ws.comments)) {
        if (comment.claim?.claim_id !== claimId) continue;
        if (result.ok) {
          comment.status = 'posted';
          comment.posted_id = result.id || comment.claim.outgoing_id;
          comment.active_offer = null;
          delete comment.route_retired;
          tx.dropRefsFor(workspaceId, comment.id);
        } else if (result.may_exist) {
          comment.claim.may_exist = true;
        } else if (!comment.claim.may_exist) {
          comment.claim = null;
          if (result.kind === 'not-found') {
            comment.status = 'closed';
            comment.close_reason = 'source-deleted';
            comment.active_offer = null;
            tx.dropRefsFor(workspaceId, comment.id);
          } else if (comment.route_retired) {
            comment.status = 'closed';
            comment.close_reason = comment.route_retired;
            comment.active_offer = null;
            tx.dropRefsFor(workspaceId, comment.id);
          } else if (comment.status === 'claimed') {
            comment.status = comment.active_offer ? 'offered' : 'pending';
          }
        }
        tx.bumpFence(workspaceId, comment.id);
        tx.bumpAuthority(workspaceId);
        return true;
      }
      return Store.NO_CHANGE;
    }).catch(() => {});
  }

  async retireProject(projectKey, reason) {
    if (!this.store.loaded || this.store.unreadable) return;
    const { committed, result: bumped } = await this.store.mutate(tx => {
      let changed = false;
      let noticeChanged = false;
      for (const [workspaceId, ws] of Object.entries(tx.data.workspaces)) {
        for (const comment of Object.values(ws.comments || {})) {
          if (comment.status === 'posted' || comment.status === 'closed') continue;
          if (comment.owner?.project_key !== projectKey && comment.claim?.project_key !== projectKey) continue;
          comment.active_offer = null;
          tx.dropRefsFor(workspaceId, comment.id);
          if (comment.claim) {
            comment.route_retired = reason;
          } else {
            comment.owner = null;
            comment.status = 'closed';
            comment.close_reason = reason;
          }
          tx.bumpFence(workspaceId, comment.id);
          tx.bumpAuthority(workspaceId);
          changed = true;
        }
        for (const [issueId, notice] of Object.entries(ws.notices || {})) {
          if ((notice.project_keys || []).includes(projectKey)) {
            const nextKeys = notice.project_keys.filter(k => k !== projectKey);
            if (nextKeys.length < 2) delete ws.notices[issueId];
            else notice.project_keys = nextKeys;
            changed = true;
            noticeChanged = true;
          }
        }
      }
      return changed ? noticeChanged : Store.NO_CHANGE;
    }).catch(() => ({ committed: false, result: false }));
    if (committed && bumped) this.hub.bumpSettingsRevision('linear');
  }

  async workspaceLost(projectKey) {
    await this.retireProject(projectKey, 'workspace-changed');
  }

  async findHandleForWorkspace(workspaceId) {
    if (!this.hub.linear.projects.readable()) return null;
    for (const [key, item] of Object.entries(this.hub.linear.projects.entries || {})) {
      if (item.workspace_id !== workspaceId) continue;
      if (this.hub.removingProjects?.has(key)) continue;
      try {
        const handle = await this.hub.linear.forProject({ machine: item.machine, project: item.path });
        if (handle.identity()?.workspace?.id === workspaceId) return handle;
      } catch { /* try next */ }
    }
    return null;
  }

  async reconcileClaim(workspaceId, commentId) {
    if (!this.hub.linear.projects.readable()) return;
    const snap = await this.store.read(data => {
      const rec = data.workspaces[workspaceId]?.comments?.[commentId];
      return rec && rec.status === 'claimed' && rec.claim ? structuredClone(rec) : null;
    }).catch(() => null);
    if (!snap) return;

    const projectKey = snap.claim.project_key || snap.owner?.project_key;
    const parts = projectKey ? parseProjectKey(projectKey) : null;
    if (!parts || !this.hub.linear.projects.uses(projectKey, workspaceId)) return;

    let handle;
    try { handle = await this.hub.linear.forProject(parts); } catch { return; }
    let identity;
    try { identity = handle.identity(); } catch { return; }
    if (!identity || identity.workspace.id !== workspaceId || !this.hub.linear.projects.uses(projectKey, workspaceId)) return;

    let receipt;
    try { receipt = handle.writes.get(`comment:${snap.claim.claim_id}`); } catch { return; }
    if (receipt) {
      if (receipt.status === 'settled') {
        await this.onSettled({
          key: `comment:${snap.claim.claim_id}`,
          workspace_id: workspaceId,
          id: receipt.id,
          ok: receipt.ok,
          kind: receipt.kind,
          may_exist: Boolean(receipt.may_exist),
        });
      }
      if (receipt.may_exist) {
        await this.probePostedById(workspaceId, commentId, snap.claim, handle, {
          projectKey,
          personId: identity.person.id,
          releaseOnAbsent: false,
        });
      }
      return;
    }

    // Receipt absent: pre-admission crash, >30d aged-out receipt, or rotated account hiding the prior owner's entry.
    // On a rotated account, never release an admitted or recorded outgoing claim on not-found.
    let hasOutgoing = false;
    try { hasOutgoing = Boolean(handle.writes.hasOutgoingComment(snap.claim.outgoing_id)); } catch { return; }
    const sameAccount = !snap.claim.account_person_id || snap.claim.account_person_id === identity.person.id;
    const releaseOnAbsent = !snap.claim.may_exist && (sameAccount || (!snap.claim.admitted && !hasOutgoing));
    await this.probePostedById(workspaceId, commentId, snap.claim, handle, {
      projectKey,
      personId: identity.person.id,
      releaseOnAbsent,
    });
  }

  async probePostedById(workspaceId, commentId, claim, handle, { projectKey, personId = null, releaseOnAbsent = false } = {}) {
    const stillBound = () => {
      if (!this.hub.linear.projects.readable()) return false;
      if (projectKey && !this.hub.linear.projects.uses(projectKey, workspaceId)) return false;
      try {
        const current = handle.identity();
        if (!current || current.workspace.id !== workspaceId) return false;
        if (personId && current.person.id !== personId) return false;
        return true;
      } catch { return false; }
    };
    if (!stillBound()) return;
    try {
      const found = await handle.comment(claim.outgoing_id);
      if (!stillBound()) return;
      if (found?.id === claim.outgoing_id) {
        await this.onSettled({
          key: `comment:${claim.claim_id}`,
          workspace_id: workspaceId,
          id: found.id,
          ok: true,
        });
      }
    } catch (error) {
      if (releaseOnAbsent && error?.kind === 'not-found' && stillBound()) {
        await this.store.mutate(tx => {
          const rec = tx.workspace(workspaceId).comments[commentId];
          if (!rec || rec.claim?.claim_id !== claim.claim_id || rec.claim?.may_exist) return Store.NO_CHANGE;
          rec.claim = null;
          if (rec.route_retired) {
            rec.status = 'closed';
            rec.close_reason = rec.route_retired;
            rec.active_offer = null;
            tx.dropRefsFor(workspaceId, commentId);
          } else {
            rec.status = rec.active_offer ? 'offered' : 'pending';
          }
          tx.bumpFence(workspaceId, commentId);
          tx.bumpAuthority(workspaceId);
          return true;
        }, { fence: stillBound }).catch(() => {});
      }
    }
  }

  async holdComment(workspaceId, commentId, projectKey, role, reason, threadId = null) {
    await this.store.mutate(tx => {
      const rec = tx.workspace(workspaceId).comments[commentId];
      if (!rec || rec.status === 'posted' || rec.status === 'closed' || rec.status === 'claimed') return Store.NO_CHANGE;
      rec.status = 'held';
      rec.hold_reason = reason;
      rec.owner = { role, project_key: projectKey, ...(threadId ? { thread_id: threadId } : {}) };
      rec.active_offer = null;
      tx.dropRefsFor(workspaceId, commentId);
      tx.bumpFence(workspaceId, commentId);
      tx.bumpAuthority(workspaceId);
      return true;
    }).catch(() => {});
  }

  async closeRetiredComment(workspaceId, commentId, reason) {
    await this.closeSource(workspaceId, commentId, reason);
  }

  async processComment(workspaceId, commentId, providedHandle = null) {
    const snap = await this.store.read(data => {
      const comment = data.workspaces[workspaceId]?.comments?.[commentId];
      return comment ? structuredClone(comment) : null;
    }).catch(() => null);
    if (!snap || snap.status === 'posted' || snap.status === 'closed' || snap.status === 'claimed' || snap.route_retired) return;
    if (snap.declined_revision && snap.declined_revision === snap.revision) return;

    if (!this.hub.linear.projects.readable()) return;
    const handle = providedHandle || await this.findHandleForWorkspace(workspaceId);
    if (!handle) return;
    let identity;
    try { identity = handle.identity(); } catch { return; }
    if (!identity || identity.workspace.id !== workspaceId || identity.person.id !== snap.account_person_id) return;

    // Hold new offers (both ordinary and positive mentions) while the notification feed is unavailable or incomplete,
    // while still recording the account's current completed cycle count so recovery waits two subsequent cycles.
    if (!handle.notifications) return;
    const notifStatus = handle.notifications.status();
    const isMention = Boolean(snap.mention_verified);
    if (!isMention && (snap.wait_until_cycle === null || snap.wait_until_cycle === undefined) && hasNotifCycle(notifStatus)) {
      await this.store.mutate(tx => {
        const rec = tx.workspace(workspaceId).comments[commentId];
        if (!rec || rec.wait_until_cycle != null) return Store.NO_CHANGE;
        rec.observed_cycle = notifStatus.cycle;
        rec.wait_until_cycle = notifStatus.cycle + 2;
        return true;
      });
      return;
    }
    if (!notifReady(notifStatus)) return;
    if (!isMention && notifStatus.cycle < snap.wait_until_cycle) return;

    const value = await settings.load(this.hub);
    const plOn = value.project_leads === 'on';

    // Always read fresh issue metadata from Linear; never fall back to stale board cache.
    let issueRecord;
    try {
      issueRecord = await handle.issue(snap.issue_id);
    } catch (error) {
      if (error?.kind === 'not-found') {
        await this.closeSource(workspaceId, commentId, 'issue-deleted');
      }
      return;
    }

    // If a pinned thread-level hold/offer exists, never migrate it casually to a new or unlinked thread.
    if (snap.owner?.role === 'thread' && snap.owner.thread_id && !(isMention && plOn && !snap.handed_off_from_project)) {
      const boardEntry = await this.hub.linearBoard.store.get(snap.owner.project_key);
      if (!isBoardCurrent(boardEntry, this.hub, value, snap.owner.project_key, workspaceId, identity.person.id) ||
          boardEntry.links?.[snap.owner.thread_id]?.issue_id !== snap.issue_id) {
        await this.closeRetiredComment(workspaceId, commentId, 'destination-removed');
        return;
      }
      const target = await resolveThreadLead(this.hub, snap.owner.project_key, [snap.owner.thread_id]);
      if (!target) {
        await this.closeRetiredComment(workspaceId, commentId, 'destination-removed');
        return;
      }
      if (!target.live) {
        await this.holdComment(workspaceId, commentId, snap.owner.project_key, 'thread', 'lead-unavailable', target.thread.id);
        return;
      }
      await offerTo(this, workspaceId, commentId, snap.revision, snap.owner.project_key, 'thread', target.thread, target.lead);
      return;
    }

    const scope = await resolveScope(this.hub, workspaceId, snap.issue_id, {
      isMention,
      issue: issueRecord,
      projectLeadsOn: plOn,
      personId: identity.person.id,
    });

    const nowIso = new Date(this.hub.now()).toISOString();
    if (scope.status === 'tie') {
      const { committed, result: bumped } = await this.store.mutate(tx => {
        let noticeChanged = false;
        if (scope.noticeKind && scope.identifier && scope.url) {
          noticeChanged = upsertNotice(tx.data, workspaceId, snap.issue_id, {
            kind: scope.noticeKind,
            identifier: scope.identifier,
            url: scope.url,
            projectKeys: scope.projectKeys,
            sourceId: commentId,
            nowIso,
          });
        }
        const rec = tx.workspace(workspaceId).comments[commentId];
        if (rec && rec.status !== 'posted' && rec.status !== 'closed') {
          rec.status = 'held';
          rec.hold_reason = scope.noticeKind || 'tie';
          rec.active_offer = null;
          tx.dropRefsFor(workspaceId, commentId);
          tx.bumpFence(workspaceId, commentId);
          tx.bumpAuthority(workspaceId);
          return noticeChanged;
        }
        return noticeChanged ? true : Store.NO_CHANGE;
      });
      if (committed && bumped) this.hub.bumpSettingsRevision('linear');
      return;
    }

    if (scope.status === 'none') {
      await this.store.mutate(tx => {
        const rec = tx.workspace(workspaceId).comments[commentId];
        if (!rec || rec.status === 'posted' || rec.status === 'closed') return Store.NO_CHANGE;
        rec.status = 'left-in-linear';
        rec.active_offer = null;
        tx.dropRefsFor(workspaceId, commentId);
        tx.bumpFence(workspaceId, commentId);
        tx.bumpAuthority(workspaceId);
        return true;
      });
      return;
    }

    const { committed: cleared } = await this.store.mutate(tx => (
      removeNotice(tx.data, workspaceId, snap.issue_id) ? true : Store.NO_CHANGE
    ));
    if (cleared) this.hub.bumpSettingsRevision('linear');

    const useProjectLead = isMention && plOn && !snap.handed_off_from_project;
    if (useProjectLead) {
      const plInfo = await findProjectLeadThread(this.hub, scope.projectKey);
      if (plInfo?.thread && plInfo.live) {
        await offerTo(this, workspaceId, commentId, snap.revision, scope.projectKey, 'project', plInfo.thread, plInfo.lead);
        return;
      }
      if (plInfo?.thread) {
        const holdReason = projectLeadHoldReason(plInfo.thread);
        if (holdReason) {
          await this.holdComment(workspaceId, commentId, scope.projectKey, 'project', holdReason);
          return;
        }
      }
      const wake = await wakeProjectLead(this, scope.projectKey);
      if (wake?.waking) return;
      if (wake?.ok && wake.thread && wake.lead) {
        await offerTo(this, workspaceId, commentId, snap.revision, scope.projectKey, 'project', wake.thread, wake.lead);
      } else {
        await this.holdComment(workspaceId, commentId, scope.projectKey, 'project', wake?.reason || 'waiting');
      }
      return;
    }

    if (scope.level !== 'link') {
      await this.store.mutate(tx => {
        const rec = tx.workspace(workspaceId).comments[commentId];
        if (!rec || rec.status === 'posted' || rec.status === 'closed') return Store.NO_CHANGE;
        rec.status = 'left-in-linear';
        rec.active_offer = null;
        tx.dropRefsFor(workspaceId, commentId);
        tx.bumpFence(workspaceId, commentId);
        tx.bumpAuthority(workspaceId);
        return true;
      });
      return;
    }

    const target = await resolveThreadLead(this.hub, scope.projectKey, scope.linkThreadIds);
    if (!target) {
      await this.holdComment(workspaceId, commentId, scope.projectKey, 'thread', 'no-eligible-link');
      return;
    }
    if (!target.live) {
      await this.holdComment(workspaceId, commentId, scope.projectKey, 'thread', 'lead-unavailable', target.thread.id);
      return;
    }
    await offerTo(this, workspaceId, commentId, snap.revision, scope.projectKey, 'thread', target.thread, target.lead);
  }

  async revalidateOffered(workspaceId, commentId, handle) {
    const snap = await this.store.read(data => {
      const rec = data.workspaces[workspaceId]?.comments?.[commentId];
      return rec && rec.status === 'offered' && rec.active_offer ? structuredClone(rec) : null;
    }).catch(() => null);
    if (!snap) return;

    const offer = snap.active_offer;
    const stillValid = await canDeliver(this, { id: offer.recipient_thread_id }, offer.recipient_lead, offer.ref);
    if (stillValid === null) return;
    if (!stillValid) {
      // Recipient changed (e.g. lead replaced), stopped, unlinked, or board disabled: re-evaluate.
      await this.processComment(workspaceId, commentId, handle);
      return;
    }
    if (offer.delivery_state !== 'enqueued') {
      await deliverOffer(this, workspaceId, commentId, offer.offer_id);
    }
  }

  async tick() {
    if (this.closed || this.processing || !this.store.loaded || this.store.unreadable) return;
    this.processing = true;
    try {
      await this.syncWatchers();
      const workspaceIds = await this.store.read(data => Object.keys(data.workspaces || {}));
      for (const workspaceId of workspaceIds) {
        if (this.closed) return;
        const handle = await this.findHandleForWorkspace(workspaceId);
        if (handle) {
          await checkOpenNoticeSources(this, workspaceId, handle);
          await revalidateOpenNotices(this, workspaceId, handle);
        }

        const records = await this.store.read(data => {
          const ws = data.workspaces[workspaceId];
          if (!ws) return [];
          return Object.values(ws.comments || {})
            .filter(c => ['pending', 'held', 'offered', 'claimed'].includes(c.status))
            .map(c => ({ id: c.id, status: c.status }));
        });
        for (const item of records) {
          if (this.closed) return;
          if (item.status === 'claimed') {
            await this.reconcileClaim(workspaceId, item.id).catch(() => {});
          } else if (item.status === 'offered') {
            await this.revalidateOffered(workspaceId, item.id, handle).catch(() => {});
          } else {
            await this.processComment(workspaceId, item.id, handle).catch(() => {});
          }
        }
      }
    } finally {
      this.processing = false;
    }
  }

  async close() {
    this.closed = true;
    this.syncMentionSubscription(false);
    await Promise.allSettled([...this.wakingProjects.values()]);
    await this.store.queue;
  }
}

module.exports = { LinearComments, WATCHER_NAME };
