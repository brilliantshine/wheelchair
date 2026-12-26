'use strict';
require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { transcriptItems, lastAssistantText } = require('../app/chat.js');
const sessions = require('../app/sessions.js');
const sample = fs.readFileSync(path.join(__dirname, '../../docs/plans/kimi-code/samples/wire.jsonl'), 'utf8');
const ordinary = fs.readFileSync(path.join(__dirname, 'fixtures/kimi/ordinary.jsonl'), 'utf8');
const lines = rows => rows.map(JSON.stringify).join('\n');

test('Kimi transcript displays human, tool and reply while hiding role and thinking', () => {
  const items = transcriptItems('kimi', ordinary, {}, 'session');
  assert.deepEqual(items.map(x => x.type), ['human', 'tool', 'assistant']);
  assert.equal(items[0].text, 'Create hello.txt');
  assert.match(items[1].detail, /Wrote 3 bytes/);
  assert.equal(items[2].text, 'done');
  assert.equal(items[2].id, 'session#0');
  assert.deepEqual(transcriptItems('kimi', sample, {}, 'session'), []);
  assert.equal(lastAssistantText('kimi', sample, 0), 'done');
  assert.match(transcriptItems('kimi', '{"type":"other"}', {})[0].text, /Couldn't read this Kimi Code transcript/);
  const thinkingOnly = lines([
    {type:'metadata', sessionId:'s'},
    {type:'context.append_loop_event', event:{type:'content.part', part:{type:'think', text:'thinking'}}},
    {type:'context.append_loop_event', event:{type:'content.part', part:{type:'think', text:'more thinking'}}},
  ]);
  assert.deepEqual(transcriptItems('kimi', thinkingOnly, {}), [
    {type:'notice', text:"Couldn't read this Kimi Code transcript", at:new Date(0).toISOString()},
  ]);
});

test('Kimi report selects a turn and orders the last step parts by block', () => {
  const rows = [
    {type:'turn.prompt', origin:{kind:'user'}, turnId:1},
    {type:'context.append_loop_event', event:{type:'step.begin',uuid:'a'}},
    {type:'context.append_loop_event', event:{type:'content.part',stepUuid:'a',block:2,part:{type:'text',text:'world'}}},
    {type:'context.append_loop_event', event:{type:'content.part',stepUuid:'a',block:1,part:{type:'text',text:'hello '}}},
    {type:'turn.ended',turnId:1},
    {type:'turn.prompt',origin:{kind:'user'},turnId:2},
    {type:'context.append_loop_event',event:{type:'step.begin',uuid:'b'}},
    {type:'context.append_loop_event',event:{type:'content.part',stepUuid:'b',block:0,part:{type:'text',text:'later'}}},
    {type:'turn.ended',turnId:2},
  ];
  assert.equal(lastAssistantText('kimi', lines(rows), 1), 'hello world');
  assert.equal(lastAssistantText('kimi', lines(rows)), 'later');
});

test('Kimi report ignores stale and subagent turn ends', () => {
  const rows = [
    {type:'turn.prompt',origin:{kind:'user'},turnId:0},
    {type:'context.append_loop_event',event:{type:'step.begin',uuid:'zero'}},
    {type:'context.append_loop_event',event:{type:'content.part',stepUuid:'zero',block:0,part:{type:'text',text:'turn zero'}}},
    {type:'turn.ended',turnId:0,agentId:'main'},
    {type:'turn.prompt',origin:{kind:'user'},turnId:1},
    {type:'turn.ended',turnId:0,agentId:'main'},
    {type:'turn.ended',turnId:1,agentId:'agent-0'},
    {type:'context.append_loop_event',event:{type:'step.begin',uuid:'one'}},
    {type:'context.append_loop_event',event:{type:'content.part',stepUuid:'one',block:1,part:{type:'text',text:'turn '}}},
    {type:'context.append_loop_event',event:{type:'content.part',stepUuid:'one',block:2,part:{type:'text',text:'one'}}},
    {type:'turn.ended',turnId:1,agentId:'main'},
  ];
  assert.equal(lastAssistantText('kimi', lines(rows), 1), 'turn one');
  assert.equal(lastAssistantText('kimi', lines(rows), 0), 'turn zero');
});

test('turn watermark drops retries and interrupted turn releases permission without report or reminder', async () => {
  const target = {name:'worker',role:'reviewer',started_by:'lead',cli:'kimi',live:true,ready:true,permission_open:true,needs_open:true,needs_card:'n',queue:[{text:'next',source:'app'}],owes_reply:true};
  const lead = {name:'lead',role:'lead',live:true,ready:false,queue:[]};
  const thread = {id:'t',machine:'m',sessions:[target,lead],cards:[{id:'n'}],queues:{},delivered_ids:[]};
  const submitted = [];
  const hub = {
    thread: async () => thread, save: async () => {}, appendSent: async () => {}, quietGraceMs: 1,
    call: async (_machine, path, method, body) => {
      if (method === 'GET' && /^\/v1\/sessions\/[^/]+\/message-start\/v1\/capability$/.test(path)) {
        throw Object.assign(new Error('not found'), { status: 404 });
      }
      assert.match(path, /submit$/);
      submitted.push(body.text);
    },
  };
  await sessions.event(hub,{thread_id:'t',session:'worker',type:'turn-ended',turn_id:0,interrupted:true});
  assert.deepEqual(submitted,['next']);
  assert.equal(target.queue.length,0);
  assert.equal(target.permission_open,false);
  assert.equal(target.finished,undefined);
  assert.equal(target.quiet_check_at,undefined);
  assert.equal(thread.cards[0].answered,true);
  const result = await sessions.event(hub,{thread_id:'t',session:'worker',type:'turn-ended',turn_id:0});
  assert.equal(result.duplicate,true);
});

function exactRoster(thread, target, running, end_reason) {
  return { name: target.name, managed: true, thread_id: thread.id, session_instance: target.session_instance,
    pane_generation: target.pane_generation, running, end_reason };
}

function workerSession(name, starter) {
  return { name, role: 'worker', started_by: starter, live: true, status: 'ready', queue: [],
    session_instance: `${name}-instance`, pane_generation: 1 };
}

function assertPrivateExit(starter, worker, reason) {
  assert.deepEqual(worker._helper_recovery.items.map(({ type, reason }) => ({ type, reason })),
    [{ type: 'exit', reason }]);
  assert.equal(worker._helper_recovery.owner.name, starter.name);
  assert.equal(starter.queue.filter(item => item.source === 'helper_recovery_notice'
    && item.about === worker.name && item.private === true).length, 1);
}

test('confirming listing supplies ended reasons and pending stop stays live', async () => {
  const lead = {name:'lead',role:'lead',live:true,status:'ready',queue:[]};
  const worker = workerSession('worker', lead.name);
  const thread = {id:'t',machine:'m',sessions:[lead,worker],cards:[],queues:{}};
  let count = 0;
  const hub = {
    allThreads: async () => [thread], thread: async () => thread, withThread: async (_id, fn) => fn(), save: async () => {},
    call: async (_machine, route, method) => {
      if (method === 'DELETE') return { pending: true, end_reason: 'pending' };
      assert.equal(route, '/v1/sessions');
      const confirm = ++count > 1;
      return [{ name: lead.name, running: false, end_reason: confirm ? 'lead reason' : undefined },
        exactRoster(thread, worker, false, confirm ? 'worker reason' : undefined)];
    },
  };
  assert.equal((await sessions.stopManagedSession(hub,thread,worker)).pending,true);
  assert.equal(worker.live,true);
  assert.equal(worker.end_reason, undefined);
  await sessions.pollDead(hub);
  assert.equal(worker.live, false);
  assert.equal(worker.status, 'stopped');
  assert.equal(worker._helper_stop_pending, undefined);
  assert.equal(worker.end_reason, 'worker reason');
  assert.deepEqual(worker._helper_recovery.items.map(item => item.reason), ['worker reason']);
  assert.equal(lead.end_reason, 'lead reason'); assert.equal(lead._stall.reason, 'ended'); assert.equal(thread.cards.length, 0);
});

test('ended workers send a private reasoned recovery notice or a generic private starter notice', async () => {
  const lead = {name:'lead',role:'lead',live:true,status:'ready',ready:false,queue:[]};
  const withReason = workerSession('worker-reason', lead.name);
  const withoutReason = workerSession('worker-no-reason', lead.name);
  const thread = {id:'t',machine:'m',sessions:[lead,withReason,withoutReason],cards:[],queues:{}};
  let count = 0;
  const hub = {allThreads:async()=>[thread],thread:async()=>thread,withThread:async(_id,fn)=>fn(),save:async()=>{},call:async()=> [
    { name: lead.name, running: true },
    exactRoster(thread, withReason, false, ++count > 1 ? 'lost log' : undefined),
    exactRoster(thread, withoutReason, false),
  ]};
  await sessions.pollDead(hub);
  assert.equal(withReason.status, 'ended');
  assert.equal(withoutReason.status, 'ended');
  assertPrivateExit(lead, withReason, 'lost log');
  assert.deepEqual(lead.queue.filter(item => item.source === 'helper_exit_notice').map(item => item.text),
    ['[wc:from app] your session worker-no-reason ended']);
  assert.equal(lead.queue.length, 2);
  assert.equal(thread.cards.length, 0);
});

test('confirmed fatal stops notify once while ordinary stops stay silent', async () => {
  const starter = {name:'starter',role:'lead',live:true,status:'ready',ready:false,queue:[]};
  const worker = workerSession('worker', starter.name);
  const lead = {name:'other-lead',role:'lead',live:true,status:'ready',queue:[]};
  const ordinary = workerSession('ordinary', starter.name);
  const thread = {id:'t',machine:'m',sessions:[starter,worker,lead,ordinary],active_lead:starter.name,cards:[],queues:{}};
  const stopped = new Set();
  const hub = {
    allThreads: async () => [thread], thread: async () => thread, withThread: async (_id, fn) => fn(), save: async () => {},
    call: async (_machine, route, method) => {
      if (method === 'DELETE') {
        const name = route.split('/').at(-1);
        stopped.add(name);
        return name === ordinary.name ? { ok: true } : { ok: true, end_reason: 'lost' };
      }
      assert.equal(route, '/v1/sessions');
      return [{ name: starter.name, running: true },
        exactRoster(thread, worker, !stopped.has(worker.name)),
        exactRoster(thread, ordinary, !stopped.has(ordinary.name))];
    },
  };
  assert.deepEqual(await sessions.stopManagedSession(hub,thread,worker), { ok: true });
  assert.equal(worker.status, 'stopped');
  assertPrivateExit(starter, worker, 'lost');
  assert.equal(thread.cards.length, 0);
  await sessions.stopManagedSession(hub,thread,worker);
  assert.equal(starter.queue.length, 1);
  assert.equal(thread.cards.length, 0);
  await sessions.stopManagedSession(hub,thread,lead);
  assert.equal(lead.end_reason,'lost');
  assert.equal(lead._stall.reason, 'ended');
  assert.equal(thread.cards.length, 0);
  assert.deepEqual(await sessions.stopManagedSession(hub,thread,ordinary), { ok: true });
  assert.equal(ordinary.status, 'stopped');
  assert.equal(ordinary.end_reason,undefined);
  assert.equal(ordinary._helper_recovery.items.length, 0);
  await sessions.pollDead(hub);
  assert.equal(starter.queue.length, 1);
  assert.equal(thread.cards.length, 0);
  // A lead held for its own restart is not reported.
  const held = {name:'held-lead',role:'lead',live:false,restart_hold:true,queue:[]};
  await sessions.notifyEnded(hub, thread, held);
  assert.equal(held._stall, undefined);
});
