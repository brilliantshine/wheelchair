'use strict';
// Hold messages at a usage limit and release them
module.exports = { releaseLimits, settleExpiredLimit, hasNativeUsageHold, checkNativeUsageHold };
const { splitProvider } = require('./quota-pools');
const { antigravitySelection: { PHYSICAL_PROVIDER } } = require('../../../connectors');
const usage = require('../usage.js');
const leadRecovery = require('../lead-recovery.js');
const { replacementPlacement } = require('./placement');
const quiet = require('../quiet.js');
const { enqueue } = require('./queue');
const followThrough = require('../follow-through.js');
const { deliver } = require('./deliver');
const succession = require('../succession.js');
const { applyProjectTools } = require('./tool-status');


function hasNativeUsageHold(target) {
  return target.transport === 'native' && target.native_limit?.key
    && !target.native_limit.authentication && !target.native_limit.context;
}

async function restoreNativeUsageDeadline(hub, thread, target) {
  if (!hasNativeUsageHold(target) || target.limited_until) return;
  const reading = splitProvider(target.provider) && target.quota_pool !== PHYSICAL_PROVIDER
    ? null : (await usage.readings(hub))[target.account];
  const at = target.native_limit.at;
  const resolved = reading ? await leadRecovery.resolveOrdinaryLimit(hub, target.account, { ...reading, quota_bucket: 'ordinary' }, Date.parse(at)) : {};
  target.limited_until = resolved.quotaBucket ? resolved.limitedUntil : new Date(Date.parse(at) + 3600000).toISOString();
  target.limit_observed_at = at;
  await hub.save(thread);
}

// Asking for room reads every sign-in on the machine, so a held agent asks once a minute, not every pass.
const LIMIT_ROOM_MS = 60_000;
const limitRoomAsked = new WeakMap();
function limitRoomDue(hub, thread, target) {
  if (!limitRoomAsked.has(hub)) limitRoomAsked.set(hub, new Map());
  const asked = limitRoomAsked.get(hub);
  const now = hub.now?.() ?? Date.now();
  for (const [key, at] of asked) if (at + LIMIT_ROOM_MS <= now) asked.delete(key);
  const key = `${thread.id} ${target.name} ${target.native_limit.key}`;
  if (asked.has(key)) return false;
  asked.set(key, now);
  return true;
}

async function checkNativeUsageHold(hub, thread, target) {
  if (require('../handoff.js').frozen(hub, thread) || thread._archive_input_hold) return;
  await restoreNativeUsageDeadline(hub, thread, target);
  if (await settleExpiredLimit(hub, thread, target)) return;
  if (target.recovery || target.pending_submit_reconcile
      || target._helper_stop_pending || (target.role === 'lead' && target._stall?.reason === 'limit')) return;
  if (target.role === 'lead' && (thread.active_lead && target.name !== thread.active_lead)) return;
  if (!limitRoomDue(hub, thread, target)) return;
  const selection = await replacementPlacement(hub, thread, target);
  if (!selection || selection.account.id === target.account) return;
  if (Date.parse(target.limited_until) <= (hub.now?.() ?? Date.now())) {
    await settleExpiredLimit(hub, thread, target);
    return;
  }
  if (target._stall?.reason !== 'limit') {
    await quiet.report(hub, thread, target, 'limit', { delivery: 'may_have_been_received' });
    await hub.save(thread);
  }
  if (target.role !== 'lead' && await quiet.stopStalled(hub, thread, target, { wait: false })) await hub.save(thread);
}

async function settleExpiredLimit(hub, thread, target, { deliver: deliverNow = false } = {}) {
  if (!target.live || target.recovery || !target.limited_until || !(Date.parse(target.limited_until) <= (hub.now?.() ?? Date.now()))) return false;
  if (require('../handoff.js').frozen(hub, thread)) return false;
  if (target.switching && target.limit_resume === false) return false;
  const nativeUsage = hasNativeUsageHold(target);
  delete target.limited_until;
  if (nativeUsage) {
    delete target.native_limit;
    if (target._stall?.reason === 'limit') quiet.clear(thread, target, 'turn', hub);
  }
  const resume = nativeUsage || target.limit_resume !== false;
  delete target.limit_resume;
  if (resume) await enqueue(hub, thread, target.name, 'Continue.', 'app', true, { save: true, deliver: deliverNow });
  else {
    // The held turn completed, so no later turn end will look at earlier unfinished requests.
    if (target.role === 'lead') followThrough.wake(hub, thread);
    await hub.save(thread);
    if (deliverNow) await deliver(hub, thread, target);
  }
  return true;
}
async function releaseLimits(hub) {
  for (const listed of await require('../thread-work.js').snapshotsFor(hub, 'limited_live')) await hub.withThread(listed.id, async () => {
    const thread = await hub.thread(listed.id);
    if (require('../handoff.js').frozen(hub, thread)) return;
    for (const target of thread.sessions) if (target.live && !target.restart_hold && !succession.blocksDelivery(thread, target)) {
      await restoreNativeUsageDeadline(hub, thread, target);
      if (!target.limited_until || Date.parse(target.limited_until) > (hub.now?.() ?? Date.now())) continue;
      if (target.recovery) {
        delete target.limited_until;
        await leadRecovery.tick(hub, thread, target, { applyProjectTools, enqueue, deliver });
      } else {
        await settleExpiredLimit(hub, thread, target, { deliver: true });
      }
    }
  });
}
