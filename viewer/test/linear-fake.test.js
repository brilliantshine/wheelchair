'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { startFakeLinear } = require('./helpers/linear');

test('workspace isolation, controls and OAuth identities', async t => {
  const fake = await startFakeLinear(); t.after(() => fake.close());
  const a = fake.workspace({ name: 'A', clientId: 'app-a', person: { id: 'pa', name: 'Alice' } });
  const b = fake.workspace({ name: 'B', clientId: 'app-b', person: { id: 'pb', name: 'Bob' } });
  a.data.issues.push({ id: 'issue-a', title: 'A' }); b.data.issues.push({ id: 'issue-b', title: 'B' });
  const graph = (pair, operationName, query, variables = {}) => fetch(`${fake.url}/graphql`, { method: 'POST', headers: { authorization: `Bearer ${pair.access_token}` }, body: JSON.stringify({ operationName, query, variables }) });
  const viewer = pair => graph(pair, 'Viewer', '{ viewer { id name } organization { id name } }');
  const issues = pair => graph(pair, 'Issues', 'query($filter: IssueFilter) { issues(filter: $filter) { nodes { id title } } }', { filter: { id: { eq: 'issue-a' } } });
  const pa = a.grant(), pb = b.grant();
  assert.equal((await (await viewer(pa)).json()).data.viewer.id, 'pa');
  assert.equal((await (await viewer(pb)).json()).data.organization.id, b.id);
  assert.equal((await (await issues(pa)).json()).data.issues.nodes.length, 1);
  assert.equal((await (await issues(pb)).json()).data.issues.nodes.length, 0);
  const held = a.hold('Viewer'); const pending = viewer(pa); await held.waitUntilHeld;
  assert.equal((await viewer(pb)).status, 200); held.release(); assert.equal((await pending).status, 200);
  a.limit({}); assert.equal((await viewer(pa)).status, 429); assert.equal((await viewer(pb)).status, 200);
  a.fail('Viewer', { status: 500 }); assert.equal((await viewer(pa)).status, 500); assert.equal((await viewer(pb)).status, 200);
  a.outage(true); assert.equal((await viewer(pa)).status, 503); assert.equal((await viewer(pb)).status, 200); a.outage(false);
  const post = (path, values) => fetch(`${fake.url}/oauth/${path}`, { method: 'POST', body: new URLSearchParams(values) });
  const refreshed = await post('token', { grant_type: 'refresh_token', client_id: a.clientId, refresh_token: pa.refresh_token });
  assert.equal(refreshed.status, 200); assert.equal((await viewer(pb)).status, 200);
  assert.equal((await post('revoke', { token: pa.access_token })).status, 200); assert.equal((await viewer(pb)).status, 200);
  assert.equal((await viewer(pa)).status, 401);
  const verifier = 'verifier'; const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  async function approve(client, destination) {
    const params = new URLSearchParams({ client_id: client, response_type: 'code', code_challenge_method: 'S256', code_challenge: challenge, redirect_uri: 'http://localhost/return', state: 'state' });
    if (destination) fake.approveIn(destination);
    return fetch(`${fake.url}/oauth/authorize?${params}`, { redirect: 'manual' });
  }
  const wrong = await approve(a.clientId, b); assert.equal(wrong.status, 400); assert.match(wrong.headers.get('content-type'), /text\/html/); assert.equal(wrong.headers.get('location'), null);
  fake.landIn(b); const landed = await approve(a.clientId); const code = new URL(landed.headers.get('location')).searchParams.get('code');
  const exchange = await post('token', { grant_type: 'authorization_code', client_id: a.clientId, code, code_verifier: verifier, redirect_uri: 'http://localhost/return' });
  const landedPair = await exchange.json(); assert.equal((await (await viewer(landedPair)).json()).data.organization.id, b.id);
  a.signInAs({ id: 'pa2', name: 'Alicia' });
  const approval = await approve(a.clientId); const nextCode = new URL(approval.headers.get('location')).searchParams.get('code');
  const nextPair = await (await post('token', { grant_type: 'authorization_code', client_id: a.clientId, code: nextCode, code_verifier: verifier, redirect_uri: 'http://localhost/return' })).json();
  assert.equal((await (await viewer(nextPair)).json()).data.viewer.id, 'pa2');
  const old = b.grant(); b.signInAs({ id: 'pb2', name: 'Bea' }); assert.equal((await (await viewer(old)).json()).data.viewer.id, 'pb');
  assert.ok(fake.allRequests().some(call => call.op === 'Viewer' && call.workspace === b.id && call.token === pb.access_token));
});

test('matched failures leave other requests alone and remain available', async t => {
  const fake = await startFakeLinear(); t.after(() => fake.close());
  const token = fake.grant().access_token;
  const send = id => fetch(`${fake.url}/graphql`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ operationName: 'Labels', query: 'query Labels { issueLabels { nodes { id } } }', variables: { filter: { id: { eq: id } } } }) });
  fake.fail('Labels', { status: 503, match: variables => variables.filter?.id?.eq === 'target' });
  assert.equal((await send('other')).status, 200);
  assert.equal((await send('target')).status, 503);
  assert.equal((await send('target')).status, 200);
});

test('change documents control ordering, size and archived inclusion', async t => {
  const fake = await startFakeLinear(); t.after(() => fake.close());
  fake.data.issues.push({ id: 'old', updatedAt: '2026-01-01' }, { id: 'archived', updatedAt: '2026-01-03', archivedAt: '2026-01-04' }, { id: 'new', updatedAt: '2026-01-02' });
  const token = fake.grant().access_token;
  const query = 'query ChangedIssues($size: Int!, $arch: Boolean!) { issues(first: $size, orderBy: updatedAt, includeArchived: $arch) { nodes { id } pageInfo { hasNextPage endCursor } } }';
  async function send(doc, variables = { size: 2, arch: true }) {
    const response = await fetch(`${fake.url}/graphql`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ operationName: 'ChangedIssues', query: doc, variables }) });
    return (await response.json()).data.issues.nodes.map(row => row.id);
  }
  assert.deepEqual(await send(query), ['archived', 'new']);
  assert.deepEqual(await send(query.replace('orderBy: updatedAt, ', '')), ['old', 'archived']);
  assert.deepEqual(await send(query.replace('first: $size, ', '')), ['archived', 'new', 'old']);
  assert.deepEqual(await send(query.replace('includeArchived: $arch', '')), ['new', 'old']);
  assert.deepEqual(await send(query.replace('first: $size', 'first: 1').replace('includeArchived: $arch', 'includeArchived: true')), ['archived']);
});

test('change operations return only the authenticated workspace rows', async t => {
  const fake = await startFakeLinear(); t.after(() => fake.close());
  const a = fake.workspace({ name: 'A' }), b = fake.workspace({ name: 'B' });
  for (const [w, id] of [[a, 'a'], [b, 'b']]) { w.data.issues.push({ id, updatedAt: '2026-01-01' }); w.data.comments.push({ id, updatedAt: '2026-01-01' }); }
  async function get(w, operation, root) {
    const query = `query ${operation} { ${root}(orderBy: updatedAt, includeArchived: true) { nodes { id } } }`;
    const response = await fetch(`${fake.url}/graphql`, { method: 'POST', headers: { authorization: `Bearer ${w.grant().access_token}` }, body: JSON.stringify({ operationName: operation, query }) });
    return (await response.json()).data[root].nodes.map(row => row.id);
  }
  for (const [operation, root] of [['ChangedIssues', 'issues'], ['ChangedComments', 'comments']]) {
    assert.deepEqual(await get(a, operation, root), ['a']); assert.deepEqual(await get(b, operation, root), ['b']);
  }
});

test('fake rejects unknown issue filters', async t => {
  const fake = await startFakeLinear();
  t.after(() => fake.close());
  const token = fake.grant().access_token;
  async function query(operation, root, type, filter) {
    const response = await fetch(`${fake.url}/graphql`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ operationName: operation, query: `query ${operation}($filter: ${type}) { ${root}(filter: $filter) { nodes { id } } }`, variables: { filter } }) });
    return response.ok;
  }
  assert.equal(await query('Issues', 'issues', 'IssueFilter', { and: [{ team: { key: { eq: 'ABC' } } }, { or: [{ state: { type: { nin: ['completed'] } } }] }] }), true);
  for (const filter of [{ invented: { eq: 'x' } }, { and: [{ invented: {} }] }, { or: [{ invented: {} }] }, { team: { invented: {} } }, { state: { type: { invented: [] } } }]) {
    assert.equal(await query('Issues', 'issues', 'IssueFilter', filter), false);
  }
  assert.equal(await query('Projects', 'projects', 'ProjectFilter', { number: { eq: 123 } }), false);
});

test('resource mutations, id lookups, duplicate ids, role and operation refusals', async t => {
  const fake = await startFakeLinear(); t.after(() => fake.close());
  const w = fake.workspace({ name: 'Resource workspace', person: { id: 'p', name: 'P', role: 'guest' } });
  const token = w.grant().access_token;
  async function graph(operationName, query, variables = {}) {
    const response = await fetch(`${fake.url}/graphql`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ operationName, query, variables }) });
    return response.json();
  }
  assert.equal((await graph('Role', 'query Role { viewer { role } }')).data.viewer.role, 'guest');
  for (const [name, source, field, root, input] of [
    ['Label', 'labels', 'issueLabel', 'issueLabelCreate', { name: 'Label', color: '#112233' }],
    ['Team', 'teams', 'team', 'teamCreate', { name: 'Team', key: 'TEAM' }],
    ['WorkflowState', 'states', 'workflowState', 'workflowStateCreate', { name: 'State', type: 'started', teamId: 'team', color: '#112233' }],
    ['Project', 'projects', 'project', 'projectCreate', { name: 'Project', teamIds: ['team'] }]
  ]) {
    const id = crypto.randomUUID(), create = `mutation Create${name}($input: Input!) { ${root}(input: $input) { success ${field} { id name } } }`;
    const lookup = `query Lookup${name}($id: String!) { ${field}(id: $id) { id name } }`;
    assert((await graph(`Lookup${name}`, lookup, { id })).errors);
    assert.equal((await graph(`Create${name}`, create, { input: { ...input, id } })).data[root][field].id, id);
    assert.equal((await graph(`Lookup${name}`, lookup, { id })).data[field].name, input.name);
    assert((await graph(`Create${name}`, create, { input: { ...input, id } })).errors);
    assert.equal(w.data[source].length, 1);
    const list = { Label: ['Labels', 'issueLabels', 'IssueLabelFilter'], Team: ['Teams', 'teams', 'TeamFilter'], WorkflowState: ['WorkflowStates', 'workflowStates', 'WorkflowStateFilter'], Project: ['Projects', 'projects', 'ProjectFilter'] }[name];
    const query = `query ${list[0]}($filter: ${list[2]}) { ${list[1]}(filter: $filter) { nodes { id } pageInfo { hasNextPage endCursor } } }`;
    assert.equal((await graph(list[0], query, { filter: { id: { eq: id } } })).data[list[1]].nodes.length, 1);
    assert.equal((await graph(list[0], query, { filter: { id: { eq: crypto.randomUUID() } } })).data[list[1]].nodes.length, 0);
    for (const code of ['FORBIDDEN', 'INPUT_ERROR']) {
      w.fail(`Create${name}`, { code });
      assert.equal((await graph(`Create${name}`, create, { input: { ...input, id: crypto.randomUUID() } })).errors[0].extensions.code, code);
      assert.equal(w.data[source].length, 1);
    }
  }
});

test('a team created without a key gets a generated key', async t => {
  const fake = await startFakeLinear(); t.after(() => fake.close());
  const w = fake.workspace({ name: 'Workspace', person: { id: 'p', name: 'P' } });
  const token = w.grant().access_token;
  const response = await fetch(`${fake.url}/graphql`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ operationName: 'CreateTeam', query: 'mutation CreateTeam($input: TeamCreateInput!) { teamCreate(input: $input) { success team { key } } }', variables: { input: { id: crypto.randomUUID(), name: 'Example' } } }) });
  const body = await response.json();
  assert.ok(body.data.teamCreate.team.key);
});

test('fake validates IssueNotification fragment and confirmed notification filters', async t => {
  const fake = await startFakeLinear(); t.after(() => fake.close());
  const w = fake.workspace({ name: 'Notif workspace', person: { id: 'u1', name: 'U1' } });
  w.data.notifications.push(
    { id: 'n-old', type: 'issueCommentMention', category: 'mentions', commentId: 'c-old', issueId: 'i-old', user: { id: 'u1' }, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z', readAt: null, archivedAt: null },
    { id: 'n-new', type: 'issueCommentMention', category: 'mentions', commentId: 'c-new', issueId: 'i-new', user: { id: 'u1' }, createdAt: '2027-01-01T00:00:00.000Z', updatedAt: '2027-01-01T00:00:00.000Z', readAt: null, archivedAt: null }
  );
  const token = w.grant().access_token;
  async function send(nodeSelection, filter = { type: { eq: 'issueCommentMention' } }) {
    const query = `query MentionNotifications($first: Int!, $after: String, $filter: NotificationFilter) { notifications(first: $first, after: $after, filter: $filter, orderBy: updatedAt, includeArchived: true) { nodes { ${nodeSelection} } pageInfo { hasNextPage endCursor } } }`;
    const response = await fetch(`${fake.url}/graphql`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ operationName: 'MentionNotifications', query, variables: { first: 50, after: null, filter } }) });
    return { ok: response.ok, body: await response.json() };
  }
  const good = await send('id type ... on IssueNotification { commentId issueId }', { type: { eq: 'issueCommentMention' }, createdAt: { gte: '2026-12-31T00:00:00.000Z' }, updatedAt: { gte: '2026-12-31T00:00:00.000Z' } });
  assert.equal(good.ok, true);
  assert.deepEqual(good.body.data.notifications.nodes, [{ id: 'n-new', type: 'issueCommentMention', commentId: 'c-new', issueId: 'i-new' }]);
  for (const badSelection of ['id ... on IssueCommentMentionNotification { commentId issueId }', 'id ... on UnknownNotification { commentId issueId }', 'id commentId issueId']) {
    const res = await send(badSelection);
    assert.equal(res.ok, false, `expected invalid selection to fail: ${badSelection}`);
    assert.ok(Array.isArray(res.body.errors) && res.body.errors.length > 0);
  }
  const badNested = await fetch(`${fake.url}/graphql`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ operationName: 'MentionNotifications', query: 'query MentionNotifications { notifications(first: 10, orderBy: updatedAt, includeArchived: true) { nodes { id } pageInfo { ... on IssueNotification { hasNextPage } } } }', variables: {} }) });
  assert.equal(badNested.ok, false);
  for (const badFilter of [{ category: { eq: 'mentions' } }, { id: { eq: 'n-new' } }]) {
    const res = await send('id ... on IssueNotification { commentId issueId }', badFilter);
    assert.equal(res.ok, false, `expected unconfirmed filter to fail: ${JSON.stringify(badFilter)}`);
  }
});
