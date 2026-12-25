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

function decide(thread, title) {
  if (!thread.branch_unnamed || thread.branch_wanted) return false;
  const wanted = threadBranch.named(title, thread.id);
  if (wanted) thread.branch_wanted = wanted;
  else delete thread.branch_unnamed;
  return Boolean(wanted);
}

module.exports = { savedBranch, branchField, markFresh, decide };
