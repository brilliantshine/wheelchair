'use strict';
// Blocked reasons are thrown as Error messages; location() returns a 200 body or throws a 400 error.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const unity = require('./win-unity');
const { commandLineArgs, normalizePath, identityAlive, requestQuit } = unity;
function findProject(root) {
  if (fs.existsSync(path.join(root, 'project.godot'))) return root;
  const files = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(p => p && p.split('/').at(-1) === 'project.godot' && !p.split('/').includes('addons')).sort();
  if (files.length > 1) throw new Error(`Several Godot projects found: ${files.join(', ')}. Wheelchair needs one, or one at the top of the repository.`);
  return files.length ? path.dirname(path.join(root, files[0])) : null;
}
function readVersion(project) {
  const text = fs.readFileSync(path.join(project, 'project.godot'), 'utf8');
  const features = text.match(/^\s*config\/features\s*=\s*PackedStringArray\s*\(([^)]*)\)/m)?.[1] || '';
  const version = features.match(/"(\d+\.\d+)"/)?.[1];
  if (!version) throw new Error('Open and save this project once in Godot so it records its version.');
  if (compareVersion(version, '4.7') < 0) throw new Error(`Godot AI needs Godot 4.7 or newer; this project uses ${version}.`);
  return { version, dotnet: /"C#"/.test(features) };
}
function checkProject(root, project = findProject(root)) {
  if (!project) return null;
  const facts = readVersion(project);
  const check = spawnSync('git', ['check-ignore', '-q', path.relative(root, path.join(project, '.godot')) + '/'], { cwd: root });
  if (check.status !== 0) throw new Error('Add .godot/ to .gitignore first.');
  return { project, ...facts, ...(!fs.existsSync(path.join(project, 'addons/godot_ai/plugin.cfg')) ? { note: 'The Godot AI add-on is not in this copy; its tools will not connect.' } : {}) };
}
function compareVersion(a, b) { const x = a.split('.').map(Number), y = b.split('.').map(Number); return (x[0] - y[0]) || (x[1] - y[1]); }
function classify(program, args, base, known = false) {
  if ((!known && !/godot/i.test(path.win32.basename(program))) || /console\.exe$/i.test(program)) return null;
  const argv = args.slice(0, (() => { const i = args.findIndex(a => a === '--' || a === '++'); return i < 0 ? args.length : i; })());
  const lower = argv.map(a => a.toLowerCase());
  if (lower.includes('--project-manager') || lower.includes('-p')) return null;
  const index = lower.indexOf('--path');
  const file = argv.find(a => /(?:^|[\\/])project\.godot$/i.test(a));
  let folder = index >= 0 ? argv[index + 1] : file ? path.win32.dirname(file) : null;
  if (!folder || folder.startsWith('-')) return null;
  if (!path.win32.isAbsolute(folder)) { if (!base) return null; folder = path.win32.resolve(base, folder); }
  const batch = lower.some(a => ['--headless', '--import', '--build-solutions', '--script', '-s'].includes(a) || a.startsWith('--export-'));
  return { folder: path.win32.normalize(folder), kind: batch ? 'batch' : lower.includes('--editor') || lower.includes('-e') || !!file ? 'editor' : 'game' };
}
function interactiveEditor(program, args, copyRoot) { const result = classify(program, args, copyRoot); return result?.kind === 'editor' ? result.folder : null; }
function inside(folder, root) { const p = normalizePath(folder), r = normalizePath(root); return p === r || p.startsWith(r + '\\'); }
async function call(winEnv, op, args, body) {
  const data = Buffer.from(JSON.stringify(args)).toString('base64');
  const result = await winEnv.ps(`# wc:${op} ${data}\n${body.replaceAll('$WC_ARGS', data)}`);
  if (result.code) throw new Error(result.stderr || `${op} failed`);
  try { return JSON.parse(result.stdout.trim()); } catch { throw new Error(`${op}: invalid output`); }
}
async function discover(winEnv, copyRoot, names = []) {
  const rows = await call(winEnv, 'godotscan', { names }, `
$ErrorActionPreference='Stop'
$a=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('$WC_ARGS')) | ConvertFrom-Json
$rows=@(Get-CimInstance Win32_Process | Where-Object { $_.Name -like '*godot*' -or $a.names -contains $_.Name } | Where-Object { $_.Name -notlike '*console.exe' } | ForEach-Object {
 $p=Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
 if ($null -eq $p) { if (Get-CimInstance Win32_Process -Filter ("ProcessId = " + $_.ProcessId) -ErrorAction Stop) { throw 'unreadable process identity' }; return }
 if ($null -eq $_.CommandLine) { throw 'unreadable command line' }
 [pscustomobject]@{ pid=[int]$_.ProcessId; parent=[int]$_.ParentProcessId; created=$p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString(); commandLine=[string]$_.CommandLine; handle=$p.MainWindowHandle.ToInt64().ToString(); title=[string]$p.MainWindowTitle }
})
ConvertTo-Json -InputObject $rows -Compress
`);
  if (!Array.isArray(rows)) throw new Error('godotscan: invalid output');
  for (const p of rows) if (!Number.isSafeInteger(p.pid) || p.pid <= 0 || !Number.isSafeInteger(p.parent) || typeof p.created !== 'string' || !/^\d+$/.test(p.created) || typeof p.commandLine !== 'string' || !p.commandLine || typeof p.handle !== 'string' || typeof p.title !== 'string') throw new Error('godotscan: unreadable process identity');
  const matches = rows.map(p => { const argv = commandLineArgs(p.commandLine); return { ...p, argv, parsed: classify(argv[0] || '', argv.slice(1), null, names.some(n => n.toLowerCase() === path.win32.basename(argv[0] || '').toLowerCase())) }; }).filter(p => p.parsed && inside(p.parsed.folder, copyRoot)).map(p => ({ ...p, project_windows: p.parsed.folder }));
  const editors = matches.filter(p => p.parsed.kind === 'editor');
  const editor = editors.length === 1 ? { ...editors[0], state: editors[0].handle !== '0' && !!editors[0].handle && / - Godot Engine$/i.test(editors[0].title) ? 'open' : 'starting', unsaved: /^\(\*\)/.test(editors[0].title) } : null;
  return { editors: editors.map(({pid, created, project_windows}) => ({pid, created, project_windows})), editor, batch: matches.filter(p => p.parsed.kind === 'batch'), games: matches.filter(p => p.parsed.kind === 'game'), ambiguous: editors.length > 1 };
}
function candidate(row) {
  if (!row || typeof row.path !== 'string' || !/\.exe$/i.test(row.path) || /console\.exe$/i.test(row.path)) return null;
  const source = [row.productVersion, row.fileVersion, path.win32.basename(row.path)].filter(x => typeof x === 'string').join(' ');
  const match = source.match(/(?:^|[^\d])(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  return { path: row.path, version: `${+match[1]}.${+match[2]}`, patch: +(match[3] || row.build || 0), dotnet: /(?:mono|\.net)/i.test(source), stable: !/(?:alpha|beta|rc|dev|preview)/i.test(source) };
}
async function findCandidates(winEnv, paths = []) {
  const rows = await call(winEnv, 'godotfind', { paths }, `
$ErrorActionPreference='Stop'
$a=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('$WC_ARGS')) | ConvertFrom-Json
$files=[Collections.Generic.List[string]]::new()
function AddFile($p) { if ($p -and (Test-Path -LiteralPath $p -PathType Leaf) -and $p -match '(?i)godot.*\\.exe$') { $f=Get-Item -LiteralPath $p; if ($f.LinkType -and $f.Target) { $target=@($f.Target)[0]; if (-not [IO.Path]::IsPathRooted($target)) { $target=Join-Path $f.DirectoryName $target }; $p=[IO.Path]::GetFullPath($target) }; $files.Add($p) } }
function AddDir($p) { if (Test-Path -LiteralPath $p -PathType Container) { Get-ChildItem -LiteralPath $p -Filter '*godot*.exe' -File -ErrorAction SilentlyContinue | ForEach-Object { AddFile $_.FullName } } }
function AddChildren($p) { if (Test-Path -LiteralPath $p -PathType Container) { Get-ChildItem -LiteralPath $p -Filter 'Godot*' -Directory -ErrorAction SilentlyContinue | ForEach-Object { AddDir $_.FullName } } }
foreach ($p in $a.paths) { if (Test-Path -LiteralPath $p -PathType Leaf) { $files.Add($p) } }
Get-CimInstance Win32_Process | Where-Object { $_.Name -like '*godot*.exe' } | ForEach-Object { AddFile $_.ExecutablePath }
foreach ($dir in ($env:PATH -split ';')) { if ($dir -notmatch '(?i)\\\\scoop\\\\shims\\\\') { AddDir $dir } }
Get-ChildItem -Path (Join-Path $env:LOCALAPPDATA 'Microsoft\\WinGet\\Packages\\GodotEngine.*') -Directory -ErrorAction SilentlyContinue | ForEach-Object { AddDir $_.FullName }
Get-ChildItem -Path (Join-Path $env:USERPROFILE 'scoop\\apps\\godot*\\current') -Directory -ErrorAction SilentlyContinue | ForEach-Object { AddDir $_.FullName }
$steam=(Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam' -ErrorAction SilentlyContinue).SteamPath
if ($steam) { $libs=@($steam); $vdf=Join-Path $steam 'steamapps\\libraryfolders.vdf'; if (Test-Path $vdf) { $libs += @(Get-Content $vdf | ForEach-Object { if ($_ -match '"path"\\s+"([^"]+)"') { $matches[1].Replace('\\\\','\\') } }) }; foreach ($lib in $libs) { AddDir (Join-Path $lib 'steamapps\\common\\Godot Engine') } }
foreach ($dir in @($env:ProgramFiles, [Environment]::GetFolderPath('ProgramFilesX86'), (Join-Path $env:LOCALAPPDATA 'Programs'), 'C:\\')) { AddChildren $dir }
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), (Join-Path $env:USERPROFILE 'Downloads'))) { AddDir $dir; AddChildren $dir }
$rows=@($files | Select-Object -Unique | ForEach-Object { try { $f=Get-Item -LiteralPath $_ -ErrorAction Stop; $v=$f.VersionInfo; [pscustomobject]@{ path=$f.FullName; productVersion=[string]$v.ProductVersion; fileVersion=[string]$v.FileVersion; build=[int]$v.FileBuildPart } } catch {} })
ConvertTo-Json -InputObject $rows -Compress
`);
  if (!Array.isArray(rows) || rows.some(r => !r || typeof r.path !== 'string' || typeof r.productVersion !== 'string' || typeof r.fileVersion !== 'string' || !Number.isInteger(r.build))) throw new Error('godotfind: invalid output');
  return rows.map(candidate).filter(Boolean);
}
function choose(rows, project) {
  return rows.filter(c => c.version === project.version && (!project.dotnet || c.dotnet)).sort((a,b) => (!project.dotnet ? Number(a.dotnet)-Number(b.dotnet) : 0) || Number(b.stable)-Number(a.stable) || b.patch-a.patch)[0] || null;
}
function savedPath(stateDir) { return path.join(stateDir, 'godot.json'); }
function readSaved(stateDir) { try { const data = JSON.parse(fs.readFileSync(savedPath(stateDir), 'utf8')); if (typeof data.path !== 'string' || typeof data.version !== 'string' || typeof data.dotnet !== 'boolean') throw new Error('Invalid saved Godot location.'); return data; } catch (e) { if (e.code === 'ENOENT') return null; throw e; } }
async function resolveEditor(winEnv, stateDir, project) {
  const saved = readSaved(stateDir);
  const rows = await findCandidates(winEnv, saved ? [saved.path] : []);
  let current;
  if (saved) {
    current = rows.find(r => unity.samePath(r.path, saved.path));
    if (!current) throw new Error(`The saved Godot was not found: ${saved.path}.`);
    if (current.version === project.version && (!project.dotnet || current.dotnet)) return current.path;
  }
  const selected = choose(rows, project);
  if (selected) return selected.path;
  if (current && project.dotnet && !current.dotnet && current.version === project.version) throw new Error('The saved Godot has no .NET support, which this C# project needs, and no .NET build was found.');
  if (current) throw new Error(`The saved Godot is ${current.version}, but this project uses ${project.version}, and ${project.version} was not found.`);
  throw new Error(`Godot ${project.version} was not found on this PC. Install it, or set its location under Projects → Settings → Tools.`);
}
async function location({ winEnv, stateDir, project, action, location: input, supported = true }) {
  if (!supported) return { supported: false, project_version: null, saved: null, found: null };
  const facts = readVersion(findProject(project) || project);
  if (!['read', 'save', 'clear'].includes(action)) { const e = new Error('Invalid Godot location action.'); e.status = 400; throw e; }
  if (action === 'clear') fs.rmSync(savedPath(stateDir), { force: true });
  let scanned;
  if (action === 'save') {
    const fail = message => { const e = new Error(message); e.status = 400; throw e; };
    if (typeof input !== 'string' || !input.trim()) fail('Enter a Godot executable path.');
    const windows = /^\/mnt\//i.test(input) ? winEnv.toWindows(input) : input;
    if (!/\.exe$/i.test(windows)) fail('The Godot location must be an .exe file.');
    if (/console\.exe$/i.test(windows)) fail('Choose the Godot editor, not the console executable.');
    scanned = await findCandidates(winEnv, [windows]);
    const found = scanned.find(r => unity.samePath(r.path, windows));
    if (!found) fail(`The Godot executable is missing or unreadable: ${windows}.`);
    if (compareVersion(found.version, '4.7') < 0) fail('Godot AI needs Godot 4.7 or newer.');
    fs.mkdirSync(stateDir, { recursive: true });
    const tmp = `${savedPath(stateDir)}.${process.pid}.${require('node:crypto').randomBytes(6).toString('hex')}`;
    try { fs.writeFileSync(tmp, JSON.stringify({ path: found.path, version: found.version, dotnet: found.dotnet, saved_at: new Date().toISOString() }), { mode: 0o600 }); fs.renameSync(tmp, savedPath(stateDir)); } finally { fs.rmSync(tmp, { force: true }); }
  }
  const saved = readSaved(stateDir);
  const rows = scanned || await findCandidates(winEnv, saved ? [saved.path] : []);
  const found = choose(rows, facts);
  return { supported: true, project_version: facts.version, saved: saved ? { path: saved.path, version: saved.version } : null, found: found ? { path: found.path, version: found.version } : null, ...(!found ? { message: `Godot ${facts.version} was not found on this PC. Install it, or set its location under Projects → Settings → Tools.` } : {}) };
}
module.exports = { findProject, readVersion, checkProject, classify, interactiveEditor, discover, findCandidates, choose, readSaved, resolveEditor, location, identityAlive, requestQuit };
