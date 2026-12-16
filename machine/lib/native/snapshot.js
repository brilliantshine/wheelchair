'use strict';

// Stream and ACP readers have no shell or generic filesystem tool.
// Only traverse objects in the locally pinned commit, never checkout files.
const { promisify } = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const path = require('node:path');
const { realpath } = require('node:fs/promises');

const modes = new Map([
  ['reviewer', 'reviewer-reader'], ['researcher', 'researcher-reader'],
  ['mapper', 'mapper-docs-reader'], ['designer', 'designer-docs-reader'],
]);
const valid = revision => typeof revision === 'string' && /^[a-f0-9]{40}$/.test(revision);
const git = async (cwd, ...args) => (await exec('git', ['--no-replace-objects', ...args], {
  cwd, timeout: 5000, maxBuffer: 2 * 1024 * 1024, encoding: 'buffer',
  env: { PATH: process.env.PATH, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' },
})).stdout;
const value = async (cwd, ...args) => (await git(cwd, ...args)).toString().trim();

const common = async cwd => realpath(await value(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'));

async function pin(session, project) {
  const root = await realpath(session.worktree);
  const group = session.multi_repo;
  const head = async (member, source, alias) => {
    const cwd = alias ? path.join(root, alias) : root;
    if (!member?.branch || member.branch !== session.branch || await realpath(member.worktree) !== cwd
        || await common(cwd) !== await common(source)
        || await value(cwd, 'rev-parse', '--show-toplevel') !== cwd
        || await value(cwd, 'branch', '--show-current') !== member.branch) throw Error('reader checkout changed');
    const revision = await value(cwd, 'rev-parse', '--verify', 'HEAD^{commit}');
    if (!valid(revision)) throw Error('invalid reader revision');
    return revision;
  };
  if (!group) return { root, revision: await head(session, project) };
  const members = Object.create(null);
  for (const { alias, path: source } of group.repos) {
    if (!require('../multi-repo').validAlias(alias)) throw Error('invalid reader repository');
    members[alias] = await head(session.repos[alias], source, alias);
  }
  return { root, revision: members[group.primary], members };
}

function assigned(config) {
  return modes.has(config.role) && config.agentTools === modes.get(config.role)
    && (!config.agentTools.endsWith('-docs-reader') || !!config.documentBinding && !!config.documentPlan)
    && !!config.roleFile && config.sandbox === 'read-only' && !config.buildBinding
    && !!config.sourceSnapshot?.root && valid(config.sourceSnapshot.revision);
}

async function read(config, { file, page }) {
  const draft = config.agentTools === 'planning-reader' && config.role === 'sub-lead' && config.planningAttempt;
  if ((!draft && !assigned(config))
      || !Number.isSafeInteger(page) || page < 0 || typeof file !== 'string' || file.length > 4096
      || /[\x00-\x1f\\:]/.test(file)) throw Error('invalid snapshot request');
  const parts = file === '.' ? [] : file.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || p.toLowerCase() === '.git')) throw Error('invalid snapshot path');
  const members = draft ? config.planningMembers : config.sourceSnapshot.members;
  if (members && !parts.length) {
    if (page) throw Error('invalid snapshot page');
    return JSON.stringify({ kind: 'repositories', members });
  }
  const alias = members && parts.shift();
  if (members && !Object.hasOwn(members, alias)) throw Error('unknown repository');
  const revision = members ? members[alias] : draft ? config.planningRevision : config.sourceSnapshot.revision;
  if (!valid(revision) || (members && !require('../multi-repo').validAlias(alias))) throw Error('invalid snapshot revision');
  const root = await realpath(config.cwd);
  const cwd = members ? path.join(root, alias) : root;
  if ((!draft && config.sourceSnapshot.root !== root) || await realpath(cwd) !== cwd
      || await value(cwd, 'rev-parse', '--show-toplevel') !== cwd
      || await value(cwd, 'rev-parse', 'HEAD') !== revision) throw Error('snapshot changed');
  const ref = revision + ':' + parts.join('/');
  const type = (await git(cwd, 'cat-file', '-t', ref)).toString().trim();
  if (type !== 'blob' && type !== 'tree') throw Error('unsupported snapshot object');
  const bytes = type === 'tree' ? await git(cwd, 'ls-tree', '--name-only', '-z', ref) : await git(cwd, 'cat-file', 'blob', ref);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (type === 'blob' && text.includes('\0')) throw Error('binary snapshot');
  const content = type === 'tree' ? JSON.stringify(text.split('\0').slice(0, -1)) : text;
  const width = 16384;
  const offsets = [0];
  while (offsets.at(-1) + width < content.length) {
    const end = offsets.at(-1) + width;
    offsets.push(end + Number(/[\uDC00-\uDFFF]/.test(content[end])));
  }
  const pages = offsets.length;
  if (page >= pages) throw Error('invalid snapshot page');
  return JSON.stringify({ revision, kind: type, page, pages, content: content.slice(offsets[page], offsets[page + 1]) });
}

module.exports = { read, pin, modes, assigned };
