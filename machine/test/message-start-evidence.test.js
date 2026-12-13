'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const connectors = require('../../connectors');
const { makeTempSync } = require('../../test-support/run-dir');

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
