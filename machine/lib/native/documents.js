'use strict';

const { identity, matches } = require('../thread-branch');

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function check(value, message) {
  if (!value) throw Object.assign(Error(message), { status: 409 });
}

// A base says where work starts, not where a session works, and it can change
// under a live lead or a saved assignment, so no digest here includes it.
// Filtering keeps the key order, which saved digests depend on.
const filterKeys = (value, keep) => Object.fromEntries(Object.entries(value).filter(([key]) => keep(key)));
const unbased = value => filterKeys(value, key => !['default_branch', 'base_branch', 'repository_default'].includes(key));
const only = (value, ...keys) => filterKeys(value, key => keys.includes(key));

function binding(session) {
  const group = session.multi_repo && { ...unbased(session.multi_repo), repos: session.multi_repo.repos.map(unbased) };
  return require('./journal').digest([session.session_instance, session.thread_id, session.role, session.started_by_instance,
    session.native_plan, session.worktree, identity(session.branch, session.thread_id), group, session.primary_worktree,
    session.repos && Object.fromEntries(Object.entries(session.repos).map(([alias, repo]) => [alias, unbased(Object.hasOwn(repo, 'branch') ? { ...repo, branch: identity(repo.branch, session.thread_id) } : repo)]))]);
}

function workspace(options, lead, session) {
  if (!session.multi_repo) return !session.repos && !session.primary_worktree && !lead.multi_repo && !lead.repos;
  const { primary, repos } = session.multi_repo;
  return require('./selection').groupBinding(options, session, lead)
    && lead.primary_worktree === session.primary_worktree
    && (!session.native_project || session.native_project === session.repos[primary].path)
    && repos.every(({ alias }) => session.repos[alias].branch === session.branch
      && lead.repos?.[alias]?.worktree === session.repos[alias].worktree);
}

// One local assignment per thread, independent of the current lead instance.
// Replacements must keep the exact project and workspace. The only initial
// write is a new IDEA.md, never an edit to a plan already on the branch.
function assignmentFile(service, session, roundProject) {
  const project = roundProject || require('./selection').sessionProject(service, session);
  check(roundProject || require('./selection').enrolled(service.options, project), 'project outside assignment');
  const key = require('./journal').digest([project, session.thread_id]);
  return path.join(service.stateDir, 'native-plans', key + '.json');
}

function checkout(session) {
  const group = session.multi_repo && { ...only(session.multi_repo, 'id', 'primary', 'repos'),
    repos: session.multi_repo.repos.map(member => only(member, 'alias', 'path')) };
  return require('./journal').digest([session.worktree, identity(session.branch, session.thread_id), session.primary_worktree, group]);
}

async function assigned(service, session) {
  let record;
  try { record = JSON.parse(await fs.readFile(assignmentFile(service, session), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  check(record?.checkout === checkout(session) && typeof record.slug === 'string'
    && /^[a-z0-9][a-z0-9-]*$/.test(record.slug), 'plan assignment changed');
  return record.slug;
}

// Round transitions inspect the machine's assignment even when document tools
// are no longer enrolled. `checkedProject` is the repository the round request
// named, already matched to this checkout. An older lead recorded none, so it
// is used as it is; a lead that recorded another repository is refused.
async function currentAssignment(service, session, checkedProject) {
  check(typeof checkedProject === 'string' && checkedProject, 'project outside assignment');
  const recorded = require('./selection').recordedProject(service, session);
  const real = dir => fs.realpath(dir).catch(() => null);
  check(!recorded || recorded === checkedProject || (await real(recorded) !== null && await real(recorded) === await real(checkedProject)),
    'the lead belongs to another project');
  const project = recorded || checkedProject;
  const file = assignmentFile(service, session, project);
  let record;
  try { record = JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return { project, slug: null }; throw error; }
  check(record?.checkout === checkout(session) && typeof record.slug === 'string'
    && /^[a-z0-9][a-z0-9-]*$/.test(record.slug), 'plan assignment changed');
  return { project, slug: record.slug };
}

async function assign(service, session, slug) {
  const dest = assignmentFile(service, session);
  const dir = path.dirname(dest);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const temp = path.join(dir, randomUUID());
  await fs.writeFile(temp, JSON.stringify({ checkout: checkout(session), slug }), { flag: 'wx', mode: 0o600, flush: true });
  try { await fs.link(temp, dest); }
  finally { await fs.unlink(temp); }
  const handle = await fs.open(dir, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

async function released(service, session) {
  const file = assignmentFile(service, session);
  const dir = path.dirname(file);
  const prefix = path.basename(file, '.json') + '.round-';
  let names;
  try { names = await fs.readdir(dir); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const slugs = [];
  for (const name of names) {
    if (!name.startsWith(prefix) || !/^\d+\.json$/.test(name.slice(prefix.length))) continue;
    const record = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
    if (typeof record.slug === 'string') slugs.push(record.slug);
  }
  return slugs;
}

async function release(service, session, { slug, operation, n, project, strict = false }) {
  check(typeof operation === 'string' && operation && Number.isSafeInteger(n) && n > 0, 'invalid release');
  const file = assignmentFile(service, session, project);
  const dest = file.slice(0, -5) + `.round-${n}.json`;
  let prior;
  try { prior = JSON.parse(await fs.readFile(dest, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (prior !== undefined) {
    check(prior?.operation === operation && prior?.slug === slug && (!strict || prior?.checkout === checkout(session)), 'plan release changed');
    if (strict) {
      try { await fs.lstat(file); check(false, 'plan assignment changed'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    return;
  }
  let record;
  try { record = JSON.parse(await fs.readFile(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') { check(!strict || slug === null, 'plan assignment changed'); return; } throw error; }
  check(record.checkout === checkout(session) && record.slug === slug && typeof slug === 'string'
    && /^[a-z0-9][a-z0-9-]*$/.test(slug), 'plan assignment changed');
  const temp = path.join(path.dirname(file), randomUUID());
  await fs.writeFile(temp, JSON.stringify({ ...record, operation }), { flag: 'wx', mode: 0o600, flush: true });
  try { await fs.rename(temp, file); await fs.rename(file, dest); }
  finally { await fs.unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}

function planSlug(file) {
  return typeof file === 'string' && /^docs\/plans\/([a-z0-9][a-z0-9-]*)\//.exec(file)?.[1];
}

// A pre-native thread has no assignment file. Only adopt the hub's saved
// slug on the original legacy lead's checkout, never a model-supplied path.
async function resumeAssignment(service, lead, slug) {
  if (typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(slug)
      || lead.assistant || lead.project_lead || !matches(lead.branch, lead.thread_id)
      || !Object.values(service.sessions).some(old => old.role === 'lead' && (require('./selection').isStopped(service, old)
          || (lead.idle_start && lead.restart_attempt))
        && old.transport !== 'native' && old.thread_id === lead.thread_id && checkout(old) === checkout(lead))) return null;
  const exec = require('node:util').promisify(require('node:child_process').execFile);
  const cwd = lead.primary_worktree || lead.worktree;
  const project = require('./selection').sessionProject(service, lead);
  const git = async (dir, ...args) => (await exec('git', args, { cwd: dir, timeout: 10000 })).stdout.trim();
  const common = async dir => fs.realpath(await git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'));
  const head = await git(cwd, 'rev-parse', 'HEAD');
  const root = 'docs/plans/' + slug + '/';
  const tree = await git(cwd, 'ls-tree', head, '--', root + 'IDEA.md', root + 'PLAN.md');
  if (!tree) return null;
  const files = tree.split('\n');
  const idea = files.find(line => line.endsWith('\t' + root + 'IDEA.md'));
  const plan = files.find(line => line.endsWith('\t' + root + 'PLAN.md'));
  check(idea && files.every(line => line.startsWith('100644 blob '))
    && await common(cwd) === await common(project) && await git(cwd, 'rev-parse', '--show-toplevel') === await fs.realpath(cwd)
    && await git(cwd, 'branch', '--show-current') === lead.branch
    && (!plan || (await git(cwd, 'show', head + ':' + root + 'PLAN.md')).split(/\r?\n/).includes('slug: ' + slug))
    && await git(cwd, 'rev-parse', 'HEAD') === head, 'existing plan checkout changed');
  try { await assign(service, lead, slug); }
  catch (error) {
    if (error.code !== 'EEXIST' || await assigned(service, lead) !== slug) throw error;
  }
  return slug;
}

async function launchPlan(service, session, resumePlan) {
  const scope = service.options.nativePilotDocuments;
  if (scope !== '@thread') return scope;
  const isLead = session.role === 'lead';
  const lead = isLead ? session : service.sessions[session.started_by];
  if (!isLead) check(lead?.role === 'lead' && lead.thread_id === session.thread_id
    && lead.session_instance === session.started_by_instance && checkout(lead) === checkout(session),
    'plan starter changed');
  let slug;
  try {
    slug = await assigned(service, session);
    if (!slug && resumePlan && (isLead || lead.native_plan === scope)) {
      slug = await resumeAssignment(service, lead, resumePlan);
      if (!slug && isLead) console.error('machine: existing plan could not be adopted');
    }
  } catch (error) {
    if (!isLead) throw error;
    console.error('machine: existing plan could not be adopted');
  }
  if (isLead) return slug || scope;
  check(slug && ([scope, slug].includes(lead.native_plan) || (await released(service, session)).includes(lead.native_plan)), 'lead must create the plan first');
  return slug;
}

function allowed(role, slug, file) {
  if (typeof slug !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(slug) || typeof file !== 'string') return false;
  const base = 'docs/plans/' + slug + '/';
  if (role === 'lead') return ['IDEA.md', 'PLAN.md'].some(name => file === base + name);
  if (role === 'sub-lead') return ['PLAN.md', 'COMPLETION.md'].some(name => file === base + name);
  if (role === 'mapper') return file === base + 'MAP.md' || /^docs\/maps\/[A-Za-z0-9][A-Za-z0-9_-]*\.md$/.test(file);
  return role === 'designer' && file.startsWith(base)
    && /^artifacts\/mockup-[A-Za-z0-9][A-Za-z0-9_-]*\.html$/.test(file.slice(base.length));
}

// A read-only CLI may submit one complete document at a time. Require the
// exact clean base it read, never replace a previous mockup or follow a link.
async function document(service, session, input, run, identity) {
  const { file, content, base, message } = input;
  const { role } = session;
  const scope = service.options.nativePilotDocuments;
  const dynamic = scope === '@thread';
  const pinned = dynamic ? await assigned(service, session) : null;
  const old = dynamic ? await released(service, session) : [];
  const slug = dynamic ? pinned || planSlug(file) : scope;
  const idea = 'docs/plans/' + slug + '/IDEA.md';
  if (dynamic && !pinned) {
    check(!old.includes(slug), 'that plan belongs to a finished round');
    check(role === 'lead' && file === idea, 'document outside assignment');
  }
  const cwd = session.primary_worktree || session.worktree;
  const owners = service.nativeOwners;
  const lead = role === 'lead' ? session : service.sessions[session.started_by];
  const parent = lead && owners.owners.get(lead.name);
  const active = () => scope && service.options.nativePilotDocuments === scope && slug
    && (session.native_plan === slug || (dynamic && role === 'lead' && (session.native_plan === scope || old.includes(session.native_plan))))
    && (!dynamic || lead?.native_plan === scope || lead?.native_plan === slug || old.includes(lead?.native_plan))
    && (require('../../../connectors').machine(session.cli)?.native?.pilotLead || service.options.nativePilotProviders?.includes(session.cli))
    && service.options.nativePilotChildren === true && !service.options.nativeReadOnlyTools
    && service.sessions[session.name] === session && session.status === 'ready' && owners.owners.get(session.name)?.documentBinding === binding(session)
    && !parent?.stopped && !owners.owners.get(session.name)?.stopped
    && lead?.status === 'ready' && lead.role === 'lead' && require('./selection').enrolled(service.options, parent?.restartProject)
    && (!session.native_project || session.native_project === parent.restartProject)
    && (!lead.native_project || lead.native_project === parent.restartProject)
    && !lead.assistant && !lead.project_lead && owners.matches(parent, lead)
    && (role === 'lead' || lead.session_instance === session.started_by_instance)
    && lead.thread_id === session.thread_id && lead.worktree === session.worktree && lead.branch === session.branch
    && workspace(service.options, lead, session)
    && !service.archiveFenced(session.thread_id) && owners.matches(owners.owners.get(session.name), session);
  const read = input.operation === 'read-document';
  const readable = read && ['lead', 'sub-lead', 'mapper', 'designer'].some(r => allowed(r, slug, file));
  check(active() && (readable || allowed(role, slug, file)), 'document outside assignment');
  const git = async (...args) => {
    const result = await run('git', args, { cwd });
    check(result.ok, 'document git operation failed');
    return result.stdout.trim();
  };
  if (role === 'sub-lead') check(service.options.nativePilotBuilds === true && await require('./build').alive(service, session), 'inactive builder');
  const head = async () => {
    check(await git('rev-parse', '--show-toplevel') === await fs.realpath(cwd)
      && await git('branch', '--show-current') === session.branch, 'document checkout changed');
    return git('rev-parse', 'HEAD');
  };
  // A crash can leave the durable assignment in place before Git records
  // the first idea. Only that lead may finish the original write.
  if (dynamic && pinned && (role !== 'lead' || file !== idea)) {
    check((await git('ls-tree', await head(), '--', idea)).startsWith('100644 blob '), 'missing committed idea');
  }
  if (dynamic && !pinned) {
    const revision = await head();
    const root = 'docs/plans/' + slug;
    check(!await git('ls-tree', revision, '--', root), 'plan already exists');
    const exists = await fs.lstat(path.join(cwd, root)).then(() => true, error => {
      if (error.code === 'ENOENT') return false;
      throw error;
    });
    check(!exists && active(), 'plan already exists');
    if (read) return { base: revision, file, content: null };
  }
  if (read) {
    const revision = await head();
    const entry = await git('ls-tree', revision, '--', file);
    if (!entry) return { base: revision, file, content: null };
    check(entry.startsWith('100644 blob ') && Number(await git('cat-file', '-s', revision + ':' + file)) <= 120 * 1024,
      'unsupported document');
    const result = await run('git', ['cat-file', 'blob', revision + ':' + file], { cwd });
    check(result.ok && active(), 'document read unavailable');
    return { base: revision, file, content: result.stdout };
  }
  check(typeof content === 'string' && content.trim() && !content.includes('\0') && Buffer.byteLength(content) <= 120 * 1024
    && typeof message === 'string' && message.trim() && message.length <= 500 && !message.includes('\0')
    && typeof base === 'string' && /^[a-f0-9]{40}$/.test(base), 'invalid document');
  const clean = async () => {
    check(await head() === base && !await git('status', '--porcelain', '--ignored', '--', file), 'document base changed');
  };
  await clean();
  if (dynamic && !pinned) {
    check(active(), 'document owner changed');
    await assign(service, session, slug);
  }
  let dir = await fs.realpath(cwd);
  const parts = file.split('/');
  const dest = path.join(dir, file);
  for (const name of parts.slice(0, -1)) {
    dir = path.join(dir, name);
    try { await fs.mkdir(dir); } catch (e) { if (e.code !== 'EEXIST') throw e; }
    check(await fs.realpath(dir) === dir, 'invalid document directory');
  }
  const temp = path.join(dir, '.wc-' + randomUUID());
  await fs.writeFile(temp, content, { flag: 'wx' });
  try {
    await clean();
    check(active() && await fs.realpath(dir) === dir, 'document owner changed');
    if (await git('ls-files', '--', file)) {
      const stat = await fs.lstat(dest);
      check(role !== 'designer' && stat.isFile() && stat.nlink === 1 && !(stat.mode & 0o111), 'document cannot be replaced');
      await fs.rename(temp, dest);
    } else await fs.link(temp, dest);
  } finally {
    await fs.unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
  await git('add', '--', file);
  await git(...identity(cwd), 'commit', '--only', '-m', message, '--', file);
  const result = { ok: true, file, commit: await git('rev-parse', 'HEAD'), stderr: '' };
  if (role === 'sub-lead') await service.publishCommittedProgress(session, cwd, [file], result);
  return result;
}

module.exports = { planSlug, launchPlan, allowed, binding, document, workspace, currentAssignment, release, released };
