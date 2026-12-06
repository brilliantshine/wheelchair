'use strict';

const connectors = require('../../connectors');
const settings = require('./settings.js');
const usage = require('./usage.js');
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
  const [initial, state] = await Promise.all([settings.load(hub), usage.probeState(hub)]);
  const { readings, latestWeeklyProbeAt } = state;
  const attempts = hub.usageAttempts ||= new Map();
  const now = Date.now();
  // The existing trigger (stale current reading) or the weekly cadence (stale weekly probe) makes a probe due.
  // A five-hour-only event refreshes `readings` but never the weekly probe time, so it cannot delay the weekly probe.
  const due = (id) => !readings[id] || now - Date.parse(readings[id].at) >= INTERVAL || !latestWeeklyProbeAt[id] || now - Date.parse(latestWeeklyProbeAt[id]) >= INTERVAL;
  const candidates = initial.accounts.filter((a) => connectors.byProvider(a.provider)?.capabilities.usageProbe && !a.paused &&
    due(a.id) && (!attempts.has(a.id) || now - attempts.get(a.id) >= INTERVAL));
  let recorded = false;
  for (const candidate of candidates) {
    const [current, states, machines] = await Promise.all([
      settings.load(hub), usage.machineAccounts(hub), hub.machines(),
    ]);
    const account = current.accounts.find((a) => a.id === candidate.id);
    if (!account || !connectors.byProvider(account.provider)?.capabilities.usageProbe || account.paused) continue;
    const probeWhileLive = Boolean(connectors.byProvider(account.provider)?.usage?.probeWhileLive);
    const local = await hub.state.resolveMachine(machines, 'hub');
    const localName = Object.entries(machines).find(([, m]) => local && (m.name === local.name || (m.address === local.address && m.port === local.port)))?.[0] || 'hub';
    const eligible = Object.keys(states).filter((name) => states[name].reachable && states[name].accounts[account.id]).sort();
    if (eligible.includes(localName)) eligible.unshift(eligible.splice(eligible.indexOf(localName), 1)[0]);
    if (!eligible.length) continue;
    const choices = connectors.byProvider(account.provider)?.usage?.tryEveryMachine ? eligible : eligible.slice(0, 1);
    for (const machine of choices) {
      try {
        const [snapshot, threads] = await Promise.all([usage.probeState(hub), hub.allThreads()]);
        const snapshotAtLaunch = snapshot.readings[account.id];
        const publishAtLaunch = probeWhileLive || !live(threads, account.id);
        const started = new Date().toISOString();
        attempts.set(account.id, Date.parse(started));
        const { reading } = await hub.call(machine, '/v1/usage', 'POST', {
          account: account.id, cli: PROVIDERS[account.provider].cli,
          dir: account.id === `default-${account.provider}` ? null : `~/.wheelchair/accounts/${account.id}`,
        }, 35000);
        const [after, afterThreads] = await Promise.all([settings.load(hub), hub.allThreads()]);
        const still = after.accounts.find((a) => a.id === account.id);
        if (!still || still.paused) break;
        const publishCurrent = publishAtLaunch && (probeWhileLive || !live(afterThreads, account.id));
        const recoveryOnly = !publishCurrent && recovering(afterThreads, account.provider, account.id);
        if (await usage.recordProbe(hub, { ...reading, at: started, machine }, { publishCurrent, snapshotAtLaunch, recoveryOnly })) recorded = true;
        break;
      } catch { /* A failed probe leaves the previous reading in place. */ }
    }
  }
  if (recorded) await sessions.retryWaiting(hub);
}

module.exports = { pollIdle };
