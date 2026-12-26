'use strict';
// Keep service instances independent of the host's WSL and interop setup.
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir');
const { MachineService } = require('../service');
const kimi = require('../../connectors/kimi/machine.js');
function setup() {
  const root = makeTempSync('kimi-turns-');
  const machine = Object.create(MachineService.prototype);
  machine.stateDir = root; machine.sessions = {}; machine.startingMeta = new Map(); machine.persistSessions = async () => {};
  machine.tmux = () => ({ ok: true, stdout: '' }); machine.liveTmux = () => new Set();
  machine.hook = async (name, event) => { machine.events.push(event); }; machine.events = [];
  const session = { name: 'wc-abc-worker', thread_id: 'abc', cli: 'kimi', status: 'ready', account_dir: root, created_at: new Date(Date.now()-10000).toISOString(), ready_at: new Date().toISOString() };
  machine.sessions[session.name] = session;
  function log(id, rows, agent = 'main') {
    const file = path.join(root, 'sessions/work', id, 'agents', agent, 'wire.jsonl'); fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, rows.map(row => JSON.stringify(row)).join('\n')+'\n'); return file;
  }
  const metadata = { type: 'metadata', protocol_version: '1.5', min_protocol_version: '1.5' };
  const prompt = name => ({ type: 'turn.prompt', origin: { kind: 'user' }, input: [{ type: 'text', text: `[wc:role] Role: worker\nSession: ${name}\n` }] });
  return { machine, session, log, metadata, prompt };
}
test('binding rejects a role message quoted after ordinary prompt text', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  const row = prompt(session.name);
  row.input = [{ type: 'text', text: 'Hello ' }, { type: 'text', text: `[wc:role] Role: worker\nSession: ${session.name}\nRead …` }];
  log('quoted', [metadata, row]);
  await machine.bindTranscript(session);
  assert.equal(session.source_transcript, undefined);
});
test('binding joins role message text parts before checking its session line', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  const row = prompt(session.name);
  row.input = [{ type: 'text', text: '[wc:role] Role: worker\n' }, { type: 'text', text: `Session: ${session.name}\nRead …` }];
  const file = log('split', [metadata, row]);
  await machine.bindTranscript(session);
  assert.equal(session.source_transcript, file);
});
test('binding is shared and selects each session marker, ignoring subagents', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  const other = { ...session, name: 'wc-abc-worker-2' }; machine.sessions[other.name] = other;
  log('sub', [metadata, prompt(session.name), { type: 'turn.ended', agentId: 'main', turnId: 1, reason: 'completed' }], 'other');
  const a = log('a', [metadata, prompt(session.name)]), b = log('b', [metadata, prompt(other.name)]);
  await Promise.all([machine.bindTranscript(session), machine.pollTurns()]);
  assert.equal(session.source_transcript, a); assert.equal(other.source_transcript, b); assert.deepEqual(machine.events, []);
  assert.equal((await kimi.findTranscript(session, session.account_dir)), a);
});
test('turn zero and all outcomes are mapped, persisted and not repeated', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  const ends = ['completed', 'cancelled', 'failed', 'failed', 'failed', 'other'].map((reason, turnId) => ({ type: 'turn.ended', agentId: 'main', turnId, reason, ...(turnId === 2 ? { error: 'rate limit' } : turnId === 3 ? { error: { code: 'bad', message: 'outer', cause: { code: 'provider.rate_limit', message: 'inner' } } } : {}) }));
  log('one', [metadata, prompt(session.name), ...ends, { type: 'turn.ended', agentId: 'sub', turnId: 9, reason: 'completed' }]);
  await machine.pollTurns(); await machine.pollTurns();
  assert.deepEqual(machine.events.map(e => e.type), ['turn-ended','turn-ended','limit-hit','limit-hit','turn-failed','turn-failed']);
  assert.equal(machine.events[1].interrupted, true); assert.equal(machine.events[2].error, 'rate limit'); assert.equal(machine.events[3].error, '[bad] outer: inner'); assert.equal(machine.events[4].error, 'Kimi Code turn failed'); assert.equal(machine.events[5].error, 'Kimi Code turn ended (other)');
  assert.deepEqual(machine.events.map(e => e.turn_id), [0,1,2,3,4,5]); assert.ok(machine.events.every(e => e.transcript_path === session.source_transcript));
  assert.equal(session.kimi_last_turn, 5); assert.ok(session.kimi_offset > 0);
});
test('incompatible marker and missing binding stop with a reason', async () => {
  for (const meta of [{ protocol_version: '2.0' }, { protocol_version: '1.5', min_protocol_version: '1.9' }]) {
    const { machine, session, log, prompt } = setup(); log('one', [{ type:'metadata', ...meta }, prompt(session.name)]);
    await machine.pollTurns(); assert.match(session.end_reason, /format changed/); assert.equal(session.status, 'stopped');
  }
  const { machine, session } = setup(); const now = Date.now(); session.ready_at = new Date(now-119999).toISOString(); const original = Date.now; Date.now = () => now;
  try { await machine.pollTurns(); assert.equal(session.end_reason, undefined); Date.now = () => now + 1; await machine.pollTurns(); assert.equal(session.end_reason, "Couldn't find Kimi Code's log for this session"); assert.equal(machine.sessionList().find(s => s.name === session.name).end_reason, session.end_reason); } finally { Date.now = original; }
});
test('protocol versions must be well formed and respect the full minimum', async () => {
  for (const [meta, compatible] of [
    [{ protocol_version: '1.5', min_protocol_version: '1.5.1' }, false],
    [{ protocol_version: '1.5', min_protocol_version: '1.bad' }, false],
    [{ protocol_version: '1.bad' }, false],
    [{}, false],
    [{ protocol_version: '1.5', min_protocol_version: '1.5' }, true],
    [{ protocol_version: '1.5', min_protocol_version: '1.4.9' }, true],
    [{ protocol_version: '1.5', min_protocol_version: '1.6' }, false],
    [{ protocol_version: '1.5', min_protocol_version: '2.0' }, false],
  ]) {
    const { machine, session, log, prompt } = setup();
    const file = log('one', [{ type: 'metadata', ...meta }, prompt(session.name)]);
    await machine.pollTurns();
    if (compatible) assert.equal(session.source_transcript, file, JSON.stringify(meta));
    else assert.match(session.end_reason, /format changed/, JSON.stringify(meta));
  }
});
test('fatal stop refuses input and waits for confirmed absence', async () => {
  const { machine, session } = setup(); Object.assign(session, { role: 'worker', end_reason: 'lost', session_instance: 'fatal-worker', pane_generation: 2 }); const targets = []; let listingFails = true;
  machine.tmux = args => { targets.push(args); if (args[0] === 'list-sessions') return listingFails ? { ok:false, stderr:'failure', status:1 } : { ok:true, stdout:`${session.name}-2\n` }; return { ok:false, stderr:'gone' }; };
  machine.liveTmux = MachineService.prototype.liveTmux; machine.log = () => {};
  assert.deepEqual(await machine.stop(session.name), {
    pending: true, state: 'unknown', name: session.name, thread_id: 'abc',
    session_instance: 'fatal-worker', pane_generation: 2, end_reason: 'lost',
  });
  assert.equal(session.status, 'ready');
  assert.throws(() => machine.raw(session.name, 'x'), /lost/); await assert.rejects(machine.submit(session.name, 'x'), /lost/);
  assert.deepEqual(targets, [['kill-session','-t',`=${session.name}`],['list-sessions','-F','#S']]);
  listingFails = false; await machine.stop(session.name); assert.equal(session.status, 'stopped');
  assert.deepEqual(targets[2], ['kill-session','-t',`=${session.name}`]);
});

test('unrelated incompatible logs are ignored and truncation stops a bound session', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  log('bad', [{ type:'metadata', protocol_version:'2.0' }, { text:`quoted [wc:role]\nSession: ${session.name}` }]);
  const file = log('good', [metadata, prompt(session.name), { type:'turn.ended', agentId:'main', turnId:0, reason:'completed' }]);
  await machine.pollTurns(); assert.equal(session.source_transcript, file); assert.equal(machine.events.length, 1);
  fs.writeFileSync(file, ''); await machine.pollTurns(); assert.match(session.end_reason, /disappeared or was replaced/);
});
test('spool gate holds later turns until the previous event drains', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  log('good', [metadata, prompt(session.name), ...[0, 1].map(turnId => ({ type:'turn.ended', agentId:'main', turnId, reason:'completed' }))]);
  let blocked = false; machine.spoolWaiting = async () => blocked;
  machine.hook = async (name, event) => { machine.events.push(event); blocked = true; };
  await machine.pollTurns(); assert.deepEqual(machine.events.map(e => e.turn_id), [0]);
  await machine.pollTurns(); assert.equal(machine.events.length, 1);
  blocked = false; await machine.pollTurns(); assert.deepEqual(machine.events.map(e => e.turn_id), [0, 1]);
});
test('offset stays behind an unhandled turn when the spool drains after breaking', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  log('good', [metadata, prompt(session.name), ...[0, 1].map(turnId => ({ type: 'turn.ended', agentId: 'main', turnId, reason: 'completed' }))]);
  let calls = 0;
  machine.spoolWaiting = async () => ++calls === 3;
  await machine.pollTurns();
  assert.deepEqual(machine.events.map(e => e.turn_id), [0]);
  assert.equal(session.kimi_offset || 0, 0);
  await machine.pollTurns();
  assert.deepEqual(machine.events.map(e => e.turn_id), [0, 1]);
});
test('copier refuses replaced or shortened Kimi logs', async () => {
  const { machine, session, log, metadata, prompt } = setup(); const file = log('good', [metadata, prompt(session.name)]);
  await machine.bindTranscript(session); await machine.copyTranscriptNow(session, file);
  const copied = fs.readFileSync(session.transcript_path, 'utf8');
  fs.writeFileSync(file, '{}\n'); await machine.copyTranscriptNow(session, file);
  assert.equal(fs.readFileSync(session.transcript_path, 'utf8'), copied);
  fs.renameSync(file, file + '.old'); fs.writeFileSync(file, JSON.stringify({ text:'foreign' }) + '\n');
  await machine.copyTranscriptNow(session, file); assert.equal(fs.readFileSync(session.transcript_path, 'utf8'), copied);
});

test('chat binds before polling and simultaneous chat and polling share identity', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  const file = log('own', [metadata, prompt(session.name)]);
  const [chat] = await Promise.all([machine.transcript(session.name), machine.pollTurns()]);
  const stat = fs.statSync(file);
  assert.match(chat.data, /Session: wc-abc-worker/);
  assert.equal(session.source_transcript, file); assert.equal(session.kimi_session_id, 'own');
  assert.deepEqual(session.kimi_log_id, { dev: stat.dev, ino: stat.ino });
  assert.equal(session.transcript_source.ino, stat.ino);
});

test('persisted offsets catch up after restart and a crash before saving replays the turn', async () => {
  const { session, log, metadata, prompt } = setup(); const root = session.account_dir;
  const machine = new MachineService({ win: noWsl, stateDir: root }); machine.sessions[session.name] = session;
  machine.config = {}; machine.hook = async (name, event) => { await machine.spool('events', { ...event, session: name, prepared: true }); };
  const file = log('own', [metadata, prompt(session.name), { type:'turn.ended', agentId:'main', turnId:0, reason:'completed' }]);
  await machine.pollTurns(); const spool = path.join(root, 'spool/events');
  for (const name of fs.readdirSync(spool)) fs.unlinkSync(path.join(spool, name));
  // Persist an offset after turn zero and restart from the actual state file.
  await machine.pollTurns(); const before = fs.readFileSync(machine.sessionsPath, 'utf8');
  fs.appendFileSync(file, JSON.stringify({ type:'turn.ended', agentId:'main', turnId:1, reason:'completed' })+'\n');
  const restarted = new MachineService({ win: noWsl, stateDir:root }); restarted.config = {}; restarted.sessions = JSON.parse(before);
  const events = []; restarted.hook = async (name,event) => events.push(event);
  await restarted.pollTurns(); await restarted.pollTurns(); assert.deepEqual(events.map(e => e.turn_id), [1]);
  // The event is durable but the session record can still be the pre-save version.
  fs.writeFileSync(restarted.sessionsPath, before); restarted.sessions = JSON.parse(fs.readFileSync(restarted.sessionsPath, 'utf8'));
  await restarted.spool('events', { ...events[0], session:session.name, prepared:true });
  assert.equal(await restarted.spoolWaiting(restarted.sessions[session.name]), true);
  for (const name of fs.readdirSync(spool)) fs.unlinkSync(path.join(spool, name));
  await restarted.pollTurns(); assert.deepEqual(events.map(e => e.turn_id), [1, 1]);
});

test('missing log requires continuous failures and delivery failures never start the clock', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  const file = log('own', [metadata, prompt(session.name), { type:'turn.ended', agentId:'main', turnId:0, reason:'completed' }]);
  machine.sessionsPath = path.join(machine.stateDir, 'sessions.json'); machine.persistSessions = MachineService.prototype.persistSessions;
  let now = 100000; const oldNow = Date.now; Date.now = () => now;
  try {
    machine.hook = async () => { throw new Error('hub failure'); }; machine.log = () => {};
    await machine.pollTurns(); now += 31000; await machine.pollTurns();
    assert.equal(session.kimi_missing_since, undefined); assert.equal(session.end_reason, undefined);
    fs.renameSync(file, file + '.saved'); await machine.pollTurns(); assert.equal(session.kimi_missing_since, now); assert.equal(JSON.parse(fs.readFileSync(machine.sessionsPath, 'utf8'))[session.name].kimi_missing_since, now);
    now += 29000; fs.renameSync(file + '.saved', file); await machine.pollTurns(); assert.equal(session.kimi_missing_since, undefined); assert.equal(JSON.parse(fs.readFileSync(machine.sessionsPath, 'utf8'))[session.name].kimi_missing_since, undefined);
    fs.renameSync(file, file + '.saved'); await machine.pollTurns(); now += 30000; await machine.pollTurns();
    assert.equal(session.end_reason, "Kimi Code's log for this session disappeared or was replaced");
  } finally { Date.now = oldNow; }
});

test('persistence errors after a successful log read do not start the missing clock', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  log('own', [metadata, prompt(session.name), { type:'turn.ended', agentId:'main', turnId:0, reason:'completed' }]);
  await machine.bindTranscript(session); machine.log = () => {}; machine.persistSessions = async () => { throw new Error('disk'); };
  await machine.pollTurns(); assert.equal(session.kimi_missing_since, undefined); assert.equal(session.end_reason, undefined);
});

test('copier does not open source after fatal and ignores swapped opened file', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  const file = log('own', [metadata, prompt(session.name)]); await machine.bindTranscript(session);
  const oldOpen = fs.promises.open; let swapped = false;
  fs.promises.open = async (name, ...args) => { if (name === file && !swapped) { swapped = true; fs.renameSync(file, file + '.old'); fs.writeFileSync(file, '{"foreign":true}\n'); } return oldOpen(name, ...args); };
  try { assert.deepEqual((await machine.copyTranscriptNow(session, file)).lines, []); } finally { fs.promises.open = oldOpen; }
  session.end_reason = 'lost'; fs.unlinkSync(file);
  assert.deepEqual((await machine.copyTranscriptNow(session, file)).lines, []);
});

test('recovery stops Kimi while leaving Claude and marker-priority panes alone', async () => {
  const { machine } = setup(); machine.sessions = {};
  const panes = { 'wc-a-worker': '│ >\nAsk When Needed  K3.1 Pro thinking: high  …/clone/wc/db3f0b03dcf6  wc/db3f0b03dcf6\ncontext: 0% (0/256k)', 'wc-b-worker': '│ >\ncontext: 10%', 'wc-c-worker': 'Codex\n› input\ncontext: 0%', 'wc-d-worker': '│ >\nNever Ask  K3 thinking: high  …/worktrees/clone/wc-smoke-w2  wc-smoke-w2\ncontext: 7% (17.5k/256k)', 'wc-e-worker': '│ >\nAsk When Needed  K2.7 Code Highspeed thinking\ncontext: 0% (0/256k)', 'wc-f-worker': 'Antigravity CLI\n> input', 'wc-g-worker': 'Claude Code\n│ >\ncontext: 10%\n  bypass permissions on', 'wc-h-worker': '▶ Run this command?\n▶ 1. Approve once\n  2. Reject\nAsk When Needed  K3.1 Pro thinking: high\ncontext: 5% (13k/256k)', 'wc-i-worker': ' ──────────────────────────────────────────────\n  Trust this folder?\n  ↑↓ navigate · Enter select · Esc exit\n\n  /tmp/example/worktrees/clone/wc-smoke-w1\n\n  No project integrations or instructions to activate.\n\n  Trust is remembered for this folder, including future project config changes.\n  Tool approvals follow your permission settings.\n\n   ❯ Trust and continue\n     Exit\n ──────────────────────────────────────────────', 'wc-j-worker': 'Claude Code says: Trust this folder? is what the prompt displayed, but no options are present.', 'wc-k-worker': '│ >\nAsk When Needed  K3.1 Pro  …/clone/wc/db3f0b03dcf6  wc/db3f0b03dcf6\ncontext: 3% (8k/256k)', 'wc-l-worker': 'Claude Code\n│ >\nThe Kimi footer starts with Ask When Needed\ncontext: 10%' };
  machine.liveTmux = () => new Set(Object.keys(panes));
  machine.tmux = args => ({ ok:true, stdout: args[0] === 'capture-pane' ? panes[args.at(-1).replace(/^=(.*):$/, '$1')] : '/tmp' });
  await machine.recoverFromTmux();
  assert.equal(machine.sessions['wc-a-worker'].end_reason, 'Lost track of this Kimi Code session after a machine restart; restart it');
  assert.equal(machine.sessions['wc-i-worker'].cli, 'kimi'); assert.equal(machine.sessions['wc-i-worker'].end_reason, 'Lost track of this Kimi Code session after a machine restart; restart it');
  assert.equal(machine.sessions['wc-j-worker'].cli, 'claude'); assert.equal(machine.sessions['wc-k-worker'].cli, 'kimi'); assert.equal(machine.sessions['wc-l-worker'].cli, 'claude');
  assert.equal(machine.sessions['wc-b-worker'].cli, 'claude'); assert.equal(machine.sessions['wc-c-worker'].cli, 'codex');
  assert.equal(machine.sessions['wc-h-worker'].cli, 'kimi'); assert.equal(machine.sessions['wc-h-worker'].end_reason, 'Lost track of this Kimi Code session after a machine restart; restart it'); assert.equal(machine.sessions['wc-d-worker'].cli, 'kimi'); assert.equal(machine.sessions['wc-e-worker'].cli, 'kimi'); assert.equal(machine.sessions['wc-f-worker'].cli, 'agy'); assert.equal(machine.sessions['wc-g-worker'].cli, 'claude');
  const targets = []; machine.tmux = args => { targets.push(args); return { ok:true, stdout:'' }; }; machine.liveTmux = () => new Set();
  await machine.pollTurns(); assert.deepEqual(targets, [['kill-session','-t','=wc-a-worker'], ['kill-session','-t','=wc-d-worker'], ['kill-session','-t','=wc-e-worker'], ['kill-session','-t','=wc-h-worker'], ['kill-session','-t','=wc-i-worker'], ['kill-session','-t','=wc-k-worker']]); assert.equal(machine.sessions['wc-a-worker'].status, 'stopped');
});

test('outage spools one turn at a time and drains in order even when the clock moves backwards', async () => {
  const { session, log, metadata, prompt } = setup();
  const root = session.account_dir; const machine = new MachineService({ win: noWsl, stateDir: root });
  machine.config = {}; machine.sessions[session.name] = session;
  log('own', [metadata, prompt(session.name), ...[0,1].map(turnId => ({ type:'turn.ended', agentId:'main', turnId, reason:'completed' }))]);
  let now = Date.now(); const oldNow = Date.now; Date.now = () => now;
  const received = []; const http = require('node:http');
  const hub = http.createServer((req,res) => { let data=''; req.on('data', x => data += x); req.on('end', () => { received.push(JSON.parse(data)); res.writeHead(200); res.end('{}'); }); });
  try {
    await machine.pollTurns(); await machine.pollTurns();
    const spool = path.join(root, 'spool/events'); assert.equal(fs.readdirSync(spool).length, 1);
    assert.equal(session.kimi_last_turn, 0);
    await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve)); machine.config.hub_url = `http://127.0.0.1:${hub.address().port}`;
    await machine.drainSpool('events'); now -= 100000; await machine.pollTurns();
    assert.deepEqual(received.map(e => e.turn_id), [0, 1]); assert.equal(fs.readdirSync(spool).length, 0);
  } finally { Date.now = oldNow; if (hub.listening) await new Promise(resolve => hub.close(resolve)); }
});

test('HTTP pending stop, archive and hook preserve pending session and its worktree', async () => {
  const root = makeTempSync('kimi-http-turns-'), secret = path.join(root, 'secret'); fs.writeFileSync(secret, 'secret');
  const http = require('node:http'), probe = http.createServer(); await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  const machine = new MachineService({ win: noWsl, stateDir: root, host:'127.0.0.1', port, secretFile:secret });
  machine.liveTmux = () => new Set(); await machine.listen();
  const worktree = path.join(root, 'work'); fs.mkdirSync(worktree);
  const session = { name:'wc-abc-worker', thread_id:'abc', cli:'kimi', status:'ready', token:'token', end_reason:'lost', worktree, created_worktree:true, role:'worker', session_instance:'http-worker', pane_generation:2 };
  machine.sessions[session.name] = session;
  const otherWorktree = path.join(root, 'other'); fs.mkdirSync(otherWorktree);
  const other = { name:'wc-abc-worker-2', thread_id:'abc', cli:'claude', status:'stopped', worktree:otherWorktree, created_worktree:true, role:'worker' }; machine.sessions[other.name] = other; let calls = [];
  const pendingWorktree = path.join(root, 'pending'); fs.mkdirSync(pendingWorktree);
  const pending = { name:'wc-abc-worker-4', thread_id:'abc', cli:'kimi', status:'ready', end_reason:'pending too', worktree:pendingWorktree, created_worktree:true, role:'worker' }; machine.sessions[pending.name] = pending;
  const finishedWorktree = path.join(root, 'finished'); fs.mkdirSync(finishedWorktree);
  const finished = { name:'wc-abc-worker-3', thread_id:'abc', cli:'kimi', status:'ready', end_reason:'other lost', worktree:finishedWorktree, created_worktree:true, role:'worker' }; machine.sessions[finished.name] = finished;
  const upload = path.join(root, 'uploads/abc/123-test'); fs.mkdirSync(path.dirname(upload), { recursive:true }); fs.writeFileSync(upload, 'upload');
  machine.tmux = args => { calls.push(args); return { ok:false, stderr:'failure', status:1 }; };
  machine.liveTmux = () => new Set([session.name, pending.name]);
  const request = (route, method, body, token = 'secret') => fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { [token === 'token' ? 'x-wheelchair-session-token' : 'x-wheelchair-machine-secret']:token, 'content-type':'application/json' }, ...(body ? { body:JSON.stringify(body) } : {}) });
  try {
    let response = await request('/v1/sessions/wc-abc-worker','DELETE'); assert.equal(response.status,202);
    assert.deepEqual(await response.json(), {
      pending: true, state: 'running', name: session.name, thread_id: 'abc',
      session_instance: 'http-worker', pane_generation: 2, end_reason: 'lost',
    });
    response = await request('/v1/archive','POST',{thread_id:'abc'}); assert.equal(response.status,200); const result = await response.json();
    assert.deepEqual(result, { pending:true, pending_sessions:[session.name,pending.name], stopped:[finished.name], committed:[], removed:[], kept:[{worktree,reason:'lost'},{worktree:pendingWorktree,reason:'pending too'}] });
    assert.equal(machine.sessions[session.name],session); assert.equal(machine.sessions[other.name],other); assert.equal(finished.status,'stopped');
    const saved = JSON.parse(fs.readFileSync(machine.sessionsPath,'utf8')); assert.equal(saved[session.name].status,'ready'); assert.equal(saved[pending.name].status,'ready'); assert.equal(saved[finished.name].status,'stopped');
    assert.ok(fs.existsSync(worktree)); assert.ok(fs.existsSync(otherWorktree)); assert.ok(fs.existsSync(finishedWorktree)); assert.ok(fs.existsSync(pendingWorktree)); assert.equal(fs.readFileSync(upload,'utf8'),'upload');
    for (const [endpoint,body] of [['submit',{text:'test'}], ['keys',{keys:'x'}]]) { response = await request(`/v1/sessions/${session.name}/${endpoint}`,'POST',body); assert.equal(response.status,409); assert.equal((await response.json()).error,'lost'); }
    assert.ok(calls.filter(args => args[0] === 'kill-session').every(args => [ `=${session.name}`, `=${pending.name}`, `=${finished.name}` ].includes(args.at(-1))));
    const chatSession = { name:'wc-def-worker', thread_id:'def', cli:'kimi', status:'ready', account_dir:root, token:'other-token', created_at:new Date(Date.now()-10000).toISOString(), ready_at:new Date().toISOString() };
    machine.sessions[chatSession.name] = chatSession;
    const chatFile = path.join(root, 'sessions/work/chat/agents/main/wire.jsonl'); fs.mkdirSync(path.dirname(chatFile), {recursive:true});
    fs.writeFileSync(chatFile, [ {type:'metadata',protocol_version:'1.5'}, {type:'turn.prompt',origin:{kind:'user'},input:[{type:'text',text:`[wc:role] Role: worker\nSession: ${chatSession.name}\n`}]} ].map(JSON.stringify).join('\n')+'\n');
    const [chatResponse] = await Promise.all([request(`/v1/sessions/${chatSession.name}/transcript`,'GET'), machine.pollTurns()]);
    assert.match((await chatResponse.json()).data, /Session: wc-def-worker/); assert.equal(chatSession.source_transcript,chatFile); assert.equal(chatSession.kimi_session_id,'chat');
    const chatStat = fs.statSync(chatFile); assert.deepEqual(chatSession.kimi_log_id,{dev:chatStat.dev,ino:chatStat.ino});
    let hookCalls = 0; machine.hook = async () => { hookCalls++; };
    for (const type of ['turn-ended','prompt','turn-failed']) {
      response = await request('/v1/agent/hooks','POST',{type,notification_type:'permission_prompt',transcript_path:'/other'},'token');
      assert.deepEqual(await response.json(),{ignored:true});
    }
    assert.equal(hookCalls,0); assert.equal(session.source_transcript,undefined); assert.equal(session.prompt_open,undefined);
    response = await request('/v1/sessions','GET'); assert.equal((await response.json()).find(s => s.name === session.name).end_reason,'lost');
    machine.liveTmux = () => new Set();
    response = await request(`/v1/sessions/${session.name}`,'DELETE'); assert.equal(response.status,200); assert.deepEqual(await response.json(),{ok:true,end_reason:'lost'});
    const deadline = { name:'wc-ghi-worker', thread_id:'ghi', cli:'kimi', status:'ready', account_dir:root, created_at:new Date(Date.now()-130000).toISOString(), ready_at:new Date(Date.now()-120000).toISOString() };
    machine.sessions[deadline.name] = deadline; machine.liveTmux = () => new Set(); await machine.pollTurns();
    response = await request('/v1/sessions','GET'); const listed = (await response.json()).find(s => s.name === deadline.name);
    assert.equal(listed.end_reason, "Couldn't find Kimi Code's log for this session"); assert.equal(listed.status,'stopped');
  } finally { await new Promise(resolve => machine.server.close(resolve)); }
});


test('sign-in refuses when no Kimi binary is installed', async () => {
  const oldPath = process.env.PATH, oldHome = process.env.HOME;
  try {
    process.env.PATH = '/usr/bin:/bin'; process.env.HOME = makeTempSync('kimi-no-binary-');
    const machine = Object.create(MachineService.prototype);
    await assert.rejects(machine.startLogin({account:'default-kimi',cli:'kimi'}), /Kimi Code is not installed/);
  } finally { process.env.PATH = oldPath; process.env.HOME = oldHome; }
});
test('duplicate turn ends in one read hand off once', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  log('duplicate', [metadata, prompt(session.name), ...[0, 0, 1].map(turnId => ({ type: 'turn.ended', agentId: 'main', turnId, reason: 'completed' }))]);
  await machine.pollTurns(); assert.deepEqual(machine.events.map(event => event.turn_id), [0, 1]);
});

test('HTTP start retry and listing keep Kimi binding state private', async () => {
  const { machine: source, session, log, metadata, prompt } = setup();
  log('bound', [metadata, prompt(session.name), { type:'turn.ended', agentId:'main', turnId:0, reason:'completed' }]);
  await source.pollTurns(); await source.transcript(session.name); session.kimi_missing_since = 123; session.end_reason = 'lost';
  const fields = ['kimi_session_id', 'source_transcript', 'kimi_log_id', 'kimi_offset', 'kimi_last_turn', 'kimi_missing_since', 'transcript_source'];
  const root = makeTempSync('kimi-public-'), secret = path.join(root, 'secret'); fs.writeFileSync(secret, 'secret');
  const http = require('node:http'), probe = http.createServer(); await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  const machine = new MachineService({ win: noWsl, stateDir:root, host:'127.0.0.1', port, secretFile:secret });
  machine.liveTmux = () => new Set();
  const other = { name:'wc-abc-worker-2', role:'worker', cli:'claude', thread_id:'abc', token:'token', status:'ready' };
  await machine.listen(); machine.sessions[session.name] = session; machine.sessions[other.name] = other;
  try {
    const headers = { 'x-wheelchair-machine-secret':'secret', 'content-type':'application/json' };
    const start = async s => { const response = await fetch(`http://127.0.0.1:${port}/v1/sessions`, { method:'POST', headers, body:JSON.stringify({ name:s.name, role:s.role || 'worker', cli:s.cli, thread_id:'abc', token:'token' }) }); assert.equal(response.status, 201); return response.json(); };
    const retried = await start(session), otherReply = await start(other);
    const listed = await (await fetch(`http://127.0.0.1:${port}/v1/sessions`, { headers })).json();
    for (const field of fields) { assert.ok(Object.hasOwn(session, field), field); assert.ok(!Object.hasOwn(retried, field), field); assert.ok(!Object.hasOwn(listed.find(s => s.name === session.name), field), field); }
    assert.ok(session.transcript_source); assert.equal(retried.end_reason, 'lost'); assert.equal(listed.find(s => s.name === session.name).end_reason, 'lost');
    assert.deepEqual(otherReply, other); assert.deepEqual(listed.find(s => s.name === other.name), { ...other, codex_thread_id:null, managed:true, running:false });
    let finish; machine.startNamed = () => new Promise(resolve => { finish = resolve; });
    const input = { name:'wc-abc-worker-3', role:'worker', cli:'kimi', thread_id:'abc', token:'token' };
    const first = machine.start(input), joined = machine.start(input); finish({ ...session, name:input.name });
    for (const reply of await Promise.all([first, joined])) for (const field of fields) assert.ok(!Object.hasOwn(reply, field), field);
  } finally { await new Promise(resolve => machine.server.close(resolve)); }
});

test('fatal verifier stop and archive remove created worktrees, while worker stop keeps its checkout', async () => {
  const { execFileSync } = require('node:child_process');
  const root = makeTempSync('kimi-git-'), repo = path.join(root, 'repo'); fs.mkdirSync(repo);
  const git = (...args) => execFileSync('git', args, { encoding:'utf8', stdio:['ignore','pipe','pipe'] });
  git('init', repo); git('-C', repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--allow-empty', '-m', 'initial');
  const machine = new MachineService({ win: noWsl, stateDir:path.join(root, 'state') }); machine.tmux = () => ({ok:true}); machine.liveTmux = () => new Set();
  const make = (name, role, thread) => { const worktree = path.join(root, name); git('-C', repo, 'worktree', 'add', '--detach', worktree); const session = { name, role, thread_id:thread, cli:'kimi', end_reason:'lost', status:'ready', created_worktree:true, worktree }; machine.sessions[name] = session; return session; };
  const stopped = make('wc-stop-verifier', 'verifier', 'stop');
  await machine.stop(stopped.name); assert.equal(fs.existsSync(stopped.worktree), false); assert.ok(!git('-C', repo, 'worktree', 'list', '--porcelain').includes(stopped.worktree));
  const archived = make('wc-archive-verifier', 'verifier', 'archive');
  await machine.archive('archive'); assert.equal(fs.existsSync(archived.worktree), false); assert.ok(!git('-C', repo, 'worktree', 'list', '--porcelain').includes(archived.worktree));
  const worker = make('wc-worker-worker', 'worker', 'worker');
  await machine.stop(worker.name); assert.ok(fs.existsSync(worker.worktree)); assert.ok(git('-C', repo, 'worktree', 'list', '--porcelain').includes(worker.worktree));
});

test('unchanged Kimi copy does not read source content or persist', async () => {
  const { machine, session, log, metadata, prompt } = setup(); const file = log('idle', [metadata, prompt(session.name)]);
  await machine.bindTranscript(session); await machine.copyTranscriptNow(session, file);
  const promises = require('node:fs/promises'); const open = promises.open; const persist = machine.persistSessions;
  promises.open = async (name, ...args) => { const handle = await open(name, ...args); if (name === file) handle.read = async () => { throw new Error('source read'); }; return handle; };
  machine.persistSessions = async () => { throw new Error('registry write'); };
  try { assert.deepEqual(await machine.copyTranscriptNow(session, file), { offset: session.transcript_source.offset, lines: [] }); }
  finally { promises.open = open; machine.persistSessions = persist; }
});

test('Kimi leadInputComposer, leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion distinguish verified evidence from uncertain signals', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  // Composer checks
  assert.deepEqual(kimi.leadInputComposer(session, '│ >\nAsk When Needed\ncontext: 0%\n'), { focused: true, empty: true });
  assert.deepEqual(kimi.leadInputComposer(session, '│ > hello kimi\ncontext: 0%\n'), { focused: true, empty: false, draft: 'hello kimi' });
  assert.deepEqual(kimi.leadInputComposer(session, '│ > [Pasted Content 2000 chars]\ncontext: 0%\n'), { focused: true, empty: false, pasteIndicator: true, paste_text: '[Pasted Content 2000 chars]' });
  assert.deepEqual(kimi.leadInputComposer(session, '│ > clipped…\ncontext: 0%\n'), { focused: true, empty: false, draft: 'clipped…', truncated: true });
  assert.deepEqual(kimi.leadInputComposer(session, '▶ Run this command?\n▶ 1. Approve once\n  2. Reject\n'), { focused: false, empty: false });

  // Unbound session returns null boundary
  assert.equal(await kimi.leadInputBoundary(session, '│ >\ncontext: 0%\n'), null);

  const file = log('ev', [metadata, prompt(session.name), { type: 'turn.ended', agentId: 'main', turnId: 0, reason: 'completed' }]);
  await machine.bindTranscript(session);
  const boundary = await kimi.leadInputBoundary(session, '│ >\ncontext: 0%\n');
  assert.equal(boundary.file, file);
  assert.equal(boundary.boundary_offset, fs.statSync(file).size);

  // Negatives: pre-boundary role message, subagent prompt, non-user origin, working pane without wire prompt
  assert.deepEqual(
    await kimi.leadInputEvidence(session, { text: `[wc:role] Role: worker\nSession: ${session.name}`, boundary }, '• Working\n'),
    { disposition: 'pending' }
  );
  fs.appendFileSync(file, [
    JSON.stringify({ type: 'turn.prompt', agentId: 'sub', origin: { kind: 'user' }, input: [{ type: 'text', text: 'queued lead message' }] }),
    JSON.stringify({ type: 'turn.prompt', agentId: 'main', origin: { kind: 'system' }, input: [{ type: 'text', text: 'queued lead message' }] }),
  ].join('\n') + '\n');
  assert.deepEqual(
    await kimi.leadInputEvidence(session, { text: 'queued lead message', boundary }, '• Working\n'),
    { disposition: 'pending' }
  );

  // Positive: main-agent user-origin turn.prompt after boundary
  fs.appendFileSync(file, JSON.stringify({ type: 'turn.prompt', agentId: 'main', turnId: 1, origin: { kind: 'user' }, input: [{ type: 'text', text: 'queued lead message' }] }) + '\n');
  const activeEv = await kimi.leadInputEvidence(session, { text: 'queued lead message', boundary }, '');
  assert.equal(activeEv.disposition, 'accepted');
  assert.equal(activeEv.turn_id, '1');
  assert.equal(activeEv.turn_state, 'active');
  assert.deepEqual(await kimi.leadInputTurn(session, '', { turn_id: '1', boundary }), { turn_id: '1', turn_state: 'active' });
  assert.deepEqual(await kimi.leadInputCompletion(session, { turn_id: 1 }, { turn_id: '1', boundary }, ''), { turn_id: '1', disposition: 'pending', reason: 'turn_active' });

  // Unread completion record (even before turnPoller advances kimi_offset) settles turn and completion
  fs.appendFileSync(file, JSON.stringify({ type: 'turn.ended', agentId: 'main', turnId: 1, reason: 'cancelled' }) + '\n');
  const endedTurn = await kimi.leadInputTurn(session, '', { turn_id: '1', boundary });
  assert.equal(endedTurn.turn_state, 'ended');
  assert.equal(endedTurn.interrupted, true);
  const comp = await kimi.leadInputCompletion(session, { turn_id: 1 }, { turn_id: '1', boundary }, '');
  assert.equal(comp.disposition, 'terminal');
  assert.equal(comp.interrupted, true);
});

test('Kimi stop before binding and ordered polled completion', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  // Stop before binding: no source_transcript yet, pollTurns does not emit or bind if no log exists
  session.end_reason = 'stopped early';
  await machine.pollTurns();
  assert.equal(session.source_transcript, undefined);
  assert.equal(session.status, 'stopped');

  // Ordered polled completion for out-of-order turn.ended rows in wire.jsonl
  const { machine: m2, session: s2, log: log2, metadata: meta2, prompt: prompt2 } = setup();
  log2('ordered', [
    meta2,
    prompt2(s2.name),
    { type: 'turn.ended', agentId: 'main', turnId: 2, reason: 'completed' },
    { type: 'turn.ended', agentId: 'main', turnId: 0, reason: 'completed' },
    { type: 'turn.ended', agentId: 'main', turnId: 1, reason: 'completed' },
  ]);
  await m2.pollTurns();
  assert.deepEqual(m2.events.map(e => e.turn_id), [0, 1, 2]);
  assert.equal(s2.kimi_last_turn, 2);
});

test('Kimi observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes', () => {
  const permPane = [
    '╭────────────────────────╮',
    '│ Run this command?      │',
    '│ ls -la                 │',
    '│ ▶ 1. Approve once      │',
    '│   2. Approve for this session │',
    '│   3. Reject            │',
    '╰────────────────────────╯',
  ].join('\n');
  const obs1 = kimi.observeTerminalState({}, permPane);
  assert.equal(obs1.focus, 'prompt');
  assert.equal(obs1.prompt.recognized, true);
  assert.equal(obs1.prompt.scope, 'permission');
  assert.equal(obs1.prompt.action, 'approve_once');
  assert.deepEqual(obs1.prompt.allowed_actions, ['approve_once', 'approve_session', 'reject']);
  assert.equal(obs1.prompt.action_visible, true);
  assert.equal(obs1.prompt.action_line, 3);
  assert.deepEqual(obs1.prompt.action_keys, { approve_once: ['Enter', 'C-m'], reject: ['Escape'] });
  assert.deepEqual(obs1.prompt.authorized_keys, { confirm: ['Enter', 'C-m'], cancel: ['Escape'], amend: [] });

  // Plan prompt
  const planPane = '│ Ready to build with this plan? │\n│ ❯ Approve │\n│ Reject │\n│ Revise plan │';
  const obsPlan = kimi.observeTerminalState({}, planPane);
  assert.equal(obsPlan.focus, 'prompt');
  assert.equal(obsPlan.prompt.recognized, true);
  assert.equal(obsPlan.prompt.scope, 'plan');
  assert.equal(obsPlan.prompt.action, 'approve');
  assert.equal(obsPlan.prompt.action_line, 1);
  assert.deepEqual(obsPlan.prompt.action_keys, { approve: ['Enter', 'C-m'], reject: ['Escape'] });
  assert.deepEqual(obsPlan.prompt.allowed_actions, ['approve', 'reject', 'revise']);

  // Replacement / selection change updates content_text and action
  const permPane2 = permPane.replace('▶ 1. Approve once', '  1. Approve once').replace('  3. Reject', '▶ 3. Reject');
  const obs2 = kimi.observeTerminalState({}, permPane2);
  assert.equal(obs2.prompt.action, 'reject');
  assert.equal(obs2.prompt.action_line, 5);
  assert.deepEqual(obs2.prompt.action_keys, { reject: ['Enter', 'C-m', 'Escape'] });
  assert.notEqual(obs2.prompt.content_text, obs1.prompt.content_text);

  // Ambiguous / missing / unknown selection refuses
  for (const bad of [
    '│ Run this command? │\n│   1. Approve once │\n│   2. Reject │',
    '│ Run this command? │\n│ ▶ 1. Approve once │\n│ ▶ 2. Reject │',
    '│ Run this command? │\n│ ▶ 1. Unknown action │',
  ]) {
    const res = kimi.observeTerminalState({}, bad);
    assert.equal(res.prompt.recognized, false);
    assert.deepEqual(res.prompt.authorized_keys, { confirm: [], cancel: [], amend: [] });
  }

  // Trust modal refuses
  const trustPane = '  Trust this folder?\n   ❯ Trust and continue\n     Exit\n';
  assert.equal(kimi.observeTerminalState({}, trustPane).focus, 'modal');
  assert.equal(kimi.observeTerminalState({}, trustPane).prompt.recognized, false);

  // Refocus to composer reuses leadInputComposer
  const compObs = kimi.observeTerminalState({}, '│ > hello kimi\nAsk When Needed\ncontext: 12%\n');
  assert.equal(compObs.focus, 'composer');
  assert.equal(compObs.composer.found, true);
  assert.equal(compObs.composer.focused, true);
  assert.equal(compObs.composer.empty, false);
  assert.equal(compObs.composer.draft_text, 'hello kimi');
  assert.equal(compObs.composer.idle_footer, true);
});

test('Kimi turnPoller prepares stable source_id with connectorCursor, survives crash/replay, and discovers stopped session completions by exact name', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  const file = log('atomic', [
    metadata,
    prompt(session.name),
    { type: 'turn.ended', agentId: 'main', turnId: 0, reason: 'completed' },
  ]);
  const hookCalls = [];
  // Simulate crash after hook prepares event before poller updates cursor
  machine.hook = async (name, event, meta) => {
    hookCalls.push({ name, event, meta });
    throw new Error('simulated crash before poller return');
  };
  await machine.pollTurns();
  assert.equal(hookCalls.length, 1);
  assert.equal(session.kimi_last_turn, undefined);
  const firstCall = hookCalls[0];
  assert.ok(firstCall.event.source_id.startsWith(`kimi:${session.name}:`));
  assert.equal(firstCall.meta.connectorCursor.kimi_last_turn, 0);
  assert.equal(firstCall.meta.connectorCursor.file, file);
  assert.equal(firstCall.meta.connectorCursor.row_end, fs.statSync(file).size);

  // Replay after restart produces identical source_id and event, and atomic cursor commit prevents duplicate
  const committed = [];
  machine.hook = async (name, event, meta) => {
    committed.push({ name, event, meta });
    Object.assign(session, {
      kimi_last_turn: meta.connectorCursor.kimi_last_turn,
      kimi_offset: meta.connectorCursor.kimi_offset,
      kimi_log_id: meta.connectorCursor.kimi_log_id,
    });
  };
  await machine.pollTurns();
  assert.equal(committed.length, 1);
  assert.equal(committed[0].event.source_id, firstCall.event.source_id);
  assert.equal(committed[0].event.type, firstCall.event.type);
  assert.equal(committed[0].event.turn_id, firstCall.event.turn_id);
  assert.equal(session.kimi_last_turn, 0);
  assert.equal(session.kimi_offset, fs.statSync(file).size);

  // Next poll emits nothing
  await machine.pollTurns();
  assert.equal(committed.length, 1);

  // Stopped session completion discovery by exact name without inventing binding
  const { machine: mStop, session: sStop, log: logStop, metadata: metaStop, prompt: promptStop } = setup();
  sStop.status = 'stopped';
  sStop.end_reason = 'exited';
  // No log exists yet -> does not invent binding
  await kimi.turnPoller.call(mStop, 'kimi', { sessionName: sStop.name });
  assert.equal(sStop.source_transcript, undefined);
  assert.equal(mStop.events.length, 0);

  // Real bound log with unread completion -> discovers and prepares it for exact stopped session
  logStop('stopped-reconcile', [
    metaStop,
    promptStop(sStop.name),
    { type: 'turn.ended', agentId: 'main', turnId: 0, reason: 'cancelled' },
  ]);
  const stopMeta = [];
  const origHook = mStop.hook.bind(mStop);
  mStop.hook = async (name, event, meta) => { stopMeta.push(meta); return origHook(name, event, meta); };
  await kimi.turnPoller.call(mStop, 'kimi', { sessionName: sStop.name });
  assert.equal(mStop.events.length, 1);
  assert.equal(mStop.events[0].interrupted, true);
  assert.equal(mStop.events[0].turn_id, 0);
  assert.equal(stopMeta[0].stoppedReconcile, true);
});

test('idle initialize binds the first Kimi role prompt and its session marker', async () => {
  const { machine, session, log, metadata } = setup();
  Object.assign(session, { idle_start: true, pane_generation: 1 });
  assert.equal(await kimi.leadInputBoundary(session, '', { kind: 'ordinary' }), null);
  const boundary = await kimi.leadInputBoundary(session, '', { kind: 'initialize' });
  const text = kimi.firstMessage({ role: 'lead', brief: '[wc:init]\ncontext' }, '/role.md', session.name);
  assert.ok(text.includes(`Session: ${session.name}\n`));
  const receipt = { text, boundary };
  assert.deepEqual(await kimi.leadInputEvidence(session, receipt, ''), { disposition: 'pending' });
  const file = log('first', [metadata, { type: 'turn.prompt', turnId: 0, origin: { kind: 'user' }, input: [{ type: 'text', text }] }]);
  await machine.bindTranscript(session);
  assert.equal(session.source_transcript, file);
  const evidence = await kimi.leadInputEvidence(session, receipt, '');
  assert.equal(evidence.disposition, 'accepted');
  assert.equal(evidence.turn_id, '0');
  assert.equal(boundary.boundary_offset, 0);
  assert.equal(boundary.was_unbound, true);
});

test('native Kimi binds only its ACP session and never runs the legacy turn poller', async () => {
  const { machine, session, log, metadata, prompt } = setup();
  Object.assign(session, { transport: 'native', kimi_session_id: 'exact' });
  log('other', [metadata, prompt(session.name)]);
  assert.equal(await machine.bindTranscript(session), null);
  const row = prompt(session.name);
  row.input[0].text = '[wc:role] Read private handoff';
  const file = log('exact', [metadata, row]);
  assert.equal(await machine.bindTranscript(session), file);
  machine.bindTranscript = () => assert.fail('legacy poller visited native session');
  await kimi.turnPoller.call(machine, 'kimi');
  await kimi.turnPoller.call(machine, 'kimi', { sessionName: session.name });
  assert.deepEqual(machine.events, []);
});
