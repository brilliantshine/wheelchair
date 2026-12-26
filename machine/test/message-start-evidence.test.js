'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const connectors = require('../../connectors');
const { makeTempSync } = require('../../test-support/run-dir');
const { MachineService } = require('../service');

const root = makeTempSync('message-start-evidence-');
function fixture(cli, initial = '') {
  const dir = fs.mkdtempSync(path.join(root, `${cli}-`));
  const file = path.join(dir, 'transcript.jsonl');
  fs.writeFileSync(file, initial);
  const stat = fs.statSync(file);
  const scope = { source_transcript: file, codex_thread_id: 'thread', agy_conversation_id: 'conversation', kimi_session_id: 'kimi-session', kimi_log_id: { dev: stat.dev, ino: stat.ino }, cli_session_id: 'session', account: 'account', account_dir: dir, worktree: dir };
  return { dir, file, scope, adapter: connectors.machine(cli) };
}
const row = value => JSON.stringify(value) + '\n';
const cases = [
  ['codex', [ { type: 'event_msg', payload: { type: 'task_started', turn_id: 'turn' } }, { type: 'event_msg', payload: { type: 'user_message', message: 'hello' } } ]],
  ['agy', [{ type: 'USER_INPUT', content: 'hello', step_index: 2 }]],
  ['kimi', [{ type: 'turn.prompt', origin: { kind: 'user' }, input: 'hello', turnId: 7 }]],
  ['claude', [{ type: 'user', origin: { kind: 'human' }, sessionId: 'session', uuid: 'turn', message: { content: 'hello' } }]],
];
for (const [cli, records] of cases) test(`${cli}: complete bounded evidence survives pane replacement and rejects damage`, async () => {
  const { file, scope, adapter } = fixture(cli, row(cli === 'kimi' ? { type: 'metadata', protocol_version: '1.0' } : { type: 'prior' }));
  const boundary = await adapter.messageStartBoundary(scope, '');
  assert.ok(boundary);
  assert.equal((await adapter.messageStartEvidence(scope, boundary, 'hello', '')).disposition, 'no_match');
  fs.appendFileSync(file, records.map(row).join(''));
  const evidence = await adapter.messageStartEvidence({ ...scope, pane_generation: 900, source_transcript: '/replaced' }, boundary, 'hello', '');
  assert.equal(evidence.disposition, 'started');
  assert.ok(Number.isInteger(evidence.transcript_record.offset));
  assert.equal((await adapter.messageStartEvidence(scope, boundary, 'different', '')).disposition, 'no_match');
  fs.appendFileSync(file, '{');
  assert.equal((await adapter.messageStartEvidence(scope, boundary, 'different', '')).disposition, 'unavailable');
  fs.writeFileSync(file, row({ type: 'changed' }) + records.map(row).join(''));
  assert.equal((await adapter.messageStartEvidence(scope, boundary, 'hello', '')).disposition, 'unavailable');
});
test('Claude: exact queue admission, consumption and tab mismatch', async () => {
  const { file, scope, adapter } = fixture('claude');
  const boundary = await adapter.messageStartBoundary(scope, '');
  fs.appendFileSync(file, row({ type: 'attachment', sessionId: 'session', uuid: 'queue', attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'hello\tworld', id: 'queue' } }));
  assert.equal((await adapter.messageStartEvidence(scope, boundary, 'hello world', '')).disposition, 'no_match');
  assert.equal((await adapter.messageStartEvidence(scope, boundary, 'hello\tworld', '')).disposition, 'provider_queued');
  fs.appendFileSync(file, row({ type: 'user', origin: { kind: 'human' }, sessionId: 'session', uuid: 'turn', queued_command_id: 'queue', message: { content: 'hello\tworld' } }));
  assert.equal((await adapter.messageStartEvidence(scope, boundary, 'hello\tworld', '')).disposition, 'started');
});
test('Claude: validated absence binds a later transcript', async () => {
  const { dir, scope, adapter } = fixture('claude');
  delete scope.source_transcript;
  const boundary = await adapter.messageStartBoundary(scope, '');
  assert.equal(boundary?.kind, 'absent');
  assert.equal((await adapter.messageStartEvidence(scope, boundary, 'hello', '')).disposition, 'no_match');
  const projects = path.join(dir, 'projects', 'project');
  fs.mkdirSync(projects, { recursive: true });
  fs.writeFileSync(path.join(projects, 'session.jsonl'), row(cases[3][1][0]));
  const found = await adapter.messageStartEvidence(scope, boundary, 'hello', '');
  assert.equal(found.disposition, 'started');
  assert.equal(found.boundary.kind, 'file');
});
test('watch contract excludes Pi and rejects invalid UTF-8 and replacement', async () => {
  assert.equal(connectors.machine('pi').messageStartBoundary, undefined);
  const { file, scope, adapter } = fixture('agy');
  const boundary = await adapter.messageStartBoundary(scope, '');
  fs.appendFileSync(file, Buffer.from([0xff, 10]));
  assert.equal((await adapter.messageStartEvidence(scope, boundary, 'hello', '')).disposition, 'unavailable');
  fs.renameSync(file, file + '.old');
  fs.writeFileSync(file, '');
  assert.equal((await adapter.messageStartEvidence(scope, boundary, 'hello', '')).disposition, 'unavailable');
});

test('S3 regression 4: service withholds replacement retry after old-pane manual start', async () => {
  const { dir, file } = fixture('codex', row({ type: 'prior' }));
  const service = new MachineService({ stateDir: path.join(dir, 'state'), pasteSettleMs: 0,
    win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname } });
  const session = { name: 'wc-t-worker', role: 'worker', cli: 'codex', account: 'default-codex', thread_id: 't',
    status: 'ready', pane_generation: 1, session_instance: 'instance-1', worktree: dir,
    source_transcript: file, codex_thread_id: 'session', cli_session_id: 'session' };
  service.sessions[session.name] = session;
  service.liveTmux = () => new Set([session.name]);
  const footer = '  GPT-6.1 Terra medium · ~/.local/state/wheelchair/worktrees/example\n';
  let pane = `› Ask Codex to do anything\n\n${footer}`;
  const calls = [];
  let clientActivity = 100;
  service.pane = () => pane;
  service.tmux = (args, opts) => {
    calls.push(args);
    if (args[0] === 'paste-buffer') { pane = `› unrelated\n\n${footer}`; clientActivity++; }
    return { ok: true, status: 0, stdout: args[0] === 'display-message' ? (args.at(-1) === '#{session_activity}' ? String(clientActivity) : `${session.name}\t1234\t@1\t%1\t0\n`) : '', stderr: '' };
  };
  const controller = service.messageStartController();
  const input = { version: 1, session_instance: 'instance-1', chain_id: 'a', attempt_id: 'a',
    pane_generation: 1, text: 'hello', kind: 'initial', window_ms: 60000 };
  const initial = await controller.submit(input);
  assert.equal(initial.reason, 'foreign_text');
  const record = await service.messageStartRecord('instance-1');
  assert.equal(record.data.chains.a.attempts.a.no_keys, false);
  assert.equal(record.data.chains.a.attempts.a.may_enter, false);
  fs.appendFileSync(file, cases[0][1].map(row).join(''));
  session.pane_generation = 2;
  pane = `› Ask Codex to do anything\n\n${footer}`;
  calls.length = 0;
  await controller.sample('instance-1');
  assert.equal((await controller.status({ session_instance: 'instance-1', chain_id: 'a', attempt_id: 'a', scan: true })).state, 'blocked');
  const retry = await controller.submit({ ...input, attempt_id: 'b', kind: 'user', pane_generation: 2 });
  assert.equal(retry.state, 'unavailable');
  assert.equal(retry.reason, 'evidence_unavailable');
  assert.equal(calls.filter(args => args[0] === 'paste-buffer').length, 0);
  assert.equal(calls.filter(args => args[0] === 'send-keys' && args.includes('Enter')).length, 0);
  assert.ok(retry.verdicts.every(v => v.state !== 'started'));
});
