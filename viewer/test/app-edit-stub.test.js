'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub.js');
const { stubParts, joinStubContext } = require('../app/threads.js');
const { api, card, close, event, setup, thread, waitForHubEffect } = require('./helpers/app.js');
const post = (c, route, body) => api(c, route, { method: 'POST', body });
const put = (c, id, body) => api(c, `/threads/${id}/stub`, { method: 'PUT', body });
const create = async (c, input = {}) => (await post(c, '/threads', { project: '/tmp/project', stub: true, message: 'Original', ...input })).body;
const upload = (c, id, body) => post(c, `/threads/${id}/stub-attachments`, body);
const chat = async (c, id) => (await api(c, `/threads/${id}/chat`)).body.thread;
async function run(fn) { const c = await setup(); try { await fn(c); } finally { await close(c); } }
async function mutate(c, id, fn) { const hub = new Hub({ stateDir: c.state }); const t = await hub.thread(id); fn(t); await hub.save(t); }

test('1, 3, 6–8: saved stub edits, title validation, text and uploads', async () => run(async c => {
  const literal = 'one\n\n\nthree\n[attached: /fake/path]';
  const t = await create(c, { message: literal });
  assert.deepEqual(t.stub_attachments, []);
  assert.deepEqual([(await chat(c,t.id)).stub_text, (await chat(c,t.id)).stub_attachments], [literal, []]);
  let r = await put(c,t.id,{title:'  New\n  title ',context:literal});
  assert.equal(r.status,200); assert.deepEqual([r.body.title,r.body.stub_text,r.body.stub_attachments],['New title',literal,[]]); assert.ok(r.body.updated_at);
  assert.equal((await put(c,t.id,{title:'x'.repeat(81),context:literal})).status,400);
  await upload(c,t.id,{paths:[' /file '],done:true});
  assert.deepEqual([(await chat(c,t.id)).stub_text,(await chat(c,t.id)).stub_attachments],[literal,['/file']]);
  r = await put(c,t.id,{title:'Again',context:literal});
  assert.deepEqual([r.body.context,r.body.stub_text,r.body.stub_attachments],[literal+'\n\n[attached: /file]',literal,['/file']]);
}));

test('2, 4, 7: parent stub retains card, long title and literal attachment', async () => run(async c => {
  const parent = await thread(c); const title = 'Long '.repeat(20); const summary = 'Words\n[attached: /fake/path]';
  const result = await card(c,parent.id,parent.sessions[0].name,{kind:'stub',title,summary,depends_on_parent:false});
  assert.equal(result.status,202);
  const before = await chat(c,parent.id); const historical = before.cards.find(x=>x.kind==='stub');
  const id = historical.thread_id; const child = await chat(c,id);
  assert.deepEqual([child.stub_attachments,child.stub_text],[[],summary]);
  const edited = await put(c,id,{title:child.title,context:'Changed'});
  assert.equal(edited.status,200); assert.equal(edited.body.title,child.title); assert.ok(child.title.length>80);
  assert.deepEqual((await chat(c,parent.id)).cards.find(x=>x.kind==='stub'),historical);
}));

test('5, 9, 10, 12–16: legacy, validation, guards and conflicts', async () => run(async c => {
  const t = await create(c,{files:1});
  await mutate(c,t.id,x=>{delete x.stub_attachments; x.context='Text\n\n[attached: /old/a]';});
  await upload(c,t.id,{paths:['/new/b']});
  assert.deepEqual((await chat(c,t.id)).stub_attachments,['/old/a','/new/b']);
  let r = await put(c,t.id,{title:'Title',context:'Text'}); assert.equal(r.status,200); assert.deepEqual(r.body.stub_attachments,['/old/a','/new/b']);
  const direct = await create(c); await mutate(c,direct.id,x=>{delete x.stub_attachments; x.context='Text\n\n[attached: /old/a]';});
  assert.deepEqual((await put(c,direct.id,{title:'Direct',context:'Changed'})).body.stub_attachments,['/old/a']);
  assert.deepEqual((await chat(c,direct.id)).stub_attachments,['/old/a']);
  const legacy = await create(c); await mutate(c,legacy.id,x=>{delete x.stub_attachments; x.context='Text\n\n[attached: /old/a]';});
  await upload(c,legacy.id,{paths:[],done:true}); assert.deepEqual((await chat(c,legacy.id)).stub_attachments,['/old/a']);
  const pending = await create(c,{message:'Text',files:1});
  await upload(c,pending.id,{paths:['/later'],done:true});
  r=await put(c,pending.id,{title:pending.title,context:'Changed',expected_text:'Text'}); assert.equal(r.status,200); assert.deepEqual(r.body.stub_attachments,['/later']);
  r=await put(c,pending.id,{title:'Mine',context:'mine',expected_text:'Text'}); assert.equal(r.status,409); assert.deepEqual([r.body.conflict,r.body.title,r.body.stub_text,r.body.stub_attachments],[true,pending.title,'Changed',['/later']]); assert.ok(r.body.context && r.body.updated_at && r.body.detail && r.body.error);
  assert.equal((await put(c,pending.id,{title:'Mine',context:'',expected_title:'wrong'})).status,409);
  assert.equal((await put(c,pending.id,{title:'Mine',context:'  '})).status,200);
  const empty = await create(c,{message:'',files:1,title:'file'}); assert.equal((await put(c,empty.id,{title:'file',context:''})).status,200);
  await upload(c,empty.id,{paths:[],done:true}); assert.equal((await put(c,empty.id,{title:'file',context:' '})).status,400);
  await mutate(c,empty.id,x=>{delete x.title; x.stub_attachments=['/a']; x.context='[attached: /a]';}); assert.equal((await put(c,empty.id,{title:'',context:''})).status,400);
  for (const body of [{title:1,context:'x'},{title:'x',context:1},{title:'x',context:'x',expected_title:1},{title:'x',context:'x',expected_text:null},{title:'  ',context:'x'}]) assert.equal((await put(c,t.id,body)).status,400);
  assert.equal((await put(c,'unknown',{title:'x',context:'x'})).status,404);
  for (const change of [x=>{x.sessions=[{name:'a'}]},x=>{x.archived=true},x=>{x.handed_off={}},x=>{x.stub=false},x=>{x.package_of='p'}]) {
    const guarded=await create(c); await mutate(c,guarded.id,change); assert.equal((await put(c,guarded.id,{title:'x',context:'x'})).status,409);
  }
}));

test('11, 16–18: addition, opening and downstream views', async () => run(async c => {
  const t=await create(c,{message:'Original',files:1}); await upload(c,t.id,{paths:['/a'],done:true});
  await mutate(c,t.id,x=>{x.commits=['abc123'];});
  const parent=await thread(c); const added=await card(c,parent.id,parent.sessions[0].name,{kind:'stub',title:'Addition',summary:'Extra',depends_on_parent:false,adds_to:t.id}); assert.equal(added.status,202);
  let latest=await chat(c,t.id); let conflict=await put(c,t.id,{title:'Edited',context:'Original',expected_text:'Original'}); assert.equal(conflict.status,409); assert.equal(conflict.body.stub_text,latest.stub_text);
  const edited=await put(c,t.id,{title:'Edited',context:latest.stub_text}); assert.equal(edited.status,200); assert.match(edited.body.context,/\[attached: \/a\]\n\nAdded from "/);
  assert.equal((await api(c,'/threads')).body.threads.find(x=>x.id===t.id).context,edited.body.context);
  assert.equal((await api(c,'/threads?view=list')).body.threads.find(x=>x.id===t.id).title,'Edited');
  const board=(await api(c,'/boards?project=%2Ftmp%2Fproject')).body; assert.equal(board.items.find(x=>x.id===t.id).title,'Edited');
  latest=await chat(c,t.id); assert.deepEqual([latest.title,latest.context,latest.stub_text,latest.stub_attachments],['Edited',edited.body.context,edited.body.stub_text,['/a']]);
  const hub=new Hub({stateDir:c.state}); const peers=await hub.sessionRequest({action:'leads',calling_session:parent.sessions[0].name}); const peer=peers.leads.find(x=>x.thread===t.id); assert.equal(peer.title,'Edited'); assert.equal(peer.summary,edited.body.context);
  const opened=(await post(c,`/threads/${t.id}/open`,{})).body; await event(c,t.id,opened.sessions[0].name,'turn-ended');
  const submitted = await waitForHubEffect(() => c.machine.sessions.get(opened.sessions[0].name).submits?.[0], 'edited stub context delivery');
  assert.equal(submitted,`[wc:context stub] (saved from the New thread screen)\n${edited.body.context}\ncommits to cherry-pick: abc123`);
}));

test('attachment splitting removes only recorded occurrences and local blank lines', () => {
  assert.deepEqual(stubParts({context:'[attached: /a]\n\nText\n\n\nMore\n\n\n[attached: /a]\n\n\nAdded',stub_attachments:['/a']}),{text:'[attached: /a]\n\nText\n\n\nMore\n\nAdded',attachments:['/a']});
  assert.equal(joinStubContext('Text\n\nAlso came up in "other"\nExtra',['/a']),'Text\n\n[attached: /a]\n\nAlso came up in "other"\nExtra');
});
