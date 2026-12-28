'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { PRIVATE_TOOLS_RESERVED } = require('../machine/lib/private-secret');
exports.strictSemver = value => typeof value === 'string' && /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|[0-9A-Za-z-]*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(value);
exports.nativeVersionSupported = (actual, min) => {
  if (typeof actual !== 'string' || typeof min !== 'string') return false;
  if (!/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(actual) || !/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/.test(min)) return false;
  const a = actual.split('.').map(Number), b = min.split('.').map(Number);
  return a[0] === b[0] && (a[1] > b[1] || (a[1] === b[1] && a[2] >= b[2]));
};
// Parse a reported version without treating an unreadable observation as a problem.
exports.nativeProgram = (manifest, text) => {
  const minimum = manifest.nativeMinVersion;
  const match = typeof text === 'string' && text.match(/(?:^|\s)v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)(?=\s|$)/);
  const version = match && exports.strictSemver(match[1]) ? match[1] : null;
  if (!version) return { version: null, minimum, problem: null };
  const a = version.split(/[.+-]/).slice(0, 3).map(Number), b = minimum.split('.').map(Number);
  const problem = version.split('+')[0].includes('-') || a[0] > b[0] ? 'unsupported'
    : a[0] < b[0] || a[1] < b[1] || (a[1] === b[1] && a[2] < b[2]) ? 'too_old' : null;
  return { version, minimum, problem };
};
exports.nativeProgramSupported = (manifest, text) => {
  const program = exports.nativeProgram(manifest, text);
  return program.version !== null && program.problem === null;
};
// Names removed from the native environment must not be referenced by a server.
exports.removedServerName = (entry, removed) => {
  const { referenceNames } = require('../machine/lib/project-keys');
  const names = new Set(removed || []);
  const scan = value => {
    if (typeof value === 'string') {
      for (const name of referenceNames(value)) if (names.has(name)) return name;
    } else if (value && typeof value === 'object') {
      for (const [key, part] of Object.entries(value)) { const found = scan(key) || scan(part); if (found) return found; }
    }
  };
  return scan(entry);
};
exports.nativeServerFloor = (loaded, version, { serverMinVersion, displayName }) => {
  if (exports.nativeVersionSupported(version, serverMinVersion)) return null;
  const names = loaded.map(row => row.name).filter(name => name !== PRIVATE_TOOLS_RESERVED);
  return { servers: null, names: [], loaded: [], warnings: names.length ? [{ names, text: `project tool servers need ${displayName} ${serverMinVersion} or newer` }] : [] };
};
exports.nativeServerAliases = names => {
  const taken = new Set(names.filter(name => name !== 'wheelchair'));
  return names.map(name => {
    if (name !== 'wheelchair') return name;
    let alias = 'project_wheelchair', i = 2;
    while (taken.has(alias)) alias = `project_wheelchair_${i++}`;
    taken.add(alias); return alias;
  });
};
exports.root = path.resolve(__dirname, '..');
exports.quote = value => `'${String(value).replace(/'/g, `'\\''`)}'`;
exports.iso = value => { const date = new Date(typeof value === 'number' ? value * 1000 : value); return value != null && !Number.isNaN(date.getTime()) ? date.toISOString() : null; };
exports.seed = (dir, usual, instruction, cli, id) => {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const source = path.join(usual, instruction), dest = path.join(dir, instruction);
  if (fs.existsSync(source) && !fs.existsSync(dest)) { try { fs.symlinkSync(source, dest); } catch (e) { if (e.code !== 'EEXIST') throw e; } }
  if (cli === 'codex') { try { fs.writeFileSync(path.join(dir, 'config.toml'), 'cli_auth_credentials_store = "file"\n', { flag: 'wx', mode: 0o600 }); } catch (e) { if (e.code !== 'EEXIST') throw e; } }
  fs.writeFileSync(path.join(dir, 'wheelchair-account.json'), JSON.stringify({ id, cli }) + '\n', { mode: 0o600 });
};
exports.status = (cli, args, env, parse) => {
  const r = spawnSync(cli, args, { encoding: 'utf8', timeout: 15000, env: { ...process.env, ...env } });
  return statusResult(r, parse);
};

// HTTP status polling must not stop the machine's event loop. Run the same
// read-only command and parser, preserving nonzero exits for signed-out checks.
exports.asyncStatus = (cli, args, env, parse) => new Promise(resolve => {
  const child = require('node:child_process').execFile(cli, args, {
    // Some model listings ignore SIGTERM. Bound this read-only child
    // within the caller's 15-second status deadline.
    encoding: 'utf8', timeout: 10000, killSignal: 'SIGKILL', env: { ...process.env, ...env },
  }, (error, stdout, stderr) => {
    const failed = error && (error.killed || error.signal || typeof error.code !== 'number');
    resolve(statusResult({ stdout, stderr, status: error?.code ?? 0, error: failed }, parse));
  });
  child.stdin?.end();
});

function statusResult(r, parse) {
  if (r.error || r.signal) return { logged_in: false };
  try {
    if (!parse) return { logged_in: r.status === 0, ...(r.status === 0 ? { login_observation: 'signed_in' } : {}) };
    const result = parse(r.stdout, r);
    if (result && typeof result === 'object') {
      const logged_in = !!result.logged_in;
      return { logged_in, ...(result.login_observation ? { login_observation: result.login_observation } : {}) };
    }
    const logged_in = r.status === 0 && !!result;
    return { logged_in, ...(logged_in ? { login_observation: 'signed_in' } : {}) };
  } catch { return { logged_in: false }; }
}
exports.home = (env, fallback) => process.env[env] || path.join(os.homedir(), fallback);

exports.loadedTools = (names, mcp, mount, replaceEntries = {}) => names.map(name => {
  const entry = mcp.servers[name], stdio = entry.type === undefined || entry.type === 'stdio';
  // `wrapped` means a stdio go-between; a replaced HTTP entry (a Windows forward) is not one, nor is the Godot guard.
  const replacement = Object.hasOwn(replaceEntries || {}, name) ? replaceEntries[name] : null;
  return { name, windows: stdio && require('../machine/lib/project-programs').isWindowsProgram(entry.command, mount || '/mnt'), wrapped: stdio && replacement != null && replacement.args?.[0] !== require('../machine/lib/win-tool-wrap').GUARD };
});


exports.scrubOutput = text => String(text).replace(/sk-or-[A-Za-z0-9_-]+/g, '[redacted key]');

exports.stepVocabularies = { claudeStyle: { card: ['Bash'], agents: ['Agent', 'Task'], web: ['WebFetch', 'WebSearch'], files: ['Read', 'Write', 'Edit', 'MultiEdit', 'Glob', 'Grep', 'NotebookEdit', 'LS'], fileSubstring: false, shellDescription: ['Bash'] }, codexStyle: { card: ['exec_command', 'shell'], agents: ['spawn_agent', 'send_input', 'wait_agent', 'close_agent'], web: ['web_search', 'web_fetch'], files: ['apply_patch', 'view_image'], fileSubstring: true, shellDescription: [] } };
