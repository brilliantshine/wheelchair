'use strict';

// All methods operate on authoritative records under the caller's thread lock. Callbacks
// mutate those records synchronously; save persists their changes in the same transaction.
const crypto = require('node:crypto');
const WINDOW_MS = 60_000;
const STATES = new Set(['absent', 'watching', 'started', 'unstarted', 'blocked', 'unavailable', 'unverified', 'stopped', 'retired']);
const TERMINAL = new Set(['started', 'unverified']);
const id = value => typeof value === 'string' && value.length > 0;
const current = chain => chain.attempts[chain.current];

function create(deps) {
  const { save, admit, firstDelivery, beginTurn, releaseBusy, blockedInitial, alert, resolveAlert, call } = deps;
  const uuid = deps.uuid || crypto.randomUUID;
  const now = deps.now || Date.now;
  const persist = thread => save(thread);
  const get = target => target._message_start || null;
  const ownsGate = (target, chain) => target._message_start_gate === chain.chain_id && target.retain_queue === true;
  function releaseGate(target, chain) {
    if (ownsGate(target, chain)) { delete target.retain_queue; delete target._message_start_gate; return true; }
    return false;
  }
  function attempt(chain, kind, attemptId, paneGeneration) {
    const payload = { version: 1, session_instance: chain.session_instance, pane_generation: paneGeneration,
      chain_id: chain.chain_id, attempt_id: attemptId, kind, window_ms: WINDOW_MS, text: chain.text };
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
      automatic_used: false, consumed_cards: [], seen_negative: [], authorization: null };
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
      && (value.no_keys === undefined || typeof value.no_keys === 'boolean')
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
  async function showAlert(thread, target, chain, reason) {
    const stopped = reason === 'stopped';
    if (!chain.alert || (stopped && chain.alert.reason !== 'stopped')
        || (reason === 'unavailable' && chain.authorization && !chain.authorization.attempt_id
          && chain.consumed_cards.includes(chain.alert.card_id))) {
      const previous = chain.alert;
      const cardId = await alert(thread, target, chain, reason, previous) || previous?.card_id;
      chain.alert = { card_id: cardId, reason, notified: true };
    }
  }
  async function finish(thread, target, chain, a, evidence) {
    if (chain.settled) return;
    await delivered(thread, target, chain, a, evidence);
    if (TERMINAL.has(evidence.state)) beginTurn(thread, target, chain, a, evidence);
    chain.settled = true; chain.result = evidence.state; chain.ack_pending = true;
    chain.authorization = null;
    if (chain.alert) resolveAlert(thread, target, chain, chain.alert);
    releaseGate(target, chain);
  }
  async function apply(thread, target, chain, value) {
    const a = chain.attempts[value.attempt_id];
    if (TERMINAL.has(value.state)) { a.state = value.state; await finish(thread, target, chain, a, value); return; }
    if (chain.settled || value.attempt_id !== chain.current) return;
    a.state = value.state;
    // A dismissal authorizes one attempt, including a replay of a positively absent ID.
    // Once that attempt reaches a no-start outcome, another dismissal is required.
    if (chain.authorization?.attempt_id === value.attempt_id
        && ['unstarted', 'blocked', 'unavailable', 'stopped'].includes(value.state)) {
      chain.authorization = null;
    }
    if (value.state === 'watching' && value.no_keys !== true) {
      await delivered(thread, target, chain, a, value);
      deps.provisional?.(thread, target, chain, a, value);
    }
    if (value.state === 'unstarted') {
      await delivered(thread, target, chain, a, value);
      releaseBusy(thread, target, chain, a);
      if (a.payload.kind !== 'initial' || chain.automatic_used) await showAlert(thread, target, chain, 'unstarted');
    } else if (value.state === 'blocked') {
      if (a.payload.kind === 'initial' && !chain.first_delivered && value.no_keys === true) {
        blockedInitial(thread, target, chain, a, value);
        chain.settled = true; chain.result = 'no-effect'; chain.ack_pending = true;
        releaseGate(target, chain);
      } else await showAlert(thread, target, chain, 'blocked');
    } else if (['unavailable', 'stopped', 'retired'].includes(value.state)) {
      await showAlert(thread, target, chain, value.state === 'stopped' ? 'stopped' : 'unavailable');
    } else if (value.state === 'absent' && target.live === false) await showAlert(thread, target, chain, 'stopped');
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
      if (target.live === false && !chain.settled) await showAlert(thread, target, chain, 'stopped');
    }
    await persist(thread);
    return true;
  }
  async function failure(thread, target) {
    const chain = get(target); if (!chain || chain.settled) return false;
    chain.lookup_failed_at ??= now();
    if (now() - chain.lookup_failed_at >= WINDOW_MS) await showAlert(thread, target, chain, target.live === false ? 'stopped' : 'unavailable');
    await persist(thread); return true;
  }
  async function consumeDismissal(thread, target, card) {
    const chain = get(target);
    if (!chain || chain.settled || !chain.alert || !card || card.id !== chain.alert.card_id || chain.consumed_cards.includes(card.id)
      || !card.answered || card.resolved_by !== 'user' || card.resolved_note !== 'Dismissed') return false;
    chain.consumed_cards.push(card.id);
    chain.authorization = target.live === false ? null : { card_id: card.id, attempt_id: null };
    await persist(thread); return true;
  }
  async function bind(thread, target, paneGeneration) {
    const chain = get(target); if (!chain || chain.settled || target.live === false) return null;
    const a = current(chain), auth = chain.authorization;
    if (auth?.attempt_id) return chain.attempts[auth.attempt_id];
    if (a.state === 'absent' && auth) {
      auth.attempt_id = chain.current;
      await persist(thread); return a;
    }
    if (a.state !== 'unstarted' && !(a.state === 'blocked' && auth)) return null;
    let kind;
    if (auth) kind = 'user';
    else if (!chain.alert && a.payload.kind === 'initial' && !chain.automatic_used) kind = 'automatic';
    else return null;
    const nextId = uuid();
    const next = attempt(chain, kind, nextId, paneGeneration);
    if (kind === 'automatic') chain.automatic_used = true;
    else auth.attempt_id = nextId;
    await persist(thread); return next;
  }
  async function prepareSubmit(thread, target) {
    const chain = get(target); if (!chain || chain.settled || target.live === false) return null;
    const a = current(chain);
    if (a.state !== 'reserved' && a.state !== 'absent') return null;
    if (a.state === 'absent' && chain.alert && chain.authorization?.attempt_id !== chain.current) return null;
    if (!ownsGate(target, chain) || !await admit(thread, target, chain, a)) return null;
    if (chain.alert && chain.authorization?.attempt_id === a.payload.attempt_id) {
      resolveAlert(thread, target, chain, chain.alert, 'Retry admitted');
      chain.alert = null;
    }
    a.state = 'dispatching';
    a.dispatched_at = new Date(now()).toISOString();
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
  return { get, ownsGate, releaseGate, reserve, settle, failure, consumeDismissal, bind, prepareSubmit, replay, lookup, acknowledge, retryAcks };
}
module.exports = { create, WINDOW_MS };
