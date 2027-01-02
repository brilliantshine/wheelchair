'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { inspect } = require('node:util');
const net = require('node:net');
const http = require('node:http');
const { LinearClient, LinearError, testBaseUrl } = require('../app/linear/client');
const { LinearReads } = require('../app/linear/reads');
const { startFakeLinear } = require('./helpers/linear');

async function setup(t, options = {}) {
  let time = Date.parse('2026-01-01T00:00:00Z');
  const now = () => time;
  const fake = await startFakeLinear({ now, ...options });
  const client = new LinearClient({ baseUrl: fake.url, now, timeoutMs: 5000 });
  const pair = fake.grant();
  client.useSignin({ accessToken: async () => pair.access_token, rejected: async () => { throw new LinearError('ended'); } });
  const reads = new LinearReads({ client, isAgentWritten: text => Boolean(text?.includes('AGENT')) });
  t.after(async () => { client.close(); await fake.close(); });
  return { fake, client, reads, pair, advance: ms => { time += ms; } };
}
const kind = expected => error => { assert.equal(error.kind, expected); return true; };

test('maps HTTP and GraphQL errors without exposing tokens', async t => {
  const { fake, reads, pair } = await setup(t, { tokenPrefix: 'distinct-secret-marker' });
  for (const [code, expected] of [['FORBIDDEN', 'not-allowed'], ['INVALID_INPUT', 'invalid'], ['ENTITY_NOT_FOUND', 'not-found'], ['SURPRISE', 'linear-error']]) {
    fake.fail('Viewer', { code }); await assert.rejects(reads.viewer(), kind(expected));
  }
  fake.fail('Viewer', { status: 503, body: {} });
  await assert.rejects(reads.viewer(), error => { assert.equal(error.kind, 'offline'); assert.equal(error.server, true); assert.equal(error.sent, true); return true; });
  fake.echoTokens(true); fake.fail('Viewer', { status: 400, code: 'FORBIDDEN' });
  await assert.rejects(reads.viewer(), error => {
    assert(!inspect(error, { depth: 10, showHidden: true }).includes(pair.access_token));
    for (const key in error) assert(!String(error[key]).includes(pair.access_token));
    assert(!error.stack.includes(pair.access_token));
    return true;
  });
});

test('limits concurrency and revoke bypasses held places', { timeout: 2000 }, async t => {
  const { fake, client, reads, pair } = await setup(t);
  const hold = fake.hold('Viewer');
  const calls = Array.from({ length: 5 }, () => reads.viewer());
  await hold.waitUntilHeld;
  const deadline = Date.now() + 2000;
  while (fake.requests('Viewer').length < 4 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(fake.requests('Viewer').length, 4);
  assert.equal(client.waiters.length, 1);
  await Promise.race([client.revoke({ access_token: pair.access_token }), new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('revoke blocked')), 1000); timer.unref(); })]);
  assert.equal(fake.requests('revoke').length, 1);
  hold.release();
  await Promise.allSettled(calls);
  assert.equal(fake.requests('Viewer').length, 5);
});

test('pauses on limits and rejects queued requests', async t => {
  const { fake, client, reads, advance } = await setup(t);
  for (const [retryAfter, duration] of [['2', 2000], [new Date(Date.parse('2026-01-01T00:00:05Z')).toUTCString(), 3000], [undefined, 60000]]) {
    fake.limit({ retryAfter }); await assert.rejects(reads.viewer(), error => { assert.equal(error.kind, 'busy'); assert.equal(error.retry_at, client.now() + duration); assert.equal(error.sent, false); return true; });
    const before = fake.requests('Viewer').length;
    await assert.rejects(reads.viewer(), kind('busy'));
    await assert.rejects(client.refresh({ client_id: 'invented-client', refresh_token: 'invented' }), kind('busy'));
    await assert.rejects(client.exchangeCode({ client_id: 'invented-client', code: 'invented', redirect_uri: 'http://example.invalid', code_verifier: 'invented' }), kind('busy'));
    assert.equal(fake.requests('Viewer').length, before); assert.equal(fake.requests('token').length, 0);
    await client.revoke({ access_token: fake.grant().access_token });
    advance(duration);
  }
  fake.fail('Viewer', { code: 'RATELIMITED' });
  await assert.rejects(reads.viewer(), kind('busy'));
  assert(client.pausedUntil());
});

test('refuses redirects, times out, and distinguishes connection refusal', async t => {
  const { fake, client, reads } = await setup(t);
  let targetHits = 0;
  const target = http.createServer((req, res) => { targetHits++; res.end(); });
  await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => target.close(resolve)));
  fake.fail('Viewer', { status: 302, body: {}, headers: { location: `http://127.0.0.1:${target.address().port}/` } });
  await assert.rejects(reads.viewer(), kind('linear-error'));
  assert.equal(targetHits, 0);
  const timeout = new LinearClient({ timeoutMs: 30, fetch: (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))) });
  await assert.rejects(timeout.queryWith('invented', 'Viewer', ''), error => { assert.equal(error.kind, 'offline'); assert.equal(error.sent, true); return true; }); timeout.close();
  const socket = net.createServer();
  await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  const unavailable = new LinearClient({ baseUrl: `http://127.0.0.1:${port}` });
  await assert.rejects(unavailable.queryWith('invented', 'Viewer', 'query Viewer { viewer { id } }'), error => { assert.equal(error.kind, 'offline'); assert.equal(error.sent, false); return true; });
  client.close();
});

test('retries authentication once and marks a second rejection final', async t => {
  const { fake, client, reads } = await setup(t);
  const second = fake.grant(); const calls = [];
  client.useSignin({ accessToken: async () => 'old', rejected: async (token, options) => { calls.push([token, options]); if (options) throw new LinearError('ended'); return second.access_token; } });
  await reads.viewer(); assert.equal(calls.length, 1);
  fake.fail('Viewer', { code: 'AUTHENTICATION_ERROR' });
  await reads.viewer(); assert.equal(calls.length, 2);
  fake.revokeAll(); await assert.rejects(reads.viewer(), kind('ended')); assert.equal(calls.at(-1)[1].final, true);
});

test('pages, filters, archived lookups, shapes, and writes', async t => {
  const { fake, reads } = await setup(t);
  const team = 'team';
  fake.identity({ id: 'person', name: 'Person' }, { id: 'workspace', name: 'Workspace', url_key: 'workspace-key' });
  assert.equal((await reads.viewer()).workspace.url_key, 'workspace-key');
  const issue = await reads.createIssue({ id: 'issue', team_id: team, title: 'First', description: 'AGENT', label_ids: Array.from({ length: 25 }, (_, i) => `label-${i}`) });
  assert.equal(issue.label_ids.length, 25); assert.equal(issue.agent_written, true);
  assert.deepEqual(Object.keys(issue).sort(), ['id', 'identifier', 'url', 'title', 'description', 'priority', 'team_id', 'project_id', 'assignee_id', 'creator_id', 'state_id', 'label_ids', 'created_at', 'updated_at', 'archived_at', 'trashed', 'agent_written', 'parent_id'].sort());
  const updated = await reads.updateIssue('issue', { title: 'Changed', add_label_ids: ['another'], remove_label_ids: ['label-0'] });
  assert.equal(updated.title, 'Changed'); assert.equal(updated.label_ids.length, 25);
  assert(updated.updated_at > issue.updated_at);
  const comment = await reads.createComment({ id: 'comment', issue_id: 'issue', parent_id: 'parent', body: 'AGENT' });
  assert.equal(comment.parent_id, 'parent'); assert.equal(comment.agent_written, true);
  assert.deepEqual(Object.keys(comment).sort(), ['id', 'issue_id', 'parent_id', 'author', 'body', 'created_at', 'updated_at', 'agent_written'].sort());
  assert.equal((await reads.updateComment('comment', { body: 'changed' })).body, 'changed');
  fake.data.comments[0].user = null; assert.equal((await reads.comment('comment')).author, null);
  fake.data.issues[0].archivedAt = '2026-01-01'; fake.data.comments[0].archivedAt = '2026-01-01';
  assert.equal((await reads.issue('issue')).id, 'issue'); assert.equal((await reads.comment('comment')).id, 'comment');
  await assert.rejects(reads.issue('missing'), kind('not-found')); await assert.rejects(reads.comment('missing'), kind('not-found'));
  for (let i = 0; i < 51; i++) {
    fake.data.issues.push({ ...fake.data.issues[0], id: `issue-${i}`, archivedAt: null });
    fake.data.comments.push({ ...fake.data.comments[0], id: `comment-${i}`, archivedAt: null });
  }
  const first = await reads.issues({ filter: { team_id: team } }); assert.equal(first.items.length, 50);
  assert.equal((await reads.issues({ filter: { team_id: team }, after: first.next })).next, null);
  const comments = await reads.comments({ issueId: 'issue' }); assert.equal(comments.items.length, 50);
  assert.equal((await reads.comments({ issueId: 'issue', after: comments.next })).next, null);
  for (const [key, value] of Object.entries({ ids: ['issue-0'], team_id: team, project_id: 'p', assignee_id: 'a', state_id: 's', updated_since: '2000' })) {
    await reads.issues({ filter: { [key]: value } });
    const sent = fake.requests('Issues').at(-1).body.variables.filter;
    const field = key === 'ids' ? 'id' : key === 'updated_since' ? 'updatedAt' : key.slice(0, -3);
    assert(Object.hasOwn(sent, field));
    assert.deepEqual(sent[field], key === 'ids' ? { in: value } : key === 'updated_since' ? { gte: value } : { id: { eq: value } });
  }
  const before = fake.requests('Issues').length;
  await assert.rejects(reads.issues({ filter: { bad: 1 } }), kind('invalid')); assert.equal(fake.requests('Issues').length, before);
  await assert.rejects(reads.createIssue({ mystery: 1 }), kind('invalid'));
});

test('test URL accepts only loopback HTTP origins', () => {
  assert.equal(testBaseUrl({ WHEELCHAIR_LINEAR_TEST_URL: 'http://127.0.0.1:123/path' }), 'http://127.0.0.1:123');
  for (const url of ['https://127.0.0.1', 'http://localhost', 'http://127.0.0.1.evil.test', 'http://user@127.0.0.1', 'http://example.com', 'http://127.1', 'http://2130706433']) assert.equal(testBaseUrl({ WHEELCHAIR_LINEAR_TEST_URL: url }), null);
});

test('close aborts in-flight requests and prevents new sends', async t => {
  const { fake, client, reads } = await setup(t); const hold = fake.hold('Viewer');
  const promise = reads.viewer(); await hold.waitUntilHeld; client.close();
  await assert.rejects(promise, kind('offline'));
  await assert.rejects(reads.viewer(), error => { assert.equal(error.kind, 'offline'); assert.equal(error.sent, false); return true; });
  assert.equal(fake.requests('Viewer').length, 1); hold.release();
});

test('a limit response rejects callers already waiting for a place', async t => {
  const { fake, reads } = await setup(t);
  const hold = fake.hold('Viewer');
  const active = Array.from({ length: 4 }, () => reads.viewer());
  for (const call of active) call.catch(() => {});
  await hold.waitUntilHeld;
  const deadline = Date.now() + 1000;
  while (fake.requests('Viewer').length < 4 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(fake.requests('Viewer').length, 4);
  const queued = reads.viewer();
  const rejection = assert.rejects(queued, kind('busy'));
  fake.limit({ retryAfter: '2' }); hold.release();
  await rejection; await Promise.allSettled(active);
  assert.equal(fake.requests('Viewer').length, 4);
});

test('authorization codes use PKCE once and refresh tokens rotate', async t => {
  const { fake, client, advance } = await setup(t);
  const crypto = require('node:crypto');
  const verifier = 'invented-verifier';
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  const redirect = 'http://127.0.0.1:45678/return';
  const url = client.authorizeUrl({ response_type: 'code', client_id: 'invented-client', redirect_uri: redirect, state: 'invented-state', code_challenge: challenge, code_challenge_method: 'S256' });
  const authorization = await fetch(url, { redirect: 'manual' });
  const code = new URL(authorization.headers.get('location')).searchParams.get('code');
  const params = { client_id: 'invented-client', code, redirect_uri: redirect, code_verifier: verifier };
  const pair = await client.exchangeCode(params);
  await assert.rejects(client.exchangeCode(params), error => { assert.equal(error.oauth, 'invalid_grant'); return true; });
  await client.refresh({ client_id: 'invented-client', refresh_token: pair.refresh_token });
  advance(29 * 60000);
  await client.refresh({ client_id: 'invented-client', refresh_token: pair.refresh_token });
  advance(2 * 60000);
  await assert.rejects(client.refresh({ client_id: 'invented-client', refresh_token: pair.refresh_token }), error => { assert.equal(error.oauth, 'invalid_grant'); return true; });
  assert.equal(fake.requests('token').length, 5);
  const other = fake.grant();
  await client.revoke({ access_token: pair.access_token });
  await assert.rejects(client.queryWith(pair.access_token, 'Viewer', 'query Viewer { viewer { id } }'), error => error.kind === 'linear-error' && error.unauthorized);
  const data = await client.queryWith(other.access_token, 'Viewer', 'query Viewer { viewer { id } }');
  assert(data.viewer.id);
});

test('team people fill a 50-person page through bounded nested queries', async t => {
  const { fake, reads } = await setup(t);
  fake.data.teams.push({ id: 'team', name: 'Team', key: 'T' });
  for (let i = 0; i < 51; i++) fake.data.people.push({ id: `person-${i}`, name: `Person ${i}`, teamIds: ['team'] });
  fake.data.people.push({ id: 'outsider', name: 'Outsider', teamIds: ['other'] });
  const first = await reads.people({ teamId: 'team' });
  assert.equal(first.items.length, 50);
  assert.equal((await reads.people({ teamId: 'team', after: first.next })).items.length, 1);
  assert.deepEqual(fake.requests('TeamPeople').slice(0, 3).map(call => call.body.variables.first), [20, 20, 10]);
});

test('unusable answers, body transport failures, and final authentication remain safe', async t => {
  const { fake, client, reads } = await setup(t);
  for (const body of [{}, { data: null }, { data: {} }, { data: { viewer: null, organization: {} } }]) {
    fake.fail('Viewer', { body });
    await assert.rejects(reads.viewer(), error => error.kind === 'linear-error' && error.sent === true);
  }
  for (const name of ['Issues', 'Comments', 'People', 'Teams', 'Projects', 'Labels', 'WorkflowStates', 'CreateIssue', 'UpdateIssue', 'CreateComment', 'UpdateComment']) {
    fake.fail(name, { body: { data: {} } });
    const action = { Issues: () => reads.issues(), Comments: () => reads.comments({ issueId: 'i' }), People: () => reads.people(), Teams: () => reads.teams(), Projects: () => reads.projects(), Labels: () => reads.labels(), WorkflowStates: () => reads.workflowStates(), CreateIssue: () => reads.createIssue({}), UpdateIssue: () => reads.updateIssue('i', {}), CreateComment: () => reads.createComment({}), UpdateComment: () => reads.updateComment('i', {}) }[name];
    await assert.rejects(action(), error => error.kind === 'linear-error' && error.sent === true);
  }
  for (const payload of [{ success: false }, { success: true }]) {
    fake.fail('CreateIssue', { body: { data: { issueCreate: payload } } });
    await assert.rejects(reads.createIssue({}), error => error.kind === 'linear-error' && error.sent === true);
  }
  fake.fail('TeamPeople', { body: { data: {} } });
  await assert.rejects(reads.people({ teamId: 'team' }), error => error.kind === 'linear-error' && error.sent === true);
  const before = fake.requests('Issues').length + fake.requests('Comments').length;
  for (const action of [() => reads.issue(), () => reads.issue(12), () => reads.comment(), () => reads.comment({}), () => reads.comments()]) await assert.rejects(action(), kind('invalid'));
  assert.equal(fake.requests('Issues').length + fake.requests('Comments').length, before);
  fake.fail('Viewer', { body: { errors: [{ extensions: { code: 'INPUT_ERROR', type: 'invalid input' } }] } });
  await assert.rejects(reads.viewer(), kind('invalid'));
  fake.fail('Viewer', { body: { errors: [{ extensions: { code: 'SURPRISE' } }, { extensions: { code: 'INPUT_ERROR', type: 'invalid input' } }] } });
  await assert.rejects(reads.viewer(), kind('invalid'));
  fake.fail('Viewer', { body: { errors: [{ extensions: { code: 'SURPRISE' } }, { extensions: { code: 'RATELIMITED' } }] } });
  await assert.rejects(reads.viewer(), kind('busy'));
  client.until = 0;
  const token = 'rejected-token'; const seen = [];
  client.useSignin({ accessToken: async () => token, rejected: async (value, options) => { seen.push([value, options]); return 'also-rejected'; } });
  fake.fail('Viewer', { body: { errors: [{ extensions: { code: 'INPUT_ERROR' } }, { extensions: { type: 'authentication error' } }] } });
  const count = fake.requests('Viewer').length;
  await assert.rejects(reads.viewer(), error => error.kind === 'linear-error' && error.unauthorized);
  assert.equal(fake.requests('Viewer').length, count + 2);
  assert.deepEqual(seen, [[token, undefined], ['also-rejected', { final: true }]]);
  const malformed = new LinearClient({ fetch: async () => new Response('not-json', { status: 200 }) });
  await assert.rejects(malformed.queryWith('x', 'Viewer', ''), error => error.kind === 'linear-error' && error.sent === true);
  malformed.close();
  const dropped = new LinearClient({ fetch: async () => new Response(new ReadableStream({ start(controller) { controller.error(new Error('broken', { cause: { code: 'ECONNREFUSED' } })); } }), { status: 200 }) });
  await assert.rejects(dropped.queryWith('x', 'Viewer', 'query Viewer { viewer { id } }'), error => error.kind === 'offline' && error.sent === true);
  const stalled = new LinearClient({ timeoutMs: 25, fetch: async (_url, { signal }) => new Response(new ReadableStream({ start(controller) { signal.addEventListener('abort', () => controller.error(new Error('aborted'))); } }), { status: 200 }) });
  await assert.rejects(stalled.queryWith('x', 'Viewer', 'query Viewer { viewer { id } }'), error => error.kind === 'offline' && error.sent === true);
  dropped.close(); stalled.close();
});

test('complete list records include workspace labels and respect selected fields', async t => {
  const { fake, reads, pair } = await setup(t);
  fake.identity({ id: 'p', name: 'Person' }, { id: 'w', name: 'Workspace', url_key: 'key' });
  fake.data.teams.push({ id: 't', name: 'Team', key: 'T', unused: 'hidden' });
  fake.data.projects.push({ id: 'project', name: 'Project', teamIds: ['t'], unused: true });
  fake.data.people.push({ id: 'p', name: 'Person', teamIds: ['t'], unused: true });
  fake.data.labels.push({ id: 'l1', name: 'Team label', color: '#aaa', team: { id: 't' } }, { id: 'l2', name: 'Workspace label', color: '#bbb', team: null }, { id: 'l3', name: 'Other', color: '#ccc', team: { id: 'other' } });
  fake.data.states.push({ id: 's', name: 'Todo', type: 'unstarted', team: { id: 't' } });
  const identity = { person: { id: 'p', name: 'Person' }, workspace: { id: 'w', name: 'Workspace', url_key: 'key' } };
  assert.deepEqual(await reads.viewer(), identity); assert.deepEqual(await reads.viewerWith(pair.access_token), identity);
  assert.deepEqual(await reads.teams(), { items: [{ id: 't', name: 'Team', key: 'T' }], next: null });
  assert.deepEqual(await reads.projects({ teamId: 't' }), { items: [{ id: 'project', name: 'Project' }], next: null });
  assert.deepEqual(await reads.people(), { items: [{ id: 'p', name: 'Person' }], next: null });
  assert.deepEqual(await reads.people({ teamId: 't' }), { items: [{ id: 'p', name: 'Person' }], next: null });
  await assert.rejects(reads.people({ teamId: 'missing' }), kind('not-found'));
  assert.deepEqual(await reads.labels({ teamId: 't' }), { items: [{ id: 'l1', name: 'Team label', color: '#aaa', is_group: false, team_id: 't' }, { id: 'l2', name: 'Workspace label', color: '#bbb', is_group: false, team_id: null }], next: null });
  assert.deepEqual(await reads.workflowStates({ teamId: 't' }), { items: [{ id: 's', name: 'Todo', type: 'unstarted', team_id: 't' }], next: null });
  assert.deepEqual(fake.requests('Labels').at(-1).body.variables.filter, { or: [{ team: { id: { eq: 't' } } }, { team: { null: true } }] });
});

test('mutation result certainty survives failed follow-up label paging', async t => {
  const { fake, reads } = await setup(t);
  fake.fail('IssueLabels', { status: 503 });
  await assert.rejects(reads.createIssue({ id: 'many', team_id: 'team', title: 'Many', label_ids: Array.from({ length: 21 }, (_, i) => `label${i}`) }), error => error.sent === true);
  assert.equal(fake.data.issues[0].id, 'many');
  const before = fake.requests('CreateIssue').length;
  await assert.rejects(reads.createIssue({ unknown: 'x' }), kind('invalid'));
  assert.equal(fake.requests('CreateIssue').length, before);
});

test('null base URL selects real hosts without contacting them and cancels unread bodies', async () => {
  const urls = []; let cancelled = false;
  const client = new LinearClient({ fetch: async url => { urls.push(url); return new Response(new ReadableStream({ cancel() { cancelled = true; } }), { status: 503 }); } });
  assert.equal(new URL(client.authorizeUrl({})).origin, 'https://linear.app');
  await assert.rejects(client.queryWith('x', 'Viewer', ''), kind('offline'));
  assert.equal(cancelled, true);
  await assert.rejects(client.exchangeCode({}), kind('offline'));
  await assert.rejects(client.revoke({ access_token: 'x' }), kind('offline'));
  assert.deepEqual(urls, ['https://api.linear.app/graphql', 'https://api.linear.app/oauth/token', 'https://api.linear.app/oauth/revoke']);
  client.close();
});

test('fake endpoint faults and echoes cover every presented secret', { timeout: 2000 }, async t => {
  const { fake, client } = await setup(t, { tokenPrefix: 'planted-secret' });
  fake.echoTokens(true);
  const assertClean = (error, secrets) => {
    const text = `${inspect(error, { depth: 10, showHidden: true })} ${error.stack} ${Object.keys(error).map(key => String(error[key])).join(' ')}`;
    for (const key in error) assert(!String(error[key]).includes('planted-secret'));
    for (const secret of secrets) assert(!text.includes(secret));
    return true;
  };
  for (const [op, action, secrets] of [
    ['token', () => client.exchangeCode({ client_id: 'wrong', code: 'planted-secret-code', redirect_uri: 'http://example.invalid', code_verifier: 'planted-secret-verifier' }), ['planted-secret-code', 'planted-secret-verifier']],
    ['refresh', () => client.refresh({ client_id: 'wrong', refresh_token: 'planted-secret-refresh' }), ['planted-secret-refresh']],
    ['revoke', () => client.revoke({ access_token: 'planted-secret-revoke' }), ['planted-secret-revoke']],
    ['Viewer', () => client.queryWith('planted-secret-access', 'Viewer', 'query Viewer { viewer { id } }'), ['planted-secret-access']]
  ]) {
    fake.fail(op, { status: 400, body: { error: 'invalid_client' } });
    await assert.rejects(action(), error => assertClean(error, secrets));
  }
  for (const status of [401, 429]) {
    const marker = `planted-secret-${status}`;
    fake.fail('Viewer', { status, body: {} });
    await assert.rejects(client.queryWith(marker, 'Viewer', 'query Viewer { viewer { id } }'), error => assertClean(error, [marker]));
    client.until = 0;
  }
  fake.fail('token', { status: 401, body: { error: 'invalid_client' } });
  await assert.rejects(client.exchangeCode({ client_id: 'wrong', code: 'x', code_verifier: 'y', redirect_uri: 'http://example.invalid' }), error => error.oauth === 'invalid_client' && !error.unauthorized);
  const direct = await fetch(`${fake.url}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'planted-secret-header' }, body: new URLSearchParams({ client_id: 'wrong', refresh_token: 'planted-secret-refresh', code: 'planted-secret-code', code_verifier: 'planted-secret-verifier', token: 'planted-secret-token' }) });
  const body = await direct.text(); const header = direct.headers.get('x-echo');
  for (const secret of ['planted-secret-header', 'planted-secret-refresh', 'planted-secret-code', 'planted-secret-verifier', 'planted-secret-token']) { assert(body.includes(secret)); assert(header.includes(secret)); }
  for (const status of [401, 429]) {
    fake.fail('Viewer', { status, body: {} });
    const response = await fetch(`${fake.url}/graphql`, { method: 'POST', headers: { authorization: 'planted-secret-direct', 'content-type': 'application/json' }, body: JSON.stringify({ operationName: 'Viewer', query: 'query Viewer { viewer { id } }' }) });
    assert((await response.text()).includes('planted-secret-direct')); assert(response.headers.get('x-echo').includes('planted-secret-direct'));
  }
  const pair = fake.grant(); fake.dropReplyAfterApplying('refresh');
  await assert.rejects(client.refresh({ client_id: 'invented-client', refresh_token: pair.refresh_token }), error => error.kind === 'offline' && error.sent);
  assert((await client.refresh({ client_id: 'invented-client', refresh_token: pair.refresh_token })).access_token);
  fake.dropReplyAfterApplying('revoke');
  await assert.rejects(client.revoke({ access_token: pair.access_token }), error => error.kind === 'offline' && error.sent);
  await assert.rejects(client.queryWith(pair.access_token, 'Viewer', 'query Viewer { viewer { id } }'), error => error.unauthorized);
  const hold = fake.hold('refresh');
  const pending = client.refresh({ client_id: 'invented-client', refresh_token: 'invented' });
  await hold.waitUntilHeld; hold.release(); await assert.rejects(pending, error => error.oauth === 'invalid_grant');
});

test('all write fields round trip and agent attribution can be false', async t => {
  const { reads, fake } = await setup(t);
  const time = '2026-01-01T00:00:00.000Z';
  const issue = await reads.createIssue({ id: 'i', team_id: 't', title: 'Title', description: 'plain', project_id: 'p', assignee_id: 'a', state_id: 's', label_ids: ['l'], priority: 3 });
  assert.deepEqual(issue, { id: 'i', identifier: 'EX-1', url: 'https://example.invalid/issue', title: 'Title', description: 'plain', priority: 3, team_id: 't', project_id: 'p', assignee_id: 'a', creator_id: fake.data.issues[0].creator.id, state_id: 's', label_ids: ['l'], created_at: time, updated_at: time, archived_at: null, trashed: false, agent_written: false, parent_id: null });
  const changed = await reads.updateIssue('i', { team_id: 't2', title: 'New', description: 'AGENT', project_id: 'p2', assignee_id: 'a2', state_id: 's2', label_ids: ['x'], add_label_ids: ['y'], remove_label_ids: ['x'], priority: 1 });
  assert.deepEqual(changed, { ...issue, title: 'New', description: 'AGENT', priority: 1, team_id: 't2', project_id: 'p2', assignee_id: 'a2', state_id: 's2', label_ids: ['y'], updated_at: '2026-01-01T00:00:00.001Z', agent_written: true });
  const comment = await reads.createComment({ id: 'c', issue_id: 'i', parent_id: 'parent', body: 'plain' });
  assert.deepEqual(comment, { id: 'c', issue_id: 'i', parent_id: 'parent', author: { id: fake.data.comments[0].user.id, name: 'Example Person' }, body: 'plain', created_at: time, updated_at: time, agent_written: false });
  assert.deepEqual(await reads.updateComment('c', { body: 'AGENT' }), { ...comment, body: 'AGENT', updated_at: '2026-01-01T00:00:00.001Z', agent_written: true });
  for (const [operation, action] of [['CreateIssue', () => reads.createIssue({ mystery: true })], ['UpdateIssue', () => reads.updateIssue('i', { mystery: true })], ['CreateComment', () => reads.createComment({ mystery: true })], ['UpdateComment', () => reads.updateComment('c', { mystery: true })]]) {
    const before = fake.requests(operation).length; await assert.rejects(action(), kind('invalid')); assert.equal(fake.requests(operation).length, before);
  }
});

test('authorize validates the request and token drop consumes the authorization code', async t => {
  const { fake, client } = await setup(t);
  const crypto = require('node:crypto');
  const verifier = 'invented-verifier';
  const params = { response_type: 'code', client_id: 'invented-client', redirect_uri: 'http://example.invalid/return', state: 'state', code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' };
  for (const change of [{ client_id: 'wrong' }, { response_type: 'token' }, { code_challenge_method: 'plain' }]) {
    const response = await fetch(client.authorizeUrl({ ...params, ...change }), { redirect: 'manual' }); assert.equal(response.status, 400);
  }
  const response = await fetch(client.authorizeUrl(params), { redirect: 'manual' });
  const code = new URL(response.headers.get('location')).searchParams.get('code');
  const input = { client_id: params.client_id, code, redirect_uri: params.redirect_uri, code_verifier: verifier };
  fake.dropReplyAfterApplying('token');
  await assert.rejects(client.exchangeCode(input), error => error.kind === 'offline' && error.sent);
  await assert.rejects(client.exchangeCode(input), error => error.oauth === 'invalid_grant');
});

test('token, refresh and revoke holds and failures use their operation names', { timeout: 2000 }, async t => {
  const { fake, client } = await setup(t);
  for (const [op, action] of [
    ['token', () => client.exchangeCode({ client_id: 'wrong', code: 'code', code_verifier: 'verifier', redirect_uri: 'http://example.invalid' })],
    ['refresh', () => client.refresh({ client_id: 'wrong', refresh_token: 'refresh' })],
    ['revoke', () => client.revoke({ access_token: 'token' })]
  ]) {
    const hold = fake.hold(op); fake.fail(op, { status: 403, body: {} });
    const pending = action(); pending.catch(() => {});
    await hold.waitUntilHeld; assert.equal(fake.requests(op).length, 1); hold.release();
    await assert.rejects(pending, kind('linear-error'));
  }
});

test('queued limit errors are independent from the sent request', async () => {
  const client = new LinearClient();
  client.active = 4;
  const first = client.place().catch(error => error);
  const second = client.place().catch(error => error);
  const sent = client.pause('2');
  const [one, two] = await Promise.all([first, second]);
  assert.notEqual(one, two); assert.notEqual(one, sent);
  sent.sent = true; assert.equal(one.sent, false); assert.equal(two.sent, false);
  client.close();
});

test('paging after a successful mutation reports an uncertain write', async t => {
  const { fake, reads } = await setup(t);
  fake.fail('IssueLabels', { status: 429 });
  await assert.rejects(reads.createIssue({ id: 'paged', team_id: 'team', title: 'Paged', label_ids: Array.from({ length: 21 }, (_, i) => `l${i}`) }), error => error.kind === 'linear-error' && error.sent === true);
});

test('malformed nested connections and rows are safe Linear errors', async t => {
  const { fake, reads } = await setup(t);
  for (const issues of [{}, { nodes: [] }, { nodes: [null], pageInfo: { hasNextPage: false } }, { nodes: [{ labels: null }], pageInfo: { hasNextPage: false } }]) {
    fake.fail('Issues', { body: { data: { issues } } });
    await assert.rejects(reads.issues(), error => error.kind === 'linear-error' && error.sent === true);
  }
});

test('update methods reject missing and non-string ids before sending', async t => {
  const { fake, reads } = await setup(t);
  for (const id of [undefined, null, 42, '']) {
    await assert.rejects(reads.updateIssue(id, {}), kind('invalid'));
    await assert.rejects(reads.updateComment(id, {}), kind('invalid'));
  }
  assert.equal(fake.requests('UpdateIssue').length, 0); assert.equal(fake.requests('UpdateComment').length, 0);
});

test('a place granted immediately before a pause does not send', async () => {
  let sent = 0;
  const client = new LinearClient({ fetch: async () => { sent++; return new Response('{}'); } });
  client.place = async () => { client.active++; client.pause('2'); };
  await assert.rejects(client.queryWith('invented', 'Viewer', ''), kind('busy'));
  assert.equal(sent, 0); assert.equal(client.active, 0); client.close();
});

test('the fake applies only variables referenced by the document', async t => {
  const { fake, client, reads, pair } = await setup(t);
  fake.data.teams.push({ id: 't1', name: 'One', key: 'ONE' }, { id: 't2', name: 'Two', key: 'TWO' });
  assert.deepEqual((await reads.teams({ teamId: 't1' })).items.map(row => row.id), ['t1']);
  const result = await client.queryWith(pair.access_token, 'Teams', 'query Teams($filter: TeamFilter) { teams(first: 50) { nodes { id } pageInfo { hasNextPage endCursor } } }', { filter: { id: { eq: 't1' } } });
  assert.equal(result.teams.nodes.length, 2);
});

test('incomplete identity is rejected before it can be saved', async t => {
  const { fake, reads } = await setup(t);
  for (const data of [ { viewer: {}, organization: { id: 'w', name: 'W', urlKey: 'w' } }, { viewer: { id: 'p', name: 'P' }, organization: { id: 'w', name: 'W' } } ]) {
    fake.fail('Viewer', { body: { data } }); await assert.rejects(reads.viewer(), error => error.kind === 'linear-error' && error.sent === true);
  }
});


test('fake token and revoke responses follow the service contract', async t => {
  const { fake } = await setup(t);
  const pair = fake.grant();
  assert.equal(pair.token_type, 'Bearer'); assert.equal(pair.scope, 'read write'); assert.equal(pair.expires_in, 86399);
  const revoke = token => fetch(`${fake.url}/oauth/revoke`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }) });
  assert.equal((await revoke('')).status, 401);
  assert.equal((await revoke('invented-unknown')).status, 400);
  assert.equal((await revoke(pair.access_token)).status, 200);
  assert.equal((await revoke(pair.access_token)).status, 400);
});

test('check follows token and place waits and refusal releases the place', async () => {
  let releaseToken, releaseFetch, checks = 0, calls = 0;
  const token = new Promise(resolve => { releaseToken = resolve; });
  const held = new Promise(resolve => { releaseFetch = resolve; });
  const client = new LinearClient({ fetch: async () => { calls++; await held; return new Response(JSON.stringify({ data: {} })); } });
  client.useSignin({ accessToken: () => token });
  const queries = Array.from({ length: 4 }, () => client.query('Q', 'query Q { x }'));
  const refused = client.query('Q', 'query Q { x }', {}, { check: () => { checks++; return false; } });
  assert.equal(checks, 0); releaseToken('token');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 4); assert.equal(checks, 0);
  releaseFetch(); await Promise.all(queries);
  await assert.rejects(refused, e => e.kind === 'workspace-changed' && e.sent === false);
  assert.equal(checks, 1); assert.equal(calls, 4); assert.equal(client.active, 0);
  await client.query('Q', 'query Q { x }'); assert.equal(calls, 5);
});

function changedIssue(id, updatedAt, extra = {}) {
  return { id, updatedAt, createdAt: updatedAt, archivedAt: null, labelIds: [], description: null, ...extra };
}

test('changed issues filter and include archived and trashed records newest first', async t => {
  const { fake, reads } = await setup(t);
  fake.data.issues.push(changedIssue('old', '2026-01-01'), changedIssue('archived', '2026-01-03', { archivedAt: '2026-01-04' }), changedIssue('trash', '2026-01-05', { trashed: true }));
  const result = await reads.changedIssues({ since: '2026-01-02' });
  assert.deepEqual(result.items.map(row => row.id), ['trash', 'archived']);
  assert.equal(result.items[0].trashed, true); assert.equal(result.items[1].archived_at, '2026-01-04');
  assert.deepEqual(fake.requests('ChangedIssues').at(-1).body.variables.filter, { updatedAt: { gte: '2026-01-02' } });
});

test('changed issues without a since time send no filter and respect first', async t => {
  const { fake, reads } = await setup(t);
  fake.data.issues.push(changedIssue('old', '2026-01-01'), changedIssue('new', '2026-01-02'));
  const result = await reads.changedIssues({ since: null, first: 1 });
  assert.deepEqual(result.items.map(row => row.id), ['new']); assert.ok(result.next);
  assert.equal(Object.hasOwn(fake.requests('ChangedIssues').at(-1).body.variables, 'filter'), false);
});

test('changed issue cursor survives an edit between pages', async t => {
  const { fake, reads } = await setup(t);
  fake.data.issues.push(changedIssue('a', '2026-01-03'), changedIssue('b', '2026-01-02'), changedIssue('c', '2026-01-01'));
  const first = await reads.changedIssues({ first: 1 });
  fake.data.issues[1].updatedAt = '2026-01-04';
  const rest = await reads.changedIssues({ first: 2, after: first.next });
  assert.deepEqual(first.items.map(row => row.id), ['a']); assert.deepEqual(rest.items.map(row => row.id), ['c']); assert.equal(rest.next, null);
});

test('changed issue records complete labels beyond the first page', async t => {
  const { fake, reads } = await setup(t);
  const labels = Array.from({ length: 25 }, (_, i) => `l${i}`);
  fake.data.issues.push(changedIssue('many', '2026-01-01', { labelIds: labels }));
  assert.deepEqual((await reads.changedIssues()).items[0].label_ids, labels);
});

test('changed comments filter and page including comments without an issue', async t => {
  const { fake, reads } = await setup(t);
  fake.data.comments.push({ id: 'old', updatedAt: '2026-01-01', issueId: 'i' }, { id: 'new', updatedAt: '2026-01-03', issueId: null }, { id: 'middle', updatedAt: '2026-01-02', issueId: 'i', archivedAt: '2026-01-04' });
  const first = await reads.changedComments({ since: '2026-01-02', first: 1 });
  const rest = await reads.changedComments({ since: '2026-01-02', first: 1, after: first.next });
  assert.deepEqual(first.items.map(row => [row.id, row.issue_id]), [['new', null]]); assert.deepEqual(rest.items.map(row => row.id), ['middle']); assert.equal(rest.next, null);
  assert.deepEqual(fake.requests('ChangedComments')[0].body.variables.filter, { updatedAt: { gte: '2026-01-02' } });
});

test('issue reads expose true and false trashed states', async t => {
  const { fake, reads } = await setup(t);
  fake.data.issues.push(changedIssue('normal', '2026-01-01'), changedIssue('trashed', '2026-01-02', { trashed: true }));
  assert.equal((await reads.issue('normal')).trashed, false); assert.equal((await reads.issue('trashed')).trashed, true);
  assert.equal((await reads.issues()).items.find(row => row.id === 'normal').trashed, false);
});

test('project handles do not expose workspace change reads', async () => {
  const { Linear } = require('../app/linear');
  const workspace = { signedIn: () => true, signin: { owner: () => null }, reads: { projectTeams: async id => ({ items: [{ id }], next: null }) } };
  let current = 'w';
  const service = { projects: { key: async () => ({ key: 'p' }), current: () => current, uses: (_, id) => current === id }, items: new Map([['w', workspace]]) };
  const handle = await Linear.prototype.forProject.call(service, { machine: 'm', project: 'p' });
  assert.equal('changedIssues' in handle, false);
  assert.equal('changedComments' in handle, false);
  assert.deepEqual(await handle.projectTeams('project'), { items: [{ id: 'project' }], next: null });
  current = 'other';
  assert.throws(() => handle.projectTeams('project'), e => e.kind === 'workspace-changed');
});

test('board issue filters compose and expose creator, states, labels and archived records', async t => {
  const { fake, reads } = await setup(t);
  fake.identity({ id: 'me', name: 'Me' }, { id: 'workspace', name: 'Workspace', url_key: 'workspace' });
  const { seedBoardWorkspace } = require('./helpers/linear-service');
  seedBoardWorkspace(fake);
  const created = await reads.createIssue({ id: 'mine', team_id: 'team-a', title: 'MiXeD 77', assignee_id: 'other', state_id: 'open-a' });
  await reads.createIssue({ id: 'done', team_id: 'team-a', title: 'mixed', state_id: 'done-a' });
  await reads.createIssue({ id: 'other-team', team_id: 'team-b', title: 'mixed', state_id: 'open-b' });
  fake.data.states.push({ id: 'cancel', name: 'Canceled', type: 'canceled', position: 3, team: { id: 'team-a' } });
  fake.data.states.push({ id: 'duplicate', name: 'Duplicate', type: 'duplicate', position: 4, team: { id: 'team-a' } });
  await reads.createIssue({ id: 'cancelled', team_id: 'team-a', title: 'mixed', state_id: 'cancel' });
  await reads.createIssue({ id: 'duplicate', team_id: 'team-a', title: 'mixed', state_id: 'duplicate' });
  await reads.createIssue({ id: 'not-mine', team_id: 'team-a', title: 'mixed', state_id: 'open-a', assignee_id: 'other' });
  await reads.createIssue({ id: 'assigned-mine', team_id: 'team-a', title: 'mixed', state_id: 'open-a', assignee_id: 'me' });
  fake.data.issues.find(row => row.id === 'not-mine').creator = { id: 'other' };
  fake.data.issues.find(row => row.id === 'assigned-mine').creator = { id: 'other' };
  fake.data.issues[0].number = 123;
  fake.data.issues.find(row => row.id === 'other-team').number = 123;
  assert.equal(created.creator_id, 'me');
  assert.deepEqual((await reads.issues({ filter: { mine: 'me', open: true, team_id: 'team-a', text: 'mIxEd' } })).items.map(row => row.id), ['mine', 'assigned-mine']);
  assert.deepEqual((await reads.issues({ filter: { text: 'ABC-123' } })).items.map(row => row.id), ['mine']);
  assert.deepEqual((await reads.issues({ filter: { text: '123' } })).items.map(row => row.id), ['mine', 'other-team']);
  assert.deepEqual((await reads.issues({ filter: { text: '77' } })).items.map(row => row.id), ['mine']);
  assert.equal((await reads.workflowStates({ teamId: 'team-a' })).items[0].position, 1);
  assert.equal((await reads.labels({ teamId: 'team-a' })).items[0].is_group, true);
  fake.data.issues[0].archivedAt = '2026-01-01';
  assert.equal((await reads.issues({ filter: { ids: ['mine'] } })).items.length, 0);
  assert.equal((await reads.issues({ filter: { ids: ['mine'] }, archived: true })).items.length, 1);
  await assert.rejects(reads.issues({ archived: true }), kind('invalid'));
});

test('project teams page after fifty', async t => {
  const { fake, reads } = await setup(t);
  fake.data.teams.push(...Array.from({ length: 51 }, (_, i) => ({ id: `t${i}`, name: `Team ${i}`, key: `T${i}` })));
  fake.data.projects.push({ id: 'project', name: 'Project', teamIds: fake.data.teams.map(team => team.id) });
  const first = await reads.projectTeams('project');
  assert.equal(first.items.length, 50);
  assert.equal((await reads.projectTeams('project', { after: first.next })).items[0].id, 't50');
});

test('signed file uploads preserve exact overlapping bytes and recover a lost storage reply', async t => {
  const { upload, download, LIMIT } = require('../app/linear/files');
  const fake = await startFakeLinear(); t.after(() => fake.close());
  const token = fake.grant().access_token;
  const client = new LinearClient({ baseUrl: fake.url });
  client.useSignin({ accessToken: async () => token });
  fake.data.issues.push({ id: 'file-issue', assignee: { id: 'teammate' } });
  const bytes = [Buffer.alloc(4 * 1024 * 1024, 0xcb), Buffer.alloc(4 * 1024 * 1024, 0xe1)];
  const assets = [];
  const input = { issueId: 'file-issue', assigneeId: 'teammate', filename: 'transfer.json' };
  const hold = fake.hold('AssetPut');
  fake.dropReplyAfterApplying('AssetPut');
  const transfers = bytes.map((buffer, index) => upload(client, () => true, {
    ...input, bytes: buffer, onAsset: async url => { assets[index] = url; }
  }));
  const settlement = Promise.allSettled(transfers);
  const deadline = Date.now() + 2000;
  try {
    while (fake.requests('AssetPut').length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(fake.requests('AssetPut').length, 2);
    assert.equal(assets.length, 2);
  } finally { hold.release(); }
  const results = await settlement;
  assert.equal(results.filter(result => result.status === 'rejected' && result.reason.kind === 'offline').length, 1);
  const recovered = await Promise.all(bytes.map((buffer, index) => upload(client, () => true, { ...input, bytes: buffer, assetUrl: assets[index] })));
  assert.deepEqual(recovered, assets.map(assetUrl => ({ assetUrl })));
  const calls = fake.requests('AssetPut');
  assert(calls.some(call => call.body.equals(bytes[0])));
  assert(calls.some(call => call.body.equals(bytes[1])));
  assert(calls.every(({ headers }) => !headers.authorization && !headers.cookie && headers['x-goog-test'] === 'required'
    && headers['content-type'] === 'application/json' && headers['cache-control'] === 'public, max-age=31536000'));
  assert.deepEqual(fake.requests('FileUpload').map(({ body }) => body.variables),
    bytes.map(buffer => ({ filename: 'transfer.json', size: buffer.length, type: 'application/json' })));
  assert(fake.requests('FileUpload').every(({ body }) => body.query.includes('makePublic: false')));
  assert(fake.requests('AssetGet').every(({ headers }) => headers.authorization === `Bearer ${token}`));
  await assert.rejects(upload(client, () => true, { ...input, bytes: Buffer.alloc(LIMIT + 1) }), { kind: 'invalid' });
  await assert.rejects(upload(client, () => true, { ...input, bytes: new Uint8Array(8) }), { kind: 'invalid' });
  await assert.rejects(upload(client, () => true, { ...input, bytes: Buffer.from('different'), assetUrl: assets[0] }), { kind: 'conflict' });
  assert.equal(fake.requests('FileUpload').length, 2);
  assert.deepEqual(await download(client, () => true, { assetUrl: assets[0] }), bytes[0]);
});
