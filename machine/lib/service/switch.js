'use strict';
const { die, accountDir, json } = require('./values');
const { adapters, isSafeEffort, defaultAccount } = require('./adapters');
const connectors = require('../../../connectors');
const { EFFORTS } = require('./start-options');
const path = require('node:path');
const leadInput = require('../lead-input');
const { paneSnapshot } = require('./session-view');
const { invalidateManagedTurn } = require('../managed-turns');
const { mkdir } = require('./files');
const fsp = require('node:fs/promises');
const { commandAsync } = require('./run-command');

class SwitchMethods {
  async assertProtectedIdle(session, adapter) {
    const name = session.name;
    if (session.transport === 'native') {
      const handle = this.nativeOwners.owners.get(name);
      if (!this.nativeOwners.matches(handle, session)
          || !require('../native/lifecycle').idle(await this.nativeOwners.inspect(handle.launch))) {
        throw Object.assign(new Error('native session is not idle'), { status: 409 });
      }
      return;
    }
    const busy = () => session.compacting || session.prompt_open || session.turn_active ||
      this.submitting?.has(name);
    if (busy()) {
      throw Object.assign(new Error('session is busy'), { status: 409 });
    }
    if (session.hook_transport === 'structured-stop' && Object.values(session.accepted_submits || {}).some(item => item.structured_completion_id)) {
      throw Object.assign(new Error('session is busy'), { status: 409 });
    }
    if (session.protected_submits && typeof adapter?.submissionOutcome === 'function') {
      for (const [pendingId, boundary] of Object.entries(session.protected_submits)) {
        const outcome = await adapter.submissionOutcome({ ...session, protected_submit: boundary });
        if (outcome && outcome.id === pendingId && (outcome.state === 'done' || outcome.state === 'aborted')) {
          if (session.protected_submit?.id === pendingId) session.protected_submit.state = outcome.state;
          if (session.accepted_submits?.[pendingId]) session.accepted_submits[pendingId].state = outcome.state;
          delete session.protected_submits[pendingId];
        }
      }
      if (!Object.keys(session.protected_submits).length) {
        session.turn_active = false;
        await this.persistSessions();
      }
    } else if (session.protected_submit?.state === 'running' && typeof adapter?.submissionOutcome === 'function') {
      const outcome = await adapter.submissionOutcome(session);
      if (outcome && outcome.id === session.protected_submit.id && (outcome.state === 'done' || outcome.state === 'aborted')) {
        session.protected_submit.state = outcome.state;
        if (session.accepted_submits?.[outcome.id]) session.accepted_submits[outcome.id].state = outcome.state;
        session.turn_active = false;
        await this.persistSessions();
      }
    }
    if (busy() || Object.keys(session.protected_submits || {}).length > 0 || session.protected_submit?.state === 'running' || Object.values(session.accepted_submits || {}).some(item => item.state === 'running')) {
      throw Object.assign(new Error('session is busy'), { status: 409 });
    }
    let pane;
    try { pane = this.pane(name); } catch { throw Object.assign(new Error('session is not running'), { status: 409 }); }
    if ((await adapter?.idleTurnState?.(session, pane))?.state === 'busy') throw Object.assign(new Error('session is busy'), { status: 409 });
    if (!this.readyText(session, pane) || /\besc to interrupt\b/i.test(pane)) throw Object.assign(new Error('session is busy'), { status: 409 });
  }
  async switchSession(name, input) {
    if (this.sessions[name]?.transport === 'native') die('native session switching unavailable');
    this.switchRequests ||= new Map();
    const previous = this.switchRequests.get(name) || Promise.resolve();
    const request = previous.catch(() => {}).then(() => this.withSessionLock(name, () => this.withHookLock(name, () => this.acceptSwitch(name, input))));
    this.switchRequests.set(name, request);
    try {
      return await request;
    } finally {
      if (this.switchRequests.get(name) === request) this.switchRequests.delete(name);
    }
  }
  async acceptSwitch(name, input) {
    const session = this.managed(name), adapter = adapters[session.cli];
    this.assertSuccessionInput(session);
    if (!connectors.manifest(session.cli)?.capabilities.liveSwitch) die('unsupported cli');
    const isProtected = input?.protected === true;
    if (input?.protected !== undefined && typeof input.protected !== 'boolean') die('invalid switch body');
    if (isProtected && (session.role !== 'lead' || typeof adapter?.onTurnEnded !== 'function')) die('protected switch requires a supported lead session');
    const validModel = isProtected ? (input.model === undefined || input.model === null || typeof input.model === 'string') : (input.model === null || typeof input.model === 'string');
    const validEffort = !Object.hasOwn(input || {}, 'effort') || input.effort === null || (typeof input.effort === 'string' && (isProtected ? isSafeEffort(input.effort) : EFFORTS.includes(input.effort)));
    const validProtected = !isProtected || (typeof input.from === 'string' && input.from.length > 0 && Number.isInteger(input.source_generation) && input.source_generation >= 1);
    if (!input || typeof input.switch_id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(input.switch_id) || !input.account || typeof input.account.id !== 'string' || !Object.hasOwn(input.account, 'dir') || !validModel || !validEffort || !validProtected || !(session.assistant === true && input.assistant === true) && (typeof input.project !== 'string' || !input.project || path.basename(input.project) !== input.project || typeof input.project_dir !== 'string' || !path.isAbsolute(input.project_dir))) die('invalid switch body');
    const stripSlash = value => (typeof value === 'string' && value.length > 1 ? value.replace(/\/+$/, '') || '/' : value);
    if (session.project_lead && (input.project_lead !== true || stripSlash(input.project_dir) !== stripSlash(session.project_dir) || (!session.multi_repo && input.project !== path.basename(session.project_dir)))) die('invalid switch body');
    const dir = accountDir(input.account.dir, input.account.id);
    if (!dir && input.account.id !== defaultAccount(session.cli)) die('invalid default account');
    session.switches ||= {};
    const prior = Object.hasOwn(session.switches, input.switch_id) ? session.switches[input.switch_id] : null;
    if (prior) {
      if ((prior.protected || isProtected) && (prior.state === 'done' || prior.state === 'failed')) {
        return { accepted: true, ...this.getSwitchStatus(name, input.switch_id) };
      }
      return { accepted: true, switch_id: input.switch_id, state: prior.state };
    }
    if (leadInput.hasUnsettledLeadInput(session)) throw Object.assign(new Error('lead input or turn completion is unsettled'), { status: 409 });
    if (this.protectedReadiness?.has(session) || Object.values(session.switches).some(item => item.state === 'running')) throw Object.assign(new Error('switch already running'), { status: 409 });
    const live = this.liveTmux();
    if (!live || !live.has(name)) throw Object.assign(new Error('session is not running'), { status: 409 });
    if (isProtected) {
      const currentAccount = session.account || defaultAccount(session.cli);
      const currentGeneration = session.pane_generation || 1;
      if (input.from !== currentAccount || input.source_generation !== currentGeneration) throw Object.assign(new Error('stale switch source'), { status: 409 });
      if (session.status !== 'ready') throw Object.assign(new Error('session is busy'), { status: 409 });
      await this.assertProtectedIdle(session, adapter);
      if (this.sessions[name] !== session || session.status !== 'ready' || session.end_reason) {
        throw Object.assign(new Error('session is not running'), { status: 409 });
      }
    }
    const resolvedModel = isProtected ? (input.model ?? session.model ?? null) : input.model;
    const resolvedEffort = !connectors.manifest(session.cli).models.efforts.length
      ? null
      : isProtected
        ? (typeof input.effort === 'string' ? input.effort : (session.effort || session.source_effort || null))
        : (Object.hasOwn(input, 'effort') ? input.effort : (session.effort ?? null));
    const { switches: _ignoredSwitches, ...snapshotBase } = session;
    const snapshot = JSON.parse(json(snapshotBase));
    const sw = {
      state: 'running',
      model: resolvedModel,
      effort: resolvedEffort,
      ...(session.role === 'lead' && typeof adapter?.onTurnEnded === 'function' ? { source_pane: paneSnapshot(session, session.cli, defaultAccount(session.cli)) } : {}),
      ...(isProtected ? {
        protected: true,
        from: input.from,
        source_generation: input.source_generation,
        target_generation: (snapshot.pane_generation || 1) + 1,
        account: input.account,
        dir,
        project: input.project,
        project_dir: input.project_dir,
        ...(input.assistant !== undefined ? { assistant: input.assistant } : {}),
        ...(input.project_lead !== undefined ? { project_lead: input.project_lead } : {}),
        ...(input.multi_repo !== undefined ? { multi_repo: input.multi_repo } : {}),
        phase: 'accepted',
        snapshot,
      } : {}),
    };
    const previousStatus = session.status;
    Object.defineProperty(session.switches, input.switch_id, { value: sw, enumerable: true, writable: true, configurable: true });
    session.status = 'switching';
    invalidateManagedTurn(session, 'switch');
    try {
      await this.persistSessions();
    } catch (error) {
      delete session.switches[input.switch_id];
      if (snapshot.managed_turn) session.managed_turn = snapshot.managed_turn;
      if (session.status === 'switching' && !session.end_reason) session.status = previousStatus;
      throw error;
    }
    setImmediate(() => this.runSwitch(session, snapshot, input, dir).catch(error => this.log(error)));
    return { accepted: true, switch_id: input.switch_id, state: 'running' };
  }
  getSwitchStatus(name, id) {
    const session = this.managed(name);
    const sw = Object.hasOwn(session.switches || {}, id) ? session.switches[id] : null;
    if (!sw) throw Object.assign(new Error('unknown switch'), { status: 404 });
    if (this.protectedReadiness?.get(session) === id) return { switch_id: id, state: 'running' };
    if (sw.state === 'done') {
      return {
        switch_id: id,
        state: 'done',
        pane_generation: sw.pane_generation ?? session.pane_generation ?? 1,
        model: sw.model !== undefined ? sw.model : (session.model ?? null),
        effort: sw.effort !== undefined ? sw.effort : (session.effort ?? null),
        project_tools: sw.project_tools !== undefined ? sw.project_tools : (session.project_tools ?? null),
      };
    }
    if (sw.state === 'failed') return { switch_id: id, state: 'failed', error: sw.error || 'switch failed' };
    return { switch_id: id, state: 'running' };
  }
  async recoverProtectedSwitches() {
    const live = this.liveTmux();
    for (const session of Object.values(this.sessions)) {
      const running = Object.entries(session.switches || {}).find(([, sw]) => sw?.state === 'running' && sw.protected);
      if (!running) continue;
      const [id, sw] = running;
      const failBeforeRespawn = async (message) => {
        const switches = session.switches;
        for (const key of Object.keys(session)) delete session[key];
        Object.assign(session, sw.snapshot, { switches });
        switches[id].state = 'failed';
        switches[id].phase = 'failed';
        switches[id].error = message;
        delete switches[id].snapshot;
        await this.persistSessions();
        await this.emitEvent({ type: 'switch-failed', session: session.name, thread_id: session.thread_id, switch_id: id, error: message });
      };
      if (sw.phase === 'respawning') {
        const pidRes = this.tmux(['display-message', '-p', '-t', `=${session.name}:`, '#{pane_pid}']);
        const nowPid = pidRes.ok ? pidRes.stdout.trim() : '';
        const validPrePid = typeof sw.pre_respawn_pane_pid === 'string' && /^[1-9]\d*$/.test(sw.pre_respawn_pane_pid);
        const validNowPid = /^[1-9]\d*$/.test(nowPid);
        if (validPrePid && validNowPid && nowPid !== sw.pre_respawn_pane_pid) {
          session.status = 'starting';
          session.relaunched_at = sw.relaunched_at || new Date().toISOString();
          session.active_switch = id;
          session.pane_generation = sw.target_generation || ((sw.source_generation || 1) + 1);
          session.pane_started_ms = Date.now();
          if (sw.source_pane) session.previous_pane = sw.source_pane;
          session.model = sw.model ?? session.model ?? null;
          session.effort = sw.effort !== undefined ? sw.effort : (session.effort ?? null);
          delete session.protected_submit;
          delete session.protected_submits;
          sw.phase = 'respawned';
          await this.persistSessions();
          await this.checkReady(session);
          continue;
        }
        if (live && !live.has(session.name)) {
          await failBeforeRespawn('session is not running');
          continue;
        }
        if (!validPrePid || !validNowPid) {
          await failBeforeRespawn('tmux pane pid unavailable during switch recovery');
          continue;
        }
      }
      if (sw.phase === 'accepted' || sw.phase === 'prepared' || sw.phase === 'respawning') {
        if (live && !live.has(session.name)) {
          await failBeforeRespawn('session is not running');
          continue;
        }
        const switches = session.switches;
        for (const key of Object.keys(session)) delete session[key];
        Object.assign(session, sw.snapshot, { switches });
        session.status = 'switching';
        await this.persistSessions();
        setImmediate(() => this.runSwitch(session, sw.snapshot, { ...sw, switch_id: id }, sw.dir ?? null).catch(error => this.log(error)));
        continue;
      }
      if (sw.phase === 'respawned' || (session.status === 'starting' && session.active_switch === id)) {
        await this.checkReady(session);
      }
    }
  }
  async runSwitch(session, snapshot, input, dir) {
    const adapter = adapters[session.cli], name = session.name, id = input.switch_id;
    const sw = session.switches?.[id] || {};
    const resolvedModel = sw.model !== undefined ? sw.model : (input.model ?? null);
    const resolvedEffort = sw.effort !== undefined ? sw.effort : (Object.hasOwn(input, 'effort') ? input.effort : (session.effort ?? null));
    let rebuildInput;
    let respawned = false;
    try {
      if (dir) adapter.seed(dir, input.account.id);
      await adapter.prepare?.(dir);
      const source = await adapter.findTranscript(session, snapshot.account_dir);
      if (!source) throw new Error('conversation transcript not found');
      await this.copyTranscript(session, source);
      const oldRoot = snapshot.account_dir || adapter.usual(), newRoot = dir || adapter.usual();
      const relative = path.relative(oldRoot, source);
      if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('invalid transcript path');
      const destination = path.join(newRoot, relative);
      await mkdir(path.dirname(destination));
      if (source !== destination) await fsp.copyFile(source, destination);
      const stat = await fsp.stat(destination);
      session.account = input.account.id; session.account_dir = dir;
      session.model = resolvedModel; session.effort = resolvedEffort;
      session.ready = false; session.source_transcript = destination;
      session.transcript_source = { ...(session.transcript_source || {}), path: destination, ino: stat.ino };
      const targetGeneration = sw.target_generation || ((snapshot.pane_generation || 1) + 1);
      session.pane_baseline = { generation: targetGeneration, offset: stat.size };
      delete session.last_reading;
      for (const suffix of ['', '.context']) await fsp.unlink(path.join(this.stateDir, 'statusline', name + suffix)).catch(error => { if (error.code !== 'ENOENT') throw error; });
      if (sw.protected) sw.phase = 'prepared';
      await this.persistSessions();
      const promptPath = path.join(this.stateDir, 'prompts', `${name}.md`);
      const rolePrompt = await fsp.readFile(promptPath, 'utf8');
      if (session.repos) {
        const group = input.multi_repo || session.multi_repo;
        rebuildInput = { ...session, multi_repo: { ...group, repos: group.repos.map(member => ({ ...member, default_branch: member.default_branch || session.repos[member.alias]?.default_branch })) } };
        const rebuilt = await this.createMultiWorktree(rebuildInput, name);
        session.repos = rebuilt.repos; session.primary_worktree = rebuilt.primary_worktree;
      }
      const launchInput = { ...session, pane_generation: targetGeneration, model: resolvedModel, effort: resolvedEffort, project: input.project, project_dir: session.assistant && input.assistant === true ? path.join(this.stateDir, 'assistant') : input.project_dir };
      const prepared = await this.prepareLaunch(launchInput, session, adapter, session.worktree, promptPath, rolePrompt, true);
      if (sw.protected) {
        await this.assertProtectedIdle(session, adapter);
        const pidRes = this.tmux(['display-message', '-p', '-t', `=${name}:`, '#{pane_pid}']);
        const prePid = pidRes.ok ? pidRes.stdout.trim() : '';
        if (!/^[1-9]\d*$/.test(prePid)) throw new Error('tmux pane pid unavailable');
        sw.pre_respawn_pane_pid = prePid;
        sw.phase = 'respawning';
        sw.relaunched_at = new Date().toISOString();
        await this.persistSessions();
      }
      const result = await commandAsync('tmux', ['respawn-pane', '-k', '-t', `=${name}:`, prepared.commandText]);
      if (!result.ok) throw new Error(result.stderr.trim() || 'tmux respawn failed');
      respawned = true;
      session.pane_generation = targetGeneration;
      session.pane_started_ms = Date.now();
      if (session.role === 'lead' && typeof adapter?.onTurnEnded === 'function') {
        session.previous_pane = sw.source_pane || paneSnapshot(snapshot, session.cli, defaultAccount(session.cli));
      }
      delete session.protected_submit;
      delete session.protected_submits;
      session.status = 'starting'; session.relaunched_at = sw.relaunched_at || new Date().toISOString(); session.active_switch = id;
      if (sw.protected) sw.phase = 'respawned';
      await this.persistSessions();
    } catch (error) {
      if (respawned) {
        if (sw.protected) sw.phase = 'respawning';
        this.log(error);
        return;
      }
      if (rebuildInput?._multiTransaction) await this.rollbackMulti(rebuildInput._multiTransaction);
      const switches = session.switches;
      for (const key of Object.keys(session)) delete session[key];
      Object.assign(session, snapshot, { switches });
      const cleanError = String(error.message || error).replace(/[\r\n]+/g, ' ');
      switches[id].state = 'failed';
      switches[id].error = cleanError;
      if (switches[id].protected) { switches[id].phase = 'failed'; delete switches[id].snapshot; }
      await this.persistSessions();
      await this.emitEvent({ type: 'switch-failed', session: name, thread_id: session.thread_id, switch_id: id, error: cleanError });
    }
  }
  async failedResume(session) {
    session.end_reason = 'switch-resume-failed';
    if (session.switches?.[session.active_switch]) {
      const sw = session.switches[session.active_switch];
      sw.state = 'failed';
      sw.error = 'switch resume failed';
      if (sw.protected) { sw.phase = 'failed'; delete sw.snapshot; }
    }
    delete session.active_switch;
    await this.stopFatal(session);
  }
}
module.exports = { SwitchMethods };
