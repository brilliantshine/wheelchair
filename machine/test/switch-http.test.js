'use strict';
// Keep service instances independent of the host's WSL and interop setup.
const noWsl = { procRoot: __dirname, etcRoot: __dirname, runRoot: __dirname };
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { MachineService } = require('../service.js');
const { makeTemp, trackChild } = require('../../test-support/run-dir');
const { closeHttpServer } = require('../../test-support/http-teardown');

const hubHeader = { 'x-wheelchair-machine-secret': 'correct-secret' };
const readyClaude = 'auto mode on\n❯ Try anything\n';
const trustDialog = 'Trust this folder?\n\n ❯ No, exit\n   Yes, I trust this folder\n\n enter to confirm · esc to cancel\n';
const readyCodex = '› Ask Codex to do anything\n';

async function temp() { return makeTemp('wheelchair-machine-test-'); }
async function write(file, data, mode) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, data, { mode }); }
async function port() { const server = http.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const value = server.address().port; await new Promise(resolve => server.close(resolve)); return value; }
let sharedBinDir = null;
let templateGitDir = null;
test.before(async () => {
  const base = await makeTemp('switch-http-shared-');
  sharedBinDir = path.join(base, 'bin');
  const script = `#!/usr/bin/env bash
set -eu
echo "$(basename "$0") $*" >> "$FAKE_LOG"
case "$(basename "$0"):$1" in
  tmux:capture-pane) cat "$FAKE_PANE" ;;
  tmux:list-sessions) if [ -n "\${FAKE_LS_ERR:-}" ]; then printf '%s\\n' "$FAKE_LS_ERR" >&2; exit 1; fi; printf '%s\\n' \${FAKE_SESSIONS:-} ;;
  tmux:load-buffer) cat > "$FAKE_PANE.buf"; cat "$FAKE_PANE.buf" >> "$FAKE_LOG" ;;
  tmux:paste-buffer) [ -e "$FAKE_PANE.idle" ] || cp "$FAKE_PANE" "$FAKE_PANE.idle"; if grep -q '›' "$FAKE_PANE.idle"; then printf '› %s\\n' "$(cat "$FAKE_PANE.buf")" > "$FAKE_PANE"; else printf '❯ %s\\n' "$(cat "$FAKE_PANE.buf")" > "$FAKE_PANE"; fi ;;
  tmux:send-keys) if [[ " $* " == *" Enter "* ]] && [ -e "$FAKE_PANE.idle" ]; then mv "$FAKE_PANE.idle" "$FAKE_PANE"; fi ;;
  systemd-run:*) [ -z "\${FAKE_SCOPE_SLEEP:-}" ] || sleep "$FAKE_SCOPE_SLEEP"; exit 1 ;;
  git:*) if [[ " $* " == *" rev-parse "* ]]; then echo "\${FAKE_GIT_VERSION:-deadbeef}"; fi; if [[ " $* " == *" fetch "* && -n "\${FAKE_FETCH_SLEEP:-}" ]]; then sleep "$FAKE_FETCH_SLEEP"; fi; if [[ " $* " == *" fetch "* && -n "\${FAKE_FETCH_FAIL_ONCE:-}" && ! -e "$FAKE_FETCH_FAIL_ONCE" ]]; then touch "$FAKE_FETCH_FAIL_ONCE"; echo 'fetch failed' >&2; exit 1; fi ;;
  claude:-p) cat > "$FAKE_LOG.stdin"; echo "lane=\${WHEELCHAIR_LANE:-}" >> "$FAKE_LOG"; [ -z "\${FAKE_PREVIEW_SLEEP:-}" ] || sleep "$FAKE_PREVIEW_SLEEP"; [ -z "\${FAKE_PREVIEW_ERR:-}" ] || printf '%s\\n' "$FAKE_PREVIEW_ERR" >&2; [ -z "\${FAKE_PREVIEW_OUT:-}" ] || printf '%s\\n' "$FAKE_PREVIEW_OUT"; exit "\${FAKE_PREVIEW_EXIT:-0}" ;;
  claude:--version) echo claude-test ;;
  claude:auth) printf '%s\\n' "\${FAKE_CLAUDE_AUTH:-{\\"loggedIn\\":true}}" ;;
  codex:--version) echo codex-test ;;
esac
`;
  await write(path.join(sharedBinDir, 'shim'), script, 0o755);
  templateGitDir = path.join(base, 'repo');
  await fs.mkdir(templateGitDir);
  assert.equal(spawnSync('/usr/bin/git', ['init', '-q', templateGitDir]).status, 0);
});

async function fakeBin(root, paneText, realGit = false) {
  const bin = path.join(root, 'bin'); const log = path.join(root, 'commands.log'); const pane = path.join(root, 'pane');
  await fs.mkdir(bin, { recursive: true });
  const shim = path.join(sharedBinDir, 'shim');
  await fs.copyFile(shim, path.join(bin, 'tmux'));
  await fs.chmod(path.join(bin, 'tmux'), 0o755);
  for (const name of ['systemd-run', 'systemctl', ...(realGit ? [] : ['git']), 'gh', 'claude', 'codex', 'agy', 'tailscale', 'sh']) {
    await fs.symlink(shim, path.join(bin, name));
  }
  await write(pane, paneText);
  return { bin, log, pane };
}
async function hubServer(status = 200, { failAfterStore = false, delay = 0, answer: initialAnswer = {} } = {}) {
  const calls = []; let current = status; const delivered = new Set();
  const allowed = { idea: ['lead'], done: ['lead'], message: ['lead', 'sub-lead', 'worker', 'mapper'], result: ['worker', 'mapper', 'sub-lead'] };
  const server = http.createServer((request, response) => { let body = ''; request.on('data', c => { body += c; }); request.on('end', () => {
    let code = current; let answer = initialAnswer;
    let payload = {}; try { payload = JSON.parse(body || '{}'); } catch { /* test server records malformed payloads too */ }
    if (code >= 200 && code < 300 && request.url.endsWith('/events') && !payload.thread_id) { code = 404; answer = { error: 'thread not found' }; }
    if (code >= 200 && code < 300 && request.url.endsWith('/cards')) {
      const role = /-(lead|sub-lead|worker|mapper|designer|reviewer|verifier)(?:-\d+)?$/.exec(payload.session || '')?.[1];
      if (!allowed[payload.kind]?.includes(role)) { code = 422; answer = { error: `${role || 'unknown'} may not post ${payload.kind || 'that card'}` }; }
      else if (payload.delivery_id && delivered.has(`${payload.thread_id}:${payload.delivery_id}`)) answer = { ok: true, duplicate: true };
      else if (payload.delivery_id) delivered.add(`${payload.thread_id}:${payload.delivery_id}`);
      if (failAfterStore && code === 200 && !answer.duplicate) { code = 500; failAfterStore = false; }
    }
    calls.push({ path: request.url, body, status: code });
    const reply = () => { if (!response.writableEnded && !response.destroyed) { response.writeHead(code, { 'content-type': 'application/json' }); response.end(JSON.stringify(answer)); } };
    if (delay && request.url.endsWith('/cards')) {
      const timer = setTimeout(reply, delay);
      if (typeof timer.unref === 'function') timer.unref();
      response.once('close', () => clearTimeout(timer));
    } else reply();
  }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, delivered, setStatus: value => { current = value; }, close: () => closeHttpServer(server) };
}
function restoreEnv(prior) {
  for (const [key, value] of Object.entries(prior)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

async function service(root, options = {}) {
  const fake = await fakeBin(root, options.pane || readyClaude, options.realGit); const state = path.join(root, 'state'); const secret = path.join(root, 'secret'); const listen = await port();
  await write(secret, 'correct-secret\n', 0o600);
  await write(path.join(state, 'machine.json'), JSON.stringify({ agent_transport: 'terminal', secret_file: secret, host: '127.0.0.1', port: listen, ...(options.config || {}) }));
  const prior = { PATH: process.env.PATH, FAKE_LOG: process.env.FAKE_LOG, FAKE_PANE: process.env.FAKE_PANE };
  process.env.PATH = `${fake.bin}:${prior.PATH}`; process.env.FAKE_LOG = fake.log; process.env.FAKE_PANE = fake.pane;
  let instance = new MachineService({ win: noWsl, stateDir: state, host: '127.0.0.1', port: listen, pasteSettleMs: 0 });
  try { await instance.listen(); } catch (error) { restoreEnv(prior); throw error; }
  clearInterval(instance.pollTimer); clearInterval(instance.trustTimer);
  return { instance, state, fake, base: `http://127.0.0.1:${listen}`, async close() {
    // Stop accepting new HTTP connections and dispose active sockets immediately, then drain
    // pending starts before PATH drops the fake tmux so they cannot launch real sessions.
    try {
      await closeHttpServer(instance.server);
      while (instance.startingNames.size) await Promise.allSettled([...instance.startingNames.values()]);
    } finally {
      restoreEnv(prior);
    }
  } };
}
async function api(env, method, endpoint, body, headers = {}) {
  const response = await fetch(`${env.base}${endpoint}`, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, body: await response.json() };
}
async function start(env, input = {}) {
  const { serviceWorktree, ...requested } = input;
  const worktree = serviceWorktree ? undefined : (requested.worktree || path.join(path.dirname(env.state), `work-${requested.thread_id || 't'}-${requested.role || 'lead'}`));
  if (worktree) await fs.mkdir(worktree, { recursive: true });
  const body = { role: 'lead', cli: 'claude', thread_id: 't', token: 'alpha', ...(worktree ? { worktree } : {}), ...requested };
  const result = await api(env, 'POST', '/v1/sessions', body, hubHeader); assert.equal(result.status, 201, JSON.stringify(result.body)); return result.body;
}
async function log(env) { return fs.readFile(env.fake.log, 'utf8'); }
async function setup(cli = 'claude', role = 'worker') {
  const root = await temp(); const prior = {};
  for (const key of ['HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'FAKE_SESSIONS']) prior[key] = process.env[key];
  process.env.HOME = root; process.env.CLAUDE_CONFIG_DIR = path.join(root, '.claude'); process.env.CODEX_HOME = path.join(root, '.codex');
  const hub = await hubServer(); const env = await service(root, { pane: cli === 'codex' ? readyCodex : readyClaude, config: { hub_url: hub.url } });
  const worktree = path.join(root, 'project');
  await fs.cp(templateGitDir, worktree, { recursive: true });
  await write(path.join(worktree, '.mcp.json'), JSON.stringify({ mcpServers: { fixture: { command: 'node', args: ['fixture-server'] } } }));
  const started = await start(env, { cli, role, worktree, project: 'project', project_dir: worktree, effort: 'high', permission_mode: 'auto', codex_mode: 'unrestricted' });
  const session = env.instance.sessions[started.name]; process.env.FAKE_SESSIONS = session.name;
  if (cli === 'codex') session.codex_thread_id = 'thread-one';
  const relative = cli === 'codex' ? 'sessions/2026/11/22/rollout-x-thread-one.jsonl' : `projects/key/${session.cli_session_id}.jsonl`;
  const oldRoot = process.env[cli === 'codex' ? 'CODEX_HOME' : 'CLAUDE_CONFIG_DIR'];
  const source = path.join(oldRoot, relative); await write(source, '{"type":"fixture"}\n');
  await env.instance.copyTranscript(session, source); session.source_transcript = source; session.last_reading = { used: 99 };
  const input = { switch_id: 'one', account: { id: 'other', dir: '~/.wheelchair/accounts/other' }, model: 'chosen-model', project: 'project', project_dir: worktree };
  return { root, hub, env, session, source, relative, input, async close() { await env.close(); await hub.close(); for (const [key, value] of Object.entries(prior)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } } };
}
async function waitFor(predicate) { const deadline = Date.now() + 20_000; while (Date.now() < deadline) { if (await predicate()) return; await new Promise(resolve => setTimeout(resolve, 10)); } throw new Error('timed out waiting for switch'); }
const route = f => `/v1/sessions/${f.session.name}/switch`;
const events = f => f.hub.calls.filter(c => c.path.endsWith('/events')).map(c => JSON.parse(c.body));
const postSwitch = (f, input = f.input) => api(f.env, 'POST', route(f), input, hubHeader);

test('protected switch lookup waits for durable readiness and retries a failed write', { timeout: 30_000 }, async t => {
  const f = await setup('codex', 'lead');
  const machine = f.env.instance;
  f.session.turn_active = false;
  const tmuxBin = path.join(f.env.fake.bin, 'tmux');
  await fs.writeFile(tmuxBin, (await fs.readFile(tmuxBin, 'utf8'))
    .replace('  tmux:capture-pane)', '  tmux:display-message) echo 1001 ;;\n  tmux:capture-pane)'));
  const id = 'durable-lookup';
  const body = { ...f.input, switch_id: id, protected: true, from: 'default-gpt', source_generation: 1 };
  const endpoint = `${route(f)}/${id}`;
  const persist = machine.persistSessions.bind(machine);
  let atReadyWrite, finishWrite;
  const writing = new Promise(resolve => { atReadyWrite = resolve; });
  const writeGate = new Promise(resolve => { finishWrite = resolve; });
  let checking;
  t.after(async () => {
    finishWrite();
    await checking;
    await f.close();
  });
  assert.equal((await postSwitch(f, body)).status, 202);
  await waitFor(async () => {
    const stored = JSON.parse(await fs.readFile(machine.sessionsPath, 'utf8'));
    return stored[f.session.name].switches[id]?.phase === 'respawned';
  });
  machine.persistSessions = async () => {
    atReadyWrite();
    await writeGate;
    throw new Error('readiness write failed');
  };
  checking = assert.rejects(machine.checkReady(f.session), /readiness write failed/);
  await writing;
  const stored = JSON.parse(await fs.readFile(machine.sessionsPath, 'utf8'));
  assert.equal(stored[f.session.name].switches[id].state, 'running');
  assert.equal((await api(f.env, 'GET', endpoint, undefined, hubHeader)).body.state, 'running');
  assert.equal((await postSwitch(f, body)).body.state, 'running');
  assert.equal(events(f).some(event => event.type === 'ready' && event.switch_id === id), false);

  finishWrite();
  await checking;
  assert.equal((await api(f.env, 'GET', endpoint, undefined, hubHeader)).body.state, 'running');
  machine.persistSessions = persist;
  assert.equal(await machine.checkReady(f.session), true);
  assert.equal((await api(f.env, 'GET', endpoint, undefined, hubHeader)).body.state, 'done');
  const ready = JSON.parse(await fs.readFile(machine.sessionsPath, 'utf8'));
  assert.equal(ready[f.session.name].switches[id].phase, 'ready');
  assert.equal(events(f).filter(event => event.type === 'ready' && event.switch_id === id).length, 1);
});

test('overlapping protected switch posts with the same ID admit one respawn', { timeout: 30_000 }, async t => {
  const f = await setup('codex', 'lead');
  const machine = f.env.instance;
  f.session.turn_active = false;
  const tmuxBin = path.join(f.env.fake.bin, 'tmux');
  await fs.writeFile(tmuxBin, (await fs.readFile(tmuxBin, 'utf8'))
    .replace('  tmux:capture-pane)', '  tmux:display-message) echo 1001 ;;\n  tmux:capture-pane)'));
  const body = { ...f.input, switch_id: 'overlap', protected: true, from: 'default-gpt', source_generation: 1 };

  const checkIdle = machine.assertProtectedIdle.bind(machine);
  const requestSwitch = machine.switchSession.bind(machine);
  const runSwitch = machine.runSwitch.bind(machine);
  let enterFirstCheck;
  let enterSecondPost;
  let release;
  const inFirstCheck = new Promise(resolve => { enterFirstCheck = resolve; });
  const inSecondPost = new Promise(resolve => { enterSecondPost = resolve; });
  const idleGate = new Promise(resolve => { release = resolve; });
  let postCount = 0;
  const operations = [];
  t.mock.method(machine, 'assertProtectedIdle', async (...args) => {
    if (f.session.status === 'ready') {
      enterFirstCheck();
      await idleGate;
    }
    return checkIdle(...args);
  });
  t.mock.method(machine, 'switchSession', (...args) => {
    const response = requestSwitch(...args);
    if (++postCount === 2) enterSecondPost();
    return response;
  });
  t.mock.method(machine, 'runSwitch', (...args) => {
    const operation = runSwitch(...args);
    operations.push(operation);
    return operation;
  });
  t.after(async () => {
    release();
    await Promise.allSettled(operations);
    await f.close();
  });

  const first = postSwitch(f, body);
  await inFirstCheck;
  const second = postSwitch(f, body);
  await inSecondPost;
  release();
  const responses = await Promise.all([first, second]);
  assert.deepEqual(responses.map(r => r.status), [202, 202]);
  assert.deepEqual(responses.map(r => r.body.switch_id), ['overlap', 'overlap']);
  await new Promise(resolve => setImmediate(resolve));
  await Promise.all(operations);
  assert.equal(operations.length, 1);
  await machine.checkReady(f.session);
  assert.equal((await log(f.env)).split('\n').filter(line => line.startsWith('tmux respawn-pane')).length, 1);
  assert.equal(events(f).filter(event => event.type === 'ready' && event.switch_id === 'overlap').length, 1);
});

test('HTTP switch validates requests, holds hooks, and deduplicates running and completed requests', async () => {
  const f = await setup(); const original = f.env.instance.copyTranscript.bind(f.env.instance); let release; let copies = 0;
  const barrier = new Promise(resolve => { release = resolve; });
  f.env.instance.copyTranscript = async (...args) => { copies++; await barrier; return original(...args); };
  try {
    assert.equal((await postSwitch(f, { ...f.input, switch_id: 'bad id' })).status, 400);
    assert.equal((await api(f.env, 'POST', route(f), f.input, { 'x-wheelchair-session-token': 'alpha' })).status, 401);
    assert.equal((await api(f.env, 'POST', '/v1/sessions/wc-unknown/switch', f.input, hubHeader)).status, 404);
    for (const cli of ['agy', 'kimi', 'pi']) { f.session.cli = cli; assert.equal((await postSwitch(f)).status, 400); } f.session.cli = 'claude';
    process.env.FAKE_SESSIONS = ''; assert.equal((await postSwitch(f)).status, 409); process.env.FAKE_SESSIONS = f.session.name;
    const first = await postSwitch(f); assert.equal(first.status, 202); assert.deepEqual(first.body, { accepted: true, switch_id: 'one', state: 'running' });
    assert.equal((await postSwitch(f, { ...f.input, switch_id: 'two' })).status, 409);
    const runningRepeat = await postSwitch(f); assert.equal(runningRepeat.status, 202); assert.deepEqual(runningRepeat.body, first.body);
    const before = events(f).length;
    assert.equal((await api(f.env, 'POST', '/v1/agent/hooks', { type: 'limit-hit' }, { 'x-wheelchair-session-token': 'alpha' })).status, 202);
    assert.equal(events(f).length, before);
    release(); await waitFor(() => f.session.active_switch === 'one');
    await f.env.instance.checkReady(f.session); assert.equal(f.session.switches.one.state, 'done');
    const doneRepeat = await postSwitch(f); assert.equal(doneRepeat.status, 202); assert.deepEqual(doneRepeat.body, { accepted: true, switch_id: 'one', state: 'done' });
    assert.equal(copies, 1); assert.equal((await log(f.env)).split('\n').filter(line => line.startsWith('tmux respawn-pane')).length, 1);
    assert.equal(events(f).filter(e => e.type === 'ready' && e.switch_id === 'one').length, 1);
  } finally { release(); await f.close(); }
});

test('real launch preparation copies and resumes both providers without new worktrees or first messages', async () => {
  for (const [cli, role] of [['claude', 'worker'], ['codex', 'worker'], ['codex', 'reviewer']]) {
    const f = await setup(cli, role);
    try {
      const offset = f.session.transcript_source.offset; const worktreeList = () => { const result = spawnSync('/usr/bin/git', ['-C', f.session.worktree, 'worktree', 'list', '--porcelain'], { encoding: 'utf8' }); assert.equal(result.status, 0, result.stderr); return result.stdout; }; const beforeWorktrees = worktreeList(); const beforeLog = await log(f.env);
      const result = await postSwitch(f); assert.equal(result.status, 202);
      await waitFor(() => f.session.active_switch === 'one' || f.session.switches.one.state === 'failed');
      assert.equal(f.session.active_switch, 'one', JSON.stringify(events(f)));
      const destination = path.join(f.root, '.wheelchair/accounts/other', f.relative);
      assert.equal(await fs.readFile(f.source, 'utf8'), await fs.readFile(destination, 'utf8'));
      assert.equal(f.session.source_transcript, destination); assert.equal(f.session.transcript_source.path, destination); assert.equal(f.session.transcript_source.ino, (await fs.stat(destination)).ino); assert.equal(f.session.transcript_source.offset, offset); assert.equal(f.session.last_reading, undefined);
      const added = (await log(f.env)).slice(beforeLog.length); const respawn = added.split('\n').find(line => line.startsWith('tmux respawn-pane'));
      assert.match(respawn, new RegExp(`respawn-pane -k -t =${f.session.name}:`)); assert.doesNotMatch(added, /new-session|worktree add/);
      assert.ok(respawn.includes(`${cli === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME'}=${path.join(f.root, '.wheelchair/accounts/other')}`));
      if (cli === 'codex') assert.ok(respawn.includes('WHEELCHAIR_PANE_GENERATION=2'));
      assert.ok(respawn.includes('chosen-model')); assert.ok(respawn.includes('high'));
      if (cli === 'claude') { assert.match(respawn, /'--resume' '[^']+'/); assert.doesNotMatch(respawn, /--session-id/); assert.match(respawn, /--permission-mode.*auto/); assert.equal(JSON.parse(await fs.readFile(path.join(f.env.state, 'settings', `${f.session.name}.json`), 'utf8')).enableAllProjectMcpServers, true); }
      else { assert.match(respawn, /--dangerously-bypass-approvals-and-sandbox/); if (role !== 'reviewer') assert.ok(respawn.includes('fixture')); assert.match(respawn, /'resume' 'thread-one'\s*$/); }
      await f.env.instance.checkReady(f.session); const afterReady = (await log(f.env)).slice(beforeLog.length); assert.doesNotMatch(afterReady, /load-buffer|paste-buffer/);
      assert.equal(worktreeList(), beforeWorktrees);
      const second = { ...f.input, switch_id: 'back', account: { id: cli === 'claude' ? 'default-claude' : 'default-gpt', dir: null } };
      const backLog = await log(f.env); assert.equal((await postSwitch(f, second)).status, 202); await waitFor(() => f.session.active_switch === 'back' || f.session.switches.back.state === 'failed'); assert.equal(f.session.active_switch, 'back');
      const back = (await log(f.env)).slice(backLog.length).split('\n').find(line => line.startsWith('tmux respawn-pane')); assert.doesNotMatch(back, /CLAUDE_CONFIG_DIR=|CODEX_HOME=/);
      if (cli === 'codex') assert.ok(back.includes('WHEELCHAIR_PANE_GENERATION=3'));
    } finally { await f.close(); }
  }
});

test('failure before respawn restores the record, emits failure and deduplicates failed requests', async () => {
  for (const failure of ['missing', 'copy', 'prepare', 'respawn']) {
    const f = await setup(); const before = structuredClone(f.session); const originalCopy = fs.copyFile; const originalRead = fs.readFile; const copyTranscript = f.env.instance.copyTranscript.bind(f.env.instance); let copies = 0;
    f.env.instance.copyTranscript = async (...args) => { copies++; return copyTranscript(...args); };
    try {
      if (failure === 'missing') await fs.rename(f.source, `${f.source}.missing`);
      if (failure === 'copy') fs.copyFile = async () => { throw new Error('injected copy error'); };
      if (failure === 'prepare') fs.readFile = async (file, ...args) => { if (file === path.join(f.env.state, 'prompts', `${f.session.name}.md`)) throw new Error('injected prompt error'); return originalRead(file, ...args); };
      if (failure === 'respawn') { const file = path.join(f.env.fake.bin, 'tmux'); const script = await fs.readFile(file, 'utf8'); await fs.writeFile(file, script.replace('  tmux:capture-pane)', '  tmux:respawn-pane) exit 1 ;;\n  tmux:capture-pane)')); }
      const priorLog = await log(f.env); assert.equal((await postSwitch(f)).status, 202);
      await waitFor(() => f.session.switches.one.state === 'failed' && events(f).some(e => e.type === 'switch-failed'));
      const { switches, ...rest } = f.session; assert.deepEqual(rest, before); assert.equal(switches.one.state, 'failed');
      assert.equal(events(f).filter(e => e.type === 'switch-failed' && e.switch_id === 'one').length, 1); assert.doesNotMatch((await log(f.env)).slice(priorLog.length), /kill-session/);
      const failedRepeat = await postSwitch(f); assert.equal(failedRepeat.status, 202); assert.deepEqual(failedRepeat.body, { accepted: true, switch_id: 'one', state: 'failed' });
      assert.equal(copies, failure === 'missing' ? 0 : 1); assert.equal((await log(f.env)).slice(priorLog.length).split('\n').filter(line => line.startsWith('tmux respawn-pane')).length, failure === 'respawn' ? 1 : 0);
    } finally { fs.copyFile = originalCopy; fs.readFile = originalRead; await f.close(); }
  }
});

test('failed relaunches use fatal stop cleanup and plain starts retain readiness behavior', async () => {
  for (const failure of ['gone', 'timeout']) {
    const f = await setup();
    try {
      // The pane shows loading before the switch relaunches, so the service's background
      // readiness poll cannot mark the relaunched session ready on a slow machine.
      await write(f.env.fake.pane, 'loading');
      await postSwitch(f); await waitFor(() => f.session.active_switch === 'one');
      const config = path.join(f.env.state, 'settings', `${f.session.name}.mcp.json`); await write(config, 'old config'); let stopped = 0; f.env.instance.win.onStop = () => { stopped++; };
      const priorEvents = events(f).length; const beforeLog = await log(f.env);
      if (failure === 'gone') { f.env.instance.pane = () => { throw new Error('gone'); }; process.env.FAKE_SESSIONS = ''; }
      else { f.session.relaunched_at = new Date(Date.now() - 31_000).toISOString(); process.env.FAKE_SESSIONS = ''; }
      await f.env.instance.checkReady(f.session);
      assert.equal(f.session.status, 'stopped'); assert.equal(f.session.end_reason, 'switch-resume-failed'); assert.equal(f.session.switches.one.state, 'failed'); assert.equal(stopped, 1);
      await assert.rejects(fs.stat(config), { code: 'ENOENT' }); assert.match((await log(f.env)).slice(beforeLog.length), /kill-session/);
      assert.equal(events(f).slice(priorEvents).filter(e => e.type === 'stuck' || e.type === 'ready').length, 0);
    } finally { await f.close(); }
  }
  const f = await setup();
  try {
    assert.match(await log(f.env), /--session-id/); assert.ok(events(f).some(e => e.type === 'ready' && !Object.hasOwn(e, 'switch_id')));
    f.session.status = 'starting'; f.session.created_at = new Date(Date.now() - 31_000).toISOString(); await write(f.env.fake.pane, 'loading'); await f.env.instance.checkReady(f.session);
    assert.ok(events(f).some(e => e.type === 'stuck' && !Object.hasOwn(e, 'switch_id')));
  } finally { await f.close(); }
});

test('relaunch timeout wins over first-run prompts while recent relaunches and plain starts answer them', async () => {
  const f = await setup();
  try {
    await postSwitch(f); await waitFor(() => f.session.active_switch === 'one');
    const beforeLog = await log(f.env); const priorEvents = events(f).length;
    await write(f.env.fake.pane, trustDialog);
    f.session.relaunched_at = new Date(Date.now() - 31_000).toISOString();
    process.env.FAKE_SESSIONS = '';
    await f.env.instance.checkReady(f.session);
    const expiredLog = (await log(f.env)).slice(beforeLog.length);
    assert.equal(f.session.status, 'stopped'); assert.equal(f.session.end_reason, 'switch-resume-failed'); assert.equal(f.session.switches.one.state, 'failed');
    assert.match(expiredLog, /kill-session/); assert.doesNotMatch(expiredLog, /send-keys/);
    assert.equal(events(f).slice(priorEvents).filter(e => e.type === 'stuck' || e.type === 'ready').length, 0);
  } finally { await f.close(); }

  const recent = await setup();
  try {
    await postSwitch(recent); await waitFor(() => recent.session.active_switch === 'one');
    const beforeLog = await log(recent.env); await write(recent.env.fake.pane, trustDialog);
    recent.session.relaunched_at = new Date(Date.now() - 5_000).toISOString();
    await recent.env.instance.checkReady(recent.session);
    assert.match((await log(recent.env)).slice(beforeLog.length), /send-keys/); assert.notEqual(recent.session.status, 'stopped');
  } finally { await recent.close(); }

  const plain = await setup();
  try {
    const beforeLog = await log(plain.env); await write(plain.env.fake.pane, trustDialog);
    plain.session.status = 'starting'; plain.session.created_at = new Date(Date.now() - 31_000).toISOString();
    await plain.env.instance.checkReady(plain.session);
    assert.match((await log(plain.env)).slice(beforeLog.length), /send-keys/); assert.notEqual(plain.session.status, 'stopped');
  } finally { await plain.close(); }
});

test('protected switch enforces busy guard, resolves model/effort precedence, and exposes GET /switch/:id', async t => {
  // 1. Busy guard & GET /switch/:id states (404, running, done, failed)
  const f = await setup('codex', 'lead');
  try {
    const tmuxBinF = path.join(f.env.fake.bin, 'tmux');
    await fs.writeFile(tmuxBinF, (await fs.readFile(tmuxBinF, 'utf8')).replace('  tmux:capture-pane)', '  tmux:display-message) echo 1001 ;;\n  tmux:capture-pane)'));
    f.session.model = 'gpt-5.4';
    f.session.effort = 'high';
    assert.equal((await api(f.env, 'GET', `/v1/sessions/${f.session.name}/switch/missing-id`, undefined, hubHeader)).status, 404);

    // Busy when turn_active is true
    f.session.turn_active = true;
    const busy = await postSwitch(f, { ...f.input, switch_id: 'busy-1', protected: true, from: 'default-gpt', source_generation: 1, effort: null });
    assert.equal(busy.status, 409);
    assert.match(busy.body.error, /busy/i);
    f.session.turn_active = false;

    // Stale source_generation is rejected with 409
    const stale = await postSwitch(f, { ...f.input, switch_id: 'stale-1', protected: true, from: 'default-gpt', source_generation: 99, effort: null });
    assert.equal(stale.status, 409);

    // Precedence: configured effort=null -> uses recorded launch override session.effort ('high')
    const protBody = { switch_id: 'prot-1', account: { id: 'other', dir: '~/.wheelchair/accounts/other' }, project: 'project', project_dir: f.session.worktree, protected: true, from: 'default-gpt', source_generation: 1, effort: null };
    const accepted = await postSwitch(f, protBody);
    assert.equal(accepted.status, 202);
    const runningGet = await api(f.env, 'GET', `/v1/sessions/${f.session.name}/switch/prot-1`, undefined, hubHeader);
    assert.equal(runningGet.status, 200);
    assert.equal(runningGet.body.state, 'running');

    await waitFor(() => f.session.active_switch === 'prot-1');
    const respawn = (await log(f.env)).split('\n').filter(l => l.startsWith('tmux respawn-pane')).pop();
    assert.ok(respawn.includes('gpt-5.4'));
    assert.ok(respawn.includes('model_reasoning_effort=high'));

    await f.env.instance.checkReady(f.session);
    const doneGet = await api(f.env, 'GET', `/v1/sessions/${f.session.name}/switch/prot-1`, undefined, hubHeader);
    assert.equal(doneGet.status, 200);
    assert.deepEqual(doneGet.body, {
      switch_id: 'prot-1',
      state: 'done',
      pane_generation: 2,
      model: 'gpt-5.4',
      effort: 'high',
      project_tools: f.session.project_tools ?? null,
    });
    const readyEv = events(f).find(e => e.type === 'ready' && e.switch_id === 'prot-1');
    assert.equal(readyEv.pane_generation, 2);
    assert.equal(readyEv.model, 'gpt-5.4');
    assert.equal(readyEv.effort, 'high');
    // Terminal protected POST replay returns full durable status
    const replayDone = await postSwitch(f, protBody);
    assert.equal(replayDone.status, 202);
    assert.deepEqual(replayDone.body, {
      accepted: true,
      switch_id: 'prot-1',
      state: 'done',
      pane_generation: 2,
      model: 'gpt-5.4',
      effort: 'high',
      project_tools: f.session.project_tools ?? null,
    });
  } finally { await f.close(); }

  // 2. Source effort fallback when session.effort is null (including non-picker Codex effort strings), and explicit no-effort when both are null
  for (const [sourceEffort, expectedEffort] of [['xhigh', 'xhigh'], ['minimal', 'minimal'], [null, null]]) {
    const g = await setup('codex', 'lead');
    try {
      const tmuxBinG = path.join(g.env.fake.bin, 'tmux');
      await fs.writeFile(tmuxBinG, (await fs.readFile(tmuxBinG, 'utf8')).replace('  tmux:capture-pane)', '  tmux:display-message) echo 1001 ;;\n  tmux:capture-pane)'));
      g.session.turn_active = false;
      g.session.model = 'gpt-5.4';
      g.session.effort = null;
      g.session.source_effort = sourceEffort;
      const beforeLen = (await log(g.env)).length;
      const res = await postSwitch(g, {
        switch_id: 'prot-eff',
        account: { id: 'other', dir: '~/.wheelchair/accounts/other' },
        project: 'project',
        project_dir: g.session.worktree,
        protected: true,
        from: 'default-gpt',
        source_generation: 1,
        effort: null,
      });
      assert.equal(res.status, 202);
      await waitFor(() => g.session.active_switch === 'prot-eff');
      const respawn = (await log(g.env)).slice(beforeLen).split('\n').find(l => l.startsWith('tmux respawn-pane'));
      assert.ok(respawn.includes('gpt-5.4'));
      if (expectedEffort) assert.ok(respawn.includes(`model_reasoning_effort=${expectedEffort}`));
      else assert.doesNotMatch(respawn, /model_reasoning_effort=/);
      await g.env.instance.checkReady(g.session);
      const getRes = await api(g.env, 'GET', `/v1/sessions/${g.session.name}/switch/prot-eff`, undefined, hubHeader);
      assert.equal(getRes.body.effort, expectedEffort);
    } finally { await g.close(); }
  }

  // 3. Ordinary switch with explicit effort: null clears effort and emits switch_id, pane_generation, model, effort
  const ord = await setup('codex', 'worker');
  try {
    ord.session.effort = 'high';
    const res = await postSwitch(ord, { ...ord.input, switch_id: 'ord-1', effort: null });
    assert.equal(res.status, 202);
    await waitFor(() => ord.session.active_switch === 'ord-1');
    const respawn = (await log(ord.env)).split('\n').filter(l => l.startsWith('tmux respawn-pane')).pop();
    assert.doesNotMatch(respawn, /model_reasoning_effort=/);
    await ord.env.instance.checkReady(ord.session);
    const readyEv = events(ord).find(e => e.type === 'ready' && e.switch_id === 'ord-1');
    assert.equal(readyEv.pane_generation, 2);
    assert.equal(readyEv.model, 'chosen-model');
    assert.equal(readyEv.effort, null);
  } finally { await ord.close(); }
});

test('Check Once Built: machine restart just after tmux respawn before session state write recovers one respawn and one continuation', { timeout: 30_000 }, async t => {
  const f = await setup('codex', 'lead');
  let env2 = null;
  const pidFile = path.join(f.root, 'pane.pid');
  const bufferFile = path.join(f.root, 'tmux.buffer');
  const composerScript = path.join(f.root, 'tmux-composer.cjs');
  const newRollout = path.join(f.root, '.wheelchair', 'accounts', 'other', f.relative);
  await write(pidFile, '1001');
  await write(composerScript, String.raw`
const fs = require('node:fs');
const [action, bufferFile, rollout] = process.argv.slice(2);
const text = fs.readFileSync(bufferFile, 'utf8');
if (action === 'paste') {
  fs.writeFileSync(process.env.FAKE_PANE, '› ' + text.replace(/\r?\n$/, '') + '\n');
} else {
  if (fs.existsSync(rollout)) {
    const rows = [
      { type: 'task_started', turn_id: 'turn-cob-1' },
      { type: 'user_message', message: text },
    ].map(payload => JSON.stringify({ timestamp: new Date().toISOString(), type: 'event_msg', payload }));
    fs.appendFileSync(rollout, rows.join('\n') + '\n');
  }
  fs.writeFileSync(process.env.FAKE_PANE, '• Working (0s • esc to interrupt)\n\n› Ask Codex to do anything\n');
}
`);
  // Patch fake tmux to report pane_pid from pidFile, increment it on respawn-pane,
  // update the focused composer on paste-buffer, and append a bound Codex turn on Enter.
  const tmuxBin = path.join(f.env.fake.bin, 'tmux');
  const origTmux = await fs.readFile(tmuxBin, 'utf8');
  await fs.writeFile(tmuxBin, origTmux
    .replace('  tmux:capture-pane)', `  tmux:display-message) cat '${pidFile}' ;;\n  tmux:capture-pane)`)
    .replace([
      '  tmux:load-buffer) cat > "$FAKE_PANE.buf"; cat "$FAKE_PANE.buf" >> "$FAKE_LOG" ;;',
      '  tmux:paste-buffer) [ -e "$FAKE_PANE.idle" ] || cp "$FAKE_PANE" "$FAKE_PANE.idle"; if grep -q \'›\' "$FAKE_PANE.idle"; then printf \'› %s\\n\' "$(cat "$FAKE_PANE.buf")" > "$FAKE_PANE"; else printf \'❯ %s\\n\' "$(cat "$FAKE_PANE.buf")" > "$FAKE_PANE"; fi ;;',
      '  tmux:send-keys) if [[ " $* " == *" Enter "* ]] && [ -e "$FAKE_PANE.idle" ]; then mv "$FAKE_PANE.idle" "$FAKE_PANE"; fi ;;',
    ].join('\n'), [
      `  tmux:respawn-pane) echo '1002' > '${pidFile}' ;;`,
      `  tmux:load-buffer) tee '${bufferFile}' >> "$FAKE_LOG"; printf '\\n' >> "$FAKE_LOG" ;;`,
      `  tmux:paste-buffer) node '${composerScript}' paste '${bufferFile}' ;;`,
      `  tmux:send-keys) case " $* " in *" Enter"*) node '${composerScript}' enter '${bufferFile}' '${newRollout}' ;; esac ;;`,
    ].join('\n')));

  t.after(async () => {
    if (env2) await closeHttpServer(env2.server);
    await f.close();
  });

  f.session.turn_active = false;
  f.session.model = 'gpt-5.4';
  f.session.effort = 'high';

  // Intercept persistSessions on first instance: fail right after respawn-pane when phase === 'respawned'.
  const origPersist = f.env.instance.persistSessions.bind(f.env.instance);
  let crashTriggered = false;
  let notifyCrash;
  const crashed = new Promise(resolve => { notifyCrash = resolve; });
  f.env.instance.persistSessions = async () => {
    const sw = f.session.switches?.['cob-1'];
    if (sw?.phase === 'respawned' && !crashTriggered) {
      crashTriggered = true;
      notifyCrash();
      return new Promise(() => {});
    }
    return origPersist();
  };

  const res = await postSwitch(f, {
    switch_id: 'cob-1',
    account: { id: 'other', dir: '~/.wheelchair/accounts/other' },
    project: 'project',
    project_dir: f.session.worktree,
    protected: true,
    from: 'default-gpt',
    source_generation: 1,
    effort: null,
  });
  assert.equal(res.status, 202);
  await crashed;

  // Verify tmux respawn-pane ran once, and sessions.json on disk still has phase: 'respawning' (not 'respawned').
  assert.equal((await log(f.env)).split('\n').filter(l => l.startsWith('tmux respawn-pane')).length, 1);
  const diskBeforeRestart = JSON.parse(await fs.readFile(f.env.instance.sessionsPath, 'utf8'));
  assert.equal(diskBeforeRestart[f.session.name].switches['cob-1'].phase, 'respawning');
  assert.equal(diskBeforeRestart[f.session.name].switches['cob-1'].pre_respawn_pane_pid, '1001');

  // Close first instance and start a second MachineService on the same stateDir.
  await closeHttpServer(f.env.instance.server);
  const { MachineService } = require('../service');
  const listenPort = await port();
  env2 = new MachineService({ win: noWsl, stateDir: f.env.state, host: '127.0.0.1', port: listenPort, pasteSettleMs: 0 });
  await env2.listen();
  clearInterval(env2.pollTimer); clearInterval(env2.trustTimer);

  // Startup recovery recognized the new pane without a second respawn-pane and drove it to ready!
  await waitFor(() => env2.sessions[f.session.name].switches['cob-1'].state === 'done');
  assert.equal((await log(f.env)).split('\n').filter(l => l.startsWith('tmux respawn-pane')).length, 1);
  assert.equal(env2.sessions[f.session.name].pane_generation, 2);
  assert.equal(env2.sessions[f.session.name].status, 'ready');
  await waitFor(() => events(f).filter(e => e.type === 'ready' && e.switch_id === 'cob-1').length === 1);
  const readyEv = events(f).find(e => e.type === 'ready' && e.switch_id === 'cob-1');
  assert.equal(readyEv.pane_generation, 2);
  assert.equal(readyEv.model, 'gpt-5.4');
  assert.equal(readyEv.effort, 'high');
  // Check the actual restarted machine's durable outcome through the hub's queue retry,
  // then deliver the duplicate event that would have been spooled during the outage.
  const { Hub } = require('../../viewer/app/hub.js');
  const viewerSessions = require('../../viewer/app/sessions.js');
  const hub = new Hub({ stateDir: path.join(f.root, 'hub-state') });
  await hub.state.init();
  const submitCalls = [];
  const queryCalls = [];
  const recoveryId = 'cob-1';
  const sessionName = f.session.name;
  const machine = { base: `http://127.0.0.1:${listenPort}` };
  hub.call = async (_machine, endpoint, method, body) => {
    if (endpoint.includes('/switch/')) queryCalls.push({ endpoint, method });
    if (endpoint.endsWith('/submit') && method === 'POST') submitCalls.push(body);
    const result = await api(machine, method, endpoint, body, hubHeader);
    if (result.status >= 400) throw Object.assign(new Error(result.body.error), { status: result.status });
    return result.body;
  };
  const at = new Date().toISOString();
  const target = {
    name: sessionName, role: 'lead', provider: 'gpt', cli: 'codex', account: 'default-gpt',
    model: 'gpt-5.4', effort: 'high', live: true, ready: true, turn_ended: true, pane_generation: 1,
    queue: [{ id: 'queued-one', text: 'Still waiting', source: 'user', at }],
    switching: { id: recoveryId, from: 'default-gpt', to: 'other', protected: true, at, source_generation: 1 },
    recovery: {
      source: 'default-gpt', since: at, source_generation: 1, model: 'gpt-5.4', effort: 'high',
      attempt: { id: recoveryId, state: 'ambiguous', from: 'default-gpt', to: 'other', model: 'gpt-5.4', effort: 'high', source_generation: 1 },
    },
  };
  const thread = { id: f.session.thread_id, machine: 'hub', project: f.session.worktree, sessions: [target], cards: [], sent: [], queues: {} };
  await hub.save(thread);
  const preRetryLog = await log(f.env);
  await viewerSessions.retryQueues(hub);
  await hub.event(readyEv);
  await hub.event(readyEv);
  const completedThread = await hub.thread(thread.id);
  const fullLog = await log(f.env);
  const tmuxLines = fullLog.split('\n');
  const postRetryLines = fullLog.slice(preRetryLog.length).split('\n');
  assert.deepEqual(queryCalls, [{ endpoint: `/v1/sessions/${sessionName}/switch/${recoveryId}`, method: 'GET' }]);
  assert.equal(submitCalls.length, 1);
  assert.match(submitCalls[0].text, /gpt-5\.4/);
  assert.equal(completedThread.sessions[0].account, 'other');
  assert.equal(completedThread.sessions[0].recovery, undefined);
  assert.equal(completedThread.sessions[0].turn_ended, false);
  assert.deepEqual(completedThread.sessions[0].queue.map(entry => entry.id), ['queued-one']);
  assert.equal(completedThread.sent.length, 1);
  assert.equal(completedThread.sent[0].account, 'other');
  assert.equal(completedThread.sent[0].transcript_record?.file, newRollout);
  assert.equal(completedThread.sent[0].transcript_record?.turn_id, 'turn-cob-1');
  assert.equal(completedThread.sent[0].receipt_binding?.pane_generation, 2);
  assert.equal(env2.sessions[sessionName].lead_input?.active_turn_id, 'turn-cob-1');
  assert.equal(env2.sessions[sessionName].turn_active, true);
  assert.equal(tmuxLines.filter(l => l.startsWith('tmux respawn-pane')).length, 1);
  assert.equal(postRetryLines.filter(l => l.startsWith('tmux paste-buffer')).length, 1);
  assert.equal(postRetryLines.filter(l => l.startsWith('tmux send-keys') && l.includes('Enter')).length, 1);

});

test('protected switch refuses launch on unreadable pre-respawn PID and avoids speculative respawn on restart', async t => {
  // Part A: unreadable pre-respawn PID keeps old pane and fails without calling respawn-pane
  const f = await setup('codex', 'lead');
  try {
    f.session.turn_active = false;
    f.session.model = 'gpt-5.4';
    f.session.effort = 'high';
    const beforeLog = await log(f.env);
    const res = await postSwitch(f, {
      switch_id: 'no-pid',
      account: { id: 'other', dir: '~/.wheelchair/accounts/other' },
      project: 'project',
      project_dir: f.session.worktree,
      protected: true,
      from: 'default-gpt',
      source_generation: 1,
      effort: null,
    });
    assert.equal(res.status, 202);
    await waitFor(() => f.session.switches['no-pid']?.state === 'failed');
    assert.equal(f.session.status, 'ready');
    assert.equal(f.session.pane_generation, 1);
    assert.equal(f.session.account, 'default-gpt');
    assert.doesNotMatch((await log(f.env)).slice(beforeLog.length), /respawn-pane/);
    const getRes = await api(f.env, 'GET', `/v1/sessions/${f.session.name}/switch/no-pid`, undefined, hubHeader);
    assert.equal(getRes.body.state, 'failed');
    assert.match(getRes.body.error, /pane pid unavailable/i);
  } finally { await f.close(); }

  // Part B: restart during phase 'respawning' when pane PID cannot be read avoids speculative second respawn
  const g = await setup('codex', 'lead');
  let env2 = null;
  t.after(async () => {
    if (env2) await closeHttpServer(env2.server);
    await g.close();
  });
  g.session.turn_active = false;
  g.session.model = 'gpt-5.4';
  g.session.effort = 'high';
  const { switches: _s, ...snap } = g.session;
  g.session.status = 'switching';
  g.session.switches = {
    'spec-1': {
      state: 'running',
      protected: true,
      from: 'default-gpt',
      source_generation: 1,
      target_generation: 2,
      account: { id: 'other', dir: '~/.wheelchair/accounts/other' },
      dir: path.join(g.root, '.wheelchair', 'accounts', 'other'),
      model: 'gpt-5.4',
      effort: 'high',
      project: 'project',
      project_dir: g.session.worktree,
      phase: 'respawning',
      pre_respawn_pane_pid: '1001',
      snapshot: JSON.parse(JSON.stringify(snap)),
    },
  };
  await g.env.instance.persistSessions();
  await closeHttpServer(g.env.instance.server);
  const beforeRestartLog = await log(g.env);
  const { MachineService } = require('../service');
  const listenPort = await port();
  env2 = new MachineService({ win: noWsl, stateDir: g.env.state, host: '127.0.0.1', port: listenPort, pasteSettleMs: 0 });
  await env2.listen();
  clearInterval(env2.pollTimer); clearInterval(env2.trustTimer);
  await waitFor(() => env2.sessions[g.session.name].switches['spec-1'].state === 'failed');
  assert.doesNotMatch((await log(g.env)).slice(beforeRestartLog.length), /respawn-pane/);
  assert.equal(env2.sessions[g.session.name].status, 'ready');
  assert.equal(env2.sessions[g.session.name].pane_generation, 1);
});

test('protected switch rejects non-Codex and non-lead sessions and preserves post-respawn state on write error', async () => {
  // 1. Rejects non-Codex (claude) and non-lead (codex worker) with 400
  const claudeLead = await setup('claude', 'lead');
  try {
    const res = await postSwitch(claudeLead, { ...claudeLead.input, switch_id: 'rej-claude', protected: true, from: 'default-claude', source_generation: 1, effort: null });
    assert.equal(res.status, 400);
  } finally { await claudeLead.close(); }

  const codexWorker = await setup('codex', 'worker');
  try {
    const res = await postSwitch(codexWorker, { ...codexWorker.input, switch_id: 'rej-worker', protected: true, from: 'default-gpt', source_generation: 1, effort: null });
    assert.equal(res.status, 400);
  } finally { await codexWorker.close(); }

  // 2. Post-respawn persistSessions error preserves live new pane and durable respawning state
  const f = await setup('codex', 'lead');
  try {
    const tmuxBin = path.join(f.env.fake.bin, 'tmux');
    await fs.writeFile(tmuxBin, (await fs.readFile(tmuxBin, 'utf8')).replace('  tmux:capture-pane)', '  tmux:display-message) echo 1001 ;;\n  tmux:capture-pane)'));
    f.session.turn_active = false;
    f.session.model = 'gpt-5.4';
    f.session.effort = 'high';
    const origPersist = f.env.instance.persistSessions.bind(f.env.instance);
    let postRespawnFailed = false;
    f.env.instance.persistSessions = async () => {
      if (f.session.switches?.['err-1']?.phase === 'respawned' && !postRespawnFailed) {
        postRespawnFailed = true;
        throw new Error('injected post-respawn disk write error');
      }
      return origPersist();
    };
    const res = await postSwitch(f, {
      switch_id: 'err-1',
      account: { id: 'other', dir: '~/.wheelchair/accounts/other' },
      project: 'project',
      project_dir: f.session.worktree,
      protected: true,
      from: 'default-gpt',
      source_generation: 1,
      effort: null,
    });
    assert.equal(res.status, 202);
    await waitFor(() => postRespawnFailed);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(f.session.status, 'starting');
    assert.equal(f.session.active_switch, 'err-1');
    assert.equal(f.session.pane_generation, 2);
    assert.equal(f.session.account, 'other');
    assert.equal(f.session.switches['err-1'].state, 'running');
    assert.equal(f.session.switches['err-1'].phase, 'respawning');
    const disk = JSON.parse(await fs.readFile(f.env.instance.sessionsPath, 'utf8'));
    assert.equal(disk[f.session.name].switches['err-1'].phase, 'respawning');
  } finally { await f.close(); }
});

test('ordinary switch retains previous_pane snapshot, forwards stamped source hooks during switching and after completion without clearing current turn', async t => {
  const f = await setup('codex', 'lead');
  const codexAdapter = require('../../connectors/codex/machine');
  const origOnTurnEnded = codexAdapter.onTurnEnded;
  const seenSessions = [];
  let releaseCopy;
  const copyBarrier = new Promise(resolve => { releaseCopy = resolve; });
  const origCopy = f.env.instance.copyTranscript.bind(f.env.instance);

  t.after(async () => {
    codexAdapter.onTurnEnded = origOnTurnEnded;
    releaseCopy?.();
    await f.close();
  });

  codexAdapter.onTurnEnded = async (s, ev) => {
    seenSessions.push({ account: s.account, source_transcript: s.source_transcript, usage_offset: s.usage_offset, generation: s.pane_generation });
    s.usage_offset = (s.usage_offset || 0) + 100;
    return {
      model_evidence: { model: 'gpt-reserve', effort: 'low', source_effort: 'high' },
      reading: { at: '2026-12-06T00:00:00.000Z', five_hour: { used: 100, resets_at: '2026-12-06T05:00:00.000Z' }, week: null, quota_bucket: 'ordinary', ordinary_allowed: false },
    };
  };

  f.session.turn_active = false;
  f.session.model = 'gpt-5.4';
  f.session.effort = 'high';
  f.session.usage_offset = 50;
  f.session.turn_end_seq = 2;
  const destLastReading = { account: 'other', five_hour: { used: 5, resets_at: '2026-12-06T05:00:00.000Z' } };

  // Hold copyTranscript so status stays 'switching' while we send a stamped source hook and an unstamped hook
  f.env.instance.copyTranscript = async (...args) => { await copyBarrier; return origCopy(...args); };

  const swRes = await postSwitch(f, { ...f.input, switch_id: 'ord-src', model: 'gpt-5.4' });
  assert.equal(swRes.status, 202);
  assert.equal(f.session.status, 'switching');

  // Unstamped hook while switching is still ignored
  assert.deepEqual(await f.env.instance.hook(f.session.name, { type: 'limit-hit' }), { ignored: true });

  // Stamped turn-ended hook from source pane while switching is forwarded using source_pane!
  const duringSwitch = await f.env.instance.hook(f.session.name, { type: 'turn-ended', origin: { account: 'default-gpt', generation: 1 } });
  assert.equal(duringSwitch.ok, true);
  assert.equal(seenSessions.length, 1);
  assert.equal(seenSessions[0].account, 'default-gpt');
  assert.equal(seenSessions[0].source_transcript, f.source);
  assert.equal(seenSessions[0].usage_offset, 50);
  const duringEv = events(f).find(e => e.type === 'turn-ended' && e.pane_generation === 1);
  assert.ok(duringEv);
  assert.equal(duringEv.model_evidence.account, 'default-gpt');
  assert.equal(duringEv.model_evidence.generation, 1);
  assert.equal(duringEv.reading.account, 'default-gpt');
  assert.equal(f.session.turn_end_seq, 2);

  // Release switch to complete and become ready at generation 2
  releaseCopy();
  await waitFor(() => f.session.active_switch === 'ord-src');
  await f.env.instance.checkReady(f.session);
  assert.equal(f.session.pane_generation, 2);
  assert.ok(f.session.pane_started_ms > 0);
  const copiedStat = await fs.stat(f.session.source_transcript);
  assert.deepEqual(f.session.pane_baseline, { generation: 2, offset: copiedStat.size });
  assert.equal(f.session.previous_pane.account, 'default-gpt');
  assert.equal(f.session.previous_pane.generation, 1);
  assert.equal(f.session.previous_pane.usage_offset, 150);

  // Simulate an active turn & distinct usage cursor/reading on the new destination pane
  f.session.turn_active = true;
  f.session.usage_offset = 10;
  f.session.last_reading = destLastReading;

  // Stamped delayed hook from generation 1 after switch completed uses previous_pane without touching current turn or destination cursor/reading
  const afterSwitch = await f.env.instance.hook(f.session.name, { type: 'turn-ended', origin: { account: 'default-gpt', generation: 1 } }, { spooled: true, spooledAt: f.session.pane_started_ms - 1000 });
  assert.equal(afterSwitch.ok, true);
  assert.equal(seenSessions.length, 2);
  assert.equal(seenSessions[1].account, 'default-gpt');
  assert.equal(seenSessions[1].source_transcript, f.source);
  assert.equal(seenSessions[1].usage_offset, 150);
  assert.equal(afterSwitch.event.pane_generation, 1);
  assert.equal(afterSwitch.event.model_evidence.account, 'default-gpt');
  assert.equal(afterSwitch.event.model_evidence.generation, 1);
  assert.equal(afterSwitch.event.reading.account, 'default-gpt');
  assert.equal(f.session.turn_active, true);
  assert.equal(f.session.usage_offset, 10);
  assert.equal(f.session.turn_end_seq, 2);
  assert.deepEqual(f.session.last_reading, destLastReading);

  // Unstamped spooled old turn before pane_started_ms cannot be attributed to replacement
  const unstampedOld = await f.env.instance.hook(f.session.name, { type: 'turn-ended', transcript_path: f.session.source_transcript }, { spooled: true, spooledAt: f.session.pane_started_ms - 1000 });
  assert.equal(unstampedOld.event.model_evidence, undefined);

  // Replacement pane respawn command carries generation 2 and real new-pane hook-post subprocess carries generation 2
  const respawnLine = (await log(f.env)).split('\n').filter(l => l.startsWith('tmux respawn-pane')).pop();
  assert.ok(respawnLine.includes('WHEELCHAIR_ACCOUNT=other'));
  assert.ok(respawnLine.includes('WHEELCHAIR_PANE_GENERATION=2'));
  const accountMatch = respawnLine.match(/WHEELCHAIR_ACCOUNT=([^\s']+)/);
  const genMatch = respawnLine.match(/WHEELCHAIR_PANE_GENERATION=(\d+)/);
  assert.ok(accountMatch && genMatch);
  const beforeNewHookEvents = events(f).length;
  const child = spawn(process.execPath, [path.join(__dirname, '../lib/hook-post.js'), f.env.state, f.session.token, 'codex', f.session.name], {
    stdio: ['pipe', 'ignore', 'inherit'],
    env: { ...process.env, WHEELCHAIR_ACCOUNT: accountMatch[1], WHEELCHAIR_PANE_GENERATION: genMatch[1] },
  });
  trackChild(child);
  child.stdin.end(JSON.stringify({ type: 'agent-turn-complete', 'thread-id': 'thread-one', 'turn-id': 'turn-new' }));
  assert.equal(await new Promise((resolve, reject) => { child.on('exit', resolve); child.on('error', reject); }), 0);
  await waitFor(() => events(f).length > beforeNewHookEvents);
  const newPaneEv = events(f).slice(beforeNewHookEvents).find(e => e.type === 'turn-ended');
  assert.ok(newPaneEv);
  assert.equal(newPaneEv.pane_generation, 2);
  assert.equal(newPaneEv.model_evidence.account, 'other');
  assert.equal(newPaneEv.model_evidence.generation, 2);
});

test('protected switch rejects esc to interrupt at acceptance and rechecks idle pane before respawn', async t => {
  const f = await setup('codex', 'lead');
  let releaseCopy;
  const copyBarrier = new Promise(resolve => { releaseCopy = resolve; });
  const origCopy = f.env.instance.copyTranscript.bind(f.env.instance);
  t.after(async () => { releaseCopy?.(); await f.close(); });

  const tmuxBin = path.join(f.env.fake.bin, 'tmux');
  await fs.writeFile(tmuxBin, (await fs.readFile(tmuxBin, 'utf8')).replace('  tmux:capture-pane)', '  tmux:display-message) echo 1001 ;;\n  tmux:capture-pane)'));
  f.session.turn_active = false;
  f.session.model = 'gpt-5.4';

  // 1. Composer visible alongside "esc to interrupt" is rejected at acceptance
  await write(f.env.fake.pane, `${readyCodex}• Working (3s • esc to interrupt)\n`);
  const busyAtPost = await postSwitch(f, {
    switch_id: 'esc-post',
    account: { id: 'other', dir: '~/.wheelchair/accounts/other' },
    project: 'project',
    project_dir: f.session.worktree,
    protected: true,
    from: 'default-gpt',
    source_generation: 1,
    effort: null,
  });
  assert.equal(busyAtPost.status, 409);
  assert.match(busyAtPost.body.error, /busy/i);

  // 2. Idle at acceptance, then becomes busy ("esc to interrupt") before tmux respawn -> fails before respawn-pane
  await write(f.env.fake.pane, readyCodex);
  f.env.instance.copyTranscript = async (...args) => { await copyBarrier; return origCopy(...args); };
  const beforeLog = await log(f.env);
  const accepted = await postSwitch(f, {
    switch_id: 'esc-pre-respawn',
    account: { id: 'other', dir: '~/.wheelchair/accounts/other' },
    project: 'project',
    project_dir: f.session.worktree,
    protected: true,
    from: 'default-gpt',
    source_generation: 1,
    effort: null,
  });
  assert.equal(accepted.status, 202);
  await write(f.env.fake.pane, `${readyCodex}• Steering (1s • esc to interrupt)\n`);
  releaseCopy();
  await waitFor(() => f.session.switches['esc-pre-respawn']?.state === 'failed');
  assert.doesNotMatch((await log(f.env)).slice(beforeLog.length), /respawn-pane/);
  assert.equal(f.session.status, 'ready');
  assert.equal(f.session.pane_generation, 1);
  assert.match((await api(f.env, 'GET', `/v1/sessions/${f.session.name}/switch/esc-pre-respawn`, undefined, hubHeader)).body.error, /busy/i);
});

test('restart from durable acceptance before launch and again after durable readiness', { timeout: 30_000 }, async t => {
  const f = await setup('codex', 'lead');
  f.session.turn_active = false;
  const tmuxBin = path.join(f.env.fake.bin, 'tmux');
  await fs.writeFile(tmuxBin, (await fs.readFile(tmuxBin, 'utf8'))
    .replace('  tmux:capture-pane)', '  tmux:display-message) echo 1001 ;;\n  tmux:capture-pane)'));
  const original = f.env.instance;
  const launched = [];
  original.runSwitch = async (...args) => { launched.push(args[2].switch_id); };
  const reopened = [];
  t.after(async () => {
    for (const service of reopened) {
      if (service.server?.listening) await closeHttpServer(service.server);
    }
    await f.close();
  });
  async function reopen() {
    const listen = await port();
    const fresh = new MachineService({ win: noWsl, stateDir: f.env.state, host: '127.0.0.1', port: listen, pasteSettleMs: 0 });
    reopened.push(fresh);
    await fresh.listen();
    clearInterval(fresh.pollTimer); clearInterval(fresh.trustTimer);
    return fresh;
  }
  const body = { ...f.input, effort: 'high', switch_id: 'durable', protected: true, from: 'default-gpt', source_generation: 1 };
  const initial = await postSwitch(f, body);
  assert.equal(initial.status, 202);
  await waitFor(() => launched.length === 1);
  assert.equal((await log(f.env)).split('tmux respawn-pane').length - 1, 0);
  const onDisk = JSON.parse(await fs.readFile(original.sessionsPath, 'utf8'));
  assert.equal(onDisk[f.session.name].switches.durable.phase, 'accepted');
  await closeHttpServer(original.server);
  const firstRestart = await reopen();
  const session = firstRestart.sessions[f.session.name];
  await waitFor(() => session.active_switch === 'durable');
  await waitFor(async () => {
    const stored = JSON.parse(await fs.readFile(firstRestart.sessionsPath, 'utf8'));
    return stored[f.session.name].switches.durable.phase === 'respawned';
  });
  await firstRestart.checkReady(session);
  assert.equal(firstRestart.getSwitchStatus(session.name, 'durable').state, 'done');
  await closeHttpServer(firstRestart.server);
  const secondRestart = await reopen();
  const done = secondRestart.getSwitchStatus(session.name, 'durable');
  assert.equal(done.state, 'done');
  assert.equal(done.effort, 'high');
  assert.equal(done.pane_generation, 2);
  assert.equal((await log(f.env)).split('tmux respawn-pane').length - 1, 1);
  assert.equal(events(f).filter(e => e.type === 'ready' && e.switch_id === 'durable').length, 1);
});

test('service fixture close stops listener before draining held startup and restores env', async () => {
  const root = await temp();
  const env = await service(root);
  let entered = false;
  let resolveReady;
  let rejectRelease;
  const readyPromise = new Promise((resolve) => { resolveReady = resolve; });
  const releasePromise = new Promise((_, reject) => { rejectRelease = reject; });
  releasePromise.catch(() => {});
  env.instance.createWorktree = () => {
    entered = true;
    resolveReady();
    return releasePromise;
  };
  let closePromise;
  let timer;
  try {
    const heldStart = fetch(`${env.base}/v1/sessions`, {
      method: 'POST',
      headers: { ...hubHeader, 'content-type': 'application/json' },
      body: JSON.stringify({ role: 'lead', cli: 'claude', thread_id: 'held-start', token: 'alpha', project: 'project', project_dir: root }),
    }).catch((error) => error);
    await Promise.race([
      readyPromise,
      heldStart.then((outcome) => {
        if (!entered) throw new Error(`env.instance.createWorktree: request settled before callback (${outcome?.message || outcome?.status})`);
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('env.instance.createWorktree: timed out waiting for callback')), 5000);
      }),
    ]);
    clearTimeout(timer);
    assert.ok(env.instance.startingNames.has('wc-held-start-lead'));

    closePromise = env.close();
    assert.equal(env.instance.server.listening, false, 'listener should stop accepting connections immediately on close');

    const statusOutcome = await fetch(`${env.base}/v1/status`, {
      headers: hubHeader,
      signal: AbortSignal.timeout(1000),
    }).catch((error) => error);
    assert.ok(statusOutcome instanceof Error, `expected connection error after close, got ${statusOutcome?.status}`);
    assert.notEqual(statusOutcome.name, 'TimeoutError', 'status check should fail with connection error rather than timing out');
    assert.equal(statusOutcome.cause?.code, 'ECONNREFUSED', `expected ECONNREFUSED after close, got ${statusOutcome.cause?.code || statusOutcome.message}`);

    let heldTimer;
    let heldOutcome;
    try {
      heldOutcome = await Promise.race([
        heldStart,
        new Promise((_, reject) => {
          heldTimer = setTimeout(() => reject(new Error('held start HTTP request did not settle on close')), 2000);
        }),
      ]);
    } finally {
      clearTimeout(heldTimer);
    }
    assert.ok(heldOutcome instanceof Error, 'held start HTTP request should be disposed on close');
    assert.ok(process.env.PATH.startsWith(`${env.fake.bin}:`), 'fake PATH should remain active until pending start drains');
  } finally {
    clearTimeout(timer);
    rejectRelease(new Error('fixture intentionally aborts held start'));
    await (closePromise || env.close());
  }
  assert.equal(env.instance.startingNames.size, 0);
  assert.equal(process.env.PATH.startsWith(`${env.fake.bin}:`), false, 'fake PATH should be restored after close settles');
});
