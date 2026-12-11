'use strict';

const connectors = require('../../connectors');
const settings = require('./settings.js');
const usage = require('./usage.js');
const agyUsage = require('./agy-usage.js');
const sessions = require('./sessions.js');
const { PROVIDERS } = require('./providers.js');
const INTERVAL = 9 * 60_000;

function live(threads, id) {
  return threads.some((thread) => thread.sessions?.some((session) => session.live && session.account === id));
}
function recovering(threads, provider, id) {
  return threads.some(thread => thread.sessions?.some(session => session.live && session.provider === provider &&
    (session.recovery?.source === id || session.switching?.downgrade_evidence?.account === id)));
}

async function pollIdle(hub) {
  await usage.reconcileAgyLegacy?.(hub);
  const [initial, state] = await Promise.all([settings.load(hub), usage.probeState(hub)]);
  const { readings, latestWeeklyProbeAt, agyThirdParty = {} } = state;
  const attempts = hub.usageAttempts ||= new Map();
  const now = Date.now();
  // The existing trigger (stale current reading) or the weekly cadence (stale weekly probe) makes a probe due.
  // A five-hour-only event refreshes `readings` but never the weekly probe time, so it cannot delay the weekly probe.
  const due = (id) => Boolean(hub.usageRefresh?.has(id)) || !readings[id] || now - Date.parse(readings[id].at) >= INTERVAL || !latestWeeklyProbeAt[id] || now - Date.parse(latestWeeklyProbeAt[id]) >= INTERVAL;
  const candidates = initial.accounts.filter((a) => {
    const manifest = connectors.byProvider(a.provider);
    if (!manifest?.capabilities.usageProbe || a.paused) return false;
    if (manifest.usage?.splitQuotas) return true;
    return due(a.id) && (!attempts.has(a.id) || now - attempts.get(a.id) >= INTERVAL);
  });
  let recorded = false;
  for (const candidate of candidates) {
    const [current, states, machines] = await Promise.all([
      settings.load(hub), usage.machineAccounts(hub), hub.machines(),
    ]);
    const account = current.accounts.find((a) => a.id === candidate.id);
    const manifest = account && connectors.byProvider(account.provider);
    if (!account || !manifest?.capabilities.usageProbe || account.paused) continue;
    const probeWhileLive = Boolean(manifest.usage?.probeWhileLive);
    const splitProvider = Boolean(manifest.usage?.splitQuotas);
    const local = await hub.state.resolveMachine(machines, 'hub');
    const localName = Object.entries(machines).find(([, m]) => local && (m.name === local.name || (m.address === local.address && m.port === local.port)))?.[0] || 'hub';
    const eligible = Object.keys(states).filter((name) => states[name].reachable && states[name].accounts[account.id]).sort();
    if (eligible.includes(localName)) eligible.unshift(eligible.splice(eligible.indexOf(localName), 1)[0]);
    if (!eligible.length) continue;
    const accountRefresh = Boolean(hub.usageRefresh?.delete(account.id));
    const choices = splitProvider || manifest.usage?.tryEveryMachine ? eligible : eligible.slice(0, 1);
    for (const machine of choices) {
      const support = states[machine]?.status;
      const generation = support?.sign_in_generation;
      const split = splitProvider && support?.split_quotas === 1 && typeof generation === 'string' && generation.length > 0;
      if (splitProvider && !split && machine !== choices[0]) continue;
      const targetRefresh = splitProvider && hub.agyUsageRefresh?.delete(agyUsage.key(account.id, machine));
      const refreshRequested = accountRefresh || targetRefresh;
      if (splitProvider) {
        if (split) {
          const entry = agyThirdParty[agyUsage.key(account.id, machine)];
          const geminiDue = machine === choices[0] && (refreshRequested || due(account.id));
          const thirdPartyDue = refreshRequested || !entry || entry.sign_in_generation !== generation || !entry.at || now - Date.parse(entry.at) >= INTERVAL;
          const attemptKey = `${account.id}\0${machine}\0${generation}`;
          if ((!geminiDue && !thirdPartyDue) || (!refreshRequested && attempts.has(attemptKey) && now - attempts.get(attemptKey) < INTERVAL)) continue;
        } else if ((!refreshRequested && !due(account.id)) || (!refreshRequested && attempts.has(account.id) && now - attempts.get(account.id) < INTERVAL)) {
          continue;
        }
      }
      const attemptKey = split ? `${account.id}\0${machine}\0${generation}` : account.id;
      try {
        const [snapshot, threads] = await Promise.all([usage.probeState(hub), require('./thread-work.js').snapshotsFor(hub, 'has_live_session')]);
        const snapshotAtLaunch = snapshot.readings[account.id];
        const publishAtLaunch = probeWhileLive || !live(threads, account.id);
        const started = new Date().toISOString();
        attempts.set(attemptKey, Date.parse(started));
        const response = await hub.call(machine, '/v1/usage', 'POST', {
          account: account.id, cli: PROVIDERS[account.provider].cli,
          dir: account.id === `default-${account.provider}` ? null : `~/.wheelchair/accounts/${account.id}`,
          ...(split ? { split_quotas: 1 } : {}),
        }, 35000);
        const [after, afterThreads] = await Promise.all([settings.load(hub), require('./thread-work.js').snapshotsFor(hub, 'has_live_session')]);
        const still = after.accounts.find((a) => a.id === account.id);
        if (!still || still.paused) break;
        const publishCurrent = publishAtLaunch && (probeWhileLive || !live(afterThreads, account.id));
        const recoveryOnly = !publishCurrent && recovering(afterThreads, account.provider, account.id);
        if (split) {
          const fresh = await usage.machineAccounts(hub, { fresh: true });
          const currentGeneration = fresh[machine]?.status?.sign_in_generation;
          if (response?.split_quotas === 1 && response.sign_in_generation === generation && fresh[machine]?.status?.split_quotas === 1 && currentGeneration === generation && fresh[machine]?.accounts?.[account.id]) {
            if (await usage.recordSplitProbe(hub, { account: account.id, machine, generation, at: started, pools: response.pools }, { publishCurrent: publishCurrent && machine === choices[0], geminiEnabled: machine === choices[0], snapshotAtLaunch, recoveryOnly })) recorded = true;
          } else {
            attempts.delete(attemptKey);
          }
          continue;
        }
        if (response?.reading && await usage.recordProbe(hub, { ...response.reading, at: started, machine }, { publishCurrent, snapshotAtLaunch, recoveryOnly })) recorded = true;
        if (!splitProvider) break;
      } catch { /* A failed probe leaves the previous reading in place. */ }
    }
  }
  if (recorded) await sessions.retryWaiting(hub);
}

module.exports = { pollIdle };
