'use strict';
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const connectors = require('../../connectors');
const folderTools = require('./folder-tools');
const sharedTools = require('./shared-tools');
const privateSecret = require('./private-secret');
const { readSharedKeys } = require('./shared-keys');
const { TOOL_ROLES, readProjectMcp, serverLabel } = require('./project-mcp');
const { missingPrograms } = require('./project-programs');
const { projectIdentity, readKeyStore, launchKeys, keyReferences, usableReason } = require('./project-keys');
const { windowsTarget, rewriteUrl } = require('./win-mark');
const { wrapEntries, cacheKey } = require('./win-tool-wrap');
const ROOT = path.resolve(__dirname, '../..');

async function preflight(service, { input, session, adapter, worktree }) {
    const name = session.name;
    const workspace = worktree;
    worktree = session.primary_worktree || worktree;
    const { wsl, mount } = service.win?.detected || { wsl: false, mount: '/mnt' };
    const read = session.assistant || session.project_lead || session.project_lead_helper ? { mcp: null, warnings: [], hash: null, dropped: [] } : await readProjectMcp(worktree, { wsl, mount, kernel: !!service.win?.detected?.kernel });
    let { mcp } = read;
    const { warnings } = read;
    const tools = TOOL_ROLES.has(input.role) && !session.assistant && !session.project_lead && !session.project_lead_helper;
    const codexHome = adapter.sandboxed?.(session) ? (session.account_dir ? adapter.loginEnv(session.account_dir).CODEX_HOME : adapter.usual()) : null;
    const sandbox = tools && codexHome ? { cli: input.cli, codexHome } : undefined;
    const thread = tools && service.threadWorktree({ ...input, multi_repo: session.multi_repo, primary_worktree: session.primary_worktree }, workspace);
    let programs = [];
    if (thread && mcp && Object.keys(mcp.servers).length) programs = missingPrograms({ worktree, mcp, path: await service.tmuxPath(), wsl, mount });
    return { name, worktree, wsl, mount, read, mcp, warnings, tools, codexHome, sandbox, thread, programs };
}

async function prepare(service, { input, session, adapter, worktree, promptPath, rolePrompt, resume, launchExtras, preflightResult }) {
    const first = preflightResult || await preflight(service, { input, session, adapter, worktree });
    let { name, worktree: primary, wsl, mount, read, mcp, warnings, tools, codexHome, sandbox, thread, programs } = first;
    worktree = primary;
    const context = { ...(launchExtras === undefined ? {} : { launchExtras }), stateDir: service.stateDir, promptPath, rolePrompt, mcp, tools: TOOL_ROLES.has(input.role), accountDir: session.account_dir, wsl, mount, replaceEntries: undefined, engines: undefined, extraServers: undefined, resume };
    const wrapFolderWindows = wsl && tools && !session.repos && connectors.manifest(input.cli).wrapProjectTools;
    const readyFile = path.join(service.stateDir, 'win-ready', name);
    let commonDir = worktree;
    if (wrapFolderWindows) { const common = await service.toolPreparationCommand('git', ['-C', worktree, 'rev-parse', '--path-format=absolute', '--git-common-dir']); commonDir = common.ok && common.stdout.trim() || worktree; }
    let folder = [], scriptRows = [], validScripts = [], keyedLines = [], projectExtraServers = [], hasValidScript = false;
    if (tools) {
      if (!Object.hasOwn(session, 'shared_tools')) {
        const choice = input.shared_tools;
        session.shared_tools = { repo: choice?.repo || null, copy: null };
        if (choice) {
          if (await sharedTools.findSharedProject(choice.repo, [worktree])) session.shared_tools.own = true;
          else {
            const projectPath = await sharedTools.findSharedProject(choice.repo, choice.candidates);
            if (!projectPath) session.shared_tools.reason = "the shared tools project isn't added on this machine";
            else {
              const result = await sharedTools.refreshShared({ stateDir: service.stateDir, projectPath, deadlineMs: service.sharedToolsDeadlineMs || 20000 });
              session.shared_tools.copy = result.copy;
              if (result.error && !result.copy) session.shared_tools.reason = `shared tools couldn't be fetched: ${result.error}`;
              else if (result.error) console.error(`${name}: shared tools: ${result.error}`);
              const pins = new Set([...Object.values(service.sessions), ...(service.startingToolPins || [])].filter(s => !s.ended_at && !['ended', 'stopped', 'failed'].includes(s.status)).map(s => s.shared_tools?.copy).filter(Boolean));
              await sharedTools.cleanupCopies(service.stateDir, pins).catch(error => service.log(error));
            }
          }
        }
      }
      const pathText = await service.tmuxPath();
      const found = await folderTools.discover({ worktree, shared: session.shared_tools.copy, path: pathText });
      const skippedWindows = row => { folder.push({ names: [row.name], text: `tool ${row.name}: skipped in sandboxed Codex (Windows programs cannot run inside Codex's Linux sandbox; set Codex to unrestricted in Settings to use it)` }); };
      folder = [...found.problems];
      if (session.repos) for (const [alias, repo] of Object.entries(session.repos)) {
        if (repo.worktree === session.primary_worktree) continue;
        if (fs.existsSync(path.join(repo.worktree, '.mcp.json')) || fs.existsSync(path.join(repo.worktree, '.wheelchair', 'tools'))) folder.push({ names: [], text: `${alias}: secondary repo project tools are not loaded in multi-repo threads` });
      }
      if (session.shared_tools.reason) folder.push({ names: [], text: session.shared_tools.reason });
      for (const row of found.rows) row.key_store = folderTools.toolKeyStore(row, !!session.shared_tools.own);
      hasValidScript = found.rows.some(row => row.tool?.kind === 'script');
      validScripts = found.rows.filter(row => row.tool?.kind === 'script' && row.status !== 'hidden');
      const machineKeys = !!(adapter.shellToolsOnly?.(session) && adapter.keyedToolsByMachine?.(session));
      if (adapter.shellToolsOnly?.(session) && !machineKeys) { const keyedNames = new Set(validScripts.filter(row => row.tool.keys.length).map(row => row.name)); folder = folder.filter(line => !(line.names.length === 1 && keyedNames.has(line.names[0]))); }
      const reason = adapter.keyedToolsReason?.(session) || null;
      if (adapter.shellToolsOnly?.(session) && !machineKeys) keyedLines = validScripts.filter(row => row.tool.keys.length).map(row => ({ names: [row.name], text: `tool ${row.name} needs keys, which ${reason}` }));
      scriptRows = [];
      for (let row of found.usable.filter(row => row.kind === 'script')) {
        if (wrapFolderWindows && folderTools.isWindowsExecutable(row, pathText, mount)) { if (adapter.sandboxed?.(session)) { skippedWindows(row); continue; } row = { ...row, windows: true }; }
        if (row.tool.keys.length && adapter.shellToolsOnly?.(session) && !machineKeys) continue;
        if (row.tool.keys.length) {
          try {
            const store = row.key_store === 'shared' ? await readSharedKeys(service.stateDir) : await readKeyStore(service.stateDir, await projectIdentity(worktree));
            const missing = row.tool.keys.filter(k => !Object.hasOwn(store.keys, k) || usableReason(store.keys[k]));
            if (missing.length) { (machineKeys ? keyedLines : folder).push({ names: [row.name], text: `${row.source === 'shared' ? 'shared tool' : 'tool'} ${row.name} needs ${missing.length === 1 ? 'key' : 'keys'} ${missing.join(', ')}, not set on this machine${machineKeys ? ' when this session started; set it and run again' : ''}` }); continue; }
          } catch (error) { folder.push({ names: [row.name], text: error.message }); continue; }
        }
        if (!(machineKeys && row.tool.keys.length)) scriptRows.push(row);
      }
      const servers = [];
      for (const row of found.usable.filter(row => row.kind === 'server').sort((a, b) => a.name.localeCompare(b.name))) {
        if (session.repos && (row.tool.windows || (wsl && require('./win-engines').toolEngine(row.tool.start?.slice(1) || []) === 'godot'))) { folder.push({ names: [row.name], text: `tool ${row.name}: Windows tools are not supported on multi-repo threads yet` }); continue; }
        if (wrapFolderWindows && adapter.sandboxed?.(session) && folderTools.isWindowsExecutable(row, pathText, mount)) { skippedWindows(row); continue; }
        if (row.tool.keys.length && !adapter.shellToolsOnly?.(session)) {
          try {
            const store = row.key_store === 'shared' ? await readSharedKeys(service.stateDir) : await readKeyStore(service.stateDir, await projectIdentity(worktree));
            const missing = row.tool.keys.filter(k => !Object.hasOwn(store.keys, k) || usableReason(store.keys[k]));
            if (missing.length) { folder.push({ names: [row.name], text: `${row.source === 'shared' ? 'shared tool' : 'tool'} ${row.name} needs ${missing.length === 1 ? 'key' : 'keys'} ${missing.join(', ')}, not set on this machine` }); continue; }
          } catch (error) { folder.push({ names: [row.name], text: error.message }); continue; }
        }
        const options = { stateDir: service.stateDir, sandbox };
        if (service.win?.detected?.kernel && connectors.manifest(input.cli).wrapProjectTools && row.tool.transport === 'http' && row.tool.windows === true) {
          try { const target = windowsTarget({ type: 'http', url: row.tool.url }); if (!target) throw new Error('invalid Windows tool address'); const port = await service.win.forwards.get(target.port); options.urlOverride = rewriteUrl(row.tool.url, port); if (options.urlOverride === null) throw new Error('invalid Windows tool address'); }
          catch (error) { folder.push({ names: [row.name], text: `tool ${row.name}: couldn't reach Windows (${error.message || String(error)}); left out of this session` }); continue; }
        } else if (wrapFolderWindows && folderTools.isWindowsExecutable(row, pathText, mount)) {
          options.win = true; options.unity = require('./win-engines').toolEngine(row.tool.start.slice(1)) === 'unity';
          if (folderTools.shouldWrapWindowsProxy(row, pathText, mount)) {
            options.winReadyFile = readyFile;
            if (!row.tool.keys.length) options.winListCache = path.join(service.stateDir, 'win-tool-lists', `${cacheKey(commonDir, row.name, { command: folderTools.resolveProgram(row.tool.start[0], row.dir, pathText) || row.tool.start[0], args: row.tool.start.slice(1) })}.json`);
          }
        }
        servers.push(folderTools.serverEntry(worktree, row, options));
      }
      const entries = [...(scriptRows.length ? [folderTools.bridgeEntry(worktree, scriptRows, { stateDir: service.stateDir, sandbox, ...(scriptRows.some(row => row.windows) ? { winReadyFile: readyFile } : {}) })] : []), ...servers];
      projectExtraServers = entries.filter(entry => {
        if (!mcp?.names.includes(entry.name)) return true;
        folder.push({ names: [entry.name], text: `tool ${entry.name}: hidden by the .mcp.json server of the same name` });
        return false;
      });
      context.extraServers = [...projectExtraServers];
      if (service.platform === 'linux') {
        if (mcp?.names.includes(privateSecret.PRIVATE_TOOLS_RESERVED)) {
          if (Object.hasOwn(mcp.servers, privateSecret.PRIVATE_TOOLS_RESERVED)) {
            const serversCopy = { ...mcp.servers };
            delete serversCopy[privateSecret.PRIVATE_TOOLS_RESERVED];
            mcp = { ...mcp, servers: serversCopy };
          }
          folder.push({ names: [privateSecret.PRIVATE_TOOLS_RESERVED], text: `${privateSecret.PRIVATE_TOOLS_RESERVED}: reserved for Wheelchair private tools; project declaration ignored` });
        }
        context.extraServers.push(privateSecret.privateToolsEntry({ socketPath: service.privateSecretSocket, sandbox }));
      }
    }
    const engines = Object.fromEntries(Object.entries(mcp?.servers || {}).map(([name, entry]) => [name, (entry.type === undefined || entry.type === 'stdio') && Array.isArray(entry.args) ? require('./win-engines').toolEngine(entry.args) : null]));
    context.mcp = mcp;
    context.engines = engines;
    if (wsl && tools && mcp && !session.repos && connectors.manifest(input.cli).wrapProjectTools) {
      context.replaceEntries = wrapEntries({ servers: mcp.servers, wsl, mount, engines,
        readyFile: path.join(service.stateDir, 'win-ready', name),
        cacheFile: (n, e) => path.join(service.stateDir, 'win-tool-lists', `${cacheKey(commonDir, n, e)}.json`) });
    }
    if (service.win?.detected?.kernel && tools && !session.repos && connectors.manifest(input.cli).wrapProjectTools && mcp) {
      const names = (mcp.windows || []).filter(name => Object.hasOwn(mcp.servers, name));
      if (names.length) {
        // Marked HTTP tools; wrapEntries above only replaces stdio entries, so names never collide.
        context.replaceEntries ||= Object.create(null);
        await Promise.all(names.map(async name => {
          const entry = mcp.servers[name];
          try {
            const target = windowsTarget(entry);
            if (!target) throw new Error('invalid Windows tool address');
            const port = await service.win.forwards.get(target.port);
            const url = rewriteUrl(entry.url, port);
            if (url === null) throw new Error('invalid Windows tool address');
            Object.defineProperty(context.replaceEntries, name, { value: { ...entry, url }, enumerable: true, writable: true, configurable: true });
          } catch (error) {
            Object.defineProperty(context.replaceEntries, name, { value: null, enumerable: true, writable: true, configurable: true });
            console.error(`${session.name}: project tools: ${serverLabel(name)}: couldn't reach Windows (${error.message || String(error)}); left out of this session`);
          }
        }));
      }
    }
    if (tools && mcp && connectors.manifest(input.cli).wrapProjectTools) {
      for (const [name, entry] of Object.entries(mcp.servers)) {
        if (engines[name] !== 'godot') continue;
        context.replaceEntries ||= Object.create(null);
        context.replaceEntries[name] = { ...entry, command: process.execPath, args: require('./win-tool-wrap').guardCommand(entry.command, entry.args).slice(1) };
      }
    }
    if (session.repos && mcp) {
      context.replaceEntries ||= Object.create(null);
      if (wsl) for (const [name, entry] of Object.entries(mcp.servers)) {
        if (engines[name] === 'godot') { context.replaceEntries[name] = null; folder.push({ names: [name], text: `${name}: Windows tools are not supported on multi-repo threads yet` }); }
      }
      for (const name of mcp.windows || []) { context.replaceEntries[name] = null; folder.push({ names: [name], text: `${name}: Windows tools are not supported on multi-repo threads yet` }); }
    }
    return { input, session, adapter, worktree, promptPath, rolePrompt, resume, context, mcp, tools, engines, projectExtraServers, scriptRows, read, warnings, thread, programs, folder, keyedLines, hasValidScript, validScripts, codexHome, wsl, mount };
}

function record(service, prepared, built) {
    const { input, session, worktree, promptPath, rolePrompt, mcp, tools, engines, projectExtraServers, read, warnings, thread, programs, folder, keyedLines } = prepared;
    const loaded = (built.loaded || []).map(entry => ({ ...entry, engine: engines[entry.name] || projectExtraServers.find(extra => extra.name === entry.name)?.engine }));
    session.editor_tools = [...new Set(loaded.map(entry => entry.engine).filter(Boolean))];
    const windowsTools = loaded.some(entry => entry.windows);
    const wrappedTools = loaded.some(entry => entry.wrapped);
    if (TOOL_ROLES.has(input.role)) for (const warning of [...warnings, ...(built.warnings || [])]) console.error(`${session.name}: project tools: ${warning.text}`);
    if (tools) service.updateProjectTools(input, session, worktree, promptPath, rolePrompt, { ...read, mcp }, built, thread, programs, folder, projectExtraServers, keyedLines);
    return { loaded, windowsTools, wrappedTools };
}



async function keyEnv(service, prepared, names) {
  const { input, session, worktree, mcp } = prepared;
  if (!mcp || !TOOL_ROLES.has(input.role) || !connectors.manifest(input.cli).injectProjectKeys || !Object.keys(keyReferences(mcp.rawServers).references).length) return {};
  try {
    const identity = await projectIdentity(worktree, service.toolPreparationCommand?.bind(service));
    const store = await readKeyStore(service.stateDir, identity);
    const { env, heldBack } = launchKeys(mcp.rawServers, store);
    const references = names === undefined ? null : keyReferences(Object.fromEntries(Object.entries(mcp.rawServers).filter(([name]) => new Set(names).has(name)))).references;
    const held = references ? heldBack.filter(name => Object.hasOwn(references, name)) : heldBack;
    if (held.length) console.error(`${session.name}: project tools: held back ${held.join(', ')}: also used in a command, args or URL`);
    return Object.fromEntries(Object.entries(env).filter(([name]) => !references || Object.hasOwn(references, name)));
  } catch { console.error("the key store on this machine can't be read"); return {}; }
}

async function ready(service, prepared, loaded, { baseEnv, timeoutMs } = {}) {
  const { input, session, adapter, worktree, resume, mcp, tools, wsl, mount, hasValidScript, validScripts } = prepared;
  const env = baseEnv;
  if (!tools) return { env, lines: [] };
  const windowsTools = loaded.some(entry => entry.windows), wrappedTools = loaded.some(entry => entry.wrapped);
      const started = Date.now();
      await service.win?.beforeLaunch(session, { windowsTools, wrappedTools, ...(timeoutMs === undefined ? {} : { timeoutMs }) });
      let timer;
      const remaining = Math.max(0, (timeoutMs ?? service.win?.readyTimeoutMs ?? 45000) - (Date.now() - started));
      const extra = await Promise.race([
        service.win?.sessionEnv(session, { ...process.env, ...Object.fromEntries(env) }) || {},
        new Promise(resolve => { timer = setTimeout(() => resolve({}), remaining); })
      ]);
      clearTimeout(timer);
      env.push(...Object.entries(extra));
      const unityProject = fs.existsSync(path.join(worktree, 'ProjectSettings', 'ProjectVersion.txt'));
      let version;
      try { version = (await fsp.readFile(path.join(worktree, 'ProjectSettings', 'ProjectVersion.txt'), 'utf8')).match(/^m_EditorVersion:\s*(\S+)/m)?.[1]; } catch {}
      const unityExists = !!version && fs.existsSync(path.join(mount, 'c/Program Files/Unity/Hub/Editor', version, 'Editor/Unity.exe'));
      const lines = require('./win-prompt').promptLines({ health: service.win?.bridgeHealth(), wsl, loaded, mcp, copy: extra.WHEELCHAIR_WINDOWS_PROJECT, cli: session.cli, codexMode: session.codex_mode, unityProject, role: input.role, root: ROOT, version, unityExists, worktree });
      if (!resume && hasValidScript && adapter.shellToolsOnly?.(session)) lines.push(`Folder tools: this session can't call them through MCP. Run \`node ${ROOT}/viewer/app/wc.js tool list\` to see them and \`node ${ROOT}/viewer/app/wc.js tool run <name> --input '<json>'\` to run a script tool; give that shell command a timeout longer than the tool's timeout_seconds (default 120 s).${(adapter.shellToolsOnly?.(session) && adapter.keyedToolsByMachine?.(session)) ? ' `wc.js tool run` runs tools that need keys on the machine with their keys; their key values never appear in the result.' : validScripts.some(row => row.tool.keys.length) && adapter.keyedToolsReason?.(session) ? ` Tools that need keys aren't available in this session (${adapter.keyedToolsReason(session)}).` : ''}`);
      return { env, lines };
 }

function removedNames(adapter, env = process.env) {
  return Object.keys(env).filter(name => name === 'WHEELCHAIR_SESSION_TOKEN' || (adapter.signInEnv || []).some(prefix => name.startsWith(prefix))).sort();
}
module.exports = { preflight, prepare, record, keyEnv, ready, removedNames };
