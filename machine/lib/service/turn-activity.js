'use strict';
const path = require('node:path');
const { adapters, defaultAccount } = require('./adapters');
const connectors = require('../../../connectors');
const { closeDiscovery, pollSource: pollInternalAgentSource } = require('../internal-agent-files');
const fsp = require('node:fs/promises');
const { isSessionEnrolled } = require('../lead-terminal');
const leadInput = require('../lead-input');

class TurnActivityMethods {
  // The thread an aside start belongs to: the hub's `thread_id`, else the checkout it runs in
  // (a session worktree or the thread's handoff checkout). Both must agree when both are known.
  asideScope(input) {
    if (!input || typeof input !== 'object') return null;
    const given = typeof input.thread_id === 'string' && input.thread_id ? input.thread_id : null;
    let derived = null;
    if (typeof input.cwd === 'string' && path.isAbsolute(input.cwd)) {
      const cwd = path.resolve(input.cwd);
      const inside = root => typeof root === 'string' && root && (cwd === path.resolve(root) || cwd.startsWith(path.resolve(root) + path.sep));
      for (const session of Object.values(this.sessions)) {
        if (session.thread_id && [session.worktree, ...Object.values(session.repos || {}).map(member => member.worktree)].some(inside)) { derived = session.thread_id; break; }
      }
      if (!derived) {
        const rest = path.relative(path.join(this.stateDir, 'worktrees'), cwd).split(path.sep);
        if (rest.length >= 3 && rest[1] === 'wc' && !rest[0].startsWith('..') && /^[A-Za-z0-9._-]+$/.test(rest[2])) derived = rest[2];
      }
    }
    if (given && derived && given !== derived) throw Object.assign(new Error('thread_id does not match the turn\'s checkout'), { status: 400 });
    return given || derived;
  }
  async bindTranscript(session) { return adapters[session.cli].bindTranscript.call(this, session); }
  async pollTurns() {
    for (const session of Object.values(this.sessions)) if (connectors.manifest(session.cli)?.stopWhenEnded && session.end_reason && session.status !== 'stopped') await this.stopFatal(session);
    for (const manifest of connectors.list()) if (adapters[manifest.cli].turnPoller) await adapters[manifest.cli].turnPoller.call(this, manifest.cli);
  }
  async pollSteps(live = this.liveTmux()) {
    if (!live) return;
    await Promise.all(Object.values(this.sessions).filter(s => connectors.manifest(s.cli)?.capabilities.steps && s.status !== 'switching' && adapters[s.cli].stepsReady(s) && live.has(s.name)).map(s => this.readSteps(s)));
  }
  async pollInternalAgents(live = this.liveTmux()) {
    if (!live || this.internalAgentPolling) return;
    this.internalAgentPolling = true;
    try {
      for (const [name, watcher] of this.internalAgentWatchers) {
        if (live.has(name)) continue;
        this.internalAgentWatchers.delete(name);
        await closeDiscovery(watcher);
      }
      let changed = false;
      let spooled = false;
      for (const session of Object.values(this.sessions)) {
        const sourceFor = adapters[session.cli]?.internalAgentSource;
        if (!sourceFor || !session.token || session.status === 'switching' || !live.has(session.name)) continue;
        const source = sourceFor(session);
        if (!source && !session.internal_agent_files) continue;
        const watcher = this.internalAgentWatchers.get(session.name) || {};
        this.internalAgentWatchers.set(session.name, watcher);
        const previous = session.internal_agent_files;
        try {
          const next = await pollInternalAgentSource(source, previous, watcher, async payload => {
            await this.spool('events', { type: 'internal_agent', payload, session: session.name, thread_id: session.thread_id, prepared: true });
            spooled = true;
          });
          if (next !== previous) { session.internal_agent_files = next; changed = true; }
        } catch (error) { this.log(error); }
      }
      if (changed) await this.persistSessions();
      if (spooled) await this.drainSpool('events');
    } finally {
      this.internalAgentPolling = false;
    }
  }
  async readSteps(session, { spoolOnly = false, flush = false, deferPersist = false, sourceEnd = null } = {}) {
    const previous = this.stepReads.get(session.name) || Promise.resolve();
    const reading = previous.catch(() => {}).then(async () => {
      if (!adapters[session.cli].stepsReady(session)) return;
      const file = session.source_transcript || await adapters[session.cli].findTranscript(session, session.account_dir);
      if (!file) return;
      session.source_transcript = file;
      let handle;
      try {
        handle = await fsp.open(file, 'r');
      } catch (error) { if (error.code === 'ENOENT') return; throw error; }
      try {
        const fileSize = (await handle.stat()).size;
        const size = sourceEnd === null ? fileSize : Math.min(fileSize, sourceEnd);
        let start = session.steps_offset || 0;
        if (fileSize < start) { start = 0; session.steps_offset = 0; session.steps_state = {}; }
        while (start < size) {
          const length = Math.min(size - start, this.codexStepChunkSize);
          const data = Buffer.alloc(length);
          const { bytesRead } = await handle.read(data, 0, length, start);
          if (!bytesRead) break;
          const end = data.subarray(0, bytesRead).lastIndexOf(10);
          const state = JSON.parse(JSON.stringify(session.steps_state || {}));
          if (end < 0) {
            if (bytesRead === this.codexStepChunkSize) {
              session.steps_offset = start + bytesRead;
              if (!deferPersist) await this.persistSessions();
            } else break; // Leave an incomplete trailing line for the next read.
          } else {
            const complete = data.subarray(0, end + 1);
            const events = adapters[session.cli].readSteps(state, complete.toString('utf8').split('\n'), { cwd: session.worktree });
            for (const event of events) await this.spool('events', { ...event, session: session.name, thread_id: session.thread_id, prepared: true });
            session.steps_offset = start + end + 1; session.steps_state = state;
            if (!deferPersist) await this.persistSessions();
          }
          start = session.steps_offset;
          if (!flush) break;
        }
      } finally { await handle.close(); }
    });
    this.stepReads.set(session.name, reading);
    try { await reading; } finally { if (this.stepReads.get(session.name) === reading) this.stepReads.delete(session.name); }
    if (!spoolOnly) await this.drainSpool('events');
  }
  async readActivitySample(current) {
    const { name } = current;
    const generation = current.pane_generation;
    const ready = () => this.sessions[name] === current && current.pane_generation === generation
      && current.status === 'ready' && !current.end_reason && current.transport !== 'native';
    const canVerdict = () => ready() && !current.compacting && !this.submitting?.has(name);
    const now = Date.now();
    if (!ready() || !this.activity.due(current, now)) return null;
    const adapter = adapters[current.cli];
    let pane = null; try { pane = this.pane(name); } catch {}
    const idleEligible = canVerdict();
    const sample = await this.activity.observe(current, adapter, pane, now, ready);
    return sample && idleEligible && canVerdict() ? { current, generation, canVerdict, adapter, pane, sample } : null;
  }
  async sampleActivity(session) {
    await this.finishActivitySample(await this.readActivitySample(session));
  }
  async finishActivitySample(observation) {
    if (!observation) return;
    const { current, generation, canVerdict, adapter, pane, sample } = observation;
    const stillValid = () => canVerdict() && this.activity.validSample(sample);
    if (!stillValid()) return;
    await this.withSessionLock(current.name, () => this.withHookLock(current.name, async () => {
      if (!stillValid()) return;
      const result = this.activity.verdict(sample);
      if (!result) return;
      let freshPane = null; try { freshPane = this.pane(current.name); } catch { this.activity.paneUnavailable(current); }
      if (freshPane?.replace(/\d+/g, '#') !== pane?.replace(/\d+/g, '#')) { this.activity.input(current.name); return; }
      if (!stillValid()) return;
      if (result.reason === 'model_picker') {
        if (await this.dismissSafeOverlay(current) || !stillValid()) return;
      }
      if (!result.reason && isSessionEnrolled(current)) {
        await this.prepareOfflineHooksForSession(current.name);
        if (!stillValid()) return;
        await leadInput.revisitPendingCandidates(this, current, { adapter });
        if (!stillValid()) return;
        for (const receipt of Object.values(current.lead_input?.receipts || {})) {
          if (receipt?.disposition !== 'accepted' || receipt.completion || receipt.no_completion_due || receipt.turn_id === null || receipt.turn_id === undefined) continue;
          const turnId = receipt.turn_id;
          if (leadInput.hasApplicablePendingCandidate(current, turnId) || leadInput.preparedGenuineCompletion(current, turnId)) continue;
          const sourceEvidence = await this.buildImplicitSourceEvidence(current, turnId, adapter);
          if (!stillValid()) return;
          const completionEvent = {
            type: 'turn-ended',
            turn_id: turnId,
            source_id: `idle-backstop:${receipt.id}`,
            implicit: true,
            ...(sourceEvidence.provider_ids.conversation_id ? { conversation_id: sourceEvidence.provider_ids.conversation_id } : {}),
            source_evidence: sourceEvidence,
          };
          const completion = await this.hook(current.name, completionEvent, { spooled: true, lockHeld: true, stableIdleTurnId: turnId });
          if (completion?.ok && completion.event) await this.spool('events', completion.event);
        }
      }
      if (!stillValid()) return;
      const first = result.state.lastVerdict === null;
      const contextTokens = result.reason ? null : adapter?.contextTokens?.(current);
      await this.spool('events', {
        type: result.reason ? 'idle-blocked' : 'idle',
        session: current.name,
        thread_id: current.thread_id,
        pane_generation: generation || 1,
        idle_since: new Date(result.idleSince).toISOString(),
        sampled_at: new Date(result.now).toISOString(),
        ...(Number.isInteger(contextTokens) ? { context_tokens: contextTokens } : {}),
        ...(result.reason ? { reason: result.reason } : {}),
        prepared: true,
      });
      this.activity.commit(result);
      if (first && stillValid()) { current.turn_active = false; current.idle_backstop = { at: result.now, submitted_since: false }; }
    }));
  }
  async buildImplicitSourceEvidence(session, turnId, adapter) {
    let transcriptPath = session.source_transcript;
    if (!transcriptPath) {
      try { transcriptPath = await adapter?.findTranscript?.(session, session.account_dir); } catch {}
    }
    let transcriptMeta = null;
    if (transcriptPath) {
      let file;
      try {
        file = await fsp.open(transcriptPath, 'r');
        const stat = await file.stat();
        if (stat.isFile()) {
          // A single unfinished JSONL row can span many blocks. Scan backwards
          // from the same inode we statted, keeping only one block in memory.
          const block = Buffer.allocUnsafe(Math.min(stat.size, 64 * 1024));
          let completeOffset = 0;
          for (let end = stat.size; end > 0;) {
            const start = Math.max(0, end - block.length);
            const { bytesRead } = await file.read(block, 0, end - start, start);
            if (bytesRead !== end - start) throw new Error('transcript changed during read');
            const newline = block.subarray(0, bytesRead).lastIndexOf(0x0a);
            if (newline >= 0) { completeOffset = start + newline + 1; break; }
            end = start;
          }
          const matchingRec = Object.values(session.lead_input?.receipts || {}).find(
            r => r && (turnId ? String(r.turn_id) === String(turnId) : (r.disposition === 'accepted' && r.turn_state !== 'ended'))
          );
          transcriptMeta = {
            path: transcriptPath,
            dev: stat.dev,
            ino: stat.ino,
            complete_offset: completeOffset,
            ...(Number.isInteger(matchingRec?.transcript_record?.offset) ? { last_user_offset: matchingRec.transcript_record.offset } : {}),
            ...(matchingRec?.transcript_record?.uuid ? { last_user_uuid: matchingRec.transcript_record.uuid } : {}),
          };
        }
      } catch {} finally { await file?.close().catch(() => {}); }
    }
    return {
      observed_at: new Date().toISOString(),
      provider: session.cli,
      session: session.name,
      session_instance: session.session_instance,
      account: session.account || defaultAccount(session.cli),
      pane_generation: session.pane_generation || 1,
      provider_ids: {
        ...(session.cli_session_id ? { cli_session_id: session.cli_session_id } : {}),
        ...(session.agy_conversation_id ? { conversation_id: session.agy_conversation_id } : {}),
        ...(turnId ? { turn_id: turnId } : {}),
      },
      ...(transcriptMeta ? { transcript: transcriptMeta } : {}),
    };
  }
  async reconcileEnrolledInterrupt(name) {
    let implicitToEmit = null;
    await this.withSessionLock(name, () => this.withHookLock(name, async () => {
      const current = this.sessions[name];
      const intent = current?.lead_terminal?.active_interrupt;
      if (!current || !intent || !['sent', 'persisted'].includes(intent.status)) return;
      const adapter = adapters[current.cli];
      const sourceEvidence = await this.buildImplicitSourceEvidence(current, intent.turn_id, adapter);
      await this.prepareOfflineHooksForSession(name);
      await leadInput.revisitPendingCandidates(this, current, { adapter });
      if (!['sent', 'persisted'].includes(intent.status)) return;
      if (leadInput.hasApplicablePendingCandidate(current, intent.turn_id)) return;
      const genuine = leadInput.preparedGenuineCompletion(current, intent.turn_id);
      if (genuine) {
        await this.leadTerminal.reconcileInterruptionLocked(current, { kind: 'provider_interrupted', turn_id: intent.turn_id });
        return;
      }
      let pane = null;
      try { pane = this.pane(name); } catch {}
      if (typeof adapter?.leadInputTurn === 'function' && pane !== null) {
        const turn = await adapter.leadInputTurn(current, pane, { ...leadInput.buildAdapterState(current.lead_input || {}, { turn_id: intent.turn_id }), include_successor_offset: true });
        if (turn?.turn_state === 'ended' && (!intent.turn_id || String(turn.turn_id) === String(intent.turn_id))) {
          const targetTurnId = intent.turn_id || turn.turn_id;
          const sourceId = `interrupt-idle:${intent.intent_id}`;
          const alreadyStaged = current.lead_input?.pending_candidates?.[sourceId];
          let prepRes = null;
          if (alreadyStaged) {
            await leadInput.revisitPendingCandidates(this, current, { adapter });
            const prepared = current.lead_input?.prepared_completions?.[sourceId];
            if (prepared?.event) prepRes = { ok: true, event: prepared.event };
          } else {
            if (sourceEvidence.transcript && Number.isInteger(turn.successor_offset) && turn.successor_offset <= sourceEvidence.transcript.complete_offset) {
              sourceEvidence.transcript.complete_offset = turn.successor_offset;
            }
            const ev = {
              type: 'turn-ended',
              turn_id: targetTurnId,
              source_id: sourceId,
              implicit: true,
              ...(turn.interrupted ? { interrupted: true } : {}),
              source_evidence: sourceEvidence,
            };
            prepRes = await this.hook(name, ev, { spooled: true, receivedAt: new Date().toISOString(), deliveryId: sourceId, lockHeld: true });
          }
          if (prepRes?.ok && prepRes.event) {
            implicitToEmit = prepRes.event;
            await this.leadTerminal.reconcileInterruptionLocked(current, {
              kind: turn.interrupted ? 'provider_interrupted' : 'idle_confirmed',
              turn_id: targetTurnId,
            });
          }
        } else if (turn?.turn_state === 'active' && turn.turn_id && intent.turn_id && String(turn.turn_id) !== String(intent.turn_id)) {
          const attributedRec = Object.values(current.lead_input?.receipts || {}).find(r => r && String(r.turn_id) === String(turn.turn_id));
          if (attributedRec || turn.queued_input_id) {
            await this.leadTerminal.reconcileInterruptionLocked(current, {
              kind: 'successor_started',
              predecessor_turn_id: intent.turn_id,
              successor_turn_id: turn.turn_id,
              successor_receipt_id: attributedRec?.id || null,
              queued_input_id: turn.queued_input_id || null,
            });
          }
        }
      }
    }));
    if (implicitToEmit) await this.emitEvent(implicitToEmit);
  }
}
module.exports = { TurnActivityMethods };
