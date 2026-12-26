'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { makeTemp, makeTempSync } = require('../../test-support/run-dir');
const { MachineService } = require('../service');
const { AsideTurns } = require('../lib/aside-turns');
const { loadRecipes, providers } = require('../lib/harness-recipes');
const { classify } = require('../lib/steps');
const { createProjectTools } = require('../lib/project-tools');
const { WinBridge } = require('../lib/win');
const { promptLines: promptLinesWithEngines } = require('../lib/win-prompt');
const { toolEngine } = require('../lib/win-engines');
const promptLines = options => promptLinesWithEngines({ ...options, loaded: options.loaded.map(entry => ({ ...entry, engine: entry.engine || toolEngine(options.mcp?.servers?.[entry.name]?.args) })) });

const root = path.resolve(__dirname, '../..');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

test('agent hook route suppresses only Kimi and forwards every other CLI', async () => {
  const machine = new MachineService({ stateDir: makeTempSync('char-hook-suppression-') });
  let cli, forwarded;
  machine.authorize = async () => ({ name: 'wc-test', cli });
  machine.hook = async (name, body) => { forwarded = { name, body }; return { accepted: true }; };
  const server = http.createServer((req, res) => machine.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    for (cli of ['claude', 'codex', 'agy', 'kimi', 'pi']) {
      forwarded = null;
      const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/agent/hooks`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'turn-ended' }) });
      assert.equal(response.status, 202, cli);
      assert.deepEqual(await response.json(), cli === 'kimi' ? { ignored: true } : { accepted: true }, cli);
      assert.deepEqual(forwarded, cli === 'kimi' ? null : { name: 'wc-test', body: { type: 'turn-ended' } }, cli);
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('Pi aside launches with complete fork and resume argument lists', async () => {
  const dir = await makeTemp('char-pi-argv-'), bin = path.join(dir, 'bin'), log = path.join(dir, 'args'); await fsp.mkdir(bin);
  await fsp.writeFile(path.join(bin, 'pi'), `#!/usr/bin/env node\nconst fs=require('fs'),a=process.argv.slice(2),get=k=>a[a.indexOf(k)+1]; fs.writeFileSync(process.env.PI_ARG_LOG, JSON.stringify(a)); const id=a.includes('--fork')?get('--session-id'):get('--session'); console.log(JSON.stringify({type:'session',id})); console.log(JSON.stringify({type:'message_end',message:{role:'assistant',stopReason:'stop',content:[{type:'text',text:'ok'}]}}));\n`, { mode: 0o755 });
  const previous = { PATH: process.env.PATH, PI_ARG_LOG: process.env.PI_ARG_LOG }; process.env.PATH = `${bin}:${previous.PATH}`; process.env.PI_ARG_LOG = log;
  const store = new AsideTurns(dir, (file, data) => fsp.writeFile(file, data), x => x);
  const pointer = `Read ${path.resolve(__dirname, '../../protocol/app/aside.md')} before responding. It is wheelchair's built-in rules for your role.`;
  try {
    for (const [mode, access] of [['fork', 'read-only'], ['resume', 'full']]) {
      const input = { turn_id: crypto.randomUUID(), provider: 'openrouter', from: crypto.randomUUID(), new_id: crypto.randomUUID(), mode, access, model: 'vendor/model', effort: 'high', cwd: dir, prompt: 'hello', account_dir: null };
      await fsp.writeFile(log, '[]'); await store.start(input);
      for (let n = 0; n < 400 && store.get(input.turn_id).state === 'running'; n++) await sleep(25);
      assert.equal(store.get(input.turn_id).state, 'ok');
      assert.deepEqual(JSON.parse(await fsp.readFile(log, 'utf8')), ['--provider', 'openrouter', '--model', 'vendor/model', '--mode', 'json', '-p', ...(mode === 'fork' ? ['--fork', input.from, '--session-id', input.new_id] : ['--session', input.from]), '--append-system-prompt', pointer, '--no-extensions', '--thinking', 'high', '--tools', access === 'full' ? 'read,bash,edit,write,grep,find,ls' : 'read,grep,find,ls', ...(access === 'full' ? [] : ['-e', path.resolve(__dirname, '../../connectors/pi/guard.js')])]);
      await store.writes;
    }
  } finally { if (previous.PI_ARG_LOG === undefined) delete process.env.PI_ARG_LOG; else process.env.PI_ARG_LOG = previous.PI_ARG_LOG; process.env.PATH = previous.PATH; }
});

test('Codex researcher follows codex_mode (unrestricted bypasses sandbox, sandboxed stays read-only)', () => {
  const { command } = require('../../connectors/codex/machine');
  const sandboxed = command({ role: 'researcher' }, { name: 'wc-test', codex_mode: 'sandboxed' }, '/work');
  assert.deepEqual(sandboxed.argv.slice(0, 5), ['codex', '-s', 'read-only', '-a', 'never']);
  const unrestricted = command({ role: 'researcher' }, { name: 'wc-test', codex_mode: 'unrestricted' }, '/work');
  assert.deepEqual(unrestricted.argv.slice(0, 2), ['codex', '--dangerously-bypass-approvals-and-sandbox']);
});

test('Pi redacts failure messages thrown before launch and returned by the assistant', async () => {
  const dir = await makeTemp('char-pi-error-'), bin = path.join(dir, 'bin'); await fsp.mkdir(bin);
  await fsp.writeFile(path.join(bin, 'pi'), `#!/usr/bin/env node\nconst a=process.argv.slice(2), id=a[a.indexOf('--session-id')+1]; console.log(JSON.stringify({type:'session',id})); console.log(JSON.stringify({type:'message_end',message:{role:'assistant',stopReason:'error',content:[],errorMessage:'bad sk-or-secret'}}));\n`, { mode: 0o755 });
  const previous = process.env.PATH; process.env.PATH = `${bin}:${previous}`;
  const atomic = (file, data) => fsp.writeFile(file, data);
  const base = { provider: 'openrouter', mode: 'fork', from: 'parent', new_id: crypto.randomUUID(), model: 'vendor/model', cwd: dir, prompt: 'hello', account_dir: null };
  try {
    for (const [piProblem, expected] of [[async () => { throw new Error('bad sk-or-secret'); }, 'bad [redacted key]'], [async () => null, 'bad [redacted key]']]) {
      const store = new AsideTurns(dir, atomic, x => x, { problem: piProblem }); const input = { ...base, turn_id: crypto.randomUUID() };
      await store.start(input);
      for (let n = 0; n < 400 && store.get(input.turn_id).state === 'running'; n++) await sleep(25);
      const result = store.result(store.get(input.turn_id)); assert.equal(result.state, 'failed'); assert.equal(result.error, expected); assert.equal(result.reply, null); assert.equal(result.limit, false); await store.writes;
    }
  } finally { process.env.PATH = previous; }
});

test('aside provider eligibility and model validation', () => {
  const dir = makeTempSync('aside-validation-');
  const store = new AsideTurns(dir, async () => {}, x => x);
  const base = { turn_id: crypto.randomUUID(), new_id: crypto.randomUUID(), mode: 'fork', from: 'parent', cwd: dir, prompt: 'hello', account_dir: null };
  for (const provider of ['claude', 'gpt', 'openrouter']) {
    const valid = provider === 'openrouter' ? 'vendor/model:variant' : 'Model-1.2:[test]';
    assert.equal(store.validate({ ...base, provider, model: valid }), null);
    for (const model of ['', 'space model', 'UPPER/model']) assert.throws(() => store.validate({ ...base, provider, model }), { status: 400, message: 'model is required' });
    if (provider !== 'openrouter') assert.throws(() => store.validate({ ...base, provider, model: 'vendor/model' }), { status: 400, message: 'model is required' });
    else assert.throws(() => store.validate({ ...base, provider, model: 'model' }), { status: 400, message: 'model is required' });
  }
  assert.throws(() => store.validate({ ...base, provider: 'kimi', model: 'model' }), { status: 400, message: 'invalid provider' });
  const agy = { ...base, provider: 'gemini', model: 'gemini-3.8-flash' };
  for (const access of [undefined, 'read-only']) assert.throws(() => store.validate({ ...agy, access }), { status: 400, message: 'full access is required for this provider' });
  assert.equal(store.validate({ ...agy, access: 'full' }), null);
  for (const model of ['', 'space model', 'UPPER/model', 'vendor/model']) assert.throws(() => store.validate({ ...agy, access: 'full', model }), { status: 400, message: 'model is required' });
});

test('recipes and Node requirements for all providers', () => {
  assert.deepEqual(providers, ['claude', 'gpt', 'gemini', 'kimi', 'openrouter']);
  assert.deepEqual(loadRecipes(), {
    claude: { command: 't=$(mktemp) && curl -fsSL https://claude.ai/install.sh -o "$t" && bash "$t"; r=$?; rm -f "$t"; exit $r' },
    gpt: { command: 'npm install -g --prefix "$HOME/.local" @openai/codex@latest', node: '16.0.0', selfUpdate: { prefix: '~/.codex/packages/standalone', command: 'codex update' } },
    gemini: { command: 't=$(mktemp) && curl -fsSL https://antigravity.google/cli/install.sh -o "$t" && bash "$t"; r=$?; rm -f "$t"; exit $r' },
    kimi: { command: 't=$(mktemp) && curl -fsSL https://code.kimi.com/kimi-code/install.sh -o "$t" && bash "$t"; r=$?; rm -f "$t"; exit $r' },
    openrouter: { command: 'npm install -g --prefix "$HOME/.local" @earendil-works/pi-coding-agent@latest', node: '22.19.0' },
  });
});

test('step classification uses Claude names only for Claude', () => {
  for (const cli of ['claude', 'codex', 'agy', 'kimi', 'pi']) {
    assert.deepEqual(classify(cli, 'Agent', { description: 'inspect' }), cli === 'claude'
      ? { kind: 'helpers', label: 'Asked a helper: inspect', key: 'helpers:helpers' }
      : { kind: 'shell', label: 'Used Agent', key: 'shell:Agent' });
    assert.deepEqual(classify(cli, 'spawn_agent', { description: 'inspect' }), cli === 'claude'
      ? { kind: 'shell', label: 'Used spawn_agent', key: 'shell:spawn_agent' }
      : { kind: 'helpers', label: 'Asked a helper: inspect', key: 'helpers:helpers' });
  }
});

test('install jobs use provider binaries, versions, cleanup and sensitivity', async () => {
  const home = makeTempSync('char-install-'), bin = path.join(home, 'bin'), log = path.join(home, 'calls');
  fs.mkdirSync(bin);
  const logScript = '#!/bin/sh\nprintf "%s" "$(basename "$0")" >> "$INSTALL_LOG"\nfor x in "$@"; do printf "\\t%s" "$x" >> "$INSTALL_LOG"; done\nprintf "\\n" >> "$INSTALL_LOG"\n';
  for (const cli of ['claude', 'codex', 'agy', 'kimi', 'pi', 'python3']) fs.writeFileSync(path.join(bin, cli), logScript, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'node'), '#!/bin/sh\nprintf 24.0.0\n', { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'bash'), '#!/bin/sh\nprintf "dial\\t%s\\t%s\\n" "$WHEELCHAIR_PRESENT" "$2" >> "$INSTALL_LOG"\n[ "$2" = --json ] && echo \'{"level":"high"}\'\nexit 0\n', { mode: 0o755 });
  const recipes = path.join(home, 'recipes.json');
  const rows = [['claude','claude'],['gpt','codex'],['gemini','agy'],['kimi','kimi'],['openrouter','pi']];
  fs.writeFileSync(recipes, JSON.stringify(Object.fromEntries(rows.map(([p]) => [p, 'true']))));
  const env = { ...process.env, HOME: home, PATH: `${bin}:/usr/bin:/bin`, INSTALL_LOG: log, WHEELCHAIR_HARNESS_RECIPES: recipes, WHEELCHAIR_CLAUDE_HOME: path.join(home, 'custom-claude'), WHEELCHAIR_CODEX_HOME: path.join(home, 'custom-codex') };
  for (const [provider, cli] of rows) {
    fs.writeFileSync(log, '');
    const result = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(root, 'machine/lib/harness-install'))}).start(${JSON.stringify(provider)})`], { env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    const file = path.join(home, '.wheelchair/installs', `${provider}.result`);
    for (let n = 0; n < 400 && !fs.existsSync(file); n++) await sleep(25);
    assert.ok(fs.existsSync(file), `${provider} did not finish`);
    assert.equal(JSON.parse(fs.readFileSync(file)).state, 'succeeded', fs.readFileSync(path.join(home, '.wheelchair/installs', `${provider}.log`), 'utf8'));
    const calls = fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => line.split('\t'));
    const expected = [];
    if (['claude', 'gpt'].includes(provider)) {
      const other = provider === 'gpt' ? 'claude' : 'codex';
      expected.push(['python3', '-I', path.join(root, 'install/unseen.py'), root, env.WHEELCHAIR_CLAUDE_HOME, env.WHEELCHAIR_CODEX_HOME, `${cli},`], ['dial', other, '--json'], ['dial', cli, 'high']);
    }
    if (cli !== 'pi') expected.push([cli, '--version']);
    assert.deepEqual(calls, expected, provider);
  }
});

test('Node version errors use each npm provider label', async () => {
  const home = makeTempSync('char-install-label-'), bin = path.join(home, 'bin'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'node'), '#!/bin/sh\nprintf 1.0.0\n', { mode: 0o755 });
  const recipes = path.join(home, 'recipes.json'); fs.writeFileSync(recipes, JSON.stringify({ gpt: 'true', openrouter: 'true' }));
  const env = { ...process.env, HOME: home, PATH: `${bin}:/usr/bin:/bin`, WHEELCHAIR_HARNESS_RECIPES: recipes };
  for (const [provider, label, version] of [['gpt','Codex','16.0.0'],['openrouter','Pi (OpenRouter)','22.19.0']]) {
    const child = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(root, 'machine/lib/harness-install'))}).start(${JSON.stringify(provider)})`], { env, encoding: 'utf8' }); assert.equal(child.status, 0, child.stderr);
    const dir = path.join(home, '.wheelchair/installs'), result = path.join(dir, `${provider}.result`);
    for (let n = 0; n < 400 && !fs.existsSync(result); n++) await sleep(25);
    assert.ok(fs.existsSync(result)); assert.equal(JSON.parse(fs.readFileSync(result)).state, 'failed');
    assert.equal(fs.readFileSync(path.join(dir, `${provider}.log`), 'utf8').trim(), `${label} needs Node ${version} or newer; this machine has 1.0.0. Update Node, then try again.`);
  }
});

test('failed Claude and Codex recipes do not run cleanup or sensitivity', async () => {
  const home = makeTempSync('char-install-failed-'), bin = path.join(home, 'bin'), log = path.join(home, 'calls'); fs.mkdirSync(bin);
  fs.writeFileSync(log, '');
  fs.writeFileSync(path.join(bin, 'node'), '#!/bin/sh\nprintf 24.0.0\n', { mode: 0o755 });
  for (const name of ['python3', 'bash']) fs.writeFileSync(path.join(bin, name), '#!/bin/sh\necho unexpected >> "$INSTALL_LOG"\n', { mode: 0o755 });
  const recipes = path.join(home, 'recipes.json'); fs.writeFileSync(recipes, JSON.stringify({ claude: 'exit 17', gpt: 'exit 17' }));
  const env = { ...process.env, HOME: home, PATH: `${bin}:/usr/bin:/bin`, INSTALL_LOG: log, WHEELCHAIR_HARNESS_RECIPES: recipes };
  for (const provider of ['claude', 'gpt']) {
    const child = spawnSync(process.execPath, ['-e', `require(${JSON.stringify(path.join(root, 'machine/lib/harness-install'))}).start(${JSON.stringify(provider)})`], { env, encoding: 'utf8' }); assert.equal(child.status, 0, child.stderr);
    const result = path.join(home, '.wheelchair/installs', `${provider}.result`);
    for (let n = 0; n < 400 && !fs.existsSync(result); n++) await sleep(25);
    assert.ok(fs.existsSync(result)); assert.equal(JSON.parse(fs.readFileSync(result)).exit_code, 17); assert.equal(fs.readFileSync(log, 'utf8'), '');
  }
});

test('project checks name Codex-only skip and command-line budget warnings', async () => {
  const dir = makeTempSync('char-project-tools-'); fs.mkdirSync(path.join(dir, '.git'));
  let document = { mcpServers: { stream: { type: 'sse', url: 'https://example.test' }, normal: { command: 'go' } } };
  const run = async (program, args) => {
    let stdout = '';
    if (program === 'gh') stdout = '[]';
    else if (args.includes('rev-parse')) stdout = '.git';
    else if (args.includes('--get-all') && args.includes('remote.origin.url')) stdout = 'https://github.com/owner/repo.git';
    else if (args.includes('remote.origin.pushurl')) return { ok: false, status: 1 };
    else if (args.includes('ls-remote')) stdout = 'ref: refs/heads/main\tHEAD\n';
    else if (args.includes('ls-tree')) stdout = '100644 blob abc123\t.mcp.json\n';
    else if (args.includes('cat-file')) stdout = JSON.stringify(document);
    return { ok: true, status: 0, stdout, stderr: '' };
  };
  const project = createProjectTools({ commandAsync: run, stateDir: path.join(dir, 'state') });
  let body = (await project.read({ path: dir })).body;
  assert.equal(body.mode, 'tools');
  assert.deepEqual(body.checks.stream.skip, ['on Codex: uses sse, which Codex does not support']);
  assert.deepEqual(body.checks.normal.skip, []); assert.deepEqual(body.file_warnings, []);
  document = { mcpServers: { large: { command: 'go', args: ["'".repeat(20000)] } } };
  body = (await project.read({ path: dir })).body;
  assert.deepEqual(body.checks.large.skip, []);
  assert.deepEqual(body.file_warnings, ['project tools skipped on Codex: .mcp.json is too large to pass on the command line']);
});

test('project tool launch warnings are specific to each CLI', async () => {
  const dir = makeTempSync('char-project-launch-'), bin = path.join(dir, 'bin'), home = path.join(dir, 'home'); fs.mkdirSync(bin); fs.mkdirSync(home);
  for (const name of ['tmux', 'systemd-run']) fs.writeFileSync(path.join(bin, name), '#!/bin/sh\nif [ x$1 = xload-buffer ]; then cat >/dev/null; fi\nexit 0\n', { mode: 0o755 });
  const oldPath = process.env.PATH, oldHome = process.env.HOME; process.env.PATH = `${bin}:${oldPath}`; process.env.HOME = home;
  const service = new MachineService({ stateDir: path.join(dir, 'state'), win: { procRoot: dir, etcRoot: dir, runRoot: dir } });
  service.config = { host: '127.0.0.1', port: 0 }; service.authorize = async () => {};
  service.checkVersion = async () => {};
  service.modelCatalog = async () => ({ state: 'unknown', models: [] });
  service.cliStatus = () => ({ installed: true, version: '2.0.0', problem: null });
  service.launchPath = async () => ({ executable: 'kimi' }); service.checkReady = async () => {};
  const messages = [], oldError = console.error; console.error = (...args) => messages.push(args.join(' '));
  const server = http.createServer((req, res) => service.handle(req, res)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    for (const [kind, entry] of [['stream', { type: 'sse', url: 'https://example.test' }], ['large', { command: 'go', args: ["'".repeat(20000)] }]]) {
      for (const cli of ['claude', 'codex', 'agy', 'kimi', 'pi']) {
        const id = `${kind}${cli}`, worktree = path.join(dir, id); fs.mkdirSync(worktree);
        fs.writeFileSync(path.join(worktree, '.mcp.json'), JSON.stringify({ mcpServers: { [kind]: entry } }));
        messages.length = 0;
        const res = await fetch(`http://127.0.0.1:${server.address().port}/v1/sessions`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            role: 'worker', cli, thread_id: id, token: id, worktree, name: `wc-${id}-worker`,
            ...(cli === 'agy' ? { model: 'gemini-3-pro' } : {}),
          }),
        });
        const body = await res.json(); assert.equal(res.status, 201, JSON.stringify(body));
        const codexMessages = messages.filter(line => line.includes('skipped on Codex:'));
        if (cli === 'codex') {
          const reason = kind === 'stream' ? 'uses sse, which Codex does not support' : '.mcp.json is too large to pass on the command line';
          assert.deepEqual(codexMessages, [`wc-${id}-worker: project tools: ${kind}: skipped on Codex: ${reason}`]);
          assert.deepEqual(body.project_tools.clis.codex.lines, [{ names: [kind], text: `${kind}: skipped on Codex: ${reason}` }]);
        } else assert.deepEqual(codexMessages, [], cli);
      }
    }
  } finally { console.error = oldError; process.env.PATH = oldPath; if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome; await new Promise(resolve => server.close(resolve)); }
});

test('Windows bridge denies sandboxed Codex and reports status for new and recovered sessions', async () => {
  const dir = makeTempSync('char-win-');
  const service = new MachineService({ stateDir: dir, win: { procRoot: dir, etcRoot: dir, runRoot: dir } });
  service.archivingThreads = new Set(); service.archivedThreads = new Set(); service.closingThreads = new Set();
  service.liveTmux = () => new Set(Object.keys(service.sessions));
  service.persistSessions = async () => {};
  const bridge = new WinBridge(service, { procRoot: dir, etcRoot: dir, apps: {} });
  bridge.detected.wsl = true;
  bridge.winEnv = { versions: async () => ({ ok: true }) };
  bridge.disk = { info: async () => ({}) };
  bridge.exists = () => false;
  bridge.context = async () => ({ key: 'key', worktree: dir, copy: { windows: 'C:\\copy', linux: path.join(dir, 'copy') } });
  bridge.create = async () => {}; bridge.syncLocked = async () => ({ ok: true });
  bridge.apps = { run: async () => ({ value: 'run' }), start: async () => ({ value: 'start' }) };
  for (const recovered of [false, true]) {
    for (const [cli, mode, sandboxed] of [['claude', undefined, false], ['codex', 'sandboxed', true], ['codex', 'unrestricted', false], ['agy', undefined, false], ['kimi', undefined, false], ['pi', undefined, false]]) {
      const name = `wc-example-${recovered ? 'lead' : 'worker'}`;
      let session;
      if (recovered) {
        service.sessions = {}; service.liveTmux = () => new Set([name]);
        const panes = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity CLI', kimi: 'Never Ask\ncontext: 20%', pi: 'escape interrupt\nctrl+c/ctrl+d clear/exit' };
        service.tmux = args => ({ ok: true, stdout: args[0] === 'capture-pane' ? panes[cli] : dir });
        service.stopFatal = async () => {};
        await service.recoverFromTmux(); session = service.sessions[name]; assert.equal(session.cli, cli); assert.equal(session.recovered, true);
        // Recovery does not persist a Codex mode; an absent mode remains sandboxed.
        if (mode === 'unrestricted') session.codex_mode = mode;
      } else {
        service.sessions = {}; session = service.sessions[name] = { name, thread_id: 'example', role: 'worker', status: 'ready', worktree: dir, cli, codex_mode: mode };
        service.liveTmux = () => new Set([name]);
      }
      assert.equal((await bridge.handle(session, { op: 'info', args: [] })).sandboxed, sandboxed, `${cli} ${mode} recovered=${recovered}`);
      for (const op of ['run', 'start']) {
        if (sandboxed) await assert.rejects(bridge.handle(session, { op, args: ['--', 'cmd.exe'] }), { status: 403, message: "Windows programs would run outside your sandbox; the bridge can't run them in this session" });
        else assert.equal((await bridge.handle(session, { op, args: ['--', 'cmd.exe'] })).value, op);
      }
      bridge.context = async () => { throw new Error('copy unavailable'); };
      const failed = await bridge.handle(session, { op: 'info', args: [] });
      assert.deepEqual(failed, { wsl: true, ok: false, ready: false, reason: 'copy unavailable', copy_windows: null, copy_linux: null, sandboxed });
      bridge.context = async () => ({ key: 'key', worktree: dir, copy: { windows: 'C:\\copy', linux: path.join(dir, 'copy') } });
    }
  }
});

test('session and login panes scrub OpenRouter keys for all five tools', async () => {
  const machine = new MachineService({ stateDir: makeTempSync('char-redaction-') });
  machine.authorize = async () => {};
  machine.tmux = () => ({ ok: true, stdout: 'before sk-or-v1-synthetic123456 after' });
  const server = http.createServer((req, res) => machine.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    for (const cli of ['claude', 'codex', 'agy', 'kimi', 'pi']) {
      const name = `wc-test-${cli}`, account = `account-${cli}`;
      machine.sessions[name] = { name, cli }; machine.logins[account] = { cli };
      for (const [url, field] of [[`/v1/sessions/${name}/pane`, 'pane'], [`/v1/logins/${account}/pane`, 'text']]) {
        const response = await fetch(`http://127.0.0.1:${server.address().port}${url}`);
        assert.equal(response.status, 200, `${cli} ${url}`);
        assert.equal((await response.json())[field], 'before [redacted key] after', `${cli} ${url}`);
      }
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('usage endpoint allowlist and default account checks distinguish all tools', async () => {
  const machine = new MachineService({ stateDir: makeTempSync('char-usage-') });
  machine.authorize = async () => {};
  const server = http.createServer((req, res) => machine.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    for (const [cli, error] of [['claude', 'invalid default account'], ['codex', 'invalid default account'], ['agy', 'invalid default account'], ['kimi', 'invalid default account'], ['pi', 'invalid account or cli']]) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/usage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ account: 'default-wrong', cli, dir: null }) });
      assert.equal(response.status, 400, cli); assert.equal((await response.json()).error, error, cli);
    }
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('Unity launch guidance restricts only sandboxed Codex across all five CLIs', () => {
  const base = { health: { ok: true }, wsl: true, loaded: [{ name: 'unity', windows: true }], mcp: { servers: { unity: { args: ['mcp-for-unity'] } } }, copy: 'C:\\work', version: '2022.3', unityExists: true, root, role: 'worker' };
  const command = `node ${root}/viewer/app/wc.js win`;
  for (const cli of ['claude', 'codex', 'agy', 'kimi', 'pi']) {
    for (const codexMode of ['sandboxed', 'unrestricted']) {
      const text = promptLines({ ...base, cli, codexMode }).join('\n');
      const restricted = cli === 'codex' && codexMode === 'sandboxed';
      assert.ok(text.includes(`Check \`${command} editor --status\` first.`), `${cli} ${codexMode}`);
      assert.ok(text.includes(restricted ? 'ask your starter to launch Unity, naming your session and the reason' : `run \`${command} editor\` to launch or reuse it`), `${cli} ${codexMode}`);
      assert.equal(text.includes(`run \`${command} editor\` to launch or reuse it`), !restricted, `${cli} ${codexMode}`);
      assert.ok(!text.includes('win start --'), `${cli} ${codexMode}`);
      assert.ok(!text.includes('undefined'), `${cli} ${codexMode}`);
    }
  }
});
