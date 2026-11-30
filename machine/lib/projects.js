'use strict';
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
function expandPath(value) {
  if (typeof value !== 'string' || value.includes('\0') || /^~[^/]/.test(value))
    fail('invalid path');
  const p =
    value === '~'
      ? os.homedir()
      : value.startsWith('~/')
        ? path.join(os.homedir(), value.slice(2))
        : value;
  return p.length > 1 ? p.replace(/\/+$/, '') || '/' : p;
}
const nameOk = (n) =>
  typeof n === 'string' &&
  /^[A-Za-z0-9._-]+$/.test(n) &&
  !n.includes('..') &&
  n !== '.' &&
  n !== '..';
const isWithinRoot = (root, target) =>
  target === root ||
  (root === '/' ? target.startsWith('/') : target.startsWith(root + path.sep));
async function resolveNearestExistingReal(target) {
  let p = path.resolve(target),
    parts = [];
  while (true) {
    try {
      return path.join(await fs.realpath(p), ...parts);
    } catch (e) {
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') throw e;
      const parent = path.dirname(p);
      if (parent === p) throw e;
      parts.unshift(path.basename(p));
      p = parent;
    }
  }
}
async function isInsideGitMetadata(target) {
  let p = await resolveNearestExistingReal(target);
  while (true) {
    if (path.basename(p) === '.git') return true;
    try {
      if (
        (await fs.stat(path.join(p, 'HEAD'))).isFile() &&
        (await fs.stat(path.join(p, 'objects'))).isDirectory() &&
        (await fs.stat(path.join(p, 'refs'))).isDirectory()
      )
        return true;
    } catch {}
    const parent = path.dirname(p);
    if (parent === p) return false;
    p = parent;
  }
}
async function readableRoot(value) {
  const root = expandPath(value);
  if (!path.isAbsolute(root)) fail('default folder must be absolute');
  try {
    const real = await fs.realpath(root);
    if (!(await fs.stat(real)).isDirectory())
      fail('default folder must be a directory');
    await fs.access(real, constants.R_OK);
    return real;
  } catch (e) {
    if (e.status) throw e;
    if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(e.code))
      fail('default folder must be an accessible directory');
    throw e;
  }
}
async function resolveDestination(raw, defaultFolder) {
  if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0'))
    fail('path is required');
  let candidate;
  if (!raw.startsWith('/') && !raw.startsWith('~')) {
    const rel = raw.trim().replace(/\/+$/, '');
    if (!rel || rel.split('/').some((s) => !s || s.startsWith('.')))
      fail('invalid relative path');
    if (!defaultFolder)
      fail(
        'Set a default project folder in Settings or enter a destination folder.',
      );
    const root = expandPath(defaultFolder);
    if (!path.isAbsolute(root)) fail('default folder must be absolute');
    const real = await readableRoot(root);
    candidate = path.join(root, rel);
    if (!isWithinRoot(real, await resolveNearestExistingReal(candidate)))
      fail('path is outside the default project folder');
  } else candidate = expandPath(raw);
  if (!nameOk(path.basename(candidate))) fail('invalid project name');
  if (await isInsideGitMetadata(candidate)) fail('path is inside git metadata');
  return candidate;
}
function parseGitHubRepo(input) {
  if (typeof input !== 'string') return null;
  const s = input.trim();
  if (/\s/.test(s)) return null;
  let m,
    protocol = null;
  if ((m = s.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/?$/i)))
    protocol = 'https';
  else if (
    (m = s.match(
      /^(?:git@github\.com:|ssh:\/\/git@github\.com\/)([^/]+)\/([^/]+)\/?$/i,
    ))
  )
    protocol = 'ssh';
  else m = s.match(/^([^/:?#]+)\/([^/:?#]+)\/?$/);
  if (!m) return null;
  const owner = m[1],
    repo = m[2].replace(/\.git$/i, '');
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner) || !nameOk(repo))
    return null;
  return { owner, repo, slug: `${owner}/${repo}`.toLowerCase(), protocol };
}
function runWithDeadline(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    let child,
      out = '',
      err = '',
      timedOut = false,
      escalation;
    try {
      child = spawn(cmd, args, {
        ...opts,
        timeout: undefined,
        timeoutMs: undefined,
        detached: process.platform !== 'win32',
        stdio: ['ignore', 'pipe', 'pipe'],
        env:
          cmd === 'gh'
            ? {
                ...process.env,
                ...opts.env,
                GIT_TERMINAL_PROMPT: '0',
                GH_HOST: 'github.com',
              }
            : { ...process.env, ...opts.env, GIT_TERMINAL_PROMPT: '0' },
      });
    } catch (e) {
      return resolve({ ok: false, stderr: e.message, stdout: '' });
    }
    const kill = (signal) => {
      try {
        if (process.platform !== 'win32') process.kill(-child.pid, signal);
        else child.kill(signal);
      } catch {}
    };
    const timer = setTimeout(
      () => {
        timedOut = true;
        kill('SIGTERM');
        escalation = setTimeout(() => kill('SIGKILL'), 2000);
      },
      Math.max(1, opts.timeoutMs || 15000),
    );
    child.stdout.on('data', (d) => {
      out += d;
    });
    child.stderr.on('data', (d) => {
      err += d;
    });
    child.on('error', (e) => {
      err += e.message;
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      clearTimeout(escalation);
      resolve({
        ok: code === 0 && !timedOut,
        code,
        timedOut,
        stdout: out,
        stderr: err,
      });
    });
  });
}
async function resolveGitProtocol(
  input,
  runCmd = runWithDeadline,
  timeoutMs = 15000,
) {
  if (input === 'ssh' || input === 'https') return input;
  const r = await runCmd(
    'gh',
    ['config', 'get', 'git_protocol', '--host', 'github.com'],
    { timeoutMs, env: { ...process.env, GH_HOST: 'github.com' } },
  );
  return r.ok && ['ssh', 'https'].includes(r.stdout.trim())
    ? r.stdout.trim()
    : 'https';
}
const cloneUrlFor = (name, protocol) =>
  protocol === 'ssh'
    ? `git@github.com:${name}.git`
    : `https://github.com/${name}.git`;
async function readGitHubOrigin(repo, runCmd = runWithDeadline) {
  for (const args of [
    ['remote', 'get-url', 'origin'],
    ['config', '--get', 'remote.origin.url'],
  ]) {
    const r = await runCmd('git', ['-C', repo, ...args], { timeoutMs: 15000 });
    const parsed = r.ok && parseGitHubRepo(r.stdout.trim());
    if (parsed) return parsed.slug;
  }
  return null;
}
const hasGit = (p) =>
  fs.lstat(path.join(p, '.git')).then(
    () => true,
    () => false,
  );
async function scanProjects(folder, maxDepth = 3) {
  const dir = expandPath(folder);
  if (!path.isAbsolute(dir)) fail('folder must be an absolute path');
  const root = await fs.realpath(dir);
  if (!(await fs.stat(root)).isDirectory())
    throw Object.assign(new Error('not a directory'), { code: 'ENOTDIR' });
  const found = [],
    seen = new Map([[root, 0]]),
    foundReal = new Set();
  async function walk(parent, depth) {
    const names = await fs.readdir(parent);
    for (const name of names.sort()) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const full = path.join(parent, name);
      let real;
      try {
        real = await fs.realpath(full);
        if (
          !isWithinRoot(root, real) ||
          (seen.has(real) && seen.get(real) <= depth) ||
          !(await fs.stat(real)).isDirectory()
        )
          continue;
      } catch {
        continue;
      }
      seen.set(real, depth);
      if (await hasGit(full)) {
        if (nameOk(name) && !foundReal.has(real)) {
          foundReal.add(real);
          found.push({ name, path: full });
        }
      } else if (depth < maxDepth) {
        try {
          await walk(full, depth + 1);
        } catch {}
      }
    }
  }
  if (maxDepth > 0) await walk(dir, 1);
  return found.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
async function findCatalogDuplicate(
  {
    defaultFolder,
    knownPaths = [],
    pathCheckPaths,
    disconnectedPaths = [],
    targetPath,
    targetOrigin,
    pathFirst,
  },
  runCmd = runWithDeadline,
) {
  const real = async (p) => {
    try {
      return await fs.realpath(expandPath(p));
    } catch {
      try {
        return await resolveNearestExistingReal(expandPath(p));
      } catch {
        return null;
      }
    }
  };
  const disconnected = new Set();
  for (const p of Array.isArray(disconnectedPaths) ? disconnectedPaths : []) {
    const r = await real(p);
    if (r) disconnected.add(r);
    try {
      disconnected.add(path.resolve(expandPath(p)));
    } catch {}
  }
  let scanned = [];
  if (defaultFolder)
    try {
      scanned = await scanProjects(defaultFolder);
    } catch {}
  const eligible = new Set();
  for (const p of [
    ...scanned.map((x) => x.path),
    ...(Array.isArray(pathCheckPaths) ? pathCheckPaths : []),
  ]) {
    const r = await real(p);
    if (r) eligible.add(r);
  }
  const candidates = [],
    seen = new Set();
  for (const p of [
    ...scanned.map((x) => x.path),
    ...(Array.isArray(knownPaths) ? knownPaths : []),
  ]) {
    try {
      const expanded = expandPath(p),
        r = await fs.realpath(expanded);
      if (
        seen.has(r) ||
        disconnected.has(r) ||
        disconnected.has(path.resolve(expanded)) ||
        !(await fs.stat(r)).isDirectory() ||
        !(await hasGit(expanded))
      )
        continue;
      seen.add(r);
      candidates.push({ path: expanded, real: r });
    } catch {}
  }
  const target = targetPath ? await real(targetPath) : null;
  const project = async (c) => ({
    path: c.path,
    name: path.basename(c.path),
    origin: await readGitHubOrigin(c.path, runCmd),
  });
  const byPath = async () => {
    const c = candidates.find(
      (c) =>
        c.real === target &&
        (!Array.isArray(pathCheckPaths) || eligible.has(c.real)),
    );
    if (!c) return null;
    const p = await project(c);
    if (
      !pathFirst &&
      (typeof targetOrigin !== 'string' || p.origin !== targetOrigin)
    )
      return null;
    return { reason: 'path', project: p };
  };
  const byOrigin = async () => {
    if (typeof targetOrigin !== 'string') return null;
    for (const c of candidates) {
      if (pathFirst && c.real === target) continue;
      const p = await project(c);
      if (p.origin === targetOrigin) return { reason: 'origin', project: p };
    }
    return null;
  };
  return pathFirst
    ? (await byPath()) || (await byOrigin())
    : (await byOrigin()) || (await byPath());
}
async function browse(params) {
  try {
    return await browseDirectory(params);
  } catch (e) {
    if (['ENOENT', 'ENOTDIR', 'EACCES'].includes(e.code))
      fail('folder is not accessible');
    throw e;
  }
}
async function browseDirectory(params) {
  const root = expandPath(params.get('root') || '');
  if (!path.isAbsolute(root)) fail('root must be an absolute path');
  const rootReal = await fs.realpath(root),
    target = expandPath(params.get('path') || root),
    targetReal = await fs.realpath(target);
  if (!isWithinRoot(rootReal, targetReal))
    fail('path is outside the default project folder');
  const rel = path.relative(rootReal, targetReal);
  const depth = rel ? rel.split(path.sep).length : 0;
  if (depth > 3) fail('path is outside the default project folder');
  const dirs = [];
  for (const name of depth === 3 ? [] : await fs.readdir(targetReal)) {
    if (name.startsWith('.') || name === 'node_modules') continue;
    try {
      const child = await fs.realpath(path.join(targetReal, name));
      if (
        !isWithinRoot(rootReal, child) ||
        !(await fs.stat(child)).isDirectory()
      )
        continue;
      dirs.push({ name, path: child, is_git: await hasGit(child) });
    } catch {}
  }
  dirs.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return {
    root: rootReal,
    path: targetReal,
    parent: targetReal === rootReal ? null : path.dirname(targetReal),
    dirs,
  };
}
async function checkDuplicate(body, run = runWithDeadline) {
  const p = expandPath(body.path);
  if (
    !path.isAbsolute(p) ||
    !nameOk(path.basename(p)) ||
    !(await fs.stat(p).then(
      (s) => s.isDirectory(),
      () => false,
    )) ||
    !(await hasGit(p))
  )
    fail('path must be a valid git repository');
  const origin = await readGitHubOrigin(p, run),
    match = await findCatalogDuplicate(
      {
        defaultFolder: body.default_folder,
        knownPaths: body.known_paths,
        pathCheckPaths: body.saved_paths,
        disconnectedPaths: body.disconnected_paths,
        targetPath: p,
        targetOrigin: origin,
        pathFirst: true,
      },
      run,
    );
  return match
    ? { duplicate: true, ...match }
    : { duplicate: false, path: p, origin };
}
async function setup(body, mode, run = runWithDeadline) {
  const end = Date.now() + 110000;
  const cmd = (bin, args, cap = 15000) =>
    run(bin, args, {
      timeoutMs: Math.max(
        1,
        Math.min(
          typeof cap === 'number' ? cap : cap.timeoutMs || 15000,
          end - Date.now() - 20000,
        ),
      ),
      ...(bin === 'gh'
        ? { env: { ...process.env, GH_HOST: 'github.com' } }
        : {}),
    });
  const errorText = (r) =>
    (r.stderr || '').trim().split('\n').pop() || 'Command failed';
  let dest, slug, repoName, cloneUrl, login;
  if (mode === 'clone') {
    const parsed = parseGitHubRepo(body.url);
    if (!parsed)
      fail(
        'Enter a valid GitHub repository URL (e.g. https://github.com/owner/repo).',
      );
    const view = await cmd('gh', [
      'repo',
      'view',
      `${parsed.owner}/${parsed.repo}`,
      '--json',
      'nameWithOwner,isEmpty,defaultBranchRef',
    ]);
    if (!view.ok)
      fail(
        `GitHub repository ${parsed.owner}/${parsed.repo} was not found or is not accessible with this machine's gh login.`,
      );
    let data;
    try {
      data = JSON.parse(view.stdout);
    } catch {
      fail('Invalid GitHub repository response.', 502);
    }
    const canonical = parseGitHubRepo(data.nameWithOwner);
    if (!canonical) fail('Invalid GitHub repository response.', 502);
    if (data.isEmpty === true || !data.defaultBranchRef)
      fail(
        `GitHub repository ${data.nameWithOwner} is empty (no commits yet). Push an initial commit to it first, or delete it on GitHub and use New project.`,
      );
    slug = canonical.slug;
    repoName = canonical.repo;
    cloneUrl = cloneUrlFor(
      data.nameWithOwner,
      await resolveGitProtocol(parsed.protocol, cmd),
    );
    if (
      body.folder === undefined ||
      (typeof body.folder === 'string' && !body.folder.trim())
    ) {
      if (!body.default_folder)
        fail(
          'Set a default project folder in Settings or enter a destination folder.',
        );
      const root = expandPath(body.default_folder),
        rootReal = await readableRoot(root);
      if (
        !path.isAbsolute(root) ||
        !isWithinRoot(rootReal, await resolveNearestExistingReal(root))
      )
        fail('invalid default folder');
      dest = path.join(root, repoName);
      if (!isWithinRoot(rootReal, await resolveNearestExistingReal(dest)))
        fail('path is outside the default project folder');
      if (await isInsideGitMetadata(dest)) fail('path is inside git metadata');
    } else dest = await resolveDestination(body.folder, body.default_folder);
  } else {
    if (
      body.visibility !== undefined &&
      !['private', 'public'].includes(body.visibility)
    )
      fail('visibility must be private or public');
    dest = await resolveDestination(body.path, body.default_folder);
    const user = await cmd('gh', ['api', 'user', '--jq', '.login']);
    if (!user.ok || !user.stdout.trim())
      fail('GitHub CLI (gh) is not signed in on this machine.');
    login = user.stdout.trim();
    repoName = path.basename(dest);
    if (!parseGitHubRepo(`${login}/${repoName}`))
      fail('invalid GitHub login or project name');
    slug = `${login}/${repoName}`.toLowerCase();
  }
  const info = await fs.stat(dest).catch((e) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
  if (mode === 'init' && info) {
    if (!info.isDirectory()) fail(`${dest} is not a directory.`);
    if (await hasGit(dest)) {
      const origin = await readGitHubOrigin(dest, cmd);
      if (!origin)
        fail(
          `${dest} is already a git repository with no GitHub origin remote. Add a GitHub origin first, then use Save existing folder.`,
          409,
        );
      return {
        status: 200,
        body: {
          duplicate: true,
          reason: 'path',
          project: { path: dest, name: repoName, origin },
        },
      };
    }
    if ((await fs.readdir(dest)).length)
      fail(
        `${dest} already has files. Pick an empty or new folder, or initialize and push it first and use Save existing folder.`,
        409,
      );
  }
  const match = await findCatalogDuplicate(
    {
      defaultFolder: body.default_folder,
      knownPaths: body.known_paths,
      disconnectedPaths: body.disconnected_paths,
      targetPath: dest,
      targetOrigin: slug,
      pathFirst: false,
    },
    cmd,
  );
  if (match) return { status: 200, body: { duplicate: true, ...match } };
  if (mode === 'clone' && info) {
    if (info.isDirectory() && (await hasGit(dest))) {
      const origin = await readGitHubOrigin(dest, cmd);
      if (origin === slug)
        return {
          status: 200,
          body: {
            duplicate: true,
            reason: 'path',
            project: { path: dest, name: path.basename(dest), origin },
          },
        };
      fail(`${dest} already contains a different git repository.`, 409);
    }
    if (!info.isDirectory() || (await fs.readdir(dest)).length)
      fail(`${dest} already exists and is not empty.`, 409);
  }
  if (mode === 'init') {
    const view = await cmd('gh', [
      'repo',
      'view',
      `${login}/${repoName}`,
      '--json',
      'nameWithOwner',
    ]);
    if (view.ok)
      fail(
        `GitHub repository ${login}/${repoName} already exists. Use Clone from GitHub if it has commits, or delete the empty repository on GitHub first.`,
        409,
      );
    if (
      view.timedOut ||
      !/not found|could not resolve to a repository|404/i.test(
        view.stderr || '',
      )
    )
      fail(errorText(view), 502);
    cloneUrl = cloneUrlFor(
      `${login}/${repoName}`,
      await resolveGitProtocol(null, cmd),
    );
  }
  const parents = [];
  let createdDest = false,
    createdGit = false,
    createdReadme = false;
  async function makeParents(p) {
    const missing = [];
    let cur = path.dirname(p);
    while (
      !(await fs.stat(cur).then(
        () => true,
        () => false,
      ))
    ) {
      missing.unshift(cur);
      cur = path.dirname(cur);
    }
    for (const d of missing) {
      await fs.mkdir(d);
      parents.push(d);
    }
  }
  async function rollback() {
    if (mode === 'clone') {
      if (!info) await fs.rm(dest, { recursive: true, force: true });
      else
        for (const n of await fs.readdir(dest).catch(() => []))
          await fs.rm(path.join(dest, n), { recursive: true, force: true });
    } else {
      if (createdGit)
        await fs.rm(path.join(dest, '.git'), { recursive: true, force: true });
      if (createdReadme)
        await fs.rm(path.join(dest, 'README.md'), { force: true });
      if (createdDest) await fs.rmdir(dest).catch(() => {});
    }
    for (const p of parents.reverse()) await fs.rmdir(p).catch(() => {});
  }
  try {
    await makeParents(dest);
    if (mode === 'clone') {
      const r = await cmd('git', ['clone', cloneUrl, dest], 90000);
      if (!r.ok) {
        await rollback();
        fail(
          r.timedOut
            ? 'Clone timed out before finishing. For very large repositories, clone it in a terminal and use Save existing folder.'
            : errorText(r),
          r.timedOut ? 504 : 502,
        );
      }
    } else {
      if (!info) {
        await fs.mkdir(dest);
        createdDest = true;
      }
      createdGit = true;
      let r = await cmd('git', ['-C', dest, 'init', '-b', 'main']);
      if (!r.ok) throw new Error(errorText(r));
      createdReadme = true;
      await fs.writeFile(path.join(dest, 'README.md'), `# ${repoName}\n`);
      const name = await cmd('git', ['-C', dest, 'config', 'user.name']),
        email = await cmd('git', ['-C', dest, 'config', 'user.email']);
      r = await cmd('git', ['-C', dest, 'add', '--', 'README.md']);
      if (!r.ok) throw new Error(errorText(r));
      const identity =
        !name.ok || !name.stdout.trim() || !email.ok || !email.stdout.trim()
          ? ['-c', 'user.name=wheelchair', '-c', 'user.email=wheelchair@local']
          : [];
      r = await cmd('git', [
        '-C',
        dest,
        ...identity,
        '-c',
        'commit.gpgsign=false',
        'commit',
        '-m',
        'Initial commit',
      ]);
      if (!r.ok) throw new Error(errorText(r));
      r = await cmd(
        'gh',
        [
          'repo',
          'create',
          `${login}/${repoName}`,
          `--${body.visibility || 'private'}`,
        ],
        30000,
      );
      if (!r.ok) {
        await rollback();
        fail(
          r.timedOut
            ? `GitHub repository creation timed out. Check https://github.com/${login}/${repoName}.`
            : errorText(r),
          r.timedOut ? 504 : 502,
        );
      }
      r = await cmd('git', ['-C', dest, 'remote', 'add', 'origin', cloneUrl]);
      if (r.ok)
        r = await cmd(
          'git',
          ['-C', dest, 'push', '-u', 'origin', 'main'],
          60000,
        );
      if (!r.ok)
        fail(
          `GitHub repository https://github.com/${login}/${repoName} was created, but pushing ${dest} failed: ${errorText(r)}`,
          502,
        );
    }
  } catch (e) {
    if (e.status) throw e;
    await rollback();
    fail(e.message, 502);
  }
  return {
    status: 201,
    body: {
      duplicate: false,
      project: { path: dest, name: path.basename(dest), origin: slug },
    },
  };
}
module.exports = {
  expandPath,
  nameOk,
  isWithinRoot,
  resolveNearestExistingReal,
  isInsideGitMetadata,
  resolveDestination,
  parseGitHubRepo,
  resolveGitProtocol,
  cloneUrlFor,
  runWithDeadline,
  readGitHubOrigin,
  scanProjects,
  hasGit,
  findCatalogDuplicate,
  browse,
  checkDuplicate,
  setup,
};
