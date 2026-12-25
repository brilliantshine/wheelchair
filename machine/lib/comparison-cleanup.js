'use strict';

// Deferred worktree removal is keyed by saved session identities, never by a
// path supplied by a cleanup request. Journal callbacks run outside its lock.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

const same = isDeepStrictEqual;
const jobId = worker => crypto.createHash('sha256').update(`worker-cleanup\0${worker.session_instance}`).digest('hex');
const absolute = p => typeof p === 'string' && path.isAbsolute(p) && path.resolve(p) === p;
const fail = () => { throw new Error('deferred worktree cleanup safeguard'); };

function targetsFor(worker, caller, singleBranch) {
  const base = { worker: worker.name, worker_instance: worker.session_instance, starter: caller.name, starter_instance: caller.session_instance, thread_id: worker.thread_id };
  if (worker.repos) return Object.entries(worker.repos).filter(([, m]) => !m.worktree_removed).map(([alias, m]) => ({ ...base, alias, worktree: m.worktree, branch: m.branch, project: m.path, merge_worktree: caller.repos[alias]?.worktree }));
  return [{ ...base, alias: null, worktree: worker.worktree, branch: singleBranch, project: caller.worktree, merge_worktree: caller.worktree }];
}

function acceptedReport(worker, caller, reports) {
  const build = worker.comparison_build, binding = worker.comparison_report;
  if (!build || build.mode !== 'comparison' || !binding || !worker.session_instance || !caller.session_instance || worker.started_by !== caller.name || worker.started_by_instance !== caller.session_instance || !same(build, caller.comparison_build)) return null;
  const found = reports.filter(r => r.kind === 'worker' && r.scope?.thread_id === worker.thread_id && r.scope.local_run_id === build.run_id && r.scope.reporter === worker.name && r.scope.attempt === worker.attempt_id && r.scope.started_by === caller.name && r.scope.reporter_instance === worker.session_instance && r.scope.started_by_instance === caller.session_instance && same(r.scope.build, build) && r.scope.task === binding.task && r.scope.acceptance_id === binding.acceptance_id && !r.abandoned && r.result_id && r.result_id === r.delivery_id);
  if (found.length > 1) fail();
  return found[0] || null;
}

function createComparisonCleanup(service, command) {
  function check(job, target) {
    const worker = service.sessions[target.worker], caller = service.sessions[target.starter];
    if (!worker || !caller || worker.role !== 'worker' || caller.role !== 'sub-lead' || worker.name !== target.worker || caller.name !== target.starter || worker.session_instance !== target.worker_instance || caller.session_instance !== target.starter_instance || worker.started_by !== caller.name || worker.started_by_instance !== caller.session_instance || worker.thread_id !== target.thread_id || caller.thread_id !== target.thread_id || worker.status !== 'stopped' || !worker.created_worktree || job.id !== jobId(worker) || job.scope?.thread_id !== worker.thread_id || job.scope?.reporter !== worker.name || job.scope?.attempt !== worker.attempt_id || job.scope?.started_by !== caller.name || job.scope?.reporter_instance !== worker.session_instance || job.scope?.started_by_instance !== caller.session_instance || !same(job.scope?.build, worker.comparison_build) || !same(worker.comparison_build, caller.comparison_build) || job.scope?.local_run_id !== worker.comparison_build?.run_id || job.scope?.task !== worker.comparison_report?.task || job.scope?.acceptance_id !== worker.comparison_report?.acceptance_id) fail();
    if (worker.transport === 'native') {
      if (!service.nativeOwners?.confirmedWorkerExit(worker)) fail();
    } else {
      const live = service.liveTmux();
      if (!live || live.has(worker.name)) fail();
    }
    if (!!worker.repos !== !!caller.repos) fail();
    let expected;
    if (worker.repos) {
      const member = worker.repos[target.alias], merge = caller.repos[target.alias];
      if (!member || !merge) fail();
      expected = { worker: worker.name, worker_instance: worker.session_instance, starter: caller.name, starter_instance: caller.session_instance, thread_id: worker.thread_id, alias: target.alias, worktree: member.worktree, branch: member.branch, project: member.path, merge_worktree: merge.worktree };
    } else {
      expected = { worker: worker.name, worker_instance: worker.session_instance, starter: caller.name, starter_instance: caller.session_instance, thread_id: worker.thread_id, alias: null, worktree: worker.worktree, branch: target.branch, project: caller.worktree, merge_worktree: caller.worktree };
      if (worker.branch && worker.branch !== target.branch) fail();
    }
    if (!same(expected, target) || ![target.worktree, target.project, target.merge_worktree].every(absolute) || typeof target.branch !== 'string' || !target.branch || target.branch === 'HEAD') fail();
    // Require the recorded paths themselves, not a symlink or lexical alias.
    try {
      if (fs.realpathSync(target.project) !== target.project || fs.realpathSync(target.merge_worktree) !== target.merge_worktree) fail();
      let parent = path.dirname(target.worktree);
      while (!fs.existsSync(parent)) { const next = path.dirname(parent); if (next === parent) fail(); parent = next; }
      if (fs.realpathSync(parent) !== parent) fail();
    } catch { fail(); }
    const common = dir => { const r = command('git', ['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir']); if (!r.ok) fail(); return fs.realpathSync(r.stdout.trim()); };
    try { if (common(target.project) !== common(target.merge_worktree)) fail(); } catch { fail(); }
    const listed = command('git', ['-C', target.project, 'worktree', 'list', '--porcelain', '-z']);
    if (!listed.ok) fail();
    const records = listed.stdout.split('\0').filter(x => x.startsWith('worktree ')).map(x => x.slice(9));
    let exists = true;
    try { fs.lstatSync(target.worktree); } catch (e) { if (e.code === 'ENOENT') exists = false; else fail(); }
    if (!exists) { if (records.includes(target.worktree)) fail(); return { target, state: 'removed' }; }
    if (!command('git', ['-C', target.merge_worktree, 'merge-base', '--is-ancestor', target.branch, 'HEAD']).ok) fail();
    try { if (fs.realpathSync(target.worktree) !== target.worktree) fail(); } catch { fail(); }
    if (records.filter(p => p === target.worktree).length !== 1) fail();
    const branch = command('git', ['-C', target.worktree, 'branch', '--show-current']);
    if (!branch.ok || branch.stdout.trim() !== target.branch) fail();
    return { target, state: 'ready' };
  }
  async function mark(target) {
    const worker = service.sessions[target.worker];
    if (target.alias === null) worker.worktree_removed = true;
    else {
      worker.repos[target.alias].worktree_removed = true;
      if (Object.values(worker.repos).every(m => m.worktree_removed)) {
        await fs.promises.rmdir(worker.worktree).catch(() => {});
        worker.worktree_removed = true;
      }
    }
    await service.persistSessions();
    if (target.alias === null && !fs.existsSync(target.worktree)) await service.win.onWorktreeRemoved(worker, { kind: 'merge' }).catch(error => service.log(error));
  }
  return {
    async check(job, target) {
      const result = check(job, target);
      if (result.state === 'removed') await mark(target);
      return result;
    },
    async remove(job, target) {
      if (check(job, target).state !== 'ready') fail();
      const retirement = await service.win.retire(service.sessions[target.worker], { kind: 'merge', destroy: async () => {
        const result = command('git', ['-C', target.project, 'worktree', 'remove', target.worktree]);
        return { gone: result.ok, reason: result.stderr || 'git worktree remove failed' };
      } });
      if (retirement.kept) throw new Error(retirement.reason);
      if (!retirement.value.gone) throw new Error(retirement.value.reason);
      if (check(job, target).state !== 'removed') fail();
      await mark(target);
    },
  };
}
module.exports = { acceptedReport, targetsFor, jobId, createComparisonCleanup };
