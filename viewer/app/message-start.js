'use strict';

// All methods operate on authoritative records under the caller's thread lock. Callbacks
// mutate those records synchronously; save persists their changes in the same transaction.
const crypto = require('node:crypto');
const WINDOW_MS = 60_000;
const ENTER_ONLY_INTERVAL_MS = 5_000;
const PROVIDER_QUEUED_ALERT_MS = 10 * 60 * 1000;
const STATES = new Set(['absent', 'watching', 'started', 'unstarted', 'blocked', 'unavailable', 'unverified', 'stopped', 'retired']);
const TERMINAL = new Set(['started', 'unverified']);
const id = value => typeof value === 'string' && value.length > 0;
const current = chain => chain.attempts[chain.current];
// The machine never touches another text or a replaced terminal. Every other refusal can pass,
// so one unlucky reading must not end the retries for a message Wheelchair already typed.
const DRAFT_REASONS = ['foreign_text', 'draft_not_empty', 'draft_mismatch'];
const FINAL_REASONS = new Set([...DRAFT_REASONS, 'pane_changed', 'session_changed']);
function retryable(chain, a) {
  if (a.state === 'unstarted') return true;
  if (a.state === 'blocked') return Boolean(a.reason) && !FINAL_REASONS.has(a.reason);
  return a.state === 'unavailable' && chain.pasted === true && a.reason !== 'provider_queued';
}
// Only these two answers prove an empty box and a complete scan without a start.
const provenUnsent = a => a.state === 'unstarted' || (a.state === 'blocked' && a.reason === 'budget_exhausted');
// The first result starts the durable schedule; no retry is capped.
function enterRetryDue(start, last, now) {
  if (start == null || last == null) return true;
  const elapsed = now - start;
  const interval = elapsed < 60_000 ? ENTER_ONLY_INTERVAL_MS : elapsed < 660_000 ? 30_000 : 1_800_000;
  return now - last >= interval;
}

function create(deps) {
  const { save, admit, firstDelivery, beginTurn, releaseBusy, blockedInitial, report, call } = deps;
  const uuid = deps.uuid || crypto.randomUUID;
  const now = deps.now || Date.now;
  const persist = thread => save(thread);
  const get = target => target._message_start || null;
  const ownsGate = (target, chain) => target._message_start_gate === chain.chain_id && target.retain_queue === true;
  function releaseGate(target, chain) {
    if (ownsGate(target, chain)) { delete target.retain_queue; delete target._message_start_gate; return true; }
    return false;
  }
  function attempt(chain, kind, attemptId, paneGeneration, allow) {
    const payload = { version: 1, session_instance: chain.session_instance, pane_generation: paneGeneration,
      chain_id: chain.chain_id, attempt_id: attemptId, kind, window_ms: WINDOW_MS, text: chain.text };
    if (kind !== 'initial' && allow) payload.allow = { enter_only: Boolean(allow.enter_only), paste: Boolean(allow.paste) };
    chain.attempts[attemptId] = { payload, state: 'reserved' };
    chain.current = attemptId;
    return chain.attempts[attemptId];
  }
  async function reserve(thread, target, entry, { sessionInstance, paneGeneration, text = entry.text, sender = null } = {}) {
    if (get(target) || target.retain_queue || entry.submit_id || !id(entry.id) || !id(sessionInstance) || typeof text !== 'string') return null;
    const attemptId = uuid();
    const chain = { version: 1, chain_id: attemptId, session_instance: sessionInstance, target: target.name,
      entry: structuredClone(entry), text, sender: sender ? structuredClone(sender) : null,
      attempts: {}, current: attemptId, first_delivered: false, settled: false, ack_pending: false,
      automatic_used: false, last_enter_only_at: null,
      seen_negative: [] };
    attempt(chain, 'initial', attemptId, paneGeneration);
    entry.submit_id = attemptId;
    target._message_start = chain;
    target.retain_queue = true;
    target._message_start_gate = attemptId;
    await persist(thread);
    return chain;
  }
  function validEnvelope(chain, value, status) {
    return value && typeof value === 'object' && !Array.isArray(value)
      && (value.reason === undefined || typeof value.reason === 'string')
      && (value.action === undefined || ['paste', 'enter_only', 'none'].includes(value.action))
      && (value.no_keys === undefined || typeof value.no_keys === 'boolean')
      && (value.pasted === undefined || typeof value.pasted === 'boolean')
      && (value.pane_generation === undefined || (Number.isInteger(value.pane_generation) && value.pane_generation >= 0))
      && (value.turn_end_seq === undefined || (Number.isInteger(value.turn_end_seq) && value.turn_end_seq >= 0))
      && value.version === 1 && value.session_instance === chain.session_instance && value.chain_id === chain.chain_id
      && id(value.attempt_id) && !!chain.attempts[value.attempt_id] && STATES.has(value.state)
      && (status || value.state !== 'absent');
  }
  function validVerdict(chain, v) {
    return v && v.type === 'message-start-verdict' && id(v.delivery_id) && validEnvelope(chain, v, false)
      && ['started', 'unstarted', 'blocked', 'unavailable', 'unverified', 'stopped'].includes(v.state);
  }
  async function delivered(thread, target, chain, a, evidence) {
    if (chain.first_delivered) return;
    await firstDelivery(thread, target, chain.entry, a.payload, evidence);
    chain.first_delivered = true;
  }
  async function reportPending(thread, target, chain, state, reason) {
    if (chain.settled || target.live === false || state === 'stopped') return;
    chain.no_start_at ??= now();
    chain.last_no_start = { state, reason };
    if (reason === 'provider_queued') {
      chain.provider_queued_at ??= now();
      if (now() - chain.provider_queued_at < PROVIDER_QUEUED_ALERT_MS) return;
    } else if (!['pane_changed', 'session_changed'].includes(reason) && state !== 'retired'
        && now() - chain.no_start_at < WINDOW_MS) return;
    const draft = DRAFT_REASONS.includes(reason);
    const held = reason === 'paste_pending';
    const delivery = (!chain.pasted && !chain.first_delivered) || held ? 'not_sent' : 'may_have_been_received';
    await report(thread, target, chain, draft ? 'draft' : 'queue', { delivery });
  }
  async function finish(thread, target, chain, a, evidence) {
    if (chain.settled) return;
    await delivered(thread, target, chain, a, evidence);
    if (TERMINAL.has(evidence.state)) beginTurn(thread, target, chain, a, evidence);
    chain.settled = true; chain.result = evidence.state; chain.ack_pending = true;
    releaseGate(target, chain);
  }
  async function apply(thread, target, chain, value) {
    const a = chain.attempts[value.attempt_id];
    if (value.pasted === true) chain.pasted = true;
    if ((value.action === 'paste' || value.pasted === true) && a.payload.kind === 'automatic') {
      chain.automatic_used = true;
      const next = current(chain);
      if (next !== a && ['reserved', 'absent'].includes(next.state) && next.payload.allow) next.payload.allow.paste = false;
    }
    if (TERMINAL.has(value.state)) { a.state = value.state; await finish(thread, target, chain, a, value); return; }
    if (chain.settled || value.attempt_id !== chain.current) return;
    a.state = value.state;
    if (value.reason !== undefined) a.reason = value.reason;
    else delete a.reason;
    if (retryable(chain, a)) chain.enter_retry_started_at ??= now();
    if (value.state === 'watching' && value.no_keys !== true) {
      await delivered(thread, target, chain, a, value);
      deps.provisional?.(thread, target, chain, a, value);
    }
    if (value.state === 'unstarted') {
      await delivered(thread, target, chain, a, value);
      releaseBusy(thread, target, chain, a);
      await reportPending(thread, target, chain, value.state, value.reason);
    } else if (value.state === 'blocked') {
      const oldSpecific = ['paste_pending', 'paste_unconfirmed', 'held_takeover', 'takeover_ended', 'typed', 'client_keys',
        'pane_changed', 'session_changed', 'foreign_text', 'budget_exhausted', 'interrupted_before_enter'];
      const preKey = value.reason === 'not_ready' || (value.no_keys === true
        && (value.pasted !== undefined || !oldSpecific.includes(value.reason)));
      if (!chain.pasted && !chain.first_delivered && preKey &&
          (a.payload.kind === 'initial' || value.pasted === false)) {
        blockedInitial(thread, target, chain, a, value);
        chain.settled = true; chain.result = 'no-effect'; chain.ack_pending = true;
        releaseGate(target, chain);
      } else {
        if (value.reason === 'paste_pending') releaseBusy(thread, target, chain, a);
        await reportPending(thread, target, chain, value.state, value.reason);
      }
    } else if (['unavailable', 'stopped', 'retired'].includes(value.state)) {
      await reportPending(thread, target, chain, value.state, value.reason);
    }
  }

  async function settle(thread, target, value, { status = false, event = false } = {}) {
    const chain = get(target);
    if (!chain || !validEnvelope(chain, value, status) || (event && !validVerdict(chain, value))) return false;
    if (value.verdicts !== undefined && (!Array.isArray(value.verdicts) || !value.verdicts.every(v => validVerdict(chain, v)))) return false;
    if (!event && value.attempt_id !== chain.current) return false;
    const verdicts = [...(value.verdicts || []), ...(event ? [value] : [])];
    // Proof is always applied before negative or duplicate transport events.
    for (const v of verdicts.filter(v => TERMINAL.has(v.state))) await apply(thread, target, chain, v);
    if (!event && TERMINAL.has(value.state)) await apply(thread, target, chain, value);
    for (const v of verdicts.filter(v => !TERMINAL.has(v.state))) {
      if (!chain.seen_negative.includes(v.delivery_id)) {
        chain.seen_negative.push(v.delivery_id);
        await apply(thread, target, chain, v);
      }
    }
    if (!event && !TERMINAL.has(value.state)) await apply(thread, target, chain, value);
    if (status) {
      delete chain.lookup_failed_at;
    }
    await persist(thread);
    return true;
  }
  async function failure(thread, target) {
    const chain = get(target); if (!chain || chain.settled) return false;
    chain.lookup_failed_at ??= now();
    await reportPending(thread, target, chain, 'unavailable');
    await persist(thread); return true;
  }
  async function reportDue(thread, target) {
    const chain = get(target);
    if (!chain || chain.settled || !chain.last_no_start) return;
    await reportPending(thread, target, chain, chain.last_no_start.state, chain.last_no_start.reason);
    await persist(thread);
  }
  async function bind(thread, target, paneGeneration) {
    const chain = get(target); if (!chain || chain.settled || target.live === false) return null;
    const a = current(chain);
    if (!retryable(chain, a)) return null;
    const paste = provenUnsent(a) && !chain.automatic_used;
    if (!paste && !enterRetryDue(chain.enter_retry_started_at, chain.last_enter_only_at, now())) return null;
    // The retry goes to the terminal of now, which can be newer than the last attempt's.
    if (!await admit(thread, target, chain, { payload: { pane_generation: paneGeneration } })) return null;
    const nextId = uuid();
    const next = attempt(chain, 'automatic', nextId, paneGeneration,
      { enter_only: true, paste });
    await persist(thread); return next;
  }
  async function prepareSubmit(thread, target) {
    const chain = get(target); if (!chain || chain.settled || target.live === false) return null;
    const a = current(chain);
    if (a.state !== 'reserved' && a.state !== 'absent') return null;
    if (!ownsGate(target, chain) || !await admit(thread, target, chain, a)) return null;
    a.state = 'dispatching';
    a.dispatched_at = new Date(now()).toISOString();
    if (a.payload.kind === 'automatic' && a.payload.allow?.enter_only) chain.last_enter_only_at = now();
    await persist(thread);
    return a.payload;
  }
  async function replay(thread, target) {
    const payload = await prepareSubmit(thread, target);
    if (!payload) return null;
    try {
      const response = await call(thread, target, 'submit', payload);
      if (!await settle(thread, target, response)) await failure(thread, target);
      return response;
    } catch { await failure(thread, target); return null; }
  }
  async function lookup(thread, target, { scan = false } = {}) {
    const chain = get(target); if (!chain || chain.settled) return null;
    try {
      const response = await call(thread, target, 'status', { version: 1, session_instance: chain.session_instance, chain_id: chain.chain_id, attempt_id: chain.current, ...(scan ? { scan: 1 } : {}) });
      if (!await settle(thread, target, response, { status: true })) await failure(thread, target);
      return response;
    } catch { await failure(thread, target); return null; }
  }
  async function sendAck(thread, target, identity) {
    try {
      const response = await call(thread, target, 'ack', { version: 1, ...identity });
      return response?.version === 1 && response.session_instance === identity.session_instance
        && response.chain_id === identity.chain_id && response.acknowledged === true;
    } catch { return false; }
  }
  async function acknowledge(thread, target) {
    const chain = get(target);
    if (!chain?.ack_pending) return false;
    const identity = { session_instance: chain.session_instance, chain_id: chain.chain_id };
    const accepted = await sendAck(thread, target, identity);
    if (chain.result === 'no-effect') {
      if (!accepted) return false;
      const entry = target.queue?.find(item => item.id === chain.entry.id && item.submit_id === chain.chain_id);
      if (entry) {
        delete entry.submit_id;
        delete entry._message_start_submit;
      }
    } else if (!accepted) {
      (target._message_start_acks ||= []).push(identity);
    }
    delete target._message_start;
    await persist(thread);
    return accepted;
  }
  async function retryAcks(thread, target) {
    const pending = target._message_start_acks;
    if (!pending?.length) return;
    const keep = [];
    for (const identity of pending) if (!await sendAck(thread, target, identity)) keep.push(identity);
    if (keep.length === pending.length) return;
    if (keep.length) target._message_start_acks = keep;
    else delete target._message_start_acks;
    await persist(thread);
  }
  return { get, ownsGate, releaseGate, reserve, settle, failure, reportDue, bind, prepareSubmit, replay, lookup, acknowledge, retryAcks };
}
module.exports = { create, enterRetryDue, WINDOW_MS, ENTER_ONLY_INTERVAL_MS, PROVIDER_QUEUED_ALERT_MS };
