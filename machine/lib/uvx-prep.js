'use strict';

const { spawn } = require('node:child_process');
const { interopEnv } = require('./win-env');

const UNITY_FETCH_ARGS = ['--from', 'mcpforunityserver', 'mcp-for-unity', '--help'];
const lookups = new WeakMap();

function createUvxPrep({ detected, winEnv, fetchArgs, label, now = Date.now, run = runFetch }) {
  let fetchState;
  async function command() {
    let shared = lookups.get(winEnv);
    if (!shared) { shared = {}; lookups.set(winEnv, shared); }
    if (shared.cached && now() - shared.cached.at < 600000) return shared.cached.path;
    if (!shared.lookup) shared.lookup = (async () => {
      const result = await winEnv.ps(`# wc:uvxpath e30=\n(Get-Command uvx.exe -ErrorAction SilentlyContinue).Source`, { timeoutMs: 10000 });
      if (result.code || !result.stdout.trim()) throw new Error('uvx.exe not found');
      const path = winEnv.toLinux(result.stdout.trim());
      shared.cached = { path, at: now() };
      return path;
    })().finally(() => { shared.lookup = null; });
    return shared.lookup;
  }
  return async function prepare({ poll = false } = {}) {
    if (!detected.kernel) return { command: 'uvx' };
    if (!detected.interop) return { command: null, message: `Windows interop is off in WSL; turn it on to set up ${label}.` };
    let path;
    try { path = await command(); } catch { return { command: null, message: 'Install uv on Windows first: https://docs.astral.sh/uv/getting-started/installation/' }; }
    if (!poll && (!fetchState || fetchState.state === 'failed')) {
      fetchState = { state: 'running' };
      Promise.resolve().then(() => run(path, fetchArgs)).then(() => { fetchState = { state: 'ready' }; }, error => { fetchState = { state: 'failed', reason: error.message || String(error) }; });
    }
    return { command: path, ...(fetchState ? { fetch: { ...fetchState } } : {}) };
  };
}

function createUnityPrep(options) {
  return createUvxPrep({ ...options, fetchArgs: UNITY_FETCH_ARGS, label: 'MCP for Unity' });
}

function runFetch(program, args = UNITY_FETCH_ARGS) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { env: interopEnv(process.env), stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '', timedOut = false;
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4096); });
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, 300000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      if (timedOut) reject(new Error('process timed out'));
      else if (code !== 0) reject(new Error(stderr.split(/\r?\n/).filter(line => line.trim()).pop()?.slice(0, 300) || `process exited with code ${code}`));
      else resolve();
    });
  });
}
module.exports = { createUvxPrep, createUnityPrep, runFetch };
