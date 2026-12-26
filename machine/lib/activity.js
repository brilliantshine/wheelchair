'use strict';

const fs = require('node:fs/promises');
const crypto = require('node:crypto');

function screenHash(pane) {
  return typeof pane === 'string' ? crypto.createHash('sha256').update(pane.replace(/\d+/g, '#')).digest('hex') : null;
}

// A tracker is deliberately process-local: after restart a full quiet window is required.
class ActivityTracker {
  constructor({ sampleMs = 10000, idleMs = 300000, settleMs = 200,
    schedule = (fn, delay) => setTimeout(fn, delay).unref() } = {}) {
    this.settleMs = settleMs;
    this.schedule = schedule;
    this.sampleMs = sampleMs; this.idleMs = idleMs; this.states = new Map();
  }
  input(name, now = Date.now()) {
    const state = this.states.get(name);
    if (state) { state.lastActivity = now; state.lastVerdict = null; state.inputVersion++; }
  }
  delete(name) { this.states.delete(name); }
  current(session) {
    const s = this.states.get(session.name);
    return s?.session === session && s.generation === session.pane_generation ? s : null;
  }
  evidence(session, now = Date.now()) {
    const s = this.current(session);
    if (!s) return {};
    const { activityAt, observedAt } = s.evidence;
    return {
      ...(Number.isSafeInteger(activityAt) && observedAt !== null && now - observedAt <= 30000 ? { activity_at: activityAt } : {}),
      ...(Number.isSafeInteger(s.progressAt) ? { progress_at: s.progressAt } : {}),
    };
  }
  screen(evidence, hash, now) {
    if (hash === null) {
      evidence.activityAt = null;
      evidence.observedAt = null;
      evidence.hash = null;
      evidence.failureVersion++;
      return;
    }
    if (evidence.settlesAt !== null) {
      if (now < evidence.settlesAt) return;
      evidence.settlesAt = null;
    } else if (evidence.hash !== null && evidence.hash !== hash && evidence.activityAt !== null) {
      evidence.activityAt = Math.max(evidence.activityAt, now);
    }
    evidence.hash = hash;
  }
  beforeWrite(session, readPane) {
    const evidence = this.current(session)?.evidence;
    if (!evidence || (evidence.settlesAt !== null && Date.now() < evidence.settlesAt)) return;
    this.screen(evidence, screenHash(readPane()), Date.now());
    evidence.screenVersion++;
  }
  wrote(session, { person, readPane, isCurrent }, now = Date.now()) {
    const evidence = this.current(session)?.evidence;
    if (!evidence) return;
    if (person && evidence.activityAt !== null) evidence.activityAt = now;
    const write = ++evidence.writeVersion;
    evidence.screenVersion++;
    evidence.settlesAt = now + this.settleMs;
    // Rebase between retries even when each periodic sample lands during a redraw.
    this.schedule(() => {
      if (!isCurrent() || this.current(session)?.evidence !== evidence || evidence.writeVersion !== write || evidence.settlesAt === null) return;
      this.screen(evidence, screenHash(readPane()), Date.now());
      evidence.screenVersion++;
    }, this.settleMs);
  }
  // True when a sample is due, so the caller captures the pane only then.
  due(session, now = Date.now()) {
    const s = this.current(session);
    return !s || (!s.sampling && now - s.lastSample >= this.sampleMs);
  }
  paneUnavailable(session) {
    const s = this.current(session);
    if (!s) return;
    this.screen(s.evidence, null);
    s.progressAt = null;
    s.progressLog = null;
  }
  async observe(session, adapter, pane, now, isCurrent) {
    if (!this.due(session, now)) return null;
    let s = this.current(session);
    if (!s) {
      s = { session, generation: session.pane_generation, lastActivity: null, lastVerdict: null, inputVersion: 0, path: null, lookupAt: -Infinity, log: null, hash: null };
      s.evidence = { activityAt: null, observedAt: null, hash: null, settlesAt: null, screenVersion: 0, writeVersion: 0, failureVersion: 0, knownTranscript: false };
      this.states.set(session.name, s);
    }
    s.lastSample = now;
    s.sampling = true;
    try {
      return await this.readSample(s, adapter, pane, now, isCurrent);
    } finally {
      s.sampling = false;
    }
  }
  async readSample(s, adapter, pane, now, isCurrent) {
    const { session } = s;
    const valid = () => isCurrent() && this.current(session) === s;
    const version = s.inputVersion;
    const evidence = s.evidence;
    const hash = screenHash(pane);
    if (hash === null) this.paneUnavailable(session);
    const { screenVersion, failureVersion } = evidence;
    let file = session.source_transcript || s.path;
    if (!session.source_transcript && now - s.lookupAt >= 60000) {
      s.lookupAt = now;
      // Transcript discovery can bind connector state. Sample on a copy so
      // its caller can observe evidence without writing the session record.
      try { file = await adapter?.findTranscript?.({ ...session }, session.account_dir) || null; } catch { file = null; }
      if (!valid()) return null;
      file = s.path = session.source_transcript || file;
    }
    let log = null;
    if (file) { try { const stat = await fs.stat(file); if (stat.isFile()) log = { file, dev: stat.dev, ino: stat.ino, size: stat.size, mtime: Math.floor(stat.mtimeMs) }; } catch {} }
    if (!valid()) return null;
    let readable = Boolean(log);
    if (log) { try { await fs.access(file, fs.constants.R_OK); } catch { readable = false; } }
    if (!valid()) return null;
    let obs = null;
    if (typeof adapter?.observeTerminalState === 'function') { try { obs = await adapter.observeTerminalState(session, pane); } catch {} }
    if (!valid()) return null;
    const previousProgressLog = s.progressLog;
    const working = obs?.run?.active === true;
    const sameTranscript = log && previousProgressLog && previousProgressLog.file === log.file &&
      previousProgressLog.dev === log.dev && previousProgressLog.ino === log.ino;
    const growing = sameTranscript && log.size > previousProgressLog.size;
    evidence.knownTranscript ||= Boolean(file);
    if (evidence.knownTranscript && !readable) this.screen(evidence, null, now);
    else if (hash !== null && evidence.failureVersion === failureVersion) {
      if (evidence.screenVersion === screenVersion) this.screen(evidence, hash, now);
      evidence.observedAt = now;
      if (evidence.activityAt === null || working || growing) evidence.activityAt = Math.max(evidence.activityAt ?? now, now);
    }
    if (!readable || hash === null) { s.progressAt = null; s.progressLog = null; }
    else if (!sameTranscript || log.size < previousProgressLog.size) {
      const first = Math.min(now, log.mtime);
      s.progressAt = Number.isSafeInteger(first) && first >= 0 ? first : null;
    } else if (log.size > previousProgressLog.size) s.progressAt = now;
    if (readable && hash !== null) s.progressLog = log;
    return { state: s, version, now, hash, log, obs, working, hasObserver: typeof adapter?.observeTerminalState === 'function' };
  }
  verdict(sample) {
    const { state: s, version, now, hash, log, obs, working, hasObserver } = sample;
    if (!this.validSample(sample)) return null;
    s.lastActivity ??= now;
    const changed = (s.hash !== null && s.hash !== hash) || (log && ((s.log && (log.file !== s.log.file || log.dev !== s.log.dev || log.ino !== s.log.ino || log.size > s.log.size)) || (!s.log && s.hash !== null)));
    s.hash = hash; s.log = log;
    if (changed || working) { s.lastActivity = now; s.lastVerdict = null; }
    if (working || now - s.lastActivity < this.idleMs || (s.lastVerdict !== null && now - s.lastVerdict < this.idleMs)) return null;
    let reason = null;
    if (hasObserver) {
      if (obs?.overlay === 'model_picker' || obs?.prompt?.scope === 'model_picker') reason = 'model_picker';
      else if (obs?.focus === 'prompt' || obs?.focus === 'modal' || obs?.prompt?.recognized) reason = 'prompt';
      else if (obs?.focus === 'composer' && obs?.composer?.found && obs.composer.focused && obs.composer.empty === false) reason = 'draft';
      else if (!(obs?.focus === 'composer' && obs?.composer?.found && obs.composer.focused && obs.composer.empty === true)) reason = 'unknown';
    } else if (hash === null) reason = 'unknown';
    return { state: s, version, now, idleSince: s.lastActivity, reason };
  }
  validSample({ state, version, now }) {
    return this.current(state.session) === state && state.inputVersion === version && state.lastSample === now;
  }
  async sample(session, adapter, pane, now = Date.now()) {
    const observation = await this.observe(session, adapter, pane, now, () => true);
    return observation ? this.verdict(observation) : null;
  }
  commit(result) { if (this.validSample(result)) result.state.lastVerdict = result.now; }
}
module.exports = { ActivityTracker };
