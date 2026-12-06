'use strict';

// Private hub storage for relocated session briefs outside threads/.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

function briefsDir(stateDir) {
  return path.join(path.resolve(stateDir), 'session-briefs');
}

function validThreadId(id) {
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(id)) {
    throw new Error('invalid thread id');
  }
  return id;
}

function threadBriefsDir(stateDir, threadId) {
  return path.join(briefsDir(stateDir), validThreadId(threadId));
}

function refForSession(sessionName) {
  const name = String(sessionName || '');
  if (/^[a-zA-Z0-9._-]+$/.test(name) && name !== '.' && name !== '..' && name.length <= 120) {
    return `${name}.txt`;
  }
  const seed = name || crypto.randomUUID();
  return `${crypto.createHash('sha256').update(seed).digest('hex').slice(0, 24)}.txt`;
}

function briefPath(stateDir, threadId, ref) {
  if (typeof ref !== 'string' || !/^[a-zA-Z0-9._-]+\.txt$/.test(ref) || ref.includes('..')) {
    return null;
  }
  const dir = threadBriefsDir(stateDir, threadId);
  const full = path.resolve(dir, ref);
  if (!full.startsWith(dir + path.sep)) return null;
  return full;
}

function briefFallbackTitle(brief) {
  return (brief || '').split(/\r?\n/).map((line) => line.trim())
    .find((line) => line && !line.startsWith('[wc:') && !line.startsWith('Read ') && !line.startsWith('Nothing below overrides'))?.slice(0, 80) || '';
}

function isWaitingRetryable(session) {
  return Boolean(session && session.live === true && session.status === 'waiting');
}

function isRecoverable(session) {
  return Boolean(session && (session.live === true || session.unanswered_start || session.recovery));
}

function needsCompaction(session) {
  if (!session || typeof session !== 'object') return false;
  if (!isWaitingRetryable(session) && Object.hasOwn(session, 'pending_start')) return true;
  if (!isRecoverable(session) && (Object.hasOwn(session, 'pending_initial') || Object.hasOwn(session, 'brief'))) return true;
  return false;
}

async function atomicWriteText(file, text, mode = 0o600) {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = path.join(
    path.dirname(file),
    `.${path.basename(file)}.${crypto.randomUUID()}.tmp`,
  );
  try {
    await fs.writeFile(temporary, text, { mode });
    await fs.chmod(temporary, mode);
    await fs.rename(temporary, file);
  } catch (error) {
    await fs.unlink(temporary).catch(() => {});
    throw error;
  }
}

async function ensureSaved(stateDir, threadId, sessionName, brief, { writeAtomic = atomicWriteText } = {}) {
  const ref = refForSession(sessionName);
  const file = briefPath(stateDir, threadId, ref);
  if (!file) throw new Error('invalid brief reference');
  try {
    const existing = await fs.readFile(file, 'utf8');
    if (existing === brief) return ref;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  await writeAtomic(file, brief, 0o600);
  return ref;
}

async function relocateSession(stateDir, threadId, session, options = {}) {
  if (!session || typeof session !== 'object') return { changed: false, failed: false };
  let changed = false;
  let failed = false;
  if (!isWaitingRetryable(session) && Object.hasOwn(session, 'pending_start')) {
    delete session.pending_start;
    changed = true;
  }
  if (!isRecoverable(session)) {
    if (Object.hasOwn(session, 'pending_initial')) {
      delete session.pending_initial;
      changed = true;
    }
    if (Object.hasOwn(session, 'brief')) {
      if (typeof session.brief === 'string' && session.brief.length > 0) {
        try {
          const ref = await ensureSaved(stateDir, threadId, session.name, session.brief, options);
          session.brief_ref = ref;
          if (!session.title && !session.brief_title) {
            const derived = briefFallbackTitle(session.brief);
            if (derived) session.brief_title = derived;
          }
          delete session.brief;
          changed = true;
        } catch {
          failed = true;
        }
      } else {
        delete session.brief;
        changed = true;
      }
    }
  }
  return { changed, failed };
}

async function compactThreadSessions(stateDir, thread, options = {}) {
  if (!thread || !Array.isArray(thread.sessions) || !thread.id) {
    return { changed: false, failed: false };
  }
  let changed = false;
  let failed = false;
  for (const session of thread.sessions) {
    const res = await relocateSession(stateDir, thread.id, session, options);
    if (res.changed) changed = true;
    if (res.failed) failed = true;
  }
  return { changed, failed };
}

async function readBrief(stateDir, threadId, ref) {
  const file = briefPath(stateDir, threadId, ref);
  if (!file) return null;
  try {
    const text = await fs.readFile(file, 'utf8');
    return text || null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function removeThread(stateDir, threadId) {
  const dir = threadBriefsDir(stateDir, threadId);
  await fs.rm(dir, { recursive: true, force: true });
}

module.exports = {
  briefFallbackTitle,
  briefsDir,
  compactThreadSessions,
  isRecoverable,
  isWaitingRetryable,
  needsCompaction,
  readBrief,
  refForSession,
  removeThread,
};
