'use strict';

// Watches deliberately cap whole-file reads: losing a boundary is safer than
// interpreting a partial or rotated transcript as proof of absence.
const fs = require('node:fs');
const crypto = require('node:crypto');
const { TextDecoder } = require('node:util');
const MAX_BYTES = 16 * 1024 * 1024;
const hash = data => crypto.createHash('sha256').update(data).digest('hex');

function snapshot(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const before = fs.fstatSync(fd);
    if (!before.isFile() || before.size > MAX_BYTES) return null;
    const bytes = Buffer.alloc(before.size);
    let n = 0;
    while (n < bytes.length) {
      const read = fs.readSync(fd, bytes, n, bytes.length - n, n);
      if (!read) return null;
      n += read;
    }
    const after = fs.fstatSync(fd);
    const pathStat = fs.statSync(file);
    if (before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs || pathStat.dev !== before.dev || pathStat.ino !== before.ino || pathStat.size !== before.size || pathStat.mtimeMs !== before.mtimeMs || pathStat.ctimeMs !== before.ctimeMs) return null;
    if (bytes.length && bytes[bytes.length - 1] !== 10) return null;
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const rows = [];
    let offset = 0;
    for (const line of text.split('\n').slice(0, -1)) {
      const end = offset + Buffer.byteLength(line) + 1;
      if (line.trim()) rows.push({ offset, row: JSON.parse(line) });
      offset = end;
    }
    return { dev: before.dev, ino: before.ino, size: before.size, bytes, rows, digest: hash(bytes) };
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

function createWatch(adapter, candidates, absentResolver, usable = () => true) {
  return {
    async messageStartBoundary(scope, pane) {
      try {
        let boundary = await adapter.leadInputBoundary(scope, pane);
        if (boundary?.kind === 'absent') {
          if (!absentResolver || await absentResolver(scope, boundary) !== null) return null;
          return { ...boundary, watch_absent: true };
        }
        const offset = boundary?.boundary_offset ?? boundary?.offset;
        const s = boundary?.file && snapshot(boundary.file);
        if (!s || !usable(s.rows) || !Number.isSafeInteger(offset) || offset !== s.size || boundary.dev !== s.dev || boundary.ino !== s.ino) return null;
        return { ...boundary, watch_digest: s.digest };
      } catch { return null; }
    },
    async messageStartEvidence(scope, savedBoundary, text, pane) {
      try {
        if (!savedBoundary || typeof text !== 'string' || !text.trim()) return { disposition: 'unavailable' };
        let boundary = { ...savedBoundary };
        for (const [field, scopedField] of [['thread_id', 'codex_thread_id'], ['conversation_id', 'agy_conversation_id'], ['cli_session_id', 'cli_session_id'], ['kimi_session_id', 'kimi_session_id'], ['account', 'account']]) {
          if (boundary[field] != null && boundary[field] !== scope?.[scopedField]) return { disposition: 'unavailable' };
        }
        if (boundary.watch_absent) {
          if (!absentResolver) return { disposition: 'unavailable' };
          const file = await absentResolver(scope, boundary);
          if (file === null) return { disposition: 'no_match', boundary };
          const first = snapshot(file);
          if (!first) return { disposition: 'unavailable' };
          boundary = { ...boundary, kind: 'file', file, dev: first.dev, ino: first.ino, offset: 0, watch_absent: false, watch_digest: hash(Buffer.alloc(0)) };
        }
        const offset = boundary.boundary_offset ?? boundary.offset;
        if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(boundary.dev) || !Number.isSafeInteger(boundary.ino) || typeof boundary.watch_digest !== 'string') return { disposition: 'unavailable' };
        const before = snapshot(boundary.file);
        if (!before || !usable(before.rows) || before.dev !== boundary.dev || before.ino !== boundary.ino || before.size < offset || (offset && before.bytes[offset - 1] !== 10) || hash(before.bytes.subarray(0, offset)) !== boundary.watch_digest) return { disposition: 'unavailable' };
        const matches = before.rows.filter(r => r.offset >= offset && candidates(r.row, text));
        // Use the saved scope, not the current pane's possibly replaced binding.
        const scoped = { ...scope, source_transcript: boundary.file, lead_input: undefined };
        const result = await adapter.leadInputEvidence(scoped, { text, boundary: { ...boundary } }, pane);
        const after = snapshot(boundary.file);
        if (!after || before.dev !== after.dev || before.ino !== after.ino || before.digest !== after.digest || before.size !== after.size) return { disposition: 'unavailable' };
        const record = result?.transcript_record;
        const exactAt = pos => matches.some(r => r.offset === pos);
        if (result?.disposition === 'accepted' && record && (exactAt(record.offset) || exactAt(record.queued_offset))) {
          return { disposition: 'started', boundary, turn_id: result.turn_id, turn_state: result.turn_state, transcript_record: record };
        }
        if (result?.disposition === 'queued' && record && exactAt(record.offset)) return { disposition: 'provider_queued', boundary, transcript_record: record };
        if (result?.disposition === 'unsent' && record && exactAt(record.offset)) return { disposition: 'no_match', boundary };
        if (matches.length || result?.disposition === 'queued' || result?.disposition === 'accepted') return { disposition: 'unavailable', boundary };
        return { disposition: 'no_match', boundary };
      } catch { return { disposition: 'unavailable' }; }
    },
  };
}
module.exports = { createWatch };
