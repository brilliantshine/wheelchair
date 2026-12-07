'use strict';

// Private hub storage for relocated session briefs outside threads/.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const BRIEF_REF_RE = /^[a-f0-9]{64}\.txt$/;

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

function isValidBriefRef(ref) {
  return typeof ref === 'string' && BRIEF_REF_RE.test(ref);
}

function refForBrief(brief) {
  if (typeof brief !== 'string' || !brief.length) {
    throw new Error('brief must be a non-empty string');
  }
  return `${crypto.createHash('sha256').update(brief, 'utf8').digest('hex')}.txt`;
}

function briefPath(stateDir, threadId, ref) {
  if (!isValidBriefRef(ref)) return null;
  const dir = threadBriefsDir(stateDir, threadId);
  const full = path.resolve(dir, ref);
  if (!full.startsWith(dir + path.sep)) return null;
  return full;
}

function briefFallbackTitle(brief) {
  return (brief || '').split(/\r?\n/).map((line) => line.trim())
    .find((line) => line && !line.startsWith('[wc:') && !line.startsWith('Read ') && !line.startsWith('Nothing below overrides'))?.slice(0, 80) || '';
}

function isPendingRestartReplacement(session, thread) {
  if (!session || !thread || thread.archived) return false;
  const op = thread._live_restart;
  if (!op || op.state !== 'pending' || op.phase === 'retiring' || !op.attempt_id) return false;
  const sessionAttempt = session.restart_attempt || session.attempt_id;
  if (sessionAttempt !== op.attempt_id) return false;
  if (op.replacement_name && session.name !== op.replacement_name) return false;
  if (session.retired === true) return false;
  return session.status === 'pending' || (session.live === true && session.status === 'waiting');
}

function isRecoverable(session, thread) {
  return Boolean(
    session && (
      session.live === true
      || session.unanswered_start
      || session.recovery
      || session.recovery_start
      || isPendingRestartReplacement(session, thread)
    ),
  );
}

function shouldDropPendingStart(session, thread) {
  if (!session || typeof session !== 'object' || !Object.hasOwn(session, 'pending_start')) return false;
  return !isRecoverable(session, thread);
}

function needsCompaction(session, thread) {
  if (!session || typeof session !== 'object') return false;
  if (isRecoverable(session, thread)) return false;
  return (
    Object.hasOwn(session, 'pending_start')
    || Object.hasOwn(session, 'pending_initial')
    || Object.hasOwn(session, 'brief')
  );
}

async function syncPath(targetPath) {
  const handle = await fs.open(targetPath, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

function isAncestorOrSame(ancestor, target) {
  if (target === ancestor) return true;
  const prefix = ancestor.endsWith(path.sep) ? ancestor : `${ancestor}${path.sep}`;
  return target.startsWith(prefix);
}

async function ensureDirDurable(targetDir, mode = 0o700, anchorDir = null) {
  const resolvedTarget = path.resolve(targetDir);
  const resolvedAnchor = anchorDir ? path.resolve(anchorDir) : null;
  const missing = [];
  let current = resolvedTarget;
  while (true) {
    try {
      await fs.access(current);
      break;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      missing.push(current);
      const parent = path.dirname(current);
      if (parent === current) break;
      current = parent;
    }
  }
  for (let i = missing.length - 1; i >= 0; i -= 1) {
    const dir = missing[i];
    await fs.mkdir(dir, { recursive: true, mode });
    await fs.chmod(dir, mode);
  }
  const topMissingParent = missing.length ? path.dirname(missing[missing.length - 1]) : resolvedTarget;
  let startDir = topMissingParent;
  if (resolvedAnchor && isAncestorOrSame(resolvedAnchor, resolvedTarget)) {
    startDir = isAncestorOrSame(resolvedAnchor, topMissingParent) ? resolvedAnchor : topMissingParent;
  }
  const chain = [];
  let cursor = resolvedTarget;
  while (true) {
    chain.push(cursor);
    if (cursor === startDir) break;
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  chain.reverse();
  for (const dir of chain) {
    await syncPath(dir);
  }
}

async function durableWriteText(file, text, mode = 0o600, { anchorDir } = {}) {
  const dir = path.dirname(file);
  await ensureDirDurable(dir, 0o700, anchorDir);
  const temporary = path.join(dir, `.${path.basename(file)}.${crypto.randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, text, { mode });
    await fs.chmod(temporary, mode);
    await syncPath(temporary);
    await fs.rename(temporary, file);
    await syncPath(dir);
  } catch (error) {
    await fs.unlink(temporary).catch(() => {});
    throw error;
  }
}

async function ensureSaved(stateDir, threadId, brief, { writeAtomic = durableWriteText } = {}) {
  const ref = refForBrief(brief);
  const file = briefPath(stateDir, threadId, ref);
  if (!file) throw new Error('invalid brief reference');
  const dir = path.dirname(file);
  const root = path.resolve(stateDir);
  try {
    const existing = await fs.readFile(file, 'utf8');
    if (existing === brief) {
      await syncPath(file);
      await ensureDirDurable(dir, 0o700, root);
      return ref;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (writeAtomic === durableWriteText) {
    await durableWriteText(file, brief, 0o600, { anchorDir: root });
  } else {
    await writeAtomic(file, brief, 0o600);
  }
  return ref;
}

async function relocateSession(stateDir, threadId, session, options = {}) {
  if (!session || typeof session !== 'object') return { changed: false, failed: false };
  const thread = options.thread;
  let changed = false;
  let failed = false;
  if (shouldDropPendingStart(session, thread)) {
    delete session.pending_start;
    changed = true;
  }
  if (!isRecoverable(session, thread)) {
    if (Object.hasOwn(session, 'pending_initial')) {
      delete session.pending_initial;
      changed = true;
    }
    if (Object.hasOwn(session, 'brief')) {
      if (typeof session.brief === 'string' && session.brief.length > 0) {
        try {
          const ref = await ensureSaved(stateDir, threadId, session.brief, options);
          session.brief_ref = ref;
          if (!session.title) {
            const derived = briefFallbackTitle(session.brief);
            if (derived) session.brief_title = derived;
            else delete session.brief_title;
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
  const sessionOptions = { ...options, thread };
  for (const session of thread.sessions) {
    const res = await relocateSession(stateDir, thread.id, session, sessionOptions);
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
  briefPath,
  briefsDir,
  compactThreadSessions,
  durableWriteText,
  ensureDirDurable,
  isPendingRestartReplacement,
  isRecoverable,
  isValidBriefRef,
  needsCompaction,
  readBrief,
  refForBrief,
  removeThread,
  shouldDropPendingStart,
  syncPath,
};
