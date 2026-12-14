'use strict';

const { randomUUID } = require('crypto');
const messageStartNow = () => Number(process.hrtime.bigint() / 1000000n);

// The caller serializes all operations for a saved session identity.
function createMessageStart(deps) {
  const copy = value => JSON.parse(JSON.stringify(value));
  const now = () => deps.now();
  const load = async session => (await deps.load(session)) || { chains: {}, retired: {} };
  const save = async (session, data) => deps.save(session, copy(data));
  const verdicts = chain => Object.values(chain.attempts).flatMap(a => a.verdicts || []);
  const reply = (session, chainId, attemptId, state, reason, chain) => ({
    version: 1, session_instance: session, chain_id: chainId, attempt_id: attemptId,
    state, ...(reason ? { reason } : {}), ...(chain ? { verdicts: copy(verdicts(chain)), ...(chain.attempts[attemptId]?.no_keys ? { no_keys: true } : {}) } : {})
  });
  async function emit(session, data, chain, attempt, state, reason, metadata = {}) {
    if (attempt.state === 'started' && state !== 'started') return;
    if (attempt.state === state && attempt.reason === reason && attempt.verdicts?.length) return;
    attempt.state = state;
    attempt.reason = reason;
    const event = { type: 'message-start-verdict', version: 1, session_instance: session,
      chain_id: chain.id, attempt_id: attempt.id, state, ...(reason ? { reason } : {}),
      ...(attempt.pane_generation !== undefined ? { pane_generation: attempt.pane_generation } : {}),
      ...(metadata.turn_end_seq !== undefined ? { turn_end_seq: metadata.turn_end_seq } : {}),
      ...(typeof metadata.turn_id === 'string' ? { turn_id: metadata.turn_id } : {}),
      ...(typeof metadata.turn_state === 'string' ? { turn_state: metadata.turn_state } : {}),
      ...(attempt.no_keys ? { no_keys: true } : {}),
      delivery_id: deps.id ? deps.id() : randomUUID() };
    (attempt.verdicts ||= []).push(event);
    await save(session, data);
    if (state === 'started' || state === 'unverified') await deps.started?.(session, copy(attempt), copy(event));
    try { await deps.spool(session, copy(event)); } catch { /* durable verdict is replayed later */ }
  }
  const canRecoverAttempt = (session, attempt, allowDraftRecovery) =>
    !attempt.may_enter && attempt.no_keys === false && allowDraftRecovery && !!deps.canRecoverDraft?.(session, attempt);
  const draftRecoveryEligible = (session, attempt) =>
    !!(deps.draftRecoveryEligible || deps.canRecoverDraft)?.(session, attempt);
  async function scan(session, data, chain, allowDraftRecovery = !chain.stopped) {
    const attempts = Object.values(chain.attempts);
    const started = attempts.find(a => a.state === 'started');
    if (started) return { started };
    let unsafe = false, queued = false;
    // Check each boundary until one proves a start. An earlier ambiguous read cannot rule it out.
    for (const a of attempts) {
      if (!a.boundary) continue;
      // The provider can record a pasted draft as a turn even when Enter was not watched.
      const recoverDraft = canRecoverAttempt(session, a, allowDraftRecovery);
      if (!a.may_enter && !recoverDraft) continue;
      let evidence;
      try { evidence = await deps.evidence(session, copy(a)); } catch { evidence = null; }
      if (evidence?.boundary && JSON.stringify(evidence.boundary) !== JSON.stringify(a.boundary)) { a.boundary = copy(evidence.boundary); await save(session, data); }
      if (evidence?.disposition === 'started') {
        await emit(session, data, chain, a, 'started', undefined, evidence);
        return { started: a };
      } else if (evidence?.disposition === 'provider_queued') queued = true;
      else if (evidence?.disposition !== 'no_match') unsafe = true;
    }
    return { unsafe, queued };
  }
  async function guard(session, pane, text, mode, freshPaste, keys) {
    let s;
    try { s = await deps.observe(session, pane, keys); } catch { return 'screen_unavailable'; }
    if (!s || s.session_instance !== session || s.pane_generation !== pane || !s.eligible ||
        s.working !== false || s.focused !== true || s.readable !== true) return 'screen_unsafe';
    if (mode === 'paste') return s.draft === '' ? null : 'draft_not_empty';
    if (typeof s.draft === 'string' && s.draft.trimEnd() === text.trimEnd()) return null;
    if (freshPaste && (s.collapsed === true || s.wrappedPaste === text.trimEnd())) return null;
    return 'draft_mismatch';
  }
  async function submit(req) {
    const { session_instance: session, chain_id: chainId, attempt_id: id, pane_generation: pane, text, kind, window_ms: window } = req;
    if (req.version !== 1 || !session || !chainId || !id || typeof text !== 'string' || !text ||
        pane == null || !['initial', 'automatic', 'user'].includes(kind) || !Number.isFinite(window) || window <= 0) throw new Error('invalid request');
    const data = await load(session);
    if (data.retired[id] || data.retired[chainId]) return reply(session, chainId, id, 'retired');
    let chain = data.chains[chainId];
    const payload = { session_instance: session, chain_id: chainId, attempt_id: id, pane_generation: pane, text, kind, window_ms: window, version: 1 };
    for (const c of Object.values(data.chains)) {
      const existing = c.attempts[id];
      if (existing) {
        if (JSON.stringify(existing.payload) !== JSON.stringify(payload)) throw new Error('attempt identity conflict');
        await replay(session, c);
        return reply(session, c.id, id, existing.state, existing.reason, c);
      }
    }
    if (!chain && (kind !== 'initial' || chainId !== id)) throw new Error('unknown chain');
    if (chain && kind === 'initial') throw new Error('initial already exists');
    chain ||= data.chains[chainId] = { id: chainId, attempts: {} };
    const a = chain.attempts[id] = { id, payload, pane_generation: pane, boundary: null,
      state: 'watching', may_enter: false, no_keys: true, elapsed: 0, last_sample: null, verdicts: [] };
    await save(session, data); // Reserve every identity, including no-key refusals.
    const refuse = async (state, reason) => {
      await emit(session, data, chain, a, state, reason);
      return reply(session, chainId, id, a.state, a.reason, chain);
    };
    if (chain.stopped) return refuse('stopped', 'session_stopped');
    if (kind !== 'initial') {
      const proof = await scan(session, data, chain);
      if (proof.started) { await refuse('blocked', 'earlier_attempt_started'); return reply(session, chainId, id, 'started', 'earlier_attempt_started', chain); }
      if (proof.unsafe || proof.queued || Object.values(chain.attempts).some(attempt =>
          attempt.id !== id && ((!attempt.boundary && attempt.may_enter) ||
            (!attempt.may_enter && attempt.no_keys === false && draftRecoveryEligible(session, attempt) &&
              (!attempt.boundary || !canRecoverAttempt(session, attempt, !chain.stopped))))))
        return refuse('unavailable', proof.queued ? 'provider_queued' : 'evidence_unavailable');
      if (Object.values(chain.attempts).some(a => a.may_enter && a.state !== 'unstarted'))
        return refuse('unavailable', 'attempt_pending');
    }
    if (kind === 'automatic' && deps.retryAllowed && !await deps.retryAllowed(session, Object.values(chain.attempts)))
      return refuse('blocked', 'terminal_taken_over');
    const keys = {};
    let reason = await guard(session, pane, text, 'paste', false, keys);
    let standalone = false;
    if (reason === 'draft_not_empty' && kind !== 'initial') {
      reason = await guard(session, pane, text, 'enter', false, keys);
      standalone = !reason;
    }
    if (reason) return refuse('blocked', reason);
    let boundary;
    try {
      a.scope = deps.scope ? copy(await deps.scope(session, pane)) : null;
      boundary = await deps.boundary(session, pane, copy(a.scope), keys);
    } catch { boundary = null; }
    if (!boundary && kind !== 'initial') return refuse('unavailable', 'boundary_unavailable');
    a.boundary = boundary || null;
    await save(session, data);
    reason = await guard(session, pane, text, standalone ? 'enter' : 'paste', false, keys);
    if (reason) { await emit(session, data, chain, a, 'blocked', reason); return reply(session, chainId, id, a.state, reason, chain); }
    if (!standalone) {
      a.no_keys = false;
      await save(session, data); // Paste may take effect even if the call fails.
      reason = await guard(session, pane, text, 'paste', false, keys);
      if (reason) { a.no_keys = true; return refuse('blocked', reason); }
      try { await deps.paste(session, pane, text, keys); } catch {
        await emit(session, data, chain, a, 'blocked', 'paste_uncertain');
        return reply(session, chainId, id, a.state, a.reason, chain);
      }
      await deps.pasteDelay();
    }
    reason = await guard(session, pane, text, 'enter', !standalone, keys);
    if (reason) { await emit(session, data, chain, a, 'blocked', reason); return reply(session, chainId, id, a.state, reason, chain); }
    const hadNoKeys = a.no_keys;
    a.may_enter = true;
    a.no_keys = false;
    await save(session, data); // durable pre-Enter intent; crash is ambiguous
    reason = await guard(session, pane, text, 'enter', !standalone, keys);
    if (reason) { a.may_enter = false; a.no_keys = hadNoKeys; return refuse('blocked', reason); }
    try { await deps.enter(session, pane, keys); } catch {
      await emit(session, data, chain, a, 'unavailable', 'enter_uncertain');
      return reply(session, chainId, id, a.state, a.reason, chain);
    }
    if (!boundary) await emit(session, data, chain, a, 'unverified', 'boundary_unavailable');
    else { a.last_sample = null; a.last_nonworking = false; await save(session, data); }
    return reply(session, chainId, id, a.state, a.reason, chain);
  }
  async function replay(session, chain) {
    for (const event of verdicts(chain)) {
      try { await deps.spool(session, copy(event)); } catch { /* retry on recovery or replay */ }
    }
  }
  async function status({ session_instance: session, chain_id: chainId, attempt_id: id, scan: shouldScan = false }) {
    const data = await load(session), chain = data.chains[chainId];
    if (!chain) return reply(session, chainId, id, data.retired[id] || data.retired[chainId] ? 'retired' : 'absent');
    if (shouldScan) await scan(session, data, chain);
    const a = chain.attempts[id];
    return reply(session, chainId, id, a?.state || 'absent', a?.reason, chain);
  }
  async function sample(session) {
    const data = await load(session);
    for (const chain of Object.values(data.chains)) {
      const proof = await scan(session, data, chain);
      for (const a of Object.values(chain.attempts)) {
        if (a.state !== 'watching' || !a.may_enter) continue;
        let obs;
        try { obs = await deps.observe(session, a.pane_generation); } catch { obs = null; }
        const t = now(), last = a.last_sample;
        // A delayed sample or downtime contributes no elapsed time.
        if (obs?.readable === true && obs.session_instance === session && obs.pane_generation === a.pane_generation &&
            obs.working !== true && a.last_nonworking && last != null && t >= last && t - last <= deps.cadenceMs * 2) a.elapsed += t - last;
        a.last_sample = obs?.readable === true && obs.session_instance === session && obs.pane_generation === a.pane_generation ? t : null;
        a.last_nonworking = a.last_sample !== null && obs.working !== true;
        if (proof.unsafe) await emit(session, data, chain, a, 'unavailable', 'evidence_unavailable');
        else if (!proof.started && !proof.queued && a.elapsed >= a.payload.window_ms) await emit(session, data, chain, a, 'unstarted', 'window_elapsed');
        else await save(session, data);
      }
    }
  }
  async function stop(session) {
    const data = await load(session);
    for (const chain of Object.values(data.chains)) {
      const proof = await scan(session, data, chain, false);
      chain.stopped = true;
      await save(session, data);
      if (!proof.started) for (const a of Object.values(chain.attempts)) {
        if (a.may_enter && a.state !== 'started') await emit(session, data, chain, a, 'stopped', 'session_stopped');
      }
    }
  }
  async function ack({ session_instance: session, chain_id: id }) {
    const data = await load(session), chain = data.chains[id];
    if (chain) { data.retired[id] = true; for (const key of Object.keys(chain.attempts)) data.retired[key] = true; delete data.chains[id]; await save(session, data); }
    return { version: 1, session_instance: session, chain_id: id, acknowledged: true };
  }
  async function hasId(session, id) {
    const data = await load(session);
    return !!data.retired[id] || Object.values(data.chains).some(c => !!c.attempts[id]);
  }
  async function recover(session) { const data = await load(session); for (const chain of Object.values(data.chains)) { for (const a of Object.values(chain.attempts)) { a.last_sample = null; a.last_nonworking = false; if (a.state === 'watching' && !a.may_enter) await emit(session, data, chain, a, 'blocked', 'interrupted_before_enter'); } await replay(session, chain); } await save(session, data); }
  return { submit, status, ack, sample, stop, hasId, recover };
}
module.exports = { createMessageStart, messageStartNow };
