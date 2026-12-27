'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { spawn } = require('node:child_process');

const resultOf = entry => Object.fromEntries(['state', 'exit_code', 'output', 'truncated', 'reason', 'cancelling'].filter(k => k in entry).map(k => [k, entry[k]]));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
// False means nothing was signalled. Darwin answers EPERM, not ESRCH, while a
// group's last members have exited but are not yet reaped. Neither proves the
// exit: callers that need proof wait for the child's close event.
function signalGroup(pgid, signal) {
  if (!Number.isSafeInteger(pgid) || pgid <= 0) return false;
  try { process.kill(-pgid, signal); return true; } catch { return false; }
}

function positiveFinite(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

class CommandRequests {
  constructor(service, atomicWrite, readJson, requestJson, options = {}) {
    this.service = service; this.atomicWrite = atomicWrite; this.readJson = readJson; this.requestJson = requestJson;
    this.file = path.join(service.stateDir, 'command-requests.json');
    this.timeout = options.timeoutMs ?? positiveFinite(process.env.WHEELCHAIR_COMMAND_TIMEOUT_MS || 600000, 600000);
    this.grace = options.killGraceMs ?? positiveFinite(process.env.WHEELCHAIR_COMMAND_KILL_GRACE_MS || 10000, 10000);
    this.drain = options.drainWaitMs ?? 2000;
    this.entries = {}; this.finished = []; this.active = new Map(); this.cancellingSent = new Set(); this.lock = Promise.resolve();
  }
  async load() {
    const data = await this.readJson(this.file, {});
    this.entries = Object.assign(Object.create(null), data.entries || {}); this.finished = data.finished || [];
    for (const [id, entry] of Object.entries(this.entries)) {
      if (entry.state !== 'running') continue;
      this.recover(id, entry.pgid).catch(error => this.service.log(error));
    }
  }
  change(fn) {
    const operation = this.lock.then(async () => {
      const entries = Object.assign(Object.create(null), structuredClone(this.entries));
      const finished = structuredClone(this.finished);
      const result = await fn(entries, finished);
      await this.atomicWrite(this.file, `${JSON.stringify({ entries, finished })}\n`, 0o600);
      this.entries = entries; this.finished = finished;
      return result;
    });
    this.lock = operation.catch(() => {}); return operation;
  }
  async cleanup(pgid, killAt = Date.now() + this.grace, { signalFirst = true } = {}) {
    if (signalFirst) { if (!signalGroup(pgid, 'SIGTERM')) return; }
    else if (!signalGroup(pgid, 0)) return;
    await delay(Math.max(0, killAt - Date.now()));
    if (signalGroup(pgid, 0)) signalGroup(pgid, 'SIGKILL');
  }
  async recover(id, pgid) {
    await this.cleanup(pgid);
    await this.change((entries, finished) => {
      if (!entries[id] || entries[id].state !== 'running') return;
      const result = entries[id].cancelling ? { state: 'cancelled' } : { state: 'failed', reason: 'the machine service restarted while it ran' };
      delete entries[id].cancelling;
      Object.assign(entries[id], result);
      finished.push({ id, state: result.state, ...(result.reason ? { reason: result.reason } : {}) });
      if (finished.length > 500) finished.splice(0, finished.length - 500);
    });
    this.active.delete(id); this.cancellingSent.delete(id);
  }
  async finish(id, result) {
    await this.change((entries, finished) => {
      if (!entries[id] || entries[id].state !== 'running') return;
      delete entries[id].cancelling;
      Object.assign(entries[id], result);
      finished.push({ id, ...Object.fromEntries(['state', 'exit_code', 'reason'].filter(k => k in result).map(k => [k, result[k]])) });
      if (finished.length > 500) finished.splice(0, finished.length - 500);
    });
    this.active.delete(id); this.cancellingSent.delete(id);
  }
  async start(input) {
    return this.change(async (entries, finished) => {
      const id = input?.id;
      if (typeof id === 'string' && Object.hasOwn(entries, id)) return resultOf(entries[id]);
      const remembered = finished.find(item => item.id === id);
      if (remembered) { const { id: ignored, ...result } = remembered; return result; }
      if (!['id', 'thread_id', 'command', 'cwd'].every(k => typeof input?.[k] === 'string' && input[k].length > 0) || Buffer.byteLength(input.command) > 4096 || input.command.includes('\0')) throw Object.assign(new Error('invalid command request'), { status: 400 });
      if (this.service.closingThreads?.has(input.thread_id) || this.service.archivingThreads?.has(input.thread_id) || this.service.archivedThreads?.has(input.thread_id)) throw Object.assign(new Error('thread is archived'), { status: 409 });
      try { if (!(await fs.stat(input.cwd)).isDirectory()) throw new Error(); } catch { throw Object.assign(new Error('cwd is not an existing directory'), { status: 422 }); }
      entries[id] = { thread_id: input.thread_id, pgid: null, state: 'running', acked: false };
      return null;
    }).then(async result => {
      if (result) return result;
      this.run(input).catch(error => this.service.log(error));
      await this.lock;
      return resultOf(this.entries[input.id]);
    });
  }
  decline(input) {
    return this.change(async (entries, finished) => {
      if (typeof input?.id !== 'string' || !input.id.length || typeof input?.thread_id !== 'string' || !input.thread_id.length) throw Object.assign(new Error('invalid command decline request'), { status: 400 });
      if (Object.hasOwn(entries, input.id)) return resultOf(entries[input.id]);
      const remembered = finished.find(item => item.id === input.id);
      if (remembered) { const { id: ignored, ...result } = remembered; return result; }
      finished.push({ id: input.id, state: 'declined' });
      if (finished.length > 500) finished.splice(0, finished.length - 500);
      return { state: 'declined' };
    });
  }
  cancel(input) {
    return this.change(async (entries, finished) => {
      if (typeof input?.id !== 'string' || !input.id.length || typeof input?.thread_id !== 'string' || !input.thread_id.length) throw Object.assign(new Error('invalid command cancel request'), { status: 400 });
      if (Object.hasOwn(entries, input.id)) {
        const entry = entries[input.id];
        if (entry.thread_id !== input.thread_id) throw Object.assign(new Error('command belongs to another thread'), { status: 409 });
        if (entry.state !== 'running') return resultOf(entry);
        const active = this.active.get(input.id);
        if (active && !active.canCancel()) throw Object.assign(new Error('this command is already finishing'), { status: 409 });
        entry.cancelling = true;
        if (active) active.beginCancel();
        return resultOf(entry);
      }
      const remembered = finished.find(item => item.id === input.id);
      if (remembered) { const { id: ignored, ...result } = remembered; return result; }
      throw Object.assign(new Error('unknown command request'), { status: 409 });
    });
  }
  beginArchive(threadId) {
    const operation = this.lock.then(() => {
      for (const entry of Object.values(this.entries)) {
        if (entry.thread_id === threadId && entry.state === 'running') throw Object.assign(new Error('a command is still running in this thread'), { status: 409 });
      }
      this.service.closingThreads.set(threadId, (this.service.closingThreads.get(threadId) || 0) + 1);
    });
    this.lock = operation.catch(() => {});
    return operation;
  }
  async run(input) {
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('WHEELCHAIR_'))); env.TERM = 'dumb';
    let child;
    try { child = spawn('/bin/sh', ['-c', 'exec 2>&1\n' + input.command], { cwd: input.cwd, stdio: ['ignore', 'pipe', 'ignore'], detached: true, env }); }
    catch (error) { await this.finish(input.id, { state: 'failed', reason: error.message }); return; }
    let first = Buffer.alloc(0), last = Buffer.alloc(0), total = 0, settled = false, stopReason = null, killTimer = null, killAt;
    const collect = chunk => { total += chunk.length; const take = Math.min(chunk.length, 32768 - first.length); first = Buffer.concat([first, chunk.subarray(0, take)]); last = Buffer.concat([last, chunk.subarray(take)]).subarray(-32768); };
    child.stdout.on('data', collect);
    const closed = new Promise(resolve => child.once('close', resolve));
    const timer = setTimeout(() => {
      if (settled || stopReason !== null) return;
      stopReason = 'timeout'; killAt = Date.now() + this.grace; signalGroup(child.pid, 'SIGTERM');
      killTimer = setTimeout(() => signalGroup(child.pid, 'SIGKILL'), this.grace);
    }, this.timeout);
    const beginCancel = () => {
      if (settled || stopReason !== null) return;
      stopReason = 'cancelled'; clearTimeout(timer); killAt = Date.now() + this.grace; signalGroup(child.pid, 'SIGTERM');
      killTimer = setTimeout(() => signalGroup(child.pid, 'SIGKILL'), this.grace);
    };
    this.active.set(input.id, { snapshot: () => ({ output: Buffer.concat([first, last]).toString('utf8'), truncated: total > first.length + last.length, bytes: total }), lastSentBytes: 0, canCancel: () => !settled && stopReason !== 'timeout', beginCancel });
    const finalize = async (code, signal, error) => {
      if (settled) return; settled = true; clearTimeout(timer); clearTimeout(killTimer);
      await this.cleanup(child.pid, killAt, { signalFirst: stopReason === null });
      await Promise.race([closed, delay(this.drain)]);
      child.stdout.destroy();
      const output = Buffer.concat([first, last]).toString('utf8');
      const result = error ? { state: 'failed', reason: error.message } : stopReason === 'cancelled' ? { state: 'cancelled', output, truncated: total > first.length + last.length } : stopReason === 'timeout' ? { state: 'failed', reason: 'timed out after 10 minutes', output, truncated: total > first.length + last.length } : { state: 'ran', exit_code: code === null ? 128 + (os.constants.signals[signal] || 0) : code, output, truncated: total > first.length + last.length };
      await this.finish(input.id, result);
    };
    child.once('error', error => { finalize(null, null, error).catch(e => this.service.log(e)); });
    child.once('exit', (code, signal) => { finalize(code, signal).catch(e => this.service.log(e)); });
    await this.change(entries => { if (entries[input.id]?.state === 'running') entries[input.id].pgid = child.pid || null; });
  }
  async tick() {
    if (this.ticking || !this.service.config.hub_url) return;
    this.ticking = true;
    try {
      for (const [id, entry] of Object.entries(this.entries)) {
        if (entry.state === 'running') {
          const active = this.active.get(id);
          const needsCancelling = Boolean(entry.cancelling && !this.cancellingSent.has(id));
          const snap = active?.snapshot();
          if (active ? snap.bytes <= active.lastSentBytes && !needsCancelling : !needsCancelling) continue;
          const payload = active ? { id, thread_id: entry.thread_id, state: 'running', output: snap.output, truncated: snap.truncated, ...(entry.cancelling ? { cancelling: true } : {}), delivery_id: `${id}:running:${snap.bytes}${entry.cancelling ? ':cancelling' : ''}` } : { id, thread_id: entry.thread_id, state: 'running', cancelling: true, delivery_id: `${id}:running:cancelling` };
          try {
            const response = await this.requestJson(`${this.service.config.hub_url.replace(/\/$/, '')}/api/machine/command-outcome`, 'POST', { 'x-wheelchair-machine-secret': await this.service.secret() }, payload);
            if (response.status >= 200 && response.status < 300) {
              if (active && this.active.get(id) === active) active.lastSentBytes = snap.bytes;
              if (entry.cancelling && this.entries[id]?.state === 'running' && this.entries[id]?.cancelling) this.cancellingSent.add(id);
            }
          } catch { /* retry on next tick */ }
          continue;
        }
        if (entry.acked) continue;
        const result = resultOf(entry);
        const delivery_id = crypto.createHash('sha256').update(`${id}:${entry.state}`).digest('hex');
        try {
          const response = await this.requestJson(`${this.service.config.hub_url.replace(/\/$/, '')}/api/machine/command-outcome`, 'POST', { 'x-wheelchair-machine-secret': await this.service.secret() }, { id, thread_id: entry.thread_id, ...result, delivery_id });
          if ((response.status >= 200 && response.status < 300) || response.status === 409) await this.change(entries => { if (entries[id]?.state === entry.state) delete entries[id]; });
        } catch { /* retry on next tick */ }
      }
    } finally { this.ticking = false; }
  }
}
module.exports = { CommandRequests, signalGroup };
