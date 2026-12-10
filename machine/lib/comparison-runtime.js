'use strict';

const path = require('node:path');
const { isDeepStrictEqual: equal } = require('node:util');
const { createComparisonJournal } = require('./comparison-custody');
const { createComparisonService } = require('./comparison-service');
const { normalizeActiveAgent, resolveReport, resolveCohort, omittedSlot } = require('./comparison-authority');
const { checkpointProof } = require('./comparison-worker-results');
const { readCaptures } = require('./upload-scope');

const fail = () => { throw Object.assign(new Error('comparison request refused'), { status: 403 }); };
const exact = (value, fields) => value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === fields.length && fields.every(k => typeof value[k] === 'string' && value[k].length > 0 && value[k].length <= 128 && !/[\x00-\x1f\x7f]/.test(value[k]));

function createComparisonRuntime(service, { requestJson, commandAsync, hubHeader }) {
  const sessions = () => Object.values(service.sessions);
  const active = s => {
    const a = normalizeActiveAgent(s, sessions());
    const live = service.liveTmux();
    if (!live || !live.has(s.name) || !service.hasManagedLaunch(s)) fail();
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
    const peers = sessions().filter(p => p.role === 'verifier' && p.thread_id === s.thread_id && p.started_by === s.started_by && p.started_by_instance === s.started_by_instance && equal(p.comparison_build, s.comparison_build) && p.comparison_report?.round_id === b.round_id);
    if (omittedSlot(peers, s, b.slot)) fail();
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
  let adapter;
  const journal = createComparisonJournal({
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
    agent: async s => active(s), currentAgent: async a => { try { return equal(active(service.sessions[a.session]), a); } catch { return false; } },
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
  return {
    journal, wake,
    holdsAttempt: s => journal.holdsAttempt({ thread_id: s.thread_id, local_run_id: s.comparison_build?.run_id, reporter: s.name, attempt: s.attempt_id }),
    intake: async (s, body) => {
      const result = await service.withThreadLock(s.thread_id, () => adapter.intake(s, body));
      wake();
      const entries = (body.entries || []).filter(entry => entry?.id && Object.hasOwn(entry, 'mockup')).map(({ id, mockup }) => ({ id, mockup }));
      if (!entries.length) return result;
      try {
        if (service.config.hub_url) {
          const check = await requestJson(`${service.config.hub_url.replace(/\/$/, '')}/api/machine/comparison-check`, 'POST', { [hubHeader]: await service.secret() }, {
            thread_id: s.thread_id, local_run_id: s.comparison_build.run_id, sharing_session: s.name, result_id: result.result_id, entries,
          });
          const body = check.status === 200 ? JSON.parse(check.body) : null;
          if (body && Array.isArray(body.entries) && body.entries.length === entries.length) {
            const states = ['withdrawn', 'available', 'unavailable', 'retryable', 'refused'];
            if (body.entries.every((entry, i) => entry.id === entries[i].id && states.includes(entry.state))) return { ...result, pairs: body.entries.map(({ id, state }) => ({ id, state })) };
          }
        }
      } catch { /* Pair preflight is optional and cannot revoke preparation. */ }
      return { ...result, pairs: entries.map(({ id }) => ({ id, state: 'retryable' })) };
    },
    status: (s, body) => adapter.status(s, body),
    publish: async (s, body) => { const result = await service.withThreadLock(s.thread_id, () => { if (service.closingThreads.has(s.thread_id) || service.archivingThreads.has(s.thread_id) || service.archivedThreads.has(s.thread_id)) fail(); return adapter.publish(s, body); }); wake(); return result; },
    checkpoint: body => { if (!exact(body, ['thread_id', 'local_run_id', 'checkpoint_id', 'result_id'])) fail(); return checkpointProof(journal, body); },
    verifierReport: async body => {
      if (!body || Object.keys(body).sort().join(',') !== 'attempt_id,local_run_id,report_text,result_id,session,thread_id' || typeof body.report_text !== 'string' || Buffer.byteLength(body.report_text) > 128 * 1024 || !exact(Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'report_text')), ['thread_id', 'local_run_id', 'session', 'attempt_id', 'result_id'])) fail();
      const s = reporter(body); const scope = scopeFor(s); selected(s);
      const state = await journal.status();
      if (state.abandoned_attempts.includes(JSON.stringify([scope.thread_id, scope.local_run_id, scope.reporter, scope.attempt]))) fail();
      const receipt = await journal.intakeVerifier({ scope, hiddenResultId: body.result_id, reportText: body.report_text });
      if (receipt.disposition === 'abandoned') fail();
      wake(); return { accepted: true, result_id: body.result_id };
    },
    abandon: async body => { if (!exact(body, ['thread_id', 'local_run_id', 'session', 'attempt_id', 'round_id'])) fail(); const s = reporter(body); const scope = scopeFor(s); if (scope.round_id !== body.round_id) fail(); const result = await journal.abandonAttempt({ scope }); wake(); return result; },
    omit: async body => {
      if (body?.slot !== 2 || !exact(Object.fromEntries(Object.entries(body).filter(([key]) => key !== 'slot')), ['thread_id', 'local_run_id', 'session', 'attempt_id', 'round_id'])) fail();
      return service.withThreadLock(body.thread_id, async () => {
        const anchor = reporter(body);
        const parent = service.sessions[anchor.started_by];
        active(parent);
        if (service.closingThreads.has(body.thread_id) || service.archivingThreads.has(body.thread_id) || service.archivedThreads.has(body.thread_id)) fail();
        const binding = anchor.comparison_report;
        if (binding.slot !== 1 || binding.slot_count !== 2 || binding.round_id !== body.round_id) fail();
        const receipt = { ...body, omitted: true };
        if (anchor.comparison_omission) {
          if (!equal(anchor.comparison_omission, receipt)) fail();
          return receipt;
        }
        selected(anchor);
        const sameSlot = child => child.role === 'verifier' && child.thread_id === anchor.thread_id && child.started_by_instance === anchor.started_by_instance
          && equal(child.comparison_build, anchor.comparison_build) && child.comparison_report?.round_id === body.round_id && child.comparison_report?.slot === 2;
        const checkChildren = () => {
          const live = service.liveTmux();
          const children = sessions().filter(sameSlot);
          if (!live || [...service.startingMeta.values()].some(sameSlot) || children.some(child => child.status !== 'stopped' || live.has(child.name))) fail();
          return children;
        };
        const state = await journal.status();
        if (state.checkpoints.some(checkpoint => checkpoint.scope.thread_id === body.thread_id && checkpoint.scope.local_run_id === body.local_run_id && checkpoint.scope.cohort_id === body.round_id)) fail();
        const children = checkChildren();
        for (const child of children) await journal.abandonAttempt({ scope: scopeFor(child) });
        if (reporter(body) !== anchor || !equal(checkChildren(), children)) fail();
        active(parent);
        anchor.comparison_omission = receipt;
        await service.persistSessions();
        wake();
        return receipt;
      });
    },
    heads: async body => {
      if (!exact(body, ['thread_id', 'local_run_id', 'session', 'attempt_id'])) fail();
      const s = service.sessions[body.session]; const a = active(s);
      if (a.thread_id !== body.thread_id || a.local_run_id !== body.local_run_id || a.attempt !== body.attempt_id) fail();
      const head = async repo => { if (typeof repo !== 'string' || !path.isAbsolute(repo)) fail(); const r = await commandAsync('git', ['-C', repo, 'rev-parse', '--verify', 'HEAD^{commit}'], { timeout: 15000 }); const sha = r.stdout.trim(); if (!r.ok || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)) fail(); return sha; };
      if (!s.repos) return { revision: await head(s.worktree) };
      const revision = {}; for (const [alias, repo] of Object.entries(s.repos)) revision[alias] = await head(repo.worktree);
      if (!Object.keys(revision).length) fail(); return { revision };
    }
  };
}
module.exports = { createComparisonRuntime };
