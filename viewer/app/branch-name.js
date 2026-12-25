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

function waiting(thread) { return Boolean(thread.branch_wanted); }

async function settleLocked(hub, thread, timeout = 10000) {
  if (!waiting(thread)) return;
  const succession = require('./succession.js');
  if (succession.pending(thread) || succession.needsReconcile(thread) || succession.gatedPending(thread) || require('./live-restart.js').isPending(thread)) return;
  thread.branch_unsure = true;
  await hub.save(thread);
  const body = { thread_id: thread.id, project: thread.project, from: threadBranch.idOnly(thread.id), to: thread.branch_wanted };
  if (require('./multi-repo.js').isMultiRepoThread(thread)) body.multi_repo = { id: thread.multi_repo.id, primary: thread.multi_repo.primary, repos: thread.multi_repo.repos.map(({ alias, path }) => ({ alias, path })) };
  let reply, timer;
  try {
    reply = await Promise.race([
      hub.call(thread.machine, '/v1/thread-branch', 'POST', body, timeout),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('machine timeout')), timeout); }),
    ]);
  } catch (error) {
    if (error.status !== 404 || error.message !== 'not found') return;
    reply = { result: 'keep' };
  } finally { clearTimeout(timer); }
  if (reply?.result === 'named' && reply.branch === thread.branch_wanted) {
    const previous = threadBranch.idOnly(thread.id);
    thread.branch = reply.branch;
    for (const session of thread.sessions || []) {
      if (session.branch === previous) session.branch = reply.branch;
      for (const repo of Object.values(session.repos || {})) if (repo.branch === previous) repo.branch = reply.branch;
    }
    delete thread.branch_unnamed; delete thread.branch_wanted; delete thread.branch_unsure;
  } else if (reply?.result === 'keep') {
    delete thread.branch_unnamed; delete thread.branch_wanted; delete thread.branch_unsure;
  } else if (reply?.result === 'later') {
    delete thread.branch_unsure;
  } else return;
  await hub.save(thread);
}

async function settle(hub, id) {
  return hub.withThread(id, async () => settleLocked(hub, await hub.thread(id)));
}

async function settleForAutomatic(hub, thread) {
  await settleLocked(hub, thread);
  return !thread.branch_unsure;
}

async function requireSettled(hub, thread) {
  await settleLocked(hub, thread);
  if (thread.branch_unsure) throw require('./state.js').appError(409, "Couldn't confirm this thread's branch yet; try again in a minute");
}

function clearForExport(thread) {
  if (!thread.branch_unsure && savedBranch(thread) === threadBranch.idOnly(thread.id)) {
    delete thread.branch_unnamed; delete thread.branch_wanted;
  }
}

function publicThread(thread) {
  if (!thread || typeof thread !== 'object' || Array.isArray(thread)
      || (!Object.hasOwn(thread, 'branch_unnamed') && !Object.hasOwn(thread, 'branch_wanted') && !Object.hasOwn(thread, 'branch_unsure'))) return thread;
  const { branch_unnamed, branch_wanted, branch_unsure, ...visible } = thread;
  return visible;
}

module.exports = { savedBranch, branchField, markFresh, decide, waiting, settleLocked, settle, settleForAutomatic, requireSettled, clearForExport, publicThread };
