'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function check(value, message) {
  if (!value) throw Object.assign(Error(message), { status: 409 });
}

function binding(session) {
  return require('./journal').digest([session.session_instance, session.thread_id, session.role, session.started_by_instance,
    session.native_plan, session.worktree, session.branch, session.multi_repo, session.primary_worktree, session.repos]);
}

function workspace(options, lead, session) {
  if (!session.multi_repo) return !session.repos && !session.primary_worktree && !lead.multi_repo && !lead.repos;
  const { primary, repos } = session.multi_repo;
  const same = require('node:util').isDeepStrictEqual;
  return options.nativePilotPlanning === true && Array.isArray(repos) && same(options.nativePilotMembers, repos)
    && same(lead.multi_repo, session.multi_repo) && lead.primary_worktree === session.primary_worktree
    && session.primary_worktree === path.join(session.worktree, primary)
    && session.repos?.[primary]?.path === options.nativePilotProject
    && repos.every(({ alias, path: source }) => session.repos[alias]?.path === source
      && session.repos[alias].worktree === path.join(session.worktree, alias)
      && session.repos[alias].branch === session.branch && lead.repos?.[alias]?.worktree === session.repos[alias].worktree);
}

function allowed(role, slug, file) {
  if (typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(slug) || typeof file !== 'string') return false;
  const base = 'docs/plans/' + slug + '/';
  if (role === 'lead') return ['IDEA.md', 'PLAN.md'].some(name => file === base + name);
  if (role === 'sub-lead') return ['PLAN.md', 'COMPLETION.md'].some(name => file === base + name);
  if (role === 'mapper') return file === base + 'MAP.md' || /^docs\/maps\/[A-Za-z0-9][A-Za-z0-9_-]*\.md$/.test(file);
  return role === 'designer' && file.startsWith(base)
    && /^artifacts\/mockup-[A-Za-z0-9][A-Za-z0-9_-]*\.html$/.test(file.slice(base.length));
}

// A read-only CLI may submit one complete document at a time. Require the
// exact clean base it read, never replace a previous mockup or follow a link.
async function document(service, session, input, run, identity) {
  const { file, content, base, message } = input;
  const { role, native_plan: slug } = session;
  const cwd = session.primary_worktree || session.worktree;
  const owners = service.nativeOwners;
  const lead = role === 'lead' ? session : service.sessions[session.started_by];
  const parent = lead && owners.owners.get(lead.name);
  const active = () => service.options.nativePilotDocuments === slug && slug
    && (require('../../../connectors').machine(session.cli)?.native?.pilotLead || service.options.nativePilotProviders?.includes(session.cli))
    && service.options.nativePilotChildren === true && !service.options.nativeReadOnlyTools
    && service.sessions[session.name] === session && session.status === 'ready' && owners.owners.get(session.name)?.documentBinding === binding(session)
    && !parent?.stopped && !owners.owners.get(session.name)?.stopped
    && lead?.status === 'ready' && lead.role === 'lead' && parent?.restartProject === service.options.nativePilotProject
    && !lead.assistant && !lead.project_lead && owners.matches(parent, lead)
    && (role === 'lead' || lead.session_instance === session.started_by_instance)
    && lead.thread_id === session.thread_id && lead.worktree === session.worktree && lead.branch === session.branch
    && workspace(service.options, lead, session)
    && !service.archiveFenced(session.thread_id) && owners.matches(owners.owners.get(session.name), session);
  const read = input.operation === 'read-document';
  const readable = read && ['lead', 'sub-lead', 'mapper', 'designer'].some(r => allowed(r, slug, file));
  check(active() && (readable || allowed(role, slug, file)), 'document outside assignment');
  const git = async (...args) => {
    const result = await run('git', args, { cwd });
    check(result.ok, 'document git operation failed');
    return result.stdout.trim();
  };
  if (role === 'sub-lead') check(service.options.nativePilotBuilds === true && await require('./build').alive(service, session), 'inactive builder');
  const head = async () => {
    check(await git('rev-parse', '--show-toplevel') === await fs.realpath(cwd)
      && await git('branch', '--show-current') === session.branch, 'document checkout changed');
    return git('rev-parse', 'HEAD');
  };
  if (read) {
    const revision = await head();
    const entry = await git('ls-tree', revision, '--', file);
    if (!entry) return { base: revision, file, content: null };
    check(entry.startsWith('100644 blob ') && Number(await git('cat-file', '-s', revision + ':' + file)) <= 120 * 1024,
      'unsupported document');
    const result = await run('git', ['cat-file', 'blob', revision + ':' + file], { cwd });
    check(result.ok && active(), 'document read unavailable');
    return { base: revision, file, content: result.stdout };
  }
  check(typeof content === 'string' && content.trim() && !content.includes('\0') && Buffer.byteLength(content) <= 120 * 1024
    && typeof message === 'string' && message.trim() && message.length <= 500 && !message.includes('\0')
    && typeof base === 'string' && /^[a-f0-9]{40}$/.test(base), 'invalid document');
  const clean = async () => {
    check(await head() === base && !await git('status', '--porcelain', '--ignored', '--', file), 'document base changed');
  };
  await clean();
  let dir = await fs.realpath(cwd);
  const parts = file.split('/');
  const dest = path.join(dir, file);
  for (const name of parts.slice(0, -1)) {
    dir = path.join(dir, name);
    try { await fs.mkdir(dir); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    check(await fs.realpath(dir) === dir, 'invalid document directory');
  }
  const temp = path.join(dir, '.wc-' + randomUUID());
  await fs.writeFile(temp, content, { flag: 'wx' });
  try {
    await clean();
    check(active() && await fs.realpath(dir) === dir, 'document owner changed');
    if (await git('ls-files', '--', file)) {
      const stat = await fs.lstat(dest);
      check(role !== 'designer' && stat.isFile() && stat.nlink === 1 && !(stat.mode & 0o111), 'document cannot be replaced');
      await fs.rename(temp, dest);
    } else await fs.link(temp, dest);
  } finally {
    await fs.unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  await git('add', '--', file);
  await git(...identity(cwd), 'commit', '--only', '-m', message, '--', file);
  const result = { ok: true, file, commit: await git('rev-parse', 'HEAD'), stderr: '' };
  if (role === 'sub-lead') await service.publishCommittedProgress(session, cwd, [file], result);
  return result;
}

module.exports = { allowed, binding, document, workspace };
