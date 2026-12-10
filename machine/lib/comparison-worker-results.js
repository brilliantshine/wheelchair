'use strict';

// The caller authenticates the machine session and supplies its current record.
// These functions do not relay, copy captures, or consult caller-provided authority.
const { execFile } = require('node:child_process');
const { promisify, isDeepStrictEqual } = require('node:util');
const path = require('node:path');
const run = promisify(execFile);
const object = x => x && typeof x === 'object' && !Array.isArray(x);
const id = x => typeof x === 'string' && x.length > 0 && x.length <= 128 && !/[\x00-\x1f\x7f]/.test(x);
const sha = x => typeof x === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(x);
const fail = message => { throw Object.assign(new Error(message), { status: 403 }); };
const clone = x => structuredClone(x);

async function git(repo, args, maxBuffer = 1024 * 1024) {
  try { return (await run('git', ['-C', repo, ...args], { maxBuffer, timeout: 15000, encoding: 'utf8', env: { ...process.env, GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0' } })).stdout; }
  catch { return fail('invalid committed comparison report'); }
}
function reportIdentity(value, multi) {
  if (typeof value !== 'string') fail('invalid report path');
  let alias, name = value;
  if (multi) {
    const index = value.indexOf(':');
    if (index <= 0) fail('report alias required');
    alias = value.slice(0, index); name = value.slice(index + 1);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(alias)) fail('invalid report alias');
  }
  if (!name || name.length > 4096 || path.posix.isAbsolute(name) || /[\\\x00-\x1f\x7f:]/.test(name) || name.split('/').some(p => !p || p === '.' || p === '..')) fail('invalid report path');
  return { path: name, ...(multi ? { alias } : {}) };
}
async function checkedRevision(repo, revision) {
  if (typeof repo !== 'string' || !path.isAbsolute(repo) || !sha(revision)) fail('invalid checked revision');
  const checked = (await git(repo, ['rev-parse', '--verify', `${revision}^{commit}`])).trim();
  if (checked !== revision) fail('invalid checked revision');
  await git(repo, ['merge-base', '--is-ancestor', checked, 'HEAD']);
  return checked;
}
async function committedReport(repo, revision, filename) {
  const output = await git(repo, ['--literal-pathspecs', 'ls-tree', '-z', revision, '--', filename]);
  const entries = output.split('\0').filter(Boolean);
  const match = entries.length === 1 && /^(100644|100755) blob ([a-f0-9]{40}|[a-f0-9]{64})\t([^\0]+)$/.exec(entries[0]);
  if (!match || match[3] !== filename) fail('report is not a committed regular file');
  return git(repo, ['cat-file', 'blob', match[2]], 128 * 1024);
}
// Recognize only an unambiguous whole screenshot list or an explicit empty list.
// All other historical layouts remain on the journal's bounded intake hold.
function legacyAttachment(report) {
  const lines = report.split(/\r?\n/);
  const single = lines.filter(line => /^screenshots?:\s*(?:`[^`]+`|none|no screenshots?)[.]?\s*$/i.test(line.trim()));
  if (single.length === 1 && !lines.some(line => /^#{1,6}\s+screenshots?\s*$/i.test(line.trim()) || /^screenshots?:\s*$/i.test(line.trim()))) {
    const match = /^screenshots?:\s*`([^`]+)`[.]?\s*$/i.exec(single[0].trim());
    if (!match) return { version: 1, entries: [] };
    if (!path.isAbsolute(match[1]) || /[\x00-\x1f\x7f]/.test(match[1])) return null;
    return { version: 1, entries: [{ id: 'legacy-1', screen: 'Screen 1', screenshot: { path: match[1] } }] };
  }
  if (single.length) return null;
  const headings = lines.map((line, i) => /^#{1,6}\s+screenshots?\s*$/i.test(line.trim()) || /^screenshots?:\s*$/i.test(line.trim()) ? i : -1).filter(i => i >= 0);
  if (headings.length !== 1) return null;
  const items = [];
  for (let i = headings[0] + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (/^#{1,6}\s/.test(line)) break;
    if (/^(?:none|no screenshots?)[.]?$/i.test(line) && !items.length) { items.push(null); continue; }
    const m = /^[-*] `([^`\r\n]+)`$/.exec(line);
    if (!m || items.includes(null) || !path.isAbsolute(m[1]) || /[\x00-\x1f\x7f]/.test(m[1]) || items.length >= 100) return null;
    items.push(m[1]);
  }
  if (!items.length || (items.includes(null) && items.length !== 1)) return null;
  return { version: 1, entries: items[0] === null ? [] : items.map((file, i) => ({ id: `legacy-${i + 1}`, screen: `Screen ${i + 1}`, screenshot: { path: file } })) };
}
async function prepareWorkerResult(journal, session, body, { isLive } = {}) {
  if (!session || session.comparison_build?.mode !== 'comparison') return null;
  const build = session.comparison_build, binding = session.comparison_report;
  if (session.role !== 'worker' || session.status === 'stopped' || session.stopped_at || session.recovered || session.comparison_launch !== 'started' || session.archived_pending || !id(session.name) || !id(session.thread_id) || !id(session.attempt_id) || !id(session.started_by) || !id(build.run_id) || !id(build.approval_id) || Object.keys(build).sort().join(',') !== 'approval_id,mode,run_id' || !binding || !id(binding.task) || !id(binding.acceptance_id)) fail('invalid comparison worker');
  if (typeof isLive !== 'function' || await isLive(session) !== true) fail('comparison worker is not live');
  if (!object(body) || body.kind !== 'result' || body.outcome !== 'done' || body.task !== binding.task) fail('invalid comparison worker result');
  const allowed = ['kind', 'task', 'outcome', 'summary', 'report', 'commit', 'commits', 'comparison'];
  if (Object.keys(body).some(k => !allowed.includes(k))) fail('invalid comparison result fields');
  const multi = !!session.repos;
  const report = reportIdentity(body.report, multi);
  let revision, repo;
  if (multi) {
    if (body.commit !== undefined || !object(body.commits) || !Object.keys(body.commits).length || !Object.hasOwn(body.commits, report.alias)) fail('invalid comparison revisions');
    revision = {};
    for (const [alias, value] of Object.entries(body.commits)) {
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(alias) || !Object.hasOwn(session.repos, alias)) fail('unknown repository alias');
      revision[alias] = await checkedRevision(session.repos[alias]?.worktree, value);
    }
    repo = session.repos[report.alias].worktree;
  } else {
    if (body.commits !== undefined) fail('invalid comparison revisions');
    revision = await checkedRevision(session.worktree, body.commit); repo = session.worktree;
  }
  // Even attached reports must identify an exact committed regular file.
  const reportText = await committedReport(repo, multi ? revision[report.alias] : revision, report.path);
  const attachment = body.comparison === undefined ? legacyAttachment(reportText) : body.comparison;
  const payload = clone(body); delete payload.comparison;
  const scope = { thread_id: session.thread_id, local_run_id: build.run_id, reporter: session.name, attempt: session.attempt_id, started_by: session.started_by, build: clone(build), task: binding.task, acceptance_id: binding.acceptance_id, revision, report_path: report.path, ...(multi ? { report_alias: report.alias } : {}) };
  const receipt = await journal.intakeWorker({ scope, payload, attachment });
  const relay = { ...payload, session: session.name, thread_id: session.thread_id, delivery_id: receipt.delivery_id, comparison_result: { key: receipt.worker_key, id: receipt.delivery_id, revision: clone(revision), report } };
  return { receipt, relay };
}
async function bindWorkerResult(journal, prepared, response) {
  const receipt = prepared?.receipt;
  if (!receipt || !object(response) || !Number.isInteger(response.status) || response.status < 200 || response.status >= 300 || !object(response.body) || response.body.spooled === true || response.body.id !== receipt.delivery_id) fail('comparison result acceptance mismatch');
  return journal.bindResult({ worker_key: receipt.worker_key, hiddenResultId: response.body.id });
}
function workerRelay(report) {
  const scope = report.scope;
  return { ...report.payload, session: scope.reporter, thread_id: scope.thread_id, delivery_id: report.delivery_id,
    comparison_result: { key: report.key, id: report.delivery_id, revision: clone(scope.revision),
      report: { path: scope.report_path, ...(scope.report_alias ? { alias: scope.report_alias } : {}) } } };
}
async function checkpointProof(journal, request) {
  if (!object(request) || !['thread_id', 'local_run_id', 'checkpoint_id', 'result_id'].every(k => id(request[k]))) fail('invalid checkpoint proof request');
  const state = await journal.status();
  const cp = state.checkpoints.find(c => c.checkpoint_id === request.checkpoint_id && c.scope?.thread_id === request.thread_id && c.scope?.local_run_id === request.local_run_id);
  const report = state.reports.find(r => r.result_id === request.result_id && r.scope?.thread_id === request.thread_id && r.scope?.local_run_id === request.local_run_id);
  if (!cp || !report || !Array.isArray(cp.report_ids) || !cp.report_ids.includes(request.result_id) || report.checkpoint_id !== cp.checkpoint_id || report.abandoned || typeof report.sealed !== 'string' || !report.sealed) fail('checkpoint proof unavailable');
  let sealed, checkpoint; try { sealed = JSON.parse(report.sealed); checkpoint = JSON.parse(cp.canonical); } catch { fail('checkpoint proof unavailable'); }
  if (!Array.isArray(checkpoint.roster) || !checkpoint.roster.some(member => member.result_id === request.result_id && isDeepStrictEqual(member.scope, report.scope)) || !isDeepStrictEqual(checkpoint.scope, cp.scope)) fail('checkpoint roster mismatch');
  if (!object(sealed) || ['thread_id', 'local_run_id', 'checkpoint_id', 'result_id'].some(k => sealed[k] !== request[k]) || sealed.sharing_session !== cp.scope.sharing_session) fail('checkpoint proof mismatch');
  const safe = ['thread_id', 'local_run_id', 'reporter', 'attempt', 'started_by', 'build', 'task', 'acceptance_id', 'revision', 'round_id', 'slot', 'pass', 'replaces'];
  const scope = Object.fromEntries(safe.filter(k => k !== 'build' && Object.hasOwn(report.scope, k)).map(k => [k, clone(report.scope[k])]));
  if (object(report.scope.build)) scope.build = Object.fromEntries(['run_id', 'approval_id', 'mode'].filter(k => Object.hasOwn(report.scope.build, k)).map(k => [k, report.scope.build[k]]));
  return { thread_id: request.thread_id, local_run_id: request.local_run_id, checkpoint_id: request.checkpoint_id, result_id: request.result_id, sharing_session: cp.scope.sharing_session, cohort_id: cp.scope.cohort_id, report_ids: clone(cp.report_ids), scope, sealed: report.sealed };
}
module.exports = { prepareWorkerResult, bindWorkerResult, workerRelay, checkpointProof };
