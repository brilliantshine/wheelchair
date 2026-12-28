'use strict';

const connectors = require('../../connectors');
const usage = require('./usage.js');
const settingsStore = require('./settings.js');
const balancer = require('./balancer.js');
const { isEnrollableLead } = require('./lead-input.js');
const { special } = require('./assistant.js');

const { PHYSICAL_PROVIDER, PHYSICAL_CLI, poolForModel, selectionKeyForPool } = connectors.antigravitySelection;

function usageTrigger(reading, settings, now = Date.now()) {
  const provider = reading?.provider || settings?.accounts?.find(a => a.id === reading?.account)?.provider;
  if (connectors.byProvider(provider)?.capabilities.spend) return { trigger: false, window: null };
  const effective = usage.effective(reading, now);
  for (const window of ['five_hour', 'week']) {
    const measured = reading?.[window];
    if (typeof measured?.used === 'number' && Number.isFinite(measured.used)
        && !(measured.resets_at && Date.parse(measured.resets_at) <= new Date(now).getTime())
        && effective[window].used >= 100 - (settings?.leave ?? 10)) return { trigger: true, window };
  }
  return { trigger: false, window: null };
}

function isReceiptCapableLead(provider, machineStatus) {
  return Boolean(machineStatus?.lead_input_protocol === 1 && machineStatus?.lead_succession === 1
    && isEnrollableLead({}, { role: 'lead', provider }));
}

// The caller reads the plan and identifies a build owner after this approval. An
// accepted press remains held until the plan advances or that owner has started.
function approvalHold(thread, assessment) {
  const current = thread ? require('./rounds.js').currentCards(thread) : [];
  const pin = thread?.round ? current.find(card => card.id === thread?.pinned?.approval?.id) : thread?.pinned?.approval;
  if (!assessment) {
    return Boolean(pin || current.some(card =>
      card.kind === 'approval' && !card.replaced && !card.retracted_at
      && card.answered && card.answered_action === 'start-building'));
  }
  const card = assessment.approval_card ?? pin;
  if (thread?.round && card && !current.some(item => item.id === card.id)) return false;
  if (!card || card.kind !== 'approval' || card.replaced || card.retracted_at
      || (pin && pin.id !== card.id)) return false;
  const status = assessment.plan_status ?? null;
  if (assessment.build_owner || ['implementing', 'verifying', 'done', 'review', 'planning', 'ready-for-review'].includes(status)) return false;
  const pinned = pin?.id === card.id;
  const pending = (!card.answered && pinned) || (card.answered && card.answered_action === 'start-building');
  if (!pending) return false;
  return true;
}

function isAntigravityLead(lead) {
  return Boolean(lead && (lead.provider === PHYSICAL_PROVIDER || lead.cli === PHYSICAL_CLI));
}

// The pool a running or admitted Antigravity lead already uses: its saved pool, else the
// family of the model the hub bound it to. Current pins never classify a running session.
function leadQuotaPool(lead) {
  if (!isAntigravityLead(lead)) return null;
  if (selectionKeyForPool(lead.quota_pool)) return lead.quota_pool;
  return poolForModel(lead.model) || poolForModel(lead.model_evidence?.model) || null;
}

// A split-aware Antigravity selection carries its own model, effort, pool and admission
// generation; a generic model lookup would read the wrong entry's cell.
function pooledChoice(selected, reason) {
  if (!selected.model) return { none: true, reason: `Antigravity (${selected.quota_pool}) has no model for the lead` };
  return {
    account: selected.account, provider: selected.provider, model: selected.model, effort: selected.effort ?? null,
    quota_pool: selected.quota_pool, ...(selected.note ? { note: selected.note } : {}), ...(selected.sign_in_generation ? { sign_in_generation: selected.sign_in_generation } : {}), reason,
  };
}

// quotaPool keeps the choice inside one Antigravity entry. pinned resolves that entry from the
// thread's own lead pin, so a ladder without the entry still finds it.
// The same placement decision is used before a live stop and after it.
async function checkStartPlacement(hub, thread, constraints = {}) {
  const [settings, machines, machine] = await Promise.all([
    settingsStore.load(hub), usage.machineAccounts(hub), balancer.machineNameOf(hub, thread),
  ]);
  const problems = require('./start-problems.js');
  const start = { ...problems.nativeStart(machines[machine], thread, 'lead', constraints), accounts: settings.accounts };
  const blocked = Object.fromEntries(Object.keys(require('./providers.js').PROVIDERS).map(provider => [provider, problems.startProblem(machines[machine], start, provider)]).filter(([, problem]) => problem));
  const selection = Object.keys(blocked).length ? await balancer.choose(hub, structuredClone(thread), 'lead', 'top', { ...constraints, preview: true }) : null;
  return { selection, blocked };
}

async function chooseSuccessor(hub, thread, predecessor, { machineStatus, excludeAccounts = [predecessor.account], now = Date.now(), quotaPool, pinned = false, requireModelAvailable = false, inheritedPool = false } = {}) {
  if (!isReceiptCapableLead(predecessor.provider, machineStatus)) return { none: true, reason: 'machine or provider lacks receipts' };
  const providerFilter = provider => isReceiptCapableLead(provider, machineStatus);
  const checked = await checkStartPlacement(hub, thread, { ...(quotaPool ? { quota_pool: quotaPool, inherited_pool: inheritedPool } : {}), ignorePin: !pinned, excludeAccounts, providerFilter, now, ...(requireModelAvailable ? { requireModelAvailable: true } : {}) });
  if (quotaPool && !(inheritedPool && checked.blocked[PHYSICAL_PROVIDER])) {
    const selected = await balancer.choose(hub, thread, 'lead', 'top', { quota_pool: quotaPool, inherited_pool: inheritedPool, ignorePin: !pinned, excludeAccounts, providerFilter, now, ...(requireModelAvailable ? { requireModelAvailable: true } : {}) });
    if (!selected.account || selected.quota_pool !== quotaPool) {
      return { none: true, reason: selected.wait?.reason || `Antigravity (${quotaPool}) is unavailable`, ...(selected.wait ? { wait: selected.wait } : {}) };
    }
    return pooledChoice(selected, 'pool');
  }
  const [settings, readings, machines, last, threads, configured] = await Promise.all([
    settingsStore.load(hub), usage.placementReadings(hub), usage.machineAccounts(hub),
    usage.lastChosen(hub), require('./thread-work.js').snapshotsFor(hub, 'has_live_session'), hub.machines(),
  ]);
  const resolved = await hub.state.resolveMachine(configured, thread.machine);
  const machine = Object.keys(configured).find(name => configured[name] === resolved || configured[name].name === resolved?.name) || thread.machine;
  const accounts = settings.accounts.filter(a => a.provider === predecessor.provider && !excludeAccounts.includes(a.id))
    .map(a => ({ ...a, live_sessions: threads.reduce((n, t) => n + t.sessions.filter(s => s.live && s.account === a.id).length, 0) }));
  // An Antigravity predecessor never keeps its model on a ranked Gemini account: that
  // ranking cannot tell which quota pool the model uses.
  const account = !isAntigravityLead(predecessor) && usage.rank(accounts, readings, machines, settings, machine, now, last).find(a => a.next);
  if (account && !checked.blocked[predecessor.provider]) return { account, provider: predecessor.provider, model: predecessor.model, effort: predecessor.effort, reason: 'same-model' };
  const selected = await balancer.choose(hub, thread, 'lead', 'top', { ...(quotaPool ? { quota_pool: quotaPool, inherited_pool: inheritedPool } : {}), ignorePin: true, excludeAccounts, providerFilter, now, ...(requireModelAvailable ? { requireModelAvailable: true } : {}) });
  if (!selected.account) return { none: true, reason: selected.wait?.reason || 'no eligible account', ...(selected.wait ? { wait: selected.wait } : {}) };
  if (selected.quota_pool) return pooledChoice(selected, 'ladder');
  const { model, effort } = await require('./sessions.js').resolveModel(hub, connectors.byProvider(selected.provider).cli, 'lead', 'top', thread, selected.slot);
  return { account: selected.account, provider: selected.provider, model, effort, ...(selected.note ? { note: selected.note } : {}), reason: 'ladder' };
}

function shouldAttempt(thread, lead, { reading, settings, machineStatus, queueDeliverable, now = Date.now(), assessment } = {}) {
  if (!thread || special(thread) || thread.package || lead?.role !== 'lead') return { attempt: false, reason: 'not an ordinary lead' };
  if (!isReceiptCapableLead(lead.provider, machineStatus)) return { attempt: false, reason: 'receipts unavailable' };
  if (!queueDeliverable) return { attempt: false, reason: 'no deliverable work' };
  if (approvalHold(thread, assessment)) return { attempt: false, reason: 'build approval' };
  if (Date.parse(thread._succession?.limit_owned?.limited_until) > new Date(now).getTime()) return { attempt: true, reason: 'owned limit' };
  if (usageTrigger({ ...reading, provider: lead.provider }, settings, now).trigger) return { attempt: true, reason: 'usage' };
  return { attempt: false, reason: 'usage has room' };
}

module.exports = { usageTrigger, isReceiptCapableLead, isAntigravityLead, leadQuotaPool, approvalHold, checkStartPlacement, chooseSuccessor, shouldAttempt };
