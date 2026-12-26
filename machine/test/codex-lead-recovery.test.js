'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const codex = require('../../connectors/codex/machine');
const { makeTempSync } = require('../../test-support/run-dir');

function writeRollout(root, accountId, threadId, rows) {
  const file = path.join(root, accountId, 'sessions', '2026', '12', '05', `rollout-2026-12-05T00-00-00-${threadId}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, rows.map(r => typeof r === 'string' ? r : JSON.stringify(r)).join('\n') + '\n');
  return file;
}

test('onTurnEnded extracts model_evidence independently of usage_offset and recovers source_effort', async () => {
  const root = makeTempSync('wc-codex-rec-');
  const acctDir = path.join(root, 'acct');
  const file = writeRollout(root, 'acct', 'th-1', [
    { timestamp: '2026-12-05T00:00:01Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't1' } },
    { timestamp: '2026-12-05T00:00:02Z', type: 'turn_context', payload: { turn_id: 't1', model: 'gpt-6.1-sol', effort: 'high' } },
    { timestamp: '2026-12-05T00:00:03Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1' } },
    { timestamp: '2026-12-05T00:00:04Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't2' } },
    { timestamp: '2026-12-05T00:00:05Z', type: 'turn_context', payload: { turn_id: 't2', model: 'gpt-6-luna', effort: 'low' } },
    { timestamp: '2026-12-05T00:00:06Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't2' } },
    '{"truncated":',
  ]);
  // Remove trailing newline after truncated line to simulate partial write
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').slice(0, -1));

  const session = { account_dir: acctDir, model: 'gpt-6.1-sol', codex_thread_id: 'th-1', source_transcript: file };
  const r1 = await codex.onTurnEnded(session, { type: 'turn-ended', 'thread-id': 'th-1', 'turn-id': 't1' });
  assert.deepEqual(r1.model_evidence, { model: 'gpt-6.1-sol', effort: 'high', source_effort: 'high' });

  // Second offline hook for t2 still finds t2's turn_context and pre-downgrade source_effort even though usage_offset reached end
  const r2 = await codex.onTurnEnded(session, { type: 'turn-ended', 'thread-id': 'th-1', 'turn-id': 't2' });
  assert.deepEqual(r2.model_evidence, { model: 'gpt-6-luna', effort: 'low', source_effort: 'high' });

  delete session.model;
  session.command = ['codex', '-m', 'gpt-6.1-sol'];
  const legacy = await codex.onTurnEnded(session, { type: 'turn-ended', 'thread-id': 'th-1', 'turn-id': 't2' });
  assert.deepEqual(legacy.model_evidence, r2.model_evidence);
});

test('onTurnEnded handles hooks without turn-id only when newly read context is unambiguous and respects pane_baseline', async () => {
  const root = makeTempSync('wc-codex-notid-');
  const acctDir = path.join(root, 'acct');
  const preRows = [
    { timestamp: '2026-12-05T00:00:01Z', type: 'turn_context', payload: { turn_id: 't0', model: 'gpt-6-luna', effort: 'low' } },
  ];
  const file = writeRollout(root, 'acct', 'th-2', preRows);
  const baselineOffset = fs.statSync(file).size;

  fs.appendFileSync(file, [
    JSON.stringify({ timestamp: '2026-12-05T00:00:02Z', type: 'turn_context', payload: { turn_id: 't1', model: 'gpt-reserve', effort: 'low' } }),
    JSON.stringify({ timestamp: '2026-12-05T00:00:03Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1' } }),
  ].join('\n') + '\n');

  const session = {
    account_dir: acctDir,
    model: 'gpt-6.1-sol',
    codex_thread_id: 'th-2',
    source_transcript: file,
    pane_generation: 2,
    pane_baseline: { generation: 2, offset: baselineOffset },
  };
  // With turn-id t0 (before baseline), scoped out
  const rOld = await codex.onTurnEnded({ ...session, usage_offset: baselineOffset }, { type: 'turn-ended', 'thread-id': 'th-2', 'turn-id': 't0' });
  assert.equal(rOld.model_evidence, undefined);

  // Without turn-id, single completed turn in newly read slice -> unambiguous, first-turn downgrade -> source_effort null
  const rNew = await codex.onTurnEnded({ ...session, usage_offset: baselineOffset }, { type: 'turn-ended', 'thread-id': 'th-2' });
  assert.deepEqual(rNew.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: null });

  // Counterexample: ID-less hook with a trailing running turn (t2 started/context without task_complete) -> omitted
  fs.appendFileSync(file, JSON.stringify({ timestamp: '2026-12-05T00:00:04Z', type: 'turn_context', payload: { turn_id: 't2', model: 'gpt-6-luna', effort: 'low' } }) + '\n');
  const rTrailing = await codex.onTurnEnded({ ...session, usage_offset: baselineOffset }, { type: 'turn-ended', 'thread-id': 'th-2' });
  assert.equal(rTrailing.model_evidence, undefined);

  // Counterexample: ID-less hook with only a running turn (no task_complete) -> omitted
  const runOnlyStart = fs.statSync(file).size;
  fs.appendFileSync(file, JSON.stringify({ timestamp: '2026-12-05T00:00:05Z', type: 'turn_context', payload: { turn_id: 't3', model: 'gpt-6-luna', effort: 'low' } }) + '\n');
  const rNoTerminal = await codex.onTurnEnded({ ...session, usage_offset: runOnlyStart }, { type: 'turn-ended', 'thread-id': 'th-2' });
  assert.equal(rNoTerminal.model_evidence, undefined);
});

test('submissionBoundary and correlation handle new turn, delayed hook, steering, unbound startup, and turn_aborted', async () => {
  const root = makeTempSync('wc-codex-sub-');
  const acctDir = path.join(root, 'acct');

  // 1. Bound session: delayed hook from t1 must not settle Send Now for t2; t2 completes it
  const file = writeRollout(root, 'acct', 'th-sub', [
    { timestamp: '2026-12-05T00:00:01Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't1' } },
    { timestamp: '2026-12-05T00:00:02Z', type: 'turn_context', payload: { turn_id: 't1', model: 'gpt-6-luna', effort: 'low' } },
    { timestamp: '2026-12-05T00:00:03Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1' } },
  ]);
  const session = { account_dir: acctDir, model: 'gpt-6.1-sol', codex_thread_id: 'th-sub', source_transcript: file, pane_generation: 1 };
  const boundary = await codex.submissionBoundary(session, 'check status now', 'sub-1');
  assert.equal(boundary.unbound, false);
  assert.equal(boundary.offset, fs.statSync(file).size);

  const delayed = await codex.onTurnEnded(session, { type: 'turn-ended', 'thread-id': 'th-sub', 'turn-id': 't1' });
  assert.deepEqual(delayed.submission, { id: 'sub-1', state: 'running' });

  fs.appendFileSync(file, [
    JSON.stringify({ timestamp: '2026-12-05T00:00:04Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't2' } }),
    JSON.stringify({ timestamp: '2026-12-05T00:00:05Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'check status now' }] } }),
    JSON.stringify({ timestamp: '2026-12-05T00:00:06Z', type: 'turn_context', payload: { turn_id: 't2', model: 'gpt-6.1-sol', effort: 'medium' } }),
    JSON.stringify({ timestamp: '2026-12-05T00:00:07Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't2' } }),
  ].join('\n') + '\n');
  const finished = await codex.onTurnEnded(session, { type: 'turn-ended', 'thread-id': 'th-sub', 'turn-id': 't2' });
  assert.deepEqual(finished.submission, { id: 'sub-1', state: 'done' });

  // Counterexample: substring input must not match exact submission boundary
  const subSession = { account_dir: acctDir, model: 'gpt-6.1-sol', codex_thread_id: 'th-sub', source_transcript: file, pane_generation: 1 };
  await codex.submissionBoundary(subSession, 'status', 'sub-exact');
  fs.appendFileSync(file, [
    JSON.stringify({ timestamp: '2026-12-05T00:00:07Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't2b' } }),
    JSON.stringify({ timestamp: '2026-12-05T00:00:07Z', type: 'event_msg', payload: { type: 'user_message', message: 'check status now' } }),
    JSON.stringify({ timestamp: '2026-12-05T00:00:07Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't2b' } }),
  ].join('\n') + '\n');
  assert.deepEqual(await codex.submissionOutcome(subSession), { id: 'sub-exact', state: 'running' });

  // 2. Steered running turn + turn_aborted ignoring older abort
  const steerBoundary = await codex.submissionBoundary(session, 'steer this turn', 'sub-2');
  fs.appendFileSync(file, [
    JSON.stringify({ timestamp: '2026-12-05T00:00:08Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't3' } }),
    JSON.stringify({ timestamp: '2026-12-05T00:00:09Z', type: 'event_msg', payload: { type: 'turn_aborted', turn_id: 't3' } }),
  ].join('\n') + '\n');
  // t3 aborted without consuming sub-2 -> still running
  assert.deepEqual(await codex.submissionOutcome(session), { id: 'sub-2', state: 'running' });

  fs.appendFileSync(file, [
    JSON.stringify({ timestamp: '2026-12-05T00:00:10Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't4' } }),
    JSON.stringify({ timestamp: '2026-12-05T00:00:11Z', type: 'event_msg', payload: { type: 'user_message', message: 'steer this turn' } }),
  ].join('\n') + '\n');
  assert.deepEqual(await codex.submissionOutcome(session), { id: 'sub-2', state: 'running', consumed: true });
  fs.appendFileSync(file, JSON.stringify({ timestamp: '2026-12-05T00:00:12Z', type: 'event_msg', payload: { type: 'turn_aborted', turn_id: 't4' } }) + '\n');
  assert.deepEqual(await codex.submissionOutcome(session), { id: 'sub-2', state: 'aborted' });
  assert.equal(steerBoundary.id, 'sub-2');

  // 3. Unbound startup boundary bound on first [wc:role] completion, with strict timestamp evidence (> created_at)
  const unboundSession = { account_dir: acctDir, model: 'gpt-6.1-sol', pane_generation: 3 };
  const ub = await codex.submissionBoundary(unboundSession, 'early send now', 'sub-3');
  assert.equal(ub.unbound, true);
  assert.equal(ub.was_unbound, true);
  const preCreatedAt = new Date(Date.parse(ub.created_at) - 5000).toISOString();
  const sameMsCreatedAt = ub.created_at;
  const postCreatedAt = new Date(Date.parse(ub.created_at) + 1000).toISOString();
  writeRollout(root, 'acct', 'th-unbound', [
    { timestamp: preCreatedAt, type: 'event_msg', payload: { type: 'task_started', turn_id: 'tu1' } },
    { timestamp: preCreatedAt, type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '[wc:role] start' }] } },
    // Counterexamples: identical text before or at the exact same millisecond as Send Now must not settle sub-3
    { timestamp: preCreatedAt, type: 'event_msg', payload: { type: 'user_message', message: 'early send now' } },
    { timestamp: sameMsCreatedAt, type: 'event_msg', payload: { type: 'user_message', message: 'early send now' } },
    { timestamp: preCreatedAt, type: 'turn_context', payload: { turn_id: 'tu1', model: 'gpt-6.1-sol', effort: 'medium' } },
    { timestamp: preCreatedAt, type: 'event_msg', payload: { type: 'task_complete', turn_id: 'tu1' } },
  ]);
  const rUnboundPre = await codex.onTurnEnded(unboundSession, { type: 'turn-ended', 'thread-id': 'th-unbound', 'turn-id': 'tu1', 'input-messages': ['[wc:role] start'] });
  assert.equal(unboundSession.codex_thread_id, 'th-unbound');
  assert.equal(unboundSession.protected_submit.unbound, false);
  assert.deepEqual(rUnboundPre.submission, { id: 'sub-3', state: 'running' });

  // Now the real Send Now input arrives after created_at and completes in tu2
  const unboundFile = unboundSession.source_transcript;
  fs.appendFileSync(unboundFile, [
    JSON.stringify({ timestamp: postCreatedAt, type: 'event_msg', payload: { type: 'task_started', turn_id: 'tu2' } }),
    JSON.stringify({ timestamp: postCreatedAt, type: 'event_msg', payload: { type: 'user_message', message: 'early send now' } }),
    JSON.stringify({ timestamp: postCreatedAt, type: 'turn_context', payload: { turn_id: 'tu2', model: 'gpt-6.1-sol', effort: 'medium' } }),
    JSON.stringify({ timestamp: postCreatedAt, type: 'event_msg', payload: { type: 'task_complete', turn_id: 'tu2' } }),
  ].join('\n') + '\n');
  const rUnboundPost = await codex.onTurnEnded(unboundSession, { type: 'turn-ended', 'thread-id': 'th-unbound', 'turn-id': 'tu2' });
  assert.deepEqual(rUnboundPost.submission, { id: 'sub-3', state: 'done' });
});

test('usageFrom, onTurnEnded, and parseUsage classify ordinary, reserve, and bucketless readings', async () => {
  const root = makeTempSync('wc-codex-quota-');
  const acctDir = path.join(root, 'acct');
  const ordLine = { timestamp: '2026-12-05T00:00:01Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: 'codex', limit_name: null, primary: { used_percent: 25, window_minutes: 300, resets_at: 1800000000 } } } };
  const resLine = { timestamp: '2026-12-05T00:00:02Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: 'base_model_inference', limit_name: 'gpt-reserve', primary: { used_percent: 99, window_minutes: 300, resets_at: 1800005000 } } } };
  const unkLine = { timestamp: '2026-12-05T00:00:03Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: { used_percent: 50, window_minutes: 300, resets_at: 1800002000 } } } };

  assert.equal(codex.usageFrom(ordLine).quota_bucket, 'ordinary');
  assert.equal(codex.usageFrom(resLine).quota_bucket, 'reserve');
  assert.equal(codex.usageFrom(unkLine).quota_bucket, 'unknown');

  const file = writeRollout(root, 'acct', 'th-q', [ordLine, resLine, unkLine]);
  const session = { account_dir: acctDir, codex_thread_id: 'th-q', source_transcript: file };
  const res = await codex.onTurnEnded(session, { type: 'turn-ended', 'thread-id': 'th-q' });
  assert.equal(res.reading.quota_bucket, 'ordinary');
  assert.equal(res.reading.five_hour.used, 25);

  // Reserve-only rollout chunk is filtered out
  fs.appendFileSync(file, JSON.stringify(resLine) + '\n');
  const resOnly = await codex.onTurnEnded(session, { type: 'turn-ended', 'thread-id': 'th-q' });
  assert.equal(resOnly.reading, null);

  // Probe classification
  const probeMulti = codex.parseUsage({
    result: {
      ordinaryUsageAllowed: false,
      rateLimits: { limitId: 'base_model_inference', limitName: 'gpt-reserve', primary: { windowDurationMins: 300, usedPercent: 10, resetsAt: 1800000000 } },
      rateLimitsByLimitId: {
        base_model_inference: { limitId: 'base_model_inference', limitName: 'gpt-reserve', primary: { windowDurationMins: 300, usedPercent: 10, resetsAt: 1800000000 } },
        codex: { limitId: 'codex', primary: { windowDurationMins: 300, usedPercent: 100, resetsAt: 1800001000 } },
      },
    },
  });
  assert.equal(probeMulti.quota_bucket, 'ordinary');
  assert.equal(probeMulti.ordinary_allowed, false);
  assert.equal(probeMulti.five_hour.used, 100);

  const probeLegacy = codex.parseUsage({
    result: { rateLimits: { primary: { windowDurationMins: 300, usedPercent: 40, resetsAt: 1800000000 } } },
  });
  assert.equal(probeLegacy.quota_bucket, 'unknown');
  assert.equal(Object.hasOwn(probeLegacy, 'ordinary_allowed'), false);

  const probeNull = codex.parseUsage({
    result: { ordinaryUsageAllowed: null, rateLimits: { limitId: 'codex', primary: { windowDurationMins: 300, usedPercent: 0, resetsAt: 1800000000 } } },
  });
  assert.equal(probeNull.quota_bucket, 'ordinary');
  assert.equal(probeNull.ordinary_allowed, null);

  // Confirmed ordinary bucket with no windows preserves explicit ordinaryUsageAllowed (false or null) without taking reserve/bucketless windows
  const probeEmptyOrdinaryDenied = codex.parseUsage({
    result: {
      ordinaryUsageAllowed: false,
      rateLimits: { limitId: 'base_model_inference', limitName: 'gpt-reserve', primary: { windowDurationMins: 300, usedPercent: 10, resetsAt: 1800000000 } },
      rateLimitsByLimitId: {
        base_model_inference: { limitId: 'base_model_inference', limitName: 'gpt-reserve', primary: { windowDurationMins: 300, usedPercent: 10, resetsAt: 1800000000 } },
        codex: { limitId: 'codex', primary: null, secondary: null, planType: 'plus' },
      },
    },
  });
  assert.deepEqual(probeEmptyOrdinaryDenied, {
    five_hour: null,
    week: null,
    plan_type: 'plus',
    quota_bucket: 'ordinary',
    ordinary_allowed: false,
  });

  const probeEmptyOrdinaryNull = codex.parseUsage({
    result: {
      ordinaryUsageAllowed: null,
      rateLimits: { limitId: 'codex', primary: null, secondary: null },
    },
  });
  assert.deepEqual(probeEmptyOrdinaryNull, {
    five_hour: null,
    week: null,
    quota_bucket: 'ordinary',
    ordinary_allowed: null,
  });

  // Reserve-only without ordinaryUsageAllowed throws rather than contributing reserve availability/reset
  assert.throws(() => codex.parseUsage({
    result: {
      rateLimits: { limitId: 'base_model_inference', limitName: 'gpt-reserve', primary: { windowDurationMins: 300, usedPercent: 10, resetsAt: 1800000000 } },
    },
  }), /no usage windows/);
});

test('command passes explicit model and effort on resume', () => {
  const argv = codex.command(
    { role: 'lead', model: 'gpt-6.1-sol' },
    { name: 'wc-t-lead', codex_thread_id: 'th-r', effort: 'high' },
    '/tmp/work',
    { stateDir: '/tmp/state', tools: false, resume: true },
  ).argv;
  const mIdx = argv.indexOf('-m');
  assert.ok(mIdx >= 0 && argv[mIdx + 1] === 'gpt-6.1-sol');
  assert.ok(argv.includes('model_reasoning_effort=high'));
  assert.deepEqual(argv.slice(-2), ['resume', 'th-r']);
  const custom = codex.command(
    { role: 'lead', model: 'gpt-6.1-sol' },
    { name: 'wc-t-lead', codex_thread_id: 'th-r', effort: 'true' },
    '/tmp/work',
    { tools: false, resume: true },
  ).argv;
  assert.ok(custom.includes('model_reasoning_effort="true"'));
});

test('onTurnEnded ignores pre-baseline source quota on replacement pane while keeping sourceView and later destination quota', async () => {
  const root = makeTempSync('wc-codex-baseline-quota-');
  const sourceAcctDir = path.join(root, 'source-acct');
  const destAcctDir = path.join(root, 'dest-acct');
  const sourceRows = [
    { timestamp: '2026-12-05T00:00:01Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't1' } },
    { timestamp: '2026-12-05T00:00:02Z', type: 'turn_context', payload: { turn_id: 't1', model: 'gpt-6.1-sol', effort: 'high' } },
    { timestamp: '2026-12-05T00:00:03Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: 'codex', limit_name: null, primary: { used_percent: 100, window_minutes: 300, resets_at: 1800000000 } } } },
    { timestamp: '2026-12-05T00:00:04Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1' } },
  ];
  const sourceFile = writeRollout(root, 'source-acct', 'th-switch', sourceRows);
  const destFile = writeRollout(root, 'dest-acct', 'th-switch', sourceRows);
  const baselineOffset = fs.statSync(destFile).size;

  // Replacement pane runs a turn with only a reserve quota row after the copied rollout boundary
  fs.appendFileSync(destFile, [
    JSON.stringify({ timestamp: '2026-12-05T00:01:01Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't2' } }),
    JSON.stringify({ timestamp: '2026-12-05T00:01:02Z', type: 'turn_context', payload: { turn_id: 't2', model: 'gpt-reserve', effort: 'low' } }),
    JSON.stringify({ timestamp: '2026-12-05T00:01:03Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: 'base_model_inference', limit_name: 'gpt-reserve', primary: { used_percent: 10, window_minutes: 300, resets_at: 1800005000 } } } }),
    JSON.stringify({ timestamp: '2026-12-05T00:01:04Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't2' } }),
  ].join('\n') + '\n');

  const replacementSession = {
    account_dir: destAcctDir,
    model: 'gpt-6.1-sol',
    codex_thread_id: 'th-switch',
    source_transcript: destFile,
    usage_offset: 0,
    pane_generation: 2,
    pane_baseline: { generation: 2, offset: baselineOffset },
  };
  const rReserveOnly = await codex.onTurnEnded(replacementSession, { type: 'turn-ended', 'thread-id': 'th-switch', 'turn-id': 't2' });
  assert.equal(rReserveOnly.reading, null);
  assert.deepEqual(rReserveOnly.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'high' });

  // Prior pane sourceView retains its own generation/baseline/cursor and still reads the unread 100% source quota
  const sourceView = {
    account_dir: sourceAcctDir,
    model: 'gpt-6.1-sol',
    codex_thread_id: 'th-switch',
    source_transcript: sourceFile,
    usage_offset: 0,
    pane_generation: 1,
    pane_baseline: { generation: 1, offset: 0 },
  };
  const rSource = await codex.onTurnEnded(sourceView, { type: 'turn-ended', 'thread-id': 'th-switch', 'turn-id': 't1' });
  assert.equal(rSource.reading.quota_bucket, 'ordinary');
  assert.equal(rSource.reading.five_hour.used, 100);

  // Genuine ordinary destination row later is read normally
  fs.appendFileSync(destFile, [
    JSON.stringify({ timestamp: '2026-12-05T00:02:01Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't3' } }),
    JSON.stringify({ timestamp: '2026-12-05T00:02:02Z', type: 'turn_context', payload: { turn_id: 't3', model: 'gpt-6.1-sol', effort: 'high' } }),
    JSON.stringify({ timestamp: '2026-12-05T00:02:03Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: 'codex', limit_name: null, primary: { used_percent: 15, window_minutes: 300, resets_at: 1800009000 } } } }),
    JSON.stringify({ timestamp: '2026-12-05T00:02:04Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't3' } }),
  ].join('\n') + '\n');
  const rGenuineDest = await codex.onTurnEnded(replacementSession, { type: 'turn-ended', 'thread-id': 'th-switch', 'turn-id': 't3' });
  assert.equal(rGenuineDest.reading.quota_bucket, 'ordinary');
  assert.equal(rGenuineDest.reading.five_hour.used, 15);
  assert.deepEqual(rGenuineDest.model_evidence, { model: 'gpt-6.1-sol', effort: 'high', source_effort: 'high' });
});

test('Codex leadInputComposer distinguishes empty, verified draft, pasteIndicator, clipped, and overlay panes', () => {
  assert.deepEqual(codex.leadInputComposer({}, '› Ask Codex to do anything\n  ? for shortcuts\n'), { focused: true, empty: true });
  assert.deepEqual(codex.leadInputComposer({}, '› \n'), { focused: true, empty: true });
  assert.deepEqual(codex.leadInputComposer({}, '› exact single line draft\n  ? for shortcuts\n'), { focused: true, empty: false, draft: 'exact single line draft' });
  assert.deepEqual(codex.leadInputComposer({}, '› line one\nline two\n100% context left\n'), { focused: true, empty: false, draft: 'line one\nline two' });
  assert.deepEqual(codex.leadInputComposer({}, '› [Pasted Content 4500 chars]\n'), { focused: true, empty: false, pasteIndicator: true, paste_text: '[Pasted Content 4500 chars]' });
  assert.deepEqual(codex.leadInputComposer({}, '› clipped prefix…\n'), { focused: true, empty: false, draft: 'clipped prefix…', truncated: true });
  assert.deepEqual(codex.leadInputComposer({}, '› exact draft\nPress enter to confirm\n'), { focused: false, empty: false });
  assert.deepEqual(codex.leadInputComposer({}, 'no prompt here'), { focused: false, empty: false });
});

test('Codex leadInputBoundary, leadInputEvidence, leadInputTurn, and leadInputCompletion handle acceptance, same-turn Send now, abort, and negatives', async () => {
  const root = makeTempSync('wc-codex-evidence-');
  const acctDir = path.join(root, 'acct');
  const file = writeRollout(root, 'acct', 'th-ev', [
    { timestamp: '2026-12-06T00:00:01Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't1' } },
    { timestamp: '2026-12-06T00:00:02Z', type: 'event_msg', payload: { type: 'user_message', message: 'pre-boundary text' } },
    { timestamp: '2026-12-06T00:00:03Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1' } },
  ]);
  // Unbound session returns null boundary
  assert.equal(await codex.leadInputBoundary({ account_dir: acctDir }, '› Ask Codex to do anything\n'), null);

  const session = { account_dir: acctDir, codex_thread_id: 'th-ev', source_transcript: file, pane_generation: 2 };
  const boundary = await codex.leadInputBoundary(session, '› Ask Codex to do anything\n');
  assert.equal(boundary.file, file);
  assert.equal(boundary.boundary_offset, fs.statSync(file).size);
  assert.equal(boundary.thread_id, 'th-ev');
  assert.equal(boundary.pane_generation, 2);

  // Negative: pre-boundary text does not count as post-boundary acceptance
  assert.deepEqual(
    await codex.leadInputEvidence(session, { text: 'pre-boundary text', boundary, intent: 'ordinary', pane_generation: 2 }, ''),
    { disposition: 'pending' }
  );

  // Negative: UserMessage without turn_id or user_message without task_started stays pending
  fs.appendFileSync(file, JSON.stringify({ timestamp: '2026-12-06T00:00:04Z', type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', content: [{ type: 'input_text', text: 'orphan msg' }] } } }) + '\n');
  assert.deepEqual(
    await codex.leadInputEvidence(session, { text: 'orphan msg', boundary, intent: 'ordinary', pane_generation: 2 }, ''),
    { disposition: 'pending' }
  );

  // Active turn t2 with Send now same-turn input
  fs.appendFileSync(file, [
    JSON.stringify({ timestamp: '2026-12-06T00:00:05Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't2' } }),
    JSON.stringify({ timestamp: '2026-12-06T00:00:06Z', type: 'event_msg', payload: { type: 'user_message', message: 'initial turn' } }),
    JSON.stringify({ timestamp: '2026-12-06T00:00:07Z', type: 'event_msg', payload: { type: 'user_message', message: 'steer same turn' } }),
  ].join('\n') + '\n');

  const sameTurnEv = await codex.leadInputEvidence(session, { text: 'steer same turn', boundary, turn_id: 't2', intent: 'send_now', pane_generation: 2 }, '');
  assert.equal(sameTurnEv.disposition, 'accepted');
  assert.equal(sameTurnEv.turn_id, 't2');
  assert.equal(sameTurnEv.turn_state, 'active');
  assert.equal(sameTurnEv.same_turn, true);
  assert.equal(sameTurnEv.transcript_record.file, file);

  // Substring negative must remain pending
  assert.deepEqual(
    await codex.leadInputEvidence(session, { text: 'steer', boundary, intent: 'ordinary', pane_generation: 2 }, ''),
    { disposition: 'pending' }
  );

  // leadInputTurn reports active, leadInputCompletion reports pending while active
  assert.deepEqual(await codex.leadInputTurn(session, '', { turn_id: 't2', boundary }), { turn_id: 't2', turn_state: 'active' });
  assert.deepEqual(await codex.leadInputCompletion(session, { 'thread-id': 'th-ev', 'turn-id': 't2' }, { turn_id: 't2', boundary }, ''), { turn_id: 't2', disposition: 'pending', reason: 'turn_active' });

  // Matched abort settles turn_state: 'ended', aborted: true, interrupted: true and usage reading
  fs.appendFileSync(file, [
    JSON.stringify({ timestamp: '2026-12-06T00:00:08Z', type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: 'codex', primary: { used_percent: 42, window_minutes: 300, resets_at: 1800000000 } } } }),
    JSON.stringify({ timestamp: '2026-12-06T00:00:09Z', type: 'event_msg', payload: { type: 'turn_aborted', turn_id: 't2' } }),
  ].join('\n') + '\n');

  const abortedEv = await codex.leadInputEvidence(session, { text: 'steer same turn', boundary, turn_id: 't2', intent: 'send_now', pane_generation: 2 }, '');
  assert.equal(abortedEv.disposition, 'accepted');
  assert.equal(abortedEv.turn_state, 'ended');
  assert.equal(abortedEv.aborted, true);
  assert.equal(abortedEv.interrupted, true);
  assert.equal(abortedEv.reading.five_hour.used, 42);

  const turnAfterAbort = await codex.leadInputTurn(session, '', { turn_id: 't2', boundary });
  assert.equal(turnAfterAbort.turn_state, 'ended');
  assert.equal(turnAfterAbort.aborted, true);
  assert.equal(turnAfterAbort.interrupted, true);

  const compAfterAbort = await codex.leadInputCompletion(session, { 'thread-id': 'th-ev', 'turn-id': 't2' }, { turn_id: 't2', boundary }, '');
  assert.equal(compAfterAbort.disposition, 'terminal');
  assert.equal(compAfterAbort.aborted, true);
  assert.equal(compAfterAbort.interrupted, true);
  assert.equal(compAfterAbort.reading.five_hour.used, 42);

  // Thread mismatch and replaced rollout file negatives
  assert.equal((await codex.leadInputCompletion(session, { 'thread-id': 'other', 'turn-id': 't2' }, { turn_id: 't2', boundary }, '')).disposition, 'pending');
  fs.unlinkSync(file);
  fs.writeFileSync(file, JSON.stringify({ timestamp: '2026-12-06T00:00:10Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't9' } }) + '\n');
  assert.deepEqual(
    await codex.leadInputEvidence(session, { text: 'steer same turn', boundary, intent: 'ordinary', pane_generation: 2 }, ''),
    { disposition: 'pending' }
  );
  assert.deepEqual(await codex.leadInputTurn(session, '', { turn_id: 't2', boundary }), { turn_id: 't2', turn_state: 'unknown' });
});

test('Codex observeTerminalState provides positive permission evidence and refuses unknown/ambiguous/modal/refocused panes', () => {
  const prompt1 = [
    'Would you like to run the following command?',
    '  ls -la',
    '› 1. Yes, proceed (y)',
    '  2. Yes, and don\'t ask again for commands that start with ls',
    '  3. No, and tell Codex what to do differently (esc)',
    'Press enter to confirm or esc to cancel',
  ].join('\n');
  const obs1 = codex.observeTerminalState({}, prompt1);
  assert.equal(obs1.focus, 'prompt');
  assert.equal(obs1.prompt.recognized, true);
  assert.equal(obs1.prompt.scope, 'permission');
  assert.equal(obs1.prompt.action, 'approve_once');
  assert.deepEqual(obs1.prompt.allowed_actions, ['approve_once', 'approve_session', 'reject']);
  assert.equal(obs1.prompt.action_visible, true);
  assert.equal(obs1.prompt.action_line, 2);
  assert.deepEqual(obs1.prompt.action_keys, { approve_once: ['Enter', 'C-m'], reject: ['Escape'], amend: ['Tab'] });
  assert.deepEqual(obs1.prompt.authorized_keys, { confirm: ['Enter', 'C-m'], cancel: ['Escape'], amend: ['Tab'] });
  assert.equal(obs1.composer.focused, false);

  // Replacement / selection change updates content_text and action
  const prompt2 = prompt1.replace('› 1. Yes, proceed (y)', '  1. Yes, proceed (y)').replace('  3. No,', '› 3. No,');
  const obs2 = codex.observeTerminalState({}, prompt2);
  assert.equal(obs2.prompt.recognized, true);
  assert.equal(obs2.prompt.action, 'reject');
  assert.equal(obs2.prompt.action_line, 4);
  assert.deepEqual(obs2.prompt.action_keys, { reject: ['Enter', 'C-m', 'Escape'], amend: ['Tab'] });
  assert.notEqual(obs2.prompt.content_text, obs1.prompt.content_text);

  // Unknown scope, missing selection, ambiguous multi-selection, unknown option, and modals refuse
  for (const bad of [
    '› Ask Codex to do anything\nPress enter to confirm\n',
    'Would you like to run the following command?\n  1. Yes, proceed (y)\nPress enter to confirm\n',
    'Would you like to run the following command?\n› 1. Yes, proceed (y)\n› 3. No, cancel\nPress enter to confirm\n',
    'Would you like to run the following command?\n› 1. Something else entirely\nPress enter to confirm\n',
  ]) {
    const res = codex.observeTerminalState({}, bad);
    assert.equal(res.focus, 'prompt');
    assert.equal(res.prompt.recognized, false);
    assert.deepEqual(res.prompt.authorized_keys, { confirm: [], cancel: [], amend: [] });
  }
  assert.equal(codex.observeTerminalState({}, 'Do you trust the contents of this directory?').focus, 'modal');
  assert.equal(codex.observeTerminalState({}, 'Select a model').focus, 'modal');

  // Refocus back to composer reuses leadInputComposer
  const compIdle = codex.observeTerminalState({}, '› Ask Codex to do anything\n  ? for shortcuts\n');
  assert.equal(compIdle.focus, 'composer');
  assert.equal(compIdle.composer.found, true);
  assert.equal(compIdle.composer.focused, true);
  assert.equal(compIdle.composer.empty, true);
  assert.equal(compIdle.composer.idle_footer, true);

  const compDraft = codex.observeTerminalState({}, '› exact draft\n  100% context left\n');
  assert.equal(compDraft.focus, 'composer');
  assert.equal(compDraft.composer.empty, false);
  assert.equal(compDraft.composer.draft_text, 'exact draft');
});

test('Codex leadInputEvidence rejects unbound explicit UserMessage rows, thread/file mismatches, and later unrelated duplicates', async () => {
  const root = makeTempSync('wc-codex-coord-');
  const acctDir = path.join(root, 'acct');
  const file = writeRollout(root, 'acct', 'th-coord', [
    { timestamp: '2026-12-06T00:00:01Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't0' } },
    { timestamp: '2026-12-06T00:00:02Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't0' } },
  ]);
  const session = { account_dir: acctDir, codex_thread_id: 'th-coord', source_transcript: file, pane_generation: 1 };
  const boundary = await codex.leadInputBoundary(session, '› Ask Codex to do anything\n');

  // Unbound explicit item_completed UserMessage row (no task_started/turn_context for t-unbound) must be refused
  fs.appendFileSync(file, JSON.stringify({
    timestamp: '2026-12-06T00:00:03Z',
    type: 'event_msg',
    payload: { type: 'item_completed', turn_id: 't-unbound', item: { type: 'UserMessage', content: [{ type: 'input_text', text: 'unbound msg' }] } },
  }) + '\n');
  assert.deepEqual(
    await codex.leadInputEvidence(session, { text: 'unbound msg', boundary, intent: 'ordinary', pane_generation: 1 }, ''),
    { disposition: 'pending' }
  );

  // Thread or transcript mismatch against original bound session must be refused
  fs.appendFileSync(file, [
    JSON.stringify({ timestamp: '2026-12-06T00:00:04Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't1' } }),
    JSON.stringify({ timestamp: '2026-12-06T00:00:05Z', type: 'event_msg', payload: { type: 'item_completed', turn_id: 't1', item: { type: 'UserMessage', content: [{ type: 'input_text', text: 'bound msg' }] } } }),
  ].join('\n') + '\n');
  assert.deepEqual(
    await codex.leadInputEvidence({ ...session, codex_thread_id: 'th-other' }, { text: 'bound msg', boundary, intent: 'ordinary', pane_generation: 1 }, ''),
    { disposition: 'pending' }
  );
  assert.deepEqual(
    await codex.leadInputEvidence({ ...session, source_transcript: file + '.other' }, { text: 'bound msg', boundary, intent: 'ordinary', pane_generation: 1 }, ''),
    { disposition: 'pending' }
  );

  // Distinct bound post-boundary coordinate succeeds
  const accepted = await codex.leadInputEvidence(session, { text: 'bound msg', boundary, intent: 'ordinary', pane_generation: 1 }, '');
  assert.equal(accepted.disposition, 'accepted');
  assert.equal(accepted.turn_id, 't1');

  // Later unrelated turn with identical text makes attribution non-unique -> pending
  fs.appendFileSync(file, [
    JSON.stringify({ timestamp: '2026-12-06T00:00:06Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1' } }),
    JSON.stringify({ timestamp: '2026-12-06T00:00:07Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't2' } }),
    JSON.stringify({ timestamp: '2026-12-06T00:00:08Z', type: 'event_msg', payload: { type: 'user_message', message: 'bound msg' } }),
  ].join('\n') + '\n');
  assert.deepEqual(
    await codex.leadInputEvidence(session, { text: 'bound msg', boundary, intent: 'ordinary', pane_generation: 1 }, ''),
    { disposition: 'pending' }
  );
});

test('idle initialize binds first Codex role turn to an unbound receipt', async () => {
  const root = makeTempSync('wc-codex-init-');
  const session = { name: 'wc-t-lead', idle_start: true, account_dir: path.join(root, 'acct'), pane_generation: 1 };
  assert.equal(await codex.leadInputBoundary(session, '', { kind: 'ordinary' }), null);
  const boundary = await codex.leadInputBoundary(session, '', { kind: 'initialize' });
  assert.equal(boundary.unbound, true);
  const text = codex.firstMessage({ role: 'lead', brief: '[wc:init]\ncontext' }, '/role.md');
  const receipt = { text, boundary, intent: 'ordinary' };
  assert.deepEqual(await codex.leadInputEvidence(session, receipt, ''), { disposition: 'pending' });
  const at = new Date(Date.parse(boundary.created_at) + 1000).toISOString();
  const before = new Date(Date.parse(boundary.created_at) - 1000).toISOString();
  writeRollout(root, 'acct', 'th-init', [
    { timestamp: before, type: 'event_msg', payload: { type: 'task_started', turn_id: 'old' } },
    { timestamp: before, type: 'event_msg', payload: { type: 'user_message', message: text } },
    { timestamp: before, type: 'event_msg', payload: { type: 'task_complete', turn_id: 'old' } },
    { timestamp: at, type: 'event_msg', payload: { type: 'task_started', turn_id: 't1' } },
    { timestamp: at, type: 'event_msg', payload: { type: 'user_message', message: text } },
    { timestamp: at, type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1' } },
  ]);
  await codex.onTurnEnded(session, { type: 'turn-ended', 'thread-id': 'th-init', 'turn-id': 't1', 'input-messages': [text] });
  assert.equal(session.codex_thread_id, 'th-init');
  const evidence = await codex.leadInputEvidence(session, receipt, '');
  assert.equal(evidence.disposition, 'accepted');
  assert.equal(evidence.turn_id, 't1');
  assert.equal(boundary.offset, 0);
  assert.equal(boundary.was_unbound, true);
});

// Synthetic panes derived from the rust-v0.172.0 rate_limit_switch_prompt_popup snapshot.
const pickerFixture = name => fs.readFileSync(path.join(__dirname, 'fixtures/codex-picker', name), 'utf8');
const BLOCKED_COMPOSER = { found: false, focused: false, empty: false };

test('Codex model picker: every selected row and the wrapped forms are a recognised modal with no composer', () => {
  const lines = new Map();
  // action_line is the zero-based row that exposes "esc back", never the "enter select" row.
  const cases = [
    ['selected-1.txt', 10], ['selected-2.txt', 10], ['selected-3.txt', 10],
    ['wrapped.txt', 14],            // "enter select · esc" on row 13, "back" on row 14
    ['wrapped-after-dot.txt', 11],  // "enter select ·" on row 10, "esc back" on row 11
    ['wrapped-before-dot.txt', 11], // "enter select" on row 10, "· esc back" on row 11
  ];
  for (const [file, backRow] of cases) {
    const pane = pickerFixture(file);
    assert.deepEqual(codex.leadInputComposer({}, pane), { focused: false, empty: false }, file);
    assert.equal(codex.readyText({}, pane), false, file);
    const obs = codex.observeTerminalState({}, pane);
    assert.equal(obs.focus, 'prompt', file);
    assert.equal(obs.overlay, 'model_picker', file);
    assert.deepEqual(obs.composer, BLOCKED_COMPOSER, file);
    assert.equal(obs.prompt.recognized, true, file);
    assert.deepEqual(codex.dismissOverlayKeys({}, pane), ['Escape'], file);
    assert.equal(obs.prompt.scope, 'model_picker', file);
    assert.equal(obs.prompt.action, 'cancel', file);
    assert.equal(obs.prompt.action_visible, true, file);
    assert.deepEqual(obs.prompt.action_keys, { cancel: ['Escape'] }, file);
    assert.deepEqual(obs.prompt.authorized_keys, { confirm: [], cancel: ['Escape'], amend: [] }, file);
    assert.equal(obs.prompt.action_line, backRow, file);
    assert.equal('selected' in obs.prompt, false, file);
    lines.set(file, obs.prompt.content_text);
  }
  // Moving the selection changes the content bound to the Back action.
  assert.notEqual(lines.get('selected-1.txt'), lines.get('selected-2.txt'));
  assert.notEqual(lines.get('selected-2.txt'), lines.get('selected-3.txt'));
  // Without any picker the composer check is untouched.
  assert.deepEqual(codex.leadInputComposer({}, '› Ask Codex to do anything\n  ? for shortcuts\n'), { focused: true, empty: true });
});

test('Codex model picker: partial pictures block input but never offer a key', () => {
  const full = pickerFixture('selected-1.txt');
  const partials = [
    full.replace(/\n  enter select · esc back\n$/, '\n'),                       // footer not drawn yet
    full.replace('  3. Keep current model (never show again)  Hide future rate limit reminders\n                                            about switching models\n', ''),
    full.replace('› 1.', '  1.'),                                              // no selected row
    full.replace('  2. Keep current model', '› 2. Keep current model'),         // two selected rows
    '  Approaching rate limits\n',                                              // only the title
    full.split('\n').slice(3).join('\n'),                                       // title scrolled off, footer and choices left
    pickerFixture('wrapped-gap.txt'),                                           // "esc" and "back" not on adjacent rows: no provable Back row
  ];
  for (const pane of partials) {
    const obs = codex.observeTerminalState({}, pane);
    assert.equal(obs.focus, 'modal', pane);
    assert.equal(obs.overlay, 'model_picker', pane);
    assert.equal(obs.prompt.recognized, false, pane);
    assert.equal(codex.dismissOverlayKeys({}, pane), null, pane);
    assert.equal(obs.prompt.action, null, pane);
    assert.equal(obs.prompt.action_visible, false, pane);
    assert.deepEqual(obs.prompt.action_keys, {}, pane);
    assert.deepEqual(obs.prompt.authorized_keys, { confirm: [], cancel: [], amend: [] }, pane);
    assert.deepEqual(obs.composer, BLOCKED_COMPOSER, pane);
    assert.deepEqual(codex.leadInputComposer({}, pane), { focused: false, empty: false }, pane);
  }
});

test('Codex model picker: scrollback mentions, a live composer and long pastes are not the picker', () => {
  const picker = pickerFixture('selected-1.txt');
  const composerBelow = '\n› Ask Codex to do anything\n  ? for shortcuts   100% context left\n';
  // The whole picture left in scrollback above a genuine empty composer or draft.
  assert.deepEqual(codex.leadInputComposer({}, picker + composerBelow), { focused: true, empty: true });
  assert.equal(codex.observeTerminalState({}, picker + composerBelow).focus, 'composer');
  const draftBelow = picker + '\n› my own draft\n  ? for shortcuts\n';
  assert.deepEqual(codex.leadInputComposer({}, draftBelow), { focused: true, empty: false, draft: 'my own draft' });
  assert.equal(codex.observeTerminalState({}, draftBelow).prompt.recognized, false);
  // Prose that merely mentions the words.
  for (const prose of [
    '• The rate limit screen says Approaching rate limits and offers to Keep current model.\n\n› Ask Codex to do anything\n  ? for shortcuts\n',
    '• Choose 2. Keep current model, then press enter select · esc back\n\n› typed text\n  ? for shortcuts\n',
  ]) {
    assert.equal(codex.observeTerminalState({}, prose).focus, 'composer', prose);
    assert.equal(codex.observeTerminalState({}, prose).overlay, undefined, prose);
  }
  // A genuine long paste indicator keeps its existing meaning.
  const paste = '› [Pasted Content 4500 chars]\n  ? for shortcuts\n';
  assert.deepEqual(codex.leadInputComposer({}, paste), { focused: true, empty: false, pasteIndicator: true, paste_text: '[Pasted Content 4500 chars]' });
  const pasteObs = codex.observeTerminalState({}, paste);
  assert.equal(pasteObs.focus, 'composer');
  assert.equal(pasteObs.composer.paste_indicator, true);
  assert.equal(pasteObs.composer.paste_text, '[Pasted Content 4500 chars]');
  // A long draft that quotes the picker title is still a draft behind the composer footer.
  const quoted = '› Approaching rate limits\n  Switch to x for lower credit usage?\n  ? for shortcuts\n';
  assert.equal(codex.observeTerminalState({}, quoted).focus, 'composer');
  // Existing permission prompt and overlay behaviour is unchanged.
  const perm = codex.observeTerminalState({}, 'Would you like to run the following command?\n  ls\n› 1. Yes, proceed (y)\n  2. No, and tell Codex what to do differently (esc)\nPress enter to confirm or esc to cancel\n');
  assert.equal(perm.prompt.scope, 'permission');
  assert.equal(perm.overlay, undefined);
  assert.equal(codex.observeTerminalState({}, 'Select a model').focus, 'modal');
});
