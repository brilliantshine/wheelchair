'use strict';

const settings = require('./settings.js');
const usage = require('./usage.js');
const ready = require('./ready.js');
const { poolForModel, selectionKeyForPool, PHYSICAL_ACCOUNT, PHYSICAL_PROVIDER } = require('../../connectors').antigravitySelection;

const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
const fail = (reason) => ({ ok: false, reason });

// Dependencies are injectable for isolated fixtures. Production always uses the shared catalog.
function createAntigravityAdmission(deps = {}) {
  const loadSettings = deps.loadSettings || settings.load;
  const loadModels = deps.loadModels || settings.models;
  const machineAccounts = deps.machineAccounts || usage.machineAccounts;
  const outOfDate = deps.outOfDate || ready.outOfDate;
  const catalog = deps.requestModelCatalog;
  const placement = deps.poolPlacement || ((hub, args) => args.quota_pool === 'third-party'
    ? (deps.thirdPartyEligibility || usage.thirdPartyEligibility)(hub, args)
    : usage.poolPlacement(hub, args));

  return async function resolveAntigravityAdmission(hub, { machine, account = PHYSICAL_ACCOUNT, quota_pool, slot, model, effort, modelOnly = false, requireModelAvailable = false, leave, targetState } = {}) {
    const key = selectionKeyForPool(quota_pool);
    if (!key) return fail('Antigravity quota pool is unknown');
    const accountId = typeof account === 'string' ? account : account?.id;
    if (accountId !== PHYSICAL_ACCOUNT) return fail('Antigravity account is unavailable');
    let value, state;
    try {
      if (typeof hub.machines === 'function' && typeof hub.state?.resolveMachine === 'function') {
        const configured = await hub.machines();
        const resolved = await hub.state.resolveMachine(configured, machine);
        machine = Object.keys(configured).find((name) => configured[name] === resolved || configured[name].name === resolved?.name) || machine;
      }
      [value, state] = await Promise.all([loadSettings(hub), targetState || machineAccounts(hub, { fresh: true }).then((states) => states[machine])]);
    } catch { return fail('Antigravity target status is unavailable'); }
    if (!state?.reachable) return fail(`${machine} is not reachable`);
    if (await outOfDate(hub, state.status)) return fail(`${machine} needs updating`);
    const status = state.status || {};
    const generation = status.sign_in_generation;
    if (!modelOnly) {
      const configured = value.accounts?.find((entry) => entry.id === accountId && entry.provider === PHYSICAL_PROVIDER);
      if (value.harnesses?.[PHYSICAL_PROVIDER] === false || !configured || configured.paused) return fail('Antigravity is disabled or paused');
      if (!state.accounts?.[accountId]) return fail(`Antigravity is not signed in on ${machine}`);
      if (quota_pool === 'third-party' && (status.split_quotas !== 1 || typeof generation !== 'string' || !generation)) return fail(`${machine} needs an Antigravity split quota upgrade or sign-in`);
    }
    let cell;
    if (model == null) {
      try {
        const pins = await loadModels(hub);
        if (pins.malformed) return fail('Antigravity model settings are invalid');
        cell = pins[key]?.[slot];
      } catch { return fail('Antigravity model settings are unavailable'); }
      if (!cell?.model || cell.model === 'none') return fail(`Antigravity ${key} model is not used for ${slot}`);
      model = cell.model;
      if (effort == null) effort = cell.effort;
    }
    if (typeof model !== 'string' || !model || model === 'none') return fail('Antigravity model is unresolved');
    const requestCatalog = catalog || require('./agy-catalog.js').requestModelCatalog;
    let result;
    try { result = await requestCatalog(hub, { machine, account: accountId, sign_in_generation: generation }); }
    catch (error) { result = { state: 'error', models: [], reason: error.message }; }
    const known = result?.state === 'known' && Array.isArray(result.models);
    const rows = known ? result.models : [];
    // A suffix is an effort only when this target establishes a shared base.
    const suffix = model.match(/^(.+)-(low|medium|high|xhigh|max)$/);
    if (suffix && rows.some((row) => row.value === suffix[1] && row.efforts?.length >= 2)) {
      model = suffix[1];
      effort ||= suffix[2];
    }
    const row = rows.find((entry) => entry.value === model);
    const family = poolForModel(model, row);
    if (cell?.unresolved && (!row || row.pool !== quota_pool || family !== quota_pool)) return fail(`Antigravity model ${model} is unresolved`);
    if (known && !row && (quota_pool === 'third-party' || modelOnly || requireModelAvailable)) {
      return { ...fail(`Antigravity model ${model} is unavailable on ${machine}`), model_missing: true };
    }
    if (family !== quota_pool || (row?.pool && row.pool !== family)) return fail(`Antigravity model ${model} is unresolved or belongs to another pool`);
    if (quota_pool === 'third-party' && (!known || row.pool !== quota_pool)) return fail(!known && result?.reason || `Antigravity model ${model} is unavailable on ${machine}`);
    if (row && Array.isArray(row.efforts) && effort) {
      const levels = row.efforts.filter((level) => LEVELS.includes(level));
      if (!row.efforts.length) effort = null;
      else if (!row.efforts.includes(effort) && LEVELS.includes(effort) && levels.length) {
        const below = levels.filter((level) => LEVELS.indexOf(level) <= LEVELS.indexOf(effort));
        effort = below.length ? below.reduce((a, b) => LEVELS.indexOf(a) > LEVELS.indexOf(b) ? a : b) : levels.reduce((a, b) => LEVELS.indexOf(a) < LEVELS.indexOf(b) ? a : b);
      }
    }
    if (!modelOnly) {
      const decision = await placement(hub, { quota_pool, account: accountId, machine, sign_in_generation: generation, leave: leave ?? value.leave, now: hub.now?.() ?? Date.now(), machines: { [machine]: state } });
      if (decision?.eligible !== true) return { ...fail(decision?.reason || `Antigravity ${quota_pool} quota is unavailable`), ...(decision && 'blocked_until' in decision ? { blocked_until: decision.blocked_until } : {}), ...(decision && 'retry_at' in decision ? { retry_at: decision.retry_at } : {}) };
    }
    return { ok: true, quota_pool, model, effort: effort || null, ...(typeof generation === 'string' && generation ? { sign_in_generation: generation } : {}) };
  };
}

const resolveAntigravityAdmission = createAntigravityAdmission();
module.exports = { resolveAntigravityAdmission, createAntigravityAdmission };
