'use strict';

const path = require('path');
const { matches } = require('./thread-branch');

async function renameThreadBranch(service, input, { command, commandAsync, limitMs = 6000 }) {
  const deadline = Date.now() + limitMs;
  if (!input || !matches(input.from, input.thread_id) || !matches(input.to, input.thread_id)
      || input.from === input.to || typeof input.project !== 'string' || !path.isAbsolute(input.project)
      || (input.multi_repo !== undefined && (!input.multi_repo || typeof input.multi_repo !== 'object' || Array.isArray(input.multi_repo)))) {
    throw Object.assign(new Error('invalid branch rename request'), { status: 400 });
  }
  return service.withThreadLock(input.thread_id, async () => {
    if (Date.now() >= deadline) return { result: 'later', reason: 'request expired' };
    const lead = Object.values(service.sessions).filter(session => session.thread_id === input.thread_id && session.role === 'lead' && session.worktree)
      .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))[0];
    if (!lead) return { result: 'later', reason: 'lead checkout not found' };
    if (Boolean(lead.repos) !== Boolean(input.multi_repo)) return { result: 'later', reason: 'workspace type differs' };
    const members = lead.repos ? Object.values(lead.repos).map(({ path, worktree }) => ({ path, worktree }))
      : [{ path: input.project, worktree: lead.worktree }];
    if (!members.length || members.some(member => typeof member.path !== 'string' || typeof member.worktree !== 'string'))
      return { result: 'later', reason: 'workspace is incomplete' };
    return { result: 'later', reason: 'rename not yet available' };
  });
}

module.exports = { renameThreadBranch };
