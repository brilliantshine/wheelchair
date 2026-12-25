'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { adoptLeadReceipt } = require('../app/sessions.js');

test('only a fresh ordinary lead checkout is marked for naming', () => {
  const id = 'abcdef123456';
  const receipt = { worktree: '/worktree', branch: `wc/${id}` };
  for (const extra of [{ branch: `wc/${id}` }, { imported: {} }, { checkout_sha: 'abc' }, { assistant: true }, { project_lead: true }]) {
    const thread = { id, ...extra };
    adoptLeadReceipt(thread, 'lead', receipt);
    assert.equal(thread.branch_unnamed, undefined);
  }
  const remote = { id };
  adoptLeadReceipt(remote, 'lead', receipt, { from_remote_branch: { sha: 'abc' } });
  assert.equal(remote.branch_unnamed, undefined);
  const fresh = { id, stub: true };
  adoptLeadReceipt(fresh, 'lead', receipt);
  assert.equal(fresh.branch_unnamed, true);
});

test('the first title decides once, and an unusable title ends naming', () => {
  const names = require('../app/branch-name.js');
  const thread = { id: 'abcdef123456' };
  names.markFresh(thread);
  assert.equal(names.decide(thread, 'First title'), true);
  assert.equal(thread.branch_wanted, 'wc/first-title/abcdef123456');
  assert.equal(names.decide(thread, 'Second title'), false);
  assert.equal(thread.branch_wanted, 'wc/first-title/abcdef123456');
  const empty = { id: thread.id }; names.markFresh(empty);
  assert.equal(names.decide(empty, '猫'), false);
  assert.equal(empty.branch_unnamed, undefined);
  assert.equal(names.decide(empty, 'Later'), false);
});
