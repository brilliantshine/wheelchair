'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { command } = require('./run-command');
const { mkdir, readJson, atomicWrite } = require('./files');
const fsp = require('node:fs/promises');
const { json } = require('./values');
const crypto = require('node:crypto');
const connectors = require('../../../connectors');
const leadInput = require('../lead-input');
const { adapters, defaultAccount } = require('./adapters');
const planning = require('../planning');
const { isSessionEnrolled } = require('../lead-terminal');
const { nowIso } = require('../hook-timing');

function maybeTailscaleIp() {
  let program = 'tailscale';
  if (process.platform === 'darwin') {
    const found = (process.env.PATH || '').split(path.delimiter).some(dir => { try { fs.accessSync(path.join(dir || '.', program), fs.constants.X_OK); return true; } catch { return false; } });
    if (!found) program = '/Applications/Tailscale.app/Contents/MacOS/Tailscale';
  }
  const result = command(program, ['ip', '-4']);
  return result.ok ? result.stdout.trim().split(/\s+/)[0] : '127.0.0.1';
}
class StartupMethods {
  async init() {
    this.startingUp = true;
    await mkdir(this.stateDir);
    const toolsDir = path.join(this.stateDir, 'project-tools');
    try { for (const name of await fsp.readdir(toolsDir)) if (name.endsWith('.tmp')) await fsp.unlink(path.join(toolsDir, name)).catch(error => this.log(error)); } catch (error) { if (error.code !== 'ENOENT') this.log(error); }
    this.config = await readJson(this.configPath, {});
    if (Object.hasOwn(this.config, 'native_runtime')) this.log('Ignoring legacy native_runtime configuration');
    this.options = require('../native/selection').configured(this.config.native_runtime, this.options);
    this.config.host = this.options.host || this.config.host || maybeTailscaleIp();
    // Port 0 (any free port, used by tests) is a real choice, not a fallback to 7374.
    const given = value => value !== undefined && value !== null && value !== '';
    this.config.port = Number([this.options.port, this.config.port].find(given) ?? 7374);
    if (this.options.hubUrl) this.config.hub_url = this.options.hubUrl;
    if (this.options.secretFile) this.config.secret_file = this.options.secretFile;
    await atomicWrite(this.configPath, `${json(this.config)}\n`);
    await this.asideTurns.load();
    await this.sudo.load();
    await this.commands.load();
    this.sessions = await readJson(this.sessionsPath, {});
    let backfilledInstances = false;
    for (const s of Object.values(this.sessions)) {
      if (s && !s.session_instance) { s.session_instance = crypto.randomUUID(); backfilledInstances = true; }
    }
    // Bind pre-upgrade children only when the saved lifetimes prove they belong to
    // this exact starter instance. Ambiguous names do not confer authority.
    for (const child of Object.values(this.sessions)) {
      if (!child || child.started_by_instance || !child.started_by || !['worker', 'verifier'].includes(child.role)) continue;
      const parent = this.sessions[child.started_by];
      const born = Date.parse(child.created_at), start = Date.parse(parent?.created_at), end = parent?.stopped_at ? Date.parse(parent.stopped_at) : Infinity;
      if (parent && parent.thread_id === child.thread_id && parent.session_instance && Number.isFinite(born)
        && Number.isFinite(start) && born >= start && born <= end) {
        child.started_by_instance = parent.session_instance;
        backfilledInstances = true;
      }
    }
    if (backfilledInstances) await this.persistSessions();
    const succession = await readJson(this.successionPath, []);
    this.successionAttempts = new Map((Array.isArray(succession) ? succession : []).filter(r => r && r.thread_id && r.attempt_id).map(r => [`${r.thread_id}\0${r.attempt_id}`, r]));
    const markers = await readJson(this.archiveMarkersPath, { archiving: [], archived: [] });
    const retired = await readJson(this.retiredRestartsPath, []);
    const retiredEntries = (Array.isArray(retired) ? retired : [])
      .filter(r => r && typeof r.name === 'string' && typeof r.thread_id === 'string' && typeof r.restart_attempt === 'string')
      .map(r => [this.retireKey(r.name, r.thread_id, r.restart_attempt), r]);
    this.retiredRestarts = new Map(retiredEntries);
    this.durableRetiredRestarts = new Set(retiredEntries.map(([key]) => key));
    this.archivingThreads = new Set(markers.archiving || []);
    this.archivedThreads = new Set(markers.archived || []);
    await this.writers.load();
    this.nativeOwners.load();
    await this.archiveConfirmed.load();
    for (const m of connectors.list().filter(m => m.capabilities.versionCheck)) this.checkVersion(m.cli);
    await mkdir(path.join(this.stateDir, 'spool', 'events'));
    for (const file of await fsp.readdir(path.join(this.stateDir, 'message-start')).catch(() => [])) {
      if (!file.endsWith('.json')) continue;
      const record = await readJson(path.join(this.stateDir, 'message-start', file), null);
      if (record?.instance && record?.name) {
        this.indexMessageStart(record.name, record.instance);
        await this.withSessionLock(record.name, () => this.withHookLock(record.name, () => this.messageStartController().recover(record.instance)));
      }
    }
    await this.recoverFromTmux();
    await this.sweepPlanningCheckouts();
    await this.recoverProtectedSwitches();
    this.sweepTmp();
    this.tmpCleanupTimer = setInterval(() => this.sweepTmp(), this.tmpSweepMs);
    this.tmpCleanupTimer.unref();
    await this.screens.startup();
    await this.win.startup();
    this.winTimer = this.periodic(() => this.win.sweep(), Number(process.env.WHEELCHAIR_WIN_SWEEP_MS || 60000));
    this.winTimer.unref();
    this.screenTimer = this.periodic(() => this.screens.sweep(), Number(process.env.WHEELCHAIR_SCREEN_SWEEP_MS || 60000));
    this.screenTimer.unref();
    await mkdir(path.join(this.stateDir, 'spool', 'cards'));
    await mkdir(path.join(this.stateDir, 'spool', 'events'));
    this.recoveringCompactions = true;
    await this.prepareOfflineHooks();
    for (const s of Object.values(this.sessions)) {
      if (s?.lead_input && Object.keys(s.lead_input.pending_candidates || {}).length > 0) {
        await leadInput.refreshPendingInitializeReceipt(this, s.name, { adapters, defaultAccount }).catch(error => this.log(error));
        await this.withSessionLock(s.name, () => this.withHookLock(s.name, () => leadInput.revisitPendingCandidates(this, s))).catch(error => this.log(error));
      }
    }
    this.recoveringCompactions = false;
    await this.reconcileLostLeadPanes();
    for (const session of Object.values(this.sessions)) {
      if (session?.lead_input?.enrolled && session.status === 'stopped') {
        await leadInput.recoverArchivedResult(this, session, adapters[session.cli]).catch(error => this.log(error));
      }
    }
    await this.leadTerminal.reconcileStartup();
    await this.recoverCompactions();
    this.pollTimer = setInterval(() => this.pollReadiness().catch(error => this.log(error)), 2000);
    this.pollTimer.unref();
    this.stepsTimer = this.periodic(async () => {
      const live = this.liveTmux();
      if (live) {
        await Promise.all([this.pollSteps(live), this.pollInternalAgents(live), this.reconcileLostWorkers(live)]
          .map(task => task.catch(error => this.log(error))));
      }
    }, 2000);
    this.stepsTimer.unref();
    this.nativeTimer = this.periodic(async () => {
      const pilot = require('../native/lead');
      for (const owner of this.nativeOwners.owners.values()) {
        if (owner.drained || owner.pumping || owner.retryAt > Date.now()
            || !this.nativeOwners.matches(owner, this.sessions[owner.launch.name])) continue;
        owner.pumping = pilot.pump(this, owner).then(() => {
          owner.failures = Date.now() - owner.seen < 3000 ? 0 : (owner.failures || 0) + 1;
        }).catch(error => {
          owner.failures = (owner.failures || 0) + 1;
          this.log(error);
        }).finally(() => {
          owner.retryAt = owner.failures ? Date.now() + Math.min(30000, 500 * 2 ** owner.failures) : 0;
          owner.pumping = null;
        });
      }
    }, 500);
    this.nativeTimer.unref();
    this.kimiTimer = this.periodic(() => this.pollTurns(), 1000);
    this.kimiTimer.unref();
    // Trust is the one startup screen where waiting two seconds makes a newly-created
    // worktree feel stalled. Stuck sessions and open prompts remain on pollTimer.
    this.trustTimer = this.periodic(() => this.pollTrust(), 500);
    this.trustTimer.unref();
    this.agyToolsTimer = setInterval(() => this.sweepAgyTools(), 60000);
    this.agyToolsTimer.unref();
    this.copyHashesTimer = setInterval(() => this.sweepCopyHashes(), 60000);
    this.copyHashesTimer.unref();
  }
  // Spec "Machine service on the hub": a live wc-* tmux session missing from sessions.json (a lost or
  // stale file) is adopted again, so it can still be read, typed into and stopped.  It has no token.
  async recoverFromTmux() {
    let changed = false;
    const live = this.liveTmux();
    for (const session of Object.values(this.sessions)) {
      if (session.comparison_launch === 'starting' && this.comparisonLaunchState(session, live) === 'started') {
        this.confirmComparisonLaunch(session);
        changed = true;
      }
    }
    for (const name of live || []) {
      if (!name.startsWith('wc-') || name.startsWith('wc-login-') || this.sessions[name] || this.nativeOwners?.reserved(name)) continue;
      const parsed = /^wc-(.+?)-(sub-lead|lead|worker|reviewer|verifier|[a-z]+)(?:-\d+)?$/.exec(name);
      if (!parsed) continue;
      // An unrecorded drafting pane has no token and cannot report: end it so its start can be repeated.
      if (this.stateDir && planning.hasRecord(this.stateDir, name)) { this.tmux(['kill-session', '-t', `=${name}`]); continue; }
      const pane = this.tmux(['capture-pane', '-p', '-t', name]);
      const where = this.tmux(['display-message', '-p', '-t', name, '#{pane_current_path}']);
      const recovered = connectors.list().filter(m => m.capabilities.recover).sort((a, b) => a.recoverRank - b.recoverRank).find(m => pane.ok && adapters[m.cli].recognizePane(pane.stdout)) || connectors.list().find(m => m.recoverFallback);
      this.sessions[name] = { name, thread_id: parsed[1], role: parsed[2], status: 'ready', recovered: true,
        cli: recovered.cli, pane_generation: 1, session_instance: crypto.randomUUID(),
        worktree: where.ok ? where.stdout.trim() : '', created_worktree: false, token: '', created_at: new Date().toISOString() };
      if (recovered.capabilities.restartLoss) this.sessions[name].end_reason = adapters[recovered.cli].restartLossReason();
      changed = true;
    }
    if (changed) await this.persistSessions();
    for (const session of Object.values(this.sessions)) if (connectors.manifest(session.cli)?.stopWhenEnded && session.end_reason && session.status !== 'stopped') await this.stopFatal(session);
  }
  async reconcileLostWorkers(live) {
    if (!live) return;
    // Comparison recovery owns its original report through the last Stop.
    // Pane disappearance alone must not retire that delivery.
    const eligible = s => s.transport !== 'native' && !s.comparison_build && !s.comparison_report
      && !s.comparison_launch && s.role && s.role !== 'lead' && !s.name.startsWith('wc-login-')
      && s.status === 'ready' && !s.end_reason && !s.active_switch && !isSessionEnrolled(s)
      && !this.startingNames?.has(s.name) && !this.submitting?.has(s.name);
    for (const s of Object.values(this.sessions)) {
      // A busy session gets another chance on the next scan. Do not queue
      // cleanup behind an in-flight submission or hook on an unrelated pass.
      if (!eligible(s) || live.has(s.name) || this.submitQueues?.has(s.name) || this.hookLocks?.has(s.name)) continue;
      const generation = s.pane_generation;
      await this.withSessionLock(s.name, () => this.withHookLock(s.name, async () => {
        if (this.sessions[s.name] !== s || s.pane_generation !== generation || !eligible(s)) return;
        const fresh = this.liveTmux();
        if (!fresh || fresh.has(s.name)) return;
        if (this.hasMessageStart(s)) await this.messageStartController().stop(s.session_instance);
        await this.finalizeConfirmedStop(s, { lockHeld: true });
      })).catch(error => this.log(error));
    }
  }
  async reconcileLostLeadPanes() {
    const candidates = Object.values(this.sessions).filter(s => s && s.transport !== 'native' && s.role === 'lead' && !s.active_switch && (s.lead_input?.enrolled || leadInput.hasUnsettledLeadInput(s)));
    if (!candidates.length) return;
    const live = this.liveTmux();
    if (!live) return;
    for (const candidate of candidates) {
      if (live.has(candidate.name)) continue;
      if (candidate.status === 'stopped' && !leadInput.hasUnsettledLeadInput(candidate)) continue;
      if (candidate.status !== 'ready' && candidate.status !== 'stopped') continue;
      await this.withSessionLock(candidate.name, async () => {
        const cur = this.sessions[candidate.name];
        if (!cur || cur.active_switch) return;
        const freshLive = this.liveTmux();
        if (!freshLive || freshLive.has(cur.name) || (cur.status !== 'ready' && cur.status !== 'stopped')) return;
        const adapter = adapters[cur.cli];
        if (typeof adapter?.reconcileSessionOnStop !== 'function' && typeof adapter?.turnPoller === 'function') {
          await adapter.turnPoller.call(this, cur.cli, { sessionName: cur.name }).catch(error => this.log(error));
        }
        await this.withHookLock(candidate.name, async () => {
          const current = this.sessions[candidate.name];
          if (!current || current.active_switch) return;
          await this.prepareOfflineHooksForSession(current.name);
          if (typeof adapter?.reconcileSessionOnStop === 'function') {
            await adapter.reconcileSessionOnStop.call(this, current, { lockHeld: true });
          }
          await leadInput.revisitPendingCandidates(this, current);
          if (current.status === 'ready') {
            await this.finalizeConfirmedStop(current, { lockHeld: true });
          } else {
            const changed = await leadInput.finalizeOnStop(this, current, { adapter, stopConfirmed: true });
            if (changed) await this.persistSessions();
          }
        });
      }).catch(error => this.log(error));
    }
  }
  async prepareOfflineHooksForSession(targetName) {
    const dir = path.join(this.stateDir, 'spool', 'events');
    for (const file of (await fsp.readdir(dir).catch(() => [])).filter(f => f.endsWith('.json')).sort()) {
      const receivedAt = nowIso();
      const payload = await readJson(path.join(dir, file), null);
      if (!payload || payload.prepared === true || payload.session !== targetName) continue;
      const deliveryId = payload.delivery_id || this.deliveryId(file);
      const spooledMatch = /^(\d{13,15})-/.exec(file);
      const spooledAt = spooledMatch ? Number(spooledMatch[1]) : null;
      try {
        const result = await this.hook(payload.session, payload, { spooled: true, receivedAt, receiptSource: 'raw-spool', deliveryId, spooledAt, rawFile: file, lockHeld: true });
        if (result.deferred) continue;
        if (result.consumed) await fsp.rm(path.join(dir, file), { force: true });
        else if (result.ignored) await this.rejectSpool('events', file, 'event ignored by the live hook handler');
        else await atomicWrite(path.join(dir, file), `${json({ ...result.event, delivery_id: result.event.delivery_id || deliveryId })}\n`);
      } catch (error) {
        if (!error.retryVerifierReport) await this.rejectSpool('events', file, error.message || String(error));
      }
    }
  }
  async prepareOfflineHooks() {
    const dir = path.join(this.stateDir, 'spool', 'events');
    for (const file of (await fsp.readdir(dir)).filter(f => f.endsWith('.json')).sort()) {
      const receivedAt = nowIso();
      const payload = await readJson(path.join(dir, file), null);
      if (!payload || payload.prepared === true) continue;
      const deliveryId = payload.delivery_id || this.deliveryId(file);
      const spooledMatch = /^(\d{13,15})-/.exec(file);
      const spooledAt = spooledMatch ? Number(spooledMatch[1]) : null;
      try {
        const result = await this.hook(payload.session, payload, { spooled: true, receivedAt, receiptSource: 'raw-spool', deliveryId, spooledAt, rawFile: file });
        if (result.deferred) continue;
        if (result.consumed) await fsp.rm(path.join(dir, file), { force: true });
        else if (result.ignored) await this.rejectSpool('events', file, 'event ignored by the live hook handler');
        else await atomicWrite(path.join(dir, file), `${json({ ...result.event, delivery_id: result.event.delivery_id || deliveryId })}\n`);
      } catch (error) {
        if (!error.retryVerifierReport) await this.rejectSpool('events', file, error.message || String(error));
      }
    }
  }
}
module.exports = { StartupMethods, maybeTailscaleIp };
