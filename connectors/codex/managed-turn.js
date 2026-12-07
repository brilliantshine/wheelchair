'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');

const DEFAULT_SCAN_BUDGET_BYTES = 256 * 1024;
const DEFAULT_MAX_RECORD_BYTES = 4 * 1024 * 1024;
const scanCarry = new WeakMap();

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

function isCodexFooterLine(line) {
  return /^\s*[•●⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]\s*(?:Working|Thinking|Running)\b/i.test(line) ||
    /^\s*\?\s+for\s+shortcuts\b/i.test(line) ||
    /^\s*\d+%\s+context\s+left\b/i.test(line) ||
    /^\s*context:\s*\d+%/i.test(line) ||
    /^\s*[─━═]{3,}/.test(line) ||
    /^\s*esc\s+to\s+(?:interrupt|cancel)\b/i.test(line);
}

function inspectCodexComposer(pane) {
  if (typeof pane !== 'string' || !pane.trim() || hasCodexOverlay(pane)) {
    return { focused: false, empty: false };
  }
  const lines = pane.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const match = /^\s*›(?:\s+(.*))?$/.exec(lines[i]);
    if (!match) continue;
    const first = (match[1] || '').trimEnd();
    if (first.trim() === '' || first.trim() === 'Ask Codex to do anything') {
      return { focused: true, empty: true };
    }
    const parts = [first];
    for (let j = i + 1; j < lines.length; j++) {
      if (isCodexFooterLine(lines[j])) break;
      parts.push(lines[j].trimEnd());
    }
    while (parts.length > 1 && parts[parts.length - 1].trim() === '') parts.pop();
    const raw = parts.join('\n').trim();
    if (!raw) return { focused: true, empty: true };
    if (/\[pasted(?:\s+content|\s+#\d+)?[^\]]*\]/i.test(raw)) {
      return { focused: true, empty: false, pasteIndicator: true };
    }
    if (/…\s*$/.test(raw)) {
      return { focused: true, empty: false };
    }
    return { focused: true, empty: false, draft: raw };
  }
  return { focused: false, empty: false };
}

function isCodexIdleReady(pane, ownedDraft = null) {
  if (typeof pane !== 'string' || isCodexWorking(pane) || hasCodexOverlay(pane)) return false;
  const info = inspectCodexComposer(pane);
  if (!info.focused) return false;
  if (info.empty) return pane.includes('Ask Codex to do anything');
  return typeof ownedDraft === 'string' && info.draft !== undefined && normalizeManagedText(info.draft) === normalizeManagedText(ownedDraft);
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
  if (!scan || scan.status === 'declined' || scan.superseded || scan.matched_aborted) {
    if (scan) scanCarry.delete(scan);
    return { caughtUp: false };
  }
  let fd;
  try {
    fd = fs.openSync(scan.file, 'r');
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.dev !== scan.dev || stat.ino !== scan.ino || stat.size < scan.scan_offset + (scan.scanned_in_line || 0)) {
      scan.status = 'declined'; scan.reason = 'file_changed';
      scanCarry.delete(scan);
      return { caughtUp: false };
    }
    let carry = scanCarry.get(scan);
    if (!carry || carry.offset !== scan.scan_offset || carry.bytes !== (scan.scanned_in_line || 0)) {
      scanCarry.delete(scan);
      carry = null;
      scan.scanned_in_line = 0;
    }
    if ((scan.scanned_in_line || 0) > maxRecordBytes) {
      scan.status = 'declined'; scan.reason = 'record_too_large';
      scanCarry.delete(scan);
      return { caughtUp: false };
    }
    const cursor = scan.scan_offset + (scan.scanned_in_line || 0);
    const toRead = Math.min(budgetBytes, stat.size - cursor);
    if (toRead > 0) {
      const windowBuf = readExact(fd, toRead, cursor);
      let pos = 0;
      while (pos < windowBuf.length) {
        const nl = windowBuf.indexOf(0x0a, pos);
        if (nl < 0) {
          const tailLen = windowBuf.length - pos;
          if ((scan.scanned_in_line || 0) + tailLen > maxRecordBytes) {
            scan.status = 'declined'; scan.reason = 'record_too_large';
            scanCarry.delete(scan);
            return { caughtUp: false };
          }
          const tail = pos === 0 ? windowBuf : Buffer.from(windowBuf.subarray(pos));
          if (!carry) {
            carry = { offset: scan.scan_offset, parts: [], bytes: 0 };
            scanCarry.set(scan, carry);
          }
          carry.parts.push(tail);
          carry.bytes += tail.length;
          scan.scanned_in_line = carry.bytes;
          break;
        }
        const sliceLen = nl - pos;
        const lineLen = (scan.scanned_in_line || 0) + sliceLen + 1;
        if (lineLen > maxRecordBytes) {
          scan.status = 'declined'; scan.reason = 'record_too_large';
          scanCarry.delete(scan);
          return { caughtUp: false };
        }
        const tail = windowBuf.subarray(pos, nl);
        let lineBuf;
        if (carry && carry.parts.length > 0) {
          lineBuf = tail.length > 0 ? Buffer.concat([...carry.parts, tail], lineLen - 1) : Buffer.concat(carry.parts, lineLen - 1);
          scanCarry.delete(scan);
          carry = null;
        } else {
          lineBuf = tail;
        }
        let row;
        try { row = JSON.parse(lineBuf.toString('utf8').replace(/\r$/, '')); } catch {
          scan.status = 'declined'; scan.reason = 'malformed_record';
          scanCarry.delete(scan);
          return { caughtUp: false };
        }
        scan.next_scan_offset = scan.scan_offset + lineLen;
        processCodexRow(scan, row, textDigest, key, options.usageFrom);
        delete scan.next_scan_offset;
        scan.scan_offset += lineLen;
        scan.scanned_in_line = 0;
        pos = nl + 1;
        if (scan.status === 'declined' || scan.superseded || scan.matched_aborted) {
          scanCarry.delete(scan);
          return { caughtUp: false };
        }
        if (options.stopAtMatchedUser && scan.matched_user) return { caughtUp: false };
      }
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
    managedTurnBaseline(session, pane, text, key, options = {}) {
      if (!session?.codex_thread_id || !session?.source_transcript) return null;
      const ownedDraft = typeof options?.ownedDraft === 'string' && normalizeManagedText(options.ownedDraft) === normalizeManagedText(text)
        ? options.ownedDraft : null;
      if (!isCodexIdleReady(pane, ownedDraft)) return null;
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
      if (!isCodexIdleReady(pane, options?.ownedDraft ?? null)) return { outcome: 'pending', reason: 'pane_not_idle' };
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
      const ownedDraft = typeof options?.ownedDraft === 'string' ? options.ownedDraft : null;
      const info = ownedDraft ? inspectCodexComposer(pane) : null;
      const matchesOwnedDraft = Boolean(ownedDraft && info?.focused && !info.empty && info.draft !== undefined && normalizeManagedText(info.draft) === normalizeManagedText(ownedDraft));
      if (composer.hasPendingText && !matchesOwnedDraft) return { status: 'temporarily-blocked', reason: 'unsent_draft' };
      if (!isCodexIdleReady(pane, matchesOwnedDraft ? ownedDraft : null)) return { status: 'temporarily-blocked', reason: 'pane_not_idle' };
      return { status: 'ok' };
    },
    managedTurnMatchHook(session, event, state, key) {
      if (!state?.scan || !state.text_digest || session.source_transcript !== state.scan.file) return false;
      const threadId = event['thread-id'] || event.thread_id;
      if (session.codex_thread_id && threadId && threadId !== session.codex_thread_id) return false;
      const turnId = event['turn-id'] || event.turn_id;
      if (typeof turnId !== 'string' || !turnId) return false;
      // The hook confirms the end. The bound rollout identifies whose turn ended.
      const scan = { ...state.scan };
      const observation = advanceManagedScan(scan, state.text_digest, key, {
        budgetBytes: DEFAULT_MAX_RECORD_BYTES,
        stopAtMatchedUser: true,
      });
      return !observation.transientError && scan.status !== 'declined' && !scan.superseded &&
        scan.matched_start && scan.matched_user && scan.matched_turn_id === turnId;
    },
  };
}

module.exports = { createManagedTurnHelpers, normalizeManagedText, digestManagedText, isCodexIdleReady, isCodexWorking, codexComposer, inspectCodexComposer, lastCompleteRowOffset };
