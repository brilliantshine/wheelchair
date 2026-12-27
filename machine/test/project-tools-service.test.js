'use strict';
// Keep service instances independent of the host's WSL and interop setup.
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { MachineService } = require('../service');
const agy = require('../../connectors/agy/machine.js');

test('project tools launch privately and stale Antigravity files are swept', async () => {
  const root = await makeTemp('project-tools-service-'), bin = path.join(root, 'bin'), state = path.join(root, 'state'), work = path.join(root, 'work'), log = path.join(root, 'commands');
  await fsp.mkdir(bin); await fsp.mkdir(work);
  const script = `#!/bin/sh
printf '%s %s\n' "$(basename "$0")" "$*" >> "$FAKE_TOOLS_LOG"
case "$(basename "$0"):$1" in
  systemd-run:*) exit 1;;
  tmux:new-session|tmux:respawn-pane)
    case "$*" in
      *agy*) printf '────────────────────────────────\\n> \\n────────────────────────────────\\n? for shortcuts\\n' > '${root}/idle' ;;
      *) printf '› Ask Codex to do anything\\n? for shortcuts\\n' > '${root}/idle' ;;
    esac
    rm -f '${root}/pane' ;;
  tmux:load-buffer) cat > '${root}/buf' ;;
  tmux:paste-buffer)
    buf=$(tr '\\n' ' ' < '${root}/buf' | cut -c1-80)
    if grep -q '^> ' '${root}/idle' 2>/dev/null; then
      printf '────────────────────────────────\\n> %s\\n────────────────────────────────\\n? for shortcuts\\n' "$buf" > '${root}/pane'
    else
      printf '› %s\\n? for shortcuts\\n' "$buf" > '${root}/pane'
    fi ;;
  tmux:send-keys)
    case " $* " in *" Enter "*)
      if grep -q '^> ' '${root}/idle' 2>/dev/null; then
        printf 'Working...\\nesc to cancel\\n' > '${root}/pane'
      else
        rm -f '${root}/pane'
      fi ;; esac ;;
  tmux:capture-pane)
    if [ -f '${root}/pane' ]; then cat '${root}/pane'
    elif [ -f '${root}/idle' ]; then cat '${root}/idle'
    else printf '› Ask Codex to do anything\\n? for shortcuts\\n'
    fi ;;
  git:*) echo deadbeef;;
esac
`;
  for (const name of ['git', 'tmux', 'systemd-run']) await fsp.writeFile(path.join(bin, name), script, { mode: 0o755 });
  const oldPath = process.env.PATH, oldLog = process.env.FAKE_TOOLS_LOG, oldPrepare = agy.prepare, oldError = console.error, lines = [];
  process.env.PATH = `${bin}:${oldPath}`; process.env.FAKE_TOOLS_LOG = log; agy.prepare = () => {}; console.error = (...args) => lines.push(args.join(' '));
  const service = new MachineService({ win: noWsl, stateDir: state, host: '127.0.0.1', port: 0, handoffSettleMs: 0, pasteLandTimeoutMs: 500, pasteStableMs: 0, pastePollMs: 10 });
  try {
    await service.init();
    await fsp.writeFile(path.join(work, '.mcp.json'), JSON.stringify({ mcpServers: { gh: { type: 'http', url: 'https://example.test/?x=secret', headers: { Authorization: 'Bearer ${TOK}', 'X-Literal': 'literal-secret' } }, local: { command: 'runner', args: ['https://example.test/secret'] } } }));
    const start = (name, cli, role = 'worker') => service.start({
      name, cli, role, thread_id: name, token: 'token', worktree: work,
      ...(cli === 'agy' ? { model: 'gemini-3-pro' } : {}),
    });
    const codex = await start('wc-codex-worker', 'codex');
    const overrides = codex.command.filter(arg => arg.startsWith('mcp_servers.project_'));
    assert.ok(overrides.length > 0); assert.ok(overrides.every(arg => arg.endsWith('=<redacted>')));
    const commands = await fsp.readFile(log, 'utf8');
    assert.match(commands, /--description=wheelchair wc-codex-worker/); assert.match(commands, /literal-secret/); assert.match(commands, /example.test\/secret/); assert.match(commands, /TOK/);
    assert.doesNotMatch(JSON.stringify(codex.command), /literal-secret/); assert.doesNotMatch(await fsp.readFile(path.join(state, 'sessions.json'), 'utf8'), /literal-secret/); assert.doesNotMatch(lines.join('\n'), /literal-secret/);
    // Antigravity cannot pass the bearer variable, so use a literal header for this launch.
    await fsp.writeFile(path.join(work, '.mcp.json'), JSON.stringify({ mcpServers: { gh: { type: 'http', url: 'https://example.test', headers: { 'X-Literal': 'literal-secret' } } } }));
    const name = 'wc-agy/worker', agent = await start(name, 'agy'), dir = path.join(state, 'agy-tools', encodeURIComponent(name)), plugin = path.join(dir, '.agents/plugins/wheelchair-project');
    assert.ok(agent.command.includes('--add-dir')); assert.ok(agent.command.includes(dir));
    for (const d of [path.join(state, 'agy-tools'), dir, path.join(dir, '.agents'), path.join(dir, '.agents/plugins'), plugin]) assert.equal(fs.statSync(d).mode & 0o777, 0o700);
    for (const file of ['plugin.json', 'mcp_config.json']) assert.equal(fs.statSync(path.join(plugin, file)).mode & 0o777, 0o600);
    assert.match(fs.readFileSync(path.join(plugin, 'mcp_config.json'), 'utf8'), /literal-secret/); assert.doesNotMatch(JSON.stringify(agent.command), /literal-secret/); assert.doesNotMatch(lines.join('\n'), /literal-secret/);
    const reviewer = await start('wc-reviewer', 'agy', 'reviewer'); assert.ok(!reviewer.command.includes('--add-dir')); assert.ok(!fs.existsSync(path.join(state, 'agy-tools', 'wc-reviewer')));
    assert.doesNotMatch(MachineService.prototype.sweepAgyTools.toString(), /await/);
    const base = path.join(state, 'agy-tools'), old = new Date(Date.now() - 120000);
    for (const entry of ['wc-dead', 'wc-live', 'wc-starting', 'wc-young', '%broken', '%fresh', encodeURIComponent('wc-dot.name-worker'), encodeURIComponent('wc-other.name-worker')]) fs.mkdirSync(path.join(base, entry));
    for (const entry of ['wc-dead', 'wc-live', 'wc-starting', '%broken', encodeURIComponent(name), encodeURIComponent('wc-dot.name-worker'), encodeURIComponent('wc-other.name-worker')]) fs.utimesSync(path.join(base, entry), old, old);
    service.startingNames.set('wc-starting', Promise.resolve()); service.liveTmux = () => null; service.sweepAgyTools(); assert.ok(fs.existsSync(path.join(base, 'wc-dead')));
    service.liveTmux = () => new Set(['wc-live', 'wc-dot_name-worker']); service.agyToolsTimer._onTimeout();
    for (const entry of ['wc-dead', '%broken', encodeURIComponent(name), encodeURIComponent('wc-other.name-worker')]) assert.ok(!fs.existsSync(path.join(base, entry)));
    for (const entry of ['wc-live', 'wc-starting', 'wc-young', '%fresh', encodeURIComponent('wc-dot.name-worker')]) assert.ok(fs.existsSync(path.join(base, entry)));
    assert.equal(agent.status, 'ready');
  } finally {
    for (const timer of [service.pollTimer, service.stepsTimer, service.trustTimer, service.agyToolsTimer]) clearInterval(timer);
    process.env.PATH = oldPath; if (oldLog === undefined) delete process.env.FAKE_TOOLS_LOG; else process.env.FAKE_TOOLS_LOG = oldLog; agy.prepare = oldPrepare; console.error = oldError;
  }
});

async function sweepFixture(names, live = ['wc-name_part-worker']) {
  const state = await makeTemp('agy-sweep-'), base = path.join(state, 'agy-tools');
  fs.mkdirSync(base);
  const old = new Date(Date.now() - 600000);
  for (const name of names) { fs.mkdirSync(path.join(base, encodeURIComponent(name))); fs.utimesSync(path.join(base, encodeURIComponent(name)), old, old); }
  const service = new MachineService({ win: noWsl, stateDir: state });
  service.liveTmux = () => live === null ? null : new Set(live);
  service.sessions = {};
  return { service, dir: name => path.join(base, encodeURIComponent(name)), exists: name => fs.existsSync(path.join(base, encodeURIComponent(name))) };
}
const dot = 'wc-name.part-worker', under = 'wc-name_part-worker';
const record = (status, created_at = '2025-01-01T00:00:00Z') => ({ status, created_at });

test('sweep protects the live underscore record over a stopped dot record', async () => {
  const f = await sweepFixture([dot, under]);
  f.service.sessions = { [dot]: record('stopped'), [under]: record('ready') };
  f.service.sweepAgyTools(); assert.equal(f.exists(dot), false); assert.equal(f.exists(under), true);
});

test('sweep protects the live dot record over a stopped underscore record', async () => {
  const f = await sweepFixture([dot, under]);
  f.service.sessions = { [dot]: record('ready'), [under]: record('stopped') };
  f.service.sweepAgyTools(); assert.equal(f.exists(under), false); assert.equal(f.exists(dot), true);
});

test('a refused start is retained only for the grace period', async () => {
  const f = await sweepFixture([dot, under]);
  f.service.sessions = { [under]: record('ready') };
  const now = new Date(); fs.utimesSync(f.dir(dot), now, now);
  f.service.sweepAgyTools(); assert.equal(f.exists(dot), true); assert.equal(f.exists(under), true);
  const old = new Date(Date.now() - 600000); fs.utimesSync(f.dir(dot), old, old);
  f.service.sweepAgyTools(); assert.equal(f.exists(dot), false); assert.equal(f.exists(under), true);
});

test('the newest non-stopped record wins a collision', async () => {
  const f = await sweepFixture([dot, under]);
  f.service.sessions = { [dot]: record('ready', '2025-02-01T00:00:00Z'), [under]: record('ready') };
  f.service.sweepAgyTools(); assert.equal(f.exists(dot), true); assert.equal(f.exists(under), false);
});

test('without records the exact spelling wins, or a lone rewritten name survives', async () => {
  const f = await sweepFixture([dot, under]);
  f.service.sweepAgyTools(); assert.equal(f.exists(dot), false); assert.equal(f.exists(under), true);
  const lone = await sweepFixture([dot]);
  lone.service.sweepAgyTools(); assert.equal(lone.exists(dot), true);
});

test('non-live entries respect grace and an unknown tmux state removes nothing', async () => {
  const f = await sweepFixture(['wc-old', 'wc-young'], null);
  const now = new Date(); fs.utimesSync(f.dir('wc-young'), now, now);
  f.service.sweepAgyTools(); assert.equal(f.exists('wc-old'), true); assert.equal(f.exists('wc-young'), true);
  f.service.liveTmux = () => new Set();
  f.service.sweepAgyTools(); assert.equal(f.exists('wc-old'), false); assert.equal(f.exists('wc-young'), true);
});

test('built-in and legacy Unity routes share preparation state', async (t) => {
  const http = require('node:http');
  const { createUnityPrep } = require('../lib/uvx-prep');
  let lookups = 0, finish;
  const service = new MachineService({ win: noWsl, stateDir: await makeTemp('builtin-service-') });
  service.authorize = async () => {};
  service.unityPrep = createUnityPrep({ detected: { kernel: true, interop: true }, winEnv: { ps: async () => { lookups++; return { code: 0, stdout: 'C:\\uvx.exe' }; }, toLinux: () => '/uvx' }, run: () => new Promise(resolve => { finish = resolve; }) });
  const server = http.createServer((req, res) => service.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = async (route, body) => { const r = await fetch(`http://127.0.0.1:${server.address().port}/v1/project-tools/${route}`, { method: 'POST', body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  assert.deepEqual(await post('builtin-prep', {}), { status: 400, body: { error: 'id is required' } });
  assert.deepEqual(await post('builtin-prep', { id: 'unknown' }), { status: 404, body: { error: 'unknown built-in tool' } });
  const first = await post('builtin-prep', { id: 'unity', path: '/p' });
  assert.equal(first.status, 200); assert.equal(first.body.entry.command, '/uvx'); assert.equal(first.body.fetch.state, 'running');
  await new Promise(resolve => setImmediate(resolve)); finish(); await new Promise(resolve => setImmediate(resolve));
  const legacy = await post('unity-prep', { path: '/p', poll: true });
  assert.equal(legacy.status, 200); assert.equal(legacy.body.fetch.state, 'ready');
  const poll = await post('builtin-prep', { id: 'unity', path: '/p', poll: true });
  assert.equal(poll.body.fetch.message, 'Ready'); assert.equal(lookups, 1);
});

test('Godot built-in route prepares the pinned entry outside WSL', async (t) => {
  const http = require('node:http');
  const service = new MachineService({ win: noWsl, stateDir: await makeTemp('godot-prep-') });
  service.authorize = async () => {};
  const server = http.createServer((req, res) => service.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/project-tools/builtin-prep`, { method: 'POST', body: JSON.stringify({ id: 'godot' }) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { entry: { command: 'uvx', args: ['--from', 'godot-ai==4.6.3', 'godot-ai', 'attach', '--disable-telemetry'] }, command: 'uvx' });
});

test('Godot location route validates and reports unsupported outside WSL', async (t) => {
  const http = require('node:http');
  const service = new MachineService({ win: noWsl, stateDir: await makeTemp('godot-location-') });
  service.authorize = async () => {};
  const server = http.createServer((req, res) => service.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = async body => { const r = await fetch(`http://127.0.0.1:${server.address().port}/v1/project-tools/godot-location`, { method: 'POST', body: JSON.stringify(body) }); return [r.status, await r.json()]; };
  assert.deepEqual(await post({ path: '/p', action: 'read' }), [200, { supported: false, project_version: null, saved: null, found: null }]);
  service.win.detected = { kernel: true, wsl: false };
  assert.equal((await post({ path: '/p', action: 'read' }))[1].supported, false);
  assert.equal((await post({ path: '/p', action: 'wrong' }))[0], 400);
});

test('native warning rows retain version across starts and reload while terminal rows use command', async () => {
  const stateDir = await makeTemp('native-warning-'), service = new MachineService({ win: noWsl, stateDir });
  const connectors = require('../../connectors'), claude = connectors.machine('claude'), codex = connectors.machine('codex');
  const oldNative = claude.nativeServers, oldCommand = codex.command, calls = [];
  claude.nativeServers = (session, context, options) => { calls.push({ kind: 'native', session, context, options }); return { warnings: [{ names: ['server'], text: 'update Claude' }] }; };
  codex.command = (input, session, worktree, context) => { calls.push({ kind: 'terminal', context }); return { warnings: [{ names: ['server'], text: 'terminal warning' }] }; };
  try {
    const read = { mcp: { names: ['server'], servers: { server: { command: 'node' } } }, warnings: [], hash: 'same', dropped: [] };
    const start = (cli, built) => {
      const input = { cli, role: 'worker', thread_id: 'one' }, session = { ...input, name: `wc-${cli}` };
      service.sessions[session.name] = session;
      service.updateProjectTools(input, session, '/work', '/prompt', 'role', read, built, true, []);
      return session;
    };
    start('claude', { native: { version: '1.2.3' }, warnings: [{ names: ['server'], text: 'update Claude' }] });
    start('codex', { warnings: [{ names: ['server'], text: 'terminal warning' }] });
    const last = start('agy', { warnings: [] });
    assert.deepEqual(last.project_tools.clis.claude.native, { version: '1.2.3' });
    assert.equal(last.project_tools.clis.claude.lines[0].text, 'update Claude');
    assert.equal(calls.filter(call => call.kind === 'native').length, 2);
    assert.equal(calls.filter(call => call.kind === 'terminal').length, 1);
    const native = calls.find(call => call.kind === 'native');
    assert.equal(native.options.version, '1.2.3');
    assert.deepEqual(native.options.removed, require('../lib/tool-preparation').removedNames(claude));
    assert.equal(native.context.mcp, read.mcp);
    await service.projectToolsWrites.get('one');
    const saved = JSON.parse(await fsp.readFile(path.join(stateDir, 'project-tools', 'one.json'), 'utf8'));
    assert.ok(service.validProjectToolsState(saved));
    const reload = new MachineService({ win: noWsl, stateDir });
    reload.updateProjectTools({ cli: 'agy', role: 'worker', thread_id: 'one' }, { name: 'wc-reload' }, '/work', '/prompt', 'role', read, { warnings: [] }, true, []);
    assert.deepEqual(reload.projectToolsState.get('one').clis.claude.native, { version: '1.2.3' });
    await reload.projectToolsWrites.get('one');
  } finally { if (oldNative === undefined) delete claude.nativeServers; else claude.nativeServers = oldNative; codex.command = oldCommand; }
});

test('project tool state validates optional native version', () => {
  const service = Object.create(MachineService.prototype);
  const base = { seq: 0, file: [], programs: [], clis: { claude: { hash: null, thread: true, lines: [] } } };
  assert.ok(service.validProjectToolsState(base));
  for (const version of ['1.2.3', null]) { const value = structuredClone(base); value.clis.claude.native = { version }; assert.ok(service.validProjectToolsState(value)); }
  for (const native of [null, {}, { version: 3 }, { version: '1', extra: true }, 'broken']) { const value = structuredClone(base); value.clis.claude.native = native; assert.equal(service.validProjectToolsState(value), false); }
});
