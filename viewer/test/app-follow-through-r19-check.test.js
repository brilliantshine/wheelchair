'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Hub } = require('../app/hub.js');
const { makeTemp } = require('../../test-support/run-dir.js');
const { api, card: postCard, close, event, setup, thread: makeThread } = require('./helpers/app.js');
const OLD = 'a'.repeat(40), NEW = 'b'.repeat(40), OTHER = 'c'.repeat(40);
const PR = 'https://github.com/o/r/pull/7', PR2 = 'https://github.com/o/s/pull/8';
const delay = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, t = 8000) { const end = Date.now() + t; while (Date.now() < end) { const v = await fn(); if (v) return v; await delay(25); } assert.fail('delivery timeout'); }
const stub = { kind:'stub', title:'Fix totals', summary:'Fix the check findings', depends_on_parent:true };
const options = [{id:'open',label:'Open a follow-up',consequence:'New thread'}, {id:'leave',label:'Leave it',consequence:'No change'}];
async function env(state = 'MERGED', multi = false) {
  const dir = await makeTemp('r19-gh-');
  await fs.writeFile(path.join(dir, 'gh'), `#!/bin/sh\ncase "$3" in */8) cat '${dir}/two.json';; *) cat '${dir}/one.json';; esac\n`, { mode:0o755 });
  const oldPath = process.env.PATH; process.env.PATH = `${dir}:${oldPath}`;
  const context = await setup({env:{WHEELCHAIR_QUIET_GRACE_MS:'1500',WHEELCHAIR_QUEUE_RETRY_MS:'25'}});
  const hub = new Hub({stateDir:context.state});
  const made = await makeThread(context), id = made.id, lead = made.sessions[0].name;
  const setView = (head = OLD, s = state, file = 'one') => fs.writeFile(path.join(dir, `${file}.json`), JSON.stringify({state:s,headRefOid:head,headRefName:`wc/${id}`,baseRefName:'main',mergeStateStatus:'CLEAN',statusCheckRollup:[]}));
  await setView(); await setView(OTHER, state, 'two');
  const saved = structuredClone(await hub.thread(id));
  if (multi) saved.multi_repo = {primary:'one',repos:[{alias:'one',path:'/tmp/one',default_branch:'main',origin_slug:'o/r'},{alias:'two',path:'/tmp/two',default_branch:'main',origin_slug:'o/s'}]};
  const prs = [{repo:'one',pr_url:PR,head:OLD},{repo:'two',pr_url:PR2,head:OTHER}];
  const doneHead = multi ? require('../app/multi-repo.js').compositeDoneHead(prs) : OLD;
  saved.cards.push({id:'prior-done',kind:'done',title:'Done',can_do:[],left_as_is:[],pr_url:PR,head:doneHead,verification:'quick',created_at:'2026-01-01T00:00:00Z',...(multi ? {prs} : {})});
  saved.cards.push({id:'broken-check',kind:'check',head:doneHead,update:'Try it',steps:[{where:'app',do:'Open totals',see:'Correct sum',agent:'broken',note:'off by one'}],created_at:'2026-01-02T00:00:00Z'});
  await hub.save(saved);
  const submits = () => context.machine.sessions.get(lead)?.raw_submits || context.machine.sessions.get(lead)?.submits || [];
  const deliver = async m => { for (let i=0;i<4 && !submits().some(x=>x.includes(m));i++) { assert.equal((await event(context,id,lead,'turn-ended')).status,202); await delay(50); } const t=await until(()=>submits().find(x=>x.includes(m)));
    // The fake machine observes the request before the hub saves its receipt,
    // and retryQueues clears `_watchdog_stalled` on a later tick after the
    // queue empties. Wait for both before taking a snapshot to seed cards.
    if (multi) await until(async () => {
      const s = (await hub.thread(id)).sessions.find(x => x.name === lead);
      return s.queue.length === 0 && !s._watchdog_stalled;
    });
    return {id:/\nid: (\S+)/.exec(t)[1],proof:/\nproof: (\S+)/.exec(t)[1]}; };
  const P = v => postCard(context,id,lead,v);
  const press = (card, action, value) => api(context,`/threads/${id}/cards/${card}/press`,{method:'POST',body:{action,value}});
  const check = async () => { assert.equal((await press('broken-check','fix')).status,202); return deliver('[card broken-check] fix what the check found'); };
  const offer = receipt => P({kind:'question',fits:'Check',question:'Open a follow-up?',options,leaning:'open',why:'Merged',consent:{record:receipt.id,proof:receipt.proof,actions:{open:'follow-up',leave:'none'}},follow_up:{option:'open',open:{title:stub.title,summary:stub.summary,depends_on_parent:stub.depends_on_parent}}});
  const yes = async receipt => { const o=await offer(receipt); assert.equal(o.status,202,JSON.stringify(o.body)); assert.equal((await press(o.body.id,'picked','Open a follow-up')).status,202); return deliver('picked: Open a follow-up'); };
  const newer = async () => { await setView(NEW); const r=await P({kind:'done',title:'Newer',can_do:[],left_as_is:[],pr_url:PR,head:NEW,verification:'quick'}); assert.equal(r.status,202,JSON.stringify(r.body)); return r.body.id; };
  return {hub,id,P,press,check,offer,yes,newer,setView,deliver,children:async ()=>(await hub.state.allThreads()).filter(t=>t.parent===id),done:async()=>{process.env.PATH=oldPath;await close(context);}};
}

test('open Check fixes with linked newer Done and refuses unrelated evidence', async () => {
 const f=await env('OPEN'); try {
  const receipt=await f.check();
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'working',action:'follow-up'})).status,422);
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'working',action:'fix'})).status,202);
  await f.setView(NEW);
  const linked=await f.P({kind:'done',title:'Fixed',can_do:[],left_as_is:[],pr_url:PR,head:NEW,verification:'quick',decision:{record:receipt.id,proof:receipt.proof}});
  assert.equal(linked.status,202,JSON.stringify(linked.body));
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'done',card:'prior-done'})).status,422);
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'done',card:linked.body.id})).status,202);
 } finally {await f.done();}
});

test('merged Check requires separate follow-up consent and creates one child', async () => {
 const f=await env(); try {
  const receipt=await f.check();
  assert.equal((await f.children()).length,0);
  assert.equal((await f.P(stub)).status,422);
  for (const action of ['fix','follow-up']) assert.equal((await f.P({kind:'disposition',...receipt,outcome:'working',action})).status,422);
  const yes=await f.yes(receipt);
  assert.equal((await f.P({kind:'disposition',...yes,outcome:'working',action:'fix'})).status,422);
  assert.equal((await f.P({kind:'disposition',...yes,outcome:'working',action:'follow-up'})).status,202);
  const linked={...stub,decision:{record:yes.id,proof:yes.proof}};
  const result=await f.P(linked); assert.equal(result.status,202,JSON.stringify(result.body));
  assert.equal((await f.P(linked)).status,409);
  assert.equal((await f.children()).length,1);
  assert.equal((await f.P({kind:'disposition',...yes,outcome:'done',card:result.body.id})).status,202);
 } finally {await f.done();}
});

for (const point of ['offer','working','stub']) test(`new Done before ${point} declines Check authority`, async () => {
 const f=await env(); try {
  const receipt=await f.check(); let yes;
  if (point !== 'offer') yes=await f.yes(receipt);
  if (point === 'stub') assert.equal((await f.P({kind:'disposition',...yes,outcome:'working',action:'follow-up'})).status,202);
  await f.newer();
  if (point === 'offer') assert.equal((await f.offer(receipt)).status,422);
  if (point === 'working') assert.equal((await f.P({kind:'disposition',...yes,outcome:'working',action:'follow-up'})).status,422);
  if (point === 'stub') assert.equal((await f.P({...stub,decision:{record:yes.id,proof:yes.proof}})).status,422);
  assert.equal((await f.children()).length,0);
 } finally {await f.done();}
});

test('changed PR and independent multi-repo heads guard starting a fix', async () => {
 const f=await env('OPEN',true); try {
  const receipt=await f.check();
  await f.setView(NEW,'OPEN','two');
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'working',action:'fix'})).status,422);
  await f.setView(OTHER,'OPEN','two');
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'working',action:'fix'})).status,202);
 } finally {await f.done();}
});

test('queued or dispatched Check notice cannot authorize a newer Done', async () => {
 const f=await env(); try {
  assert.equal((await f.press('broken-check','fix')).status,202);
  await f.newer();
  const receipt=await f.deliver('[card broken-check] fix what the check found');
  assert.equal((await f.offer(receipt)).status,422);
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'working',action:'fix'})).status,422);
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'stopped'})).status,202);
  assert.equal((await f.children()).length,0);
 } finally {await f.done();}
});

test('a newer unrelated Done cannot become the Check fix effect', async () => {
 const f=await env('OPEN'); try {
  const receipt=await f.check();
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'working',action:'fix'})).status,202);
  const unrelated=await f.newer();
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'done',card:unrelated})).status,422);
  await f.setView(OTHER);
  const linked=await f.P({kind:'done',title:'Too late',can_do:[],left_as_is:[],pr_url:PR,head:OTHER,verification:'quick',decision:{record:receipt.id,proof:receipt.proof}});
  assert.equal(linked.status,422);
 } finally {await f.done();}
});

test('Check Leave it remains a separate no-effect press', async () => {
 const f=await env(); try {
  assert.equal((await f.press('broken-check','leave')).status,202);
  assert.equal((await f.press('broken-check','fix')).status,422);
  assert.equal((await f.children()).length,0);
 } finally {await f.done();}
});

test('cosmetic Done preserves the accepted Check and its linked fix over HTTP', async () => {
 const f=await env('OPEN'); try {
  const receipt=await f.check();
  const cosmetic={kind:'done',title:'Clarified title',can_do:[],left_as_is:[],pr_url:PR,head:OLD,verification:'quick'};
  assert.equal((await f.P(cosmetic)).status,202);
  assert.equal((await f.P(cosmetic)).status,202);
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'working',action:'fix'})).status,202);
  await f.setView(NEW);
  const linked=await f.P({kind:'done',title:'Fixed',can_do:[],left_as_is:[],pr_url:PR,head:NEW,verification:'quick',decision:{record:receipt.id,proof:receipt.proof}});
  assert.equal(linked.status,202,JSON.stringify(linked.body));
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'done',card:linked.body.id})).status,202);
 } finally {await f.done();}
});

test('Check accepts reordered multi-repo cosmetic snapshot and links exactly one effect', async () => {
 const f=await env('MERGED',true); try {
  const receipt=await f.check();
  const state=structuredClone(await f.hub.thread(f.id));
  const prior=state.cards.find(c=>c.id==='prior-done');
  assert.deepEqual(prior.prs,[{repo:'one',pr_url:PR,head:OLD},{repo:'two',pr_url:PR2,head:OTHER}]);
  state.cards.push({...prior,id:'cosmetic-done',title:'Clarified',prs:[...prior.prs].reverse()});
  await f.hub.save(state);
  const yes=await f.yes(receipt);
  assert.equal((await f.P({kind:'disposition',...yes,outcome:'working',action:'follow-up'})).status,202);
  const linked={...stub,decision:{record:yes.id,proof:yes.proof}};
  const result=await f.P(linked); assert.equal(result.status,202,JSON.stringify(result.body));
  assert.equal((await f.P(linked)).status,409);
  assert.equal((await f.children()).length,1);
  assert.equal((await f.P({kind:'disposition',...yes,outcome:'done',card:result.body.id})).status,202);
 } finally {await f.done();}
});

for (const [point, change] of [['offer','member'],['working','url'],['stub','head']]) test(`multi-repo ${change} change refuses Check before ${point}`, async () => {
 const f=await env('MERGED',true); try {
  const receipt=await f.check(); let yes;
  if (point !== 'offer') yes=await f.yes(receipt);
  if (point === 'stub') assert.equal((await f.P({kind:'disposition',...yes,outcome:'working',action:'follow-up'})).status,202);
  const state=structuredClone(await f.hub.thread(f.id));
  const prior=state.cards.find(c=>c.id==='prior-done');
  const prs=structuredClone(prior.prs).reverse();
  if (change === 'member') prs.pop();
  if (change === 'url') prs[0].pr_url='https://github.com/o/s/pull/9';
  if (change === 'head') prs[0].head=NEW;
  state.cards.push({...prior,id:'changed-done',title:'Changed',prs});
  await f.hub.save(state);
  const response=point === 'offer' ? await f.offer(receipt) : point === 'working'
    ? await f.P({kind:'disposition',...yes,outcome:'working',action:'follow-up'})
    : await f.P({...stub,decision:{record:yes.id,proof:yes.proof}});
  assert.equal(response.status,422,JSON.stringify(response.body));
  assert.equal((await f.children()).length,0);
 } finally {await f.done();}
});

test('unanswered Check accepts cosmetic Done but rejects a changed PR URL', async () => {
 const f=await env('OPEN'); try {
  const cosmetic={kind:'done',title:'Clarified',can_do:[],left_as_is:[],pr_url:PR,head:OLD,verification:'quick'};
  assert.equal((await f.P(cosmetic)).status,202);
  assert.equal((await f.press('broken-check','fix')).status,202);
  const receipt=await f.deliver('[card broken-check] fix what the check found');
  // Serialize the replacement with background delivery through the serving hub.
  await f.setView(OLD,'OPEN','two');
  const replacement=await f.P({...cosmetic,pr_url:PR2});
  assert.equal(replacement.status,202,JSON.stringify(replacement.body));
  assert.equal((await f.P({kind:'disposition',...receipt,outcome:'working',action:'fix'})).status,422);
 } finally {await f.done();}
});
