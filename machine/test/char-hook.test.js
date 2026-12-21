'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { makeTempSync } = require('../../test-support/run-dir');
const { resolveHookProvider, hookTimingConfig, isTimingConsistent, sanitizeIsoTimestamp, sanitizeHookTiming, buildTimingLogRecord, formatTimingLogLine, createAsyncTraceLogger } = require('../lib/hook-timing');
const hook = path.join(process.cwd(), 'machine/hook.sh');
function setup() {
  const state = makeTempSync('char-hook-');
  fs.writeFileSync(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: 1 }));
  return { state, env: { ...process.env, WHEELCHAIR_STATE_DIR: state, WHEELCHAIR_SESSION_TOKEN: 'synthetic', WHEELCHAIR_SESSION_NAME: 'wc-env' } };
}
function events(state) {
  const dir = path.join(state, 'spool/events');
  return fs.existsSync(dir) ? fs.readdirSync(dir).map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) : [];
}
test('hook transports stdin for Claude, Pi and Antigravity with its environment session', () => {
  const { state, env } = setup();
  for (const [kind, args, payload, expected] of [
    ['claude', ['wc-claude'], { hook_event_name: 'Stop', transcript_path: '/claude' }, { type: 'turn-ended', session: 'wc-claude', transcript_path: '/claude' }],
    ['pi', ['wc-pi'], { hook_event_name: 'agent_settled', turn: 7, entry_id: 'answer' }, { type: 'turn-ended', session: 'wc-pi', turn_id: 7, entry_id: 'answer' }],
    ['agy', [], { hookEventName: 'Stop', conversationId: 'conversation' }, { type: 'turn-ended', session: 'wc-env', conversation_id: 'conversation' }],
  ]) {
    const before = events(state).length;
    const result = spawnSync(hook, [kind, ...args], { env, input: JSON.stringify(payload), timeout: 5000 });
    assert.equal(result.status, 0, kind);
    const all = events(state); assert.equal(all.length, before + 1, kind);
    const event = all.find(e => e.session === expected.session);
    for (const [key, value] of Object.entries(expected)) assert.equal(event[key], value, `${kind} ${key}`);
  }
});
test('Codex hook takes the last argument while stdin remains open', async () => {
  const { state, env } = setup();
  const child = spawn(hook, ['codex', 'wc-codex', 'ignored', JSON.stringify({ type: 'agent-turn-complete', 'last-assistant-message': 'answer' })], { env, stdio: ['pipe', 'ignore', 'pipe'] });
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('hook waited for stdin')); }, 5000);
    child.once('error', reject); child.once('close', code => { clearTimeout(timer); resolve(code); });
  });
  assert.equal(code, 0);
  const [event] = events(state); assert.equal(event.type, 'turn-ended'); assert.equal(event.session, 'wc-codex'); assert.equal(event['last-assistant-message'], 'answer');
});

test('Codex finish argument built from a 1 MiB handoff runs, and the old inline text cannot start', { skip: process.platform !== 'linux' }, async () => {
  const { state, env } = setup();
  const { writeHandoff } = require('../lib/handoff-file');
  const inline = `[wc:init]\n[wc:context succession]\n${JSON.stringify({ thread: 't', title: 'Lead', payload: `PRIVATE_CONTEXT${'x'.repeat(1024 * 1024)}` })}`;
  const { handoff } = await writeHandoff(state, 'wc-codex', inline);
  const finish = text => {
    const argument = JSON.stringify({ type: 'agent-turn-complete', 'turn-id': 'turn-1', 'input-messages': [text], 'last-assistant-message': 'done' });
    return { argument, result: spawnSync(hook, ['codex', 'wc-codex', argument], { env, input: '', timeout: 5000 }) };
  };
  const short = finish(handoff.prompt);
  assert.equal(short.result.status, 0);
  assert.ok(Buffer.byteLength(short.argument) < 8192, `${Buffer.byteLength(short.argument)} bytes`);
  assert.equal(short.argument.includes('PRIVATE_CONTEXT'), false);
  assert.equal(events(state).length, 1);
  assert.equal(finish(inline).result.error?.code, 'E2BIG');
  assert.equal(events(state).length, 1);
});
test('bridge attaches allowlisted hook_timing for Codex agent-turn-complete and Claude Stop and StopFailure', () => {
  const { state, env } = setup();
  const cases = [
    [
      'codex',
      ['wc-codex-lead', JSON.stringify({
        type: 'agent-turn-complete',
        'thread-id': '019a1111-2222-7333-8444-555555555551',
        'turn-id': '9',
        'last-assistant-message': 'done',
        secret_prompt: 'must-not-leak',
      })],
      undefined,
      {
        type: 'turn-ended',
        session: 'wc-codex-lead',
        provider: 'codex',
        provider_event: 'agent-turn-complete',
        provider_thread_id: '019a1111-2222-7333-8444-555555555551',
        provider_turn_id: '9',
      },
    ],
    [
      'claude',
      ['wc-claude-lead'],
      JSON.stringify({
        type: 'bogus-extra-type',
        hook_event_name: 'Stop',
        session_id: '11111111-2222-4333-8444-555555555551',
        transcript_path: '/tmp/t.jsonl',
        prompt: 'must-not-leak',
      }),
      {
        type: 'turn-ended',
        session: 'wc-claude-lead',
        provider: 'claude',
        provider_event: 'Stop',
        provider_session_id: '11111111-2222-4333-8444-555555555551',
      },
    ],
    [
      'claude',
      ['wc-claude-fail'],
      JSON.stringify({
        hook_event_name: 'StopFailure',
        session_id: '11111111-2222-4333-8444-555555555552',
        error: 'rate_limit',
        secret_note: 'must-not-leak',
      }),
      {
        type: 'limit-hit',
        session: 'wc-claude-fail',
        provider: 'claude',
        provider_event: 'StopFailure',
        provider_session_id: '11111111-2222-4333-8444-555555555552',
      },
    ],
    [
      'claude',
      ['wc-claude-err'],
      JSON.stringify({
        hook_event_name: 'StopFailure',
        session_id: '11111111-2222-4333-8444-555555555553',
        error_type: 'api_error',
      }),
      {
        type: 'turn-failed',
        session: 'wc-claude-err',
        provider: 'claude',
        provider_event: 'StopFailure',
        provider_session_id: '11111111-2222-4333-8444-555555555553',
      },
    ],
  ];

  for (const [kind, args, input, expected] of cases) {
    const result = spawnSync(hook, [kind, ...args], { env, input, timeout: 5000, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const event = events(state).find(e => e.session === expected.session);
    assert.ok(event, `missing event for ${expected.session}`);
    assert.equal(event.type, expected.type);
    assert.equal(event.turn_id, undefined, 'native turn id must not leak to top-level turn_id');
    assert.equal(event.delivery_id, undefined);
    const timing = event.hook_timing;
    assert.ok(timing, `missing hook_timing for ${expected.session}`);
    assert.match(timing.trace_id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    assert.ok(!Number.isNaN(Date.parse(timing.bridge_started_at)));
    assert.equal(timing.provider, expected.provider);
    assert.equal(timing.provider_event, expected.provider_event);
    assert.equal(timing.provider_thread_id, expected.provider_thread_id);
    assert.equal(timing.provider_turn_id, expected.provider_turn_id);
    assert.equal(timing.provider_session_id, expected.provider_session_id);
    assert.equal(timing.secret_prompt, undefined);
    assert.equal(timing.prompt, undefined);
    assert.equal(timing.secret_note, undefined);
    assert.equal(timing.machine_received_at, undefined);
    assert.equal(timing.receipt_source, undefined);
  }
});

test('bridge captures bridge_started_at before delayed stdin buffering and omits invalid optional metadata', async () => {
  const { state, env } = setup();
  const child = spawn(hook, ['claude', 'wc-delayed'], { env, stdio: ['pipe', 'ignore', 'pipe'] });
  await new Promise(resolve => setTimeout(resolve, 200));
  const beforeSend = Date.now();
  child.stdin.end(JSON.stringify({
    hook_event_name: 'Stop',
    session_id: 'bad session id with spaces',
    turn_id: 'x'.repeat(200),
    transcript_path: '/tmp/delayed.jsonl',
  }));
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('hook timed out')); }, 5000);
    child.once('error', reject);
    child.once('close', c => { clearTimeout(timer); resolve(c); });
  });
  assert.equal(code, 0);
  const [event] = events(state);
  assert.ok(event?.hook_timing);
  assert.ok(Date.parse(event.hook_timing.bridge_started_at) <= beforeSend, 'bridge_started_at must precede delayed payload end');
  assert.equal(event.hook_timing.provider_session_id, undefined);
  assert.equal(event.hook_timing.provider_turn_id, undefined);
});

test('timing sanitizer and log formatter exclude malicious fields and invalid optional IDs', () => {
  const cleaned = sanitizeHookTiming({
    trace_id: '11111111-2222-4333-8444-555555555555',
    bridge_started_at: '2026-12-06T02:00:00.000Z',
    machine_received_at: '1999-01-01T00:00:00.000Z',
    receipt_source: 'raw-spool',
    provider: 'spoofed',
    provider_event: 'Stop',
    provider_thread_id: '019a1111-2222-7333-8444-555555555559',
    provider_turn_id: 'invalid\nnewline',
    provider_session_id: 'not-a-uuid',
    prompt: 'secret',
    transcript: 'secret',
    extra_evil: { nested: true },
  }, {
    provider: 'claude',
    machine_received_at: '2026-12-06T02:00:01.000Z',
    receipt_source: 'direct',
  });
  assert.deepEqual(cleaned, {
    trace_id: '11111111-2222-4333-8444-555555555555',
    bridge_started_at: '2026-12-06T02:00:00.000Z',
    machine_received_at: '2026-12-06T02:00:01.000Z',
    receipt_source: 'direct',
    provider: 'claude',
    provider_event: 'Stop',
    provider_thread_id: '019a1111-2222-7333-8444-555555555559',
  });
  const coreCodex = {
    trace_id: '11111111-2222-4333-8444-555555555555',
    bridge_started_at: '2026-12-06T02:00:00.000Z',
    provider: 'codex',
    provider_event: 'agent-turn-complete',
  };
  // Turn ID accepts decimal strings and UUIDs, and rejects non-decimal/non-UUID tokens.
  assert.equal(sanitizeHookTiming({ ...coreCodex, provider_turn_id: '42' }).provider_turn_id, '42');
  assert.equal(sanitizeHookTiming({ ...coreCodex, provider_turn_id: '11111111-2222-4333-8444-555555555555' }).provider_turn_id, '11111111-2222-4333-8444-555555555555');
  assert.equal(sanitizeHookTiming({ ...coreCodex, provider_turn_id: 'codex-turn-9' }).provider_turn_id, undefined);
  const record = buildTimingLogRecord('receipt', {
    session: 'wc-lead-1',
    delivery_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    applied_at: '2026-12-06T02:00:02.000Z',
    malicious: 'drop-me',
    hook_timing: cleaned,
  });
  assert.equal(record.malicious, undefined);
  assert.equal(record.applied_at, undefined, 'applied_at only belongs on stage applied');
  const line = formatTimingLogLine('receipt', { session: 'wc-lead-1', hook_timing: cleaned });
  assert.ok(line.startsWith('hook_timing receipt '));
  assert.ok(!line.includes('secret'));

  assert.equal(resolveHookProvider('gpt'), 'codex');
  assert.equal(resolveHookProvider('codex'), 'codex');
  assert.equal(resolveHookProvider('claude'), 'claude');
  assert.equal(resolveHookProvider('pi'), 'pi');
  assert.equal(resolveHookProvider('spoofed'), null);
  const mapped = sanitizeHookTiming({
    trace_id: '11111111-2222-4333-8444-555555555555',
    bridge_started_at: '2026-12-06T02:00:00.000Z',
    provider: 'gpt',
    provider_event: 'agent-turn-complete',
  });
  assert.equal(mapped.provider, 'codex');
  assert.equal(mapped.provider_event, 'agent-turn-complete');

  // Core metadata required in sanitizeHookTiming, plus provider-specific event enum and canonical UTC validation
  assert.equal(sanitizeHookTiming(null), null);
  assert.equal(sanitizeHookTiming({ provider: 'codex', provider_turn_id: '42' }), null);
  assert.equal(sanitizeHookTiming({ provider: 'gpt', provider_event: 'agent-turn-complete' }), null);
  assert.equal(sanitizeHookTiming({ trace_id: '11111111-2222-4333-8444-555555555555', provider: 'claude', provider_event: 'Stop' }), null);
  assert.equal(sanitizeHookTiming({ bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude', provider_event: 'Stop' }), null);
  assert.equal(sanitizeHookTiming({ trace_id: '11111111-2222-4333-8444-555555555555', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'pi', provider_event: 'Stop' }), null);
  assert.equal(sanitizeHookTiming({ trace_id: '11111111-2222-4333-8444-555555555555', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'spoofed', provider_event: 'Stop' }), null);
  assert.equal(sanitizeHookTiming({ ...coreCodex, provider_event: 'Stop' }), null);
  assert.equal(sanitizeHookTiming({ ...coreCodex, provider: 'claude', provider_event: 'agent-turn-complete' }), null);
  assert.equal(sanitizeHookTiming({ ...coreCodex, provider: 'claude', provider_event: 'arbitrary-event' }), null);

  // Invalid calendar dates and non-canonical timestamps must be rejected rather than normalized.
  assert.equal(sanitizeIsoTimestamp('2026-02-30T00:00:00.000Z'), null);
  assert.equal(sanitizeIsoTimestamp('2026-04-31T00:00:00.000Z'), null);
  assert.equal(sanitizeIsoTimestamp('2026-02-29T00:00:00.000Z'), null);
  assert.equal(sanitizeIsoTimestamp('2026-12-06T02:00:00Z'), null);
  assert.equal(sanitizeIsoTimestamp('2026-12-06T02:00:00.123456Z'), null);
  assert.equal(sanitizeIsoTimestamp('2024-02-29T00:00:00.000Z'), '2024-02-29T00:00:00.000Z');
  assert.equal(sanitizeHookTiming({ ...coreCodex, bridge_started_at: '2026-02-30T00:00:00.000Z' }), null);
  const badReceiptTs = sanitizeHookTiming({ ...coreCodex, machine_received_at: '2026-02-30T00:00:00.000Z', receipt_source: 'direct' });
  assert.equal(badReceiptTs.machine_received_at, undefined);
  assert.equal(buildTimingLogRecord('receipt', { session: 'wc-lead-1', hook_timing: badReceiptTs }), null);
  assert.equal(buildTimingLogRecord('receipt', { session: 'wc-lead-1', hook_timing: { provider: 'claude', provider_event: 'Stop' } }), null);
  assert.equal(buildTimingLogRecord('applied', { session: 'wc-lead-1', applied_at: '2026-12-06T02:00:02.000Z', hook_timing: cleaned }), null);
  assert.equal(buildTimingLogRecord('applied', { session: 'wc-lead-1', delivery_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', applied_at: '2026-02-30T00:00:00.000Z', hook_timing: cleaned }), null);

  assert.equal(hookTimingConfig('gpt').eventField, 'type');
  assert.equal(hookTimingConfig('claude').eventField, 'hook_event_name');
  assert.equal(isTimingConsistent('gpt', 'agent-turn-complete', 'turn-ended'), true);
  assert.equal(isTimingConsistent('codex', 'agent-turn-complete', 'turn-failed'), false);
  assert.equal(isTimingConsistent('claude', 'Stop', 'turn-ended'), true);
  assert.equal(isTimingConsistent('claude', 'StopFailure', 'limit-hit'), true);
  assert.equal(isTimingConsistent('claude', 'StopFailure', 'turn-failed'), true);
  assert.equal(isTimingConsistent('claude', 'StopFailure', 'turn-ended'), false);
});

test('async trace logger writes asynchronously to fd and drops on closed fd without throwing', async () => {
  const dir = makeTempSync('char-hook-fd-');
  const logFile = path.join(dir, 'trace.log');
  const fd = fs.openSync(logFile, 'a');
  const logger = createAsyncTraceLogger({ fd });
  try {
    assert.equal(logger.log('applied', {
      session: 'wc-fd-test',
      delivery_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
      applied_at: '2026-12-06T02:00:02.000Z',
      hook_timing: {
        trace_id: '11111111-2222-4333-8444-555555555555',
        bridge_started_at: '2026-12-06T02:00:00.000Z',
        machine_received_at: '2026-12-06T02:00:01.000Z',
        receipt_source: 'direct',
        provider: 'gpt',
        provider_event: 'agent-turn-complete',
      },
    }), true);
    await logger.flush();
  } finally {
    fs.closeSync(fd);
  }
  const written = fs.readFileSync(logFile, 'utf8').trim();
  assert.ok(written.startsWith('hook_timing applied '));
  const parsed = JSON.parse(written.slice('hook_timing applied '.length));
  assert.equal(parsed.provider, 'codex');
  assert.equal(parsed.applied_at, '2026-12-06T02:00:02.000Z');

  // Writing to a closed/invalid fd drops cleanly without throwing.
  const badDrops = [];
  const badLogger = createAsyncTraceLogger({ fd: 999999, onDrop: r => badDrops.push(r) });
  assert.equal(badLogger.log('applied', {
    session: 'wc-fd-test',
    delivery_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    applied_at: '2026-12-06T02:00:02.000Z',
    hook_timing: {
      trace_id: '11111111-2222-4333-8444-555555555555',
      bridge_started_at: '2026-12-06T02:00:00.000Z',
      machine_received_at: '2026-12-06T02:00:01.000Z',
      receipt_source: 'direct',
      provider: 'claude',
      provider_event: 'Stop',
    },
  }), true);
  await badLogger.flush();
  assert.deepEqual(badDrops, ['write-error']);
});

test('standalone Linux bridge completes live delivery and raw spooling while logger is still blocked', { skip: process.platform !== 'linux' }, async () => {
  const { state, env } = setup();
  const binDir = makeTempSync('char-hook-logger-');
  const startedFile = path.join(binDir, 'logger-started');
  const releaseFile = path.join(binDir, 'logger-release');
  const argsFile = path.join(binDir, 'logger-args');
  const loggerPath = path.join(binDir, 'logger');
  fs.writeFileSync(loggerPath, [
    '#!/usr/bin/env bash',
    `printf '%s\\n' "$*" >> ${JSON.stringify(argsFile)}`,
    `touch ${JSON.stringify(startedFile)}`,
    `while [ ! -e ${JSON.stringify(releaseFile)} ]; do sleep 0.05; done`,
    'exit 0',
  ].join('\n'), { mode: 0o755 });

  const hookEnv = {
    ...env,
    PATH: `${binDir}:${env.PATH}`,
  };

  // 1. Live delivery while logger is held open
  const received = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      received.push(JSON.parse(body));
      res.writeHead(202, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  fs.writeFileSync(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port }));

  try {
    const liveChild = spawn(hook, ['claude', 'wc-live-logger'], {
      env: hookEnv,
      stdio: ['pipe', 'ignore', 'pipe'],
    });
    liveChild.stdin.end(JSON.stringify({ hook_event_name: 'Stop', session_id: 's-live' }));
    const liveStatus = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { liveChild.kill('SIGKILL'); reject(new Error('live hook timed out')); }, 3000);
      liveChild.once('error', reject);
      liveChild.once('close', code => { clearTimeout(timer); resolve(code); });
    });
    assert.equal(liveStatus, 0);
    assert.equal(received.length, 1);
    assert.ok(received[0].hook_timing?.trace_id);
    // Give detached watchdog a moment to spawn logger, then verify logger is still blocked (not released yet).
    const deadline = Date.now() + 2000;
    while (!fs.existsSync(startedFile) && Date.now() < deadline) await new Promise(r => setTimeout(r, 20));
    assert.ok(fs.existsSync(startedFile), 'logger stub should have started');
    assert.equal(fs.existsSync(releaseFile), false, 'live delivery completed before releasing logger');
  } finally {
    await new Promise(resolve => server.close(resolve));
    fs.writeFileSync(releaseFile, 'go\n');
  }

  // 2. Raw spooling while logger is held open (machine down)
  fs.unlinkSync(releaseFile);
  fs.unlinkSync(startedFile);
  fs.writeFileSync(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: 1 }));
  try {
    const spoolRes = spawnSync(hook, ['claude', 'wc-spool-logger'], {
      env: hookEnv,
      input: JSON.stringify({ hook_event_name: 'StopFailure', session_id: 's-spool', error: 'rate_limit' }),
      timeout: 3000,
      encoding: 'utf8',
    });
    assert.equal(spoolRes.status, 0, spoolRes.stderr);
    const spooled = events(state).find(e => e.session === 'wc-spool-logger');
    assert.ok(spooled?.hook_timing?.trace_id);
    assert.equal(spooled.type, 'limit-hit');
    const deadline = Date.now() + 2000;
    while (!fs.existsSync(startedFile) && Date.now() < deadline) await new Promise(r => setTimeout(r, 20));
    assert.ok(fs.existsSync(startedFile), 'logger stub should have started for spool path');
    assert.equal(fs.existsSync(releaseFile), false, 'raw spooling completed before releasing logger');
  } finally {
    fs.writeFileSync(releaseFile, 'go\n');
  }

  // 3. Bounded subprocess lifetime when logger blocks forever
  fs.unlinkSync(releaseFile);
  const pidFile = path.join(binDir, 'logger-pid');
  fs.writeFileSync(loggerPath, [
    '#!/usr/bin/env bash',
    `echo $$ > ${JSON.stringify(pidFile)}`,
    'exec sleep 30',
  ].join('\n'), { mode: 0o755 });
  const boundedRes = spawnSync(hook, ['claude', 'wc-bounded-logger'], {
    env: hookEnv,
    input: JSON.stringify({ hook_event_name: 'Stop', session_id: 's-bounded' }),
    timeout: 3000,
    encoding: 'utf8',
  });
  assert.equal(boundedRes.status, 0);
  const pidDeadline = Date.now() + 2000;
  while (!fs.existsSync(pidFile) && Date.now() < pidDeadline) await new Promise(r => setTimeout(r, 20));
  assert.ok(fs.existsSync(pidFile), 'bounded logger stub started');
  const loggerPid = Number(fs.readFileSync(pidFile, 'utf8').trim());
  const killDeadline = Date.now() + 8000;
  let alive = true;
  while (Date.now() < killDeadline) {
    try { process.kill(loggerPid, 0); } catch { alive = false; break; }
    await new Promise(r => setTimeout(r, 40));
  }
  if (alive) { try { process.kill(loggerPid, 'SIGKILL'); } catch {} }
  assert.equal(alive, false, 'blocked logger subprocess must be terminated within bounded lifetime');
});

test('claude leadInputComposer, observeTerminalState, absent/file boundary, and queued_command attribution', async () => {
  const crypto = require('node:crypto');
  const connectors = require('../../connectors');
  const claude = connectors.machine('claude');
  const root = makeTempSync('claude-contract-');
  const configDir = path.join(root, 'claude-cfg');
  const projDir = path.join(configDir, 'projects', 'proj-a');
  fs.mkdirSync(projDir, { recursive: true });

  const idlePane = '❯ \n────────────────\nauto mode on (shift+tab to cycle)';
  assert.deepEqual(claude.leadInputComposer({ permission_mode: 'auto' }, idlePane), { focused: true, empty: true });

  const draftPane = '❯ fix the bug\n────────────────\nauto mode on';
  assert.deepEqual(claude.leadInputComposer({}, draftPane), { focused: true, empty: false, draft: 'fix the bug' });

  const pastePane = '❯ [Pasted text #1 +12 lines]\n────────────────\nauto mode on';
  const pasteComp = claude.leadInputComposer({}, pastePane);
  assert.equal(pasteComp.pasteIndicator, true);
  assert.equal('draft' in pasteComp, false);

  const promptPane = 'Do you want to proceed?\n❯ 1. Yes\n  2. No\nEsc to cancel';
  const promptObs = claude.observeTerminalState({}, promptPane);
  assert.equal(promptObs.focus, 'prompt');
  assert.equal(promptObs.prompt.recognized, true);
  assert.equal(promptObs.prompt.action_visible, true);
  assert.equal(promptObs.prompt.action, '1. Yes');
  assert.equal(promptObs.prompt.action_line, 1);
  assert.ok(Array.isArray(promptObs.prompt.action_keys) && promptObs.prompt.action_keys.includes('Enter'));

  const modalPane = 'Choose the text style that looks best with your terminal';
  assert.equal(claude.observeTerminalState({}, modalPane).focus, 'modal');

  const session = {
    name: 'wc-claude-c',
    cli: 'claude',
    cli_session_id: 'sess-123',
    account: 'acct-1',
    account_dir: configDir,
    worktree: '/tmp/wt',
  };
  const absentBoundary = await claude.leadInputBoundary(session, idlePane);
  assert.equal(absentBoundary.kind, 'absent');
  assert.equal(absentBoundary.cli_session_id, 'sess-123');
  assert.deepEqual(await claude.leadInputEvidence(session, { text: 'hello', boundary: absentBoundary }, idlePane), { disposition: 'pending' });

  const logFile = path.join(projDir, 'sess-123.jsonl');
  const msg = 'deliver queued prompt';
  const fp = crypto.createHash('sha256').update(msg).digest('hex');
  fs.writeFileSync(logFile, [
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, isSynthetic: true, message: { content: msg } }),
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { content: [{ type: 'tool_result', content: msg }] } }),
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { content: '<task-notification>done</task-notification>' } }),
    JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: msg } }),
  ].join('\n') + '\n');

  const evQueued = await claude.leadInputEvidence(session, { id: 'rcpt-q1', text_fingerprint: fp, boundary: absentBoundary }, idlePane);
  assert.equal(evQueued.disposition, 'queued');
  assert.equal(evQueued.boundary.kind, 'file');
  assert.equal(evQueued.boundary.offset, 0);

  fs.appendFileSync(logFile, JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command_discarded', prompt: msg } }) + '\n');
  const evDiscarded = await claude.leadInputEvidence(session, {
    id: 'rcpt-q1',
    disposition: 'queued',
    text: msg,
    transcript_record: evQueued.transcript_record,
    boundary: evQueued.boundary,
  }, idlePane);
  assert.equal(evDiscarded.disposition, 'unsent');

  // Competing attribution and proven same-run steering (intent: 'send_now').
  const steerLog = path.join(projDir, 'sess-steer.jsonl');
  const steerSession = { ...session, cli_session_id: 'sess-steer', lead_input: { receipts: {} } };
  const steerBoundary = await claude.leadInputBoundary(steerSession, idlePane);
  fs.writeFileSync(steerLog, [
    JSON.stringify({ type: 'user', uuid: 'u-base', origin: { kind: 'human' }, message: { content: 'steer me' } }),
    JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'steer me' } }),
    JSON.stringify({ type: 'user', uuid: 'u-steer-row', parentUuid: 'u-base', steering: true, origin: { kind: 'human' }, message: { content: 'steer me' } }),
  ].join('\n') + '\n');
  const rFirst = { id: 'r-1', text: 'steer me', boundary: steerBoundary };
  const evFirst = await claude.leadInputEvidence(steerSession, rFirst, idlePane);
  assert.equal(evFirst.disposition, 'accepted');
  steerSession.lead_input.receipts['r-1'] = { ...rFirst, ...evFirst };
  const evSecond = await claude.leadInputEvidence(steerSession, {
    id: 'r-2',
    intent: 'send_now',
    turn_id: 'u-base',
    text: 'steer me',
    boundary: steerBoundary,
  }, idlePane);
  assert.equal(evSecond.disposition, 'accepted');
  assert.equal(evSecond.turn_id, 'u-base');
  assert.equal(evSecond.queued, true);

  const logFile2 = path.join(projDir, 'sess-456.jsonl');
  const session2 = { ...session, cli_session_id: 'sess-456' };
  fs.writeFileSync(logFile2, [
    JSON.stringify({ type: 'user', uuid: 'u-1', origin: { kind: 'human' }, message: { content: 'first turn' } }),
    JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'queued successor' } }),
    JSON.stringify({ type: 'user', uuid: 'u-2', origin: { kind: 'human' }, message: { content: 'queued successor' } }),
  ].join('\n') + '\n');

  const turnRes = await claude.leadInputTurn(session2, idlePane, { turn_id: 'u-1', offset: 0 });
  assert.equal(turnRes.turn_id, 'u-1');
  assert.equal(turnRes.turn_state, 'ended');
  assert.equal(turnRes.predecessor_terminal, true);
  assert.equal(turnRes.successor_turn_id, 'u-2');
  assert.equal(turnRes.successor_state, 'active');
  assert.equal(turnRes.attributed_queued, true);

  const stat2 = fs.statSync(logFile2);
  const srcEv2 = {
    observed_at: '2026-12-06T00:00:01.000Z',
    provider: 'claude',
    session: session2.name,
    account: session2.account,
    provider_ids: { cli_session_id: 'sess-456' },
    transcript: { path: logFile2, dev: stat2.dev, ino: stat2.ino, size: stat2.size, complete_offset: stat2.size },
  };
  const stopActiveFlagOnly = { ...claude.hookEvent({ hook_event_name: 'Stop', session_id: 'sess-456', transcript_path: logFile2, stop_hook_active: true }), source_evidence: srcEv2 };
  assert.equal((await claude.leadInputCompletion(session2, stopActiveFlagOnly, { turn_id: 'u-2' }, '')).disposition, 'pending');
  const stopCont = { ...claude.hookEvent({ hook_event_name: 'Stop', session_id: 'sess-456', transcript_path: logFile2, continuation_active: true }), source_evidence: srcEv2 };
  assert.equal((await claude.leadInputCompletion(session2, stopCont, { turn_id: 'u-2' }, idlePane)).disposition, 'continued');
  const stopFail = { ...claude.hookEvent({ hook_event_name: 'StopFailure', session_id: 'sess-456', transcript_path: logFile2, error: 'api_error' }), source_evidence: srcEv2 };
  assert.equal(stopFail.transcript_path, logFile2);
  assert.equal((await claude.leadInputCompletion(session2, stopFail, { turn_id: 'u-2' }, idlePane)).disposition, 'terminal');
  // Unverified source without source_evidence remains pending.
  assert.equal((await claude.leadInputCompletion(session2, claude.hookEvent({ hook_event_name: 'StopFailure', transcript_path: logFile2, error: 'api_error' }), { turn_id: 'u-2' }, idlePane)).disposition, 'pending');
});

test('structured Stop spools raw input privately without forwarding', async () => {
  const { state, env } = setup();
  const raw = { hook_event_name: 'Stop', session_id: 'provider-session', last_assistant_message: 'private answer' };
  let posts = 0;
  const server = http.createServer(() => { posts++; });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  fs.writeFileSync(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: server.address().port }));
  const child = spawn(hook, ['codex', 'wc-codex', '--structured-stop'], {
    env: { ...env, WHEELCHAIR_ACCOUNT: 'account-a', WHEELCHAIR_PANE_GENERATION: '3' },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdin.end(JSON.stringify(raw));
  const status = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(Error('Stop waited on HTTP')); }, 5000);
    child.on('error', reject);
    child.on('close', code => { clearTimeout(timer); resolve(code); });
  });
  await new Promise(resolve => server.close(resolve));
  assert.equal(status, 0);
  assert.equal(stdout, '');
  assert.equal(stderr, '');
  assert.equal(posts, 0);
  const dir = path.join(state, 'spool', 'structured-hooks');
  const files = fs.readdirSync(dir);
  assert.equal(files.length, 1);
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  assert.equal(fs.statSync(path.join(dir, files[0])).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, files[0]))), { session: 'wc-codex', origin: { account: 'account-a', generation: 3 }, payload: raw });
  assert.deepEqual(events(state), []);
});

test('structured Stop failure exits cleanly and records a sanitized diagnostic', () => {
  const { state, env } = setup();
  const result = spawnSync(hook, ['codex', 'wc-codex', '--structured-stop'], {
    env, input: 'private invalid JSON', timeout: 5000, encoding: 'utf8',
  });
  assert.equal(result.status, 0);
  assert.equal(result.stdout, ''); assert.equal(result.stderr, '');
  const diagnostic = fs.readFileSync(path.join(state, 'spool/structured-hook-errors.log'), 'utf8');
  assert.equal(diagnostic, 'structured Stop intake failed\n');
  assert.doesNotMatch(diagnostic, /private|synthetic/);
});
