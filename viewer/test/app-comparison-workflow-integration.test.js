'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { publicSession } = require('../app/sessions');

test('session projection withholds private replacement capture ancestry', () => {
  const session = { name: 'replacement', role: 'sub-lead', comparison_capture_grant: { thread_id: 'secret', predecessors: [{ name: 'private' }] }, comparison_capture_sources: [{ path: '/private' }] };
  assert.deepEqual(publicSession(session), { name: 'replacement', role: 'sub-lead' });
  assert.equal(session.comparison_capture_grant.thread_id, 'secret');
});
