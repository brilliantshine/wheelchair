'use strict';

// Restart inspection must never infer native exit from an absent pane. A
// durable retirement blocks another start even while the original CLI exits.
async function restart(service, name, action, thread, attempt, publicSession) {
  const owners = service.nativeOwners;
  const owner = owners.owners.get(name);
  const session = service.sessions[name];
  // A crash between spawning the runner and publishing the session can
  // leave only its private owner record. Require the same attempt there.
  if (!owner || owner.thread !== thread) return { state: 'unknown' };
  if (session) {
    if (!owners.matches(owner, session) || session.role !== 'lead'
        || (attempt && session.restart_attempt !== attempt)) return { state: 'unknown' };
  } else if (owner.role !== 'lead' || (attempt && owner.restartAttempt !== attempt)) {
    return { state: 'unknown' };
  }
  if (!session && action !== 'inspect') service.cancelledStarts.add(name);
  if (action === 'retire') {
    const key = service.retireKey(name, thread, attempt);
    if (!service.retiredRestarts.has(key)) service.retiredRestarts.set(key, {
      name, thread_id: thread, restart_attempt: attempt, retired_at: new Date().toISOString(),
    });
    await service.ensureRetiredPersisted(key);
  }
  if (!session && service.startingNames.has(name)) return { state: 'starting' };
  if (action !== 'inspect' && !await owners.stop(owner.launch)) return { state: 'unknown' };
  const status = await owners.inspect(owner.launch);
  const retired = attempt && service.isDurablyRetired(name, thread, attempt);
  if (status.process === 'stopped') {
    if (!session) return { state: retired ? 'retired' : 'stopped' };
    if (action !== 'inspect' && session.status !== 'stopped') {
      await service.finalizeConfirmedStop(session, { retired: Boolean(retired), lockHeld: true });
    }
    return retired ? { state: 'retired' } : { state: 'stopped', session: publicSession(session) };
  }
  if (status.process !== 'running') return { state: 'unknown' };
  if (session?.native_initial_pending && session.status === 'ready') return { state: 'starting' };
  if (!session || retired || session.status === 'stopped') return { state: 'running' };
  return { state: 'running', session: publicSession(session) };
}

function idle(state) {
  return state.process === 'running' && ['idle', 'settled'].includes(state.work)
    && !state.turn && !state.pending && !state.commands && !state.permissions?.length;
}

module.exports = { restart, idle };
