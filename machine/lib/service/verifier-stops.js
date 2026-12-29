'use strict';
const { isTurnSuppressed } = require('../managed-turns');
const path = require('node:path');
const fsp = require('node:fs/promises');
const { readJson } = require('./files');
const { syncReportDirectory, sameLaunch, writeReportFile } = require('../verifier-report-lookup');
const { limitedUntil } = require('../limits');
const { isSafeEffort } = require('./adapters');
const { json } = require('./values');

class VerifierStopsMethods {
  verifierReportCandidate(current, adapter, event, { rawFile, deliveryId, stagedAt, receivedAt }) {
    if (event.type !== 'turn-ended' || event.structured_stop || event.prepared === true
        || !current.session_instance || event.session_instance !== current.session_instance
        || event.origin?.account !== current.account || event.origin?.generation !== (current.pane_generation || 1)
        || isTurnSuppressed(current, event)) return null;
    const evidence = event.source_evidence;
    if (evidence && (evidence.session !== current.name || evidence.session_instance !== current.session_instance
        || evidence.provider !== current.cli || evidence.account !== current.account
        || evidence.pane_generation !== (current.pane_generation || 1))) return null;
    const observedAt = Date.parse(evidence?.observed_at || event.observed_at || event.hook_timing?.bridge_started_at || receivedAt);
    const paneStartedAt = current.pane_started_ms ?? Date.parse(current.relaunched_at || current.created_at);
    if (!Number.isFinite(observedAt) || (Number.isFinite(paneStartedAt) && observedAt < paneStartedAt)
        || (Number.isFinite(stagedAt) && observedAt > stagedAt + 1000)) return null;
    const paneId = /^%\d+$/.test(evidence?.pane_id) ? evidence.pane_id : null;
    if (paneId) {
      const pane = this.tmux(['display-message', '-p', '-t', `=${current.name}`, '#{pane_id}']);
      if (pane.ok && pane.stdout.trim() && pane.stdout.trim() !== paneId) return null;
    }
    const source = adapter.originalTurnObservation(current, event);
    if (!source || (deliveryId && !/^[a-zA-Z0-9._-]{1,128}$/.test(deliveryId))) return null;
    return {
      rawFile, eventId: deliveryId, observedAt, stagedAt, paneId,
      sourceId: typeof event.source_id === 'string' ? event.source_id.slice(0, 256) : null,
      source: { ...source, observedAt, paneStartedAt: Number.isFinite(paneStartedAt) ? paneStartedAt : null },
    };
  }

  async verifierReportRawStops(current, adapter, incoming = null) {
    const dir = path.join(this.stateDir, 'spool', 'events');
    const files = await fsp.readdir(dir).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    const rows = [];
    for (const filename of files) {
      const match = /^(\d{13,15})-.*?([a-f0-9-]{36})\.json$/i.exec(filename);
      if (!match) continue;
      const payload = filename === incoming?.rawFile ? incoming.event : await readJson(path.join(dir, filename), null)
        .catch(error => { if (error instanceof SyntaxError) return null; throw error; });
      if (payload?.session !== current.name || payload.prepared === true) continue;
      const stagedAt = Number(match[1]);
      const candidate = this.verifierReportCandidate(current, adapter, payload, {
        rawFile: filename, deliveryId: payload.delivery_id || match[2], stagedAt,
        receivedAt: new Date(stagedAt).toISOString(),
      });
      if (!candidate) continue;
      const stat = await fsp.stat(path.join(dir, filename), { bigint: true }).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      if (stat) rows.push({ ...candidate, rawTime: stat.mtimeNs });
    }
    rows.sort((a, b) => a.stagedAt - b.stagedAt
      || (a.rawTime < b.rawTime ? -1 : a.rawTime > b.rawTime ? 1 : a.rawFile.localeCompare(b.rawFile)));
    return rows;
  }

  // Notify normally stages a raw row before its live POST. Match that receipt so the
  // direct request and offline replay share the filename's delivery ID.
  async stageRawEvent(current, event, candidate, rows) {
    const staged = candidate.sourceId && rows.find(row => row.sourceId === candidate.sourceId
      && row.source.turnId === candidate.source.turnId && row.source.sessionId === candidate.source.sessionId);
    if (staged) {
      // The bridge fsyncs the file before renaming. Persist its directory entry before acknowledgment.
      await syncReportDirectory(path.join(this.stateDir, 'spool', 'events'));
      return;
    }
    const { delivery_id: ignoredId, ...payload } = event;
    await this.spool('events', {
      ...payload, prepared: false, session: current.name, observed_at: new Date(candidate.observedAt).toISOString(),
    }, { durable: true });
  }

  async admitVerifierReportStop(current, adapter, binding, event, receipt) {
    const raw = receipt.receiptSource === 'raw-spool';
    if (!raw && receipt.receiptSource !== 'direct') return { ignored: true };
    if (this.archiveInputClosed(current.thread_id)) return raw ? { deferred: true } : { ignored: true };
    const paused = current.status === 'stopped' || current.end_reason || current.archived_pending || current.compacting || current.status === 'switching';
    if (paused && !raw) return { ignored: true };
    if (raw && !receipt.rawFile) return { ignored: true };
    const release = this.archiveConfirmed.enterAdmission(current.thread_id);
    try {
      let record = await this.verifierReports.reserve(current, binding, null);
      const original = record || await this.verifierReports.find(current.thread_id, binding);
      if (original && !sameLaunch(original, current)) {
        if (!raw || original.raw_file !== receipt.rawFile || original.event_id !== receipt.deliveryId
            || event.session_instance !== original.launch.instance || event.origin?.generation !== original.launch.generation
            || event.origin?.account !== original.launch.account || (event.source_id || null) !== original.source_id) return { ignored: true };
        // A later pane may not promote this Stop against its own state. Keep
        // the earlier reservation until its proof or unresolved notice relays.
        return await this.settlePausedVerifierStop(original);
      }
      if (record && !sameLaunch(record, current)) return { ignored: true };
      const originalRaw = raw && record?.event_id === receipt.deliveryId && record.raw_file === receipt.rawFile;
      if (paused && !originalRaw) return { ignored: true };
      const candidate = this.verifierReportCandidate(current, adapter, event, {
        ...receipt, stagedAt: receipt.spooledAt ?? Date.now(),
        receivedAt: raw && receipt.spooledAt !== null ? new Date(receipt.spooledAt).toISOString() : receipt.receivedAt,
      });
      const source = record?.source;
      const changed = originalRaw && candidate && source && (record.launch.pane_id !== candidate.paneId
        || record.source_id !== candidate.sourceId || record.observed_at !== candidate.observedAt
        || source.sessionId !== candidate.source.sessionId || source.turnId !== candidate.source.turnId
        || source.cwd !== candidate.source.cwd || source.accountDir !== candidate.source.accountDir
        || source.baseline !== candidate.source.baseline);
      if (!candidate || changed) {
        if (originalRaw && record.phase === 'reserved') {
          record.phase = 'invalid';
          await this.verifierReports.save(record);
        }
        return { ignored: true };
      }
      if (paused) return await this.settlePausedVerifierStop(record);
      if (record?.phase === 'invalid') {
        // A previous pass may have died between the durable invalidation and raw rejection.
        await this.rejectSpool('events', record.raw_file, 'original verifier Stop failed source verification');
      }
      if (!raw) {
        if (!record || ['reserved', 'exhausting', 'invalid'].includes(record.phase)) {
          const previous = await this.verifierReportRawStops(current, adapter);
          if (this.archiveInputClosed(current.thread_id)) return { ignored: true };
          await this.stageRawEvent(current, event, candidate, previous);
          if (!record || record.phase === 'invalid') {
            const rows = await this.verifierReportRawStops(current, adapter);
            if (this.archiveInputClosed(current.thread_id)) return { ignored: true };
            await this.verifierReports.reserve(current, binding, rows[0]);
          }
        }
        // A matching bridge may still own its staged file while a relay is in flight.
        return { deferred: true, drainEvents: true };
      }
      if (!record || record.phase === 'invalid') {
        const rows = await this.verifierReportRawStops(current, adapter, { event, rawFile: receipt.rawFile });
        if (this.archiveInputClosed(current.thread_id)) return { deferred: true };
        record = await this.verifierReports.reserve(current, binding, rows[0]);
      }
      if (!record || !sameLaunch(record, current) || this.archiveInputClosed(current.thread_id)) return { deferred: true };
      if (record.event_id !== receipt.deliveryId || record.raw_file !== receipt.rawFile) {
        return ['reserved', 'exhausting'].includes(record.phase) ? { deferred: true } : { ignored: true };
      }
      if (record.phase === 'unresolved' || record.phase === 'expired') return { consumed: true };
      if (record.phase === 'invalid') return { ignored: true };
      if (record.phase === 'reserved') {
        if (current.prompt_open) return { deferred: true };
        const result = await this.verifierReports.probe(record);
        if (this.archiveInputClosed(current.thread_id)) return { deferred: true };
        if (result.state === 'unresolved') {
          record.phase = 'invalid';
          await this.verifierReports.save(record);
          return { ignored: true };
        }
        if (result.proof) {
          const turnSeq = (current.turn_end_seq || 0) + 1;
          // Keep ordinary usage and model evidence at the original terminal offset.
          const view = { ...current, codex_thread_id: record.source.sessionId, source_transcript: record.source.file, protected_submit: null };
          const facts = await adapter.onTurnEnded(view, event, { sourceEnd: result.proof.end });
          if (this.archiveInputClosed(current.thread_id)) return { deferred: true };
          const reading = facts.reading && { ...facts.reading, account: current.account };
          if (reading) {
            if (reading.reached) reading.limited_until = limitedUntil(reading);
            delete reading.reached;
          }
          const modelEvidence = facts.model_evidence && {
            ...facts.model_evidence, account: current.account, generation: record.launch.generation,
            ...(isSafeEffort(current.effort) ? { launch_effort: current.effort } : {}),
          };
          record.usage_offset = view.usage_offset;
          record.completion = {
            type: 'turn-ended', thread_id: record.thread_id, session: record.session, prepared: true,
            session_instance: record.launch.instance, pane_generation: record.launch.generation, turn_end_seq: turnSeq,
            turn_id: record.source.turnId, delivery_id: record.event_id, report_lookup: { event_id: record.event_id }, binding: record.binding,
            ...(reading ? { reading } : {}), ...(modelEvidence ? { model_evidence: modelEvidence } : {}),
          };
          record.phase = 'completed';
          await this.verifierReports.save(record);
        } else {
          if (this.verifierReports.now() < record.retry_until) return { deferred: true };
          await this.verifierReports.prepareExhaustion(record, result.reason);
        }
      }
      if (record.phase === 'exhausting') {
        return await this.settlePausedVerifierStop(record);
      }
      if (this.archiveInputClosed(current.thread_id)) return { deferred: true };
      current.codex_thread_id = record.source.sessionId;
      current.source_transcript = record.source.file;
      current.turn_end_seq = Math.max(current.turn_end_seq || 0, record.completion.turn_end_seq);
      current.forwarded_turn_end_seq = Math.max(current.forwarded_turn_end_seq || 0, record.completion.turn_end_seq);
      current.turn_active = false;
      if (Number.isSafeInteger(record.usage_offset)) current.usage_offset = Math.max(current.usage_offset || 0, record.usage_offset);
      if (record.completion.reading) current.last_reading = record.completion.reading;
      const effort = record.completion.model_evidence?.source_effort;
      if (isSafeEffort(effort)) current.source_effort = effort;
      this.idleSince?.delete(current.name);
      await this.readSteps(current, { spoolOnly: true, flush: true, deferPersist: true, sourceEnd: record.proof.end });
      current.steps_state = { open: {}, yielded: null };
      await this.persistSessions();
      return { ok: true, event: record.completion };
    } catch (error) {
      error.retryVerifierReport = true;
      throw error;
    } finally { release(); }
  }

  async settlePausedVerifierStop(record) {
    if (this.archiveInputClosed(record.thread_id)) return { deferred: true };
    if (record.phase === 'invalid') return { ignored: true };
    if (record.phase === 'completed') return { ok: true, event: record.completion };
    if (record.phase === 'reserved') {
      if (this.verifierReports.now() < record.retry_until) return { deferred: true };
      await this.verifierReports.prepareExhaustion(record, 'Original verifier could not complete source recovery.');
    }
    if (record.phase === 'exhausting') {
      const dir = path.join(this.stateDir, 'spool', 'events');
      await this.verifierReports.finishExhaustion(record, (file, notice) => writeReportFile(path.join(dir, file), `${json({ ...notice, prepared: true })}\n`));
    }
    return { consumed: true };
  }
}
module.exports = { VerifierStopsMethods };
