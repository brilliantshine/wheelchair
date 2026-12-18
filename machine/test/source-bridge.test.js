'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { makeTempSync } = require('../../test-support/run-dir');
const connectors = require('../../connectors');

const hook = path.join(process.cwd(), 'machine/hook.sh');

function makeState(port, extraEnv = {}) {
  const state = makeTempSync('source-bridge-');
  fs.writeFileSync(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port }));
  return {
    state,
    env: {
      ...process.env,
      WHEELCHAIR_STATE_DIR: state,
      WHEELCHAIR_SESSION_TOKEN: 'synthetic-token',
      WHEELCHAIR_SESSION_NAME: 'wc-bridge',
      WHEELCHAIR_ACCOUNT: 'acct-primary',
      WHEELCHAIR_PANE_GENERATION: '3',
      TMUX_PANE: '%42',
      ...extraEnv,
    },
  };
}

function readSpool(state) {
  const dir = path.join(state, 'spool', 'events');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter(f => f.endsWith('.json') && !f.startsWith('.')).sort()
    .map(file => ({ file, data: JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')) }));
}

function runHook(kind, args, env, payload) {
  return new Promise((resolve, reject) => {
    const child = spawn(hook, [kind, ...args], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('error', reject);
    child.on('close', status => resolve({ status, stdout, stderr }));
    child.stdin.end(JSON.stringify(payload));
  });
}

test('bridge stages completion durably before POST, captures immutable source_evidence, and unlinks only on non-deferred 2xx or 4xx', async () => {
  const seen = [];
  let mode = '200';
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      const parsed = JSON.parse(body);
      const spooledDuringRequest = readSpool(currentState);
      seen.push({ body: parsed, spooledDuringRequestCount: spooledDuringRequest.length });
      if (mode === '200') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } else if (mode === 'deferred') {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ ok: true, deferred: true }));
      } else if (mode === '400') {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'bad' }));
      } else {
        res.writeHead(503, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'unavailable' }));
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const { state, env } = makeState(port);
  const currentState = state;
  try {
    const transcript = path.join(state, 'agy-transcript.jsonl');
    fs.writeFileSync(transcript, [
      JSON.stringify({ type: 'USER_INPUT', content: 'run bridge test', step_index: 1 }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', input_tokens: 120, output_tokens: 30, cache_read_tokens: 40 }),
    ].join('\n') + '\n');
    const stat = fs.statSync(transcript);

    // 1) Normal 200: staged BEFORE POST arrives, then unlinked after 200.
    mode = '200';
    const r1 = await runHook('agy', [], env, {
      hookEventName: 'Stop',
      conversationId: 'conv-stage',
      transcriptPath: transcript,
      lastUserInput: 'run bridge test',
    });
    assert.equal(r1.status, 0);
    assert.equal(seen[0].spooledDuringRequestCount, 1);
    assert.equal(readSpool(state).length, 0);
    const ev1 = seen[0].body;
    assert.ok(ev1.source_id && ev1.source_id.startsWith('agy:wc-bridge:'));
    assert.ok(ev1.observed_at);
    assert.equal(ev1.source_evidence.observed_at, ev1.observed_at);
    assert.equal(ev1.source_evidence.account, 'acct-primary');
    assert.equal(ev1.source_evidence.pane_generation, 3);
    assert.equal(ev1.source_evidence.pane_id, '%42');
    assert.equal(ev1.source_evidence.transcript.dev, stat.dev);
    assert.equal(ev1.source_evidence.transcript.ino, stat.ino);
    assert.equal(ev1.source_evidence.transcript.complete_offset, stat.size);
    assert.equal(ev1.source_evidence.transcript.last_user_type, 'USER_INPUT');
    assert.equal(ev1.source_evidence.transcript.last_row_type, 'PLANNER_RESPONSE');
    assert.deepEqual(ev1.source_evidence.usage, { input_tokens: 120, output_tokens: 30, cache_read_tokens: 40 });

    // 2) Deferred 200: spool file stays in place with matching source_id.
    mode = 'deferred';
    const r2 = await runHook('agy', [], env, { hookEventName: 'Stop', conversationId: 'conv-stage', transcriptPath: transcript });
    assert.equal(r2.status, 0);
    const spooledDeferred = readSpool(state);
    assert.equal(spooledDeferred.length, 1);
    assert.equal(spooledDeferred[0].data.source_id, seen[1].body.source_id);

    // 3) 400 definitive rejection: unlinks newly staged file (clear deferred one first).
    fs.unlinkSync(path.join(state, 'spool', 'events', spooledDeferred[0].file));
    mode = '400';
    const r3 = await runHook('agy', [], env, { hookEventName: 'Stop', conversationId: 'conv-stage', transcriptPath: transcript });
    assert.equal(r3.status, 0);
    assert.equal(readSpool(state).length, 0);

    // 4) 503 transient failure: spool file remains durably staged.
    mode = '503';
    const r4 = await runHook('agy', [], env, { hookEventName: 'Stop', conversationId: 'conv-stage', transcriptPath: transcript });
    assert.equal(r4.status, 0);
    assert.equal(readSpool(state).length, 1);
  } finally {
    server.close();
  }
});

test('bridge stages and replays two identical Antigravity prompts where the first carries a limit', async () => {
  const { state, env } = makeState(1);
  const transcript = path.join(state, 'agy-identical.jsonl');
  const prompt = '[wc:role] identical prompt text';
  const name = 'wc-bridge';
  const conversation = 'conv-ident';
  const firstTurn = `agy:${conversation}:0`;
  const observed = new Date().toISOString();
  const reset = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'USER_INPUT', content: prompt, step_index: 1 }),
    JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', input_tokens: 10 }),
  ].join('\n') + '\n');
  const session = {
    name, role: 'lead', cli: 'agy', thread_id: 'thread-agy-replay', status: 'ready',
    agy_conversation_id: conversation, source_transcript: transcript,
    account: 'acct-primary', pane_generation: 3, session_instance: 'agy-instance', turn_active: true,
    last_reading: { at: observed, account: 'acct-primary', five_hour: { used: 100, resets_at: reset } },
  };
  const saveSession = value => fs.writeFileSync(path.join(state, 'sessions.json'), JSON.stringify({ [name]: value }));
  saveSession(session);

  const r1 = await runHook('agy', [], env, {
    hookEventName: 'Stop',
    conversationId: conversation,
    transcriptPath: transcript,
    lastUserInput: prompt,
    terminationReason: 'error',
    error: 'rate_limit_exceeded 429',
  });
  assert.equal(r1.status, 0);
  const [staged] = readSpool(state);
  const first = staged.data;
  assert.equal(first.type, 'limit-hit');
  assert.equal(first.last_user_input, undefined);
  assert.equal(first.payload.lastUserInput, undefined);
  assert.equal(first.role_input, prompt.startsWith('[wc:role]'));
  assert.equal(first.source_evidence.transcript.last_user_offset, 0);
  const secondOffset = fs.statSync(transcript).size;
  const secondTurn = `agy:${conversation}:${secondOffset}`;

  fs.appendFileSync(transcript, `${JSON.stringify({ type: 'USER_INPUT', content: prompt, step_index: 2 })}\n`);
  saveSession({
    ...session,
    lead_input: {
      enrolled: true,
      active_turn_id: secondTurn,
      receipts: {
        r1: { id: 'r1', disposition: 'accepted', turn_id: firstTurn, turn_state: 'active', transcript_record: { offset: 0 } },
        r2: { id: 'r2', disposition: 'accepted', turn_id: secondTurn, turn_state: 'active', transcript_record: { offset: secondOffset } },
      },
    },
  });

  const harness = await makeIntegratedHarness(state, name, {
    pane: '────────────────────\n> \n────────────────────\n  ? for shortcuts\n',
  });
  let service;
  try {
    service = await harness.start();
    assert.equal(harness.forwarded.length, 1);
    const completion = harness.forwarded[0].body;
    assert.equal(completion.source_id, first.source_id);
    assert.deepEqual(completion.source_evidence, first.source_evidence);
    assert.equal(completion.receipt_turn_id, firstTurn);
    assert.equal(completion.type, 'limit-hit');
    assert.equal(completion.limited_until, reset);
    assert.equal(completion.reading.at, observed);
    const persisted = JSON.parse(fs.readFileSync(path.join(state, 'sessions.json'), 'utf8'))[name];
    assert.equal(persisted.lead_input.receipts.r1.turn_state, 'ended');
    assert.equal(persisted.lead_input.receipts.r2.turn_state, 'active');
    assert.equal(persisted.lead_input.active_turn_id, secondTurn);
    assert.equal(persisted.turn_active, true);

    fs.appendFileSync(transcript, `${JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE', input_tokens: 20 })}\n`);
    const r2 = await runHook('agy', [], env, {
      hookEventName: 'Stop', conversationId: conversation, transcriptPath: transcript,
      lastUserInput: prompt, continuationActive: false,
    });
    assert.equal(r2.status, 0);
    const [{ data: second }] = readSpool(state);
    assert.notEqual(second.source_id, first.source_id);
    assert.equal(second.source_evidence.transcript.last_user_offset, secondOffset);
    await service.drainSpool('events');
    assert.deepEqual(harness.forwarded.map(({ body }) => [body.receipt_turn_id, body.type]), [
      [firstTurn, 'limit-hit'], [secondTurn, 'turn-ended'],
    ]);
  } finally {
    await harness.stopService(service);
    await harness.closeHub();
  }
});

test('bridge stages and replays Claude continued Stop followed by terminal StopFailure', async () => {
  const { state, env } = makeState(1);
  const claude = connectors.machine('claude');
  const transcript = path.join(state, 'claude-seq.jsonl');
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'user', uuid: 'u-1', origin: { kind: 'human' }, message: { content: 'work on task' } }),
    JSON.stringify({ type: 'assistant', message: { id: 'm-1', usage: { input_tokens: 55, output_tokens: 12 } } }),
  ].join('\n') + '\n');

  const r1 = await runHook('claude', ['wc-claude-s'], env, {
    hook_event_name: 'Stop',
    session_id: 'cli-1',
    transcript_path: transcript,
    continuation_active: true,
  });
  assert.equal(r1.status, 0);

  const r2 = await runHook('claude', ['wc-claude-s'], env, {
    hook_event_name: 'StopFailure',
    session_id: 'cli-1',
    transcript_path: transcript,
    error: 'rate_limit',
  });
  assert.equal(r2.status, 0);

  const spooled = readSpool(state);
  assert.equal(spooled.length, 2);
  const [contEv, failEv] = spooled.map(s => s.data);
  assert.notEqual(contEv.source_id, failEv.source_id);
  assert.equal(contEv.type, 'turn-ended');
  assert.equal(failEv.type, 'limit-hit');
  assert.deepEqual(failEv.source_evidence.usage, { input_tokens: 55, output_tokens: 12 });

  const session = { name: 'wc-claude-s', cli: 'claude', account: 'acct-primary', pane_generation: 3, cli_session_id: 'cli-1', source_transcript: transcript };
  const c1 = await claude.leadInputCompletion(session, contEv, { turn_id: 'u-1' }, '');
  const c2 = await claude.leadInputCompletion(session, failEv, { turn_id: 'u-1' }, '');
  assert.equal(c1.disposition, 'continued');
  assert.equal(c2.disposition, 'terminal');
  assert.equal(c2.turn_id, 'u-1');
});

test('staged predecessor evidence survives restart with an active successor', async () => {
  const { state, env } = makeState(1);
  const claude = connectors.machine('claude');
  const cfgDir = path.join(state, 'claude-cfg');
  const projDir = path.join(cfgDir, 'projects', 'p1');
  fs.mkdirSync(projDir, { recursive: true });
  const transcript = path.join(projDir, 'cli-restart.jsonl');
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'user', uuid: 'u-pred', origin: { kind: 'human' }, message: { content: 'predecessor' } }),
    JSON.stringify({ type: 'assistant', message: { id: 'a-pred', usage: { input_tokens: 70 } } }),
  ].join('\n') + '\n');

  const rPred = await runHook('claude', ['wc-restart'], env, {
    hook_event_name: 'Stop',
    session_id: 'cli-restart',
    transcript_path: transcript,
    stop_hook_active: false,
  });
  assert.equal(rPred.status, 0);

  // Append an active successor turn while the predecessor spool file waits across a restart.
  fs.appendFileSync(transcript, [
    JSON.stringify({ type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'successor' } }),
    JSON.stringify({ type: 'user', uuid: 'u-succ', origin: { kind: 'human' }, message: { content: 'successor' } }),
  ].join('\n') + '\n');

  const spooled = readSpool(state);
  assert.equal(spooled.length, 1);
  const predEvent = spooled[0].data;
  assert.ok(predEvent.source_id);
  assert.ok(predEvent.source_evidence.observed_at);
  assert.equal(predEvent.source_evidence.transcript.last_user_offset, 0);

  const session = { name: 'wc-restart', cli: 'claude', cli_session_id: 'cli-restart', account_dir: cfgDir, account: 'acct-primary', pane_generation: 3 };
  const turnInfo = await claude.leadInputTurn(session, '', { turn_id: 'u-pred', offset: 0 });
  assert.equal(turnInfo.turn_id, 'u-pred');
  assert.equal(turnInfo.turn_state, 'ended');
  assert.equal(turnInfo.predecessor_terminal, true);
  assert.equal(turnInfo.successor_turn_id, 'u-succ');
  assert.equal(turnInfo.successor_state, 'active');
  assert.equal(turnInfo.attributed_queued, true);

  const comp = await claude.leadInputCompletion(session, predEvent, { turn_id: 'u-pred' }, '❯ \nauto mode on');
  assert.equal(comp.disposition, 'terminal');
  assert.equal(comp.turn_id, 'u-pred');
});

async function startRealService(state, sessionName, hubPort, secretFile, options = {}) {
  const { MachineService } = require('../service');
  const service = new MachineService({
    stateDir: state,
    host: '127.0.0.1',
    port: 0,
    hubUrl: `http://127.0.0.1:${hubPort}`,
    secretFile,
  });
  service.tmux = () => ({ ok: true, out: '', err: '' });
  service.liveTmux = () => new Set([sessionName]);
  service.pane = typeof options.pane === 'function' ? options.pane : () => (options.pane ?? '');
  await service.listen();
  return service;
}

async function makeIntegratedHarness(state, sessionName, options = {}) {
  const forwarded = [];
  const hub = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      try { forwarded.push({ url: req.url, body: JSON.parse(body) }); } catch {}
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  const hubPort = hub.address().port;
  const secretFile = path.join(state, 'hub-secret');
  fs.writeFileSync(secretFile, 'test-secret\n', { mode: 0o600 });
  fs.writeFileSync(path.join(state, 'machine.json'), JSON.stringify({
    host: '127.0.0.1',
    port: 0,
    hub_url: `http://127.0.0.1:${hubPort}`,
    secret_file: secretFile,
  }));
  return {
    forwarded,
    start: () => startRealService(state, sessionName, hubPort, secretFile, options),
    stopService: svc => svc?.server ? new Promise(resolve => svc.server.close(resolve)) : Promise.resolve(),
    closeHub: () => new Promise(resolve => hub.close(resolve)),
  };
}

test('Claude Stop accepts final transcript rows flushed after the hook snapshot', async () => {
  const { state, env } = makeState(1);
  const name = 'wc-claude-flush';
  const transcript = path.join(state, 'claude-flush.jsonl');
  const prefix = [
    { type: 'user', uuid: 'u-flush', origin: { kind: 'human' }, message: { content: 'finish work' } },
    { type: 'api-request' },
  ].map(row => JSON.stringify(row)).join('\n') + '\n';
  fs.writeFileSync(transcript, prefix);
  const session = {
    name, thread_id: 'thread-flush', cli: 'claude', role: 'lead', status: 'ready',
    account: 'acct-primary', pane_generation: 3, session_instance: 'inst-flush',
    cli_session_id: 'claude-flush', source_transcript: transcript, turn_active: true,
    lead_input: {
      enrolled: true, active_turn_id: 'u-flush',
      receipts: { r: { id: 'r', disposition: 'accepted', turn_id: 'u-flush', turn_state: 'active', transcript_record: { offset: 0 } } },
    },
  };
  fs.writeFileSync(path.join(state, 'sessions.json'), JSON.stringify({ [name]: session }));
  assert.equal((await runHook('claude', [name], env, {
    hook_event_name: 'Stop', session_id: 'claude-flush', transcript_path: transcript,
  })).status, 0);
  const { data: event } = readSpool(state)[0];
  assert.equal(event.source_evidence.transcript.complete_offset, Buffer.byteLength(prefix));
  assert.equal(event.source_evidence.transcript.last_row_type, 'api-request');
  const finalAssistant = stop_reason => ({
    type: 'assistant', message: { role: 'assistant', stop_reason, content: [{ type: 'text', text: 'Finished' }] },
  });
  const summary = { type: 'system', subtype: 'stop_hook_summary' };
  const duration = { type: 'system', subtype: 'turn_duration' };
  const flushed = [
    { type: 'data-flow-records' }, { type: 'system', subtype: 'local_command' },
    finalAssistant('end_turn'), finalAssistant('stop_sequence'), summary, duration,
  ];
  const adapter = connectors.machine('claude');
  for (const rows of [
    [{ type: 'assistant', message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'tool_use' }] } }],
    [{ type: 'user', message: { content: [{ type: 'tool_result' }] } }],
    [{ type: 'progress' }],
    [summary, finalAssistant('end_turn')],
    [duration, finalAssistant('end_turn')],
    [{ type: 'system', subtype: 'interrupted' }, finalAssistant('end_turn')],
  ]) {
    fs.writeFileSync(transcript, prefix + [...rows, ...flushed].map(row => JSON.stringify(row)).join('\n') + '\n');
    const result = await adapter.leadInputCompletion(session, event, session.lead_input, '');
    assert.equal(result.reason, 'same_run_continuation', JSON.stringify(rows));
  }
  fs.writeFileSync(transcript, prefix + flushed.map(row => JSON.stringify(row)).join('\n') + '\n');
  assert.equal((await adapter.leadInputCompletion(session, event, session.lead_input, '')).disposition, 'terminal');

  const harness = await makeIntegratedHarness(state, name, {
    pane: '────────────────────\n> \n────────────────────\n  ? for shortcuts\n',
  });
  let svc;
  try {
    svc = await harness.start();
    const lead = svc.sessions[name];
    assert.equal(lead.lead_input.retired_candidates[event.source_id], undefined);
    assert.equal(lead.turn_active, false);
    assert.equal(lead.lead_input.receipts.r.completion_applied, true);
    assert.deepEqual(harness.forwarded.map(({ body }) => [body.type, body.receipt_turn_id]), [['turn-ended', 'u-flush']]);
  } finally {
    await harness.stopService(svc);
    await harness.closeHub();
  }
});

for (const rejected of [false, true]) {
  test(`Claude recovers an ended receipt after a ${rejected ? 'rejected' : 'missed'} Stop`, async () => {
    const { state, env } = makeState(1);
    const name = 'wc-claude-recover';
    const accountDir = path.join(state, 'claude-cfg');
    const transcript = path.join(accountDir, 'projects', 'p1', 'claude-recover.jsonl');
    fs.mkdirSync(path.dirname(transcript), { recursive: true });
    const prefix = JSON.stringify({ type: 'user', uuid: 'u-recover', origin: { kind: 'human' }, message: { content: 'finish work' } }) + '\n';
    fs.writeFileSync(transcript, prefix);
    const { dev, ino } = fs.statSync(transcript);
    const stop = { hook_event_name: 'Stop', session_id: 'claude-recover', transcript_path: transcript };
    const session = {
      name, thread_id: 'thread-recover', cli: 'claude', role: 'lead', status: 'ready',
      account: 'acct-primary', account_dir: accountDir, pane_generation: 3, session_instance: 'inst-recover',
      cli_session_id: 'claude-recover', turn_active: rejected,
      lead_input: {
        enrolled: true, active_turn_id: null,
        receipts: { r: {
          id: 'r', disposition: 'accepted', turn_id: 'u-recover', turn_state: 'ended',
          completion: null, completion_applied: false, account: 'acct-primary', pane_generation: 3, session_instance: 'inst-recover',
          transcript_record: { offset: 0, uuid: 'u-recover' },
          boundary: { file: transcript, dev, ino },
        } },
      },
    };
    fs.writeFileSync(path.join(state, 'sessions.json'), JSON.stringify({ [name]: session }));
    let rejectedId;
    if (rejected) {
      assert.equal((await runHook('claude', [name], env, { ...stop, continuation_active: true })).status, 0);
      rejectedId = readSpool(state)[0].data.source_id;
    }
    const harness = await makeIntegratedHarness(state, name, {
    pane: '────────────────────\n> \n────────────────────\n  ? for shortcuts\n',
  });
    let svc;
    try {
      svc = await harness.start();
      const lead = svc.sessions[name];
      if (rejected) assert.equal(lead.lead_input.retired_candidates[rejectedId]?.reason, 'same_run_continuation');
      svc.idleTurnGraceMs = 0;
      svc.pane = () => '❯ \nauto mode on';
      const append = row => fs.appendFileSync(transcript, JSON.stringify(row) + '\n');
      const final = { type: 'assistant', message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Finished' }] } };
      append(final);
      append({ type: 'system', subtype: 'turn_duration' });
      append({ type: 'progress' });
      await svc.pollReadiness();
      await svc.pollReadiness();
      assert.equal(lead.lead_input.receipts.r.completion, null);
      append(final);
      append({ type: 'system', subtype: 'turn_duration' });
      await svc.pollReadiness();
      assert.equal(lead.lead_input.receipts.r.completion, null);
      await svc.pollReadiness();
      await svc.drainSpool('events');
      assert.deepEqual(harness.forwarded.map(({ body }) => [body.type, body.receipt_turn_id]), [['turn-ended', 'u-recover']]);
      assert.equal(lead.turn_active, false);
      const persisted = JSON.parse(fs.readFileSync(path.join(state, 'sessions.json')))[name];
      assert.equal(persisted.lead_input.receipts.r.completion_applied, true);
      assert.equal(persisted.lead_input.receipts.r.completion.delivery_id, harness.forwarded[0].body.delivery_id);

      assert.equal((await runHook('claude', [name], env, stop)).status, 0);
      await svc.drainSpool('events');
      assert.equal(harness.forwarded.length, 1, 'a late Stop for the recovered turn must not emit another completion');
    } finally {
      await harness.stopService(svc);
      await harness.closeHub();
    }
  });
}

test('integrated MachineService replays Claude stop_hook_active=false continued Stop with zero completion/limit until later rate-limited StopFailure', async () => {
  const { state, env } = makeState(1);
  const cfgDir = path.join(state, 'claude-cfg');
  const projDir = path.join(cfgDir, 'projects', 'p1');
  fs.mkdirSync(projDir, { recursive: true });
  const transcript = path.join(projDir, 'cli-cont-fail.jsonl');
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'user', uuid: 'u-run-1', origin: { kind: 'human' }, message: { content: 'start task' } }),
    JSON.stringify({ type: 'assistant', message: { id: 'a-1', content: [{ type: 'tool_use', id: 'tu-1', name: 'Read', input: {} }] } }),
  ].join('\n') + '\n');

  const futureMs = Math.floor((Date.now() + 2 * 3600 * 1000) / 1000) * 1000;
  const resetIso = new Date(futureMs).toISOString();
  const sessionData = {
    name: 'wc-claude-int',
    thread_id: 'thread-int-1',
    cli: 'claude',
    role: 'lead',
    status: 'ready',
    account: 'acct-primary',
    account_dir: cfgDir,
    cli_session_id: 'cli-cont-fail',
    source_transcript: transcript,
    pane_generation: 3,
    session_instance: 'inst-1',
    turn_active: true,
    lead_input: {
      enrolled: true,
      active_turn_id: 'u-run-1',
      receipts: {
        rcpt1: { id: 'rcpt1', disposition: 'accepted', turn_id: 'u-run-1', turn_state: 'active', transcript_record: { offset: 0, type: 'user' } },
      },
      pending_candidates: {},
      retired_candidates: {},
      prepared_completions: {},
    },
  };
  // Seed sessions.json once on disk; never assign in-memory sessionData on the service.
  fs.writeFileSync(path.join(state, 'sessions.json'), JSON.stringify({ 'wc-claude-int': sessionData }));

  // 1) Initial Stop with stop_hook_active=false via real hook.sh while machine is offline.
  const rStop = await runHook('claude', ['wc-claude-int'], env, {
    hook_event_name: 'Stop',
    session_id: 'cli-cont-fail',
    transcript_path: transcript,
    stop_hook_active: false,
  });
  assert.equal(rStop.status, 0);
  const stopSourceId = readSpool(state)[0].data.source_id;

  // 2) Same-run continuation appended (tool_result + assistant) without a second human input.
  fs.appendFileSync(transcript, [
    JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { content: [{ type: 'tool_result', tool_use_id: 'tu-1', content: 'ok' }] } }),
    JSON.stringify({ type: 'assistant', message: { id: 'a-2', usage: { input_tokens: 90, output_tokens: 15 }, content: [{ type: 'text', text: 'continuing' }] } }),
  ].join('\n') + '\n');

  const harness = await makeIntegratedHarness(state, 'wc-claude-int');
  let svc1 = null;
  let svc2 = null;
  try {
    // Start real service1 (loads sessions.json via init(), drains continued Stop).
    svc1 = await harness.start();
    assert.equal(harness.forwarded.length, 0, 'continued Stop must emit zero completion/limit events');
    assert.equal(readSpool(state).length, 0);
    const s1 = svc1.sessions['wc-claude-int'];
    assert.equal(s1.turn_active, true);
    assert.equal(s1.last_reading, undefined);
    assert.equal(s1.lead_input.receipts.rcpt1.turn_state, 'active');
    assert.ok(s1.lead_input.retired_candidates[stopSourceId]);

    // Restart with a fresh MachineService object that reloads persisted state via listen()/init().
    await harness.stopService(svc1);
    svc1 = null;
    svc2 = await harness.start();
    const s2 = svc2.sessions['wc-claude-int'];
    assert.ok(s2.lead_input.retired_candidates[stopSourceId], 'retired candidate must survive service reload');
    assert.equal(s2.lead_input.receipts.rcpt1.turn_state, 'active');

    // 3) Later rate-limited StopFailure staged via real hook.sh with original observed reading and future reset.
    const rFail = await runHook('claude', ['wc-claude-int'], env, {
      hook_event_name: 'StopFailure',
      session_id: 'cli-cont-fail',
      transcript_path: transcript,
      error: 'rate_limit',
      rate_limits: { five_hour: { used_percentage: 100, resets_at: resetIso } },
    });
    assert.equal(rFail.status, 0);
    const spooledFail = readSpool(state);
    assert.equal(spooledFail.length, 1);
    const failEvent = spooledFail[0].data;

    await svc2.drainSpool('events');
    assert.equal(harness.forwarded.length, 1);
    const ev = harness.forwarded[0].body;
    assert.equal(ev.type, 'limit-hit');
    assert.equal(ev.receipt_turn_id, 'u-run-1');
    assert.equal(ev.reading.account, 'acct-primary');
    assert.equal(ev.reading.at, failEvent.observed_at);
    assert.equal(ev.reading.five_hour.resets_at, resetIso);
    assert.equal(ev.limited_until, resetIso);
    assert.equal(svc2.sessions['wc-claude-int'].lead_input.receipts.rcpt1.turn_state, 'ended');
  } finally {
    await harness.stopService(svc1);
    await harness.stopService(svc2);
    await harness.closeHub();
  }
});

test('integrated MachineService matches predecessor StopFailure without clearing active successor', async () => {
  const { state, env } = makeState(1);
  const cfgDir = path.join(state, 'claude-cfg');
  const projDir = path.join(cfgDir, 'projects', 'p1');
  fs.mkdirSync(projDir, { recursive: true });
  const transcript = path.join(projDir, 'cli-pred-succ.jsonl');
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'user', uuid: 'u-pred', origin: { kind: 'human' }, message: { content: 'predecessor work' } }),
    JSON.stringify({ type: 'assistant', message: { id: 'a-pred', usage: { input_tokens: 40 } } }),
  ].join('\n') + '\n');

  const futureReset = new Date(Math.floor((Date.now() + 2 * 3600 * 1000) / 1000) * 1000).toISOString();
  const predSession = {
    name: 'wc-pred-succ',
    thread_id: 'thread-int-2',
    cli: 'claude',
    role: 'lead',
    status: 'ready',
    account: 'acct-primary',
    account_dir: cfgDir,
    cli_session_id: 'cli-pred-succ',
    source_transcript: transcript,
    pane_generation: 3,
    last_reading: {
      at: '2026-12-06T18:00:00.000Z',
      account: 'acct-primary',
      five_hour: { used: 100, resets_at: futureReset },
    },
  };
  fs.writeFileSync(path.join(state, 'sessions.json'), JSON.stringify({ 'wc-pred-succ': predSession }));

  // Stage predecessor StopFailure via real hook.sh.
  const rFail = await runHook('claude', ['wc-pred-succ'], env, {
    hook_event_name: 'StopFailure',
    session_id: 'cli-pred-succ',
    transcript_path: transcript,
    error: 'rate_limit',
  });
  assert.equal(rFail.status, 0);

  // Now append an active successor turn and seed persisted sessions.json before MachineService starts.
  fs.appendFileSync(transcript, [
    JSON.stringify({ type: 'user', uuid: 'u-succ', origin: { kind: 'human' }, message: { content: 'successor work' } }),
  ].join('\n') + '\n');

  const activeSession = {
    ...predSession,
    turn_active: true,
    lead_input: {
      enrolled: true,
      active_turn_id: 'u-succ',
      receipts: {
        rPred: { id: 'rPred', disposition: 'accepted', turn_id: 'u-pred', turn_state: 'active', transcript_record: { offset: 0, type: 'user' } },
        rSucc: { id: 'rSucc', disposition: 'accepted', turn_id: 'u-succ', turn_state: 'active', transcript_record: { offset: 200, type: 'user' } },
      },
      pending_candidates: {},
      retired_candidates: {},
      prepared_completions: {},
    },
  };
  fs.writeFileSync(path.join(state, 'sessions.json'), JSON.stringify({ 'wc-pred-succ': activeSession }));

  const harness = await makeIntegratedHarness(state, 'wc-pred-succ');
  let svc = null;
  try {
    svc = await harness.start();
    assert.equal(harness.forwarded.length, 1);
    const ev = harness.forwarded[0].body;
    assert.equal(ev.type, 'limit-hit');
    assert.equal(ev.receipt_turn_id, 'u-pred');
    assert.equal(ev.reading.account, 'acct-primary');
    assert.equal(ev.reading.at, '2026-12-06T18:00:00.000Z');
    assert.equal(ev.reading.five_hour.resets_at, futureReset);
    assert.equal(svc.sessions['wc-pred-succ'].lead_input.receipts.rPred.turn_state, 'ended');
    assert.equal(svc.sessions['wc-pred-succ'].lead_input.receipts.rSucc.turn_state, 'active');
    assert.equal(svc.sessions['wc-pred-succ'].lead_input.active_turn_id, 'u-succ');
    assert.equal(svc.sessions['wc-pred-succ'].turn_active, true);
  } finally {
    await harness.stopService(svc);
    await harness.closeHub();
  }
});

test('negative cases: unverified source, ordinary Stop without terminal evidence, replaced transcript, and wrong-account snapshot remain pending or excluded', async () => {
  const { state, env } = makeState(1);
  const claude = connectors.machine('claude');
  const agy = connectors.machine('agy');
  const cfgDir = path.join(state, 'claude-cfg');
  const projDir = path.join(cfgDir, 'projects', 'p1');
  fs.mkdirSync(projDir, { recursive: true });
  const transcript = path.join(projDir, 'cli-neg.jsonl');
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'user', uuid: 'u-1', origin: { kind: 'human' }, message: { content: 'hello' } }),
    JSON.stringify({ type: 'assistant', message: { id: 'a-1', content: [{ type: 'text', text: 'working' }] } }),
  ].join('\n') + '\n');

  // Wrong-account last_reading in sessions.json must NOT be captured into source_evidence.reading.
  fs.writeFileSync(path.join(state, 'sessions.json'), JSON.stringify({
    'wc-neg': {
      name: 'wc-neg',
      cli: 'claude',
      account: 'acct-other',
      account_dir: cfgDir,
      cli_session_id: 'cli-neg',
      source_transcript: transcript,
      pane_generation: 99,
      last_reading: { at: '2026-12-06T10:00:00.000Z', account: 'acct-other', five_hour: { used: 100, resets_at: '2026-12-06T15:00:00.000Z' } },
    },
  }));

  const r1 = await runHook('claude', ['wc-neg'], env, {
    hook_event_name: 'Stop',
    session_id: 'cli-neg',
    transcript_path: transcript,
    stop_hook_active: false,
  });
  assert.equal(r1.status, 0);
  const ev = readSpool(state)[0].data;
  assert.equal(ev.source_evidence.reading, undefined);

  // Ordinary Stop with stop_hook_active=false and immediately idle-looking pane (even with stop_hook_summary) stays pending without durable stable_idle_turn_id or terminal turn marker.
  const idlePane = '❯ \n────────────────\nauto mode on';
  const session = { name: 'wc-neg', cli: 'claude', account: 'acct-primary', account_dir: cfgDir, cli_session_id: 'cli-neg', source_transcript: transcript, pane_generation: 3 };
  const cPendingEmpty = await claude.leadInputCompletion(session, ev, { turn_id: 'u-1' }, '');
  assert.equal(cPendingEmpty.disposition, 'pending');
  assert.equal(cPendingEmpty.reason, 'awaiting_terminal_evidence');

  fs.appendFileSync(transcript, JSON.stringify({ type: 'system', subtype: 'stop_hook_summary' }) + '\n');
  const cPendingIdlePane = await claude.leadInputCompletion(session, ev, { turn_id: 'u-1' }, idlePane);
  assert.equal(cPendingIdlePane.disposition, 'pending');
  assert.equal(cPendingIdlePane.reason, 'awaiting_terminal_evidence');

  // Durable candidate-specific stable_idle_turn_id from machine settles when no continuation occurred.
  const cDurableIdle = await claude.leadInputCompletion(session, ev, { turn_id: 'u-1', stable_idle_turn_id: 'u-1' }, idlePane);
  assert.equal(cDurableIdle.disposition, 'terminal');
  assert.equal(cDurableIdle.turn_id, 'u-1');

  // Same-run continuation invalidates stable_idle_turn_id and retires as continued.
  fs.appendFileSync(transcript, JSON.stringify({ type: 'assistant', message: { id: 'a-cont', content: [{ type: 'text', text: 'continued' }] } }) + '\n');
  const cContAfterIdle = await claude.leadInputCompletion(session, ev, { turn_id: 'u-1', stable_idle_turn_id: 'u-1' }, idlePane);
  assert.equal(cContAfterIdle.disposition, 'continued');

  // Replaced transcript (new file / new inode) stays pending.
  const replaced = path.join(projDir, 'cli-neg-replaced.jsonl');
  fs.copyFileSync(transcript, replaced);
  fs.unlinkSync(transcript);
  fs.renameSync(replaced, transcript);
  const cReplaced = await claude.leadInputCompletion(session, ev, { turn_id: 'u-1' }, '❯ \nauto mode on');
  assert.equal(cReplaced.disposition, 'pending');
  assert.equal(cReplaced.reason, 'transcript_replaced');

  // Agy replaced transcript / unverified source stays pending.
  const agyTx = path.join(state, 'agy-neg.jsonl');
  fs.writeFileSync(agyTx, JSON.stringify({ type: 'USER_INPUT', content: 'hi' }) + '\n');
  const agyStat = fs.statSync(agyTx);
  const agyReplaced = agy.leadInputCompletion(
    { name: 'wc-agy-neg', cli: 'agy', agy_conversation_id: 'c-1', source_transcript: agyTx },
    { type: 'turn-ended', conversation_id: 'c-1', agy_transcript: agyTx, source_evidence: { provider: 'agy', transcript: { path: agyTx, dev: agyStat.dev, ino: agyStat.ino + 1, complete_offset: agyStat.size } } },
    {},
    ''
  );
  assert.equal(agyReplaced.disposition, 'pending');
  assert.equal(agyReplaced.reason, 'transcript_replaced');
});

test('interrupt reconciliation admits a staged predecessor limit before fallback and preserves the successor', async () => {
  const { state, env } = makeState(1);
  const transcript = path.join(state, 'interrupt.jsonl');
  fs.writeFileSync(transcript, JSON.stringify({ type: 'user', uuid: 'pred', origin: { kind: 'human' }, message: { content: 'work' } }) + '\n');
  const harness = await makeIntegratedHarness(state, 'wc-interrupt');
  let svc;
  try {
    svc = await harness.start();
    const session = svc.sessions['wc-interrupt'] = {
      name: 'wc-interrupt', thread_id: 'thread', cli: 'claude', role: 'lead', status: 'ready',
      account: 'acct-primary', pane_generation: 3, cli_session_id: 'cli-int', source_transcript: transcript,
      turn_active: true, lead_terminal: { active_interrupt: { status: 'sent', intent_id: 'int-1', turn_id: 'pred' } },
      lead_input: { enrolled: true, active_turn_id: 'succ', receipts: {
        pred: { id: 'pred', disposition: 'accepted', turn_id: 'pred', turn_state: 'active', transcript_record: { offset: 0 } },
        succ: { id: 'succ', disposition: 'accepted', turn_id: 'succ', turn_state: 'active' },
      }, pending_candidates: {}, prepared_completions: {}, retired_candidates: {} },
    };
    await svc.persistSessions();
    const result = await runHook('claude', ['wc-interrupt'], env, { hook_event_name: 'StopFailure', session_id: 'cli-int', transcript_path: transcript, error: 'rate_limit' });
    assert.equal(result.status, 0);
    assert.equal(readSpool(state).length, 1);
    fs.appendFileSync(transcript, JSON.stringify({ type: 'user', uuid: 'succ', origin: { kind: 'human' }, message: { content: 'next' } }) + '\n');
    await svc.reconcileEnrolledInterrupt('wc-interrupt');
    assert.equal(session.lead_input.receipts.pred.turn_state, 'ended');
    assert.equal(session.lead_input.receipts.succ.turn_state, 'active');
    assert.equal(session.lead_input.active_turn_id, 'succ');
    assert.equal(session.turn_active, true);
    await svc.drainSpool('events');
    assert.deepEqual(harness.forwarded.map(x => x.body.type), ['limit-hit']);
    assert.equal(harness.forwarded[0].body.receipt_turn_id, 'pred');
  } finally {
    await harness.stopService(svc);
    await harness.closeHub();
  }
});

test('interrupt fallback recognizes a queued successor and holds an ambiguous genuine hook', async () => {
  for (const ambiguous of [false, true]) {
    const { state } = makeState(1);
    const transcript = path.join(state, 'queued.jsonl');
    const rows = [
      { type: 'user', uuid: 'pred', origin: { kind: 'human' }, message: { content: 'work' } },
      { type: 'attachment', attachment: { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, prompt: 'next' } },
      { type: 'user', uuid: 'succ', origin: { kind: 'human' }, message: { content: 'next' } },
    ];
    fs.writeFileSync(transcript, rows.map(JSON.stringify).join('\n') + '\n');
    const harness = await makeIntegratedHarness(state, 'wc-queued');
    let svc;
    try {
      svc = await harness.start();
      svc.pane = () => 'esc to interrupt\nauto mode on\n❯ \n';
      const session = svc.sessions['wc-queued'] = {
        name: 'wc-queued', thread_id: 'thread', cli: 'claude', role: 'lead', status: 'ready',
        account: 'acct-primary', pane_generation: 3, cli_session_id: 'cli-queued', source_transcript: transcript,
        turn_active: true, lead_terminal: { active_interrupt: { status: 'sent', intent_id: 'i', turn_id: 'pred' } },
        lead_input: { enrolled: true, active_turn_id: 'succ', receipts: {
          pred: { id: 'pred', disposition: 'accepted', turn_id: 'pred', turn_state: 'active', transcript_record: { offset: 0 } },
          succ: { id: 'succ', disposition: 'accepted', turn_id: 'succ', turn_state: 'active' },
        }, pending_candidates: {}, prepared_completions: {}, retired_candidates: {} },
      };
      if (ambiguous) session.lead_input.pending_candidates.unknown = { event: { type: 'limit-hit', source_id: 'unknown' }, staged_turn_id: null, staged_at: new Date().toISOString() };
      await svc.reconcileEnrolledInterrupt('wc-queued');
      assert.equal(session.lead_input.receipts.pred.turn_state, ambiguous ? 'active' : 'ended');
      assert.equal(session.lead_input.receipts.succ.turn_state, 'active');
      assert.equal(session.lead_input.active_turn_id, 'succ');
      assert.equal(session.lead_terminal.active_interrupt.status, ambiguous ? 'sent' : 'settled');
    } finally {
      await harness.stopService(svc);
      await harness.closeHub();
    }
  }
});

test('Antigravity idle reconciliation admits the staged failure before inferring completion', async () => {
  const { state, env } = makeState(1);
  const transcript = path.join(state, 'agy-idle.jsonl');
  const turn = 'agy:conv-idle:0';
  fs.writeFileSync(transcript, [
    JSON.stringify({ type: 'USER_INPUT', content: 'work' }),
    JSON.stringify({ type: 'PLANNER_RESPONSE', status: 'DONE' }),
  ].join('\n') + '\n');
  const harness = await makeIntegratedHarness(state, 'wc-bridge');
  const adapter = connectors.machine('agy');
  const originalIdle = adapter.idleTurnState;
  let svc;
  try {
    svc = await harness.start();
    const session = svc.sessions['wc-bridge'] = {
      name: 'wc-bridge', thread_id: 'thread', cli: 'agy', role: 'lead', status: 'ready', account: 'acct-primary', pane_generation: 3,
      agy_conversation_id: 'conv-idle', source_transcript: transcript, turn_active: true,
      lead_input: { enrolled: true, active_turn_id: turn, receipts: { r: { id: 'r', disposition: 'accepted', turn_id: turn, turn_state: 'active', transcript_record: { offset: 0 } } }, pending_candidates: {}, prepared_completions: {}, retired_candidates: {} },
    };
    await svc.persistSessions();
    const result = await runHook('agy', [], env, { hookEventName: 'Stop', conversationId: 'conv-idle', transcriptPath: transcript, lastUserInput: 'work', terminationReason: 'error', error: 'rate_limit_exceeded 429' });
    assert.equal(result.status, 0);
    adapter.idleTurnState = () => ({ state: 'idle-finished', event: { type: 'turn-ended', synthetic: true } });
    svc.idleTurnGraceMs = 0;
    await svc.pollReadiness();
    await svc.pollReadiness();
    assert.equal(session.lead_input.receipts.r.turn_state, 'ended');
    await svc.drainSpool('events');
    assert.deepEqual(harness.forwarded.map(x => x.body.type), ['limit-hit']);
  } finally {
    adapter.idleTurnState = originalIdle;
    await harness.stopService(svc);
    await harness.closeHub();
  }
});
