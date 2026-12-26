'use strict';

// Reuse the roster poll. Activity is volatile and never changes delivery state.
// A snapshot describes one turn, and expires if contact with the runner is lost.
const snapshots = new WeakMap();
const evidenceSnapshots = new WeakMap();
const ttl = 45000;
const key = (thread, s) => JSON.stringify([thread.machine, thread.id, s.name, s.created_at, s.turn_started_at]);
const evidenceKey = (thread, s) => JSON.stringify([thread.machine, thread.id, s.name, s.session_instance, s.pane_generation]);

function remember(hub, thread, session, remote, now = Date.now()) {
  let evidenceCache = evidenceSnapshots.get(hub);
  if (!evidenceCache) evidenceSnapshots.set(hub, evidenceCache = new Map());
  const idForEvidence = evidenceKey(thread, session);
  evidenceCache.delete(idForEvidence);
  if (session.live && typeof session.session_instance === 'string' && session.session_instance
      && Number.isSafeInteger(session.pane_generation) && remote?.running === true
      && remote.name === session.name && remote.thread_id === thread.id
      && remote.session_instance === session.session_instance && remote.pane_generation === session.pane_generation) {
    const item = { seen: now };
    for (const field of ['activity_at', 'progress_at']) {
      if (Number.isSafeInteger(remote[field]) && remote[field] > 0) item[field] = remote[field];
    }
    if (session.transport === 'native' && remote.native_activity) item.native_activity = { kind: remote.native_activity.kind };
    while (evidenceCache.size >= 2048) evidenceCache.delete(evidenceCache.keys().next().value);
    evidenceCache.set(idForEvidence, item);
  }
  if (session.transport !== 'native') return;
  let cache = snapshots.get(hub);
  if (!cache) snapshots.set(hub, cache = new Map());
  const id = key(thread, session);
  cache.delete(id);
  const turn = Date.parse(session.turn_started_at);
  const a = remote?.native_activity || (Number.isFinite(turn) && { kind: 'turn', started: turn, updated: turn });
  if (!a || !session.live || session.turn_ended || !remote.running || remote.transport !== 'native'
      || !session.session_instance || remote.session_instance !== session.session_instance
      || remote.pane_generation !== session.pane_generation || remote.thread_id !== thread.id
      || remote.name !== session.name || !['turn', 'shell', 'command', 'tool', 'response'].includes(a.kind)
      || !Number.isSafeInteger(a.started) || !Number.isSafeInteger(a.updated)
      || a.started <= 0 || a.updated < a.started || a.updated > now + 30000
      || a.updated < turn - 1000) return;
  const item = { kind: a.kind, started: a.started, updated: Math.min(now, a.updated), seen: now };
  if (a.kind === 'shell') {
    item.output = Number.isSafeInteger(a.bytes) && a.bytes > 0;
    item.count = Number.isInteger(a.count) && a.count > 0 && a.count <= 4 ? a.count : 1;
    const p = a.progress;
    if (p && ['tests', 'suites', 'steps', 'items'].includes(p.unit) && Number.isSafeInteger(p.total)
        && Number.isSafeInteger(p.done) && p.total > 0 && p.done >= 0 && p.done <= p.total)
      item.progress = p.done + '/' + p.total + ' ' + p.unit;
  }
  while (cache.size >= 2048) cache.delete(cache.keys().next().value);
  cache.set(id, item);
}

function evidence(hub, thread, session, now = Date.now()) {
  const item = evidenceSnapshots.get(hub)?.get(evidenceKey(thread, session));
  if (!session.live || !item || now < item.seen || now - item.seen >= ttl) return null;
  return item;
}

function finishedAtOf(thread, s) {
  if (s?._finished_at) return s._finished_at;
  const cards = thread?.cards;
  if (!Array.isArray(cards)) return null;
  for (let i = cards.length - 1; i >= 0; i--) {
    const c = cards[i];
    if (c?.kind === 'result' && c.session === s.name) return c.created_at || c.at || null;
  }
  return null;
}

function workingAfterFinish(thread, s) {
  if (!s?.live || s.finished !== true || s.turn_ended !== false) return false;
  if (s.state === 'working' || s._working_after_finish === true) return true;
  const start = Date.parse(s.turn_started_at);
  const fin = Date.parse(finishedAtOf(thread, s));
  return Number.isFinite(start) && Number.isFinite(fin) && start > fin;
}

function get(hub, thread, s, now = Date.now()) {
  const a = snapshots.get(hub)?.get(key(thread, s));
  if (!a || !s.live || s.turn_ended || (s.finished && !workingAfterFinish(thread, s)) || now - a.seen >= ttl) return null;
  return a;
}

function current(hub, thread, s, now = Date.now()) {
  const a = get(hub, thread, s, now);
  if (!a) return null;
  const age = since => {
    const seconds = Math.max(0, Math.floor((now - since) / 1000));
    return seconds < 60 ? seconds + 's' : Math.floor(seconds / 60) + 'm ' + String(seconds % 60).padStart(2, '0') + 's';
  };
  const label = a.kind === 'turn' ? 'Turn open · ' + age(a.started) : a.kind === 'shell' ? [
    a.progress || (a.count > 1 ? a.count + ' commands running' : 'Running command'), age(a.started),
    a.output ? 'last output ' + age(a.updated) + ' ago' : 'no output yet',
  ].join(' · ') : a.kind === 'command' ? 'Running command · ' + age(a.started)
    : a.kind === 'tool' ? 'Waiting for tool · ' + age(a.started) : 'Last tool reply ' + age(a.updated) + ' ago';
  return { label, native: true, kind: ['command', 'shell'].includes(a.kind) ? 'shell' : 'thinking', since: new Date(a.started).toISOString() };
}

module.exports = { remember, current, get, evidence, workingAfterFinish };
