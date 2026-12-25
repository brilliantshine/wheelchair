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
