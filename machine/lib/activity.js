'use strict';

const fs = require('node:fs/promises');
const crypto = require('node:crypto');

// A tracker is deliberately process-local: after restart a full quiet window is required.
class ActivityTracker {
  constructor({ sampleMs = 10000, idleMs = 300000 } = {}) {
    this.sampleMs = sampleMs; this.idleMs = idleMs; this.states = new Map(); this.shortEnded = new Set();
  }
  input(name, now = Date.now()) {
    this.shortEnded.delete(name);
    const state = this.states.get(name);
    if (state) { state.lastActivity = now; state.lastVerdict = null; state.suppress = false; state.inputVersion++; }
  }
  ended(name) {
    const state = this.states.get(name);
    if (!state) this.shortEnded.add(name);
    else if (state.lastVerdict === null) state.suppress = true;
  }
  delete(name) { this.states.delete(name); this.shortEnded.delete(name); }
  async sample(session, adapter, pane, now = Date.now()) {
    let s = this.states.get(session.name);
    if (!s || s.session !== session || s.generation !== session.pane_generation) {
      s = { session, generation: session.pane_generation, lastActivity: now, lastSample: -Infinity, lastVerdict: null, inputVersion: 0, path: null, lookupAt: -Infinity, log: null, hash: null, suppress: this.shortEnded.delete(session.name) };
      this.states.set(session.name, s);
    }
    if (now - s.lastSample < this.sampleMs) return null;
    s.lastSample = now;
    const version = s.inputVersion;
    let file = session.source_transcript || s.path;
    if (!session.source_transcript && now - s.lookupAt >= 60000) {
      s.lookupAt = now;
      try { file = await adapter?.findTranscript?.(session, session.account_dir) || null; } catch { file = null; }
      s.path = file;
    }
    let log = null;
    if (file) { try { const stat = await fs.stat(file); if (stat.isFile()) log = { file, dev: stat.dev, ino: stat.ino, size: stat.size }; } catch {} }
    if (s.inputVersion !== version || this.states.get(session.name) !== s) return null;
    const hash = typeof pane === 'string' ? crypto.createHash('sha256').update(pane.replace(/\d+/g, '#')).digest('hex') : null;
    let obs = null;
    if (typeof adapter?.observeTerminalState === 'function') { try { obs = await adapter.observeTerminalState(session, pane); } catch {} }
    if (s.inputVersion !== version || this.states.get(session.name) !== s) return null;
    const working = obs?.run?.active === true;
    const changed = (s.hash !== null && s.hash !== hash) || (log && ((s.log && (log.file !== s.log.file || log.dev !== s.log.dev || log.ino !== s.log.ino || log.size > s.log.size)) || (!s.log && s.hash !== null)));
    s.hash = hash; s.log = log;
    if (changed || working) { s.lastActivity = now; s.lastVerdict = null; s.suppress = false; }
    if (working || s.suppress || now - s.lastActivity < this.idleMs || (s.lastVerdict !== null && now - s.lastVerdict < this.idleMs)) return null;
    let reason = null;
    if (typeof adapter?.observeTerminalState === 'function') {
      if (obs?.focus === 'prompt' || obs?.focus === 'modal' || obs?.prompt?.recognized) reason = 'prompt';
      else if (obs?.focus === 'composer' && obs?.composer?.found && obs.composer.focused && obs.composer.empty === false) reason = 'draft';
      else if (!(obs?.focus === 'composer' && obs?.composer?.found && obs.composer.focused && obs.composer.empty === true)) reason = 'unknown';
    } else if (typeof pane !== 'string') reason = 'unknown';
    return { state: s, version, now, idleSince: s.lastActivity, reason };
  }
  commit(result) { result.state.lastVerdict = result.now; }
}
module.exports = { ActivityTracker };
