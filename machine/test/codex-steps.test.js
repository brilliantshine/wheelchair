'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readLines } = require('../../connectors/codex/steps');
const fixture = name => fs.readFileSync(path.join(__dirname,'fixtures/codex-steps',name+'.jsonl'),'utf8').trim().split('\n');
const call = (id,name,input,at='2026-01-01T00:00:00Z') => ({timestamp:at,type:'response_item',payload:{type:'custom_tool_call',call_id:id,name,input}});
const output = (id,output,at='2026-01-01T00:00:01Z') => ({timestamp:at,type:'response_item',payload:{type:'custom_tool_call_output',call_id:id,output}});
test('real immediate script completes at its matching output', () => {
  // The first exec_command has a literal cmd; its output reports Script completed.
  const events=readLines({},fixture('instant')); assert.equal(events.length,2); assert.equal(events[0].step.kind,'shell'); assert.match(events[0].step.label,/^Ran /); assert.equal(events[1].step.clean,true);
});
test('real yielded cell finishes on wait', () => {
  // The exec output yields a cell, then wait reports Script completed and a result.
  const events=readLines({},fixture('wait')); assert.deepEqual(events.map(e=>e.phase),['start','end']); assert.equal(events[1].step.clean,true);
});
test('real mixed scripts start operations and cut short yielded steps', () => {
  // First output has session_id and no exit_code. The next exec is non-poll and
  // ends it uncleanly; the last script mixes write_stdin with exec_command too.
  const events=readLines({},fixture('mixed')); assert.deepEqual(events.map(e=>e.phase),['start','end','start','end','start']); assert.equal(events[1].step.clean,false); assert.equal(events[1].step.failed,null); assert.match(events[4].step.label,/ and more$/);
});
test('real poll chain ends yielded operation with exit 1', () => {
  // The copied chain contains only polls; seed the yielded operation that precedes it.
  const state={yielded:'original',open:{}}; const events=readLines(state,fixture('poll-chain')); assert.equal(events.length,1); assert.deepEqual({...events[0].step,ended_at:null},{id:'original',ended_at:null,failed:true,clean:true});
});
test('real token count uses last usage and context window', () => {
  const lines=fixture('context'), row=JSON.parse(lines[0]), info=row.payload.info;
  assert.deepEqual(readLines({},lines),[{type:'context',context:{percent:Math.round(100*info.last_token_usage.total_tokens/info.model_context_window),at:row.timestamp}}]);
});
test('script targets, polls, state round trip and failure', () => {
  const s={}; let events=readLines(s,[call('a','exec','text(await tools.exec_command({cmd:"npm test"}));'),output('a','Script running with cell ID 1')]);
  assert.equal(events[0].step.label,'Ran npm test');
  events=readLines(JSON.parse(JSON.stringify(s)),[call('p','exec','text(await tools.write_stdin({session_id:1}));'),output('p','{"exit_code":1}')]);
  assert.equal(events.length,1); assert.equal(events[0].step.failed,true);
  events=readLines({},[call('b','exec','tools.view_image({path:"/tmp/a.png"}); tools.exec_command({cmd:"true"});')]);
  assert.equal(events[0].step.label,'Read a.png and more'); assert.equal(events[0].step.kind,'files');
});
test('script headers control completion and failure, not error words in the body', () => {
  let events = readLines({}, [call('failed','exec_command',{cmd:'false'}), output('failed','Script failed\ncommand exited')]);
  assert.equal(events[1].step.failed, true);
  const state = { yielded: 'original', open: {} };
  events = readLines(state, [call('poll','wait',{}), output('poll','Script failed\ncommand exited')]);
  assert.deepEqual(events.map(e => [e.step.clean, e.step.failed]), [[true, true]]);
  events = readLines({}, [call('ok','exec_command',{cmd:'test'}), output('ok','Script completed\nError: something')]);
  assert.equal(events[1].step.failed, false);
  const yielded = { yielded: 'still-running', open: {} };
  events = readLines(yielded, [call('poll2','wait',{}), output('poll2','Script running with cell ID 4\nError: still working')]);
  assert.equal(events.length, 0); assert.equal(yielded.yielded, 'still-running');
  events = readLines({}, [call('plain','wait',{}), output('plain','Wall time: 35.0 seconds\nSleep completed.')]);
  assert.equal(events.length, 0);
  const plainPoll = { yielded: 'plain-original', open: {} };
  events = readLines(plainPoll, [call('plain-poll','wait',{}), output('plain-poll','Wall time: 35.0 seconds\nSleep completed.')]);
  assert.deepEqual([events[0].step.clean, events[0].step.failed], [true, false]);
});

test('consultation activity hides the whole enclosing command', () => {
  const events = readLines({}, [call('private', 'exec', 'tools.exec_command({cmd:"WC_PROJECT_LEAD_CONSULTATION=1; echo secret; node wc.js assistant consult t"})')]);
  assert.equal(events[0].step.label, 'Project lead consultation');
  assert.doesNotMatch(JSON.stringify(events), /secret|consult t/);
});

test('consultation transcript keeps yielded cell and shell polls private across intervening calls', () => {
  const { parseChat } = require('../../connectors/codex/hub');
  const rows = [{type:'turn_context'}, {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'hello'}]}},
    call('a','exec','x'.repeat(3000) + ' WC_PROJECT_LEAD_CONSULTATION=1; secret question'), output('a','Script running with cell ID abc'),
    call('other','exec','unrelated'), output('other','ordinary result'),
    call('b','wait',{cell_id:'abc'}), output('b','{"session_id":42}'),
    call('c','write_stdin',{session_id:42}), output('c','private answer'),
    call('d','exec','ordinary command'), output('d','{"consultation_result":true,"answer":"tagged secret"}')];
  const chat = parseChat(rows.map(JSON.stringify).join('\n'), {});
  const text = JSON.stringify(chat);
  assert.doesNotMatch(text, /secret question|private answer|tagged secret/);
  assert.match(text, /ordinary result/);
  assert.equal(chat.filter(x => x.text === 'Project lead consultation').length, 4);
});

test('wrapped Codex consultation polls and nested tagged results stay private before clipping', () => {
  const { parseChat } = require('../../connectors/codex/hub');
  const wrap = (...texts) => texts.map(text => ({type:'input_text', text}));
  const shell = value => wrap('Script completed\nOutput:\n', JSON.stringify(value));
  const rows = [{type:'turn_context'}, {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'hello'}]}},
    call('a','exec','WC_PROJECT_LEAD_CONSULTATION=1 private question request metadata'),
    output('a',wrap('Script running with cell ID cell-private\nOutput:\n')),
    call('other','exec','ordinary command'), output('other',shell({output:'ordinary details'})),
    call('b','wait',{cell_id:'cell-private'}), output('b',shell({session_id:42424,output:''})),
    call('c','exec','text(await tools.write_stdin({session_id:42424,chars:""}))'),
    output('c',shell({output:'private reply request metadata'})),
    call('d','exec','unrelated input'),
    output('d',shell({output:'x'.repeat(3000) + JSON.stringify({consultation_result:true,answer:'late private reply',request_id:'private-request'})}))];
  const chat = parseChat(rows.map(JSON.stringify).join('\n'), {});
  const text = JSON.stringify(chat);
  assert.doesNotMatch(text, /private question|private reply|request metadata|cell-private|42424|private-request/);
  assert.match(text, /ordinary command/); assert.match(text, /ordinary details/);
  const privateTools = chat.filter(item => item.text === 'Project lead consultation');
  assert.equal(privateTools.length, 4);
  assert.ok(privateTools.every(item => item.detail === ''));
});

test('consultation CLI builds the two target forms and reply without changing ordinary actions', () => {
  const { assistantRequest } = require('../../viewer/app/wc');
  const file = path.join(__dirname, 'fixtures/codex-steps/instant.jsonl');
  const text = fs.readFileSync(file, 'utf8');
  assert.deepEqual(assistantRequest('consult', ['thread-id', '--text-file', file]).body, {action:'consult', thread:'thread-id', text});
  assert.deepEqual(assistantRequest('consult', ['--machine','machine','--project','project','--text-file',file]).body, {action:'consult', machine:'machine', project:'project', text});
  assert.deepEqual(assistantRequest('consult-reply', ['req','--text-file',file], true).body, {action:'consult-reply', request_id:'req', text});
  assert.deepEqual(assistantRequest('thread', ['thread-id']).body, {action:'thread',thread:'thread-id'});
  assert.throws(() => assistantRequest('consult', ['thread-id','--machine','m','--text-file',file]));
});
