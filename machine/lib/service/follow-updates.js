'use strict';
const { readJson, atomicWrite } = require('./files');
const path = require('node:path');
const { json, die, threadName } = require('./values');
const { isProtectedSubmit, textDigest } = require('./submissions');
const leadInput = require('../lead-input');
const { adapters, defaultAccount } = require('./adapters');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');

class FollowUpdatesMethods {
  async retainedFollowUpdate(name, id) {
    if (!this.stateDir || !/^wc-[A-Za-z0-9._-]+$/.test(name)) return null;
    const records = await readJson(path.join(this.stateDir, 'follow-update-custody', `${name}.json`), []);
    return records.find(rec => rec.id === id) || null;
  }
  async updateRetainedFollowUpdate(name, rec) {
    if (!this.stateDir || !/^wc-[A-Za-z0-9._-]+$/.test(name) || !rec?.id) return;
    const followFile = path.join(this.stateDir, 'follow-update-custody', `${name}.json`);
    const retainedFollow = await readJson(followFile, []);
    const byFollowId = new Map(retainedFollow.map(item => [item.id, item]));
    const settled = rec.state === 'no_effect' || rec.turn_ended === true;
    const stored = settled ? (({ text: _text, ...rest }) => rest)(rec) : { ...rec };
    byFollowId.set(rec.id, stored);
    await atomicWrite(followFile, json([...byFollowId.values()]));
  }
  followUpdateResponse(rec, { duplicate = false, includeOk = true } = {}) {
    const subState = rec.state === 'consumed'
      ? (rec.turn_ended ? 'done' : 'running')
      : (rec.state === 'no_effect' ? 'aborted' : 'pending');
    return {
      ...(includeOk ? { ok: true } : {}),
      ...(duplicate ? { duplicate: true } : {}),
      id: rec.id,
      submission: { id: rec.id, state: subState },
      follow_update: { state: rec.state, turn_ended: Boolean(rec.turn_ended) },
      session_instance: rec.session_instance,
      pane_generation: rec.pane_generation,
      account: rec.account,
    };
  }
  async checkFollowUpdateEvidence(session, rec, adapter, event = null, { turnEndedResult = null, detached = false } = {}) {
    if (!rec || !adapter) return { consumed: false, turn_ended: false };
    if (!session.source_transcript && rec.transcript_path) session.source_transcript = rec.transcript_path;
    if (!session.source_transcript && typeof adapter?.findTranscript === 'function' && session.cli_session_id) {
      try { session.source_transcript = await adapter.findTranscript(session, session.account_dir) || null; } catch {}
    }
    if (typeof adapter.followUpdateEvidence === 'function') {
      return await adapter.followUpdateEvidence(session, rec, event);
    }
    if (isProtectedSubmit(session, adapter)) {
      if (event?.type === 'turn-ended' && turnEndedResult?.submission?.id === rec.id) {
        return { consumed: true, turn_ended: ['done', 'aborted'].includes(turnEndedResult.submission.state) };
      }
      if (typeof adapter.submissionOutcome === 'function') {
        const boundary = rec.protected_boundary || session.protected_submits?.[rec.id] || (session.protected_submit?.id === rec.id ? session.protected_submit : null);
        if (boundary) {
          const outcome = await adapter.submissionOutcome({ ...session, protected_submit: boundary });
          if (outcome?.id === rec.id) {
            if (['done', 'aborted'].includes(outcome.state)) return { consumed: true, turn_ended: true };
            if (outcome.consumed === true) return { consumed: true, turn_ended: false };
          }
        }
      }
      return { consumed: false, turn_ended: false };
    }
    if (typeof adapter.leadInputEvidence === 'function' && rec.boundary) {
      let pane = null;
      if (!detached) { try { pane = this.pane(session.name); } catch {} }
      const ev = await adapter.leadInputEvidence(session, { id: rec.id, text: rec.text, boundary: rec.boundary }, pane);
      if (ev?.disposition === 'accepted' || ev?.disposition === 'queued') {
        if (rec.follow_update_delegated === true) {
          if (ev.disposition !== 'accepted' || !leadInput.hasFollowInputProof({ transcript_record: ev.transcript_record })) {
            return { consumed: false, turn_ended: false };
          }
        }
        let turnEnded = ev.turn_state === 'ended';
        if (!turnEnded && event && ['turn-ended', 'turn-failed', 'limit-hit'].includes(event.type)) {
          if (event.turn_id != null && ev.turn_id != null && String(event.turn_id) === String(ev.turn_id)) {
            turnEnded = true;
          }
        }
        if (!turnEnded && typeof adapter.leadInputTurn === 'function') {
          const turnState = await adapter.leadInputTurn(session, pane, {
            turn_id: ev.turn_id,
            active_turn_id: ev.turn_id,
            receipts: { [rec.id]: { id: rec.id, disposition: 'accepted', turn_id: ev.turn_id, transcript_record: ev.transcript_record, boundary: rec.boundary } },
          });
          if (turnState?.turn_state === 'ended') turnEnded = true;
        }
        return { consumed: true, turn_ended: turnEnded };
      }
      return { consumed: false, turn_ended: false };
    }
    if (typeof adapter.submitEvidence === 'function' && rec.baseline && rec.text) {
      const ok = await adapter.submitEvidence(session, rec.baseline, rec.text) === true;
      return { consumed: ok, turn_ended: false };
    }
    return { consumed: false, turn_ended: false };
  }
  async settleFollowUpdatesOnTurnEnd(session, event = null, turnEndedResult = null) {
    if (!session?.follow_updates) return false;
    const adapter = adapters[session.cli];
    let changed = false;
    for (const rec of Object.values(session.follow_updates)) {
      if (!rec || rec.state === 'no_effect' || rec.turn_ended) continue;
      const ev = await this.checkFollowUpdateEvidence(session, rec, adapter, event, { turnEndedResult });
      if (rec.state === 'uncertain' && ev?.consumed) {
        rec.state = 'consumed';
        rec.turn_ended = Boolean(ev.turn_ended);
        rec.fenced = !rec.turn_ended;
        if (ev.transcript_path) rec.transcript_path = ev.transcript_path;
        if (rec.turn_ended) delete rec.text;
        rec.updated_at = new Date().toISOString();
        changed = true;
      } else if (rec.state === 'consumed' && !rec.turn_ended && ev?.consumed && ev?.turn_ended) {
        rec.turn_ended = true;
        rec.fenced = false;
        delete rec.text;
        rec.updated_at = new Date().toISOString();
        changed = true;
      }
    }
    return changed;
  }
  async submitFollowUpdate(name, input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) die('invalid submit body');
    const submitId = input.submit_id;
    const text = input.text;
    const sessionInstance = input.session_instance;
    const paneGeneration = input.pane_generation;
    const account = input.account;
    if (typeof submitId !== 'string' || !submitId) die('submit_id required');
    if (typeof text !== 'string' || !text) die('text required');
    if (text.split(/\r?\n/, 1)[0] !== `[wc:follow-update ${submitId}]`) die('follow_update text must start with [wc:follow-update <submit_id>]');
    if (typeof sessionInstance !== 'string' || !sessionInstance) die('session_instance required');
    if (!Number.isInteger(paneGeneration) || paneGeneration < 1) die('pane_generation required');
    if (typeof account !== 'string' || !account) die('account required');
    if (input.mid_turn === true || input.restart_context === true) die('invalid follow_update options');

    const normalizeText = value => String(value || '').replace(/\r\n?/g, '\n').trim();
    const proofDigest = textDigest(normalizeText(text));
    const followUpdateDelegated = Boolean(input.follow_update_delegated);
    const followUpdate = { session_instance: sessionInstance, pane_generation: paneGeneration, account, textDigest: textDigest(text), proofDigest, follow_update_delegated: followUpdateDelegated };
    let followRec = null;

    return this.runSubmit(name, text, {
      submitId,
      followUpdate,
      validateLocked: (session) => {
        if (session.project_lead !== true) throw Object.assign(new Error('follow_update is only supported for project leads'), { status: 403 });
        if (!Number.isInteger(session.follow_update_protocol) || session.follow_update_protocol < 1) {
          throw Object.assign(new Error('session does not support follow_update_protocol'), { status: 409 });
        }
        if (followUpdateDelegated && session.follow_update_protocol < 2) {
          throw Object.assign(new Error('session does not support delegated follow_update_protocol v2'), { status: 409 });
        }
        const defaultAcct = defaultAccount(session.cli);
        if (sessionInstance !== session.session_instance || paneGeneration !== (session.pane_generation || 1) || account !== (session.account || defaultAcct)) {
          throw Object.assign(new Error('stale pane identity'), { status: 409 });
        }
        if (session.prompt_open) throw Object.assign(new Error('session is not idle'), { status: 409 });
      },
      prepareLocked: async (session, adapter, context) => {
        await this.pruneHistoricalProtectedSubmits(session, adapter);
        if (session.prompt_open || session.turn_active || Object.keys(session.protected_submits || {}).length > 0 || session.managed_turn?.in_flight) {
          throw Object.assign(new Error('session is not idle'), { status: 409 });
        }
        const pane = this.pane(name, false, 0, context.physical.target);
        if (adapter?.promptText?.(pane) || adapter?.observeTerminalState?.(session, pane)?.focus === 'prompt') {
          throw Object.assign(new Error('permission prompt open'), { status: 409 });
        }
        if (adapter?.observeTerminalState?.(session, pane)?.run?.active === true) {
          throw Object.assign(new Error('session is not idle'), { status: 409 });
        }
        if (typeof adapter?.idleTurnState === 'function') {
          const st = await adapter.idleTurnState(session, pane);
          if (st?.state === 'busy') throw Object.assign(new Error('session is not idle'), { status: 409 });
        }
        if (!session.source_transcript && typeof adapter?.findTranscript === 'function') {
          try { session.source_transcript = await adapter.findTranscript(session, session.account_dir) || null; } catch {}
        }
        const baseline = adapter?.submitBaseline ? adapter.submitBaseline(session, pane, { midTurn: false }) : null;
        const boundary = typeof adapter?.leadInputBoundary === 'function' ? await adapter.leadInputBoundary(session, pane) : null;
        const prior = session.follow_updates?.[submitId] || null;
        const now = new Date().toISOString();
        session.follow_updates ||= {};
        followRec = session.follow_updates[submitId] = {
          id: submitId,
          follow_update_delegated: followUpdateDelegated,
          attempt_id: prior?.attempt_id || crypto.randomUUID(),
          session_instance: session.session_instance,
          pane_generation: session.pane_generation || 1,
          account: session.account || defaultAccount(session.cli),
          cli: session.cli,
          cli_session_id: session.cli_session_id || null,
          account_dir: session.account_dir || null,
          transcript_path: session.source_transcript || null,
          text_digest: followUpdate.textDigest,
          proof_digest: proofDigest,
          text,
          state: 'uncertain',
          turn_ended: false,
          fenced: true,
          paste_attempted: false,
          enter_attempted: false,
          baseline,
          boundary,
          protected_boundary: null,
          attempt_end_seq: session.turn_end_seq || 0,
          attempt_forwarded_end_seq: session.forwarded_turn_end_seq || 0,
          created_at: prior?.created_at || now,
          updated_at: now,
        };
        // Persist binding and fence before paste.
        await this.persistSessions();
        return { followRec, baseline };
      },
      finishLocked: async (session, prep, result, error, helpers) => {
        const rec = prep?.followRec || session.follow_updates?.[submitId];
        if (!rec) return result;
        if (error) {
          if (rec.state === 'uncertain') {
            let dropped = !rec.paste_attempted;
            if (!dropped && !rec.enter_attempted && error.message === 'tmux submit failed' && typeof adapters[session.cli]?.submitCheck === 'function' && prep?.baseline) {
              try {
                const physical = this.legacySubmitPane(session);
                const verdict = await adapters[session.cli].submitCheck(session, this.pane(name, false, 0, physical.target), prep.baseline, text, { midTurn: false });
                if (verdict === 'dropped') dropped = true;
              } catch {}
            }
            if (dropped) {
              rec.state = 'no_effect';
              rec.fenced = false;
              delete rec.text;
              rec.updated_at = new Date().toISOString();
              helpers?.removeIntent?.();
              await this.persistSessions();
            }
          }
          return result;
        }
        const ev = helpers?.followEvidence;
        if (ev?.consumed) {
          rec.state = 'consumed';
          rec.turn_ended = Boolean(ev.turn_ended);
          rec.fenced = !rec.turn_ended;
          if (ev.transcript_path) rec.transcript_path = ev.transcript_path;
          if (rec.turn_ended) delete rec.text;
          if (!rec.turn_ended) session.turn_active = true;
          helpers?.removeIntent?.();
        } else if (helpers?.followDropped) {
          rec.state = 'no_effect';
          rec.fenced = false;
          delete rec.text;
          helpers?.removeIntent?.();
        } else {
          rec.state = 'uncertain';
          rec.turn_ended = false;
          rec.fenced = true;
          if (helpers?.intent) {
            helpers.intent.state = 'uncertain';
            helpers.intent.acknowledged = true;
          }
        }
        rec.updated_at = new Date().toISOString();
        await this.persistSessions();
        return this.followUpdateResponse(rec);
      },
    });
  }

  async stopFollowUpdate(name, input, requestUrl) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) die('invalid follow update recovery stop');
    const { operation_id, session_instance, pane_generation, submit_id, protocol } = input;
    if (![operation_id, session_instance, submit_id].every(value => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value))
      || !Number.isInteger(pane_generation) || pane_generation < 1 || !['enrolled', 'legacy'].includes(protocol)) {
      die('invalid follow update recovery identity');
    }
    const binding = { operation_id, thread_id: threadName(input.thread_id), session_instance, pane_generation, submit_id, protocol };
    const target = this.managed(name);
    this.assertFollowUpdateStopTarget(target, binding);
    return this.withCleanupAdmission(requestUrl, target.thread_id, async () => {
      if (target.status === 'stopped' && isDeepStrictEqual(target.follow_update_recovery_stop, binding)
        && this.liveTmux()?.has(name) === false) {
        return { state: 'stopped', operation_id, session_instance };
      }
      // Refresh provider evidence before serializing the stop decision with submissions and hooks.
      if (!target.follow_update_recovery_stop) {
        if (protocol === 'enrolled') {
          await leadInput.getLeadInputReceipt(this, name, submit_id, { adapters, defaultAccount });
        } else {
          await this.getSubmissionStatus(name, submit_id, { followUpdate: true });
        }
      }
      const result = await this.stop(name, binding);
      if (result?.state === 'settled') return result;
      if (result?.pending) {
        return isDeepStrictEqual(target.follow_update_recovery_stop, binding)
          ? { ...result, operation_id, session_instance }
          : result;
      }
      return { state: 'stopped', operation_id, session_instance };
    }, { required: true });
  }
  assertFollowUpdateStopTarget(session, binding) {
    if (session.role !== 'lead' || !session.project_lead || !Number.isInteger(session.follow_update_protocol) || session.follow_update_protocol < 1
      || session.thread_id !== binding.thread_id || session.session_instance !== binding.session_instance
      || (session.pane_generation || 1) !== binding.pane_generation) {
      throw Object.assign(new Error('follow update recovery target changed'), { status: 409 });
    }
  }
  async admitFollowUpdateStop(session, binding) {
    this.assertFollowUpdateStopTarget(session, binding);
    const prior = session.follow_update_recovery_stop;
    if (prior && !isDeepStrictEqual(prior, binding)) {
      throw Object.assign(new Error('follow update recovery already owns this session'), { status: 409 });
    }

    const enrolled = binding.protocol === 'enrolled';
    const receipt = enrolled ? session.lead_input?.receipts?.[binding.submit_id] : session.follow_updates?.[binding.submit_id];
    if (!prior && receipt?.session_instance === binding.session_instance && receipt.pane_generation === binding.pane_generation) {
      const outcome = enrolled
        ? (receipt.kind === 'follow_update' ? leadInput.formatFollowUpdate(receipt).state : 'uncertain')
        : receipt.state;
      if (outcome === 'consumed' || outcome === 'no_effect') {
        return { ...binding, state: 'settled', outcome };
      }
    }
    this.typing.assertUnattended(session);
    const otherProtectedInput = Object.keys(session.protected_submits || {}).some(id => id !== binding.submit_id)
      || (session.protected_submit?.state === 'running' && session.protected_submit.id !== binding.submit_id);
    if (session.active_switch || session.prompt_open || session.lead_terminal?.active_prompt
      || otherProtectedInput || session.managed_turn?.in_flight
      || leadInput.hasUnsettledLeadInput(session, { excludeId: binding.submit_id })) {
      throw Object.assign(new Error('the project lead is holding other input'), { status: 409 });
    }
    if (!prior) {
      session.follow_update_recovery_stop = binding;
      try {
        await this.persistSessions();
      } catch (error) {
        delete session.follow_update_recovery_stop;
        throw error;
      }
    }
    return null;
  }
}
module.exports = { FollowUpdatesMethods };
