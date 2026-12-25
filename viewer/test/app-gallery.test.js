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

test('hub persists publication and replay across fresh instances', async () => {
  const {makeTemp} = require('../../test-support/run-dir');
  const {Hub} = require('../app/hub');
  const dir = await makeTemp('gallery-hub-');
  const h = new Hub({stateDir:dir,codeVersion:''}); await h.state.init();
  const t = fixture(); result(t,'r',[entry('one')]); await h.state.save(t);
  h.client.call = async () => ({ok:true});
  const first = await h.gallery({thread_id:t.id,...request('r')});
  const fresh = new Hub({stateDir:dir,codeVersion:''}); await fresh.state.init();
  const stored = await fresh.thread(t.id);
  assert.equal(stored.gallery.versions.length,1); assert.equal(stored.gallery.current,first.version_id);
  assert.equal(stored.cards.find(c => c.id === first.members[0]).kind,'artifact');
  assert.equal(stored.cards.find(c => c.id === first.members[0]).format,'mockup');
  const replay = await fresh.gallery({thread_id:t.id,...request('r')});
  assert.deepEqual(replay,{...first,replay:true});
  const after = await fresh.thread(t.id); assert.equal(after.cards.length,stored.cards.length); assert.equal(after.gallery.versions.length,1);
  await h.close(); await fresh.close();
});

test('file check errors and missing slug refuse without mutation', async () => {
  for (const status of [400,404,503,undefined]) {
    const t = fixture(); result(t,'r',[entry('one')]); const before = JSON.stringify(t);
    await assert.rejects(gallery.accept({client:{call:async () => { const e = new Error('bad file'); e.status = status; throw e; }}},t,request('r')), e => e.status === ([400,404].includes(status) ? 422 : 503) && (e.status !== 422 || e.message === 'mockup file check failed: bad file'));
    assert.equal(JSON.stringify(t),before);
  }
  const t = fixture(); delete t.slug; result(t,'r',[entry('one')]); const before = JSON.stringify(t);
  await assert.rejects(gallery.accept(hub,t,request('r')),e => e.status === 422 && /slug/.test(e.message)); assert.equal(JSON.stringify(t),before);
});

test('file checks use primary worktree and skip reused members before writing', async () => {
  const {makeTemp} = require('../../test-support/run-dir'); const {Hub} = require('../app/hub');
  const dir = await makeTemp('gallery-checks-'); const h = new Hub({stateDir:dir,codeVersion:''}); await h.state.init();
  const t = fixture(); t.cards.push({id:'old',kind:'artifact',format:'mockup',plan:'demo',artifact:'old',title:'old',width:800,height:600}); result(t,'r',[entry('one'),{card:'old'},entry('two')]); await h.state.save(t);
  const calls = []; h.client.call = async (machine,url,method,body) => { calls.push(body); const disk = JSON.parse(await require('node:fs/promises').readFile(h.state.threadPath(t.id),'utf8')); assert.equal(disk.gallery,undefined); assert.equal(disk.cards.length,2); return {ok:true}; };
  await h.gallery({thread_id:t.id,...request('r')}); assert.equal(calls.length,2);
  assert.deepEqual(calls.map(c => [c.worktree,c.slug,c.files]),[['/work','demo',['artifacts/one.html']],['/work','demo',['artifacts/two.html']]]); await h.close();
});

test('earlier mockups label follows version presence', () => {
  const t = fixture(); t.cards.push({id:'old',kind:'artifact',format:'mockup',plan:'demo',artifact:'old'});
  assert.equal(gallery.view(t).earlier.label,null);
  t.gallery = {versions:[{id:'v',label:null,members:[]}],current:'v'};
  assert.equal(gallery.view(t).earlier.label,'Earlier mockups');
});

test('restart context distinguishes unpublished designer results', async () => {
  const t = fixture(); Object.assign(t,{pinned:{},context:'',sent:[],queues:{}}); result(t,'r',[entry('one')]); t.sessions.push({name:'worker',role:'worker'}); t.cards.push({id:'w',kind:'result',session:'worker',task:'mockups',outcome:'done',manifest:[entry('two')]});
  const context = () => { const raw = require('../app/threads').buildRestartContext(t,'lead'); return JSON.parse(raw.slice(raw.indexOf('{'))); };
  assert.deepEqual(context().unpublished_mockup_results.map(x=>x.id),['r']);
  await gallery.accept(hub,t,request('r')); assert.deepEqual(context().unpublished_mockup_results,[]); assert.deepEqual(context().accepted_publications,['r']);
});

test('lost receipt survives a fresh hub and restart context', async () => {
  const {makeTemp} = require('../../test-support/run-dir'); const {Hub} = require('../app/hub');
  const dir = await makeTemp('gallery-restart-'); const h = new Hub({stateDir:dir,codeVersion:''}); await h.state.init();
  const t = fixture(); Object.assign(t,{pinned:{},context:'',sent:[],queues:{}}); result(t,'r',[entry('one')]); await h.state.save(t); h.client.call = async () => ({ok:true});
  await h.gallery({thread_id:t.id,...request('r')}); const original = await h.thread(t.id); await h.close();
  const fresh = new Hub({stateDir:dir,codeVersion:''}); await fresh.state.init(); const stored = await fresh.thread(t.id);
  const raw = require('../app/threads').buildRestartContext(stored,'lead'); const context = JSON.parse(raw.slice(raw.indexOf('{')));
  assert.deepEqual(context.accepted_publications,['r']); assert.equal(context.gallery.versions.length,1); assert.deepEqual(context.gallery.versions[0].members,original.gallery.versions[0].members);
  assert.deepEqual(await fresh.gallery({thread_id:t.id,...request('r')}),{version_id:original.gallery.current,members:original.gallery.versions[0].members,replay:true,reply_id:original.gallery.replies[0].id,reply_key:`reply:${original.gallery.replies[0].id}`}); await fresh.close();
});

test('hub refusals leave gallery and cards untouched', async () => {
  const {makeTemp} = require('../../test-support/run-dir'); const {Hub} = require('../app/hub');
  for (const mode of ['nonlead','nonlive','worker','foreign-result','blocked','foreign-card','nonmockup','duplicate','conflict','second-file','machine-503']) {
    const dir = await makeTemp('gallery-refuse-'); const h = new Hub({stateDir:dir,codeVersion:''}); await h.state.init();
    const t = fixture(), r = result(t,'r',[entry('one')]); let payload = {thread_id:t.id,...request('r')}; let calls = 0;
    if (mode === 'nonlead') payload.session = 'designer';
    if (mode === 'nonlive') t.sessions[0].live = false;
    if (mode === 'worker') t.sessions[1].role = 'worker';
    if (mode === 'foreign-result') { const other = fixture(); other.id = 'other'; result(other,'foreign',[entry('other')]); await h.state.save(other); payload.result_id = 'foreign'; }
    if (mode === 'blocked') r.outcome = 'blocked';
    if (mode === 'foreign-card') { const other = fixture(); other.id = 'other'; other.cards.push({id:'foreign',kind:'artifact',format:'mockup',plan:'demo',artifact:'foreign'}); await h.state.save(other); r.manifest = [{card:'foreign'}]; }
    if (mode === 'nonmockup') { t.cards.push({id:'plain',kind:'artifact',plan:'demo',artifact:'plain'}); r.manifest = [{card:'plain'}]; }
    if (mode === 'duplicate') r.manifest = [entry('one'),entry('one')];
    if (mode === 'conflict') { t.cards.push({id:'old',kind:'artifact',format:'mockup',plan:'demo',artifact:'one',title:'different',width:800,height:600}); t.gallery = {versions:[{id:'v',members:['old']}],current:'v',publications:{},recoveries:{},warning:null}; }
    if (mode === 'second-file') r.manifest = [entry('one'),entry('two'),entry('three')];
    await h.state.save(t); const before = await h.thread(t.id);
    h.client.call = async () => { calls++; if ((mode === 'second-file' && calls === 2) || mode === 'machine-503') { const e = new Error('unavailable'); e.status = mode === 'machine-503' ? 503 : 400; throw e; } return {ok:true}; };
    await assert.rejects(h.gallery(payload), e => mode !== 'machine-503' || e.status === 503, mode);
    const after = await h.thread(t.id); assert.equal(JSON.stringify(after.gallery),JSON.stringify(before.gallery),mode); assert.equal(after.cards.length,before.cards.length,mode);
    if (mode === 'second-file') assert.equal(calls,2); await h.close();
  }
});

test('CLI sends publication synchronously and reports each response', async () => {
  const http = require('node:http'), {spawn} = require('node:child_process'), path = require('node:path');
  let status = 200; const requests = []; const receipt = {version_id:'v',members:['c'],replay:false};
  const server = http.createServer((req,res) => { let body = ''; req.on('data',x=>body+=x); req.on('end',() => { requests.push(JSON.parse(body)); res.writeHead(status); res.end(JSON.stringify(status === 200 ? receipt : {error:'bad manifest'})); }); });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve)); const port = server.address().port;
  const run = () => new Promise(resolve => { const p = spawn(process.execPath,[path.resolve(__dirname,'../app/card.js'),'publish-mockups','r'],{env:{...process.env,WHEELCHAIR_SESSION_TOKEN:'test',WHEELCHAIR_MACHINE_URL:`http://127.0.0.1:${port}`}}); let out='',err=''; p.stdout.on('data',x=>out+=x); p.stderr.on('data',x=>err+=x); p.on('close',code=>resolve({code,out,err})); });
  try { const ok = await run(); assert.equal(ok.code,0); assert.equal(ok.out,JSON.stringify(receipt)+'\n'); status = 503; let bad = await run(); assert.notEqual(bad.code,0); assert.match(bad.err,/could not confirm acceptance; run the same command again/); status = 422; bad = await run(); assert.notEqual(bad.code,0); assert.match(bad.err,/bad manifest/); assert.deepEqual(requests,Array(3).fill({op:'publish',result_id:'r'})); } finally { await new Promise(resolve=>server.close(resolve)); }
  const offline = await run(); assert.notEqual(offline.code,0); assert.match(offline.err,/could not confirm acceptance; run the same command again/); assert.equal(requests.length,3);
});

test('ordinary CLI message tolerates a slow machine response', async () => {
  const http = require('node:http'), {spawn} = require('node:child_process'), path = require('node:path'), fs = require('node:fs/promises');
  const dir = await require('../../test-support/run-dir').makeTemp('slow-card-'); const file = path.join(dir,'message.json'); await fs.writeFile(file,JSON.stringify({kind:'message',to:'lead',text:'hello'}));
  const server = http.createServer((req,res) => { req.resume(); setTimeout(() => { res.writeHead(200); res.end(JSON.stringify({id:'c',kind:'message'})); },1500); }); await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try { const outcome = await new Promise(resolve => { const p = spawn(process.execPath,[path.resolve(__dirname,'../app/card.js'),'message',file],{env:{...process.env,WHEELCHAIR_SESSION_TOKEN:'test',WHEELCHAIR_MACHINE_URL:`http://127.0.0.1:${server.address().port}`}}); let err=''; p.stderr.on('data',x=>err+=x); p.on('close',code=>resolve({code,err})); }); assert.equal(outcome.code,0,outcome.err); } finally { await new Promise(resolve=>server.close(resolve)); }
});

test('machine HTTP gallery route persists a publication', async () => {
  const {setup,close,machinePost} = require('./helpers/app'); const {Hub} = require('../app/hub');
  const context = await setup();
  try {
    context.machine.planReplies['check-mockups'] = {ok:true};
    const h = new Hub({stateDir:context.state,codeVersion:''}); await h.state.init();
    const t = fixture(); t.machine = 'hub'; result(t,'r',[entry('one')]); await h.state.save(t); await h.close();
    const response = await machinePost(context,'/machine/gallery',{thread_id:t.id,...request('r')}); assert.equal(response.status,200); assert.equal(response.body.replay,false);
    const fresh = new Hub({stateDir:context.state,codeVersion:''}); await fresh.state.init(); const stored = await fresh.thread(t.id);
    assert.equal(stored.gallery.versions.length,1); assert.equal(stored.gallery.current,response.body.version_id); const card = stored.cards.find(c=>c.id===response.body.members[0]); assert.equal(card.kind,'artifact'); assert.equal(card.format,'mockup'); await fresh.close();
  } finally { await close(context); }
});

test('hub replay preserves receipt and counts after restart', async () => {
  const {makeTemp} = require('../../test-support/run-dir'); const {Hub} = require('../app/hub'); const dir = await makeTemp('gallery-replay-');
  const h = new Hub({stateDir:dir,codeVersion:''}); await h.state.init(); const t = fixture(); result(t,'r',[entry('one')]); await h.state.save(t); h.client.call = async()=>({ok:true}); const first = await h.gallery({thread_id:t.id,...request('r')}); await h.close();
  const fresh = new Hub({stateDir:dir,codeVersion:''}); await fresh.state.init(); const before = await fresh.thread(t.id); assert.deepEqual(await fresh.gallery({thread_id:t.id,...request('r')}),{...first,replay:true}); const after = await fresh.thread(t.id); assert.equal(after.cards.length,before.cards.length); assert.equal(after.gallery.versions.length,before.gallery.versions.length); await fresh.close();
});

// ---- Replies: publication metadata, delta, ordering and replay (Spec item 1) ----
const pub = (t, id, manifest, meta = {}, ctx) => { if (!t.cards.some(c => c.id === id)) result(t, id, manifest); return gallery.accept(hub, t, {...request(id), ...meta}, ctx); };
const replyOf = (t, receipt) => t.gallery.replies.find(r => r.id === receipt.reply_id);
test('initial, phone-only, removal, reorder and identical sets create the right replies', async () => {
  const t = fixture();
  const r1 = await pub(t, 'r1', [entry('phone'), entry('desktop')]); const [phone, desktop] = r1.members;
  assert.equal(replyOf(t, r1).kind, 'initial'); assert.deepEqual(t.gallery.versions[0].delta.added, [phone, desktop]); assert.equal(t.gallery.versions[0].baseline, 'initial');
  const r2 = await pub(t, 'r2', [entry('phone-v2'), {card: desktop}]); const phone2 = r2.members[0];
  assert.equal(replyOf(t, r2).kind, 'revision'); assert.deepEqual(t.gallery.versions[1].delta, {added: [phone2], removed: [phone], reordered: false, order: [phone2, desktop]});
  assert.equal(r2.members[1], desktop, 'unchanged screen keeps its card');
  assert.equal(t.cards.filter(c => c.id === desktop).length, 1);
  const r3 = await pub(t, 'r3', [{card: phone2}]); assert.equal(replyOf(t, r3).kind, 'removal'); assert.deepEqual(t.gallery.versions[2].delta.removed, [desktop]);
  const r4 = await pub(t, 'r4', [{card: phone2}, {card: desktop}]); assert.equal(replyOf(t, r4).kind, 'revision'); assert.deepEqual(t.gallery.versions[3].delta.added, [desktop], 'an earlier card brought back is changed');
  const r5 = await pub(t, 'r5', [{card: desktop}, {card: phone2}]); assert.equal(replyOf(t, r5).kind, 'reorder'); assert.equal(t.gallery.versions[4].delta.reordered, true); assert.deepEqual(t.gallery.versions[4].delta.order, [desktop, phone2]);
  const before = t.gallery.replies.length;
  const r6 = await pub(t, 'r6', [{card: desktop}, {card: phone2}]); assert.equal(r6.reply_id, null); assert.equal(r6.reply_key, null); assert.equal(t.gallery.replies.length, before); assert.equal(t.gallery.versions.length, 6);
  const v = gallery.view(t); assert.deepEqual(v.replies.map(r => r.kind), ['initial', 'revision', 'removal', 'revision', 'reorder']);
  assert.deepEqual(v.replies[2].removed, [{id: desktop, title: 'desktop'}]); assert.equal(v.replies[0].byline, 'Designer'); assert.equal(v.replies[0].caption, 'Design update');
  assert.equal(JSON.stringify(v).includes('"r1"'), false, 'private result ids stay out of the public view');
  assert.deepEqual(v.versions[1].changed, [phone2]); assert.equal(v.versions[1].baseline, 'known'); assert.equal(v.sources[desktop], t.gallery.versions[0].id);
  assert.ok(v.replies.every((r, i) => r.key === `reply:${t.gallery.replies[i].id}`));
});
test('a mixed set change keeps previews and flags the set change', async () => {
  const t = fixture(); const a = await pub(t, 'a', [entry('one'), entry('two'), entry('three')]);
  const b = await pub(t, 'b', [{card: a.members[2]}, {card: a.members[0]}, entry('four')]);
  assert.equal(replyOf(t, b).kind, 'mixed'); assert.deepEqual(t.gallery.versions[1].delta.removed, [a.members[1]]); assert.equal(t.gallery.versions[1].delta.reordered, true);
});
test('caption, notes and reply target bind to the receipt and replay conflicts are rejected', async () => {
  const t = fixture(); const ctx = {userIds: new Set(['u-1', 'u-2'])};
  await pub(t, 'seed', [entry('one')]);
  const meta = {caption: 'Phone fixed', reply_to: 'u-2', notes: {two: 'Larger button'}};
  const r = await pub(t, 'r', [entry('one-b'), entry('two')], meta, ctx); const reply = replyOf(t, r);
  assert.equal(reply.caption, 'Phone fixed'); assert.equal(reply.reply_to, 'u-2'); assert.deepEqual(reply.notes, {[r.members[1]]: 'Larger button'});
  const snapshot = JSON.stringify(t);
  assert.deepEqual(await pub(t, 'r', null, meta, ctx), {...r, replay: true}); assert.deepEqual(await pub(t, 'r', null, {}, ctx), {...r, replay: true});
  await assert.rejects(pub(t, 'r', null, {caption: 'Other'}, ctx), e => e.status === 409); await assert.rejects(pub(t, 'r', null, {reply_to: 'u-1'}, ctx), e => e.status === 409);
  assert.equal(JSON.stringify(t), snapshot);
  const view = gallery.view(t).replies.at(-1); assert.deepEqual([view.caption, view.reply_to, view.notes], ['Phone fixed', 'u-2', reply.notes]);
});
test('malformed metadata, unknown reply target and notes on unchanged screens are rejected without writes', async () => {
  const ctx = {userIds: new Set(['u-1'])};
  for (const [name, meta] of [['multiline caption', {caption: 'a\nb'}], ['long caption', {caption: 'x'.repeat(141)}], ['notes array', {notes: []}], ['long note', {notes: {two: 'x'.repeat(201)}}], ['unknown target', {reply_to: 'nope'}], ['note on unchanged', {notes: {one: 'still the same'}}], ['note names nothing', {notes: {zzz: 'x'}}]]) {
    const t = fixture(); const first = await pub(t, 's', [entry('one')]); result(t, 'r', [{card: first.members[0]}, entry('two')]);
    const before = JSON.stringify(t);
    await assert.rejects(gallery.accept(hub, t, {...request('r'), ...meta}, ctx), e => e.status === 422, name); assert.equal(JSON.stringify(t), before, name);
  }
  const t = fixture(); await assert.rejects(gallery.accept(hub, t, {session: 'lead', op: 'recover', set: [], caption: 'x'}), e => e.status === 422);
});
test('reply target is validated against canonical user ids even when message text repeats', async t => {
  const chat = require('../app/chat.js');
  t.mock.method(chat, 'chatWithSnapshot', async () => ({result: {items: [
    {id: 'u-1', session: 'lead', type: 'human', at: '2026-01-01T00:00:01.000Z', text: 'Make it bigger'},
    {id: 'lead-1', session: 'lead', type: 'assistant', at: '2026-01-01T00:00:02.000Z', text: 'ok'},
    {id: 'u-2', session: 'lead', type: 'human', at: '2026-01-01T00:00:03.000Z', text: 'Make it bigger'},
  ]}}));
  const th = fixture(); Object.assign(th, {queues: {}, sent: []});
  const ids = await gallery.userIds({}, th); assert.deepEqual([...ids].sort(), ['u-1', 'u-2']);
  const r = await pub(th, 'r', [entry('one')], {reply_to: 'u-2'}); assert.equal(replyOf(th, r).reply_to, 'u-2');
  const bad = fixture(); await assert.rejects(pub(bad, 'r', [entry('one')], {reply_to: 'lead-1'}), e => e.status === 422);
});
test('ties, late older results and replays keep acceptance order and never mutate', async t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.parse('2026-01-01T00:00:00.000Z')});
  const th = fixture(); result(th, 'older', [entry('one')]); result(th, 'newer', [entry('two')]);
  const second = await gallery.accept(hub, th, request('newer')); const first = await gallery.accept(hub, th, request('older'));
  th.gallery.replies.reverse(); // stored order must not decide ties; the persisted sequence does
  const replies = gallery.view(th).replies; assert.equal(replies[0].accepted_at, replies[1].accepted_at);
  assert.deepEqual(replies.map(r => r.id), [second.reply_id, first.reply_id], 'ties follow persisted acceptance order, not result age');
  assert.equal(th.gallery.current, first.version_id, 'a delayed older result becomes current when accepted');
  const delayed = th.gallery.versions[1]; assert.equal(delayed.prev_version_id, th.gallery.versions[0].id);
  const snapshot = JSON.stringify(th); await pub(th, 'later', [entry('three')]);
  const afterLater = JSON.stringify(th); assert.deepEqual(await gallery.accept(hub, th, request('older')), {...first, replay: true}); assert.equal(JSON.stringify(th), afterLater);
  assert.notEqual(snapshot, afterLater);
  const clone = JSON.parse(afterLater); assert.deepEqual(await gallery.accept(hub, clone, request('newer')), {...second, replay: true}); assert.equal(JSON.stringify(clone), afterLater);
});
test('a failed file check leaves no reply, version or card', async () => {
  const th = fixture(); result(th, 'r', [entry('one'), entry('two')]); const before = JSON.stringify(th);
  await assert.rejects(gallery.accept({client: {call: async () => ({ok: false})}}, th, {...request('r'), caption: 'x'})); assert.equal(JSON.stringify(th), before);
});
test('legacy receipts, manual members, recovery and warnings keep their behavior', async () => {
  const th = fixture(); th.cards.push({id: 'manual', kind: 'artifact', format: 'mockup', plan: 'demo', artifact: 'manual', title: 'manual', width: 800, height: 600, at: '2000'});
  th.gallery = {versions: [{id: 'old-v', label: null, origin: 'publication', result_id: 'legacy', members: ['manual'], created_at: '2000'}], current: 'old-v', publications: {legacy: 'old-v'}, recoveries: {}, warning: {text: 'warn', at: '2000'}};
  result(th, 'legacy', [{card: 'manual'}]);
  assert.deepEqual(await pub(th, 'legacy', null, {caption: 'late'}), {version_id: 'old-v', members: ['manual'], replay: true, reply_id: null, reply_key: null}); assert.equal(th.gallery.replies, undefined);
  const v = gallery.view(th); assert.deepEqual(v.replies, []); assert.equal(v.versions[0].baseline, 'unavailable'); assert.deepEqual(v.versions[0].changed, []); assert.equal(v.warning.text, 'warn');
  const next = await pub(th, 'next', [{card: 'manual'}, entry('fresh')]); assert.equal(th.gallery.versions[1].baseline, 'known'); assert.deepEqual(th.gallery.versions[1].delta.added, [next.members[1]]); assert.equal(th.gallery.warning, null);
  const rec = await gallery.accept(hub, th, {session: 'lead', op: 'recover', set: [{path: 'docs/plans/demo/artifacts/manual.html', title: 'manual', width: 800, height: 600}]});
  assert.equal(rec.reply_id, undefined); assert.equal(gallery.view(th).versions.at(-1).display_label, 'Recovered mockups'); assert.equal(th.gallery.replies.length, 1);
  for (const [mode, mutate] of [['retracted', c => { c.retracted_at = 'x'; }], ['foreign', c => { c.id = 'foreign'; }]]) {
    const bad = fixture(); bad.cards.push({id: 'm', kind: 'artifact', format: 'mockup', plan: 'demo', artifact: 'm', title: 'm', width: 800, height: 600}); result(bad, 'r', [{card: 'm'}]); mutate(bad.cards[0]);
    const snap = JSON.stringify(bad); await assert.rejects(gallery.accept(hub, bad, request('r')), mode); assert.equal(JSON.stringify(bad), snap, mode);
  }
});
test('CLI sends caption, reply target and notes with publication', async () => {
  const {galleryInput} = require('../app/card.js'); const dir = await require('../../test-support/run-dir').makeTemp('notes-'); const file = require('node:path').join(dir, 'n.json');
  require('node:fs').writeFileSync(file, JSON.stringify({two: 'Bigger'}));
  assert.deepEqual(galleryInput('publish-mockups', 'r', ['--caption', 'Phone', '--reply-to', 'u-2', '--notes-file', file]), {op: 'publish', result_id: 'r', caption: 'Phone', reply_to: 'u-2', notes: {two: 'Bigger'}});
  assert.deepEqual(galleryInput('publish-mockups', 'r', []), {op: 'publish', result_id: 'r'});
  assert.deepEqual(galleryInput('agree-mockups', 'q', ['--decision', 'D1', '--chat-message', 'u-3']), {op: 'agree', question_id: 'q', decision: 'D1', message_id: 'u-3'});
  assert.deepEqual(galleryInput('restore-mockups', 'q', []), {op: 'restore-agreed', question_id: 'q'});
  assert.throws(() => galleryInput('publish-mockups', 'r', ['--bogus', 'x']), /usage/);
});

// ---- Exact mockup approval: snapshot admission, lifecycle and agreement (Spec item 2) ----
async function approvalHub() {
  const {makeTemp} = require('../../test-support/run-dir'); const {Hub} = require('../app/hub');
  const h = new Hub({stateDir: await makeTemp('gallery-approval-'), codeVersion: ''}); await h.state.init(); h.deliver = async () => {}; h.client.call = async () => ({ok: true});
  const t = fixture(); Object.assign(t, {pinned: {}, context: '', sent: [], queues: {lead: []}}); t.sessions[0].queue = t.queues.lead; await h.state.save(t);
  return {h, id: t.id};
}
const question = (mockups, extra = {}) => ({kind: 'question', decision: undefined, fits: 'Agree the mockups', question: 'Approve these mockups?', options: [{id: 'approve', label: 'Approve these mockups', consequence: 'Locks them'}, {id: 'swap', label: 'Swap a screen', consequence: 'Keeps planning'}], leaning: 'approve', why: 'These are the chosen set', mockups: {key: 'k1', approve: 'approve', swap: 'swap', ...mockups}, ...extra});
const post = (ctx, body) => { const {decision, ...rest} = body; return ctx.h.acceptCard({thread_id: ctx.id, session: 'lead', ...rest}); };
const agree = (ctx, body) => ctx.h.gallery({thread_id: ctx.id, session: 'lead', op: 'agree', ...body});
async function publishVia(ctx, rid, manifest, meta) { await ctx.h.updateThread(ctx.id, t => { result(t, rid, manifest); }); return ctx.h.gallery({thread_id: ctx.id, ...request(rid), ...meta}); }
async function mixedSet(ctx) {
  const a = await publishVia(ctx, 'ra', [entry('phone'), entry('desktop')]); const b = await publishVia(ctx, 'rb', [entry('phone2'), {card: a.members[1]}]);
  return {a, b};
}
test('a mixed current proposal is frozen, replays by key and survives a later publication, restart and dropped receipt', async () => {
  const ctx = await approvalHub(); const {a, b} = await mixedSet(ctx); let t = await ctx.h.thread(ctx.id);
  const q = await post(ctx, question({version: b.version_id})); t = await ctx.h.thread(ctx.id); const card = t.cards.find(c => c.id === q.id);
  assert.deepEqual(card.mockups.members, [{id: b.members[0], version_id: b.version_id}, {id: a.members[1], version_id: a.version_id}], 'source metadata names the version that introduced each exact card id, even when reused');
  assert.equal(card.mockups.mode, 'version'); assert.equal(card.mockups.version_id, b.version_id); assert.match(card.mockups.group_id, /^ga-/);
  const replay = await post(ctx, question({version: b.version_id})); assert.equal(replay.id, q.id); assert.equal(replay.group_id, card.mockups.group_id);
  await assert.rejects(post(ctx, question({members: [a.members[0]]})), e => e.status === 409, 'conflicting reuse of a key');
  for (const change of [{question: 'Ship these instead?'}, {why: 'Different reason'}, {fits: 'Another idea'}, {options: [{id: 'approve', label: 'Looks right', consequence: 'Locks them'}, {id: 'swap', label: 'Swap a screen', consequence: 'Keeps planning'}]}, {options: [{id: 'approve', label: 'Approve these mockups', consequence: 'Ships immediately'}, {id: 'swap', label: 'Swap a screen', consequence: 'Keeps planning'}]}])
    await assert.rejects(post(ctx, question({version: b.version_id}, change)), e => e.status === 409, 'same key with changed displayed proposal: ' + Object.keys(change));
  assert.equal((await ctx.h.thread(ctx.id)).cards.filter(c => c.kind === 'question').length, 1);
  const c = await publishVia(ctx, 'rc', [entry('phone3'), {card: a.members[1]}]);
  assert.equal((await post(ctx, question({version: b.version_id}))).id, q.id, 'exact replay after a later publication returns the same question');
  const raw = require('../app/threads').buildRestartContext(await ctx.h.thread(ctx.id), 'lead'); const restart = JSON.parse(raw.slice(raw.indexOf('{')));
  assert.deepEqual(restart.gallery.open_approvals, [{question_id: q.id, group_id: card.mockups.group_id, version_id: b.version_id, members: b.members}]);
  const view = gallery.view(await ctx.h.thread(ctx.id)); assert.deepEqual([view.approvals[0].state, view.approvals[0].members.length], ['pending', 2]); assert.equal(view.current, c.version_id);
  await ctx.h.close();
});
test('admission fences stale versions and rejects bad selections and a second open approval', async () => {
  const ctx = await approvalHub(); const {a, b} = await mixedSet(ctx);
  const snapshot = JSON.stringify((await ctx.h.thread(ctx.id)).cards);
  await assert.rejects(post(ctx, question({version: a.version_id})), e => e.status === 409, 'a noncurrent version is fenced');
  await assert.rejects(post(ctx, question({version: 'gv-missing'})), e => e.status === 422);
  await assert.rejects(post(ctx, question({members: ['nope']})), e => e.status === 422, 'missing member');
  await assert.rejects(post(ctx, question({members: [b.members[0], b.members[0]]})), e => e.status === 422 || /invalid/.test(e.message), 'duplicate');
  await assert.rejects(post(ctx, question({version: b.version_id, members: [b.members[0]]})), /mockups/, 'both modes');
  assert.equal(JSON.stringify((await ctx.h.thread(ctx.id)).cards), snapshot, 'rejections leave no card');
  await ctx.h.updateThread(ctx.id, t => { t.cards.push({id: 'plain', kind: 'message'}); });
  await assert.rejects(post(ctx, question({members: ['plain']})), e => e.status === 422, 'non-member card');
  const first = await post(ctx, question({members: [a.members[0], b.members[0], a.members[1]], key: 'ka'}));
  await assert.rejects(post(ctx, question({version: b.version_id, key: 'kb'})), e => e.status === 409, 'only one open approval');
  await ctx.h.updateThread(ctx.id, t => { require('../app/cards.js').retractCard(t.cards.find(c => c.id === first.id), 'lead', 'swapped'); });
  const second = await post(ctx, question({version: b.version_id, key: 'kb'})); assert.notEqual(second.id, first.id);
  await assert.rejects(agree(ctx, {question_id: first.id, decision: 'D1', message_id: 'x'}), e => e.status === 409, 'a withdrawn question cannot be agreed');
  assert.equal(gallery.view(await ctx.h.thread(ctx.id)).approvals[0].state, 'withdrawn');
  await ctx.h.close();
});
test('a presented set is approved by its own question: promote exact snapshot, evidence and replay', async () => {
  const ctx = await approvalHub(); const {a, b} = await mixedSet(ctx);
  const q = await post(ctx, question({members: [a.members[0], b.members[0], a.members[1]]}));
  await publishVia(ctx, 'rc', [entry('later')]); // header moves on while the question is open
  await assert.rejects(agree(ctx, {question_id: q.id, decision: 'D6'}), e => e.status === 422, 'no evidence yet');
  await require('../app/threads.js').press(ctx.h, ctx.id, q.id, {action: 'picked', value: 'Approve these mockups'});
  await assert.rejects(agree(ctx, {question_id: q.id}), e => e.status === 422, 'decision is required');
  const before = (await ctx.h.thread(ctx.id)).cards.length, replies = (await ctx.h.thread(ctx.id)).gallery.replies.length;
  const r = await agree(ctx, {question_id: q.id, decision: 'Decision 6'}); const t = await ctx.h.thread(ctx.id);
  assert.deepEqual(r.members, [a.members[0], b.members[0], a.members[1]]); assert.equal(r.promoted, true); assert.equal(t.gallery.current, r.version_id);
  assert.equal(t.cards.length, before); assert.equal(t.gallery.replies.length, replies, 'agreement adds no reply');
  const v = t.gallery.versions.find(x => x.id === r.version_id); assert.equal(v.origin, 'agreement'); assert.equal(v.label, 'Agreed mockups');
  assert.deepEqual(t.gallery.agreements[q.id].evidence, {type: 'press', message_id: null}); assert.equal(t.gallery.agreements[q.id].decision, 'Decision 6');
  assert.equal(gallery.view(t).versions.find(x => x.id === r.version_id).display_label, 'Agreed mockups');
  await publishVia(ctx, 'rd', [entry('after')]);
  const again = await agree(ctx, {question_id: q.id, decision: 'ignored'}); assert.equal(again.replay, true); assert.equal(again.promoted, false);
  assert.notEqual((await ctx.h.thread(ctx.id)).gallery.current, r.version_id, 'a replay never changes a newer current version');
  await ctx.h.close();
});
test('Swap, chat approval after Swap, open-question chat agreement and stale presses', async () => {
  const ctx = await approvalHub(); const {a, b} = await mixedSet(ctx);
  const userIds = new Set(['u-9']); const chat = require('../app/chat.js'); const original = chat.chatWithSnapshot;
  chat.chatWithSnapshot = async () => ({result: {items: [{id: 'u-9', session: 'lead', type: 'human', at: '2099-01-01T00:00:01.000Z', text: 'looks good, approve'}]}});
  try {
    const q = await post(ctx, question({version: b.version_id}));
    await require('../app/threads.js').press(ctx.h, ctx.id, q.id, {action: 'picked', value: 'Swap a screen'});
    await assert.rejects(agree(ctx, {question_id: q.id, decision: 'D'}), e => e.status === 422, 'Swap alone is not approval');
    await assert.rejects(agree(ctx, {question_id: q.id, decision: 'D', message_id: 'not-a-user'}), e => e.status === 422);
    const r = await agree(ctx, {question_id: q.id, decision: 'D7', message_id: 'u-9'}); let t = await ctx.h.thread(ctx.id);
    assert.equal(t.cards.find(c => c.id === q.id).answered_value, 'Swap a screen', 'the Swap answer stays in history');
    assert.deepEqual(t.gallery.agreements[q.id].evidence, {type: 'chat', message_id: 'u-9'}); assert.equal(r.version_id, b.version_id, 'identical to current: no new version'); assert.equal(r.promoted, false);
    assert.equal(t.gallery.versions.filter(v => v.origin === 'agreement').length, 0);
    assert.equal(gallery.view(t).versions.find(v => v.id === b.version_id).display_label, 'Agreed mockups');
    // an open question settled by ordinary chat agreement, using the existing lifecycle
    const c = await publishVia(ctx, 'rc', [entry('phone3'), {card: a.members[1]}]);
    const q2 = await post(ctx, question({version: c.version_id, key: 'k2'})); await ctx.h.updateThread(ctx.id, th => { th.cards.find(x => x.id === q.id).retracted_at = 'x'; });
    await agree(ctx, {question_id: q2.id, decision: 'D8', message_id: 'u-9'}); t = await ctx.h.thread(ctx.id);
    const settled = t.cards.find(x => x.id === q2.id); assert.equal(settled.answered, true); assert.equal(settled.resolved_note, 'Approved in chat');
    // a press on the old group cannot approve a later group: it stays bound to its own question id
    await assert.rejects(require('../app/threads.js').press(ctx.h, ctx.id, q.id, {action: 'picked', value: 'Approve these mockups'}), e => e.status === 422, 'old closed question');
    // typed answer evidence names the card's own history entry
    const d = await publishVia(ctx, 'rd', [entry('p4')]); const q3 = await post(ctx, question({version: d.version_id, key: 'k3'}));
    await require('../app/threads.js').press(ctx.h, ctx.id, q3.id, {action: 'answered', value: 'yes approve'});
    assert.equal((await agree(ctx, {question_id: q3.id, decision: 'D9', message_id: `card:${q3.id}`})).replay, false);
    assert.equal((await ctx.h.thread(ctx.id)).gallery.agreements[q3.id].evidence.type, 'typed');
  } finally { chat.chatWithSnapshot = original; }
  void userIds; await ctx.h.close();
});
test('reopen restores the agreed baseline and the first revision uses it for its delta', async () => {
  const ctx = await approvalHub(); const {a, b} = await mixedSet(ctx);
  const q = await post(ctx, question({members: [a.members[0], b.members[0], a.members[1]]}));
  await require('../app/threads.js').press(ctx.h, ctx.id, q.id, {action: 'picked', value: 'Approve these mockups'});
  const ag = await agree(ctx, {question_id: q.id, decision: 'D6'});
  await publishVia(ctx, 'stray', [entry('stray')]); // moves current away from the agreed set
  const restored = await ctx.h.gallery({thread_id: ctx.id, session: 'lead', op: 'restore-agreed', question_id: q.id});
  let t = await ctx.h.thread(ctx.id); assert.equal(restored.restored, true); assert.equal(t.gallery.current, ag.version_id); const replies = t.gallery.replies.length;
  assert.equal((await ctx.h.gallery({thread_id: ctx.id, session: 'lead', op: 'restore-agreed', question_id: q.id})).restored, false);
  const next = await publishVia(ctx, 'reopen', [{card: a.members[0]}, entry('phone-final'), {card: a.members[1]}]); t = await ctx.h.thread(ctx.id);
  const version = t.gallery.versions.find(v => v.id === next.version_id); assert.equal(version.prev_version_id, ag.version_id);
  assert.deepEqual(version.delta.added, [next.members[1]]); assert.deepEqual(version.delta.removed, [b.members[0]]);
  const view = gallery.view(t); assert.deepEqual(view.replies.at(-1).added, [next.members[1]]); assert.equal(t.gallery.replies.length, replies + 1);
  assert.deepEqual(view.versions.find(v => v.id === next.version_id).changed, [next.members[1]], 'overlay labels come from the same stored delta');
  await assert.rejects(ctx.h.gallery({thread_id: ctx.id, session: 'lead', op: 'restore-agreed', question_id: 'missing'}), e => e.status === 422);
  await ctx.h.close();
});
test('legacy recovery precedes agreement and is labelled recovered until agreed', async () => {
  const ctx = await approvalHub();
  await ctx.h.updateThread(ctx.id, t => { t.cards.push({id: 'l1', kind: 'artifact', format: 'mockup', plan: 'demo', artifact: 'legacy', title: 'legacy', width: 800, height: 600, at: '2000'}); });
  await assert.rejects(post(ctx, question({members: ['l1']})), e => e.status === 422, 'an unsaved standalone card cannot be proposed');
  const rec = await ctx.h.gallery({thread_id: ctx.id, session: 'lead', op: 'recover', set: [{path: 'docs/plans/demo/artifacts/legacy.html', title: 'legacy', width: 800, height: 600}]});
  let t = await ctx.h.thread(ctx.id); assert.equal(gallery.view(t).versions[0].display_label, 'Recovered mockups'); assert.equal(rec.reply_id, undefined);
  const q = await post(ctx, question({version: rec.version_id}));
  await require('../app/threads.js').press(ctx.h, ctx.id, q.id, {action: 'picked', value: 'Approve these mockups'});
  await agree(ctx, {question_id: q.id, decision: 'D1'}); t = await ctx.h.thread(ctx.id);
  assert.equal(gallery.view(t).versions[0].display_label, 'Agreed mockups'); assert.equal(t.gallery.replies?.length || 0, 0);
  await ctx.h.close();
});
test('non-leads and invalid agreement shapes are refused and the question card validates its fields', async () => {
  const {validate} = require('../app/card.js'); const ok = m => validate('question', question(m), 'lead');
  assert.equal(ok({version: 'v'}).ok, true); assert.equal(ok({members: ['a', 'b']}).ok, true);
  for (const bad of [{}, {version: 'v', members: ['a']}, {members: []}, {members: ['a', 'a']}, {version: 'v', key: ''}, {version: 'v', extra: 1}]) assert.equal(ok(bad).ok, false, JSON.stringify(bad));
  const ctx = await approvalHub(); const {b} = await mixedSet(ctx); const q = await post(ctx, question({version: b.version_id}));
  await assert.rejects(ctx.h.gallery({thread_id: ctx.id, session: 'designer', op: 'agree', question_id: q.id, decision: 'x'}), e => e.status === 403);
  await ctx.h.close();
});

test('public approval projection and imported read-only approvals', async () => {
  const ctx = await approvalHub(); const {b} = await mixedSet(ctx); const q = await post(ctx, question({version: b.version_id}));
  const t = await ctx.h.thread(ctx.id), card = t.cards.find(c => c.id === q.id), pa = require('../app/gallery-approval.js').publicApproval(card);
  assert.deepEqual(pa.members, b.members); assert.equal(pa.read_only, false); assert.equal(pa.key, `approval:${card.mockups.group_id}`); assert.equal(pa.sources[b.members[0]], b.version_id); assert.equal(pa.sources[b.members[1]], t.gallery.versions[0].id, 'a reused card keeps its introducing version');
  assert.equal(JSON.stringify(pa).includes('k1'), false, 'retry key stays private');
  await ctx.h.updateThread(ctx.id, th => { th.cards.find(c => c.id === q.id).mockups.read_only = true; });
  await assert.rejects(agree(ctx, {question_id: q.id, decision: 'D', message_id: `card:${q.id}`}), e => e.status === 409);
  await assert.rejects(ctx.h.gallery({thread_id: ctx.id, session: 'lead', op: 'restore-agreed', question_id: q.id}), e => e.status === 409, 'read-only is checked before restore');
  await assert.rejects(require('../app/threads.js').press(ctx.h, ctx.id, q.id, {action: 'picked', value: 'Approve these mockups'}), e => e.status === 409, 'no press on an imported approval');
  assert.equal((await ctx.h.thread(ctx.id)).cards.find(c => c.id === q.id).answered, false);
  const next = await post(ctx, question({version: b.version_id, key: 'k2'})); assert.notEqual(next.id, q.id, 'an imported pending question does not block a new approval');
  await ctx.h.close();
});

test('historical agreed recovery stays Agreed; only explicit recover is provisional', async () => {
  const th = fixture(); th.cards.push({id: 'o', kind: 'artifact', format: 'mockup', plan: 'demo', artifact: 'o', title: 'o', width: 800, height: 600, at: '2000'});
  th.gallery = {versions: [{id: 'old', label: 'Agreed mockups', origin: 'recovery', members: ['o'], created_at: '2000'}], current: 'old', publications: {}, recoveries: {}, warning: null};
  assert.equal(gallery.view(th).versions[0].display_label, 'Agreed mockups');
  await gallery.accept(hub, th, {session: 'lead', op: 'recover', set: [{path: 'docs/plans/demo/artifacts/o.html', title: 'o', width: 800, height: 600}, {path: 'docs/plans/demo/artifacts/p.html', title: 'p', width: 800, height: 600}]});
  const v = gallery.view(th).versions; assert.equal(v[1].display_label, 'Recovered mockups'); assert.equal(v[1].label, 'Agreed mockups');
});

test('chat agreement is fenced by time and by a newer approval', async () => {
  const ctx = await approvalHub(); const {b} = await mixedSet(ctx); const chat = require('../app/chat.js'); const original = chat.chatWithSnapshot;
  let at = '2000-01-01T00:00:00.000Z';
  chat.chatWithSnapshot = async () => ({result: {items: [{id: 'u-old', session: 'lead', type: 'human', at, text: 'ok'}]}});
  try {
    const q = await post(ctx, question({version: b.version_id}));
    await assert.rejects(agree(ctx, {question_id: q.id, decision: 'D', message_id: 'u-old'}), e => e.status === 409 && /predates/.test(e.message), 'a message from before the proposal is not agreement');
    assert.equal((await ctx.h.thread(ctx.id)).gallery.agreements?.[q.id], undefined);
    at = '2099-01-01T00:00:00.000Z';
    const c = await publishVia(ctx, 'rc', [entry('p3')]); // header moved on; the old question is still open
    await ctx.h.updateThread(ctx.id, t => { require('../app/cards.js').retractCard(t.cards.find(x => x.id === q.id), 'lead', 'x'); });
    const q2 = await post(ctx, question({version: c.version_id, key: 'k2'}));
    await ctx.h.updateThread(ctx.id, t => { delete t.cards.find(x => x.id === q.id).retracted_at; t.cards.find(x => x.id === q.id).answered = false; });
    await assert.rejects(agree(ctx, {question_id: q.id, decision: 'D', message_id: 'u-old'}), e => e.status === 409 && /supersedes/.test(e.message));
    assert.equal((await agree(ctx, {question_id: q2.id, decision: 'D', message_id: 'u-old'})).replay, false);
  } finally { chat.chatWithSnapshot = original; }
  await ctx.h.close();
});
test('CLI prints exact initial and replay question receipts', async () => {
  const http = require('node:http'), {spawn} = require('node:child_process'), path = require('node:path'), fs = require('node:fs');
  const dir = await require('../../test-support/run-dir').makeTemp('q-receipt-'); const file = path.join(dir, 'q.json'); fs.writeFileSync(file, JSON.stringify(question({version: 'gv-current'})));
  const bodies = [{id: 'q1', kind: 'question', mockups: {group_id: 'ga-1', version_id: 'gv-current', members: [{id: 'c1', version_id: 'gv-current'}, {id: 'c2', version_id: 'gv-old'}], files: [{id: 'c1', path: 'p/c1.html', title: 'c1', width: 800, height: 600}]}}, {id: 'q1', kind: 'question', group_id: 'ga-1', version_id: 'gv-current', members: ['c1', 'c2'], files: [{id: 'c1', path: 'p/c1.html', title: 'c1', width: 800, height: 600}], replay: true}];
  const server = http.createServer((req, res) => { req.resume(); res.writeHead(200); res.end(JSON.stringify(bodies.shift())); }); await new Promise(r => server.listen(0, '127.0.0.1', r));
  const run = () => new Promise(resolve => { const p = spawn(process.execPath, [path.resolve(__dirname, '../app/card.js'), 'question', file], {env: {...process.env, WHEELCHAIR_SESSION_TOKEN: 't', WHEELCHAIR_MACHINE_URL: `http://127.0.0.1:${server.address().port}`}}); let out = '', err = ''; p.stdout.on('data', x => out += x); p.stderr.on('data', x => err += x); p.on('close', code => resolve({code, out, err})); });
  try {
    const first = await run(), again = await run(); assert.equal(first.code, 0, first.err);
    assert.deepEqual(JSON.parse(first.out), {id: 'q1', kind: 'question', group_id: 'ga-1', version_id: 'gv-current', members: ['c1', 'c2'], files: [{id: 'c1', path: 'p/c1.html', title: 'c1', width: 800, height: 600}], replay: false});
    assert.deepEqual(JSON.parse(again.out), {id: 'q1', kind: 'question', group_id: 'ga-1', version_id: 'gv-current', members: ['c1', 'c2'], files: [{id: 'c1', path: 'p/c1.html', title: 'c1', width: 800, height: 600}], replay: true});
  } finally { await new Promise(r => server.close(r)); }
});
test('Advance keeps local publication metadata, so replay and caption conflict still work', async () => {
  const t = fixture(); result(t,'r1',[entry('one'),entry('two')]);
  const first = await gallery.accept(hub,t,{...request('r1'),caption:'Original caption'});
  result(t,'r2',[{card:first.members[0]},entry('three')]); const second = await gallery.accept(hub,t,request('r2'));
  const v = t.gallery.versions.find(x => x.id === first.version_id), local = structuredClone(v);
  assert.equal(v.publication_meta.caption,'Original caption'); assert.ok(v.result_id);
  // The incoming file carries only the allowlisted public fields of the same two versions, and no private ones.
  const payload = {members:t.cards.filter(gallery.isMockupCard).map(({id,kind,plan,artifact,title,width,height,at}) => ({id,kind,plan,artifact,title,width,height,format:'mockup',at})),
    versions:t.gallery.versions.map(({id,label,origin,created_at,members,prev_version_id,baseline,delta,reply_id}) => ({id,label,origin,created_at,members,prev_version_id,baseline,delta,reply_id})), current:null};
  const before = t.gallery.current; gallery.mergeIncoming(t,payload);
  assert.deepEqual(t.gallery.versions.find(x => x.id === first.version_id),local); assert.equal(t.gallery.current,before);
  assert.deepEqual(await gallery.accept(hub,t,{...request('r1'),caption:'Original caption'}),{...first,replay:true,reply_id:first.reply_id,reply_key:first.reply_key});
  assert.equal(t.gallery.current,second.version_id,'a replay does not move the current pointer');
  await assert.rejects(gallery.accept(hub,t,{...request('r1'),caption:'Different caption'}),{status:409});
  // A version new to this thread carries nothing private.
  const fresh = {id:'gv-new',label:null,origin:'publication',created_at:'2020-01-01T00:00:00.000Z',members:[first.members[0]]};
  gallery.mergeIncoming(t,{members:payload.members,versions:[...payload.versions,fresh],current:null});
  assert.deepEqual(Object.keys(t.gallery.versions.find(x => x.id === 'gv-new')).sort(),['created_at','id','label','members','origin']);
});
test('Advance orders the version union by time, so a reused screen keeps its introducing version', () => {
  const card = id => ({id,kind:'artifact',plan:'demo',artifact:id,title:id,format:'mockup',width:800,height:600,at:'2020-01-01T00:00:00.000Z'});
  const ver = (id, n, members, extra = {}) => ({id,label:null,origin:'publication',created_at:`2020-01-01T00:00:0${n}.000Z`,members,...extra});
  const t = {cards:[], gallery:null};
  const shared = ver('gv-shared',1,['old-screen']), later = ver('gv-local',2,['old-screen','local-screen'],{result_id:'private-result',publication_meta:{caption:'Mine',reply_to:null,notes:{}}}), newer = ver('gv-incoming',3,['old-screen','new-screen']);
  const members = ['old-screen','local-screen','new-screen'].map(card);
  gallery.install(t,{members,versions:[shared,later],current:'gv-local'});
  gallery.mergeIncoming(t,{members,versions:[shared,newer],current:'gv-incoming'});
  assert.deepEqual(t.gallery.versions.map(v => v.id),['gv-shared','gv-local','gv-incoming']);
  assert.equal(gallery.view(t).sources['old-screen'],'gv-shared');
  assert.equal(t.gallery.versions[1].result_id,'private-result'); assert.equal(t.gallery.versions[1].publication_meta.caption,'Mine');
  assert.deepEqual(t.gallery.versions[1].members,['old-screen','local-screen']);
});

// ---- Remediation 2: supersession fence, imported baseline restore, exact file metadata ----
test('a newer proposal fences press, typed and chat evidence on an older question, even after an Approve press closed it', async () => {
  const ctx = await approvalHub(); const {a, b} = await mixedSet(ctx); const threads = require('../app/threads.js');
  const chat = require('../app/chat.js'), original = chat.chatWithSnapshot;
  chat.chatWithSnapshot = async () => ({result: {items: [{id: 'u-9', session: 'lead', type: 'human', at: '2099-01-01T00:00:01.000Z', text: 'approve'}]}});
  try {
    const old = await post(ctx, question({version: b.version_id}));
    await threads.press(ctx.h, ctx.id, old.id, {action: 'picked', value: 'Approve these mockups'}); // closes the old card
    const c = await publishVia(ctx, 'rc', [entry('phone3'), {card: a.members[1]}]);
    const fresh = await post(ctx, question({version: c.version_id, key: 'k2'})); // newer, still pending
    const before = (await ctx.h.thread(ctx.id)).gallery.current;
    await assert.rejects(agree(ctx, {question_id: old.id, decision: 'D'}), e => e.status === 409 && /newer mockup approval/.test(e.message), 'press evidence');
    await assert.rejects(agree(ctx, {question_id: old.id, decision: 'D', message_id: 'u-9'}), e => e.status === 409, 'chat evidence');
    await assert.rejects(agree(ctx, {question_id: old.id, decision: 'D', message_id: `card:${old.id}`}), e => e.status === 409, 'typed evidence');
    let t = await ctx.h.thread(ctx.id);
    assert.equal(t.gallery.current, before, 'current never rolls back through the stale card'); assert.equal(t.gallery.agreements?.[old.id], undefined);
    assert.equal(t.cards.find(x => x.id === fresh.id).answered, false, 'the newer question stays pending');
    // typed answer on an older question is fenced too
    await threads.press(ctx.h, ctx.id, fresh.id, {action: 'answered', value: 'yes'});
    const newest = await publishVia(ctx, 'rd', [entry('p4')]); await post(ctx, question({version: newest.version_id, key: 'k3'}));
    await assert.rejects(agree(ctx, {question_id: fresh.id, decision: 'D', message_id: `card:${fresh.id}`}), e => e.status === 409);
    const beforeWithdrawal = (await ctx.h.thread(ctx.id)).gallery.current;
    // supersession is permanent: withdrawing the newer proposal does not revive the older unpromoted one
    await ctx.h.updateThread(ctx.id, th => { const n = th.cards.filter(x => x.kind === 'question' && x.mockups).at(-1); n.retracted_at = 'x'; });
    await assert.rejects(agree(ctx, {question_id: fresh.id, decision: 'D', message_id: `card:${fresh.id}`}), e => e.status === 409 && /newer mockup approval/.test(e.message), 'after withdrawal');
    assert.equal((await ctx.h.thread(ctx.id)).gallery.current, beforeWithdrawal);
    // an exact replay of a previously recorded agreement stays idempotent despite later proposals
    const last = await post(ctx, question({version: newest.version_id, key: 'k5'})); await threads.press(ctx.h, ctx.id, last.id, {action: 'picked', value: 'Approve these mockups'});
    const ok = await agree(ctx, {question_id: last.id, decision: 'D'}); assert.equal(ok.replay, false);
    await post(ctx, question({version: ok.version_id, key: 'k4'}));
    const snapshot = JSON.stringify((await ctx.h.thread(ctx.id)).gallery);
    const again = await agree(ctx, {question_id: last.id, decision: 'x'}); assert.equal(again.replay, true);
    assert.equal(JSON.stringify((await ctx.h.thread(ctx.id)).gallery), snapshot, 'replay changes nothing');
  } finally { chat.chatWithSnapshot = original; }
  await ctx.h.close();
});
test('the proposal receipt and its exact replay list the same ordered files; the agreement receipt equals them', async () => {
  const ctx = await approvalHub(); const {a, b} = await mixedSet(ctx);
  const q = await post(ctx, question({members: [b.members[0], a.members[1], a.members[0]]}));
  const expected = [[b.members[0], 'docs/plans/demo/artifacts/phone2.html', 'phone2'], [a.members[1], 'docs/plans/demo/artifacts/desktop.html', 'desktop'], [a.members[0], 'docs/plans/demo/artifacts/phone.html', 'phone']];
  assert.deepEqual(q.mockups.files.map(f => [f.id, f.path, f.title]), expected); assert.deepEqual(q.mockups.files.map(f => [f.width, f.height]), [[800, 600], [800, 600], [800, 600]]);
  assert.equal(JSON.stringify(q.mockups.files).includes('k1'), false, 'no retry key');
  const replayed = await post(ctx, question({members: [b.members[0], a.members[1], a.members[0]]})); assert.equal(replayed.id, q.id); assert.deepEqual(replayed.files, q.mockups.files);
  await publishVia(ctx, 'rz', [entry('later')]); assert.deepEqual((await post(ctx, question({members: [b.members[0], a.members[1], a.members[0]]}))).files, q.mockups.files, 'a later publication does not change a replayed proposal');
  await require('../app/threads.js').press(ctx.h, ctx.id, q.id, {action: 'picked', value: 'Approve these mockups'});
  const r = await agree(ctx, {question_id: q.id, decision: 'D'});
  assert.deepEqual(r.files, q.mockups.files, 'the agreement receipt equals the proposal files');
  assert.deepEqual(Object.keys(r.files[0]).sort(), ['height', 'id', 'path', 'title', 'width']);
  assert.deepEqual((await agree(ctx, {question_id: q.id, decision: 'x'})).files, r.files, 'a replay carries the same files');
  await ctx.h.close();
});
test('imported v5 agreed B with later current C: the lead restores B as baseline; imported cards stay read-only', async () => {
  const ctx = await approvalHub(); const threads = require('../app/threads.js'), groups = require('../app/handoff-groups.js');
  const {a, b} = await mixedSet(ctx); // versions A=a, B=b; B is the agreed design
  const q = await post(ctx, question({version: b.version_id}));
  await ctx.h.updateThread(ctx.id, th => { // rebuild the question as an imported, read-only former approval with no proof
    th.cards = th.cards.filter(c => c.id !== q.id); delete th.gallery.agreements;
    groups.apply(th, {replies: [], agreements: [{question_id: q.id, group_id: 'ga-imp', version_id: b.version_id, at: '2026-01-01T00:00:00.000Z'}], approvals: [{id: q.id, group_id: 'ga-imp', mode: 'version', version_id: b.version_id, question: 'Approve?', options: [{id: 'approve', label: 'Approve', consequence: 'x'}], members: b.members.map(id => ({id, version_id: b.version_id})), proposed_at: '2026-01-01T00:00:00.000Z', settled_version_id: b.version_id, state: 'answered', at: '2026-01-01T00:00:00.000Z', answered_value: 'Approve'}]});
  });
  const c = await publishVia(ctx, 'rc', [entry('later')]); // later current C
  let t = await ctx.h.thread(ctx.id); assert.equal(t.gallery.current, c.version_id);
  const lead = body => ctx.h.gallery({thread_id: ctx.id, session: 'lead', ...body});
  for (const body of [{op: 'agree', question_id: q.id, decision: 'D', message_id: `card:${q.id}`}, {op: 'restore-agreed', question_id: q.id}]) await assert.rejects(lead(body), e => e.status === 409);
  await assert.rejects(threads.press(ctx.h, ctx.id, q.id, {action: 'picked', value: 'Approve'}), e => e.status === 409);
  // refused or ambiguous baselines leave current unchanged
  for (const body of [{version_id: c.version_id}, {version_id: 'gv-missing'}, {}, {version_id: b.version_id, group_id: 'ga-other'}]) {
    await assert.rejects(lead({op: 'restore-baseline', ...body}), e => [422].includes(e.status));
    assert.equal((await ctx.h.thread(ctx.id)).gallery.current, c.version_id);
  }
  await assert.rejects(ctx.h.gallery({thread_id: ctx.id, session: 'designer', op: 'restore-baseline', version_id: b.version_id}), e => e.status === 403);
  await ctx.h.updateThread(ctx.id, th => { th.cards.find(x => x.id === b.members[0]).retracted_at = 'x'; });
  await assert.rejects(lead({op: 'restore-baseline', version_id: b.version_id}), e => e.status === 409);
  assert.equal((await ctx.h.thread(ctx.id)).gallery.current, c.version_id, 'a withdrawn member refuses and changes nothing');
  await ctx.h.updateThread(ctx.id, th => { delete th.cards.find(x => x.id === b.members[0]).retracted_at; });
  const r = await lead({op: 'restore-baseline', version_id: b.version_id, group_id: 'ga-imp'});
  assert.deepEqual([r.version_id, r.group_id, r.members, r.restored, r.replay], [b.version_id, 'ga-imp', b.members, true, false]);
  assert.deepEqual(r.files.map(f => f.path), ['docs/plans/demo/artifacts/phone2.html', 'docs/plans/demo/artifacts/desktop.html']);
  t = await ctx.h.thread(ctx.id); assert.equal(t.gallery.current, b.version_id);
  assert.equal(t.cards.find(x => x.id === q.id).answered_value, 'Approve'); assert.equal(Object.keys(t.gallery.agreements).length, 1, 'no agreement or question was created or changed');
  assert.equal((await lead({op: 'restore-baseline', version_id: b.version_id})).restored, false, 'repeat is a no-op');
  const replies = t.gallery.replies.length;
  const next = await publishVia(ctx, 'reopen', [{card: b.members[0]}, entry('desktop-final')]); t = await ctx.h.thread(ctx.id);
  const version = t.gallery.versions.find(v => v.id === next.version_id), view = gallery.view(t);
  assert.equal(version.prev_version_id, b.version_id); assert.deepEqual(version.delta.added, [next.members[1]]); assert.deepEqual(version.delta.removed, [b.members[1]]);
  assert.deepEqual(view.replies.at(-1).added, [next.members[1]]); assert.deepEqual(view.versions.find(v => v.id === next.version_id).changed, [next.members[1]]); assert.equal(t.gallery.replies.length, replies + 1);
  assert.equal(JSON.stringify(r).includes('imported'), false, 'no import proof in the receipt');
  await ctx.h.close();
});
test('CLI builds the baseline restore request', () => {
  const {galleryInput} = require('../app/card.js');
  assert.deepEqual(galleryInput('restore-baseline', 'gv-1', []), {op: 'restore-baseline', version_id: 'gv-1'});
  assert.deepEqual(galleryInput('restore-baseline', 'gv-1', ['--group', 'ga-1']), {op: 'restore-baseline', version_id: 'gv-1', group_id: 'ga-1'});
  assert.throws(() => galleryInput('restore-baseline', 'gv-1', ['--bogus', 'x']), /usage/);
});
test('publish normalizes trailing .html on manifest artifact names and accepts notes under either key', async () => {
  const calls = [];
  const hub = {client: {call: async (_m, _p, _meth, body) => { calls.push(body.files); return {ok: true}; }}};
  const t = {
    id: 't1', machine: 'm1', slug: 'demo', project: '/p', worktree: '/work',
    sessions: [
      {name: 'lead', role: 'lead', live: true},
      {name: 'designer', role: 'designer', started_by: 'lead'},
    ],
    cards: [{
      id: 'res-html', kind: 'result', session: 'designer', task: 'mockups', outcome: 'done',
      manifest: [{artifact: 'mockup-home.html', title: 'Home', width: 390, height: 844}],
    }],
  };
  const out = await gallery.accept(hub, t, {session: 'lead', op: 'publish', result_id: 'res-html', caption: 'Screens', notes: {'mockup-home.html': 'Updated layout'}});
  assert.equal(out.members.length, 1);
  assert.deepEqual(calls, [['artifacts/mockup-home.html']]);
  assert.equal(t.cards.find(c => c.id === out.members[0]).artifact, 'mockup-home');
  assert.equal(t.gallery.replies[0].notes[out.members[0]], 'Updated layout');
});

test('finished round approval is refused without changing either gallery', async () => {
  const approval = require('../app/gallery-approval.js');
  const q = { id: 'q-old', kind: 'question', retracted_at: '2026-01-02T00:00:00Z', mockups: { members: [] } };
  const t = { cards: [q, { id: 'boundary', kind: 'round' }], round: { n: 2, card: 'boundary' }, rounds: [{ n: 1, gallery_current: 'old' }], gallery: { versions: [], current: null } };
  await assert.rejects(approval.transition(null, t, { op: 'agree', question_id: q.id, decision: 'yes' }, {}, null), /withdrawn/);
  assert.equal(t.gallery.current, null);
  assert.equal(t.rounds[0].gallery_current, 'old');
});

test('first publication in a new round has an initial baseline', () => {
  const t = require('./helpers/finished-round.js').finishedRound();
  t.slug = 'second';
  const out = gallery.publish(t, { result: { id: 'new-result' }, checked: [{ newCard: { kind: 'artifact', format: 'mockup', plan: 'second', artifact: 'new', title: 'New', width: 800, height: 600 } }], meta: {} }, '2026-01-03T00:00:00Z');
  const version = t.gallery.versions.find(v => v.id === out.version_id);
  assert.equal(version.baseline, 'initial');
  assert.equal(t.gallery.replies.at(-1).kind, 'initial');
  assert.equal(t.rounds[0].gallery_current, 'gv-1');
});
