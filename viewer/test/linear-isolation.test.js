'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { State } = require('../app/state');
const { runDir } = require('../../test-support/run-dir');
const { startFakeLinear } = require('./helpers/linear');
const { seedWorkspace, startService } = require('./helpers/linear-service');

async function setup(t, { realHub = false } = {}) {
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-isolation-'));
  let time = Date.now(); const now = () => time;
  const state = new State(dir, now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine });
  state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = realHub ? new (require('../app/hub').Hub)({ stateDir: dir, now, codeVersion: 'test' }) : { stateDir: dir, state, now, bumpSettingsRevision() {} };
  const fake = await startFakeLinear({ now });
  const workspaces = {}, credentials = {};
  for (const id of ['first', 'second']) {
    workspaces[id] = fake.workspace({ id, name: id, clientId: `client-${id}`, person: { id: `person-${id}`, name: id } });
    credentials[id] = await seedWorkspace(hub, workspaces[id]);
  }
  let service;
  if (realHub) {
    await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
    hub.linear.baseUrl = fake.url; await hub.init(); service = hub.linear;
  } else service = await startService(hub, fake, { loopback: 'http://127.0.0.1:4567' });
  t.after(async () => { if (realHub) await hub.close(); else await service.close(); await fake.close(); });
  const handles = {};
  for (const id of ['first', 'second']) {
    const project = await service.projects.admit({ machine: 'hub', path: `/${id}` });
    await service.projects.move(project, { from: null, to: id, waiting: 0 });
    handles[id] = await service.forProject({ machine: 'hub', project: `/${id}` });
  }
  return { fake, workspaces, credentials, service, handles, advance(ms) { time += ms; } };
}
async function until(check) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) { const value = await check(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('condition did not become true');
}
const issue = key => ({ key, op: 'createIssue', input: { team_id: 'team', title: key } });
async function signoutThroughRoute(hub, workspace_id, waiting, projects) {
  const { Readable } = require('node:stream');
  const request = Readable.from([Buffer.from(JSON.stringify({ workspace_id, waiting, projects }))]);
  request.method = 'POST'; request.headers = {};
  let status; await require('../app/linear/routes').handle(hub, request, {}, new URL('http://localhost/'), ['settings', 'linear', 'sign-out'], (_, code) => { status = code; });
  assert.equal(status, 200);
}
async function chooseThroughRoute(hub, path, from, workspace_id, waiting) {
  const { Readable } = require('node:stream');
  const request = Readable.from([Buffer.from(JSON.stringify({ project: { machine: 'hub', path }, from, workspace_id, waiting }))]);
  request.method = 'PUT'; request.headers = {};
  let status;
  await require('../app/linear/routes').handle(hub, request, {}, new URL('http://localhost/'), ['settings', 'linear', 'project'], (_, code) => { status = code; });
  assert.equal(status, 200);
}

test('two workspaces read and post concurrently with only their own tokens', async t => {
  const { fake, credentials, handles, workspaces } = await setup(t);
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
    assert.deepEqual(workspaces.first.data.issues.map(row => row.title), ['first-post']);
    assert.deepEqual(workspaces.second.data.issues.map(row => row.title), ['second-post']);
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
      if (failure === 'ended') workspaces.first.revokeAll();
      const first = service.items.get('first');
      await first.check();
      await until(() => first.status().state === (failure === 'ended' ? 'ended' : 'trouble'));
      await handles.first.writes.add(issue('blocked'));
      await handles.second.writes.add(issue('unaffected'));
      await until(() => handles.second.writes.get('unaffected')?.status === 'settled');
      assert.equal(handles.second.writes.get('unaffected').ok, true);
      assert.equal(workspaces.second.requests('CreateIssue').length, 1);
      assert.notEqual(handles.first.writes.get('blocked').ok, true);
    });
  }
});

test('a held workspace request does not delay another workspace tick and post', async t => {
  const ctx = await setup(t), { workspaces, service, handles } = ctx;
  const hold = workspaces.first.hold('refresh');
  try {
    ctx.advance(23 * 3600000); service.tick();
    await until(() => workspaces.first.requests('refresh').length === 1);
    await until(() => workspaces.second.requests('refresh').length === 1);
    await handles.second.writes.add(issue('free'));
    service.tick();
    await until(() => handles.second.writes.get('free')?.status === 'settled');
    assert.equal(handles.second.writes.get('free').ok, true);
    assert.equal(workspaces.first.requests('refresh').length, 1);
  } finally { hold.release(); }
});

test('late success or 401 after a switch cannot revive a post, including after returning', async t => {
  for (const response of ['success', '401']) for (const back of [false, true]) {
    await t.test(`${response}, ${back ? 'returned' : 'away'}`, async t => {
      const { workspaces, service, handles } = await setup(t);
      const hold = workspaces.first.hold('CreateIssue'), results = [];
      service.onSettled('late', result => results.push(result));
      try {
        const added = await handles.first.writes.add(issue('late'));
        await until(() => workspaces.first.requests('CreateIssue').length === 1);
        const project = await service.projects.admit({ machine: 'hub', path: '/first' });
        await service.projects.move(project, { from: 'first', to: 'second', waiting: 1 });
        await until(() => results.length === 1);
        assert.equal(results[0].kind, 'workspace-changed'); assert.equal(results[0].may_exist, true);
        if (back) await service.projects.move(project, { from: 'second', to: 'first', waiting: 0 });
        const file = path.join(service.hub.stateDir, 'linear', 'workspaces', 'first', 'writes.json');
        await until(async () => JSON.parse(await fs.readFile(file, 'utf8')).entries.find(e => e.key === 'late')?.delivered);
        const saved = JSON.parse(await fs.readFile(file, 'utf8')).entries.find(e => e.key === 'late');
        if (response === '401') workspaces.first.fail('CreateIssue', { status: 401 });
        hold.release(); await until(() => !service.items.get('first').writes.sending);
        service.tick(); await Promise.all([...service.items.values()].map(w => w.ticking));
        assert.equal(workspaces.first.requests('CreateIssue').length, 1); assert.equal(results.length, 1);
        assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')).entries.find(e => e.key === 'late'), saved);
        assert.equal(service.items.get('first').status().state, 'connected');
        if (back) {
          const again = await service.forProject({ machine: 'hub', project: '/first' });
          assert.equal(again.writes.get('late').kind, 'workspace-changed');
          assert.equal((await again.writes.add(issue('late'))).id, added.id);
          assert.equal(again.writes.get('late').may_exist, true);
        }
      } finally { hold.release(); }
    });
  }
});

test('a post held for a client slot or renewal is dropped before it can leave', async t => {
  for (const reason of ['slot', 'renewal']) await t.test(reason, async t => {
    const ctx = await setup(t), { workspaces, service, handles } = ctx;
    const workspace = service.items.get('first'), hold = workspaces.first.hold(reason === 'slot' ? 'Teams' : 'refresh');
    let busy = [];
    try {
      if (reason === 'slot') {
        busy = Array.from({ length: 4 }, () => handles.first.teams());
        await until(() => workspaces.first.requests('Teams').length === 4);
      } else ctx.advance(23 * 3600000);
      await handles.first.writes.add(issue('blocked-post'));
      if (reason === 'slot') await until(() => workspace.client.waiters.length > 0);
      else await until(() => workspaces.first.requests('refresh').length === 1);
      const project = await service.projects.admit({ machine: 'hub', path: '/first' });
      await service.projects.move(project, { from: 'first', to: 'second', waiting: 1 });
      hold.release(); await Promise.all(busy); await until(() => !workspace.writes.sending);
      assert.equal(workspaces.first.requests('CreateIssue').length, 0);
      await service.projects.move(project, { from: 'second', to: 'first', waiting: 0 });
      const back = await service.forProject({ machine: 'hub', project: '/first' });
      assert.equal(back.writes.get('blocked-post').kind, 'workspace-changed');
      assert.equal(back.writes.get('blocked-post').may_exist, true);
    } finally { hold.release(); await Promise.allSettled(busy); }
  });
});

test('a landed create remains possibly present after delivery, restart, and a return with a comment', async t => {
  const { Hub } = require('../app/hub');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-real-hub-'));
  const fake = await startFakeLinear();
  const first = fake.workspace({ id: 'first', name: 'First', clientId: 'client-first', person: { id: 'person-first', name: 'First' } });
  const second = fake.workspace({ id: 'second', name: 'Second', clientId: 'client-second', person: { id: 'person-second', name: 'Second' } });
  const origin = 'http://127.0.0.1:4567';
  const makeHub = async () => {
    const previous = process.env.WHEELCHAIR_LINEAR_TEST_URL; process.env.WHEELCHAIR_LINEAR_TEST_URL = fake.url;
    const hub = new Hub({ stateDir: dir, now: Date.now, origins: { loopback: origin }, linearTickInterval: 20, codeVersion: 'test' });
    try { await hub.init(); } finally {
      if (previous === undefined) delete process.env.WHEELCHAIR_LINEAR_TEST_URL; else process.env.WHEELCHAIR_LINEAR_TEST_URL = previous;
    }
    return hub;
  };
  const seedHub = { stateDir: dir, now: Date.now };
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
  await seedWorkspace(seedHub, first); await seedWorkspace(seedHub, second);
  let hub = await makeHub(); t.after(async () => { await hub.close(); await fake.close(); });
  await chooseThroughRoute(hub, '/work', null, 'first', 0);
  let handle = await hub.linear.forProject({ machine: 'hub', project: '/work' });
  const hold = first.holdAfterApplying('CreateIssue'), results = [];
  try {
    hub.linear.onSettled('create', result => results.push(result));
    const created = await handle.writes.add(issue('create'));
    await until(() => first.data.issues.some(row => row.id === created.id));
    await chooseThroughRoute(hub, '/work', 'first', 'second', 1);
    await until(() => results.length === 1); assert.equal(results[0].kind, 'workspace-changed'); assert.equal(results[0].may_exist, true);
    hold.release(); await until(() => !hub.linear.items.get('first').writes.sending);
    const writesFile = path.join(dir, 'linear', 'workspaces', 'first', 'writes.json');
    await until(async () => JSON.parse(await fs.readFile(writesFile, 'utf8')).entries.find(e => e.key === 'create')?.delivered === true);
    await hub.close(); hub = await makeHub();
    await chooseThroughRoute(hub, '/work', 'second', 'first', 0);
    handle = await hub.linear.forProject({ machine: 'hub', project: '/work' });
    assert.equal(handle.writes.get('create').may_exist, true);
    await handle.writes.add({ key: 'comment', op: 'createComment', issueId: created.id, input: { body: 'After returning' } });
    await until(() => handle.writes.get('comment')?.status === 'settled');
    assert.equal(handle.writes.get('comment').ok, true);
    assert.equal(first.data.comments[0].issueId, created.id);
    assert.equal(first.requests('CreateIssue').length, 1);
  } finally { hold.release(); }
});

test('an uncertain lookup waiting for a client slot is dropped once without another post', async t => {
  const ctx = await setup(t, { realHub: true }), { workspaces, service, handles } = ctx;
  const workspace = service.items.get('first'), results = [];
  workspaces.first.dropReplyAfterApplying('CreateIssue');
  await handles.first.writes.add(issue('uncertain'));
  await until(() => handles.first.writes.get('uncertain')?.status === 'uncertain');
  const hold = workspaces.first.hold('Teams'), busy = Array.from({ length: 4 }, () => handles.first.teams());
  try {
    await until(() => workspaces.first.requests('Teams').length === 4);
    ctx.advance(5000); service.tick(); await until(() => workspace.client.waiters.length > 0);
    service.onSettled('uncertain', result => results.push(result));
    await chooseThroughRoute(service.hub, '/first', 'first', 'second', 1);
    await until(() => results.length === 1);
    assert.equal(results[0].kind, 'workspace-changed'); assert.equal(results[0].may_exist, true);
    hold.release(); await Promise.all(busy); await until(() => !workspace.writes.sending);
    assert.equal(workspaces.first.requests('CreateIssue').length, 1);
    assert.equal(results.length, 1);
  } finally { hold.release(); await Promise.allSettled(busy); }
});

test('a held revoke in one workspace leaves another free to choose, post, and stop', async t => {
  const { workspaces, service, handles } = await setup(t);
  const first = await service.projects.admit({ machine: 'hub', path: '/first' });
  const second = await service.projects.admit({ machine: 'hub', path: '/second' });
  const extra = await service.projects.admit({ machine: 'hub', path: '/extra' });
  const hold = workspaces.first.hold('revoke');
  const signingOut = service.items.get('first').signin.signout({ waiting: 0, projects: [first.key] });
  try {
    await until(() => workspaces.first.requests('revoke').length === 1);
    await Promise.race([service.projects.move(extra, { from: null, to: 'second', waiting: 0 }), new Promise((_, reject) => { const timer = setTimeout(() => reject(Error('choice blocked')), 2000); timer.unref(); })]);
    await handles.second.writes.add(issue('free-post'));
    await until(() => handles.second.writes.get('free-post')?.status === 'settled');
    assert.equal(handles.second.writes.get('free-post').ok, true);
    await Promise.race([service.projects.move(second, { from: 'second', to: null, waiting: 0 }), new Promise((_, reject) => { const timer = setTimeout(() => reject(Error('stop blocked')), 2000); timer.unref(); })]);
    assert.equal(service.projects.current(second.key), null);
  } finally { hold.release(); await signingOut; }
});

test('sign-out during an exchange fences its own workspace and preserves unrelated attempts', async t => {
  const origin = 'http://127.0.0.1:4567';
  for (const variant of ['same', 'leaving', 'stopped', 'switched']) await t.test(variant, async t => {
    const { fake, workspaces, service } = await setup(t);
    if (variant === 'switched') {
      const third = fake.workspace({ id: 'third', name: 'third', clientId: 'client-third', person: { id: 'person-third', name: 'third' } });
      await seedWorkspace(service.hub, third); await service.createWorkspace('third');
    }
    const project = await service.projects.admit({ machine: 'hub', path: '/first' });
    const target = variant === 'same' ? workspaces.first : workspaces.second;
    const url = await service.attempts.start({ project: { machine: 'hub', path: '/first' }, client_id: target.clientId, from: 'first', waiting: 0 }, origin);
    const approval = await fetch(url, { redirect: 'manual' }), redirect = new URL(approval.headers.get('location'));
    const hold = target.hold('token');
    const pending = service.attempts.returned({ state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') }, origin);
    try {
      await until(() => target.requests('token').length === 1);
      if (variant === 'stopped') await service.projects.move(project, { from: 'first', to: null, waiting: 0 });
      if (variant === 'switched') await service.projects.move(project, { from: 'first', to: 'third', waiting: 0 });
      await service.items.get('first').signin.signout({ waiting: 0, projects: variant === 'same' || variant === 'leaving' ? [project.key] : [] });
      hold.release(); const result = await pending;
      assert.equal(result.outcome, variant === 'same' ? 'start-again' : variant === 'leaving' ? 'connected' : 'choose-again');
      assert.equal(service.projects.current(project.key), variant === 'leaving' ? 'second' : variant === 'switched' ? 'third' : null);
      assert.equal(service.items.get('first').signedIn(), false);
      if (variant === 'same') assert.equal(workspaces.first.requests('revoke').length, 2);
    } finally { hold.release(); await pending; }
  });
});

test('real routes reject a foreign machine and delete the multi-repo choice from disk', async t => {
  const { Hub } = require('../app/hub'); const settings = require('../app/settings');
  const { Readable } = require('node:stream'); const appRoutes = require('../app/routes');
  const linearRoutes = require('../app/linear/routes');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-multi-route-'));
  const fake = await startFakeLinear();
  const workspace = fake.workspace({ id: 'first', name: 'First', clientId: 'client-first', person: { id: 'person', name: 'Person' } });
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' }, remote: { name: 'remote' } }));
  await seedWorkspace({ stateDir: dir, now: Date.now }, workspace);
  const previous = process.env.WHEELCHAIR_LINEAR_TEST_URL; process.env.WHEELCHAIR_LINEAR_TEST_URL = fake.url;
  const hub = new Hub({ stateDir: dir, now: Date.now, codeVersion: 'test' });
  try { await hub.init(); } finally { if (previous === undefined) delete process.env.WHEELCHAIR_LINEAR_TEST_URL; else process.env.WHEELCHAIR_LINEAR_TEST_URL = previous; }
  t.after(async () => { await hub.close(); await fake.close(); });
  await settings.createMultiRepoProject(hub, { id: 'group', name: 'Group', machine: 'hub', primary: 'one', repos: [{ alias: 'one', path: '/one' }] });
  const input = { project: { machine: 'remote', path: 'multi:group' }, from: null, workspace_id: 'first', waiting: 0 };
  const linearRequest = Readable.from([Buffer.from(JSON.stringify(input))]); linearRequest.method = 'PUT'; linearRequest.headers = {};
  await assert.rejects(linearRoutes.handle(hub, linearRequest, {}, new URL('http://localhost/'), ['settings', 'linear', 'project'], () => {}), e => e.status === 404);
  assert.deepEqual(hub.linear.projects.entries, {});
  input.project.machine = 'hub';
  const accepted = Readable.from([Buffer.from(JSON.stringify(input))]); accepted.method = 'PUT'; accepted.headers = {};
  let status; await linearRoutes.handle(hub, accepted, {}, new URL('http://localhost/'), ['settings', 'linear', 'project'], (_, code) => { status = code; });
  assert.equal(status, 200);
  assert.equal((await hub.linear.projectList('first'))[0].name, 'Group');
  const file = path.join(dir, 'linear', 'projects.json'), key = JSON.stringify(['hub', 'multi:group']);
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).projects[key].workspace_id, 'first');
  const request = Readable.from([]); request.method = 'DELETE'; request.headers = {};
  const response = { writeHead(code) { status = code; }, end() {} };
  await appRoutes.handle(hub, request, response, new URL('http://localhost/wheelchair/api/multi-repo-projects/group'), false);
  assert.equal(status, 200); assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).projects[key], undefined);
});

test('early subscriber receives same-key results across projects and workspaces, including after restart', async t => {
  const { Hub } = require('../app/hub');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-results-hub-'));
  const fake = await startFakeLinear();
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
  const makeHub = async beforeInit => {
    const previous = process.env.WHEELCHAIR_LINEAR_TEST_URL; process.env.WHEELCHAIR_LINEAR_TEST_URL = fake.url;
    const next = new Hub({ stateDir: dir, now: Date.now, codeVersion: 'test', linearTickInterval: 20 });
    next.linear.baseUrl = fake.url;
    if (beforeInit) beforeInit(next);
    try { await next.init(); } finally { if (previous === undefined) delete process.env.WHEELCHAIR_LINEAR_TEST_URL; else process.env.WHEELCHAIR_LINEAR_TEST_URL = previous; }
    return next;
  };
  const received = []; let hub = await makeHub(h => h.linear.onSettled('same', result => {
    if (result.project === '/third') throw Error('defer delivery'); received.push(result);
  }));
  t.after(async () => { await hub.close(); await fake.close(); });
  for (const id of ['first', 'second']) {
    const fakeWorkspace = fake.workspace({ id, name: id, clientId: `client-${id}`, person: { id: `person-${id}`, name: id } });
    await seedWorkspace(hub, fakeWorkspace); await hub.linear.createWorkspace(id);
  }
  for (const [project, workspace] of [['/first', 'first'], ['/second', 'first'], ['/third', 'second']]) {
    await chooseThroughRoute(hub, project, null, workspace, 0);
    const handle = await hub.linear.forProject({ machine: 'hub', project }); await handle.writes.add(issue('same'));
  }
  await until(() => received.length === 2 && hub.linear.items.get('second').writes.get(JSON.stringify(['hub', '/third']), 'same')?.status === 'settled');
  await hub.close();
  const later = []; hub = await makeHub(h => h.linear.onSettled('same', result => later.push(result)));
  await until(() => later.length === 1);
  assert.deepEqual([...received, ...later].map(r => [r.workspace_id, r.machine, r.project, r.key]).sort(), [
    ['first', 'hub', '/first', 'same'], ['first', 'hub', '/second', 'same'], ['second', 'hub', '/third', 'same']
  ]);
  assert([...received, ...later].every(r => r.ok));
});

test('a result settled during sign-out is delivered after sign-out and hub restart', async t => {
  const { Hub } = require('../app/hub');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-signout-result-'));
  const fake = await startFakeLinear();
  const workspace = fake.workspace({ id: 'first', name: 'First', clientId: 'client-first', person: { id: 'person', name: 'Person' } });
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
  await seedWorkspace({ stateDir: dir, now: Date.now }, workspace);
  const makeHub = async () => {
    const previous = process.env.WHEELCHAIR_LINEAR_TEST_URL; process.env.WHEELCHAIR_LINEAR_TEST_URL = fake.url;
    const next = new Hub({ stateDir: dir, now: Date.now, codeVersion: 'test' });
    try { await next.init(); } finally { if (previous === undefined) delete process.env.WHEELCHAIR_LINEAR_TEST_URL; else process.env.WHEELCHAIR_LINEAR_TEST_URL = previous; }
    return next;
  };
  let hub = await makeHub(); t.after(async () => { await hub.close(); await fake.close(); });
  const project = await hub.linear.projects.admit({ machine: 'hub', path: '/work' });
  await chooseThroughRoute(hub, '/work', null, 'first', 0);
  const handle = await hub.linear.forProject({ machine: 'hub', project: '/work' }), hold = workspace.holdAfterApplying('CreateIssue');
  try {
    await handle.writes.add(issue('delayed-result')); await until(() => workspace.data.issues.length === 1);
    const signingOut = signoutThroughRoute(hub, 'first', 1, [project.key]);
    await until(() => hub.linear.items.get('first').signin.signingOut);
    hold.release(); await signingOut;
    assert.deepEqual(await hub.linear.workspaces(), []);
    await hub.close(); hub = await makeHub();
    const results = []; hub.linear.onSettled('delayed-result', result => results.push(result));
    await until(() => results.length === 1);
    assert.equal(results[0].ok, true); assert.equal(results[0].workspace_id, 'first'); assert.equal(results[0].machine, 'hub'); assert.equal(results[0].project, '/work');
    const req = require('node:stream').Readable.from([]); req.method = 'GET'; req.headers = {}; let view;
    await require('../app/linear/routes').handle(hub, req, {}, new URL('http://localhost/'), ['settings', 'linear'], (_, status, body) => { assert.equal(status, 200); view = body; });
    assert.deepEqual(view.workspaces, []);
  } finally { hold.release(); }
});

test('disconnecting a folder keeps its waiting post and restores its workspace on re-add', async t => {
  const { Hub } = require('../app/hub'); const { Readable } = require('node:stream');
  const appRoutes = require('../app/routes'); const linearRoutes = require('../app/linear/routes');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-disconnect-hub-'));
  const fake = await startFakeLinear();
  const workspace = fake.workspace({ id: 'first', name: 'First', clientId: 'client-first', person: { id: 'person', name: 'Person' } });
  await fs.writeFile(path.join(dir, 'machines.json'), JSON.stringify({ hub: { name: 'hub' } }));
  await seedWorkspace({ stateDir: dir, now: Date.now }, workspace);
  const previous = process.env.WHEELCHAIR_LINEAR_TEST_URL; process.env.WHEELCHAIR_LINEAR_TEST_URL = fake.url;
  const hub = new Hub({ stateDir: dir, now: Date.now, codeVersion: 'test' });
  try { await hub.init(); } finally { if (previous === undefined) delete process.env.WHEELCHAIR_LINEAR_TEST_URL; else process.env.WHEELCHAIR_LINEAR_TEST_URL = previous; }
  t.after(async () => { await hub.close(); await fake.close(); });
  hub.call = async (_, route, method, body) => {
    if (route.startsWith('/v1/projects?check=')) return { checked: { ok: true, path: '/work' } };
    throw Object.assign(Error('not found'), { status: 404 });
  };
  const app = async (route, body) => {
    const request = Readable.from([Buffer.from(JSON.stringify(body))]); request.method = 'POST'; request.headers = {};
    let status, answer; const response = { writeHead(code) { status = code; }, end(text) { answer = JSON.parse(text); } };
    await appRoutes.handle(hub, request, response, new URL(`http://localhost/wheelchair/api/${route}`), false);
    return { status, body: answer };
  };
  await chooseThroughRoute(hub, '/work', null, 'first', 0);
  const handle = await hub.linear.forProject({ machine: 'hub', project: '/work' }), hold = workspace.hold('Teams');
  const busy = Array.from({ length: 4 }, () => handle.teams());
  try {
    await until(() => workspace.requests('Teams').length === 4);
    await handle.writes.add(issue('waiting')); await until(() => hub.linear.items.get('first').client.waiters.length > 0);
    assert.equal(workspace.requests('CreateIssue').length, 0);
    assert.equal((await app('projects/remove', { machine: 'hub', path: '/work' })).status, 200);
    const req = Readable.from([]); req.method = 'GET'; req.headers = {}; let view;
    await linearRoutes.handle(hub, req, {}, new URL('http://localhost/'), ['settings', 'linear'], (_, status, body) => { assert.equal(status, 200); view = body; });
    assert.equal(view.workspaces[0].projects[0].disconnected, true);
    hold.release(); await Promise.all(busy); await until(() => handle.writes.get('waiting')?.status === 'settled'); assert.equal(handle.writes.get('waiting').ok, true);
    assert.equal((await app('settings/saved-dirs', { machine: 'hub', path: '/work', name: 'Work' })).status, 201);
    assert.equal((await hub.linear.projectView({ machine: 'hub', path: '/work' })).workspace.id, 'first');
  } finally { hold.release(); await Promise.allSettled(busy); }
});

test('switch settles each departing post once and leaves another project posting', async t => {
  const { workspaces, service, handles } = await setup(t);
  const extra = await service.projects.admit({ machine: 'hub', path: '/extra' });
  await service.projects.move(extra, { from: null, to: 'first', waiting: 0 });
  const other = await service.forProject({ machine: 'hub', project: '/extra' });
  const hold = workspaces.first.hold('CreateIssue'), results = [];
  service.onSettled('drop-', result => results.push(result));
  try {
    await handles.first.writes.add(issue('drop-sending'));
    await until(() => workspaces.first.requests('CreateIssue').length === 1);
    await handles.first.writes.add(issue('drop-waiting')); await other.writes.add(issue('other'));
    const project = await service.projects.admit({ machine: 'hub', path: '/first' });
    await service.projects.move(project, { from: 'first', to: 'second', waiting: 2 });
    await until(() => results.length === 2);
    assert.deepEqual(results.map(r => [r.key, r.kind, r.may_exist]).sort(), [
      ['drop-sending', 'workspace-changed', true], ['drop-waiting', 'workspace-changed', undefined]
    ]);
    hold.release(); await until(() => other.writes.get('other')?.status === 'settled');
    assert.equal(other.writes.get('other').ok, true); assert.equal(results.length, 2);
    assert.equal(workspaces.first.requests('CreateIssue').length, 2);
  } finally { hold.release(); }
});

test('an unused old registration survives signing in to a different workspace', async t => {
  const { fake, workspaces, service } = await setup(t);
  const file = path.join(service.hub.stateDir, 'linear', 'registration.json');
  await fs.writeFile(file, JSON.stringify({ client_id: 'unused-client', addresses: [] }));
  const origin = 'http://127.0.0.1:4567';
  const url = await service.attempts.start({ project: { machine: 'hub', path: '/extra' }, client_id: workspaces.first.clientId, from: null, waiting: 0 }, origin);
  const approval = await fetch(url, { redirect: 'manual' }), redirect = new URL(approval.headers.get('location'));
  const result = await service.attempts.returned({ state: redirect.searchParams.get('state'), code: redirect.searchParams.get('code') }, origin);
  assert.equal(result.outcome, 'connected');
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).client_id, 'unused-client');
  assert.deepEqual((await service.projectView({ machine: 'hub', path: '/extra' })).remembered.find(r => r.name === 'From before the update'), { name: 'From before the update', client_id: 'unused-client' });
  assert.equal(fake.allRequests().filter(r => r.op === 'token').length, 1);
});
