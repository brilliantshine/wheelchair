'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { publish } = require('../app/comparison-delivery.js');

function fixture() {
  let state = {id:'thread', machine:'machine', local_run_id:'run', sessions:[{name:'sharer', role:'sub-lead', local_run_id:'run', live:false}], cards:[]};
  let lock = Promise.resolve(), saves = 0, resolutions = 0;
  const hub = {runningHandoffOps:new Set(), withThread(id, fn) { const p = lock.then(fn, fn); lock = p.catch(() => {}); return p; }, async thread() { return structuredClone(state); }, async save(t) { state = structuredClone(t); saves++; }};
  const adapters = {authenticate:async request => request.machine, resolve:async (machine,p) => { resolutions++; return {machine, thread_id:p.thread_id, local_run_id:p.local_run_id, checkpoint_id:p.checkpoint_id, result_id:p.result_id, sharing_session:p.sharing_session, byline:'Build · T3', bindings:{}}; }, verifyAuthority:(t,a) => ['result', 'result-empty', 'result-next'].includes(a.result_id), verifyBinding:(t,a,e) => e.mockup.member_id === 'good' ? {member:'good', availability:'available', privateBinding:{sha:'trusted'}} : e.mockup.member_id === 'temporary' ? {member:'temporary', availability:'retryable', reason:'Temporarily unavailable', privateBinding:{sha:'trusted'}} : null};
  const payload = {version:1,thread_id:'thread',local_run_id:'run',sharing_session:'sharer',checkpoint_id:'checkpoint',result_id:'result',shared_at:'2026-12-09T00:00:00Z',sequence:1,order:2,entries:[{id:'one',screen:'Thread',screenshot:{file:'0-wc-comparison-abc.png'},mockup:{member_id:'good'},observations:[{type:'gap',id:'private-gap'},{type:'gap',id:'private-gap'},{type:'match'}]}]};
  return {hub, adapters, payload, send:(p=payload, request={machine:'machine'}) => publish(hub,request,p,adapters), get state(){return state;}, set state(x){state=x;}, get saves(){return saves;}, get resolutions(){return resolutions;}};
}

test('authenticated authority, active run and ended enrolled sharer', async () => {
  const f=fixture(); await assert.rejects(f.send(f.payload,{machine:'other'}), {status:403});
  const wrong=structuredClone(f.payload); wrong.result_id='forged'; await assert.rejects(f.send(wrong), {status:403});
  assert.equal((await f.send()).ok,true);
  const journalPayload = fixture();
  journalPayload.payload.shared_at = Date.parse('2026-12-09T01:00:00Z');
  await journalPayload.send();
  assert.equal(journalPayload.state.comparison_groups[0].shared_at, '2026-12-09T01:00:00.000Z');
});
test('atomic publication, concurrent replay and immutable digest', async () => {
  const f=fixture(); const [a,b]=await Promise.all([f.send(),f.send()]); assert.deepEqual(a,b); assert.equal(f.saves,1);
  assert.equal(f.state.cards.length,1); assert.equal(f.state.comparison_groups.length,1); assert.equal(f.state.comparison_receipts.length,1);
  const e=f.state.comparison_groups[0].entries[0]; assert.equal(e.gap_count,1); assert.equal(e.status,'gaps'); assert.equal(e.built.card,a.receipt.entries[0].screenshot_card_id);
  const changed=structuredClone(f.payload); changed.summary='changed'; await assert.rejects(f.send(changed), {status:409});
  const wrongCheckpoint = { ...f.payload, checkpoint_id: 'different' };
  await assert.rejects(f.send(wrongCheckpoint), { status: 409 });
});
test('archive shares lock and sees committed owner and final file', async () => {
  const f=fixture(); let release; const blocked = new Promise(r => {release=r;});
  const held=f.hub.withThread('thread', async () => {await blocked;});
  const publication=f.send(); release(); await held; await publication;
  await f.hub.withThread('thread', async () => {const t=await f.hub.thread('thread'); t.kept_files=t.cards.filter(c=>c.kind==='image').map(c=>c.file); t.archived=true; await f.hub.save(t);});
  assert.deepEqual(f.state.kept_files,['0-wc-comparison-abc.png']); assert.equal(f.state.cards[0].session,'sharer');
});
test('freeze, archive and advance reject fresh admission but replay is read-only', async () => {
  for (const close of [t=>t.archived=true,t=>t.handed_off={},t=>t.local_run_id='new']) {
    const f=fixture(), first=await f.send(); const t=f.state; close(t); f.state=t;
    const saves=f.saves, resolutions=f.resolutions; assert.deepEqual(await f.send(),first); assert.equal(f.saves,saves); assert.equal(f.resolutions,resolutions);
    const fresh = { ...f.payload, result_id: 'result-next', checkpoint_id: 'other' };
    await assert.rejects(f.send(fresh), {status:409});
  }
  const moved = fixture();
  const receipt = await moved.send();
  const transferred = moved.state; transferred.machine = 'another-machine'; moved.state = transferred;
  assert.deepEqual(await moved.send(), receipt);
});
test('late invalid pair degrades and temporary exact binding stays private', async () => {
  const f=fixture(); f.payload.entries.push({id:'two',screen:'Settings',screenshot:{unavailable:'capture unavailable'},mockup:{member_id:'wrong-private'},observations:[{type:'difference'}]}, {id:'three',screen:'Today',screenshot:{unavailable:'capture unavailable'},mockup:{member_id:'temporary'}});
  await f.send(); const entries=f.state.comparison_groups[0].entries;
  assert.equal(entries[1].mockup.availability,'unavailable'); assert.equal(entries[2].mockup.availability,'retryable'); assert.equal(entries[2].mockup.privateBinding.sha,'trusted');
  assert.equal(JSON.stringify(f.state).includes('wrong-private'),false); assert.equal(JSON.stringify(f.state).includes('private-gap'),false);
});
test('ordered entries and no evidence terminal receipt', async () => {
  const f=fixture(); f.payload.entries.push({id:'two',screen:'Second',screenshot:{unavailable:'capture unavailable'}}); const a=await f.send(); assert.deepEqual(a.receipt.entries.map(e=>e.id),['one','two']);
  assert.equal(a.receipt.entries[1].mockup_status, 'unpaired');
  const p={...f.payload, result_id:'result-empty', checkpoint_id:'empty', entries:[]}; const b=await f.send(p); assert.equal(b.receipt.group_id,null); assert.deepEqual(b.receipt.entries,[]);
});
test('independent reports survive permanent and temporary outcomes', async () => {
  const f=fixture(); f.payload.entries[0].mockup={member_id:'bad'}; await f.send(); const p=structuredClone(f.payload); p.result_id='result-next'; p.checkpoint_id='next'; p.entries[0].mockup={member_id:'temporary'}; await f.send(p);
  assert.deepEqual(f.state.comparison_groups.map(g=>g.entries[0].mockup.availability),['unavailable','retryable']);
});


test('admits bounded labels and their sibling capture', async () => {
  const f = fixture();
  const label = 'x'.repeat(201);
  Object.assign(f.payload.entries[0], { screen: label, device: label, state: label });
  f.payload.entries.push({ id:'two', screen:'Short', screenshot:{file:'0-wc-comparison-two.png'} });
  await f.send();
  const entries = f.state.comparison_groups[0].entries;
  assert.deepEqual(entries.map(e => e.name), [label, 'Short']);
  assert.equal(entries[0].device, label); assert.equal(entries[0].state, label);
  assert.ok(entries.every(e => e.built.availability === 'available'));
});
