'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { appError } = require('./state.js');
const { primaryRepo } = require('./multi-repo.js');
const remote = require('./remote-plan.js');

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
  if (source === 'worktree' && !await remote.isRemote(hub, thread)) {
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
