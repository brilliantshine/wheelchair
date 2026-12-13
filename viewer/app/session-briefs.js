'use strict';

// Private hub storage for relocated session briefs and offloaded hidden sent bodies outside threads/,
// and the ended-session history sidecar under threads/.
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

// Spec S4: hidden context bodies over this size leave the thread file for the brief store.
const SENT_BODY_LIMIT = 16 * 1024;
// Ended sessions keep their full step and turn arrays inline for this long, so late hooks land on them.
const SESSION_TRIM_DELAY_MS = 10 * 60 * 1000;
const KEPT_PUBLIC_STEPS = 5;
const CONTEXT_MARKER = /^(?:\[wc:init\]\n)?\[wc:context [^\]\n]+\]/;
const STAND_IN_FACTS = ['thread', 'title', 'assistant', 'project_lead', 'by'];

function offloadableSent(entry) {
  return Boolean(entry && typeof entry === 'object' && !entry.text_ref
    && (entry.source === 'initialize' || entry.source === 'context')
    && typeof entry.text === 'string'
    && (entry.text.startsWith('[wc:init]\n') || entry.text.startsWith('[wc:context '))
    && Buffer.byteLength(entry.text, 'utf8') > SENT_BODY_LIMIT
    && CONTEXT_MARKER.test(entry.text));
}

// The marker line, then only the facts the chat labels read. Parsed the way the renderer parses
// it (everything after the marker), so the label is the same; marker alone when that fails.
function contextStandIn(text) {
  const marker = CONTEXT_MARKER.exec(text)[0];
  // The renderer drops a style trailer before it parses (`stripStyleTrailer`, connectors/hub-common.js).
  let rest = text.slice(marker.length).replace(/\n\n\[wc:style\]\n[\s\S]*$/, '');
  const threadState = rest.startsWith(' Thread state:\n') ? ' Thread state:' : '';
  if (threadState) rest = rest.slice(threadState.length);
  try {
    const state = JSON.parse(rest.trim());
    if (!state || typeof state !== 'object' || Array.isArray(state)) return marker;
    const facts = Object.fromEntries(Object.entries(state).filter(([key]) => STAND_IN_FACTS.includes(key)));
    if (typeof state.predecessor?.name === 'string') facts.predecessor = { name: state.predecessor.name };
    return `${marker}${threadState}\n${JSON.stringify(facts)}`;
  } catch {
    return marker;
  }
}

function sessionsHistoryPath(stateDir, threadId) {
  return path.join(path.resolve(stateDir), 'threads', `${validThreadId(threadId)}.sessions.jsonl`);
}

async function appendSessionHistory(stateDir, threadId, lines) {
  const file = sessionsHistoryPath(stateDir, threadId);
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const handle = await fs.open(file, 'a', 0o600);
  try {
    await handle.writeFile(`${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

function trimmableSession(session, thread, now) {
  if (!session || typeof session !== 'object' || session.live !== false || session.history_archived || session._message_start || session._message_start_acks?.length) return false;
  const ended = Date.parse(session.ended_at);
  return Number.isFinite(ended) && now - ended > SESSION_TRIM_DELAY_MS && !isRecoverable(session, thread);
}

// Spec S4 rules 1-3. Mutates `thread`; every side file is durable before this returns, so the
// caller may write the thread file next. A failed side write leaves that entry or session as it was.
async function compactRecord(stateDir, thread, { now = Date.now() } = {}) {
  if (!thread || !thread.id) return { changed: false, failed: false };
  let changed = false;
  let failed = false;
  for (const entry of Array.isArray(thread.sent) ? thread.sent : []) {
    if (offloadableSent(entry)) {
      try {
        const ref = await ensureSaved(stateDir, thread.id, entry.text);
        entry.text_bytes = Buffer.byteLength(entry.text, 'utf8');
        entry.text_ref = ref;
        entry.text = contextStandIn(entry.text);
        delete entry.visible_text;
        changed = true;
      } catch {
        failed = true;
      }
    }
    if (entry && typeof entry === 'object' && Object.hasOwn(entry, 'visible_text') && entry.visible_text === entry.text) {
      delete entry.visible_text;
      changed = true;
    }
  }
  const trimmable = (Array.isArray(thread.sessions) ? thread.sessions : []).filter((session) => trimmableSession(session, thread, now));
  if (trimmable.length) {
    const archivedAt = new Date(now).toISOString();
    try {
      await appendSessionHistory(stateDir, thread.id, trimmable.map((session) => ({
        name: session.name, archived_at: archivedAt, steps: session.steps || [], turns: session.turns || [],
      })));
      const { publicSteps } = require('./follow-through-publication.js');
      for (const session of trimmable) {
        if (Array.isArray(session.steps)) {
          const kept = new Set(publicSteps(session.steps).slice(-KEPT_PUBLIC_STEPS));
          session.steps = session.steps.filter((step) => kept.has(step));
        }
        delete session.turns;
        session.history_archived = true;
      }
      changed = true;
    } catch {
      failed = true;
    }
  }
  return { changed, failed };
}

async function readSessionHistory(stateDir, threadId) {
  let raw;
  try {
    raw = await fs.readFile(sessionsHistoryPath(stateDir, threadId), 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const byName = new Map();
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const record = JSON.parse(line);
      if (!record || typeof record !== 'object') continue;
      byName.delete(record.name);
      byName.set(record.name, record);
    } catch {
      // Skip a line broken by a crash mid-append.
    }
  }
  return [...byName.values()];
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
  compactRecord,
  compactThreadSessions,
  contextStandIn,
  durableWriteText,
  ensureDirDurable,
  ensureSaved,
  isPendingRestartReplacement,
  isRecoverable,
  isValidBriefRef,
  needsCompaction,
  readBrief,
  readSessionHistory,
  refForBrief,
  removeThread,
  sessionsHistoryPath,
  shouldDropPendingStart,
  syncPath,
};
