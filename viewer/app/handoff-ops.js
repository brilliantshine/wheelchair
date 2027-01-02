'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { appError, atomicWrite } = require('./state.js');
const { savedBranch, branchField } = require('./branch-name.js');
const boardActions = require('./linear-board/actions.js');
const operationBranch = (thread, op) => savedBranch({ id: thread.id, branch: op.branch });

const TAKING_BACK = 'An earlier cancelled import or undo is still being taken back; try again in a few minutes';
const revokePath = (hub) => path.join(hub.stateDir, 'revoke.json');
async function revokes(hub) {
  try { const value = JSON.parse(await fs.readFile(revokePath(hub), 'utf8')); return Array.isArray(value) ? value : []; } catch { return []; }
}
function revokeLock(hub, fn) { return hub.state.queued(revokePath(hub), fn); }
async function writeRevokes(hub, entries) { await atomicWrite(revokePath(hub), `${JSON.stringify(entries, null, 2)}\n`); }
function operation(kind, parent, file) {
  return { kind, export_slug: file?.thread?.slug || null, gallery: file?.gallery || null, repository: file?.repository || null, carried: file ? { stage: file.stage, exported_at: file.exported_at, history: file.history, pr_url: file.pr_url || null, verification: file.thread?.verification || null, ...(file.thread?.base_branch ? { base_branch: file.thread.base_branch } : {}) } : null, package_fields: file?.version >= 4 ? { package: file.package || null, package_of: file.package_of || null } : null, parent, claim_sha: null, last_error: null, claim_landed: false, applied: false, started_at: new Date().toISOString() };
}
function request(hub, thread, action, fields = {}) {
  return hub.client.handoff(thread.machine, { action, thread_id: thread.id, project: thread.project, ...fields });
}
async function checked(hub, thread, action, fields) {
  const result = await request(hub, thread, action, fields);
  if (result.result === 'failed') throw new Error(result.error || `Couldn't ${action}`);
  return result;
}
function pickupRefusal(kind, status, message) {
  return Object.assign(appError(status, message), { kind });
}

function repositoryCheckError(error, pickup) {
  if (!pickup) return error;
  if ([401, 403, 404].includes(error.status) || /authentication failed|permission denied|repository not found|could not read username|access denied/i.test(error.message)) {
    return pickupRefusal('repository-access', 403, 'This machine could not access the GitHub repository for the handoff.');
  }
  return pickupRefusal('repository-unavailable', 503, `GitHub repository checks could not finish: ${error.message}`);
}

async function preclaim(hub, thread, parent, seen = {}, pickup) {
  if (require('./live-restart.js').isPending(thread)) throw new Error('A lead restart is in progress');
  const deliveryBlock = require('./lead-input.js').handoffBlockReason(thread);
  if (deliveryBlock) throw new Error(deliveryBlock);
  const branch = savedBranch(thread);
  const inspect = await checked(hub, thread, 'inspect', { branch, head: parent, ...(thread.slug ? { slug: thread.slug } : {}), ...(thread.worktree ? { worktree: thread.worktree } : {}) })
    .catch(error => { throw repositoryCheckError(error, pickup); });
  seen.local_head = /^[0-9a-f]{40}$/.test(inspect.local_head || '') ? inspect.local_head : null;
  if (inspect.worktree_exists) {
    const status = await checked(hub, thread, 'status', { worktree: thread.worktree, ...branchField(thread), ...(thread.slug ? { slug: thread.slug } : {}) });
    if (status.branch !== branch) throw new Error("The thread here isn't on its branch");
    if (status.dirty) throw new Error('The thread here has uncommitted changes');
    if (!['same', 'ahead'].includes(inspect.relation)) throw new Error("The thread here has commits that aren't in the file");
  } else {
    const known = await checked(hub, thread, 'known', { head: parent, ...branchField(thread) });
    if (known.checked_out?.length) throw new Error(`Branch ${branch} is checked out in ${known.checked_out[0]}; switch away from it, then try again`);
    if (known.local_branch && !known.local_ancestor) throw new Error(`This project already has a branch ${branch} that differs from the file; delete it if you don't need it, then try again`);
  }
  return inspect.repository || null;
}
async function firstPreclaim(hub, thread, parent, seen, pickup) {
  try { return await preclaim(hub, thread, parent, seen, pickup); }
  catch (error) {
    if (pickup && error.kind) throw error;
    throw appError(409, error.message);
  }
}
async function abandon(hub, thread) {
  await releaseLinearPickup(hub, thread, thread.handoff_op);
  if (thread.handoff_op.kind === 'create') { await hub.state.deleteThread(thread.id); delete thread.handoff_op; }
  else { delete thread.handoff_op; await hub.save(thread); }
}
// The machine actions that carry an Archive identity. An explicit reopen names its exact Archive with three fields on its
// preflight, claim writes and the reopen itself, and with the two that name the fence on the checkout writes between them.
// A settlement in archive mode names the Archive it runs under with the two. Every other action carries none.
const SCOPE_THREE = new Set(['reopen-check', 'claim-commit', 'claim-push', 'reopen']);
const SCOPE_TWO = new Set(['fast-forward', 'set-branch']);
function scopeFields(action, mine, fence, archive) {
  if (archive) return fence && SCOPE_TWO.has(action) ? { archive_operation_id: fence.operation_id, archive_incarnation: fence.incarnation } : {};
  if (!mine) return {};
  if (SCOPE_THREE.has(action)) return { archive_operation_id: mine.operation_id, archive_incarnation: mine.incarnation, next_incarnation: mine.next_incarnation };
  if (SCOPE_TWO.has(action)) return { archive_operation_id: mine.operation_id, archive_incarnation: mine.incarnation };
  return {};
}
const sameArchive = (a, b) => Boolean(a && b && a.operation_id === b.operation_id && a.incarnation === b.incarnation);
// A machine write that Archive could race. The fresh record is checked, any durable dispatch marker is saved and the
// request is created inside one short Archive admission, which never awaits machine I/O; the reply is awaited outside it.
// An explicit reopen names its Archive only while the fresh record still holds exactly that identity, and only while its
// stop and custody checks still pass; the identity fields are taken from that record check, never from a stale copy.
async function admitted(hub, thread, op, action, fields, { check = false, sent = false, archive = false } = {}) {
  let sending;
  await require('./handoff.js').admit(hub, thread.id, async () => {
    const fresh = await hub.thread(thread.id).catch((error) => { if (error.status === 404) return null; throw error; });
    const fence = fresh?._archive_operation;
    const mine = op.reopen_archive;
    if (!archive && fence && !sameArchive(mine, fence)) throw Object.assign(new Error('This thread was archived'), { raced: fresh });
    if (!archive && mine) {
      if (!sameArchive(mine, fence)) throw appError(409, "This thread's Archive changed; try the import or undo again");
      // An explicit reopen dispatches only while its Archive's stop and custody stay settled.
      const blocked = reopenBlock(fresh, fence); if (blocked) throw appError(409, blocked);
    }
    if (sent) {
      if (!fresh?.handoff_op) throw appError(409, 'No unfinished import or undo');
      fresh.handoff_op.push_state = 'sent'; await hub.save(fresh); op.push_state = 'sent';
    }
    sending = request(hub, thread, action, { ...fields, ...scopeFields(action, mine, fence, archive) }); sending.catch(() => {});
  });
  let result;
  try { result = await sending; } catch (error) { if (error && typeof error === 'object') error.dispatched = true; throw error; }
  if (check && result.result === 'failed') throw new Error(result.error || `Couldn't ${action}`);
  return result;
}
// The machine's read-only preflight for one exact reopen. Only a reply that is exactly { ok: true } lets anything be written.
const MACHINE_UNSURE = 'This thread is archived and its machine has not confirmed that it can be reopened; try again after Archive finishes';
async function reopenCheck(hub, thread, reopen) {
  let reply;
  try { reply = await admitted(hub, thread, { reopen_archive: reopen }, 'reopen-check', {}); }
  catch (error) {
    if (error.raced) throw appError(409, "This thread's Archive changed; try the import or undo again");
    throw error.status && !error.dispatched ? error : appError(409, `${MACHINE_UNSURE}: ${error.message}`);
  }
  if (!reply || typeof reply !== 'object' || Object.keys(reply).length !== 1 || reply.ok !== true) throw appError(409, `${MACHINE_UNSURE}${typeof reply?.error === 'string' && reply.error ? `: ${reply.error}` : ''}`);
}
async function claim(hub, thread, reimport, prechecked = false) {
  const op = thread.handoff_op;
  if (op.linear_pickup && op.push_state === 'sent') {
    const state = await claimState(hub, thread, op);
    if (state.result === 'landed') { await recordClaim(hub, thread, op); return; }
    if (!confirmedUnclaimed(state)) throw appError(409, 'The earlier handoff claim is still settling.');
    if (state.result === 'moved') return movedClaim(hub, thread, op, state, reimport);
  }
  if (!prechecked) {
    const repository = await preclaim(hub, { ...thread, branch: operationBranch(thread, op) }, op.parent, undefined, op.linear_pickup);
    if (op.linear_pickup && repository !== op.repository) throw pickupRefusal('repository-mismatch', 422, 'The project repository changed since the handoff was admitted.');
    if (!op.repository && repository) { op.repository = repository; await hub.save(thread); }
    if (op.linear_pickup) await admitLinearPickup(hub, thread, op);
  }
  // Recheck the exact reopen before a new local claim or a retried Linear push.
  if (!prechecked && op.reopen_archive && (!op.claim_sha || op.linear_pickup)) await reopenCheck(hub, thread, op.reopen_archive);
  if (!op.claim_sha) {
    if (op.linear_pickup) await verifyLinearPickup(hub, thread, op);
    let message = `handoff: ${op.kind === 'undo' ? 'taken back' : 'picked up'} ${new Date().toISOString()} ${crypto.randomBytes(4).toString('hex')}`;
    if (op.linear_pickup && (op.kind === 'create' || op.kind === 'advance')) {
      message += `\n\nWheelchair-Linear-Pickup: ${op.linear_pickup.digest}`;
    }
    const result = await admitted(hub, thread, op, 'claim-commit', { parent: op.parent, message }, { check: true });
    op.claim_sha = result.sha; op.push_state = 'committed'; await hub.save(thread);
  }
  if (op.linear_pickup) await verifyLinearPickup(hub, thread, op);
  // Persisted inside the admission that sends it, so an Archive can tell an undispatched claim from a possible one.
  let result;
  try { result = await admitted(hub, thread, op, 'claim-push', { branch: operationBranch(thread, op), parent: op.parent, sha: op.claim_sha }, { sent: true }); }
  catch (error) { if (!error.dispatched) throw error; result = { result: 'unknown', error: error.message }; }
  if (result.result === 'landed') return recordClaim(hub, thread, op);
  if (result.result === 'moved') return movedClaim(hub, thread, op, result, reimport);
  throw new Error(`Couldn't update the branch on GitHub: ${result.error || 'unknown error'}`);
}

function claimState(hub, thread, op) {
  return checked(hub, thread, 'claim-state', { branch: operationBranch(thread, op), parent: op.parent, sha: op.claim_sha });
}

function confirmedUnclaimed(state) {
  return state.drained === true && ['parent', 'moved'].includes(state.result);
}

async function recordClaim(hub, thread, op) {
  op.claim_landed = true; op.last_error = null; await hub.save(thread);
}

async function movedClaim(hub, thread, op, state, reimport) {
  const own = (await revokes(hub)).find((entry) => entry.thread_id === thread.id && entry.sha === state.remote_tip);
  if (own) { setImmediate(() => sweepEntry(hub, own).catch(() => {})); throw new Error(TAKING_BACK); }
  const text = op.kind === 'undo' ? `This was picked up elsewhere on ${state.picked_up_at}; import a newer file to continue here` : `This was already picked up elsewhere on ${state.picked_up_at}; ${reimport ? 'import that file again' : 'export again from wherever it is now'}`;
  await abandon(hub, thread); throw appError(409, text);
}

async function recoverLegacy(hub, thread, op) {
  if (op.gallery || !op.export_slug || !thread.slug || !['create', 'advance'].includes(op.kind)) return;
  const { parseAgreed, normalizeSet } = require('./agreed-mockups.js');
  const read = async commit => parseAgreed((await require('./remote-plan.js').call(hub, thread, 'read', {slug:thread.slug, file:'PLAN.md', commit})).content, thread.slug);
  let incoming;
  try { incoming = await read(op.claim_sha); }
  catch (error) { if (error.status === 404) return; throw error; }
  const warn = () => { thread.gallery ||= {versions:[], current:null, publications:{}, recoveries:{}, warning:null}; thread.gallery.warning = { text: 'Some earlier mockups could not be restored from the plan.', at: new Date().toISOString() }; };
  if (incoming.none) return;
  if (incoming.ambiguous) { warn(); return; }
  let makeCurrent = op.kind === 'create' || !thread.gallery?.current;
  if (!makeCurrent && op.pre_advance_sha) {
    try {
      const previous = await read(op.pre_advance_sha);
      if (previous.none || (previous.set && JSON.stringify(normalizeSet(previous.set)) !== JSON.stringify(normalizeSet(incoming.set)))) makeCurrent = true;
    } catch { /* An inconclusive baseline preserves the current selection. */ }
  }
  try { await require('./gallery.js').recoverAt(hub, thread, incoming.set, {commit:op.claim_sha, makeCurrent}); }
  catch (error) { if (error.status === 400 || error.status === 404 || error.status === 422) warn(); else throw error; }
}
function linearPickupContext(thread, op) {
  const { workspace_id, issue_id, assignee_id, export_id, digest } = op.linear_pickup;
  return {
    machine: thread.machine, project: thread.project, thread_id: thread.id, repository: op.repository,
    branch: op.branch, head: op.parent, linear: { workspace_id, issue_id, assignee_id, export_id }, digest
  };
}

async function verifyLinearPickup(hub, thread, op) {
  if (typeof hub.linearHandoffs?.verifyPickup !== 'function') throw pickupRefusal('linear-access', 409, 'Linear handoff verification is unavailable.');
  const verified = await hub.linearHandoffs.verifyPickup(linearPickupContext(thread, op));
  if (verified !== true) throw pickupRefusal('linear-mismatch', 409, 'The Linear attachment could not be verified for this handoff.');
}

function admitLinearPickup(hub, thread, op, saveOperation) {
  return boardActions.admitHandoff(hub.linearBoard, thread, op.linear_pickup, { returning: op.kind === 'advance', saveOperation });
}

function releaseLinearPickup(hub, thread, op) {
  if (op.linear_pickup) return boardActions.releaseHandoff(hub.linearBoard, thread, op.linear_pickup);
}

// Call only after the issue binding and applied operation are saved. The hook persists
// a local intent and leaves remote publication to the Linear transfer service.
async function finishLinearPickup(hub, thread, op) {
  if (!op.linear_pickup) return;
  await hub.linearHandoffs?.queuePickupReceipt?.({ ...linearPickupContext(thread, op), claim_sha: op.claim_sha });
  await releaseLinearPickup(hub, thread, op);
}

async function bindLinearPickup(hub, thread, op) {
  if (!op.linear_pickup) return;
  await boardActions.commitHandoff(hub.linearBoard, thread, op.linear_pickup);
}

async function clearAppliedExport(hub, thread, op) {
  const exportId = thread._handed_off_export?.id;
  if (op.kind === 'undo' && exportId) await hub.linearHandoffs?.nativeUndone(thread.id, exportId);
  require('./handoff.js').clearPublishedExport(thread);
}

function recordLinearPickup(thread, op, { archived = false } = {}) {
  if (!op.linear_pickup) return;
  // The recipient can reconcile its attachment receipt from this record after a restart.
  const { workspace_id, issue_id, assignee_id, export_id, digest } = op.linear_pickup;
  thread._linear_handoff_pickup = { workspace_id, issue_id, assignee_id, export_id, digest, head: op.parent,
    claim_sha: op.claim_sha, resumed: false, ...(archived ? {} : { run_id: thread.local_run_id }) };
}

function linearPickupResumed(thread) {
  const pickup = thread._linear_handoff_pickup;
  return pickup?.resumed === true || Boolean(pickup?.run_id && pickup.run_id === thread.local_run_id &&
    (thread.sessions || []).some(session => session.role === 'lead' && session.local_run_id === pickup.run_id && session.launch_confirmed === true));
}

async function resumeLinearPickup(hub, id, claimSha) {
  const guard = thread => thread._linear_handoff_pickup?.claim_sha === claimSha && !linearPickupResumed(thread)
    && !thread.handoff_op && !thread.archived && !thread._archive_operation && !thread.handed_off
    && !(thread.sessions || []).some(session => session.role === 'lead' && session.live);
  const ready = await hub.withThread(id, async () => {
    const thread = await hub.thread(id);
    if (!guard(thread)) return false;
    const pickup = thread._linear_handoff_pickup;
    if (!pickup.activated) {
      await require('./boards.js').setThreadLane(hub, thread, 'active');
      await hub.linearBoard.open(thread, undefined, pickup);
      pickup.activated = true;
      await hub.save(thread);
    }
    return true;
  }).catch(error => {
    console.error('Linear handoff activation:', error.message);
    return false;
  });
  if (!ready) return;
  await hub.restartLead(id, undefined, { guard }).then(() => hub.withThread(id, async () => {
    const thread = await hub.thread(id);
    if (thread._linear_handoff_pickup?.claim_sha === claimSha) {
      thread._linear_handoff_pickup.resumed = true;
      await hub.save(thread);
    }
  })).catch(() => {});
}

async function applyOperation(hub, thread, op, { archived = false } = {}) {
  if (op.carried) { thread.imported = { at: op.started_at, ...op.carried, round: require('./rounds.js').number(thread) }; thread.verification = op.carried.verification || null; }
  if (op.carried?.base_branch) {
    require('./rounds.js').keepBases(thread);
    thread.base_branch = thread.default_branch = op.carried.base_branch;
  }
  if (op.package_fields) {
    for (const key of ['package', 'package_of', 'package_item', 'package_of_info']) delete thread[key];
    if (op.package_fields.package) thread.package = { ...op.package_fields.package, repository: op.repository };
    const link = op.package_fields.package_of;
    if (link) { thread.package_of = link.id; thread.package_item = link.item; thread.package_of_info = { title: link.title, item_title: link.item_title, scope: link.scope }; }
  }
  // An archived thread only records what the landed claim carried; it keeps its run, queues and cards.
  if (op.kind === 'advance' && !archived) {
    require('./peer-log.js').dropHeld(thread);
    const gallery = require('./gallery.js');
    const members = new Set((thread.gallery?.versions || []).flatMap(v => v.members));
    const trusted = require('./handoff-groups.js').trustedCardIds(thread, op.gallery?.groups);
    for (const card of require('./rounds.js').currentCards(thread)) if (!gallery.isMockupCard(card) && !members.has(card.id) && !trusted.has(card.id)) require('./cards.js').retractCard(card, 'import', 'Replaced by an import');
    thread.pinned = {};
    thread.local_run_id = crypto.randomUUID();
    thread.private_secret_notice_keys = [];
    for (const s of thread.sessions || []) {
      if (Array.isArray(s.queue)) s.queue = s.queue.filter((entry) => !entry.private_secret_notice);
    }
    if (thread.queues) {
      for (const [name, q] of Object.entries(thread.queues)) {
        if (Array.isArray(q)) thread.queues[name] = q.filter((entry) => !entry.private_secret_notice);
      }
    }
  }
  if (op.gallery) {
    const gallery = require('./gallery.js');
    if (op.kind === 'create') gallery.install(thread, op.gallery);
    else if (op.kind === 'advance') gallery.mergeIncoming(thread, op.gallery);
    require('./handoff-groups.js').apply(thread, op.gallery.groups);
  }
  if (archived) return;
  await recoverLegacy(hub, thread, op);
  if (op.kind === 'create' || op.kind === 'advance') {
    const anchor = require('./gallery.js').view(thread)?.anchor;
    const card = (thread.cards || []).find(c => c.id === anchor);
    if (card && card.at < op.started_at) card.gallery_at = op.started_at;
  }
}
// The record's Archive fence, when this operation was not started as an explicit reopen of that exact Archive.
async function fencedByArchive(hub, id, op) {
  const fresh = await hub.thread(id).catch((error) => { if (error.status === 404) return null; throw error; });
  const fence = fresh?._archive_operation;
  if (!fence) return null;
  const mine = op.reopen_archive;
  return mine && mine.operation_id === fence.operation_id && mine.incarnation === fence.incarnation ? null : fresh;
}
// Retry and reimport of an operation that Archive now owns settle it there instead of reopening the thread.
async function throughArchive(hub, fresh, opts = {}) {
  const reasons = await settleArchivedOp(hub, fresh, opts);
  if (reasons.length) throw Object.assign(appError(409, `This thread is archived; ${reasons[0].message}`), { archiveRouted: true });
  return { outcome: 'archived', id: fresh.id };
}
async function runLocked(hub, thread, reimport = false, prechecked = false) {
  const op = thread.handoff_op;
  if (!op) throw appError(409, 'No unfinished import or undo');
  const fenced = await fencedByArchive(hub, thread.id, op);
  if (fenced) return throughArchive(hub, fenced);
  if (op.cancel_confirmed) {
    await abandon(hub, thread);
    return { outcome: 'cancelled', id: thread.id };
  }
  hub.runningHandoffOps.add(thread.id);
  try {
    await revokeLock(hub, async () => {
      const entries = await revokes(hub);
      const keep = entries.filter((entry) => !(entry.thread_id === thread.id && entry.sha === op.claim_sha));
      if (keep.length !== entries.length) await writeRevokes(hub, keep);
    });
    if (!op.claim_landed) {
      // A confirmed Archive that arrived during the earlier awaits settles this operation instead of this call.
      const late = await fencedByArchive(hub, thread.id, op);
      if (late) { hub.runningHandoffOps.delete(thread.id); return await throughArchive(hub, late); }
      await claim(hub, thread, reimport, prechecked);
    }
    const arrived = await fencedByArchive(hub, thread.id, op);
    if (arrived) { hub.runningHandoffOps.delete(thread.id); return await throughArchive(hub, arrived); }
    if (!op.applied) {
      for (const session of thread.sessions || []) {
        if (!session.live) continue;
        try { await require('./sessions.js').stopManagedSession(hub, thread, session); }
        catch (error) {
          if (error.status !== 404 || error.message !== 'unknown managed session') throw error;
          session.live = false; session.status = 'stopped'; session.ended_at = new Date().toISOString(); require('./sessions.js').refreshProjectTools(thread); await hub.save(thread);
        }
      }
      let running = await checked(hub, thread, 'running');
      if (running.names?.length) await checked(hub, thread, 'kill', { names: running.names });
      running = await checked(hub, thread, 'running');
      if (running.names?.length) throw new Error("Couldn't stop the agent working here");
      const branch = operationBranch(thread, op);
      const inspect = await checked(hub, thread, 'inspect', { branch, head: op.claim_sha, ...(thread.slug ? { slug: thread.slug } : {}), ...(thread.worktree ? { worktree: thread.worktree } : {}) });
      if (inspect.worktree_exists) await admitted(hub, thread, op, 'fast-forward', { worktree: thread.worktree, branch, head: op.claim_sha }, { check: true });
      else { thread.worktree = null; await hub.save(thread); await admitted(hub, thread, op, 'set-branch', { branch, sha: op.claim_sha }, { check: true }); }
      await bindLinearPickup(hub, thread, op);
      await admitted(hub, thread, op, 'reopen', {}, { check: true });
      await applyOperation(hub, thread, op);
      recordLinearPickup(thread, op);
      await clearAppliedExport(hub, thread, op);
      thread.archived = false; delete thread.archived_at; thread.checkout_sha = op.claim_sha; op.applied = true; op.last_error = null;
      // The explicit reopen retired the old fence: the thread carries the new incarnation and starts with empty delivery queues.
      // Unresolved export evidence stays: only a definitive attempt outcome or a verified publication removes a marker.
      if (op.reopen_archive) {
        delete thread._archive_operation; thread._archive_incarnation = op.reopen_archive.next_incarnation;
        for (const session of thread.sessions || []) if (Array.isArray(session.queue)) session.queue = [];
        for (const name of Object.keys(thread.queues || {})) thread.queues[name] = [];
      }
      await hub.save(thread);
    }
    await finishLinearPickup(hub, thread, op);
    delete thread.handoff_op; await hub.save(thread);
    await fs.unlink(path.join(hub.stateDir, 'handoffs', `${thread.id}.json`)).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    return { outcome: op.kind === 'create' ? 'created' : op.kind === 'advance' ? 'advanced' : 'undone', id: thread.id,
      ...(op.linear_pickup ? { claim_sha: op.claim_sha } : reimport ? { note: "Finished the earlier import; import this file again if it's newer" } : {}) };
  } catch (error) {
    if (error.raced) { hub.runningHandoffOps.delete(thread.id); return await throughArchive(hub, error.raced); }
    if (error.archiveRouted) throw error;
    if (thread.handoff_op) { thread.handoff_op.last_error = error.message; await hub.save(thread); }
    if (op.linear_pickup && error.kind) throw error;
    throw appError(409, error.message);
  } finally { hub.runningHandoffOps.delete(thread.id); }
}
// --- Archive: ownership of a handoff that was unfinished when the thread was archived -------------
const holding = (thread, message) => ({ code: 'handoff_unresolved', message, ...(thread.worktree ? { location: thread.worktree } : {}) });
// A cancelled-claim revoke entry for a claim that Archive now owns must never revoke it.
async function retireRevokes(hub, id, sha) {
  if (!sha) return;
  await revokeLock(hub, async () => {
    const entries = await revokes(hub);
    const keep = entries.filter((entry) => !(entry.thread_id === id && entry.sha === sha));
    if (keep.length !== entries.length) await writeRevokes(hub, keep);
  });
}
// Finishes a claim that landed without reopening: the ref and the carried metadata are recorded and the thread stays archived.
async function finishLandedArchived(hub, thread, op) {
  const branch = operationBranch(thread, op);
  try {
    if (!op.applied) {
      const inspect = await checked(hub, thread, 'inspect', { branch, head: op.claim_sha, ...(thread.slug ? { slug: thread.slug } : {}), ...(thread.worktree ? { worktree: thread.worktree } : {}) });
      if (inspect.worktree_exists) await admitted(hub, thread, op, 'fast-forward', { worktree: thread.worktree, branch, head: op.claim_sha }, { check: true, archive: true });
      else { thread.worktree = null; await hub.save(thread); await admitted(hub, thread, op, 'set-branch', { branch, sha: op.claim_sha }, { check: true, archive: true }); }
      await bindLinearPickup(hub, thread, op);
      await applyOperation(hub, thread, op, { archived: true });
      recordLinearPickup(thread, op, { archived: true });
      await clearAppliedExport(hub, thread, op);
      thread.checkout_sha = op.claim_sha; op.applied = true; op.last_error = null;
      await hub.save(thread);
    }
    await finishLinearPickup(hub, thread, op);
    // The landed claim does not settle any export attempt: their markers and staged bytes stay.
    delete thread.handoff_op;
    await hub.save(thread);
    await retireRevokes(hub, thread.id, op.claim_sha);
    await fs.unlink(path.join(hub.stateDir, 'handoffs', `${thread.id}.json`)).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    return [];
  } catch (error) {
    if (thread.handoff_op) { thread.handoff_op.last_error = error.message; await hub.save(thread).catch(() => {}); }
    return [holding(thread, `a landed handoff claim could not be recorded yet: ${error.message}`)];
  }
}
// Settles the unfinished operation of an archived thread on a fresh record. Returns the reasons it could not.
async function settleArchivedOp(hub, thread, { legacyDrained = true, ignoreRunning = false } = {}) {
  const op = thread.handoff_op;
  if (!op) return [];
  if (!ignoreRunning && hub.runningHandoffOps.has(thread.id)) return [holding(thread, 'an import or undo is still running')];
  if (legacyDrained === false) return [holding(thread, 'earlier Archive work is still finishing')];
  // Nothing has left for the remote: the claim closes and the record stays as local history.
  if (op.cancel_confirmed || !op.claim_sha || op.push_state === 'committed') return finishUnclaimedArchived(hub, thread, op);
  if (op.claim_landed) return finishLandedArchived(hub, thread, op);
  let state;
  try { state = await claimState(hub, thread, op); }
  catch (error) { return [holding(thread, `the handoff claim could not be checked yet: ${error.message}`)]; }
  if (state.result === 'landed') { op.claim_landed = true; await hub.save(thread); return finishLandedArchived(hub, thread, op); }
  // The tip alone proves nothing while an earlier claim push could still land.
  if (confirmedUnclaimed(state)) return finishUnclaimedArchived(hub, thread, op);
  return [holding(thread, 'a handoff claim may still land; the checkout is kept until it is known')];
}
async function finishUnclaimedArchived(hub, thread, op) {
  await releaseLinearPickup(hub, thread, op);
  delete thread.handoff_op; await hub.save(thread);
  await retireRevokes(hub, thread.id, op.claim_sha);
  return [];
}
const EXPORT_PENDING = 'an earlier handoff export did not report its result; the checkout and the saved export are kept while recovery is pending';
// The caller's Archive identity must still be the stored one; otherwise nothing here applies to it.
async function supersededBy(hub, thread) {
  const fence = thread._archive_operation;
  if (!fence) return null;
  const fresh = await hub.thread(thread.id);
  if (fresh._archive_operation?.operation_id === fence.operation_id && fresh._archive_operation?.incarnation === fence.incarnation) return null;
  return { resolved: false, local: false, reasons: [{ code: 'archive_superseded', message: "The thread's Archive changed; waiting for the current one" }] };
}
async function ownershipOf(hub, thread, opts) {
  const handoffs = require('./handoff.js');
  const stale = await supersededBy(hub, thread);
  if (stale) return stale;
  const fresh = await hub.thread(thread.id);
  const reasons = fresh.handoff_op ? await settleArchivedOp(hub, fresh, opts) : [];
  const current = reasons.length ? fresh : await hub.thread(thread.id);
  // A marker is retired only by its own export's definitive outcome. Surviving bytes alone never settle it.
  if (handoffs.hasUnresolvedExport(current)) reasons.push(holding(current, EXPORT_PENDING));
  const resolved = reasons.length === 0;
  return { resolved, local: resolved && !current.handed_off, reasons };
}
// What an Archive can say about handoff ownership without waiting for the thread lock, which a push holds across its whole call.
async function unlockedReasons(hub, id) {
  const handoffs = require('./handoff.js');
  const fresh = await hub.thread(id);
  if (hub.runningHandoffOps.has(id)) return [holding(fresh, 'an import or undo is still running')];
  if (hub.runningExports?.has(id)) return [holding(fresh, 'a handoff export is still running; the checkout is kept until its result is known')];
  // Markers are reported at once. An unfinished operation may still settle, which needs the lock; its markers are reported after.
  if (handoffs.hasUnresolvedExport(fresh) && !fresh.handoff_op) return [holding(fresh, EXPORT_PENDING)];
  return [];
}
// T2's release decision: whether this archived thread's ownership is settled, and whether it stayed here.
async function archiveOwnership(hub, thread, { legacyDrained = true, locked = false } = {}) {
  if (!locked) {
    const stale = await supersededBy(hub, thread);
    if (stale) return stale;
    const early = await unlockedReasons(hub, thread.id);
    if (early.length) return { resolved: false, local: false, reasons: early };
  }
  const result = locked ? await ownershipOf(hub, thread, { legacyDrained }) : await hub.withThread(thread.id, () => ownershipOf(hub, thread, { legacyDrained }));
  if (result.resolved) require('./handoff.js').announceResolved(hub, thread.id);
  return result;
}
// Whether an explicit reopen of this Archive may dispatch now. Returns the reason it may not, or null.
// Positive evidence only: the Archive's agents are stopped and its earlier work drained, no export can still own the
// checkout, and nothing retained shares this thread's checkout, branch or an unknown location.
function reopenBlock(thread, fence) {
  if (require('./handoff.js').hasUnresolvedExport(thread)) return 'This thread is archived and an earlier handoff export is still unresolved; its checkout is kept';
  if (fence.stopped !== true || fence.legacy_drained !== true || (thread.sessions || []).some((s) => s.live)) return 'This thread is archived and its agents are not confirmed stopped yet; try again after Archive finishes stopping them';
  if (fence.complete !== true && fence.released !== true) return 'This thread is archived and its checkout has not been settled yet; try again after Archive finishes';
  const own = thread.worktree ? path.resolve(thread.worktree) : null, branch = savedBranch(thread);
  const shares = (entry) => {
    const where = typeof entry === 'string' ? entry : entry?.worktree || entry?.path || entry?.location;
    if (typeof where !== 'string' || !where) return true;
    if (entry?.branch === branch) return true;
    if (!own) return false;
    const there = path.resolve(where);
    return there === own || own.startsWith(`${there}${path.sep}`) || there.startsWith(`${own}${path.sep}`);
  };
  const retainedWorktrees = Array.isArray(fence.worktrees) ? fence.worktrees.filter((entry) => entry?.removed !== true) : [];
  const retained = [...retainedWorktrees, ...(Array.isArray(fence.machine_attention) ? fence.machine_attention.filter((item) => item?.location || item?.worktree) : [])];
  if (retained.some(shares)) return 'This thread is archived and its retained checkout still needs attention; reopening waits until that is resolved';
  return null;
}
// A reopen of an Archive happens only on an explicit new import or undo, once ownership and custody are settled.
async function reopenGate(hub, thread) {
  const fence = thread._archive_operation;
  if (!fence) return null;
  if (require('./handoff.js').ownershipUnresolved(thread)) throw appError(409, 'This thread is archived and its earlier handoff is still being settled; try again after Archive finishes');
  const blocked = reopenBlock(thread, fence);
  if (blocked) throw appError(409, blocked);
  const reopen = { operation_id: fence.operation_id, incarnation: fence.incarnation, next_incarnation: crypto.randomUUID() };
  // Before any claim: the machine confirms this exact reopen can proceed.
  await reopenCheck(hub, thread, reopen);
  return reopen;
}
async function catchUp(hub, id) {
  try {
    const thread = await hub.thread(id);
    const coordinatorId = thread.package ? id : thread.package_of;
    if (!coordinatorId) return;
    await hub.withThread(coordinatorId, async () => {
      const coordinator = await hub.thread(coordinatorId).catch(error => { if (error.status === 404) return null; throw error; });
      if (coordinator?.package && !coordinator.handed_off) await require('./packages.js').recompute(hub, coordinator);
    });
  } catch { /* recompute runs again at the next member event */ }
}
async function runOperation(hub, id, { reimport = false } = {}) {
  const result = await hub.withThread(id, async () => runLocked(hub, await hub.thread(id), reimport));
  await catchUp(hub, id);
  const { claim_sha, ...publicResult } = result;
  if (claim_sha) await resumeLinearPickup(hub, id, claim_sha);
  else if (['created', 'advanced', 'undone'].includes(result.outcome)) await hub.restartLead(id).catch(() => {});
  return publicResult;
}
// The import route holds withThread across its decision and these helpers. The caller
// starts the lead after releasing that lock once the returned operation completed.
async function createLocked(hub, { file, machine, project, lessons, pickup }) {
  const id = file.thread.id, now = new Date().toISOString();
  const thread = { id, local_run_id: crypto.randomUUID(), title: file.thread.title, slug: file.thread.slug, machine, project, branch: file.branch, stub: false, context: '', depends_on_parent: false, waiting_on_parent: false, sessions: [], cards: [], asides: [], pinned: {}, queues: {}, sent: [], archived: false, project_tools: require('./threads.js').defaultProjectTools(), created_at: now, updated_at: now };
  if (file.gallery) { require('./gallery.js').mergeIncoming(structuredClone(thread), file.gallery); require('./handoff-groups.js').check(thread, file.gallery); }
  const repository = await firstPreclaim(hub, thread, file.head, undefined, pickup);
  checkPickupRepository(file, pickup, repository);
  if (lessons) await require('./settings.js').mergeIncoming(hub, lessons, { source: 'handoff', targetProject: project });
  thread.handoff_op = operation('create', file.head, file);
  thread.handoff_op.branch = savedBranch(thread);
  await saveImportOp(hub, thread, pickup);
  return runLocked(hub, thread, false, true);
}
async function advanceLocked(hub, thread, file, { lessons, targetProject, pickup } = {}) {
  if (pickup && (file.thread.id !== thread.id || !thread.handed_off)) throw appError(409, 'A return handoff must advance its original handed-off thread.');
  if (file.gallery) { require('./gallery.js').mergeIncoming(structuredClone(thread), file.gallery); require('./handoff-groups.js').check(thread, file.gallery); }
  const reopen = await reopenGate(hub, thread);
  const seen = {};
  const repository = await firstPreclaim(hub, thread, file.head, seen, pickup);
  checkPickupRepository(file, pickup, repository);
  if (lessons) await require('./settings.js').mergeIncoming(hub, lessons, { source: 'handoff', targetProject });
  thread.handoff_op = operation('advance', file.head, file);
  thread.handoff_op.branch = savedBranch(thread);
  // The machine's inspected local head, before the checkout moves; the recorded checkout is the fallback.
  thread.handoff_op.pre_advance_sha = seen.local_head || thread.checkout_sha || null;
  if (reopen) thread.handoff_op.reopen_archive = reopen;
  await saveImportOp(hub, thread, pickup);
  return runLocked(hub, thread, false, true);
}
function checkPickupRepository(file, pickup, repository) {
  if (file.version === 7 && !pickup) throw pickupRefusal('linear-access', 409, 'Linear handoff admission is unavailable.');
  if (pickup && file.repository !== repository) throw pickupRefusal('repository-mismatch', 422, 'The project repository changed since the handoff was admitted.');
}
async function saveImportOp(hub, thread, pickup) {
  if (!pickup) return hub.save(thread);
  const op = thread.handoff_op;
  op.linear_pickup = pickup;
  // The board checks collisions before saving the operation. If the board write fails
  // after that save, Retry can readmit the operation before there is any Git claim.
  await admitLinearPickup(hub, thread, op, () => hub.save(thread));
}
async function startCreate(hub, input) {
  const result = await hub.withThread(input.file.thread.id, () => createLocked(hub, { file: input.file, machine: input.machine, project: input.project }));
  await catchUp(hub, result.id); await hub.restartLead(result.id).catch(() => {}); return result;
}
async function startAdvance(hub, thread, file) {
  const result = await hub.withThread(thread.id, async () => advanceLocked(hub, await hub.thread(thread.id), file));
  await catchUp(hub, result.id); await hub.restartLead(result.id).catch(() => {}); return result;
}
async function undo(hub, id) {
  const target = await hub.thread(id);
  const result = await require('./settings.js').withProject(hub, target.machine, target.project, async () => {
    await require('./settings.js').projectAdmission(hub, target.machine, target.project);
    return hub.withThread(id, async () => {
    const thread = await hub.thread(id);
    if (thread.handoff_op) { if (thread.handoff_op.kind !== 'undo') throw appError(409, 'Retry the unfinished import first'); }
    else {
      if (!thread.handed_off) throw appError(409, 'This thread has not been handed off');
      const reopen = await reopenGate(hub, thread);
      const repository = await firstPreclaim(hub, thread, thread.handed_off.head);
      thread.handoff_op = operation('undo', thread.handed_off.head, null);
      thread.handoff_op.branch = savedBranch(thread);
      thread.handoff_op.repository = repository;
      if (reopen) thread.handoff_op.reopen_archive = reopen;
      await hub.save(thread);
      return runLocked(hub, thread, false, true);
    }
    return runLocked(hub, thread);
    });
  });
  await catchUp(hub, id);
  if (result.outcome !== 'archived') await hub.restartLead(id).catch(() => {}); return result;
}
async function cancel(hub, id) {
  return hub.withThread(id, async () => {
    let routed = false;
    const initial = await hub.thread(id);
    const op = initial.handoff_op;
    let state;
    if (op?.linear_pickup && !op.cancel_confirmed && op.push_state === 'sent' && !op.claim_landed && !await fencedByArchive(hub, id, op)) {
      state = await claimState(hub, initial, op);
    }
    // The fresh check and the local cancellation share one Archive admission, so an Archive cannot land between them.
    const done = await require('./handoff.js').admit(hub, id, async () => {
      const thread = await hub.thread(id), op = thread.handoff_op;
      if (!op) throw appError(409, 'No unfinished import or undo');
      if (await fencedByArchive(hub, id, op)) { routed = true; return null; }
      if (op.claim_landed) throw appError(409, 'The claim has already landed');
      if (op.linear_pickup && !op.cancel_confirmed && op.push_state === 'sent') {
        if (state?.result === 'landed') throw appError(409, 'The claim has already landed');
        if (!state || !confirmedUnclaimed(state)) throw appError(409, 'The earlier handoff claim is still settling.');
      }
      if (op.claim_sha && !op.linear_pickup) await revokeLock(hub, async () => {
        const entries = await revokes(hub);
        entries.push({ thread_id: id, project: thread.project, machine: thread.machine, repository: op.repository || null, branch: operationBranch(thread, op), parent: op.parent, sha: op.claim_sha, until: new Date(Date.now() + 86400000).toISOString() });
        await writeRevokes(hub, entries);
      });
      if (op.linear_pickup && !op.cancel_confirmed) {
        // Record the decision before releasing the separate board file.
        op.cancel_confirmed = true;
        await hub.save(thread);
      }
      await abandon(hub, thread); return { outcome: 'cancelled', id };
    });
    return routed ? throughArchive(hub, await hub.thread(id)) : done;
  });
}
async function sweepEntry(hub, target) {
  return hub.withThread(target.thread_id, () => revokeLock(hub, async () => {
    const entries = await revokes(hub), index = entries.findIndex((entry) => entry.thread_id === target.thread_id && entry.sha === target.sha);
    if (index < 0) return;
    const entry = entries[index];
    const thread = await hub.thread(entry.thread_id).catch((error) => { if (error.status === 404) return null; throw error; });
    // A claim Archive owns, or one already applied to this checkout, is never revoked.
    if (thread?.handoff_op?.claim_sha === entry.sha || thread?.checkout_sha === entry.sha || (entry.last_result !== 'failed' && Date.parse(entry.until) <= Date.now())) entries.splice(index, 1);
    else {
      let result;
      try { result = await hub.client.handoff(entry.machine, { action: 'claim-revoke', thread_id: entry.thread_id, project: entry.project, branch: savedBranch({ id: entry.thread_id, branch: entry.branch }), parent: entry.parent, sha: entry.sha }); }
      catch (error) { result = { result: 'waiting', error: error.message }; }
      if (result.result === 'gone') entries.splice(index, 1);
      else { entry.last_result = result.result; if (result.error) entry.error = result.error; else if (result.result === 'failed') entry.error = 'unknown error'; else delete entry.error; if (result.result === 'revoked') entry.until = new Date(Date.now() + 86400000).toISOString(); }
    }
    await writeRevokes(hub, entries);
  }));
}
async function sweep(hub) { for (const entry of await revokes(hub)) await sweepEntry(hub, entry); }
function startSweep(hub) {
  const run = () => {
    if (hub.closed || hub.handoffSweepPromise) return;
    const promise = sweep(hub).catch(() => {}).finally(() => { if (hub.handoffSweepPromise === promise) hub.handoffSweepPromise = null; });
    hub.handoffSweepPromise = promise;
  };
  run(); hub.handoffSweepTimer = setInterval(run, 600000); hub.handoffSweepTimer.unref();
}
async function dismiss(hub, target) {
  return hub.withThread(target.thread_id, () => revokeLock(hub, async () => {
    const entries = await revokes(hub); await writeRevokes(hub, entries.filter((entry) => !(entry.thread_id === target.thread_id && entry.sha === target.sha && entry.last_result === 'failed'))); return { ok: true };
  }));
}
module.exports = { pickupRefusal, repositoryCheckError, resumeLinearPickup, linearPickupResumed, archiveOwnership, settleArchivedOp, catchUp, operation, preclaim, claim, abandon, revokes, revokeLock, writeRevokes, request, checked, TAKING_BACK, runLocked, createLocked, advanceLocked, runOperation, startCreate, startAdvance, undo, cancel, sweepEntry, sweep, startSweep, dismiss };
