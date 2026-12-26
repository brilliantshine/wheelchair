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

const CODEX_MODAL_RE = /Do you trust the contents|Choose your color scheme|Terms of Service|Select a model/i;
const CODEX_PROMPT_OVERLAY_RE = /Requesting permission|Press enter to confirm|\[y\/N\]|\(y\/n\)/i;
const CODEX_DIVIDER_RE = /^\s*[─━═]{3,}\s*$/;
const CODEX_WARNING_RE = /^\s*⚠\uFE0F?\s+\d+ warnings? · f2 to view\s*$/;
const CODEX_MODEL_STATUS_RE = /^ {2}GPT-[\w.-]+(?: [\w.-]+)* · (?:~\/|\/)\S.*$/;
const CODEX_IDLE_FOOTER_RE = /^\s*(?:\?\s+for\s+shortcuts(?:\s+\d+%\s+context\s+left)?|\d+%\s+context\s+left|context:\s*\d+%(?:\s*\([^)]+\))?)\s*$/i;

function isCodexFooterLine(line, { allowDivider = true } = {}) {
  return /^\s*[•●⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏]\s*(?:Working|Thinking|Running)(?:\.{0,3}|\s*\([^)]*\))?\s*$/i.test(line) ||
    CODEX_IDLE_FOOTER_RE.test(line) ||
    (allowDivider && CODEX_DIVIDER_RE.test(line)) ||
    /^\s*esc\s+to\s+(?:interrupt|cancel)\s*$/i.test(line);
}

function findCodexComposerRegion(pane) {
  if (typeof pane !== 'string' || !pane.trim()) return null;
  const lines = pane.split(/\r?\n/);
  const lastLine = lines.findLastIndex(line => line.trim() !== '');
  if (lastLine < 0) return null;
  // Codex can draw its warning shortcut on a separate row below the status line.
  // Require the status line and its blank separator before excluding either row.
  const statusLine = CODEX_WARNING_RE.test(lines[lastLine]) ? lastLine - 1 : lastLine;
  const singleLineStatus = statusLine > 0 && lines[statusLine - 1].trim() === '' &&
    CODEX_MODEL_STATUS_RE.test(lines[statusLine]);
  const wrappedLineStatus = !singleLineStatus && statusLine > 1 && lines[statusLine - 2].trim() === '' &&
    CODEX_MODEL_STATUS_RE.test(lines[statusLine - 1]) && /^ {2}\S+$/.test(lines[statusLine]);
  const hasModelStatus = singleLineStatus || wrappedLineStatus;
  const composerEnd = singleLineStatus ? statusLine : (wrappedLineStatus ? statusLine - 1 : lines.length);
  for (let i = composerEnd - 1; i >= 0; i--) {
    // Draft continuation rows are indented to the text column, including any
    // prompt glyph the user typed there.
    const match = /^ {0,1}›(?:[ \t]+(.*))?$/.exec(lines[i]);
    if (!match) continue;
    let draftEnd = composerEnd;
    // Model-status layouts exclude their chrome at composerEnd. In legacy
    // layouts, only unambiguous trailing footer lines can be excluded.
    while (draftEnd > i + 1) {
      const line = lines[draftEnd - 1];
      if (line.trim() && (hasModelStatus || !isCodexFooterLine(line, { allowDivider: false }))) break;
      draftEnd--;
    }
    const footerInDraftTail = !hasModelStatus &&
      lines.slice(draftEnd, composerEnd).some(line => CODEX_IDLE_FOOTER_RE.test(line));
    const hasComposerFooter = hasModelStatus || footerInDraftTail;
    return { lines, promptLine: i, first: (match[1] || '').trimEnd(), draftEnd, composerEnd, hasModelStatus, hasComposerFooter };
  }
  return null;
}

function hasCodexOverlay(pane) {
  if (typeof pane !== 'string') return false;
  if (CODEX_MODAL_RE.test(pane)) return true;
  if (!CODEX_PROMPT_OVERLAY_RE.test(pane)) return false;
  if (observeCodexPrompt(pane).recognized) return true;
  const region = findCodexComposerRegion(pane);
  if (!region || !region.hasComposerFooter || /^\s*›\s*\d+\.\s/.test(region.lines[region.promptLine])) {
    return true;
  }
  // A clipped confirmation drawn below an old footer is still an overlay.
  if (region.lines.slice(region.promptLine + 1, region.composerEnd).some((line, index, rest) =>
    isCodexFooterLine(line) && rest.slice(index + 1).some(next => /^\s*Press enter to confirm\b/i.test(next)))) return true;
  const outside = [
    ...region.lines.slice(0, region.promptLine),
    ...region.lines.slice(region.draftEnd),
  ].join('\n');
  return CODEX_PROMPT_OVERLAY_RE.test(outside);
}

function inspectCodexComposer(pane) {
  if (typeof pane !== 'string' || !pane.trim() || hasCodexOverlay(pane)) {
    return { focused: false, empty: false };
  }
  const region = findCodexComposerRegion(pane);
  if (!region) return { focused: false, empty: false };
  const { lines, promptLine: i, first, draftEnd, hasComposerFooter } = region;
  const continuations = lines.slice(i + 1, draftEnd);
  if (first.trim() === 'Ask Codex to do anything') {
    return { focused: true, empty: true };
  }
  if (!first.trim()) {
    // Older layouts draw the placeholder on its own indented row. Leave
    // other text below a blank prompt untouched.
    const start = /^ {2}Ask Codex to do anything[ \t]*$/.test(continuations[0] || '') ? 1 : 0;
    return { focused: true, empty: continuations.slice(start).every(line => !line.trim()) };
  }
  const parts = [first, ...continuations.map(line => line.trimEnd())];
  while (parts.length > 1 && parts[parts.length - 1].trim() === '') parts.pop();
  let scrolled = false;
  if (parts.length > 1) {
    if (/[ \t]+[↑↓]$/.test(parts[0])) {
      parts[0] = parts[0].replace(/[ \t]+[↑↓]$/, '');
      scrolled = true;
    }
    if (/[ \t]+[↑↓]$/.test(parts[parts.length - 1])) {
      parts[parts.length - 1] = parts[parts.length - 1].replace(/[ \t]+[↑↓]$/, '');
      scrolled = true;
    }
  }
  const raw = parts.join('\n').trim();
  if (!raw) return { focused: true, empty: true };
  if (/\[pasted(?:\s+content|\s+#\d+)?[^\]]*\]/i.test(raw)) {
    return { focused: true, empty: false, pasteIndicator: true, paste_text: raw };
  }
  if (/…\s*$/.test(raw) || scrolled) {
    return { focused: true, empty: false, draft: raw, truncated: true };
  }
  // Word wraps indent the next row to the composer margin. This alternative
  // is only for verifying a fresh paste, never a retained draft.
  let wrappedPaste;
  if (hasComposerFooter && parts.length > 1) {
    if (parts.slice(1).every(line => /^ {2}\S/.test(line)) && !parts.slice(1).some(line => /^ {3}/.test(line))) {
      wrappedPaste = parts.map(line => line.trimStart()).join(' ');
    } else if (parts.slice(1).every(line => line === '' || /^ {2}/.test(line))) {
      wrappedPaste = [parts[0], ...parts.slice(1).map(line => line.replace(/^ {2}/, ''))].join('\n').trim();
    }
  }
  return { focused: true, empty: false, draft: raw, ...(wrappedPaste !== undefined ? { wrappedPaste } : {}) };
}

function isCodexIdleReady(pane, ownedDraft = null) {
  if (typeof pane !== 'string' || isCodexWorking(pane) || hasCodexOverlay(pane)) return false;
  const info = inspectCodexComposer(pane);
  if (!info.focused) return false;
  if (info.empty) return pane.includes('Ask Codex to do anything');
  return typeof ownedDraft === 'string' && info.draft !== undefined && !info.truncated && normalizeManagedText(info.draft) === normalizeManagedText(ownedDraft);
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

function processCodexRow(scan, row, textDigest, key, usageFrom, preserveAbort) {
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
      if (!preserveAbort) scan.status = 'declined';
      scan.reason = 'turn_aborted';
    }
  }
}

function advanceManagedScan(scan, textDigest, key, options = {}) {
  const budgetBytes = Number.isInteger(options.budgetBytes) && options.budgetBytes > 0 ? options.budgetBytes : DEFAULT_SCAN_BUDGET_BYTES;
  const maxRecordBytes = Number.isInteger(options.maxRecordBytes) && options.maxRecordBytes > 0 ? options.maxRecordBytes : DEFAULT_MAX_RECORD_BYTES;
  if (!scan || scan.status === 'declined' || scan.superseded || (scan.matched_aborted && !options.preserveAbort)) {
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
        processCodexRow(scan, row, textDigest, key, options.usageFrom, options.preserveAbort);
        delete scan.next_scan_offset;
        scan.scan_offset += lineLen;
        scan.scanned_in_line = 0;
        pos = nl + 1;
        if (scan.status === 'declined' || scan.superseded || (scan.matched_aborted && !options.preserveAbort)) {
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
    structuredStopGuard(evidence) {
      if (!evidence.file || !Number.isInteger(evidence.dev) || !Number.isInteger(evidence.ino)
        || !Number.isInteger(evidence.terminal_offset)) return null;
      return {
        file: evidence.file, dev: evidence.dev, ino: evidence.ino,
        boundary_offset: evidence.terminal_offset, scan_offset: evidence.terminal_offset,
        status: 'scanning', first_candidate_turn_id: evidence.turn_id,
        matched_turn_id: evidence.turn_id, matched_start: true, matched_user: true, matched_end: true,
      };
    },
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
      const structured = session.hook_transport === 'structured-stop';
      const { caughtUp, transientError, reason } = advanceManagedScan(state.scan, state.text_digest, key, { ...options, usageFrom, preserveAbort: structured });
      if (state.scan.status === 'declined' || state.scan.superseded || (!structured && state.scan.matched_aborted)) {
        return { outcome: 'superseded', reason: state.scan.reason || 'superseded' };
      }
      if (transientError) return { outcome: 'pending', reason: reason || 'read_unavailable' };
      if (!caughtUp) return { outcome: 'pending', reason: 'scanning' };
      if (state.scan.active_turn_id) return { outcome: 'pending', reason: 'open_turn' };
      if (!(state.scan.matched_turn_id && state.scan.matched_start && state.scan.matched_user && (state.scan.matched_end || (structured && state.scan.matched_aborted)))) {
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
      const structured = session.hook_transport === 'structured-stop';
      const { caughtUp, transientError, reason } = advanceManagedScan(state.scan, state.text_digest, key, { ...options, usageFrom, preserveAbort: structured });
      const guardedAbort = structured && state.prepared?.provider_turn_id === state.scan.matched_turn_id;
      if (state.scan.status === 'declined' || state.scan.superseded || (state.scan.matched_aborted && !guardedAbort) || state.scan.active_turn_id) {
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
      // An earlier scan may already have attributed the aborted turn.
      if (session.hook_transport === 'structured-stop' && state.scan.matched_aborted &&
          !state.scan.superseded && state.scan.status !== 'declined') {
        return state.scan.matched_start && state.scan.matched_user && state.scan.matched_turn_id === turnId;
      }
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

function emptyCodexPrompt(scope = null) {
  return {
    recognized: false,
    scope,
    request_id: null,
    action: null,
    allowed_actions: [],
    action_keys: {},
    action_visible: false,
    authorized_keys: { confirm: [], cancel: [], amend: [] },
  };
}

function classifyCodexPromptAction(text) {
  const clean = String(text || '').trim();
  if (/^(?:\d+\.\s*)?(?:Yes,\s*(?:proceed|run)|Approve(?:\s+once)?|Allow(?:\s+once)?)\b/i.test(clean)) return 'approve_once';
  if (/^(?:\d+\.\s*)?(?:Yes,\s*(?:and\s*)?don'?t ask again|Always allow|Approve for (?:this )?session)\b/i.test(clean)) return 'approve_session';
  if (/^(?:\d+\.\s*)?(?:No,\s*and tell Codex|No\b|Reject|Cancel|Deny)\b/i.test(clean)) return 'reject';
  return null;
}

function observeCodexPrompt(pane) {
  const rawLines = pane.split(/\r?\n/);
  const lines = [];
  for (let idx = 0; idx < rawLines.length; idx++) {
    if (rawLines[idx].trim()) lines.push({ index: idx, text: rawLines[idx].trimEnd() });
  }
  const tail = lines.slice(-25);
  const headerRe = /^(?:Requesting permission\b|Would you like to run the following command\?|Would you like to make the following edits\?|Approve\s+[^\n?]+\?|Permission requested\b)/i;
  let headerIdx = -1;
  for (let i = tail.length - 1; i >= 0; i--) {
    const trimmed = tail[i].text.trim().replace(/^[│┃]\s*/, '').replace(/\s*[│┃]$/, '').trim();
    if (headerRe.test(trimmed)) { headerIdx = i; break; }
  }
  if (headerIdx < 0) return emptyCodexPrompt(null);
  const block = tail.slice(headerIdx).map(entry => ({
    index: entry.index,
    line: entry.text.trim().replace(/^[│┃]\s*/, '').replace(/\s*[│┃]$/, '').trim(),
  }));
  const options = [];
  const selected = [];
  let hasEscHint = false;
  let hasTabHint = false;
  for (const entry of block.slice(1)) {
    if (/^Press enter to confirm\b/i.test(entry.line)) {
      if (/\besc\b/i.test(entry.line)) hasEscHint = true;
      if (/\btab\b/i.test(entry.line)) hasTabHint = true;
      break;
    }
    const sel = /^[›❯]\s+(.+)$/.exec(entry.line);
    if (sel) {
      const action = classifyCodexPromptAction(sel[1]);
      if (/\(esc\)/i.test(entry.line)) hasEscHint = true;
      if (/No,\s*and tell Codex/i.test(sel[1]) || /\(tab\)/i.test(entry.line)) hasTabHint = true;
      selected.push({ index: entry.index, line: entry.line, action });
      if (action) options.push(action);
      continue;
    }
    const unsel = /^(\d+\.\s+.+)$/.exec(entry.line);
    if (unsel) {
      const action = classifyCodexPromptAction(unsel[1]);
      if (/\(esc\)/i.test(entry.line)) hasEscHint = true;
      if (/No,\s*and tell Codex/i.test(unsel[1]) || /\(tab\)/i.test(entry.line)) hasTabHint = true;
      if (action) options.push(action);
    }
  }
  if (selected.length !== 1 || !selected[0].action) return emptyCodexPrompt('permission');
  const allowed_actions = [...new Set(options)];
  const selectedAction = selected[0].action;
  const action_keys = { [selectedAction]: ['Enter', 'C-m'] };
  const cancelKeys = (hasEscHint || allowed_actions.includes('reject')) ? ['Escape'] : [];
  const amendKeys = hasTabHint ? ['Tab'] : [];
  if (cancelKeys.length) {
    if (selectedAction === 'reject') action_keys.reject = ['Enter', 'C-m', 'Escape'];
    else if (allowed_actions.includes('reject')) action_keys.reject = ['Escape'];
    else action_keys.cancel = ['Escape'];
  }
  if (amendKeys.length) action_keys.amend = ['Tab'];
  return {
    recognized: true,
    scope: 'permission',
    request_id: null,
    action: selectedAction,
    allowed_actions,
    action_keys,
    action_visible: true,
    action_line: selected[0].index,
    content_text: block.map(entry => entry.line).join('\n'),
    authorized_keys: {
      confirm: ['Enter', 'C-m'],
      cancel: cancelKeys,
      amend: amendKeys,
    },
  };
}

function observeCodexTerminalState(session, pane) {
  const working = isCodexWorking(pane);
  if (typeof pane !== 'string' || !pane.trim()) {
    return { focus: 'unknown', prompt: emptyCodexPrompt(), composer: { found: false, focused: false, empty: false } };
  }
  if (/Do you trust the contents|Choose your color scheme|Terms of Service|Select a model/i.test(pane)) {
    return { focus: 'modal', prompt: emptyCodexPrompt(), composer: { found: false, focused: false, empty: false } };
  }
  if (hasCodexOverlay(pane)) {
    return {
      focus: 'prompt',
      prompt: observeCodexPrompt(pane),
      composer: { found: false, focused: false, empty: false },
      ...(working ? { run: { active: true } } : {}),
    };
  }
  const comp = inspectCodexComposer(pane);
  if (comp.focused) {
    const idleFooter = !working && (
      pane.includes('Ask Codex to do anything') ||
      /^\s*\?\s+for\s+shortcuts\b/im.test(pane) ||
      /^\s*\d+%\s+context\s+left\b/im.test(pane)
    );
    return {
      focus: 'composer',
      prompt: emptyCodexPrompt(),
      composer: {
        found: true,
        focused: true,
        empty: comp.empty,
        ...(comp.draft !== undefined ? { draft_text: comp.draft } : {}),
        ...(comp.truncated ? { truncated: true } : {}),
        ...(comp.wrappedPaste !== undefined ? { wrapped_paste_text: comp.wrappedPaste } : {}),
        ...(comp.pasteIndicator ? { paste_indicator: true, paste_text: comp.paste_text } : {}),
        idle_footer: idleFooter,
      },
      run: { active: working },
    };
  }
  return {
    focus: 'unknown',
    prompt: emptyCodexPrompt(),
    composer: { found: false, focused: false, empty: false },
    ...(working ? { run: { active: true } } : {}),
  };
}

module.exports = { createManagedTurnHelpers, normalizeManagedText, digestManagedText, isCodexIdleReady, isCodexWorking, codexComposer, inspectCodexComposer, observeCodexTerminalState, lastCompleteRowOffset };
