'use strict';

const { appError } = require('./state.js');
const { checkProject } = require('./threads.js');
const { validateHandoffFile, quietReason } = require('./handoff.js');
const ops = require('./handoff-ops.js');
const { createHash } = require('node:crypto');
const { pickupRefusal, repositoryCheckError } = ops;
const { savedBranch, branchField } = require('./branch-name.js');

async function prepareLinearPickup(hub, file, bytes, machine, project, thread) {
  if (file.version !== 7) return null;
  const item = await hub.linearBoard.project({ machine, project });
  if (thread && (await hub.linearBoard.project({ machine: thread.machine, project: thread.project })).key !== item.key) {
    throw pickupRefusal('repository-mismatch', 422, 'Select the project that holds this handed-off thread.');
  }
  return { ...file.linear, board_key: item.key, digest: createHash('sha256').update(bytes).digest('hex') };
}

async function importHandoff(hub, bytes, machine, project) {
  if (!project) throw appError(400, 'project is required');
  const checked = await checkProject(hub, machine, project);
  if (!checked.ok) throw appError(400, `${checked.path || project} ${checked.reason || 'is not usable'} on ${machine}`);
  project = checked.path;
  const validation = validateHandoffFile(bytes);
  if (!validation.ok) throw appError(422, `This isn't a handoff file wheelchair can read: ${validation.what}`);
  const id = validation.file.thread.id;
  let revoke;
  let result;
  try {
    result = await require('./settings.js').withProject(hub, machine, project, async () => {
      await require('./settings.js').projectAdmission(hub, machine, project);
      return hub.withThread(id, async () => {
      const lockedValidation = validateHandoffFile(bytes);
      if (!lockedValidation.ok || lockedValidation.file.thread.id !== id) throw appError(422, `This isn't a handoff file wheelchair can read: ${lockedValidation.what || 'the thread ID changed'}`);
      const { file } = lockedValidation;
      let thread;
      try { thread = await hub.thread(id); } catch (error) { if (error.status !== 404) throw error; }
      if (thread) await require('./settings.js').projectAdmission(hub, thread.machine, thread.project);
      const pickup = await prepareLinearPickup(hub, file, bytes, machine, project, thread);
      if (pickup && thread?._linear_handoff_pickup?.digest === pickup.digest && !thread.handoff_op) {
        return { outcome: 'opened', id, claim_sha: thread._linear_handoff_pickup.claim_sha };
      }
      const prefix = thread && (thread.machine !== machine || thread.project !== project) ? `This thread lives on ${thread.machine}, ${thread.project}` : '';
      const note = (value) => [prefix, value].filter(Boolean).join(' ');
      if (thread?.handoff_op) {
        const pending = thread.handoff_op.linear_pickup;
        if ((pickup || pending) && (!pickup || pickup.digest !== pending?.digest)) {
          throw appError(409, 'Finish the earlier handoff operation before importing this file.');
        }
        if (thread.handoff_op.kind === 'undo') return { outcome: 'opened', id, note: note("An undo of this thread didn't finish; press Retry on it, then import this file again") };
        const kind = thread.handoff_op.kind;
        const saved = await ops.runLocked(hub, thread, true);
        if (kind === 'create') await hub.state.addProject(thread.project);
        saved.note = note(saved.note); return saved;
      }
      if (pickup && thread && !thread.handed_off) throw appError(409, 'This thread already has active work here.');
      if (thread && file.branch !== savedBranch(thread)) throw appError(409, 'The file branch does not match the branch saved for this thread');
      const targetMachine = thread?.machine || machine, targetProject = thread?.project || project;
      const call = (action, extra = {}) => hub.client.handoff(targetMachine, { action, thread_id: id, project: targetProject, ...extra });
      const inspect = await call('inspect', { branch: file.branch, head: file.head, ...(file.thread.slug ? { slug: file.thread.slug } : {}), ...(thread?.worktree ? { worktree: thread.worktree } : {}), ...(thread?.handed_off?.head ? { fallback_head: thread.handed_off.head } : {}) })
        .catch(error => { throw repositoryCheckError(error, pickup); });
      if (inspect.result === 'failed') throw repositoryCheckError(appError(409, inspect.error), pickup);
      const mismatch = (status, message) => pickup ? pickupRefusal('repository-mismatch', status, message) : appError(status, message);
      if (!inspect.repository) throw mismatch(422, "That project's origin isn't on GitHub");
      if (inspect.repository !== file.repository) throw mismatch(422, `This file is for ${file.repository}, but that project is ${inspect.repository}`);
      if (!inspect.remote_has_branch || !inspect.remote_contains_head) throw mismatch(409, "The branch on GitHub doesn't have the exported work");
      const stageOk = file.stage === 'package' ? true : file.stage === 'idea-confirmed' ? inspect.idea_status === 'confirmed' && inspect.map_committed && [null, 'planning'].includes(inspect.plan_status) : inspect.plan_status === file.stage;
      if (!stageOk) throw appError(422, `The file says ${file.stage}, but the branch doesn't`);
      const own = (await ops.revokes(hub)).find((entry) => entry.thread_id === id && entry.sha === inspect.remote_tip);
      if (!thread) {
        const known = await call('known', { head: file.head, ...branchField({ id, branch: file.branch }) });
        if (known.result === 'failed') throw appError(409, known.error);
        if (known.known) throw appError(409, 'This machine already has this thread from another wheelchair app; import it on another machine');
        if (known.checked_out?.length) throw appError(409, `Branch ${file.branch} is checked out in ${known.checked_out[0]}; switch away from it, then import again`);
        if (known.local_branch && !known.local_ancestor) throw appError(409, `This project already has a branch ${file.branch} that differs from the file; delete it if you don't need it, then import again`);
      } else if (inspect.relation !== 'ahead') {
        if (pickup) throw appError(409, 'Only a newer handoff can advance this handed-off thread.');
        let message = inspect.relation === null ? 'This thread here has no checkout to compare with, so nothing was changed.' : inspect.relation === 'behind' ? 'This file is older than the thread here' : inspect.relation === 'diverged' ? 'This thread and the file have each moved on separately, so nothing was changed. Bring the branches together yourself, then import again.' : 'You already have this thread here';
        if (inspect.relation === 'same') {
          if (own) message += ' An earlier cancelled import or undo is still being taken back; try again in a few minutes.';
          else if (thread.handed_off && inspect.remote_tip === thread.handed_off.head) message += " It's handed off: press Undo on it to carry on here.";
        }
        return { outcome: 'opened', id, note: note(message) };
      }
      if (inspect.remote_tip !== file.head) {
        if (own) { revoke = own; throw appError(409, ops.TAKING_BACK); }
        throw appError(409, `This was already picked up elsewhere on ${inspect.picked_up_at}; export again from wherever it is now`);
      }
      if (thread) {
        if (quietReason(hub, thread)) throw appError(409, 'The thread here is busy');
        const advanced = await ops.advanceLocked(hub, thread, file, { lessons: file.lessons?.map((item) => item && typeof item === 'object' && !Array.isArray(item) ? { ...item, thread: id } : item), targetProject, pickup });
        if (prefix) advanced.note = prefix;
        return advanced;
      }
      const created = await ops.createLocked(hub, { file, machine, project, lessons: file.lessons?.map((item) => item && typeof item === 'object' && !Array.isArray(item) ? { ...item, thread: id } : item), pickup });
      await hub.state.addProject(project);
      return created;
      });
    });
  } finally {
    if (revoke) setImmediate(() => ops.sweepEntry(hub, revoke).catch(() => {}));
  }
  if (['created', 'advanced'].includes(result.outcome)) {
    await ops.catchUp(hub, id);
    if (!result.claim_sha) await hub.restartLead(id).catch(() => {});
  }
  if (result.claim_sha) await ops.resumeLinearPickup(hub, id, result.claim_sha);
  return result;
}
async function sendImport(hub, response, bytes, url, send) {
  try {
    const { claim_sha, ...body } = await hub.importHandoff(bytes, url.searchParams.get('machine') || 'hub', url.searchParams.get('project'));
    return send(response, 200, body);
  } catch (error) {
    if (error.code !== 'linear-workspace-required') throw error;
    return send(response, error.status, { code: error.code, detail: error.message });
  }
}

module.exports = { importHandoff, prepareLinearPickup, sendImport };
