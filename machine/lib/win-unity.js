'use strict';
const fs = require('node:fs');
const path = require('node:path');

function commandLineArgs(line) {
  const args = []; let i = 0;
  while (i < line.length) {
    while (/[ \t]/.test(line[i] || '\0')) i++;
    if (i === line.length) break;
    let value = '', quoted = false;
    while (i < line.length && (quoted || !/[ \t]/.test(line[i]))) {
      let slashes = 0;
      while (line[i] === '\\') { slashes++; i++; }
      if (line[i] === '"') {
        value += '\\'.repeat(Math.floor(slashes / 2));
        if (slashes % 2) { value += '"'; i++; }
        else if (quoted && line[i + 1] === '"') { value += '"'; i += 2; }
        else { quoted = !quoted; i++; }
      } else { value += '\\'.repeat(slashes); if (i < line.length && (quoted || !/[ \t]/.test(line[i]))) value += line[i++]; }
    }
    args.push(value);
  }
  return args;
}
function projectPath(argv) { const i = argv.findIndex(a => a.toLowerCase() === '-projectpath'); return i < 0 ? null : argv[i + 1] || null; }
function normalizePath(p) { return path.win32.normalize(p.replace(/\//g, '\\')).replace(/\\+$/, '').toLowerCase(); }
function samePath(a, b) { return !!a && !!b && normalizePath(a) === normalizePath(b); }
function isOpen(p) { return !!p.handle && p.handle !== '0' && /\bUnity\s+\d+\.\d+/i.test(p.title || ''); }
function script(op, args, body) { return `# wc:${op} ${Buffer.from(JSON.stringify(args)).toString('base64')}\n${body}`; }
async function call(winEnv, op, args, body) {
  const result = await winEnv.ps(script(op, args, body));
  if (result.code) throw new Error(result.stderr || `${op} failed`);
  try { return JSON.parse(result.stdout.trim()); } catch { throw new Error(`${op}: invalid output`); }
}
async function discover(winEnv, projectWindowsPath) {
  const rows = await call(winEnv, 'unityscan', {}, `
$ErrorActionPreference='Stop'
$rows = @(Get-CimInstance Win32_Process -Filter "Name = 'Unity.exe'" | ForEach-Object {
  $p = Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
  if ($null -eq $p) {
    $stillThere = Get-CimInstance Win32_Process -Filter ("ProcessId = " + $_.ProcessId) -ErrorAction Stop
    if ($null -ne $stillThere) { throw 'unreadable process identity' }
    return
  }
  if ($null -eq $_.CommandLine) { throw 'unreadable command line' }
  [pscustomobject]@{ pid=[int]$_.ProcessId; parent=[int]$_.ParentProcessId; created=$p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString(); commandLine=[string]$_.CommandLine; handle=$p.MainWindowHandle.ToInt64().ToString(); title=[string]$p.MainWindowTitle }
})
ConvertTo-Json -InputObject $rows -Compress
`);
  if (!Array.isArray(rows)) throw new Error('unityscan: invalid output');
  for (const p of rows) if (!Number.isSafeInteger(p.pid) || p.pid <= 0 || !Number.isSafeInteger(p.parent) || typeof p.created !== 'string' || !/^\d+$/.test(p.created) || typeof p.commandLine !== 'string' || !p.commandLine || typeof p.handle !== 'string' || typeof p.title !== 'string') throw new Error('unityscan: unreadable process identity');
  const parsed = rows.map(p => ({ ...p, argv: commandLineArgs(p.commandLine) }));
  const matches = parsed.filter(p => samePath(projectPath(p.argv), projectWindowsPath));
  const helpers = new Set(matches.filter(p => {
    const name = p.argv.findIndex(a => a.toLowerCase() === '-name');
    return p.argv.some(a => a.toLowerCase() === '-batchmode') && name >= 0 && /^assetimportworker/i.test(p.argv[name + 1] || '');
  }).map(p => p.pid));
  const batch = matches.filter(p => !helpers.has(p.pid) && p.argv.some(a => a.toLowerCase() === '-batchmode'));
  const editors = matches.filter(p => !helpers.has(p.pid) && !p.argv.some(a => a.toLowerCase() === '-batchmode'));
  return { editors: editors.map(({ pid, created }) => ({ pid, created })), editor: editors.length === 1 ? { ...editors[0], state: isOpen(editors[0]) ? 'open' : 'starting' } : null, batch, ambiguous: editors.length > 1 };
}
async function identityAlive(winEnv, pid, created) {
  const args = { pid, created: String(created) }; const data = Buffer.from(JSON.stringify(args)).toString('base64');
  const result = await call(winEnv, 'unityidentity', args, `
$ErrorActionPreference='Stop'
$a=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${data}')) | ConvertFrom-Json
$p=Get-Process -Id $a.pid -ErrorAction SilentlyContinue
if ($null -eq $p) { 'false'; exit }
if ($p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString() -eq [string]$a.created) { 'true' } else { 'false' }
`);
  if (typeof result !== 'boolean') throw new Error('unityidentity: invalid output');
  return result;
}
async function requestQuit(winEnv, pid, created) {
  const args = { pid, created: String(created) }; const data = Buffer.from(JSON.stringify(args)).toString('base64');
  const result = await call(winEnv, 'unityquit', args, `
$ErrorActionPreference='Stop'
$a=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${data}')) | ConvertFrom-Json
$p=Get-Process -Id $a.pid -ErrorAction SilentlyContinue
if ($null -eq $p) { '"gone"'; exit }
if ($p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString() -ne [string]$a.created) { '"gone"'; exit }
if ($p.MainWindowHandle -eq [IntPtr]::Zero) { '"missing-window"'; exit }
if ($p.CloseMainWindow()) { '"requested"' } else { '"refused"' }
`);
  if (!['gone', 'missing-window', 'requested', 'refused'].includes(result)) throw new Error('unityquit: invalid output');
  return result;
}
function readVersion(projectLinuxPath) { const text = fs.readFileSync(path.join(projectLinuxPath, 'ProjectSettings/ProjectVersion.txt'), 'utf8'); const version = text.match(/^m_EditorVersion:\s*(\S+)/m)?.[1]; if (!version || !/^[\w.-]+$/.test(version)) throw new Error('invalid Unity project version'); return version; }
function resolveEditor(winEnv, version) { if (!/^[\w.-]+$/.test(version)) throw new Error('invalid Unity version'); const windows = path.win32.join('C:\\Program Files\\Unity\\Hub\\Editor', version, 'Editor\\Unity.exe'); const linux = winEnv.toLinux(windows); if (!fs.existsSync(linux)) throw new Error(`Unity editor not found: ${windows}`); return windows; }
module.exports = { commandLineArgs, projectPath, normalizePath, samePath, isOpen, discover, identityAlive, requestQuit, readVersion, resolveEditor };
