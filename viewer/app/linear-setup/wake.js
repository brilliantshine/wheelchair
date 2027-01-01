'use strict';
const crypto = require('node:crypto');
const { Store } = require('./store');
const { appError } = require('../state');
const { requireJob } = require('./edits');
const leads = require('../project-lead');
const restart = require('../live-restart');
const { scopeChanged } = require('./upkeep');
const notice = require('./notice');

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

async function projectLeads(owner, key, job, on) {
  let changed = false;
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || draft.state !== 'comparing' || draft.wake.cycle !== job.wake.cycle) return Store.NO_CHANGE;
    if (!on && draft.wake.problem !== 'project-leads-off') {
      draft.wake.off_problem = draft.wake.problem;
      draft.wake.problem = 'project-leads-off'; changed = true;
    } else if (on && draft.wake.problem === 'project-leads-off') {
      draft.wake.problem = draft.wake.off_problem || null;
      delete draft.wake.off_problem; changed = true;
    } else return Store.NO_CHANGE;
  });
  if (changed) await notice.changed(owner, key);
}

async function stopped(owner, key, job) {
  let changed = false;
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || draft.state !== 'comparing' || draft.wake.cycle !== job.wake.cycle || draft.wake.problem === 'stopped') return Store.NO_CHANGE;
    const last = Math.max(Date.parse(draft.wake.sent_at) || 0, Date.parse(draft.wake.saved_at) || 0);
    if (!last || owner.hub.now() - last < 900000) return Store.NO_CHANGE;
    draft.wake.problem = 'stopped'; changed = true;
  });
  if (changed) await notice.changed(owner, key);
}

async function failed(owner, key, job, reason) {
  let changed = false;
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || draft.wake.restart?.id !== job.wake.restart.id) return Store.NO_CHANGE;
    draft.wake.problem = { kind: 'restart-failed', reason }; changed = true;
  });
  if (changed) await notice.changed(owner, key);
}

function replacementAfter(thread, previous) {
  const sessions = thread.sessions || [];
  const position = previous ? sessions.findIndex(session => session.name === previous) : -1;
  return sessions.slice(position + 1).find(session => session.role === 'lead') || null;
}

async function restartLead(owner, key, job, thread) {
  const attempt = job.wake.restart;
  if (attempt.expected) {
    let result;
    try { result = await restart.startOrReplay(owner.hub, thread.id, { expected_lead: attempt.expected, attempt_id: attempt.id }); }
    catch (error) { await failed(owner, key, job, error.message); return; }
    if (result.state === 'failed') { await failed(owner, key, job, result.error || 'Restart failed.'); return; }
    if (result.state !== 'succeeded') return;
    thread = await owner.hub.thread(thread.id);
    const replacement = thread.sessions.find(session => session.name === result.replacement);
    if (!replacement?.live || !replacement.ready) return;
  } else {
    let replacement = replacementAfter(thread, attempt.previous);
    if (!replacement) {
      try {
        await owner.hub.withThread(thread.id, async () => {
          const current = await owner.hub.thread(thread.id);
          if (restart.isPending(current)) return;
          await leads.guard(owner.hub, current);
          if (!replacementAfter(current, attempt.previous)) await leads.startLead(owner.hub, current);
        });
      } catch (error) { await failed(owner, key, job, error.message); return; }
      thread = await owner.hub.thread(thread.id);
      replacement = replacementAfter(thread, attempt.previous);
    }
    if (!replacement) return;
    if (!replacement.live && replacement.status === 'stopped') { await failed(owner, key, job, replacement.error || 'Lead could not be started.'); return; }
    if (!replacement.live || !replacement.ready) return;
  }
  let changed = false;
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || draft.state !== 'comparing' || draft.wake.restart?.id !== attempt.id) return Store.NO_CHANGE;
    Object.assign(draft.wake, { cycle: attempt.id, sent_at: null, saved_at: null, attempts: 0, problem: null });
    delete draft.wake.restart; changed = true;
  });
  if (changed) { await notice.changed(owner, key); await run(owner, key); }
}

async function run(owner, key) {
  let job = await owner.store.get(key);
  if (!job || job.state !== 'comparing') return;
  if (!job.wake.cycle) { await initialize(owner, key); job = await owner.store.get(key); }
  if (!job || job.state !== 'comparing' || !job.wake.cycle) return;
  const [machine, project] = JSON.parse(key);
  const context = await owner.context({ machine, project });
  if (context.hold || !context.on || scopeChanged(job, context)) return;
  if (!await leads.isOn(owner.hub)) { await projectLeads(owner, key, job, false); return; }
  if (job.wake.problem === 'project-leads-off') {
    await projectLeads(owner, key, job, true);
    job = await owner.store.get(key);
    if (!job || job.state !== 'comparing') return;
  }
  if (job.wake.problem === 'restarting') {
    const thread = await leads.ensure(owner.hub, { machine, path: project });
    await restartLead(owner, key, job, thread);
    return;
  }
  if (job.wake.problem?.kind === 'restart-failed') return;
  if (job.wake.sent_at && owner.hub.now() - Math.max(Date.parse(job.wake.sent_at), Date.parse(job.wake.saved_at) || 0) >= 900000) {
    await stopped(owner, key, job);
    return;
  }
  if (job.wake.attempts >= 2 || job.wake.attempts === 1 && (job.wake.saved_at || owner.hub.now() - Date.parse(job.wake.sent_at) < 300000)) return;
  const leadThread = await leads.ensure(owner.hub, { machine, path: project });
  await owner.hub.withThread(leadThread.id, async () => {
    const current = await owner.hub.thread(leadThread.id);
    if (restart.isPending(current)) return;
    await leads.guard(owner.hub, current);
    const latest = await owner.store.get(key);
    if (!latest || latest.id !== job.id || latest.state !== 'comparing' || latest.wake.cycle !== job.wake.cycle || latest.wake.attempts !== job.wake.attempts || latest.wake.problem === 'restarting' || latest.wake.problem?.kind === 'restart-failed' || latest.wake.attempts && latest.wake.saved_at) return;
    const attempt = latest.wake.attempts + 1;
    const receiptKey = `${job.id}:${job.wake.cycle}:${attempt}`;
    const lead = [...current.sessions].reverse().find(item => item.role === 'lead' && item.live);
    if (attempt === 2 && !current._linear_setup_wakes?.[receiptKey] && (!lead || !lead.ready || !lead.turn_ended)) return;
    await send(owner, key, latest, current, attempt);
  });
}

function schedule(owner, key) {
  owner.wakeRunning ||= new Map();
  if (owner.wakeRunning.has(key)) return owner.wakeRunning.get(key);
  const work = Promise.resolve().then(() => owner.closed ? undefined : run(owner, key))
    .finally(() => owner.wakeRunning.delete(key));
  owner.wakeRunning.set(key, work);
  return work;
}

async function initialize(owner, key) {
  await owner.store.change(key, job => {
    if (!job || job.state !== 'comparing' || job.wake.cycle) return Store.NO_CHANGE;
    job.wake.cycle = crypto.randomUUID();
  });
}
function background(owner, key) {
  schedule(owner, key).catch(error => { console.error('linear setup wake:', error.name); });
}
async function started(owner, key) {
  await initialize(owner, key);
  background(owner, key);
}
async function tick(owner) {
  await Promise.all((await owner.store.all()).map(([key]) => schedule(owner, key)));
}
async function ask(owner, input) {
  const { key } = await owner.hub.linearBoard.project(input);
  const existing = await owner.store.get(key);
  requireJob(existing, input.id);
  if (existing.state !== 'comparing') throw appError(409, 'This setup is not comparing.');
  const thread = await leads.ensure(owner.hub, { machine: input.machine, path: input.project });
  const latest = [...thread.sessions].reverse().find(session => session.role === 'lead');
  const attempt = { id: crypto.randomUUID(), expected: latest?.live ? latest.name : null, previous: latest?.name || null };
  await owner.store.change(key, draft => {
    requireJob(draft, input.id);
    if (draft.state !== 'comparing') throw appError(409, 'This setup is not comparing.');
    draft.wake.restart = attempt;
    draft.wake.problem = 'restarting';
  });
  await notice.changed(owner, key);
  background(owner, key);
  return { ok: true };
}
module.exports = { started, tick, ask };
