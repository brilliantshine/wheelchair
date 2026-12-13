'use strict';

// RegExp /iu implements Unicode simple case folding without changing the source offsets.
function matcher(phrase) {
  const pattern = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'iu');
  return (text) => {
    const found = pattern.exec(text);
    return found ? { start: found.index, end: found.index + found[0].length } : null;
  };
}

function excerpt(text, span) {
  const before = Array.from(text.slice(0, span.start));
  const match = text.slice(span.start, span.end);
  const after = Array.from(text.slice(span.end));
  const remaining = 200 - Array.from(match).length;
  let left = Math.min(before.length, Math.floor(remaining / 2));
  let right = Math.min(after.length, remaining - left);
  left = Math.min(before.length, remaining - right);
  return { before: before.slice(before.length - left).join(''), match, after: after.slice(0, right).join(''),
    truncated_before: left < before.length, truncated_after: right < after.length };
}

function search(rows, phrase) {
  const find = matcher(phrase), hits = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i], span = find(row.text);
    if (!span) continue;
    if (hits.length === 30) return { hits, has_more: true };
    hits.push({ key: row.key, author: row.author, at: row.at, excerpt: excerpt(row.text, span) });
  }
  return { hits, has_more: false };
}
module.exports = { matcher, excerpt, search };
