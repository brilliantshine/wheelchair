'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { MachineService } = require('../service.js');
const { trackChild } = require('../../test-support/run-dir');
const { closeHttpServer } = require('../../test-support/http-teardown');
const {
  noWsl,
  createMockGate,
  hubHeader,
  readyCodex,
  temp,
  write,
  port,
  hubServer,
  service,
  api,
  start,
  log,
  git,
  project,
  withEnv,
  agentHeader,
  argvOf,
} = require('./helpers/service');

test('agents cannot set approval warnings', async () => {
  const env = await service(await temp());
  try {
    await start(env);
    await start(env, { role: 'worker', thread_id: 'w', token: 'worker-token' });
    env.instance.platform = 'darwin';
    const headers = agentHeader('alpha');
    await api(env, 'POST', '/v1/agent/cards', { kind: 'approval', warnings: ['forged'] }, headers);
    await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', warnings: ['forged'] }, headers);
    await api(env, 'POST', '/v1/agent/cards', { kind: 'approval', warnings: ['forged'] }, agentHeader('worker-token'));
    const files = (await fs.readdir(path.join(env.state, 'spool', 'cards'))).sort();
    const cards = await Promise.all(files.map(file => fs.readFile(path.join(env.state, 'spool', 'cards', file), 'utf8').then(JSON.parse)));
    assert.equal(cards.length, 3);
    assert.equal(cards.filter(c => !('warnings' in c)).length, 3);
  } finally { await env.close(); }
});

test('idle and unfinished transcript copies avoid kept reads and registry writes; failed saves retry', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'idle.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source);
    const readFile = fs.readFile; const persist = env.instance.persistSessions; let writes = 0;
    fs.readFile = async (file, ...args) => { if (file === session.transcript_path) throw new Error('kept read'); return readFile(file, ...args); };
    env.instance.persistSessions = async () => { writes++; return persist.call(env.instance); };
    try {
      await env.instance.copyTranscript(session, source); await fs.appendFile(source, '{"two":'); await env.instance.copyTranscript(session, source); assert.equal(writes, 0);
      await fs.appendFile(source, '2}\n');
    } finally { fs.readFile = readFile; }
    env.instance.persistSessions = async () => { writes++; throw new Error('save failed'); };
    await assert.rejects(env.instance.copyTranscript(session, source), /save failed/); assert.equal(session.transcript_unsaved, true);
    await persist.call(env.instance); assert.equal(JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'))[session.name].transcript_unsaved, undefined);
    env.instance.persistSessions = async () => { writes++; return persist.call(env.instance); };
    await env.instance.copyTranscript(session, source); assert.equal(session.transcript_unsaved, undefined); assert.equal(writes, 2);
  } finally { await env.close(); }
});

test('copier cuts a crash fragment before replaying a complete source row', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'crash.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source);
    await fs.appendFile(session.transcript_path, '{"two":'); await fs.appendFile(source, '{"two":2}\n');
    await env.instance.copyTranscript(session, source); assert.equal(await fs.readFile(session.transcript_path, 'utf8'), '{"one":1}\n{"two":2}\n');
  } finally { await env.close(); }
});

test('busy transcript copies reuse in-memory hashes and drop them when idle or stopped', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'busy-hashes.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source);
    const readFile = fs.readFile; let keptReads = 0;
    fs.readFile = async (file, ...args) => { if (file === session.transcript_path) keptReads++; return readFile(file, ...args); };
    try {
      await fs.appendFile(source, '{"two":2}\n'); await env.instance.copyTranscript(session, source);
      await fs.appendFile(source, '{"three":3}\n{"three":3}\n'); await env.instance.copyTranscript(session, source);
      assert.equal(keptReads, 0);
      assert.equal(await readFile(session.transcript_path, 'utf8'), '{"one":1}\n{"two":2}\n{"three":3}\n');
      const appendFile = fs.appendFile; fs.appendFile = async (file, ...args) => { if (file === session.transcript_path) { await appendFile(file, '{"fo'); throw new Error('disk full'); } return appendFile(file, ...args); };
      await fs.appendFile(source, '{"four":4}\n');
      try { await assert.rejects(env.instance.copyTranscript(session, source), /disk full/); } finally { fs.appendFile = appendFile; }
      assert.equal(env.instance.copyHashes.has(session.name), false);
      session.transcript_source.offset = 0; await env.instance.copyTranscript(session, source);
      assert.equal(keptReads, 1);
      assert.equal(await readFile(session.transcript_path, 'utf8'), '{"one":1}\n{"two":2}\n{"three":3}\n{"four":4}\n');
      env.instance.copyHashes.get(session.name).used -= 11 * 60_000;
      await env.instance.copyTranscript(session, source);
      assert.equal(env.instance.copyHashes.has(session.name), false);
      await fs.appendFile(source, '{"five":5}\n'); await env.instance.copyTranscript(session, source);
      assert.equal(env.instance.copyHashes.has(session.name), true);
      await env.instance.stop(session.name);
      assert.equal(env.instance.copyHashes.has(session.name), false);
    } finally { fs.readFile = readFile; }
  } finally { await env.close(); }
});

test('idle hash timer sweeps without a copy and is cleared on close', async () => {
  const env = await service(await temp());
  const timer = env.instance.copyHashesTimer;
  const clear = global.clearInterval; const cleared = [];
  try {
    assert.ok(timer);
    env.instance.copyHashes = new Map([
      ['old', { used: Date.now() - 11 * 60_000 }],
      ['fresh', { used: Date.now() }],
    ]);
    timer._onTimeout();
    assert.equal(env.instance.copyHashes.has('old'), false);
    assert.equal(env.instance.copyHashes.has('fresh'), true);
  } finally {
    global.clearInterval = value => { cleared.push(value); return clear(value); };
    try { await env.close(); } finally { global.clearInterval = clear; }
  }
  assert.ok(cleared.includes(timer));
});

test('transcript stamps avoid all content reads on a match and detect replacement', async () => {
  const env = await service(await temp()); try {
    await start(env); const session = env.instance.sessions['wc-t-lead']; const source = path.join(path.dirname(env.state), 'stamp.jsonl');
    await write(source, '{"one":1}\n'); await env.instance.copyTranscript(session, source); session.source_transcript = source;
    const route = `/v1/sessions/${session.name}/transcript`; const first = (await api(env, 'GET', route, undefined, hubHeader)).body;
    assert.equal(first.data, '{"one":1}\n'); assert.equal(first.end, Buffer.byteLength(first.data));
    const readFile = fs.readFile; const open = fs.open;
    fs.readFile = async (file, ...args) => { if (file === session.transcript_path) throw new Error('kept readFile'); return readFile(file, ...args); };
    fs.open = async (file, ...args) => { const handle = await open(file, ...args); if (file === session.transcript_path) handle.read = async () => { throw new Error('kept handle read'); }; return handle; };
    try {
      const match = (await api(env, 'GET', `${route}?known=${encodeURIComponent(`${first.gen}:${first.end}`)}`, undefined, hubHeader)).body;
      assert.deepEqual(match, { unchanged: true, gen: first.gen, end: first.end });
    } finally { fs.readFile = readFile; fs.open = open; }
    for (const known of ['bad', `${first.gen}:999`, `stale:${first.end}`]) {
      const result = (await api(env, 'GET', `${route}?known=${encodeURIComponent(known)}`, undefined, hubHeader)).body;
      assert.equal(result.data, first.data); assert.equal(result.gen, first.gen); assert.equal(result.end, first.end);
    }
    const sliced = (await api(env, 'GET', `${route}?offset=2`, undefined, hubHeader)).body; assert.equal(sliced.data, first.data.slice(2));
    await fs.rename(session.transcript_path, `${session.transcript_path}.old`); await write(session.transcript_path, first.data);
    const replaced = (await api(env, 'GET', `${route}?known=${encodeURIComponent(`${first.gen}:${first.end}`)}`, undefined, hubHeader)).body;
    assert.equal(replaced.data, first.data); assert.notEqual(replaced.gen, first.gen);
    delete env.instance.sessions[session.name];
    const archived = (await api(env, 'GET', `${route}?known=${encodeURIComponent(`${replaced.gen}:${replaced.end}`)}`, undefined, hubHeader)).body;
    assert.deepEqual(archived, { unchanged: true, gen: replaced.gen, end: replaced.end });
  } finally { await env.close(); }
});

test('Kimi usage route protects credentials and reports usage failures', async () => {
  const root = await temp();
  await withEnv({ HOME: root, KIMI_CODE_HOME: path.join(root, 'kimi-home') }, async () => {
    const env = await service(root), requests = [], token = 'dummy-route-token';
    let status = 200, payload = JSON.stringify({ usages: { limit_7d: { used_ratio: '1', reset_time: '2030-01-01T00:00:00Z' }, limit_5h: { used_ratio: 0.2, reset_time: '2030-01-02T00:00:00Z' } } });
    const server = http.createServer((req, res) => { requests.push({ method: req.method, path: req.url, headers: req.headers }); res.writeHead(status, status === 302 ? { location: '/redirected' } : {}); res.end(payload); });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    env.instance.options.kimiUsageUrl = `http://127.0.0.1:${server.address().port}/coding/v1/usages`;
    const config = path.join(root, 'kimi-home/config.toml'), credential = path.join(root, 'kimi-home/credentials/dummy.json');
    const setConfig = host => write(config, `[providers."managed:kimi-code".oauth]\nkey = "oauth/dummy"\noauth_host = "${host}"\n`);
    const setCredential = expires_at => write(credential, JSON.stringify({ access_token: token, expires_at }));
    const request = () => api(env, 'POST', '/v1/usage', { account: 'default-kimi', cli: 'kimi', dir: null }, hubHeader);
    try {
      await setConfig('https://auth.kimi.ai'); await setCredential(Date.now() / 1000 + 600);
      let result = await request(); assert.equal(result.status, 200); assert.equal(result.body.reading.week.used, 100); assert.equal(result.body.reading.five_hour.used, 20); assert.ok(result.body.reading.limited_until);
      assert.equal(requests[0].method, 'GET'); assert.equal(requests[0].path, '/coding/v1/usages'); assert.equal(requests[0].headers.authorization, `Bearer ${token}`);
      await setCredential(Date.now() / 1000 - 1); let count = requests.length; result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count);
      await setCredential(Date.now() / 1000 + 600); await setConfig('https://auth.kimi.cn'); result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count);
      await write(config, ''); result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count);
      await setConfig('https://auth.kimi.ai'); status = 401; payload = token; result = await request(); assert.equal(result.status, 502); assert.equal(result.body.error, 'Kimi usage request failed (HTTP 401)'); assert.ok(!JSON.stringify(result).includes(token));
      status = 200; payload = 'dummy-secret-not-json'; result = await request(); assert.equal(result.status, 502); assert.equal(result.body.error, 'invalid usage response'); assert.ok(!JSON.stringify(result).includes(payload));
      status = 302; count = requests.length; result = await request(); assert.equal(result.status, 502); assert.equal(requests.length, count + 1);
      assert.equal((await api(env, 'POST', '/v1/usage', { account: 'default-kimi', cli: 'agy', dir: null }, hubHeader)).status, 400);
    } finally { await closeHttpServer(server); await env.close(); }
  });
});

test('spooled receipt id becomes the drained hub card id', async () => {
  const { acceptCard } = require('../../viewer/app/cards');
  const thread = { id: 't', sessions: [{ name: 'wc-t-lead', role: 'lead' }], cards: [], queues: {}, pinned: {} };
  const hub = { updateThread: async (_, fn) => fn(thread), session: (t, name) => t.sessions.find(s => s.name === name) };
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', async () => {
      try {
        const result = req.url.endsWith('/cards') ? await acceptCard(hub, JSON.parse(body)) : { ok: true };
        res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(result));
      } catch (error) { res.writeHead(500); res.end(JSON.stringify({ error: error.message })); }
    });
  });
  const env = await service(await temp());
  try {
    await start(env);
    const result = await api(env, 'POST', '/v1/agent/cards', { kind: 'idea', bullets: [{ id: 'one', text: 'one' }] }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(result.body.spooled, true);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    env.instance.config.hub_url = `http://127.0.0.1:${server.address().port}`;
    await env.instance.drainSpool('cards');
    assert.equal(thread.cards.length, 1);
    assert.equal(thread.cards[0].id, result.body.id);
  } finally { await env.close(); await closeHttpServer(server); }
});
test('project setup routes require hub authorization', async () => {
  const root = await temp(); const env = await service(root);
  try {
    for (const [method, route] of [['GET', '/v1/projects/browse'], ['POST', '/v1/projects/check-duplicate'], ['POST', '/v1/projects/clone'], ['POST', '/v1/projects/init']]) {
      assert.equal((await api(env, method, route, method === 'POST' ? {} : undefined, {})).status, 401);
    }
  } finally { await env.close(); }
});

test('project setup routes require hub authorization and object bodies', async () => {
  const root = await temp(); const env = await service(root);
  try {
    const endpoints = ['/v1/projects/check-duplicate', '/v1/projects/clone', '/v1/projects/init'];
    for (const endpoint of endpoints) {
      for (const headers of [{}, { 'x-wheelchair-session-token': 'alpha' }]) {
        assert.equal((await api(env, 'POST', endpoint, {}, headers)).status, 401);
      }
      for (const body of [null, [], 'text', 1]) {
        assert.equal((await api(env, 'POST', endpoint, body, hubHeader)).status, 400);
      }
    }
    for (const headers of [{}, { 'x-wheelchair-session-token': 'alpha' }]) {
      assert.equal((await api(env, 'GET', '/v1/projects/browse', undefined, headers)).status, 401);
    }
    const query = value => `/v1/projects/browse?${new URLSearchParams(value)}`;
    assert.equal((await api(env, 'GET', query({ root: path.join(root, 'missing') }), undefined, hubHeader)).status, 400);
    const repo = path.join(root, 'repo'); await fs.mkdir(path.join(repo, '.git'), { recursive: true });
    const outside = await temp(); await fs.symlink(outside, path.join(root, 'outside'));
    const listing = await api(env, 'GET', query({ root }), undefined, hubHeader);
    assert.equal(listing.status, 200); assert.equal(listing.body.parent, null);
    assert.equal(listing.body.dirs.find(d => d.name === 'repo').is_git, true);
    assert.equal(listing.body.dirs.some(d => d.name === 'outside'), false);
    const subdir = await api(env, 'GET', query({ root, path: repo }), undefined, hubHeader);
    assert.equal(subdir.body.parent, root);
    assert.equal((await api(env, 'GET', query({ root, path: outside }), undefined, hubHeader)).status, 400);
    assert.equal((await api(env, 'POST', endpoints[0], { path: root }, hubHeader)).status, 400);
  } finally { await env.close(); }
});

test('project setup HTTP routes run git and handle collisions and failures', async () => {
  const root = await temp(); const env = await service(root);
  const git = `#!/bin/sh
printf 'git %s\n' "$*" >> "$FAKE_LOG"
case "$*" in
  clone*) mkdir -p "$3/.git"; [ "\${PROJECT_FAIL:-}" != clone ] || { echo auth-failed >&2; exit 1; } ;;
  *'remote get-url origin'*) echo https://github.com/user/repo.git ;;
  *'init -b main'*) mkdir -p "$2/.git"; [ "\${PROJECT_FAIL:-}" != init ] || { echo init-failed >&2; exit 1; } ;;
  *'config user.name'*|*'config user.email'*) exit 1 ;;
  *'commit -m'*) [ "\${PROJECT_FAIL:-}" != commit ] || { echo commit-failed >&2; exit 1; } ;;
  *'push -u origin main'*) [ "\${PROJECT_FAIL:-}" != push ] || { echo push-failed >&2; exit 1; } ;;
esac
`;
  const gh = `#!/bin/sh
printf 'gh %s\n' "$*" >> "$FAKE_LOG"
case "$*" in
  'api user --jq .login') echo user ;;
  'config get git_protocol --host github.com') echo https ;;
  *isEmpty*) [ "\${PROJECT_FAIL:-}" != inaccessible ] || exit 1; [ "\${PROJECT_FAIL:-}" != empty ] || { echo '{"nameWithOwner":"user/repo","isEmpty":true}'; exit; }; echo '{"nameWithOwner":"user/repo","isEmpty":false,"defaultBranchRef":{"name":"main"}}' ;;
  'repo view '*) [ "\${PROJECT_FAIL:-}" != collision ] || exit 0; [ "\${PROJECT_FAIL:-}" != network ] || { echo network-failed >&2; exit 1; }; echo 404-not-found >&2; exit 1 ;;
  'repo create '*) [ "\${PROJECT_FAIL:-}" != create ] || { echo create-failed >&2; exit 1; } ;;
esac
`;
  const prior = process.env.PROJECT_FAIL;
  try {
    await write(path.join(env.fake.bin, 'git'), git, 0o755); await write(path.join(env.fake.bin, 'gh'), gh, 0o755);
    const post = (route, body) => api(env, 'POST', `/v1/projects/${route}`, body, hubHeader);
    assert.equal((await post('clone', { url: 'invalid', default_folder: root })).status, 400);
    for (const failure of ['inaccessible', 'empty']) { process.env.PROJECT_FAIL = failure; assert.equal((await post('clone', { url: 'user/repo', default_folder: root })).status, 400); }
    process.env.PROJECT_FAIL = 'clone'; const empty = path.join(root, 'empty'); await fs.mkdir(empty);
    assert.equal((await post('clone', { url: 'user/repo', folder: empty, default_folder: root })).status, 502); assert.deepEqual(await fs.readdir(empty), []);
    delete process.env.PROJECT_FAIL;
    assert.equal((await post('clone', { url: 'user/repo', default_folder: root })).status, 201);
    const duplicate = await post('check-duplicate', { path: path.join(root, 'repo'), default_folder: root, saved_paths: [] }); assert.equal(duplicate.body.duplicate, true);
    assert.equal((await post('clone', { url: 'user/repo', folder: 'other', default_folder: root })).body.duplicate, true);
    assert.equal((await post('init', { path: 'bad', default_folder: root, visibility: 'internal' })).status, 400);
    const occupied = path.join(root, 'occupied'); await fs.mkdir(occupied); await fs.writeFile(path.join(occupied, 'file'), 'x');
    assert.equal((await post('init', { path: occupied })).status, 409);
    for (const [failure, status] of [['collision', 409], ['network', 502], ['init', 502], ['commit', 502], ['create', 502]]) {
      process.env.PROJECT_FAIL = failure; const dest = path.join(root, `new-${failure}`);
      assert.equal((await post('init', { path: dest })).status, status);
      await assert.rejects(fs.stat(dest), { code: 'ENOENT' });
    }
    process.env.PROJECT_FAIL = 'push'; const pushDest = path.join(root, 'push-fail');
    const pushed = await post('init', { path: pushDest, visibility: 'public' }); assert.equal(pushed.status, 502); assert.match(pushed.body.error, /https:\/\/github.com\/user\/push-fail/); assert.match(pushed.body.error, /push-fail/); assert.ok((await fs.stat(path.join(pushDest, '.git'))).isDirectory());
    delete process.env.PROJECT_FAIL;
    const created = await post('init', { path: path.join(root, 'success') }); assert.equal(created.status, 201);
    const commands = await log(env); assert.match(commands, /git clone https:\/\/github.com\/user\/repo.git/); assert.doesNotMatch(commands, /gh repo clone/); assert.match(commands, /commit.gpgsign=false/); assert.match(commands, /user.name=wheelchair/); assert.match(commands, /gh repo create user\/success --private/); assert.match(commands, /gh repo create user\/push-fail --public/);
  } finally { if (prior === undefined) delete process.env.PROJECT_FAIL; else process.env.PROJECT_FAIL = prior; await env.close(); }
});

test('researcher git and multi-repo Windows guards run before operations', async () => {
  const env = await service(await temp()); try {
    await start(env, { role: 'researcher', role_prompt: 'Research only.', token: 'research-token' });
    const headers = { 'x-wheelchair-session-token': 'research-token' };
    const before = await log(env);
    for (const operation of ['commit', 'fetch', 'pr', 'worktree-remove']) {
      const result = await api(env, 'POST', '/v1/agent/git', { operation, paths: ['a'], message: 'test' }, headers);
      assert.deepEqual(result, { status: 403, body: { error: 'researchers cannot run git write operations' } });
    }
    assert.equal(await log(env), before);
    env.instance.sessions['wc-t-researcher'].repos = { primary: { worktree: env.state } };
    const win = await api(env, 'POST', '/v1/agent/win', { op: 'info', args: [] }, headers);
    assert.deepEqual(win, { status: 422, body: { error: 'Windows bridge is not supported on multi-repo threads yet' } });
  } finally { await env.close(); }
});

test('Codex researcher receives project tools and follows codex_mode', async () => {
  const env = await service(await temp(), { pane: readyCodex }); try {
    for (const mode of ['sandboxed', 'unrestricted']) {
      const worktree = path.join(env.state, `research-${mode}`);
      await write(path.join(worktree, '.mcp.json'), JSON.stringify({ mcpServers: { local: { command: 'node' } } }));
      const session = await start(env, { cli: 'codex', role: 'researcher', thread_id: mode, token: mode, worktree, codex_mode: mode });
      const argv = argvOf(env, session.name);
      if (mode === 'sandboxed') assert.deepEqual(argv.slice(0, 5), ['codex', '-s', 'read-only', '-a', 'never']);
      else assert.deepEqual(argv.slice(0, 2), ['codex', '--dangerously-bypass-approvals-and-sandbox']);
      assert.ok(argv.includes('mcp_servers.project_local.command=<redacted>'));
      assert.equal(env.instance.sessions[session.name].codex_mode, mode);
    }
  } finally { await env.close(); }
});

test('submit route replays mid-turn sequence and preserves normal responses', async () => {
  const root = await temp(); const service = new MachineService({ stateDir: root, pasteSettleMs: 0 });
  const session = { name: 'wc-test', cli: 'claude', status: 'ready', turn_end_seq: 4 }; service.sessions[session.name] = session;
  let fakePane = 'auto mode on\n❯ \n'; service.pane = () => fakePane;
  service.tmux = args => { if (args[0] === 'paste-buffer') fakePane = 'auto mode on\n❯ x\n'; if (args[0] === 'send-keys') fakePane = 'auto mode on\n❯ \n'; return { ok: true }; }; service.persistSessions = async () => {};
  const secret = path.join(root, 'secret'); await fs.writeFile(secret, 'correct-secret'); service.config.secret_file = secret;
  const server = http.createServer((req, res) => service.handle(req, res)); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const post = async body => (await fetch(`http://127.0.0.1:${server.address().port}/v1/sessions/wc-test/submit`, { method: 'POST', headers: { ...hubHeader, 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    assert.deepEqual(await post({ text: 'x', submit_id: 'mid', mid_turn: true }), { ok: true, turn_end_seq: 4 });
    session.turn_end_seq = 5;
    assert.deepEqual(await post({ text: 'x', submit_id: 'mid', mid_turn: true }), { ok: true, duplicate: true, turn_end_seq: 4 });
    assert.deepEqual(await post({ text: 'x', submit_id: 'normal' }), { ok: true });
    assert.deepEqual(await post({ text: 'x', submit_id: 'normal' }), { ok: true, duplicate: true });
  } finally { await closeHttpServer(server); }
});
test('turn hooks reserve sequences before asynchronous preparation and persist them', async () => {
  const root = await temp(); const service = new MachineService({ stateDir: root, pasteSettleMs: 0 });
  const session = { name: 'wc-test', cli: 'claude', status: 'ready', thread_id: 't' }; service.sessions[session.name] = session;
  let release; const wait = new Promise(resolve => { release = resolve; }); service.copyTranscript = async () => wait;
  const events = []; service.emitEvent = async event => events.push(event);
  let fakePane = 'auto mode on\n❯ \n'; service.pane = () => fakePane;
  service.tmux = args => { if (args[0] === 'paste-buffer') fakePane = 'auto mode on\n❯ x\n'; return { ok: true }; };
  const pending = service.hook(session.name, { type: 'turn-ended', transcript_path: '/transcript' });
  assert.equal(session.turn_end_seq, 1);
  assert.deepEqual(await service.submit(session.name, 'x', { midTurn: true }), { ok: true, turn_end_seq: 1 });
  release(); await pending;
  for (const type of ['turn-failed', 'limit-hit']) await service.hook(session.name, { type });
  assert.deepEqual(events.map(e => [e.type, e.turn_end_seq]), [['turn-ended', 1], ['turn-failed', 2], ['limit-hit', 3]]);
  assert.equal(JSON.parse(await fs.readFile(service.sessionsPath, 'utf8'))[session.name].turn_end_seq, 3);
});

test('verifier prompt renders scratch, comparison clone and isolated server guidance', async () => {
  const env = await service(await temp());
  try {
    await start(env, { role: 'verifier' });
    const prompt = await fs.readFile(path.join(env.state, 'prompts', 'wc-t-verifier.md'), 'utf8');
    assert.ok(prompt.includes('${TMPDIR:-/tmp}/wc-scratch-'));
    assert.match(prompt, /git clone --quiet/);
    assert.match(prompt, /--cache-root/);
    assert.match(prompt, /--state-dir/);
  } finally { await env.close(); }
});

test('direct hook receipt is captured after authentication and before body buffering with authoritative allowlist', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url }, serviceOptions: { traceLogger } });
  try {
    await start(env, { role: 'lead', cli: 'claude', token: 'alpha' });

    // Unauthenticated request must emit no receipt.
    const unauth = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', hook_timing: { trace_id: '11111111-2222-4333-8444-555555555555' } }, { 'x-wheelchair-session-token': 'wrong' });
    assert.equal(unauth.status, 401);
    await traceLogger.flush();
    assert.equal(lines.length, 0);

    // Send authenticated headers first, delay body by 250ms.
    const url = new URL(`${env.base}/v1/agent/hooks`);
    let beforeBodyMs;
    const response = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: url.hostname,
        port: url.port,
        path: url.pathname,
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-wheelchair-session-token': 'alpha',
        },
      }, res => {
        let body = '';
        res.on('data', chunk => { body += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
      });
      req.on('error', reject);
      req.flushHeaders();
      setTimeout(() => {
        beforeBodyMs = Date.now();
        req.end(JSON.stringify({
          type: 'turn-ended',
          hook_timing: {
            trace_id: '11111111-2222-4333-8444-555555555555',
            bridge_started_at: '2026-12-06T01:00:00.000Z',
            machine_received_at: '1999-01-01T00:00:00.000Z',
            receipt_source: 'raw-spool',
            provider: 'spoofed',
            provider_event: 'Stop',
            provider_session_id: '11111111-2222-4333-8444-555555555501',
            prompt: 'secret-prompt',
          },
        }));
      }, 250);
    });
    assert.equal(response.status, 202);
    assert.equal(response.body.ok, true);
    await traceLogger.flush();

    assert.equal(lines.length, 1);
    assert.ok(lines[0].startsWith('hook_timing receipt '));
    const logged = JSON.parse(lines[0].slice('hook_timing receipt '.length));
    assert.equal(logged.stage, 'receipt');
    assert.equal(logged.session, 'wc-t-lead');
    assert.equal(logged.trace_id, '11111111-2222-4333-8444-555555555555');
    assert.equal(logged.provider, 'claude');
    assert.equal(logged.receipt_source, 'direct');
    assert.equal(logged.provider_session_id, '11111111-2222-4333-8444-555555555501');
    assert.equal(logged.prompt, undefined);
    assert.ok(Date.parse(logged.machine_received_at) < beforeBodyMs, 'machine_received_at must be captured before body arrived');

    const forwarded = hub.calls.map(c => JSON.parse(c.body)).find(e => e.type === 'turn-ended');
    assert.ok(forwarded?.hook_timing);
    assert.equal(forwarded.hook_timing.receipt_source, 'direct');
    assert.equal(forwarded.hook_timing.provider, 'claude');
    assert.equal(forwarded.hook_timing.machine_received_at, logged.machine_received_at);
    assert.equal(forwarded.hook_timing.prompt, undefined);
  } finally {
    await env.close();
    await hub.close();
  }
});

test('switching session still emits receipt for validated incoming eligible hook', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const svc = new MachineService({ win: noWsl, stateDir: root, traceLogger });
  svc.sessions['wc-switch-lead'] = { name: 'wc-switch-lead', cli: 'claude', thread_id: 't', status: 'switching' };
  const result = await svc.hook('wc-switch-lead', {
    type: 'turn-ended',
    hook_timing: {
      trace_id: '99999999-aaaa-4bbb-8ccc-dddddddddddd',
      bridge_started_at: '2026-12-06T02:00:00.000Z',
      provider_event: 'Stop',
    },
  }, { receivedAt: '2026-12-06T02:00:01.000Z', receiptSource: 'direct' });
  assert.deepEqual(result, { ignored: true });
  await traceLogger.flush();
  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0].slice('hook_timing receipt '.length));
  assert.equal(parsed.session, 'wc-switch-lead');
  assert.equal(parsed.trace_id, '99999999-aaaa-4bbb-8ccc-dddddddddddd');
  assert.equal(parsed.receipt_source, 'direct');
});

test('raw offline receipt shares trace_id with lost live post under different delivery_ids', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const hub = await hubServer();
  const svc = new MachineService({ win: noWsl, stateDir: root, traceLogger });
  svc.config.hub_url = hub.url;
  svc.secret = async () => 'secret';
  const session = { name: 'wc-x-lead', cli: 'claude', thread_id: 't' };
  svc.sessions[session.name] = session;

  const traceId = '22222222-3333-4444-8555-666666666666';
  const bridgeStartedAt = '2026-12-06T01:30:00.000Z';
  try {
    // 1. Live delivery succeeds on machine (e.g. response lost to bridge) -> delivery_id #1, receipt_source: 'direct'.
    await svc.hook(session.name, {
      type: 'turn-ended',
      hook_timing: {
        trace_id: traceId,
        bridge_started_at: bridgeStartedAt,
        provider: 'claude',
        provider_event: 'Stop',
        provider_session_id: '11111111-2222-4333-8444-555555555502',
      },
    }, { receivedAt: '2026-12-06T01:30:01.000Z', receiptSource: 'direct' });

    // 2. Bridge falls back to raw spool with its own filename UUID and the same trace_id.
    const rawDeliveryId = '33333333-4444-4555-8666-777777777777';
    const rawFile = path.join(root, 'spool', 'events', `000000000000001-${rawDeliveryId}.json`);
    await write(rawFile, JSON.stringify({
      type: 'turn-ended',
      session: session.name,
      hook_timing: {
        trace_id: traceId,
        bridge_started_at: bridgeStartedAt,
        provider: 'claude',
        provider_event: 'Stop',
        provider_session_id: '11111111-2222-4333-8444-555555555502',
      },
    }) + '\n');

    await svc.drainSpool('events');
    await traceLogger.flush();

    const hubEvents = hub.calls.map(c => JSON.parse(c.body));
    assert.equal(hubEvents.length, 2);
    assert.equal(hubEvents[0].hook_timing.trace_id, traceId);
    assert.equal(hubEvents[1].hook_timing.trace_id, traceId);
    assert.notEqual(hubEvents[0].delivery_id, hubEvents[1].delivery_id);
    assert.equal(hubEvents[1].delivery_id, rawDeliveryId);
    assert.equal(hubEvents[0].hook_timing.receipt_source, 'direct');
    assert.equal(hubEvents[1].hook_timing.receipt_source, 'raw-spool');

    assert.equal(lines.length, 2);
    const r0 = JSON.parse(lines[0].slice('hook_timing receipt '.length));
    const r1 = JSON.parse(lines[1].slice('hook_timing receipt '.length));
    assert.equal(r0.receipt_source, 'direct');
    assert.equal(r0.delivery_id, undefined);
    assert.equal(r1.receipt_source, 'raw-spool');
    assert.equal(r1.delivery_id, rawDeliveryId);
  } finally {
    await hub.close();
  }
});

test('machine startup raw replay records raw-spool receipt once and skips already-prepared entries', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const state = path.join(root, 'state');
  const rawId = '44444444-5555-4666-8777-888888888888';
  const prepId = '55555555-6666-4777-8888-999999999999';
  const traceRaw = '66666666-7777-4888-8999-000000000000';
  const tracePrep = '77777777-8888-4999-8000-111111111111';

  await write(path.join(state, 'sessions.json'), JSON.stringify({
    'wc-startup-lead': { name: 'wc-startup-lead', cli: 'claude', thread_id: 't-start', status: 'ready' },
  }));
  // Raw unprepared spool entry
  await write(path.join(state, 'spool', 'events', `000000000000001-${rawId}.json`), JSON.stringify({
    type: 'turn-failed',
    error: 'boom',
    session: 'wc-startup-lead',
    hook_timing: {
      trace_id: traceRaw,
      bridge_started_at: '2026-12-06T01:40:00.000Z',
      provider: 'claude',
      provider_event: 'StopFailure',
      provider_session_id: '11111111-2222-4333-8444-555555555503',
    },
  }) + '\n');
  // Already-prepared spool entry
  await write(path.join(state, 'spool', 'events', `000000000000002-${prepId}.json`), JSON.stringify({
    type: 'turn-ended',
    session: 'wc-startup-lead',
    thread_id: 't-start',
    delivery_id: prepId,
    prepared: true,
    hook_timing: {
      trace_id: tracePrep,
      bridge_started_at: '2026-12-06T01:39:00.000Z',
      machine_received_at: '2026-12-06T01:39:01.000Z',
      receipt_source: 'direct',
      provider: 'claude',
      provider_event: 'Stop',
    },
  }) + '\n');

  const svc = new MachineService({ win: noWsl, stateDir: state, traceLogger });
  await svc.init();
  await traceLogger.flush();

  // Only the raw entry gets a receipt; prepared entry gets no new receipt.
  assert.equal(lines.length, 1);
  const rec = JSON.parse(lines[0].slice('hook_timing receipt '.length));
  assert.equal(rec.trace_id, traceRaw);
  assert.equal(rec.delivery_id, rawId);
  assert.equal(rec.receipt_source, 'raw-spool');

  const preparedRaw = JSON.parse(await fs.readFile(path.join(state, 'spool', 'events', `000000000000001-${rawId}.json`), 'utf8'));
  assert.equal(preparedRaw.prepared, true);
  assert.equal(preparedRaw.delivery_id, rawId);
  assert.equal(preparedRaw.hook_timing.trace_id, traceRaw);
  assert.equal(preparedRaw.hook_timing.receipt_source, 'raw-spool');
  assert.ok(preparedRaw.hook_timing.machine_received_at);

  const untouchedPrep = JSON.parse(await fs.readFile(path.join(state, 'spool', 'events', `000000000000002-${prepId}.json`), 'utf8'));
  assert.equal(untouchedPrep.hook_timing.receipt_source, 'direct');
  assert.equal(untouchedPrep.hook_timing.machine_received_at, '2026-12-06T01:39:01.000Z');
});

test('async trace logger bounds queue under stalled sink, drops on error, and never blocks hook delivery', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const drops = [];
  let releaseWrite;
  let concurrent = 0;
  let maxConcurrent = 0;
  const stalledLogger = createAsyncTraceLogger({
    maxQueue: 2,
    onDrop: reason => drops.push(reason),
    write: () => new Promise(resolve => {
      concurrent += 1;
      maxConcurrent = Math.max(maxConcurrent, concurrent);
      releaseWrite = () => { concurrent -= 1; resolve(); };
    }),
  });

  const sample = i => ({
    session: 'wc-sink-test',
    hook_timing: {
      trace_id: `00000000-0000-4000-8000-00000000000${i}`,
      bridge_started_at: '2026-12-06T02:00:00.000Z',
      machine_received_at: '2026-12-06T02:00:01.000Z',
      receipt_source: 'direct',
      provider: 'claude',
      provider_event: 'Stop',
    },
  });

  // 1. Bounded queue + single in-flight write under stalled sink
  assert.equal(stalledLogger.log('receipt', sample(1)), true);
  await new Promise(resolve => setImmediate(resolve)); // starts write 1 (now in-flight)
  assert.equal(stalledLogger.stats().inFlight, true);
  assert.equal(stalledLogger.log('receipt', sample(2)), true);
  assert.equal(stalledLogger.log('receipt', sample(3)), true);
  assert.equal(stalledLogger.log('receipt', sample(4)), false); // queue full (maxQueue=2) -> dropped
  assert.deepEqual(drops, ['queue-full']);
  assert.equal(maxConcurrent, 1);

  // Release stalled writes one by one
  for (let i = 0; i < 3; i++) {
    if (releaseWrite) { const fn = releaseWrite; releaseWrite = null; fn(); }
    await new Promise(resolve => setImmediate(resolve));
  }
  await stalledLogger.flush();
  assert.equal(stalledLogger.stats().written, 3);
  assert.equal(stalledLogger.stats().dropped, 1);

  // 2. Failing sink does not throw or block /v1/agent/hooks delivery
  const failDrops = [];
  const failingLogger = createAsyncTraceLogger({
    onDrop: reason => failDrops.push(reason),
    write: async () => { throw new Error('sink down'); },
  });
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url }, serviceOptions: { traceLogger: failingLogger } });
  try {
    await start(env, { role: 'lead', cli: 'claude', token: 'alpha' });
    const res = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '88888888-9999-4000-8111-222222222222',
        bridge_started_at: '2026-12-06T02:00:00.000Z',
        provider_event: 'Stop',
      },
    }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(res.status, 202);
    assert.equal(res.body.ok, true);
    await failingLogger.flush();
    assert.deepEqual(failDrops, ['write-error']);
    assert.ok(hub.calls.some(c => JSON.parse(c.body).type === 'turn-ended'));
  } finally {
    await env.close();
    await hub.close();
  }
});

test('legacy, partial, mismatched, invalid-calendar, internal, and compact-ended hooks emit no fabricated timing', async () => {
  const { createAsyncTraceLogger } = require('../lib/hook-timing');
  const lines = [];
  const traceLogger = createAsyncTraceLogger({ write: async line => { lines.push(line); } });
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { config: { hub_url: hub.url }, serviceOptions: { traceLogger } });
  try {
    await start(env, { role: 'lead', cli: 'claude', token: 'alpha' });
    const session = env.instance.sessions['wc-t-lead'];

    // 1. Old hook with no hook_timing (live POST) is processed and forwarded without timing.
    const legacyTranscript = path.join(root, 'legacy.jsonl');
    await write(legacyTranscript, '{"type":"assistant","message":{"content":[{"type":"text","text":"done"}]}}\n');
    const legacyLive = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', transcript_path: legacyTranscript }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(legacyLive.status, 202);
    assert.equal(legacyLive.body.ok, true);

    // 2. Old hook with no hook_timing (raw spool) is processed and forwarded without timing.
    const legacyRawId = '12121212-3434-4567-89ab-cccccccccccc';
    await write(path.join(env.state, 'spool', 'events', `000000000000001-${legacyRawId}.json`), JSON.stringify({
      type: 'turn-ended',
      session: session.name,
    }) + '\n');
    await env.instance.drainSpool('events');

    // 3. Partial metadata (missing trace_id, missing bridge_started_at, or missing provider_event)
    for (const partial of [
      { bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude', provider_event: 'Stop' },
      { trace_id: '11111111-2222-4333-8444-555555555511', provider: 'claude', provider_event: 'Stop' },
      { trace_id: '11111111-2222-4333-8444-555555555512', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude' },
    ]) {
      const res = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', hook_timing: partial }, { 'x-wheelchair-session-token': 'alpha' });
      assert.equal(res.status, 202);
      assert.equal(res.body.ok, true);
    }

    // 4. Mismatched native event-to-translated-type or wrong connector event
    for (const [type, timing] of [
      ['turn-failed', { trace_id: '11111111-2222-4333-8444-555555555513', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude', provider_event: 'Stop' }],
      ['turn-ended', { trace_id: '11111111-2222-4333-8444-555555555514', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'claude', provider_event: 'StopFailure' }],
      ['turn-ended', { trace_id: '11111111-2222-4333-8444-555555555515', bridge_started_at: '2026-12-06T02:00:00.000Z', provider: 'codex', provider_event: 'agent-turn-complete' }],
    ]) {
      const res = await api(env, 'POST', '/v1/agent/hooks', { type, hook_timing: timing }, { 'x-wheelchair-session-token': 'alpha' });
      assert.equal(res.status, 202);
      assert.equal(res.body.ok, true);
    }

    // 5. Invalid calendar timestamp in bridge_started_at is excluded rather than normalized.
    const badCalendar = await api(env, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '11111111-2222-4333-8444-555555555516',
        bridge_started_at: '2026-02-30T00:00:00.000Z',
        provider: 'claude',
        provider_event: 'Stop',
      },
    }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(badCalendar.status, 202);
    assert.equal(badCalendar.body.ok, true);

    // 6. Internal hook() call without ingress receipt context must never synthesize a direct receipt.
    await env.instance.hook(session.name, {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '11111111-2222-4333-8444-555555555517',
        bridge_started_at: '2026-12-06T02:00:00.000Z',
        provider: 'claude',
        provider_event: 'Stop',
      },
    });

    await traceLogger.flush();
    assert.equal(lines.length, 0, 'none of the legacy/partial/mismatched/invalid/internal calls may emit receipts');
    const forwarded = hub.calls
      .filter(c => c.path === '/api/machine/events')
      .map(c => JSON.parse(c.body))
      .filter(e => e.type === 'turn-ended' || e.type === 'turn-failed');
    assert.equal(forwarded.length, 10);
    for (const item of forwarded) {
      assert.equal(Object.hasOwn(item, 'hook_timing'), false, `unexpected hook_timing on ${item.type}`);
    }

    // 7. Legitimate turn-failed during ready compaction logs receipt before returning compact-ended without hook_timing.
    const claudeAdapter = require('../../connectors/claude/machine');
    const hadCompactReady = Object.hasOwn(claudeAdapter, 'compactReady');
    const origCompactReady = claudeAdapter.compactReady;
    const hadContextTokens = Object.hasOwn(claudeAdapter, 'contextTokens');
    const origContextTokens = claudeAdapter.contextTokens;
    claudeAdapter.compactReady = () => true;
    claudeAdapter.contextTokens = () => 123;
    try {
      session.compacting = { started_at: '2026-12-06T02:00:00.000Z' };
      const compactTrace = '11111111-2222-4333-8444-555555555518';
      const compactRes = await api(env, 'POST', '/v1/agent/hooks', {
        type: 'turn-failed',
        error: 'compaction aborted',
        hook_timing: {
          trace_id: compactTrace,
          bridge_started_at: '2026-12-06T02:00:00.000Z',
          provider: 'claude',
          provider_event: 'StopFailure',
        },
      }, { 'x-wheelchair-session-token': 'alpha' });
      assert.equal(compactRes.status, 202);
      assert.equal(compactRes.body.ok, true);
      await traceLogger.flush();
      assert.equal(lines.length, 1);
      const receipt = JSON.parse(lines[0].slice('hook_timing receipt '.length));
      assert.equal(receipt.trace_id, compactTrace);
      assert.equal(receipt.provider_event, 'StopFailure');
      const compactEvent = hub.calls.map(c => JSON.parse(c.body)).find(e => e.type === 'compact-ended');
      assert.ok(compactEvent);
      assert.equal(Object.hasOwn(compactEvent, 'hook_timing'), false);
    } finally {
      if (hadCompactReady) claudeAdapter.compactReady = origCompactReady; else delete claudeAdapter.compactReady;
      if (hadContextTokens) claudeAdapter.contextTokens = origContextTokens; else delete claudeAdapter.contextTokens;
    }
  } finally {
    await env.close();
    await hub.close();
  }

  // 8. Synchronous traceLogger.log() throw must never break hook processing or forwarding.
  const throwingRoot = await temp();
  const throwingHub = await hubServer();
  const throwingEnv = await service(throwingRoot, {
    config: { hub_url: throwingHub.url },
    serviceOptions: { traceLogger: { log() { throw new Error('logger failure'); } } },
  });
  try {
    await start(throwingEnv, { role: 'lead', cli: 'claude', token: 'alpha' });
    const res = await api(throwingEnv, 'POST', '/v1/agent/hooks', {
      type: 'turn-ended',
      hook_timing: {
        trace_id: '11111111-2222-4333-8444-555555555519',
        bridge_started_at: '2026-12-06T02:00:00.000Z',
        provider: 'claude',
        provider_event: 'Stop',
      },
    }, { 'x-wheelchair-session-token': 'alpha' });
    assert.equal(res.status, 202);
    assert.equal(res.body.ok, true);
    assert.ok(throwingHub.calls.some(c => JSON.parse(c.body).type === 'turn-ended'));
  } finally {
    await throwingEnv.close();
    await throwingHub.close();
  }
});

test('status reports explicit login_observation, tool_observation and account_inventory without seeding', async t => {
  const root = await temp();
  const home = path.join(root, 'home');
  const bin = path.join(root, 'bin');
  await fs.mkdir(home, { recursive: true });
  await fs.mkdir(bin, { recursive: true });
  const priorHome = process.env.HOME;
  const priorPath = process.env.PATH;
  const priorClaude = process.env.CLAUDE_CONFIG_DIR;
  const priorCodex = process.env.CODEX_HOME;
  const priorKimi = process.env.KIMI_CODE_HOME;
  const priorPi = process.env.PI_CODING_AGENT_DIR;
  process.env.HOME = home;
  delete process.env.CLAUDE_CONFIG_DIR;
  delete process.env.CODEX_HOME;
  delete process.env.KIMI_CODE_HOME;
  delete process.env.PI_CODING_AGENT_DIR;
  const writeExe = async (name, body) => write(path.join(bin, name), `#!/bin/sh\n${body}\n`, 0o755);
  await writeExe('sh', 'exec /bin/sh "$@"');
  await writeExe('tmux', 'exit 1');
  await writeExe('claude', 'if [ "$1" = "--version" ]; then if [ -n "${TEST_CLAUDE_VER:-}" ]; then printf "%s\\n" "$TEST_CLAUDE_VER"; else echo "2.1.337 (Claude Code)"; fi; exit 0; fi\nif [ "$1" = "auth" ]; then if [ -n "${TEST_CLAUDE_AUTH:-}" ]; then printf "%s\\n" "$TEST_CLAUDE_AUTH"; else echo \'{"loggedIn":true}\'; fi; exit "${TEST_CLAUDE_EXIT:-0}"; fi');
  await writeExe('codex', 'if [ "$1" = "--version" ]; then if [ -n "${TEST_CODEX_EMPTY_VER:-}" ]; then exit 0; fi; if [ -n "${TEST_CODEX_SIG_VER:-}" ]; then kill -TERM $$; fi; if [ -n "${TEST_CODEX_STDERR_VER:-}" ]; then echo "diagnostic stderr" >&2; exit 0; fi; if [ -n "${TEST_CODEX_BAD_VER:-}" ]; then echo fail >&2; exit 1; fi; if [ -n "${TEST_CODEX_VER:-}" ]; then printf "%s\\n" "$TEST_CODEX_VER"; else echo "codex-cli 0.172.0"; fi; exit 0; fi\nif [ "$1" = "login" ]; then if [ -n "${TEST_CODEX_SIG_LOGIN:-}" ]; then kill -TERM $$; fi; if [ -n "${TEST_CODEX_OUT:-}" ]; then printf "%s\\n" "$TEST_CODEX_OUT"; fi; if [ -n "${TEST_CODEX_STDERR:-}" ]; then printf "%s\\n" "$TEST_CODEX_STDERR" >&2; fi; exit "${TEST_CODEX_EXIT:-0}"; fi');
  await writeExe('agy', 'if [ "$1" = "--version" ]; then echo "1.5.25"; exit 0; fi\nif [ "$1" = "models" ]; then if [ -n "${TEST_AGY_SIG_LOGIN:-}" ]; then kill -TERM $$; fi; if [ -n "${TEST_AGY_OUT:-}" ]; then printf "%s\\n" "$TEST_AGY_OUT"; fi; if [ -n "${TEST_AGY_ERR:-}" ]; then printf "%s\\n" "$TEST_AGY_ERR" >&2; fi; exit "${TEST_AGY_EXIT:-0}"; fi');
  process.env.PATH = bin;
  const machine = new MachineService({ win: noWsl, stateDir: path.join(root, 'state') });
  try {
    // 1. Absent ~/.wheelchair/accounts root is complete with empty slots and never seeded by status.
    process.env.TEST_CODEX_OUT = 'Logged in using ChatGPT';
    process.env.TEST_AGY_OUT = 'Fetching available models...\ngemini-3.8-flash-high\tGemini 3.8 Flash (High)';
    let s = machine.status();
    assert.deepEqual(s.account_inventory, { complete: true, slots: [] });
    assert.equal(await fs.access(path.join(home, '.wheelchair', 'accounts')).then(() => true, () => false), false);
    assert.equal(s.claude.tool_observation, 'ready');
    assert.equal(s.codex.tool_observation, 'ready');
    assert.equal(s.agy.tool_observation, 'ready');
    assert.equal(s.kimi.tool_observation, 'missing');
    assert.equal(s.pi.tool_observation, 'missing');
    const byId = id => s.accounts.find(a => a.id === id);
    assert.equal(byId('default-claude').login_observation, 'signed_in');
    assert.equal(byId('default-gpt').login_observation, 'signed_in');
    assert.equal(byId('default-gemini').login_observation, 'signed_in');
    assert.equal('login_observation' in byId('default-kimi'), false);
    assert.equal(byId('default-kimi').logged_in, false);
    assert.equal(byId('default-openrouter').login_observation, 'signed_out');

    // Codex API key sign-in form.
    process.env.TEST_CODEX_OUT = 'Logged in using an API key';
    s = machine.status();
    assert.equal(byId('default-gpt').logged_in, true);
    assert.equal(byId('default-gpt').login_observation, 'signed_in');

    for (const line of ['API key configured - sk-...fake', 'Logged in using an API key - sk-...fake', 'Logged in using access token', 'Logged in using personal access token', 'Logged in using Amazon Bedrock API key', 'Logged in using Amazon Bedrock AWS access keys']) {
      delete process.env.TEST_CODEX_OUT;
      process.env.TEST_CODEX_STDERR = line;
      s = machine.status();
      assert.equal(byId('default-gpt').login_observation, 'signed_in');
      assert.equal(JSON.stringify(byId('default-gpt')).includes('sk-...fake'), false);
    }
    delete process.env.TEST_CODEX_STDERR;

    // 2. Provider-specific sign-out formats (exit 1 with JSON loggedIn:false, exact Not logged in, agy fixture).
    delete process.env.TEST_CODEX_OUT;
    delete process.env.TEST_AGY_OUT;
    process.env.TEST_CLAUDE_AUTH = '{"loggedIn":false}';
    process.env.TEST_CLAUDE_EXIT = '1';
    process.env.TEST_CODEX_STDERR = 'Not logged in';
    process.env.TEST_CODEX_EXIT = '1';
    process.env.TEST_AGY_ERR = 'Fetching available models...\nError: Please sign in to view available models. Launch the CLI without arguments to sign in.';
    process.env.TEST_AGY_EXIT = '1';
    s = machine.status();
    assert.equal(byId('default-claude').logged_in, false);
    assert.equal(byId('default-claude').login_observation, 'signed_out');
    assert.equal(byId('default-gpt').logged_in, false);
    assert.equal(byId('default-gpt').login_observation, 'signed_out');
    assert.equal(byId('default-gemini').logged_in, false);
    assert.equal(byId('default-gemini').login_observation, 'signed_out');

    // 3. Malformed/failed/signaled/empty/broad-substring probe and version outputs remain unknown (omitted), keeping legacy logged_in.
    process.env.TEST_CLAUDE_AUTH = 'not-json';
    process.env.TEST_CLAUDE_EXIT = '1';
    process.env.TEST_CODEX_STDERR = 'Error: Not logged in to proxy';
    process.env.TEST_CODEX_EXIT = '1';
    process.env.TEST_AGY_ERR = 'Error: Please sign in later';
    process.env.TEST_AGY_EXIT = '1';
    process.env.TEST_CODEX_BAD_VER = '1';
    process.env.TEST_CLAUDE_VER = 'not a version';
    s = machine.status();
    assert.equal('login_observation' in byId('default-claude'), false);
    assert.equal('login_observation' in byId('default-gpt'), false);
    assert.equal('login_observation' in byId('default-gemini'), false);
    assert.equal('tool_observation' in s.codex, false);
    assert.equal(s.claude.installed, true);
    assert.equal(s.claude.version, 'not a version');
    assert.equal('tool_observation' in s.claude, false);
    delete process.env.TEST_CODEX_BAD_VER;
    delete process.env.TEST_CLAUDE_VER;

    process.env.TEST_CODEX_EMPTY_VER = '1';
    process.env.TEST_CODEX_OUT = '';
    process.env.TEST_CODEX_STDERR = '';
    process.env.TEST_CODEX_EXIT = '0';
    process.env.TEST_AGY_OUT = '';
    process.env.TEST_AGY_ERR = '';
    process.env.TEST_AGY_EXIT = '0';
    s = machine.status();
    assert.equal('tool_observation' in s.codex, false);
    assert.equal(byId('default-gpt').logged_in, true);
    assert.equal('login_observation' in byId('default-gpt'), false);
    assert.equal(byId('default-gemini').logged_in, true);
    assert.equal('login_observation' in byId('default-gemini'), false);
    delete process.env.TEST_CODEX_EMPTY_VER;

    // Antigravity retains stdout-only logged_in when stderr has Please sign in, but omits login_observation.
    process.env.TEST_AGY_OUT = 'Fetching available models...\ngemini-3.8-flash-high\tGemini 3.8 Flash (High)';
    process.env.TEST_AGY_ERR = 'Please sign in';
    process.env.TEST_AGY_EXIT = '0';
    process.env.TEST_CODEX_STDERR_VER = '1';
    s = machine.status();
    assert.equal(byId('default-gemini').logged_in, true);
    assert.equal('login_observation' in byId('default-gemini'), false);
    assert.equal(s.codex.version, 'diagnostic stderr');
    assert.equal('tool_observation' in s.codex, false);
    delete process.env.TEST_CODEX_STDERR_VER;
    delete process.env.TEST_AGY_ERR;

    // Signaled version and login checks stay unknown.
    process.env.TEST_CODEX_SIG_VER = '1';
    process.env.TEST_CODEX_SIG_LOGIN = '1';
    process.env.TEST_AGY_SIG_LOGIN = '1';
    s = machine.status();
    assert.equal('tool_observation' in s.codex, false);
    assert.equal(byId('default-gpt').logged_in, false);
    assert.equal('login_observation' in byId('default-gpt'), false);
    assert.equal(byId('default-gemini').logged_in, false);
    assert.equal('login_observation' in byId('default-gemini'), false);
    delete process.env.TEST_CODEX_SIG_VER;
    delete process.env.TEST_CODEX_SIG_LOGIN;
    delete process.env.TEST_AGY_SIG_LOGIN;

    // Signaled or non-1 command -v exit does not claim missing.
    await writeExe('sh', 'exit 2');
    const nonOne = machine.cliStatus('claude', { logged_in: false });
    assert.deepEqual(nonOne, { installed: false, logged_in: false });
    await writeExe('sh', 'kill -TERM $$');
    const signaled = machine.cliStatus('claude', { logged_in: false });
    assert.deepEqual(signaled, { installed: false, logged_in: false });
    await writeExe('sh', 'exec /bin/sh "$@"');

    // 4. Valid seeded slot + unverified valid-name entries (missing marker, bad JSON, regular file) + invalid names.
    const accountsRoot = path.join(home, '.wheelchair', 'accounts');
    await write(path.join(accountsRoot, 'work', 'wheelchair-account.json'), JSON.stringify({ id: 'work', cli: 'codex' }));
    await fs.mkdir(path.join(accountsRoot, 'unseeded-dir'), { recursive: true });
    await write(path.join(accountsRoot, 'bad-marker', 'wheelchair-account.json'), '{not-json');
    await write(path.join(accountsRoot, 'file-slot'), 'blocking-file');
    await fs.mkdir(path.join(accountsRoot, 'INVALID_NAME'), { recursive: true });
    s = machine.status();
    assert.deepEqual(s.account_inventory, { complete: true, slots: ['bad-marker', 'file-slot', 'unseeded-dir', 'work'] });
    assert.ok(s.accounts.some(a => a.id === 'work' && a.cli === 'codex'));
    assert.equal(s.accounts.some(a => ['bad-marker', 'file-slot', 'unseeded-dir', 'INVALID_NAME'].includes(a.id)), false);

    // 5. Unreadable accounts root marks inventory incomplete.
    if (process.getuid?.() !== 0) {
      await fs.chmod(accountsRoot, 0o000);
      s = machine.status();
      assert.deepEqual(s.account_inventory, { complete: false, slots: [] });
      await fs.chmod(accountsRoot, 0o755);
    } else t.diagnostic('chmod unreadable accounts root check skipped as root');
  } finally {
    delete process.env.TEST_CLAUDE_AUTH;
    delete process.env.TEST_CLAUDE_EXIT;
    delete process.env.TEST_CODEX_STDERR;
    delete process.env.TEST_CODEX_EXIT;
    delete process.env.TEST_AGY_OUT;
    delete process.env.TEST_AGY_EXIT;
    delete process.env.TEST_CODEX_BAD_VER;
    delete process.env.TEST_CODEX_EMPTY_VER;
    process.env.HOME = priorHome;
    process.env.PATH = priorPath;
    for (const [k, v] of [['CLAUDE_CONFIG_DIR', priorClaude], ['CODEX_HOME', priorCodex], ['KIMI_CODE_HOME', priorKimi], ['PI_CODING_AGENT_DIR', priorPi]]) {
      if (v === undefined) delete process.env[k]; else process.env[k] = v;
    }
  }
});

test('version observations require complete strict semver for each CLI format', () => {
  const adapters = [
    [require('../../connectors/agy/machine'), v => v, v => `Antigravity ${v}`],
    [require('../../connectors/claude/machine'), v => `${v} (Claude Code)`],
    [require('../../connectors/codex/machine'), v => `codex-cli ${v}`],
  ];
  for (const [adapter, ...formats] of adapters) for (const format of formats) {
    for (const value of ['1.5.25', '1.2.3-rc.1+build.02', '0.0.0-alpha-01']) assert.equal(adapter.versionObservation({ stdout: format(value) }), 'ready', format(value));
    for (const value of ['1.05.2', '1.2.3-01', '1.2.3-alpha..1', '1.2.3+', '1.2.3+build.', '1.2.3 trailing', '1.2.3\nextra']) assert.equal(adapter.versionObservation({ stdout: format(value) }), null, format(value));
  }
});

test('GET /v1/status advertises live_restart: 1', async () => {
  const env = await service(await temp());
  try {
    const res = await api(env, 'GET', '/v1/status', undefined, hubHeader);
    assert.equal(res.status, 200);
    assert.equal(res.body.live_restart, 1);
  } finally { await env.close(); }
});

test('restart route refuses wrong thread, role, name, or attempt without kill', async () => {
  const env = await service(await temp());
  try {
    await start(env, { role: 'lead', thread_id: 't1', token: 'tok-1', name: 'wc-t1-lead', restart_attempt: 'att-1', model: 'm-lead' });
    await start(env, { role: 'worker', thread_id: 't1', token: 'tok-w', name: 'wc-t1-worker' });
    const realLive = env.instance.liveTmux.bind(env.instance);
    env.instance.liveTmux = () => new Set([...(realLive() || []), 'wc-unmanaged-lead']);
    const beforeLog = await log(env);

    const wrongThread = await api(env, 'POST', '/v1/sessions/wc-t1-lead/restart', { action: 'stop', thread_id: 'other' }, hubHeader);
    assert.equal(wrongThread.status, 409);

    const wrongRole = await api(env, 'POST', '/v1/sessions/wc-t1-worker/restart', { action: 'stop', thread_id: 't1' }, hubHeader);
    assert.equal(wrongRole.status, 409);

    const unmanaged = await api(env, 'POST', '/v1/sessions/wc-unmanaged-lead/restart', { action: 'stop', thread_id: 'unmanaged' }, hubHeader);
    assert.equal(unmanaged.status, 409);

    const badName = await api(env, 'POST', '/v1/sessions/plain-tmux/restart', { action: 'stop', thread_id: 't1' }, hubHeader);
    assert.equal(badName.status, 400);

    const attemptOnStop = await api(env, 'POST', '/v1/sessions/wc-t1-lead/restart', { action: 'stop', thread_id: 't1', restart_attempt: 'att-1' }, hubHeader);
    assert.equal(attemptOnStop.status, 400);

    const wrongAttempt = await api(env, 'POST', '/v1/sessions/wc-t1-lead/restart', { action: 'inspect', thread_id: 't1', restart_attempt: 'wrong' }, hubHeader);
    assert.equal(wrongAttempt.status, 409);

    const afterLog = await log(env);
    assert.equal(afterLog.slice(beforeLog.length).includes('kill-session'), false);
    assert.equal(env.instance.sessions['wc-t1-lead'].status, 'ready');
  } finally { await env.close(); }
});

test('exact stop pending with terminal still running and unsuccessful stop preserves pending submit state', async () => {
  const env = await service(await temp());
  try {
    await start(env, { role: 'lead', thread_id: 't2', token: 'tok-2', name: 'wc-t2-lead' });
    env.instance.pendingPastes.set('wc-t2-lead', 'pending-paste-text');
    env.instance.acceptedSubmits.set('wc-t2-lead', new Map([['sub-1', { turnEndSeq: 1 }]]));
    env.instance.sessions['wc-t2-lead'].restart_submit = { submit_id: 'rc-0', turn_start_seq: 0, turn_end_seq: null };

    // Terminal still running after kill-session -> state: running, submit state preserved
    env.instance.liveTmux = () => new Set(['wc-t2-lead']);
    const pending = await api(env, 'POST', '/v1/sessions/wc-t2-lead/restart', { action: 'stop', thread_id: 't2' }, hubHeader);
    assert.equal(pending.status, 200);
    assert.equal(pending.body.state, 'running');
    assert.equal(env.instance.sessions['wc-t2-lead'].status, 'ready');
    assert.equal(env.instance.pendingPastes.get('wc-t2-lead'), 'pending-paste-text');
    assert.equal(env.instance.acceptedSubmits.get('wc-t2-lead')?.get('sub-1')?.turnEndSeq, 1);

    // Tmux unavailable -> state: unknown, submit state preserved
    env.instance.liveTmux = () => null;
    const unknown = await api(env, 'POST', '/v1/sessions/wc-t2-lead/restart', { action: 'stop', thread_id: 't2' }, hubHeader);
    assert.equal(unknown.status, 200);
    assert.equal(unknown.body.state, 'unknown');
    assert.equal(env.instance.sessions['wc-t2-lead'].status, 'ready');
    assert.equal(env.instance.pendingPastes.get('wc-t2-lead'), 'pending-paste-text');
    assert.equal(env.instance.acceptedSubmits.get('wc-t2-lead')?.get('sub-1')?.turnEndSeq, 1);

    // Exact confirmed stop -> state: stopped, submit state cleared and persisted
    env.instance.liveTmux = () => new Set();
    const confirmed = await api(env, 'POST', '/v1/sessions/wc-t2-lead/restart', { action: 'stop', thread_id: 't2' }, hubHeader);
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.body.state, 'stopped');
    assert.equal(confirmed.body.session.status, 'stopped');
    assert.equal(env.instance.sessions['wc-t2-lead'].status, 'stopped');
    assert.equal(env.instance.pendingPastes.has('wc-t2-lead'), false);
    assert.equal(env.instance.acceptedSubmits.has('wc-t2-lead'), false);
    const persisted = JSON.parse(await fs.readFile(env.instance.sessionsPath, 'utf8'));
    assert.equal(persisted['wc-t2-lead'].status, 'stopped');
    assert.match(await log(env), /kill-session -t =wc-t2-lead/);
  } finally { await env.close(); }
});

test('retire while starting and delayed launch after retirement', async () => {
  const root = await temp();
  const env = await service(root);
  let releasePrep;
  try {
    let enterPrep;
    const prepEntered = new Promise(resolve => { enterPrep = resolve; });
    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => {
      enterPrep();
      await prepWait;
      return origPrepare(...args);
    };

    const worktree = path.join(root, 'work-t3-lead-2');
    await fs.mkdir(worktree, { recursive: true });
    const startReq = api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't3', token: 'tok-3',
      name: 'wc-t3-lead-2', worktree, restart_attempt: 'att-retire', model: 'm-rep',
    }, hubHeader);

    await Promise.race([
      prepEntered,
      startReq.then(result => assert.fail(`launch finished before preparation was held: ${result.status}`)),
    ]);

    env.instance.liveTmux = () => new Set();
    const retiring = await api(env, 'POST', '/v1/sessions/wc-t3-lead-2/restart', {
      action: 'retire', thread_id: 't3', restart_attempt: 'att-retire',
    }, hubHeader);
    assert.equal(retiring.status, 200);
    assert.equal(retiring.body.state, 'starting');

    releasePrep();
    const startRes = await startReq;
    assert.equal(startRes.status, 409);
    assert.equal(env.instance.sessions['wc-t3-lead-2'], undefined);

    const retired = await api(env, 'POST', '/v1/sessions/wc-t3-lead-2/restart', {
      action: 'retire', thread_id: 't3', restart_attempt: 'att-retire',
    }, hubHeader);
    assert.equal(retired.status, 200);
    assert.equal(retired.body.state, 'retired');

    // Delayed POST for the same retired replacement is fenced, even after reloading service
    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    await reloaded.init();
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't3', token: 'tok-3b', name: 'wc-t3-lead-2', worktree, restart_attempt: 'att-retire' }),
      err => err.status === 409
    );
    assert.equal(reloaded.sessions['wc-t3-lead-2'], undefined);
  } finally {
    releasePrep?.();
    await env.close();
  }
});

test('read-only inspect distinguishes preparation, running, and exit', async () => {
  const root = await temp();
  const env = await service(root);
  try {
    const absent = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(absent.status, 200);
    assert.equal(absent.body.state, 'absent');

    let releasePrep;
    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await prepWait; return origPrepare(...args); };

    const worktree = path.join(root, 'work-t4-lead-2');
    await fs.mkdir(worktree, { recursive: true });
    const startReq = api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't4', token: 'tok-4',
      name: 'wc-t4-lead-2', worktree, restart_attempt: 'att-4', model: 'claude-test-model',
    }, hubHeader);

    const deadline = Date.now() + 2000;
    while (!env.instance.startingNames.has('wc-t4-lead-2') && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 10));
    }

    const preparing = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(preparing.status, 200);
    assert.equal(preparing.body.state, 'starting');
    assert.equal(preparing.body.session, undefined);

    env.instance.liveTmux = () => new Set(['wc-t4-lead-2']);
    releasePrep();
    const startRes = await startReq;
    assert.equal(startRes.status, 201);

    const running = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(running.status, 200);
    assert.equal(running.body.state, 'running');
    assert.equal(running.body.session.name, 'wc-t4-lead-2');
    assert.equal(running.body.session.restart_attempt, 'att-4');
    assert.equal(running.body.session.cli, 'claude');
    assert.equal(running.body.session.model, 'claude-test-model');
    assert.ok(running.body.session.account);

    env.instance.liveTmux = () => new Set();
    const exited = await api(env, 'POST', '/v1/sessions/wc-t4-lead-2/restart', {
      action: 'inspect', thread_id: 't4', restart_attempt: 'att-4',
    }, hubHeader);
    assert.equal(exited.status, 200);
    assert.equal(exited.body.state, 'stopped');
    assert.equal(exited.body.session.name, 'wc-t4-lead-2');
  } finally { await env.close(); }
});

test('restart-context submit ignores connector-discarded events and locks duplicate receipt to matching forwarded boundary', async () => {
  const root = await temp();
  const svc = new MachineService({ stateDir: root, pasteSettleMs: 0 });
  const session = { name: 'wc-rc-lead', cli: 'codex', status: 'ready', thread_id: 't5', codex_thread_id: 'real-thread' };
  svc.sessions[session.name] = session;
  let rcPane = readyCodex;
  svc.tmux = args => { if (args[0] === 'paste-buffer') rcPane = '› [wc:context restart]\n'; if (args[0] === 'send-keys') rcPane = readyCodex; return { ok: true }; };
  svc.pane = () => rcPane;
  const events = [];
  svc.emitEvent = async event => events.push(event);
  const secret = path.join(root, 'secret');
  await fs.writeFile(secret, 'correct-secret');
  svc.config.secret_file = secret;
  const server = http.createServer((req, res) => svc.handle(req, res));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const post = async body => (await fetch(`http://127.0.0.1:${server.address().port}/v1/sessions/wc-rc-lead/submit`, {
    method: 'POST', headers: { ...hubHeader, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })).json();
  try {
    const first = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(first, { ok: true, turn_start_seq: 0 });

    // Connector-discarded terminal event (wrong codex thread-id) increments raw turn_end_seq
    // but must NOT establish a restart-context end boundary.
    const discarded = await svc.hook(session.name, { type: 'turn-ended', 'thread-id': 'other-thread' });
    assert.deepEqual(discarded, { ignored: true });
    assert.equal(session.turn_end_seq, 1);

    const dupAfterDiscard = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(dupAfterDiscard, { ok: true, duplicate: true, turn_start_seq: 0 });

    // Accepted forwarded terminal event establishes the matching boundary.
    const accepted = await svc.hook(session.name, { type: 'turn-ended', 'thread-id': 'real-thread' });
    assert.deepEqual(accepted, { ok: true });
    assert.equal(events.length, 1);
    assert.equal(events[0].turn_end_seq, 2);

    const dupAfterAccept = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(dupAfterAccept, { ok: true, duplicate: true, turn_start_seq: 0, turn_end_seq: 2 });

    // Subsequent turn end does not overwrite the earlier restart-context turn boundary.
    await svc.hook(session.name, { type: 'turn-ended', 'thread-id': 'real-thread' });
    assert.equal(events.length, 2);
    assert.equal(events[1].turn_end_seq, 3);

    const dupAfterLaterTurn = await post({ text: '[wc:context restart]', submit_id: 'rc-1', restart_context: true });
    assert.deepEqual(dupAfterLaterTurn, { ok: true, duplicate: true, turn_start_seq: 0, turn_end_seq: 2 });

    // Persisted across service reload
    const reloaded = new MachineService({ win: noWsl, stateDir: root, pasteSettleMs: 0 });
    reloaded.tmux = args => { if (args[0] === 'paste-buffer') rcPane = '› [wc:context restart]\n'; return { ok: true, stdout: '' }; };
    reloaded.pane = () => rcPane;
    await reloaded.init();
    assert.deepEqual(await reloaded.submit('wc-rc-lead', '[wc:context restart]', { submitId: 'rc-1', restartContext: true }), {
      ok: true, duplicate: true, turn_start_seq: 0, turn_end_seq: 2,
    });
  } finally {
    await closeHttpServer(server);
  }
});

test('retire fences launches immediately but awaits durable save across overlapping retire and inspect', async () => {
  const root = await temp();
  const env = await service(root);
  let releaseSave;
  try {
    env.instance.liveTmux = () => new Set();
    const worktree = path.join(root, 'work-t6-lead-2');
    await fs.mkdir(worktree, { recursive: true });

    const saveGate = new Promise(resolve => { releaseSave = resolve; });
    let markSaveStarted;
    const saveStarted = new Promise(resolve => { markSaveStarted = resolve; });
    let saveCalls = 0;
    const origPersist = env.instance.persistRetiredRestarts.bind(env.instance);
    env.instance.persistRetiredRestarts = async () => {
      saveCalls++;
      if (saveCalls === 1) {
        markSaveStarted();
        await saveGate;
      }
      return origPersist();
    };

    let settled1 = false;
    let settled2 = false;
    const retire1 = api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'retire', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader).then(res => { settled1 = true; return res; });
    await saveStarted;

    // Late launch is fenced immediately in memory while save is deferred.
    const lateStart = await api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't6', token: 'tok-6',
      name: 'wc-t6-lead-2', worktree, restart_attempt: 'att-defer',
    }, hubHeader);
    assert.equal(lateStart.status, 409);

    let markSecondEntered;
    const secondEntered = new Promise(resolve => { markSecondEntered = resolve; });
    const origEnsure = env.instance.ensureRetiredPersisted.bind(env.instance);
    env.instance.ensureRetiredPersisted = key => {
      const promise = origEnsure(key);
      markSecondEntered();
      return promise;
    };

    // Concurrent repeat retire and read-only inspect must not confirm 'retired' before durability completes.
    const retire2 = api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'retire', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader).then(res => { settled2 = true; return res; });
    await Promise.race([secondEntered, retire2, new Promise((_, reject) => setTimeout(() => reject(new Error('retire2 did not enter persistence')), 2000))]);

    const inspectPending = await api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'inspect', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader);
    assert.equal(inspectPending.status, 200);
    assert.equal(inspectPending.body.state, 'unknown');
    assert.equal(settled1, false);
    assert.equal(settled2, false);

    releaseSave();
    const [res1, res2] = await Promise.all([retire1, retire2]);
    assert.equal(res1.status, 200);
    assert.equal(res1.body.state, 'retired');
    assert.equal(res2.status, 200);
    assert.equal(res2.body.state, 'retired');
    assert.equal(saveCalls, 1);

    const inspectDone = await api(env, 'POST', '/v1/sessions/wc-t6-lead-2/restart', {
      action: 'inspect', thread_id: 't6', restart_attempt: 'att-defer',
    }, hubHeader);
    assert.equal(inspectDone.status, 200);
    assert.equal(inspectDone.body.state, 'retired');

    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    reloaded.liveTmux = () => new Set();
    await reloaded.init();
    assert.deepEqual(await reloaded.restartSession('wc-t6-lead-2', {
      action: 'inspect', thread_id: 't6', restart_attempt: 'att-defer',
    }), { state: 'retired' });
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't6', token: 'tok-6b', name: 'wc-t6-lead-2', worktree, restart_attempt: 'att-defer' }),
      err => err.status === 409
    );
  } finally { releaseSave?.(); await env.close(); }
});

test('failed first retire marker save keeps launch fenced, rejects overlapping/inspect confirmation, and succeeds on retry', async () => {
  const root = await temp();
  const env = await service(root);
  let rejectFirst;
  try {
    env.instance.liveTmux = () => new Set();
    const worktree = path.join(root, 'work-t7-lead-2');
    await fs.mkdir(worktree, { recursive: true });

    const firstGate = new Promise((_, reject) => { rejectFirst = reject; });
    let markFirstStarted;
    const firstStarted = new Promise(resolve => { markFirstStarted = resolve; });
    let saveCalls = 0;
    const origPersist = env.instance.persistRetiredRestarts.bind(env.instance);
    env.instance.persistRetiredRestarts = async () => {
      saveCalls++;
      if (saveCalls === 1) {
        markFirstStarted();
        return firstGate;
      }
      return origPersist();
    };

    const retire1 = api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'retire', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    await firstStarted;

    let markSecondEntered;
    const secondEntered = new Promise(resolve => { markSecondEntered = resolve; });
    const origEnsure = env.instance.ensureRetiredPersisted.bind(env.instance);
    env.instance.ensureRetiredPersisted = key => {
      const promise = origEnsure(key);
      markSecondEntered();
      return promise;
    };

    const retire2 = api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'retire', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    await Promise.race([secondEntered, retire2, new Promise((_, reject) => setTimeout(() => reject(new Error('retire2 did not enter persistence')), 2000))]);

    rejectFirst(new Error('disk write failed'));
    const [res1, res2] = await Promise.all([retire1, retire2]);
    assert.equal(res1.status, 500);
    assert.equal(res2.status, 500);
    assert.equal(saveCalls, 1);

    // Marker is not on disk yet, inspect does not return retired, and in-memory fence holds.
    await assert.rejects(fs.readFile(env.instance.retiredRestartsPath, 'utf8'), err => err.code === 'ENOENT');
    const inspectAfterFail = await api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'inspect', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(inspectAfterFail.status, 200);
    assert.equal(inspectAfterFail.body.state, 'unknown');

    const lateStart = await api(env, 'POST', '/v1/sessions', {
      role: 'lead', cli: 'claude', thread_id: 't7', token: 'tok-7',
      name: 'wc-t7-lead-2', worktree, restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(lateStart.status, 409);

    // Repeat retirement retries persistence and confirms retired once saved.
    const retry = await api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'retire', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(retry.status, 200);
    assert.equal(retry.body.state, 'retired');
    assert.equal(saveCalls, 2);

    const inspectAfterRetry = await api(env, 'POST', '/v1/sessions/wc-t7-lead-2/restart', {
      action: 'inspect', thread_id: 't7', restart_attempt: 'att-fail',
    }, hubHeader);
    assert.equal(inspectAfterRetry.status, 200);
    assert.equal(inspectAfterRetry.body.state, 'retired');

    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    reloaded.liveTmux = () => new Set();
    await reloaded.init();
    assert.deepEqual(await reloaded.restartSession('wc-t7-lead-2', {
      action: 'inspect', thread_id: 't7', restart_attempt: 'att-fail',
    }), { state: 'retired' });
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't7', token: 'tok-7b', name: 'wc-t7-lead-2', worktree, restart_attempt: 'att-fail' }),
      err => err.status === 409
    );
  } finally { rejectFirst?.(new Error('cleanup')); await env.close(); }
});

test('ordinary untagged start retry and cancellation stay compatible while restart-tagged incarnations enforce identity', async () => {
  const root = await temp();
  const env = await service(root);
  let releasePrep;
  try {
    // Legacy persisted record without role still allows ordinary untagged retry (201),
    // but rejects a restart-tagged request (409).
    env.instance.sessions['wc-legacy-worker'] = {
      name: 'wc-legacy-worker', cli: 'claude', thread_id: 'legacy-t', token: 'tok-leg', status: 'ready',
    };
    const legacyRetry = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-legacy-worker', role: 'worker', cli: 'claude', thread_id: 'legacy-t', token: 'tok-leg',
    }, hubHeader);
    assert.equal(legacyRetry.status, 201);
    assert.equal(legacyRetry.body.name, 'wc-legacy-worker');

    const taggedOnLegacy = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-legacy-worker', role: 'lead', cli: 'claude', thread_id: 'legacy-t', token: 'tok-leg', restart_attempt: 'att-leg',
    }, hubHeader);
    assert.equal(taggedOnLegacy.status, 409);

    // Restart-tagged existing session rejects untagged retry and mismatched restart_attempt (409),
    // while matching restart_attempt retries idempotently (201).
    const taggedWorktree = path.join(root, 'work-tagged');
    await fs.mkdir(taggedWorktree, { recursive: true });
    const taggedStart = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8',
      worktree: taggedWorktree, restart_attempt: 'att-8',
    }, hubHeader);
    assert.equal(taggedStart.status, 201);

    const untaggedOnTagged = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8', worktree: taggedWorktree,
    }, hubHeader);
    assert.equal(untaggedOnTagged.status, 409);

    const wrongAttemptOnTagged = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8',
      worktree: taggedWorktree, restart_attempt: 'att-other',
    }, hubHeader);
    assert.equal(wrongAttemptOnTagged.status, 409);

    const sameTaggedRetry = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t8-lead-2', role: 'lead', cli: 'claude', thread_id: 't8', token: 'tok-8',
      worktree: taggedWorktree, restart_attempt: 'att-8',
    }, hubHeader);
    assert.equal(sameTaggedRetry.status, 201);

    // Ordinary untagged in-flight start: tracks startingMeta for restart route validation,
    // allows untagged retry to join, rejects tagged retry (409), and returns 400 on ordinary cancellation.
    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await prepWait; return origPrepare(...args); };

    const ordinaryWorktree = path.join(root, 'work-ord');
    await fs.mkdir(ordinaryWorktree, { recursive: true });
    const first = api(env, 'POST', '/v1/sessions', {
      name: 'wc-ord-lead', role: 'lead', cli: 'claude', thread_id: 't-ord', token: 'tok-ord', worktree: ordinaryWorktree,
    }, hubHeader);
    const deadline = Date.now() + 2000;
    while (!env.instance.startingNames.has('wc-ord-lead') && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 10));
    }
    assert.ok(env.instance.startingNames.has('wc-ord-lead'));
    assert.equal(env.instance.startingMeta.get('wc-ord-lead')?.thread_id, 't-ord');

    const wrongThreadStop = await api(env, 'POST', '/v1/sessions/wc-ord-lead/restart', {
      action: 'stop', thread_id: 'wrong-thread',
    }, hubHeader);
    assert.equal(wrongThreadStop.status, 409);

    const taggedJoin = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-ord-lead', role: 'lead', cli: 'claude', thread_id: 't-ord', token: 'tok-ord',
      worktree: ordinaryWorktree, restart_attempt: 'att-ord',
    }, hubHeader);
    assert.equal(taggedJoin.status, 409);

    const untaggedJoin = api(env, 'POST', '/v1/sessions', {
      name: 'wc-ord-lead', role: 'lead', cli: 'claude', thread_id: 't-ord', token: 'tok-ord', worktree: ordinaryWorktree,
    }, hubHeader);
    releasePrep();
    const [firstRes, joinedRes] = await Promise.all([first, untaggedJoin]);
    assert.equal(firstRes.status, 201);
    assert.equal(joinedRes.status, 201);

    // Ordinary untagged cancellation returns 400.
    env.instance.cancelledStarts.add('wc-cancel-lead');
    const cancelled = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-cancel-lead', role: 'lead', cli: 'claude', thread_id: 't-cancel', token: 'tok-cancel', worktree: ordinaryWorktree,
    }, hubHeader);
    assert.equal(cancelled.status, 400);
    assert.equal(cancelled.body.error, 'session start was cancelled');
  } finally { releasePrep?.(); await env.close(); }
});

test('stale retire waking after gated save refuses different in-flight or started incarnation and keeps original durable fence', async () => {
  const root = await temp();
  const env = await service(root);
  let releaseSave1;
  let releaseSave2;
  let releasePrep;
  try {
    const worktree = path.join(root, 'work-t9-lead-2');
    await fs.mkdir(worktree, { recursive: true });

    let saveCalls = 0;
    let markSave1Started;
    const save1Started = new Promise(resolve => { markSave1Started = resolve; });
    const save1Gate = new Promise(resolve => { releaseSave1 = resolve; });
    let markSave2Started;
    const save2Started = new Promise(resolve => { markSave2Started = resolve; });
    const save2Gate = new Promise(resolve => { releaseSave2 = resolve; });
    const origPersist = env.instance.persistRetiredRestarts.bind(env.instance);
    env.instance.persistRetiredRestarts = async () => {
      saveCalls++;
      if (saveCalls === 1) {
        markSave1Started();
        await save1Gate;
      } else if (saveCalls === 2) {
        markSave2Started();
        await save2Gate;
      }
      return origPersist();
    };

    const prepWait = new Promise(resolve => { releasePrep = resolve; });
    const origPrepare = env.instance.prepareLaunch.bind(env.instance);
    env.instance.prepareLaunch = async (...args) => { await prepWait; return origPrepare(...args); };

    // Case 1: old attempt starts retiring while absent; during gated save, a different attempt enters start.
    const retireOld = api(env, 'POST', '/v1/sessions/wc-t9-lead-2/restart', {
      action: 'retire', thread_id: 't9', restart_attempt: 'att-old',
    }, hubHeader);
    await save1Started;

    const startNew = api(env, 'POST', '/v1/sessions', {
      name: 'wc-t9-lead-2', role: 'lead', cli: 'claude', thread_id: 't9', token: 'tok-new',
      worktree, restart_attempt: 'att-new',
    }, hubHeader);
    const deadline = Date.now() + 2000;
    while (!env.instance.startingNames.has('wc-t9-lead-2') && Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 10));
    }
    assert.ok(env.instance.startingNames.has('wc-t9-lead-2'));

    releaseSave1();
    const retireOldRes = await retireOld;
    assert.equal(retireOldRes.status, 409);
    assert.match(retireOldRes.body.error, /restart_attempt mismatch/);
    assert.equal(env.instance.cancelledStarts.has('wc-t9-lead-2'), false);

    releasePrep();
    const startNewRes = await startNew;
    assert.equal(startNewRes.status, 201);
    assert.equal(startNewRes.body.restart_attempt, 'att-new');
    assert.equal(env.instance.sessions['wc-t9-lead-2']?.restart_attempt, 'att-new');

    // Original fence is durably preserved, both in memory and after reload.
    const lateOldStart = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t9-lead-2', role: 'lead', cli: 'claude', thread_id: 't9', token: 'tok-old',
      worktree, restart_attempt: 'att-old',
    }, hubHeader);
    assert.equal(lateOldStart.status, 409);
    assert.match(lateOldStart.body.error, /retired/);

    const reloaded = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: await port() });
    reloaded.liveTmux = () => new Set();
    await reloaded.init();
    await assert.rejects(
      reloaded.start({ role: 'lead', cli: 'claude', thread_id: 't9', token: 'tok-old-2', name: 'wc-t9-lead-2', worktree, restart_attempt: 'att-old' }),
      err => err.status === 409 && /retired/.test(err.message)
    );

    // Case 2: during gated save, a nonmatching lead finishes starting (session exists) and an unmanaged tmux appears.
    const retireOther = api(env, 'POST', '/v1/sessions/wc-t10-lead-2/restart', {
      action: 'retire', thread_id: 't10', restart_attempt: 'att-10-old',
    }, hubHeader);
    await save2Started;

    const otherLeadStart = await api(env, 'POST', '/v1/sessions', {
      name: 'wc-t10-lead-2', role: 'lead', cli: 'claude', thread_id: 't10-other', token: 'tok-other',
      worktree,
    }, hubHeader);
    assert.equal(otherLeadStart.status, 201);

    releaseSave2();
    const retireOtherRes = await retireOther;
    assert.equal(retireOtherRes.status, 409);
    assert.match(retireOtherRes.body.error, /session identity mismatch/);
    assert.equal(env.instance.sessions['wc-t10-lead-2']?.thread_id, 't10-other');
    assert.equal(env.instance.sessions['wc-t10-lead-2']?.status, 'ready');
    assert.equal(env.instance.isDurablyRetired('wc-t10-lead-2', 't10', 'att-10-old'), true);

    // Case 3: unmanaged tmux session appears during gated save while no session/starting exists.
    let releaseSave3;
    const save3Gate = new Promise(resolve => { releaseSave3 = resolve; });
    let markSave3Started;
    const save3Started = new Promise(resolve => { markSave3Started = resolve; });
    env.instance.persistRetiredRestarts = async () => {
      markSave3Started();
      await save3Gate;
      return origPersist();
    };
    let liveSet = new Set();
    env.instance.liveTmux = () => liveSet;
    const retireUnmanaged = api(env, 'POST', '/v1/sessions/wc-t11-lead-2/restart', {
      action: 'retire', thread_id: 't11', restart_attempt: 'att-11-old',
    }, hubHeader);
    await save3Started;
    liveSet = new Set(['wc-t11-lead-2']);
    releaseSave3();
    const retireUnmanagedRes = await retireUnmanaged;
    assert.equal(retireUnmanagedRes.status, 409);
    assert.match(retireUnmanagedRes.body.error, /not a managed lead/);
    assert.equal(env.instance.isDurablyRetired('wc-t11-lead-2', 't11', 'att-11-old'), true);
  } finally {
    releaseSave1?.();
    releaseSave2?.();
    releasePrep?.();
    await env.close();
  }
});

test('codex hook-post subprocess preserves origin and hook_timing on direct POST and raw spool', async t => {
  const root = await temp();
  const state = path.join(root, 'state');
  const received = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      received.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
      res.writeHead(202);
      res.end();
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const listenPort = server.address().port;
  t.after(() => closeHttpServer(server));
  await write(path.join(state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: listenPort }));

  const threadId = '11111111-2222-4333-8444-555555555555';
  const turnId = '42';
  const hookPayload = JSON.stringify({ type: 'agent-turn-complete', 'thread-id': threadId, 'turn-id': turnId });
  const runBridge = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '../lib/hook-post.js'), state, 'tok', 'codex', 'wc-test-lead'], {
      stdio: ['pipe', 'ignore', 'inherit'],
      env: { ...process.env, WHEELCHAIR_ACCOUNT: 'acct-a', WHEELCHAIR_PANE_GENERATION: '1' },
    });
    trackChild(child);
    child.on('exit', resolve);
    child.on('error', reject);
    child.stdin.end(hookPayload);
  });

  // 1. Direct POST includes both origin and hook_timing
  assert.equal(await runBridge(), 0);
  assert.equal(received.length, 1);
  assert.deepEqual(received[0].body.origin, { account: 'acct-a', generation: 1 });
  assert.equal(received[0].body.hook_timing?.provider, 'codex');
  assert.equal(received[0].body.hook_timing?.provider_event, 'agent-turn-complete');
  assert.equal(received[0].body.hook_timing?.provider_thread_id, threadId);
  assert.equal(received[0].body.hook_timing?.provider_turn_id, turnId);

  // 2. Raw spool when service is unreachable includes both origin and hook_timing
  await closeHttpServer(server);
  assert.equal(await runBridge(), 0);
  const files = await fs.readdir(path.join(state, 'spool', 'events'));
  assert.equal(files.length, 1);
  const spooled = JSON.parse(await fs.readFile(path.join(state, 'spool', 'events', files[0]), 'utf8'));
  assert.equal(spooled.session, 'wc-test-lead');
  assert.deepEqual(spooled.origin, { account: 'acct-a', generation: 1 });
  assert.equal(spooled.hook_timing?.provider, 'codex');
  assert.equal(spooled.hook_timing?.provider_event, 'agent-turn-complete');
  assert.equal(spooled.hook_timing?.provider_thread_id, threadId);
  assert.equal(spooled.hook_timing?.provider_turn_id, turnId);
});

test('raw and spooled hooks carry origin stamps, prove legacy baseline, and pass model_evidence, quota fields, and pane_generation', async t => {
  const root = await temp();
  const codexHome = path.join(root, '.codex');
  const priorCodex = process.env.CODEX_HOME;
  process.env.CODEX_HOME = codexHome;
  t.after(() => { if (priorCodex === undefined) delete process.env.CODEX_HOME; else process.env.CODEX_HOME = priorCodex; });
  const rollout = path.join(codexHome, 'sessions', '2026', '12', '05', 'rollout-1-thread-1.jsonl');
  await write(rollout, '{"type":"session_meta"}\n');

  const hub = await hubServer();
  const env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
  const codexAdapter = require('../../connectors/codex/machine');
  const origOnTurnEnded = codexAdapter.onTurnEnded;
  t.after(async () => { codexAdapter.onTurnEnded = origOnTurnEnded; await env.close(); await hub.close(); });

  codexAdapter.onTurnEnded = async () => ({
    model_evidence: { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh' },
    reading: { at: '2026-12-05T00:00:00.000Z', five_hour: { used: 100, resets_at: '2026-12-05T05:00:00.000Z' }, week: null, quota_bucket: 'ordinary', ordinary_allowed: false },
  });

  const started = await start(env, { cli: 'codex', role: 'lead', token: 'alpha', model: 'gpt-5.4' });
  const session = env.instance.sessions[started.name];
  session.codex_thread_id = 'thread-1';
  session.source_transcript = rollout;
  assert.equal(session.pane_generation, 1);

  // 1. Direct live hook gets current account and generation.
  const direct = await api(env, 'POST', '/v1/agent/hooks', { type: 'turn-ended', transcript_path: rollout }, { 'x-wheelchair-session-token': 'alpha' });
  assert.equal(direct.status, 202);
  const directEv = JSON.parse(hub.calls.filter(c => c.path.endsWith('/events')).pop().body);
  assert.equal(directEv.pane_generation, 1);
  assert.deepEqual(directEv.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'default-gpt', generation: 1 });
  assert.equal(directEv.reading.quota_bucket, 'ordinary');
  assert.equal(directEv.reading.ordinary_allowed, false);
  assert.equal(session.source_effort, 'xhigh');

  // 2. Legacy raw spooled hook at gen 1 (no relaunch) with matching rollout is proven.
  const legacyGen1 = await env.instance.hook(session.name, { type: 'turn-ended', transcript_path: rollout }, { spooled: true, spooledAt: Date.now() });
  assert.equal(legacyGen1.event.pane_generation, 1);
  assert.deepEqual(legacyGen1.event.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'default-gpt', generation: 1 });

  // 3. Advance pane generation & relaunched_at:
  session.pane_generation = 2;
  session.account = 'other-gpt';
  session.account_dir = path.join(root, '.wheelchair', 'accounts', 'other-gpt');
  const otherRollout = path.join(session.account_dir, 'sessions', '2026', '12', '05', 'rollout-1-thread-1.jsonl');
  await write(otherRollout, '{"type":"session_meta"}\n');
  session.source_transcript = otherRollout;
  const relaunchedAt = Date.now();
  session.relaunched_at = new Date(relaunchedAt).toISOString();

  // Stamped raw spooled hook from gen 1 preserves its origin account & generation even after relaunch,
  // and its reading is tagged with the emitting account without overwriting the destination's last_reading.
  session.last_reading = { account: 'other-gpt', five_hour: { used: 10, resets_at: '2026-12-05T05:00:00.000Z' } };
  const stampedOld = await env.instance.hook(session.name, { type: 'turn-ended', origin: { account: 'default-gpt', generation: 1 } }, { spooled: true, spooledAt: relaunchedAt - 5000 });
  assert.equal(stampedOld.event.pane_generation, 1);
  assert.deepEqual(stampedOld.event.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'default-gpt', generation: 1 });
  assert.equal(stampedOld.event.reading.account, 'default-gpt');
  assert.equal(session.last_reading.account, 'other-gpt');
  assert.equal(session.last_reading.five_hour.used, 10);

  // Legacy raw spooled hook before relaunched_at is unproven -> model_evidence omitted.
  const legacyOld = await env.instance.hook(session.name, { type: 'turn-ended', transcript_path: otherRollout }, { spooled: true, spooledAt: relaunchedAt - 5000 });
  assert.equal(legacyOld.event.model_evidence, undefined);

  // Legacy raw spooled hook at/after relaunched_at with matching rollout is proven at gen 2.
  const legacyNew = await env.instance.hook(session.name, { type: 'turn-ended', transcript_path: otherRollout }, { spooled: true, spooledAt: relaunchedAt + 100 });
  assert.equal(legacyNew.event.pane_generation, 2);
  assert.deepEqual(legacyNew.event.model_evidence, { model: 'gpt-reserve', effort: 'low', source_effort: 'xhigh', account: 'other-gpt', generation: 2 });
});

test('protected submission boundary persists across restart and GET /submit/:id observes abort without hook', async t => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
  const codexAdapter = require('../../connectors/codex/machine');
  const origBoundary = codexAdapter.submissionBoundary;
  const origOutcome = codexAdapter.submissionOutcome;
  const origOnTurnEnded = codexAdapter.onTurnEnded;

  let boundaryCalls = 0;
  let outcomeState = 'running';
  codexAdapter.submissionBoundary = async (session, text, id) => {
    boundaryCalls++;
    session.protected_submit = { id, state: 'running', text, model: session.model, generation: session.pane_generation || 1, offset: 42 };
  };
  codexAdapter.submissionOutcome = async (session) => {
    if (!session.protected_submit) return null;
    return { id: session.protected_submit.id, state: outcomeState };
  };

  let env2 = null;
  t.after(async () => {
    codexAdapter.submissionBoundary = origBoundary;
    codexAdapter.submissionOutcome = origOutcome;
    codexAdapter.onTurnEnded = origOnTurnEnded;
    if (env2) await closeHttpServer(env2.server);
    await env.close();
    await hub.close();
  });

  const started = await start(env, { cli: 'codex', role: 'lead', token: 'alpha', model: 'gpt-5.4' });
  const session = env.instance.sessions[started.name];
  process.env.FAKE_SESSIONS = session.name;
  t.after(() => { delete process.env.FAKE_SESSIONS; });

  // 1. Submit with submit_id captures boundary and returns running submission.
  const sub = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'do work', submit_id: 'sub-1' }, hubHeader);
  assert.equal(sub.status, 200);
  assert.deepEqual(sub.body, { ok: true, submission: { id: 'sub-1', state: 'running' } });
  assert.equal(boundaryCalls, 1);
  assert.equal(session.protected_submit.id, 'sub-1');
  assert.equal(session.protected_submit.offset, 42);

  // Unknown submit ID returns 404.
  assert.equal((await api(env, 'GET', `/v1/sessions/${session.name}/submit/unknown-id`, undefined, hubHeader)).status, 404);
  const runningStatus = await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-1`, undefined, hubHeader);
  assert.equal(runningStatus.status, 200);
  assert.deepEqual(runningStatus.body, { submission: { id: 'sub-1', state: 'running' } });

  // Non-terminal onTurnEnded does NOT mark submission terminal.
  codexAdapter.onTurnEnded = async () => ({ submission: { id: 'sub-1', state: 'running' } });
  await env.instance.hook(session.name, { type: 'turn-ended' });
  assert.equal(session.accepted_submits['sub-1'].state, 'running');

  // 2. Restart machine service on the same stateDir.
  await closeHttpServer(env.instance.server);
  const listenPort = await port();
  env2 = new MachineService({ win: noWsl, stateDir: env.state, host: '127.0.0.1', port: listenPort });
  await env2.listen();
  const base2 = `http://127.0.0.1:${listenPort}`;
  const api2 = async (method, endpoint, body) => {
    const res = await fetch(`${base2}${endpoint}`, { method, headers: { 'content-type': 'application/json', ...hubHeader }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };

  // Duplicate submit after restart returns duplicate without re-typing.
  const dup = await api2('POST', `/v1/sessions/${session.name}/submit`, { text: 'do work', submit_id: 'sub-1' });
  assert.equal(dup.status, 200);
  assert.deepEqual(dup.body, { ok: true, duplicate: true, submission: { id: 'sub-1', state: 'running' } });
  assert.equal(boundaryCalls, 1);

  // Observe abort without hook via GET /submit/:id.
  outcomeState = 'aborted';
  const aborted = await api2('GET', `/v1/sessions/${session.name}/submit/sub-1`);
  assert.equal(aborted.status, 200);
  assert.deepEqual(aborted.body, { submission: { id: 'sub-1', state: 'aborted' } });
  assert.equal(env2.sessions[session.name].accepted_submits['sub-1'].state, 'aborted');
});

test('POST /v1/usage preserves quota_bucket and ordinary_allowed fields', async t => {
  const root = await temp();
  const env = await service(root, { pane: readyCodex });
  const codexAdapter = require('../../connectors/codex/machine');
  const origProbe = codexAdapter.usageProbe;
  t.after(async () => { codexAdapter.usageProbe = origProbe; await env.close(); });
  codexAdapter.usageProbe = async () => ({
    five_hour: { used: 25, resets_at: '2026-12-05T05:00:00.000Z' },
    week: { used: 10, resets_at: '2026-12-10T00:00:00.000Z' },
    quota_bucket: 'ordinary',
    ordinary_allowed: true,
  });
  const res = await api(env, 'POST', '/v1/usage', { account: 'default-gpt', cli: 'codex', dir: null }, hubHeader);
  assert.equal(res.status, 200);
  assert.equal(res.body.reading.quota_bucket, 'ordinary');
  assert.equal(res.body.reading.ordinary_allowed, true);
});

test('overlapping managed Send Now IDs reconcile independently and Enter-to-ack retry checks consumption', async t => {
  const root = await temp();
  const hub = await hubServer();
  const env = await service(root, { pane: readyCodex, config: { hub_url: hub.url } });
  const codexAdapter = require('../../connectors/codex/machine');
  const origBoundary = codexAdapter.submissionBoundary;
  const origOutcome = codexAdapter.submissionOutcome;
  const outcomes = new Map();
  let boundaryCount = 0;

  codexAdapter.submissionBoundary = async (session, text, id) => {
    boundaryCount++;
    session.protected_submit = { id, state: 'running', text, model: session.model, generation: session.pane_generation || 1, offset: boundaryCount * 10 };
  };
  codexAdapter.submissionOutcome = async (session) => {
    const id = session.protected_submit?.id;
    return id ? (outcomes.get(id) || { id, state: 'running' }) : null;
  };
  t.after(async () => {
    codexAdapter.submissionBoundary = origBoundary;
    codexAdapter.submissionOutcome = origOutcome;
    delete process.env.FAKE_SESSIONS;
    await env.close();
    await hub.close();
  });

  const started = await start(env, { cli: 'codex', role: 'lead', token: 'alpha', model: 'gpt-5.4' });
  const session = env.instance.sessions[started.name];
  process.env.FAKE_SESSIONS = session.name;

  // 1. Overlapping Send Now IDs: sub-1 followed by sub-2 before sub-1 finishes
  assert.equal((await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'first', submit_id: 'sub-1' }, hubHeader)).status, 200);
  assert.equal((await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'second', submit_id: 'sub-2', mid_turn: true }, hubHeader)).status, 200);
  assert.equal(session.protected_submit.id, 'sub-2');
  assert.ok(session.protected_submits['sub-1']);
  assert.ok(session.protected_submits['sub-2']);

  // sub-1 completes/aborts even though protected_submit now points to sub-2
  outcomes.set('sub-1', { id: 'sub-1', state: 'done' });
  const get1 = await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-1`, undefined, hubHeader);
  assert.deepEqual(get1.body, { submission: { id: 'sub-1', state: 'done' } });
  assert.equal(session.accepted_submits['sub-1'].state, 'done');
  assert.equal(session.protected_submits['sub-1'], undefined);
  assert.deepEqual((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-2`, undefined, hubHeader)).body, { submission: { id: 'sub-2', state: 'running' } });

  // 2. Enter-to-ack gap retry: consumed intent is NOT retyped; merely prepared unapplied intent IS submitted
  session.accepted_submits['sub-consumed'] = { id: 'sub-consumed', state: 'running', accepted: false, turnEndSeq: null, at: new Date().toISOString() };
  session.protected_submits['sub-consumed'] = { id: 'sub-consumed', state: 'running', offset: 99 };
  outcomes.set('sub-consumed', { id: 'sub-consumed', state: 'done' });
  const beforeConsumedCount = boundaryCount;
  const retryConsumed = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'already consumed', submit_id: 'sub-consumed' }, hubHeader);
  assert.equal(retryConsumed.status, 200);
  assert.deepEqual(retryConsumed.body, { ok: true, duplicate: true, submission: { id: 'sub-consumed', state: 'done' } });
  assert.equal(boundaryCount, beforeConsumedCount);

  session.accepted_submits['sub-unapplied'] = { id: 'sub-unapplied', state: 'running', accepted: false, turnEndSeq: null, at: new Date().toISOString() };
  session.protected_submits['sub-unapplied'] = { id: 'sub-unapplied', state: 'running', offset: 100 };
  outcomes.set('sub-unapplied', { id: 'sub-unapplied', state: 'running' });
  const retryUnapplied = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'not yet sent', submit_id: 'sub-unapplied' }, hubHeader);
  assert.equal(retryUnapplied.status, 200);
  assert.equal(retryUnapplied.body.duplicate, undefined);
  assert.equal(boundaryCount, beforeConsumedCount + 1);
  assert.equal(session.accepted_submits['sub-unapplied'].accepted, true);

  // 3. Unbound boundary created_at (ISO string) advances past millisecond tie before Enter
  let enterTime = 0;
  let boundCreatedAt = '';
  const origTmux = env.instance.tmux.bind(env.instance);
  env.instance.tmux = (args, opts) => {
    if (args[0] === 'send-keys' && args.includes('Enter')) enterTime = Date.now();
    return origTmux(args, opts);
  };
  codexAdapter.submissionBoundary = async (s, text, id) => {
    boundCreatedAt = new Date(Date.now() + 200).toISOString();
    s.protected_submit = { id, state: 'running', text, unbound: true, created_at: boundCreatedAt };
  };
  const unboundRes = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'first turn unbound', submit_id: 'sub-unbound' }, hubHeader);
  assert.equal(unboundRes.status, 200);
  assert.ok(enterTime > Date.parse(boundCreatedAt), `expected Enter (${enterTime}) > created_at (${boundCreatedAt})`);

  // 4. Unaccepted intent returns 'pending' on GET /submit/:id until consumed or acknowledged; tmux Enter rejection retires it
  session.accepted_submits['sub-pending'] = { id: 'sub-pending', state: 'running', accepted: false, turnEndSeq: null, at: new Date().toISOString() };
  session.protected_submits['sub-pending'] = { id: 'sub-pending', state: 'running', unbound: true, created_at: 1111 };
  outcomes.set('sub-pending', { id: 'sub-pending', state: 'running' });
  assert.deepEqual((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-pending`, undefined, hubHeader)).body, { submission: { id: 'sub-pending', state: 'pending' } });
  outcomes.set('sub-pending', { id: 'sub-pending', state: 'running', consumed: true });
  assert.deepEqual((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-pending`, undefined, hubHeader)).body, { submission: { id: 'sub-pending', state: 'running' } });
  assert.equal(session.accepted_submits['sub-pending'].accepted, true);

  // A failed Enter rolls back the protected boundary and retains the possible draft.
  env.instance.tmux = (args, opts) => (args[0] === 'send-keys' && args.includes('Enter')) ? { ok: false, status: 1, stdout: '', stderr: 'pane dead' } : origTmux(args, opts);
  codexAdapter.submissionBoundary = async (s, text, id) => {
    s.protected_submit = { id, state: 'running', text, unbound: true, created_at: Date.now() };
  };
  const rejectedEnter = await api(env, 'POST', `/v1/sessions/${session.name}/submit`, { text: 'enter fails', submit_id: 'sub-enter-fail' }, hubHeader);
  assert.equal(rejectedEnter.status, 409);
  assert.equal((await api(env, 'GET', `/v1/sessions/${session.name}/submit/sub-enter-fail`, undefined, hubHeader)).body.submission.state, 'pending');
  env.instance.tmux = origTmux;

  // 5. Startup-hook-proven conversation binds all pending unbound boundaries, preserving individual times
  const origOnTurnEnded = codexAdapter.onTurnEnded;
  t.after(() => { codexAdapter.onTurnEnded = origOnTurnEnded; });
  delete session.codex_thread_id;
  delete session.source_transcript;
  session.protected_submits = {
    'ub-1': { id: 'ub-1', unbound: true, created_at: 2001 },
    'ub-2': { id: 'ub-2', unbound: true, created_at: 2002 },
  };
  session.protected_submit = { id: 'ub-2', unbound: true, created_at: 2002 };
  codexAdapter.onTurnEnded = async (s) => {
    s.codex_thread_id = 'thread-bound';
    s.source_transcript = '/tmp/rollout-bound.jsonl';
    return {};
  };
  await env.instance.hook(session.name, { type: 'turn-ended' });
  assert.equal(session.protected_submits['ub-1'].unbound, false);
  assert.equal(session.protected_submits['ub-1'].thread_id, 'thread-bound');
  assert.equal(session.protected_submits['ub-1'].transcript_path, '/tmp/rollout-bound.jsonl');
  assert.equal(session.protected_submits['ub-1'].created_at, 2001);
  assert.equal(session.protected_submits['ub-2'].unbound, false);
  assert.equal(session.protected_submits['ub-2'].thread_id, 'thread-bound');
  assert.equal(session.protected_submits['ub-2'].created_at, 2002);
});

test('a delayed old session write cannot roll back a durably ready protected switch', async t => {
  const machine = Object.create(MachineService.prototype);
  machine.sessionsPath = path.join(await temp(), 'sessions.json');
  const lead = { account: 'source', switches: { recover: { state: 'running' } } };
  machine.sessions = { 'wc-fixture-lead': lead };
  const rename = fs.rename;
  let first = true;
  let entered;
  let release;
  const firstRename = new Promise(resolve => { entered = resolve; });
  const allowRename = new Promise(resolve => { release = resolve; });
  t.mock.method(fs, 'rename', async (from, to) => {
    if (to === machine.sessionsPath && first) {
      first = false;
      entered();
      await allowRename;
    }
    return rename(from, to);
  });

  const before = machine.persistSessions();
  await firstRename;
  lead.account = 'destination';
  lead.switches.recover.state = 'done';
  const ready = machine.persistSessions();
  let timeout;
  try {
    await Promise.race([ready, new Promise(resolve => { timeout = setTimeout(resolve, 1000); })]);
  } finally {
    clearTimeout(timeout);
    release();
  }
  await Promise.all([before, ready]);
  const disk = JSON.parse(await fs.readFile(machine.sessionsPath, 'utf8'));
  assert.equal(disk['wc-fixture-lead'].account, 'destination');
  assert.equal(disk['wc-fixture-lead'].switches.recover.state, 'done');
});

test('mock synchronization gate reports rejected and missing callbacks with operation diagnostics', async () => {
  const rejectedGate = createMockGate('env.instance.stop', { timeoutMs: 500 });
  const failingOp = Promise.reject(new Error('stop exploded'));
  failingOp.catch(() => {});
  await assert.rejects(
    rejectedGate.waitForReady(failingOp),
    /env\.instance\.stop: operation rejected before invoking mocked callback: stop exploded/,
  );

  const settledGate = createMockGate('env.instance.createWorktree', { timeoutMs: 500 });
  await assert.rejects(
    settledGate.waitForReady(Promise.resolve({ status: 400 })),
    /env\.instance\.createWorktree: operation settled before invoking mocked callback/,
  );

  const missingGate = createMockGate('env.instance.missingCallback', { timeoutMs: 60 });
  await assert.rejects(
    missingGate.waitForReady(new Promise(() => {})),
    /env\.instance\.missingCallback: timed out waiting for mocked callback after 60ms/,
  );
});
