'use strict';

// The host exports only the pinned commit and its tree. No host checkout,
// account files, session token or Git configuration enter the namespace.
const { spawn, execFile } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { promisify } = require('node:util');
const { realpath } = require('node:fs/promises');
const path = require('node:path');
const exec = promisify(execFile);
const env = { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' };
const valid = revision => typeof revision === 'string' && /^[a-f0-9]{40}$/.test(revision);
function enabled(binary) {
  return process.platform === 'linux' && typeof binary === 'string' && path.isAbsolute(binary)
    && path.basename(binary) === 'bwrap' && !binary.includes('\0');
}

function assigned(config) {
  const check = config.check;
  const role = config.role === 'worker' ? !!check?.branch : config.role === 'verifier' && !check?.branch;
  return role && config.agentTools === 'sandbox-' + config.role
    && !!config.roleFile && !!config.buildBinding && config.sandbox === 'read-only'
    && enabled(check?.binary) && valid(check.revision) && !!check.root && !config.buildRepos;
}

function args() {
  return ['--unshare-all', '--unshare-user', '--unshare-net', '--disable-userns', '--new-session',
    '--die-with-parent', '--cap-drop', 'ALL', '--clearenv', '--setenv', 'PATH', env.PATH,
    '--setenv', 'HOME', '/tmp/home', '--setenv', 'LANG', 'C.UTF-8',
    ...['/usr/bin', '/usr/lib', '/usr/lib64', '/usr/share'].flatMap(dir => ['--ro-bind', dir, dir]),
    '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
    '--proc', '/proc', '--dev', '/dev', '--size', '134217728', '--tmpfs', '/tmp', '--dir', '/tmp/home',
    '--size', '536870912', '--tmpfs', '/work', '--chdir', '/work', '--remount-ro', '/', '--'];
}

async function validate({ root, revision, branch }, cwd, signal) {
  if (!valid(revision) || await realpath(cwd) !== root) throw Error('invalid verification root');
  const options = { cwd: root, env, signal, timeout: 5000 };
  const { stdout } = await exec('/usr/bin/git', ['rev-parse', '--show-toplevel', 'HEAD'], options);
  if (stdout !== root + '\n' + revision + '\n'
      || (await exec('/usr/bin/git', ['branch', '--show-current'], options)).stdout.trim() !== (branch || ''))
    throw Error('verification checkout changed');
}

async function prepare(session, project, binary) {
  if (!enabled(binary) || session.multi_repo || !['worker', 'verifier'].includes(session.role) || !session.created_worktree)
    throw Error('isolated verification unavailable');
  const check = { binary, root: await realpath(session.worktree), revision: session.comparison_report?.revision };
  if (session.role === 'worker') {
    if (!session.branch || session.codex_mode !== 'sandboxed') throw Error('worker branch unavailable');
    check.branch = session.branch;
    check.revision = (await exec('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd: check.root, env, timeout: 5000 })).stdout.trim();
  }
  await validate(check, session.worktree);
  const common = async cwd => realpath((await exec('/usr/bin/git',
    ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, env, timeout: 5000 })).stdout.trim());
  if (await common(project) !== await common(check.root)) throw Error('wrong verification repository');
  await exec(binary, [...args(), '/usr/bin/true'], { env, cwd: '/', timeout: 5000 });
  return check;
}

// All shell interpretation, including setup, takes place inside Bubblewrap.
// Do not mount the host Git database, which contains unrelated revisions.
const setup = `
set -eu
git init -q
git index-pack --stdin >/dev/null
printf '%s\\n' "$1" >.git/shallow
git -c advice.detachedHead=false checkout -q --detach "$1"
test "$(git rev-parse HEAD)" = "$1"
printf 'ready\\n' >&3
exec 3>&-
exec /bin/sh -c "$2" </dev/null
`;

async function run(config, command, signal) {
  if (!assigned(config) || typeof command !== 'string' || !command.trim() || command.includes('\0')
      || Buffer.byteLength(command) > 8192) throw Error('invalid verification request');
  const { root, revision, binary } = config.check;
  const stop = AbortSignal.any([signal, AbortSignal.timeout(80000)]);
  await validate(config.check, config.cwd, stop);
  const children = [];
  const exits = [];
  function start(file, argv, stdio) {
    const child = spawn(file, argv, { cwd: root, env, stdio, signal: stop, killSignal: 'SIGKILL' });
    children.push(child);
    exits.push(new Promise(resolve => {
      child.on('error', () => resolve(null));
      child.on('close', code => resolve(code));
    }));
    return child;
  }
  try {
    const objects = start('/usr/bin/git', ['rev-list', '--no-walk', '--objects', '--no-object-names', revision],
      ['ignore', 'pipe', 'ignore']);
    const pack = start('/usr/bin/git', ['pack-objects', '--threads=1', '--stdout'], ['pipe', 'pipe', 'ignore']);
    const box = start(binary, [...args(), '/usr/bin/prlimit', '--core=0', '--nofile=512', '--nproc=1024',
      '--cpu=75', '--', '/bin/sh', '-c', setup, 'check', revision, command], ['pipe', 'pipe', 'pipe', 'pipe']);
    let ready = '';
    box.stdio[3].on('data', chunk => { ready += chunk; });
    const chunks = [];
    let bytes = 0;
    for (const stream of [box.stdout, box.stderr]) stream.on('data', chunk => {
      if (bytes < 32768) chunks.push(chunk.subarray(0, 32768 - bytes));
      bytes += chunk.length;
    });
    await Promise.all([pipeline(objects.stdout, pack.stdin, { signal: stop }),
      pipeline(pack.stdout, box.stdin, { signal: stop })]);
    const [listed, packed, code] = await Promise.all(exits);
    if (listed !== 0 || packed !== 0 || ready !== 'ready\n' || !Number.isInteger(code))
      throw Error('isolated check did not complete');
    await validate(config.check, config.cwd, stop);
    return JSON.stringify({ revision, code, output: Buffer.concat(chunks).toString(), truncated: bytes > 32768 });
  } finally {
    for (const child of children) if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
    await Promise.all(exits);
  }
}
module.exports = { assigned, enabled, prepare, run };
