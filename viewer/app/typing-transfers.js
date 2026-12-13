'use strict';

function binding(thread, target, entry, original) {
  return {
    thread: thread.id,
    machine: entry._lead_input?.machine ?? original?.machine ?? thread.machine,
    session: entry._lead_input?.session ?? entry._managed_retry?.session ?? original?.session ?? target.name,
    session_instance: entry._lead_input?.session_instance ?? original?.session_instance ?? target.session_instance ?? null,
    pane_generation: entry._lead_input?.pane_generation ?? original?.pane_generation ?? target.pane_generation ?? null,
    owner_session: target.name,
    entry_id: entry.id,
    submit_id: entry.submit_id,
    protocol: entry._lead_input?.protocol ?? (target._lead_input_enrollment?.state === 'committed' ? 'enrolled' : 'legacy'),
  };
}
const keyOf = attempt => JSON.stringify([
  attempt.thread, attempt.machine, attempt.session, attempt.session_instance, attempt.pane_generation,
  attempt.owner_session, attempt.entry_id, attempt.submit_id,
]);

function atRisk(entry) {
  const input = entry._lead_input;
  return Boolean(entry.id && entry.submit_id && !entry._message_start_submit && entry.source !== 'consultation'
    && !(entry.private_secret_notice && !input)
    && !['no_effect', 'unsent', 'accepted'].includes(input?.state)
    && input?.typing_refusal !== true);
}

function attemptsFor(thread, name, body) {
  const target = thread.sessions.find(item => item.name === name);
  const queue = target.queue?.length ? target.queue : thread.queues?.[name] || [];
  return queue.filter(atRisk).map(entry => admittedAttempt(thread, target, entry) || binding(thread, target, entry)).filter(attempt =>
    attempt.machine === thread.machine && attempt.session === name
    && attempt.session_instance === body.session_instance && attempt.pane_generation === body.pane_generation);
}

function sameAdmission(thread, target, entry, attempt) {
  return atRisk(entry) && keyOf(attempt) === keyOf(binding(thread, target, entry, attempt));
}

function admittedAttempt(thread, target, entry) {
  if (!thread._typing_admissions?.length || !atRisk(entry)) return null;
  // Older legacy reservations lack a pane binding in the entry itself. Their
  // original entry and submit ID identify the binding captured at admission.
  return thread._typing_admissions.find(attempt => attempt.entry_id === entry.id && attempt.submit_id === entry.submit_id
    && sameAdmission(thread, target, entry, attempt)) || null;
}

// Archive and manual dispatch share an admission lane. Use the atomic state
// queue here, independently of the broad thread lock and any machine I/O.
async function markAdmission(hub, thread, attempts) {
  const known = new Set((thread._typing_admissions || []).map(keyOf));
  const added = attempts.filter(attempt => !known.has(keyOf(attempt)));
  if (!added.length) return false;
  await hub.updateThread(thread.id, current => { (current._typing_admissions ||= []).push(...added); });
  return true;
}

async function queryAttempt(hub, attempt) {
  try {
    const thread = { machine: attempt.machine }, target = { name: attempt.session };
    return attempt.protocol === 'enrolled'
      ? await require('./lead-input.js').queryReceipt(hub, thread, target, attempt.submit_id)
      : await require('./lead-recovery.js').querySubmission(hub, thread, target, attempt.submit_id);
  } catch {
    return null;
  }
}

function exactReceipt(attempt, receipt) {
  return receipt?.id === attempt.submit_id
    && (receipt.session_instance == null || receipt.session_instance === attempt.session_instance)
    && (receipt.pane_generation == null || receipt.pane_generation === attempt.pane_generation);
}

function needsHold(attempt, receipt) {
  return !exactReceipt(attempt, receipt) || receipt.terminal_transferred === true
    || receipt.disposition === 'absent' || receipt.state === 'unknown'
    || (attempt.protocol === 'legacy' && receipt.state === 'running');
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
  const queue = target.queue?.length ? target.queue : thread.queues?.[target.name] || [];
  const index = queue.findIndex(item => item.id === entry.id && item.submit_id === entry.submit_id);
  if (index < 0 || !entry.submit_id) return false;
  const attempt = admittedAttempt(thread, target, entry) || binding(thread, target, entry);
  const [saved] = queue.splice(index, 1);
  target.queue = queue;
  (thread.queues ||= {})[target.name] = queue;
  thread._typing_transferred ||= [];
  if (!thread._typing_transferred.some(item => item.entry.id === saved.id && item.entry.submit_id === saved.submit_id)) {
    const { machine, session, owner_session, session_instance, pane_generation } = attempt;
    thread._typing_transferred.push({ machine, session, owner_session, session_instance, pane_generation, entry: saved });
  }
  return true;
}
// Stale whole-thread writes must not erase custody or revive its old queue entry.
function protect(previous, thread) {
  const admissions = previous?._typing_admissions || [];
  if (admissions.length) {
    thread._typing_admissions = [...new Map(
      [...admissions, ...(thread._typing_admissions || [])].map(attempt => [keyOf(attempt), attempt]),
    ).values()];
  }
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
  const selected = entry => id ? entry.id === id : entry.at === at;
  return (thread._typing_transferred || []).some(item => selected(item.entry))
    || Boolean(thread._typing_admissions?.length && thread.sessions?.some(target =>
      (target.queue || []).some(entry => selected(entry) && admittedAttempt(thread, target, entry))));
}

const scans = new WeakMap();
function reconcile(hub, threadId, name, attempts) {
  if (!attempts.length) return Promise.resolve();
  let map = scans.get(hub);
  if (!map) scans.set(hub, map = new Map());
  const key = JSON.stringify([threadId, name]);
  let run = map.get(key);
  if (run) {
    for (const attempt of attempts) run.attempts.set(keyOf(attempt), attempt);
    return run.promise;
  }
  run = { attempts: new Map(attempts.map(attempt => [keyOf(attempt), attempt])) };
  map.set(key, run);
  run.promise = (async () => {
    while (run.attempts.size) {
      const batch = [...run.attempts.values()];
      run.attempts.clear();
      for (const attempt of batch) await reconcileAttempt(hub, attempt);
    }
  })().finally(() => map.delete(key));
  return run.promise;
}

async function reconcileAttempt(hub, attempt) {
  if (hub.closed || !needsHold(attempt, await queryAttempt(hub, attempt))) return;
  await hub.withThread(attempt.thread, async () => {
    const fresh = await hub.thread(attempt.thread);
    const target = fresh.sessions?.find(item => item.name === attempt.owner_session);
    if (hub.closed || !target) return;
    const queue = target.queue?.length ? target.queue : fresh.queues?.[target.name] || [];
    const entry = queue.find(item => item.id === attempt.entry_id && item.submit_id === attempt.submit_id);
    if (!entry || !sameAdmission(fresh, target, entry, attempt)) return;
    if (hold(fresh, target, entry)) {
      await hub.save(fresh);
      require('./sessions.js').releaseTransferred(hub, attempt.thread, target.name, entry);
    }
  });
}

module.exports = { hold, rows, matches, reconcile, begin, active, protect, attemptsFor, markAdmission, admittedAttempt, queryAttempt, exactReceipt, needsHold };
