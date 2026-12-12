'use strict';

const fs = require('node:fs/promises');
const constants = require('node:fs').constants;
const crypto = require('node:crypto');
const path = require('node:path');

const MAX_SOURCE = 16 * 1024 * 1024;
const MAX_ROW = 4 * 1024 * 1024;
const MAX_TEXT = 1024 * 1024;
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const pending = reason => ({ state: 'pending', reason });
const unresolved = reason => ({ state: 'unresolved', reason });

function within(child, root) {
  const relative = path.relative(root, child);
  return relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

// A notify supplies provider IDs and the initial input. The account root and checkout come
// from the launch. First binding additionally requires the startup marker in the raw turn.
function originalTurnObservation(session, event, accountDir, baseline) {
  const sessionId = event['thread-id'] ?? event.thread_id;
  const turnId = event['turn-id'] ?? event.turn_id;
  if (!validId(sessionId) || !validId(turnId)
      || (event.thread_id != null && event.thread_id !== sessionId)
      || (event.turn_id != null && event.turn_id !== turnId)
      || (event.source_evidence?.provider_ids?.turn_id != null && event.source_evidence.provider_ids.turn_id !== turnId)
      || (session.codex_thread_id && session.codex_thread_id !== sessionId)) return null;
  const marker = session.codex_thread_id ? null : session.startup_role_marker || `[wc:role] Role: ${session.role}`;
  const first = (event['input-messages'] ?? event.input_messages)?.[0];
  if (marker && (typeof first !== 'string' || !first.startsWith(marker))) return null;

  const claimed = event.transcript_path ?? event.transcriptPath;
  const file = session.source_transcript || claimed || null;
  if ((claimed != null && file !== claimed) || (file && (typeof file !== 'string' || !path.isAbsolute(file)
      || !within(file, path.join(accountDir, 'sessions')) || !path.basename(file).endsWith(`-${sessionId}.jsonl`)))) return null;
  const snapshot = event.source_evidence?.transcript;
  const sourceIdentity = file && snapshot?.path === file && Number.isSafeInteger(snapshot.dev) && Number.isSafeInteger(snapshot.ino)
    ? { dev: snapshot.dev, ino: snapshot.ino }
    : file && session.transcript_source?.path === file && Number.isSafeInteger(session.transcript_source.ino)
      ? { ino: session.transcript_source.ino } : null;
  const observedOffset = file && snapshot?.path === file && Number.isSafeInteger(snapshot.complete_offset) && snapshot.complete_offset > 0
    ? snapshot.complete_offset : null;
  const cwd = session.primary_worktree || session.worktree;
  if (!path.isAbsolute(cwd || '')) return null;
  return { accountDir, file, sessionId, turnId, cwd, baseline, marker, sourceIdentity, observedOffset };
}

async function discoverRollout(root, sessionId) {
  const queue = [root];
  const files = [];
  let visited = 0;
  for (const directory of queue) {
    const entries = await fs.opendir(directory);
    for await (const entry of entries) {
      if (++visited > 8192) return pending('Original source discovery is incomplete.');
      const candidate = path.join(directory, entry.name);
      if (entry.isDirectory() && /^\d{2,4}$/.test(entry.name)) queue.push(candidate);
      if (entry.isFile() && entry.name.endsWith(`-${sessionId}.jsonl`)) files.push(candidate);
      if (files.length > 1) return unresolved('Source identity conflicts.');
    }
  }
  return files.length ? { file: files[0] } : pending('Original source is unavailable.');
}

function hasMarker(row, marker) {
  const p = row?.payload;
  if (row?.type === 'event_msg' && p?.type === 'user_message') return typeof p.message === 'string' && p.message.startsWith(marker);
  if (row?.type !== 'response_item' || p?.type !== 'message' || p.role !== 'user') return false;
  if (typeof p.content === 'string') return p.content.startsWith(marker);
  return Array.isArray(p.content) && p.content.some(part => typeof part?.text === 'string' && part.text.startsWith(marker));
}

// A complete start and terminal row bound to the same provider turn ID are required.
// Rechecks compare the original raw byte range and inode after reopening the source.
async function readOriginalTurn({ accountDir, file, sessionId, turnId, cwd, baseline = 0, sourceIdentity = null,
  marker = null, observedAt = null, observedOffset = null, paneStartedAt = null, identified = false, proof = null, evidence = false }) {
  if (!validId(sessionId) || !validId(turnId) || !path.isAbsolute(accountDir || '')
      || (file != null && !path.isAbsolute(file)) || !path.isAbsolute(cwd || '')
      || !Number.isSafeInteger(baseline) || baseline < 0) return unresolved('Invalid source identity.');
  const unavailableIdentity = () => evidence && (identified || !marker)
    ? pending('Original source identity is unavailable.') : unresolved('Source identity does not match.');
  let handle;
  try {
    const root = await fs.realpath(path.join(accountDir, 'sessions'));
    if (!file) {
      const match = await discoverRollout(root, sessionId);
      if (!match.file) return match;
      file = match.file;
    }
    const source = await fs.realpath(file);
    if (!within(source, root) || !path.basename(source).endsWith(`-${sessionId}.jsonl`)) return unavailableIdentity();
    handle = await fs.open(source, constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0));
    const stat = await handle.stat();
    const current = await fs.stat(file);
    if (!stat.isFile()) return unavailableIdentity();
    if (stat.dev !== current.dev || stat.ino !== current.ino) return pending('Original source is unavailable.');
    if (sourceIdentity && ((sourceIdentity.dev != null && sourceIdentity.dev !== stat.dev) || sourceIdentity.ino !== stat.ino)) {
      return evidence ? pending('Original source identity is unavailable.') : unresolved('Source identity does not match.');
    }
    const limit = proof?.end ?? Math.min(stat.size, MAX_SOURCE);
    if (!limit || limit > stat.size || baseline >= limit) return pending('Original source is incomplete.');
    const data = Buffer.alloc(limit);
    const { bytesRead } = await handle.read(data, 0, data.length, 0);
    const after = await handle.stat();
    const reopened = await fs.stat(file);
    if (bytesRead !== data.length || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs
        || reopened.dev !== stat.dev || reopened.ino !== stat.ino) return pending('Original source is incomplete.');
    if (baseline && data[baseline - 1] !== 10) return unresolved('Turn boundary is invalid.');
    const complete = data.lastIndexOf(10) + 1;

    let offset = 0, active = null, firstStarted = null, start = null, end = null, answer = null, marked = !marker, observedSource = null;
    const withSource = result => evidence && observedSource ? { ...result, source: observedSource } : result;
    while (offset < complete) {
      const newline = data.indexOf(10, offset);
      if (newline < 0 || newline - offset > MAX_ROW) return withSource(pending('Original source records are unreadable.'));
      let row;
      try { row = JSON.parse(data.subarray(offset, newline).toString('utf8')); }
      catch { return withSource(pending('Original source records are unreadable.')); }
      const p = row?.payload;
      const time = Date.parse(row?.timestamp);
      if (offset === 0) {
        if (row?.type !== 'session_meta' || (p?.id || p?.session_id) !== sessionId
            || (p?.id && p?.session_id && p.id !== p.session_id) || p?.cwd !== cwd) return unavailableIdentity();
        observedSource = { file: source, sourceIdentity: { dev: stat.dev, ino: stat.ino }, identified: true };
      } else if (row?.type === 'session_meta') return unresolved('Source identity conflicts.');
      if (row?.type === 'event_msg' && p?.type === 'task_started') {
        if (!validId(p.turn_id) || active) return unresolved('Turn boundaries conflict.');
        active = p.turn_id;
        if (offset >= baseline) firstStarted ??= active;
        if (p.turn_id === turnId) {
          if (offset < baseline || start !== null || (marker && firstStarted !== turnId)
              || (observedOffset !== null && offset >= observedOffset && !Number.isFinite(time))
              || (Number.isFinite(time) && paneStartedAt != null && time < paneStartedAt)) {
            return unresolved('Turn boundaries conflict.');
          }
          start = offset;
        }
      }
      if (active === turnId && !marked && hasMarker(row, marker)) marked = true;
      if (active === turnId && row?.type === 'response_item' && p?.type === 'message'
          && p.role === 'assistant' && p.phase === 'final_answer' && Array.isArray(p.content)) {
        const text = p.content.filter(part => part?.type === 'output_text' && typeof part.text === 'string').map(part => part.text).join('');
        if (text.trim() && Buffer.byteLength(text) <= MAX_TEXT) answer = text;
      }
      if (row?.type === 'event_msg' && ['task_complete', 'turn_aborted'].includes(p?.type)) {
        if (!validId(p.turn_id) || active !== p.turn_id) return unresolved('Turn boundaries conflict.');
        if (p.turn_id === turnId) {
          if (end !== null || p.type !== 'task_complete' || p.error || !marked) return unresolved('Original turn did not complete with matching evidence.');
          if (Number.isFinite(time) && observedAt != null && time > observedAt) return unresolved('Completion follows the original observation.');
          end = newline + 1;
          if (typeof p.last_agent_message === 'string' && Buffer.byteLength(p.last_agent_message) <= MAX_TEXT && p.last_agent_message.trim()) answer = p.last_agent_message;
        }
        active = null;
      }
      offset = newline + 1;
    }
    if (start === null || end === null) return withSource(pending('Original turn records are incomplete.'));
    const matched = { start, end, digest: crypto.createHash('sha256').update(data.subarray(0, end)).digest('hex') };
    if (proof && (proof.start !== start || proof.end !== end || proof.digest !== matched.digest)) return unresolved('Original source boundary changed.');
    const result = answer ? { state: 'found', text: answer } : pending('Original report is not available.');
    return evidence ? { ...withSource(result), proof: matched } : result;
  } catch (error) {
    if (['ENOENT', 'EACCES', 'EPERM', 'EIO', 'ESTALE', 'EBUSY'].includes(error.code)) return pending('Original source is unavailable.');
    return unresolved('Original source could not be verified.');
  } finally { await handle?.close(); }
}

module.exports = { originalTurnObservation, readOriginalTurn };
