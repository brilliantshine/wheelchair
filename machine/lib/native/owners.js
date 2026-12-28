'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { identity, version, digest, validId, recover } = require('./journal');
const runner = require('./runner');

function machineName() { return require('node:os').hostname(); }

function refusal(status, text, code) {
  return Object.assign(Error(text), { status, agent_reason: true, ...(code ? { code } : {}) });
}

class NativeOwners {
  constructor(service) {
    this.service = service;
    this.root = path.join(service.stateDir, 'native');
    this.owners = new Map();
    this.invalid = new Set();
    this.replaying = new Map();
    this.recovered = new Map();
  }

  load() {
    if (!fs.existsSync(this.root)) return;
    for (const folder of fs.readdirSync(this.root)) {
      if (!/^[a-f0-9]{64}$/.test(folder)) continue;
      try {
        const handle = JSON.parse(fs.readFileSync(path.join(this.root, folder, 'owner.json'), 'utf8'));
        if (folder !== digest(handle.launch.name) || !validId(handle.thread)) throw Error('invalid native owner');
        this.owners.set(handle.launch.name, runner.reconnect(this.root, handle.launch));
      } catch {
        this.invalid.add(folder);
        this.service.log?.(new Error('Unverified native owner ' + folder));
      }
    }
  }

  reserved(name) {
    return this.owners.has(name) || (this.invalid.size > 0 && this.invalid.has(digest(name)));
  }

  matches(owner, session) {
    return !!owner && session?.transport === 'native' && owner.launch.name === session.name
      && owner.launch.instance === session.session_instance && owner.launch.generation === session.pane_generation
      && owner.thread === session.thread_id && owner.account === session.account
      && (!(owner.buildBinding || session.comparison_launch)
        || (!!owner.buildBinding && owner.buildBinding === require('./build').binding(session)));
  }

  owner(launch) {
    const handle = this.owners.get(launch.name);
    if (!handle || launch.version !== version || digest(identity(launch)) !== digest(handle.launch)) throw Error('stale launch');
    return handle;
  }

  // Internal only. The caller supplies an already prepared CLI environment.
  // Never accept an executable, socket or environment from a remote request.
  async start(config, session = null) {
    if (!validId(config.thread) || !config.name?.startsWith('wc-') || config.name.startsWith('wc-login-')) throw Error('invalid agent');
    const service = this.service;
    const leave = service.archiveConfirmed.enterAdmission(config.thread);
    try {
      const admitted = config.buildBinding && service.sessions[config.name] === session
        && session?.comparison_launch === 'starting' && service.startingNames.has(config.name)
        && config.buildBinding === require('./build').binding(session);
      if (service.archiveFenced(config.thread) || this.reserved(config.name) || (service.sessions[config.name] && !admitted)
          || (service.startingNames.has(config.name) && (!session || service.startingMeta.get(config.name)?.thread_id !== config.thread))) throw Error('session unavailable');
      fs.mkdirSync(this.root, { recursive: true, mode: 0o700 });
      const handle = runner.launch(this.root, config);
      this.owners.set(config.name, handle);
      const deadline = Date.now() + (config.startupMs || 10000);
      do {
        if (service.archiveFenced(config.thread)) throw Error('thread is archiving');
        const state = await this.inspect(handle.launch);
        if (state.process === 'stopped') {
          // A missing socket alone is ambiguous. Only a closed journal with
          // no ready or input event proves refusal before the first submit.
          const saved = this.saved(handle);
          if (saved.process === 'stopped' && saved.events.every(e => ['launched', 'fault', 'stopped'].includes(e.type))
              && saved.events.some(e => e.type === 'fault' && e.reason === 'model_unverified')) {
            throw refusal(422, 'The CLI could not confirm the selected model. Check the model for this role in Settings.', 'native_model');
          }
          throw refusal(422, `${require('../../../connectors').manifest(config.cli).displayName} stopped while starting on ${machineName()}. Try again. If it repeats, check it in Settings → AI providers.`, 'native_exit');
        }
        if (service.archiveFenced(config.thread)) throw Error('thread is archiving');
        if (state.work === 'idle') return state;
        await delay(25);
      } while (Date.now() < deadline);
      throw Error('native startup unconfirmed');
    } finally { leave(); }
  }

  // Replacement workers must also see a runner created just before a
  // machine crash, when sessions.json may not contain its identity yet.
  workerConflict(worktree) {
    if (this.invalid.size) return 'unverified native ownership';
    const registry = this.service.sessions;
    for (const session of Object.values(registry)) {
      if (session.role !== 'worker' || session.transport !== 'native' || !session.worktree
          || this.service.checkoutKey(session.worktree) !== worktree) continue;
      if (!this.matches(this.owners.get(session.name), session)) return session.name;
    }
    for (const owner of this.owners.values()) {
      if (owner.role !== 'worker' || owner.stopped) continue;
      const session = registry[owner.launch.name];
      const checkout = owner.workerCheckout || (this.matches(owner, session) && session.worktree);
      if (checkout && this.service.checkoutKey(checkout) !== worktree) continue;
      try {
        if (this.saved(owner).process === 'stopped') { owner.stopped = true; continue; }
      } catch { /* No confirmed exit. */ }
      return owner.launch.name;
    }
    return null;
  }

  confirmedVerifierExit(session) {
    const owner = this.owners.get(session.name);
    if (session.role !== 'verifier' || !owner?.verifierCheckout || !this.matches(owner, session)
        || this.service.checkoutKey(session.worktree) !== this.service.checkoutKey(owner.verifierCheckout)) return false;
    try { return this.saved(owner).process === 'stopped'; }
    catch { return false; }
  }

  confirmedWorkerExit(session) {
    const owner = this.owners.get(session.name);
    if (session.role !== 'worker' || session.status !== 'stopped' || !this.matches(owner, session)
        || !owner.workerCheckout || this.service.checkoutKey(session.worktree) !== this.service.checkoutKey(owner.workerCheckout)) return false;
    try { return this.saved(owner).process === 'stopped'; }
    catch { return false; }
  }

  end(session) {
    const owner = this.owners.get(session.name);
    if (!this.matches(owner, session)) return null;
    try {
      const events = this.saved(owner).events;
      const last = events.at(-1);
      if (!last || !['stopped', 'exit_unconfirmed'].includes(last.type)) return null;
      const fault = events.findLast(event => event.type === 'fault');
      return { reason: fault?.reason ?? last.reason ?? null, code: last.code ?? null, signal: last.signal ?? null };
    } catch { return null; }
  }

  running(session) {
    const owner = this.owners.get(session.name);
    if (!this.matches(owner, session)) return {};
    if (owner.stopped) return { running: false };
    if (!(Date.now() - owner.seen < 3000)) return {};
    const activity = owner.job || owner.tool;
    return {
      running: true,
      ...(activity ? { native_activity: activity } : {}),
      ...(Number.isSafeInteger(owner.providerAt) ? { activity_at: owner.providerAt, progress_at: owner.providerAt } : {}),
    };
  }

  // A disconnected runner can leave a large immutable journal. Reuse it
  // only while the same file and contents are present. Bound retained rows
  // across launches so archived sessions cannot accumulate in the service.
  saved(handle) {
    const file = path.join(handle.directory, 'events.jsonl');
    const stamp = () => {
      const s = fs.statSync(file, { bigint: true });
      return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(':');
    };
    const before = stamp();
    const cached = this.recovered.get(handle);
    if (cached?.stamp === before) return cached.value;
    this.recovered.delete(handle);
    const value = recover(handle.directory, handle.launch);
    if (stamp() !== before) throw Error('native journal changed during recovery');
    if (value.events.length <= 16384) {
      let rows = value.events.length;
      for (const entry of this.recovered.values()) rows += entry.value.events.length;
      while (this.recovered.size >= 8 || rows > 16384) {
        const oldest = this.recovered.keys().next().value;
        rows -= this.recovered.get(oldest).value.events.length;
        this.recovered.delete(oldest);
      }
      this.recovered.set(handle, { stamp: before, value });
    }
    return value;
  }

  contacted(handle, reply) {
    handle.seen = Date.now();
    if (Object.hasOwn(reply, 'job')) handle.job = reply.job;
    handle.providerAt = reply.providerAt;
  }

  async inspect(launch) {
    const handle = this.owner(launch);
    try {
      const status = await runner.call(handle, { op: 'inspect' }, 500);
      this.contacted(handle, status);
      return status;
    }
    catch {
      // An inaccessible socket, missing file or dead runner alone proves nothing.
      try { return { ...handle.launch, process: this.saved(handle).process }; }
      catch { return { ...handle.launch, process: 'unknown' }; }
    }
  }

  async succession(session, attempt, fence) {
    const owner = this.owners.get(session.name);
    if (!this.matches(owner, session)) throw Error('stale native session');
    if (!fence && (await this.inspect(owner.launch)).process === 'stopped') return;
    const result = await runner.call(owner, { op: 'succession', attempt, fence });
    if (result.fenced !== fence) throw Error('native fence unavailable');
  }

  async command(launch, command) {
    const handle = this.owner(launch);
    if (command.op === 'review') return runner.call(handle, command, 1000);
    if (command.op === 'turn') {
      try { return await runner.call(handle, command); }
      catch {
        const evidence = this.saved(handle).events.findLast(event => event.turn === command.turn
          && (event.type === 'started' || event.type === 'settled'));
        return evidence ? { ...evidence } : null;
      }
    }
    if (command.op === 'receipt') {
      try { return await runner.call(handle, command); }
      catch {
        const receipt = this.saved(handle).receipts.get(command.id);
        return receipt ? { ...receipt } : null;
      }
    }
    const input = ['submit', 'steer', 'report-notice'].includes(command.op);
    if (!input && !['interrupt', 'answer'].includes(command.op)) throw Error('unsupported control');
    if (handle.stopped) throw Error('session stopped');
    const leave = this.service.archiveConfirmed.enterAdmission(handle.thread);
    try {
      if (this.service.archiveFenced(handle.thread)) throw Error('thread is archiving');
      const session = this.service.sessions[launch.name];
      if (session?.transport !== 'native') {
        if (command.op === 'report-notice') throw Error('stale native session');
        return await runner.call(handle, command);
      }
      return await this.service.withSessionLock(launch.name, () => {
        if (this.service.sessions[launch.name] !== session || !this.matches(handle, session)
            || session.status === 'stopped' || handle.stopped) throw Error('stale native session');
        if (this.service.archiveFenced(handle.thread)) throw Error('thread is archiving');
        if (input) {
          this.service.assertSuccessionInput(session);
          if (this.service.isRetiredStart(session.name, session.thread_id, session.restart_attempt)) throw Error('retired session');
        }
        return runner.call(handle, command);
      });
    } finally { leave(); }
  }

  // persist must durably deduplicate by (instance, generation, seq). A failure
  // between that write and advancing the cursor replays the same event.
  async relay(launch, persist) {
    const handle = this.owner(launch);
    if (this.replaying.has(handle)) return this.replaying.get(handle);
    const job = this.drain(handle, persist).finally(() => this.replaying.delete(handle));
    this.replaying.set(handle, job);
    return job;
  }

  async drain(handle, persist) {
    const cursor = path.join(handle.directory, 'cursor');
    let seq = fs.existsSync(cursor) ? Number(fs.readFileSync(cursor, 'utf8')) : 0;
    if (!Number.isSafeInteger(seq) || seq < 0) throw Error('invalid native cursor');
    let events, live = true;
    try {
      const batch = await runner.call(handle, { op: 'replay', after: seq });
      events = batch.events;
      handle.reviewPending = batch.reviewPending;
      this.contacted(handle, batch);
    }
    catch {
      const saved = this.saved(handle);
      if (saved.events.length < seq) throw Error('native event gap');
      events = saved.events.slice(seq, seq + 64);
      if (saved.process === 'stopped') handle.stopped = true;
      live = false;
    }
    for (const event of events) {
      if (event.seq !== seq + 1 || digest(identity(event)) !== digest(handle.launch) || event.version !== version) throw Error('native event gap');
      // Older detached runners still report tool boundaries. These are observations,
      // never proof of a successful command, delivery, or a completed turn.
      if (['started', 'settled', 'stopped'].includes(event.type)) handle.tool = null;
      if (['tool_reserved', 'tool_confirmed', 'command_started', 'command_finished'].includes(event.type)) {
        const at = Date.parse(event.at);
        const kind = event.type === 'command_started' ? 'command' : event.type === 'tool_reserved' ? 'tool' : 'response';
        handle.tool = { kind, started: at, updated: at };
      }
      await persist({ ...event });
      seq++;
    }
    if (events.length) {
      fs.writeFileSync(cursor + '.tmp', String(seq), { mode: 0o600, flush: true });
      fs.renameSync(cursor + '.tmp', cursor);
    }
    // A crash or disconnect after rename can leave the runner paused at
    // its high-water mark. It cannot produce a new event to trigger an ack.
    // On reconnect confirm the durable cursor once, even for an empty batch.
    if (live && seq > 0 && handle.confirmedCursor !== seq) {
      const directory = fs.openSync(handle.directory, 'r');
      try { fs.fsyncSync(directory); } finally { fs.closeSync(directory); }
      const reply = await runner.call(handle, { op: 'ack', seq });
      if (reply?.ack !== seq) throw Error('unconfirmed native cursor');
      handle.confirmedCursor = seq;
    }
    if (handle.stopped && !live && events.length < 64) handle.drained = true;
    return seq;
  }

  // Poll the thread once, independent of the number of helpers. Use the
  // replay hint only to skip idle sockets. The runner owns the decision.
  async helperReviews(thread) {
    const pending = [];
    for (const owner of this.owners.values()) {
      if (owner.thread !== thread || owner.stopped || owner.reviewPending === false) continue;
      const session = this.service.sessions[owner.launch.name];
      if (!this.matches(owner, session) || session.role === 'lead' || session.status !== 'ready'
          || !session.native_runtime?.capabilities?.includes('answer')) continue;
      pending.push(this.command(owner.launch, { op: 'review' }).then(state => {
        if (!state?.review || this.service.sessions[session.name] !== session || owner.stopped) return null;
        return { ...state, name: session.name, account: owner.account,
          session_instance: owner.launch.instance, pane_generation: owner.launch.generation };
      }, () => null));
    }
    return (await Promise.all(pending)).filter(Boolean);
  }

  signalDeadSocketRunner(handle) {
    if (process.platform !== 'linux') return false;
    if (!handle.socket || fs.existsSync(path.dirname(handle.socket))) return false;
    let saved;
    try { saved = this.saved(handle); } catch { return false; }
    if (saved.process === 'stopped') return false;
    const launched = saved.events.find(event => event.type === 'launched');
    const pid = launched?.runner;
    if (!Number.isInteger(pid) || pid <= 1) return false;
    const journalPath = path.join(handle.directory, 'events.jsonl');
    let matched = false;
    try {
      for (const fd of fs.readdirSync(`/proc/${pid}/fd`)) {
        try {
          if (fs.readlinkSync(`/proc/${pid}/fd/${fd}`) === journalPath) {
            matched = true;
            break;
          }
        } catch {}
      }
    } catch { return false; }
    if (!matched) return false;
    try { process.kill(pid, 'SIGTERM'); return true; }
    catch { return false; }
  }

  async stop(launch) {
    const handle = this.owner(launch);
    if (handle.stopped) return true;
    let signaled = false;
    try {
      await runner.call(handle, { op: 'stop' }, 500);
    } catch {
      signaled = this.signalDeadSocketRunner(handle);
    }
    if (signaled) {
      const deadline = Date.now() + 1000;
      while (Date.now() < deadline) {
        try { if (this.saved(handle).process === 'stopped') break; } catch {}
        await delay(25);
      }
    }
    const stopped = (await this.inspect(handle.launch)).process === 'stopped';
    if (stopped) handle.stopped = true;
    return stopped;
  }

  async stopThread(thread) {
    // A damaged record may belong to an orphan created before session save.
    for (const hash of this.invalid) {
      const session = Object.values(this.service.sessions).find(s => digest(s.name) === hash);
      if (!session?.thread_id || session.thread_id === thread) return false;
    }
    const matches = [...this.owners.values()].filter(handle => handle.thread === thread);
    const results = await Promise.all(matches.map(handle => this.stop(handle.launch)));
    return results.every(Boolean);
  }
}

module.exports = { NativeOwners, refusal, machineName };
