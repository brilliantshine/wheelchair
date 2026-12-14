(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.WCProjectLeadDraft = api;
})(typeof window === 'object' ? window : null, function () {
  'use strict';

  const merge = (...parts) => parts.filter(Boolean).join('\n\n');
  const equalIds = (entries, ids) => entries.length === ids.length && entries.every((e, i) => e.id === ids[i]);
  const clone = value => structuredClone(value);
  // Merge disjoint single-span edits; ambiguous overlaps remain explicit conflicts.
  function mergeEdits(base, current, edit) {
    function span(value) {
      let start = 0, end = base.length, valueEnd = value.length;
      while (start < end && start < valueEnd && base[start] === value[start]) start++;
      while (end > start && valueEnd > start && base[end - 1] === value[valueEnd - 1]) { end--; valueEnd--; }
      return { start, end, text: value.slice(start, valueEnd) };
    }
    const a = span(current), b = span(edit);
    if (a.start === b.start || (a.start < b.end && b.start < a.end)) return null;
    const edits = [a, b].sort((x, y) => y.start - x.start);
    return edits.reduce((text, e) => text.slice(0, e.start) + e.text + text.slice(e.end), base);
  }

  /** Open a shared draft for a conversation. Load credential-guard.js first.
   * All methods return promises; failures (including unavailable storage) reject.
   * Snapshots have revision, text, paused ({base,live} or null), conflicts (strings),
   * entries ({id, version, file?, ref?}), pending (IDs), and restored (ID -> {ack}).
   * File entries and references must have unique, caller-generated IDs. Never reuse an ID.
   * The subscriber receives a revision signal, not a snapshot: flush local edits before
   * calling read(), and never replace uncommitted editor state on notification.
   */
  function open(threadId, options = {}) {
    if (!threadId) throw new Error('threadId is required');
    const guard = options.guard || globalThis.wcCredentialGuard;
    if (!guard || typeof guard.stripCredentials !== 'function' || typeof guard.containsCredential !== 'function') throw new Error('credential guard is required');
    const storage = options.storage || globalThis.localStorage;
    const indexed = options.indexedDB || globalThis.indexedDB;
    const name = options.database || 'wc-project-lead-drafts';
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(name) : null;
    const listeners = new Set();
    let queue = Promise.resolve();
    const db = new Promise((resolve, reject) => {
      const request = indexed.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('drafts');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const safe = value => guard.stripCredentials(typeof value === 'string' ? value : '');
    function legacy() {
      let text = '', paused = null;
      try {
        text = safe(storage.getItem('wc-draft:thread:' + threadId) || '');
        const raw = storage.getItem('wc-draft-paused:thread:' + threadId);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed.base === 'string' && typeof parsed.live === 'string') {
            const candidate = { base: safe(parsed.base), live: safe(parsed.live) };
            if (text === merge(candidate.base, candidate.live)) paused = candidate;
          }
        }
      } catch (_) { /* storage may be unavailable or malformed */ }
      return { revision: 0, textVersion: 0, text: paused ? paused.live : text, paused, conflicts: [], entries: [], pending: [], restored: {} };
    }
    function transact(change) {
      const run = async () => {
        const conn = await db;
        return new Promise((resolve, reject) => {
          const tx = conn.transaction('drafts', 'readwrite');
          const store = tx.objectStore('drafts');
          const request = store.get(threadId);
          let result, snapshot, changed = false;
          request.onsuccess = () => {
            try {
              snapshot = request.result || legacy();
              const initialized = !request.result;
              const outcome = change(snapshot) || {};
              changed = initialized || !!outcome.changed;
              if (changed) { snapshot.revision++; store.put(snapshot, threadId); }
              result = outcome.result;
            } catch (err) { reject(err); tx.abort(); }
          };
          tx.oncomplete = () => {
            if (changed) {
              channel?.postMessage({ threadId, revision: snapshot.revision });
              for (const listener of listeners) { try { listener(snapshot.revision); } catch (_) { /* observers cannot break a committed write */ } }
            }
            resolve({ snapshot: clone(snapshot), result: clone(result) });
          };
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error || new Error('draft transaction aborted'));
        });
      };
      const next = queue.then(run);
      queue = next.catch(() => {});
      return next;
    }
    if (channel) channel.onmessage = event => {
      if (event.data?.threadId !== threadId) return;
      // Queue behind local writes, then signal; consumers must also flush their editor.
      queue.then(() => { for (const listener of listeners) { try { listener(event.data.revision); } catch (_) { /* independent observer */ } } });
    };
    return {
      /** Initialize or read the latest snapshot. */
      read: () => transact(() => ({})).then(x => x.snapshot),
      /** Observe revision signals; returns an unsubscribe function. */
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      /** Apply an edit based on the displayed text. Conflicts retain both alternatives and block Send. */
      edit(base, text) {
        const cleanBase = safe(base), clean = safe(text), credential = guard.containsCredential(text);
        return transact(s => {
          if (credential) {
            const stale = s.text !== cleanBase || s.conflicts.length > 0;
            const nextBase = merge(s.paused?.base || '', clean);
            s.paused = stale ? { base: nextBase, live: s.text } : { base: nextBase, live: '' };
            if (!stale) s.text = '';
            s.textVersion = (s.textVersion || 0) + 1;
            return { changed: true };
          }
          let textChanged = false;
          if (s.text === cleanBase || s.text === clean) {
            if (s.text !== clean || (s.paused && s.paused.live !== clean)) {
              s.text = clean;
              if (s.paused) s.paused.live = clean;
              textChanged = true;
            }
          } else if (clean !== cleanBase) {
            const merged = mergeEdits(cleanBase, s.text, clean);
            if (merged !== null && !s.conflicts.length) {
              if (s.text !== merged || (s.paused && s.paused.live !== merged)) {
                s.text = merged;
                if (s.paused) s.paused.live = merged;
                textChanged = true;
              }
            } else if (!s.conflicts.includes(clean)) {
              s.conflicts.push(clean);
              textChanged = true;
            }
          }
          if (textChanged) s.textVersion = (s.textVersion || 0) + 1;
          return { changed: textChanged };
        }).then(x => x.snapshot);
      },
      /** Explicitly resolve all text alternatives and optionally clear the credential pause. */
      reconcile(text, { expected, clearPause = false } = {}) {
        if (guard.containsCredential(text)) return Promise.reject(new Error('credential in draft'));
        return transact(s => {
          if (!expected || (s.textVersion || 0) !== (expected.textVersion || 0) || s.text !== expected.text ||
              JSON.stringify(s.paused) !== JSON.stringify(expected.paused) ||
              JSON.stringify(s.conflicts) !== JSON.stringify(expected.conflicts)) return {};
          const nextText = safe(text);
          const changed = s.text !== nextText || s.conflicts.length > 0 || (clearPause ? !!s.paused : (!!s.paused && s.paused.live !== nextText));
          s.text = nextText;
          s.conflicts = [];
          if (clearPause) s.paused = null;
          else if (s.paused) s.paused.live = s.text;
          if (changed) s.textVersion = (s.textVersion || 0) + 1;
          return { changed };
        }).then(x => x.snapshot);
      },
      /** Append a new uniquely identified File or reference entry. */
      add(entry) {
        if (!entry || typeof entry.id !== 'string' || !entry.id || (!entry.file && !entry.ref)) return Promise.reject(new Error('invalid entry'));
        return transact(s => { if (s.entries.some(e => e.id === entry.id)) throw new Error('duplicate entry'); s.entries.push({ ...entry, version: 1 }); return { changed: true }; }).then(x => x.snapshot);
      },
      /** Remove by identity, never by a stale array index. */
      remove(id) { return transact(s => { const n = s.entries.length; s.entries = s.entries.filter(e => e.id !== id); return { changed: n !== s.entries.length }; }).then(x => x.snapshot); },
      /** Compare the visible payload atomically. accepted=false means refresh and require another press. */
      startSend(text, ids) {
        return transact(s => {
          const accepted = !s.paused && !s.conflicts.length && !guard.containsCredential(text) && s.text === text && equalIds(s.entries, ids);
          return {
            result: accepted
              ? {
                  accepted: true,
                  revision: s.revision,
                  textVersion: s.textVersion || 0,
                  text: s.text,
                  entries: s.entries.map(e => ({ ...clone(e), clearId: e.id, clearVersion: e.version })),
                }
              : { accepted: false },
          };
        }).then(x => ({ ...x.result, snapshot: x.snapshot }));
      },
      /** Always add the successful verified staged reference to the accepted in-flight capture
       * for that entry, while updating persisted state only on identity/version match.
       * Keep separate clear identity/version so a newer version is preserved unless it was our update. */
      replaceUploaded(capture, id, ref) {
        return transact(s => {
          const old = capture.entries.find(e => e.id === id);
          const updated = clone(capture);
          if (!old) return { result: updated };
          const clearId = old.clearId === undefined ? old.id : old.clearId;
          const clearVersion = old.clearVersion === undefined ? old.version : old.clearVersion;
          const entry = clearVersion != null ? s.entries.find(e => e.id === clearId && e.version === clearVersion) : null;
          let changed = false;
          let nextClearVersion = null;
          if (entry) {
            delete entry.file;
            entry.ref = clone(ref);
            entry.version++;
            nextClearVersion = entry.version;
            changed = true;
          }
          updated.entries = updated.entries.map(e => {
            if (e.id !== id) return e;
            const next = { ...e, ref: clone(ref) };
            delete next.file;
            if (entry) {
              next.version = entry.version;
              next.clearId = entry.id;
              next.clearVersion = nextClearVersion;
            } else {
              next.clearVersion = null;
            }
            return next;
          });
          return { changed, result: updated };
        }).then(x => ({ capture: x.result, snapshot: x.snapshot }));
      },
      /** Clear only captured text and entries still unchanged, retaining recovery metadata. */
      finishSend(capture) {
        return transact(s => {
          let changed = false;
          if ((s.textVersion || 0) === (capture.textVersion || 0) && s.text === capture.text && !s.conflicts.length && !s.paused) {
            if (s.text !== '') { s.text = ''; s.textVersion = (s.textVersion || 0) + 1; changed = true; }
          }
          const nextEntries = s.entries.filter(e => !capture.entries.some(c => {
            const clearId = c.clearId === undefined ? c.id : c.clearId;
            const clearVersion = c.clearVersion === undefined ? c.version : c.clearVersion;
            return clearVersion != null && clearId === e.id && clearVersion === e.version;
          }));
          if (nextEntries.length !== s.entries.length) { s.entries = nextEntries; changed = true; }
          return { changed };
        }).then(x => x.snapshot);
      },
      /** Persist a take-back ID before requesting it from the server. */
      pending(id) { return transact(s => { if (s.pending.includes(id)) return {}; s.pending.push(id); return { changed: true }; }).then(x => x.snapshot); },
      /** Atomically restore a successful take-back once; ack remains false until acknowledged. */
      restore(id, text, entries) {
        if (guard.containsCredential(text)) return Promise.reject(new Error('credential in recovery'));
        return transact(s => {
          if (s.restored[id]) return {};
          const existing = new Set(s.entries.map(e => e.id));
          for (const entry of entries) { if (!entry.id || existing.has(entry.id)) throw new Error('duplicate recovery entry'); existing.add(entry.id); }
          const nextText = merge(s.text, safe(text));
          if (nextText !== s.text || (s.paused && s.paused.live !== nextText)) {
            s.text = nextText;
            if (s.paused) s.paused.live = s.text;
            s.textVersion = (s.textVersion || 0) + 1;
          }
          s.entries.push(...entries.map(e => ({ ...e, version: 1 })));
          s.restored[id] = { ack: false }; s.pending = s.pending.filter(x => x !== id);
          return { changed: true };
        }).then(x => x.snapshot);
      },
      /** Mark server ACK durable; repeat safely after a lost ACK response. */
      acknowledge(id) { return transact(s => { if (!s.restored[id] || s.restored[id].ack) return {}; s.restored[id].ack = true; return { changed: true }; }).then(x => x.snapshot); },
      /** Delivery won the race: forget the pending ID without touching the draft. */
      abandon(id) { return transact(s => { const n = s.pending.length; s.pending = s.pending.filter(x => x !== id); return { changed: n !== s.pending.length }; }).then(x => x.snapshot); },
      /** Release notification and database resources after outstanding writes finish. */
      async close() { await queue; channel?.close(); (await db).close(); listeners.clear(); },
    };
  }
  return { open };
});
