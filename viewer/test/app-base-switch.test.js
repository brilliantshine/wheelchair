'use strict';
// The hub half of switching a running thread to another base (starting-branch S7): a real hub, a
// real machine service and real repositories. `gh` is a stub that answers as GitHub's CLI does.
require('./helpers/isolate-models.js');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFile, execFileSync } = require('node:child_process');
const { setupRealMachine } = require('./helpers/real-machine');
const { api, thread: makeThread } = require('./helpers/app');
const settings = require('../app/settings.js');
const autoMerge = require('../app/auto-merge.js');

const gitIn = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
autoMerge.timing.retryMs = 20; autoMerge.timing.waitMs = 20;
const PR = { main: 'https://github.com/example/main/pull/1', other: 'https://github.com/example/other/pull/2' };

async function eventually(read, what, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const value = await read(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 30)); }
  assert.fail(what);
}

// A branch beside main with a commit of its own; `readme` also changes the file the thread may change.
function pushBranch(repo, name, readme, ignore) {
  gitIn(repo, 'checkout', '-qb', name);
  if (ignore) fs.writeFileSync(path.join(repo, '.gitignore'), ignore);
  fs.writeFileSync(path.join(repo, `${name}-only`), `${name}\n`);
  if (readme) fs.writeFileSync(path.join(repo, 'README'), readme);
  gitIn(repo, 'add', '.'); gitIn(repo, 'commit', '-qm', name); gitIn(repo, 'push', '-q', 'origin', name);
  gitIn(repo, 'checkout', '-q', 'main');
}

const ghScript = root => `#!/bin/sh
echo "$*" >> '${root}/gh.log'
case "$*" in *example/other/*) f='${root}/other.json' ;; *) f='${root}/pr.json' ;; esac
case "$*" in *mergeStateStatus*) i=0; while [ -f '${root}/hold' ] && [ $i -lt 1000 ]; do sleep 0.01; i=$((i+1)); done ;; esac
if [ "$2" = edit ]; then sed -i "s#\\"baseRefName\\":\\"[^\\"]*\\"#\\"baseRefName\\":\\"$5\\"#" "$f"; exit 0; fi
cat "$f"
`;

// A thread with a live lead on `on`, one commit of its own (pushed unless told not to) in each
// repository, and the Done that recorded its pull request. `live` keeps the server as the hub.
async function world(t, { on = 'dev', multi = false, live = false, native = false, push = true, conflict = false, ignore } = {}) {
  const context = await setupRealMachine({ machineOptions: native ? ({ project }) => ({ nativePilotProject: project, nativeRequired: true, nativePilotDocuments: 'no-origin', nativePilotChildren: true, nativePilotPlanning: true }) : undefined, async beforeViewerStart({ project, root }) {
    fs.writeFileSync(path.join(root, 'bin', 'gh'), ghScript(root), { mode: 0o755 });
    pushBranch(project, 'dev', conflict ? 'dev\n' : undefined, ignore);
    if (!native) return;
    require('../../test-support/native-planning')(t, path.join(root, 'bin'));
  } });
  t.after(async () => {
    try { for (const { launch } of context.instance.nativeOwners.owners.values()) await eventually(() => context.instance.nativeOwners.stop(launch), 'the native lead never stopped'); }
    finally { await context.close(); }
  });
  context.instance.config.hub_url = context.server.url;
  let project = context.project;
  const repos = { main: context.project };
  if (multi) {
    project = await require('../../test-support/native-planning').group(context, 'hub');
    repos.other = path.join(context.root, 'other');
    gitIn(repos.other, 'config', 'user.name', 'Test'); gitIn(repos.other, 'config', 'user.email', 'test@example.test');
  }
  const choice = multi ? { main: on, other: on } : { primary: on };
  const made = await makeThread(context, { project, cli: native ? 'codex' : 'claude', ...(on === 'main' ? {} : { base_choice: choice }) });
  assert.ok(made.id, JSON.stringify(made));
  const f = { context, id: made.id, lead: made.sessions[0].name, repos, root: context.root, members: {}, branch: made.sessions[0].branch };
  await eventually(() => context.instance.sessions[f.lead]?.status === 'ready', 'the lead never became ready');
  f.session = () => context.instance.sessions[f.lead];
  const { Hub } = require('../app/hub.js');
  f.reopen = async () => {
    f.hub = new Hub({ stateDir: context.state, codeVersion: context.instance.version });
    await f.hub.state.init();
    return f.hub;
  };
  if (!live) await context.server.stop();
  await f.reopen();
  t.after(() => f.hub.close());
  f.read = () => f.hub.thread(f.id);
  f.edit = fn => f.hub.withThread(f.id, async () => { const saved = await f.read(); fn(saved); await f.hub.save(saved); });
  const saved = await f.read();
  for (const alias of Object.keys(repos)) f.members[alias] = multi ? saved.multi_repo.repos.find(r => r.alias === alias).worktree : saved.worktree;
  f.git = (...args) => gitIn(f.members.main, ...args);
  f.work = (alias = 'main', file = 'mine', content = 'mine\n') => {
    fs.writeFileSync(path.join(f.members[alias], file), content);
    gitIn(f.members[alias], 'add', '.'); gitIn(f.members[alias], 'commit', '-qm', `add ${file}`);
    return gitIn(f.members[alias], 'rev-parse', 'HEAD');
  };
  f.heads = {};
  for (const alias of Object.keys(repos)) {
    f.heads[alias] = conflict ? f.work(alias, 'README', 'mine\n') : f.work(alias);
    if (push) gitIn(f.members[alias], 'push', '-q', 'origin', f.branch);
  }
  f.remote = (branch = f.branch, alias = 'main') => gitIn(repos[alias], 'ls-remote', 'origin', `refs/heads/${branch}`).split('\t')[0];
  f.pr = (value = {}, alias = 'main') => fs.writeFileSync(path.join(f.root, alias === 'other' ? 'other.json' : 'pr.json'),
    JSON.stringify({ state: 'OPEN', baseRefName: on, headRefOid: f.heads[alias], headRefName: f.branch, ...value }));
  f.prBase = (alias = 'main') => JSON.parse(fs.readFileSync(path.join(f.root, alias === 'other' ? 'other.json' : 'pr.json'), 'utf8')).baseRefName;
  f.gh = () => { try { return fs.readFileSync(path.join(f.root, 'gh.log'), 'utf8'); } catch { return ''; } };
  for (const alias of Object.keys(repos)) f.pr({}, alias);
  await f.edit(thread => {
    for (const key of ['branch_unnamed', 'branch_wanted', 'branch_unsure']) delete thread[key];
    const at = new Date().toISOString();
    thread.cards.push({ id: 'done', kind: 'done', title: 'Done', can_do: [], left_as_is: [], verified: true, at, created_at: at, head: f.heads.main,
      ...(multi ? { prs: Object.keys(repos).map(repo => ({ repo, pr_url: PR[repo], head: f.heads[repo] })) } : { pr_url: PR.main }) });
  });
  f.request = body => f.hub.sessionRequest({ calling_session: f.lead, action: 'switch-base', ...body });
  f.to = (branch, repo) => f.request({ branch, ...(repo ? { repo } : {}) });
  f.finish = (commit = f.git('rev-parse', 'HEAD'), repo) => f.request({ step: 'finish', commit, ...(repo ? { repo } : {}) });
  f.abort = repo => f.request({ step: 'abort', ...(repo ? { repo } : {}) });
  f.moveOrigin = () => fs.renameSync(path.join(f.root, 'origin.git'), path.join(f.root, 'origin.away'));
  f.restoreOrigin = () => fs.renameSync(path.join(f.root, 'origin.away'), path.join(f.root, 'origin.git'));
  f.rejectPushes = () => fs.writeFileSync(path.join(f.root, 'origin.git', 'hooks', 'pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  f.acceptPushes = () => fs.renameSync(path.join(f.root, 'origin.git', 'hooks', 'pre-receive'), path.join(f.root, 'origin.git', 'hooks', 'pre-receive.off'));
  return f;
}

// The machine answers, but the hub never hears it and saves nothing more.
function loseReply(f, action) {
  const real = f.hub.call.bind(f.hub);
  f.hub.call = async (...args) => {
    const reply = await real(...args);
    if (args[3]?.action === action) throw new Error('the app stopped');
    return reply;
  };
  return () => { f.hub.call = real; };
}

const basesAre = async (f, base, chosen = base) => {
  const thread = await f.read();
  assert.deepEqual([thread.default_branch, thread.base_branch, f.session().default_branch], [base, chosen ?? undefined, base]);
};
const startMapper = (f, attempt) => f.hub.sessionRequest({ calling_session: f.lead, action: 'start', role: 'mapper', brief: 'Map it.', title: 'Map', tier: 'top', attempt_id: attempt });

test('1: dev to main moves the branch and every saved base, and a new helper is cut with main', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.edit(thread => { thread.rounds = [{ n: 1, title: 'Earlier' }]; });
  const result = await f.to('main');
  assert.deepEqual([result.ok, result.outcome], [true, 'moved'], result.message);
  assert.match(result.message, /switch-base --finish <commit>/);
  assert.equal(f.git('rev-parse', 'HEAD~1'), gitIn(f.repos.main, 'rev-parse', 'main'));
  assert.equal(f.git('show', 'HEAD:mine'), 'mine');
  assert.equal(fs.existsSync(path.join(f.members.main, 'dev-only')), false);
  assert.equal(f.remote(), f.heads.main, 'nothing is pushed before --finish');
  await basesAre(f, 'main');
  assert.deepEqual((await f.read()).rounds[0].bases, { primary: 'dev' });
  const started = await startMapper(f, 'map-1');
  assert.equal(f.context.instance.sessions[started.session.name].default_branch, 'main');
});

test('2: a branch that was never pushed is finished after phase 1', { timeout: 90000 }, async t => {
  const f = await world(t, { push: false });
  const result = await f.to('main');
  assert.equal(result.ok, true, result.message);
  assert.match(result.message, /never pushed, so the switch is finished/);
  assert.equal((await f.read())._base_switch, undefined);
  await basesAre(f, 'main');
  assert.deepEqual(await f.to('main'), result, 'a repeated command answers the same');
});

test('3: a conflict is continued, or aborted back to the old base and branch', { timeout: 90000 }, async t => {
  const f = await world(t, { conflict: true });
  let result = await f.to('main');
  assert.deepEqual([result.outcome, result.files], ['conflicts', ['README']], result.message);
  await basesAre(f, 'dev');
  await assert.rejects(startMapper(f, 'early'), /a switch to `main` is pending/);
  result = await f.request({ step: 'continue' });
  assert.equal(result.ok, false); assert.match(result.message, /conflict markers/);
  result = await f.abort();
  assert.equal(result.outcome, 'aborted', result.message);
  assert.equal(f.git('rev-parse', 'HEAD'), f.heads.main);
  assert.equal(f.git('symbolic-ref', '--short', 'HEAD'), f.branch);
  assert.equal(f.git('status', '--porcelain'), '');
  assert.equal((await f.read())._base_switch, undefined);
  await basesAre(f, 'dev');

  assert.equal((await f.to('main')).outcome, 'conflicts');
  fs.writeFileSync(path.join(f.members.main, 'README'), 'resolved\n');
  result = await f.request({ step: 'continue' });
  assert.equal(result.outcome, 'moved', result.message);
  assert.equal(f.git('show', 'HEAD:README'), 'resolved');
  await basesAre(f, 'main');
});

test('3: an abort after the move also restores a base nobody had chosen', { timeout: 90000 }, async t => {
  const f = await world(t, { on: 'main' });
  assert.equal((await f.read()).base_branch, undefined);
  assert.equal((await f.to('dev')).outcome, 'moved');
  await basesAre(f, 'dev');
  const result = await f.abort();
  assert.equal(result.outcome, 'aborted', result.message);
  assert.equal(f.git('rev-parse', 'HEAD'), f.heads.main);
  await basesAre(f, 'main', null);
  assert.equal(Object.hasOwn(await f.read(), 'base_branch'), false);
});

test('4: each refusal changes nothing', { timeout: 90000 }, async t => {
  const f = await world(t);
  const cases = [
    ['an unsettled helper', 'main', thread => thread.sessions.push({ name: `wc-${f.id}-worker`, role: 'worker', live: true, status: 'ready' }), /an agent is still working/],
    ['a merged pull request', 'main', () => f.pr({ state: 'MERGED' }), /pull request is merged/],
    ["someone else's pull request", 'main', thread => { thread.target_pr = { url: 'https://github.com/a/b/pull/9', head_branch: 'x' }; }, /someone else's pull request/],
    ['a coordinator with an opened part', 'main', thread => { thread.package = { items: [{ id: 'one', thread: 'abcabcabcabc' }] }; }, /part of this package is already open/],
    ['a missing branch', 'nope', () => {}, /nope no longer exists on GitHub.*wc\.js session create-branch nope/],
    ['a hidden branch', 'wc/other', () => {}, /used by threads/],
    ['the same base', 'dev', () => {}, /already dev/],
  ];
  for (const [name, branch, change, message] of cases) {
    await f.edit(change);
    const result = await f.to(branch);
    assert.equal(result.ok, false, name);
    assert.match(result.message, message, name);
    const thread = await f.read();
    assert.equal(thread._base_switch, undefined, name);
    assert.equal(thread.default_branch, 'dev', name);
    assert.equal(f.git('rev-parse', 'HEAD'), f.heads.main, name);
    f.pr();
    await f.edit(saved => {
      saved.sessions = saved.sessions.filter(s => s.role === 'lead');
      delete saved.target_pr; delete saved.package;
    });
  }
  assert.equal((await f.to('main')).outcome, 'moved', 'the same thread switches once nothing holds it');
});

test('5: only the live lead, only one form, and create-branch then switch-base through wc.js', { timeout: 90000 }, async t => {
  const f = await world(t, { live: true });
  const wc = (...args) => new Promise(resolve => execFile(process.execPath, [require.resolve('../app/wc.js'), ...args], { cwd: f.members.main, encoding: 'utf8',
    env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: f.session().token, WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${f.context.machine.port}`, WHEELCHAIR_MACHINE_URL: '', WHEELCHAIR_REPOS: '' } },
  (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })));
  await f.edit(thread => thread.sessions.push({ name: `wc-${f.id}-worker`, role: 'worker', live: true, status: 'ready' }));
  await assert.rejects(f.hub.sessionRequest({ calling_session: `wc-${f.id}-worker`, action: 'switch-base', branch: 'main' }), error => error.status === 403);
  await f.edit(thread => { thread.sessions = thread.sessions.filter(s => s.role === 'lead'); });
  for (const args of [['switch-base'], ['switch-base', 'main', '--abort'], ['switch-base', '--finish'], ['switch-base', '--other'], ['create-branch'], ['create-branch', 'x', '--from']]) {
    const bad = await wc('session', ...args);
    assert.notEqual(bad.code, 0, args.join(' '));
    assert.match(bad.stderr, /usage: wc\.js session (switch-base|create-branch)/, args.join(' '));
  }
  for (const body of [{}, { branch: 'main', step: 'abort' }, { step: 'finish' }, { step: 'finish', commit: 'HEAD' }, { branch: 'main', repo: 'main' }]) {
    await assert.rejects(f.request(body), error => error.status === 400, JSON.stringify(body));
  }
  const created = await wc('session', 'create-branch', 'release', '--from', 'main');
  assert.equal(created.code, 0, created.stderr);
  assert.equal(JSON.parse(created.stdout).outcome, 'created', created.stdout);
  assert.equal(f.remote('release'), f.remote('main'));
  const switched = await wc('session', 'switch-base', 'release');
  assert.equal(JSON.parse(switched.stdout).outcome, 'moved', switched.stdout + switched.stderr);
  const listed = await wc('session', 'list');
  assert.equal(JSON.parse(listed.stdout).base_switch[0].to, 'release');
  const undone = await wc('session', 'switch-base', '--abort');
  assert.equal(JSON.parse(undone.stdout).outcome, 'aborted', undone.stdout);
});

test('6: --finish changes the pull request base, pushes exactly the commit and clears the mark', { timeout: 90000 }, async t => {
  const f = await world(t);
  assert.equal((await f.to('main')).outcome, 'moved');
  const commit = f.work('main', 'fix');
  const result = await f.finish(commit);
  assert.deepEqual([result.ok, result.outcome], [true, 'finished'], result.message);
  assert.equal(f.remote(), commit);
  assert.equal(f.prBase(), 'main');
  assert.match(f.gh(), new RegExp(`pr edit ${PR.main} --base main`));
  assert.equal((await f.read())._base_switch, undefined);
  assert.deepEqual(await f.finish(commit), result, 'a repeated finish answers the same');
});

test('7: a push that fails with the old tip puts the pull request back, and a second --finish works', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  f.rejectPushes();
  let result = await f.finish();
  assert.equal(result.ok, false);
  assert.match(result.message, /push did not happen.*pull request is back on `dev`.*still pending/s);
  assert.equal(f.prBase(), 'dev');
  assert.equal(f.remote(), f.heads.main);
  assert.equal((await f.read())._base_switch.primary.step, 'finishing');
  f.acceptPushes();
  result = await f.finish();
  assert.equal(result.outcome, 'finished', result.message);
  assert.equal(f.prBase(), 'main');
  assert.equal(f.remote(), f.git('rev-parse', 'HEAD'));
});

test('8: a branch moved by someone else, or unreadable, changes nothing more and says which', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  f.moveOrigin();
  let result = await f.finish();
  assert.deepEqual([result.ok, result.remote], [false, 'unreadable'], result.message);
  assert.match(result.message, /could not be read/);
  assert.equal(f.prBase(), 'dev');
  f.restoreOrigin();
  const theirs = gitIn(f.repos.main, 'commit-tree', `${f.heads.main}^{tree}`, '-p', f.heads.main, '-m', 'theirs');
  gitIn(f.repos.main, 'push', '-q', 'origin', `${theirs}:refs/heads/${f.branch}`);
  result = await f.finish();
  assert.deepEqual([result.ok, result.remote], [false, 'other'], result.message);
  assert.match(result.message, /Someone else moved.*switch-base --abort/s);
  assert.equal(f.remote(), theirs);
  assert.equal(f.prBase(), 'dev');
  assert.doesNotMatch(f.gh(), /pr edit/);
  assert.ok((await f.read())._base_switch.primary);
});

test('9: a pull request merged meanwhile stops the finish and names --abort', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  f.pr({ state: 'MERGED' });
  const result = await f.finish();
  assert.equal(result.ok, false);
  assert.match(result.message, /merged meanwhile.*switch-base --abort/s);
  assert.equal(f.remote(), f.heads.main);
  assert.equal(f.prBase(), 'dev');
  assert.doesNotMatch(f.gh(), /pr edit/);
  assert.equal((await f.abort()).outcome, 'aborted');
});

// What makes an automatic merge of this thread eligible.
async function mergeable(f) {
  await settings.update(f.hub, value => { value.auto_merge = 'on'; });
  await f.edit(thread => thread.cards.push({ id: 'check', kind: 'check', head: f.heads.main, steps: [{ where: 'app', do: 'Open', see: 'Open', agent: 'matched' }] }));
  return async () => { autoMerge.afterCheck(f.hub, f.id, 'check'); await autoMerge.settled(f.hub); return (await f.read()).auto_merge_attempts; };
}

test('10: while pending, push, handoff, done, round start and automatic merging are refused', { timeout: 90000 }, async t => {
  const f = await world(t);
  const merge = await mergeable(f);
  await f.to('main');
  const pending = /a switch to `main` is pending; continue it with `wc\.js session switch-base --finish <commit>`/;
  await assert.rejects(f.context.instance.git(f.session(), { operation: 'push', args: ['origin', f.branch] }), /base switch is pending/);
  await assert.rejects(require('../app/handoff.js').exportThread(f.hub, f.id), pending);
  await assert.rejects(f.hub.acceptCard({ thread_id: f.id, session: f.lead, kind: 'done' }), pending);
  await assert.rejects(require('../app/round-start.js').begin(f.hub, await f.read(), { id: 'd', title: 'Next', work: 'plan' }), pending);
  assert.equal(await merge(), undefined);
  await f.abort();
  assert.ok((await merge())?.[f.heads.main], 'the same check is attempted once nothing is pending');
});

test('10: of a switch and an automatic merge started together only one begins', { timeout: 90000 }, async t => {
  const f = await world(t);
  const merge = await mergeable(f);
  fs.writeFileSync(path.join(f.root, 'hold'), '');
  const merging = merge();
  const result = await f.to('main');
  fs.renameSync(path.join(f.root, 'hold'), path.join(f.root, 'released'));
  assert.ok((await merging)[f.heads.main]);
  assert.equal(result.ok, false);
  assert.match(result.message, /automatic merge is running/);
  assert.equal((await f.read())._base_switch, undefined);
  assert.equal((await f.to('main')).outcome, 'moved', 'a finished attempt no longer counts');
});

test('11: one member of two moves, and an interrupted --finish resumes at the checked commit', { timeout: 90000 }, async t => {
  const f = await world(t, { multi: true });
  f.pr({ state: 'MERGED' }, 'main');
  await assert.rejects(f.to('main'), error => error.status === 400 && /--repo/.test(error.message));
  assert.match((await f.to('main', 'main')).message, /pull request is merged/);
  const result = await f.to('main', 'other');
  assert.equal(result.outcome, 'moved', result.message);
  assert.match(result.message, /--finish <commit> --repo other/);
  assert.equal(gitIn(f.members.main, 'rev-parse', 'HEAD'), f.heads.main);
  assert.equal(gitIn(f.members.other, 'rev-parse', 'HEAD~1'), gitIn(f.repos.other, 'rev-parse', 'main'));
  const thread = await f.read();
  assert.deepEqual(thread.multi_repo.repos.map(r => [r.alias, r.default_branch, r.base_branch]), [['main', 'dev', 'dev'], ['other', 'main', 'main']]);
  assert.equal(thread.default_branch, 'dev');
  assert.deepEqual([f.session().repos.main.default_branch, f.session().repos.other.default_branch], ['dev', 'main']);
  const started = await startMapper(f, 'map-1');
  assert.equal(f.context.instance.sessions[started.session.name].repos.other.default_branch, 'main');
  await f.hub.sessionRequest({ calling_session: f.lead, action: 'stop', name: started.session.name });
  await assert.rejects(f.context.instance.git(f.session(), { operation: 'push', repo: 'other', args: ['origin', f.branch] }), /base switch is pending/);
  await assert.rejects(f.hub.acceptCard({ thread_id: f.id, session: f.lead, kind: 'done' }), /a switch to `main` is pending/);
  const commit = gitIn(f.members.other, 'rev-parse', 'HEAD');
  loseReply(f, 'push');
  const lost = await f.finish(commit, 'other');
  assert.equal(lost.outcome, 'unanswered', lost.message);
  await f.hub.close();
  await f.reopen();
  assert.equal((await f.read())._base_switch.other.commit, commit);
  const resumed = await f.finish(commit, 'other');
  assert.equal(resumed.outcome, 'finished', resumed.message);
  assert.equal(f.remote(f.branch, 'other'), commit);
  assert.equal(f.remote(f.branch, 'main'), f.heads.main);
  assert.equal(f.prBase('other'), 'main');
  assert.equal((await f.read())._base_switch, undefined);
});

test('12: Archive before --finish restores the old base with GitHub unreachable, and only then cleans up', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  f.work('main', 'later');
  fs.writeFileSync(path.join(f.members.main, 'unsaved'), 'unsaved\n');
  f.moveOrigin();
  const calls = [], real = f.hub.call.bind(f.hub), prepare = f.hub.prepareCall.bind(f.hub);
  const baseNow = async () => (await f.hub.state.thread(f.id)).default_branch;
  f.hub.call = async (...args) => { calls.push([args[1], args[3]?.action, args[3]?.offline_ok, await baseNow()]); return real(...args); };
  f.hub.prepareCall = async (...args) => {
    const send = await prepare(...args);
    return async () => { calls.push([args[1], undefined, undefined, await baseNow()]); return send(); };
  };
  await f.hub.archive(f.id);
  const abort = calls.findIndex(c => c[0] === '/v1/base-switch' && c[1] === 'abort');
  const cleanup = calls.findIndex(c => c[0] === '/v1/archive');
  assert.ok(abort >= 0 && cleanup > abort, JSON.stringify(calls));
  assert.equal(calls[abort][2], true);
  assert.equal(calls[cleanup][3], 'dev', 'the base is restored before cleanup');
  const thread = await f.read();
  assert.equal(thread._base_switch, undefined);
  assert.equal(thread.archived, true);
  const after = gitIn(f.repos.main, 'for-each-ref', '--format=%(refname)', 'refs/wheelchair/base-switch').split('\n').find(ref => ref.endsWith('/after'));
  assert.equal(gitIn(f.repos.main, 'show', `${after}:later`), 'mine');
  assert.equal(gitIn(f.repos.main, 'show', `${after}:unsaved`), 'unsaved');
  assert.equal(gitIn(f.repos.main, 'rev-parse', f.branch), f.heads.main);
});

const confirmArchive = async f => {
  const confirmed = require('../app/archive-confirmed.js');
  return confirmed.confirm(f.hub, f.id, { confirmation_id: 'confirm-0001', incarnation: confirmed.incarnationOf(await f.read()) });
};

test('13: Archive after --finish began aborts, finishes or waits by what GitHub holds', { timeout: 90000 }, async t => {
  // GitHub does not have the moved branch. Unreadable first, so nothing is cleaned up; then undone.
  const old = await world(t);
  await old.to('main');
  old.rejectPushes();
  await old.finish();
  old.moveOrigin();
  await assert.rejects(confirmArchive(old), error => error.status === 409 && /switch to `main` is still pending/.test(error.message));
  let thread = await old.read();
  assert.ok(thread._base_switch.primary); assert.ok(!thread.archived);
  old.restoreOrigin();
  await old.hub.archive(old.id);
  thread = await old.read();
  assert.deepEqual([thread.default_branch, thread._base_switch, thread.archived], ['dev', undefined, true]);
  assert.equal(old.prBase(), 'dev');

  // It has it: the bookkeeping is finished.
  const sent = await world(t);
  await sent.to('main');
  const commit = sent.git('rev-parse', 'HEAD');
  const restore = loseReply(sent, 'push');
  await sent.finish(commit);
  restore();
  await sent.hub.archive(sent.id);
  thread = await sent.read();
  assert.deepEqual([thread.default_branch, thread._base_switch, thread.archived], ['main', undefined, true]);
  assert.equal(sent.prBase(), 'main');
  assert.equal(sent.remote(), commit);
});

test('14: the restart context and session list name the pending switch and its next command; pages do not get it', { timeout: 90000 }, async t => {
  const f = await world(t, { conflict: true });
  await f.to('main');
  const expected = [{ from: 'dev', to: 'main', step: 'conflicts', next: 'wc.js session switch-base --continue', abort: 'wc.js session switch-base --abort' }];
  assert.deepEqual(require('../app/threads.js').restartContextState(await f.read(), 'user').base_switch, expected);
  assert.deepEqual((await f.hub.sessionRequest({ calling_session: f.lead, action: 'list' })).base_switch, expected);
  const page = await f.hub.chat(f.id);
  assert.equal(page.thread.id, f.id);
  assert.equal(page.thread._base_switch, undefined);
});

// The scripted native lead reads the plan and saves it again with its document tool.
for (const multi of [false, true]) {
  test(`15: after a switch a live native lead still writes its plan document (${multi ? 'multi' : 'single'}-repo)`, { timeout: 90000 }, async t => {
    const f = await world(t, { native: true, live: true, multi });
    fs.mkdirSync(path.join(f.members.main, 'docs/plans/no-origin'), { recursive: true });
    f.work('main', 'docs/plans/no-origin/PLAN.md', '---\nslug: no-origin\nstatus: planning\n---\n');
    assert.equal(f.session().transport, 'native');
    const post = body => api(f.context, '/machine/session', { method: 'POST', secret: f.context.machine.secret, body: { calling_session: f.lead, ...body } });
    const switched = await post({ action: 'switch-base', branch: 'main', ...(multi ? { repo: 'main' } : {}) });
    assert.equal(switched.body.outcome, 'moved', JSON.stringify(switched.body));
    const sent = await api(f.context, `/threads/${f.id}/messages`, { method: 'POST', body: { text: 'document-fixture' } });
    assert.ok(sent.status < 300, JSON.stringify(sent.body));
    const marker = name => path.join(f.context.root, 'bin', name);
    await eventually(() => {
      if (fs.existsSync(marker('refused-why'))) assert.fail(fs.readFileSync(marker('refused-why'), 'utf8'));
      return fs.existsSync(marker('document'));
    }, 'the plan was never saved', 40000);
    assert.match(f.git('show', 'HEAD:docs/plans/no-origin/PLAN.md'), /status: approved/);
  });
}

test('a base that already has the change drops the mark, and a repeated command joins the running one', { timeout: 90000 }, async t => {
  const f = await world(t);
  fs.writeFileSync(path.join(f.repos.main, 'mine'), 'mine\n');
  gitIn(f.repos.main, 'add', '.'); gitIn(f.repos.main, 'commit', '-qm', 'same'); gitIn(f.repos.main, 'push', '-q', 'origin', 'main');
  let starts = 0;
  const real = f.hub.call.bind(f.hub);
  f.hub.call = async (...args) => { if (args[3]?.action === 'start') starts++; return real(...args); };
  const [first, second] = await Promise.all([f.to('main'), f.to('main')]);
  assert.equal(starts, 1);
  assert.deepEqual(second, first);
  assert.equal(first.outcome, 'contained', first.message);
  assert.equal(f.git('rev-parse', 'HEAD'), f.heads.main);
  assert.equal((await f.read())._base_switch, undefined);
  await basesAre(f, 'dev');
});

test('16: a refused --finish changes nothing, so Archive still undoes the switch with GitHub unreachable', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  const refused = async (commit, message) => {
    const result = await f.finish(commit);
    assert.equal(result.ok, false);
    assert.match(result.message, message);
    assert.doesNotMatch(f.gh(), /pr edit/);
    const mark = (await f.read())._base_switch.primary;
    assert.deepEqual([mark.step, mark.commit, mark.pr], ['moved', undefined, undefined]);
  };
  await refused(f.heads.main, /not the tip/);
  fs.writeFileSync(path.join(f.members.main, 'unsaved'), 'unsaved\n');
  await refused(undefined, /uncommitted changes/);
  f.moveOrigin();
  await f.hub.archive(f.id);
  const thread = await f.read();
  assert.deepEqual([thread.default_branch, thread._base_switch, thread.archived], ['dev', undefined, true]);
  assert.equal(f.prBase(), 'dev');
});

const prEdits = f => f.gh().split('\n').filter(line => line.startsWith('pr edit'));

test('17: a retried --finish leaves the pull request alone when someone else moved the branch', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  f.rejectPushes();
  await f.finish();
  assert.equal(f.prBase(), 'dev');
  f.acceptPushes();
  const theirs = gitIn(f.repos.main, 'commit-tree', `${f.heads.main}^{tree}`, '-p', f.heads.main, '-m', 'theirs');
  gitIn(f.repos.main, 'push', '-q', 'origin', `${theirs}:refs/heads/${f.branch}`);
  const before = prEdits(f);
  const result = await f.finish();
  assert.deepEqual([result.ok, result.remote], [false, 'other'], result.message);
  assert.deepEqual(prEdits(f), before);
  assert.equal(f.prBase(), 'dev');
  assert.equal(f.remote(), theirs);
});

test('18: Archive leaves the pull request alone while a landed push cannot be read', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  const commit = f.git('rev-parse', 'HEAD');
  // GitHub takes the push, then the connection drops and nothing answers any more.
  fs.writeFileSync(path.join(f.root, 'origin.git', 'hooks', 'reference-transaction'),
    `#!/bin/sh\n[ "$1" = committed ] || exit 0\nmv '${f.root}/origin.git' '${f.root}/origin.away'\nkill -9 $PPID\n`, { mode: 0o755 });
  const result = await f.finish(commit);
  assert.deepEqual([result.ok, result.remote], [false, 'unreadable'], result.message);
  const edits = prEdits(f);
  await assert.rejects(confirmArchive(f), error => error.status === 409 && /switch to `main` is still pending/.test(error.message));
  assert.equal(f.prBase(), 'main');
  assert.deepEqual(prEdits(f), edits);
  assert.equal(gitIn(path.join(f.root, 'origin.away'), 'rev-parse', `refs/heads/${f.branch}`), commit, 'the push had landed');
});

test('a file only the old base ignores is never published, even staged, and stays on disk; a stray file is named', { timeout: 90000 }, async t => {
  const f = await world(t, { conflict: true, ignore: '.env\n' });
  const env = path.join(f.members.main, '.env'), stray = path.join(f.members.main, 'scratch.tmp');
  fs.writeFileSync(env, 'secret\n');
  assert.equal((await f.to('main')).outcome, 'conflicts');
  fs.writeFileSync(path.join(f.members.main, 'README'), 'resolved\n');
  fs.writeFileSync(stray, 'notes\n');
  // main does not ignore it, so a plain add stages it.
  f.git('add', '.env');
  const moved = await f.request({ step: 'continue' });
  assert.equal(moved.outcome, 'moved', moved.message);
  assert.match(moved.message, /Left out of the commit because they were ignored before the switch: \.env\. These files were not committed: scratch\.tmp; commit them with `wc\.js git commit`/);
  assert.match((await f.to('main')).message, /before the switch: \.env\. These files were not committed: scratch\.tmp/, 'a repeat names them too');
  fs.rmSync(stray);
  const finished = await f.finish();
  assert.equal(finished.outcome, 'finished', finished.message);
  assert.equal(f.remote(), f.git('rev-parse', 'HEAD'));
  const published = gitIn(path.join(f.root, 'origin.git'), 'ls-tree', '-r', '--name-only', f.branch).split('\n');
  assert.deepEqual([published.includes('README'), published.includes('.env')], [true, false]);
  assert.equal(fs.readFileSync(env, 'utf8'), 'secret\n');
});

test('an abort whose kept commits add a protected file tells the lead not to bring them back whole', { timeout: 90000 }, async t => {
  const f = await world(t, { ignore: '.env\n' });
  fs.writeFileSync(path.join(f.members.main, '.env'), 'secret\n');
  assert.equal((await f.to('main')).outcome, 'moved');
  f.git('add', '.env');
  f.git('commit', '-qm', 'raw');
  assert.equal((await f.finish()).ok, false);
  const result = await f.abort();
  assert.equal(result.outcome, 'aborted', result.message);
  assert.match(result.message, /The commits kept at refs\/wheelchair\/base-switch\/[^ ]+\/after add \.env, which was ignored before the thread moved to another base, so it stays protected: do not pick, merge or revert that commit back whole\. Do the other changes again on `dev` without that file \(`git show refs\/wheelchair\/base-switch\/[^ ]+\/after:<path>` reads them\), then switch again\./);
  assert.equal((await f.abort()).message, result.message);
});

test('--finish on a tip that adds a file ignored before the switch changes nothing and names it', { timeout: 90000 }, async t => {
  const f = await world(t, { ignore: '.env\n' });
  fs.writeFileSync(path.join(f.members.main, '.env'), 'secret\n');
  assert.equal((await f.to('main')).outcome, 'moved');
  f.git('add', '.env');
  f.git('commit', '-qm', 'raw');
  const added = f.git('log', '-1', '--format=%h');
  const result = await f.finish();
  assert.equal(result.ok, false);
  const reason = `The push did not happen: these commits add .env (commit ${added}), which was ignored before the thread moved to another base. Run \`wc.js session switch-base --abort\`, which keeps this work at refs/wheelchair/base-switch/${f.id}/`;
  assert.ok(result.message.startsWith(reason), result.message);
  assert.ok(result.message.includes('never bring that commit back whole'), result.message);
  assert.ok(result.message.endsWith(', then run `wc.js session switch-base main` to switch again. The switch is still pending; fix that and run `wc.js session switch-base --finish <commit>` again.'), result.message);
  assert.equal(f.prBase(), 'dev');
  assert.doesNotMatch(f.gh(), /pr edit/);
  assert.equal(f.remote(), f.heads.main);
  assert.ok((await f.read())._base_switch.primary);
});

test('a merged pull request whose branch was deleted is reported as merged; a moved branch is not', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  gitIn(f.repos.main, 'push', '-q', 'origin', `:refs/heads/${f.branch}`);
  f.pr({ state: 'MERGED' });
  let result = await f.finish();
  assert.equal(result.ok, false);
  assert.match(result.message, /merged meanwhile.*switch-base --abort/s);
  assert.doesNotMatch(f.gh(), /pr edit/);
  assert.equal(f.remote(), '');
  f.pr();
  result = await f.finish();
  assert.deepEqual([result.ok, result.remote], [false, 'other'], result.message);
  assert.match(result.message, /Someone else moved/);
  assert.doesNotMatch(f.gh(), /pr edit/);
});

test('a push that landed with its reply lost finishes after the merge deleted the branch', { timeout: 90000 }, async t => {
  const f = await world(t);
  await f.to('main');
  const commit = f.git('rev-parse', 'HEAD');
  const restore = loseReply(f, 'push');
  assert.equal((await f.finish(commit)).outcome, 'unanswered');
  restore();
  // The machine saw its push land; put its journal back to the moment before it did.
  const journal = path.join(f.context.instance.stateDir, 'base-switches', `${f.id}.json`);
  const saved = JSON.parse(fs.readFileSync(journal, 'utf8'));
  saved.members.primary.step = 'pushing';
  fs.writeFileSync(journal, JSON.stringify(saved));
  gitIn(f.repos.main, 'push', '-q', 'origin', `:refs/heads/${f.branch}`);
  f.pr({ state: 'MERGED', baseRefName: 'main', headRefOid: commit });
  const result = await f.finish(commit);
  assert.equal(result.outcome, 'finished', result.message);
  assert.equal((await f.read())._base_switch, undefined);
  assert.equal(f.remote(), '');
});

test('the files left uncommitted are named up to ten and the rest counted', { timeout: 90000 }, async t => {
  const f = await world(t, { conflict: true });
  assert.equal((await f.to('main')).outcome, 'conflicts');
  fs.writeFileSync(path.join(f.members.main, 'README'), 'resolved\n');
  const strays = Array.from({ length: 12 }, (_, i) => `stray${String(i + 1).padStart(2, '0')}`);
  for (const name of strays) fs.writeFileSync(path.join(f.members.main, name), 'x\n');
  const moved = await f.request({ step: 'continue' });
  assert.equal(moved.outcome, 'moved', moved.message);
  assert.ok(moved.message.includes(`These files were not committed: ${strays.slice(0, 10).join(', ')} and 2 more; commit them with \`wc.js git commit\` if they belong to the change, otherwise move them out of the checkout before \`--finish\`.`), moved.message);
});

// The `clear` request never reaches the machine.
function loseClear(f) {
  const real = f.hub.call.bind(f.hub);
  f.hub.call = async (...args) => {
    if (args[3]?.action === 'clear') throw new Error('connection lost');
    return real(...args);
  };
  return () => { f.hub.call = real; };
}

test('19: a never-pushed switch whose clear was lost is closed by a repeated command, and nothing is pushed', { timeout: 90000 }, async t => {
  for (const repeat of [f => f.to('main'), f => f.finish()]) {
    const f = await world(t, { push: false });
    const restore = loseClear(f);
    assert.equal((await f.to('main')).outcome, 'unanswered');
    assert.equal((await f.request({ step: 'continue' })).outcome, 'unanswered');
    restore();
    const result = await repeat(f);
    assert.deepEqual([result.ok, result.outcome], [true, 'moved'], result.message);
    assert.match(result.message, /never pushed, so the switch is finished/);
    assert.equal((await f.read())._base_switch, undefined);
    assert.equal(f.remote(), '');
    assert.doesNotMatch(f.gh(), /pr edit/);
  }
});

test('a round started on another base keeps what only the old one ignored off GitHub', { timeout: 90000 }, async t => {
  const f = await world(t, { ignore: '.env\n' });
  const env = path.join(f.members.main, '.env');
  fs.writeFileSync(env, 'secret\n');
  f.pr({ state: 'MERGED' });
  // The user's request, the lead's question with a round option, the press and its delivery.
  await f.edit(thread => (thread.follow_through ||= []).push({ id: 'request', kind: 'chat', text: 'More please', input_id: 'input-request', at: '2026-01-01T12:00:00Z',
    lead: f.lead, submit_id: 's-request', proof: 'proof-request', state: 'confirmed', budget: 1, waits: [], receipts: ['proof-request'] }));
  const question = await f.hub.acceptCard({ thread_id: f.id, session: f.lead, kind: 'question', fits: 'Next', question: 'Where?', why: 'Close', leaning: 'keep',
    options: [{ id: 'keep', label: 'Keep it', consequence: 'Same thread' }, { id: 'leave', label: 'Leave it', consequence: 'Nothing' }],
    consent: { record: 'request', proof: 'proof-request', actions: { keep: 'round', leave: 'none' } },
    round: { option: 'keep', when: 'now', title: 'Next', work: 'fix', summary: 'Next fix', base: ['main'] } });
  await f.hub.press(f.id, question.id, { action: 'picked', value: 'Keep it' });
  let record;
  await f.edit(thread => {
    const follow = require('../app/follow-through.js');
    const lead = thread.sessions.find(s => s.name === f.lead), entry = lead.queue.find(item => item.follow?.card_id === question.id);
    entry.submit_id = `submit-${entry.id}`;
    record = follow.reserve(thread, lead, entry);
    follow.publish(thread, lead, entry, record, entry.text);
    if (record.state === 'pending') record.state = 'confirmed';
    record.delivered_at = new Date().toISOString();
    lead.queue = thread.queues[lead.name] = lead.queue.filter(item => item !== entry);
    record = structuredClone(record);
  });
  const started = await require('../app/round-start.js').start(f.hub, f.id, f.lead, { record: record.id, proof: record.proof, title: 'Next', work: 'fix', base: ['main'] });
  assert.equal(started.ok, true, JSON.stringify(started));
  assert.equal(f.git('symbolic-ref', '--short', 'HEAD'), started.branch);
  assert.equal(f.session().default_branch, 'main');
  fs.writeFileSync(path.join(f.members.main, 'fix'), 'fix\n');
  const git = input => f.context.instance.git(f.session(), input);
  const committed = await git({ operation: 'commit', paths: ['.'], message: 'fix' });
  assert.equal(committed.ok, true, committed.stderr);
  assert.match(committed.stdout, /ignored before the thread moved to another base: \.env\./);
  const pushed = await git({ operation: 'push', args: ['origin', started.branch] });
  assert.equal(pushed.ok, true, pushed.stderr);
  const published = gitIn(path.join(f.root, 'origin.git'), 'ls-tree', '-r', '--name-only', started.branch).split('\n');
  assert.deepEqual([published.includes('fix'), published.includes('.env')], [true, false]);
  assert.equal(fs.readFileSync(env, 'utf8'), 'secret\n');
});

// A world whose main takes `.env` in again, with private contents there.
async function reincluding(t, extra = {}) {
  const f = await world(t, { ignore: '.env\n' });
  const dir = path.join(f.root, 'reinclude');
  execFileSync('git', ['clone', '-q', path.join(f.root, 'origin.git'), dir], { stdio: 'ignore' });
  gitIn(dir, 'config', 'user.name', 'Test'); gitIn(dir, 'config', 'user.email', 'test@example.test');
  gitIn(dir, 'checkout', '-q', '-B', 'main', 'origin/main');
  for (const [name, content] of Object.entries({ '.gitignore': '!.env\n', ...extra })) fs.writeFileSync(path.join(dir, name), content);
  gitIn(dir, 'add', '-A'); gitIn(dir, 'commit', '-qm', 'main takes .env in'); gitIn(dir, 'push', '-q', 'origin', 'main');
  fs.writeFileSync(path.join(f.members.main, '.env'), 'private\n');
  return f;
}
const copied = f => ` Protected files were copied out of the checkout to ${path.join(f.context.instance.stateDir, 'base-switches', 'copies', f.id)}`;
const assertCopied = (f, result) => {
  assert.ok(result.message.includes(copied(f)), result.message);
  assert.ok(result.message.includes('. Still in the checkout, and also copied there: .env. Tell the user where the copies are, and never commit these files.'), result.message);
  assert.doesNotMatch(result.message, /Now only there/);
};

test('an abort tells the lead which files were copied out of the checkout', { timeout: 90000 }, async t => {
  const f = await reincluding(t);
  const moved = await f.to('main');
  assert.equal(moved.outcome, 'moved', moved.message);
  const result = await f.abort();
  assert.equal(result.outcome, 'aborted', result.message);
  assertCopied(f, result);
  assert.equal((await f.abort()).message, result.message);
});

test('a contained switch tells the lead which files were copied out of the checkout', { timeout: 90000 }, async t => {
  const f = await reincluding(t, { mine: 'mine\n' });
  const result = await f.to('main');
  assert.equal(result.outcome, 'contained', result.message);
  assertCopied(f, result);
});

test('a failed replay tells the lead which files were copied out of the checkout', { timeout: 90000 }, async t => {
  const f = await reincluding(t);
  f.git('config', 'commit.gpgsign', 'true');
  f.git('config', 'gpg.program', 'false');
  const result = await f.to('main');
  assert.deepEqual([result.ok, result.code], [false, 'replay_failed'], result.message);
  assertCopied(f, result);
  assert.equal((await f.read())._base_switch, undefined);
});

test('an abort tells files still in the checkout from those only in the copy, alone and together', { timeout: 90000 }, async t => {
  const f = await world(t, { ignore: '.env\n*.key\n' });
  // `dev` tracks `conf.json`, which `main` ignores.
  const dir = path.join(f.root, 'two-kinds');
  execFileSync('git', ['clone', '-q', path.join(f.root, 'origin.git'), dir], { stdio: 'ignore' });
  gitIn(dir, 'config', 'user.name', 'Test'); gitIn(dir, 'config', 'user.email', 'test@example.test');
  for (const [branch, name, content] of [['dev', 'conf.json', 'shared\n'], ['main', '.gitignore', 'conf.json\n']]) {
    gitIn(dir, 'checkout', '-q', '-B', branch, `origin/${branch}`);
    fs.writeFileSync(path.join(dir, name), content);
    gitIn(dir, 'add', '-f', name); gitIn(dir, 'commit', '-qm', `${branch} ${name}`); gitIn(dir, 'push', '-q', 'origin', branch);
  }
  f.git('fetch', '-q', 'origin');
  f.git('merge', '-q', '--no-edit', 'origin/dev');
  const put = (name, content) => fs.writeFileSync(path.join(f.members.main, name), content);
  assert.equal((await f.to('main')).outcome, 'moved');
  put('conf.json', 'private\n');
  const only = await f.abort();
  assert.ok(only.message.includes('. Now only there, not in the checkout: conf.json. Tell the user'), only.message);
  assert.doesNotMatch(only.message, /Still in the checkout/);

  assert.equal((await f.to('main')).outcome, 'moved');
  put('.env', 'secret\n');
  f.git('add', '-f', '.env');
  f.git('commit', '-qm', 'raw');
  put('a.key', 'secret\n');
  put('conf.json', 'private two\n');
  const all = await f.abort();
  assert.match(all.message, /Still in the checkout, and also copied there: a\.key\. Now only there, not in the checkout: conf\.json\./);
  assert.match(all.message, /The commits kept at [^ ]+ add \.env, /);
  assert.doesNotMatch(all.message, /Bring that work back from there/);
});
