'use strict';
const { primaryRepo } = require('./multi-repo.js');

const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { appError } = require('./state.js');
const git = promisify(execFile);
const FILES = ['MAP.md', 'IDEA.md', 'PLAN.md'];
const cache = new Map();
const validSlug = (slug) => typeof slug === 'string' && /^[a-z0-9][a-z0-9._-]{0,79}$/.test(slug) && slug !== '.' && slug !== '..';

async function eligible(thread, file) {
  if (!validSlug(thread.slug) || !primaryRepo(thread).worktree || !FILES.includes(file)) return null;
  try {
    const dir = path.join(primaryRepo(thread).worktree, 'docs', 'plans', thread.slug);
    const candidate = path.join(dir, file);
    const stat = await fs.lstat(candidate);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return null;
    const [realDir, realFile] = await Promise.all([fs.realpath(dir), fs.realpath(candidate)]);
    if (!realFile.startsWith(realDir + path.sep)) return null;
    return candidate;
  } catch { return null; }
}

// A plan file inside a thread's retained Archive checkout. The checkout must be a real directory (never a
// link), and every component from it down to the file must be real too: the file's canonical path has to
// be exactly the checkout's canonical path plus docs/plans/<slug>/<parts>. A link anywhere in that chain
// (the docs, plans, slug or artifacts directory, or the file) sends the read to the saved ref instead.
const MAX_PLAN_FILE = 2 * 1024 * 1024;
async function retainedFile(checkout, slug, parts) {
  if (typeof checkout !== 'string' || !path.isAbsolute(checkout) || !validSlug(slug) || !parts.length) return null;
  if (parts.some((part) => typeof part !== 'string' || !part || part === '.' || part === '..' || /[\\/]/.test(part))) return null;
  try {
    if (!(await fs.lstat(checkout)).isDirectory()) return null;
    const root = await fs.realpath(checkout);
    const candidate = path.join(root, 'docs', 'plans', slug, ...parts);
    const stat = await fs.lstat(candidate);
    if (!stat.isFile() || stat.size > MAX_PLAN_FILE) return null;
    if (await fs.realpath(candidate) !== candidate) return null;
    return candidate;
  } catch { return null; }
}

async function readLive(thread, file) {
  const candidate = await eligible(thread, file);
  if (candidate) {
    try { return await fs.readFile(candidate); } catch {}
  }
  throw appError(404, 'document not found');
}

async function list(thread, hub) {
  if (!validSlug(thread.slug)) return [];
  if (hub && await require('./remote-plan.js').isRemote(hub, thread)) return require('./remote-plan.js').cached(hub, thread);
  // An Archive that still holds the thread's own checkout lists its files from there, then from the ref.
  const held = thread.archived ? require('./archive-confirmed.js').checkoutState(thread) : null;
  const retained = held?.state === 'retained';
  if (!thread.archived || retained) {
    const results = await Promise.all(FILES.map((file) => (retained ? retainedFile(held.path, thread.slug, [file]) : eligible(thread, file))));
    const found = FILES.filter((_, i) => results[i]);
    if (!thread.archived || found.length) return found;
  }
  if (!thread.branch || !thread.project) return [];
  const tip = await git('git', ['-C', primaryRepo(thread).path, 'rev-parse', thread.branch]).then((r) => r.stdout.trim()).catch(() => null);
  if (!tip) return [];
  const key = JSON.stringify([thread.id, thread.branch, thread.slug, tip]);
  if (!cache.has(key)) {
    cache.set(key, Promise.all(FILES.map(async (file) => {
      try { const result = await git('git', ['-C', primaryRepo(thread).path, 'cat-file', '-s', `${tip}:docs/plans/${thread.slug}/${file}`]); return Number(result.stdout.trim()) <= 2 * 1024 * 1024 ? file : null; } catch { return null; }
    })).then((files) => files.filter(Boolean)));
  }
  return cache.get(key);
}
function clearCache() { cache.clear(); }
module.exports = { clearCache, FILES, eligible, list, readLive, retainedFile, validSlug };
