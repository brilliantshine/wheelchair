'use strict';
require('../../viewer/test/helpers/isolate-models');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { MachineService } = require('../service');
const adapter = require('../../connectors/agy/machine');
const { createTerminalTyping } = require('../lib/terminal-typing');
const { makeTemp } = require('../../test-support/run-dir');
const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures/agy', `${name}.txt`), 'utf8');
const idle = fixture('idle'), working = fixture('working');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function setup() {
  const root = await makeTemp('compact-'), file = path.join(root, 'transcript'); fs.writeFileSync(file, '');
  const service = new MachineService({ stateDir: root, pasteSettleMs: 0, submitVerifyTimeoutMs: 0, submitMaxRetries: 0 });
  const session = { name: 'wc-test', cli: 'agy', status: 'ready', thread_id: 't', source_transcript: file, agy_conversation_id: 'c' };
  service.sessions[session.name] = session; service.persistSessions = async () => {};
  let pane = idle; const calls = [], events = [];
  const live = new Set([session.name]);
  service.pane = () => pane; service.liveTmux = () => new Set(live);
  service.tmux = args => {
    calls.push(args);
    if (args[0] === 'kill-session' && args[1] === '-t' && args[2]?.startsWith('=')) {
      live.delete(args[2].slice(1));
    }
    return { ok: true };
  };
  service.emitEvent = async e => events.push(e);
  service.compactPollMs = 10; service.compactIdleWaitMs = 0;
  return { service, session, file, calls, events, setPane: p => { pane = p; } };
}
async function until(fn) { const end = Date.now() + 3000; while (!fn() && Date.now() < end) await sleep(10); assert.ok(fn(), 'deadline reached'); }
test('a stale compact request cannot touch a terminal for a native session', async () => {
  const e = await setup();
  e.session.transport = 'native';
  e.service.liveTmux = e.service.pane = () => assert.fail('unexpected terminal inspection');
  await assert.rejects(e.service.compact(e.session.name), { status: 409, message: /terminal compaction/ });
  assert.equal(e.session.compacting, undefined);
  assert.deepEqual(e.calls, []);
});

test('adapter context and compaction state', async () => {
  const e = await setup(), row = x => JSON.stringify(x) + '\n';
  fs.writeFileSync(e.file, row({type:'PLANNER_RESPONSE',input_tokens:100,cache_read_tokens:25}) + 'bad\n');
  assert.equal(adapter.contextTokens(e.session), 125);
  fs.appendFileSync(e.file, row({type:'CHECKPOINT',status:'DONE'})); assert.equal(adapter.contextTokens(e.session), null);
  fs.appendFileSync(e.file, row({type:'PLANNER_RESPONSE',input_tokens:30})); assert.equal(adapter.contextTokens(e.session), 30);
  assert.equal(adapter.compactReady(e.session, idle), true); assert.equal(adapter.compactReady(e.session, working), false);
  assert.equal(adapter.compactAccepted(e.session, working, {transcriptSize:fs.statSync(e.file).size}), 'accepted');
  assert.equal(adapter.compactState(e.session, idle, {transcriptSize:99999}), 'failed');
  assert.equal(adapter.compactState(e.session, 'Choose your color scheme', {transcriptSize:0}), 'failed');
  assert.equal(adapter.compactState(e.session, idle, {transcriptSize:0}), 'done');
  assert.equal(adapter.compactState({...e.session, source_transcript:'/missing'}, idle, {transcriptSize:0}), 'running');
  await e.service.hook('wc-test', {type:'turn-ended',conversation_id:'c'}); assert.equal(e.events[0].context_tokens, 30);
});
test('idle gate and failed paste clear the composer', async () => {
  const e = await setup(); e.setPane(working);
  await assert.rejects(e.service.compact('wc-test'), {status:409,message:'session is not idle'});
  e.setPane(idle); await assert.rejects(e.service.compact('wc-test'), {status:503});
  assert.equal(e.session.compacting, null);
  assert.deepEqual(e.calls.filter(x => x[0] === 'send-keys').slice(-2).map(x => x.at(-1)), ['Escape','C-u']);
});
test('accepted compaction holds input and completes only on idle checkpoint', async () => {
  const e = await setup();
  e.service.tmux = args => { e.calls.push(args); if (args.at(-1) === 'Enter') e.setPane(working); return {ok:true}; };
  await e.service.compact('wc-test'); assert.ok(e.session.compacting);
  await assert.rejects(e.service.submit('wc-test','hello'), {status:409,message:'session is compacting'});
  assert.throws(() => e.service.raw('wc-test','x'), {status:409});
  fs.appendFileSync(e.file, JSON.stringify({type:'CHECKPOINT',status:'DONE'}) + '\n');
  await sleep(30); assert.ok(e.session.compacting); e.setPane(idle);
  await until(() => e.events.length > 0); assert.equal(e.events[0].ok, true); assert.equal(e.session.compacting, null);
});
test('failure replay cancels busy pane and holds until idle; idle replay returns event', async () => {
  const e = await setup(); e.session.compacting = {started_at:Date.now(),baseline_size:0,cancelling:false}; e.setPane(working);
  assert.deepEqual(await e.service.hook('wc-test',{type:'turn-failed',error:'bad'},{spooled:true}),{ignored:true});
  assert.equal(e.session.compacting.cancelling,true); e.service.raw('wc-test','Escape');
  await sleep(30); assert.ok(e.session.compacting); e.setPane(idle);
  await until(() => e.events.length > 0); assert.equal(e.events[0].error,'bad');
  e.session.compacting = {started_at:Date.now(),baseline_size:0,cancelling:false};
  const result = await e.service.hook('wc-test',{type:'limit-hit',error:'limit'},{spooled:true});
  assert.equal(result.event.type,'compact-ended'); assert.equal(result.event.error,'limit'); assert.equal(e.session.compacting,null);
});
test('recovery ends a dead pane and timeout waits for idle', async () => {
  const e = await setup(); e.session.compacting = {started_at:Date.now()-1000,baseline_size:0,cancelling:false};
  e.setPane(working); e.service.compactTimeoutMs = 1; e.service.watchCompaction('wc-test');
  await until(() => e.session.compacting?.cancelling); assert.ok(e.session.compacting); e.setPane(idle);
  await until(() => e.events.length > 0); assert.equal(e.events[0].error,'compaction timed out');
  e.session.compacting = {started_at:Date.now(),baseline_size:0,cancelling:false}; e.service.liveTmux = () => new Set();
  await e.service.recoverCompactions(); assert.equal(e.events.at(-1).error,'session ended during compaction');
});
test('compaction saved before typing stamps can clean only on an untouched pane', async () => {
  const e = await setup();
  e.session.compacting = { started_at: Date.now(), baseline_size: 0, cancelling: true };
  assert.equal(e.service.clearCompactionInput('wc-test', e.session.compacting.started_at), true);
  assert.deepEqual(e.calls.map(args => args.at(-1)), ['Escape', 'C-u']);
  e.calls.length = 0;
  e.session.typing_takeover = { session_instance: 'fixture', pane_generation: 1, stamp: 'manual' };
  assert.equal(e.service.clearCompactionInput('wc-test', e.session.compacting.started_at), false);
  assert.deepEqual(e.calls, []);
});
test('manual ownership waits for compaction write but not verification or cleanup', async t => {
  const e = await setup(), start = Date.now(), order = [];
  Object.assign(e.session, { session_instance: 'instance', pane_generation: 1 });
  e.service.typing = createTerminalTyping(e.service, { transferForManualLocked: async () => {} });
  e.service.transferLegacyForTypingLocked = async () => {};
  const originalLock = e.service.withSessionLock.bind(e.service), originalAccepted = adapter.compactAccepted;
  let unlockWrite, enteredWrite, releaseVerification, enteredVerification;
  const writeGate = new Promise(resolve => { unlockWrite = resolve; });
  const writeEntered = new Promise(resolve => { enteredWrite = resolve; });
  const verificationGate = new Promise(resolve => { releaseVerification = resolve; });
  const verificationEntered = new Promise(resolve => { enteredVerification = resolve; });
  let lockCount = 0;
  e.service.withSessionLock = (name, fn) => originalLock(name, async () => {
    const result = await fn();
    if (++lockCount === 2) { order.push(`write-held@${Date.now()-start}`); enteredWrite(); await writeGate; }
    return result;
  });
  adapter.compactAccepted = async () => { order.push(`verify-held@${Date.now()-start}`); enteredVerification(); await verificationGate; order.push(`verify-released@${Date.now()-start}`); return 'dropped'; };
  t.after(() => { adapter.compactAccepted = originalAccepted; unlockWrite(); releaseVerification(); e.service.stopCompactionWatcher('wc-test'); });
  e.service.submitMaxRetries = 2; e.service.submitVerifyTimeoutMs = 0; e.service.compactTimeoutMs = 1;
  e.service.tmux = args => {
    if (args[0] === 'display-message') return {ok:true, stdout:'wc-test\t123\t@1\t%2\t0\n'};
    e.calls.push(args); order.push(`${args[0]}:${args.at(-1)}@${Date.now()-start}`); return {ok:true};
  };
  const identity = {view:'view', generation:'gen', session_instance:'instance', pane_generation:1};
  const meta = e.service.typing.metadata(e.session, identity.view, identity.generation);
  const compact = e.service.compact('wc-test'); await writeEntered;
  let acquired = false;
  const acquiring = e.service.typing.execute('wc-test', {...identity, op:'acquire', epoch:meta.epoch, revision:meta.revision}).then(result => { acquired = true; return result; });
  await sleep(30); assert.equal(acquired, false); order.push(`release-write@${Date.now()-start}`); unlockWrite();
  const owned = await acquiring; await verificationEntered;
  await e.service.typing.execute('wc-test', {...identity, op:'batch', epoch:owned.typing.epoch, revision:owned.typing.revision, seq:1, entries:[{text:'manual'}]});
  order.push(`manual-complete@${Date.now()-start}`);
  await assert.rejects(e.service.compact('wc-test'), {status:409, code:'typing_paused'});
  e.setPane(working); e.service.watchCompaction('wc-test');
  await until(() => e.session.compacting?.cancelling);
  const before = e.calls.length; releaseVerification(); await compact; await sleep(30);
  assert.equal(e.calls.length, before);
  assert.deepEqual(e.calls.filter(x => ['Enter','Escape','C-u'].includes(x.at(-1))).map(x => x.at(-1)), ['Enter']);
  assert.ok(e.calls.some(x => x[0] === 'send-keys' && x.includes('=wc-test:@1.%2') && x.includes('manual')));
  console.log(`compaction contention pane =wc-test:@1.%2 order ${order.join(' ')}; elapsed ${Date.now()-start}ms`);
});
test('released manual ownership cannot revive an old compaction retry or cleanup', async t => {
  const e = await setup(); Object.assign(e.session, {session_instance:'instance', pane_generation:1});
  e.service.typing = createTerminalTyping(e.service, {transferForManualLocked: async () => {}});
  e.service.transferLegacyForTypingLocked = async () => {};
  e.service.tmux = args => { if (args[0] === 'display-message') return {ok:true, stdout:'wc-test\t123\t@1\t%2\t0\n'}; e.calls.push(args); return {ok:true}; };
  let release, entered; const gate = new Promise(resolve => { release = resolve; }), waiting = new Promise(resolve => { entered = resolve; });
  const original = adapter.compactAccepted;
  adapter.compactAccepted = async () => { entered(); await gate; return 'dropped'; };
  t.after(() => { adapter.compactAccepted = original; release(); e.service.stopCompactionWatcher('wc-test'); });
  e.service.submitMaxRetries = 2; e.service.submitVerifyTimeoutMs = 0;
  const compact = e.service.compact('wc-test'); await waiting;
  const identity = {view:'view',generation:'gen',session_instance:'instance',pane_generation:1};
  const meta = e.service.typing.metadata(e.session, identity.view, identity.generation);
  const owned = await e.service.typing.execute('wc-test', {...identity,op:'acquire',epoch:meta.epoch,revision:meta.revision});
  await e.service.typing.execute('wc-test', {...identity,op:'batch',epoch:owned.typing.epoch,revision:owned.typing.revision,seq:1,entries:[{text:'draft'}]});
  await e.service.typing.execute('wc-test', {...identity,op:'release',epoch:owned.typing.epoch,revision:owned.typing.revision});
  const before = e.calls.length; release(); await compact;
  e.setPane(working); e.service.compactTimeoutMs = 1; e.service.watchCompaction('wc-test');
  await until(() => e.session.compacting?.cancelling); await sleep(30);
  assert.equal(e.calls.length, before);
});
test('subsequent compaction owns cleanup after a prior takeover', async () => {
  const e = await setup();
  e.session.typing_takeover = { session_instance:'instance', pane_generation:1, stamp:'prior' };
  await assert.rejects(e.service.compact('wc-test'), {status:503});
  assert.deepEqual(e.calls.filter(x => x[0] === 'send-keys').map(x => x.at(-1)), ['Enter','Escape','C-u']);
  e.calls.length = 0;
  e.session.compacting = { started_at:Date.now(), baseline_size:0, cancelling:true };
  assert.equal(e.service.clearCompactionInput('wc-test'), false);
  assert.deepEqual(e.calls, []);
});
test('launch flags and redaction preserve the configured limit', () => {
  const context = {stateDir:'/tmp',promptPath:'/prompt'}, session = {name:'wc-test',cli_session_id:'id',permission_mode:'auto'};
  for (const cli of ['claude','codex']) {
    const driver = require(`../../connectors/${cli}/machine`);
    const built = limit => driver.command({role:'worker'}, {...session, compaction_limit:limit}, '/work', context);
    const value = cli === 'claude' ? '--autocompact' : 'model_auto_compact_token_limit=150000';
    const result = built(150000), index = result.argv.indexOf(value);
    assert.ok(index >= 0); if (cli === 'codex') assert.ok(!result.redactions.includes(index));
    assert.ok(!built(null).argv.includes(value)); assert.ok(!built(undefined).argv.includes(value));
  }
});
test('start validates and preserves launch limits', async () => {
  const e = await setup(); const service = e.service;
  service.versionGate = async () => {}; service.createWorktree = async () => ({worktree:'/tmp'});
  service.startIn = async (input, name, adapter, account, dir, options) => options;
  for (const limit of [99999, 1000001, 1.2, '150000']) {
    await assert.rejects(service.startNamed({cli:'claude', role:'worker', compaction_limit:limit},'wc-x'), {status:400});
  }
  await assert.rejects(service.startNamed({cli:'pi',role:'worker',compaction_limit:150000},'wc-x'), {status:400});
  const options = await service.startNamed({cli:'claude', role:'worker', compaction_limit:150000},'wc-x');
  assert.equal(options.compaction_limit,150000);
});
test('inconclusive verification keeps the guard and a hook stops retries', async () => {
  const e = await setup(); e.service.submitMaxRetries = 2;
  e.service.tmux = args => { e.calls.push(args); if (args.at(-1) === 'Enter') e.setPane('unrecognized'); return {ok:true}; };
  await e.service.compact('wc-test'); assert.ok(e.session.compacting);
  assert.equal(e.calls.filter(x => x[0] === 'paste-buffer').length, 1);
  e.service.stopCompactionWatcher('wc-test'); e.session.compacting = null;
  e.setPane(idle); e.calls.length = 0; let hook;
  e.service.tmux = args => { e.calls.push(args); if (args.at(-1) === 'Enter') { e.setPane(working); hook = e.service.hook('wc-test', {type:'turn-failed',error:'failure'}); } return {ok:true}; };
  await e.service.compact('wc-test'); await hook;
  assert.equal(e.calls.filter(x => x[0] === 'paste-buffer').length, 1); assert.equal(e.session.compacting.cancelling,true);
  e.service.stopCompactionWatcher('wc-test');
});
test('offline hook preparation precedes recovery and retains cancellation', async () => {
  const e = await setup(); const dir = path.join(e.service.stateDir,'spool','events'); fs.mkdirSync(dir,{recursive:true});
  e.session.compacting = {started_at:Date.now(),baseline_size:0,cancelling:false}; e.setPane(working);
  fs.writeFileSync(path.join(dir,'000.json'), JSON.stringify({session:'wc-test',type:'turn-failed',error:'offline'}));
  e.service.recoveringCompactions = true; await e.service.prepareOfflineHooks();
  assert.equal(e.session.compacting.error,'offline'); assert.equal(e.service.compactionWatchers.size,0);
  e.service.recoveringCompactions = false; await e.service.recoverCompactions();
  assert.equal(e.session.compacting.cancelling,true); e.service.stopCompactionWatcher('wc-test');
});
test('startup delivers spooled events only after the transcript endpoint listens', async t => {
  const root = await makeTemp('compact-startup-'), secret = path.join(root, 'secret');
  const transcript = path.join(root, 'source.jsonl'); fs.writeFileSync(secret, 'secret'); fs.writeFileSync(transcript, '{}\n');
  const dir = path.join(root, 'spool', 'events'); fs.mkdirSync(dir, {recursive:true});
  fs.writeFileSync(path.join(root, 'sessions.json'), JSON.stringify({'wc-test':{name:'wc-test',cli:'pi',status:'ready',thread_id:'t',source_transcript:transcript}}));
  fs.writeFileSync(path.join(dir, '000.json'), JSON.stringify({session:'wc-test',thread_id:'t',type:'turn-ended',prepared:true}));
  let service, calls = 0, callbackStatus, callbackError;
  const hub = http.createServer(async (req, res) => {
    calls++;
    try {
      const response = await fetch(`http://127.0.0.1:${service.config.port}/v1/sessions/wc-test/transcript`, {headers:{'x-wheelchair-machine-secret':'secret'}});
      callbackStatus = response.status; await response.text();
    } catch (error) { callbackError = error; }
    res.writeHead(200); res.end('{}');
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => hub.close(resolve)));
  service = new MachineService({stateDir:root,host:'127.0.0.1',port:0,secretFile:secret,hubUrl:`http://127.0.0.1:${hub.address().port}`});
  service.recoverFromTmux = async () => {}; service.checkVersion = () => {};
  service.screens.startup = async () => {}; service.win.startup = async () => {};
  const init = service.init.bind(service);
  service.init = async () => {
    await init();
    await service.drainSpool('events'); // Recovery can request a drain while initializing.
    assert.equal(calls, 0); assert.ok(fs.existsSync(path.join(dir, '000.json')));
  };
  t.after(() => service.server?.listening ? new Promise(resolve => service.server.close(resolve)) : undefined);
  await service.listen();
  assert.equal(calls, 1); assert.equal(callbackError, undefined); assert.equal(callbackStatus, 200);
  assert.deepEqual(fs.readdirSync(dir), []);
});
test('account switch passes the original limit to the resumed launch', async t => {
  const e = await setup(), from = path.join(e.service.stateDir,'old'), to = path.join(e.service.stateDir,'new');
  const source = path.join(from,'projects','key','id.jsonl'); fs.mkdirSync(path.dirname(source),{recursive:true}); fs.writeFileSync(source,'{}\n');
  fs.mkdirSync(path.join(e.service.stateDir,'prompts')); fs.writeFileSync(path.join(e.service.stateDir,'prompts','wc-test.md'),'prompt');
  const bin = path.join(e.service.stateDir,'bin'); fs.mkdirSync(bin); fs.writeFileSync(path.join(bin,'tmux'),'#!/bin/sh\nexit 0\n',{mode:0o755});
  const oldPath = process.env.PATH, oldHome = process.env.CLAUDE_CONFIG_DIR;
  process.env.PATH = `${bin}:${oldPath}`; process.env.CLAUDE_CONFIG_DIR = from;
  t.after(() => { process.env.PATH = oldPath; if (oldHome === undefined) delete process.env.CLAUDE_CONFIG_DIR; else process.env.CLAUDE_CONFIG_DIR = oldHome; });
  const s = Object.assign(e.session,{cli:'claude',cli_session_id:'id',account_dir:null,worktree:'/tmp',status:'switching',switches:{a:{state:'running'}},compaction_limit:150000});
  e.service.copyTranscript = async () => {}; let observed;
  e.service.prepareLaunch = async (input, session) => { observed = [input.compaction_limit, session.compaction_limit]; return {commandText:'resume'}; };
  await e.service.runSwitch(s, {...s,status:'ready'}, {switch_id:'a',account:{id:'other'},model:null,project:'p',project_dir:'/tmp'}, to);
  assert.deepEqual(observed,[150000,150000]); assert.equal(s.compaction_limit,150000); assert.equal(s.status,'starting');
});

test('stopping during compaction releases the hub lock before the callback', async t => {
  const e = await setup();
  const sessions = require('../../viewer/app/sessions');
  const launch = { session_instance: 'compacting-worker', pane_generation: 1 };
  Object.assign(e.session, launch);
  const target = { name: 'wc-test', ...launch, role: 'worker', started_by: 'wc-lead', live: true, ready: true, status: 'ready', compacting: true, compacting_since: new Date().toISOString(), queue: [] };
  const caller = { name: 'wc-lead', role: 'lead', live: true, queue: [] };
  const thread = { id: 't', machine: 'machine', sessions: [caller, target], cards: [], queues: {}, sent: [] };
  let lock = Promise.resolve(), eventDone;
  const callback = new Promise(resolve => { eventDone = resolve; });
  const hub = {
    thread: async () => thread, threadBySession: async () => thread, save: async () => {}, appendSent: async () => {},
    withThread: (_, fn) => { const next = lock.then(fn); lock = next.catch(() => {}); return next; },
    call: async (_, route, method) => {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${route}`, { method, signal: AbortSignal.timeout(2000) });
      assert.equal(response.status, 200); return response.json();
    },
  };
  e.session.compacting = { started_at: Date.now(), baseline_size: 0, cancelling: false };
  e.service.authorize = async () => ({});
  e.service.emitEvent = async event => { await hub.withThread('t', () => sessions.event(hub, event)); eventDone(event); };
  const server = http.createServer((request, response) => e.service.handle(request, response));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const started = Date.now();
  const result = await hub.withThread('t', () => sessions.sessionRequest(hub, { calling_session: caller.name, action: 'stop', name: target.name }));
  assert.deepEqual(result, { ok: true });
  assert.ok(Date.now() - started < 2000);
  assert.equal(target.live, false); assert.equal(target.status, 'stopped'); assert.equal(target.compacting, false); assert.equal(target.compacting_since, undefined);
  const event = await Promise.race([callback, sleep(2000).then(() => { throw new Error('callback deadline reached'); })]);
  assert.equal(event.type, 'compact-ended'); assert.equal(event.ok, false);
  assert.equal(target.live, false); assert.equal(target.status, 'stopped'); assert.equal(target.compacting, false);
});
