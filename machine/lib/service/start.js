'use strict';
const { safeName, die, threadName, listWords, accountDir } = require('./values');
const planning = require('../planning');
const { isDeepStrictEqual } = require('node:util');
const { publicSession } = require('./session-view');
const { refusal } = require('../native/owners');
const path = require('node:path');
const { CODEX_MODES, startOptions, composeRolePrompt } = require('./start-options');
const { adapters, defaultAccount } = require('./adapters');
const connectors = require('../../../connectors');
const { atomicWrite } = require('./files');
const fsp = require('node:fs/promises');
const { commandAsync } = require('./run-command');

class StartMethods {
  // Retires one planning attempt for good, then reports whether it has fully ended.
  async cancelPlanning(name, threadId, attemptId) {
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) die('invalid session name');
    threadName(threadId);
    if (typeof attemptId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(attemptId)) die('attempt_id required');
    const record = await planning.readRecord(this.stateDir, name);
    const other = item => item.thread_id !== threadId || item.attempt_id !== attemptId;
    const current = this.sessions[name], starting = this.startingMeta.get(name);
    if ([current, starting].some(item => item && (!planning.isPlanning(item) || other(item))) || (record && other(record))) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
    const native = this.nativeOwners.reserved(name) || current?.transport === 'native';
    const owner = this.nativeOwners.owners.get(name);
    if (native && (!owner || owner.thread !== threadId || owner.planningAttempt !== attemptId
        || (current && !this.nativeOwners.matches(owner, current)))) return { pending: true, state: 'unknown' };
    const key = this.retireKey(name, threadId, attemptId);
    if (!this.retiredRestarts.has(key)) this.retiredRestarts.set(key, { name, thread_id: threadId, restart_attempt: attemptId, retired_at: new Date().toISOString() });
    await this.ensureRetiredPersisted(key);
    const pending = state => ({ pending: true, state });
    if (native) {
      if (!await this.nativeOwners.stop(owner.launch)) return pending('running');
      if (this.startingNames.has(name)) return pending('starting');
      if (current && (await this.stop(name))?.pending) return pending('running');
      if (!await this.removePlanningCheckout(name)) return pending('cleanup');
      return { ok: true, state: 'retired' };
    }
    this.tmux(['kill-session', '-t', `=${name}`]);
    // A start in progress sees the retirement and removes what it made.
    if (this.startingNames.has(name)) return pending('starting');
    const live = this.liveTmux();
    if (!live) return pending('unknown');
    if (live.has(name)) return pending('running');
    if (this.sessions[name] && (await this.stop(name))?.pending) return pending('running');
    if (!await this.removePlanningCheckout(name)) return pending('cleanup');
    return { ok: true, state: 'retired' };
  }
  async retireIfUnadmitted(input, { requestUrl } = {}) {
    const { name, thread_id: threadId, attempt_id: attempt } = input || {};
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) die('invalid session name');
    threadName(threadId);
    if (typeof attempt !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(attempt)) die('attempt_id required');
    const matches = item => item.thread_id === threadId && (item.restart_attempt || item.dispatch_attempt_id || item.attempt_id) === attempt;
    const current = this.sessions[name], pending = this.startingMeta.get(name);
    if ((current && !matches(current)) || (pending && !matches(pending))) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
    const done = requestUrl ? this.enterCleanup(requestUrl, threadId, { required: true }) : null;
    try {
      if (input.recovery_replaces !== undefined) {
        if (!current && !pending) {
          const binding = input.recovery_replaces?.binding;
          this.comparison.recoverySession(threadId, binding);
          if (!/^[A-Za-z0-9._-]{1,128}$/.test(input.verifier_attempt_id || '')) die('verifier attempt identity required');
          const key = this.retireKey(name, threadId, attempt);
          const prior = this.retiredRestarts.get(key);
          if (prior && (!prior.recovery_retired || prior.attempt_id !== input.verifier_attempt_id
            || !isDeepStrictEqual(prior.recovery_binding, binding))) {
            throw Object.assign(new Error('recovery retirement identity mismatch'), { status: 409 });
          }
          if (!prior) this.retiredRestarts.set(key, { name, thread_id: threadId, restart_attempt: attempt,
            retired_at: new Date().toISOString(), recovery_retired: true, attempt_id: input.verifier_attempt_id,
            recovery_binding: structuredClone(binding) });
          await this.ensureRetiredPersisted(key);
          return { state: 'retired', thread_id: threadId, role: 'verifier', name, attempt_id: input.verifier_attempt_id };
        }
        if (!current?.recovery_replaces || !isDeepStrictEqual(current.recovery_replaces, input.recovery_replaces)) {
          throw Object.assign(new Error('recovery retirement identity mismatch'), { status: 409 });
        }
        const state = await this.verifierReplacement().retire(this.verifierLaunchIdentity(current));
        if (state === 'retired' && this.comparisonPaneMatches(current)) this.tmux(['kill-session', '-t', `=${name}`]);
        // The gate belongs to the runner. It still needs the role receipt.
        return this.recoveryLaunchReceipt(current, current.transport === 'native' ? this.comparisonLaunchState(current) : state);
      }
      return await this.finishUnadmittedRetirement(name, threadId, attempt, pending, matches);
    } finally { done?.(); }
  }
  async finishUnadmittedRetirement(name, threadId, attempt, pending, matches) {
    if (pending) { try { await this.startingNames.get(name); } catch {} }
    const accepted = this.sessions[name];
    if (accepted) {
      if (!matches(accepted)) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      if (!accepted.comparison_launch || accepted.comparison_launch === 'started') return { state: 'admitted', session: publicSession(accepted) };
      const state = this.comparisonLaunchState(accepted);
      if (state === 'started') {
        this.confirmComparisonLaunch(accepted);
        await this.persistSessions();
        return { state: 'admitted', session: publicSession(accepted) };
      }
      if (!['absent', 'cancelled'].includes(state) && accepted.comparison_launch !== 'cancelled') {
        throw Object.assign(new Error('comparison launch outcome is uncertain'), { status: 409 });
      }
    }
    const key = this.retireKey(name, threadId, attempt);
    if (!this.retiredRestarts.has(key)) this.retiredRestarts.set(key, { name, thread_id: threadId, restart_attempt: attempt, retired_at: new Date().toISOString() });
    await this.ensureRetiredPersisted(key);
    if (accepted && this.sessions[name] === accepted) {
      delete this.sessions[name];
      await this.persistSessions();
    }
    return { state: 'retired' };
  }
  async start(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw refusal(400, 'invalid start body');
    if (input.role !== 'lead' && require('../thread-round').pending(this, input.thread_id)) throw Object.assign(new Error('a new round is starting'), { status: 409 });
    if (input.role !== 'lead' && require('../base-switch').preparing(this, input.thread_id)) throw Object.assign(new Error('a base switch is under way'), { status: 409 });
    const comparison = this.comparisonInput(input);
    // Obtain fresh evidence before the synchronous reservation checks. No
    // await between checking for conflicting launches and reserving the name.
    const parent = input.role === 'verifier' && comparison?.comparison_build?.mode === 'comparison'
      ? this.sessions[input.started_by] : null;
    const verifiedStarter = parent?.transport === 'native' && await require('../native/build').alive(this, parent)
      ? parent : null;
    if (Object.hasOwn(input, 'comparison_capture_grant') && (input.role !== 'sub-lead' || input.purpose || input.assistant || input.project_lead || input.prompt_role)) throw refusal(400, 'invalid comparison capture grant');
    if (Object.hasOwn(input, 'package_coordinator') && (typeof input.package_coordinator !== 'boolean'
      || (input.package_coordinator === true && (input.role !== 'lead' || ['prompt_role', 'project_lead', 'assistant'].some(key => Object.hasOwn(input, key)))))) throw refusal(400, 'invalid start body');
    if (input.project_lead === true || input.prompt_role === 'project-lead') {
      if (input.role !== 'lead' || input.project_lead !== true || input.prompt_role !== 'project-lead' || typeof input.project_dir !== 'string' || !path.isAbsolute(input.project_dir) || !input.project || !input.project_machine || Object.hasOwn(input, 'worktree') || Object.hasOwn(input, 'branch') || Object.hasOwn(input, 'assistant') || Object.hasOwn(input, 'from_remote_branch') || Object.hasOwn(input, 'default_branch')) throw refusal(400, 'invalid start body');
      input.multi_repo ? this.projectLead().multiFolder(input.multi_repo, threadName(input.thread_id)) : this.projectLead().folder(path.resolve(input.project_dir), input.thread_id);
      threadName(input.thread_id);
    }
    if (Object.hasOwn(input, 'project_lead_helper')) {
      if (input.project_lead_helper !== true || input.role !== 'researcher' || Object.hasOwn(input, 'project_lead') || Object.hasOwn(input, 'prompt_role') || Object.hasOwn(input, 'assistant') || typeof input.project_machine !== 'string' || !input.project_machine || (input.codex_mode !== undefined && !CODEX_MODES.includes(input.codex_mode)) || ['worktree', 'branch', 'from_remote_branch', 'default_branch', 'shared_tools'].some(key => Object.hasOwn(input, key))) throw refusal(400, 'invalid start body');
      if (input.project_dir !== undefined && (typeof input.project_dir !== 'string' || !path.isAbsolute(input.project_dir))) throw refusal(400, 'invalid start body');
      if (input.multi_repo !== undefined) this.projectLead().multiFolder(input.multi_repo, threadName(input.thread_id));
      else if (typeof input.project_dir === 'string') this.projectLead().folder(path.resolve(input.project_dir), threadName(input.thread_id));
      else throw refusal(400, 'invalid start body');
      threadName(input.thread_id);
    }
    if (input.prompt_role === 'assistant' && (input.role !== 'lead' || input.assistant !== true)) throw refusal(400, 'invalid start body');
    if (input.assistant === true && Object.hasOwn(input, 'worktree') && (typeof input.worktree !== 'string' || path.resolve(input.worktree) !== path.join(this.stateDir, 'assistant'))) throw refusal(400, 'invalid start body');
    for (const key of ['role', 'cli', 'thread_id', 'token']) if (!input[key]) throw refusal(400, `missing ${key}`);
    if (input.purpose !== undefined) planning.validateStart(input);
    const drafting = planning.isPlanning(input);
    const restartAttempt = Object.hasOwn(input, 'restart_attempt') && input.restart_attempt !== undefined && input.restart_attempt !== null ? input.restart_attempt : null;
    if (restartAttempt !== null && (typeof restartAttempt !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(restartAttempt))) throw refusal(400, 'invalid restart_attempt');
    if (restartAttempt !== null && input.role !== 'lead') throw refusal(400, 'restart_attempt is only valid for lead sessions');
    if (input.idle_start !== undefined && typeof input.idle_start !== 'boolean') throw refusal(400, 'invalid idle_start');
    if (input.idle_start === true && (input.role !== 'lead' || !restartAttempt)) throw refusal(400, 'idle_start requires a lead restart_attempt');
    if (restartAttempt && this.successionAttempts?.get(`${input.thread_id}\0${restartAttempt}`)?.aborted) throw Object.assign(new Error('succession attempt aborted'), { status: 409 });
    const name = input.name || this.sessionName(input.thread_id, input.role);
    safeName(name, 'session name');
    if (!name.startsWith('wc-') || name.startsWith('wc-login-')) throw refusal(400, 'invalid session name');
    const guard = restartAttempt || input.dispatch_attempt_id || input.attempt_id || null;
    const retiredError = () => Object.assign(new Error(drafting ? 'planning start was retired' : 'replacement start was retired'), { status: 409 });
    if (this.isRetiredStart(name, input.thread_id, guard)) throw retiredError();
    if (this.archiveFenced(input.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
    if (drafting && (this.closingThreads?.has(input.thread_id) || this.archivingThreads?.has(input.thread_id) || this.archivedThreads?.has(input.thread_id))) throw Object.assign(new Error('thread is archiving'), { status: 409 });
    // A retried request may find a finished launch or join an in-flight
    // start before preflight runs. Neither path may satisfy a native pin
    // with a terminal process, even when the session name matches.
    const admitted = item => {
      if (input.required_native_protocol !== undefined && (input.required_native_protocol !== 1
          || item.transport !== 'native' || item.native_runtime?.version !== 1
          || item.thread_id !== input.thread_id || item.role !== input.role || item.cli !== input.cli
          || item.token !== input.token)) {
        throw Object.assign(new Error('required native launch identity mismatch'), { status: 409 });
      }
      return publicSession(item);
    };
    const sameKind = item => (!drafting && !planning.isPlanning(item)) || planning.sameStart(item, input);
    const sameAdmission = item => {
      if (!item || (!guard && !item.attempt_id && !item.restart_attempt)) return true;
      if (guard && input.started_by && (item.name !== name || item.thread_id !== input.thread_id || item.role !== input.role || item.started_by !== input.started_by || (item.restart_attempt || item.dispatch_attempt_id || item.attempt_id || null) !== guard || item.token !== input.token || (item.started_by_instance && item.started_by_instance !== this.sessions[input.started_by]?.session_instance))) return false;
      if (!adapters[input.cli]?.splitQuotas && !adapters[item.cli]?.splitQuotas) return true;
      return item.thread_id === input.thread_id && (item.restart_attempt || item.dispatch_attempt_id || item.attempt_id || null) === guard && item.role === input.role && item.cli === input.cli &&
        (item.account || defaultAccount(item.cli)) === (input.account?.id || defaultAccount(input.cli)) &&
        (item.account_dir || null) === (input.account?.dir || null) &&
        (item.model || null) === (input.model || null) && (item.quota_pool || null) === (input.quota_pool || null) &&
        (item.sign_in_generation || null) === (input.sign_in_generation || null) && (item.effort || null) === (input.effort || null);
    };
    const checkComparison = item => {
      if (!isDeepStrictEqual(item?.comparison_capture_grant, input.comparison_capture_grant)
        || (input.comparison_capture_grant !== undefined && (!item || item.name !== name || item.thread_id !== input.thread_id
          || item.role !== input.role || item.token !== input.token || (item.attempt_id || null) !== (input.attempt_id || null)))) {
        throw Object.assign(new Error('comparison launch identity mismatch'), { status: 409 });
      }
      if (!comparison && !item?.comparison_launch) return;
      if (!comparison || !item || item.thread_id !== input.thread_id || item.role !== input.role
        || item.attempt_id !== input.attempt_id || item.dispatch_attempt_id !== input.dispatch_attempt_id || item.token !== input.token
        || !isDeepStrictEqual(item.comparison_build, comparison.comparison_build)
        || !isDeepStrictEqual(item.comparison_report, comparison.comparison_report)
        || !isDeepStrictEqual(item.recovery_replaces, comparison.recovery_replaces)) throw Object.assign(new Error('comparison launch identity mismatch'), { status: 409 });
    };
    let prepared = null;
    if (this.sessions[name] && (!this.startingNames.has(name) || (!comparison && this.sessions[name].transport !== 'native'))) {
      const existing = this.sessions[name];
      checkComparison(existing);
      if (!sameKind(existing) || !sameAdmission(existing)) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      if ((restartAttempt || existing.restart_attempt)
        && (existing.thread_id !== input.thread_id || existing.role !== input.role || (existing.restart_attempt || null) !== restartAttempt)) {
        throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      }
      if (existing.native_initial_pending) throw Object.assign(new Error('native role input unconfirmed'), { status: 503, code: 'native_role_pending' });
      if (existing.comparison_launch === 'cancelled') throw Object.assign(new Error('session start was cancelled'), { status: 409 });
      if (!['prepared', 'starting'].includes(existing.comparison_launch)) return admitted(existing);
      const state = this.comparisonLaunchState(existing);
      if (state === 'started') {
        this.confirmComparisonLaunch(existing);
        await this.persistSessions();
        return admitted(existing);
      }
      if (state !== 'absent') throw Object.assign(new Error('comparison launch outcome is uncertain'), { status: 409 });
      prepared = existing;
    }
    // The hub repeats a start it got no answer to, under the same name. Join the one still
    // running rather than create a second worktree and tmux session for it.
    if (this.startingNames.has(name)) {
      const meta = this.startingMeta?.get(name) || null;
      checkComparison(meta);
      if (!sameKind(meta) || !sameAdmission(meta)) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      if ((restartAttempt || meta?.restart_attempt)
        && (!meta || meta.thread_id !== input.thread_id || meta.role !== input.role || (meta.restart_attempt || null) !== restartAttempt)) {
        throw Object.assign(new Error('session identity mismatch'), { status: 409 });
      }
      const started = await this.startingNames.get(name);
      if (this.isRetiredStart(name, input.thread_id, guard)) throw retiredError();
      return admitted(started);
    }
    if (comparison) {
      if (typeof input.expected_version !== 'string' || !/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(input.expected_version)) die('invalid expected_version');
      if (input.expected_version !== this.version) throw Object.assign(new Error('comparison launch version mismatch'), { status: 409 });
      if (this.closingThreads?.has(input.thread_id) || this.archivingThreads?.has(input.thread_id) || this.archivedThreads?.has(input.thread_id)) {
        throw Object.assign(new Error('thread is archiving'), { status: 409 });
      }
      this.checkPlannedVerifier(input, verifiedStarter);
    }
    const reserveStart = () => {
      if (input.role !== 'lead' && require('../thread-round').pending(this, input.thread_id)) throw Object.assign(new Error('a new round is starting'), { status: 409 });
      if (input.role !== 'lead' && require('../base-switch').preparing(this, input.thread_id)) throw Object.assign(new Error('a base switch is under way'), { status: 409 });
      if (this.startingNames.has(name)) {
        const meta = this.startingMeta.get(name);
        checkComparison(meta);
        if (!sameKind(meta) || !sameAdmission(meta)) throw Object.assign(new Error('session identity mismatch'), { status: 409 });
        return { starting: this.startingNames.get(name) };
      }
      this.startingMeta.set(name, { name, role: input.role, thread_id: input.thread_id, restart_attempt: restartAttempt, cli: input.cli, model: input.model || null,
      effort: input.effort || null, quota_pool: input.quota_pool || null, sign_in_generation: input.sign_in_generation || null,
      account: input.account?.id || defaultAccount(input.cli), account_dir: input.account?.dir || null,
      started_by: input.started_by, started_by_instance: this.sessions[input.started_by]?.session_instance,
      attempt_id: input.attempt_id, dispatch_attempt_id: input.dispatch_attempt_id, token: input.token, ...(input.comparison_capture_grant !== undefined ? { comparison_capture_grant: structuredClone(input.comparison_capture_grant) } : {}),
      ...(drafting ? { purpose: input.purpose, input_commit: input.input_commit, input_members: input.input_members || {} } : {}),
      ...(comparison ? { ...comparison, comparison_launch: 'starting' } : {}) });
      const starting = this.startNamed(input, name, restartAttempt, prepared);
      this.startingNames.set(name, starting);
      return { starting };
    };
    const { starting } = await this.withThreadLock(input.thread_id, reserveStart);
    try {
      const started = await starting;
      if (this.isRetiredStart(name, input.thread_id, guard)) throw retiredError();
      return admitted(started);
    } finally { this.startingNames.delete(name); this.startingMeta.delete(name); this.sweepAgyTools(); this.cancelledStarts.delete(name); }
  }
  requireStoppedNativeLeads(input, name) {
    if (input.role !== 'lead' || input.idle_start) return;
    const selection = require('../native/selection');
    const pending = [...(this.startingMeta?.values() || [])].some(meta => meta.name !== name
      && meta.role === 'lead' && meta.thread_id === input.thread_id && meta.transport_choice !== 'terminal');
    const running = Object.values(this.sessions).some(s => s.role === 'lead' && s.thread_id === input.thread_id
      && s.transport === 'native' && !selection.isStopped(this, s));
    if (pending || running) throw Object.assign(new Error('The previous lead is still running. Try again in a minute.'), { status: 409 });
  }
  async startNamed(input, name, restartAttempt = null, prepared = null) {
    if (this.nativeOwners?.reserved(name)) die('name belongs to a native session');
    const adapter = adapters[input.cli];
    if (!adapter) die(`cli must be ${listWords(connectors.list().map(m => m.cli))}`);
    const selection = require('../native/selection');
    const options = startOptions(input);
    const choice = selection.transport(this, input);
    const startMeta = this.startingMeta?.get(name);
    if (startMeta) startMeta.transport_choice = choice;
    if (choice === 'terminal') this.requireStoppedNativeLeads(input, name);
    selection.preflight(this, { ...input, ...options }, adapter, choice);
    const nativeRequired = input.required_native_protocol === 1 || choice === 'native';
    if (restartAttempt && nativeRequired && choice !== 'terminal') selection.checkRestart(this, input);
    let stoppedGroupLead = false;
    if (nativeRequired && input.role === 'lead' && input.multi_repo && input.worktree && !restartAttempt && !input.started_by
        && !input.assistant && !input.project_lead && !input.project_lead_helper) {
      const saved = Object.values(this.sessions).find(s => s.role === 'lead' && s.thread_id === input.thread_id
        && s.worktree === input.worktree && s.branch === input.branch);
      stoppedGroupLead = Boolean(saved && await selection.stoppedLeadRestart(this, input, saved));
      if (!stoppedGroupLead) throw Object.assign(new Error('saved group lead workspace unavailable or changed'), { status: 409 });
    }
    await this.versionGate(input.cli);
    const account = input.account || { id: defaultAccount(input.cli), dir: null };
    if (!account || typeof account.id !== 'string') die('invalid account');
    if (!connectors.manifest(input.cli).models.efforts.length) options.effort = null;
    let createdWorktree = prepared?.created_worktree ?? (input.assistant !== true && input.project_lead !== true && input.project_lead_helper !== true && !input.worktree);
    const workerWorktree = prepared?.worktree || input.worktree;
    const reserved = input.role === 'worker' && workerWorktree ? this.checkoutKey(workerWorktree) : null;
    if (reserved) this.refuseSharedWorktree(reserved, name);
    let created = null;
    try {
      let predecessor = null;
      if (input.role === 'worker' && input.worktree && adapter.native && !prepared && selection.enrolled(this.options, input.project_dir)) {
        predecessor = await this.checkReplacementWorker(input, path.resolve(input.worktree));
        const { role, cli, assistant, project_lead, project_lead_helper } = input;
        const { permission_mode, codex_mode } = options;
        const grant = selection.commandAccess(this.options, {
          role, cli, permission_mode, codex_mode, assistant, project_lead, project_lead_helper, project: input.project_dir,
        });
        if (!predecessor && (grant || (nativeRequired && input.comparison_build)))
          throw Object.assign(new Error('replacement worker checkout unavailable or changed'), { status: 409 });
      }
      const dir = accountDir(account.dir, account.id);
      if (!dir && account.id !== defaultAccount(input.cli)) die('invalid default account');
      if (dir) adapter.seed(dir, account.id);
      await adapter.prepare?.(dir);
      await this.admitSplit(input, dir, input.cli);
      if (this.isRetiredStart(name, input.thread_id, restartAttempt || input.dispatch_attempt_id || input.attempt_id)) throw Object.assign(new Error('replacement start was retired'), { status: 409 });
      if (this.archiveFenced(input.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
      if (this.cancelledStarts.has(name)) die('session start was cancelled');
      const projectLeadFolder = (input.project_lead || input.project_lead_helper)
        ? (input.multi_repo ? this.projectLead().multiFolder(input.multi_repo, input.thread_id) : this.projectLead().folder(input.project_dir, input.thread_id))
        : undefined;
      const rolePrompt = composeRolePrompt(projectLeadFolder ? { ...input, project_lead_folder: projectLeadFolder } : input);
      const promptPath = path.join(this.stateDir, 'prompts', `${name}.md`);
      await atomicWrite(promptPath, rolePrompt);
      if (prepared) {
        const stat = await fsp.stat(prepared.worktree).catch(() => null);
        if (!stat?.isDirectory() || (input.worktree && path.resolve(input.worktree) !== prepared.worktree)) {
          throw Object.assign(new Error('saved comparison checkout is unavailable or changed'), { status: 409 });
        }
        const { worktree, branch, default_branch: defaultBranch, repository_default: repositoryDefault, repos, primary_worktree } = prepared;
        created = { worktree, branch, defaultBranch, repository_default: repositoryDefault, repos, primary_worktree };
      } else created = await this.createWorktree(input, name, stoppedGroupLead || Boolean(predecessor), Boolean(restartAttempt && nativeRequired && choice !== 'terminal'));
      if (created.reused) {
        const leads = Object.values(this.sessions).filter(session => session.name !== name && session.role === 'lead'
          && session.thread_id === input.thread_id && session.worktree
          && this.checkoutKey(session.worktree) === this.checkoutKey(created.worktree));
        const prior = leads.find(session => session.created_worktree) || leads[0];
        if (prior) {
          if (!prior.created_worktree) {
            const previous = prior.created_worktree;
            prior.created_worktree = true;
            try { await this.persistSessions(); } catch (error) {
              if (previous === undefined) delete prior.created_worktree; else prior.created_worktree = previous;
              throw error;
            }
          }
          createdWorktree = false;
        }
      }
      // Later starts are sent each member's base, so the saved group carries it from the first.
      if (created.repos && input.multi_repo && !input.project_lead && !input.project_lead_helper) {
        input.multi_repo = { ...input.multi_repo, repos: input.multi_repo.repos.map(member => created.repos[member.alias]?.default_branch
          ? { ...member, default_branch: created.repos[member.alias].default_branch } : member) };
      }
      return await this.startIn(input, name, adapter, account, dir, options, createdWorktree, created, promptPath, rolePrompt, restartAttempt, prepared, stoppedGroupLead, predecessor?.name, choice);
    } catch (error) {
      if (input._multiTransaction && !this.sessions[name]) await this.rollbackMulti(input._multiTransaction);
      if (createdWorktree && created?.worktree && !created.reused && !prepared && !this.sessions[name] && !planning.isPlanning(input) && !input._multiTransaction && !this.nativeOwners?.reserved(name) && input.project_dir) {
        await this.inRepoQueue(input.project_dir, async () => {
          await commandAsync('git', ['-C', input.project_dir, 'worktree', 'remove', '--force', created.worktree]);
          if (created.created_branch && created.branch) await commandAsync('git', ['-C', input.project_dir, 'branch', '-D', created.branch]);
        }).catch(cleanup => this.log(cleanup));
      }
      if (planning.isPlanning(input) && !this.sessions[name]) {
        const owner = this.nativeOwners.owners.get(name);
        if (owner?.planningAttempt === input.attempt_id && owner.thread === input.thread_id)
          await this.nativeOwners.stop(owner.launch).catch(cleanup => this.log(cleanup));
        await this.removePlanningCheckout(name).catch(cleanup => this.log(cleanup));
      }
      const retired = planning.isPlanning(input) && this.isRetiredStart(name, input.thread_id, input.attempt_id);
      if (retired) throw Object.assign(new Error('planning start was retired'), { status: 409 });
      throw error;
    } finally {
      if (input._multiTransaction?.branch && input.role === 'worker') this.startingBranches.delete(input._multiTransaction.branch);
      delete input._multiTransaction;
      if (reserved) this.startingWorktrees.delete(reserved);
      if (created?.branch && input.role === 'worker') this.startingBranches.delete(created.branch);
    }
  }
  async settleStart(name, thread) {
    if (typeof name !== 'string' || !name.startsWith('wc-') || typeof thread !== 'string' || !thread) return { state: 'unknown' };
    const pending = this.startingNames.get(name);
    if (pending) {
      const meta = this.startingMeta.get(name);
      if (!meta || meta.thread_id !== thread || meta.role !== 'lead') return { state: 'unknown' };
      let timer;
      const finished = await Promise.race([
        pending.then(() => true, () => true),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), this.settleStartTimeoutMs || 10000); }),
      ]);
      clearTimeout(timer);
      if (!finished) return { state: 'unknown' };
    }
    const session = this.sessions[name];
    const owner = this.nativeOwners.owners.get(name);
    if (this.nativeOwners.invalid.has(require('../native/journal').digest(name))) return { state: 'unknown' };
    if (session) {
      if (session.name !== name || session.thread_id !== thread || session.role !== 'lead'
          || (owner && !this.nativeOwners.matches(owner, session))) return { state: 'unknown' };
      try {
        const deadline = Date.now() + (this.settleStopTimeoutMs ?? 4500);
        do {
          if (this.sessions[name] !== session || (owner && !this.nativeOwners.matches(this.nativeOwners.owners.get(name), session))) return { state: 'unknown' };
          const result = await this.stop(name);
          if (this.sessions[name] !== session) return { state: 'unknown' };
          if (result === undefined && session.status === 'stopped') {
            if (session.transport !== 'native') {
              const live = this.liveTmux();
              if (!live || live.has(name)) return { state: 'unknown' };
            }
            return { state: 'stopped' };
          }
          if (session.transport !== 'native' || Date.now() >= deadline) return { state: 'unknown' };
          await new Promise(resolve => setTimeout(resolve, Math.min(50, Math.max(0, deadline - Date.now()))));
        } while (Date.now() < deadline);
        return { state: 'unknown' };
      } catch { return { state: 'unknown' }; }
    }
    if (owner) {
      if (owner.launch?.name !== name || owner.thread !== thread || owner.role !== 'lead') return { state: 'unknown' };
      const launch = owner.launch;
      try {
        const deadline = Date.now() + (this.settleStopTimeoutMs ?? 4500);
        do {
          if (this.sessions[name] || this.nativeOwners.owners.get(name)?.launch !== launch) return { state: 'unknown' };
          const stopped = await this.nativeOwners.stop(launch);
          if (this.sessions[name] || this.nativeOwners.owners.get(name)?.launch !== launch) return { state: 'unknown' };
          if (stopped) return { state: 'stopped' };
          if (Date.now() >= deadline) return { state: 'unknown' };
          await new Promise(resolve => setTimeout(resolve, Math.min(50, Math.max(0, deadline - Date.now()))));
        } while (Date.now() < deadline);
        return { state: 'unknown' };
      } catch { return { state: 'unknown' }; }
    }
    return { state: 'absent' };
  }
}
module.exports = { StartMethods };
