'use strict';
// Exercises this checkout's service in a real systemd user environment on WSL.
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const scenarios = require('./windows-live-scenarios');
const unityDiscovery = require('../lib/win-unity');

const root = path.resolve(__dirname, '../..');
const servicePath = path.join(root, 'machine/service.js');
const wc = path.join(root, 'viewer/app/wc.js');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const id = crypto.randomBytes(6).toString('hex');
const unit = `wc-win-live-${id}`;
const token = `live-${id}`, secret = `secret-${id}`, thread = `winlive${id}`;
let dir, copy, copyWindows, child, env, repo, version, deadline;
const names = ['classic', 'slow-startup', 'shared', 'restart', 'clean-quit', 'dirty-quit', 'cancel', 'worker-merge'];
const selected = process.env.WHEELCHAIR_UNITY_ONLY ? process.env.WHEELCHAIR_UNITY_ONLY.split(',') : ['classic'];
const timeoutMs = Number(process.env.WHEELCHAIR_LIVE_TIMEOUT_MS || 540000);
const clock = { now: () => Date.now(), sleep: delay };
const psEnv = { ps: async script => {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', timeout: 30000 });
  return { code: r.status === 0 ? 0 : 1, stdout: r.stdout || '', stderr: r.stderr || String(r.error || '') };
} };
async function discover() {
  return unityDiscovery.discover(psEnv, copyWindows);
}
async function drive(op, name = '', timeout = 30000) {
  const folder = path.join(copy, 'Library', 'wheelchair-live'); fs.mkdirSync(folder, { recursive: true });
  const commandId = crypto.randomBytes(12).toString('hex');
  const temporary = path.join(folder, `cmd-${commandId}.tmp`);
  fs.writeFileSync(temporary, JSON.stringify({ id: commandId, op, name }));
  fs.renameSync(temporary, path.join(folder, 'cmd.json'));
  const output = path.join(folder, `out-${commandId}.json`), until = Date.now() + timeout;
  while (Date.now() < until) {
    if (fs.existsSync(output)) { const answer = JSON.parse(fs.readFileSync(output, 'utf8')); if (!answer.ok) throw new Error(`driver ${op}: ${answer.error}`); return answer; }
    await delay(200);
  }
  return null;
}
async function prompt(identity, cancel = false, closeSaved = false) {
  const args = Buffer.from(JSON.stringify({ pid: identity.pid, created: identity.created, cancel, closeSaved })).toString('base64');
  const script = `
$ErrorActionPreference='Stop'
$a=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${args}')) | ConvertFrom-Json
$p=Get-Process -Id $a.pid -ErrorAction SilentlyContinue
if ($null -eq $p -or $p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString() -ne [string]$a.created) { throw 'Unity identity changed' }
Add-Type @'
using System; using System.Text; using System.Runtime.InteropServices;
public static class LiveWindows {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
}
'@
function Windows { $list=[Collections.Generic.List[object]]::new(); [LiveWindows]::EnumWindows({ param($h,$l) [uint32]$owner=0; [void][LiveWindows]::GetWindowThreadProcessId($h,[ref]$owner); if ($owner -eq $a.pid -and [LiveWindows]::IsWindowVisible($h)) { $c=[Text.StringBuilder]::new(256); $t=[Text.StringBuilder]::new(1024); [void][LiveWindows]::GetClassName($h,$c,$c.Capacity); [void][LiveWindows]::GetWindowText($h,$t,$t.Capacity); $list.Add([pscustomobject]@{handle=$h.ToInt64().ToString(); class=$c.ToString(); title=$t.ToString(); enabled=[LiveWindows]::IsWindowEnabled($h)}) }; return $true },[IntPtr]::Zero) | Out-Null; return $list.ToArray() }
$before=@(Windows)
if ($a.cancel) { foreach ($w in $before) { if ($w.class -eq '#32770' -and $w.title -ceq '${scenarios.saveTitle}') { [void][LiveWindows]::PostMessage([IntPtr]::new([long]$w.handle),0x111,[IntPtr]::new(2),[IntPtr]::Zero) } }; Start-Sleep -Milliseconds 300 }
if ($a.closeSaved -and !($p.CloseMainWindow())) { throw 'normal window close refused' }
$after=@(Windows)
ConvertTo-Json -InputObject @{before=$before; windows=$after} -Depth 4 -Compress`;
  const result = await psEnv.ps(script); if (result.code) throw new Error(`window listing: ${result.stderr}`);
  const data = JSON.parse(result.stdout); console.log(`[${new Date().toISOString()}] windows${cancel ? ' after cancel' : ''}: ${JSON.stringify(data)}`); return data;
}
function seedLibrary() {
  const target = process.env.WHEELCHAIR_UNITY_LIBRARY;
  if (!target) return;
  if (!fs.existsSync(target)) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const staging = fs.mkdtempSync(`${path.resolve(target)}.tmp-`);
    try {
      fs.cpSync(path.join(copy, 'Library'), staging, { recursive: true });
      fs.writeFileSync(path.join(staging, 'wheelchair-live-version.txt'), `${version}\n`, { flag: 'wx' });
      fs.renameSync(staging, target);
    } finally {
      fs.rmSync(staging, { recursive: true, force: true });
    }
    console.log(`Library seed saved: ${target}`);
  } else console.log(`Library seed already exists: ${target}`);
}
async function useLibrary() {
  const source = process.env.WHEELCHAIR_UNITY_LIBRARY;
  if (source && fs.existsSync(path.join(source, 'wheelchair-live-version.txt')) && fs.readFileSync(path.join(source, 'wheelchair-live-version.txt'), 'utf8').trim() === version) {
    // Async, so idle connections to the service close cleanly during a long copy.
    await fs.promises.cp(source, path.join(copy, 'Library'), { recursive: true });
    fs.rmSync(path.join(copy, 'Library', 'wheelchair-live'), { recursive: true, force: true });
    console.log(`Library seed used: ${source}`);
  } else console.log('Library seed unavailable or version mismatch; starting cold');
}

function command(program, args, options = {}) {
  const r = spawnSync(program, args, { encoding: 'utf8', timeout: 30000, ...options });
  if (r.status !== 0) throw new Error(`${program} ${args.join(' ')}: ${r.stderr || r.stdout || r.error}`);
  return r.stdout.trim();
}
function expect(condition, message, detail = '') {
  if (!condition) throw new Error(`${message}: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`);
  console.log(`ok - ${message}`);
}
async function api(route, body, method = 'POST') {
  const res = await fetch(`${env.WHEELCHAIR_MACHINE_ORIGIN}${route}`, { method, headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': secret }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(`${route}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}
async function client(kind, args, timeout = 660000, sessionToken = token) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [wc, kind, ...args], { env: { ...env, WHEELCHAIR_SESSION_TOKEN: sessionToken }, stdio: ['ignore', 'pipe', 'pipe'] });
    const limit = deadline ? Math.min(timeout, Math.max(1, deadline - Date.now())) : timeout;
    let out = '', err = ''; const timer = setTimeout(() => p.kill('SIGKILL'), limit);
    p.stdout.on('data', b => { out += b; }); p.stderr.on('data', b => { err += b; });
    p.on('error', reject); p.on('close', status => {
      clearTimeout(timer);
      if (status !== 0) return reject(new Error(`${kind} ${args[0]} exit ${status}: ${err || out}`));
      try { resolve(JSON.parse(out)); } catch { reject(new Error(`invalid client output: ${out} ${err}`)); }
    });
  });
}
let cleanupWin, archiving = false;
const win = (...args) => client('win', args);
async function commit(paths, message) {
  const result = await client('git', ['commit', '--paths', paths.join(','), '--message', message]);
  expect(result.ok, `commit ${message}`, result);
}
// Enumerate individual untracked files as well as tracked changes; keep test results out of commits.
function changedPaths(repo) {
  const result = spawnSync('git', ['-C', repo, 'status', '--porcelain', '-z', '--untracked-files=all'], { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git status failed: ${result.stderr}`);
  return result.stdout.split('\0').filter(Boolean).map(entry => {
    if (/[RC]/.test(entry.slice(0, 2))) throw new Error(`unexpected rename or copy: ${entry}`);
    const name = entry.slice(3);
    if (name.includes(',')) throw new Error(`cannot commit path containing a comma: ${name}`);
    return name;
  }).filter(name => name !== 'wheelchair-live-results.xml');
}
async function commitUnityChanges(repo, label) {
  const paths = changedPaths(repo);
  console.log(`${label} paths: ${JSON.stringify(paths)}`);
  if (paths.length) await commit(paths, label);
}
async function poll(fn, timeout, description) {
  const until = Date.now() + timeout;
  while (Date.now() < until) { const result = await fn(); if (result) return result; await delay(1000); }
  throw new Error(`timed out waiting for ${description}`);
}
// MCP stdio uses one JSON-RPC message per line. Keep every request and shutdown bounded.
async function unityMcp(uvx, project) {
  const server = spawn(uvx, ['--from', 'mcpforunityserver', 'mcp-for-unity', '--transport', 'stdio'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let buffer = '', stderr = '', next = 0, closed = false;
  const pending = new Map();
  const fail = error => { for (const p of pending.values()) { clearTimeout(p.timer); p.reject(error); } pending.clear(); };
  server.stderr.on('data', b => { stderr = (stderr + b).slice(-4000); });
  server.stdout.on('data', b => {
    buffer += b.toString();
    let end;
    while ((end = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
      let message; try { message = JSON.parse(line); } catch { continue; }
      const p = pending.get(message.id); if (!p) continue;
      pending.delete(message.id); clearTimeout(p.timer);
      if (message.error) p.reject(new Error(`MCP ${p.method}: ${JSON.stringify(message.error)}`)); else p.resolve(message.result);
    }
  });
  server.stdin.on('error', fail);
  server.on('error', fail);
  server.on('close', () => { closed = true; fail(new Error(`MCP server closed: ${stderr}`)); });
  const send = (method, params, timeout = 30000) => new Promise((resolve, reject) => {
    if (closed) return reject(new Error(`MCP server closed: ${stderr}`));
    const id = ++next, timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP ${method} timed out`)); }, timeout);
    pending.set(id, { resolve, reject, timer, method });
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`, error => { if (error && pending.has(id)) { clearTimeout(timer); pending.delete(id); reject(error); } });
  });
  try {
    await send('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'wheelchair-live', version: '1' } }, 300000);
    server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    const tools = await send('tools/list', {}); expect(Array.isArray(tools.tools) && tools.tools.length > 0, 'Unity MCP lists tools', tools);
    const normalize = value => value.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
    const until = Date.now() + 120000; let found = false;
    while (Date.now() < until) {
      let result;
      try { result = await send('resources/read', { uri: 'mcpforunity://instances' }, Math.min(10000, until - Date.now())); }
      catch (e) { if (/timed out/.test(e.message)) continue; throw e; }
      for (const content of result.contents || []) {
        let data; try { data = JSON.parse(content.text); } catch { continue; }
        if ((data.instances || []).some(instance => typeof instance.path === 'string' && normalize(instance.path) === normalize(project))) found = true;
      }
      if (found) break;
      await delay(Math.min(1000, Math.max(0, until - Date.now())));
    }
    expect(found, "set MCP for Unity's transport to Stdio in Window > MCP for Unity");
    console.log('ok - Unity MCP instance matches fixture copy');
  } finally {
    server.stdin.destroy(); server.kill('SIGKILL');
    if (!closed) await Promise.race([new Promise(resolve => server.once('close', resolve)), delay(5000)]);
  }
}
// Decode 8-bit, non-interlaced RGB/RGBA PNGs, including all five PNG row filters.
function variedPng(file) {
  const png = fs.readFileSync(file);
  expect(png.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')), 'screenshot is PNG');
  let width, height, channels, chunks = [], pos = 8;
  while (pos < png.length) {
    const len = png.readUInt32BE(pos), type = png.toString('ascii', pos + 4, pos + 8), data = png.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { width = data.readUInt32BE(0); height = data.readUInt32BE(4); channels = data[9] === 6 ? 4 : data[9] === 2 ? 3 : 0; expect(data[8] === 8 && channels && data[12] === 0, 'PNG is 8-bit RGB/RGBA without interlace'); }
    if (type === 'IDAT') chunks.push(data);
    pos += len + 12;
    if (type === 'IEND') break;
  }
  const raw = zlib.inflateSync(Buffer.concat(chunks)), stride = width * channels;
  expect(width > 0 && height > 0 && raw.length === height * (stride + 1), 'PNG has complete pixel data');
  let previous = Buffer.alloc(stride), first, different = false, offset = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[offset++], row = Buffer.alloc(stride);
    expectFilter(filter);
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? row[x - channels] : 0, b = previous[x], c = x >= channels ? previous[x - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const predictor = filter === 0 ? 0 : filter === 1 ? a : filter === 2 ? b : filter === 3 ? Math.floor((a + b) / 2) : pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      row[x] = (raw[offset++] + predictor) & 255;
    }
    for (let x = 0; x < stride; x += channels) { const color = row.subarray(x, x + 3); if (!first) first = Buffer.from(color); else if (!color.equals(first)) different = true; }
    previous = row;
  }
  expect(different, 'screenshot contains more than one colour');
}
function expectFilter(filter) { if (filter > 4) throw new Error(`unsupported PNG filter ${filter}`); }
async function screenshot(window, label) {
  const result = await win('shot', String(window.handle));
  variedPng(result.path);
  const target = path.join('/tmp', `wheelchair-windows-live-${id}-${label}.png`);
  fs.copyFileSync(result.path, target); console.log(`screenshot: ${target}`);
}
async function windowWith(predicate, description, timeout = 120000) {
  return poll(async () => (await win('windows')).windows.find(predicate), timeout, description);
}
async function waitExit(app, timeout = 1200000) {
  const item = await poll(async () => { const s = await win('status', app); const a = s.apps.find(x => x.id === app); return a && !a.running ? a : null; }, timeout, `app ${app} exit`);
  expect(item.exit_code === 0, `app ${app} exits 0`, item);
}
async function cleanup() {
  const keep = process.env.WHEELCHAIR_LIVE_KEEP === '1';
  deadline = null;
  const win = cleanupWin || ((...args) => client('win', args));
  let safeToRemove = true, found;
  if (env && !archiving && (!copy || fs.existsSync(copy))) {
    try { await win('stop'); } catch (e) { console.error(`stop: ${e.message}`); safeToRemove = false; }
  }
  if (copyWindows) {
    try {
      found = await discover();
      if (found.editor && !found.ambiguous && env) {
        const identity = found.editor;
        if (await scenarios.cancelSave({ prompt, drive }, identity)) {
          const active = await drive('ping');
          if (!active || active.pid !== identity.pid || active.scene !== 'Assets/Live.unity') throw new Error('cleanup cannot save this scene');
          if (!(await drive('save'))) throw new Error('cleanup save timed out');
        }
        await scenarios.closeEditor({ win, discover, prompt, clock }, { log: console.log, remaining: () => 90000 }, identity);
      }
    } catch (e) { console.error(`cleanup: ${e.message}`); }
    try {
      found = await discover();
      if (found.ambiguous || found.editor || found.batch.length) safeToRemove = false;
      else console.log('remaining Unity processes for this run: none');
      if (!safeToRemove) console.error(`remaining Unity processes for this run: ${JSON.stringify(found)}; copy: ${copyWindows}`);
    } catch (e) {
      safeToRemove = false;
      console.error(`remaining Unity processes for this run: ${JSON.stringify(found || 'unknown')} (${e.message}); copy: ${copyWindows}`);
    }
  } else console.log('remaining Unity processes for this run: none (no copy created)');
  if (env && safeToRemove && !keep) {
    try { await poll(async () => !(await api('/v1/archive', { thread_id: thread })).pending, 120000, 'archive'); }
    catch (e) { console.error(`cleanup: ${e.message}`); safeToRemove = false; }
  }
  spawnSync('systemctl', ['--user', 'stop', `${unit}.service`], { timeout: 15000 });
  if (child) child.kill();
  if (safeToRemove && !keep && copy && path.basename(path.dirname(copy)) === thread && path.basename(path.dirname(path.dirname(copy))) === 'copies' && path.basename(path.dirname(path.dirname(path.dirname(copy)))) === 'Wheelchair' && fs.existsSync(copy)) fs.rmSync(copy, { recursive: true, force: true });
  if (safeToRemove && !keep && dir) fs.rmSync(dir, { recursive: true, force: true });
  if (safeToRemove && keep && dir) console.error(`Preserved run folder: ${dir}; copy: ${copy || 'unknown'}`);
  if (!safeToRemove) { console.error(`Preserved run folder: ${dir}; copy: ${copy || 'unknown'}`); throw new Error('cleanup could not prove the copy is safe to remove'); }
}
async function main() {
  // This folder must survive the process when an editor or an uncertain scan remains.
  const liveRoot = path.resolve(process.env.WHEELCHAIR_LIVE_ROOT || path.join(process.env.HOME, '.local/state/wheelchair-windows-live'));
  const forbidden = path.resolve(process.env.HOME, '.local/state/wheelchair');
  if (liveRoot === forbidden || liveRoot.startsWith(`${forbidden}${path.sep}`)) throw new Error('WHEELCHAIR_LIVE_ROOT must be outside wheelchair state');
  let ancestor = liveRoot;
  while (!fs.existsSync(ancestor)) ancestor = path.dirname(ancestor);
  const actualRoot = path.resolve(fs.realpathSync(ancestor), path.relative(ancestor, liveRoot));
  const actualForbidden = fs.existsSync(forbidden) ? fs.realpathSync(forbidden) : forbidden;
  if (actualRoot === actualForbidden || actualRoot.startsWith(`${actualForbidden}${path.sep}`)) throw new Error('WHEELCHAIR_LIVE_ROOT must be outside wheelchair state');
  fs.mkdirSync(actualRoot, { recursive: true });
  dir = path.join(actualRoot, id); fs.mkdirSync(dir);
  const bin = path.join(dir, 'bin'), state = path.join(dir, 'state'), sessions = path.join(dir, 'sessions'); repo = path.join(dir, 'repo');
  fs.mkdirSync(bin); fs.mkdirSync(state); fs.mkdirSync(repo); fs.writeFileSync(sessions, '');
  fs.writeFileSync(path.join(bin, 'tmux'), `#!/bin/sh\ncase "$1" in\n list-sessions) cat '${sessions}' ;;\n kill-session) sed -i "/^\${3#=}$/d" '${sessions}' ;;\n capture-pane) printf 'auto mode on\\n❯ Try anything\\n' ;;\nesac\nexit 0\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\ncase "$1" in --version) echo claude-test ;; auth) echo \'{"loggedIn":true}\' ;; esac\n', { mode: 0o755 });
  const secretFile = path.join(dir, 'secret'); fs.writeFileSync(secretFile, secret, { mode: 0o600 });
  command('git', ['init', '-q', repo]); command('git', ['-C', repo, 'config', 'user.name', 'Live Test']); command('git', ['-C', repo, 'config', 'user.email', 'live@example.invalid']);
  const port = await new Promise(resolve => { const server = http.createServer(); server.listen(0, '127.0.0.1', () => { const n = server.address().port; server.close(() => resolve(n)); }); });
  env = { ...process.env, WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${port}`, WHEELCHAIR_SESSION_TOKEN: token }; delete env.WHEELCHAIR_MACHINE_URL;
  console.log(`service code: ${servicePath}`);
  async function startService() {
    child = spawn('systemd-run', ['--user', '--wait', '--pipe', `--unit=${unit}`, `--setenv=PATH=${bin}:${process.env.PATH}`, process.execPath, servicePath, '--stateDir', state, '--host', '127.0.0.1', '--port', String(port), '--secretFile', secretFile], { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', b => process.stdout.write(b)); child.stderr.on('data', b => process.stderr.write(b));
    await poll(async () => { try { return (await fetch(`${env.WHEELCHAIR_MACHINE_ORIGIN}/health`)).status < 500; } catch { return false; } }, 30000, 'service startup');
  }
  async function restart() {
    const exited = new Promise(resolve => child.once('close', resolve));
    command('systemctl', ['--user', 'stop', `${unit}.service`]);
    await exited;
    await startService();
  }
  await startService();
  const secondToken = crypto.randomUUID();
  async function secondSession(extra = { worktree: repo }) {
    const other = await api('/v1/sessions', { role: 'worker', cli: 'claude', thread_id: thread, token: secondToken, ...extra });
    if (selected[0] === 'shared') cleanupWin = otherWin;
    fs.appendFileSync(sessions, `${other.name}\n`);
    return other;
  }
  async function stopSession(name) {
    await poll(async () => !(await api(`/v1/sessions/${name}`, undefined, 'DELETE')).pending, 30000, `stop ${name}`);
  }
  const otherWin = (...args) => client('win', args, timeoutMs, secondToken);
  const merging = selected[0] === 'worker-merge';
  const session = await api('/v1/sessions', { role: merging ? 'sub-lead' : 'lead', cli: 'claude', thread_id: thread, token, worktree: repo });
  fs.writeFileSync(sessions, `${session.name}\n`);
  fs.writeFileSync(path.join(repo, 'linux.txt'), 'base linux\n'); fs.writeFileSync(path.join(repo, 'windows.txt'), 'base windows\n');
  await commit(['linux.txt', 'windows.txt'], 'base');
  let uvx;
  if (process.env.WHEELCHAIR_UNITY) {
    if (selected[0] === 'classic') {
      const windowsUvx = command('powershell.exe', ['-NoProfile', '-Command', '(Get-Command uvx.exe -ErrorAction SilentlyContinue).Source']);
      if (!windowsUvx) console.log('Unity MCP part skipped: uvx.exe not found');
      else uvx = command('wslpath', ['-u', windowsUvx]);
    }
    fs.cpSync(path.join(__dirname, 'fixtures/unity-min'), repo, { recursive: true });
    version = process.env.WHEELCHAIR_UNITY_VERSION || process.env.WHEELCHAIR_UNITY.match(/[\\/]Editor[\\/]([^\\/]+)[\\/]Editor[\\/]Unity\.exe$/i)?.[1];
    if (!version || !/^[\w.-]+$/.test(version)) throw new Error('Set WHEELCHAIR_UNITY_VERSION to the version of WHEELCHAIR_UNITY');
    fs.mkdirSync(path.join(repo, 'ProjectSettings'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'ProjectSettings/ProjectVersion.txt'), `m_EditorVersion: ${version}\n`);
    if (uvx) {
      const manifestPath = path.join(repo, 'Packages/manifest.json');
      fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
      const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf8')) : {};
      manifest.dependencies ||= {};
      manifest.dependencies['com.coplaydev.unity-mcp'] = 'https://github.com/CoplayDev/unity-mcp.git?path=/MCPForUnity#main';
      fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    }
    await commit(['.gitignore', 'Packages', 'Assets', 'ProjectSettings'], 'Unity fixture');
  }
  async function archive() {
    if (!archiving) {
      await win('stop');
      archiving = true;
    }
    return api('/v1/archive', { thread_id: thread });
  }
  function requests(pid) {
    const apps = JSON.parse(fs.readFileSync(path.join(state, 'win', 'apps.json'), 'utf8'));
    const editor = apps.find(app => app.kind === 'editor' && app.pid === pid);
    return editor.events.filter(event => event.type === 'quit-request').length;
  }
  let worker;
  if (merging) {
    const origin = path.join(dir, 'origin.git');
    command('git', ['clone', '--bare', repo, origin]);
    command('git', ['-C', repo, 'remote', 'add', 'origin', origin]);
    worker = await secondSession({ project_dir: repo, base: 'HEAD', started_by: session.name });
    expect(worker.created_worktree && worker.worktree !== repo && worker.branch, 'service created separate worker checkout', worker.name);
  }
  const activeWin = merging ? otherWin : win;
  cleanupWin = activeWin;
  const info = await activeWin('info'); expect(info.ok && info.ready, 'info reports ready', info); copy = info.copy_linux; copyWindows = info.copy_windows;
  if (selected[0] !== 'classic') {
    const sync = await activeWin('sync');
    expect(!sync.conflicts.length && !sync.unresolved.length, 'fixture sync is clean', sync);
    if (selected[0] !== 'slow-startup') await useLibrary();
    const parentGit = (...args) => client('git', args);
    const workerGit = (...args) => client('git', args, timeoutMs, secondToken);
    const head = () => command('git', ['-C', worker.worktree, 'rev-parse', 'HEAD']);
    return await scenarios.run(selected[0], { win: activeWin, worker, workerGit, parentGit, head, changedPaths, api, drive, discover, prompt, clock, repo, seedLibrary, secondSession, otherWin, stopSession, lead: session.name, restart, requests, archive, thread, copy, timeoutMs: Math.max(1, deadline - Date.now()) });
  }
  await win('sync'); fs.writeFileSync(path.join(repo, 'linux.txt'), 'linux edit\n'); fs.writeFileSync(path.join(copy, 'windows.txt'), 'windows edit\n'); await win('sync');
  expect(fs.readFileSync(path.join(copy, 'linux.txt'), 'utf8') === 'linux edit\n' && fs.readFileSync(path.join(repo, 'windows.txt'), 'utf8') === 'windows edit\n', 'sync round trip');
  const run = await win('run', '--', 'cmd.exe', '/c', 'echo', 'hi'); expect(run.exit_code === 0 && /^hi\s*$/m.test(run.output), 'cmd.exe echo hi exits 0', run);
  const title = `Wheelchair live ${id}`;
  const script = `Add-Type -AssemblyName System.Windows.Forms; $f=New-Object System.Windows.Forms.Form; $f.Text='${title}'; $f.Width=500; $f.Height=300; $f.BackColor=[System.Drawing.Color]::CornflowerBlue; [void]$f.ShowDialog()`;
  await win('start', '--', 'powershell.exe', '-NoProfile', '-Command', script);
  const window = await windowWith(w => w.title === title, 'WinForms window'); expect(!!window, 'windows lists WinForms title'); await screenshot(window, 'winforms');
  await win('stop'); await poll(async () => !(await win('windows')).windows.some(w => w.title === title), 30000, 'window removal'); expect(true, 'stop removes WinForms window');
  await commit(['linux.txt', 'windows.txt'], 'round trip');
  if (!process.env.WHEELCHAIR_UNITY) { console.log('Unity part skipped'); return 77; }
  await win('sync');
  const unityInput = process.env.WHEELCHAIR_UNITY;
  const unity = /^\/mnt\//.test(unityInput) ? (await win('path', unityInput)).path : unityInput;
  const project = info.copy_windows;
  const imported = await win('start', '--', unity, '-batchmode', '-quit', '-projectPath', project); await waitExit(imported.id); await win('sync');
  await commitUnityChanges(repo, 'Unity import');
  const tests = await win('run', '--', unity, '-batchmode', '-runTests', '-testPlatform', 'EditMode', '-projectPath', project, '-testResults', `${project}\\wheelchair-live-results.xml`);
  expect(tests.exit_code === 0, 'Unity tests exit 0', tests); const results = fs.readFileSync(path.join(repo, 'wheelchair-live-results.xml'), 'utf8');
  expect(/<test-case\b(?=[^>]*FixtureTest)(?=[^>]*result="Passed")[^>]*>/.test(results), 'Unity results contain passed FixtureTest');
  await win('sync');
  await commitUnityChanges(repo, 'Unity tests');
  fs.unlinkSync(path.join(repo, 'wheelchair-live-results.xml')); await win('sync');
  const status = command('git', ['-C', repo, 'status', '--porcelain']);
  const diff = command('git', ['-C', repo, 'diff', '--stat']);
  expect(status === '', 'Unity worktree is clean', `git status --porcelain:\n${status}\ngit diff --stat:\n${diff}`);
  const editor = await win('editor'); expect(editor.owned && editor.pid, 'owned Unity editor launched', editor); const editorWindow = await windowWith(w => w.pid === editor.pid && /unity/i.test(w.title), 'Unity Editor window', 300000); expect(!!editorWindow, 'windows lists Unity Editor'); await screenshot(editorWindow, 'unity'); if (uvx) await unityMcp(uvx, project); await win('editor', '--close');
  return 0;
}
(async () => {
  const unknown = selected.filter(name => name !== 'all' && !names.includes(name));
  if (selected.includes('all') && selected.length !== 1) unknown.push('all must stand alone');
  if (unknown.length) { console.error(`Unknown scenario: ${unknown.join(', ')}. Choose: ${names.join(', ')}, all`); console.log('remaining Unity processes for this run: none (no copy created)'); process.exit(2); }
  if (process.env.WHEELCHAIR_LIVE_PREFLIGHT === '1') process.exit(0);
  if (selected.length > 1 || selected[0] === 'all') {
    const list = selected[0] === 'all' ? names : selected;
    let code = 0;
    for (const name of list) {
      const result = spawnSync(process.execPath, [__filename], { env: { ...process.env, WHEELCHAIR_UNITY_ONLY: name }, stdio: 'inherit' });
      if (result.status === 1 || result.status == null || result.status === 2) { code = result.status || 1; break; }
      if (result.status === 77) code = 77;
    }
    process.exit(code);
  }
  if (!process.env.WHEELCHAIR_UNITY && selected[0] !== 'classic') { console.log(`not covered - ${selected[0]}: WHEELCHAIR_UNITY unset`); console.log('remaining Unity processes for this run: none (no copy created)'); process.exit(77); }

  let code = 1;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) { console.error('not ok - WHEELCHAIR_LIVE_TIMEOUT_MS must be positive'); console.log('remaining Unity processes for this run: none (no copy created)'); process.exit(1); }
  deadline = Date.now() + timeoutMs;
  try { code = await main(); if (code === 0) console.log(`ok - ${selected[0]}`); } catch (e) { console.error(`not ok - ${selected[0]}: ${e.stack || e} ${e.cause || ''}`); }
  try { await cleanup(); } catch (e) { console.error(`not ok - cleanup: ${e.stack || e}`); code = 1; }
  process.exit(code);
})();
