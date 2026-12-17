'use strict';

// Only the machine can publish a change to a worker checkout. The provider
// receives neither the host path as a write mount nor a session credential.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { alive } = require('./build');

function requireEdit(ok) {
  if (!ok) throw Object.assign(Error('worker edit unavailable'), { status: 409 });
}

function validate({ file, base, content, message, action }) {
  requireEdit(typeof file === 'string' && file.trim() === file && file.length <= 4096 && !/[\x00-\x1f\\:]/.test(file)
    && file.split('/').every(p => !!p && p !== '.' && p !== '..' && p.toLowerCase() !== '.git')
    && typeof base === 'string' && /^[a-f0-9]{40}$/.test(base)
    && typeof content === 'string' && !content.includes('\0') && Buffer.byteLength(content) <= 120 * 1024
    && typeof message === 'string' && message.trim() && message.length <= 500 && !message.includes('\0')
    && (action === 'write' || (action === 'delete' && !content)));
}

async function edit(service, worker, input, run, identity) {
  validate(input);
  const { base, file, content, message, action } = input;
  const { options, nativeOwners } = service;
  const { repo } = input;
  const multi = !!worker.multi_repo;
  requireEdit(multi ? require('../multi-repo').validAlias(repo) && repo.toLowerCase() !== '.git'
    && Object.hasOwn(worker.repos || {}, repo) && Object.hasOwn(worker.native_edit_base || {}, repo)
    : !worker.repos && repo === undefined);
  const cwd = multi ? worker.repos[repo].worktree : worker.worktree;
  const initial = multi ? worker.native_edit_base[repo] : worker.native_edit_base;
  const parent = service.sessions[worker.started_by];
  const owner = nativeOwners.owners.get(worker.name);
  requireEdit(owner?.workerCheckout);
  const root = multi ? path.join(owner.workerCheckout, repo) : owner.workerCheckout;
  const authorize = async () => {
    requireEdit(options.nativePilotBuilds === true && options.nativePilotWorkerWrites === true
      && options.nativePilotChildren === true && !options.nativeReadOnlyTools
      && require('./check').enabled(options.nativePilotSandbox)
      && options.nativePilotProviders?.includes(worker.cli) && require('./selection').enrolled(options, worker.native_edit_project)
      && (!worker.native_project || worker.native_project === worker.native_edit_project)
      && worker.native_edit_base && worker.role === 'worker' && worker.codex_mode === 'sandboxed'
      && worker.created_worktree && !worker.worktree_removed
      && worker.comparison_build?.mode === 'comparison' && worker.comparison_report?.acceptance_id
      && parent?.role === 'sub-lead' && parent.session_instance === worker.started_by_instance
      && parent.thread_id === worker.thread_id && parent.worktree !== worker.worktree
      && owner.workerCheckout === await fs.realpath(worker.worktree) && await fs.realpath(cwd) === root
      && (!multi || (options.nativePilotPlanning === true
        && require('node:util').isDeepStrictEqual(options.nativePilotMembers, worker.multi_repo.repos)
        && require('node:util').isDeepStrictEqual(parent.multi_repo, worker.multi_repo)
        && worker.multi_repo.repos.some(m => m.alias === repo && m.path === worker.repos[repo].path)
        && worker.repos[repo].branch === worker.branch))
      && await alive(service, parent) && await alive(service, worker) && !service.archiveFenced(worker.thread_id));
    const reports = (await service.comparison.journal.status()).reports;
    requireEdit(!reports.some(r => r.kind === 'worker' && r.scope?.reporter_instance === worker.session_instance));
  };
  const git = async (...args) => {
    const result = await run('git', ['--literal-pathspecs', ...args], { cwd });
    requireEdit(result.ok);
    return result.stdout.trim();
  };
  const clean = async () => {
    await authorize();
    requireEdit(await git('rev-parse', '--show-toplevel') === root
      && await git('branch', '--show-current') === worker.branch
      && await git('rev-parse', 'HEAD') === base && !await git('status', '--porcelain')
      && !await git('status', '--porcelain', '--ignored', '--', file));
    await git('merge-base', '--is-ancestor', initial, base);
  };
  await clean();
  const dest = path.join(root, file);
  let dir = root;
  for (const part of file.split('/').slice(0, -1)) {
    dir = path.join(dir, part);
    if (action === 'write') await fs.mkdir(dir).catch(error => { if (error.code !== 'EEXIST') throw error; });
    requireEdit(await fs.realpath(dir) === dir);
  }
  const tracked = !!await git('ls-files', '--', file);
  if (!tracked) {
    const ignored = await run('git', ['check-ignore', '--quiet', '--', file], { cwd });
    requireEdit(ignored.status === 1);
  }
  const stat = tracked && await fs.lstat(dest);
  requireEdit(!tracked || (stat.isFile() && stat.nlink === 1));
  if (action === 'delete') {
    requireEdit(tracked);
    await clean();
    requireEdit(await fs.realpath(dir) === dir);
    await fs.unlink(dest);
  } else {
    const tmp = path.join(dir, '.wc-' + randomUUID());
    await fs.writeFile(tmp, content, { flag: 'wx', mode: stat && stat.mode & 0o111 ? 0o755 : 0o644 });
    try {
      await authorize();
      requireEdit(await fs.realpath(dir) === dir && await git('rev-parse', 'HEAD') === base
        && !await git('status', '--porcelain', '--ignored', '--', file));
      if (tracked) await fs.rename(tmp, dest);
      else await fs.link(tmp, dest);
    } finally {
      await fs.unlink(tmp).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
  }
  await authorize();
  requireEdit(await git('rev-parse', 'HEAD') === base && await git('branch', '--show-current') === worker.branch);
  if (!tracked) await git('add', '--', file);
  await git(...identity(cwd), 'commit', '--only', '-m', message, '--', file);
  const commit = await git('rev-parse', 'HEAD');
  requireEdit(await git('rev-parse', 'HEAD^') === base && await git('diff', '--name-only', '-z', base, commit) === file + '\0');
  return { ok: true, commit, file };
}

module.exports = { validate, edit };
