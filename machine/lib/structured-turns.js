'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { recordSuppressedTurnId, hasActiveManagedState } = require('./managed-turns.js');
const handoffFile = require('./handoff-file');

const INTAKE_LIMIT = 64;
const OBSERVATIONS_PER_PANE = 2;
const RETAINED_COMPLETIONS = 128;

function paneGeneration(pane) {
  return pane.pane_generation ?? pane.generation ?? 1;
}

function currentOrigin(session, defaultAccount) {
  return { account: session.account || defaultAccount(session.cli), generation: paneGeneration(session) };
}

function sameOrigin(pane, origin) {
  return pane && pane.account === origin.account && paneGeneration(pane) === origin.generation;
}

function originPane(session, origin, defaultAccount) {
  if (session.status !== 'switching' && sameOrigin({ ...session, ...currentOrigin(session, defaultAccount) }, origin)) return session;
  const running = Object.values(session.switches || {}).find(sw => sw.state === 'running');
  return [running?.source_pane, session.previous_pane].find(pane => sameOrigin(pane, origin)) || null;
}

function savedPane(session, pane, origin) {
  return {
    name: session.name, role: session.role, cli: session.cli, worktree: session.worktree,
    ...origin, pane_generation: origin.generation, account_dir: pane.account_dir, pane_baseline: pane.pane_baseline,
    codex_thread_id: pane.codex_thread_id, source_transcript: pane.source_transcript,
    startup_role_marker: pane.startup_role_marker, model: pane.model, effort: pane.effort,
    source_effort: pane.source_effort, command: pane.command,
  };
}

function identity(origin, evidence) {
  return JSON.stringify([origin.account, origin.generation, evidence.session_id, evidence.turn_id]);
}

function actorStillOwnsTurn(session, origin, evidence, defaultAccount) {
  const active = currentOrigin(session, defaultAccount);
  return session.status !== 'switching' && origin.account === active.account && origin.generation === active.generation
    && (!session.codex_thread_id || session.codex_thread_id === evidence.session_id)
    && (!evidence.latest_turn_id || evidence.latest_turn_id === evidence.turn_id)
    && (!Number.isInteger(evidence.terminal_offset) || (session.turn_transcript_offset || 0) < evidence.terminal_offset);
}

async function matchedSubmission(session, adapter, evidence, managed, ownsTurn, samePane) {
  if (!samePane) return null;
  if (managed?.submit_id && Object.hasOwn(session.accepted_submits || {}, managed.submit_id)) return managed.submit_id;
  if (!adapter.submissionOutcome) return null;
  const boundaries = { ...session.protected_submits };
  if (session.protected_submit) boundaries[session.protected_submit.id] ||= session.protected_submit;
  for (const boundary of Object.values(boundaries)) {
    if (boundary.pane_generation !== paneGeneration(session)) continue;
    if (boundary.turn_id === evidence.turn_id) return boundary.id;
    const candidate = { ...boundary };
    if (candidate.unbound && ownsTurn) {
      Object.assign(candidate, { unbound: false, transcript_path: evidence.file, thread_id: evidence.session_id, offset: 0 });
    }
    if (candidate.thread_id !== evidence.session_id || candidate.transcript_path !== evidence.file) continue;
    const result = await adapter.submissionOutcome({ ...session, protected_submit: candidate });
    if (result?.id === boundary.id && (result.turn_id || candidate.turn_id) === evidence.turn_id) return boundary.id;
  }
  return null;
}

async function prepareStructuredCompletion(service, session, evidence, {
  adapter, defaultAccount, recovered = false, managed = null, ownsTurn = true,
  rawId = null, origin = currentOrigin(session, defaultAccount), pane = session,
}) {
  const key = identity(origin, evidence);
  const completions = session.structured_completions ||= {};
  const previous = completions[key];
  if (previous) {
    if (!previous.durable) {
      previous.durable = true;
      try { await service.persistSessions(); } catch (error) { previous.durable = false; throw error; }
    }
    return previous.event;
  }
  const active = currentOrigin(session, defaultAccount);
  const samePane = origin.account === active.account && origin.generation === active.generation;
  const owns = ownsTurn && actorStillOwnsTurn(session, origin, evidence, defaultAccount);
  if (owns && !managed && hasActiveManagedState(session)) {
    const matcher = adapter.managedTurnMatchHook;
    if (matcher) {
      const turn = { turn_id: evidence.turn_id, thread_id: evidence.session_id };
      if (matcher(session, turn, session.managed_turn, await service.getManagedTurnKey())) managed = session.managed_turn;
    }
  }
  if (owns && !managed && evidence.quota_interrupted) {
    const scan = adapter.structuredStopGuard?.(evidence);
    if (scan) {
      managed = { generation: crypto.randomUUID(), scan };
      session.managed_turn = managed;
    }
  }
  const submitId = await matchedSubmission(session, adapter, evidence, managed, owns, samePane);
  const receiptState = session.lead_input;
  let handoffReceipt = null;
  if (receiptState?.enrolled) {
    const receipts = Object.values(receiptState.receipts || {}).filter(receipt => receipt?.handoff && !receipt.completion && !receipt.no_completion_due
      && receipt.account === origin.account && receipt.pane_generation === origin.generation);
    const mine = [];
    for (const receipt of receipts) {
      if (receipt.disposition === 'accepted' && receipt.turn_id != null) { if (receipt.turn_id === evidence.turn_id) mine.push(receipt); continue; }
      // A receipt not yet bound to a turn is this Stop's only if the adapter says so; it mutates the boundary, so ask about copies.
      if (receipt.disposition === 'no_effect' || !owns || !samePane || !adapter.leadInputEvidence) continue;
      const found = await adapter.leadInputEvidence(
        { ...session, codex_thread_id: evidence.session_id, source_transcript: evidence.file },
        { ...receipt, text: receipt.text ?? receipt.handoff.prompt, boundary: receipt.boundary && { ...receipt.boundary } }, pane).catch(() => null);
      if (found?.disposition === 'accepted' && found.turn_id === evidence.turn_id) mine.push(receipt);
    }
    if (mine.length === 1) handoffReceipt = mine[0];
  }
  if (handoffReceipt) handoffReceipt.handoff.state ||= handoffFile.readState(handoffReceipt);
  const deliveryId = crypto.randomUUID();
  const turnEndSeq = session.turn_end_seq = (session.turn_end_seq || 0) + 1;
  const submission = submitId ? { id: submitId, state: evidence.outcome === 'success' ? 'done' : 'aborted' } : null;
  const reading = evidence.reading ? { ...evidence.reading, account: origin.account } : null;
  const model = evidence.model_evidence;
  const event = {
    type: evidence.outcome === 'failure' ? 'turn-failed' : 'turn-ended',
    session: session.name, thread_id: session.thread_id, prepared: true, structured_stop: true,
    ...(owns && session.session_instance ? { session_instance: session.session_instance } : {}),
    provider_turn_id: evidence.turn_id, ...(evidence.observed_at ? { observed_at: evidence.observed_at } : {}), turn_end_seq: turnEndSeq, pane_generation: origin.generation,
    account: origin.account, delivery_id: deliveryId,
    verified_answer: evidence.outcome === 'success' ? evidence.answer ?? null : null,
    ...(recovered ? { recovered: true } : {}),
    ...(!owns ? { owns_turn: false } : {}),
    ...(evidence.outcome === 'interrupted' ? { interrupted: true } : {}),
    ...(evidence.quota_interrupted ? { quota_interrupted: true, ...(managed && owns ? { guarded: true } : {}) } : {}),
    ...(evidence.error ? { error: evidence.error } : {}),
    ...(reading ? { reading } : {}),
    ...(model ? { model_evidence: { ...model, account: origin.account, generation: origin.generation, ...(pane.effort ? { launch_effort: pane.effort } : {}) } } : {}),
    ...(managed ? { generation: managed.generation } : {}),
    ...(submission ? { submission } : {}),
    ...(handoffReceipt ? { handoff: { id: handoffReceipt.id, state: handoffReceipt.handoff.state } } : {}),
  };
  if (receiptState?.enrolled) {
    event.receipt_turn_id = evidence.turn_id;
    for (const receipt of Object.values(receiptState.receipts || {})) {
      if (receipt.disposition === 'accepted' && (receipt.turn_id === evidence.turn_id || receipt === handoffReceipt)
          && receipt.account === origin.account && receipt.pane_generation === origin.generation) {
        receipt.turn_state = 'ended';
        receipt.completion = event;
        receipt.completion_applied = true;
        delete receipt.no_completion_due;
        delete receipt.structured_recovery_cursor;
        delete receipt.text;
      }
    }
    if (samePane && receiptState.active_turn_id === evidence.turn_id) receiptState.active_turn_id = null;
  }
  if (samePane && session.status !== 'switching' && !session.codex_thread_id) {
    session.codex_thread_id = evidence.session_id;
    session.source_transcript = evidence.file || session.source_transcript;
  }
  if (owns) {
    session.source_transcript = evidence.file || session.source_transcript;
    session.usage_offset = Math.max(session.usage_offset || 0, evidence.terminal_offset || 0);
    if (reading && (!session.last_reading?.at || Date.parse(reading.at) >= Date.parse(session.last_reading.at))) session.last_reading = reading;
    if (model?.source_effort) session.source_effort = model.source_effort;
    session.forwarded_turn_end_seq = turnEndSeq;
    if (session.restart_submit?.turn_end_seq === null) session.restart_submit.turn_end_seq = turnEndSeq;
    session.turn_active = false;
    session.steps_state = { open: {}, yielded: null };
    service.idleSince?.delete(session.name);
    if (managed) {
      managed.in_flight = false;
      if (recovered || evidence.quota_interrupted) {
        managed.prepared = event;
        managed.prepared_durable = true;
        recordSuppressedTurnId(session, evidence.turn_id);
      } else {
        managed.genuine_ended = true;
      }
    }
  }
  if (submission) {
    const record = session.accepted_submits?.[submitId];
    if (record) {
      record.accepted = true;
      record.provider_turn_id = evidence.turn_id;
      record.state = 'running';
      record.structured_completion_id = deliveryId;
    }
    for (const boundary of [session.protected_submit, session.protected_submits?.[submitId]]) {
      if (boundary?.id !== submitId) continue;
      boundary.turn_id = evidence.turn_id;
      boundary.state = 'running';
      boundary.structured_completion_id = deliveryId;
    }
  }
  if (session.structured_stops) delete session.structured_stops[key];
  const entry = completions[key] = { event, raw_id: rawId, durable: true, staged: false };
  const acknowledged = Object.keys(completions).filter(id => completions[id].acknowledged);
  while (acknowledged.length > RETAINED_COMPLETIONS) delete completions[acknowledged.shift()];
  try { await service.persistSessions(); } catch (error) {
    entry.durable = false;
    if (managed?.prepared === event) managed.prepared_durable = false;
    throw error;
  }
  return event;
}

async function pollStructuredHooks(service, adapters, defaultAccount) {
  if (service.structuredHooksPolling) return;
  service.structuredHooksPolling = true;
  const dir = path.join(service.stateDir, 'spool', 'structured-hooks');
  try {
    const files = (await fs.readdir(dir).catch(error => error.code === 'ENOENT' ? [] : Promise.reject(error))).filter(name => name.endsWith('.json')).sort();
    const start = files.length ? (service.structuredIntakeIndex || 0) % files.length : 0;
    service.structuredIntakeIndex = start + INTAKE_LIMIT;
    const selected = files.slice(start).concat(files.slice(0, start)).slice(0, INTAKE_LIMIT);
    for (const file of selected) {
      const fullPath = path.join(dir, file);
      let raw;
      try { raw = JSON.parse(await fs.readFile(fullPath, 'utf8')); }
      catch (error) {
        if (error.code === 'ENOENT') continue;
        if (!(error instanceof SyntaxError)) throw error;
        await fs.unlink(fullPath);
        service.log('discarded malformed structured hook observation');
        continue;
      }
      const session = service.sessions[raw?.session];
      const adapter = session && adapters[session.cli];
      const origin = raw?.origin;
      const observation = adapter?.structuredStopObservation?.(raw.payload);
      if (observation && typeof origin?.account === 'string' && Number.isInteger(origin.generation)) {
        await service.withHookLock(session.name, async () => {
          const pane = originPane(session, origin, defaultAccount);
          const key = identity(origin, observation);
          const existing = session.structured_completions?.[key];
          if (!existing && pane?.hook_transport === 'structured-stop') {
            session.structured_stops ||= {};
            const at = /^\d{13,15}-/.test(file) ? Number(file.split('-', 1)[0]) : NaN;
            const observed_at = Number.isFinite(at) ? new Date(at).toISOString() : new Date().toISOString();
            session.structured_stops[key] ||= { origin, observation: { ...observation, observed_at }, pane: savedPane(session, pane, origin), raw_id: file };
            await service.persistSessions();
          } else if (existing && !existing.durable) {
            existing.durable = true;
            try { await service.persistSessions(); } catch (error) { existing.durable = false; throw error; }
          }
        });
      }
      await fs.unlink(fullPath).catch(error => { if (error.code !== 'ENOENT') throw error; });
    }
    await Promise.all(Object.values(service.sessions).map(async session => {
      const adapter = adapters[session.cli];
      if (!adapter?.verifyStructuredStop || (!session.structured_stops && !session.structured_completions)) return;
      // A submit records its transcript boundary before deferred Stop can claim active state.
      if (service.submitting?.has(session.name) || service.submitQueues?.has(session.name)) return;
      await service.withSessionLock(session.name, () => service.withHookLock(session.name, async () => {
        const pending = Object.entries(session.structured_stops || {});
        const offset = pending.length ? (service.structuredOffsets.get(session.name) || 0) % pending.length : 0;
        service.structuredOffsets.set(session.name, offset + OBSERVATIONS_PER_PANE);
        for (const [key, item] of pending.slice(offset).concat(pending.slice(0, offset)).slice(0, OBSERVATIONS_PER_PANE)) {
          const origin = originPane(session, item.origin, defaultAccount);
          const pane = origin || item.pane;
          if (!item.pane.codex_thread_id && pane.codex_thread_id === item.observation.session_id) {
            // A different pending Stop may have established this same pane binding.
            item.pane.codex_thread_id = pane.codex_thread_id;
            item.pane.source_transcript = pane.source_transcript;
            delete item.cursor;
          }
          const { offset: oldOffset, visits: oldVisits } = item.cursor || {};
          const evidence = await adapter.verifyStructuredStop(
            { ...item.pane, ...pane }, item.observation, item.cursor, origin === session ? session : undefined,
          );
          if (evidence.status === 'pending') {
            if (evidence.cursor !== item.cursor || evidence.cursor?.offset !== oldOffset || evidence.cursor?.visits !== oldVisits) {
              item.cursor = evidence.cursor;
              await service.persistSessions();
            }
          } else if (evidence.status === 'discard') {
            delete session.structured_stops[key];
            await service.persistSessions();
          } else if (evidence.status === 'terminal') {
            await prepareStructuredCompletion(service, session, evidence, {
              adapter, defaultAccount, pane, origin: item.origin, rawId: item.raw_id,
            });
          }
        }
        for (const entry of Object.values(session.structured_completions || {})) {
          if (entry.staged || entry.acknowledged) continue;
          if (!entry.durable) {
            entry.durable = true;
            try { await service.persistSessions(); } catch (error) { entry.durable = false; throw error; }
          }
          await service.spool('events', entry.event);
          entry.staged = true;
          try { await service.persistSessions(); } catch (error) { entry.staged = false; throw error; }
        }
      })).catch(() => service.log('structured completion processing failed'));
    }));
  } finally {
    service.structuredHooksPolling = false;
  }
}

async function acknowledgeStructuredCompletion(service, event) {
  const session = service.sessions[event.session];
  if (!session?.structured_completions) return;
  await service.withHookLock(session.name, async () => {
    const entry = Object.values(session.structured_completions).find(item => item.event.delivery_id === event.delivery_id);
    if (!entry || entry.acknowledged) return;
    const { id, state } = entry.event.submission || {};
    const record = session.accepted_submits?.[id];
    if (record?.structured_completion_id === event.delivery_id) {
      record.state = state;
      delete record.structured_completion_id;
    }
    if (session.protected_submit?.structured_completion_id === event.delivery_id) {
      session.protected_submit.state = state;
      delete session.protected_submit.structured_completion_id;
    }
    if (session.protected_submits?.[id]?.structured_completion_id === event.delivery_id) delete session.protected_submits[id];
    entry.acknowledged = true;
    try { await service.persistSessions(); } catch (error) { entry.acknowledged = false; throw error; }
  });
}

module.exports = { prepareStructuredCompletion, pollStructuredHooks, acknowledgeStructuredCompletion };
