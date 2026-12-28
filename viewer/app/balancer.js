'use strict';
const path = require('node:path');
const connectors = require('../../connectors');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const settingsStore = require('./settings.js');
const usage = require('./usage.js');
const { PROVIDERS, DISPLAY_NAMES, providerOf } = require('./providers.js');
const { refusal } = require('./state.js');
const agyPlacement = require('./agy-placement.js');
const {
  PHYSICAL_PROVIDER,
  PHYSICAL_CLI,
  isAntigravityKey,
  poolForKey,
  keyForPool,
  physicalProviderFor,
  matchesPhysicalProvider,
} = agyPlacement;
const exec = promisify(execFile);

function harnessEnabled(settings, entry) {
  const physical = physicalProviderFor(entry);
  return Boolean(settings.harnesses?.[physical]) && settings.harnesses?.[entry] !== false;
}
function eligibleAccountsFor(settings, providers) {
  const seen = new Set();
  const accounts = [];
  for (const p of providers) {
    const physical = physicalProviderFor(p);
    for (const a of settings.accounts) {
      if (a.provider === physical && !a.paused && !seen.has(a.id)) {
        seen.add(a.id);
        accounts.push(a);
      }
    }
  }
  return accounts;
}

function preferenceRole(role, thread) { return role === 'lead' ? (thread?.assistant ? 'assistant' : thread?.project_lead ? 'project-lead' : 'lead') : role; }
function isPinnedThreadLead(role, thread) { return role === 'lead' && !thread?.assistant && !thread?.project_lead && Boolean(thread?.provider); }
function expandOrder(entry, settings) { return (entry === 'lead' ? settings.lead_order : entry === 'worker' ? settings.worker_order : entry).flatMap(p => p === 'any' ? settings.worker_order : [p]); }
async function slotFor(hub, role, requestedTier = 'top', thread = null, loadedSettings = null) {
  const settings = loadedSettings || await settingsStore.load(hub);
  const prefRole = preferenceRole(role, thread);
  if (Object.hasOwn(settings.provider_orders, prefRole)) return settings.other_agents[prefRole];
  const tier = ({ haiku: 'light', sonnet: 'standard', opus: 'heavy' })[requestedTier] || requestedTier;
  try { const slot = settingsStore.tier(tier, 'tier', true); return slot === 'top' ? 'heavy' : slot; }
  catch { throw refusal(400, `unknown tier "${requestedTier}"; use light, standard, heavy, critical, or top`); }
}
async function configuredForSlot(hub, providers, slot) {
  const configured = [];
  for (const p of providers) {
    try { await settingsStore.modelCommand(hub, [p, slot]); }
    catch (e) { if (e.code === 3) continue; throw e; }
    configured.push(p);
  }
  return configured;
}
async function signInEligibility(hub, thread, tier) {
  const settings = await settingsStore.load(hub);
  const [slot, machine] = await Promise.all([slotFor(hub, 'lead', tier, thread, settings), machineNameOf(hub, thread)]);
  const threadProvider = !thread?.provider && thread?.cli && thread?.sessions?.length ? providerOf(thread.cli) : thread?.provider;
  const pinned = isPinnedThreadLead('lead', { ...thread, provider: threadProvider });
  const pinnedEntry = pinned && threadProvider === PHYSICAL_PROVIDER && thread?.quota_pool
    ? (keyForPool(thread.quota_pool) || threadProvider)
    : threadProvider;
  let order = pinned ? [pinnedEntry] : Object.hasOwn(settings.provider_orders, preferenceRole('lead', thread)) ? expandOrder(settings.provider_orders[preferenceRole('lead', thread)], settings) : [...settings.worker_order];
  if (pinned && !harnessEnabled(settings, pinnedEntry)) return { settings, machine, accounts: [] };
  order = [...new Set(order.filter(Boolean))].filter((p) => harnessEnabled(settings, p));
  const configuredProviders = await configuredForSlot(hub, order, slot);
  const accounts = eligibleAccountsFor(settings, configuredProviders);
  return { settings, machine, accounts };
}
function diagnoseLeadSignIn({ settings, machineName, eligibleAccounts, machines, readings, picked, now }) {
  if (!eligibleAccounts.length) return null;
  const state = machines?.[machineName];
  if (!state || state.reachable === false) return null;
  const toolState = (provider) => {
    const cli = PROVIDERS[provider]?.cli;
    return cli ? (state.toolObservations?.[cli] || 'unknown') : 'unknown';
  };
  const loginState = (account) => require('./start-problems').loginState(state, account);
  const signedIn = eligibleAccounts.filter((a) => loginState(a) === 'signed_in').map((a) => a.id);
  const hasRoomAfterSignIn = (a) => usage.hasRoom(a, readings[a.id], { loggedIn: true, leave: settings.leave, now });
  const unavailable = eligibleAccounts.filter((a) => ['missing', 'outdated'].includes(toolState(a.provider)) || !hasRoomAfterSignIn(a)).map((a) => a.id);
  const evidence = unavailable.length ? { unavailable } : {};
  const readyAccounts = eligibleAccounts.filter((a) => toolState(a.provider) === 'ready');
  const anyReadySignedIn = readyAccounts.some((a) => loginState(a) === 'signed_in');
  if (picked) {
    if (!anyReadySignedIn && !signedIn.length && !unavailable.length) return null;
    return { target: null, disproved: anyReadySignedIn, signedIn, ...evidence };
  }
  if (anyReadySignedIn) return { target: null, disproved: true, signedIn, ...evidence };
  const hasUnknownTool = eligibleAccounts.some((a) => toolState(a.provider) === 'unknown');
  if (hasUnknownTool || readyAccounts.some((a) => loginState(a) === 'unknown')) {
    if (!signedIn.length && !unavailable.length) return null;
    return { target: null, disproved: false, signedIn, ...evidence };
  }
  const candidate = readyAccounts.find(hasRoomAfterSignIn);
  if (candidate) return { target: { provider: candidate.provider, account: candidate.id, machine: machineName }, disproved: false, signedIn, ...evidence };
  return { target: null, disproved: true, signedIn, ...evidence };
}
function signedIn(settings, machines, machineName, provider) {
  const physical = physicalProviderFor(provider);
  const states = machineName == null ? Object.values(machines) : [machines[machineName]];
  return settings.accounts.some((a) => a.provider === physical && !a.paused && states.some((m) => m?.accounts?.[a.id]));
}
function reservedProvider(settings, machines, machineName) {
  const order = [...new Set(settings.lead_order.flatMap((p) => p === 'any' ? settings.worker_order : [p]))];
  for (const entry of order) {
    const physical = physicalProviderFor(entry);
    if (harnessEnabled(settings, entry) && signedIn(settings, machines, machineName, physical)) return physical;
  }
  return null;
}
async function machineNameOf(hub, thread) {
  const configured = await hub.machines();
  const resolvedMachine = await hub.state.resolveMachine(configured, thread.machine);
  return Object.keys(configured).find((name) => configured[name] === resolvedMachine || configured[name].name === resolvedMachine?.name) || thread.machine;
}
// What leads and sub-leads are told about review families. "Mix families" with only one
// family signed in means one reviewer per round on that family, not two on it. Only sign-in
// counts, not per-tier models, so verifier choices for multi-family setups are unchanged.
// Placement uses the same answer, so a lone family outside the worker order still gets them.
function effectiveFamilies(settings, machines, machineName, blocked = new Set()) {
  if (settings.review_families !== 'both') return settings.review_families;
  const signed = Object.keys(PROVIDERS).filter((p) => settings.harnesses[p] && !blocked.has(p) && signedIn(settings, machines, machineName, p));
  return signed.length === 1 ? signed[0] : 'both';
}
async function reviewFamilies(hub, thread) {
  const [settings, machines, machineName] = await Promise.all([settingsStore.load(hub), usage.machineAccounts(hub), machineNameOf(hub, thread)]);
  const startProblems = require('./start-problems');
  const start = { ...startProblems.nativeStart(machines[machineName], thread, 'verifier', { comparison_build: thread.comparison_build }), accounts: settings.accounts };
  const blocked = new Set(Object.keys(PROVIDERS).filter(provider => startProblems.startProblem(machines[machineName], start, provider)));
  return effectiveFamilies(settings, machines, machineName, blocked);
}
function providerAccounts(settings, threads, provider) {
  return settings.accounts.filter(a => a.provider === provider).map(a => ({ ...a, live_sessions: threads.reduce((n, t) => n + t.sessions.filter(s => s.live && s.account === a.id).length, 0) }));
}
function heldBack(settings, reserved, role, provider, accounts, readings, now) {
  if (provider !== reserved || ['lead', 'sub-lead'].includes(role) || settings.held_back[role] !== true) return null;
  return usage.reserveHold(usage.forecast(accounts, readings, now), settings, now);
}
async function chooseSwitch(hub, thread, target) {
  const [settings, readings, machines, last, threads, machineName] = await Promise.all([settingsStore.load(hub), usage.placementReadings(hub), usage.machineAccounts(hub), usage.lastChosen(hub), require('./thread-work.js').snapshotsFor(hub, 'has_live_session'), machineNameOf(hub, thread)]);
  const now = Date.now(), provider = target.provider;
  const accounts = providerAccounts(settings, threads, provider);
  if (heldBack(settings, reservedProvider(settings, machines, machineName), target.role, provider, accounts, readings, now)) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const account = usage.rank(accounts, readings, machines, settings, machineName, now, last).find(a => a.next);
    if (!account) return null;
    if (!connectors.byProvider(provider)?.capabilities.preflight) return { account };
    const dir = account.id === `default-${provider}` ? null : `~/.wheelchair/accounts/${account.id}`;
    try { await hub.call(thread.machine, '/v1/preflight', 'POST', { dir }); return { account }; }
    catch { if (machines[machineName]) machines[machineName].accounts[account.id] = false; }
  }
  return null;
}
async function chooseRecovery(hub, thread, target, { source, since, destination } = {}) {
  if (!connectors.byProvider(target.provider)?.leadRecoveryFallbackPattern || target.role !== 'lead') return null;
  const [settings, machines, last, threads, machine] = await Promise.all([
    settingsStore.load(hub), usage.machineAccounts(hub, { fresh: Boolean(destination) }),
    usage.lastChosen(hub), require('./thread-work.js').snapshotsFor(hub, 'has_live_session'), machineNameOf(hub, thread),
  ]);
  const candidates = providerAccounts(settings, threads, target.provider)
    .filter(account => !destination || account.id === destination);
  const now = Date.now();
  const { accounts, readings } = await usage.recoveryPlacement(hub, candidates, { source, since, leave: settings.leave, now });
  let alternates = accounts.filter(account => account.id !== source);
  const own = accounts.filter(account => account.id === source);
  for (;;) {
    const next = eligible => usage.rank(eligible, readings, machines, settings, machine, now, last).find(account => account.next);
    const account = next(alternates) || next(own);
    if (!account) return null;
    const dir = account.id === `default-${target.provider}` ? null : `~/.wheelchair/accounts/${account.id}`;
    try {
      await hub.call(thread.machine, '/v1/preflight', 'POST', { dir });
    } catch {
      if (account.id === source) return null;
      alternates = alternates.filter(candidate => candidate.id !== account.id);
      continue;
    }
    const current = await settingsStore.load(hub);
    const still = current.accounts.find(candidate => candidate.id === account.id && candidate.provider === target.provider);
    if (!still) return null;
    const checked = await usage.recoveryPlacement(hub, [still], { source, since, leave: current.leave });
    return usage.rank(checked.accounts, checked.readings, machines, current, machine).some(candidate => candidate.next)
      ? { account }
      : null;
  }
}
async function choose(hub, thread, role, tier, constraints = {}) {
  let { provider, not_provider: excluded, quota_pool: quotaPool, cli } = constraints;
  const physicalLeadRequest = role === 'lead' && provider === PHYSICAL_PROVIDER && !excluded;
  if ((provider || excluded) && ((!physicalLeadRequest && !['worker', 'reviewer', 'verifier'].includes(role)) || (provider && excluded) || (provider && !Object.hasOwn(PROVIDERS, provider)) || (excluded && !Object.hasOwn(PROVIDERS, excluded)))) throw refusal(400, 'invalid provider constraint');
  if (quotaPool !== undefined && excluded) throw refusal(400, 'invalid provider constraint');
  const slot = await slotFor(hub, role, tier, thread);
  let requestedSelection = null;
  if (quotaPool !== undefined || provider === PHYSICAL_PROVIDER || cli === PHYSICAL_CLI) {
    requestedSelection = await agyPlacement.resolveSelection(hub, { quota_pool: quotaPool, provider, cli, slot });
  }
  let requestedKey = requestedSelection ? requestedSelection.key : provider;
  let explicitPool = Boolean(requestedSelection?.explicit);
  const machineName = await machineNameOf(hub, thread);
  const machineOptions = constraints.freshInventory ? { fresh: true, onlyMachine: machineName } : undefined;
  const [settings, readings, machines, last, threads] = await Promise.all([
    settingsStore.load(hub), usage.placementReadings(hub), usage.machineAccounts(hub, machineOptions),
    usage.lastChosen(hub), require('./thread-work.js').snapshotsFor(hub, 'has_live_session'),
  ]);
  const startProblems = require('./start-problems');
  const start = { ...startProblems.nativeStart(machines[machineName], thread, role, constraints), accounts: settings.accounts };
  const parent = thread.sessions?.find(session => session.name === constraints.started_by);
  if (!constraints._recovery && start.required && parent?.role === 'lead' && parent.transport !== 'native') throw refusal(409, "This thread's lead still runs in a terminal. Restart the lead first.");
  const problems = constraints._recovery ? {} : Object.fromEntries(Object.keys(PROVIDERS).map(provider => [provider, startProblems.startProblem(machines[machineName], start, provider)]).filter(([, problem]) => problem));
  const blocked = new Set(Object.keys(problems));
  if (constraints.inherited_pool && blocked.has(PHYSICAL_PROVIDER)) { requestedKey = undefined; provider = undefined; quotaPool = undefined; explicitPool = false; }
  const now = constraints.now ?? hub.now?.() ?? Date.now();
  const leadStart = { ...startProblems.nativeStart(machines[machineName], thread, 'lead'), accounts: settings.accounts };
  const leadBlocked = constraints._recovery ? new Set() : new Set(Object.keys(PROVIDERS).filter(provider => startProblems.startProblem(machines[machineName], leadStart, provider)));
  const reserved = await agyPlacement.resolveLeadReserve(hub, { settings, machines, machine: machineName, thread, tier: 'top', preview: constraints.preview, blocked: leadBlocked });
  let fallbackReview = null, droppedProvider = null, strictReview = null;
  const families = effectiveFamilies(settings, machines, machineName, blocked);
  if (!explicitPool && ['reviewer', 'verifier'].includes(role) && families !== 'both') {
    const family = families;
    let used = settings.harnesses[family] && !blocked.has(family) && signedIn(settings, machines, machineName, family);
    if (used) {
      try { await settingsStore.modelCommand(hub, [family, slot]); }
      catch (e) { if (e.code === 3) used = false; else throw e; }
    }
    provider = undefined; excluded = undefined; requestedKey = undefined; explicitPool = false;
    if (used) strictReview = family; else if (settings.review_families !== 'both') fallbackReview = family;
  }
  if (role === 'worker' && requestedKey && !explicitPool && (!harnessEnabled(settings, requestedKey) || blocked.has(physicalProviderFor(requestedKey)) || !signedIn(settings, machines, machineName, requestedKey))) {
    droppedProvider = physicalProviderFor(requestedKey);
    requestedKey = undefined;
    provider = undefined;
  }
  if (!thread.provider && thread.cli && thread.sessions?.length) thread.provider = providerOf(thread.cli);
  const pinnedBlocked = !constraints.ignorePin && isPinnedThreadLead(role, thread) && blocked.has(thread.provider);
  const pinned = !pinnedBlocked && !constraints.ignorePin && isPinnedThreadLead(role, thread);
  let pinnedKey = thread.provider;
  if (pinned && thread.provider === PHYSICAL_PROVIDER) {
    const pool = quotaPool ?? thread.quota_pool;
    if (pool !== undefined) {
      pinnedKey = keyForPool(pool) || thread.provider;
    } else {
      const sel = await agyPlacement.resolveSelection(hub, { provider: thread.provider, slot });
      pinnedKey = sel.key;
    }
  }
  let order = pinned ? [pinnedKey] : Object.hasOwn(settings.provider_orders, preferenceRole(role, thread)) ? expandOrder(settings.provider_orders[preferenceRole(role, thread)], settings) : [...settings.worker_order];
  if (pinned && !harnessEnabled(settings, pinnedKey)) {
    const physical = physicalProviderFor(pinnedKey);
    return {
      wait: {
        provider: physical,
        ...(isAntigravityKey(pinnedKey) ? { quota_pool: poolForKey(pinnedKey), selection_key: pinnedKey } : {}),
        until: new Date(now + 60000).toISOString(),
        reason: `${DISPLAY_NAMES[physical]} is left out in Settings`,
      },
    };
  }
  const eligibleEntry = entry => harnessEnabled(settings, entry)
    && (!constraints.excludeQuotaPool || poolForKey(entry) !== constraints.excludeQuotaPool)
    && (!constraints.providerFilter || constraints.providerFilter(physicalProviderFor(entry)));
  const allOrder = [...new Set(order.filter(Boolean))].filter(eligibleEntry);
  order = strictReview ? [strictReview].filter(eligibleEntry) : [...allOrder];
  if (requestedKey && role === 'worker' && !explicitPool) {
    try { await settingsStore.modelCommand(hub, [requestedKey, slot]); }
    catch (e) {
      if (e.code === 3) {
        const label = isAntigravityKey(requestedKey) ? `${PROVIDERS[PHYSICAL_PROVIDER].label} (${poolForKey(requestedKey)})` : PROVIDERS[requestedKey].label;
        throw refusal(400, `${label} is not used at ${slot}`);
      }
      throw e;
    }
  }
  const available = {};
  const margin = {};
  const appendRequested = requestedKey && eligibleEntry(requestedKey) && connectors.byProvider(physicalProviderFor(requestedKey))?.placement.appendWhenRequested && !order.includes(requestedKey);
  const candidates = explicitPool ? order.filter((entry) => entry === requestedKey) : (appendRequested ? [...order, requestedKey] : order);
  // Prefer another eligible account for this build only. A CLI limit with
  // no reset time must not permanently exclude the user's sole account.
  const previous = role === 'sub-lead' && !constraints.purpose && !constraints.post_verify && !requestedKey
    && thread.comparison_build && thread.sessions?.findLast(s => s.role === 'sub-lead' && s.status === 'stopped'
      && !s.live && s.local_run_id === thread.local_run_id && s.comparison_build?.run_id === thread.comparison_build.run_id
      && s.comparison_build?.approval_id === thread.comparison_build.approval_id);
  const limited = previous && previous._native_build_limit === previous.account && previous.account;
  let fallback;
  const configuredAll = await configuredForSlot(hub, candidates, slot);
  const configuredProviders = configuredAll.filter(entry => !blocked.has(physicalProviderFor(entry)));
  const agyEntries = configuredProviders.filter(isAntigravityKey);
  const agyResults = agyEntries.length
    ? await agyPlacement.resolveEntries(hub, {
        entries: agyEntries,
        machine: machineName,
        slot,
        settings,
        machines,
        readings,
        last,
        threads,
        excludeAccounts: constraints.excludeAccounts,
        model: constraints.model,
        effort: constraints.effort,
        requireModelAvailable: constraints.requireModelAvailable,
        now,
        preview: constraints.preview,
      })
    : {};
  for (const p of configuredProviders) {
    const physical = physicalProviderFor(p);
    const accounts = providerAccounts(settings, threads, physical);
    if (isAntigravityKey(p)) {
      if (p === reserved && !['lead', 'sub-lead'].includes(role) && settings.held_back[role] === true) {
        const poolF = await usage.poolForecast(hub, {
          selection_key: p,
          quota_pool: poolForKey(p),
          machine: machineName,
          sign_in_generation: machines?.[machineName]?.status?.sign_in_generation,
          now,
          machines,
        });
        margin[p] = usage.reserveHold(poolF, settings, now);
      }
      available[p] = agyResults[p]?.ok ? agyResults[p].account : null;
    } else {
      margin[p] = heldBack(settings, reserved, role, p, accounts, readings, now);
      const candidates = accounts.filter((a) => !constraints.excludeAccounts?.includes(a.id));
      const rank = list => usage.rank(list, readings, machines, settings, machineName, now, last).find(a => a.next);
      available[p] = rank(candidates);
      if (limited && available[p]?.id === limited) available[p] = rank(candidates.filter(a => a.id !== limited)) || available[p];
    }
    if (limited && available[p]?.id === limited && (!isAntigravityKey(p) || poolForKey(p) === previous.quota_pool)) {
      fallback = p;
    }
  }
  const normal = (exclude) => {
    let list = order.filter((p) => (!exclude || !matchesPhysicalProvider(p, exclude)) && !margin[p]);
    if (settings.save_for_leads && !['lead', 'sub-lead'].includes(role)) list = [...list.filter((p) => p !== reserved), ...list.filter((p) => p === reserved)];
    return list.find(p => p !== fallback && available[p]) || list.find(p => available[p]);
  };
  let picked, note;
  if (requestedKey && !margin[requestedKey] && available[requestedKey]) picked = requestedKey;
  else if (requestedKey && (role === 'worker' || explicitPool) && !margin[requestedKey]) picked = undefined;
  else if (excluded) {
    picked = normal(excluded);
    if (!picked && role !== 'worker') { picked = normal(); if (picked) note = `Could not avoid ${excluded}; using ${physicalProviderFor(picked)}.`; }
  } else {
    picked = normal();
    if (requestedKey && picked) {
      if (explicitPool) picked = undefined;
      else note = `Could not use ${physicalProviderFor(requestedKey)}; using ${physicalProviderFor(picked)}.`;
    }
  }
  if (picked && droppedProvider) note = `Could not use ${droppedProvider}; using ${physicalProviderFor(picked)}.`;
  // Mix families narrowed to one signed-in family still reports a constraint it could not meet.
  if (picked && settings.review_families === 'both' && strictReview) {
    if (constraints.provider && !matchesPhysicalProvider(picked, constraints.provider)) note = `Could not use ${constraints.provider}; using ${physicalProviderFor(picked)}.`;
    else if (constraints.not_provider && matchesPhysicalProvider(picked, constraints.not_provider)) note = `Could not avoid ${physicalProviderFor(picked)}; using ${physicalProviderFor(picked)}.`;
  }
  if (picked && fallbackReview) note = `Reviewers and checkers are set to ${PROVIDERS[fallbackReview].label}, but ${PROVIDERS[fallbackReview].label} is not available; using ${PROVIDERS[physicalProviderFor(picked)].label}.`;
  const signInEligible = eligibleAccountsFor(settings, configuredProviders);
  const signIn = role === 'lead'
    ? diagnoseLeadSignIn({ settings, machineName, eligibleAccounts: signInEligible, machines, readings, picked, now })
    : null;
  if (picked) {
    const skipped = startProblems.skipNote(problems, allOrder, picked, { requested: constraints.provider, own: pinnedBlocked ? thread.provider : null });
    if (skipped) note = [note, skipped].filter(Boolean).join(' ');
    const agy = isAntigravityKey(picked) ? agyResults[picked] : null;
    return {
      provider: physicalProviderFor(picked),
      ...(start.required ? { native_start: { required: true } } : {}),
      ...(pinnedBlocked ? { pinned_blocked: true } : {}),
      account: available[picked],
      slot,
      ...(agy ? {
        selection_key: picked,
        quota_pool: agy.quota_pool,
        ...(agy.model ? { model: agy.model } : {}),
        ...('effort' in agy ? { effort: agy.effort } : {}),
        ...(agy.sign_in_generation ? { sign_in_generation: agy.sign_in_generation } : {}),
      } : {}),
      ...(note ? { note } : {}),
      ...(signIn ? { signIn } : {}),
    };
  }
  if (!candidates.length) {
    if (explicitPool && requestedKey) {
      const entryName = `${DISPLAY_NAMES[PHYSICAL_PROVIDER]} (${requestedSelection.quota_pool === 'third-party' ? 'third party' : 'Gemini'})`;
      return {
        wait: {
          provider: PHYSICAL_PROVIDER,
          quota_pool: requestedSelection.quota_pool,
          selection_key: requestedKey,
          until: new Date(now + 60000).toISOString(),
          reason: harnessEnabled(settings, requestedKey)
            ? `${entryName} is outside this role's provider ladder in Settings → Models`
            : `${entryName} is left out in Settings`,
        },
        ...(signIn ? { signIn } : {}),
      };
    }
    return { wait: { provider: null, until: new Date(now + 60000).toISOString(), reason: "No enabled provider in this role's provider ladder in Settings → Models" } };
  }
  if (!configuredAll.length) {
    const only = candidates.length === 1 ? candidates[0] : null;
    const onlyPhysical = only ? physicalProviderFor(only) : null;
    return {
      wait: {
        provider: onlyPhysical,
        ...(only && isAntigravityKey(only) ? { quota_pool: poolForKey(only), selection_key: only } : {}),
        until: new Date(now + 60000).toISOString(),
        reason: only ? `${DISPLAY_NAMES[onlyPhysical]} is set to Not used for ${slot} in Settings → Models` : `All enabled providers on this role's ladder are set to Not used for ${slot} in Settings → Models`,
      },
    };
  }
  const relevant = requestedKey && (explicitPool || (role === 'worker' && !margin[requestedKey])) ? [requestedKey] : excluded && role === 'worker' ? order.filter((p) => !matchesPhysicalProvider(p, excluded)) : order;
  const resets = [];
  for (const entry of relevant) {
    if (blocked.has(physicalProviderFor(entry))) continue;
    if (isAntigravityKey(entry)) {
      const blocked = Date.parse(agyResults[entry]?.blocked_until);
      if (blocked > now) resets.push({ at: new Date(blocked).toISOString(), provider: physicalProviderFor(entry) });
      continue;
    }
    for (const a of settings.accounts) {
      if (a.provider !== entry || a.paused || !machines[machineName]?.accounts?.[a.id]) continue;
      const reading = usage.effective(readings[a.id], now);
      const blockers = [];
      const hardLimit = Date.parse(reading?.limited_until);
      if (hardLimit > now) blockers.push(hardLimit);
      let unknownReset = false;
      for (const key of ['five_hour', 'week']) if (reading?.[key] && reading[key].used >= 100 - settings.leave) {
        const reset = Date.parse(reading[key].resets_at);
        if (!(reset > now)) {
          if (hardLimit > now) continue;
          unknownReset = true;
          break;
        }
        blockers.push(reset);
      }
      if (!unknownReset && blockers.length) resets.push({ at: new Date(Math.max(...blockers)).toISOString(), provider: physicalProviderFor(entry) });
    }
  }
  resets.sort((a, b) => a.at.localeCompare(b.at));
  const waitingEntry = strictReview || (pinned ? pinnedKey : (role === 'worker' || explicitPool) && requestedKey && !margin[requestedKey] ? requestedKey : role === 'lead' ? order[0] || null : null);
  const waitingProvider = waitingEntry ? physicalProviderFor(waitingEntry) : null;
  const agyWaitEntry = waitingEntry && isAntigravityKey(waitingEntry)
    ? waitingEntry
    : (relevant.length === 1 && isAntigravityKey(relevant[0]) ? relevant[0] : null);
  const agyWait = agyWaitEntry ? agyResults[agyWaitEntry] : null;
  const waitUntil = resets[0]?.at || agyWait?.retry_at || new Date(now + 60000).toISOString();
  const problemWait = startProblems.problemWait(problems, configuredAll.filter(entry => relevant.includes(entry)), machineName, machines[machineName], waitUntil, resets[0]);
  if (problemWait) return { wait: problemWait };
  const forecastHeld = relevant.some((entry) => margin[entry] === 'forecast' && available[entry]);
  const waitReason = forecastHeld
    ? `The weekly forecast is holding ${DISPLAY_NAMES[physicalProviderFor(reserved)]} for leads`
    : relevant.length === 1 && agyWait?.reason
    ? agyWait.reason
    : `no ${relevant.length === 1 ? physicalProviderFor(relevant[0]) + ' account' : 'account'} has room`;
  return {
    wait: {
      provider: waitingProvider,
      ...(agyWaitEntry ? { quota_pool: poolForKey(agyWaitEntry), selection_key: agyWaitEntry } : {}),
      ...(agyWait && 'blocked_until' in agyWait ? { blocked_until: agyWait.blocked_until } : {}),
      ...(agyWait?.retry_at ? { retry_at: agyWait.retry_at } : {}),
      until: waitUntil,
      reason: waitReason,
    },
    ...(signIn ? { signIn } : {}),
  };
}
module.exports = { machineNameOf, preferenceRole, isPinnedThreadLead, expandOrder, chooseSwitch, chooseRecovery, choose, slotFor, reservedProvider, reviewFamilies, signInEligibility };
