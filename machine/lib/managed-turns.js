'use strict';
const crypto = require('node:crypto');

function isManagedEligible(session, adapter) {
  return Boolean(
    session &&
    session.role === 'lead' &&
    session.project_lead !== true &&
    session.assistant !== true &&
    typeof adapter?.managedTurnBaseline === 'function'
  );
}

function recordSuppressedTurnId(session, turnId) {
  if (!session || typeof turnId !== 'string' || !turnId) return;
  session.managed_turn ||= { suppressed_turn_ids: [] };
  session.managed_turn.suppressed_turn_ids ||= [];
  if (!session.managed_turn.suppressed_turn_ids.includes(turnId)) {
    session.managed_turn.suppressed_turn_ids.push(turnId);
    if (session.managed_turn.suppressed_turn_ids.length > 32) {
      session.managed_turn.suppressed_turn_ids.shift();
    }
  }
}

function isTurnSuppressed(session, event) {
  const turnId = event?.['turn-id'] || event?.turn_id;
  return Boolean(turnId && session?.managed_turn?.suppressed_turn_ids?.includes(turnId));
}

function invalidateManagedTurn(session, reason = 'invalidated') {
  if (!session?.managed_turn) return false;
  const mt = session.managed_turn;
  const changed = !mt.invalidated || mt.in_flight || Boolean(mt.prepared);
  mt.invalidated = true;
  mt.in_flight = false;
  mt.prepared = null;
  mt.reason = String(reason || 'invalidated').slice(0, 64);
  return changed;
}

function hasActiveManagedState(session) {
  const mt = session?.managed_turn;
  return Boolean(mt && mt.generation && !mt.invalidated && !mt.genuine_ended);
}

function logManagedDiag(service, event, session, details = {}) {
  try {
    const safe = {
      event: String(event || 'managed_turn').slice(0, 64),
      session: session?.name || null,
      ...(details.generation ? { generation: String(details.generation).slice(0, 64) } : {}),
      ...(details.reason ? { reason: String(details.reason).slice(0, 64) } : {}),
      at: new Date().toISOString(),
    };
    service.traceLogger?.log?.('managed-turn', safe);
  } catch {
    // Diagnostic failures must never disrupt managed-turn execution.
  }
}

function buildCompletionEvent(session, prepared) {
  if (prepared.structured_stop) return { ...prepared };
  return {
    type: 'turn-ended',
    session: session.name,
    thread_id: session.thread_id,
    generation: prepared.generation,
    delivery_id: prepared.delivery_id,
    turn_end_seq: prepared.turn_end_seq,
    ...(prepared.provider_turn_id ? { provider_turn_id: prepared.provider_turn_id } : {}),
    ...(prepared.pane_generation !== undefined ? { pane_generation: prepared.pane_generation } : {}),
    ...(prepared.submission ? { submission: prepared.submission } : {}),
    ...(prepared.reading ? { reading: prepared.reading } : {}),
  };
}

function safePane(service, name) {
  try { return service.pane(name); } catch { return null; }
}

function scanOptions(service, session = null) {
  let ownedDraft = null;
  if (session?.lead_input?.enrolled) {
    const ownedId = session.lead_terminal?.owned_draft?.receipt_id;
    const rec = ownedId ? session.lead_input.receipts?.[ownedId] : null;
    if (rec && rec.disposition === 'buffered' && !rec.enter_attempted && typeof rec.text === 'string' && !session.lead_terminal?.owned_draft?.possible_enter) {
      ownedDraft = rec.text;
    }
  }
  return {
    ...(Number.isInteger(service.options?.managedScanBudgetBytes) ? { budgetBytes: service.options.managedScanBudgetBytes } : {}),
    ...(Number.isInteger(service.options?.managedMaxRecordBytes) ? { maxRecordBytes: service.options.managedMaxRecordBytes } : {}),
    ...(ownedDraft !== null ? { ownedDraft } : {}),
  };
}

async function managedSubmit(service, name, input, { adapters, runSubmitLocked }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw Object.assign(new Error('invalid submit body'), { status: 400 });
  }
  if (typeof input.text !== 'string') {
    throw Object.assign(new Error('text must be a string'), { status: 400 });
  }
  if (typeof input.submit_id !== 'string' || !input.submit_id) {
    throw Object.assign(new Error('submit_id required'), { status: 400 });
  }
  if (input.guard !== undefined) {
    if (!input.guard || typeof input.guard !== 'object' || Array.isArray(input.guard) ||
        typeof input.guard.generation !== 'string' || !input.guard.generation ||
        typeof input.guard.delivery_id !== 'string' || !input.guard.delivery_id) {
      throw Object.assign(new Error('invalid guard'), { status: 400 });
    }
  }
  return service.withSessionLock(name, async () => {
    const prep = await service.withHookLock(name, async () => {
      const session = service.managed(name);
      service.assertSuccessionInput?.(session);
      if (session.lead_input?.enrolled) {
        throw Object.assign(new Error('session is enrolled in lead-input'), { status: 409 });
      }
      if (service.closingThreads?.has(session.thread_id) || service.archivingThreads?.has(session.thread_id) || service.archivedThreads?.has(session.thread_id)) {
        throw Object.assign(new Error('thread is archiving'), { status: 409 });
      }
      const adapter = adapters[session.cli];
      const eligible = isManagedEligible(session, adapter);
      const guardedResume = session.hook_transport === 'structured-stop' && input.guard
        && (input.text === 'Continue.' || input.text.startsWith('Continue.\n\n[wc:style]\n'))
        && typeof adapter?.structuredStopGuard === 'function';
      if (!eligible && !guardedResume) {
        throw Object.assign(new Error('managed turns unsupported'), { status: 501 });
      }
      if (service.sessions[name] !== session) throw Object.assign(new Error('session is not ready'), { status: 409 });
      if (session.end_reason) throw Object.assign(new Error(session.end_reason), { status: 409 });
      if (session.status !== 'ready') throw Object.assign(new Error('session is not ready'), { status: 409 });
      if (session.compacting) throw Object.assign(new Error('session is compacting'), { status: 409 });

      service.acceptedSubmits ||= new Map();
      const persisted = Object.hasOwn(session.accepted_submits || {}, input.submit_id)
        ? session.accepted_submits[input.submit_id] : null;
      if (persisted && !persisted.accepted) await service.getSubmissionStatus(name, input.submit_id);
      const saved = persisted?.accepted ? persisted : service.acceptedSubmits.get(name)?.get(input.submit_id);
      if (saved) {
        return {
          duplicate: {
            ok: true,
            duplicate: true,
            ...(session.hook_transport === 'structured-stop' ? { hook_transport: session.hook_transport } : {}),
            ...(Number.isInteger(saved.turnEndSeq) ? { turn_end_seq: saved.turnEndSeq } : {}),
            ...(saved.generation ? { generation: saved.generation } : {}),
            ...(persisted?.accepted ? { submission: { id: input.submit_id, state: persisted.state } } : {}),
          },
        };
      }

      const key = await service.getManagedTurnKey();
      if (input.guard) {
        const mt = session.managed_turn;
        if (!mt || mt.invalidated || mt.genuine_ended || !mt.prepared ||
            mt.prepared_durable === false ||
            mt.prepared.generation !== input.guard.generation ||
            mt.prepared.delivery_id !== input.guard.delivery_id) {
          logManagedDiag(service, 'guard_superseded', session, { generation: input.guard.generation, reason: 'mismatch' });
          throw Object.assign(new Error('managed turn guard superseded'), { status: 409 });
        }
        const pane = safePane(service, name);
        const check = adapter.managedTurnPreSubmitCheck(session, pane, mt, key, scanOptions(service));
        if (check.status === 'superseded') {
          invalidateManagedTurn(session, check.reason);
          await service.persistSessions();
          logManagedDiag(service, 'guard_superseded', session, { generation: input.guard.generation, reason: check.reason });
          throw Object.assign(new Error('managed turn guard superseded'), { status: 409 });
        }
        if (check.status !== 'ok') {
          logManagedDiag(service, 'guard_blocked', session, { generation: input.guard.generation, reason: check.reason });
          throw Object.assign(new Error('managed turn guard temporarily blocked'), { status: 409 });
        }
        if (!eligible) return { generation: null, guardedResume: true };
      }

      const pane = safePane(service, name);
      const baseline = pane !== null ? adapter.managedTurnBaseline(session, pane, input.text, key) : null;
      if (!baseline) {
        if (input.guard) {
          logManagedDiag(service, 'guard_blocked', session, { generation: input.guard.generation, reason: 'baseline_unavailable' });
          throw Object.assign(new Error('managed turn guard temporarily blocked'), { status: 409 });
        }
        if (invalidateManagedTurn(session, 'missing_baseline')) await service.persistSessions();
        return { generation: null };
      }

      const generation = crypto.randomUUID();
      const priorTurn = session.managed_turn;
      const suppressed = priorTurn?.suppressed_turn_ids ? [...priorTurn.suppressed_turn_ids] : [];
      session.managed_turn = {
        generation,
        submit_id: input.submit_id,
        text_digest: baseline.text_digest,
        in_flight: true,
        genuine_ended: false,
        invalidated: false,
        reason: 'enrolled',
        scan: {
          file: baseline.file,
          dev: baseline.dev,
          ino: baseline.ino,
          boundary_offset: baseline.boundary_offset,
          scan_offset: baseline.boundary_offset,
          scanned_in_line: 0,
          status: 'scanning',
          reason: 'init',
          active_turn_id: null,
          first_candidate_turn_id: null,
          candidate_turn_id: null,
          last_started_turn_id: null,
          last_ended_turn_id: null,
          matched_turn_id: null,
          matched_start: false,
          matched_user: false,
          matched_end: false,
          matched_aborted: false,
          matched_reading: null,
          superseded: false,
        },
        prepared: null,
        suppressed_turn_ids: suppressed,
      };
      return { generation, priorTurn };
    });

    if (prep.duplicate) return prep.duplicate;
    if (!prep.generation) {
      const result = await runSubmitLocked(name, input.text, { allowStarting: false, submitId: input.submit_id, midTurn: false, includeTurnEndSeq: true, guardedResume: prep.guardedResume });
      if (prep.guardedResume) {
        await service.withHookLock(name, async () => {
          const session = service.sessions[name];
          if (session?.managed_turn?.generation === input.guard.generation) {
            invalidateManagedTurn(session, 'guarded_resume');
            await service.persistSessions();
          }
        });
      }
      return service.sessions[name]?.hook_transport === 'structured-stop' ? { ...result, hook_transport: 'structured-stop' } : result;
    }

    const generation = prep.generation;
    let result;
    try {
      result = await runSubmitLocked(name, input.text, {
        allowStarting: false,
        submitId: input.submit_id,
        midTurn: false,
        includeTurnEndSeq: true,
        managedGeneration: generation,
      });
    } catch (error) {
      await service.withHookLock(name, async () => {
        const session = service.sessions[name];
        if (session?.managed_turn?.generation === generation) {
          session.managed_turn.in_flight = false;
          session.managed_turn.invalidated = true;
          session.managed_turn.reason = 'submit_failed';
          await service.persistSessions().catch(() => {});
        }
      });
      throw error;
    }

    await service.withHookLock(name, async () => {
      const session = service.sessions[name];
      if (session?.managed_turn?.generation === generation) {
        if (result.duplicate) session.managed_turn = prep.priorTurn;
        else session.managed_turn.in_flight = false;
        await service.persistSessions();
      }
    });
    const response = result.duplicate ? result : { ...result, generation };
    return service.sessions[name]?.hook_transport === 'structured-stop' ? { ...response, hook_transport: 'structured-stop' } : response;
  });
}

async function managedRecover(service, name, input, { adapters, defaultAccount, limitedUntil }) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || typeof input.generation !== 'string' || !input.generation) {
    throw Object.assign(new Error('generation required'), { status: 400 });
  }
  return service.withSessionLock(name, () => service.withHookLock(name, async () => {
    const session = service.managed(name);
    const adapter = adapters[session.cli];
    if (!isManagedEligible(session, adapter)) return { completion: null };
    const mt = session.managed_turn;
    if (!mt || mt.generation !== input.generation || mt.invalidated || mt.genuine_ended) {
      return { completion: null };
    }
    if (session.status !== 'ready' || session.end_reason || session.compacting || session.prompt_open || session.status === 'switching') {
      service.idleSince?.delete(name);
      return { completion: null };
    }
    if (session.hook_transport === 'structured-stop' && mt.prepared?.structured_stop) {
      if (!mt.prepared.recovered) return { completion: null };
      if (mt.prepared_durable === false) {
        mt.prepared_durable = true;
        try { await service.persistSessions(); } catch (error) { mt.prepared_durable = false; throw error; }
      }
      return { completion: buildCompletionEvent(session, mt.prepared) };
    }
    const key = await service.getManagedTurnKey();
    const pane = safePane(service, name);
    const result = adapter.managedTurnScan(session, pane, mt, key, scanOptions(service, session));
    if (result.outcome === 'superseded') {
      invalidateManagedTurn(session, result.reason);
      service.idleSince?.delete(name);
      await service.persistSessions();
      logManagedDiag(service, 'recover_superseded', session, { generation: input.generation, reason: result.reason });
      return { completion: null };
    }
    if (result.outcome === 'pending') {
      if (result.reason !== 'scanning' && result.reason !== 'no_match') service.idleSince?.delete(name);
      await service.persistSessions();
      return { completion: null };
    }
    if (mt.prepared && mt.prepared.generation === input.generation) {
      if (mt.prepared_durable === false) {
        mt.prepared_durable = true;
        try { await service.persistSessions(); } catch (error) { mt.prepared_durable = false; throw error; }
      }
      return { completion: buildCompletionEvent(session, mt.prepared) };
    }
    const now = Date.now();
    const grace = service.idleTurnGraceMs ?? 20_000;
    service.idleSince ||= new Map();
    let since = service.idleSince.get(name);
    if (since === undefined) {
      since = now;
      service.idleSince.set(name, since);
    }
    if (now - since < grace) {
      await service.persistSessions();
      return { completion: null };
    }
    if (session.hook_transport === 'structured-stop') {
      if (typeof adapter.verifyStructuredStop !== 'function' || typeof service.prepareStructuredCompletion !== 'function') return { completion: null };
      const evidence = await adapter.verifyStructuredStop(session, { session_id: session.codex_thread_id, turn_id: result.turn_id }, mt.scan.verification_cursor);
      if (evidence?.status === 'pending') mt.scan.verification_cursor = evidence.cursor;
      else delete mt.scan.verification_cursor;
      const receipt = session.lead_input?.enrolled && session.lead_input.receipts?.[mt.submit_id];
      const matchedAbort = evidence?.outcome === 'interrupted' && receipt?.disposition === 'accepted'
        && receipt.turn_id === evidence.turn_id && receipt.pane_generation === (session.pane_generation || 1)
        && receipt.account === (session.account || defaultAccount(session.cli));
      if (evidence?.status !== 'terminal' || (!matchedAbort && !['success', 'limited'].includes(evidence.outcome))) {
        await service.persistSessions();
        return { completion: null };
      }
      service.idleSince.delete(name);
      const completion = await service.prepareStructuredCompletion(session, evidence, { recovered: true, managed: mt, ownsTurn: true });
      return { completion };
    }
    service.idleSince.delete(name);
    session.turn_active = false;
    const turnEndSeq = (session.turn_end_seq = (session.turn_end_seq || 0) + 1);
    const deliveryId = crypto.randomUUID();
    let reading = null;
    if (result.reading) {
      const { reached, ...rest } = result.reading;
      rest.account = session.account || defaultAccount(session.cli);
      if (reached) rest.limited_until = limitedUntil(rest);
      session.last_reading = rest;
      reading = rest;
    }
    if (Number.isInteger(result.usage_offset) && result.usage_offset > (session.usage_offset || 0)) {
      session.usage_offset = result.usage_offset;
    }
    let submission;
    const receipt = Object.hasOwn(session.accepted_submits || {}, mt.submit_id) ? session.accepted_submits[mt.submit_id] : null;
    if (receipt) {
      receipt.state = 'done';
      receipt.accepted = true;
      if (session.protected_submit?.id === mt.submit_id) session.protected_submit.state = 'done';
      if (session.protected_submits) delete session.protected_submits[mt.submit_id];
      submission = { id: mt.submit_id, state: 'done' };
    }
    mt.prepared = {
      generation: input.generation,
      delivery_id: deliveryId,
      turn_end_seq: turnEndSeq,
      provider_turn_id: result.turn_id,
      ...(Number.isInteger(session.pane_generation) ? { pane_generation: session.pane_generation } : {}),
      ...(submission ? { submission } : {}),
      ...(reading ? { reading } : {}),
    };
    mt.prepared_durable = true;
    recordSuppressedTurnId(session, result.turn_id);
    if (session.lead_input?.receipts && mt.submit_id && session.lead_input.receipts[mt.submit_id]) {
      const liRec = session.lead_input.receipts[mt.submit_id];
      liRec.turn_state = 'ended';
      liRec.completion_applied = true;
      liRec.completion = buildCompletionEvent(session, mt.prepared);
      delete liRec.text;
      if (session.lead_input.active_turn_id === liRec.turn_id) session.lead_input.active_turn_id = null;
    }
    try {
      await service.persistSessions();
    } catch (error) {
      mt.prepared_durable = false;
      throw error;
    }
    logManagedDiag(service, 'recover_prepared', session, { generation: input.generation, reason: 'ok' });
    return { completion: buildCompletionEvent(session, mt.prepared) };
  }));
}

async function correlateGenuineHook(service, session, event, adapter, { skipInvalidateOnMismatch = false } = {}) {
  if (!hasActiveManagedState(session)) return null;
  if (session.managed_turn.prepared) {
    if (session.hook_transport === 'structured-stop' && isTurnSuppressed(session, event)) return session.managed_turn.generation;
    // Already prepared for this generation; a genuine hook for a different turn invalidates the old guard.
    if (!skipInvalidateOnMismatch) invalidateManagedTurn(session, 'genuine_other_turn');
    return null;
  }
  const key = await service.getManagedTurnKey();
  const matched = typeof adapter?.managedTurnMatchHook === 'function'
    ? adapter.managedTurnMatchHook(session, event, session.managed_turn, key)
    : false;
  if (matched) {
    const generation = session.managed_turn.generation;
    session.managed_turn.genuine_ended = true;
    session.managed_turn.in_flight = false;
    session.managed_turn.reason = 'genuine_ended';
    return generation;
  }
  if (!skipInvalidateOnMismatch) invalidateManagedTurn(session, 'untracked_genuine_end');
  return null;
}

module.exports = {
  isManagedEligible,
  recordSuppressedTurnId,
  isTurnSuppressed,
  invalidateManagedTurn,
  hasActiveManagedState,
  logManagedDiag,
  managedSubmit,
  managedRecover,
  correlateGenuineHook,
};
