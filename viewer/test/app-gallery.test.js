'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const gallery = require('../app/gallery.js');
function fixture() { return {id:'thread',slug:'demo',machine:'m',project:'/repo',worktree:'/work',cards:[],sessions:[{name:'lead',role:'lead',live:true},{name:'designer',role:'designer',started_by:'lead'}]}; }
function result(t, id, manifest) { const c = {id,kind:'result',session:'designer',task:'mockups',outcome:'done',manifest}; t.cards.push(c); return c; }
const entry = (name) => ({artifact:name,title:name,width:800,height:600});
const hub = {client:{call:async () => ({ok:true})}};
const request = id => ({session:'lead',op:'publish',result_id:id});
test('publication, replay, revisions and recovery', async () => {
  const t = fixture(); result(t,'r1',[entry('one'),entry('two')]);
  const first = await gallery.accept(hub,t,request('r1')); assert.equal(first.members.length,2); assert.equal(t.gallery.current,first.version_id);
  assert.deepEqual(await gallery.accept(hub,JSON.parse(JSON.stringify(t)),request('r1')), {...first,replay:true});
  result(t,'r2',[{card:first.members[0]},entry('three')]); const second = await gallery.accept(hub,t,request('r2'));
  assert.equal(second.members[0],first.members[0]); assert.deepEqual(t.gallery.versions[0].members,first.members);
  const legacy = {id:'old',kind:'diagram',format:'mockup',plan:'demo',graph:'old',title:'old',width:800,height:600,at:'2000'}; t.cards.push(legacy);
  result(t,'r3',[{card:'old'}]); assert.deepEqual((await gallery.accept(hub,t,request('r3'))).members,['old']);
  const recovery = {session:'lead',op:'recover',set:[{path:'docs/plans/demo/graphs/old.html',title:'old',width:800,height:600},{path:'docs/plans/demo/artifacts/new.html',title:'new',width:800,height:600}]};
  const recovered = await gallery.accept(hub,t,recovery); assert.equal(recovered.members[0],'old'); assert.deepEqual(await gallery.accept(hub,t,recovery),{...recovered,replay:true});
  assert.notEqual(t.gallery.current,recovered.version_id);
});
test('checks precede writes and refusal is atomic', async () => {
  const t = fixture(); result(t,'r',[entry('one'),entry('two'),entry('three')]); const before = JSON.stringify(t); let calls = 0;
  await assert.rejects(gallery.accept({client:{call:async () => { assert.equal(JSON.stringify(t),before); calls++; return {ok:calls !== 3}; }}},t,request('r')));
  assert.equal(calls,3); assert.equal(JSON.stringify(t),before);
  await assert.rejects(gallery.accept(hub,t,{...request('r'),session:'designer'})); assert.equal(JSON.stringify(t),before);
});
test('projection selects newest version and aliases recovered files', async () => {
  const t = fixture(); assert.equal(gallery.eligible(t),false); assert.equal(gallery.view(t),null);
  t.cards.push({id:'old',kind:'diagram',format:'mockup',plan:'demo',graph:'old',at:'2000'});
  assert.deepEqual(gallery.view(t).earlier,{label:null,members:['old']});
  t.cards.push({...t.cards[0],id:'duplicate',at:'2001'});
  t.gallery = {current:'v2',versions:[{id:'v1',label:'Agreed mockups',members:['old']},{id:'v2',label:null,members:['old']}],warning:null};
  const v = gallery.view(t); assert.equal(v.aliases.duplicate,'old'); assert.deepEqual(gallery.selectionFor(v,'duplicate'),{version:'v2',index:0});
});
test('manifest validation accepts new and reused members and rejects invalid shapes', () => {
  const {validate} = require('../app/card.js');
  const base = {kind:'result',task:'mockups',outcome:'done',summary:'done'};
  const check = manifest => validate('result',{...base,manifest},'designer').ok;
  assert.equal(check([entry('new'),{card:'old'}]),true);
  for (const bad of [[],Array(51).fill(entry('x')),[{...entry('x'),card:'old'}],[{artifact:'x',title:'x',width:800}],[entry('../bad')]]) assert.equal(check(bad),false);
});
test('restart context records accepted and unpublished results', async () => {
  const t = fixture(); Object.assign(t,{pinned:{},context:'',sent:[],queues:{}}); result(t,'r1',[entry('one')]); result(t,'r2',[entry('two')]);
  const receipt = await gallery.accept(hub,t,request('r1'));
  const raw = require('../app/threads.js').buildRestartContext(t,'lead'); const context = JSON.parse(raw.slice(raw.indexOf('{')));
  assert.equal(context.gallery.current,receipt.version_id); assert.deepEqual(context.accepted_publications,['r1']); assert.deepEqual(context.unpublished_mockup_results.map(x=>x.id),['r2']);
  assert.deepEqual(await gallery.accept(hub,t,request('r1')),{...receipt,replay:true});
});
test('invalid results and manifest references do not change cards or gallery', async () => {
  for (const mode of ['author','missing','blocked','foreign','nonmockup','duplicate','conflict']) {
    const t = fixture(); const r = result(t,'r',[entry('one')]);
    if (mode === 'author') t.sessions[1].role = 'worker';
    if (mode === 'missing') r.id = 'other';
    if (mode === 'blocked') r.outcome = 'blocked';
    if (mode === 'foreign') r.manifest = [{card:'foreign'}];
    if (mode === 'nonmockup') { t.cards.push({id:'not-mockup',kind:'message'}); r.manifest = [{card:'not-mockup'}]; }
    if (mode === 'duplicate') r.manifest = [entry('one'),entry('one')];
    if (mode === 'conflict') { t.cards.push({id:'existing',kind:'artifact',format:'mockup',plan:'demo',artifact:'one',title:'different',width:800,height:600}); t.gallery = {versions:[{id:'v',members:['existing']}],current:'v',publications:{},recoveries:{},warning:null}; }
    const before = JSON.stringify({cards:t.cards,gallery:t.gallery});
    await assert.rejects(gallery.accept(hub,t,request('r')), mode); assert.equal(JSON.stringify({cards:t.cards,gallery:t.gallery}),before,mode);
  }
});
test('recovery selects latest card and sets current only on first version', async () => {
  const t = fixture(); for (const id of ['old','latest']) t.cards.push({id,kind:'diagram',format:'mockup',plan:'demo',graph:'old'});
  const set = [{path:'docs/plans/demo/graphs/old.html',title:'old',width:800,height:600},{path:'docs/plans/demo/artifacts/new.html',title:'new',width:800,height:600}];
  const r = await gallery.accept(hub,t,{session:'lead',op:'recover',set}); assert.equal(r.members[0],'latest'); assert.equal(t.gallery.current,r.version_id); assert.equal(t.gallery.versions[0].label,'Agreed mockups');
});
test('CLI publication prints receipts and reports unconfirmed acceptance', async () => {
  const http = require('node:http'), {spawn} = require('node:child_process'), path = require('node:path');
  let status = 200; const server = http.createServer((req,res) => { assert.equal(req.url,'/v1/agent/gallery'); req.resume(); res.writeHead(status,{'content-type':'application/json'}); res.end(JSON.stringify(status === 200 ? {version_id:'v',members:['c'],replay:false} : {error:'unavailable'})); });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const port = server.address().port;
  const run = () => new Promise(resolve => { const p = spawn(process.execPath,[path.resolve(__dirname,'../app/card.js'),'publish-mockups','r'],{env:{...process.env,WHEELCHAIR_SESSION_TOKEN:'test',WHEELCHAIR_MACHINE_ORIGIN:`http://127.0.0.1:${port}`,WHEELCHAIR_MACHINE_URL:''}}); let out='',err=''; p.stdout.on('data',x=>out+=x); p.stderr.on('data',x=>err+=x); p.on('close',code=>resolve({code,out,err})); });
  try { const ok = await run(); assert.equal(ok.code,0); assert.equal(JSON.parse(ok.out).version_id,'v'); status=503; const bad = await run(); assert.notEqual(bad.code,0); assert.match(bad.err,/could not confirm acceptance; run the same command again/); } finally { await new Promise(resolve => server.close(resolve)); }
  const offline = await run(); assert.notEqual(offline.code,0); assert.match(offline.err,/could not confirm acceptance; run the same command again/);
});
test('designer result is stored with manifest and lead receives its card marker', async () => {
  const t = fixture(); Object.assign(t,{pinned:{},queues:{}});
  const h = {updateThread:async (_,fn)=>fn(t),session:(_,name)=>t.sessions.find(s=>s.name===name),thread:async()=>t,deliver:async()=>{}};
  const manifest = [entry('one')]; const c = await require('../app/cards.js').acceptCard(h,{thread_id:t.id,session:'designer',kind:'result',task:'mockups',outcome:'done',summary:'done',manifest});
  assert.deepEqual(c.manifest,manifest); assert.match(t.sessions[0].queue[0].text,new RegExp(`\\[result-card ${c.id}\\]`));
});
