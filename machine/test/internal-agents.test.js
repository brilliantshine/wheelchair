'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { makeTempSync } = require('../../test-support/run-dir');
const { MachineService } = require('../service');
const connectors = require('../../connectors');

const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures/internal-agents', name + '.jsonl'), 'utf8').trimEnd().split('\n').map(JSON.parse);
const rows = records => records.map(row => JSON.stringify(row) + '\n').join('');
const file = (name, text) => {
  fs.mkdirSync(path.dirname(name), { recursive: true });
  fs.writeFileSync(name, text);
  return name;
};

function machine(root, sessions = {}) {
  const service = new MachineService({ win: noWsl, stateDir: root });
  service.config = {};
  service.sessions = sessions;
  service.liveTmux = () => new Set(Object.keys(service.sessions));
  return service;
}

function session(cli, account_dir, extra = {}) {
  return { name: 'wc-abc-lead', thread_id: 'abc', cli, account_dir, status: 'ready',
    token: 'test-hook-token', ready_at: '2026-01-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z', ...extra };
}

function takeEvents(root) {
  const dir = path.join(root, 'spool', 'events');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map(name => {
    const item = path.join(dir, name);
    const event = JSON.parse(fs.readFileSync(item, 'utf8'));
    fs.unlinkSync(item);
    assert.equal(event.prepared, true);
    assert.match(event.delivery_id, /^[0-9a-f-]{36}$/);
    return event;
  });
}

function verify(events, expected) {
  const compact = events.map(({ type, session, thread_id, payload }) => [type, session, thread_id, payload.child_id || '', payload.state, payload.run_id || '']);
  assert.deepEqual(compact.sort(), expected.map(values => ['internal_agent', 'wc-abc-lead', 'abc', ...values]).sort());
  for (const event of events) assert.ok(Object.keys(event.payload).every(key => ['child_id', 'label', 'state', 'at', 'run_id'].includes(key)));
}

async function runHook(root, token, value) {
  const script = path.join(__dirname, '..', 'lib', 'hook-post.js');
  const child = spawn(process.execPath, [script, root, token, 'claude', 'wc-abc-lead'], { stdio: ['pipe', 'ignore', 'inherit'] });
  child.stdin.end(JSON.stringify(value));
  assert.deepEqual(await once(child, 'exit'), [0, null]);
}

test('Claude per-session hooks post sanitized child lifecycle with the existing authenticated bridge', async t => {
  const root = makeTempSync('internal-claude-');
  const parent = session('claude', root);
  const service = machine(root, { [parent.name]: parent });
  const adapter = connectors.machine('claude');
  const { settings } = adapter.command({}, parent, root, { stateDir: root, promptPath: path.join(root, 'prompt') });
  for (const name of ['SubagentStart', 'SubagentStop']) assert.match(settings.hooks[name][0].hooks[0].command, /hook\.sh.*claude.*wc-abc-lead/);
  const server = http.createServer((request, response) => service.handle(request, response));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const config = { host: '127.0.0.1', port: server.address().port };
  file(path.join(root, 'machine.json'), JSON.stringify(config));
  const payload = { agent_id: 'synthetic-claude', agent_type: 'Explore', transcript_path: '/private-log', prompt: 'private-prompt' };
  for (const hook_event_name of ['SubagentStart', 'SubagentStop', 'SubagentStart']) {
    await runHook(root, parent.token, { ...payload, hook_event_name });
  }
  const unauthorized = await fetch(`http://127.0.0.1:${config.port}/v1/agent/hooks`, { method: 'POST', body: JSON.stringify({ type: 'internal_agent', payload }) });
  assert.equal(unauthorized.status, 401);
  const events = takeEvents(root);
  verify(events, [['synthetic-claude', 'working', ''], ['synthetic-claude', 'finished', ''], ['synthetic-claude', 'working', '']]);
  assert.ok(events.every(e => e.payload.label === 'Explore'));
  assert.doesNotMatch(JSON.stringify(events), /private-log|private-prompt|test-hook-token/);
});

test('Codex poll follows overlapping children after the parent turn, isolates sources and resumes its cursor after restart', async () => {
  const root = makeTempSync('internal-codex-');
  const parent = session('codex', path.join(root, 'account'), { codex_thread_id: 'parent-1', turn_active: false });
  const service = machine(root, { [parent.name]: parent });
  const [header, start, finish, restart, abort] = fixture('codex');
  const logPath = (account, id) => path.join(account, 'sessions/2026/01/01', `rollout-2026-01-01T00-00-00-${id}.jsonl`);
  function meta(id, parentId = 'parent-1') {
    const clone = structuredClone(header);
    clone.payload.id = id;
    clone.payload.source.subagent.thread_spawn.parent_thread_id = parentId;
    return clone;
  }
  const first = file(logPath(parent.account_dir, header.payload.id), rows([header, start]) + JSON.stringify(finish));
  const second = file(logPath(parent.account_dir, 'second'), rows([meta('second'), start]));
  file(logPath(parent.account_dir, 'foreign'), rows([meta('foreign', 'other-parent'), start]));
  file(logPath(parent.account_dir, 'metadata-only'), rows([meta('metadata-only'), { type: 'unknown' }]));
  file(logPath(parent.account_dir, 'unknown-format'), rows([{ type: 'old_meta' }, meta('unknown-format'), start]));
  const outside = file(logPath(path.join(root, 'outside'), 'outside'), rows([meta('outside'), start]));
  fs.symlinkSync(outside, logPath(parent.account_dir, 'outside'));

  await service.pollInternalAgents();
  verify(takeEvents(root), [
    [header.payload.id, 'unknown', ''], [header.payload.id, 'working', start.payload.turn_id],
    ['second', 'unknown', ''], ['second', 'working', start.payload.turn_id], ['metadata-only', 'unknown', ''],
  ]);
  assert.equal(parent.turn_active, false);
  assert.equal(service.sessionList().find(s => s.name === parent.name).internal_agent_files, undefined);
  await service.pollInternalAgents(null);
  assert.deepEqual(takeEvents(root), []);

  const restarted = machine(root, JSON.parse(fs.readFileSync(service.sessionsPath, 'utf8')));
  await restarted.pollInternalAgents();
  assert.deepEqual(takeEvents(root), []);
  fs.appendFileSync(first, '\n' + rows([restart, abort]));
  fs.renameSync(second, second + '.saved');
  await restarted.pollInternalAgents();
  verify(takeEvents(root), [
    [header.payload.id, 'finished', finish.payload.turn_id],
    [header.payload.id, 'working', restart.payload.turn_id],
    [header.payload.id, 'finished', abort.payload.turn_id],
    ['second', 'untracked', ''],
  ]);
  fs.renameSync(second + '.saved', second);
  fs.appendFileSync(second, rows([finish]));
  await restarted.pollInternalAgents();
  verify(takeEvents(root), [['second', 'finished', finish.payload.turn_id]]);
});

test('Kimi polls its compatible bound sibling wires and reports anchor loss during a live parent session', async () => {
  const root = makeTempSync('internal-kimi-');
  const parent = session('kimi', root, { created_at: '2020-01-01T00:00:00Z' });
  const service = machine(root, { [parent.name]: parent });
  const [header, start, finish] = fixture('kimi');
  const log = (id, child, content) => file(path.join(root, 'sessions/work', id, 'agents', child, 'wire.jsonl'), rows(content));
  const own = log('own', 'main', [header, { type: 'turn.prompt', origin: { kind: 'user' }, input: [{ type: 'text', text: '[wc:role] Role: lead\nSession: ' + parent.name }] }]);
  const child = log('own', start.agentId, [header, start]);
  log('own', 'uncertain', [header, { ...finish, agentId: 'uncertain', reason: 'unknown' }]);
  log('own', 'wrong-id', [header, start, finish]);
  log('own', 'bad-version', [{ ...header, protocol_version: '2.0' }, { ...start, agentId: 'bad-version' }]);
  log('other', start.agentId, [header, start, finish]);
  await service.bindTranscript(parent);
  assert.equal(parent.source_transcript, own);
  await service.pollInternalAgents();
  verify(takeEvents(root), [[start.agentId, 'working', '0'], ['uncertain', 'unknown', '0']]);

  fs.renameSync(own, own + '.saved');
  await service.pollInternalAgents();
  verify(takeEvents(root), [['', 'untracked', '']]);
  await service.pollInternalAgents();
  assert.deepEqual(takeEvents(root), []);
  fs.renameSync(own + '.saved', own);
  fs.appendFileSync(child, rows([{ ...finish, reason: 'unknown' }, finish]));
  await service.pollInternalAgents();
  verify(takeEvents(root), [[start.agentId, 'unknown', '0'], [start.agentId, 'finished', '0']]);
});

test('a chunk boundary inside an oversized rollout row never makes its suffix an event', async () => {
  const root = makeTempSync('internal-child-chunks-');
  const parent = session('codex', root, { codex_thread_id: 'parent-1' });
  const service = machine(root, { [parent.name]: parent });
  const [header, start, finish] = fixture('codex');
  const spurious = { ...start, payload: { ...start.payload, turn_id: 'inside-invalid-row' } };
  file(path.join(root, 'sessions/2026/01/01', `rollout-2026-01-01T00-00-00-${header.payload.id}.jsonl`),
    rows([header, start]) + 'x'.repeat(256 * 1024) + rows([spurious, finish]));
  const events = [];
  for (let poll = 0; poll < 4; poll++) {
    await service.pollInternalAgents();
    events.push(...takeEvents(root));
  }
  verify(events, [[header.payload.id, 'unknown', ''], [header.payload.id, 'working', 'turn-1'], [header.payload.id, 'finished', 'turn-1']]);
});
