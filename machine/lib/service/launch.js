'use strict';
const { adapters, defaultAccount } = require('./adapters');
const { die, listWords, shellQuote, json } = require('./values');
const connectors = require('../../../connectors');
const crypto = require('node:crypto');
const planning = require('../planning');
const path = require('node:path');
const { ROOT, COMPARISON_TMUX_INSTANCE, COMPARISON_SCOPE_ENTERED } = require('./constants');
const { gatePath: verifierGatePath } = require('../verifier-launch-gate');
const { commandAsync } = require('./run-command');
const fsp = require('node:fs/promises');
const toolPreparation = require('../tool-preparation');
const { atomicWrite, mkdir } = require('./files');

class LaunchMethods {
  commandFor(input, session, worktree, promptPath, rolePrompt, mcp, context = {}) {
    const adapter = adapters[input.cli];
    if (!adapter) die(`cli must be ${listWords(connectors.list().map(m => m.cli))}`);
    const { launchExtras, ...rest } = context;
    return adapter.command(input, session, worktree, { ...launchExtras, ...rest });
  }
  launchEnv(session, adapter, codexHome, sessionTmpDir, generation) {
    const manifest = adapter.onTurnEnded ? connectors.manifest(session.cli) : null;
    const originAccount = adapter.onTurnEnded && (session.account || (manifest && defaultAccount(session.cli)));
    const env = [['PATH', process.env.PATH || ''], ['WHEELCHAIR_LANE', '1'], ...(adapter.sessionNameEnv ? [['WHEELCHAIR_SESSION_NAME', session.name]] : []), ...(session.primary_worktree ? [['WHEELCHAIR_PRIMARY_WORKTREE', session.primary_worktree]] : []), ...(session.repos ? [['WHEELCHAIR_REPOS', Object.keys(session.repos).join(',')]] : []), ['WHEELCHAIR_STATE_DIR', this.stateDir], ['WHEELCHAIR_MACHINE_ORIGIN', `http://${this.config.host}:${this.config.port}`], ...(originAccount ? [['WHEELCHAIR_ACCOUNT', originAccount], ['WHEELCHAIR_PANE_GENERATION', String(generation || session.pane_generation || 1)]] : []), ...Object.entries(codexHome ? { ...adapter.loginEnv(session.account_dir), CODEX_HOME: codexHome } : adapter.loginEnv(session.account_dir))];
    if (sessionTmpDir) {
      env.push(['TMPDIR', sessionTmpDir], ...Object.entries(adapter.tmpEnv?.(sessionTmpDir) || {}));
    }
    return env;
  }
  async startIn(input, name, adapter, account, dir, options, createdWorktree, created, promptPath, rolePrompt, restartAttempt = null, prepared = null, stoppedGroupLead = false, predecessor = null, choice = 'auto') {
    const worktree = created.worktree;
    const guard = restartAttempt || input.dispatch_attempt_id || input.attempt_id || null;
    const captureGrant = prepared ? (prepared.comparison_capture_grant ? { grant: prepared.comparison_capture_grant, sources: prepared.comparison_capture_sources } : null) : this.validateCaptureGrant(input, worktree);
    const session = { name, role: input.role, cli: input.cli, account: account.id, account_dir: dir, permission_mode: options.permission_mode, codex_mode: options.codex_mode, model: input.model || null, effort: options.effort, compaction_limit: options.compaction_limit, thread_id: input.thread_id, token: input.token, pane_generation: 1, pane_started_ms: Date.now(), pane_baseline: { generation: 1, offset: 0 }, session_instance: prepared?.session_instance || crypto.randomUUID(),
      ...(captureGrant ? { comparison_capture_grant: captureGrant.grant, comparison_capture_sources: captureGrant.sources } : {}),
      quota_pool: input.quota_pool || null, sign_in_generation: input.sign_in_generation || null,
      ...(input.dispatch_attempt_id ? { dispatch_attempt_id: input.dispatch_attempt_id } : {}),
      worktree, created_worktree: createdWorktree, attempt_id: input.attempt_id || null, started_by: input.started_by || null,
      ...(input.started_by && this.sessions[input.started_by]?.thread_id === input.thread_id && this.sessions[input.started_by]?.session_instance ? { started_by_instance: this.sessions[input.started_by].session_instance } : {}),
      ...(input.comparison_build ? { comparison_build: structuredClone(input.comparison_build), ...(input.comparison_report !== undefined ? { comparison_report: structuredClone(input.comparison_report) } : {}), comparison_launch: 'prepared', comparison_instance: prepared?.comparison_instance || crypto.randomUUID() } : {}),
      ...(input.recovery_replaces ? { recovery_replaces: structuredClone(input.recovery_replaces),
        ...(prepared?.verifier_replacement ? { verifier_replacement: structuredClone(prepared.verifier_replacement) } : {}) } : {}),
      ...(restartAttempt ? { restart_attempt: restartAttempt } : {}),
      ...(input.idle_start === true ? { idle_start: true } : {}),
      ...(planning.isPlanning(input) ? { purpose: input.purpose, input_commit: input.input_commit, input_members: input.input_members || {} } : {}),
      branch: input.assistant === true || input.project_lead === true || input.project_lead_helper === true || planning.isPlanning(input) ? null : created.branch || input.branch || null, default_branch: input.assistant === true || input.project_lead === true || input.project_lead_helper === true ? null : created.defaultBranch || input.default_branch || input.defaultBranch || null,
      ...(created.repository_default ? { repository_default: created.repository_default } : {}),
      ...(created.repos ? { repos: created.repos, primary_worktree: created.primary_worktree, multi_repo: input.multi_repo } : {}),
      ...(input.assistant === true ? { assistant: true } : {}),
      ...(input.project_lead === true ? { project_lead: true, project_dir: input.project_dir, ...(input.multi_repo ? { multi_repo: input.multi_repo } : {}) } : {}),
      ...(input.project_lead_helper === true ? { project_lead_helper: true, project_machine: input.project_machine, ...(input.project_dir ? { project_dir: input.project_dir } : {}), ...(input.multi_repo ? { multi_repo: input.multi_repo } : {}) } : {}),
      cli_session_id: input.cli_session_id || crypto.randomUUID(), status: 'starting', created_at: new Date().toISOString() };
    if (adapter.recordLaunch) adapter.recordLaunch(session, await this.versionGate(input.cli));
    let windowsTools;
    this.startingToolPins ||= new Set();
    this.startingToolPins.add(session);
    try {
    const guarded = Boolean(session.comparison_launch);
    const recovery = session.recovery_replaces ? this.verifierLaunchIdentity(session) : null;
    // systemd-run scope prevents service restarts killing tmux; installer sets KillMode=process too.
    // Both asynchronous, like the git above: a slow systemd-run must not hold up the service.
    const checkCancelledOrRetired = (kill = false) => {
      if (this.archiveFenced(input.thread_id)) {
        if (kill && (!recovery || this.comparisonPaneMatches(session))) this.tmux(['kill-session', '-t', `=${name}`]);
        throw Object.assign(new Error('thread is archiving'), { status: 409 });
      }
      if (this.isRetiredStart(name, input.thread_id, guard) || this.successionAttempts?.get(`${input.thread_id}\0${restartAttempt}`)?.aborted) {
        if (kill && (!recovery || this.comparisonPaneMatches(session))) this.tmux(['kill-session', '-t', `=${name}`]);
        throw Object.assign(new Error('replacement start was retired'), { status: 409 });
      }
      if (this.cancelledStarts.has(name) || session.comparison_launch === 'cancelled'
        || (guarded && (this.closingThreads?.has(input.thread_id) || this.archivingThreads?.has(input.thread_id) || this.archivedThreads?.has(input.thread_id)))) {
        if (guarded ? this.comparisonPaneMatches(session) : kill) this.tmux(['kill-session', '-t', `=${name}`]);
        die('session start was cancelled');
      }
    };
    await this.admitSplit(input, dir, input.cli);
    checkCancelledOrRetired();
    const selection = require('../native/selection');
    if (predecessor) {
      session.replaced_checkout_from = predecessor;
      if (!this.replacementWorker(session))
        throw Object.assign(new Error('replacement worker checkout unavailable or changed'), { status: 409 });
      session.replaced_checkout = true;
    }
    const profile = choice !== 'terminal' && !prepared && selection.select(this, { ...input, permission_mode: options.permission_mode, codex_mode: options.codex_mode }, adapter, session, {
      guarded, recovery, planning: planning.isPlanning(input), restartAttempt,
      stoppedRestart: input.multi_repo ? stoppedGroupLead : await selection.stoppedLeadRestart(this, input, session),
    });
    if ((input.required_native_protocol !== undefined && input.required_native_protocol !== 1)
        || (!profile && (input.required_native_protocol === 1 || choice === 'native'))) {
      throw Object.assign(new Error('required native launch unavailable'), { status: 409 });
    }
    if (profile) {
      return await require('../native/lead').start(this, session, input, adapter, promptPath, rolePrompt, profile);
    }
    this.requireStoppedNativeLeads(input, name);
    session.transport = 'terminal';
    delete session.replaced_checkout;
    delete session.replaced_checkout_from;
    if (guarded) { this.sessions[name] = session; await this.persistSessions(); }
    if (recovery) await this.verifierReplacement().prepare(recovery);
    const launch = await this.prepareLaunch(input, session, adapter, worktree, promptPath, rolePrompt, false);
    windowsTools = launch.windowsTools;
    const commandText = recovery
      ? [process.execPath, path.join(ROOT, 'machine', 'lib', 'verifier-launch-gate.js'), verifierGatePath(this.stateDir, session)].map(shellQuote).join(' ') + ` && exec ${launch.commandText}`
      : launch.commandText;
    const tmuxArgs = ['new-session', '-d', '-s', name, '-x', '200', '-y', '50', '-c', worktree,
      ...(guarded ? ['-e', `${COMPARISON_TMUX_INSTANCE}=${session.comparison_instance}`] : []), commandText];
    checkCancelledOrRetired();
    if (guarded) {
      const live = this.liveTmux();
      if (!live || live.has(name)) throw Object.assign(new Error('comparison launch target is occupied or unknown'), { status: 409 });
      // A restart may reuse a prepared record. Once dispatch is recorded, absence alone is
      // ambiguous because the launch command can outlive the machine service.
      if (recovery) await this.verifierReplacement().enter(recovery);
      session.comparison_launch = 'starting';
      await this.persistSessions();
    }
    checkCancelledOrRetired();
    this.requireStoppedNativeLeads(input, name);
    const scopeCommand = guarded
      // The wrapper can itself fail before running tmux. An acknowledgement on its stdout
      // distinguishes that case from a tmux failure or an interrupted wrapper.
      ? ['/bin/sh', '-c', 'printf "%s\\n" "$1" && shift && exec tmux "$@"', 'wheelchair-scope', COMPARISON_SCOPE_ENTERED, ...tmuxArgs]
      : ['tmux', ...tmuxArgs];
    let scoped = process.platform === 'darwin' ? { ok: false } : await commandAsync('systemd-run', ['--user', '--scope', `--description=wheelchair ${name}`, ...scopeCommand]);
    checkCancelledOrRetired(scoped.ok);
    if (guarded && process.platform !== 'darwin' && !scoped.ok) {
      if (this.comparisonPaneMatches(session)) scoped = { ok: true };
      else {
        const live = this.liveTmux();
        if (scoped.status === null || scoped.stdout.split('\n').includes(COMPARISON_SCOPE_ENTERED) || !live || live.has(name)) {
          throw Object.assign(new Error('comparison launch outcome is uncertain'), { status: 409 });
        }
      }
    }
    const result = scoped.ok ? scoped : await commandAsync('tmux', tmuxArgs);
    checkCancelledOrRetired(result.ok);
    if (!result.ok && !(guarded && this.comparisonPaneMatches(session))) {
      if (guarded) throw Object.assign(new Error('comparison launch outcome is uncertain'), { status: 409 });
      die(result.stderr.trim() || 'tmux session failed to start');
    }
    if (recovery && this.comparisonLaunchState(session) !== 'started') throw Object.assign(new Error('verifier admission receipt pending'), { status: 503 });
    if (input.project_lead === true) {
      session.project_lead_consultation = true;
      if (input.prompt_role === 'project-lead') session.follow_update_protocol = 2;
    }
    const priorSession = this.sessions[name];
    if (priorSession && priorSession.session_instance !== session.session_instance && priorSession.follow_updates) {
      await this.retainLegacySubmitsOnStop(priorSession);
    }
    this.sessions[name] = session;
    if (guarded) this.confirmComparisonLaunch(session);
    else if (created.repos && input.role === 'worker' && input.worktree) this.transferWorkerWorktree(session);
    } catch (error) {
      if (this.cancelledStarts.has(name) && this.sessions[name] === session && session.comparison_launch) {
        if (session.transport === 'native') {
          await require('../native/build').cancelStart(this, session);
        } else if (this.liveTmux()?.has(name) === false) {
          session.comparison_launch = 'cancelled';
          session.status = 'stopped';
          session.stopped_at = new Date().toISOString();
          await this.persistSessions();
        }
      }
      if (session.native_initial_pending && this.sessions[name] === session && session.status === 'ready'
          && (!error.status || error.status >= 500)) {
        throw Object.assign(new Error('native role input unconfirmed'), { status: 503, code: 'native_role_pending' });
      }
      if (session.comparison_launch !== 'starting') {
        try { await this.win?.removeReady(name); } catch (cleanupError) { this.log(cleanupError); }
        await this.removeMcpConfig(name);
      }
      throw error;
    } finally { this.startingToolPins.delete(session); }
    if (windowsTools) this.win?.afterLaunch(session);
    await this.persistSessions();
    try {
      await fsp.appendFile(path.join(this.stateDir, 'session-ledger.jsonl'), `${json({ at: new Date().toISOString(), name, role: input.role, provider: connectors.manifest(input.cli).provider, model: input.model || null, account_dir: dir, cli_session_id: session.cli_session_id, thread_id: input.thread_id })}\n`);
    } catch (error) { console.error('session ledger append failed:', error.message); }
    // Succession requires its attempt-specific readiness before activation.
    await this.checkReady(session, { deferReady: !session.restart_attempt && !session.idle_start });
    const fencedAtPublish = this.archiveFenced(input.thread_id);
    if (fencedAtPublish || this.isRetiredStart(name, input.thread_id, guard)) {
      this.tmux(['kill-session', '-t', `=${name}`]);
      if (!this.liveTmux()?.has(name)) {
        this.clearSubmitState(name);
        this.abortToolRuns(name);
        await this.removeMcpConfig(name);
        session.status = 'stopped';
        session.stopped_at = new Date().toISOString();
        session.retired = true;
        await this.persistSessions();
        if (planning.isPlanning(session)) await this.removePlanningCheckout(name);
      }
      throw Object.assign(new Error(fencedAtPublish ? 'thread is archiving' : 'replacement start was retired'), { status: 409 });
    }
    return session;
  }
  manifestFor(cli) {
    return connectors.manifest(cli);
  }
  async prepareLaunch(input, session, adapter, worktree, promptPath, rolePrompt, resume) {
    const launchExtras = await adapters[input.cli].launchContext?.(this, input, session) || {};
    const prepared = await toolPreparation.prepare(this, { input, session, adapter, worktree, promptPath, rolePrompt, resume, launchExtras });
    ({ worktree } = prepared);
    const { name } = session;
    const { mcp, read, codexHome, context } = prepared;
    const built = this.commandFor(input, session, worktree, promptPath, rolePrompt, mcp, context);
    const { loaded, windowsTools } = toolPreparation.record(this, prepared, built);
    adapters[input.cli].disableProjectServers?.(built, read.dropped);
    if (built.settingsPath) await atomicWrite(built.settingsPath, `${json(built.settings)}\n`);
    if (built.mcpConfig) {
      const file = built.mcpConfig.path;
      await mkdir(path.dirname(file));
      const temp = `${file}.${crypto.randomUUID()}.tmp`;
      try { await fsp.writeFile(temp, JSON.stringify(built.mcpConfig.data), { mode: 0o600 }); await fsp.rename(temp, file); }
      finally { await fsp.rm(temp, { force: true }); }
    }
    if (built.toolFiles) {
      const root = path.join(this.stateDir, 'agy-tools');
      for (const file of built.toolFiles.files) {
        const relative = path.relative(root, path.dirname(file.path));
        let dir = root;
        for (const part of ['', ...relative.split(path.sep)]) {
          if (part) dir = path.join(dir, part);
          await fsp.mkdir(dir, { recursive: true, mode: 0o700 });
          await fsp.chmod(dir, 0o700);
        }
        const temp = `${file.path}.${crypto.randomUUID()}.tmp`;
        await fsp.writeFile(temp, file.text, { mode: 0o600 });
        await fsp.chmod(temp, 0o600);
        await fsp.rename(temp, file.path);
      }
      const now = new Date();
      await fsp.utimes(built.toolFiles.dir, now, now);
    }
    let wrapper = [];
    const keyEnv = await toolPreparation.keyEnv(this, prepared);
    try {
      if (Object.keys(keyEnv).length) {
        const envDir = path.join(this.stateDir, 'session-env');
        await mkdir(envDir);
        const file = path.join(envDir, `${name}.json`);
        await fsp.writeFile(file, JSON.stringify(keyEnv), { mode: 0o600 });
        await fsp.chmod(file, 0o600);
        wrapper = [process.execPath, path.join(ROOT, 'machine', 'lib', 'env-launch.js'), file];
      }
    } catch { console.error("the key store on this machine can't be read"); }
    const sessionTmpDir = this.tmpCleanup.ensureSessionDir(session.name);
    const env = this.launchEnv(session, adapter, codexHome, sessionTmpDir, input.pane_generation);
    const ready = await toolPreparation.ready(this, prepared, loaded, { baseEnv: Object.fromEntries(env) });
    env.push(...Object.entries(ready.env));
    if (!resume && ready.lines.length) await atomicWrite(promptPath, rolePrompt + "\n\n" + ready.lines.join("\n"));
    env.splice(adapter.sessionNameEnv ? 3 : 2, 0, ['WHEELCHAIR_SESSION_TOKEN', session.token]);
    const commandText = ['env', ...env.map(([key, value]) => `${key}=${value}`), ...Object.entries(built.env || {}).map(([key, value]) => `${key}=${value}`), ...wrapper, ...built.argv].map(shellQuote).join(' ');
    const redactions = new Set(built.redactions || []);
    session.command = built.argv.map((arg, index) => redactions.has(index) ? `${arg.slice(0, arg.indexOf('=') + 1)}<redacted>` : arg);
    session.pending_initial = resume || input.idle_start === true ? '' : adapter.firstMessage(input, promptPath, name);
    if (built.hook_transport) session.hook_transport = built.hook_transport;
    else delete session.hook_transport;
    if (!resume && session.hook_transport === 'structured-stop') {
      const prefix = `[wc:role] Role: ${input.role}\nRead ${promptPath} before responding:`;
      if (adapter.firstMessage(input, promptPath, name).startsWith(prefix)) session.startup_role_marker = prefix;
    }
    return { commandText, windowsTools };
  }
}
module.exports = { LaunchMethods };
