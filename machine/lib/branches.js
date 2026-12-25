'use strict';
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

function hiddenPrefix(name) {
  if (name.startsWith('wc/')) return 'wc/';
  if (name.startsWith('wc-tools/')) return 'wc-tools/';
  const old = /^wc-[^-\/]+-w\d+$/.exec(name);
  return old ? old[0] : null;
}

async function list(repo) {
  const { stdout } = await exec('git', ['-C', repo, 'ls-remote', '--symref', 'origin', 'HEAD', 'refs/heads/*'], { env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 60000 });
  const defaultBranch = /^ref: refs\/heads\/(.+)\s+HEAD$/m.exec(stdout)?.[1];
  if (!defaultBranch) throw new Error('could not determine default branch');
  const branches = stdout.split('\n').map(line => /^[0-9a-f]+\s+refs\/heads\/(.+)$/.exec(line)?.[1]).filter(name => name && !hiddenPrefix(name));
  return { default: defaultBranch, branches };
}
module.exports = { hiddenPrefix, list };

function missingMessage(base, alias) {
  return `${alias ? `${alias}: ` : ''}${base} no longer exists on GitHub. Pick another branch or create it again.`;
}
async function fetchBase(repo, base) {
  const run = (...args) => exec('git', ['-C', repo, ...args], { env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 60000 });
  try {
    await run('fetch', 'origin', `+refs/heads/${base}:refs/remotes/origin/${base}`);
    const { stdout } = await run('rev-parse', `refs/remotes/origin/${base}^{commit}`);
    return { ok: true, commit: stdout.trim() };
  } catch (error) {
    try {
      const { stdout } = await run('ls-remote', '--heads', 'origin', `refs/heads/${base}`);
      if (!stdout.trim()) return { ok: false, code: 'base_missing', message: missingMessage(base) };
    } catch (_) { /* Remote could not be reached. */ }
    return { ok: false, code: 'unreachable', message: "Couldn't reach GitHub." };
  }
}
module.exports.fetchBase = fetchBase;
module.exports.missingMessage = missingMessage;
