'use strict';
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const path = require('node:path');
const { die, validSlug } = require('./values');
const { matches, idOnly } = require('../thread-branch');
const fsp = require('node:fs/promises');
const fs = require('node:fs');
const { planState } = require('../plan-revision.js');

const gitAsync = promisify(execFile);

const PLAN_FILES = ['MAP.md', 'IDEA.md', 'PLAN.md'];
const ARCHIVED_ARTIFACT = /^(artifacts|graphs)\/[A-Za-z0-9][A-Za-z0-9._-]*\.(json|html)$/;
async function planFiles(input, sessions = {}) {
  const { thread_id, project, default_branch, slug, action, file } = input;
  const validReadFile = PLAN_FILES.includes(file) || file === 'COMPLETION.md' || (typeof file === 'string' && ARCHIVED_ARTIFACT.test(file) && !file.includes('..'));
  if (typeof thread_id !== 'string' || !/^[0-9a-f]{12}$/.test(thread_id) || typeof project !== 'string' || !path.isAbsolute(project) || !['discover', 'list', 'read', 'check-mockups', 'read-mockup', 'read-worktree-plan'].includes(action)) die('invalid plan request');
  if (input.branch !== undefined && !matches(input.branch, thread_id)) die('invalid plan request');
  if (action === 'discover' && (typeof default_branch !== 'string' || !default_branch || default_branch.startsWith('-') || default_branch.includes('\0'))) die('invalid plan request');
  if (default_branch !== undefined && default_branch !== null && (typeof default_branch !== 'string' || !default_branch || default_branch.startsWith('-') || default_branch.includes('\0'))) die('invalid plan request');
  if (action !== 'discover' && !validSlug(slug)) die('invalid slug');
  if (action === 'read' && !validReadFile) die('invalid file');
  const mockupName = name => typeof name === 'string' && /^(artifacts|graphs)\/[A-Za-z0-9][A-Za-z0-9._-]*\.html$/.test(name) && !name.includes('..');
  if (input.commit !== undefined && (typeof input.commit !== 'string' || !/^[0-9a-f]{40}$/.test(input.commit))) die('invalid commit');
  if (input.revision !== undefined && input.revision !== true) die('invalid revision');
  if (action === 'check-mockups' && (!Array.isArray(input.files) || !input.files.length)) die('invalid files');
  if (action === 'read-mockup' && (!mockupName(file) || !['worktree', 'commit', 'branch'].includes(input.source))) die('invalid file or source');
  if (action === 'check-mockups') for (const name of input.files) if (!mockupName(name)) die(`invalid file: ${name}`);
  try { if (!(await fsp.stat(project)).isDirectory()) die('invalid project'); await fsp.stat(path.join(project, '.git')); } catch (error) { if (error.status) throw error; die('invalid project'); }
  const branch = input.branch === undefined ? idOnly(thread_id) : input.branch;
  const git = async (...args) => (await gitAsync('git', ['-C', project, ...args], { maxBuffer: 4 * 1024 * 1024 })).stdout;
  const missing = () => Object.assign(new Error('not found'), { status: 404 });
  try { await git('rev-parse', '--git-dir'); if (default_branch) await git('check-ref-format', '--branch', default_branch); } catch { die('invalid project or default branch'); }
  // Exact reads distinguish a missing source from a refused source and from
  // transient I/O failures, which must remain retryable by the caller.
  const exactResult = async (fn, errorMessage = 'exact mockup read failed') => {
    try { return { content: await fn() }; }
    catch (error) {
      if (error.exactAbsent) return { absent: true };
      if (error.exactUnsafe) return { unsafe: true };
      throw Object.assign(new Error(errorMessage), { status: 503 });
    }
  };
  const exactAbsent = () => Object.assign(new Error('absent'), { exactAbsent: true });
  const exactUnsafe = () => Object.assign(new Error('unsafe'), { exactUnsafe: true });
  const exactWorktree = async (name, { requireBranch = false } = {}) => {
    if (typeof input.worktree !== 'string' || !path.isAbsolute(input.worktree)) throw exactUnsafe();
    const root = await fsp.realpath(input.worktree).catch(error => { if (requireBranch && error.code === 'ENOENT') throw exactAbsent(); throw error; });
    if (requireBranch && root !== path.resolve(input.worktree)) throw exactUnsafe();
    const registered = Object.values(sessions).some(s => s.thread_id === thread_id && s.status !== 'stopped' && s.worktree === input.worktree);
    if (requireBranch || !registered) {
      const common = (await git('rev-parse', '--git-common-dir')).trim();
      const wt = async (...args) => (await gitAsync('git', ['-C', root, ...args])).stdout.trim();
      const wtCommon = await wt('rev-parse', '--git-common-dir');
      if (await fsp.realpath(path.resolve(project, common)) !== await fsp.realpath(path.resolve(root, wtCommon)) || await wt('branch', '--show-current') !== branch) throw exactUnsafe();
    }
    const parts = ['docs', 'plans', slug, ...name.split('/')];
    let target = root;
    let stat;
    for (const [i, part] of parts.entries()) {
      target = path.join(target, part);
      try { stat = await fsp.lstat(target); } catch (e) { if (e.code === 'ENOENT') throw exactAbsent(); throw e; }
      if (stat.isSymbolicLink() || (i < parts.length - 1 ? !stat.isDirectory() : !stat.isFile())) throw exactUnsafe();
    }
    const handle = await fsp.open(target, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK | fs.constants.O_NOFOLLOW);
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.dev !== stat.dev || opened.ino !== stat.ino || await fsp.realpath(target) !== target) throw exactUnsafe();
      if (opened.size > 2 * 1024 * 1024) throw Error('too large');
      const bytes = Buffer.alloc(opened.size + 1);
      let length = 0;
      while (length < bytes.length) { const r = await handle.read(bytes, length, bytes.length - length, length); if (!r.bytesRead) break; length += r.bytesRead; }
      if (length !== opened.size) throw Error('changed');
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length));
    } finally { await handle.close(); }
  };
  const worktreeRead = async name => {
    try {
      if (typeof input.worktree !== 'string' || !path.isAbsolute(input.worktree)) throw Error();
      const root = await fsp.realpath(input.worktree);
      const registered = Object.values(sessions).some(s => s.thread_id === thread_id && s.status !== 'stopped' && s.worktree === input.worktree);
      if (!registered) {
        const common = (await git('rev-parse', '--git-common-dir')).trim();
        const wt = async (...args) => (await gitAsync('git', ['-C', root, ...args])).stdout.trim();
        const wtCommon = await wt('rev-parse', '--git-common-dir');
        if (await fsp.realpath(path.resolve(project, common)) !== await fsp.realpath(path.resolve(root, wtCommon)) || await wt('branch', '--show-current') !== branch) throw Error();
      }
      const dir = path.join(root, 'docs', 'plans', slug, name.split('/')[0]);
      if (await fsp.realpath(dir) !== dir) throw Error();
      const target = await fsp.realpath(path.join(dir, name.split('/')[1]));
      if (path.dirname(target) !== dir) throw Error();
      const stat = await fsp.stat(target);
      if (!stat.isFile() || stat.size > 2 * 1024 * 1024) throw Error();
      return await fsp.readFile(target, 'utf8');
    } catch { throw Object.assign(new Error(`invalid or missing file: ${name}`), { status: action === 'check-mockups' ? 400 : 404 }); }
  };
  if (action === 'read-worktree-plan') return exactResult(() => exactWorktree('PLAN.md', { requireBranch: true }), 'exact worktree plan read failed');
  if ((action === 'check-mockups' && input.worktree !== undefined) || (action === 'read-mockup' && input.source === 'worktree')) {
    if (action === 'check-mockups') { for (const name of input.files) await worktreeRead(name); return { ok: true }; }
    if (input.exact === true) return exactResult(() => exactWorktree(file));
    return { content: await worktreeRead(file) };
  }
  if ((action === 'check-mockups' && !input.commit) || (action === 'read-mockup' && input.source === 'commit' && !input.commit)) die('invalid commit');
  try {
    let ref = input.commit || branch;
    try { await git('rev-parse', '--verify', `${ref}^{commit}`); }
    catch {
      if (input.commit || !['read', 'read-mockup'].includes(action)) throw missing();
      ref = `origin/${branch}`;
      await git('rev-parse', '--verify', `${ref}^{commit}`);
    }
    if (action === 'discover') {
      let base;
      try { base = (await git('merge-base', ref, `origin/${default_branch}`)).trim(); }
      catch { base = (await git('merge-base', ref, default_branch)).trim(); }
      const added = await git('diff', '--name-only', '--diff-filter=A', base, ref, '--', 'docs/plans');
      const existing = new Set((await git('ls-tree', '--name-only', base, 'docs/plans/')).split('\n').map(line => line.trim().split('/').pop()).filter(Boolean));
      const names = new Set();
      for (const line of added.split('\n')) { const match = line.match(/docs\/plans\/([^/]+)\//); if (match && !existing.has(match[1])) names.add(match[1]); }
      // The hub knows which plans belong to finished rounds, so it gets every new directory; `slug` serves older hubs.
      return { slug: names.size === 1 ? [...names][0] : null, slugs: [...names] };
    }
    const object = name => `${ref}:docs/plans/${slug}/${name}`;
    const eligible = async name => { try { return Number((await git('cat-file', '-s', object(name))).trim()) <= 2 * 1024 * 1024; } catch { return false; } };
    const mockupBlob = async name => {
      try {
        const entry = (await git('ls-tree', ref, '--', `docs/plans/${slug}/${name}`)).trim();
        if (!/^100(644|755) blob [0-9a-f]{40}\t/.test(entry) || !await eligible(name)) throw Error();
        return await git('show', object(name));
      } catch { throw Object.assign(new Error(`invalid or missing file: ${name}`), { status: action === 'check-mockups' ? 400 : 404 }); }
    };
    if (action === 'check-mockups') { for (const name of input.files) await mockupBlob(name); return { ok: true }; }
    if (action === 'read-mockup' && input.exact === true) return exactResult(async () => {
      const target = `docs/plans/${slug}/${file}`;
      const listed = await git('ls-tree', '-z', ref, '--', target);
      if (!listed) {
        const parts = target.split('/');
        for (let i = 1; i < parts.length; i++) {
          const parent = await git('ls-tree', '-z', ref, '--', parts.slice(0, i).join('/'));
          if (!parent) throw exactAbsent();
          if (!parent.startsWith('040000 tree ')) throw exactUnsafe();
        }
        throw exactAbsent();
      }
      const match = /^100(?:644|755) blob ([0-9a-f]+)\t([^\0]+)\0$/.exec(listed);
      if (!match || match[2] !== target) throw exactUnsafe();
      const size = Number((await git('cat-file', '-s', match[1])).trim());
      if (!Number.isSafeInteger(size) || size > 2 * 1024 * 1024) throw Error('invalid size');
      const { stdout } = await gitAsync('git', ['-C', project, 'cat-file', 'blob', match[1]], { maxBuffer: 2 * 1024 * 1024 + 1024, encoding: 'buffer' });
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout);
    });
    if (action === 'read-mockup') return { content: await mockupBlob(file) };
    if (action === 'read') { if (!await eligible(file)) throw missing(); return { content: await git('show', object(file)) }; }
    const checks = await Promise.all(PLAN_FILES.map(eligible));
    const files = PLAN_FILES.filter((_, i) => checks[i]);
    const content = files.includes('PLAN.md') ? await git('show', object('PLAN.md')) : '';
    // Additive: the committed plan revision, read from the same commit as the status above.
    if (input.revision === true) {
      const pinned = await planState(git, ref, slug);
      return { files, status: pinned.status, plan_head: pinned.head, plan_revision: pinned.revision };
    }
    return { files, status: content.match(/^status:\s*([^\s#]+)/m)?.[1] || null };
  } catch (error) { if (error.status) throw error; throw missing(); }
}
module.exports = { planFiles, gitAsync, PLAN_FILES, ARCHIVED_ARTIFACT };
