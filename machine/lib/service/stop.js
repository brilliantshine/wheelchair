'use strict';
const { threadName, die, safeName } = require('./values');
const { isDeepStrictEqual } = require('node:util');
const planning = require('../planning');
const { adapters } = require('./adapters');
const { isSessionEnrolled } = require('../lead-terminal');
const leadInput = require('../lead-input');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { publicSession } = require('./session-view');

class StopMethods {
  enterCleanup(url, owner, { required = false } = {}) {
    const supplied = url.searchParams.get('cleanup_thread_id');
    if (supplied == null && !required) return null;
    const id = threadName(supplied ?? owner);
    if (owner && owner !== id) throw Object.assign(new Error('cleanup target belongs to another thread'), { status: 409 });
    return this.archiveConfirmed.enterAdmission(id);
  }
  async withCleanupAdmission(url, owner, run, options) {
    const done = this.enterCleanup(url, owner, options);
    try { return await run(); } finally { done?.(); }
  }

  recoveryStopConfirmed(session, binding) {
    if (session.transport === 'native' && !this.nativeOwners.confirmedVerifierExit(session)) return false;
    const saved = session.comparison_recovery_stop;
    return Boolean(saved && saved.instance === session.session_instance && saved.pane === session.comparison_instance
      && saved.pane_generation === session.pane_generation && isDeepStrictEqual(saved.binding, binding));
  }
  async stopForVerifierRecovery(name, input) {
    const { thread_id: threadId, binding } = input || {};
    if (!binding || binding.reporter !== name) die('invalid recovery stop identity');
    return this.withThreadLock(threadId, () => this.withSessionLock(name, async () => {
      const session = this.comparison.recoverySession(threadId, binding);
      if (!this.comparison.recoveryCustodyReceipt(threadId, binding)) return { state: 'pending', pending: true };
      if (this.recoveryStopConfirmed(session, binding)) return { ok: true, state: 'stopped' };
      const pending = { state: 'pending', pending: true };
      if (this.startingNames.has(name) || !session.comparison_instance || session.comparison_launch !== 'started') return pending;
      if (session.transport === 'native') {
        const owners = this.nativeOwners;
        const owner = owners.owners.get(name);
        if (!owners.matches(owner, session) || !await owners.stop(owner.launch)
            || !owners.confirmedVerifierExit(session)) return pending;
      } else {
        const live = this.liveTmux();
        if (!live) return pending;
        if (live.has(name)) {
          if (!this.comparisonPaneMatches(session)) return pending;
          this.tmux(['kill-session', '-t', `=${name}`]);
        }
        const fresh = this.liveTmux();
        if (!fresh || fresh.has(name)) return pending;
        if (this.hasMessageStart(session)) await this.withHookLock(name, () => this.messageStartController().stop(session.session_instance));
      }
      if (this.sessions[name] !== session || this.startingNames.has(name)) return pending;
      await this.finalizeConfirmedStop(session);
      session.comparison_recovery_stop = { binding: structuredClone(binding), instance: session.session_instance,
        pane: session.comparison_instance, pane_generation: session.pane_generation };
      try { await this.persistSessions(); }
      catch (error) { delete session.comparison_recovery_stop; throw error; }
      if (session.created_worktree) await this.retireVerifierCheckout(session);
      return { ok: true, state: 'stopped' };
    }));
  }

  async stop(name, followUpdateRecovery = null) {
    if (this.startingMeta.get(name)?.comparison_launch && this.sessions[name]?.comparison_launch !== 'started') {
      this.cancelledStarts.add(name);
      return { pending: true, state: 'starting' };
    }
    const saved = this.sessions[name];
    if (saved?.transport === 'native') {
      return this.withSessionLock(name, async () => {
        if (this.sessions[name] !== saved) throw Object.assign(Error('session changed before stop'), { status: 409 });
        if (saved.comparison_launch && !this.nativeOwners.matches(this.nativeOwners.owners.get(name), saved))
          return { pending: true, state: 'unknown' };
        const stopped = await this.nativeOwners.stop({ version: saved.native_runtime.version, name,
          instance: saved.session_instance, generation: saved.pane_generation });
        if (!stopped) return { pending: true, state: 'unknown' };
        if (saved.comparison_launch === 'starting') saved.comparison_launch = 'cancelled';
        if (saved.status !== 'stopped') await this.finalizeConfirmedStop(saved);
        if (planning.isPlanning(saved) && !await this.removePlanningCheckout(name)) return { pending: true, state: 'cleanup' };
      });
    }
    if (saved?.comparison_launch === 'cancelled') return;
    if (saved && ['prepared', 'starting'].includes(saved.comparison_launch)) {
      const state = this.comparisonLaunchState(saved);
      if (state === 'starting') return { pending: true, state: 'unknown' };
      if (state === 'absent') {
        // Fence this exact saved retry before asynchronously cleaning up its worktree.
        saved.comparison_launch = 'cancelled';
        return this.finalizeConfirmedStop(saved);
      }
      this.confirmComparisonLaunch(saved);
    }
    this.managed(name);
    return this.withSessionLock(name, async () => {
      const pre = this.managed(name);
      if (pre !== saved) throw Object.assign(new Error('session changed before stop'), { status: 409 });
      if (followUpdateRecovery) {
        const settled = await this.withHookLock(name, () => this.admitFollowUpdateStop(pre, followUpdateRecovery));
        if (settled) return settled;
      }
      const verifyHelper = pre.role !== 'lead';
      if (verifyHelper) {
        const pending = this.confirmLegacyHelperStop(pre);
        if (pending) return pending;
      }
      if (this.hasMessageStart(pre)) await this.withHookLock(name, () => this.messageStartController().stop(pre.session_instance));
      const adapter = adapters[pre.cli];
      const enrolled = isSessionEnrolled(pre);
      if (!verifyHelper && (enrolled || followUpdateRecovery)) {
        this.tmux(['kill-session', '-t', `=${name}`]);
        const live = this.liveTmux();
        if (!live || live.has(name)) {
          return {
            pending: true,
            state: !live ? 'unknown' : 'running',
            ...(pre.end_reason ? { end_reason: pre.end_reason } : {}),
          };
        }
      } else if (!verifyHelper && !pre.end_reason) {
        // Exact targeting avoids matching a longer name once this session exits.
        this.tmux(['kill-session', '-t', `=${name}`]);
      }
      if (enrolled && typeof adapter?.reconcileSessionOnStop !== 'function' && typeof adapter?.turnPoller === 'function') {
        await adapter.turnPoller.call(this, pre.cli, { sessionName: name }).catch(error => this.log(error));
      }
      return this.withHookLock(name, async () => {
        const session = this.managed(name);
        if (isSessionEnrolled(session)) {
          await this.prepareOfflineHooksForSession(name);
          if (typeof adapter?.reconcileSessionOnStop === 'function') {
            await adapter.reconcileSessionOnStop.call(this, session, { lockHeld: true });
          }
          await leadInput.revisitPendingCandidates(this, session);
          await leadInput.finalizeOnStop(this, session, { adapter, stopConfirmed: true });
        }
        await this.retainLegacySubmitsOnStop(session);
        this.clearSubmitState(name);
        this.abortToolRuns(name);
        if (session.end_reason) return this.stopFatal(session, { exitConfirmed: verifyHelper });
        await this.removeMcpConfig(name);
        this.copyHashes?.delete(name);
        session.prompt_open = false;
        session.status = 'stopped'; session.stopped_at = new Date().toISOString();
        if (session.compacting) await this.finishCompaction(session, false, 'session ended during compaction', { wait: false });
        this.screens.killSession(name);
        this.win?.onStop(session);
        await this.persistSessions();
        if (planning.isPlanning(session)) await this.removePlanningCheckout(name);
        else if (session.role === 'verifier' && session.created_worktree) await this.retireVerifierCheckout(session);
        await fsp.rm(path.join(this.stateDir, 'settings', `${name}.mcp.json`), { force: true });
        this.sweepAgyTools();
      });
    });
  }
  async finalizeConfirmedStop(session, { retired = false, lockHeld = false } = {}) {
    const name = session.name;
    const adapter = adapters[session.cli];
    if (isSessionEnrolled(session)) {
      if (!lockHeld) {
        await this.prepareOfflineHooksForSession(name);
        if (typeof adapter?.reconcileSessionOnStop === 'function') {
          await adapter.reconcileSessionOnStop.call(this, session, { lockHeld: true });
        }
        await leadInput.revisitPendingCandidates(this, session);
      }
      await leadInput.finalizeOnStop(this, session, { adapter });
    }
    await this.retainLegacySubmitsOnStop(session);
    this.clearSubmitState(name);
    this.abortToolRuns(name);
    await this.removeMcpConfig(name);
    this.copyHashes?.delete(name);
    session.prompt_open = false;
    session.status = 'stopped';
    session.stopped_at = new Date().toISOString();
    if (retired) session.retired = true;
    if (session.compacting) await this.finishCompaction(session, false, 'session ended during compaction', { wait: false });
    this.screens.killSession(name);
    this.win?.onStop(session);
    await this.persistSessions();
    this.sweepAgyTools();
  }
  async restartSession(name, input, { requestUrl } = {}) {
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) die('invalid session name');
    if (!input || typeof input !== 'object' || Array.isArray(input)) die('invalid restart body');
    const { action } = input;
    if (!['stop', 'inspect', 'retire'].includes(action)) die('action must be stop, inspect or retire');
    const threadId = threadName(input.thread_id);
    const hasAttempt = Object.hasOwn(input, 'restart_attempt') && input.restart_attempt !== undefined && input.restart_attempt !== null;
    if (action === 'stop') {
      if (hasAttempt) die('restart_attempt is not allowed for stop');
    } else if (!hasAttempt || typeof input.restart_attempt !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(input.restart_attempt)) {
      die('restart_attempt required');
    }
    const restartAttempt = hasAttempt ? input.restart_attempt : null;
    const validateTarget = (allowRetiredLive = true) => {
      const currentSession = this.sessions[name] || null;
      const currentStarting = this.startingMeta.get(name) || null;
      if (currentStarting) {
        if (currentStarting.role !== 'lead' || currentStarting.thread_id !== threadId) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
        if (restartAttempt && currentStarting.restart_attempt !== restartAttempt) throw Object.assign(new Error('restart_attempt mismatch'), { status: 409 });
      }
      if (currentSession) {
        if (currentSession.role !== 'lead' || currentSession.thread_id !== threadId) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
        if (restartAttempt && currentSession.restart_attempt !== restartAttempt) throw Object.assign(new Error('restart_attempt mismatch'), { status: 409 });
      }
      let hadLive = false;
      if (!currentSession && !currentStarting && !this.nativeOwners?.reserved(name)) {
        const live = this.liveTmux();
        hadLive = Boolean(live && live.has(name));
        if (hadLive && !(allowRetiredLive && restartAttempt && this.isRetiredStart(name, threadId, restartAttempt))) {
          throw Object.assign(new Error('session is not a managed lead'), { status: 409 });
        }
      }
      return { session: currentSession, starting: currentStarting, hadLive };
    };
    const { session } = validateTarget(true);
    if (session?.transport === 'native' || this.nativeOwners?.reserved(name)) {
      const done = requestUrl && action !== 'inspect' ? this.enterCleanup(requestUrl, threadId, { required: true }) : null;
      try {
        return await this.withSessionLock(name, () => {
          validateTarget(true);
          return require('../native/lifecycle').restart(this, name, action, threadId, restartAttempt, publicSession);
        });
      } finally { done?.(); }
    }
    if (action === 'inspect') {
      const retired = this.isDurablyRetired(name, threadId, restartAttempt);
      const retiring = this.isRetiredStart(name, threadId, restartAttempt);
      if (this.startingNames.has(name) && !session) return { state: 'starting' };
      const live = this.liveTmux();
      if (session) {
        if (!live) return { state: 'unknown' };
        if (live.has(name)) {
          if (session.status === 'stopped' || retiring) return { state: 'running' };
          return { state: 'running', session: publicSession(session) };
        }
        if (retired) return { state: 'retired' };
        if (retiring) return { state: 'unknown' };
        return { state: 'stopped', session: publicSession(session) };
      }
      if (!live) return { state: 'unknown' };
      if (live.has(name)) return { state: 'running' };
      if (retired) return { state: 'retired' };
      if (retiring) return { state: 'unknown' };
      return { state: 'absent' };
    }
    const done = requestUrl ? this.enterCleanup(requestUrl, threadId, { required: true }) : null;
    try {
      return await this.finishRestartCleanup(name, threadId, action, restartAttempt, validateTarget);
    } finally { done?.(); }
  }
  async finishRestartCleanup(name, threadId, action, restartAttempt, validateTarget) {
    const lock = `restart:${name}`;
    const { hadLive: initialHadLive } = validateTarget(true);
    if (action === 'stop') return this.withThreadLock(lock, async () => {
      validateTarget(false);
      if (this.startingNames.has(name)) {
        this.cancelledStarts.add(name);
        this.tmux(['kill-session', '-t', `=${name}`]);
        const live = this.liveTmux();
        if (!live) return { state: 'unknown' };
        if (live.has(name)) return { state: 'running' };
        if (this.startingNames.has(name)) return { state: 'starting' };
      }
      const current = this.sessions[name] || null;
      if (!current) {
        const live = this.liveTmux();
        if (!live) return { state: 'unknown' };
        return { state: 'absent' };
      }
      if (current.status === 'stopped') {
        const live = this.liveTmux();
        if (!live) return { state: 'unknown' };
        if (live.has(name)) {
          this.tmux(['kill-session', '-t', `=${name}`]);
          const after = this.liveTmux();
          if (!after) return { state: 'unknown' };
          if (after.has(name)) return { state: 'running', session: publicSession(current) };
        }
        return { state: 'stopped', session: publicSession(current) };
      }
      if (this.hasMessageStart(current)) await this.withSessionLock(name, () => this.withHookLock(name, () => this.messageStartController().stop(current.session_instance)));
      this.tmux(['kill-session', '-t', `=${name}`]);
      const live = this.liveTmux();
      if (!live) return { state: 'unknown' };
      if (live.has(name)) return { state: 'running', session: publicSession(current) };
      await this.finalizeConfirmedStop(current);
      return { state: 'stopped', session: publicSession(current) };
    });
    const key = this.retireKey(name, threadId, restartAttempt);
    const wasRetired = this.isRetiredStart(name, threadId, restartAttempt);
    if (!this.retiredRestarts.has(key)) {
      this.retiredRestarts.set(key, { name, thread_id: threadId, restart_attempt: restartAttempt, retired_at: new Date().toISOString() });
    }
    await this.ensureRetiredPersisted(key);
    return this.withThreadLock(lock, async () => {
      const { session: currentSession, starting: currentStarting } = validateTarget(wasRetired && initialHadLive);
      if (currentStarting && this.startingNames.has(name)) this.cancelledStarts.add(name);
      if (currentSession || (currentStarting && this.startingNames.has(name))) this.tmux(['kill-session', '-t', `=${name}`]);
      const live = this.liveTmux();
      if (!live) return { state: 'unknown' };
      if (live.has(name)) return { state: 'running' };
      if (this.startingNames.has(name)) return { state: 'starting' };
      if (currentSession && currentSession.status !== 'stopped') await this.finalizeConfirmedStop(currentSession, { retired: true });
      return { state: 'retired' };
    });
  }
}
module.exports = { StopMethods };
