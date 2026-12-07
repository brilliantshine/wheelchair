'use strict';
const { execFile, spawn } = require('node:child_process');
const path = require('node:path');
const readline = require('node:readline');
const { promisify } = require('node:util');

const shellQuote = value => `'${String(value).replace(/'/g, `'\\''`)}'`;
const run = promisify(execFile);

async function prepareStop({ root, session, cwd, trust, env }) {
  const version = await run('codex', ['--version'], { env, encoding: 'utf8', timeout: 5000 }).catch(() => null);
  if (!version) return { mode: 'none' };
  const match = /^codex-cli (\d+)\.(\d+)\.(\d+)\s*$/.exec(version.stdout || '');
  if (!match) return { mode: 'none' };
  const [, major, minor] = match.map(Number);
  const supported = major > 0 || minor >= 172;
  const command = [path.join(root, 'machine', 'hook.sh'), 'codex', session, '--structured-stop'].map(shellQuote).join(' ');
  const registration = `hooks.Stop=[{hooks=[{type="command",command=${JSON.stringify(command)}}]}]`;
  const args = ['app-server', ...(trust ? ['-c', trust] : []), ...(supported ? ['-c', registration] : [])];
  const result = await new Promise(resolve => {
    let settled = false;
    let child;
    const responses = {};
    const finish = value => { if (settled) return; settled = true; clearTimeout(timer); child?.kill(); resolve(value); };
    const timer = setTimeout(() => finish(null), 8000);
    try { child = spawn('codex', args, { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] }); } catch { finish(null); return; }
    child.on('error', () => finish(null));
    child.on('exit', () => finish(null));
    const send = (id, method, params) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const lines = readline.createInterface({ input: child.stdout });
    lines.on('line', line => {
      let message; try { message = JSON.parse(line); } catch { return; }
      if (message.id === 1 && message.result) {
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'initialized' }) + '\n');
        send(2, 'configRequirements/read', {});
        send(3, 'config/read', { cwd, includeLayers: false });
        if (supported) send(4, 'hooks/list', { cwds: [cwd] });
      } else if ([2, 3, 4].includes(message.id)) {
        if (message.error || !message.result) return finish(null);
        responses[message.id] = message.result;
        if (responses[2] && responses[3] && (!supported || responses[4])) finish(responses);
      }
    });
    child.stdin.on('error', () => finish(null));
    send(1, 'initialize', { clientInfo: { name: 'wheelchair', version: '1' } });
  });
  const req = result?.[2];
  const config = result?.[3]?.config;
  if (!req || !Object.hasOwn(req, 'requirements') || !config || typeof config !== 'object') return { mode: 'none' };
  const requirements = req.requirements;
  if (requirements !== null && (typeof requirements !== 'object' || Array.isArray(requirements))) return { mode: 'none' };
  if (requirements !== null && !Object.hasOwn(requirements, 'allowManagedHooksOnly')) return { mode: 'none' };
  const managed = requirements?.allowManagedHooksOnly;
  if (managed != null && typeof managed !== 'boolean') return { mode: 'none' };
  const features = config.features;
  if (features != null && (typeof features !== 'object' || Array.isArray(features))) return { mode: 'none' };
  if (features?.hooks != null && typeof features.hooks !== 'boolean') return { mode: 'none' };
  if (managed === true || features?.hooks === false) return { mode: 'none' };
  if (!supported) return { mode: 'legacy' };
  const entries = result[4]?.data?.flatMap(item => item.hooks || []) || [];
  const own = entries.filter(item => item.source === 'sessionFlags' && item.command === command && item.key === '/<session-flags>/config.toml:stop:0:0' && item.enabled && /^sha256:[a-f0-9]{64}$/.test(item.currentHash || ''));
  if (own.length !== 1) return { mode: 'none' };
  const state = `hooks.state={${JSON.stringify(own[0].key)}={trusted_hash=${JSON.stringify(own[0].currentHash)}}}`;
  return { mode: 'structured-stop', args: ['-c', registration, '-c', state] };
}
module.exports = { prepareStop };
