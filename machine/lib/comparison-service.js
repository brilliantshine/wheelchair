'use strict';

// All authority methods resolve machine-owned, authenticated records. None of the
// scope, roster, selected report, or source policy is taken from an agent body.
const { isDeepStrictEqual } = require('node:util');
const { openUploadSource } = require('./upload-source');
const clone = value => structuredClone(value);
const fail = () => { throw Object.assign(new Error('comparison request refused'), { status: 403 }); };
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => object(value) && Object.keys(value).every(k => allowed.includes(k));
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\x00-\x1f\x7f]/.test(value);
const text = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value) && !/(?:\b(?:bearer|token|secret|password|api[_ -]?key)\b|(?:^|\s)(?:\/|~\/|[A-Za-z]:\\))/i.test(value);
const sha = value => typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
const revision = value => sha(value) || (object(value) && Object.keys(value).length > 0 && Object.entries(value).every(([alias, hash]) => id(alias) && sha(hash)));
const build = value => keys(value, ['run_id', 'approval_id', 'mode']) && id(value.run_id) && id(value.approval_id) && value.mode === 'comparison';
const eq = isDeepStrictEqual;
const has = (obj, key) => Object.hasOwn(obj, key);
const validMockup = value => {
  if (value === null) return true;
  if (!object(value)) return false;
  if (keys(value, ['member_id']) && id(value.member_id)) return true;
  if (keys(value, ['unavailable']) && text(value.unavailable, 512)) return true;
  const name = has(value, 'artifact') ? 'artifact' : 'graph';
  return keys(value, [name, 'width', 'height']) && typeof value[name] === 'string' && value[name].length > 0 && value[name].length <= 512 && !/[\\\x00-\x1f\x7f]/.test(value[name]) && value[name].split('/').every(p => p && p !== '.' && p !== '..') && [value.width, value.height].every(n => Number.isInteger(n) && n >= 200 && n <= 2560);
};
const choices = entries => {
  if (!Array.isArray(entries) || entries.length > 100) fail();
  const seen = new Set();
  for (const e of entries) {
    if (!keys(e, ['id', 'note', 'mockup']) || !id(e.id) || seen.has(e.id) || (has(e, 'note') && !text(e.note, 1000)) || (has(e, 'mockup') && !validMockup(e.mockup))) fail();
    seen.add(e.id);
  }
};

function createComparisonService({ journal, authority, service, openSource = openUploadSource }) {
  if (!journal || !authority || !service) throw new Error('comparison dependencies required');
  async function agent(token) {
    const a = await authority.agent(token);
    if (!a || a.role !== 'sub-lead' || a.purpose === 'planning' || a.planning || (a.purpose !== undefined && a.purpose !== 'build') || !a.active || a.ended || !id(a.thread_id) || !id(a.local_run_id) || !id(a.session) || !id(a.attempt) || !build(a.build) || a.build.run_id !== a.local_run_id || !await authority.currentAgent(a)) fail();
    return a;
  }
  function scopeValid(s, a, kind) {
    if (!s || s.thread_id !== a.thread_id || s.local_run_id !== a.local_run_id || !id(s.reporter) || !id(s.attempt) || !revision(s.revision) || !eq(s.build, a.build)) return false;
    if (kind === 'worker') return id(s.task) && id(s.acceptance_id) && typeof s.report_path === 'string' && s.report_path.length > 0;
    if (kind === 'verifier') return id(s.round_id) && Number.isSafeInteger(s.slot) && s.slot > 0 && Number.isSafeInteger(s.pass) && s.pass > 0 && (s.replaces === undefined || id(s.replaces));
    return false;
  }
  async function report(a, resultId) {
    const r = await authority.report(a, resultId);
    if (!r || r.result_id !== resultId || !scopeValid(r.scope, a, r.kind) || !await authority.reportMatches(r, null)) fail();
    return r;
  }
  async function roster(a, cohortId) {
    const c = await authority.cohort(a, cohortId);
    if (!c || c.id !== cohortId || c.thread_id !== a.thread_id || c.local_run_id !== a.local_run_id || !eq(c.build, a.build) || !c.sealed || !Array.isArray(c.members) || !c.members.length || c.members.length > 100 || !['worker', 'verifier'].includes(c.kind) || (c.kind === 'worker' && c.members.length !== 1)) fail();
    const seen = new Set(), slots = new Set();
    for (const m of c.members) {
      const s = m.scope;
      if (!id(m.result_id) || seen.has(m.result_id) || !scopeValid(s, a, c.kind) || (c.kind === 'verifier' && (s.round_id !== c.round_id || s.pass !== c.pass || !eq(s.revision, c.revision) || slots.has(s.slot))) || !await authority.reportMatches(m, c)) fail();
      seen.add(m.result_id); slots.add(s.slot);
    }
    return c;
  }
  async function storedReport(a, resultId, state) {
    const authorized = await report(a, resultId);
    const stored = state.reports.find(r => r.result_id === resultId);
    if (!stored || !eq(stored.scope, authorized.scope)) fail();
    return stored;
  }
  async function publish(token, body, checkPairs) {
    const a = await agent(token);
    if (!keys(body, ['checkpoint_id', 'cohort_id', 'reports']) || !id(body.checkpoint_id) || !id(body.cohort_id) || !Array.isArray(body.reports)) fail();
    const c = await roster(a, body.cohort_id);
    if (body.reports.length !== c.members.length) fail();
    const state = await journal.status();
    const reports = body.reports.map((r, i) => {
      if (!keys(r, ['result_id', 'summary', 'entries']) || r.result_id !== c.members[i].result_id || (has(r, 'summary') && !text(r.summary, 2000))) fail();
      const stored = state.reports.find(x => x.result_id === r.result_id);
      if (!stored || !eq(stored.scope, c.members[i].scope) || !Array.isArray(stored.entries)) fail();
      choices(r.entries || []);
      const prepared = stored.preparation?.entries || [];
      choices(prepared);
      const merged = new Map(prepared.map(e => [e.id, clone(e)]));
      for (const e of r.entries || []) merged.set(e.id, { ...(merged.get(e.id) || {}), ...clone(e) });
      const notes = new Map(), mockups = new Map();
      for (const e of merged.values()) {
        if (!stored.entries.some(item => item.entry?.id === e.id)) fail();
        if (has(e, 'note')) notes.set(e.id, e.note);
        if (has(e, 'mockup')) mockups.set(e.id, clone(e.mockup));
      }
      return { result_id: r.result_id, disposition: stored.entries.length ? 'publish' : 'no_evidence', ...(has(r, 'summary') ? { summary: r.summary } : {}), notes: Object.fromEntries(notes), mockups: Object.fromEntries(mockups) };
    });
    if (checkPairs) {
      for (const choice of reports) {
        const stored = state.reports.find(r => r.result_id === choice.result_id);
        if (stored.checkpoint_id) continue;
        if (stored.malformed && stored.disposition === 'undetermined')
          throw Object.assign(Error('Invalid comparison report for ' + choice.result_id
            + '. Supply the corrected entry list with card.js intake-comparisons before publishing.'), { status: 422 });
        if (!stored.entries.length) continue;
        const pairs = [], problems = [];
        for (const { entry, state } of stored.entries) {
          if (state !== 'ready') problems.push(entry.id + (state === 'pending' ? ' (copy pending)' : ' (missing screenshot)'));
          const override = has(choice.mockups, entry.id);
          const mockup = override ? choice.mockups[entry.id] : entry.mockup;
          if (mockup) pairs.push({ id: entry.id, mockup, ...(!override && entry.mockup_hint ? { hint: entry.mockup_hint } : {}) });
        }
        const resolved = [];
        if (pairs.length) {
          const checked = await checkPairs(choice.result_id, pairs);
          for (const row of checked) {
            if (row.state !== 'available') problems.push(row.id + ' (mockup ' + row.state + ')');
            else if (row.member_id) resolved.push({ id: row.id, mockup: { member_id: row.member_id } });
          }
        }
        if (problems.length) throw Object.assign(Error('Comparison not published for ' + choice.result_id + ': ' + problems.join(', ')
          + '. Retry pending copies. For missing images use card.js intake-comparisons with {result_id,entries:[{id,screenshot:{path}}]} from your own session TMPDIR or worktree. Correct mockups with {id,mockup:{member_id}}. Retry the same checkpoint.'), { status: 422 });
        if (resolved.length) {
          await journal.prepare({ result_id: choice.result_id, entries: resolved });
          for (const row of resolved) choice.mockups[row.id] = row.mockup;
        }
      }
      if (!await authority.currentAgent(a)) fail();
    }
    return journal.checkpoint({ checkpoint_id: body.checkpoint_id, scope: { thread_id: a.thread_id, local_run_id: a.local_run_id, sharing_session: a.session, cohort_id: c.id }, roster: c.members.map(m => ({ result_id: m.result_id, scope: clone(m.scope) })), reports });
  }
  async function intake(token, body, openRepair) {
    const a = await agent(token);
    if (!keys(body, ['result_id', 'entries']) || !id(body.result_id) || !Array.isArray(body.entries) || body.entries.length > 100) fail();
    const r = await storedReport(a, body.result_id, await journal.status());
    const correcting = openRepair && body.entries.length && body.entries.every(e =>
      keys(e, ['id', 'screenshot', 'mockup', 'note']) && e.screenshot && r.entries.some(item => item.entry.id === e.id && (item.state === 'unavailable' || item.repaired)));
    const legacyList = r.disposition === 'undetermined' || (!correcting && r.legacy_canonical && body.entries.some(e => object(e) && ['screen', 'screenshot', 'device', 'state', 'observations'].some(k => has(e, k))));
    if (legacyList) return journal.disposeLegacy({ result_id: body.result_id, entries: clone(body.entries) });
    const repairs = new Map();
    const entries = body.entries.map(item => {
      if (!openRepair || !object(item) || !has(item, 'screenshot')) return item;
      const { screenshot, ...selection } = item;
      if (!keys(screenshot, ['path']) || !id(selection.id) || typeof screenshot.path !== 'string'
          || !require('node:path').isAbsolute(screenshot.path)) fail();
      repairs.set(selection.id, screenshot.path);
      return selection;
    });
    choices(entries);
    if (r.checkpoint_id || r.abandoned || body.entries.some(e => !r.entries.some(item => item.entry?.id === e.id))) fail();
    return journal.prepare({ result_id: body.result_id, entries: clone(entries) }, repairs, openRepair);
  }
  async function status(token, body) {
    const a = await agent(token);
    if (!keys(body, ['cohort_id', 'result_id']) || (has(body, 'cohort_id') && !id(body.cohort_id)) || (has(body, 'result_id') && !id(body.result_id)) || (body.cohort_id && body.result_id)) fail();
    const state = await journal.status();
    let members;
    if (body.cohort_id) members = (await roster(a, body.cohort_id)).members;
    else if (body.result_id) members = [await report(a, body.result_id)];
    else {
      members = [];
      for (const r of state.reports) {
        if (!id(r.result_id)) continue;
        try { members.push(await report(a, r.result_id)); } catch (error) { if (error.status !== 403) throw error; }
      }
    }
    return { reports: members.flatMap(m => {
      const r = state.reports.find(item => item.result_id === m.result_id && eq(item.scope, m.scope));
      if (!r) return [];
      const disposition = ['undetermined', 'no_evidence', 'evidence', 'publish', 'withdraw', 'abandoned'].includes(r.disposition) ? r.disposition : 'undetermined';
      return [{ result_id: r.result_id, disposition, checkpointed: !!r.checkpoint_id, entries: (r.entries || []).map(e => ({ id: e.entry.id, state: ['pending', 'ready', 'unavailable'].includes(e.state) ? e.state : 'pending' })), published: r.terminal?.ok === true }];
    }) };
  }
  // Called by the authenticated report/launch selector, before relay or cleanup.
  async function selectedReport(selector) {
    const r = await authority.selectedReport(selector);
    if (!r || !r.scope || !['worker', 'verifier'].includes(r.kind) || !build(r.scope.build) || r.scope.build.run_id !== r.scope.local_run_id || !scopeValid(r.scope, r.scope, r.kind)) fail();
    const input = { scope: clone(r.scope), ...(r.payload === undefined ? {} : { payload: clone(r.payload) }) };
    if (r.kind === 'worker') return journal.intakeWorker({ ...input, attachment: clone(r.attachment) });
    if (!id(r.result_id) || typeof r.reportText !== 'string') fail();
    return journal.intakeVerifier({ ...input, hiddenResultId: r.result_id, reportText: r.reportText });
  }
  async function bindWorkerResult(receipt, acceptance) {
    const binding = await authority.workerAcceptance(receipt, acceptance);
    if (!binding || !id(binding.worker_key) || !id(binding.result_id)) fail();
    return journal.bindResult({ worker_key: binding.worker_key, hiddenResultId: binding.result_id });
  }
  async function abandonAttempt(subject) {
    const scope = await authority.abandonScope(subject);
    if (!scope || !id(scope.thread_id) || !id(scope.local_run_id) || !id(scope.reporter) || !id(scope.attempt) || !build(scope.build) || scope.build.run_id !== scope.local_run_id) fail();
    return journal.abandonAttempt({ scope: clone(scope) });
  }
  async function open(scope, sourcePath) {
    const refuseSource = () => { throw Object.assign(new Error('source refused'), { status: 422 }); };
    const s = await authority.sourceScope(scope);
    if (!s || !['sessionRoots', 'capturePaths', 'captureRecords', 'protectedSources', 'allowedRoots', 'allowedPaths'].every(k => Array.isArray(s[k]))) refuseSource();
    const validIdentity = record => { try { return BigInt(record.dev) > 0n && BigInt(record.ino) > 0n; } catch { return false; } };
    if (!s.protectedSources.every(validIdentity) || !s.captureRecords.every(record => typeof record.path === 'string' && validIdentity(record))) refuseSource();
    const opened = await openSource({ sourcePath, stateDir: service.stateDir, sessionRoots: s.sessionRoots, capturePaths: s.capturePaths, allowedRoots: s.allowedRoots, allowedPaths: s.allowedPaths, protectedSources: s.protectedSources, captureRecords: s.captureRecords, credentialPaths: [service.config?.secret_file, ...(s.credentialPaths || [])].filter(Boolean), image: true });
    try {
      const stat = await opened.handle.stat({ bigint: true });
      const same = record => { try { return BigInt(record.dev) === stat.dev && BigInt(record.ino) === stat.ino && stat.dev > 0n && stat.ino > 0n; } catch { return false; } };
      if (s.protectedSources.some(same)) refuseSource();
      const captures = (s.captureRecords || []).filter(record => record.path === sourcePath || record.path === opened.realPath);
      if ((s.capturePaths.includes(sourcePath) || s.capturePaths.includes(opened.realPath) || captures.length) && !captures.some(same)) refuseSource();
      if (opened.stat && !same(opened.stat)) refuseSource();
      return opened.handle;
    } catch (error) { await opened.handle.close().catch(() => {}); throw error; }
  }
  return { publish, intake, status, selectedReport, bindWorkerResult, abandonAttempt, open };
}
module.exports = { createComparisonService };
