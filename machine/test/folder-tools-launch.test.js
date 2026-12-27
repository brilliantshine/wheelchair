'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile, execFileSync, spawn } = require('node:child_process');
const { once } = require('node:events');
const http = require('node:http');
const { createInterface } = require('node:readline');
const { promisify } = require('node:util');
const { makeTemp } = require('../../test-support/run-dir');
const { MachineService } = require('../service');
const shared = require('../lib/shared-tools');
const connectors = require('../../connectors');

const project = 'project';
const threadId = 'thread';
const origin = 'https://github.com/owner/tools.git';
const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
const git = (cwd, ...args) => execFileSync(realGit, ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5000 }).trim();
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));

async function putTool(worktree, name, description, kind = 'script') {
  const dir = path.join(worktree, '.wheelchair', 'tools', name);
  await fs.mkdir(dir, { recursive: true });
  const body = kind === 'script' ? { inputs: {}, run: [process.execPath, 'tool.js'] } : { start: [process.execPath, 'tool.js'] };
  await fs.writeFile(path.join(dir, 'tool.json'), JSON.stringify({ name, description, kind, ...body }));
  return dir;
}

async function fixture(t) {
  const root = await makeTemp('folder-launch-');
  const bin = path.join(root, 'bin');
  const home = path.join(root, 'home');
  const stateDir = path.join(root, 'state');
  const worktree = path.join(stateDir, 'worktrees', project, 'wc', threadId);
  const launchLog = path.join(root, 'launches');
  await fs.mkdir(bin);
  await fs.mkdir(home);
  await fs.mkdir(worktree, { recursive: true });
  const shim = (program, body) => fs.writeFile(path.join(bin, program), '#!/bin/sh\n' + body, { mode: 0o755 });
  await shim('systemd-run', 'exit 1\n');
  await shim('tmux', `
case "$1" in
  new-session|respawn-pane)
    for argument do :; done
    printf '%s\\n' "$argument" >> '${launchLog}'
    case "$argument" in
      *claude*) printf 'auto mode on\\n❯ Try anything\\n' > '${root}/idle';;
      *) printf '› Ask Codex to do anything\\n' > '${root}/idle';;
    esac;;
  capture-pane)
    if [ -e '${root}/pane' ]; then cat '${root}/pane'; elif [ -e '${root}/idle' ]; then cat '${root}/idle'; else printf '› Ask Codex to do anything\\n'; fi;;
  load-buffer) cat > '${root}/buf';;
  paste-buffer)
    if grep -q '❯' '${root}/idle' 2>/dev/null; then printf '❯ %s\\n' "$(cat '${root}/buf')" > '${root}/pane'; else printf '› %s\\n' "$(cat '${root}/buf')" > '${root}/pane'; fi;;
  send-keys)
    case " $* " in *" Enter "*) rm -f '${root}/pane';; esac;;
esac
`);
  for (const cli of ['claude', 'codex', 'agy', 'pi']) await shim(cli, 'exit 0\n');
  await shim('kimi', 'echo "kimi 2.6.3"\n');
  const oldPath = process.env.PATH, oldHome = process.env.HOME;
  process.env.PATH = `${bin}:${oldPath}`;
  process.env.HOME = home;
  t.after(() => {
    process.env.PATH = oldPath;
    if (oldHome === undefined) delete process.env.HOME; else process.env.HOME = oldHome;
  });
  const machine = new MachineService({ stateDir, handoffSettleMs: 0, pasteLandTimeoutMs: 500, pasteStableMs: 0, pastePollMs: 10, win: { procRoot: root, etcRoot: root, runRoot: root } });
  const events = [];
  machine.emitEvent = async event => events.push(event);
  machine.versionGate = async () => ({ version: '1.0.0' });
  const promptPath = name => path.join(stateDir, 'prompts', `${name}.md`);
  let count = 0;
  async function start({ cli = 'codex', role = 'worker', mode = 'unrestricted', choice, accountDir = null, sessionWorktree = worktree } = {}) {
    const name = `wc-test-${++count}`;
    const input = {
      cli, role, project, project_dir: root, thread_id: threadId, token: name,
      ...(cli === 'agy' ? { model: 'gemini-3-pro' } : {}),
      ...(choice ? { shared_tools: choice } : {}),
    };
    const prompt = promptPath(name);
    await fs.mkdir(path.dirname(prompt), { recursive: true });
    await fs.writeFile(prompt, 'role prompt');
    return machine.startIn(input, name, connectors.machine(cli), { id: accountDir ? 'old-account' : 'default' }, accountDir,
      { codex_mode: mode, permission_mode: 'auto' }, false, { worktree: sessionWorktree }, prompt, 'role prompt');
  }
  const config = async session => {
    const file = session.command[session.command.indexOf('--mcp-config') + 1];
    assert.ok(session.command.includes('--mcp-config'));
    return (await readJson(file)).mcpServers;
  };
  const command = async () => (await fs.readFile(launchLog, 'utf8')).trimEnd().split('\n').at(-1);
  return { root, stateDir, worktree, machine, shim, start, command, events, promptPath, config };
}

async function sharedRepo(f, name = 'tools') {
  const bare = path.join(f.root, `bare-${name}`);
  const source = path.join(f.root, `source-${name}`);
  const repo = `owner/${name}`;
  const origin = `https://github.com/${repo}.git`;
  git(f.root, 'init', '--bare', '--initial-branch=main', bare);
  git(f.root, 'clone', bare, source);
  git(source, 'config', 'user.email', 'test@example.com');
  git(source, 'config', 'user.name', 'Test');
  git(source, 'remote', 'set-url', 'origin', origin);
  git(source, 'config', `url.file://${bare}.insteadOf`, origin);
  async function advance(description) {
    await putTool(source, 'shared', description);
    git(source, 'add', '.wheelchair');
    git(source, 'commit', '-m', description);
    git(source, 'push', 'origin', 'main');
    return git(source, 'rev-parse', 'HEAD');
  }
  const firstCommit = await advance('First shared description');
  return { source, bare, advance, firstCommit, choice: { repo, candidates: [source] } };
}

function assertEntry(entry, launcher, projectDir, ...toolDirs) {
  assert.equal(entry.command, process.execPath);
  assert.deepEqual(entry.args, [
    path.resolve(__dirname, '../lib', launcher), '--project-dir', projectDir,
    ...toolDirs.flatMap(dir => ['--tool', dir]),
  ]);
}

async function listedTools(entry, cwd) {
  const child = spawn(entry.command, entry.args, { cwd, stdio: ['pipe', 'pipe', 'inherit'] });
  const closed = once(child, 'close');
  const lines = createInterface({ input: child.stdout });
  const deadline = AbortSignal.timeout(4000);
  try {
    const response = once(lines, 'line', { signal: deadline });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) + '\n');
    const [line] = await response;
    return JSON.parse(line).result.tools.map(({ name, description }) => [name, description]);
  } finally {
    lines.close();
    child.stdin.end();
    child.kill();
    await closed;
  }
}

for (const cli of ['claude', 'codex', 'agy']) {
  test(`${cli} launches a script bridge and standalone server without .mcp.json`, async t => {
    const f = await fixture(t);
    const script = await putTool(f.worktree, 'script', 'Project script');
    const server = await putTool(f.worktree, 'server', 'Project server', 'server');
    const session = await f.start({ cli });
    const command = await f.command();
    if (cli === 'codex') {
      assert.match(command, /mcp_servers\.project_wheelchair-tools\.command=/);
      assert.match(command, /mcp_servers\.project_wheelchair-tools\.args=.*tool-bridge\.js/);
      assert.ok(command.includes(script));
      assert.match(command, /mcp_servers\.project_server\.args=.*tool-launch\.js/);
      assert.ok(command.includes(server));
      assert.match(command, /mcp_servers\.project_wheelchair-tools\.tool_timeout_sec=260/);
    } else {
      let entries;
      if (cli === 'claude') {
        const configPath = session.command[session.command.indexOf('--mcp-config') + 1];
        assert.match(command, /--mcp-config/);
        assert.ok(command.includes(configPath));
        entries = await f.config(session);
      } else {
        const pluginRoot = session.command[session.command.indexOf('--add-dir') + 1];
        assert.match(command, /--add-dir/);
        assert.ok(command.includes(pluginRoot));
        entries = (await readJson(path.join(pluginRoot, '.agents/plugins/wheelchair-project/mcp_config.json'))).mcpServers;
      }
      assert.deepEqual(Object.keys(entries), process.platform === 'linux' ? ['wheelchair-tools', 'server', 'wheelchair-private-tools'] : ['wheelchair-tools', 'server']);
      assertEntry(entries['wheelchair-tools'], 'tool-bridge.js', f.worktree, script);
      assertEntry(entries.server, 'tool-launch.js', f.worktree, server);
    }
    assert.deepEqual(session.project_tools.folder, []);
  });
}

test('all invalid folder tools are reported without .mcp.json and clear on a clean start', async t => {
  const f = await fixture(t);
  const malformed = await putTool(f.worktree, 'malformed', 'Broken JSON');
  const missing = await putTool(f.worktree, 'missing', 'Missing description file');
  await fs.writeFile(path.join(malformed, 'tool.json'), '{');
  await fs.unlink(path.join(missing, 'tool.json'));
  const bad = await f.start();
  assert.doesNotMatch(await f.command(), /mcp_servers\.project_(?!wheelchair-private-tools)/);
  assert.deepEqual(bad.project_tools.folder.map(line => line.names), [['malformed'], ['missing']]);
  assert.match(bad.project_tools.folder[0].text, /not JSON/i);
  assert.match(bad.project_tools.folder[1].text, /missing/);
  await putTool(f.worktree, 'malformed', 'Fixed JSON');
  await fs.rm(missing, { recursive: true });
  const clean = await f.start();
  assert.ok(clean.project_tools.seq > bad.project_tools.seq);
  assert.deepEqual(clean.project_tools.folder, []);
  assert.match(await f.command(), /mcp_servers\.project_wheelchair-tools/);
});

test('Codex keeps .mcp.json entries when folder entries exceed the launch budget', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({
    mcpServers: { existing: { command: process.execPath, args: ["'".repeat(15800)] } },
  }));
  for (let i = 0; i < 20; i++) await putTool(f.worktree, `script-${i}`, 'Script');
  await putTool(f.worktree, 'standalone', 'Small server entry', 'server');
  const session = await f.start();
  const command = await f.command();
  assert.ok(command.includes('mcp_servers.project_existing.args='), 'existing server must fit by itself');
  assert.ok(command.includes('mcp_servers.project_standalone.command='), 'the smaller entry should still fit');
  assert.ok(!command.includes('mcp_servers.project_wheelchair-tools'), 'the bridge should exceed the remaining budget');
  assert.deepEqual(session.project_tools.clis.codex.lines.map(line => line.names), [['wheelchair-tools']]);
  assert.match(session.project_tools.clis.codex.lines[0].text, /over Codex's launch size limit/);
  if (process.platform === 'linux') {
    assert.ok(command.includes('mcp_servers.project_wheelchair-private-tools.command='), 'private bridge must still fit');
  }
});

test('Codex retains Linux wheelchair-private-tools when .mcp.json is near or over its launch budget', { skip: process.platform !== 'linux' }, async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({
    mcpServers: { existing: { command: process.execPath, args: ["'".repeat(16200)] } },
  }));
  const nearSession = await f.start();
  const nearCommand = await f.command();
  assert.ok(nearCommand.includes('mcp_servers.project_existing.command='));
  assert.ok(nearCommand.includes('mcp_servers.project_wheelchair-private-tools.command='));
  assert.ok(Buffer.byteLength(nearCommand, 'utf8') < 128 * 1024);
  assert.deepEqual(nearSession.project_tools.clis.codex.lines, []);

  await fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({
    mcpServers: { existing: { command: process.execPath, args: ["'".repeat(16500)] } },
  }));
  const overSession = await f.start();
  const overCommand = await f.command();
  assert.ok(!overCommand.includes('mcp_servers.project_existing.command='));
  assert.ok(overCommand.includes('mcp_servers.project_wheelchair-private-tools.command='));
  assert.deepEqual(overSession.project_tools.clis.codex.lines, [{
    names: ['existing'],
    text: 'existing: skipped on Codex: .mcp.json is too large to pass on the command line',
  }]);
});

test('sandboxed Codex registers folder entries with its account home', async t => {
  const f = await fixture(t);
  await putTool(f.worktree, 'script', 'Project script');
  await putTool(f.worktree, 'server', 'Project server', 'server');
  const accountDir = path.join(f.root, 'account');
  const session = await f.start({ mode: 'sandboxed', accountDir });
  const command = await f.command();
  assert.match(command, /tool-bridge\.js/); assert.match(command, /tool-launch\.js/);
  assert.equal((command.match(/--sandbox-cli/g) || []).length, 2);
  assert.ok(command.includes(accountDir)); assert.match(command, /tool_timeout_sec=260/);
  assert.ok(command.indexOf('project_wheelchair-tools.command') < command.indexOf('project_server.command'));
  assert.deepEqual(session.project_tools.clis.codex.lines, []);
  assert.deepEqual(f.machine.launchEnv(session, connectors.machine('codex'), accountDir).find(([key]) => key === 'CODEX_HOME'), ['CODEX_HOME', accountDir]);
});

test('sandboxed Codex skips Windows executables on WSL', async t => {
  const f = await fixture(t);
  const mount = path.join(f.root, 'mnt'); const exe = path.join(mount, 'c', 'tools', 'app.exe');
  await fs.mkdir(path.dirname(exe), { recursive: true }); await fs.writeFile(exe, '', { mode: 0o755 });
  for (const kind of ['script', 'server']) {
    const dir = await putTool(f.worktree, kind, kind, kind); const file = path.join(dir, 'tool.json');
    const tool = await readJson(file); tool[kind === 'script' ? 'run' : 'start'] = [exe]; await fs.writeFile(file, JSON.stringify(tool));
  }
  f.machine.win.detected = { wsl: true, mount };
  const session = await f.start({ mode: 'sandboxed' });
  assert.doesNotMatch(await f.command(), /(?:^|\/)tool-(bridge|launch)\.js/);
  assert.deepEqual(session.project_tools.folder.map(row => row.text), ['script', 'server'].map(name => `tool ${name}: skipped in sandboxed Codex (Windows programs cannot run inside Codex's Linux sandbox; set Codex to unrestricted in Settings to use it)`));
});

test('reviewers and mappers get no folder tools', async t => {
  const f = await fixture(t);
  await putTool(f.worktree, 'script', 'Project script');
  for (const role of ['reviewer', 'mapper']) {
    const session = await f.start({ role });
    assert.doesNotMatch(await f.command(), /mcp_servers\.project_(?!wheelchair-private-tools)/);
    assert.equal(session.shared_tools, undefined);
  }
});

test('.mcp.json entries win over a folder server and the script bridge', async t => {
  const f = await fixture(t);
  await putTool(f.worktree, 'script', 'Project script');
  await putTool(f.worktree, 'server', 'Project server', 'server');
  const names = ['wheelchair-tools', 'server'];
  await fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({
    mcpServers: Object.fromEntries(names.map(name => [name, { command: process.execPath, args: ['original.js'] }])),
  }));
  const session = await f.start();
  const command = await f.command();
  for (const name of names) assert.ok(command.includes(`mcp_servers.project_${name}.args=["original.js"]`));
  assert.doesNotMatch(command, /(?:^|\/)tool-(bridge|launch)\.js/);
  assert.deepEqual(session.project_tools.folder, names.map(name => ({
    names: [name], text: `tool ${name}: hidden by the .mcp.json server of the same name`,
  })));
});

test('shell instructions apply to Kimi and Pi and are not rewritten on resume', async t => {
  const f = await fixture(t);
  await putTool(f.worktree, 'server', 'Project server', 'server');
  const unusable = await putTool(f.worktree, 'script', 'Project script');
  const descriptionFile = path.join(unusable, 'tool.json');
  const tool = await readJson(descriptionFile);
  await fs.writeFile(descriptionFile, JSON.stringify({ ...tool, run: ['./missing-program'] }));
  const fallback = [{ cli: 'kimi' }, { cli: 'pi' }];
  const line = `Folder tools: this session can't call them through MCP. Run \`node ${path.resolve(__dirname, '../..')}/viewer/app/wc.js tool list\` to see them and \`node ${path.resolve(__dirname, '../..')}/viewer/app/wc.js tool run <name> --input '<json>'\` to run a script tool; give that shell command a timeout longer than the tool's timeout_seconds (default 120 s).`;
  for (const options of fallback) {
    const session = await f.start(options);
    assert.match(await fs.readFile(f.promptPath(session.name), 'utf8'), /Folder tools:/);
  }
  await putTool(f.worktree, 'script', 'Project script');
  for (const options of fallback) {
    const session = await f.start(options);
    const prompt = f.promptPath(session.name);
    assert.equal(await fs.readFile(prompt, 'utf8'), `role prompt\n\n${line}${options.cli !== 'codex' ? ' `wc.js tool run` runs tools that need keys on the machine with their keys; their key values never appear in the result.' : ''}`);
    // Give the prompt a known mtime so even a rewrite with identical content is observable.
    await fs.utimes(prompt, 100, 100);
    await f.machine.prepareLaunch(session, session, connectors.machine(session.cli), f.worktree, prompt, 'role prompt', true);
    assert.equal((await fs.stat(prompt)).mtimeMs, 100000);
    assert.equal(session.pending_initial, '');
  }
  for (const cli of ['codex', 'claude']) {
    const session = await f.start({ cli });
    assert.doesNotMatch(await fs.readFile(f.promptPath(session.name), 'utf8'), /Folder tools:/);
  }
});

test('resume and account switch reuse the saved commit and offer edited project tools', async t => {
  const f = await fixture(t);
  const remote = await sharedRepo(f);
  const localTool = await putTool(f.worktree, 'local', 'Original project description');
  const oldAccount = path.join(f.root, 'old-account');
  const newAccount = path.join(f.root, 'new-account');
  const oldHome = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = newAccount;
  t.after(() => {
    if (oldHome === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = oldHome;
  });
  const session = await f.start({ cli: 'claude', choice: remote.choice, accountDir: oldAccount });
  const pin = session.shared_tools;
  assert.equal(path.basename(pin.copy), remote.firstCommit);
  const sharedTool = path.join(pin.copy, '.wheelchair/tools/shared');
  async function descriptions(projectDescription) {
    const bridge = (await f.config(session))['wheelchair-tools'];
    assertEntry(bridge, 'tool-bridge.js', f.worktree, localTool, sharedTool);
    assert.deepEqual(await listedTools(bridge, f.worktree), [
      ['local', projectDescription], ['shared', 'First shared description'],
    ]);
    assert.deepEqual(session.shared_tools, pin);
  }
  await descriptions('Original project description');

  const nextCommit = await remote.advance('New shared description');
  const newer = await f.start({ choice: remote.choice });
  assert.equal(path.basename(newer.shared_tools.copy), nextCommit);
  assert.ok((await fs.stat(pin.copy)).isDirectory());
  const replacement = await sharedRepo(f, 'replacement');
  const changed = await f.start({ choice: replacement.choice });
  assert.equal(changed.shared_tools.repo, replacement.choice.repo);
  assert.equal(path.basename(changed.shared_tools.copy), replacement.firstCommit);
  assert.notEqual(changed.shared_tools.copy, pin.copy);
  const cleared = await f.start();
  assert.deepEqual(cleared.shared_tools, { repo: null, copy: null });

  await putTool(f.worktree, 'local', 'Edited on resume');
  const savedSessions = await readJson(f.machine.sessionsPath);
  const recovered = savedSessions[session.name];
  const launchInput = { cli: 'claude', role: 'worker', project, thread_id: threadId };
  const prompt = f.promptPath(session.name);
  await f.machine.prepareLaunch(launchInput, recovered, connectors.machine('claude'), f.worktree, prompt, 'role prompt', true);
  const resumedBridge = (await f.config(recovered))['wheelchair-tools'];
  assertEntry(resumedBridge, 'tool-bridge.js', f.worktree, localTool, sharedTool);
  assert.deepEqual(await listedTools(resumedBridge, f.worktree), [
    ['local', 'Edited on resume'], ['shared', 'First shared description'],
  ]);

  await putTool(f.worktree, 'local', 'Edited before switch');
  const broken = await putTool(f.worktree, 'broken', 'Becomes invalid during the switch');
  await fs.writeFile(path.join(broken, 'tool.json'), '{');
  const transcript = path.join(oldAccount, 'projects', 'test', `${session.cli_session_id}.jsonl`);
  await fs.mkdir(path.dirname(transcript), { recursive: true });
  await fs.writeFile(transcript, '{"type":"user"}\n');
  const snapshot = structuredClone(session);
  session.status = 'switching';
  session.switches = { next: { state: 'running' } };
  await f.machine.runSwitch(session, snapshot, {
    ...launchInput, switch_id: 'next', account: { id: 'default-claude' }, model: null, project_dir: f.root,
    shared_tools: replacement.choice,
  }, null);
  assert.equal(session.status, 'starting', JSON.stringify(f.events));
  assert.match(await f.command(), /--resume/);
  assert.ok(await f.machine.checkReady(session));
  assert.equal(session.switches.next.state, 'done');
  const ready = f.events.at(-1);
  assert.equal(ready.type, 'ready');
  assert.equal(ready.switch_id, 'next');
  assert.equal(ready.created_at, snapshot.created_at);
  assert.deepEqual(ready.project_tools, session.project_tools);
  assert.ok(ready.project_tools.seq > snapshot.project_tools.seq);
  assert.deepEqual(ready.project_tools.folder.map(line => line.names), [['broken']]);
  await descriptions('Edited before switch');
});

test('copy cleanup preserves live, recovered and starting pins and drops ended records', async t => {
  const f = await fixture(t);
  const remote = await sharedRepo(f);
  const live = await f.start({ choice: remote.choice });
  const parent = path.dirname(live.shared_tools.copy);
  const records = [
    { status: 'ready', recovered: true },
    { status: 'switching' },
    { status: 'starting', inProgress: true },
    { status: 'ended', ended: true },
    { status: 'stopped', ended: true },
    { status: 'failed', ended: true },
    { status: 'ready', ended_at: new Date().toISOString(), ended: true },
  ];
  for (const [i, record] of records.entries()) {
    const name = `wc-record-${i}`;
    const copy = path.join(parent, String(i).repeat(40));
    await fs.mkdir(copy);
    Object.assign(record, { name, shared_tools: { copy } });
    if (record.inProgress) f.machine.startingToolPins.add(record);
    else f.machine.sessions[name] = record;
  }
  const newestCommit = await remote.advance('Newest shared description');
  const next = await f.start({ choice: remote.choice });
  assert.equal(path.basename(next.shared_tools.copy), newestCommit);
  assert.ok((await fs.stat(live.shared_tools.copy)).isDirectory());
  for (const record of records) {
    const copy = record.shared_tools.copy;
    if (record.ended) await assert.rejects(fs.stat(copy), { code: 'ENOENT' }, record.name);
    else assert.ok((await fs.stat(copy)).isDirectory(), record.name);
  }
});

test("the shared project's own thread skips the shared copy and uses its worktree", async t => {
  const f = await fixture(t);
  const remote = await sharedRepo(f);
  const other = await f.start({ choice: remote.choice });
  assert.ok(other.shared_tools.copy);
  git(f.worktree, 'init');
  git(f.worktree, 'remote', 'add', 'origin', origin);
  git(f.worktree, 'config', `url.file://${remote.bare}.insteadOf`, origin);
  const own = await putTool(f.worktree, 'draft', 'Unmerged tool');
  const session = await f.start({ cli: 'claude', choice: { ...remote.choice, repo: 'Owner/Tools' } });
  assert.deepEqual(session.shared_tools, { repo: 'Owner/Tools', copy: null, own: true });
  assertEntry((await f.config(session))['wheelchair-tools'], 'tool-bridge.js', f.worktree, own);
  assert.deepEqual(session.project_tools.folder, []);
});

test('a project tool hides a shared tool with the same name', async t => {
  const f = await fixture(t);
  const remote = await sharedRepo(f);
  const local = await putTool(f.worktree, 'shared', 'Project description');
  const session = await f.start({ cli: 'claude', choice: remote.choice });
  assert.ok(session.shared_tools.copy);
  const bridge = (await f.config(session))['wheelchair-tools'];
  assertEntry(bridge, 'tool-bridge.js', f.worktree, local);
  assert.deepEqual(await listedTools(bridge, f.worktree), [['shared', 'Project description']]);
  assert.deepEqual(session.project_tools.folder.map(line => line.names), [['shared']]);
  assert.match(session.project_tools.folder[0].text, /hidden/);
});

test('Codex orders shared and project servers by name after the bridge', async t => {
  const f = await fixture(t);
  const remote = await sharedRepo(f);
  await putTool(remote.source, 'alpha', 'Shared server', 'server');
  git(remote.source, 'add', '.wheelchair');
  git(remote.source, 'commit', '-m', 'Add shared server');
  git(remote.source, 'push', 'origin', 'main');
  await putTool(f.worktree, 'zeta', 'Project server', 'server');
  await f.start({ choice: remote.choice });
  const command = await f.command();
  const names = [...command.matchAll(/mcp_servers\.project_([^.]+)\.command=/g)].map(match => match[1]);
  assert.deepEqual(names, process.platform === 'linux' ? ['wheelchair-tools', 'alpha', 'zeta', 'wheelchair-private-tools'] : ['wheelchair-tools', 'alpha', 'zeta']);
});

for (const step of ['ls-remote', 'fetch']) {
  test(`the shared refresh deadline kills a stalled git ${step} and launch completes`, { timeout: 7000 }, async t => {
    const f = await fixture(t);
    const remote = await sharedRepo(f);
    const pidFile = path.join(f.root, 'git-pid');
    await f.shim('git', `
case " $* " in
  *" ${step} "*) echo "$$" > '${pidFile}'; exec sleep 3;;
  ${step === 'fetch' ? '*" ls-remote "*) sleep 0.1;;' : ''}
esac
exec '${realGit}' "$@"
`);
    f.machine.sharedToolsDeadlineMs = 400;
    const before = Date.now();
    const session = await f.start({ choice: remote.choice });
    assert.ok(Date.now() - before < 1500, 'launch exceeded the single shared refresh deadline');
    assert.equal(session.status, 'ready');
    assert.equal(session.shared_tools.copy, null);
    assert.deepEqual(session.project_tools.folder, [{
      names: [], text: `shared tools couldn't be fetched: git ${step} timed out after 0.4 s`,
    }]);
    const pid = Number(await fs.readFile(pidFile, 'utf8'));
    assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
  });
}

test('a partial copy never publishes and launch uses the newest complete copy if present', async t => {
  const f = await fixture(t);
  const remote = await sharedRepo(f);
  const identity = await shared.identityFor(remote.source);
  const badTar = 'printf partial > "$3/partial"\necho fixture-extraction-failed >&2\nexit 1\n';
  await f.shim('tar', badTar);
  const none = await f.start({ choice: remote.choice });
  assert.equal(none.status, 'ready');
  assert.equal(none.shared_tools.copy, null);
  assert.match(none.project_tools.folder[0].text, /tar failed: fixture-extraction-failed/);
  assert.equal(shared.newestCopy(f.stateDir, identity), null);

  await fs.unlink(path.join(f.root, 'bin', 'tar'));
  const good = await f.start({ choice: remote.choice });
  const pin = good.shared_tools.copy;
  assert.equal(path.basename(pin), remote.firstCommit);
  const next = await remote.advance('New description');
  await f.shim('tar', badTar);
  const fallback = await f.start({ choice: remote.choice });
  assert.equal(fallback.status, 'ready');
  assert.equal(fallback.shared_tools.copy, pin);
  assert.deepEqual(fallback.project_tools.folder, []);
  assert.ok((await f.command()).includes(pin));
  assert.equal(shared.newestCopy(f.stateDir, identity), pin);
  const observed = await fs.readdir(path.dirname(pin));
  assert.ok(!observed.includes(next) && !observed.some(name => name.startsWith('.tmp-')));
  assert.match(shared.lastRefresh(f.stateDir, identity).error, /fixture-extraction-failed/);
});

test('two concurrent starts share one refresh and a later refresh advances the pointer', async t => {
  const f = await fixture(t);
  const remote = await sharedRepo(f);
  const identity = await shared.identityFor(remote.source);
  const fetchLog = path.join(f.root, 'fetches');
  await f.shim('git', `
case " $* " in
  *" fetch "*) echo fetch >> '${fetchLog}'; sleep 0.25;;
esac
exec '${realGit}' "$@"
`);
  const [first, second] = await Promise.all([f.start({ choice: remote.choice }), f.start({ choice: remote.choice })]);
  assert.equal(await fs.readFile(fetchLog, 'utf8'), 'fetch\n');
  assert.equal(path.basename(first.shared_tools.copy), remote.firstCommit);
  assert.equal(second.shared_tools.copy, first.shared_tools.copy);
  assert.equal(shared.newestCopy(f.stateDir, identity), first.shared_tools.copy);

  const laterCommit = await remote.advance('Later shared description');
  const later = await f.start({ choice: remote.choice });
  assert.equal(await fs.readFile(fetchLog, 'utf8'), 'fetch\nfetch\n');
  assert.equal(path.basename(later.shared_tools.copy), laterCommit);
  assert.equal(shared.newestCopy(f.stateDir, identity), later.shared_tools.copy);
});
test('agent tools endpoint and wc tool list use the session pin', async t => {
  const f = await fixture(t);
  const remote = await sharedRepo(f);
  const session = await f.start({ choice: remote.choice });
  const server = http.createServer((req, res) => f.machine.handle(req, res));
  const listening = once(server, 'listening');
  server.listen(0, '127.0.0.1');
  await listening;
  try {
    const origin = `http://127.0.0.1:${server.address().port}`;
    const request = token => fetch(`${origin}/v1/agent/tools`, {
      method: 'POST', headers: { 'x-wheelchair-session-token': token }, body: '{}', signal: AbortSignal.timeout(4000),
    });
    const denied = await request('invalid');
    assert.equal(denied.status, 401);
    const response = await request(session.token);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { worktree: f.worktree, shared_copy: session.shared_tools.copy, keyed_unavailable: null, keyed_run: 'local' });
    const result = await promisify(execFile)(process.execPath, [path.join(__dirname, '../../viewer/app/wc.js'), 'tool', 'list'], {
      env: { ...process.env, WHEELCHAIR_MACHINE_ORIGIN: origin, WHEELCHAIR_SESSION_TOKEN: session.token },
      timeout: 5000,
    });
    assert.match(result.stdout, /shared/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('shell-only sessions report keyed tools and include the starting clause', async t => {
  const f = await fixture(t); git(f.worktree, 'init');
  for (const name of ['first', 'second']) { const dir = await putTool(f.worktree, name, name); const file = path.join(dir, 'tool.json'); await fs.writeFile(file, JSON.stringify({ ...(await readJson(file)), keys: ['TOKEN'] })); }
  for (const options of [{cli:'kimi'}, {cli:'pi'}]) {
    const session = await f.start(options), lines = session.project_tools.keyed[session.name];
    assert.equal(lines.length, 2); assert.doesNotMatch(await f.command(), /tool-bridge\.js/);
    const prompt = await fs.readFile(f.promptPath(session.name), 'utf8');
    if (options.cli === 'codex') {
      assert.deepEqual(lines.map(line => line.text), ['first','second'].map(name => `tool ${name} needs keys, which ${connectors.machine(session.cli).keyedToolsReason(session)}`));
      assert.match(prompt, /Tools that need keys aren't available/);
    } else {
      assert.deepEqual(lines.map(line => line.text), ['first','second'].map(name => `tool ${name} needs key TOKEN, not set on this machine when this session started; set it and run again`));
      assert.match(prompt, /runs tools that need keys on the machine/); assert.doesNotMatch(prompt, /Tools that need keys aren't available/);
    }
  }
});

async function keyedTool(worktree, name, keys=['TOKEN'], kind='script') {
  const dir=await putTool(worktree,name,name,kind), file=path.join(dir,'tool.json');
  await fs.writeFile(file,JSON.stringify({...await readJson(file),keys})); return dir;
}

test('keyed discovery omits missing keys and keeps secrets out of launch artifacts', async t => {
  const {projectIdentity,writeKeyStore}=require('../lib/project-keys'); const f=await fixture(t); git(f.worktree,'init');
  const dir=await keyedTool(f.worktree,'secret');
  const missing=await f.start({cli:'claude'}); assert.equal((await f.config(missing))['wheelchair-tools'], undefined); assert.equal(missing.project_tools.folder[0].text,'tool secret needs key TOKEN, not set on this machine');
  const value='sentinelvalue123'; await writeKeyStore(f.stateDir,await projectIdentity(f.worktree),{set:{TOKEN:value}});
  for(const cli of ['claude','codex']) {
    const session=await f.start({cli}); const artifacts=[await f.command(),JSON.stringify(session.command),await fs.readFile(f.promptPath(session.name),'utf8')];
    if(cli==='claude') { const config=await f.config(session); assert.ok(config['wheelchair-tools'].args.includes(dir)); artifacts.push(JSON.stringify(config)); }
    else assert.match(artifacts[0],/tool-bridge/);
    for(const artifact of artifacts) assert.ok(!artifact.includes(value));
  }
});

test('shared project uses shared store and missing shared tool identifies its source', async t => {
  const {writeSharedKeys}=require('../lib/shared-keys'); const f=await fixture(t); const remote=await sharedRepo(f);
  await keyedTool(remote.source,'shared'); await keyedTool(remote.source,'shared-server',['TOKEN'],'server'); git(remote.source,'add','.wheelchair'); git(remote.source,'commit','-m','keyed'); git(remote.source,'push','origin','main');
  const missing=await f.start({cli:'claude',choice:remote.choice}); assert.equal(missing.project_tools.folder.find(line=>line.names?.includes('shared'))?.text,'shared tool shared needs key TOKEN, not set on this machine'); assert.equal(missing.project_tools.folder.find(line=>line.names?.includes('shared-server'))?.text,'shared tool shared-server needs key TOKEN, not set on this machine'); const missingConfig=await f.config(missing); assert.equal(missingConfig['wheelchair-tools'],undefined); assert.equal(missingConfig['shared-server'],undefined);
  git(f.worktree,'init'); git(f.worktree,'remote','add','origin',origin); git(f.worktree,'config',`url.file://${remote.bare}.insteadOf`,origin);
  const dir=await keyedTool(f.worktree,'own'); await writeSharedKeys(f.stateDir,{set:{TOKEN:'sharedvalue'}});
  const own=await f.start({cli:'claude',choice:remote.choice}); assert.equal(own.shared_tools.own,true);
  const args=(await f.config(own))['wheelchair-tools'].args; assert.ok(args.includes(dir)); assert.equal(args[args.indexOf('--key-store')+1],'shared');
});

test('keyed server discovery checks keys and keeps values out of entries', async t => {
  const {projectIdentity,writeKeyStore}=require('../lib/project-keys'); const f=await fixture(t); git(f.worktree,'init');
  await keyedTool(f.worktree,'bad',['TOKEN'],'server'); await putTool(f.worktree,'good','good','server');
  const missing=await f.start({cli:'claude'}), entries=await f.config(missing);
  assert.equal(entries.bad,undefined); assert.ok(entries.good); assert.equal(missing.project_tools.folder[0].text,'tool bad needs key TOKEN, not set on this machine');
  const value='sentinelservervalue'; await writeKeyStore(f.stateDir,await projectIdentity(f.worktree),{set:{TOKEN:value}});
  const present=await f.start({cli:'claude'}), entry=(await f.config(present)).bad;
  assert.ok(entry.args.includes('--state-dir')); assert.ok(entry.args.includes(f.stateDir)); assert.ok(entry.args.includes('--key-store')); assert.ok(entry.args.includes('project')); assert.ok(entry.args.includes('--key')); assert.ok(entry.args.includes('TOKEN')); assert.ok(!JSON.stringify(entry).includes(value));
  for (const options of [{cli:'kimi'},{cli:'pi'},{mode:'sandboxed'}]) { const session=await f.start(options); assert.ok(!session.project_tools.folder.some(line=>line.text.includes('needs key TOKEN'))); }
  const files=await fs.readdir(path.join(f.stateDir,'project-keys')); await fs.writeFile(path.join(f.stateDir,'project-keys',files[0]),'{');
  const unreadable=await f.start({cli:'claude'}); assert.equal(unreadable.project_tools.folder.find(line=>line.names?.includes('bad'))?.text,"the key store on this machine can't be read");
});

test('agent routes report key status and sandbox restriction without values', async t => {
  const {projectIdentity,writeKeyStore}=require('../lib/project-keys'); const f=await fixture(t); git(f.worktree,'init');
  await keyedTool(f.worktree,'secret',['SET','MISSING','BAD']); await keyedTool(f.worktree,'srv',['SET'],'server'); await writeKeyStore(f.stateDir,await projectIdentity(f.worktree),{set:{SET:'sentinelvalue',BAD:'short'}});
  const unrestricted=await f.start(), sandbox=await f.start({mode:'sandboxed'}), eligible=await f.start({cli:'kimi'}); const server=http.createServer((req,res)=>f.machine.handle(req,res)); server.listen(0,'127.0.0.1'); await once(server,'listening');
  try {
    const request=async (session,route)=>{const response=await fetch(`http://127.0.0.1:${server.address().port}/v1/agent/${route}`,{method:'POST',headers:{'x-wheelchair-session-token':session.token},body:'{}',signal:AbortSignal.timeout(4000)}); assert.equal(response.status,200); return response.json();};
    assert.equal((await request(eligible,'tools')).keyed_run,'machine'); assert.equal((await request(unrestricted,'tools')).keyed_run,'local'); assert.equal((await request(unrestricted,'tools')).keyed_unavailable,null); assert.equal((await request(sandbox,'tools')).keyed_unavailable,null);
    const result=await request(unrestricted,'tool-keys'); assert.ok(!JSON.stringify(result).includes('sentinelvalue')); assert.deepEqual(result.tools.find(row=>row.name==='secret').keys,[{name:'SET',set:true,reason:null},{name:'MISSING',set:false,reason:'not set on this machine'},{name:'BAD',set:false,reason:'value too short (under 8 characters)'}]); assert.deepEqual(result.tools.find(row=>row.name==='srv').keys,[{name:'SET',set:true,reason:null}]);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});

test('shell-only keyed lines survive other sessions and disappear after end', async t => {
  const f=await fixture(t); git(f.worktree,'init'); await keyedTool(f.worktree,'first'); await keyedTool(f.worktree,'second');
  const a=await f.start({cli:'kimi'}), b=await f.start({cli:'pi'});
  assert.equal(b.project_tools.keyed[a.name].length,2); assert.equal(b.project_tools.keyed[b.name].length,2);
  f.machine.sessions[a.name].status='ended'; const c=await f.start({mode:'sandboxed'});
  assert.equal(c.project_tools.keyed[a.name],undefined); assert.equal(c.project_tools.keyed[b.name].length,2);
});

test('starting prompt excludes keyed clause for keyless or hidden shared scripts', async t => {
  const f=await fixture(t); await putTool(f.worktree,'shared','local'); const remote=await sharedRepo(f);
  await keyedTool(remote.source,'shared'); git(remote.source,'add','.wheelchair'); git(remote.source,'commit','-m','keyed'); git(remote.source,'push','origin','main');
  for(const options of [{cli:'kimi'},{mode:'sandboxed'}]) {
    const plain=await f.start(options); assert.doesNotMatch(await fs.readFile(f.promptPath(plain.name),'utf8'),/Tools that need keys/);
    const hidden=await f.start({...options,choice:remote.choice}); assert.doesNotMatch(await fs.readFile(f.promptPath(hidden.name),'utf8'),/Tools that need keys/); assert.deepEqual(hidden.project_tools.keyed[hidden.name],[]);
  }
});


test('worker on its own worktree reports its missing project and shared keys', async t => {
  const f = await fixture(t); git(f.worktree, 'init');
  git(f.worktree, 'config', 'user.email', 'test@example.com'); git(f.worktree, 'config', 'user.name', 'Test');
  git(f.worktree, 'commit', '--allow-empty', '-m', 'base');
  const workerWorktree = path.join(f.root, 'worker-worktree'); git(f.worktree, 'worktree', 'add', '--detach', workerWorktree);
  await keyedTool(workerWorktree, 'own');
  const remote = await sharedRepo(f); await keyedTool(remote.source, 'shared');
  git(remote.source, 'add', '.wheelchair'); git(remote.source, 'commit', '-m', 'keyed shared'); git(remote.source, 'push', 'origin', 'main');
  const session = await f.start({ cli: 'kimi', choice: remote.choice, sessionWorktree: workerWorktree });
  assert.deepEqual(session.project_tools.keyed[session.name].map(line => line.text), [
    'tool own needs key TOKEN, not set on this machine when this session started; set it and run again',
    'shared tool shared needs key TOKEN, not set on this machine when this session started; set it and run again',
  ]);
});
async function keyedLauncherFixture(t) {
  const root = await makeTemp('keyed-launch-'), dir = await putTool(root, 'server', 'server', 'server'), state = path.join(root, 'state');
  const file = path.join(dir, 'tool.json'), tool = JSON.parse(await fs.readFile(file, 'utf8')); tool.keys = ['TOKEN']; await fs.writeFile(file, JSON.stringify(tool));
  await fs.writeFile(path.join(dir, 'tool.js'), `const readline = require('node:readline');\nprocess.stderr.write('diagnostic ' + process.env.TOKEN + '\\n');\nreadline.createInterface({input:process.stdin}).on('line', line => { const v = JSON.parse(line); process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:v.id,result:process.env.TOKEN})+'\\n'); });\n`);
  await require('../lib/shared-keys').writeSharedKeys(state, { set: { TOKEN: 'secretvalue123' } });
  const args = [path.join(__dirname, '../lib/tool-launch.js'), '--project-dir', root, '--tool', dir, '--state-dir', state, '--key-store', 'shared', '--key', 'TOKEN'];
  const run = (extra = {}, argv = args) => spawn(process.execPath, argv, { env: { ...process.env, ...extra }, stdio: ['pipe', 'pipe', 'pipe'] });
  return { dir, file, tool, args, run };
}

test('keyed launcher reads the store, redacts output and detects changed keys', { timeout: 10000 }, async t => {
  const f = await keyedLauncherFixture(t), child = f.run();
  let output = '', errors = ''; child.stdout.on('data', b => output += b); child.stderr.on('data', b => errors += b);
  child.stdin.end('{"jsonrpc":"2.0","id":1,"method":"test"}\n');
  const [code] = await once(child, 'close'); assert.equal(code, 0); assert.match(output, /\[key\]/); assert.doesNotMatch(output + errors, /secretvalue123/); assert.match(errors, /diagnostic \[key\]/);
  delete f.tool.keys; await fs.writeFile(f.file, JSON.stringify(f.tool));
  const changed = f.run(); let error = ''; changed.stderr.on('data', b => error += b); changed.stdin.end(); const [changedCode] = await once(changed, 'close'); assert.equal(changedCode, 1); assert.match(error, /its keys changed/);
});

test('keyed launcher refuses child-process debugging and missing values', { timeout: 10000 }, async t => {
  const f = await keyedLauncherFixture(t);
  for (const [env, expected] of [[{ NODE_DEBUG: 'child_process' }, /Node debug output/], [{}, /needs key TOKEN/]]) {
    if (!env.NODE_DEBUG) await require('../lib/shared-keys').writeSharedKeys(path.join(path.dirname(path.dirname(path.dirname(f.dir))), 'state'), { remove: ['TOKEN'] });
    const child = f.run(env); let error = ''; child.stderr.on('data', b => error += b); child.stdin.end(); const [code] = await once(child, 'close'); assert.equal(code, 1); assert.match(error, expected); assert.doesNotMatch(error, /secretvalue123/);
  }
});

test('held server request waits for the end of the client line before injection', { timeout: 10000 }, async t => {
  const f = await keyedLauncherFixture(t);
  await fs.writeFile(path.join(f.dir, 'tool.js'), `process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:9,method:process.env.TOKEN})+'\\n');\nlet input=''; process.stdin.on('data', b => input += b); process.stdin.on('end', () => { process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:1,result:input})+'\\n'); });`);
  const child = f.run(); let output = '', errors = ''; child.stdout.on('data', b => output += b); child.stderr.on('data', b => errors += b);
  child.stdin.write('{"id":1,');
  await new Promise((resolve, reject) => { const deadline = setTimeout(() => reject(new Error('held request deadline')), 5000); const onData = () => { if (errors.includes('held back')) { clearTimeout(deadline); child.stderr.off('data', onData); resolve(); } }; child.stderr.on('data', onData); onData(); });
  child.stdin.end('"method":"call"}\n');
  const [code] = await once(child, 'close'); assert.equal(code, 0);
  const input = JSON.parse(output).result.trimEnd().split('\n'); assert.equal(input[0], '{"id":1,"method":"call"}'); assert.equal(JSON.parse(input[1]).id, 9);
});

async function keyedRunScript(t, script) {
  const f = await keyedLauncherFixture(t);
  await fs.writeFile(path.join(f.dir, 'tool.js'), script);
  return f;
}
function collectLaunch(child) {
  const out = [], err = [];
  child.stdout.on('data', b => out.push(b)); child.stderr.on('data', b => err.push(b));
  return { out, err, closed: once(child, 'close') };
}

test('keyed server receives env without exposing it in arguments', { timeout: 10000 }, async t => {
  const f = await keyedRunScript(t, `process.stdout.write(JSON.stringify({env: process.env.TOKEN, argv: process.argv})+'\\n');`);
  assert(!f.args.join(' ').includes('secretvalue123'));
  const child = f.run(), c = collectLaunch(child); child.stdin.end();
  assert.equal((await c.closed)[0], 0); const result = JSON.parse(Buffer.concat(c.out));
  assert.equal(result.env, '[key]'); assert(!JSON.stringify(result.argv).includes('secretvalue123'));
});

test('keyless entry refuses a server that gained keys', { timeout: 10000 }, async t => {
  const f = await keyedLauncherFixture(t), child = f.run({}, f.args.slice(0, -2)), c = collectLaunch(child);
  child.stdin.end(); assert.equal((await c.closed)[0], 1); assert.match(Buffer.concat(c.err).toString(), /its keys changed/);
});

test('keyed client can wait for each reply before sending the next', { timeout: 10000 }, async t => {
  const f = await keyedRunScript(t, `require('readline').createInterface({input:process.stdin}).on('line',l=>process.stdout.write(JSON.stringify({id:JSON.parse(l).id,result:'ok'})+'\\n'));`);
  const child = f.run(), lines = createInterface({ input: child.stdout }), iterator = lines[Symbol.asyncIterator](), closed = once(child, 'close'); child.stderr.resume();
  for (let i = 0; i < 3; i++) { child.stdin.write(JSON.stringify({id:i})+'\n'); assert.equal(JSON.parse((await iterator.next()).value).id, i); }
  child.stdin.end(); assert.equal((await closed)[0], 0);
});

test('stderr redacts a key across the piece edge and preserves long ordinary lines', { timeout: 10000 }, async t => {
  const f = await keyedRunScript(t, `process.stderr.write('word '.repeat(817)+'se' + process.env.TOKEN.slice(2)+'\\n'+'ordinary '.repeat(2500)+'\\n');`);
  const child = f.run(), c = collectLaunch(child); child.stdin.end(); assert.equal((await c.closed)[0], 0);
  assert.equal(Buffer.concat(c.err).toString(), 'word '.repeat(817)+'[key]\n'+'ordinary '.repeat(2500)+'\n');
});

test('server output is fully delivered after stdin closes', { timeout: 15000 }, async t => {
  const f = await keyedRunScript(t, `process.stdin.resume(); process.stdin.on('end',()=>process.stdout.write(JSON.stringify({id:1,result:'x'.repeat(1000000)})+'\\n'));`);
  const child = f.run(), c = collectLaunch(child); child.stdin.end(); assert.equal((await c.closed)[0], 0);
  assert.equal(JSON.parse(Buffer.concat(c.out)).result.length, 1000000);
});

test('server exit with inherited stdout held open has a post-exit deadline', { timeout: 10000 }, async t => {
  const f = await keyedRunScript(t, `require('child_process').spawn(process.execPath,['-e','setTimeout(()=>{},10000)'],{stdio:['ignore','inherit','inherit']}).unref(); process.stdout.write('{"id":1,"result":"done"}\\n');`);
  const child = f.run({ WHEELCHAIR_RELAY_POST_EXIT_MS: '150' }), c = collectLaunch(child), start = Date.now(); child.stdin.end(); assert.equal((await c.closed)[0], 0);
  assert(Date.now() - start < 2000); assert.equal(JSON.parse(Buffer.concat(c.out)).result, 'done');
});

test('closed server stdin does not prevent output or client shutdown', { timeout: 10000 }, async t => {
  const f = await keyedRunScript(t, `process.stdin.destroy(); process.stdout.write('{"id":1,"result":"done"}\\n'); setTimeout(()=>process.exit(0),150);`);
  const child = f.run(), c = collectLaunch(child); child.stdin.on('error',()=>{}); child.stdin.write('x'.repeat(1000000));
  await new Promise(resolve => setTimeout(resolve, 250)); child.stdin.end(); assert.equal((await c.closed)[0], 0);
  assert.equal(JSON.parse(Buffer.concat(c.out)).result, 'done');
});

test('paused client receives final server reply past the stop grace window', { timeout: 10000 }, async t => {
  const f = await keyedRunScript(t, `process.stdin.resume(); process.stdin.on('end',()=>{process.stdout.write(JSON.stringify({id:1,result:'x'.repeat(1000000)})+'\\n'); setTimeout(()=>{},2500);});`);
  const child = f.run({ WHEELCHAIR_RELAY_STOP_GRACE_MS: '500' }), out = []; child.stderr.resume(); const closed = once(child, 'close'); child.stdin.end();
  await new Promise(resolve => setTimeout(resolve, 750)); child.stdout.on('data', b => out.push(b));
  await closed; assert.equal(JSON.parse(Buffer.concat(out)).result.length, 1000000);
});

test('oversized lines use only a complete id before the cutoff', { timeout: 30000 }, async t => {
  const f = await keyedRunScript(t, `const big='x'.repeat(33*1024*1024); process.stdout.write('{"id":7,"result":"'+big+'"}\\n{"result":"'+big+'","id":8}\\n');`);
  const child = f.run(), c = collectLaunch(child); child.stdin.end(); assert.equal((await c.closed)[0], 0);
  const lines = Buffer.concat(c.out).toString().trim().split('\n'); assert.equal(lines.length, 1); assert.equal(JSON.parse(lines[0]).id, 7); assert.match(lines[0], /over 32 MiB/);
  assert.equal((Buffer.concat(c.err).toString().match(/over 32 MiB/g) || []).length, 2);
});

test('server exit during paused output still delivers every reply after resume', { timeout: 10000 }, async t => {
  const f = await keyedRunScript(t, `for(let i=0;i<3;i++) process.stdout.write(JSON.stringify({id:i,result:'x'.repeat(1000000)})+'\\n');`);
  const child = f.run({ WHEELCHAIR_RELAY_POST_EXIT_MS: '150' }), out = [], closed = once(child, 'close'); child.stderr.resume(); child.stdin.end();
  await new Promise(resolve => setTimeout(resolve, 300)); child.stdout.on('data', b => out.push(b));
  assert.equal((await closed)[0], 0); const lines = Buffer.concat(out).toString().trim().split('\n'); assert.equal(lines.length, 3); assert.deepEqual(lines.map(l => JSON.parse(l).id), [0,1,2]);
});

test('closing the client stdout kills a blocked server group', { timeout: 10000 }, async t => {
  const f = await keyedRunScript(t, `const b=JSON.stringify({id:1,result:'x'.repeat(1000000)})+'\\n'; function send(){while(process.stdout.write(b)){} process.stdout.once('drain',send)} send();`);
  const child = f.run({ WHEELCHAIR_RELAY_GONE_GRACE_MS: '200' }), closed = once(child, 'close'); child.stderr.resume(); child.stdin.on('error',()=>{});
  await new Promise(resolve => setTimeout(resolve, 150)); const start = Date.now(); child.stdout.destroy();
  assert.equal((await closed)[0], 1); assert(Date.now() - start < 2000);
});

test('2 MiB client request reaches a server that delays reading', { timeout: 10000 }, async t => {
  const f = await keyedRunScript(t, `setTimeout(()=>{let n=0; process.stdin.on('data',b=>n+=b.length); process.stdin.on('end',()=>process.stdout.write(JSON.stringify({id:1,result:n})+'\\n'));},150);`);
  const child = f.run(), c = collectLaunch(child), chunk = Buffer.alloc(65536, 120);
  for (let i = 0; i < 32; i++) if (!child.stdin.write(chunk)) await once(child.stdin, 'drain');
  child.stdin.end(); assert.equal((await c.closed)[0], 0); assert.equal(JSON.parse(Buffer.concat(c.out)).result, 2 * 1024 * 1024);
});

test('keyless launcher still spawns with inherited stderr', { timeout: 10000 }, async t => {
  const f = await keyedLauncherFixture(t); delete f.tool.keys; await fs.writeFile(f.file, JSON.stringify(f.tool));
  const spy = path.join(f.dir, 'spy.js'), record = path.join(f.dir, 'spawn.json');
  await fs.writeFile(spy, `const fs=require('fs'), cp=require('child_process'), orig=cp.spawn; cp.spawn=function(p,a,o){if(Array.isArray(o.stdio)) fs.writeFileSync(process.env.SPAWN_RECORD,JSON.stringify(o.stdio)); return orig.apply(this,arguments)};`);
  const child = f.run({ NODE_OPTIONS: `--require=${spy}`, SPAWN_RECORD: record }, f.args.slice(0, -2)); child.stdout.resume(); child.stderr.resume();
  const closed = once(child, 'close');
  for (let i = 0; i < 150; i++) { try { await fs.access(record); break; } catch { await new Promise(resolve => setTimeout(resolve, 20)); } }
  child.stdin.end(); await closed;
  assert.deepEqual(JSON.parse(await fs.readFile(record, 'utf8')), ['pipe','pipe','inherit']);
});

// Exercise detection through the launcher, recording the exact bytes delivered in both directions.
async function detectionLaunch(t, { keys = ['secretvalue123'], lines, injected = 0, timeout = 20000 }) {
  const f = await keyedLauncherFixture(t);
  const state = path.join(path.dirname(path.dirname(path.dirname(f.dir))), 'state');
  f.tool.keys = keys.map((_, i) => `KEY${i}`);
  await fs.writeFile(f.file, JSON.stringify(f.tool));
  await require('../lib/shared-keys').writeSharedKeys(state, { set: Object.fromEntries(f.tool.keys.map((name, i) => [name, keys[i]])) });
  const payload = path.join(f.dir, 'payload'), received = path.join(f.dir, 'received');
  await fs.writeFile(payload, lines);
  await fs.writeFile(path.join(f.dir, 'tool.js'), `const fs=require('fs'); let input=''; let started=false; process.stdin.on('data',b=>{ input+=b; fs.writeFileSync(${JSON.stringify(received)},input); if(!started){started=true; process.stdout.write(fs.readFileSync(${JSON.stringify(payload)}),()=>{if(!${injected}) setTimeout(()=>process.exit(0),50)}); } if(input.split('\\n').length-1 >= ${injected + 1} && ${injected}) process.exit(0); });`);
  const args = f.args.slice(0, -2); for (const name of f.tool.keys) args.push('--key', name);
  const child = f.run({}, args), c = collectLaunch(child), start = Date.now();
  child.stdin.write('client seed\n');
  let timer; try {
    const result = await Promise.race([c.closed, new Promise((_, reject) => { timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('detection launcher deadline')); }, timeout); })]);
    assert.equal(result[0], 0);
  } finally { clearTimeout(timer); child.stdin.destroy(); }
  return { stdout: Buffer.concat(c.out).toString(), stderr: Buffer.concat(c.err).toString(), stdin: await fs.readFile(received, 'utf8'), elapsed: Date.now() - start };
}
const heldNote = (kind, reason = 'contained one of its keys') => `tool server: held back a ${kind} that ${reason}\n`;
const heldReply = (id, reason = 'contained one of its keys') => `{"jsonrpc":"2.0","id":${id},"error":{"code":-32603,"message":"tool server: its reply ${reason} and was held back"}}\n`;
const heldRequest = (id, reason = 'contained one of this tool\'s keys') => `{"jsonrpc":"2.0","id":${id},"error":{"code":-32603,"message":"held back by wheelchair: the request ${reason}"}}\n`;

test('launcher preserves clean bytes and handles keys in replies and notifications', { timeout: 20000 }, async t => {
  const lines = ' { "id" : 9007199254740993, "result":1.0 }\r\n' +
    '{"id":1,"result":"secretvalue123"}\n' +
    '{"id":2,"result":"\\u0073ecretvalue123"}\n' +
    '{"id":9007199254740993,"result":{"secretvalue123":1}}\n' +
    '{"id":"odd \\u0069d","result":{"secretvalue123":1}}\n' +
    '{"id":"secretvalue123","result":0}\n' +
    '{"method":"note","params":"secretvalue123"}\n' +
    '{"method":"note","secretvalue123":1}\n' +
    '{"method":"call","id":4,"params":"secretvalue123"}\n';
  const r = await detectionLaunch(t, { lines });
  assert.equal(r.stdout, ' { "id" : 9007199254740993, "result":1.0 }\r\n' + '{"id":1,"result":"[key]"}\n' + heldReply('2') + heldReply('9007199254740993') + heldReply('"odd \\u0069d"') + '{"method":"note","params":"[key]"}\n' + '{"method":"call","id":4,"params":"[key]"}\n');
  assert.equal(r.stdin, 'client seed\n');
  assert.equal(r.stderr, heldNote('reply').repeat(4) + heldNote('message'));
});

test('launcher holds escaped slashes and server methods and sends the request error to the server', { timeout: 20000 }, async t => {
  const lines = '{"id":5,"result":"roots\\/list"}\n{"id":7,"method":"roots/list"}\n';
  const r = await detectionLaunch(t, { keys: ['roots/list'], lines, injected: 1 });
  assert.equal(r.stdout, heldReply('5'));
  assert.equal(r.stdin, 'client seed\n' + heldRequest('7'));
  assert.equal(r.stderr, heldNote('reply') + heldNote('request'));
});

test('launcher holds escaped-only and escape-overlapping matches', { timeout: 20000 }, async t => {
  const r = await detectionLaunch(t, { keys: ['1secret123', 'ABCDEFGH'], lines: '{"id":1,"result":"\\u0041BCDEFGH"}\n{"id":2,"result":"\\u0031secret123"}\n' });
  assert.equal(r.stdout, heldReply('1') + heldReply('2')); assert.equal(r.stdin, 'client seed\n'); assert.equal(r.stderr, heldNote('reply').repeat(2));
});

test('launcher retains matches in early and late detection batches', { timeout: 20000 }, async t => {
  const filler = '%20xxxxxxxx '.repeat(90000);
  const escaped = [...'secretvalue123'].map(c => '%' + c.charCodeAt(0).toString(16)).join('');
  const r = await detectionLaunch(t, { lines: `{"id":1,"result":"${escaped} ${filler}"}\n{"id":2,"result":"${filler}${escaped}"}\n` });
  assert.equal(r.stdout, heldReply('1') + heldReply('2')); assert.equal(r.stdin, 'client seed\n'); assert.equal(r.stderr, heldNote('reply').repeat(2));
});

test('launcher reports an oversized server request to that server', { timeout: 20000 }, async t => {
  const reason = 'was over 32 MiB';
  const r = await detectionLaunch(t, { lines: '{"id":8,"method":"test","params":"' + 'x'.repeat(33 * 1024 * 1024) + '"}\n', injected: 1 });
  assert.equal(r.stdout, ''); assert.equal(r.stdin, 'client seed\n' + heldRequest('8', reason)); assert.equal(r.stderr, heldNote('request', reason));
});

test('launcher passes an 8 MiB base64 reply with absent keys within five seconds', { timeout: 10000 }, async t => {
  const lines = '{"id":1,"result":"' + 'A'.repeat(4 * 1024 * 1024) + '\\/' + 'A'.repeat(4 * 1024 * 1024) + '"}\n';
  const r = await detectionLaunch(t, { keys: ['e3' + 'x'.repeat(38), 'n6' + 'y'.repeat(38)], lines, timeout: 5000 });
  assert(r.elapsed < 5000, `elapsed ${r.elapsed}`); assert.equal(r.stdout, lines); assert.equal(r.stdin, 'client seed\n'); assert.equal(r.stderr, '');
});

test('folder Godot tool reaches every MCP connector and its prompt', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.worktree, 'project.godot'), '');
  const dir = await putTool(f.worktree, 'godot', 'Godot', 'server');
  await fs.writeFile(path.join(dir, 'tool.json'), JSON.stringify({ name: 'godot', description: 'Godot', kind: 'server', start: [process.execPath, 'godot-ai', 'attach'] }));
  for (const cli of ['claude', 'codex', 'agy']) {
    const session = await f.start({ cli });
    assert.deepEqual(session.editor_tools, ['godot']);
    const prompt = await fs.readFile(f.promptPath(session.name), 'utf8');
    assert.match(prompt, /session_manage/); assert.match(prompt, /trailing slash/);
  }
});

function simulatedWsl(f) {
  f.machine.win.detected.wsl = true;
  f.machine.win.detected.mount = '/mnt';
  f.machine.win.beforeLaunch = async () => {};
  f.machine.win.sessionEnv = async () => ({ WHEELCHAIR_WINDOWS_PROJECT: 'C:\\copy' });
  f.machine.win.bridgeHealth = () => ({ ok: true });
}

for (const cli of ['claude', 'codex', 'agy']) test(`${cli} real launch guards Godot while preserving Unity behavior`, async t => {
  const f = await fixture(t); simulatedWsl(f);
  const exe = '/mnt/c/tools/tool.exe';
  const unity = { command: exe, args: ['mcp-for-unity'] };
  const godot = { command: exe, args: ['godot-ai', 'attach'], env: { SAMPLE: 'value' }, extra: 'kept' };
  const ordinary = { ...godot, args: ['serve'] };
  const writeServers = servers => fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({ mcpServers: servers }));
  let captured;
  const commandFor = f.machine.commandFor.bind(f.machine);
  f.machine.commandFor = (...args) => { const built = commandFor(...args); captured = { built, context: args[6] }; return built; };
  await writeServers({ unity, ordinary });
  const baseline = await f.start({ cli });
  const baselinePrompt = await fs.readFile(f.promptPath(baseline.name), 'utf8');
  const baselineContext = captured.context;
  const baselineBuilt = captured.built;
  await writeServers({ unity, ordinary, godot });
  const session = await f.start({ cli });
  const { context, built } = captured;
  assert.deepEqual(context.replaceEntries.godot, { ...godot, command: process.execPath, args: [path.join(__dirname, '../lib/godot-guard.js'), '--', exe, ...godot.args] });
  assert.deepEqual(context.replaceEntries.unity, baselineContext.replaceEntries.unity);
  assert.deepEqual(built.loaded.find(e => e.name === 'unity'), baselineBuilt.loaded.find(e => e.name === 'unity'));
  assert.deepEqual(built.loaded.find(e => e.name === 'godot'), { name: 'godot', windows: true, wrapped: false });
  assert.deepEqual(session.editor_tools, ['unity', 'godot']);
  const prompt = await fs.readFile(f.promptPath(session.name), 'utf8');
  assert.equal(prompt.slice(prompt.indexOf('Unity:')), baselinePrompt.slice(baselinePrompt.indexOf('Unity:')));
  assert.match(prompt, /Godot: your project copy on Windows/);
  if (cli === 'codex') {
    assert.deepEqual(built.argv.filter(arg => arg.startsWith('mcp_servers.project_unity.')), baselineBuilt.argv.filter(arg => arg.startsWith('mcp_servers.project_unity.')));
    const fields = name => built.argv.filter(arg => arg.startsWith(`mcp_servers.project_${name}.`)).map(arg => arg.slice(`mcp_servers.project_${name}.`.length).split('=')[0]).filter(key => key !== 'startup_timeout_sec').sort();
    assert.deepEqual(fields('godot'), fields('ordinary'));
    assert.ok(built.argv.includes('mcp_servers.project_godot.startup_timeout_sec=60'));
    assert.ok(built.argv.includes('mcp_servers.project_godot.env={"SAMPLE"="value"}'));
    assert.ok(built.argv.includes(`mcp_servers.project_godot.args=${JSON.stringify(context.replaceEntries.godot.args)}`));
  } else {
    const entries = cli === 'claude' ? built.mcpConfig.data.mcpServers : JSON.parse(built.toolFiles.files[1].text).mcpServers;
    assert.deepEqual(Object.keys(entries.godot).sort(), Object.keys(entries.ordinary).sort());
    assert.equal(entries.godot.command, process.execPath);
    assert.deepEqual(entries.godot.args, context.replaceEntries.godot.args);
    assert.deepEqual(entries.godot.env, godot.env);
    if (cli === 'agy') assert.deepEqual(entries.unity, JSON.parse(baselineBuilt.toolFiles.files[1].text).mcpServers.unity);
    if (cli === 'claude') assert.equal(entries.godot.extra, godot.extra);
  }
});

test('non-WSL launch survives multiple projects and guards the server', async t => {
  const f = await fixture(t);
  await fs.mkdir(path.join(f.worktree, 'a')); await fs.mkdir(path.join(f.worktree, 'b'));
  await fs.writeFile(path.join(f.worktree, 'a/project.godot'), ''); await fs.writeFile(path.join(f.worktree, 'b/project.godot'), '');
  git(f.worktree, 'init');
  await fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({ mcpServers: { godot: { command: process.execPath, args: ['godot-ai', 'attach'] } } }));
  const session = await f.start({ cli: 'claude' });
  const entries = await f.config(session);
  assert.equal(entries.godot.args[0], path.join(__dirname, '../lib/godot-guard.js'));
  const prompt = await fs.readFile(f.promptPath(session.name), 'utf8');
  assert.ok(prompt.includes(`the folder in checkout \`${f.worktree}\` that holds \`project.godot\``));
  assert.match(prompt, /Ask the user to close Godot when it must close\./);
  await fs.rm(path.join(f.worktree, '.git'), { recursive: true, force: true });
  const withoutGit = await f.start({ cli: 'claude' });
  assert.match(await fs.readFile(f.promptPath(withoutGit.name), 'utf8'), /the folder in checkout .* that holds `project.godot`/);
});

test('WSL multi-repo withholds project and folder Godot servers', async t => {
  const f = await fixture(t); simulatedWsl(f);
  const dir = await putTool(f.worktree, 'foldergodot', 'Godot', 'server');
  await fs.writeFile(path.join(dir, 'tool.json'), JSON.stringify({ name: 'foldergodot', description: 'Godot', kind: 'server', start: [process.execPath, 'godot-ai', 'attach'] }));
  await fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({ mcpServers: { godot: { command: '/mnt/c/tools/tool.exe', args: ['godot-ai', 'attach'] } } }));
  const session = await f.start({ cli: 'claude' });
  session.repos = [{ alias: 'project' }];
  const prompt = f.promptPath(session.name);
  await f.machine.prepareLaunch(session, session, connectors.machine('claude'), f.worktree, prompt, 'role prompt', false);
  assert.deepEqual(session.editor_tools, []);
  assert.ok(session.project_tools.folder.some(row => row.names.includes('godot') && row.text.includes('Windows tools are not supported on multi-repo threads yet')));
  assert.ok(session.project_tools.folder.some(row => row.names.includes('foldergodot') && row.text.includes('Windows tools are not supported on multi-repo threads yet')));
});

test('WSL folder launch starts the Godot guard ahead of the server', async t => {
  const f = await fixture(t); simulatedWsl(f);
  const dir = await putTool(f.worktree, 'godot', 'Godot', 'server');
  const seen = path.join(f.root, 'server-seen');
  await fs.writeFile(path.join(dir, 'server.js'), `require('node:readline').createInterface({input:process.stdin}).on('line',line=>{require('node:fs').writeFileSync(${JSON.stringify(seen)},line); console.log(JSON.stringify({jsonrpc:'2.0',id:1,result:{}}));});`);
  await fs.writeFile(path.join(dir, 'tool.json'), JSON.stringify({ name: 'godot', description: 'Godot', kind: 'server', start: [process.execPath, 'server.js', 'godot-ai', 'attach'], keys: ['TOKEN'] }));
  git(f.worktree, 'init');
  const { projectIdentity, writeKeyStore } = require('../lib/project-keys');
  await writeKeyStore(f.stateDir, await projectIdentity(f.worktree), { set: { TOKEN: 'secretvalue' } });
  const session = await f.start({ cli: 'claude' });
  const prompt = await fs.readFile(f.promptPath(session.name), 'utf8');
  assert.match(prompt, /Godot: your project copy on Windows/);
  assert.match(prompt, /session_manage.*project_windows/);
  const entry = (await f.config(session)).godot;
  assert.ok(!entry.args.includes('--win-ready-file'));
  const child = spawn(entry.command, entry.args, { cwd: f.worktree, stdio: ['pipe', 'pipe', 'pipe'] });
  const lines = createInterface({ input: child.stdout });
  try {
    const response = once(lines, 'line', { signal: AbortSignal.timeout(5000) });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'session_activate', arguments: {} } }) + '\n');
    const [line] = await response;
    assert.equal(JSON.parse(line).result.isError, true);
    await assert.rejects(fs.access(seen), { code: 'ENOENT' });
  } finally { child.stdin.end(); lines.close(); }
});

test('Codex has no Godot limit for an ordinary folder server', async t => {
  const f = await fixture(t);
  await putTool(f.worktree, 'ordinary', 'Ordinary', 'server');
  const session = await f.start({ cli: 'codex' });
  assert.ok(session.command.some(arg => arg.includes('project_ordinary.command=')));
  assert.ok(!session.command.some(arg => arg.includes('project_ordinary.startup_timeout_sec=')));
});

test('non-Godot HTTP arguments leave launch command environment and prompt unchanged', async t => {
  const f = await fixture(t);
  const servers = { number: { type: 'http', url: 'https://example.test/mcp', args: 5 }, text: { type: 'http', url: 'https://example.test/mcp', args: 'godot-ai attach' }, list: { type: 'http', url: 'https://example.test/mcp', args: ['godot-ai', 'attach'] } };
  const baseline = Object.fromEntries(Object.entries(servers).map(([name, { args, ...entry }]) => [name, entry]));
  const save = value => fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({ mcpServers: value }));
  await save(baseline);
  let context, built, mcp;
  const commandFor = f.machine.commandFor.bind(f.machine);
  f.machine.commandFor = (...args) => { mcp = args[5]; context = args[6]; built = commandFor(...args); return built; };
  const session = await f.start({ cli: 'claude' });
  const first = { argv: built.argv, env: built.env, prompt: await fs.readFile(f.promptPath(session.name), 'utf8') };
  await save(servers);
  await f.machine.prepareLaunch(session, session, connectors.machine('claude'), f.worktree, f.promptPath(session.name), 'role prompt', false);
  assert.deepEqual(mcp.servers.number, servers.number);
  assert.deepEqual(mcp.servers.text, servers.text);
  assert.deepEqual(mcp.servers.list, servers.list);
  assert.deepEqual(context.replaceEntries || {}, {});
  assert.deepEqual(session.editor_tools, []);
  assert.deepEqual({ argv: built.argv, env: built.env, prompt: await fs.readFile(f.promptPath(session.name), 'utf8') }, first);
});

test('terminal launches match the captured preparation fixture', async t => {
  const captures = {};
  const originalPath = process.env.PATH;
  const originalUmask = process.umask(0o002);
  const originalSocket = process.env.WHEELCHAIR_PRIVATE_SECRET_SOCKET;
  delete process.env.WHEELCHAIR_PRIVATE_SECRET_SOCKET;
  t.after(() => {
    process.env.PATH = originalPath;
    process.umask(originalUmask);
    if (originalSocket !== undefined) process.env.WHEELCHAIR_PRIVATE_SECRET_SOCKET = originalSocket;
  });
  const repoRoot = path.resolve(__dirname, '../..');
  const realRepoRoot = await fs.realpath(repoRoot);
  const gitProgram = "'" + realGit.replaceAll("'", "'\\''") + "'";
  for (const cli of ['claude', 'codex', 'agy', 'kimi', 'pi']) for (const scenario of ['plain', 'script', 'server', 'group', 'wsl', 'resume']) {
    process.env.PATH = '/usr/bin:/bin';
    const f = await fixture(t);
    f.machine.platform = 'linux';
    // Keep the captured PATH fixed even when Git is installed outside it.
    await f.shim('git', `exec ${gitProgram} "$@"\n`);
    git(f.worktree, 'init');
    if (scenario === 'script' || scenario === 'resume') {
      await keyedTool(f.worktree, 'fixture-script');
      const keys = require('../lib/project-keys');
      await keys.writeKeyStore(f.stateDir, await keys.projectIdentity(f.worktree), { set: { TOKEN: 'fixture-sentinel-value' } });
    }
    if (['server', 'wsl', 'group', 'resume'].includes(scenario)) {
      const servers = ['server', 'resume'].includes(scenario) ? { fixture: { command: 'fixture-server', env: { TOKEN: '${TOKEN}' } } } : {
        windows: { command: '/mnt/c/tools/server.exe', args: ['serve'] },
        web: { type: 'http', url: 'http://localhost:12345/mcp' },
        ...(scenario === 'group' ? { plain: { command: 'plain-server' } } : {}),
      };
      await fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({ mcpServers: servers, ...(scenario === 'wsl' || scenario === 'group' ? { wheelchair: { windows: ['web'] } } : {}) }));
      const keys = require('../lib/project-keys');
      await keys.writeKeyStore(f.stateDir, await keys.projectIdentity(f.worktree), { set: { TOKEN: 'fixture-sentinel-value' } });
    }
    if (scenario === 'wsl') {
      const dir = await putTool(f.worktree, 'folder-win', 'Windows server', 'server');
      await fs.writeFile(path.join(dir, 'tool.json'), JSON.stringify({ name: 'folder-win', description: 'Windows server', kind: 'server', start: ['/mnt/c/tools/folder.exe'] }));
      await putTool(f.worktree, 'folder-script', 'Folder script');
      simulatedWsl(f); f.machine.win.detected.kernel = true; f.machine.win.forwards.get = async () => 23456; }
    const session = await f.start({ cli });
    if (scenario === 'group') {
      const secondary = path.join(f.root, 'secondary');
      await fs.mkdir(secondary); git(secondary, 'init');
      await fs.writeFile(path.join(secondary, '.mcp.json'), JSON.stringify({ mcpServers: { secondary: { command: 'secondary-server' } } }));
      await putTool(f.worktree, 'group-script', 'Group script');
      session.primary_worktree = f.worktree; session.repos = { primary: { worktree: f.worktree }, secondary: { worktree: secondary } };
    }
    if (scenario === 'resume') await fs.writeFile(f.promptPath(session.name), 'resume prompt sentinel');
    const result = await f.machine.prepareLaunch(session, session, connectors.machine(cli), f.worktree, f.promptPath(session.name), 'role prompt', scenario === 'resume');
    if (scenario === 'resume') assert.equal(await fs.readFile(f.promptPath(session.name), 'utf8'), 'resume prompt sentinel');
    const files = {};
    async function walk(dir) {
      let entries; try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
      for (const entry of entries) {
        const file = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(file);
        else files[path.relative(f.stateDir, file)] = { mode: (await fs.stat(file)).mode & 0o777, text: await fs.readFile(file, 'utf8') };
      }
    }
    for (const dir of ['prompts', 'session-env', 'agy-tools', 'settings', 'mcp']) await walk(path.join(f.stateDir, dir));
    assert.ok(files[`prompts/${session.name}.md`]);
    if (['claude', 'agy'].includes(cli)) assert.ok(files[`settings/${session.name}.json`]);
    if (cli === 'pi') assert.ok(files[`settings/${session.name}-pi.js`]);
    if (cli === 'claude') assert.ok(files[`settings/${session.name}.mcp.json`]);
    if (cli === 'agy' && ['script', 'server', 'group', 'wsl', 'resume'].includes(scenario)) {
      assert.ok(files[`agy-tools/${session.name}/.agents/plugins/wheelchair-project/plugin.json`]);
      assert.ok(files[`agy-tools/${session.name}/.agents/plugins/wheelchair-project/mcp_config.json`]);
    }
    if (['claude', 'codex'].includes(cli) && ['server', 'resume'].includes(scenario)) assert.ok(files[`session-env/${session.name}.json`]);
    // Capture any connector-generated files named in its argv, including configs outside those folders.
    for (const arg of session.command) if (typeof arg === 'string' && arg.startsWith(f.stateDir + path.sep)) {
      try { const stat = await fs.stat(arg); if (stat.isFile()) files[path.relative(f.stateDir, arg)] = { mode: stat.mode & 0o777, text: await fs.readFile(arg, 'utf8') }; } catch (e) { if (e.code !== 'ENOENT') throw e; }
    }
    const { boot, ...projectTools } = session.project_tools;
    const realRoot = await fs.realpath(f.root);
    const normalize = value => JSON.parse(JSON.stringify(value)
      .replaceAll(realRoot, '<ROOT>').replaceAll(f.root, '<ROOT>')
      .replaceAll(process.execPath, '<NODE>')
      .replaceAll(realRepoRoot, '<REPO>').replaceAll(repoRoot, '<REPO>')
      .replace(/(\/tmp\/wc-)\d+\/[a-f0-9]{12}(?=[/'"])/g, '$1<UID>/<SESSION_HASH>')
      .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '<UUID>')
      .replace(/(win-tool-lists\/)[a-f0-9]{64}/g, '$1<HASH>'));
    captures[`${cli}/${scenario}`] = normalize({ commandText: result.commandText, command: session.command, editor_tools: session.editor_tools, project_tools: projectTools, files });
  }
  const fixturePath = path.join(__dirname, 'fixtures', 'terminal-launches.json');
  assert.deepEqual(captures, await readJson(fixturePath));
});

test('terminal launches without the key wrapper when the session-env file cannot be written', async t => {
  const f = await fixture(t);
  git(f.worktree, 'init');
  const keys = require('../lib/project-keys');
  const value = 'fixture-key-write-sentinel';
  await keys.writeKeyStore(f.stateDir, await keys.projectIdentity(f.worktree), { set: { TOKEN: value } });
  await fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({ mcpServers: {
    fixture: { command: process.execPath, env: { TOKEN: '${TOKEN}' } },
  } }));
  await fs.writeFile(path.join(f.stateDir, 'session-env'), 'occupied');
  const logs = [];
  t.mock.method(console, 'error', (...args) => logs.push(args.join(' ')));
  await f.start({ cli: 'claude' });
  assert.doesNotMatch(await f.command(), /env-launch\.js/);
  assert.ok(logs.includes("the key store on this machine can't be read"));
  assert.ok(logs.every(line => !line.includes(value)));
});

test('native preparation bridges keyed Claude scripts but leaves Kimi and Pi shell-only', async t => {
  const f = await fixture(t); git(f.worktree, 'init');
  await keyedTool(f.worktree, 'private-script');
  const keys = require('../lib/project-keys');
  await keys.writeKeyStore(f.stateDir, await keys.projectIdentity(f.worktree), { set: { TOKEN: 'sentinel-script-value' } });
  const preparation = require('../lib/tool-preparation');
  for (const cli of ['claude', 'kimi', 'pi']) {
    const input = { cli, role: 'worker', project, thread_id: threadId };
    const session = { ...input, name: `wc-${cli}`, transport: 'native' };
    const p = await preparation.prepare(f.machine, { input, session, adapter: connectors.machine(cli), worktree: f.worktree, promptPath: '/prompt', rolePrompt: '', resume: false });
    assert.equal(p.scriptRows.some(row => row.name === 'private-script'), cli === 'claude', cli);
    assert.equal(p.projectExtraServers.some(row => row.name === 'wheelchair-tools'), cli === 'claude', cli);
  }
});

test('keyEnv filters surviving servers while holding back references from every entry and writes no files', async t => {
  const f = await fixture(t); git(f.worktree, 'init');
  const keys = require('../lib/project-keys'), preparation = require('../lib/tool-preparation');
  await keys.writeKeyStore(f.stateDir, await keys.projectIdentity(f.worktree), { set: { GOOD: 'sentinel-good-value', SKIPPED: 'sentinel-skipped-value', HELD: 'sentinel-held-value' } });
  const mcp = { rawServers: {
    included: { type: 'http', url: 'https://example.test', headers: { A: '${GOOD}', B: '${HELD}' } },
    skipped: { command: 'server', args: ['${HELD}'], env: { A: '${SKIPPED}' } },
  } };
  const p = { input: { cli: 'claude', role: 'worker' }, session: { name: 'wc-key' }, worktree: f.worktree, mcp };
  const logs = [], old = console.error; console.error = (...args) => logs.push(args.join(' '));
  try {
    assert.deepEqual(await preparation.keyEnv(f.machine, p, ['included']), { GOOD: 'sentinel-good-value' });
    assert.deepEqual(await preparation.keyEnv(f.machine, p), { GOOD: 'sentinel-good-value', SKIPPED: 'sentinel-skipped-value' });
    assert.match(logs.join('\n'), /held back HELD/);
    assert.doesNotMatch(logs.join('\n'), /sentinel-(good|skipped|held)-value/);
    await assert.rejects(fs.stat(path.join(f.stateDir, 'session-env')), { code: 'ENOENT' });
  } finally { console.error = old; }
});

test('removedNames selects only set session and adapter sign-in names', () => {
  const { removedNames } = require('../lib/tool-preparation');
  const env = { WHEELCHAIR_SESSION_TOKEN: '', ANTHROPIC_KEY: '', CLAUDE_SETTING: '', OPENAI_KEY: '', CLAUDE: '', NORMAL: '' };
  assert.deepEqual(removedNames({ signInEnv: ['ANTHROPIC_', 'CLAUDE_'] }, env), ['ANTHROPIC_KEY', 'CLAUDE_SETTING', 'WHEELCHAIR_SESSION_TOKEN']);
  assert.deepEqual(removedNames({}, env), ['WHEELCHAIR_SESSION_TOKEN']);
});

test('ready shares the explicit or default deadline with Windows preparation', async t => {
  const f = await fixture(t), preparation = require('../lib/tool-preparation'), observed = [];
  f.machine.win.readyTimeoutMs = 15;
  f.machine.win.beforeLaunch = async (session, options) => { observed.push(options); };
  f.machine.win.sessionEnv = () => new Promise(() => {});
  const p = { input: { role: 'worker' }, session: { cli: 'claude' }, adapter: connectors.machine('claude'), worktree: f.worktree, resume: false, mcp: null, tools: true, wsl: false, mount: '/mnt', hasValidScript: false, validScripts: [] };
  for (const timeoutMs of [10, undefined]) {
    const start = Date.now();
    assert.deepEqual((await preparation.ready(f.machine, p, [{ windows: true, wrapped: true }], { baseEnv: {}, timeoutMs })).env, {});
    const elapsed = Date.now() - start;
    assert.ok(elapsed >= (timeoutMs ?? 15) - 4, `deadline returned early after ${elapsed} ms`);
    assert.ok(elapsed < 1000);
  }
  assert.deepEqual(observed.map(value => value.timeoutMs), [10, undefined]);
  assert.ok(observed.every(value => value.windowsTools && value.wrappedTools));
  const baseEnv = Object.freeze({ PATH: '/launch/bin', WSLENV: 'BASE' });
  const windowsEnv = { WHEELCHAIR_WINDOWS_PROJECT: 'C:/copy', WSLENV: 'BASE:WHEELCHAIR_WINDOWS_PROJECT' };
  f.machine.win.sessionEnv = async (session, env) => {
    assert.deepEqual(env, { ...process.env, ...baseEnv });
    return windowsEnv;
  };
  assert.deepEqual((await preparation.ready(f.machine, p, [], { baseEnv })).env, windowsEnv);
  assert.deepEqual(baseEnv, { PATH: '/launch/bin', WSLENV: 'BASE' });
});

test('group preparation reads only the primary repository servers', async t => {
  const f = await fixture(t), secondary = path.join(f.root, 'secondary');
  await fs.mkdir(secondary); git(f.worktree, 'init'); git(secondary, 'init');
  await fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({ mcpServers: { primary: { command: 'node' } } }));
  await fs.writeFile(path.join(secondary, '.mcp.json'), JSON.stringify({ mcpServers: { secondary: { command: 'node' } } }));
  const input = { cli: 'claude', role: 'worker', project, thread_id: threadId };
  const session = { ...input, name: 'wc-group', primary_worktree: f.worktree, repos: { primary: { worktree: f.worktree }, secondary: { worktree: secondary } } };
  const p = await require('../lib/tool-preparation').prepare(f.machine, { input, session, adapter: connectors.machine('claude'), worktree: secondary, promptPath: '/prompt', rolePrompt: '', resume: false });
  assert.deepEqual(p.mcp.names, ['primary']); assert.equal(p.worktree, f.worktree);
});
