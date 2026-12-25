'use strict';

const crypto = require('node:crypto');
const { appError } = require('./state.js');
const { special } = require('./assistant.js');
const { validate } = require('./card.js');
const { stripCredentials } = require('../pages/credential-guard.js');

const REQUEST_LIFETIME_MS = 60 * 60 * 1000;
const RECEIPT_RETENTION_MS = 9 * 60 * 60 * 1000;
const CLOCK_BOUND_MS = 60 * 1000;
const MAX_RECHECKS = 20;
const ACTIVE_STATES = new Set(['pre_dispatch', 'registering', 'waiting', 'cancelling']);
const DEFINITIVE_STATES = new Set(['supplied', 'expired', 'cancelled', 'refused']);
const TERMINAL_STATES = new Set(['unavailable', 'blocked', 'supplied', 'expired', 'cancelled', 'unconfirmed', 'refused']);
const VALID_REFUSAL_CODES = new Set(['approval_required', 'stale_revision', 'invalid_operation']);

function nowMs(hub) {
  return typeof hub.now === 'function' ? hub.now() : Date.now();
}

function sanitizeDisplayString(val, maxLen = 200) {
  if (typeof val !== 'string') return '';
  const cleaned = stripCredentials(val.replace(/[\x00-\x1f\x7f]/g, ' ').trim());
  return cleaned.slice(0, maxLen).trim();
}

async function callBroker(hub, machine, body) {
  try {
    if (hub.client && typeof hub.client.privateSecret === 'function') {
      return await hub.client.privateSecret(machine, body);
    }
    const res = await hub.call(machine, '/v1/private-secret', 'POST', body);
    return res && typeof res === 'object' ? res : { ok: false, error: 'invalid broker response' };
  } catch (error) {
    return { ok: false, error: error?.message || 'broker unreachable', networkError: true };
  }
}

function sameMetadata(adm, card) {
  return adm.tool_id === card.tool_id
    && adm.revision === card.revision
    && adm.why === card.why
    && (adm.operation_id || null) === (card.operation_id || null)
    && Boolean(adm.replaces_exposed_key) === Boolean(card.replaces_exposed_key);
}

function defaultRefusalReason(reasonCode) {
  if (reasonCode === 'approval_required') {
    return 'Approve this destination on your trusted private-entry page before collecting a secret.';
  }
  if (reasonCode === 'stale_revision') {
    return 'This tool revision is no longer current. Refresh tool definitions and request a new code.';
  }
  if (reasonCode === 'invalid_operation') {
    return 'The requested operation is not approved for this tool revision.';
  }
  return 'Owner approval is required or this tool revision is not approved on the private-entry service.';
}

function sanitizedCardData(adm, hub, overrideState) {
  const state = overrideState ?? (adm.outage && ACTIVE_STATES.has(adm.state) ? 'unavailable' : adm.state);
  const data = {
    tool_id: adm.tool_id,
    revision: adm.revision,
    why: adm.why,
    ...(adm.operation_id ? { operation_id: adm.operation_id } : {}),
    ...(adm.replaces_exposed_key ? { replaces_exposed_key: true } : {}),
    state,
    machine: adm.machine,
    ...(adm.tool_label ? { tool_label: adm.tool_label } : {}),
    ...(adm.origin ? { origin: adm.origin } : {}),
    ...(adm.operation_label ? { operation_label: adm.operation_label } : {}),
    ...(adm.reason_code ? { reason_code: adm.reason_code } : {}),
    ...(typeof adm.hub_deadline === 'number' ? { expires_at: adm.hub_deadline } : {}),
  };
  if (adm.reason) {
    data.reason = adm.reason;
  } else if (state === 'refused') {
    data.reason = defaultRefusalReason(adm.reason_code);
  } else if (state === 'unavailable') {
    data.reason = 'The private-entry service is unreachable. Wait for it to reconnect or try again later.';
  }
  if (state === 'waiting' && adm.code) data.code = adm.code;
  if (state === 'supplied' && typeof adm.grant_expires_at === 'number' && adm.grant_expires_at > nowMs(hub)) {
    data.grant_expires_at = adm.grant_expires_at;
  }
  return data;
}

function syncCard(hub, thread, adm, { create = false, deliveryId = null, overrideState } = {}) {
  const { addCard } = require('./cards.js');
  let card = adm.card_id ? (thread.cards || []).find((c) => c.id === adm.card_id) : null;
  if (!card && create) {
    card = addCard(thread, {
      kind: 'private_secret',
      tool_id: adm.tool_id,
      revision: adm.revision,
      why: adm.why,
      ...(adm.operation_id ? { operation_id: adm.operation_id } : {}),
      data: sanitizedCardData(adm, hub, overrideState),
    }, { session: adm.session, role: 'lead', deliveryId: deliveryId || undefined });
    adm.card_id = card.id;
  }
  if (!card) return null;
  const data = sanitizedCardData(adm, hub, overrideState);
  card.data = data;
  card.state = data.state;
  if (TERMINAL_STATES.has(adm.state)) card.answered = true;
  return card;
}

function noticeText(adm, state) {
  const label = adm.tool_label || adm.tool_id;
  const id = adm.card_id || adm.admission_id;
  switch (state) {
    case 'supplied': return `[card ${id}] private secret supplied for ${label}`;
    case 'cancelled': return `[card ${id}] declined`;
    case 'expired': return `[card ${id}] private secret request expired`;
    case 'refused': return `[card ${id}] private secret request refused (owner approval required or revision not approved)`;
    case 'unconfirmed': return `[card ${id}] private secret request closed (supply unconfirmed)`;
    case 'unavailable': return `[card ${id}] private secret service unavailable`;
    default: return `[card ${id}] private secret request ${state}`;
  }
}

function enqueueNotice(hub, thread, adm, state, dedupKey) {
  if (adm.local_run_id !== thread.local_run_id) return null;
  if (thread.archived || require('./handoff.js').frozen(hub, thread)) return null;
  thread.private_secret_notice_keys ||= [];
  if (thread.private_secret_notice_keys.includes(dedupKey)) return null;
  const leads = (thread.sessions || []).filter((s) => s.role === 'lead' && !s.succession_candidate && !s.succession_failed);
  const sameRunLeads = leads.filter((s) => s.local_run_id === adm.local_run_id);
  const pool = sameRunLeads.length ? sameRunLeads : leads;
  const current = require('./lead-recipient.js').currentLiveLead(thread);
  const lead = (pool.includes(current) && current) || [...pool].reverse().find((s) => s.live) || pool[pool.length - 1];
  if (!lead) return null;
  thread.private_secret_notice_keys.push(dedupKey);
  lead.queue ||= [];
  thread.queues ||= {};
  const entry = {
    id: crypto.randomUUID(),
    submit_id: crypto.randomUUID(),
    text: noticeText(adm, state),
    source: 'card',
    at: new Date().toISOString(),
    private_secret_notice: true,
    local_run_id: adm.local_run_id,
    dedup_key: dedupKey,
  };
  lead.queue.push(entry);
  thread.queues[lead.name] = lead.queue;
  return lead.name;
}

function applyBrokerOutcomeLocked(hub, thread, adm, res, { deliveryId = null, allowCreate = true } = {}) {
  if (!res || res.ok !== true || typeof res.instance !== 'string' || !res.instance || typeof res.state !== 'string') {
    return { changed: false, deliverTo: null };
  }
  if (!adm.dispatch || typeof adm.dispatch.instance !== 'string' || !adm.dispatch.instance) {
    return { changed: false, deliverTo: null };
  }

  const sameInstance = res.instance === adm.dispatch.instance;
  const canCreate = allowCreate && adm.local_run_id === thread.local_run_id;

  if (!sameInstance) {
    if (res.state !== 'restarted') {
      return { changed: false, deliverTo: null };
    }
    if (DEFINITIVE_STATES.has(adm.state)) {
      return { changed: false, deliverTo: null };
    }
    if (adm.state === 'unconfirmed') {
      if (adm.restarted_confirmed) return { changed: false, deliverTo: null };
      adm.restarted_confirmed = true;
      return { changed: true, deliverTo: null };
    }
    adm.state = 'unconfirmed';
    adm.outage = false;
    adm.restarted_confirmed = true;
    delete adm.code;
    delete adm.grant_expires_at;
    adm.reason = 'The private-entry service restarted before confirming the request.';
    syncCard(hub, thread, adm, { create: canCreate, deliveryId });
    const dedupKey = `private_secret:${adm.admission_id}:unconfirmed`;
    const deliverTo = enqueueNotice(hub, thread, adm, 'unconfirmed', dedupKey);
    return { changed: true, deliverTo };
  }

  if (res.state === 'restarted') {
    return { changed: false, deliverTo: null };
  }

  if (res.tool_label) {
    const label = sanitizeDisplayString(res.tool_label, 128);
    if (label) adm.tool_label = label;
  }
  if (res.origin) {
    const origin = sanitizeDisplayString(res.origin, 256);
    if (origin) adm.origin = origin;
  }
  if (res.operation_label) {
    const opLabel = sanitizeDisplayString(res.operation_label, 128);
    if (opLabel) adm.operation_label = opLabel;
  }

  if (res.state === 'pending') {
    if (DEFINITIVE_STATES.has(adm.state) || adm.state === 'unconfirmed') return { changed: false, deliverTo: null };
    adm.outage = false;
    delete adm.reason;
    if (adm.cancel_requested) {
      adm.state = 'cancelling';
      delete adm.code;
    } else {
      adm.state = 'waiting';
      adm.code = res.code;
    }
    syncCard(hub, thread, adm, { create: canCreate, deliveryId });
    return { changed: true, deliverTo: null };
  }

  if (res.state === 'missing') {
    if (DEFINITIVE_STATES.has(adm.state) || adm.state === 'unconfirmed') return { changed: false, deliverTo: null };
    const wasOutage = Boolean(adm.outage);
    adm.outage = false;
    if (adm.card_id && wasOutage) syncCard(hub, thread, adm, { create: false });
    return { changed: wasOutage, deliverTo: null };
  }

  if (DEFINITIVE_STATES.has(res.state)) {
    if (DEFINITIVE_STATES.has(adm.state)) return { changed: false, deliverTo: null };
    const wasUnconfirmed = adm.state === 'unconfirmed';
    adm.state = res.state;
    adm.outage = false;
    delete adm.code;
    if (res.state === 'refused') {
      if (typeof res.reason_code === 'string' && VALID_REFUSAL_CODES.has(res.reason_code)) {
        adm.reason_code = res.reason_code;
      } else {
        delete adm.reason_code;
      }
      adm.reason = sanitizeDisplayString(res.reason, 240)
        || defaultRefusalReason(adm.reason_code);
    } else if (res.reason) {
      delete adm.reason_code;
      adm.reason = sanitizeDisplayString(res.reason, 240);
    } else {
      delete adm.reason_code;
      delete adm.reason;
    }
    if (res.state === 'supplied' && !wasUnconfirmed && adm.local_run_id === thread.local_run_id
      && typeof res.grant_expires_at === 'number' && Number.isFinite(res.grant_expires_at)) {
      const offsetHigh = typeof adm.dispatch?.clock_offset_high === 'number'
        ? adm.dispatch.clock_offset_high
        : CLOCK_BOUND_MS;
      const translatedGrantExpiresAt = res.grant_expires_at - offsetHigh;
      if (translatedGrantExpiresAt > nowMs(hub)) {
        adm.grant_expires_at = translatedGrantExpiresAt;
      } else {
        delete adm.grant_expires_at;
      }
    } else {
      delete adm.grant_expires_at;
    }
    syncCard(hub, thread, adm, { create: canCreate && !wasUnconfirmed, deliveryId });
    const dedupKey = `private_secret:${adm.admission_id}:definitive:${res.state}`;
    const deliverTo = enqueueNotice(hub, thread, adm, res.state, dedupKey);
    return { changed: true, deliverTo };
  }

  if (res.state === 'closed') {
    if (DEFINITIVE_STATES.has(adm.state) || adm.state === 'unconfirmed') return { changed: false, deliverTo: null };
    adm.state = 'unconfirmed';
    adm.outage = false;
    adm.unconfirmed_source = 'closed';
    delete adm.code;
    delete adm.grant_expires_at;
    adm.reason = sanitizeDisplayString(res.reason, 240) || 'The request closed without a confirmed outcome.';
    syncCard(hub, thread, adm, { create: canCreate, deliveryId });
    const dedupKey = `private_secret:${adm.admission_id}:unconfirmed`;
    const deliverTo = enqueueNotice(hub, thread, adm, 'unconfirmed', dedupKey);
    return { changed: true, deliverTo };
  }

  return { changed: false, deliverTo: null };
}

async function deliverIfNeeded(hub, threadId, deliverTo) {
  if (!deliverTo) return;
  await hub.withThread(threadId, async () => {
    const fresh = await hub.thread(threadId);
    await hub.deliver(fresh, deliverTo).catch(() => {});
  }).catch(() => {});
}

function isReconcileCandidate(adm) {
  if (!adm || typeof adm !== 'object') return false;
  if (ACTIVE_STATES.has(adm.state)) return true;
  return adm.state === 'unconfirmed'
    && Boolean(adm.dispatch?.instance)
    && !adm.restarted_confirmed
    && (adm.recheck_count || 0) < MAX_RECHECKS;
}

function needsReconcile(thread) {
  if (!thread || thread.archived || !thread.private_secret_admissions) return false;
  return Object.values(thread.private_secret_admissions).some(isReconcileCandidate);
}

function needsUnconfirmedRecheck(adm, now) {
  return adm.state === 'unconfirmed'
    && isReconcileCandidate(adm)
    && now < adm.dispatch.broker_deadline + RECEIPT_RETENTION_MS;
}

async function reconcileAdmission(hub, threadId, admissionId, { deliveryId = null, allowCreate = true, recheck = false } = {}) {
  const now = nowMs(hub);
  const snap = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const adm = thread.private_secret_admissions?.[admissionId];
    if (!adm) return null;
    if (adm.state === 'pre_dispatch' && adm.local_run_id !== thread.local_run_id) {
      adm.state = now >= adm.hub_deadline ? 'expired' : 'cancelled';
      delete adm.code;
      syncCard(hub, thread, adm, { create: false });
      await hub.save(thread);
      return { adm: structuredClone(adm), machine: adm.machine };
    }
    return { adm: structuredClone(adm), machine: adm.machine };
  });
  if (!snap) return null;
  let adm = snap.adm;
  const shouldRecheck = recheck && needsUnconfirmedRecheck(adm, now);
  if (!ACTIVE_STATES.has(adm.state) && !shouldRecheck) return adm;

  if (adm.state === 'pre_dispatch') {
    const t0 = nowMs(hub);
    const health = await callBroker(hub, snap.machine, { action: 'health' });
    const t1 = nowMs(hub);
    const validHealth = health && health.ok === true && health.version === 1
      && typeof health.instance === 'string' && health.instance.length > 0 && Number.isFinite(health.now);
    const offsetLow = validHealth ? health.now - t1 : NaN;
    const offsetHigh = validHealth ? health.now - t0 : NaN;
    const clockOk = validHealth && t1 >= t0 && offsetLow >= -CLOCK_BOUND_MS && offsetHigh <= CLOCK_BOUND_MS;
    const remaining = adm.hub_deadline - t1;

    if (!validHealth || !clockOk || remaining <= 0) {
      const outcome = remaining <= 0 ? 'expired' : 'unavailable';
      const closed = await hub.withThread(threadId, async () => {
        const thread = await hub.thread(threadId);
        const cur = thread.private_secret_admissions?.[admissionId];
        if (!cur || cur.state !== 'pre_dispatch') return { adm: cur, deliverTo: null };
        cur.state = cur.cancel_requested ? 'cancelled' : outcome;
        if (cur.state === 'unavailable') {
          cur.reason = 'Check that the private-entry service is installed, current and reachable on this tool machine, then request a new code.';
        }
        const canCreate = allowCreate && cur.local_run_id === thread.local_run_id;
        syncCard(hub, thread, cur, { create: canCreate, deliveryId });
        const deliverTo = enqueueNotice(hub, thread, cur, cur.state, `private_secret:${cur.admission_id}:definitive:${cur.state}`);
        await hub.save(thread);
        return { adm: structuredClone(cur), deliverTo };
      });
      await deliverIfNeeded(hub, threadId, closed.deliverTo);
      return closed.adm;
    }

    const brokerDeadline = health.now + remaining;
    const dispatched = await hub.withThread(threadId, async () => {
      const thread = await hub.thread(threadId);
      const cur = thread.private_secret_admissions?.[admissionId];
      if (!cur || cur.state !== 'pre_dispatch') return { adm: cur, deliverTo: null, proceed: false };
      if (cur.cancel_requested) {
        cur.state = 'cancelled';
        const canCreate = allowCreate && cur.local_run_id === thread.local_run_id;
        syncCard(hub, thread, cur, { create: canCreate, deliveryId });
        const deliverTo = enqueueNotice(hub, thread, cur, 'cancelled', `private_secret:${cur.admission_id}:definitive:cancelled`);
        await hub.save(thread);
        return { adm: structuredClone(cur), deliverTo, proceed: false };
      }
      if (cur.local_run_id !== thread.local_run_id || thread.archived || require('./handoff.js').frozen(hub, thread)) {
        return { adm: structuredClone(cur), deliverTo: null, proceed: false };
      }
      cur.state = 'registering';
      cur.dispatch = {
        instance: health.instance,
        broker_deadline: brokerDeadline,
        clock_offset_low: offsetLow,
        clock_offset_high: offsetHigh,
        dispatched_at: t1,
      };
      await hub.save(thread);
      return { adm: structuredClone(cur), deliverTo: null, proceed: true };
    });
    await deliverIfNeeded(hub, threadId, dispatched.deliverTo);
    if (!dispatched.proceed) return dispatched.adm;
    adm = dispatched.adm;
  }

  let res;
  if (adm.cancel_requested && ACTIVE_STATES.has(adm.state)) {
    res = await callBroker(hub, snap.machine, {
      action: 'cancel',
      instance: adm.dispatch.instance,
      admission_id: adm.admission_id,
      deadline: adm.dispatch.broker_deadline,
    });
  } else if (adm.state === 'registering') {
    res = await callBroker(hub, snap.machine, {
      action: 'register',
      instance: adm.dispatch.instance,
      admission_id: adm.admission_id,
      deadline: adm.dispatch.broker_deadline,
      tool_id: adm.tool_id,
      revision: adm.revision,
      why: adm.why,
      ...(adm.operation_id ? { operation_id: adm.operation_id } : {}),
    });
  } else {
    res = await callBroker(hub, snap.machine, {
      action: 'status',
      instance: adm.dispatch.instance,
      admission_id: adm.admission_id,
      deadline: adm.dispatch.broker_deadline,
    });
  }

  const updated = await hub.withThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const cur = thread.private_secret_admissions?.[admissionId];
    if (!cur) return { adm: null, deliverTo: null };
    if (res && res.ok === true && typeof res.instance === 'string' && typeof res.state === 'string') {
      const applied = applyBrokerOutcomeLocked(hub, thread, cur, res, { deliveryId, allowCreate });
      if (applied.changed) {
        await hub.save(thread);
        return { adm: structuredClone(cur), deliverTo: applied.deliverTo };
      }
      if (cur.state === 'unconfirmed' && res.state === 'closed') {
        const t = nowMs(hub);
        cur.recheck_count = (cur.recheck_count || 0) + 1;
        cur.next_recheck_at = t + Math.min(300_000, 15_000 * (2 ** Math.min(cur.recheck_count, 5)));
        await hub.save(thread);
      }
      return { adm: structuredClone(cur), deliverTo: null };
    }
    if (ACTIVE_STATES.has(cur.state) && !cur.outage) {
      cur.outage = true;
      if (cur.card_id) syncCard(hub, thread, cur, { create: false });
      await hub.save(thread);
    } else if (cur.state === 'unconfirmed') {
      const t = nowMs(hub);
      cur.recheck_count = (cur.recheck_count || 0) + 1;
      cur.next_recheck_at = t + Math.min(300_000, 15_000 * (2 ** Math.min(cur.recheck_count, 5)));
      await hub.save(thread);
    }
    return { adm: structuredClone(cur), deliverTo: null };
  });
  await deliverIfNeeded(hub, threadId, updated.deliverTo);
  return updated.adm;
}

async function acceptCard(hub, payload) {
  const { REPLAY } = require('./cards.js');
  if (typeof payload.delivery_id !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(payload.delivery_id)) {
    throw appError(422, 'a valid machine delivery id is required');
  }
  const prep = await hub.withThread(payload.thread_id, async () => {
    const thread = await hub.thread(payload.thread_id);
    const session = hub.session(thread, payload.session);
    if (require('./succession.js').gateClosed(session)) throw appError(409, 'Lead initialization is still gated: finish the context-only turn first.');
    if (special(thread)) {
      throw appError(422, `${thread.project_lead ? 'a project lead' : 'the assistant'} doesn't post private_secret`);
    }
    require('./handoff.js').refuseFrozen(hub, thread);
    if (thread.archived) throw appError(409, 'thread is archived');
    const { session: _s, thread_id: _t, delivery_id: _d, ...input } = payload;
    const checked = validate('private_secret', input, session.role, { machine: true });
    if (!checked.ok) throw appError(422, checked.reason);

    thread.private_secret_admissions ||= {};
    thread.private_secret_admissions_by_delivery ||= {};

    if (payload.delivery_id && Object.hasOwn(thread.private_secret_admissions_by_delivery, payload.delivery_id)) {
      const existingId = thread.private_secret_admissions_by_delivery[payload.delivery_id];
      const existing = thread.private_secret_admissions[existingId];
      if (!existing || existing.session !== session.name || !sameMetadata(existing, checked.card)) {
        throw appError(422, 'delivery_id reused with different metadata');
      }
      if (existing.card_id && TERMINAL_STATES.has(existing.state)) {
        return { replay: { ok: true, duplicate: true, id: existing.card_id } };
      }
      return { admissionId: existing.admission_id, wasReplay: Boolean(existing.card_id) };
    }

    if (require('./round-start.js').pending(thread)) throw appError(409, 'a new round is starting');
    if (!session.local_run_id || !thread.local_run_id || session.local_run_id !== thread.local_run_id) {
      throw appError(422, 'originating session does not belong to the current thread run');
    }

    const now = nowMs(hub);
    const adm = {
      admission_id: crypto.randomUUID(),
      delivery_id: payload.delivery_id || null,
      local_run_id: thread.local_run_id,
      session: session.name,
      tool_id: checked.card.tool_id,
      revision: checked.card.revision,
      why: checked.card.why,
      operation_id: checked.card.operation_id || null,
      ...(checked.card.replaces_exposed_key === true ? { replaces_exposed_key: true } : {}),
      machine: thread.machine,
      hub_deadline: now + REQUEST_LIFETIME_MS,
      state: 'pre_dispatch',
      dispatch: null,
      card_id: null,
      cancel_requested: false,
      created_at: now,
    };
    thread.private_secret_admissions[adm.admission_id] = adm;
    if (payload.delivery_id) thread.private_secret_admissions_by_delivery[payload.delivery_id] = adm.admission_id;
    await hub.save(thread);
    return { admissionId: adm.admission_id, wasReplay: false };
  });

  if (prep.replay) return Object.defineProperty(prep.replay, REPLAY, { value: true });

  const adm = await reconcileAdmission(hub, payload.thread_id, prep.admissionId, {
    deliveryId: payload.delivery_id,
    allowCreate: true,
  });

  if (!adm || (adm.state === 'registering' && !adm.card_id)) {
    throw appError(503, 'private secret service did not confirm registration');
  }
  const result = { id: adm.card_id, kind: 'private_secret' };
  if (prep.wasReplay) return Object.defineProperty(result, REPLAY, { value: true });
  return result;
}

function markCancelIntentLocked(hub, thread, card, { retract = false, by = null, note = null } = {}) {
  const adm = Object.values(thread.private_secret_admissions || {}).find((a) => a.card_id === card.id);
  if (!adm) throw appError(404, 'private secret admission not found');
  if (TERMINAL_STATES.has(adm.state) || card.retracted_at) {
    throw appError(422, `the private secret request is already ${adm.state}`);
  }
  adm.cancel_requested = true;
  if (adm.state !== 'pre_dispatch') adm.state = 'cancelling';
  delete adm.code;
  if (retract) {
    require('./cards.js').retractCard(card, by, note);
  } else {
    card.answered = true;
    card.answered_action = 'decline';
    card.answered_at = new Date().toISOString();
    card.answered_value = null;
    thread.user_at = new Date().toISOString();
  }
  syncCard(hub, thread, adm, { create: false });
  return adm.admission_id;
}

function hasUnresolvedRequest(thread) {
  if (!thread?.private_secret_admissions || !thread.local_run_id) return false;
  return Object.values(thread.private_secret_admissions).some(
    (adm) => adm.local_run_id === thread.local_run_id && ACTIVE_STATES.has(adm.state),
  );
}

async function reconcileAll(hub) {
  if (hub.closed) return;
  const now = nowMs(hub);
  const candidateIds = hub.threadWork && hub.initialized !== false
    ? await hub.threadWork.candidateIds(hub, 'private_secret')
    : (await hub.allThreads()).map((t) => t.id);
  const byMachine = new Map();
  for (const id of candidateIds) {
    const probe = hub.threadWork?.beginProbe?.(id);
    let t;
    try {
      t = await hub.threadSnapshot(id);
    } catch (error) {
      if (error?.status === 404) {
        if (probe) hub.threadWork.removeIfUntouched(id, probe);
        else hub.threadWork?.remove(id);
      }
      continue;
    } finally {
      if (probe) hub.threadWork?.endProbe?.(id, probe);
    }
    if (t.archived || !t.private_secret_admissions) continue;
    for (const adm of Object.values(t.private_secret_admissions)) {
      const active = ACTIVE_STATES.has(adm.state);
      const dueRecheck = needsUnconfirmedRecheck(adm, now) && (!adm.next_recheck_at || now >= adm.next_recheck_at);
      if (!active && !dueRecheck) continue;
      const machine = adm.machine || t.machine;
      if (!byMachine.has(machine)) byMachine.set(machine, []);
      byMachine.get(machine).push({ threadId: t.id, admissionId: adm.admission_id, recheck: dueRecheck });
    }
  }
  await Promise.allSettled([...byMachine.values()].map(async (items) => {
    for (const item of items) {
      if (hub.closed) return;
      await reconcileAdmission(hub, item.threadId, item.admissionId, {
        allowCreate: true,
        recheck: item.recheck,
      }).catch(() => {});
    }
  }));
}

module.exports = {
  REQUEST_LIFETIME_MS,
  RECEIPT_RETENTION_MS,
  CLOCK_BOUND_MS,
  ACTIVE_STATES,
  DEFINITIVE_STATES,
  TERMINAL_STATES,
  acceptCard,
  markCancelIntentLocked,
  reconcileAdmission,
  reconcileAll,
  applyBrokerOutcomeLocked,
  hasUnresolvedRequest,
  needsReconcile,
  sanitizedCardData,
};
