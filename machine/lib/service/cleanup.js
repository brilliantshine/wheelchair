'use strict';
const fsp = require('node:fs/promises');
const { command } = require('./run-command');
const fs = require('node:fs');
const path = require('node:path');
const { safeName, die } = require('./values');

class CleanupMethods {
  async sweepTmp() {
    if (this.tmpSweeping) return;
    this.tmpSweeping = true;
    try {
      const live = this.liveTmux();
      const comparisonSources = Object.values(this.sessions).filter(s => s.comparison_build?.mode === 'comparison' && ['worker', 'verifier'].includes(s.role));
      const releasable = new Map();
      let observedExit = false;
      const exited = (s, panes) => s.transport === 'native'
        ? (s.role === 'verifier' ? this.nativeOwners.confirmedVerifierExit(s) : this.nativeOwners.confirmedWorkerExit(s))
        : panes && !panes.has(s.name);
      for (const source of comparisonSources) {
        if (!exited(source, live) || this.startingNames.has(source.name)) continue;
        if (this.archiveFenced(source.thread_id)) continue;
        if (!source.comparison_source_exit_ms && source.role === 'verifier') {
          source.comparison_source_exit_ms = Date.parse(source.stopped_at) || Date.now();
          observedExit = true;
        }
        if (!await this.comparisonSourceHeld(source)) releasable.set(source.name, source.session_instance);
      }
      if (observedExit) await this.persistSessions();
      // Native runners survive service restarts without a tmux pane. Keep
      // scratch files until exit is known, including during socket failures.
      const protectedNames = new Set(this.startingNames.keys());
      for (const [name, owner] of this.nativeOwners.owners) {
        if (!owner.stopped) protectedNames.add(name);
      }
      for (const session of Object.values(this.sessions)) {
        if (session.transport === 'native' && !this.nativeOwners.owners.has(session.name)) protectedNames.add(session.name);
      }
      this.tmpCleanup.sweep({ liveTmux: live, startingNames: protectedNames, holdManaged: (key, directory) => {
        return comparisonSources.some(source => this.tmpCleanup.sessionDirKey(source.name) === key
          && this.tmpCleanup.sessionDir(source.name) === directory && (this.sessions[source.name] !== source || this.comparison.pendingRecovery(source.thread_id) || releasable.get(source.name) !== source.session_instance));
      } });
      for (const source of comparisonSources) {
        if (source.role !== 'verifier' || !source.created_worktree || source.worktree_removed || releasable.get(source.name) !== source.session_instance) continue;
        await this.withThreadLock(source.thread_id, () => this.withSessionLock(source.name, async () => {
          const active = this.liveTmux();
          if (!exited(source, active) || this.startingNames.has(source.name) || this.sessions[source.name] !== source || await this.comparisonSourceHeld(source)) return;
          if (await this.removeVerifierCheckout(source)) { source.worktree_removed = true; await this.persistSessions(); }
        }));
      }
    }
    catch (error) { this.log(error); }
    finally { this.tmpSweeping = false; }
  }
  async comparisonSourceHeld(session) {
    if (!this.comparison?.journal || this.comparison.pendingRecovery(session.thread_id)) return true;
    const scope = { thread_id: session.thread_id, local_run_id: session.comparison_build.run_id, reporter: session.name, attempt: session.attempt_id };
    const disposition = await this.comparison.journal.sourceDisposition(scope);
    if (disposition !== 'unregistered') return disposition === 'held';
    return session.role === 'verifier' && Date.now() < session.comparison_source_exit_ms + 86_400_000;
  }
  async removeVerifierCheckout(session) {
    if (session.transport === 'native' && session.comparison_launch && !this.nativeOwners.confirmedVerifierExit(session)) return false;
    if (!session.created_worktree) return true;
    const members = session.repos ? Object.values(session.repos) : [{ path: session.worktree, worktree: session.worktree }];
    for (const member of members) {
      if (session.comparison_build?.mode === 'comparison') {
        try { await fsp.lstat(member.worktree); } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      }
      const retirement = await this.win.retire(session, { kind: 'verifier', destroy: async () => {
        const removed = command('git', ['-C', member.path, 'worktree', 'remove', '--force', member.worktree]);
        return { gone: removed.ok || !fs.existsSync(member.worktree), reason: removed.stderr.trim() || 'git worktree remove failed', removed };
      } });
      if (retirement.kept || (!retirement.value.gone && session.comparison_build?.mode === 'comparison')) return false;
    }
    if (session.repos) await fsp.rmdir(session.worktree).catch(() => {});
    return true;
  }
  async retryWindowsRetirement(retire) {
    const session = this.sessions[retire.session];
    if (!session || session.status !== 'stopped' || this.archiveFenced(session.thread_id)) return;
    await this.withThreadLock(session.thread_id, () => this.withSessionLock(session.name, async () => {
      if (this.archiveFenced(session.thread_id)) return;
      if (retire.kind === 'planning') await this.removePlanningCheckout(session.name);
      else if (retire.kind === 'verifier' && session.comparison_build?.mode === 'comparison') {
        await this.win.retire(session, { kind: 'verifier', destroy: async () => ({ gone: true }) });
      } else if (retire.kind === 'verifier' && await this.removeVerifierCheckout(session)) {
        session.worktree_removed = true;
        await this.persistSessions();
      }
    }));
  }
  async retireVerifierCheckout(session) {
    // A confirmed Archive records the verifier checkout's custody first and removes it safely.
    if (this.archiveFenced(session.thread_id)) return;
    if (session.comparison_build?.mode === 'comparison') setImmediate(() => this.sweepTmp());
    else await this.removeVerifierCheckout(session);
  }
  sweepAgyTools() {
    if (!this.stateDir) return;
    const specs = [
      { dir: path.join(this.stateDir, 'agy-tools'), name: entry => decodeURIComponent(entry), legacy: true },
      { dir: path.join(this.stateDir, 'settings'), name: entry => entry.endsWith('.mcp.json') ? entry.slice(0, -'.mcp.json'.length) : null },
      { dir: path.join(this.stateDir, 'win-ready'), name: entry => entry },
    ];
    const scans = specs.map(spec => {
      let entries;
      try { entries = fs.readdirSync(spec.dir); } catch (error) { if (error.code !== 'ENOENT') this.log(error); return { ...spec, decoded: [] }; }
      const decoded = entries.map(entry => {
        let name;
        try { name = spec.name(entry); safeName(name, 'session name'); if (!name.startsWith('wc-')) name = null; } catch { name = null; }
        return { entry, name };
      }).filter(item => spec.legacy || item.name);
      return { ...spec, decoded };
    });
    if (!scans.some(scan => scan.decoded.length)) return;
    const starting = new Set(this.startingNames.keys());
    const live = this.liveTmux();
    const heldNative = this.heldNativeNames();
    if (!live || !heldNative) return;
    for (const { dir, decoded } of scans) {
    const groups = new Map();
    for (const item of decoded) {
      if (!item.name) continue;
      const tmuxName = item.name.replace(/[.:]/g, '_');
      if (!groups.has(tmuxName)) groups.set(tmuxName, []);
      groups.get(tmuxName).push(item);
    }
    const protectedEntries = new Set();
    const mtime = item => {
      if (!('mtime' in item)) {
        try { item.mtime = fs.lstatSync(path.join(dir, item.entry)).mtimeMs; }
        catch (error) { this.log(error); item.mtime = null; }
      }
      return item.mtime;
    };
    const byName = (a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : a.entry < b.entry ? -1 : a.entry > b.entry ? 1 : 0;
    // tmux rewrites `.` and `:` to `_`, so several dirs can map to one live name.
    // The machine's record identifies the running session; a refused start has no record.
    for (const [tmuxName, group] of groups) {
      if (!live.has(tmuxName)) continue;
      const recorded = group.filter(item => this.sessions[item.name] && this.sessions[item.name].status !== 'stopped');
      let chosen;
      if (recorded.length) {
        recorded.sort((a, b) => (Date.parse(this.sessions[b.name].created_at) - Date.parse(this.sessions[a.name].created_at)) ||
          Number(b.name === tmuxName) - Number(a.name === tmuxName) || byName(a, b));
        chosen = recorded[0];
      } else {
        chosen = group.find(item => item.name === tmuxName);
        if (!chosen) {
          const readable = group.filter(item => mtime(item) !== null);
          readable.sort((a, b) => mtime(b) - mtime(a) || byName(a, b));
          chosen = readable[0];
        }
      }
      if (chosen) protectedEntries.add(chosen);
    }
    for (const item of decoded) {
      if (protectedEntries.has(item) || (item.name && (starting.has(item.name) || heldNative.has(item.name)))) continue;
      const age = mtime(item);
      if (age === null || Date.now() - age < 60000) continue;
      try { fs.rmSync(path.join(dir, item.entry), { recursive: true, force: true }); }
      catch (error) { this.log(error); }
    }
    }
  }
  async removeMcpConfig(name) {
    if (!this.stateDir) return;
    try { await fsp.rm(path.join(this.stateDir, 'settings', `${name}.mcp.json`), { force: true }); }
    catch (error) { this.log(error); }
  }
  comparisonCleanup() {
    const cleanup = require('../comparison-cleanup').createComparisonCleanup(this, command);
    return { ...cleanup, reconcile: async () => {
      for (const session of Object.values(this.sessions)) {
        if (session.role === 'verifier' && session.created_worktree && !session.worktree_removed && session.comparison_source_exit_ms && !await this.comparisonSourceHeld(session)) return this.sweepTmp();
      }
    } };
  }
  async deferComparisonWorkerCleanup(caller, worker, branch) {
    const journal = this.comparison?.journal;
    if (worker.comparison_build?.mode !== 'comparison') return false;
    if (!journal) throw Object.assign(new Error('comparison cleanup unavailable'), { status: 503 });
    const cleanup = require('../comparison-cleanup');
    const reports = (await journal.status()).reports;
    const report = cleanup.acceptedReport(worker, caller, reports);
    if (!report) {
      for (const candidate of reports.filter(r => r.kind === 'worker' && r.scope?.thread_id === worker.thread_id && r.scope.local_run_id === worker.comparison_build.run_id && r.scope.reporter === worker.name && r.scope.attempt === worker.attempt_id)) {
        if (await journal.holdsAttempt(candidate.scope)) die('comparison cleanup identity unavailable');
      }
      return false;
    }
    if (!await journal.holdsAttempt(report.scope)) return false;
    const targets = cleanup.targetsFor(worker, caller, branch);
    if (!targets.length || worker.status !== 'stopped') die('worker is still running');
    const job = { id: cleanup.jobId(worker), scope: report.scope, targets };
    const adapter = this.comparisonCleanup();
    for (const target of targets) {
      const checked = await adapter.check(job, target);
      if (checked.state !== 'ready') die('worker has no removable worktree');
    }
    await journal.deferCleanup(job);
    return true;
  }
  // Spec "Branches and checkouts": a sub-lead removes a worker's worktree once that worker is done and merged.
  async removeWorkerWorktree(caller, workerName, cwd) {
    if (caller.role !== 'sub-lead') die('only a sub-lead may remove a worker worktree');
    const worker = this.sessions[workerName];
    if (!worker || worker.role !== 'worker' || worker.thread_id !== caller.thread_id) die('args[0] must name a worker session of this thread');
    if (!worker.created_worktree || worker.worktree_removed) die('worker has no removable worktree');
    if (worker.transport === 'native') {
      if (!this.nativeOwners.confirmedWorkerExit(worker)) die('native worker exit unconfirmed');
    } else if (worker.status !== 'stopped') {
      const live = this.liveTmux();
      if (!live) die('tmux could not be checked; try again');
      if (live.has(worker.name)) die('worker is still running');
    }
    if (caller.repos || worker.repos) {
      if (!caller.repos || !worker.repos) die('incompatible worker workspace');
      for (const [alias, member] of Object.entries(worker.repos)) {
        if (member.worktree_removed) continue;
        if (!caller.repos[alias]) die('unknown worker repository');
        if (!command('git', ['-C', caller.repos[alias].worktree, 'merge-base', '--is-ancestor', member.branch, 'HEAD']).ok) die('worker branch is not fully merged into yours');
      }
      if (await this.deferComparisonWorkerCleanup(caller, worker)) return { ok: true, status: 0, stdout: '', stderr: '', deferred: true };
      for (const member of Object.values(worker.repos)) {
        if (member.worktree_removed) continue;
        const result = command('git', ['-C', member.path, 'worktree', 'remove', member.worktree]);
        if (!result.ok) return { ok: false, status: result.status, stdout: result.stdout, stderr: result.stderr };
        member.worktree_removed = true;
        await this.persistSessions();
      }
      await fsp.rmdir(worker.worktree).catch(() => {});
      worker.worktree_removed = true; await this.persistSessions();
      return { ok: true, status: 0, stdout: '', stderr: '' };
    }
    const branch = command('git', ['-C', worker.worktree, 'rev-parse', '--abbrev-ref', 'HEAD']);
    if (!branch.ok || !branch.stdout.trim() || branch.stdout.trim() === 'HEAD') die('worker branch cannot be determined');
    if (!command('git', ['merge-base', '--is-ancestor', branch.stdout.trim(), 'HEAD'], { cwd }).ok) die('worker branch is not fully merged into yours');
    if (await this.deferComparisonWorkerCleanup(caller, worker, branch.stdout.trim())) return { ok: true, status: 0, stdout: '', stderr: '', deferred: true };
    const retirement = await this.win.retire(worker, { kind: 'merge', destroy: async () => {
      const result = command('git', ['worktree', 'remove', path.resolve(worker.worktree)], { cwd });
      return { gone: result.ok, reason: result.stderr.trim() || 'git worktree remove failed', result };
    } });
    if (retirement.kept) die(retirement.reason);
    const result = retirement.value.result;
    if (result.ok) { worker.worktree_removed = true; await this.persistSessions(); }
    return { ok: result.ok, status: result.status, stdout: result.stdout, stderr: result.stderr };
  }
}
module.exports = { CleanupMethods };
