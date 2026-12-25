'use strict';
// Planning drafts: admission of the saved input, start identity, and the disposable detached
// checkout with the durable record that lets a failed, cancelled or interrupted start be cleaned.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const multiRepo = require('./multi-repo');

const SHA = /^[0-9a-f]{40}$/;
const ATTEMPT = /^[A-Za-z0-9._-]{1,128}$/;
const SLUG = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const PLAN_STATUSES = ['planning', 'ready-for-review'];
const AGENT_ROUTES = new Set(['/v1/agent/hooks', '/v1/agent/cards', '/v1/agent/session', '/v1/agent/attachment', '/v1/agent/tools', '/v1/agent/tools/run', '/v1/agent/tool-keys']);

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isPlanning = value => value?.purpose === 'planning';
const memberKey = members => JSON.stringify(Object.entries(members || {}).sort(([a], [b]) => (a < b ? -1 : 1)));

function validateStart(input) {
  if (!isPlanning(input)) fail('purpose must be planning');
  if (input.role !== 'sub-lead') fail('a planning start must be a sub-lead');
  if (typeof input.name !== 'string' || !input.name) fail('a planning start needs a name');
  if (typeof input.attempt_id !== 'string' || !ATTEMPT.test(input.attempt_id)) fail('a planning start needs an attempt_id');
  if (typeof input.input_commit !== 'string' || !SHA.test(input.input_commit)) fail('invalid input_commit');
  for (const key of ['worktree', 'verify_ref', 'from_remote_branch', 'restart_attempt']) if (input[key] !== undefined && input[key] !== null) fail(`a planning start takes no ${key}`);
  const members = input.input_members ?? {};
  if (!object(members) || !Object.values(members).every(sha => typeof sha === 'string' && SHA.test(sha))) fail('invalid input_members');
  if (!input.multi_repo) {
    if (Object.keys(members).length) fail('input_members is only used in multi-repo threads');
    if (typeof input.project_dir !== 'string' || !path.isAbsolute(input.project_dir)) fail('a planning start needs project_dir');
    return;
  }
  const { repos, primary } = input.multi_repo;
  if (!Array.isArray(repos) || !repos.every(repo => multiRepo.validAlias(repo?.alias) && typeof repo.path === 'string' && path.isAbsolute(repo.path))) fail('invalid multi_repo');
  if (Object.keys(members).length !== repos.length || !repos.every(repo => Object.hasOwn(members, repo.alias))) fail('input_members must name every repository');
  if (members[primary] !== input.input_commit) fail('the primary repository must be pinned to input_commit');
}

// A repeated start is the same start only when every part of its identity matches.
function sameStart(record, input) {
  return isPlanning(record) && isPlanning(input) && record.role === input.role && record.thread_id === input.thread_id
    && record.attempt_id === input.attempt_id && record.token === input.token && record.input_commit === input.input_commit
    && memberKey(record.input_members) === memberKey(input.input_members);
}

function frontmatterStatus(text) {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return block?.[1].match(/^status:\s*([^\s#]+)/m)?.[1] || null;
}

async function realpath(value) { return fsp.realpath(value).catch(() => null); }

async function admit(input, sessions, run) {
  const { thread_id: thread, worktree, multi_repo: multi, input_commit: commit, plan_slug: slug } = object(input) ? input : {};
  if (typeof thread !== 'string' || !/^[A-Za-z0-9._-]+$/.test(thread) || thread.includes('..')) fail('invalid thread id');
  if (typeof worktree !== 'string' || !path.isAbsolute(worktree)) fail('invalid worktree');
  if (typeof commit !== 'string' || !SHA.test(commit)) fail('input_commit must be a full commit id');
  if (typeof slug !== 'string' || !SLUG.test(slug)) fail('invalid plan_slug');
  const wanted = await realpath(worktree);
  let lead = null;
  for (const session of Object.values(sessions)) {
    if (session.thread_id !== thread || session.role !== 'lead' || session.assistant || session.project_lead) continue;
    if (Boolean(session.repos) !== Boolean(multi)) continue;
    for (const candidate of [session.worktree, session.primary_worktree]) if (candidate && wanted && await realpath(candidate) === wanted) lead = session;
  }
  if (!lead) fail('worktree is not this thread\'s checkout', 409);
  if (multi) {
    const aliases = Array.isArray(multi.repos) ? multi.repos.map(repo => repo?.alias) : [];
    if (!Object.hasOwn(lead.repos, multi.primary) || aliases.length !== Object.keys(lead.repos).length || !aliases.every(alias => Object.hasOwn(lead.repos, alias))) fail('multi_repo does not match this thread\'s repositories', 409);
  }
  const primary = multi ? lead.repos[multi.primary].worktree : lead.worktree;
  const git = (cwd, ...args) => run('git', ['-C', cwd, ...args]);
  const resolved = await git(primary, 'rev-parse', '--verify', `${commit}^{commit}`);
  if (!resolved.ok || resolved.stdout.trim() !== commit || !(await git(primary, 'merge-base', '--is-ancestor', commit, 'HEAD')).ok) fail('input_commit is not a saved commit of this thread\'s checkout', 409);
  const saved = async name => {
    const result = await git(primary, 'show', `${commit}:docs/plans/${slug}/${name}.md`);
    if (!result.ok) fail(`${name}.md is not saved at input_commit`, 409);
    return result.stdout;
  };
  if (frontmatterStatus(await saved('IDEA')) !== 'confirmed') fail('IDEA.md is not confirmed at input_commit', 409);
  await saved('MAP');
  if (!PLAN_STATUSES.includes(frontmatterStatus(await saved('PLAN')))) fail(`PLAN.md status at input_commit must be ${PLAN_STATUSES.join(' or ')}`, 409);
  const members = Object.create(null);
  if (multi) for (const [alias, member] of Object.entries(lead.repos)) {
    if (alias === multi.primary) { members[alias] = commit; continue; }
    const head = await git(member.worktree, 'rev-parse', '--verify', 'HEAD^{commit}');
    if (!head.ok) fail(`cannot read the ${alias} revision`, 409);
    members[alias] = head.stdout.trim();
  }
  return { input_commit: commit, input_members: { ...members } };
}

const recordsDir = stateDir => path.join(stateDir, 'planning');
const recordPath = (stateDir, name) => path.join(recordsDir(stateDir), `${name}.json`);
const hasRecord = (stateDir, name) => fs.existsSync(recordPath(stateDir, name));

async function readRecord(stateDir, name) {
  try { return JSON.parse(await fsp.readFile(recordPath(stateDir, name), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

async function listRecords(stateDir) {
  const names = await fsp.readdir(recordsDir(stateDir)).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
  const records = [];
  for (const file of names.filter(file => file.endsWith('.json'))) {
    const record = await readRecord(stateDir, file.slice(0, -5));
    if (record) records.push(record);
  }
  return records;
}

// Written before any checkout is made, so everything a start creates can be found again.
async function writeRecord(stateDir, record) {
  await fsp.mkdir(recordsDir(stateDir), { recursive: true, mode: 0o700 });
  const file = recordPath(stateDir, record.name), temporary = `${file}.tmp`;
  await fsp.writeFile(temporary, `${JSON.stringify(record)}\n`, { mode: 0o600 });
  await fsp.rename(temporary, file);
}

// The checkout is disposable: local edits in it never block its removal.
async function removeCheckout(stateDir, name, { run, inRepoQueue, retire }) {
  const record = await readRecord(stateDir, name);
  if (!record) return true;
  const present = target => fsp.lstat(target).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; });
  const destroy = async () => {
    let clean = true;
    for (const member of record.members) await inRepoQueue(member.repo, async () => {
      const remove = () => run('git', ['-C', member.repo, 'worktree', 'remove', '--force', '--force', member.worktree]);
      await remove();
      if (await present(member.worktree)) {
        await fsp.rm(member.worktree, { recursive: true, force: true }).catch(() => {});
        await remove();
      }
      if (await present(member.worktree)) clean = false;
    });
    if (record.members.some(member => member.worktree !== record.root)) await fsp.rmdir(record.root).catch(() => {});
    return { gone: clean, reason: clean ? undefined : 'Planning checkout removal failed.' };
  };
  const result = retire ? await retire(record, destroy) : { kept: false, value: await destroy() };
  const clean = !result.kept && result.value.gone;
  if (clean) await fsp.rm(recordPath(stateDir, name), { force: true });
  return clean;
}

module.exports = { AGENT_ROUTES, admit, isPlanning, validateStart, sameStart, hasRecord, readRecord, listRecords, writeRecord, removeCheckout };
