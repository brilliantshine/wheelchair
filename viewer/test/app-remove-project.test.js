'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const settings = require('../app/settings.js');
const { removeProject } = require('../app/routes.js');

function fixture() {
  let value = settings.defaults();
  const local = { name: 'host' }, remote = { name: 'remote' };
  const machines = { host: local, remote };
  const threads = [];
  const hub = { removingProjects: new Set(), state: {
    machines: async () => machines,
    resolveMachine: async (registry, name) => registry[name === 'hub' ? 'host' : name],
    settingsPath: 'settings', settings: async () => value,
    updateSettings: async (fn) => (value = await fn(value)),
  }, withProject: async (_key, fn) => fn(), withThread: async (_id, fn) => fn(),
  allThreads: async () => threads, thread: async (id) => threads.find((t) => t.id === id),
  threadSnapshot: async (id) => threads.find((t) => t.id === id),
  archive: async (id) => { threads.find((t) => t.id === id).archived = true; return {}; },
  save: async () => {}, };
  return { hub, threads, get value() { return value; } };
}

test('canonical identity and normalized disconnected settings', async () => {
  const { hub } = fixture();
  assert.equal(await settings.canonicalMachine(hub, 'host'), 'hub');
  assert.equal(await settings.canonicalMachine(hub, 'remote'), 'remote');
  assert.equal(await settings.canonicalMachine({}, ' host '), 'host');
  const value = settings.normalize({ disconnected_projects: [{ machine: ' hub ', path: '/a///' }, { machine: 'hub', path: '/a' }, { machine: '', path: '/a' }, null] });
  assert.deepEqual(value.disconnected_projects, [{ machine: 'hub', path: '/a' }]);
  assert.equal(settings.isDisconnected(value, 'remote', '/a'), false);
});

test('removal validates and checks freshness without changing state', async () => {
  const f = fixture();
  for (const body of [{}, {path:'/a', machine:2}, {path:'/a', expected_active_thread_ids:[1]}, {path:'/a', expected_live_sessions:-1}]) await assert.rejects(removeProject(f.hub, body), { status: 400 });
  f.threads.push({id:'a', machine:'host', project:'/a/', sessions:[{live:true}], archived:false});
  const result = await removeProject(f.hub, {path:'/a', expected_active_thread_ids:[], expected_live_sessions:1});
  assert.equal(result.status, 409); assert.deepEqual(result.body.active_thread_ids, ['a']);
  assert.equal(f.threads[0].archived, false);
});

test('removal archives matching threads and preserves other machines', async () => {
  const f = fixture();
  f.value.saved_dirs.push({name:'a', machine:'host', path:'/a/'}, {name:'b', machine:'remote', path:'/a'});
  f.threads.push({id:'a', machine:'host', project:'/a', sessions:[], archived:false}, {id:'b', machine:'remote', project:'/a', sessions:[], archived:false});
  const result = await removeProject(f.hub, {machine:'host', path:'/a/'});
  assert.deepEqual(result.body, {ok:true, machine:'hub', path:'/a', archived:1});
  assert.deepEqual(f.value.disconnected_projects, [{machine:'hub',path:'/a'}]);
  assert.deepEqual(f.value.saved_dirs.map((x) => x.name), ['b']);
  assert.equal(f.threads[1].archived, false);
  assert.equal((await removeProject(f.hub, {path:'/a'})).body.archived, 0);
  await assert.rejects(settings.projectAdmission(f.hub, 'host', '/a'), {status:409});
});

test('archive failures leave settings untouched', async () => {
  const f = fixture(); f.value.saved_dirs.push({name:'a', machine:'hub', path:'/a'});
  f.threads.push({id:'a', machine:'hub', project:'/a', sessions:[], archived:false});
  f.hub.archive = async () => { throw Object.assign(new Error('offline'), {status:502}); };
  const result = await removeProject(f.hub, {path:'/a'});
  assert.equal(result.status, 502); assert.equal(f.value.saved_dirs.length, 1); assert.deepEqual(f.value.disconnected_projects, []);
});

test('live count excludes hidden leads and includes them when enabled', async () => {
  const f = fixture();
  f.threads.push({id:'lead', project_lead:true, machine:'hub', project:'/a', sessions:[{live:true}], stop_pending:true});
  const mismatch = await removeProject(f.hub, {path:'/a', expected_live_sessions:1});
  assert.equal(mismatch.status, 409); assert.equal(mismatch.body.live_sessions, 0);
  f.value.project_leads = 'on';
  assert.equal((await removeProject(f.hub, {path:'/a', expected_live_sessions:0})).body.live_sessions, 1);
});

test('pending and rebase archives report conflicts without disconnecting', async () => {
  for (const [archive, reason] of [[{pending:true}, 'waiting for a session to stop'], [{kept:[{reason:'rebase in progress'}]}, 'rebase in progress'], [{uploads_removed:false}, 'could not remove uploads']]) {
    const f = fixture(); f.threads.push({id:'a',machine:'hub',project:'/a',sessions:[],archived:false});
    f.hub.archive = async () => archive;
    const result = await removeProject(f.hub, {path:'/a'});
    assert.equal(result.status, 409); assert.equal(result.body.failed[0].reason, reason); assert.deepEqual(f.value.disconnected_projects, []);
  }
});

test('in-flight removal and disconnected project gates refuse admission', async () => {
  const f = fixture();
  f.hub.removingProjects.add(settings.projectKey('hub', '/a'));
  await assert.rejects(settings.projectAdmission(f.hub, 'host', '/a/'), {status:409, message:'This project is being removed'});
  f.hub.removingProjects.clear(); f.value.disconnected_projects.push({machine:'hub',path:'/a'});
  await assert.rejects(settings.projectAdmission(f.hub, 'host', '/a/'), {status:409, message:'This project is disconnected; add its folder again to reconnect it'});
  await settings.projectAdmission(f.hub, 'remote', '/a');
});

test('assistant visibility hides only disconnected project leads', async () => {
  const f = fixture(); f.value.project_leads = 'on'; f.value.disconnected_projects.push({machine:'hub',path:'/a'});
  const items = [{id:'a', project_lead:true, machine:'host', project:'/a/'}, {id:'b', project_lead:true, machine:'remote', project:'/a'}, {id:'c', machine:'hub', project:'/a'}];
  assert.deepEqual((await require('../app/assistant.js').visible(f.hub, items)).map((t) => t.id), ['b','c']);
});
