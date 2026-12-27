'use strict';
const connectors = require('../../connectors');
const sandboxed = session => { const m = connectors.manifest(session.cli); return !!(m?.capabilities.sandbox && connectors.machine(m.cli).sandboxed(session)); };

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const { spawnSync } = require('node:child_process');
const { detectWsl, createWinEnv, worktreeKey, copyPaths } = require('./win-env');
const { ensureCopy, reconcile, readState, writeState, deleteCopy } = require('./win-sync');
const { parseWinOp } = require('./win-args');
const { TOOL_ROLES } = require('./project-mcp');
const { createWinForward } = require('./win-forward');
const unity = require('./win-unity');
const godot = require('./win-godot');
const { engines, engineOf, engineFor, gateEngines } = require('./win-engines');
const { quitBlockedReason } = require('./win-apps');

const error = (status, message) => Object.assign(new Error(message), { status });
const NOT_WSL = 'the Windows bridge only works when Wheelchair runs in WSL';
const SANDBOX = "Windows programs would run outside your sandbox; the bridge can't run them in this session";

class WinBridge {
  constructor(service, options = {}) {
    this.service = service;
    this.stateDir = service.stateDir;
    this.options = options;
    this.detected = detectWsl(options);
    this.winEnv = options.winEnv || createWinEnv({ mount: this.detected.mount, runRoot: options.runRoot, log: service.log });
    this.forwardReady = () => this.detected.interop === true && fs.existsSync(this.winEnv.powershellPath);
    this.forwards = options.forwards || createWinForward({ stateDir: this.stateDir, ready: this.forwardReady, spawnRelay: script => this.winEnv.spawnPs(script, { stdio: ['pipe', 'pipe', 'pipe'] }), log: service.log });
    this.health = { ok: null };
    this.healthProbe = null;
    this.healthDeadlineMs = options.healthDeadlineMs ?? 15000;
    this.healthIntervalMs = options.healthIntervalMs ?? 600000;
    this.readying = new Map();
    this.readyTokens = new Map();
    this.readyQueues = new Map();
    this.readyErrors = new Map();
    this.running = new Map();
    this.copyLocks = new Map();
    this.retiring = new Set();
    this.retireTasks = new Map();
    this.retireTimeoutMs = options.retireTimeoutMs ?? 10000;
    this.toolSessions = new Set();
    this.stopped = new Set();
    this.stopTasks = new Map();
    this.usage = new Map();
    this.archiveAttempted = new Set();
    this.readyTimeoutMs = options.readyTimeoutMs ?? 45000;
    const onAppClosed = app => this.markKey(app.copyKey);
    this.apps = options.apps || new (require('./win-apps').AppTracker)({ winEnv: this.winEnv, stateDir: this.stateDir, log: service.log, onAppClosed });
  }

  check(session, checkTmux = true) {
    const current = this.service.sessions[session.name];
    if (!current || current !== session || current.status === 'stopped' || this.service.archivingThreads.has(session.thread_id) || this.service.archivedThreads?.has(session.thread_id) || this.service.closingThreads.has(session.thread_id)) throw error(409, 'session stopped or thread archived');
    if (checkTmux) {
      const alive = this.service.isAgentLive ? this.service.isAgentLive(session) : (() => { const live = this.service.liveTmux(); return live === null ? null : live.has(session.name); })();
      if (alive === null) throw error(422, 'could not check the session; try again');
      if (!alive) {
        this.killSession(session.name);
        throw error(409, 'session is not running');
      }
    }
  }

  async context(session) {
    const key = worktreeKey(session.worktree);
    const copy = await copyPaths(this.winEnv, session.thread_id, key);
    return { key, copy, worktree: session.worktree, threadId: session.thread_id, stateDir: this.stateDir, winEnv: this.winEnv };
  }

  exists(ctx) {
    return fs.existsSync(path.join(ctx.copy.linux, '.git'));
  }

  register(ctx, session) {
    const state = readState(this.stateDir, ctx.key);
    const gitDir = spawnSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: ctx.worktree, encoding: 'utf8' });
    Object.assign(state, { thread_id: ctx.threadId, worktree: ctx.worktree, copy: ctx.copy, last_session: session.name, role: session.role });
    if (session.role === 'lead' || (session.role === 'sub-lead' && session.purpose !== 'planning')) state.thread_worktree = true;
    if (session.editor_tools?.includes('godot')) state.godot_tool = true;
    if (gitDir.status === 0) state.git_dir = gitDir.stdout.trim();
    writeState(this.stateDir, ctx.key, state);
    return state;
  }

  markKey(key) {
    if (!key) return;
    const file = path.join(this.stateDir, 'win', 'copies', key, 'state.json');
    if (!fs.existsSync(file)) return;
    const state = readState(this.stateDir, key);
    state.used_since_ok = true;
    const now = Date.now();
    const failedAt = state.last_failed ? Date.parse(state.last_failed.at) : 0;
    state.used_at = new Date(Math.max(now, failedAt + 1)).toISOString();
    const prior = this.usage.get(key);
    this.usage.set(key, { count: (prior?.count || 0) + 1, at: state.used_at });
    writeState(this.stateDir, key, state);
  }

  registry() {
    let entries;
    try { entries = fs.readdirSync(path.join(this.stateDir, 'win', 'copies'), { withFileTypes: true }); } catch (err) { if (err.code === 'ENOENT') return []; throw err; }
    return entries.filter(entry => entry.isDirectory()).map(entry => {
      const state = readState(this.stateDir, entry.name);
      if (!state.thread_id || !state.worktree || !state.copy) return null;
      return { key: entry.name, copy: state.copy, worktree: state.worktree, threadId: state.thread_id, stateDir: this.stateDir, winEnv: this.winEnv, state };
    }).filter(Boolean);
  }

  async create(ctx, session) {
    const sources = this.registry().filter(other => other.threadId === ctx.threadId && other.key !== ctx.key && other.state.last_ok && this.exists(other)).map(other => ({ copy: other.copy, last_ok: other.state.last_ok }));
    this.register(ctx, session);
    this.markKey(ctx.key);
    await ensureCopy({ ...ctx, sources });
  }

  hasLiveTools(ctx) {
    const live = this.service.liveTmux();
    if (live === null) return false;
    const nativeLive = this.service.liveNativeNames?.() || new Set();
    return Object.values(this.service.sessions).some(session => this.toolSessions.has(session.name) && (live.has(session.name) || nativeLive.has(session.name)) && session.status !== 'stopped' && worktreeKey(session.worktree) === ctx.key);
  }

  readyQueue(name, operation) {
    const prior = this.readyQueues.get(name) || Promise.resolve();
    const task = prior.catch(() => {}).then(operation);
    this.readyQueues.set(name, task);
    task.finally(() => { if (this.readyQueues.get(name) === task) this.readyQueues.delete(name); }).catch(() => {});
    return task;
  }

  writeReady(name, token, state, extra = {}) {
    return this.readyQueue(name, async () => {
      const dir = path.join(this.stateDir, 'win-ready');
      await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
      const file = path.join(dir, name);
      const temp = path.join(dir, `.${name}.${crypto.randomUUID()}.tmp`);
      try {
        await fsp.writeFile(temp, JSON.stringify({ state, ...extra, at: new Date().toISOString() }), { mode: 0o600 });
        if (this.readyTokens.get(name)?.token === token) await fsp.rename(temp, file);
      } finally { await fsp.rm(temp, { force: true }); }
    });
  }

  async beginReady(session) {
    const token = crypto.randomUUID();
    this.readyTokens.set(session.name, { token, key: null });
    await this.writeReady(session.name, token, 'waiting');
    return token;
  }

  removeReady(name) {
    if (!this.detected.wsl || !this.stateDir) return Promise.resolve();
    return this.readyQueue(name, async () => {
      this.readyTokens.delete(name);
      await fsp.rm(path.join(this.stateDir, 'win-ready', name), { force: true });
    });
  }

  async publishReady(ctx, state, extra) {
    const writes = [];
    for (const [name, value] of this.readyTokens) if (value.key === ctx.key) writes.push(this.writeReady(name, value.token, state, extra));
    await Promise.all(writes.map(write => write.catch(err => this.service.log(err))));
  }

  async sync(ctx) {
    return this.withCopyLock(ctx.key, () => this.syncLocked(ctx));
  }

  // Caller must hold the copy lock.
  async syncLocked(ctx) {
    const prior = this.running.get(ctx.key) || Promise.resolve();
    const task = prior.catch(() => {}).then(async () => {
      const usage = this.usage.get(ctx.key)?.count || 0;
      let succeeded = false;
      try {
        const result = await reconcile(ctx);
        succeeded = true;
        if (result.to_windows.length || result.to_linux.length || result.conflicts.length) this.clearMergeReady(ctx);
        await this.publishReady(ctx, 'ready', { copy: ctx.copy.windows });
        return result;
      } finally {
        const latest = this.usage.get(ctx.key);
        if (latest && latest.count !== usage) {
          const state = readState(this.stateDir, ctx.key);
          state.used_since_ok = true;
          state.used_at = latest.at;
          writeState(this.stateDir, ctx.key, state);
        }
        if (succeeded && this.hasLiveTools(ctx)) this.markKey(ctx.key);
      }
    });
    this.running.set(ctx.key, task);
    try { return await task; } finally { if (this.running.get(ctx.key) === task) this.running.delete(ctx.key); }
  }

  // Lock order: thread lock (when held by the caller), copy lock, then sync queue.
  async withCopyLock(key, operation) {
    const prior = this.copyLocks.get(key) || Promise.resolve();
    const task = prior.catch(() => {}).then(operation);
    this.copyLocks.set(key, task);
    try { return await task; } finally { if (this.copyLocks.get(key) === task) this.copyLocks.delete(key); }
  }

  clearMergeReady(ctx) {
    const state = readState(this.stateDir, ctx.key);
    if (state.merge_ready) { delete state.merge_ready; writeState(this.stateDir, ctx.key, state); }
  }

  markUnity(ctx) {
    const state = readState(this.stateDir, ctx.key);
    state.unity_used = true;
    writeState(this.stateDir, ctx.key, state);
    this.markKey(ctx.key);
  }

  engineContext(ctx) {
    return { ...ctx, names: (this.apps.apps || []).filter(a => a.running && a.kind === 'editor' && engineOf(a) === 'godot').map(a => a.program).filter(Boolean) };
  }

  gateList(ctx, marker = false) {
    return gateEngines({ key: ctx.key, state: readState(this.stateDir, ctx.key), apps: this.apps.apps || [], worktree: ctx.worktree }, { marker });
  }

  markEditor(ctx, engine) {
    if (engine === 'unity') return this.markUnity(ctx);
    const state = readState(this.stateDir, ctx.key); state.godot_used = true; writeState(this.stateDir, ctx.key, state); this.markKey(ctx.key);
  }

  async editor(session, ctx, args, launchOptions = null) {
    const result = (state, reason, extra = {}) => ({ state, reason, copy: ctx.copy.windows, owned: false, ...extra });
    if (this.retiring.has(ctx.key) && !args.status && !args.close) return result('blocked', 'This Windows copy is being retired; retry after cleanup.');
    return this.withCopyLock(ctx.key, async () => {
      try {
        if (this.retiring.has(ctx.key) && !args.status && !args.close) return result('blocked', 'This Windows copy is being retired; retry after cleanup.');
        this.check(session);
        let app = (this.apps.apps || []).find(a => a.kind === 'editor' && a.copyKey === ctx.key && a.running);
        const opening = !args.status && !args.close;
        const gates = this.gateList(ctx, true);
        let selected = null, selectionError = null;
        if (opening) selected = engineFor(ctx.worktree, session);
        else if (!app && args.close) selected = gates[0] || null;
        else if (!app) {
          try { selected = engineFor(ctx.worktree, session); } catch (err) { if (!(err instanceof godot.UserError)) throw err; selectionError = err.message; }
          selected ||= gates.includes('godot') ? 'godot' : gates[0];
        }
        let engine = app ? engineOf(app) : selected;
        if (!engine) return result('blocked', 'This checkout is not a Unity project.');
        let label = engines[engine].label;
        let projectWindows = null, projectError = selectionError;
        let extra = {};
        if (!args.status && !args.close) {
          await this.create(ctx, session);
          await this.syncLocked(ctx);
          this.check(session);
        }
        let found = await engines[engine].discover(this.engineContext(ctx));
        if (found.ambiguous) return result('blocked', `Multiple ${label} editors match this copy; close the extras and retry.`, extra);
        if (found.batch.length) return result('blocked', `A ${label} batch job is using this copy; wait for it to exit and retry.`, extra);
        let state;
        if (app) {
          state = await this.apps.reconcileEditor(app, found);
          found = state.scan || found;
          if (state.state === 'gone') app = null;
          else if (state.state === 'intent') {
            if (state.discovered) this.markEditor(ctx, engine);
            return result('blocked', 'A previous launch is unresolved; wait for it to finish and check again.', state.discovered ? { pid: state.discovered.pid } : {});
          }
        }
        if (state?.scan?.ambiguous) return result('blocked', `Multiple ${label} editors match this copy; close the extras and retry.`, extra);
        if (state?.scan?.batch.length) return result('blocked', `A ${label} batch job is using this copy; wait for it to exit and retry.`, extra);
        if (opening && state?.scan && engines[engine].blocksOnGames && found.games.length) return result('blocked', 'The game is still running from this copy. Close it and retry.');
        if (opening && app && engine !== selected) return result('blocked', `${label} is still open on this copy; close it first.`, extra);
        if (opening && !app && engine !== selected) {
          if (found.editor || found.ambiguous) return result('blocked', `${label} is still open on this copy; close it first.`, extra);
          engine = selected;
          if (!engine) return result('blocked', 'This checkout is not a Unity project.');
          label = engines[engine].label;
          found = await engines[engine].discover(this.engineContext(ctx));
          if (found.ambiguous) return result('blocked', `Multiple ${label} editors match this copy; close the extras and retry.`);
          if (found.batch.length) return result('blocked', `A ${label} batch job is using this copy; wait for it to exit and retry.`);
        }
        if (engine === 'godot' && !args.close) {
          let project;
          if (!projectError) try { project = godot.findProject(ctx.worktree); } catch (err) { if (!args.status || !(err instanceof godot.UserError)) throw err; projectError = err.message; }
          projectWindows = project ? path.win32.join(ctx.copy.windows, ...path.relative(ctx.worktree, project).split(path.sep).filter(Boolean)) : null;
          extra = { project_windows: projectWindows };
        }
        if (opening) {
          for (const other of this.gateList(ctx, true).filter(name => name !== engine)) {
            const otherScan = await engines[other].discover(this.engineContext(ctx));
            if (otherScan.editor || otherScan.ambiguous) return result('blocked', `${engines[other].label} is still open on this copy; close it first.`, extra);
          }
        }
        if (engine === 'godot' && found.editor && projectWindows && !unity.samePath(found.editor.project_windows, projectWindows) && !args.close) return result('blocked', `Godot is open on ${found.editor.project_windows}, but this copy's game is at ${projectWindows}. Close it first.`, extra);
        if (engines[engine].blocksOnGames && args.close && found.games.length) return result('blocked', 'The game is still running from this copy. Close it and retry.', extra);
        if (found.editor && !app) {
          this.register(ctx, session);
          app = { id: crypto.randomUUID(), kind: 'editor', copyKey: ctx.key, session: session.name, projectPath: ctx.copy.windows, program: engines[engine].recordProgram(found.editor), ...engines[engine].recordFields(), pid: found.editor.pid, created: found.editor.created, running: true, owned: false, events: [] };
          this.apps.apps.push(app);
          if (!args.status && !args.close) this.apps.editorEvent(app, 'reuse', 'external editor found');
          state = { state: found.editor.state };
        }
        if (app) {
          this.markEditor(ctx, engine);
          const owned = app.owned !== false;
          if (args.close) {
            const quit = await this.apps.quitEditor(app, 'explicit editor close', { explicit: true, state });
            if (engines[engine].blocksOnGames && quit === 'requested' && (await engines[engine].discover(this.engineContext(ctx))).games.length) {
              this.apps.gameInterruptedQuit(app);
              return result('blocked', 'The game is still running from this copy. Close it and retry.', extra);
            }
            if (quit === 'gone') return app.running ? result('blocked', `${label} is still open on this copy; close it first.`, { owned, pid: app.pid, ...extra }) : result('absent', 'The editor has exited.', { owned, ...extra });
            if (quit !== 'requested') return result('blocked', quitBlockedReason(quit, engine) || `${label} quit returned ${quit}; resolve the issue and retry.`, { owned, pid: app.pid });
            return result(state.state, 'Quit requested; finish any save prompt and wait for the editor to exit.', { owned, pid: app.pid });
          }
          if (!args.status && !args.close && owned) await this.apps.reuseEditor(app, 'editor requested', state);
          const launched = (app.events?.find(e => e.type === 'launch-intent') || app.events?.find(e => e.type === 'reuse'))?.at;
          const elapsed = launched ? Math.floor((Date.now() - Date.parse(launched)) / 1000) : 0;
          return result(state.state, projectError || (elapsed >= 600 && state.state === 'starting' ? `Editor still starting after ${elapsed} seconds; ask for help and do not relaunch.` : `Matching ${label} editor found.`), { owned, pid: app.pid, ...extra, ...engines[engine].resultFields(app.program, found.editor?.unsaved) });
        }
        if (args.status || args.close) return result(projectError ? 'blocked' : 'absent', projectError || 'No editor is open for this copy.', extra);
        const prepared = launchOptions || await engines[engine].prepareOpen(this.engineContext(ctx));
        const program = prepared.program;
        this.markEditor(ctx, engine);
        app = await this.apps.launchEditor(session, { copyKey: ctx.key, projectPath: ctx.copy.windows, cwd: ctx.copy.windows, ...prepared, ...engines[engine].recordFields() });
        this.markEditor(ctx, engine);
        this.clearMergeReady(ctx);
        return result('starting', `${label} editor launched.`, { owned: true, pid: app.pid, ...extra, ...engines[engine].resultFields(program, false, prepared.note) });
      } catch (err) {
        return result('blocked', err instanceof godot.UserError ? err.message : `${err.message}; resolve the issue and retry.`);
      }
    });
  }

  async beforeLaunch(session, options = {}) {
    if (session.repos) return;
    let timer;
    let token;
    if (this.detected.wsl && TOOL_ROLES.has(session.role) && options.wrappedTools) {
      try { token = await this.beginReady(session); } catch (err) { this.service.log(err); }
    }
    try {
      await Promise.race([this.prepareLaunch(session, { ...options, token }), new Promise(resolve => {
        timer = setTimeout(() => {
          this.readyErrors.set(worktreeKey(session.worktree), 'Windows copy is still being readied');
          resolve();
        }, options.timeoutMs ?? this.readyTimeoutMs);
      })]);
    } finally { clearTimeout(timer); }
  }

  afterLaunch(session) {
    if (session.repos) return;
    if (!this.detected.wsl || !session.worktree) return;
    const key = worktreeKey(session.worktree);
    this.markKey(key);
    const task = this.readying.get(key);
    if (task) task.then(() => this.markKey(key)).catch(err => this.service.log(err));
  }

  async prepareLaunch(session, { windowsTools, wrappedTools, token, timeoutMs } = {}) {
    try {
      if (!this.detected.wsl || !TOOL_ROLES.has(session.role)) return;
      const key = session.worktree && worktreeKey(session.worktree);
      while (key && this.retiring.has(key)) await this.retireTasks.get(key);
      if (wrappedTools && !token) {
        try { token = await this.beginReady(session); } catch (err) { this.service.log(err); }
      }
      const ctx = await this.context(session);
      if (token && this.readyTokens.get(session.name)?.token === token) this.readyTokens.get(session.name).key = ctx.key;
      if (!windowsTools && !this.exists(ctx) && !this.readying.has(ctx.key)) return;
      if (windowsTools) this.toolSessions.add(session.name);
      if (this.exists(ctx)) {
        this.register(ctx, session);
        this.markKey(ctx.key);
      } else if (this.readying.has(ctx.key) && !windowsTools) {
        this.readying.get(ctx.key).then(() => {
          if (this.exists(ctx)) {
            this.register(ctx, session);
            this.markKey(ctx.key);
          }
        }).catch(err => this.service.log(err));
      }
      if (!windowsTools) return;
      let task = this.readying.get(ctx.key);
      if (!task) {
        task = (async () => {
          try {
            await this.withCopyLock(ctx.key, async () => {
              await this.create(ctx, session);
              await this.syncLocked(ctx);
            });
            this.readyErrors.delete(ctx.key);
          } catch (err) {
            this.readyErrors.set(ctx.key, err.message);
            await this.publishReady(ctx, 'failed', { reason: err.message });
            this.service.log(err);
          } finally {
            this.readying.delete(ctx.key);
          }
        })();
        this.readying.set(ctx.key, task);
      }
      let timer;
      await Promise.race([task, new Promise(resolve => {
        timer = setTimeout(() => {
          this.readyErrors.set(ctx.key, 'Windows copy is still being readied');
          resolve();
        }, timeoutMs ?? this.readyTimeoutMs);
      })]);
      clearTimeout(timer);
    } catch (err) {
      if (token) await this.writeReady(session.name, token, 'failed', { reason: err.message }).catch(e => this.service.log(e));
      this.service.log(err);
    }
  }

  // A legacy Windows copy may outlive the terminal that first used it.
  // Neither a missing pane nor a stale registry row proves a runner exited.
  nativeSharing(ctx) {
    const { nativeOwners, sessions } = this.service;
    if (nativeOwners?.invalid.size) return true;
    for (const session of Object.values(sessions)) {
      if (session.transport !== 'native' || !session.worktree || worktreeKey(session.worktree) !== ctx.key) continue;
      if (nativeOwners?.running(session).running !== false) return true;
    }
    // A crash can publish the owner before the worktree is registered.
    if (nativeOwners) for (const owner of nativeOwners.owners.values()) {
      if (owner.stopped) continue;
      // A replacement can reuse a checkout across threads. Its owner file
      // records the path even if sessions.json never received the new row.
      const checkout = owner.workerCheckout || owner.verifierCheckout;
      if (checkout && worktreeKey(checkout) === ctx.key) return true;
      if (owner.thread === ctx.threadId && !nativeOwners.matches(owner, sessions[owner.launch.name])) return true;
    }
    return false;
  }

  liveSharing(ctx, excluded) {
    if (this.nativeSharing(ctx)) return true;
    const live = this.service.liveTmux();
    if (live === null) return true;
    return Object.values(this.service.sessions).some(session => session.transport !== 'native' && session.name !== excluded && session.worktree && session.status !== 'stopped' && live.has(session.name) && worktreeKey(session.worktree) === ctx.key);
  }

  async remove(ctx, saveUnresolved) {
    if (this.nativeSharing(ctx)) {
      return { reason: 'Native ownership is unresolved.' };
    }
    if (this.apps.apps?.some(app => app.kind === 'editor' && app.running && app.copyKey === ctx.key)) {
      return { reason: 'An editor is still open.' };
    }
    const state = readState(this.stateDir, ctx.key);
    const worktree = fs.existsSync(ctx.worktree) ? ctx.worktree : state.git_dir;
    if (!worktree || !fs.existsSync(worktree)) {
      return { reason: 'The repository needed to delete the Windows copy is unavailable.' };
    }
    await deleteCopy({ ...ctx, worktree }, { saveUnresolved });
    return null;
  }

  // Caller holds the copy lock. Preparation may explicitly retry a cancelled quit.
  async quitGate(ctx, { prepare = false, restricted = false, observeOnly = false } = {}) {
    const blocked = (reason, action) => ({ reason, action });
    if (this.nativeSharing(ctx)) return blocked('Native ownership is unresolved.', 'Wait for the native owner to stop or resolve its ownership.');
    for (const engine of this.gateList(ctx, !prepare && !observeOnly)) {
      const spec = engines[engine];
      const label = spec.label;
      const fail = (reason, action) => ({ ...blocked(reason, action), engine });
      const hazards = (found, editor = false) => {
        if (found.ambiguous) return fail(`Multiple ${label} editors match this copy.`, 'Close the editors by hand and retry.');
        if (spec.blocksOnGames && found.games.length) return fail('The game is still running from this copy.', 'Close it and retry.');
        if (found.batch.length) return fail(spec.batchReason, spec.batchAction);
        if (editor && found.editor) return fail(`${label} is still open.`, `Finish or cancel the save prompt and close ${label} by hand.`);
        return null;
      };
      try {
        let found = await spec.discover(this.engineContext(ctx));
        let hazard = hazards(found);
        if (hazard) return hazard;
        let app = (this.apps.apps || []).find(a => a.kind === 'editor' && a.copyKey === ctx.key && a.running && engineOf(a) === engine);
        const editorState = app && await this.apps.reconcileEditor(app, found);
        found = editorState?.scan || found;
        hazard = hazards(found);
        if (hazard) return hazard;
        if (editorState?.state === 'gone') app = null;
        if (editorState?.state === 'intent') return fail(`A ${label} launch is unresolved.`, 'Check Windows and retry.');
        if (found.editor && !app && restricted) return { ...fail(`An external ${label} editor is using this copy.`, 'Ask your starter to arrange its closure and retry preparation.'), needsOwner: true };
        if (found.editor && !app) return fail(`An external ${label} editor is using this copy.`, quitBlockedReason('blocked: opened outside Wheelchair; close it by hand'));
        let quit;
        if (app) {
          if (restricted) return { ...fail(`${label} is open.`, 'Ask your starter to close the editor and retry preparation.'), needsOwner: true };
          if (observeOnly) return fail(`${label} is open.`, '');
          quit = await this.apps.quitEditor(app, prepare ? 'worker merge preparation' : 'copy retirement', { state: editorState, explicit: prepare });
          if (quit === 'requested' || quit === 'outstanding') {
            const exited = await this.apps.waitForExit(app, { timeout: quit === 'requested' ? this.retireTimeoutMs : 0 });
            if (!exited && !spec.rescanAfterQuit) return fail(`${label} is still open.`, `Finish or cancel the save prompt and close ${label} by hand.`);
          } else if (quit !== 'gone') return fail(quitBlockedReason(quit, engine) || `${label} quit returned ${quit}. Check Windows and retry.`, '');
        }
        if (spec.rescanAfterQuit) {
          const fresh = await spec.discover(this.engineContext(ctx));
          if (quit === 'requested' && spec.blocksOnGames && fresh.games.length) this.apps.gameInterruptedQuit(app);
          hazard = hazards(fresh, true);
          if (hazard) return hazard;
          if (app?.running) return fail(`${label} is still open.`, `Finish or cancel the save prompt and close ${label} by hand.`);
        }
      } catch (err) { return fail(`Could not confirm ${label} has exited: ${err.message}.`, 'Check Windows and retry.'); }
    }
    return null;
  }

  gitValue(cwd, ...args) {
    const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr.trim() || 'Git check failed');
    return result.stdout.trim();
  }

  async prepareMerge(session, ctx) {
    const ownsCheckout = session.worktree && Object.values(this.service.sessions).some(worker => worker.role === 'worker' && worker.thread_id === session.thread_id && worker.created_worktree && !worker.repos && worker.worktree && path.resolve(worker.worktree) === path.resolve(session.worktree));
    if (session.role !== 'worker' || session.repos || !ownsCheckout) throw error(403, 'only a worker in its own separate checkout may prepare a merge');
    if (!this.exists(ctx)) return { state: 'ready' };
    return this.withCopyLock(ctx.key, async () => {
      this.clearMergeReady(ctx);
      const state = readState(this.stateDir, ctx.key);
      if (!this.gateList(ctx).length) return { state: 'ready' };
      const blocked = await this.quitGate(ctx, { prepare: true, restricted: sandboxed(session) });
      if (blocked) return { state: blocked.needsOwner ? 'needs-owner-close' : 'blocked', reason: `${blocked.reason} ${blocked.action}` };
      try {
        const sync = await this.syncLocked(ctx);
        const status = spawnSync('git', ['status', '--porcelain', '-z'], { cwd: ctx.worktree, encoding: 'utf8' });
        if (status.status !== 0) throw new Error(status.stderr.trim() || 'Git status failed');
        const entries = status.stdout.split('\0').filter(Boolean);
        const paths = [];
        for (let i = 0; i < entries.length; i++) { paths.push(entries[i].slice(3)); if (/[RC]/.test(entries[i].slice(0, 2)) && entries[i + 1]) paths.push(entries[++i]); }
        if (paths.length || sync.conflicts.length || sync.unresolved.length) return { state: 'dirty', paths: [...new Set([...paths, ...sync.conflicts.map(item => item.path), ...sync.unresolved])] };
        const branch = this.gitValue(ctx.worktree, 'branch', '--show-current');
        if (!branch) throw new Error('Worker branch cannot be determined');
        const head = this.gitValue(ctx.worktree, 'rev-parse', 'HEAD');
        const ready = { thread: session.thread_id, copy: ctx.key, branch, head };
        const latest = readState(this.stateDir, ctx.key); latest.merge_ready = ready; writeState(this.stateDir, ctx.key, latest);
        return { state: 'ready', ...ready };
      } catch (err) { return { state: 'blocked', reason: `${err.message}; resolve the issue and retry preparation.` }; }
    });
  }

  async withMergeCheck(caller, cwd, args, merge) {
    if (!this.detected.wsl || caller.repos || args.includes('--abort') || args.includes('--continue')) return merge();
    const commits = [];
    for (const arg of args) {
      if (arg.startsWith('-')) continue;
      const resolved = spawnSync('git', ['rev-parse', '--verify', `${arg}^{commit}`], { cwd, encoding: 'utf8' });
      if (resolved.status === 0) commits.push(resolved.stdout.trim());
    }
    const candidates = [];
    for (const worker of Object.values(this.service.sessions)) {
      if (worker.role !== 'worker' || worker.thread_id !== caller.thread_id || !worker.created_worktree || worker.worktree_removed || !worker.worktree || !fs.existsSync(worker.worktree)) continue;
      const ctx = await this.context(worker);
      if (!this.exists(ctx) || !this.gateList(ctx).length) continue;
      let tip;
      try { tip = this.gitValue(worker.worktree, 'rev-parse', 'HEAD'); } catch { continue; }
      const matched = commits.filter(commit => spawnSync('git', ['merge-base', '--is-ancestor', commit, tip], { cwd }).status === 0 && spawnSync('git', ['merge-base', '--is-ancestor', commit, 'HEAD'], { cwd }).status !== 0);
      if (matched.length) candidates.push({ ctx, worker, matched });
    }
    candidates.sort((a, b) => a.ctx.key.localeCompare(b.ctx.key));
    const check = async index => {
      if (index === candidates.length) return merge();
      const { ctx, worker, matched } = candidates[index];
      return this.withCopyLock(ctx.key, async () => {
        const refuse = reason => { throw error(409, `${reason} Send this back to the worker to prepare the merge again.`); };
        let tip, branch;
        try { tip = this.gitValue(ctx.worktree, 'rev-parse', 'HEAD'); branch = this.gitValue(ctx.worktree, 'branch', '--show-current'); } catch { return refuse('Worker checkout cannot be checked.'); }
        const ready = readState(this.stateDir, ctx.key).merge_ready;
        if (!ready || ready.thread !== worker.thread_id || ready.copy !== ctx.key || ready.branch !== branch || ready.head !== tip || matched.some(sha => sha !== tip)) return refuse('Worker merge readiness is missing or stale.');
        const blocked = await this.quitGate(ctx, { observeOnly: true });
        if (blocked) return refuse(blocked.reason);
        let changed;
        try {
          const sync = await this.syncLocked(ctx);
          changed = sync.conflicts.length || sync.unresolved.length || this.gitValue(ctx.worktree, 'status', '--porcelain') || this.gitValue(ctx.worktree, 'rev-parse', 'HEAD') !== tip || !readState(this.stateDir, ctx.key).merge_ready;
        } catch (err) { return refuse(`Worker copy could not be checked: ${err.message}.`); }
        if (changed) return refuse('Worker copy changed after preparation.');
        return check(index + 1);
      });
    };
    return check(0);
  }

  // The caller holds any thread and session locks before entering this gate.
  async retire(session, { kind, destroy }) {
    if (!this.detected.wsl || session.repos || !session.worktree) return { kept: false, value: await destroy() };
    const stopping = this.stopTasks.get(session.name);
    if (stopping) await stopping.termination;
    const ctx = await this.context(session);
    if (this.retiring.has(ctx.key)) {
      await this.retireTasks.get(ctx.key);
      return this.retire(session, { kind, destroy });
    }
    if (!this.exists(ctx) && !this.readying.has(ctx.key)) return { kept: false, value: await destroy() };
    this.retiring.add(ctx.key);
    let finish;
    this.retireTasks.set(ctx.key, new Promise(resolve => { finish = resolve; }));
    try {
      if (this.readying.has(ctx.key)) await this.readying.get(ctx.key);
      return await this.withCopyLock(ctx.key, async () => {
        if (!this.exists(ctx)) return { kept: false, value: await destroy() };
        const keep = (reason, action, engine) => {
          const message = `Windows copy ${ctx.copy.linux}: ${reason} ${action} Cleanup finishes on its next retry.`;
          const state = readState(this.stateDir, ctx.key);
          state.retire = { reason: message, engine, at: new Date().toISOString(), session: session.name, kind };
          writeState(this.stateDir, ctx.key, state);
          return { kept: true, reason: message, engine };
        };
        const state = readState(this.stateDir, ctx.key);
        const gateList = this.gateList(ctx, true);
        const unityCopy = gateList.length > 0;
        const syncEngine = gateList.length === 1 ? gateList[0] : undefined;
        if (unityCopy) {
          const blocked = await this.quitGate(ctx);
          if (blocked) return keep(blocked.reason, blocked.action, blocked.engine);
        }
        if (kind === 'other' || (kind === 'merge' && unityCopy)) {
          if (this.needsFinal(ctx)) {
            try { await this.syncLocked(ctx); } catch (err) { return keep(`Final Windows sync failed: ${err.message}.`, 'Resolve the sync failure and retry.', syncEngine); }
          }
          if (unityCopy && readState(this.stateDir, ctx.key).last_failed) return keep('The last Windows sync failed.', 'Resolve the sync failure and retry.', syncEngine);
        }
        const value = await destroy();
        if (value && value.gone === false) {
          const reason = `Windows copy ${ctx.copy.linux}: ${value.reason || 'Checkout removal failed.'}`;
          const latest = readState(this.stateDir, ctx.key);
          delete latest.retire;
          writeState(this.stateDir, ctx.key, latest);
          return { kept: true, reason };
        }
        const latest = readState(this.stateDir, ctx.key);
        delete latest.retire;
        writeState(this.stateDir, ctx.key, latest);
        try {
          let failure;
          if (kind === 'verifier' || kind === 'planning' || kind === 'merge') failure = await this.remove(ctx, false);
          else if (!latest.last_failed) failure = await this.remove(ctx, true);
          if (failure) this.service.log(`keeping Windows copy ${ctx.copy.linux}: ${failure.reason}`);
        } catch (err) { this.service.log(err); }
        return { kept: false, value };
      });
    } finally { this.retiring.delete(ctx.key); this.retireTasks.delete(ctx.key); finish(); }
  }

  async killSession(name) {
    const result = await this.apps.killSession(name);
    if (result.wasRunning) for (const key of result.copyKeys) this.markKey(key);
    return result;
  }

  // T4 calls this once per stop, possibly after setting session.status to stopped.
  onStop(session) {
    if (session.repos) return;
    if (this.detected.wsl) this.removeReady(session.name).catch(err => this.service.log(err));
    if (!this.detected.wsl || this.stopped.has(session.name)) return;
    this.stopped.add(session.name);
    this.toolSessions.delete(session.name);
    const termination = this.killSession(session.name);
    const task = Promise.resolve(termination).then(async () => {
      const ctx = await this.context(session);
      if (this.readying.has(ctx.key)) await this.readying.get(ctx.key);
      if (!this.exists(ctx)) return;
      if (session.role === 'verifier' || session.purpose === 'planning') await this.retire(session, { kind: session.role === 'verifier' ? 'verifier' : 'planning', destroy: async () => ({ gone: true }) });
      else if ((session.role === 'lead' || session.role === 'sub-lead') && !this.liveSharing(ctx, session.name) && readState(this.stateDir, ctx.key).used_since_ok && fs.existsSync(ctx.worktree)) await this.sync(ctx);
    }).catch(err => this.service.log(err)).finally(() => this.stopTasks.delete(session.name));
    this.stopTasks.set(session.name, { task, termination, session });
  }

  async onWorktreeRemoved(session, { kind }) {
    if (session.repos || !this.detected.wsl) return;
    const stopping = this.stopTasks.get(session.name);
    if (stopping) await stopping.task;
    return this.retire(session, { kind, destroy: async () => ({ gone: true }) });
  }

  needsFinal(ctx) {
    const state = readState(this.stateDir, ctx.key);
    if (!fs.existsSync(ctx.worktree) || !state.used_since_ok) return false;
    return !state.last_failed || (state.used_at && state.used_at > state.last_failed.at);
  }

  archiveCheck(threadId) {
    const pending = [];
    for (const ctx of this.registry().filter(item => item.threadId === threadId)) {
      if (this.nativeSharing(ctx)) {
        pending.push(ctx.state.last_session);
        continue;
      }
      const stopping = [...this.stopTasks.values()].find(item => item.session.worktree && worktreeKey(item.session.worktree) === ctx.key);
      const running = stopping?.task || this.readying.get(ctx.key) || this.copyLocks.get(ctx.key) || this.running.get(ctx.key);
      if (running) {
        if (!stopping && (this.readying.has(ctx.key) || this.running.has(ctx.key))) this.archiveAttempted.add(ctx.key);
        pending.push(ctx.state.last_session);
      } else if (!ctx.state.retire && !this.gateList(ctx, true).length && !this.archiveAttempted.has(ctx.key) && this.needsFinal(ctx)) {
        this.archiveAttempted.add(ctx.key);
        this.sync(ctx).catch(err => this.service.log(err));
        pending.push(ctx.state.last_session);
      }
    }
    return { pending };
  }

  // Copies whose last reconcile failed: the copy and its checkout are both kept.
  archiveFailed(threadId) {
    return this.registry().filter(ctx => ctx.threadId === threadId && (ctx.state.last_failed || ctx.state.retire))
      .map(ctx => ({ worktree: ctx.worktree, copy: ctx.copy.linux, ...(ctx.state.retire ? { reason: ctx.state.retire.reason, retire: true, engine: ctx.state.retire.engine } : {}) }));
  }

  async archiveFinish(threadId, kept = []) {
    const threadDirs = new Set();
    for (const ctx of this.registry().filter(item => item.threadId === threadId)) {
      threadDirs.add(path.dirname(ctx.copy.linux));
      if (this.running.has(ctx.key)) await this.running.get(ctx.key).catch(() => {});
      const state = readState(this.stateDir, ctx.key);
      if (state.last_failed || state.retire || kept.some(item => path.resolve(item.worktree) === path.resolve(ctx.worktree))) {
        this.service.log(`keeping Windows copy ${ctx.copy.linux}: checkout or retirement retained`);
        continue;
      }
      try {
        const session = { name: state.last_session, thread_id: ctx.threadId, worktree: ctx.worktree };
        await this.retire(session, { kind: 'other', destroy: async () => ({ gone: true }) });
      } catch (err) { this.service.log(err); }
      this.archiveAttempted.delete(ctx.key);
    }
    // D14: archive removes the thread's copies folder; a kept copy keeps it (rmdir refuses a non-empty folder).
    // Copies removed with their worktree earlier in this archive are no longer in the registry, so the
    // thread's folder is also derived from the thread id. Only a plain id names a folder of its own.
    if (this.detected.wsl && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(String(threadId))) {
      try { threadDirs.add(path.dirname((await copyPaths(this.winEnv, threadId, 'x')).linux)); } catch (err) { this.service.log(err); }
    }
    for (const dir of threadDirs) {
      if (path.basename(dir) !== String(threadId)) continue;
      try { fs.rmdirSync(dir); } catch (err) { if (err.code !== 'ENOENT' && err.code !== 'ENOTEMPTY' && err.code !== 'EEXIST') this.service.log(err); }
    }
  }

  async sweep() {
    const live = this.service.liveTmux();
    if (live === null) return;
    const allLive = new Set([...live, ...(this.service.liveNativeNames?.() || [])]);
    const result = await this.apps.sweep(allLive);
    for (const key of result.copyKeys) this.markKey(key);
    for (const ctx of this.registry()) {
      if (ctx.state.retire && ['verifier', 'planning'].includes(ctx.state.retire.kind)) {
        await this.service.retryWindowsRetirement?.(ctx.state.retire).catch(err => this.service.log(err));
        continue;
      }
      if (ctx.state.thread_worktree && !this.liveSharing(ctx) && this.needsFinal(ctx) && !this.running.has(ctx.key)) {
        try { await this.sync(ctx); } catch (err) { this.service.log(err); }
      }
    }
  }

  bridgeHealth() {
    if (!this.detected.kernel) return { ok: true };
    if (!this.detected.interop) return { ok: false, reason: "Windows interop is off in WSL, so Windows programs can't run" };
    return this.health;
  }

  runBridgeProbe() {
    if (!this.detected.wsl || this.healthProbe) return this.healthProbe;
    let timer;
    const deadline = new Promise(resolve => { timer = setTimeout(() => resolve({ ok: false, reason: "Windows didn't answer within 15 seconds" }), this.healthDeadlineMs); });
    const probe = Promise.resolve().then(() => this.winEnv.probe()).catch(err => ({ ok: false, reason: err.message }));
    const task = Promise.race([probe, deadline]).then(result => { this.health = result; return result; }).finally(() => { clearTimeout(timer); if (this.healthProbe === task) this.healthProbe = null; });
    this.healthProbe = task;
    return task;
  }

  async bridgeHealthWait(ms) {
    if (!this.healthProbe) return this.bridgeHealth();
    let timer;
    await Promise.race([this.healthProbe, new Promise(resolve => { timer = setTimeout(resolve, ms); })]);
    clearTimeout(timer);
    return this.bridgeHealth();
  }

  async startup() {
    const tmux = this.service.liveTmux?.() ?? null;
    const held = this.service.heldNativeNames?.();
    const live = tmux === null || held === null ? null : new Set([...tmux, ...(held || [])]);
    if (this.detected.kernel) {
      await this.forwards.restore(live);
      this.runBridgeProbe();
      this.healthTimer = setInterval(() => this.runBridgeProbe(), this.healthIntervalMs);
      this.healthTimer.unref();
    }
    await this.apps.startup();
    if (this.detected.wsl) {
      if (tmux) for (const session of Object.values(this.service.sessions || {})) {
        if (!TOOL_ROLES.has(session.role) || session.status === 'stopped' || !session.worktree || !(tmux.has(session.name) || live?.has(session.name) || (held === null && session.transport === 'native'))) continue;
        try {
          const ctx = await this.context(session);
          if (!this.exists(ctx)) continue;
          this.toolSessions.add(session.name);
          this.register(ctx, session);
          this.markKey(ctx.key);
        } catch (err) { this.service.log(err); }
      }
      await this.sweep();
    }
  }

  async sessionEnv(session, baseEnv = {}) {
    if (session.repos) return {};
    if (!this.detected.wsl || !TOOL_ROLES.has(session.role)) return {};
    try {
      const ctx = await this.context(session);
      return { WHEELCHAIR_WINDOWS_PROJECT: ctx.copy.windows, WSLENV: [baseEnv.WSLENV, 'WHEELCHAIR_WINDOWS_PROJECT'].filter(Boolean).join(':') };
    } catch (err) {
      this.service.log(err);
      return {};
    }
  }

  async info(session, ctx) {
    const isSandboxed = sandboxed(session);
    const versions = await this.winEnv.versions();
    const reason = this.readyErrors.get(ctx.key) || versions.reason;
    const ready = !this.readying.has(ctx.key) && !reason;
    this.disk ||= new (require('./win-disk').WinDisk)(this.winEnv);
    const disk = await this.disk.info(ctx);
    return { wsl: true, ok: versions.ok, ready, ...(reason ? { reason } : {}), copy_windows: ctx.copy.windows, copy_linux: ctx.copy.linux, sandboxed: isSandboxed, disk };
  }

  async handle(session, body) {
    if (!this.detected.wsl) throw error(422, NOT_WSL);
    if (session.role === 'researcher') throw error(403, 'researchers cannot use the Windows bridge');
    if (session.role === 'reviewer' || session.role === 'mapper') throw error(403, 'reviewers and mappers cannot use the Windows bridge');
    this.check(session);
    const op = body?.op;
    const args = parseWinOp(op, body?.args);
    if (args.env?.some(([key]) => key.toUpperCase() === 'WHEELCHAIR_SESSION_TOKEN')) throw error(400, 'invalid environment variable');
    if ((op === 'run' || op === 'start' || (op === 'editor' && !args.status && !args.prepare)) && sandboxed(session)) throw error(403, SANDBOX);
    let target = session;
    if (op === 'editor' && args.worker) {
      target = this.service.sessions[args.worker];
      if (!target || target.role !== 'worker' || target.started_by !== session.name || target.thread_id !== session.thread_id || (target.started_by_instance && target.started_by_instance !== session.session_instance)) throw error(403, 'worker must be your live direct child in this thread');
      this.check(target);
      const registered = this.registry().find(item => item.worktree === target.worktree && item.threadId === target.thread_id);
      if (!registered) throw error(409, 'worker has no registered Windows copy; run win sync first');
    }
    try {
      let ctx;
      try {
        ctx = await this.context(target);
      } catch (err) {
        if (op !== 'info') throw err;
        return { wsl: true, ok: false, ready: false, reason: err.message, copy_windows: null, copy_linux: null, sandboxed: sandboxed(session) };
      }
      if (this.retiring.has(ctx.key) && (['run', 'start', 'sync'].includes(op) || (op === 'editor' && !args.status && !args.close))) throw error(409, 'This Windows copy is being retired; retry after cleanup.');
      if (this.exists(ctx)) {
        this.register(ctx, target);
        this.markKey(ctx.key);
      }
      if (op === 'info') return await this.info(session, ctx);
      if (this.readying.has(ctx.key)) await this.readying.get(ctx.key).catch(() => {});
      this.check(session);
      if (op === 'editor' && args.prepare) return await this.prepareMerge(session, ctx);
      if (op === 'editor') return await this.editor(target, ctx, args);
      if (op === 'path') return { path: /^[a-z]:[\\/]|^\\\\/i.test(args.path) ? this.winEnv.toLinux(args.path) : this.winEnv.toWindows(args.path) };
      const projectArg = ['run', 'start'].includes(op) ? unity.projectPath(args.argv) : null;
      const resolvedProject = projectArg && path.win32.resolve(ctx.copy.windows, projectArg);
      const interactiveUnity = ['run', 'start'].includes(op) && path.win32.basename(args.program).toLowerCase() === 'unity.exe' && unity.samePath(resolvedProject, ctx.copy.windows) && !args.argv.some(a => a.toLowerCase() === '-batchmode');
      if (interactiveUnity && op === 'run') throw error(400, 'Use win editor for an interactive Unity editor.');
      if (interactiveUnity) { const argv = [...args.argv]; argv[argv.findIndex(a => a.toLowerCase() === '-projectpath') + 1] = ctx.copy.windows; return await this.editor(session, ctx, {}, { program: args.program, argv, env: args.env }); }
      if (['run', 'start'].includes(op) && session.editor_tools?.includes('godot')) {
        const saved = godot.readSaved(this.stateDir, true);
        const names = [...this.engineContext(ctx).names, ...(saved ? [saved.path] : [])];
        const folder = godot.interactiveEditor(args.program, args.argv, ctx.copy.windows, names);
        let selected = null;
        if (folder) {
          try { selected = engineFor(ctx.worktree, session); } catch (err) { if (err instanceof godot.UserError) throw error(400, err.message); throw err; }
        }
        if (selected === 'godot' && (unity.samePath(folder, ctx.copy.windows) || unity.normalizePath(folder).startsWith(unity.normalizePath(ctx.copy.windows) + '\\'))) {
          const project = godot.findProject(ctx.worktree);
          const wanted = project && path.win32.join(ctx.copy.windows, ...path.relative(ctx.worktree, project).split(path.sep).filter(Boolean));
          if (wanted && !unity.samePath(folder, wanted)) throw error(400, `This copy's game is at ${wanted}; Godot cannot be started on ${folder}.`);
          if (wanted && op === 'run') throw error(400, 'Use win editor for an interactive Godot editor.');
          if (wanted) return await this.editor(session, ctx, {});
        }
      }
      if (['sync', 'run', 'start'].includes(op)) {
        const prepared = await this.withCopyLock(ctx.key, async () => {
          if (this.retiring.has(ctx.key)) throw error(409, 'This Windows copy is being retired; retry after cleanup.');
          await this.create(ctx, session);
          const sync = await this.syncLocked(ctx);
          this.check(session);
          if (op === 'sync') return { result: sync };
          const launch = { ...args, cwd: ctx.copy.windows, copyKey: ctx.key };
          if (op === 'start') return { result: { ...await this.apps.start(session, launch), sync } };
          let started;
          const ready = new Promise(resolve => { started = resolve; });
          const job = this.apps.run(session, { ...launch, onStarted: started });
          await Promise.race([ready, job]);
          return { job };
        });
        if (!prepared.job) return prepared.result;
        const result = await prepared.job;
        this.markKey(ctx.key);
        return { ...result, sync: await this.withCopyLock(ctx.key, () => this.syncLocked(ctx)) };
      }
      let editorState;
      if (['status', 'windows', 'shot', 'stop'].includes(op) && (this.gateList(ctx, true).includes('godot') || (this.apps.apps || []).some(a => a.running && a.kind === 'editor' && a.copyKey === ctx.key) || fs.existsSync(path.join(ctx.worktree, 'ProjectSettings', 'ProjectVersion.txt')))) editorState = await this.editor(session, ctx, { status: true });
      if (op === 'status') return await this.withCopyLock(ctx.key, async () => {
        const { exited, ...result } = await this.apps.status(session, args.id, ctx.key);
        if (exited.length && this.exists(ctx)) {
          this.markKey(ctx.key);
          result.sync = await this.syncLocked(ctx);
        }
        return result;
      });
      if (op === 'stop') return await this.withCopyLock(ctx.key, async () => {
        if (sandboxed(session) && args.id && this.apps.apps?.some(a => a.id === args.id && a.running && a.kind === 'editor' && a.copyKey === ctx.key)) throw error(403, SANDBOX);
        const { wasRunning, copyKeys, ...result } = await this.apps.stop(session, args.id, ctx.key, { controlEditor: !sandboxed(session), editorState });
        if (wasRunning) for (const key of copyKeys) this.markKey(key);
        if (this.exists(ctx)) result.sync = await this.syncLocked(ctx);
        return result;
      });
      if (op === 'windows') return await this.withCopyLock(ctx.key, () => this.apps.windows(session, ctx.key, editorState));
      if (op === 'shot') return await this.withCopyLock(ctx.key, () => this.apps.shot(session, args.handle, ctx.key, editorState));
      throw error(400, 'unknown operation');
    } catch (err) {
      if (!err.status) err.status = 422;
      throw err;
    }
  }
}

module.exports = { WinBridge };
