'use strict';

const { antigravitySelection } = require('../../connectors');
const settings = require('./settings.js');
const usage = require('./usage.js');
const { PHYSICAL_ACCOUNT, PHYSICAL_CLI, PHYSICAL_PROVIDER, poolForModel } = antigravitySelection;

const TTL = 30_000;
const TIMEOUT = 15_000;
const LIMIT = 128;
const hubs = new WeakMap();
const unknown = () => ({ state: 'unknown', models: [] });

function cacheFor(hub) {
  let cache = hubs.get(hub);
  if (!cache) { cache = new Map(); hubs.set(hub, cache); }
  return cache;
}
async function target(hub, name) {
  const machines = await hub.machines();
  const entry = await hub.state.resolveMachine(machines, name);
  if (!entry) return null;
  return Object.keys(machines).find(key => machines[key] === entry) || entry.name || null;
}
function generation(state) {
  const status = state?.status;
  const value = status?.sign_in_generation;
  return typeof value === 'string' && value ? value : null;
}
function family(value) {
  return typeof value === 'string' ? value.match(/^(gemini|claude|gpt)(?:[-\s]|$)/i)?.[1].toLowerCase() || null : null;
}
function normalize(rows) {
  if (!Array.isArray(rows)) throw new Error('invalid catalog');
  return rows.map(row => {
    if (!row || typeof row.value !== 'string' || !row.value || typeof row.label !== 'string' || !Array.isArray(row.efforts) || !row.efforts.every(e => typeof e === 'string')) throw new Error('invalid catalog row');
    return { value: row.value, label: row.label, efforts: [...new Set(row.efforts)], pool: poolForModel(row.value, row), family: family(row.value) || family(row.label) };
  });
}
function bounded(promise) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('catalog timeout')), TIMEOUT); timer.unref?.(); })]).finally(() => clearTimeout(timer));
}
async function requestModelCatalog(hub, { machine, account = PHYSICAL_ACCOUNT, sign_in_generation } = {}) {
  const name = await target(hub, machine);
  if (!name || account !== PHYSICAL_ACCOUNT) return unknown();
  let states;
  try { states = await bounded(usage.machineAccounts(hub)); } catch { return unknown(); }
  const observedGeneration = generation(states[name]);
  if (!states[name]?.reachable || !states[name]?.accounts?.[account] || states[name]?.status?.split_quotas !== 1 || (observedGeneration && observedGeneration !== sign_in_generation)) return unknown();
  const cache = cacheFor(hub);
  const key = `${name}\0${account}`;
  let entry = cache.get(key);
  const gen = typeof sign_in_generation === 'string' && sign_in_generation ? sign_in_generation : null;
  if (!entry) {
    entry = { generation: gen, serial: 0, observed: [] };
    cache.set(key, entry);
    if (cache.size > LIMIT) cache.delete(cache.keys().next().value);
  } else if (entry.generation !== gen) {
    entry.generation = gen;
    entry.serial++;
    entry.current = null;
    entry.failedAt = 0;
    entry.inflight = null;
  }
  if (entry.current && Date.now() - entry.current.at < TTL) return entry.current.result;
  if (entry.failedAt && Date.now() - entry.failedAt < TTL) return unknown();
  if (entry.inflight) return entry.inflight;
  const serial = ++entry.serial;
  const promise = (async () => {
    try {
      const response = await bounded(hub.call(name, '/v1/model-catalog', 'POST', { account, cli: PHYSICAL_CLI, dir: null }, TIMEOUT));
      if (!response || response.state !== 'known') throw new Error('unknown catalog');
      const observed = normalize(response.models);
      const grouped = new Map();
      for (const row of observed) {
        const prior = grouped.get(row.value);
        if (!prior) grouped.set(row.value, { ...row, conflict: !row.pool });
        else if (!row.pool || prior.family !== row.family || prior.pool !== row.pool) prior.conflict = true;
        else prior.efforts = [...new Set([...prior.efforts, ...row.efforts])];
      }
      const models = [...grouped.values()].filter(row => !row.conflict).map(({ family: _family, conflict: _conflict, ...row }) => row);
      // A sign-in change observed while the request was running invalidates its result.
      const states = await bounded(usage.machineAccounts(hub, { fresh: true }));
      const latest = generation(states[name]);
      if (cache.get(key) !== entry || entry.serial !== serial || (gen && latest !== gen) || !states[name]?.reachable || !states[name]?.accounts?.[account] || states[name]?.status?.split_quotas !== 1) return unknown();
      const result = { state: 'known', models };
      entry.failedAt = 0;
      entry.current = { at: Date.now(), result };
      entry.observed = observed;
      return result;
    } catch { if (entry.serial === serial) entry.failedAt = Date.now(); return unknown(); }
    finally { if (entry.serial === serial) entry.inflight = null; }
  })();
  entry.inflight = promise;
  return promise;
}

async function modelCatalogOptions(hub) {
  const [config, states] = await Promise.all([settings.load(hub), usage.machineAccounts(hub)]);
  const account = config.accounts.find(a => a.id === PHYSICAL_ACCOUNT && a.provider === PHYSICAL_PROVIDER && !a.paused);
  if (!account || !config.harnesses[PHYSICAL_PROVIDER]) return { models: [], loading: false };
  const cache = cacheFor(hub);
  const names = new Set();
  let loading = false;
  for (const [name, state] of Object.entries(states)) {
    if (!state.reachable || !state.accounts?.[PHYSICAL_ACCOUNT] || state.status?.split_quotas !== 1) continue;
    const canonical = await target(hub, name);
    if (!canonical || names.has(canonical)) continue;
    names.add(canonical);
    const gen = generation(state);
    const entry = cache.get(`${canonical}\0${PHYSICAL_ACCOUNT}`);
    if ((!entry?.failedAt || Date.now() - entry.failedAt >= TTL || entry.generation !== gen) && (!entry?.current || entry.generation !== gen || Date.now() - entry.current.at >= TTL)) {
      loading = true;
      requestModelCatalog(hub, { machine: canonical, sign_in_generation: gen }).catch(() => {});
    }
  }
  const byId = new Map();
  for (const name of names) {
    const entry = cache.get(`${name}\0${PHYSICAL_ACCOUNT}`);
    if (!entry || entry.inflight) loading = true;
    for (const row of entry?.observed || []) {
      const prior = byId.get(row.value);
      if (!prior) byId.set(row.value, { ...row, efforts: [...row.efforts], conflict: !row.pool });
      else if (!row.pool || prior.pool !== row.pool || prior.family !== row.family) prior.conflict = true;
      else prior.efforts = [...new Set([...prior.efforts, ...row.efforts])];
    }
  }
  return { models: [...byId.values()].filter(row => !row.conflict).map(({ family: _family, conflict: _conflict, ...row }) => row), loading };
}

// Drops what this hub believes about the target's catalog, so the next request asks the machine.
// Used when the machine's own launch contradicts a cached catalog; an in-flight answer is discarded.
async function invalidateModelCatalog(hub, { machine, account = PHYSICAL_ACCOUNT } = {}) {
  const name = await target(hub, machine).catch(() => null);
  const entry = name && cacheFor(hub).get(`${name}\0${account}`);
  if (!entry) return false;
  entry.serial++;
  entry.current = null;
  entry.failedAt = 0;
  entry.inflight = null;
  return true;
}

module.exports = { requestModelCatalog, modelCatalogOptions, invalidateModelCatalog };
