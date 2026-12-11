'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { ActivityTracker } = require('../lib/activity');
const codex = require('../../connectors/codex/machine');
const claude = require('../../connectors/claude/machine');
const pi = require('../../connectors/pi/machine');

const idle = '› Ask Codex to do anything\n';
const working = '› Ask Codex to do anything\n• Working (2s • esc to interrupt)\n';
function session() { return { name: 'wc-t-worker', cli: 'codex', pane_generation: 1 }; }

test('Codex stays idle across a ticking clock and repeats after five minutes', async () => {
  const t = new ActivityTracker({ sampleMs: 1, idleMs: 300000 }); const s = session();
  assert.equal(await t.sample(s, codex, idle + '12:00', 0), null);
  const first = await t.sample(s, codex, idle + '12:01', 300000);
  assert.equal(first.reason, null); assert.equal(first.idleSince, 0); t.commit(first);
  assert.equal(await t.sample(s, codex, idle + '12:02', 599999), null);
  assert.equal((await t.sample(s, codex, idle + '12:03', 600000)).reason, null);
});

test('working, growing log and actual input reset the quiet window', async () => {
  const dir = await makeTemp('idle-backstop-'); const file = path.join(dir, 'log'); await fs.writeFile(file, 'a');
  const t = new ActivityTracker({ sampleMs: 1, idleMs: 300000 }); const s = { ...session(), source_transcript: file };
  await t.sample(s, codex, idle, 0);
  assert.equal(await t.sample(s, codex, working, 300000), null);
  await fs.appendFile(file, 'b'); assert.equal(await t.sample(s, codex, idle, 400000), null);
  t.input(s.name, 600000); assert.equal(await t.sample(s, codex, idle, 700000), null);
  assert.equal((await t.sample(s, codex, idle, 900000)).reason, null);
});

test('blocked screens repeat their reason; Claude without run and Pi without observer are idle', async () => {
  const cases = [
    ['Do you trust the contents of this directory?', 'prompt'],
    ['› unfinished text\n', 'draft'],
    ['unrecognized screen', 'unknown'],
    [null, 'unknown'],
  ];
  for (const [pane, reason] of cases) {
    const t = new ActivityTracker({ sampleMs: 1, idleMs: 300000 }); const s = session();
    await t.sample(s, codex, pane, 0); const first = await t.sample(s, codex, pane, 300000);
    assert.equal(first.reason, reason); t.commit(first);
    assert.equal((await t.sample(s, codex, pane, 600000)).reason, reason);
  }
  const t = new ActivityTracker({ sampleMs: 1, idleMs: 300000 }); const s = session();
  const claudePane = '❯ \n? for shortcuts';
  assert.notEqual(claude.observeTerminalState(s, claudePane).run?.active, true);
  await t.sample(s, pi, 'anything', 0);
  assert.equal((await t.sample(s, pi, 'anything', 300000)).reason, null);
});

test('machine spools repeated idle with fresh delivery IDs and preserves turn end sequence', async () => {
  const { MachineService } = require('../service');
  const root = await makeTemp('idle-spool-');
  const service = new MachineService({ stateDir: root, activitySampleMs: 0, idleBackstopMs: 0 });
  const s = { ...session(), role: 'worker', status: 'ready', thread_id: 't', turn_active: true, turn_end_seq: 7 };
  service.sessions[s.name] = s; service.pane = () => idle;
  await service.sampleActivity(s); await service.sampleActivity(s);
  const dir = path.join(root, 'spool', 'events');
  const events = await Promise.all((await fs.readdir(dir)).map(async f => JSON.parse(await fs.readFile(path.join(dir, f)))));
  assert.equal(events.length, 2); assert.notEqual(events[0].delivery_id, events[1].delivery_id);
  assert.ok(events.every(e => e.type === 'idle' && e.thread_id === 't' && e.pane_generation === 1 && e.idle_since));
  assert.equal(s.turn_end_seq, 7); assert.equal(s.turn_active, false);
});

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
  const k = await write('kimi', [{ type: 'metadata', protocol_version: '1.5', min_protocol_version: '1.5' }, { type: 'turn.prompt', turnId: 1, agentId: 'main', origin: { kind: 'user' }, input: [{ type: 'text', text: 'hello' }] }]);
  const ks = { source_transcript: k.file, kimi_log_id: { dev: k.dev, ino: k.ino } };
  const kstate = { turn_id: '1', stable_idle_turn_id: '1', receipts: accepted('1'), boundary: { file: k.file, dev: k.dev, ino: k.ino, boundary_offset: 0 } };
  assert.equal((await kimi.leadInputCompletion(ks, { type: 'turn-ended', implicit: true, turn_id: '1' }, kstate, '')).disposition, 'terminal');
  const a = await write('agy', [{ type: 'USER_INPUT', content: 'hello', step_index: 1 }]);
  const as = { name: 'wc-agy', cli: 'agy', source_transcript: a.file, agy_conversation_id: 'conv' };
  const source = (provider, session, f) => ({ provider, session, provider_ids: provider === 'agy' ? { conversation_id: 'conv' } : {}, transcript: { path: f.file, dev: f.dev, ino: f.ino, complete_offset: f.size, last_user_offset: 0 } });
  const asid = 'agy:conv:0'; const ast = { turn_id: asid, stable_idle_turn_id: asid, receipts: accepted(asid) };
  assert.equal(agy.leadInputCompletion(as, { type: 'turn-ended', implicit: true, turn_id: asid, source_evidence: source('agy', as.name, a) }, ast, '').disposition, 'terminal');
  const cl = await write('claude', [{ type: 'user', uuid: 'u1', origin: { kind: 'human' }, message: { role: 'user', content: 'hello' } }]);
  const cls = { name: 'wc-claude', cli: 'claude', source_transcript: cl.file };
  const clst = { turn_id: 'u1', stable_idle_turn_id: 'u1', receipts: accepted('u1') };
  assert.equal((await claude.leadInputCompletion(cls, { type: 'turn-ended', implicit: true, turn_id: 'u1', source_evidence: source('claude', cls.name, cl) }, clst, '')).disposition, 'terminal');
});

test('accepted enrolled receipt is routed through implicit backstop while pending receipt is skipped', async () => {
  const { MachineService } = require('../service');
  const root = await makeTemp('idle-receipts-');
  const service = new MachineService({ stateDir: root, activitySampleMs: 0, idleBackstopMs: 0 });
  const s = { ...session(), role: 'lead', status: 'ready', thread_id: 't', lead_input: { enrolled: true, receipts: {
    a: { id: 'a', disposition: 'accepted', turn_id: 'turn' },
    b: { id: 'b', disposition: 'pending', turn_id: 'other' },
  }, pending_candidates: {}, prepared_completions: {}, retired_candidates: {} } };
  service.sessions[s.name] = s; service.pane = () => idle;
  service.prepareOfflineHooksForSession = async () => {};
  service.hook = async (name, event, opts) => { calls.push({ name, event, opts }); return { ok: true, event: { type: 'turn-ended', prepared: true } }; };
  const calls = [];
  await service.sampleActivity(s);
  assert.equal(calls.length, 1); assert.equal(calls[0].event.source_id, 'idle-backstop:a');
  assert.equal(calls[0].opts.stableIdleTurnId, 'turn'); assert.equal(calls[0].opts.lockHeld, true);
});

test('a late non-enrolled end is dropped once while a later turn works', async () => {
  const { MachineService } = require('../service');
  const root = await makeTemp('idle-late-'); const service = new MachineService({ stateDir: root });
  const s = { ...session(), role: 'worker', status: 'ready', thread_id: 't', idle_backstop: { at: Date.now(), submitted_since: true }, turn_end_seq: 0, turn_active: true };
  service.sessions[s.name] = s; service.pane = () => working; service.log = () => {};
  service.persistSessions = async () => {}; service.emitEvent = async () => {};
  assert.equal((await service.hook(s.name, { type: 'turn-ended' })).ignored, true);
  assert.equal(s.turn_end_seq, 0); assert.equal(s.idle_backstop, undefined);
  service.pane = () => idle;
  const end = await service.hook(s.name, { type: 'turn-ended' }, { spooled: true });
  assert.equal(end.event.type, 'turn-ended'); assert.equal(s.turn_end_seq, 1);
});

test('short idle completion suppresses the first periodic verdict for the same stretch', async () => {
  const t = new ActivityTracker({ sampleMs: 1, idleMs: 300000 }); const s = session();
  t.ended(s.name); await t.sample(s, codex, idle, 0);
  assert.equal(await t.sample(s, codex, idle, 300000), null);
  t.input(s.name, 300001); assert.equal((await t.sample(s, codex, idle, 600001)).reason, null);
});
