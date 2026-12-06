'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');

const DEFAULT_SCAN_BUDGET_BYTES = 256 * 1024;
const DEFAULT_MAX_RECORD_BYTES = 4 * 1024 * 1024;

function normalizeManagedText(text) {
  return String(text || '').replace(/\r\n?/g, '\n').trim();
}

function digestManagedText(key, text) {
  return crypto.createHmac('sha256', String(key || '')).update(normalizeManagedText(text), 'utf8').digest('hex');
}

function isCodexWorking(pane) {
  if (typeof pane !== 'string') return false;
  const tail = pane.split('\n').filter(line => line.trim()).slice(-8).join('\n');
  return /\besc to (?:interrupt|cancel)\b/i.test(tail) || /^\s*[•●⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]\s*(?:Working|Thinking|Running)\b/im.test(tail);
}

function codexComposer(pane) {
  if (typeof pane !== 'string') return { found: false, isEmpty: false, hasPendingText: false };
  const lines = pane.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const match = /^\s*›(?:\s+(.*))?$/.exec(lines[i]);
    if (!match) continue;
    const draft = (match[1] || '').trim();
    const isEmpty = draft === '' || draft === 'Ask Codex to do anything';
    return { found: true, isEmpty, hasPendingText: !isEmpty };
  }
  return { found: false, isEmpty: false, hasPendingText: false };
}

function hasCodexOverlay(pane) {
  if (typeof pane !== 'string') return false;
  return /Do you trust the contents|Choose your color scheme|Terms of Service|Requesting permission|Press enter to confirm|Select a model|\[y\/N\]|\(y\/n\)/i.test(pane);
}

function isCodexIdleReady(pane) {
  return typeof pane === 'string' && pane.includes('Ask Codex to do anything') && !isCodexWorking(pane) && !hasCodexOverlay(pane) && codexComposer(pane).isEmpty;
}

function lastCompleteRowOffset(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) return null;
    if (stat.size === 0) return { dev: stat.dev, ino: stat.ino, boundary_offset: 0 };
    const chunkSize = 64 * 1024;
    const buf = Buffer.alloc(Math.min(chunkSize, stat.size));
    let pos = stat.size;
    while (pos > 0) {
      const start = Math.max(0, pos - buf.length);
      const len = pos - start;
      let read = 0;
      while (read < len) {
        const n = fs.readSync(fd, buf, read, len - read, start + read);
        if (!n) break;
        read += n;
      }
      const idx = buf.subarray(0, read).lastIndexOf(0x0a);
      if (idx >= 0) return { dev: stat.dev, ino: stat.ino, boundary_offset: start + idx + 1 };
      pos = start;
    }
    return { dev: stat.dev, ino: stat.ino, boundary_offset: 0 };
  } catch {
    return null;
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
  }
}

function userMessageText(item) {
  if (!item || item.type !== 'UserMessage') return null;
  if (typeof item.content === 'string') return item.content;
  if (!Array.isArray(item.content)) return null;
  return item.content
    .filter(part => part && (typeof part === 'string' || ['text', 'input_text'].includes(part.type)))
    .map(part => (typeof part === 'string' ? part : part.text || ''))
    .join('');
}

function readExact(fd, length, offset) {
  const buf = Buffer.alloc(length);
  let read = 0;
  while (read < length) {
    const n = fs.readSync(fd, buf, read, length - read, offset + read);
    if (!n) throw new Error('short read');
    read += n;
  }
  return buf;
}

function processCodexRow(scan, row, textDigest, key, usageFrom) {
  if (!row || typeof row !== 'object' || row.type !== 'event_msg' || !row.payload || typeof row.payload !== 'object') return;
  const p = row.payload;
  const turnId = typeof p.turn_id === 'string' && p.turn_id ? p.turn_id : null;
  if (p.type === 'task_started' && turnId) {
    if (scan.first_candidate_turn_id && turnId !== scan.first_candidate_turn_id) {
      scan.superseded = true; scan.status = 'superseded'; scan.reason = 'superseded_turn';
    } else if (scan.matched_turn_id && turnId !== scan.matched_turn_id) {
      scan.superseded = true; scan.status = 'superseded'; scan.reason = 'superseded_turn';
    }
    if (!scan.first_candidate_turn_id) scan.first_candidate_turn_id = turnId;
    scan.active_turn_id = turnId;
    scan.last_started_turn_id = turnId;
    if (!scan.matched_turn_id && !scan.superseded) {
      scan.candidate_turn_id = turnId;
      scan.matched_start = true;
    }
    return;
  }
  if (p.type === 'item_completed' && turnId && p.item?.type === 'UserMessage') {
    const text = userMessageText(p.item);
    if (text === null) return;
    if (digestManagedText(key, text) === textDigest) {
      if (scan.matched_turn_id && scan.matched_turn_id !== turnId) {
        scan.status = 'declined'; scan.reason = 'ambiguous_match'; return;
      }
      if (scan.candidate_turn_id === turnId || scan.matched_turn_id === turnId) {
        scan.matched_turn_id = turnId;
        scan.matched_user = true;
      }
    } else if (scan.candidate_turn_id === turnId && !scan.matched_turn_id) {
      scan.candidate_turn_id = null;
      scan.matched_start = false;
    }
    return;
  }
  if (p.type === 'token_count' && typeof usageFrom === 'function') {
    if (scan.matched_turn_id && scan.active_turn_id === scan.matched_turn_id && !scan.matched_end && !scan.matched_aborted && !scan.superseded) {
      const reading = usageFrom(row);
      if (reading) scan.matched_reading = reading;
    }
    return;
  }
  if (p.type === 'task_complete' && turnId) {
    if (scan.active_turn_id === turnId) scan.active_turn_id = null;
    scan.last_ended_turn_id = turnId;
    if (turnId === scan.matched_turn_id && scan.matched_start && scan.matched_user && !scan.matched_aborted && !scan.superseded) {
      scan.matched_end = true;
      scan.matched_end_offset = scan.next_scan_offset ?? scan.scan_offset;
    }
    return;
  }
  if (p.type === 'turn_aborted' && turnId) {
    if (scan.active_turn_id === turnId) scan.active_turn_id = null;
    scan.last_ended_turn_id = turnId;
    if (turnId === scan.matched_turn_id) {
      scan.matched_aborted = true;
      scan.status = 'declined';
      scan.reason = 'turn_aborted';
    }
  }
}

function advanceManagedScan(scan, textDigest, key, options = {}) {
  const budgetBytes = Number.isInteger(options.budgetBytes) && options.budgetBytes > 0 ? options.budgetBytes : DEFAULT_SCAN_BUDGET_BYTES;
  const maxRecordBytes = Number.isInteger(options.maxRecordBytes) && options.maxRecordBytes > 0 ? options.maxRecordBytes : DEFAULT_MAX_RECORD_BYTES;
  if (!scan || scan.status === 'declined' || scan.superseded || scan.matched_aborted) return { caughtUp: false };
  let fd;
  try {
    fd = fs.openSync(scan.file, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.dev !== scan.dev || stat.ino !== scan.ino || stat.size < scan.scan_offset + (scan.scanned_in_line || 0)) {
      scan.status = 'declined'; scan.reason = 'file_changed';
      return { caughtUp: false };
    }
    let remaining = budgetBytes;
    while (remaining > 0) {
      const cursor = scan.scan_offset + (scan.scanned_in_line || 0);
      if (cursor >= stat.size) break;
      const toRead = Math.min(remaining, stat.size - cursor);
      const chunk = readExact(fd, toRead, cursor);
      const nl = chunk.indexOf(0x0a);
      if (nl < 0) {
        scan.scanned_in_line = (scan.scanned_in_line || 0) + chunk.length;
        remaining -= chunk.length;
        if (scan.scanned_in_line > maxRecordBytes) {
          scan.status = 'declined'; scan.reason = 'record_too_large';
          return { caughtUp: false };
        }
        continue;
      }
      const lineLen = (scan.scanned_in_line || 0) + nl + 1;
      if (lineLen > maxRecordBytes) {
        scan.status = 'declined'; scan.reason = 'record_too_large';
        return { caughtUp: false };
      }
      const lineBuf = readExact(fd, lineLen - 1, scan.scan_offset);
      remaining -= (nl + 1);
      let row;
      try { row = JSON.parse(lineBuf.toString('utf8').replace(/\r$/, '')); } catch {
        scan.status = 'declined'; scan.reason = 'malformed_record';
        return { caughtUp: false };
      }
      scan.next_scan_offset = scan.scan_offset + lineLen;
      processCodexRow(scan, row, textDigest, key, options.usageFrom);
      delete scan.next_scan_offset;
      scan.scan_offset += lineLen;
      scan.scanned_in_line = 0;
      if (scan.status === 'declined' || scan.superseded || scan.matched_aborted) return { caughtUp: false };
    }
    return { caughtUp: scan.scan_offset === stat.size && (scan.scanned_in_line || 0) === 0, transientError: false };
  } catch {
    return { caughtUp: false, transientError: true, reason: 'read_unavailable' };
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
  }
}

function createManagedTurnHelpers({ usageFrom }) {
  return {
    managedTurnBaseline(session, pane, text, key) {
      if (!session?.codex_thread_id || !session?.source_transcript) return null;
      if (!isCodexIdleReady(pane)) return null;
      const file = lastCompleteRowOffset(session.source_transcript);
      if (!file) return null;
      return {
        file: session.source_transcript,
        dev: file.dev,
        ino: file.ino,
        boundary_offset: file.boundary_offset,
        text_digest: digestManagedText(key, text),
      };
    },
    managedTurnClassifyKey(session, pane, keys) {
      if (keys !== 'Enter' && keys !== 'C-m') return 'other';
      if (typeof pane !== 'string' || !pane.trim() || hasCodexOverlay(pane)) return 'unknown';
      const composer = codexComposer(pane);
      if (!composer.found) return 'unknown';
      return composer.isEmpty ? 'noop' : 'submit';
    },
    managedTurnScan(session, pane, state, key, options = {}) {
      if (!state?.scan) return { outcome: 'superseded', reason: 'missing_scan' };
      if (!session?.codex_thread_id || !session?.source_transcript || session.source_transcript !== state.scan.file) {
        state.scan.status = 'declined'; state.scan.reason = 'file_changed';
        return { outcome: 'superseded', reason: 'file_changed' };
      }
      const { caughtUp, transientError, reason } = advanceManagedScan(state.scan, state.text_digest, key, { ...options, usageFrom });
      if (state.scan.status === 'declined' || state.scan.superseded || state.scan.matched_aborted) {
        return { outcome: 'superseded', reason: state.scan.reason || 'superseded' };
      }
      if (transientError) return { outcome: 'pending', reason: reason || 'read_unavailable' };
      if (!caughtUp) return { outcome: 'pending', reason: 'scanning' };
      if (state.scan.active_turn_id) return { outcome: 'pending', reason: 'open_turn' };
      if (!(state.scan.matched_turn_id && state.scan.matched_start && state.scan.matched_user && state.scan.matched_end)) {
        return { outcome: 'pending', reason: 'no_match' };
      }
      if (!isCodexIdleReady(pane)) return { outcome: 'pending', reason: 'pane_not_idle' };
      return { outcome: 'complete', turn_id: state.scan.matched_turn_id, reading: state.scan.matched_reading || null, usage_offset: state.scan.matched_end_offset ?? state.scan.scan_offset };
    },
    managedTurnPreSubmitCheck(session, pane, state, key, options = {}) {
      if (!state?.scan) return { status: 'superseded', reason: 'missing_scan' };
      if (!session?.codex_thread_id || !session?.source_transcript || session.source_transcript !== state.scan.file) {
        state.scan.status = 'declined'; state.scan.reason = 'file_changed';
        return { status: 'superseded', reason: 'file_changed' };
      }
      const { caughtUp, transientError, reason } = advanceManagedScan(state.scan, state.text_digest, key, { ...options, usageFrom });
      if (state.scan.status === 'declined' || state.scan.superseded || state.scan.matched_aborted || state.scan.active_turn_id) {
        return { status: 'superseded', reason: state.scan.reason || 'superseded_turn' };
      }
      if (transientError) return { status: 'temporarily-blocked', reason: reason || 'read_unavailable' };
      if (!caughtUp) return { status: 'temporarily-blocked', reason: 'scan_not_caught_up' };
      if (typeof pane !== 'string' || !pane.trim()) return { status: 'temporarily-blocked', reason: 'pane_unreadable' };
      if (isCodexWorking(pane)) return { status: 'temporarily-blocked', reason: 'pane_busy' };
      if (hasCodexOverlay(pane)) return { status: 'temporarily-blocked', reason: 'pane_overlay' };
      const composer = codexComposer(pane);
      if (!composer.found) return { status: 'temporarily-blocked', reason: 'pane_unreadable' };
      if (composer.hasPendingText) return { status: 'temporarily-blocked', reason: 'unsent_draft' };
      if (!isCodexIdleReady(pane)) return { status: 'temporarily-blocked', reason: 'pane_not_idle' };
      return { status: 'ok' };
    },
    managedTurnMatchHook(session, event, state, key) {
      if (!state?.text_digest) return false;
      const threadId = event['thread-id'] || event.thread_id;
      if (session.codex_thread_id && threadId && threadId !== session.codex_thread_id) return false;
      const msgs = event['input-messages'] || event.input_messages;
      if (Array.isArray(msgs) && typeof msgs[0] === 'string') {
        return digestManagedText(key, msgs[0]) === state.text_digest;
      }
      const turnId = event['turn-id'] || event.turn_id;
      const file = state.scan?.file || session.source_transcript;
      if (!turnId || !file) return false;
      let fd;
      try {
        fd = fs.openSync(file, 'r');
        const stat = fs.fstatSync(fd);
        const start = Math.min(state.scan?.boundary_offset || 0, stat.size);
        const len = stat.size - start;
        if (len <= 0) return false;
        const buf = readExact(fd, len, start);
        for (const line of buf.toString('utf8').split('\n')) {
          if (!line) continue;
          let row; try { row = JSON.parse(line); } catch { continue; }
          if (row?.type === 'event_msg' && row.payload?.type === 'item_completed' && row.payload.turn_id === turnId && row.payload.item?.type === 'UserMessage') {
            const text = userMessageText(row.payload.item);
            if (text !== null) return digestManagedText(key, text) === state.text_digest;
          }
        }
      } catch {
        return false;
      } finally {
        if (fd !== undefined) try { fs.closeSync(fd); } catch {}
      }
      return false;
    },
  };
}

module.exports = { createManagedTurnHelpers, normalizeManagedText, digestManagedText, isCodexIdleReady, isCodexWorking, codexComposer };
