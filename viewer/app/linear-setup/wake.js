'use strict';
const crypto = require('node:crypto');
const { Store } = require('./store');
const leads = require('../project-lead');
const restart = require('../live-restart');
const { scopeChanged } = require('./upkeep');

const MESSAGE = '[wc:from app] Linear setup has started for this project. Read "Linear setup" in <root>/protocol/app/project-lead.md and follow it. Only save proposals: do not change the board, its categories or anything in Linear. Do not reply in chat.';

async function record(owner, key, job, receipt) {
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || draft.wake.cycle !== job.wake.cycle || draft.state !== 'comparing') return Store.NO_CHANGE;
    if (draft.wake.attempts >= receipt.attempt) return Store.NO_CHANGE;
    draft.wake.sent_at ||= receipt.at;
    draft.wake.attempts = receipt.attempt;
  });
}

async function send(owner, key, job, thread, attempt) {
  const hub = owner.hub;
  const receiptKey = `${job.id}:${job.wake.cycle}:${attempt}`;
  const receipt = thread._linear_setup_wakes?.[receiptKey];
  if (receipt) return record(owner, key, job, receipt);
  let lead = [...thread.sessions].reverse().find(item => item.role === 'lead' && item.live);
  if (!lead) {
    const started = await leads.startLead(hub, thread, null, { linearSetup: true });
    if (!started) return;
    lead = started.lead;
    thread = await hub.thread(thread.id);
  }
  const at = new Date(hub.now()).toISOString();
  await hub.enqueue(thread, lead.name, MESSAGE, 'app', false, {
    linearSetup: true,
    deliver: lead.status !== 'waiting',
    onEnqueued: () => { (thread._linear_setup_wakes ||= {})[receiptKey] = { at, attempt }; },
  });
  await record(owner, key, job, { at, attempt });
}

async function run(owner, key) {
  const job = await owner.store.get(key);
  if (!job || job.state !== 'comparing' || job.wake.attempts || !job.wake.cycle) return;
  const [machine, project] = JSON.parse(key);
  const context = await owner.context({ machine, project });
  if (context.hold || !context.on || scopeChanged(job, context) || !await leads.isOn(owner.hub)) return;
  const leadThread = await leads.ensure(owner.hub, { machine, path: project });
  await owner.hub.withThread(leadThread.id, async () => {
    const current = await owner.hub.thread(leadThread.id);
    if (restart.isPending(current)) return;
    await leads.guard(owner.hub, current);
    const latest = await owner.store.get(key);
    if (!latest || latest.id !== job.id || latest.state !== 'comparing' || latest.wake.cycle !== job.wake.cycle || latest.wake.attempts) return;
    await send(owner, key, latest, current, 1);
  });
}

function schedule(owner, key) {
  owner.wakeRunning ||= new Map();
  if (owner.wakeRunning.has(key)) return owner.wakeRunning.get(key);
  const work = Promise.resolve().then(() => owner.closed ? undefined : run(owner, key))
    .catch(() => { console.error('linear setup wake: internal'); })
    .finally(() => owner.wakeRunning.delete(key));
  owner.wakeRunning.set(key, work);
  return work;
}

async function started(owner, key) {
  await owner.store.change(key, job => {
    if (!job || job.state !== 'comparing') return Store.NO_CHANGE;
    job.wake.cycle = crypto.randomUUID();
  });
  schedule(owner, key);
}
async function tick(owner) {
  await Promise.all((await owner.store.all()).map(([key]) => schedule(owner, key)));
}
function ask() {}
module.exports = { started, tick, ask };
