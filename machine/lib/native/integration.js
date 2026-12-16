'use strict';

const { realpath } = require('node:fs/promises');
const { acceptedReport } = require('../comparison-cleanup');
const { alive } = require('./build');

function check(ok, message) {
  if (!ok) throw Object.assign(Error(message), { status: 409 });
}

async function integrate(service, caller, input, run, identity) {
  const worker = service.sessions[input.name];
  const owners = service.nativeOwners;
  const cleanup = input.operation === 'cleanup-worker';
  const authorize = async () => {
    const options = service.options;
    check(options.nativePilotBuildMerges === true && options.nativePilotBuilds === true
      && options.nativePilotWorkerWrites === true && caller.role === 'sub-lead' && caller.native_merge_branch
      && await alive(service, caller) && !service.archiveFenced(caller.thread_id), 'native build integration unavailable');
    check(worker?.role === 'worker' && worker.native_merge_branch && worker.thread_id === caller.thread_id
      && worker.created_worktree && !worker.worktree_removed && worker.comparison_launch === 'started'
      && service.sessions[input.name] === worker && owners.matches(owners.owners.get(worker.name), worker)
      && !!worker.repos === !!caller.repos, 'worker checkout unavailable');
    const report = acceptedReport(worker, caller, (await service.comparison.journal.status()).reports);
    check(report, 'accepted worker report required');
    return report.scope.revision;
  };
  const revision = await authorize();
  const multi = !!caller.repos;
  check(multi && !cleanup ? typeof input.repo === 'string' && Object.hasOwn(caller.repos, input.repo)
    && Object.hasOwn(worker.repos, input.repo) : input.repo === undefined, 'invalid repository');
  const git = async (cwd, ...args) => {
    const result = await run('git', args, { cwd });
    check(result.ok, 'cannot verify worker integration');
    return result.stdout.trim();
  };
  async function checkout(member) {
    const cwd = member.worktree;
    check(await realpath(cwd) === await git(cwd, 'rev-parse', '--show-toplevel')
      && member.branch && await git(cwd, 'branch', '--show-current') === member.branch, 'changed build checkout');
    return realpath(await git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  }
  for (const alias of cleanup && multi ? Object.keys(worker.repos) : [input.repo]) {
    const target = multi ? caller.repos[alias] : caller;
    const source = multi ? worker.repos[alias] : worker;
    if (cleanup && source.worktree_removed) continue;
    check(target && target.branch !== source.branch && await checkout(target) === await checkout(source), 'incompatible build checkout');
    const sha = multi ? revision[alias] : revision;
    check(typeof sha === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)
      && (cleanup || input.commit === sha), 'expected accepted worker commit');
    await git(source.worktree, 'merge-base', '--is-ancestor', sha, 'HEAD');
    if (cleanup) continue;
    const cwd = target.worktree;
    check(!await git(cwd, 'status', '--porcelain'), 'build checkout has pending changes');
    const current = await authorize();
    check((multi ? current[alias] : current) === sha, 'accepted report changed');
    const result = await run('git', [...identity(cwd), 'merge', '--no-edit', sha], { cwd });
    check(result.ok, 'merge failed, inspect the build checkout before continuing');
    await git(cwd, 'merge-base', '--is-ancestor', sha, 'HEAD');
    return { ok: true, commit: sha, head: await git(cwd, 'rev-parse', 'HEAD') };
  }
  await authorize();
  return service.removeWorkerWorktree(caller, worker.name, caller.worktree);
}

module.exports = { integrate };
