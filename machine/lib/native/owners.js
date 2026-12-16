'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { identity, version, digest, validId, recover } = require('./journal');
const runner = require('./runner');

class NativeOwners {
  constructor(service) {
    this.service = service;
    this.root = path.join(service.stateDir, 'native');
    this.owners = new Map();
    this.replaying = new Map();
  }

  load() {
    if (!fs.existsSync(this.root)) return;
    for (const folder of fs.readdirSync(this.root)) {
      if (!/^[a-f0-9]{64}$/.test(folder)) continue;
      const handle = JSON.parse(fs.readFileSync(path.join(this.root, folder, 'owner.json'), 'utf8'));
      if (folder !== digest(handle.launch.name) || !validId(handle.thread)) throw Error('invalid native owner');
      this.owners.set(handle.launch.name, runner.reconnect(this.root, handle.launch));
    }
  }

  owner(launch) {
    const handle = this.owners.get(launch.name);
    if (!handle || launch.version !== version || digest(identity(launch)) !== digest(handle.launch)) throw Error('stale launch');
    return handle;
  }

  // Internal only. The caller supplies an already prepared CLI environment.
  // Never accept an executable, socket or environment from a remote request.
  async start(config) {
    if (!validId(config.thread) || !config.name?.startsWith('wc-') || config.name.startsWith('wc-login-')) throw Error('invalid agent');
    const service = this.service;
    const leave = service.archiveConfirmed.enterAdmission(config.thread);
    try {
      if (service.archiveFenced(config.thread) || this.owners.has(config.name) || service.sessions[config.name]
          || service.startingNames.has(config.name)) throw Error('session unavailable');
      fs.mkdirSync(this.root, { recursive: true, mode: 0o700 });
      const handle = runner.launch(this.root, config);
      this.owners.set(config.name, handle);
      const deadline = Date.now() + 10000;
      do {
        if (service.archiveFenced(config.thread)) throw Error('thread is archiving');
        const state = await this.inspect(handle.launch);
        if (state.process === 'stopped') throw Error('native startup failed');
        if (service.archiveFenced(config.thread)) throw Error('thread is archiving');
        if (state.work === 'idle') return state;
        await delay(25);
      } while (Date.now() < deadline);
      throw Error('native startup unconfirmed');
    } finally { leave(); }
  }

  async inspect(launch) {
    const handle = this.owner(launch);
    try { return await runner.call(handle, { op: 'inspect' }, 500); }
    catch {
      // An inaccessible socket, missing file or dead runner alone proves nothing.
      try { return { ...handle.launch, process: recover(handle.directory, handle.launch).process }; }
      catch { return { ...handle.launch, process: 'unknown' }; }
    }
  }

  async command(launch, command) {
    const handle = this.owner(launch);
    if (command.op === 'receipt') {
      try { return await runner.call(handle, command); }
      catch { return recover(handle.directory, launch).receipts.get(command.id) || null; }
    }
    if (!['submit', 'steer', 'interrupt', 'answer'].includes(command.op)) throw Error('unsupported control');
    const leave = this.service.archiveConfirmed.enterAdmission(handle.thread);
    try {
      if (this.service.archiveFenced(handle.thread)) throw Error('thread is archiving');
      return await runner.call(handle, command);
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
    try { ({ events } = await runner.call(handle, { op: 'replay', after: seq })); }
    catch {
      const saved = recover(handle.directory, handle.launch);
      if (saved.events.length < seq) throw Error('native event gap');
      events = saved.events.slice(seq, seq + 64);
      live = false;
    }
    for (const event of events) {
      if (event.seq !== seq + 1 || digest(identity(event)) !== digest(handle.launch) || event.version !== version) throw Error('native event gap');
      await persist(event);
      seq++;
    }
    if (events.length) {
      fs.writeFileSync(cursor + '.tmp', String(seq), { mode: 0o600, flush: true });
      fs.renameSync(cursor + '.tmp', cursor);
    }
    if (live) await runner.call(handle, { op: 'ack', seq });
    return seq;
  }

  async stopThread(thread) {
    const matches = [...this.owners.values()].filter(handle => handle.thread === thread);
    const results = await Promise.all(matches.map(async handle => {
      await runner.call(handle, { op: 'stop' }, 500).catch(() => {});
      return (await this.inspect(handle.launch)).process === 'stopped';
    }));
    return results.every(Boolean);
  }
}

module.exports = { NativeOwners };
