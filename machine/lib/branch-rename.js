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
    return { result: 'later', reason: 'rename not yet available' };
  });
}

module.exports = { renameThreadBranch };
