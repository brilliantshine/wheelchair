'use strict';

const settingsStore = require('./settings.js');
const usage = require('./usage.js');
const { appError } = require('./state.js');
const { resolveAntigravityAdmission } = require('./agy-admission.js');
const {
  PHYSICAL_PROVIDER,
  PHYSICAL_CLI,
  PHYSICAL_ACCOUNT,
  selectionKeyForPool,
} = require('../../connectors').antigravitySelection;

const THIRD_PARTY_POOL = 'third-party';
const GEMINI_KEY = selectionKeyForPool(PHYSICAL_PROVIDER);
const THIRD_PARTY_KEY = selectionKeyForPool(THIRD_PARTY_POOL);
const LOGICAL_KEYS = Object.freeze([GEMINI_KEY, THIRD_PARTY_KEY]);
const POOL_BY_KEY = Object.freeze({
  [GEMINI_KEY]: PHYSICAL_PROVIDER,
  [THIRD_PARTY_KEY]: THIRD_PARTY_POOL,
});

function isAntigravityKey(key) {
  return key === GEMINI_KEY || key === THIRD_PARTY_KEY;
}

function poolForKey(key) {
  return Object.hasOwn(POOL_BY_KEY, key) ? POOL_BY_KEY[key] : null;
}

function keyForPool(pool) {
  return selectionKeyForPool(pool);
}

function physicalProviderFor(key) {
  return isAntigravityKey(key) ? PHYSICAL_PROVIDER : key;
}

function matchesPhysicalProvider(entry, filterProvider) {
  if (!filterProvider) return true;
  return entry === filterProvider || (filterProvider === PHYSICAL_PROVIDER && isAntigravityKey(entry));
}

function preferenceRole(role, thread) {
  return role === 'lead' ? (thread?.assistant ? 'assistant' : thread?.project_lead ? 'project-lead' : 'lead') : role;
}

async function defaultSlotFor(hub, role, requestedTier = 'top', thread = null, loadedSettings = null, loadSettings = settingsStore.load) {
  const settings = loadedSettings || await loadSettings(hub);
  const prefRole = preferenceRole(role, thread);
  if (Object.hasOwn(settings.provider_orders || {}, prefRole)) return settings.other_agents[prefRole];
  const tier = ({ haiku: 'light', sonnet: 'standard', opus: 'heavy' })[requestedTier] || requestedTier;
  try {
    const slot = settingsStore.tier(tier, 'tier', true);
    return slot === 'top' ? 'heavy' : slot;
  } catch {
    throw appError(400, `unknown tier "${requestedTier}"; use light, standard, heavy, critical, or top`);
  }
}

function physicalSignedIn(settings, machines, machineName, provider) {
  const states = machineName == null ? Object.values(machines || {}) : [machines?.[machineName]];
  return (settings.accounts || []).some(
    (a) => a.provider === provider && !a.paused && states.some((m) => m?.accounts?.[a.id])
  );
}

function physicalAccounts(settings, threads) {
  return (settings.accounts || [])
    .filter((a) => a.provider === PHYSICAL_PROVIDER)
    .map((a) => ({
      ...a,
      live_sessions: (threads || []).reduce(
        (n, t) => n + (t.sessions || []).filter((s) => s.live && s.account === a.id).length,
        0
      ),
    }));
}

function legacyBlockedUntil(reading, effectiveFn, leave, now) {
  const effective = effectiveFn(reading, now);
  if (!effective) return null;
  const blockers = [];
  const hardLimit = Date.parse(effective.limited_until);
  if (hardLimit > now) blockers.push(hardLimit);
  for (const windowKey of ['five_hour', 'week']) {
    if (effective[windowKey] && effective[windowKey].used >= 100 - leave) {
      const reset = Date.parse(effective[windowKey].resets_at);
      if (!(reset > now)) {
        if (hardLimit > now) continue;
        return null;
      }
      blockers.push(reset);
    }
  }
  return blockers.length ? new Date(Math.max(...blockers)).toISOString() : null;
}

function createAntigravityPlacement(deps = {}) {
  const resolveAdmission = deps.resolveAdmission || resolveAntigravityAdmission;
  const loadSettings = deps.loadSettings || settingsStore.load;
  const loadModels = deps.loadModels || settingsStore.models;
  const machineAccounts = deps.machineAccounts || usage.machineAccounts;
  const rank = deps.rank || usage.rank;
  const effective = deps.effective || usage.effective;
  const slotFor = deps.slotFor || ((hub, role, tier, thread, loaded) => defaultSlotFor(hub, role, tier, thread, loaded, loadSettings));

  async function resolveSelection(hub, { quota_pool, provider, cli, slot, pins } = {}) {
    if (quota_pool !== undefined && quota_pool !== null && quota_pool !== '') {
      const key = selectionKeyForPool(quota_pool);
      if (!key) throw appError(400, `invalid Antigravity quota_pool "${quota_pool}"`);
      if (provider && physicalProviderFor(provider) !== PHYSICAL_PROVIDER) {
        throw appError(400, `quota_pool "${quota_pool}" conflicts with provider "${provider}"`);
      }
      if (cli && cli !== PHYSICAL_CLI) {
        throw appError(400, `quota_pool "${quota_pool}" conflicts with cli "${cli}"`);
      }
      return { key, quota_pool, physicalProvider: PHYSICAL_PROVIDER, explicit: true };
    }
    if (provider === THIRD_PARTY_KEY) {
      if (cli && cli !== PHYSICAL_CLI) throw appError(400, `provider "${provider}" conflicts with cli "${cli}"`);
      return { key: THIRD_PARTY_KEY, quota_pool: THIRD_PARTY_POOL, physicalProvider: PHYSICAL_PROVIDER, explicit: true };
    }
    if (provider !== PHYSICAL_PROVIDER && cli !== PHYSICAL_CLI) return null;
    if (provider && provider !== PHYSICAL_PROVIDER) {
      throw appError(400, `cli "${cli}" conflicts with provider "${provider}"`);
    }
    const loadedPins = pins || await loadModels(hub);
    if (loadedPins?.malformed) return { key: GEMINI_KEY, quota_pool: PHYSICAL_PROVIDER, physicalProvider: PHYSICAL_PROVIDER, explicit: false };
    const moved = slot ? loadedPins?.[THIRD_PARTY_KEY]?.[slot] : null;
    if (moved?.model && moved.model !== 'none') {
      return { key: THIRD_PARTY_KEY, quota_pool: THIRD_PARTY_POOL, physicalProvider: PHYSICAL_PROVIDER, explicit: false };
    }
    return { key: GEMINI_KEY, quota_pool: PHYSICAL_PROVIDER, physicalProvider: PHYSICAL_PROVIDER, explicit: false };
  }

  async function resolveEntries(hub, {
    entries = LOGICAL_KEYS,
    machine,
    slot,
    settings: givenSettings,
    machines: givenMachines,
    readings = {},
    last = {},
    threads = [],
    accounts: givenAccounts,
    excludeAccounts = [],
    model,
    effort,
    now = Date.now(),
  } = {}) {
    const settings = givenSettings || await loadSettings(hub);
    const machines = givenMachines || await machineAccounts(hub);
    const candidates = (givenAccounts || physicalAccounts(settings, threads))
      .filter((a) => !excludeAccounts.includes(a.id));
    const results = {};

    for (const key of entries) {
      const quota_pool = poolForKey(key);
      if (!quota_pool) continue;
      if (!candidates.length) {
        results[key] = {
          ok: false,
          key,
          quota_pool,
          physicalProvider: PHYSICAL_PROVIDER,
          reason: 'Antigravity account is unavailable',
        };
        continue;
      }

      const admission = await resolveAdmission(hub, {
        machine,
        account: PHYSICAL_ACCOUNT,
        quota_pool,
        slot,
        model,
        effort,
        leave: settings.leave,
      });

      if (!admission?.ok) {
        results[key] = {
          ok: false,
          key,
          quota_pool,
          physicalProvider: PHYSICAL_PROVIDER,
          reason: admission?.reason || `Antigravity ${key} is unavailable`,
          ...(admission && 'blocked_until' in admission ? { blocked_until: admission.blocked_until } : {}),
          ...(admission && 'retry_at' in admission ? { retry_at: admission.retry_at } : {}),
        };
        continue;
      }

      if (quota_pool === THIRD_PARTY_POOL) {
        const account = candidates.find((a) => a.id === PHYSICAL_ACCOUNT) || candidates[0];
        results[key] = {
          ok: true,
          key,
          quota_pool,
          physicalProvider: PHYSICAL_PROVIDER,
          account,
          model: admission.model,
          effort: admission.effort ?? null,
          ...(admission.sign_in_generation ? { sign_in_generation: admission.sign_in_generation } : {}),
        };
        continue;
      }

      const ranked = rank(candidates, readings, machines, settings, machine, now, last);
      const account = ranked.find((a) => a.next);
      if (account) {
        results[key] = {
          ok: true,
          key,
          quota_pool,
          physicalProvider: PHYSICAL_PROVIDER,
          account,
          model: admission.model,
          effort: admission.effort ?? null,
          ...(admission.sign_in_generation ? { sign_in_generation: admission.sign_in_generation } : {}),
        };
      } else {
        const blockedUntil = legacyBlockedUntil(readings?.[PHYSICAL_ACCOUNT], effective, settings.leave ?? 10, now);
        results[key] = {
          ok: false,
          key,
          quota_pool,
          physicalProvider: PHYSICAL_PROVIDER,
          reason: ranked[0]?.reason || 'no account has room',
          ...(blockedUntil ? { blocked_until: blockedUntil } : {}),
        };
      }
    }

    return results;
  }

  async function resolveLeadReserve(hub, {
    settings: givenSettings,
    machines: givenMachines,
    machine,
    slot,
    thread = null,
    tier = 'top',
    order: givenOrder,
  } = {}) {
    const settings = givenSettings || await loadSettings(hub);
    const machines = givenMachines || await machineAccounts(hub);
    const order = givenOrder || [
      ...new Set((settings.lead_order || []).flatMap((p) => (p === 'any' ? (settings.worker_order || []) : [p]))),
    ];
    let leadSlot = slot;

    for (const entry of order) {
      if (!isAntigravityKey(entry)) {
        if (settings.harnesses?.[entry] && physicalSignedIn(settings, machines, machine, entry)) return entry;
        continue;
      }
      if (!settings.harnesses?.[PHYSICAL_PROVIDER] || settings.harnesses?.[entry] === false) continue;
      if (!physicalSignedIn(settings, machines, machine, PHYSICAL_PROVIDER)) continue;
      if (!leadSlot) leadSlot = await slotFor(hub, 'lead', tier, thread, settings);
      const admission = await resolveAdmission(hub, {
        machine,
        account: PHYSICAL_ACCOUNT,
        quota_pool: poolForKey(entry),
        slot: leadSlot,
        modelOnly: true,
      });
      if (admission?.ok) return entry;
    }

    return null;
  }

  return {
    resolveSelection,
    resolveEntries,
    resolveLeadReserve,
  };
}

const defaultPlacement = createAntigravityPlacement();

module.exports = {
  PHYSICAL_PROVIDER,
  PHYSICAL_CLI,
  PHYSICAL_ACCOUNT,
  GEMINI_KEY,
  THIRD_PARTY_KEY,
  LOGICAL_KEYS,
  isAntigravityKey,
  poolForKey,
  keyForPool,
  physicalProviderFor,
  matchesPhysicalProvider,
  createAntigravityPlacement,
  resolveSelection: defaultPlacement.resolveSelection,
  resolveEntries: defaultPlacement.resolveEntries,
  resolveLeadReserve: defaultPlacement.resolveLeadReserve,
};
