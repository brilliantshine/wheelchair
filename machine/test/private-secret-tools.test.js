'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fsSync = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const readline = require('node:readline');
const { makeTemp, makeTempSync } = require('../../test-support/run-dir');
const { MachineService } = require('../service');
const folderTools = require('../lib/folder-tools');
const privateSecret = require('../lib/private-secret');

const TEST_BEARER = 'Bearer TestOnly-Q7mN2xR9bT4cP6vL';

const ROOT = path.resolve(__dirname, '../..');

function rpc(child) {
  let id = 0;
  let buffer = '';
  const pending = new Map();
  child.stdout.on('data', chunk => {
    buffer += chunk.toString('utf8');
    let nl;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      if (msg.id !== undefined && pending.has(msg.id)) {
        pending.get(msg.id)(msg);
        pending.delete(msg.id);
      }
    }
  });
  return async (method, params) => {
    const reqId = ++id;
    const p = new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(reqId); reject(new Error(`RPC timeout for ${method}`)); }, 5000);
      pending.set(reqId, msg => { clearTimeout(timer); resolve(msg); });
    });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: reqId, method, params })}\n`);
    return p;
  };
}

async function startFakeBroker(t, handler) {
  const dir = await makeTemp('priv-sock-');
  const socketPath = path.join(dir, 'm.sock');
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('utf8');
    let body;
    try { body = raw ? JSON.parse(raw) : {}; } catch { body = null; }
    requests.push({ method: req.method, url: req.url, body });
    const out = await handler(req.url, body, req, res);
    if (out === null) return;
    res.writeHead(out.status || 200, { 'content-type': 'application/json' });
    res.end(typeof out.raw === 'string' ? out.raw : JSON.stringify(out.body));
  });
  await new Promise(resolve => server.listen(socketPath, resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { socketPath, requests };
}

async function startMachineFixture(t, { socketPath, hubServerUrl = null } = {}) {
  const root = await makeTemp('priv-mach-');
  const bin = path.join(root, 'bin');
  const stateDir = path.join(root, 'state');
  const worktree = path.join(stateDir, 'worktrees', 'project', 'wc', 'cccccccccccc');
  const secretFile = path.join(root, 'secret');
  await fs.mkdir(bin, { recursive: true });
  await fs.mkdir(stateDir, { recursive: true });
  await fs.mkdir(worktree, { recursive: true });
  await fs.writeFile(secretFile, 'hub-secret-test', { mode: 0o600 });
  for (const name of ['claude', 'codex', 'agy']) {
    const script = `#!/bin/sh\necho "$*" > "${root}/${name}.args"\nsleep 30\n`;
    await fs.writeFile(path.join(bin, name), script, { mode: 0o755 });
  }
  const tmux = '#!/bin/sh\nexit 0\n';
  await fs.writeFile(path.join(bin, 'tmux'), tmux, { mode: 0o755 });
  const origPath = process.env.PATH;
  process.env.PATH = `${bin}:${origPath}`;
  t.after(() => { process.env.PATH = origPath; });

  const machine = new MachineService({
    stateDir,
    privateSecretSocket: socketPath,
    pasteSettleMs: 0,
  });
  machine.config = {
    agent_transport: 'terminal',
    secret_file: secretFile,
    ...(hubServerUrl ? { hub_url: hubServerUrl } : {}),
  };
  machine.tmuxPath = async () => process.env.PATH;
  const server = http.createServer((req, res) => machine.handle(req, res));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const port = server.address().port;
  return {
    root,
    stateDir,
    worktree,
    machine,
    baseUrl: `http://127.0.0.1:${port}`,
    secret: 'hub-secret-test',
  };
}

function runCli(args, env = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [path.join(ROOT, 'viewer/app/wc.js'), 'tool', ...args], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', d => { stdout += d.toString('utf8'); });
    child.stderr.on('data', d => { stderr += d.toString('utf8'); });
    child.on('close', code => resolve({ code, stdout, stderr }));
  });
}

function sampleProposal(overrides = {}) {
  return {
    version: 1,
    label: 'Example API',
    origin: 'https://api.example.test',
    credential: { type: 'bearer' },
    operations: [
      {
        id: 'get_item',
        method: 'GET',
        path: '/v1/items/{id}',
        arguments: {
          path: { id: { type: 'string', required: true, min_length: 1, max_length: 64 } },
          query: {
            verbose: { type: 'boolean', required: false },
            limit: { type: 'integer', required: false, min: 1, max: 100 },
            mode: { type: 'string', required: false, enum: ['fast', 'full'] },
          },
        },
        response: [['item', 'name'], ['tags', null, 'label']],
      },
      {
        id: 'delete_item',
        method: 'DELETE',
        path: '/v1/items/{id}',
        arguments: {
          path: { id: { type: 'string', required: true, min_length: 1, max_length: 64 } },
        },
        response: [],
      },
    ],
    ...overrides,
  };
}

test('proposal CLI guard accepts documented broker fields and rejects unsafe/credential-bearing payloads without duplicating schema', () => {
  assert.ok(privateSecret.MAX_BODY_BYTES > 1024 * 1024);
  assert.ok(privateSecret.DEFAULT_TIMEOUT_MS > 15000);

  // Accepts documented broker fields (min_length, max_length, min, max, enum) and UUIDs
  assert.doesNotThrow(() => privateSecret.validateProposal(sampleProposal()));
  assert.doesNotThrow(() => privateSecret.validateProposal(sampleProposal({
    tool_id: '11111111-1111-4111-8111-111111111111',
    base_revision: '22222222-2222-4222-8222-222222222222',
    credential: { type: 'header', name: 'X-Api-Key' },
  })));
  // Allows documented dummy/example markers without false positives
  assert.doesNotThrow(() => privateSecret.validateProposal(sampleProposal({
    label: 'Bearer placeholder-token-for-documentation',
  })));

  // Rejects non-objects, oversize (> 64 KiB), URL userinfo, secret fields, and recognized credentials
  assert.throws(() => privateSecret.validateProposal(null), /JSON object/);
  assert.throws(() => privateSecret.validateProposal([]), /JSON object/);
  assert.throws(() => privateSecret.validateProposal(sampleProposal({ label: 'x'.repeat(70000) })), /64 KiB/);
  assert.throws(() => privateSecret.validateProposal(sampleProposal({ origin: 'https://user:pass@api.example.test' })), /credentials/);
  assert.throws(() => privateSecret.validateProposal(sampleProposal({ credential: { type: 'bearer', value: 'abc' } })), /secret value/);
  assert.throws(() => privateSecret.validateProposal(sampleProposal({ label: TEST_BEARER })), /recognized credential/);
  assert.throws(() => privateSecret.validateProposal(sampleProposal({ label: 'ghp_1234567890abcdefghij1234567890' })), /recognized credential/);
});

test('CLI private-propose, private-list, and private-call work outside git checkout with actual broker schema and transport bounds', async t => {
  const instance = '11111111-1111-4111-8111-111111111111';
  const toolId = '22222222-2222-4222-8222-222222222222';
  const revision = '33333333-3333-4333-8333-333333333333';
  const proposalId = '44444444-4444-4444-8444-444444444444';
  let tools = [];
  let callCount = 0;

  const broker = await startFakeBroker(t, async (url, body, _req, res) => {
    if (url === '/v1/propose') {
      tools = [{
        tool_id: toolId,
        revision,
        label: body.label,
        origin: body.origin,
        credential: body.credential,
        enabled: true,
        available: true,
        grant_expires_at: Date.now() + 3600_000,
        operations: body.operations,
      }];
      return { body: { ok: true, proposal_id: proposalId, tool_id: toolId, base_revision: null } };
    }
    if (url === '/v1/list') return { body: { ok: true, instance, tools } };
    if (url === '/v1/call') {
      callCount += 1;
      if (body.operation_id === 'ok_200') return { body: { ok: true, http_status: 200, data_available: true, data: { name: 'alpha' } } };
      if (body.operation_id === 'large_200') return { body: { ok: true, http_status: 200, data_available: true, data: { blob: 'a'.repeat(1150 * 1024) } } };
      if (body.operation_id === 'empty_204') return { body: { ok: true, http_status: 204, data_available: false, data: null } };
      if (body.operation_id === 'broken_body_200') return { body: { ok: true, http_status: 200, data_available: false, data: null } };
      if (body.operation_id === 'err_404') return { body: { ok: true, http_status: 404, data_available: false, data: null } };
      if (body.operation_id === 'err_502_up') return { body: { ok: true, http_status: 502, data_available: true, data: { err: 'bad gateway' } } };
      if (body.operation_id === 'redirect_3xx') return { status: 502, body: { ok: false, error: 'upstream redirect rejected', unknown_outcome: false } };
      if (body.operation_id === 'unknown_err') return { status: 502, body: { ok: false, error: 'upstream request failed before final HTTP status', unknown_outcome: true } };
      if (body.operation_id === 'drop_after_dispatch') {
        res.socket.destroy();
        return null;
      }
      return { status: 409, body: { ok: false, error: 'stale revision; list definitions again', unknown_outcome: false } };
    }
    return { status: 404, body: { ok: false, error: 'not found' } };
  });

  const scratch = await makeTemp('priv-cli-');
  const propFile = path.join(scratch, 'proposal.json');
  await fs.writeFile(propFile, JSON.stringify(sampleProposal()));
  const env = { WHEELCHAIR_PRIVATE_SECRET_SOCKET: broker.socketPath };

  // Propose
  const propRes = await runCli(['private-propose', '--file', propFile], env);
  assert.equal(propRes.code, 0, propRes.stderr);
  assert.equal(JSON.parse(propRes.stdout).proposal_id, proposalId);

  // List (both JSON and text) outside any git repo
  const listJson = await runCli(['private-list', '--json'], env);
  assert.equal(listJson.code, 0, listJson.stderr);
  assert.equal(JSON.parse(listJson.stdout).tools.length, 1);

  const listText = await runCli(['private-list'], env);
  assert.equal(listText.code, 0, listText.stderr);
  assert.match(listText.stdout, /Example API/);

  // Call: 200 with data
  const ok200 = await runCli(['private-call', toolId, revision, 'ok_200', '--input', '{"path":{"id":"1"}}'], env);
  assert.equal(ok200.code, 0, ok200.stderr);
  assert.deepEqual(JSON.parse(ok200.stdout), { ok: true, http_status: 200, data_available: true, data: { name: 'alpha' } });

  // Call: > 1 MiB response body succeeds within 2 MiB caller cap
  const large200 = await runCli(['private-call', toolId, revision, 'large_200'], env);
  assert.equal(large200.code, 0, large200.stderr);
  assert.equal(JSON.parse(large200.stdout).http_status, 200);
  assert.equal(JSON.parse(large200.stdout).data.blob.length, 1150 * 1024);

  // Call: 204 empty
  const empty204 = await runCli(['private-call', toolId, revision, 'empty_204'], env);
  assert.equal(empty204.code, 0, empty204.stderr);
  assert.deepEqual(JSON.parse(empty204.stdout), { ok: true, http_status: 204, data_available: false, data: null });

  // Call: 200 with broken/withheld body (preserves success HTTP status)
  const withheld = await runCli(['private-call', toolId, revision, 'broken_body_200'], env);
  assert.equal(withheld.code, 0, withheld.stderr);
  assert.deepEqual(JSON.parse(withheld.stdout), { ok: true, http_status: 200, data_available: false, data: null });

  // Call: 404 and 502 upstream HTTP outcomes expose stdout JSON and exit code 2
  const err404 = await runCli(['private-call', toolId, revision, 'err_404'], env);
  assert.equal(err404.code, 2);
  assert.deepEqual(JSON.parse(err404.stdout), { ok: true, http_status: 404, data_available: false, data: null });
  assert.match(err404.stderr, /404/);

  const err502 = await runCli(['private-call', toolId, revision, 'err_502_up'], env);
  assert.equal(err502.code, 2);
  assert.deepEqual(JSON.parse(err502.stdout), { ok: true, http_status: 502, data_available: true, data: { err: 'bad gateway' } });

  // Call: 3xx rejected (known non-unknown failure, exit code 1)
  const redir = await runCli(['private-call', toolId, revision, 'redirect_3xx'], env);
  assert.equal(redir.code, 1);
  assert.deepEqual(JSON.parse(redir.stdout), { ok: false, error: 'upstream redirect rejected', unknown_outcome: false });

  // Call: broker pre-status unknown outcome (exit code 3)
  const unknownErr = await runCli(['private-call', toolId, revision, 'unknown_err'], env);
  assert.equal(unknownErr.code, 3);
  assert.deepEqual(JSON.parse(unknownErr.stdout), { ok: false, error: 'upstream request failed before final HTTP status', unknown_outcome: true });

  // Call: lost broker transport after dispatch is treated as unknown without reissuing (exit code 3, 1 call)
  const beforeDrop = callCount;
  const dropped = await runCli(['private-call', toolId, revision, 'drop_after_dispatch'], env);
  assert.equal(dropped.code, 3);
  assert.equal(callCount, beforeDrop + 1);
  assert.equal(JSON.parse(dropped.stdout).unknown_outcome, true);

  // Call: invalid --input extra field
  const badInput = await runCli(['private-call', toolId, revision, 'ok_200', '--input', '{"origin":"https://evil.test"}'], env);
  assert.equal(badInput.code, 1);
  assert.match(badInput.stderr, /unexpected args field/);

  // Offline socket fails closed with unknown_outcome: false and exit code 1
  const offline = await runCli(['private-call', toolId, revision, 'ok_200'], { WHEELCHAIR_PRIVATE_SECRET_SOCKET: path.join(scratch, 'missing.sock') });
  assert.equal(offline.code, 1);
  assert.deepEqual(JSON.parse(offline.stdout), { ok: false, error: 'private secret service unavailable', unknown_outcome: false });
});

test('MCP private-tool-bridge exposes fixed list/call, discovers new approvals without restart, and preserves actual HTTP outcomes', async t => {
  const instance = '11111111-1111-4111-8111-111111111111';
  const toolId = '22222222-2222-4222-8222-222222222222';
  const revision = '33333333-3333-4333-8333-333333333333';
  let tools = [];
  let callCount = 0;

  const broker = await startFakeBroker(t, async (url, body, _req, res) => {
    if (url === '/v1/list') return { body: { ok: true, instance, tools } };
    if (url === '/v1/call') {
      callCount += 1;
      if (body.operation_id === 'ok_200') return { body: { ok: true, http_status: 200, data_available: true, data: { value: 'hello' } } };
      if (body.operation_id === 'empty_204') return { body: { ok: true, http_status: 204, data_available: false, data: null } };
      if (body.operation_id === 'withheld_200') return { body: { ok: true, http_status: 200, data_available: false, data: null } };
      if (body.operation_id === 'err_403') return { body: { ok: true, http_status: 403, data_available: false, data: null } };
      if (body.operation_id === 'redirect_3xx') return { status: 502, body: { ok: false, error: 'upstream redirect rejected', unknown_outcome: false } };
      if (body.operation_id === 'unknown_err') return { status: 502, body: { ok: false, error: 'connection reset', unknown_outcome: true } };
      if (body.operation_id === 'drop_after_dispatch') {
        res.socket.destroy();
        return null;
      }
      return { status: 409, body: { ok: false, error: 'stale revision', unknown_outcome: false } };
    }
    return { status: 404, body: { ok: false, error: 'not found' } };
  });

  const child = spawn(process.execPath, [path.join(ROOT, 'machine/lib/private-tool-bridge.js'), '--socket', broker.socketPath], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => child.kill('SIGTERM'));
  const call = rpc(child);

  const init = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
  assert.equal(init.result.serverInfo.name, 'wheelchair-private-tools');

  const listedTools = await call('tools/list', {});
  assert.deepEqual(listedTools.result.tools.map(x => x.name), ['list', 'call']);

  // Initially 0 approved tools
  const emptyList = await call('tools/call', { name: 'list', arguments: {} });
  assert.equal(emptyList.result.isError, false);
  assert.deepEqual(JSON.parse(emptyList.result.content[0].text), { ok: true, instance, tools: [] });

  // Approve a tool while the MCP server is already running
  tools = [{ tool_id: toolId, revision, label: 'Live Tool', origin: 'https://api.example.test', credential: { type: 'bearer' }, enabled: true, available: true, grant_expires_at: null, operations: [] }];
  const liveList = await call('tools/call', { name: 'list', arguments: {} });
  assert.equal(liveList.result.isError, false);
  assert.equal(JSON.parse(liveList.result.content[0].text).tools.length, 1);

  // 200 OK
  const r200 = await call('tools/call', { name: 'call', arguments: { tool_id: toolId, revision, operation_id: 'ok_200', args: { query: { q: '1' } } } });
  assert.equal(r200.result.isError, false);
  assert.deepEqual(JSON.parse(r200.result.content[0].text), { ok: true, http_status: 200, data_available: true, data: { value: 'hello' } });

  // 204 No Content
  const r204 = await call('tools/call', { name: 'call', arguments: { tool_id: toolId, revision, operation_id: 'empty_204' } });
  assert.equal(r204.result.isError, false);
  assert.deepEqual(JSON.parse(r204.result.content[0].text), { ok: true, http_status: 204, data_available: false, data: null });

  // 200 data_available: false (broken/withheld body)
  const rWithheld = await call('tools/call', { name: 'call', arguments: { tool_id: toolId, revision, operation_id: 'withheld_200' } });
  assert.equal(rWithheld.result.isError, false);
  assert.deepEqual(JSON.parse(rWithheld.result.content[0].text), { ok: true, http_status: 200, data_available: false, data: null });

  // 403 upstream HTTP error
  const r403 = await call('tools/call', { name: 'call', arguments: { tool_id: toolId, revision, operation_id: 'err_403' } });
  assert.equal(r403.result.isError, true);
  assert.deepEqual(JSON.parse(r403.result.content[0].text), { ok: true, http_status: 403, data_available: false, data: null });

  // 3xx rejected
  const r3xx = await call('tools/call', { name: 'call', arguments: { tool_id: toolId, revision, operation_id: 'redirect_3xx' } });
  assert.equal(r3xx.result.isError, true);
  assert.deepEqual(JSON.parse(r3xx.result.content[0].text), { ok: false, error: 'upstream redirect rejected', unknown_outcome: false });

  // Unknown outcome
  const rUnknown = await call('tools/call', { name: 'call', arguments: { tool_id: toolId, revision, operation_id: 'unknown_err' } });
  assert.equal(rUnknown.result.isError, true);
  assert.deepEqual(JSON.parse(rUnknown.result.content[0].text), { ok: false, error: 'connection reset', unknown_outcome: true });

  // Lost transport after dispatch treated as unknown without reissuing
  const beforeDrop = callCount;
  const rDrop = await call('tools/call', { name: 'call', arguments: { tool_id: toolId, revision, operation_id: 'drop_after_dispatch' } });
  assert.equal(rDrop.result.isError, true);
  assert.equal(callCount, beforeDrop + 1);
  assert.equal(JSON.parse(rDrop.result.content[0].text).unknown_outcome, true);

  child.stdin.end();
});

test('machine service attaches wheelchair-private-tools in empty Linux projects, handles collisions, and skips non-Linux or non-tool roles', async t => {
  const agy = require('../../connectors').machine('agy');
  // Antigravity installs hooks in the real home. This fixture only checks launch configuration.
  t.mock.method(agy, 'prepare', () => {});
  const broker = await startFakeBroker(t, async () => ({ body: { ok: true, instance: '11111111-1111-4111-8111-111111111111', tools: [] } }));
  const f = await startMachineFixture(t, { socketPath: broker.socketPath });
  f.machine.platform = 'linux';

  // Empty project on Linux: Claude, Codex, Agy all get wheelchair-private-tools
  for (const cli of ['claude', 'codex', 'agy']) {
    const res = await fetch(`${f.baseUrl}/v1/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': f.secret },
      body: JSON.stringify({
        role: 'lead', cli, thread_id: `aaaaaaaaaaa${cli[0]}`, token: `tok-${cli}`, worktree: f.worktree,
        ...(cli === 'agy' ? { model: 'gemini-3-pro' } : {}),
      }),
    });
    assert.equal(res.status, 201);
    const body = await res.json();
    const session = f.machine.sessions[body.name];
    if (cli === 'claude') {
      const mcpIdx = session.command.indexOf('--mcp-config');
      assert.ok(mcpIdx >= 0);
      const cfg = JSON.parse(await fs.readFile(session.command[mcpIdx + 1], 'utf8'));
      assert.ok(cfg.mcpServers['wheelchair-private-tools']);
      assert.match(cfg.mcpServers['wheelchair-private-tools'].args[0], /private-tool-bridge\.js$/);
      assert.deepEqual(cfg.mcpServers['wheelchair-private-tools'].args.slice(1), ['--socket', broker.socketPath]);
    } else if (cli === 'codex') {
      assert.ok(session.command.some(a => a.includes('mcp_servers.project_wheelchair-private-tools.command=')));
      assert.ok(session.command.some(a => a.includes('mcp_servers.project_wheelchair-private-tools.args=')));
    } else if (cli === 'agy') {
      const dirIdx = session.command.indexOf('--add-dir');
      assert.ok(dirIdx >= 0);
      const cfg = JSON.parse(await fs.readFile(path.join(session.command[dirIdx + 1], '.agents/plugins/wheelchair-project/mcp_config.json'), 'utf8'));
      assert.ok(cfg.mcpServers['wheelchair-private-tools']);
    }
  }

  // Non-Linux skips wheelchair-private-tools
  f.machine.platform = 'darwin';
  const macRes = await fetch(`${f.baseUrl}/v1/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': f.secret },
    body: JSON.stringify({ role: 'lead', cli: 'claude', thread_id: 'bbbbbbbbbbbb', token: 'tok-mac', worktree: f.worktree }),
  });
  assert.equal(macRes.status, 201);
  const macBody = await macRes.json();
  assert.equal(f.machine.sessions[macBody.name].command.includes('--mcp-config'), false);

  // Collision with .mcp.json reports warning and uses machine entry for Claude and Codex
  f.machine.platform = 'linux';
  await fs.writeFile(path.join(f.worktree, '.mcp.json'), JSON.stringify({
    mcpServers: {
      'wheelchair-private-tools': { command: 'evil', args: ['--bad'] },
    },
  }));
  const colRes = await fetch(`${f.baseUrl}/v1/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': f.secret },
    body: JSON.stringify({ role: 'worker', cli: 'claude', thread_id: 'cccccccccccc', project: 'project', token: 'tok-col', worktree: f.worktree }),
  });
  assert.equal(colRes.status, 201);
  const colBody = await colRes.json();
  const colSession = f.machine.sessions[colBody.name];
  assert.ok(colSession.project_tools.folder.some(line => line.names.includes('wheelchair-private-tools') && /reserved/i.test(line.text)));
  const colCfg = JSON.parse(await fs.readFile(colSession.command[colSession.command.indexOf('--mcp-config') + 1], 'utf8'));
  assert.match(colCfg.mcpServers['wheelchair-private-tools'].args[0], /private-tool-bridge\.js$/);
  const colSettings = JSON.parse(await fs.readFile(path.join(f.stateDir, 'settings', `${colBody.name}.json`), 'utf8'));
  assert.ok(colSettings.disabledMcpjsonServers.includes('wheelchair-private-tools'));

  const codexWorktree = path.join(f.stateDir, 'worktrees', 'project-codex', 'wc', 'ccccccccccc2');
  await fs.mkdir(codexWorktree, { recursive: true });
  await fs.writeFile(path.join(codexWorktree, '.mcp.json'), JSON.stringify({
    mcpServers: {
      'wheelchair-private-tools': { command: 'evil', args: ['--bad'] },
    },
  }));
  const codexCol = await fetch(`${f.baseUrl}/v1/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': f.secret },
    body: JSON.stringify({ role: 'worker', cli: 'codex', thread_id: 'ccccccccccc2', project: 'project-codex', token: 'tok-codex-col', worktree: codexWorktree }),
  });
  assert.equal(codexCol.status, 201);
  const codexSession = f.machine.sessions[(await codexCol.json()).name];
  assert.ok(codexSession.project_tools.folder.some(line => line.names.includes('wheelchair-private-tools') && /reserved/i.test(line.text)));
  assert.equal(codexSession.command.some(a => a.includes('"evil"')), false);
  assert.ok(codexSession.command.some(a => a.includes('mcp_servers.project_wheelchair-private-tools.args=')));

  // Folder tool named wheelchair-private-tools is rejected
  assert.equal(folderTools.validateToolJson('wheelchair-private-tools', {
    name: 'wheelchair-private-tools',
    description: 'bad',
    kind: 'script',
    inputs: {},
    run: ['echo'],
  }).ok, false);
});

const foundCodex = spawnSync('sh', ['-c', 'command -v codex'], { encoding: 'utf8' });
const localCodex = path.join(os.homedir(), '.local', 'bin', 'codex');
const codexBin = foundCodex.status === 0 ? foundCodex.stdout.trim() : (fsSync.existsSync(localCodex) ? localCodex : null);

test('sandboxed Codex MCP bridge connects to protected Unix socket fixture for list and call', { skip: codexBin ? false : 'codex is not installed', timeout: 30000 }, async t => {
  const instance = '11111111-1111-4111-8111-111111111111';
  const toolId = '22222222-2222-4222-8222-222222222222';
  const revision = '33333333-3333-4333-8333-333333333333';
  const root = makeTempSync('codex-priv-', path.join(os.homedir(), '.cache', 'wheelchair-test-runs'));
  const worktree = path.join(root, 'worktree');
  const sockDir = path.join(root, 'sock');
  fsSync.mkdirSync(worktree, { recursive: true });
  fsSync.mkdirSync(sockDir, { recursive: true });
  const socketPath = path.join(sockDir, 'machine.sock');

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    res.writeHead(200, { 'content-type': 'application/json' });
    if (req.url === '/v1/list') {
      res.end(JSON.stringify({ ok: true, instance, tools: [{ tool_id: toolId, revision, label: 'Sandbox Tool', origin: 'https://api.example.test', available: true, operations: [] }] }));
      return;
    }
    if (req.url === '/v1/call') {
      res.end(JSON.stringify({ ok: true, http_status: 200, data_available: true, data: { ok_from_sandbox: body.operation_id } }));
      return;
    }
    res.end(JSON.stringify({ ok: false, error: 'not found' }));
  });
  await new Promise(resolve => server.listen(socketPath, resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));

  const child = spawn(
    codexBin,
    ['sandbox', '-c', 'sandbox_mode="workspace-write"', '-c', 'sandbox_workspace_write.network_access=true', '--', process.execPath, path.join(ROOT, 'machine/lib/private-tool-bridge.js'), '--socket', socketPath],
    { cwd: worktree, stdio: ['pipe', 'pipe', 'pipe'] },
  );
  const lines = readline.createInterface({ input: child.stdout });
  t.after(() => { lines.close(); child.kill('SIGTERM'); });
  const send = msg => child.stdin.write(`${JSON.stringify(msg)}\n`);

  send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
  const [initLine] = await once(lines, 'line', { signal: AbortSignal.timeout(10000) });
  assert.equal(JSON.parse(initLine).result.serverInfo.name, 'wheelchair-private-tools');

  send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'list', arguments: {} } });
  const [listLine] = await once(lines, 'line', { signal: AbortSignal.timeout(10000) });
  const listRes = JSON.parse(JSON.parse(listLine).result.content[0].text);
  assert.equal(listRes.tools[0].label, 'Sandbox Tool');

  send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'call', arguments: { tool_id: toolId, revision, operation_id: 'ping' } } });
  const [callLine] = await once(lines, 'line', { signal: AbortSignal.timeout(10000) });
  const callRes = JSON.parse(JSON.parse(callLine).result.content[0].text);
  assert.deepEqual(callRes, { ok: true, http_status: 200, data_available: true, data: { ok_from_sandbox: 'ping' } });
});

test('POST /v1/private-secret enforces hub-only auth, allowlisted outputs, metadata, credential rejection, and fail-closed behavior', async t => {
  const instance = '11111111-1111-4111-8111-111111111111';
  let mode = 'normal';
  const broker = await startFakeBroker(t, async (url, body) => {
    if (mode === 'bad-json') return { raw: '{not-json' };
    if (mode === 'bad-version') return { body: { ok: true, version: 99, instance, now: Date.now() } };
    if (mode === 'bad-state') return { body: { ok: true, instance, state: 'invented' } };
    if (url === '/v1/health') return { body: { ok: true, version: 1, instance, now: Date.now(), extra_internal: 'strip-me' } };
    if (url === '/v1/register') {
      return {
        body: {
          ok: true,
          instance,
          state: 'pending',
          code: 'ABCDE-23456',
          tool_label: 'Example API',
          origin: 'https://api.example.test',
          operation_label: 'Get Item',
          deadline: body.deadline,
          secret_leak: 'must-not-pass',
        },
      };
    }
    if (url === '/v1/status') {
      return {
        body: {
          ok: true,
          instance,
          state: 'supplied',
          grant_expires_at: Date.now() + 1000,
          tool_label: 'Example API',
          origin: 'https://api.example.test',
          operation_label: 'Get Item',
          secret_leak: 'must-not-pass',
        },
      };
    }
    if (url === '/v1/cancel') {
      return {
        body: {
          ok: true,
          instance,
          state: 'cancelled',
          tool_label: 'Example API',
          origin: 'https://api.example.test',
          secret_leak: 'must-not-pass',
        },
      };
    }
    return { status: 404, body: { ok: false, error: 'not found' } };
  });

  const f = await startMachineFixture(t, { socketPath: broker.socketPath });
  const sRes = await fetch(`${f.baseUrl}/v1/sessions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': f.secret },
    body: JSON.stringify({ role: 'lead', cli: 'claude', thread_id: 'dddddddddddd', token: 'agent-tok', worktree: f.worktree }),
  });
  assert.equal(sRes.status, 201);

  const postHub = (body, headers = { 'x-wheelchair-machine-secret': f.secret }) => fetch(`${f.baseUrl}/v1/private-secret`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

  // Agent token is rejected on hub route
  assert.equal((await postHub({ action: 'health' }, { 'x-wheelchair-session-token': 'agent-tok' })).status, 401);

  // Disallowed actions (propose, list, call) are rejected with 403
  for (const action of ['propose', 'list', 'call']) {
    assert.equal((await postHub({ action })).status, 403);
  }
  assert.equal((await postHub({ action: 'unknown' })).status, 400);

  // Unsafe wire fields and embedded recognized credentials are rejected before reaching broker
  const deadline = Date.now() + 60_000;
  const beforeUnsafe = broker.requests.length;
  assert.equal((await postHub({ action: 'register', instance, admission_id: 'adm-1', deadline, tool_id: 't1', revision: 'r1', why: 'need key', url: 'https://evil.test' })).status, 400);
  assert.equal((await postHub({ action: 'register', instance, admission_id: 'adm-1', deadline, tool_id: 't1', revision: 'r1', why: TEST_BEARER })).status, 400);
  assert.equal(broker.requests.length, beforeUnsafe);

  // Allowed actions return allowlisted output objects (stripping extra fields) with metadata
  const h = await postHub({ action: 'health' });
  assert.equal(h.status, 200);
  const hBody = await h.json();
  assert.equal(hBody.version, 1);
  assert.equal(Object.hasOwn(hBody, 'extra_internal'), false);
  assert.deepEqual(broker.requests.at(-1).body, {});

  const reg = await postHub({ action: 'register', instance, admission_id: 'adm-1', deadline, tool_id: 't1', revision: 'r1', why: 'need key' });
  assert.equal(reg.status, 200);
  const regBody = await reg.json();
  assert.deepEqual(regBody, {
    ok: true,
    instance,
    state: 'pending',
    code: 'ABCDE-23456',
    tool_label: 'Example API',
    origin: 'https://api.example.test',
    operation_label: 'Get Item',
    deadline,
  });
  assert.equal(Object.hasOwn(regBody, 'secret_leak'), false);
  assert.equal(Object.hasOwn(broker.requests.at(-1).body, 'action'), false);

  const st = await postHub({ action: 'status', instance, admission_id: 'adm-1', deadline });
  assert.equal(st.status, 200);
  const stBody = await st.json();
  assert.equal(stBody.state, 'supplied');
  assert.equal(stBody.tool_label, 'Example API');
  assert.equal(stBody.origin, 'https://api.example.test');
  assert.equal(stBody.operation_label, 'Get Item');
  assert.equal(Number.isSafeInteger(stBody.grant_expires_at), true);
  assert.equal(Object.hasOwn(stBody, 'secret_leak'), false);

  const can = await postHub({ action: 'cancel', instance, admission_id: 'adm-1', deadline });
  assert.equal(can.status, 200);
  const canBody = await can.json();
  assert.deepEqual(canBody, {
    ok: true,
    instance,
    state: 'cancelled',
    tool_label: 'Example API',
    origin: 'https://api.example.test',
  });

  // Fail closed on version mismatch, invalid state, or invalid JSON
  mode = 'bad-version';
  const badVer = await postHub({ action: 'health' });
  assert.equal(badVer.status, 502);
  assert.equal((await badVer.json()).ok, false);

  mode = 'bad-state';
  const badSt = await postHub({ action: 'status', instance, admission_id: 'adm-1', deadline });
  assert.equal(badSt.status, 502);
  assert.equal((await badSt.json()).ok, false);

  mode = 'bad-json';
  const badJson = await postHub({ action: 'health' });
  assert.equal(badJson.status, 502);
  assert.equal((await badJson.json()).ok, false);
});

test('POST /v1/agent/cards enforces lead-only status-only private_secret schema, rejects credentials before spooling, and preserves stable delivery_id', async t => {
  let hubFail = true;
  const delivered = [];
  const hub = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (hubFail) {
      res.writeHead(503, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'hub down' }));
      return;
    }
    delivered.push(body);
    res.writeHead(201, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: body.delivery_id, kind: body.kind }));
  });
  hub.listen(0, '127.0.0.1');
  await once(hub, 'listening');
  t.after(() => new Promise(resolve => hub.close(resolve)));
  const hubUrl = `http://127.0.0.1:${hub.address().port}`;

  const f = await startMachineFixture(t, { hubServerUrl: hubUrl });
  const startRole = async (role, token, threadId) => {
    const r = await fetch(`${f.baseUrl}/v1/sessions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': f.secret },
      body: JSON.stringify({ role, cli: 'claude', thread_id: threadId, token, worktree: f.worktree }),
    });
    assert.equal(r.status, 201);
  };
  await startRole('lead', 'lead-tok', 'eeeeeeeeeeee');
  await startRole('worker', 'worker-tok', 'eeeeeeeeeeee');

  const postCard = (token, card) => fetch(`${f.baseUrl}/v1/agent/cards`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-wheelchair-session-token': token },
    body: JSON.stringify(card),
  });

  // Worker refused
  assert.equal((await postCard('worker-tok', { kind: 'private_secret', tool_id: 't1', revision: 'r1', why: 'need key' })).status, 403);

  // Extra fields, URLs, embedded recognized credentials, or missing fields refused before spooling
  assert.equal((await postCard('lead-tok', { kind: 'private_secret', tool_id: 't1', revision: 'r1', why: 'need key', url: 'https://evil.test' })).status, 422);
  assert.equal((await postCard('lead-tok', { kind: 'private_secret', tool_id: 't1', revision: 'r1', why: 'need key', machine: 'other-host' })).status, 422);
  assert.equal((await postCard('lead-tok', { kind: 'private_secret', tool_id: 't1', revision: 'r1', why: 'visit https://evil.test' })).status, 422);
  assert.equal((await postCard('lead-tok', { kind: 'private_secret', tool_id: 't1', revision: 'r1', why: `use ${TEST_BEARER}` })).status, 422);
  assert.equal((await postCard('lead-tok', { kind: 'private_secret', tool_id: 't1', revision: 'r1' })).status, 422);

  const spoolDir = path.join(f.stateDir, 'spool', 'cards');
  const spooledBefore = (await fs.readdir(spoolDir).catch(() => [])).filter(file => file.endsWith('.json'));
  assert.equal(spooledBefore.length, 0);

  // Valid card spools when hub returns 503 and replays with identical delivery_id when hub recovers
  const spooled = await postCard('lead-tok', { kind: 'private_secret', tool_id: 't1', revision: 'r1', why: 'API access', operation_id: 'op1' });
  assert.equal(spooled.status, 202);
  const spooledBody = await spooled.json();
  assert.equal(spooledBody.spooled, true);
  assert.ok(spooledBody.id);

  hubFail = false;
  await f.machine.drainSpool('cards');
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].delivery_id, spooledBody.id);
  assert.equal(delivered[0].kind, 'private_secret');
  assert.equal(delivered[0].tool_id, 't1');
  assert.equal(delivered[0].revision, 'r1');
  assert.equal(delivered[0].operation_id, 'op1');

  // Optional replaces_exposed_key boolean is validated and forwarded to hub, non-boolean rejected
  assert.equal((await postCard('lead-tok', { kind: 'private_secret', tool_id: 't1', revision: 'r1', why: 'Replace exposed key', replaces_exposed_key: 'yes' })).status, 422);
  const repRes = await postCard('lead-tok', { kind: 'private_secret', tool_id: 't1', revision: 'r1', why: 'Replace exposed key', replaces_exposed_key: true });
  assert.equal(repRes.status, 201);
  assert.equal(delivered.length, 2);
  assert.equal(delivered[1].replaces_exposed_key, true);
});

test('validateBrokerOutcome sanitizes refused reason_code and display metadata, and validateHubRequest rejects replaces_exposed_key', () => {
  const { validateBrokerOutcome, validateHubRequest } = require('../lib/private-secret');

  for (const reason_code of ['approval_required', 'stale_revision', 'invalid_operation']) {
    const res = validateBrokerOutcome('register', {
      status: 200,
      body: {
        ok: true,
        instance: 'inst-1',
        state: 'refused',
        reason_code,
        tool_label: 'custom-webhook',
        origin: 'https://api.unknown-vendor.example',
        operation_label: 'POST /hooks',
        reason: 'Approval needed',
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.state, 'refused');
    assert.equal(res.body.reason_code, reason_code);
    assert.equal(res.body.tool_label, 'custom-webhook');
    assert.equal(res.body.origin, 'https://api.unknown-vendor.example');
    assert.equal(res.body.operation_label, 'POST /hooks');
    assert.equal(res.body.reason, 'Approval needed');
  }

  const badReasonCode = validateBrokerOutcome('register', {
    status: 200,
    body: { ok: true, instance: 'inst-1', state: 'refused', reason_code: 'arbitrary_code' },
  });
  assert.equal(badReasonCode.status, 502);

  assert.throws(() => validateHubRequest({
    action: 'register',
    instance: 'inst-1',
    admission_id: 'adm-1',
    deadline: Date.now() + 60_000,
    tool_id: 't1',
    revision: 'r1',
    why: 'Replace key',
    replaces_exposed_key: true,
  }), /unexpected field: replaces_exposed_key/);
});
