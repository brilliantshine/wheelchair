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

test('removal synchronously invalidates only consultations for its canonical project', async () => {
  const f = fixture();
  const results = [];
  f.hub.consultations = new Map();
  for (const [id, canonical, project] of [['match', 'hub', '/a/'], ['other', 'remote', '/a']]) {
    f.hub.consultations.set(id, { id, canonical, target: { project }, resolve: value => results.push([id, value]) });
  }
  f.hub.allThreads = async () => {
    assert.deepEqual(results, [['match', { status: 'unavailable' }]]);
    assert.equal(f.hub.consultations.has('other'), true);
    throw new Error('read failed');
  };
  await assert.rejects(removeProject(f.hub, { machine: 'host', path: '/a' }), /read failed/);
  assert.equal(f.hub.removingProjects.size, 0);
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

const fs = require('node:fs/promises');
const path = require('node:path');
const { api, close, setup, thread } = require('./helpers/app.js');
const { startMachine } = require('./helpers/app-machine.js');
const { Hub } = require('../app/hub.js');
const leads = require('../app/project-lead.js');
const threadsApi = require('../app/threads.js');
const sessionsApi = require('../app/sessions.js');
const post = (c, route, body) => api(c, route, { method: 'POST', body });
const read = async (c, name) => JSON.parse(await fs.readFile(path.join(c.state, name), 'utf8'));
const write = (c, name, value) => fs.writeFile(path.join(c.state, name), JSON.stringify(value));
const handoff = Buffer.from(JSON.stringify({ format:'wheelchair-handoff', version:1, exported_at:'2026-01-01T00:00:00Z', thread:{id:'0123456789ab',title:'Title',slug:'title'}, repository:'github.com/a/b', branch:'wc/0123456789ab', head:'a'.repeat(40), stage:'approved', history:[] }));

test('HTTP removal validates, checks freshness, archives and preserves project data', async (t) => {
  const c = await setup(); t.after(() => close(c));
  const active = await thread(c, { project:'/srv/a' });
  const old = await thread(c, { project:'/srv/a' });
  assert.equal((await post(c, `/threads/${old.id}/archive`, {})).status, 200);
  await post(c, '/settings/saved-dirs', {name:'a', machine:'hub', path:'/srv/a'});
  await api(c, '/settings/project-verification', {method:'PUT',body:{project:'/srv/a',verification:'quick'}});
  await post(c, '/settings/templates', {name:'scope',role:'worker',scope:'/srv/a',text:'x',switches:{packages:'ask',unsettled:'decide'}});
  const projects = await read(c,'projects.json');
  const before = await api(c,'/settings');
  for (const body of [{}, {path:'/srv/a',machine:3}, {path:'/srv/a',expected_active_thread_ids:[1]}, {path:'/srv/a',expected_live_sessions:-1}]) assert.equal((await post(c,'/projects/remove',body)).status,400);
  for (const body of [{expected_active_thread_ids:[]}, {expected_active_thread_ids:[active.id],expected_live_sessions:0}]) {
    assert.equal((await post(c,'/projects/remove',{path:'/srv/a',...body})).status,409);
    assert.equal((await read(c,`threads/${active.id}.json`)).archived,false);
    assert.deepEqual((await api(c,'/settings')).body.disconnected_projects,[]);
  }
  const removed = await post(c,'/projects/remove',{path:'/srv/a/',expected_active_thread_ids:[active.id],expected_live_sessions:1});
  assert.equal(removed.status,200,JSON.stringify(removed.body));
  assert.equal((await read(c,`threads/${active.id}.json`)).archived,true);
  assert.equal((await read(c,`threads/${old.id}.json`)).archived,true);
  assert.deepEqual(await read(c,'projects.json'),projects);
  const after = (await api(c,'/settings')).body;
  assert.deepEqual(after.disconnected_projects,[{machine:'hub',path:'/srv/a'}]);
  assert.deepEqual(after.saved_dirs,[]);
  assert.deepEqual(after.project_verification,before.body.project_verification);
  assert.deepEqual(after.templates.map(x => x.id),before.body.templates.map(x => x.id));
});

test('HTTP filtering and saved directory reconnect are scoped to a machine', async (t) => {
  const c = await setup(); const other = await startMachine(); t.after(async () => { await close(c); await other.stop(); });
  await write(c,'machines.json',{hub:{name:'hub',address:'127.0.0.1',port:c.machine.port,secret:c.machine.secret},other:{name:'other',address:'127.0.0.1',port:other.port,secret:other.secret}});
  await thread(c,{project:'/srv/a'}); await thread(c,{project:'/srv/a',machine:'other'});
  await api(c,'/settings/preferences',{method:'PUT',body:{default_project_folder:'/srv'}});
  c.machine.projects = {found:[{name:'a',path:'/srv/a'}]}; other.projects = {found:[{name:'a',path:'/srv/a'}]};
  assert.equal((await post(c,'/projects/remove',{path:'/srv/a'})).status,200);
  let local = (await api(c,'/new-thread')).body, remote = (await api(c,'/new-thread?machine=other')).body;
  assert.deepEqual(local.found,[]); assert.deepEqual(local.previous,[]);
  assert.equal(remote.found.length,1); assert.deepEqual(remote.previous,['/srv/a']);
  assert.equal((await post(c,'/threads',{project:'/srv/a',machine:'hub',stub:true,message:'x'})).status,409);
  assert.equal((await post(c,'/settings/saved-dirs',{name:'a',path:'/srv/a',machine:'hub'})).status,201);
  local = (await api(c,'/new-thread')).body;
  assert.equal(local.found.length,1); assert.deepEqual(local.previous,['/srv/a']);
  assert.equal((await post(c,'/threads',{project:'/srv/a',machine:'hub',stub:true,message:'x'})).status,201);
});

test('real Hub admission gates and existing lead return updated state', async (t) => {
  const c = await setup(); t.after(() => close(c));
  const hub = new Hub({stateDir:c.state}); await hub.state.init();
  const ordinary = threadsApi.emptyThread({machine:'hub',project:'/srv/a'}); await hub.save(ordinary);
  const lead = {...threadsApi.emptyThread({machine:'hub',project:'/srv/a'}),project_lead:true,stop_pending:true}; await hub.save(lead);
  await settings.update(hub, v => {v.project_leads='on';});
  assert.equal((await leads.ensure(hub,{machine:'hub',path:'/srv/a'})).stop_pending,undefined);
  for (const mode of ['disconnected','removing']) {
    await settings.update(hub, v => {v.disconnected_projects = mode === 'disconnected' ? [{machine:'hub',path:'/srv/a'}] : [];});
    if (mode === 'removing') hub.removingProjects.add(settings.projectKey('hub','/srv/a'));
    const actions = [
      () => threadsApi.createThread(hub,{machine:'hub',project:'/srv/a',stub:true,message:'x'}),
      () => threadsApi.createStub(hub,ordinary,{title:'x',summary:'x'}),
      () => threadsApi.restartLead(hub,ordinary.id),
      () => sessionsApi.startSession(hub,ordinary,{role:'lead'}),
      () => require('../app/handoff-import.js').importHandoff(hub,handoff,'hub','/srv/a'),
      () => require('../app/handoff-ops.js').undo(hub,ordinary.id),
      () => leads.guard(hub,lead),
    ];
    for (const action of actions) await assert.rejects(action,{status:409});
    await assert.rejects(leads.ensure(hub,{machine:'hub',path:'/srv/a'}),{status:mode === 'disconnected' ? 404 : 409});
  }
});

test('settings admission accepts minimal state and HTTP normalizes disconnected projects', async (t) => {
  await assert.rejects(settings.projectAdmission({state:{settings:async () => ({disconnected_projects:[{machine:'hub',path:'/a'}]})}},'hub','/a'),{status:409});
  await settings.projectAdmission({state:{readJson:async () => {}}},'hub','/a');
  const c = await setup(); t.after(() => close(c));
  await write(c,'settings.json',{disconnected_projects:[{machine:'hub',path:'/a/'},{machine:'hub',path:'/a'},null]});
  assert.deepEqual((await api(c,'/settings')).body.disconnected_projects,[{machine:'hub',path:'/a'}]);
});

test('removal stops every matching lead and retries pending stops after reconnect', async (t) => {
  const c = await setup(); t.after(() => close(c));
  await thread(c,{project:'/srv/a'});
  await api(c,'/settings/preferences',{method:'PUT',body:{project_leads:'on'}});
  const id = (await post(c,'/project-leads',{machine:'hub',path:'/srv/a'})).body.thread;
  assert.equal((await post(c,`/threads/${id}/restart`,{})).status,201);
  const first = await read(c,`threads/${id}.json`);
  const secondId = 'abcdef123456';
  const second = {...first,id:secondId,project:'/srv/a/',sessions:[]};
  await write(c,`threads/${secondId}.json`,second);
  assert.equal((await post(c,`/threads/${secondId}/restart`,{})).status,201);
  c.machine.stopOk = false;
  assert.equal((await post(c,'/projects/remove',{path:'/srv/a'})).status,200);
  const hub = new Hub({stateDir:c.state}); await hub.state.init();
  for (const leadId of [id,secondId]) assert.equal((await hub.thread(leadId)).stop_pending,true);
  await leads.change(hub,true);
  for (const leadId of [id,secondId]) assert.equal((await hub.thread(leadId)).stop_pending,true);
  c.machine.stopOk = true; leads.machineSeen(hub,'hub');
  for (let i=0; i<100 && hub.projectLeadRetries?.size; i++) await new Promise(resolve => setTimeout(resolve,20));
  for (const leadId of [id,secondId]) {
    const current = await hub.thread(leadId);
    assert.equal(current.stop_pending,undefined); assert.equal(current.sessions.some(s => s.live),false);
  }
});

test('real Hub removal lock and archive failures leave settings intact', async (t) => {
  const c = await setup(); t.after(() => close(c));
  const active = await thread(c,{project:'/srv/a'});
  await post(c,'/settings/saved-dirs',{name:'a',path:'/srv/a',machine:'hub'});
  const hub = new Hub({stateDir:c.state}); await hub.state.init();
  hub.removingProjects.add(settings.projectKey('hub','/srv/a'));
  await assert.rejects(removeProject(hub,{path:'/srv/a'}),{status:409});
  hub.removingProjects.clear();
  c.machine.archiveKept = [{reason:'rebase in progress'}];
  const conflict = await post(c,'/projects/remove',{path:'/srv/a'});
  assert.equal(conflict.status,409,JSON.stringify(conflict.body));
  let prefs = (await api(c,'/settings')).body;
  assert.equal(prefs.saved_dirs.length,1); assert.deepEqual(prefs.disconnected_projects,[]);
  assert.equal((await read(c,`threads/${active.id}.json`)).archived,false);
  await c.machine.stop();
  const offline = await post(c,'/projects/remove',{path:'/srv/a'});
  assert.equal(offline.status,502,JSON.stringify(offline.body));
  prefs = (await api(c,'/settings')).body;
  assert.equal(prefs.saved_dirs.length,1); assert.deepEqual(prefs.disconnected_projects,[]);
});

test('HTTP removal reports an unregistered machine and leaves settings untouched', async (t) => {
  const c = await setup(); t.after(() => close(c));
  const active = await thread(c,{project:'/srv/a'});
  const record = await read(c,`threads/${active.id}.json`);
  record.machine = 'removed-machine';
  await write(c,`threads/${active.id}.json`,record);
  const prefs = await read(c,'settings.json');
  prefs.saved_dirs = [{name:'a',machine:'removed-machine',path:'/srv/a'}];
  prefs.disconnected_projects = [{machine:'hub',path:'/other'}];
  await write(c,'settings.json',prefs);
  const before = (await api(c,'/settings')).body;
  const result = await post(c,'/projects/remove',{machine:'removed-machine',path:'/srv/a'});
  assert.equal(result.status,502,JSON.stringify(result.body));
  assert.equal(result.body.error,'The machine must be reachable to archive active threads before disconnecting.');
  assert.match(result.body.failed[0].reason,/unknown machine: removed-machine/i);
  const after = (await api(c,'/settings')).body;
  assert.deepEqual(after.saved_dirs,before.saved_dirs);
  assert.deepEqual(after.disconnected_projects,before.disconnected_projects);
  assert.equal((await read(c,`threads/${active.id}.json`)).archived,false);
});
