'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { messages } = require('../lib/godot-guard');
const guard = path.resolve(__dirname, '../lib/godot-guard.js');
const call = (name, args, id = 1) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
const server = `process.stdin.on('data', b => process.stdout.write(b)); process.stderr.write(JSON.stringify({token:process.env.WHEELCHAIR_SESSION_TOKEN,other:process.env.GUARD_TEST})+'\\n');`;
function start(program = process.execPath, args = ['-e', server]) {
  const p = spawn(process.execPath, [guard, '--', program, ...args], { env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: 'secret', GUARD_TEST: 'kept' } });
  const out = [], err = [];
  p.stdout.on('data', b => out.push(b)); p.stderr.on('data', b => err.push(b));
  const done = new Promise(resolve => p.on('close', (code, signal) => resolve({ code, signal, out: Buffer.concat(out), err: Buffer.concat(err).toString() })));
  return { p, done };
}
test('refusal rules reach the guard and only allowed requests reach the server', async () => {
  const w = messages(true), n = messages(false), id = { session_id: 'mine' };
  assert.match(w.session, /project_path.*project_windows/);
  assert.equal(n.close, 'Ask the user to close Godot.');
  const denied = [call('session_activate', id), call('client_manage', id), call('editor_manage', { ...id, op: 'quit' }), call('batch_execute', { ...id, commands: [{ command: 'quit_editor' }] }), call('batch_execute', { ...id, commands: '[{"command":"quit_editor"}]' }), call('batch_execute', { ...id, commands: {} }), call('custom_foo', id), call('unknown', {}), call('editor_manage', {}), call('batch_execute', { commands: [] })];
  denied.forEach((item, i) => { item.id = `denied-${i}`; });
  const allowed = [call('session_manage', {}), call('custom_manage', id), call('unknown', id), call('batch_execute', { ...id, commands: [] }), call('batch_execute', { ...id, commands: '[]' }), { method: 'resources/read', params: { uri: 'godot://sessions' } }, { method: 'other' }];
  const resource = { id: 'resource', method: 'resources/read', params: { uri: 'godot://other' } };
  const { p, done } = start();
  p.stdin.end([...denied, resource, ...allowed].map(x => JSON.stringify(x)).join('\n') + '\n');
  const r = await done; assert.equal(r.code, 0);
  const lines = r.out.toString().trim().split('\n').map(JSON.parse);
  assert.equal(lines.filter(x => x.result?.isError).length, denied.length);
  for (const item of denied) assert.equal(lines.filter(x => x.id === item.id && x.result?.isError).length, 1);
  for (const item of denied.slice(0, 2)) assert.match(lines.find(x => x.id === item.id).result.content[0].text, /^This changes Godot for every connected agent, so Wheelchair blocks it\. /);
  assert.equal(lines.find(x => x.id === 'resource').error.code, -32000);
  assert.deepEqual(lines.filter(x => x.method), allowed);
});
test('filters lines, preserves bytes and ids, and passes child environment', async () => {
  const { p, done } = start();
  const valid = Buffer.from(JSON.stringify(call('unknown', { session_id: 'é' }, 'ok')) + '\r\n');
  const messagesIn = [call('client_manage', {}, 0), call('custom_foo', { session_id: 'x' }, null), { method: 'tools/call', params: { name: 'session_activate' } }, { id: 'resource', method: 'resources/read', params: { uri: 'godot://scene' } }, [{ id: 2, method: 'ping' }, { method: 'ping' }, { id: null, method: 'ping' }]];
  p.stdin.write(messagesIn.map(x => JSON.stringify(x)).join('\n') + '\n[]\nnot json\n');
  const split = valid.indexOf(Buffer.from('é')) + 1;
  p.stdin.write(valid.subarray(0, split)); p.stdin.write(valid.subarray(split));
  p.stdin.end();
  const r = await done;
  assert.equal(r.code, 0); assert.match(r.err, /unparseable/); assert.match(r.err, /"other":"kept"/); assert.doesNotMatch(r.err, /secret|token/);
  assert.ok(r.out.includes(valid));
  const lines = r.out.toString().trim().split('\n').map(JSON.parse);
  assert.deepEqual(lines.map(x => x.id), [0, null, 'resource', 2, null, 'ok']);
  assert.equal(lines[0].result.isError, true); assert.equal(lines[1].result.isError, true); assert.ok(lines[2].error); assert.ok(lines[3].error);
});
test('child exit, start failure, closed input and signal', async () => {
  let run = start(process.execPath, ['-e', 'process.exit(23)']); let r = await run.done; assert.equal(r.code, 23);
  run = start('/no/such/godot-program', []); r = await run.done; assert.notEqual(r.code, 0); assert.match(r.err, /Cannot start/);
  run = start(); run.p.stdin.end(); r = await run.done; assert.equal(r.code, 0);
  run = start(); await new Promise(resolve => run.p.stderr.once('data', resolve)); run.p.kill('SIGTERM'); r = await run.done; assert.equal(r.code, 0);
});
test('large overlapping calls and replies remain complete', async () => {
  const { p, done } = start();
  const calls = [1, 2].map(id => JSON.stringify(call('unknown', { session_id: 'mine', payload: 'x'.repeat(100000) }, id)) + '\n');
  await new Promise(resolve => p.stderr.once('data', resolve));
  p.stdout.pause();
  p.stdin.write(calls[0]); p.stdin.write(calls[1]); p.stdin.end();
  setTimeout(() => p.stdout.resume(), 30);
  const r = await done; assert.equal(r.code, 0); assert.equal(r.out.toString(), calls.join(''));
});


test('refusal waits for a partial server line, including at child end', async () => {
  const program = `process.stdout.write('partial'); process.stderr.write('ready\\n'); process.stdin.on('data', () => {}); process.stdin.on('end', () => process.stdout.end('-end'));`;
  const { p, done } = start(process.execPath, ['-e', program]);
  await new Promise(resolve => p.stdout.once('data', resolve));
  p.stdin.end(JSON.stringify(call('client_manage', {}, 42)) + '\n');
  const r = await done;
  const [line, reply] = r.out.toString().split('\n');
  assert.equal(line, 'partial-end'); assert.equal(JSON.parse(reply).id, 42);
});

test('shutdown escalates to kill with injected times', async () => {
  const program = `process.on('SIGTERM', () => {}); process.stdin.resume(); process.stdin.on('end', () => {}); process.stderr.write('ready\\n'); setInterval(() => {}, 1000);`;
  const p = spawn(process.execPath, [guard, '--stop-ms', '20,20,20', '--', process.execPath, '-e', program]);
  let err = ''; p.stderr.on('data', b => { err += b; });
  const done = new Promise(resolve => p.on('close', code => resolve(code)));
  await new Promise(resolve => p.stderr.once('data', resolve));
  p.stdin.end(); assert.equal(await done, 128 + require('node:os').constants.signals.SIGKILL);
  assert.doesNotMatch(err, /Cannot start/);
});

test('refusal follows a large partial line before the next server line', async () => {
  const first = JSON.stringify({ payload: 'x'.repeat(100000) });
  const second = JSON.stringify({ next: true });
  const program = `const first = ${JSON.stringify(first)}; process.stdout.write(first.slice(0, -1)); process.stdin.once('data', () => process.stdout.write(first.slice(-1) + '\\n' + ${JSON.stringify(second)} + '\\n'));`;
  const { p, done } = start(process.execPath, ['-e', program]);
  let seen = 0;
  await new Promise(resolve => p.stdout.on('data', function wait(b) { seen += b.length; if (seen >= first.length - 1) { p.stdout.off('data', wait); resolve(); } }));
  p.stdin.write(JSON.stringify(call('client_manage', {}, 42)) + '\n');
  // Send an allowed message to let the server finish its output.
  p.stdin.write(JSON.stringify({ method: 'continue' }) + '\n');
  await new Promise(resolve => p.stdout.on('data', function wait(b) { if (b.includes(Buffer.from(second))) { p.stdout.off('data', wait); resolve(); } }));
  p.stdin.end();
  const r = await done;
  const lines = r.out.toString().trim().split('\n');
  const parsed = lines.map(JSON.parse);
  assert.deepEqual(lines.filter((_, i) => parsed[i].id !== 42), [first, second]);
  assert.equal(parsed.filter(x => x.id === 42).length, 1);
  assert.equal(parsed[1].id, 42);
});

test('closed input stops the server while the output reader is stalled', async () => {
  const program = `process.stdin.resume(); process.stdout.write('x'.repeat(1000000)); process.stdin.on('end', () => { require('fs').writeFileSync(process.argv[1], 'ended'); });`;
  const fs = require('node:fs'), os = require('node:os');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'guard-stall-')), marker = path.join(dir, 'ended');
  const p = spawn(process.execPath, [guard, '--stop-ms', '100,100,100', '--', process.execPath, '-e', program, marker]);
  await new Promise(resolve => p.stdout.once('data', () => { p.stdout.pause(); resolve(); }));
  p.stdin.end();
  try {
    await new Promise((resolve, reject) => { const deadline = Date.now() + 2000; const poll = () => fs.existsSync(marker) ? resolve() : Date.now() > deadline ? reject(new Error('server did not receive EOF')) : setTimeout(poll, 10); poll(); });
  } finally { p.stdout.resume(); await new Promise(resolve => p.on('close', resolve)); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('shutdown exits when a grandchild holds the output pipe', async () => {
  const program = `require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 1500)'], { stdio: ['ignore', 'inherit', 'ignore'] }).unref(); process.stdout.write('ready\\n'); process.stdin.resume();`;
  const p = spawn(process.execPath, [guard, '--stop-ms', '20,20,20', '--', process.execPath, '-e', program]);
  await new Promise(resolve => p.stdout.once('data', resolve));
  const done = new Promise(resolve => p.on('exit', resolve));
  p.stdin.end();
  const result = await Promise.race([done, new Promise(resolve => setTimeout(() => resolve('timeout'), 500))]);
  if (result === 'timeout') p.kill('SIGKILL');
  assert.equal(result, 0);
});
