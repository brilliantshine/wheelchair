'use strict';

const CLIENT_ACTIVITY_FORMAT = '#{session_activity}';

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function normalize(o, screen) {
  const composer = o?.composer;
  return {
    readable: typeof screen === 'string' && screen.trim().length > 0,
    empty: composer?.empty === true,
    focused: o?.focus === 'composer' && composer?.found === true && composer?.focused === true,
    working: o?.run?.active === true,
    overlay: Boolean(o?.focus) && o.focus !== 'composer',
    paste_indicator: composer?.paste_indicator === true,
    ...(typeof composer?.paste_text === 'string' ? { paste_text: composer.paste_text } : {}),
    text: typeof composer?.draft_text === 'string' ? composer.draft_text : null
  };
}

function settledFailureDetail(obs, sendNow) {
  if (!obs?.readable) return 'unreadable';
  if (obs.overlay) return 'overlay';
  if (!obs.focused) return 'not_focused';
  if (!obs.empty) return 'not_empty';
  if (!sendNow && obs.working) return 'working';
  return null;
}

async function settled(observe, { settleMs = 1500, pollMs = 100, sendNow = false, now = Date.now, sleep = defaultSleep } = {}) {
  const start = now();
  let observation = await observe();
  let detail = settledFailureDetail(observation, sendNow);
  if (detail) return { ok: false, reason: 'not_ready', detail, observation };
  if (sendNow || settleMs <= 0) return { ok: true, observation };

  while (now() - start < settleMs) {
    const remaining = settleMs - (now() - start);
    await sleep(Math.min(pollMs, remaining));
    observation = await observe();
    detail = settledFailureDetail(observation, sendNow);
    if (detail) return { ok: false, reason: 'not_ready', detail, observation };
  }
  return { ok: true, observation };
}

function isLandedLooking(obs) {
  return Boolean(obs && obs.focused && !obs.overlay && (!obs.empty || obs.paste_indicator));
}

async function pasteLanded(observe, { timeoutMs = 3000, stableMs = 150, pollMs = 100, now = Date.now, sleep = defaultSleep } = {}) {
  const start = now();
  let firstLandedAt = null;
  let observation = null;

  while (true) {
    observation = await observe();
    const t = now();
    if (isLandedLooking(observation)) {
      if (firstLandedAt === null) {
        firstLandedAt = t;
      } else if (t - firstLandedAt >= stableMs) {
        return { landed: true, observation };
      }
    } else {
      firstLandedAt = null;
    }

    const elapsed = t - start;
    if (elapsed >= timeoutMs) break;
    await sleep(Math.min(pollMs, timeoutMs - elapsed));
  }

  return { landed: false, reason: 'paste_unconfirmed', observation };
}

function pasteRecord({ session_instance, pane_generation, physical, typing_stamp, client_activity, landed_observation, now = Date.now }) {
  return {
    pasted_at: now(),
    session_instance: session_instance ?? null,
    pane_generation: pane_generation ?? null,
    physical: {
      server: physical?.server ?? null,
      target: physical?.target ?? null
    },
    typing_stamp: typing_stamp ?? null,
    client_activity_at_paste: typeof client_activity === 'number' && Number.isFinite(client_activity) ? client_activity : null,
    landed_observation: landed_observation ?? null
  };
}

function continuity(current, record) {
  if (current?.session_instance !== record?.session_instance) {
    return { ok: false, reason: 'session_changed' };
  }
  if (
    current?.pane_generation !== record?.pane_generation ||
    current?.physical?.server !== record?.physical?.server ||
    current?.physical?.target !== record?.physical?.target
  ) {
    return { ok: false, reason: 'pane_changed' };
  }
  if (JSON.stringify(current?.typing_stamp ?? null) !== JSON.stringify(record?.typing_stamp ?? null)) {
    return { ok: false, reason: 'typed' };
  }
  if (
    typeof current?.client_activity === 'number' && Number.isFinite(current.client_activity) &&
    typeof record?.client_activity_at_paste === 'number' && Number.isFinite(record.client_activity_at_paste) &&
    current.client_activity > record.client_activity_at_paste
  ) {
    return { ok: false, reason: 'client_keys' };
  }
  return { ok: true };
}

function parseClientActivity(stdout) {
  if (typeof stdout !== 'string') return null;
  const trimmed = stdout.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const value = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(value) ? value : null;
}

function cleanDraftText(value) {
  return String(value ?? '')
    .replace(/\[pasted?[^\]]*\]/gi, '')
    .replace(/\[\+\d+\s*lines?\]/gi, '')
    // A chip cut off by truncation (`[Pasted text #1 +1…`) or by the box edge.
    .replace(/\[(?:pasted?|\+\d)[^\]…\n]*(?:…|$)/gim, '')
    .replace(/…/g, '')
    .replace(/\s+/g, '');
}

function contradicts(visible, payload) {
  if (typeof visible !== 'string' || visible.length === 0) return false;
  return !cleanDraftText(payload).includes(cleanDraftText(visible));
}

function mayEnter({ settledBefore, landed, continuity: continuityResult, visible, paste_text, payload, pasteRecord: record, typingLease = false }) {
  if (!settledBefore) return { ok: false, reason: 'not_settled' };
  if (!landed) return { ok: false, reason: 'paste_unconfirmed' };
  if (!continuityResult?.ok) {
    const reason = continuityResult?.reason || 'continuity_lost';
    if (reason !== 'client_keys' && reason !== 'typed') return { ok: false, reason };
    if (typingLease) return { ok: false, reason };
    const compact = value => String(value ?? '').replace(/\s+/g, '');
    const shown = paste_text ?? visible;
    const landedText = record?.landed_observation?.paste_text ?? record?.landed_observation?.text;
    const recordedChip = /^\[(?:pasted?[^\]\n]*|\+\d+\s*lines?)\]$/i.test(landedText?.trim() ?? '');
    const matches = recordedChip && paste_text !== undefined
      ? shown === landedText
      : (recordedChip && shown === landedText) || (compact(shown) !== '' && compact(shown) === compact(payload));
    if (!matches) return { ok: false, reason: reason === 'typed' && compact(shown) === '' ? reason : 'foreign_text' };
    if (reason === 'typed') return { ok: false, reason };
  }
  return { ok: true };
}

module.exports = {
  CLIENT_ACTIVITY_FORMAT,
  normalize,
  settled,
  pasteLanded,
  pasteRecord,
  continuity,
  parseClientActivity,
  contradicts,
  mayEnter
};
