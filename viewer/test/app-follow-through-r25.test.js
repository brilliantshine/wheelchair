'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Hub } = require('../app/hub.js');
const follow = require('../app/follow-through.js');
const { api, card, close, event, setup, thread } = require('./helpers/app.js');
const delay = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 12000) {
 const end = Date.now() + timeout;
 while (Date.now() < end) { const value = await fn(); if (value) return value; await delay(25); }
 assert.fail('timed out waiting for condition');
}
const stub = { title:'Export follow-up', summary:'Move export', depends_on_parent:false };
const detail = 'Title: "Export follow-up"\nSummary: "Move export"\nDepends on parent: no\nCommits: null\nGroup: null';
const question = () => ({kind:'question',fits:'Review',question:'Split?',options:[{id:'yes',label:'Split it off',consequence:detail},{id:'no',label:'Keep it here',consequence:'No change'}],leaning:'yes',why:'Scope',review_stub:{type:'split',option:'yes',stub}});
async function fixture(run) {
 const c=await setup({env:{WHEELCHAIR_QUEUE_RETRY_MS:'25',WHEELCHAIR_QUIET_GRACE_MS:'3000'}}), hub=new Hub({stateDir:c.state});
 try {
  const made=await thread(c,{cli:'claude'}), id=made.id, lead=made.sessions[0].name;
  const post=v=>card(c,id,lead,v), press=(q,value)=>api(c,`/threads/${id}/cards/${q}/press`,{method:'POST',body:{action:'answered',value}});
  const deliver=async marker=>{ const submits=()=>c.machine.sessions.get(lead).raw_submits || c.machine.sessions.get(lead).submits || []; for(let i=0;i<80;i++){const t=submits().find(x=>x.includes(marker)); if(t) return {id:/\nid: (\S+)/.exec(t)[1],proof:/\nproof: (\S+)/.exec(t)[1]}; if(i%10===0) await event(c,id,lead,'turn-ended'); await delay(25);} assert.fail('delivery timeout'); };
  await run({post,press,deliver,hub,id,lead,c});
 } finally {await close(c);}
}
test('review box requires exact receipt and classified saved child, once',()=>fixture(async f=>{
 const q=await f.post(question()); assert.equal(q.status,202);
 assert.equal((await f.press(q.body.id,'Yes, split it off')).status,202);
 const r=await f.deliver(`[card ${q.body.id}] answered:`);
 const disposition={kind:'disposition',id:r.id,outcome:'working',action:'follow-up',consent:'follow-up'};
 assert.notEqual((await f.post(disposition)).status,202);
 assert.notEqual((await f.post({...disposition,proof:'wrong'})).status,202);
 assert.equal((await f.post({...disposition,proof:r.proof})).status,202);
 assert.notEqual((await f.post({...disposition,proof:r.proof})).status,202);
 const child={kind:'stub',...stub,review_approval:q.body.id,decision:{record:r.id,proof:r.proof}};
 assert.notEqual((await f.post({...child,title:'Changed'})).status,202);
 assert.notEqual((await f.post({...child,review_approval:'wrong'})).status,202);
 assert.notEqual((await f.post({...child,review_approval:undefined})).status,202);
 const done=await f.post(child); assert.equal(done.status,202,JSON.stringify(done.body));
 assert.notEqual((await f.post(child)).status,202);
 assert.equal((await f.post({kind:'disposition',...r,outcome:'done',card:done.body.id})).status,202);
 assert.equal((await f.hub.state.allThreads()).filter(t=>t.parent===f.id).length,1);
}));
for(const text of ['No', 'Yes, if it includes import', 'Could we split it?', 'Yes, split another target']) test(`review box classified none: ${text}`,()=>fixture(async f=>{
 const q=await f.post(question()); await f.press(q.body.id,text); const r=await f.deliver(`[card ${q.body.id}] answered:`);
 assert.equal((await f.post({kind:'disposition',...r,outcome:'working',consent:'none'})).status,202);
 assert.notEqual((await f.post({kind:'disposition',...r,outcome:'working',action:'follow-up'})).status,202);
 assert.notEqual((await f.post({kind:'stub',...stub,review_approval:q.body.id,decision:{record:r.id,proof:r.proof}})).status,202);
 assert.equal((await f.hub.state.allThreads()).filter(t=>t.parent===f.id).length,0);
}));
test('pending typed approval survives restart only with the replacement receipt',()=>fixture(async f=>{
 const q=await f.post(question()); await f.press(q.body.id,'Yes, split it off'); const r=await f.deliver(`[card ${q.body.id}] answered:`);
 assert.equal((await f.post({kind:'disposition',...r,outcome:'working',action:'follow-up',consent:'follow-up'})).status,202);
 await event(f.c,f.id,f.lead,'turn-ended');
 f.c.machine.sessions.get(f.lead).running=false;
 const next=await until(async()=>{ await f.hub.pollDead(); const x=await api(f.c,`/threads/${f.id}/restart`,{method:'POST',body:{}}); return x.status===201 && x.body.name; });
 const submits=()=>f.c.machine.sessions.get(next)?.raw_submits || [];
 let context;
 try { context=await until(()=>submits().find(text=>text.startsWith('[wc:context restart]'))); }
 catch (error) { const saved=await f.hub.thread(f.id); console.error('restart diagnostic',JSON.stringify({submits:submits(),sessions:saved.sessions,record:follow.find(saved,r.id)})); throw error; }
 assert.ok(context.includes(r.id),context);
 const transferred=follow.find(await f.hub.thread(f.id),r.id);
 assert.equal(transferred.lead,next);
 assert.equal(transferred.awaiting_recovery,true);
 assert.equal(transferred.proof,undefined);
 assert.deepEqual(transferred.consent,{card:q.body.id,option:'yes',action:'follow-up',via:'box'});
 assert.equal(transferred.workflow.action,'follow-up');
 const post=v=>card(f.c,f.id,next,v), child={kind:'stub',...stub,review_approval:q.body.id,decision:{record:r.id,proof:r.proof}};
 assert.notEqual((await post(child)).status,202);
 const ended=await event(f.c,f.id,next,'turn-ended'); assert.equal(ended.status,202,JSON.stringify(ended.body));
 let text;
 try { text=await until(()=>submits().find(item=>item.startsWith('[wc:context follow-through]') && item.includes(r.id))); }
 catch (error) { const saved=await f.hub.thread(f.id); console.error('continuation diagnostic',JSON.stringify({submits:submits(),sessions:saved.sessions,record:follow.find(saved,r.id)})); throw error; }
 const receipt={id:/\nid: (\S+)/.exec(text)[1],proof:/\nproof: (\S+)/.exec(text)[1]};
 assert.equal(receipt.id,r.id); assert.notEqual(receipt.proof,r.proof);
 const resumed=follow.find(await f.hub.thread(f.id),r.id);
 assert.deepEqual(resumed.consent,transferred.consent);
 assert.equal(resumed.proof,receipt.proof);
 assert.notEqual((await post(child)).status,202);
 const accepted={...child,decision:{record:receipt.id,proof:receipt.proof}};
 const result=await post(accepted); assert.equal(result.status,202,JSON.stringify(result.body));
 assert.notEqual((await post(accepted)).status,202);
 assert.equal((await f.hub.state.allThreads()).filter(t=>t.parent===f.id).length,1);
 assert.equal((await post({kind:'disposition',...receipt,outcome:'done',card:result.body.id})).status,202);
}));
