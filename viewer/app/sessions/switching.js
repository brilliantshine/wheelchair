'use strict';
// Move an agent to another account
const usage = require('../usage.js');
const leadRecovery = require('../lead-recovery.js');
const succession = require('../succession.js');
const projectLead = require('../project-lead.js');
const connectors = require('../../../connectors');
const { chooseSwitch } = require('../balancer.js');
const crypto = require('node:crypto');
const { sessionProject } = require('./start-request');


const CARRY_ON = '[wc:context switch] Your account hit its usage limit, so this conversation was moved to another account. Carry on from where you stopped.';
async function restoreSwitchLimit(hub, target, account) {
  const reading = (await usage.readings(hub))[account];
  if (reading?.limited_until) target.limited_until = reading.limited_until;
}
async function rollbackOrdinarySwitch(hub, thread, target, fallbackFrom, receivedAt) {
  const last = target.switches?.at(-1);
  const from = target.switching?.from || fallbackFrom || (last?.to === target.switching?.to ? last.from : target.account);
  const swDowngrade = target.switching?.downgrade_evidence;
  target.account = from;
  delete target.switching;
  if (swDowngrade && leadRecovery.isProtectedLead(target)) {
    const retryAt = swDowngrade.retry_at || (await leadRecovery.resolveOrdinaryLimit(hub, from, swDowngrade.reading)).limitedUntil;
    await leadRecovery.beginHold(hub, thread, target, {
      source: from,
      since: swDowngrade.at || receivedAt || new Date().toISOString(),
      generation: swDowngrade.generation ?? target.pane_generation ?? null,
      effort: swDowngrade.effort ?? target.source_effort ?? target.effort ?? null,
      retryAt,
      reassessDestination: false,
    });
  } else {
    await restoreSwitchLimit(hub, target, from);
  }
}
async function requestSwitch(hub, threadId, name, switchId, from, account, request) {
  await hub.withCoordinatedThread(threadId, async () => {
    const thread = await hub.thread(threadId);
    const target = thread.sessions.find(s => s.name === name);
    if (!target || target.switching?.id !== switchId) return;
    if (succession.blocksDelivery(thread, target)) {
      await rollbackOrdinarySwitch(hub, thread, target, from);
      await hub.save(thread);
      return;
    }
    let accepted = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (thread.project_lead && (!target.live || !await projectLead.isOn(hub))) break;
      try { await hub.call(request.machine, `/v1/sessions/${encodeURIComponent(name)}/switch`, 'POST', request.body); accepted = true; break; }
      catch (error) { if (error.status || attempt === 2) break; await new Promise(resolve => setTimeout(resolve, 2000)); }
    }
    if (accepted) {
      target.account = account.id;
      (target.switches ||= []).push({ from, to: account.id, at: target.switching.at });
      await usage.recordChosen(hub, target.provider, account.id);
    } else {
      await rollbackOrdinarySwitch(hub, thread, target, from);
    }
    await hub.save(thread);
  });
}

async function tryDeferredAutoSwitch(hub, thread, target) {
  if (!target?.live || target.restart_hold || target.switching || succession.blocksDelivery(thread, target) || succession.ownedLimit(thread, target)) return false;
  if (!connectors.byProvider(target.provider)?.capabilities.liveSwitch) return false;
  const selection = await chooseSwitch(hub, thread, target);
  if (!selection) return false;
  const id = crypto.randomUUID(), from = target.account, account = selection.account;
  target.switching = { id, to: account.id, at: new Date().toISOString(), from, source_generation: target.pane_generation ?? null };
  delete target.limited_until;
  delete target.quiet_check_at;
  delete target.managed_turn_generation;
  const body = { switch_id: id, account: { id: account.id, dir: account.id === `default-${target.provider}` ? null : `~/.wheelchair/accounts/${account.id}` }, model: target.model ?? null, ...sessionProject(thread) };
  await hub.save(thread);
  setImmediate(() => requestSwitch(hub, thread.id, target.name, id, from, account, { machine: thread.machine, body }).catch(() => {}));
  return true;
}
module.exports = { tryDeferredAutoSwitch, CARRY_ON, rollbackOrdinarySwitch, requestSwitch };
