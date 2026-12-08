'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { appError } = require('./state.js');
const { primaryRepo } = require('./multi-repo.js');
const remote = require('./remote-plan.js');
const execFileAsync = promisify(execFile);

async function resolveMember(hub, thread, cardId) {
  const missing = () => appError(404, 'archived diagram not found');
  const card = (thread.cards || []).find(c => c.id === cardId && ['artifact', 'diagram'].includes(c.kind) && c.format === 'mockup' && !c.retracted_at);
  if (!card) throw missing();
  const name = card.kind === 'artifact' ? card.artifact : card.graph;
  const dir = card.kind === 'artifact' ? 'artifacts' : 'graphs';
  if (!require('./documents.js').validSlug(card.plan) || typeof name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) || name.includes('..')) throw missing();
  const repo = primaryRepo(thread);
  const source = thread.archived ? 'branch' : repo.worktree ? 'worktree' : 'commit';
  let content;
  if (source !== 'worktree' && !require('./multi-repo.js').isMultiRepoThread(thread) && !await remote.isRemote(hub, thread)) {
    const ref = source === 'branch' ? thread.branch : thread.checkout_sha;
    const object = `docs/plans/${card.plan}/${dir}/${name}.html`;
    if (!ref) throw missing();
    try {
      const listed = (await execFileAsync('git', ['-C', thread.project, 'ls-tree', '-z', ref, '--', object], { maxBuffer: 64 * 1024 })).stdout;
      const entries = listed.split('\0').filter(Boolean).map(entry => {
        const tab = entry.indexOf('\t');
        return tab < 0 ? null : { metadata: entry.slice(0, tab).split(' '), path: entry.slice(tab + 1) };
      });
      if (entries.length !== 1 || !entries[0] || !['100644', '100755'].includes(entries[0].metadata[0]) || entries[0].metadata[1] !== 'blob' || entries[0].path !== object) throw missing();
      const objectRef = `${ref}:${object}`;
      const size = Number((await execFileAsync('git', ['-C', thread.project, 'cat-file', '-s', objectRef], { maxBuffer: 1024 })).stdout.trim());
      if (!Number.isSafeInteger(size) || size > 2 * 1024 * 1024) throw missing();
      content = (await execFileAsync('git', ['-C', thread.project, 'show', objectRef], { maxBuffer: 2 * 1024 * 1024 + 1024 })).stdout;
    } catch { throw missing(); }
  }
  else if (source === 'worktree' && !await remote.isRemote(hub, thread)) {
    try {
      const root = await fs.realpath(repo.worktree);
      const plan = path.join(root, 'docs', 'plans', card.plan);
      const directory = path.join(plan, dir);
      if (await fs.realpath(directory) !== directory) throw missing();
      content = (await require('../server.js').readDiagramFile(path.join(directory, `${name}.html`), plan, 'html', true)).bytes.toString('utf8');
    } catch { throw missing(); }
  } else {
    try {
      const input = { slug: card.plan, file: `${dir}/${name}.html`, source };
      if (source === 'worktree') input.worktree = repo.worktree;
      if (source === 'commit') input.commit = thread.checkout_sha;
      content = (await remote.call(hub, thread, 'read-mockup', input)).content;
    } catch (error) {
      if (error.status === 400 || error.status === 404) throw missing();
      throw appError(502, `Couldn't reach ${thread.machine}`);
    }
  }
  return { content, name, width: card.width, height: card.height, title: card.title };
}
module.exports = { resolveMember };
