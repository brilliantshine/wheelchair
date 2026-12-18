'use strict';

const { digest } = require('./journal');

// An admission record cannot be reused for another approval, reporter,
// checkout or caller. The original runner must echo the same binding.
function binding(session) {
  if (!session?.comparison_instance || !session.session_instance || !session.comparison_build) return null;
  return digest([session.comparison_instance, session.session_instance, session.pane_generation,
    session.thread_id, session.name, session.role, session.cli, session.account, session.worktree,
    session.attempt_id, session.dispatch_attempt_id, session.started_by, session.started_by_instance,
    session.comparison_build, session.comparison_report,
    ...(session.multi_repo ? [session.multi_repo, Object.fromEntries(Object.entries(session.repos || {})
      .map(([alias, { worktree_removed, ...member }]) => [alias, member])), session.primary_worktree] : []),
    ...(session.comparison_capture_grant || session.comparison_capture_sources
      ? [session.comparison_capture_grant, session.comparison_capture_sources] : []),
    ...(session.native_plan ? [session.native_plan, session.branch] : []),
    ...(session.native_edit_base ? [session.native_edit_base, session.native_edit_project, session.branch] : []),
    ...(session.native_merge_branch ? [session.native_merge_branch, session.branch] : []),
    ...(session.recovery_replaces ? [session.recovery_replaces] : [])]);
}

async function cancelStart(service, session) {
  if (session.comparison_launch !== 'starting' || service.sessions[session.name] !== session) return;
  // Preserve the cancellation even when the runner socket is unavailable.
  session.status = 'stopping';
  await service.persistSessions();
  const owners = service.nativeOwners;
  const owner = owners.owners.get(session.name);
  if (owners.matches(owner, session) && await owners.stop(owner.launch)
      && service.sessions[session.name] === session && owners.matches(owner, session)) {
    session.comparison_launch = 'cancelled';
    await service.finalizeConfirmedStop(session);
  }
}

async function recoverRole(service, session) {
  const owners = service.nativeOwners;
  const owner = owners.owners.get(session.name);
  const pending = () => owner?.buildBinding ? session.comparison_launch === 'starting'
    : !session.comparison_launch && session.native_initial_pending === true;
  if (!pending() || !owners.matches(owner, session) || session.status !== 'ready'
      || service.startingNames.has(session.name)) return false;
  const id = 'role-' + session.session_instance;
  const result = await require('./lead').receipt(owners, owner, id);
  if (result.disposition !== 'accepted') return false;
  return service.withSessionLock(session.name, async () => {
    if (service.sessions[session.name] !== session || !owners.matches(owner, session)
        || session.status !== 'ready' || !pending() || service.startingNames.has(session.name)
        || service.cancelledStarts.has(session.name) || service.archiveFenced(session.thread_id)) return false;
    session.native_initial = { submit_id: id, turn_id: result.turn_id };
    if (owner.buildBinding) service.confirmComparisonLaunch(session);
    delete session.native_initial_pending;
    await service.persistSessions();
    return true;
  });
}

// Report recovery uses only the accepted role turn of this exact launch.
// A dead socket is not an outcome and later turns cannot fill this slot.
function verifierReport(service, session) {
  const pending = { state: 'pending' };
  const owners = service.nativeOwners;
  const owner = owners.owners.get(session.name);
  if (session.role !== 'verifier' || !owner?.buildBinding || !owners.matches(owner, session)
      || service.sessions[session.name] !== session || session.comparison_launch !== 'started'
      || session.native_initial?.submit_id !== 'role-' + session.session_instance) return pending;
  try {
    const saved = owners.saved(owner);
    const receipt = saved.receipts.get(session.native_initial.submit_id);
    if (receipt?.outcome !== 'accepted' || receipt.turn !== session.native_initial.turn_id) return pending;
    const event = saved.events.find(row => row.type === 'settled' && row.turn === receipt.turn);
    if (!event && saved.process !== 'stopped') return pending;
    if (event?.status === 'completed' && event.report) {
      const text = require('./report').read(owner, event).trim();
      if (text && Buffer.byteLength(text) <= 128 * 1024)
        return { state: 'found', text, event_id: require('./lead').deliveryId(owner, event) };
    }
    return { state: 'unresolved', reason: 'No usable final report for the original verifier turn.' };
  } catch {
    return pending;
  }
}

async function alive(service, session) {
  const owners = service.nativeOwners;
  const owner = owners?.owners.get(session.name);
  const expected = binding(session);
  if (!expected || owner?.buildBinding !== expected || !owners.matches(owner, session) || owner.stopped) return false;
  const state = await owners.inspect(owner.launch);
  return state.process === 'running' && state.buildBinding === expected
    && service.sessions[session.name] === session && owners.matches(owner, session) && !owner.stopped
    && binding(session) === expected && session.status === 'ready' && session.comparison_launch === 'started'
    && !session.archived_pending && !session.stopped_at;
}

module.exports = { binding, alive, recoverRole, cancelStart, verifierReport };
