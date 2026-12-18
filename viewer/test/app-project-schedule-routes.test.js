'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { setup, close, api } = require('./helpers/app.js');
const { makeDir } = require('./helpers/server.js');
const { Hub } = require('../app/hub.js');
const routes = require('../app/routes.js');
const schedules = require('../app/project-schedule.js');
const follow = require('../app/project-follow.js');

async function route(hub, method, url, body) {
  let status = 200, result;
  const response = { getHeader() {}, setHeader() {}, writeHead(n) { status = n; }, end(raw) { result = raw ? JSON.parse(raw) : null; } };
  const request = { method, url, headers: {'content-type':'application/json'}, async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)); } };
  try { await routes.handle(hub, request, response, new URL('http://localhost/wheelchair/api' + url), false); }
  catch (e) { return {status:e.status || 500, body:{error:e.message}}; }
  return {status, body:result};
}
async function fixture(t) {
  const c = await setup(); t.after(() => close(c));
  await api(c, '/settings/preferences', {method:'PUT', body:{project_leads:'on'}});
  const ordinary = await api(c, '/threads', {method:'POST',body:{project:'/tmp/schedule-route',cli:'codex',message:'A'}});
  const lead = await api(c, '/project-leads', {method:'POST',body:{machine:'hub',path:'/tmp/schedule-route'}});
  assert.equal(lead.status,200);
  const stateDir = await makeDir('schedule-route-hub-');
  await fs.cp(c.state, stateDir, {recursive:true});
  const hub = new Hub({stateDir}); await hub.init(); hub.now = () => Date.parse('2026-12-15T12:00:00Z'); t.after(()=>hub.close());
  const made = await schedules.create(hub, lead.body.thread, {title:'Old title', instruction:'Old instruction', days:[1,2,3,4,5], date:'2026-12-15',time:'09:00',zone:'America/New_York',threads:[]});
  return {c,hub,id:lead.body.thread,ordinary:ordinary.body.id,row:made.schedule};
}
test('GET shape, PATCH title, stale revision, unknown fields and cancel reconfirmation', async t => {
  const {hub,id,ordinary,row} = await fixture(t); const base = `/threads/${id}/project-lead-schedules`, sid = row.schedule_id;
  let res = await route(hub,'GET',base); assert.equal(res.status,200); assert.equal(res.body.schedules.length,1); assert.equal(res.body.schedules[0].title,'Old title'); assert.equal(res.body.schedules[0].state,'scheduled'); assert.deepEqual(res.body.schedules[0].threads,[]); assert.ok(res.body.zone);
  res = await route(hub,'PATCH',`${base}/${sid}`,{revision:row.revision,instruction:'\n  \nNew first line\nsecond'}); assert.equal(res.status,200,JSON.stringify(res.body)); assert.equal(res.body.schedule.title,'New first line'); assert.equal(res.body.schedule.next_at,row.next_at);
  const current = res.body.schedule;
  res = await route(hub,'PATCH',`${base}/${sid}`,{revision:row.revision,instruction:'Stale'}); assert.equal(res.status,409); assert.equal(res.body.schedule.revision,current.revision); assert.equal(res.body.schedule.title,'New first line');
  res = await route(hub,'PATCH',`${base}/${sid}`,{revision:current.revision,zone:'UTC'}); assert.equal(res.status,400);
  await hub.withThread(id,async()=>{const dest=await hub.thread(id); dest._project_delegations={d:{delegation_id:'d',thread_id:ordinary,status:'active',schedule_id:sid}}; follow.authorizeFollowWrite(dest); await hub.save(dest);});
  res = await route(hub,'POST',`${base}/${sid}/cancel`,{handoffs:[]}); assert.equal(res.status,409); assert.deepEqual(res.body.handoffs.map(h=>h.delegation_id),['d']);
  res = await route(hub,'POST',`${base}/${sid}/cancel`,{handoffs:['d']}); assert.equal(res.status,200); assert.equal(res.body.stopped_handoffs.length,1);
  res = await route(hub,'POST',`${base}/${sid}/cancel`,{handoffs:[]}); assert.equal(res.status,200); assert.equal(res.body.already_cancelled,true);
  assert.deepEqual((await route(hub,'GET',base)).body.schedules,[]);
});
test('schedule routes reject ordinary threads and disabled leads', async t => {
  const {c,id,ordinary,row}=await fixture(t);
  for(const [method,suffix,body] of [['GET','',undefined],['PATCH','/'+row.schedule_id,{revision:row.revision}],['POST','/'+row.schedule_id+'/cancel',{handoffs:[]}]]) assert.equal((await api(c,`/threads/${ordinary}/project-lead-schedules${suffix}`,{method,body})).status,404);
  await api(c,'/settings/preferences',{method:'PUT',body:{project_leads:'off'}});
  for(const [method,suffix,body] of [['GET','',undefined],['PATCH','/'+row.schedule_id,{revision:row.revision}],['POST','/'+row.schedule_id+'/cancel',{handoffs:[]}]]) assert.equal((await api(c,`/threads/${id}/project-lead-schedules${suffix}`,{method,body})).status,404);
});

test('schedule routes require browser authentication and same-origin writes', async t => {
  const {c,id,row}=await fixture(t);
  for (const [method,suffix,body] of [['GET','',undefined],['PATCH','/'+row.schedule_id,{revision:row.revision}],['POST','/'+row.schedule_id+'/cancel',{handoffs:[]}]]) {
    const url=`${c.server.url}/api/threads/${id}/project-lead-schedules${suffix}`;
    const unauth=await fetch(url,{method,headers:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
    assert.equal(unauth.status,401);
    if(method!=='GET') {
      const cross=await fetch(url,{method,headers:{'x-graph-token':c.server.token,origin:'https://evil.example','content-type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(5000)});
      assert.equal(cross.status,403);
    }
  }
});

test('schedule routes enforce retired, removing, disconnected and deleted-project guards', async t => {
  const {hub,id,row}=await fixture(t);
  const base=`/threads/${id}/project-lead-schedules`;
  const checks=[['GET','',undefined],['PATCH','/'+row.schedule_id,{revision:row.revision}],['POST','/'+row.schedule_id+'/cancel',{handoffs:[]}]];
  const assertAll=async expected=>{for(const [method,suffix,body] of checks) assert.equal((await route(hub,method,base+suffix,body)).status,expected);};
  assert.equal((await route(hub,'GET',base)).status,200);
  await hub.withThread(id,async()=>{const thread=await hub.thread(id); thread.project_lead_generation=99; await hub.save(thread);});
  await assertAll(409);
  await hub.withThread(id,async()=>{const thread=await hub.thread(id); thread.project_lead_generation=0; await hub.save(thread);});
  const settings=require('../app/settings.js');
  const thread=await hub.thread(id); const canonical=await settings.canonicalMachine(hub,thread.machine);
  hub.removingProjects.add(settings.projectKey(canonical,thread.project)); await assertAll(409); hub.removingProjects.clear();
  const saved=await hub.state.settings(null); saved.disconnected_projects=[{machine:canonical,path:thread.project}]; await hub.state.saveSettings(saved); await assertAll(409);
  saved.disconnected_projects=[]; await hub.state.saveSettings(saved);
  await hub.withThread(id,async()=>{const current=await hub.thread(id); current.project='multi:deleted'; await hub.save(current);});
  await assertAll(422);
});
