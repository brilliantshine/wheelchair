'use strict';

// This tool runs as the local user. Enrollment is a separate, machine-only
// grant for a particular repository. Provider preferences alone never grant it.
const { spawn, execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { realpath } = require('node:fs/promises');
const { randomUUID } = require('node:crypto');
const exec = promisify(execFile);

function eligible(options, session) {
  return session.permission_mode === 'bypass' && !session.assistant && !session.project_lead
    && !session.multi_repo && !session.project_lead_helper && !session.repos
    && session.branch === 'wc/' + session.thread_id && !!session.worktree
    && (session.cli !== 'codex' || session.codex_mode === 'unrestricted')
    && options.nativePilotBuilds === true && !options.nativeReadOnlyTools
    && Array.isArray(options.nativeShellProjects) && options.nativeShellProjects.includes(session.native_project)
    && require('./selection').enrolled(options, session.native_project)
    && (session.role === 'lead' || (session.role === 'sub-lead'
      && session.comparison_build?.mode === 'comparison' && !!session.comparison_instance
      && !session.comparison_capture_grant && !!session.native_plan));
}

async function authorize(service, session) {
  const owners = service.nativeOwners;
  const owner = owners.owners.get(session.name);
  const current = () => session.transport === 'native' && eligible(service.options, session)
    && session.status === 'ready' && service.sessions[session.name] === session && owners.matches(owner, session)
    && !owner.stopped && !session.archived_pending && !service.archiveFenced(session.thread_id)
    && (session.role === 'lead' ? owner.restartProject === session.native_project
      : owner.buildBinding && owner.buildBinding === require('./build').binding(session) && session.comparison_launch === 'started');
  const deny = () => { throw Object.assign(Error('coordinator shell unavailable'), { status: 403 }); };
  if (!current()) deny();
  const git = async (cwd, ...args) => (await exec('git', args, { cwd, timeout: 3000 })).stdout.trim();
  const common = async dir => realpath(await git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  const cwd = session.worktree;
  const [root, branch, repo, source] = await Promise.all([git(cwd, 'rev-parse', '--show-toplevel'),
    git(cwd, 'branch', '--show-current'), common(cwd), common(session.native_project)]);
  if (branch !== session.branch || repo !== source || root !== await realpath(cwd) || !current()) deny();
  return { instance: session.session_instance, cwd: session.worktree };
}

function create(config, signal, turnSignal) {
  const jobs = new Map();
  const env = { ...config.env };
  delete env.WHEELCHAIR_TOOL_FILE;
  const stop = job => {
    if (job.finished || !job.child.pid) return;
    const kill = sig => {
      try { process.kill(-job.child.pid, sig); } catch (e) { if (e.code !== 'ESRCH') throw e; }
    };
    kill('SIGTERM');
    job.timer = setTimeout(() => kill('SIGKILL'), 3000);
  };
  async function poll(job) {
    let timer;
    try { await Promise.race([job.done, new Promise(resolve => { timer = setTimeout(resolve, 20000); })]); }
    finally { clearTimeout(timer); }
    const output = job.output.toString().replaceAll(config.env.WHEELCHAIR_SESSION_TOKEN, '[redacted]');
    return JSON.stringify({ job: job.id, running: !job.finished, exit: job.exit, signal: job.signal, output, truncated: job.truncated });
  }
  return async (turn, args) => {
    const abort = AbortSignal.any([signal, turnSignal(turn)]);
    if (abort.aborted) throw Error('inactive shell');
    if (args.job) {
      const job = jobs.get(args.job);
      if (!job || job.turn !== turn) throw Error('unknown shell job');
      return poll(job);
    }
    if ([...jobs.values()].filter(j => !j.finished).length >= 4) return JSON.stringify({ error: 'Wait for a running command first.' });
    if (jobs.size >= 16) jobs.delete([...jobs.values()].find(j => j.finished).id);
    const child = spawn('/bin/bash', ['-c', args.command], { cwd: config.cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const job = { id: randomUUID(), child, turn, output: Buffer.alloc(0), truncated: false };
    jobs.set(job.id, job);
    const cancel = () => stop(job);
    abort.addEventListener('abort', cancel, { once: true });
    const collect = data => {
      const bytes = Buffer.concat([job.output, data]);
      if (bytes.length > 32768) job.truncated = true;
      job.output = bytes.subarray(-32768);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    job.done = new Promise(resolve => {
      child.once('error', () => collect(Buffer.from('Command could not start')));
      child.once('close', (exit, sig) => {
        job.finished = true;
        job.exit = exit;
        job.signal = sig;
        clearTimeout(job.timer);
        abort.removeEventListener('abort', cancel);
        resolve();
      });
    });
    return poll(job);
  };
}

module.exports = { eligible, authorize, create };
