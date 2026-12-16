'use strict';

// Stream and ACP drafters have no shell or generic filesystem tool.
// Only traverse objects in the locally pinned commit, never checkout files.
const { promisify } = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const path = require('node:path');
const { realpath } = require('node:fs/promises');

async function read(config, { file, page }) {
  if (config.agentTools !== 'planning-reader' || config.role !== 'sub-lead' || !config.planningAttempt
      || !Number.isSafeInteger(page) || page < 0 || typeof file !== 'string' || file.length > 4096
      || /[\x00-\x1f\\:]/.test(file)) throw Error('invalid snapshot request');
  const parts = file === '.' ? [] : file.split('/');
  if (parts.some(p => !p || p === '.' || p === '..' || p.toLowerCase() === '.git')) throw Error('invalid snapshot path');
  const members = config.planningMembers;
  if (members && !parts.length) {
    if (page) throw Error('invalid snapshot page');
    return JSON.stringify({ kind: 'repositories', members });
  }
  const alias = members && parts.shift();
  if (members && !Object.hasOwn(members, alias)) throw Error('unknown repository');
  const revision = members ? members[alias] : config.planningRevision;
  if (!/^[a-f0-9]{40}$/.test(revision)) throw Error('invalid snapshot revision');
  const root = await realpath(config.cwd);
  const cwd = members ? path.join(root, alias) : root;
  const git = async (...args) => (await exec('git', ['--no-replace-objects', ...args], {
    cwd, timeout: 5000, maxBuffer: 2 * 1024 * 1024, encoding: 'buffer',
    env: { PATH: process.env.PATH, GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1' },
  })).stdout;
  if (await realpath(cwd) !== cwd || (await git('rev-parse', '--show-toplevel')).toString().trim() !== cwd
      || (await git('rev-parse', 'HEAD')).toString().trim() !== revision) throw Error('snapshot changed');
  const ref = revision + ':' + parts.join('/');
  const type = (await git('cat-file', '-t', ref)).toString().trim();
  if (type !== 'blob' && type !== 'tree') throw Error('unsupported snapshot object');
  const bytes = type === 'tree' ? await git('ls-tree', '--name-only', '-z', ref) : await git('cat-file', 'blob', ref);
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

module.exports = { read };
