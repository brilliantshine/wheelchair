'use strict';
const { isMultiRepoThread, primaryRepo } = require('./multi-repo.js');

const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { appError } = require('./state.js');
const git = promisify(execFile);
const rounds = require('./rounds.js');
const FILES = ['MAP.md', 'IDEA.md', 'PLAN.md'];
const cache = new Map();
const frozenCache = new Map();
const validSlug = (slug) => typeof slug === 'string' && /^[a-z0-9][a-z0-9._-]{0,79}$/.test(slug) && slug !== '.' && slug !== '..';
const validThreadId = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(id);

function parseLink(href) {
  // The query value has already been decoded once. Compare literal path segments.
  if (!href || /[%\\?#\u0000-\u001f\u007f]/.test(href)) return null;
  const text = href.replace(/:[0-9]+$/, '');
  if (text.includes(':')) return null;
  const absolute = text.startsWith('/');
  const parts = text.replace(/^(\/|\.\/)/, '').split('/');
  if (parts.some(part => !part || part === '.' || part === '..')) return null;
  const [docs, plans, slug, file] = parts.slice(-4);
  if (docs !== 'docs' || plans !== 'plans' || !validSlug(slug) || !FILES.includes(file)) return null;
  if (!absolute) return parts.length === 4 ? { slug, file } : null;

  const checkout = parts.slice(0, -4);
  const worktree = '/' + checkout.join('/');
  const single = checkout.at(-2) === 'wc' && validThreadId(checkout.at(-1));
  const multi = checkout.at(-3) === 'workspaces' && validThreadId(checkout.at(-2));
  if (single && multi) return null;
  if (single) {
    return { slug, file, worktree, id: checkout.at(-1), alias: null };
  }
  if (multi) {
    return { slug, file, worktree, id: checkout.at(-2), alias: checkout.at(-1) };
  }
  return null;
}

function matchesCheckout(thread, link) {
  if (!link.worktree) return true;
  // Archive and export keep the own checkout field when its identity is known.
  // Archive receipts can also include worker checkouts and do not identify the primary.
  const repo = primaryRepo(thread);
  if (isMultiRepoThread(thread) && repo.alias !== thread.multi_repo.primary) return false;
  return repo.alias === link.alias && repo.worktree === link.worktree;
}

async function resolveLink(hub, ownerId, href) {
  const missing = () => appError(404, 'document not found');
  if (!validThreadId(ownerId)) throw missing();
  const owner = await hub.threadSnapshot(ownerId);
  const link = parseLink(href);
  if (!link) throw missing();
  let thread = link.id && link.id !== owner.id ? await hub.threadSnapshot(link.id) : owner;
  if (!matchesCheckout(thread, link)) throw missing();

  if (!rounds.forSlug(thread, link.slug) && !thread.slug && !thread.target_pr) {
    const remote = require('./remote-plan.js');
    if (await remote.isRemote(hub, thread)) {
      remote.refresh(hub, thread);
      return { pending: true };
    }
    const views = require('./views.js');
    const slug = await views.discoverSlug(thread, hub);
    if (validSlug(slug)) {
      const saved = await views.recordSlug(hub, structuredClone(thread), slug);
      if (saved) thread = await hub.threadSnapshot(thread.id);
    }
  }
  const round = rounds.forSlug(thread, link.slug);
  if (!round || !matchesCheckout(thread, link)) throw missing();
  return { thread: thread.id, file: link.file, ...(round.ended_at ? { slug: link.slug } : {}) };
}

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
// Frozen rounds are read by their recorded primary repository commit, never by a moving branch.
async function readRound(hub, thread, slug, file) {
  const round = rounds.forSlug(thread, slug);
  if (!round || !round.ended_at || !FILES.includes(file)) throw appError(404, 'document not found');
  const repo = primaryRepo(thread), tip = round.tips?.[repo.alias || 'primary'];
  if (!/^[0-9a-f]{40,64}$/.test(tip || '')) throw appError(404, 'document not found');
  const remote = require('./remote-plan.js');
  if (hub && await remote.isRemote(hub, thread)) {
    try { return (await remote.call(hub, thread, 'read', { slug, file, commit: tip })).content; }
    catch (error) { if (error.status === 400 || error.status === 404) throw appError(404, 'document not found'); throw appError(502, `Couldn't reach ${thread.machine}`); }
  }
  try {
    const object = `${tip}:docs/plans/${slug}/${file}`;
    const size = Number((await git('git', ['-C', repo.path, 'cat-file', '-s', object])).stdout.trim());
    if (!Number.isFinite(size) || size > MAX_PLAN_FILE) throw new Error('too large');
    return (await git('git', ['-C', repo.path, 'show', object], { encoding: 'buffer', maxBuffer: MAX_PLAN_FILE + 1 })).stdout;
  } catch { throw appError(404, 'document not found'); }
}
async function earlierRounds(thread, hub) {
  return Promise.all(rounds.earlier(thread).map(async round => {
    const base = { n: round.n, title: round.title, slug: round.slug };
    if (!round.slug) return { ...base, documents: [] };
    const repo = primaryRepo(thread), tip = round.tips?.[repo.alias || 'primary'];
    if (!/^[0-9a-f]{40,64}$/.test(tip || '')) return { ...base, documents: [], unavailable: true };
    const key = JSON.stringify([thread.machine, repo.path, repo.alias, tip, round.slug]);
    if (frozenCache.has(key)) return { ...base, documents: frozenCache.get(key) };
    try {
      if (!hub || !await require('./remote-plan.js').isRemote(hub, thread)) await git('git', ['-C', repo.path, 'cat-file', '-e', `${tip}^{commit}`]);
      const documents = (await Promise.all(FILES.map(async file => {
        try { await readRound(hub, thread, round.slug, file); return file; } catch (e) { if (e.status === 404) return null; throw e; }
      }))).filter(Boolean);
      frozenCache.set(key, documents);
      return { ...base, documents };
    } catch { return { ...base, documents: [], unavailable: true }; }
  }));
}
function clearCache() { cache.clear(); frozenCache.clear(); }
module.exports = { readRound, earlierRounds, clearCache, FILES, eligible, list, readLive, resolveLink, retainedFile, validSlug };
