'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { startFakeLinear } = require('./helpers/linear');
const { startMachine } = require('./helpers/app-machine');
const { makeDir, startServer } = require('./helpers/server');
const { api, thread: makeThread, waitForHubEffect } = require('./helpers/app');
const { Hub } = require('../app/hub');

async function fixture(t) {
  const fake = await startFakeLinear({ tokenPrefix: 'inventedPrivacyMarker' }); fake.echoTokens(true);
  fake.identity({ id: 'person', name: 'Person' }, { id: 'workspace', name: 'Workspace', urlKey: 'example' });
  const machine = await startMachine(); const calls = []; let log = ''; const logReplies = [];
  const proxy = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks); const body = raw.length ? JSON.parse(raw) : {};
    calls.push({ path: req.url, headers: req.headers, body });
    if (req.url === '/v1/report-logs') {
      const result = body.texts ? { matches: body.texts.map(() => []), known: {} } : { sources: Object.fromEntries(body.sources.map(source => [source, { status: 'ok', timed: true, lines: [log], dropped: 0 }])), known: {} };
      if (body.sources) logReplies.push(result);
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(result)); return;
    }
    const upstream = await fetch(`http://127.0.0.1:${machine.port}${req.url}`, { method: req.method, headers: req.headers, ...(raw.length ? { body: raw } : {}) });
    res.writeHead(upstream.status, Object.fromEntries(upstream.headers)); res.end(Buffer.from(await upstream.arrayBuffer()));
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  const state = await makeDir('privacy-state-');
  const scratch = await makeDir('privacy-capture-');
  const capture = path.join(scratch, 'random'); const preload = path.join(scratch, 'preload.js');
  await fs.writeFile(preload, `const c = require('node:crypto'), f = require('node:fs'); const original = c.randomBytes; c.randomBytes = function(n, ...args) { const result = original.call(this, n, ...args); if (n === 32 && Buffer.isBuffer(result)) f.appendFileSync(${JSON.stringify(capture)}, result.toString('base64url') + String.fromCharCode(10)); return result; };`);
  await fs.mkdir(path.join(state, 'linear'));
  await fs.writeFile(path.join(state, 'linear/writes.json'), JSON.stringify({ version: 1, entries: [{ key: 'queued', id: 'queued', op: 'invented', owner: { person_id: 'person', workspace_id: 'workspace' }, status: 'waiting' }] }));
  await fs.writeFile(path.join(state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: proxy.address().port, secret: machine.secret } }));
  const server = await startServer({ stateDir: state, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_CHECK_GAP_MS: '0', NODE_OPTIONS: `--require=${preload}` } });
  const ctx = { state, capture, server, machine, fake, calls, logReplies, starts: [], setLog(value) { log = value; } }; let output = '';
  server.child.stdout.on('data', chunk => { output += chunk; }); server.child.stderr.on('data', chunk => { output += chunk; });
  ctx.output = () => output;
  t.after(async () => { await server.stop(); await new Promise(resolve => proxy.close(resolve)); await machine.stop(); await fake.close(); });
  return ctx;
}
function absent(value, markers) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  for (const marker of markers) assert(!text.includes(marker), 'private marker appeared in an output');
}
async function start(ctx) {
  const response = await api(ctx, '/settings/linear/sign-in', { method: 'POST', body: {} }); assert.equal(response.status, 200);
  const authorization = new URL(response.body.url); const state = authorization.searchParams.get('state');
  assert.equal(authorization.searchParams.getAll('state').length, 1);
  const values = (await fs.readFile(ctx.capture, 'utf8')).trim().split('\n');
  const verifier = values.find(value => crypto.createHash('sha256').update(value).digest('base64url') === authorization.searchParams.get('code_challenge'));
  assert(state && verifier); absent(response.body.url, [verifier]);
  const result = await fetch(response.body.url, { redirect: 'manual' }); assert.equal(result.status, 302);
  const url = new URL(result.headers.get('location')); const code = url.searchParams.get('code');
  assert(code); assert.equal(url.searchParams.get('state'), state);
  ctx.starts.push({ ...response, body: { ...response.body, url: response.body.url.replace(state, '[state]') } });
  return { state, code, verifier };
}

test('Linear sign-in stays out of server outputs and machine requests', async t => {
  const ctx = await fixture(t); const outputs = [];
  const call = async (route, options) => { const result = await api(ctx, route, options); outputs.push(result); return result; };
  assert.equal((await call('/settings/linear/registration', { method: 'PUT', body: { client_id: 'invented-client' } })).status, 200);
  const refused = await start(ctx); const refusedResult = await call('/settings/linear/return', { method: 'POST', body: { state: refused.state, error: 'refused' } }); assert.equal(refusedResult.status, 200); assert.equal(refusedResult.body.outcome, 'refused');
  const failing = await start(ctx); ctx.fake.fail('token', { status: 503 }); const failedResult = await call('/settings/linear/return', { method: 'POST', body: { state: failing.state, code: failing.code } }); assert.equal(failedResult.status, 200); assert.equal(failedResult.body.outcome, 'start-again');
  assert.equal(ctx.fake.requests('token').at(-1).body.code_verifier, failing.verifier);
  const attempt = await start(ctx); assert(attempt.state && attempt.code);
  const success = await call('/settings/linear/return', { method: 'POST', body: { state: attempt.state, code: attempt.code } }); assert.equal(success.status, 200); assert.equal(success.body.outcome, 'connected');
  const saved = JSON.parse(await fs.readFile(path.join(ctx.state, 'linear/signin.json'), 'utf8'));
  const exchange = ctx.fake.requests('token').at(-1).body;
  const authMarkers = [refused, failing, attempt].flatMap(item => [item.state, item.code, item.verifier]);
  const markers = [saved.access_token, saved.refresh_token, ...authMarkers];
  assert(markers.every(value => typeof value === 'string' && value.length > 0));
  assert.equal(exchange.code, attempt.code); assert.equal(exchange.code_verifier, attempt.verifier); assert.notEqual(saved.access_token, saved.refresh_token);
  const tokens = [saved.access_token, saved.refresh_token];
  ctx.setLog(tokens.join(' '));
  for (const route of ['/settings/linear', '/settings', '/settings/revision']) assert.equal((await call(route)).status, 200);
  assert.equal((await call('/settings/linear/check', { method: 'POST', body: {} })).status, 200);
  assert.equal((await call('/settings/linear/registration', { method: 'PUT', body: { client_id: 'another-client' } })).status, 409);
  assert.equal((await call('/settings/linear/return', { method: 'POST', body: { state: attempt.state, error: 'refused' } })).status, 200);
  assert.equal((await call('/settings/linear/return', { method: 'POST', body: { state: '', code: 'bad' } })).status, 400);
  const unauthenticated = await fetch(`${ctx.server.url}/api/settings/linear`); assert.equal(unauthenticated.status, 401); outputs.push(await unauthenticated.text());
  const made = await makeThread(ctx); assert(made.id);
  const hub = new Hub({ stateDir: ctx.state }); const current = await hub.thread(made.id);
  current.imported = { at: new Date().toISOString(), history: [{ at: new Date().toISOString(), who: 'user', kind: 'message', text: 'Invented chat message' }] };
  await hub.save(current);
  const chat = await call(`/threads/${made.id}/chat`); assert.equal(chat.status, 200); assert(JSON.stringify(chat.body).includes('Invented chat message'));
  const base = await call('/reports', { method: 'POST', body: { part: 'base', browser_errors: [], browser_errors_dropped: 0, client: { user_agent: '', width: 100, height: 100 } } });
  assert.equal(base.status, 200); assert(base.body.parts.logs.includes('App log')); assert(ctx.logReplies.length);
  for (const token of tokens) assert(JSON.stringify(ctx.logReplies).includes(token));
  assert.equal((await call('/reports', { method: 'POST', body: { part: 'note', note: tokens.join(' ') } })).status, 200);
  assert.equal((await call('/reports', { method: 'POST', body: { part: 'chat', thread: made.id } })).status, 200);
  current.slug = 'plan'; current.title = 'Invented plan'; current.sessions[0].turn_ended = true; current.sessions[0].queue = []; await hub.save(current);
  ctx.machine.handoffReplies.status = { dirty: false, branch: `wc/${made.id}`, head: 'a'.repeat(40), repository: 'github.com/owner/repo', plan_status: 'approved' };
  ctx.machine.handoffReplies.push = { head: 'a'.repeat(40), repository: 'github.com/owner/repo' };
  const exported = await fetch(`${ctx.server.url}/api/threads/${made.id}/export`, { method: 'POST', headers: { 'x-graph-token': ctx.server.token, origin: new URL(ctx.server.url).origin } });
  assert.equal(exported.status, 200); outputs.push(await exported.text());
  assert.equal((await call(`/threads/${made.id}/archive`, { method: 'POST', body: {} })).status, 200);
  const archivedPath = hub.state.threadPath(made.id);
  const archivedText = await fs.readFile(archivedPath, 'utf8'); assert.equal(JSON.parse(archivedText).archived, true); absent(archivedText, markers);
  assert(ctx.calls.some(call => ['/v1/sessions', '/v1/native/sessions'].includes(call.path)));
  assert.equal((await call('/settings/linear/sign-out', { method: 'POST', body: { waiting: 0 } })).status, 409);
  const signin = path.join(ctx.state, 'linear/signin.json'); const backup = `${signin}.backup`;
  await fs.rename(signin, backup); await fs.mkdir(signin);
  assert.equal((await call('/settings/linear/sign-out', { method: 'POST', body: { waiting: 1 } })).status, 500);
  await fs.rmdir(signin); await fs.rename(backup, signin);
  ctx.fake.fail('revoke', { status: 503 });
  const signout = await call('/settings/linear/sign-out', { method: 'POST', body: { waiting: 1 } });
  assert.equal(signout.status, 200); assert.equal(signout.body.revoked, false);
  const later = await start(ctx); authMarkers.push(later.state, later.code, later.verifier); markers.push(later.state, later.code, later.verifier);
  const connected = await call('/settings/linear/return', { method: 'POST', body: { state: later.state, code: later.code } });
  assert.equal(connected.status, 200); assert.equal(connected.body.outcome, 'connected');
  const beforeRenewal = JSON.parse(await fs.readFile(signin, 'utf8'));
  markers.push(beforeRenewal.access_token, beforeRenewal.refresh_token);
  ctx.fake.fail('Viewer', { status: 401 });
  assert.equal((await call('/settings/linear/check', { method: 'POST', body: {} })).status, 200);
  const renewed = await waitForHubEffect(async () => { const value = JSON.parse(await fs.readFile(signin, 'utf8')); return value.access_token !== beforeRenewal.access_token && value; }, 'renewal');
  assert(ctx.fake.requests('refresh').some(request => request.body.refresh_token === beforeRenewal.refresh_token));
  markers.push(renewed.access_token, renewed.refresh_token);
  ctx.fake.fail('Viewer', { status: 401, times: 2 });
  assert.equal((await call('/settings/linear/check', { method: 'POST', body: {} })).status, 200);
  const ended = await waitForHubEffect(async () => { const value = await api(ctx, '/settings/linear'); return value.status === 200 && value.body.state === 'ended' && value; }, 'revoked sign-in');
  outputs.push(ended);
  const diskFiles = await fs.readdir(ctx.state, { recursive: true, withFileTypes: true });
  const realLogs = [];
  for (const file of diskFiles.filter(item => item.isFile() && /\.log$/.test(item.name))) realLogs.push(await fs.readFile(path.join(file.parentPath, file.name), 'utf8'));
  ctx.setLog([ctx.output(), ...realLogs].join('\n'));
  const actualReport = await call('/reports', { method: 'POST', body: { part: 'base', browser_errors: [], browser_errors_dropped: 0, client: { user_agent: '', width: 100, height: 100 } } });
  assert.equal(actualReport.status, 200);
  outputs.push(...ctx.starts);
  for (const [i, output] of outputs.entries()) { try { absent(output, markers); } catch (error) { error.message += ` output ${i} marker ${markers.findIndex(marker => JSON.stringify(output).includes(marker))}`; throw error; } }
  const filters = ctx.calls.filter(call => call.path === '/v1/report-logs' && call.body.texts); assert(filters.length);
  for (const call of ctx.calls) absent(call, markers);
  absent(ctx.output(), markers);
  const files = await fs.readdir(ctx.state, { recursive: true, withFileTypes: true });
  for (const file of files.filter(file => file.isFile())) {
    const name = path.join(file.parentPath, file.name); if (name === path.join(ctx.state, 'linear/signin.json')) continue;
    absent((await fs.readFile(name)).toString('utf8'), markers);
  }
});
