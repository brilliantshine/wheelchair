'use strict';
const leadInput = require('../lead-input');
const { adapters } = require('./adapters');
const connectors = require('../../../connectors');
const { invalidateManagedTurn } = require('../managed-turns');
const crypto = require('node:crypto');

class CompactionMethods {
  clearCompactionInput(name, expectedStartedAt = null) {
    const session = this.sessions?.[name];
    if (expectedStartedAt !== null && session?.compacting?.started_at !== expectedStartedAt) return false;
    const record = session?.compacting;
    const writable = () => {
      if (!session || !record) return false;
      try { this.assertSuccessionInput(session); } catch { return false; }
      const live = this.liveTmux();
      const sameBinding = Object.hasOwn(record, 'takeover_stamp')
        ? record.session_instance === (session.session_instance ?? null) && record.pane_generation === (session.pane_generation || 1)
          && record.takeover_stamp === JSON.stringify(session.typing_takeover ?? null)
        : !session.typing_takeover;
      return this.sessions?.[name] === session && session.compacting === record && session.status === 'ready' && !session.end_reason
        && live?.has(name) && sameBinding && !this.typing.isActive(session) && !this.archiveInputClosed(session.thread_id)
        && !leadInput.hasUnsettledLeadInput(session);
    };
    if (!writable()) return false;
    this.tmux(['send-keys', '-t', name, 'Escape']);
    if (!writable()) return false;
    this.tmux(['send-keys', '-t', name, 'C-u']);
    return true;
  }
  stopCompactionWatcher(name) {
    const watcher = this.compactionWatchers?.get(name);
    if (watcher) { clearTimeout(watcher.timer); this.compactionWatchers.delete(name); }
  }
  async finishCompaction(session, ok, error, { wait = true } = {}) {
    this.stopCompactionWatcher(session.name);
    session.compacting = null;
    session.context_tokens = adapters[session.cli].contextTokens(session);
    await this.persistSessions();
    const event = { type: 'compact-ended', session: session.name, thread_id: session.thread_id, ok, ...(error ? { error } : {}), context_tokens: session.context_tokens };
    if (wait) await this.emitEvent(event);
    else setImmediate(() => this.emitEvent(event).catch(err => this.log(err)));
  }
  async recoverCompactions() {
    const live = this.liveTmux();
    for (const session of Object.values(this.sessions)) {
      if (!session.compacting) continue;
      if (session.status === 'ready' && (!live || live.has(session.name))) this.watchCompaction(session.name);
      else await this.finishCompaction(session, false, 'session ended during compaction');
    }
  }
  watchCompaction(name) {
    this.compactionWatchers ||= new Map();
    if (this.compactionWatchers.has(name)) return;
    const watcher = {}; this.compactionWatchers.set(name, watcher);
    const poll = async () => {
      if (this.compactionWatchers.get(name) !== watcher) return;
      const session = this.sessions[name];
      if (!session?.compacting) { this.stopCompactionWatcher(name); return; }
      const adapter = adapters[session.cli], live = this.liveTmux();
      if (session.status === 'stopped' || (live && !live.has(name))) { await this.finishCompaction(session, false, 'session ended during compaction'); return; }
      let pane, ready = false, state = 'running';
      try { pane = this.pane(name); ready = adapter.compactReady(session, pane); state = adapter.compactState(session, pane, { transcriptSize: session.compacting.baseline_size }); } catch { /* keep the guard until the pane can be checked */ }
      if (!session.compacting.cancelling && state === 'done') { await this.finishCompaction(session, true); return; }
      const startedAt = session.compacting.started_at;
      if (!session.compacting.cancelling && (state === 'failed' || Date.now() - session.compacting.started_at >= (this.compactTimeoutMs ?? 90000))) {
        await this.withSessionLock(name, async () => {
          const cur = this.sessions[name];
          if (!cur?.compacting || cur.compacting.started_at !== startedAt) return;
          cur.compacting.cancelling = true;
          cur.compacting.error ||= state === 'failed' ? 'compaction failed' : 'compaction timed out';
          await this.persistSessions();
          if (!ready) this.clearCompactionInput(name, startedAt);
        });
      }
      if (session.compacting.cancelling && ready) { await this.finishCompaction(session, false, session.compacting.error || 'compaction failed'); return; }
      if (this.compactionWatchers.get(name) === watcher) { watcher.timer = setTimeout(() => poll().catch(error => this.log(error)), this.compactPollMs ?? 500); watcher.timer.unref(); }
    };
    poll().catch(error => { this.stopCompactionWatcher(name); this.log(error); });
  }
  async compact(name) {
    const session = this.managed(name), adapter = adapters[session.cli];
    if (session.transport === 'native') throw Object.assign(new Error('terminal compaction unavailable for native sessions'), { status: 409 });
    const generation = session.pane_generation || 1, instance = session.session_instance ?? null, takeover = JSON.stringify(session.typing_takeover ?? null);
    const check = () => {
      this.typing.assertUnattended(session);
      this.assertSuccessionInput(session);
      if (this.archiveInputClosed(session.thread_id)) throw Object.assign(new Error('thread is archiving'), { status: 409 });
      const live = this.liveTmux();
      if (session.compacting) throw Object.assign(new Error('session is compacting'), { status: 409 });
      if (leadInput.hasUnsettledLeadInput(session)) throw Object.assign(new Error('lead input or turn completion is unsettled'), { status: 409 });
      if (this.sessions[name] !== session || (session.session_instance ?? null) !== instance || (session.pane_generation || 1) !== generation || !live || !live.has(name) || session.status !== 'ready' || session.end_reason || session.turn_active || this.submitting.has(name) || !connectors.manifest(session.cli)?.capabilities.runtimeCompact)
        throw Object.assign(new Error('session is not ready for compaction'), { status: 409 });
    };
    check();
    const deadline = Date.now() + (this.compactIdleWaitMs ?? 5000);
    while (!adapter.compactReady(session, this.pane(name))) {
      if (Date.now() >= deadline) throw Object.assign(new Error('session is not idle'), { status: 409 });
      await new Promise(resolve => setTimeout(resolve, Math.min(100, Math.max(0, deadline - Date.now())))); check();
    }
    let baseline, record, entered = false;
    await this.withSessionLock(name, async () => {
      check();
      if (JSON.stringify(session.typing_takeover ?? null) !== takeover || !adapter.compactReady(session, this.pane(name))) throw Object.assign(new Error('session is not idle'), { status: 409 });
      baseline = adapter.submitBaseline(session, this.pane(name));
      invalidateManagedTurn(session, 'compact');
      record = session.compacting = { started_at: Date.now(), baseline_size: baseline.transcriptSize, cancelling: false, error: null, takeover_stamp: takeover, session_instance: instance, pane_generation: generation };
      await this.persistSessions();
    });
    const active = () => this.sessions[name] === session && session.compacting === record && !record.cancelling && (session.session_instance ?? null) === instance && (session.pane_generation || 1) === generation && session.status === 'ready' && !session.end_reason && !this.archiveFenced(session.thread_id);
    const writable = () => {
      try { this.assertSuccessionInput(session); } catch { return false; }
      return active() && !this.archiveInputClosed(session.thread_id) && Boolean(this.liveTmux()?.has(name)) &&
        !this.submitting.has(name) && !leadInput.hasUnsettledLeadInput(session) && !this.typing.isActive(session) && JSON.stringify(session.typing_takeover ?? null) === takeover;
    };
    let verdict = 'dropped';
    try {
      for (let attempt = 0; attempt <= (this.submitMaxRetries ?? 2); attempt++) {
        const wrote = await this.withSessionLock(name, async () => {
          if (!writable()) return false;
          if (attempt === 0 || verdict === 'dropped') {
            const buffer = `wc-${crypto.randomUUID()}`;
            if (!this.tmux(['load-buffer', '-b', buffer, '-'], { input: adapter.compactCommand() }).ok) throw new Error('load failed');
            if (!writable()) { this.tmux(['delete-buffer', '-b', buffer]); return false; }
            if (!this.tmux(['paste-buffer', '-p', '-d', '-b', buffer, '-t', name]).ok) { this.tmux(['delete-buffer', '-b', buffer]); throw new Error('paste failed'); }
            if ((this.pasteSettleMs ?? 50) > 0) await new Promise(resolve => setTimeout(resolve, this.pasteSettleMs ?? 50));
          }
          if (!writable()) return false;
          if (!this.tmux(['send-keys', '-t', name, 'Enter']).ok) throw new Error('enter failed');
          entered = true; return true;
        });
        if (!wrote) { if (active()) this.watchCompaction(name); return { ok: true }; }
        const until = Date.now() + (this.submitVerifyTimeoutMs ?? 1000);
        do {
          if (!active()) return { ok: true };
          verdict = await adapter.compactAccepted(session, this.pane(name), baseline);
          if (verdict === 'accepted') break;
          if (Date.now() < until) await new Promise(resolve => setTimeout(resolve, Math.min(this.submitVerifyPollMs ?? 100, Math.max(0, until - Date.now()))));
        } while (Date.now() < until);
        if (verdict === 'accepted' || verdict === 'inconclusive') { if (active()) this.watchCompaction(name); return { ok: true }; }
      }
    } catch { if (!active()) return { ok: true }; if (entered) { this.watchCompaction(name); return { ok: true }; } }
    await this.withSessionLock(name, async () => {
      if (!writable()) { if (active()) this.watchCompaction(name); return; }
      this.clearCompactionInput(name, record.started_at); session.compacting = null; await this.persistSessions();
    });
    if (session.compacting === record) return { ok: true };
    throw Object.assign(new Error('session did not accept compaction command'), { status: 503 });
  }
}
module.exports = { CompactionMethods };
