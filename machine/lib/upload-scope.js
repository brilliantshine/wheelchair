'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// One private record per authenticated source session. Paths and identities come
// only from capture producers, never from an upload request.
function captureFile(stateDir, session) {
  if (!session || typeof session.name !== 'string' || !session.name || typeof session.thread_id !== 'string' || !session.thread_id || typeof session.session_instance !== 'string' || !session.session_instance) throw new Error('invalid capture session');
  const key = crypto.createHash('sha256').update(JSON.stringify([session.thread_id, session.name, session.session_instance])).digest('hex');
  return path.join(stateDir, 'capture-registry', `${key}.json`);
}
function readCaptures(stateDir, session) {
  try {
    const data = JSON.parse(fs.readFileSync(captureFile(stateDir, session), 'utf8'));
    if (data.thread_id !== session.thread_id || data.session !== session.name || data.session_instance !== (session.session_instance) || !Array.isArray(data.captures)) return [];
    return data.captures.filter(c => c && typeof c.path === 'string' && typeof c.dev === 'string' && typeof c.ino === 'string');
  } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}
function registerCapture(stateDir, session, filename) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename)) throw new Error('invalid capture');
  const stat = fs.lstatSync(filename, { bigint: true });
  if (!path.isAbsolute(filename) || !stat.isFile() || stat.nlink !== 1n || stat.dev <= 0n || stat.ino <= 0n) throw new Error('invalid capture');
  filename = fs.realpathSync(filename);
  const file = captureFile(stateDir, session);
  const captures = readCaptures(stateDir, session).filter(c => c.path !== filename && fs.existsSync(c.path));
  captures.push({ path: filename, dev: String(stat.dev), ino: String(stat.ino) });
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify({ thread_id: session.thread_id, session: session.name, session_instance: session.session_instance, captures }), { mode: 0o600 });
    fs.renameSync(tmp, file);
  // eslint-disable-next-line no-unsafe-finally -- Cleanup failure intentionally overrides a pending failure.
  } finally { try { fs.unlinkSync(tmp); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
}
// Match only the already-opened descriptor and its canonical path. The caller must
// use that same descriptor for copying and must obtain records from trusted sessions.
function matchesCapture(captures, realPath, stat) {
  if (!Array.isArray(captures) || typeof realPath !== 'string' || !stat || !stat.isFile() || stat.nlink !== 1n || stat.dev <= 0n || stat.ino <= 0n) return false;
  return captures.some(c => c && c.path === realPath && c.dev === String(stat.dev) && c.ino === String(stat.ino));
}
module.exports = { registerCapture, readCaptures, matchesCapture };
