'use strict';
// T12 changes that the worker's whole-file edit tool could not apply.
// Run once from the repository root: node docs/plans/starting-branch/reports/T12-patch.js
// Every anchor must occur exactly once, or nothing further is written for that file.
const fs = require('fs');
function sub(file, from, to) {
  const text = fs.readFileSync(file, 'utf8');
  if (text.split(from).length !== 2) throw new Error(`anchor not unique/missing in ${file}: ${from.slice(0, 80)}`);
  fs.writeFileSync(file, text.replace(from, () => to));
}

const T = 'viewer/app/threads.js';
{
  const text = fs.readFileSync(T, 'utf8');
  const start = text.indexOf('async function resolveThreadBases'), end = text.indexOf('async function createThread');
  if (start < 0 || end < start) throw new Error('resolver markers');
  fs.writeFileSync(T, text.slice(0, start) + `// Spec S1's table. The one place a thread's base is chosen; runs before its first start.
async function resolveThreadBases(hub, thread) {
  if (thread.assistant || thread.project_lead) return;
  const settingsStore = require('./settings.js');
  const settings = await settingsStore.load(hub);
  const choice = validateBaseChoice(thread, thread.base_choice);
  const sourceId = thread.package_of || (thread.depends_on_parent ? thread.parent : null);
  let source = null, bases = {};
  if (sourceId) {
    // A parent that no longer exists has no base to build on.
    try { source = await hub.thread(sourceId); } catch (error) { if (error.status !== 404) throw error; }
  }
  if (source) {
    const rounds = require('./rounds.js');
    bases = rounds.basesOf(source, thread.package_of ? null : rounds.builtOn(source, thread));
  }
  const sourceMembers = !source ? [] : source.multi_repo?.repos || [{ ...source, alias: 'primary', path: source.project }];
  const members = thread.multi_repo?.repos || [thread];
  for (const member of members) {
    const alias = thread.multi_repo ? member.alias : 'primary';
    const repoPath = thread.multi_repo ? member.path : thread.project;
    const matched = sourceMembers.find(repo => normalizeProjectPath(repo.path) === normalizeProjectPath(repoPath));
    const inherited = matched ? bases[matched.alias] : null;
    let base = choice[alias] || null;
    if (!base && thread.imported) base = member.base_branch || null;
    if (!base && inherited) {
      // A parent that merely sat on the repository default chose nothing: start as today.
      const isDefault = matched.repository_default ? inherited === matched.repository_default : !matched.base_branch;
      if (!isDefault) base = inherited;
    } else if (!base) base = settingsStore.projectBaseBranchFor(settings, repoPath);
    delete member.default_branch;
    delete member.base_branch;
    delete member.repository_default;
    if (base) { member.base_branch = base; member.default_branch = base; }
  }
  if (thread.multi_repo) {
    const primary = members.find(repo => repo.alias === thread.multi_repo.primary) || members[0];
    if (primary.default_branch) thread.default_branch = primary.default_branch;
    else delete thread.default_branch;
  }
  await hub.save(thread);
}

function saveBaseChoice(thread, input) {
  const choice = validateBaseChoice(thread, input);
  if (Object.keys(choice).length) thread.base_choice = choice;
  else delete thread.base_choice;
}

` + text.slice(end));
}
sub(T, "if (input.base_choice != null) thread.base_choice = validateBaseChoice(thread, input.base_choice);", "saveBaseChoice(thread, input.base_choice);");
sub(T, "if (Object.hasOwn(input, 'base_choice')) thread.base_choice = validateBaseChoice(thread, input.base_choice);", "if (Object.hasOwn(input, 'base_choice')) saveBaseChoice(thread, input.base_choice);");

const S = 'viewer/app/sessions.js';
sub(S, `    if (started.default_branch) thread.default_branch = started.default_branch;
    return;`, `    // Fill an empty base, never move a recorded one (Spec S1).
    if (started.default_branch && !thread.default_branch) thread.default_branch = started.default_branch;
    if (started.repository_default) thread.repository_default = started.repository_default;
    return;`);
sub(S, `      if (received) for (const key of ['worktree', 'default_branch', 'origin_slug']) repo[key] = received[key] || null;`, `      if (!received) continue;
      for (const key of ['worktree', 'origin_slug']) repo[key] = received[key] || null;
      repo.default_branch = repo.default_branch || received.default_branch || null;
      if (received.repository_default) repo.repository_default = received.repository_default;`);
sub(S, `    thread.default_branch = primaryRepo(thread).default_branch;
  } else if (started.default_branch) thread.default_branch = started.default_branch;
}`, `    thread.default_branch = primaryRepo(thread).default_branch;
  }
}
// The recorded base goes to the machine on every start, under its own field.
function baseField(record) {
  const base = record.default_branch || record.base_branch;
  return base ? { base_branch: base } : {};
}
const hasChosenBase = thread => Boolean(thread.base_branch || thread.multi_repo?.repos.some(repo => repo.base_branch));`);
sub(S, `repos: thread.multi_repo.repos.map(({ alias, path }) => ({ alias, path })) } } : {}),
    ...(thread.project_lead && !helper`, `repos: thread.multi_repo.repos.map(repo => ({ alias: repo.alias, path: repo.path, ...(thread.project_lead ? {} : baseField(repo)) })) } } : baseField(thread.project_lead ? {} : thread)),
    ...(thread.project_lead && !helper`);
sub(S, `  if (binding && !current) {
    throw appError(503, 'machine service status unavailable');`, `  // An older machine ignores base_branch, so a chosen base needs a status to check it by.
  if ((binding || hasChosenBase(thread)) && !current) {
    throw appError(503, 'machine service status unavailable');`);

const L = 'viewer/app/live-restart.js';
sub(L, `        || !require('node:util').isDeepStrictEqual(source.multi_repo, expected.multi_repo))`, `        // The base may have been recorded after the source started; identity is what must match.
        || !require('node:util').isDeepStrictEqual(withoutBases(source.multi_repo), withoutBases(expected.multi_repo)))`);
sub(L, `function checkNativeSource(status, thread, lead) {`, `const withoutBases = group => group && { ...group, repos: group.repos.map(({ base_branch, ...repo }) => repo) };

function checkNativeSource(status, thread, lead) {`);

const A = 'viewer/app/API.md';
sub(A, "| `POST /threads` | `{project,machine?,message?,title?,stub?,files?,group?}` |", "| `POST /threads` | `{project,machine?,message?,title?,stub?,files?,group?,base_choice?}` (`base_choice` is `{[alias or \"primary\"]: branch}`, the branch picked for this thread; null or absent means none; an invalid name or repository returns 400. The thread record then carries `default_branch` (effective base), `base_branch` (only when chosen or from a setting) and, after a start, `repository_default`, per member for multi-repo. A start with a chosen base returns 503 when the machine's status cannot be read) |");
sub(A, "| `PUT /threads/:id/stub` | `{title:string,context:string,expected_title?:string,expected_text?:string}` |", "| `PUT /threads/:id/stub` | `{title:string,context:string,expected_title?:string,expected_text?:string,base_choice?}` (`base_choice` as in `POST /threads`; absent keeps the saved pick, null clears it) |");

// Test machine: opt-in answers for bases, default behaviour unchanged.
const M = 'viewer/test/helpers/app-machine.js';
sub(M, `function startSession(response, sessions, input, identityRoles) {`, `function startSession(response, sessions, input, identityRoles, repositoryDefault) {`);
sub(M, `    default_branch: input.default_branch || 'main',
  };
  sessions.set(input.name, session);`, `    default_branch: input.default_branch || 'main',
  };
  // Opt-in: answer bases as the real service does, for a repository default of this name.
  if (repositoryDefault) {
    session.default_branch = input.base_branch || repositoryDefault;
    session.repository_default = repositoryDefault;
  }
  sessions.set(input.name, session);`);
{
  const text = fs.readFileSync(M, 'utf8');
  const next = text.replace(/(?<!function )startSession\(([^\n]*?)identityRoles\)/g, 'startSession($1identityRoles, repositoryDefault)');
  if (next === text) throw new Error('no startSession calls');
  fs.writeFileSync(M, next);
}
sub(M, `    get branchAnswer() { return branchAnswer; },`, `    set repositoryDefault(value) { repositoryDefault = value; },
    get branchAnswer() { return branchAnswer; },`);
sub(M, `  let branchAnswer = null;`, `  let branchAnswer = null;
  let repositoryDefault = null;`);
sub(M, `projectsAvailable = true; branchAnswer = null;`, `projectsAvailable = true; branchAnswer = null; repositoryDefault = null;`);

fs.appendFileSync('viewer/test/app-new-thread.test.js', `
const setBase = (context, branch) => api(context, '/settings/project-base-branch', { method: 'PUT', body: { project: '/tmp/project', branch } });
const startBodies = context => context.machine.calls.filter(call => call.method === 'POST' && call.path === '/v1/sessions').map(call => call.body);

test('a start sends the picked branch over the setting, then the setting, then nothing', async () => {
  await withContext(async (context) => {
    const unset = await thread(context);
    assert.equal(startBodies(context).at(-1).base_branch, undefined);
    assert.equal(unset.base_branch, undefined);
    await setBase(context, 'develop');
    const fromSetting = await thread(context);
    assert.equal(startBodies(context).at(-1).base_branch, 'develop');
    assert.equal(fromSetting.base_branch, 'develop');
    await thread(context, { base_choice: { primary: 'release' } });
    assert.equal(startBodies(context).at(-1).base_branch, 'release');
    const byName = await thread(context, { base_choice: { primary: 'main' } });
    assert.equal(startBodies(context).at(-1).base_branch, 'main');
    assert.equal(byName.base_branch, 'main');
    await setBase(context, 'other');
    const later = await api(context, \`/threads/\${fromSetting.id}/chat\`);
    assert.equal(later.body.thread.base_branch, 'develop');
  });
});

test('a later start keeps the recorded base after the repository default is renamed', () => {
  const { adoptLeadReceipt, sessionProject } = require('../app/sessions.js');
  const single = { id: 'aaaaaaaaaaaa', project: '/srv/proj', branch: 'wc/x' };
  adoptLeadReceipt(single, 'lead', { worktree: '/w', default_branch: 'main', repository_default: 'main' });
  adoptLeadReceipt(single, 'lead', { worktree: '/w', default_branch: 'trunk', repository_default: 'trunk' });
  assert.equal(single.default_branch, 'main');
  assert.equal(single.repository_default, 'trunk');
  assert.equal(sessionProject(single).base_branch, 'main');
  const multi = { id: 'bbbbbbbbbbbb', multi_repo: { id: 'g', primary: 'one', repos: [{ alias: 'one', path: '/srv/one' }, { alias: 'two', path: '/srv/two', base_branch: 'dev', default_branch: 'dev' }] } };
  const receipt = name => ({ worktree: '/w', repos: [{ alias: 'one', worktree: '/w/one', default_branch: name, repository_default: name }, { alias: 'two', worktree: '/w/two', default_branch: name, repository_default: name }] });
  adoptLeadReceipt(multi, 'lead', receipt('main'));
  delete multi.worktree;
  adoptLeadReceipt(multi, 'lead', receipt('trunk'));
  assert.deepEqual(sessionProject(multi).multi_repo.repos.map(repo => repo.base_branch), ['main', 'dev']);
  assert.deepEqual(multi.multi_repo.repos.map(repo => repo.repository_default), ['trunk', 'trunk']);
});

test('a chosen base refuses a start with 503 when machine status cannot be read', async () => {
  await withContext(async (context) => {
    await thread(context);
    context.machine.statusOverride = { status: 500, body: { error: 'down' } };
    const before = startBodies(context).length;
    await thread(context);
    assert.equal(startBodies(context).length, before + 1, 'no status check without a chosen base');
    const refused = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', cli: 'codex', base_choice: { primary: 'dev' } } });
    assert.equal(refused.status, 503);
    assert.equal(startBodies(context).length, before + 1);
  });
});

test('follow-ups and package parts take their base from the right row of the table', async () => {
  const { resolveThreadBases } = require('../app/threads.js');
  const records = new Map();
  const hub = { state: { settings: async () => ({ project_base_branch: { '/srv/proj': 'setting', '/srv/new': 'other' } }) }, save: async () => {}, thread: async id => records.get(id) };
  const resolve = async child => { await resolveThreadBases(hub, child); return child; };
  records.set('p', { project: '/srv/proj', base_branch: 'dev', default_branch: 'dev', repository_default: 'main' });
  const follow = () => ({ project: '/srv/proj', parent: 'p', parent_round: 1, depends_on_parent: true });
  assert.equal((await resolve(follow())).base_branch, 'dev');
  assert.equal((await resolve({ ...follow(), base_choice: { primary: 'picked' } })).base_branch, 'picked');
  assert.equal((await resolve({ ...follow(), depends_on_parent: false })).base_branch, 'setting');
  assert.equal((await resolve({ project: '/srv/proj', package_of: 'p' })).base_branch, 'dev');
  records.set('p', { project: '/srv/proj', default_branch: 'main', repository_default: 'main' });
  const plain = await resolve(follow());
  assert.equal(plain.base_branch, undefined);
  assert.equal(plain.default_branch, undefined);
  records.set('p', { project: '/srv/proj', default_branch: 'main' });
  assert.equal((await resolve(follow())).default_branch, undefined);
  const members = [{ alias: 'one', path: '/srv/proj', base_branch: 'dev', default_branch: 'dev', repository_default: 'main' }];
  records.set('p', { multi_repo: { primary: 'one', repos: members }, round: { n: 2 }, rounds: [{ n: 1 }] });
  const child = await resolve({ parent: 'p', parent_round: 1, depends_on_parent: true, default_branch: 'stale',
    multi_repo: { primary: 'one', repos: [{ ...members[0], base_branch: 'stale', default_branch: 'stale' }, { alias: 'two', path: '/srv/new', base_branch: 'stale' }] } });
  assert.deepEqual(child.multi_repo.repos.map(repo => repo.base_branch), ['dev', 'other']);
  assert.equal(child.default_branch, 'dev');
});
`);
fs.appendFileSync('viewer/test/app-new-stub.test.js', `
test('a saved idea keeps its pick, else takes the setting at opening', async () => {
  await withContext(async (context) => {
    const setBase = branch => api(context, '/settings/project-base-branch', { method: 'PUT', body: { project: '/tmp/project', branch } });
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    await setBase('old');
    const picked = (await save(context, { message: 'one', cli: 'codex', base_choice: { primary: 'picked' } })).body;
    const edited = (await save(context, { message: 'two', cli: 'codex' })).body;
    const plain = (await save(context, { message: 'three', cli: 'codex' })).body;
    await api(context, \`/threads/\${edited.id}/stub\`, { method: 'PUT', body: { title: 'two', context: 'two', base_choice: { primary: 'edited' } } });
    await setBase('new');
    for (const [saved, expected] of [[picked, 'picked'], [edited, 'edited'], [plain, 'new']]) {
      const opened = await post(context, \`/threads/\${saved.id}/open\`, {});
      assert.equal(opened.status, 200);
      assert.equal(opened.body.base_branch, expected);
    }
  });
});
`);
