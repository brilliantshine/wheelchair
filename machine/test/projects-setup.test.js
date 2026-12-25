'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const p = require('../lib/projects');

test('GitHub parsing and containment', () => {
  assert.deepEqual(p.parseGitHubRepo(' git@github.com:Owner/Repo.git '), {
    owner: 'Owner',
    repo: 'Repo',
    slug: 'owner/repo',
    protocol: 'ssh',
  });
  for (const value of [
    'https://evil.com/a/b',
    'a/b/c',
    'a/../b',
    'a/b?x',
    'a/b c',
  ])
    assert.equal(p.parseGitHubRepo(value), null);
  assert.equal(p.isWithinRoot('/', '/a'), true);
  assert.equal(p.isWithinRoot('/a', '/ab'), false);
});
test('discovery, browse and destination stay contained', async () => {
  const root = await makeTemp('projects-');
  const outside = await makeTemp('outside-');
  await fs.mkdir(path.join(root, 'Client Work', 'group', 'repo', '.git'), {
    recursive: true,
  });
  await fs.mkdir(
    path.join(root, 'Client Work', 'group', 'repo', 'nested', '.git'),
    { recursive: true },
  );
  await fs.mkdir(path.join(outside, '.git'));
  await fs.symlink(outside, path.join(root, 'outside'));
  await fs.symlink(
    path.join(root, 'Client Work', 'group', 'repo', '.git'),
    path.join(root, 'metadata'),
  );
  assert.equal(
    await p.isInsideGitMetadata(path.join(root, 'metadata', 'new')),
    true,
  );
  assert.deepEqual(
    (await p.scanProjects(root)).map((x) => x.name),
    ['repo'],
  );
  const result = await p.browse(new URLSearchParams({ root }));
  assert.deepEqual(
    result.dirs.map((x) => x.name),
    ['Client Work', 'metadata'],
  );
  assert.equal(result.parent, null);
  await assert.rejects(p.resolveDestination('../escape', root));
  await assert.rejects(
    p.resolveDestination('a//b', root),
    (e) => e.status === 400,
  );
  await assert.rejects(
    p.resolveDestination(path.join(root, 'metadata', 'new'), root),
  );
  assert.equal(await p.resolveDestination('new', root), path.join(root, 'new'));
  assert.equal(
    await p.resolveDestination('widget/', root),
    path.join(root, 'widget'),
  );
});
test('duplicate checks do not match a previous-only checkout to itself', async () => {
  const root = await makeTemp('projects-');
  const repo = path.join(root, 'repo');
  await fs.mkdir(path.join(repo, '.git'), { recursive: true });
  const run = async () => ({
    ok: true,
    stdout: 'https://github.com/a/b.git\n',
  });
  const args = {
    knownPaths: [repo],
    pathCheckPaths: [],
    targetPath: repo,
    targetOrigin: 'a/b',
    pathFirst: true,
  };
  assert.equal(await p.findCatalogDuplicate(args, run), null);
  assert.equal(
    (await p.findCatalogDuplicate({ ...args, pathCheckPaths: [repo] }, run))
      .reason,
    'path',
  );
  assert.equal(
    await p.findCatalogDuplicate(
      { ...args, pathCheckPaths: [repo], disconnectedPaths: [repo] },
      run,
    ),
    null,
  );
});
test('clone and init execute plain git and protect existing files', async () => {
  const root = await makeTemp('projects-');
  const calls = [];
  const run = async (bin, args) => {
    calls.push([bin, ...args]);
    if (bin === 'gh' && args[0] === 'api')
      return { ok: true, stdout: 'user\n' };
    if (bin === 'gh' && args[0] === 'config')
      return { ok: true, stdout: 'https\n' };
    if (bin === 'gh' && args[0] === 'repo' && args[1] === 'view')
      return args.includes('nameWithOwner,isEmpty,defaultBranchRef')
        ? {
            ok: true,
            stdout: JSON.stringify({
              nameWithOwner: 'user/repo',
              defaultBranchRef: { name: 'main' },
            }),
          }
        : { ok: false, stderr: '404 not found' };
    return { ok: true, stdout: 'configured\n' };
  };
  const clone = await p.setup(
    { url: 'user/repo', default_folder: root },
    'clone',
    run,
  );
  assert.equal(clone.status, 201);
  assert.ok(calls.some((c) => c[0] === 'git' && c[1] === 'clone'));
  const init = await p.setup(
    { path: 'new', default_folder: root },
    'init',
    run,
  );
  assert.equal(init.status, 201);
  assert.equal(
    await fs.readFile(path.join(root, 'new', 'README.md'), 'utf8'),
    '# new\n',
  );
  assert.ok(calls.some((c) => c.includes('push')));
  await fs.mkdir(path.join(root, 'occupied'));
  await fs.writeFile(path.join(root, 'occupied', 'secret'), 'x');
  await assert.rejects(
    p.setup({ path: 'occupied', default_folder: root }, 'init', run),
    (e) => e.status === 409,
  );
});
test('origin fallback and rollback on local failure', async () => {
  let calls = 0;
  const origin = await p.readGitHubOrigin('/repo', async () =>
    ++calls === 1
      ? { ok: true, stdout: 'ssh://elsewhere/repo' }
      : { ok: true, stdout: 'git@github.com:A/B.git' },
  );
  assert.equal(origin, 'a/b');
  const root = await makeTemp('projects-');
  const run = async (bin, args) => {
    if (bin === 'gh' && args[0] === 'api') return { ok: true, stdout: 'user' };
    if (bin === 'gh' && args[0] === 'repo' && args[1] === 'view')
      return { ok: false, stderr: '404 not found' };
    if (bin === 'gh') return { ok: true, stdout: 'https' };
    if (args.includes('init')) {
      await fs.mkdir(path.join(root, 'fail', '.git'));
      return { ok: false, stderr: 'init failed' };
    }
    return { ok: true, stdout: '' };
  };
  await assert.rejects(
    p.setup({ path: 'fail', default_folder: root }, 'init', run),
    /init failed/,
  );
  await assert.rejects(fs.stat(path.join(root, 'fail')), { code: 'ENOENT' });
});
test('CLI shims verify clone and initialization commands', async () => {
  const root = await makeTemp('projects-');
  const bin = path.join(root, 'bin');
  const log = path.join(root, 'calls');
  await fs.mkdir(bin);
  const gh = `#!/bin/sh\nprintf 'gh %s\\n' "$*" >> "$PROJECT_TEST_LOG"\n[ "$GH_HOST" = github.com ] || exit 1\ncase "$*" in\n  'api user --jq .login') echo user;;\n  'config get git_protocol --host github.com') echo https;;\n  *isEmpty*) echo '{"nameWithOwner":"user/.github","isEmpty":false,"defaultBranchRef":{"name":"main"}}';;\n  'repo view user/new --json nameWithOwner') echo '404 not found' >&2; exit 1;;\nesac\n`;
  const git = `#!/bin/sh\nprintf 'git %s\\n' "$*" >> "$PROJECT_TEST_LOG"\ncase "$*" in\n  *'config user.name'*) echo User;;\n  *'config user.email'*) echo user@example.com;;\nesac\n`;
  for (const [name, script] of [
    ['gh', gh],
    ['git', git],
  ])
    await fs.writeFile(path.join(bin, name), script, { mode: 0o755 });
  const oldPath = process.env.PATH,
    oldLog = process.env.PROJECT_TEST_LOG;
  process.env.PATH = `${bin}:${oldPath}`;
  process.env.PROJECT_TEST_LOG = log;
  try {
    const clone = await p.setup(
      { url: 'user/.github', default_folder: root },
      'clone',
    );
    assert.equal(clone.body.project.path, path.join(root, '.github'));
    const init = await p.setup(
      { path: 'new', default_folder: root, visibility: 'public' },
      'init',
    );
    assert.equal(init.status, 201);
    const recorded = await fs.readFile(log, 'utf8');
    assert.match(
      recorded,
      /git clone https:\/\/github.com\/user\/\.github.git /,
    );
    assert.doesNotMatch(recorded, /gh repo clone/);
    assert.match(recorded, /gh repo create user\/new --public/);
    assert.match(recorded, /git .* push -u origin main/);
    assert.match(recorded, /git .* add -- README.md/);
  } finally {
    process.env.PATH = oldPath;
    if (oldLog === undefined) delete process.env.PROJECT_TEST_LOG;
    else process.env.PROJECT_TEST_LOG = oldLog;
  }
});
test('clone failures clean up and empty repositories are refused', async () => {
  const root = await makeTemp('projects-');
  const runner = async (bin, args) => {
    if (bin === 'gh' && args[0] === 'repo')
      return {
        ok: true,
        stdout: JSON.stringify({
          nameWithOwner: 'user/repo',
          isEmpty: false,
          defaultBranchRef: { name: 'main' },
        }),
      };
    if (bin === 'gh') return { ok: true, stdout: 'https' };
    if (args[0] === 'clone') {
      await fs.mkdir(args[2]);
      await fs.writeFile(path.join(args[2], 'partial'), 'x');
      return { ok: false, timedOut: true, stderr: 'timeout' };
    }
    return { ok: false, stdout: '', stderr: '' };
  };
  await assert.rejects(
    p.setup({ url: 'user/repo', default_folder: root }, 'clone', runner),
    (e) => e.status === 504,
  );
  await assert.rejects(fs.stat(path.join(root, 'repo')), { code: 'ENOENT' });
  const empty = async () => ({
    ok: true,
    stdout: JSON.stringify({ nameWithOwner: 'user/repo', isEmpty: true }),
  });
  await assert.rejects(
    p.setup({ url: 'user/repo', default_folder: root }, 'clone', empty),
    (e) => e.status === 400,
  );
});

test('path validation and GitHub URL formats', async () => {
  for (const [url, protocol] of [
    ['https://github.com/owner/repo.git/', 'https'],
    ['http://github.com/owner/repo/', 'https'],
    ['ssh://git@github.com/owner/repo.git', 'ssh'],
    ['owner/repo', null],
  ])
    assert.equal(p.parseGitHubRepo(url).protocol, protocol);
  const root = await makeTemp('projects-path-');
  for (const bad of ['~someone/repo', '../repo', '.hidden/repo', 'bad\0name']) {
    await assert.rejects(
      p.resolveDestination(bad, root),
      (e) => e.status === 400,
    );
  }
  await assert.rejects(
    p.resolveDestination('repo', path.join(root, 'missing')),
    (e) => e.status === 400,
  );
  const file = path.join(root, 'file');
  await fs.writeFile(file, 'x');
  await assert.rejects(
    p.resolveDestination('repo', file),
    (e) => e.status === 400,
  );
  const bare = path.join(root, 'bare');
  await fs.mkdir(path.join(bare, 'objects'), { recursive: true });
  await fs.mkdir(path.join(bare, 'refs'));
  await fs.writeFile(path.join(bare, 'HEAD'), 'ref: refs/heads/main');
  assert.equal(
    await p.isInsideGitMetadata(path.join(bare, 'objects', 'new')),
    true,
  );
});

test('clone validates defaults and preserves empty destinations on failure', async () => {
  const root = await makeTemp('projects-clone-');
  const run = async (bin, args) => {
    if (bin === 'gh' && args[0] === 'repo')
      return {
        ok: true,
        stdout: JSON.stringify({
          nameWithOwner: 'a/.github',
          defaultBranchRef: {},
        }),
      };
    if (bin === 'gh') return { ok: true, stdout: 'https' };
    if (args[0] === 'clone') {
      await fs.writeFile(path.join(args[2], 'partial'), 'x');
      return { ok: false, stderr: 'authentication failed' };
    }
    return { ok: false, stdout: '' };
  };
  await assert.rejects(
    p.setup(
      { url: 'a/.github', default_folder: path.join(root, 'missing') },
      'clone',
      run,
    ),
    (e) => e.status === 400,
  );
  const dest = path.join(root, '.github');
  await fs.mkdir(dest);
  await assert.rejects(
    p.setup(
      { url: 'a/.github', folder: '  ', default_folder: root },
      'clone',
      run,
    ),
    (e) => e.status === 502,
  );
  assert.deepEqual(await fs.readdir(dest), []);
});

test('deadline terminates the process group and reports timeout', async () => {
  const result = await p.runWithDeadline(
    process.execPath,
    ['-e', 'setInterval(() => {}, 1000)'],
    { timeoutMs: 1100 },
  );
  assert.equal(result.timedOut, true);
  assert.equal(result.ok, false);
});

test('scan respects depth, repository boundaries, hidden entries and symlinks', async () => {
  const root = await makeTemp('projects-scan-');
  const outside = await makeTemp('projects-outside-');
  for (const item of [
    'Client Work/group/three/.git',
    'one/two/three/four/.git',
    'repo/.git',
    'repo/nested/.git',
    '.hidden/.git',
    'node_modules/pkg/.git',
  ]) {
    await fs.mkdir(path.join(root, item), { recursive: true });
  }
  await fs.mkdir(path.join(outside, '.git'));
  await fs.symlink(outside, path.join(root, 'outside'));
  await fs.symlink(path.join(root, 'repo'), path.join(root, 'z-link'));
  const found = await p.scanProjects(root);
  assert.deepEqual(
    found.map((x) => path.relative(root, x.path)),
    ['Client Work/group/three', 'repo'],
  );
  assert.deepEqual(
    found.map((x) => x.path),
    [...found.map((x) => x.path)].sort(),
  );
});

test('scan revisits a directory reached earlier at the depth limit', async () => {
  const root = await makeTemp('projects-scan-depth-');
  await fs.mkdir(path.join(root, 'a', 'b'), { recursive: true });
  await fs.mkdir(path.join(root, 'z-parent', 'widget', '.git'), { recursive: true });
  await fs.mkdir(path.join(root, 'z-repo', '.git'), { recursive: true });
  await fs.symlink(path.join(root, 'z-parent'), path.join(root, 'a', 'b', 'alias'));
  await fs.symlink(path.join(root, 'z-repo'), path.join(root, 'a', 'b', 'repo-alias'));
  assert.deepEqual((await p.scanProjects(root)).map((x) => x.path), [
    path.join(root, 'a', 'b', 'repo-alias'),
    path.join(root, 'z-parent', 'widget'),
  ]);
});

test('browse stops listing at depth three and rejects deeper paths', async () => {
  const root = await makeTemp('projects-browse-depth-');
  const level3 = path.join(root, 'a', 'b', 'c');
  const level4 = path.join(level3, 'd');
  await fs.mkdir(level4, { recursive: true });
  assert.deepEqual(await p.browse(new URLSearchParams({ root, path: level3 })), {
    root,
    path: level3,
    parent: path.dirname(level3),
    dirs: [],
  });
  await assert.rejects(p.browse(new URLSearchParams({ root, path: level4 })),
    (e) => e.status === 400 && e.message === 'path is outside the default project folder');
});

test('duplicate index matches origins and excludes disconnected paths', async () => {
  const root = await makeTemp('projects-duplicates-');
  const one = path.join(root, 'one');
  const two = path.join(root, 'two');
  for (const dir of [one, two])
    await fs.mkdir(path.join(dir, '.git'), { recursive: true });
  const run = async (bin, args) => ({
    ok: true,
    stdout:
      args[1] === one ? 'https://github.com/a/b.git' : 'git@github.com:a/c.git',
  });
  let match = await p.findCatalogDuplicate(
    {
      defaultFolder: root,
      targetPath: path.join(root, 'new'),
      targetOrigin: 'a/b',
      pathFirst: false,
    },
    run,
  );
  assert.equal(match.reason, 'origin');
  assert.equal(match.project.path, one);
  match = await p.findCatalogDuplicate(
    {
      defaultFolder: root,
      disconnectedPaths: [one],
      targetPath: path.join(root, 'new'),
      targetOrigin: 'a/b',
      pathFirst: false,
    },
    run,
  );
  assert.equal(match, null);
  match = await p.findCatalogDuplicate(
    {
      defaultFolder: root,
      targetPath: two,
      targetOrigin: null,
      pathFirst: true,
    },
    run,
  );
  assert.equal(match.reason, 'path');
});

test('init handles existing repos, collisions, rollback and push failure', async () => {
  const root = await makeTemp('projects-init-cases-');
  let failure = '';
  const calls = [];
  const run = async (bin, args) => {
    calls.push([bin, ...args]);
    if (bin === 'gh' && args[0] === 'api') return { ok: true, stdout: 'user' };
    if (bin === 'gh' && args[0] === 'config')
      return { ok: true, stdout: 'https' };
    if (bin === 'gh' && args[1] === 'view')
      return failure === 'collision'
        ? { ok: true, stdout: '{}' }
        : {
            ok: false,
            stderr: failure === 'network' ? 'network error' : '404 not found',
          };
    if (bin === 'gh' && args[1] === 'create')
      return { ok: failure !== 'create', stderr: 'create failed' };
    if (args.includes('get-url') || args.includes('remote.origin.url'))
      return { ok: failure === 'origin', stdout: 'https://github.com/a/b.git' };
    if (args.includes('init')) {
      await fs.mkdir(path.join(args[1], '.git'));
      return { ok: failure !== 'init', stderr: 'init failed' };
    }
    if (args.includes('commit'))
      return { ok: failure !== 'commit', stderr: 'commit failed' };
    if (args.includes('push'))
      return { ok: failure !== 'push', stderr: 'push failed' };
    if (args.includes('config')) return { ok: false, stdout: '' };
    return { ok: true, stdout: '' };
  };
  const existing = path.join(root, 'existing');
  await fs.mkdir(path.join(existing, '.git'), { recursive: true });
  await assert.rejects(
    p.setup({ path: existing }, 'init', run),
    (e) => e.status === 409,
  );
  failure = 'origin';
  assert.equal(
    (await p.setup({ path: existing }, 'init', run)).body.duplicate,
    true,
  );
  for (const [mode, status] of [
    ['collision', 409],
    ['network', 502],
    ['init', 502],
    ['commit', 502],
    ['create', 502],
  ]) {
    failure = mode;
    const dest = path.join(root, mode);
    await fs.mkdir(dest);
    await assert.rejects(
      p.setup({ path: dest }, 'init', run),
      (e) => e.status === status,
    );
    assert.deepEqual(await fs.readdir(dest), []);
  }
  failure = 'push';
  const dest = path.join(root, 'push');
  await assert.rejects(
    p.setup({ path: dest }, 'init', run),
    (e) =>
      e.status === 502 &&
      e.message.includes(dest) &&
      e.message.includes('https://github.com/user/push'),
  );
  assert.ok((await fs.stat(path.join(dest, '.git'))).isDirectory());
  assert.ok(calls.some((c) => c.includes('user.name=wheelchair')));
});

test('clone prunes created parents and refuses an occupied different repository', async () => {
  const root = await makeTemp('projects-clone-cases-');
  const runner = async (bin, args) => {
    if (bin === 'gh' && args[0] === 'repo')
      return {
        ok: true,
        stdout: JSON.stringify({ nameWithOwner: 'a/b', defaultBranchRef: {} }),
      };
    if (bin === 'gh') return { ok: true, stdout: 'https' };
    if (args[0] === 'clone') {
      await fs.mkdir(args[2]);
      await fs.writeFile(path.join(args[2], 'partial'), 'x');
      return { ok: false, stderr: 'auth failed' };
    }
    return { ok: true, stdout: 'https://github.com/other/repo.git' };
  };
  await assert.rejects(
    p.setup(
      { url: 'a/b', folder: 'one/two/repo', default_folder: root },
      'clone',
      runner,
    ),
    (e) => e.status === 502,
  );
  await assert.rejects(fs.stat(path.join(root, 'one')), { code: 'ENOENT' });
  const occupied = path.join(root, 'occupied');
  await fs.mkdir(path.join(occupied, '.git'), { recursive: true });
  await assert.rejects(
    p.setup({ url: 'a/b', folder: occupied }, 'clone', runner),
    (e) => e.status === 409,
  );
});

test('branch listing reads default and hides wheelchair branches', async () => {
  const { execFileSync } = require('node:child_process');
  const branches = require('../lib/branches');
  const root = await makeTemp('branches-');
  const remote = path.join(root, 'remote.git'), repo = path.join(root, 'repo');
  const git = (...args) => execFileSync('git', args, { stdio: 'pipe' });
  git('init', '--bare', '--initial-branch=main', remote);
  git('init', '--initial-branch=main', repo);
  git('-C', repo, 'config', 'user.email', 'test@example.com');
  git('-C', repo, 'config', 'user.name', 'Test');
  git('-C', repo, 'commit', '--allow-empty', '-m', 'initial');
  git('-C', repo, 'remote', 'add', 'origin', remote);
  for (const name of ['main', 'dev', 'wc/thread', 'wc-tools/keys', 'wc-abc123-w2']) git('-C', repo, 'push', 'origin', `HEAD:refs/heads/${name}`);
  assert.deepEqual(await branches.list(repo), { default: 'main', branches: ['dev', 'main'] });
  assert.equal(branches.hiddenPrefix('wc/thread'), 'wc/');
  assert.equal(branches.hiddenPrefix('wc-tools/keys'), 'wc-tools/');
  assert.equal(branches.hiddenPrefix('wc-abc123-w2'), 'wc-abc123-w2');
  assert.equal(branches.hiddenPrefix('ordinary'), null);
});

test('fetchBase refreshes a branch and distinguishes deletion from offline', async () => {
  const { execFileSync } = require('node:child_process');
  const { fetchBase } = require('../lib/branches');
  const root = await makeTemp('fetch-base-');
  const remote = path.join(root, 'remote.git'), repo = path.join(root, 'repo');
  const git = (...args) => execFileSync('git', args, { stdio: 'pipe', encoding: 'utf8' }).trim();
  git('init', '--bare', '--initial-branch=main', remote);
  git('init', '--initial-branch=main', repo);
  git('-C', repo, 'config', 'user.email', 'test@example.com');
  git('-C', repo, 'config', 'user.name', 'Test');
  git('-C', repo, 'commit', '--allow-empty', '-m', 'first');
  git('-C', repo, 'remote', 'add', 'origin', remote);
  git('-C', repo, 'push', 'origin', 'HEAD:refs/heads/dev');
  await fetchBase(repo, 'dev');
  git('-C', repo, 'commit', '--allow-empty', '-m', 'second');
  const commit = git('-C', repo, 'rev-parse', 'HEAD');
  git('-C', repo, 'push', 'origin', 'HEAD:refs/heads/dev');
  assert.deepEqual(await fetchBase(repo, 'dev'), { ok: true, commit });
  git('-C', repo, 'push', 'origin', ':refs/heads/dev');
  assert.equal((await fetchBase(repo, 'dev')).code, 'base_missing');
  git('-C', repo, 'remote', 'set-url', 'origin', path.join(root, 'absent.git'));
  assert.equal((await fetchBase(repo, 'dev')).code, 'unreachable');
});

test('create branches from default and selected source and reports refusals', async () => {
  const { execFileSync } = require('node:child_process');
  const { create } = require('../lib/branches');
  const root = await makeTemp('create-branch-');
  const remote = path.join(root, 'remote.git'), repo = path.join(root, 'repo');
  const git = (...args) => execFileSync('git', args, { stdio: 'pipe', encoding: 'utf8' }).trim();
  git('init', '--bare', '--initial-branch=main', remote);
  git('init', '--initial-branch=main', repo);
  git('-C', repo, 'config', 'user.email', 'test@example.com');
  git('-C', repo, 'config', 'user.name', 'Test');
  git('-C', repo, 'commit', '--allow-empty', '-m', 'first');
  git('-C', repo, 'remote', 'add', 'origin', remote);
  git('-C', repo, 'push', 'origin', 'HEAD:refs/heads/main');
  const first = git('-C', repo, 'rev-parse', 'HEAD');
  assert.deepEqual(await create(repo, { name: 'dev' }), { outcome: 'created', name: 'dev', commit: first });
  git('-C', repo, 'commit', '--allow-empty', '-m', 'second');
  git('-C', repo, 'push', 'origin', 'HEAD:refs/heads/other');
  const second = git('-C', repo, 'rev-parse', 'HEAD');
  assert.deepEqual(await create(repo, { name: 'new', from: 'other' }), { outcome: 'created', name: 'new', commit: second });
  assert.equal((await create(repo, { name: 'bad name' })).code, 'invalid');
  assert.equal((await create(repo, { name: 'wc/test' })).code, 'hidden');
  assert.equal((await create(repo, { name: 'dev' })).code, 'exists');
  assert.equal((await create(repo, { name: 'test', from: 'gone' })).code, 'source_missing');
  await fs.writeFile(path.join(remote, 'hooks', 'pre-receive'), '#!/bin/sh\necho rule-denied >&2\nexit 1\n', { mode: 0o755 });
  const rule = await create(repo, { name: 'blocked' });
  assert.equal(rule.code, 'rule');
  assert.match(rule.reason, /rule-denied/);
  await fs.writeFile(path.join(remote, 'hooks', 'pre-receive'), '#!/bin/sh\necho permission denied >&2\nexit 1\n', { mode: 0o755 });
  assert.equal((await create(repo, { name: 'no-rights' })).code, 'no_push');
  await fs.writeFile(path.join(remote, 'hooks', 'pre-receive'), '#!/bin/sh\necho "ERROR: Permission to owner/repo.git denied to someone." >&2\nexit 1\n', { mode: 0o755 });
  assert.equal((await create(repo, { name: 'ssh-denied' })).code, 'no_push');
  git('-C', repo, 'remote', 'set-url', 'origin', path.join(root, 'absent.git'));
  assert.equal((await create(repo, { name: 'offline' })).code, 'unreachable');
});

test('create reads back a push whose reply was lost', async () => {
  const { execFileSync } = require('node:child_process');
  const { create } = require('../lib/branches');
  const root = await makeTemp('lost-reply-');
  const remote = path.join(root, 'remote.git'), repo = path.join(root, 'repo'), bin = path.join(root, 'bin');
  const git = (...args) => execFileSync('git', args, { stdio: 'pipe', encoding: 'utf8' }).trim();
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  git('init', '--bare', '--initial-branch=main', remote);
  git('init', '--initial-branch=main', repo);
  git('-C', repo, 'config', 'user.email', 'test@example.com');
  git('-C', repo, 'config', 'user.name', 'Test');
  git('-C', repo, 'commit', '--allow-empty', '-m', 'initial');
  git('-C', repo, 'remote', 'add', 'origin', remote);
  git('-C', repo, 'push', 'origin', 'HEAD:refs/heads/main');
  const commit = git('-C', repo, 'rev-parse', 'HEAD');
  await fs.mkdir(bin);
  await fs.writeFile(path.join(bin, 'git'), `#!/bin/sh\n"${realGit}" "$@"\nstatus=$?\nif [ "$3" = push ] && [ "$status" = 0 ]; then exit 1; fi\nexit "$status"\n`, { mode: 0o755 });
  const previous = process.env.PATH;
  try {
    process.env.PATH = `${bin}:${previous}`;
    assert.deepEqual(await create(repo, { name: 'lost' }), { outcome: 'created', name: 'lost', commit });
  } finally { process.env.PATH = previous; }
});

test('branch routes require hub authorization and serve the repository', async () => {
  const { execFileSync } = require('node:child_process');
  const { service, temp, api, hubHeader } = require('./helpers/service-fixture');
  const root = await makeTemp('branch-routes-');
  const remote = path.join(root, 'remote.git'), repo = path.join(root, 'repo');
  const git = (...args) => execFileSync('git', args, { stdio: 'pipe' });
  git('init', '--bare', '--initial-branch=main', remote);
  git('init', '--initial-branch=main', repo);
  git('-C', repo, 'config', 'user.email', 'test@example.com');
  git('-C', repo, 'config', 'user.name', 'Test');
  git('-C', repo, 'commit', '--allow-empty', '-m', 'initial');
  git('-C', repo, 'remote', 'add', 'origin', remote);
  git('-C', repo, 'push', 'origin', 'HEAD:refs/heads/main');
  const env = await service(await temp(), { realGit: true });
  try {
    assert.equal((await api(env, 'POST', '/v1/branches', { project: repo })).status, 401);
    assert.equal((await api(env, 'POST', '/v1/branches/create', { project: repo, name: 'dev' })).status, 401);
    assert.deepEqual((await api(env, 'POST', '/v1/branches', { project: repo }, hubHeader)).body, { default: 'main', branches: ['main'] });
    assert.equal((await api(env, 'POST', '/v1/branches/create', { project: repo, name: 'dev' }, hubHeader)).body.outcome, 'created');
    assert.equal((await api(env, 'POST', '/v1/branches', { project: 'relative' }, hubHeader)).status, 400);
  } finally { await env.close(); }
});
