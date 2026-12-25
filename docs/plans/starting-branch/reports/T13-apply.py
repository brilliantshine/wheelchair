#!/usr/bin/env python3
"""T13: run once from the repository root. Every old text must occur exactly once."""
import pathlib

files = {}


def read(path):
    if path not in files:
        files[path] = pathlib.Path(path).read_text()
    return files[path]


def rep(path, old, new):
    text = read(path)
    count = text.count(old)
    assert count == 1, f'{path}: expected one occurrence, found {count}: {old[:80]!r}'
    files[path] = text.replace(old, new)


def before(path, anchor, new):
    rep(path, anchor, new + anchor)


def after(path, anchor, new):
    rep(path, anchor, anchor + new)


def append(path, new):
    files[path] = read(path) + new


THREADS = 'viewer/app/threads.js'
SESSIONS = 'viewer/app/sessions.js'
ROUTES = 'viewer/app/routes.js'

# ---- the machine's branch and alias reach the hub (outside the brief's files) ----
after('viewer/app/machine-client.js', "if (typeof result.body.code === 'string') error.code = result.body.code;\n",
      "        for (const key of ['branch', 'alias']) if (typeof result.body[key] === 'string') error[key] = result.body[key];\n")

# ---- threads.js: one table for the start and for what pages see ----
rep(THREADS, '''// Spec S1's table. The one place a thread's base is chosen; runs before its first start.
async function resolveThreadBases(hub, thread) {''', r'''const baseSourceId = thread => thread.package_of || (thread.depends_on_parent ? thread.parent : null);

async function baseSource(hub, thread) {
  const id = baseSourceId(thread);
  if (!id) return null;
  // A parent that no longer exists has no base to build on.
  try { return await hub.thread(id); } catch (error) { if (error.status !== 404) throw error; return null; }
}

// Spec S1's table without a pick for this thread: {alias or 'primary': branch, or null for the repository default}.
function baseDefaults(thread, settings, source) {
  const settingsStore = require('./settings.js');
  if (!baseSourceId(thread)) source = null;
  let bases = {};
  if (source) {
    const rounds = require('./rounds.js');
    bases = rounds.basesOf(source, thread.package_of ? null : rounds.builtOn(source, thread));
  }
  const sourceMembers = !source ? [] : source.multi_repo?.repos || [{ ...source, alias: 'primary', path: source.project }];
  const defaults = {};
  for (const member of thread.multi_repo?.repos || [thread]) {
    const alias = thread.multi_repo ? member.alias : 'primary';
    const repoPath = thread.multi_repo ? member.path : thread.project;
    const matched = sourceMembers.find(repo => normalizeProjectPath(repo.path) === normalizeProjectPath(repoPath));
    const inherited = matched ? bases[matched.alias] : null;
    let base = (thread.imported && member.base_branch) || null;
    if (!base && inherited) {
      // A parent that merely sat on the repository default chose nothing: start as today.
      const isDefault = matched.repository_default ? inherited === matched.repository_default : !matched.base_branch;
      if (!isDefault) base = inherited;
    } else if (!base) base = settingsStore.projectBaseBranchFor(settings, repoPath);
    defaults[alias] = base || null;
  }
  return defaults;
}

// A thread as pages see it: an unopened saved idea carries the fallback the resolver would use,
// and none of the base values copied from its parent, which its first start ignores.
function publicBases(copy, settings, source) {
  delete copy._base_held;
  delete copy._base_start;
  if (!copy.stub || copy.sessions?.length) return copy;
  copy.base_fallback = baseDefaults(copy, settings, source);
  delete copy.default_branch;
  delete copy.base_branch;
  if (copy.multi_repo) copy.multi_repo = { ...copy.multi_repo, repos: copy.multi_repo.repos.map(({ default_branch, base_branch, ...repo }) => repo) };
  return copy;
}

async function publishBases(hub, copy) {
  if (!copy.stub || copy.sessions?.length) return publicBases(copy);
  return publicBases(copy, await require('./settings.js').load(hub), await baseSource(hub, copy));
}

// Spec S5: what a first start that could not get its branch leaves waiting.
async function holdFailedStart(hub, thread, error, held, constraints) {
  if (error.baseProblem) {
    if (held) (thread._base_held ||= []).push({ id: crypto.randomUUID(), at: new Date().toISOString(), ...held });
    if (Object.keys(constraints).length) thread._base_start = constraints;
    await hub.save(thread);
  }
  throw error;
}

// A message written while the start waits for another branch joins the ones already held.
async function holdForBase(hub, thread, text, remember) {
  const held = { id: crypto.randomUUID(), text, source: 'user', at: new Date().toISOString() };
  remember(held);
  (thread._base_held ||= []).push(held);
  thread.user_at = held.at;
  await hub.save(thread);
  return { queued: true, id: held.id, at: held.at };
}

// Each entry leaves the held list in the same save that queues it, so it is delivered once.
async function deliverHeld(hub, thread, lead) {
  while (thread._base_held?.length) {
    const held = thread._base_held.shift();
    if (!thread._base_held.length) delete thread._base_held;
    await hub.enqueue(thread, lead.name, held.text, held.source, false, {
      onEnqueued: message => Object.assign(message, held),
      ...(held.follow ? { followThrough: { first: held.follow.kind === 'first', text: held.follow.text } } : {}),
    });
  }
}

// `POST /threads/:id/base`: save the new pick and run the failed start again.
async function retryBase(hub, id, input) {
  const thread = await hub.thread(id);
  require('./handoff.js').refuseFrozen(hub, thread);
  if (thread.archived) throw appError(409, 'this thread is archived');
  if (!thread.base_problem) throw appError(409, 'this thread has no failed start to retry');
  if (!input || !Object.hasOwn(input, 'base_choice')) throw appError(400, 'base_choice is required');
  await assertPackageMemberStartAllowed(hub, thread);
  const picked = validateBaseChoice(thread, input.base_choice);
  const choice = input.base_choice === null ? {} : { ...thread.base_choice, ...picked };
  if (Object.keys(choice).length) thread.base_choice = choice;
  else delete thread.base_choice;
  const problem = thread.base_problem;
  delete thread.base_problem;
  await hub.save(thread);
  let lead;
  try {
    await resolveThreadBases(hub, thread);
    lead = await startSession(hub, thread, { role: 'lead', cli: thread.cli, ...thread._base_start, brief: '', tier: 'top' });
  } catch (error) {
    // Any other failure must leave the thread retryable.
    if (!thread.base_problem) { thread.base_problem = problem; await hub.save(thread); }
    throw error;
  }
  delete thread._base_start;
  await deliverHeld(hub, thread, lead);
  await hub.save(thread);
  return thread;
}

// Spec S1's table. The one place a thread's base is chosen; runs before its first start.
async function resolveThreadBases(hub, thread) {''')

text = read(THREADS)
start = text.index('  const settingsStore = require(\'./settings.js\');\n  const settings = await settingsStore.load(hub);\n  const choice = validateBaseChoice(thread, thread.base_choice);')
end = text.index('    delete member.default_branch;\n    delete member.base_branch;', start)
old_body = text[start:end]
assert "const inherited = matched ? bases[matched.alias] : null;" in old_body
rep(THREADS, old_body, '''  const settings = await require('./settings.js').load(hub);
  const choice = validateBaseChoice(thread, thread.base_choice);
  const defaults = baseDefaults(thread, settings, await baseSource(hub, thread));
  const members = thread.multi_repo?.repos || [thread];
  for (const member of members) {
    const alias = thread.multi_repo ? member.alias : 'primary';
    const base = choice[alias] || defaults[alias];
''')

# createThread
rep(THREADS, '''    const started = await startSession(hub, current, {
      role: 'lead',
      cli: current.cli,
      ...antigravityStartConstraints(input),
      brief: '',
      tier: 'top',
    });
    if (input.message)''', '''    const constraints = antigravityStartConstraints(input);
    const started = await startSession(hub, current, {
      role: 'lead',
      cli: current.cli,
      ...constraints,
      brief: '',
      tier: 'top',
    }).catch(error => holdFailedStart(hub, current, error, input.message ? { text: input.message, source: 'user' } : null, constraints));
    if (input.message)''')
rep(THREADS, '''  } catch (error) { if (input._assistant_title !== undefined) error.savedThread = thread.id; throw error; }
''', '''  } catch (error) {
    if (input._assistant_title !== undefined) { error.savedThread = thread.id; throw error; }
    // The thread and its message are saved; its page offers another branch.
    if (!error.baseProblem) throw error;
  }
''')

# openStub
rep(THREADS, '''  await resolveThreadBases(hub, thread);
  const lead = await startSession(hub, thread, {
    role: 'lead',
    cli: thread.cli,
    ...antigravityStartConstraints(input),
    brief: '',
    tier: 'top',
  });
  const commits = stubCommits(thread);
  const context = `[wc:context stub] ${thread.parent ? '' : SAVED_IDEA + '\\n'}${thread.context}${commits}`;
''', '''  await resolveThreadBases(hub, thread);
  const commits = stubCommits(thread);
  const context = `[wc:context stub] ${thread.parent ? '' : SAVED_IDEA + '\\n'}${thread.context}${commits}`;
  const constraints = antigravityStartConstraints(input);
  const lead = await startSession(hub, thread, {
    role: 'lead',
    cli: thread.cli,
    ...constraints,
    brief: '',
    tier: 'top',
  }).catch(error => holdFailedStart(hub, thread, error, { text: context, source: 'context', follow: { kind: 'first', text: thread.context } }, constraints));
''')

# A restart would start without the held messages.
after(THREADS, '''async function restartLead(hub, id, by, options = {}) {
  const thread = await hub.thread(id);
''', '''  if (thread.base_problem) throw appError(409, thread.base_problem.message);
''')
before(THREADS, '  parseBases,\n', '  holdForBase,\n  publicBases,\n  publishBases,\n  retryBase,\n')

# ---- sessions.js ----
before(SESSIONS, '''    if (split && (!error.status || error.status >= 500 || error.status === 409)) {
      // Still open''', '''    // Spec S5: a first start that cannot get its branch is a definite refusal the user can answer.
    const baseProblem = role === 'lead' && !thread.worktree && !special(thread) && Boolean(error.status)
      && ['base_missing', 'unreachable'].includes(error.code);
    if (baseProblem) {
      Object.assign(session, { status: 'failed', live: false, ended_at: new Date().toISOString(), error: error.message });
      if (session._launch_binding) session._launch_failure = { status: error.status, message: error.message };
      delete session.unanswered_start;
      thread.base_problem = { code: error.code, message: error.message, branch: error.branch, ...(error.alias ? { alias: error.alias } : {}) };
      // A start that waited for an account already had messages queued on it.
      const queued = (session.queue || []).filter(message => message.source === 'user' || message.source === 'context');
      if (queued.length) (thread._base_held ||= []).push(...queued);
      session.queue = [];
      if (thread.queues?.[session.name]) thread.queues[session.name] = session.queue;
      await hub.save(thread);
      error.baseProblem = true;
      throw error;
    }
''')
after(SESSIONS, '''  adoptLeadReceipt(thread, role, started, input);
''', '''  if (role === 'lead') delete thread.base_problem;
''')

# ---- routes.js ----
rep(ROUTES, '''    return send(response, 201, { ...thread, queues: publicQueues(thread.queues || {}), sessions: thread.sessions.map(publicSession) });
  }
  if (!bits[1])''', '''    return send(response, 201, await threadsModule.publishBases(hub, { ...thread, queues: publicQueues(thread.queues || {}), sessions: thread.sessions.map(publicSession) }));
  }
  if (!bits[1])''')
before(ROUTES, '''      let lead = require('./lead-recipient.js').currentLiveLead(thread);
      const followRecovery''', '''      if (thread.base_problem) return threadsModule.holdForBase(hub, thread, messageText, remember);
''')
text = read(ROUTES)
start = text.index('''    const result = await hub.openStub(id, { start_now: body?.start_now });
    const clean = (thread) => {''')
end = text.index('''  if (request.method === 'POST' && bits.length === 3 && bits[2] === 'undo-handoff')''', start)
old = text[start:end]
clean_start = old.index('    const clean = (thread) => {')
clean_end = old.index("      return require('./chat-comparisons.js').publicSnapshot(copy);\n    };\n")
body = old[clean_start:clean_end].replace('const clean = (thread) => {', 'const clean = async (thread) => {')
body = body + "      return threadsModule.publishBases(hub, require('./chat-comparisons.js').publicSnapshot(copy));\n    };\n"
# `clean` is declared before both routes that answer with a whole thread.
head = text[:start]
open_line = "  if (request.method === 'POST' && bits[2] === 'open') {\n    if ((await hub.thread(id)).package_of) throw appError(409, 'the coordinator opens this part');\n"
assert head.endswith(open_line)
outer = '\n'.join(line[2:] for line in body.split('\n'))
rep(ROUTES, open_line + old, outer + '''  if (request.method === 'POST' && bits.length === 3 && bits[2] === 'base') {
    return send(response, 200, await clean(await hub.withThread(id, async () => threadsModule.retryBase(hub, id, body))));
  }
''' + open_line + '''    const result = await hub.openStub(id, { start_now: body?.start_now });
    return send(response, 200, result.waiting ? { ...result, thread: await clean(result.thread) } : await clean(result));
  }
''')
after(ROUTES, '''      delete thread._proposal;
      delete thread.local_run_id;
''', '''      await threadsModule.publishBases(hub, thread);
''')

# ---- chat.js: the thread page reads its thread here (outside the brief's files) ----
after('viewer/app/chat.js', '''  delete publicThread.plan_discovery_pending;
''', '''  require('./threads.js').publicBases(publicThread, settings, parent);
''')

# ---- API.md ----
API = 'viewer/app/API.md'
line = next(l for l in read(API).split('\n') if l.startswith('| `POST /branches` |'))
after(API, line + '\n', '''| `POST /threads/:id/base` | `{base_choice}` | Retries a first start that failed on its branch: saves the pick (`{[alias or "primary"]: branch}`, merged over the saved one; `null` clears it), starts the same thread and delivers the held messages once. Returns the thread. 409 when there is no failed start or the thread is archived, 400 without `base_choice` or for a bad one. A start that fails again returns the machine's error and leaves `base_problem` set. |
''')
append(API, '''
## Starting branch in thread responses

A first start that cannot use its branch keeps the thread and saves `base_problem`: `{code, message, branch, alias?}`, `code` being `base_missing` (GitHub no longer has `branch`) or `unreachable` (GitHub could not be reached); `message` is the machine's. `POST /threads` then answers `201` with the thread and `base_problem`; `POST /threads/:id/open` answers the machine's error and the thread carries the fact. While it is set, `POST /threads/:id/messages` holds the text for the retry, lead restart is refused with 409, and `POST /threads/:id/base` retries.

The thread list, chat and whole-thread responses carry, per repository (`thread` itself, or each `multi_repo.repos[]`), the effective base `default_branch` and `repository_default`. An unopened saved idea has no effective base yet: it carries `base_choice` (only when picked) and `base_fallback`, `{[alias or "primary"]: branch or null}`, what it starts from without a pick; `null` is the repository default.
''')

# ---- tests ----
HELPER = 'viewer/test/helpers/app-machine.js'
after(HELPER, '''  let repositoryDefault = null;
''', '''  let startFailure = null;
''')
before(HELPER, '''      if (!startOk) return send(response, 503, { error: 'start refused' });
''', '''      const failure = startFailure?.(input);
      if (failure) return send(response, failure.status, failure.body);
''')
after(HELPER, '''    set repositoryDefault(value) { repositoryDefault = value; },
''', '''    set startFailure(value) { startFailure = value; },
''')
rep(HELPER, 'branchAnswer = null; repositoryDefault = null;\n',
    'branchAnswer = null; repositoryDefault = null; startFailure = null;\n')

append('viewer/test/app-new-thread.test.js', r'''
const missing = (branch, code = 'base_missing', message = `${branch} no longer exists on GitHub. Pick another branch or create it again.`) =>
  input => input.base_branch === branch && { status: 422, body: { error: message, code, branch } };
const listed = async (context, id) => (await api(context, '/threads?view=list')).body.threads.find(item => item.id === id);
// Delivery runs behind the request: end turns until nothing is left queued, up to a deadline.
async function delivered(context, id, name) {
  for (const deadline = Date.now() + 5000; Date.now() < deadline;) {
    await event(context, id, name, 'turn-ended');
    const row = (await api(context, '/threads')).body.threads.find(item => item.id === id);
    if (!row.sessions.find(session => session.name === name).queue?.length) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return context.machine.sessions.get(name).submits;
}

test('a browser start on a missing branch keeps the thread and message, and another pick delivers it once', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    context.machine.startFailure = missing('gone');
    const made = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'first words', base_choice: { primary: 'gone' } } });
    assert.equal(made.status, 201);
    const problem = { code: 'base_missing', message: 'gone no longer exists on GitHub. Pick another branch or create it again.', branch: 'gone' };
    assert.deepEqual(made.body.base_problem, problem);
    assert.equal(Object.hasOwn(made.body, '_base_held'), false);
    const row = await listed(context, made.body.id);
    assert.deepEqual(row.base_problem, problem);
    assert.equal(Object.hasOwn(row, '_base_held'), false);
    const route = `/threads/${made.body.id}`;
    const post = (suffix, body) => api(context, route + suffix, { method: 'POST', body });
    assert.equal((await post('/messages', { text: 'second words' })).status, 202);
    assert.equal((await post('/restart', {})).status, 409);
    const again = await post('/base', { base_choice: { primary: 'gone' } });
    assert.equal(again.status, 422);
    assert.deepEqual((await listed(context, made.body.id)).base_problem, problem);
    const retried = await post('/base', { base_choice: { primary: 'dev' } });
    assert.equal(retried.status, 200);
    assert.equal(retried.body.id, made.body.id);
    assert.equal(retried.body.base_problem, undefined);
    assert.equal(retried.body.base_branch, 'dev');
    assert.equal(Object.hasOwn(retried.body, '_base_held'), false);
    assert.equal(startBodies(context).at(-1).base_branch, 'dev');
    const lead = retried.body.sessions.at(-1).name;
    assert.deepEqual(await delivered(context, made.body.id, lead), ['first words', 'second words']);
    assert.equal((await post('/base', { base_choice: { primary: 'dev' } })).status, 409);
  });
});

test('an unreachable GitHub is kept as its own message, and a retry that fails otherwise stays retryable', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    context.machine.startFailure = missing('dev', 'unreachable', "Couldn't reach GitHub.");
    const made = await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'hello', base_choice: { primary: 'dev' } } });
    assert.deepEqual(made.body.base_problem, { code: 'unreachable', message: "Couldn't reach GitHub.", branch: 'dev' });
    context.machine.startFailure = () => ({ status: 409, body: { error: 'something else' } });
    const retry = () => api(context, `/threads/${made.body.id}/base`, { method: 'POST', body: { base_choice: { primary: 'dev' } } });
    assert.equal((await retry()).status, 409);
    assert.equal((await listed(context, made.body.id)).base_problem.code, 'unreachable');
    context.machine.startFailure = null;
    const retried = await retry();
    assert.equal(retried.status, 200);
    const lead = retried.body.sessions.at(-1).name;
    assert.deepEqual(await delivered(context, made.body.id, lead), ['hello']);
  });
});

test('the public thread carries the base, the pick and the fallback so pages never work it out', async () => {
  await withContext(async (context) => {
    context.machine.repositoryDefault = 'main';
    const started = await thread(context, { base_choice: { primary: 'dev' } });
    const row = await listed(context, started.id);
    assert.equal(row.default_branch, 'dev');
    assert.equal(row.repository_default, 'main');
    assert.equal(Object.hasOwn(row, 'base_fallback'), false);
    const idea = async body => (await api(context, '/threads', { method: 'POST', body: { project: '/tmp/project', stub: true, message: 'idea', ...body } })).body;
    const plain = await idea({});
    assert.deepEqual(plain.base_fallback, { primary: null });
    await setBase(context, 'develop');
    const picked = await idea({ base_choice: { primary: 'release' } });
    for (const [saved, choice] of [[plain, undefined], [picked, { primary: 'release' }]]) {
      const view = await listed(context, saved.id);
      assert.deepEqual(view.base_fallback, { primary: 'develop' });
      assert.deepEqual(view.base_choice, choice);
      assert.equal(view.default_branch, undefined);
      const chat = (await api(context, `/threads/${saved.id}/chat`)).body.thread;
      assert.deepEqual(chat.base_fallback, { primary: 'develop' });
      assert.deepEqual(chat.base_choice, choice);
    }
  });
});

test('a multi-repository saved follow-up shows each fallback and none of the copied bases', async () => {
  const { publishBases } = require('../app/threads.js');
  const copied = { alias: 'one', path: '/srv/proj', default_branch: 'stale', base_branch: 'stale', repository_default: 'main' };
  const parent = { multi_repo: { primary: 'one', repos: [{ ...copied, default_branch: 'dev', base_branch: 'dev' }] } };
  const hub = { state: { settings: async () => ({ project_base_branch: { '/srv/new': 'other' } }) }, thread: async () => parent };
  const child = { stub: true, sessions: [], parent: 'p', parent_round: 1, depends_on_parent: true, default_branch: 'stale',
    multi_repo: { primary: 'one', repos: [copied, { alias: 'two', path: '/srv/new', base_branch: 'stale' }] } };
  const view = await publishBases(hub, { ...child });
  assert.deepEqual(view.base_fallback, { one: 'dev', two: 'other' });
  assert.equal(view.default_branch, undefined);
  assert.deepEqual(view.multi_repo.repos, [{ alias: 'one', path: '/srv/proj', repository_default: 'main' }, { alias: 'two', path: '/srv/new' }]);
  assert.equal(child.multi_repo.repos[0].default_branch, 'stale', 'the saved record is not changed');
});

test('a follow-up of a finished round uses the bases saved with that round', async () => {
  const { resolveThreadBases } = require('../app/threads.js');
  const parent = { project: '/srv/proj', base_branch: 'new', default_branch: 'new', repository_default: 'main', round: { n: 2 }, rounds: [{ n: 1, bases: { primary: 'old-dev' } }] };
  const hub = { state: { settings: async () => ({}) }, save: async () => {}, thread: async () => parent };
  const child = { project: '/srv/proj', parent: 'p', parent_round: 1, depends_on_parent: true };
  await resolveThreadBases(hub, child);
  assert.equal(child.base_branch, 'old-dev');
});
''')
rep('viewer/test/app-new-thread.test.js', "const { api, close, setup, thread } = require('./helpers/app.js');",
    "const { api, close, event, setup, thread } = require('./helpers/app.js');")

append('viewer/test/app-new-stub.test.js', r'''
test('an opened saved idea whose branch is gone keeps its context, and another pick starts it once', async () => {
  await withContext(async (context) => {
    await api(context, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    context.machine.startFailure = input => input.base_branch === 'gone'
      && { status: 422, body: { error: 'gone no longer exists on GitHub. Pick another branch or create it again.', code: 'base_missing', branch: 'gone' } };
    const saved = (await save(context, { message: 'the idea', base_choice: { primary: 'gone' } })).body;
    const failed = await post(context, `/threads/${saved.id}/open`, {});
    assert.equal(failed.status, 422);
    const chat = async () => (await api(context, `/threads/${saved.id}/chat`)).body.thread;
    const waiting = await chat();
    assert.deepEqual(waiting.base_problem, { code: 'base_missing', message: failed.body.detail, branch: 'gone' });
    assert.equal(Object.hasOwn(waiting, '_base_held'), false);
    const retried = await post(context, `/threads/${saved.id}/base`, { base_choice: { primary: 'dev' } });
    assert.equal(retried.status, 200);
    assert.equal(retried.body.id, saved.id);
    assert.equal(retried.body.base_branch, 'dev');
    assert.equal((await chat()).base_problem, undefined);
    const lead = retried.body.sessions.at(-1).name;
    for (const deadline = Date.now() + 5000; Date.now() < deadline;) {
      await event(context, saved.id, lead, 'turn-ended');
      const row = (await api(context, '/threads')).body.threads.find(item => item.id === saved.id);
      if (!row.sessions.find(session => session.name === lead).queue?.length) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.deepEqual(context.machine.sessions.get(lead).submits, ['[wc:context stub] (saved from the New thread screen)\nthe idea']);
  });
});
''')

append('viewer/test/app-live-restart.test.js', r'''
test('a live restart sends the recorded base, single and multi-repository', async () => {
  const { hub, machine } = await makeFixture();
  const members = [{ alias: 'one', path: '/tmp/proj', default_branch: 'dev', base_branch: 'dev' }, { alias: 'two', path: '/tmp/two', default_branch: 'trunk' }];
  const cases = [{ id: 't-single', default_branch: 'dev', base_branch: 'dev' }, { id: 't-multi', default_branch: 'dev', multi_repo: { id: 'g', primary: 'one', repos: members } }];
  for (const [index, overrides] of cases.entries()) {
    const name = `wc-${overrides.id}-lead-old`;
    const seeded = await seedLiveThread(hub, overrides);
    seeded.sessions[0].name = name;
    await hub.save(seeded);
    const response = await api(hub, 'POST', `/threads/${overrides.id}/restart`, { expected_lead: name, attempt_id: `base-${index}` });
    assert.equal(response.body.state, 'succeeded');
  }
  const [single, multi] = machine.calls.filter(call => call.route === '/v1/sessions' && call.method === 'POST').map(call => call.body);
  assert.equal(single.base_branch, 'dev');
  assert.deepEqual(multi.multi_repo.repos.map(repo => repo.base_branch), ['dev', 'trunk']);
});

test('a live restart accepts a source whose member bases were recorded later, and no other repository', () => {
  const repos = [{ alias: 'one', path: '/tmp/proj', default_branch: 'dev' }, { alias: 'two', path: '/tmp/two', default_branch: 'main' }];
  const thread = { id: 't-native', project: '/tmp/proj', worktree: '/w', branch: 'wc/x', multi_repo: { id: 'g', primary: 'one', repos } };
  const lead = { name: 'l', session_instance: 'i' };
  const status = paths => ({ native_restart_sessions: [{ name: 'l', instance: 'i' }], sessions: [{ name: 'l', session_instance: 'i', worktree: '/w', branch: 'wc/x',
    multi_repo: { id: 'g', primary: 'one', repos: paths.map((path, i) => ({ alias: repos[i].alias, path })) } }] });
  liveRestart.checkNativeSource(status(['/tmp/proj', '/tmp/two']), thread, lead);
  assert.throws(() => liveRestart.checkNativeSource(status(['/tmp/proj', '/tmp/other']), thread, lead), /workspace changed/);
});

test('a start that waited for an account and then finds its branch gone keeps the queued message', async () => {
  const { hub, machine } = await makeFixture();
  const at = new Date(Date.now() - 1000).toISOString();
  const queued = { id: 'held-1', text: 'queued words', source: 'user', at };
  const lead = { name: 'wc-aaaaaaaaaaaa-lead', role: 'lead', token: 't', live: true, ready: false, status: 'waiting', waiting_until: at, created_at: at, queue: [queued], pending_start: { role: 'lead', brief: '', tier: 'top' } };
  await hub.save({ id: 'aaaaaaaaaaaa', project: '/tmp/proj', machine: 'hub', base_branch: 'gone', default_branch: 'gone', sessions: [lead], cards: [], queues: { [lead.name]: [queued] }, sent: [], pinned: {} });
  machine.startHandler = () => { throw Object.assign(new Error('gone is gone'), { status: 422, code: 'base_missing', branch: 'gone' }); };
  await require('../app/sessions.js').retryWaiting(hub);
  const failed = await hub.thread('aaaaaaaaaaaa');
  assert.deepEqual(failed.base_problem, { code: 'base_missing', message: 'gone is gone', branch: 'gone' });
  assert.deepEqual(failed._base_held, [queued]);
  assert.deepEqual(failed.sessions[0].queue, []);
});
''')

append('viewer/test/app-switch.test.js', r'''
test('an account switch sends the recorded base, single and multi-repository', async () => {
  const members = [{ alias: 'one', path: '/tmp/project', default_branch: 'dev', base_branch: 'dev' }, { alias: 'two', path: '/tmp/two', default_branch: 'trunk' }];
  for (const [record, sent] of [
    [{ default_branch: 'dev', base_branch: 'dev' }, body => assert.equal(body.base_branch, 'dev')],
    [{ default_branch: 'dev', multi_repo: { id: 'g', primary: 'one', repos: members } }, body => assert.deepEqual(body.multi_repo.repos.map(repo => repo.base_branch), ['dev', 'trunk'])],
  ]) {
    const c = await fixture('claude');
    await c.hub.save(Object.assign(await c.hub.thread(c.thread.id), record));
    await sessions.event(c.hub, { thread_id: c.thread.id, session: 'agent', type: 'limit-hit', limited_until: new Date(Date.now() + 60_000).toISOString() });
    await waitFor(() => c.calls.some(call => call.path.endsWith('/switch')));
    sent(c.calls.find(call => call.path.endsWith('/switch')).body);
  }
});
''')

for path, content in files.items():
    pathlib.Path(path).write_text(content)
print('patched', len(files), 'files')
