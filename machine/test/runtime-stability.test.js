'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { MachineService } = require('../service');
const { ArchiveConfirmed } = require('../lib/archive-confirmed');
const leadInput = require('../lib/lead-input');

test('a deferred initialize Stop only persists transitions and still notices a new turn', async () => {
  const receipt = { id: 'init', kind: 'initialize', disposition: 'pending', account: 'acct',
    session_instance: 'instance', pane_generation: 1, boundary: { was_unbound: true } };
  const session = { name: 'wc-t-lead', session_instance: 'instance', idle_start: true, status: 'ready',
    lead_input: { enrolled: true, receipts: { init: receipt }, active_turn_id: 'first' } };
  let writes = 0, checks = 0;
  const adapter = { leadInputTurn: () => ({ turn_state: 'ended' }) };
  const service = {
    pane: () => '', idleTurnGraceMs: 0, persistSessions: async () => { writes++; },
    hook: async (name, event) => {
      checks++;
      return leadInput.prepareCompletionForHook(service, session, event, adapter, { defaultAccount: () => 'acct' });
    },
  };
  const event = { source_id: 'event', turn_id: 'first', type: 'turn-ended' };
  const persist = service.persistSessions;
  service.persistSessions = async () => { throw new Error('disk full'); };
  await assert.rejects(service.hook(session.name, event), /disk full/);
  assert.equal(session.lead_input.pending_candidates.event, undefined);
  service.persistSessions = persist;
  await service.hook(session.name, event);
  assert.equal(writes, 1);
  const revisit = () => leadInput.revisitPendingCandidates(service, session, { adapter });
  await revisit();
  await revisit();
  const stable = writes;
  const entry = session.lead_input.pending_candidates.event;
  assert.equal(entry.stable_idle_turn_id, 'first');
  for (let i = 0; i < 20; i++) await revisit();
  assert.equal(writes, stable);
  assert.equal(checks, 24);
  session.lead_input.active_turn_id = 'second';
  await revisit();
  assert.equal(entry.stable_idle_turn_id, null);
  assert.equal(writes, stable + 1);
});

test('archive timer leaves drained attention records alone but retries pending or restarted work', async () => {
  const archive = new ArchiveConfirmed({ stateDir: '/unused' });
  const calls = [];
  archive.advance = async id => { calls.push(id); };
  const stopped = { revision: 1, released: true, stopped: true, legacy_drained: true, attention: [{ code: 'worktree_dirty' }], pending: [] };
  archive.records.set('dirty', stopped);
  archive.durable.set('dirty', { revision: 1 });
  archive.records.set('unsaved', { ...stopped });
  archive.records.set('pending', { ...stopped, pending: [{ code: 'transcript_copy' }] });
  archive.records.set('restarted', { ...stopped, stopped: false, legacy_drained: false });
  await archive.tick();
  assert.deepEqual(calls, ['unsaved', 'pending', 'restarted']);
});

test('non-lead pane loss requires a fresh positive listing and the same launch', async () => {
  const service = Object.create(MachineService.prototype);
  const worker = { name: 'wc-t-worker-1', role: 'worker', status: 'ready', session_instance: 'w1' };
  const verifier = { name: 'wc-t-verifier', role: 'verifier', status: 'ready', comparison_report: { slot: 1 } };
  const stopped = [];
  Object.assign(service, {
    sessions: { [worker.name]: worker, [verifier.name]: verifier }, withSessionLock: async (_, fn) => fn(), withHookLock: async (_, fn) => fn(),
    finalizeConfirmedStop: async s => { stopped.push(s); s.status = 'stopped'; },
    log: err => { throw err; },
  });
  for (const live of [null, new Set([worker.name])]) {
    service.liveTmux = () => live;
    await service.reconcileLostWorkers(new Set());
  }
  service.liveTmux = () => new Set();
  service.withSessionLock = async (_, fn) => {
    service.sessions[worker.name] = { ...worker, session_instance: 'w2' };
    await fn();
  };
  await service.reconcileLostWorkers(new Set());
  assert.deepEqual(stopped, []);
  service.withSessionLock = async (_, fn) => fn();
  await service.reconcileLostWorkers(new Set());
  await service.reconcileLostWorkers(new Set());
  assert.deepEqual(stopped.map(s => s.session_instance), ['w2']);
  assert.equal(verifier.status, 'ready');
});

test('implicit transcript evidence ends at the last complete line even across a large partial row', async () => {
  const file = path.join(await makeTemp('implicit-offset-'), 'rows');
  const service = Object.create(MachineService.prototype);
  for (const [data, offset] of [['', 0], ['no newline', 0], ['λ\n' + 'x'.repeat(150000), 3], ['one\ntwo\n', 8]]) {
    await fs.writeFile(file, data);
    const evidence = await service.buildImplicitSourceEvidence({ cli: 'codex', source_transcript: file }, null, {});
    assert.equal(evidence.transcript.complete_offset, offset);
  }
});

test('large Stop hooks retain launch and continuation evidence without prompt copies', () => {
  const adapter = require('../../connectors/agy/machine');
  const event = adapter.hookEvent({ hookEventName: 'Stop', continuationActive: false,
    conversationId: 'conv', transcriptPath: '/unused', lastUserInput: '[wc:role]' + 'x'.repeat(200000) });
  assert.equal(event.payload.continuationActive, false);
  assert.equal(event.role_input, true);
  assert(JSON.stringify(event).length < 512);
});

test('a slow periodic scan skips overlap and releases the guard on failure', async () => {
  const errors = [];
  const service = Object.assign(Object.create(MachineService.prototype), { log: error => errors.push(error) });
  let tick, calls = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  const saved = global.setInterval;
  try {
    global.setInterval = fn => { tick = fn; };
    service.periodic(async () => { if (++calls === 1) { await gate; throw new Error('slow'); } }, 10);
  } finally { global.setInterval = saved; }
  const first = tick();
  await tick();
  assert.equal(calls, 1);
  release();
  await first;
  await tick();
  assert.equal(calls, 2);
  assert.equal(errors[0].message, 'slow');
});

test('confirmed archive skips absent slices and still stops live or unverified orphans', async () => {
  const { ScreenManager } = require('../lib/screen');
  const manager = new ScreenManager({ stateDir: '/unused', log: () => {} });
  const slice = manager.prefix + '-thread.slice';
  for (const listing of [{ ok: true, stdout: '' }, { ok: true, stdout: slice }, { ok: false }]) {
    const calls = [];
    manager.ctl = async args => {
      calls.push(args[0]);
      assert.equal(args.at(-1), slice);
      return args[0] === 'list-units' ? listing : { ok: true };
    };
    await manager.stopArchivedThread('thread');
    assert.deepEqual(calls, listing.ok && !listing.stdout ? ['list-units'] : ['list-units', 'kill', 'stop']);
  }
});

test('initial readiness is durable before returning even when the hub cannot take the thread lock', { timeout: 5000 }, async () => {
  const service = new MachineService({ stateDir: await makeTemp('ready-') });
  let release, started;
  const held = new Promise(resolve => { release = resolve; });
  const draining = new Promise(resolve => { started = resolve; });
  service.drainSpool = async kind => { started(kind); await held; };
  const event = { type: 'ready', session: 'wc-t-worker', thread_id: 't' };
  try {
    const saved = await service.emitEvent(event, { defer: true });
    const pending = JSON.parse(await fs.readFile(saved.file, 'utf8'));
    assert.deepEqual(pending, { ...event, delivery_id: saved.payload.delivery_id });
    assert.equal(await draining, 'events');
  } finally { release(); }
});
