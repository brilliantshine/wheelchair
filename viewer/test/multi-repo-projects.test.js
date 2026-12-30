'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const multi = require('../app/multi-repo');
const handoff = require('../app/handoff');
const threads = require('../app/threads');
const sha = 'a'.repeat(40), sha2 = 'b'.repeat(40);
const prs = [{ repo: 'one', pr_url: 'https://github.com/o/one/pull/1', head: sha }, { repo: 'two', pr_url: 'https://github.com/o/two/pull/2', head: sha2 }];
const repos = [{ alias: 'one', path: '/one', default_branch: 'main', worktree: '/w/one', origin_slug: 'o/one' }, { alias: 'two', path: '/two', default_branch: 'main', worktree: '/w/two', origin_slug: 'o/two' }];
const record = (id = 'test') => ({ ...threads.emptyThread({ project: 'multi:g', machine: 'hub' }), id, branch: `wc/${id}`, worktree: '/w', multi_repo: { id: 'g', name: 'Group', primary: 'two', repos: structuredClone(repos) }, sessions: [{ name: 'lead', role: 'lead', live: true, queue: [] }], slug: 'plan' });
async function fixture(script) {
  const dir = await makeTemp('multi-repo-'), bin = path.join(dir, 'bin'); await fs.mkdir(bin);
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\n${script || 'exit 1'}\n`, { mode: 0o755 });
  const old = process.env.PATH; process.env.PATH = `${bin}:${old}`;
  const hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: '' }); await hub.state.init(); hub.deliver = async () => {};
  return { dir, hub, restore: () => { process.env.PATH = old; } };
}
const gate = `case "$3" in */1) head=${sha};; *) head=${sha2};; esac\nprintf '{"state":"OPEN","headRefName":"wc/test","baseRefName":"main","headRefOid":"%s","mergeStateStatus":"CLEAN","statusCheckRollup":[]}' "$head"`;

test('done selects primary URL and all URLs while preserving replacement filtering', () => {
  const thread = record(); thread.cards = [{ kind: 'done', prs, head: 'c'.repeat(40) }];
  assert.equal(handoff.donePr(thread), prs[1].pr_url); assert.deepEqual(handoff.donePrs(thread), prs.map(p => p.pr_url));
  thread.cards[0].replaced = true; assert.deepEqual(handoff.donePrs(thread), []); assert.equal(handoff.donePr(thread, { includeReplaced: true }), prs[1].pr_url);
});
test('multi done validates membership and changed repos and replays only identical payload', async () => {
  const f = await fixture(gate); try {
    const t = record(); await f.hub.save(t); f.hub.call = async () => ({ changed: ['one', 'two'] });
    const payload = { thread_id: t.id, session: 'lead', kind: 'done', title: 'Done', can_do: ['works'], left_as_is: [], prs };
    const first = await f.hub.acceptCard(payload); assert.equal(first.head, multi.compositeDoneHead(prs));
    const replay = await f.hub.acceptCard(payload); assert.equal(replay.id, first.id); assert.equal(replay[require('../app/cards').REPLAY], true);
    assert.notEqual((await f.hub.acceptCard({ ...payload, title: 'Updated' })).id, first.id);
    await assert.rejects(f.hub.acceptCard({ ...payload, prs: [prs[0]] }), e => e.status === 422);
    await assert.rejects(f.hub.acceptCard({ ...payload, prs: [{ ...prs[0], pr_url: prs[1].pr_url }] }), e => e.status === 422);
    f.hub.call = async () => { throw Error('offline'); }; await assert.rejects(f.hub.acceptCard(payload), e => e.status === 503);
  } finally { f.restore(); }
});
test('archived reads use machine plan files with primary repo', async () => {
  const f = await fixture(); try {
    const t = record(); t.archived = true; await f.hub.save(t); const requests = [];
    f.hub.call = async (machine, route, method, body) => { requests.push({ machine, route, method, body }); return { content: body.file.endsWith('.json') ? '{"nodes":[]}' : 'content' }; };
    assert.equal(await threads.archivedDocument(f.hub, t.id, 'PLAN.md'), 'content');
    assert.deepEqual(await threads.archivedGraph(f.hub, t.id, 'x.json', 'artifacts'), { nodes: [] });
    assert.equal(await threads.archivedHtml(f.hub, t.id, 'x.html'), 'content');
    assert.deepEqual(requests.map(r => r.body.file), ['PLAN.md', 'artifacts/x.json', 'graphs/x.html']);
    assert.ok(requests.every(r => r.route === '/v1/plan-files' && r.body.project === '/two'));
  } finally { f.restore(); }
});
test('merged polling waits for all PRs and retains prs on the card', async () => {
  const f = await fixture(`case "$3" in */1) h=${sha};; *) h=${sha2};; esac\nprintf '{"state":"MERGED","headRefOid":"%s"}' "$h"`); try {
    const t = record(); t.cards.push({ kind: 'done', prs, head: multi.compositeDoneHead(prs) }); await f.hub.save(t);
    await f.hub.pollMerged(); const fresh = await f.hub.thread(t.id); const card = fresh.cards.find(c => c.kind === 'merged');
    assert.equal(card.pr_url, prs[1].pr_url); assert.deepEqual(card.prs, prs);
  } finally { f.restore(); }
});
test('handoff and permit refuse multi-repo threads', async () => {
  const f = await fixture(); try { const t = record(); await f.hub.save(t);
    await assert.rejects(handoff.exportThread(f.hub, t.id), e => e.status === 422 && /not supported/.test(e.message));
    await assert.rejects(f.hub.acceptCard({ thread_id: t.id, session: 'lead', kind: 'permit', pr_url: prs[0].pr_url, why: 'fix' }), e => e.status === 422 && /single-repo/.test(e.message));
  } finally { f.restore(); }
});

test('result commits are delivered to the starter', async () => {
  const f = await fixture(); try {
    const t = record(); t.sessions.push({ name: 'worker', role: 'worker', started_by: 'lead', live: true, queue: [] }); await f.hub.save(t);
    await f.hub.acceptCard({ thread_id: t.id, session: 'worker', kind: 'result', task: 'T', outcome: 'done', summary: 'Finished.', commits: { one: sha, two: sha2 } });
    assert.match((await f.hub.thread(t.id)).queues.lead[0].text, new RegExp(`commits: one=${sha}, two=${sha2}`));
  } finally { f.restore(); }
});
test('dependent stubs retain the parent snapshot and wait for all parent PRs', async () => {
  const f = await fixture('case "$3" in */1) printf \'{"state":"MERGED"}\';; *) printf \'{"state":"OPEN"}\';; esac'); try {
    const t = record(); t.cards.push({ kind: 'done', prs, head: multi.compositeDoneHead(prs) }); await f.hub.save(t);
    const stub = await threads.createStub(f.hub, t, { title: 'Follow up', summary: 'Fix it', depends_on_parent: true, commits: [`one:${sha}`] });
    assert.deepEqual(stub.multi_repo, { ...t.multi_repo, repos: t.multi_repo.repos.map(r => ({ ...r, worktree: null })) }); assert.equal(multi.primaryRepo(stub).worktree, null); assert.equal(await require('../app/views').discoverSlug(stub, f.hub), null); await f.hub.pollWaiting(); assert.notEqual((await f.hub.thread(stub.id)).ready, true);
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), '#!/bin/sh\nprintf \'{"state":"MERGED"}\'\n', { mode: 0o755 });
    await f.hub.pollWaiting(); assert.equal((await f.hub.thread(stub.id)).ready, true);
    await assert.rejects(threads.createStub(f.hub, t, { title: 'Bad', summary: 'Bad', commits: [`missing:${sha}`] }), e => e.status === 422);
  } finally { f.restore(); }
});

test('startup reconciliation records confirmed PRs and never resumes merges', async () => {
  const f = await fixture('case "$3" in */1) h=' + sha + '; state=MERGED;; *) h=' + sha2 + '; state=OPEN;; esac\nprintf \'{"state":"%s","headRefOid":"%s"}\' "$state" "$h"');
  try {
    const t = record(); const head = multi.compositeDoneHead(prs); t.auto_merge_attempts = { [head]: { outcome: 'started', prs, merged: [] } }; await f.hub.save(t);
    await require('../app/auto-merge').reconcile(f.hub); const fresh = await f.hub.thread(t.id);
    assert.equal(fresh.auto_merge_attempts[head].outcome, 'failed'); assert.deepEqual(fresh.auto_merge_attempts[head].merged, ['one']);
    assert.match(fresh.cards.find(c => c.kind === 'needs').body, /two/);
  } finally { f.restore(); }
});

async function mergeFixture(mode) {
  const f = await fixture(); const log = path.join(f.dir, 'merge-log');
  const script = `#!/bin/sh
printf '%s\\n' "$*" >> '${log}'
if [ "$1" = pr ]; then
  case "$3" in */1) head=${sha}; repo=one;; *) head=${sha2}; repo=two;; esac
  state=OPEN; status=CLEAN
  case '${mode}' in premerged|allmerged) [ "$repo" = one ] && state=MERGED;; blocked) [ "$repo" = two ] && status=BLOCKED;; esac
  [ '${mode}' = allmerged ] && state=MERGED
  printf '{"state":"%s","headRefName":"wc/test","baseRefName":"main","headRefOid":"%s","mergeStateStatus":"%s","statusCheckRollup":[],"isCrossRepository":false}' "$state" "$head" "$status"
  exit 0
fi
case "$*" in *'/git/ref/heads/'*) case "$*" in *'/one/'*) h=${sha};; *) h=${sha2};; esac; [ '${mode}' = advanced ] && h=${'c'.repeat(40)}; printf '{"object":{"sha":"%s"}}' "$h"; exit 0;; esac
case "$*" in *'/pulls/2/merge'*) [ '${mode}' = fail ] && { echo refused >&2; exit 1; };; esac
printf '{"merged":true}'
`;
  await fs.writeFile(path.join(f.dir, 'bin', 'gh'), script, { mode: 0o755 });
  const settings = require('../app/settings'); await settings.update(f.hub, value => { value.auto_merge = 'on'; value.auto_merge_delete_branch = 'on'; });
  const t = record(); const head = multi.compositeDoneHead(prs);
  t.cards.push({ kind: 'done', head, prs, verified: true }, { id: 'check', kind: 'check', head, steps: [{ agent: 'matched' }] }); await f.hub.save(t);
  return { ...f, head, log };
}
async function runMerge(f) { const merger = require('../app/auto-merge'); merger.afterCheck(f.hub, 'test', 'check'); await merger.settled(f.hub); return (await f.hub.thread('test')).auto_merge_attempts[f.head]; }
test('auto-merge preflights every PR and merges in order, deleting only newly merged branches', async () => {
  const f = await mergeFixture('premerged'); try {
    const attempt = await runMerge(f); assert.equal(attempt.outcome, 'merged'); assert.deepEqual(attempt.merged, ['one', 'two']);
    const calls = await fs.readFile(f.log, 'utf8'); assert.doesNotMatch(calls, /pulls\/1\/merge/); assert.match(calls, /pulls\/2\/merge/); assert.match(calls, /repos\/o\/two\/git\/refs\/heads/); assert.doesNotMatch(calls, /repos\/o\/one\/git\/refs\/heads/);
  } finally { f.restore(); }
  const g = await mergeFixture('normal'); try {
    const attempt = await runMerge(g); const calls = await fs.readFile(g.log, 'utf8'); assert.equal(attempt.outcome, 'merged'); assert.ok(calls.indexOf('pulls/1/merge') < calls.indexOf('pulls/2/merge'));
  } finally { g.restore(); }
});
test('auto-merge refuses blocked PRs before any merge, and stops on a merge error', async () => {
  const f = await mergeFixture('blocked'); try { const attempt = await runMerge(f); assert.equal(attempt.outcome, 'not-ready'); assert.doesNotMatch(await fs.readFile(f.log, 'utf8'), /pulls\/\d\/merge/); } finally { f.restore(); }
  const g = await mergeFixture('fail'); try { const attempt = await runMerge(g); assert.equal(attempt.outcome, 'failed'); assert.deepEqual(attempt.merged, ['one']); assert.match((await g.hub.thread('test')).cards.find(c => c.kind === 'needs').body, /two/); } finally { g.restore(); }
});
test('all pre-merged PRs finalize without merging or notifying', async () => {
  const f = await mergeFixture('allmerged'); try { const attempt = await runMerge(f); assert.equal(attempt.outcome, 'merged'); assert.deepEqual(attempt.merged, ['one', 'two']); assert.doesNotMatch(await fs.readFile(f.log, 'utf8'), /api/); assert.equal((await f.hub.thread('test')).cards.some(c => c.kind === 'needs'), false); } finally { f.restore(); }
});

test('multi-repo creation validates the machine and stores an insulated snapshot', async () => {
  const f = await fixture(); try {
    await fs.writeFile(path.join(f.hub.stateDir, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1' }, other: { name: 'other', address: '192.0.2.1' } }));
    const settings = require('../app/settings');
    const group = { id: 'g', name: 'Group', machine: 'hub', primary: 'one', repos: repos.map(({ alias, path }) => ({ alias, path })) }; await settings.createMultiRepoProject(f.hub, group);
    const calls = []; f.hub.call = async (machine, route) => { calls.push([machine, route]); return { repos }; };
    const t = await threads.createThread(f.hub, { project: 'multi:g', machine: 'hub', stub: true, message: 'Saved' });
    assert.deepEqual(calls, [['hub', '/v1/projects/validate-multi']]); assert.equal(t.multi_repo.repos[0].origin_slug, 'o/one');
    await settings.updateMultiRepoProject(f.hub, 'g', { ...group, name: 'Renamed' }); assert.equal((await f.hub.thread(t.id)).multi_repo.name, 'Group');
    await assert.rejects(threads.createThread(f.hub, { project: 'multi:g', machine: 'other', stub: true, message: 'Saved' }), e => e.status === 400);
    await assert.rejects(threads.createThread(f.hub, { project: 'multi:missing', machine: 'hub', stub: true, message: 'Saved' }), e => e.status === 404);
  } finally { f.restore(); }
});
test('done gate checks its deadline after waiting for the thread lock', async () => {
  const f = await fixture(gate); const realNow = Date.now; try {
    const t = record(); await f.hub.save(t); let checked; const checkedPromise = new Promise(resolve => { checked = resolve; });
    f.hub.call = async () => { checked(); return { changed: ['one', 'two'] }; };
    let release; const hold = f.hub.withThread(t.id, () => new Promise(resolve => { release = resolve; }));
    await new Promise(resolve => setImmediate(resolve));
    const posting = f.hub.acceptCard({ thread_id: t.id, session: 'lead', kind: 'done', title: 'Done', can_do: ['works'], left_as_is: [], prs });
    await checkedPromise; await new Promise(resolve => setTimeout(resolve, 30)); Date.now = () => realNow() + 21000; release(); await hold;
    await assert.rejects(posting, e => e.status === 422 && /timed out/.test(e.message)); assert.equal((await f.hub.thread(t.id)).cards.length, 0);
  } finally { Date.now = realNow; f.restore(); }
});

test('unknown merge result re-queries the affected PR and stops', async () => {
  const f = await mergeFixture('normal'); try {
    const marker = path.join(f.dir, 'uncertain');
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), `#!/bin/sh
if [ "$1" = pr ]; then
  case "$3" in */1) h=${sha};; *) h=${sha2};; esac
  state=OPEN; [ "$3" = '${prs[1].pr_url}' ] && [ -f '${marker}' ] && state=MERGED
  printf '{"state":"%s","headRefName":"wc/test","baseRefName":"main","headRefOid":"%s","mergeStateStatus":"CLEAN","statusCheckRollup":[],"isCrossRepository":false}' "$state" "$h"; exit
fi
case "$*" in *pulls/2/merge*) touch '${marker}'; echo 'network connection reset' >&2; exit 1;; esac
printf '{"merged":true}'
`, { mode: 0o755 });
    const attempt = await runMerge(f); assert.equal(attempt.outcome, 'unknown'); assert.deepEqual(attempt.merged, ['one', 'two']); assert.match((await f.hub.thread('test')).cards.find(c => c.kind === 'needs').body, /unclear/);
  } finally { f.restore(); }
});
async function waitFile(file) { const until = Date.now() + 3000; while (Date.now() < until) { try { await fs.access(file); return; } catch {} await new Promise(resolve => setTimeout(resolve, 20)); } throw new Error('timed out waiting for fake GitHub'); }
for (const action of ['switch off', 'new done']) test(`auto-merge holds after first merge when ${action}`, async () => {
  const f = await mergeFixture('normal'); const signal = path.join(f.dir, 'signal'), release = path.join(f.dir, 'release');
  try {
    const old = await fs.readFile(path.join(f.dir, 'bin', 'gh'), 'utf8');
    const blocked = old.replace('printf \'{"merged":true}\'', `case "$*" in *pulls/1/merge*) touch '${signal}'; while [ ! -f '${release}' ]; do sleep 0.02; done;; esac\nprintf '{"merged":true}'`);
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), blocked, { mode: 0o755 });
    const merger = require('../app/auto-merge'); merger.afterCheck(f.hub, 'test', 'check'); await waitFile(signal);
    if (action === 'switch off') await require('../app/settings').update(f.hub, value => { value.auto_merge = 'off'; });
    else await f.hub.withThread('test', async () => { const t = await f.hub.thread('test'); t.cards.push({ kind: 'done', prs, head: 'f'.repeat(40), verified: true }); await f.hub.save(t); });
    await fs.writeFile(release, ''); await merger.settled(f.hub); const t = await f.hub.thread('test');
    assert.equal(t.auto_merge_attempts[f.head].outcome, 'held'); assert.deepEqual(t.auto_merge_attempts[f.head].merged, ['one']); assert.ok(t.cards.some(c => c.kind === 'needs'));
    assert.doesNotMatch(await fs.readFile(f.log, 'utf8'), /pulls\/2\/merge/);
  } finally { await fs.writeFile(release, ''); await require('../app/auto-merge').settled(f.hub); f.restore(); }
});

async function route(hub, method, suffix, body) {
  const { Readable } = require('node:stream'); const req = Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]); req.method = method; req.headers = {};
  let status, result; const res = { writeHead(code) { status = code; }, end(bytes) { result = JSON.parse(bytes); } };
  await require('../app/routes').handle(hub, req, res, new URL(`http://localhost/wheelchair/api/${suffix}`), false); return { status, body: result };
}
test('group CRUD and scan route validates on the selected machine', async () => {
  const f = await fixture(); try {
    await fs.writeFile(path.join(f.hub.stateDir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
    const calls = []; f.hub.call = async (machine, route, method, body) => { calls.push({ machine, route, body }); return route.endsWith('scan-folder') ? { repos } : { repos }; };
    assert.equal((await route(f.hub, 'POST', 'multi-repo-projects/scan', { machine: 'hub', folder: '/work' })).body.repos.length, 2);
    const made = await route(f.hub, 'POST', 'multi-repo-projects', { machine: 'hub', name: 'Group', primary: 'one', repos }); assert.equal(made.status, 201);
    const id = made.body.project.id; assert.equal((await route(f.hub, 'GET', 'multi-repo-projects')).body.multi_repo_projects.length, 1);
    assert.equal((await route(f.hub, 'PUT', `multi-repo-projects/${id}`, { name: 'Renamed' })).body.project.name, 'Renamed');
    assert.equal((await route(f.hub, 'DELETE', `multi-repo-projects/${id}`)).status, 200); assert.equal((await route(f.hub, 'GET', 'multi-repo-projects')).body.multi_repo_projects.length, 0);
    assert.deepEqual(calls.map(c => c.route), ['/v1/projects/scan-folder', '/v1/projects/validate-multi', '/v1/projects/validate-multi']);
  } finally { f.restore(); }
});
test('deleted groups refuse project-lead actions and retain pending offline stops after re-enable', async () => {
  const f = await fixture(); try {
    await fs.writeFile(path.join(f.hub.stateDir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
    const settings = require('../app/settings'); await settings.update(f.hub, value => { value.project_leads = 'on'; });
    const group = { id: 'g', name: 'Group', machine: 'hub', primary: 'one', repos }; await settings.createMultiRepoProject(f.hub, group);
    const lead = record('project-lead'); lead.project_lead = true; await f.hub.save(lead); f.hub.call = async () => { throw Error('offline'); };
    await route(f.hub, 'DELETE', 'multi-repo-projects/g'); assert.equal((await f.hub.thread(lead.id)).stop_pending, true);
    await require('../app/project-lead').change(f.hub, true); assert.equal((await f.hub.thread(lead.id)).stop_pending, true);
    for (const action of ['threads', 'refresh', 'start']) await assert.rejects(require('../app/project-lead-actions').dispatch(f.hub, { calling_session: 'lead', action }), e => e.status === 422 && /deleted/.test(e.message));
    await assert.rejects(require('../app/project-lead').ensure(f.hub, { machine: 'hub', path: 'multi:g' }), e => e.status === 404);
  } finally { f.restore(); }
});

test('multi-repo project lead starts and restarts without adopting or sending default branches', async (t) => {
  const helpers = require('./helpers/app'); const c = await helpers.setup(); t.after(() => helpers.close(c));
  const hub = new Hub({ stateDir: await makeTemp('multi-lead-start-') }); await hub.state.init();
  await fs.copyFile(path.join(c.state, 'machines.json'), path.join(hub.stateDir, 'machines.json'));
  const settings = require('../app/settings'); await settings.update(hub, value => { value.project_leads = 'on'; });
  const group = { id: 'g', name: 'Group', machine: 'hub', primary: 'two', repos: repos.map(({ alias, path }) => ({ alias, path })) };
  await settings.createMultiRepoProject(hub, group);
  const lead = { ...threads.emptyThread({ project: 'multi:g', machine: 'hub' }), project_lead: true, multi_repo: group };
  await hub.save(lead);
  const { MachineService } = require('../../machine/service'); const calls = [];
  const machineState = await makeTemp('multi-lead-machine-');
  const machine = new MachineService({ stateDir: machineState, win: { procRoot: machineState, etcRoot: machineState, runRoot: machineState } });
  machine.projectLead = () => ({ multiFolder: () => '/workspace' });
  machine.sweepAgyTools = () => {};
  machine.startNamed = async (input, name) => ({ name, worktree: '/workspace', primary_worktree: '/workspace/two', repos });
  const originalCall = hub.call.bind(hub); hub.call = async (machineName, route, method, body, ...rest) => {
    if (route !== '/v1/sessions' || method !== 'POST') return originalCall(machineName, route, method, body, ...rest);
    calls.push(structuredClone(body)); return machine.start(structuredClone(body));
  };
  hub.client.handoff = async () => ({ names: [] });
  for (let i = 0; i < 2; i++) {
    const current = await hub.thread(lead.id);
    await require('../app/sessions').startSession(hub, current, { role: 'lead', brief: '', tier: 'top' });
    const saved = await hub.thread(lead.id);
    for (const key of ['default_branch', 'worktree', 'primary_worktree']) assert.ok(!saved[key], key);
    assert.ok(saved.multi_repo.repos.every(repo => !repo.worktree && !repo.default_branch));
  }
  assert.equal(calls.length, 2);
  assert.ok(calls.every(body => !Object.hasOwn(body, 'default_branch')));
});

test('permit conflict matches remote origins and scopes local paths to the canonical machine', async () => {
  const f = await fixture(); try {
    await fs.writeFile(path.join(f.hub.stateDir, 'machines.json'), JSON.stringify({ local: { name: 'local', address: '127.0.0.1', port: 7374 }, remote: { name: 'remote', address: '192.0.2.1' } }));
    await fs.writeFile(path.join(f.hub.stateDir, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: 7374 }));
    const cards = require('../app/cards'); const single = { ...record('single'), project: '/other', multi_repo: undefined, machine: 'hub' }; const owner = { ...record('owner'), branch: 'feature', machine: 'local' };
    await f.hub.save(owner); const first = await cards.permitContext(f.hub, single); assert.match(cards.permitConflict(single, first.others, prs[1].pr_url, 'feature', first.multiMachines), /belongs/);
    owner.machine = 'remote'; await f.hub.save(owner); const second = await cards.permitContext(f.hub, single); assert.match(cards.permitConflict(single, second.others, prs[1].pr_url, 'feature', second.multiMachines), /belongs/);
    single.project = '/two'; owner.multi_repo.repos[1].origin_slug = 'different/repo'; await f.hub.save(owner);
    const third = await cards.permitContext(f.hub, single); assert.equal(cards.permitConflict(single, third.others, prs[1].pr_url, 'feature', third.multiMachines), null);
  } finally { f.restore(); }
});
test('peers include primary PR and prs for the same multi-repo project', async () => {
  const f = await fixture(); try {
    await fs.writeFile(path.join(f.hub.stateDir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
    const caller = record('caller'), other = record('other'); other.cards.push({ kind: 'done', prs, head: multi.compositeDoneHead(prs) }); await f.hub.save(caller); await f.hub.save(other);
    const leads = (await require('../app/peers').listLeads(f.hub, caller)).leads; const entry = leads.find(l => l.thread === 'other'); assert.equal(entry.pr_url, prs[1].pr_url); assert.deepEqual(entry.prs, prs);
  } finally { f.restore(); }
});
test('project lead removes URLs from all earlier and replaced multi-repo done cards', async () => {
  const f = await fixture(); const routes = require('../app/routes'); const original = routes.listThreads; try {
    await fs.writeFile(path.join(f.hub.stateDir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
    await require('../app/settings').update(f.hub, value => { value.project_leads = 'on'; });
    const lead = { ...record('pl'), project: '/single', multi_repo: undefined, project_lead: true }; const local = { ...record('local'), project: '/single', multi_repo: undefined, slug: null, title: `secret ${prs[0].pr_url}` }; const outside = record('outside'); outside.cards = [{ kind: 'done', prs: [prs[0]], replaced: true }, { kind: 'done', prs: [prs[1]] }];
    Object.assign(lead.sessions[0], { ready: true, status: 'ready', worktree: '/fixture/project-lead-pl' });
    await f.hub.save(lead); await f.hub.save(local); await f.hub.save(outside);
    routes.listThreads = async () => [{ id: local.id, title: local.title, last_status: null }];
    const result = await require('../app/project-lead-actions').dispatch(f.hub, { calling_session: 'lead', action: 'threads' }, 'hub'); assert.equal(result.threads[0].title, undefined);
  } finally { routes.listThreads = original; f.restore(); }
});

test('multi-repo stub commits render grouped cherry-pick commands', () => {
  const t = record(); t.commits = [`one:${sha}`, `two:${sha2}`, `one:${sha2}`];
  assert.equal(threads.stubCommits(t), `\ncommits to cherry-pick:\none:\nwc.js git cherry-pick --repo one ${sha}\nwc.js git cherry-pick --repo one ${sha2}\ntwo:\nwc.js git cherry-pick --repo two ${sha2}`);
});
test('assistant lists multi-repo projects and can start one', async () => {
  const f = await fixture(); const routes = require('../app/routes'); const original = routes.newThread; try {
    await fs.writeFile(path.join(f.hub.stateDir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
    await require('../app/settings').createMultiRepoProject(f.hub, { id: 'g', name: 'Group', machine: 'hub', primary: 'one', repos });
    routes.newThread = async () => ({ machines: ['hub'], saved: [{ path: '/single' }], found: [], previous: [] });
    const run = require('../app/assistant-actions').run, policy = { source: record('assistant'), include: () => true, target: async () => {} };
    const listing = await run(f.hub, { action: 'projects' }, policy); assert.deepEqual(listing.machines[0].projects.map(p => p.project || p.path), ['/single', 'multi:g']);
    let input; f.hub.createThread = async value => { input = value; return { id: 'new' }; };
    assert.equal((await run(f.hub, { action: 'start', project: 'multi:g', machine: 'hub', message: 'Build it' }, policy)).thread, 'new'); assert.equal(input.project, 'multi:g');
  } finally { routes.newThread = original; f.restore(); }
});
test('reconciliation finalizes all PRs merged at exact heads without a notice', async () => {
  const f = await fixture(`case "$3" in */1) h=${sha};; *) h=${sha2};; esac\nprintf '{"state":"MERGED","headRefOid":"%s"}' "$h"`); try {
    const t = record(), head = multi.compositeDoneHead(prs); t.auto_merge_attempts = { [head]: { outcome: 'started', prs, merged: [] } }; await f.hub.save(t);
    await require('../app/auto-merge').reconcile(f.hub); const current = await f.hub.thread(t.id); assert.equal(current.auto_merge_attempts[head].outcome, 'merged'); assert.deepEqual(current.auto_merge_attempts[head].merged, ['one', 'two']); assert.equal(current.cards.length, 0);
  } finally { f.restore(); }
});

test('Try is refused for multi-repo threads', async () => {
  const f = await fixture(); try { const t = record(); await f.hub.save(t); await assert.rejects(route(f.hub, 'GET', `threads/${t.id}/try`), e => e.status === 422 && /Try is not supported/.test(e.message)); } finally { f.restore(); }
});
test('an independent stub snapshots the current definition and falls back after deletion', async () => {
  const f = await fixture(); try {
    const t = record(); const settings = require('../app/settings'); const group = { id: 'g', name: 'New name', machine: 'hub', primary: 'one', repos }; await settings.createMultiRepoProject(f.hub, group);
    const independent = await threads.createStub(f.hub, t, { title: 'New', summary: 'New', depends_on_parent: false }); assert.equal(independent.multi_repo.name, 'New name'); assert.equal(independent.multi_repo.primary, 'one');
    const bearing = await threads.createStub(f.hub, t, { title: 'Pick', summary: 'Pick', commits: [`two:${sha}`] }); assert.ok(bearing.multi_repo.repos.every(r => r.worktree === null));
    await settings.deleteMultiRepoProject(f.hub, 'g'); const fallback = await threads.createStub(f.hub, t, { title: 'Old', summary: 'Old' }); assert.ok(fallback.multi_repo.repos.every(r => r.worktree === null));
  } finally { f.restore(); }
});
test('merged poll discards results when the done head changes under the lock', async () => {
  const f = await fixture(); const signal = path.join(f.dir, 'signal'), release = path.join(f.dir, 'release'); try {
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), `#!/bin/sh\ntouch '${signal}'\nwhile [ ! -f '${release}' ]; do sleep 0.02; done\ncase "$3" in */1) h=${sha};; *) h=${sha2};; esac\nprintf '{"state":"MERGED","headRefOid":"%s"}' "$h"\n`, { mode: 0o755 });
    const t = record(); t.cards.push({ kind: 'done', prs, head: multi.compositeDoneHead(prs) }); await f.hub.save(t); const polling = f.hub.pollMerged(); await waitFile(signal);
    await f.hub.withThread(t.id, async () => { const fresh = await f.hub.thread(t.id); fresh.cards.push({ kind: 'done', prs, head: 'f'.repeat(40) }); await f.hub.save(fresh); });
    await fs.writeFile(release, ''); await polling; assert.equal((await f.hub.thread(t.id)).cards.some(c => c.kind === 'merged'), false);
  } finally { await fs.writeFile(release, ''); f.restore(); }
});

test('done gate rejects branch, base and head mismatches even on merged PRs', async () => {
  for (const view of [
    { state: 'OPEN', headRefName: 'wrong', baseRefName: 'main', headRefOid: sha },
    { state: 'OPEN', headRefName: 'wc/test', baseRefName: 'wrong', headRefOid: sha },
    { state: 'MERGED', headRefName: 'wc/test', baseRefName: 'main', headRefOid: sha2 },
  ]) {
    const f = await fixture(`printf '%s' '${JSON.stringify({ ...view, mergeStateStatus: 'CLEAN', statusCheckRollup: [] })}'`); try {
      const t = record(); await f.hub.save(t); f.hub.call = async () => ({ changed: ['one'] });
      await assert.rejects(f.hub.acceptCard({ thread_id: t.id, session: 'lead', kind: 'done', title: 'Done', can_do: ['works'], left_as_is: [], prs: [prs[0]] }), e => e.status === 422); assert.equal((await f.hub.thread(t.id)).cards.length, 0);
    } finally { f.restore(); }
  }
});
test('pre-merged pull request at a different head blocks the entire merge', async () => {
  const f = await mergeFixture('normal'); try {
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), `#!/bin/sh\nprintf '{"state":"MERGED","headRefOid":"${'f'.repeat(40)}"}'\n`, { mode: 0o755 });
    const attempt = await runMerge(f); assert.equal(attempt.outcome, 'not-ready'); assert.deepEqual(attempt.merged, []); assert.match(attempt.reason, /different head/);
  } finally { f.restore(); }
});
test('deleted group stop retries on machine reconnect even after re-enable', async () => {
  const f = await fixture(); try {
    await fs.writeFile(path.join(f.hub.stateDir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
    await require('../app/settings').update(f.hub, value => { value.project_leads = 'on'; });
    const t = record('project-lead'); t.project_lead = true; t.stop_pending = true; await f.hub.save(t); f.hub.call = async () => ({ ok: true });
    require('../app/project-lead').machineSeen(f.hub, 'hub'); const until = Date.now() + 3000; let current;
    do { await new Promise(resolve => setTimeout(resolve, 20)); current = await f.hub.thread(t.id); } while (current.stop_pending && Date.now() < until);
    assert.equal(current.stop_pending, undefined); assert.equal(current.sessions[0].live, false);
  } finally { f.restore(); }
});

test('project-lead refresh and start use the current group membership and primary', async () => {
  const f = await fixture(); try {
    await fs.writeFile(path.join(f.hub.stateDir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
    const settings = require('../app/settings'); await settings.update(f.hub, value => { value.project_leads = 'on'; });
    const group = { id: 'g', name: 'New', machine: 'hub', primary: 'one', repos }; await settings.createMultiRepoProject(f.hub, group);
    const source = record('lead-thread'); source.project_lead = true; source.multi_repo.primary = 'two';
    Object.assign(source.sessions[0], { ready: true, status: 'ready', worktree: '/fixture/project-lead-lead-thread' });
    await f.hub.save(source); let sent;
    f.hub.call = async (machine, route, method, body) => { sent = { machine, route, body }; return { commits: { one: sha, two: sha2 } }; };
    const result = await require('../app/project-lead-actions').dispatch(f.hub, { calling_session: 'lead', action: 'refresh' }, 'hub');
    assert.equal(sent.body.project_dir, '/one'); assert.deepEqual(sent.body.multi_repo, group); assert.deepEqual(result.commits, { one: sha, two: sha2 });
    const fresh = await f.hub.thread(source.id); await require('../app/project-lead').guard(f.hub, fresh); assert.deepEqual((await f.hub.thread(source.id)).multi_repo, group);
  } finally { f.restore(); }
});

test('multi-PR attempts persist before waiting for the per-thread merge queue', async () => {
  const f = await mergeFixture('normal'); const signal = path.join(f.dir, 'signal'), release = path.join(f.dir, 'release');
  try {
    const script = (await fs.readFile(path.join(f.dir, 'bin', 'gh'), 'utf8')).replace('printf \'{"merged":true}\'', `case "$*" in *pulls/1/merge*) touch '${signal}'; while [ ! -f '${release}' ]; do sleep 0.02; done;; esac\nprintf '{"merged":true}'`);
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), script, { mode: 0o755 });
    const merger = require('../app/auto-merge'); merger.afterCheck(f.hub, 'test', 'check'); await waitFile(signal);
    const secondHead = 'f'.repeat(40); await f.hub.withThread('test', async () => { const t = await f.hub.thread('test'); t.cards.push({ kind: 'done', prs, head: secondHead, verified: true }, { id: 'check2', kind: 'check', head: secondHead, steps: [{ agent: 'matched' }] }); await f.hub.save(t); });
    merger.afterCheck(f.hub, 'test', 'check2'); const until = Date.now() + 3000; let t;
    do { await new Promise(resolve => setTimeout(resolve, 20)); t = await f.hub.thread('test'); } while (!t.auto_merge_attempts[secondHead] && Date.now() < until);
    assert.equal(t.auto_merge_attempts[secondHead].outcome, 'started'); assert.deepEqual(t.auto_merge_attempts[secondHead].merged, []);
    assert.equal((await fs.readFile(f.log, 'utf8')).split('\n').filter(line => line.startsWith('pr view')).length, 2);
    await fs.writeFile(release, ''); await merger.settled(f.hub);
  } finally { await fs.writeFile(release, ''); await require('../app/auto-merge').settled(f.hub); f.restore(); }
});

test('done deadline is checked again after waiting for the state write queue', async () => {
  const f = await fixture(gate); const realNow = Date.now; let release; try {
    const t = record(); await f.hub.save(t); let checked; const ready = new Promise(resolve => { checked = resolve; }); f.hub.call = async () => { checked(); return { changed: ['one', 'two'] }; };
    const hold = f.hub.state.queued(f.hub.threadPath(t.id), () => new Promise(resolve => { release = resolve; })); await new Promise(resolve => setImmediate(resolve));
    const posting = f.hub.acceptCard({ thread_id: t.id, session: 'lead', kind: 'done', title: 'Done', can_do: ['works'], left_as_is: [], prs });
    await ready; await new Promise(resolve => setTimeout(resolve, 30)); Date.now = () => realNow() + 21000; release(); await hold;
    await assert.rejects(posting, e => e.status === 422 && /timed out/.test(e.message)); assert.equal((await f.hub.thread(t.id)).cards.length, 0);
  } finally { Date.now = realNow; if (release) release(); f.restore(); }
});

test('done replay compares the latest card after the state write queue', async () => {
  const f = await fixture(gate); let release; try {
    const t = record(), head = multi.compositeDoneHead(prs); t.cards.push({ id: 'old', kind: 'done', title: 'Done', can_do: ['works'], left_as_is: [], prs, head }); await f.hub.save(t);
    let checked; const ready = new Promise(resolve => { checked = resolve; }); f.hub.call = async () => { checked(); return { changed: ['one', 'two'] }; };
    const file = f.hub.threadPath(t.id), hold = f.hub.state.queued(file, async () => { await new Promise(resolve => { release = resolve; }); const current = JSON.parse(await fs.readFile(file, 'utf8')); current.cards.push({ id: 'newer', kind: 'done', title: 'Different', can_do: ['works'], left_as_is: [], prs, head }); await fs.writeFile(file, JSON.stringify(current)); });
    await new Promise(resolve => setImmediate(resolve)); const posting = f.hub.acceptCard({ thread_id: t.id, session: 'lead', kind: 'done', title: 'Done', can_do: ['works'], left_as_is: [], prs });
    await ready; await new Promise(resolve => setTimeout(resolve, 30)); release(); await hold; const accepted = await posting;
    assert.notEqual(accepted.id, 'old'); assert.notEqual(accepted.id, 'newer'); assert.equal((await f.hub.thread(t.id)).cards.length, 3);
  } finally { if (release) release(); f.restore(); }
});

test('advanced remote branches are not deleted', async () => {
  const f = await mergeFixture('advanced'); try { await runMerge(f); const calls = await fs.readFile(f.log, 'utf8'); assert.match(calls, /git\/ref\/heads/); assert.doesNotMatch(calls, /DELETE/); } finally { f.restore(); }
});
test('partial manual merges persist states without posting merged', async () => {
  const f = await fixture(`case "$3" in */1) printf '{"state":"MERGED"}';; *) printf '{"state":"OPEN"}';; esac`); try {
    const t = record(); t.cards.push({ kind: 'done', prs, head: multi.compositeDoneHead(prs) }); await f.hub.save(t); await f.hub.pollMerged();
    let fresh = await f.hub.thread(t.id); assert.deepEqual(fresh.pr_states, { [prs[0].pr_url]: 'MERGED', [prs[1].pr_url]: 'OPEN' }); assert.equal(fresh.pr_states_head, t.cards[0].head); assert.equal(fresh.cards.some(c => c.kind === 'merged'), false);
    await fs.writeFile(path.join(f.dir, 'bin', 'gh'), `#!/bin/sh\ncase "$3" in */1) h=${sha};; *) h=${sha2};; esac\nprintf '{"state":"MERGED","headRefOid":"%s"}' "$h"\n`, { mode: 0o755 }); await f.hub.pollMerged(); fresh = await f.hub.thread(t.id); assert.ok(fresh.cards.some(c => c.kind === 'merged'));
  } finally { f.restore(); }
});

async function completionWatchFixture() {
  const f = await fixture(`printf '%s\\n' "$3" >> "\${0%/*}/poll.log"
cat "\${0%/*}/\${3##*/}.json"`);
  const extra = { repo: 'three', pr_url: 'https://github.com/o/three/pull/3', head: 'c'.repeat(40) };
  const t = record();
  t.multi_repo.repos.push({ alias: extra.repo, path: '/three', default_branch: 'main', worktree: '/w/three', origin_slug: 'o/three' });
  await f.hub.save(t);
  await require('../app/settings').update(f.hub, settings => { settings.assistant = 'on'; settings.auto_merge = 'on'; });
  const setView = (pr, state, head = pr.head) => fs.writeFile(
    path.join(f.dir, 'bin', pr.pr_url.split('/').at(-1) + '.json'),
    JSON.stringify({ state, headRefOid: head, headRefName: t.branch, baseRefName: 'main', mergeStateStatus: 'CLEAN', statusCheckRollup: [] })
  );
  const postDone = (entries, title = 'Ready') => {
    f.hub.call = async () => ({ changed: entries.map(pr => pr.repo) });
    return f.hub.acceptCard({ thread_id: t.id, session: 'lead', kind: 'done', title, can_do: ['Use'], left_as_is: [], prs: entries, verified: true });
  };
  for (const pr of [...prs, extra]) await setView(pr, 'OPEN');
  return { ...f, extra, setView, postDone, log: path.join(f.dir, 'bin', 'poll.log') };
}

for (const timing of ['during the replacement gate', 'after replacement and restart']) {
  test(`an earlier PR set can merge ${timing} with the added PR open`, async () => {
    const f = await completionWatchFixture();
    try {
      await f.postDone(prs);
      if (timing === 'during the replacement gate') {
        for (const pr of prs) await f.setView(pr, 'MERGED');
      }
      const newer = await f.postDone([...prs, f.extra], 'Newer work');
      let hub = f.hub;
      if (timing === 'after replacement and restart') {
        assert.equal((await hub.thread('test'))._completion_pending.length, 1);
        await hub.close();
        hub = new Hub({ stateDir: hub.stateDir, codeVersion: '' });
        await hub.state.init();
        for (const pr of prs) await f.setView(pr, 'MERGED');
      }

      await hub.updateThread('test', draft => {
        draft.cards.push({ kind: 'needs', id: 'held-for-newer', title: 'Held', auto_merge: true, auto_merge_head: newer.head });
      });
      await hub.pollMerged();
      await hub.pollMerged();
      const saved = await hub.thread('test');
      const mergeNotices = saved._assistant_notices.filter(n => n.text.startsWith('Pull requests merged'));
      assert.deepEqual(mergeNotices.map(n => n.text), ['Pull requests merged for earlier work (o/one#1, o/two#2) · Done now']);
      assert.equal(mergeNotices[0].thread, saved.id);
      assert.equal(require('../app/status').isMerged(saved), false);
      assert.equal(saved.cards.some(c => c.kind === 'merged'), false);
      assert.equal(saved.cards.find(c => c.id === 'held-for-newer').answered, undefined);
      assert.equal(saved.merge_noticed_url, undefined);
      assert.equal(saved.pr_states[f.extra.pr_url], 'OPEN');
      assert.equal(saved._completion_pending.length, 0);
    } finally { f.restore(); }
  });
}

test('one wrong merged head retires an earlier set even while another earlier PR is open', async () => {
  const f = await completionWatchFixture();
  try {
    const earlier = await f.postDone(prs);
    await f.postDone([prs[1], f.extra], 'Different repositories');
    await f.setView(prs[0], 'MERGED', 'f'.repeat(40));
    await f.hub.pollMerged();
    const saved = await f.hub.thread('test');
    assert.equal(saved._completion_pending.length, 0);
    assert.equal(saved._completion_evidence[`done:${earlier.id}`].anyMismatch, true);
    assert.equal(saved._assistant_notices.some(n => n.text.startsWith('Pull request')), false);
    assert.equal((await fs.readFile(f.log, 'utf8')).split(prs[0].pr_url).length - 1, 2);
    await f.hub.pollMerged();
    assert.equal((await fs.readFile(f.log, 'utf8')).split(prs[0].pr_url).length - 1, 2);
  } finally { f.restore(); }
});

test('matching earlier merge evidence preserves its attributable historical card without a new notice', async () => {
  const f = await completionWatchFixture();
  try {
    await f.hub.updateThread('test', t => {
      t.cards.push(
        { id: 'historical-done', kind: 'done', head: multi.compositeDoneHead(prs), prs, at: '2025-01-01T00:00:00Z' },
        { id: 'historical-merged', kind: 'merged', pr_url: prs[1].pr_url, prs, at: '2025-01-02T00:00:00Z' }
      );
    });
    await f.postDone([...prs, f.extra], 'Additional work');
    for (const pr of prs) await f.setView(pr, 'MERGED');
    await f.hub.pollMerged();
    const saved = await f.hub.thread('test');
    assert.equal(saved._completion_pending.length, 0);
    assert.equal(saved._completion_evidence['done:historical-done'].historical, true);
    assert.equal(saved._assistant_notices.some(n => n.text.startsWith('Pull request')), false);
    assert.deepEqual(saved.cards.filter(c => c.kind === 'merged').map(c => c.id), ['historical-merged']);
    assert.equal(require('../app/status').isMerged(saved), false);
  } finally { f.restore(); }
});

test('raw multi-PR merge bookkeeping runs once across missing heads, mismatches and a later matching Done', async () => {
  const f = await completionWatchFixture();
  const packages = require('../app/packages');
  const original = packages.memberEvent;
  const callbacks = [];
  packages.memberEvent = async (hub, id, event, options) => {
    if (event === 'merged') callbacks.push({ id, options });
    return original(hub, id, event, options);
  };
  try {
    const first = await f.postDone(prs);
    await f.setView(prs[0], 'MERGED', null);
    await f.setView(prs[1], 'MERGED');
    await f.hub.pollMerged();
    let saved = await f.hub.thread('test');
    assert.equal(saved.merge_noticed_url, prs[1].pr_url);
    assert.equal(saved._completion_evidence[`done:${first.id}`].pending, true);
    assert.equal(saved._completion_sweeps?.[`done:${first.id}`], undefined);

    const observed = [{ ...prs[0], head: 'f'.repeat(40) }, prs[1]];
    await f.setView(observed[0], 'MERGED');
    await f.hub.pollMerged();
    saved = await f.hub.thread('test');
    assert.equal(saved._completion_evidence[`done:${first.id}`].conflict, true);
    assert.equal(require('../app/status').isMerged(saved), false);
    assert.equal(saved.cards.some(c => c.kind === 'merged'), false);
    const calls = await fs.readFile(f.log, 'utf8');
    await f.hub.pollMerged();
    assert.equal(await fs.readFile(f.log, 'utf8'), calls);

    const second = await f.postDone(observed, 'Done at the merged head');
    await f.hub.pollMerged();
    saved = await f.hub.thread('test');
    assert.equal(require('../app/status').isMerged(saved), true);
    assert.equal(saved.cards.filter(c => c.kind === 'merged').length, 1);
    assert.deepEqual(callbacks, [{ id: 'test', options: { force: true } }]);

    await f.hub.updateThread('test', t => {
      t.cards.push({ id: 'late-check', kind: 'check', head: second.head, steps: [{ agent: 'matched' }] });
    });
    const merger = require('../app/auto-merge');
    merger.afterCheck(f.hub, 'test', 'late-check');
    await merger.settled(f.hub);
    saved = await f.hub.thread('test');
    assert.equal(saved.auto_merge_attempts, undefined);
    assert.equal(saved.cards.some(c => c.auto_merge), false);
  } finally { packages.memberEvent = original; f.restore(); }
});

test('a previously reported primary PR does not hide a newer completion with an added member', async () => {
  const f = await completionWatchFixture();
  try {
    for (const pr of prs) await f.setView(pr, 'MERGED');
    await f.postDone(prs);
    await f.hub.pollMerged();
    assert.equal((await f.hub.thread('test')).merge_noticed_url, prs[1].pr_url);

    await f.postDone([...prs, f.extra], 'Added a repository');
    await f.hub.pollMerged();
    let saved = await f.hub.thread('test');
    assert.equal(require('../app/status').isMerged(saved), false);
    assert.equal(saved.pr_states[f.extra.pr_url], 'OPEN');
    assert.equal(saved.cards.filter(c => c.kind === 'merged').length, 1);

    await f.setView(f.extra, 'MERGED');
    await f.hub.pollMerged();
    saved = await f.hub.thread('test');
    assert.equal(require('../app/status').isMerged(saved), true);
    assert.deepEqual(saved.cards.filter(c => c.kind === 'merged').map(c => c.prs.length), [2, 3]);
    assert.deepEqual(saved._assistant_notices.map(n => n.text), ['Pull requests merged', 'Lead posted Done', 'Pull requests merged']);
  } finally { f.restore(); }
});


test('partial outage preserves a wrong merged head without contaminating a replacement', async () => {
  const f = await completionWatchFixture();
  try {
    const first = await f.postDone(prs);
    await f.setView(prs[0], 'MERGED', 'f'.repeat(40));
    await f.hub.pollMerged();
    await fs.unlink(path.join(f.dir, 'bin', '1.json'));
    await f.hub.pollMerged();
    let saved = await f.hub.thread('test');
    assert.equal(saved._completion_evidence[`done:${first.id}`].anyMismatch, true);
    assert.equal(saved._completion_evidence[`done:${first.id}`].conflict, false);
    await f.setView(prs[0], 'MERGED', 'f'.repeat(40));
    const replacement = await f.postDone([prs[1], f.extra], 'Different set');
    saved = await f.hub.thread('test');
    assert.equal((saved._completion_pending || []).some(s => s.identity === `done:${first.id}`), false);
    assert.equal(saved._completion_evidence[`done:${replacement.id}`].anyMismatch, false);
    assert.equal(saved._completion_evidence[`done:${replacement.id}`].merged, false);
  } finally { f.restore(); }
});


test('lead start adopts a matching receipt branch and rejects absent or foreign branches', async t => {
  const helpers = require('./helpers/app'); const c = await helpers.setup(); t.after(() => helpers.close(c));
  const hub = new Hub({ stateDir: await makeTemp('branch-receipt-') }); await hub.state.init();
  await fs.copyFile(path.join(c.state, 'machines.json'), path.join(hub.stateDir, 'machines.json'));
  const originalCall = hub.call.bind(hub);
  let receipt;
  hub.call = async (machineName, route, method, body, ...rest) => {
    if (route !== '/v1/sessions' || method !== 'POST') return originalCall(machineName, route, method, body, ...rest);
    return { name: body.name, status: 'ready', worktree: '/tmp/receipt', default_branch: 'main', ...receipt };
  };
  for (const branch of ['named', 'missing', 'foreign']) {
    const current = threads.emptyThread({ project: '/tmp/project', machine: 'hub' });
    receipt = branch === 'named' ? { branch: `wc/readable/${current.id}` } : branch === 'foreign' ? { branch: 'wc/readable/ffffffffffff' } : {};
    await hub.save(current);
    await require('../app/sessions').startSession(hub, current, { role: 'lead', brief: '', tier: 'top' });
    assert.equal((await hub.thread(current.id)).branch, branch === 'named' ? receipt.branch : `wc/${current.id}`);
  }
});

test('deleting a multi-repo project forgets its Linear choice and settles posts before catalog removal', async t => {
  const f = await fixture(), fake = await require('./helpers/linear').startFakeLinear();
  t.after(async () => { await f.hub.linear.close(); await fake.close(); f.restore(); });
  await fs.writeFile(path.join(f.hub.stateDir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
  const settings = require('../app/settings');
  await settings.createMultiRepoProject(f.hub, { id: 'g', name: 'Group', machine: 'hub', primary: 'one', repos });
  const workspace = { id: 'workspace', name: 'Workspace', urlKey: 'example', clientId: 'invented-client', person: { id: 'person', name: 'Person' }, grant: () => fake.grant() };
  fake.identity(workspace.person, workspace); await require('./helpers/linear-service').seedWorkspace(f.hub, workspace, {});
  f.hub.linear.baseUrl = fake.url; await f.hub.linear.init();
  const item = f.hub.linear.items.get('workspace'), project = { machine: 'hub', path: 'multi:g' }, key = settings.projectKey('hub', 'multi:g');
  await f.hub.linear.projects.move(project, { from: null, to: 'workspace', waiting: 0 }); await item.signin.end('expired');
  await item.writes.add(key, { key: 'pending', op: 'createIssue', input: { team_id: 'team', title: 'Pending' } });
  const drop = item.writes.drop.bind(item.writes); let catalogDuringDrop;
  item.writes.drop = async (...args) => { catalogDuringDrop = await settings.getMultiRepoProject(f.hub, 'g'); return drop(...args); };
  assert.equal((await route(f.hub, 'DELETE', 'multi-repo-projects/g')).status, 200);
  assert.equal(catalogDuringDrop.name, 'Group'); assert.equal(await settings.getMultiRepoProject(f.hub, 'g'), null);
  assert.equal(f.hub.linear.projects.entries[key], undefined);
  const post = await item.writes.get(key, 'pending'); assert.equal(post.kind, 'workspace-changed'); assert.equal(post.ok, false);
});
