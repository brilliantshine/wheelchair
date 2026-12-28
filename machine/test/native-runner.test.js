'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { makeTempSync } = require('../../test-support/run-dir');
const { launch, reconnect, call } = require('../lib/native/runner');
const { Journal, recover } = require('../lib/native/journal');
const { Runtime } = require('../lib/native/protocol');

async function assertToolFailure(value, status, pattern) {
  assert.ok(status === 'refused' || status === 'unknown', 'expected status is required');
  if (pattern !== undefined) assert.ok(pattern instanceof RegExp, 'reason expectation must be a pattern');
  const result = await (typeof value === 'function' ? value() : value);
  const text = typeof result === 'string' ? result : result.content?.[0]?.text;
  const parsed = text === undefined ? result : JSON.parse(text.split('\n\n')[0]);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.status, status);
  if (pattern) assert.match(parsed.reason, pattern);
}

const identity = { version: 1, name: 'wc-example-lead', instance: 'one', generation: 1 };

test('native receipt finalization requires exact scope and a terminal journal refusal', async t => {
  const journal = new Journal(makeTempSync('native-finalize-'), identity);
  t.after(() => journal.close());
  const writes = [];
  const runtime = new Runtime(journal, { capabilities: ['submit'], encode: value => value }, value => writes.push(value));
  runtime.observe({ type: 'ready', conversation: 'fixture' });
  const submit = { op: 'submit', id: 'card-refused', text: '[card example] answered: yes' };
  runtime.command(submit);
  runtime.observe({ type: 'receipt', submit: submit.id, outcome: 'refused' });
  runtime.observe({ type: 'receipt', submit: submit.id, outcome: 'accepted', turn: 'late' });
  assert.equal(runtime.command(submit).outcome, 'refused');
  assert.throws(() => runtime.command({ ...submit, text: 'different' }), /conflicting submit ID/);
  assert.equal(writes.length, 1);

  runtime.command({ ...submit, id: 'card-accepted' });
  runtime.observe({ type: 'started', turn: 'accepted-turn' });
  runtime.observe({ type: 'receipt', submit: 'card-accepted', outcome: 'accepted', turn: 'accepted-turn' });
  const handle = { launch: identity, account: 'fixture' };
  const owners = { command: async (launch, request) => {
    assert.deepEqual(launch, identity);
    return runtime.command(request);
  } };
  const lead = require('../lib/native/lead');
  const scope = { session_instance: identity.instance, pane_generation: identity.generation };
  const lookup = id => lead.receipt(owners, handle, id);
  const finalize = (id, input = scope) => lead.finalizeReceipt(owners, handle, id, input);
  const refused = await lookup(submit.id);
  assert.equal(refused.disposition, 'no_effect');
  assert.deepEqual(await finalize(submit.id), { ...refused, disposition: 'unsent', permanent: true });
  assert.deepEqual(await finalize(submit.id), { ...refused, disposition: 'unsent', permanent: true });
  for (const stale of [{}, { ...scope, session_instance: 'other' }, { ...scope, pane_generation: 2 }]) {
    await assert.rejects(finalize(submit.id, stale), { status: 409 });
  }
  const accepted = await lookup('card-accepted');
  assert.equal(accepted.disposition, 'accepted');
  assert.deepEqual(await finalize('card-accepted'), accepted);
  assert.deepEqual(await finalize('unknown'), await lookup('unknown'));
  assert.equal((await finalize('unknown')).disposition, 'pending');
});

async function until(read) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const value = await read();
    if (value) return value;
    await delay(20);
  }
  assert.fail('timed out waiting for runner evidence');
}

function prepare(mode) {
  const root = makeTempSync('native-runner-');
  const config = { ...identity, thread: 'example', cwd: root, cli: 'codex', env: { PATH: root, MODE: mode },
    model: 'test-model', versionString: '0.178.0', sandbox: 'read-only', effort: 'high' };
  fs.writeFileSync(path.join(root, 'codex'), `#!${process.execPath}
const fs = require('node:fs');
if (['manual', 'servers-manual'].includes(process.env.MODE) && process.argv.includes('resume')) {
  if (process.argv.at(-1) !== 'thread-1' || !process.stdin.isTTY || process.env.WHEELCHAIR_SESSION_TOKEN) process.exit(1);
  process.stdin.setRawMode(true);
  process.stdout.write('recalled');
  process.stdin.once('data', () => process.exit(0));
} else {
const send = event => console.log(JSON.stringify(event));
const turn = { id: 'turn-1' };
if (process.env.MODE === 'delayed') process.on('SIGTERM', () => setTimeout(() => process.exit(0), 200));
if (process.env.MODE === 'delayed') setInterval(() => {}, 500);
process.stdin.on('end', () => { if (process.env.MODE === 'lost') fs.writeFileSync('closed', 'yes'); });
const notify = (method, status) => send({ method, params: { threadId: 'thread-1', turn: { ...turn, status } } });
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  const reply = result => send({ id, result });
  if (method === 'initialize') {
    if (process.env.MODE === 'invalid') return console.log('bad json');
    if (process.env.MODE === 'oversize') return console.log('x'.repeat(1100000));
    reply({ userAgent: 'fixture' });
  }
  if (method === 'thread/start' || method === 'thread/resume') {
    if (['servers', 'servers-manual'].includes(process.env.MODE)) {
      if (process.env.MODE === 'servers-manual') fs.appendFileSync('server-history', JSON.stringify({ method, servers: params.config?.mcp_servers }) + '\\n');
      fs.writeFileSync('server-capture', JSON.stringify({ servers: params.config?.mcp_servers, argv: process.argv.slice(2), env: { ordinary: process.env.WC_ORDINARY, signIn: process.env.CODEX_FIXTURE_SIGNIN, token: process.env.WHEELCHAIR_SESSION_TOKEN } }));
      return reply({ thread: { id: 'thread-1' }, model: params.model });
    }
    if (process.env.MODE === 'private-shell') {
      if (process.env.WC_FIXTURE_CODEX_SERVICE_ONLY) fs.writeFileSync('service-env', process.env.WC_FIXTURE_CODEX_SERVICE_ONLY);
      if (process.env.WHEELCHAIR_SESSION_TOKEN
          || process.argv.some(arg => arg.includes('fixture-codex-token'))) process.exit(4);
      return reply({ thread: { id: 'thread-1' }, model: params.model, cwd: process.cwd(), approvalPolicy: 'never',
        sandbox: { type: 'dangerFullAccess' } });
    }
    const approvalPolicy = process.env.MODE === 'special' ? 'on-request' : 'never';
    if (params.sandbox !== 'read-only' || params.approvalPolicy !== approvalPolicy) process.exit(1);
    reply({ thread: { id: 'thread-1' }, model: process.env.MODE === 'changed-model' ? 'private-model-text' : params.model });
  }
  if (method === 'turn/start') {
    fs.appendFileSync('calls', method + '\\n');
    if (process.env.MODE === 'crash') process.exit(3);
    if (process.env.MODE === 'lost') return;
    if (process.env.MODE === 'load') turn.id = 'turn-' + id;
    notify('turn/started');
    if (process.env.MODE === 'progress') setTimeout(() => send({ id: 88, method: 'item/tool/call',
      params: { threadId: 'thread-1', turnId: turn.id, tool: 'wheelchair_shell', callId: 'shell-job',
        arguments: { command: 'echo "::wheelchair-progress::items 4 10" >&2; /bin/sleep 20' } } }), 50);
    if (process.env.MODE === 'early' || process.env.MODE === 'servers-manual') notify('turn/completed', 'completed');
    reply({ turn });
    reply({ turn });
  }
  if (method === 'turn/steer') {
    fs.appendFileSync('calls', method + '\\n');
    if (process.env.MODE === 'steer-errors') {
      const text = params.input[0].text;
      if (text === 'silent') return;
      if (text === 'invalid' || text === 'internal')
        return send({ id, error: { code: text === 'invalid' ? -32600 : -32603, message: 'fixture' } });
    }
    reply({ turnId: params.expectedTurnId });
  }
  if (method === 'turn/interrupt') {
    reply({});
    notify('turn/completed', 'interrupted');
    notify('turn/completed', 'interrupted');
  }
});
}
`, { mode: 0o700 });
  return { root, config };
}

function fixture(t, mode = 'normal') {
  const { root, config } = prepare(mode);
  const handle = launch(root, config);
  t.after(async () => {
    await call(handle, { op: 'stop' }).catch(() => {});
    await until(() => fs.existsSync(path.join(handle.directory, 'events.jsonl')) && recover(handle.directory, config).process === 'stopped');
  });
  return { root, handle, config };
}

const ready = handle => until(async () => {
  const status = await call(handle, { op: 'inspect' }).catch(() => null);
  return status?.work === 'idle' && status;
});
const receipt = (handle, id) => until(async () => {
  const row = await call(handle, { op: 'receipt', id });
  return row?.outcome === 'accepted' && row;
});

test('a long temporary directory still permits private runner reconnection', async t => {
  const previous = process.env.TMPDIR;
  const deep = path.join(makeTempSync('native-temp-'), 'é'.repeat(55));
  fs.mkdirSync(deep);
  let session;
  try {
    process.env.TMPDIR = deep;
    session = fixture(t);
  } finally {
    if (previous === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = previous;
  }
  const { root, handle, config } = session;
  assert.ok(Buffer.byteLength(handle.socket) < 104);
  assert.equal(fs.statSync(path.dirname(handle.socket)).mode & 0o077, 0);
  assert.equal((await ready(reconnect(root, config))).conversation, 'thread-1');
});

test('a runner recreates its socket after a temp cleanup deletes it', async t => {
  const { root, config } = prepare('normal');
  const handle = launch(root, { ...config, socketHealMs: 50 });
  t.after(async () => {
    await call(handle, { op: 'stop' }).catch(() => {});
    await until(() => fs.existsSync(path.join(handle.directory, 'events.jsonl')) && recover(handle.directory, config).process === 'stopped');
  });
  await ready(handle);
  fs.rmSync(path.dirname(handle.socket), { recursive: true, force: true });
  assert.equal(fs.existsSync(handle.socket), false);
  assert.equal((await ready(reconnect(root, config))).conversation, 'thread-1');
  assert.equal(fs.statSync(path.dirname(handle.socket)).mode & 0o077, 0);
});

test('one runner owns the CLI across reconnect, steering, replay and cancellation', async t => {
  const { root, handle, config } = fixture(t);
  assert.equal((await ready(handle)).conversation, 'thread-1');
  assert.throws(() => launch(root, config), { code: 'EEXIST' });
  assert.throws(() => launch(root, { ...config, version: 2 }), /protocol/);
  assert.throws(() => launch(root, { ...config, versionString: 'new' }), /version/);
  assert.throws(() => reconnect(root, { ...config, generation: 2 }), /stale/);
  await assert.rejects(call({ ...handle, key: 'other' }, { op: 'inspect' }), /stale/);
  await assert.rejects(call({ ...handle, launch: { ...handle.launch, instance: 'new' } }, { op: 'stop' }), /stale/);
  const start = { op: 'submit', id: 'a', text: 'private prompt' };
  assert.equal((await call(handle, start)).outcome, 'uncertain');
  const current = reconnect(root, config);
  const first = await receipt(current, 'a');
  assert.deepEqual(await call(current, start), first);
  await assert.rejects(call(current, { ...start, text: 'changed' }), /conflicting/);
  await assert.rejects(call(current, { op: 'steer', id: 'b', turn: 'other', text: 'change' }), /stale/);
  await call(current, { op: 'steer', id: 'b', turn: first.turn, text: 'change' });
  assert.equal((await receipt(current, 'b')).turn, first.turn);
  await call(current, { op: 'interrupt', turn: first.turn, id: 'c' });
  await receipt(current, 'c');
  await until(async () => (await call(current, { op: 'inspect' })).work === 'settled');
  const { events, latest } = await call(current, { op: 'replay', after: 0 });
  assert.deepEqual(events.map(e => e.seq), Array.from({ length: latest }, (_, i) => i + 1));
  assert.equal(events.filter(e => e.type === 'settled').length, 1);
  assert.equal(events.at(-1).status, 'interrupted');
  assert.equal(events.filter(e => e.type === 'receipt').length, 3);
  assert.doesNotMatch(JSON.stringify(events), /private prompt/);
  assert.equal(fs.readFileSync(path.join(root, 'calls'), 'utf8'), 'turn/start\nturn/steer\n');
  await assert.rejects(call(current, { op: 'ack', seq: latest + 1 }), /invalid/);
  await call(current, { op: 'ack', seq: latest });
  assert.deepEqual((await call(current, { op: 'replay', after: latest })).events, []);
  assert.deepEqual(await call(current, start), first);
});

for (const mode of ['invalid', 'oversize', 'crash', 'early']) {
  test('runner handles ' + mode + ' without inventing acceptance or losing completion', async t => {
    const { config, handle } = fixture(t, mode);
    if (mode === 'early' || mode === 'crash') {
      await ready(handle);
      await call(handle, { op: 'submit', id: 'first', text: 'run' });
    }
    if (mode === 'early') {
      await receipt(handle, 'first');
      assert.equal((await call(handle, { op: 'inspect' })).work, 'settled');
      return;
    }
    const result = await until(() => {
      if (!fs.existsSync(path.join(handle.directory, 'events.jsonl'))) return;
      const result = recover(handle.directory, config);
      if (result.process === 'stopped') return result;
    });
    if (mode === 'crash') assert.equal(result.receipts.get('first').outcome, 'uncertain');
    else assert.ok(result.events.some(row => row.type === 'fault'));
  });
}

test('journal write failure fences all subsequent CLI input and truncated evidence stays unknown', () => {
  const root = makeTempSync('native-fault-');
  const journal = new Journal(root, identity);
  const runtime = new Runtime(journal, { capabilities: ['submit'], encode: () => ({}) }, () => assert.fail('unexpected write'));
  runtime.observe({ type: 'ready', conversation: 'abc' });
  journal.close();
  assert.throws(() => runtime.command({ op: 'submit', id: 'one', text: 'hello' }), /EBADF/);
  assert.throws(() => runtime.command({ op: 'submit', id: 'two', text: 'hello' }), /backpressure/);
  fs.appendFileSync(journal.file, '{"seq":2');
  assert.equal(recover(root, identity).truncated, true);
  assert.equal(recover(root, identity).process, 'unknown');
  assert.throws(() => recover(root, { ...identity, generation: 2 }), /invalid journal/);
});

const { MachineService } = require('../service');

for (const kind of ['assistant', 'project-lead']) {
  test('native ' + kind + ' replacement selects after confirmed stop of the discovered source', async t => {
    const { root, config } = prepare('special');
    const service = new MachineService({ stateDir: root, nativePilotProject: root, nativePilotSpecial: true });
    service.launchEnv = () => Object.entries(config.env);
    service.cliStatus = () => ({ version: config.versionString });
    const owners = service.nativeOwners;
    t.after(() => until(() => owners.stopThread(config.thread)));
    const adapter = require('../../connectors').machine(config.cli);
    const input = { role: 'lead', cli: config.cli, thread_id: config.thread, idle_start: true,
      ...(kind === 'assistant' ? { assistant: true } : { project_lead: true, project_dir: root }) };
    const session = { name: config.name, thread_id: config.thread, role: input.role, cli: config.cli,
      session_instance: config.instance, pane_generation: config.generation, worktree: root,
      model: config.model, effort: config.effort, assistant: input.assistant, project_lead: input.project_lead };
    await require('../lib/native/lead').start(service, session, input, adapter, '/unused', 'role', kind);
    const restored = reconnect(owners.root, config);
    assert.equal(restored.restartSpecial, kind);
    assert.equal(restored.restartProject, input.project_dir);
    const { select, discovery } = require('../lib/native/selection');
    const discovered = () => discovery(service).native_restart_sessions;
    assert.deepEqual(discovered(), [{ name: config.name, instance: config.instance }]);

    await until(async () => (await service.restartSession(config.name, {
      action: 'stop', thread_id: config.thread,
    })).state === 'stopped');
    const owner = owners.owner(config);
    assert.equal(owner.stopped, true);
    assert.equal(session.status, 'stopped');
    assert.equal(session.prompt_open, false);
    assert.ok(session.stopped_at);
    const replacement = { ...input, restart_attempt: 'replacement', required_native_protocol: 1 };
    const pick = () => select(service, replacement, adapter, {}, { restartAttempt: true });
    assert.equal(pick(), kind);
    assert.deepEqual(discovered(), []);
    session.pane_generation++;
    assert.equal(pick(), null);
  });
}

test('a replacement machine recovers open pipes, retries failed persistence, and fences archive', async t => {
  const { root, config } = prepare('normal');
  const create = () => new MachineService({ stateDir: root });
  const before = create();
  const owners = before.nativeOwners;
  t.after(() => until(() => owners.stopThread(config.thread)));
  await assert.rejects(owners.start({ ...config, name: 'wc-login-example' }), /invalid agent/);
  const status = await owners.start(config);
  assert.equal(status.work, 'idle');
  await owners.command(config, { op: 'submit', id: 'first', text: 'start' });
  await until(async () => (await owners.command(config, { op: 'receipt', id: 'first' }))?.outcome === 'accepted');
  const after = create();
  const resumed = after.nativeOwners;
  resumed.load();
  const { turn, conversation } = await resumed.inspect(config);
  assert.equal(conversation, status.conversation);
  assert.equal(turn, 'turn-1');
  await assert.rejects(resumed.start(config), /unavailable/);
  await resumed.command(config, { op: 'steer', id: 'next', turn, text: 'redirect' });
  await until(async () => (await resumed.command(config, { op: 'receipt', id: 'next' }))?.outcome === 'accepted');
  const durable = new Map();
  await assert.rejects(resumed.relay(config, async row => {
    if (row.seq === 3) throw Error('no space');
    durable.set(row.seq, row);
  }), /no space/);
  const cursor = await resumed.relay(config, async row => durable.set(row.seq, row));
  assert.equal(cursor, durable.size);
  assert.equal([...durable.values()].filter(e => e.type === 'receipt').length, 2);
  assert.equal(await resumed.relay(config, () => assert.fail('duplicate')), cursor);
  after.archiveConfirmed.records.set(config.thread, {});
  await assert.rejects(resumed.command(config, { op: 'submit', id: 'blocked', text: 'blocked' }), /archiving/);
  assert.equal(await resumed.stopThread('other'), true);
  assert.equal((await resumed.inspect(config)).process, 'running');
  await until(() => resumed.stopThread(config.thread));
  assert.equal((await resumed.inspect(config)).process, 'stopped');
  assert.equal((await resumed.command(config, { op: 'receipt', id: 'first' })).outcome, 'accepted');
  await resumed.relay(config, async row => durable.set(row.seq, row));
  assert.equal([...durable.values()].at(-1).type, 'stopped');
});

test('saved cursor retries a lost runner acknowledgment even when no more events arrive', async t => {
  const { root, config } = prepare('normal');
  const owners = new MachineService({ stateDir: root }).nativeOwners;
  t.after(() => until(() => owners.stopThread(config.thread)));
  await owners.start(config);
  const runner = require('../lib/native/runner');
  let acks = 0;
  t.mock.method(runner, 'call', async (handle, command, timeout) => {
    if (command.op === 'ack' && ++acks === 1) throw Error('lost ack');
    return call(handle, command, timeout);
  });
  const persisted = [];
  await assert.rejects(owners.relay(config, row => persisted.push(row)), /lost ack/);
  assert.ok(persisted.length);
  const resumed = new MachineService({ stateDir: root }).nativeOwners;
  resumed.load();
  const noDuplicate = () => assert.fail('already persisted');
  assert.equal(await resumed.relay(config, noDuplicate), persisted.length);
  assert.equal(acks, 2);
  await assert.rejects(call(resumed.owner(config), { op: 'replay', after: 0 }), /invalid cursor/);
  await resumed.relay(config, noDuplicate);
  assert.equal(acks, 2, 'idle polls must not keep sending acknowledgments');
});

test('archive admission waits out a racing launch and never treats missing ownership evidence as stopped', async t => {
  const { root, config } = prepare('normal');
  const service = new MachineService({ stateDir: root });
  const owners = service.nativeOwners;
  const start = owners.start(config);
  const handle = owners.owner(config);
  t.after(() => until(() => owners.stopThread(config.thread)));
  const original = handle.socket;
  assert.equal(service.archiveConfirmed.admissions.get(config.thread).size, 1);
  service.archiveConfirmed.records.set(config.thread, {});
  await assert.rejects(start, /archiving/);
  await ready(handle);
  handle.socket += '.disconnected';
  try {
    assert.equal((await owners.inspect(config)).process, 'unknown');
    assert.equal(await owners.stopThread(config.thread), false);
  } finally { handle.socket = original; }
  assert.equal(service.archiveConfirmed.admissions.has(config.thread), false);
  await until(() => owners.stopThread(config.thread));
});

for (const dispatched of [false, true]) test('runner killed with dispatch=' + dispatched + ' leaves ownership unknown and blocks duplicate launch', async t => {
  const { root, config } = prepare('lost');
  const service = new MachineService({ stateDir: root });
  const owners = service.nativeOwners;
  await owners.start(config);
  const handle = owners.owner(config);
  const launched = recover(handle.directory, config).events[0];
  t.after(() => {
    fs.rmSync(path.dirname(handle.socket), { recursive: true, force: true });
  });
  if (dispatched) {
    await owners.command(config, { op: 'submit', id: 'once', text: 'only once' });
    await until(() => fs.existsSync(path.join(root, 'calls')));
  }
  process.kill(launched.runner, 'SIGKILL');
  await until(() => fs.existsSync(path.join(root, 'closed')));
  const replacement = new MachineService({ stateDir: root }).nativeOwners;
  replacement.load();
  assert.equal((await replacement.inspect(config)).process, 'unknown');
  const row = await replacement.command(config, { op: 'receipt', id: 'once' });
  if (dispatched) assert.equal(row.outcome, 'uncertain');
  else assert.equal(row, null);
  await assert.rejects(replacement.start({ ...config, generation: 2 }), /unavailable/);
  assert.equal(await replacement.stopThread(config.thread), false);
  assert.equal(fs.existsSync(path.join(root, 'calls')), dispatched);
});

test('stop remains pending until process exit', async t => {
  const { root, config } = prepare('delayed');
  const owners = new MachineService({ stateDir: root }).nativeOwners;
  await owners.start(config);
  t.after(() => until(() => owners.stopThread(config.thread)));
  assert.equal(await owners.stopThread(config.thread), false);
  await until(() => owners.stopThread(config.thread));
});

test('permission responses are scoped, one-shot, and cannot reopen a completed turn', () => {
  const root = makeTempSync('native-permission-');
  const journal = new Journal(root, identity);
  const writes = [];
  const runtime = new Runtime(journal, { capabilities: ['submit', 'answer'], encode: x => x }, x => writes.push(x));
  try {
    runtime.observe({ type: 'ready', conversation: 'conversation' });
    runtime.command({ op: 'submit', id: 'a', text: 'go' });
    runtime.observe({ type: 'started', turn: 'turn' });
    runtime.observe({ type: 'receipt', turn: 'turn', submit: 'a', outcome: 'accepted' });
    const request = { type: 'permission', turn: 'turn', permission: 'one' };
    runtime.observe(request);
    const answer = { op: 'answer', id: 'decision', turn: 'turn', permission: 'one', decision: 'deny' };
    assert.throws(() => runtime.command({ ...answer, permission: 'two' }), /stale/);
    assert.throws(() => runtime.command({ ...answer, turn: 'other' }), /stale/);
    assert.throws(() => runtime.command({ ...answer, decision: 'invalid' }), /invalid/);
    runtime.command(answer);
    runtime.observe(request);
    assert.throws(() => runtime.command({ ...answer, id: 'repeat' }), /stale/);
    runtime.observe({ type: 'receipt', submit: 'decision', turn: 'turn', outcome: 'accepted' });
    assert.equal(runtime.work, 'active');
    runtime.observe({ type: 'settled', turn: 'turn', status: 'completed' });
    runtime.observe({ type: 'started', turn: 'turn' });
    assert.equal(runtime.work, 'settled');
    assert.equal(writes.length, 2);
  } finally { journal.close(); }
});

test('damaged ownership fences its name without blocking startup or unrelated known threads', async () => {
  const { NativeOwners } = require('../lib/native/owners');
  const { digest } = require('../lib/native/journal');
  const sessions = {};
  const owners = new NativeOwners({ stateDir: makeTempSync('native-bad-'), sessions });
  const dir = path.join(owners.root, digest(identity.name));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'owner.json'), '{');
  owners.load();
  assert.ok(owners.reserved(identity.name));
  assert.equal(await owners.stopThread('other'), false);
  sessions[identity.name] = { name: identity.name, thread_id: 'example', account: 'one', transport: 'native',
    session_instance: identity.instance, pane_generation: identity.generation };
  assert.equal(await owners.stopThread('other'), true);
  assert.equal(await owners.stopThread('example'), false);
  const handle = { launch: identity, account: 'one', thread: 'example' };
  assert.ok(owners.matches(handle, sessions[identity.name]));
  for (const key of Object.keys(sessions[identity.name])) {
    assert.equal(owners.matches(handle, { ...sessions[identity.name], [key]: 'changed' }), false);
  }
});

test('App Server reviews are single-use, bound to one turn and never persist command text', () => {
  const directory = makeTempSync('native-reviews-');
  const adapter = require('../../connectors/codex/native')({
    model: 'test', cwd: directory, sandbox: 'read-only', versionString: '0.178.0', reviewCommands: true,
  });
  const journal = new Journal(directory, identity);
  const sent = [];
  const send = packet => sent.push(packet);
  const runtime = new Runtime(journal, adapter, send);
  const receive = packet => adapter.receive(packet, send, event => runtime.observe(event));
  const turn = 'active';
  const threadId = 'conversation';
  const ask = (id, changes) => receive({ method: 'item/commandExecution/requestApproval', id,
    params: { threadId, turnId: turn, command: 'echo private-argument', cwd: directory, ...changes } });
  const review = () => runtime.command({ op: 'review' }).review;
  try {
    adapter.start(send);
    receive({ id: sent.at(-1).id, result: {} });
    assert.equal(sent.at(-1).params.approvalPolicy, 'on-request');
    receive({ id: sent.at(-1).id, result: { thread: { id: threadId }, model: 'test' } });
    receive({ method: 'turn/started', params: { threadId, turn: { id: turn } } });
    for (const [id, changes] of [{ turnId: 'other' }, { threadId: 'other' }, { kind: 'writeStdin' },
      { cwd: '/' }, { networkApprovalContext: {} }, { command: 'foo\u202ebar' }, { command: 'a'.repeat(8193) }].entries()) {
      ask(id, changes);
      assert.deepEqual(sent.at(-1), { id, result: { decision: 'decline' } });
      assert.equal(review(), null);
    }
    ask(20);
    const { permission } = review();
    ask(20);
    assert.equal(review().permission, permission);
    const command = { op: 'answer', id: 'allow-once', turn, permission, decision: 'allow' };
    runtime.command(command);
    assert.deepEqual(sent.at(-1), { id: 20, result: { decision: 'accept' } });
    assert.equal(review(), null);
    assert.equal(runtime.command(command).outcome, 'uncertain');
    assert.throws(() => runtime.command({ ...command, decision: 'deny' }), /conflicting/);
    receive({ method: 'serverRequest/resolved', params: { threadId, requestId: 20 } });
    assert.equal(runtime.command(command).outcome, 'accepted');
    assert.equal(sent.filter(packet => packet.id === 20).length, 1);
    ask(21);
    const withdrawn = review();
    receive({ method: 'serverRequest/resolved', params: { threadId, requestId: 21 } });
    assert.equal(review(), null);
    assert.throws(() => runtime.command({ ...command, id: 'late', permission: withdrawn.permission }), /stale/);
    assert.equal(runtime.work, 'active');
    assert.doesNotMatch(fs.readFileSync(path.join(directory, 'events.jsonl'), 'utf8'), /private-argument/);
  } finally { journal.close(); }
});

const soak = process.env.WHEELCHAIR_NATIVE_SOAK === '1';
test('ten concurrent native sessions keep making progress while one CLI never answers', { timeout: soak ? 2500000 : 30000 }, async t => {
  const { monitorEventLoopDelay } = require('node:perf_hooks');
  const configs = Array.from({ length: 10 }, (_, index) => {
    const { config } = prepare(index === 0 ? 'lost' : 'load');
    const thread = 'load-' + index;
    return { ...config, name: 'wc-' + thread + '-lead', instance: 'instance-' + index, thread, account: 'fixture' };
  });
  const stateDir = makeTempSync('native-busy-');
  const owners = new MachineService({ stateDir }).nativeOwners;
  const loop = monitorEventLoopDelay({ resolution: 10 });
  t.after(async () => {
    loop.disable();
    await Promise.all(configs.map(config => until(() => owners.stopThread(config.thread))));
  });
  const launches = await Promise.allSettled(configs.map(config => owners.start(config)));
  for (const launch of launches) assert.equal(launch.status, 'fulfilled', launch.reason?.message);
  const [hung, ...healthy] = configs;
  const { submit } = require('../lib/native/lead');
  const input = (config, text, id = 'same-id', turn) => submit(owners, owners.owner(config), {
    id, text, kind: 'user', intent: turn ? 'send_now' : 'ordinary', turn_id: turn,
    account: config.account, session_instance: config.instance, pane_generation: config.generation,
  });
  await owners.command(hung, { op: 'submit', id: 'same-id', text: 'unanswered' });
  await until(() => fs.existsSync(path.join(hung.cwd, 'calls')));
  const times = { submit: [], steer: [] };
  loop.enable();
  await Promise.all(healthy.map(async (config, index) => {
    const start = performance.now();
    const first = await input(config, index === 0 ? 'large'.repeat(40000) : 'start');
    const accepted = performance.now();
    assert.equal(first.disposition, 'accepted');
    times.submit.push(accepted - start);
    const next = await input(config, 'correction', 'correction', first.turn_id);
    times.steer.push(performance.now() - accepted);
    assert.equal(next.disposition, 'accepted');
    assert.equal(next.turn_id, first.turn_id);
    await owners.command(config, { op: 'interrupt', id: 'stop', turn: first.turn_id });
    await until(async () => (await owners.inspect(config)).work === 'settled');
    const events = [];
    await owners.relay(config, row => events.push(row));
    assert.equal(events.filter(row => row.type === 'settled').length, 1);
    assert.doesNotMatch(JSON.stringify(events), /largelarge/);
    assert.equal(fs.readFileSync(path.join(config.cwd, 'calls'), 'utf8'), 'turn/start\nturn/steer\n');
  }));
  if (soak) {
    const runners = configs.map(c => JSON.parse(fs.readFileSync(path.join(owners.owner(c).directory, 'events.jsonl'), 'utf8').split('\n')[0]).runner);
    function sample(minute) {
      const rss = runners.map(pid => Number(fs.readFileSync('/proc/' + pid + '/status', 'utf8').match(/VmRSS:\s+(\d+)/)[1]));
      const bytes = configs.reduce((sum, c) => sum + fs.statSync(path.join(owners.owner(c).directory, 'events.jsonl')).size, 0);
      console.log(JSON.stringify({ minute, runnerKiB: rss, machineKiB: process.memoryUsage.rss() / 1024,
        journalBytes: bytes, maxDelayMs: loop.max / 1e6 }));
      loop.reset();
      return bytes;
    }
    const start = Date.now();
    let last = sample(0);
    for (let minute = 1; minute <= 40; minute++) {
      for (let tick = 0; tick < 12; tick++) {
        if (minute <= 30) await Promise.all(healthy.map(async (c, i) => {
          const id = minute + '-' + tick;
          const result = await input(c, i || tick ? 'short' : 'x'.repeat(200000), id);
          assert.equal(result.disposition, 'accepted');
          if ((tick + i) % 2) assert.equal((await input(c, 'update', 'update-' + id, result.turn_id)).disposition, 'accepted');
          await owners.command(c, { op: 'interrupt', id: 'stop-' + id, turn: result.turn_id });
          await until(async () => (await owners.inspect(c)).work === 'settled');
        }));
        await Promise.all(configs.map(c => owners.relay(c, () => {})));
        await delay(Math.max(0, start + ((minute - 1) * 12 + tick + 1) * 5000 - Date.now()));
      }
      const bytes = sample(minute);
      if (minute > 30) assert.equal(bytes, last);
      last = bytes;
    }
  }
  loop.disable();
  const summary = values => {
    values.sort((a, b) => a - b);
    return { medianMs: Math.round(values[4]), p95Ms: Math.round(values[8]) };
  };
  t.diagnostic(JSON.stringify({ submit: summary(times.submit), steer: summary(times.steer),
    loopMaxMs: Math.round(loop.max / 1e6), serviceRssMiB: Math.round(process.memoryUsage.rss() / 1048576) }));
  assert.equal((await owners.command(hung, { op: 'receipt', id: 'same-id' })).outcome, 'uncertain');
  assert.equal(fs.readFileSync(path.join(hung.cwd, 'calls'), 'utf8'), 'turn/start\n');
});

test('agent tools restrict their destinations, bind effects to call IDs and keep payloads private', async t => {
  const root = makeTempSync('native-agent-tools-');
  const journal = new Journal(root, identity);
  t.after(() => journal.close());
  const controller = new AbortController();
  const { create } = require('../lib/native/tools');
  const run = create({ agentTools: 'lead', env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://127.0.0.1:12345', WHEELCHAIR_SESSION_TOKEN: 'synthetic-token',
  } }, journal, controller.signal);
  const wait = { status: 'waiting', waiting_provider: 'gpt', waiting_reason: 'no gpt account has room',
    waiting_until: '2026-12-21T23:45:08Z' };
  const calls = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    assert.equal(options.headers['x-wheelchair-session-token'], 'synthetic-token');
    assert.equal(options.redirect, 'error');
    if (calls.at(-1).body.kind === 'disposition')
      return Response.json({ ok: true, spooled: calls.at(-1).body.id === 'queued' });
    if (calls.at(-1).body.name === 'wc-wrong-owner')
      return Response.json({ error: 'only the current live recovery owner may read' }, { status: 403 });
    if (calls.at(-1).body.text === 'lost response') throw Error('offline');
    return Response.json({ id: 'posted', sessions: [{ name: 'helper', token: 'private', waiting_reason: 'obsolete' }, { name: 'builder', ...wait }],
      session: { name: 'builder', ...(calls.at(-1).body.attempt_id === 'with-note-ready' ? { status: 'ready' } : wait), ...(['with-note', 'with-note-ready'].includes(calls.at(-1).body.attempt_id) ? { note: 'Codex skipped: too old. Using Claude.' } : {}), token: 'private', pending_start: { brief: 'private' } } });
  });
  const message = { to: 'wc-other-lead', text: 'private question', asks: true };
  const send = args => run('turn', 'call', 'wheelchair_message', args);
  const readOnly = create({ agentTools: 'read', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture' } }, journal, controller.signal);
  await assertToolFailure(readOnly('turn', 'call', 'wheelchair_message', message), 'refused', /unavailable/);
  await assertToolFailure(send({ ...message, delivery_id: 'mine' }), 'refused', /invalid/i);
  for (const to of ['user', 'lead', 'wc-login-codex']) await assertToolFailure(send({ ...message, to }), 'refused', /invalid recipient/);
  await assertToolFailure(run('turn', 'id', 'wheelchair_session_history', { url: 'other' }), 'refused', /invalid/i);
  await assertToolFailure(run('turn', 'id', 'wheelchair_session_start', { role: 'lead', attempt: 'a', title: 'a', brief: 'b' }), 'refused', /invalid/i);
  assert.equal(calls.length, 0);
  const [first, duplicate] = await Promise.all([send(message), send(message)]);
  assert.equal(first, duplicate);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'http://127.0.0.1:12345/v1/agent/cards');
  assert.equal(calls[0].body.kind, 'message');
  await assertToolFailure(send({ ...message, text: 'changed' }), 'refused', /conflicts/);
  const lost = () => run('turn', 'lost', 'wheelchair_message', { ...message, text: 'lost response' });
  await assertToolFailure(lost, 'unknown', /This may have happened\. Check before repeating it\./);
  await assertToolFailure(lost, 'unknown', /This may have happened\. Check before repeating it\./);
  assert.equal(calls.length, 2);
  const listed = await run('turn', 'list', 'wheelchair_session_list', {});
  assert.deepEqual(JSON.parse(listed), { sessions: [{ name: 'helper' }, { name: 'builder', ...wait }] });
  const started = await run('turn', 'start', 'wheelchair_session_start', { role: 'sub-lead', attempt: 'one', title: 'build', brief: 'private brief' });
  assert.deepEqual(JSON.parse(started), { session: { name: 'builder', ...wait } });
  assert.equal(calls.at(-1).body.attempt_id, 'one');
  const noted = JSON.parse(await run('turn', 'noted', 'wheelchair_session_start', { role: 'sub-lead', attempt: 'with-note', title: 'build', brief: 'private brief' }));
  assert.equal(noted.note, 'Codex skipped: too old. Using Claude.');
  assert.equal(noted.session.waiting_reason, wait.waiting_reason);
  const readyNote = JSON.parse(await run('turn', 'ready-note', 'wheelchair_session_start', { role: 'sub-lead', attempt: 'with-note-ready', title: 'build', brief: 'private brief' }));
  assert.deepEqual(readyNote, { session: { name: 'builder', status: 'ready' }, note: 'Codex skipped: too old. Using Claude.' });
  assert.equal(Object.hasOwn(JSON.parse(await run('turn', 'list-again', 'wheelchair_session_list', {})), 'note'), false);
  const build = create({ agentTools: 'build-lead', env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'synthetic-token',
  } }, journal, controller.signal);
  for (const role of ['worker', 'verifier']) {
    const result = JSON.parse(await build('turn', role, 'wheelchair_' + role + '_start', {
      attempt: role, provider: 'gpt', brief: 'check', title: 'test',
      ...(role === 'worker' ? { task: 'T1' } : { round: 'round', slot: 1 }),
    }));
    assert.deepEqual(result.session, { name: 'builder', ...wait });
    assert.equal(result.delivery, 'The report arrives as a new message, during this turn or after it. Carry on with other work; if none is left, end your turn. Do not poll.');
  }
  const { available } = require('../lib/native/tools');
  for (const mode of ['lead', 'planning-lead-docs', 'sub-lead', 'build-integrator-docs', 'messaging', 'project-lead']) {
    const names = available(mode).map(tool => tool.name);
    assert.ok(names.includes('wheelchair_recovery_read'), mode);
    assert.ok(names.includes('wheelchair_recovery_settle'), mode);
    assert.ok(!names.includes('wheelchair_shell'), mode);
  }
  for (const mode of ['planning', 'planning-reader', 'read', 'assistant', 'verifier', 'worker', 'worker-write', 'build-worker', 'sandbox-worker']) {
    assert.ok(!available(mode).some(tool => tool.name.startsWith('wheelchair_recovery_')), mode);
  }
  const owner = create({ agentTools: 'sub-lead', env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'synthetic-token',
  } }, journal, controller.signal);
  const recovery = { name: 'wc-ended', item: 'item-1', revision: 'revision-1', disposition: 'escalation',
    decision: 'card-1', reason: 'Task needs a decision' };
  const beforeRecovery = calls.length;
  await assertToolFailure(owner('turn', 'invalid-owner', 'wheelchair_recovery_read',
    { name: 'wc-ended', calling_session: 'wc-other' }), 'refused', /invalid/i);
  await assertToolFailure(owner('turn', 'no-card', 'wheelchair_recovery_settle',
    { ...recovery, decision: '' }), 'refused', /invalid/i);
  await assertToolFailure(owner('turn', 'extra-context', 'wheelchair_recovery_settle',
    { ...recovery, context: 'not a handoff' }), 'refused', /invalid/i);
  assert.equal(calls.length, beforeRecovery);
  await owner('turn', 'recovery-read', 'wheelchair_recovery_read', { name: 'wc-ended' });
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/session',
    body: { action: 'recovery-read', name: 'wc-ended' } });
  const settleRecovery = () => owner('turn', 'recovery-settle', 'wheelchair_recovery_settle', recovery);
  await settleRecovery();
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/session',
    body: { action: 'recovery-settle', ...recovery } });
  await settleRecovery();
  assert.equal(calls.length, beforeRecovery + 2);
  assert.deepEqual(JSON.parse(await owner('turn', 'wrong-owner', 'wheelchair_recovery_read', { name: 'wc-wrong-owner' })),
    { ok: false, status: 'refused', reason: 'only the current live recovery owner may read' });
  await run('turn', 'peers', 'wheelchair_leads', {});
  assert.deepEqual(calls.at(-1).body, { action: 'leads', all_projects: false });
  await run('turn', 'peers', 'wheelchair_leads', { all_projects: true });
  assert.deepEqual(calls.at(-1).body, { action: 'leads', all_projects: true });
  const reach = args => run('turn', 'reach', 'wheelchair_reach', args);
  const link = { thread: 'aaaaaaaaaaaa', why: 'private context' };
  await assertToolFailure(reach({ ...link, why: 'one\ntwo' }), 'refused', /invalid reach/);
  await assertToolFailure(reach({ ...link, allow: true }), 'refused', /invalid tool arguments/);
  const initial = calls.length;
  assert.equal(await reach(link), await reach(link));
  assert.equal(calls.length, initial + 1);
  assert.equal(calls.at(-1).body.kind, 'reach');
  assert.equal(calls.at(-1).body.thread, link.thread);
  for (const role of ['assistant', 'project-lead', 'worker', 'sub-lead', 'build-lead', 'read', 'messaging', 'planning'])
    assert.ok(!require('../lib/native/tools').available(role).some(t => ['wheelchair_leads', 'wheelchair_reach'].includes(t.name)));
  const ask = args => run('turn', 'ask', 'wheelchair_question', args);
  const question = { fits: 'fixture', question: 'Pick one', why: 'private', leaning: 'a',
    options: ['a', 'b'].map(id => ({ id, label: id, consequence: id })) };
  await assertToolFailure(ask({ ...question, leaning: 'c' }), 'refused', /invalid question/);
  await assertToolFailure(ask({ ...question, options: [...question.options, { ...question.options[0], proof: 'extra' }] }), 'refused', /invalid question/);
  const before = calls.length;
  assert.equal(await ask(question), await ask(question));
  assert.equal(calls.length, before + 1);
  assert.equal(calls.at(-1).body.kind, 'question');
  const decision = { record: 'request', proof: 'private-proof' };
  const consent = { ...decision, actions: { a: 'plan', b: 'none' } };
  const mockups = { version: 'gv-1', key: 'review-1', approve: 'a', swap: 'b' };
  for (const change of [{ approve: 'other' }, { swap: 'a' }, { swap: 'other' }, { version: undefined, members: ['m'] }, { approved: true }])
    await assertToolFailure(ask({ ...question, mockups: { ...mockups, ...change } }), 'refused', /invalid question/);
  await assertToolFailure(ask({ ...question, mockups, options: question.options.map(o => ({ ...o, label: 'Same' })) }), 'refused', /invalid question/);
  await assertToolFailure(ask({ ...question, mockups, consent }), 'refused', /invalid question/);
  await run('turn', 'review', 'wheelchair_question', { ...question, mockups });
  assert.deepEqual(calls.at(-1).body.mockups, mockups);
  const agree = args => run('turn', 'agree', 'wheelchair_agree_mockups', args);
  const approval = { question_id: 'q-review', decision: 'Use the selected screen' };
  await assertToolFailure(agree({ ...approval, message_id: 'forged' }), 'refused', /invalid/i);
  await assertToolFailure(agree({ ...approval, decision: 'two\nlines' }), 'refused', /invalid/i);
  const priorAgreement = calls.length;
  assert.equal(await agree(approval), await agree(approval));
  assert.equal(calls.length, priorAgreement + 1);
  assert.deepEqual(calls.at(-1).body, { op: 'agree', ...approval });
  for (const role of ['worker', 'designer', 'sub-lead', 'reviewer', 'assistant', 'project-lead'])
    assert.ok(!require('../lib/native/tools').available(role).some(t => t.name === 'wheelchair_agree_mockups'));
  for (const invalid of [{ decision: { ...decision, authorized: true } }, { decision, consent },
    { consent: { ...consent, proof: '' } }, { consent: { ...consent, actions: { a: 'fix' } } },
    { consent: { ...consent, actions: { a: 'fix', b: 'plan' } } }])
    await assertToolFailure(ask({ ...question, ...invalid }), 'refused', /invalid/i);
  await run('turn', 'offer', 'wheelchair_question', { ...question, consent });
  assert.deepEqual(calls.at(-1).body.consent, consent);
  await run('turn', 'plan', 'wheelchair_approval', { ready: true, missing: [], objections: [], decision });
  assert.deepEqual(calls.at(-1).body.decision, decision);
  const record = { id: 'request', proof: 'private-proof', outcome: 'answered', reply: 'private answer' };
  const dispose = (args, call = 'receipt') => run('turn', call, 'wheelchair_disposition', args);
  for (const change of [{ proof: '' }, { proof: undefined }, { session: 'other' }, { reply: undefined },
    { outcome: 'waiting' }, { outcome: 'waiting', agent: 'child', card: 'card' }, { action: 'other' }])
    await assertToolFailure(dispose({ ...record, ...change }), 'refused', /invalid/i);
  const prior = calls.length;
  assert.deepEqual(JSON.parse(await dispose(record)), { ok: true });
  await dispose(record);
  assert.equal(calls.length, prior + 1);
  assert.equal(calls.at(-1).body.proof, record.proof);
  await assertToolFailure(dispose({ ...record, id: 'queued' }, 'other'), 'unknown', /This may have happened\. Check before repeating it\./);
  for (const role of ['assistant', 'project-lead', 'worker', 'sub-lead', 'build-lead', 'read', 'messaging', 'planning'])
    assert.ok(!require('../lib/native/tools').available(role).some(t => t.name === 'wheelchair_disposition'));
  for (const role of ['worker', 'messaging', 'sub-lead', 'reviewer', 'assistant']) {
    assert.ok(!require('../lib/native/tools').available(role).some(t => t.name === 'wheelchair_question'));
  }
  assert.doesNotMatch(fs.readFileSync(journal.file, 'utf8'), /private|synthetic-token|lost response/);
  controller.abort();
  await assertToolFailure(run('turn', 'list', 'wheelchair_session_list', {}), 'refused', /unavailable/);
});

test('large handoff requires the private tail marker from the current instance and turn', () => {
  const { Context, limit } = require('../lib/native/context');
  const root = makeTempSync('native-handoff-');
  const journal = new Journal(root, identity);
  const context = new Context(root, journal);
  try {
    const large = 'sensitive-early-data' + '界'.repeat(70000);
    assert.equal(context.prepare({ text: large }).text, large);
    assert.equal(context.prepare({ text: 'x'.repeat(limit), context: true }).text.length, limit);
    const input = { text: large, context: true };
    const header = context.prepare(input);
    const file = context.pending.file;
    const raw = fs.readFileSync(file, 'utf8');
    const marker = raw.trim().split(' ').at(-1);
    const args = { marker, id: context.pending.id };
    assert.ok(raw.startsWith(large) && header.text.includes(String(Buffer.byteLength(raw))));
    assert.ok(!header.text.includes(marker) && !header.text.includes('sensitive-early-data'));
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.throws(() => context.prepare(input));
    context.observe({ type: 'started', turn: 't' });
    assert.throws(() => context.acknowledge('stale', args));
    assert.throws(() => context.acknowledge('t', { ...args, marker: 'wrong' }));
    context.acknowledge('t', args);
    context.acknowledge('t', args);
    assert.equal(context.observe({ type: 'settled', turn: 't', status: 'completed' }).status, 'completed');
    assert.ok(!fs.existsSync(file));
    context.prepare(input);
    context.observe({ type: 'started', turn: 'new' });
    assert.throws(() => context.acknowledge('new', args));
    const failure = context.observe({ type: 'settled', turn: 'new', status: 'completed' });
    assert.equal(failure.status, 'failed');
    assert.equal(failure.missingContext, true);
    assert.ok(fs.existsSync(context.pending.file));
    assert.throws(() => context.prepare({ text: 'queued input' }));
    assert.doesNotMatch(fs.readFileSync(journal.file, 'utf8'), new RegExp('sensitive-early-data|' + marker));
  } finally { journal.close(); }
});


test('local inspection shows a stalled input after acknowledgement without leaking the input or receipt', async t => {
  const { root, config } = prepare('lost');
  const dir = path.join(root, 'native');
  fs.mkdirSync(dir);
  const handle = launch(dir, config);
  t.after(async () => {
    await call(handle, { op: 'stop' }).catch(() => {});
    await until(() => recover(handle.directory, config).process === 'stopped');
  });
  await ready(handle);
  await call(handle, { op: 'submit', id: 'private-id', text: 'private-input' });
  const state = await call(handle, { op: 'inspect' });
  assert.equal(state.activity, undefined);
  await call(handle, { op: 'ack', seq: state.latest });
  const out = require('node:child_process').execFileSync(process.execPath,
    [require.resolve('../native-control'), 'inspect', config.name, '-', root], { encoding: 'utf8', timeout: 5000 });
  assert.doesNotMatch(out, /private-input|private-id|thread-1|test-model/);
  const { cli, version, activity } = JSON.parse(out);
  assert.equal(cli, 'codex');
  assert.equal(version, config.versionString);
  assert.equal(activity.inputPending, true);
  assert.equal(activity.unacknowledgedEvents, 0);
  assert.equal(activity.lastEvent.type, 'reserved');
  assert.ok(Number.isFinite(Date.parse(activity.lastEvent.at)));
  assert.deepEqual(activity.waits, ['provider receipt']);
  assert.equal(activity.takeoverSupported, process.platform === 'linux');
});

test('manual control waits for exclusive ownership and returns to the same conversation', {
  skip: process.platform !== 'linux', timeout: 20000,
}, async t => {
  const { handle } = fixture(t, 'manual');
  await ready(handle);
  await assert.rejects(call(handle, { op: 'takeover', tty: '/dev/null' }), /unavailable/);
  await require('../../test-support/smoke/native-takeover')(handle, 'recalled');
  const events = recover(handle.directory, handle.launch).events;
  assert.deepEqual(events.map(e => e.type), ['launched', 'ready', 'pausing', 'manual', 'manual_ended', 'returning', 'launched', 'ready']);
  assert.equal(events.find(e => e.type === 'manual_ended').code, 0);
  await call(handle, { op: 'submit', id: 'after', text: 'after manual session' });
  assert.equal((await receipt(handle, 'after')).outcome, 'accepted');
  await assert.rejects(call(handle, { op: 'takeover', tty: '/dev/pts/0' }), /unavailable/);
});

test('local inventory excludes login and refuses unknown liveness or unresolved work', async t => {
  const { inventory } = require('../native-inventory');
  const stateDir = makeTempSync('native-inventory-');
  fs.writeFileSync(path.join(stateDir, 'sessions.json'), JSON.stringify({ 'wc-old': { cli: 'pi', role: 'lead', token: 'private' } }));
  assert.equal((await inventory(stateDir, null)).localDrainBlocked, true);
  assert.equal((await inventory(stateDir, ['wc-login-cli'])).localDrainBlocked, false);
  const report = await inventory(stateDir, ['wc-old', 'wc-login-cli', 'unrelated']);
  assert.equal(report.legacy, 1);
  assert.doesNotMatch(JSON.stringify(report), /private/);
  const { config } = prepare('lost');
  const owners = new MachineService({ stateDir }).nativeOwners;
  await owners.start(config);
  t.after(() => until(() => owners.stop(config)));
  const session = { name: config.name, session_instance: config.instance, pane_generation: config.generation,
    transport: 'native', thread_id: config.thread, account: owners.owner(config).account, native_initial_pending: true };
  fs.writeFileSync(path.join(stateDir, 'sessions.json'), JSON.stringify({ [session.name]: session }));
  const beforeInput = await inventory(stateDir, []);
  assert.equal(beforeInput.native.unknown, 0);
  assert.equal(beforeInput.native.uncertain, 0);
  assert.equal(beforeInput.native.pendingRoles, 1);
  assert.equal(beforeInput.localDrainBlocked, true);
  fs.writeFileSync(path.join(stateDir, 'sessions.json'), '{}');
  await owners.command(config, { op: 'submit', id: 'reserved', text: 'unconfirmed' });
  const native = await inventory(stateDir, []);
  assert.equal(native.native.uncertain, 1);
  assert.equal(native.native.unknown, 1);
  assert.equal(native.localDrainBlocked, true);
});

test('only exact durable retirement separates an abandoned handoff from outstanding context', async () => {
  const { inventory } = require('../native-inventory');
  const root = makeTempSync('retired-context-');
  const directory = path.join(root, 'native', require('../lib/native/journal').digest(identity.name));
  fs.mkdirSync(directory, { recursive: true });
  const owner = { launch: identity, directory, thread: 'example', role: 'lead', restartAttempt: 'replacement',
    socket: path.join(root, 'missing') };
  const write = (file, data) => fs.writeFileSync(path.join(root, file), JSON.stringify(data));
  write(path.relative(root, path.join(directory, 'owner.json')), owner);
  const session = { name: identity.name, session_instance: identity.instance, pane_generation: identity.generation,
    transport: 'native', thread_id: owner.thread, role: owner.role, restart_attempt: owner.restartAttempt,
    retired: true, status: 'stopped' };
  write('sessions.json', { [session.name]: session });
  const journal = new Journal(directory, identity);
  journal.append('handoff', { id: 'handoff' });
  const entry = { name: session.name, thread_id: owner.thread, restart_attempt: owner.restartAttempt,
    retired_at: new Date().toISOString() };
  write('retired-restarts.json', [entry]);
  assert.equal((await inventory(root, [])).native.missingContext, 1);
  journal.append('stopped');
  journal.close();
  for (const change of [{ thread_id: 'other' }, { name: 'another' }, { restart_attempt: 'earlier' }, { retired_at: null }]) {
    write('retired-restarts.json', [{ ...entry, ...change }]);
    assert.equal((await inventory(root, [])).native.missingContext, 1);
  }
  write('retired-restarts.json', [entry]);
  const result = await inventory(root, []);
  assert.equal(result.native.retiredContexts, 1);
  assert.equal(result.native.missingContext, 0);
  assert.equal(result.localDrainBlocked, false);
  write('sessions.json', { [session.name]: { ...session, retired: false } });
  assert.equal((await inventory(root, [])).native.missingContext, 1);
});

test('machine drain counts keep native ownership separate from unknown legacy receipts', async () => {
  const { machineReport } = require('../native-inventory');
  const stateDir = makeTempSync('inventory-counts-');
  const machine = new MachineService({ stateDir });
  const save = sessions => fs.writeFileSync(machine.sessionsPath, JSON.stringify(sessions));
  const native = { name: 'wc-orphan', transport: 'native' };
  save({ 'wc-orphan': native });
  const owner = await machineReport(machine);
  assert.equal(owner.unknown, 1);
  assert.equal(owner.unknownReceipts, 0);
  save({ old: { lead_input: { receipts: { first: { disposition: 'unknown' } } } } });
  const receipt = await machineReport(machine);
  assert.equal(receipt.unknown, 0);
  assert.equal(receipt.unknownReceipts, 1);
  save([]);
  await assert.rejects(machineReport(machine));
});

test('inventory holds a settled turn until the machine durably relays it', async t => {
  const { inventory } = require('../native-inventory');
  const { root, config } = prepare('early');
  const machine = new MachineService({ stateDir: root });
  const owners = machine.nativeOwners;
  await owners.start(config);
  t.after(() => until(() => owners.stop(config)));
  const handle = owners.owner(config);
  fs.writeFileSync(machine.sessionsPath, JSON.stringify({ [config.name]: {
    name: config.name, session_instance: config.instance, pane_generation: config.generation,
    transport: 'native', thread_id: config.thread, account: handle.account,
  } }));
  await owners.command(config, { op: 'submit', id: 'early', text: 'private' });
  await until(() => recover(handle.directory, handle.launch).events.some(row => row.type === 'settled'));
  const held = await inventory(root, []);
  assert.equal(held.native.unrelayedCompletions, 1);
  assert.equal(held.deliveryBlocked, true);
  const relayed = [];
  await owners.relay(config, async row => relayed.push(row.type));
  assert.ok(relayed.includes('settled'));
  assert.equal((await inventory(root, [])).deliveryBlocked, false);
  fs.writeFileSync(path.join(handle.directory, 'cursor'), '9999');
  assert.equal((await inventory(root, [])).localDrainBlocked, true);
});

test('only sub-leads can start workers and child result tools cannot change reporter identity', async t => {
  const { create, available } = require('../lib/native/tools');
  const names = role => available(role).map(spec => spec.name);
  for (const role of ['lead', 'read', 'worker', 'mapper', 'designer']) assert.ok(!names(role).includes('wheelchair_worker_start'));
  assert.ok(names('sub-lead').includes('wheelchair_worker_start'));
  for (const tool of ['wheelchair_worker_report', 'wheelchair_worker_merge', 'wheelchair_worker_cleanup']) {
    assert.ok(names('build-integrator').includes(tool));
    for (const mode of ['build-lead', 'lead', 'sub-lead', 'build-worker', 'verifier', 'worker', 'assistant'])
      assert.ok(!names(mode).includes(tool));
  }
  for (const tool of ['verification_open', 'verifier_start', 'verifier_replace', 'verification_reconcile',
    'verification_report', 'verification_settle', 'verification_omit', 'session_stop']) {
    assert.ok(names('build-lead').includes('wheelchair_' + tool));
    for (const mode of ['lead', 'sub-lead', 'build-worker', 'verifier', 'read', 'planning', 'assistant'])
      assert.equal(names(mode).includes('wheelchair_' + tool), mode === 'lead' && tool === 'session_stop');
  }
  assert.ok(!names('worker').includes('wheelchair_session_start'));
  assert.ok(!names('lead').includes('wheelchair_result'));
  for (const role of ['sub-lead', 'worker', 'worker-write', 'mapper', 'designer']) {
    assert.ok(!names(role).includes('wheelchair_session_history'));
  }
  const journal = new Journal(makeTempSync('worker-tools-'), identity);
  t.after(() => journal.close());
  const worker = create({ agentTools: 'worker', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost',
    WHEELCHAIR_SESSION_TOKEN: 'test' } }, journal, new AbortController().signal);
  const args = { task: 'job', outcome: 'blocked', summary: 'fixture' };
  await assertToolFailure(worker('t', 'i', 'wheelchair_result', { ...args, session: 'someone-else' }), 'refused', /invalid/i);
  await assertToolFailure(worker('t', 'i', 'wheelchair_result', { ...args, outcome: 'approved' }), 'refused', /invalid/i);
  await assertToolFailure(worker('t', 'i', 'wheelchair_worker_start', {}), 'refused', /unavailable/);
  const buildWorker = create({ agentTools: 'build-worker', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost',
    WHEELCHAIR_SESSION_TOKEN: 'test' } }, journal, new AbortController().signal);
  await assertToolFailure(buildWorker('t', 'i', 'wheelchair_result', { ...args, outcome: 'done' }), 'refused', /invalid/i);
  await assertToolFailure(buildWorker('t', 'i', 'wheelchair_build_result', {
    task: 'T1', commit: 'a'.repeat(40), report: 'report.md', summary: 'Done', delivery_id: 'forged',
  }), 'refused', /invalid/i);
  await assertToolFailure(worker('t', 'i', 'wheelchair_build_result', {}), 'refused', /unavailable/);
  await assertToolFailure(buildWorker('t', 'i', 'wheelchair_build_progress', {}), 'refused', /unavailable/);
  assert.equal(journal.seq, 0);
});

test('a coordinator cannot open verification between member merges, even across turns', async t => {
  const journal = new Journal(makeTempSync('group-merge-'), identity);
  t.after(() => journal.close());
  const run = require('../lib/native/tools').create({ agentTools: 'build-integrator', buildRepos: ['main', 'other'],
    env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture' } },
    journal, new AbortController().signal);
  let opens = 0;
  const second = 'b'.repeat(40);
  t.mock.method(global, 'fetch', async (url, options) => {
    const { action, repo, commit } = JSON.parse(options.body);
    if (action === 'verification-open') {
      opens++;
      return Response.json({ round_id: 'round' });
    }
    return Response.json({ ok: true, repo, commit, remaining: repo === 'main' ? { other: second } : {} });
  });
  const merge = (repo, commit) => run('build', repo, 'wheelchair_worker_merge', { name: 'worker', repo, commit });
  const open = () => run('verify', 'start', 'wheelchair_verification_open', { attempt: 'round', pass: 1, slots: 1 });
  const first = merge('main', 'a'.repeat(40));
  await assertToolFailure(open(), 'refused', /pending repository merges/);
  assert.deepEqual(JSON.parse(await first).remaining, { other: second });
  await assertToolFailure(open(), 'refused', /pending repository merges/);
  assert.equal(opens, 0);
  await merge('other', second);
  await merge('main', 'a'.repeat(40)); // replay cannot reinstate a stale partial result
  await open();
  assert.equal(opens, 1);
  const parallel = ['main', 'other'].map(repo => run('next', repo, 'wheelchair_worker_merge',
    { name: 'another', repo, commit: repo === 'main' ? 'a'.repeat(40) : second }));
  const next = () => run('next', 'round', 'wheelchair_verification_open', { attempt: 'next', pass: 2, slots: 1 });
  await assertToolFailure(next(), 'refused', /pending repository merges/);
  await Promise.all(parallel);
  await next();
  assert.equal(opens, 2);
});

test('approval requests stay with ordinary leads and cannot carry a decision or a forged receipt', async t => {
  const { create, available } = require('../lib/native/tools');
  for (const profile of ['assistant', 'project-lead', 'worker', 'sub-lead', 'build-lead', 'read', 'messaging', 'planning'])
    assert.ok(!available(profile).some(tool => tool.name === 'wheelchair_approval'));
  const journal = new Journal(makeTempSync('lead-approval-'), identity);
  t.after(() => journal.close());
  const lead = create({ agentTools: 'lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost',
    WHEELCHAIR_SESSION_TOKEN: 'fixture' } }, journal, new AbortController().signal);
  const args = { ready: true, missing: [], objections: [] };
  for (const change of [{ decision: 'accepted' }, { delivery_id: 'forged' }, { answered: true },
    { missing: [null] }, { objections: [{ id: 'o', finding: 'f', reason: 'r', severity: 'false' }] }]) {
    await assertToolFailure(lead('turn', 'call', 'wheelchair_approval', { ...args, ...change }), 'refused', /invalid/i);
  }
  assert.equal(journal.seq, 0);
});

test('approved native workers can only address their group and report a complete revision map', async t => {
  const { create, available } = require('../lib/native/tools');
  const journal = new Journal(makeTempSync('group-tools-'), identity);
  t.after(() => journal.close());
  const buildRepos = ['main', 'other'];
  const config = { agentTools: 'build-worker', buildRepos, env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost',
    WHEELCHAIR_SESSION_TOKEN: 'fixture' } };
  const tools = available(config.agentTools, buildRepos);
  const schema = name => tools.find(t => t.name === 'wheelchair_' + name).inputSchema;
  assert.deepEqual(schema('git_commit').properties.repo.enum, buildRepos);
  assert.deepEqual(schema('build_result').properties.commits.required, buildRepos);
  const worker = create(config, journal, new AbortController().signal);
  for (const repo of ['elsewhere', '../main', undefined]) {
    await assertToolFailure(worker('t', 'c', 'wheelchair_git_commit',
      { repo, paths: ['file'], message: 'fixture' }), 'refused', /invalid/i);
  }
  const commits = { main: 'a'.repeat(40), other: 'b'.repeat(40) };
  const result = { task: 'job', commits, report: 'main:report.md', summary: 'Done' };
  for (const change of [{ commits: { main: commits.main } }, { commits: { ...commits, other: 'HEAD' } },
    { commits: { ...commits, third: commits.main } }, { commits: null }, { report: 'unknown:report.md' },
    { report: 'report.md' }, { commit: commits.main }]) {
    await assertToolFailure(worker('t', 'r', 'wheelchair_build_result', { ...result, ...change }), 'refused', /invalid/i);
  }
  assert.equal(journal.seq, 0);
});

test('paged handoffs reject other attempts, skip no Unicode characters and detect modification', () => {
  const { Context } = require('../lib/native/context');
  const root = makeTempSync('native-pages-');
  const journal = new Journal(root, identity);
  try {
    const context = new Context(root, journal, true);
    const text = 'x'.repeat(32767) + '🌍' + 'y'.repeat(168000);
    const header = context.prepare({ text, context: true });
    const { id, marker, file } = context.pending;
    assert.ok(header.text.includes('wheelchair_read_context'));
    assert.ok(!header.text.includes(file));
    assert.throws(() => context.read('t', { id, page: 0 }));
    context.observe({ type: 'started', turn: 't' });
    assert.throws(() => context.read('t', { id: 'other', page: 0 }));
    assert.throws(() => context.read('other', { id, page: 0 }));
    for (const page of [-1, 1000, 0.5, '0']) assert.throws(() => context.read('t', { id, page }));
    let combined = '';
    for (let page = 0; page < 8; page++) {
      const part = JSON.parse(context.read('t', { id, page }));
      assert.ok(part.text.isWellFormed());
      combined += part.text;
      if (part.final) break;
    }
    assert.equal(combined, fs.readFileSync(file, 'utf8'));
    assert.ok(combined.startsWith(text) && combined.trim().endsWith(marker));
    fs.appendFileSync(file, 'tampered');
    assert.throws(() => context.read('t', { id, page: 0 }), /changed/);
  } finally { journal.close(); }
});

test('native parser pauses inside one chunk, keeps the unread suffix and enforces byte limits', async () => {
  const { PassThrough } = require('node:stream');
  const { lines } = require('../lib/native/runner');
  const stream = new PassThrough();
  const events = [];
  let capacity = 1, failed = false;
  const drain = lines(stream, event => events.push(event), () => { failed = true; }, () => events.length >= capacity);
  stream.write('1\n2\n3\n"par');
  assert.deepEqual(events, [1]);
  stream.write('tial"\n');
  assert.ok(stream.isPaused());
  capacity++;
  drain();
  assert.deepEqual(events, [1, 2]);
  capacity = 8;
  drain();
  await until(() => events.length === 4);
  assert.deepEqual(events, [1, 2, 3, 'partial']);
  stream.write(JSON.stringify('x'.repeat(1048574)) + '\n');
  assert.equal(events[4].length, 1048574);
  assert.equal(failed, false);
  stream.write(JSON.stringify('x'.repeat(1048575)) + '\n');
  assert.equal(failed, true);
  assert.equal(events.length, 5);
});

test('journal backpressure preserves reserved space for failure and exit evidence', () => {
  const root = makeTempSync('native-pressure-');
  const journal = new Journal(root, identity);
  journal.pending.length = 4095;
  journal.append('message');
  assert.throws(() => journal.append('message'), /backpressure/);
  journal.append('fault');
  journal.append('stopped');
  journal.close();
  assert.equal(recover(root, identity).process, 'stopped');
});

test('slow initial evidence backs off without resubmitting the role or declaring a missed turn', async () => {
  const { submit } = require('../lib/native/lead');
  const handle = { launch: identity, account: 'profile' };
  const started = Date.now();
  let sends = 0, queries = 0;
  const owners = { command: async (launch, command) => {
    if (command.op === 'submit') { sends++; return; }
    if (command.op === 'turn') return { type: 'started' };
    queries++;
    return Date.now() - started >= 3100 ? { outcome: 'accepted', turn: 'slow' } : { outcome: 'uncertain' };
  } };
  const result = await submit(owners, handle, { kind: 'initialize', intent: 'ordinary', text: 'role', id: 'init',
    session_instance: identity.instance, pane_generation: identity.generation, account: handle.account }, 5000);
  assert.equal(result.disposition, 'accepted');
  assert.equal(sends, 1);
  assert.ok(queries <= 20);
});

test('unchanged disconnected evidence is read once and a replacement file invalidates cached exit', () => {
  const directory = makeTempSync('native-recovery-cache-');
  const owners = new MachineService({ stateDir: directory }).nativeOwners;
  const journal = new Journal(directory, identity);
  journal.append('stopped');
  journal.close();
  const handle = { directory, launch: identity };
  const original = owners.saved(handle);
  assert.equal(original.process, 'stopped');
  assert.equal(owners.saved(handle), original);
  fs.renameSync(journal.file, journal.file + '.old');
  const other = new Journal(directory, identity);
  other.append('running');
  assert.equal(owners.saved(handle).process, 'unknown');
  other.append('stopped');
  other.close();
  assert.equal(owners.saved(handle).process, 'stopped');
  fs.unlinkSync(journal.file);
  assert.throws(() => owners.saved(handle), /ENOENT/);
});

test('one late tool host delays process-group confirmation without treating probe failures as exit', async () => {
  const { groupGone } = require('../lib/native/runner');
  let probes = 0;
  assert.equal(await groupGone(123, 1000, (group, signal) => {
    assert.equal(group, -123);
    assert.equal(signal, 0);
    if (++probes === 3) throw Object.assign(Error('gone'), { code: 'ESRCH' });
  }), true);
  assert.equal(probes, 3);
  assert.equal(await groupGone(123, 0, () => {}), false);
  assert.equal(await groupGone(123, 1000, () => { throw Object.assign(Error('unknown'), { code: 'EPERM' }); }), false);
});

for (const stage of ['reservation', 'receipt']) test('disk full during ' + stage + ' prevents duplicate dispatch', t => {
  const root = makeTempSync('native-enospc-');
  const journal = new Journal(root, identity);
  t.after(() => journal.close());
  let writes = 0;
  const runtime = new Runtime(journal, { capabilities: ['submit'], encode: () => ({}) }, () => writes++);
  runtime.observe({ type: 'ready', conversation: 'abc' });
  const input = { op: 'submit', id: 'once', text: 'fixture' };
  if (stage === 'receipt') runtime.command(input);
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (fd, ...args) => {
    if (fd === journal.fd) throw Object.assign(Error('disk full'), { code: 'ENOSPC' });
    return write(fd, ...args);
  });
  assert.throws(() => stage === 'reservation' ? runtime.command(input) :
    runtime.observe({ type: 'receipt', submit: input.id, outcome: 'accepted', turn: 'turn' }), { code: 'ENOSPC' });
  assert.equal(journal.failed, true);
  assert.throws(() => runtime.command({ ...input, id: 'next' }), /backpressure/);
  if (stage === 'receipt') assert.equal(runtime.command(input).outcome, 'uncertain');
  else assert.throws(() => runtime.command(input), /backpressure/);
  const saved = recover(root, identity);
  assert.equal(saved.process, 'unknown');
  assert.equal(saved.receipts.get(input.id)?.outcome, stage === 'receipt' ? 'uncertain' : undefined);
  assert.equal(writes, stage === 'receipt' ? 1 : 0);
});

test('an isolated login terminal stays interactive across native launch, recovery and archive', async t => {
  const { spawnSync } = require('node:child_process');
  const { root, config } = prepare('normal');
  const socket = path.join(root, 'login.sock');
  const tmux = args => {
    const result = spawnSync('tmux', ['-f', '/dev/null', '-S', socket, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    return { ok: true, stdout: result.stdout };
  };
  const name = 'wc-login-fixture';
  tmux(['new-session', '-d', '-s', name, 'printf "Enter OpenRouter API key: "; exec cat']);
  t.after(() => tmux(['kill-server']));
  const pane = () => tmux(['display-message', '-p', '-t', '=' + name + ':', '#{session_id}:#{pane_pid}']).stdout;
  const initial = pane();
  const create = async () => {
    const service = new MachineService({ stateDir: root });
    service.tmux = tmux;
    service.logins = { fixture: { cli: 'pi', dir: root } };
    service.nativeOwners.load();
    await service.recoverFromTmux();
    assert.ok(!service.sessions[name]);
    assert.equal(service.loginState('fixture').wantsCode, true);
    return service;
  };
  const before = await create();
  await before.nativeOwners.start(config);
  t.after(() => until(() => before.nativeOwners.stopThread(config.thread)));
  const after = await create();
  after.archiveConfirmed.records.set(config.thread, {});
  await until(() => after.nativeOwners.stopThread(config.thread));
  assert.equal(pane(), initial);
  tmux(['send-keys', '-t', '=' + name + ':', 'still-interactive', 'Enter']);
  await until(() => after.loginPane('fixture').includes('still-interactive'));
});

for (const [cli, version] of [['kimi', '2.10.1'], ['agy', '1.5.31']]) {
  test(cli + ' native launch supplies role and brief through scoped context without machine file access', async t => {
    const root = makeTempSync('native-acp-role-');
    const service = new MachineService({ stateDir: root, nativeReadOnlyTools: true });
    const executable = path.join(root, cli);
    const adapter = { ...require('../../connectors').machine(cli), resolveCli: () => executable };
    service.cliStatus = () => ({ version });
    service.launchEnv = () => [['WHEELCHAIR_MACHINE_ORIGIN', 'http://127.0.0.1:1']];
    const session = { name: identity.name, cli, account: 'test', thread_id: 'example', token: 'fixture',
      worktree: root, session_instance: identity.instance, pane_generation: identity.generation };
    const input = { role: 'lead', brief: 'private assignment' };
    const start = role => require('../lib/native/lead').start(service, session, input, adapter, '/unreadable', role, 'read');
    await assert.rejects(start(''), /missing native role/);
    service.cliStatus = () => ({ version: '99.99.99' });
    await assert.rejects(start('Read the assignment.'), { status: 422, message: `Wheelchair does not support ${require('../../connectors').manifest(cli).displayName} 99.99.99 yet. Update Wheelchair` });
    assert.equal(service.sessions[session.name], undefined);
    service.cliStatus = () => ({ version });
    assert.equal(service.nativeOwners.reserved(session.name), false);
    await fs.promises.writeFile(executable, `#!${process.execPath}
const send = packet => console.log(JSON.stringify(packet));
let client;
require('node:readline').createInterface({ input: process.stdin }).on('line', async line => {
  const { method, params, id } = JSON.parse(line);
  if (method === 'initialize') return send({ id, result: { protocolVersion: 1 } });
  if (method === 'session/new') {
    const [modulePath, config] = params.mcpServers[0].args;
    client = require(modulePath).connect(config);
    return send({ id, result: { sessionId: 'room' } });
  }
  if (method !== 'session/prompt') return;
  send({ method: 'session/update', params: { sessionId: 'room', update: { sessionUpdate: 'tool_call', toolCallId: 'read' } } });
  const key = params.prompt[0].text.match(/private handoff ([a-f0-9-]+)/)[1];
  let body = '';
  for (let page = 0; ; page++) {
    const result = await client.execute('wheelchair_read_context', { id: key, page });
    const part = JSON.parse(result.content[0].text);
    body += part.text;
    if (part.final) break;
  }
  if (!body.includes('private role') || !body.includes('private assignment') || body.includes('/unreadable')) process.exit(1);
  await client.execute('wheelchair_ack_context', { id: key, marker: body.trim().split(' ').at(-1) });
  send({ id, result: { stopReason: 'end_turn' } });
});`, { mode: 0o700 });
    const owners = service.nativeOwners;
    t.after(() => until(() => owners.stopThread(session.thread_id)));
    // A real legacy initialization was 268,494 bytes. Its CLI transcript
    // truncated the user row at 192 KB before the final assignment.
    const prefix = 'private role' + 'x'.repeat(191985);
    const role = prefix + '界'.repeat(400) + 'y'.repeat(268494 - Buffer.byteLength(prefix) - 1200);
    assert.equal(Buffer.byteLength(role), 268494);
    if (cli === 'agy') {
      const native = require('../lib/native/lead');
      const name = session.name;
      const prompt = path.join(root, 'prompts', name + '.md');
      fs.mkdirSync(path.dirname(prompt), { recursive: true });
      fs.writeFileSync(prompt, role);
      Object.assign(session, { role: 'lead', idle_start: true, restart_attempt: 'replace' });
      Object.assign(input, { idle_start: true, project_dir: root });
      await native.start(service, session, input, adapter, prompt, role, 'lead');
      const handle = owners.owner(identity);
      const request = { ...await native.status(owners, handle), id: 'init', text: input.brief, intent: 'ordinary', kind: 'initialize' };
      await service.succession(name, { action: 'activate', attempt_id: 'replace', thread_id: session.thread_id });
      fs.writeFileSync(prompt, 'changed');
      await assert.rejects(native.submit(owners, handle, request), /role changed/);
      fs.writeFileSync(prompt, role);
      assert.equal((await native.submit(owners, handle, request)).disposition, 'accepted');
    } else await start(role);
    const owner = owners.owner(identity);
    await until(async () => (await owners.inspect(identity)).work === 'settled');
    const { events } = recover(owner.directory, identity);
    assert.deepEqual(events.filter(row => row.type === 'handoff_page').map(row => row.page), [0, 1, 2, 3, 4, 5, 6, 7, 8]);
    assert.equal(events.filter(row => row.type === 'handoff_confirmed').length, 1);
    assert.equal(events.at(-1).status, 'completed');
    assert.doesNotMatch(JSON.stringify(events), /private role|private assignment/);
  });
}

test('only completed, current final answers can become native reports and replay is bound to the launch', t => {
  const directory = makeTempSync('native-report-');
  const reports = require('../lib/native/report');
  const { available } = require('../lib/native/tools');
  for (const role of reports.roles) {
    assert.deepEqual(available(role).map(tool => tool.name), [
      'wheelchair_read_context', 'wheelchair_ack_context',
      ...(role === 'researcher' ? ['wheelchair_read_attachment'] : []),
    ]);
  }
  const journal = new Journal(directory, identity);
  t.after(() => journal.close());
  const adapter = require('../../connectors/codex/native')({
    model: 'test', cwd: directory, sandbox: 'read-only', versionString: '0.178.0', agentTools: 'reviewer',
    saveReport: (turn, text) => reports.save(directory, identity, turn, text),
  });
  const sent = [];
  const send = packet => sent.push(packet);
  const runtime = new Runtime(journal, adapter, send);
  const receive = packet => adapter.receive(packet, send, event => runtime.observe(event));
  const threadId = 'conversation';
  adapter.start(send);
  receive({ id: sent.at(-1).id, result: {} });
  receive({ id: sent.at(-1).id, result: { thread: { id: threadId }, model: 'test' } });
  const answer = (turnId, phase, text) => receive({ method: 'item/completed', params: {
    threadId, turnId, item: { id: phase, type: 'agentMessage', phase, text },
  } });
  for (const turn of ['cancelled', 'empty', 'valid']) {
    receive({ method: 'turn/started', params: { threadId, turn: { id: turn } } });
    answer(turn, 'commentary', 'private progress');
    if (turn !== 'empty') answer(turn, 'final_answer', 'private ' + turn);
    answer('unrelated', 'final_answer', 'private other');
    const done = { method: 'turn/completed', params: { threadId, turn: {
      id: turn, status: turn === 'cancelled' ? 'interrupted' : 'completed',
    } } };
    receive(done);
    receive(done);
  }
  const events = recover(directory, identity).events;
  const settled = events.filter(row => row.type === 'settled');
  assert.deepEqual(settled.map(row => row.status), ['interrupted', 'failed', 'completed']);
  assert.equal(settled[1].missingReport, true);
  assert.doesNotMatch(JSON.stringify(events), /private/);
  const handle = { directory, launch: identity };
  const row = settled[2];
  assert.equal(reports.read(handle, row), 'private valid');
  assert.throws(() => reports.read(handle, { ...row, turn: 'other' }), /changed/);
  assert.throws(() => reports.read({ directory, launch: { ...identity, generation: 2 } }, row), /changed/);
  assert.throws(() => reports.read(handle, { ...row, report: '../example' }), /invalid/);
  const files = fs.readdirSync(directory).filter(name => name.endsWith('.report'));
  assert.equal(files.length, 1);
  const file = path.join(directory, files[0]);
  assert.equal(fs.statSync(file).mode & 0o077, 0);
  fs.writeFileSync(file, 'other');
  assert.throws(() => reports.read(handle, row), /changed/);
});

for (const delegated of [false, true]) test('native follow authority survives reconnect and ends with its exact turn, delegated=' + delegated, async t => {
  const { root, config } = prepare('normal');
  config.account = 'fixture';
  const service = new MachineService({ stateDir: root });
  const owners = service.nativeOwners;
  await owners.start(config);
  t.after(() => until(() => owners.stopThread(config.thread)));
  const handle = owners.owner(config);
  const session = service.sessions[config.name] = {
    transport: 'native', project_lead: true, follow_update_protocol: 2, name: config.name, thread_id: config.thread,
    session_instance: config.instance, pane_generation: config.generation, account: config.account,
  };
  const lead = require('../lib/native/lead');
  const input = { id: 'follow-1', text: '[wc:follow-update follow-1]\nnotice', kind: 'follow_update', intent: 'ordinary',
    account: config.account, session_instance: config.instance, pane_generation: config.generation, follow_update_delegated: delegated };
  await assert.rejects(lead.submit(owners, handle, { ...input, text: 'bad' }), /invalid follow/);
  await assert.rejects(lead.submit(owners, handle, { ...input, kind: 'user' }), /invalid follow/);
  const receipt = await lead.submit(owners, handle, input);
  assert.deepEqual(receipt.follow_update, { state: 'consumed', turn_ended: false });
  const after = new MachineService({ stateDir: root });
  const resumed = after.nativeOwners;
  resumed.load();
  after.sessions[session.name] = session;
  const scope = () => require('../lib/lead-input').followUpdateFenceMode(session, { service: after });
  assert.deepEqual(await scope(), { mode: delegated ? 'delegated' : 'read-only', submit_id: input.id });
  await assert.rejects(lead.submit(resumed, handle, { ...input, follow_update_delegated: !delegated }), /conflicting/);
  const correction = await lead.submit(resumed, handle, { ...input, id: 'change', kind: 'user',
    follow_update_delegated: undefined, intent: 'send_now', turn_id: receipt.turn_id });
  assert.equal(correction.disposition, 'no_effect');
  await resumed.command(config, { op: 'interrupt', id: 'cancel', turn: receipt.turn_id });
  const ended = await until(async () => {
    const row = await lead.receipt(resumed, handle, input.id);
    return row.turn_state === 'ended' && row;
  });
  assert.deepEqual(ended.follow_update, { state: 'consumed', turn_ended: true });
  assert.equal(ended.completion.follow_update.submit_id, input.id);
  assert.equal((await scope()).mode, 'none');
  session.pane_generation++;
  assert.equal((await scope()).mode, 'read-only');
  assert.equal(fs.readFileSync(path.join(root, 'calls'), 'utf8'), 'turn/start\n');
});

test('native project lead consultations check expiry and the active launch before dispatch', async t => {
  const { root, config } = prepare('early');
  const service = new MachineService({ stateDir: root });
  const owners = service.nativeOwners;
  await owners.start(config);
  t.after(() => until(() => owners.stopThread(config.thread)));
  const handle = owners.owner(config);
  const input = { request_id: 'consult', text: '[wc:from app]\n[wc:consultation consult]\nfixture', deadline: Date.now() + 10000,
    session_instance: config.instance, pane_generation: config.generation, account: config.account };
  const send = args => require('../lib/native/lead').consultation(owners, handle, { ...input, ...args });
  await assert.rejects(send(), /unavailable/);
  service.sessions[config.name] = { project_lead: true, project_lead_consultation: true, status: 'ready' };
  await assert.rejects(send({ deadline: Date.now() - 1 }), /unavailable/);
  await assert.rejects(send({ session_instance: 'old' }), /stale/);
  await assert.rejects(send({ mid_turn: true }), /unavailable/);
  assert.deepEqual(await send(), { ok: true, request_id: 'consult' });
  await send();
  assert.equal(fs.readFileSync(path.join(root, 'calls'), 'utf8'), 'turn/start\n');
});

test('special lead tools enforce role, authority and identity before sending any request', async t => {
  const { create } = require('../lib/native/tools');
  const journal = new Journal(makeTempSync('native-special-tools-'), identity);
  t.after(() => journal.close());
  const tools = agentTools => create({ agentTools, env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture',
  } }, journal, new AbortController().signal);
  const calls = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    calls.push([url, JSON.parse(options.body)]);
    return Response.json({ ok: true });
  });
  const project = tools('project-lead'), assistant = tools('assistant');
  const message = { thread: 'example', text: 'synthetic' };
  const tool = 'wheelchair_project_lead_message';
  await assertToolFailure(assistant('t', 'id', tool, message), 'refused', /unavailable/);
  await assertToolFailure(project('t', 'id', 'wheelchair_assistant_projects', {}), 'refused', /unavailable/);
  await assertToolFailure(tools('lead')('t', 'id', tool, message), 'refused', /unavailable/);
  for (const field of ['calling_session', 'follow_update_submit_id', 'action', 'url']) {
    await assertToolFailure(project('t', 'id', tool, { ...message, [field]: 'override' }), 'refused', /invalid/i);
  }
  await assertToolFailure(project('t', 'id', 'wheelchair_session_start', {
    role: 'worker', attempt: 'fixture', title: 'fixture', brief: 'fixture',
  }), 'refused', /invalid/i);
  assert.equal(calls.length, 0);
  await project('t', 'id', tool, message);
  await project('t', 'id', tool, message);
  assert.deepEqual(calls, [['http://localhost/v1/agent/project-lead', { action: 'message', ...message }]]);
  await assertToolFailure(project('t', 'id', tool, { ...message, thread: 'another' }), 'refused', /conflicts/);
  const schedule = { title: 'Morning', instruction: 'Review progress', time: '09:00', days: [1, 3] };
  for (const [action, args] of Object.entries({
    schedules: {}, 'schedule-create': { schedule }, 'schedule-change': { schedule_id: 's', schedule: { revision: 'r', days: null } },
    'schedule-cancel': { schedule_id: 's', handoffs: [] }, 'schedule-quiet': {}, 'open-stub': { thread: 'example' },
    delegate: { thread: 'example' },
  })) {
    const name = 'wheelchair_project_lead_' + action.replace('-', '_');
    await assertToolFailure(assistant('t', action, name, args), 'refused', /unavailable/);
    await assertToolFailure(project('t', action, name, { ...args, follow_update_submit_id: 'override' }), 'refused', /invalid/i);
    await project('t', action, name, args);
    assert.deepEqual(calls.at(-1), ['http://localhost/v1/agent/project-lead', { action, ...args }]);
  }
  assert.doesNotMatch(fs.readFileSync(journal.file, 'utf8'), /example.*synthetic/);
});

test('writable and unrestricted Codex sessions require exact checkout and policy evidence before accepting input', () => {
  const native = require('../../connectors/codex/native');
  const config = { model: 'test', cwd: '/fixture', sandbox: 'workspace-write', versionString: '0.178.0', agentTools: 'worker-write' };
  for (const change of [{ agentTools: 'worker' }, { agentTools: 'lead' }, { conversation: 'existing' },
    { sandbox: 'read-only' }, { reviewCommands: true }]) {
    assert.throws(() => native({ ...config, ...change }), /unsupported/);
  }
  assert.throws(() => native({ ...config, sandbox: 'danger-full-access', reviewCommands: true }), /unsupported/);
  function start(change) {
    const adapter = native(config), packets = [], events = [];
    const send = packet => packets.push(packet);
    const reply = result => adapter.receive({ id: packets.at(-1).id, result }, send, event => events.push(event));
    assert.equal(adapter.manualArgv, undefined);
    adapter.start(send);
    reply({});
    const { params } = packets.at(-1);
    assert.equal(params.sandbox, 'workspace-write');
    assert.equal(params.approvalPolicy, 'never');
    assert.equal(params.config.sandbox_workspace_write.network_access, false);
    assert.equal(params.dynamicTools.filter(t => t.name === 'wheelchair_git_commit').length, 1);
    const result = { model: 'test', thread: { id: 'test' }, cwd: config.cwd, approvalPolicy: 'never',
      sandbox: { type: 'workspaceWrite', networkAccess: false, writableRoots: [], excludeTmpdirEnvVar: true, excludeSlashTmp: true } };
    change(result);
    reply(result);
    assert.equal(events.at(-1).type, 'ready');
  }
  for (const change of [r => delete r.sandbox, r => r.sandbox.type = 'dangerFullAccess',
    r => r.sandbox.networkAccess = true, r => r.sandbox.writableRoots.push('/other'),
    r => r.sandbox.excludeTmpdirEnvVar = false, r => r.sandbox.excludeSlashTmp = false,
    r => r.cwd = '/other', r => r.approvalPolicy = 'on-request']) assert.throws(() => start(change), /permissions/);
  start(() => {});

  // Unrestricted Codex sessions (leads, workers, special leads) run with danger-full-access and approvalPolicy never.
  for (const agentTools of ['lead', 'worker-write', 'build-worker', 'project-lead']) {
    const ucfg = { model: 'test', cwd: '/fixture', sandbox: 'danger-full-access', reviewCommands: false, versionString: '0.178.0', agentTools };
    const adapter = native(ucfg), packets = [], events = [];
    const send = packet => packets.push(packet);
    const reply = result => adapter.receive({ id: packets.at(-1).id, result }, send, event => events.push(event));
    adapter.start(send);
    reply({});
    const { params } = packets.at(-1);
    assert.equal(params.sandbox, 'danger-full-access');
    assert.equal(params.approvalPolicy, 'never');
    assert.throws(() => reply({ model: 'test', thread: { id: 'test' }, cwd: ucfg.cwd, approvalPolicy: 'never', sandbox: { type: 'readOnly' } }), /permissions/);
    const adapter2 = native(ucfg), packets2 = [], events2 = [];
    adapter2.start(p => packets2.push(p));
    adapter2.receive({ id: packets2.at(-1).id, result: {} }, p => packets2.push(p), e => events2.push(e));
    adapter2.receive({ id: packets2.at(-1).id, result: { model: 'test', thread: { id: 'u1' }, cwd: ucfg.cwd, approvalPolicy: 'never', sandbox: { type: 'dangerFullAccess' } } }, p => packets2.push(p), e => events2.push(e));
    assert.equal(events2.at(-1).type, 'ready');
    assert.deepEqual(adapter2.manualArgv(), ['codex', '--dangerously-bypass-approvals-and-sandbox', '--model', 'test', 'resume', 'u1']);
  }
});

test('only the writable worker can commit explicit relative paths through the machine', async t => {
  const { create } = require('../lib/native/tools');
  const journal = new Journal(makeTempSync('native-worker-write-'), identity);
  t.after(() => journal.close());
  const tools = agentTools => create({ agentTools, env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture',
  } }, journal, new AbortController().signal);
  const requests = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    requests.push([url, JSON.parse(options.body)]);
    return Response.json({ ok: true });
  });
  const commit = (mode, paths) => tools(mode)('t', 'c', 'wheelchair_git_commit', { paths, message: 'fixture' });
  for (const role of ['lead', 'worker', 'reviewer', 'project-lead', 'messaging', 'researcher']) {
    await assertToolFailure(commit(role, ['file']), 'refused', /unavailable/);
  }
  for (const paths of [[], [null], ['.'], ['a/../b'], ['/absolute'], ['*.js'], [':/'], ['.git/config']]) {
    await assertToolFailure(commit('worker-write', paths), 'refused', /invalid/i);
  }
  assert.equal(requests.length, 0);
  await commit('worker-write', ['src/new file.js']);
  assert.deepEqual(requests, [['http://localhost/v1/agent/git', { operation: 'commit', paths: ['src/new file.js'], message: 'fixture', args: [] }]]);
});

test('native succession locks input and restart requires confirmed exit from the matching runner', async t => {
  const { root, config } = prepare('normal');
  const service = new MachineService({ stateDir: root });
  const owners = service.nativeOwners;
  await owners.start(config);
  t.after(() => until(() => owners.stopThread(config.thread)));
  const handle = owners.owner(config);
  const session = service.sessions[config.name] = {
    name: config.name, role: 'lead', cli: 'codex', thread_id: config.thread, session_instance: config.instance,
    pane_generation: config.generation, transport: 'native', status: 'ready', account: handle.account,
    restart_attempt: 'candidate', idle_start: true,
  };
  service.liveTmux = () => assert.fail('native restart queried tmux');
  const restart = (action, restart_attempt = 'candidate') =>
    service.restartSession(config.name, { action, thread_id: config.thread, restart_attempt });
  const succession = (action, attempt_id = 'next') =>
    service.succession(config.name, { action, thread_id: config.thread, attempt_id });
  const submit = () => owners.command(config, { op: 'submit', id: 'first', text: 'test' });
  await assert.rejects(restart('retire', 'other'), /mismatch/);
  assert.equal((await restart('inspect')).state, 'running');
  await assert.rejects(submit(), /not activated/);
  await succession('activate', 'candidate');
  assert.equal((await succession('fence')).state, 'fenced');
  await assert.rejects(submit(), /succession fence/);
  await succession('release');
  await submit();
  assert.equal((await succession('fence', 'third')).state, 'busy');
  const socket = handle.socket;
  try {
    handle.socket += '.disconnected';
    assert.equal((await restart('inspect')).state, 'unknown');
    assert.equal((await restart('retire')).state, 'unknown');
    assert.equal(session.status, 'ready');
  } finally { handle.socket = socket; }
  await until(async () => (await restart('retire')).state === 'retired');
  assert.equal(session.status, 'stopped');
  assert.equal((await restart('inspect')).state, 'retired');
});

test('a replacement survives loss of the machine between runner spawn and session publication', async t => {
  const { root, config } = prepare('normal');
  Object.assign(config, { role: 'lead', restartAttempt: 'exact', idleStart: true });
  const first = new MachineService({ stateDir: root });
  await first.nativeOwners.start(config);
  t.after(() => until(() => first.nativeOwners.stopThread(config.thread)));
  const service = new MachineService({ stateDir: root });
  service.nativeOwners.load();
  const owners = service.nativeOwners;
  const restart = (action, restart_attempt = 'exact') =>
    service.restartSession(config.name, { action, thread_id: config.thread, restart_attempt });
  service.liveTmux = () => assert.fail('consulted terminal');
  assert.equal((await restart('retire', 'wrong')).state, 'unknown');
  assert.deepEqual(await restart('inspect'), { state: 'running' });
  await assert.rejects(owners.command(config, { op: 'submit', id: 'too-early', text: 'early' }), /initialization required/);
  assert.ok(!fs.existsSync(path.join(root, 'calls')));
  await until(async () => (await restart('retire')).state === 'retired');
  assert.deepEqual(await restart('inspect'), { state: 'retired' });
});

test('native-only retries cannot adopt an old terminal or join a mismatched start', async () => {
  const service = new MachineService({ stateDir: makeTempSync('native-only-retry-') });
  const launch = { name: 'wc-example-lead', role: 'lead', thread_id: 'example', cli: 'codex', token: 'token' };
  const retry = { ...launch, required_native_protocol: 1 };
  const native = { ...launch, transport: 'native', native_runtime: { version: 1 } };
  service.sessions[launch.name] = launch;
  assert.equal((await service.start(launch)).name, launch.name);
  await assert.rejects(service.start(retry), { status: 409 });
  delete service.sessions[launch.name];
  service.startingNames.set(launch.name, Promise.resolve(launch));
  await assert.rejects(service.start(retry), { status: 409 });
  service.startingNames.set(launch.name, Promise.resolve(native));
  assert.equal((await service.start(retry)).transport, 'native');
  service.startingNames.clear();
  service.sessions[launch.name] = native;
  for (const mismatch of [{ token: 'wrong' }, { cli: 'claude' }, { thread_id: 'other' },
    { role: 'worker' }, { required_native_protocol: 2 }])
    await assert.rejects(service.start({ ...retry, ...mismatch }), { status: 409 });
  assert.equal((await service.start(retry)).transport, 'native');
});

test('drain inventory distinguishes pane exit, outstanding legacy receipts and offline machines', async () => {
  const { inventory } = require('../native-inventory');
  const root = makeTempSync('native-registry-');
  fs.mkdirSync(path.join(root, 'threads'));
  const write = (file, body) => fs.writeFileSync(path.join(root, file + '.json'), JSON.stringify(body));
  const hub = { host: 'localhost', port: 8000 };
  const remote = { address: 'private-host', port: 8001, secret_file: 'private-token' };
  write('machine', hub);
  write('machines', { hub, remote });
  const receipts = { a: { disposition: 'pending', text: 'private-message' },
    b: { disposition: 'pending', terminal_transferred: true },
    c: { disposition: 'unknown' }, d: { disposition: 'accepted', turn_state: 'ended' } };
  write('sessions', { old: { status: 'stopped', lead_input: { pending_candidates: { x: {} }, receipts } } });
  const report = await inventory(root, [], true);
  assert.equal(report.localDrainBlocked, false);
  assert.equal(report.deliveryBlocked, true);
  assert.deepEqual(report.legacyReceipts, { pending: 1, unknown: 1, awaitingCompletion: 1, candidateSessions: 1, transferred: 1 });
  assert.equal(report.machines.unverified, 1);
  assert.doesNotMatch(JSON.stringify(report), /private-/);
  write('sessions', {});
  assert.equal((await inventory(root, [], true)).inventoryBlocked, true);
  for (const list of [[], [hub, hub], [remote], [hub]]) {
    write('machines', list);
    assert.equal((await inventory(root, [], true)).inventoryBlocked, list.length !== 1 || list[0] !== hub);
  }
  const old = { name: 'private-old', role: 'lead', live: true, init_gate: { state: 'recovering' } };
  const file = 'threads/123456789abc';
  const deferred = [{ payload: { type: 'turn-ended', text: 'private-body' } }];
  write(file, { sessions: [old] });
  const stale = await inventory(root, [], true);
  assert.equal(stale.localDrainBlocked, false);
  assert.equal(stale.deliveryBlocked, false);
  assert.equal(stale.inventoryBlocked, true);
  assert.equal(stale.hub.legacyLive, 1);
  assert.equal(stale.hub.gatedLeads, 1);
  old.live = false;
  write(file, { sessions: [{ ...old, active_completion_hold: { turn_id: 'private-turn' } }] });
  const held = await inventory(root, [], true);
  assert.equal(held.hub.receiptHolds, 1);
  assert.equal(held.inventoryBlocked, true);
  write(file, { sessions: [old], _peer_outbox: [{ id: 'private-message' }] });
  const pending = await inventory(root, [], true);
  assert.equal(pending.hub.pendingPeerMessages, 1);
  assert.equal(pending.inventoryBlocked, true);
  assert.doesNotMatch(JSON.stringify(pending), /private-/);
  write(file, { sessions: [old], _deferred_completions: deferred });
  const delayed = await inventory(root, [], true);
  assert.equal(delayed.hub.deferred, 1);
  assert.equal(delayed.inventoryBlocked, true);
  write(file, { archived: true, sessions: [old], _deferred_completions: deferred });
  write('threads/abcdef123456', { sessions: [{ ...old, live: true, transport: 'native' }] });
  const historical = await inventory(root, [], true);
  assert.equal(historical.hub.archivedDeferred, 1);
  assert.equal(historical.inventoryBlocked, false);
  assert.doesNotMatch(JSON.stringify([stale, held, delayed, historical]), /private-/);
  write(file, { sessions: null });
  await assert.rejects(inventory(root, [], true), /Invalid hub thread/);
});

test('rollback preserves mixed ownership and does not dispatch a previously accepted ID twice', async t => {
  const { root, config } = prepare('normal');
  const socket = path.join(root, 'mixed.sock');
  const tmux = args => {
    const result = require('node:child_process').spawnSync('tmux', ['-f', '/dev/null', '-S', socket, ...args], { encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.error?.message);
    return { ok: true, stdout: result.stdout };
  };
  const legacy = 'wc-older-worker-1';
  tmux(['new-session', '-d', '-s', legacy, 'exec cat']);
  t.after(() => tmux(['kill-server']));
  const pid = () => tmux(['display-message', '-p', '-t', '=' + legacy + ':', '#{pane_pid}']).stdout;
  const original = pid();
  const machine = new MachineService({ stateDir: root, nativePilotProject: root });
  machine.tmux = tmux;
  await machine.recoverFromTmux();
  assert.equal(machine.sessions[legacy].recovered, true);
  Object.assign(config, { account: 'default-gpt', restartProject: root, role: 'lead' });
  await machine.nativeOwners.start(config);
  t.after(() => until(() => machine.nativeOwners.stopThread(config.thread)));
  machine.sessions[config.name] = { name: config.name, thread_id: config.thread, role: 'lead', cli: config.cli,
    account: config.account, status: 'ready', transport: 'native', session_instance: config.instance,
    pane_generation: config.generation, native_runtime: { version: 1 } };
  await machine.persistSessions();
  const submit = { op: 'submit', id: 'before-rollback', text: 'same input' };
  await machine.nativeOwners.command(config, submit);
  await until(async () => (await machine.nativeOwners.command(config, { op: 'receipt', id: submit.id }))?.outcome === 'accepted');
  const { select, discovery } = require('../lib/native/selection');
  const input = { project_dir: root, cli: config.cli, role: 'lead' };
  const adapter = require('../../connectors').machine(config.cli);
  assert.equal(select(machine, input, adapter, {}, {}), 'lead');
  assert.deepEqual(discovery(machine).native_restart_sessions, [{ name: config.name, instance: config.instance }]);
  const reverted = new MachineService({ stateDir: root });
  reverted.tmux = tmux;
  reverted.sessions = JSON.parse(fs.readFileSync(reverted.sessionsPath));
  reverted.nativeOwners.load();
  await reverted.recoverFromTmux();
  assert.equal(select(reverted, input, adapter, {}, {}), null);
  assert.deepEqual(discovery(reverted), {});
  assert.equal((await reverted.nativeOwners.inspect(config)).turn, 'turn-1');
  assert.equal((await reverted.nativeOwners.command(config, submit)).outcome, 'accepted');
  assert.equal(fs.readFileSync(path.join(root, 'calls'), 'utf8'), 'turn/start\n');
  const sessions = reverted.sessionList();
  assert.equal(sessions.length, 2);
  assert.ok(sessions.every(s => s.running));
  assert.equal(sessions.find(s => s.name === config.name).transport, 'native');
  assert.deepEqual([...reverted.liveTmux()], [legacy]);
  await until(() => reverted.nativeOwners.stopThread(config.thread));
  assert.equal(pid(), original);
});

test('worker checkout stays reserved across machine restart, registry loss and runner disconnect', async t => {
  const { root, config } = prepare('normal');
  config.role = 'worker';
  config.account = 'fixture';
  const machine = new MachineService({ stateDir: root });
  const owners = machine.nativeOwners;
  t.after(() => until(() => owners.stopThread(config.thread)));
  await owners.start(config);
  const resumed = new MachineService({ stateDir: root });
  resumed.nativeOwners.load();
  resumed.liveTmux = () => assert.fail('terminal liveness cannot prove a native worker exited');
  const alias = root + '/alias';
  fs.symlinkSync(root, alias);
  const key = resumed.checkoutKey(alias);
  assert.throws(() => resumed.refuseSharedWorktree(key, 'replacement'), /in use/);
  const owner = resumed.nativeOwners.owner(config);
  owner.socket += '-missing';
  resumed.sessions[config.name] = { role: 'worker', transport: 'native', name: config.name, thread_id: config.thread,
    session_instance: config.instance, pane_generation: config.generation, account: config.account, worktree: root, status: 'stopped' };
  assert.throws(() => resumed.refuseSharedWorktree(key, 'replacement'), /in use/);
  assert.equal(resumed.startingWorktrees.size, 0);
  await until(() => owners.stopThread(config.thread));
  resumed.refuseSharedWorktree(key, 'replacement');
  assert.equal(resumed.startingWorktrees.size, 1);
});

test('inventory checks offline stops and retained submissions even after session removal', async () => {
  const { inventory } = require('../native-inventory');
  const root = makeTempSync('native-inventory-upgrade-');
  const write = (file, body) => {
    const target = path.join(root, file + '.json');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(body));
  };
  write('sessions', { old: { accepted_submits: { a: { accepted: false }, b: { state: 'done' } },
    legacy_submit_attempts: [{ id: 'c', state: 'uncertain' }, { id: 'd', state: 'terminal_transferred' }],
    follow_updates: { f: { state: 'pending' }, g: { turn_ended: true } } } });
  const old = await inventory(root, []);
  assert.equal(old.custody.submissions, 2);
  assert.equal(old.custody.follows, 1);
  assert.equal(old.deliveryBlocked, true);
  write('sessions', {});
  write('legacy-submit-custody/old', [{ state: 'terminal_transferred' }, { state: 'pending_enter', text: 'private' }]);
  write('follow-update-custody/old', [{ state: 'no_effect' }, { state: 'pending', text: 'private' }]);
  const retained = await inventory(root, []);
  assert.equal(retained.custody.retainedSubmissions, 1);
  assert.equal(retained.custody.retainedFollows, 1);
  assert.equal(retained.deliveryBlocked, true);
  write('legacy-submit-custody/old', [{ state: 'terminal_transferred' }]);
  write('follow-update-custody/old', [{ turn_ended: true }]);
  write('spool/rejected/events/old', { type: 'turn-ended' });
  assert.equal((await inventory(root, [])).deliveryBlocked, false);
  for (const kind of ['events', 'cards', 'staged-clears', 'structured-hooks']) {
    write('spool/' + kind + '/private', { type: 'turn-ended', text: 'private' });
    const report = await inventory(root, []);
    assert.equal(report.deliveryBlocked, true);
    assert.equal(report.spool.turnEnds, Number(kind === 'events'));
    assert.doesNotMatch(JSON.stringify([report, retained]), /private/);
    fs.unlinkSync(path.join(root, 'spool', kind, 'private.json'));
  }
});

test('an interrupted build launch keeps cancellation across a lost stop response', async () => {
  const { cancelStart, recoverRole } = require('../lib/native/build');
  const { pump } = require('../lib/native/lead');
  const session = { name: 'wc-builder', transport: 'native', comparison_launch: 'starting', status: 'ready' };
  const owner = { buildBinding: 'guarded', launch: { name: session.name } };
  const saved = [];
  const service = {
    sessions: { [session.name]: session }, startingNames: new Map(),
    nativeOwners: {
      owners: new Map([[session.name, owner]]), matches: () => true, stop: async () => false,
      command: () => assert.fail('cancelled launch must not recover its role'),
    },
    persistSessions: async () => saved.push(structuredClone(session)),
    stop: async name => { assert.equal(name, session.name); return { pending: true }; },
  };
  await cancelStart(service, session);
  assert.equal(saved[0].status, 'stopping');
  assert.equal(session.comparison_launch, 'starting');
  assert.equal(await recoverRole(service, session), false);
  await assert.rejects(pump(service, owner), /cancellation pending/);
  assert.equal(saved.length, 1);
});

test('offline evidence distinguishes a full Stop echo from a shortened transcript without resolving input', async () => {
  const { inventory } = require('../native-inventory');
  const root = makeTempSync('native-stop-audit-');
  const file = path.join(root, 'private.jsonl');
  const write = (name, data) => fs.writeFileSync(path.join(root, name + '.json'), JSON.stringify(data));
  fs.mkdirSync(path.join(root, 'spool/events'), { recursive: true });
  const text = 'private input ü' + 'x'.repeat(200000);
  const input = '<USER_REQUEST>\n' + text.slice(0, 100000) + '\n<truncated 100015 bytes>\n\nNOTE: The output was truncated';
  const transcript = content => fs.writeFileSync(file, [
    { type: 'USER_INPUT', content }, { type: 'PLANNER_RESPONSE', status: 'DONE' },
  ].map(row => JSON.stringify(row)).join('\n') + '\n');
  transcript(input);
  const { dev, ino, size } = fs.statSync(file);
  const launch = { session_instance: 'private-instance', account: 'private-account', pane_generation: 3 };
  const row = { ...launch, disposition: 'pending', text, boundary: { file, dev, ino, offset: 0, conversation_id: 'c' } };
  const session = { ...launch, name: 'private-agent', cli: 'agy', agy_conversation_id: 'c',
    source_transcript: file, lead_input: { receipts: { a: row } } };
  const stop = { type: 'turn-ended', session: session.name, session_instance: launch.session_instance,
    conversation_id: 'c', last_user_input: text,
    source_evidence: { ...launch, session: session.name, provider: 'agy', provider_ids: { conversation_id: 'c' },
      transcript: { path: file, dev, ino, last_user_offset: 0, complete_offset: size } },
    payload: { lastUserInput: text, conversationId: 'c', fullyIdle: true, continuationActive: false } };
  const inspect = async (expected, count = 1) => {
    write('sessions', { agent: session });
    write('spool/events/stop', stop);
    const report = await inventory(root, [], false, true);
    assert.equal(report.deliveryBlocked, true);
    assert.equal(report.stopEvidence[expected], count);
    assert.doesNotMatch(JSON.stringify(report), /private/);
    assert.equal(fs.readFileSync(path.join(root, 'sessions.json'), 'utf8'), JSON.stringify({ agent: session }));
    assert.equal(fs.readFileSync(path.join(root, 'spool/events/stop.json'), 'utf8'), JSON.stringify(stop));
  };
  await inspect('shortened');
  session.lead_input.receipts.b = { ...row };
  await inspect('ambiguous', 2);
  delete session.lead_input.receipts.b;
  stop.source_evidence.pane_generation++;
  await inspect('noMatch');
  stop.source_evidence.pane_generation--;
  stop.last_user_input += '!';
  await inspect('noMatch');
  stop.last_user_input = text;
  stop.source_evidence.transcript.ino++;
  await inspect('unverified');
  stop.source_evidence.transcript.ino--;
  transcript(text);
  stop.source_evidence.transcript.complete_offset = fs.statSync(file).size;
  await inspect('complete');
});

test('native retries join a slow role and a recovered launch waits for its own receipt before relaying', async () => {
  const root = makeTempSync('native-role-retry-');
  const machine = new MachineService({ stateDir: root });
  const native = require('../lib/native/lead');
  const owners = machine.nativeOwners;
  const launch = { ...identity };
  const input = { name: launch.name, cli: 'codex', role: 'lead', thread_id: 'example', token: 'fixture' };
  const session = { ...input, status: 'ready', account: 'test', session_instance: launch.instance,
    pane_generation: launch.generation, transport: 'native', native_initial_pending: true };
  const owner = { launch, thread: session.thread_id, account: session.account };
  owners.owners.set(input.name, owner);
  let release, starts = 0, relays = 0, accepted = false;
  machine.liveTmux = () => new Set();
  machine.startNamed = async () => {
    starts++;
    machine.sessions[input.name] = session;
    await new Promise(resolve => { release = resolve; });
    throw Object.assign(Error('native role input unconfirmed'), { status: 503 });
  };
  owners.command = async (_, request) => {
    if (request.op === 'turn') {
      assert.equal(request.turn, 'first');
      return { type: 'settled', turn: 'first' };
    }
    assert.deepEqual(request, { op: 'receipt', id: 'role-one', detail: true });
    return accepted ? { outcome: 'accepted', turn: 'first' } : null;
  };
  owners.relay = async () => { relays++; };
  const first = assert.rejects(machine.start(input), { status: 503 });
  const second = assert.rejects(machine.start(input), { status: 503 });
  const listed = machine.sessionList()[0];
  assert.equal(listed.status, 'starting');
  assert.equal(Object.hasOwn(listed, 'native_initial_pending'), false);
  await native.pump(machine, owner);
  release();
  await Promise.all([first, second]);
  assert.equal(starts, 1);
  await native.pump(machine, owner);
  assert.equal(relays, 0);
  await assert.rejects(machine.start(input), { status: 503, code: 'native_role_pending' });
  await assert.rejects(native.status(owners, owner), { status: 503 });
  await assert.rejects(native.submit(owners, owner, { account: session.account, session_instance: launch.instance,
    pane_generation: launch.generation, id: 'role-one', kind: 'initialize', intent: 'ordinary', text: 'duplicate' }), { status: 503 });
  accepted = true;
  await native.pump(machine, owner);
  assert.equal(relays, 1);
  const ready = await machine.start(input);
  assert.equal(ready.status, 'ready');
  assert.deepEqual(ready.native_initial, { submit_id: 'role-one', turn_id: 'first' });
  assert.equal(ready.comparison_launch, undefined);
  assert.equal(starts, 1);
});

test('a fresh provider call ID cannot repeat a document commit against the same base in one turn', async t => {
  const journal = new Journal(makeTempSync('document-dedup-'), identity);
  t.after(() => journal.close());
  const run = require('../lib/native/tools').create({ agentTools: 'lead-docs', role: 'lead', documentPlan: 'test', env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'test',
  } }, journal, new AbortController().signal);
  const fetch = t.mock.method(global, 'fetch', async () => Response.json({ ok: true }));
  const edit = { file: 'docs/plans/test/IDEA.md', base: '1'.repeat(40), content: 'test', message: 'Add idea' };
  const save = (id, args, turn = 'turn') => run(turn, id, 'wheelchair_document', args);
  const [first, second] = await Promise.all([save('one', edit), save('two', { message: 'Add idea', ...edit })]);
  assert.equal(first, second);
  await assertToolFailure(save('two', { ...edit, content: 'changed' }), 'refused', /conflicts/);
  await assertToolFailure(save('three', { ...edit, content: 'changed' }), 'refused', /base has already been used/);
  assert.equal(fetch.mock.calls.length, 1);
  await save('four', { ...edit, base: '2'.repeat(40) });
  await save('one', edit, 'new-turn');
  assert.equal(fetch.mock.calls.length, 3);
});

test('stream planning reads only its pinned Git objects and pages complete Unicode text', async () => {
  const { read } = require('../lib/native/snapshot');
  const cwd = makeTempSync('pinned-reader-');
  const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '-q');
  const content = 'a'.repeat(16383) + '🧑‍💻\n';
  fs.writeFileSync(path.join(cwd, 'source'), content);
  fs.writeFileSync(path.join(cwd, 'binary'), Buffer.from([1, 0, 2]));
  fs.symlinkSync('private', path.join(cwd, 'link'));
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@localhost', 'commit', '-qm', 'input');
  const config = { cwd, agentTools: 'planning-reader', role: 'sub-lead', planningRevision: git('rev-parse', 'HEAD'), planningAttempt: '1' };
  git('checkout', '-q', '--detach');
  fs.writeFileSync(path.join(cwd, 'source'), 'uncommitted');
  fs.writeFileSync(path.join(cwd, 'private'), 'do not read');
  const page = async (file, page = 0) => JSON.parse(await read(config, { file, page }));
  const root = await page('.');
  assert.deepEqual(JSON.parse(root.content), ['binary', 'link', 'source']);
  assert.equal((await page('link')).content, 'private');
  assert.equal((await page('source')).content + (await page('source', 1)).content, content);
  assert.ok((await page('source')).content.endsWith('🧑'));
  for (const file of ['private', '/source', '../source', '.git/config', 'binary', 'HEAD:source', 'link/file'])
    await assert.rejects(page(file));
  await assert.rejects(page('source', 2));
  await assert.rejects(read({ ...config, planningRevision: '1'.repeat(40) }, { file: '.', page: 0 }), /snapshot changed/);
  await assert.rejects(read({ ...config, role: 'lead' }, { file: '.', page: 0 }), /invalid snapshot/);
});

test('native helpers see committed sources only in the enrolled lead repositories', async () => {
  const { assigned, pin, read } = require('../lib/native/snapshot');
  const { available } = require('../lib/native/tools');
  const root = makeTempSync('native-report-reader-');
  const group = { primary: 'main', repos: [] };
  const session = { multi_repo: group, branch: 'work', worktree: root, repos: {} };
  const git = (cwd, ...args) => require('node:child_process').execFileSync('git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@localhost', ...args], { cwd, encoding: 'utf8' }).trim();
  for (const alias of ['main', 'other']) {
    const source = path.join(root, alias + '-project'), worktree = path.join(root, alias);
    fs.mkdirSync(source);
    git(source, 'init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(source, 'text'), alias);
    git(source, 'add', 'text');
    git(source, 'commit', '-qm', 'marker');
    git(source, 'worktree', 'add', '-q', '-b', 'work', worktree);
    fs.writeFileSync(path.join(worktree, 'text'), 'decoy');
    group.repos.push({ alias, path: source });
    session.repos[alias] = { branch: 'work', worktree };
  }
  const sourceSnapshot = await pin(session);
  const config = { cwd: root, agentTools: 'reviewer-reader', role: 'reviewer', sandbox: 'read-only',
    roleFile: 'fixture', sourceSnapshot };
  for (const role of ['researcher', 'reviewer']) {
    const agentTools = role + '-reader';
    assert.ok(assigned({ ...config, role, agentTools }));
    assert.deepEqual(available(agentTools).map(t => t.name).sort(), [
      'wheelchair_ack_context',
      ...(role === 'researcher' ? ['wheelchair_read_attachment'] : []),
      'wheelchair_read_context', 'wheelchair_snapshot']);
    for (const alias of ['main', 'other']) {
      const response = JSON.parse(await read({ ...config, role, agentTools }, { file: alias + '/text', page: 0 }));
      assert.equal(response.content, alias);
      assert.equal(response.revision, sourceSnapshot.members[alias]);
    }
  }
  for (const role of ['mapper', 'designer']) {
    const { create, streamProfile } = require('../lib/native/tools');
    const agentTools = role + '-docs-reader';
    const helper = { ...config, role, agentTools, documentPlan: 'example', documentBinding: 'bound',
      env: { WHEELCHAIR_SESSION_TOKEN: 'test', WHEELCHAIR_MACHINE_ORIGIN: 'http://fixture.invalid' } };
    assert.ok(streamProfile(helper));
    assert.equal(streamProfile({ ...helper, documentBinding: null }), false);
    assert.equal(streamProfile({ ...helper, role: 'worker' }), false);
    const roleTools = [
      'wheelchair_read_attachment', ...(role === 'mapper' ? ['wheelchair_lesson'] : []),
      'wheelchair_read_context', 'wheelchair_ack_context', 'wheelchair_session_list',
      'wheelchair_result', 'wheelchair_message'];
    const authorTools = [...roleTools, 'wheelchair_read_document', 'wheelchair_document',
      ...(role === 'designer' ? ['wheelchair_mockups'] : [])];
    assert.deepEqual(available(role).map(t => t.name), roleTools);
    assert.deepEqual(available(role + '-docs').map(t => t.name), authorTools);
    assert.deepEqual(available(agentTools).map(t => t.name), [...authorTools, 'wheelchair_snapshot']);
    const call = create(helper, { identity: 'fixture' }, new AbortController().signal);
    await assertToolFailure(call('turn', 'write', 'wheelchair_document', { file: 'docs/plans/other/'
      + (role === 'mapper' ? 'MAP.md' : 'artifacts/mockup-test.html'), base: 'a'.repeat(40),
      content: 'test', message: 'test' }), 'refused', /invalid document arguments/);
    await assertToolFailure(call('turn', 'start', 'wheelchair_session_start', {}), 'refused', /unavailable/);
    await assertToolFailure(call('turn', 'recovery', 'wheelchair_recovery_read', { name: 'wc-ended' }), 'refused', /unavailable/);
  }
  for (const override of [{ role: 'verifier' }, { roleFile: null }, { sandbox: 'workspace-write' },
    { buildBinding: 'unexpected' }, { sourceSnapshot: null }]) assert.equal(assigned({ ...config, ...override }), false);
  await assert.rejects(read(config, { file: 'unknown/text', page: 0 }), /unknown repository/);
  await assert.rejects(read(config, { file: 'other/../main/text', page: 0 }), /invalid snapshot/);
  const single = { worktree: session.repos.main.worktree, branch: 'work' };
  assert.equal((await pin(single, group.repos[0].path)).revision, sourceSnapshot.revision);
  await assert.rejects(pin(single, group.repos[1].path), /reader checkout changed/);
  git(session.repos.other.worktree, 'commit', '-qam', 'new revision');
  await assert.rejects(read(config, { file: 'other/text', page: 0 }), /snapshot changed/);
});

test('confirmed model refusal before the first native turn is terminal and sanitized', async t => {
  const { root, config } = prepare('changed-model');
  const owners = new MachineService({ stateDir: root }).nativeOwners;
  t.after(() => until(() => owners.stopThread(config.thread)));
  await assert.rejects(owners.start(config), { status: 422, message: /could not confirm the selected model/ });
  const saved = owners.saved(owners.owner(config));
  assert.equal(saved.process, 'stopped');
  assert.equal(saved.receipts.size, 0);
  assert.doesNotMatch(JSON.stringify(saved.events), /private-model-text/);
  assert.ok(!fs.existsSync(path.join(root, 'calls')));
});

test('native child start distinguishes a confirmed refusal from unanswered delivery', async t => {
  const journal = new Journal(makeTempSync('native-start-refusal-'), identity);
  t.after(() => journal.close());
  const run = require('../lib/native/tools').create({ agentTools: 'lead', env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture',
  } }, journal, new AbortController().signal);
  const start = key => run('turn', key, 'wheelchair_session_start',
    { role: 'reviewer', attempt: key, brief: 'Review', title: 'Review' });
  const responses = [[422, true, false], [422, false, false], [503, true, false], [409, true, false], [409, false, false], [422, false, true]];
  t.mock.method(global, 'fetch', async () => {
    const [status, refused, agent_reason] = responses.shift();
    return Response.json({ error: 'private diagnostic', ...(refused ? { refused } : {}), ...(agent_reason ? { agent_reason } : {}) }, { status });
  });
  const refusal = JSON.parse(await start('refused'));
  assert.equal(refusal.status, 'refused');
  assert.equal(refusal.ok, false);
  assert.equal(refusal.session, undefined);
  assert.doesNotMatch(JSON.stringify(refusal), /private/);
  assert.deepEqual(JSON.parse(await start('refused')), refusal);
  await assertToolFailure(start('ambiguous'), 'unknown', /This may have happened\. Check before repeating it\./);
  await assertToolFailure(start('unavailable'), 'unknown', /This may have happened\. Check before repeating it\./);
  assert.deepEqual(JSON.parse(await start('conflict')), refusal);
  await assertToolFailure(start('unconfirmed'), 'unknown', /Repeat the same call with the same attempt to check it/);
  assert.deepEqual(JSON.parse(await start('marked')), { ok: false, status: 'refused', reason: 'private diagnostic' });
  assert.equal(journal.pending.filter(e => e.type === 'tool_reserved').length, 6);
  assert.equal(journal.pending.filter(e => e.type === 'tool_confirmed').length, 3);
});

test('isolated verification requires a pinned detached checkout and a locally enrolled sandbox', async t => {
  const check = require('../lib/native/check');
  const { available, streamProfile, create } = require('../lib/native/tools');
  const binary = process.env.WHEELCHAIR_TEST_BWRAP || '/usr/bin/bwrap';
  const root = makeTempSync('sandbox-verifier-');
  const project = path.join(root, 'project');
  const cwd = path.join(root, 'verifier');
  const git = (dir, ...args) => require('node:child_process').execFileSync('git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@localhost', ...args], {
      cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }).trim();
  git(root, 'init', project);
  fs.writeFileSync(path.join(project, 'marker'), 'older');
  git(project, 'add', 'marker');
  git(project, 'commit', '-m', 'older');
  const older = git(project, 'rev-parse', 'HEAD');
  fs.writeFileSync(path.join(project, 'marker'), 'pinned');
  git(project, 'commit', '-am', 'pinned');
  const revision = git(project, 'rev-parse', 'HEAD');
  git(project, 'worktree', 'add', '--detach', cwd, revision);
  const session = { role: 'verifier', created_worktree: true, worktree: cwd, comparison_report: { revision } };
  const base = { role: 'verifier', sandbox: 'read-only', roleFile: 'prompt', buildBinding: 'bound', cwd,
    agentTools: 'sandbox-verifier', check: { root: cwd, revision, binary } };
  assert.deepEqual(available(base.agentTools).map(t => t.name).sort(),
    ['wheelchair_ack_context', 'wheelchair_check', 'wheelchair_read_context']);
  assert.ok(!available('verifier').some(tool => tool.name === 'wheelchair_check'));
  for (const changed of [{ role: 'worker' }, { sandbox: 'workspace-write' }, { buildBinding: null },
    { roleFile: null }, { check: null }, { check: { ...base.check, revision: 'main' } }, { buildRepos: ['other'] }])
    assert.equal(streamProfile({ ...base, ...changed }), false);
  await assert.rejects(check.prepare(session, project, 'bwrap'), /unavailable/);
  if (process.platform !== 'linux') return;
  assert.ok(streamProfile(base));
  await assert.rejects(check.prepare({ ...session, worktree: project }, project, binary), /checkout changed/);
  await assert.rejects(check.prepare({ ...session, comparison_report: { revision: older } }, project, binary), /checkout changed/);
  if (!process.env.WHEELCHAIR_TEST_BWRAP && !fs.existsSync(binary)) {
    t.diagnostic('Set WHEELCHAIR_TEST_BWRAP to an absolute bwrap path to exercise Linux namespaces');
    return;
  }
  const config = { ...base, check: await check.prepare(session, project, binary), env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'host-only' } };
  const controller = new AbortController();
  const journal = new Journal(makeTempSync('sandbox-tool-'), identity);
  t.after(() => journal.close());
  const runtime = new Runtime(journal, { capabilities: ['interrupt'], encode: x => x }, () => {});
  runtime.observe({ type: 'ready', conversation: 'verify' });
  runtime.observe({ type: 'started', turn: 'turn' });
  const invoke = create(config, journal, controller.signal, null, turn => runtime.checkSignal(turn));
  const call = async (key, command) => JSON.parse(await invoke('turn', key, 'wheelchair_check', { command }));
  fs.writeFileSync(path.join(cwd, 'marker'), 'dirty');
  fs.writeFileSync(path.join(cwd, 'private'), 'host-only');
  const command = `set -eu
test -z "$(printenv WHEELCHAIR_SESSION_TOKEN)"
test ! -e private
test ! -e '${cwd}/private'
test "$(git rev-parse HEAD)" = ${revision}
test "$(git rev-list --count HEAD)" = 1
if git cat-file -e ${older} 2>/dev/null; then exit 25; fi
test "$(cat marker)" = pinned
test "$(readlink /proc/self/ns/net)" != '${fs.readlinkSync('/proc/self/ns/net')}'
test "$(readlink /proc/self/ns/pid)" != '${fs.readlinkSync('/proc/self/ns/pid')}'
printf changed >marker
echo passed`;
  const result = await call('first', command);
  assert.deepEqual(result, { code: 0, revision, output: 'passed\n', truncated: false });
  assert.deepEqual(await call('first', command), result);
  await assertToolFailure(call('first', 'true'), 'refused', /conflicts/);
  assert.equal(fs.readFileSync(path.join(cwd, 'marker'), 'utf8'), 'dirty');
  assert.deepEqual(await call('failure', 'cat marker; exit 12'), { code: 12, revision, output: 'pinned', truncated: false });
  const large = await call('large', 'yes x | head -c 40000');
  assert.ok(large.truncated && large.output.length === 32768);
  git(cwd, 'checkout', '--force', '--detach', older);
  await assertToolFailure(call('stale', 'true'), 'unknown', /This may have happened\. Check before repeating it\./);
  git(cwd, 'checkout', '--detach', revision);
  const waiting = call('wait', 'sleep 60');
  await delay(150);
  assert.throws(() => runtime.command({ op: 'interrupt', id: 'wrong', turn: 'stale' }), /stale/);
  assert.equal(runtime.checkSignal('turn').aborted, false);
  runtime.command({ op: 'interrupt', id: 'cancel', turn: 'turn' });
  await assertToolFailure(waiting, 'unknown', /This may have happened\. Check before repeating it\./);
  await assertToolFailure(call('late', 'true'), 'unknown', /This may have happened\. Check before repeating it\./);
  runtime.observe({ type: 'settled', turn: 'turn', status: 'interrupted' });
  runtime.observe({ type: 'started', turn: 'next' });
  const next = runtime.checkSignal('next');
  assert.equal(next.aborted, false);
  runtime.observe({ type: 'settled', turn: 'next', status: 'completed' });
  assert.equal(next.aborted, true);
  assert.doesNotMatch(fs.readFileSync(journal.file, 'utf8'), /host-only|passed|sleep 60/);
});

test('native sandbox worker commits only clean named files before report acceptance', async t => {
  if (process.platform !== 'linux') return t.skip('Linux sandbox');
  const { edit } = require('../lib/native/edit');
  const { binding } = require('../lib/native/build');
  const root = makeTempSync('native-worker-edit-');
  const cwd = path.join(root, 'worker');
  fs.mkdirSync(cwd);
  const exec = require('node:util').promisify(require('node:child_process').execFile);
  const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git('init', '--quiet', '--initial-branch=work');
  git('config', 'user.email', 'worker@localhost');
  git('config', 'user.name', 'worker');
  fs.writeFileSync(path.join(cwd, 'tracked'), 'old');
  fs.writeFileSync(path.join(cwd, '.gitignore'), 'ignored\n');
  const outside = path.join(root, 'outside');
  fs.writeFileSync(outside, 'private');
  fs.symlinkSync(outside, path.join(cwd, 'link'));
  fs.symlinkSync(root, path.join(cwd, 'external'));
  git('add', '.');
  git('commit', '-qm', 'initial');
  const base = git('rev-parse', 'HEAD');
  const common = { status: 'ready', thread_id: 'thread', comparison_launch: 'started', comparison_instance: 'fixture',
    comparison_build: { mode: 'comparison', run_id: 'build', approval_id: 'approved' } };
  const parent = { ...common, role: 'sub-lead', name: 'builder', session_instance: 'b', worktree: root };
  const worker = { ...common, role: 'worker', name: 'worker', cli: 'pi', session_instance: 'w', worktree: cwd,
    started_by: 'builder', started_by_instance: 'b', branch: 'work', native_edit_base: base, native_edit_project: root, codex_mode: 'sandboxed',
    created_worktree: true, comparison_report: { task: 'task', acceptance_id: 'accept' } };
  const reports = [];
  const owners = new Map([parent, worker].map(s => [s.name,
    { launch: s.name, buildBinding: binding(s), workerCheckout: fs.realpathSync(s.worktree) }]));
  const service = { options: { nativePilotProject: root, nativePilotSandbox: '/usr/bin/bwrap', nativePilotProviders: ['pi'],
    nativePilotWorkerWrites: true, nativePilotBuilds: true, nativePilotChildren: true },
    sessions: { builder: parent, worker }, archiveFenced: () => false,
    nativeOwners: { owners, matches: (owner, s) => owner.launch === s.name,
      inspect: async name => ({ process: 'running', buildBinding: owners.get(name).buildBinding }) },
    comparison: { journal: { status: async () => ({ reports }) } } };
  const run = async (bin, args, options) => exec(bin, args, options).then(result => ({ ok: true, ...result }),
    error => ({ ok: false, status: error.code }));
  const change = over => edit(service, worker, { file: 'tracked', base, content: 'new', message: 'Save',
    action: 'write', ...over }, run, () => []);
  for (const file of ['../outside', '/absolute', '.git/config', 'nested/.git/file', 'ignored', 'link', 'external/outside', 'tracked/../outside'])
    await assert.rejects(change({ file }));
  assert.equal(fs.readFileSync(outside, 'utf8'), 'private');
  assert.ok(!fs.existsSync(path.join(cwd, 'ignored')));
  assert.equal(git('status', '--porcelain'), '');
  service.options.nativePilotProject = cwd;
  await assert.rejects(change({}));
  service.options.nativePilotProject = root;
  service.options.nativePilotWorkerWrites = false;
  await assert.rejects(change({}));
  service.options.nativePilotWorkerWrites = true;
  parent.session_instance = 'replacement';
  await assert.rejects(change({}));
  parent.session_instance = 'b';
  fs.writeFileSync(path.join(cwd, 'tracked'), 'dirty');
  await assert.rejects(change({}));
  assert.equal(fs.readFileSync(path.join(cwd, 'tracked'), 'utf8'), 'dirty');
  git('restore', 'tracked');
  const updated = await change({});
  assert.equal(git('show', updated.commit + ':tracked'), 'new');
  await assert.rejects(change({ file: 'stale' }));
  const added = await change({ base: updated.commit, file: 'src/new file.txt' });
  assert.equal(git('show', added.commit + ':src/new file.txt'), 'new');
  const removed = await change({ base: added.commit, file: 'src/new file.txt', action: 'delete', content: '' });
  assert.equal(git('ls-files', 'src/new file.txt'), '');
  reports.push({ kind: 'worker', scope: { reporter_instance: 'w' } });
  await assert.rejects(change({ base: removed.commit, file: 'late' }));
  assert.equal(git('status', '--porcelain'), '');
  assert.equal(git('rev-parse', 'HEAD'), removed.commit);
});

test('isolated checks use only the exact enrolled revisions across repositories', async t => {
  if (process.platform !== 'linux') return t.skip('Linux sandbox');
  const binary = process.env.WHEELCHAIR_TEST_BWRAP || '/usr/bin/bwrap';
  if (!process.env.WHEELCHAIR_TEST_BWRAP && !fs.existsSync(binary)) return t.skip('needs bwrap');
  const { assigned, prepare, run } = require('../lib/native/check');
  const root = makeTempSync('native-check-members-');
  const cwd = path.join(root, 'checkout');
  const group = { primary: 'main', repos: [] };
  const buildRepos = ['main', 'other'];
  const git = (cwd, ...args) => require('node:child_process').execFileSync('git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@localhost', ...args], { cwd, encoding: 'utf8' }).trim();
  const revision = {}, repos = {};
  for (const alias of buildRepos) {
    const source = path.join(root, alias);
    const worktree = path.join(cwd, alias);
    fs.mkdirSync(source);
    git(source, 'init', '-q', '-b', 'main');
    fs.writeFileSync(path.join(source, 'text'), alias);
    git(source, 'add', 'text');
    git(source, 'commit', '-qm', 'marker');
    revision[alias] = git(source, 'rev-parse', 'HEAD');
    git(source, 'worktree', 'add', '-q', '--detach', worktree, revision[alias]);
    fs.writeFileSync(path.join(worktree, 'text'), 'dirty');
    group.repos.push({ alias, path: source });
    repos[alias] = { worktree, path: source };
  }
  const session = { role: 'verifier', multi_repo: group, created_worktree: true, worktree: cwd, repos,
    comparison_report: { revision } };
  const config = { role: 'verifier', sandbox: 'read-only', roleFile: 'prompt', buildBinding: 'bound', cwd,
    agentTools: 'sandbox-verifier', buildRepos, check: await prepare(session, repos.main.path, binary) };
  assert.ok(assigned(config));
  assert.equal(assigned({ ...config, buildRepos: ['main', 'unknown'] }), false);
  assert.equal(assigned({ ...config, buildRepos: ['main', 'main'] }), false);
  assert.equal(assigned({ ...config, buildRepos: undefined }), false);
  const read = () => run(config, 'cat main/text other/text && git -C other rev-parse HEAD', new AbortController().signal);
  assert.deepEqual(JSON.parse(await read()), { revision, code: 0, output: 'mainother' + revision.other + '\n', truncated: false });
  git(repos.other.worktree, 'switch', '-q', '-c', 'different');
  await assert.rejects(read(), /checkout changed/);
});

test('fleet drain checks live compatibility and does not trust missing counts or saved last-seen dates', async t => {
  const { fleetInventory } = require('../native-inventory');
  const root = makeTempSync('fleet-');
  const write = (name, body) => fs.writeFileSync(path.join(root, name + '.json'), JSON.stringify(body));
  fs.mkdirSync(path.join(root, 'threads'));
  const clear = { protocol: 1, enrolled: true, starting: false, legacy: 0, running: 2, unknown: 0,
    pendingRoles: 0, uncertain: 0, unresolvedTools: 0, missingContext: 0, unrelayedCompletions: 0, pending: 0, unknownReceipts: 0,
    awaitingCompletion: 0, candidateSessions: 0, submissions: 0, follows: 0, retainedSubmissions: 0,
    retainedFollows: 0, events: 0, turnEnds: 0, cards: 0, stagedClears: 0, structuredHooks: 0 };
  let change = {};
  const serve = async remote => {
    const server = require('node:http').createServer((req, res) => {
      if (req.method !== 'GET' || req.url !== '/v1/native/inventory'
          || req.headers['x-wheelchair-machine-secret'] !== 'private-token') return res.writeHead(403).end('{}');
      res.end(JSON.stringify({ ...clear, ...(remote && change), extra: 'private-data' }));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    return { address: '127.0.0.1', port: server.address().port, secret: 'private-token' };
  };
  const hub = await serve(false), remote = await serve(true);
  write('machine', { host: hub.address, port: hub.port });
  write('machines', { hub, remote });
  const ready = await fleetInventory(root);
  assert.equal(ready.inventoryBlocked, false);
  assert.equal(ready.machines[1].counts.running, 2);
  assert.doesNotMatch(JSON.stringify(ready), /private-/);
  for (const [fields, expected] of [[{ protocol: 0 }, 'incompatible'], [{ legacy: 1 }, 'blocked'],
    [{ pending: 1 }, 'blocked'], [{ unknown: 1 }, 'blocked'], [{ enrolled: false }, 'blocked'],
    [{ unknownReceipts: 1 }, 'blocked'], [{ unknownReceipts: undefined }, 'unverified'],
    [{ unrelayedCompletions: 1 }, 'blocked'], [{ starting: true }, 'blocked'], [{ events: undefined }, 'unverified'], [{ cards: -1 }, 'unverified']]) {
    change = fields;
    const result = await fleetInventory(root);
    assert.equal(result.inventoryBlocked, true);
    assert.equal(result.machines[1].state, expected);
  }
  change = {};
  write('machines', { hub, remote: { ...remote, required_native_protocol: undefined } });
  assert.equal((await fleetInventory(root)).inventoryBlocked, false);
  write('machines', { hub, remote: { ...remote, secret: 'wrong', last_seen: new Date().toISOString() } });
  assert.equal((await fleetInventory(root)).machines[1].state, 'unverified');
});

test('a migrated lead and replacement builder recover only their own committed legacy plan', async () => {
  const stateDir = makeTempSync('native-migrated-plan-');
  const cwd = path.join(stateDir, 'project');
  fs.mkdirSync(cwd);
  const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd, encoding: 'utf8' });
  git('init', '-q', '-b', 'wc/abcdef123456');
  const plan = path.join(cwd, 'docs/plans/schedule');
  fs.mkdirSync(plan, { recursive: true });
  fs.writeFileSync(path.join(plan, 'IDEA.md'), 'Original idea');
  fs.writeFileSync(path.join(plan, 'PLAN.md'), '---\nslug: schedule\nstatus: verifying\n---\n');
  git('add', '.');
  git('-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', 'commit', '-qm', 'Existing plan');
  const lead = { name: 'lead', role: 'lead', thread_id: 'abcdef123456', worktree: cwd, branch: 'wc/abcdef123456',
    native_project: cwd, transport: 'native', session_instance: 'one', native_plan: '@thread' };
  const child = { ...lead, name: 'child', role: 'sub-lead', session_instance: 'two',
    started_by: 'lead', started_by_instance: 'one' };
  const service = { stateDir, sessions: { lead }, options: { nativePilotDocuments: '@thread', nativePilotProject: cwd } };
  const { launchPlan } = require('../lib/native/documents');
  assert.equal(await launchPlan(service, lead, 'schedule'), '@thread');
  service.sessions.old = { ...lead, status: 'stopped', name: 'old', transport: undefined };
  assert.equal(await launchPlan(service, lead, '../schedule'), '@thread');
  await assert.rejects(launchPlan(service, { ...child, started_by_instance: 'wrong' }, 'schedule'), /starter changed/);
  await assert.rejects(launchPlan(service, child), /create the plan/);
  git('checkout', '-qb', 'other');
  await assert.rejects(launchPlan(service, child, 'schedule'), /checkout changed/);
  git('checkout', '-q', 'wc/abcdef123456');
  assert.equal(await launchPlan(service, child, 'schedule'), 'schedule');
  assert.equal(await launchPlan(service, lead, 'other'), 'schedule');
  assert.equal(await launchPlan(service, child), 'schedule');
  assert.equal(git('status', '--porcelain'), '');
});

test('legacy unconfirmed launches need matching instance and durable refusal evidence', async () => {
  const dir = makeTempSync('native-launch-refusal-');
  const owner = { thread: 'example', launch: identity };
  const input = { action: 'start', role: 'sub-lead', title: 'Build', brief: 'Resume', tier: 'top', attempt_id: 'attempt' };
  const child = { ...input, name: 'child', started_by: identity.name, status: 'failed', live: false,
    _launch_binding: { caller_instance: identity.instance },
    _launch_failure: { status: 409, message: 'lead must create the plan first' } };
  fs.mkdirSync(path.join(dir, 'threads'));
  const saved = async (override, sessions = {}) => {
    fs.writeFileSync(path.join(dir, 'threads/example.json'), JSON.stringify({ id: 'example', sessions: [{ ...child, ...override }] }));
    return (await require('../native-inventory').refusedStarts(dir, owner, sessions)).has(require('../lib/native/journal').digest(input));
  };
  assert.ok(await saved({}));
  for (const change of [{ brief: 'Different' }, { _launch_binding: { caller_instance: 'old' } },
    { _launch_failure: { status: 503 } }, { unanswered_start: {} }, { launch_confirmed: true }]) assert.equal(await saved(change), false);
  assert.equal(await saved({}, { child: {} }), false);
});

test('enrolled ordinary bypass sessions save a full or read command grant', () => {
  const cwd = makeTempSync('trusted-shell-');
  const { commandAccess } = require('../lib/native/selection');
  const options = { nativePilotProject: cwd, nativeShellProjects: [cwd] };
  const facts = { project: cwd, permission_mode: 'bypass', codex_mode: 'unrestricted', role: 'lead' };
  for (const cli of ['claude', 'pi', 'kimi', 'agy', 'codex'])
    assert.equal(commandAccess(options, { ...facts, cli }), 'full');
  for (const role of ['sub-lead', 'worker', 'verifier', 'reviewer', 'researcher', 'mapper', 'designer'])
    assert.equal(commandAccess(options, { ...facts, role, cli: 'claude' }), 'full');
  assert.equal(commandAccess(options, { ...facts, cli: 'pi', role: 'reviewer' }), 'read');
  for (const override of [{ assistant: true }, { project_lead: true }, { project_lead_helper: true },
    { codex_mode: 'sandboxed' }, { permission_mode: 'auto' }, { project: '/ignored' }])
    assert.equal(commandAccess(options, { ...facts, cli: 'codex', ...override }), null);
  assert.equal(commandAccess({ ...options, nativeShellProjects: [] }, { ...facts, cli: 'codex' }), null);
});

test('Codex without a grant sends its existing worker tools', () => {
  const native = require('../../connectors').machine('codex').native({ cli: 'codex', role: 'worker',
    agentTools: 'worker', cwd: '/fixture', model: 'test', sandbox: 'read-only', versionString: '0.178.0' });
  const packets = [];
  const send = packet => packets.push(packet);
  native.start(send);
  native.receive({ id: packets[0].id, result: {} }, send, () => {});
  assert.deepEqual(packets.at(-1).params.dynamicTools.map(tool => tool.name), [
    'wheelchair_read_attachment', 'wheelchair_lesson', 'wheelchair_ack_context',
    'wheelchair_session_list', 'wheelchair_result', 'wheelchair_message',
  ]);
});

test('native command profiles register the role’s exact Wheelchair and own tools', () => {
  const connectors = require('../../connectors');
  const { describeSession, streamProfile } = require('../lib/native/tools');
  const { connect } = require('../lib/native/tool-client');
  const toolFile = path.join(makeTempSync('native-command-profiles-'), 'tools.json');
  const context = 'read_context ack_context';
  const common = context + ' read_attachment';
  const report = common + ' session_list result message';
  const document = ' read_document document';
  const sublead = 'image lesson screen win recovery_read recovery_settle ' + common + ' session_list message';
  const comparison = sublead + ' comparison_status intake_comparisons publish_comparisons result worker_start verification_open verifier_start verifier_replace verification_reconcile verification_settle verification_report verification_omit session_stop build_progress';
  const integrator = comparison + ' worker_report worker_merge worker_cleanup';
  const lead = 'file image leads reach disposition publish_mockups agree_mockups recover_mockups restore_mockups restore_baseline command sudo private_secret permit card git board package private_tool screen win session_stop recovery_read recovery_settle session_history session_list message session_start approval question ' + common;
  const planning = lead + ' planning_start planning_read planning_close planning_supersede';
  const cases = [
    ['sub-lead', 'build-integrator', integrator],
    ['sub-lead', 'build-integrator-docs', integrator + document],
    ['sub-lead', 'build-lead', comparison],
    ['sub-lead', 'build-lead-docs', comparison + document],
    ['sub-lead', 'sub-lead', sublead],
    ['worker', 'build-worker', common + ' lesson session_list message git_commit result build_result'],
    ['worker', 'worker', common + ' lesson session_list message'],
    ['verifier', 'verifier', common],
    ['reviewer', 'reviewer', common],
    ['reviewer', 'reviewer-reader', common + ' snapshot'],
    ['researcher', 'researcher', common],
    ['researcher', 'researcher-reader', common + ' snapshot'],
    ['mapper', 'mapper', report + ' lesson'],
    ['mapper', 'mapper-docs', report + document + ' lesson'],
    ['mapper', 'mapper-docs-reader', report + document + ' lesson snapshot'],
    ['designer', 'designer', report],
    ['designer', 'designer-docs', report + document + ' mockups'],
    ['designer', 'designer-docs-reader', report + document + ' mockups snapshot'],
    ['sub-lead', 'planning', common + ' session_list planning_result'],
    ['lead', 'lead', lead],
    ['lead', 'lead-docs', lead + document],
    ['lead', 'planning-lead', planning],
    ['lead', 'planning-lead-docs', planning + document],
    ['lead', 'messaging', common + ' session_history session_list message recovery_read recovery_settle'],
  ];
  const legacyDenied = new Set(['build-integrator', 'build-lead', 'build-lead-docs', 'build-worker', 'planning']);
  const expectedOwn = {
    claude: ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'Agent', 'Skill'],
    agy: ['read_file', 'write_file', 'edit_file', 'search_web', 'invoke_subagent'],
    codex: [],
    pi: ['read', 'grep', 'find', 'ls'],
  };

  for (const [role, agentTools, words] of cases) {
    for (const cli of role === 'reviewer' ? ['claude', 'agy', 'codex', 'pi'] : ['claude', 'agy', 'codex']) {
      const tag = cli + '/' + agentTools;
      const commandAccess = cli === 'pi' ? 'read' : 'full';
      const expected = (words + (commandAccess === 'full' ? ' shell shell_wait' : '')).split(' ')
        .filter(name => cli !== 'codex' || name !== 'read_context').map(name => 'wheelchair_' + name).sort();
      const config = { cli, role, agentTools, commandAccess, ownAccess: commandAccess, coordinatorShell: commandAccess === 'full', cwd: '/fixture',
        model: 'test', roleFile: '/role', toolFile, sandbox: 'read-only', buildRepos: ['main', 'other'],
        documentBinding: 'doc', documentPlan: '@thread', sourceSnapshot: { root: '/fixture', revision: 'a'.repeat(40) },
        ...(agentTools.startsWith('build-') ? { buildBinding: 'build' } : {}),
        ...(agentTools === 'planning' ? { planningAttempt: 'draft' } : {}),
        versionString: { claude: '2.1.348', agy: '1.5.31', codex: '0.178.0', pi: '1.10.0' }[cli] };
      assert.equal(streamProfile(config), true, tag);
      assert.equal(streamProfile({ ...config, commandAccess: undefined, coordinatorShell: false }), !legacyDenied.has(agentTools), tag);
      const factory = connectors.machine(cli).native;
      const native = factory(cli === 'codex' ? { ...config, sandbox: 'danger-full-access' } : config);
      let registered;
      if (cli === 'claude') {
        const list = native.argv[native.argv.indexOf('--allowedTools') + 1].split(',');
        assert.deepEqual(list.filter(name => !name.startsWith('mcp__')), expectedOwn.claude, tag);
        registered = list.filter(name => name.startsWith('mcp__')).map(name => name.slice('mcp__wheelchair__'.length));
      } else if (cli === 'codex') {
        const packets = [];
        const send = packet => packets.push(packet);
        native.start(send);
        native.receive({ id: packets[0].id, result: {} }, send, () => {});
        registered = packets.at(-1).params.dynamicTools.map(tool => tool.name);
      } else {
        fs.writeFileSync(toolFile, JSON.stringify({ mode: agentTools, commandAccess, buildRepos: config.buildRepos }));
        registered = connect(toolFile).tools.map(tool => tool.name);
        if (cli === 'pi') {
          const list = native.argv[native.argv.indexOf('--tools') + 1].split(',');
          assert.deepEqual(list.filter(name => !name.startsWith('wheelchair_')), expectedOwn.pi, tag);
          assert.deepEqual(list.filter(name => name.startsWith('wheelchair_')).sort(), expected, tag);
        }
      }
      assert.deepEqual([...new Set(registered)].sort(), expected, tag);
      assert.deepEqual(factory.ownTools?.(commandAccess) || [], expectedOwn[cli], tag);
      const description = describeSession(config);
      assert.deepEqual([...new Set(description.match(/wheelchair_[a-z_]+/g))].sort(),
        expected.filter(name => !['wheelchair_read_context', 'wheelchair_ack_context'].includes(name)), tag);
      if (commandAccess === 'read') {
        assert.match(description, /has no command line/);
        assert.doesNotMatch(description, /wc\.js/);
      } else assert.match(description, /wc\.js tool list.*wc\.js tool run.*wheelchair_shell_wait/);
      if (cli !== 'codex') assert.ok(description.includes(expectedOwn[cli].join(', ')), tag);
    }
  }
});

test('trusted shell runs once in the assigned checkout, bounds output, waits and cancels', async t => {
  const { create, available } = require('../lib/native/tools');
  for (const mode of ['worker', 'assistant', 'project-lead', 'planning', 'sub-lead', 'sandbox-verifier', 'researcher', 'designer'])
    assert.ok(!available(mode, undefined, true).some(s => s.name.startsWith('wheelchair_shell')));
  const cwd = makeTempSync('shell-command-');
  const journal = new Journal(cwd, identity);
  t.after(() => journal.close());
  const stop = new AbortController();
  const config = { instance: identity.instance, cwd, role: 'lead', agentTools: 'planning-lead-docs', coordinatorShell: true,
    permissionMode: 'bypass', env: { PATH: '/usr/bin:/bin', WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost',
      WHEELCHAIR_TOOL_FILE: '/private', WHEELCHAIR_SESSION_TOKEN: 'fake-session-token' } };
  const run = create(config, journal, stop.signal, null, () => stop.signal);
  t.mock.method(global, 'fetch', async (_, req) => {
    assert.equal(JSON.parse(req.body).operation, 'authorize-coordinator-shell');
    return Response.json({ cwd, instance: identity.instance });
  });
  const call = (id, command) => run('turn', id, 'wheelchair_shell', { command }).then(JSON.parse);
  const cmd = 'echo once >> file; printf "%s/%s" "$WHEELCHAIR_TOOL_FILE" "$WHEELCHAIR_SESSION_TOKEN"; exit 9';
  const result = await call('first', cmd);
  assert.equal(result.output, '/[redacted]');
  assert.equal(result.exit, 9);
  assert.deepEqual(await call('first', cmd), result);
  assert.equal(fs.readFileSync(path.join(cwd, 'file'), 'utf8'), 'once\n');
  assert.deepEqual(JSON.parse(await run('turn', 'wait', 'wheelchair_shell_wait', { job: result.job })), result);
  const big = await call('long', 'printf "%040000d" 1');
  assert.equal(big.truncated, true);
  assert.equal(big.output.length, 32768);
  const slow = call('stop', 'touch started; sleep 120');
  await until(() => fs.existsSync(path.join(cwd, 'started')));
  stop.abort();
  const aborted = await slow;
  assert.equal(aborted.running, false);
  assert.equal(aborted.signal, 'SIGTERM');
});

test('unrestricted Codex starts with a full shell grant and the service environment without the session token', async t => {
  const { root } = prepare('private-shell');
  const service = new MachineService({ stateDir: root, nativePilotProject: root, nativeShellProjects: [root] });
  const adapter = require('../../connectors').machine('codex');
  const native = adapter.native;
  let shellEnv;
  t.mock.method(adapter, 'native', function(config) { shellEnv = config.shellEnv; return native.call(this, config); });
  service.cliStatus = () => ({ version: '0.178.0' });
  service.launchEnv = () => [['PATH', root], ['MODE', 'private-shell']];
  const prior = process.env.WC_FIXTURE_CODEX_SERVICE_ONLY;
  process.env.WC_FIXTURE_CODEX_SERVICE_ONLY = 'fixture-service';
  t.after(() => {
    if (prior === undefined) delete process.env.WC_FIXTURE_CODEX_SERVICE_ONLY;
    else process.env.WC_FIXTURE_CODEX_SERVICE_ONLY = prior;
  });
  const session = { name: identity.name, role: 'lead', cli: 'codex', model: 'test', account: 'fixture', thread_id: 'example',
    token: 'fixture-codex-token', worktree: root, permission_mode: 'bypass', codex_mode: 'unrestricted',
    session_instance: identity.instance, pane_generation: identity.generation };
  t.after(() => until(() => service.nativeOwners.stopThread(session.thread_id)));
  await require('../lib/native/lead').start(service, session, { role: 'lead', project_dir: root, idle_start: true },
    adapter, '/unreadable', 'Fixture role.', 'lead');
  const handle = service.nativeOwners.owner(identity);
  assert.equal(shellEnv.service.WC_FIXTURE_CODEX_SERVICE_ONLY, 'fixture-service');
  assert.equal(fs.readFileSync(path.join(root, 'service-env'), 'utf8'), 'fixture-service');
  assert.equal(shellEnv.session.MODE, 'private-shell');
  assert.equal(shellEnv.session.WHEELCHAIR_SESSION_TOKEN, session.token);
  assert.equal(shellEnv.session.WHEELCHAIR_PROGRESS, '1');
  assert.equal(Object.hasOwn(shellEnv.session, 'PATH'), false);
  assert.equal(handle.commandAccess, 'full');
  assert.match(handle.sessionInstructions, /Commands and tools in this session/);
  assert.equal((await call(handle, { op: 'inspect' })).work, 'idle');
});

test('settled tool calls release capacity and pending writes release it when they finish', async t => {
  const { create } = require('../lib/native/tools');
  const journal = { identity, pending: [], append() {} };
  const auth = new AbortController();
  let active = 'first', sent = 0, resolveWrite;
  const hold = new Promise(resolve => { resolveWrite = resolve; });
  t.mock.method(global, 'fetch', async (url, request) => {
    const ordinal = ++sent;
    if (JSON.parse(request.body).operation === 'commit-document') await hold;
    return Response.json({ id: 'sent-' + ordinal });
  });
  const env = { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' };
  const run = create({ role: 'lead', agentTools: 'lead-docs', documentPlan: 'plan', env },
    journal, auth.signal, null, null, false, turn => turn === active);
  const call = (id, turn = active) => run(turn, 'call-' + id, 'wheelchair_message', { to: 'wc-helper', text: 'hello', asks: false });
  const doc = { file: 'docs/plans/plan/PLAN.md', base: 'a'.repeat(40), content: 'plan', message: 'save' };
  const pending = run(active, 'document', 'wheelchair_document', doc);
  const retry = run(active, 'fresh-id', 'wheelchair_document', doc);
  const first = await call(0);
  assert.equal(await call(0), first);
  assert.equal(sent, 2);
  for (let i = 1; i < 2048; i++) await call(i);
  run.settled(active);
  active = 'second';
  await assertToolFailure(call(0, 'first'), 'refused', /inactive/);
  for (let i = 0; i < 4094; i++) await call(i);
  await assertToolFailure(call(4094), 'refused', /busy/);
  resolveWrite();
  assert.equal(await pending, await retry);
  await call(4094);
  await call(4095);
  await assertToolFailure(call(4096), 'refused', /busy/);
  run.settled(active);
  active = 'third';
  await call(4096);
});

test('dead package coordinator can reuse its own stopped lead checkout without live succession', async () => {
  const root = makeTempSync('stopped-coordinator-');
  const project = path.join(root, 'project'), worktree = path.join(root, 'thread');
  const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd: root });
  git('init', '-q', '-b', 'main', project);
  git('-C', project, '-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture', '--allow-empty');
  git('-C', project, 'worktree', 'add', '-q', '-b', 'wc/abcdef123456', worktree);
  const { select, stoppedLeadRestart } = require('../lib/native/selection');
  const adapter = require('../../connectors').machine('codex');
  const input = { thread_id: 'abcdef123456', role: 'lead', cli: 'codex', package_coordinator: true,
    worktree, branch: 'wc/abcdef123456', project_dir: project, required_native_protocol: 1 };
  const old = { role: 'lead', thread_id: 'abcdef123456', worktree, branch: input.branch, status: 'stopped' };
  const service = { options: { nativePilotProject: [project, root] }, sessions: { old } };
  const launch = async change => {
    const body = { ...input, ...change };
    return select(service, body, adapter, body, { stoppedRestart: await stoppedLeadRestart(service, body, body) });
  };
  assert.equal(await launch(), 'lead');
  assert.equal(await launch({ package_coordinator: false }), 'lead');
  assert.equal(await launch({ thread_id: 'other' }), null);
  assert.equal(await launch({ worktree: project }), null);
  assert.equal(await launch({ project_dir: root }), null);
  service.sessions.live = { ...old, status: 'ready' };
  assert.equal(await launch(), null);
  delete service.sessions.live;
  Object.assign(old, { transport: 'native', native_project: project });
  assert.equal(await launch(), 'lead');
  git('-C', worktree, 'checkout', '-qb', 'other');
  assert.equal(await launch(), null);
});

test('coordinator activity exposes only timestamps and numeric progress until the command exits', async () => {
  const stop = new AbortController();
  const run = require('../lib/native/shell').create({ cwd: makeTempSync('native-progress-'),
    env: { PATH: '/bin:/usr/bin', WHEELCHAIR_SESSION_TOKEN: 'secret' } }, stop.signal, () => stop.signal);
  const pending = run('turn', { command: 'echo private-data; echo "::wheelchair-progress::tests 3 12" >&2; sleep 60' });
  try {
    await until(() => run.activity('turn')?.progress);
    const row = run.activity('turn');
    assert.equal(row.kind, 'shell');
    assert.equal(row.count, 1);
    assert.ok(row.updated >= row.started && row.bytes > 0);
    assert.deepEqual(row.progress, { unit: 'tests', done: 3, total: 12 });
    assert.ok(!JSON.stringify(row).includes('private-data'));
    assert.equal(run.activity('other'), null);
  } finally { stop.abort(); await pending; }
  assert.equal(run.activity('turn'), null);
});

test('a live command reaches the machine roster without a new transcript step', async t => {
  const { root, config } = prepare('progress');
  const service = new MachineService({ stateDir: root });
  service.liveTmux = () => new Set();
  const server = require('node:http').createServer((req, res) => {
    req.resume();
    res.end(JSON.stringify({ instance: config.instance, cwd: root }));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  Object.assign(config, { role: 'lead', account: 'default-gpt', agentTools: 'lead',
    permissionMode: 'bypass', coordinatorShell: true });
  Object.assign(config.env, { WHEELCHAIR_SESSION_TOKEN: 'fake',
    WHEELCHAIR_MACHINE_ORIGIN: 'http://127.0.0.1:' + server.address().port });
  const owners = service.nativeOwners;
  await owners.start(config);
  t.after(() => until(() => owners.stopThread(config.thread)));
  service.sessions[config.name] = { name: config.name, role: 'lead', thread_id: config.thread,
    transport: 'native', status: 'ready', account: config.account,
    session_instance: config.instance, pane_generation: config.generation };
  await owners.command(config, { op: 'submit', id: 'begin', text: 'begin' });
  await until(async () => {
    await owners.relay(config, async () => {});
    return service.sessionList()[0].native_activity?.progress?.done === 4;
  });
  const row = service.sessionList()[0];
  assert.equal(row.native_activity.progress.unit, 'items');
  assert.equal(row.running, true);
  assert.ok(!JSON.stringify(row.native_activity).includes('/bin/sleep'));
});

test('Antigravity confirms slow user input without another submit after three seconds', async t => {
  const handle = { launch: identity, cli: 'agy', account: 'fixture' };
  let sends = 0, elapsed = 0;
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + elapsed);
  const owners = { command: async (launch, request) => {
    if (request.op === 'submit') { sends++; return; }
    if (request.op === 'turn') return { type: 'started' };
    assert.equal(request.op, 'receipt');
    elapsed += 2000;
    return elapsed < 6000 ? { outcome: 'uncertain' } : { outcome: 'accepted', turn: 'slow' };
  } };
  const response = await require('../lib/native/lead').submit(owners, handle, {
    id: 'one', kind: 'user', text: 'hello', intent: 'ordinary', account: handle.account,
    session_instance: identity.instance, pane_generation: identity.generation,
  });
  assert.equal(response.disposition, 'accepted');
  assert.equal(response.turn_id, 'slow');
  assert.equal(sends, 1);
});

test('wheelchair_session_start forwards optional round for reviewers only and gallery refusals return the hub error', async t => {
  const { create } = require('../lib/native/tools');
  const cwd = makeTempSync('native-tools-round-');
  const journal = new Journal(cwd, identity);
  t.after(() => journal.close());
  const stop = new AbortController();
  const requests = [];
  const config = { instance: identity.instance, cwd, role: 'lead', agentTools: 'lead', permissionMode: 'bypass',
    env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } };
  const run = create(config, journal, stop.signal, null, () => stop.signal);
  t.mock.method(global, 'fetch', async (url, req) => {
    const body = JSON.parse(req.body);
    requests.push({ url, body });
    if (url.endsWith('/v1/agent/gallery')) return Response.json({ error: 'mockup file check failed: missing' }, { status: 422 });
    return Response.json({ session: { name: 'wc-t-reviewer', role: 'reviewer', status: 'ready', live: true, ready: true, turn_ended: false } });
  });
  await assertToolFailure(run('turn', 'bad-role', 'wheelchair_session_start', { role: 'mapper', round: 1, attempt: 'm1', title: 'm', brief: 'b' }), 'refused', /invalid start/);
  await assertToolFailure(run('turn', 'bad-round', 'wheelchair_session_start', { role: 'reviewer', round: 0, attempt: 'r0', title: 'r', brief: 'b' }), 'refused', /invalid start/);
  const started = JSON.parse(await run('turn', 'ok-round', 'wheelchair_session_start', { role: 'reviewer', round: 2, attempt: 'r2', title: 'Review round 2', brief: 'Check plan' }));
  assert.equal(started.session.name, 'wc-t-reviewer');
  assert.equal(requests[0].body.round, 2);
  const refused = JSON.parse(await run('turn', 'pub', 'wheelchair_publish_mockups', { result_id: '4571a009-3ec6-dfbf-19db-f0f5540c6396', caption: 'Screens' }));
  assert.deepEqual(refused, { ok: false, status: 'refused', reason: 'mockup file check failed: missing' });
});

test('wheelchair_mockups normalizes trailing .html extensions on artifact names', async t => {
  const { create } = require('../lib/native/tools');
  const cwd = makeTempSync('native-tools-mockups-');
  const journal = new Journal(cwd, identity);
  t.after(() => journal.close());
  const stop = new AbortController();
  const requests = [];
  const config = { instance: identity.instance, cwd, role: 'designer', agentTools: 'designer-docs', permissionMode: 'bypass',
    env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } };
  const run = create(config, journal, stop.signal, null, () => stop.signal);
  t.mock.method(global, 'fetch', async (url, req) => {
    requests.push(JSON.parse(req.body));
    return Response.json({ id: 'card-1', spooled: false });
  });
  await run('turn', 'm1', 'wheelchair_mockups', {
    summary: 'Two screens',
    manifest: [{ artifact: 'mockup-home.html', title: 'Home', width: 390, height: 844 }],
  });
  assert.equal(requests[0].manifest[0].artifact, 'mockup-home');
});

test('stopThread signals a runner whose temp socket directory was deleted', { skip: process.platform !== 'linux' }, async t => {
  const { root, config } = prepare('normal');
  config.socketHealMs = 60000;
  const service = new MachineService({ stateDir: root });
  const owners = service.nativeOwners;
  await owners.start(config);
  const handle = owners.owner(config);
  t.after(() => until(() => owners.stopThread(config.thread)));
  fs.rmSync(path.dirname(handle.socket), { recursive: true, force: true });
  assert.equal(fs.existsSync(path.dirname(handle.socket)), false);
  assert.equal(await owners.stopThread(config.thread), true);
  assert.equal((await owners.inspect(config)).process, 'stopped');
});

test('stopped native runner finalizes session status on pump and allows stoppedLeadRestart', async t => {
  const { root, config } = prepare('normal');
  config.thread = 'abcdef123456';
  const project = path.join(root, 'project'), worktree = path.join(root, 'thread');
  const git = (...args) => require('node:child_process').execFileSync('git', args, { cwd: root });
  git('init', '-q', '-b', 'main', project);
  git('-C', project, '-c', 'user.name=Fixture', '-c', 'user.email=test@example.org', 'commit', '-qm', 'fixture', '--allow-empty');
  git('-C', project, 'worktree', 'add', '-q', '-b', 'wc/abcdef123456', worktree);
  config.cwd = worktree;
  const service = new MachineService({ stateDir: root, nativePilotProject: [project] });
  const owners = service.nativeOwners;
  await owners.start(config);
  const handle = owners.owner(config);
  t.after(() => until(() => owners.stopThread(config.thread)));
  const session = service.sessions[config.name] = {
    name: config.name, role: 'lead', cli: 'codex', thread_id: config.thread,
    session_instance: config.instance, pane_generation: config.generation,
    transport: 'native', native_project: project, status: 'ready', account: handle.account,
    worktree, branch: 'wc/abcdef123456',
  };
  const { stoppedLeadRestart } = require('../lib/native/selection');
  const restartInput = {
    thread_id: config.thread, role: 'lead', cli: 'codex', project_dir: project,
    worktree, branch: 'wc/abcdef123456', required_native_protocol: 1,
  };
  assert.equal(await stoppedLeadRestart(service, restartInput, restartInput), false);
  await until(() => owners.stop(config));
  // Before pump flips session.status, confirmed runner exit already allows stoppedLeadRestart.
  assert.equal(session.status, 'ready');
  assert.equal(await stoppedLeadRestart(service, restartInput, restartInput), true);
  await require('../lib/native/lead').pump(service, handle);
  assert.equal(session.status, 'stopped');
  assert.equal(await stoppedLeadRestart(service, restartInput, restartInput), true);
});

test('stopped native runner resolves absent receipt as unsent and finalizeReceipt enforces launch identity', async t => {
  const { root, config } = prepare('normal');
  const service = new MachineService({ stateDir: root });
  const owners = service.nativeOwners;
  await owners.start(config);
  const handle = owners.owner(config);
  t.after(() => until(() => owners.stopThread(config.thread)));
  const native = require('../lib/native/lead');
  const absentId = '11111111-2222-4333-8444-555555555555';
  assert.equal((await native.receipt(owners, handle, absentId)).disposition, 'pending');
  assert.equal((await native.finalizeReceipt(owners, handle, absentId, {
    session_instance: handle.launch.instance, pane_generation: handle.launch.generation,
  })).disposition, 'pending');
  await until(() => owners.stop(config));
  assert.equal((await native.receipt(owners, handle, absentId)).disposition, 'unsent');
  assert.equal((await native.finalizeReceipt(owners, handle, absentId, {
    session_instance: handle.launch.instance, pane_generation: handle.launch.generation,
  })).disposition, 'unsent');
  await assert.rejects(native.finalizeReceipt(owners, handle, absentId, {
    session_instance: 'wrong-instance', pane_generation: handle.launch.generation,
  }), { status: 409 });
});

test('wheelchair_read_attachment reads thread images, paged text and workspace images with strict scope across providers', async t => {
  const { readAttachment, detectImageMime } = require('../lib/native/attachments');
  const { available, create, automaticTool } = require('../lib/native/tools');
  const root = makeTempSync('native-attach-');
  const worktree = path.join(root, 'wt');
  const uploads = path.join(root, 'uploads', 't1');
  const kept = path.join(root, 'kept', 't1');
  const otherUploads = path.join(root, 'uploads', 't2');
  fs.mkdirSync(worktree, { recursive: true });
  fs.mkdirSync(uploads, { recursive: true });
  fs.mkdirSync(kept, { recursive: true });
  fs.mkdirSync(otherUploads, { recursive: true });

  // Valid minimal PNG header + payload, and JPEG header
  const pngBytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82]);
  const jpgBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70]);
  const pngPath = path.join(uploads, '1-screen.png');
  const keptTxtPath = path.join(kept, '2-notes.txt');
  const longText = 'A'.repeat(20000);
  const binPath = path.join(uploads, '3-data.bin');
  const otherPath = path.join(otherUploads, '1-other.png');
  const wtImg = path.join(worktree, 'shot.jpg');
  const wtTxt = path.join(worktree, 'secret.txt');
  const symPath = path.join(uploads, '4-link.png');
  fs.writeFileSync(pngPath, pngBytes);
  fs.writeFileSync(keptTxtPath, longText);
  fs.writeFileSync(binPath, Buffer.from([0x25, 0x50, 0x44, 0x46, 0x00, 0xff]));
  fs.writeFileSync(otherPath, pngBytes);
  fs.writeFileSync(wtImg, jpgBytes);
  fs.writeFileSync(wtTxt, 'not-an-image');
  fs.symlinkSync(pngPath, symPath);

  assert.equal(detectImageMime(pngBytes), 'image/png');
  assert.equal(detectImageMime(jpgBytes), 'image/jpeg');
  for (const mode of ['lead', 'planning-lead', 'lead-docs', 'project-lead', 'assistant', 'sub-lead', 'designer', 'mapper', 'researcher', 'planning']) {
    assert.ok(available(mode).some(spec => spec.name === 'wheelchair_read_attachment'), mode + ' should include wheelchair_read_attachment');
  }
  assert.equal(automaticTool('wheelchair_read_attachment', 'auto'), true);

  let authorizedStubPaths = [];
  const service = new MachineService({ stateDir: root });
  service.authorizeSpecialAttachment = async (agent, tid, canonical) => {
    if (!authorizedStubPaths.includes(canonical)) throw Object.assign(Error('attachment not listed on stub'), { status: 403 });
  };
  const lead = { name: 'wc-t1-lead', role: 'lead', thread_id: 't1', worktree, transport: 'native' };
  const researcher = { name: 'wc-t1-researcher', role: 'researcher', thread_id: 't1', worktree, transport: 'native' };
  const projectLead = { name: 'wc-t1-lead', role: 'lead', project_lead: true, thread_id: 't1', worktree, transport: 'native' };

  // Image by absolute path and by bare stored filename
  const imgByPath = await readAttachment(service, lead, { path: pngPath });
  assert.equal(imgByPath.kind, 'image');
  assert.equal(imgByPath.mime_type, 'image/png');
  assert.equal(imgByPath.data, pngBytes.toString('base64'));
  const imgByName = await readAttachment(service, researcher, { path: '1-screen.png' });
  assert.equal(imgByName.kind, 'image');
  assert.equal(imgByName.data, pngBytes.toString('base64'));

  // Paged text from kept/
  const p0 = await readAttachment(service, lead, { path: '2-notes.txt', page: 0 });
  assert.equal(p0.kind, 'text');
  assert.equal(p0.pages, 2);
  assert.equal(p0.content.length, 16384);
  const p1 = await readAttachment(service, lead, { path: keptTxtPath, page: 1 });
  assert.equal(p1.content.length, 20000 - 16384);
  await assert.rejects(readAttachment(service, lead, { path: '2-notes.txt', page: 2 }), { status: 400 });

  // Binary metadata (non-UTF8)
  const bin = await readAttachment(service, lead, { path: binPath });
  assert.equal(bin.kind, 'binary');
  assert.equal(bin.bytes, 6);

  // Symlink refused, cross-thread refused for ordinary lead
  await assert.rejects(readAttachment(service, lead, { path: symPath }), { status: 422 });
  await assert.rejects(readAttachment(service, lead, { path: otherPath }), { status: 403 });

  // Project lead requires hub authorization for another thread's attachment
  await assert.rejects(readAttachment(service, projectLead, { path: otherPath }), { status: 403 });
  authorizedStubPaths = [path.resolve(otherPath)];
  const stubImg = await readAttachment(service, projectLead, { path: otherPath });
  assert.equal(stubImg.kind, 'image');
  assert.equal(stubImg.data, pngBytes.toString('base64'));

  // Workspace image allowed for ordinary lead, rejected for non-image and rejected for researcher/project-lead
  const wsImg = await readAttachment(service, lead, { path: wtImg });
  assert.equal(wsImg.kind, 'image');
  assert.equal(wsImg.mime_type, 'image/jpeg');
  await assert.rejects(readAttachment(service, lead, { path: wtTxt }), { status: 422 });
  await assert.rejects(readAttachment(service, researcher, { path: wtImg }), { status: 403 });
  await assert.rejects(readAttachment(service, projectLead, { path: wtImg }), { status: 403 });

  // tools.js returns multimodal content for images and refused JSON for 404
  const journal = new Journal(makeTempSync('attach-tools-'), identity);
  t.after(() => journal.close());
  const runTool = create({
    agentTools: 'lead',
    env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' },
  }, journal, new AbortController().signal);
  t.mock.method(global, 'fetch', async (_url, init) => {
    const body = JSON.parse(init.body);
    if (body.path === 'missing') return Response.json({ error: 'attachment not found' }, { status: 404 });
    return Response.json(imgByPath, { status: 200 });
  });
  const multimodal = await runTool('turn-1', 'call-1', 'wheelchair_read_attachment', { path: pngPath });
  assert.equal(Array.isArray(multimodal.content), true);
  assert.equal(multimodal.content[0].type, 'text');
  assert.equal(multimodal.content[1].type, 'image');
  assert.equal(multimodal.content[1].mimeType, 'image/png');
  assert.equal(multimodal.content[1].data, pngBytes.toString('base64'));
  const refused = JSON.parse(await runTool('turn-1', 'call-2', 'wheelchair_read_attachment', { path: 'missing' }));
  assert.equal(refused.ok, false);
  assert.equal(refused.status, 'refused');
  assert.equal(refused.reason, 'attachment not found');

  // Codex native adapter converts multimodal content into inputText + inputImage
  const sent = [];
  const codex = require('../../connectors/codex/native')({
    model: 'test', cwd: worktree, sandbox: 'read-only', versionString: '0.178.0', agentTools: 'lead',
  });
  const emit = () => {};
  const send = packet => sent.push(packet);
  codex.start(send);
  codex.receive({ id: sent.at(-1).id, result: {} }, send, emit);
  codex.receive({ id: sent.at(-1).id, result: { thread: { id: 'thr-1' }, model: 'test' } }, send, emit);
  codex.receive({ method: 'turn/started', params: { threadId: 'thr-1', turn: { id: 'turn-1' } } }, send, emit);
  await codex.receive({
    id: 99, method: 'item/tool/call',
    params: { threadId: 'thr-1', turnId: 'turn-1', callId: 'c1', tool: 'wheelchair_read_attachment', arguments: { path: pngPath } },
  }, send, emit, async () => multimodal);
  const reply = sent.find(p => p.id === 99);
  assert.equal(reply.result.success, true);
  assert.equal(reply.result.contentItems[0].type, 'inputText');
  assert.equal(reply.result.contentItems[1].type, 'inputImage');
  assert.equal(reply.result.contentItems[1].imageUrl, 'data:image/png;base64,' + pngBytes.toString('base64'));

  // tool-client.js preserves multimodal content over the runner socket even above 1 MiB
  const net = require('node:net');
  const sockDir = makeTempSync('attach-sock-');
  const sockPath = path.join(sockDir, 'rpc');
  const toolFile = path.join(sockDir, 'tools.json');
  const bigB64 = 'A'.repeat(1_600_000);
  const bigContent = [{ type: 'text', text: '{"kind":"image"}' }, { type: 'image', data: bigB64, mimeType: 'image/png' }];
  const srv = net.createServer(sock => {
    require('../lib/native/runner').lines(sock, () => {
      sock.end(JSON.stringify({ value: { content: bigContent } }) + '\n');
    }, () => sock.destroy());
  });
  await new Promise(resolve => srv.listen(sockPath, resolve));
  t.after(() => srv.close());
  fs.writeFileSync(toolFile, JSON.stringify({ launch: identity, socket: sockPath, mode: 'lead', key: 'k' }));
  const client = require('../lib/native/tool-client').connect(toolFile);
  const mcpResult = await client.execute('wheelchair_read_attachment', { path: pngPath });
  assert.deepEqual(mcpResult, { content: bigContent });
});

test('native project-lead and assistant tools cover full wc.js action and parameter parity', async t => {
  const { available, create, automaticTool } = require('../lib/native/tools');
  const plNames = new Set(available('project-lead').map(s => s.name));
  const asstNames = new Set(available('assistant').map(s => s.name));
  for (const action of ['threads', 'thread', 'start', 'message', 'attachments', 'handoffs', 'press', 'restart', 'archive',
    'refresh', 'board', 'board_group', 'board_move', 'save_idea', 'consult_reply', 'follow', 'unfollow', 'follows',
    'follow_history', 'delegate', 'stop_delegation', 'delegations', 'memory', 'memory_save', 'memory_correct',
    'dismiss', 'open_stub', 'edit_stub', 'verification', 'live_restart', 'retry_delivery',
    'schedules', 'schedule_create', 'schedule_change', 'schedule_cancel', 'schedule_quiet']) {
    assert.ok(plNames.has('wheelchair_project_lead_' + action), 'missing project-lead tool: ' + action);
  }
  for (const action of ['projects', 'threads', 'thread', 'start', 'message', 'press', 'restart', 'archive', 'settings', 'setting', 'consult']) {
    assert.ok(asstNames.has('wheelchair_assistant_' + action), 'missing assistant tool: ' + action);
  }
  assert.equal(automaticTool('wheelchair_assistant_settings', 'auto'), true);
  assert.equal(automaticTool('wheelchair_assistant_setting', 'auto'), false);
  assert.equal(automaticTool('wheelchair_project_lead_memory_save', 'auto'), false);

  const journal = new Journal(makeTempSync('native-special-parity-'), identity);
  t.after(() => journal.close());
  const calls = [];
  t.mock.method(global, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push([url, body]);
    if (body.action === 'edit-stub' && body.expected_title === 'stale') {
      return Response.json({ error: 'this stub changed', conflict: true, title: 'Latest', context: 'Ctx' }, { status: 409 });
    }
    return Response.json({ ok: true });
  });
  const pl = create({ agentTools: 'project-lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } }, journal, new AbortController().signal);
  const asst = create({ agentTools: 'assistant', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } }, journal, new AbortController().signal);

  await pl('t', 'c1', 'wheelchair_project_lead_board_group', { op: 'create', name: 'Backend' });
  assert.deepEqual(calls.at(-1)[1], { action: 'board-group', op: 'create', name: 'Backend' });
  await assertToolFailure(pl('t', 'c1b', 'wheelchair_project_lead_board_group', { op: 'rename', name: 'X' }), 'refused', /board-group requires group/);

  await pl('t', 'c2', 'wheelchair_project_lead_board_move', { moves: [{ thread: 'abc123456789', group: null, lane: 'later' }] });
  assert.deepEqual(calls.at(-1)[1], { action: 'board-move', moves: [{ thread: 'abc123456789', group: null, lane: 'later' }] });

  await pl('t', 'c3', 'wheelchair_project_lead_memory_save', { payload: { request_id: 'r1', category: 'fact', text: 'Uses SQLite', source: { type: 'repo', path: 'README.md' } } });
  assert.equal(calls.at(-1)[1].action, 'memory-save');

  await pl('t', 'c4', 'wheelchair_project_lead_message', { thread: 'abc123456789', text: 'Here is the file', operation_key: 'op-1', attachment_refs: ['ref-1'] });
  assert.deepEqual(calls.at(-1)[1].attachment_refs, ['ref-1']);
  await assertToolFailure(pl('t', 'c4b', 'wheelchair_project_lead_message', { thread: 'abc123456789', text: 'Bad', attachment_refs: ['ref-1'] }), 'refused', /handoff requires both operation_key and non-empty attachment_refs/);

  const conflict = JSON.parse(await pl('t', 'c5', 'wheelchair_project_lead_edit_stub', { thread: 'abc123456789', title: 'New', context: '', expected_title: 'stale' }));
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.title, 'Latest');

  await asst('t', 'a1', 'wheelchair_assistant_settings', { include_history: true });
  assert.deepEqual(calls.at(-1)[1], { action: 'settings', include_history: true });
  await asst('t', 'a2', 'wheelchair_assistant_consult', { machine: 'hub', project: '/repo', text: 'Check status' });
  assert.deepEqual(calls.at(-1)[1], { action: 'consult', machine: 'hub', project: '/repo', text: 'Check status' });
  await assertToolFailure(asst('t', 'a2b', 'wheelchair_assistant_consult', { text: 'Missing target' }), 'refused', /consult requires thread or machine and project/);
});

test('special tool validation passes fixed reasons without reserving a call', async t => {
  const journal = new Journal(makeTempSync('native-special-refusal-'), identity);
  t.after(() => journal.close());
  const { create } = require('../lib/native/tools');
  const env = { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture' };
  const assistant = create({ agentTools: 'assistant', env }, journal, new AbortController().signal);
  const project = create({ agentTools: 'project-lead', env }, journal, new AbortController().signal);
  let requests = 0;
  t.mock.method(global, 'fetch', async () => { requests++; return Response.json({ ok: true }); });
  const cases = [
    [assistant, 'wheelchair_assistant_consult', { text: 'planted-value' }, 'consult requires thread or machine and project'],
    [project, 'wheelchair_project_lead_message', { thread: 'thread', text: 'planted-value', operation_key: 'op' }, 'handoff requires both operation_key and non-empty attachment_refs'],
    [project, 'wheelchair_project_lead_board_group', { op: 'rename', name: 'planted-value' }, 'board-group requires group'],
    [project, 'wheelchair_project_lead_board_group', { op: 'create' }, 'board-group requires name'],
    [project, 'wheelchair_project_lead_board_move', { moves: [] }, 'board-move requires non-empty moves array'],
  ];
  for (const [run, name, args, reason] of cases) {
    const result = JSON.parse(await run('turn', name, name, args));
    assert.deepEqual(result, { ok: false, status: 'refused', reason });
    assert.doesNotMatch(result.reason, /planted-value/);
  }
  assert.equal(requests, 0);
  assert.equal(journal.pending.some(event => event.type === 'tool_reserved'), false);
  t.mock.method(require('../lib/native/special'), 'request', () => { throw Error('unexpected planted-value'); });
  const unexpected = JSON.parse(await assistant('turn', 'unexpected', 'wheelchair_assistant_consult', { text: 'text' }));
  assert.deepEqual(unexpected, { ok: false, status: 'refused', reason: 'Invalid tool arguments.' });
});

test('native card, gallery recovery, lesson and comparison tools enforce card.js validation and role scope', async t => {
  const { available, create, automaticTool } = require('../lib/native/tools');
  const leadNames = new Set(available('lead').map(s => s.name));
  for (const name of ['wheelchair_command', 'wheelchair_sudo', 'wheelchair_private_secret', 'wheelchair_permit',
    'wheelchair_card', 'wheelchair_recover_mockups', 'wheelchair_restore_mockups', 'wheelchair_restore_baseline']) {
    assert.ok(leadNames.has(name), 'lead missing ' + name);
  }
  for (const role of ['worker', 'mapper', 'sub-lead']) {
    assert.ok(available(role).some(s => s.name === 'wheelchair_lesson'), role + ' missing wheelchair_lesson');
    assert.ok(!available(role).some(s => ['wheelchair_command', 'wheelchair_sudo', 'wheelchair_private_secret', 'wheelchair_card'].includes(s.name)));
  }
  assert.ok(!available('designer').some(s => s.name === 'wheelchair_lesson'));
  for (const name of ['wheelchair_comparison_status', 'wheelchair_intake_comparisons', 'wheelchair_publish_comparisons']) {
    assert.ok(available('build-lead').some(s => s.name === name), 'build-lead missing ' + name);
    assert.ok(!leadNames.has(name));
  }
  assert.equal(automaticTool('wheelchair_comparison_status', 'auto'), true);
  assert.equal(automaticTool('wheelchair_command', 'auto'), false);
  assert.equal(automaticTool('wheelchair_sudo', 'auto'), false);
  assert.equal(automaticTool('wheelchair_private_secret', 'auto'), false);

  const journal = new Journal(makeTempSync('native-cards-parity-'), identity);
  t.after(() => journal.close());
  const calls = [];
  t.mock.method(global, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (body.kind === 'needs' && body.title === 'Refuse me') {
      return Response.json({ error: 'needs refused by hub' }, { status: 422 });
    }
    return Response.json({ id: 'card-1', ok: true, head: body.head, lesson: 'L123456' });
  });
  const lead = create({ role: 'lead', agentTools: 'lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } }, journal, new AbortController().signal);
  const sub = create({ role: 'sub-lead', agentTools: 'build-lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } }, journal, new AbortController().signal);
  const worker = create({ role: 'worker', agentTools: 'worker', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } }, journal, new AbortController().signal);

  // command, sudo, private_secret, permit
  await lead('t', 'cmd1', 'wheelchair_command', { command: 'npm test', does: 'Run tests', why: 'Verify fix' });
  assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/cards');
  assert.equal(calls.at(-1).body.kind, 'command');
  assert.equal(calls.at(-1).body.command, 'npm test');

  await lead('t', 'sudo1', 'wheelchair_sudo', { command: 'apt-get update', does: 'Refresh package index', why: 'Install dependency' });
  assert.equal(calls.at(-1).body.kind, 'sudo');

  await lead('t', 'sec1', 'wheelchair_private_secret', { tool_id: 'stripe', revision: 'v1', why: 'Need API key for test' });
  assert.equal(calls.at(-1).body.kind, 'private_secret');
  await assertToolFailure(lead('t', 'sec-bad', 'wheelchair_private_secret', { tool_id: 'stripe', revision: 'v1', why: 'See https://evil.example' }), 'refused', /invalid or missing field: why/);

  await lead('t', 'perm1', 'wheelchair_permit', { pr_url: 'https://github.com/o/r/pull/1', why: 'Push review fixes' });
  assert.equal(calls.at(-1).body.kind, 'permit');

  // wheelchair_card: done, stub, retract, needs refusal, forged delivery_id rejection
  const sha = 'a'.repeat(40);
  const doneRes = JSON.parse(await lead('t', 'done1', 'wheelchair_card', {
    kind: 'done',
    payload: { title: 'Shipped', can_do: ['View images'], left_as_is: ['Old flow'], pr_url: 'https://github.com/o/r/pull/2', head: sha },
  }));
  assert.equal(doneRes.head, sha);
  assert.equal(calls.at(-1).body.kind, 'done');
  await assertToolFailure(lead('t', 'forged', 'wheelchair_card', { kind: 'title', payload: { title: 'Hi', delivery_id: 'forged' } }), 'refused', /Invalid title card/);
  const refused = JSON.parse(await lead('t', 'refuse1', 'wheelchair_card', { kind: 'needs', payload: { title: 'Refuse me', body: 'Details' } }));
  assert.deepEqual(refused, { ok: false, status: 'refused', reason: 'needs refused by hub' });

  // question with follow-up consent requires follow_up object
  const baseQ = { fits: 'Fits', question: 'Open follow-up?', leaning: 'a', why: 'Separate work',
    options: [{ id: 'a', label: 'Open it', consequence: 'Creates stub' }, { id: 'b', label: 'Leave it', consequence: 'No change' }] };
  await assertToolFailure(lead('t', 'q-bad', 'wheelchair_question', { ...baseQ, consent: { record: 'r', proof: 'p', actions: { a: 'follow-up', b: 'none' } } }), 'refused', /invalid question/);
  await lead('t', 'q-ok', 'wheelchair_question', {
    ...baseQ,
    consent: { record: 'r', proof: 'p', actions: { a: 'follow-up', b: 'none' } },
    follow_up: { option: 'a', open: { title: 'Follow-up', summary: 'Later work', depends_on_parent: false } },
  });
  assert.equal(calls.at(-1).body.follow_up.option, 'a');

  // Gallery recovery tools
  await lead('t', 'rec1', 'wheelchair_recover_mockups', { set: ['card-a', 'card-b'] });
  assert.deepEqual(calls.at(-1).body, { op: 'recover', set: ['card-a', 'card-b'] });
  await lead('t', 'res1', 'wheelchair_restore_mockups', { question_id: 'q-1' });
  assert.deepEqual(calls.at(-1).body, { op: 'restore-agreed', question_id: 'q-1' });
  await lead('t', 'base1', 'wheelchair_restore_baseline', { version_id: 'gv-1', group_id: 'g-1' });
  assert.deepEqual(calls.at(-1).body, { op: 'restore-baseline', version_id: 'gv-1', group_id: 'g-1' });

  // Worker lesson + sub-lead comparisons
  const lres = JSON.parse(await worker('t', 'les1', 'wheelchair_lesson', { action: 'add', for: 'worker', why: 'Avoid drift', text: 'Run targeted tests first.' }));
  assert.equal(lres.lesson, 'L123456');
  await sub('t', 'cmp1', 'wheelchair_comparison_status', { cohort_id: 'coh-1' });
  assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/comparisons/status');
  await sub('t', 'cmp2', 'wheelchair_intake_comparisons', { result_id: 'res-1', entries: [] });
  assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/comparisons/intake');
  await sub('t', 'cmp3', 'wheelchair_publish_comparisons', { checkpoint_id: 'cp-1', cohort_id: 'coh-1', reports: [{ result_id: 'res-1' }] });
  assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/comparisons/publish');
});

test('native wc.js parity tools cover git, board, package, private_tool, project_tools, screen, win and planning_supersede', async t => {
  const { available, create } = require('../lib/native/tools');
  const leadNames = new Set(available('planning-lead').map(s => s.name));
  for (const name of ['wheelchair_git', 'wheelchair_board', 'wheelchair_package', 'wheelchair_private_tool',
    'wheelchair_project_tools', 'wheelchair_screen', 'wheelchair_win', 'wheelchair_planning_supersede']) {
    assert.ok(leadNames.has(name), 'planning-lead missing ' + name);
  }
  const subNames = new Set(available('sub-lead').map(s => s.name));
  for (const name of ['wheelchair_project_tools', 'wheelchair_screen', 'wheelchair_win']) {
    assert.ok(subNames.has(name), 'sub-lead missing ' + name);
  }
  for (const name of ['wheelchair_git', 'wheelchair_board', 'wheelchair_package', 'wheelchair_private_tool']) {
    assert.ok(!subNames.has(name), 'sub-lead should not have ' + name);
  }
  for (const role of ['project-lead', 'assistant', 'worker', 'researcher', 'reviewer', 'verifier']) {
    assert.ok(!available(role).some(s => ['wheelchair_git', 'wheelchair_board', 'wheelchair_package', 'wheelchair_private_tool', 'wheelchair_screen', 'wheelchair_win'].includes(s.name)));
  }

  const journal = new Journal(makeTempSync('native-wc-parity-'), identity);
  t.after(() => journal.close());
  const calls = [];
  t.mock.method(global, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    if (url.endsWith('/v1/agent/git') && body.operation === 'push') {
      return Response.json({ error: 'permit card required' }, { status: 403 });
    }
    return Response.json({ ok: true });
  });
  const lead = create({ role: 'lead', agentTools: 'planning-lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } }, journal, new AbortController().signal);

  // git operations & validation
  await lead('t', 'g1', 'wheelchair_git', { operation: 'commit', paths: ['README.md'], message: 'Update docs' });
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/git', body: { operation: 'commit', args: [], paths: ['README.md'], message: 'Update docs' } });
  await assertToolFailure(lead('t', 'g-bad', 'wheelchair_git', { operation: 'commit', paths: ['../escape'], message: 'Bad' }), 'refused', /invalid commit paths/);
  const pushRefused = JSON.parse(await lead('t', 'g-push', 'wheelchair_git', { operation: 'push', args: ['origin', 'wc/t'] }));
  assert.deepEqual(pushRefused, { ok: false, status: 'refused', reason: 'permit card required' });

  // board
  await lead('t', 'b1', 'wheelchair_board', { action: 'groups' });
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/board', body: { action: 'groups' } });
  await lead('t', 'b2', 'wheelchair_board', { action: 'place', group: 'Infra' });
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/board', body: { action: 'place', group: 'Infra' } });
  await assertToolFailure(lead('t', 'b-bad', 'wheelchair_board', { action: 'place' }), 'refused', /requires group/);

  // package
  await lead('t', 'p1', 'wheelchair_package', { action: 'status' });
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/package', body: { action: 'status' } });
  await lead('t', 'p2', 'wheelchair_package', { action: 'open', item: 'item-1' });
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/package', body: { action: 'open', item: 'item-1' } });
  await lead('t', 'p3', 'wheelchair_package', { action: 'roadmap', roadmap: { items: [{ id: 'a' }] } });
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/package', body: { items: [{ id: 'a' }], action: 'roadmap' } });

  // private_tool
  await lead('t', 'pt1', 'wheelchair_private_tool', { action: 'list' });
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/private-tool', body: { action: 'list' } });
  await lead('t', 'pt2', 'wheelchair_private_tool', { action: 'call', tool_id: 'stripe', revision: 'v1', operation_id: 'charges', args: { limit: 1 } });
  assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/private-tool');
  assert.equal(calls.at(-1).body.operation_id, 'charges');
  await assertToolFailure(lead('t', 'pt-bad', 'wheelchair_private_tool', { action: 'call', tool_id: 'stripe' }), 'refused', /requires tool_id/);

  // project_tools, screen, win, planning_supersede
  await lead('t', 't1', 'wheelchair_project_tools', { action: 'list' });
  assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/tools');
  await lead('t', 't2', 'wheelchair_project_tools', { action: 'keys' });
  assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/tool-keys');
  await lead('t', 't3', 'wheelchair_project_tools', { action: 'run', name: 'deploy', input: { env: 'dev' } });
  assert.equal(calls.at(-1).url, 'http://localhost/v1/agent/tools/run');
  assert.equal(calls.at(-1).body.name, 'deploy');

  await lead('t', 's1', 'wheelchair_screen', { op: 'status' });
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/screen', body: { op: 'status', args: [] } });
  await lead('t', 'w1', 'wheelchair_win', { op: 'info' });
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/win', body: { op: 'info', args: [] } });
  await lead('t', 'ps1', 'wheelchair_planning_supersede', { id: 'wc-t-sub-lead' });
  assert.deepEqual(calls.at(-1), { url: 'http://localhost/v1/agent/session', body: { action: 'planning-supersede', id: 'wc-t-sub-lead' } });

  // MachineService.isAgentLive recognizes running native sessions without tmux
  const { root, config } = prepare('normal');
  const service = new MachineService({ stateDir: root });
  await service.nativeOwners.start(config);
  const handle = service.nativeOwners.owner(config);
  t.after(() => until(() => service.nativeOwners.stopThread(config.thread)));
  const session = {
    name: config.name, role: 'lead', thread_id: config.thread, cli: config.cli, account: config.account,
    status: 'ready', transport: 'native', session_instance: config.instance, pane_generation: config.generation,
  };
  service.sessions[config.name] = session;
  assert.equal(service.isAgentLive(session), true);
  assert.equal(service.liveNativeNames().has(config.name), true);
  await until(() => service.nativeOwners.stop(handle.launch));
  assert.equal(service.isAgentLive(session), false);
});

test('agy ACP runner classifies refusal streaks, reset, deny, interrupt, context gate, non-retried turns and replay', async t => {
  const lead = require('../lib/native/lead');
  const root = makeTempSync('native-agy-refusal-');
  const bin = path.join(root, 'agy');
  fs.writeFileSync(bin, `#!${process.execPath}
const send = packet => console.log(JSON.stringify(packet));
const pending = new Map();
let reqId = 100;
let activePrompt = null;
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return send({ id: msg.id, result: { protocolVersion: 1 } });
  if (msg.method === 'session/new') return send({ id: msg.id, result: { sessionId: 'agy-room' } });
  if (msg.method === 'session/cancel' && activePrompt) {
    const p = activePrompt;
    activePrompt = null;
    send({ id: p.id, result: { stopReason: 'end_turn' } });
    return;
  }
  if (msg.id != null && pending.has(msg.id)) {
    const entry = pending.get(msg.id);
    pending.delete(msg.id);
    if (entry.finishAfterAnswer) {
      activePrompt = null;
      send({ id: entry.promptId, result: { stopReason: 'end_turn' } });
    }
    return;
  }
  if (msg.method !== 'session/prompt') return;
  const text = msg.params.prompt[0].text;
  activePrompt = { id: msg.id, text };
  send({ method: 'session/update', params: { sessionId: 'agy-room', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'working' } } } });
  if (text.includes('MODE:refuse') || text.includes('Read private handoff')) {
    const pid = ++reqId;
    pending.set(pid, { promptId: msg.id, finishAfterAnswer: true });
    send({ id: pid, method: 'session/request_permission', params: { sessionId: 'agy-room', toolCall: { name: 'run_command', args: { command: 'echo secret' } }, options: [{ kind: 'allow_once', optionId: 'allow' }, { kind: 'reject_once', optionId: 'deny' }] } });
    return;
  }
  if (text.includes('MODE:interrupt')) {
    const pid = ++reqId;
    pending.set(pid, { promptId: msg.id, finishAfterAnswer: false });
    send({ id: pid, method: 'session/request_permission', params: { sessionId: 'agy-room', toolCall: { name: 'run_command' }, options: [{ kind: 'allow_once', optionId: 'allow' }] } });
    return;
  }
  if (text.includes('MODE:deny')) {
    const args = { Arguments: { to: 'wc-a', text: 'hi', asks: false }, ServerName: 'wheelchair', ToolName: 'wheelchair_message' };
    const toolCall = { toolCallId: 'call-' + msg.id, name: 'call_mcp_tool', args, rawInput: args };
    send({ method: 'session/update', params: { sessionId: 'agy-room', update: { ...toolCall, sessionUpdate: 'tool_call' } } });
    const pid = ++reqId;
    pending.set(pid, { promptId: msg.id, finishAfterAnswer: true });
    send({ id: pid, method: 'session/request_permission', params: { sessionId: 'agy-room', toolCall, options: [{ kind: 'allow_once', optionId: 'once' }] } });
    return;
  }
  activePrompt = null;
  send({ id: msg.id, result: { stopReason: 'end_turn' } });
});
`, { mode: 0o700 });

  async function spawnAgy(name, extra = {}) {
    const ownersDir = path.join(root, 'owners-' + name);
    fs.mkdirSync(ownersDir, { recursive: true });
    const cfg = {
      version: 1, name, instance: 'inst-' + name, generation: 1,
      thread: 'thr-agy', role: extra.role || 'lead', cli: 'agy', executable: bin,
      account: 'default-gemini', versionString: '1.6.2', sandbox: 'read-only',
      cwd: root, env: { PATH: process.env.PATH }, permissionMode: extra.permissionMode || 'bypass',
      agentTools: extra.agentTools || 'messaging', ...extra,
    };
    const handle = launch(ownersDir, cfg);
    t.after(async () => {
      try { await call(handle, { op: 'stop' }); } catch {}
    });
    await until(async () => call(handle, { op: 'inspect' }).then(s => s.work === 'idle').catch(() => false));
    const owners = { command: (l, c) => call(handle, c), saved: () => ({ process: 'running' }) };
    return { handle, owners };
  }

  // 1. Two recoverable refusals, non-retried turns don't touch streak, third fails, clean turn resets, deny + interrupt + reconnect/replay
  {
    const { handle, owners } = await spawnAgy('wc-agy-streak', { agentTools: 'messaging', permissionMode: 'auto' });
    async function runPrompt(id, text, extra = {}) {
      await call(handle, { op: 'submit', id, text, ...extra });
      await until(async () => (await call(handle, { op: 'inspect' })).work === 'settled');
      const rec = await lead.receipt(owners, handle, id);
      const turn = await call(handle, { op: 'turn', turn: rec.turn_id });
      return { rec, turn, comp: lead.completion(handle, turn) };
    }
    const r1 = await runPrompt('p1', 'MODE:refuse');
    assert.equal(r1.turn.status, 'completed');
    assert.deepEqual(r1.turn.refusal, { tool: 'run_command', declined: false, outcome: 'recoverable', attempt: 1 });
    assert.equal(r1.comp.type, 'turn-ended');
    assert.equal(r1.comp.native_refusal.outcome, 'recoverable');
    assert.equal(r1.comp.native_refusal.attempt, 1);
    assert.ok(r1.comp.native_refusal.tools.includes('wheelchair_message'));
    assert.equal(r1.rec.completion.native_refusal.attempt, 1);

    const r2 = await runPrompt('p2', 'MODE:refuse');
    assert.equal(r2.turn.status, 'completed');
    assert.equal(r2.turn.refusal.attempt, 2);

    const rf = await runPrompt('pf', 'MODE:refuse', { follow: 'read-only' });
    assert.equal(rf.turn.status, 'failed');
    assert.equal(rf.turn.refusal.outcome, 'not_retried');
    assert.match(rf.comp.error, /Antigravity ended the turn after refusing run_command\. This kind of turn is not retried automatically/);
    assert.equal(rf.rec.completion.error, rf.comp.error);

    const ri = await runPrompt('pi', 'MODE:refuse', { initialize: true });
    assert.equal(ri.turn.status, 'failed');
    assert.equal(ri.turn.refusal.outcome, 'not_retried');
    assert.match(ri.comp.error, /not retried automatically/);

    const r3 = await runPrompt('p3', 'MODE:refuse');
    assert.equal(r3.turn.status, 'failed');
    assert.deepEqual(r3.turn.refusal, { tool: 'run_command', declined: false, outcome: 'limit_reached', attempt: 3 });
    assert.equal(r3.comp.type, 'turn-failed');
    assert.match(r3.comp.error, /Antigravity ended the turn after refusing run_command\. The automatic retry limit was reached/);
    assert.equal(r3.rec.completion.error, r3.comp.error);

    const clean = await runPrompt('p4', 'MODE:clean');
    assert.equal(clean.turn.status, 'completed');
    assert.equal(clean.turn.refusal, undefined);

    await call(handle, { op: 'submit', id: 'p5', text: 'MODE:deny' });
    const blocked = await until(async () => {
      const state = await call(handle, { op: 'inspect' });
      return state.work === 'blocked' && state;
    });
    await call(handle, { op: 'answer', id: 'ans-deny', turn: blocked.turn, permission: blocked.permissions[0], decision: 'deny' });
    await until(async () => (await call(handle, { op: 'inspect' })).work === 'settled');
    const r5rec = await lead.receipt(owners, handle, 'p5');
    assert.equal(r5rec.completion.type, 'turn-ended');
    assert.deepEqual(r5rec.completion.native_refusal, {
      tool: 'wheelchair_message', declined: true, outcome: 'recoverable', attempt: 1, tools: handle.agyTools,
    });

    await call(handle, { op: 'submit', id: 'p6', text: 'MODE:interrupt' });
    const active = await until(async () => {
      const state = await call(handle, { op: 'inspect' });
      return state.work === 'active' && state.turn && state;
    });
    await delay(40);
    await call(handle, { op: 'interrupt', id: 'stop-1', turn: active.turn });
    await until(async () => (await call(handle, { op: 'inspect' })).work === 'settled');
    const r6rec = await lead.receipt(owners, handle, 'p6');
    assert.equal(r6rec.completion.type, 'turn-ended');
    assert.equal(r6rec.completion.interrupted, true);
    assert.equal(r6rec.completion.native_refusal, undefined);

    const r7 = await runPrompt('p7', 'MODE:refuse');
    assert.equal(r7.turn.refusal.attempt, 1);

    const reconnected = reconnect(path.join(root, 'owners-wc-agy-streak'), handle.launch);
    const replayed = await call(reconnected, { op: 'replay', after: 0 });
    const settledRows = replayed.events.filter(e => e.type === 'settled');
    assert.equal(settledRows.find(e => e.turn === r3.turn.turn).refusal.outcome, 'limit_reached');
    assert.equal(settledRows.find(e => e.turn === r7.turn.turn).refusal.attempt, 1);
  }

  // 2. Fresh launch starts at 0, saveReport skips missingReport during recovery, comparison verifier fails at once
  {
    const { handle, owners } = await spawnAgy('wc-agy-reviewer', { role: 'reviewer', agentTools: 'reviewer',
      commandAccess: 'full', ownAccess: 'full', coordinatorShell: true });
    await call(handle, { op: 'submit', id: 'rev1', text: 'MODE:refuse' });
    await until(async () => (await call(handle, { op: 'inspect' })).work === 'settled');
    const rec = await lead.receipt(owners, handle, 'rev1');
    assert.equal(rec.completion.type, 'turn-ended');
    assert.equal(rec.completion.native_refusal.outcome, 'recoverable');
    assert.equal(rec.completion.native_refusal.attempt, 1);
    assert.equal(rec.completion.error, undefined);
    assert.equal(rec.completion.native_refusal.tool, 'run_command');
    assert.deepEqual(rec.completion.native_refusal.tools.filter(name => !name.startsWith('wheelchair_')),
      ['read_file', 'write_file', 'edit_file', 'search_web', 'invoke_subagent']);
    assert.ok(rec.completion.native_refusal.tools.includes('wheelchair_shell'));
    assert.ok(!rec.completion.native_refusal.tools.includes('run_command'));

    const cmp = await spawnAgy('wc-agy-verifier', { role: 'verifier', agentTools: 'verifier', buildBinding: 'bind-1' });
    await call(cmp.handle, { op: 'submit', id: 'ver1', text: 'MODE:refuse' });
    await until(async () => (await call(cmp.handle, { op: 'inspect' })).work === 'settled');
    const vrec = await lead.receipt(cmp.owners, cmp.handle, 'ver1');
    assert.equal(vrec.completion.type, 'turn-failed');
    assert.equal(vrec.completion.native_refusal.outcome, 'not_retried');
    assert.equal(vrec.completion.native_refusal.comparison_verifier, true);
    assert.match(vrec.completion.error, /not retried automatically/);
  }

  // 3. Unconfirmed private handoff + refusal keeps handoff gate closed and names the refusal
  {
    const { handle, owners } = await spawnAgy('wc-agy-ctx', { agentTools: 'messaging' });
    const large = 'MODE:refuse ' + 'x'.repeat(20000);
    await call(handle, { op: 'submit', id: 'ctx1', text: large, context: true, initialize: true });
    await until(async () => (await call(handle, { op: 'inspect' })).work === 'settled');
    const rec = await lead.receipt(owners, handle, 'ctx1');
    assert.equal(rec.completion.type, 'turn-failed');
    assert.equal(rec.completion.native_context_failed, true);
    assert.equal(rec.completion.native_refusal.outcome, 'context');
    assert.match(rec.completion.error, /after refusing run_command before confirming the handoff/);
    await assert.rejects(call(handle, { op: 'submit', id: 'ctx2', text: 'MODE:clean' }), /context acknowledgement pending/);
  }
});

test('agy first-prompt steering names only admitted profile tools for immediate and delayed starts while Kimi is unchanged', async t => {
  const root = makeTempSync('native-agy-steer-');
  const fakeAcp = path.join(root, 'fake-acp');
  fs.writeFileSync(fakeAcp, `#!${process.execPath}
const fs = require('node:fs');
const send = packet => console.log(JSON.stringify(packet));
let client;
require('node:readline').createInterface({ input: process.stdin }).on('line', async line => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return send({ id: msg.id, result: { protocolVersion: 1 } });
  if (msg.method === 'session/new') {
    if (msg.params.mcpServers?.[0]) {
      const [mod, cfg] = msg.params.mcpServers[0].args;
      client = require(mod).connect(cfg);
    }
    return send({ id: msg.id, result: { sessionId: 's1' } });
  }
  if (msg.method !== 'session/prompt') return;
  try {
    let body = msg.params.prompt[0].text;
    const m = body.match(/private handoff ([a-f0-9-]+)/);
    if (m && client) {
      body = '';
      for (let page = 0; ; page++) {
        const r = await client.execute('wheelchair_read_context', { id: m[1], page });
        const part = JSON.parse(r.content[0].text);
        body += part.text;
        if (part.final) break;
      }
      await client.execute('wheelchair_ack_context', { id: m[1], marker: body.trim().split(' ').at(-1) });
    }
    fs.writeFileSync(process.env.PROMPT_LOG, body);
    send({ method: 'session/update', params: { sessionId: 's1', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ok' } } } });
    send({ id: msg.id, result: { stopReason: 'end_turn' } });
  } catch (err) {
    fs.writeFileSync(process.env.PROMPT_LOG + '.err', String(err?.stack || err));
  }
});
`, { mode: 0o700 });

  const lead = require('../lib/native/lead');
  async function capturePrompt(cli, version, { role, agentTools, coordinatorShell = false, idleStart = false, planning = false, legacy = false }) {
    const dir = makeTempSync('native-steer-case-');
    const logFile = path.join(dir, 'prompt.txt');
    const service = new MachineService({
      stateDir: dir,
      nativePilotProject: dir,
      nativePilotBuilds: coordinatorShell,
      nativeShellProjects: coordinatorShell ? [dir] : [],
      nativePilotProviders: [cli],
    });
    const adapter = { ...require('../../connectors').machine(cli), resolveCli: () => fakeAcp };
    service.cliStatus = () => ({ version });
    service.launchEnv = () => [['WHEELCHAIR_MACHINE_ORIGIN', 'http://127.0.0.1:1'], ['PROMPT_LOG', logFile]];
    const session = {
      name: 'wc-steer-' + role, role, cli, account: 'acct', thread_id: 'abcdef123456', token: 'tok',
      worktree: dir, branch: 'wc/abcdef123456', permission_mode: 'bypass',
      session_instance: 'i-' + role, pane_generation: 1,
      ...(planning ? { input_commit: 'a'.repeat(40) } : {}),
      ...(idleStart ? { idle_start: true, restart_attempt: 'r1' } : {}),
    };
    const input = {
      role, brief: 'do task', project_dir: dir,
      ...(planning ? { attempt_id: 'plan-1' } : {}),
      ...(idleStart ? { idle_start: true } : {}),
    };
    const promptPath = path.join(dir, 'prompts', session.name + '.md');
    fs.mkdirSync(path.dirname(promptPath), { recursive: true });
    fs.writeFileSync(promptPath, 'Role instructions.');
    t.after(() => until(() => service.nativeOwners.stopThread(session.thread_id)));
    await lead.start(service, session, input, adapter, promptPath, 'Role instructions.', agentTools);
    const handle = service.nativeOwners.owners.get(session.name);
    if (idleStart) {
      if (legacy) delete handle.sessionInstructions;
      await service.succession(session.name, { action: 'activate', attempt_id: 'r1', thread_id: session.thread_id });
      const status = await lead.status(service.nativeOwners, handle);
      await lead.submit(service.nativeOwners, handle, { ...status, id: 'init-1', text: 'do task', intent: 'ordinary', kind: 'initialize' });
    }
    await until(async () => fs.existsSync(logFile));
    const prompt = fs.readFileSync(logFile, 'utf8');
    if (coordinatorShell && !legacy) {
      assert.equal(handle.commandAccess, 'full');
      assert.equal(handle.coordinatorShell, true);
      assert.ok(prompt.includes(handle.sessionInstructions));
      assert.deepEqual(handle.agyTools.filter(name => !name.startsWith('wheelchair_')),
        ['read_file', 'write_file', 'edit_file', 'search_web', 'invoke_subagent']);
      assert.ok(!handle.agyTools.includes('run_command'));
    }
    return prompt;
  }

  const planningPrompt = await capturePrompt('agy', '1.6.2', { role: 'sub-lead', agentTools: 'planning', planning: true });
  assert.match(planningPrompt, /Antigravity built-in shell/);
  assert.match(planningPrompt, /wheelchair_snapshot/);
  assert.match(planningPrompt, /wheelchair_planning_result/);
  assert.doesNotMatch(planningPrompt, /wheelchair_shell/);
  assert.doesNotMatch(planningPrompt, /wheelchair_edit/);

  const leadNoShell = await capturePrompt('agy', '1.6.2', { role: 'lead', agentTools: 'lead', coordinatorShell: false });
  assert.match(leadNoShell, /Antigravity built-in shell/);
  assert.doesNotMatch(leadNoShell, /wheelchair_shell/);

  const leadShell = await capturePrompt('agy', '1.6.2', { role: 'lead', agentTools: 'lead', coordinatorShell: true });
  assert.match(leadShell, /Commands and tools in this session/);
  assert.match(leadShell, /wc\.js tool list.*wc\.js tool run.*wheelchair_shell_wait/);
  assert.doesNotMatch(leadShell, /Antigravity built-in shell|wheelchair_document/);

  const delayedLead = await capturePrompt('agy', '1.6.2', { role: 'lead', agentTools: 'lead', coordinatorShell: true, idleStart: true });
  const section = text => text.split('Commands and tools in this session')[1].replace(/native-steer-case-[^\s.]+/g, 'checkout')
    .split('Wheelchair handoff marker')[0].trim();
  assert.equal(section(delayedLead), section(leadShell));
  const legacyLead = await capturePrompt('agy', '1.6.2', { role: 'lead', agentTools: 'lead', coordinatorShell: true, idleStart: true, legacy: true });
  assert.match(legacyLead, /Antigravity built-in shell/);
  assert.match(legacyLead, /wheelchair_shell and wheelchair_shell_wait/);
  assert.doesNotMatch(legacyLead, /Commands and tools in this session/);

  const { available } = require('../lib/native/tools');
  const sandboxWorker = lead.agyToolSteering(available('sandbox-worker').map(tool => tool.name));
  assert.match(sandboxWorker, /wheelchair_edit/);
  assert.match(sandboxWorker, /wheelchair_check/);
  assert.match(sandboxWorker, /wheelchair_build_result/);
  assert.doesNotMatch(sandboxWorker, /wheelchair_shell/);

  const sandboxVerifier = lead.agyToolSteering(available('sandbox-verifier').map(tool => tool.name));
  assert.match(sandboxVerifier, /wheelchair_check/);
  assert.doesNotMatch(sandboxVerifier, /wheelchair_edit|wheelchair_shell/);

  const kimiPrompt = await capturePrompt('kimi', '2.10.1', { role: 'lead', agentTools: 'lead', coordinatorShell: false });
  assert.match(kimiPrompt, /Kimi Code built-in shell/);
  assert.doesNotMatch(kimiPrompt, /Antigravity/);
});

test('protocol marks zero-output completed turns with emptyOutput and completion surfaces native_empty_output, native_missing_report, and Kimi refusal label', () => {
  const { Runtime } = require('../lib/native/protocol');
  const { Journal } = require('../lib/native/journal');
  const lead = require('../lib/native/lead');
  const dir = makeTempSync('native-empty-proto-');
  const launch = { version: 1, name: 'wc-empty-1', instance: 'inst-e', generation: 1 };
  const journal = new Journal(dir, launch);
  const adapter = { capabilities: ['submit'], versionString: '1.0', encode: c => c };
  const runtime = new Runtime(journal, adapter, () => {});
  runtime.observe({ type: 'ready', conversation: 'conv-e' });

  // 1. Completed turn with no message emits emptyOutput: true
  runtime.command({ op: 'submit', id: 's-empty', text: 'hi' });
  runtime.observe({ type: 'started', turn: 't-empty' });
  runtime.observe({ type: 'receipt', submit: 's-empty', turn: 't-empty', outcome: 'accepted' });
  runtime.observe({ type: 'settled', turn: 't-empty', status: 'completed' });
  const emptyRow = runtime.command({ op: 'turn', turn: 't-empty' });
  assert.equal(emptyRow.emptyOutput, true);
  const handle = { launch, thread: 'th-e', account: 'acct', cli: 'kimi' };
  const emptyComp = lead.completion(handle, emptyRow);
  assert.equal(emptyComp.type, 'turn-ended');
  assert.equal(emptyComp.native_empty_output, true);

  // 2. Completed turn with non-empty message does not emit emptyOutput
  runtime.command({ op: 'submit', id: 's-ok', text: 'hi2' });
  runtime.observe({ type: 'started', turn: 't-ok' });
  runtime.observe({ type: 'receipt', submit: 's-ok', turn: 't-ok', outcome: 'accepted' });
  runtime.observe({ type: 'message', turn: 't-ok', item: 'm-1', digest: require('node:crypto').createHash('sha256').update('hello').digest('hex') });
  runtime.observe({ type: 'settled', turn: 't-ok', status: 'completed' });
  const okRow = runtime.command({ op: 'turn', turn: 't-ok' });
  assert.equal(okRow.emptyOutput, undefined);
  assert.equal(lead.completion(handle, okRow).native_empty_output, undefined);

  // 3. missingReport surfaces native_missing_report and Kimi refusal uses Kimi Code display name
  const missComp = lead.completion(handle, { seq: 99, turn: 't-miss', status: 'failed', missingReport: true, at: new Date().toISOString() });
  assert.equal(missComp.type, 'turn-failed');
  assert.equal(missComp.native_missing_report, true);
  assert.match(missComp.error, /No verified final answer/);
  const kimiRefusal = lead.completion(handle, {
    seq: 100, turn: 't-ref', status: 'failed', at: new Date().toISOString(),
    refusal: { tool: 'run_command', declined: false, outcome: 'limit_reached', attempt: 3 },
  });
  assert.match(kimiRefusal.error, /^Kimi Code ended the turn after refusing run_command/);
});

test('standalone lead-started non-Codex verifier receives sandbox-verifier and wheelchair_check when sandbox is configured', async t => {
  if (process.platform !== 'linux') return;
  const bwrap = fs.existsSync('/home/collin/.local/lib/wheelchair/bubblewrap-0.12.0/bwrap')
    ? '/home/collin/.local/lib/wheelchair/bubblewrap-0.12.0/bwrap'
    : fs.existsSync('/usr/bin/bwrap') ? '/usr/bin/bwrap' : null;
  if (!bwrap) return;
  const root = makeTempSync('native-standalone-ver-');
  const repo = path.join(root, 'repo');
  const wt = path.join(root, 'wt');
  const stateDir = path.join(root, 'state');
  fs.mkdirSync(repo, { recursive: true });
  fs.mkdirSync(stateDir, { recursive: true });
  const git = (cwd, ...args) => require('node:child_process').execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  git(repo, 'init', '-b', 'main');
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'hello.txt'), 'world\n');
  git(repo, 'add', 'hello.txt');
  git(repo, 'commit', '-m', 'init');
  const head = git(repo, 'rev-parse', 'HEAD');
  git(repo, 'worktree', 'add', '--detach', wt, head);

  const fakeAcp = path.join(root, 'fake-acp');
  const promptLog = path.join(root, 'prompt.txt');
  fs.writeFileSync(fakeAcp, `#!${process.execPath}
const fs = require('node:fs');
const send = packet => console.log(JSON.stringify(packet));
let client;
require('node:readline').createInterface({ input: process.stdin }).on('line', async line => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return send({ id: msg.id, result: { protocolVersion: 1 } });
  if (msg.method === 'session/new') {
    const [mod, cfg] = msg.params.mcpServers[0].args;
    client = require(mod).connect(cfg);
    return send({ id: msg.id, result: { sessionId: 's-sv' } });
  }
  if (msg.method !== 'session/prompt') return;
  fs.writeFileSync(${JSON.stringify(promptLog)}, msg.params.prompt[0].text);
  send({ method: 'session/update', params: { sessionId: 's-sv', update: { sessionUpdate: 'tool_call', toolCallId: 'tc1' } } });
  const check = await client.execute('wheelchair_check', { command: 'cat hello.txt' });
  const out = JSON.parse(check.content[0].text);
  send({ method: 'session/update', params: { sessionId: 's-sv', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'VERDICT: PASS ' + out.output.trim() } } } });
  send({ id: msg.id, result: { stopReason: 'end_turn' } });
});
`, { mode: 0o700 });

  const lead = require('../lib/native/lead');
  const service = new MachineService({
    stateDir,
    nativePilotProject: repo,
    nativePilotChildren: true,
    nativePilotBuilds: true,
    nativePilotProviders: ['agy'],
    nativePilotSandbox: bwrap,
  });
  const adapter = { ...require('../../connectors').machine('agy'), resolveCli: () => fakeAcp };
  service.cliStatus = () => ({ version: '1.6.2' });
  service.launchEnv = () => [['WHEELCHAIR_MACHINE_ORIGIN', 'http://127.0.0.1:1']];
  const session = {
    name: 'wc-sv-verifier', role: 'verifier', cli: 'agy', account: 'default-gemini', thread_id: 'sv', token: 'tok',
    worktree: wt, created_worktree: true, branch: 'wc/sv', permission_mode: 'bypass',
    session_instance: 'i-sv', pane_generation: 1,
  };
  const promptPath = path.join(stateDir, 'prompts', session.name + '.md');
  fs.mkdirSync(path.dirname(promptPath), { recursive: true });
  fs.writeFileSync(promptPath, 'Verify the worktree.');
  t.after(() => until(() => service.nativeOwners.stopThread('sv')));
  await lead.start(service, session, { role: 'verifier', brief: 'check hello.txt', project_dir: repo }, adapter, promptPath, 'Verify the worktree.', 'verifier');
  const handle = service.nativeOwners.owners.get(session.name);
  assert.ok(handle.agyTools.includes('wheelchair_check'));
  await until(async () => (await call(handle, { op: 'inspect' })).work === 'settled');
  const rec = await lead.receipt(service.nativeOwners, handle, 'role-i-sv');
  assert.equal(rec.completion.type, 'turn-ended');
  assert.equal(rec.completion['last-assistant-message'], 'VERDICT: PASS world');
  assert.match(fs.readFileSync(promptLog, 'utf8'), /wheelchair_check/);
});


test('steer acceptance is returned once after journaling and never after settlement', t => {
  const journal = new Journal(makeTempSync('native-steer-receipt-'), identity);
  t.after(() => journal.close());
  const runtime = new Runtime(journal, { capabilities: ['steer'], encode: x => x }, () => {});
  runtime.observe({ type: 'ready', conversation: 'fixture' });
  runtime.observe({ type: 'started', turn: 'turn-one' });
  runtime.command({ op: 'steer', id: 'first', turn: 'turn-one', text: 'hello' });
  const event = { type: 'receipt', submit: 'first', turn: 'turn-one', outcome: 'accepted' };
  assert.deepEqual(runtime.observe(event), { accepted: 'steer', turn: 'turn-one' });
  assert.equal(journal.receipts.get('first').outcome, 'accepted');
  assert.equal(runtime.observe(event), undefined);
  runtime.command({ op: 'steer', id: 'late', turn: 'turn-one', text: 'later' });
  runtime.observe({ type: 'settled', turn: 'turn-one', status: 'completed' });
  assert.equal(runtime.observe({ ...event, submit: 'late' }), undefined);
  assert.equal(journal.receipts.get('late').outcome, 'accepted');
});

test('reply-due follows disposition text, call start order, turn boundaries and the nudge limit', async t => {
  const journal = new Journal(makeTempSync('native-reply-due-'), identity);
  t.after(() => journal.close());
  let release;
  t.mock.method(global, 'fetch', async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.action === 'history') await new Promise(resolve => { release = resolve; });
    return Response.json(body.kind === 'disposition' ? { ok: true } : { sessions: [], events: [] });
  });
  const create = require('../lib/native/tools').create;
  const run = create({ agentTools: 'lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } }, journal, new AbortController().signal, null, null, true);
  const record = { id: 'request', proof: 'private-proof', outcome: 'answered', reply: 'the answer' };
  let id = 0;
  const disposition = turn => run(turn, 'd' + ++id, 'wheelchair_disposition', record);
  const list = turn => run(turn, 'l' + ++id, 'wheelchair_session_list', {});
  const has = value => (value.match(/\[wc:reply-due\]/g) || []).length;
  const inFlight = run('t1', 'history', 'wheelchair_session_history', {});
  await disposition('t1');
  release();
  assert.equal(has(await inFlight), 0);
  for (let n = 0; n < 3; n++) assert.equal(has(await list('t1')), 1);
  assert.equal(has(await list('t1')), 0);
  run.text('t2', 'Already wrote the\n  answer here.');
  await disposition('t2');
  assert.equal(has(await list('t2')), 0);
  await disposition('t3');
  run.text('t3', 'Here is the answer.');
  assert.equal(has(await list('t3')), 0);
  await disposition('t4');
  run.settled('t4');
  assert.equal(has(await list('t5')), 0);
  run.steered('t6');
  for (let n = 0; n < 3; n++) assert.equal(has(await list('t6')), 1);
  assert.equal(has(await list('t6')), 0);
  run.steered('t7');
  run.text('t7', 'Answer');
  assert.equal(has(await list('t7')), 0);
  for (const [turn, blank] of [['t8', '\n\n'], ['t9', '   ']]) {
    run.steered(turn);
    run.text(turn, blank);
    assert.equal(has(await list(turn)), 1);
  }
  const inactive = create({ agentTools: 'lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok' } }, journal, new AbortController().signal, null, null, false);
  inactive.steered('off');
  await inactive('off', 'off-d', 'wheelchair_disposition', record);
  assert.equal(has(await inactive('off', 'off-l', 'wheelchair_session_list', {})), 0);
});

test('text-reporting adapter signals one reminder for an accepted steer and none for a late receipt', async t => {
  const journal = new Journal(makeTempSync('native-reply-steer-'), identity);
  t.after(() => journal.close());
  t.mock.method(global, 'fetch', async () => Response.json({ sessions: [] }));
  const tool = require('../lib/native/tools').create({ agentTools: 'lead', env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'tok',
  } }, journal, new AbortController().signal, null, null, true);
  const adapter = { reportsText: true, capabilities: ['steer'], encode: value => value,
    receive(frame, send, emit, agentTool) {
      if (frame.text !== undefined) agentTool.text(frame.turn, frame.text);
      else emit(frame);
    } };
  const runtime = new Runtime(journal, adapter, () => {});
  const observe = event => {
    const result = runtime.observe(event);
    if (result?.accepted === 'steer') tool.steered(result.turn);
    if (event.type === 'settled') tool.settled(event.turn);
    return result;
  };
  const receive = frame => adapter.receive(frame, () => {}, observe, tool);
  receive({ type: 'ready', conversation: 'fixture' });
  receive({ type: 'started', turn: 'turn' });
  runtime.command({ op: 'steer', id: 'steer', turn: 'turn', text: 'hello' });
  const accepted = { type: 'receipt', submit: 'steer', turn: 'turn', outcome: 'accepted' };
  receive(accepted);
  receive(accepted);
  const list = id => tool('turn', id, 'wheelchair_session_list', {});
  assert.equal((await list('one')).match(/\[wc:reply-due\]/g).length, 1);
  assert.equal((await list('two')).match(/\[wc:reply-due\]/g).length, 1);
  receive({ turn: 'turn', text: 'Here is the answer' });
  assert.doesNotMatch(await list('three'), /\[wc:reply-due\]/);
  runtime.command({ op: 'steer', id: 'late', turn: 'turn', text: 'later' });
  receive({ type: 'settled', turn: 'turn', status: 'completed' });
  receive({ ...accepted, submit: 'late' });
  assert.doesNotMatch(await tool('next', 'four', 'wheelchair_session_list', {}), /\[wc:reply-due\]/);
});

test('reply-due bounds text by bytes and preserves structured tool results', () => {
  const due = require('../lib/native/reply-due').create(true);
  due.text('turn', 'old answer' + 'é'.repeat(40000));
  const start = due.start('turn');
  due.answered('turn', start.state, 'old answer');
  due.steered('turn');
  const reminders = due.start('turn').reminders;
  assert.equal(reminders.length, 2);
  const original = { content: [{ type: 'image', data: 'fixture' }] };
  const value = due.append(original, reminders);
  assert.equal(value.content.length, 3);
  assert.equal(original.content.length, 1);
  assert.equal(value.content[1].type, 'text');
  due.settled('turn');
  due.answered('turn', start.state, 'late answer');
  assert.equal(due.start('turn').reminders.length, 0);
});

test('a condensed reply answers the steer before it and not a later one', () => {
  const due = require('../lib/native/reply-due').create(true);
  due.steered('turn');
  due.text('turn', 'Shortened answer', true);
  const current = due.start('turn');
  assert.equal(current.reminders.length, 0);
  due.answered('turn', current.state, 'The words as first written');
  assert.equal(due.start('turn').reminders.length, 0);
  due.steered('turn');
  assert.equal(due.start('turn').reminders.length, 1);
  due.answered('turn', current.state, 'Only recorded');
  assert.equal(due.start('turn').reminders.length, 2);
});

test('parallel large dynamic tool replies queue across stdin backpressure instead of faulting the runner', async t => {
  const http = require('node:http');
  const root = makeTempSync('native-stdin-backpressure-');
  const crypto = require('node:crypto');
  const payloads = { '/fixture/img-1.png': Buffer.alloc(220 * 1024, 0x41), '/fixture/img-2.png': Buffer.alloc(260 * 1024, 0x42) };
  const log = path.join(root, 'sends');
  const release = path.join(root, 'release');
  const received = path.join(root, 'received');
  const preload = path.join(root, 'preload.js');
  // Queued replies never reach stdin.write, and the forked runner has an empty environment.
  fs.writeFileSync(preload, `
const cp = require('node:child_process');
const spawn = cp.spawn;
let stdin;
cp.spawn = (...args) => { const child = spawn(...args); stdin = child.stdin; return child; };
const connectors = require(${JSON.stringify(path.resolve(__dirname, '../../connectors'))});
const machine = connectors.machine;
connectors.machine = cli => {
  const original = machine(cli);
  if (cli !== 'codex') return original;
  return { ...original, native: Object.assign((...args) => {
    const adapter = original.native(...args);
    const receive = adapter.receive;
    adapter.receive = (frame, send, ...rest) => receive(frame, packet => {
      let threw = true;
      try { const result = send(packet); threw = false; return result; }
      finally { if (packet.id === 101 || packet.id === 102) require('node:fs').appendFileSync(${JSON.stringify(log)}, JSON.stringify({ id: packet.id, drain: stdin.writableNeedDrain, threw }) + '\\n'); }
    }, ...rest);
    return adapter;
  }, original.native) };
};`);
  const cp = require('node:child_process');
  const fork = cp.fork;
  const runnerPath = require.resolve('../lib/native/runner');
  const ownersPath = require.resolve('../lib/native/owners');
  const oldRunner = require.cache[runnerPath], oldOwners = require.cache[ownersPath];
  let NativeOwners;
  try {
    cp.fork = (file, args, options) => fork(file, args, { ...options, execArgv: ['--require', preload] });
    delete require.cache[runnerPath];
    delete require.cache[ownersPath];
    ({ NativeOwners } = require('../lib/native/owners'));
  } finally {
    cp.fork = fork;
    if (oldRunner) require.cache[runnerPath] = oldRunner; else delete require.cache[runnerPath];
    if (oldOwners) require.cache[ownersPath] = oldOwners; else delete require.cache[ownersPath];
  }
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      const { path: imagePath } = JSON.parse(body);
      res.end(JSON.stringify({ kind: 'image', mime_type: 'image/png', data: payloads[imagePath].toString('base64') }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const origin = `http://127.0.0.1:${server.address().port}`;
  fs.writeFileSync(path.join(root, 'codex'), `#!${process.execPath}
const send = event => console.log(JSON.stringify(event));
const fs = require('node:fs');
const crypto = require('node:crypto');
const replies = {};
let got = 0, turns = 0;
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const frame = JSON.parse(line);
  if (frame.method === 'initialize') return send({ id: frame.id, result: {} });
  if (frame.method === 'thread/start') return send({ id: frame.id, result: { thread: { id: 'thread-1' }, model: 'test-model' } });
  if (frame.method === 'turn/start') {
    turns++;
    if (turns > 1) {
      send({ id: frame.id, result: { turn: { id: 'turn-2' } } });
      send({ method: 'turn/started', params: { threadId: 'thread-1', turn: { id: 'turn-2' } } });
      return send({ method: 'turn/completed', params: { threadId: 'thread-1', turn: { id: 'turn-2', status: 'completed' } } });
    }
    process.stdin.pause();
    const timer = setInterval(() => { if (fs.existsSync(${JSON.stringify(release)})) { clearInterval(timer); process.stdin.resume(); } }, 10);
    send({ id: frame.id, result: { turn: { id: 'turn-1' } } });
    send({ method: 'turn/started', params: { threadId: 'thread-1', turn: { id: 'turn-1' } } });
    for (const n of [1, 2]) {
      send({ id: 100 + n, method: 'item/tool/call', params: {
        threadId: 'thread-1', turnId: 'turn-1', callId: 'call-' + n,
        tool: 'wheelchair_read_attachment', arguments: { path: '/fixture/img-' + n + '.png' },
      } });
    }
    return;
  }
  if ((frame.id === 101 || frame.id === 102) && frame.result) {
    const bytes = Buffer.from(frame.result.contentItems[1].imageUrl.split(',')[1], 'base64');
    replies[frame.id] = { length: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
    fs.writeFileSync(${JSON.stringify(received)}, JSON.stringify(replies));
    if (++got === 2) {
      send({ method: 'turn/completed', params: { threadId: 'thread-1', turn: { id: 'turn-1', status: 'completed' } } });
    }
  }
});`, { mode: 0o755 });
  const config = {
    ...identity, thread: 'example', cwd: root, cli: 'codex',
    env: { PATH: root, WHEELCHAIR_MACHINE_ORIGIN: origin, WHEELCHAIR_SESSION_TOKEN: 'tok' },
    model: 'test-model', versionString: '0.178.0', sandbox: 'read-only', agentTools: 'lead',
  };
  const service = new (require('../service').MachineService)({ stateDir: root });
  const owners = new NativeOwners(service);
  t.after(() => until(() => owners.stopThread(config.thread)));
  const status = await owners.start(config);
  assert.equal(status.work, 'idle');
  await owners.command(config, { op: 'submit', id: 'two-images', text: 'read both images' });
  const sends = await until(() => {
    if (!fs.existsSync(log)) return false;
    const lines = fs.readFileSync(log, 'utf8').trim().split('\n').map(JSON.parse);
    return lines.length >= 2 && lines;
  });
  assert.deepEqual(sends.map(x => x.id).sort(), [101, 102]);
  assert.ok(sends.every(x => x.drain === true && x.threw === false));
  assert.equal(fs.existsSync(received), false);
  fs.writeFileSync(release, 'go');
  const settled = await until(async () => {
    const turn = await owners.command(config, { op: 'turn', turn: 'turn-1' });
    return turn?.type === 'settled' && turn;
  });
  assert.equal(settled.status, 'completed');
  const actual = JSON.parse(fs.readFileSync(received, 'utf8'));
  for (const n of [1, 2]) {
    const bytes = payloads['/fixture/img-' + n + '.png'];
    assert.deepEqual(actual[100 + n], { length: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex') });
  }
  await owners.command(config, { op: 'submit', id: 'second', text: 'continue' });
  const second = await until(async () => {
    const turn = await owners.command(config, { op: 'turn', turn: 'turn-2' });
    return turn?.type === 'settled' && turn;
  });
  assert.equal(second.status, 'completed');
  const saved = owners.saved(owners.owner(config));
  assert.equal(saved.events.filter(e => e.type === 'launched').length, 1);
  assert.equal(saved.events.some(e => e.type === 'fault'), false);
});

test('native lead retains document, shell and restart access across a branch rename', async () => {
  const root = makeTempSync('native-named-branch-');
  const id = 'abcdef123456', initial = `wc/${id}`, named = `wc/readable/${id}`;
  const cp = require('node:child_process');
  const git = (cwd, ...args) => cp.execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const docs = require('../lib/native/documents');
  const selection = require('../lib/native/selection');
  const shell = require('../lib/native/shell');
  const digest = require('../lib/native/journal').digest;
  const run = async (cmd, args, opts) => {
    try { return { ok: true, stdout: cp.execFileSync(cmd, args, { ...opts, encoding: 'utf8' }) }; }
    catch { return { ok: false, stdout: '' }; }
  };
  const author = () => ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.org'];
  for (const multi of [false, true]) {
    const dir = path.join(root, multi ? 'multi' : 'single');
    fs.mkdirSync(dir);
    const project = path.join(dir, 'source'), worktree = path.join(dir, 'work');
    git(dir, 'init', '-q', '-b', 'main', project);
    git(project, ...author(), 'commit', '-qm', 'initial', '--allow-empty');
    if (multi) fs.mkdirSync(worktree);
    const cwd = multi ? path.join(worktree, 'main') : worktree;
    git(project, 'worktree', 'add', '-q', '-b', initial, cwd);
    const members = [{ alias: 'main', path: project }];
    const group = { id: 'group', primary: 'main', repos: members };
    const session = { name: 'lead', role: 'lead', thread_id: id, session_instance: 'one', status: 'ready',
      cli: 'agy', transport: 'native', permission_mode: 'bypass', native_project: project,
      native_plan: '@thread', worktree, branch: initial,
      ...(multi ? { multi_repo: group, primary_worktree: cwd, repos: { main: { path: project, worktree: cwd, branch: initial } } } : {}) };
    const options = { nativePilotProject: [project], nativePilotProviders: ['agy'], nativePilotDocuments: '@thread', nativePilotChildren: true,
      nativePilotPlanning: true, nativePilotBuilds: true, nativePilotMembers: members, nativeShellProjects: [project] };
    const owner = { thread: id, role: 'lead', launch: { name: 'lead' }, restartProject: project, coordinatorShell: true };
    const owners = { owners: new Map([['lead', owner]]), matches: (o, s) => o === owner && s === session };
    const service = { stateDir: dir, options, sessions: { lead: session }, nativeOwners: owners, archiveFenced: () => false, archiveInputClosed: () => false };
    owner.documentBinding = docs.binding(session);
    const oldBinding = digest([session.session_instance, session.thread_id, session.role, session.started_by_instance,
      session.native_plan, session.worktree, session.branch, session.multi_repo, session.primary_worktree, session.repos]);
    assert.equal(owner.documentBinding, oldBinding);
    const input = { ...session, project_dir: project };
    if (multi) {
      owner.restartWorkspace = selection.workspace(input);
      assert.equal(owner.restartWorkspace, digest([group.id, group.primary, members.map(r => [r.alias, r.path]), worktree, initial]));
    }
    const write = async (file, content) => docs.document(service, session, { file, content,
      base: git(cwd, 'rev-parse', 'HEAD'), message: 'Save document' }, run, author);
    await write('docs/plans/test/IDEA.md', 'Before rename');
    if (!multi) {
      assert.equal((await shell.authorize(service, session)).cwd, cwd);
      assert.equal(cp.execFileSync('sh', ['-c', 'printf before'], { cwd, encoding: 'utf8' }), 'before');
    }
    if (!multi) {
      const assignment = path.join(dir, 'native-plans', digest([project, id]) + '.json');
      const saved = JSON.parse(fs.readFileSync(assignment, 'utf8'));
      assert.equal(saved.checkout, digest([worktree, initial, session.primary_worktree, session.multi_repo]));
      await write('docs/plans/test/PLAN.md', 'slug: test\n');
    }
    git(cwd, 'branch', '-m', named);
    session.branch = input.branch = named;
    if (multi) session.repos.main.branch = named;
    assert.equal(docs.binding(session), oldBinding);
    await write('docs/plans/test/PLAN.md', multi ? 'After rename' : 'slug: test\nAfter rename');
    if (!multi) {
      const legacy = { ...session, status: 'stopped', transport: 'legacy' };
      const resumeService = { ...service, stateDir: path.join(dir, 'resume'), sessions: { lead: session, legacy } };
      assert.equal(await docs.launchPlan(resumeService, session, 'test'), 'test');
      const saved = JSON.parse(fs.readFileSync(path.join(resumeService.stateDir, 'native-plans', digest([project, id]) + '.json'), 'utf8'));
      assert.equal(saved.checkout, digest([worktree, initial, session.primary_worktree, session.multi_repo]));
    }
    if (multi) {
      assert.equal(selection.workspace(input), owner.restartWorkspace);
      assert.doesNotThrow(() => selection.checkRestart(service, input));
    } else {
      assert.equal((await shell.authorize(service, session)).cwd, cwd);
      assert.equal(cp.execFileSync('sh', ['-c', 'printf after'], { cwd, encoding: 'utf8' }), 'after');
      session.status = 'stopped';
      assert.equal(await selection.stoppedLeadRestart(service, input, input), true);
      const wrong = { ...input, branch: 'wc/readable/123456abcdef' };
      git(cwd, 'branch', '-m', wrong.branch);
      session.branch = wrong.branch;
      assert.equal(await selection.stoppedLeadRestart(service, wrong, wrong), false);
      git(cwd, 'branch', '-m', named);
      session.branch = named;
      session.status = 'ready';
      git(cwd, 'checkout', '-qb', 'other');
      await assert.rejects(write('docs/plans/test/PLAN.md', 'Wrong checkout'), /checkout changed/);
      await assert.rejects(shell.authorize(service, session), /unavailable/);
      session.branch = 'wc/readable/123456abcdef';
      await assert.rejects(shell.authorize(service, session), /unavailable/);
    }
  }
});

test('released plan permits a new round document', async () => {
  const root = makeTempSync('native-named-branch-');
  const id = 'abcdef123456', initial = `wc/${id}`, named = `wc/readable/${id}`;
  const cp = require('node:child_process');
  const git = (cwd, ...args) => cp.execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
  const docs = require('../lib/native/documents');
  const selection = require('../lib/native/selection');
  const shell = require('../lib/native/shell');
  const digest = require('../lib/native/journal').digest;
  const run = async (cmd, args, opts) => {
    try { return { ok: true, stdout: cp.execFileSync(cmd, args, { ...opts, encoding: 'utf8' }) }; }
    catch { return { ok: false, stdout: '' }; }
  };
  const author = () => ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.org'];
  for (const multi of [false, true]) {
    const dir = path.join(root, multi ? 'multi' : 'single');
    fs.mkdirSync(dir);
    const project = path.join(dir, 'source'), worktree = path.join(dir, 'work');
    git(dir, 'init', '-q', '-b', 'main', project);
    git(project, ...author(), 'commit', '-qm', 'initial', '--allow-empty');
    if (multi) fs.mkdirSync(worktree);
    const cwd = multi ? path.join(worktree, 'main') : worktree;
    git(project, 'worktree', 'add', '-q', '-b', initial, cwd);
    const members = [{ alias: 'main', path: project }];
    const group = { id: 'group', primary: 'main', repos: members };
    const session = { name: 'lead', role: 'lead', thread_id: id, session_instance: 'one', status: 'ready',
      cli: 'agy', transport: 'native', permission_mode: 'bypass', native_project: project,
      native_plan: '@thread', worktree, branch: initial,
      ...(multi ? { multi_repo: group, primary_worktree: cwd, repos: { main: { path: project, worktree: cwd, branch: initial } } } : {}) };
    const options = { nativePilotProject: [project], nativePilotProviders: ['agy'], nativePilotDocuments: '@thread', nativePilotChildren: true,
      nativePilotPlanning: true, nativePilotBuilds: true, nativePilotMembers: members, nativeShellProjects: [project] };
    const owner = { thread: id, role: 'lead', launch: { name: 'lead' }, restartProject: project };
    const owners = { owners: new Map([['lead', owner]]), matches: (o, s) => o === owner && s === session };
    const service = { stateDir: dir, options, sessions: { lead: session }, nativeOwners: owners, archiveFenced: () => false };
    owner.documentBinding = docs.binding(session);
    const oldBinding = digest([session.session_instance, session.thread_id, session.role, session.started_by_instance,
      session.native_plan, session.worktree, session.branch, session.multi_repo, session.primary_worktree, session.repos]);
    assert.equal(owner.documentBinding, oldBinding);
    const input = { ...session, project_dir: project };
    if (multi) {
      owner.restartWorkspace = selection.workspace(input);
      assert.equal(owner.restartWorkspace, digest([group.id, group.primary, members.map(r => [r.alias, r.path]), worktree, initial]));
    }
    const write = async (file, content) => docs.document(service, session, { file, content,
      base: git(cwd, 'rev-parse', 'HEAD'), message: 'Save document' }, run, author);
    if (!multi) {
      session.native_plan = 'one';
      owner.documentBinding = docs.binding(session);
      await write('docs/plans/one/IDEA.md', 'Round one');
      await docs.release(service, session, { slug: 'one', operation: 'op', n: 1 });
      await assert.rejects(write('docs/plans/one/IDEA.md', 'Old'), /finished round/);
      await write('docs/plans/two/IDEA.md', 'Round two');
      await write('docs/plans/two/PLAN.md', 'Plan two');
      const helper = { ...session, name: 'helper', role: 'mapper', started_by: 'lead', started_by_instance: session.session_instance };
      assert.equal(await docs.launchPlan(service, helper), 'two');
      return;
    }
  }
});

test('thread document scope follows the lead, not helpers or fixed plans', async t => {
  const fetch = t.mock.method(global, 'fetch', async () => Response.json({ ok: true }));
  const args = { file: 'docs/plans/two/IDEA.md', base: '1'.repeat(40), content: 'idea', message: 'Add idea' };
  for (const [role, thread, accepted] of [['lead', true, true], ['lead', false, false], ['mapper', true, false]]) {
    const journal = new Journal(makeTempSync('document-thread-'), identity);
    t.after(() => journal.close());
    const run = require('../lib/native/tools').create({ agentTools: role + '-docs', role, documentPlan: 'one', documentThread: thread, env: {
      WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'test',
    } }, journal, new AbortController().signal);
    if (accepted) await run('turn', 'one', 'wheelchair_document', args);
    else await assertToolFailure(run('turn', 'one', 'wheelchair_document', args), 'refused', /invalid document arguments/);
  }
  assert.equal(fetch.mock.calls.length, 1);
});


test('lead round tool posts its exact start request', async t => {
  const tools = require('../lib/native/tools');
  for (const mode of ['lead', 'planning-lead', 'lead-docs', 'planning-lead-docs']) {
    assert.ok(tools.available(mode).some(tool => tool.name === 'wheelchair_round'));
    assert.ok(!tools.available(mode, undefined, true).some(tool => tool.name === 'wheelchair_round'));
  }
  assert.ok(!tools.available('mapper-docs').some(tool => tool.name === 'wheelchair_round'));
  const disposition = tools.available('lead').find(tool => tool.name === 'wheelchair_disposition');
  assert.ok(disposition.inputSchema.properties.consent.enum.includes('round'));
  const journal = new Journal(makeTempSync('round-tool-'), identity);
  t.after(() => journal.close());
  const fetch = t.mock.method(global, 'fetch', async () => Response.json({ ok: true }));
  const run = tools.create({ agentTools: 'lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'test' } }, journal, new AbortController().signal);
  const args = { record: 'record', proof: 'proof', title: 'Next', work: 'plan', list: 'list' };
  await run('turn', 'call', 'wheelchair_round', args);
  assert.equal(fetch.mock.calls[0].arguments[0], 'http://localhost/v1/agent/round');
  assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body), { action: 'start', ...args });
  // A refusal names its reason, and the same command goes out again afterwards.
  const reason = 'a git operation is still running; the start is saved, run the same command again';
  fetch.mock.mockImplementation(async () => Response.json({ error: reason, refused: true }, { status: 409 }));
  assert.deepEqual(JSON.parse(await run('turn', 'refused', 'wheelchair_round', args)), { ok: false, status: 'refused', reason });
  fetch.mock.mockImplementation(async () => Response.json({ round: 2 }));
  assert.deepEqual(JSON.parse(await run('turn', 'again', 'wheelchair_round', args)), { round: 2 });
  assert.equal(fetch.mock.calls.length, 3);
});

test('lead document instructions describe the round slug lifetime', () => {
  const spec = require('../lib/native/tools').available('lead-docs').find(t => t.name === 'wheelchair_document');
  assert.match(spec.description, /until this round of work ends; a new round needs a new slug/);
  assert.match(fs.readFileSync(require.resolve('../lib/native/lead'), 'utf8'), /until this round of work ends; a new round needs a new slug/);
});

test('native agents see the base branch in the session list and send bases like shell commands', async t => {
  const tools = require('../lib/native/tools');
  const journal = new Journal(makeTempSync('base-tool-'), identity);
  t.after(() => journal.close());
  let answer = { sessions: [] };
  const fetch = t.mock.method(global, 'fetch', async () => Response.json(answer));
  const env = { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'test' };
  const make = agentTools => tools.create({ agentTools, env }, journal, new AbortController().signal);
  const lead = make('lead');
  let calls = 0;
  for (const base_branch of ['dev', { main: 'dev', other: 'release' }, undefined]) {
    answer = { sessions: [], ...(base_branch ? { base_branch } : {}) };
    assert.deepEqual(JSON.parse(await lead('turn', 'list' + ++calls, 'wheelchair_session_list', {})).base_branch, base_branch);
  }
  answer = { ok: true };
  const sends = [
    ['assistant', 'wheelchair_assistant_start', { machine: 'hub', project: '/p', message: 'Go', base: ['dev'] }, 'assistant'],
    ['project-lead', 'wheelchair_project_lead_start', { message: 'Go', base: ['main:dev'] }, 'project-lead'],
    ['project-lead', 'wheelchair_project_lead_save_idea', { message: 'Later', base: ['dev'] }, 'project-lead'],
  ];
  for (const [mode, name, args, route] of sends) {
    await make(mode)('turn', 'send' + ++calls, name, args);
    const [url, options] = fetch.mock.calls.at(-1).arguments;
    assert.equal(url, 'http://localhost/v1/agent/' + route);
    assert.deepEqual(JSON.parse(options.body).base, args.base, name);
  }
});

const providerVersions = { codex: '0.178.0', claude: '2.1.348', pi: '1.10.0', kimi: '2.10.1', agy: '1.5.31' };

function activityService(root, config) {
  const service = new MachineService({ stateDir: root });
  service.liveTmux = () => new Set();
  service.sessions[config.name] = {
    name: config.name, thread_id: config.thread, account: config.account,
    transport: 'native', session_instance: config.instance, pane_generation: config.generation,
  };
  service.nativeOwners.load();
  return service;
}

function assertRosterTime(service, expected) {
  const [row] = service.sessionList();
  assert.equal(Object.hasOwn(row, 'activity_at'), expected !== undefined);
  assert.equal(Object.hasOwn(row, 'progress_at'), expected !== undefined);
  assert.equal(row.activity_at, expected);
  assert.equal(row.progress_at, expected);
}

function startActivityRunner(t, cli) {
  const { fork } = require('node:child_process');
  const root = makeTempSync('native-activity-');
  const config = { ...identity, cli, versionString: providerVersions[cli], cwd: root,
    thread: 'example', account: 'test', model: 'test-model', provider: 'test', conversation: 'fixture',
    sandbox: 'read-only', env: { PATH: root } };
  const clock = path.join(root, 'clock');
  const frames = path.join(root, 'frames');
  const preload = path.join(root, 'clock.js');
  fs.writeFileSync(clock, '100');
  fs.writeFileSync(frames, '');
  fs.writeFileSync(preload, `Date.now = () => Number(require('node:fs').readFileSync(${JSON.stringify(clock)}, 'utf8'));`);
  fs.writeFileSync(path.join(root, cli), `#!${process.execPath}
const fs = require('node:fs');
const send = packet => console.log(JSON.stringify(packet));
let offset = 0;
fs.watchFile('frames', { interval: 10 }, () => {
  const frames = fs.readFileSync('frames', 'utf8');
  const end = frames.lastIndexOf('\\n') + 1;
  if (end <= offset) return;
  process.stdout.write(frames.slice(offset, end));
  offset = end;
});
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const packet = JSON.parse(line);
  const { id, method, type, request_id } = packet;
  let reply;
  if (method === 'initialize') reply = { id, result: { protocolVersion: 1 } };
  if (method === 'thread/resume') reply = { id, result: { thread: { id: 'fixture' }, model: 'test-model' } };
  if (method === 'session/load') reply = { id, result: { sessionId: 'fixture', models: { currentModelId: 'test-model' } } };
  if (type === 'control_request') reply = { type: 'control_response', response: { request_id, subtype: 'success' } };
  if (type === 'get_state') reply = { type: 'response', id, success: true, data: { sessionId: 'fixture', model: { id: 'test-model', provider: 'test' } } };
  if (reply) {
    // Hold the first startup reply until the test advances the clock.
    if (id === 1 || id === 'init' || request_id === 'init') {
      const wait = setInterval(() => { if (fs.existsSync('start')) { clearInterval(wait); send(reply); } }, 10);
    } else send(reply);
  }
  if (method === 'turn/start' || method === 'session/prompt' || type === 'user' || type === 'prompt') {
    fs.writeFileSync('submit.tmp', line);
    fs.renameSync('submit.tmp', 'submit');
  }
});
`, { mode: 0o700 });
  const native = path.join(root, 'native');
  fs.mkdirSync(native);
  const handle = launch(native, config, (file, args, options) =>
    fork(file, args, { ...options, execArgv: ['--require', preload] }));
  t.after(async () => {
    await call(handle, { op: 'stop' }).catch(() => {});
    await until(() => recover(handle.directory, config).process === 'stopped');
  });
  return {
    handle, root, config,
    advance(value) {
      fs.writeFileSync(clock + '.tmp', String(value));
      fs.renameSync(clock + '.tmp', clock);
    },
    emit(...packets) { fs.appendFileSync(frames, packets.map(packet => JSON.stringify(packet) + '\n').join('')); },
  };
}

for (const cli of Object.keys(providerVersions)) {
  test(cli + ' native roster counts provider frames but excludes submission acknowledgements and echoes', async t => {
    const { handle, config, root, advance, emit } = startActivityRunner(t, cli);
    const service = activityService(root, config);
    const getStatus = () => service.nativeOwners.inspect(config);
    assertRosterTime(service, undefined);
    await until(async () => (await getStatus()).work === 'starting');
    assertRosterTime(service, 100);
    advance(200);
    fs.writeFileSync(path.join(root, 'start'), '');
    await until(async () => (await getStatus()).work === 'idle');
    assertRosterTime(service, 100);

    const meta = { sessionId: 'fixture' };
    const update = update => ({ jsonrpc: '2.0', method: 'session/update', params: { ...meta, update } });
    const codexFrame = (method, params) => ({ method, params: { threadId: 'fixture', ...params } });
    advance(300);
    // These provider updates are intentionally absent from the current journal.
    if (cli === 'codex') emit(codexFrame('thread/tokenUsage/updated', { turnId: 'turn' }));
    else if (cli === 'claude') emit({ type: 'stream_event', session_id: 'fixture', event: { type: 'message_delta', usage: { output_tokens: 1 } } });
    else if (cli === 'pi') emit({ type: 'message_update', message: { role: 'assistant' }, assistantMessageEvent: { type: 'thinking_delta', delta: 'working' } });
    else emit(update({ sessionUpdate: 'usage_update', used: 1, size: 100 }));
    await until(async () => {
      await service.nativeOwners.relay(config, () => {});
      return service.sessionList()[0].activity_at === 300;
    });
    assertRosterTime(service, 300);

    advance(400);
    await call(handle, { op: 'submit', id: 'next', text: 'user input' });
    await getStatus();
    assertRosterTime(service, 300);
    const sent = path.join(root, 'submit');
    const submission = await until(() => fs.existsSync(sent) && JSON.parse(fs.readFileSync(sent, 'utf8')));
    if (cli === 'codex') {
      const item = { type: 'userMessage', id: 'input', content: submission.params.input };
      emit(codexFrame('item/started', { turnId: 'turn', item }), codexFrame('item/completed', { turnId: 'turn', item }),
        { id: submission.id, result: { turn: { id: 'turn' } } });
    } else if (cli === 'claude') {
      emit({ ...submission, isReplay: true });
    } else if (cli === 'pi') {
      const message = { role: 'user', content: [{ type: 'text', text: submission.message }] };
      emit({ type: 'message_start', message }, { type: 'message_end', message },
        { type: 'response', id: submission.id, command: 'prompt', success: true, data: { disposition: 'started' } });
    } else {
      emit(update({ sessionUpdate: 'user_message_chunk', content: submission.params.prompt[0] }),
        { jsonrpc: '2.0', id: submission.id, result: { stopReason: 'end_turn' } });
    }
    await receipt(handle, 'next');
    await getStatus();
    assertRosterTime(service, 300);

    if (cli === 'claude') {
      advance(500);
      emit({ type: 'user', session_id: 'fixture', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool', content: 'ok' }] } });
      await until(async () => (await getStatus()).providerAt === 500);
      assertRosterTime(service, 500);
    }

    const restarted = activityService(root, config);
    assertRosterTime(restarted, undefined);
    await restarted.nativeOwners.inspect(config);
    assertRosterTime(restarted, cli === 'claude' ? 500 : 300);
    const owner = restarted.nativeOwners.owner(config);
    t.mock.method(Date, 'now', () => owner.seen + 3000);
    try { assertRosterTime(restarted, undefined); } finally { t.mock.restoreAll(); }
  });
}

test('a fresh legacy runner without a provider clock publishes neither timestamp', async t => {
  const runner = require('../lib/native/runner');
  const root = makeTempSync('native-no-clock-');
  const config = { ...identity, thread: 'example', account: 'test' };
  const service = activityService(root, config);
  const owner = { launch: identity, thread: config.thread, account: config.account, directory: root };
  service.nativeOwners.owners.set(config.name, owner);
  t.mock.method(runner, 'call', async (_handle, { op }) => op === 'inspect'
    ? { process: 'running' } : { events: [], job: null });
  for (const contact of [() => service.nativeOwners.inspect(config), () => service.nativeOwners.relay(config, () => {})]) {
    owner.providerAt = 100;
    owner.seen = Date.now();
    assertRosterTime(service, 100);
    await contact();
    assert.equal(service.sessionList()[0].running, true);
    assertRosterTime(service, undefined);
  }
});

function reportRuntime(t, context = null) {
  const journal = new Journal(makeTempSync('native-report-'), identity);
  t.after(() => journal.close());
  const writes = [];
  const runtime = new Runtime(journal, { capabilities: ['submit', 'steer'], encode: value => value },
    value => writes.push(value), context);
  runtime.observe({ type: 'ready', conversation: 'fixture' });
  const start = follow => {
    if (follow) runtime.command({ op: 'submit', id: 'follow', text: 'follow', follow });
    runtime.observe({ type: 'started', turn: 'active' });
    if (follow) runtime.observe({ type: 'receipt', submit: 'follow', turn: 'active', outcome: 'accepted' });
  };
  return { runtime, writes, start };
}

const reportSteer = { op: 'steer', id: 'report', turn: 'active', text: 'Verifier finished', report: true };

test('report steer is journalled once and its flag participates in the payload hash', t => {
  const { runtime, writes, start } = reportRuntime(t);
  start();
  assert.equal(runtime.command(reportSteer).report, true);
  runtime.observe({ type: 'receipt', submit: 'report', turn: 'active', outcome: 'accepted' });
  const row = runtime.command(reportSteer);
  assert.equal(row.outcome, 'accepted');
  assert.equal(row.report, true);
  assert.deepEqual(row, runtime.command({ op: 'receipt', id: 'report' }));
  assert.throws(() => runtime.command({ ...reportSteer, report: false }), /conflicting submit ID/);
  assert.equal(writes.length, 1);
});

test('report steer respects stale turn, handoff, permission and follow gates before writes', t => {
  const context = { pending: null, observe: event => event };
  const { runtime, writes, start } = reportRuntime(t, context);
  start();
  assert.throws(() => runtime.command({ ...reportSteer, turn: 'stale' }), /stale turn/);
  context.pending = { turn: 'active', confirmed: false };
  assert.throws(() => runtime.command(reportSteer), /input pending/);
  context.pending.confirmed = true;
  runtime.observe({ type: 'permission', turn: 'active', permission: 'review' });
  assert.throws(() => runtime.command(reportSteer), /input pending/);
  assert.deepEqual(writes, []);
  const follow = reportRuntime(t);
  follow.start('read-only');
  assert.throws(() => follow.runtime.command(reportSteer), /turn unavailable/);
  assert.deepEqual(follow.writes.map(packet => packet.op), ['submit']);
  runtime.observe({ type: 'withdrawn', turn: 'active', permission: 'review' });
  assert.equal(runtime.command(reportSteer).report, true);
});

test('lead admits non-user steering only with report true', async t => {
  const { runtime, writes, start } = reportRuntime(t);
  start();
  const handle = { launch: identity, account: 'fixture', cli: 'codex' };
  const owners = { command: async (_launch, request) => runtime.command(request) };
  const { submit } = require('../lib/native/lead');
  const input = { id: 'notice', kind: 'helper_exit_notice', text: 'Helper stopped', intent: 'send_now',
    turn_id: 'active', account: 'fixture', session_instance: identity.instance, pane_generation: identity.generation };
  await assert.rejects(submit(owners, handle, input, 0), { status: 409, message: 'invalid steering target' });
  assert.equal(writes.length, 0);
  assert.equal((await submit(owners, handle, { ...input, report: true }, 0)).disposition, 'pending');
  assert.equal(runtime.command({ op: 'receipt', id: input.id }).report, true);
  assert.equal(writes.length, 1);
});

test('an accepted report leaves the user reminder and its current count alone', t => {
  const { runtime, start } = reportRuntime(t);
  const due = require('../lib/native/reply-due').create(true);
  start();
  const accept = input => {
    runtime.command(input);
    const event = runtime.observe({ type: 'receipt', submit: input.id, turn: input.turn, outcome: 'accepted' });
    due.steered(event.turn, event.report);
  };
  accept(reportSteer);
  assert.deepEqual(due.start('active').reminders, []);
  accept({ op: 'steer', id: 'user', turn: 'active', text: 'User question' });
  assert.equal(due.start('active').reminders.length, 1);
  accept({ ...reportSteer, id: 'second-report' });
  assert.equal(due.start('active').reminders.length, 1);
  assert.equal(due.start('active').reminders.length, 1);
  assert.deepEqual(due.start('active').reminders, []);
});

async function localServer(t, handler) {
  const server = require('node:http').createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return 'http://127.0.0.1:' + server.address().port;
}

async function streamReportRunner(t, cli, profile = {}) {
  const { root, config } = prepare('normal');
  const { randomUUID } = require('node:crypto');
  const conversation = randomUUID();
  const executable = path.join(root, cli);
  const roleFile = path.join(root, 'role.md');
  fs.writeFileSync(roleFile, 'Fixture role');
  fs.writeFileSync(executable, `#!${process.execPath}
const fs = require('node:fs');
const send = frame => console.log(JSON.stringify(frame));
let prompt;
let streaming = false;
const settlePi = () => {
  streaming = false;
  send({ type: 'agent_settled' });
};
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const msg = JSON.parse(line);
  const { id, method, type } = msg;
  const result = value => send({ id, result: value });
  const pi = (success, disposition) => send({ id, type: 'response', success, data: { disposition } });
  if (method === 'initialize') result({ protocolVersion: 1 });
  if (method === 'session/new') result({ sessionId: 'fixture' });
  if (method === 'session/prompt') {
    prompt = id;
    send({ method: 'session/update', params: { sessionId: 'fixture',
      update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'working' } } } });
  }
  if (method === 'session/cancel') send({ id: prompt, result: { stopReason: 'end_turn' } });
  if (type === 'get_state') send({ id, type: 'response', success: true, data: {
    sessionId: ${JSON.stringify(conversation)}, model: { provider: 'openrouter', id: 'test-model' } } });
  if (type === 'prompt') {
    if (msg.message === 'silent') return;
    if (msg.message === 'refuse') return pi(false);
    if (msg.streamingBehavior === 'steer') {
      if (msg.message === 'late-queued') {
        settlePi();
        return pi(true, 'queued');
      }
      if (msg.message !== 'late-started') return pi(true, 'queued');
      settlePi();
      const watcher = fs.watch('.', () => {
        if (!fs.existsSync('settle-pi')) return;
        watcher.close();
        settlePi();
      });
      watcher.unref();
    }
    if (streaming) return pi(false);
    streaming = true;
    pi(true, 'started');
  }
});
`, { mode: 0o700 });
  const origin = await localServer(t, (req, res) => {
    let data = '';
    req.on('data', part => { data += part; });
    req.on('end', () => {
      const body = JSON.parse(data);
      res.setHeader('content-type', 'application/json');
      if (body.operation === 'authorize-coordinator-shell') res.end(JSON.stringify({ instance: config.instance, cwd: root }));
      else if (req.url === '/v1/agent/attachment' && body.path === '/fixture/review.png') {
        res.end(JSON.stringify({ kind: 'image', data: 'aW1hZ2U=', mime_type: 'image/png' }));
      } else if (body.action === 'history') { res.statusCode = 500; res.end('{}'); }
      else res.end('{"sessions":[]}');
    });
  });
  Object.assign(config, { cli, executable, conversation, provider: 'openrouter', roleFile, role: 'lead', agentTools: 'lead',
    coordinatorShell: true, permissionMode: 'bypass', versionString: cli === 'pi' ? '1.10.0' : '1.6.4', effort: undefined,
    env: { PATH: '/usr/bin:/bin', WHEELCHAIR_MACHINE_ORIGIN: origin, WHEELCHAIR_SESSION_TOKEN: 'secret' }, ...profile });
  if (cli === 'agy') {
    delete config.conversation;
    delete config.model;
  }
  const pollLog = path.join(root, 'polls');
  const probe = path.join(root, 'poll-probe.js');
  fs.writeFileSync(probe, `
const shell = require(${JSON.stringify(require.resolve('../lib/native/shell'))});
const { appendFileSync } = require('node:fs');
const create = shell.create;
shell.create = (...args) => {
  const run = create(...args);
  return Object.assign((turn, body) => {
    const pending = run(turn, body);
    appendFileSync(${JSON.stringify(pollLog)}, body.job ? 'w' : 's');
    return pending;
  }, run);
};
`);
  const fork = require('node:child_process').fork;
  const handle = launch(root, config, (file, args, options) => fork(file, args, { ...options, execArgv: ['--require', probe] }));
  t.after(async () => {
    await call(handle, { op: 'stop' }).catch(() => {});
    await until(() => recover(handle.directory, config).process === 'stopped');
  });
  const state = await ready(handle);
  const tool = require('../lib/native/tool-client').connect(path.join(path.dirname(handle.socket), 'tools.json'));
  const command = request => call(handle, request);
  const begin = async id => {
    await command({ op: 'submit', id, text: 'begin' });
    return (await receipt(handle, id)).turn;
  };
  return { root, config, handle, tool, command, begin, state, pollLog };
}

test('Pi reviewer reads an attachment through its saved read grant and never receives the shell', async t => {
  const profile = { role: 'reviewer', agentTools: 'reviewer', coordinatorShell: false };
  const reader = await streamReportRunner(t, 'pi', { ...profile, commandAccess: 'read', ownAccess: 'read' });
  const names = tool => tool.tools.map(spec => spec.name);
  const contextTools = ['wheelchair_read_context', 'wheelchair_ack_context'];
  assert.deepEqual(names(reader.tool), [...contextTools, 'wheelchair_read_attachment']);
  await reader.begin('open-review');
  const image = await reader.tool.execute('wheelchair_read_attachment', { path: '/fixture/review.png' });
  assert.deepEqual(image.content[1], { type: 'image', mimeType: 'image/png', data: 'aW1hZ2U=' });
  await assertToolFailure(reader.tool.execute('wheelchair_shell', { command: 'pwd' }), 'refused', /unavailable/);

  const legacy = await streamReportRunner(t, 'pi', profile);
  assert.equal(legacy.handle.commandAccess, undefined);
  assert.deepEqual(names(legacy.tool), contextTools);
  await legacy.begin('legacy-review');
  await assertToolFailure(legacy.tool.execute('wheelchair_read_attachment', { path: '/fixture/review.png' }), 'refused', /unavailable/);
});

function shellJob(t, { root, handle, config, tool, pollLog }) {
  const releaseFile = path.join(root, 'release');
  const readyFile = path.join(root, 'job-open');
  const decode = promise => promise.then(result => {
    const text = result.content[0].text;
    const [json, ...lines] = text.split('\n\n');
    return { ...JSON.parse(json), lines };
  });
  const opened = decode(tool.execute('wheelchair_shell', { command:
    'touch job-open; while [ ! -f release ]; do sleep .02; done; printf finished' }, 'shell-start'));
  // Attach rejection handlers immediately, including when an assertion fails
  // before a test reaches the corresponding await.
  opened.catch(() => {});
  const poll = (job, id) => {
    const pending = decode(tool.execute('wheelchair_shell_wait', { job }, id));
    pending.catch(() => {});
    return pending;
  };
  const waiting = async count => {
    await until(() => fs.existsSync(pollLog) && fs.statSync(pollLog).size >= count);
    assert.equal(recover(handle.directory, config).events.filter(row => row.type === 'tool_reserved').length, 1);
  };
  const release = () => fs.writeFileSync(releaseFile, '');
  t.after(release);
  return { opened, poll, waiting, release, started: () => until(() => fs.existsSync(readyFile)) };
}

async function returnsSoon(promise) {
  const controller = new AbortController();
  try {
    return await Promise.race([promise, delay(1000, undefined, { signal: controller.signal })
      .then(() => assert.fail('shell poll did not wake within one second'))]);
  } finally { controller.abort(); }
}

test('a steer write wakes the first shell poll and every open wait while the job runs on', async t => {
  const runner = await streamReportRunner(t, 'pi');
  const turn = await runner.begin('begin');
  const shell = shellJob(t, runner);
  const steer = { op: 'steer', id: 'first-steer', turn, text: 'user correction' };
  await shell.started();
  await runner.command(steer);
  const started = await returnsSoon(shell.opened);
  assert.equal(started.running, true);
  await receipt(runner.handle, steer.id);

  const first = shell.poll(started.job, 'wait-one');
  const second = shell.poll(started.job, 'wait-two');
  await shell.waiting(3);
  await runner.command(steer);
  const early = Promise.all([first, second]).then(() => true);
  assert.equal(await Promise.race([early, delay(35, false)]), false);
  await runner.command({ op: 'steer', id: 'second-steer', turn, text: 'silent', report: true });
  const results = await returnsSoon(Promise.all([first, second]));
  assert.deepEqual(results.map(row => row.running), [true, true]);
  assert.equal((await runner.command({ op: 'receipt', id: 'second-steer' })).outcome, 'uncertain');
  assert.equal((await runner.command({ op: 'inspect' })).job.count, 1);
  const final = shell.poll(started.job, 'wait-final');
  await shell.waiting(4);
  shell.release();
  const finished = await returnsSoon(final);
  assert.equal(finished.running, false);
  assert.equal(finished.exit, 0);
  assert.equal(finished.output, 'finished');
});

test('a latched shell wake is consumed once and cleared at turn settlement', async t => {
  const stop = new AbortController();
  const cwd = makeTempSync('native-shell-latch-');
  const shell = require('../lib/native/shell').create({ cwd,
    env: { PATH: '/usr/bin:/bin', WHEELCHAIR_SESSION_TOKEN: 'secret' } }, stop.signal, () => stop.signal);
  t.after(() => stop.abort());
  const run = turn => shell(turn, { command: 'while [ ! -f release ]; do sleep .02; done' }).then(JSON.parse);
  shell.wake('turn');
  const first = await returnsSoon(run('turn'));
  assert.equal(first.running, true);
  const second = shell('turn', { job: first.job }).then(JSON.parse);
  shell.wake('ended');
  shell.settled('ended');
  const afterSettlement = run('ended');
  const next = run('next');
  fs.writeFileSync(path.join(cwd, 'release'), '');
  for (const result of await Promise.all([second, afterSettlement, next])) assert.equal(result.running, false);
});

test('stopping a shell job whose group Darwin refuses to signal does not crash the runner', async t => {
  const cwd = makeTempSync('native-shell-eperm-');
  const stop = new AbortController();
  const shell = require('../lib/native/shell').create({ cwd,
    env: { PATH: '/usr/bin:/bin', WHEELCHAIR_SESSION_TOKEN: 'secret' } }, stop.signal, () => stop.signal);
  const release = () => fs.writeFileSync(path.join(cwd, 'release'), '');
  t.after(release);
  shell.wake('turn');
  const job = JSON.parse(await shell('turn', { command: 'while [ ! -f release ]; do sleep .02; done' }));
  assert.equal(job.running, true);
  const uncaught = [];
  const capture = error => uncaught.push(error);
  process.on('uncaughtException', capture);
  t.after(() => process.off('uncaughtException', capture));
  const sent = [];
  t.mock.method(process, 'kill', (pid, sig) => {
    sent.push([Math.sign(pid), sig]);
    throw Object.assign(Error('kill EPERM'), { code: 'EPERM' });
  });
  stop.abort();
  await delay(20);
  assert.deepEqual(sent, [[-1, 'SIGTERM']]);
  assert.deepEqual(uncaught, []);
  release();
  await until(() => shell.activity('turn') === null);
});

const waitingLine = '[wc:reply-due] News from a helper is waiting. It reaches you when this turn ends. Finish what you are doing and any command you still need, give the user any answer you owe, then end your turn.';

test('repeated report notice keys do not wake again and new keys do', async t => {
  const runner = await streamReportRunner(t, 'agy');
  const turn = await runner.begin('begin');
  const shell = shellJob(t, runner);
  const notice = key => runner.command({ op: 'report-notice', turn, key });
  await shell.started();
  await notice('card:first');
  const first = await returnsSoon(shell.opened);
  const waiting = shell.poll(first.job, 'wait-one');
  await shell.waiting(2);
  await notice('card:first');
  shell.release();
  assert.equal((await returnsSoon(waiting)).running, false);

  // With no open poll, a new key latches the next first poll.
  await notice('card:second');
  fs.unlinkSync(path.join(runner.root, 'release'));
  const next = runner.tool.execute('wheelchair_shell', { command: 'while [ ! -f release ]; do sleep .02; done' });
  next.catch(() => {});
  assert.equal(JSON.parse((await returnsSoon(next)).content[0].text.split('\n\n')[0]).running, true);
  shell.release();
});

test('a report notice arriving during an open shell wait appears in that result', async t => {
  const runner = await streamReportRunner(t, 'pi');
  const turn = await runner.begin('begin');
  const shell = shellJob(t, runner);
  await shell.started();
  await runner.command({ op: 'steer', id: 'report', turn, text: 'fixture', report: true });
  const job = await returnsSoon(shell.opened);
  assert.deepEqual(job.lines, []);
  const waiting = shell.poll(job.job, 'wait-one');
  await shell.waiting(2);
  await runner.command({ op: 'report-notice', turn, key: 'card:first' });
  const woke = await returnsSoon(waiting);
  assert.equal(woke.running, true);
  assert.deepEqual(woke.lines, [waitingLine]);
});

test('report waiting line also works without reportsText and clears after settlement', async t => {
  const runner = await streamReportRunner(t, 'agy');
  const turn = await runner.begin('begin');
  const list = () => runner.tool.execute('wheelchair_session_list', {}).then(result => result.content[0].text);
  await runner.command({ op: 'report-notice', turn, key: 'card:private-fixture-key' });
  for (let n = 0; n < 4; n++) assert.equal(await list(), '{"sessions":[]}\n\n' + waitingLine);
  await assertToolFailure(runner.tool.execute('wheelchair_session_history', {}), 'refused', /The read could not be completed/);
  await runner.command({ op: 'interrupt', id: 'end', turn });
  await until(async () => (await runner.command({ op: 'inspect' })).work === 'settled');
  await runner.begin('next');
  assert.equal(await list(), '{"sessions":[]}');
});

test('Codex invalid-request steer refusal clears inflight and other failures stay uncertain', async t => {
  const { handle, root } = fixture(t, 'steer-errors');
  await ready(handle);
  await call(handle, { op: 'submit', id: 'begin', text: 'begin' });
  const { turn } = await receipt(handle, 'begin');
  const steer = text => call(handle, { op: 'steer', id: text, turn, text });
  const row = id => call(handle, { op: 'receipt', id });
  const inspect = () => call(handle, { op: 'inspect', detail: true });
  await steer('invalid');
  await until(async () => (await row('invalid')).type === 'receipt');
  assert.equal((await row('invalid')).outcome, 'refused');
  assert.equal((await inspect()).activity.inputPending, false);
  await steer('works');
  await receipt(handle, 'works');
  await steer('internal');
  await until(async () => (await row('internal')).type === 'receipt');
  assert.equal((await row('internal')).outcome, 'uncertain');
  assert.equal((await inspect()).activity.inputPending, true);
  await assert.rejects(steer('blocked'), /input pending/);

  const silent = fixture(t, 'steer-errors');
  await ready(silent.handle);
  await call(silent.handle, { op: 'submit', id: 'begin', text: 'begin' });
  await receipt(silent.handle, 'begin');
  await call(silent.handle, { op: 'steer', id: 'silent', turn, text: 'silent' });
  await until(() => fs.readFileSync(path.join(silent.root, 'calls'), 'utf8').includes('turn/steer'));
  assert.equal((await call(silent.handle, { op: 'receipt', id: 'silent' })).outcome, 'uncertain');
  assert.equal((await call(silent.handle, { op: 'inspect', detail: true })).activity.inputPending, true);
  assert.equal(fs.readFileSync(path.join(root, 'calls'), 'utf8').match(/turn\/steer/g).length, 3);
});

async function reportService(t) {
  const { root, config } = prepare('normal');
  config.account = 'fixture';
  const service = new MachineService({ stateDir: root });
  const owners = service.nativeOwners;
  await owners.start(config);
  t.after(() => until(() => owners.stopThread(config.thread)));
  const handle = owners.owner(config);
  const session = service.sessions[config.name] = { name: config.name, thread_id: config.thread, role: 'lead',
    transport: 'native', status: 'ready', account: config.account, session_instance: config.instance, pane_generation: config.generation };
  const scope = { account: session.account, session_instance: session.session_instance, pane_generation: session.pane_generation };
  const control = request => owners.command(handle.launch, request);
  await control({ op: 'submit', id: 'begin', text: 'begin' });
  const { turn } = await receipt(handle, 'begin');
  return { service, owners, handle, scope, turn, control };
}

test('lead receipt distinguishes live missing rows from old runner and saved journal answers', async t => {
  const { owners, handle, scope, turn, control } = await reportService(t);
  const lead = require('../lib/native/lead');
  const pending = response => {
    assert.equal(response.disposition, 'pending');
    return response;
  };
  const missing = await lead.receipt(owners, handle, 'unknown');
  assert.equal(pending(missing).recorded, false);
  assert.equal(missing.current_turn_id, turn);
  assert.equal(await control({ op: 'receipt', id: 'unknown' }), null);

  const oldRunner = { command: (launch, { detail, ...request }) => owners.command(launch, request),
    saved: handle => owners.saved(handle) };
  assert.ok(!Object.hasOwn(pending(await lead.receipt(oldRunner, handle, 'unknown')), 'recorded'));
  const socket = handle.socket;
  handle.socket += '.missing';
  try {
    assert.ok(!Object.hasOwn(pending(await lead.receipt(owners, handle, 'unknown')), 'recorded'));
  } finally { handle.socket = socket; }

  // Model a lost submit before the runner receives it, with receipt lookup
  // still going through the real live owner and runner.
  const lostSubmit = { command: (launch, command) => command.op === 'steer' ? undefined : owners.command(launch, command) };
  const submitted = await lead.submit(lostSubmit, handle, { ...scope, id: 'unknown', kind: 'user',
    intent: 'send_now', turn_id: turn, text: 'queued message' }, 0);
  assert.deepEqual(submitted, missing);
  await control({ op: 'interrupt', id: 'end', turn });
  await until(async () => (await owners.inspect(handle.launch)).work === 'settled');
  const ended = pending(await lead.receipt(owners, handle, 'unknown'));
  assert.equal(ended.recorded, false);
  assert.equal(ended.current_turn_id, null);
});

test('Pi steer that starts a new run opens and settles a new runner turn', async t => {
  const runner = await streamReportRunner(t, 'pi');
  const turn = await runner.begin('begin');
  await runner.command({ op: 'steer', id: 'late', turn, text: 'late-started', report: true });
  const late = await receipt(runner.handle, 'late');
  assert.notEqual(late.turn, turn);
  const active = await runner.command({ op: 'inspect' });
  assert.equal(active.work, 'active');
  assert.equal(active.turn, late.turn);
  const result = await runner.tool.execute('wheelchair_session_list', {});
  assert.equal(result.content[0].text, '{"sessions":[]}');

  fs.writeFileSync(path.join(runner.root, 'settle-pi'), '');
  await until(async () => (await runner.command({ op: 'inspect' })).work === 'settled');
  const { events } = await runner.command({ op: 'replay', after: 0 });
  assert.ok(events.some(event => event.type === 'settled' && event.turn === late.turn && event.status === 'completed'));
  assert.notEqual(await runner.begin('next'), late.turn);
});

test('Pi steer whose queued reply arrives late is accepted on the settled turn', async t => {
  const runner = await streamReportRunner(t, 'pi');
  const turn = await runner.begin('begin');
  await runner.command({ op: 'steer', id: 'late', turn, text: 'late-queued', report: true });
  const late = await receipt(runner.handle, 'late');
  assert.equal(late.turn, turn);
  assert.equal((await runner.command({ op: 'inspect' })).work, 'settled');
  assert.notEqual(await runner.begin('next'), turn);
});

test('Pi failed steer is refused on the active turn', async t => {
  const runner = await streamReportRunner(t, 'pi');
  const turn = await runner.begin('begin');
  await runner.command({ op: 'steer', id: 'failed', turn, text: 'refuse' });
  const refused = await until(async () => {
    const row = await runner.command({ op: 'receipt', id: 'failed' });
    return row.type === 'receipt' && row;
  });
  assert.equal(refused.outcome, 'refused');
  assert.equal(refused.turn, turn);
  const active = await runner.command({ op: 'inspect' });
  assert.equal(active.work, 'active');
  assert.equal(active.turn, turn);
});

test('report notice HTTP route requires hub authorization and exact launch and turn', async t => {
  const { service, owners, handle, scope, turn } = await reportService(t);
  service.secret = async () => 'hub-fixture';
  const origin = await localServer(t, (req, res) => service.handle(req, res));
  const body = { ...scope, turn_id: turn, key: 'card:fixture' };
  const url = origin + '/v1/lead-input/' + handle.launch.name + '/report-notice';
  const post = (changes = {}, authorized = true) => fetch(url, { method: 'POST',
    headers: { 'content-type': 'application/json',
      ...(authorized ? { 'x-wheelchair-machine-secret': 'hub-fixture' } : { 'x-wheelchair-session-token': 'agent-fixture' }) },
    body: JSON.stringify({ ...body, ...changes }) });
  const before = (await owners.inspect(handle.launch)).latest;
  const ok = await post();
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { noted: true });
  assert.equal((await post({ turn_id: 'old-turn' })).status, 409);
  assert.equal((await post({ pane_generation: 2 })).status, 409);
  assert.equal((await post({ key: '' })).status, 400);
  assert.equal((await post({ key: 'a'.repeat(201) })).status, 400);
  assert.equal((await post({}, false)).status, 401);
  assert.equal((await owners.inspect(handle.launch)).latest, before);
});

test('runner capabilities advertise notices for all adapters and report steering only with steer', async t => {
  const { handle } = fixture(t);
  const codex = await ready(handle);
  const agy = await streamReportRunner(t, 'agy');
  assert.ok(codex.capabilities.includes('steer'));
  assert.ok(codex.capabilities.includes('report_steer'));
  assert.ok(codex.capabilities.includes('report_notice'));
  assert.ok(!agy.state.capabilities.includes('steer'));
  assert.ok(!agy.state.capabilities.includes('report_steer'));
  assert.ok(agy.state.capabilities.includes('report_notice'));
});

function projectToolSession(root, cli = 'codex', overrides = {}) {
  return { name: identity.name, role: 'lead', cli, model: 'test', account: 'fixture', thread_id: 'example',
    token: 'fixture-token', worktree: root, permission_mode: 'bypass', codex_mode: 'unrestricted',
    session_instance: identity.instance, pane_generation: identity.generation, ...overrides };
}

function projectToolService(root, cli = 'codex', version = '0.180.0') {
  const service = new MachineService({ stateDir: root, nativePilotProject: root, nativeShellProjects: [root], nativePilotProviders: [cli] });
  service.cliStatus = () => ({ version });
  service.launchEnv = () => [['PATH', root], ['MODE', 'servers']];
  return service;
}

async function startProjectTools(t, service, root, session, agentTools = 'lead', extra = {}) {
  t.after(() => until(() => service.nativeOwners.stopThread(session.thread_id)));
  await require('../lib/native/lead').start(service, session, { role: session.role, project_dir: root, idle_start: true, ...extra },
    { ...require('../../connectors').machine(session.cli), resolveCli: () => path.join(root, session.cli) }, '/unreadable', 'Fixture role.', agentTools);
  return service.nativeOwners.owners.get(session.name);
}

test('native project tool eligibility follows role and full grant', async t => {
  const cases = [
    ['lead', 'lead', true], ['sub-lead', 'sub-lead', true], ['worker', 'worker', true],
    ['verifier', 'verifier', true], ['researcher', 'researcher', true], ['sub-lead', 'planning', true],
    ['reviewer', 'read', false], ['mapper', 'read', false], ['designer', 'designer', false],
    ['lead', 'assistant', false, { assistant: true }], ['lead', 'project-lead', false, { project_lead: true }],
    ['lead', 'lead', false, { permission_mode: 'default' }],
  ];
  for (const [role, profile, expected, extra] of cases) {
    const { root } = prepare('servers');
    const git = (...args) => require('node:child_process').execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
    git('init', '-q');
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '--allow-empty', '-qm', 'fixture');
    fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { sample: { command: 'example' } } }));
    const service = projectToolService(root);
    const session = projectToolSession(root, 'codex', { role, ...extra });
    await startProjectTools(t, service, root, session, profile, profile === 'planning' ? { attempt_id: 'draft' } : {});
    const captured = JSON.parse(fs.readFileSync(path.join(root, 'server-capture')));
    assert.equal(Boolean(captured.servers?.project_sample), expected, `${role}/${profile}`);
  }
});

test('old native provider versions keep their warnings after another provider starts', async t => {
  const { root } = prepare('servers');
  fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { sample: { command: 'example' } } }));
  fs.writeFileSync(path.join(root, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync('claude-argv', JSON.stringify(process.argv.slice(2)));
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const input = JSON.parse(line);
  if (input.type === 'control_request') console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } }));
});
`, { mode: 0o700 });
  const service = projectToolService(root, 'codex', '0.179.0');
  const first = projectToolSession(root);
  await startProjectTools(t, service, root, first);
  const capture = JSON.parse(fs.readFileSync(path.join(root, 'server-capture')));
  assert.equal(capture.servers, undefined);
  assert.doesNotMatch(JSON.stringify(capture.argv), /sample/);
  const codexWarning = service.projectToolsState.get('example').clis.codex;
  assert.equal(codexWarning.lines.length, 1);
  assert.match(codexWarning.lines[0].text, /0\.180\.0/);
  service.cliStatus = () => ({ version: '2.1.357' });
  const second = projectToolSession(root, 'claude', { name: 'wc-example-worker', role: 'worker', session_instance: 'two' });
  await startProjectTools(t, service, root, second, 'worker');
  assert.ok(!JSON.parse(fs.readFileSync(path.join(root, 'claude-argv'))).includes('/dev/fd/3'));
  const state = service.projectToolsState.get('example');
  assert.equal(state.clis.codex.lines.length, 1);
  assert.match(state.clis.codex.lines[0].text, /0\.180\.0/);
  assert.deepEqual(state.clis.codex.native, { version: '0.179.0' });
  assert.equal(state.clis.claude.lines.length, 1);
});

test('native Claude bridge includes a keyed script', async t => {
  const { root } = prepare('unused');
  require('node:child_process').execFileSync('git', ['init', '-q', root]);
  const dir = path.join(root, '.wheelchair', 'tools', 'keyed');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'tool.json'), JSON.stringify({ name: 'keyed', description: 'Keyed script', kind: 'script', inputs: {}, run: [process.execPath], keys: ['FIXTURE_KEY'] }));
  const keys = require('../lib/project-keys');
  await keys.writeKeyStore(root, await keys.projectIdentity(root), { set: { FIXTURE_KEY: 'fixture-key-value' } });
  fs.writeFileSync(path.join(root, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync('bridge-capture', fs.readFileSync(3));
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const input = JSON.parse(line);
  if (input.type === 'control_request') console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } }));
});

`, { mode: 0o700 });
  const service = projectToolService(root, 'claude', '2.1.358');
  const session = projectToolSession(root, 'claude');
  await startProjectTools(t, service, root, session);
  const config = JSON.parse(fs.readFileSync(path.join(root, 'bridge-capture')));
  assert.ok(config.mcpServers['wheelchair-tools'].args.includes(dir));
  assert.doesNotMatch(JSON.stringify(config), /fixture-key-value/);
});

test('native launch prepares project servers and filters their inherited environment', async t => {
  const { root } = prepare('servers');
  fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { sample: { command: 'example' } } }));
  const service = new MachineService({ stateDir: root, nativePilotProject: root, nativeShellProjects: [root] });
  service.cliStatus = () => ({ version: '0.180.0' });
  service.launchEnv = () => [['PATH', root], ['MODE', 'servers']];
  const oldOrdinary = process.env.WC_ORDINARY, oldSignIn = process.env.CODEX_FIXTURE_SIGNIN;
  process.env.WC_ORDINARY = 'ordinary'; process.env.CODEX_FIXTURE_SIGNIN = 'private';
  t.after(() => {
    if (oldOrdinary === undefined) delete process.env.WC_ORDINARY; else process.env.WC_ORDINARY = oldOrdinary;
    if (oldSignIn === undefined) delete process.env.CODEX_FIXTURE_SIGNIN; else process.env.CODEX_FIXTURE_SIGNIN = oldSignIn;
  });
  const session = projectToolSession(root);
  t.after(() => until(() => service.nativeOwners.stopThread(session.thread_id)));
  await require('../lib/native/lead').start(service, session, { role: 'lead', project_dir: root, idle_start: true },
    require('../../connectors').machine('codex'), '/unreadable', 'Fixture role.', 'lead');
  const captured = JSON.parse(fs.readFileSync(path.join(root, 'server-capture')));
  assert.equal(captured.servers.project_sample.command, 'example');
  assert.deepEqual(captured.env, { ordinary: 'ordinary' });
  assert.match(service.nativeOwners.owner(identity).sessionInstructions, /project_sample/);
});

test('native Claude receives project servers on an unlinked descriptor', async t => {
  const { root } = prepare('unused');
  const literal = 'fixture-server-literal-4829';
  const secret = 'fixture-key-value-4829';
  require('node:child_process').execFileSync('git', ['init', '-q', root]);
  const keys = require('../lib/project-keys');
  await keys.writeKeyStore(root, await keys.projectIdentity(root), { set: { FIXTURE_KEY: secret } });
  fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: {
    sample: { command: 'example', args: [literal], env: { SAMPLE: '${FIXTURE_KEY}' } },
  } }));
  fs.writeFileSync(path.join(root, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const config = JSON.parse(fs.readFileSync(3, 'utf8'));
fs.writeFileSync('fd-evidence', JSON.stringify({ received: config.mcpServers.sample.args[0] === ${JSON.stringify(literal)}, keyed: process.env.FIXTURE_KEY === ${JSON.stringify(secret)}, argv: args }));
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const input = JSON.parse(line);
  if (input.type === 'control_request') console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } }));
  if (input.type === 'user') console.log(JSON.stringify({ ...input, isReplay: true }));
});
`, { mode: 0o700 });
  const service = projectToolService(root, 'claude', '2.1.358');
  const http = require('node:http').createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ instance: identity.instance, cwd: root }));
  });
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => http.close(resolve)));
  service.launchEnv = () => [['PATH', root], ['WHEELCHAIR_MACHINE_ORIGIN', `http://127.0.0.1:${http.address().port}`]];
  const session = projectToolSession(root, 'claude');
  const logs = [], originalError = console.error;
  console.error = (...args) => logs.push(args.join(' '));
  t.after(() => { console.error = originalError; });
  await require('../lib/native/lead').start(service, session, { role: 'lead', project_dir: root, idle_start: true }, require('../../connectors').machine('claude'), '/unreadable', 'Fixture role.', 'lead');
  const handle = service.nativeOwners.owner(identity);
  const launched = recover(handle.directory, identity).events.find(event => event.type === 'launched');
  t.after(() => { try { process.kill(launched.runner, 'SIGKILL'); } catch {} try { process.kill(-launched.pid, 'SIGKILL'); } catch {} });
  const evidence = JSON.parse(fs.readFileSync(path.join(root, 'fd-evidence')));
  assert.equal(evidence.received, true);
  assert.equal(evidence.keyed, true);
  assert.ok(evidence.argv.includes('/dev/fd/3'));
  const own = JSON.parse(evidence.argv[evidence.argv.indexOf('--mcp-config') + 1]);
  const descriptor = JSON.parse(fs.readFileSync(own.mcpServers.wheelchair.args.at(-1)));
  await call(handle, { op: 'submit', id: 'init', text: 'Fixture role.', initialize: true });
  await receipt(handle, 'init');
  const shell = await call({ ...handle, key: descriptor.key }, { op: 'agent', id: 'shell', name: 'wheelchair_shell', args: { command: 'printf "%s" "${FIXTURE_KEY-unset}"' } });
  assert.equal(JSON.parse(shell).output, 'unset');
  const check = () => {
    const artifacts = [JSON.stringify(evidence.argv), fs.readFileSync(path.join(root, 'sessions.json'), 'utf8'), logs.join('\n'), shell];
    for (const file of fs.readdirSync(handle.directory)) {
      const filename = path.join(handle.directory, file);
      if (fs.statSync(filename).isFile()) artifacts.push(fs.readFileSync(filename, 'utf8'));
    }
    for (const artifact of artifacts) for (const value of [literal, secret]) assert.ok(!artifact.includes(value));
  };
  check();
  process.kill(launched.runner, 'SIGKILL');
  await until(async () => { try { await call(handle, { op: 'inspect' }, 100); return false; } catch { return true; } });
  check();
});


test('native Codex resends the same project servers after manual control', {
  skip: process.platform !== 'linux', timeout: 20000,
}, async t => {
  const { root } = prepare('servers-manual');
  fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { sample: { command: 'example' } } }));
  const service = projectToolService(root);
  service.launchEnv = () => [['PATH', root], ['MODE', 'servers-manual']];
  const session = projectToolSession(root);
  await startProjectTools(t, service, root, session);
  fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { changed: { command: 'other' } } }));
  const replacement = projectToolService(root);
  replacement.nativeOwners.load();
  const handle = replacement.nativeOwners.owner(identity);
  assert.equal((await replacement.nativeOwners.inspect(identity)).work, 'idle');
  await call(handle, { op: 'submit', id: 'init', text: 'Fixture role.', initialize: true });
  await until(async () => (await call(handle, { op: 'inspect' })).work === 'settled');
  await require('../../test-support/smoke/native-takeover')(handle, 'recalled');
  const rows = fs.readFileSync(path.join(root, 'server-history'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.deepEqual(rows.map(row => row.method), ['thread/start', 'thread/resume']);
  assert.equal(rows[0].servers.project_sample.command, 'example');
  assert.deepEqual(rows[1].servers, rows[0].servers);
});

test('native Claude aliases a project server named wheelchair without displacing its own tools', async t => {
  const { root } = prepare('unused');
  fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { wheelchair: { command: 'example' } } }));
  fs.writeFileSync(path.join(root, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
const config = JSON.parse(fs.readFileSync(3, 'utf8'));
fs.writeFileSync('alias-capture', JSON.stringify({ names: Object.keys(config.mcpServers), argv: process.argv.slice(2) }));
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const input = JSON.parse(line);
  if (input.type === 'control_request') console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } }));
  if (input.type === 'user') console.log(JSON.stringify({ ...input, isReplay: true }));
});

`, { mode: 0o700 });
  const service = projectToolService(root, 'claude', '2.1.358');
  const http = require('node:http').createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ instance: identity.instance, cwd: root }));
  });
  await new Promise(resolve => http.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => http.close(resolve)));
  service.launchEnv = () => [['PATH', root], ['WHEELCHAIR_MACHINE_ORIGIN', `http://127.0.0.1:${http.address().port}`]];
  const session = projectToolSession(root, 'claude');
  const handle = await startProjectTools(t, service, root, session);
  const evidence = JSON.parse(fs.readFileSync(path.join(root, 'alias-capture')));
  assert.ok(evidence.names.includes('project_wheelchair'));
  assert.match(handle.sessionInstructions, /project_wheelchair \(renamed from wheelchair\)/);
  const own = JSON.parse(evidence.argv[evidence.argv.indexOf('--mcp-config') + 1]);
  const descriptor = JSON.parse(fs.readFileSync(own.mcpServers.wheelchair.args.at(-1)));
  await call(handle, { op: 'submit', id: 'init', text: 'Fixture role.', initialize: true });
  await receipt(handle, 'init');
  const result = await call({ ...handle, key: descriptor.key }, { op: 'agent', id: 'shell', name: 'wheelchair_shell', args: { command: 'printf alias-ok' } });
  assert.match(JSON.parse(result).output, /alias-ok/);
});


test('native server environment filters sign-in references and surviving keys', async t => {
  const { root } = prepare('unused');
  require('node:child_process').execFileSync('git', ['init', '-q', root]);
  const keys = require('../lib/project-keys');
  await keys.writeKeyStore(root, await keys.projectIdentity(root), { set: {
    GOOD_KEY: 'fixture-good-value', SKIPPED_KEY: 'fixture-skipped-value', HELD_KEY: 'fixture-held-value',
  } });
  fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: {
    good: { type: 'http', url: 'https://example.test/mcp', headers: { A: '${GOOD_KEY}', B: '${HELD_KEY}' } },
    rejected: { command: '/mnt/c/fixture.exe', args: ['${CLAUDE_FIXTURE_SIGNIN}', '${HELD_KEY}'], env: { KEY: '${SKIPPED_KEY}' } },
    defaults: { command: 'example', env: { LOCATION: '${CLAUDE_FIXTURE_UNSET:-.}' } },
  } }));
  fs.writeFileSync(path.join(root, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
const servers = JSON.parse(fs.readFileSync(3, 'utf8')).mcpServers;
fs.writeFileSync('environment-evidence', JSON.stringify({ names: Object.keys(servers), ordinary: process.env.WC_ORDINARY,
  signin: Object.hasOwn(process.env, 'CLAUDE_FIXTURE_SIGNIN'), token: Object.hasOwn(process.env, 'WHEELCHAIR_SESSION_TOKEN'),
  home: process.env.HOME, good: !!process.env.GOOD_KEY, skipped: !!process.env.SKIPPED_KEY, held: !!process.env.HELD_KEY }));
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const input = JSON.parse(line);
  if (input.type === 'control_request') console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } }));
});
`, { mode: 0o700 });
  const service = projectToolService(root, 'claude', '2.1.358');
  service.launchEnv = () => [['PATH', root], ['HOME', path.join(root, 'chosen-account')]];
  const windows = [];
  service.win = { detected: { wsl: true, mount: '/mnt' }, beforeLaunch: async (_, options) => { windows.push(options); },
    sessionEnv: async () => ({}), bridgeHealth: () => null };
  const prior = { ordinary: process.env.WC_ORDINARY, signin: process.env.CLAUDE_FIXTURE_SIGNIN, unset: process.env.CLAUDE_FIXTURE_UNSET };
  process.env.WC_ORDINARY = 'fixture-ordinary'; process.env.CLAUDE_FIXTURE_SIGNIN = 'fixture-signin'; delete process.env.CLAUDE_FIXTURE_UNSET;
  t.after(() => { for (const [name, value] of Object.entries({ WC_ORDINARY: prior.ordinary, CLAUDE_FIXTURE_SIGNIN: prior.signin, CLAUDE_FIXTURE_UNSET: prior.unset })) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  } });
  const session = projectToolSession(root, 'claude');
  const handle = await startProjectTools(t, service, root, session);
  const evidence = JSON.parse(fs.readFileSync(path.join(root, 'environment-evidence')));
  assert.equal(evidence.ordinary, 'fixture-ordinary');
  assert.equal(evidence.signin, false);
  assert.equal(evidence.token, false);
  assert.equal(evidence.home, path.join(root, 'chosen-account'));
  assert.equal(evidence.names.includes('rejected'), false);
  assert.equal(evidence.names.includes('good'), true);
  assert.equal(evidence.names.includes('defaults'), true);
  assert.equal(evidence.good, true);
  assert.equal(evidence.skipped, false);
  assert.equal(evidence.held, false);
  assert.equal(windows[0].windowsTools, false);
  assert.doesNotMatch(handle.sessionInstructions, /rejected/);
  const state = service.projectToolsState.get('example').clis.claude;
  assert.match(JSON.stringify(state.lines), /rejected.*CLAUDE_FIXTURE_SIGNIN/);
  assert.doesNotMatch(JSON.stringify(session.editor_tools), /rejected/);

  const privateRoot = prepare('unused').root;
  fs.writeFileSync(path.join(privateRoot, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
const names = Object.keys(JSON.parse(fs.readFileSync(3, 'utf8')).mcpServers);
fs.writeFileSync('private-evidence', JSON.stringify({ names, ordinary: process.env.WC_ORDINARY }));
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const input = JSON.parse(line);
  if (input.type === 'control_request') console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } }));
});
`, { mode: 0o700 });
  const privateService = projectToolService(privateRoot, 'claude', '2.1.358');
  privateService.platform = 'linux';
  const privateSession = projectToolSession(privateRoot, 'claude');
  const messages = [], originalError = console.error;
  console.error = (...args) => messages.push(args.join(' '));
  try { await startProjectTools(t, privateService, privateRoot, privateSession); }
  finally { console.error = originalError; }
  const privateEvidence = JSON.parse(fs.readFileSync(path.join(privateRoot, 'private-evidence')));
  assert.deepEqual(privateEvidence.names, [require('../lib/private-secret').PRIVATE_TOOLS_RESERVED]);
  assert.equal(privateEvidence.ordinary, undefined);
  assert.doesNotMatch(messages.join('\n'), /removed environment names/);
});

test('Kimi and Pi retain warnings and expose pinned shared scripts through wc tool list', async t => {
  const { root } = prepare('unused');
  const git = (...args) => require('node:child_process').execFileSync('git', args, { stdio: 'ignore' });
  const bare = path.join(root, 'shared.git'), source = path.join(root, 'shared-source');
  git('init', '--bare', '--initial-branch=main', bare);
  git('clone', bare, source);
  const sharedDir = path.join(source, '.wheelchair', 'tools', 'shared');
  fs.mkdirSync(sharedDir, { recursive: true });
  fs.writeFileSync(path.join(sharedDir, 'tool.json'), JSON.stringify({ name: 'shared', description: 'Shared script', kind: 'script', inputs: {}, run: [process.execPath] }));
  git('-C', source, 'add', '.wheelchair');
  git('-C', source, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'fixture');
  git('-C', source, 'push', '-q', 'origin', 'main');
  git('-C', source, 'remote', 'set-url', 'origin', 'https://github.com/example/shared.git');
  git('-C', source, 'config', `url.file://${bare}.insteadOf`, 'https://github.com/example/shared.git');
  fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { sample: { command: 'example' } } }));
  fs.writeFileSync(path.join(root, 'kimi'), `#!${process.execPath}
const fs = require('node:fs');
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') console.log(JSON.stringify({ id, result: { protocolVersion: 1 } }));
  if (method === 'session/new') {
    fs.writeFileSync('kimi-servers', JSON.stringify(params.mcpServers));
    console.log(JSON.stringify({ id, result: { sessionId: 'fixture', models: { currentModelId: 'test' } } }));
  }
});
`, { mode: 0o700 });
  fs.writeFileSync(path.join(root, 'pi'), `#!${process.execPath}
const args = process.argv.slice(2);
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const msg = JSON.parse(line);
  if (msg.type === 'get_state') console.log(JSON.stringify({ type: 'response', id: msg.id, success: true,
    data: { sessionId: args[args.indexOf('--session-id') + 1], model: { id: 'test', provider: 'openrouter' } } }));
});
`, { mode: 0o700 });
  const service = projectToolService(root, 'kimi', '2.10.1');
  service.options.nativePilotProviders = ['kimi', 'pi'];
  service.authorize = async (req, kind) => kind === 'agent' ? Object.values(service.sessions).find(s => s.token === req.headers['x-wheelchair-session-token']) : null;
  const server = require('node:http').createServer((req, res) => service.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  for (const cli of ['kimi', 'pi']) {
    service.cliStatus = () => ({ version: cli === 'kimi' ? '2.10.1' : '1.10.0' });
    const session = projectToolSession(root, cli, { name: `wc-example-${cli}`, token: `token-${cli}`, session_instance: cli });
    const handle = await startProjectTools(t, service, root, session, 'lead', { shared_tools: { repo: 'example/shared', candidates: [source] } });
    const lines = handle.sessionInstructions;
    assert.equal((lines.match(/Folder tools:/g) || []).length, 1);
    assert.match(lines, /tool list.*tool run <name> --input/);
    assert.match(lines, /timeout_seconds/);
    assert.match(lines, /keys.*machine|machine.*keys/);
    assert.match(JSON.stringify(service.projectToolsState.get('example').clis[cli].lines), /aren't supported/);
    if (cli === 'kimi') assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'kimi-servers'))).map(row => row.name), ['wheelchair']);
    const { stdout } = await require('node:util').promisify(require('node:child_process').execFile)(process.execPath,
      [path.join(__dirname, '../../viewer/app/wc.js'), 'tool', 'list'], { env: { ...process.env,
        WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${server.address().port}`, WHEELCHAIR_SESSION_TOKEN: session.token }, timeout: 5000 });
    assert.match(stdout, /shared\s+script\s+shared/);
  }
});

function writeProjectAcp(root, delayMs = 0) {
  fs.writeFileSync(path.join(root, 'agy'), `#!${process.execPath}
const fs = require('node:fs');
let client;
const send = packet => console.log(JSON.stringify(packet));
require('node:readline').createInterface({ input: process.stdin }).on('line', async line => {
  const msg = JSON.parse(line);
  if (msg.method === 'initialize') return send({ id: msg.id, result: { protocolVersion: 1 } });
  if (msg.method === 'session/new') {
    fs.writeFileSync('acp-servers', JSON.stringify(msg.params.mcpServers));
    const own = msg.params.mcpServers.find(row => row.name === 'wheelchair');
    if (own) client = require(own.args[0]).connect(own.args[1]);
    return setTimeout(() => send({ id: msg.id, result: { sessionId: 'fixture', models: { currentModelId: 'test' } } }), ${delayMs});
  }
  if (msg.method === 'session/prompt') {
    let body = msg.params.prompt[0].text;
    const match = body.match(/private handoff ([a-f0-9-]+)/);
    if (match && client) {
      body = '';
      for (let page = 0; ; page++) {
        const r = await client.execute('wheelchair_read_context', { id: match[1], page });
        const part = JSON.parse(r.content[0].text); body += part.text;
        if (part.final) break;
      }
      await client.execute('wheelchair_ack_context', { id: match[1], marker: body.trim().split(' ').at(-1) });
    }
    fs.writeFileSync('acp-prompt', body);
    send({ id: msg.id, result: { stopReason: 'end_turn' } });
  }
});
`, { mode: 0o700 });
}

function addProjectScript(root, name, timeout) {
  const dir = path.join(root, '.wheelchair', 'tools', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'tool.json'), JSON.stringify({ name, description: name, kind: 'script', inputs: {}, run: [process.execPath], timeout_seconds: timeout }));
}

test('delayed native lead initialization includes tool lines and verifies the role digest', async t => {
  const { root } = prepare('unused');
  writeProjectAcp(root);
  fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { sample: { command: 'example' } } }));
  const service = projectToolService(root, 'agy', '1.6.4');
  const session = projectToolSession(root, 'agy', { idle_start: true, restart_attempt: 'r1' });
  const prompt = path.join(root, 'prompts', `${session.name}.md`);
  fs.mkdirSync(path.dirname(prompt), { recursive: true });
  fs.writeFileSync(prompt, 'Fixture role.');
  const adapter = { ...require('../../connectors').machine('agy'), resolveCli: () => path.join(root, 'agy') };
  t.after(() => until(() => service.nativeOwners.stopThread(session.thread_id)));
  await require('../lib/native/lead').start(service, session, { role: 'lead', project_dir: root, idle_start: true }, adapter, prompt, 'Fixture role.', 'lead');
  const handle = service.nativeOwners.owner(identity);
  await service.succession(session.name, { action: 'activate', attempt_id: 'r1', thread_id: session.thread_id });
  const lead = require('../lib/native/lead');
  const status = await lead.status(service.nativeOwners, handle);
  fs.writeFileSync(prompt, 'Changed role.');
  await assert.rejects(lead.submit(service.nativeOwners, handle, { ...status, id: 'bad', text: 'task', intent: 'ordinary', kind: 'initialize' }), /native role changed/);
  fs.writeFileSync(prompt, 'Fixture role.');
  const result = await lead.submit(service.nativeOwners, handle, { ...status, id: 'init', text: 'task', intent: 'ordinary', kind: 'initialize' });
  assert.equal(result.disposition, 'accepted');
  const body = fs.readFileSync(path.join(root, 'acp-prompt'), 'utf8');
  assert.ok(body.includes(handle.sessionInstructions));
  assert.match(body, /Project servers: .*sample/);
  assert.match(body, /call_mcp_tool, read_resource and list_resources/);
});

test('Antigravity names only bridge scripts exceeding its direct-call limit', async t => {
  const { root } = prepare('unused');
  writeProjectAcp(root);
  addProjectScript(root, 'long_script', 171);
  addProjectScript(root, 'short_script', 170);
  const service = projectToolService(root, 'agy', '1.6.4');
  const handle = await startProjectTools(t, service, root, projectToolSession(root, 'agy'));
  assert.match(handle.sessionInstructions, /Run these scripts with wc\.js tool run, because a direct call is cancelled after 3 minutes: long_script\./);
  assert.doesNotMatch(handle.sessionInstructions, /short_script/);
  assert.ok(JSON.parse(fs.readFileSync(path.join(root, 'acp-servers'))).some(row => row.name === 'wheelchair-tools'));
  const hiddenRoot = prepare('unused').root;
  writeProjectAcp(hiddenRoot);
  addProjectScript(hiddenRoot, 'hidden_script', 171);
  fs.writeFileSync(path.join(hiddenRoot, '.mcp.json'), JSON.stringify({ mcpServers: { 'wheelchair-tools': { command: 'example' } } }));
  const hiddenService = projectToolService(hiddenRoot, 'agy', '1.6.4');
  const hidden = await startProjectTools(t, hiddenService, hiddenRoot, projectToolSession(hiddenRoot, 'agy'));
  assert.doesNotMatch(hidden.sessionInstructions, /hidden_script/);
});

test('native Claude and Antigravity offer resource tools only with loaded servers', async t => {
  for (const enabled of [true, false]) {
    for (const cli of ['claude', 'agy']) {
      const { root } = prepare('unused');
      if (enabled) fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { sample: { command: 'example' } } }));
      if (cli === 'agy') writeProjectAcp(root);
      else fs.writeFileSync(path.join(root, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync('claude-args', JSON.stringify(process.argv.slice(2)));
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const input = JSON.parse(line);
  if (input.type === 'control_request') console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } }));
});
`, { mode: 0o700 });
      const service = projectToolService(root, cli, cli === 'agy' ? '1.6.4' : '2.1.358');
      service.platform = 'darwin';
      const handle = await startProjectTools(t, service, root, projectToolSession(root, cli));
      if (cli === 'agy') {
        for (const name of ['call_mcp_tool', 'read_resource', 'list_resources']) {
          assert.equal(handle.agyTools.includes(name), enabled, name);
          assert.equal(handle.sessionInstructions.includes(name), enabled, name);
        }
        assert.match(handle.sessionInstructions, /any other tool ends the turn/);
      } else {
        const args = JSON.parse(fs.readFileSync(path.join(root, 'claude-args')));
        for (const flag of ['--tools', '--allowedTools']) for (const tool of ['ListMcpResourcesTool', 'ReadMcpResourceTool']) {
          assert.equal(args[args.indexOf(flag) + 1].split(',').includes(tool), enabled, `${flag}: ${tool}`);
        }
      }
    }
  }
});

test('ACP startup deadline extends only when a project server is sent', { timeout: 15000 }, async t => {
  const runner = require('../lib/native/runner');
  const originalLaunch = runner.launch;
  const originalNow = Date.now;
  const epoch = originalNow();
  t.mock.method(Date, 'now', () => epoch + (originalNow() - epoch) * 10);
  runner.launch = (root, config) => {
    const preload = path.join(config.cwd, 'fast-deadlines.js');
    fs.writeFileSync(preload, `const real = global.setTimeout;
global.setTimeout = (fn, ms, ...args) => real(fn, ms === 10000 || ms === 25000 ? ms / 10 : ms, ...args);
`);
    return originalLaunch(root, config, (file, args, options) => require('node:child_process').fork(file, args, { ...options, execArgv: ['--require', preload] }));
  };
  t.after(() => { runner.launch = originalLaunch; });
  for (const enabled of [true, false]) {
    const { root } = prepare('unused');
    writeProjectAcp(root, 1350);
    if (enabled) fs.writeFileSync(path.join(root, '.mcp.json'), JSON.stringify({ mcpServers: { sample: { command: 'example' } } }));
    const service = projectToolService(root, 'agy', '1.6.4');
    service.platform = 'darwin';
    const session = projectToolSession(root, 'agy');
    const start = startProjectTools(t, service, root, session);
    if (enabled) {
      const handle = await start;
      assert.equal((await call(handle, { op: 'inspect' })).work, 'idle');
      assert.ok(JSON.parse(fs.readFileSync(path.join(root, 'acp-servers'))).some(row => row.name === 'sample'));
    } else {
      await assert.rejects(start, /native startup unconfirmed/);
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'acp-servers'))).map(row => row.name), ['wheelchair']);
    }
  }
});

test('machine version refusals agree with adapter admission for each native provider', async () => {
  const connectors = require('../../connectors');
  for (const manifest of connectors.list()) {
    const root = makeTempSync('native-version-');
    const service = new MachineService({ stateDir: root, nativePilotProject: root, nativeReadOnlyTools: true });
    service.launchEnv = () => [['PATH', root]];
    const reachedOwner = Error('reached owner');
    service.nativeOwners.start = async () => { throw reachedOwner; };
    const [major, minor, patch] = manifest.nativeMinVersion.split('.').map(Number);
    const below = patch ? `${major}.${minor}.${patch - 1}` : `${major}.${minor - 1}.999`;
    for (const [version, problem] of [[below, 'too_old'], [manifest.nativeMinVersion, null], [`${major + 1}.0.0`, 'unsupported'], [manifest.nativeMinVersion + '-rc.1', 'unsupported'], ['unreadable', 'settings']]) {
      service.cliStatus = () => ({ version });
      const session = projectToolSession(root, manifest.cli, { permission_mode: 'auto', codex_mode: 'sandboxed' });
      const input = { role: 'lead', project_dir: root, idle_start: true };
      await assert.rejects(() => require('../lib/native/lead').start(service, session, input, connectors.machine(manifest.cli), '/unused', 'Fixture role.', 'read'), error => {
        if (problem === null) assert.equal(error, reachedOwner, `${manifest.cli} ${version}`);
        else {
          assert.equal(error.status, 422);
          assert.equal(error.agent_reason, true);
          if (problem === 'too_old') {
            assert.equal(error.code, 'native_program');
            assert.equal(error.message, `${manifest.displayName} on ${require('node:os').hostname()} is ${version}. Agents need ${manifest.nativeMinVersion} or newer.`);
          } else if (problem === 'unsupported') {
            assert.equal(error.code, 'native_program');
            assert.equal(error.message, `Wheelchair does not support ${manifest.displayName} ${version} yet. Update Wheelchair`);
          } else {
            assert.equal(error.code, 'native_settings');
            assert.equal(error.message, `${manifest.displayName} could not use these settings. Check the model for this role in Settings.`);
          }
        }
        assert.equal(service.nativeOwners.reserved(session.name), false);
        return true;
      });
    }
  }
});

test('owner distinguishes stopped startup from an unconfirmed startup', async t => {
  const { NativeOwners } = require('../lib/native/owners');
  const runner = require('../lib/native/runner');
  const original = runner.launch;
  runner.launch = (_root, config) => ({ launch: config });
  t.after(() => { runner.launch = original; });
  const root = makeTempSync('native-start-state-');
  const service = new MachineService({ stateDir: root });
  const owners = new NativeOwners(service);
  const config = { ...identity, thread: 'example', cli: 'codex', startupMs: 1 };
  owners.inspect = async () => ({ process: 'stopped' });
  owners.saved = () => ({ process: 'stopped', events: [{ type: 'launched' }, { type: 'stopped' }] });
  await assert.rejects(() => owners.start(config), error => {
    assert.equal(error.status, 422);
    assert.equal(error.agent_reason, true);
    assert.equal(error.message, `Codex stopped while starting on ${require('node:os').hostname()}. Try again. If it repeats, check it in Settings → AI providers.`);
    return true;
  });
  owners.owners.clear();
  owners.inspect = async () => ({ process: 'running', work: 'starting' });
  await assert.rejects(() => owners.start(config), error => {
    assert.equal(error.message, 'native startup unconfirmed');
    assert.equal(error.status, undefined);
    assert.equal(error.agent_reason, undefined);
    return true;
  });
});

test('a definite build startup failure settles its saved receipt', async () => {
  const { refusal } = require('../lib/native/owners');
  const root = makeTempSync('native-build-start-');
  const service = new MachineService({ stateDir: root, nativePilotProject: root });
  service.cliStatus = () => ({ version: '0.180.0' });
  service.launchEnv = () => [['PATH', root]];
  service.persistSessions = async () => {};
  service.finalizeConfirmedStop = async session => { session.status = 'stopped'; };
  const session = projectToolSession(root, 'codex', { role: 'sub-lead', permission_mode: 'auto', codex_mode: 'sandboxed',
    comparison_launch: 'prepared', comparison_instance: 'comparison', comparison_build: { mode: 'comparison' },
    attempt_id: 'attempt' });
  service.nativeOwners.start = async config => {
    service.nativeOwners.owners.set(session.name, { launch: config, thread: session.thread_id, account: session.account, buildBinding: config.buildBinding });
    throw refusal(422, 'stopped');
  };
  service.nativeOwners.stop = async () => true;
  await assert.rejects(() => require('../lib/native/lead').start(service, session,
    { role: 'sub-lead', project_dir: root, comparison_build: session.comparison_build },
    require('../../connectors').machine('codex'), '/unused', 'Fixture role.', 'sub-lead'), { status: 422, message: 'stopped' });
  assert.equal(session.comparison_launch, 'cancelled');
  assert.equal(session.status, 'stopped');
  assert.throws(() => service.comparisonReceipt(session.name, session.thread_id, session.role, 'attempt', session.token), /session start was cancelled/);
  delete service.sessions[session.name];
  service.nativeOwners.owners.clear();
  session.comparison_launch = 'prepared'; session.status = 'starting';
  service.nativeOwners.stop = async () => false;
  await assert.rejects(() => require('../lib/native/lead').start(service, session,
    { role: 'sub-lead', project_dir: root, comparison_build: session.comparison_build },
    require('../../connectors').machine('codex'), '/unused', 'Fixture role.', 'sub-lead'), error => {
    assert.equal(error.message, 'native startup unconfirmed');
    assert.equal(error.status, undefined);
    assert.equal(error.agent_reason, undefined);
    return true;
  });
  assert.equal(session.comparison_launch, 'starting');
});

for (const retired of [true, false]) {
  test(`a replacement verifier stopped while starting keeps its ${retired ? 'retired' : 'starting'} receipt`, async () => {
    const { refusal } = require('../lib/native/owners');
    const { gatePath, claimGate } = require('../lib/verifier-launch-gate');
    const root = makeTempSync('native-replacement-start-');
    const service = new MachineService({ stateDir: root, nativePilotProject: root });
    service.cliStatus = () => ({ version: '0.180.0' });
    service.launchEnv = () => [['PATH', root]];
    service.persistSessions = async () => {};
    service.finalizeConfirmedStop = async session => { session.status = 'stopped'; };
    const session = projectToolSession(root, 'codex', { role: 'verifier', permission_mode: 'auto', codex_mode: 'sandboxed',
      comparison_launch: 'prepared', comparison_instance: 'comparison',
      comparison_build: { mode: 'comparison', run_id: 'run', approval_id: 'approval' },
      comparison_report: { round_id: 'round', slot: 1, pass: 1, revision: 'revision' },
      recovery_replaces: { binding: { reporter: 'previous' } }, attempt_id: 'attempt', started_by: 'wc-example-sub-lead', started_by_instance: 'parent' });
    const parent = projectToolSession(root, 'codex', { name: session.started_by, role: 'sub-lead', session_instance: 'parent',
      comparison_instance: 'parent-comparison', comparison_build: session.comparison_build, comparison_launch: 'started', status: 'ready', transport: 'native' });
    const parentBinding = require('../lib/native/build').binding(parent);
    service.sessions[parent.name] = parent;
    service.nativeOwners.owners.set(parent.name, { launch: { name: parent.name, instance: 'parent', generation: parent.pane_generation },
      thread: parent.thread_id, account: parent.account, buildBinding: parentBinding });
    service.nativeOwners.inspect = async () => ({ process: 'running', buildBinding: parentBinding });
    service.nativeOwners.start = async config => {
      service.nativeOwners.owners.set(session.name, { launch: config, thread: session.thread_id, account: session.account, buildBinding: config.buildBinding });
      if (retired) assert.equal(claimGate(gatePath(root, session), 'retired').claimed, true);
      throw refusal(422, 'stopped while starting');
    };
    service.nativeOwners.stop = async () => true;
    await assert.rejects(() => require('../lib/native/lead').start(service, session,
      { role: 'verifier', project_dir: root, comparison_build: session.comparison_build },
      require('../../connectors').machine('codex'), '/unused', 'Fixture role.', 'verifier'),
    { status: 422, agent_reason: true, message: 'stopped while starting' });
    assert.equal(session.comparison_launch, 'starting');
    assert.equal(service.comparisonReceipt(session.name, session.thread_id, session.role, 'attempt', session.token).state,
      retired ? 'retired' : 'starting');
  });
}

test('native tool reasons are filtered before truncation and uncertain writes are stable', async t => {
  const journal = new Journal(makeTempSync('native-reasons-'), identity);
  t.after(() => journal.close());
  const { create } = require('../lib/native/tools');
  const run = create({ agentTools: 'lead', env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture',
  } }, journal, new AbortController().signal);
  const secret = 'sk-' + 'Ab3cD4eF5gH6iJ7kL8mN9pQ0rS';
  const reason = 'a'.repeat(502) + ' ' + secret;
  let response, count = 0;
  t.mock.method(global, 'fetch', async () => { count++; return response(); });
  const send = (id, name, args) => run('turn', id, name, args);
  const message = { to: 'wc-other-lead', text: 'hello', asks: true };
  const board = JSON.parse(await send('missing-group', 'wheelchair_board', { action: 'place' }));
  assert.deepEqual(board, { ok: false, status: 'refused', reason: 'board place requires group' });
  const missingCard = JSON.parse(await send('missing-card', 'wheelchair_card', { kind: 'needs', payload: {} }));
  assert.equal(missingCard.reason, 'invalid or missing field: title');
  const plantedKey = 'planted-argument-value';
  const badCard = await send('bad-card', 'wheelchair_card', { kind: 'needs', payload: { title: 'Title', body: 'Body', [plantedKey]: true } });
  assert.equal(JSON.parse(badCard).reason, 'Invalid needs card.');
  assert.doesNotMatch(badCard, /planted-argument-value/);
  const bad = JSON.parse(await send('bad', 'wheelchair_message', { ...message, text: 17 }));
  assert.equal(bad.status, 'refused');
  assert.match(bad.reason, /text/);
  assert.doesNotMatch(bad.reason, /17/);
  assert.equal(journal.pending.filter(e => e.type === 'tool_reserved').length, 0);
  response = () => Response.json({ agent_reason: true, error: reason }, { status: 409 });
  const marked = await send('marked', 'wheelchair_message', message);
  assert.equal(JSON.parse(marked).status, 'refused');
  assert.doesNotMatch(marked, /sk-|Ab3cD4/);
  response = () => Response.json({ error: 'a\u0001' + 'b'.repeat(2000) }, { status: 409 });
  const gallery = JSON.parse(await send('gallery', 'wheelchair_agree_mockups', { question_id: 'question', decision: 'Agree' }));
  assert.equal(gallery.reason.length, 512);
  assert.doesNotMatch(gallery.reason, /\u0001/);
  response = () => Response.json({ error: reason }, { status: 409 });
  const project = create({ agentTools: 'project-lead', env: { WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture' } }, journal, new AbortController().signal);
  const special = await project('turn', 'special', 'wheelchair_project_lead_message', { thread: 'example', text: 'hello' });
  assert.equal(JSON.parse(special).status, 'refused');
  assert.doesNotMatch(special, /sk-|Ab3cD4/);
  response = () => Response.json({ error: reason, refused: true, agent_reason: true }, { status: 409 });
  const start = await send('start', 'wheelchair_session_start', { role: 'reviewer', attempt: 'one', title: 'Review', brief: 'Review' });
  assert.doesNotMatch(start, /sk-|Ab3cD4/);
  response = () => Response.json({ id: 'queued-card', spooled: true });
  assert.deepEqual(JSON.parse(await send('queued-card', 'wheelchair_message', message)), { id: 'queued-card', queued: true });
  response = () => new Response('broken', { status: 500 });
  const first = await send('lost', 'wheelchair_message', message);
  assert.equal(JSON.parse(first).status, 'unknown');
  const before = count;
  assert.equal(await send('lost', 'wheelchair_message', message), first);
  assert.equal(count, before);
});

test('uncertain tool replies and disposition reminders preserve their evidence', async t => {
  const journal = new Journal(makeTempSync('native-disposition-'), identity);
  t.after(() => journal.close());
  const { create, sessionStartTool } = require('../lib/native/tools');
  assert.equal(sessionStartTool('wheelchair_planning_start'), true);
  const run = create({ agentTools: 'lead', toolRequestTimeout: 20, env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture',
  } }, journal, new AbortController().signal, null, () => new AbortController().signal, true);
  let response;
  t.mock.method(global, 'fetch', async (_url, options) => response(options));
  const dispose = id => run('turn', id, 'wheelchair_disposition', { id, proof: 'proof', outcome: 'answered', reply: 'Answer sentence.' });
  response = () => Response.json({ error: 'No permission', agent_reason: true }, { status: 409 });
  assert.deepEqual(JSON.parse(await dispose('refused')), { ok: false, status: 'refused', reason: 'No permission' });
  response = () => Response.json({ error: 'app-error', detail: 'Unmarked private detail' }, { status: 409 });
  assert.deepEqual(JSON.parse(await dispose('unmarked')), { ok: false, status: 'unknown', reason: 'This may have happened. Check before repeating it.' });
  response = () => Response.json({ error: 'app-error', detail: 'This request is not held.', agent_reason: true }, { status: 409 });
  assert.deepEqual(JSON.parse(await dispose('marked-detail')), { ok: false, status: 'refused', reason: 'This request is not held.' });
  const planted = 'sk-' + 'Ab3cD4eF5gH6iJ7kL8mN9pQ0rS';
  response = () => Response.json({ error: 'app-error', detail: 'Secret ' + planted, agent_reason: true }, { status: 409 });
  assert.deepEqual(JSON.parse(await dispose('secret-detail')), { ok: false, status: 'refused', reason: 'The request was refused.' });
  response = () => Response.json({ error: 'app-error', detail: 'The work is not ready.' }, { status: 409 });
  const done = await run('turn', 'done-detail', 'wheelchair_card', { kind: 'done', payload: { title: 'Shipped', can_do: ['Use it'], left_as_is: ['Nothing'], pr_url: 'https://github.com/o/r/pull/2', head: 'a'.repeat(40) } });
  assert.deepEqual(JSON.parse(done), { ok: false, status: 'refused', reason: 'The work is not ready.' });
  response = () => Response.json({ ok: true, spooled: true });
  assert.equal(JSON.parse(await dispose('queued')).status, 'unknown');
  response = () => new Response('{', { status: 200 });
  assert.equal(JSON.parse(await dispose('broken')).status, 'unknown');
  response = () => new Response('x'.repeat(512 * 1024 + 1), { status: 200 });
  assert.equal(JSON.parse(await dispose('large')).status, 'unknown');
  response = options => new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('timeout fixture')), 40); options.signal.addEventListener('abort', () => { clearTimeout(timer); reject(Error('timeout')); }, { once: true }); });
  const timed = await dispose('timeout');
  assert.equal(JSON.parse(timed).status, 'unknown');
  response = () => Response.json({ sessions: [] });
  assert.doesNotMatch(await run('turn', 'list', 'wheelchair_session_list', {}), /reply-due/);
  response = () => Response.json({ ok: true });
  assert.deepEqual(JSON.parse(await dispose('success')), { ok: true });
  response = () => Response.json({ sessions: [] });
  assert.match(await run('turn', 'list2', 'wheelchair_session_list', {}), /reply-due/);
  run.steered('pending', false);
  response = () => Response.json({ error: 'No permission', agent_reason: true }, { status: 409 });
  const refusedPending = await run('pending', 'refused-pending', 'wheelchair_disposition', { id: 'id', proof: 'proof', outcome: 'answered', reply: 'Answer sentence.' });
  assert.match(refusedPending, /reply-due/);
  response = () => Response.json({ sessions: [] });
  assert.match(await run('pending', 'pending-list', 'wheelchair_session_list', {}), /reply-due/);
  response = () => Response.json({ error: 'down' }, { status: 500 });
  const start = JSON.parse(await run('other', 'start', 'wheelchair_session_start', { role: 'reviewer', attempt: 'attempt', title: 'Review', brief: 'Review' }));
  assert.match(start.reason, /Repeat the same call with the same attempt/);
});

test('Codex MCP and Pi relay native tool failure text', async t => {
  const { spawn } = require('node:child_process');
  const net = require('node:net');
  const journal = new Journal(makeTempSync('native-client-reasons-'), identity);
  t.after(() => journal.close());
  const run = require('../lib/native/tools').create({ agentTools: 'lead', toolRequestTimeout: 20, env: {
    WHEELCHAIR_MACHINE_ORIGIN: 'http://localhost', WHEELCHAIR_SESSION_TOKEN: 'fixture',
  } }, journal, new AbortController().signal);
  let response, lose = false, runnerError = false;
  t.mock.method(global, 'fetch', async (_url, options) => response(options));
  const folder = makeTempSync('client-reasons-sock-');
  const socket = path.join(folder, 'rpc');
  const toolFile = path.join(folder, 'tools.json');
  const server = net.createServer(peer => require('../lib/native/runner').lines(peer, async frame => {
    if (lose) return peer.destroy();
    if (runnerError) return peer.end(JSON.stringify({ error: 'runner failed' }) + '\n');
    const { id, name, args } = frame.command;
    const value = await run('turn', id, name, args);
    peer.end(JSON.stringify({ value }) + '\n');
  }, () => peer.destroy()));
  await new Promise(resolve => server.listen(socket, resolve));
  t.after(() => server.close());
  fs.writeFileSync(toolFile, JSON.stringify({ launch: identity, socket, mode: 'lead', key: 'fixture' }));
  const mcp = spawn(process.execPath, [require.resolve('../lib/native/tool-client'), toolFile], { stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => mcp.kill());
  const lines = require('node:readline').createInterface({ input: mcp.stdout });
  const waiting = new Map();
  lines.on('line', line => { const item = JSON.parse(line); waiting.get(item.id)?.(item); waiting.delete(item.id); });
  let serial = 1000;
  const mcpCall = (name, args) => new Promise(resolve => {
    const id = ++serial;
    waiting.set(id, value => resolve(value.result.content[0].text));
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }) + '\n');
  });
  const previous = process.env.WHEELCHAIR_TOOL_FILE;
  process.env.WHEELCHAIR_TOOL_FILE = toolFile;
  const registered = new Map();
  try {
    const extension = await import('../../connectors/pi/native-extension.mjs');
    extension.default({ on() {}, registerTool(tool) { registered.set(tool.name, tool); } });
  } finally {
    if (previous === undefined) delete process.env.WHEELCHAIR_TOOL_FILE;
    else process.env.WHEELCHAIR_TOOL_FILE = previous;
  }
  const piCall = (name, args) => registered.get(name).execute('pi-' + ++serial, args).then(value => value.content[0].text);
  const packets = [];
  const codex = require('../../connectors/codex/native')({ model: 'test', cwd: folder, sandbox: 'read-only', versionString: '0.178.0', agentTools: 'lead' });
  const send = packet => packets.push(packet), emit = () => {};
  codex.start(send);
  codex.receive({ id: packets.at(-1).id, result: {} }, send, emit);
  codex.receive({ id: packets.at(-1).id, result: { thread: { id: 'thread' }, model: 'test' } }, send, emit);
  codex.receive({ method: 'turn/started', params: { threadId: 'thread', turn: { id: 'turn' } } }, send, emit);
  const codexCall = async (name, args) => {
    const id = ++serial;
    await codex.receive({ id, method: 'item/tool/call', params: { threadId: 'thread', turnId: 'turn', callId: 'codex-' + id, tool: name, arguments: args } }, send, emit,
      (_turn, callId, tool, input) => lose ? Promise.resolve(require('../lib/native/tools').unknown()) : run('turn', callId, tool, input));
    const reply = packets.find(packet => packet.id === id);
    assert.equal(reply.result.success, true);
    return reply.result.contentItems[0].text;
  };
  const message = { to: 'wc-other-lead', text: 'hello', asks: true };
  const disposition = { id: 'id', proof: 'proof', outcome: 'answered', reply: 'answer' };
  const cases = [
    ['wheelchair_message', { ...message, text: 4 }, () => Response.json({})],
    ['wheelchair_message', message, () => Response.json({ agent_reason: true, error: 'Specific refusal.' }, { status: 409 })],
    ['wheelchair_disposition', disposition, () => Response.json({ error: 'unmarked' }, { status: 409 })],
    ['wheelchair_disposition', disposition, () => Response.json({ agent_reason: true, error: 'Disposition refused.' }, { status: 409 })],
    ['wheelchair_message', message, options => new Promise((resolve, reject) => { const timer = setTimeout(() => reject(Error('timeout fixture')), 40); options.signal.addEventListener('abort', () => { clearTimeout(timer); reject(Error('timeout')); }, { once: true }); })],
  ];
  for (const [name, args, reply] of cases) {
    response = reply;
    const expected = await codexCall(name, args);
    assert.equal(await mcpCall(name, args), expected);
    assert.equal(await piCall(name, args), expected);
  }
  let finish;
  const pendingStart = codex.receive({ id: ++serial, method: 'item/tool/call', params: {
    threadId: 'thread', turnId: 'turn', callId: 'ending-start', tool: 'wheelchair_session_start',
    arguments: { role: 'reviewer', attempt: 'same', title: 'Review', brief: 'Review' },
  } }, send, emit, () => new Promise(resolve => { finish = resolve; }));
  const endingId = serial;
  codex.receive({ method: 'turn/completed', params: { threadId: 'thread', turn: { id: 'turn', status: 'completed' } } }, send, emit);
  finish('{}');
  await pendingStart;
  const endedReply = packets.find(packet => packet.id === endingId).result;
  assert.equal(endedReply.success, true);
  assert.deepEqual(JSON.parse(endedReply.contentItems[0].text), {
    ok: false, status: 'unknown', reason: 'This may have happened. Check before repeating it. Repeat the same call with the same attempt to check it.',
  });
  codex.receive({ method: 'turn/started', params: { threadId: 'thread', turn: { id: 'turn' } } }, send, emit);
  runnerError = true;
  const uncertain = require('../lib/native/tools').unknown();
  assert.equal(await mcpCall('wheelchair_message', message), uncertain);
  assert.equal(await piCall('wheelchair_message', message), uncertain);
  runnerError = false;
  lose = true;
  const expected = await codexCall('wheelchair_message', message);
  assert.equal(await mcpCall('wheelchair_message', message), expected);
  assert.equal(await piCall('wheelchair_message', message), expected);
});

test('an unanswered steer releases its slot when its turn settles', t => {
  const journal = new Journal(makeTempSync('native-steer-unanswered-'), identity);
  t.after(() => journal.close());
  const runtime = new Runtime(journal, { capabilities: ['submit', 'report_steer'], encode: x => x }, () => {});
  runtime.observe({ type: 'ready', conversation: 'fixture' });
  runtime.observe({ type: 'started', turn: 'first' });
  assert.throws(() => runtime.command({ op: 'steer', id: 'user', turn: 'first', text: 'user' }), /unsupported/);
  runtime.command({ op: 'steer', id: 'report', turn: 'first', text: 'report', report: true });
  runtime.observe({ type: 'settled', turn: 'first', status: 'completed' });
  assert.equal(journal.receipts.get('report').outcome, 'uncertain');
  assert.equal(runtime.command({ op: 'submit', id: 'next', text: 'next' }).outcome, 'uncertain');
  runtime.observe({ type: 'receipt', submit: 'report', turn: 'first', outcome: 'accepted' });
  assert.equal(runtime.inflight, 'next');
  assert.equal(journal.receipts.get('report').outcome, 'accepted');
});

test('uncertain input receipt reports its own settled turn from the saved journal', async t => {
  const directory = makeTempSync('native-ended-receipt-');
  const journal = new Journal(directory, identity);
  t.after(() => journal.close());
  const runtime = new Runtime(journal, { capabilities: ['report_steer'], encode: x => x }, () => {});
  runtime.observe({ type: 'ready', conversation: 'fixture' });
  runtime.observe({ type: 'started', turn: 'first' });
  runtime.command({ op: 'steer', id: 'report', turn: 'first', text: 'report', report: true });
  const { receipt } = require('../lib/native/lead');
  const handle = { launch: identity, account: 'fixture' };
  const owners = { command: async (_launch, command) => runtime.command(command) };
  assert.equal((await receipt(owners, handle, 'report')).uncertain, undefined);
  runtime.observe({ type: 'settled', turn: 'first', status: 'completed' });
  const ended = await receipt(owners, handle, 'report');
  assert.equal(ended.uncertain, true);
  assert.equal(ended.turn_state, 'ended');
  const { MachineService } = require('../service');
  const restarted = new MachineService({ stateDir: directory });
  const offline = { ...handle, directory, socket: path.join(directory, 'disconnected'), thread: 'fixture' };
  restarted.nativeOwners.owners.set(identity.name, offline);
  assert.deepEqual(await receipt(restarted.nativeOwners, offline, 'report'), ended);
});

test('a silent Codex steer cannot block the prompt after that turn settles', async t => {
  const { handle } = fixture(t, 'steer-errors');
  const wait = async read => {
    const deadline = Date.now() + 900;
    while (Date.now() < deadline) {
      const value = await read().catch(() => null);
      if (value) return value;
      await delay(20);
    }
    assert.fail('timed out waiting for Codex');
  };
  await wait(async () => (await call(handle, { op: 'inspect' })).work === 'idle');
  await call(handle, { op: 'submit', id: 'first', text: 'start' });
  const first = await wait(async () => { const row = await call(handle, { op: 'receipt', id: 'first' }); return row?.outcome === 'accepted' && row; });
  await call(handle, { op: 'steer', id: 'silent', turn: first.turn, text: 'silent' });
  assert.equal((await call(handle, { op: 'receipt', id: 'silent' })).outcome, 'uncertain');
  await call(handle, { op: 'interrupt', id: 'end', turn: first.turn });
  await wait(async () => (await call(handle, { op: 'inspect' })).work === 'settled');
  await call(handle, { op: 'submit', id: 'next', text: 'next' });
  assert.ok(await wait(async () => (await call(handle, { op: 'receipt', id: 'next' }))?.outcome === 'accepted')); 
});

test('settle-start confirms a running native owner without a saved session in one call', async t => {
  const { root, handle, config } = fixture(t, 'delayed');
  await ready(handle);
  const service = new MachineService({ stateDir: root });
  handle.thread = config.thread;
  handle.role = 'lead';
  service.nativeOwners.owners.set(config.name, handle);
  assert.deepEqual(await service.settleStart(config.name, config.thread), { state: 'stopped' });
  assert.equal((await service.nativeOwners.inspect(config)).process, 'stopped');
});

test('settle-start returns unknown promptly when a running native owner never confirms stop', async t => {
  const { root, handle, config } = fixture(t);
  await ready(handle);
  const service = new MachineService({ stateDir: root });
  Object.assign(handle, { thread: config.thread, role: 'lead' });
  service.nativeOwners.owners.set(config.name, handle);
  service.settleStopTimeoutMs = 120;
  let calls = 0;
  service.nativeOwners.stop = async () => { calls++; return false; };
  const before = Date.now();
  assert.deepEqual(await service.settleStart(config.name, config.thread), { state: 'unknown' });
  assert.ok(calls >= 2);
  assert.ok(Date.now() - before < 1000);
  assert.equal((await call(handle, { op: 'inspect' })).process, 'running');
});

function loginShellFixture(rc, { shell = '/bin/bash', timeout = 2000, session = {} } = {}) {
  const home = makeTempSync('native-login-');
  const servicePath = path.join(home, 'service-bin');
  fs.mkdirSync(servicePath);
  fs.writeFileSync(path.join(home, '.bash_profile'), 'source "$HOME/.bashrc"\n');
  fs.writeFileSync(path.join(home, '.bashrc'), rc);
  fs.writeFileSync(path.join(home, '.zshrc'), rc);
  const stop = new AbortController();
  const turns = new Map();
  const run = require('../lib/native/shell').create({ cwd: home, loginShell: shell, loginTimeoutMs: timeout,
    shellEnv: { service: { HOME: home, ZDOTDIR: home, PATH: `${servicePath}:/usr/bin:/bin`, WHEELCHAIR_SESSION_TOKEN: 'service-secret' },
      session: { WHEELCHAIR_SESSION_TOKEN: 'test-session-secret', WHEELCHAIR_PROGRESS: 'session', ...session } } },
  stop.signal, turn => {
    if (!turns.has(turn)) turns.set(turn, new AbortController());
    return turns.get(turn).signal;
  });
  return { home, servicePath, run: (command, turn = 'one') => run(turn, { command }).then(JSON.parse), turns, stop };
}

test('login shell adds interactive PATH before service entries', async () => {
  const f = loginShellFixture('case $- in *i*) ;; *) return;; esac\nexport PATH="$HOME/login-bin"\n');
  fs.mkdirSync(path.join(f.home, 'login-bin'));
  fs.writeFileSync(path.join(f.home, 'login-bin', 'fixture-tool'), '#!/bin/sh\necho found\n', { mode: 0o755 });
  const result = await f.run('fixture-tool; printf "%s" "$PATH"');
  assert.equal(result.output, `found\n${f.home}/login-bin:${f.servicePath}:/usr/bin:/bin`);
});

test('login output outside markers is ignored with and without newlines', async () => {
  for (const text of ['printf startup', 'echo startup']) {
    const f = loginShellFixture(`${text}\nexport LOGIN_VALUE=loaded\n`);
    assert.equal((await f.run('printf "%s" "$LOGIN_VALUE"')).output, 'loaded');
  }
});

test('login read ends with the shell when a startup program keeps its output open', async () => {
  const f = loginShellFixture('sleep 30 &\necho $! > "$HOME/child"\nexport LOGIN_VALUE=loaded\n');
  try { assert.equal((await f.run('printf "%s" "$LOGIN_VALUE"')).output, 'loaded'); }
  finally { process.kill(Number(fs.readFileSync(path.join(f.home, 'child'), 'utf8'))); }
});

test('failed login keeps service and session environment and warns once without retry', async () => {
  const f = loginShellFixture('echo read >> "$HOME/reads"\nexit 7\n');
  const first = await f.run('printf "%s:%s" "$PATH" "$WHEELCHAIR_PROGRESS"');
  assert.equal(first.output, `Your login files did not load, so tools they set up may be missing.\n${f.servicePath}:/usr/bin:/bin:session`);
  assert.equal((await f.run('printf second')).output, 'second');
  assert.equal(fs.readFileSync(path.join(f.home, 'reads'), 'utf8'), 'read\n');
});

test('timed out login kills its process group and warns once', async () => {
  const f = loginShellFixture('sleep 120 &\necho $! > "$HOME/child"\nwait\n', { timeout: 1000 });
  const first = await f.run('printf fallback');
  assert.match(first.output, /^Your login files did not load, so tools they set up may be missing\.\nfallback$/);
  assert.equal((await f.run('printf second')).output, 'second');
  const pid = Number(fs.readFileSync(path.join(f.home, 'child'), 'utf8'));
  await until(() => {
    try { return /Z/.test(require('node:child_process').execFileSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' })); }
    catch { return true; }
  });
});

test('login cannot see the session token and session values override startup files', async () => {
  const f = loginShellFixture('printf "%s" "${WHEELCHAIR_SESSION_TOKEN-unset}" > "$HOME/seen"\nexport WHEELCHAIR_SESSION_TOKEN=wrong WHEELCHAIR_PROGRESS=wrong\n');
  const result = await f.run('printf "%s:%s" "$WHEELCHAIR_SESSION_TOKEN" "$WHEELCHAIR_PROGRESS"');
  assert.equal(fs.readFileSync(path.join(f.home, 'seen'), 'utf8'), 'unset');
  assert.equal(result.output, '[redacted]:session');
});

test('concurrent first commands share one login read', async () => {
  const f = loginShellFixture('echo read >> "$HOME/reads"\nexport LOGIN_VALUE=loaded\n');
  const results = await Promise.all([f.run('printf "$LOGIN_VALUE"'), f.run('printf "$LOGIN_VALUE"')]);
  assert.deepEqual(results.map(r => r.output), ['loaded', 'loaded']);
  assert.equal(fs.readFileSync(path.join(f.home, 'reads'), 'utf8'), 'read\n');
});

test('old flat shell environment still runs commands', async () => {
  const home = makeTempSync('native-old-shell-');
  const stop = new AbortController();
  const run = require('../lib/native/shell').create({ cwd: home, shellEnv: { PATH: '/usr/bin:/bin', OLD_VALUE: 'preserved', WHEELCHAIR_SESSION_TOKEN: 'fake' } }, stop.signal, () => stop.signal);
  assert.equal(JSON.parse(await run('one', { command: 'printf "$OLD_VALUE"' })).output, 'preserved');
});

const zshPath = [...new Set(['/bin', '/usr/bin', ...(process.env.PATH || '').split(path.delimiter)])]
  .map(dir => path.join(dir, 'zsh')).find(file => { try { fs.accessSync(file, fs.constants.X_OK); return true; } catch { return false; } });
test('zsh login reads interactive PATH', { skip: !zshPath && process.platform !== 'darwin' ? 'zsh is not installed' : false }, async () => {
  assert.ok(zshPath, 'zsh must be installed on macOS');
  const f = loginShellFixture('export PATH="$HOME/zsh-bin"\n', { shell: zshPath });
  assert.equal((await f.run('printf "%s" "$PATH"')).output, `${f.home}/zsh-bin:${f.servicePath}:/usr/bin:/bin`);
});

test('cancelled login starts no command and a later turn reads again', async () => {
  const f = loginShellFixture('echo read >> "$HOME/reads"\nwhile [ ! -f "$HOME/release" ]; do sleep .02; done\n');
  const first = f.run('touch command-started');
  await until(() => fs.existsSync(path.join(f.home, 'reads')));
  f.turns.get('one').abort();
  await assert.rejects(first, /inactive shell/);
  assert.equal(fs.existsSync(path.join(f.home, 'command-started')), false);
  fs.writeFileSync(path.join(f.home, 'release'), '');
  assert.equal((await f.run('printf retried', 'two')).output, 'retried');
  assert.equal(fs.readFileSync(path.join(f.home, 'reads'), 'utf8'), 'read\nread\n');
});

test('bad login output uses the old environment without retry', async () => {
  const f = loginShellFixture('');
  const fake = path.join(f.home, 'bash');
  fs.writeFileSync(fake, '#!/bin/sh\necho bad-output\n', { mode: 0o755 });
  const stop = new AbortController();
  const run = require('../lib/native/shell').create({ cwd: f.home, loginShell: fake,
    shellEnv: { service: { PATH: '/usr/bin:/bin' }, session: { WHEELCHAIR_SESSION_TOKEN: 'fake' } } }, stop.signal, () => stop.signal);
  assert.match(JSON.parse(await run('one', { command: 'printf first' })).output, /missing\.\nfirst$/);
  fs.writeFileSync(fake, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  assert.equal(JSON.parse(await run('one', { command: 'printf second' })).output, 'second');
});

test('overlapping commands survive a login shell startup output larger than a pipe buffer', async () => {
  const f = loginShellFixture('printf "%070000d" 1\nexport LOGIN_VALUE=ready\n');
  const results = await Promise.all([f.run('printf "$LOGIN_VALUE"'), f.run('printf "$LOGIN_VALUE"')]);
  assert.deepEqual(results.map(result => result.output), ['ready', 'ready']);
});

test('session Windows environment overrides the login PATH last', async () => {
  const f = loginShellFixture('export PATH="$HOME/login-bin"\n', { session: { PATH: '/windows/bin' } });
  assert.equal((await f.run('printf "%s" "$PATH"')).output, '/windows/bin');
});

test('fault and exit evidence in the machine session list survives a service restart', async t => {
  const { root, config } = prepare('oversize');
  config.account = 'default-gpt';
  const nativeRoot = path.join(root, 'native');
  fs.mkdirSync(nativeRoot);
  const handle = launch(nativeRoot, config);
  t.after(() => call(handle, { op: 'stop' }).catch(() => {}));
  const session = { name: config.name, thread_id: config.thread, account: config.account, transport: 'native', session_instance: config.instance, pane_generation: config.generation, status: 'stopped' };
  await until(() => fs.existsSync(path.join(handle.directory, 'events.jsonl')) && recover(handle.directory, config).process === 'stopped');
  const machine = new MachineService({ stateDir: root });
  machine.liveTmux = () => new Set();
  machine.sessions[config.name] = session;
  machine.nativeOwners.load();
  assert.deepEqual(machine.sessionList()[0].native_end, { reason: 'oversized line', code: null, signal: 'SIGTERM' });
  await machine.persistSessions();
  const restarted = new MachineService({ stateDir: root });
  restarted.liveTmux = () => new Set();
  restarted.sessions = JSON.parse(fs.readFileSync(restarted.sessionsPath));
  restarted.nativeOwners.load();
  assert.deepEqual(restarted.sessionList()[0].native_end, { reason: 'oversized line', code: null, signal: 'SIGTERM' });
});

test('HTTP start returns native model and startup exit refusal codes', { timeout: 30000 }, async t => {
  const fixture = require('./helpers/service-fixture');
  const root = await fixture.temp();
  const env = await fixture.service(root, { ownBin: true, installedDefault: true, realGit: true });
  t.after(async () => {
    for (const owner of env.instance.nativeOwners.owners.values()) await env.instance.nativeOwners.stop(owner.launch).catch(() => {});
    await env.close();
  });
  env.instance.cliStatus = () => ({ version: '0.180.0' });
  env.instance.launchEnv = () => [['PATH', env.fake.bin], ['MODE', 'changed-model']];
  const scripted = prepare('changed-model');
  const script = fs.readFileSync(path.join(scripted.root, 'codex'), 'utf8')
    .replace("if (params.sandbox !== 'read-only' || params.approvalPolicy !== approvalPolicy) process.exit(1);", "if (process.env.MODE === 'exit-starting') process.exit(3);");
  fs.writeFileSync(path.join(env.fake.bin, 'codex'), script, { mode: 0o755 });
  const project = await fixture.project(root);
  const body = { role: 'lead', cli: 'codex', model: 'test-model', thread_id: 'modelcase', token: 'fixture', project_dir: project, project: 'project', default_branch: 'main' };
  const mismatch = await fixture.api(env, 'POST', '/v1/sessions', body, fixture.hubHeader);
  assert.equal(mismatch.status, 422, JSON.stringify(mismatch.body));
  assert.equal(mismatch.body.code, 'native_model');
  env.instance.launchEnv = () => [['PATH', env.fake.bin], ['MODE', 'exit-starting']];
  const exited = await fixture.api(env, 'POST', '/v1/sessions', { ...body, thread_id: 'exitcase' }, fixture.hubHeader);
  assert.equal(exited.status, 422, JSON.stringify(exited.body));
  assert.equal(exited.body.code, 'native_exit');
});

test('full-access descriptions name each AI helper and route skill commands through the shell', () => {
  const { describeSession } = require('../lib/native/tools');
  const names = { claude: 'Agent', codex: 'spawn_agent', kimi: 'Agent', agy: 'invoke_subagent', pi: null };
  for (const [cli, helper] of Object.entries(names)) {
    const base = { cli, role: 'lead', agentTools: 'lead', cwd: '/fixture', coordinatorShell: true };
    const full = describeSession({ ...base, commandAccess: 'full', ownAccess: 'full' });
    assert.ok(full.includes(helper ? `You can use your built-in helper (${helper}) as your scout. Wait for it before ending your turn.` : 'This AI has no built-in helper. Read code yourself.'));
    assert.match(full, /A skill that needs a command runs it through wheelchair_shell\./);
    for (const access of ['read', undefined]) {
      const limited = describeSession({ ...base, commandAccess: access, ownAccess: access, coordinatorShell: false });
      assert.match(limited, /Built-in helper agents are unavailable\. Follow the no-scout rules for your role\./);
      assert.doesNotMatch(limited, /A skill that needs a command/);
    }
  }
});

test('Claude disables background tasks only in the AI process environment', async t => {
  const { root } = prepare('unused');
  fs.writeFileSync(path.join(root, 'claude'), `#!${process.execPath}
const fs = require('node:fs');
fs.writeFileSync('claude-background', process.env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS || 'absent');
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const input = JSON.parse(line);
  if (input.type === 'control_request') console.log(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: 'init' } }));
});
`, { mode: 0o700 });
  const service = projectToolService(root, 'claude', '2.1.358');
  const original = service.nativeOwners.start.bind(service.nativeOwners);
  let config;
  service.nativeOwners.start = (value, ...args) => { config = value; return original(value, ...args); };
  await startProjectTools(t, service, root, projectToolSession(root, 'claude'));
  assert.equal(fs.readFileSync(path.join(root, 'claude-background'), 'utf8'), '1');
  assert.equal(config.shellEnv.session.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS, undefined);
  const stop = new AbortController();
  const shell = require('../lib/native/shell').create({ ...config, shellEnv: { ...config.shellEnv,
    service: { ...config.shellEnv.service, HOME: root } }, loginShell: '/bin/bash' }, stop.signal, () => stop.signal);
  const result = JSON.parse(await shell('turn', { command: 'printf "%s" "${CLAUDE_CODE_DISABLE_BACKGROUND_TASKS-unset}"' }));
  assert.equal(result.output, 'unset');
});

test('ACP agent death during compaction preserves the accepted receipt and reply evidence', async () => {
  const root = makeTempSync('native-compact-death-');
  const config = { ...identity, thread: 'example', cwd: root, cli: 'agy', env: { PATH: root },
    versionString: '1.6.4', sandbox: 'read-only', compaction_limit: 100 };
  fs.writeFileSync(path.join(root, 'agy'), `#!${process.execPath}
const send = event => console.log(JSON.stringify(event));
require('node:readline').createInterface({ input: process.stdin }).on('line', line => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') return send({ id, result: { protocolVersion: 1 } });
  if (method === 'session/new') return send({ id, result: { sessionId: 'fixture' } });
  if (method !== 'session/prompt') return;
  if (params.prompt[0].text === '/compact') return process.exit(3);
  send({ method: 'session/update', params: { sessionId: 'fixture', update: { sessionUpdate: 'usage_update', used: 100 } } });
  send({ method: 'session/update', params: { sessionId: 'fixture', update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'original reply' } } } });
  send({ id, result: { stopReason: 'end_turn' } });
});
`, { mode: 0o700 });
  const handle = launch(root, config);
  try {
    await ready(handle);
    await call(handle, { op: 'submit', id: 'original', text: 'message' });
    const state = await until(() => {
      const saved = recover(handle.directory, config);
      return saved.process === 'stopped' && saved;
    });
    assert.equal(state.receipts.get('original').outcome, 'accepted');
    assert.equal(state.events.filter(row => row.type === 'message').length, 1);
    assert.equal(state.events.find(row => row.type === 'message').digest,
      require('node:crypto').createHash('sha256').update('original reply').digest('hex'));
  } finally { await call(handle, { op: 'stop' }).catch(() => {}); }
});
