'use strict';

// This tool runs as the local user. Enrollment is a separate, machine-only
// grant for a particular repository. Provider preferences alone never grant it.
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const os = require('node:os');
const path = require('node:path');
const { signalGroup } = require('../commands');

async function authorize(service, session) {
  const selection = require('./selection');
  const owners = service.nativeOwners;
  const owner = owners.owners.get(session.name);
  const current = () => session.transport === 'native'
    && (owner?.commandAccess === 'full' || (owner?.commandAccess === undefined && owner?.coordinatorShell === true))
    && selection.commandAccess(service.options, { ...session, project: session.native_project }) === 'full'
    && selection.groupBinding(service.options, session)
    && session.status === 'ready' && !session.stopped_at && !session.ended_at && service.sessions[session.name] === session && owners.matches(owner, session)
    && !owner.stopped && !session.archived_pending && !service.archiveInputClosed(session.thread_id)
    && (session.role !== 'lead' || owner.restartProject === session.native_project)
    && (!session.comparison_build || (owner.buildBinding && owner.buildBinding === require('./build').binding(session)
      && session.comparison_launch === 'started'));
  const deny = () => { throw Object.assign(Error('coordinator shell unavailable'), { status: 403 }); };
  if (!current()) deny();
  const detached = session.role === 'verifier' || session.purpose === 'planning';
  const exec = require('node:util').promisify(require('node:child_process').execFile);
  const git = async (cwd, ...args) => (await exec('git', args, { cwd, timeout: 3000 })).stdout.trim();
  const check = async (project, cwd, branch) => {
    if (!detached && !branch) deny();
    const [matches, head] = await Promise.all([
      selection.matchesCheckout(project, cwd, branch, { detached }), git(cwd, 'rev-parse', 'HEAD'),
    ]);
    if (!matches) deny();
    return head;
  };
  let head;
  try {
    if (session.multi_repo) {
      head = Object.fromEntries(await Promise.all(session.multi_repo.repos.map(async ({ alias }) => {
        const member = session.repos[alias];
        if (!detached && member.branch !== session.branch) deny();
        return [alias, await check(member.path, member.worktree, session.branch)];
      })));
    } else head = await check(session.native_project, session.worktree, session.branch);
  } catch { deny(); }
  if (!current()) deny();
  return { instance: session.session_instance, cwd: session.worktree,
    ...(session.native_pin !== undefined ? { pin: session.native_pin, head } : {}) };
}

const LOGIN_NOTICE = 'Your login files did not load, so tools they set up may be missing.';

function loginEnvironment(service, abort, config) {
  const candidate = config.loginShell ?? os.userInfo().shell;
  const shell = ['bash', 'zsh'].includes(path.basename(candidate || '')) ? candidate : '/bin/bash';
  const begin = randomUUID(), end = randomUUID();
  const quote = value => "'" + value.replaceAll("'", "'\\''") + "'";
  const script = `process.stdout.write(${JSON.stringify(begin)}+JSON.stringify(process.env)+${JSON.stringify(end)})`;
  return new Promise(resolve => {
    const child = spawn(shell, ['-i', '-l', '-c', `${quote(process.execPath)} -e ${quote(script)}`],
      { env: service, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '', done = false;
    const finish = value => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      abort.removeEventListener('abort', cancelled);
      if (!value.env && child.pid) signalGroup(child.pid, 'SIGKILL');
      resolve(value);
    };
    const cancelled = () => finish({ cancelled: true });
    const timer = setTimeout(() => finish({ failed: true }), config.loginTimeoutMs ?? 10000);
    abort.addEventListener('abort', cancelled, { once: true });
    if (abort.aborted) cancelled();
    // A startup file may leave a background program holding stdout open, so the
    // shell's own exit and the end marker settle the read, not the pipe closing.
    let exited = false;
    const settle = closed => {
      const start = output.indexOf(begin), stop = output.indexOf(end, start + begin.length);
      if (!closed && (start < 0 || stop < 0)) return;
      try {
        if (start < 0 || stop < 0) throw Error('missing markers');
        const env = JSON.parse(output.slice(start + begin.length, stop));
        if (!env || Array.isArray(env) || typeof env !== 'object' || Object.values(env).some(v => typeof v !== 'string')) throw Error('invalid environment');
        finish({ env });
      } catch { finish({ failed: true }); }
      child.stdout.destroy();
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', data => {
      output += data;
      if (output.length > 4 * 1024 * 1024) finish({ failed: true });
      if (exited) settle(false);
    });
    child.once('error', () => finish({ failed: true }));
    child.once('exit', code => {
      if (code !== 0) return finish({ failed: true });
      exited = true;
      settle(false);
    });
    child.once('close', () => settle(true));
  });
}

function create(config, signal, turnSignal) {
  const jobs = new Map();
  const polls = new Map();
  const wakes = new Set();
  const parts = config.shellEnv;
  const separated = parts && parts.service && parts.session;
  const service = separated ? parts.service : null;
  const session = separated ? parts.session : null;
  const legacyEnv = separated ? null : { ...(parts || config.env) };
  const token = separated ? session.WHEELCHAIR_SESSION_TOKEN : legacyEnv.WHEELCHAIR_SESSION_TOKEN;
  let loginRead, loginAbort, cached, noticePending = false;
  async function environment(abort) {
    if (!separated) return legacyEnv;
    if (!cached) {
      if (!loginRead) {
        loginAbort = new AbortController();
        const loginService = { ...service };
        delete loginService.WHEELCHAIR_SESSION_TOKEN;
        const reading = loginEnvironment(loginService, loginAbort.signal, config);
        loginRead = reading;
        reading.then(result => {
          if (loginRead !== reading) return;
          loginRead = null;
          if (result.cancelled) return;
          const login = result.env || {};
          for (const key of Object.keys(session)) delete login[key];
          const env = { ...service, ...login };
          if (result.env && login.PATH !== undefined) {
            const entries = login.PATH.split(path.delimiter);
            for (const entry of (service.PATH || '').split(path.delimiter)) if (entry && !entries.includes(entry)) entries.push(entry);
            env.PATH = entries.join(path.delimiter);
          }
          Object.assign(env, session);
          cached = env;
          noticePending = !!result.failed;
        });
      }
      const cancelRead = () => loginAbort?.abort();
      abort.addEventListener('abort', cancelRead, { once: true });
      if (abort.aborted) cancelRead();
      let result;
      try { result = await loginRead; } finally { abort.removeEventListener('abort', cancelRead); }
      if (result.cancelled || abort.aborted) throw Error('inactive shell');
    }
    return cached;
  }
  const stop = job => {
    if (job.finished || !job.child.pid) return;
    signalGroup(job.child.pid, 'SIGTERM');
    job.timer = setTimeout(() => signalGroup(job.child.pid, 'SIGKILL'), 3000);
  };
  async function poll(job, waitMs, notice = '') {
    if (!wakes.delete(job.turn) && !job.finished) {
      if (!polls.has(job.turn)) polls.set(job.turn, new Set());
      const waiting = polls.get(job.turn);
      await new Promise(resolve => {
        const finish = () => {
          clearTimeout(timer);
          job.waiting.delete(finish);
          waiting.delete(finish);
          if (!waiting.size) polls.delete(job.turn);
          resolve();
        };
        const timer = setTimeout(finish, waitMs);
        job.waiting.add(finish);
        waiting.add(finish);
      });
    }
    const output = notice + job.output.toString().replaceAll(token, '[redacted]');
    return JSON.stringify({ job: job.id, running: !job.finished, exit: job.exit, signal: job.signal, output, truncated: job.truncated });
  }
  const run = async (turn, args) => {
    const abort = AbortSignal.any([signal, turnSignal(turn)]);
    if (abort.aborted) throw Error('inactive shell');
    if (args.job) {
      const job = jobs.get(args.job);
      if (!job || job.turn !== turn) throw Error('unknown shell job');
      return poll(job, 60000);
    }
    if ([...jobs.values()].filter(j => !j.finished).length >= 4) return JSON.stringify({ error: 'Wait for a running command first.' });
    if (jobs.size >= 16) jobs.delete([...jobs.values()].find(j => j.finished).id);
    const env = await environment(abort);
    if (abort.aborted) throw Error('inactive shell');
    if ([...jobs.values()].filter(j => !j.finished).length >= 4) return JSON.stringify({ error: 'Wait for a running command first.' });
    const notice = noticePending ? LOGIN_NOTICE + '\n' : '';
    noticePending = false;
    const child = spawn('/bin/bash', ['-c', args.command], { cwd: config.cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const started = Date.now();
    const job = { id: randomUUID(), child, turn, started, updated: started, bytes: 0,
      output: Buffer.alloc(0), truncated: false, waiting: new Set() };
    jobs.set(job.id, job);
    const cancel = () => stop(job);
    abort.addEventListener('abort', cancel, { once: true });
    const collect = data => {
      job.updated = Date.now();
      job.bytes += data.length;
      const bytes = Buffer.concat([job.output, data]);
      if (bytes.length > 32768) job.truncated = true;
      job.output = bytes.subarray(-32768);
    };
    child.stdout.on('data', collect);
    // Optional numeric progress on stderr. Never forward command text, arguments,
    // paths, test names or output to the hub. Retain at most one partial line.
    let partial = '';
    child.stderr.on('data', data => {
      collect(data);
      const lines = (partial + data.toString()).split(/\r?\n/);
      partial = lines.pop().slice(-100);
      for (const line of lines) {
        const match = /^::wheelchair-progress::(tests|suites|items|steps) (\d{1,9}) (\d{1,9})$/.exec(line);
        if (match && +match[3] && +match[2] <= +match[3])
          job.progress = { unit: match[1], done: +match[2], total: +match[3] };
      }
    });
    child.once('error', () => collect(Buffer.from('Command could not start')));
    child.once('close', (exit, sig) => {
      job.finished = true;
      job.exit = exit;
      job.signal = sig;
      clearTimeout(job.timer);
      abort.removeEventListener('abort', cancel);
      for (const finish of job.waiting) finish();
    });
    return poll(job, config.initialWaitMs ?? 20000, notice);
  };
  run.wake = turn => {
    const waiting = polls.get(turn);
    if (waiting) for (const finish of waiting) finish();
    else wakes.add(turn);
  };
  run.settled = turn => wakes.delete(turn);
  run.activity = turn => {
    const active = [...jobs.values()].filter(j => !j.finished && j.turn === turn);
    if (!active.length) return null;
    const progress = active.find(j => j.progress)?.progress;
    return { kind: 'shell', started: active[0].started, updated: Math.max(...active.map(j => j.updated)),
      bytes: active.reduce((sum, j) => sum + j.bytes, 0), count: active.length,
      ...(progress ? { progress } : {}) };
  };
  return run;
}

module.exports = { authorize, create };
