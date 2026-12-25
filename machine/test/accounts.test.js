'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const connectors = require('../../connectors');
const adapters = Object.fromEntries(connectors.list().map(m => [m.cli, connectors.machine(m.cli)]));
const { limitedUntil } = require('../lib/limits');
const { makeTempSync } = require('../../test-support/run-dir');
test('exhausted windows and expired resets choose a future reset', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  const reading = { five_hour: { used: 100, resets_at: '2026-01-01T05:00:00Z' }, week: { used: 40, resets_at: '2026-01-08T00:00:00Z' } };
  assert.equal(limitedUntil(reading, now), '2026-01-01T05:00:00.000Z');
  reading.five_hour.resets_at = '2025-12-31T23:00:00Z';
  assert.equal(limitedUntil(reading, now), '2026-01-08T00:00:00.000Z');
  assert.equal(limitedUntil(null, now), '2026-01-01T01:00:00.000Z');
});
test('adapters seed account files and locate transcripts', async () => {
  const root = makeTempSync('wc-accounts-');
  for (const cli of ['claude', 'codex']) {
    const dir = path.join(root, cli); adapters[cli].seed(dir, cli);
    assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'wheelchair-account.json'))), { id: cli, cli });
    const file = cli === 'claude' ? path.join(dir, 'projects', 'project', 'session.jsonl') : path.join(dir, 'sessions', '2026', 'rollout-thread.jsonl');
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '');
    assert.equal(await adapters[cli].findTranscript({ cli_session_id: 'session', codex_thread_id: 'thread' }, dir), file);
    if (cli === 'codex') assert.match(fs.readFileSync(path.join(dir, 'config.toml'), 'utf8'), /cli_auth_credentials_store = "file"/);
  }
});
test('Codex rollout fixture maps windows by their lengths', () => {
  const line = fs.readFileSync(path.join(__dirname, 'fixtures/codex-rate-limits.jsonl'), 'utf8');
  const raw = JSON.parse(line); const reading = adapters.codex.usageFrom(line);
  assert.ok(reading); for (const window of [raw.payload.rate_limits.primary, raw.payload.rate_limits.secondary]) {
    if (window?.window_minutes === 300) assert.equal(reading.five_hour.used, window.used_percent);
    if (window?.window_minutes === 10080) assert.equal(reading.week.used, window.used_percent);
  }
});
test('Claude failure hooks and status line survive an offline service', () => {
  assert.equal(adapters.claude.hookEvent({ hook_event_name: 'StopFailure', error: 'rate_limit' }).type, 'limit-hit');
  assert.equal(adapters.claude.hookEvent({ hook_event_name: 'StopFailure', error_type: 'rate_limit' }).type, 'limit-hit');
  const failure = { hook_event_name: 'StopFailure', error: 'broken', transcript_path: '/fixture/claude.jsonl' };
  assert.deepEqual(adapters.claude.hookEvent(failure), {
    type: 'turn-failed', error: 'broken', transcript_path: failure.transcript_path, payload: failure,
  });
  const state = makeTempSync('wc-statusline-');
  fs.writeFileSync(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: 1 }));
  const payload = JSON.stringify({ model: { display_name: 'opus' }, rate_limits: { five_hour: { used_percentage: 42, resets_at: 1800000000 } } });
  const result = spawnSync(path.join(__dirname, '../statusline.sh'), ['claude', 'wc-test-lead'], { input: payload, encoding: 'utf8', env: { ...process.env, WHEELCHAIR_STATE_DIR: state, WHEELCHAIR_SESSION_TOKEN: 'test' } });
  assert.equal(result.status, 0); assert.equal(result.stdout.trim(), 'opus · 5h 42%');
  assert.equal(fs.readdirSync(path.join(state, 'spool/events')).length, 1);
});
test('captured login screens parse wrapped URLs and device codes', () => {
  const fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures/login', name), 'utf8');
  const claude = adapters.claude.parseLogin(fixture('claude.txt'));
  assert.equal(claude.wantsCode, true); assert.match(claude.url, /code_challenge=AAA/); assert.ok(claude.url.endsWith('BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB'));
  assert.deepEqual(adapters.claude.loginPrompt(fixture('claude-menu.txt')), ['Enter']);
  assert.equal(adapters.claude.loginPrompt(fixture('claude.txt')), null);
  assert.equal(adapters.claude.parseLogin(fixture('claude-menu.txt')), null);
  assert.deepEqual(adapters.codex.parseLogin(fixture('codex.txt')), { url: 'https://auth.openai.com/codex/device', code: 'ABCD-12345', wantsCode: false });
});
test('seed links instruction files and preserves existing Codex configuration', () => {
  const root = makeTempSync('wc-seed-');
  const prev = { CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, CODEX_HOME: process.env.CODEX_HOME };
  try {
    for (const [cli, env, name] of [['claude', 'CLAUDE_CONFIG_DIR', 'CLAUDE.md'], ['codex', 'CODEX_HOME', 'AGENTS.md']]) {
      const usual = path.join(root, cli + '-usual'), dir = path.join(root, cli); fs.mkdirSync(usual); fs.mkdirSync(dir);
      fs.writeFileSync(path.join(usual, name), 'instructions'); process.env[env] = usual;
      if (cli === 'codex') fs.writeFileSync(path.join(dir, 'config.toml'), 'existing');
      adapters[cli].seed(dir, cli); assert.equal(fs.readlinkSync(path.join(dir, name)), path.join(usual, name));
      if (cli === 'codex') assert.equal(fs.readFileSync(path.join(dir, 'config.toml'), 'utf8'), 'existing');
    }
  } finally { for (const k of Object.keys(prev)) { if (prev[k] === undefined) delete process.env[k]; else process.env[k] = prev[k]; } }
});
test('Codex maps both quota windows and reached flag', () => {
  const reading = adapters.codex.usageFrom({ payload: { rate_limits: { primary: { window_minutes: 300, used_percent: 100, resets_at: 1800000000 }, secondary: { window_minutes: 10080, used_percent: 23, resets_at: 1800100000 }, rate_limit_reached_type: 'primary' } } });
  assert.equal(reading.five_hour.used, 100); assert.equal(reading.week.used, 23); assert.equal(reading.reached, true);
});

test('Antigravity screens, hooks, binding and command', () => {
  const a = adapters.agy, fixture = name => fs.readFileSync(path.join(__dirname, 'fixtures/agy', name), 'utf8');
  for (const name of ['login-link-wrapped.txt', 'login-link-joined.txt']) {
    const pane = fixture(name).replace('[OAuth URL redacted]', 'https://accounts.google.com/oauth?abc=123');
    const sample = `${pane}\npaste the authorization code below`;
    const parsed = a.parseLogin(sample); assert.match(parsed.url, /^https:\/\/accounts\.google\.com\//); assert.equal(parsed.wantsCode, true);
  }
  const indentedWrap = [
    ' Your browser should open automatically. If not:',
    '',
    ' https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=123&code_challenge=AAA   ',
    ' BBB&code_challenge_method=S256&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback',
    ' &response_type=code&scope=openid+email&state=XYZ123',
    '',
    " If you aren't automatically redirected, paste the authorization code below:",
  ].join('\n');
  assert.deepEqual(a.parseLogin(indentedWrap), {
    url: 'https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=123&code_challenge=AAABBB&code_challenge_method=S256&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&response_type=code&scope=openid+email&state=XYZ123',
    code: null,
    wantsCode: true,
  });
  const unindentedWrap = 'https://accounts.google.com/o/oauth2/auth?a=1\n&b=2\n────────\nIf you want more';
  assert.deepEqual(a.parseLogin(unindentedWrap), {
    url: 'https://accounts.google.com/o/oauth2/auth?a=1&b=2',
    code: null,
    wantsCode: false,
  });
  const steps = { 'login-menu.txt': ['method', ['Enter']], 'onboard-1-theme.txt': ['theme', ['Enter']], 'onboard-2-data.txt': ['data', ['Enter', 'Down', 'Right', 'Enter']], 'onboard-3-trust.txt': ['trust', ['Enter']] };
  for (const [name, [step, keys]] of Object.entries(steps)) assert.deepEqual(a.loginPrompt(fixture(name)), { step, keys });
  for (const name of ['idle.txt', 'login-link-joined.txt']) assert.equal(a.loginPrompt(fixture(name)), null);
  for (const name of ['login-success.txt', 'onboard-1-theme.txt', 'onboard-2-data.txt', 'onboard-3-trust.txt']) {
    assert.equal(a.loginDone(fixture(name)), false); assert.equal(a.readyText({}, fixture(name)), false);
    assert.equal(a.loginDone(fixture(name) + '\n? for shortcuts'), false); assert.equal(a.readyText({}, fixture(name) + '\n? for shortcuts'), false);
  }
  assert.equal(a.loginDone(fixture('idle.txt')), true);
  assert.equal(a.loginDone(fixture('login-link-joined.txt')), false);
  assert.equal(a.readyText({}, fixture('idle.txt')), true);
  for (const name of ['permission-prompt.txt', 'trust-prompt.txt']) assert.equal(a.readyText({}, fixture(name)), false);
  assert.equal(a.promptText(fixture('permission-prompt.txt')), true); assert.equal(a.promptText(fixture('idle.txt')), false);
  const raw = name => JSON.parse(fixture(name));
  for (const name of ['stop.json', 'stop-tools.json']) assert.equal(a.hookEvent(raw(name)).type, 'turn-ended');
  assert.equal(a.hookEvent({ ...raw('stop.json'), terminationReason: 'max_steps_exceeded' }).type, 'turn-ended');
  assert.equal(a.hookEvent({ ...raw('stop.json'), terminationReason: 'error', error: 'quota' }).type, 'limit-hit');
  assert.equal(a.hookEvent({ ...raw('stop.json'), terminationReason: 'error', error: 'broken' }).type, 'turn-failed');
  assert.equal(a.hookEvent({ hookEventName: 'Other' }), null);
  const transcript = name => path.join(__dirname, 'fixtures/agy', name);
  const session = {}; assert.deepEqual(a.onTurnEnded(session, a.hookEvent({ ...raw('stop-tools.json'), transcriptPath: transcript('transcript.jsonl') })), { ignored: true });
  const fallback = {}; const fallbackEvent = a.hookEvent({ ...raw('stop-tools.json'), transcriptPath: transcript('transcript-tools.jsonl') });
  assert.notDeepEqual(a.onTurnEnded(fallback, fallbackEvent), { ignored: true });
  assert.equal(fallback.agy_conversation_id, fallbackEvent.conversation_id); assert.equal(fallback.source_transcript, fallbackEvent.agy_transcript);
  assert.deepEqual(a.onTurnEnded(session, a.hookEvent({ ...raw('stop-role.json'), transcriptPath: transcript('transcript.jsonl') })), { context_tokens: 9470 });
  assert.deepEqual(a.onTurnEnded(session, { conversation_id: 'different' }), { ignored: true });
  const ctx = { stateDir: '/state' }, base = { name: 'wc-test', effort: 'high' };
  // Auto mode's terminal sandbox blocks card.js and wc.js, so Antigravity always runs in bypass.
  const auto = a.command({ role: 'reviewer', model: 'model' }, { ...base, permission_mode: 'auto' }, '/work', ctx);
  assert.deepEqual(auto.settings, { trustedWorkspaces: ['/work'], queuedMessages: 'send-immediately' });
  assert.deepEqual(auto.argv, ['agy', '--settings', '/state/settings/wc-test.json', '--dangerously-skip-permissions', '--model', 'model', '--effort', 'high']);
  assert.deepEqual(a.command({}, { ...base, permission_mode: 'bypass' }, '/work', ctx).argv.slice(3, 4), ['--dangerously-skip-permissions']);
});

test('Antigravity hooks merge atomically and reject invalid JSON', () => {
  const home = makeTempSync('wc-agy-home-'), previous = process.env.HOME; process.env.HOME = home;
  try {
    const file = path.join(home, '.gemini/config/hooks.json'); adapters.agy.prepare();
    const wanted = JSON.parse(fs.readFileSync(file)); assert.ok(wanted.wheelchair.Stop);
    fs.writeFileSync(file, JSON.stringify({ another: { value: 1 } })); adapters.agy.prepare();
    assert.deepEqual(JSON.parse(fs.readFileSync(file)).another, { value: 1 });
    fs.writeFileSync(file, '{bad'); assert.throws(() => adapters.agy.prepare(), /Couldn't update Antigravity's hooks file/); assert.equal(fs.readFileSync(file, 'utf8'), '{bad');
  } finally { if (previous === undefined) delete process.env.HOME; else process.env.HOME = previous; }
});

test('Antigravity hook spools using the session environment', () => {
  const state = makeTempSync('wc-agy-hook-'), hook = path.join(__dirname, '../hook.sh');
  fs.writeFileSync(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: 1 }));
  const env = { ...process.env, WHEELCHAIR_STATE_DIR: state, WHEELCHAIR_SESSION_TOKEN: 'test', WHEELCHAIR_SESSION_NAME: 'wc-test-lead' };
  const input = fs.readFileSync(path.join(__dirname, 'fixtures/agy/stop-role.json'));
  assert.equal(spawnSync(hook, ['agy'], { env, input }).status, 0);
  const spool = path.join(state, 'spool/events'); assert.equal(JSON.parse(fs.readFileSync(path.join(spool, fs.readdirSync(spool)[0]))).session, 'wc-test-lead');
  delete env.WHEELCHAIR_SESSION_NAME; assert.equal(spawnSync(hook, ['agy'], { env, input }).status, 0);
  for (const cli of ['claude', 'codex']) assert.notEqual(spawnSync(hook, [cli], { env, input }).status, 0);
});

test('Claude idle usage parses windows, resets and rollover', () => {
  const parse = (result, now = '2026-11-16T20:00:00Z', num_turns = 0) => adapters.claude.parseUsage({ result, num_turns }, new Date(now));
  const sample = 'Current session: 42% used · resets Nov 16, 6:59pm (America/Los_Angeles)\nCurrent week (all models): 52% used · resets Nov 21, 2:59am (America/Los_Angeles)';
  assert.deepEqual(parse(sample), { five_hour: { used: 42, resets_at: '2026-11-17T02:59:00.000Z' }, week: { used: 52, resets_at: '2026-11-21T10:59:00.000Z' } });
  const detailed = 'Current session: 34% used · 3h 56m of 5h · resets Nov 16, 6:59pm (America/Los_Angeles)\nCurrent week (all models): 30% used · day 7 of 7 · resets Nov 21, 2:59am (America/Los_Angeles)\nCurrent week (Fable): 80% used · resets Nov 21, 2:59am (America/Los_Angeles)';
  assert.deepEqual(parse(detailed), { five_hour: { used: 34, resets_at: '2026-11-17T02:59:00.000Z' }, week: { used: 30, resets_at: '2026-11-21T10:59:00.000Z' } });
  assert.equal(parse('Current session: 100% used · resets Jan 1, 7pm (America/Los_Angeles)', '2026-12-31T23:00:00Z').five_hour.resets_at, '2027-01-02T03:00:00.000Z');
  assert.equal(parse('Current session: 100% used').reached, true);
  assert.equal(parse('Current session: 10% used').five_hour.resets_at, null);
  assert.throws(() => parse(sample, '2026-11-16T20:00:00Z', 1));
  assert.throws(() => parse('no windows'));
});
test('Codex idle usage maps rate limit response', () => {
  const parse = adapters.codex.parseUsage;
  const primary = { windowDurationMins: 10080, usedPercent: 52, resetsAt: 1800000000 };
  const secondary = { windowDurationMins: 300, usedPercent: 100, resetsAt: 1800001000 };
  const response = { result: { rateLimits: { primary, planType: 'pro' } } };
  assert.equal(parse(response).week.used, 52); assert.equal(parse(response).five_hour, null);
  response.result.rateLimits.secondary = secondary; response.result.rateLimits.rateLimitReachedType = 'primary';
  assert.equal(parse(response).five_hour.used, 100); assert.equal(parse(response).reached, true); assert.equal(parse(response).plan_type, 'pro');
  assert.throws(() => parse({ error: { message: 'bad' } }));
});
test('Antigravity usage parses Gemini model limits and ignores epoch resets', () => {
  const parse = adapters.agy.parseUsage;
  const sample = {
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [
          {
            name: 'Gemini Models',
            buckets: [
              { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.75, reset_time: '2026-12-05T01:52:30Z' },
              { id: 'gemini-5h', window: '5h', remaining_fraction: 0.6, reset_time: '2026-11-28T06:52:30Z' },
            ],
          },
          {
            name: 'Claude and GPT models',
            buckets: [
              { id: '3p-weekly', window: 'weekly', remaining_fraction: 0.1, reset_time: '2026-12-05T01:52:30Z' },
              { id: '3p-5h', window: '5h', remaining_fraction: 0, reset_time: '2026-11-28T06:52:30Z' },
            ],
          },
        ],
      },
    },
  };
  assert.deepEqual(parse(sample), {
    five_hour: { used: 40, resets_at: '2026-11-28T06:52:30.000Z' },
    week: { used: 25, resets_at: '2026-12-05T01:52:30.000Z' },
  });
  const epochAndFull = {
    status: 'SUCCESS',
    command: {
      name: 'usage',
      data: {
        groups: [{
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
            { id: 'gemini-5h', window: '5h', remaining_fraction: 0, reset_time: '2026-11-28T06:52:30Z' },
          ],
        }],
      },
    },
  };
  assert.deepEqual(parse(JSON.stringify(epochAndFull)), {
    five_hour: { used: 100, resets_at: '2026-11-28T06:52:30.000Z' },
    week: { used: 0, resets_at: null },
    reached: true,
  });
  assert.throws(() => parse({ status: 'ERROR', command: { name: 'usage', data: { groups: [] } } }));
  assert.throws(() => parse({ status: 'SUCCESS', command: { name: 'usage', data: { groups: [{ name: 'Claude and GPT models', buckets: [{ id: '3p-5h', window: '5h', remaining_fraction: 0.5, reset_time: '2026-11-28T06:52:30Z' }] }] } } }));
});

test('Antigravity sign-in evidence survives restart and advances only on distinct positive transitions', () => {
  const { SignInGeneration } = require('../lib/agy-sign-in');
  const dir = makeTempSync('agy-sign-in-'); let state = new SignInGeneration(dir), first = state.generation;
  state.observe(undefined); assert.equal(state.generation, first);
  state.observe('signed_out'); const signedOut = state.generation; assert.notEqual(signedOut, first);
  state.observe('signed_out'); assert.equal(state.generation, signedOut);
  state.start(); state.challenge(); state = new SignInGeneration(dir);
  state.observe('signed_in', true); const completed = state.generation; assert.notEqual(completed, signedOut);
  state.observe('signed_in', true); assert.equal(state.generation, completed);
  state.start(); state.observe('signed_in', true); assert.equal(state.generation, completed);
  state.start(); state.challenge(); state.observe('signed_in', true); assert.notEqual(state.generation, completed);
});

test('authenticated split usage and catalog routes retain legacy response and probe generation', async () => {
  const http = require('node:http'); const { MachineService } = require('../service');
  const root = makeTempSync('agy-usage-service-'), service = new MachineService({ stateDir: path.join(root, 'state') });
  const secret = path.join(root, 'secret'); fs.writeFileSync(secret, 'fixture'); service.config = { secret_file: secret };
  const adapter = adapters.agy, oldProbe = adapter.usageProbe, oldCatalog = adapter.modelCatalog, oldSplit = adapter.splitQuotas, oldLogin = adapter.loginStatus;
  let release; const waiting = new Promise(resolve => { release = resolve; }); let observed;
  adapter.splitQuotas = { defaultPool: 'gemini', pools: ['gemini', 'third-party'] }; adapter.loginStatus = () => ({ login_observation: 'signed_in', logged_in: true });
  adapter.usageProbe = async (dir, options) => { observed = options; if (options.split_quotas) { await waiting; return { pools: { gemini: { state: 'present', five_hour: { used: 25, resets_at: null } }, 'third-party': { state: 'absent' } } }; } return { five_hour: { used: 30, resets_at: null } }; };
  adapter.modelCatalog = async () => [{ value: 'claude-test', label: 'Claude test', efforts: [] }];
  const server = http.createServer((req, res) => service.handle(req, res)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const api = async (url, input, secretValue = 'fixture') => { const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`, { method: 'POST', headers: { 'x-wheelchair-machine-secret': secretValue, 'content-type': 'application/json' }, body: JSON.stringify(input) }); return { status: response.status, body: await response.json() }; };
  try {
    const input = { account: 'default-gemini', cli: 'agy', dir: null };
    assert.equal((await api('/v1/model-catalog', input, 'wrong')).status, 401);
    assert.deepEqual((await api('/v1/model-catalog', input)).body, { state: 'known', models: [{ value: 'claude-test', label: 'Claude test', efforts: [] }] });
    assert.equal((await api('/v1/usage', input)).body.reading.five_hour.used, 30);
    const generation = service.signInGeneration.generation;
    const split = api('/v1/usage', { ...input, split_quotas: 1 });
    while (!observed?.split_quotas) await new Promise(resolve => setImmediate(resolve));
    service.signInGeneration.observe('signed_out'); release();
    const result = await split; assert.equal(result.status, 200); assert.equal(result.body.sign_in_generation, generation);
    assert.deepEqual(result.body.pools, { gemini: { state: 'present', five_hour: { used: 25, resets_at: null } }, 'third-party': { state: 'absent' } });
  } finally { release(); await new Promise(resolve => server.close(resolve)); adapter.usageProbe = oldProbe; adapter.splitQuotas = oldSplit; adapter.loginStatus = oldLogin; if (oldCatalog === undefined) delete adapter.modelCatalog; else adapter.modelCatalog = oldCatalog; }
});

test('machine login challenge survives restart and completed login advances generation once', async () => {
  const { MachineService } = require('../service'); const root = makeTempSync('agy-login-service-');
  const adapter = adapters.agy; const saved = { resolveCli: adapter.resolveCli, prepare: adapter.prepare, loginStatus: adapter.loginStatus, splitQuotas: adapter.splitQuotas };
  adapter.resolveCli = () => 'fixture'; adapter.prepare = () => {}; adapter.splitQuotas = { defaultPool: 'gemini', pools: ['gemini', 'third-party'] };
  let pane = 'https://accounts.google.com/oauth?fixture=1\npaste the authorization code below';
  let observation = 'signed_out'; adapter.loginStatus = () => ({ logged_in: observation === 'signed_in', login_observation: observation });
  const make = () => { const m = new MachineService({ stateDir: root }); m.tmux = args => ({ ok: true, stdout: args[0] === 'capture-pane' ? pane : '', stderr: '' }); m.liveTmux = () => new Set(['wc-login-default-gemini']); return m; };
  try {
    let machine = make(); const before = machine.signInGeneration.generation;
    await machine.startLogin({ account: 'default-gemini', cli: 'agy', dir: null });
    assert.equal(machine.loginState('default-gemini').state, 'waiting');
    machine = make(); observation = 'signed_in'; pane = '? for shortcuts';
    machine.liveTmux = () => new Set();
    machine.tmux = () => ({ ok: false, stdout: '', stderr: '' });
    assert.equal(machine.loginState('default-gemini').state, 'done');
    const after = machine.signInGeneration.generation; assert.notEqual(after, before);
    assert.equal(machine.loginState('default-gemini').state, 'done'); assert.equal(machine.signInGeneration.generation, after);
    machine = make(); assert.equal(machine.signInGeneration.generation, after);
  } finally { Object.assign(adapter, saved); }
});
