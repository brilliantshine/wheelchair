'use strict';
const path = require('node:path');
const { command, gitIdentityArgs } = require('./run-command');
const planning = require('../planning');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const { storedName, threadName, die } = require('./values');
const leadInput = require('../lead-input');
const { mkdir } = require('./files');

class ArchiveMethods {
  archiveFenced(id) { return Boolean(this.archiveConfirmed?.fenced(id)); }
  // Answers `{ok, commit}`, with no `commit` when the files kept out of git were the only change.
  archiveCommit(worktree, message, session) {
    const key = Object.entries(session?.repos || {}).find(([, member]) => path.resolve(member.worktree) === worktree)?.[0] || 'primary';
    const kept = require('../base-switch').keepFromArchive(this, session?.thread_id, { key, cwd: worktree }, { command });
    if (!kept.ok) return { ok: false, reason: kept.reason, code: 'copy_failed' };
    this.archiveFault?.('copied');
    const added = command('git', ['-C', worktree, 'add', '-A']);
    if (!added.ok) return { ok: false, reason: added.stderr.trim() || 'git add failed' };
    if (kept.names.length) {
      const removed = command('git', ['-C', worktree, '--literal-pathspecs', 'rm', '--cached', '-q', '-f', '--ignore-unmatch', '--', ...kept.names]);
      if (!removed.ok) return { ok: false, reason: removed.stderr.trim() || 'git rm failed' };
    }
    let commit;
    if (!kept.copied || this.mergeInProgress(worktree) || !command('git', ['-C', worktree, 'diff', '--cached', '--quiet']).ok) {
      const committed = command('git', ['-C', worktree, ...gitIdentityArgs(worktree), 'commit', '-m', message]);
      if (!committed.ok) return { ok: false, reason: committed.stderr.trim() || 'git commit failed' };
      const head = command('git', ['-C', worktree, 'rev-parse', 'HEAD']);
      if (!head.ok) return { ok: false, reason: head.stderr.trim() || 'git rev-parse failed' };
      commit = head.stdout.trim();
    }
    this.archiveFault?.('committed');
    kept.remove();
    this.archiveFault?.('removed');
    return { ok: true, commit };
  }
  // Shared by legacy Archive and the confirmed Archive's preserve step. The hooks let the
  // confirmed path record its per-item custody manifest before and after each mutation, defer
  // a checkout it must protect, and settle one an interrupted attempt already finished.
  async teardownWorktrees(sessions, { candidates, before, after, protect, inspectFirst } = {}) {
    const found = candidates || sessions.filter(session => !planning.isPlanning(session)).flatMap(session => session.repos
      ? Object.values(session.repos).map(member => ({ session, worktree: member.worktree, detached: session.role === 'verifier' }))
      : session.created_worktree && session.role !== 'verifier' ? [{ session, worktree: session.worktree, detached: false }] : []);
    const worktrees = [...new Map(found.map(item => [path.resolve(item.worktree), item])).values()];
    const committed = []; const removed = []; const kept = [];
    const keep = async (worktree, reason, code) => { kept.push({ worktree, reason, ...(code && after ? { code } : {}) }); await after?.(worktree, { state: 'kept', reason }); return reason; };
    for (const item of worktrees) {
      const { session, detached } = item;
      const worktree = path.resolve(item.worktree);
      // A worker checkout the sub-lead already merged and removed has nothing left to keep.
      // Only a confirmed ENOENT counts: an unreadable path (EACCES) may still hold work.
      const prior = await inspectFirst?.(worktree);
      if (prior?.removed) { if (prior.commit) committed.push({ worktree, commit: prior.commit }); removed.push(worktree); await after?.(worktree, { state: 'removed' }); continue; }
      try { fs.statSync(worktree); } catch (error) { if (error.code === 'ENOENT') { await after?.(worktree, { state: 'removed', absent: true }); continue; } }
      const guard = await protect?.(worktree);
      if (guard) { await keep(worktree, guard.reason, guard.code); continue; }
      const retirement = await this.win.retire(session, { kind: detached ? 'verifier' : 'other', destroy: async () => {
        const head = command('git', ['-C', worktree, 'rev-parse', 'HEAD']);
        const prior_detail = await before?.(worktree, { head_before: head.ok ? head.stdout.trim() : null });
        if (detached && this.rebaseInProgress(worktree)) {
          return { gone: false, reason: await keep(worktree, 'rebase in progress', 'rebase_in_progress'), alreadyKept: true };
        } else if (detached) {
          const status = command('git', ['-C', worktree, 'status', '--porcelain']);
          if (!status.ok || status.stdout.trim()) { return { gone: false, reason: await keep(worktree, status.stderr.trim() || 'worktree has uncommitted changes', 'worktree_dirty'), alreadyKept: true }; }
        } else if (this.mergeInProgress(worktree)) {
          const result = this.archiveCommit(worktree, 'WIP: archived (mid-merge)', session);
          if (!result.ok) { return { gone: false, reason: await keep(worktree, result.reason, result.code || 'commit_failed'), alreadyKept: true }; }
          committed.push({ worktree, commit: result.commit });
        } else if (this.rebaseInProgress(worktree)) {
          return { gone: false, reason: await keep(worktree, 'rebase in progress', 'rebase_in_progress'), alreadyKept: true };
        } else {
          const status = command('git', ['-C', worktree, 'status', '--porcelain']);
          if (!status.ok) { return { gone: false, reason: await keep(worktree, status.stderr.trim() || 'git status failed', 'status_failed'), alreadyKept: true }; }
          if (status.stdout.trim()) {
            const result = this.archiveCommit(worktree, 'WIP: archived', session);
            if (!result.ok) { return { gone: false, reason: await keep(worktree, result.reason, result.code || 'commit_failed'), alreadyKept: true }; }
            if (result.commit) {
              committed.push({ worktree, commit: result.commit });
              await after?.(worktree, { commit: result.commit });
            }
          }
        }
        const clean = command('git', ['-C', worktree, 'status', '--porcelain']);
        if (!clean.ok) { return { gone: false, reason: await keep(worktree, clean.stderr.trim() || 'git status failed', 'status_failed'), alreadyKept: true }; }
        if (clean.stdout.trim()) { return { gone: false, reason: await keep(worktree, 'worktree has uncommitted changes', 'worktree_dirty'), alreadyKept: true }; }
        // An interrupted earlier pass may have committed before it was stopped: the head moved
        // since the manifest recorded it, so keep that commit in the cumulative evidence.
        if (prior_detail?.head_before && !committed.some(entry => entry.worktree === worktree)) {
          const now = command('git', ['-C', worktree, 'rev-parse', 'HEAD']);
          if (now.ok && now.stdout.trim() !== prior_detail.head_before) { committed.push({ worktree, commit: now.stdout.trim() }); await after?.(worktree, { commit: now.stdout.trim() }); }
        }
        const result = command('git', ['-C', worktree, 'worktree', 'remove', worktree]);
        if (!result.ok) { return { gone: false, reason: await keep(worktree, result.stderr.trim() || 'git worktree remove failed', 'remove_failed'), alreadyKept: true }; }
        removed.push(worktree);
        await after?.(worktree, { state: 'removed' });
        if (session.repos) await fsp.rmdir(session.worktree).catch(() => {});
        return { gone: true };
      } });
      if (retirement.kept && !kept.some(entry => entry.worktree === worktree)) await keep(worktree, retirement.reason, retirement.engine === 'godot' ? 'godot_open' : 'unity_open');

    }
    return { committed, removed, kept };
  }
  async archive(threadId, keep = [], asideTurnIds = [], cancelAttempts = []) {
    const names = [...new Set((Array.isArray(keep) ? keep : []).filter(storedName))];
    const turnIds = [...new Set((Array.isArray(asideTurnIds) ? asideTurnIds : []).filter(id => typeof id === 'string' && id))];
    if (typeof threadId !== 'string' || !threadId) throw Object.assign(new Error('thread_id required'), { status: 400 });
    threadName(threadId);
    // Register before any await: a confirmed Archive fence drains handlers registered here
    // and refuses a handler that arrives after it.
    const leaveLegacy = this.archiveConfirmed?.enterLegacy(threadId) || (() => {});
    let owned = null;
    try {
      // Ownership reaches disk before the first mutation, so a restart can tell that a cleanup
      // (and any Git child it left behind) was admitted even when it wrote no marker.
      owned = this.writers.admit('archive', threadId, this.archiveScope(threadId));
      await owned.ready;
      return await this.archiveLegacy(threadId, names, turnIds, cancelAttempts);
    } finally { await owned?.leave(); leaveLegacy(); }
  }
  // The checkouts and uploads a cleanup of this thread can touch, with each head as admitted.
  archiveScope(threadId) {
    const paths = []; const heads = {};
    for (const session of Object.values(this.sessions)) {
      if (session.thread_id !== threadId || session.name.startsWith('wc-login-')) continue;
      for (const worktree of session.repos ? Object.values(session.repos).map(member => member.worktree) : [session.worktree]) {
        if (typeof worktree !== 'string' || !path.isAbsolute(worktree)) continue;
        paths.push(worktree);
        const head = command('git', ['-C', worktree, 'rev-parse', 'HEAD']);
        if (head.ok) heads[path.resolve(worktree)] = head.stdout.trim();
      }
    }
    paths.push(path.join(this.stateDir, 'uploads', threadId));
    return { paths, heads };
  }
  async archiveLegacy(threadId, names, turnIds, cancelAttempts) {
    const threadLeadSessions = Object.values(this.sessions).filter(s => !s.name.startsWith('wc-login-') && s.thread_id === threadId && s.role === 'lead');
    for (const s of threadLeadSessions) {
      await this.withSessionLock(s.name, () => this.withHookLock(s.name, async () => {
        const cur = this.sessions[s.name];
        if (!cur) return;
        if (leadInput.hasUnsettledLeadInput(cur) || cur.managed_turn?.in_flight || Object.keys(cur.protected_submits || {}).length > 0) {
          throw Object.assign(new Error('lead input or turn completion is unsettled'), { status: 409 });
        }
      }));
    }
    if (!Array.isArray(cancelAttempts)) die('invalid cancel_attempts');
    const pendingAttempts = [];
    for (const item of cancelAttempts) {
      if (!item || typeof item.name !== 'string' || typeof item.restart_attempt !== 'string') die('invalid cancel_attempts');
      const result = await this.restartSession(item.name, { action: 'retire', thread_id: threadId, restart_attempt: item.restart_attempt });
      if (result.state !== 'retired') pendingAttempts.push(item.name);
    }
    if (pendingAttempts.length) return { pending: true, pending_sessions: pendingAttempts };
    await this.commands.beginArchive(threadId);
    for (const request of this.uploadRequests.get(threadId) || []) request.destroy();
    try { return await this.withThreadLock(threadId, async () => {
    if (this.comparison.pendingRecovery(threadId)) throw Object.assign(new Error('verifier recovery custody pending'), { status: 409 });
    this.archivingThreads.add(threadId);
    try {
    await this.persistArchiveMarkers();
    this.screens.killThread(threadId);
    // Drafting checkouts are disposable and may still be starting, with no session record yet.
    const drafts = new Map((await planning.listRecords(this.stateDir)).filter(record => record.thread_id === threadId).map(record => [record.name, record.attempt_id]));
    for (const meta of [...(this.startingMeta?.values() || []), ...Object.values(this.sessions)]) if (planning.isPlanning(meta) && meta.thread_id === threadId) drafts.set(meta.name, meta.attempt_id);
    const unsettled = [];
    for (const [draft, attempt] of drafts) if ((await this.cancelPlanning(draft, threadId, attempt)).pending) unsettled.push(draft);
    if (unsettled.length) return { pending: true, pending_sessions: unsettled };
    const aside_turns_stopped = [];
    for (const turnId of turnIds) {
      try { await this.asideTurns.stop(turnId); aside_turns_stopped.push(turnId); }
      catch (error) { if (error.status !== 400) throw error; }
    }
    const sessions = Object.values(this.sessions).filter(session => !session.name.startsWith('wc-login-') && session.thread_id === threadId);
    const stopped = []; const pending = [];
    // Include owners whose launch never made it into the session registry.
    // An interrupt or process signal alone cannot authorize checkout removal.
    if (this.nativeOwners && !await this.nativeOwners.stopThread(threadId)) {
      return { pending: true, pending_sessions: sessions.filter(s => s.transport === 'native').map(s => s.name),
        stopped, committed: [], removed: [], kept: [], aside_turns_stopped };
    }
    // Confirm fatal stops before touching any other session or worktree. A retry can
    // then archive the entire thread without a partially processed checkout.
    for (const session of sessions.filter(session => session.end_reason && !session.archived_pending)) {
      const result = await this.stop(session.name);
      if (result?.pending) pending.push(session);
      else stopped.push(session.name);
    }
    if (pending.length) {
      const bridge = this.win.archiveCheck(threadId);
      return { pending: true, pending_sessions: [...new Set([...pending.map(session => session.name), ...bridge.pending])], stopped, committed: [], removed: [], kept: pending.map(session => ({ worktree: session.worktree, reason: session.end_reason })), ...(aside_turns_stopped.length ? { aside_turns_stopped } : {}) };
    }
    for (const session of sessions) {
      if (session.archived_pending || session.end_reason) continue;
      const result = await this.stop(session.name);
      if ((session.role !== 'lead' || session.comparison_launch || session.transport === 'native') && result?.pending) pending.push(session);
      else stopped.push(session.name);
    }
    const bridge = this.win.archiveCheck(threadId);
    if (bridge.pending.length || pending.length) return { pending: true, pending_sessions: [...new Set([...bridge.pending, ...pending.map(session => session.name)])], stopped, committed: [], removed: [], kept: [], ...(aside_turns_stopped.length ? { aside_turns_stopped } : {}) };
    const { committed, removed, kept } = await this.teardownWorktrees(sessions);
    await this.win.archiveFinish(threadId, kept).catch(error => this.log(error));
    for (const item of this.win.archiveFailed(threadId)) {
      if (item.retire && !kept.some(entry => path.resolve(entry.worktree) === path.resolve(item.worktree))) kept.push({ worktree: item.worktree, reason: item.reason });
    }
    const keptWorktrees = new Set(kept.map(item => path.resolve(item.worktree)));
    for (const session of sessions) {
      const worktree = typeof session.worktree === 'string' ? path.resolve(session.worktree) : null;
      this.abortToolRuns(session.name);
      if ((worktree && keptWorktrees.has(worktree)) || (session.repos && Object.values(session.repos).some(member => keptWorktrees.has(path.resolve(member.worktree))))) {
        if (session.repos) session.repos = Object.fromEntries(Object.entries(session.repos).filter(([, member]) => keptWorktrees.has(path.resolve(member.worktree))));
        // A rebase cannot be safely archived. Keep enough ownership information for a later
        // archive after it is resolved, while making clear that this session is no longer live.
        session.archived_pending = true;
        session.status = 'stopped';
        session.running = false;
      } else {
        delete this.sessions[session.name];
      }
    }
    await this.persistSessions();
    let uploads_removed = null; let uploads_error;
    if (!kept.some(item => item.reason === 'rebase in progress')) {
      // Only a finished archive counts: the hub reopens a thread whose archive kept a rebase or
      // could not remove its uploads, and that thread takes uploads again. Still inside the lock,
      // so an upload queued behind it sees this.
      try {
        const uploads = path.join(this.stateDir, 'uploads', threadId); const keptDir = path.join(this.stateDir, 'kept', threadId);
        for (const name of names) {
          const source = path.join(uploads, name); let stat;
          try { stat = await fsp.lstat(source); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
          if (!stat.isFile()) continue;
          await mkdir(keptDir);
          try { await fsp.rename(source, path.join(keptDir, name)); }
          catch (error) { if (error.code !== 'EXDEV') throw error; await fsp.copyFile(source, path.join(keptDir, name)); await fsp.unlink(source); }
        }
        await fsp.rm(uploads, { recursive: true, force: true }); uploads_removed = true; this.archivedThreads.add(threadId); await this.screens.removeThreadDir(threadId); }
      catch (error) { uploads_removed = false; uploads_error = error.message; }
    }
    const kept_uploads = [];
    for (const name of names) { try { if ((await fsp.lstat(path.join(this.stateDir, 'kept', threadId, name))).isFile()) kept_uploads.push(name); } catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error; } }
    const copies = require('../base-switch').archiveCopies(this, threadId);
    return { stopped, committed, removed, kept, kept_uploads, uploads_removed, ...(copies.length ? { copies } : {}), ...(aside_turns_stopped.length ? { aside_turns_stopped } : {}), ...(uploads_error ? { uploads_error } : {}) };
    } finally {
      // A confirmed fence installed meanwhile owns this marker.
      if (!this.archiveFenced(threadId)) this.archivingThreads.delete(threadId);
      await this.persistArchiveMarkers();
    }
    }); } finally {
      const remaining = this.closingThreads.get(threadId) - 1;
      if (remaining) this.closingThreads.set(threadId, remaining); else this.closingThreads.delete(threadId);
    }
  }
}
module.exports = { ArchiveMethods };
