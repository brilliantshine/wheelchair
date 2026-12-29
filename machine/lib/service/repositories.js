'use strict';
const { die } = require('./values');
const { commandAsync } = require('./run-command');
const path = require('node:path');
const fsp = require('node:fs/promises');


// Canonical identity shared by SSH and HTTPS GitHub origins.
function normalizeGithubOrigin(origin) {
  if (typeof origin !== 'string') return null;
  const match = /^(?:git@github\.com:|https:\/\/github\.com\/|ssh:\/\/git@github\.com\/)([a-z0-9_.-]+)\/([a-z0-9_.-]+?)(?:\.git)?$/i.exec(origin);
  return match ? `github.com/${match[1]}/${match[2]}`.toLowerCase() : null;
}
// The base the hub sent for a checkout: the recorded one, else the choice for a first start.
function sentBase(source) {
  const value = source.default_branch || source.defaultBranch || source.base_branch || null;
  if (value !== null && typeof value !== 'string') die('invalid base branch');
  return value;
}
// `gh pr create` arguments aimed at the thread's base. Naming that branch is accepted once; another is refused.
function prBaseArgs(args, base) {
  const rest = [];
  const valued = /^(--(title|body|body-file|assignee|reviewer|label|project|milestone|template|head|repo|recover)|-[dfwe]*[tbFarlpmTHR])$/;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') { rest.push(...args.slice(i)); break; }
    if (valued.test(arg)) { rest.push(...args.slice(i, i + 2)); i++; continue; }
    const flag = /^(?:--base(?:=(.*))?|-([dfwe]*)B(?:=?(.+))?)$/s.exec(arg);
    if (!flag) { rest.push(arg); continue; }
    if ((flag[1] ?? flag[3] ?? args[++i]) !== base) die(`this thread's pull requests go to ${base}: use --base ${base} or leave --base out`);
    if (flag[2]) rest.push(`-${flag[2]}`);
  }
  return ['--base', base, ...rest];
}
// A new worktree has no installed packages (node_modules is never committed), so tests that
// read them fail there. Link each node_modules the clone has, next to a tracked package.json,
// into the worktree, and keep the links out of git status. Best effort: a start never fails here.
async function linkInstalledPackages(repo, worktree) {
  try {
    const listed = await commandAsync('git', ['-C', worktree, 'ls-files', '--', 'package.json', '*/package.json']);
    if (!listed.ok) return;
    const linked = [];
    for (const file of listed.stdout.split('\n').filter(Boolean)) {
      const dir = path.dirname(file);
      const source = path.join(repo, dir, 'node_modules'); const target = path.join(worktree, dir, 'node_modules');
      const stat = await fsp.stat(source).catch(() => null);
      if (!stat || !stat.isDirectory() || await fsp.lstat(target).catch(() => null)) continue;
      await fsp.symlink(source, target, 'dir');
      linked.push(dir === '.' ? '/node_modules' : `/${dir}/node_modules`);
    }
    if (!linked.length) return;
    // The ignore pattern `node_modules/` matches only directories, not a link, so name each link.
    const where = await commandAsync('git', ['-C', worktree, 'rev-parse', '--git-common-dir']);
    if (!where.ok) return;
    const exclude = path.join(path.resolve(worktree, where.stdout.trim()), 'info', 'exclude');
    const current = await fsp.readFile(exclude, 'utf8').catch(() => '');
    const lines = new Set(current.split('\n'));
    const missing = linked.filter((line) => !lines.has(line));
    if (!missing.length) return;
    await fsp.mkdir(path.dirname(exclude), { recursive: true });
    await fsp.appendFile(exclude, `${current && !current.endsWith('\n') ? '\n' : ''}${missing.join('\n')}\n`);
  } catch { /* the session still starts; only these tests lack their packages */ }
}
module.exports = { normalizeGithubOrigin, sentBase, prBaseArgs, linkInstalledPackages };
