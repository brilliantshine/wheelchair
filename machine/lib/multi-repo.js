'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const projects = require('./projects');

const fail = message => { throw Object.assign(new Error(message), { status: 400 }); };
const validAlias = alias => typeof alias === 'string' && alias.length > 0 && alias.length <= 64 && /^[A-Za-z0-9._-]+$/.test(alias) && alias !== '.' && alias !== '..';
function aliases(repos) {
  const used = new Set();
  return repos.map(repo => {
    let alias = repo.alias;
    if (alias === undefined) {
      let base = path.basename(repo.path).replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 64);
      if (!validAlias(base)) base = 'repo';
      alias = base;
      for (let n = 2; used.has(alias.toLowerCase()); n++) { const suffix = `-${n}`; alias = base.slice(0, 64 - suffix.length) + suffix; }
    }
    if (!validAlias(alias) || used.has(alias.toLowerCase())) fail('invalid or duplicate repo alias');
    used.add(alias.toLowerCase());
    return { ...repo, alias };
  });
}
async function validate(input, run) {
  if (!Array.isArray(input?.repos) || input.repos.length < 2 || input.repos.some(r => !r || typeof r.path !== 'string' || !path.isAbsolute(r.path))) fail('at least two repository paths are required');
  const repos = aliases(input.repos), common = new Set(), origins = new Set(), result = [];
  for (const repo of repos) {
    let real;
    try { real = await fs.realpath(repo.path); if (!(await fs.stat(real)).isDirectory() || !await projects.hasGit(real)) fail('invalid repository'); } catch (error) { if (error.status) throw error; fail('invalid repository'); }
    const dir = await run('git', ['-C', real, 'rev-parse', '--git-common-dir']);
    if (!dir.ok) fail('invalid repository');
    let common_dir; try { common_dir = await fs.realpath(path.resolve(real, dir.stdout.trim())); } catch { fail('invalid repository'); }
    if (common.has(common_dir)) fail('duplicate repository');
    common.add(common_dir);
    const origin_slug = await projects.readGitHubOrigin(real, run);
    if (!origin_slug) fail('GitHub origin required');
    if (origins.has(origin_slug.toLowerCase())) fail('duplicate GitHub origin');
    origins.add(origin_slug.toLowerCase());
    const bases = {};
    for (const key of ['base_branch', 'default_branch']) {
      if (repo[key] === undefined || repo[key] === null) continue;
      if (typeof repo[key] !== 'string' || !repo[key]) fail('invalid base branch');
      bases[key] = repo[key];
    }
    result.push({ alias: repo.alias, path: real, origin_slug, common_dir, ...bases });
  }
  return { ok: true, repos: result };
}
async function scan(input) {
  if (!input || typeof input.folder !== 'string') fail('folder required');
  const found = await projects.scanProjects(input.folder);
  return { repos: aliases(found.map(r => ({ path: r.path }))) };
}
async function changed(input, run) {
  if (!input || typeof input.worktree !== 'string' || !path.isAbsolute(input.worktree) || !Array.isArray(input.repos)) fail('invalid request');
  const result = Object.create(null), changed = [];
  for (const repo of input.repos) {
    if (!validAlias(repo.alias) || typeof repo.default_branch !== 'string' || !repo.default_branch || repo.default_branch.startsWith('-') || repo.default_branch.includes('\0') || Object.hasOwn(result, repo.alias)) fail('invalid repository');
    const cwd = repo.worktree || path.join(input.worktree, repo.alias);
    if (!path.isAbsolute(cwd)) fail('invalid worktree');
    const remote = await run('git', ['-C', cwd, 'rev-parse', '--verify', `refs/remotes/origin/${repo.default_branch}^{commit}`]);
    const base = remote.ok ? `origin/${repo.default_branch}` : repo.default_branch;
    const ahead = await run('git', ['-C', cwd, 'rev-list', '--count', `${base}..HEAD`]);
    const head = await run('git', ['-C', cwd, 'rev-parse', 'HEAD']);
    if (!ahead.ok || !head.ok || !/^\d+$/.test(ahead.stdout.trim())) fail('could not inspect repository');
    const count = Number(ahead.stdout.trim());
    result[repo.alias] = { ahead: count, head: head.stdout.trim(), default_branch: repo.default_branch };
    if (count) changed.push(repo.alias);
  }
  return { changed, repos: result };
}
module.exports = { validAlias, aliases, validate, scan, changed };
