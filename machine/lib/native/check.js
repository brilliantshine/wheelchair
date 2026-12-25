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

function aliases(repos, revision) {
  return Array.isArray(repos) && repos.length > 1 && new Set(repos).size === repos.length
    && revision && typeof revision === 'object' && !Array.isArray(revision)
    && repos.length === Object.keys(revision).length && repos.every(alias =>
      require('../multi-repo').validAlias(alias) && alias.toLowerCase() !== '.git'
      && Object.hasOwn(revision, alias) && valid(revision[alias]));
}

function assigned(config) {
  const check = config.check;
  const role = config.role === 'worker' ? !!check?.branch : config.role === 'verifier' && !check?.branch;
  const bound = config.role === 'verifier'
    ? (!!config.buildBinding || (config.buildBinding === undefined && config.standaloneVerifier === true))
    : !!config.buildBinding;
  return role && config.agentTools === 'sandbox-' + config.role
    && !!config.roleFile && bound && config.sandbox === 'read-only'
    && enabled(check?.binary) && !!check.root
    && (config.buildRepos === undefined ? valid(check.revision) : !!aliases(config.buildRepos, check.revision));
}

function args(group) {
  return ['--unshare-all', '--unshare-user', '--unshare-net', '--disable-userns', '--new-session',
    '--die-with-parent', '--cap-drop', 'ALL', '--clearenv', '--setenv', 'PATH', env.PATH,
    '--setenv', 'HOME', '/tmp/home', '--setenv', 'LANG', 'C.UTF-8',
    ...['/usr/bin', '/usr/lib', '/usr/lib64', '/usr/share'].flatMap(dir => ['--ro-bind', dir, dir]),
    '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib64', '/lib64',
    '--proc', '/proc', '--dev', '/dev', '--size', '134217728', '--tmpfs', '/tmp', '--dir', '/tmp/home',
    '--size', '536870912', '--tmpfs', '/work', '--chdir', '/work',
    // One input descriptor per member keeps pack boundaries independent.
    ...(group ? ['--size', '536870912', '--tmpfs', '/packs',
      ...group.flatMap((_, i) => ['--file', String(i + 4), '/packs/' + i])] : []),
    '--remount-ro', '/', '--'];
}

async function validate(check, cwd, signal) {
  if (await realpath(cwd) !== check.root) throw Error('invalid verification root');
  if (typeof check.revision === 'string') return validateMember(check, cwd, signal);
  for (const [alias, revision] of Object.entries(check.revision)) {
    const root = path.join(check.root, alias);
    await validateMember({ root, revision, branch: check.branch }, root, signal);
  }
}

async function validateMember({ root, revision, branch }, cwd, signal) {
  if (!valid(revision) || await realpath(cwd) !== root) throw Error('invalid verification root');
  const options = { cwd: root, env, signal, timeout: 5000 };
  const { stdout } = await exec('/usr/bin/git', ['rev-parse', '--show-toplevel', 'HEAD'], options);
  if (stdout !== root + '\n' + revision + '\n'
      || (await exec('/usr/bin/git', ['branch', '--show-current'], options)).stdout.trim() !== (branch || ''))
    throw Error('verification checkout changed');
}

async function prepare(session, project, binary) {
  if (!enabled(binary) || !['worker', 'verifier'].includes(session.role) || !session.created_worktree)
    throw Error('isolated verification unavailable');
  const root = await realpath(session.worktree);
  const worker = session.role === 'worker';
  const standaloneVerifier = session.role === 'verifier' && !session.comparison_build && !session.comparison_report;
  const check = { binary, root, revision: session.comparison_report?.revision };
  if (worker) {
    if (!session.branch) throw Error('worker branch unavailable');
    check.branch = session.branch;
  }
  const common = async cwd => realpath((await exec('/usr/bin/git',
    ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, env, timeout: 5000 })).stdout.trim());
  const head = async (cwd, source) => {
    if (await realpath(cwd) !== cwd || await common(source) !== await common(cwd)) throw Error('wrong verification repository');
    return (await exec('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd, env, timeout: 5000 })).stdout.trim();
  };
  if (session.multi_repo) {
    const { repos, primary } = session.multi_repo;
    if (!repos.some(r => r.alias === primary && r.path === project)) throw Error('wrong primary');
    const heads = Object.create(null);
    for (const { alias, path: source } of repos) {
      if (!require('../multi-repo').validAlias(alias) || alias.toLowerCase() === '.git'
          || session.repos?.[alias]?.worktree !== path.join(root, alias)
          || session.repos[alias].path !== source) throw Error('invalid verification member');
      heads[alias] = await head(session.repos[alias].worktree, source);
    }
    if (worker || standaloneVerifier) check.revision = heads;
    if (!aliases(repos.map(r => r.alias), check.revision)) throw Error('invalid verification revisions');
  } else {
    const current = await head(root, project);
    if (worker || standaloneVerifier) check.revision = current;
    if (!valid(check.revision)) throw Error('invalid verification revision');
  }
  await validate(check, session.worktree);
  await exec(binary, [...args(), '/usr/bin/true'], { env, cwd: '/', timeout: 5000 });
  return check;
}

// All shell interpretation, including setup, takes place inside Bubblewrap.
// Do not mount the host Git database, which contains unrelated revisions.
const setup = `
set -eu
unpack() {
  git init -q
  git index-pack --stdin >/dev/null
  printf '%s\\n' "$1" >.git/shallow
  git -c advice.detachedHead=false checkout -q --detach "$1"
  test "$(git rev-parse HEAD)" = "$1"
}
command=$1
shift
if [ "$#" -eq 1 ]; then
  unpack "$1"
else
  while [ "$#" -gt 0 ]; do
    mkdir -- "$1"
    (cd "/work/$1" && unpack "$2" <"/packs/$3")
    rm "/packs/$3"
    shift 3
  done
fi
printf 'ready\\n' >&3
exec 3>&-
exec /bin/sh -c "$command" </dev/null
`;

async function run(config, command, signal) {
  if (!assigned(config) || typeof command !== 'string' || !command.trim() || command.includes('\0')
      || Buffer.byteLength(command) > 8192) throw Error('invalid verification request');
  const check = structuredClone(config.check);
  const { root, revision, binary } = check;
  const stop = AbortSignal.any([signal, AbortSignal.timeout(80000)]);
  await validate(check, config.cwd, stop);
  const children = [];
  const exits = [];
  function start(file, argv, stdio, cwd = root) {
    const child = spawn(file, argv, { cwd, env, stdio, signal: stop, killSignal: 'SIGKILL' });
    children.push(child);
    exits.push(new Promise(resolve => {
      child.on('error', () => resolve(null));
      child.on('close', code => resolve(code));
    }));
    return child;
  }
  try {
    const group = config.buildRepos;
    const inputs = group ? group.flatMap((alias, i) => [alias, revision[alias], String(i)]) : [revision];
    const box = start(binary, [...args(group), '/usr/bin/prlimit', '--core=0', '--nofile=512', '--nproc=1024',
      '--cpu=75', '--', '/bin/sh', '-c', setup, 'check', command, ...inputs],
      [group ? 'ignore' : 'pipe', 'pipe', 'pipe', 'pipe', ...(group || []).map(() => 'pipe')]);
    // A failed setup may close a later member's stream before its pump starts.
    // Reject the result even when the other pipelines have already completed.
    let pipeFailed = false;
    for (const stream of box.stdio.slice(3)) stream.on('error', () => { pipeFailed = true; });
    let ready = '';
    box.stdio[3].on('data', chunk => { ready += chunk; });
    const chunks = [];
    let bytes = 0;
    for (const stream of [box.stdout, box.stderr]) stream.on('data', chunk => {
      if (bytes < 32768) chunks.push(chunk.subarray(0, 32768 - bytes));
      bytes += chunk.length;
    });
    for (const [i, alias] of (group || [null]).entries()) {
      const cwd = group ? path.join(root, alias) : root;
      const objects = start('/usr/bin/git', ['rev-list', '--no-walk', '--objects', '--no-object-names',
        group ? revision[alias] : revision], ['ignore', 'pipe', 'ignore'], cwd);
      const pack = start('/usr/bin/git', ['pack-objects', '--threads=1', '--stdout'], ['pipe', 'pipe', 'ignore'], cwd);
      await Promise.all([pipeline(objects.stdout, pack.stdin, { signal: stop }),
        pipeline(pack.stdout, group ? box.stdio[4 + i] : box.stdin, { signal: stop })]);
    }
    const [code, ...exported] = await Promise.all(exits);
    if (pipeFailed || exported.some(status => status !== 0) || ready !== 'ready\n' || !Number.isInteger(code))
      throw Error('isolated check did not complete');
    await validate(check, config.cwd, stop);
    return JSON.stringify({ revision, code, output: Buffer.concat(chunks).toString(), truncated: bytes > 32768 });
  } finally {
    for (const child of children) if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
    await Promise.all(exits);
  }
}
module.exports = { assigned, enabled, prepare, run };
