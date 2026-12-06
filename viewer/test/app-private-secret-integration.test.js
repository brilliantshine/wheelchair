'use strict';

const assert = require('node:assert/strict');
const { execFile, spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const fs = require('node:fs/promises');
const https = require('node:https');
const path = require('node:path');
const { createInterface } = require('node:readline');
const test = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { promisify } = require('node:util');
const { trackChild } = require('../../test-support/run-dir');
const { api, thread } = require('./helpers/app.js');
const { setupRealMachine } = require('./helpers/real-machine.js');
const { makeDir } = require('./helpers/server.js');

const run = promisify(execFile);
const repo = path.resolve(__dirname, '../..');
const dummyKey = 'fixture-owner-paste-Rm4W3F6m9s';

async function fixture(t) {
  const brokerRoot = await makeDir('private-broker-');
  const keyFile = path.join(brokerRoot, 'localhost.key');
  const certFile = path.join(brokerRoot, 'localhost.pem');
  await run('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2',
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
    '-keyout', keyFile, '-out', certFile,
  ]);
  const cert = await fs.readFile(certFile);
  let receivedExpectedKey = false;
  const upstream = https.createServer({ cert, key: await fs.readFile(keyFile) }, (request, response) => {
    if (request.headers.authorization !== `Bearer ${dummyKey}`) {
      response.writeHead(401).end();
      return;
    }
    receivedExpectedKey = true;
    if (request.method === 'POST' && request.url === '/v1/tickets/seen') {
      response.writeHead(204).end();
      return;
    }
    response.setHeader('content-type', 'application/json');
    response.end(JSON.stringify({ record: { title: 'Fixture ticket', private_note: 'Excluded field' } }));
  });
  upstream.listen(0, '127.0.0.1');
  t.after(() => upstream.close());
  await once(upstream, 'listening');

  const child = spawn('python3', [path.join(__dirname, 'helpers/private-broker-fixture.py'), brokerRoot], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  trackChild(child);
  const brokerClosed = once(child, 'close');
  t.after(async () => {
    child.kill('SIGTERM');
    await brokerClosed;
  });
  let startupErrors = '';
  child.stderr.on('data', chunk => { startupErrors += chunk; });
  const lines = createInterface({ input: child.stdout });
  const ready = await Promise.race([
    once(lines, 'line', { signal: AbortSignal.timeout(8000) }).then(([line]) => JSON.parse(line)),
    brokerClosed.then(() => { throw new Error(`isolated broker exited: ${startupErrors}`); }),
  ]);
  lines.close();

  const context = await setupRealMachine({
    machineOptions: { privateSecretSocket: path.join(brokerRoot, 'broker.sock') },
  });
  context.instance.config.hub_url = context.server.url;
  t.after(() => context.close());

  function owner(action, body, token) {
    const data = JSON.stringify(body);
    return new Promise((resolve, reject) => {
      const result = https.request({
        hostname: '127.0.0.1', port: ready.port, servername: 'localhost', ca: cert,
        path: `/api/${action}`, method: 'POST',
        headers: {
          host: `localhost:${ready.port}`, origin: `https://localhost:${ready.port}`,
          'content-type': 'application/json', 'content-length': Buffer.byteLength(data),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
      }, response => {
        response.setEncoding('utf8');
        let text = '';
        response.on('data', chunk => { text += chunk; });
        response.on('end', () => {
          try { resolve({ status: response.statusCode, ...JSON.parse(text) }); } catch (error) { reject(error); }
        });
        response.on('error', reject);
      });
      result.setTimeout(5000, () => result.destroy(new Error('owner API timed out')));
      result.on('error', reject);
      result.end(data);
    });
  }

  return {
    context, owner, brokerRoot, credential: ready.owner_credential,
    upstreamOrigin: `https://127.0.0.1:${upstream.address().port}`,
    receivedExpectedKey: () => receivedExpectedKey,
  };
}

async function until(read, description) {
  const deadline = Date.now() + 20000;
  do {
    const match = await read();
    if (match) return match;
    await delay(100);
  } while (Date.now() < deadline);
  assert.fail(description);
}

function startBridge(t, env) {
  const child = spawn(process.execPath, [path.join(repo, 'machine/lib/private-tool-bridge.js')], {
    env, stdio: ['pipe', 'pipe', 'ignore'],
  });
  trackChild(child);
  const lines = createInterface({ input: child.stdout });
  const closed = once(child, 'close');
  t.after(async () => {
    child.stdin.end();
    await closed;
    lines.close();
  });
  let nextId = 1;
  return async (method, params) => {
    const id = nextId++;
    const reply = once(lines, 'line', { signal: AbortSignal.timeout(8000) });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    const [line] = await reply;
    assert.equal(line.includes(dummyKey), false, 'credential appeared in the MCP response');
    const message = JSON.parse(line);
    assert.equal(message.id, id);
    assert.equal(message.error, undefined);
    return message.result;
  };
}

async function containsBytes(directory, text) {
  const pending = [directory];
  while (pending.length) {
    const dir = pending.pop();
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const name = path.join(dir, entry.name);
      if (entry.isDirectory()) pending.push(name);
      if (entry.isFile()) {
        const contents = await fs.readFile(name).catch((error) => {
          if (error.code !== 'ENOENT') throw error;
          return Buffer.alloc(0);
        });
        if (contents.includes(text)) return true;
      }
    }
  }
  return false;
}

test('lead CLI, hub, real machine and isolated broker complete private entry without storing the value in app state', {
  skip: process.platform !== 'linux',
  timeout: 65000,
}, async t => {
  const integration = await fixture(t);
  const { context, owner } = integration;
  const created = await thread(context, { project: context.project, cli: 'claude' });
  assert.equal(typeof created.id, 'string', created.detail || 'fixture could not create the thread');
  const lead = await until(() => {
    return Object.values(context.instance.sessions).find(session => session.thread_id === created.id && session.role === 'lead');
  }, 'hub did not admit a lead on the fixture machine');
  const env = {
    ...process.env,
    WHEELCHAIR_SESSION_TOKEN: lead.token,
    WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${context.machine.port}`,
    WHEELCHAIR_PRIVATE_SECRET_SOCKET: path.join(integration.brokerRoot, 'broker.sock'),
  };
  delete env.WHEELCHAIR_MACHINE_URL;
  const cli = async (script, args) => {
    const result = await run(process.execPath, [path.join(repo, 'viewer/app', script), ...args], { env, timeout: 22000 });
    assert.equal((result.stdout + result.stderr).includes(dummyKey), false, 'credential appeared in agent CLI output');
    return JSON.parse(result.stdout);
  };

  const before = await cli('wc.js', ['tool', 'private-list', '--json']);
  assert.deepEqual(before.tools, []);
  const mcp = startBridge(t, env);
  const listFromBridge = async () => {
    const result = await mcp('tools/call', { name: 'list', arguments: {} });
    assert.equal(result.isError, false);
    return JSON.parse(result.content[0].text).tools;
  };
  assert.deepEqual(await listFromBridge(), []);
  const proposal = path.join(context.root, 'proposal.json');
  await fs.writeFile(proposal, JSON.stringify({
    version: 1, label: 'Fixture tickets', origin: integration.upstreamOrigin, credential: { type: 'bearer' },
    operations: [
      { id: 'get_ticket', method: 'GET', path: '/v1/tickets', arguments: {}, response: [['record', 'title']] },
      { id: 'mark_seen', method: 'POST', path: '/v1/tickets/seen', arguments: {}, response: [] },
    ],
  }));
  const proposed = await cli('wc.js', ['tool', 'private-propose', '--file', proposal]);
  const cardFile = path.join(context.root, 'request.json');
  await fs.writeFile(cardFile, JSON.stringify({
    kind: 'private_secret', tool_id: proposed.tool_id, revision: randomUUID(),
    why: 'Read the fixture ticket', operation_id: 'get_ticket',
  }));
  const refusedRequest = await cli('card.js', ['private_secret', cardFile]);
  const refusedChat = await api(context, `/threads/${created.id}/chat`);
  const refusedCard = refusedChat.body.cards.find(card => card.id === refusedRequest.id);
  assert.equal(refusedCard.data.code, undefined);
  assert.equal(refusedCard.data.reason_code, 'approval_required');
  assert.equal(refusedCard.data.origin, integration.upstreamOrigin);
  assert.equal(refusedCard.data.tool_label, 'Fixture tickets');
  assert.equal((await owner('review', { code: 'NO-REQUEST-CODE' })).status, 401);

  const login = await owner('login', { credential: integration.credential });
  assert.equal(login.ok, true);
  const approval = await owner('approve', { proposal_id: proposed.proposal_id }, login.token);
  assert.equal(approval.ok, true);
  const { tool_id, revision } = approval.tool;
  const approved = await cli('wc.js', ['tool', 'private-list', '--json']);
  assert.equal(approved.tools.find(tool => tool.tool_id === tool_id)?.revision, revision);
  assert.equal(approved.tools.find(tool => tool.tool_id === tool_id)?.available, false);
  assert.deepEqual((await listFromBridge())[0].operations.map(operation => operation.id), ['get_ticket', 'mark_seen']);
  await fs.writeFile(cardFile, JSON.stringify({
    kind: 'private_secret', tool_id, revision, why: 'Read the fixture ticket', operation_id: 'get_ticket',
    replaces_exposed_key: true,
  }));
  const posted = await cli('card.js', ['private_secret', cardFile]);

  async function cardInChat() {
    const chat = await api(context, `/threads/${created.id}/chat`);
    assert.equal(chat.status, 200);
    assert.equal(JSON.stringify(chat.body).includes(dummyKey), false);
    return chat.body.cards.find(card => card.id === posted.id);
  }
  const waiting = await until(async () => {
    const card = await cardInChat();
    return card?.data?.state === 'waiting' && card.data.code && card.data;
  }, 'the hub never published a confirmed request code');
  assert.equal(waiting.origin, integration.upstreamOrigin);
  assert.equal(waiting.operation_label, 'GET /v1/tickets');
  assert.equal(waiting.replaces_exposed_key, true);
  const review = await owner('review', { code: waiting.code }, login.token);
  assert.equal(review.ok, true);
  assert.equal(review.tool.revision, revision);
  const supplied = await owner('submit', { attempt_id: review.attempt_id, key: dummyKey }, login.token);
  assert.equal(supplied.ok, true);
  assert.equal(JSON.stringify(supplied).includes(dummyKey), false, 'credential returned in owner receipt');
  assert.equal(supplied.receipt.status, 'supplied');
  await until(async () => (await cardInChat())?.data?.state === 'supplied', 'hub did not reconcile supplied status');

  const call = await cli('wc.js', ['tool', 'private-call', tool_id, revision, 'get_ticket', '--input', '{}']);
  assert.equal(call.http_status, 200);
  assert.equal(integration.receivedExpectedKey(), true);
  assert.deepEqual(call.data, { record: { title: 'Fixture ticket' } });
  const noContent = await mcp('tools/call', { name: 'call', arguments: { tool_id, revision, operation_id: 'mark_seen', args: {} } });
  assert.equal(noContent.isError, false);
  assert.equal(JSON.parse(noContent.content[0].text).http_status, 204);
  const upload = await api(context, `/threads/${created.id}/uploads/${encodeURIComponent(waiting.code)}`);
  assert.equal(upload.status, 404);
  const rejectedUpload = await fetch(`${context.server.url}/api/threads/${created.id}/uploads?name=ghp_28EbQ4N9waHsvR23fa9JJkkoDd69F020XXh4.txt`, {
    method: 'POST',
    headers: {
      'x-graph-token': context.server.token,
      origin: new URL(context.server.url).origin,
      'content-type': 'application/octet-stream',
    },
    body: 'fixture file',
  });
  assert.equal(rejectedUpload.status, 400);
  assert.equal(await containsBytes(context.state, dummyKey), false, 'hub persisted the value');
  assert.equal(await containsBytes(context.machineState, dummyKey), false, 'machine persisted the value');
  assert.equal(JSON.stringify(lead).includes(dummyKey), false, 'session metadata contains the value');
});
