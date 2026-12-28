'use strict';

const { PROVIDERS } = require('./providers.js');
const { addCard, resolveCard } = require('./cards.js');
const settingsStore = require('./settings.js');

function formatSignInCard(provider, accountLabel, machineLabel) {
  const providerLabel = PROVIDERS[provider]?.label || provider;
  return {
    title: `Sign in to ${providerLabel}`,
    body: `Sign in to ${providerLabel} account ${accountLabel} on ${machineLabel} in Settings → AI providers → Accounts → Sign in.`,
  };
}

function closeRequest(thread, session, note = 'Sign-in no longer needed') {
  const req = session?.sign_in_request;
  if (!req) return false;
  const card = (thread.cards || []).find((item) => item.id === req.card_id);
  if (card && !card.answered && !card.retracted_at && !card.replaced) {
    resolveCard(card, 'app', note);
  }
  delete session.sign_in_request;
  return true;
}

function refreshCardText(thread, req, settings, accountRecord) {
  const card = (thread.cards || []).find((item) => item.id === req.card_id);
  if (!card || card.answered || card.retracted_at || card.replaced) return false;
  const accountLabel = settingsStore.accountDisplayName(settings.accounts || [], accountRecord);
  const { title, body } = formatSignInCard(req.provider, accountLabel, req.machine);
  if (card.title === title && card.body === body) return false;
  card.title = title;
  card.body = body;
  return true;
}

// Reconcile an active (open or dismissed) sign-in request against local Settings before any machine call.
async function reconcileLocal(hub, thread, waiting, tier = 'top') {
  const req = waiting?.sign_in_request;
  if (!req?.active) return { changed: false };
  let eligibility;
  try {
    eligibility = await require('./balancer.js').signInEligibility(hub, thread, tier);
  } catch {
    return { changed: false };
  }
  const { settings, machine, accounts } = eligibility || {};
  if (!settings || !machine || !Array.isArray(accounts)) return { changed: false };
  const accountRecord = accounts.find((a) => a.id === req.account && a.provider === req.provider);
  if (!accountRecord || req.machine !== machine) {
    return { changed: closeRequest(thread, waiting, 'Account no longer eligible') };
  }
  return { changed: refreshCardText(thread, req, settings, accountRecord) };
}

// Reconcile selection output (for lead sessions) before preflight, version checks, or saving.
async function reconcileSelection(hub, thread, waiting, selection, { offerRequest = true } = {}) {
  if (!waiting) return { changed: false };
  // The start problem card says what to do about the sign-in too.
  if (selection?.wait?.kind === 'start_problem') return { changed: closeRequest(thread, waiting) };
  const req = waiting.sign_in_request?.active ? waiting.sign_in_request : null;
  const signIn = selection?.signIn || null;
  const observedTarget = selection?.wait ? signIn?.target : null;
  if (!offerRequest && req && observedTarget &&
      (req.provider !== observedTarget.provider || req.account !== observedTarget.account || req.machine !== observedTarget.machine)) {
    return { changed: closeRequest(thread, waiting, 'Superseded by another sign-in request') };
  }
  const target = offerRequest ? observedTarget : null;
  if (!target) {
    if (req && (signIn?.disproved === true || (signIn?.signedIn?.includes(req.account) || signIn?.unavailable?.includes(req.account)))) {
      return { changed: closeRequest(thread, waiting, 'Sign-in no longer needed') };
    }
    return { changed: false };
  }
  let settings;
  try {
    settings = await settingsStore.load(hub);
  } catch {
    return { changed: false };
  }
  const accountRecord = (settings.accounts || []).find(
    (a) => a.id === target.account && a.provider === target.provider && !a.paused,
  );
  if (!accountRecord || !settings.harnesses?.[target.provider]) {
    if (req) return { changed: closeRequest(thread, waiting, 'Account no longer eligible') };
    return { changed: false };
  }
  if (req && req.provider === target.provider && req.account === target.account && req.machine === target.machine) {
    return { changed: refreshCardText(thread, req, settings, accountRecord) };
  }
  if (req) closeRequest(thread, waiting, 'Superseded by another sign-in request');
  const accountLabel = settingsStore.accountDisplayName(settings.accounts || [], accountRecord);
  const { title, body } = formatSignInCard(target.provider, accountLabel, target.machine);
  const card = addCard(
    thread,
    { kind: 'needs', title, body, waiting_session: waiting.name, blocker_type: 'sign_in' },
    { system: true },
  );
  waiting.sign_in_request = {
    card_id: card.id,
    provider: target.provider,
    account: target.account,
    machine: target.machine,
    active: true,
  };
  return { changed: true };
}

// Close sign-in requests when their session is no longer waiting or the thread reaches a terminal state.
function cleanupTerminal(thread) {
  let changed = false;
  for (const session of thread.sessions || []) {
    if (!session?.sign_in_request) continue;
    const stillWaiting = session.live === true && session.status === 'waiting' && !thread.archived && !thread.handed_off;
    if (!stillWaiting) {
      const note = session.status === 'starting' ? 'Session started' : 'Wait ended';
      if (closeRequest(thread, session, note)) changed = true;
    }
  }
  return changed;
}

module.exports = {
  closeRequest,
  reconcileLocal,
  reconcileSelection,
  cleanupTerminal,
};
