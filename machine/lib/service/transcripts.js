'use strict';
const { adapters } = require('./adapters');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { mkdir } = require('./files');
const { safeName } = require('./values');

// A session's in-memory copy hashes are dropped when it stops or ends, or after this long without new lines.
const COPY_HASHES_IDLE_MS = 10 * 60_000;
const MAX_TRANSCRIPT_PROOFS = 2048;
const MAX_TRANSCRIPT_ENDS = 16;
class TranscriptsMethods {
  // One copy at a time per session: two overlapping copies read the same offset and the
  // same copied file, so both would append the same new lines.
  copyTranscript(session, source, followup, options = {}) {
    this.copying ??= new Map();
    const before = this.copying.get(session.name) || Promise.resolve();
    const run = before.catch(() => {}).then(async () => { let result; try { result = await this.copyTranscriptNow(session, source, options); } catch (error) { if (!followup || error.code !== 'ENOENT') throw error; } return followup ? followup() : result; });
    const settled = run.catch(() => {});
    this.copying.set(session.name, settled);
    settled.then(() => { if (this.copying.get(session.name) === settled) this.copying.delete(session.name); });
    return run;
  }
  sweepCopyHashes() {
    if (!this.copyHashes) return;
    for (const [name, entry] of this.copyHashes) if (Date.now() - entry.used > COPY_HASHES_IDLE_MS) this.copyHashes.delete(name);
  }
  async copyTranscriptNow(session, source, { final = false } = {}) {
    this.copyHashes ??= new Map();
    this.sweepCopyHashes();
    if (!source || (adapters[session.cli]?.turnPoller && session.end_reason && !final)) return { offset: 0, lines: [] };
    let stat = adapters[session.cli]?.turnPoller ? null : await fsp.stat(source);
    const current = session.transcript_source;
    let begin = adapters[session.cli]?.turnPoller ? (current?.offset || 0) : (current && (current.path !== source || stat.size < current.offset || stat.ino !== current.ino) ? 0 : (current?.offset || 0));
    if (!adapters[session.cli]?.turnPoller && current?.path === source && current.ino === stat.ino && stat.size === current.offset && session.transcript_path && !session.transcript_unsaved) return { offset: current.offset, lines: [] };
    const file = await fsp.open(source, 'r'); let text;
    try { if (adapters[session.cli]?.turnPoller) { stat = await file.stat(); if (!adapters[session.cli].validTranscript(final ? { ...session, end_reason: null } : session, stat, begin)) return { offset: begin, lines: [] }; if (stat.size === begin && current?.path === source && current.ino === stat.ino && session.transcript_path && !session.transcript_unsaved) return { offset: begin, lines: [] }; } const size = stat.size - begin; const buffer = Buffer.alloc(Math.max(size, 0)); await file.read(buffer, 0, buffer.length, begin); text = buffer.toString('utf8'); } finally { await file.close(); }
    // A JSONL record isn't durable until its newline arrives.  Leave an unfinished
    // tail for the next read instead of copying a fragment and advancing past it.
    const newline = text.lastIndexOf('\n');
    const complete = newline < 0 ? '' : text.slice(0, newline + 1);
    const lines = complete ? complete.slice(0, -1).split('\n').map(line => adapters[session.cli]?.redact?.(line) ?? line) : [];
    const nextOffset = begin + Buffer.byteLength(complete);
    const target = path.join(this.stateDir, 'transcripts', session.thread_id, `${session.name}.jsonl`);
    let additions = [];
    if (lines.length) {
      // Each session keeps its kept copy's line hashes in memory, valid while the kept
      // file's inode and size match what this copier last left there.  Anything else
      // (first copy, restart, a crash fragment, an outside edit) rebuilds from the file.
      const now = Date.now();
      let kept = this.copyHashes.get(session.name);
      let keptStat = null;
      try { keptStat = await fsp.stat(target); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (!kept || kept.target !== target || !keptStat || keptStat.ino !== kept.ino || keptStat.size !== kept.size) {
        this.copyHashes.delete(session.name);
        let copied = '';
        try { copied = await fsp.readFile(target, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
        if (copied && !copied.endsWith('\n')) { copied = copied.slice(0, copied.lastIndexOf('\n') + 1); await fsp.truncate(target, Buffer.byteLength(copied)); this.transcriptProofs?.delete(target); keptStat = await fsp.stat(target); }
        kept = { target, ino: keptStat?.ino, size: Buffer.byteLength(copied), hashes: new Set(copied.split('\n').filter(Boolean).map(line => crypto.createHash('sha256').update(line).digest('hex'))) };
      }
      kept.used = now;
      const fresh = new Map();
      for (const line of lines) { const hash = crypto.createHash('sha256').update(line).digest('hex'); if (!kept.hashes.has(hash) && !fresh.has(hash)) fresh.set(hash, line); }
      additions = [...fresh.values()];
      if (additions.length) {
        // Only our serialized append may advance an existing proof. Any other disk
        // revision (including a repaired fragment) forces a new generation.
        const proof = keptStat && this.transcriptProof(target, keptStat);
        await mkdir(path.dirname(target));
        // Hashes join the set only once the append succeeded; a failed append may have
        // left part of a write behind, so the next copy rebuilds from the file.
        const addition = `${additions.join('\n')}\n`;
        try { await fsp.appendFile(target, addition, { mode: 0o600 }); }
        catch (error) { this.copyHashes.delete(session.name); this.transcriptProofs?.delete(target); throw error; }
        for (const hash of fresh.keys()) kept.hashes.add(hash);
        const after = await fsp.stat(target); kept.ino = after.ino; kept.size = after.size;
        if (proof && after.dev === keptStat.dev && after.ino === keptStat.ino && after.size === keptStat.size + Buffer.byteLength(addition)) {
          proof.revision = this.transcriptRevision(after);
          proof.completeEnd = null;
        } else this.transcriptProofs?.delete(target);
      }
      if (kept.ino !== undefined) this.copyHashes.set(session.name, kept);
    }
    const changed = session.transcript_path !== target || !current || current.path !== source || current.offset !== nextOffset || current.ino !== stat.ino;
    session.transcript_path = target;
    session.transcript_source = { path: source, offset: nextOffset, ino: stat.ino };
    if (changed || session.transcript_unsaved) {
      try { await this.persistSessions(); delete session.transcript_unsaved; }
      catch (error) { session.transcript_unsaved = true; throw error; }
    }
    return { offset: nextOffset, lines: additions };
  }
  transcriptRevision(stat) {
    return `${stat.dev}:${stat.ino}:${stat.birthtimeMs}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
  }
  transcriptProof(file, stat) {
    this.transcriptProofs ??= new Map();
    const revision = this.transcriptRevision(stat);
    let proof = this.transcriptProofs.get(file);
    if (!proof || proof.revision !== revision) {
      proof = { gen: crypto.randomUUID(), revision, ends: new Set(), completeEnd: null };
    }
    this.transcriptProofs.delete(file);
    this.transcriptProofs.set(file, proof);
    if (this.transcriptProofs.size > MAX_TRANSCRIPT_PROOFS) this.transcriptProofs.delete(this.transcriptProofs.keys().next().value);
    return proof;
  }
  async readTranscript(file, offset, known, tail = false) {
    if (!file) return { offset: 0, data: '', ...(tail ? { start: 0 } : {}) };
    let handle;
    try { handle = await fsp.open(file, 'r'); } catch (error) { if (error.code === 'ENOENT') { this.transcriptProofs?.delete(file); return null; } throw error; }
    try {
      const stat = await handle.stat(); const proof = this.transcriptProof(file, stat); const { gen } = proof; const end = stat.size;
      const split = typeof known === 'string' ? known.lastIndexOf(':') : -1;
      const valid = split > 0 && /^(0|[1-9]\d*)$/.test(known.slice(split + 1));
      const currentEnd = tail ? proof.completeEnd : end;
      if (valid && known === `${gen}:${currentEnd}`) return { unchanged: true, gen, end: currentEnd };
      const requested = Number(offset);
      const start = tail && proof.ends.has(requested) && requested <= end && valid && known === `${gen}:${requested}` ? requested : 0;
      // Legacy clients retain their slicing semantics. Tail clients get a full
      // replacement whenever their splice cannot be proven.
      const readStart = tail ? start : 0;
      const buffer = Buffer.alloc(end - readStart); let read = 0;
      while (read < buffer.length) { const result = await handle.read(buffer, read, buffer.length - read, readStart + read); if (!result.bytesRead) throw new Error('transcript truncated during read'); read += result.bytesRead; }
      const after = await handle.stat();
      if (this.transcriptRevision(after) !== this.transcriptRevision(stat)) { this.transcriptProofs.delete(file); throw new Error('transcript changed during read'); }
      // A forgotten session has no copier to repair an interrupted final record.
      const complete = buffer.length && buffer[buffer.length - 1] !== 10
        ? buffer.subarray(0, buffer.lastIndexOf(10) + 1)
        : buffer;
      const completeEnd = start + complete.length;
      proof.completeEnd = completeEnd;
      // A complete legacy read may bootstrap a viewer that opts into tails on
      // the next request. A legacy end pointing inside a fragment cannot.
      if (tail || completeEnd === end) {
        if (proof.ends.size >= MAX_TRANSCRIPT_ENDS && !proof.ends.has(completeEnd)) proof.ends.delete(proof.ends.values().next().value);
        proof.ends.add(completeEnd);
      }
      if (!tail) return { offset: end, data: buffer.subarray(Number(offset)).toString('utf8'), gen, end };
      return { offset: completeEnd, data: complete.toString('utf8'), gen, end: completeEnd, start };
    } finally { await handle.close(); }
  }
  async transcript(name, offset = 0, known, tail = false) {
    let session;
    try { session = this.managed(name); } catch (error) {
      // Forgotten archived sessions have no copier, but retain their transcript.
      const thread = /^wc-([A-Za-z0-9]+)-[a-z]/.exec(safeName(name, 'session name'))?.[1];
      const kept = thread && await this.readTranscript(path.join(this.stateDir, 'transcripts', thread, `${name}.jsonl`), offset, known, tail);
      if (!kept) throw error;
      return kept;
    }
    if (!session.source_transcript && !session.end_reason) { if (adapters[session.cli]?.bindTranscript) await this.bindTranscript(session); else session.source_transcript = await adapters[session.cli]?.findTranscript(session, session.account_dir); }
    return this.copyTranscript(session, session.source_transcript, async () => await this.readTranscript(session.transcript_path, offset, known, tail) || { offset: 0, data: '', ...(tail ? { start: 0 } : {}) });
  }
}
module.exports = { TranscriptsMethods, COPY_HASHES_IDLE_MS, MAX_TRANSCRIPT_PROOFS, MAX_TRANSCRIPT_ENDS };
