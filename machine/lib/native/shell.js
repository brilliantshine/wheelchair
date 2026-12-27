'use strict';

const { matches } = require('../thread-branch');

// This tool runs as the local user. Enrollment is a separate, machine-only
// grant for a particular repository. Provider preferences alone never grant it.
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { signalGroup } = require('../commands');

function eligible(options, session) {
  const connectors = require('../../../connectors');
  const provider = connectors.manifest(session.cli);
  return !!provider && session.permission_mode === 'bypass' && !session.assistant && !session.project_lead
    && !session.multi_repo && !session.project_lead_helper && !session.repos
    && matches(session.branch, session.thread_id) && !!session.worktree
    && (!provider.capabilities.sandbox || !connectors.machine(session.cli).sandboxed(session))
    && options.nativePilotBuilds === true && !options.nativeReadOnlyTools
    && Array.isArray(options.nativeShellProjects) && options.nativeShellProjects.includes(session.native_project)
    && require('./selection').enrolled(options, session.native_project)
    && (session.role === 'lead' || (session.role === 'sub-lead'
      && session.comparison_build?.mode === 'comparison' && !!session.comparison_instance
      && !!session.native_plan && (!session.comparison_capture_grant
        || (session.comparison_capture_grant.thread_id === session.thread_id
          && session.comparison_capture_grant.local_run_id === session.comparison_build.run_id
          && !!session.comparison_capture_sources?.length))));
}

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
  const realpath = require('node:fs/promises').realpath;
  const git = async (cwd, ...args) => (await exec('git', args, { cwd, timeout: 3000 })).stdout.trim();
  const check = async (project, cwd, branch) => {
    const [root, actualBranch, common, source, head] = await Promise.all([
      git(cwd, 'rev-parse', '--show-toplevel'), git(cwd, 'branch', '--show-current'),
      git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'),
      git(project, 'rev-parse', '--path-format=absolute', '--git-common-dir'), git(cwd, 'rev-parse', 'HEAD'),
    ]);
    if ((!detached && (!branch || actualBranch !== branch)) || await realpath(root) !== await realpath(cwd)
        || await realpath(common) !== await realpath(source)) deny();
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

function create(config, signal, turnSignal) {
  const jobs = new Map();
  const polls = new Map();
  const wakes = new Set();
  const env = { ...config.env };
  const stop = job => {
    if (job.finished || !job.child.pid) return;
    signalGroup(job.child.pid, 'SIGTERM');
    job.timer = setTimeout(() => signalGroup(job.child.pid, 'SIGKILL'), 3000);
  };
  async function poll(job, waitMs) {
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
    const output = job.output.toString().replaceAll(config.env.WHEELCHAIR_SESSION_TOKEN, '[redacted]');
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
    return poll(job, config.initialWaitMs ?? 20000);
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

module.exports = { eligible, authorize, create };
