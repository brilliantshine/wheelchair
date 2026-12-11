'use strict';

require('./helpers/isolate-models.js');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { makeTemp } = require('../../test-support/run-dir.js');

const execFileAsync = promisify(execFile);

function clearHubTimers(hub) {
  for (const key of ['asideTimer', 'pollTimer', 'queueRetryTimer', 'waitTimer', 'usageTimer', 'usageStartTimer']) {
    clearTimeout(hub[key]);
  }
}

async function startFakeAgyMachine(t, { catalog = [], statusOverrides = {} } = {}) {
  const calls = [];
  let catalogReply = { state: 'known', models: catalog };
  let statusReply = {
    version: 'test-commit',
    split_quotas: 1,
    sign_in_generation: 'gen-1',
    agy: { installed: true, logged_in: true },
    accounts: [{ id: 'default-gemini', cli: 'agy', logged_in: true }],
    sessions: [],
    ...statusOverrides,
  };
  const handoffReplies = { running: { names: [] }, kill: { names: [] } };

  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      calls.push({ method: req.method, path: req.url, body });
      res.setHeader('content-type', 'application/json');
      if (req.method === 'GET' && req.url === '/v1/status') {
        res.writeHead(200);
        return res.end(JSON.stringify(statusReply));
      }
      if (req.method === 'GET' && req.url.startsWith('/v1/projects?check=')) {
        const checkedPath = decodeURIComponent(req.url.split('check=')[1] || '');
        res.writeHead(200);
        return res.end(JSON.stringify({ checked: { ok: true, path: checkedPath } }));
      }
      if (req.method === 'POST' && req.url === '/v1/model-catalog') {
        res.writeHead(200);
        return res.end(JSON.stringify(catalogReply));
      }
      if (req.method === 'POST' && req.url === '/v1/handoff') {
        res.writeHead(200);
        return res.end(JSON.stringify(handoffReplies[body?.action] || {}));
      }
      res.writeHead(404);
      res.end(JSON.stringify({ error: 'not found' }));
    });
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  t.after(() => new Promise((resolve) => server.close(resolve)));

  return {
    port,
    secret: 'test-secret',
    calls,
    setCatalog(next) { catalogReply = next; },
    setStatus(next) { statusReply = { ...statusReply, ...next }; },
    handoffReplies,
  };
}

async function setupColdRestartFixture(t, {
  pins,
  settings = {},
  machineOptions = {},
  startSessionImpl,
} = {}) {
  const dir = await makeTemp('agy-cold-restart-');
  const modelsPath = path.join(dir, 'models');
  const modelsCachePath = path.join(dir, 'models-cache.json');
  const prevModels = process.env.WHEELCHAIR_MODELS;
  const prevCache = process.env.WHEELCHAIR_MODELS_CACHE;
  const prevAgy = process.env.WHEELCHAIR_AGY;
  process.env.WHEELCHAIR_MODELS = modelsPath;
  process.env.WHEELCHAIR_MODELS_CACHE = modelsCachePath;
  process.env.WHEELCHAIR_AGY = '';
  t.after(() => {
    if (prevModels === undefined) delete process.env.WHEELCHAIR_MODELS;
    else process.env.WHEELCHAIR_MODELS = prevModels;
    if (prevCache === undefined) delete process.env.WHEELCHAIR_MODELS_CACHE;
    else process.env.WHEELCHAIR_MODELS_CACHE = prevCache;
    if (prevAgy === undefined) delete process.env.WHEELCHAIR_AGY;
    else process.env.WHEELCHAIR_AGY = prevAgy;
  });

  await fs.writeFile(modelsCachePath, JSON.stringify({ models: [] }));
  const root = path.resolve(__dirname, '../..');
  const modelSh = path.join(root, 'codex', 'model.sh');
  const env = { ...process.env, WHEELCHAIR_MODELS: modelsPath, WHEELCHAIR_MODELS_CACHE: modelsCachePath, WHEELCHAIR_AGY: '' };
  await execFileAsync(modelSh, ['init'], { env });
  const setPin = async (key, slot, cell) => {
    if (!cell) {
      await execFileAsync(modelSh, ['set', key, slot, 'none'], { env });
      return;
    }
    const args = ['set', key, slot, cell.model];
    if (cell.effort) args.push(cell.effort);
    if (cell.catalogName) args.push('--catalog-name', cell.catalogName);
    await execFileAsync(modelSh, args, { env });
  };
  if (pins) {
    for (const key of ['gemini', 'gemini-third-party']) {
      for (const [slot, cell] of Object.entries(pins[key] || {})) {
        await setPin(key, slot, cell);
      }
    }
  }

  const machine = await startFakeAgyMachine(t, machineOptions);
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({
    hub: { name: 'hub', address: '127.0.0.1', port: machine.port, secret: machine.secret },
  }));

  const startCalls = [];
  const sessionsPath = require.resolve('../app/sessions.js');
  const threadsPath = require.resolve('../app/threads.js');
  const hubPath = require.resolve('../app/hub.js');
  const savedSessionsExports = require(sessionsPath);
  const originalStartSession = savedSessionsExports.startSession;
  savedSessionsExports.startSession = async (hub, thread, input) => {
    startCalls.push({ threadId: thread.id, input: structuredClone(input) });
    if (startSessionImpl) return startSessionImpl(hub, thread, input, originalStartSession);
    const created = input._waiting || {
      name: `wc-${thread.id}-lead-next`,
      role: 'lead',
      token: 'next-token',
      queue: [],
      created_at: new Date().toISOString(),
    };
    Object.assign(created, {
      live: true,
      ready: true,
      status: 'ready',
      cli: input.cli || 'agy',
      provider: input.provider || 'gemini',
      ...(input.quota_pool ? { quota_pool: input.quota_pool } : {}),
    });
    if (!input._waiting) thread.sessions.push(created);
    await hub.save(thread);
    return created;
  };
  delete require.cache[threadsPath];
  delete require.cache[hubPath];
  t.after(() => {
    savedSessionsExports.startSession = originalStartSession;
    delete require.cache[threadsPath];
    delete require.cache[hubPath];
  });

  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: dir, root });
  await hub.init();
  t.after(() => clearHubTimers(hub));
  machine.setStatus({ version: hub.codeVersion });

  const currentSettings = await require('../app/settings.js').load(hub);
  await fs.writeFile(path.join(dir, 'settings.json'), JSON.stringify({
    ...currentSettings,
    harnesses: { ...currentSettings.harnesses, gemini: true, claude: true, gpt: true },
    lead_order: ['gemini-third-party', 'gemini'],
    ...settings,
  }, null, 2));

  return { hub, machine, startCalls, dir, setPin, modelsPath };
}

function makeThreadRecord(id, sessionOverrides = {}, threadOverrides = {}) {
  const lead = {
    name: `wc-${id}-lead`,
    role: 'lead',
    cli: 'agy',
    provider: 'gemini',
    live: false,
    ready: false,
    status: 'stopped',
    queue: [{ id: 'q1', text: 'user follow-up', source: 'user', at: '2026-12-09T00:00:00Z' }],
    created_at: '2026-12-09T00:00:00Z',
    ended_at: '2026-12-09T00:01:00Z',
    ...sessionOverrides,
  };
  return {
    id,
    project: '/tmp/project',
    machine: 'hub',
    cli: 'agy',
    provider: 'gemini',
    active_lead: lead.name,
    worktree: `/tmp/${id}`,
    branch: `wc/${id}`,
    sessions: [lead],
    cards: [{ id: 'needs-ended', kind: 'needs', title: 'Sessions ended', answered: false }],
    asides: [],
    pinned: {},
    queues: { [lead.name]: lead.queue },
    sent: [],
    archived: false,
    created_at: '2026-12-09T00:00:00Z',
    updated_at: '2026-12-09T00:01:00Z',
    ...threadOverrides,
  };
}

test('recovers persisted quota_pool on stopped lead even when another pool wins lead_order', async (t) => {
  const f = await setupColdRestartFixture(t, {
    pins: {
      gemini: { heavy: { model: 'gemini-2.5-pro', effort: 'high' } },
      'gemini-third-party': { heavy: { model: 'claude-sonnet-4', effort: 'medium' } },
    },
    settings: { lead_order: ['gemini-third-party', 'gemini'] },
    machineOptions: {
      catalog: [
        { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', efforts: ['low', 'high'] },
        { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', efforts: ['low', 'medium'] },
      ],
    },
  });
  await f.hub.save(makeThreadRecord('aaaaaaaaaaaa', { quota_pool: 'gemini', model: 'gemini-2.5-pro' }));

  const restarted = await f.hub.restartLead('aaaaaaaaaaaa', 'user');
  assert.equal(restarted.quota_pool, 'gemini');
  assert.equal(f.startCalls.length, 1);
  assert.equal(f.startCalls[0].input.provider, 'gemini');
  assert.equal(f.startCalls[0].input.quota_pool, 'gemini');
});

test('a confirmed target catalog miss for the configured lead tier leaves the Antigravity lead live', async (t) => {
  const f = await setupColdRestartFixture(t, {
    pins: { gemini: {
      lead: { model: 'gemini-legacy-lead', effort: 'high' },
      heavy: { model: 'gemini-replacement', effort: 'high' },
    } },
    machineOptions: {
      statusOverrides: { live_restart: 1 },
      catalog: [{ value: 'gemini-legacy-lead', label: 'Gemini legacy lead', efforts: ['high'] }],
    },
  });
  const thread = makeThreadRecord('111111111111', {
    quota_pool: 'gemini', model: 'gemini-legacy-lead', account: 'default-gemini',
    live: true, ready: true, status: 'ready', launch_confirmed: true, ended_at: undefined,
  });
  const source = thread.sessions[0].name;
  await f.hub.save(thread);

  await assert.rejects(f.hub.liveRestartLead(thread.id, { expected_lead: source, attempt_id: 'missing-configured-model' }),
    error => error.status === 409 && /gemini-replacement.*unavailable/.test(error.message));
  assert.ok(f.machine.calls.some(call => call.path === '/v1/model-catalog'));
  assert.ok(!f.machine.calls.some(call => call.body?.action === 'stop' || call.path === '/v1/sessions'));
  const saved = await f.hub.thread(thread.id);
  assert.equal(saved.sessions[0].live, true);
  assert.equal(saved.sessions[0].name, source);
  assert.equal(saved._live_restart, undefined);
});

test('recovers pool from legacy lead trusted model evidence regardless of current pins', async (t) => {
  const f = await setupColdRestartFixture(t, {
    pins: {
      gemini: { heavy: { model: 'gemini-2.5-pro', effort: 'high' } },
      'gemini-third-party': { heavy: { model: 'claude-opus-4', effort: 'medium' } },
    },
    settings: { lead_order: ['gemini', 'gemini-third-party'] },
    machineOptions: {
      catalog: [
        { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', efforts: ['high'] },
        { value: 'claude-opus-4', label: 'Claude Opus 4', efforts: ['medium'] },
      ],
    },
  });
  await f.hub.save(makeThreadRecord('bbbbbbbbbbbb', { model: 'claude-sonnet-4' }));

  const restarted = await f.hub.restartLead('bbbbbbbbbbbb', 'user');
  assert.equal(restarted.quota_pool, 'third-party');
  assert.equal(f.startCalls[0].input.provider, 'gemini');
  assert.equal(f.startCalls[0].input.quota_pool, 'third-party');
});

test('legacy Antigravity lead without authoritative evidence stops before side effects and requires explicit quota_pool', async (t) => {
  const f = await setupColdRestartFixture(t, {
    pins: {
      gemini: { heavy: { model: 'gemini-2.5-pro', effort: 'high' } },
      'gemini-third-party': { heavy: { model: 'claude-sonnet-4', effort: 'medium' } },
    },
    machineOptions: {
      catalog: [
        { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', efforts: ['high'] },
        { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', efforts: ['medium'] },
      ],
    },
  });
  await f.hub.save(makeThreadRecord('cccccccccccc', { model: 'auto' }, {
    imported: { at: '2099-01-01T00:00:00Z', history: [] },
  }));

  await assert.rejects(
    () => f.hub.restartLead('cccccccccccc', 'user'),
    (error) => error.status === 409 && /quota_pool/.test(error.message),
  );
  assert.equal(f.startCalls.length, 0);
  assert.equal(f.machine.calls.some((c) => c.path === '/v1/handoff'), false);
  const saved = await f.hub.thread('cccccccccccc');
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.sessions[0].queue[0].text, 'user follow-up');
  assert.equal(saved.cards[0].answered, false);
});

test('validates explicit quota_pool choice and rejects invalid values and conflicts before side effects', async (t) => {
  const f = await setupColdRestartFixture(t, {
    pins: {
      gemini: { heavy: { model: 'gemini-2.5-pro', effort: 'high' } },
      'gemini-third-party': { heavy: { model: 'claude-sonnet-4', effort: 'medium' } },
    },
    machineOptions: {
      catalog: [
        { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', efforts: ['high'] },
        { value: 'claude-sonnet-4', label: 'Claude Sonnet 4', efforts: ['medium'] },
      ],
    },
  });

  await f.hub.save(makeThreadRecord('dddddddddddd', { model: 'auto' }));
  await assert.rejects(
    () => f.hub.restartLead('dddddddddddd', 'user', { quota_pool: 'invalid' }),
    (error) => error.status === 400 && /invalid quota_pool/.test(error.message),
  );

  await f.hub.save(makeThreadRecord('eeeeeeeeeeee', { quota_pool: 'gemini', model: 'gemini-2.5-pro' }));
  await assert.rejects(
    () => f.hub.restartLead('eeeeeeeeeeee', 'user', { quota_pool: 'third-party' }),
    (error) => error.status === 409 && /belongs to gemini/.test(error.message),
  );

  await f.hub.save(makeThreadRecord('ffffffffffff', { cli: 'claude', provider: 'claude', model: 'claude-sonnet-4' }, { cli: 'claude', provider: 'claude' }));
  await assert.rejects(
    () => f.hub.restartLead('ffffffffffff', 'user', { quota_pool: 'gemini' }),
    (error) => error.status === 400 && /Antigravity/.test(error.message),
  );

  assert.equal(f.startCalls.length, 0);

  const restarted = await f.hub.restartLead('dddddddddddd', 'user', { quota_pool: 'third-party' });
  assert.equal(restarted.quota_pool, 'third-party');
  assert.equal(f.startCalls[0].input.provider, 'gemini');
  assert.equal(f.startCalls[0].input.quota_pool, 'third-party');
});

test('refuses restart before side effects when target lead cell is disabled, unresolved, missing from catalog, or machine is out of date', async (t) => {
  const f = await setupColdRestartFixture(t, {
    pins: {
      gemini: { heavy: { model: 'gemini-2.5-pro', effort: 'high' } },
      'gemini-third-party': { heavy: null },
    },
    machineOptions: {
      catalog: [{ value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', efforts: ['high'] }],
    },
  });

  await f.hub.save(makeThreadRecord('111111111111', { quota_pool: 'third-party', model: 'claude-sonnet-4' }));
  await assert.rejects(
    () => f.hub.restartLead('111111111111', 'user'),
    (error) => error.status === 409 && /not used/.test(error.message),
  );

  await f.setPin('gemini-third-party', 'heavy', { model: 'claude-sonnet-4', effort: 'medium' });
  await assert.rejects(
    () => f.hub.restartLead('111111111111', 'user'),
    (error) => error.status === 409 && /unavailable/.test(error.message),
  );

  f.machine.setCatalog({ state: 'known', models: [{ value: 'claude-sonnet-4', label: 'Claude Sonnet 4', efforts: ['medium'] }] });
  f.machine.setStatus({ version: 'old-commit' });
  await assert.rejects(
    () => f.hub.restartLead('111111111111', 'user'),
    (error) => error.status === 409 && /needs updating/.test(error.message),
  );

  f.machine.setStatus({ version: f.hub.codeVersion });
  await fs.writeFile(f.modelsPath, 'gemini.heavy = mystery-custom\n');
  await fs.rm(`${f.modelsPath}.v2`, { force: true });
  await f.hub.save(makeThreadRecord('444444444444', { quota_pool: 'gemini', model: 'gemini-2.5-pro' }));
  await assert.rejects(
    () => f.hub.restartLead('444444444444', 'user'),
    (error) => error.status === 409 && /unresolved/.test(error.message),
  );

  assert.equal(f.startCalls.length, 0);
  const saved = await f.hub.thread('111111111111');
  assert.equal(saved.sessions.length, 1);
  assert.equal(saved.cards[0].answered, false);
});

test('imported thread restart persists recovered pool on pending session and start input', async (t) => {
  const snapshots = [];
  const f = await setupColdRestartFixture(t, {
    pins: {
      gemini: { heavy: { model: 'gemini-2.5-pro', effort: 'high' } },
      'gemini-third-party': { heavy: { model: 'claude-sonnet-4', effort: 'medium' } },
    },
    machineOptions: {
      catalog: [{ value: 'claude-sonnet-4', label: 'Claude Sonnet 4', efforts: ['medium'] }],
    },
  });
  const save = f.hub.save.bind(f.hub);
  f.hub.save = async (value) => {
    snapshots.push(structuredClone(value));
    return save(value);
  };

  await f.hub.save(makeThreadRecord('222222222222', { quota_pool: 'third-party', model: 'claude-sonnet-4' }, {
    imported: { at: '2099-01-01T00:00:00Z', history: [] },
  }));

  await f.hub.restartLead('222222222222', 'user');
  const pending = snapshots.flatMap((s) => s.sessions).find((s) => s.status === 'pending');
  assert.ok(pending);
  assert.equal(pending.provider, 'gemini');
  assert.equal(pending.cli, 'agy');
  assert.equal(pending.quota_pool, 'third-party');
  assert.equal(f.startCalls[0].input.provider, 'gemini');
  assert.equal(f.startCalls[0].input.quota_pool, 'third-party');
});

test('preserves non-Antigravity stopped lead restart without quota_pool', async (t) => {
  const f = await setupColdRestartFixture(t);
  await f.hub.save(makeThreadRecord('333333333333', { cli: 'claude', provider: 'claude', model: 'claude-sonnet-4' }, { cli: 'claude', provider: 'claude' }));

  await f.hub.restartLead('333333333333', 'user');
  assert.equal(f.startCalls.length, 1);
  assert.equal(Object.hasOwn(f.startCalls[0].input, 'quota_pool'), false);
  assert.equal(Object.hasOwn(f.startCalls[0].input, 'provider'), false);
});

test('createThread and openStub forward optional provider, cli, and quota_pool to startSession', async (t) => {
  const f = await setupColdRestartFixture(t);
  const projectDir = await makeTemp('agy-cold-proj-');
  await execFileAsync('git', ['init'], { cwd: projectDir });

  await f.hub.createThread({ project: projectDir, cli: 'agy', provider: 'gemini', quota_pool: 'third-party', message: 'hello' });
  assert.equal(f.startCalls.length, 1);
  assert.equal(f.startCalls[0].input.cli, 'agy');
  assert.equal(f.startCalls[0].input.provider, 'gemini');
  assert.equal(f.startCalls[0].input.quota_pool, 'third-party');

  const stub = await f.hub.createThread({ project: projectDir, stub: true, message: 'later' });
  assert.equal(f.startCalls.length, 1);
  await f.hub.openStub(stub.id, { cli: 'agy', provider: 'gemini', quota_pool: 'gemini' });
  assert.equal(f.startCalls.length, 2);
  assert.equal(f.startCalls[1].input.cli, 'agy');
  assert.equal(f.startCalls[1].input.provider, 'gemini');
  assert.equal(f.startCalls[1].input.quota_pool, 'gemini');
});
