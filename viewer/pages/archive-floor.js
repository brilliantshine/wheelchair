'use strict';
// The browser's record of an Archive the hub accepted, shared by the thread page and the thread list.
// Until a different incarnation is seen (the thread was reopened), this keeps a stale list or chat result
// (started before the receipt, or cached) from bringing the row or the controls back. A fresh read that
// agrees does not end it: a poll the hub answered before the confirmation can still arrive later.
// Two copies are kept. This document's memory holds the exact accepted receipt for as long as the page lives,
// with no time limit and no dependence on storage. `sessionStorage` carries it to another page of the same
// tab (the phone's list), where it expires after a while. Pure helpers: the pages decide when to call them.
(function (root) {
  const KEY = 'wheelchair.archiveFloor';
  const TTL = 5 * 60 * 1000;
  const memory = new Map();

  function readAll(storage) {
    try {
      const value = JSON.parse(storage.getItem(KEY) || '{}');
      return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch (e) { return {}; }
  }
  function writeAll(storage, all) {
    try {
      if (Object.keys(all).length) storage.setItem(KEY, JSON.stringify(all)); else storage.removeItem(KEY);
    } catch (e) { /* no storage: this document's memory still holds the floor */ }
  }
  const store = () => { try { return root.sessionStorage || null; } catch (e) { return null; } };

  // A floor is { incarnation (the one the page sent), receipt_incarnation, archived_at, status, at }.
  function set(id, floor, storage = store()) {
    if (!id) return;
    const value = { ...floor, at: Date.now() };
    memory.set(id, value);
    if (!storage) return;
    const all = readAll(storage); all[id] = value; writeAll(storage, all);
  }
  function get(id, storage = store(), now = Date.now()) {
    if (!id) return null;
    if (memory.has(id)) return memory.get(id);
    if (!storage) return null;
    const all = readAll(storage); const floor = all[id];
    if (!floor) return null;
    if (!(now - floor.at < TTL)) { delete all[id]; writeAll(storage, all); return null; }
    return floor;
  }
  function clear(id, storage = store()) {
    if (!id) return;
    memory.delete(id);
    if (!storage) return;
    const all = readAll(storage);
    if (id in all) { delete all[id]; writeAll(storage, all); }
  }
  const sameIncarnation = (floor, value) => value === undefined || value === null ||
    value === floor.incarnation || value === floor.receipt_incarnation;
  const revisionOf = (status) => (status && Number.isInteger(Number(status.revision)) ? Number(status.revision) : 0);
  // A fresh accepted status that is newer raises the floor, so an older one that arrives later cannot lower it.
  function advance(id, floor, status, storage) {
    set(id, { ...floor, status }, storage);
  }
  // A thread (a chat thread or a list row) with the floor laid over it. A different incarnation (the thread
  // was reopened) retires the floor and the thread is returned as it came. A row that already reads archived
  // keeps the floor: it only gets the newer of its own status and the floored one.
  function apply(thread, storage = store(), now = Date.now(), fresh = true) {
    if (!thread || !thread.id) return thread;
    const floor = get(thread.id, storage, now);
    if (!floor) return thread;
    const matches = sameIncarnation(floor, thread.archive_incarnation);
    if (!matches && fresh) { clear(thread.id, storage); return thread; }
    if (matches && thread.archived) {
      const have = thread.archive_status, floored = floor.status;
      if (floored && (!have || revisionOf(have) < revisionOf(floored))) return { ...thread, archive_status: floored };
      if (have && (!floored || revisionOf(have) > revisionOf(floored))) advance(thread.id, floor, have, storage);
      return thread;
    }
    return { ...thread, archived: true, archived_at: floor.archived_at || thread.archived_at,
      archive_incarnation: floor.receipt_incarnation ?? floor.incarnation, archive_status: floor.status || thread.archive_status || null };
  }
  const applyList = (list, storage, now, fresh = true) => (Array.isArray(list) ? list.map((t) => apply(t, storage, now, fresh)) : list);

  const api = { set, get, clear, apply, applyList, KEY, TTL };
  root.WCArchiveFloor = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
}(typeof window !== 'undefined' ? window : globalThis));
