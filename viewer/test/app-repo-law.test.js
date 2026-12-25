'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir.js');
const settings = require('../app/settings.js');
const { State } = require('../app/state.js');
const routes = require('../app/routes.js');
const sessions = require('../app/sessions.js');
const { setup, close, api, thread } = require('./helpers/app.js');
const put = (c, body) => api(c, '/settings/project-repo-law', { method: 'PUT', body });

test('1: valid path normalization', () => {
  for (const v of [null, undefined, '  ']) assert.deepEqual(settings.normalizeRepoLawPath(v), { ok: true, value: null });
  for (const [raw, value] of [['  AGENTS.md  ', 'AGENTS.md'], ['.\\.\\docs\\LAW.md', 'docs/LAW.md'], ['././a/b', 'a/b']]) assert.deepEqual(settings.normalizeRepoLawPath(raw), { ok: true, value });
});
test('2: invalid paths', () => {
  assert.deepEqual(settings.normalizeRepoLawPath(42), { ok: false, error: 'repo law path must be a string' });
  for (const v of ['./', 'a'.repeat(261), 'a\nb', 'a\tb', 'a\u007fb', '/a', '~a', 'C:foo', 'a/', 'a//b', 'a/./b', 'a/../b']) assert.equal(settings.normalizeRepoLawPath(v).ok, false, v);
});
test('3: normalized mapping and prototype safety', () => {
  for (const raw of [null, [], 3]) assert.deepEqual(settings.normalize({ project_repo_law: raw }).project_repo_law, {});
  const raw = JSON.parse('{"/a/":"old","/a":" ./NEW.md ","/bad":"../bad","/empty":" ","multi:x":"a","multi:x/":"b","__proto__":"safe"}');
  const v = settings.normalize({ project_repo_law: raw });
  assert.deepEqual(v.project_repo_law, JSON.parse('{"/a":"NEW.md","__proto__":"safe"}'));
  assert.equal(settings.projectRepoLawFor(v, '/a/'), 'NEW.md'); assert.equal(settings.projectRepoLawFor(v, '__proto__'), 'safe');
  for (const key of [null, '', 'multi:x', 'constructor']) assert.equal(settings.projectRepoLawFor(v, key), null);
});
test('4 and 5: HTTP settings persistence, clearing and validation', async () => {
  const c = await setup();
  try {
    for (const body of [{}, { project: '' }, { project: 3 }, { project: 'multi:x', path: 'a' }, { project: '/a', path: '../a' }, { project: '/a', path: 2 }]) assert.equal((await put(c, body)).status, 400);
    assert.deepEqual((await put(c, { project: '/a/', path: ' ./RULES.md ' })).body, { project: '/a', path: 'RULES.md', project_repo_law: { '/a': 'RULES.md' } });
    assert.deepEqual((await api(c, '/settings')).body.project_repo_law, { '/a': 'RULES.md' });
    assert.deepEqual((await settings.load({ state: new State(c.state) })).project_repo_law, { '/a': 'RULES.md' });
    for (const value of [null, '']) { assert.deepEqual((await put(c, { project: '/a', path: value })).body.project_repo_law, {}); await put(c, { project: '/a', path: 'a' }); }
  } finally { await close(c); }
});
test('6: notices target live sessions and survive delivery failure', async () => {
  const dir = await makeTemp('repo-law-notice-'); const state = new State(dir);
  const session = (role, live = true) => ({ name: role, role, live });
  const base = { project: '/a', sessions: [session('lead'), session('sub-lead'), session('worker'), session('dead', false)] };
  const ts = [ { ...base, id: 'one' }, { ...base, id: 'multi', project: 'multi:g', multi_repo: { repos: [{ alias: 'a', path: '/a/' }, { alias: 'b', path: '/b' }] } }, ...['archived', 'assistant', 'project_lead'].map(k => ({ ...base, id: k, [k]: true })), { ...base, id: 'other', project: '/other' }, { ...base, id: 'stopped', sessions: [session('lead', false)] } ];
  const sent = [], delivered = [], saved = []; const origEnqueue = sessions.enqueue, origDeliver = sessions.deliver;
  sessions.enqueue = async (_h, t, name, notice) => sent.push([t.id, name, notice]);
  sessions.deliver = async (_h, t, s) => { delivered.push([t.id, s.name]); if (s.name === 'lead') throw Error('offline'); };
  const hub = { state, allThreads: async () => ts, thread: async id => ts.find(t => t.id === id), withThread: async (_id, fn) => fn(), save: async t => saved.push(t.id) };
  try {
    const result = await routes.invokeSettings(hub, 'PUT', '/project-repo-law', { project: '/a/', path: 'LAW.md' }); assert.equal(result.status, 200);
    const one = '[wc:from app] Configured repo law file changed to LAW.md (use only this file, no fallback to CONTRIBUTING.md).';
    const multi = '[wc:from app] Configured repo law file for a (/a) changed to LAW.md (use only this file, no fallback to CONTRIBUTING.md).';
    assert.deepEqual(sent, [['one','lead',one], ['one','sub-lead',one], ['multi','lead',multi], ['multi','sub-lead',multi]]); assert.equal(delivered.length, 4); assert.deepEqual(saved, ['one', 'multi']);
    await routes.invokeSettings(hub, 'PUT', '/project-repo-law', { project: '/a', path: 'LAW.md' }); assert.equal(sent.length, 4);
    await routes.invokeSettings(hub, 'PUT', '/project-repo-law', { project: '/a', path: null }); assert.match(sent[4][2], /default \(CONTRIBUTING.md lookup\)\.$/);
  } finally { sessions.enqueue = origEnqueue; sessions.deliver = origDeliver; }
});
test('7 and 8: role and full prompt inclusion and exclusions', () => {
  const base = settings.defaults(), configured = { ...base, project_repo_law: { '/a': 'RULES.md' } };
  for (const role of ['lead', 'sub-lead', 'worker', 'mapper', 'designer', 'reviewer', 'verifier']) {
    const plain = settings.roleLayers(base, role, '/a').text, text = settings.roleLayers(configured, role, '/a').text;
    assert.equal(text, plain + '\n\nConfigured repo law file for this repository: RULES.md (use only this file, no fallback to CONTRIBUTING.md).');
    assert.match(settings.fullPrompt({ root: '/root' }, configured, role, '/a'), /Configured repo law file for this repository: RULES.md/);
    assert.equal(settings.roleLayers({ ...base, project_repo_law: {} }, role, '/a').text, plain);
  }
  for (const [role, project, extra] of [['researcher','/a',{}], ['lead','/a',{ assistant: true }], ['lead','/a',{ projectLead: true }], ['lead','all',{}]]) assert.equal(settings.roleLayers(configured, role, project, null, null, false, extra).text, settings.roleLayers(base, role, project, null, null, false, extra).text);
});
test('9: multi-repo snapshot and current preview', () => {
  const s = settings.defaults(); s.project_repo_law = { '/a': 'A.md', '/c': 'C.md' }; s.multi_repo_projects = [{ id: 'g', repos: [{ alias: 'current', path: '/c' }, { alias: 'none', path: '/b' }] }];
  const snapshot = { repos: [{ alias: 'old', path: '/a/' }, { alias: 'none', path: '/b' }] };
  const text = settings.roleLayers(s, 'worker', 'multi:g', null, null, false, { multiRepo: snapshot }).text;
  assert.match(text, /- old: A.md/); assert.doesNotMatch(text, /current|none:|C.md/);
  const preview = settings.fullPrompt({ root: '/r' }, s, 'worker', 'multi:g'); assert.match(preview, /- current: C.md/); assert.doesNotMatch(preview, /- old:|none:/);
});
test('10: startSession sends single and saved multi-repo laws to machine', async () => {
  const c = await setup();
  try {
    await put(c, { project: '/tmp/project', path: 'ONE.md' }); await put(c, { project: '/old', path: 'OLD.md' }); await put(c, { project: '/new', path: 'NEW.md' });
    const made = await thread(c); assert.match(c.machine.sessions.get(made.sessions[0].name).role_layers, /ONE.md/);
    const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
    await settings.update(hub, s => { s.multi_repo_projects = [{ id: 'g', repos: [{ alias: 'new', path: '/new' }, { alias: 'b', path: '/b' }] }]; });
    const t = await hub.thread(made.id); t.project = 'multi:g'; t.multi_repo = { id: 'g', primary: 'old', repos: [{ alias: 'old', path: '/old' }, { alias: 'b', path: '/b' }] }; await hub.save(t);
    const started = await hub.withThread(t.id, async () => sessions.startSession(hub, await hub.thread(t.id), { role: 'reviewer', started_by: made.sessions[0].name, attempt_id: 'law-test' }));
    const layers = c.machine.sessions.get(started.name).role_layers; assert.match(layers, /- old: OLD.md/); assert.doesNotMatch(layers, /NEW.md/);
  } finally { await close(c); }
});
test('11: size limit considers configured single and multi projects', () => {
  const s = settings.defaults(); s.style.text = 'x'.repeat(11900); s.project_repo_law = { '/a': 'a'.repeat(200) };
  assert.throws(() => settings.assertFits(s), /12000/);
  s.project_repo_law = Object.fromEntries(Array.from({ length: 70 }, (_, i) => [`/p${i}`, 'a'.repeat(200)]));
  s.style.text = ''; s.multi_repo_projects = [{ id: 'g', repos: Object.keys(s.project_repo_law).map((p, i) => ({ alias: `p${i}`, path: p })) }];
  assert.throws(() => settings.assertFits(s), /12000/);
});

test('project base setting saves by normalized member path without notices', async () => {
  const Module = require('node:module');
  const filename = path.resolve(__dirname, '../../machine/lib/branches.js');
  const resolve = Module._resolveFilename, old = require.cache[filename];
  Module._resolveFilename = function(request, ...args) { return request === '../../machine/lib/branches.js' ? filename : resolve.call(this, request, ...args); };
  require.cache[filename] = { id: filename, filename, loaded: true, exports: { hiddenPrefix: name => name.startsWith('wc/') ? 'wc/' : null } };
  const state = new State(await makeTemp('base-setting-'));
  const hub = { state, allThreads: async () => { throw Error('unexpected notice'); } };
  try {
    const putBase = body => routes.invokeSettings(hub, 'PUT', '/project-base-branch', body);
    assert.equal((await putBase({ project: '/a/', branch: 'dev' })).status, 200);
    const loaded = await settings.load(hub);
    assert.equal(settings.projectBaseBranchFor(loaded, '/a'), 'dev');
    assert.deepEqual(loaded.project_base_branch, { '/a': 'dev' });
    for (const branch of ['wc/test', 'bad..name', 'bad name']) await assert.rejects(putBase({ project: '/a', branch }), { status: 400 });
    assert.deepEqual((await putBase({ project: '/a', branch: null })).body.project_base_branch, {});
  } finally { Module._resolveFilename = resolve; if (old) require.cache[filename] = old; else delete require.cache[filename]; }
});
