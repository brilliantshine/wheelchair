'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { State } = require('../app/state');
const { runDir } = require('../../test-support/run-dir');
const { startFakeLinear } = require('./helpers/linear');
const { seedWorkspace, startService } = require('./helpers/linear-service');

async function setup(t) {
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-isolation-'));
  const state = new State(dir, Date.now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine });
  state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} };
  const fake = await startFakeLinear();
  const workspaces = {}, credentials = {};
  for (const id of ['first', 'second']) {
    workspaces[id] = fake.workspace({ id, name: id, clientId: `client-${id}`, person: { id: `person-${id}`, name: id } });
    credentials[id] = await seedWorkspace(hub, workspaces[id]);
  }
  const service = await startService(hub, fake);
  t.after(async () => { await service.close(); await fake.close(); });
  const handles = {};
  for (const id of ['first', 'second']) {
    const project = await service.projects.admit({ machine: 'hub', path: `/${id}` });
    await service.projects.move(project, { from: null, to: id, waiting: 0 });
    handles[id] = await service.forProject({ machine: 'hub', project: `/${id}` });
  }
  return { fake, workspaces, credentials, service, handles };
}
async function until(check) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) { const value = await check(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('condition did not become true');
}
const issue = key => ({ key, op: 'createIssue', input: { team_id: 'team', title: key } });

test('two workspaces read and post concurrently with only their own tokens', async t => {
  const { fake, credentials, handles } = await setup(t);
  const holds = [fake.hold('CreateIssue'), fake.hold('Teams')];
  try {
    const reads = Promise.all([handles.first.teams(), handles.second.teams()]);
    const posts = Promise.all([handles.first.writes.add(issue('first-post')), handles.second.writes.add(issue('second-post'))]);
    await until(() => fake.requests('Teams').length === 2 && fake.requests('CreateIssue').length === 2);
    holds.forEach(hold => hold.release());
    await Promise.all([reads, posts]);
    await until(() => handles.first.writes.get('first-post')?.status === 'settled' && handles.second.writes.get('second-post')?.status === 'settled');
    assert.equal(handles.first.writes.get('first-post').ok, true);
    assert.equal(handles.second.writes.get('second-post').ok, true);
    const requests = fake.allRequests().filter(r => ['Teams', 'CreateIssue'].includes(r.op));
    assert.equal(requests.length, 4);
    for (const request of requests) assert.equal(request.token, credentials[request.workspace].access_token);
    assert.deepEqual(requests.map(r => `${r.workspace}:${r.op}`).sort(), ['first:CreateIssue', 'first:Teams', 'second:CreateIssue', 'second:Teams']);
  } finally { holds.forEach(hold => hold.release()); }
});

test('a limit, outage, or ended sign-in in one workspace leaves the other posting', async t => {
  for (const failure of ['limit', 'outage', 'ended']) {
    await t.test(failure, async t => {
      const { workspaces, service, handles } = await setup(t);
      if (failure === 'limit') workspaces.first.limit({ retryAfter: 60 });
      if (failure === 'outage') workspaces.first.outage(true);
      if (failure === 'ended') { workspaces.first.revokeAll(); await service.items.get('first').signin.end('expired'); }
      await handles.first.writes.add(issue('blocked'));
      if (failure !== 'ended') await until(() => workspaces.first.requests('CreateIssue').length > 0);
      await handles.second.writes.add(issue('unaffected'));
      await until(() => handles.second.writes.get('unaffected')?.status === 'settled');
      assert.equal(handles.second.writes.get('unaffected').ok, true);
      assert.equal(workspaces.second.requests('CreateIssue').length, 1);
      assert.notEqual(handles.first.writes.get('blocked').ok, true);
    });
  }
});

test('a held workspace request does not delay another workspace tick and post', async t => {
  const { workspaces, service, handles } = await setup(t);
  const hold = workspaces.first.hold('CreateIssue');
  try {
    await handles.first.writes.add(issue('held'));
    await until(() => workspaces.first.requests('CreateIssue').length === 1);
    await handles.second.writes.add(issue('free'));
    service.tick();
    await until(() => handles.second.writes.get('free')?.status === 'settled');
    assert.equal(handles.second.writes.get('free').ok, true);
    assert.equal(handles.first.writes.get('held').status, 'sending');
  } finally { hold.release(); }
});
