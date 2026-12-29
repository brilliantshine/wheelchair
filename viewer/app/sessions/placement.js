'use strict';
// Choose the provider, account, model and effort
const { providerOf, PROVIDERS, cliOf } = require('../providers.js');
const { refusal, appError } = require('../state.js');
const balancer = require('../balancer.js');
const { slotFor } = require('../balancer.js');
const settingsStore = require('../settings.js');
const connectors = require('../../../connectors');
const { placementRequest } = require('../launch-admission.js');
const { splitProvider, validPool } = require('./quota-pools');
const { isDeepStrictEqual } = require('node:util');
const usage = require('../usage.js');
const agyPlacement = require('../agy-placement.js');
const { addCard } = require('../cards.js');
const { isMultiRepoThread } = require('../multi-repo.js');
const { special } = require('../assistant.js');



// Spec "How the hub picks a session's model": model cells are per provider and role.
async function resolveModel(hub, cli, role, requestedTier = 'top', thread = null, resolvedSlot = null) {
  if (!providerOf(cli)) throw refusal(400, `unknown cli: ${cli}`);
  const slot = resolvedSlot || await slotFor(hub, role, requestedTier, thread);
  const provider = providerOf(cli);
  try {
    const model = (await settingsStore.modelCommand(hub, [provider, slot])).stdout.trim();
    let effort;
    if (PROVIDERS[provider].effort) effort = (await settingsStore.modelCommand(hub, ['effort', provider, slot])).stdout.trim() || undefined;
    return { model, effort, slot };
  } catch (error) {
    if (error.code === 3) throw refusal(400, `${provider} is not used at ${slot}; use the other CLI`);
    throw appError(400, (error.stderr || error.message).trim());
  }
}

async function resolveScout(hub, provider, tier) {
  const args = connectors.byProvider(provider)?.models.familyCommand ? ['family', provider, tier] : [provider, tier];
  try {
    let model = (await settingsStore.modelCommand(hub, args)).stdout.trim();
    // A level model's scout is named by its member id, when the saved list has that member.
    if (provider === settingsStore.levelTool()?.provider) {
      const effort = (await settingsStore.modelCommand(hub, ['effort', provider, tier])).stdout.trim();
      const levels = effort ? await settingsStore.modelLevels(hub, provider, model) : null;
      if (levels?.length >= 2 && levels.includes(effort)) model = `${model}-${effort}`;
    }
    return model.length > settingsStore.MODEL_MAX ? null : model;
  } catch (error) {
    if (error.code === 3) return null;
    throw appError(400, (error.stderr || error.message).trim());
  }
}

const SESSION_ROLES = new Set([
  'lead',
  'sub-lead',
  'mapper',
  'designer',
  'worker',
  'reviewer',
  'verifier',
  'researcher',
]);

// Spec §2: a requested worker effort, checked once the provider is known and before preflight.
function checkEffort(settings, role, cli, effort) {
  if (role !== 'worker' || effort === undefined) return;
  if (PROVIDERS[providerOf(cli)]?.effort === false) return;
  const manifest = connectors.manifest(cli);
  const supported = manifest.models.efforts;
  const highest = supported.at(-1);
  const efforts = ['low', 'medium', 'high', 'xhigh', 'max'];
  if (!supported.includes(effort)) {
    if (efforts.indexOf(effort) > efforts.indexOf(highest)) throw refusal(400, `${manifest.label}'s highest effort is ${highest}`);
    throw refusal(400, `${manifest.label} has no ${effort} effort`);
  }
  const ceiling = settings.escalation.max_effort;
  const max = ceiling === 'max' && !supported.includes(ceiling) ? highest : ceiling;
  if (efforts.indexOf(effort) > efforts.indexOf(max)) throw refusal(400, `effort ${effort} is above the highest effort in Settings (${max})`);
}

const helperEligible = (provider) => connectors.byProvider(provider)?.readOnlyHelper === true;
const HELPER_PROVIDER_ERROR = 'project-chat researcher helpers require a provider with enforced read-only mode (codex, claude, or openrouter)';

async function checkWorkerTier(hub, role, tier) {
  if (role !== 'worker') return;
  const maxTier = (await settingsStore.load(hub)).escalation.max_tier;
  const slot = await slotFor(hub, role, tier);
  if (settingsStore.WORK_TIERS.indexOf(slot) > settingsStore.WORK_TIERS.indexOf(maxTier)) {
    throw refusal(400, `tier ${slot} is above the highest tier in Settings (${maxTier})`);
  }
}

function choosePlacement(hub, thread, role, input) {
  const constraints = thread.project_lead && role === 'researcher'
    ? { ...input, providerFilter: provider => helperEligible(provider) && (!input.providerFilter || input.providerFilter(provider)) }
    : input;
  return balancer.choose(hub, thread, role, input.tier, constraints);
}

async function replacementPlacement(hub, thread, target) {
  if (!target.account || !Object.hasOwn(PROVIDERS, target.provider) || !SESSION_ROLES.has(target.role)) return null;
  const request = target._placement || placementRequest({
    role: target.role, cli: target.cli, quota_pool: target.quota_pool,
    provider: ['worker', 'reviewer', 'verifier'].includes(target.role) ? target.provider : undefined,
    verification_round: target.comparison_report?.round_id, verification_slot: target.comparison_report?.slot,
    post_verify: target.post_verify_card,
  });
  if (request.role !== target.role || (splitProvider(target.provider) && !validPool(target.quota_pool))
      || (target.comparison_build && !isDeepStrictEqual(target.comparison_build, thread.comparison_build))) return null;
  if (target.role === 'verifier' && target.comparison_report
      && (request.verification_round !== target.comparison_report.round_id || request.verification_slot !== target.comparison_report.slot)) return null;
  // Old settings need their normal migration before the decision can be made read-only.
  try {
    const saved = await hub.state.settings(null);
    if (saved && saved.agy_order_split !== true) return null;
    const replacement = structuredClone(thread);
    if (target.role === 'sub-lead' && target.comparison_build) {
      const previous = replacement.sessions.find(session => session.name === target.name);
      if (!previous) return null;
      Object.assign(previous, { live: false, status: 'stopped' });
    }
    await checkWorkerTier(hub, target.role, request.tier);
    const requiredProvider = request.provider ?? (target._placement ? null : target.provider);
    const constraints = {
      ...request,
      started_by: target.started_by, comparison_build: target.comparison_build, purpose: target.purpose,
      freshInventory: true,
      providerFilter: provider => (!requiredProvider || provider === requiredProvider) && provider !== request.not_provider,
      ...(splitProvider(target.provider)
        ? { excludeQuotaPool: target.quota_pool }
        : { excludeAccounts: [target.account] }),
    };
    const selection = await usage.withPlacementSnapshot(hub, () => choosePlacement(hub, replacement, target.role, constraints));
    if (!selection.account || selection.account.id === target.account) return null;
    const settings = await settingsStore.load(hub);
    checkEffort(settings, target.role, cliOf(selection.provider), request.effort);
    return selection;
  } catch {
    // Model, settings or inventory evidence can be unavailable. Keep the original hold.
    return null;
  }
}

async function preparePlacement(hub, thread, role, input = {}, { saveOnError = true } = {}) {
  if (input.quota_pool !== undefined) {
    // An explicit entry request: refuse a bad pool or a conflicting provider or CLI before
    // anything is chosen or saved. Without a pool, the Antigravity CLI stays a legacy request.
    if (input.not_provider !== undefined) throw (input._waiting ? appError : refusal)(400, `quota_pool "${input.quota_pool}" conflicts with not_provider "${input.not_provider}"`);
    await agyPlacement.resolveSelection(hub, { quota_pool: input.quota_pool, provider: input.provider, cli: input.cli });
  }
  if (input._waiting) input._waiting._placement ??= placementRequest({ ...(input._waiting.pending_start || input), role });
  if (role === 'lead' && input._waiting?.sign_in_request?.active) {
    const local = await require('../signin-requests.js').reconcileLocal(hub, thread, input._waiting, input.tier);
    if (local.changed && saveOnError) await hub.save(thread);
  }
  let selection = await choosePlacement(hub, thread, role, input);
  if (selection.wait) {
    if (thread.project_lead && role === 'researcher' && (
      selection.wait.reason === "No enabled provider in this role's provider ladder in Settings → Models"
      || /Not used for /.test(selection.wait.reason || '')
    )) {
      throw refusal(400, HELPER_PROVIDER_ERROR);
    }
    return { wait: selection.wait, selection };
  }
  if (role === 'lead' && input._waiting?.sign_in_request?.active) {
    const reconciled = await require('../signin-requests.js').reconcileSelection(hub, thread, input._waiting, selection);
    if (reconciled.changed && saveOnError) await hub.save(thread);
  }
  let cli = cliOf(selection.provider);
  checkEffort(await settingsStore.load(hub), role, cli, input.effort);
  if (PROVIDERS[selection.provider].preflight) {
    const dir = selection.account.id === `default-${selection.provider}` ? null : `~/.wheelchair/accounts/${selection.account.id}`;
    try { await hub.call(thread.machine, '/v1/preflight', 'POST', { dir }); }
    catch (error) {
      const machineState = await usage.machineAccounts(hub);
      const configured = await hub.machines();
      const resolvedMachine = await hub.state.resolveMachine(configured, thread.machine);
      const machineName = Object.keys(configured).find((name) => configured[name] === resolvedMachine || configured[name].name === resolvedMachine?.name) || thread.machine;
      if (machineState[machineName]) machineState[machineName].accounts[selection.account.id] = false;
      selection = await choosePlacement(hub, thread, role, input);
      // Fallback selection can observe a newer machine snapshot. Only reconcile clearance here.
      if (role === 'lead' && input._waiting?.sign_in_request?.active) {
        const reconciled = await require('../signin-requests.js').reconcileSelection(hub, thread, input._waiting, selection, { offerRequest: false });
        if (reconciled.changed && !selection.wait && saveOnError) await hub.save(thread);
      }
      if (selection.wait) {
        if (role === 'lead') {
          addCard(thread, { kind: 'needs', title: 'Codex preflight failed', body: `Codex preflight failed: ${error.message}`, ...(input._waiting ? { waiting_session: input._waiting.name, blocker_type: 'codex_preflight' } : {}) }, { system: true });
          if (saveOnError) await hub.save(thread);
        }
        throw (error.machine_response ? refusal : appError)(409, `Codex preflight failed: ${error.message}`);
      }
      cli = cliOf(selection.provider);
      checkEffort(await settingsStore.load(hub), role, cli, input.effort);
      if (PROVIDERS[selection.provider].preflight) {
        const retryDir = selection.account.id === `default-${selection.provider}` ? null : `~/.wheelchair/accounts/${selection.account.id}`;
        try { await hub.call(thread.machine, '/v1/preflight', 'POST', { dir: retryDir }); }
        catch (retryError) { throw (retryError.machine_response ? refusal : appError)(409, `Codex preflight failed: ${retryError.message}`); }
      }
    }
  }
  await usage.recordChosen(hub, selection.provider, selection.account.id);
  const previousLead = role === 'lead' && selection.pinned_blocked ? { provider: thread.provider, cli: thread.cli, quota_pool: thread.quota_pool } : null;
  if (role === 'lead' && (!thread.provider || thread.assistant || thread.project_lead)) { thread.provider = selection.provider; thread.cli = cli; }
  let resolved;
  if (splitProvider(selection.provider) && validPool(selection.quota_pool)) {
    // Recheck the model placement chose on the target itself, just before the start.
    const effort = input.effort ?? selection.effort;
    const admission = await require('../agy-admission.js').resolveAntigravityAdmission(hub, {
      machine: thread.machine, account: selection.account.id, quota_pool: selection.quota_pool, slot: selection.slot,
      ...(selection.model ? { model: selection.model } : {}),
      ...(input.requireModelAvailable === true ? { requireModelAvailable: true } : {}),
      ...(effort != null ? { effort } : {}),
    });
    if (!admission.ok) {
      const wait = { provider: selection.provider, quota_pool: selection.quota_pool, until: new Date(Date.now() + 60000).toISOString(), reason: admission.reason, ...('blocked_until' in admission ? { blocked_until: admission.blocked_until } : {}), ...('retry_at' in admission ? { retry_at: admission.retry_at } : {}) };
      return { wait, selection: { ...selection, wait } };
    }
    selection.model = admission.model;
    selection.effort = admission.effort;
    if (admission.sign_in_generation) selection.sign_in_generation = admission.sign_in_generation;
    else delete selection.sign_in_generation;
    resolved = { model: admission.model, effort: admission.effort, slot: selection.slot };
  } else resolved = await resolveModel(hub, cli, role, input.tier, thread, selection.slot);
  const settings = await settingsStore.load(hub);
  // Worked out before the scouts, so they read the list this may refresh.
  const levels = role === 'sub-lead' ? await settingsStore.levelLines(hub, settings) : [];
  let scout;
  if (role === 'lead' || role === 'sub-lead') {
    scout = { light: await resolveScout(hub, selection.provider, settings.other_agents.scout), heavy: null };
    if (role === 'sub-lead') scout.heavy = await resolveScout(hub, selection.provider, settings.other_agents['scout-heavy']);
  }
  const layers = settingsStore.roleLayers(settings, role, thread.project, scout, selection.provider, false, { projectLead: thread.project_lead, assistant: Boolean(thread.assistant), multiRepo: isMultiRepoThread(thread) ? thread.multi_repo : undefined, levels, verification: !special(thread) && ['lead', 'sub-lead'].includes(role) ? settingsStore.effectiveVerification(thread, settings) : undefined });
  const sessionEffort = PROVIDERS[selection.provider].effort ? (splitProvider(selection.provider) && validPool(selection.quota_pool) ? (resolved.effort || null) : (input.effort || resolved.effort || null)) : null;
  if (previousLead) {
    thread.provider = selection.provider; thread.cli = cli;
    if (selection.quota_pool) thread.quota_pool = selection.quota_pool; else delete thread.quota_pool;
  }
  return { wait: null, selection, cli, resolved, settings, scout, levels, layers, sessionEffort, previousLead };
}
module.exports = { SESSION_ROLES, resolveModel, resolveScout, preparePlacement, replacementPlacement, checkWorkerTier };
