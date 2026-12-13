'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { matcher, excerpt, search } = require('../app/chat-search.js');

test('simple folding returns literal original spans and bounded original-case excerpts', () => {
  const text = '😀'.repeat(130) + 'KelVin.*' + 'z'.repeat(130);
  const span = matcher('kelvin.*')(text);
  assert.deepEqual(span, { start: 260, end: 268 });
  const result = excerpt(text, span);
  assert.equal(result.match, 'KelVin.*');
  assert.equal(Array.from(result.before + result.match + result.after).length, 200);
  assert.equal(result.truncated_before, true);
  assert.equal(result.truncated_after, true);
  assert.equal(matcher('ss')('ß'), null);
});

test('newest first, distinct keys and overflow only on the next match', () => {
  const rows = Array.from({ length: 31 }, (_, i) => ({ key: String(i), author: 'You', at: '', text: 'same' }));
  const result = search(rows, 'SAME');
  assert.equal(result.hits.length, 30);
  assert.equal(result.hits[0].key, '30');
  assert.equal(result.hits.at(-1).key, '1');
  assert.equal(result.has_more, true);
  assert.equal(search(rows.slice(0, 30), 'same').has_more, false);
});
