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

const hubHeader = { 'x-wheelchair-machine-secret': 'correct-secret' };
const readyClaude = 'auto mode on\n❯ Try anything\n';
const trustDialog = 'Trust this folder?\n\n ❯ No, exit\n   Yes, I trust this folder\n\n enter to confirm · esc to cancel\n';
const readyCodex = '› Ask Codex to do anything\n';

async function temp() { return makeTemp('wheelchair-machine-test-'); }
async function write(file, data, mode) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, data, { mode }); }
async function port() { const server = http.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const value = server.address().port; await new Promise(resolve => server.close(resolve)); return value; }
async function fakeBin(root, paneText, realGit = false) {
  const bin = path.join(root, 'bin'); const log = path.join(root, 'commands.log'); const pane = path.join(root, 'pane');
  const script = `#!/usr/bin/env bash
set -eu
echo "$(basename \"$0\") $*" >> "$FAKE_LOG"
case "$(basename \"$0\"):$1" in
  tmux:capture-pane) cat "$FAKE_PANE" ;;
  tmux:list-sessions) if [ -n "\${FAKE_LS_ERR:-}" ]; then printf '%s\\n' "$FAKE_LS_ERR" >&2; exit 1; fi; printf '%s\\n' \${FAKE_SESSIONS:-} ;;
  tmux:load-buffer) cat >> "$FAKE_LOG" ;;
  systemd-run:*) [ -z "\${FAKE_SCOPE_SLEEP:-}" ] || sleep "$FAKE_SCOPE_SLEEP"; exit 1 ;;
  git:*) if [[ " $* " == *" rev-parse "* ]]; then echo "\${FAKE_GIT_VERSION:-deadbeef}"; fi; if [[ " $* " == *" fetch "* && -n "\${FAKE_FETCH_SLEEP:-}" ]]; then sleep "$FAKE_FETCH_SLEEP"; fi; if [[ " $* " == *" fetch "* && -n "\${FAKE_FETCH_FAIL_ONCE:-}" && ! -e "$FAKE_FETCH_FAIL_ONCE" ]]; then touch "$FAKE_FETCH_FAIL_ONCE"; echo 'fetch failed' >&2; exit 1; fi ;;
  claude:-p) cat > "$FAKE_LOG.stdin"; echo "lane=\${WHEELCHAIR_LANE:-}" >> "$FAKE_LOG"; [ -z "\${FAKE_PREVIEW_SLEEP:-}" ] || sleep "$FAKE_PREVIEW_SLEEP"; [ -z "\${FAKE_PREVIEW_ERR:-}" ] || printf '%s\\n' "$FAKE_PREVIEW_ERR" >&2; [ -z "\${FAKE_PREVIEW_OUT:-}" ] || printf '%s\\n' "$FAKE_PREVIEW_OUT"; exit "\${FAKE_PREVIEW_EXIT:-0}" ;;
  claude:--version) echo claude-test ;;
  claude:auth) printf '%s\\n' "\${FAKE_CLAUDE_AUTH:-{\\"loggedIn\\":true}}" ;;
  codex:--version) echo codex-test ;;
esac
`;
  for (const name of ['tmux', 'systemd-run', 'systemctl', ...(realGit ? [] : ['git']), 'gh', 'claude', 'codex', 'agy', 'tailscale', 'sh']) await write(path.join(bin, name), script, 0o755);
  await write(pane, paneText);
  return { bin, log, pane };
}
async function hubServer(status = 200, { failAfterStore = false, delay = 0, answer: initialAnswer = {} } = {}) {
  const calls = []; let current = status; const delivered = new Set();
  const allowed = { idea: ['lead'], done: ['lead'], permit: ['lead'], message: ['lead', 'sub-lead', 'worker', 'mapper'], result: ['worker', 'mapper', 'sub-lead'] };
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
    const reply = () => { response.writeHead(code, { 'content-type': 'application/json' }); response.end(JSON.stringify(answer)); };
    if (delay && request.url.endsWith('/cards')) setTimeout(reply, delay); else reply();
  }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, delivered, setStatus: value => { current = value; }, close: () => new Promise(resolve => server.close(resolve)) };
}
async function service(root, options = {}) {
  const fake = await fakeBin(root, options.pane || readyClaude, options.realGit); const state = path.join(root, 'state'); const secret = path.join(root, 'secret'); const listen = await port();
  await write(secret, 'correct-secret\n', 0o600);
  await write(path.join(state, 'machine.json'), JSON.stringify({ agent_transport: 'terminal', secret_file: secret, host: '127.0.0.1', port: listen, ...(options.config || {}) }));
  const prior = { PATH: process.env.PATH, FAKE_LOG: process.env.FAKE_LOG, FAKE_PANE: process.env.FAKE_PANE };
  process.env.PATH = `${fake.bin}:${prior.PATH}`; process.env.FAKE_LOG = fake.log; process.env.FAKE_PANE = fake.pane;
  let instance = new MachineService({ win: noWsl, stateDir: state, host: '127.0.0.1', port: listen, pasteSettleMs: 0 });
  try { await instance.listen(); } catch (error) { Object.assign(process.env, prior); throw error; }
  return { instance, state, fake, base: `http://127.0.0.1:${listen}`, async close() {
    // A test that fails mid-start ends with that start still running. Wait for it before PATH
    // drops the fake tmux, or it launches a real session in the user's own tmux server.
    while (instance.startingNames.size) await Promise.allSettled([...instance.startingNames.values()]);
    await new Promise(resolve => instance.server.close(resolve)); Object.assign(process.env, prior); } };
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
function git(args, options = {}) {
  const result = spawnSync('git', args, { encoding: 'utf8', ...options });
  if (!options.allowFailure) assert.equal(result.status, 0, result.stderr);
  return result;
}
async function project(root, branch = 'main') {
  const origin = path.join(root, 'origin.git'); const repo = path.join(root, 'project');
  git(['init', '--bare', `--initial-branch=${branch}`, origin]);
  git(['clone', origin, repo]);
  git(['-C', repo, 'config', 'user.name', 'Machine test']);
  git(['-C', repo, 'config', 'user.email', 'machine-test@example.test']);
  await write(path.join(repo, 'README.md'), 'base\n');
  git(['-C', repo, 'add', 'README.md']); git(['-C', repo, 'commit', '-m', 'base']); git(['-C', repo, 'push', '-u', 'origin', branch]);
  return repo;
}
async function startedWorktree(env, root, threadId) {
  const repo = await project(root);
  const session = await start(env, { thread_id: threadId, token: `${threadId}-token`, project_dir: repo, project: 'project', default_branch: 'main', serviceWorktree: true });
  return { repo, session, worktree: session.worktree };
}

test('project lead clone refreshes, contains local branches, and enforces its agent fence', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try {
    const repo = await project(root);
    git(['-C', repo, 'branch', 'wc/other']);
    const body = { role: 'lead', cli: 'codex', thread_id: 'abc', token: 'alpha', project_lead: true, prompt_role: 'project-lead', project_dir: repo, project: 'project', project_machine: 'local', codex_mode: 'unrestricted' };
    const started = await api(env, 'POST', '/v1/sessions', body, hubHeader);
    assert.equal(started.status, 201, JSON.stringify(started.body));
    assert.equal(started.body.project_lead_consultation, true);
    const listed = await api(env, 'GET', '/v1/sessions', undefined, hubHeader);
    assert.equal(listed.body.find(s => s.name === started.body.name).project_lead_consultation, true);
    delete env.instance.sessions[started.body.name].project_lead_consultation;
    const legacy = await api(env, 'GET', '/v1/sessions', undefined, hubHeader);
    assert.equal(Object.hasOwn(legacy.body.find(s => s.name === started.body.name), 'project_lead_consultation'), false);
    const clone = started.body.worktree;
    assert.equal(clone, path.join(env.state, 'worktrees', 'project', 'project-lead-abc'));
    assert.equal(git(['-C', clone, 'rev-parse', 'HEAD']).stdout.trim(), git(['-C', repo, 'rev-parse', 'origin/main']).stdout.trim());
    git(['-C', clone, 'rev-parse', '--verify', 'origin/wc/other']);
    assert.notEqual(git(['-C', clone, 'rev-parse', '--verify', 'upstream/wc/other'], { allowFailure: true }).status, 0);
    const prompt = await fs.readFile(path.join(env.state, 'prompts', `${started.body.name}.md`), 'utf8');
    assert.match(prompt, /# The project lead/); assert.match(prompt, /Your project: project on local/); assert.doesNotMatch(prompt, /--- realism.md ---|--- repo-law.md ---/);
    assert.match(await log(env), /dangerously-bypass/); assert.doesNotMatch(await log(env), /workspace-write/);
    await write(path.join(clone, 'README.md'), 'changed');
    await write(path.join(repo, 'README.md'), 'new'); git(['-C', repo, 'add', '.']); git(['-C', repo, 'commit', '-m', 'new']);
    const refresh = await api(env, 'POST', '/v1/project-lead/refresh', { thread_id: 'abc', project_dir: repo }, hubHeader);
    assert.equal(refresh.status, 200); assert.equal(await fs.readFile(path.join(clone, 'README.md'), 'utf8'), 'base\n');
    for (const route of ['git', 'screen', 'win', 'assistant']) assert.equal((await api(env, 'POST', `/v1/agent/${route}`, {}, { 'x-wheelchair-session-token': 'alpha' })).status, 403);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'file', title: 'x', path: path.join(repo, 'README.md') }, { 'x-wheelchair-session-token': 'alpha' })).status, 403);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'file', title: 'x', path: path.join(clone, 'README.md') }, { 'x-wheelchair-session-token': 'alpha' })).status, 202);
    assert.equal((await api(env, 'POST', '/v1/agent/hooks', {}, { 'x-wheelchair-session-token': 'alpha' })).status, 202);
    await write(path.join(clone, 'test.png'), 'image'); await write(path.join(repo, 'test.png'), 'image');
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'image', title: 'x', path: path.join(repo, 'test.png') }, { 'x-wheelchair-session-token': 'alpha' })).status, 403);
    assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'image', title: 'x', path: path.join(clone, 'test.png') }, { 'x-wheelchair-session-token': 'alpha' })).status, 202);
  } finally { await env.close(); }
});

// Deterministic startup fixture: this checks copies and prompt contract, not model behavior.
test('new project lead conversation gets a fresh read-only copy and memory lookup prompt', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try {
    const repo = await localRepo(root, 'main');
    const first = await api(env, 'POST', '/v1/sessions', leadBody(repo, 'old'), hubHeader);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const second = await api(env, 'POST', '/v1/sessions', leadBody(repo, 'new'), hubHeader);
    assert.equal(second.status, 201, JSON.stringify(second.body));
    assert.notEqual(first.body.worktree, second.body.worktree);
    assert.equal(first.body.worktree, path.join(env.state, 'worktrees', 'project', 'project-lead-old'));
    assert.equal(second.body.worktree, path.join(env.state, 'worktrees', 'project', 'project-lead-new'));
    assert.equal(await fs.readFile(path.join(first.body.worktree, 'file'), 'utf8'), 'first');
    assert.equal(await fs.readFile(path.join(second.body.worktree, 'file'), 'utf8'), 'first');
    const prompt = await fs.readFile(path.join(env.state, 'prompts', `${second.body.name}.md`), 'utf8');
    assert.match(prompt, /read-only copy of the project/);
    assert.match(prompt, /Your conversation ID is new\./);
    assert.match(prompt, /Before answering every substantive project question or carrying out substantive project work,\s+call `memory`/);
  } finally { await env.close(); }
});

test('refresh selects local defaults and current branch, and rejects an unborn repository', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try {
    for (const branch of ['main', 'master', 'topic']) {
      const repo = path.join(root, branch); await fs.mkdir(repo);
      git(['init', `--initial-branch=${branch}`, repo]); git(['-C', repo, 'config', 'user.name', 'Test']); git(['-C', repo, 'config', 'user.email', 'test@example.test']);
      await write(path.join(repo, 'file'), branch); git(['-C', repo, 'add', '.']); git(['-C', repo, 'commit', '-m', 'initial']);
      const result = await env.instance.projectLead().run(repo, branch, true);
      assert.equal(result.commit, git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim());
      await write(path.join(repo, 'file'), 'new'); git(['-C', repo, 'add', '.']); git(['-C', repo, 'commit', '-m', 'next']);
      const refreshed = await env.instance.projectLead().run(repo, branch, true);
      assert.equal(refreshed.commit, git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim());
    }
    const empty = path.join(root, 'empty'); git(['init', '--initial-branch=main', empty]);
    await assert.rejects(env.instance.projectLead().run(empty, 'empty', true), /this project has no branch to read/);
    await assert.rejects(env.instance.projectLead().run(empty, 'missing', false), { status: 404 });
  } finally { await env.close(); }
});

test('refresh keeps the fetched upstream tip during an origin outage', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try {
    const repo = await project(root); const upstream = git(['-C', repo, 'rev-parse', 'origin/main']).stdout.trim();
    await write(path.join(repo, 'README.md'), 'local'); git(['-C', repo, 'add', '.']); git(['-C', repo, 'commit', '-m', 'local']);
    git(['-C', repo, 'remote', 'set-url', 'origin', path.join(root, 'missing')]);
    const result = await env.instance.projectLead().run(repo, 'outage', true);
    assert.equal(result.commit, upstream);
    assert.equal(git(['-C', result.worktree, 'rev-parse', 'origin/main']).stdout.trim(), git(['-C', repo, 'rev-parse', 'main']).stdout.trim());
  } finally { await env.close(); }
});

async function localRepo(root, branch) {
  const repo = path.join(root, 'project'); git(['init', `--initial-branch=${branch}`, repo]);
  git(['-C', repo, 'config', 'user.name', 'Test']); git(['-C', repo, 'config', 'user.email', 'test@example.test']);
  await write(path.join(repo, 'file'), 'first'); git(['-C', repo, 'add', '.']); git(['-C', repo, 'commit', '-m', 'first']);
  return repo;
}
async function commitFile(repo, content) {
  await write(path.join(repo, 'file'), content); git(['-C', repo, 'add', '.']); git(['-C', repo, 'commit', '-m', content]);
  return git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim();
}
function leadBody(repo, id = 'abc') { return { role: 'lead', cli: 'claude', thread_id: id, token: `${id}-token`, project_lead: true, prompt_role: 'project-lead', project_dir: repo, project: 'project', project_machine: 'local' }; }

for (const branch of ['main', 'master', 'topic']) test(`default tip falls back to ${branch}`, async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try { const repo = await localRepo(root, branch); const tip = await commitFile(repo, 'second'); if (branch !== 'topic') { git(['-C', repo, 'checkout', '-b', 'other']); await commitFile(repo, 'other'); } const clone = await env.instance.projectLead().run(repo, branch, true); assert.equal(clone.commit, tip); }
  finally { await env.close(); }
});

test('upstream default wins over a different local default', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try { const repo = await project(root); const old = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim(); await write(path.join(repo, 'README.md'), 'remote'); git(['-C', repo, 'commit', '-am', 'remote']); git(['-C', repo, 'push']); const remote = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim(); git(['-C', repo, 'reset', '--hard', old]); const result = await env.instance.projectLead().run(repo, 'tip', true); assert.equal(result.commit, remote); assert.notEqual(result.commit, old); }
  finally { await env.close(); }
});

test('origin HEAD chooses trunk over local main', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try { const repo = await project(root, 'trunk'); git(['-C', repo, 'branch', 'main']); await write(path.join(repo, 'README.md'), 'trunk'); git(['-C', repo, 'commit', '-am', 'trunk']); git(['-C', repo, 'push']); git(['-C', repo, 'remote', 'set-head', 'origin', 'trunk']); const result = await env.instance.projectLead().run(repo, 'trunk', true); assert.equal(result.commit, git(['-C', repo, 'rev-parse', 'trunk']).stdout.trim()); assert.notEqual(result.commit, git(['-C', repo, 'rev-parse', 'main']).stdout.trim()); }
  finally { await env.close(); }
});

test('start reuses and cleans clone and blocks pushing', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try { const repo = await localRepo(root, 'main'); const first = await api(env, 'POST', '/v1/sessions', leadBody(repo, 'one'), hubHeader); assert.equal(first.status, 201, JSON.stringify(first.body)); const clone = first.body.worktree; git(['-C', repo, 'branch', 'wc/unpushed']); await write(path.join(clone, 'file'), 'dirty'); await write(path.join(clone, '.git', 'info', 'exclude'), '.ignored\n'); await write(path.join(clone, '.ignored'), 'dirty'); const tip = await commitFile(repo, 'second'); git(['-C', clone, 'remote', 'set-url', '--push', 'origin', repo]);
    const second = await api(env, 'POST', '/v1/sessions', { ...leadBody(repo, 'one'), name: 'wc-one-lead-2', token: 'second-token' }, hubHeader); assert.equal(second.status, 201, JSON.stringify(second.body)); assert.equal(second.body.worktree, clone); assert.equal(git(['-C', clone, 'rev-parse', 'HEAD']).stdout.trim(), tip); assert.equal(await fs.readFile(path.join(clone, 'file'), 'utf8'), 'second'); await assert.rejects(fs.stat(path.join(clone, '.ignored'))); assert.equal(git(['-C', clone, 'rev-parse', 'origin/wc/unpushed']).stdout.trim(), git(['-C', repo, 'rev-parse', 'wc/unpushed']).stdout.trim()); assert.notEqual(git(['-C', clone, 'push', 'origin', 'HEAD:refs/heads/test'], { allowFailure: true }).status, 0);
  } finally { await env.close(); }
});

test('start survives unreachable origin and missing remote default', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try { const repo = await localRepo(root, 'main'); git(['-C', repo, 'remote', 'add', 'origin', path.join(root, 'missing')]); const tip = git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim(); const result = await api(env, 'POST', '/v1/sessions', leadBody(repo), hubHeader); assert.equal(result.status, 201, JSON.stringify(result.body)); assert.equal(git(['-C', result.body.worktree, 'rev-parse', 'HEAD']).stdout.trim(), tip); }
  finally { await env.close(); }
});

test('start rejects unborn project and forbidden fields and root path', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try { const repo = path.join(root, 'empty'); git(['init', '--initial-branch=main', repo]); const empty = await api(env, 'POST', '/v1/sessions', leadBody(repo), hubHeader); assert.match(empty.body.error, /this project has no branch to read/);
    for (const key of ['assistant', 'from_remote_branch', 'default_branch']) { const result = await api(env, 'POST', '/v1/sessions', { ...leadBody(repo), [key]: true }, hubHeader); assert.equal(result.status, 400); assert.equal(result.body.error, 'invalid start body'); }
    const invalid = await api(env, 'POST', '/v1/sessions', leadBody('/tmp/..'), hubHeader); assert.equal(invalid.body.error, 'invalid project'); const refresh = await api(env, 'POST', '/v1/project-lead/refresh', { thread_id: 'abc', project_dir: '/tmp/..' }, hubHeader); assert.equal(refresh.body.error, 'invalid project');
  } finally { await env.close(); }
});

test('project lead relay and agent fence use the authenticated session', async () => {
  const root = await temp(); const hub = await hubServer(); const env = await service(root, { realGit: true, config: { hub_url: hub.url } });
  try { const repo = await localRepo(root, 'main'); const result = await api(env, 'POST', '/v1/sessions', leadBody(repo), hubHeader); assert.equal(result.status, 201); const headers = { 'x-wheelchair-session-token': 'abc-token' }; const relay = await api(env, 'POST', '/v1/agent/project-lead', { action: 'threads', calling_session: 'forged' }, headers); assert.equal(relay.status, 200); const call = hub.calls.find(c => c.path === '/api/machine/project-lead'); assert.equal(JSON.parse(call.body).calling_session, result.body.name);
    const agent = env.instance.sessions[result.body.name];
    agent.status = 'ready'; agent.turn_active = true; agent.session_instance = 'instance'; agent.pane_generation = 1;
    env.instance.legacySubmitPane = () => ({ target: 'pane', server: 'server' });
    const binding = { session_instance: 'instance', pane_generation: 1 };
    agent.lead_input = { enrolled: true, active_turn_id: 'turn', receipts: { submit: { id: 'submit', disposition: 'accepted', turn_state: 'active', turn_id: 'turn', ...binding } } };
    const correction = async () => { await api(env, 'POST', '/v1/agent/project-lead', { action: 'memory-correct', _memory_turn: { submit_id: 'forged' } }, headers); return JSON.parse(hub.calls.at(-1).body)._memory_turn; };
    assert.equal((await correction()).submit_id, 'submit');
    agent.lead_input.active_turn_id = 'later'; assert.equal(await correction(), undefined);
    agent.lead_input.enrolled = false;
    agent.memory_active_submit = { submit_id: 'legacy', turn_end_seq: 0, forwarded_turn_end_seq: 0, ...binding, physical: { target: 'pane', server: 'server' }, takeover: 'null' };
    const legacyProof = await correction();
    assert.equal(legacyProof.submit_id, 'legacy');
    const { correctionProof } = require('../../viewer/app/project-memory-proof.js');
    const lead = { name: agent.name, status: 'ready', live: true, turn_ended: false, ...binding, legacy_completion_hold: { submit_id: 'legacy', pane_generation: 1, prior_seq: 0 } };
    const thread = { sent: [{ to: agent.name, source: 'user', text: 'Correction: blue', queue_id: 'queue', submit_id: 'legacy' }] };
    assert.equal((await correctionProof({}, thread, lead, 'blue', legacyProof)).submit_id, 'legacy');
    await assert.rejects(correctionProof({}, thread, { ...lead, turn_ended: true }, 'blue', legacyProof));
    await assert.rejects(correctionProof({}, thread, { ...lead, legacy_completion_hold: { ...lead.legacy_completion_hold, submit_id: 'other' } }, 'blue', legacyProof));
    env.instance.acceptedSubmits = new Map([[agent.name, new Map([['legacy', { turnEndSeq: 0 }]])]]);
    assert.equal((await env.instance.submit(agent.name, 'retry', { submitId: 'legacy' })).duplicate, true);
    assert.equal((await correction()).submit_id, 'legacy');
    await assert.rejects(env.instance.submit(agent.name, 'invalid', { restartContext: true }));
    assert.equal((await correction()).submit_id, 'legacy');
    agent.turn_end_seq = 1; assert.equal(await correction(), undefined);
    agent.turn_end_seq = 0; agent.typing_takeover = { stamp: 'manual' }; assert.equal(await correction(), undefined);
    delete agent.typing_takeover; agent.memory_active_submit.physical.target = 'old-pane'; assert.equal(await correction(), undefined);
    const reply = await api(env, 'POST', '/v1/agent/project-lead', { action: 'consult-reply', request_id: 'request', text: 'private', calling_session: 'forged' }, headers);
    assert.equal(reply.status, 200);
    assert.equal(JSON.parse(hub.calls.at(-1).body).calling_session, result.body.name);
    assert.equal((await api(env, 'POST', '/v1/agent/project-lead', { action: 'consult-reply' }, { 'x-wheelchair-session-token': 'wrong' })).status, 401);
    for (const [route, body] of [['whatever', {}], ['cards', { kind: 'progress' }]]) assert.equal((await api(env, 'POST', `/v1/agent/${route}`, body, headers)).status, 403);
    await fs.symlink(path.join(repo, 'file'), path.join(result.body.worktree, 'outside')); assert.equal((await api(env, 'POST', '/v1/agent/cards', { kind: 'file', path: path.join(result.body.worktree, 'outside'), title: 'outside' }, headers)).status, 403);
  } finally { await env.close(); await hub.close(); }
});

test('project lead records unrestricted Codex mode', async () => {
  const root = await temp(); const env = await service(root, { realGit: true, pane: readyCodex });
  try { const repo = await localRepo(root, 'main'); const result = await api(env, 'POST', '/v1/sessions', { ...leadBody(repo), cli: 'codex', codex_mode: 'unrestricted' }, hubHeader); assert.equal(result.status, 201, JSON.stringify(result.body)); assert.equal(env.instance.sessions[result.body.name].codex_mode, 'unrestricted'); }
  finally { await env.close(); }
});

test('account switch relaunches in the clone without project tools', async () => {
  const root = await temp(); const previous = { HOME: process.env.HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, FAKE_SESSIONS: process.env.FAKE_SESSIONS }; process.env.HOME = root; process.env.CLAUDE_CONFIG_DIR = path.join(root, '.claude');
  const env = await service(root, { realGit: true });
  try { const repo = await localRepo(root, 'main'); await write(path.join(repo, '.mcp.json'), JSON.stringify({ mcpServers: { fixture: { command: 'fixture-server' } } })); git(['-C', repo, 'add', '.mcp.json']); git(['-C', repo, 'commit', '-m', 'tools']); const started = await api(env, 'POST', '/v1/sessions', leadBody(repo), hubHeader); assert.equal(started.status, 201); const session = env.instance.sessions[started.body.name]; process.env.FAKE_SESSIONS = session.name;
    const source = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects/key', `${session.cli_session_id}.jsonl`); await write(source, '{"type":"fixture"}\n'); await env.instance.copyTranscript(session, source); session.source_transcript = source;
    const result = await api(env, 'POST', `/v1/sessions/${session.name}/switch`, { switch_id: 'one', account: { id: 'other', dir: '~/.wheelchair/accounts/other' }, model: null, project_lead: true, project: 'project', project_dir: repo }, hubHeader); assert.equal(result.status, 202);
    const deadline = Date.now() + 5000; while (!session.active_switch && session.switches.one.state !== 'failed' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10)); assert.equal(session.active_switch, 'one'); const respawn = (await log(env)).split('\n').find(line => line.startsWith('tmux respawn-pane')); assert.ok((await log(env)).includes(`-c ${session.worktree}`)); assert.equal(session.worktree, started.body.worktree); assert.doesNotMatch(respawn, /fixture-server/); const settings = JSON.parse(await fs.readFile(path.join(env.state, 'settings', `${session.name}.json`), 'utf8')); assert.notEqual(settings.enableAllProjectMcpServers, true);
  } finally { await env.close(); for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
});

test('account switch accepts normalized project_dir when session recorded a trailing slash', async () => {
  const root = await temp(); const previous = { HOME: process.env.HOME, CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, FAKE_SESSIONS: process.env.FAKE_SESSIONS }; process.env.HOME = root; process.env.CLAUDE_CONFIG_DIR = path.join(root, '.claude');
  const env = await service(root, { realGit: true });
  try {
    const repo = await localRepo(root, 'main');
    const started = await api(env, 'POST', '/v1/sessions', leadBody(repo), hubHeader);
    assert.equal(started.status, 201);
    const session = env.instance.sessions[started.body.name];
    session.project_dir = `${repo}/`;
    process.env.FAKE_SESSIONS = session.name;
    const source = path.join(process.env.CLAUDE_CONFIG_DIR, 'projects/key', `${session.cli_session_id}.jsonl`);
    await write(source, '{"type":"fixture"}\n');
    await env.instance.copyTranscript(session, source);
    session.source_transcript = source;
    const result = await api(env, 'POST', `/v1/sessions/${session.name}/switch`, { switch_id: 'trail', account: { id: 'other', dir: '~/.wheelchair/accounts/other' }, model: null, project_lead: true, project: 'project', project_dir: repo }, hubHeader);
    assert.equal(result.status, 202, JSON.stringify(result.body));
  } finally { await env.close(); for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value; }
});

test('remote lacking the default branch uses the local default', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try { const repo = await localRepo(root, 'main'); const remote = path.join(root, 'empty.git'); git(['init', '--bare', remote]); git(['-C', repo, 'remote', 'add', 'origin', remote]); const tip = await commitFile(repo, 'new local'); const result = await env.instance.projectLead().run(repo, 'missing-default', true); assert.equal(result.commit, tip); }
  finally { await env.close(); }
});

test('Claude project lead excludes project settings and MCP discovery', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try {
    const repo = await localRepo(root, 'main');
    await write(path.join(repo, '.mcp.json'), '{"mcpServers":{"fixture":{"command":"fixture-server"}}}');
    await write(path.join(repo, '.claude/settings.json'), '{"permissions":{"allow":["Bash"]}}');
    git(['-C', repo, 'add', '.']); git(['-C', repo, 'commit', '-m', 'project tools']);
    const result = await api(env, 'POST', '/v1/sessions', leadBody(repo), hubHeader);
    assert.equal(result.status, 201, JSON.stringify(result.body));
    await assert.rejects(fs.access(path.join(result.body.worktree, '.mcp.json'))); await assert.rejects(fs.access(path.join(result.body.worktree, '.claude/settings.json')));
    const adapter = require('../../connectors/claude/machine');
    const context = { stateDir: env.state, promptPath: '/prompt', mcp: null, tools: false };
    const session = env.instance.sessions[result.body.name];
    const lead = adapter.command({ role: 'lead' }, session, result.body.worktree, context).argv;
    const ordinary = adapter.command({ role: 'lead' }, { ...session, project_lead: false }, result.body.worktree, context).argv;
    assert.deepEqual(lead.slice(lead.indexOf('--setting-sources'), lead.indexOf('--setting-sources') + 2), ['--setting-sources', 'user']);
    assert.ok(lead.includes('--strict-mcp-config')); assert.ok(!ordinary.includes('--setting-sources')); assert.ok(!ordinary.includes('--strict-mcp-config'));
  } finally { await env.close(); }
});

test('Codex project lead disables project config by marking the clone untrusted', () => {
  const adapter = require('../../connectors/codex/machine');
  const context = { tools: false }; const session = { name: 'test', codex_mode: 'sandboxed' };
  const lead = adapter.command({ role: 'lead' }, { ...session, project_lead: true }, '/clone', context).argv;
  const ordinary = adapter.command({ role: 'lead' }, session, '/clone', context).argv;
  assert.ok(lead.includes('projects={"/clone"={trust_level="untrusted"}}'));
  assert.ok(ordinary.includes('projects={"/clone"={trust_level="trusted"}}'));
});

test('Pi project lead ignores project inputs', () => {
  const adapter = require('../../connectors/pi/machine');
  const context = { stateDir: '/tmp', promptPath: '/prompt', tools: false }; const session = { name: 'test', cli_session_id: 'id' };
  const lead = adapter.command({ role: 'lead' }, { ...session, project_lead: true }, '/clone', context).argv;
  const ordinary = adapter.command({ role: 'lead' }, session, '/clone', context).argv;
  assert.ok(lead.includes('--no-approve')); assert.ok(!lead.includes('--approve'));
  assert.ok(ordinary.includes('--approve')); assert.ok(!ordinary.includes('--no-approve'));
});


test('refresh applies exclusions to an older clone and keeps committed config readable through git', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try {
    const repo = await localRepo(root, 'main');
    const excluded = ['.kimi-code/mcp.json', '.kimi-code/local.toml', '.agents/mcp_config.json', '.mcp.json', '.claude/settings.json', '.codex/config.toml', '.pi/settings.json'];
    for (const file of excluded) await write(path.join(repo, file), `content ${file}`);
    git(['-C', repo, 'add', '.']); git(['-C', repo, 'commit', '-m', 'config']);
    const clone = env.instance.projectLead().folder(repo, 'old');
    await fs.mkdir(path.dirname(clone), { recursive: true }); git(['clone', repo, clone]);
    assert.notEqual(git(['-C', clone, 'config', '--bool', 'core.sparseCheckout'], { allowFailure: true }).status, 0);
    const result = await env.instance.projectLead().run(repo, 'old', false);
    assert.equal(result.commit, git(['-C', repo, 'rev-parse', 'HEAD']).stdout.trim());
    for (const file of excluded) await assert.rejects(fs.access(path.join(clone, file)));
    assert.equal(git(['-C', clone, 'show', 'HEAD:.mcp.json']).stdout, 'content .mcp.json');
    assert.equal(await fs.readFile(path.join(clone, 'file'), 'utf8'), 'first');
  } finally { await env.close(); }
});

test('refresh keeps all ordinary files when there are no excluded paths', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try {
    const repo = await localRepo(root, 'main'); await write(path.join(repo, 'nested/file'), 'nested');
    await write(path.join(repo, '.ordinary'), 'hidden'); git(['-C', repo, 'add', '.']); git(['-C', repo, 'commit', '-m', 'ordinary']);
    const result = await env.instance.projectLead().run(repo, 'plain', true);
    for (const [file, content] of [['file', 'first'], ['nested/file', 'nested'], ['.ordinary', 'hidden']]) assert.equal(await fs.readFile(path.join(result.worktree, file), 'utf8'), content);
  } finally { await env.close(); }
});

test('refresh removes modified and untracked excluded paths before detached checkout', async () => {
  const root = await temp(); const env = await service(root, { realGit: true });
  try {
    const repo = await localRepo(root, 'main');
    await write(path.join(repo, '.claude/settings.json'), 'committed'); await write(path.join(repo, '.mcp.json'), 'committed');
    git(['-C', repo, 'add', '.']); git(['-C', repo, 'commit', '-m', 'config']);
    const clone = env.instance.projectLead().folder(repo, 'dirty');
    await fs.mkdir(path.dirname(clone), { recursive: true }); git(['clone', repo, clone]);
    await write(path.join(clone, '.claude/settings.json'), 'modified'); await fs.rm(path.join(clone, '.mcp.json'));
    git(['-C', clone, 'rm', '--cached', '.mcp.json']); await write(path.join(clone, '.mcp.json'), 'untracked');
    const tip = await commitFile(repo, 'next');
    const result = await env.instance.projectLead().run(repo, 'dirty', false);
    assert.equal(result.commit, tip); assert.equal(git(['-C', clone, 'rev-parse', 'HEAD']).stdout.trim(), tip);
    for (const file of ['.claude/settings.json', '.mcp.json']) await assert.rejects(fs.access(path.join(clone, file)));
  } finally { await env.close(); }
});

test('follow_update_protocol: 2 is advertised on status and pinned on project-lead start while hiding private fields', async () => {
  const root = await temp();
  const env = await service(root, { realGit: true, pane: readyClaude });
  try {
    const statusRes = await api(env, 'GET', '/v1/status', undefined, hubHeader);
    assert.equal(statusRes.status, 200);
    assert.equal(statusRes.body.follow_update_protocol, 2);

    const repo = await localRepo(root, 'main');
    const started = await api(env, 'POST', '/v1/sessions', {
      ...leadBody(repo, 'pl-proto'),
      restart_attempt: 'pl-attempt-1',
    }, hubHeader);
    assert.equal(started.status, 201, JSON.stringify(started.body));
    assert.equal(started.body.follow_update_protocol, 2);
    assert.equal(started.body.follow_updates, undefined);

    const sessionsRes = await api(env, 'GET', '/v1/sessions', undefined, hubHeader);
    const listed = sessionsRes.body.find(s => s.name === started.body.name);
    assert.equal(listed.follow_update_protocol, 2);
    assert.equal(listed.follow_updates, undefined);
    assert.equal(listed.lead_input, undefined);

    // Prior live session without follow_update_protocol: 1 remains incompatible.
    env.instance.sessions['wc-pl-legacy'] = {
      name: 'wc-pl-legacy',
      thread_id: 'pl-legacy',
      role: 'lead',
      project_lead: true,
      cli: 'pi',
      status: 'ready',
      session_instance: 'legacy-inst',
      pane_generation: 1,
      account: 'default-pi',
      follow_updates: { secret_id: { text: 'private' } },
    };
    const listedLegacy = (await api(env, 'GET', '/v1/sessions', undefined, hubHeader)).body.find(s => s.name === 'wc-pl-legacy');
    assert.equal(listedLegacy.follow_update_protocol, undefined);
    assert.equal(listedLegacy.follow_updates, undefined);

    const incompat = await api(env, 'POST', '/v1/sessions/wc-pl-legacy/submit', {
      submit_id: 'fu-old',
      text: '[wc:follow-update fu-old]\nUpdate',
      follow_update: true,
      session_instance: 'legacy-inst',
      pane_generation: 1,
      account: 'default-pi',
    }, hubHeader);
    assert.equal(incompat.status, 409);
  } finally { await env.close(); }
});

test('Pi legacy follow_update requires transcript receipt, enforces authority fence without spooling, and reopens after exact turn end', async () => {
  const root = await temp();
  const hub = await hubServer(200, { answer: { ok: true } });
  const piIdlePane = [
    '────────────────────────────────────────',
    '',
    '────────────────────────────────────────',
    '/tmp/repo',
    '0%/200k • openrouter/auto',
    'escape interrupt   ctrl+c/ctrl+d clear/exit',
  ].join('\n');
  const env = await service(root, { config: { hub_url: hub.url }, pane: piIdlePane });
  env.instance.pasteSettleMs = 0;
  env.instance.submitVerifyTimeoutMs = 20;
  env.instance.submitVerifyPollMs = 5;
  env.instance.typing = { assertUnattended() {}, hasTakenOver() { return false; }, isActive() { return false; } };
  try {
    const accountDir = path.join(root, 'pi-acct');
    const transcript = path.join(accountDir, 'sessions', 'run_pi-cli-1.jsonl');
    await write(transcript, [
      JSON.stringify({ type: 'session', id: 'pi-cli-1' }),
      JSON.stringify({ type: 'message', id: 'u0', message: { role: 'user', content: [{ type: 'text', text: 'Earlier question' }] } }),
      JSON.stringify({ type: 'message', id: 'a0', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'Earlier answer' }] } }),
    ].join('\n') + '\n');
    const session = {
      name: 'wc-pl-pi',
      thread_id: 'pl-pi',
      role: 'lead',
      project_lead: true,
      follow_update_protocol: 1,
      cli: 'pi',
      cli_session_id: 'pi-cli-1',
      account: 'default-pi',
      account_dir: accountDir,
      source_transcript: transcript,
      status: 'ready',
      session_instance: 'pi-inst-1',
      pane_generation: 1,
      turn_end_seq: 0,
      forwarded_turn_end_seq: 0,
      token: 'pi-agent-token',
    };
    env.instance.sessions['wc-pl-pi'] = session;
    env.instance.liveTmux = () => new Set(['wc-pl-pi']);
    const origTmux = env.instance.tmux.bind(env.instance);
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'display-message') return { ok: true, status: 0, stdout: 'wc-pl-pi\t1234\t@1\t%1\t0\n', stderr: '' };
      if (args[0] === 'send-keys' && args.includes('Enter')) {
        require('node:fs').writeFileSync(env.fake.pane, 'Working — thinking\nescape interrupt   ctrl+c/ctrl+d clear/exit\n');
      }
      if (args[0] === 'kill-session') {
        env.instance.liveTmux = () => new Set();
        return { ok: true, status: 0, stdout: '', stderr: '' };
      }
      return origTmux(args, opts);
    };

    // Unknown/missing submit_id is uncertain via ?follow_update=1, and submit-status route is gone.
    const missing = await api(env, 'GET', '/v1/sessions/wc-pl-pi/submit/fu-missing?follow_update=1', undefined, hubHeader);
    assert.equal(missing.status, 200);
    assert.deepEqual(missing.body.follow_update, { state: 'uncertain', turn_ended: false });
    const removedRoute = await api(env, 'GET', '/v1/sessions/wc-pl-pi/submit-status?submit_id=fu-missing', undefined, hubHeader);
    assert.equal(removedRoute.status, 404);

    const submitId = 'fu-pi-1';
    const text = `[wc:follow-update ${submitId}]\nThread t1 needs an answer.`;
    const postRes = await api(env, 'POST', '/v1/sessions/wc-pl-pi/submit', {
      submit_id: submitId,
      text,
      follow_update: true,
      session_instance: 'pi-inst-1',
      pane_generation: 1,
      account: 'default-pi',
    }, hubHeader);
    assert.equal(postRes.status, 200);
    assert.equal(postRes.body.id, submitId);
    assert.equal(postRes.body.submission.id, submitId);
    assert.equal(postRes.body.session_instance, 'pi-inst-1');
    assert.equal(postRes.body.pane_generation, 1);
    assert.equal(postRes.body.account, 'default-pi');
    // Without transcript evidence, even after paste+Enter, state is uncertain (not consumed).
    assert.deepEqual(postRes.body.follow_update, { state: 'uncertain', turn_ended: false });

    // An unrelated turn-ended hook without transcript proof does NOT mark it consumed or reopen the fence!
    const hookBeforeProof = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      turn_id: 1,
      entry_id: 'a0',
    }, { 'x-wheelchair-session-token': 'pi-agent-token' });
    assert.equal(hookBeforeProof.status, 202);
    const stillUncertain = await api(env, 'GET', `/v1/sessions/wc-pl-pi/submit/${submitId}`, undefined, hubHeader);
    assert.equal(stillUncertain.status, 200);
    assert.equal(stillUncertain.body.id, submitId);
    assert.equal(stillUncertain.body.submission.id, submitId);
    assert.deepEqual(stillUncertain.body.follow_update, { state: 'uncertain', turn_ended: false });

    // While fenced (uncertain), card relays are denied (403) and NOT spooled.
    const blockedCard = await api(env, 'POST', '/v1/agent/cards', {
      kind: 'needs',
      text: 'Blocked card during uncertain update',
    }, { 'x-wheelchair-session-token': 'pi-agent-token' });
    assert.equal(blockedCard.status, 403);
    const cardSpool = await fs.readdir(path.join(env.state, 'spool', 'cards')).catch(() => []);
    assert.equal(cardSpool.length, 0);

    // State-changing project-lead actions are denied (403); read-only actions are allowlisted.
    for (const action of ['message', 'press', 'start', 'board-move', 'follow', 'unfollow', 'schedule-create', 'schedule-change', 'schedule-cancel', 'schedule-quiet']) {
      const denied = await api(env, 'POST', '/v1/agent/project-lead', { action, thread: 't1' }, { 'x-wheelchair-session-token': 'pi-agent-token' });
      assert.equal(denied.status, 403, `expected 403 for ${action}`);
    }
    for (const action of ['threads', 'thread', 'board', 'follows', 'follow-history', 'schedules']) {
      const allowed = await api(env, 'POST', '/v1/agent/project-lead', { action }, { 'x-wheelchair-session-token': 'pi-agent-token' });
      assert.equal(allowed.status, 200, `expected 200 for ${action}`);
    }

    // Ordinary user submit is also blocked while follow_update is uncertain.
    const userBlocked = await api(env, 'POST', '/v1/sessions/wc-pl-pi/submit', {
      submit_id: 'usr-1',
      text: 'Normal user message',
    }, hubHeader);
    assert.equal(userBlocked.status, 409);

    // Now write exact Pi user input (turn #2) to the bound transcript after the attempt baseline.
    await fs.appendFile(transcript, JSON.stringify({
      type: 'message',
      id: 'u1',
      message: { role: 'user', content: [{ type: 'text', text }] },
    }) + '\n');

    const consumedRes = await api(env, 'GET', `/v1/sessions/wc-pl-pi/submit/${submitId}`, undefined, hubHeader);
    assert.equal(consumedRes.status, 200);
    assert.equal(consumedRes.body.id, submitId);
    assert.equal(consumedRes.body.submission.id, submitId);
    assert.equal(consumedRes.body.session_instance, 'pi-inst-1');
    assert.equal(consumedRes.body.pane_generation, 1);
    assert.equal(consumedRes.body.account, 'default-pi');
    assert.deepEqual(consumedRes.body.follow_update, { state: 'consumed', turn_ended: false });

    // An unrelated delayed turn_end_seq increment (turn 1 / a0) after actual update input entered must NOT close it!
    const unrelatedEnd = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      turn_id: 1,
      entry_id: 'a0',
    }, { 'x-wheelchair-session-token': 'pi-agent-token' });
    assert.equal(unrelatedEnd.status, 202);
    const stillActive = await api(env, 'GET', `/v1/sessions/wc-pl-pi/submit/${submitId}`, undefined, hubHeader);
    assert.equal(stillActive.status, 200);
    assert.deepEqual(stillActive.body.follow_update, { state: 'consumed', turn_ended: false });
    const cardStillBlocked = await api(env, 'POST', '/v1/agent/cards', {
      kind: 'needs',
      text: 'Still fenced after unrelated end',
    }, { 'x-wheelchair-session-token': 'pi-agent-token' });
    assert.equal(cardStillBlocked.status, 403);

    // Matching assistant reply + matching turn-ended closes it and reopens authority immediately.
    await fs.appendFile(transcript, JSON.stringify({
      type: 'message',
      id: 'a1',
      message: { role: 'assistant', content: [{ type: 'text', text: 'Noted update.' }] },
    }) + '\n');
    const turnEndRes = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      turn_id: 2,
      entry_id: 'a1',
    }, { 'x-wheelchair-session-token': 'pi-agent-token' });
    assert.equal(turnEndRes.status, 202);

    const endedRes = await api(env, 'GET', `/v1/sessions/wc-pl-pi/submit/${submitId}`, undefined, hubHeader);
    assert.equal(endedRes.status, 200);
    assert.deepEqual(endedRes.body.follow_update, { state: 'consumed', turn_ended: true });

    const recoveryRoute = '/v1/sessions/wc-pl-pi/follow-update-recovery';
    const recovery = {
      operation_id: 'resume-pi-1',
      thread_id: 'pl-pi',
      session_instance: 'pi-inst-1',
      pane_generation: 1,
      submit_id: submitId,
      protocol: 'legacy',
    };
    const staleStop = await api(env, 'DELETE', recoveryRoute, { ...recovery, pane_generation: 2 }, hubHeader);
    assert.equal(staleStop.status, 409);
    const settledStop = await api(env, 'DELETE', recoveryRoute, recovery, hubHeader);
    assert.equal(settledStop.status, 200);
    assert.equal(settledStop.body.state, 'settled');
    assert.equal(settledStop.body.outcome, 'consumed');
    assert.equal(env.instance.liveTmux().has(session.name), true);
    assert.equal(session.follow_update_recovery_stop, undefined);

    // Fence reopened immediately: cards and state-changing actions and user submits work again.
    // Also verify /v1/agent/project-lead attaches default operation_id UUID when omitted.
    const allowedAction = await api(env, 'POST', '/v1/agent/project-lead', { action: 'follow', thread: 't1' }, { 'x-wheelchair-session-token': 'pi-agent-token' });
    assert.equal(allowedAction.status, 200);
    const relayedFollow = JSON.parse(hub.calls.filter(c => c.path.endsWith('/project-lead')).at(-1).body);
    assert.equal(typeof relayedFollow.operation_id, 'string');
    assert.ok(relayedFollow.operation_id.length > 0);

    // Normal user message containing [wc:follow-update ...] text marker does NOT trigger follow-update fence
    // and preserves ordinary submit response shape without follow_update.
    const userWithMarker = await api(env, 'POST', '/v1/sessions/wc-pl-pi/submit', {
      submit_id: 'usr-marker',
      text: '[wc:follow-update fake]\nUser wrote this marker',
    }, hubHeader);
    assert.equal(userWithMarker.status, 200);
    assert.equal(Object.hasOwn(userWithMarker.body, 'follow_update'), false);
    const actionAfterUser = await api(env, 'POST', '/v1/agent/project-lead', { action: 'unfollow', thread: 't1', operation_id: 'explicit-op-id' }, { 'x-wheelchair-session-token': 'pi-agent-token' });
    assert.equal(actionAfterUser.status, 200);
    const relayedUnfollow = JSON.parse(hub.calls.filter(c => c.path.endsWith('/project-lead')).at(-1).body);
    assert.equal(relayedUnfollow.operation_id, 'explicit-op-id');
    const actionLegacyOp = await api(env, 'POST', '/v1/agent/project-lead', { action: 'follow', thread: 't1', operation: 'explicit-legacy-op' }, { 'x-wheelchair-session-token': 'pi-agent-token' });
    assert.equal(actionLegacyOp.status, 200);
    const relayedLegacyOp = JSON.parse(hub.calls.filter(c => c.path.endsWith('/project-lead')).at(-1).body);
    assert.equal(relayedLegacyOp.operation_id, 'explicit-legacy-op');
    assert.equal(relayedLegacyOp.operation, 'explicit-legacy-op');

    // Submit a second follow_update that stays uncertain on stop, then replace under same name and verify detached custody reconciliation.
    require('node:fs').writeFileSync(env.fake.pane, piIdlePane);
    session.turn_active = false;
    const submitId2 = 'fu-pi-custody';
    const text2 = `[wc:follow-update ${submitId2}]\nThread t2 blocked.`;
    const post2 = await api(env, 'POST', '/v1/sessions/wc-pl-pi/submit', {
      submit_id: submitId2,
      text: text2,
      follow_update: true,
      session_instance: 'pi-inst-1',
      pane_generation: 1,
      account: 'default-pi',
    }, hubHeader);
    assert.equal(post2.status, 200);
    assert.deepEqual(post2.body.follow_update, { state: 'uncertain', turn_ended: false });

    // Safe stop retains receipt + transcript custody in follow-update-custody.
    const stopBinding = { ...recovery, operation_id: 'resume-pi-2', submit_id: submitId2 };
    session.protected_submits = { ...session.protected_submits, 'unrelated-user-input': { state: 'running' } };
    const heldStop = await api(env, 'DELETE', recoveryRoute, stopBinding, hubHeader);
    assert.equal(heldStop.status, 409);
    assert.equal(session.follow_update_recovery_stop, undefined);
    delete session.protected_submits['unrelated-user-input'];
    const tmux = env.instance.tmux.bind(env.instance);
    env.instance.tmux = (args, ...rest) => args[0] === 'kill-session' ? null : tmux(args, ...rest);
    try {
      const pendingStop = await api(env, 'DELETE', recoveryRoute, stopBinding, hubHeader);
      assert.equal(pendingStop.status, 202);
      assert.equal(pendingStop.body.pending, true);
      assert.equal(pendingStop.body.operation_id, stopBinding.operation_id);
      assert.equal(pendingStop.body.session_instance, stopBinding.session_instance);
      assert.equal(env.instance.liveTmux().has(session.name), true);
    } finally {
      env.instance.tmux = tmux;
    }
    const stopRes = await api(env, 'DELETE', recoveryRoute, stopBinding, hubHeader);
    assert.equal(stopRes.status, 200);
    assert.equal(stopRes.body.state, 'stopped');
    assert.equal(stopRes.body.operation_id, stopBinding.operation_id);
    assert.equal(env.instance.liveTmux().has(session.name), false);
    const stopRetry = await api(env, 'DELETE', recoveryRoute, stopBinding, hubHeader);
    assert.deepEqual(stopRetry, stopRes);
    const afterStop1 = await api(env, 'GET', `/v1/sessions/wc-pl-pi/submit/${submitId}`, undefined, hubHeader);
    assert.equal(afterStop1.status, 200);
    assert.deepEqual(afterStop1.body.follow_update, { state: 'consumed', turn_ended: true });
    assert.equal(afterStop1.body.text, undefined);

    // Replace session record under the SAME name with a detached new instance and different transcript.
    const replacementTranscript = path.join(accountDir, 'sessions', 'run_pi-cli-2.jsonl');
    await write(replacementTranscript, JSON.stringify({ type: 'session', id: 'pi-cli-2' }) + '\n');
    env.instance.sessions['wc-pl-pi'] = {
      name: 'wc-pl-pi',
      thread_id: 'pl-pi',
      role: 'lead',
      project_lead: true,
      follow_update_protocol: 1,
      cli: 'pi',
      cli_session_id: 'pi-cli-2',
      account: 'default-pi',
      account_dir: accountDir,
      source_transcript: replacementTranscript,
      status: 'ready',
      session_instance: 'pi-inst-2',
      pane_generation: 1,
      turn_end_seq: 0,
      token: 'pi-agent-token-2',
    };

    // Unknown before late evidence -> remains uncertain.
    const detachedStillUncertain = await api(env, 'GET', `/v1/sessions/wc-pl-pi/submit/${submitId2}`, undefined, hubHeader);
    assert.equal(detachedStillUncertain.status, 200);
    assert.equal(detachedStillUncertain.body.session_instance, 'pi-inst-1');
    assert.deepEqual(detachedStillUncertain.body.follow_update, { state: 'uncertain', turn_ended: false });

    // Late transcript evidence lands in the OLD transcript -> detached custody reconciles it without leaking text or confusing with replacement!
    await fs.appendFile(transcript, [
      JSON.stringify({ type: 'message', id: 'u2', message: { role: 'user', content: [{ type: 'text', text: text2 }] } }),
      JSON.stringify({ type: 'message', id: 'a2', message: { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: 'Ack.' }] } }),
    ].join('\n') + '\n');
    const detachedReconciled = await api(env, 'GET', `/v1/sessions/wc-pl-pi/submit/${submitId2}`, undefined, hubHeader);
    assert.equal(detachedReconciled.status, 200);
    assert.equal(detachedReconciled.body.id, submitId2);
    assert.equal(detachedReconciled.body.session_instance, 'pi-inst-1');
    assert.deepEqual(detachedReconciled.body.follow_update, { state: 'consumed', turn_ended: true });
    assert.equal(detachedReconciled.body.text, undefined);
    const listedSessions = await api(env, 'GET', '/v1/sessions', undefined, hubHeader);
    assert.equal(JSON.stringify(listedSessions.body).includes(text2), false);
  } finally { await hub.close(); await env.close(); }
});

test('Pi legacy follow_update handles dropped input as no_effect and allows retry with same submit_id', async () => {
  const root = await temp();
  const piIdlePane = [
    '────────────────────────────────────────',
    '',
    '────────────────────────────────────────',
    '/tmp/repo',
    '0%/200k • openrouter/auto',
    'escape interrupt   ctrl+c/ctrl+d clear/exit',
  ].join('\n');
  const env = await service(root, { pane: piIdlePane });
  env.instance.pasteSettleMs = 0;
  env.instance.submitVerifyTimeoutMs = 20;
  env.instance.submitVerifyPollMs = 5;
  env.instance.typing = { assertUnattended() {}, hasTakenOver() { return false; }, isActive() { return false; } };
  try {
    const accountDir = path.join(root, 'pi-drop');
    const transcript = path.join(accountDir, 'sessions', 'run_pi-drop.jsonl');
    await write(transcript, JSON.stringify({ type: 'session', id: 'pi-drop' }) + '\n');
    env.instance.sessions['wc-pl-drop'] = {
      name: 'wc-pl-drop',
      thread_id: 'pl-drop',
      role: 'lead',
      project_lead: true,
      follow_update_protocol: 1,
      cli: 'pi',
      cli_session_id: 'pi-drop',
      account: 'default-pi',
      account_dir: accountDir,
      source_transcript: transcript,
      status: 'ready',
      session_instance: 'pi-drop-inst',
      pane_generation: 1,
      turn_end_seq: 0,
      token: 'pi-drop-token',
    };
    env.instance.liveTmux = () => new Set(['wc-pl-drop']);
    const origDropTmux = env.instance.tmux.bind(env.instance);
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'display-message') return { ok: true, status: 0, stdout: 'wc-pl-drop\t1235\t@1\t%1\t0\n', stderr: '' };
      return origDropTmux(args, opts);
    };
    // Pane stays idle & empty -> submitCheck returns 'dropped'.
    const submitId = 'fu-drop-1';
    const text = `[wc:follow-update ${submitId}]\nDropped update`;
    const first = await api(env, 'POST', '/v1/sessions/wc-pl-drop/submit', {
      submit_id: submitId,
      text,
      follow_update: true,
      session_instance: 'pi-drop-inst',
      pane_generation: 1,
      account: 'default-pi',
    }, hubHeader);
    assert.equal(first.status, 200);
    assert.equal(first.body.id, submitId);
    assert.equal(first.body.submission.id, submitId);
    assert.equal(first.body.session_instance, 'pi-drop-inst');
    assert.equal(first.body.pane_generation, 1);
    assert.equal(first.body.account, 'default-pi');
    assert.deepEqual(first.body.follow_update, { state: 'no_effect', turn_ended: false });

    // Fence is released; retry with same submit_id succeeds once transcript records input.
    const origTmux = env.instance.tmux.bind(env.instance);
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'send-keys' && args.includes('Enter')) {
        require('node:fs').appendFileSync(transcript, JSON.stringify({
          type: 'message', id: 'u2', message: { role: 'user', content: text },
        }) + '\n');
      }
      return origTmux(args, opts);
    };
    const retry = await api(env, 'POST', '/v1/sessions/wc-pl-drop/submit', {
      submit_id: submitId,
      text,
      follow_update: true,
      session_instance: 'pi-drop-inst',
      pane_generation: 1,
      account: 'default-pi',
    }, hubHeader);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.id, submitId);
    assert.equal(retry.body.submission.id, submitId);
    assert.equal(retry.body.session_instance, 'pi-drop-inst');
    assert.equal(retry.body.pane_generation, 1);
    assert.equal(retry.body.account, 'default-pi');
    assert.deepEqual(retry.body.follow_update, { state: 'consumed', turn_ended: false });
  } finally { await env.close(); }
});

test('Pi legacy follow_update releases claim on write failure, ignores historical protected_submits, and preserves holds', async () => {
  const root = await temp();
  const piIdlePane = [
    '────────────────────────────────────────',
    '',
    '────────────────────────────────────────',
    '/tmp/repo',
    '0%/200k • openrouter/auto',
    'escape interrupt   ctrl+c/ctrl+d clear/exit',
  ].join('\n');
  const env = await service(root, { pane: piIdlePane });
  env.instance.pasteSettleMs = 0;
  env.instance.submitVerifyTimeoutMs = 20;
  env.instance.submitVerifyPollMs = 5;
  let typingPaused = false;
  env.instance.typing = {
    assertUnattended() {
      if (typingPaused) throw Object.assign(new Error('typing active'), { status: 409, code: 'typing_paused' });
    },
    hasTakenOver() { return false; },
    isActive() { return typingPaused; },
  };
  try {
    const accountDir = path.join(root, 'pi-holds');
    const transcript = path.join(accountDir, 'sessions', 'run_pi-holds.jsonl');
    await write(transcript, JSON.stringify({ type: 'session', id: 'pi-holds' }) + '\n');
    const session = {
      name: 'wc-pl-holds',
      thread_id: 'pl-holds',
      role: 'lead',
      project_lead: true,
      follow_update_protocol: 1,
      cli: 'pi',
      cli_session_id: 'pi-holds',
      account: 'default-pi',
      account_dir: accountDir,
      source_transcript: transcript,
      status: 'ready',
      session_instance: 'pi-holds-inst',
      pane_generation: 2,
      turn_end_seq: 1,
      protected_submits: {
        'old-done': { id: 'old-done', state: 'done', pane_generation: 2 },
        'old-gen': { id: 'old-gen', state: 'running', pane_generation: 1 },
        'old-orphan': { id: 'old-orphan', state: 'running', pane_generation: 2 },
      },
      accepted_submits: {
        'old-done': { id: 'old-done', state: 'done', accepted: true, turnEndSeq: 0 },
      },
    };
    env.instance.sessions['wc-pl-holds'] = session;
    env.instance.liveTmux = () => new Set(['wc-pl-holds']);
    const origTmux = env.instance.tmux.bind(env.instance);
    let failPaste = true;
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'display-message') return { ok: true, status: 0, stdout: 'wc-pl-holds\t1236\t@1\t%1\t0\n', stderr: '' };
      if (args[0] === 'paste-buffer' && failPaste) return { ok: false, status: 1, stdout: '', stderr: 'paste failed' };
      return origTmux(args, opts);
    };

    // Write failure must release claim and fence so a normal operation succeeds afterward.
    const writeFail = await api(env, 'POST', '/v1/sessions/wc-pl-holds/submit', {
      submit_id: 'fu-fail-1',
      text: '[wc:follow-update fu-fail-1]\nWrite fails',
      follow_update: true,
      session_instance: 'pi-holds-inst',
      pane_generation: 2,
      account: 'default-pi',
    }, hubHeader);
    assert.equal(writeFail.status, 409);
    assert.equal(env.instance.legacySubmitClaims.has('wc-pl-holds'), false);
    assert.equal(env.instance.submitting.has('wc-pl-holds'), false);
    const failedLookup = await api(env, 'GET', '/v1/sessions/wc-pl-holds/submit/fu-fail-1', undefined, hubHeader);
    assert.equal(failedLookup.status, 200);
    assert.deepEqual(failedLookup.body.follow_update, { state: 'no_effect', turn_ended: false });

    failPaste = false;
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'display-message') return { ok: true, status: 0, stdout: 'wc-pl-holds\t1236\t@1\t%1\t0\n', stderr: '' };
      if (args[0] === 'send-keys' && args.includes('Enter')) {
        require('node:fs').appendFileSync(transcript, JSON.stringify({
          type: 'message', id: 'u-norm', message: { role: 'user', content: 'Normal message after write failure' },
        }) + '\n');
      }
      return origTmux(args, opts);
    };
    const normalAfterFail = await api(env, 'POST', '/v1/sessions/wc-pl-holds/submit', {
      submit_id: 'norm-after-fail',
      text: 'Normal message after write failure',
    }, hubHeader);
    assert.equal(normalAfterFail.status, 200);

    // Reset turn_active after normal message and verify typing, permission, transport, and idle holds.
    session.turn_active = false;
    typingPaused = true;
    const typingBlocked = await api(env, 'POST', '/v1/sessions/wc-pl-holds/submit', {
      submit_id: 'fu-hold-typing',
      text: '[wc:follow-update fu-hold-typing]\nHold typing',
      follow_update: true,
      session_instance: 'pi-holds-inst',
      pane_generation: 2,
      account: 'default-pi',
    }, hubHeader);
    assert.equal(typingBlocked.status, 409);
    assert.equal(typingBlocked.body.code, 'typing_paused');
    typingPaused = false;

    session.prompt_open = true;
    const permBlocked = await api(env, 'POST', '/v1/sessions/wc-pl-holds/submit', {
      submit_id: 'fu-hold-perm',
      text: '[wc:follow-update fu-hold-perm]\nHold perm',
      follow_update: true,
      session_instance: 'pi-holds-inst',
      pane_generation: 2,
      account: 'default-pi',
    }, hubHeader);
    assert.equal(permBlocked.status, 409);
    session.prompt_open = false;

    session.turn_active = true;
    const idleBlocked = await api(env, 'POST', '/v1/sessions/wc-pl-holds/submit', {
      submit_id: 'fu-hold-idle',
      text: '[wc:follow-update fu-hold-idle]\nHold idle',
      follow_update: true,
      session_instance: 'pi-holds-inst',
      pane_generation: 2,
      account: 'default-pi',
    }, hubHeader);
    assert.equal(idleBlocked.status, 409);
    session.turn_active = false;

    session.compacting = { active: true };
    const transportBlocked = await api(env, 'POST', '/v1/sessions/wc-pl-holds/submit', {
      submit_id: 'fu-hold-compact',
      text: '[wc:follow-update fu-hold-compact]\nHold compact',
      follow_update: true,
      session_instance: 'pi-holds-inst',
      pane_generation: 2,
      account: 'default-pi',
    }, hubHeader);
    assert.equal(transportBlocked.status, 409);
    session.compacting = null;

    // Historical protected_submits were pruned and no longer block when idle.
    env.instance.tmux = (args, opts) => {
      if (args[0] === 'display-message') return { ok: true, status: 0, stdout: 'wc-pl-holds\t1236\t@1\t%1\t0\n', stderr: '' };
      if (args[0] === 'send-keys' && args.includes('Enter')) {
        require('node:fs').appendFileSync(transcript, JSON.stringify({
          type: 'message', id: 'u-hist', message: { role: 'user', content: '[wc:follow-update fu-after-hist]\nProceed' },
        }) + '\n');
      }
      return origTmux(args, opts);
    };
    const afterHist = await api(env, 'POST', '/v1/sessions/wc-pl-holds/submit', {
      submit_id: 'fu-after-hist',
      text: '[wc:follow-update fu-after-hist]\nProceed',
      follow_update: true,
      session_instance: 'pi-holds-inst',
      pane_generation: 2,
      account: 'default-pi',
    }, hubHeader);
    assert.equal(afterHist.status, 200);
    assert.deepEqual(afterHist.body.follow_update, { state: 'consumed', turn_ended: false });
  } finally { await env.close(); }
});

test('wc.js CLI supports project-lead follow, unfollow, follows, and follow-history with --generation and --operation', () => {
  const { assistantRequest } = require('../../viewer/app/wc.js');
  assert.deepEqual(
    assistantRequest('follow', ['t1', '--generation', '0', '--operation', 'op-0'], true),
    { path: '/project-lead', body: { action: 'follow', thread: 't1', expected_generation: 0, operation_id: 'op-0' } },
  );
  assert.deepEqual(
    assistantRequest('follow', ['t1', '--generation', '3', '--operation', 'op-1'], true),
    { path: '/project-lead', body: { action: 'follow', thread: 't1', expected_generation: 3, operation_id: 'op-1' } },
  );
  assert.deepEqual(
    assistantRequest('unfollow', ['t1', '--generation', '3', '--operation', 'op-2'], true),
    { path: '/project-lead', body: { action: 'unfollow', thread: 't1', expected_generation: 3, operation_id: 'op-2' } },
  );
  const defaultFollow = assistantRequest('follow', ['t1'], true);
  assert.equal(defaultFollow.path, '/project-lead');
  assert.equal(defaultFollow.body.action, 'follow');
  assert.equal(defaultFollow.body.thread, 't1');
  assert.equal(typeof defaultFollow.body.operation_id, 'string');
  assert.ok(defaultFollow.body.operation_id.length > 0);
  const defaultUnfollow = assistantRequest('unfollow', ['t1'], true);
  assert.equal(defaultUnfollow.body.action, 'unfollow');
  assert.equal(typeof defaultUnfollow.body.operation_id, 'string');
  assert.notEqual(defaultUnfollow.body.operation_id, defaultFollow.body.operation_id);
  assert.deepEqual(
    assistantRequest('follows', [], true),
    { path: '/project-lead', body: { action: 'follows' } },
  );
  assert.deepEqual(
    assistantRequest('follow-history', [], true),
    { path: '/project-lead', body: { action: 'follow-history' } },
  );
  assert.deepEqual(
    assistantRequest('follow-history', ['t1'], true),
    { path: '/project-lead', body: { action: 'follow-history', thread: 't1' } },
  );
  assert.throws(() => assistantRequest('follow', [], true), /thread is required/);
  assert.throws(() => assistantRequest('follow', ['t1', '--generation', '-1'], true), /generation must be a non-negative integer/);
});
