'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const os = require('node:os');
const { spawn } = require('node:child_process');

const resultOf = entry => Object.fromEntries(['state', 'exit_code', 'output', 'truncated', 'reason'].filter(k => k in entry).map(k => [k, entry[k]]));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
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
    this.entries = {}; this.finished = []; this.active = new Map(); this.lock = Promise.resolve();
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
  async cleanup(pgid, killAt = Date.now() + this.grace) {
    if (!signalGroup(pgid, 'SIGTERM')) return;
    await delay(Math.max(0, killAt - Date.now()));
    if (signalGroup(pgid, 0)) signalGroup(pgid, 'SIGKILL');
  }
  async recover(id, pgid) {
    await this.cleanup(pgid);
    await this.finish(id, { state: 'failed', reason: 'the machine service restarted while it ran' });
  }
  async finish(id, result) {
    await this.change((entries, finished) => {
      if (!entries[id] || entries[id].state !== 'running') return;
      Object.assign(entries[id], result);
      finished.push({ id, ...Object.fromEntries(['state', 'exit_code', 'reason'].filter(k => k in result).map(k => [k, result[k]])) });
      if (finished.length > 500) finished.splice(0, finished.length - 500);
    });
    this.active.delete(id);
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
    let first = Buffer.alloc(0), last = Buffer.alloc(0), total = 0, timedOut = false, settled = false;
    this.active.set(input.id, { snapshot: () => ({ output: Buffer.concat([first, last]).toString('utf8'), truncated: total > first.length + last.length, bytes: total }), lastSentBytes: 0 });
    const collect = chunk => { total += chunk.length; const take = Math.min(chunk.length, 32768 - first.length); first = Buffer.concat([first, chunk.subarray(0, take)]); last = Buffer.concat([last, chunk.subarray(take)]).subarray(-32768); };
    child.stdout.on('data', collect);
    const closed = new Promise(resolve => child.once('close', resolve));
    let timeoutKill, killAt;
    const timer = setTimeout(() => { timedOut = true; killAt = Date.now() + this.grace; signalGroup(child.pid, 'SIGTERM'); timeoutKill = setTimeout(() => signalGroup(child.pid, 'SIGKILL'), this.grace); }, this.timeout);
    const finalize = async (code, signal, error) => {
      if (settled) return; settled = true; clearTimeout(timer); clearTimeout(timeoutKill);
      await this.cleanup(child.pid, killAt);
      await Promise.race([closed, delay(this.drain)]);
      child.stdout.destroy();
      const output = Buffer.concat([first, last]).toString('utf8');
      const result = error ? { state: 'failed', reason: error.message } : timedOut ? { state: 'failed', reason: 'timed out after 10 minutes', output, truncated: total > first.length + last.length } : { state: 'ran', exit_code: code === null ? 128 + (os.constants.signals[signal] || 0) : code, output, truncated: total > first.length + last.length };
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
          if (!active) continue;
          const snap = active.snapshot();
          if (snap.bytes <= active.lastSentBytes) continue;
          try {
            const response = await this.requestJson(`${this.service.config.hub_url.replace(/\/$/, '')}/api/machine/command-outcome`, 'POST', { 'x-wheelchair-machine-secret': await this.service.secret() }, { id, thread_id: entry.thread_id, state: 'running', output: snap.output, truncated: snap.truncated, delivery_id: `${id}:running:${snap.bytes}` });
            if (response.status >= 200 && response.status < 300) active.lastSentBytes = snap.bytes;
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
