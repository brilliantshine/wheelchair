'use strict';

const { randomUUID } = require('crypto');
const ownPaste = require('./own-paste');

const messageStartNow = () => Number(process.hrtime.bigint() / 1000000n);

// The caller serializes all operations for a saved session identity.
function createMessageStart(deps) {
  const copy = value => JSON.parse(JSON.stringify(value));
  const now = () => deps.now();
  const load = async session => (await deps.load(session)) || { chains: {}, retired: {} };
  const save = async (session, data) => deps.save(session, copy(data));
  const verdicts = chain => Object.values(chain.attempts).flatMap(a => a.verdicts || []);
  const reply = (session, chainId, attemptId, state, reason, chain) => ({
    version: 1,
    session_instance: session,
    chain_id: chainId,
    attempt_id: attemptId,
    state,
    pasted: Boolean(chain?.attempts[attemptId]?.pasted ?? (chain?.attempts[attemptId]?.action === 'paste')),
    action: chain?.attempts[attemptId]?.action || 'none',
    ...(reason ? { reason } : {}),
    ...(chain ? { verdicts: copy(verdicts(chain)), ...(chain.attempts[attemptId]?.no_keys ? { no_keys: true } : {}) } : {}),
  });

  async function emit(session, data, chain, attempt, state, reason, metadata = {}) {
    if (state === 'blocked' && attempt.pasted && reason === 'not_ready') reason = 'paste_pending';
    if (attempt.state === 'started' && state !== 'started') return;
    if (attempt.state === state && attempt.reason === reason && attempt.verdicts?.length) return;
    attempt.state = state;
    attempt.reason = reason;
    const event = {
      type: 'message-start-verdict',
      version: 1,
      session_instance: session,
      chain_id: chain.id,
      attempt_id: attempt.id,
      state,
      pasted: Boolean(attempt.pasted ?? (attempt.action === 'paste')),
      action: attempt.action || 'none',
      ...(reason ? { reason } : {}),
      ...(attempt.pane_generation !== undefined ? { pane_generation: attempt.pane_generation } : {}),
      ...(metadata.turn_end_seq !== undefined ? { turn_end_seq: metadata.turn_end_seq } : {}),
      ...(typeof metadata.turn_id === 'string' ? { turn_id: metadata.turn_id } : {}),
      ...(typeof metadata.turn_state === 'string' ? { turn_state: metadata.turn_state } : {}),
      ...(attempt.no_keys ? { no_keys: true } : {}),
      delivery_id: deps.id ? deps.id() : randomUUID(),
    };
    (attempt.verdicts ||= []).push(event);
    await save(session, data);
    if (state === 'started' || state === 'unverified') await deps.started?.(session, copy(attempt), copy(event));
    try { await deps.spool(session, copy(event)); } catch { /* durable verdict is replayed later */ }
  }

  const canRecoverAttempt = (session, attempt, allowDraftRecovery) =>
    !attempt.may_enter && attempt.no_keys === false && allowDraftRecovery &&
    ((attempt.state === 'blocked' && attempt.reason === 'held_takeover') || !!deps.canRecoverDraft?.(session, attempt));
  const draftRecoveryEligible = (session, attempt) =>
    (attempt.state === 'blocked' && attempt.reason === 'held_takeover') ||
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
      if (evidence?.boundary && JSON.stringify(evidence.boundary) !== JSON.stringify(a.boundary)) {
        a.boundary = copy(evidence.boundary);
        await save(session, data);
      }
      if (evidence?.disposition === 'started') {
        await emit(session, data, chain, a, 'started', undefined, evidence);
        return { started: a };
      } else if (evidence?.disposition === 'provider_queued') queued = true;
      else if (evidence?.disposition !== 'no_match') unsafe = true;
    }
    return { unsafe, queued };
  }

  async function settleTakeoverIfEnded(session, data, chain, proof) {
    if (proof.started || proof.unsafe || proof.queued) return;
    if (await deps.isTakeoverLive?.(session)) return;
    for (const a of Object.values(chain.attempts)) {
      if (a.state === 'blocked' && a.reason === 'held_takeover') {
        await emit(session, data, chain, a, 'blocked', 'takeover_ended');
      }
    }
  }

  function normalizeObs(s) {
    if (typeof s.empty === 'boolean') {
      return {
        readable: Boolean(s.readable),
        empty: s.empty,
        focused: Boolean(s.focused),
        working: Boolean(s.working),
        overlay: Boolean(s.overlay),
        paste_indicator: Boolean(s.paste_indicator),
        paste_text: s.paste_text,
        text: typeof s.text === 'string' ? s.text : null,
      };
    }
    return {
      readable: Boolean(s.readable),
      empty: s.draft === '',
      focused: Boolean(s.focused),
      working: Boolean(s.working),
      overlay: Boolean(s.overlay),
      paste_indicator: Boolean(s.collapsed ?? s.paste_indicator),
      paste_text: s.paste_text,
      text: typeof s.text === 'string' ? s.text : (typeof s.draft === 'string' ? s.draft : null),
    };
  }

  function continuityFromObs(s, session, pane) {
    if (typeof s?.continuityNow === 'function') return s.continuityNow();
    if (s?.continuityNow && typeof s.continuityNow === 'object') return s.continuityNow;
    return {
      session_instance: s?.session_instance ?? session,
      pane_generation: s?.pane_generation ?? pane,
      physical: { server: null, target: null },
      typing_stamp: null,
      client_activity: null,
    };
  }

  async function observeNormalized(session, pane, keys) {
    let s;
    try { s = await deps.observe(session, pane, keys); } catch (error) {
      return { error: error?.code === 'typing_paused' ? 'held_takeover' : 'screen_unavailable' };
    }
    if (!s || s.session_instance !== session || s.pane_generation !== pane || !s.eligible) {
      return { error: 'screen_unsafe', raw: s };
    }
    return {
      ok: true,
      norm: normalizeObs(s),
      continuityNow: continuityFromObs(s, session, pane),
      raw: s,
    };
  }

  function latestPasteRecord(chain) {
    let best = null;
    for (const item of Object.values(chain.attempts)) {
      if (item.paste_record && (!best || (item.paste_record.pasted_at ?? 0) >= (best.pasted_at ?? 0))) {
        best = item.paste_record;
      }
    }
    return best;
  }

  async function guard(session, pane, text, mode, opts = {}) {
    if (mode === 'settled') {
      let settledError = null;
      let lastContinuity = null;
      const res = await ownPaste.settled(async () => {
        const r = await observeNormalized(session, pane, opts.keys);
        if (r.error) { settledError = r.error; return { readable: false }; }
        settledError = null;
        lastContinuity = r.continuityNow;
        return r.norm;
      }, {
        settleMs: opts.settleMs ?? deps.settleMs ?? 1500,
        pollMs: opts.settlePollMs ?? deps.settlePollMs ?? 100,
        now: deps.pollNow,
        sleep: deps.sleep,
      });
      if (settledError) return { ok: false, reason: settledError };
      if (!res.ok) {
        if (res.detail === 'not_empty' && !res.observation?.working) {
          return { ok: false, reason: 'draft_not_empty', detail: res.detail };
        }
        return { ok: false, reason: 'not_ready', detail: res.detail };
      }
      return { ok: true, norm: res.observation, continuityNow: lastContinuity };
    }
    if (mode === 'landed') {
      let landedError = null;
      let lastContinuity = null;
      const res = await ownPaste.pasteLanded(async () => {
        const r = await observeNormalized(session, pane, opts.keys);
        if (r.error) { landedError = r.error; return { focused: false, overlay: false, empty: true, paste_indicator: false }; }
        landedError = null;
        lastContinuity = r.continuityNow;
        return r.norm;
      }, {
        timeoutMs: deps.pasteLandTimeoutMs ?? 3000,
        stableMs: deps.pasteLandStableMs ?? 150,
        pollMs: deps.pasteLandPollMs ?? 100,
        now: deps.pollNow,
        sleep: deps.sleep,
      });
      if (landedError && !res.landed) return { ok: false, reason: landedError };
      if (!res.landed) return { ok: false, reason: 'paste_unconfirmed', observation: res.observation };
      return { ok: true, observation: res.observation, continuityNow: lastContinuity };
    }
    if (mode === 'may_enter') {
      const r = await observeNormalized(session, pane, opts.keys);
      if (r.error) return { ok: false, reason: r.error };
      const contRes = opts.pasteRecord
        ? ownPaste.continuity(r.continuityNow, opts.pasteRecord)
        : { ok: true };
      const may = ownPaste.mayEnter({
        settledBefore: true,
        landed: true,
        continuity: contRes,
        visible: r.norm.text,
        paste_text: r.norm.paste_text,
        payload: text,
        pasteRecord: opts.pasteRecord,
      });
      if (!may.ok) return { ok: false, reason: may.reason };
      if (r.norm.working || !r.norm.focused || r.norm.overlay || !r.norm.readable) {
        return { ok: false, reason: 'not_ready' };
      }
      return { ok: true, norm: r.norm, continuityNow: r.continuityNow };
    }
    return { ok: false, reason: 'screen_unsafe' };
  }

  async function retainedDraft(session, pane, text, record) {
    if (!record || await deps.isTakeoverLive?.(session)) return false;
    const obs = await observeNormalized(session, pane);
    if (obs.error || !obs.norm.readable || !obs.norm.focused || obs.norm.overlay || obs.norm.empty || obs.norm.working) return false;
    return ownPaste.mayEnter({ settledBefore: true, landed: true,
      continuity: ownPaste.continuity(obs.continuityNow, record), visible: obs.norm.text, paste_text: obs.norm.paste_text,
      payload: text, pasteRecord: record }).ok;
  }

  async function submit(req) {
    const { session_instance: session, chain_id: chainId, attempt_id: id, pane_generation: pane, text, kind, window_ms: window } = req;
    if (req.version !== 1 || !session || !chainId || !id || typeof text !== 'string' || !text ||
        pane == null || !['initial', 'automatic', 'user'].includes(kind) || !Number.isFinite(window) || window <= 0) {
      throw new Error('invalid request');
    }
    let allow;
    if (req.allow !== undefined) {
      if (kind === 'initial') throw new Error('invalid request');
      if (!req.allow || typeof req.allow !== 'object' || Array.isArray(req.allow) ||
          typeof req.allow.enter_only !== 'boolean' || typeof req.allow.paste !== 'boolean') {
        throw new Error('invalid request');
      }
      allow = { enter_only: req.allow.enter_only, paste: req.allow.paste };
    } else if (kind !== 'initial') {
      allow = { enter_only: true, paste: true };
    }

    const data = await load(session);
    if (data.retired[id] || data.retired[chainId]) return reply(session, chainId, id, 'retired');
    let chain = data.chains[chainId];
    const payload = {
      session_instance: session,
      chain_id: chainId,
      attempt_id: id,
      pane_generation: pane,
      text,
      kind,
      window_ms: window,
      version: 1,
      ...(allow ? { allow } : {}),
    };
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
    const a = chain.attempts[id] = {
      id,
      payload,
      pane_generation: pane,
      boundary: null,
      state: 'watching',
      may_enter: false,
      no_keys: true,
      action: 'none',
      elapsed: 0,
      last_sample: null,
      verdicts: [],
    };
    await save(session, data); // Reserve every identity, including no-key refusals.
    const refuse = async (state, reason) => {
      await emit(session, data, chain, a, state, reason);
      return reply(session, chainId, id, a.state, a.reason, chain);
    };
    if (chain.stopped) return refuse('stopped', 'session_stopped');
    let retryRefusal = null;
    if (kind !== 'initial') {
      const proof = await scan(session, data, chain);
      await settleTakeoverIfEnded(session, data, chain, proof);
      if (proof.started) {
        await refuse('blocked', 'earlier_attempt_started');
        return reply(session, chainId, id, 'started', 'earlier_attempt_started', chain);
      }
      if (proof.unsafe || proof.queued || Object.values(chain.attempts).some(attempt =>
          attempt.id !== id && ((!attempt.boundary && attempt.may_enter) ||
            (!attempt.may_enter && attempt.no_keys === false && draftRecoveryEligible(session, attempt) &&
              (!attempt.boundary || !canRecoverAttempt(session, attempt, !chain.stopped)))))) {
        retryRefusal = proof.queued ? 'provider_queued' : 'evidence_unavailable';
      }
      if (Object.values(chain.attempts).some(attempt => attempt.may_enter && attempt.state !== 'unstarted')) {
        retryRefusal ||= 'attempt_pending';
      }
    }
    if (await deps.isTakeoverLive?.(session)) return refuse('blocked', 'held_takeover');

    const keys = {};
    let mode = 'paste';
    let enterOnlyRecord = null;
    if (kind !== 'initial') {
      let obs1 = await observeNormalized(session, pane, keys);
      if (!obs1.error && obs1.norm.overlay && typeof deps.dismissOverlay === 'function') {
        try {
          if (await deps.dismissOverlay(session, pane, keys)) {
            obs1 = await observeNormalized(session, pane, keys);
          }
        } catch (error) {
          if (error?.code === 'typing_paused') return refuse('blocked', 'held_takeover');
        }
      }
      if (obs1.error) return refuse('blocked', obs1.error);
      if (!obs1.norm.readable || obs1.norm.overlay || !obs1.norm.focused) {
        return refuse('blocked', 'not_ready');
      }
      if (!obs1.norm.empty || obs1.norm.paste_indicator) {
        const prior = latestPasteRecord(chain);
        if (!prior) return refuse('blocked', 'foreign_text');
        const cont = ownPaste.continuity(obs1.continuityNow, prior);
        const may = ownPaste.mayEnter({ settledBefore: true, landed: true, continuity: cont,
          visible: obs1.norm.text, paste_text: obs1.norm.paste_text, payload: text, pasteRecord: prior });
        if (!may.ok) return refuse('blocked', may.reason);
        if (!allow.enter_only) return refuse('blocked', 'budget_exhausted');
        if (obs1.norm.working) return refuse('blocked', 'not_ready');
        mode = 'enter_only';
        enterOnlyRecord = prior;
      } else {
        if (retryRefusal) return refuse('unavailable', retryRefusal);
        if (!allow.paste) return refuse('blocked', 'budget_exhausted');
        if (kind === 'automatic' && deps.retryAllowed && !await deps.retryAllowed(session, Object.values(chain.attempts))) {
          return refuse('blocked', 'terminal_taken_over');
        }
      }
    }

    if (mode === 'paste') {
      if (typeof deps.dismissOverlay === 'function') {
        try {
          await deps.dismissOverlay(session, pane, keys);
        } catch (error) {
          if (error?.code === 'typing_paused') return refuse('blocked', 'held_takeover');
        }
      }
      const settled = await guard(session, pane, text, 'settled', { keys });
      if (!settled.ok) return refuse('blocked', settled.reason);
    }

    let boundary;
    try {
      a.scope = deps.scope ? copy(await deps.scope(session, pane)) : null;
      const clock = deps.pollNow || Date.now;
      const sleep = deps.sleep || (ms => new Promise(resolve => setTimeout(resolve, ms)));
      const startedAt = clock();
      const timeout = deps.boundaryTimeoutMs ?? 3000;
      do {
        try { boundary = await deps.boundary(session, pane, copy(a.scope), keys); }
        catch (error) {
          if (error?.code === 'typing_paused') throw error;
          boundary = null;
        }
        if (boundary || clock() - startedAt >= timeout) break;
        await sleep(Math.min(deps.boundaryPollMs ?? 100, timeout - (clock() - startedAt)));
      } while (true);
    } catch (error) {
      if (error?.code === 'typing_paused') return refuse('blocked', 'held_takeover');
      boundary = null;
    }
    if (!boundary && kind !== 'initial' && mode !== 'enter_only') return refuse('unavailable', 'boundary_unavailable');
    a.boundary = boundary || null;
    await save(session, data);

    let pasteContinuity = null;
    if (mode === 'paste') {
      const prePaste = await guard(session, pane, text, 'settled', { keys, settleMs: 0 });
      if (!prePaste.ok) return refuse('blocked', prePaste.reason);
      pasteContinuity = prePaste.continuityNow;
      a.no_keys = false;
      a.pasted = true;
      a.action = 'paste';
      await save(session, data); // Paste may take effect even if the call fails.
      try { await deps.paste(session, pane, text, keys); } catch (error) {
        if (error?.code === 'typing_paused') {
          a.no_keys = true;
          a.pasted = false;
          a.action = 'none';
          return refuse('blocked', 'held_takeover');
        }
        await emit(session, data, chain, a, 'blocked', 'paste_uncertain');
        return reply(session, chainId, id, a.state, a.reason, chain);
      }
      if (pasteContinuity) {
        a.paste_record = ownPaste.pasteRecord({
          ...pasteContinuity,
          landed_observation: null,
          now,
        });
        await save(session, data);
      }
      if (deps.pasteDelay) await deps.pasteDelay();
      const landed = await guard(session, pane, text, 'landed', { keys });
      if (!landed.ok) {
        await emit(session, data, chain, a, 'blocked', landed.reason);
        return reply(session, chainId, id, a.state, a.reason, chain);
      }
      if (a.paste_record) {
        a.paste_record.landed_observation = landed.observation;
        await save(session, data);
      } else if (landed.continuityNow) {
        a.paste_record = ownPaste.pasteRecord({
          ...landed.continuityNow,
          landed_observation: landed.observation,
          now,
        });
        await save(session, data);
      }
    }

    if (await deps.isTakeoverLive?.(session)) {
      await emit(session, data, chain, a, 'blocked', 'held_takeover');
      return reply(session, chainId, id, a.state, a.reason, chain);
    }

    const activeRecord = mode === 'paste' ? a.paste_record : enterOnlyRecord;
    const post = await guard(session, pane, text, 'may_enter', { keys, pasteRecord: activeRecord });
    if (!post.ok) {
      await emit(session, data, chain, a, 'blocked', post.reason);
      return reply(session, chainId, id, a.state, a.reason, chain);
    }

    const hadNoKeys = a.no_keys;
    const prevAction = a.action;
    a.may_enter = true;
    a.no_keys = false;
    if (mode === 'enter_only') a.action = 'enter_only';
    await save(session, data); // durable pre-Enter intent; crash is ambiguous

    if (await deps.isTakeoverLive?.(session)) {
      a.may_enter = false;
      a.no_keys = hadNoKeys;
      a.action = prevAction;
      return refuse('blocked', 'held_takeover');
    }

    const postIntent = await guard(session, pane, text, 'may_enter', { keys, pasteRecord: activeRecord });
    if (!postIntent.ok) {
      a.may_enter = false;
      a.no_keys = hadNoKeys;
      a.action = prevAction;
      return refuse('blocked', postIntent.reason);
    }

    try { await deps.enter(session, pane, keys); } catch (error) {
      if (error?.code === 'typing_paused') {
        a.may_enter = false;
        if (mode === 'enter_only') {
          a.no_keys = hadNoKeys;
          a.action = prevAction;
        }
        return refuse('blocked', 'held_takeover');
      }
      await emit(session, data, chain, a, 'unavailable', 'enter_uncertain');
      return reply(session, chainId, id, a.state, a.reason, chain);
    }
    await (deps.sleep || (ms => new Promise(resolve => setTimeout(resolve, ms))))(deps.enterClearMs ?? 150);
    const proofAfterEnter = await scan(session, data, chain);
    if (!proofAfterEnter.started && await retainedDraft(session, pane, text, activeRecord)) {
      await emit(session, data, chain, a, 'blocked', 'paste_pending');
    } else if (!proofAfterEnter.started && !boundary) {
      const after = await observeNormalized(session, pane);
      if (!after.error && after.norm.readable && after.norm.empty) await emit(session, data, chain, a, 'unverified', 'boundary_unavailable');
    } else if (!proofAfterEnter.started) { a.last_sample = null; a.last_nonworking = false; await save(session, data); }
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
    if (shouldScan) {
      const proof = await scan(session, data, chain);
      await settleTakeoverIfEnded(session, data, chain, proof);
    }
    const a = chain.attempts[id];
    return reply(session, chainId, id, a?.state || 'absent', a?.reason, chain);
  }

  async function sample(session) {
    const data = await load(session);
    for (const chain of Object.values(data.chains)) {
      const proof = await scan(session, data, chain);
      await settleTakeoverIfEnded(session, data, chain, proof);
      for (const a of Object.values(chain.attempts)) {
        if (a.state !== 'watching' || !a.may_enter) continue;
        let obs;
        try { obs = await deps.observe(session, a.pane_generation); } catch { obs = null; }
        const t = now(), last = a.last_sample;
        // A delayed sample or downtime contributes no elapsed time.
        if (obs?.readable === true && obs.session_instance === session && obs.pane_generation === a.pane_generation &&
            obs.working !== true && a.last_nonworking && last != null && t >= last && t - last <= deps.cadenceMs * 2) {
          a.elapsed += t - last;
        }
        a.last_sample = obs?.readable === true && obs.session_instance === session && obs.pane_generation === a.pane_generation ? t : null;
        a.last_nonworking = a.last_sample !== null && obs.working !== true;
        if (!proof.started && await retainedDraft(session, a.pane_generation, a.payload.text, a.paste_record || latestPasteRecord(chain))) {
          await emit(session, data, chain, a, 'blocked', 'paste_pending');
        } else if (!proof.started && !proof.queued && a.elapsed >= a.payload.window_ms) {
          if (proof.unsafe) await emit(session, data, chain, a, 'unavailable', 'evidence_unavailable');
          else await emit(session, data, chain, a, 'unstarted', 'window_elapsed');
        }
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
    if (chain) {
      data.retired[id] = true;
      for (const key of Object.keys(chain.attempts)) data.retired[key] = true;
      delete data.chains[id];
      await save(session, data);
    }
    return { version: 1, session_instance: session, chain_id: id, acknowledged: true };
  }

  async function hasId(session, id) {
    const data = await load(session);
    return !!data.retired[id] || Object.values(data.chains).some(c => !!c.attempts[id]);
  }

  async function recover(session) {
    const data = await load(session);
    for (const chain of Object.values(data.chains)) {
      for (const a of Object.values(chain.attempts)) {
        a.last_sample = null;
        a.last_nonworking = false;
        if (a.state === 'watching' && !a.may_enter) {
          let reason = 'interrupted_before_enter';
          if (a.no_keys === false && a.paste_record) {
            try {
              const obs = await deps.observe(session, a.pane_generation);
              if (obs && obs.session_instance === session && obs.pane_generation === a.pane_generation) {
                const current = continuityFromObs(obs, session, a.pane_generation);
                if (ownPaste.continuity(current, a.paste_record).ok) {
                  reason = 'paste_pending';
                }
              }
            } catch { /* pane unavailable -> interrupted_before_enter */ }
          }
          await emit(session, data, chain, a, 'blocked', reason);
        }
      }
      await replay(session, chain);
    }
    await save(session, data);
  }

  return { submit, status, ack, sample, stop, hasId, recover };
}

module.exports = { createMessageStart, messageStartNow };
