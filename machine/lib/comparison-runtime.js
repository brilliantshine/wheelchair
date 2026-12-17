'use strict';

const path = require('node:path');
const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const gitFile = promisify(execFile);
const { planState } = require('./plan-revision');
const { parseTasks } = require('./build-progress');
const { isDeepStrictEqual: equal } = require('node:util');
const { createComparisonJournal } = require('./comparison-custody');
const { createComparisonService } = require('./comparison-service');
const { normalizeActiveAgent, resolveReport, resolveCohort } = require('./comparison-authority');
const { checkpointProof } = require('./comparison-worker-results');
const { readCaptures } = require('./upload-scope');
const { createVerifierRecoveryCustody } = require('./verifier-recovery-custody');

const fail = () => { throw Object.assign(new Error('comparison request refused'), { status: 403 }); };
const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === fields.length && fields.every(k => typeof value[k] === 'string' && value[k].length > 0 && value[k].length <= 128 && !/[\x00-\x1f\x7f]/.test(value[k]));

function createComparisonRuntime(service, { requestJson, commandAsync, hubHeader }) {
  const sessions = () => Object.values(service.sessions);
  const active = async s => {
    const a = normalizeActiveAgent(s, sessions());
    if (s.transport === 'native') {
      if (!await require('./native/build').alive(service, s) || !equal(normalizeActiveAgent(s, sessions()), a)) fail();
      return a;
    }
    const live = service.liveTmux();
    if (!live || !live.has(s.name) || !service.comparisonPaneMatches(s)) fail();
    return a;
  };
  const reporter = input => {
    const s = service.sessions[input.session];
    if (!s || s.role !== 'verifier' || s.thread_id !== input.thread_id || s.attempt_id !== input.attempt_id || !s.session_instance || s.recovered || s.comparison_launch !== 'started' || s.comparison_build?.mode !== 'comparison' || s.comparison_build.run_id !== input.local_run_id || !s.comparison_report || !s.started_by_instance) fail();
    const parent = service.sessions[s.started_by];
    if (!parent || parent.session_instance !== s.started_by_instance || parent.thread_id !== s.thread_id || !equal(parent.comparison_build, s.comparison_build)) fail();
    return s;
  };
  const scopeFor = s => {
    const b = s.comparison_report;
    if (typeof b.round_id !== 'string' || !b.round_id || !Number.isSafeInteger(b.slot) || b.slot < 1 || !Number.isSafeInteger(b.pass) || b.pass < 1 || !Number.isSafeInteger(b.slot_count) || b.slot_count < 1 || b.slot_count > 2 || b.slot > b.slot_count) fail();
    return { thread_id: s.thread_id, local_run_id: s.comparison_build.run_id, reporter: s.name, attempt: s.attempt_id, started_by: s.started_by, build: structuredClone(s.comparison_build), revision: structuredClone(b.revision), round_id: b.round_id, slot: b.slot, pass: b.pass, ...(b.replaces === undefined ? {} : { replaces: b.replaces }) };
  };
  const selected = s => {
    const b = s.comparison_report;
    const peers = sessions().filter(p => p.role === 'verifier' && !['refused', 'retired'].includes(p.verifier_replacement?.launch)
      && p.thread_id === s.thread_id && p.started_by === s.started_by && p.started_by_instance === s.started_by_instance && equal(p.comparison_build, s.comparison_build) && p.comparison_report?.round_id === b.round_id);
    if (peers.some(p => p.comparison_report.pass !== b.pass || p.comparison_report.slot_count !== b.slot_count || !equal(p.comparison_report.revision, b.revision))) fail();
    const group = peers.filter(p => p.comparison_report.slot === b.slot);
    const roots = group.filter(p => p.comparison_report.replaces === undefined);
    if (roots.length !== 1) fail();
    let current = roots[0]; const seen = new Set([current.name]);
    while (true) {
      const children = group.filter(p => p.comparison_report.replaces === current.name);
      if (children.length > 1) fail();
      if (!children.length) break;
      const next = children[0];
      if (seen.has(next.name) || !Number.isFinite(Date.parse(current.created_at)) || Date.parse(next.created_at) <= Date.parse(current.created_at)) fail();
      seen.add(next.name); current = next;
    }
    if (seen.size !== group.length || current !== s) fail();
  };
  function recoverySession(thread, binding) {
    if (!binding || typeof binding !== 'object' || Array.isArray(binding) || Object.keys(binding).sort().join(',') !== 'approval_id,attempt_id,pass,reporter,revision,role,round_id,run_id,slot,started_by') fail();
    const s = reporter({ thread_id: thread, session: binding.reporter, attempt_id: binding.attempt_id, local_run_id: binding.run_id });
    const scope = scopeFor(s);
    const expected = { run_id: scope.local_run_id, approval_id: scope.build.approval_id, role: 'verifier', reporter: scope.reporter, attempt_id: scope.attempt, started_by: scope.started_by, revision: scope.revision, round_id: scope.round_id, slot: scope.slot, pass: scope.pass };
    if (!equal(expected, binding)) fail();
    return s;
  }
  const custody = createVerifierRecoveryCustody(service, { validate: recoverySession });
  let adapter;
  const journal = createComparisonJournal({
    now: () => (typeof service.orderTime === 'function' ? service.orderTime() : Date.now()),
    journalPath: path.join(service.stateDir, 'comparisons', 'journal.json'), uploadsDir: path.join(service.stateDir, 'uploads'),
    openSource: (scope, source) => adapter.open(scope, source),
    cleanup: { check: (...args) => service.comparisonCleanup().check(...args), remove: (...args) => service.comparisonCleanup().remove(...args) },
    withUpload: (thread, fn) => service.withThreadLock(thread, async () => {
      if (service.closingThreads.has(thread) || service.archivingThreads.has(thread) || service.archivedThreads.has(thread)) throw Object.assign(new Error('thread is not writable'), { status: 409 });
      return fn();
    }),
    relay: async sealed => {
      if (!service.config.hub_url) throw new Error('hub unavailable');
      const response = await requestJson(`${service.config.hub_url.replace(/\/$/, '')}/api/machine/comparisons`, 'POST', { [hubHeader]: await service.secret() }, sealed, 30000, true);
      let body; try { body = JSON.parse(response.body); } catch { throw new Error('invalid hub response'); }
      if (response.status >= 200 && response.status < 300) return body;
      if (([400, 403, 422].includes(response.status) || (response.status === 409 && body.error === 'comparison replay conflicts')) && typeof body.error === 'string' && body.error.length > 0) return { ok: false, permanent: true, error: body.error };
      throw new Error('hub unavailable');
    }
  });
  const authority = {
    agent: async s => active(s), currentAgent: async a => { try { return equal(await active(service.sessions[a.session]), a); } catch { return false; } },
    report: async (a, id) => resolveReport(service.sessions[a.session], id, sessions(), await journal.status()),
    cohort: async (a, id) => resolveCohort(service.sessions[a.session], id, sessions(), await journal.status()),
    reportMatches: async (m, c) => { try { const s = service.sessions[m.scope.reporter]; const parent = service.sessions[s?.started_by]; if (!s || !parent || s.started_by_instance !== parent.session_instance) return false; const found = resolveReport(parent, m.result_id, sessions(), await journal.status()); return equal(found, m) && (!c || c.members.some(x => equal(x, m))); } catch { return false; } },
    sourceScope: async scope => {
      try {
      const s = service.sessions[scope.reporter];
      if (!s || !['worker', 'verifier'].includes(s.role) || s.thread_id !== scope.thread_id || s.attempt_id !== scope.attempt || !s.session_instance || s.comparison_build?.run_id !== scope.local_run_id || !equal(s.comparison_build, scope.build) || s.started_by !== scope.started_by || !s.comparison_report) fail();
      if (s.role === 'verifier' && !equal(scopeFor(s), scope)) fail();
      if (s.role === 'worker' && (s.comparison_report.task !== scope.task || s.comparison_report.acceptance_id !== scope.acceptance_id)) fail();
      if (scope.reporter_instance !== undefined && scope.reporter_instance !== s.session_instance) fail();
      if (scope.started_by_instance !== undefined && scope.started_by_instance !== s.started_by_instance) fail();
      const roots = [s.worktree, ...Object.values(s.repos || {}).map(r => r.worktree), service.tmpCleanup.sessionDir(s.name)].filter(p => typeof p === 'string' && path.isAbsolute(p));
      // Coordinators can deliberately share captures with a restricted verifier.
      // Only the exact parent instance and the pinned revision grant this directory.
      const parent = service.sessions[s.started_by];
      if (s.transport === 'native' && s.role === 'verifier' && parent?.transport === 'native'
          && parent.role === 'sub-lead' && parent.thread_id === s.thread_id && parent.session_instance === s.started_by_instance
          && equal(parent.comparison_build, s.comparison_build) && typeof scope.revision === 'string'
          && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(scope.revision)) {
        const tmp = service.tmpCleanup.sessionDir(parent.name);
        if (tmp) {
          const shared = path.join(tmp, 'wheelchair-comparisons', scope.revision);
          const actual = await fs.realpath(shared).catch(() => null);
          if (actual && actual === path.join(await fs.realpath(tmp), 'wheelchair-comparisons', scope.revision)) roots.push(shared);
        }
      }
      const captures = readCaptures(service.stateDir, s);
      return { sessionRoots: roots, allowedRoots: roots, allowedPaths: captures.map(c => c.path), capturePaths: captures.map(c => c.path), captureRecords: captures, protectedSources: [], credentialPaths: service.uploadCredentialPaths() };
      } catch (error) { if (error.status === 403) throw Object.assign(new Error('source refused'), { status: 422 }); throw error; }
    }
  };
  adapter = createComparisonService({ journal, authority, service });
  let scheduled = false;
  const wake = () => {
    if (scheduled) return;
    scheduled = true;
    setImmediate(async () => {
      try {
        await journal.reconcile();
        await service.comparisonCleanup().reconcile();
      } catch (error) { service.log(error); }
      finally { scheduled = false; }
    });
  };
  async function checkPairs(s, resultId, entries) {
    try {
      if (service.config.hub_url) {
        const check = await requestJson(`${service.config.hub_url.replace(/\/$/, '')}/api/machine/comparison-check`, 'POST', { [hubHeader]: await service.secret() }, {
          thread_id: s.thread_id, local_run_id: s.comparison_build.run_id, sharing_session: s.name, result_id: resultId, entries,
        });
        const body = check.status === 200 ? JSON.parse(check.body) : null;
        if (body && Array.isArray(body.entries) && body.entries.length === entries.length) {
          const states = ['withdrawn', 'available', 'unavailable', 'retryable', 'refused'];
          if (body.entries.every((entry, i) => entry.id === entries[i].id && states.includes(entry.state))) return body.entries.map(({ id, state, member_id }) => ({
            id, state, ...(typeof member_id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(member_id) ? { member_id } : {}),
          }));
        }
      }
    } catch { /* Refuse publication until the hub can verify the pair. */ }
    return entries.map(({ id }) => ({ id, state: 'retryable' }));
  }
  async function openRepair(s, sourcePath) {
    const roots = [s.worktree, ...Object.values(s.repos || {}).map(r => r.worktree), service.tmpCleanup.sessionDir(s.name)]
      .filter(p => typeof p === 'string' && path.isAbsolute(p));
    const { handle } = await require('./upload-source').openUploadSource({
      sourcePath, stateDir: service.stateDir, sessionRoots: roots, allowedRoots: roots,
      credentialPaths: [service.config.secret_file, ...service.uploadCredentialPaths()].filter(Boolean), image: true,
    });
    return handle;
  }
  return {
    journal, wake,
    recoverySession,
    recoveryCustodyReceipt: (thread, binding) => custody.receipt(thread, binding, recoverySession(thread, binding)),
    pendingRecovery: thread => custody.pending(thread),
    recovery: async body => {
      if (!body || Object.keys(body).sort().join(',') !== 'action,binding,thread_id' || body.action !== 'preserve' || typeof body.thread_id !== 'string' || !body.thread_id) fail();
      return custody.preserve(body.thread_id, body.binding);
    },
    holdsAttempt: s => journal.holdsAttempt({ thread_id: s.thread_id, local_run_id: s.comparison_build?.run_id, reporter: s.name, attempt: s.attempt_id }),
    intake: async (s, body) => {
      const result = await service.withThreadLock(s.thread_id, () => {
        if (service.closingThreads.has(s.thread_id) || service.archiveFenced(s.thread_id)) fail();
        return adapter.intake(s, body, s.transport === 'native' ? filename => openRepair(s, filename) : undefined);
      });
      wake();
      const entries = (body.entries || []).filter(entry => entry?.id && Object.hasOwn(entry, 'mockup')).map(({ id, mockup }) => ({ id, mockup }));
      if (!entries.length) return result;
      return { ...result, pairs: await checkPairs(s, result.result_id, entries) };
    },
    status: (s, body) => adapter.status(s, body),
    publish: async (s, body) => {
      try {
        return await service.withThreadLock(s.thread_id, () => {
          if (service.closingThreads.has(s.thread_id) || service.archiveFenced(s.thread_id)) fail();
          return adapter.publish(s, body, s.transport === 'native' ? (id, entries) => checkPairs(s, id, entries) : undefined);
        });
      } finally { wake(); }
    },
    checkpoint: body => { if (!exact(body, ['thread_id', 'local_run_id', 'checkpoint_id', 'result_id'])) fail(); return checkpointProof(journal, body); },
    verifierReport: async body => {
      if (!body || (body.history_only !== undefined && body.history_only !== true) || Object.keys(body).filter(k => k !== 'history_only').sort().join(',') !== 'attempt_id,local_run_id,report_text,result_id,session,thread_id' || typeof body.report_text !== 'string' || Buffer.byteLength(body.report_text) > 128 * 1024 || !exact(Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'report_text' && k !== 'history_only')), ['thread_id', 'local_run_id', 'session', 'attempt_id', 'result_id'])) fail();
      const s = reporter(body); const scope = scopeFor(s); selected(s);
      if (s.transport === 'native') {
        const original = require('./native/build').verifierReport(service, s);
        if (original.state !== 'found' || original.text !== body.report_text) fail();
      }
      const state = await journal.status();
      if (!body.history_only && state.abandoned_attempts.includes(JSON.stringify([scope.thread_id, scope.local_run_id, scope.reporter, scope.attempt]))) fail();
      if ((state.omissions || []).some(o => o && o.thread_id === scope.thread_id && o.local_run_id === scope.local_run_id && o.round_id === scope.round_id && o.slot === scope.slot)) fail();
      const receipt = await journal.intakeVerifier({ scope, hiddenResultId: body.result_id, reportText: body.report_text, historyOnly: body.history_only === true });
      if (receipt.disposition === 'abandoned' && !body.history_only) fail();
      wake(); return { accepted: true, result_id: body.result_id };
    },
    abandon: async body => { if (!exact(body, ['thread_id', 'local_run_id', 'session', 'attempt_id', 'round_id'])) fail(); const s = reporter(body); const scope = scopeFor(s); if (scope.round_id !== body.round_id) fail(); const result = await journal.abandonAttempt({ scope }); wake(); return result; },
    omit: async body => {
      if (!body || typeof body !== 'object' || Array.isArray(body) || !exact(Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'slot')), ['thread_id', 'local_run_id', 'session', 'attempt_id', 'round_id']) || body.slot !== 2) fail();
      return service.withThreadLock(body.thread_id, async () => {
        if (service.closingThreads?.has(body.thread_id) || service.archivingThreads?.has(body.thread_id) || service.archivedThreads?.has(body.thread_id)) throw Object.assign(new Error('thread is not writable'), { status: 409 });
        const s1 = reporter(body);
        const scope1 = scopeFor(s1);
        if (scope1.round_id !== body.round_id || scope1.slot !== 1 || s1.comparison_report.slot_count !== 2) fail();
        const parent = service.sessions[s1.started_by];
        const agent = await active(parent);
        if ([...(service.startingMeta?.values() || [])].some(m => m && m.role === 'verifier' && m.thread_id === body.thread_id && m.started_by === parent.name && m.started_by_instance === parent.session_instance && equal(m.comparison_build, agent.build) && m.comparison_report?.round_id === body.round_id && m.comparison_report?.slot === 2)) fail();
        if (sessions().some(s => s !== s1 && s.thread_id === body.thread_id && s.started_by === parent.name && equal(s.comparison_build, agent.build) && s.comparison_omission?.round_id === body.round_id)) fail();
        const live = service.liveTmux();
        if (!live) fail();
        const slot2 = sessions().filter(p => p.role === 'verifier' && p.thread_id === body.thread_id && p.started_by === parent.name && p.started_by_instance === parent.session_instance && equal(p.comparison_build, agent.build) && p.comparison_report?.round_id === body.round_id && p.comparison_report?.slot === 2);
        for (const s2 of slot2) {
          if (['prepared', 'starting'].includes(s2.comparison_launch)) fail();
          if (s2.transport === 'native' && !service.nativeOwners.confirmedVerifierExit(s2)) fail();
          if (s2.status !== 'stopped' || s2.stopped === false || s2.archived_pending || live.has(s2.name)) fail();
        }
        const state = await journal.status();
        const existing = (state.omissions || []).find(o => o && o.thread_id === body.thread_id && o.local_run_id === body.local_run_id && o.round_id === body.round_id && o.slot === 2);
        if (!existing) selected(s1);
        const abandonedAttempts = [];
        for (const s2 of slot2) {
          const scope2 = scopeFor(s2);
          if (scope2.pass !== scope1.pass || s2.comparison_report.slot_count !== 2 || !equal(scope2.revision, scope1.revision)) fail();
          await journal.abandonAttempt({ scope: scope2 });
          abandonedAttempts.push({ reporter: scope2.reporter, attempt: scope2.attempt });
        }
        abandonedAttempts.sort((a, b) => a.reporter.localeCompare(b.reporter) || a.attempt.localeCompare(b.attempt));
        const input = {
          thread_id: body.thread_id, local_run_id: body.local_run_id, round_id: body.round_id,
          slot: 2, slot_count: 2, session: s1.name, attempt_id: s1.attempt_id,
          starter: agent.session, starter_attempt: agent.attempt, build: agent.build,
          abandoned_attempts: abandonedAttempts,
        };
        let reply;
        try {
          reply = await journal.omitSlot(input);
        } catch (error) {
          if (/conflict|checkpointed|abandoned|invalid/.test(error?.message || '')) throw Object.assign(new Error(error.message), { status: 409 });
          throw error;
        }
        const omission = {
          round_id: body.round_id, slot: 2, slot_count: 2,
          session: s1.name, attempt_id: s1.attempt_id,
          starter: agent.session, starter_attempt: agent.attempt,
          build: structuredClone(agent.build), abandoned_attempts: abandonedAttempts,
        };
        if (!equal(s1.comparison_omission, omission)) {
          if (s1.comparison_omission) throw Object.assign(new Error('comparison omission conflict'), { status: 409 });
          s1.comparison_omission = omission;
          await service.persistSessions?.();
        }
        wake();
        return reply;
      });
    },
    repairTask: async body => {
      const refuse = () => { throw Object.assign(new Error('repair task refused'), { status: 409 }); };
      const unavailable = () => { throw Object.assign(new Error('repair evidence unavailable'), { status: 503 }); };
      if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).sort().join(',') !== 'build,slug,starter,starter_attempt,task,thread_id' || !['thread_id', 'starter', 'starter_attempt', 'task'].every(k => typeof body[k] === 'string' && body[k].length > 0 && body[k].length <= 128 && !/[\x00-\x1f\x7f]/.test(body[k])) || typeof body.slug !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,79}$/.test(body.slug) || body.slug.includes('..')) refuse();
      const checkStarter = async () => {
        const s = service.sessions[body.starter];
        let a;
        try { a = normalizeActiveAgent(s, sessions()); } catch { refuse(); }
        if (a.thread_id !== body.thread_id || a.attempt !== body.starter_attempt || !equal(a.build, body.build)) refuse();
        if (s.transport === 'native') {
          if (!await require('./native/build').alive(service, s)) unavailable();
          return s;
        }
        let live;
        try { live = service.liveTmux(); } catch { unavailable(); }
        if (!live) unavailable();
        if (!live.has(s.name) || !service.comparisonPaneMatches(s)) refuse();
        return s;
      };
      const s = await checkStarter();
      const root = s.primary_worktree || s.worktree;
      if (typeof root !== 'string' || !path.isAbsolute(root) || (s.repos && !Object.values(s.repos).some(r => r.worktree === root))) refuse();
      const file = `docs/plans/${body.slug}/PLAN.md`;
      const deadline = Date.now() + 8000;
      const git = async (...args) => {
        const timeout = deadline - Date.now();
        if (timeout <= 0) unavailable();
        try { return (await gitFile('git', ['-C', root, ...args], { timeout, maxBuffer: 2 * 1024 * 1024 + 1024 })).stdout; }
        catch { return unavailable(); }
      };
      let actualRoot;
      try { actualRoot = await fs.realpath(root); } catch { unavailable(); }
      let top;
      try { top = await fs.realpath((await git('rev-parse', '--show-toplevel')).trim()); } catch { unavailable(); }
      if (top !== actualRoot) unavailable();
      const head = (await git('rev-parse', '--verify', 'HEAD^{commit}')).trim();
      if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head)) unavailable();
      const entry = await git('ls-tree', '-z', head, '--', file);
      const match = /^100(?:644|755) blob ([a-f0-9]{40,64})\t([^\0]+)\0$/.exec(entry);
      if (!match || match[2] !== file) refuse();
      const size = Number((await git('cat-file', '-s', match[1])).trim());
      if (!Number.isSafeInteger(size) || size < 0 || size > 2 * 1024 * 1024) refuse();
      const content = await git('cat-file', 'blob', match[1]);
      const dirty = await git('status', '--porcelain', '--untracked-files=all', '--', file);
      if (dirty) refuse();
      const statuses = [...content.matchAll(/^status:[ \t]*([^\r\n]*)/gm)];
      if (statuses.length !== 1 || statuses[0][1].trim() !== 'verifying') refuse();
      const tasks = parseTasks(content);
      const task = tasks?.find(t => t.id === body.task);
      if (!task || !['pending', 'in_progress'].includes(task.status)) refuse();
      const state = await planState(async (...args) => args[0] === 'show' ? content : git(...args), head, body.slug);
      if (state.head !== head || !state.revision) refuse();
      if ((await git('rev-parse', '--verify', 'HEAD^{commit}')).trim() !== head) unavailable();
      if (await git('status', '--porcelain', '--untracked-files=all', '--', file)) refuse();
      await checkStarter();
      return { head, revision: state.revision, status: 'verifying', task: body.task, task_status: task.status };
    },
    heads: async body => {
      if (!exact(body, ['thread_id', 'local_run_id', 'session', 'attempt_id'])) fail();
      const s = service.sessions[body.session]; const a = await active(s);
      if (a.thread_id !== body.thread_id || a.local_run_id !== body.local_run_id || a.attempt !== body.attempt_id) fail();
      const head = async repo => { if (typeof repo !== 'string' || !path.isAbsolute(repo)) fail(); const r = await commandAsync('git', ['-C', repo, 'rev-parse', '--verify', 'HEAD^{commit}'], { timeout: 15000 }); const sha = r.stdout.trim(); if (!r.ok || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)) fail(); return sha; };
      if (!s.repos) return { revision: await head(s.worktree) };
      const revision = {}; for (const [alias, repo] of Object.entries(s.repos)) revision[alias] = await head(repo.worktree);
      if (!Object.keys(revision).length) fail(); return { revision };
    }
  };
}
module.exports = { createComparisonRuntime };
