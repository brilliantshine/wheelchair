'use strict';

const { isDeepStrictEqual } = require('node:util');
const { gatePath, readGate, claimGate } = require('./verifier-launch-gate');

// The caller supplies the existing machine locks and durable session writer. These
// operations do not authorize a stop, launch or retirement on their own.
function createVerifierReplacement({ sessions, stateDir, persistSessions, withThreadLock, withSessionLock }) {
  const fail = () => { throw Object.assign(new Error('verifier recovery identity mismatch'), { status: 409 }); };
  const keys = ['run_id', 'approval_id', 'role', 'reporter', 'attempt_id', 'started_by', 'revision', 'round_id', 'slot', 'pass'];
  function lookup(threadId, binding, instance, pane) {
    if (!threadId || !binding || Object.keys(binding).length !== keys.length || keys.some(k => !Object.hasOwn(binding, k))) fail();
    const s = sessions[binding.reporter], b = s?.comparison_build, r = s?.comparison_report;
    if (!s || s.thread_id !== threadId || s.role !== 'verifier' || binding.role !== 'verifier'
      || !s.session_instance || !s.comparison_instance || !instance || !pane
      || s.session_instance !== instance || s.comparison_instance !== pane
      || b?.run_id !== binding.run_id || b?.approval_id !== binding.approval_id
      || s.attempt_id !== binding.attempt_id || s.started_by !== binding.started_by
      || r?.round_id !== binding.round_id || r?.slot !== binding.slot || r?.pass !== binding.pass
      || !isDeepStrictEqual(r?.revision, binding.revision)) fail();
    return s;
  }
  async function locked(identity, fn) {
    return withThreadLock(identity.thread_id, () => withSessionLock(identity.binding.reporter, async () => {
      const s = lookup(identity.thread_id, identity.binding, identity.instance, identity.pane);
      return fn(s);
    }));
  }
  function state(s) {
    return s.verifier_replacement || null;
  }
  async function save(s, patch) {
    const previous = state(s);
    s.verifier_replacement = { ...previous, ...patch };
    try { await persistSessions(); } catch (error) { s.verifier_replacement = previous; throw error; }
    return s.verifier_replacement;
  }
  return {
    // Prepare and persist the saved identity before handing the path to the launcher.
    prepare(identity) { return locked(identity, async s => {
      if (state(s)) return state(s).launch;
      await save(s, { launch: 'prepared', stop: null });
      return 'prepared';
    }); },
    enter(identity) { return locked(identity, async s => {
      if (state(s)?.launch !== 'prepared' || readGate(gatePath(stateDir, s))) fail();
      await save(s, { launch: 'starting' });
      return 'starting';
    }); },
    // Gate admission is written by the native runner or terminal launcher.
    receipt(identity) { return locked(identity, async s => {
      const saved = state(s);
      if (!saved) return 'unknown';
      const gate = readGate(gatePath(stateDir, s));
      if (gate === 'admitted') return 'started';
      if (gate === 'retired') return saved.launch === 'refused' ? 'refused' : 'retired';
      return saved.launch;
    }); },
    // The same immutable claim races the runner, including after a service restart.
    retire(identity) { return locked(identity, async s => {
      if (!state(s)) fail();
      const gate = claimGate(gatePath(stateDir, s), 'retired');
      if (gate.state === 'admitted') return 'started';
      if (state(s).launch !== 'retired' && state(s).launch !== 'refused') await save(s, { launch: 'retired' });
      return state(s).launch;
    }); },
    refuse(identity) { return locked(identity, async s => {
      if (!state(s) || !['prepared', 'refused'].includes(state(s).launch)) fail();
      const gate = claimGate(gatePath(stateDir, s), 'retired');
      if (gate.state === 'admitted') return 'started';
      if (state(s).launch !== 'refused') await save(s, { launch: 'refused' });
      return 'refused';
    }); },
    // Only the authorized stop path records evidence. A pre-kill exact marker and
    // post-kill absence must both be freshly observed; no deferred runner may remain.
    recordStop(identity, { authorizedStop, exactPaneLiveBeforeKill, listingAfterKill, exactPaneLiveAfterKill, dispatchQuiesced } = {}) { return locked(identity, async s => {
      if (state(s)?.stop === 'confirmed') return 'stopped';
      if (!state(s) || authorizedStop !== true || exactPaneLiveBeforeKill !== true || listingAfterKill !== 'ok'
        || exactPaneLiveAfterKill !== false || dispatchQuiesced !== true) return 'pending';
      await save(s, { stop: 'confirmed' });
      return 'stopped';
    }); },
    // Querying never creates stop evidence.
    stopStatus(identity) { return locked(identity, async s => state(s)?.stop === 'confirmed' ? 'stopped' : 'pending'); },

  };
}

module.exports = { createVerifierReplacement };
