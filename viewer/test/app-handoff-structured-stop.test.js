'use strict';
// How a lead's turn end meets its handoff receipt, above all when the receipt is still pending:
// real MachineService, real Codex adapter, real hub, fake tmux and transcript.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { MachineService } = require('../../machine/service.js');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub.js');
const sessions = require('../app/sessions.js');

const name = 'wc-t-lead', tid = '019a0000-0000-7000-8000-000000000001';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function freePort() {
  const s = http.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r));
  const p = s.address().port; await new Promise(r => s.close(r)); return p;
}

async function setup(t, { gated, typing = false }) {
  const root = await makeTemp('handoff-structured-stop-'), state = path.join(root, 'state'), port = await freePort();
  await fs.mkdir(state, { recursive: true }); await fs.writeFile(path.join(root, 'secret'), 's\n', { mode: 0o600 });
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: path.join(root, 'secret'), host: '127.0.0.1', port }));
  const m = new MachineService({ win: { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname }, stateDir: state, host: '127.0.0.1', port, pasteSettleMs: 0, submitVerifyTimeoutMs: 20, submitVerifyPollMs: 5 });
  if (!typing) m.typing = { assertUnattended() {}, hasTakenOver: () => false, isActive: () => false };
  const env = { root, state, m, typed: [], pane: '› Ask Codex to do anything\n' };
  m.pane = () => env.pane; m.liveTmux = () => new Set([name]);
  m.tmux = (a, o) => {
    if (a[0] === 'load-buffer') env.typed.push(o.input);
    if (a[0] === 'paste-buffer') env.pane = '› [Pasted Content 1]\n';
    if (a[0] === 'send-keys' && a.includes('Enter')) env.pane = '› Ask Codex to do anything\n';
    if (a[0] === 'send-keys' && a.includes('C-u')) env.pane = '› Ask Codex to do anything\n';
    return { ok: true, status: 0, stdout: a[0] === 'display-message' ? `${name}\t2468\t@17\t%1\t0\n` : '', stderr: '' };
  };
  await m.listen();
  t.after(() => new Promise(r => m.server.close(r)));
  env.api = async (method, url, body, h = { 'x-wheelchair-machine-secret': 's' }) => {
    const r = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: { 'content-type': 'application/json', ...h }, body: body && JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };
  const accountDir = path.join(root, 'codex');
  env.file = path.join(accountDir, 'sessions', '2026', '12', '21', `rollout-2026-12-21T00-00-00-${tid}.jsonl`);
  await fs.mkdir(path.dirname(env.file), { recursive: true });
  env.s = m.sessions[name] = { name, role: 'lead', cli: 'codex', account: 'default-codex', account_dir: accountDir, thread_id: 't', token: 'tok-1', status: 'ready',
    pane_generation: 1, session_instance: 'inst-1', worktree: root, created_at: new Date().toISOString(), hook_transport: 'structured-stop',
    ...(gated ? { idle_start: true, restart_attempt: 'ra', succession_activated: true } : {}) };
  if (!gated) { // transcript already bound: an earlier finished turn
    await fs.writeFile(env.file, [{ type: 'session_meta', payload: { id: tid, cwd: root } }, { type: 'event_msg', payload: { type: 'task_started', turn_id: 'turn-0' } },
      { type: 'event_msg', payload: { type: 'task_complete', turn_id: 'turn-0' } }].map(x => JSON.stringify({ timestamp: new Date().toISOString(), ...x })).join('\n') + '\n');
    Object.assign(env.s, { codex_thread_id: tid, source_transcript: env.file });
  }
  assert.equal((await env.api('POST', `/v1/lead-input/${name}/enroll`, { enrollment_id: 'e' })).status, 200);
  return env;
}

// Submits the context, has the lead read (or not), and writes the transcript and its Stop. `stopTurn` is the turn the Stop names.
async function submitAndStop(env, { kind, text, read, stopTurn = 'turn-1' }) {
  const sub = await env.api('POST', `/v1/lead-input/${name}/submit`, { id: 'h1', kind, text, intent: 'ordinary', handoff: 1, account: 'default-codex', session_instance: 'inst-1', pane_generation: 1 });
  assert.equal(sub.status, 200);
  const typed = env.typed.at(-1), s = env.s;
  if (kind === 'initialize') { s.startup_role_marker = `[wc:role] Role: lead\nRead ${path.join(env.state, 'prompts', name + '.md')} before responding:`; assert.ok(typed.startsWith(s.startup_role_marker)); }
  if (read) assert.equal((await env.api('POST', '/v1/agent/handoff', { id: /handoff-read ([0-9a-f-]{36})/.exec(typed)[1] }, { 'x-wheelchair-session-token': 'tok-1' })).status, 200);
  const at = new Date(Date.now() + 100).toISOString();
  const rows = [{ type: 'event_msg', payload: { type: 'task_started', turn_id: 'turn-1' } }, { type: 'event_msg', payload: { type: 'user_message', message: typed } },
    { type: 'event_msg', payload: { type: 'task_complete', turn_id: 'turn-1', last_agent_message: 'ready' } }];
  if (stopTurn !== 'turn-1') rows.push({ type: 'event_msg', payload: { type: 'task_started', turn_id: stopTurn } }, { type: 'event_msg', payload: { type: 'task_complete', turn_id: stopTurn } });
  const body = rows.map(x => JSON.stringify({ timestamp: at, ...x })).join('\n') + '\n';
  if (kind === 'initialize') await fs.writeFile(env.file, [{ type: 'session_meta', payload: { id: tid, cwd: env.root } }].map(x => JSON.stringify({ timestamp: at, ...x })).join('\n') + '\n' + body);
  else await fs.appendFile(env.file, body);
  const receipt = s.lead_input.receipts.h1;
  assert.equal(receipt.turn_id ?? null, null, 'the Stop arrives while the receipt has no turn');
  await env.m.spool('structured-hooks', { session: name, origin: { account: 'default-codex', generation: 1 }, payload: { session_id: tid, turn_id: stopTurn, transcript_path: env.file } });
  for (let i = 0; i < 4; i++) await env.m.pollStructuredHooks();
  return { receipt, event: Object.values(s.structured_completions || {})[0]?.event };
}

// Hub side: a lead holding the entry (gate or hold) plus one waiting message. `order` is how the machine's answer reaches the hub.
async function hubRun(t, env, { kind, text, order, event, events = [], cli = 'codex', idle = false, file = true, held = true, during = null, lookupFails = null }) {
  const hub = new Hub({ stateDir: path.join(env.root, 'hub') }); await hub.state.init();
  t.after(() => { hub.closed = true; for (const k of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) clearTimeout(hub[k]); });
  const gated = kind === 'initialize';
  const entry = { id: 'h1', source: gated ? 'initialize' : 'context', text, at: new Date().toISOString(), submit_id: 'h1',
    _lead_input: { protocol: 'enrolled', id: 'h1', state: 'possible_dispatch', session_instance: 'inst-1', pane_generation: 1, account: `default-${cli}`, kind, ...(file ? { handoff: 1 } : {}) } };
  const waiting = { id: 'w', source: 'user', text: 'waiting', at: new Date().toISOString() };
  await hub.save({ id: 't', title: 'T', machine: 'hub', project: '/tmp/project', cli, provider: cli, active_lead: name, cards: [], pinned: {}, sent: [], delivered_ids: [], queues: {},
    sessions: [{ name, role: 'lead', live: true, ready: true, status: 'ready', turn_ended: idle, session_instance: 'inst-1', pane_generation: 1, account: `default-${cli}`, restart_attempt: 'ra', ...(cli === 'codex' ? { hook_transport: 'structured-stop' } : {}),
      _lead_input_enrollment: { state: 'committed', id: 'e', session_instance: 'inst-1', pane_generation: 1 },
      ...(gated ? { init_gate: { submit_id: 'h1', state: 'pending', dispatched_at: new Date().toISOString(), deadline_at: new Date(Date.now() + 60000).toISOString(), handoff: true } } : (file ? { handoff_hold: 'h1' } : {})),
      queue: held ? [entry, waiting] : [waiting] }] });
  const delivered = [];
  hub.call = async (_m, route, method, body) => {
    if (method === 'POST' && body?.kind === 'user') delivered.push(body.id);
    if (lookupFails && method === 'GET' && route.includes('/receipts/')) throw lookupFails;
    const r = await env.api(method, route, body);
    if (r.status >= 400) throw Object.assign(new Error(r.body.error), { status: r.status });
    return r.body;
  };
  if (order === 'event-first') await sessions.event(hub, { ...event, thread_id: 't' }, new Date().toISOString(), { deliver: false });
  if (order === 'event-without-handoff') { const { handoff, ...bare } = event; await sessions.event(hub, { ...bare, thread_id: 't' }, new Date().toISOString(), { deliver: false }); }
  const forward = async () => { for (const own of events.splice(0)) await sessions.event(hub, { ...own, thread_id: 't' }, new Date().toISOString(), { deliver: false }); };
  // The machine's own readiness check runs too: it settles a turn end it had to keep back.
  const sweep = async n => { for (let i = 0; i < n; i++) { if (order === 'machine-events') await env.m.pollReadiness(); await forward(); await sessions.retryQueues(hub); await sleep(100); } };
  // `during` runs between two halves of one hub's life: what the hub holds while the lead's turn is still running.
  if (during) { await sweep(3); const mid = await hub.thread('t'); await during({ lead: mid.sessions[0], cards: mid.cards, delivered }); }
  await sweep(order === 'machine-events' ? 12 : 6);
  const th = await hub.thread('t');
  return { lead: th.sessions[0], cards: th.cards, delivered };
}

const ORDERS = ['event-first', 'sweep-only', 'event-without-handoff'];
const gatedText = '[wc:init]\n[wc:context succession]\n' + JSON.stringify({ thread: 't', step: 'x' });

for (const order of ORDERS) {
  test(`gated start opens on read: ${order}`, async (t) => {
    const env = await setup(t, { gated: true });
    const { receipt, event } = await submitAndStop(env, { kind: 'initialize', text: gatedText, read: true });
    assert.deepEqual(event.handoff, { id: 'h1', state: 'read' });
    assert.ok(!receipt.completion, 'the receipt poll, not the Stop, attaches it');
    const { lead, cards } = await hubRun(t, env, { kind: 'initialize', text: gatedText, order, event });
    assert.equal(lead.init_gate.state, 'open');
    assert.deepEqual(cards.map(c => c.body), []);
    assert.ok(lead.queue.every(q => q.source !== 'initialize'));
  });
}

test('gated start recovers as unread when the lead never read the file', async (t) => {
  const env = await setup(t, { gated: true });
  const { event } = await submitAndStop(env, { kind: 'initialize', text: gatedText, read: false });
  assert.deepEqual(event.handoff, { id: 'h1', state: 'unread' });
  const { lead, cards, delivered } = await hubRun(t, env, { kind: 'initialize', text: gatedText, order: 'event-first', event });
  assert.equal(lead.init_gate.state, 'recovering');
  assert.match(lead.init_gate.failure, /unread|read/i);
  assert.ok(cards.length >= 1);
  assert.deepEqual(delivered, []);
});

test('a prepared completion with no handoff gets one when the receipt attaches it', async (t) => {
  const env = await setup(t, { gated: true });
  const { event } = await submitAndStop(env, { kind: 'initialize', text: gatedText, read: true });
  const prepared = Object.values(env.s.structured_completions)[0];
  delete prepared.event.handoff; // a Stop prepared before the receipt was known
  const look = (await env.api('GET', `/v1/lead-input/${name}/receipts/h1`)).body;
  assert.deepEqual(look.completion.handoff, { id: 'h1', state: 'read' });
  assert.equal(look.completion.delivery_id, event.delivery_id);
});

test('restart message over 16 KiB on a bound transcript: read releases the waiting message once', async (t) => {
  const env = await setup(t, { gated: false });
  const text = '[wc:context restart] Thread state:\n' + JSON.stringify({ thread: 't', blob: 'x'.repeat(17 * 1024) });
  const { event } = await submitAndStop(env, { kind: 'context', text, read: true });
  assert.deepEqual(event.handoff, { id: 'h1', state: 'read' });
  const { lead, delivered } = await hubRun(t, env, { kind: 'context', text, order: 'event-first', event });
  assert.equal(lead.handoff_hold, undefined);
  assert.equal(lead.init_gate, undefined);
  assert.ok(delivered.length <= 1);
  assert.equal(lead.queue.filter(q => q.source === 'user').length + delivered.length, 1, 'the waiting message is queued or sent exactly once');
});

test('restart message over 16 KiB, not read: the hold becomes the recovery gate', async (t) => {
  const env = await setup(t, { gated: false });
  const text = '[wc:context restart] Thread state:\n' + JSON.stringify({ thread: 't', blob: 'x'.repeat(17 * 1024) });
  const { event } = await submitAndStop(env, { kind: 'context', text, read: false });
  const { lead, delivered } = await hubRun(t, env, { kind: 'context', text, order: 'event-first', event });
  assert.equal(lead.init_gate.state, 'recovering');
  assert.equal(lead.handoff_hold, undefined);
  assert.deepEqual(delivered, []);
});

test('a Stop from another turn never settles the handoff receipt', async (t) => {
  const env = await setup(t, { gated: true });
  const { receipt, event } = await submitAndStop(env, { kind: 'initialize', text: gatedText, read: true, stopTurn: 'turn-other' });
  assert.equal(event?.handoff, undefined);
  assert.ok(!receipt.completion);
  assert.equal(receipt.handoff.state, undefined);
});

// Every way the older notify hook and the structured Stop can meet a handoff receipt. The events are the machine's own.
function takeEvents(m, events) {
  const spool = m.spool.bind(m);
  m.idleTurnGraceMs = 200;
  m.emitEvent = async event => { events.push(event); };
  m.spool = async (kind, body, ...rest) => { if (kind !== 'events') return spool(kind, body, ...rest); events.push(body); };
}
async function finishAndSettle(t, { route, kind, timing, read, limited }) {
  const gated = kind === 'initialize';
  const env = await setup(t, { gated }), { m, s } = env;
  if (route === 'hook') s.hook_transport = undefined;
  const events = [];
  takeEvents(m, events);
  const text = gated ? gatedText : '[wc:context restart] Thread state:\n' + JSON.stringify({ thread: 't', blob: 'x'.repeat(17 * 1024) });
  const sub = await env.api('POST', `/v1/lead-input/${name}/submit`, { id: 'h1', kind, text, intent: 'ordinary', handoff: 1, account: 'default-codex', session_instance: 'inst-1', pane_generation: 1 });
  assert.equal(sub.status, 200);
  const typed = env.typed.at(-1), at = new Date(Date.now() + 100).toISOString();
  if (gated) s.startup_role_marker = `[wc:role] Role: lead\nRead ${path.join(env.state, 'prompts', name + '.md')} before responding:`;
  if (read) assert.equal((await env.api('POST', '/v1/agent/handoff', { id: /handoff-read ([0-9a-f-]{36})/.exec(typed)[1] }, { 'x-wheelchair-session-token': 'tok-1' })).status, 200);
  const write = rows => fs.appendFile(env.file, rows.map(x => JSON.stringify({ timestamp: at, ...x })).join('\n') + '\n');
  // Codex creates its transcript before the first turn runs.
  if (gated) await write([{ type: 'session_meta', payload: { id: tid, cwd: env.root } }]);
  const started = [{ type: 'event_msg', payload: { type: 'task_started', turn_id: 'turn-1' } }, { type: 'event_msg', payload: { type: 'user_message', message: typed } }];
  const ended = [...(limited ? [{ type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: 'codex', rate_limit_reached_type: 'rate_limit_reached', primary: { used_percent: 100, window_minutes: 300, resets_at: Math.floor(Date.now() / 1000) + 3600 } } } }] : []),
    { type: 'event_msg', payload: { type: 'task_complete', turn_id: 'turn-1', last_agent_message: 'ready' } }];
  const stop = async () => {
    if (route === 'hook') return m.hook(name, { type: 'turn-ended', 'thread-id': tid, 'turn-id': 'turn-1', 'input-messages': [typed] });
    await m.spool('structured-hooks', { session: name, origin: { account: 'default-codex', generation: 1 }, payload: { session_id: tid, turn_id: 'turn-1', transcript_path: env.file } });
    for (let i = 0; i < 4; i++) await m.pollStructuredHooks();
  };
  const receipt = s.lead_input.receipts.h1;
  if (timing === 'bound') {
    await write(started);
    if (gated) Object.assign(s, { codex_thread_id: tid, source_transcript: env.file });
    await env.api('GET', `/v1/lead-input/${name}/receipts/h1`);
    assert.equal(receipt.turn_id, 'turn-1');
    await write(ended); await stop();
  } else {
    assert.equal(receipt.turn_id ?? null, null, 'the end arrives while the receipt has no turn');
    if (timing === 'early') await stop();
    await write([...started, ...ended]);
    if (timing === 'pending') await stop();
  }
  for (const { event } of Object.values(s.structured_completions || {})) events.push(event);
  const result = await hubRun(t, env, { kind, text, order: 'machine-events', events });
  return result;
}

for (const route of ['hook', 'structured']) for (const kind of ['initialize', 'context']) for (const timing of ['bound', 'pending', 'early']) for (const limited of [false, true]) for (const read of [true, false]) {
  // A structured Stop is only used once its turn is in the transcript, so it is never early.
  if (route === 'structured' && timing === 'early') continue;
  test(`${route} ${kind} ${timing} ${limited ? 'limited' : 'normal'} ${read ? 'read' : 'unread'}`, async t => {
    const { lead, cards, delivered } = await finishAndSettle(t, { route, kind, timing, read, limited });
    const waiting = lead.queue.filter(item => item.id === 'w').length;
    assert.equal(waiting + new Set(delivered).size, 1, 'the waiting message is kept or sent, never lost');
    assert.ok(delivered.length <= 1, 'sent at most once');
    assert.equal(lead.handoff_hold, undefined, 'no hold is left behind');
    if (read && !limited) {
      assert.notEqual(lead.init_gate?.state ?? 'open', 'recovering');
      assert.notEqual(lead.init_gate?.state ?? 'open', 'pending');
    } else if (!read) {
      assert.equal(lead.init_gate?.state, 'recovering');
      assert.ok(cards.some(card => card.reason === 'initialization_recovery'));
      assert.deepEqual(delivered, []);
    }
  });
}

for (const read of [true, false]) {
  test(`Claude lead, restart message pending ${read ? 'read' : 'unread'}`, async t => {
    const env = await setup(t, { gated: false }), { m, s } = env, events = [], sid = '0b7f3c52-1111-4222-8333-444455556666', line = '─'.repeat(24);
    const accountDir = path.join(env.root, 'claude'), file = path.join(accountDir, 'projects', env.root.replace(/[^A-Za-z0-9]/g, '-'), `${sid}.jsonl`);
    const row = x => JSON.stringify({ sessionId: sid, cwd: env.root, timestamp: new Date().toISOString(), ...x }) + '\n';
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, row({ type: 'user', uuid: 'u0', origin: { kind: 'human' }, message: { role: 'user', content: 'earlier' } }) + row({ type: 'assistant', uuid: 'a0', message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] } }));
    for (const key of ['codex_thread_id', 'source_transcript', 'hook_transport']) delete s[key];
    Object.assign(s, { cli: 'claude', account: 'default-claude', account_dir: accountDir, cli_session_id: sid });
    env.pane = `${line}\n❯ \n${line}\nauto mode on\n`;
    m.tmux = (a, o) => {
      if (a[0] === 'load-buffer') env.typed.push(o.input);
      if (a[0] === 'paste-buffer') env.pane = `${line}\n❯ [Pasted text #1 +1 lines]\n${line}\nauto mode on\n`;
      if (a[0] === 'send-keys' && a.includes('Enter')) env.pane = `${line}\n❯ \n${line}\nauto mode on\n`;
      return { ok: true, status: 0, stdout: '', stderr: '' };
    };
    takeEvents(m, events);
    const text = '[wc:context restart] Thread state:\n' + JSON.stringify({ thread: 't', blob: 'x'.repeat(17 * 1024) });
    const sub = await env.api('POST', `/v1/lead-input/${name}/submit`, { id: 'h1', kind: 'context', text, intent: 'ordinary', handoff: 1, account: 'default-claude', session_instance: 'inst-1', pane_generation: 1 });
    assert.equal(sub.status, 200, JSON.stringify(sub.body));
    const typed = env.typed.at(-1);
    assert.equal(s.lead_input.receipts.h1.turn_id ?? null, null);
    if (read) assert.equal((await env.api('POST', '/v1/agent/handoff', { id: /handoff-read ([0-9a-f-]{36})/.exec(typed)[1] }, { 'x-wheelchair-session-token': 'tok-1' })).status, 200);
    await fs.appendFile(file, row({ type: 'user', uuid: 'u1', origin: { kind: 'human' }, message: { role: 'user', content: typed } }) + row({ type: 'assistant', uuid: 'a1', message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'done' }] } }) + row({ type: 'system', subtype: 'turn_duration' }));
    await m.hook(name, { type: 'turn-ended', session_id: sid, transcript_path: file, source_evidence: await m.buildImplicitSourceEvidence(s, null, require('../../connectors').machine('claude')) });
    const { lead, cards, delivered } = await hubRun(t, env, { kind: 'context', text, order: 'machine-events', events, cli: 'claude' });
    assert.equal(lead.handoff_hold, undefined);
    assert.equal(s.lead_input.receipts.h1.turn_id, 'u1');
    if (read) assert.notEqual(lead.init_gate?.state, 'recovering');
    else { assert.equal(lead.init_gate?.state, 'recovering'); assert.ok(cards.some(card => card.reason === 'initialization_recovery')); assert.deepEqual(delivered, []); }
  });
}

// The user takes over the lead's terminal after the machine pasted the pointer: the real typing calls and
// the machine's own receipts. The hold must never outlive its message, so every case ends with the recovery
// card or with the waiting message free, never both and never neither.
async function takeOver(env, key) {
  const type = async body => (await env.m.typing.execute(name, { view: 'v1', generation: 'g1', session_instance: 'inst-1', pane_generation: 1, ...body })).typing;
  let typing = env.m.typing.metadata(env.s);
  typing = await type({ op: 'acquire', epoch: typing.epoch, revision: typing.revision });
  typing = await type({ op: 'batch', epoch: typing.epoch, revision: typing.revision, seq: 1, entries: [{ key }] });
  await type({ op: 'release', epoch: typing.epoch, revision: typing.revision });
}
function ends(lead, cards, delivered) {
  const card = lead.init_gate?.state === 'recovering' && cards.some(c => c.reason === 'initialization_recovery');
  const free = lead.handoff_hold === undefined && lead.init_gate?.state !== 'recovering' && lead.queue.filter(q => q.id === 'w').length + new Set(delivered).size === 1;
  assert.notEqual(card, free, `exactly one of the card (${card}) and the free waiting message (${free}), hold ${lead.handoff_hold}, gate ${lead.init_gate?.state}`);
  return { card, free };
}
async function takeoverRun(t, { key, file = true, route = 'hook', buffered = false }) {
  const env = await setup(t, { gated: false, typing: true }), { m, s } = env, events = [];
  if (route === 'hook') s.hook_transport = undefined;
  takeEvents(m, events);
  const text = '[wc:context restart] Thread state:\n' + JSON.stringify({ thread: 't', blob: 'x'.repeat(file ? 17 * 1024 : 10) });
  const sub = await env.api('POST', `/v1/lead-input/${name}/submit`, { id: 'h1', kind: 'context', text, intent: 'ordinary', ...(file ? { handoff: 1 } : {}), account: 'default-codex', session_instance: 'inst-1', pane_generation: 1 });
  assert.equal(sub.status, 200);
  assert.equal(s.lead_input.receipts.h1.disposition, 'pending');
  // The machine pasted the pointer but never pressed Enter (the lead was busy); the user's Enter submits it.
  if (buffered) Object.assign(s.lead_input.receipts.h1, { disposition: 'buffered', enter_attempted: false });
  await takeOver(env, key);
  assert.equal(s.lead_input.receipts.h1.terminal_transferred, true, 'the user took custody of the pending message');
  const typed = env.typed.at(-1), at = new Date(Date.now() + 100).toISOString();
  const write = rows => fs.appendFile(env.file, rows.map(x => JSON.stringify({ timestamp: at, ...x })).join('\n') + '\n');
  const started = [{ type: 'event_msg', payload: { type: 'task_started', turn_id: 'turn-1' } }, { type: 'event_msg', payload: { type: 'user_message', message: typed } }];
  const ended = [{ type: 'event_msg', payload: { type: 'task_complete', turn_id: 'turn-1', last_agent_message: 'ready' } }];
  const readFile = async () => (await env.api('POST', '/v1/agent/handoff', { id: /handoff-read ([0-9a-f-]{36})/.exec(typed)[1] }, { 'x-wheelchair-session-token': 'tok-1' }));
  return { env, text, events, write, started, ended, readFile, file, route, typed, hub: opts => hubRun(t, env, { kind: 'context', text, order: 'machine-events', events, file, idle: true, ...opts }) };
}
const finishTurn = async run => {
  const { env, events, write, ended, route, typed } = run;
  await write(ended);
  if (route === 'hook') await env.m.hook(name, { type: 'turn-ended', 'thread-id': tid, 'turn-id': 'turn-1', 'input-messages': [typed] });
  else { await env.m.spool('structured-hooks', { session: name, origin: { account: 'default-codex', generation: 1 }, payload: { session_id: tid, turn_id: 'turn-1', transcript_path: env.file } }); for (let i = 0; i < 4; i++) await env.m.pollStructuredHooks(); }
  for (const { event } of Object.values(env.s.structured_completions || {})) events.push(event);
};

test('takeover, the user clears the draft: no turn runs, the recovery card appears', async t => {
  const run = await takeoverRun(t, { key: 'C-u' });
  const { lead, cards, delivered } = await run.hub();
  assert.deepEqual(ends(lead, cards, delivered), { card: true, free: false });
  assert.deepEqual(delivered, []);
});

for (const route of ['hook', 'structured']) {
  test(`takeover, the user presses Enter and the lead does not read the file (${route}): the recovery card appears`, async t => {
    const run = await takeoverRun(t, { key: 'Enter', route });
    await run.write(run.started); await finishTurn(run);
    const { lead, cards, delivered } = await run.hub();
    assert.deepEqual(ends(lead, cards, delivered), { card: true, free: false });
    assert.deepEqual(delivered, []);
  });

  test(`takeover, the user presses Enter and the lead reads the file in that turn (${route}): the hold clears, no card`, async t => {
    const run = await takeoverRun(t, { key: 'Enter', route });
    await run.write(run.started);
    const { lead, cards, delivered } = await run.hub({ during: async mid => {
      // The turn is running: nothing is decided, even though the hub last saw the lead idle.
      assert.equal(mid.lead.handoff_hold, 'h1', 'waits for the running turn');
      assert.equal(mid.lead.init_gate, undefined);
      assert.deepEqual(mid.cards, []);
      assert.deepEqual(mid.delivered, []);
      assert.equal((await run.readFile()).status, 200, 'the machine accepts the read after a takeover');
      await finishTurn(run);
    } });
    assert.deepEqual(ends(lead, cards, delivered), { card: false, free: true });
    assert.deepEqual(cards, []);
  });
}

test('takeover of a buffered pointer, the user presses Enter and the lead reads the file: the machine accepts the read', async t => {
  const run = await takeoverRun(t, { key: 'Enter', buffered: true });
  await run.write(run.started);
  assert.equal(run.env.s.lead_input.receipts.h1.enter_attempted, false);
  const read = await run.readFile();
  assert.equal(read.status, 200, JSON.stringify(read.body));
  assert.equal(run.env.s.lead_input.receipts.h1.handoff.confirmed_at !== null, true);
  await finishTurn(run);
  const { lead, cards, delivered } = await run.hub();
  assert.deepEqual(ends(lead, cards, delivered), { card: false, free: true });
});

test('control: without a takeover the machine still refuses a read before it pressed Enter', async t => {
  const env = await setup(t, { gated: false });
  const text = '[wc:context restart] Thread state:\n' + JSON.stringify({ thread: 't', blob: 'x'.repeat(17 * 1024) });
  assert.equal((await env.api('POST', `/v1/lead-input/${name}/submit`, { id: 'h1', kind: 'context', text, intent: 'ordinary', handoff: 1, account: 'default-codex', session_instance: 'inst-1', pane_generation: 1 })).status, 200);
  Object.assign(env.s.lead_input.receipts.h1, { disposition: 'buffered', enter_attempted: false });
  const read = await env.api('POST', '/v1/agent/handoff', { id: /handoff-read ([0-9a-f-]{36})/.exec(env.typed.at(-1))[1] }, { 'x-wheelchair-session-token': 'tok-1' });
  assert.equal(read.status, 409);
  assert.equal(read.body.error, 'handoff is not available for this turn');
});

test('the machine receipt is absent: the hold recovers with the card', async t => {
  const env = await setup(t, { gated: false });
  const text = '[wc:context restart] Thread state:\n' + JSON.stringify({ thread: 't', blob: 'x'.repeat(17 * 1024) });
  const { lead, cards, delivered } = await hubRun(t, env, { kind: 'context', text, order: 'sweep-only', idle: true, held: false });
  assert.deepEqual(ends(lead, cards, delivered), { card: true, free: false });
  assert.deepEqual(delivered, []);
});

test('the receipt lookup fails for good (the machine no longer knows the session): the hold recovers with the card', async t => {
  const env = await setup(t, { gated: false });
  const text = '[wc:context restart] Thread state:\n' + JSON.stringify({ thread: 't', blob: 'x'.repeat(17 * 1024) });
  const { lead, cards, delivered } = await hubRun(t, env, { kind: 'context', text, order: 'sweep-only', idle: true, lookupFails: Object.assign(new Error('not found'), { status: 404 }) });
  assert.deepEqual(ends(lead, cards, delivered), { card: true, free: false });
});

test('the receipt lookup fails for now (the machine cannot be reached): the hold keeps waiting', async t => {
  const env = await setup(t, { gated: false });
  const text = '[wc:context restart] Thread state:\n' + JSON.stringify({ thread: 't', blob: 'x'.repeat(17 * 1024) });
  const { lead, cards, delivered } = await hubRun(t, env, { kind: 'context', text, order: 'sweep-only', idle: true, lookupFails: new Error('fetch failed') });
  assert.equal(lead.handoff_hold, 'h1');
  assert.equal(lead.init_gate, undefined);
  assert.deepEqual(cards, []);
  assert.deepEqual(delivered, []);
  assert.equal(lead.queue.filter(q => q.id === 'w').length, 1, 'the waiting message is still queued');
});

for (const key of ['C-u', 'Enter']) {
  test(`control: a small restart message without a file, user takes over with ${key}: the waiting message is free`, async t => {
    const run = await takeoverRun(t, { key, file: false });
    if (key === 'Enter') { await run.write(run.started); await finishTurn(run); }
    const { lead, cards, delivered } = await run.hub();
    assert.deepEqual(ends(lead, cards, delivered), { card: false, free: true });
    assert.deepEqual(cards, []);
  });
}
