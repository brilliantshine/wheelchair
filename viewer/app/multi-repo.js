'use strict';
const path = require('node:path');
const crypto = require('node:crypto');
const { appError } = require('./state.js');
const isMultiRepoKey = project => typeof project === 'string' && project.startsWith('multi:');
const multiRepoId = project => isMultiRepoKey(project) ? project.slice(6) : null;
const multiRepoKey = id => 'multi:' + id;
const isMultiRepoThread = thread => Boolean(thread && thread.multi_repo && Array.isArray(thread.multi_repo.repos) && thread.multi_repo.repos.length >= 2);
function primaryRepo(thread) {
  if (!isMultiRepoThread(thread)) return { alias: null, path: thread.project, worktree: thread.worktree, default_branch: thread.default_branch, origin_slug: null };
  const entry = thread.multi_repo.repos.find(r => r.alias === thread.multi_repo.primary) || thread.multi_repo.repos[0];
  return { alias: entry.alias, path: entry.path, worktree: entry.worktree || thread.primary_worktree || null, default_branch: entry.default_branch || thread.default_branch || null, origin_slug: entry.origin_slug || null };
}
const memberRepo = (thread, alias) => isMultiRepoThread(thread) ? thread.multi_repo.repos.find(r => r.alias === alias) || null : null;
const sanitizeAlias = name => { const alias = String(name || '').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64); return !alias || alias === '.' || alias === '..' ? 'repo' : alias; };
function normalizeMultiRepoInput(body, existing = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw appError(400, 'invalid project');
  const name = body.name === undefined ? existing.name : body.name;
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 80) throw appError(400, 'name must be 1–80 characters');
  const raw = body.repos === undefined ? existing.repos : body.repos;
  if (!Array.isArray(raw) || raw.length < 2) throw appError(400, 'at least two repos are required');
  const used = new Set();
  const reserved = new Set(raw.filter(r => r && typeof r.alias === 'string').map(r => r.alias.toLowerCase()));
  const repos = raw.map(r => {
    if (!r || typeof r.path !== 'string' || !r.path.trim()) throw appError(400, 'repo path is required');
    let alias = r.alias;
    if (alias === undefined) { const base = sanitizeAlias(path.basename(r.path.replace(/\/+$/, ''))); alias = base; let n = 2; while (used.has(alias.toLowerCase()) || reserved.has(alias.toLowerCase())) { const suffix = `-${n++}`; alias = base.slice(0, 64 - suffix.length) + suffix; } }
    if (typeof alias !== 'string' || !/^[a-zA-Z0-9._-]{1,64}$/.test(alias) || alias === '.' || alias === '..' || used.has(alias.toLowerCase())) throw appError(400, 'invalid or duplicate repo alias');
    used.add(alias.toLowerCase()); return { alias, path: r.path.trim() };
  });
  const primary = body.primary === undefined ? (existing.primary || repos[0].alias) : body.primary;
  if (!repos.some(r => r.alias === primary)) throw appError(400, 'primary must name a repo');
  return { name: name.trim(), repos, primary };
}
const compositeDoneHead = prs => crypto.createHash('sha256').update(prs.map(p => `${p.repo}\t${p.pr_url}\t${p.head}`).join('\n')).digest('hex').slice(0, 40);
function parseQualifiedCommit(str) { const m = typeof str === 'string' && str.match(/^([a-zA-Z0-9._-]{1,64}):([0-9a-f]{40})$/); return m && m[1] !== '.' && m[1] !== '..' ? { repo: m[1], commit: m[2] } : null; }
module.exports = { isMultiRepoKey, multiRepoId, multiRepoKey, isMultiRepoThread, primaryRepo, memberRepo, sanitizeAlias, normalizeMultiRepoInput, compositeDoneHead, parseQualifiedCommit };
