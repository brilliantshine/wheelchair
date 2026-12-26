'use strict';
// Known names include the saved executable and live record names, compared case-insensitively with or without .exe.
// Expected blocked reasons use UserError; unexpected failures propagate.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const unity = require('./win-unity');
const { commandLineArgs, normalizePath, identityAlive, requestQuit } = unity;
class UserError extends Error {}
const MIN_VERSION = '4.7';
function isConsole(name) { return /console(?:\.exe)?$/i.test(name) || /^Godot Engine \(Console\)$/i.test(name); }
function fits(candidate, project) { return candidate.version === project.version && (!project.dotnet || candidate.dotnet); }
function nameKey(name) { return path.win32.basename(name).replace(/\.exe$/i, '').toLowerCase(); }
function findProject(root) {
  if (fs.existsSync(path.join(root, 'project.godot'))) return root;
  let listed;
  try { listed = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { throw new UserError(`Git could not list this checkout's files: ${String(e.stderr || e.message).trim().split('\n')[0]}`); }
  const files = listed.split('\0').filter(p => p && fs.existsSync(path.join(root, p)) && p.split('/').at(-1) === 'project.godot' && !p.split('/').includes('addons')).sort();
  if (files.length > 1) throw new UserError(`Several Godot projects found: ${files.join(', ')}. Wheelchair needs one, or one at the top of the repository.`);
  return files.length ? path.dirname(path.join(root, files[0])) : null;
}
function readVersion(project) {
  const text = fs.readFileSync(path.join(project, 'project.godot'), 'utf8');
  const features = text.match(/^\s*config\/features\s*=\s*PackedStringArray\s*\(([^)]*)\)/m)?.[1] || '';
  const version = features.match(/"(\d+\.\d+)"/)?.[1];
  if (!version) throw new UserError('Open and save this project once in Godot so it records its version.');
  if (compareVersion(version, MIN_VERSION) < 0) throw new UserError(`Godot AI needs Godot 4.7 or newer; this project uses ${version}.`);
  return { version, dotnet: /"C#"/.test(features) };
}
function checkProject(root, project = findProject(root)) {
  if (!project) return null;
  const facts = readVersion(project);
  const check = spawnSync('git', ['check-ignore', '-q', path.relative(root, path.join(project, '.godot')) + '/'], { cwd: root });
  if (check.error || (check.status !== 0 && check.status !== 1)) throw new Error(`git check-ignore failed: ${check.error?.message || (String(check.stderr || '').trim() || `exit ${check.status}`)}.`);
  if (check.status === 1) throw new UserError('Add .godot/ to .gitignore first.');
  return { project, ...facts, ...(!fs.existsSync(path.join(project, 'addons/godot_ai/plugin.cfg')) ? { note: 'The Godot AI add-on is not in this copy; its tools will not connect.' } : {}) };
}
function compareVersion(a, b) { const x = a.split('.').map(Number), y = b.split('.').map(Number); return (x[0] - y[0]) || (x[1] - y[1]); }
function classify(program, args, base, known = false) {
  if ((!known && !/godot/i.test(path.win32.basename(program))) || isConsole(program)) return null;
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
function interactiveEditor(program, args, copyRoot, names = []) { const editor = program.replace(/_console(?=\.exe$)/i, ''); const hasPath = args.some(a => a.toLowerCase() === '--path' || /(?:^|[\\/])project\.godot$/i.test(a)); const effective = !hasPath && args.some(a => ['--editor', '-e'].includes(a.toLowerCase())) ? [...args, '--path', copyRoot] : args; const result = classify(editor, effective, copyRoot, names.some(n => nameKey(n) === nameKey(editor))); return result?.kind === 'editor' ? result.folder : null; }
function inside(folder, root) { const p = normalizePath(folder), r = normalizePath(root); return p === r || p.startsWith(r + '\\'); }
async function call(winEnv, op, args, body) {
  const data = Buffer.from(JSON.stringify(args)).toString('base64');
  const result = await winEnv.ps(`# wc:${op} ${data}\n${body.replaceAll('$WC_ARGS', data)}`);
  if (result.code) throw new Error(result.stderr || `${op} failed`);
  try { return JSON.parse(result.stdout.trim()); } catch { throw new Error(`${op}: invalid output`); }
}
async function discover(winEnv, copyRoot, names = [], stateDir) {
  const saved = stateDir ? readSaved(stateDir, true) : null;
  names = [...names, ...(saved ? [path.win32.basename(saved.path)] : [])].map(nameKey);
  const rows = await call(winEnv, 'godotscan', { names }, `
$ErrorActionPreference='Stop'
$a=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('$WC_ARGS')) | ConvertFrom-Json
$rows=@(Get-CimInstance Win32_Process | Where-Object { $_.Name -like '*godot*' -or $a.names -contains [IO.Path]::GetFileNameWithoutExtension($_.Name) } | Where-Object { $_.Name -notlike '*console.exe' } | ForEach-Object {
 $name=[string]$_.Name; $stem=[IO.Path]::GetFileNameWithoutExtension($name)
 $possible=($a.names -contains $stem) -or ($stem -match '(?i)^godot(?:$|[^a-z])')
 $p=Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue
 if ($null -eq $p) { if ($possible -and (Get-CimInstance Win32_Process -Filter ("ProcessId = " + $_.ProcessId) -ErrorAction Stop)) { throw 'unreadable process identity' }; return }
 if ($null -eq $_.CommandLine) { if ($possible) { throw 'unreadable command line' }; return }
 try { [pscustomobject]@{ name=$name; pid=[int]$_.ProcessId; parent=[int]$_.ParentProcessId; created=$p.StartTime.ToUniversalTime().ToFileTimeUtc().ToString(); commandLine=[string]$_.CommandLine; handle=$p.MainWindowHandle.ToInt64().ToString(); title=[string]$p.MainWindowTitle } } catch { if ($possible) { throw }; return }
})
ConvertTo-Json -InputObject $rows -Compress
`);
  if (!Array.isArray(rows)) throw new Error('godotscan: invalid output');
  for (const p of rows) if (!Number.isSafeInteger(p.pid) || p.pid <= 0 || !Number.isSafeInteger(p.parent) || typeof p.created !== 'string' || !/^\d+$/.test(p.created) || typeof p.name !== 'string' || typeof p.commandLine !== 'string' || !p.commandLine || typeof p.handle !== 'string' || typeof p.title !== 'string') throw new Error('godotscan: unreadable process identity');
  const matches = rows.map(p => { const argv = commandLineArgs(p.commandLine); return { ...p, argv, parsed: classify(p.name, argv.slice(1), null, names.includes(nameKey(p.name))) }; }).filter(p => p.parsed && inside(p.parsed.folder, copyRoot)).map(p => ({ ...p, project_windows: p.parsed.folder }));
  const editors = matches.filter(p => p.parsed.kind === 'editor');
  const editor = editors.length === 1 ? { ...editors[0], state: editors[0].handle !== '0' && !!editors[0].handle && / - Godot Engine$/i.test(editors[0].title) ? 'open' : 'starting', unsaved: /^\(\*\)/.test(editors[0].title) } : null;
  return { editors: editors.map(({pid, created, project_windows}) => ({pid, created, project_windows})), editor, batch: matches.filter(p => p.parsed.kind === 'batch'), games: matches.filter(p => p.parsed.kind === 'game'), ambiguous: editors.length > 1 };
}
function candidate(row) {
  if (!row || typeof row.path !== 'string' || !/\.exe$/i.test(row.path) || (isConsole(row.path) || isConsole(row.productName))) return null;
  const info = [row.productVersion, row.fileVersion].filter(x => typeof x === 'string' && x).join(' ');
  if ((info || row.productName) && !/^Godot Engine$/i.test(row.productName)) return null;
  const source = /\d+\.\d+/.test(info) ? info : path.win32.basename(row.path);
  const match = source.match(/(?:^|[^\d])(\d+)\.(\d+)(?:\.(\d+))?/);
  if (!match) return null;
  return { path: row.path, version: `${+match[1]}.${+match[2]}`, patch: +(match[3] || row.build || 0), dotnet: /(?:mono|\.net)/i.test(source), stable: !/(?:alpha|beta|rc|dev|preview)/i.test(source) };
}
async function findCandidates(winEnv, paths = []) {
  const rows = await call(winEnv, 'godotfind', { paths }, `
$ErrorActionPreference='Stop'
$a=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('$WC_ARGS')) | ConvertFrom-Json
$files=[Collections.Generic.List[string]]::new()
function Usable($p, $type) { if ([string]::IsNullOrWhiteSpace($p)) { return $false }; try { if (-not (Test-Path -LiteralPath $p -PathType $type -ErrorAction Stop)) { return $false }; return $true } catch { return $false } }
function AddFile($p) { if ((Usable $p Leaf) -and $p -match '(?i)godot.*\\.exe$') { $f=Get-Item -LiteralPath $p -Force -ErrorAction Stop; if ($f.LinkType -eq 'SymbolicLink' -and $f.Target) { $target=@($f.Target)[0]; if (-not [IO.Path]::IsPathRooted($target)) { $target=[IO.Path]::Combine($f.DirectoryName,$target) }; $p=[IO.Path]::GetFullPath($target) }; $files.Add($p) } }
function ListIn($p, $filter, $type) { if (-not (Usable $p Container)) { return }; $o=@{ LiteralPath=$p; Filter=$filter; ErrorAction='Stop' }; $o[$type]=$true; try { Get-ChildItem @o } catch [IO.IOException], [UnauthorizedAccessException] { return } }
function AddDir($p) { ListIn $p '*godot*.exe' File | ForEach-Object { AddFile $_.FullName } }
function AddChildren($p) { ListIn $p 'Godot*' Directory | ForEach-Object { AddDir $_.FullName } }
foreach ($p in $a.paths) { if (Usable $p Leaf) { $files.Add($p) } }
Get-CimInstance Win32_Process | Where-Object { $_.Name -like '*godot*.exe' } | ForEach-Object { AddFile $_.ExecutablePath }
foreach ($dir in ($env:PATH -split ';')) { $dir=[Environment]::ExpandEnvironmentVariables($dir.Trim().Trim('"')); if ($dir -notmatch '(?i)\\\\scoop\\\\shims(?:\\\\|$)') { AddDir $dir } }
$winget=[IO.Path]::Combine($env:LOCALAPPDATA, 'Microsoft\\WinGet\\Packages')
ListIn $winget 'GodotEngine.*' Directory | ForEach-Object { AddDir $_.FullName }
$scoop=[IO.Path]::Combine($env:USERPROFILE, 'scoop\\apps')
ListIn $scoop 'godot*' Directory | ForEach-Object { AddDir ([IO.Path]::Combine($_.FullName,'current')) }
$steam=(Get-ItemProperty 'HKCU:\\Software\\Valve\\Steam' -ErrorAction SilentlyContinue).SteamPath
if ($steam) { $libs=@($steam); $vdf=[IO.Path]::Combine($steam,'steamapps\\libraryfolders.vdf'); if (Usable $vdf Leaf) { $libs += @(Get-Content -LiteralPath $vdf -ErrorAction Stop | ForEach-Object { if ($_ -match '"path"\\s+"([^"]+)"') { $matches[1].Replace('\\\\','\\') } }) }; foreach ($lib in $libs) { AddDir ([IO.Path]::Combine($lib,'steamapps\\common\\Godot Engine')) } }
foreach ($dir in @($env:ProgramFiles, [Environment]::GetFolderPath('ProgramFilesX86'), [IO.Path]::Combine($env:LOCALAPPDATA,'Programs'), 'C:\\')) { AddChildren $dir }
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [IO.Path]::Combine($env:USERPROFILE,'Downloads'))) { AddDir $dir; AddChildren $dir }
$rows=@($files | Select-Object -Unique | ForEach-Object { if (Usable $_ Leaf) { $f=Get-Item -LiteralPath $_ -Force -ErrorAction Stop; $v=$f.VersionInfo; [pscustomobject]@{ path=$f.FullName; productName=[string]$v.ProductName; productVersion=[string]$v.ProductVersion; fileVersion=[string]$v.FileVersion; build=[int]$v.FileBuildPart } } })
ConvertTo-Json -InputObject $rows -Compress
`);
  if (!Array.isArray(rows) || rows.some(r => !r || typeof r.path !== 'string' || typeof r.productName !== 'string' || typeof r.productVersion !== 'string' || typeof r.fileVersion !== 'string' || !Number.isInteger(r.build))) throw new Error('godotfind: invalid output');
  return rows.map(candidate).filter(Boolean);
}
function choose(rows, project) {
  return rows.filter(c => fits(c, project)).sort((a,b) => (!project.dotnet ? Number(a.dotnet)-Number(b.dotnet) : 0) || Number(b.stable)-Number(a.stable) || b.patch-a.patch)[0] || null;
}
function savedPath(stateDir) { return path.join(stateDir, 'godot.json'); }
function readSaved(stateDir, ignoreCorrupt = false) {
  let text;
  try { text = fs.readFileSync(savedPath(stateDir), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  try { const data = JSON.parse(text); if (!data || typeof data.path !== 'string' || typeof data.version !== 'string' || typeof data.dotnet !== 'boolean') throw new Error('Invalid saved location'); return data; }
  catch { if (ignoreCorrupt) return null; throw new UserError('The saved Godot location could not be read. Set it again under Projects → Settings → Tools.'); }
}
function selectEditor(saved, rows, project) {
  const current = saved && rows.find(r => unity.samePath(r.path, saved.path));
  if (saved && !current) throw new UserError(`The saved Godot was not found: ${saved.path}.`);
  if (current && fits(current, project)) return current;
  const selected = choose(rows, project);
  if (selected) return selected;
  if (current && project.dotnet && !current.dotnet && current.version === project.version) throw new UserError('The saved Godot has no .NET support, which this C# project needs, and no .NET build was found.');
  if (current) throw new UserError(`The saved Godot is ${current.version}, but this project uses ${project.version}, and ${project.version} was not found.`);
  throw new UserError(`Godot ${project.version} was not found on this PC. Install it, or set its location under Projects → Settings → Tools.`);
}
async function resolveEditor(winEnv, stateDir, project) {
  const saved = readSaved(stateDir);
  return selectEditor(saved, await findCandidates(winEnv, saved ? [saved.path] : []), project).path;
}
async function locationImpl({ winEnv, stateDir, project, action, location: input, supported = true }) {
  if (!supported) return { supported: false, project_version: null, saved: null, found: null };
  let facts, projectError;
  try { const dir = findProject(project); if (!dir) throw new UserError('No Godot project was found.'); facts = readVersion(dir); } catch (e) { if (!(e instanceof UserError)) throw e; projectError = e.message; }
  if (!['read', 'save', 'clear'].includes(action)) throw new UserError('Invalid Godot location action.');
  if (action === 'clear') fs.rmSync(savedPath(stateDir), { force: true });
  let scanned;
  if (action === 'save') {
    const fail = message => { throw new UserError(message); };
    if (typeof input !== 'string' || !input.trim()) fail('Enter a Godot executable path.');
    input = input.trim().replace(/^"|"$/g, '').trim();
    if (!input) fail('Enter a Godot executable path.');
    const windows = /^\/mnt\//i.test(input) ? winEnv.toWindows(input) : input;
    if (!/\.exe$/i.test(windows)) fail('The Godot location must be an .exe file.');
    if (isConsole(windows)) fail('Choose the Godot editor, not the console executable.');
    scanned = await findCandidates(winEnv, [windows]);
    const found = scanned.find(r => unity.samePath(r.path, windows));
    if (!found) fail(`The Godot executable is missing or unreadable: ${windows}.`);
    if (compareVersion(found.version, MIN_VERSION) < 0) fail('Godot AI needs Godot 4.7 or newer.');
    fs.mkdirSync(stateDir, { recursive: true });
    const tmp = `${savedPath(stateDir)}.${process.pid}.${require('node:crypto').randomBytes(6).toString('hex')}`;
    try { fs.writeFileSync(tmp, JSON.stringify({ path: found.path, version: found.version, dotnet: found.dotnet, saved_at: new Date().toISOString() }), { mode: 0o600 }); fs.renameSync(tmp, savedPath(stateDir)); } finally { fs.rmSync(tmp, { force: true }); }
  }
  const saved = readSaved(stateDir, true);
  const rows = scanned || await findCandidates(winEnv, saved ? [saved.path] : []);
  let found, message = projectError;
  if (facts) { try { found = selectEditor(saved, rows, facts); } catch (e) { if (!(e instanceof UserError)) throw e; message = e.message; } }
  return { supported: true, project_version: facts?.version || null, saved: saved ? { path: saved.path, version: saved.version } : null, found: found ? { path: found.path, version: found.version } : null, ...(message ? { message } : {}) };
}
async function location(args) { try { return await locationImpl(args); } catch (e) { if (e instanceof UserError) e.status = 400; throw e; } }
module.exports = { UserError, findProject, readVersion, checkProject, classify, interactiveEditor, discover, findCandidates, choose, readSaved, resolveEditor, location, identityAlive, requestQuit };
