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
