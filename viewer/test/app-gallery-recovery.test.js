'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {Hub} = require('../app/hub.js');
const ops = require('../app/handoff-ops.js');
const gallery = require('../app/gallery.js');
const {makeTemp} = require('../../test-support/run-dir.js');
const sha = 'b'.repeat(40), parent = 'a'.repeat(40), before = 'c'.repeat(40), id = 'abcdef123456';
const plan = names => `# Mockups\nAgreed.\n${names.map(n => `- ${n} — ${n} (800 x 600)`).join('\n')}\n`;
const incoming = plan(['graphs/one.html','artifacts/two.html']);
async function fixture({slug='demo', previous=incoming, failure, current=false, cards=[], localHead} = {}) {
  const hub = new Hub({stateDir:await makeTemp('recovery-')}); await hub.state.init();
  const calls = []; let fail = failure;
  hub.client.handoff = async (_, input) => ({inspect:{worktree_exists:false,...(localHead?{local_head:localHead}:{})},known:{checked_out:[]},'claim-commit':{sha},'claim-push':{result:'landed'},running:{names:[]},'set-branch':{result:'ok'},reopen:{ok:true}})[input.action];
  hub.client.call = async (_, _path, _method, input) => { calls.push(input); if (fail && input.action === 'check-mockups' && (typeof fail !== 'object' || input.files.includes(fail.file))) { const e = new Error('injected'); e.status=typeof fail === 'object' ? fail.status : fail; fail=null; throw e; } if (input.action === 'read') { if (input.commit === before && previous instanceof Error) throw previous; return {content:input.commit === before ? previous : incoming}; } return {ok:true}; };
  hub.restartLead = async () => {};
  const thread = {id,machine:'hub',project:'/repo',slug,sessions:[],cards,pinned:{},checkout_sha:before,archived:true};
  if (current) thread.gallery={versions:[{id:'existing',label:null,origin:'publication',members:cards.map(c=>c.id),created_at:'2000'}],current:'existing',publications:{},recoveries:{},warning:null};
  await hub.save(thread);
  const file = {head:parent,stage:'idea-confirmed',exported_at:'date',history:[],thread:{id,title:'Title',slug}};
  return {hub,thread,file,calls};
}
async function advance(f) { return f.hub.withThread(id,()=>ops.advanceLocked(f.hub,f.thread,f.file)); }
const oldCard = () => ({id:'old',kind:'diagram',format:'mockup',plan:'demo',graph:'one',title:'old',width:800,height:600,at:'2000'});
test('old export recovers ordered agreed mockups at claim',async()=>{const f=await fixture(); await f.hub.withThread(id,()=>ops.createLocked(f.hub,{file:f.file,machine:'hub',project:'/repo'})); const t=await f.hub.thread(id),v=t.gallery.versions[0]; assert.equal(v.label,'Agreed mockups'); assert.equal(t.gallery.current,v.id); assert.deepEqual(v.members.map(id=>t.cards.find(c=>c.id===id).kind),['diagram','artifact']); assert.ok(f.calls.every(c=>c.commit===sha));});
test('slugless export performs no plan reads',async()=>{const f=await fixture({slug:null}); await advance(f); assert.deepEqual(f.calls,[]);});
test('invalid file leaves no partial version and warns',async()=>{const f=await fixture({failure:400}); await advance(f); const t=await f.hub.thread(id); assert.equal(t.gallery.versions.length,0); assert.equal(t.gallery.warning.text,'Some earlier mockups could not be restored from the plan.'); assert.ok(!Number.isNaN(Date.parse(t.gallery.warning.at))); assert.equal(t.cards.length,0);});
test('transient recovery failure retries once without partial cards',async()=>{const f=await fixture({failure:503}); await assert.rejects(advance(f),/injected/); let t=await f.hub.thread(id); assert.match(t.handoff_op.last_error,/injected/); assert.equal(t.gallery,undefined); await ops.runOperation(f.hub,id); t=await f.hub.thread(id); assert.equal(t.gallery.versions.length,1); assert.equal(t.cards.length,2);});
for (const [name,previous,expected] of [['unchanged agreement',incoming,'existing'],['new agreement',plan(['graphs/other.html']),null],['no previous agreement','# Mockups\nPending.',null],['unreadable previous agreement',new Error('offline'),'existing']]) test(`${name} chooses the correct current version`,async()=>{const f=await fixture({previous,current:true,cards:[oldCard()]}); await advance(f); const t=await f.hub.thread(id); assert.equal(t.gallery.current,expected || t.gallery.versions[1].id); const v=gallery.view(t); assert.equal(v.current,t.gallery.current); assert.equal(v.versions.find(x=>x.id===v.current).members[0], expected ? 'old' : t.gallery.versions[1].members[0]); const raw=require('../app/threads.js').buildRestartContext(t,'lead'); assert.equal(JSON.parse(raw.slice(raw.indexOf('{'))).gallery.current,v.current); assert.ok(t.cards.find(c=>c.id==='old'&&!c.retracted_at));});
test('standalone cards are reused and replay does not duplicate',async()=>{const f=await fixture({cards:[oldCard()]}); await advance(f); const t=await f.hub.thread(id); assert.equal(t.gallery.versions[0].members[0],'old'); const n=t.cards.length; const set=require('../app/agreed-mockups.js').parseAgreed(incoming,'demo').set; const r=await gallery.recoverAt(f.hub,t,set,{commit:sha,makeCurrent:true}); assert.equal(r.replay,true); assert.equal(t.cards.length,n); assert.equal(t.gallery.versions.length,1);});
test('divergent branch tip cannot change claimed plan or checks',async()=>{
  const f=await fixture();
  const tipSha='d'.repeat(40);
  const commits={
    [sha]:{'PLAN.md':incoming,'graphs/one.html':'claimed one','artifacts/two.html':'claimed two'},
    [tipSha]:{'PLAN.md':plan(['graphs/tip.html']),'graphs/tip.html':'divergent tip'}
  };
  let tip=sha;
  const base=f.hub.client.handoff;
  f.hub.client.handoff=async (...args)=>{if(args[1].action==='set-branch') tip=tipSha; return base(...args);};
  const fake=require('./helpers/handoff-plan.js').call(commits);
  f.hub.client.call=async (...args)=>{assert.equal(tip,tipSha); assert.equal(args[3].commit,sha); f.calls.push(args[3]); return fake(...args);};
  await advance(f);
  const t=await f.hub.thread(id);
  assert.deepEqual(t.gallery.versions[0].members.map(id=>gallery.fileKey(t.cards.find(c=>c.id===id))),['demo/graphs/one.html','demo/artifacts/two.html']);
  assert.deepEqual(f.calls.filter(c=>c.action==='check-mockups').flatMap(c=>c.files),['graphs/one.html','artifacts/two.html']);
});
test('successful recovery and publication clear warnings',async()=>{const f=await fixture(); f.thread.gallery={versions:[],current:null,publications:{},recoveries:{},warning:{text:'old warning',at:'2000-01-01T00:00:00.000Z'}}; await advance(f); let t=await f.hub.thread(id); assert.equal(t.gallery.warning,null); t.gallery.warning={text:'old warning',at:'2000-01-01T00:00:00.000Z'}; t.sessions=[{name:'lead',role:'lead',live:true},{name:'designer',role:'designer',started_by:'lead'}]; t.cards.push({id:'result',kind:'result',session:'designer',task:'mockups',outcome:'done',manifest:[{artifact:'new',title:'New',width:800,height:600}]}); await gallery.accept(f.hub,t,{session:'lead',op:'publish',result_id:'result'}); assert.equal(t.gallery.warning,null);});
test('restart retains recovered baseline before publishing a revision',async()=>{const f=await fixture(); f.thread.sessions=[{name:'lead',role:'lead',live:true},{name:'designer',role:'designer',started_by:'lead'}]; const set=require('../app/agreed-mockups.js').parseAgreed(incoming,'demo').set; const r=await gallery.accept(f.hub,f.thread,{session:'lead',op:'recover',set}); const baseline=structuredClone(f.thread.gallery.versions[0]); const raw=require('../app/threads.js').buildRestartContext(f.thread,'lead'); const context=JSON.parse(raw.slice(raw.indexOf('{'))); assert.deepEqual(context.gallery.versions[0].members,r.members); f.thread.cards.push({id:'result',kind:'result',session:'designer',task:'mockups',outcome:'done',manifest:[{artifact:'new',title:'New',width:800,height:600}]}); await gallery.accept(f.hub,f.thread,{session:'lead',op:'publish',result_id:'result'}); assert.deepEqual(f.thread.gallery.versions[0],baseline);});
test('returning old export reuses destination card in the default view',async()=>{
  const destination=await fixture({cards:[oldCard()]});
  const exportOptions={head:parent,stage:'idea-confirmed',repository:'github.com/a/b'};
  const outbound=require('../app/handoff.js').buildHandoffFile(destination.thread,exportOptions);
  delete outbound.gallery;
  const away=await fixture(); away.file=outbound;
  await away.hub.withThread(id,()=>ops.createLocked(away.hub,{file:outbound,machine:'hub',project:'/repo'}));
  const remote=await away.hub.thread(id);
  const returned=require('../app/handoff.js').buildHandoffFile(remote,exportOptions);
  delete returned.gallery;
  destination.file=returned;
  await advance(destination);
  const t=await destination.hub.thread(id), v=gallery.view(t);
  assert.equal(v.current,t.gallery.versions[0].id);
  assert.equal(v.versions[0].members[0],'old');
  assert.equal(Object.values(v.members).filter(c=>gallery.fileKey(c)==='demo/graphs/one.html').length,1);
});
test('retry after successful apply adds no duplicate version or card',async()=>{const f=await fixture(); await advance(f); const t=await f.hub.thread(id); t.handoff_op=ops.operation('advance',parent,f.file); Object.assign(t.handoff_op,{claim_sha:sha,claim_landed:true,applied:true}); await f.hub.save(t); await ops.runOperation(f.hub,id); const after=await f.hub.thread(id); assert.equal(after.gallery.versions.length,1); assert.equal(after.cards.length,2);});
test('advance compares against the machine-inspected local head, not the recorded checkout',async()=>{
  const local='d'.repeat(40); const card=oldCard();
  // The recorded checkout agreed a different set; the local head (after later local commits) agreed the incoming set.
  const f=await fixture({current:true,cards:[card],localHead:local,previous:plan(['graphs/other.html'])});
  const reads=[]; const read=f.hub.client.call; f.hub.client.call=async(m,p,me,input)=>{ if(input.action==='read') reads.push(input.commit); if(input.action==='read'&&input.commit===local) return {content:incoming}; return read(m,p,me,input); };
  await advance(f); const t=await f.hub.thread(id);
  assert.ok(reads.includes(local)); assert.ok(!reads.includes(before));
  assert.equal(t.gallery.current,'existing'); assert.equal(t.gallery.versions.length,2);
});

test('existing card does not skip the claimed-commit file check',async()=>{
  const f=await fixture({current:true,cards:[oldCard()],failure:{status:400,file:'graphs/one.html'}});
  await advance(f);
  const t=await f.hub.thread(id);
  assert.equal(t.gallery.versions.length,1);
  assert.equal(t.gallery.current,'existing');
  assert.ok(t.gallery.warning.text);
  assert.deepEqual(f.calls.filter(c=>c.action==='check-mockups')[0].files,['graphs/one.html','artifacts/two.html']);
});
function matchingCards() { return [
  {...oldCard(),title:'graphs/one.html'},
  {id:'two',kind:'artifact',format:'mockup',plan:'demo',artifact:'two',title:'artifacts/two.html',width:800,height:600,at:'2000'}
]; }
test('matching published version is reused, not duplicated',async()=>{
  const f=await fixture({current:true,cards:matchingCards()});
  await advance(f);
  let t=await f.hub.thread(id);
  const set=require('../app/agreed-mockups.js').parseAgreed(incoming,'demo').set;
  const key=require('node:crypto').createHash('sha256').update(JSON.stringify(set.map(e=>[e.path.replace('docs/plans/',''),e.title,e.width,e.height]))).digest('hex');
  assert.equal(t.gallery.versions.length,1);
  assert.equal(t.gallery.recoveries[key],'existing');
  await advance(f);
  t=await f.hub.thread(id);
  assert.equal(t.gallery.recoveries[key],'existing');
  assert.equal(t.gallery.versions.length,1);
});
test('published version with a different order is not reused',async()=>{
  const f=await fixture({current:true,cards:matchingCards()});
  f.thread.gallery.versions[0].members.reverse();
  await advance(f);
  const t=await f.hub.thread(id);
  assert.equal(t.gallery.versions.length,2);
  assert.deepEqual(t.gallery.versions[1].members,['old','two']);
});
