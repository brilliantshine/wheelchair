'use strict';

const threadBranch = require('../../machine/lib/thread-branch.js');

// The thread's saved branch. A record from before branches were saved is on the ID-only one.
function savedBranch(thread) { return thread.branch || threadBranch.idOnly(thread.id); }

// The optional `branch` of a machine request. An ID-only thread sends none, so its request is
// the one an older machine already understands.
function branchField(thread) {
  const branch = savedBranch(thread);
  return branch !== threadBranch.idOnly(thread.id) && threadBranch.matches(branch, thread.id) ? { branch } : {};
}

function markFresh(thread) { thread.branch_unnamed = true; }

module.exports = { savedBranch, branchField, markFresh };
