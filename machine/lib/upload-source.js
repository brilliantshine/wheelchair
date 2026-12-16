'use strict';
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const os = require('node:os');
const { matchesCapture } = require('./upload-scope');

const refused = () => Object.assign(new Error('source refused'), { status: 422 });
const within = (root, file) => {
  const rel = path.relative(root, file);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};
const identity = stat => stat && stat.dev > 0n && stat.ino > 0n;
const same = (a, b) => identity(a) && identity(b) && a.dev === b.dev && a.ino === b.ino;
async function canonical(p) {
  if (typeof p !== 'string' || !path.isAbsolute(p)) throw refused();
  return fsp.realpath(p);
}

// All arguments besides sourcePath must come from authenticated machine state, never the request.
// The caller owns the returned handle and must close it after copying.
async function openUploadSource({ sourcePath, stateDir, sessionRoots = [], captureRecords = [], allowCapturedImage = false, allowedRoots, allowedPaths = [], image = false, maxBytes = 25 * 1024 * 1024, homeDir = os.homedir(), environment = process.env, credentialPaths = [] }) {
  let handle;
  try {
    if (typeof sourcePath !== 'string' || !path.isAbsolute(sourcePath) || !Number.isSafeInteger(maxBytes) || maxBytes < 0) throw refused();
    if (image && !['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(path.extname(sourcePath).toLowerCase())) throw refused();
    handle = await fsp.open(sourcePath, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0));
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile() || !identity(stat) || stat.nlink !== 1n || stat.size > BigInt(maxBytes)) throw refused();
    const realPath = await canonical(sourcePath);
    if (!same(stat, await fsp.stat(realPath, { bigint: true }))) throw refused();
    const state = await canonical(stateDir);
    const home = await canonical(homeDir);
    const roots = [
      path.join(home, '.codex'), path.join(home, '.claude'), path.join(home, '.claude.json'),
      path.join(home, '.kimi-code'), path.join(home, '.pi', 'agent'), path.join(home, '.gemini'),
      path.join(home, '.wheelchair', 'accounts'),
      ...['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'KIMI_CODE_HOME', 'PI_CODING_AGENT_DIR'].map(k => environment[k]).filter(Boolean),
      ...credentialPaths,
    ];
    for (const root of roots) {
      if (typeof root !== 'string' || !path.isAbsolute(root)) throw refused();
      let resolved;
      try { resolved = await canonical(root); } catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue; throw error; }
      if (within(resolved, realPath)) throw refused();
    }
    const matchesPath = async list => {
      for (const p of list) { try { if (same(stat, await fsp.stat(await canonical(p), { bigint: true }))) return true; } catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error; } }
      return false;
    };
    const matchesRoot = async list => {
      for (const p of list) { try { if (within(await canonical(p), realPath)) return true; } catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error; } }
      return false;
    };
    const exactCapture = matchesCapture(captureRecords, realPath, stat);
    if (!exactCapture && captureRecords.some(record => record.path === realPath)) throw refused();
    if (within(state, realPath) && !exactCapture && !await matchesRoot(sessionRoots)) throw refused();
    if (allowedRoots !== undefined && !(allowCapturedImage && image && exactCapture)
        && !await matchesRoot(allowedRoots) && !await matchesPath(allowedPaths)) throw refused();
    return { handle, stat, realPath };
  } catch {
    if (handle) await handle.close().catch(() => {});
    throw refused();
  }
}
module.exports = { openUploadSource };
