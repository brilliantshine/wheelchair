'use strict';
const { COMPARISON_ROLES, COMPARISON_TMUX_INSTANCE } = require('./constants');
const { die, json, threadName, safeName } = require('./values');
const multiRepo = require('../multi-repo');
const { isDeepStrictEqual } = require('node:util');
const path = require('node:path');
const { verifierReportBinding } = require('../verifier-report-lookup');
const { createVerifierReplacement } = require('../verifier-replacement');
const { readGate: readVerifierGate, gatePath: verifierGatePath } = require('../verifier-launch-gate');
const crypto = require('node:crypto');
const planning = require('../planning');
const { publicSession } = require('./session-view');

class ComparisonLaunchMethods {

  // Only authenticated hub requests can supply these bindings. Keep their data private.
  comparisonInput(input) {
    const guarded = ['expected_version', 'comparison_build', 'comparison_report', 'dispatch_attempt_id', 'recovery_replaces'].some(key => Object.hasOwn(input, key));
    if (!guarded) return null;
    const id = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(value);
    const build = input.comparison_build;
    if (!COMPARISON_ROLES.has(input.role) || input.purpose !== undefined || input.prompt_role !== undefined
      || input.assistant || input.project_lead || input.package_coordinator || input.restart_attempt || input.idle_start
      || typeof input.name !== 'string' || !/^wc-[A-Za-z0-9_-]+$/.test(input.name)
      || typeof input.token !== 'string' || !input.token || !id(input.attempt_id)
      || (input.dispatch_attempt_id !== undefined && !id(input.dispatch_attempt_id))
      || !build || typeof build !== 'object' || Array.isArray(build)
      || Object.keys(build).sort().join(',') !== 'approval_id,mode,run_id'
      || !id(build.run_id) || !id(build.approval_id) || !['comparison', 'standalone'].includes(build.mode)) die('invalid comparison launch');
    if (input.comparison_report !== undefined && (!input.comparison_report || typeof input.comparison_report !== 'object'
      || Array.isArray(input.comparison_report) || Buffer.byteLength(json(input.comparison_report)) > 16384)) die('invalid comparison report');
    const report = input.comparison_report;
    if (input.role === 'verifier' && build.mode === 'comparison') {
      const sha = value => typeof value === 'string' && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(value);
      const revision = report?.revision;
      const validRevision = input.multi_repo
        ? revision && typeof revision === 'object' && !Array.isArray(revision) && Object.keys(revision).length > 0 && Object.entries(revision).every(([alias, value]) => multiRepo.validAlias(alias) && sha(value))
        : sha(revision);
      if (!validRevision || !id(input.started_by) || !id(report?.round_id) || !Number.isSafeInteger(report.pass) || report.pass < 1
        || ![1, 2].includes(report.slot_count) || !Number.isSafeInteger(report.slot) || report.slot < 1 || report.slot > report.slot_count
        || (report.replaces !== undefined && !id(report.replaces)) || Object.keys(report).some(key => !['round_id', 'slot', 'pass', 'revision', 'slot_count', 'replaces'].includes(key))
        || input.worktree || input.from_remote_branch) die('invalid planned verification binding');
    }
    const recovery = input.recovery_replaces;
    if (recovery !== undefined && (input.role !== 'verifier' || build.mode !== 'comparison' || !recovery?.binding
      || Object.keys(recovery).length !== 1 || recovery.binding.reporter !== report?.replaces
      || recovery.binding.started_by !== input.started_by || recovery.binding.run_id !== build.run_id
      || recovery.binding.approval_id !== build.approval_id || recovery.binding.round_id !== report.round_id
      || recovery.binding.slot !== report.slot || recovery.binding.pass !== report.pass
      || !isDeepStrictEqual(recovery.binding.revision, report.revision))) die('invalid recovery replacement binding');
    threadName(input.thread_id);
    return { comparison_build: structuredClone(build), ...(input.comparison_report !== undefined ? { comparison_report: structuredClone(input.comparison_report) } : {}),
      ...(recovery ? { recovery_replaces: structuredClone(recovery) } : {}) };
  }
  checkPlannedVerifier(input, verifiedStarter = null) {
    if (input.role !== 'verifier' || input.comparison_build?.mode !== 'comparison') return;
    const starter = this.sessions[input.started_by];
    if (!starter || starter.thread_id !== input.thread_id || starter.role !== 'sub-lead' || starter.status !== 'ready'
      || starter.archived_pending || starter.comparison_launch !== 'started' || (starter.transport === 'native'
        ? verifiedStarter !== starter : !this.liveTmux()?.has(starter.name) || !this.comparisonPaneMatches(starter))
      || !isDeepStrictEqual(starter.comparison_build, input.comparison_build)) die('invalid comparison verification starter');
    const current = input.comparison_report;
    const children = [...Object.values(this.sessions), ...this.startingMeta.values()].filter(s => s.role === 'verifier' && s.name !== input.name && s.thread_id === input.thread_id
      && !['retired', 'refused'].includes(s.verifier_replacement?.launch)
      && s.started_by === starter.name && s.started_by_instance === starter.session_instance && s.comparison_report?.round_id === current.round_id);
    if (children.some(s => s.comparison_report.pass !== current.pass || s.comparison_report.slot_count !== current.slot_count
      || !isDeepStrictEqual(s.comparison_report.revision, current.revision))) die('comparison verification round conflicts');
    if (children.some(s => s.comparison_omission?.round_id === current.round_id && s.comparison_omission?.slot === current.slot)) die('comparison verification slot is omitted');
    const slot = children.filter(s => s.comparison_report.slot === current.slot);
    const predecessor = slot.find(s => s.name === current.replaces);
    if (predecessor?.transport === 'native' && !this.nativeOwners.confirmedVerifierExit(predecessor))
      die('native verifier exit unconfirmed');
    if (input.recovery_replaces) {
      const binding = input.recovery_replaces.binding;
      const original = this.comparison.recoverySession(input.thread_id, binding);
      const gone = original.transport === 'native' ? this.nativeOwners.confirmedVerifierExit(original)
        : this.liveTmux()?.has(original.name) === false;
      const custody = this.comparison.recoveryCustodyReceipt(input.thread_id, binding);
      if (original !== predecessor || !custody || !gone || this.startingNames.has(original.name)
        || original.comparison_launch !== 'started'
        || (custody.stop_required && !this.recoveryStopConfirmed(original, binding))) die('verifier custody or stop confirmation is pending');
    }
    if ((!current.replaces && slot.length) || (current.replaces && (!predecessor || predecessor.status !== 'stopped'
      || slot.some(s => s.comparison_report.replaces === current.replaces)))) die('invalid comparison verification replacement');
  }
  validateCaptureGrant(input, worktree) {
    const grant = input.comparison_capture_grant;
    if (grant === undefined) return null;
    const invalid = () => { throw Object.assign(new Error('invalid comparison capture grant'), { status: 409 }); };
    const id = value => typeof value === 'string' && /^[A-Za-z0-9._-]{1,128}$/.test(value);
    const exact = (obj, required, optional = []) => obj && typeof obj === 'object' && !Array.isArray(obj)
      && required.every(k => Object.hasOwn(obj, k)) && Object.keys(obj).every(k => required.includes(k) || optional.includes(k));
    if (input.role !== 'sub-lead' || input.purpose || input.assistant || input.project_lead || input.prompt_role
      || !exact(grant, ['thread_id', 'local_run_id', 'predecessors']) || grant.thread_id !== input.thread_id
      || !id(grant.local_run_id) || !Array.isArray(grant.predecessors) || !grant.predecessors.length
      || (input.comparison_build && input.comparison_build.run_id !== grant.local_run_id)) invalid();
    const sources = [];
    let knownBuild = input.comparison_build;
    const match = (spec, role) => {
      if (!exact(spec, ['name'], ['attempt_id', ...(role === 'sub-lead' ? ['reporters'] : [])])
        || typeof spec.name !== 'string' || !/^wc-[A-Za-z0-9_-]+$/.test(spec.name)
        || (spec.attempt_id !== undefined && !id(spec.attempt_id))) invalid();
      const record = this.sessions[spec.name];
      if (!record || record.role !== role || record.status !== 'stopped' || record.thread_id !== grant.thread_id
        || !record.session_instance || (spec.attempt_id !== undefined && record.attempt_id !== spec.attempt_id)
        || (record.comparison_build && (record.comparison_build.run_id !== grant.local_run_id
          || (knownBuild && !isDeepStrictEqual(record.comparison_build, knownBuild))))) invalid();
      if (record.comparison_build) knownBuild ||= record.comparison_build;
      return record;
    };
    for (const predecessor of grant.predecessors) {
      const parent = match(predecessor, 'sub-lead');
      if (!Array.isArray(predecessor.reporters) || !parent.worktree || path.resolve(parent.worktree) !== path.resolve(worktree)) invalid();
      sources.push({ name: parent.name, session_instance: parent.session_instance });
      for (const reporter of predecessor.reporters) {
        const record = this.sessions[reporter?.name];
        if (!record || !['worker', 'verifier'].includes(record.role)) invalid();
        match(reporter, record.role);
        if (record.started_by !== parent.name || (record.started_by_instance && record.started_by_instance !== parent.session_instance)) invalid();
        sources.push({ name: record.name, session_instance: record.session_instance });
      }
    }
    return { grant: structuredClone(grant), sources };
  }
  comparisonPaneMatches(record) {
    if (record.transport === 'native') return false;
    if (!record.comparison_instance) return false;
    const marker = this.tmux(['show-environment', '-t', `=${record.name}`, COMPARISON_TMUX_INSTANCE]);
    return marker.ok && marker.stdout.trim() === `${COMPARISON_TMUX_INSTANCE}=${record.comparison_instance}`;
  }
  hasManagedLaunch(session) {
    return !session.comparison_launch || session.comparison_launch === 'started'
      || (session.comparison_launch === 'starting' && this.comparisonPaneMatches(session));
  }
  replacementWorker(session) {
    const { sameRepositories } = require('../native/selection');
    const members = Object.entries(session.repos || {});
    return Object.values(this.sessions).find(s => s !== session && s.role === 'worker' && s.thread_id === session.thread_id
      && s.status === 'stopped' && s.created_worktree && !s.worktree_removed && s.worktree === session.worktree
      && session.branch && s.branch === session.branch && sameRepositories(s.multi_repo, session.multi_repo)
      && (!session.replaced_checkout_from || session.replaced_checkout_from === s.name)
      && Object.keys(s.repos || {}).length === members.length
      && members.every(([alias, member]) => {
        const saved = s.repos?.[alias];
        return saved && !saved.worktree_removed && saved.path === member.path
          && saved.worktree === member.worktree && saved.branch === member.branch;
      }));
  }
  async checkReplacementWorker(input, worktree) {
    const selection = require('../native/selection');
    const group = input.multi_repo;
    if (group && (!Array.isArray(group.repos) || !group.repos.length
        || group.repos.some(repo => !multiRepo.validAlias(repo?.alias) || typeof repo.path !== 'string'))) return null;
    const repos = group && Object.fromEntries(group.repos.map(({ alias, path: source }) =>
      [alias, { path: source, worktree: path.join(worktree, alias), branch: input.branch }]));
    const checkout = { thread_id: input.thread_id, worktree, branch: input.branch, multi_repo: group, repos };
    const predecessor = this.replacementWorker(checkout);
    if (!predecessor) return null;
    const members = repos ? Object.values(repos) : [{ path: input.project_dir, worktree, branch: input.branch }];
    const valid = await Promise.all(members.map(member =>
      selection.matchesCheckout(member.path, member.worktree, member.branch).catch(() => false)));
    return valid.every(Boolean) && this.replacementWorker(checkout) === predecessor ? predecessor : null;
  }
  confirmComparisonLaunch(session) {
    session.comparison_launch = 'started';
    if (session.repos && session.role === 'worker' && !session.created_worktree) this.transferWorkerWorktree(session);
  }
  confirmNativeLaunch(session) {
    if (session.comparison_launch) session.comparison_launch = 'started';
    if (session.role === 'worker' && session.replaced_checkout === true && !session.created_worktree) this.transferWorkerWorktree(session);
  }
  verifierLaunchIdentity(record) {
    const binding = verifierReportBinding(record);
    return { thread_id: record.thread_id, binding, instance: record.session_instance, pane: record.comparison_instance };
  }
  verifierReplacement() {
    return this.verifierReplacementLedger ||= createVerifierReplacement({
      sessions: this.sessions, stateDir: this.stateDir,
      persistSessions: () => this.persistSessions(), withThreadLock: (...args) => this.withThreadLock(...args),
      withSessionLock: (...args) => this.withSessionLock(...args),
    });
  }
  comparisonLaunchState(record, live) {
    if (record.transport === 'native') {
      if (record.recovery_replaces && readVerifierGate(verifierGatePath(this.stateDir, record)) === 'retired')
        return record.verifier_replacement?.launch === 'refused' ? 'refused' : 'retired';
      return record.comparison_launch === 'started' ? 'started' : 'starting';
    }
    if (live === undefined) live = this.liveTmux();
    if (record.recovery_replaces && record.comparison_instance) {
      const state = readVerifierGate(verifierGatePath(this.stateDir, record));
      if (state === 'admitted') return 'started';
      if (state === 'retired') return record.verifier_replacement?.launch === 'refused' ? 'refused' : 'retired';
      return record.comparison_launch === 'prepared' && live && !live.has(record.name) ? 'absent' : 'starting';
    }
    if (record.comparison_launch === 'starting' && live?.has(record.name) && this.comparisonPaneMatches(record)) return 'started';
    if (record.comparison_launch === 'prepared' && live && !live.has(record.name)) return 'absent';
    // A dispatched command may still reach tmux after the service restarts, or its pane may
    // already have exited. Even a successful empty tmux listing cannot prove it never started.
    return 'starting';
  }
  comparisonReceipt(name, threadId, role, attemptId, token, caller, callerInstance) {
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) die('invalid session name');
    threadName(threadId);
    if (typeof role !== 'string' || !/^[a-z-]{1,40}$/.test(role) || typeof attemptId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(attemptId)) die('invalid receipt identity');
    const pending = this.startingMeta.get(name);
    const record = this.sessions[name]?.recovery_replaces ? this.sessions[name] : pending || this.sessions[name];
    if (!record) {
      const terminal = this.retiredRestarts.get(this.retireKey(name, threadId, attemptId));
      if (role === 'verifier' && terminal?.recovery_retired) {
        return { state: 'retired', thread_id: threadId, role, name, attempt_id: terminal.attempt_id };
      }
      if (role === 'verifier' && terminal?.recovery_refused && terminal.started_by === caller
        && terminal.token_hash === crypto.createHash('sha256').update(token || '').digest('hex')) {
        return { state: 'refused', thread_id: threadId, role, name, attempt_id: terminal.attempt_id };
      }
      throw Object.assign(new Error('start receipt not found'), { status: 404 });
    }
    const hasCallerProof = Boolean(caller && typeof token === 'string' && token && record.token === token);
    const matches = (COMPARISON_ROLES.has(role) || hasCallerProof) && !planning.isPlanning(record) && record.thread_id === threadId && record.role === role && (record.attempt_id
      ? (record.dispatch_attempt_id || record.attempt_id) === attemptId
      : typeof token === 'string' && !!token && !!record.token && token === record.token);
    if (!matches || (caller && record.started_by !== caller) || (callerInstance && record.started_by_instance !== callerInstance)) throw Object.assign(new Error('start receipt identity mismatch or incompatible legacy receipt'), { status: 409 });
    if (record.comparison_launch === 'cancelled' || this.cancelledStarts.has(name)) throw Object.assign(new Error('session start was cancelled'), { status: 409 });
    if (record.recovery_replaces) return this.recoveryLaunchReceipt(record, this.comparisonLaunchState(record));
    const state = pending || record.native_initial_pending ? 'starting' : ['prepared', 'starting'].includes(record.comparison_launch)
      ? this.comparisonLaunchState(record) : 'started';
    if (state === 'absent') throw Object.assign(new Error('start receipt not found'), { status: 404 });
    const result = { state, thread_id: threadId, role, name, attempt_id: attemptId };
    if (caller) { result.started_by = record.started_by; if (record.started_by_instance) result.started_by_instance = record.started_by_instance; if (record.session_instance) result.session_instance = record.session_instance; }
    if (record.comparison_build) result.comparison_build = structuredClone(record.comparison_build);
    if (state === 'started') { result.session = publicSession(record); delete result.session.token; }
    return result;
  }

  recoveryLaunchReceipt(record, state) {
    return { state, thread_id: record.thread_id, role: 'verifier', name: record.name, attempt_id: record.attempt_id,
      ...(state === 'started' ? { session_instance: record.session_instance, pane_generation: record.pane_generation } : {}),
      ...(state === 'started' && record.transport === 'native' ? { transport: 'native', account: record.account,
        native_runtime: record.native_runtime, native_initial: record.native_initial } : {}) };
  }

  async recordRecoveryRefusal(input, error) {
    if (!input?.recovery_replaces || !Number.isInteger(error.status) || error.status < 400 || error.status >= 500) return;
    let launch;
    try { launch = this.comparisonInput(input); } catch { return; }
    if (!launch?.recovery_replaces) return;
    const current = this.sessions[input.name];
    if (current) {
      if (current.thread_id === input.thread_id && current.attempt_id === input.attempt_id && current.token === input.token
        && isDeepStrictEqual(current.recovery_replaces, input.recovery_replaces) && current.comparison_launch === 'prepared'
        && current.verifier_replacement?.launch === 'prepared') {
        await this.verifierReplacement().refuse(this.verifierLaunchIdentity(current));
      }
      return;
    }
    if (this.startingNames.has(input.name)) return;
    const attempt = input.dispatch_attempt_id || input.attempt_id;
    const key = this.retireKey(input.name, input.thread_id, attempt);
    if (!this.retiredRestarts.has(key)) this.retiredRestarts.set(key, { name: input.name, thread_id: input.thread_id, restart_attempt: attempt,
      retired_at: new Date().toISOString(), recovery_refused: true, attempt_id: input.attempt_id, started_by: input.started_by,
      token_hash: crypto.createHash('sha256').update(input.token).digest('hex') });
    await this.ensureRetiredPersisted(key);
  }
}
module.exports = { ComparisonLaunchMethods };
