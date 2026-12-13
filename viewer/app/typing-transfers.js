'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const marked = new WeakMap();
function markerPath(hub, id, name) {
  const key = crypto.createHash('sha256').update(JSON.stringify([id, name])).digest('hex');
  return path.join(hub.stateDir, 'typing-admissions', key);
}
// This independent local fence survives a hub restart without waiting for the
// thread lock. Archive admission and this write share the short admission lane.
async function markAdmission(hub, id, name) {
  let map = marked.get(hub);
  if (!map) marked.set(hub, map = new Map());
  const file = markerPath(hub, id, name);
  if (map.has(file)) return map.get(file);
  const write = (async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const handle = await fs.open(file, 'a');
    try { await handle.sync(); } finally { await handle.close(); }
    const directory = await fs.open(path.dirname(file), 'r');
    try { await directory.sync(); } finally { await directory.close(); }
  })();
  map.set(file, write);
  try { await write; } catch (error) { map.delete(file); throw error; }
}
async function hasAdmission(hub, id, name) {
  try { await fs.access(markerPath(hub, id, name)); return true; }
  catch (error) { return error.code !== 'ENOENT'; }
}

const pending = new WeakMap();
function begin(hub, id, name) {
  let map = pending.get(hub);
  if (!map) pending.set(hub, map = new Map());
  const key = JSON.stringify([id, name]);
  map.set(key, (map.get(key) || 0) + 1);
  return () => { const n = map.get(key) || 0; if (n <= 1) map.delete(key); else map.set(key, n - 1); };
}
function active(hub, id, name) { return Boolean(pending.get(hub)?.get(JSON.stringify([id, name]))); }

// An exact machine record, rather than terminal text or a generic running state, is
// the only evidence that manual input took custody of a pending attempt.
function hold(thread, target, entry) {
  const queue = target.queue || [];
  const index = queue.findIndex(item => item.id === entry.id && item.submit_id === entry.submit_id);
  if (index < 0 || !entry.submit_id) return false;
  const [saved] = queue.splice(index, 1);
  thread.queues ||= {};
  thread.queues[target.name] = queue;
  thread._typing_transferred ||= [];
  if (!thread._typing_transferred.some(item => item.entry.id === saved.id && item.entry.submit_id === saved.submit_id)) {
    thread._typing_transferred.push({ machine: saved._lead_input?.machine ?? thread.machine, session: saved._lead_input?.session ?? saved._managed_retry?.session ?? target.name, owner_session: target.name, session_instance: saved._lead_input?.session_instance ?? target.session_instance ?? null,
      pane_generation: saved._lead_input?.pane_generation ?? target.pane_generation ?? null, entry: saved });
  }
  return true;
}
// Stale whole-thread writes must not erase custody or revive its old queue entry.
function protect(previous, thread) {
  const old = previous?._typing_transferred || [];
  if (!old.length) return;
  const merged = new Map([...(thread._typing_transferred || []), ...old].map(item => [JSON.stringify([item.session, item.entry.id, item.entry.submit_id]), item]));
  thread._typing_transferred = [...merged.values()];
  for (const held of thread._typing_transferred) {
    const same = entry => entry.id === held.entry.id && entry.submit_id === held.entry.submit_id;
    const owner = held.owner_session || held.session;
    const session = thread.sessions?.find(item => item.name === owner);
    if (session?.queue) session.queue = session.queue.filter(entry => !same(entry));
    if (thread.queues?.[owner]) thread.queues[owner] = thread.queues[owner].filter(entry => !same(entry));
  }
}
function rows(thread, name) {
  return (thread._typing_transferred || []).filter(item => (item.owner_session || item.session) === name && item.entry.source === 'user' && !item.entry.private && !item.entry.private_secret_notice).map(item => ({
    id: item.entry.id, at: item.entry.at, text: item.entry.text, source: item.entry.source, terminal_transferred: true,
  }));
}
function matches(thread, id, at) {
  return (thread._typing_transferred || []).some(item => id ? item.entry.id === id : item.entry.at === at);
}
const scans = new WeakMap();
function reconcile(hub, threadId, name) {
  let map = scans.get(hub);
  if (!map) scans.set(hub, map = new Map());
  const key = JSON.stringify([threadId, name]);
  const existing = map.get(key);
  if (existing) { existing.again = true; return existing.promise; }
  const run = { again: false, promise: null };
  map.set(key, run);
  run.promise = (async () => {
    do { run.again = false; await reconcileOnce(hub, threadId, name); } while (run.again);
  })().finally(() => map.delete(key));
  return run.promise;
}
async function reconcileOnce(hub, threadId, name) {
  const before = await hub.threadSnapshot(threadId);
  const target = before.sessions?.find(item => item.name === name);
  if (!target) return;
  const attempts = (target.queue || []).filter(entry => entry.submit_id && !entry._lead_input?.typing_refusal).map(entry => ({
    id: entry.id, submit: entry.submit_id, protocol: entry._lead_input?.protocol,
    machine: entry._lead_input?.machine ?? before.machine, session: entry._lead_input?.session ?? entry._managed_retry?.session ?? name,
    instance: entry._lead_input?.session_instance ?? target.session_instance ?? null,
    pane: entry._lead_input?.pane_generation ?? target.pane_generation ?? null,
  }));
  for (const attempt of attempts) {
    let record;
    try {
      const originalThread = { ...before, machine: attempt.machine };
      const originalTarget = { ...target, name: attempt.session };
      record = attempt.protocol === 'enrolled'
        ? await require('./lead-input.js').queryReceipt(hub, originalThread, originalTarget, attempt.submit)
        : await require('./lead-recovery.js').querySubmission(hub, originalThread, originalTarget, attempt.submit);
    } catch { record = null; }
    // An unavailable or mismatched record cannot prove the old attempt stayed untouched.
    // Keep its original identity and text as uncertain until a later recovery workflow.
    if (record && record.id === attempt.submit && record.state !== 'unknown' && record.disposition !== 'absent' && record.terminal_transferred !== true) continue;
    await hub.withThread(threadId, async () => {
      const fresh = await hub.thread(threadId);
      const current = fresh.sessions?.find(item => item.name === name);
      const entry = current?.queue?.find(item => item.id === attempt.id && item.submit_id === attempt.submit);
      if (!entry || (entry._lead_input?.machine ?? fresh.machine) !== attempt.machine
          || (entry._lead_input?.session ?? entry._managed_retry?.session ?? name) !== attempt.session
          || (entry._lead_input?.session_instance ?? current.session_instance ?? null) !== attempt.instance
          || (entry._lead_input?.pane_generation ?? current.pane_generation ?? null) !== attempt.pane) return;
      if (hold(fresh, current, entry)) {
        await hub.save(fresh);
        require('./sessions.js').releaseTransferred(hub, threadId, name, entry);
      }
    });
  }
  require('./sessions.js').wakeOrdinary(hub, threadId, name).catch(() => {});
}
module.exports = { hold, rows, matches, reconcile, begin, active, protect, markAdmission, hasAdmission };
