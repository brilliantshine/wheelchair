'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { makeTemp } = require('../../test-support/run-dir.js');
const { State } = require('../app/state.js');
const settings = require('../app/settings.js');
const { api, setup, close, thread, machinePost } = require('./helpers/app.js');
const put = (c, body) => api(c, '/settings/project-pr-ci-wait', { method: 'PUT', body });

test('1: normalize maps and safely preserve prototype keys', () => {
  const raw = JSON.parse('{"/a/":"wait","/a":"no-wait","/b/":"wait","auto":"auto","bad":"bad","":"wait","__proto__":"wait","constructor":"no-wait","toString":"wait"}');
  const seen = JSON.parse('{"/a/":true,"multi:g":true,"bad":1,"__proto__":true,"constructor":true,"toString":true}');
  const v = settings.normalize({ project_pr_ci_wait: raw, project_ci_seen: seen });
  assert.deepEqual(v.project_pr_ci_wait, JSON.parse('{"/a":"no-wait","/b":"wait","__proto__":"wait","constructor":"no-wait","toString":"wait"}'));
  assert.deepEqual(v.project_ci_seen, JSON.parse('{"/a":true,"__proto__":true,"constructor":true,"toString":true}'));
  for (const bad of [[], new Date(), Object.create({ inherited: 'wait' })]) {
    const n = settings.normalize({ project_pr_ci_wait: bad, project_ci_seen: bad });
    assert.deepEqual(n.project_pr_ci_wait, {}); assert.deepEqual(n.project_ci_seen, {});
  }
  assert.equal({}.polluted, undefined);
});

test('2: lookups normalize paths and only read own properties', () => {
  const v = settings.normalize({ project_pr_ci_wait: { '/a/': 'wait', 'multi:g': 'no-wait' }, project_ci_seen: { '/a/': true } });
  assert.deepEqual(settings.PR_CI_WAIT_MODES, ['auto', 'wait', 'no-wait']);
  assert.equal(settings.projectPrCiWaitFor(v, '/a///'), 'wait'); assert.equal(settings.projectPrCiWaitFor(v, 'multi:g'), 'no-wait');
  assert.equal(settings.projectPrCiWaitFor(v, 'constructor'), 'auto'); assert.equal(settings.projectPrCiWaitFor(null, '/a'), 'auto');
  assert.equal(settings.projectCiSeenFor(v, '/a/'), true); assert.equal(settings.projectCiSeenFor(v, 'multi:g'), false);
  for (const key of ['__proto__', 'constructor', 'toString']) assert.equal(settings.projectCiSeenFor(v, key), false);
});

test('3: record persists normalized observations and avoids no-op writes', async () => {
  const dir = await makeTemp('ci-seen-'); let revision = 0;
  const hub = { state: new State(dir), bumpSettingsRevision: () => revision++ };
  await settings.recordProjectCiSeen(hub, ['/a/', '/a', '/b//', 'multi:g', '', null]);
  const file = path.join(dir, 'settings.json'); const before = await fs.stat(file); const text = await fs.readFile(file, 'utf8');
  assert.deepEqual(JSON.parse(text).project_ci_seen, { '/a': true, '/b': true }); assert.equal(revision, 1);
  await settings.recordProjectCiSeen(hub, ['/a//', '/b/', 'multi:g', '']);
  const after = await fs.stat(file); assert.equal(after.ino, before.ino); assert.equal(after.mtimeMs, before.mtimeMs); assert.equal(await fs.readFile(file, 'utf8'), text); assert.equal(revision, 1);
});

test('4–6: settings route and single and multi session delivery', async () => {
  const c = await setup();
  try {
    for (const body of [{}, { project: '', mode: 'wait' }, { project: 4, mode: 'wait' }, { project: '/p', mode: 'bad' }]) assert.equal((await put(c, body)).status, 400);
    assert.deepEqual((await put(c, { project: '/tmp/project/', mode: 'wait' })).body, { project: '/tmp/project', mode: 'wait', project_pr_ci_wait: { '/tmp/project': 'wait' } });
    await put(c, { project: 'multi:g', mode: 'no-wait' });
    const file = path.join(c.state, 'settings.json'); const saved = JSON.parse(await fs.readFile(file)); saved.project_ci_seen = { '/tmp/project': true, '/a': true, '/z': true }; await fs.writeFile(file, JSON.stringify(saved));
    const described = (await api(c, '/settings')).body; assert.deepEqual(described.project_ci_seen, saved.project_ci_seen); assert.equal(described.project_pr_ci_wait['multi:g'], 'no-wait');
    const made = await thread(c); let result = await machinePost(c, '/machine/session', { action: 'list', calling_session: made.sessions[0].name });
    assert.equal(result.status, 200); assert.deepEqual(result.body.pr_ci_wait, { mode: 'wait', ci_seen: true });
    const threadFile = path.join(c.state, 'threads', `${made.id}.json`); const record = JSON.parse(await fs.readFile(threadFile));
    record.project = 'multi:g'; record.multi_repo = { id: 'g', repos: [{ path: '/z/', alias: 'z' }, { path: '/missing', alias: 'm' }, { path: '/a/', alias: 'a' }] }; await fs.writeFile(threadFile, JSON.stringify(record));
    result = await machinePost(c, '/machine/session', { action: 'list', calling_session: made.sessions[0].name });
    assert.equal(result.status, 200); assert.deepEqual(result.body.pr_ci_wait, { mode: 'no-wait', ci_seen_repos: ['a', 'z'] });
    assert.deepEqual((await put(c, { project: '/tmp/project///', mode: 'auto' })).body.project_pr_ci_wait, { 'multi:g': 'no-wait' });
  } finally { await close(c); }
});

test('7: wc session list includes compact PR wait data', async () => {
  const server = http.createServer(async (req, res) => { for await (const _ of req); res.end(JSON.stringify({ sessions: [], review_families: 'both', verification: 'skip', pr_ci_wait: { mode: 'wait', ci_seen: true } })); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const output = await new Promise((resolve, reject) => {
      const child = spawn(process.execPath, [path.resolve(__dirname, '../app/wc.js'), 'session', 'list'], { env: { ...process.env, WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: 'test' } });
      let text = ''; child.stdout.on('data', chunk => { text += chunk; }); child.on('error', reject); child.on('close', code => code ? reject(new Error(`exit ${code}`)) : resolve(JSON.parse(text)));
    });
    assert.deepEqual(output, { sessions: [], review_families: 'both', verification: 'skip', pr_ci_wait: { mode: 'wait', ci_seen: true } });
  } finally { await new Promise(resolve => server.close(resolve)); }
});

const { Hub } = require('../app/hub.js');
const threads = require('../app/threads.js');
const multi = require('../app/multi-repo.js');
const ciHead = 'a'.repeat(40);
const ciCheck = { __typename: 'CheckRun', name: 'build', status: 'IN_PROGRESS' };
const ciUrl = 'https://github.com/o/one/pull/1';
const ciView = { state: 'OPEN', mergeStateStatus: 'CLEAN', headRefName: 'wc/test', baseRefName: 'main', headRefOid: ciHead, statusCheckRollup: [ciCheck] };
const ciRepos = [{ alias: 'one', path: '/one', default_branch: 'main', origin_slug: 'o/one' }, { alias: 'two', path: '/two', default_branch: 'main', origin_slug: 'o/two' }];
const ciPrs = [{ repo: 'one', pr_url: ciUrl, head: ciHead }, { repo: 'two', pr_url: 'https://github.com/o/two/pull/2', head: ciHead }];
async function ciFixture(script, isMulti = false) {
  const dir = await makeTemp('ci-observe-'), bin = path.join(dir, 'bin'); await fs.mkdir(bin);
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  const old = process.env.PATH; process.env.PATH = `${bin}:${old}`;
  const hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: '' }); await hub.state.init();
  const t = { ...threads.emptyThread({ project: isMulti ? 'multi:g' : '/one', machine: 'hub' }), id: 'test', branch: 'wc/test', default_branch: 'main', worktree: '/w', sessions: [{ name: 'lead', role: 'lead', live: true, queue: [] }] };
  if (isMulti) t.multi_repo = { id: 'g', primary: 'one', repos: ciRepos };
  await hub.save(t); hub.call = async () => ({ changed: ['one', 'two'] });
  return { hub, t, restore: () => { process.env.PATH = old; } };
}
const ciPayload = { thread_id: 'test', session: 'lead', kind: 'done', title: 'Done', can_do: ['works'], left_as_is: [], pr_url: ciUrl, head: ciHead };
const ciSeen = async f => (await settings.load(f.hub)).project_ci_seen;

test('S2 case 4: refused single PR teaches CI', async () => {
  const f = await ciFixture(`printf '%s' '${JSON.stringify(ciView)}'`);
  try { await assert.rejects(f.hub.acceptCard(ciPayload), /checks not passed/); assert.deepEqual(await ciSeen(f), { '/one': true }); } finally { f.restore(); }
});
test('S2 case 5: identity mismatch does not teach CI', async () => {
  for (const change of [{ headRefName: 'wrong' }, { baseRefName: 'wrong' }, { headRefOid: 'b'.repeat(40) }]) {
    const f = await ciFixture(`printf '%s' '${JSON.stringify({ ...ciView, ...change })}'`);
    try { await assert.rejects(f.hub.acceptCard(ciPayload), { status: 422 }); assert.deepEqual(await ciSeen(f), {}); } finally { f.restore(); }
  }
});
test('S2 case 6: refused multi PR teaches only members with checks', async () => {
  const f = await ciFixture(`case "$3" in */1) printf '%s' '${JSON.stringify(ciView)}';; *) printf '%s' '${JSON.stringify({ ...ciView, statusCheckRollup: [] })}';; esac`, true);
  try { const { pr_url, head, ...payload } = ciPayload; await assert.rejects(f.hub.acceptCard({ ...payload, prs: ciPrs }), /checks not passed/); assert.deepEqual(await ciSeen(f), { '/one': true }); } finally { f.restore(); }
});
test('S2 case 7: polling open single PR teaches CI with auto merge off', async () => {
  const f = await ciFixture(`printf '%s' '${JSON.stringify(ciView)}'`);
  try { f.t.cards.push({ ...ciPayload, kind: 'done' }); await f.hub.save(f.t); await f.hub.pollMerged(); assert.deepEqual(await ciSeen(f), { '/one': true }); assert.equal((await f.hub.thread('test')).merge_noticed_url, undefined); } finally { f.restore(); }
});
test('S2 case 8: polling records successful sibling despite lookup failure', async () => {
  const f = await ciFixture(`case "$3" in */1) printf '%s' '${JSON.stringify(ciView)}';; *) exit 1;; esac`, true);
  try { f.t.cards.push({ kind: 'done', prs: ciPrs, head: multi.compositeDoneHead(ciPrs) }); await f.hub.save(f.t); await f.hub.pollMerged(); assert.deepEqual(await ciSeen(f), { '/one': true }); const fresh = await f.hub.thread('test'); assert.equal(fresh.merge_noticed_url, undefined); assert.equal(fresh.pr_states, undefined); } finally { f.restore(); }
});
