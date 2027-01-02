'use strict';

// Match complete row occurrences, excluding a shorter row embedded in another row.
function summaryHasRow(summary, text, rows) {
  if (typeof summary !== 'string') return false;
  for (let pos = summary.indexOf(text); pos !== -1; pos = summary.indexOf(text, pos + 1)) {
    const end = pos + text.length;
    if ((pos && /[\p{L}\p{N}]/u.test(summary[pos - 1]) && /[\p{L}\p{N}]/u.test(text[0]))
      || (end < summary.length && /[\p{L}\p{N}]/u.test(summary[end]) && /[\p{L}\p{N}]/u.test(text[text.length - 1]))) continue;
    const embedded = rows.some(row => row !== text && row.includes(text) && (() => {
      for (let at = summary.indexOf(row); at !== -1; at = summary.indexOf(row, at + 1)) {
        if (at <= pos && at + row.length >= end) return true;
      }
      return false;
    })());
    if (!embedded) return true;
  }
  return false;
}

// Build the trusted notification index lazily and at most once per card admission.
function legacyDoneRowLookup(thread) {
  let notices;
  return (done, text) => {
    if (done.answered && done.answered_action === 'start-thread' && done.answered_value === text && !done.answered_by) return true;
    if (!notices) {
      notices = new Set();
      const collect = item => {
        if (item.source !== 'card' || typeof item.text !== 'string') return;
        const match = /^(?:\[wc:(?:assistant|project-lead)\] )?\[card ([^\]]+)\] start thread about: ([\s\S]*)$/.exec(item.text);
        if (match) notices.add(JSON.stringify([match[1], match[2]]));
      };
      for (const item of thread.sent || []) collect(item);
      for (const queue of Object.values(thread.queues || {})) for (const item of queue) collect(item);
      for (const session of thread.sessions || []) for (const item of session.queue || []) collect(item);
    }
    return notices.has(JSON.stringify([done.id, text]));
  };
}
function doneRowPress(thread, done, text, legacyPress) {
  if (!done || (!done.can_do?.includes(text) && !done.left_as_is?.includes(text))) return null;
  const saved = thread._done_row_presses?.find(item => item.card === done.id && item.text === text);
  if (saved && !saved.legacy) return saved.used ? null : saved;
  if (saved?.used || (!saved && !legacyPress(done, text))) return null;
  const doneIndex = thread.cards.indexOf(done);
  // Only an older press makes an ambiguous child summary evidence of replay.
  const existing = thread.cards.slice(doneIndex + 1).some(card =>
    card.kind === 'stub' && card.thread_id && !card.adds_to
    && summaryHasRow(card.summary, text, [...(done.can_do || []), ...(done.left_as_is || [])]));
  if (existing) return null;
  if (saved) return saved.used ? null : saved;
  return { card: done.id, text, legacy: true };
}

module.exports = { legacyDoneRowLookup, doneRowPress };
