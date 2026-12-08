'use strict';

// Discovery cursors bind to the index revision and the assistant's import cutoff.
function visible(notice, cutoff) {
  const when = Date.parse(notice.at), boundary = Date.parse(cutoff);
  return !Number.isFinite(when) || !Number.isFinite(boundary) || when >= boundary;
}
function page(index, cursor = 'start', cutoff = null, limit = 50) {
  const revision = index?.revision();
  if (!revision) return { notices: [], notice_revision: null, next: null, reset: true };
  let offset = 0;
  if (cursor !== 'start') {
    try {
      const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString());
      if (parsed.revision !== revision || parsed.cutoff !== cutoff || !Number.isSafeInteger(parsed.offset) || parsed.offset < 0) throw Error();
      offset = parsed.offset;
    } catch { return { notices: [], notice_revision: revision, next: null, reset: true }; }
  }
  limit = Math.max(1, Math.min(100, Number.isSafeInteger(limit) ? limit : 50));
  const all = index.list().filter(n => visible(n, cutoff));
  const notices = all.slice(offset, offset + limit);
  const nextOffset = offset + notices.length;
  const next = nextOffset < all.length ? Buffer.from(JSON.stringify({ revision, cutoff, offset: nextOffset })).toString('base64url') : null;
  return { notices, notice_revision: revision, next };
}
function since(index, revision, cutoff = null) {
  const current = index?.revision();
  const reset = () => ({ notices: [], removed: [], notice_revision: current || null, reset: true });
  if (!current || typeof revision !== 'string') return reset();
  const match = /^(.*):(\d+)$/.exec(revision);
  if (!match || match[1] !== index.epoch) return reset();
  const version = Number(match[2]);
  if (!Number.isSafeInteger(version) || version > index.version || version < (index.journal[0]?.version ?? index.version + 1) - 1) return reset();
  const changed = new Map(), removed = new Set();
  for (const entry of index.journal) if (entry.version > version) {
    for (const id of entry.removed) { changed.delete(id); removed.add(id); }
    for (const notice of entry.changed) {
      if (visible(notice, cutoff)) { changed.set(notice.id, notice); removed.delete(notice.id); }
      else { changed.delete(notice.id); removed.add(notice.id); }
    }
  }
  return { notices: [...changed.values()], removed: [...removed], notice_revision: current, reset: false };
}
module.exports = { page, since };
