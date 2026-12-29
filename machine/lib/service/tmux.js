'use strict';
const { command } = require('./run-command');
const connectors = require('../../../connectors');
const { scrubOutput } = require('../../../connectors/common');
const { safeName } = require('./values');
const { adapters } = require('./adapters');
const { isSessionEnrolled } = require('../lead-terminal');
const { hasActiveManagedState, invalidateManagedTurn } = require('../managed-turns');

class TmuxMethods {
  // The names of the running tmux sessions, or null when tmux could not be asked. "No server" is
  // a real empty answer; any other failure is unknown, and must not read as "every session ended".
  liveTmux() {
    const ls = this.tmux(['list-sessions', '-F', '#S']);
    if (ls.ok) return new Set(ls.stdout.trim().split('\n').filter(Boolean));
    if (/no server running|error connecting to .*\(No such file or directory\)/.test(ls.stderr)) return new Set();
    this.log(`tmux list-sessions failed: ${ls.stderr.trim() || `exit ${ls.status}`}`);
    return null;
  }
  isAgentLive(session, live = undefined) {
    if (!session || session.ended_at || ['ended', 'stopped', 'failed'].includes(session.status)) return false;
    if (session.transport === 'native') {
      const owner = this.nativeOwners?.owners.get(session.name);
      if (!this.nativeOwners?.matches(owner, session) || owner.stopped) return false;
      try { if (this.nativeOwners.saved(owner).process === 'stopped') return false; } catch {}
      return true;
    }
    const set = live === undefined ? this.liveTmux() : live;
    return set === null ? null : set.has(session.name);
  }
  liveNativeNames() {
    const names = new Set();
    for (const session of Object.values(this.sessions || {})) {
      if (session?.transport === 'native' && this.isAgentLive(session) === true) names.add(session.name);
    }
    return names;
  }
  heldNativeNames() {
    if (this.nativeOwners?.invalid?.size) return null;
    const names = this.liveNativeNames();
    for (const [name, owner] of this.nativeOwners?.owners || []) {
      try { if (this.nativeOwners.saved(owner).process === 'stopped') continue; } catch {}
      names.add(name);
    }
    return names;
  }
  tmux(args, { person = false, ...options } = {}) {
    const input = args[0] === 'send-keys' || args[0] === 'paste-buffer';
    const target = input ? args.indexOf('-t') : -1;
    const name = target < 0 ? null : String(args[target + 1]).replace(/^=/, '').replace(/:.*$/, '');
    const session = name && (this.sessions[name] || this.startingMeta?.get(name));
    if (session?.transport === 'native' || (name && this.nativeOwners?.reserved(name))) {
      return { ok: false, status: 409, stdout: '', stderr: 'native session has no terminal' };
    }
    // The confirmed fence and the terminal write are both synchronous. Detached
    // login panes have no managed thread and keep their own input path.
    if (session && this.archiveFenced(session.thread_id)) {
      return { ok: false, status: 409, stdout: '', stderr: 'thread is archiving' };
    }
    const current = input && this.sessions[name];
    const generation = current?.pane_generation;
    const isCurrent = () => this.sessions[name] === current && current.pane_generation === generation
      && current.status === 'ready' && !current.end_reason;
    const readPane = () => {
      try { return this.pane(name, false, 0, args[target + 1]); } catch { return null; }
    };
    if (current && isCurrent() && !person) this.activity?.beforeWrite?.(current, readPane);
    const result = command('tmux', args, options);
    if (current && result.ok) {
      const now = Date.now();
      this.activity?.input(name, now);
      if (isCurrent()) this.activity?.wrote?.(current, { person, readPane, isCurrent }, now);
      if (args[0] === 'send-keys' && ['Enter', 'C-m'].includes(args.at(-1)) && current.idle_backstop) current.idle_backstop.submitted_since = true;
    }
    return result;
  }
  managed(name) {
    const session = this.sessions[name];
    if (!session || !name.startsWith('wc-')) throw Object.assign(new Error('unknown managed session'), { status: 404 });
    if (!this.hasManagedLaunch(session)) {
      throw Object.assign(new Error('comparison launch is unsettled'), { status: 409 });
    }
    return session;
  }
  // `color` keeps the escape codes (capture-pane -e) for the terminal page; the internal
  // checks that match pane text read it plain.
  pane(name, color = false, history = 0, target = `=${name}:`) {
    const session = this.managed(name);
    const result = this.tmux(['capture-pane', '-p', ...(connectors.manifest(session.cli)?.joinPaneLines ? ['-J'] : []), ...(color ? ['-e'] : []), ...(history > 0 ? ['-S', `-${history}`] : []), '-t', target]);
    if (!result.ok) throw Object.assign(new Error(result.stderr.trim() || 'tmux pane unavailable'), { status: 409 });
    return scrubOutput(result.stdout);
  }
  sessionName(threadId, role) {
    safeName(threadId, 'thread id'); safeName(role, 'role');
    const base = `wc-${threadId}-${role}`;
    let n = 1; let candidate = base;
    while (this.sessions[candidate]) candidate = `${base}-${++n}`;
    return candidate;
  }
  async tmuxPath() { return process.env.PATH || ''; }
  rawLocked(session, keys) {
    const name = session.name;
    if (session.end_reason) throw Object.assign(new Error(session.end_reason), { status: 409 });
    if (session.compacting && !session.compacting.cancelling) throw Object.assign(new Error('session is compacting'), { status: 409 });
    let pre = null; const adapter = adapters[session.cli];
    if (!session.compacting && (keys === 'Enter' || keys === 'C-m') && session.status === 'ready' && adapter?.idleTurnState && adapter?.submitBaseline) {
      try { pre = adapter.submitBaseline(session, this.pane(name)); } catch {}
    }
    const result = this.tmux(['send-keys', '-t', name, keys], { person: true });
    if (!result.ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 });
    if (keys === 'Enter' || keys === 'C-m') delete session.memory_active_submit;
    if (pre?.hasPendingText) {
      session.turn_active = true; session.turn_transcript_offset = pre.transcriptSize ?? 0; this.idleSince?.delete(name);
      this.persistSessions().catch(() => {});
    }
    return { ok: true, compacting: Boolean(session.compacting) };
  }
  raw(name, keys) {
    return this.rawLocked(this.managed(name), keys);
  }
  async rawKeys(name, keysOrRequest) {
    this.managed(name);
    const request = typeof keysOrRequest === 'string' ? { keys: keysOrRequest } : (keysOrRequest || {});
    const keys = String(request.keys || '');
    const relayState = { needed: false };
    try {
      return await this.withSessionLock(name, () => this.withHookLock(name, async () => {
        const current = this.managed(name);
        // Legacy key requests have no view identity and must not bypass a
        // different view's exclusive manual-typing ownership.
        this.typing.assertUnattended(current);
        if (current.idle_start || ['Enter', 'C-m', 'KP_Enter', 'C-j'].includes(keys)) this.assertSuccessionInput(current);
        if (this.closingThreads?.has(current.thread_id) || this.archivingThreads?.has(current.thread_id) || this.archivedThreads?.has(current.thread_id)) {
          throw Object.assign(new Error('thread is archiving'), { status: 409 });
        }
        if (isSessionEnrolled(current)) {
          const out = await this.leadTerminal.handleKeyLocked(current, request, relayState);
          return out.result;
        }
        const adapter = adapters[current.cli];
        if ((keys === 'Enter' || keys === 'C-m') && hasActiveManagedState(current) && typeof adapter?.managedTurnClassifyKey === 'function') {
          if (current.end_reason) throw Object.assign(new Error(current.end_reason), { status: 409 });
          if (current.compacting && !current.compacting.cancelling) throw Object.assign(new Error('session is compacting'), { status: 409 });
          let pane = null;
          try { pane = this.pane(name); } catch {}
          const classification = pane !== null && !current.compacting && current.status === 'ready'
            ? adapter.managedTurnClassifyKey(current, pane, keys)
            : 'unknown';
          let pre = null;
          if (classification !== 'noop' && !current.compacting && current.status === 'ready' && adapter?.idleTurnState && adapter?.submitBaseline) {
            try { pre = adapter.submitBaseline(current, pane ?? this.pane(name)); } catch {}
          }
          const result = this.tmux(['send-keys', '-t', name, keys], { person: true });
          if (!result.ok) throw Object.assign(new Error('tmux keys failed'), { status: 409 });
          if (classification === 'noop') {
            return { ok: true, compacting: Boolean(current.compacting), noop: true };
          }
          let changed = invalidateManagedTurn(current, 'browser_enter');
          if (pre?.hasPendingText) {
            current.turn_active = true;
            current.turn_transcript_offset = pre.transcriptSize ?? 0;
            this.idleSince?.delete(name);
            changed = true;
          }
          if (changed) await this.persistSessions();
          return { ok: true, compacting: Boolean(current.compacting) };
        }
        return this.rawLocked(current, keys);
      }));
    } finally {
      if (relayState.needed) this.leadTerminal.scheduleRelay(name);
    }
  }
}
module.exports = { TmuxMethods };
