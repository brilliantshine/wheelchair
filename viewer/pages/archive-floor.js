'use strict';
// The browser's record of an Archive the hub accepted, shared by the thread page and the thread list
// (same tab, via sessionStorage). Until a fresh hub read shows the thread archived, this keeps
// a stale list or chat result (started before the receipt, or cached) from bringing the row or the controls
// back. Pure helpers: the pages decide when to call them.
(function (root) {
  const KEY = 'wheelchair.archiveFloor';
  const TTL = 5 * 60 * 1000;

  function readAll(storage) {
    try {
      const value = JSON.parse(storage.getItem(KEY) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch (e) { return {}; }
  }
  function writeAll(storage, all) {
    try {
      if (Object.keys(all).length) storage.setItem(KEY, JSON.stringify(all)); else storage.removeItem(KEY);
    } catch (e) { /* no cache: the next fresh read decides */ }
  }
  const store = () => { try { return root.sessionStorage; } catch (e) { return null; } };

  // A floor is { incarnation (the one the page sent), receipt_incarnation, archived_at, status, at }.
  function set(id, floor, storage = store()) {
    if (!storage || !id) return;
    const all = readAll(storage); all[id] = { ...floor, at: Date.now() }; writeAll(storage, all);
  }
  function get(id, storage = store(), now = Date.now()) {
    if (!storage || !id) return null;
    const all = readAll(storage); const floor = all[id];
    if (!floor) return null;
    if (!(now - floor.at < TTL)) { delete all[id]; writeAll(storage, all); return null; }
    return floor;
  }
  function clear(id, storage = store()) {
    if (!storage || !id) return;
    const all = readAll(storage);
    if (id in all) { delete all[id]; writeAll(storage, all); }
  }
  const sameIncarnation = (floor, value) => value === undefined || value === null ||
    value === floor.incarnation || value === floor.receipt_incarnation;
  // A thread (a chat thread or a list row) with the floor laid over it. A different incarnation (the thread
  // was reopened) retires the floor and the thread is returned as it came. Only the list passes `agree`:
  // there, a row that already reads archived retires the floor. The chat leaves it, since the list is a
  // separate hub read that can still lag behind a chat read that agrees.
  function apply(thread, storage = store(), now = Date.now(), agree = false) {
    if (!thread || !thread.id) return thread;
    const floor = get(thread.id, storage, now);
    if (!floor) return thread;
    if (!sameIncarnation(floor, thread.archive_incarnation)) { clear(thread.id, storage); return thread; }
    if (thread.archived) {
      const have = thread.archive_status, floored = floor.status;
      if (floored && (!have || (Number(have.revision) || 0) < (Number(floored.revision) || 0))) return { ...thread, archive_status: floored };
      if (agree) clear(thread.id, storage);
      return thread;
    }
    return { ...thread, archived: true, archived_at: floor.archived_at || thread.archived_at,
      archive_incarnation: floor.receipt_incarnation ?? floor.incarnation, archive_status: floor.status || thread.archive_status || null };
  }
  // A list freshly read from the hub agrees with the floor and retires it; a cached list never does.
  const applyList = (list, storage, now, agree = true) => (Array.isArray(list) ? list.map((t) => apply(t, storage, now, agree)) : list);

  const api = { set, get, clear, apply, applyList, KEY, TTL };
  root.WCArchiveFloor = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
}(typeof window !== 'undefined' ? window : globalThis));
