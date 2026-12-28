'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir');
const { MachineService } = require('../service');

test('fresh Antigravity start sends fixed model and effort to tmux while retaining requested effort', async () => {
  const dir = makeTempSync('agy-service-'), bin = path.join(dir, 'bin'), worktree = path.join(dir, 'work'), log = path.join(dir, 'tmux');
  fs.mkdirSync(bin); fs.mkdirSync(worktree);
  fs.writeFileSync(path.join(bin, 'tmux'), '#!/bin/sh\nif [ "$1" = new-session ]; then printf "%s\\n" "$@" > "$FAKE_TMUX_LOG"; fi\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'systemd-run'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const old = { ...process.env };
  Object.assign(process.env, { PATH: `${bin}:${old.PATH}`, FAKE_TMUX_LOG: log, WHEELCHAIR_AGY_MODEL_SCRIPT: path.join(__dirname, 'fixtures/agy/model-launch-fake.sh'), WHEELCHAIR_MODELS: path.join(dir, 'models'), WHEELCHAIR_MODELS_CACHE: path.join(dir, 'cache'), WHEELCHAIR_AGY: path.join(dir, 'agy') });
  const adapter = require('../../connectors').machine('agy'), prepare = adapter.prepare;
  adapter.prepare = () => {};
  try {
    const machine = new MachineService({ stateDir: path.join(dir, 'state') });
    machine.config = { agent_transport: 'terminal', host: '127.0.0.1', port: 1 }; machine.checkReady = async () => {}; machine.persistSessions = async () => {}; machine.createWorktree = async () => ({ worktree }); machine.liveTmux = () => new Set();
    const session = await machine.start({ name: 'wc-test-worker', role: 'worker', cli: 'agy', thread_id: 'test', token: 'token', worktree, model: 'gemini-4-neon-low', effort: 'xhigh' });
    const argv = fs.readFileSync(log, 'utf8');
    assert.match(argv, /--model' 'gemini-4-neon' '--effort' 'high/);
    assert.equal(session.effort, 'xhigh');
    assert.equal(machine.sessions[session.name].effort, 'xhigh');
  } finally { adapter.prepare = prepare; for (const key of Object.keys(process.env)) if (!(key in old)) delete process.env[key]; Object.assign(process.env, old); }
});

test('service round trip fences stale admissions, retains accepted receipt, and retires safely', async () => {
  const http = require('node:http');
  const dir = makeTempSync('agy-boundary-'), bin = path.join(dir, 'bin'), worktree = path.join(dir, 'work'), log = path.join(dir, 'tmux');
  fs.mkdirSync(bin); fs.mkdirSync(worktree);
  fs.writeFileSync(path.join(bin, 'tmux'), '#!/bin/sh\nif [ "$1" = new-session ]; then printf "%s\\n" "$*" >> "$FAKE_TMUX_LOG"; fi\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'systemd-run'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const old = { ...process.env }, adapter = require('../../connectors').machine('agy');
  const saved = { prepare: adapter.prepare, loginStatus: adapter.loginStatus, modelCatalog: adapter.modelCatalog, splitQuotas: adapter.splitQuotas, poolForModel: adapter.poolForModel };
  Object.assign(process.env, { PATH: `${bin}:${old.PATH}`, FAKE_TMUX_LOG: log, WHEELCHAIR_AGY_MODEL_SCRIPT: path.join(__dirname, 'fixtures/agy/model-launch-fake.sh') });
  adapter.splitQuotas = { defaultPool: 'gemini', pools: ['gemini', 'third-party'] }; adapter.poolForModel = model => model.startsWith('claude-') ? 'third-party' : 'gemini';
  adapter.prepare = () => {}; adapter.loginStatus = () => ({ logged_in: true, login_observation: 'signed_in' });
  adapter.modelCatalog = async () => [{ value: 'claude-test', label: 'Claude test', efforts: ['high'] }];
  const machine = new MachineService({ stateDir: path.join(dir, 'state') });
  const secret = path.join(dir, 'secret'); fs.writeFileSync(secret, 'fixture');
  machine.config = { agent_transport: 'terminal', host: '127.0.0.1', port: 1, secret_file: secret }; machine.checkReady = async () => {}; machine.createWorktree = async () => ({ worktree }); machine.liveTmux = () => new Set();
  const server = http.createServer((req, res) => machine.handle(req, res)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const api = async (method, url, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'x-wheelchair-machine-secret': 'fixture', 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() }; };
  try {
    const status = await api('GET', '/v1/status'); assert.equal(status.body.split_quotas, 1);
    const input = { name: 'wc-test-worker', role: 'worker', cli: 'agy', thread_id: 'test', token: 'token', worktree, attempt_id: 'attempt-one', quota_pool: 'third-party', model: 'claude-test', effort: 'high', sign_in_generation: status.body.sign_in_generation };
    machine.signInGeneration.observe('signed_out'); machine.signInGeneration.observe('signed_in');
    assert.equal((await api('POST', '/v1/sessions', input)).status, 409); assert.equal(fs.existsSync(log), false);
    input.sign_in_generation = machine.signInGeneration.generation;
    assert.equal((await api('POST', '/v1/sessions', { ...input, model: 'claude-missing' })).status, 409);
    assert.equal((await api('POST', '/v1/sessions', { ...input, quota_pool: undefined })).status, 409);
    assert.equal((await api('POST', '/v1/sessions', { ...input, role: 'lead', restart_attempt: 'restart-one', quota_pool: 'gemini', model: 'gemini-missing' })).status, 409);
    assert.equal(fs.existsSync(log), false);
    let enterCreate, releaseCreate, enterRetirement;
    const creating = new Promise(resolve => { enterCreate = resolve; });
    const release = new Promise(resolve => { releaseCreate = resolve; });
    const retiring = new Promise(resolve => { enterRetirement = resolve; });
    machine.createWorktree = async () => { enterCreate(); await release; return { worktree }; };
    const retireIfUnadmitted = machine.retireIfUnadmitted.bind(machine);
    machine.retireIfUnadmitted = async body => { enterRetirement(); return retireIfUnadmitted(body); };
    const original = api('POST', '/v1/sessions', input);
    await creating;
    const retire = api('POST', '/v1/sessions/retire-if-unadmitted', { name: input.name, thread_id: input.thread_id, attempt_id: input.attempt_id });
    await retiring;
    releaseCreate();
    const [accepted, racingRetirement] = await Promise.all([original, retire]);
    assert.equal(accepted.status, 201);
    assert.equal(racingRetirement.body.state, 'admitted');
    assert.equal(racingRetirement.body.session.session_instance, accepted.body.session_instance);
    machine.signInGeneration.observe('signed_out'); machine.signInGeneration.observe('signed_in');
    const replay = await api('POST', '/v1/sessions', input); assert.equal(replay.status, 201); assert.equal(replay.body.session_instance, accepted.body.session_instance);
    const changedAccount = await api('POST', '/v1/sessions', { ...input, account: { id: 'other', dir: null } });
    assert.equal(changedAccount.status, 409); assert.equal(changedAccount.body.error, 'session identity mismatch');
    const retiredAccepted = await api('POST', '/v1/sessions/retire-if-unadmitted', { name: input.name, thread_id: input.thread_id, attempt_id: input.attempt_id });
    assert.equal(retiredAccepted.body.state, 'admitted'); assert.equal(retiredAccepted.body.session.session_instance, accepted.body.session_instance);
    assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 1);
    const absent = { name: 'wc-test-other', thread_id: 'test', attempt_id: 'attempt-two' };
    assert.equal((await api('POST', '/v1/sessions/retire-if-unadmitted', absent)).body.state, 'retired');
    assert.equal((await api('POST', '/v1/sessions', { ...input, ...absent })).status, 409);
  } finally {
    await new Promise(resolve => server.close(resolve)); Object.assign(adapter, saved);
    for (const key of Object.keys(process.env)) if (!(key in old)) delete process.env[key]; Object.assign(process.env, old);
  }
});

test('a catalog-named opaque model that disappears is refused as unavailable before any process, then admitted when it returns', async () => {
  const http = require('node:http');
  const dir = makeTempSync('agy-named-omit-'), bin = path.join(dir, 'bin'), worktree = path.join(dir, 'work'), log = path.join(dir, 'tmux');
  fs.mkdirSync(bin); fs.mkdirSync(worktree);
  fs.writeFileSync(path.join(bin, 'tmux'), '#!/bin/sh\nif [ "$1" = new-session ]; then printf "%s\\n" "$*" >> "$FAKE_TMUX_LOG"; fi\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'systemd-run'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const old = { ...process.env }, adapter = require('../../connectors').machine('agy');
  const saved = { prepare: adapter.prepare, loginStatus: adapter.loginStatus, modelCatalog: adapter.modelCatalog, splitQuotas: adapter.splitQuotas, poolForModel: adapter.poolForModel };
  Object.assign(process.env, { PATH: `${bin}:${old.PATH}`, FAKE_TMUX_LOG: log, WHEELCHAIR_AGY_MODEL_SCRIPT: path.join(__dirname, 'fixtures/agy/model-launch-fake.sh') });
  // The ID is opaque: only the catalog row's label says it is a Gemini model.
  adapter.splitQuotas = { defaultPool: 'gemini', pools: ['gemini', 'third-party'] };
  adapter.poolForModel = (model, row) => /^gemini/i.test(row?.label || '') ? 'gemini' : (/^claude-/.test(model) ? 'third-party' : undefined);
  adapter.prepare = () => {}; adapter.loginStatus = () => ({ logged_in: true, login_observation: 'signed_in' });
  let rows = [{ value: 'preview-custom-27', label: 'Gemini Preview Custom', efforts: ['high'] }];
  adapter.modelCatalog = async () => rows;
  const machine = new MachineService({ stateDir: path.join(dir, 'state') });
  const secret = path.join(dir, 'secret'); fs.writeFileSync(secret, 'fixture');
  machine.config = { agent_transport: 'terminal', host: '127.0.0.1', port: 1, secret_file: secret }; machine.checkReady = async () => {}; machine.createWorktree = async () => ({ worktree }); machine.liveTmux = () => new Set();
  const server = http.createServer((req, res) => machine.handle(req, res)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const api = async (method, url, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method, headers: { 'x-wheelchair-machine-secret': 'fixture', 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, body: await r.json() }; };
  try {
    const input = { name: 'wc-test-lead', role: 'lead', cli: 'agy', thread_id: 'test', token: 'token', worktree, restart_attempt: 'restart-one', quota_pool: 'gemini', model: 'preview-custom-27', effort: 'high', sign_in_generation: machine.signInGeneration.generation };
    rows = [{ value: 'other', label: 'Other', efforts: ['high'] }];
    const missing = await api('POST', '/v1/sessions', input);
    assert.equal(missing.status, 409); assert.equal(missing.body.error, 'model is unavailable on this machine');
    assert.equal(fs.existsSync(log), false);
    // A live row that disagrees keeps the generic family error.
    rows = [{ value: 'preview-custom-27', label: 'Something Else', efforts: ['high'] }];
    const mismatch = await api('POST', '/v1/sessions', input);
    assert.equal(mismatch.status, 409); assert.match(mismatch.body.error, /model pool unavailable/);
    // An unknown catalog never admits an unproven family.
    adapter.modelCatalog = async () => { throw new Error('offline'); };
    const unknown = await api('POST', '/v1/sessions', input);
    assert.equal(unknown.status, 409); assert.match(unknown.body.error, /model pool unavailable/);
    assert.equal(fs.existsSync(log), false);
    // Third-party with a stale sign-in keeps the sign-in refusal ahead of the omission.
    adapter.modelCatalog = async () => [];
    const stale = await api('POST', '/v1/sessions', { ...input, quota_pool: 'third-party', model: 'claude-gone', sign_in_generation: 'stale' });
    assert.equal(stale.status, 409); assert.match(stale.body.error, /sign-in generation/);
    // The row returns: one admission, one process.
    adapter.modelCatalog = async () => [{ value: 'preview-custom-27', label: 'Gemini Preview Custom', efforts: ['high'] }];
    const back = await api('POST', '/v1/sessions', input);
    assert.equal(back.status, 201);
    assert.equal(fs.readFileSync(log, 'utf8').trim().split('\n').length, 1);
  } finally {
    await new Promise(resolve => server.close(resolve)); Object.assign(adapter, saved);
    for (const key of Object.keys(process.env)) if (!(key in old)) delete process.env[key]; Object.assign(process.env, old);
  }
});

test('a held model listing leaves the machine responsive to another HTTP request', async () => {
  const root = makeTempSync('status-poll-');
  const old = { ...process.env };
  const machine = new MachineService({ stateDir: root });
  machine.authorize = async () => {};
  machine.liveTmux = () => new Set();
  const server = require('node:http').createServer((req, res) => machine.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const request = route => fetch('http://127.0.0.1:' + server.address().port + route);
  const pathIn = file => path.join(root, file);
  try {
    process.env.HOME = root;
    process.env.PATH = root + ':/bin';
    for (const cli of ['claude', 'codex', 'kimi', 'pi']) fs.writeFileSync(pathIn(cli), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    fs.writeFileSync(pathIn('agy'), `#!/bin/sh
if [ "$1" = models ]; then
  echo started >> "$HOME/probes"
  i=0
  while [ ! -e "$HOME/release" ] && [ "$i" -lt 150 ]; do sleep .02; i=$((i+1)); done
  if [ ! -e "$HOME/release" ]; then touch "$HOME/blocked"; fi
  printf 'gemini-test\\tTest\\n'
else echo 1.0.0; fi
`, { mode: 0o755 });
    const poll = request('/v1/status');
    const wait = require('node:timers/promises').setTimeout;
    for (let n = 0; n < 300 && !fs.existsSync(pathIn('probes')); n++) await wait(10);
    assert.ok(fs.existsSync(pathIn('probes')));
    const concurrent = request('/v1/status');
    const other = await request('/v1/sessions');
    assert.equal(other.status, 200);
    await other.text();
    fs.writeFileSync(pathIn('release'), '');
    for (const response of await Promise.all([poll, concurrent])) {
      assert.equal(response.status, 200);
      assert.equal((await response.json()).accounts.find(a => a.cli === 'agy').logged_in, true);
    }
    assert.equal(fs.existsSync(pathIn('blocked')), false, 'model listing blocked the HTTP loop');
    assert.equal(fs.readFileSync(pathIn('probes'), 'utf8'), 'started\n');
  } finally {
    fs.writeFileSync(pathIn('release'), '');
    process.env = old;
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

test('read-only status probes preserve signed-out results and reject an obsolete observation', async () => {
  const { asyncStatus } = require('../../connectors/common');
  const root = makeTempSync('status-probe-');
  const machine = new MachineService({ stateDir: root });
  const signedOut = await asyncStatus(process.execPath, ['-e', 'process.exitCode = 1'], {}, (_, result) =>
    ({ logged_in: false, login_observation: result.status === 1 ? 'signed_out' : undefined }));
  assert.deepEqual(signedOut, { logged_in: false, login_observation: 'signed_out' });
  const deferred = Promise.withResolvers();
  const observation = machine.observeSplitStatus({ loginStatus: () => deferred.promise }, null);
  machine.signInGeneration.start();
  const before = structuredClone(machine.signInGeneration.data);
  deferred.resolve(signedOut);
  await assert.rejects(observation, { status: 409 });
  assert.deepEqual(machine.signInGeneration.data, before);
});
