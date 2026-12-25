'use strict';
const fs = require('node:fs/promises');
const { O_RDONLY, O_NONBLOCK, O_NOFOLLOW } = require('node:fs').constants;
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { appError } = require('./state.js');
const { primaryRepo, isMultiRepoThread } = require('./multi-repo.js');
const remote = require('./remote-plan.js');
const rounds = require('./rounds.js');
const execFileAsync = promisify(execFile);
const LIMIT = 2 * 1024 * 1024;
const missing = () => appError(404, 'archived diagram not found');
const absent = () => Object.assign(missing(), { absent: true });
const unsafe = () => Object.assign(missing(), { unsafe: true });

async function resolveMember(hub, thread, cardId) {
  const card = (thread.cards || []).find(c => c.id === cardId && ['artifact', 'diagram'].includes(c.kind) && c.format === 'mockup' && !c.retracted_at);
  if (!card) throw missing();
  return resolveCard(hub, thread, card);
}

async function readGit(project, ref, object, exact) {
  const git = async (args, maxBuffer) => (await execFileAsync('git', ['-C', project, ...args], { maxBuffer })).stdout;
  // An empty tree lookup after resolving the commit proves absence. A missing
  // commit, an invalid object mode or a failing read does not.
  const commit = (await git(['rev-parse', '--verify', '--end-of-options', ref + '^{commit}'], 1024)).trim();
  const listed = await git(['ls-tree', '-z', commit, '--', object], 64 * 1024);
  if (!listed) {
    if (!exact) throw missing();
    // A file or symlink in place of a parent is a refused source, not absence.
    const parts = object.split('/');
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join('/');
      const entry = await git(['ls-tree', '-z', commit, '--', parent], 64 * 1024);
      if (!entry) throw absent();
      if (!entry.startsWith('040000 tree ')) throw unsafe();
    }
    throw absent();
  }
  const match = listed.match(/^100(?:644|755) blob ([0-9a-f]+)\t([^\0]+)\0$/);
  if (!match || match[2] !== object) throw unsafe();
  const size = Number((await git(['cat-file', '-s', match[1]], 1024)).trim());
  if (!Number.isSafeInteger(size) || size > LIMIT) throw missing();
  const { stdout } = await execFileAsync('git', ['-C', project, 'cat-file', 'blob', match[1]], { maxBuffer: LIMIT + 1024, encoding: 'buffer' });
  return exact ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(stdout) : stdout.toString('utf8');
}

async function readExactWorktree(root, object) {
  const base = await fs.realpath(root);
  const parts = object.split('/');
  let actual = base;
  for (const part of parts.slice(0, -1)) {
    actual = path.join(actual, part);
    if (!(await exactStat(actual)).isDirectory()) throw unsafe();
  }
  actual = path.join(actual, parts.at(-1));
  const expected = await exactStat(actual);
  if (!expected.isFile() || await fs.realpath(actual) !== actual) throw unsafe();
  const handle = await fs.open(actual, O_RDONLY | O_NONBLOCK | O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.dev !== expected.dev || stat.ino !== expected.ino || await fs.realpath(actual) !== actual) throw unsafe();
    if (stat.size > LIMIT) throw missing();
    const bytes = Buffer.alloc(stat.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await handle.read(bytes, length, bytes.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== stat.size) throw missing();
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, length));
  } finally { await handle.close(); }
}

async function exactStat(file) {
  try { return await fs.lstat(file); }
  catch (error) {
    if (error.code === 'ENOENT') throw absent();
    throw error;
  }
}

// Exact comparison reads preserve the distinction between absence and failure.
async function resolveCard(hub, thread, card, { exact = false } = {}) {
  const name = card.kind === 'artifact' ? card.artifact : card.graph;
  const dir = card.kind === 'artifact' ? 'artifacts' : 'graphs';
  if (!require('./documents.js').validSlug(card.plan) || typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..')) throw missing();
  const repo = primaryRepo(thread);
  const round = rounds.forSlug(thread, card.plan);
  const historical = round && round.n !== rounds.number(thread);
  const commit = historical ? round.tips?.[repo.alias || 'primary'] : thread.checkout_sha;
  const source = historical ? 'commit' : thread.archived ? 'branch' : repo.worktree ? 'worktree' : 'commit';
  const object = `docs/plans/${card.plan}/${dir}/${name}.html`;
  let content;
  if ((exact || !isMultiRepoThread(thread) || source === 'worktree') && !await remote.isRemote(hub, thread)) {
    try {
      if (source !== 'worktree') {
        const ref = source === 'branch' ? thread.branch : commit;
        if (!ref) throw missing();
        content = await readGit(repo.path, ref, object, exact);
      } else if (exact) {
        content = await readExactWorktree(repo.worktree, object);
      } else {
        const root = await fs.realpath(repo.worktree);
        const plan = path.join(root, 'docs', 'plans', card.plan);
        const directory = path.join(plan, dir);
        if (await fs.realpath(directory) !== directory) throw missing();
        content = (await require('../server.js').readDiagramFile(path.join(directory, `${name}.html`), plan, 'html', true)).bytes.toString('utf8');
      }
    } catch (error) {
      if (exact && (error.absent || error.unsafe)) throw error;
      if (exact && source === 'worktree' && ['EACCES', 'EPERM'].includes(error.code)) throw appError(502, 'mockup source temporarily unavailable');
      if (exact && source === 'worktree' && error.code === 'ENOENT') throw absent();
      throw missing();
    }
  } else {
    let result;
    try {
      const input = { slug: card.plan, file: `${dir}/${name}.html`, source };
      if (exact) input.exact = true;
      if (source === 'worktree') input.worktree = repo.worktree;
      if (source === 'commit') input.commit = commit;
      result = await remote.call(hub, thread, 'read-mockup', input);
    } catch (error) {
      if (error.status === 400 || (!exact && error.status === 404)) throw missing();
      throw appError(502, `Couldn't reach ${thread.machine}`);
    }
    if (exact && (!result || typeof result !== 'object' || Array.isArray(result))) throw missing();
    if (!exact && result == null) throw appError(502, `Couldn't reach ${thread.machine}`);
    if (exact && result.absent === true) throw absent();
    if (exact && result.unsafe === true) throw unsafe();
    content = result.content;
    if (exact && (typeof content !== 'string' || Buffer.byteLength(content) > LIMIT)) throw missing();
  }
  return { content, name, width: card.width, height: card.height, title: card.title };
}
module.exports = { resolveMember, resolveCard };
