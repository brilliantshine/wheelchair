'use strict';

// All methods operate on authoritative records under the caller's thread lock. Callbacks
// mutate those records synchronously; save persists their changes in the same transaction.
const crypto = require('node:crypto');
const WINDOW_MS = 60_000;
const ENTER_ONLY_INTERVAL_MS = 5_000;
const MAX_ENTER_ONLY = 2;
const MAX_AUTOMATIC_ATTEMPTS = 3;
const PROVIDER_QUEUED_ALERT_MS = 10 * 60 * 1000;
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
      automatic_used: false, automatic_attempts: 0, enter_only_count: 0, last_enter_only_at: null,
      consumed_cards: [], seen_negative: [], authorization: null };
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
  async function showAlert(thread, target, chain, reason, detailReason, extra) {
    const stopped = reason === 'stopped';
    const hasOpenAlert = Boolean(chain.alert && !chain.consumed_cards.includes(chain.alert.card_id));
    const moreSpecific = hasOpenAlert && chain.alert.reason !== 'stopped' && detailReason && detailReason !== chain.alert.detail_reason;
    if (!chain.alert || (stopped && chain.alert.reason !== 'stopped') || moreSpecific
        || (reason === 'unavailable' && chain.authorization && !chain.authorization.attempt_id
          && chain.consumed_cards.includes(chain.alert.card_id))) {
      const previous = chain.alert;
      const cardId = await alert(thread, target, chain, reason, previous, detailReason, extra) || previous?.card_id;
      chain.alert = { card_id: cardId, reason, ...(detailReason ? { detail_reason: detailReason } : {}), notified: true };
    }
  }
  function autoRetryBudget(chain) {
    if ((chain.automatic_attempts || 0) >= MAX_AUTOMATIC_ATTEMPTS) {
      return { enterAllowed: false, pasteAllowed: false, waitingCooldown: false, canRetry: false };
    }
    const enterUsed = chain.enter_only_count || 0;
    const waitingCooldown = enterUsed < MAX_ENTER_ONLY && chain.last_enter_only_at != null && (now() - chain.last_enter_only_at) < ENTER_ONLY_INTERVAL_MS;
    const enterAllowed = enterUsed < MAX_ENTER_ONLY && !waitingCooldown;
    const pasteAllowed = !chain.automatic_used;
    return { enterAllowed, pasteAllowed, waitingCooldown, canRetry: enterUsed < MAX_ENTER_ONLY || pasteAllowed };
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
    if (value.reason !== undefined) a.reason = value.reason;
    else delete a.reason;
    const isNotReady = value.state === 'blocked' && value.reason === 'not_ready';
    const isHeldTakeover = value.state === 'blocked' && value.reason === 'held_takeover';
    const isActionableVerdict = value.state !== 'watching' && value.state !== 'absent';
    if (a.payload.kind === 'automatic' && !isNotReady && !isHeldTakeover && !a.action_counted
        && ((value.action && value.action !== 'none') || isActionableVerdict)) {
      a.action_counted = value.action || 'none';
      if (value.action === undefined && value.state === 'unstarted') {
        chain.automatic_attempts = MAX_AUTOMATIC_ATTEMPTS;
      } else {
        chain.automatic_attempts = (chain.automatic_attempts || 0) + 1;
      }
      if (value.action === 'enter_only') {
        chain.enter_only_count = (chain.enter_only_count || 0) + 1;
        const dispatchedMs = a.dispatched_at ? Date.parse(a.dispatched_at) : NaN;
        chain.last_enter_only_at = Number.isFinite(dispatchedMs) ? dispatchedMs : now();
      } else if (value.action === 'paste') {
        chain.automatic_used = true;
      }
    }
    // A dismissal authorizes one attempt, including a replay of a positively absent ID.
    // Once that attempt reaches a no-start outcome, another dismissal is required.
    if (chain.authorization?.attempt_id === value.attempt_id
        && ['unstarted', 'blocked', 'unavailable', 'stopped'].includes(value.state)) {
      if (isNotReady) chain.authorization.attempt_id = null;
      else if (!isHeldTakeover) chain.authorization = null;
    }
    if (value.state === 'watching' && value.no_keys !== true) {
      await delivered(thread, target, chain, a, value);
      deps.provisional?.(thread, target, chain, a, value);
    }
    if (value.state === 'unstarted') {
      await delivered(thread, target, chain, a, value);
      releaseBusy(thread, target, chain, a);
      const budget = autoRetryBudget(chain);
      if (a.payload.kind === 'user' || !budget.canRetry) await showAlert(thread, target, chain, 'unstarted', 'unstarted', { noKeys: value.no_keys === true });
    } else if (value.state === 'blocked') {
      if (isNotReady) {
        if (a.payload.kind === 'initial' && !chain.first_delivered) {
          blockedInitial(thread, target, chain, a, value);
          chain.settled = true; chain.result = 'no-effect'; chain.ack_pending = true;
          releaseGate(target, chain);
        }
      } else if (isHeldTakeover) {
        // Hold quietly; status scan watches for started or takeover_ended.
      } else if (['paste_unconfirmed', 'paste_pending'].includes(value.reason)) {
        const budget = autoRetryBudget(chain);
        if (a.payload.kind === 'user' || !budget.canRetry) await showAlert(thread, target, chain, 'blocked', value.reason, { noKeys: value.no_keys === true });
      } else if (['takeover_ended', 'typed', 'client_keys', 'pane_changed', 'session_changed', 'foreign_text', 'budget_exhausted', 'interrupted_before_enter'].includes(value.reason)) {
        await showAlert(thread, target, chain, 'blocked', value.reason, { noKeys: value.no_keys === true });
      } else if (a.payload.kind === 'initial' && !chain.first_delivered && value.no_keys === true) {
        blockedInitial(thread, target, chain, a, value);
        chain.settled = true; chain.result = 'no-effect'; chain.ack_pending = true;
        releaseGate(target, chain);
      } else {
        await showAlert(thread, target, chain, 'blocked', value.reason, { noKeys: value.no_keys === true });
      }
    } else if (value.state === 'unavailable' && value.reason === 'provider_queued') {
      chain.provider_queued_at ??= now();
      if (now() - chain.provider_queued_at >= PROVIDER_QUEUED_ALERT_MS) {
        await showAlert(thread, target, chain, 'unavailable', 'provider_queued');
      }
    } else if (['unavailable', 'stopped', 'retired'].includes(value.state)) {
      await showAlert(thread, target, chain, value.state === 'stopped' ? 'stopped' : 'unavailable', value.reason, { noKeys: value.no_keys === true });
    } else if (value.state === 'absent' && target.live === false) {
      await showAlert(thread, target, chain, 'stopped', 'stopped');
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
    if (a.state === 'blocked' && a.reason === 'held_takeover') return null;
    const retryableBlocked = a.state === 'blocked' && ['paste_unconfirmed', 'paste_pending', 'not_ready'].includes(a.reason);
    if (a.state !== 'unstarted' && !retryableBlocked && !(a.state === 'blocked' && auth)) return null;
    let kind, allow;
    if (auth) {
      kind = 'user';
      allow = { enter_only: true, paste: true };
    } else if (!chain.alert && a.payload.kind !== 'user') {
      if (a.state === 'blocked' && a.reason === 'not_ready') {
        kind = a.payload.kind;
        allow = a.payload.allow ? { ...a.payload.allow } : undefined;
      } else {
        const budget = autoRetryBudget(chain);
        if (budget.waitingCooldown || (!budget.enterAllowed && !budget.pasteAllowed)) return null;
        kind = 'automatic';
        allow = { enter_only: budget.enterAllowed, paste: budget.pasteAllowed };
      }
    } else return null;
    const nextId = uuid();
    const next = attempt(chain, kind, nextId, paneGeneration, allow);
    if (kind === 'user') auth.attempt_id = nextId;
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
module.exports = { create, WINDOW_MS, ENTER_ONLY_INTERVAL_MS, MAX_ENTER_ONLY, MAX_AUTOMATIC_ATTEMPTS, PROVIDER_QUEUED_ALERT_MS };
