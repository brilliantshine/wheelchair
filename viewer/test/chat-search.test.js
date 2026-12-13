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
  const result = search([...rows].reverse(), 'SAME');
  assert.equal(result.hits.length, 30);
  assert.equal(result.hits[0].key, '30');
  assert.equal(result.hits.at(-1).key, '1');
  assert.equal(result.has_more, true);
  assert.equal(search(rows.slice(0, 30), 'same').has_more, false);
});

test('compact search excludes pre-import, hidden, tool, attachment and credential rows while retaining card answers and duplicate keys', () => {
  const { projectChat, RevisionIndex } = require('../app/compact.js');
  const index = new RevisionIndex();
  const at = (n) => `2026-01-01T00:00:${String(n).padStart(2, '0')}.000Z`;
  const items = [
    { type: 'human', text: 'needle before import', at: at(1) },
    { type: 'tool', text: 'needle tool', at: at(4) },
    { type: 'human', text: 'needle\n\n[attached: secret-path]', at: at(5) },
    { type: 'human', card: true, text: 'needle answer', at: at(6) },
    { type: 'human', text: 'needle credential sk-proj-AbCdEfGhIjKlMnOpQrStUvWx', at: at(7) },
    { type: 'human', text: 'needle duplicate', at: at(8) },
    { type: 'human', text: 'needle duplicate', at: at(8) },
    { type: 'human', text: 'needle hidden', source: 'consultation', at: at(9) },
  ];
  const data = { thread: { id: 'test', imported: { at: at(3) }, cards: [], sessions: [] }, items, cards: [], pinned: [], asides: [], taken_back: [], documents: [], queued: 0 };
  const page = projectChat(data, { mode: 'latest', pending: [], pendingAt: [] }, { revisionIndex: index, sequence: index.begin() });
  const run = (value) => projectChat(data, { mode: 'search', value }, { revisionIndex: index, sequence: index.begin() });
  const out = run('needle');
  assert.equal(out.revision, page.page.revision);
  assert.equal(out.import_identity, JSON.stringify(data.thread.imported));
  assert.equal(out.hits.length, 4);
  assert.notEqual(out.hits[0].key, out.hits[1].key);
  assert.deepEqual(out.hits.map((hit) => hit.excerpt.match), Array(4).fill('needle'));
  assert.equal(run('secret-path').hits.length, 0);
  assert.doesNotMatch(JSON.stringify(out), /sk-proj|secret-path|hidden/);
});

test('chat Markdown extraction shares nested inline, list, table and code traversal', () => {
  const md = require('../pages/md.js');
  const rendered = md.text('**outer _inner_ end** [link *label*](https://hidden.example/path)\nnext line\n\n- first\n  - nested `  code  `\n\n| one | two |\n| --- | --- |\n| three | four |\n\n```secret-language\n  exact  \n  code\n```');
  assert.equal(rendered, 'outer inner end link label\nnext line\nfirst\nnested   code  \none\ttwo\nthree\tfour\n  exact  \n  code');
  assert.doesNotMatch(rendered, /hidden\.example|secret-language|```/);
});

test('both original views are credential guarded, including formatting overlap, with clean control', () => {
  const { projectChat, RevisionIndex } = require('../app/compact.js');
  const token = 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWx';
  const items = [
    `needle **${token}**`,
    'needle sk-proj-AbCdEfGhIj**KlMnOpQrStUvWx**',
    'needle sk-proj-AbCdEfGhIjKlMnOpQrSt**UvWxYZ**',
    'needle clean',
  ].map((text, i) => ({ type: 'assistant', id: String(i), at: `2026-01-01T00:00:0${i}Z`, text }));
  const data = { thread: { id: 'credential', cards: [], sessions: [] }, items, cards: [], pinned: [], asides: [], taken_back: [], documents: [], queued: 0 };
  const index = new RevisionIndex();
  const result = projectChat(data, { mode: 'search', value: 'needle' }, { revisionIndex: index, sequence: index.begin() });
  assert.equal(result.hits.length, 1);
  assert.match(result.hits[0].excerpt.after, /clean/);
  assert.doesNotMatch(JSON.stringify(result), /sk-proj|AbCdEf/);
});

test('search stops consuming candidates once overflow is proven', () => {
  let visited = 0;
  function* candidates() {
    for (let i = 0; i < 100; i++) {
      visited++;
      yield { key: String(i), author: 'You', at: '', text: 'needle' };
    }
  }
  assert.equal(search(candidates(), 'needle').has_more, true);
  assert.equal(visited, 31);
});
