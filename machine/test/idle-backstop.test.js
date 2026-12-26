'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { ActivityTracker } = require('../lib/activity');
const { MachineService } = require('../service');
const codex = require('../../connectors/codex/machine');
const claude = require('../../connectors/claude/machine');
const pi = require('../../connectors/pi/machine');

const idle = '› Ask Codex to do anything\n';
const working = '› Ask Codex to do anything\n• Working (2s • esc to interrupt)\n';
const claudeIdle = '❯ \n? for shortcuts';
const claudeWorking = '❯ \nesc to interrupt';
const agyIdle = fsSync.readFileSync(path.join(__dirname, 'fixtures/agy/idle.txt'), 'utf8');
const FIVE = 300000;

function session(extra = {}) { return { name: 'wc-t-worker', cli: 'codex', pane_generation: 1, ...extra }; }

// Runs fn with Date.now() driven by the test; the tracker and pollReadiness read the real clock.
async function withClock(fn) {
  const real = Date.now; let now = 0;
  Date.now = () => now;
  try { return await fn(t => { now = t; }); } finally { Date.now = real; }
}
async function spooled(root) {
  const dir = path.join(root, 'spool', 'events');
  let names = []; try { names = await fs.readdir(dir); } catch {}
  const rows = await Promise.all(names.map(async f => JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'))));
  return rows.sort((a, b) => Date.parse(a.idle_since || 0) - Date.parse(b.idle_since || 0) || String(a.delivery_id).localeCompare(String(b.delivery_id)));
}
async function makeService(options = {}) {
  const root = await makeTemp('idle-service-');
  const service = new MachineService({ stateDir: root, ...options });
  service.persistSessions = async () => {}; service.log = () => {};
  const calls = []; const panes = {};
  service.pane = name => { const p = panes[name]; if (p === undefined) throw new Error('no pane'); return typeof p === 'function' ? p() : p; };
  service.tmux = args => { calls.push(args); return { ok: true, status: 0, stdout: '', stderr: '' }; };
  const add = (extra = {}, pane = idle) => {
    const s = { ...session(), role: 'worker', status: 'ready', thread_id: 't', turn_active: true, turn_end_seq: 7, ...extra };
    service.sessions[s.name] = s; panes[s.name] = pane; return s;
  };
  return { root, service, calls, panes, add };
}

// 1, 3: Codex stays idle across a ticking clock; a real text change is activity.
test('Codex stays idle across a ticking clock and repeats after five minutes', async () => {
  const t = new ActivityTracker({ sampleMs: 1, idleMs: FIVE }); const s = session();
  assert.equal(await t.sample(s, codex, idle + '12:00', 0), null);
  assert.equal(await t.sample(s, codex, idle + '12:01', FIVE - 1), null);
  const first = await t.sample(s, codex, idle + '12:02', FIVE);
  assert.equal(first.reason, null); assert.equal(first.idleSince, 0); t.commit(first);
  assert.equal(await t.sample(s, codex, idle + '12:03', 2 * FIVE - 1), null);
  assert.equal((await t.sample(s, codex, idle + '12:04', 2 * FIVE)).reason, null);
  // control: a letter changing is activity, so the same stretch gets no verdict
  const u = new ActivityTracker({ sampleMs: 1, idleMs: FIVE }); const us = session();
  await u.sample(us, codex, idle + 'a 12:00', 0);
  assert.equal(await u.sample(us, codex, idle + 'b 12:01', FIVE - 1), null);
  assert.equal(await u.sample(us, codex, idle + 'b 12:02', FIVE), null);
});

// 2, 4, 7 at tracker level
test('working, growing log and actual input reset the quiet window', async () => {
  const dir = await makeTemp('idle-backstop-'); const file = path.join(dir, 'log'); await fs.writeFile(file, 'a');
  const t = new ActivityTracker({ sampleMs: 1, idleMs: FIVE }); const s = session({ source_transcript: file });
  await t.sample(s, codex, idle, 0);
  assert.equal(await t.sample(s, codex, working, FIVE), null);
  await fs.appendFile(file, 'b'); assert.equal(await t.sample(s, codex, idle, 400000), null);
  t.input(s.name, 600000); assert.equal(await t.sample(s, codex, idle, 700000), null);
  assert.equal((await t.sample(s, codex, idle, 900000)).reason, null);
});

// 5, 6
test('blocked screens repeat their reason; Claude without run and Pi without observer are idle', async () => {
  const cases = [
    ['Do you trust the contents of this directory?', 'prompt'],
    ['› unfinished text\n', 'draft'],
    ['unrecognized screen', 'unknown'],
    [null, 'unknown'],
  ];
  for (const [pane, reason] of cases) {
    const t = new ActivityTracker({ sampleMs: 1, idleMs: FIVE }); const s = session();
    await t.sample(s, codex, pane, 0); const first = await t.sample(s, codex, pane, FIVE);
    assert.equal(first.reason, reason); t.commit(first);
    assert.equal(await t.sample(s, codex, pane, 2 * FIVE - 1), null);
    assert.equal((await t.sample(s, codex, pane, 2 * FIVE)).reason, reason);
  }
  const s = session();
  assert.notEqual(claude.observeTerminalState(s, claudeIdle).run?.active, true);
  assert.equal(claude.observeTerminalState(s, claudeWorking).run?.active, true);
  assert.equal(pi.observeTerminalState, undefined);
  const t = new ActivityTracker({ sampleMs: 1, idleMs: FIVE });
  await t.sample(s, pi, 'anything', 0);
  assert.equal((await t.sample(s, pi, 'anything', FIVE)).reason, null);
});

// 1: through the service, with the production 10 s sampling and 5 minute thresholds.
test('Codex idle: one verdict at five minutes, repeats with fresh delivery IDs, no end sequence change, no keys', async () => {
  await withClock(async setClock => {
    const e = await makeService(); const s = e.add();
    assert.equal(e.service.activity.sampleMs, 10000); assert.equal(e.service.activity.idleMs, FIVE);
    for (let t = 0; t < FIVE; t += 10000) { setClock(t); await e.service.sampleActivity(s); }
    assert.deepEqual(await spooled(e.root), []); assert.equal(s.turn_active, true);
    setClock(FIVE); await e.service.sampleActivity(s);
    let events = await spooled(e.root);
    assert.equal(events.length, 1);
    assert.equal(events[0].type, 'idle'); assert.equal(events[0].session, s.name); assert.equal(events[0].thread_id, 't');
    assert.equal(events[0].pane_generation, 1); assert.equal(events[0].idle_since, new Date(0).toISOString());
    assert.equal(events[0].sampled_at, new Date(FIVE).toISOString());
    assert.equal(s.turn_active, false); assert.equal(s.turn_end_seq, 7); assert.equal(s.idle_backstop.submitted_since, false);
    for (let t = FIVE + 10000; t < 2 * FIVE; t += 10000) { setClock(t); await e.service.sampleActivity(s); }
    assert.equal((await spooled(e.root)).length, 1);
    setClock(2 * FIVE); await e.service.sampleActivity(s);
    setClock(3 * FIVE); await e.service.sampleActivity(s);
    events = await spooled(e.root);
    assert.equal(events.length, 3); assert.equal(new Set(events.map(x => x.delivery_id)).size, 3);
    assert.ok(events.every(x => x.type === 'idle' && x.idle_since === new Date(0).toISOString()));
    assert.deepEqual(events.map(x => x.sampled_at).sort(), [1, 2, 3].map(n => new Date(n * FIVE).toISOString()));
    assert.equal(s.turn_end_seq, 7); assert.deepEqual(e.calls, []);
  });
});

// 2: a working CLI never gets a verdict.
test('a working Codex pane produces no idle verdict however long it works', async () => {
  await withClock(async setClock => {
    const e = await makeService(); const s = e.add({}, working);
    for (let t = 0; t <= 3 * FIVE; t += 10000) { setClock(t); await e.service.sampleActivity(s); }
    assert.deepEqual(await spooled(e.root), []); assert.equal(s.turn_active, true); assert.equal(s.idle_backstop, undefined);
    // control: once it stops working the quiet window starts then, not before
    e.panes[s.name] = idle; setClock(3 * FIVE + 10000); await e.service.sampleActivity(s);
    setClock(4 * FIVE); await e.service.sampleActivity(s);
    assert.deepEqual(await spooled(e.root), []);
    setClock(4 * FIVE + 10000); await e.service.sampleActivity(s);
    assert.equal((await spooled(e.root)).length, 1);
  });
});

// 4: log growth delays the verdict through the service.
test('transcript growth delays the service verdict', async () => {
  await withClock(async setClock => {
    const e = await makeService(); const file = path.join(e.root, 'rollout'); await fs.writeFile(file, 'a');
    const s = e.add({ source_transcript: file });
    setClock(0); await e.service.sampleActivity(s);
    await fs.appendFile(file, 'b'); setClock(200000); await e.service.sampleActivity(s);
    setClock(FIVE); await e.service.sampleActivity(s);
    assert.deepEqual(await spooled(e.root), []);
    setClock(200000 + FIVE); await e.service.sampleActivity(s);
    assert.equal((await spooled(e.root)).length, 1);
  });
});

// 5: prompt, draft and unknown repeat as idle-blocked and send no key.
test('blocked screens spool a repeating idle-blocked verdict and send no key', async () => {
  await withClock(async setClock => {
    const e = await makeService();
    const cases = { prompt: 'Do you trust the contents of this directory?', draft: '› unfinished text\n', unknown: 'unrecognized screen' };
    for (const [reason, pane] of Object.entries(cases)) {
      const s = e.add({ name: `wc-t-${reason}` }, pane);
      setClock(0); await e.service.sampleActivity(s);
      setClock(FIVE); await e.service.sampleActivity(s);
      setClock(2 * FIVE); await e.service.sampleActivity(s);
    }
    const events = await spooled(e.root);
    for (const reason of Object.keys(cases)) {
      const mine = events.filter(x => x.session === `wc-t-${reason}`);
      assert.equal(mine.length, 2, reason); assert.ok(mine.every(x => x.type === 'idle-blocked' && x.reason === reason), reason);
      assert.deepEqual(mine.map(x => x.sampled_at).sort(), [1, 2].map(n => new Date(n * FIVE).toISOString()));
      assert.notEqual(mine[0].delivery_id, mine[1].delivery_id);
    }
    assert.deepEqual(e.calls, []);
  });
});

// 7: a key that really reaches the pane through the service's tmux method resets activity.
test('a key reaching the pane resets activity; a failed key does not', async () => {
  const bin = await makeTemp('idle-fake-tmux-');
  const script = path.join(bin, 'tmux');
  await fs.writeFile(script, '#!/bin/sh\nfor a in "$@"; do [ "$a" = FAIL ] && exit 1; done\nexit 0\n', { mode: 0o755 });
  const realPath = process.env.PATH; process.env.PATH = `${bin}${path.delimiter}${realPath}`;
  try {
    await withClock(async setClock => {
      const e = await makeService(); delete e.service.tmux; // use the real method over the fake tmux binary
      const names = ['wc-t-send', 'wc-t-paste', 'wc-t-failed', 'wc-t-none'];
      const all = Object.fromEntries(names.map(name => [name, e.add({ name })]));
      setClock(0); for (const s of Object.values(all)) await e.service.sampleActivity(s);
      setClock(295000);
      assert.equal(e.service.tmux(['send-keys', '-t', 'wc-t-send', 'x']).ok, true);
      assert.equal(e.service.tmux(['paste-buffer', '-p', '-d', '-b', 'b', '-t', 'wc-t-paste']).ok, true);
      assert.equal(e.service.tmux(['send-keys', '-t', 'wc-t-failed', 'FAIL']).ok, false);
      setClock(FIVE); for (const s of Object.values(all)) await e.service.sampleActivity(s);
      assert.deepEqual((await spooled(e.root)).map(x => x.session).sort(), ['wc-t-failed', 'wc-t-none']);
      setClock(295000 + FIVE); for (const s of Object.values(all)) await e.service.sampleActivity(s);
      // the keyed sessions' quiet window restarted at 295000, so their first verdict is due five minutes after it
      assert.deepEqual((await spooled(e.root)).map(x => x.session).sort(), ['wc-t-failed', 'wc-t-none', 'wc-t-paste', 'wc-t-send']);
    });
    // Enter marks a submit after an idle end; other keys do not.
    const e = await makeService(); delete e.service.tmux;
    const s = e.add({ idle_backstop: { at: 1, submitted_since: false } });
    e.service.tmux(['send-keys', '-t', s.name, 'x']); assert.equal(s.idle_backstop.submitted_since, false);
    e.service.tmux(['send-keys', '-t', s.name, 'FAIL', 'Enter']); assert.equal(s.idle_backstop.submitted_since, false);
    e.service.tmux(['send-keys', '-t', s.name, 'Enter']); assert.equal(s.idle_backstop.submitted_since, true);
  } finally { process.env.PATH = realPath; }
});

// 7: input that lands while a sample is in flight, or a pane that changed under it, gives no verdict.
test('a key or pane change during the sample suppresses the verdict', async () => {
  const bin = await makeTemp('idle-fake-tmux-'); const script = path.join(bin, 'tmux');
  await fs.writeFile(script, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const realPath = process.env.PATH; process.env.PATH = `${bin}${path.delimiter}${realPath}`;
  try {
    await withClock(async setClock => {
      const e = await makeService(); delete e.service.tmux;
      const quiet = e.add({ name: 'wc-t-quiet' });
      const keyed = e.add({ name: 'wc-t-keyed' });
      const moved = e.add({ name: 'wc-t-moved' });
      let reads = 0; e.panes[keyed.name] = () => { if (++reads === 2) e.service.tmux(['send-keys', '-t', keyed.name, 'x']); return idle; };
      let movedReads = 0; e.panes[moved.name] = () => (++movedReads === 2 ? idle + 'changed' : idle);
      setClock(0); for (const s of [quiet, keyed, moved]) { reads = 0; movedReads = 0; await e.service.sampleActivity(s); }
      reads = 0; movedReads = 0; setClock(FIVE);
      for (const s of [quiet, keyed, moved]) { reads = 0; movedReads = 0; await e.service.sampleActivity(s); }
      assert.deepEqual((await spooled(e.root)).map(x => x.session), ['wc-t-quiet']);
      assert.equal(keyed.turn_active, true); assert.equal(moved.turn_active, true);
    });
  } finally { process.env.PATH = realPath; }
});

// 9: the real adapters accept verified stable idle; each fails without it.
test('all enrolled adapters accept verified stable idle without a terminal record', async () => {
  const dir = await makeTemp('idle-adapters-');
  const agy = require('../../connectors/agy/machine');
  const kimi = require('../../connectors/kimi/machine');
  const write = async (name, rows) => {
    const file = path.join(dir, name); await fs.writeFile(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
    const st = await fs.stat(file); return { file, dev: st.dev, ino: st.ino, size: st.size };
  };
  const accepted = id => ({ r: { id: 'r', disposition: 'accepted', turn_id: id, transcript_record: { offset: 0 } } });
  const c = await write('codex', [{ type: 'event_msg', payload: { type: 'task_started', turn_id: 'turn' } }]);
  const boundary = { file: c.file, dev: c.dev, ino: c.ino, boundary_offset: 0 };
  const cs = { codex_thread_id: 'thread', source_transcript: c.file };
  const ce = { type: 'turn-ended', implicit: true, turn_id: 'turn' };
  const state = { boundary, turn_id: 'turn', stable_idle_turn_id: 'turn', receipts: accepted('turn') };
  assert.equal((await codex.leadInputCompletion(cs, ce, state, idle)).disposition, 'terminal');
  assert.equal((await codex.leadInputCompletion(cs, ce, { ...state, receipts: {} }, idle)).disposition, 'pending');
  assert.equal((await codex.leadInputCompletion(cs, ce, { ...state, stable_idle_turn_id: 'other' }, idle)).disposition, 'pending');
  const k = await write('kimi', [{ type: 'metadata', protocol_version: '1.5', min_protocol_version: '1.5' }, { type: 'turn.prompt', turnId: 1, agentId: 'main', origin: { kind: 'user' }, input: [{ type: 'text', text: 'hello' }] }]);
  const ks = { source_transcript: k.file, kimi_log_id: { dev: k.dev, ino: k.ino } };
  const kstate = { turn_id: '1', stable_idle_turn_id: '1', receipts: accepted('1'), boundary: { file: k.file, dev: k.dev, ino: k.ino, boundary_offset: 0 } };
  const kev = { type: 'turn-ended', implicit: true, turn_id: '1' };
  assert.equal((await kimi.leadInputCompletion(ks, kev, kstate, '')).disposition, 'terminal');
  assert.equal((await kimi.leadInputCompletion(ks, kev, { ...kstate, receipts: {} }, '')).disposition, 'pending');
  assert.equal((await kimi.leadInputCompletion(ks, kev, { ...kstate, stable_idle_turn_id: null }, '')).disposition, 'pending');
  const a = await write('agy', [{ type: 'USER_INPUT', content: 'hello', step_index: 1 }]);
  const as = { name: 'wc-agy', cli: 'agy', source_transcript: a.file, agy_conversation_id: 'conv' };
  const source = (provider, name, f) => ({ provider, session: name, provider_ids: provider === 'agy' ? { conversation_id: 'conv' } : {}, transcript: { path: f.file, dev: f.dev, ino: f.ino, complete_offset: f.size, last_user_offset: 0 } });
  const asid = 'agy:conv:0'; const ast = { turn_id: asid, stable_idle_turn_id: asid, receipts: accepted(asid) };
  const aev = { type: 'turn-ended', implicit: true, turn_id: asid, source_evidence: source('agy', as.name, a) };
  assert.equal(agy.leadInputCompletion(as, aev, ast, '').disposition, 'terminal');
  assert.equal(agy.leadInputCompletion(as, aev, { ...ast, receipts: {} }, '').disposition, 'pending');
  assert.equal(agy.leadInputCompletion(as, aev, { ...ast, stable_idle_turn_id: null }, '').disposition, 'pending');
  const cl = await write('claude', [{ type: 'user', uuid: 'u1', origin: { kind: 'human' }, message: { role: 'user', content: 'hello' } }]);
  const cls = { name: 'wc-claude', cli: 'claude', source_transcript: cl.file };
  const clst = { turn_id: 'u1', stable_idle_turn_id: 'u1', receipts: accepted('u1') };
  const clev = { type: 'turn-ended', implicit: true, turn_id: 'u1', source_evidence: source('claude', cls.name, cl) };
  assert.equal((await claude.leadInputCompletion(cls, clev, clst, '')).disposition, 'terminal');
  assert.equal((await claude.leadInputCompletion(cls, clev, { ...clst, stable_idle_turn_id: null }, '')).disposition, 'pending');
});

// 9: the service routes an accepted receipt through idle-backstop:* and skips an unstarted one.
test('accepted enrolled receipt is routed through implicit backstop while pending receipt is skipped', async () => {
  await withClock(async setClock => {
    const lead = () => ({ role: 'lead', turn_active: false, lead_input: { enrolled: true, receipts: {
      a: { id: 'a', disposition: 'accepted', turn_id: 'turn' },
      b: { id: 'b', disposition: 'pending', turn_id: 'other' },
      c: { id: 'c', disposition: 'accepted', turn_id: 'done', completion: { synthetic: false } },
    }, pending_candidates: {}, prepared_completions: {}, retired_candidates: {} } });
    const e = await makeService();
    const s = e.add(lead());
    e.service.prepareOfflineHooksForSession = async () => {};
    const calls = [];
    e.service.hook = async (name, event, opts) => { calls.push({ name, event, opts }); return { ok: true, event: { type: 'turn-ended', prepared: true, session: name } }; };
    setClock(0); await e.service.sampleActivity(s);
    assert.equal(calls.length, 0);
    setClock(FIVE); await e.service.sampleActivity(s);
    assert.equal(calls.length, 1); assert.equal(calls[0].event.source_id, 'idle-backstop:a'); assert.equal(calls[0].event.implicit, true);
    assert.equal(calls[0].opts.stableIdleTurnId, 'turn'); assert.equal(calls[0].opts.lockHeld, true); assert.equal(calls[0].opts.spooled, true);
    assert.deepEqual((await spooled(e.root)).map(x => x.type).sort(), ['idle', 'turn-ended']);
    // a blocked screen is not stable idle: no completion is attempted, but the blocked verdict is reported
    const b = await makeService(); const blocked = b.add(lead(), '› unfinished text\n'); const bcalls = [];
    b.service.prepareOfflineHooksForSession = async () => {};
    b.service.hook = async (...args) => { bcalls.push(args); return { ok: true }; };
    setClock(0); await b.service.sampleActivity(blocked); setClock(FIVE); await b.service.sampleActivity(blocked);
    assert.equal(bcalls.length, 0); assert.deepEqual((await spooled(b.root)).map(x => [x.type, x.reason]), [['idle-blocked', 'draft']]);
  });
});

test('the Antigravity idle backstop completes an accepted receipt through the real hook', async () => {
  await withClock(async setClock => {
    const e = await makeService();
    const file = path.join(e.root, 'bound.jsonl');
    await fs.writeFile(file, `${JSON.stringify({ type: 'USER_INPUT', content: 'hello', step_index: 1 })}\n`);
    const { dev, ino } = await fs.stat(file);
    const turnId = 'agy:conv:0';
    const receipt = {
      id: 'receipt', disposition: 'accepted', turn_id: turnId, turn_state: 'active',
      boundary: { file, dev, ino, boundary_offset: 0 }, transcript_record: { offset: 0 },
    };
    const lead = e.add({
      name: 'wc-t-lead', cli: 'agy', role: 'lead', source_transcript: file, agy_conversation_id: 'conv',
      lead_input: { enrolled: true, active_turn_id: turnId, receipts: { receipt } },
    }, agyIdle);

    await e.service.sampleActivity(lead);
    assert.deepEqual(await spooled(e.root), []);
    setClock(FIVE);
    await e.service.sampleActivity(lead);
    assert.equal(receipt.turn_state, 'ended');
    assert.ok(receipt.completion);
    const events = await spooled(e.root);
    assert.deepEqual(events.map(event => event.type).sort(), ['idle', 'turn-ended']);
    assert.equal(events.find(event => event.type === 'turn-ended').receipt_turn_id, turnId);

    setClock(2 * FIVE);
    await e.service.sampleActivity(lead);
    assert.deepEqual((await spooled(e.root)).map(event => event.type).sort(), ['idle', 'idle', 'turn-ended']);
  });
});

test('a ready idle verdict carries the count used by runtime compaction', async () => {
  await withClock(async setClock => {
    const e = await makeService();
    const file = path.join(e.root, 'context.jsonl');
    await fs.writeFile(file, `${JSON.stringify({ type: 'PLANNER_RESPONSE', input_tokens: 60, cache_read_tokens: 40 })}\n`);
    const agent = e.add({ cli: 'agy', source_transcript: file }, agyIdle);
    await e.service.sampleActivity(agent);
    setClock(FIVE);
    await e.service.sampleActivity(agent);
    const [event] = await spooled(e.root);
    assert.equal(event.type, 'idle');
    assert.equal(event.context_tokens, 100);
  });
});

// 8 (Decision 17): Claude proves a late Stop from its transcript, not from the working screen.
const humanRow = (uuid, promptId, extra = {}) => ({ parentUuid: null, isSidechain: false, promptId, type: 'user', uuid, origin: { kind: 'human' }, turnPromptId: promptId, message: { role: 'user', content: 'hello' }, ...extra });
const assistantRow = (uuid, parent) => ({ parentUuid: parent, isSidechain: false, type: 'assistant', uuid, message: { role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] } });
const stopEvent = (file, promptId, extra = {}) => ({ type: 'turn-ended', transcript_path: file, payload: { hook_event_name: 'Stop', session_id: 'cli-1', transcript_path: file, ...(promptId ? { prompt_id: promptId } : {}), ...extra } });
async function claudeTranscript(e, rows) {
  const file = path.join(e.root, `claude-${Math.random().toString(36).slice(2)}.jsonl`);
  await fs.writeFile(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n'); return file;
}
const twoTurns = [{ type: 'mode' }, humanRow('u1', 'P1'), { type: 'attachment', uuid: 'x', parentUuid: 'u1' }, assistantRow('a1', 'u1'), { type: 'system', subtype: 'stop_hook_summary' }, humanRow('u2', 'P2'), assistantRow('a2', 'u2')];
const lateClaude = (e, file, extra = {}, pane = claudeWorking) => e.add({ name: 'wc-t-claude', cli: 'claude', turn_end_seq: 0, cli_session_id: 'cli-1', source_transcript: file, idle_backstop: { at: 1, submitted_since: true }, ...extra }, pane);

test('Claude: an earlier-turn Stop is dropped once, then the newer turn\'s Stop is forwarded, on the same working pane', async () => {
  const e = await makeService(); const file = await claudeTranscript(e, twoTurns);
  const s = lateClaude(e, file);
  const dropped = await e.service.hook(s.name, stopEvent(file, 'P1'), { spooled: true });
  assert.equal(dropped.ignored, true); assert.equal(dropped.event, undefined);
  assert.equal(s.turn_end_seq, 0); assert.equal(s.idle_backstop, undefined); assert.equal(s.turn_active, true);
  // the live Claude Code 2.1.345 case: a valid Stop for the newest turn while the pane still says "esc to interrupt"
  const forwarded = await e.service.hook(s.name, stopEvent(file, 'P2'), { spooled: true });
  assert.equal(forwarded.ok, true); assert.equal(forwarded.event.type, 'turn-ended'); assert.equal(forwarded.event.turn_end_seq, 1);
  assert.equal(s.turn_end_seq, 1); assert.equal(s.turn_active, false);
  // the screen no longer decides: an idle pane does not stop the same proof from dropping it
  const t = lateClaude(e, file, { name: 'wc-t-claude-idle' }, claudeIdle);
  assert.equal((await e.service.hook(t.name, stopEvent(file, 'P1'), { spooled: true })).ignored, true); assert.equal(t.turn_end_seq, 0);
});

test('Claude: a Stop without positive earlier-turn attribution is forwarded', async () => {
  const e = await makeService();
  const good = await claudeTranscript(e, twoTurns); const other = await claudeTranscript(e, twoTurns);
  const cases = {
    'no prompt id': [good, stopEvent(good, null), {}],
    'prompt id not in transcript': [good, stopEvent(good, 'P9'), {}],
    'newest turn': [good, stopEvent(good, 'P2'), {}],
    'only turn': [await claudeTranscript(e, twoTurns.slice(0, 5)), null, {}],
    'duplicate prompt id': [await claudeTranscript(e, [...twoTurns, humanRow('u3', 'P1'), humanRow('u4', 'P4')]), null, {}],
    'newer row has no identity': [await claudeTranscript(e, [humanRow('u1', 'P1'), { ...humanRow('u2', 'x'), promptId: undefined, turnPromptId: undefined }]), null, {}],
    'newer row is a tool result': [await claudeTranscript(e, [humanRow('u1', 'P1'), { ...humanRow('u2', 'P2'), message: { role: 'user', content: [{ type: 'tool_result', content: 'x' }] } }]), null, {}],
    'newer row is a synthetic user row': [await claudeTranscript(e, [humanRow('u1', 'P1'), humanRow('u2', 'P2', { origin: { kind: 'task-notification' } })]), null, {}],
    'newer row is a same-run steer': [await claudeTranscript(e, [humanRow('u1', 'P1'), humanRow('u2', 'P2', { steering: true })]), null, {}],
    'other transcript path': [good, stopEvent(other, 'P1'), {}],
    'other cli session': [good, stopEvent(good, 'P1', { session_id: 'cli-2' }), {}],
    'unparseable transcript': [await (async () => { const f = path.join(e.root, 'garbage.jsonl'); await fs.writeFile(f, 'not json\n'); return f; })(), null, {}],
    'unbound session': [good, stopEvent(good, 'P1'), { source_transcript: undefined, cli_session_id: undefined }],
    'no submit since the idle end': [good, stopEvent(good, 'P1'), { idle_backstop: { at: 1, submitted_since: false } }],
    'managed turn active': [good, stopEvent(good, 'P1'), { managed_turn: { generation: 'g1' } }],
  };
  for (const [name, [file, event, extra]] of Object.entries(cases)) {
    const s = lateClaude(e, file, extra); const ev = event || stopEvent(file, 'P1');
    const r = await e.service.hook(s.name, ev, { spooled: true });
    assert.equal(r.event?.type, 'turn-ended', name); assert.equal(s.turn_end_seq, 1, name); assert.equal(s.idle_backstop, undefined, name);
  }
  // control: the same duplicate/steer fixtures drop nothing, while the proven fixture would
  const ok = lateClaude(e, good); assert.equal((await e.service.hook(ok.name, stopEvent(good, 'P1'), { spooled: true })).ignored, true);
});

// 8: the same sequence for Codex, whose hook only forwards with a bound thread and rollout.
test('Codex bare end is ignored by the connector; with genuine evidence the late end is dropped once and the real end forwarded', async () => {
  const e = await makeService();
  const bare = e.add({ name: 'wc-t-bare', turn_end_seq: 0 }, idle);
  assert.equal((await e.service.hook(bare.name, { type: 'turn-ended' }, { spooled: true })).ignored, true);
  assert.equal(bare.turn_end_seq, 1); // the connector, not the backstop, ignored it
  const file = path.join(e.root, 'rollout'); await fs.writeFile(file, JSON.stringify({ type: 'event_msg', payload: { type: 'task_started', turn_id: 'a' } }) + '\n');
  const s = e.add({ name: 'wc-t-codex', turn_end_seq: 0, codex_thread_id: 'thread', source_transcript: file, idle_backstop: { at: 1, submitted_since: true } }, working);
  const event = { type: 'turn-ended', 'thread-id': 'thread' };
  const dropped = await e.service.hook(s.name, event, { spooled: true });
  assert.equal(dropped.ignored, true); assert.equal(s.turn_end_seq, 0); assert.equal(s.idle_backstop, undefined);
  e.panes[s.name] = idle;
  const forwarded = await e.service.hook(s.name, event, { spooled: true });
  assert.equal(forwarded.ok, true); assert.equal(forwarded.event.type, 'turn-ended'); assert.equal(forwarded.event.turn_end_seq, 1); assert.equal(s.turn_end_seq, 1);
});

// 10: the 20 s idle-finished path still ends the turn, enqueued first in its poll, and the five-minute verdict still follows.
test('pollReadiness idle-finished path and the periodic verdict coexist in order', async () => {
  const root = await makeTemp('idle-coexist-');
  const service = new MachineService({ stateDir: root, idleTurnGraceMs: 10_000 });
  service.persistSessions = async () => {}; service.log = () => {};
  const order = []; const events = [];
  service.emitEvent = async event => { events.push(event); order.push(`${event.session}:${event.type}`); };
  const spool = service.spool.bind(service);
  service.spool = (kind, event) => { if (kind === 'events') order.push(`${event.session}:${event.type}`); return spool(kind, event); };
  const transcript = path.join(root, 'transcript');
  fsSync.writeFileSync(transcript, JSON.stringify({ type: 'USER_INPUT' }) + '\n' + JSON.stringify({ type: 'PLANNER_RESPONSE' }) + '\n');
  const base = { role: 'worker', status: 'ready', thread_id: 't', pane_generation: 1, turn_end_seq: 0 };
  const finished = { ...base, name: 'wc-t-agy', cli: 'agy', turn_active: false, source_transcript: transcript, agy_conversation_id: 'c', turn_transcript_offset: 0 };
  const stalled = { ...base, name: 'wc-t-codex', cli: 'codex', turn_active: true };
  service.sessions[finished.name] = finished; service.sessions[stalled.name] = stalled;
  service.pane = name => { return name === finished.name ? agyIdle : idle; };
  service.tmux = () => ({ ok: true, status: 0, stdout: '', stderr: '' });
  await withClock(async setClock => {
    // the tracker has been watching quiet panes since 0; the finished Antigravity turn is only now marked active
    setClock(0); await service.pollReadiness();
    finished.turn_active = true;
    setClock(FIVE - 10000); await service.pollReadiness();
    assert.deepEqual(order, []);
    // this poll both ends the turn on the 10 s grace and reaches five minutes of quiet
    setClock(FIVE); await service.pollReadiness();
    assert.equal(order[0], 'wc-t-agy:turn-ended'); assert.equal(order.length, 3);
    assert.deepEqual(order.slice(1).sort(), ['wc-t-agy:idle', 'wc-t-codex:idle']);
    assert.equal(finished.turn_active, false);
    assert.equal(events.filter(x => x.type === 'turn-ended').length, 1);
    const afterFirst = order.length;
    for (let t = FIVE + 10000; t < 2 * FIVE; t += 10000) { setClock(t); await service.pollReadiness(); }
    assert.equal(order.length, afterFirst);
    setClock(2 * FIVE); await service.pollReadiness();
    assert.deepEqual(order.slice(afterFirst).sort(), ['wc-t-agy:idle', 'wc-t-codex:idle']);
    assert.equal(events.filter(x => x.type === 'turn-ended').length, 1);
    // the 20 s short path alone (no periodic verdict yet) also still ends a turn
    const lone = { ...base, name: 'wc-t-agy2', cli: 'agy', turn_active: true, source_transcript: transcript, agy_conversation_id: 'c', turn_transcript_offset: 0 };
    service.sessions[lone.name] = lone; service.pane = name => (name === lone.name || name === finished.name ? agyIdle : idle);
    setClock(2 * FIVE + 10000); await service.pollReadiness(); setClock(2 * FIVE + 20000); await service.pollReadiness();
    assert.equal(lone.turn_active, false); assert.ok(order.includes('wc-t-agy2:turn-ended')); assert.ok(!order.includes('wc-t-agy2:idle'));
  });
});

// S1.1: the pane is captured only when a sample is due.
test('readiness polling captures a pane only every sample interval', async () => {
  await withClock(async setClock => {
    const e = await makeService(); const s = e.add(); let captures = 0;
    e.panes[s.name] = () => { captures++; return idle; };
    for (const t of [0, 2000, 4000, 9999]) { setClock(t); await e.service.sampleActivity(s); }
    assert.equal(captures, 1);
    setClock(10000); await e.service.sampleActivity(s); assert.equal(captures, 2);
  });
});

// The first-verdict marking honors the same input guard as the commit.
test('input landing during the verdict spool leaves the first-verdict marking undone', async () => {
  await withClock(async setClock => {
    const e = await makeService(); const s = e.add();
    setClock(0); await e.service.sampleActivity(s);
    const spool = e.service.spool.bind(e.service);
    e.service.spool = async (kind, event) => { const r = await spool(kind, event); e.service.activity.input(s.name, 1); return r; };
    setClock(FIVE); await e.service.sampleActivity(s);
    assert.equal(s.turn_active, true); assert.equal(s.idle_backstop, undefined);
  });
});

// the tracker repeats a verdict every five minutes and an input restarts the window
test('tracker repeats every five minutes and an input restarts the window', async () => {
  const t = new ActivityTracker({ sampleMs: 1, idleMs: FIVE }); const s = session();
  await t.sample(s, codex, idle, 0);
  const first = await t.sample(s, codex, idle, FIVE); t.commit(first);
  assert.equal(await t.sample(s, codex, idle, 2 * FIVE - 1), null);
  const second = await t.sample(s, codex, idle, 2 * FIVE); assert.equal(second.reason, null); t.commit(second);
  t.input(s.name, 2 * FIVE + 1); assert.equal(await t.sample(s, codex, idle, 3 * FIVE), null);
  assert.equal((await t.sample(s, codex, idle, 3 * FIVE + 2)).idleSince, 2 * FIVE + 1);
});

// The rate-limit model picker (synthetic pane from the rust-v0.172.0 snapshot) is its own blocker.
const pickerFull = fsSync.readFileSync(path.join(__dirname, 'fixtures/codex-picker/selected-1.txt'), 'utf8');
const pickerPartial = pickerFull.replace(/\n  enter select · esc back\n$/, '\n');
test('Codex model picker blocks idle with the model_picker reason, full, partial or on any selected row', async () => {
  for (const name of ['selected-1.txt', 'selected-2.txt', 'selected-3.txt', 'wrapped.txt']) {
    const pane = fsSync.readFileSync(path.join(__dirname, 'fixtures/codex-picker', name), 'utf8');
    const t = new ActivityTracker({ sampleMs: 1, idleMs: FIVE }); const s = session();
    await t.sample(s, codex, pane, 0); const first = await t.sample(s, codex, pane, FIVE);
    assert.equal(first.reason, 'model_picker', name); t.commit(first);
    assert.equal((await t.sample(s, codex, pane, 2 * FIVE)).reason, 'model_picker', name);
  }
  const t = new ActivityTracker({ sampleMs: 1, idleMs: FIVE }); const s = session();
  await t.sample(s, codex, pickerPartial, 0);
  assert.equal((await t.sample(s, codex, pickerPartial, FIVE)).reason, 'model_picker');
  // The same words behind a live composer are an ordinary idle or draft verdict, not a picker.
  const idleBelow = pickerFull + '\n' + idle;
  const u = new ActivityTracker({ sampleMs: 1, idleMs: FIVE });
  await u.sample(s, codex, idleBelow, 0);
  assert.equal((await u.sample(s, codex, idleBelow, FIVE)).reason, null);
  const draftBelow = pickerFull + '\n› my draft\n';
  const v = new ActivityTracker({ sampleMs: 1, idleMs: FIVE });
  await v.sample(s, codex, draftBelow, 0);
  assert.equal((await v.sample(s, codex, draftBelow, FIVE)).reason, 'draft');
});

test('idle sampler safely dismisses a complete picker only without a typing lease', async () => {
  await withClock(async setClock => {
    for (const [pane, lease, expected] of [[pickerFull, false, 1], [pickerFull, true, 0], [pickerPartial, false, 0], ['unknown screen', false, 0]]) {
      const e = await makeService({ pastePollMs: 0 });
      const s = e.add({ name: 'wc-t-picker' }, pane);
      e.service.typing.isActive = () => lease;
      setClock(0); await e.service.sampleActivity(s);
      setClock(FIVE); await e.service.sampleActivity(s);
      assert.equal(e.calls.filter(c => c[0] === 'send-keys' && c.at(-1) === 'Escape').length, expected, `${lease}: ${pane}`);
      assert.equal(e.calls.filter(c => c[0] === 'send-keys').length, expected);
    }
  });
});

test('Codex lead with turn_active false transitions from blocked prompt to ready screen and emits idle after quiet window', async () => {
  await withClock(async setClock => {
    const e = await makeService();
    const promptPane = 'Do you trust the contents of this directory?';
    const lead = e.add({ name: 'wc-t-lead', role: 'lead', turn_active: false }, promptPane);
    const stuckPrompt = e.add({ name: 'wc-t-lead-prompt', role: 'lead', turn_active: false }, promptPane);
    const stuckUnknown = e.add({ name: 'wc-t-lead-unknown', role: 'lead', turn_active: false }, 'unrecognized screen');

    setClock(0);
    for (const s of [lead, stuckPrompt, stuckUnknown]) await e.service.sampleActivity(s);
    assert.deepEqual(await spooled(e.root), []);

    setClock(FIVE);
    for (const s of [lead, stuckPrompt, stuckUnknown]) await e.service.sampleActivity(s);
    let mine = (await spooled(e.root)).filter(x => x.session === lead.name);
    assert.equal(mine.length, 1);
    assert.equal(mine[0].type, 'idle-blocked');
    assert.equal(mine[0].reason, 'prompt');

    // Transition the lead from blocked prompt to clear ready composer.
    e.panes[lead.name] = idle;
    setClock(FIVE + 10000);
    for (const s of [lead, stuckPrompt, stuckUnknown]) await e.service.sampleActivity(s);
    setClock(2 * FIVE);
    for (const s of [lead, stuckPrompt, stuckUnknown]) await e.service.sampleActivity(s);
    mine = (await spooled(e.root)).filter(x => x.session === lead.name);
    assert.equal(mine.length, 1);

    setClock(2 * FIVE + 10000);
    await e.service.sampleActivity(lead);
    mine = (await spooled(e.root)).filter(x => x.session === lead.name);
    assert.equal(mine.length, 2);
    assert.equal(mine[1].type, 'idle');
    assert.equal(mine[1].reason, undefined);
    assert.equal(mine[1].idle_since, new Date(FIVE + 10000).toISOString());
    assert.equal(mine[1].sampled_at, new Date(2 * FIVE + 10000).toISOString());

    const promptEvents = (await spooled(e.root)).filter(x => x.session === stuckPrompt.name);
    assert.equal(promptEvents.length, 2);
    assert.ok(promptEvents.every(x => x.type === 'idle-blocked' && x.reason === 'prompt'));

    const unknownEvents = (await spooled(e.root)).filter(x => x.session === stuckUnknown.name);
    assert.equal(unknownEvents.length, 2);
    assert.ok(unknownEvents.every(x => x.type === 'idle-blocked' && x.reason === 'unknown'));
  });
});

test('a confirmed missing worker stops producing idle events without silencing its live peer', async () => {
  await withClock(async setClock => {
    const { service, add, root } = await makeService();
    const gone = add({ name: 'wc-t-worker-1' });
    const live = add({ name: 'wc-t-worker-2' });
    service.liveTmux = () => new Set([live.name]);
    await service.pollReadiness();
    await service.reconcileLostWorkers(service.liveTmux());
    assert.equal(gone.status, 'stopped');
    assert.equal(live.status, 'ready');
    for (const now of [FIVE, 2 * FIVE]) {
      setClock(now);
      await service.pollReadiness();
    }
    assert.deepEqual((await spooled(root)).map(event => event.session), [live.name, live.name]);
  });
});

test('sessionList reports transcript progress but not spinner redraws', async () => {
  await withClock(async setClock => {
    const e = await makeService();
    const file = path.join(e.root, 'transcript');
    await fs.writeFile(file, 'first');
    await fs.utimes(file, 1, 1);
    const s = e.add({ source_transcript: file });
    e.service.liveTmux = () => new Set([s.name]);
    setClock(10000); await e.service.sampleActivity(s);
    assert.equal(e.service.sessionList()[0].progress_at, 1000);
    e.panes[s.name] = idle + '\nworking 1';
    setClock(20000); await e.service.sampleActivity(s);
    assert.equal(e.service.sessionList()[0].progress_at, 1000);
    await fs.appendFile(file, ' second');
    setClock(30000); await e.service.sampleActivity(s);
    assert.equal(e.service.sessionList()[0].progress_at, 30000);
    await fs.unlink(file);
    setClock(40000); await e.service.sampleActivity(s);
    assert.equal('progress_at' in e.service.sessionList()[0], false);
    await fs.writeFile(file, 'new');
    await fs.utimes(file, 60, 60);
    setClock(50000); await e.service.sampleActivity(s);
    assert.equal(e.service.sessionList()[0].progress_at, 50000);
    delete e.panes[s.name];
    setClock(60000); await e.service.sampleActivity(s);
    assert.equal('progress_at' in e.service.sessionList()[0], false);
    e.panes[s.name] = idle;
    setClock(70000); await e.service.sampleActivity(s);
    assert.equal(e.service.sessionList()[0].progress_at, 60000);
  });
});

async function withInputActivity(fn, tmuxScript = '#!/bin/sh\nexit 0\n') {
  const bin = await makeTemp('activity-fake-tmux-');
  await fs.writeFile(path.join(bin, 'tmux'), tmuxScript, { mode: 0o755 });
  const previousPath = process.env.PATH;
  process.env.PATH = `${bin}${path.delimiter}${previousPath}`;
  try {
    await withClock(async setClock => {
      const scheduled = [];
      const e = await makeService({ activitySettleMs: 100, activitySchedule: fn => scheduled.push(fn) });
      delete e.service.tmux;
      const s = e.add();
      await e.service.sampleActivity(s);
      await fn({ ...e, s, setClock, settle: () => scheduled.splice(0).forEach(fn => fn()) });
    });
  } finally { process.env.PATH = previousPath; }
}

test('terminal roster records activity at first sight and on screen, run and transcript activity', async () => {
  await withClock(async setClock => {
    const e = await makeService();
    const file = path.join(e.root, 'transcript');
    await fs.writeFile(file, 'first');
    const s = e.add({ source_transcript: file });
    const activity = () => e.service.sessionList()[0].activity_at;
    assert.equal(activity(), undefined);
    setClock(1000); await e.service.sampleActivity(s);
    assert.equal(activity(), 1000);
    e.panes[s.name] = idle + 'agent output';
    setClock(11000); await e.service.sampleActivity(s);
    assert.equal(activity(), 11000);
    setClock(21000); await fs.appendFile(file, 'more'); await e.service.sampleActivity(s);
    assert.equal(activity(), 21000);
    e.panes[s.name] = working;
    setClock(31000); await e.service.sampleActivity(s);
    setClock(41000); await e.service.sampleActivity(s);
    assert.equal(activity(), 41000);
  });
});

for (const withOutput of [false, true]) {
  test(`Enter redraws every five seconds preserve activity evidence ${withOutput ? 'with' : 'without'} agent output`, async () => {
    await withInputActivity(async ({ service, panes, s, setClock, settle }) => {
      const activity = () => service.sessionList()[0].activity_at;
      assert.equal(activity(), 0);
      let output = '';
      for (let i = 1; i <= 8; i++) {
        const now = i * 5000;
        setClock(now);
        assert.ok(service.tmux(['send-keys', '-t', s.name, 'Enter']).ok);
        panes[s.name] = `› redraw ${'x'.repeat(i)}\n${output}`;
        // On every other retry the periodic capture arrives before the redraw settles.
        if (i % 2 === 0) await service.sampleActivity(s);
        setClock(now + 100); settle();
        if (withOutput && i === 3) {
          setClock(now + 1000);
          output = '\nagent output';
          panes[s.name] += output;
        }
        assert.equal(activity(), withOutput && i >= 4 ? 20000 : 0);
      }
    });
  });
}

test('a person pressing a raw key moves terminal roster activity without a redraw', async () => {
  await withInputActivity(async ({ service, s, setClock }) => {
    assert.equal(service.sessionList()[0].activity_at, 0);
    setClock(5000); await service.rawKeys(s.name, 'x');
    assert.equal(service.sessionList()[0].activity_at, 5000);
  });
});

test('failed pane and known transcript reads remove activity and restart the terminal window', async () => {
  await withClock(async setClock => {
    const e = await makeService();
    const file = path.join(e.root, 'transcript');
    await fs.writeFile(file, 'first');
    const s = e.add({ source_transcript: file });
    const activity = () => e.service.sessionList()[0].activity_at;
    await e.service.sampleActivity(s);
    assert.equal(activity(), 0);
    delete e.panes[s.name];
    setClock(10000); await e.service.sampleActivity(s);
    assert.equal(activity(), undefined);
    e.panes[s.name] = idle;
    setClock(20000); await e.service.sampleActivity(s);
    assert.equal(activity(), 20000);
    await fs.unlink(file);
    setClock(30000); await e.service.sampleActivity(s);
    assert.equal(activity(), undefined);
    await fs.writeFile(file, 'first');
    setClock(40000); await e.service.sampleActivity(s);
    assert.equal(activity(), 40000);
  });
});

test('terminal activity expires after 30 seconds and service restart opens a fresh window', async () => {
  await withClock(async setClock => {
    const e = await makeService(); const s = e.add();
    const activity = () => e.service.sessionList()[0].activity_at;
    await e.service.sampleActivity(s);
    setClock(30000); assert.equal(activity(), 0);
    setClock(30001); assert.equal(activity(), undefined);
    const restarted = await makeService(); const same = restarted.add({ ...s });
    assert.equal(restarted.service.sessionList()[0].activity_at, undefined);
    await restarted.service.sampleActivity(same);
    assert.equal(restarted.service.sessionList()[0].activity_at, 30001);
  });
});

test('monitor keeps terminal evidence fresh during a locked submission and compaction', { timeout: 2000 }, async ({ signal }) => {
  await withClock(async setClock => {
    const e = await makeService(); const s = e.add();
    const activity = () => e.service.sessionList()[0].activity_at;
    await e.service.pollReadiness();
    assert.equal(activity(), 0);
    let release;
    try {
      const held = new Promise(resolve => { release = resolve; });
      let markEntered;
      const entered = new Promise(resolve => { markEntered = resolve; });
      signal.addEventListener('abort', release, { once: true });
      const submission = e.service.withSessionLock(s.name, async () => {
        e.service.submitting.add(s.name);
        markEntered();
        await held;
        e.service.submitting.delete(s.name);
      });
      await entered;
      assert.equal(e.service.submitting.has(s.name), true);
      // An earlier part of this monitor pass needs the same lock.
      e.service.sampleMessageStarts = () => e.service.withSessionLock(s.name, async () => {});
      setClock(FIVE);
      e.panes[s.name] = idle + 'agent output';
      const firstPass = e.service.pollReadiness();
      for (const now of [FIVE + 10000, FIVE + 30000, FIVE + 40000]) {
        setClock(now);
        await e.service.pollReadiness();
        assert.ok(Number.isSafeInteger(activity()));
      }
      assert.deepEqual(await spooled(e.root), []);
      release(); await submission; await firstPass;
    } finally { release?.(); }
    s.compacting = { started_at: FIVE + 40000 };
    setClock(FIVE + 80000);
    e.panes[s.name] = idle + 'compacting output';
    await e.service.pollReadiness();
    assert.equal(activity(), FIVE + 80000);
    setClock(2 * FIVE); await e.service.pollReadiness();
    assert.equal(activity(), FIVE + 80000);
    assert.deepEqual(await spooled(e.root), []);
  });
});

test('terminal activity reads the Kimi transcript without binding the live session', async () => {
  await withClock(async setClock => {
    const e = await makeService();
    const s = e.add({ cli: 'kimi', account_dir: e.root, created_at: new Date(0).toISOString() }, '│ >\ncontext: 0%');
    const file = path.join(e.root, 'sessions', 'workspace', 'conversation', 'agents', 'main', 'wire.jsonl');
    await fs.mkdir(path.dirname(file), { recursive: true });
    const rows = [
      { type: 'metadata', protocol_version: '1.5' },
      { type: 'turn.prompt', origin: { kind: 'user' }, input: `[wc:role] Role: worker\nSession: ${s.name}` },
    ];
    await fs.writeFile(file, rows.map(row => JSON.stringify(row) + '\n').join(''));
    setClock(1000);
    await e.service.sampleActivity(s);
    assert.equal(e.service.sessionList()[0].progress_at, 1000);
    assert.equal(s.source_transcript, undefined);
    assert.equal(s.kimi_session_id, undefined);
    assert.equal(s.kimi_log_id, undefined);
    assert.equal(await e.service.bindTranscript(s), file);
    assert.equal(s.source_transcript, file);
  });
});

test('a browser Typing batch moves roster activity while machine paste and Enter redraws do not', async () => {
  const http = require('node:http');
  const tmuxScript = [
    '#!/bin/sh',
    'if [ "$1" = display-message ]; then printf "wc-t-worker\t123\t@1\t%%2\t0\n"; fi',
    'if [ "$1" = load-buffer ]; then cat >/dev/null; fi',
    'exit 0',
  ].join('\n');
  await withInputActivity(async ({ service, panes, s, setClock, settle }) => {
    s.session_instance = 'typing-fixture';
    service.secret = async () => 'machine-fixture';
    const server = http.createServer((req, res) => service.handle(req, res));
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const url = `http://127.0.0.1:${server.address().port}/v1/sessions/${s.name}/typing`;
      const post = async body => {
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'machine-fixture' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(5000),
        });
        const result = await response.json();
        assert.equal(response.status, 200, JSON.stringify(result));
        return result.typing;
      };
      const activity = () => service.sessionList()[0].activity_at;
      const scope = { ...service.typing.metadata(s), view: 'browser', generation: 'first' };
      const acquired = await post({ ...scope, op: 'acquire' });
      assert.equal(acquired.state, 'owned');
      assert.equal(activity(), 0);
      const lease = { ...scope, revision: acquired.revision };
      setClock(5000);
      await post({ ...lease, op: 'batch', seq: 1, entries: [{ text: 'typed from browser' }] });
      assert.equal(activity(), 5000);
      panes[s.name] = '› typed from browser\n';
      setClock(5100); settle();
      await post({ ...lease, op: 'release' });

      setClock(10000);
      assert.ok(service.tmux(['load-buffer', '-b', 'fixture', '-'], { input: 'machine text' }).ok);
      assert.ok(service.tmux(['paste-buffer', '-p', '-d', '-b', 'fixture', '-t', s.name]).ok);
      panes[s.name] = '› machine text\n';
      await service.sampleActivity(s);
      setClock(10100); settle();
      assert.equal(activity(), 5000);

      setClock(15000);
      assert.ok(service.tmux(['send-keys', '-t', s.name, 'Enter']).ok);
      panes[s.name] = '› machine text redrawn\n';
      setClock(15100); settle();
      setClock(20000); await service.sampleActivity(s);
      assert.equal(activity(), 5000);
    } finally {
      await new Promise(resolve => server.close(resolve));
    }
  }, tmuxScript);
});
