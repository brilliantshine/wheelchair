'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { gunzipSync } = require('node:zlib');
const { createNoticeIndex } = require('../app/assistant-notices.js');
const { page, since } = require('../app/chat-notices.js');
const { encoding, vary, encode } = require('../app/chat-encoding.js');

test('notice discovery and journal preserve backdated changes and removals', () => {
  const index = createNoticeIndex();
  const n = (id, at) => ({ id, at, text: id });
  index.seed([{ id: 'source', _assistant_notices: [n('a', '2020-01-01'), n('b', '2021-01-01'), n('c', '2022-01-01')] }]);
  const first = page(index, 'start', null, 1);
  assert.deepEqual(first.notices.map(x => x.id), ['a']);
  assert.deepEqual(page(index, first.next, null, 1).notices.map(x => x.id), ['b']);
  const rev = index.revision();
  index.onThreadWrite({ id: 'source', _assistant_notices: [n('a', '2020-01-01'), n('c', '2022-01-01'), n('new', '2019-01-01')] });
  const delta = since(index, rev);
  assert.deepEqual(delta.notices.map(x => x.id), ['new']);
  assert.deepEqual(delta.removed, ['b']);
  assert.equal(delta.reset, false);
  assert.equal(page(index, first.next).reset, true);
  assert.deepEqual(page(index, 'start', '2021-01-01').notices.map(x => x.id), ['c']);
  const latest = index.revision();
  assert.deepEqual(since(index, latest).notices, []);
  index.journalLimit = 1;
  index.onThreadDelete('source');
  index.onThreadWrite({ id: 'other', _assistant_notices: [n('z', '2022-01-01')] });
  assert.equal(since(index, latest).reset, true);
  const replacement = createNoticeIndex(); replacement.seed([]);
  assert.equal(since(replacement, index.revision()).reset, true);
});

test('encoding negotiation and representations use distinct strong tags', () => {
  assert.equal(encoding('gzip;q=0, *;q=1'), 'identity');
  assert.equal(encoding('br, *;q=0.5'), 'gzip');
  assert.equal(encoding('gzip;q=0.4'), 'gzip');
  assert.equal(vary('Origin, accept-encoding'), 'Origin, accept-encoding');
  assert.equal(vary('Origin'), 'Origin, Accept-Encoding');
  const body = Buffer.from('synthetic chat '.repeat(1000));
  const identity = encode(body, 'identity'), gzip = encode(body, 'gzip');
  assert.deepEqual(gunzipSync(gzip.bodyBytes), identity.bodyBytes);
  assert.notEqual(gzip.etag, identity.etag);
  assert.match(gzip.etag, /^"[a-f0-9]{64}"$/);
  assert.ok(gzip.bodyBytes.length < identity.bodyBytes.length);
});
