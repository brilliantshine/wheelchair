'use strict';
const { scrubOutput } = require('../../../connectors/common');
const { readJson, atomicWrite } = require('./files');
const path = require('node:path');
const { json } = require('./values');
const { legacyAttempt, submitBinding, sameSubmitBinding, isProtectedSubmit, legacySubmission, consumedStructuredSubmission } = require('./submissions');
const crypto = require('node:crypto');
const { invalidateManagedTurn } = require('../managed-turns');
const { adapters, defaultAccount } = require('./adapters');

class SubmitRecordsMethods {
  clearSubmitState(name) {
    this.stopCompactionWatcher(name);
    this.legacySubmitClaims?.delete(name);
    for (const state of [this.submitting, this.idleSince, this.activity, this.pendingPastes, this.pendingPasteMeta, this.readyChecks, this.acceptedSubmits, this.pendingConsultations]) state?.delete(name);
  }
  confirmLegacyHelperStop(session) {
    this.tmux(['kill-session', '-t', `=${session.name}`]);
    const live = this.liveTmux();
    if (live && !live.has(session.name)) return null;
    return {
      pending: true, state: live ? 'running' : 'unknown',
      name: session.name, thread_id: session.thread_id,
      session_instance: session.session_instance, pane_generation: session.pane_generation || 1,
      ...(session.end_reason ? { end_reason: session.end_reason } : {}),
    };
  }
  legacySubmitPane(session) {
    if (!session.session_instance) return { target: session.name, server: null };
    const result = this.tmux(['display-message', '-p', '-t', `=${session.name}:`,
      '#{session_name}\t#{pid}\t#{window_id}\t#{pane_id}\t#{pane_dead}']);
    const [name, server, window, pane, dead] = result.stdout?.trim().split('\t') || [];
    if (!result.ok || name !== session.name || !/^\d+$/.test(server || '') || !/^@\d+$/.test(window || '') || !/^%\d+$/.test(pane || '') || dead !== '0') {
      throw Object.assign(new Error('session pane is not live'), { status: 409 });
    }
    return { target: `=${name}:${window}.${pane}`, server };
  }
  assertLegacyComposer(session, adapter, target) {
    let composer;
    if (typeof adapter?.manualResumeComposer === 'function') {
      // One tmux command list pairs the unjoined viewport with its cursor and mode.
      const result = this.tmux(['display-message', '-p', '-t', target,
        '#{cursor_x}\t#{cursor_y}\t#{pane_height}\t#{pane_in_mode}',
        ';', 'capture-pane', '-p', '-t', target]);
      const newline = result.stdout?.indexOf('\n') ?? -1;
      const fields = result.stdout?.slice(0, newline).split('\t') || [];
      if (result.ok && newline >= 0 && /^\d+$/.test(fields[0]) && /^\d+$/.test(fields[1]) &&
          /^\d+$/.test(fields[2]) && /^[01]$/.test(fields[3]) && fields.length === 4) {
        const [cursorX, cursorY, paneHeight, inMode] = fields.map(Number);
        composer = adapter.manualResumeComposer(session, scrubOutput(result.stdout.slice(newline + 1)), {
          cursorX, cursorY, paneHeight, inMode: inMode === 1,
        });
      }
    } else {
      const pane = this.pane(session.name, false, 0, target);
      composer = adapter?.observeTerminalState?.(session, pane)?.composer ?? adapter?.leadInputComposer?.(session, pane);
    }
    if (composer?.focused !== true || composer.empty !== true || composer.found === false) {
      throw Object.assign(new Error('terminal composer is not confirmed empty'), { status: 409, code: 'typing_draft' });
    }
  }
  dropLegacyAttempt(session, id) {
    if (session.legacy_submit_attempts) session.legacy_submit_attempts = session.legacy_submit_attempts.filter(attempt => attempt.id !== id);
  }
  async retainedLegacySubmit(name, id) {
    if (!this.stateDir || !/^wc-[A-Za-z0-9._-]+$/.test(name)) return null;
    const records = await readJson(path.join(this.stateDir, 'legacy-submit-custody', `${name}.json`), []);
    return records.find(attempt => attempt.id === id) || null;
  }
  async retainLegacySubmitsOnStop(session) {
    if (session.follow_updates && Object.keys(session.follow_updates).length > 0 && this.stateDir) {
      const followFile = path.join(this.stateDir, 'follow-update-custody', `${session.name}.json`);
      const retainedFollow = await readJson(followFile, []);
      const byFollowId = new Map(retainedFollow.map(rec => [rec.id, rec]));
      for (const rec of Object.values(session.follow_updates)) {
        if (!rec) continue;
        const settled = rec.state === 'no_effect' || rec.turn_ended === true;
        const stored = settled ? (({ text: _text, ...rest }) => rest)(rec) : { ...rec };
        stored.transcript_path ||= session.source_transcript || null;
        stored.cli ||= session.cli;
        stored.cli_session_id ||= session.cli_session_id || null;
        stored.account_dir ||= session.account_dir || null;
        byFollowId.set(rec.id, stored);
      }
      await atomicWrite(followFile, json([...byFollowId.values()]));
    }
    const records = session.legacy_submit_attempts?.filter(attempt =>
      attempt.state === 'terminal_transferred' || !['done', 'aborted'].includes(session.accepted_submits?.[attempt.id]?.state));
    if (!records?.length) return;
    const file = path.join(this.stateDir, 'legacy-submit-custody', `${session.name}.json`);
    const retained = await readJson(file, []);
    const byAttempt = new Map(retained.map(attempt => [attempt.attempt_id ?? attempt.id, attempt]));
    for (const attempt of records) byAttempt.set(attempt.attempt_id ?? attempt.id, attempt);
    await atomicWrite(file, json([...byAttempt.values()]));
  }
  async transferLegacyForTypingLocked(session) {
    // Once someone types, the box is theirs. An unconfirmed first message is pasted
    // again when the box is empty, never finished by pressing Enter on what is there.
    if (['starting', 'stuck'].includes(session.status)) {
      this.pendingPastes?.delete(session.name);
      this.pendingPasteMeta?.delete(session.name);
    }
    const records = session.legacy_submit_attempts || [];
    const boundaries = Object.entries(session.protected_submits || {});
    if (session.protected_submit && !boundaries.some(([id]) => id === session.protected_submit.id)) {
      boundaries.push([session.protected_submit.id, session.protected_submit]);
    }
    // Before the write-intent journal, a protected pending receipt and its
    // bound provider boundary were the only durable evidence of a possible write.
    for (const [id, boundary] of boundaries) {
      const receipt = session.accepted_submits?.[id];
      if (!id || legacyAttempt(session, id) || receipt?.accepted !== false ||
          boundary?.id !== id || boundary.pane_generation !== (session.pane_generation || 1)) continue;
      records.push({ id, attempt_id: crypto.randomUUID(), text: boundary.text, ...submitBinding(session), state: 'pending', evidence: boundary });
    }
    if (!records.length) return;
    session.legacy_submit_attempts = records;
    const physical = this.legacySubmitPane(session);
    let changed = false;
    for (const attempt of records) {
      if (!sameSubmitBinding(session, attempt) || attempt.state === 'terminal_transferred') continue;
      if (attempt.target && (attempt.target !== physical.target || attempt.server !== physical.server)) continue;
      const { id } = attempt;
      const receipt = session.accepted_submits?.[id];
      const boundary = boundaries.find(([boundaryId]) => boundaryId === id)?.[1];
      if (['done', 'aborted'].includes(receipt?.state) || receipt?.provider_turn_id || boundary?.turn_id) continue;
      attempt.state = 'terminal_transferred';
      if (boundary) attempt.evidence = boundary;
      if (session.protected_submits) delete session.protected_submits[id];
      if (session.protected_submit?.id === id) delete session.protected_submit;
      if (receipt) delete session.accepted_submits[id];
      if (session.managed_turn?.submit_id === id) invalidateManagedTurn(session, 'terminal_transferred');
      changed = true;
    }
    if (changed) {
      this.pendingPastes?.delete(session.name);
      this.pendingPasteMeta?.delete(session.name);
      await this.persistSessions();
      const claim = this.legacySubmitClaims?.get(session.name);
      if (claim?.session === session && claim.intent?.state === 'terminal_transferred') {
        this.legacySubmitClaims.delete(session.name);
        this.submitting.delete(session.name);
      }
    }
  }
  async pruneHistoricalProtectedSubmits(session, adapter) {
    if (!session?.protected_submits) return false;
    let changed = false;
    const currentGen = session.pane_generation || 1;
    const protectedCapable = isProtectedSubmit(session, adapter);
    for (const [pendingId, boundary] of Object.entries(session.protected_submits)) {
      const acceptedState = session.accepted_submits?.[pendingId]?.state;
      const staleGen = boundary?.pane_generation != null && boundary.pane_generation !== currentGen;
      if (!boundary || ['done', 'aborted'].includes(boundary.state) || ['done', 'aborted'].includes(acceptedState) || staleGen) {
        delete session.protected_submits[pendingId];
        changed = true;
        continue;
      }
      if (protectedCapable && typeof adapter?.submissionOutcome === 'function') {
        const outcome = await adapter.submissionOutcome({ ...session, protected_submit: boundary });
        if (outcome && outcome.id === pendingId && ['done', 'aborted'].includes(outcome.state)) {
          if (session.protected_submit?.id === pendingId) session.protected_submit.state = outcome.state;
          if (session.accepted_submits?.[pendingId]) session.accepted_submits[pendingId].state = outcome.state;
          delete session.protected_submits[pendingId];
          changed = true;
        }
      } else if (!protectedCapable && !session.turn_active) {
        delete session.protected_submits[pendingId];
        changed = true;
      } else if (!session.turn_active && session.accepted_submits?.[pendingId]?.turnEndSeq != null
                 && (session.turn_end_seq || 0) > session.accepted_submits[pendingId].turnEndSeq) {
        delete session.protected_submits[pendingId];
        changed = true;
      }
    }
    if (changed && !Object.keys(session.protected_submits).length && session.protected_submit?.state !== 'running') {
      session.turn_active = false;
    }
    return changed;
  }
  async getSubmissionStatus(name, id, { followUpdate = false } = {}) {
    const session = this.sessions[name] ? this.managed(name) : null;
    const followRec = session?.follow_updates?.[id] || null;
    if (followRec) {
      const adapter = adapters[session.cli];
      if (followRec.state === 'uncertain' || (followRec.state === 'consumed' && !followRec.turn_ended)) {
        const ev = await this.checkFollowUpdateEvidence(session, followRec, adapter);
        await this.withSessionLock(name, async () => {
          if (this.sessions[name] !== session || session.follow_updates?.[id] !== followRec) return;
          if (followRec.state === 'uncertain') {
            if (ev?.consumed) {
              followRec.state = 'consumed';
              followRec.turn_ended = Boolean(ev.turn_ended);
              followRec.fenced = !followRec.turn_ended;
              if (ev.transcript_path) followRec.transcript_path = ev.transcript_path;
              if (followRec.turn_ended) delete followRec.text;
              followRec.updated_at = new Date().toISOString();
              await this.persistSessions();
            } else if (session.status === 'stopped' && !followRec.enter_attempted && !followRec.paste_attempted) {
              followRec.state = 'no_effect';
              followRec.fenced = false;
              delete followRec.text;
              followRec.updated_at = new Date().toISOString();
              await this.persistSessions();
            }
          } else if (followRec.state === 'consumed' && !followRec.turn_ended && ev?.consumed && ev?.turn_ended) {
            followRec.turn_ended = true;
            followRec.fenced = false;
            delete followRec.text;
            followRec.updated_at = new Date().toISOString();
            await this.persistSessions();
          }
        });
      }
      return this.followUpdateResponse(followRec, { includeOk: false });
    }
    const retainedFollow = await this.retainedFollowUpdate(name, id);
    if (retainedFollow) {
      if (retainedFollow.state === 'uncertain' || (retainedFollow.state === 'consumed' && !retainedFollow.turn_ended)) {
        const sourceView = {
          name,
          cli: retainedFollow.cli,
          cli_session_id: retainedFollow.cli_session_id,
          account_dir: retainedFollow.account_dir,
          source_transcript: retainedFollow.transcript_path,
          session_instance: retainedFollow.session_instance,
          pane_generation: retainedFollow.pane_generation,
          account: retainedFollow.account,
          protected_submit: retainedFollow.protected_boundary || null,
        };
        const retainedAdapter = adapters[retainedFollow.cli];
        const ev = await this.checkFollowUpdateEvidence(sourceView, retainedFollow, retainedAdapter, null, { detached: true });
        let changed = false;
        if (retainedFollow.state === 'uncertain') {
          if (ev?.consumed) {
            retainedFollow.state = 'consumed';
            retainedFollow.turn_ended = Boolean(ev.turn_ended);
            retainedFollow.fenced = !retainedFollow.turn_ended;
            if (ev.transcript_path) retainedFollow.transcript_path = ev.transcript_path;
            if (retainedFollow.turn_ended) delete retainedFollow.text;
            retainedFollow.updated_at = new Date().toISOString();
            changed = true;
          } else if (!retainedFollow.enter_attempted && !retainedFollow.paste_attempted) {
            retainedFollow.state = 'no_effect';
            retainedFollow.fenced = false;
            delete retainedFollow.text;
            retainedFollow.updated_at = new Date().toISOString();
            changed = true;
          }
        } else if (retainedFollow.state === 'consumed' && !retainedFollow.turn_ended && ev?.consumed && ev?.turn_ended) {
          retainedFollow.turn_ended = true;
          retainedFollow.fenced = false;
          delete retainedFollow.text;
          retainedFollow.updated_at = new Date().toISOString();
          changed = true;
        }
        if (changed) await this.updateRetainedFollowUpdate(name, retainedFollow);
      }
      return this.followUpdateResponse(retainedFollow, { includeOk: false });
    }
    const attempt = session && legacyAttempt(session, id);
    if (attempt?.state === 'terminal_transferred') return { submission: legacySubmission(attempt) };
    const adapter = adapters[session?.cli];
    const receipt = () => Object.hasOwn(session?.accepted_submits || {}, id) ? session.accepted_submits[id]
      : (session?.protected_submit?.id === id ? session.protected_submit : null);
    const boundaryForId = () => (Object.hasOwn(session?.protected_submits || {}, id) ? session.protected_submits[id] : null)
      || (session?.protected_submit?.id === id ? session.protected_submit : null);
    const record = receipt();
    if (!record) {
      if (attempt) return { submission: legacySubmission(attempt) };
      const retained = await this.retainedLegacySubmit(name, id);
      if (retained) return { submission: legacySubmission(retained) };
      if (followUpdate) {
        return {
          id,
          submission: { id, state: 'unknown' },
          follow_update: { state: 'uncertain', turn_ended: false },
          ...(session ? {
            session_instance: session.session_instance,
            pane_generation: session.pane_generation || 1,
            account: session.account || defaultAccount(session.cli),
          } : {}),
        };
      }
      throw Object.assign(new Error('unknown submission'), { status: 404 });
    }
    const readStatus = (current = record) => ({
      submission: attempt?.state === 'terminal_transferred'
        ? legacySubmission(attempt)
        : { id, state: current?.accepted === false ? 'pending' : current?.state || 'running' },
    });
    if (['done', 'aborted'].includes(record.state)) return { submission: { id, state: record.state } };
    if (this.preparingSubmitEnter?.get(session) === id && record.accepted === false) return readStatus();
    const boundary = boundaryForId();
    if (typeof adapter?.submissionOutcome !== 'function' || !boundary) return readStatus();

    const binding = submitBinding(session);
    const startedStopped = session.status === 'stopped';
    const structured = session.hook_transport === 'structured-stop';
    const snapshot = JSON.stringify(boundary);
    const observed = { ...boundary };
    const outcome = await adapter.submissionOutcome({ ...session, protected_submit: observed });
    return this.withSessionLock(name, () => this.withHookLock(name, async () => {
      const transferred = legacyAttempt(session, id);
      if (transferred?.state === 'terminal_transferred') return { submission: legacySubmission(transferred) };
      if (this.sessions[name] !== session || !sameSubmitBinding(session, binding) || (!startedStopped && session.status === 'stopped')) {
        return attempt ? { submission: legacySubmission(attempt) } : { submission: { id, state: 'unknown' } };
      }
      const current = receipt();
      if (['done', 'aborted'].includes(current?.state)) return { submission: { id, state: current.state } };
      if (current !== record || boundaryForId() !== boundary || JSON.stringify(boundary) !== snapshot) return readStatus(current);
      if (consumedStructuredSubmission(session, id, observed, outcome)) {
        await this.persistSessions();
        return { submission: { id, state: 'running' } };
      }
      if (!structured && outcome?.id === id && ['done', 'aborted'].includes(outcome.state)) {
        record.state = outcome.state;
        record.accepted = true;
        if (session.protected_submit?.id === id) session.protected_submit.state = outcome.state;
        if (session.protected_submits) delete session.protected_submits[id];
        if (!Object.keys(session.protected_submits || {}).length) session.turn_active = false;
        if (this.legacySubmitClaims?.get(name)?.submitId !== id) this.dropLegacyAttempt(session, id);
        await this.persistSessions();
        return { submission: { id, state: outcome.state } };
      }
      if (!structured && outcome?.id === id && outcome.consumed === true) {
        record.accepted = true;
        record.state = 'running';
        if (outcome.turn_id || observed.turn_id) record.provider_turn_id = outcome.turn_id || observed.turn_id;
        await this.persistSessions();
        return { submission: { id, state: 'running' } };
      }
      return readStatus();
    }));
  }
}
module.exports = { SubmitRecordsMethods };
