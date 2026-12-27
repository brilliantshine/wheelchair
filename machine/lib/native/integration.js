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
    return report.scope;
  };
  const scope = await authorize();
  const { revision } = scope;
  const multi = !!caller.repos;
  const read = input.operation === 'read-worker-report';
  if (read) {
    check(Object.keys(input).every(key => ['operation', 'name', 'page'].includes(key))
      && Number.isSafeInteger(input.page) && input.page >= 0, 'invalid worker report request');
    check(multi ? Object.hasOwn(caller.repos, scope.report_alias) && Object.hasOwn(worker.repos, scope.report_alias)
      : scope.report_alias === undefined, 'invalid report repository');
  } else check(multi && !cleanup ? typeof input.repo === 'string' && Object.hasOwn(caller.repos, input.repo)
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
  for (const alias of cleanup && multi ? Object.keys(worker.repos) : [read ? scope.report_alias : input.repo]) {
    const target = multi ? caller.repos[alias] : caller;
    const source = multi ? worker.repos[alias] : worker;
    if (cleanup && source.worktree_removed) continue;
    check(target && target.branch !== source.branch && await checkout(target) === await checkout(source), 'incompatible build checkout');
    const sha = multi ? revision[alias] : revision;
    check(typeof sha === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(sha)
      && (read || cleanup || input.commit === sha), 'expected accepted worker commit');
    await git(source.worktree, 'merge-base', '--is-ancestor', sha, 'HEAD');
    if (read) {
      const { committedReport } = require('../comparison-worker-results');
      const text = await committedReport(source.worktree, sha, scope.report_path);
      const chars = Array.from(text);
      const size = 8192, pages = Math.max(1, Math.ceil(chars.length / size));
      check(input.page < pages, 'invalid worker report page');
      check(require('node:util').isDeepStrictEqual(scope, await authorize()), 'accepted report changed');
      return { name: worker.name, task: scope.task, revision, file: scope.report_path, ...(multi ? { repo: alias } : {}),
        page: input.page, pages, content: chars.slice(input.page * size, (input.page + 1) * size).join('') };
    }
    if (cleanup) continue;
    const cwd = target.worktree;
    check(!await git(cwd, 'status', '--porcelain'), 'build checkout has pending changes');
    // Each merge affects just one member. Surface the other accepted commits
    // that still need integration before the coordinator requests verification.
    const remaining = {};
    if (multi) {
      for (const [repo, member] of Object.entries(caller.repos)) {
        if (repo === alias) continue;
        const commit = revision[repo];
        check(typeof commit === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(commit)
          && worker.repos[repo] && await checkout(member) === await checkout(worker.repos[repo]), 'invalid build member');
        const included = await run('git', ['merge-base', '--is-ancestor', commit, 'HEAD'], { cwd: member.worktree });
        if (!included.ok) remaining[repo] = commit;
      }
    }
    const { revision: current } = await authorize();
    check(require('node:util').isDeepStrictEqual(current, revision), 'accepted report changed');
    const { bringing } = require('../base-switch'), member = multi ? alias : 'primary';
    const brought = await bringing(service, caller.thread_id, member, cwd, 'merge', [sha], run);
    check(!brought.refusal, brought.refusal);
    const result = await service.win.withMergeCheck(caller, cwd, [sha], () => run('git', [...brought.prefix, ...identity(cwd), 'merge', '--no-edit', ...brought.args],
      { cwd, ...(brought.env ? { env: { ...process.env, ...brought.env } } : {}) }));
    check(result.ok, 'merge failed, inspect the build checkout before continuing');
    await git(cwd, 'merge-base', '--is-ancestor', sha, 'HEAD');
    return { ok: true, commit: sha, head: await git(cwd, 'rev-parse', 'HEAD'), ...(multi && { repo: alias, remaining }) };
  }
  await authorize();
  return service.removeWorkerWorktree(caller, worker.name, caller.worktree);
}

module.exports = { integrate };
