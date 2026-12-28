'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { splitFollowTrailer } = require('../../connectors/hub-common.js');
const sessions = require('../app/sessions.js');
const settings = require('../app/settings.js');

function fixture(call) {
  const target = { name: 'wc-test-lead', role: 'lead', provider: 'gemini', live: true, ready: true, turn_ended: false, queue: [] };
  const thread = { id: 'test', machine: 'machine', sessions: [target], cards: [], queues: {}, sent: [] };
  const wrappedCall = async (machine, path, method, body, timeout) => {
    if (method === 'GET' && /^\/v1\/sessions\/[^/]+\/message-start\/v1\/capability$/.test(path)) throw Object.assign(new Error('not found'), { status: 404 });
    if (method === 'GET' && /^\/v1\/lead-input\/[^/]+$/.test(path)) {
      throw Object.assign(new Error('not found'), { status: 404 });
    }
    return call(machine, path, method, body, timeout);
  };
  const hub = { thread: async () => thread, save: async () => {}, withThread: async (_, fn) => fn(), call: wrappedCall, appendSent: async () => {} };
  hub.quietGraceMs = 1;
  return { target, thread, hub };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('native Antigravity does not acquire a terminal compaction hold at the token limit', async t => {
  t.mock.method(settings, 'load', async () => ({ compaction_limits: { gemini: 100 }, style_version: 0 }));
  const calls = [];
  const f = fixture(async (_, route) => { calls.push(route); return {}; });
  Object.assign(f.target, { cli: 'agy', transport: 'native' });
  await sessions.event(f.hub, { thread_id: 'test', session: f.target.name, type: 'turn-ended', context_tokens: 100 });
  await tick();
  assert.equal(f.target.context_tokens, 100);
  assert.equal(f.target.turn_ended, true);
  assert.equal(f.target.compacting, undefined);
  assert.deepEqual(calls, []);
});

test('runtime compaction holds the queue until compact-ended and returns before machine response', async () => {
  const original = settings.load; settings.load = async () => ({ compaction_limits: { gemini: 100 }, style_version: 0 });
  let finish, called; const calls = [];
  const f = fixture(async (_, path, method, body) => { calls.push({ path, body }); if (path.endsWith('/compact')) { called = true; return new Promise(resolve => { finish = resolve; }); } return {}; });
  try {
    f.target.turn_ended = true;
    await sessions.enqueue(f.hub, f.thread, f.target.name, 'first input', 'user');
    assert.ok(f.target.legacy_completion_hold);
    assert.equal(splitFollowTrailer(calls.shift().body.text).text, 'first input');
    assert.deepEqual(await sessions.event(f.hub, { thread_id: 'test', session: f.target.name, type: 'turn-ended', context_tokens: 100, delivery_id: 'one' }), { ok: true });
    assert.equal(f.target.legacy_completion_hold, undefined);
    assert.equal(called, undefined); assert.equal(f.target.compacting, true);
    await sessions.enqueue(f.hub, f.thread, f.target.name, 'queued', 'user');
    await assert.rejects(sessions.sendNow(f.hub, f.thread, f.target.queue[0].at), { status: 409 });
    await tick(); assert.equal(called, true); assert.equal(calls.length, 1);
    finish({}); await tick(); await tick();
    assert.equal(f.target.last_compacted_turn_at, f.target.turn_ended_at);
    const quietAt = f.target.quiet_check_at;
    await sessions.event(f.hub, { thread_id: 'test', session: f.target.name, type: 'compact-ended', context_tokens: 12, delivery_id: 'two' });
    assert.equal(f.target.context_tokens, 12); assert.equal(f.target.compacting, false);
    assert.equal(f.target.quiet_check_at, quietAt); assert.equal(f.target.queue.length, 0);
    assert.equal(calls.filter(c => c.path.endsWith('/compact')).length, 1);
    assert.equal(splitFollowTrailer(calls.at(-1).body.text).text, 'queued');
  } finally { settings.load = original; }
});

test('failed compact releases queue without consuming turn guard', async () => {
  const original = settings.load; settings.load = async () => ({ compaction_limits: { gemini: 100 }, style_version: 0 });
  const f = fixture(async (_, path) => { if (path.endsWith('/compact')) throw Object.assign(new Error('session is not idle'), { status: 409 }); return {}; });
  try {
    await sessions.event(f.hub, { thread_id: 'test', session: f.target.name, type: 'turn-ended', context_tokens: 100 });
    await sessions.enqueue(f.hub, f.thread, f.target.name, 'queued', 'user');
    await tick(); await tick();
    assert.equal(f.target.compacting, false); assert.equal(f.target.last_compacted_turn_at, undefined); assert.equal(f.target.queue.length, 0);
  } finally { settings.load = original; }
});

test('submit compact conflict silently re-arms hold and expiry releases it', async () => {
  const f = fixture(async () => { throw Object.assign(new Error('session is compacting'), { status: 409 }); });
  f.target.role = 'worker'; f.target.turn_ended = true; f.target.queue.push({ text: 'queued', source: 'user' });
  assert.equal(await sessions.deliver(f.hub, f.thread, f.target), false);
  assert.equal(sessions.isCompacting(f.target), true); assert.equal(f.target.delivery_error, undefined); assert.equal(f.target.queue.length, 1);
  f.target.compacting_since = new Date(Date.now() - sessions.COMPACT_HOLD_TIMEOUT_MS - 1).toISOString();
  assert.equal(sessions.isCompacting(f.target), false); assert.equal(f.target.compacting_since, undefined);
});

test('launch payload carries saved compaction limits only for configured connectors', async () => {
  const { setup, close, api } = require('./helpers/app.js');
  const c = await setup();
  try {
    const providers = [['claude', 'claude', true], ['gpt', 'codex', true], ['gemini', 'agy', true], ['kimi', 'kimi', false]];
    for (const [provider, cli] of providers) {
      c.machine.status[cli] = { installed: true, logged_in: true };
      if (!c.machine.status.accounts.some(a => a.id === `default-${provider}`)) c.machine.status.accounts.push({ id: `default-${provider}`, cli, logged_in: true });
    }
    await require('node:fs/promises').writeFile(c.models, 'gemini.heavy = gemini-3.8-flash @medium\nkimi.heavy = kimi-k2.5\n');
    assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { compaction_limits: { gemini: null } } })).status, 200);
    for (const [provider, cli, expected] of providers) {
      const order = await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: [provider] } });
      assert.equal(order.status, 200);
      const result = await api(c, '/threads', { method: 'POST', body: { project: `/tmp/compact-${provider}`, cli } });
      assert.equal(result.status, 201, JSON.stringify(result.body));
      assert.equal(result.body.sessions[0].provider, provider, JSON.stringify(result.body.sessions[0]));
      const start = c.machine.calls.filter(call => call.path === '/v1/sessions').at(-1).body;
      assert.equal(Object.hasOwn(start, 'compaction_limit'), expected, provider);
      if (expected) assert.equal(start.compaction_limit, null);
    }
    assert.equal((await api(c, '/settings/preferences', { method: 'PUT', body: { compaction_limits: { gemini: 100000 } } })).status, 200);
    assert.equal((await api(c, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gemini'] } })).status, 200);
    assert.equal((await api(c, '/threads', { method: 'POST', body: { project: '/tmp/compact-gemini-saved', cli: 'agy' } })).status, 201);
    assert.equal(c.machine.calls.filter(call => call.path === '/v1/sessions').at(-1).body.compaction_limit, 100000);
  } finally { await close(c); }
});

test('same turn timestamp does not request compaction twice', async () => {
  const originalLoad = settings.load, RealDate = Date;
  settings.load = async () => ({ compaction_limits: { gemini: 100 }, style_version: 0 });
  global.Date = class extends RealDate { constructor(...args) { super(...(args.length ? args : ['2026-01-01T00:00:00.000Z'])); } static now() { return new RealDate('2026-01-01T00:00:00.000Z').getTime(); } };
  const calls = [];
  const f = fixture(async (_, path) => { calls.push(path); return {}; });
  f.target.last_compacted_turn_at = '2026-01-01T00:00:00.000Z';
  try {
    await sessions.event(f.hub, { thread_id: 'test', session: f.target.name, type: 'turn-ended', context_tokens: 100 });
    await tick(); assert.equal(f.target.compacting, undefined); assert.deepEqual(calls, []);
  } finally { settings.load = originalLoad; global.Date = RealDate; }
});

for (const sample of [
  { name: 'fresh idle count', cached: 12, idle: 100, immediate: true },
  { name: 'cached count', cached: 100, immediate: true },
  { name: 'late Stop count', cached: 12, immediate: false },
]) test(`runtime compaction runs once after the backstop with a ${sample.name}`, async () => {
  const original = settings.load;
  settings.load = async () => ({ compaction_limits: { gemini: 100 }, style_version: 0 });
  const calls = [];
  const f = fixture(async (_, route) => { calls.push(route); return {}; });
  const event = { thread_id: f.thread.id, session: f.target.name };
  const compactCount = () => calls.filter(route => route.endsWith('/compact')).length;
  f.target.context_tokens = sample.cached;
  try {
    await sessions.event(f.hub, { ...event, type: 'idle', idle_since: new Date().toISOString(), context_tokens: sample.idle });
    await tick();
    assert.equal(f.target.turn_end_reason, 'idle');
    assert.equal(f.target.context_tokens, sample.idle ?? sample.cached);
    assert.equal(compactCount(), Number(sample.immediate));
    const endedAt = f.target.turn_ended_at;
    if (sample.immediate) {
      assert.equal(f.target.last_compacted_turn_at, endedAt);
      await sessions.event(f.hub, { ...event, type: 'compact-ended', context_tokens: 12 });
    }
    await sessions.event(f.hub, { ...event, type: 'turn-ended', context_tokens: 100 });
    await tick();
    assert.equal(f.target.turn_ended_at, endedAt);
    assert.equal(f.target.last_compacted_turn_at, endedAt);
    assert.equal(compactCount(), 1);
  } finally { settings.load = original; }
});

async function terminalKey(f, key) {
  const { Readable } = require('node:stream');
  const request = Readable.from([Buffer.from(JSON.stringify({ keys: key }))]);
  request.method = 'POST';
  const response = { writeHead(status) { this.status = status; }, end(body) { this.body = JSON.parse(body); } };
  f.hub.threadBySession = async () => f.thread;
  f.hub.session = (_, name) => f.thread.sessions.find(session => session.name === name);
  await require('../app/routes.js').handle(f.hub, request, response, new URL(`http://localhost/wheelchair/api/sessions/${f.target.name}/keys`), false);
  assert.equal(response.status, 200);
  return response.body;
}

test('terminal Enter preserves ended turn during cancellation', async () => {
  const f = fixture(async () => ({ ok: true, compacting: true }));
  Object.assign(f.target, { turn_ended: true, compacting: true, compacting_since: new Date().toISOString() });
  assert.deepEqual(await terminalKey(f, 'Enter'), { ok: true, compacting: true });
  assert.equal(f.target.turn_ended, true);
});

test('terminal Enter during idle gate prevents queued delivery after compact fails', async () => {
  const original = settings.load; settings.load = async () => ({ compaction_limits: { gemini: 100 }, style_version: 0 });
  let failCompact; const calls = [];
  const f = fixture(async (_, path) => {
    calls.push(path);
    if (path.endsWith('/compact')) return new Promise((_, reject) => { failCompact = reject; });
    if (path.endsWith('/keys')) return { ok: true, compacting: false };
    return {};
  });
  try {
    await sessions.event(f.hub, { thread_id: 'test', session: f.target.name, type: 'turn-ended', context_tokens: 100 });
    await sessions.enqueue(f.hub, f.thread, f.target.name, 'queued', 'user');
    await tick();
    assert.ok(failCompact);
    assert.deepEqual(await terminalKey(f, 'C-m'), { ok: true, compacting: false });
    assert.equal(f.target.turn_ended, false);
    assert.ok(f.target.turn_started_at);
    failCompact(Object.assign(new Error('session is not idle'), { status: 409 }));
    await tick(); await tick();
    assert.equal(f.target.compacting, false);
    assert.equal(f.target.queue.length, 1);
    assert.equal(calls.some(path => path.endsWith('/submit')), false);
  } finally { settings.load = original; }
});

for (const prior of [false, true]) test(`compaction conflict ${prior ? 'preserves' : 'clears'} prior submit identity`, async () => {
  const original = settings.load; settings.load = async () => ({ style_version: 0 });
  try {
    let savedEntry;
    const f = fixture(async (_machine, _path, _method, body) => {
      assert.ok(savedEntry);
      assert.equal(savedEntry.submit_id, body.submit_id);
      assert.equal(savedEntry._lead_input.id, body.submit_id);
      assert.equal(savedEntry._lead_input.protocol, 'legacy');
      throw Object.assign(new Error('session is compacting'), { status: 409 });
    });
    f.hub.save = async () => { savedEntry = structuredClone(f.target.queue[0]); };
    f.target.turn_ended = true; f.target.queue.push({ id: 'id', at: 'time', text: 'queued', source: 'user', ...(prior ? { submit_id: 'prior' } : {}) });
    await sessions.deliver(f.hub, f.thread, f.target);
    assert.equal(f.target.compacting, true);
    assert.equal(f.target.queue[0].submit_id, prior ? 'prior' : undefined);
    assert.equal(f.target.queue[0]._lead_input?.id, prior ? 'prior' : undefined);
    if (prior) await assert.rejects(sessions.takeBack(f.hub, f.thread, { id: 'id' }), { status: 409 });
    else assert.deepEqual(await sessions.takeBack(f.hub, f.thread, { id: 'id' }), { taken_back: true, text: 'queued' });
  } finally { settings.load = original; }
});
