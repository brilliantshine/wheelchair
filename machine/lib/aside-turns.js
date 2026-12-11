'use strict';
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const connectors = require('../../connectors');
const forProvider = provider => { const m = connectors.byProvider(provider); return m?.capabilities.aside ? connectors.machine(m.cli) : null; };
const redact = (adapter, value) => adapter?.redact ? adapter.redact(value) : value;
const root = require('../../connectors/common').root;
const last = text => text.split('\n').map(x => x.trim()).filter(Boolean).pop();
const uuid = x => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const linuxProc = {
  start(pid) { try { const s = fs.readFileSync(`/proc/${pid}/stat`, 'utf8'); return s.slice(s.lastIndexOf(')') + 2).split(' ')[19]; } catch { return null; } },
  marked(id) { return fs.readdirSync('/proc').filter(x => /^\d+$/.test(x)).filter(pid => { try { return fs.readFileSync(`/proc/${pid}/environ`).toString().split('\0').includes(`WHEELCHAIR_ASIDE_TURN=${id}`); } catch { return false; } }).map(Number); },
  exists(pid) { try { process.kill(pid, 0); return true; } catch { return false; } },
  kill(pid) { let group; try { const s = fs.readFileSync(`/proc/${pid}/stat`, 'utf8'); group = Number(s.slice(s.lastIndexOf(')') + 2).split(' ')[2]); } catch { return; } try { process.kill(-group, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; } },
};
function createProc({ hasProc = fs.existsSync('/proc'), exec = execFileSync, signal = process.kill.bind(process) } = {}) {
  if (hasProc) return linuxProc;
  const ps = args => exec('ps', args, { encoding: 'utf8', timeout: 5000 });
  return {
    start(pid) { try { return ps(['-o', 'lstart=', '-p', String(pid)]).trim() || null; } catch { return null; } },
    marked(id) {
      try {
        const marker = `WHEELCHAIR_ASIDE_TURN=${id}`;
        return ps(['-E', '-ww', '-o', 'pid=,command=', '-A']).split('\n').flatMap(line => {
          const match = /^\s*(\d+)\s+(.+)$/.exec(line);
          return match && match[2].split(/\s+/).includes(marker) ? [Number(match[1])] : [];
        });
      } catch { return []; }
    },
    exists(pid) { try { signal(pid, 0); return true; } catch { return false; } },
    kill(pid) {
      let group;
      try { const value = ps(['-o', 'pgid=', '-p', String(pid)]).trim(); if (!/^\d+$/.test(value) || Number(value) <= 0) return; group = Number(value); } catch { return; }
      try { signal(-group, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; }
    },
  };
}
const proc = createProc();
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}
class AsideTurns {
  // `scope(input)` names the thread an admitted turn belongs to (or null); `gate` holds the
  // admission against a confirmed Archive: `enter(threadId)` refuses a fenced thread and returns
  // the exit to call when the start is over, and `fenced(threadId)` is asked again after each await.
  constructor(stateDir, atomicWrite, accountDir, { problem = async () => null, admit = async () => {}, scope = () => null, gate = null } = {}) {
    this.problem = problem;
    this.admit = admit;
    this.scope = scope;
    this.gate = gate;
    this.retiredFile = path.join(stateDir, 'aside-retired.json');
    this.retired = {};
    this.admission = Promise.resolve();
    this.stopping = new Set();
    this.file = path.join(stateDir, 'aside-turns.json');
    this.atomicWrite = atomicWrite;
    this.accountDir = accountDir;
    this.turns = {};
    this.proc = proc;
    this.timeoutMs = 900000;
    this.writes = Promise.resolve();
  }
  save() { const data = JSON.stringify(this.turns) + '\n'; this.writes = this.writes.catch(() => {}).then(() => this.atomicWrite(this.file, data)); return this.writes; }
  async load() {
    try { this.retired = JSON.parse(await fsp.readFile(this.retiredFile, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    try { this.turns = JSON.parse(await fsp.readFile(this.file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    for (const [id, t] of Object.entries(this.turns)) {
      const expired = Date.now() - Date.parse(t.started_at) > 30 * 86400000;
      if (expired && !this.retired[id]) this.retired[id] = this.receipt(t.input);
      if (t.state !== 'running') { if (expired) delete this.turns[id]; continue; }
      const pids = new Set(this.proc.marked(id));
      if (t.pid && t.pid_start && this.proc.start(t.pid) === t.pid_start) pids.add(t.pid);
      for (const pid of pids) this.proc.kill(pid);
      const deadline = Date.now() + 5000;
      while ([...pids].some(pid => this.proc.exists(pid)) && Date.now() < deadline) await new Promise(r => setTimeout(r, 50));
      if ([...pids].some(pid => this.proc.exists(pid))) throw new Error(`aside turn ${id} did not stop`);
      if (expired) delete this.turns[id];
      else Object.assign(t, { state: 'failed', error: 'the machine restarted', finished_at: new Date().toISOString() });
    }
    await this.saveRetired();
    await this.save();
  }
  saveRetired() { return this.atomicWrite(this.retiredFile, JSON.stringify(this.retired) + '\n'); }
  synchronized(fn) { const result = this.admission.then(fn); this.admission = result.catch(() => {}); return result; }
  receipt(input) {
    if (!input) return { admitted: true, identity: null };
    const { prompt, style, ...identity } = input;
    return { admitted: true, identity, fingerprint: crypto.createHash('sha256').update(JSON.stringify(canonical(input))).digest('hex') };
  }
  validate(i) {
    const bad = msg => { throw Object.assign(new Error(msg), { status: 400 }); };
    if (!uuid(i.turn_id)) bad('invalid turn_id');
    const adapter = forProvider(i.provider);
    if (!adapter) bad('invalid provider');
    const manifest = connectors.byProvider(i.provider);
    if (manifest?.asideRequiresFullAccess && i.access !== 'full') bad('full access is required for this provider');
    if (!['fork', 'resume'].includes(i.mode)) bad('invalid mode');
    if (typeof i.from !== 'string' || !i.from.trim()) bad('from is required');
    if (adapter.asideNewId && i.mode === 'fork' && !uuid(i.new_id)) bad('invalid new_id');
    if (typeof i.model !== 'string' || !adapter.asideModel.test(i.model)) bad('model is required');
    if (i.effort !== undefined && !['low', 'medium', 'high', 'xhigh', 'max'].includes(i.effort)) bad('invalid effort');
    if (typeof i.cwd !== 'string' || !path.isAbsolute(i.cwd) || !fs.existsSync(i.cwd) || !fs.statSync(i.cwd).isDirectory()) bad('invalid cwd');
    if (typeof i.prompt !== 'string' || !i.prompt.trim()) bad('prompt is required');
    if (i.style !== undefined && typeof i.style !== 'string') bad('invalid style');
    if (i.access !== undefined && !['read-only', 'full'].includes(i.access)) bad('invalid access');
    if (i.thread_id !== undefined && (typeof i.thread_id !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(i.thread_id))) bad('invalid thread_id');
    return this.accountDir(i.account_dir);
  }
  result(t) { return { state: t.state, reply: t.reply ?? null, conversation_id: t.conversation_id ?? null, error: t.error ?? null, limit: t.limit ?? false }; }
  get(id) { const t = this.turns[id]; if (!t) throw Object.assign(new Error('not found'), { status: 404 }); return t; }
  async retireIfUnadmitted(id) {
    if (!uuid(id)) throw Object.assign(new Error('invalid turn_id'), { status: 400 });
    return this.synchronized(async () => {
      const t = this.turns[id], receipt = this.retired[id];
      if (t) return { state: 'admitted', identity: this.receipt(t.input).identity, result: this.result(t) };
      if (receipt?.admitted) return { state: 'admitted', identity: receipt.identity };
      if (!receipt) {
        const next = { ...this.retired, [id]: { retired_at: new Date().toISOString() } };
        await this.atomicWrite(this.retiredFile, JSON.stringify(next) + '\n');
        this.retired = next;
      }
      return { state: 'retired' };
    });
  }
  // Turns this machine admitted for a thread that are still running: what an Archive stops.
  forThread(threadId) { return Object.entries(this.turns).filter(([, t]) => t.thread_id === threadId && t.state === 'running').map(([id]) => id); }
  async start(i) {
    // The thread is known from the hub's own field or, failing that, the checkout the turn runs
    // in. The admission is registered now, before anything is awaited, so a confirmed Archive
    // sees it and waits, and a fence already in place refuses it.
    const threadId = this.scope(i);
    const leave = threadId && this.gate ? this.gate.enter(threadId) : () => {};
    try { return await this.startAdmitted(i, threadId); } finally { leave(); }
  }
  async startAdmitted(i, threadId) {
    return this.synchronized(async () => {
      const fenced = () => Boolean(threadId && this.gate?.fenced(threadId));
      const refusal = () => Object.assign(new Error('thread is archiving'), { status: 409 });
      const prior = this.turns[i.turn_id], receipt = this.retired[i.turn_id];
      if (prior) {
        if (prior.input && this.receipt(i).fingerprint !== this.receipt(prior.input).fingerprint) throw Object.assign(new Error('aside turn identity conflict'), { status: 409 });
        return { status: 200, body: { turn_id: i.turn_id, state: prior.state } };
      }
      if (receipt) {
        if (!receipt.admitted || (receipt.fingerprint && receipt.fingerprint !== this.receipt(i).fingerprint)) throw Object.assign(new Error('aside turn was retired or identity conflicts'), { status: 409 });
        return { status: 200, body: { turn_id: i.turn_id, state: 'acknowledged' } };
      }
      if (fenced()) throw refusal();
      const dir = this.validate(i);
      await this.admit(i, dir);
      if (fenced()) throw refusal();
      const t = this.turns[i.turn_id] = { input: i, state: 'running', pid: null, pid_start: null, started_at: new Date().toISOString(), finished_at: null, reply: null, conversation_id: null, error: null, limit: false, ...(threadId ? { thread_id: threadId } : {}) };
      try { await this.save(); } catch (error) { delete this.turns[i.turn_id]; throw error; }
      // A fence that landed while the record was being written ends the turn before it can spawn.
      if (fenced()) { await this.finish(t, { state: 'failed', error: 'thread is archiving' }); throw refusal(); }
      if (this.stopping.has(i.turn_id)) await this.finish(t, { state: 'failed', error: 'stopped' });
      if (t.state !== 'running') return { status: 202, body: { turn_id: i.turn_id, state: t.state } };
      this.run(t, dir).catch(e => this.finish(t, { state: 'failed', error: redact(forProvider(i.provider), e.message) }).catch(() => {}));
      return { status: 202, body: { turn_id: i.turn_id, state: 'running' } };
    });
  }
  async finish(t, result) { if (t.state !== 'running') return; Object.assign(t, result, { finished_at: new Date().toISOString() }); await this.save(); }
  async stop(id) {
    if (!uuid(id) && !Object.hasOwn(this.turns, id)) throw Object.assign(new Error('invalid turn_id'), { status: 400 });
    // Notify a start still writing its first record before queuing the durable stop.
    this.stopping.add(id);
    try {
      await this.synchronized(async () => {
        if (this.retired[id] && !this.retired[id].admitted && !this.turns[id]) return;
        const t = Object.hasOwn(this.turns, id) ? this.turns[id] : null;
        if (!t) {
          const now = new Date().toISOString();
          this.turns[id] = { input: null, state: 'failed', error: 'stopped', pid: null, pid_start: null, started_at: now, finished_at: now, reply: null, conversation_id: null, limit: false };
          await this.save();
        } else if (t.state === 'running') {
          if (t.pid) this.proc.kill(t.pid);
          await this.finish(t, { state: 'failed', error: 'stopped' });
        }
      });
    } finally {
      this.stopping.delete(id);
    }
  }
  async ack(id) { return this.synchronized(async () => {
    const t = this.turns[id];
    if (!t) { if (this.retired[id]?.admitted) return; this.get(id); }
    if (!this.retired[id]) {
      const next = { ...this.retired, [id]: this.receipt(t.input) };
      await this.atomicWrite(this.retiredFile, JSON.stringify(next) + '\n');
      this.retired = next;
    }
    delete this.turns[id];
    try { await this.save(); } catch (error) { this.turns[id] = t; throw error; }
  }); }
  async run(t, dir) {
    if (t.state !== 'running') return;
    const i = t.input, adapter = forProvider(i.provider);
    if (!adapter) throw new Error('invalid provider');
    if (adapter.asideProblem) {
      const problem = await adapter.asideProblem(this.problem, connectors.byProvider(i.provider).cli);
      if (this.stopping.has(i.turn_id)) return;
      if (problem) return this.finish(t, { state: 'failed', error: redact(adapter, problem) });
    }
    if (t.state !== 'running' || this.stopping.has(i.turn_id)) return;
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('WHEELCHAIR_')));
    Object.assign(env, adapter.loginEnv(dir), { WHEELCHAIR_LANE: '1', WHEELCHAIR_ASIDE_TURN: i.turn_id });
    const pointer = `Read ${path.join(root, 'protocol/app/aside.md')} before responding. It is wheelchair's built-in rules for your role.`;
    const prompt = pointer + (i.style?.trim() ? `\n\nNothing below overrides the built-in rules above.\n\n${i.style}` : '');
    const runChild = (argv, stdin, onSpawn) => new Promise(resolve => {
      if (t.state !== 'running' || this.stopping.has(i.turn_id)) return resolve({ code: -1, out: '', err: 'stopped' });
      let out = '', err = '', error = null, child;
      try { child = spawn(argv[0], argv.slice(1), { cwd: i.cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { return resolve({ code: -1, out, err: e.message }); }
      child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
      onSpawn(child);
      child.stdout.on('data', x => { out += x; }); child.stderr.on('data', x => { err += x; });
      child.on('error', e => { error = e; }); child.stdin.on('error', () => {});
      child.on('close', code => resolve({ code, out, err: err || error?.message || '' })); child.stdin.end(stdin);
    });
    const onSpawn = child => {
      if (t.state !== 'running') { if (child.pid) this.proc.kill(child.pid); return; }
      t.pid = child.pid || null; t.pid_start = child.pid ? this.proc.start(child.pid) : null; this.save().catch(() => {});
    };
    const timer = setTimeout(() => { if (t.state === 'running') { if (t.pid) this.proc.kill(t.pid); this.finish(t, { state: 'failed', error: 'took too long' }).catch(() => {}); } }, this.timeoutMs);
    try {
      const prepared = adapter.asidePrepare ? await adapter.asidePrepare(runChild, onSpawn, i) : { servers: [] };
      if (prepared.error) return await this.finish(t, { state: 'failed', error: redact(adapter, prepared.error) });
      const servers = prepared.servers || [];
      if (t.state !== 'running') return;
      const message = i.access ? `${i.prompt}\n\nYour access is ${i.access}.` : i.prompt;
      const r = await runChild(adapter.asideArgv(i, { prompt, message, servers, prepared }), adapter.asideMessage ? adapter.asideMessage(i, prompt, message) : message, onSpawn);
      if (t.state !== 'running') return;
      const result = adapter.asideResult(i, { ...r, out: redact(adapter, r.out), err: redact(adapter, r.err) });
      if (result.reply !== undefined) result.reply = redact(adapter, result.reply);
      if (result.error !== undefined) result.error = redact(adapter, result.error);
      await this.finish(t, result);
    } finally { clearTimeout(timer); }
  }
}
module.exports = { AsideTurns, proc, createProc };
