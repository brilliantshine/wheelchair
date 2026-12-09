'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { appError, atomicWrite } = require('./state.js');

const TAKING_BACK = 'An earlier cancelled import or undo is still being taken back; try again in a few minutes';
const revokePath = (hub) => path.join(hub.stateDir, 'revoke.json');
async function revokes(hub) {
  try { const value = JSON.parse(await fs.readFile(revokePath(hub), 'utf8')); return Array.isArray(value) ? value : []; } catch { return []; }
}
function revokeLock(hub, fn) { return hub.state.queued(revokePath(hub), fn); }
async function writeRevokes(hub, entries) { await atomicWrite(revokePath(hub), `${JSON.stringify(entries, null, 2)}\n`); }
function operation(kind, parent, file) {
  return { kind, export_slug: file?.thread?.slug || null, gallery: file?.gallery || null, repository: file?.repository || null, carried: file ? { stage: file.stage, exported_at: file.exported_at, history: file.history, pr_url: file.pr_url || null, verification: file.thread?.verification || null } : null, package_fields: file?.version === 4 ? { package: file.package || null, package_of: file.package_of || null } : null, parent, claim_sha: null, last_error: null, claim_landed: false, applied: false, started_at: new Date().toISOString() };
}
function request(hub, thread, action, fields = {}) {
  return hub.client.handoff(thread.machine, { action, thread_id: thread.id, project: thread.project, ...fields });
}
async function checked(hub, thread, action, fields) {
  const result = await request(hub, thread, action, fields);
  if (result.result === 'failed') throw new Error(result.error || `Couldn't ${action}`);
  return result;
}
async function preclaim(hub, thread, parent, seen = {}) {
  if (require('./live-restart.js').isPending(thread)) throw new Error('A lead restart is in progress');
  const deliveryBlock = require('./lead-input.js').handoffBlockReason(thread);
  if (deliveryBlock) throw new Error(deliveryBlock);
  const branch = `wc/${thread.id}`;
  const inspect = await checked(hub, thread, 'inspect', { branch, head: parent, ...(thread.slug ? { slug: thread.slug } : {}), ...(thread.worktree ? { worktree: thread.worktree } : {}) });
  seen.local_head = /^[0-9a-f]{40}$/.test(inspect.local_head || '') ? inspect.local_head : null;
  if (inspect.worktree_exists) {
    const status = await checked(hub, thread, 'status', { worktree: thread.worktree, ...(thread.slug ? { slug: thread.slug } : {}) });
    if (status.branch !== branch) throw new Error("The thread here isn't on its branch");
    if (status.dirty) throw new Error('The thread here has uncommitted changes');
    if (!['same', 'ahead'].includes(inspect.relation)) throw new Error("The thread here has commits that aren't in the file");
  } else {
    const known = await checked(hub, thread, 'known', { head: parent });
    if (known.checked_out?.length) throw new Error(`Branch ${branch} is checked out in ${known.checked_out[0]}; switch away from it, then try again`);
    if (known.local_branch && !known.local_ancestor) throw new Error(`This project already has a branch ${branch} that differs from the file; delete it if you don't need it, then try again`);
  }
  return inspect.repository || null;
}
async function firstPreclaim(hub, thread, parent, seen) {
  try { return await preclaim(hub, thread, parent, seen); }
  catch (error) { throw appError(409, error.message); }
}
async function abandon(hub, thread) {
  if (thread.handoff_op.kind === 'create') { await hub.state.deleteThread(thread.id); delete thread.handoff_op; }
  else { delete thread.handoff_op; await hub.save(thread); }
}
async function claim(hub, thread, reimport, prechecked = false) {
  const op = thread.handoff_op;
  if (!prechecked) {
    const repository = await preclaim(hub, thread, op.parent);
    if (!op.repository && repository) { op.repository = repository; await hub.save(thread); }
  }
  if (!op.claim_sha) {
    const message = `handoff: ${op.kind === 'undo' ? 'taken back' : 'picked up'} ${new Date().toISOString()} ${crypto.randomBytes(4).toString('hex')}`;
    const result = await checked(hub, thread, 'claim-commit', { parent: op.parent, message });
    op.claim_sha = result.sha; await hub.save(thread);
  }
  let result;
  try { result = await request(hub, thread, 'claim-push', { branch: `wc/${thread.id}`, parent: op.parent, sha: op.claim_sha }); }
  catch (error) { result = { result: 'unknown', error: error.message }; }
  if (result.result === 'landed') { op.claim_landed = true; op.last_error = null; await hub.save(thread); return; }
  if (result.result === 'moved') {
    const own = (await revokes(hub)).find((entry) => entry.thread_id === thread.id && entry.sha === result.remote_tip);
    if (own) { setImmediate(() => sweepEntry(hub, own).catch(() => {})); throw new Error(TAKING_BACK); }
    const text = op.kind === 'undo' ? `This was picked up elsewhere on ${result.picked_up_at}; import a newer file to continue here` : `This was already picked up elsewhere on ${result.picked_up_at}; ${reimport ? 'import that file again' : 'export again from wherever it is now'}`;
    await abandon(hub, thread); throw appError(409, text);
  }
  throw new Error(`Couldn't update the branch on GitHub: ${result.error || 'unknown error'}`);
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
async function runLocked(hub, thread, reimport = false, prechecked = false) {
  const op = thread.handoff_op;
  if (!op) throw appError(409, 'No unfinished import or undo');
  hub.runningHandoffOps.add(thread.id);
  try {
    await revokeLock(hub, async () => {
      const entries = await revokes(hub);
      const keep = entries.filter((entry) => !(entry.thread_id === thread.id && entry.sha === op.claim_sha));
      if (keep.length !== entries.length) await writeRevokes(hub, keep);
    });
    if (!op.claim_landed) await claim(hub, thread, reimport, prechecked);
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
      const branch = `wc/${thread.id}`;
      const inspect = await checked(hub, thread, 'inspect', { branch, head: op.claim_sha, ...(thread.slug ? { slug: thread.slug } : {}), ...(thread.worktree ? { worktree: thread.worktree } : {}) });
      if (inspect.worktree_exists) await checked(hub, thread, 'fast-forward', { worktree: thread.worktree, branch, head: op.claim_sha });
      else { thread.worktree = null; await hub.save(thread); await checked(hub, thread, 'set-branch', { branch, sha: op.claim_sha }); }
      await checked(hub, thread, 'reopen');
      if (op.carried) { thread.imported = { at: op.started_at, ...op.carried }; thread.verification = op.carried.verification || null; }
      if (op.package_fields) {
        for (const key of ['package', 'package_of', 'package_item', 'package_of_info']) delete thread[key];
        if (op.package_fields.package) thread.package = { ...op.package_fields.package, repository: op.repository };
        const link = op.package_fields.package_of;
        if (link) { thread.package_of = link.id; thread.package_item = link.item; thread.package_of_info = { title: link.title, item_title: link.item_title, scope: link.scope }; }
      }
      if (op.kind === 'advance') {
        require('./peer-log.js').dropHeld(thread);
        const gallery = require('./gallery.js');
        const members = new Set((thread.gallery?.versions || []).flatMap(v => v.members));
        const trusted = require('./handoff-groups.js').trustedCardIds(thread, op.gallery?.groups);
        for (const card of thread.cards || []) if (!gallery.isMockupCard(card) && !members.has(card.id) && !trusted.has(card.id)) require('./cards.js').retractCard(card, 'import', 'Replaced by an import');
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
      await recoverLegacy(hub, thread, op);
      if (op.kind === 'create' || op.kind === 'advance') {
        const anchor = require('./gallery.js').view(thread)?.anchor;
        const card = (thread.cards || []).find(c => c.id === anchor);
        if (card && card.at < op.started_at) card.gallery_at = op.started_at;
      }
      thread.handed_off = null; thread.archived = false; delete thread.archived_at; thread.checkout_sha = op.claim_sha; op.applied = true; op.last_error = null;
      await hub.save(thread);
    }
    delete thread.handoff_op; await hub.save(thread);
    await fs.unlink(path.join(hub.stateDir, 'handoffs', `${thread.id}.json`)).catch((error) => { if (error.code !== 'ENOENT') throw error; });
    return { outcome: op.kind === 'create' ? 'created' : op.kind === 'advance' ? 'advanced' : 'undone', id: thread.id, ...(reimport ? { note: "Finished the earlier import; import this file again if it's newer" } : {}) };
  } catch (error) {
    if (thread.handoff_op) { thread.handoff_op.last_error = error.message; await hub.save(thread); }
    throw appError(409, error.message);
  } finally { hub.runningHandoffOps.delete(thread.id); }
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
  await hub.restartLead(id).catch(() => {});
  return result;
}
// The import route holds withThread across its decision and these helpers. The caller
// starts the lead after releasing that lock once the returned operation completed.
async function createLocked(hub, { file, machine, project, lessons }) {
  const id = file.thread.id, now = new Date().toISOString();
  const thread = { id, local_run_id: crypto.randomUUID(), title: file.thread.title, slug: file.thread.slug, machine, project, branch: `wc/${id}`, stub: false, context: '', depends_on_parent: false, waiting_on_parent: false, sessions: [], cards: [], asides: [], pinned: {}, queues: {}, sent: [], archived: false, project_tools: require('./threads.js').defaultProjectTools(), created_at: now, updated_at: now };
  if (file.gallery) { require('./gallery.js').mergeIncoming(structuredClone(thread), file.gallery); require('./handoff-groups.js').check(thread, file.gallery.groups); }
  await firstPreclaim(hub, thread, file.head);
  if (lessons) await require('./settings.js').mergeIncoming(hub, lessons, { source: 'handoff', targetProject: project });
  thread.handoff_op = operation('create', file.head, file);
  await hub.save(thread);
  return runLocked(hub, thread, false, true);
}
async function advanceLocked(hub, thread, file, { lessons, targetProject } = {}) {
  if (file.gallery) { require('./gallery.js').mergeIncoming(structuredClone(thread), file.gallery); require('./handoff-groups.js').check(thread, file.gallery.groups); }
  const seen = {};
  await firstPreclaim(hub, thread, file.head, seen);
  if (lessons) await require('./settings.js').mergeIncoming(hub, lessons, { source: 'handoff', targetProject });
  thread.handoff_op = operation('advance', file.head, file);
  // The machine's inspected local head, before the checkout moves; the recorded checkout is the fallback.
  thread.handoff_op.pre_advance_sha = seen.local_head || thread.checkout_sha || null;
  await hub.save(thread);
  return runLocked(hub, thread, false, true);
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
      const repository = await firstPreclaim(hub, thread, thread.handed_off.head);
      thread.handoff_op = operation('undo', thread.handed_off.head, null);
      thread.handoff_op.repository = repository; await hub.save(thread);
      return runLocked(hub, thread, false, true);
    }
    return runLocked(hub, thread);
    });
  });
  await catchUp(hub, id);
  await hub.restartLead(id).catch(() => {}); return result;
}
async function cancel(hub, id) {
  return hub.withThread(id, async () => {
    const thread = await hub.thread(id), op = thread.handoff_op;
    if (!op) throw appError(409, 'No unfinished import or undo');
    if (op.claim_landed) throw appError(409, 'The claim has already landed');
    if (op.claim_sha) await revokeLock(hub, async () => {
      const entries = await revokes(hub);
      entries.push({ thread_id: id, project: thread.project, machine: thread.machine, repository: op.repository || null, branch: `wc/${id}`, parent: op.parent, sha: op.claim_sha, until: new Date(Date.now() + 86400000).toISOString() });
      await writeRevokes(hub, entries);
    });
    await abandon(hub, thread); return { outcome: 'cancelled', id };
  });
}
async function sweepEntry(hub, target) {
  return hub.withThread(target.thread_id, () => revokeLock(hub, async () => {
    const entries = await revokes(hub), index = entries.findIndex((entry) => entry.thread_id === target.thread_id && entry.sha === target.sha);
    if (index < 0) return;
    const entry = entries[index];
    const thread = await hub.thread(entry.thread_id).catch((error) => { if (error.status === 404) return null; throw error; });
    if (thread?.handoff_op?.claim_sha === entry.sha || (entry.last_result !== 'failed' && Date.parse(entry.until) <= Date.now())) entries.splice(index, 1);
    else {
      let result;
      try { result = await hub.client.handoff(entry.machine, { action: 'claim-revoke', thread_id: entry.thread_id, project: entry.project, branch: entry.branch, parent: entry.parent, sha: entry.sha }); }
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
module.exports = { catchUp, operation, preclaim, claim, abandon, revokes, revokeLock, writeRevokes, request, checked, TAKING_BACK, runLocked, createLocked, advanceLocked, runOperation, startCreate, startAdvance, undo, cancel, sweepEntry, sweep, startSweep, dismiss };
