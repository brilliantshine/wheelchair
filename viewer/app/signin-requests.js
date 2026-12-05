'use strict';

const { PROVIDERS } = require('./providers.js');
const { addCard, resolveCard } = require('./cards.js');
const settingsStore = require('./settings.js');

function accountDisplayName(accounts, account) {
  if (typeof settingsStore.accountDisplayName === 'function') {
    return settingsStore.accountDisplayName(accounts, account);
  }
  const same = (accounts || []).filter((a) => a.provider === account.provider && a.name === account.name);
  return same.length > 1 ? `${account.name} (${account.id})` : (account.name || account.id);
}

function machineDisplayName(machines, machineKey) {
  return machines?.[machineKey]?.name || machineKey;
}

function formatSignInCard(provider, accountLabel, machineLabel) {
  const providerLabel = PROVIDERS[provider]?.label || provider;
  return {
    title: `Sign in to ${providerLabel}`,
    body: `Sign in to ${providerLabel} account ${accountLabel} on ${machineLabel} in Settings → AI providers → Accounts → Sign in.`,
  };
}

async function checkEligibility(hub, thread, tier) {
  const balancer = require('./balancer.js');
  if (typeof balancer.signInEligibility === 'function') {
    return balancer.signInEligibility(hub, thread, tier);
  }
  const [settings, configured] = await Promise.all([
    settingsStore.load(hub),
    typeof hub.machines === 'function' ? hub.machines() : {},
  ]);
  const resolved = hub.state && typeof hub.state.resolveMachine === 'function'
    ? await hub.state.resolveMachine(configured, thread.machine)
    : null;
  const machine = Object.keys(configured).find((name) => configured[name] === resolved || configured[name]?.name === resolved?.name) || thread.machine;
  const accounts = (settings.accounts || []).filter((a) => !a.paused && settings.harnesses?.[a.provider]);
  return { settings, machine, accounts };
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

function refreshCardText(thread, req, settings, machines, accountRecord) {
  const card = (thread.cards || []).find((item) => item.id === req.card_id);
  if (!card || card.answered || card.retracted_at || card.replaced) return false;
  const accountLabel = accountDisplayName(settings.accounts || [], accountRecord);
  const machineLabel = machineDisplayName(machines, req.machine);
  const { title, body } = formatSignInCard(req.provider, accountLabel, machineLabel);
  if (card.title === title && card.body === body) return false;
  card.title = title;
  card.body = body;
  return true;
}

// Reconcile an active (open or dismissed) sign-in request against local Settings before any machine call.
async function reconcileLocal(hub, thread, waiting, tier = 'top') {
  const req = waiting?.sign_in_request;
  if (!req?.active) return { changed: false };
  const [{ settings, machine, accounts }, machines] = await Promise.all([
    checkEligibility(hub, thread, tier),
    typeof hub.machines === 'function' ? hub.machines() : {},
  ]);
  const accountRecord = (accounts || []).find((a) => a.id === req.account && a.provider === req.provider);
  if (!accountRecord || req.machine !== machine) {
    return { changed: closeRequest(thread, waiting, 'Account no longer eligible') };
  }
  return { changed: refreshCardText(thread, req, settings, machines, accountRecord) };
}

// Reconcile selection output (for lead sessions) before preflight, version checks, or saving.
async function reconcileSelection(hub, thread, waiting, selection) {
  if (!waiting) return { changed: false };
  const req = waiting.sign_in_request?.active ? waiting.sign_in_request : null;
  const signIn = selection?.signIn || null;
  if (!selection?.wait) {
    if (!req) return { changed: false };
    if (signIn?.disproved === true || signIn?.signedIn?.includes(req.account)) {
      return { changed: closeRequest(thread, waiting, 'Sign-in no longer needed') };
    }
    return { changed: false };
  }
  const target = signIn?.target || null;
  if (!target) {
    if (req && (signIn?.disproved === true || signIn?.signedIn?.includes(req.account))) {
      return { changed: closeRequest(thread, waiting, 'Sign-in no longer needed') };
    }
    return { changed: false };
  }
  const [settings, machines] = await Promise.all([
    settingsStore.load(hub),
    typeof hub.machines === 'function' ? hub.machines() : {},
  ]);
  const accountRecord = (settings.accounts || []).find((a) => a.id === target.account && a.provider === target.provider)
    || { id: target.account, provider: target.provider, name: target.account };
  if (req && req.provider === target.provider && req.account === target.account && req.machine === target.machine) {
    return { changed: refreshCardText(thread, req, settings, machines, accountRecord) };
  }
  if (req) closeRequest(thread, waiting, 'Superseded by another sign-in request');
  const accountLabel = accountDisplayName(settings.accounts || [], accountRecord);
  const machineLabel = machineDisplayName(machines, target.machine);
  const { title, body } = formatSignInCard(target.provider, accountLabel, machineLabel);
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
  accountDisplayName,
  machineDisplayName,
  formatSignInCard,
  reconcileLocal,
  reconcileSelection,
  cleanupTerminal,
};
