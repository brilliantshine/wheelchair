'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { threadDetails } = require('../app/problem-report.js');

test('1: thread details allowlist excludes private fields', () => {
  const privateValue = 'privatefixturevalue';
  const thread = { id: 'abc123abc123', stub: false, archived: true, verification: 'quick', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-02T00:00:00.000Z', project: privateValue, title: privateValue, context: privateValue, branch: privateValue, cards: [{ kind: 'question', created_at: '2026-01-01T00:00:00.000Z', answered: true, title: privateValue, text: privateValue }], sessions: [{ name: 'wc-abc123abc123-lead', role: 'lead', provider: 'gpt', model: 'gpt-6', effort: 'high', transport: 'native', status: 'stopped', live: false, ready: false, turn_ended: true, created_at: '2026-01-01T00:00:00.000Z', ended_at: '2026-01-02T00:00:00.000Z', queue: [{ text: privateValue }], account: privateValue, brief: privateValue, error: privateValue }] };
  const result = threadDetails(thread);
  assert.doesNotMatch(result, new RegExp(privateValue));
  for (const label of ['id:', 'stub:', 'archived:', 'repository:', 'created:', 'updated:', 'verification:', 'status:', 'name:', 'role:', 'provider:', 'model:', 'effort:', 'transport:', 'live:', 'ready:', 'turn_ended:', 'ended:', 'queue length:', 'delivery state:', 'kind:', 'answered:']) assert.ok(result.includes(label), label);
});

test('2: app details count shown statuses and compare machine versions', () => {
  const { appDetails } = require('../app/problem-report.js');
  const result = appDetails([{ status: { key: 'building' } }, { status: { key: 'building' } }, { status: { key: 'done' } }], [{ number: 1, status: { version: 'abcdef1', codex: { version: '1.2.3' } } }, { number: 2, status: { version: 'abcdef2', claude: { version: '2.3.4' } } }], 'abcdef1');
  for (const expected of ['building: 2', 'done: 1', 'machine 1 (hub)', 'machine 2', 'abcdef1', 'abcdef2', 'matches app: true', 'matches app: false', '1.2.3', '2.3.4']) assert.ok(result.includes(expected), expected);
});

function fakeHub() {
  const machines = { alpha: { name: 'alpha', host: 'fake-one', secret: 'hub-secret-fixture' }, beta: { name: 'beta', host: 'fake-two', secret: 'other-secret-fixture' } };
  return { codeVersion: 'abcdef1', state: { machines: async () => machines, resolveMachine: async (m, name) => name === 'hub' ? m.alpha : m[name], settings: async () => ({ user_name: 'Example Person', accounts: [] }), projects: async () => [] }, client: { secret: async m => m.secret } };
}
const good = (texts, known = {}) => ({ status: 200, body: { known, matches: texts.map(() => []) } });

test('9: ranges from machines overlap on UTF-8 bytes and all texts are sent whole', async () => {
  const { noteReport } = require('../app/problem-report.js');
  const input = 'é xyzabcdef';
  const seen = [];
  const requestMachine = async (name, payload) => {
    seen.push(payload.texts[0]);
    const range = name === 'hub' ? [3, 9] : [6, 12];
    return { status: 200, body: { known: {}, matches: [[range]] } };
  };
  const result = await noteReport(fakeHub(), { note: input }, { hubTokens: ['fixture-token'], requestMachine });
  assert.deepEqual(seen, [input, input]);
  assert.equal(result.text, 'é [filtered secret]');
  assert.deepEqual(result.unchecked, []);
});

test('10: malformed and short matches are unchecked', async () => {
  const { filterTexts } = require('../app/problem-report.js');
  const result = await filterTexts(fakeHub(), ['one', 'two'], {}, { hubTokens: ['fixture-token'], requestMachine: async name => ({ status: 200, body: { matches: name === 'hub' ? [[]] : [[[-1, 2]], []] } }) });
  assert.deepEqual(result.unchecked, [1, 2]);
});

test('13: oversized text is replaced before batching', async () => {
  const { filterTexts } = require('../app/problem-report.js');
  const batches = [];
  const input = Array.from({ length: 10 }, () => 'x'.repeat(240000));
  input.push('x'.repeat(262145));
  const result = await filterTexts(fakeHub(), input, {}, { hubTokens: ['fixture-token'], requestMachine: async (name, payload) => { if (name === 'hub') batches.push(payload.texts); return good(payload.texts); } });
  assert.equal(result.texts.at(-1), '[too long, left out]');
  assert.equal(batches.length, 2);
  assert.ok(batches.every(batch => batch.reduce((n, t) => n + Buffer.byteLength(t), 0) <= 2 * 1024 * 1024));
});

test('16: unreadable known values fail closed', async () => {
  const { noteReport } = require('../app/problem-report.js');
  const hub = fakeHub(); hub.state.settings = async () => { throw Error('privatefixturevalue'); };
  await assert.rejects(noteReport(hub, { note: 'privatefixturevalue' }, { hubTokens: ['fixture-token'] }), error => error.message === 'Could not read report filter values');
});

test('17 and 18: machine known values persist and note retry bypasses failure skip', async () => {
  const { noteReport } = require('../app/problem-report.js');
  const hub = fakeHub(); let now = 100000, fail = false, calls = [];
  const requestMachine = async (name, payload) => { calls.push(name); if (name === 'beta' && fail) throw Error('offline'); return good(payload.texts, name === 'beta' ? { username: 'fixtureperson' } : {}); };
  const options = { hubTokens: ['fixture-token'], requestMachine, now: () => now };
  await noteReport(hub, { note: 'fixtureperson' }, options);
  fail = true;
  const offline = await noteReport(hub, { note: 'fixtureperson', retry: true }, options);
  assert.equal(offline.text, '[filtered name]'); assert.deepEqual(offline.unchecked, [2]);
  calls = []; now += 1;
  await noteReport(hub, { note: 'test' }, options); assert.deepEqual(calls, ['hub']);
  calls = []; await noteReport(hub, { note: 'test', retry: true }, options); assert.deepEqual(calls, ['hub', 'beta']);
});

test('5: trickling response exceeds the wall clock limit', async t => {
  const http = require('node:http');
  const { filterTexts } = require('../app/problem-report.js');
  const server = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{'); const timer = setInterval(() => res.write(' '), 4); res.on('close', () => clearInterval(timer)); }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const hub = fakeHub();
  hub.client.url = () => `http://127.0.0.1:${server.address().port}/v1/report-logs`;
  const result = await filterTexts(hub, ['fixture'], {}, { hubTokens: ['fixture-token'], timeout: 40 });
  assert.deepEqual(result.unchecked, [1, 2]);
});

test('6 and 7: a 404, local error and 503 all leave keys unchecked', async () => {
  const { noteReport } = require('../app/problem-report.js');
  for (const failure of [{ status: 404, body: {} }, { status: 503, body: {} }, null]) {
    const result = await noteReport(fakeHub(), { note: 'fixture', retry: true }, { hubTokens: ['fixture-token'], requestMachine: async (name, payload) => { if (name === 'hub') { if (!failure) throw Error('unknown machine'); return failure; } return good(payload.texts); } });
    assert.deepEqual(result.unchecked, [1]);
  }
});

test('18: skipped notes do not extend the failure interval', async () => {
  const { noteReport } = require('../app/problem-report.js'); const hub = fakeHub(); let now = 100000, calls = [];
  const options = { hubTokens: ['fixture-token'], now: () => now, requestMachine: async (name, payload) => { calls.push(name); if (name === 'beta') throw Error('offline'); return good(payload.texts); } };
  await noteReport(hub, { note: 'test' }, options);
  now += 59000; await noteReport(hub, { note: 'test' }, options);
  calls = []; now += 1001; await noteReport(hub, { note: 'test' }, options);
  assert.deepEqual(calls, ['hub', 'beta']);
});


test('hub tokens are required and all are filtered', async () => {
  const { noteReport } = require('../app/problem-report.js');
  for (const hubTokens of [undefined, [], [''], ['fixture-token', null]]) {
    await assert.rejects(noteReport(fakeHub(), { note: 'fixture-token' }, { hubTokens }), /Could not read report filter values/);
  }
  const result = await noteReport(fakeHub(), { note: 'fixture-token other-token', retry: true }, { hubTokens: ['fixture-token', 'other-token'], requestMachine: async (_, payload) => good(payload.texts) });
  assert.equal(result.text, '[filtered secret] [filtered secret]');
});
