'use strict';
const { spawnSync, spawn } = require('node:child_process');

function command(program, args, options = {}, details = false) {
  const result = spawnSync(program, args, { encoding: 'utf8', ...options });
  // Optional commands (notably systemd-run and tailscale) may be absent.  Their
  // callers select the documented fallback instead of crashing the service.
  const output = result.error
    ? { ok: false, status: result.status ?? 127, stdout: result.stdout || '', stderr: result.stderr || result.error.message }
    : { ok: result.status === 0, status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
  if (details) { output.error = result.error; output.signal = result.signal || null; }
  return output;
}
// git refuses to commit when the machine has no user.name or user.email set ("empty ident
// name"). Fill only the missing ones for this one command; a configured identity is kept.
function gitIdentityArgs(cwd) {
  const value = (key) => { const r = command('git', ['-C', cwd, 'config', key]); return r.ok ? r.stdout.trim() : ''; };
  return [...(value('user.name') ? [] : ['-c', 'user.name=wheelchair']), ...(value('user.email') ? [] : ['-c', 'user.email=wheelchair@localhost'])];
}
// The same result as command(), without blocking the event loop: for anything slow (a git
// fetch can take many seconds), so /v1/status, hooks and other sessions keep being answered.
function commandAsync(program, args, options = {}) {
  return new Promise((resolve) => {
    let stdout = ''; let stderr = ''; let settled = false; let timer; let timedOut = false;
    const finish = (value) => { if (!settled) { settled = true; clearTimeout(timer); resolve(value); } };
    const { timeout, onSpawn, ...spawnOptions } = options;
    let child;
    try { child = spawn(program, args, { ...spawnOptions, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (error) { return finish({ ok: false, status: 127, stdout: '', stderr: error.message }); }
    try { onSpawn?.(child); } catch { /* a recording failure never stops the command */ }
    if (timeout != null) timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeout);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => finish({ ok: false, status: 127, stdout, stderr: stderr || error.message }));
    child.on('close', (status, signal) => finish(timedOut ? { ok: false, status: null, stdout, stderr: `${stderr}\ntimed out after ${timeout / 1000}s`, timedOut: true } : { ok: status === 0, status, signal: signal || null, stdout, stderr }));
  });
}
module.exports = { command, commandAsync, gitIdentityArgs };
