'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { baseReport } = require('../app/problem-report.js');

test('1: thread details allowlist excludes private fields', async () => {
  const privateValue = 'privatefixturevalue';
  const thread = { id: 'abc123abc123', stub: false, archived: true, verification: 'quick', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-02T00:00:00.000Z', project: privateValue, title: privateValue, context: privateValue, branch: privateValue, worktree: privateValue, origin_slug: privateValue, lead_name: privateValue, cards: [{ kind: 'question', created_at: '2026-01-01T00:00:00.000Z', answered: true, title: privateValue, text: privateValue, question: privateValue, summary: privateValue, body: privateValue }], sessions: [{ name: 'wc-abc123abc123-lead', role: 'lead', provider: 'gpt', model: 'gpt-6', effort: 'high', transport: 'native', status: 'stopped', live: false, ready: false, turn_ended: true, created_at: '2026-01-01T00:00:00.000Z', ended_at: '2026-01-02T00:00:00.000Z', queue: [{ text: privateValue }], account: privateValue, brief: privateValue, error: privateValue, message: privateValue, reason: privateValue, worktree: privateValue, _placement: { not_provider: privateValue } }] };
  const result = (await baseReport(fakeHub(), { thread }, baseOptions())).parts.details;
  assert.doesNotMatch(result, new RegExp(privateValue));
  assert.doesNotMatch(result, /_placement/);
  for (const label of ['id:', 'stub:', 'archived:', 'repository:', 'created:', 'updated:', 'verification:', 'status:', 'name:', 'role:', 'provider:', 'model:', 'effort:', 'transport:', 'live:', 'ready:', 'turn_ended:', 'ended:', 'queue length:', 'delivery state:', 'kind:', 'time:', 'answered:']) assert.ok(result.includes(label), label);
  for (const value of ['id: abc123abc123', 'stub: false', 'archived: true', 'repository: single', 'verification: quick', 'name: wc-abc123abc123-lead', 'role: lead', 'provider: gpt', 'model: gpt-6', 'effort: high', 'transport: native', 'status: stopped', 'live: false', 'ready: false', 'turn_ended: true', 'queue length: 1', 'kind: question', 'answered: true']) assert.ok(result.includes(value), value);
});

test('2: app details count shown statuses and compare machine versions', async () => {
  const options = baseOptions();
  options.listThreads = async () => [{ status: { key: 'building' } }, { status: { key: 'building' } }, { status: { key: 'done' } }, { archived: true, status: { key: 'done' } }, { show_in_threads: false, status: { key: 'done' } }];
  options.machineStatus = async name => ({ status: 200, body: name === 'hub' ? { version: 'abcdef1', codex: { version: '1.2.3' } } : { version: 'abcdef2', claude: { version: '2.3.4' } } });
  const result = (await baseReport(fakeHub(), {}, options)).parts.details;
  for (const expected of ['building: 2', 'done: 1', 'machine 1 (hub)', 'machine 2', 'abcdef1', 'abcdef2', 'matches app: true', 'matches app: false', '1.2.3', '2.3.4']) assert.ok(result.includes(expected), expected);
});

function fakeHub(extra = {}) {
  const machines = { ...extra, alpha: { name: 'alpha', host: 'fake-one', secret: 'hub-secret-fixture' }, beta: { name: 'beta', host: 'fake-two', secret: 'other-secret-fixture' } };
  return { codeVersion: 'abcdef1', state: { machines: async () => machines, resolveMachine: async (m, name) => name === 'hub' ? m.alpha : m[name], settings: async () => ({ user_name: 'Example Person', accounts: [] }), projects: async () => [] }, client: { secret: async m => m.secret } };
}
const good = (texts, known = {}) => ({ status: 200, body: { known, matches: texts.map(() => []) } });

function baseOptions() {
  return { hubTokens: ['fixture-token'], listThreads: async () => [], machineStatus: async () => ({ status: 200, body: { version: 'abcdef1' } }), requestMachine: async (_, payload) => payload.sources ? { status: 200, body: { known: {}, sources: Object.fromEntries(payload.sources.map(name => [name, { status: 'ok', timed: true, lines: [], dropped: 0 }])) } } : good(payload.texts) };
}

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
  await assert.rejects(noteReport(hub, { note: 'privatefixturevalue' }, { hubTokens: ['fixture-token'] }), error => error.message === 'Could not prepare report');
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

test('a host name is filtered without its domain too', async () => {
  const { noteReport } = require('../app/problem-report.js');
  const requestMachine = async (_name, payload) => good(payload.texts, { hostname: 'Fixture-MacBook.local' });
  const result = await noteReport(fakeHub(), { note: 'someone@Fixture-MacBook ~ % ls' }, { hubTokens: ['fixture-token'], requestMachine });
  assert.equal(result.text, 'someone@[filtered name] ~ % ls');
});

test('5: trickling response exceeds the wall clock limit', async t => {
  const http = require('node:http');
  const { filterTexts } = require('../app/problem-report.js');
  const server = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{\"matches\":['); const timer = setInterval(() => res.write(' '), 4); const finish = setTimeout(() => { clearInterval(timer); res.end('[]],\"known\":{}}'); }, 150); res.on('close', () => { clearInterval(timer); clearTimeout(finish); }); }); });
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
    await assert.rejects(noteReport(fakeHub(), { note: 'fixture-token' }, { hubTokens }), /Could not prepare report/);
  }
  const result = await noteReport(fakeHub(), { note: 'fixture-token other-token', retry: true }, { hubTokens: ['fixture-token', 'other-token'], requestMachine: async (_, payload) => good(payload.texts) });
  assert.equal(result.text, '[filtered secret] [filtered secret]');
});

test('3: app and thread scopes request the specified sources once per real machine', async () => {
  for (const thread of [null, { id: 'abc', machine: 'beta', sessions: [], cards: [] }]) {
    const hub = fakeHub({ gamma: { name: 'gamma', host: 'fake-three', secret: 'third-fixture' } });
    const calls = [], opts = baseOptions(), request = opts.requestMachine;
    opts.requestMachine = async (name, payload) => { calls.push({ name, payload }); return request(name, payload); };
    await baseReport(hub, { thread }, opts);
    const sourceCalls = calls.filter(c => c.payload.sources);
    const expected = thread ? { hub: ['viewer', 'machine'], beta: ['machine'] } : { hub: ['viewer', 'machine', 'update'], gamma: ['machine'], beta: ['machine'] };
    assert.deepEqual(Object.fromEntries(sourceCalls.map(c => [c.name, c.payload.sources])), expected);
    assert.deepEqual(new Set(calls.filter(c => c.payload.texts).map(c => c.name)), new Set(['hub', 'beta', 'gamma']));
  }
});

test('4, 6 and 7: missing log causes distinguish remote 404 from local errors and 503', async () => {
  for (const [failure, reason] of [[{ status: 404, body: {} }, 'outdated'], [{ status: 503, body: {} }, 'unreachable'], [null, 'unreachable']]) {
    const opts = baseOptions(), request = opts.requestMachine;
    opts.requestMachine = async (name, payload) => { if (name === 'beta' && payload.sources) { if (!failure) throw Object.assign(Error('unknown machine'), { status: 404 }); if (failure.status === 503) return { status: 503, body: { sources: Object.fromEntries(payload.sources.map(source => [source, { status: 'ok', timed: true, lines: [], dropped: 0 }])) } }; return failure; } return request(name, payload); };
    const result = await baseReport(fakeHub(), {}, opts);
    assert.deepEqual(result.missing, [{ reason }]); assert.deepEqual(result.unchecked, [2]);
    assert.match(result.parts.logs, reason === 'outdated' ? /needs a wheelchair update/ : /couldn't be reached/);
  }
});

test('8: slow log machine spends only its own budget; healthy machines check all texts', async () => {
  const hub = fakeHub({ gamma: { name: 'gamma', host: 'fake-three', secret: 'third-fixture' } });
  const calls = [], opts = baseOptions(), request = opts.requestMachine; opts.timeout = 35;
  opts.requestMachine = async (name, payload) => {
    calls.push({ name, payload });
    if (name === 'beta' && payload.sources) return new Promise(() => {});
    return request(name, payload);
  };
  const result = await baseReport(hub, {}, opts);
  assert.deepEqual(result.missing, [{ reason: 'unreachable' }]);
  assert.deepEqual(result.unchecked, [3]);
  assert.deepEqual(calls.filter(c => c.payload.texts).map(c => c.name).sort(), ['gamma', 'hub']);
  const healthy = calls.filter(c => c.payload.texts);
  assert.deepEqual(healthy[0].payload.texts, healthy[1].payload.texts);
});

test('9: both machines check log lines from another machine', async () => {
  const opts = baseOptions(), checked = [], request = opts.requestMachine;
  opts.requestMachine = async (name, payload) => {
    if (payload.sources) {
      const response = await request(name, payload);
      if (name === 'hub') response.body.sources.viewer.lines = ['é xyzabcdef'];
      return response;
    }
    checked.push({ name, texts: payload.texts });
    return { status: 200, body: { known: {}, matches: payload.texts.map(line => line === 'é xyzabcdef' ? [name === 'hub' ? [3, 9] : [6, 12]] : []) } };
  };
  const result = await baseReport(fakeHub(), {}, opts);
  assert.ok(checked.every(call => call.texts.includes('é xyzabcdef')));
  assert.match(result.parts.logs, /é \[filtered secret\]/);
});

test('10: machine that returns logs but fails text checking is unchecked', async () => {
  const opts = baseOptions(), request = opts.requestMachine;
  opts.requestMachine = async (name, payload) => name === 'beta' && payload.texts ? { status: 503, body: { matches: payload.texts.map(() => []), known: {} } } : request(name, payload);
  const result = await baseReport(fakeHub(), {}, opts);
  assert.deepEqual(result.missing, []); assert.deepEqual(result.unchecked, [2]);
});

test('18: base ignores recent failure skip', async () => {
  const hub = fakeHub(), opts = baseOptions(), request = opts.requestMachine, calls = [];
  opts.requestMachine = async (name, payload) => { calls.push({ name, payload }); if (name === 'beta' && payload.texts) return { status: 503, body: {} }; return request(name, payload); };
  await require('../app/problem-report.js').noteReport(hub, { note: 'fixture' }, opts);
  calls.length = 0;
  await baseReport(hub, {}, opts);
  assert.ok(calls.some(call => call.name === 'beta' && call.payload.texts));
});

test('20: browser errors and dropped count are included and filtered', async () => {
  const opts = baseOptions();
  const result = await baseReport(fakeHub(), { browserErrors: [{ at: '2026-01-01T00:00:00Z', page: '/wheelchair/app/test?token=secretfixture', message: 'failure other-token', stack: 'trace other-token' }], browserErrorsDropped: 2 }, { ...opts, hubTokens: ['fixture-token', 'other-token'] });
  assert.match(result.parts.browser_errors, /Browser errors/);
  assert.match(result.parts.browser_errors, /2 browser errors were left out/);
  assert.match(result.parts.browser_errors, /2026-01-01T00:00:00Z/);
  assert.match(result.parts.browser_errors, /failure \[filtered secret\]/);
  assert.match(result.parts.browser_errors, /trace \[filtered secret\]/);
  assert.match(result.parts.browser_errors, /\/wheelchair\/app\/test/);
  assert.doesNotMatch(result.parts.browser_errors, /other-token|secretfixture/);
});

test('log headings mark untimed sources and dropped lines as a minimum', async () => {
  const opts = baseOptions(), request = opts.requestMachine;
  opts.requestMachine = async (name, payload) => { const result = await request(name, payload); if (name === 'hub' && payload.sources) { result.body.sources.viewer.timed = false; result.body.sources.viewer.dropped = 1; } return result; };
  const result = await baseReport(fakeHub(), {}, opts);
  assert.match(result.parts.logs, /lines have no times and may be older than 24 hours/);
  assert.match(result.parts.logs, /At least 1 line was left out/);
});

test('known hub and machine values are removed and origin routes are retained', async () => {
  const hub = fakeHub();
  hub.state.settings = async () => ({ user_name: 'Example Person', accounts: [{ id: 'fixture-account', name: 'Fixtureaccount' }], saved_dirs: [{ path: '/example/Project Fixture' }], shared_tools_repo: 'Fixtureowner/repository' });
  const opts = baseOptions(), request = opts.requestMachine;
  opts.requestMachine = async (name, payload) => { const result = await request(name, payload); result.body.known = { home: '/invented/homefolder', username: 'fixtureuser', hostname: 'fixturehost', root: '/invented/installroot' }; return result; };
  const value = 'Example Person Fixtureaccount fixture-account Fixtureowner /example/Project Fixture/file /invented/homefolder/file fixtureuser fixturehost /invented/installroot/viewer/app/file.js https://sample.invalid/wheelchair/app/test?q=privatefixture';
  const result = await require('../app/problem-report.js').noteReport(hub, { note: value, origin: 'https://sample.invalid', retry: true }, opts);
  for (const privateValue of ['Example Person', 'Fixtureaccount', 'fixture-account', 'Fixtureowner', '/example/Project Fixture', '/invented/homefolder', 'fixtureuser', 'fixturehost', '/invented/installroot', 'privatefixture']) assert.ok(!result.text.includes(privateValue), privateValue);
  assert.match(result.text, /<wheelchair>\/viewer\/app\/file.js/);
  assert.match(result.text, /\/wheelchair\/app\/test/);
});

test('unreadable machine secret fails without exposing error or text', async () => {
  const hub = fakeHub(); hub.client.secret = async () => { throw Error('privatefixture'); };
  await assert.rejects(require('../app/problem-report.js').noteReport(hub, { note: 'privatefixture' }, baseOptions()), error => error.message === 'Could not prepare report');
});

test('registry aliases contact the real hub once with stable numbering', async () => {
  const hub = fakeHub({ alias: { name: 'alias', host: 'fake-one', secret: 'hub-secret-fixture' } });
  const calls = [], opts = baseOptions(), request = opts.requestMachine;
  opts.requestMachine = async (name, payload) => { calls.push({ name, payload }); return request(name, payload); };
  const result = await baseReport(hub, {}, opts);
  assert.equal(calls.filter(call => call.payload.sources && call.name === 'hub').length, 1);
  assert.equal(calls.filter(call => call.payload.sources).length, 2);
  assert.match(result.parts.logs, /machine 1 \(hub\)/);
  assert.match(result.parts.logs, /machine 2/);
});

test('remembered machine values survive a reply omitting known fields', async () => {
  const hub = fakeHub(), opts = baseOptions(); let first = true;
  opts.requestMachine = async (_, payload) => { const result = good(payload.texts, first ? { username: 'fixtureuser' } : { home: '/invented/otherhome' }); return result; };
  await require('../app/problem-report.js').noteReport(hub, { note: 'fixtureuser', retry: true }, opts);
  first = false;
  const result = await require('../app/problem-report.js').noteReport(hub, { note: 'fixtureuser', retry: true }, opts);
  assert.equal(result.text, '[filtered name]');
});

test('invalid byte boundaries are treated as malformed matches', async () => {
  const opts = baseOptions();
  opts.requestMachine = async (_, payload) => ({ status: 200, body: { known: {}, matches: payload.texts.map(() => [[1, 2]]) } });
  const result = await require('../app/problem-report.js').noteReport(fakeHub(), { note: 'é' }, opts);
  assert.deepEqual(result.unchecked, [1, 2]);
});

test('all registry secrets are read, including aliases for a machine', async () => {
  const hub = fakeHub({ alias: { name: 'alias', host: 'fake-one', secret: 'aliasfixturesecret' } });
  const result = await require('../app/problem-report.js').noteReport(hub, { note: 'aliasfixturesecret', retry: true }, baseOptions());
  assert.equal(result.text, '[filtered secret]');
  hub.client.secret = async machine => { if (machine.name === 'alias') throw Error('privatefixture'); return machine.secret; };
  await assert.rejects(require('../app/problem-report.js').noteReport(hub, { note: 'fixture' }, baseOptions()), /Could not prepare report/);
});

test('overlapping large requests survive delayed reading on the real transport', async t => {
  const http = require('node:http'); let active = 0, peak = 0; const received = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'GET') { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return; }
    active++; peak = Math.max(peak, active); req.pause();
    const timer = setTimeout(() => req.resume(), 20); let body = '';
    req.setEncoding('utf8'); req.on('data', chunk => { body += chunk; });
    req.on('end', () => { clearTimeout(timer); const parsed = JSON.parse(body); received.push(parsed.texts[0]); res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ matches: [[]], known: {} })); active--; });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const hub = fakeHub(); hub.client.url = () => `http://127.0.0.1:${server.address().port}/v1/report-logs`;
  const opts = { hubTokens: ['fixture-token'], timeout: 800 }, inputs = ['a'.repeat(90000), 'b'.repeat(90000)];
  const result = await Promise.all(inputs.map(note => require('../app/problem-report.js').noteReport(hub, { note, retry: true }, opts)));
  assert.deepEqual(result.map(x => x.unchecked), [[], []]);
  assert.equal(received.length, 4); assert.ok(peak >= 2);
  assert.equal(received.filter(value => value === inputs[0]).length, 2);
  assert.equal(received.filter(value => value === inputs[1]).length, 2);
});

test('generated_at is UTC and matches the filtered header', async () => {
  const result = await baseReport(fakeHub(), {}, { ...baseOptions(), now: () => Date.parse('2026-01-02T03:04:05Z') });
  assert.equal(result.generated_at, '2026-01-02T03:04:05.000Z');
  assert.ok(result.parts.header.includes(result.generated_at));
});

test('13: a long detail is replaced before it reaches machines', async () => {
  const calls = [], opts = baseOptions(), request = opts.requestMachine;
  opts.requestMachine = async (name, payload) => { if (payload.texts) calls.push(payload.texts); return request(name, payload); };
  const thread = { id: 'a'.repeat(262145), sessions: [], cards: [], machine: 'hub' };
  const result = await baseReport(fakeHub(), { thread }, opts);
  assert.equal(result.parts.details, '[too long, left out]');
  assert.ok(calls.every(texts => texts.includes('[too long, left out]') && texts.every(value => Buffer.byteLength(value) <= 262144)));
});

test('note preserves a machine commit supplied by status', async () => {
  const commit = 'abcdef0123456789abcdef0123456789abcdef01';
  const opts = baseOptions(); opts.machineStatus = async () => ({ status: 200, body: { version: commit } });
  const result = await require('../app/problem-report.js').noteReport(fakeHub(), { note: commit }, opts);
  assert.equal(result.text, commit);
});

test('note skip also avoids status requests to recently failed machines', async () => {
  const hub = fakeHub(), opts = baseOptions(); let statuses = [];
  opts.machineStatus = async name => { statuses.push(name); return { status: 200, body: {} }; };
  opts.requestMachine = async (name, payload) => { if (name === 'beta') throw Error('offline'); return good(payload.texts); };
  await require('../app/problem-report.js').noteReport(hub, { note: 'fixture', retry: true }, opts);
  statuses = [];
  await require('../app/problem-report.js').noteReport(hub, { note: 'fixture' }, opts);
  assert.deepEqual(statuses, ['hub']);
});

test('machine numbers remain stable when registry entries disappear and return', async () => {
  const hub = fakeHub({ gamma: { name: 'gamma', host: 'fake-three', secret: 'third-fixture' } });
  const all = await hub.state.machines(); let current = all;
  hub.state.machines = async () => current;
  const opts = baseOptions();
  opts.requestMachine = async (name, payload) => { if (name === 'beta') throw Error('offline'); return good(payload.texts); };
  const one = await require('../app/problem-report.js').noteReport(hub, { note: 'fixture', retry: true }, opts);
  current = { alpha: all.alpha, beta: all.beta };
  const two = await require('../app/problem-report.js').noteReport(hub, { note: 'fixture', retry: true }, opts);
  current = all;
  const three = await require('../app/problem-report.js').noteReport(hub, { note: 'fixture', retry: true }, opts);
  assert.deepEqual(one.unchecked, [3]); assert.deepEqual(two.unchecked, [3]); assert.deepEqual(three.unchecked, [3]);
});

test('T11: worktree paths do not hide thread identifiers', async () => {
  const hub = fakeHub(), id = 'abc123def456', project = '/invented/projects/fixtureproject', worktree = `/invented/worktrees/fixtureproject/wc/${id}`;
  const thread = { id, project, worktree, sessions: [{ name: `wc-${id}-lead` }], cards: [] };
  hub.allThreads = async () => [thread];
  const opts = baseOptions(), request = opts.requestMachine;
  opts.requestMachine = async (name, payload) => { const result = await request(name, payload); if (payload.sources && name === 'hub') result.body.sources.viewer.lines = [`wc-${id}-lead ${project} ${worktree}`]; return result; };
  const result = await baseReport(hub, { thread }, opts);
  assert.match(result.parts.details, new RegExp(`id: ${id}`)); assert.match(result.parts.details, new RegExp(`name: wc-${id}-lead`));
  assert.match(result.parts.logs, new RegExp(`wc-${id}-lead`)); assert.doesNotMatch(result.parts.logs, /fixtureproject|\/invented\/worktrees/);
});

test('T11: joined source removes multiline private key and keeps surrounding lines', async () => {
  const opts = baseOptions(), request = opts.requestMachine;
  const lines = ['before fixture', ['-----BEGIN', 'PRIVATE KEY-----'].join(' '), 'YWJjZA==', 'ZWZnaA==', ['-----END', 'PRIVATE KEY-----'].join(' '), 'after fixture'];
  opts.requestMachine = async (name, payload) => { const result = await request(name, payload); if (payload.sources && name === 'hub') result.body.sources.viewer.lines = lines; return result; };
  const result = await baseReport(fakeHub(), {}, opts);
  assert.match(result.parts.logs, /before fixture/); assert.match(result.parts.logs, /after fixture/); assert.doesNotMatch(result.parts.logs, /YWJjZA|ZWZnaA|PRIVATE KEY/);
});

test('T11: machine byte ranges apply independently before joining lines', async () => {
  const opts = baseOptions(), request = opts.requestMachine;
  opts.requestMachine = async (name, payload) => { if (payload.sources) { const r = await request(name, payload); if (name === 'hub') r.body.sources.viewer.lines = ['é secretone', 'é secrettwo']; return r; } return { status: 200, body: { matches: payload.texts.map(t => (name === 'hub' && t === 'é secretone') || (name === 'beta' && t === 'é secrettwo') ? [[3, 12]] : []), known: {} } }; };
  const result = await baseReport(fakeHub(), {}, opts); assert.match(result.parts.logs, /é \[filtered secret\]\né \[filtered secret\]/);
});

test('T11: joined source can exceed individual text limit', async () => {
  const opts = baseOptions(), request = opts.requestMachine, line = 'z'.repeat(140000);
  opts.requestMachine = async (name, payload) => { const r = await request(name, payload); if (payload.sources && name === 'hub') r.body.sources.viewer.lines = [line, line]; return r; };
  const result = await baseReport(fakeHub(), {}, opts); assert.ok(result.parts.logs.includes(`${line}\n${line}`));
});

test('T11: source filtering count does not grow with line count', async () => {
  const filter = require('../app/report-filter.js'), modulePath = require.resolve('../app/problem-report.js'), original = filter.filterText; let calls = 0;
  filter.filterText = (...args) => { calls++; return original(...args); }; delete require.cache[modulePath];
  try { const report = require(modulePath).baseReport, opts = baseOptions(), request = opts.requestMachine; let count = 1;
    opts.requestMachine = async (name, payload) => { const r = await request(name, payload); if (payload.sources && name === 'hub') r.body.sources.viewer.lines = Array(count).fill('fixture line'); return r; };
    await report(fakeHub(), {}, opts); const first = calls; calls = 0; count = 100; await report(fakeHub(), {}, opts); assert.equal(calls, first);
  } finally { filter.filterText = original; delete require.cache[modulePath]; }
});

test('T11: stored defaults and allowed words are shown', async () => {
  const thread = { id: 'fixtureid', sessions: [{ name: 'fixture-session', effort: 'max' }, { name: 'other-session', stub: 'wrong', live: null, ready: 4, turn_ended: 'yes', transport: null }], cards: [] };
  const details = (await baseReport(fakeHub(), { thread }, baseOptions())).parts.details;
  for (const value of ['stub: false', 'archived: false', 'effort: max', 'transport: tmux', 'live: false', 'ready: false', 'turn_ended: false', 'delivery state: none', 'transport: unknown', 'live: unknown', 'ready: unknown', 'turn_ended: unknown']) assert.ok(details.includes(value), value);
});

test('T11: unregistered thread machine produces unnumbered missing notice', async () => {
  const result = await baseReport(fakeHub(), { thread: { id: 'fixtureid', machine: 'missing-fixture', sessions: [], cards: [] } }, baseOptions());
  assert.deepEqual(result.missing, [{ reason: 'unreachable' }]); assert.deepEqual(result.unchecked, []); assert.match(result.parts.logs, /Machine log\nOne machine couldn't be reached/);
});

test('14 and 24: report route refuses invalid bodies and missing token without leaking text', async () => {
  const { Readable } = require('node:stream');
  const { handle } = require('../app/routes.js');
  const hub = fakeHub();
  hub.reportTokens = async () => [null];
  async function call(body) {
    const request = Readable.from([Buffer.from(JSON.stringify(body))]);
    request.method = 'POST'; request.headers = { origin: 'http://127.0.0.1:1234' };
    let status, result;
    const response = { writeHead(code) { status = code; }, end(data) { result = JSON.parse(data); } };
    await handle(hub, request, response, new URL('http://localhost/wheelchair/api/reports'));
    return { status, body: result };
  }
  for (const body of [{ part: 'note', note: 'a'.repeat(4001) }, { part: 'base', browser_errors: Array(31).fill({}), browser_errors_dropped: 0, client: {} }, { part: 'note', note: 'ok', retry: false }, { part: 'note', note: 'a'.repeat(262144) }]) {
    assert.equal((await call(body)).status, 400);
  }
  assert.equal((await call({ part: 'chat' })).status, 422);
  const failed = await call({ part: 'note', note: 'private fixture text' });
  assert.equal(failed.status, 500);
  assert.deepEqual(failed.body, { error: 'Could not prepare report' });
});

test('11 and 19: chat filters before cutting, reports incomplete and refuses an absent machine', async () => {
  const { chatReport } = require('../app/problem-report.js');
  const hub = fakeHub();
  const thread = { machine: 'beta' };
  const input = 'x'.repeat(3995) + 'fixture-secret-crossing';
  let messages = [{ at: '2026-01-01T00:00:00.000Z', who: 'user', text: input }];
  let incomplete = true, fail = false;
  const options = { hubTokens: ['fixture-secret-crossing'], recentMessages: async () => ({ messages, incomplete }), machineStatus: async () => null, requestMachine: async (name, payload) => { if (fail && name === 'beta') throw Error('offline'); return good(payload.texts); } };
  const result = await chatReport(hub, { thread }, options);
  assert.ok(result.text.startsWith("Some messages couldn't be read and are missing."));
  assert.ok(!result.text.includes('fixture-secret'));
  assert.ok(result.text.endsWith('[filt'));
  messages = []; incomplete = false;
  assert.equal((await chatReport(hub, { thread }, options)).text, '');
  fail = true;
  await assert.rejects(chatReport(hub, { thread }, options), error => error.status === 502);
});

test('12: size cut removes oldest whole lines and combines minimum counts', async () => {
  const options = baseOptions();
  options.requestMachine = async (_, payload) => payload.sources ? { status: 200, body: { known: {}, sources: Object.fromEntries(payload.sources.map(name => [name, { status: 'ok', timed: true, lines: Array.from({ length: 125 }, (_, i) => `${String(i).padStart(4, '0')} ${'z'.repeat(2000)}`), dropped: 3 }])) } } : good(payload.texts);
  const report = await baseReport(fakeHub(), {}, options);
  assert.ok(Object.values(report.parts).reduce((n, part) => n + Buffer.byteLength(part), 0) <= 1024 * 1024 - 64 * 1024);
  assert.match(report.parts.logs, /At least (?:[4-9]|[1-9][0-9]+) lines were left out/);
  assert.ok(!report.parts.logs.includes('0000 '));
  assert.ok(report.parts.logs.includes('0124 '));
});

test('15, 21, 22 and 23: real machine and server filter stored keys and rotating tokens', { timeout: 20000 }, async t => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { setupRealMachine } = require('./helpers/real-machine.js');
  const { api } = require('./helpers/app.js');
  const key = 'invented-saved-key-for-report';
  const ctx = await setupRealMachine({ beforeViewerStart: async ({ instance, root, state, project }) => {
    const thread = require('../app/threads.js').emptyThread({ project, machine: 'hub' });
    const transcript = path.join(root, 'transcript.jsonl');
    await fs.writeFile(transcript, JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { content: `chat surrounding ${key}` }, timestamp: '2026-01-01T00:00:00.000Z' }) + '\n');
    thread.sessions.push({ name: `wc-${thread.id}-lead`, role: 'lead', cli: 'claude', live: false, ended_at: '2026-01-01T00:00:01.000Z', transcript_path: transcript });
    await fs.mkdir(path.join(state, 'threads'), { recursive: true });
    await fs.writeFile(path.join(state, 'threads', `${thread.id}.json`), JSON.stringify(thread));
    const hidden = require('../app/threads.js').emptyThread({ project, machine: 'hub' });
    hidden._proposal = { parent: 'bbbbbbbbbbbb', proposal: 'fixture' };
    await fs.writeFile(path.join(state, 'threads', `${hidden.id}.json`), JSON.stringify(hidden));
    const assistant = require('../app/threads.js').emptyThread({ project, machine: 'hub' }); assistant.assistant = true;
    const projectLead = require('../app/threads.js').emptyThread({ project, machine: 'hub' }); projectLead.project_lead = true;
    for (const special of [assistant, projectLead]) await fs.writeFile(path.join(state, 'threads', `${special.id}.json`), JSON.stringify(special));
    await fs.writeFile(path.join(state, 'settings.json'), JSON.stringify({ assistant: 'on', project_leads: 'on' }));
    await require('../../machine/lib/project-keys.js').writeKeyStore(instance.stateDir, 'invented-project', { set: { EXAMPLE_KEY: key } });
    await fs.writeFile(path.join(root, 'bin', 'journalctl'), `#!/bin/sh\nprintf '%s\\n' '{"__REALTIME_TIMESTAMP":"1767225600000000","MESSAGE":"surrounding fixture log"}' '{"__REALTIME_TIMESTAMP":"1767225600000000","MESSAGE":"${key}"}'\n`, { mode: 0o755 });
    return { threadId: thread.id, hiddenId: hidden.id, specialIds: [assistant.id, projectLead.id] };
  } });
  t.after(() => ctx.close());
  let logged = '';
  ctx.server.child.stdout.on('data', chunk => { logged += chunk; });
  ctx.server.child.stderr.on('data', chunk => { logged += chunk; });
  const request = body => api(ctx, '/reports', { method: 'POST', body });
  for (const id of ctx.seeded.specialIds) {
    assert.equal((await request({ part: 'chat', thread: id })).status, 422);
    assert.equal((await request({ part: 'base', thread: id, browser_errors: [], browser_errors_dropped: 0, client: { user_agent: '', width: 100, height: 100 } })).status, 422);
  }
  const hiddenReport = await request({ part: 'chat', thread: ctx.seeded.hiddenId });
  const hiddenThread = await api(ctx, `/threads/${ctx.seeded.hiddenId}/chat`);
  assert.deepEqual(hiddenReport, hiddenThread);
  const missingReport = await request({ part: 'chat', thread: 'cccccccccccc' });
  const missingThread = await api(ctx, '/threads/cccccccccccc/chat');
  assert.deepEqual(missingReport, missingThread);
  const note = await request({ part: 'note', note: `around ${key}` });
  assert.equal(note.status, 200, JSON.stringify(note.body));
  assert.equal(note.body.text, 'around [filtered secret]');
  const base = async token => request({ part: 'base', browser_errors: [{ at: '', page: '', message: token, stack: '' }], browser_errors_dropped: 0, client: { user_agent: '', width: 100, height: 100 } });
  let response = await base(`a${ctx.server.token}a`);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.ok(response.body.parts.logs.includes('surrounding fixture log'));
  assert.ok(!JSON.stringify(response.body).includes(key));
  assert.ok(response.body.parts.browser_errors.split('\n').includes('[filtered secret]'));
  assert.ok(!JSON.stringify(response.body).includes(ctx.server.token));
  const chat = await request({ part: 'chat', thread: ctx.seeded.threadId });
  assert.equal(chat.status, 200, JSON.stringify(chat.body));
  assert.match(chat.body.text, /chat surrounding \[filtered secret\]/);
  const diskToken = 'a'.repeat(64);
  await fs.writeFile(path.join(ctx.server.root, '.token'), diskToken);
  response = await base(`a${ctx.server.token}a b${diskToken}b (${diskToken})`);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.ok(!JSON.stringify(response.body).includes(ctx.server.token));
  assert.ok(!JSON.stringify(response.body).includes(diskToken));
  const expected = '[filtered secret] [filtered secret] ([filtered secret])';
  assert.ok(response.body.parts.browser_errors.split('\n').includes(expected));
  const again = await request({ part: 'note', note: `a${ctx.server.token}a b${diskToken}b (${diskToken})` });
  assert.equal(again.status, 200); assert.equal(again.body.text, expected);
  const noAuth = await fetch(`${ctx.server.url}/api/reports`, { method: 'POST', headers: { origin: new URL(ctx.server.url).origin }, body: '{}' });
  assert.equal(noAuth.status, 401);
  const badOrigin = await fetch(`${ctx.server.url}/api/reports`, { method: 'POST', headers: { 'x-graph-token': ctx.server.token, origin: 'http://invalid.example' }, body: '{}' });
  assert.equal(badOrigin.status, 403);
  assert.ok(!logged.includes(key));
  assert.ok(!logged.includes(ctx.server.token));
  const files = await fs.readdir(ctx.state, { recursive: true, withFileTypes: true });
  for (const file of files.filter(file => file.isFile())) {
    const content = await fs.readFile(path.join(file.parentPath, file.name));
    assert.ok(!content.includes(key));
  }
});

const rangedKey = 'invented-key-id-77';
const rangedFields = [
  ['Authorization: ', ':TAILPASS'],
  ['Cookie: ', '=1; session=TAILPASS'],
  ['token=', '.TAILPASS'],
  ['password: ', 'TAILPASS'],
];
const rangedLines = rangedFields.flatMap(([prefix, tail]) => [
  prefix + rangedKey + tail,
  prefix + 'TAILPASS' + rangedKey + tail,
  prefix + tail + rangedKey,
]);
const redactedLines = rangedFields.flatMap(([prefix]) => Array(3).fill(prefix + '[filtered secret]'));

async function savedKeyReportOptions(t, reportLines) {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { makeTemp } = require('../../test-support/run-dir.js');
  const { reportLogs } = require('../../machine/lib/report-logs.js');
  const { writeKeyStore } = require('../../machine/lib/project-keys.js');
  const stateDir = await makeTemp('ranged-report-');
  t.after(() => fs.rm(stateDir, { recursive: true, force: true }));
  const hubDir = path.join(stateDir, 'hub');
  const peerDir = path.join(stateDir, 'peer');
  await fs.mkdir(hubDir);
  await fs.mkdir(peerDir);
  await writeKeyStore(hubDir, 'invented-project', { set: { EXAMPLE_KEY: rangedKey } });
  const lines = reportLines ?? ['測試 😀 kept before', ...rangedLines, `standalone ${rangedKey} kept after`];
  const peerLogs = path.join(peerDir, 'Library', 'Logs', 'wheelchair');
  await fs.mkdir(peerLogs, { recursive: true });
  await fs.writeFile(path.join(peerLogs, 'machine.log'), lines.join('\n') + '\n');
  return {
    ...baseOptions(),
    requestMachine: async (name, payload) => {
      const peer = name === 'beta';
      // The peer has the log lines but no saved key. The hub has the key.
      const body = await reportLogs(payload, {
        stateDir: peer ? peerDir : hubDir,
        platform: 'darwin',
        home: peer ? peerDir : hubDir,
        username: 'fixture-user',
        hostname: 'fixture.invalid',
      });
      return { status: 200, body };
    },
  };
}

test('R3.10 note combines saved ranges with full secret values', async t => {
  const { noteReport } = require('../app/problem-report.js');
  const result = await noteReport(fakeHub(), { note: rangedLines.join('\n') }, await savedKeyReportOptions(t));
  assert.deepEqual(result.unchecked, []);
  assert.equal(result.text, redactedLines.join('\n'));
});

test('R3.11 base shifts saved ranges across non-ASCII log lines', async t => {
  const result = await baseReport(fakeHub(), {}, await savedKeyReportOptions(t));
  assert.deepEqual(result.unchecked, []);
  assert.ok(result.parts.logs.includes(['測試 😀 kept before', ...redactedLines, 'standalone [filtered secret] kept after'].join('\n')));
  assert.doesNotMatch(result.parts.logs, /TAILPASS|invented-key-id-77/);
});

test('chat leaves code blocks out before the machines, the filter and the cut; a note keeps them', async () => {
  const { chatReport, noteReport } = require('../app/problem-report.js');
  const left = '[code block left out]', x = '\x60\x60\x60', long = 'Zq7 '.repeat(1500);
  const cases = [
    ['plain', `Run this:\n${x}js\nZq7\n\nZq7\n${x}\nkept`, `Run this:\n${left}\nkept`],
    ['tildes', `~~~ text\nZq7\n${x}\nZq7\n~~~~\nkept`, `${left}\nkept`],
    ['shorter run inside', `${x}${x}\n${x}\nZq7\n${x}\nZq7\n${x}${x}\nkept`, `${left}\nkept`],
    ['CRLF', `${x}\r\nZq7\r\n${x}\r\nkept`, `${left}\nkept`],
    ['quoted reply', `> Look:\n> ${x}\n> Zq7\n> ${x}\n> kept`, `> Look:\n> ${left}\n> kept`],
    ['quote mark inside', `${x}\nZq7\n> ${x}\nZq7\n${x}\nkept`, `${left}\nkept`],
    ['fence shown inside', `${x}\nZq7\n    ${x}\nZq7\n${x}\nkept`, `${left}\nkept`],
    ['list item', `1. ${x}\n   Zq7\n   ${x}\n2. kept`, `1. ${left}\n2. kept`],
    ['after a label', `Run: ${x}\nZq7\n${x}\nkept: ~~~\nZq7\n~~~\nkept`, `Run: ${left}\nkept: ${left}\nkept`],
    ['one line', `Run ${x}Zq7${x} and ${x}Zq7 \x60 Zq7${x} now`, `Run ${left} and ${left} now`],
    ['two blocks', `${x}\nZq7\n${x}\nkept\n${x}\nZq7\n${x}`, `${left}\nkept\n${left}`],
    ['never closed', `kept\n${x}\nZq7\n\nZq7`, `kept\n${left}`],
    ['text after the closing run', `kept\n${x}\nZq7\n${x} Zq7`, `kept\n${left}`],
    ['a very long run', `kept\n${x.repeat(40000)}\nZq7`, `kept\n${left}`],
    ['longer than the cut', `kept\n${x}\n${long}\n${x}\nkept`, `kept\n${left}\nkept`],
    ['no block', 'Run \x60npm test\x60, or \x60\x60npm run a\x60\x60~~~ fine', 'Run \x60npm test\x60, or \x60\x60npm run a\x60\x60~~~ fine'],
  ];
  const sent = [];
  const options = { hubTokens: ['fixture-hub-token'], recentMessages: async () => ({ messages: cases.map(([, text]) => ({ text, who: 'user', at: '2026-01-01T00:00:00.000Z' })) }),
    machineStatus: async () => null, requestMachine: async (name, payload) => { sent.push(...payload.texts); return good(payload.texts); } };
  const { text } = await chatReport(fakeHub(), { thread: { machine: 'hub' } }, options);
  const messages = text.split('2026-01-01T00:00:00.000Z You\n').slice(1).map(message => message.replace(/\n$/, ''));
  for (const [i, [name, , expected]] of cases.entries()) assert.equal(messages[i], expected, name);
  assert.ok(sent.length >= cases.length && sent.every(value => !value.includes('Zq7')));
  const note = `Run this:\n${x}\nZq7\n${x}\nkept`;
  assert.equal((await noteReport(fakeHub(), { note }, options)).text, note);
});

test('R3.12 chat combines saved ranges with full secret values', async t => {
  const { chatReport } = require('../app/problem-report.js');
  const options = await savedKeyReportOptions(t);
  options.recentMessages = async () => ({
    messages: rangedLines.map(text => ({ text, at: '2026-01-01T00:00:00.000Z', who: 'user' })),
  });
  const result = await chatReport(fakeHub(), { thread: { machine: 'hub' } }, options);
  assert.deepEqual(result.unchecked, []);
  assert.equal(result.text, redactedLines.map(line => '2026-01-01T00:00:00.000Z You\n' + line).join('\n'));
});

test('R4.5 base filters the printed command of a failing execFile', async t => {
  const { execFile } = require('node:child_process');
  const { inspect, promisify } = require('node:util');
  const aws = 'AKIA' + 'QWERTYUIOPASDFGH';
  const command = String.raw`fixture\n/opt/privclient/app/run.sh: not found\n10.2.3.4 refused\nfixture.invalid offline\n` + aws + ' bad';
  let printed;
  await assert.rejects(
    promisify(execFile)(process.execPath, ['-e', 'process.exitCode = 1', command], { timeout: 500 }),
    error => {
      assert.equal(error.code, 1);
      printed = inspect(error);
      return true;
    },
  );
  const cmdLine = printed.split('\n').find(line => line.includes('cmd:'));
  assert.ok(cmdLine.includes(String.raw`\\n/opt/privclient/`));
  const result = await baseReport(fakeHub(), {}, await savedKeyReportOptions(t, printed.split('\n')));
  assert.deepEqual(result.unchecked, []);
  const filtered = result.parts.logs.split('\n').find(line => line.includes('cmd:'));
  assert.match(filtered, /\[filtered path\]: not found.*\[filtered address\] refused.*\[filtered name\] offline.*\[filtered secret\] bad/);
  assert.doesNotMatch(result.parts.logs, /privclient|10\.2\.3\.4|fixture\.invalid|QWERTYUIOPASDFGH/);
});

test('R4.6 base, note and chat filter printed breaks and quoted headers', async t => {
  const { noteReport, chatReport } = require('../app/problem-report.js');
  const inputs = [
    String.raw`Error: {"error":"failed\n/opt/privclient/x.sh missing"}`,
    '`Authorization`: Basic aW52OlRBSUxQQVNT',
    '"Authorization": Basic aW52OlRBSUxQQVNT',
    '"Cookie": a=1; session=TAILPASS',
    '`Authorization`: Basic ' + rangedKey + ':TAILPASS',
  ];
  const expected = [
    String.raw`Error: {"error":"failed\n[filtered path] missing"}`,
    '`Authorization`: [filtered secret]',
    '"Authorization": [filtered secret]',
    '"Cookie": [filtered secret]',
    '`Authorization`: [filtered secret]',
  ];
  const hub = fakeHub();
  const options = await savedKeyReportOptions(t, []);
  options.recentMessages = async () => ({
    messages: inputs.map(text => ({ text, at: '2026-01-01T00:00:00Z', who: 'user' })),
  });
  const base = await baseReport(hub, {
    browserErrors: inputs.map(message => ({ message, at: '2026-01-01T00:00:00Z' })),
  }, options);
  const note = await noteReport(hub, { note: inputs.join('\n') }, options);
  const chat = await chatReport(hub, { thread: { machine: 'hub' } }, options);
  for (const [result, text] of [[base, base.parts.browser_errors], [note, note.text], [chat, chat.text]]) {
    assert.deepEqual(result.unchecked, []);
    assert.doesNotMatch(text, /privclient|aW52OlRBSUxQQVNT|TAILPASS|invented-key-id-77/);
    const lines = text.split('\n');
    assert.deepEqual(lines.filter(line => expected.includes(line)), expected);
  }
});

test('R5.5 base, note and chat filter IPv6 errors, written punctuation and shell defaults', async t => {
  const { createServer } = require('node:net');
  const { _exceptionWithHostPort } = require('node:util');
  const { constants } = require('node:os');
  const { noteReport, chatReport } = require('../app/problem-report.js');
  const address = '2001:db8:1:2:3:4:5:6';
  const port = 7374;
  const server = createServer();
  const error = await new Promise((resolve, reject) => {
    server.once('error', resolve);
    server.listen({ host: address, port, signal: AbortSignal.timeout(500) }, () => {
      server.close(failure => failure ? reject(failure) : resolve(null));
    });
    server.once('close', () => resolve(null));
  });
  const connection = error?.message.includes(address)
    ? error.message
    : _exceptionWithHostPort(-constants.errno.ENETUNREACH, 'connect', address, port, ':::0').message;
  assert.match(connection, /2001:db8:1:2:3:4:5:6:\d+/);
  const aws = 'AKIA' + 'QWERTYUIOPASDFGH';
  const inputs = [
    connection,
    String.raw`{"m":"to \u2018/opt/priv/x\u2019 \u201cfixture.invalid\u201d \u201810.2.3.4\u2019 \u201c` + aws + String.raw`\u201d"}`,
    String.raw`{"msg":"from \u003cfixture.invalid\u003e at \u003c/opt/priv/x\u003e"}`,
    'cd "${ROOT:-/opt/priv/app}"',
    '${ROOT:-~/priv/app}',
  ];
  const expected = [
    connection.replace(address, '[filtered address]'),
    String.raw`{"m":"to \u2018[filtered path]\u2019 \u201c[filtered name]\u201d \u2018[filtered address]\u2019 \u201c[filtered secret]\u201d"}`,
    String.raw`{"msg":"from \u003c[filtered name]\u003e at \u003c[filtered path]\u003e"}`,
    'cd "${ROOT:-[filtered path]}"',
    '${ROOT:-[filtered path]}',
  ];
  const hub = fakeHub();
  const options = await savedKeyReportOptions(t, inputs);
  options.recentMessages = async () => ({
    messages: inputs.map(text => ({ text, at: '2026-01-01T00:00:00Z', who: 'user' })),
  });
  const base = await baseReport(hub, {}, options);
  const note = await noteReport(hub, { note: inputs.join('\n') }, options);
  const chat = await chatReport(hub, { thread: { machine: 'hub' } }, options);
  for (const [result, text] of [[base, base.parts.logs], [note, note.text], [chat, chat.text]]) {
    assert.deepEqual(result.unchecked, []);
    assert.doesNotMatch(text, /2001:db8|\/priv\/|fixture\.invalid|10\.2\.3\.4|QWERTYUIOPASDFGH/);
    const lines = text.split('\n');
    assert.deepEqual(lines.filter(line => expected.includes(line)), expected);
  }
});


test('stall history prints named safe fields and rejects forged values', async () => {
  const thread = { id: 'abc123abc123', machine: 'hub', cards: [], sessions: [{ name: 'wc-abc123abc123-lead', role: 'lead' }], _stall_log: [
    { at: '2026-01-01T00:00:00Z', session: 'wc-abc123abc123-lead', reason: 'prompt', step: 1, outcome: 'cleared', cause: 'screen', message: 'private message fixture' },
    { at: '2026-01-02T00:00:00Z', session: 'forged session fixture', reason: 'forged reason fixture', step: 'forged step fixture', outcome: 'forged outcome fixture', cause: 'forged cause fixture' },
  ] };
  const result = (await baseReport(fakeHub(), { thread }, baseOptions())).parts.details;
  for (const value of ['Stall', 'time: 2026-01-01T00:00:00Z', 'session: wc-abc123abc123-lead', 'reason: prompt', 'step: 1', 'outcome: cleared', 'cause: screen', 'reason: unknown', 'outcome: unknown']) assert.ok(result.includes(value), value);
  assert.doesNotMatch(result, /private message fixture|forged (session|reason|step|outcome|cause) fixture/);
});

test('native failure details allow only fixed reasons, refusal codes, providers and bounded numbers', async () => {
  const planted = ['invented-key-value', '/private/planted/path', 'unknown planted reason'];
  const codes = ['native_program', 'native_settings', 'native_model', 'native_exit'];
  const sessions = codes.map((code, i) => ({ name: `wc-test-${i}`, start_failure: { code, status: 400 + i }, waiting_problems: [{ provider: 'gpt', cause: 'too_old', text: planted[0] }] }));
  for (const [i, value] of planted.entries()) sessions.push({ name: `wc-test-bad-${i}`, start_failure: { code: value, status: value }, waiting_problems: [{ provider: value, cause: value, text: value }] });
  sessions.push({ name: 'wc-test-bounds', start_failure: { code: 'other', status: 600 } });
  const thread = { id: 'abc123abc123', sessions, cards: [{ kind: 'needs', reason: 'start_problem', text: planted[0], lines: [{ provider: 'claude', cause: 'missing', text: planted[1] }, ...planted.map(value => ({ provider: value, cause: value, text: value }))] }], _gated_restart: { waiting_problems: [{ provider: 'gpt', cause: 'signed_out' }] } };
  const hub = fakeHub();
  hub.call = async () => sessions.map((s, i) => ({ name: s.name, native_end: i === 0 ? { reason: 'oversized line', code: 255, signal: 'SIGTERM' } : i === 1 ? { reason: 'unavailable', code: 0, signal: 'SIGKILL' } : { reason: planted[(i - 2) % 3], code: i === 2 ? 256 : -1, signal: planted[(i - 2) % 3] } }));
  const result = (await baseReport(hub, { thread }, baseOptions())).parts.details;
  for (const value of planted) assert.ok(!result.includes(value));
  for (const code of codes) assert.ok(result.includes(`start refused: ${code}`));
  for (const value of ['HTTP status: 400', 'HTTP status: unknown', 'start refused: unknown', 'stopped because: oversized line', 'stopped because: unknown', 'exit code: 255', 'exit code: 0', 'exit code: unknown', 'signal: SIGTERM', 'signal: SIGKILL', 'signal: unknown', 'waiting provider: gpt', 'provider: claude', 'cause: missing', 'cause: too_old', 'cause: signed_out', 'cause: unknown']) assert.ok(result.includes(value), value);
});

test('real machine reports settings refusals and a runner fault', { timeout: 45000 }, async t => {
  const fs = require('node:fs/promises');
  const path = require('node:path');
  const { setupRealMachine } = require('./helpers/real-machine');
  const connector = require('../../connectors').machine('codex');
  t.mock.method(connector, 'preflightCommand', () => ({ file: process.execPath, args: ['-e', 'process.exit(0)'] }));
  const savedCodexHome = process.env.CODEX_HOME;
  const savedModels = process.env.WHEELCHAIR_MODELS;
  delete process.env.CODEX_HOME;
  const ctx = await setupRealMachine({ installedDefault: true, beforeViewerStart: async ({ root }) => {
    process.env.WHEELCHAIR_MODELS = path.join(root, 'models');
    await fs.writeFile(path.join(root, 'bin', 'codex'), `#!${process.execPath}
if (process.argv[2] === '--version') { console.log('codex-cli 0.178.0'); process.exit(0); }
if (process.argv[2] === 'login') { console.log('Logged in using ChatGPT'); process.exit(0); }
if (process.argv[2] !== 'app-server') process.exit(1);
const send = value => console.log(JSON.stringify(value));
require('node:readline').createInterface({input:process.stdin}).on('line', line => {
 const {id,method,params} = JSON.parse(line);
 if (method === 'initialize') send({id,result:{}});
 if (method === 'configRequirements/read') send({id,result:{requirements:null}});
 if (method === 'config/read') send({id,result:{config:{features:{hooks:false}}}});
 if (method === 'hooks/list') send({id,result:{data:[]}});
 if (method === 'account/rateLimits/read') send({id,result:{rateLimits:{limitId:'codex',primary:{usedPercent:0,windowDurationMins:300,resetsAt:Math.floor(Date.now()/1000)+300}}}});
 if (method === 'thread/start') send({id,result:{thread:{id:'thread'},model:params.model,cwd:process.cwd(),approvalPolicy:'never',sandbox:{type:'dangerFullAccess'}}});
 if (method === 'turn/start') {
   if (JSON.stringify(params.input).includes('ordinary-exit-fixture')) process.exit(0);
   if (require('node:fs').existsSync(${JSON.stringify(path.join(root, 'fault'))})) return console.log('x'.repeat(1100000));
   const turn = {id:'turn',status:'inProgress'}; send({method:'turn/started',params:{threadId:'thread',turn}}); send({id,result:{turn}}); turn.status='completed'; send({method:'turn/completed',params:{threadId:'thread',turn}});
 }
});
`, { mode: 0o755 });
  } });
  await ctx.server.stop();
  const { Hub } = require('../app/hub');
  const threads = require('../app/threads');
  const sessions = require('../app/sessions');
  const hub = new Hub({ stateDir: ctx.state, root: path.resolve(__dirname, '../..') });
  await hub.state.init();
  t.after(async () => {
    for (const owner of ctx.instance.nativeOwners.owners.values()) await ctx.instance.nativeOwners.stop(owner.launch).catch(() => {});
    await hub.close(); await ctx.close();
    if (savedCodexHome === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = savedCodexHome;
    if (savedModels === undefined) delete process.env.WHEELCHAIR_MODELS; else process.env.WHEELCHAIR_MODELS = savedModels;
  });
  let badSettings = true;
  const originalNative = connector.native;
  const mockNative = Object.assign(function (...args) {
    if (badSettings) throw new Error('fixture settings refusal');
    return originalNative.apply(this, args);
  }, originalNative);
  t.mock.method(connector, 'native', mockNative);
  const makeThread = async () => { const value = threads.emptyThread({ project: ctx.project, machine: 'hub' }); Object.assign(value, { cli: 'codex', provider: 'gpt' }); await hub.save(value); return value; };
  const refused = await makeThread();
  await assert.rejects(sessions.startSession(hub, refused, { role: 'lead', cli: 'codex' }), { code: 'native_settings' });
  const failed = await hub.thread(refused.id);
  assert.deepEqual(failed.sessions[0].start_failure, { code: 'native_settings', status: 422 });
  const report = async thread => (await baseReport(hub, { thread }, { ...baseOptions(), hubTokens: ['fixture-token'] })).parts.details;
  assert.match(await report(failed), /start refused: native_settings\n\s*HTTP status: 422/);
  badSettings = false;
  const faultThread = await makeThread();
  const faultLead = await sessions.startSession(hub, faultThread, { role: 'lead', cli: 'codex' });
  const ordinaryThread = await makeThread();
  const ordinaryLead = await sessions.startSession(hub, ordinaryThread, { role: 'lead', cli: 'codex' });
  const userThread = await makeThread();
  const userLead = await sessions.startSession(hub, userThread, { role: 'lead', cli: 'codex' });
  const liveThread = await makeThread();
  const liveLead = await sessions.startSession(hub, liveThread, { role: 'lead', cli: 'codex' });
  const gatedThread = await makeThread();
  const gatedLead = await sessions.startSession(hub, gatedThread, { role: 'lead', cli: 'codex' });
  badSettings = true;
  const restart = require('../app/live-restart');
  await restart.startOrReplay(hub, liveThread.id, { expected_lead: liveLead.name, attempt_id: 'refused-live' });
  const waitFailure = async (threadId, drive) => {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      await drive();
      const thread = await hub.thread(threadId);
      if (thread.sessions.some(s => s.start_failure)) return thread;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    const current = await hub.thread(threadId);
    assert.fail(`replacement did not save its machine refusal: gated phase ${current._gated_restart?.phase}, sessions ${current.sessions.map(s => `${s.status}:${s.live}:${s.start_failure?.code || '-'}`).join(',')}`);
  };
  const liveFailed = await waitFailure(liveThread.id, () => restart.reconcileThread(hub, liveThread.id));
  assert.match(await report(liveFailed), /start refused: native_settings\n\s*HTTP status: 422/);
  const succession = require('../app/succession');
  await hub.withCoordinatedThread(gatedThread.id, async () => {
    const thread = await hub.thread(gatedThread.id);
    thread.active_lead = gatedLead.name;
    await hub.save(thread);
    await succession.requestGatedRestart(hub, thread, thread.sessions.find(s => s.name === gatedLead.name), { by: 'user', attemptId: 'refused-gated' });
  });
  const gatedFailed = await waitFailure(gatedThread.id, () => succession.reconcileGated(hub, gatedThread.id));
  assert.match(await report(gatedFailed), /start refused: native_settings\n\s*HTTP status: 422/);
  badSettings = false;
  const ordinaryOwner = ctx.instance.nativeOwners.owners.get(ordinaryLead.name);
  await ctx.instance.nativeOwners.command(ordinaryOwner.launch, { op: 'submit', id: 'ordinary-exit', text: 'ordinary-exit-fixture' });
  const ordinaryDeadline = Date.now() + 5000;
  while (Date.now() < ordinaryDeadline && !ctx.instance.sessionList().find(s => s.name === ordinaryLead.name)?.native_end) await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(ctx.instance.sessionList().find(s => s.name === ordinaryLead.name)?.native_end, { reason: null, code: 0, signal: null });
  const endLines = text => text.split('\n').filter(line => /^(stopped because|exit code|signal):/.test(line));
  assert.deepEqual(endLines(await report(await hub.thread(ordinaryThread.id))), ['stopped because: unknown', 'exit code: 0', 'signal: unknown']);
  await ctx.instance.stop(userLead.name);
  const userDeadline = Date.now() + 5000;
  while (Date.now() < userDeadline && !ctx.instance.sessionList().find(s => s.name === userLead.name)?.native_end) await new Promise(resolve => setTimeout(resolve, 20));
  assert.deepEqual(ctx.instance.sessionList().find(s => s.name === userLead.name)?.native_end, { reason: null, code: null, signal: 'SIGTERM' });
  assert.deepEqual(endLines(await report(await hub.thread(userThread.id))), ['stopped because: unknown', 'exit code: unknown', 'signal: SIGTERM']);
  const owner = ctx.instance.nativeOwners.owners.get(faultLead.name);
  await fs.writeFile(path.join(ctx.root, 'fault'), '');
  await ctx.instance.nativeOwners.command(owner.launch, { op: 'submit', id: 'cause-fault', text: 'fixture' });
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && !ctx.instance.sessionList().find(s => s.name === faultLead.name)?.native_end) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(ctx.instance.sessionList().find(s => s.name === faultLead.name)?.native_end?.reason, 'unavailable');
  assert.match(await report(await hub.thread(faultThread.id)), /stopped because: unavailable/);
});

test('an unanswered machine session list is bounded and leaves stop details out', async () => {
  const hub = fakeHub();
  const calls = [];
  hub.call = (...args) => { calls.push(args); return new Promise(() => {}); };
  const thread = { id: 'abc123abc123', machine: 'hub', sessions: [{ name: 'wc-abc123abc123-lead', status: 'stopped' }] };
  const timeout = 100;
  const started = performance.now();
  let watchdog;
  try {
    const report = await Promise.race([
      baseReport(hub, { thread }, { ...baseOptions(), timeout }),
      new Promise((_, reject) => { watchdog = setTimeout(() => reject(Error('report exceeded session list limit')), 1200); }),
    ]);
    assert.deepEqual(calls, [['hub', '/v1/sessions', 'GET', undefined, timeout]]);
    assert.ok(performance.now() - started < timeout + 500, 'session list exceeded its report limit');
    assert.match(report.parts.details, /name: wc-abc123abc123-lead/);
    assert.doesNotMatch(report.parts.details, /^(stopped because|exit code|signal):/m);
  } finally { clearTimeout(watchdog); }
});


test('Linear secrets are removed before machine filtering, batching and size checks', async () => {
  const { filterTexts } = require('../app/problem-report');
  const hub = fakeHub(); const token = 'inventedLinearAccessValue';
  hub.linear = { secretsToRedact: () => [token] };
  const seen = []; let hubBatches = 0;
  const input = [...Array(9).fill('x'.repeat(250000)), 'x'.repeat(97000) + token, 'x'.repeat(262145) + token];
  const result = await filterTexts(hub, input, {}, { hubTokens: ['fixture-token'], requestMachine: async (name, payload) => { if (name === 'hub') hubBatches++; seen.push(...payload.texts); return good(payload.texts); } });
  assert.equal(hubBatches, 2); assert(seen.length > input.length); assert(seen.every(value => !value.includes(token)));
  assert(result.texts.every(value => !value.includes(token))); assert.equal(result.texts.at(-1), '[too long, left out]');
});

test('a Linear token rotated between batches is removed before the next machine request', async () => {
  const { filterTexts } = require('../app/problem-report'); const hub = fakeHub();
  let current = 'oldInventedToken'; const next = 'newInventedToken'; let calls = 0; const seen = [];
  hub.linear = { secretsToRedact: () => [current] };
  const result = await filterTexts(hub, [...Array(9).fill('x'.repeat(250000)), next], {}, {
    hubTokens: ['fixture-token'], requestMachine: async (_, payload) => { seen.push(...payload.texts); if (++calls === 1) current = next; return good(payload.texts); },
  });
  assert(calls > 1); assert(seen.every(value => !value.includes(next))); assert(result.texts.every(value => !value.includes(next)));
});

test('report retains tokens present before logs and chat are read across renewal', async () => {
  const { chatReport } = require('../app/problem-report');
  for (const kind of ['logs', 'chat']) {
    const hub = fakeHub(); let current = 'old-invented-rotation-secret'; const seen = [];
    hub.linear = { secretsToRedact: () => [current] };
    const options = baseOptions();
    options.requestMachine = async (_, payload) => {
      if (payload.sources) {
        const old = current; current = 'new-invented-rotation-secret';
        return { status: 200, body: { known: {}, sources: Object.fromEntries(payload.sources.map(name => [name, { status: 'ok', timed: true, lines: [`before ${old} after`], dropped: 0 }])) } };
      }
      seen.push(...payload.texts); return good(payload.texts);
    };
    options.recentMessages = async () => { const old = current; current = 'new-invented-rotation-secret'; return { messages: [{ text: `before ${old} after`, who: 'user', at: '2026-01-01T00:00:00Z' }] }; };
    const report = kind === 'logs' ? await baseReport(hub, {}, options) : await chatReport(hub, { thread: { machine: 'hub' } }, options);
    assert(seen.some(value => value.includes('before'))); assert(!JSON.stringify(seen).includes('old-invented-rotation-secret'));
    assert(!JSON.stringify(report).includes('old-invented-rotation-secret')); assert(JSON.stringify(report).includes('before'));
  }
});

test('rotated token masking preserves machine byte ranges after the token', async () => {
  const { filterTexts } = require('../app/problem-report'); const hub = fakeHub();
  let current = 'previous-invented-token'; const next = 'new-rotated-token-longer'; const seen = [];
  hub.linear = { secretsToRedact: () => [current] };
  const texts = [`é ${next} target end`, ...Array(9).fill('x'.repeat(250000))];
  const result = await filterTexts(hub, texts, {}, { ...baseOptions(), requestMachine: async (name, payload) => {
    if (name !== 'hub') return good(payload.texts);
    seen.push(payload.texts);
    if (seen.length === 1) {
      current = next; const start = Buffer.byteLength(payload.texts[0].slice(0, payload.texts[0].indexOf('target')));
      return { status: 200, body: { known: {}, matches: payload.texts.map((_, i) => i ? [] : [[start, start + 6]]) } };
    }
    return good(payload.texts);
  } });
  assert(seen.length > 1); assert(seen[0][0].includes(next));
  assert.match(result.texts[0], /\[filtered secret\] end$/); assert(!result.texts[0].includes('target')); assert(!result.texts[0].includes(next));
});

test('Linear token is removed before checking the text size', async () => {
  const { filterTexts } = require('../app/problem-report'); const hub = fakeHub();
  const token = 'invented-size-token-'.repeat(5); hub.linear = { secretsToRedact: () => [token] };
  const kept = 'x'.repeat(256 * 1024 - 50); const sent = [];
  const result = await filterTexts(hub, [kept + token], {}, { ...baseOptions(), requestMachine: async (_, payload) => { sent.push(...payload.texts); return good(payload.texts); } });
  assert(Buffer.byteLength(kept + token) > 256 * 1024); assert(sent.every(value => value.startsWith(kept))); assert(result.texts[0].startsWith(kept));
});
