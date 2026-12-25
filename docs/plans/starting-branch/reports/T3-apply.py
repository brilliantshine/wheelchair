#!/usr/bin/env python3
"""T3: exact text replacements and appended tests. Run from the repository root."""
import pathlib

edits = {}
appends = {}


def edit(path, old, new):
    edits.setdefault(path, []).append((old, new))


# Commands: --base on start and save-idea.
edit('viewer/app/wc.js', "  if (operation === 'board-group') {\n", """  if (['start', 'save-idea'].includes(operation)) {
    const base = [];
    for (let index = 0; index < tail.length; index += 1) {
      if (tail[index] !== '--base') continue;
      if (tail[index + 1] === undefined || tail[index + 1].startsWith('--')) throw new Error('--base requires a value');
      base.push(tail[index += 1]);
    }
    if (base.length) body.base = base;
  }
  if (operation === 'board-group') {
""")
edit('viewer/app/wc.js', "comparison_mode: response.comparison_mode }\n", "comparison_mode: response.comparison_mode, base_branch: response.base_branch }\n")

edit('viewer/app/assistant-actions.js', "async function run(hub, input, policy) {\n", """// A command's `base` strings as the thread's `base_choice`; `parseBases` refuses bad ones.
async function baseChoice(hub, project, base) {
  if (base === undefined) return {};
  const multi = require('./multi-repo.js');
  let group = null;
  if (multi.isMultiRepoKey(project)) {
    group = await require('./settings.js').getMultiRepoProject(hub, multi.multiRepoId(project));
    if (!group) throw appError(404, 'project not found');
  }
  return { base_choice: require('./threads.js').parseBases(group?.repos, base) };
}

async function run(hub, input, policy) {
""")
edit('viewer/app/assistant-actions.js', """machine and message are required');
    try {
""", """machine and message are required');
    const choice = await baseChoice(hub, input.project, input.base);
    try {
""")
edit('viewer/app/assistant-actions.js', """        ...(input.verification !== undefined ? { verification: input.verification } : {}),
""", """        ...(input.verification !== undefined ? { verification: input.verification } : {}),
        ...choice,
""")
edit('viewer/app/assistant-actions.js', 'module.exports = { dispatch, run,', 'module.exports = { baseChoice, dispatch, run,')

edit('viewer/app/project-lead-actions.js', "...(input.verification !== undefined ? { verification: input.verification } : {}) });\n    const url =", "...(input.verification !== undefined ? { verification: input.verification } : {}), ...(await require('./assistant-actions.js').baseChoice(hub, scope.project, input.base)) });\n    const url =")

# Session list and restart context.
edit('viewer/app/threads.js', "function restartContextState(thread, by, queued = []) {\n", """// The effective base as agents are told it: one branch, or one per repository.
function baseBranchField(thread) {
  const bases = require('./rounds.js').basesOf(thread);
  const value = thread.multi_repo ? bases : bases.primary;
  return value && Object.keys(value).length ? { base_branch: value } : {};
}

function restartContextState(thread, by, queued = []) {
""")
edit('viewer/app/threads.js', """    slug: thread.slug,
    ...(thread.round ? { round: thread.round,""", """    slug: thread.slug,
    ...baseBranchField(thread),
    ...(thread.round ? { round: thread.round,""")
edit('viewer/app/threads.js', "module.exports = {\n  parseBases,\n", "module.exports = {\n  baseBranchField,\n  parseBases,\n")
edit('viewer/app/sessions.js', "return { post_verify, sessions: listed, ", "return { ...require('./threads.js').baseBranchField(thread), post_verify, sessions: listed, ")

# Handoff file and import.
H = 'viewer/app/handoff.js'
edit(H, "![1, 2, 3, 4, 5].includes(file.version)", "![1, 2, 3, 4, 5, 6].includes(file.version)")
edit(H, "keys(file.thread, ['id', 'title', 'slug'], ['verification'])", "keys(file.thread, ['id', 'title', 'slug'], ['verification', ...(file.version >= 6 ? ['base_branch'] : [])])")
edit(H, "return fail('invalid thread');\n", """return fail('invalid thread');
  if (file.version >= 6 && require('../../machine/lib/branches.js').nameProblem(file.thread.base_branch)) return fail('invalid base branch');
""")
edit(H, "if (file.version >= 5 && !Object.hasOwn(file, 'gallery'))", "if (file.version === 5 && !Object.hasOwn(file, 'gallery'))")
edit(H, """    file.version = 5; file.gallery.groups = groups || require('./handoff-groups.js').empty();
  }
""", """    file.version = 5; file.gallery.groups = groups || require('./handoff-groups.js').empty();
  }
  // A chosen base travels under a version older hubs refuse; a file without one keeps its shape.
  if (thread.base_branch) {
    file.version = 6; file.thread.base_branch = thread.base_branch;
    if (file.gallery) file.gallery.groups = groups || require('./handoff-groups.js').empty();
  }
""")
edit(H, """  if (file.version >= 5) {
    const checked = validateHandoffFile(""", """  if (file.version >= 5 && file.gallery) {
    const checked = validateHandoffFile(""")

O = 'viewer/app/handoff-ops.js'
edit(O, "verification: file.thread?.verification || null } : null,", "verification: file.thread?.verification || null, ...(file.thread?.base_branch ? { base_branch: file.thread.base_branch } : {}) } : null,")
edit(O, "thread.verification = op.carried.verification || null; }\n", """thread.verification = op.carried.verification || null; }
  if (op.carried?.base_branch) {
    require('./rounds.js').keepBases(thread);
    thread.base_branch = thread.default_branch = op.carried.base_branch;
  }
""")

# Tests.
T = 'viewer/test/app-handoff.test.js'
edit(T, "(f) => { f.version = 6; }, (f) => { f.extra = 1; },", "(f) => { f.version = 7; }, (f) => { f.extra = 1; },")
edit(T, "[6, 'user', 'unknown format or version']", "[7, 'user', 'unknown format or version']")
appends[T] = r"""
const baseOptions = { head: 'a'.repeat(40), stage: 'approved', repository: 'github.com/owner/repo' };

test('a handoff without a chosen base keeps the earlier version and shape, plain and with a gallery', () => {
  // The effective base is known, but nobody chose it.
  const plain = buildHandoffFile({ id, title: 'Title', slug: 'plan', default_branch: 'main', sent: [], cards: [] }, baseOptions);
  const head = { format: 'wheelchair-handoff', version: 4, exported_at: at };
  const rest = { repository: baseOptions.repository, branch: `wc/${id}`, head: baseOptions.head, stage: 'approved', history: [], lessons: [] };
  assert.equal(JSON.stringify({ ...plain, exported_at: at }), JSON.stringify({ ...head, thread: { id, title: 'Title', slug: 'plan' }, ...rest }));
  const { thread, a, b, version } = galleryFixture();
  const file = buildHandoffFile({ ...thread, default_branch: 'main' }, baseOptions);
  const member = ({ id: card, kind, plan, artifact, title, width, height }) => ({ id: card, kind, plan, artifact, title, format: 'mockup', width, height, at });
  const shown = ['a', 'b'].map(text => ({ at, who: 'lead', kind: 'artifact', text }));
  assert.equal(JSON.stringify({ ...file, exported_at: at }), JSON.stringify({ ...head, thread: { id, title: 'Gallery', slug: 'plan' }, ...rest, history: shown, gallery: { members: [member(a), member(b)], versions: [version], current: 'A' } }));
});

test('a chosen base travels in a new handoff version that only that version may carry', () => {
  const plain = buildHandoffFile({ id, title: 'Title', slug: 'plan', base_branch: 'dev', default_branch: 'dev', sent: [], cards: [] }, baseOptions);
  assert.equal(plain.version, 6); assert.equal(plain.thread.base_branch, 'dev'); assert.equal(Object.hasOwn(plain, 'gallery'), false); assert.ok(valid(plain));
  const withGallery = buildHandoffFile({ ...galleryFixture().thread, base_branch: 'dev' }, baseOptions);
  assert.equal(withGallery.version, 6); assert.ok(withGallery.gallery.groups); assert.ok(valid(withGallery));
  for (const [change, what] of [
    [f => { f.version = 4; }, 'invalid thread'],
    [f => { f.version = 7; }, 'unknown format or version'],
    [f => { delete f.thread.base_branch; }, 'invalid base branch'],
    [f => { f.thread.base_branch = 'wc/other'; }, 'invalid base branch'],
  ]) {
    const changed = structuredClone(plain); change(changed);
    assert.equal(validateHandoffFile(JSON.stringify(changed)).what, what);
  }
});
"""

I = 'viewer/test/app-handoff-import.test.js'
edit(I, "  assert.deepEqual(start.body.from_remote_branch, { sha });\n", "  assert.deepEqual(start.body.from_remote_branch, { sha });\n  assert.equal(Object.hasOwn(start.body, 'base_branch'), false);\n")
appends[I] = r"""
const basedBytes = () => Buffer.from(JSON.stringify({ ...file, version: 6, thread: { ...file.thread, base_branch: 'dev' } }));

test('import keeps the chosen base as the effective base, on create and advance', async () => {
  const created = await operationFixture();
  assert.equal((await importHandoff(created.hub, basedBytes(), 'hub', '/project')).outcome, 'created');
  const made = await created.hub.thread(file.thread.id);
  assert.equal(made.base_branch, 'dev'); assert.equal(made.default_branch, 'dev');
  for (const [upload, recorded, expected] of [[basedBytes(), 'main', 'dev'], [bytes(), 'release', 'release']]) {
    const f = await operationFixture({ inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', relation: 'ahead', worktree_exists: false } });
    await f.hub.save({ id: file.thread.id, machine: 'hub', project: '/project', slug: 'title', default_branch: recorded, base_branch: recorded, rounds: [{ n: 1 }], round: { n: 2 }, sessions: [], queues: {}, cards: [], pinned: {} });
    assert.equal((await importHandoff(f.hub, upload, 'hub', '/project')).outcome, 'advanced');
    const thread = await f.hub.thread(file.thread.id);
    assert.equal(thread.base_branch, expected); assert.equal(thread.default_branch, expected);
    // The finished round keeps the base it had before the import moved the thread.
    if (expected !== recorded) assert.deepEqual(thread.rounds[0].bases, { primary: recorded });
  }
});

test("the imported lead's start sends the base from the file", async (t) => {
  const { setup, close, api } = require('./helpers/app.js');
  const { Hub } = require('../app/hub.js');
  const c = await setup(); t.after(() => close(c));
  await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
  const sha = 'b'.repeat(40);
  Object.assign(c.machine.handoffReplies, {
    inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', worktree_exists: false },
    known: { known: false, local_branch: false, checked_out: [] },
    'claim-commit': { sha }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { result: 'ok' },
  });
  const response = await fetch(`${c.server.url}/api/threads/import?machine=hub&project=%2Ftmp%2Fproject`, { method: 'POST', headers: { 'x-graph-token': c.server.token, origin: new URL(c.server.url).origin }, body: basedBytes() });
  assert.equal(response.status, 200); assert.equal((await response.json()).outcome, 'created');
  const start = c.machine.calls.find((call) => call.path === '/v1/sessions' && call.method === 'POST');
  assert.equal(start.body.base_branch, 'dev');
  const thread = await new Hub({ stateDir: c.state }).thread(file.thread.id);
  assert.equal(thread.base_branch, 'dev'); assert.equal(thread.default_branch, 'dev');
});
"""

A = 'viewer/test/assistant.test.js'
appends[A] = r"""
test('assistant start passes a chosen base to the thread and its lead, and none without one', async () => {
  const c = await setup();
  try {
    await api(c, '/settings/preferences', { method: 'PUT', body: { assistant: 'on' } });
    const status = (await api(c, '/assistant')).body;
    const lead = (await api(c, `/threads/${status.thread}/chat`)).body.thread.sessions[0].name;
    const start = async (extra) => {
      const created = await machinePost(c, '/machine/assistant', { calling_session: lead, action: 'start', project: '/tmp/project', machine: 'hub', message: 'Work', ...extra });
      assert.equal(created.body.ok, true, JSON.stringify(created.body));
      const saved = JSON.parse(await fs.readFile(path.join(c.state, 'threads', `${created.body.thread}.json`), 'utf8'));
      const sent = c.machine.calls.find((call) => call.path === '/v1/sessions' && call.body?.thread_id === created.body.thread);
      return { saved, sent: sent.body };
    };
    const chosen = await start({ base: ['dev'] });
    assert.equal(chosen.saved.base_branch, 'dev'); assert.equal(chosen.sent.base_branch, 'dev');
    const plain = await start({});
    assert.equal(Object.hasOwn(plain.saved, 'base_branch'), false); assert.equal(Object.hasOwn(plain.sent, 'base_branch'), false);
  } finally { await close(c); }
});

test('assistant start takes alias:branch for several repositories and refuses bad bases before creating anything', async () => {
  const { Hub } = require('../app/hub.js');
  const settings = require('../app/settings.js');
  const { run } = require('../app/assistant-actions.js');
  const hub = new Hub({ stateDir: await require('./helpers/server.js').makeDir('assistant-base-') });
  await hub.state.init();
  await settings.update(hub, (v) => { v.multi_repo_projects.push({ id: 'pair', name: 'Pair', machine: 'hub', primary: 'app', repos: [{ alias: 'app', path: '/tmp/app' }, { alias: 'lib', path: '/tmp/lib' }] }); });
  const created = [];
  hub.createThread = async (input) => { created.push(input); return { id: 'new' }; };
  const start = (project, base) => run(hub, { action: 'start', project, machine: 'hub', message: 'Work', ...(base ? { base } : {}) }, { source: {} });
  await start('multi:pair', ['app:dev', 'lib:release/2']);
  assert.deepEqual(created[0].base_choice, { app: 'dev', lib: 'release/2' });
  await start('multi:pair');
  assert.equal(Object.hasOwn(created[1], 'base_choice'), false);
  for (const [project, base, message] of [
    ['multi:pair', ['nope:dev'], /invalid base repository/],
    ['multi:pair', ['dev'], /invalid base repository/],
    ['multi:pair', ['app:wc/x'], /used by threads/],
    ['/tmp/app', ['wc-tools/x'], /used by threads/],
    ['/tmp/app', ['lib:dev'], /invalid base repository/],
    ['/tmp/app', 'dev', /base must be an array/],
  ]) await assert.rejects(start(project, base), (e) => e.status === 400 && message.test(e.message), String(base));
  assert.equal(created.length, 2);
});

test('assistant start sends every --base as an array and refuses one without a value', async () => {
  const wc = require('../app/wc.js');
  const file = path.join(await require('./helpers/server.js').makeDir('assistant-base-cli-'), 'message.txt');
  await fs.writeFile(file, 'Work');
  const args = ['--project', '/tmp/project', '--machine', 'hub', '--message-file', file];
  assert.deepEqual(wc.assistantRequest('start', [...args, '--base', 'app:dev', '--base', 'lib:main']).body.base, ['app:dev', 'lib:main']);
  assert.equal(Object.hasOwn(wc.assistantRequest('start', args).body, 'base'), false);
  assert.throws(() => wc.assistantRequest('start', [...args, '--base']), /--base requires a value/);
});
"""

P = 'viewer/test/app-project-lead-parity.test.js'
appends[P] = r"""
test('17. project lead start and save-idea carry --base to the thread, and nothing without it', async (t) => {
  const msgFile = path.join(await makeDir('start-base-cli-'), 'msg.txt');
  await fs.writeFile(msgFile, 'Work');
  for (const operation of ['start', 'save-idea']) {
    assert.deepEqual(wc.assistantRequest(operation, ['--message-file', msgFile, '--base', 'dev'], true).body.base, ['dev']);
    assert.equal(Object.hasOwn(wc.assistantRequest(operation, ['--message-file', msgFile], true).body, 'base'), false);
  }

  const c = await setup();
  t.after(() => close(c));
  await seedThread(c, { title: 'Seed' });
  const pl = await createProjectLead(c);
  const { hub } = await makeHubFromSetup(c);
  t.after(() => hub.close());
  await hub.updateThread(pl, (doc) => addReadyLead(doc, 'wc-pl-17'));
  hub.call = async (_m, p) => p === '/v1/sessions/start'
    ? { name: 'wc-new-lead', status: 'running', live: true }
    : { checked: { ok: true, path: PROJECT }, ok: true };
  const act = (action, extra) => projectLeadActions.dispatch(hub, { action, message: 'Work', calling_session: 'wc-pl-17', ...extra }, 'hub');

  for (const action of ['start', 'save-idea']) {
    const chosen = await hub.thread((await act(action, { base: ['dev'] })).thread);
    assert.deepEqual(chosen.base_choice, { primary: 'dev' }, action);
    if (action === 'start') assert.equal(chosen.base_branch, 'dev');
    const plain = await hub.thread((await act(action, {})).thread);
    assert.equal(plain.base_choice, undefined, action);
    assert.equal(plain.base_branch, undefined, action);
    await assert.rejects(act(action, { base: ['wc/x'] }), { status: 400 });
  }
});
"""

W = 'viewer/test/wc-cli.test.js'
appends[W] = r"""
test('session list output keeps the base, compact and full', async () => {
  const base_branch = { app: 'dev', lib: 'main' };
  const server = http.createServer((req, res) => { req.resume(); req.on('end', () => res.end(JSON.stringify({ sessions: [], base_branch }))); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const run = args => new Promise((resolve, reject) => { const child = spawn(process.execPath, [cli, 'session', ...args], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } }); let out = ''; child.stdout.on('data', c => out += c); child.on('error', reject); child.on('close', code => code ? reject(new Error(`exit ${code}`)) : resolve(JSON.parse(out))); });
  try {
    assert.deepEqual((await run(['list'])).base_branch, base_branch);
    assert.deepEqual((await run(['list', '--full'])).base_branch, base_branch);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('session list and restart context carry the effective base, single and multi-repo', async (t) => {
  const { Hub } = require('../app/hub.js');
  const sessions = require('../app/sessions.js');
  const threads = require('../app/threads.js');
  const hub = new Hub({ stateDir: makeTempSync('wc-base-') });
  await hub.state.init();
  t.after(() => hub.close());
  const member = (alias, default_branch, extra = {}) => ({ alias, path: `/tmp/${alias}`, default_branch, ...extra });
  const cases = [
    [{ default_branch: 'dev', base_branch: 'dev' }, 'dev'],
    [{ default_branch: 'main' }, 'main'],
    [{ default_branch: 'dev', multi_repo: { primary: 'app', repos: [member('app', 'dev', { base_branch: 'dev' }), member('lib', 'main')] } }, { app: 'dev', lib: 'main' }],
    [{ default_branch: 'main', multi_repo: { primary: 'app', repos: [member('app', 'main'), member('lib', 'trunk')] } }, { app: 'main', lib: 'trunk' }],
    [{}, undefined],
  ];
  for (const [index, [fields, expected]] of cases.entries()) {
    const name = `wc-base${index}-lead`;
    const thread = { ...threads.emptyThread({ project: '/tmp/x', machine: 'hub' }), ...fields, sessions: [{ name, role: 'lead', live: true }] };
    await hub.save(thread);
    assert.deepEqual((await sessions.sessionRequest(hub, { calling_session: name, action: 'list' })).base_branch, expected);
    assert.deepEqual(threads.restartContextState(thread).base_branch, expected);
  }
});
"""

texts = {}
for path in sorted(set(edits) | set(appends)):
    text = pathlib.Path(path).read_text()
    for old, new in edits.get(path, []):
        count = text.count(old)
        assert count == 1, f'{path}: expected once, found {count}: {old!r}'
        text = text.replace(old, new)
    addition = appends.get(path)
    if addition:
        assert addition not in text, f'{path}: already applied'
        text += addition
    texts[path] = text
for path, text in texts.items():
    pathlib.Path(path).write_text(text)
print(f'changed {len(texts)} files')
