'use strict';
const { execFile, spawnSync } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

function hiddenPrefix(name) {
  if (name.startsWith('wc/')) return 'wc/';
  if (name.startsWith('wc-tools/')) return 'wc-tools/';
  const old = /^wc-[^-\/]+-w\d+$/.exec(name);
  return old ? old[0] : null;
}

function nameProblem(name) {
  if (typeof name !== 'string' || !name || name.startsWith('-') || spawnSync('git', ['check-ref-format', '--branch', name], { stdio: 'ignore' }).status !== 0) return { code: 'invalid', message: "That isn't a valid branch name." };
  const hidden = hiddenPrefix(name);
  return hidden ? { code: 'hidden', message: `Names starting with ${hidden} are used by threads. Pick another.` } : null;
}

async function list(repo) {
  const { stdout } = await exec('git', ['-C', repo, 'ls-remote', '--symref', 'origin', 'HEAD', 'refs/heads/*'], { env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 60000 });
  const defaultBranch = /^ref: refs\/heads\/(.+)\s+HEAD$/m.exec(stdout)?.[1];
  if (!defaultBranch) throw new Error('could not determine default branch');
  const branches = stdout.split('\n').map(line => /^[0-9a-f]+\s+refs\/heads\/(.+)$/.exec(line)?.[1]).filter(name => name && !hiddenPrefix(name));
  return { default: defaultBranch, branches };
}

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

async function create(repo, { name, from } = {}) {
  const run = (...args) => exec('git', ['-C', repo, ...args], { env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, timeout: 60000 });
  const refused = (code, message, reason) => ({ outcome: 'refused', code, message, ...(reason ? { reason } : {}) });
  const problem = nameProblem(name);
  if (problem) return refused(problem.code, problem.message);
  if (!from) {
    try { from = (await list(repo)).default; } catch (_) { return refused('unreachable', "Couldn't reach GitHub. Nothing was created."); }
  }
  const source = await fetchBase(repo, from);
  if (!source.ok) return source.code === 'base_missing' ? refused('source_missing', `${from} no longer exists on GitHub.`) : refused('unreachable', "Couldn't reach GitHub. Nothing was created.");
  const ref = `refs/heads/${name}`;
  const read = async () => (await run('ls-remote', '--heads', 'origin', ref)).stdout.trim().split(/\s+/)[0] || null;
  try { if (await read()) return refused('exists', `${name} already exists.`); } catch (_) { return refused('unreachable', "Couldn't reach GitHub. Nothing was created."); }
  try {
    await run('push', '--no-verify', '--no-follow-tags', `--force-with-lease=${ref}:`, 'origin', `${source.commit}:${ref}`);
    return { outcome: 'created', name, commit: source.commit };
  } catch (error) {
    let actual;
    try { actual = await read(); } catch (_) { return refused('unreachable', "Couldn't reach GitHub. Nothing was created."); }
    if (actual === source.commit) return { outcome: 'created', name, commit: source.commit };
    if (actual) return refused('exists', `${name} already exists.`);
    const reason = (error.stderr || error.message).trim();
    if (/permission denied|permission to .+ denied to |returned error: 403|not authorized|access denied|write access/i.test(reason)) return refused('no_push', "This machine's GitHub account can't push to this repository.");
    return refused('rule', `GitHub's rules don't allow creating ${name}.`, reason);
  }
}
module.exports = { hiddenPrefix, nameProblem, list, create, fetchBase, missingMessage };
