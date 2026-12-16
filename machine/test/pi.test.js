'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir');
const pi = require('../../connectors/pi/machine.js');
const { MachineService } = require('../service');
test('Pi command writes an extension and applies reviewer and account settings', () => {
  const root = makeTempSync('pi-adapter-');
  const session = { name: 'wc-test-worker', cli_session_id: '123' };
  const context = { stateDir: root, promptPath: '/prompt' };
  const command = pi.command({ role: 'worker', model: 'openrouter/auto' }, session, root, context);
  assert.deepEqual(command.argv.slice(1, 7), ['--provider', 'openrouter', '--model', 'openrouter/auto', '--session-id', '123']);
  assert.match(fs.readFileSync(command.argv[command.argv.indexOf('-e') + 1], 'utf8'), /agent_settled/);
  assert.deepEqual(pi.command({ role: 'reviewer' }, session, root, context).argv.slice(-2), ['--tools', 'read,grep,find,ls']);
  assert.deepEqual(pi.loginEnv(null), {}); assert.deepEqual(pi.loginEnv(root), { PI_CODING_AGENT_DIR: root });
  assert.equal(pi.firstMessage({ brief: 'brief' }), 'brief');
  assert.equal(pi.readyText({}, 'escape interrupt · ctrl+c/ctrl+d clear/exit\n─────\n─────\nopenrouter/auto • medium'), true);
  assert.equal(pi.readyText({}, 'escape interrupt · ctrl+c/ctrl+d clear/exit Trust project folder?'), false);
});
// The 120x28 layout is from the isolated offline Pi probe described in T8;
// the second is the saved Pi 1.5.2 capture in openrouter-harness/samples/screens.
test('Pi manual resumption requires the current focused empty editor', async t => {
  const rule = '─'.repeat(120);
  const rows = [...Array(23).fill(''), rule, '', rule, '/scratch', '0.0%/2.0M (auto)                                        openrouter/auto • medium'];
  const pane = rows.join('\n') + '\n';
  const screen = { cursorX: 0, cursorY: 24, paneHeight: 28, inMode: false };
  const yes = { focused: true, empty: true };
  const no = { focused: false, empty: false };
  const observe = (text, options = screen) => pi.manualResumeComposer({}, text, options);
  const savedRows = fs.readFileSync(path.join(__dirname, '../../docs/plans/openrouter-harness/samples/screens/agent-agent.txt'), 'utf8')
    .replace(/\n$/, '').split('\n');
  savedRows[savedRows.length - 2] = '/scratch'; // The archived sample redacts its cwd.
  const saved = savedRows.join('\n') + '\n';
  const savedScreen = { ...screen, paneHeight: savedRows.length, cursorY: savedRows.length - 4 };
  const change = (index, text) => rows.map((row, i) => i === index ? text : row).join('\n') + '\n';
  const cases = [
    ['offline empty editor', pane, screen, yes],
    ['scrolled saved editor', saved, savedScreen, yes],
    ['auto-compaction disabled', change(27, '0.0%/2.0M     openrouter/auto • medium'), screen, yes],
    ['non-reasoning model', change(27, '0.0%/32k (auto)     openrouter/plain-model'), screen, yes],
    ['unknown context usage and prefixed model', change(27, '?/2.0M     (openrouter) auto • thinking off'), screen, yes],
    ['whitespace at Home', change(24, '   '), screen, yes],
    ['visible single-line draft', change(24, 'draft text'), { ...screen, cursorX: 10 }, no],
    ['visible draft with cursor at Home', change(24, 'draft text'), screen, no],
    ['blank-looking spaces with nonzero cursor', pane, { ...screen, cursorX: 3 }, no],
    ['multiple blank editor rows', [...rows.slice(0, 24), '', ...rows.slice(24)].join('\n') + '\n', { ...screen, paneHeight: 29, cursorY: 24 }, no],
    ['multi-line draft', [...rows.slice(0, 24), 'first', 'second', ...rows.slice(25)].join('\n') + '\n', { ...screen, paneHeight: 29, cursorY: 25, cursorX: 6 }, no],
    ['missing top rule', change(23, ''), screen, no],
    ['missing bottom rule', change(25, ''), screen, no],
    ['misaligned rules', change(25, '─'.repeat(119)), screen, no],
    ['busy border', change(23, '── Working ──'), screen, no],
    ['missing cwd', change(26, ''), screen, no],
    ['missing model', change(27, ''), screen, no],
    ['stale footer followed by overlay', pane + 'Choose model\n', { ...screen, paneHeight: 29 }, no],
    ['overlay covers editor', change(24, 'Choose model'), screen, no],
    ['overlay covers footer', change(27, 'Choose model'), screen, no],
    ['cursor outside editor', pane, { ...screen, cursorY: 22 }, no],
    ['missing cursor', pane, { ...screen, cursorY: undefined }, no],
    ['missing mode', pane, { ...screen, inMode: undefined }, no],
    ['copy mode', pane, { ...screen, inMode: true }, no],
    ['height mismatch or history', pane, { ...screen, paneHeight: 29 }, no],
    ['missing viewport', '', screen, no],
    ['missing screen', pane, null, no],
    ['partial viewport', rows.slice(23).join('\n') + '\n', screen, no],
  ];
  for (const [name, text, options, expected] of cases) await t.test(name, () => assert.deepEqual(observe(text, options), expected));
});

test('login status checks presence without returning credentials', () => {
  const dir = makeTempSync('pi-auth-'); assert.equal(pi.loginStatus(dir).logged_in, false);
  fs.writeFileSync(path.join(dir, 'auth.json'), JSON.stringify({ openrouter: { key: 'sk-or-v1-0000synthetic0000' } }));
  assert.equal(pi.loginStatus(dir).logged_in, true); assert.doesNotMatch(JSON.stringify(pi.loginStatus(dir)), /sk-or-/);
});
test('Pi binds by session id and redacts kept lines', async () => {
  const root = makeTempSync('pi-copy-'); const file = path.join(root, 'sessions', 'work', 'time_123.jsonl'); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '{"text":"sk-or-v1-0000synthetic0000"}\n');
  const session = { name: 'wc-test-worker', thread_id: 'test', cli: 'pi', cli_session_id: '123' };
  assert.equal(await pi.findTranscript(session, root), file);
  const machine = Object.create(MachineService.prototype); machine.stateDir = root; machine.sessions = { [session.name]: session }; machine.persistSessions = async () => {};
  await machine.copyTranscript(session, file); assert.doesNotMatch(fs.readFileSync(session.transcript_path, 'utf8'), /sk-or-/);
});
test('orphaned Pi pane is marked lost after restart', async () => {
  const machine = new MachineService({ stateDir: makeTempSync('pi-recovery-') }); machine.liveTmux = () => new Set(['wc-abc-worker']); machine.persistSessions = async () => {}; machine.tmux = args => ({ ok: true, stdout: args[0] === 'capture-pane' ? fs.readFileSync(path.join(__dirname, '../../docs/plans/openrouter-harness/samples/screens/agent-agent.txt'), 'utf8') : '/tmp' });
  await machine.recoverFromTmux(); assert.equal(machine.sessions['wc-abc-worker'].end_reason, 'Lost track of this Pi session after a machine restart; restart it');
});

test('wrapped key is joined and redacted in agent pane', () => {
  const machine = new MachineService({ stateDir: makeTempSync('pi-pane-') }); const name = 'wc-test-worker'; machine.sessions[name] = { name, cli: 'pi' };
  machine.tmux = args => ({ ok: true, stdout: args.includes('-J') ? ['sk-or-v1-0000', 'synthetic0000'].join('') : ['sk-or-v1-0000', 'synthetic0000'].join('\n') }); assert.equal(machine.pane(name, true), '[redacted key]');
});


test('Pi argv carries --thinking only when the session has an effort', () => {
  const root = makeTempSync('pi-thinking-');
  const context = { stateDir: root, promptPath: '/prompt' };
  const high = pi.command({ role: 'worker' }, { name: 'wc-test-worker', cli_session_id: '123', effort: 'high' }, root, context).argv;
  assert.equal(high[high.indexOf('--thinking') + 1], 'high');
  assert.equal(pi.command({ role: 'worker' }, { name: 'wc-test-worker', cli_session_id: '123', effort: null }, root, context).argv.includes('--thinking'), false);
  assert.equal(pi.command({ role: 'worker' }, { name: 'wc-test-worker', cli_session_id: '123' }, root, context).argv.includes('--thinking'), false);
});
test('Pi role prompts and reviewer tools are passed in argv', () => {
  const root = makeTempSync('pi-roles-');
  for (const role of ['lead', 'sub-lead', 'worker', 'reviewer', 'verifier', 'mapper', 'designer']) {
    const promptPath = `/prompts/${role}`;
    const argv = pi.command({ role }, { name: 'wc-test-worker', cli_session_id: '123' }, root, { stateDir: root, promptPath }).argv;
    const prompt = argv.indexOf('--append-system-prompt');
    assert.notEqual(prompt, -1); assert.equal(argv[prompt + 1], promptPath);
    const tools = argv.indexOf('--tools');
    if (role === 'reviewer') { assert.notEqual(tools, -1); assert.equal(argv[tools + 1], 'read,grep,find,ls'); }
    else assert.equal(tools, -1);
  }
});

test('Pi busy input border is not ready', () => {
  const ready = 'escape interrupt · ctrl+c/ctrl+d clear/exit\n─────\n─────\nopenrouter/auto • medium';
  assert.equal(pi.readyText({}, ready), true);
  assert.equal(pi.readyText({}, ready.replace('─────', '── ⠏ Working ──')), false);
});

test('Pi ignores usage-like hook events', async () => {
  const connectors = require('../../connectors');
  assert.equal(connectors.manifest('pi').capabilities.usageEvents, false);
  assert.equal(Object.hasOwn(pi, 'usageFrom'), false);
  const machine = new MachineService({ stateDir: makeTempSync('pi-usage-') });
  const name = 'wc-test-worker';
  machine.sessions[name] = { name, cli: 'pi', status: 'ready' };
  const events = []; machine.emitEvent = async event => events.push(event);
  for (const payload of ['', 'escape interrupt · ctrl+c/ctrl+d clear/exit\n─────\nopenrouter/auto • medium', '── ⠏ Working ──', 'random 100%', { rate_limits: { five_hour: { used_percentage: 100 } } }]) {
    assert.deepEqual(await machine.hook(name, { type: 'usage-source', payload }), { ignored: true });
    assert.equal(machine.sessions[name].last_reading, undefined);
  }
  assert.deepEqual(events, []);
});

test('Pi login status ignores the environment key', () => {
  const dir = makeTempSync('pi-no-auth-'); const old = process.env.OPENROUTER_API_KEY;
  try {
    process.env.OPENROUTER_API_KEY = 'sk-or-v1-0000synthetic0000';
    const status = pi.loginStatus(dir);
    assert.equal(status.logged_in, false); assert.doesNotMatch(JSON.stringify(status), /sk-or-/);
  } finally { if (old === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = old; }
});

test('registered Pi session survives restart and forwards a later settled hook', async () => {
  const root = makeTempSync('pi-restart-'); const name = 'wc-test-worker';
  const original = new MachineService({ stateDir: root });
  original.sessions[name] = { name, cli: 'pi', role: 'worker', thread_id: 'test', status: 'ready', token: 'synthetic', cli_session_id: '123', account_dir: root };
  await original.persistSessions();
  const machine = new MachineService({ stateDir: root, host: '127.0.0.1', port: 0 });
  machine.liveTmux = () => new Set([name]); machine.tmux = () => ({ ok: true, stdout: fs.readFileSync(path.join(__dirname, '../../docs/plans/openrouter-harness/samples/screens/agent-agent.txt'), 'utf8') });
  machine.checkVersion = () => {}; machine.screens.startup = async () => {};
  await machine.init();
  assert.equal(machine.sessions[name].status, 'ready'); assert.equal(machine.sessions[name].end_reason, undefined);
  const events = []; machine.emitEvent = async event => events.push(event);
  await machine.hook(name, pi.hookEvent({ hook_event_name: 'agent_settled', turn: 1, entry_id: 'a1' }));
  assert.equal(events.length, 1); assert.equal(events[0].type, 'turn-ended'); assert.equal(events[0].entry_id, 'a1');
});

test('Pi waits for every startup download to complete', () => {
  const ready = 'escape interrupt · ctrl+c/ctrl+d clear/exit\n─────\nopenrouter/auto • medium';
  const download = 'fd not found. Downloading...';
  assert.equal(pi.readyText({}, `${download}\n${ready}`), false);
  assert.equal(pi.readyText({}, `${download}\nfd installed to /tmp/fake/fd\n${ready}`), true);
  assert.equal(pi.readyText({}, `${download}\nFailed to download fd: fetch failed\n${ready}`), true);
  assert.equal(pi.readyText({}, `${download}\nfd installed to /tmp/fake/fd\nrg not found. Downloading...\n${ready}`), false);
});

test('Pi version probe gates old versions and caches by executable mtime', async () => {
  const dir = makeTempSync('pi-version-'), file = path.join(dir, 'pi'), old = process.env.PATH;
  let tick = Date.now();
  const version = value => { fs.writeFileSync(file, `#!/bin/sh\nif [ x$1 = xload-buffer ]; then cat >/dev/null; fi\n${value ? `echo ${value}` : 'exit 1'}\n`, { mode: 0o755 }); tick += 2000; fs.utimesSync(file, tick / 1000, tick / 1000); };
  try {
    process.env.PATH = `${dir}:${old}`;
    const machine = new MachineService({ stateDir: dir });
    version('1.5.1'); await machine.checkVersion('pi');
    assert.equal(machine.cliStatus('pi').problem, 'Pi 1.5.2 or newer is needed (found 1.5.1)');
    await assert.rejects(machine.startNamed({ cli: 'pi' }, 'wc-test-worker'), /Pi 1.5.2 or newer/);
    for (const v of ['1.5.2', '1.5.9']) { version(v); await machine.checkVersion('pi'); assert.equal(machine.cliStatus('pi').warning, undefined); assert.equal(machine.cliStatus('pi').problem, undefined); }
    version('1.6.0'); await machine.checkVersion('pi'); assert.match(machine.cliStatus('pi').warning, /Pi 1.6.0 is newer/);
    version(null); await machine.checkVersion('pi'); assert.equal(machine.cliStatus('pi').warning, "Pi's version couldn't be read. If OpenRouter agents fail, this may be why.");
  } finally { process.env.PATH = old; }
});

test('Pi failure notes use the persisted launch version and startup exits have a reason', async () => {
  const root = makeTempSync('pi-version-session-'), name = 'wc-test-worker';
  const first = new MachineService({ stateDir: root });
  first.sessions[name] = { name, cli: 'pi', thread_id: 'test', status: 'starting', pi_version: '1.5.2' };
  await first.persistSessions();
  const machine = new MachineService({ stateDir: root });
  machine.sessions = JSON.parse(fs.readFileSync(machine.sessionsPath, 'utf8'));
  machine.liveTmux = () => new Set(); machine.pane = () => { throw new Error('gone'); };
  await machine.checkReady(machine.sessions[name]);
  assert.equal(machine.sessions[name].end_reason, 'Pi exited before it was ready');
  assert.equal(JSON.parse(fs.readFileSync(machine.sessionsPath, 'utf8'))[name].end_reason, 'Pi exited before it was ready');
  for (const [version, expected] of [['1.5.2', 'failure'], ['1.6.0', 'failure Pi 1.6.0 is newer than the version wheelchair was tested with (1.5.2); that may be the cause.'], [null, "failure Pi's version couldn't be read; that may be the cause."]]) {
    machine.sessions[name].pi_version = version;
    const events = []; machine.emitEvent = async e => events.push(e);
    await machine.hook(name, { type: 'turn-failed', error: 'failure' });
    assert.equal(events[0].error, expected);
  }
});

test('Pi launch records tested version across restart and allows newer version', async () => {
  const root = makeTempSync('pi-launch-version-'), bin = path.join(root, 'bin'), file = path.join(bin, 'pi'), old = process.env.PATH;
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'systemd-run'), '#!/bin/sh\nif [ x$1 = xload-buffer ]; then cat >/dev/null; fi\nexit 1\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'tmux'), '#!/bin/sh\nif [ x$1 = xload-buffer ]; then cat >/dev/null; fi\nexit 0\n', { mode: 0o755 });
  let tick = Date.now();
  const version = value => { fs.writeFileSync(file, `#!/bin/sh\nif [ x$1 = xload-buffer ]; then cat >/dev/null; fi\necho ${value}\n`, { mode: 0o755 }); tick += 2000; fs.utimesSync(file, tick / 1000, tick / 1000); };
  try {
    process.env.PATH = `${bin}:/usr/bin:/bin`;
    const machine = new MachineService({ stateDir: root }); machine.win = null;
    machine.config = { host: '127.0.0.1', port: 0 }; machine.createWorktree = async () => ({ worktree: root }); machine.checkReady = async () => {};
    version('1.5.2');
    const input = { cli: 'pi', role: 'worker', thread_id: 'test', token: 'token', role_prompt: 'rules' };
    const session = await machine.start(input);
    assert.equal(machine.sessions[session.name].pi_version, '1.5.2');
    version('1.6.0');
    const restarted = new MachineService({ stateDir: root }); restarted.win = null;
    restarted.sessions = JSON.parse(fs.readFileSync(restarted.sessionsPath, 'utf8'));
    await restarted.checkVersion('pi'); assert.match(restarted.cliStatus('pi').warning, /1.6.0/);
    const events = []; restarted.emitEvent = async e => events.push(e);
    await restarted.hook(session.name, { type: 'turn-failed', error: 'failure' }); assert.equal(events[0].error, 'failure');
    machine.createWorktree = async () => ({ worktree: root });
    const newer = await machine.start({ ...input, thread_id: 'newer' });
    assert.equal(machine.sessions[newer.name].pi_version, '1.6.0');
  } finally { process.env.PATH = old; }
});

test('Pi warns that project tools, including Windows-side ones, are not loaded', () => {
  const root = makeTempSync('pi-adapter-mcp-');
  const session = { name: 'wc-test-worker', cli_session_id: '123' };
  const mcp = { names: ['unity'] };
  assert.deepEqual(pi.command({ role: 'worker' }, session, root, { stateDir: root, promptPath: '/prompt', tools: true, mcp }).warnings, [{ names: ['unity'], text: "project tools aren't supported on Pi yet; this agent runs without them" }]);
  assert.equal(pi.command({ role: 'reviewer' }, session, root, { stateDir: root, promptPath: '/prompt', tools: false, mcp }).warnings, undefined);
  assert.equal(pi.command({ role: 'worker' }, session, root, { stateDir: root, promptPath: '/prompt', tools: true, mcp: { names: [] } }).warnings, undefined);
});

test('Pi login_observation and tool_observation distinguish signed_in, signed_out, ready, outdated, missing and unknown', async t => {
  const missingDir = path.join(makeTempSync('pi-missing-'), 'absent');
  assert.equal(pi.loginStatus(missingDir).login_observation, 'signed_out');
  const emptyAuthDir = makeTempSync('pi-empty-auth-');
  fs.writeFileSync(path.join(emptyAuthDir, 'auth.json'), '{}');
  assert.equal(pi.loginStatus(emptyAuthDir).login_observation, 'signed_out');
  const validAuthDir = makeTempSync('pi-valid-auth-');
  fs.writeFileSync(path.join(validAuthDir, 'auth.json'), JSON.stringify({ openrouter: { key: 'sk-or-v1-0000synthetic0000' } }));
  assert.equal(pi.loginStatus(validAuthDir).login_observation, 'signed_in');
  const badJsonDir = makeTempSync('pi-bad-json-');
  fs.writeFileSync(path.join(badJsonDir, 'auth.json'), '{bad');
  assert.equal('login_observation' in pi.loginStatus(badJsonDir), false);
  fs.writeFileSync(path.join(badJsonDir, 'auth.json'), 'null');
  assert.equal('login_observation' in pi.loginStatus(badJsonDir), false);
  for (const invalidEntry of [null, 123, [], {}, { key: '' }, { key: 123 }, 'sk-or-v1-0000synthetic0000']) {
    fs.writeFileSync(path.join(badJsonDir, 'auth.json'), JSON.stringify({ openrouter: invalidEntry }));
    const status = pi.loginStatus(badJsonDir);
    assert.equal(status.logged_in, true);
    assert.equal(status.authenticated, true);
    assert.equal('login_observation' in status, false);
  }

  const bin = makeTempSync('pi-obs-bin-'), file = path.join(bin, 'pi'), old = process.env.PATH;
  try {
    const badShBin = makeTempSync('pi-badsh-');
    fs.writeFileSync(path.join(badShBin, 'sh'), '#!/bin/sh\nexit 2\n', { mode: 0o755 });
    process.env.PATH = badShBin;
    const machine = Object.create(MachineService.prototype);
    assert.deepEqual(machine.cliStatus('pi', { logged_in: false }), { installed: false, logged_in: false });

    fs.writeFileSync(path.join(badShBin, 'sh'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    assert.deepEqual(machine.cliStatus('pi', { logged_in: false }), { installed: false, logged_in: false });

    process.env.PATH = `${bin}:/usr/bin:/bin`;
    assert.deepEqual(machine.cliStatus('pi', { logged_in: false }), { installed: false, logged_in: false, tool_observation: 'missing' });

    fs.writeFileSync(file, '#!/bin/sh\necho 1.5.1\n', { mode: 0o755 });
    const pending = machine.cliStatus('pi', { logged_in: true });
    assert.equal(pending.installed, true);
    assert.equal('tool_observation' in pending, false);
    await machine.checkVersion('pi');
    const outdated = machine.cliStatus('pi', { logged_in: true });
    assert.equal(outdated.tool_observation, 'outdated');
    assert.equal(outdated.logged_in, false);

    fs.writeFileSync(file, '#!/bin/sh\necho 1.5.2\n', { mode: 0o755 });
    fs.utimesSync(file, new Date(), new Date(Date.now() + 2000));
    await machine.checkVersion('pi');
    assert.equal(machine.cliStatus('pi', { logged_in: true }).tool_observation, 'ready');

    fs.writeFileSync(file, '#!/bin/sh\necho 1.6.0\n', { mode: 0o755 });
    fs.utimesSync(file, new Date(), new Date(Date.now() + 4000));
    await machine.checkVersion('pi');
    const newer = machine.cliStatus('pi', { logged_in: true });
    assert.equal(newer.tool_observation, 'ready');
    assert.match(newer.warning, /1\.6\.0/);

    fs.writeFileSync(file, '#!/bin/sh\necho 1.5.2\nexit 1\n', { mode: 0o755 });
    fs.utimesSync(file, new Date(), new Date(Date.now() + 6000));
    await machine.checkVersion('pi');
    const failed = machine.cliStatus('pi', { logged_in: true });
    assert.equal(failed.installed, true);
    assert.equal('tool_observation' in failed, false);

    fs.writeFileSync(file, '#!/bin/sh\necho bad-version\n', { mode: 0o755 });
    fs.utimesSync(file, new Date(), new Date(Date.now() + 8000));
    await machine.checkVersion('pi');
    const malformed = machine.cliStatus('pi', { logged_in: true });
    assert.equal(malformed.installed, true);
    assert.equal('tool_observation' in malformed, false);
  } finally { process.env.PATH = old; }
  void t;
});

test('Pi omits explicit evidence for a leading-zero version while preserving legacy status', () => {
  const status = pi.piVersionStatus('1.5.02', { logged_in: true });
  assert.equal(status.tool_observation, undefined); assert.equal(status.version, '1.5.02'); assert.equal(status.logged_in, true);
  assert.equal(pi.piVersionStatus('1.5.2', { logged_in: true }).tool_observation, 'ready');
  assert.equal(pi.piVersionStatus('1.5.1', { logged_in: true }).tool_observation, 'outdated');
});
