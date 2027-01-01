'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { Hub } = require('../app/hub');
const { Readable } = require('node:stream');
const routes = require('../app/linear/routes');
const { startFakeLinear } = require('./helpers/linear');
const { runDir } = require('../../test-support/run-dir');
const { AGENT_LINE } = require('../app/linear/writes');
const PROJECT = JSON.stringify(['hub', '/project']);

async function setup(t, initialTime = 1800000000000) {
  let time = initialTime;
  const now = () => time;
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-writes-'));
  const fake = await startFakeLinear({ now });
  fake.identity({ id: 'person', name: 'Person' }, { id: 'workspace', name: 'Workspace', url_key: 'example' });
  const origin = 'http://127.0.0.1:4567';
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
  async function create() {
    const previous = process.env.WHEELCHAIR_LINEAR_TEST_URL; process.env.WHEELCHAIR_LINEAR_TEST_URL = fake.url;
    const hub = new Hub({ stateDir: dir, now, origins: { loopback: origin }, linearTickInterval: 3600000, codeVersion: 'invented' });
    if (previous === undefined) delete process.env.WHEELCHAIR_LINEAR_TEST_URL; else process.env.WHEELCHAIR_LINEAR_TEST_URL = previous;
    hub.linear.baseUrl = fake.url; await hub.init(); return hub;
  }
  let hub = await create();
  t.after(async () => { await hub.close(); await fake.close(); });
  async function route(action, value) {
    const req = Readable.from([Buffer.from(JSON.stringify(value))]); req.method = 'POST'; req.headers = { origin };
    let result;
    await routes.handle(hub, req, {}, new URL(origin), ['settings', 'linear', action], (_, status, body) => { result = { status, body }; });
    return result;
  }
  const start = await route('sign-in', { project: { machine: 'hub', path: '/project' }, client_id: 'invented-client', from: null, waiting: 0 });
  assert.equal(new URL(start.body.url).searchParams.get('scope'), 'read,write');
  const response = await fetch(start.body.url, { redirect: 'manual' }); const url = new URL(response.headers.get('location'));
  const connected = await route('return', { state: url.searchParams.get('state'), code: url.searchParams.get('code') });
  assert.equal(connected.body.outcome, 'connected');
  return { dir, fake, get hub() { return hub; }, get linear() { return hub.linear; }, get workspace() { return hub.linear.items.get('workspace'); }, advance(ms) { time += ms; }, async restart() { await hub.close(); hub = await create(); }, async tick() { hub.linear.tick(); await Promise.all([...hub.linear.items.values()].map(w => w.ticking)); } };
}
async function until(check) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) { const value = await check(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('condition did not become true');
}
async function held(hold) { await Promise.race([hold.waitUntilHeld, new Promise((_, reject) => { const timer = setTimeout(() => reject(new Error('request was not held')), 2000); timer.unref(); })]); }
async function settled(ctx, key) { return until(() => { const result = ctx.workspace.writes.get(PROJECT, key); return result?.status === 'settled' && result; }); }
const crypto = require('node:crypto');
const { validateResource } = require('../app/linear/resources');
const { sentence } = require('../app/linear/refusals');
const cases = [
  ['label', 'createLabel', { name: ' Label ' }, 'CreateLabel'],
  ['team', 'createTeam', { name: ' Team ', key: 'TM' }, 'CreateTeam'],
  ['state', 'createWorkflowState', { name: ' State ', team_id: 'team-a', type: 'started', color: '#123456' }, 'CreateWorkflowState'],
  ['project', 'createProject', { name: ' Project ', team_ids: ['team-a'] }, 'CreateProject']
];
test('resource creates preserve supplied ids, convert records and add no attribution', async t => {
  const ctx = await setup(t);
  for (const [resource, op, input, operation] of cases) {
    const id = crypto.randomUUID(), key = resource;
    await ctx.workspace.writes.add(PROJECT, { key, id, op, input });
    const result = await settled(ctx, key);
    assert.equal(result.ok, true); assert.equal(result.id, id); assert.equal(result.record.id, id);
    assert.equal(result.record.name, input.name.trim());
    const expected = { label: { id, name: 'Label', color: '#6b7280', team_id: null, is_group: false }, team: { id, name: 'Team', key: 'TM' }, state: { id, name: 'State', type: 'started', position: 0, team_id: 'team-a' }, project: { id, name: 'Project' } };
    assert.deepEqual(result.record, expected[resource]);
    const sent = ctx.fake.requests(operation)[0].body.variables.input;
    assert.equal(sent.id, id); assert.equal(sent.name, input.name.trim());
    assert(!JSON.stringify(sent).includes(AGENT_LINE));
  }
  assert.equal(ctx.fake.data.labels[0].color, '#6b7280');
});
test('resource validation rejects invalid inputs', () => {
  for (const name of ['©', '®', '™']) assert.equal(validateResource('label', { name }).name, name);
  assert.throws(() => validateResource('label', { name: '©️' }), e => e.kind === 'invalid');
  for (const [resource, input] of [['label', { name: ' ' }], ['label', { name: 'a'.repeat(81) }], ['label', { name: '😀' }], ['label', { name: '🇺🇸' }], ['label', { name: '1️⃣' }], ['label', { name: 'a', color: 'red' }], ['state', { name: 'a', team_id: 't', type: 'bad', color: '#123456' }], ['project', { name: 'a', team_ids: [] }], ['team', { name: 'a', unknown: true }]]) assert.throws(() => validateResource(resource, input), e => e.kind === 'invalid');
});
test('uncertain resource creates reconcile before resending', async t => {
  const ctx = await setup(t);
  for (const [resource, op, input, operation] of cases) {
    ctx.fake.dropReplyAfterApplying(operation);
    const id = crypto.randomUUID(); await ctx.workspace.writes.add(PROJECT, { key: resource, id, op, input });
    await until(() => ctx.workspace.writes.get(PROJECT, resource)?.status === 'uncertain');
    ctx.advance(5000); await ctx.tick(); const result = await settled(ctx, resource); assert.equal(result.ok, true); assert.equal(result.id, id);
    assert.equal(ctx.fake.requests(operation).length, 1);
  }
});
test('findExisting pages and respects scope, type and group labels', async t => {
  const ctx = await setup(t), handle = await ctx.linear.forProject({ machine: 'hub', project: '/project' });
  for (let i = 0; i < 51; i++) ctx.fake.data.labels.push({ id: `l${i}`, name: i === 50 ? 'Target' : `Other${i}`, color: '#000000', team: null, isGroup: i === 0 });
  ctx.fake.data.labels.unshift({ id: 'group', name: 'Target', color: '#000000', team: null, isGroup: true });
  ctx.fake.data.labels.unshift({ id: 'team', name: 'Target', color: '#000000', team: { id: 't' }, isGroup: false });
  assert.equal((await handle.findExisting('label', { name: ' target ' })).id, 'l50');
  assert.equal((await handle.findExisting('label', { name: 'target', team_id: 't' })).id, 'team');
  ctx.fake.data.states.push({ id: 'other-state', name: 'Open', type: 'started', position: 0, team: { id: 'other' } });
  ctx.fake.data.states.push({ id: 's', name: 'Open', type: 'started', position: 1, team: { id: 't' } });
  assert.equal(await handle.findExisting('state', { name: 'open', team_id: 't', type: 'completed' }), null);
  assert.equal((await handle.findExisting('state', { name: 'open', team_id: 't', type: 'started' })).id, 's');
  ctx.fake.data.teams.push({ id: 'team', name: 'Alpha', key: 'A' });
  ctx.fake.data.projects.push({ id: 'project', name: 'Example' });
  assert.equal((await handle.findExisting('team', { name: ' alpha ' })).id, 'team');
  assert.equal((await handle.findExisting('project', { name: ' EXAMPLE ' })).id, 'project');
});
test('findById reads each resource and distinguishes missing from failed requests', async t => {
  const ctx = await setup(t), handle = await ctx.linear.forProject({ machine: 'hub', project: '/project' });
  for (const [resource, op, input] of cases) {
    const id = crypto.randomUUID();
    await ctx.workspace.writes.add(PROJECT, { key: resource, id, op, input });
    const created = await settled(ctx, resource);
    assert.deepEqual(await handle.findById(resource, id), created.record);
  }
  assert.equal(await handle.findById('label', crypto.randomUUID()), null);
  await assert.rejects(handle.findById('unknown', 'id'), error => error.kind === 'invalid');
  ctx.fake.fail('Labels', { status: 503 });
  await assert.rejects(handle.findById('label', crypto.randomUUID()));
});
test('role failure is isolated and active issue count pages without archived issues', async t => {
  const ctx = await setup(t), handle = await ctx.linear.forProject({ machine: 'hub', project: '/project' });
  assert.equal(await handle.role(), 'member'); ctx.fake.fail('Role', { code: 'FORBIDDEN' }); assert.equal(await handle.role(), null);
  for (let i = 0; i < 752; i++) ctx.fake.data.issues.push({ id: String(i), archivedAt: i === 0 ? '2020-01-01' : null });
  assert.equal(await handle.activeIssueCount(250), 500); assert.equal(ctx.fake.requests('ActiveIssueIds').length, 2);
  assert(!ctx.fake.requests('ActiveIssueIds')[0].body.query.includes('includeArchived'));
  assert.equal(await handle.activeIssueCount(1000), 751); assert.equal(ctx.fake.requests('ActiveIssueIds').length, 6);
});
test('uncertain missing resources are sent again with the original id', async t => {
  const ctx = await setup(t);
  for (const [resource, op, input, operation] of cases) {
    const source = { label: 'labels', team: 'teams', state: 'states', project: 'projects' }[resource];
    ctx.fake.dropReplyAfterApplying(operation); const id = crypto.randomUUID();
    await ctx.workspace.writes.add(PROJECT, { key: resource, id, op, input });
    await until(() => ctx.workspace.writes.get(PROJECT, resource)?.status === 'uncertain');
    ctx.fake.data[source].splice(0); ctx.advance(5000); await ctx.tick();
    const result = await settled(ctx, resource); assert.equal(result.ok, true); assert.equal(result.id, id);
    assert.deepEqual(ctx.fake.requests(operation).map(req => req.body.variables.input.id), [id, id]);
  }
});
test('restart after a sending resource checks the saved id first', async t => {
  const ctx = await setup(t), hold = ctx.fake.hold('CreateLabel');
  ctx.fake.dropReplyAfterApplying('CreateLabel'); const id = crypto.randomUUID();
  await ctx.workspace.writes.add(PROJECT, { key: 'restart', id, op: 'createLabel', input: { name: 'After restart' } });
  await held(hold); const restarting = ctx.restart(); hold.release(); await restarting;
  ctx.advance(5000); await ctx.tick(); assert.equal((await settled(ctx, 'restart')).record.id, id);
  assert.equal(ctx.fake.data.labels.length, 1); assert.equal(ctx.fake.requests('CreateLabel').length, 1);
});
test('resource writes reject changed approval owner and invalid ids', async t => {
  const ctx = await setup(t);
  for (const owner of [{ workspace_id: 'other', person_id: 'person' }, { workspace_id: 'workspace', person_id: 'other' }]) {
    await assert.rejects(ctx.workspace.writes.add(PROJECT, { key: 'owner', op: 'createTeam', input: { name: 'Team' }, owner }), e => e.kind === 'workspace-changed');
  }
  await assert.rejects(ctx.workspace.writes.add(PROJECT, { key: 'id', id: 'bad', op: 'createTeam', input: { name: 'Team' } }), e => e.kind === 'invalid');
  assert.equal(ctx.fake.requests('CreateTeam').length, 0);
});
test('refusal sentences match each specified case', () => {
  const base = { name: 'Name', team: 'Alpha', workspace: 'Acme', type: 'started', parent: 'Parent' };
  const checks = [
    [{ kind: 'not-allowed', resource: 'team' }, "Linear won't let you create teams. Ask a workspace admin to create Name in Acme, or allow you to create teams. If Acme is on Linear's free plan, it may also have reached its limit of 2 teams."],
    [{ kind: 'not-allowed', resource: 'project' }, "Linear won't let you create projects. Ask a workspace admin to create Name in Acme, or allow you to create projects."],
    [{ kind: 'not-allowed', resource: 'state' }, 'Linear refused the workflow state. Ask a workspace admin or Alpha team owner to create Name as a state of type started, or give you permission to create workflow states for Alpha.'],
    [{ kind: 'not-allowed', resource: 'label' }, 'Linear refused the label. Ask a workspace admin or Alpha team owner to create Name, or give you permission to create labels for Alpha.'],
    [{ kind: 'not-allowed', resource: 'label', team: null }, 'Linear refused Name. Ask a workspace admin to give you permission to create labels.'],
    [{ kind: 'not-allowed', resource: 'link' }, 'Linear would not open Name. Ask a workspace admin to give you access to it.'],
    [{ kind: 'invalid', resource: 'link' }, 'Linear would not open Name. Ask a workspace admin to give you access to it.'],
    [{ kind: 'not-allowed', resource: 'issue' }, "Linear refused Name. Ask a workspace admin to give you permission to create issues. If Acme is on Linear's free plan, it may also have reached its limit of 250 active issues."],
    [{ kind: 'invalid' }, "Linear refused Name. If Acme is on Linear's free plan, it may have reached the limit of 250 active issues or 2 teams."],
    [{ kind: 'linear-error' }, "Linear refused Name. If Acme is on Linear's free plan, it may have reached the limit of 250 active issues or 2 teams."],
    [{ kind: 'unknown' }, "Linear refused Name. If Acme is on Linear's free plan, it may have reached the limit of 250 active issues or 2 teams."],
    [{ kind: 'parent-failed' }, 'Not created, because Parent was not created.'],
    [{ kind: 'workspace-changed' }, 'The Linear workspace changed before this finished. It may exist in the old workspace.'],
    [{ kind: 'workspace-changed', may_exist: true }, 'The Linear workspace changed before this finished. It may exist in the old workspace.'],
    [{ kind: 'workspace-changed', may_exist: false }, 'The Linear workspace changed before this finished.']
  ];
  for (const [args, expected] of checks) {
    assert.equal(sentence({ ...base, ...args }), expected);
    assert.equal(sentence({ ...base, ...args, role: 'guest' }), `${expected}${['parent-failed', 'workspace-changed'].includes(args.kind) ? '' : ' You are a guest in this workspace.'}`);
  }
});

test('an uncertain label does not block a later label', async t => {
  const ctx = await setup(t);
  ctx.fake.fail('CreateLabel', { status: 503 });
  await ctx.workspace.writes.add(PROJECT, { key: 'first', op: 'createLabel', input: { name: 'First' } });
  await until(() => ctx.workspace.writes.get(PROJECT, 'first')?.status === 'uncertain');
  await ctx.workspace.writes.add(PROJECT, { key: 'second', op: 'createLabel', input: { name: 'Second' } });
  assert.equal((await settled(ctx, 'second')).ok, true);
  assert.equal(ctx.workspace.writes.get(PROJECT, 'first').status, 'uncertain');
});

test('a workflow state and a label without a colour default to #6b7280', async t => {
  const ctx = await setup(t);
  await ctx.workspace.writes.add(PROJECT, { key: 'state-default', id: crypto.randomUUID(), op: 'createWorkflowState', input: { name: 'Triage', team_id: 'team-a', type: 'started' } });
  await ctx.workspace.writes.add(PROJECT, { key: 'label-default', id: crypto.randomUUID(), op: 'createLabel', input: { name: 'Needs info' } });
  assert.equal((await settled(ctx, 'state-default')).ok, true);
  assert.equal((await settled(ctx, 'label-default')).ok, true);
  assert.equal(ctx.fake.requests('CreateWorkflowState')[0].body.variables.input.color, '#6b7280');
  assert.equal(ctx.fake.requests('CreateLabel')[0].body.variables.input.color, '#6b7280');
});
