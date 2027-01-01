'use strict';
const crypto = require('node:crypto');
const { Store } = require('./store');
const { appError } = require('../state');
const { requireJob } = require('./edits');
const leads = require('../project-lead');
const restart = require('../live-restart');
const { mayHaveBeenSent } = require('../sessions');
const quiet = require('../quiet');
const { scopeChanged } = require('./upkeep');
const notice = require('./notice');

const MESSAGE = '[wc:from app] Linear setup has started for this project. Read "Linear setup" in <root>/protocol/app/project-lead.md and follow it. Only save proposals: do not change the board, its categories or anything in Linear. Do not reply in chat.';
const TERMINAL_STATUSES = new Set(['failed', 'ended', 'stopped']);

function isTerminal(session) {
  return Boolean(session && !session.live && TERMINAL_STATUSES.has(session.status));
}

function isLeadReady(lead) {
  return Boolean(lead?.live && lead.ready && lead.status !== 'waiting' && lead.status !== 'starting');
}

function hasPendingRestart(wake) {
  return Boolean(wake?.restart);
}

function resetCycle(wake, cycle = crypto.randomUUID()) {
  Object.assign(wake, {
    cycle,
    sent_at: null,
    ready_at: null,
    saved_at: null,
    attempts: 0,
    problem: null,
  });
  delete wake.restart;
  delete wake.off_problem;
}

function clockStart(wake) {
  const ready = wake.ready_at ? Date.parse(wake.ready_at) : 0;
  if (!ready) return 0;
  return Math.max(ready, Date.parse(wake.saved_at) || 0);
}

function startErrorReason(error) {
  if (error?.status) return error.message || 'Lead could not be started.';
  console.error('linear setup wake:', error?.name || 'Error');
  return 'Lead could not be started.';
}

function keepCycleReceipts(receipts, job, receiptKey, value) {
  const prefix = `${job.id}:${job.wake.cycle}:`;
  const next = {};
  for (const [k, v] of Object.entries(receipts || {})) {
    if (k.startsWith(prefix)) next[k] = v;
  }
  next[receiptKey] = value;
  return next;
}

// Caller holds the thread lock. Leave entries that may already have been sent alone.
async function removeUndelivered(hub, thread) {
  let changed = false;
  for (const session of thread.sessions || []) {
    if (session.role !== 'lead') continue;
    const raw = (Array.isArray(session.queue) && session.queue.length)
      ? session.queue
      : (Array.isArray(thread.queues?.[session.name]) ? thread.queues[session.name] : []);
    if (!raw.length) continue;
    const kept = [];
    let headRemoved = null;
    for (let i = 0; i < raw.length; i++) {
      const entry = raw[i];
      if (entry?.linear_setup && !mayHaveBeenSent(entry)) {
        if (i === 0) headRemoved = entry;
        changed = true;
        continue;
      }
      kept.push(entry);
    }
    if (kept.length !== raw.length) {
      if (headRemoved) quiet.headLeft(thread, session, headRemoved, hub);
      session.queue = kept;
      thread.queues ||= {};
      if (kept.length || session.live) thread.queues[session.name] = kept;
      else delete thread.queues[session.name];
    }
  }
  if (changed) await hub.save(thread);
  return changed;
}

async function record(owner, key, job, receipt) {
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || draft.wake.cycle !== job.wake.cycle || draft.state !== 'comparing') return Store.NO_CHANGE;
    if (draft.wake.attempts >= receipt.attempt) return Store.NO_CHANGE;
    draft.wake.sent_at ||= receipt.at;
    if (receipt.ready_at && !draft.wake.ready_at) draft.wake.ready_at = receipt.ready_at;
    draft.wake.attempts = receipt.attempt;
  });
}

async function recordReady(owner, key, job, at) {
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || draft.wake.cycle !== job.wake.cycle || draft.state !== 'comparing' || draft.wake.ready_at) return Store.NO_CHANGE;
    draft.wake.ready_at = at;
  });
}

async function send(owner, key, job, thread, attempt) {
  const hub = owner.hub;
  const receiptKey = `${job.id}:${job.wake.cycle}:${attempt}`;
  const receipt = thread._linear_setup_wakes?.[receiptKey];
  if (receipt) {
    const lead = [...thread.sessions].reverse().find(item => item.role === 'lead' && item.live);
    await record(owner, key, job, { ...receipt, ready_at: isLeadReady(lead) ? receipt.at : null });
    return null;
  }
  if (attempt === 1) await removeUndelivered(hub, thread);
  const at = new Date(hub.now()).toISOString();
  let lead = [...thread.sessions].reverse().find(item => item.role === 'lead' && item.live);
  if (!lead) {
    let enqueued = false;
    const options = {
      linearSetup: true,
      deliver: false,
      onEnqueued: (_entry, targetThread = thread) => {
        enqueued = true;
        targetThread._linear_setup_wakes = keepCycleReceipts(targetThread._linear_setup_wakes, job, receiptKey, { at, attempt });
      },
    };
    let started;
    try {
      started = await leads.startLead(hub, thread, MESSAGE, options);
    } catch (error) {
      return startErrorReason(error);
    }
    if (!started) return null;
    lead = started.lead;
    if (isTerminal(lead)) return lead.error || 'Lead could not be started.';
    if (enqueued) await record(owner, key, job, { at, attempt, ready_at: isLeadReady(lead) ? at : null });
    return null;
  }
  await hub.enqueue(thread, lead.name, MESSAGE, 'app', false, {
    linearSetup: true,
    deliver: lead.status !== 'waiting',
    onEnqueued: () => {
      thread._linear_setup_wakes = keepCycleReceipts(thread._linear_setup_wakes, job, receiptKey, { at, attempt });
    },
  });
  await record(owner, key, job, { at, attempt, ready_at: isLeadReady(lead) ? at : null });
  return null;
}

async function projectLeads(owner, key, job, on) {
  let changed = false;
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || draft.state !== 'comparing' || draft.wake.cycle !== job.wake.cycle) return Store.NO_CHANGE;
    if (!on && draft.wake.problem !== 'project-leads-off') {
      draft.wake.off_problem = draft.wake.problem;
      draft.wake.problem = 'project-leads-off'; changed = true;
    } else if (on && draft.wake.problem === 'project-leads-off') {
      if (draft.wake.restart && draft.wake.off_problem?.kind !== 'restart-failed') {
        draft.wake.problem = 'restarting';
        delete draft.wake.off_problem;
      } else {
        resetCycle(draft.wake);
      }
      changed = true;
    } else return Store.NO_CHANGE;
  });
  if (changed) await notice.changed(owner, key);
}

async function stopped(owner, key, job) {
  let changed = false;
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || draft.state !== 'comparing' || draft.wake.cycle !== job.wake.cycle || draft.wake.problem === 'stopped' || hasPendingRestart(draft.wake)) return Store.NO_CHANGE;
    const since = clockStart(draft.wake);
    if (!since || owner.hub.now() - since < 900000) return Store.NO_CHANGE;
    draft.wake.problem = 'stopped'; changed = true;
  });
  if (changed) await notice.changed(owner, key);
}

async function failed(owner, key, job, reason) {
  let changed = false;
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || draft.state !== 'comparing') return Store.NO_CHANGE;
    if (job.wake.restart) {
      if (draft.wake.restart?.id !== job.wake.restart.id) return Store.NO_CHANGE;
      delete draft.wake.restart;
    } else if (draft.wake.cycle !== job.wake.cycle || draft.wake.restart) {
      return Store.NO_CHANGE;
    }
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
    await owner.hub.withThread(thread.id, async () => {
      const current = await owner.hub.thread(thread.id);
      if (restart.isPending(current) || restart.findAttempt(current, attempt.id)) return;
      await removeUndelivered(owner.hub, current);
    });
    let result;
    try { result = await restart.startOrReplay(owner.hub, thread.id, { expected_lead: attempt.expected, attempt_id: attempt.id }); }
    catch (error) { await failed(owner, key, job, startErrorReason(error)); return; }
    if (result.state === 'failed') { await failed(owner, key, job, result.error || 'Restart failed.'); return; }
    if (result.state !== 'succeeded') return;
    thread = await owner.hub.thread(thread.id);
    const replacement = thread.sessions.find(session => session.name === result.replacement);
    if (!replacement) { await failed(owner, key, job, 'Lead could not be started.'); return; }
    if (isTerminal(replacement)) { await failed(owner, key, job, replacement.error || 'Lead could not be started.'); return; }
    if (!replacement.live || !replacement.ready) return;
  } else {
    let replacement = replacementAfter(thread, attempt.previous);
    if (!replacement) {
      try {
        await owner.hub.withThread(thread.id, async () => {
          const current = await owner.hub.thread(thread.id);
          if (restart.isPending(current)) return;
          await leads.guard(owner.hub, current);
          if (!replacementAfter(current, attempt.previous)) {
            await removeUndelivered(owner.hub, current);
            await leads.startLead(owner.hub, current);
          }
        });
      } catch (error) { await failed(owner, key, job, startErrorReason(error)); return; }
      thread = await owner.hub.thread(thread.id);
      replacement = replacementAfter(thread, attempt.previous);
    }
    if (!replacement) return;
    if (isTerminal(replacement)) { await failed(owner, key, job, replacement.error || 'Lead could not be started.'); return; }
    if (!replacement.live || !replacement.ready) return;
  }
  let changed = false;
  await owner.store.change(key, draft => {
    if (!draft || draft.id !== job.id || draft.state !== 'comparing' || draft.wake.restart?.id !== attempt.id) return Store.NO_CHANGE;
    resetCycle(draft.wake, attempt.id);
    changed = true;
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
  if (job.wake.problem?.kind === 'restart-failed') return;
  if (hasPendingRestart(job.wake)) {
    const thread = await leads.ensure(owner.hub, { machine, path: project });
    await restartLead(owner, key, job, thread);
    return;
  }
  if (job.wake.attempts >= 1 && !job.wake.ready_at) {
    const leadThread = await leads.ensure(owner.hub, { machine, path: project });
    const current = await owner.hub.thread(leadThread.id);
    const liveLead = [...current.sessions].reverse().find(item => item.role === 'lead' && item.live);
    if (isLeadReady(liveLead)) {
      await recordReady(owner, key, job, new Date(owner.hub.now()).toISOString());
      job = await owner.store.get(key);
      if (!job || job.state !== 'comparing') return;
    } else if (!liveLead) {
      const latestLead = [...current.sessions].reverse().find(item => item.role === 'lead');
      if (isTerminal(latestLead)) {
        await failed(owner, key, job, latestLead.error || 'Lead could not be started.');
        return;
      }
    }
  }
  const since = clockStart(job.wake);
  if (since && owner.hub.now() - since >= 900000) {
    await stopped(owner, key, job);
    return;
  }
  if (job.wake.attempts >= 2 || job.wake.attempts === 1 && (!since || owner.hub.now() - since < 300000)) return;
  const leadThread = await leads.ensure(owner.hub, { machine, path: project });
  let startFailure = null;
  await owner.hub.withThread(leadThread.id, async () => {
    const current = await owner.hub.thread(leadThread.id);
    if (restart.isPending(current)) return;
    await leads.guard(owner.hub, current);
    const latest = await owner.store.get(key);
    if (!latest || latest.id !== job.id || latest.state !== 'comparing' || latest.wake.cycle !== job.wake.cycle || latest.wake.attempts !== job.wake.attempts || hasPendingRestart(latest.wake) || latest.wake.problem?.kind === 'restart-failed') return;
    if (latest.wake.attempts === 1) {
      const latestSince = clockStart(latest.wake);
      if (!latestSince || owner.hub.now() - latestSince < 300000) return;
    }
    const attempt = latest.wake.attempts + 1;
    const receiptKey = `${job.id}:${job.wake.cycle}:${attempt}`;
    const lead = [...current.sessions].reverse().find(item => item.role === 'lead' && item.live);
    if (attempt === 2 && !current._linear_setup_wakes?.[receiptKey] && (!lead || !lead.ready || !lead.turn_ended)) return;
    startFailure = await send(owner, key, latest, current, attempt);
  });
  if (startFailure) await failed(owner, key, job, startFailure);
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
  if (hasPendingRestart(existing.wake)) throw appError(409, 'Your project lead is already restarting.');
  const thread = await leads.ensure(owner.hub, { machine: input.machine, path: input.project });
  const latest = [...thread.sessions].reverse().find(session => session.role === 'lead');
  const attempt = { id: crypto.randomUUID(), expected: latest?.live ? latest.name : null, previous: latest?.name || null };
  await owner.store.change(key, draft => {
    requireJob(draft, input.id);
    if (draft.state !== 'comparing') throw appError(409, 'This setup is not comparing.');
    if (hasPendingRestart(draft.wake)) throw appError(409, 'Your project lead is already restarting.');
    draft.wake.restart = attempt;
    draft.wake.problem = 'restarting';
  });
  await notice.changed(owner, key);
  background(owner, key);
  return { ok: true };
}
module.exports = { started, tick, ask, resetCycle };
