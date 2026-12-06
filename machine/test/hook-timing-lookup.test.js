'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir');

const apiDocPath = path.resolve(__dirname, '..', 'API.md');

function extractLookupDocs() {
  const doc = fs.readFileSync(apiDocPath, 'utf8');
  const sectionMatch = doc.match(/### Read-only Codex rollout lookup[\s\S]*$/);
  assert.ok(sectionMatch, 'expected Read-only Codex rollout lookup section in machine/API.md');
  const section = sectionMatch[0];

  const setupMatch = section.match(/```bash\n(rollout=[\s\S]*?provider_thread_id=[\s\S]*?provider_turn_id=[^\n]*)\n```/);
  assert.ok(setupMatch, 'expected variable setup block in machine/API.md');

  const cmdMatch = section.match(/```bash\n(node - "\$rollout" "\$provider_thread_id" "\$provider_turn_id" <<'NODE'\n[\s\S]*?\nNODE)\n```/);
  assert.ok(cmdMatch, 'expected literal shell heredoc lookup command in machine/API.md');

  return { setup: setupMatch[1], command: cmdMatch[1] };
}

function runShellSnippet(command, vars) {
  const env = { PATH: process.env.PATH };
  for (const [k, v] of Object.entries(vars)) {
    if (v !== undefined) env[k] = v;
  }
  return spawnSync('/bin/sh', ['-c', command], { env, encoding: 'utf8' });
}

function writeRollout(dir, name, rows) {
  const file = path.join(dir, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = rows.map(row => (typeof row === 'string' ? row : JSON.stringify(row))).join('\n') + '\n';
  fs.writeFileSync(file, body, 'utf8');
  return file;
}

function assertSilentFailure(res, forbidden = []) {
  assert.notEqual(res.status, 0);
  assert.equal(res.stdout, '');
  assert.equal(res.stderr, '');
  for (const text of forbidden) {
    assert.equal(res.stdout.includes(text), false);
    assert.equal(res.stderr.includes(text), false);
  }
}

test('literal shell lookup matches Codex thread UUID and turn UUID with distractors and private data', () => {
  const { command } = extractLookupDocs();
  const dir = makeTempSync('hook-timing-lookup-');
  const threadId = '019a0000-0000-7000-8000-000000000001';
  const turnId = '019a0000-0000-7000-8000-000000000002';
  const completionTs = '2026-12-05T18:00:01.250Z';

  const file = writeRollout(dir, 'rollout-secret.jsonl', [
    {
      timestamp: '2026-12-05T18:00:00.000Z',
      type: 'session_meta',
      payload: { id: threadId, cwd: '/secret/workspace/private-repo', cli_version: '0.162.1' },
    },
    {
      timestamp: '2026-12-05T18:00:00.100Z',
      type: 'response_item',
      payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'PRIVATE_USER_SECRET' }] },
    },
    {
      timestamp: '2026-12-05T18:00:00.200Z',
      type: 'event_msg',
      payload: { type: 'task_started', turn_id: turnId },
    },
    {
      timestamp: '2026-12-05T18:00:00.300Z',
      type: 'event_msg',
      payload: { type: 'agent_message', turn_id: turnId, message: 'PRIVATE_AGENT_DISTRACTOR' },
    },
    {
      timestamp: '2026-12-05T18:00:00.400Z',
      type: 'response_item',
      payload: { type: 'task_complete', turn_id: turnId },
    },
    {
      timestamp: '2026-12-05T18:00:00.500Z',
      type: 'event_msg',
      payload: {
        type: 'task_complete',
        turn_id: '019a0000-0000-7000-8000-000000000099',
        last_agent_message: 'EARLIER_SECRET',
      },
    },
    {
      timestamp: completionTs,
      type: 'event_msg',
      payload: {
        type: 'task_complete',
        turn_id: turnId,
        last_agent_message: 'PRIVATE_ASSISTANT_SECRET',
        error: { message: 'SENSITIVE_ERROR_TEXT' },
      },
    },
  ]);

  const res = runShellSnippet(command, {
    rollout: file,
    provider_thread_id: threadId,
    provider_turn_id: turnId,
  });
  assert.equal(res.status, 0);
  assert.equal(res.stderr, '');

  const parsed = JSON.parse(res.stdout.trim());
  assert.deepEqual(Object.keys(parsed).sort(), ['thread_id', 'timestamp', 'turn_id']);
  assert.deepEqual(parsed, { thread_id: threadId, turn_id: turnId, timestamp: completionTs });

  for (const secret of [
    'PRIVATE_USER_SECRET',
    'PRIVATE_AGENT_DISTRACTOR',
    'EARLIER_SECRET',
    'PRIVATE_ASSISTANT_SECRET',
    'SENSITIVE_ERROR_TEXT',
    'private-repo',
    'rollout-secret.jsonl',
  ]) {
    assert.equal(res.stdout.includes(secret), false);
    assert.equal(res.stderr.includes(secret), false);
  }
});

test('literal shell lookup supports decimal turn ID, quoted paths with spaces, and leap-day UTC timestamps', () => {
  const { setup, command } = extractLookupDocs();
  const dir = makeTempSync('hook-timing-lookup-');
  const threadId = '019a0000-0000-7000-8000-000000000010';
  const turnId = '42';
  const completionTs = '2024-02-29T12:00:00.123456Z';

  const file = writeRollout(dir, path.join('sub dir', 'rollout spaced.jsonl'), [
    { timestamp: '2024-02-29T11:59:59.000Z', type: 'session_meta', payload: { id: threadId } },
    { timestamp: '2024-02-29T11:59:59.500Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: '41' } },
    { timestamp: completionTs, type: 'event_msg', payload: { type: 'task_complete', turn_id: turnId } },
  ]);

  const shellQuote = value => `'${String(value).replace(/'/g, `'\\''`)}'`;
  const scriptWithVars = setup
    .replace(/^rollout=.*$/m, `rollout=${shellQuote(file)}`)
    .replace(/^provider_thread_id=.*$/m, `provider_thread_id=${shellQuote(threadId)}`)
    .replace(/^provider_turn_id=.*$/m, `provider_turn_id=${shellQuote(turnId)}`) +
    '\n' + command;

  const res = spawnSync('/bin/sh', ['-c', scriptWithVars], {
    env: { PATH: process.env.PATH },
    encoding: 'utf8',
  });
  assert.equal(res.status, 0);
  assert.equal(res.stderr, '');
  const parsed = JSON.parse(res.stdout.trim());
  assert.deepEqual(Object.keys(parsed).sort(), ['thread_id', 'timestamp', 'turn_id']);
  assert.deepEqual(parsed, { thread_id: threadId, turn_id: turnId, timestamp: completionTs });
});

test('lookup validates Codex thread UUID vs turn UUID or decimal string and rejects invalid inputs', () => {
  const { command } = extractLookupDocs();
  const dir = makeTempSync('hook-timing-lookup-');
  const validThread = '019a0000-0000-7000-8000-000000000020';
  const validTurn = '7';

  const nonUuidFile = writeRollout(dir, 'non-uuid-thread.jsonl', [
    { timestamp: '2026-12-05T18:00:00.000Z', type: 'session_meta', payload: { id: 'thread-1' } },
    { timestamp: '2026-12-05T18:00:01.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: validTurn } },
  ]);
  assertSilentFailure(runShellSnippet(command, {
    rollout: nonUuidFile,
    provider_thread_id: 'thread-1',
    provider_turn_id: validTurn,
  }));

  const maxDecimalTurn = '9'.repeat(32);
  const overMaxDecimalTurn = '9'.repeat(33);
  const badTurnFile = writeRollout(dir, 'bad-turn-id.jsonl', [
    { timestamp: '2026-12-05T18:00:00.000Z', type: 'session_meta', payload: { id: validThread } },
    { timestamp: '2026-12-05T18:00:00.500Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: maxDecimalTurn } },
    { timestamp: '2026-12-05T18:00:01.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 'turn-1' } },
    { timestamp: '2026-12-05T18:00:02.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: '-1' } },
    { timestamp: '2026-12-05T18:00:03.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: '1.5' } },
    { timestamp: '2026-12-05T18:00:04.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: overMaxDecimalTurn } },
  ]);
  const rMax = runShellSnippet(command, {
    rollout: badTurnFile,
    provider_thread_id: validThread,
    provider_turn_id: maxDecimalTurn,
  });
  assert.equal(rMax.status, 0);
  assert.equal(rMax.stderr, '');
  assert.deepEqual(JSON.parse(rMax.stdout.trim()), {
    thread_id: validThread,
    turn_id: maxDecimalTurn,
    timestamp: '2026-12-05T18:00:00.500Z',
  });

  for (const badTurn of ['turn-1', '-1', '1.5', overMaxDecimalTurn, '']) {
    assertSilentFailure(runShellSnippet(command, {
      rollout: badTurnFile,
      provider_thread_id: validThread,
      provider_turn_id: badTurn,
    }));
  }

  // Unset shell variables and extra positional arg
  assertSilentFailure(runShellSnippet(command, {}));
  assertSilentFailure(runShellSnippet(command, {
    rollout: badTurnFile,
    provider_thread_id: validThread,
  }));
  const extraArgCmd = command.replace(
    '"$provider_turn_id"',
    '"$provider_turn_id" "extra-arg"',
  );
  assertSilentFailure(runShellSnippet(extraArgCmd, {
    rollout: nonUuidFile,
    provider_thread_id: validThread,
    provider_turn_id: validTurn,
  }));
});

test('lookup rejects wrong, missing, invalid, or conflicting session_meta and ambiguous matches', () => {
  const { command } = extractLookupDocs();
  const dir = makeTempSync('hook-timing-lookup-');
  const threadId = '019a0000-0000-7000-8000-000000000030';
  const otherThread = '019a0000-0000-7000-8000-000000000031';
  const turnId = '019a0000-0000-7000-8000-000000000032';

  const wrongThread = writeRollout(dir, 'wrong-thread.jsonl', [
    { timestamp: '2026-12-05T18:00:00.000Z', type: 'session_meta', payload: { id: otherThread } },
    { timestamp: '2026-12-05T18:00:01.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: turnId } },
  ]);
  assertSilentFailure(runShellSnippet(command, { rollout: wrongThread, provider_thread_id: threadId, provider_turn_id: turnId }));

  const noMeta = writeRollout(dir, 'no-meta.jsonl', [
    { timestamp: '2026-12-05T18:00:01.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: turnId } },
  ]);
  assertSilentFailure(runShellSnippet(command, { rollout: noMeta, provider_thread_id: threadId, provider_turn_id: turnId }));

  const invalidMeta = writeRollout(dir, 'invalid-meta.jsonl', [
    { timestamp: '2026-12-05T18:00:00.000Z', type: 'session_meta', payload: null },
    { timestamp: '2026-12-05T18:00:01.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: turnId } },
  ]);
  assertSilentFailure(runShellSnippet(command, { rollout: invalidMeta, provider_thread_id: threadId, provider_turn_id: turnId }));

  const conflictingMeta = writeRollout(dir, 'conflicting-meta.jsonl', [
    { timestamp: '2026-12-05T18:00:00.000Z', type: 'session_meta', payload: { id: threadId } },
    { timestamp: '2026-12-05T18:00:00.500Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: turnId } },
    { timestamp: '2026-12-05T18:00:01.000Z', type: 'session_meta', payload: { id: otherThread } },
  ]);
  assertSilentFailure(runShellSnippet(command, { rollout: conflictingMeta, provider_thread_id: threadId, provider_turn_id: turnId }));

  const ambiguous = writeRollout(dir, 'ambiguous.jsonl', [
    { timestamp: '2026-12-05T18:00:00.000Z', type: 'session_meta', payload: { id: threadId } },
    { timestamp: '2026-12-05T18:00:01.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: turnId } },
    { timestamp: '2026-12-05T18:00:02.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: turnId } },
  ]);
  assertSilentFailure(runShellSnippet(command, { rollout: ambiguous, provider_thread_id: threadId, provider_turn_id: turnId }));

  const noMatch = writeRollout(dir, 'no-match.jsonl', [
    { timestamp: '2026-12-05T18:00:00.000Z', type: 'session_meta', payload: { id: threadId } },
    { timestamp: '2026-12-05T18:00:00.500Z', type: 'event_msg', payload: { type: 'task_started', turn_id: turnId } },
    { timestamp: '2026-12-05T18:00:00.800Z', type: 'response_item', payload: { type: 'task_complete', turn_id: turnId } },
    { timestamp: '2026-12-05T18:00:01.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: '019a0000-0000-7000-8000-000000000099' } },
  ]);
  assertSilentFailure(runShellSnippet(command, { rollout: noMatch, provider_thread_id: threadId, provider_turn_id: turnId }));
});

test('lookup rejects dates normalized by Date.parse, invalid timestamps, malformed rows alongside valid candidate, and missing files', () => {
  const { command } = extractLookupDocs();
  const dir = makeTempSync('hook-timing-lookup-');
  const threadId = '019a0000-0000-7000-8000-000000000040';
  const turnId = '019a0000-0000-7000-8000-000000000041';

  const badTimestamps = [
    '2026-02-30T12:00:00.000Z',
    '2025-02-29T12:00:00Z',
    '2026-04-31T00:00:00Z',
    '2026-12-05T24:00:00Z',
    '2026-99-99T00:00:00Z',
    'not-a-date',
    1733421600,
    null,
    undefined,
  ];
  for (const [idx, badTs] of badTimestamps.entries()) {
    const file = writeRollout(dir, `bad-ts-${idx}.jsonl`, [
      { timestamp: '2026-12-05T18:00:00.000Z', type: 'session_meta', payload: { id: threadId } },
      {
        ...(badTs === undefined ? {} : { timestamp: badTs }),
        type: 'event_msg',
        payload: { type: 'task_complete', turn_id: turnId },
      },
    ]);
    assertSilentFailure(runShellSnippet(command, { rollout: file, provider_thread_id: threadId, provider_turn_id: turnId }));
  }

  const malformedWithValid = writeRollout(dir, 'malformed-with-valid.jsonl', [
    { timestamp: '2026-12-05T18:00:00.000Z', type: 'session_meta', payload: { id: threadId } },
    { timestamp: '2026-12-05T18:00:01.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: turnId } },
    '{not json at all SECRET_LINE',
  ]);
  assertSilentFailure(
    runShellSnippet(command, { rollout: malformedWithValid, provider_thread_id: threadId, provider_turn_id: turnId }),
    ['SECRET_LINE', 'malformed-with-valid.jsonl'],
  );

  const nonObjectRowWithValid = writeRollout(dir, 'non-object-row.jsonl', [
    { timestamp: '2026-12-05T18:00:00.000Z', type: 'session_meta', payload: { id: threadId } },
    'null',
    { timestamp: '2026-12-05T18:00:01.000Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: turnId } },
  ]);
  assertSilentFailure(runShellSnippet(command, { rollout: nonObjectRowWithValid, provider_thread_id: threadId, provider_turn_id: turnId }));

  const missingFile = path.join(dir, 'does-not-exist-secret-name.jsonl');
  assertSilentFailure(
    runShellSnippet(command, { rollout: missingFile, provider_thread_id: threadId, provider_turn_id: turnId }),
    ['does-not-exist-secret-name.jsonl'],
  );

  assertSilentFailure(
    runShellSnippet(command, { rollout: dir, provider_thread_id: threadId, provider_turn_id: turnId }),
    [dir],
  );
});
