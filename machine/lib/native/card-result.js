'use strict';

// A project lead's card reports only what the answer proves. A queued, repeated
// or unproven close never claims that the card closed.
function projectLeadCardResult(body, value) {
  const close = body.kind === 'resolve' || body.kind === 'retract';
  const pending = { card: close ? body.card : null, delivery_id: body.delivery_id };
  if (value?.duplicate === true) return { ok: true, status: 'already-recorded', ...pending };
  if (value?.spooled) return close ? { ok: true, status: 'queued', ...pending } : { ok: true, status: 'queued', id: value.id };
  if (close) {
    const outcome = body.kind === 'resolve' ? 'resolved' : 'retracted';
    return value?.[outcome] === body.card ? { ok: true, status: outcome, card: body.card } : { ok: true, status: 'unconfirmed', ...pending };
  }
  return typeof value?.id === 'string' && value.id ? { ok: true, status: 'posted', id: value.id } : { ok: true, status: 'unconfirmed', ...pending };
}

module.exports = { projectLeadCardResult };
