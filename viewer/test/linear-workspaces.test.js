'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { State } = require('../app/state');
const { Projects } = require('../app/linear/projects');
const { runDir } = require('../../test-support/run-dir');
async function deadline(promise) { let timer; try { await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('condition did not arrive')), 2000); })]); } finally { clearTimeout(timer); } }

test('project choices preserve setup, fence stale moves, and forget', async () => {
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-projects-'));
  const state = new State(dir, Date.now), local = { name: 'local' }, remote = { name: 'remote' };
  state.machines = async () => ({ local, remote });
  state.resolveMachine = async (_, name) => name === 'hub' || name === 'local' ? local : name === 'remote' ? remote : null;
  const hub = { stateDir: dir, state, removingProjects: new Set() };
  const posts = [], writes = { exclusive: fn => fn(), waiting: key => posts.filter(p => p.project === key && !p.dropped).length, drop: async match => { posts.filter(match).forEach(p => { p.dropped = true; }); } };
  const workspace = { writes, signedIn: () => true, signin: { record: {} } };
  const root = path.join(dir, 'linear'); await fs.mkdir(root, { mode: 0o755 }); await fs.chmod(root, 0o755);
  const choices = new Projects(hub, id => id === 'one' ? workspace : null); await choices.init();
  assert.equal((await fs.stat(root)).mode & 0o777, 0o700);
  const project = await choices.admit({ machine: 'local', path: '/folder/' });
  assert.equal(project.machine, 'hub');
  await choices.saveSetup(project, 'client');
  await choices.move(project, { from: null, to: 'one', waiting: 0 });
  assert.deepEqual(choices.entries[project.key].setup, { client_id: 'client' });
  workspace.signin.record.signing_out = true;
  await assert.rejects(choices.move(project, { from: 'one', to: 'one', waiting: 0 }), e => e.status === 409);
  workspace.signin.record.signing_out = false;
  await assert.rejects(choices.move(project, { from: 'one', to: 'missing', waiting: 0 }), e => e.status === 404);
  posts.push({ project: project.key }, { project: 'other' });
  const before = await fs.readFile(choices.file, 'utf8');
  await assert.rejects(choices.move(project, { from: null, to: null, waiting: 0 }), e => e.status === 409 && e.workspace_id === 'one' && e.waiting === 1);
  assert.equal(await fs.readFile(choices.file, 'utf8'), before);
  await assert.rejects(choices.move(project, { from: 'one', to: null, waiting: 0 }), e => e.status === 409 && e.workspace_id === 'one' && e.waiting === 1);
  assert.equal(await fs.readFile(choices.file, 'utf8'), before);
  await choices.move(project, { from: 'one', to: 'one', waiting: 1 }); assert.equal(await fs.readFile(choices.file, 'utf8'), before);
  await choices.move(project, { from: 'one', to: null, waiting: 1 });
  assert.equal(posts[0].dropped, true); assert.equal(posts[1].dropped, undefined);
  await choices.move(project, { from: null, to: null, waiting: 0, clearSetup: true }); assert.equal(choices.entries[project.key].setup, null);
  await choices.move(project, { from: null, to: 'one', waiting: 0 }); posts.push({ project: project.key });
  hub.removingProjects.add(project.key); await choices.forget(project);
  assert.equal(posts[2].dropped, true); assert.equal(choices.entries[project.key], undefined);
  const forgotten = await fs.readFile(choices.file, 'utf8'); await choices.forget(project); assert.equal(await fs.readFile(choices.file, 'utf8'), forgotten);
  assert.deepEqual(choices.parts(project.key), { machine: 'hub', project: '/folder' });
});

test('workspace handles follow choices and isolated tokens are redacted', async t => {
  const { startFakeLinear } = require('./helpers/linear');
  const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-service-'));
  const state = new State(dir, Date.now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine }); state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} };
  const fake = await startFakeLinear();
  const first = fake.workspace({ id: 'first', name: 'First', clientId: 'client-first', person: { id: 'p1', name: 'Person One' } });
  const second = fake.workspace({ id: 'second', name: 'Second', clientId: 'client-second', person: { id: 'p2', name: 'Person Two' } });
  const one = await seedWorkspace(hub, first), two = await seedWorkspace(hub, second);
  const service = await startService(hub, fake); t.after(async () => { await service.close(); await fake.close(); });
  const project = await service.projects.admit({ machine: 'hub', path: '/work' });
  await assert.rejects(service.forProject({ machine: 'hub', project: '/work' }), e => e.kind === 'not-connected' && e.message === 'This project has no Linear workspace.');
  await service.projects.move(project, { from: null, to: 'first', waiting: 0 });
  const handle = await service.forProject({ machine: 'hub', project: '/work' }); assert.equal(handle.identity().person.name, 'Person One');
  first.data.issues.push({ id: 'issue', assignee: { id: 'recipient' } });
  second.data.issues.push({ id: 'issue', assignee: { id: 'second-recipient' } });
  const input = { issueId: 'issue', assigneeId: 'recipient', bytes: Buffer.from('synthetic') };
  await assert.rejects(handle.files.upload({ ...input, onAsset: () => { first.data.issues[0].assignee = { id: 'new-recipient' }; } }), { kind: 'conflict' });
  assert.equal(fake.requests('AssetPut').length, 0);
  first.data.issues[0].assignee = { id: 'recipient' };
  const { assetUrl } = await handle.files.upload(input);
  const activeSignin = service.items.get('first').signin;
  const oldSignin = activeSignin.record;
  await assert.rejects(handle.files.upload({ ...input, onAsset: async () => {
    first.signInAs({ id: 'replacement', name: 'Replacement' });
    await activeSignin.save({ ...oldSignin, ...first.grant(), person: first.person });
  } }), { kind: 'workspace-changed' });
  assert.equal(fake.requests('AssetPut').length, 1);
  assert.throws(() => handle.files.download({ assetUrl }), { kind: 'workspace-changed' });
  await activeSignin.save(oldSignin);

  const makeRecord = (id, issueId, url) => ({ id, issue: { id: issueId }, url, title: id, subtitle: null, metadata: {}, updatedAt: new Date().toISOString() });
  first.data.attachments.push(...Array.from({ length: 27 }, (_, i) => makeRecord(`attachment-${i}`, 'issue', `https://uploads.linear.app/first/${i}`)));
  first.data.attachments.push(makeRecord('other-issue-attachment', 'different-issue', assetUrl));
  first.data.attachments.push(makeRecord('external-link', 'issue', 'https://example.invalid/file'));
  const page = await handle.files.list({ issueId: 'issue', first: 250 });
  assert.equal(page.attachments.length, 25);
  assert(page.next);
  assert.equal(first.requests('FileAttachments').at(-1).body.variables.first, 25);
  assert.deepEqual((await handle.files.list({ issueId: 'issue', after: page.next })).attachments.map(row => row.id), ['attachment-25', 'attachment-26']);
  first.data.attachments[0].title = 'Fresh title';
  assert.equal((await handle.files.list({ issueId: 'issue' })).attachments[0].title, 'Fresh title');

  const paused = first.holdAfterApplying('FileAttachments');
  const stalePage = handle.files.list({ issueId: 'issue' });
  const rejectsStalePage = assert.rejects(stalePage, { kind: 'workspace-changed' });
  try {
    await deadline(paused.waitUntilHeld);
    await service.projects.move(project, { from: 'first', to: 'second', waiting: 0 });
  } finally { paused.release(); }
  await rejectsStalePage;
  const otherHandle = await service.forProject({ machine: 'hub', project: '/work' });
  assert.deepEqual(await otherHandle.files.list({ issueId: 'issue' }), { attachments: [], next: null });
  await assert.rejects(otherHandle.files.download({ assetUrl }), { kind: 'not-allowed' });
  assert.throws(() => handle.status(), e => e.kind === 'workspace-changed');
  assert.deepEqual((await service.workspaces()).map(w => w.name), ['First', 'Second']);
  const publicText = JSON.stringify(await service.workspaces()); assert(!publicText.includes(one.access_token)); assert(!publicText.includes(two.refresh_token));
  assert(service.secretsToRedact().includes(one.access_token)); assert(service.secretsToRedact().includes(two.refresh_token));
});

test('sign-out checks the project list and clears its choices', async t => {
  const { startFakeLinear } = require('./helpers/linear');
  const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-signout-'));
  const state = new State(dir, Date.now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine }); state.resolveMachine = async (_, name) => ['hub', 'local-host'].includes(name) ? machine : null;
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear();
  const target = fake.workspace({ id: 'target', name: 'Target', clientId: 'client-target', person: { id: 'person', name: 'Person' } });
  await seedWorkspace(hub, target); const service = await startService(hub, fake);
  t.after(async () => { await service.close(); await fake.close(); });
  const project = await service.projects.admit({ machine: 'hub', path: '/work' });
  await service.projects.move(project, { from: null, to: 'target', waiting: 0 });
  const other = await service.projects.admit({ machine: 'hub', path: '/other' });
  await service.projects.move(other, { from: null, to: 'target', waiting: 0 });
  state.settings = async () => ({ agy_order_split: true, saved_dirs: [{ machine: 'local-host', path: '/work', name: 'Named work' }] });
  const workspace = service.items.get('target'), before = await fs.readFile(service.projects.file, 'utf8');
  await assert.rejects(workspace.signin.signout({ waiting: 0, projects: [other.key] }), e => e.status === 409 && e.projects[0].key === project.key && e.projects[0].name === 'Named work');
  assert.equal(await fs.readFile(service.projects.file, 'utf8'), before);
  assert.equal(await workspace.signin.signout({ waiting: 0, projects: [project.key, other.key] }), true);
  assert.equal(service.projects.current(project.key), null); assert.equal(service.projects.current(other.key), null); assert.equal(workspace.signedIn(), false);
  assert.equal((await service.workspaces()).length, 0); assert.equal(workspace.registration.record.client_id, 'client-target');
});

test('restart finishes a drop interrupted after a project switch', async t => {
  for (const destination of [null, 'other']) await t.test(String(destination), async t => {
    const { startFakeLinear } = require('./helpers/linear');
    const { seedWorkspace, startService } = require('./helpers/linear-service');
    const dir = await fs.mkdtemp(path.join(runDir(), 'linear-restart-'));
    const state = new State(dir, Date.now), machine = { name: 'hub' };
    state.machines = async () => ({ hub: machine }); state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
    const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear();
    const target = fake.workspace({ id: 'target', name: 'Target', clientId: 'client-target', person: { id: 'person', name: 'Person' } });
    const other = fake.workspace({ id: 'other', name: 'Other', clientId: 'client-other', person: { id: 'other', name: 'Other' } });
    await seedWorkspace(hub, target); await seedWorkspace(hub, other);
    let service = await startService(hub, fake);
    t.after(async () => { await service.close(); await fake.close(); });
    const project = await service.projects.admit({ machine: 'hub', path: '/work' });
    await service.projects.move(project, { from: null, to: 'target', waiting: 0 });
    const workspace = service.items.get('target'), handle = await service.forProject({ machine: 'hub', project: '/work' });
    const hold = target.hold('Teams'), busy = Array.from({ length: 4 }, () => handle.teams());
    const queued = state.queued.bind(state);
    try {
      const end = Date.now() + 2000;
      while (target.requests('Teams').length < 4 && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(target.requests('Teams').length, 4);
      await workspace.writes.add(project.key, { key: 'waiting', op: 'createIssue', input: { team_id: 'team', title: 'Title' } });
      while (!workspace.client.waiters.length && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 10));
      assert(workspace.client.waiters.length);
      state.queued = (file, work) => file === workspace.writes.file ? Promise.reject(Error('injected save failure')) : queued(file, work);
      await service.projects.move(project, { from: 'target', to: destination, waiting: 1 });
      assert.equal(service.projects.current(project.key), destination);
      await service.close(); state.queued = queued;
      hold.release(); await Promise.allSettled(busy);
      service = await startService(hub, fake);
      const entry = service.items.get('target').writes.entries.find(e => e.key === 'waiting');
      assert.equal(entry.status, 'settled'); assert.equal(entry.kind, 'workspace-changed');
      assert.equal(target.requests('CreateIssue').length, 0);
      await service.projects.move(project, { from: destination, to: 'target', waiting: 0 });
      const back = await service.forProject({ machine: 'hub', project: '/work' });
      assert.equal(back.writes.get('waiting').kind, 'workspace-changed');
      assert.equal(target.requests('CreateIssue').length, 0);
    } finally { state.queued = queued; hold.release(); await Promise.allSettled(busy); }
  });
});

test('an unreadable sign-in cannot be chosen while sign-out is finishing', async t => {
  const { startFakeLinear } = require('./helpers/linear'); const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-unreadable-signout-'));
  const state = new State(dir, Date.now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine }); state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear();
  const target = fake.workspace({ id: 'target', name: 'Target', clientId: 'client-target', person: { id: 'person', name: 'Person' } });
  await seedWorkspace(hub, target); await fs.writeFile(path.join(dir, 'linear', 'workspaces', 'target', 'signin.json'), '{broken');
  const service = await startService(hub, fake); t.after(async () => { await service.close(); await fake.close(); });
  const project = await service.projects.admit({ machine: 'hub', path: '/work' });
  await service.projects.move(project, { from: null, to: 'target', waiting: 0 });
  const workspace = service.items.get('target'), clear = workspace.writes.clearWaiting.bind(workspace.writes);
  let release, arrived; const gate = new Promise(resolve => { release = resolve; }), ready = new Promise(resolve => { arrived = resolve; });
  workspace.writes.clearWaiting = async () => { arrived(); await gate; await clear(); };
  const signingOut = workspace.signin.signout({ waiting: 0, projects: [project.key] }); await deadline(ready);
  let timer;
  try { await Promise.race([assert.rejects(service.projects.move(project, { from: null, to: 'target', waiting: 0 }), e => e.status === 409), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('choice did not finish')), 250); })]); }
  finally { clearTimeout(timer); release(); await signingOut; }
});

test('a failed recovery drop does not stop startup and blocks choices until retried', async t => {
  const { startFakeLinear } = require('./helpers/linear'); const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-recovery-failure-'));
  const state = new State(dir, Date.now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine }); state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear();
  const target = fake.workspace({ id: 'target', name: 'Target', clientId: 'client-target', person: { id: 'person', name: 'Person' } });
  await seedWorkspace(hub, target); const key = JSON.stringify(['hub', '/work']);
  const file = path.join(dir, 'linear', 'workspaces', 'target', 'writes.json');
  await fs.writeFile(file, JSON.stringify({ version: 1, entries: [{ key: 'pending', id: 'id', op: 'createIssue', project: key, owner: { workspace_id: 'target', person_id: 'person' }, status: 'waiting', input: { team_id: 'team', title: 'Title' } }] }));
  const queued = state.queued.bind(state); let failing = true;
  state.queued = (name, fn) => name === file && failing ? Promise.reject(new Error('injected failure')) : queued(name, fn);
  t.after(() => fake.close());
  const service = await startService(hub, fake); t.after(() => service.close());
  const project = await service.projects.admit({ machine: 'hub', path: '/work' });
  await assert.rejects(service.projects.move(project, { from: null, to: 'target', waiting: 0 }), /injected failure/);
  assert.equal(service.projects.current(key), null); failing = false;
  await service.projects.move(project, { from: null, to: 'target', waiting: 0 });
  assert.equal(service.items.get('target').writes.entries[0].kind, 'workspace-changed');
});

test('admission canonicalizes machines and rejects removed, disconnected and foreign projects', async () => {
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-admit-'));
  const state = new State(dir, Date.now), local = { name: 'local' }, remote = { name: 'remote' };
  state.machines = async () => ({ local, remote }); state.resolveMachine = async (_, name) => ['hub', 'local'].includes(name) ? local : name === 'remote' ? remote : null;
  state.settings = async () => ({ agy_order_split: true, disconnected_projects: [{ machine: 'hub', path: '/disconnected' }], multi_repo_projects: [{ id: 'group', name: 'Group', machine: 'remote' }] });
  const hub = { stateDir: dir, state, removingProjects: new Set([JSON.stringify(['hub', '/removing'])]) }, choices = new Projects(hub, () => null);
  await choices.init();
  await assert.rejects(choices.admit({ machine: 'unknown', path: '/work' }), e => e.status === 404);
  await assert.rejects(choices.admit({ machine: 'hub', path: '/disconnected' }), e => e.status === 409);
  await assert.rejects(choices.admit({ machine: 'hub', path: '/removing' }), e => e.status === 409);
  await assert.rejects(choices.admit({ machine: 'hub', path: 'multi:group' }), e => e.status === 404);
  const folder = await choices.admit({ machine: 'local', path: '/work/' });
  assert.equal(folder.key, (await choices.admit({ machine: 'hub', path: '/work' })).key);
  assert.notEqual(folder.key, (await choices.admit({ machine: 'remote', path: '/work' })).key);
  assert.equal((await choices.admit({ machine: 'remote', path: 'multi:group' })).machine, 'remote');
});

test('unreadable project choices neither drop posts nor block a new choice', async t => {
  const { startFakeLinear } = require('./helpers/linear'); const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-unreadable-projects-'));
  const state = new State(dir, Date.now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine }); state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear();
  t.after(() => fake.close());
  const target = fake.workspace({ id: 'target', name: 'Target', clientId: 'client-target', person: { id: 'person', name: 'Person' } });
  await seedWorkspace(hub, target); const key = JSON.stringify(['hub', '/work']);
  const writesFile = path.join(dir, 'linear', 'workspaces', 'target', 'writes.json');
  const entry = { key: 'pending', id: 'id', op: 'createIssue', project: key, owner: { workspace_id: 'target', person_id: 'person' }, status: 'waiting', input: { team_id: 'team', title: 'Title' } };
  const orphan = { ...entry, key: 'orphan', id: 'orphan-id', issueId: 'orphan-id', project: JSON.stringify(['hub', '/other']) };
  await fs.writeFile(writesFile, JSON.stringify({ version: 1, entries: [{ ...entry, issueId: entry.id }, orphan] }));
  const projectsFile = path.join(dir, 'linear', 'projects.json'); await fs.writeFile(projectsFile, '{broken');
  const service = await startService(hub, fake); t.after(() => service.close());
  const workspace = service.items.get('target'); await workspace.ticking;
  assert.equal(workspace.writes.entries[0].status, 'waiting'); assert.equal(fake.requests('CreateIssue').length, 0);
  await service.projects.forget({ machine: 'hub', path: '/work' }); assert.equal(await fs.readFile(projectsFile, 'utf8'), '{broken');
  let saves = 0; const queued = state.queued.bind(state);
  state.queued = (file, work) => { if (file === projectsFile) saves++; return queued(file, work); };
  await service.projects.move({ machine: 'hub', path: '/work' }, { from: null, to: 'target', waiting: 0 });
  assert.equal(saves, 1); assert.equal(service.projects.readable(), true);
  assert.deepEqual(Object.keys(JSON.parse(await fs.readFile(projectsFile, 'utf8')).projects), [key]);
  assert.equal(workspace.writes.entries.find(e => e.key === 'pending').status, 'waiting');
  assert.equal(workspace.writes.entries.find(e => e.key === 'orphan').status, 'waiting');
  await workspace.tick();
  const deadline = Date.now() + 1000;
  while (workspace.writes.entries.find(e => e.key === 'pending').status !== 'settled' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(workspace.writes.entries.find(e => e.key === 'pending').ok, true);
  assert.equal(workspace.writes.entries.find(e => e.key === 'orphan').kind, 'workspace-changed');
  assert.equal(fake.requests('CreateIssue').length, 1);
});

test('a subscriber registered before loading receives results from every workspace', async t => {
  const { startFakeLinear } = require('./helpers/linear'); const { seedWorkspace } = require('./helpers/linear-service'); const { Linear } = require('../app/linear');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-results-')); const state = new State(dir, Date.now);
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear(); t.after(() => fake.close());
  for (const id of ['first', 'second']) {
    const workspace = fake.workspace({ id, name: id, clientId: 'client-test', person: { id: 'person', name: 'Person' } }); await seedWorkspace(hub, workspace);
    const file = path.join(dir, 'linear', 'workspaces', id, 'writes.json');
    const entry = { key: `result-${id}`, id: 'item', op: 'createIssue', project: JSON.stringify(['hub', `/${id}`]), owner: { workspace_id: id, person_id: 'person' }, status: 'settled', settledAt: hub.now(), ok: false, kind: 'workspace-changed' };
    await fs.writeFile(file, JSON.stringify({ version: 1, entries: [entry] }));
  }
  await fs.unlink(path.join(dir, 'linear', 'workspaces', 'second', 'signin.json'));
  const service = new Linear(hub, {}, { baseUrl: fake.url }), results = []; t.after(() => service.close());
  service.onSettled('result-', value => results.push(value)); await service.init();
  const deadline = Date.now() + 1000; while (results.length < 2 && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(results.map(r => [r.workspace_id, r.machine, r.project]).sort(), [['first', 'hub', '/first'], ['second', 'hub', '/second']]);
});

test('a held revoke does not delay another workspace and close waits for ticks', async t => {
  const { startFakeLinear } = require('./helpers/linear'); const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-isolation-')); const state = new State(dir, Date.now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine }); state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear(); t.after(() => fake.close());
  for (const id of ['first', 'second']) await seedWorkspace(hub, fake.workspace({ id, name: id, clientId: 'client-test', person: { id: 'person', name: 'Person' } }));
  const service = await startService(hub, fake); t.after(() => service.close());
  const first = await service.projects.admit({ machine: 'hub', path: '/first' }), second = await service.projects.admit({ machine: 'hub', path: '/second' });
  await service.projects.move(first, { from: null, to: 'first', waiting: 0 }); const hold = fake.hold('revoke');
  const signingOut = service.items.get('first').signin.signout({ waiting: 0, projects: [first.key] });
  let timer; try { await Promise.race([hold.waitUntilHeld, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('revoke did not start')), 1000); })]); } finally { clearTimeout(timer); }
  try {
    let timeout; try { await Promise.race([service.projects.move(second, { from: null, to: 'second', waiting: 0 }), new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('choice was blocked')), 1000); })]); } finally { clearTimeout(timeout); }
    const handle = await service.forProject({ machine: 'hub', project: '/second' }); await handle.writes.add({ key: 'post', op: 'createIssue', input: { team_id: 'team', title: 'Title' } });
    const deadline = Date.now() + 1000; while (handle.writes.get('post')?.status !== 'settled' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(handle.writes.get('post').ok, true);
  } finally { hold.release(); await signingOut; }
  let release, entered; const ready = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const workspace = service.items.get('second'), other = service.items.get('first');
  if (workspace.ticking) await workspace.ticking; if (other.ticking) await other.ticking;
  let firstTicks = 0, secondTicks = 0;
  other.tick = async () => { firstTicks++; await gate; };
  workspace.tick = async () => { secondTicks++; entered(); await gate; }; service.tick(); await deadline(ready); service.tick();
  try { assert.equal(firstTicks, 1); assert.equal(secondTicks, 1); } catch (error) { release(); throw error; }
  let closed = false; const closing = service.close().then(() => { closed = true; }); await new Promise(resolve => setImmediate(resolve));
  try { assert.equal(closed, false); } finally { release(); await closing; } assert.equal(closed, true);
});

test('an unreadable workspace does not affect another workspace', async t => {
  const { startFakeLinear } = require('./helpers/linear'); const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-isolated-files-')); const state = new State(dir, Date.now);
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear(); t.after(() => fake.close());
  for (const id of ['bad', 'good']) await seedWorkspace(hub, fake.workspace({ id, name: id, clientId: 'client-test', person: { id: 'person', name: 'Person' } }));
  await fs.writeFile(path.join(dir, 'linear', 'workspaces', 'bad', 'signin.json'), '{broken');
  const service = await startService(hub, fake); t.after(() => service.close());
  const list = await service.workspaces();
  assert.equal(list.find(w => w.id === 'bad').reason, 'unreadable'); assert.equal(list.find(w => w.id === 'bad').name, 'bad'); assert.equal(list.find(w => w.id === 'bad').person, null);
  assert.equal(list.find(w => w.id === 'good').state, 'connected'); assert.equal((await service.items.get('good').reads.viewer()).workspace.id, 'good');
});

test('a sign-in whose workspace id does not match its folder is unreadable', async t => {
  const { startFakeLinear } = require('./helpers/linear'); const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-mismatched-id-')); const state = new State(dir, Date.now);
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear(); t.after(() => fake.close());
  const record = await seedWorkspace(hub, fake.workspace({ id: 'folder', name: 'Folder', clientId: 'client-test', person: { id: 'person', name: 'Person' } }));
  record.workspace.id = 'different'; const file = path.join(dir, 'linear', 'workspaces', 'folder', 'signin.json'); const text = JSON.stringify(record); await fs.writeFile(file, text);
  const service = await startService(hub, fake); t.after(() => service.close());
  assert.equal(service.items.get('folder').status().reason, 'unreadable'); assert.equal(await fs.readFile(file, 'utf8'), text);
});

test('startup upgrades the old layout before a post can be sent', async t => {
  const { startFakeLinear } = require('./helpers/linear'); const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-upgrade-service-')); const state = new State(dir, Date.now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine }); state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear(); t.after(() => fake.close());
  await seedWorkspace(hub, fake.workspace({ id: 'target', name: 'Target', clientId: 'client-target', person: { id: 'person', name: 'Person' } }));
  const root = path.join(dir, 'linear'), folder = path.join(root, 'workspaces', 'target'), key = JSON.stringify(['hub', '/work']);
  await fs.rename(path.join(folder, 'signin.json'), path.join(root, 'signin.json'));
  await fs.writeFile(path.join(root, 'projects.json'), JSON.stringify({ version: 1, projects: { [key]: { machine: 'hub', path: '/work', workspace_id: 'target', setup: null } } }));
  await fs.writeFile(path.join(root, 'writes.json'), JSON.stringify({ version: 1, entries: [{ key: 'old', id: 'id', op: 'createIssue', project: key, owner: { workspace_id: 'target', person_id: 'person' }, status: 'waiting', input: { team_id: 'team', title: 'Title' } }] }));
  const service = await startService(hub, fake); t.after(() => service.close()); const workspace = service.items.get('target');
  if (workspace.ticking) await workspace.ticking;
  assert.equal(workspace.signedIn(), true); assert.equal(workspace.writes.entries.length, 0); assert.equal(fake.requests('CreateIssue').length, 0);
  await assert.rejects(fs.stat(path.join(root, 'writes.json')), e => e.code === 'ENOENT');
});

test('switching and stopping drop only the departing project posts', async t => {
  const { startFakeLinear } = require('./helpers/linear'); const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-switch-posts-')); const state = new State(dir, Date.now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine }); state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear(); t.after(() => fake.close());
  for (const id of ['first', 'second']) await seedWorkspace(hub, fake.workspace({ id, name: id, clientId: 'client-test', person: { id: 'person', name: 'Person' } }));
  const service = await startService(hub, fake); t.after(() => service.close());
  const a = await service.projects.admit({ machine: 'hub', path: '/a' }), b = await service.projects.admit({ machine: 'hub', path: '/b' });
  await service.projects.move(a, { from: null, to: 'first', waiting: 0 }); await service.projects.move(b, { from: null, to: 'first', waiting: 0 });
  const old = service.items.get('first'); await old.signin.end('expired');
  const one = await service.forProject({ machine: 'hub', project: '/a' }), two = await service.forProject({ machine: 'hub', project: '/b' });
  const request = { key: 'same', op: 'createIssue', input: { team_id: 'team', title: 'Title' } };
  assert.notEqual((await one.writes.add(request)).id, (await two.writes.add(request)).id);
  await service.projects.move(a, { from: 'first', to: 'second', waiting: 1 });
  assert.equal(old.writes.entries.find(e => e.project === a.key).kind, 'workspace-changed');
  assert.equal(two.status().waiting, 1); assert.throws(() => one.status(), e => e.kind === 'workspace-changed');
  await service.projects.move(b, { from: 'first', to: null, waiting: 1 });
  assert.equal(old.writes.entries.find(e => e.project === b.key).kind, 'workspace-changed');
  await assert.rejects(service.forProject({ machine: 'hub', project: '/b' }), e => e.kind === 'not-connected');
});

test('a second choice after unreadable recovery first drops posts with no choice', async t => {
  const { startFakeLinear } = require('./helpers/linear'); const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-unreadable-next-choice-'));
  const state = new State(dir, Date.now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine }); state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now: Date.now, bumpSettingsRevision() {} }, fake = await startFakeLinear(); t.after(() => fake.close());
  await seedWorkspace(hub, fake.workspace({ id: 'target', name: 'Target', clientId: 'client-target', person: { id: 'person', name: 'Person' } }));
  const orphanKey = JSON.stringify(['hub', '/other']);
  const entry = { key: 'orphan', id: 'id', issueId: 'id', op: 'createIssue', project: orphanKey, owner: { workspace_id: 'target', person_id: 'person' }, status: 'waiting', input: { team_id: 'team', title: 'Title' } };
  await fs.writeFile(path.join(dir, 'linear', 'workspaces', 'target', 'writes.json'), JSON.stringify({ version: 1, entries: [entry] }));
  await fs.writeFile(path.join(dir, 'linear', 'projects.json'), '{broken');
  const service = await startService(hub, fake); t.after(() => service.close());
  const workspace = service.items.get('target'); if (workspace.ticking) await workspace.ticking;
  await service.projects.move({ machine: 'hub', path: '/work' }, { from: null, to: 'target', waiting: 0 });
  await service.projects.move({ machine: 'hub', path: '/other' }, { from: null, to: 'target', waiting: 0 });
  assert.equal(workspace.writes.entries[0].kind, 'workspace-changed'); assert.equal(fake.requests('CreateIssue').length, 0);
});

test('revision snapshots run in order', async () => {
  const { Linear } = require('../app/linear');
  let revisions = 0, release, entered;
  const service = new Linear({ stateDir: '/tmp', bumpSettingsRevision() { revisions++; } });
  const ready = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; });
  let calls = 0; service.lastSnapshot = 'initial';
  service.snapshot = async () => { const n = ++calls; if (n === 1) { entered(); await gate; } return String(n); };
  const first = service.changed(); await deadline(ready); const second = service.changed(); release(); await Promise.all([first, second]);
  assert.equal(service.lastSnapshot, '2'); assert.equal(revisions, 2);
});

test('forget succeeds when dropping posts fails after the choice is saved', async () => {
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-forget-failure-'));
  const state = new State(dir, Date.now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine }); state.resolveMachine = async () => machine;
  let pending = false; const writes = { exclusive: fn => fn(), waiting: () => 0, drop: async () => { throw new Error('drop failed'); } };
  const choices = new Projects({ stateDir: dir, state }, () => ({ writes, signedIn: () => true, signin: {} }), () => {}, async () => {}, () => { pending = true; });
  await choices.init(); const project = await choices.admit({ machine: 'hub', path: '/work' });
  await choices.save({ [project.key]: { machine: 'hub', path: '/work', workspace_id: 'one', setup: null } });
  await choices.forget(project); assert.equal(choices.entries[project.key], undefined); assert.equal(pending, true);
});

test('tick delivers results and resumes unreadable sign-out, rechecking its fence', async () => {
  const { Workspace } = require('../app/linear/workspace');
  const w = Object.create(Workspace.prototype); let writes = 0, cleared = 0, finished = 0;
  w.closed = false; w.signin = { signingOut: true, record: null, folderUnreadable: false, storageUnreadable: () => true, working: () => false, exclusive: async fn => fn(), finishSignout: async () => { finished++; } };
  w.uploadPlans = { sweep: async () => {} };
  w.writes = { waiting: () => 0, tick: async () => { writes++; } };
  w.notifications = { clear: async () => { cleared++; } };
  assert.equal(w.status().state, 'signing-out');
  await w.tick();
  assert.deepEqual({ writes, cleared, finished }, { writes: 1, cleared: 1, finished: 1 });
  w.signin.exclusive = async fn => { w.signin.signingOut = false; return fn(); };
  w.signin.signingOut = true;
  await w.tick();
  assert.deepEqual({ writes, cleared, finished }, { writes: 2, cleared: 2, finished: 1 });
});

test('saved upload instructions survive restart and expire without assigning a new asset', async t => {
  const { startFakeLinear } = require('./helpers/linear');
  const { seedWorkspace, startService } = require('./helpers/linear-service');
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-upload-retry-'));
  let time = Date.now();
  const now = () => time;
  const state = new State(dir, now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine });
  state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now, bumpSettingsRevision() {} };
  const fake = await startFakeLinear({ now });
  const workspace = fake.workspace({ id: 'signed-workspace', name: 'Workspace', clientId: 'signed-client' });
  const neighbor = fake.workspace({ id: 'other-workspace', name: 'Other workspace', clientId: 'other-client' });
  const issue = { id: 'approved-issue', assignee: { id: 'recipient' } };
  workspace.data.issues.push(issue);
  await seedWorkspace(hub, workspace);
  await seedWorkspace(hub, neighbor);
  let service = await startService(hub, fake);
  t.after(async () => { await service.close(); await fake.close(); });
  const move = (from, to, project = '/transfer') => service.projects.move({ machine: 'hub', path: project }, { from, to, waiting: 0 });
  await move(null, workspace.id);
  const currentFiles = async (project = '/transfer') => (await service.forProject({ machine: 'hub', project })).files;
  let files = await currentFiles();
  const privateDir = path.join(dir, 'linear', 'workspaces', workspace.id, 'upload-plans');
  const input = { issueId: 'approved-issue', assigneeId: 'recipient', bytes: Buffer.from('synthetic approved bytes') };
  let savedUrl, planPath, plan;
  const hold = fake.hold('AssetPut');
  fake.fail('AssetPut', { status: 503 });
  const offline = error => {
    assert.equal(error.kind, 'offline');
    assert.doesNotMatch(JSON.stringify({ ...error, message: error.message }), /signature=|storage\.googleapis\.com/);
    return true;
  };
  const firstPut = assert.rejects(files.upload({ ...input, onAsset: url => { savedUrl = url; } }), offline);
  try {
    await deadline(hold.waitUntilHeld);
    assert.match(savedUrl, /^https:\/\/uploads\.linear\.app\//);
    const [name] = await fs.readdir(privateDir);
    assert.equal((await fs.stat(privateDir)).mode & 0o777, 0o700);
    assert.equal((await fs.stat(path.join(privateDir, name))).mode & 0o777, 0o600);
    planPath = path.join(privateDir, name);
    plan = JSON.parse(await fs.readFile(planPath, 'utf8'));
    assert.match(plan.file.uploadUrl, /signature=synthetic-/);
    assert.equal(new URL(savedUrl).search, '');
    assert.doesNotMatch(await service.snapshot(), /signature=|storage\.googleapis\.com/);
    assert.equal(plan.expiresAt, time + 60000);
  } finally { hold.release(); }
  await firstPut;
  const abandoned = path.join(privateDir, `.${path.basename(planPath)}.aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.tmp`);
  await fs.copyFile(planPath, abandoned);
  const restart = async () => {
    await service.close();
    service = await startService(hub, fake);
    files = await currentFiles();
  };
  await restart();
  await assert.rejects(fs.stat(abandoned), { code: 'ENOENT' });
  const retry = { ...input, assetUrl: savedUrl };
  await t.test('a missing asset can only be resent under the saved approval and current assignment', async () => {
    await assert.rejects(files.upload({ ...retry, bytes: Buffer.from('different') }), { kind: 'conflict' });
    await assert.rejects(files.upload({ ...retry, issueId: 'other-issue' }), { kind: 'conflict' });
    await assert.rejects(files.upload({ ...retry, assigneeId: 'other-assignee' }), { kind: 'conflict' });
    await move(null, workspace.id, '/neighbor');
    await assert.rejects((await currentFiles('/neighbor')).upload(retry), { kind: 'conflict' });

    const signin = service.items.get(workspace.id).signin, original = signin.record;
    const person = workspace.person;
    workspace.signInAs({ id: 'replacement', name: 'Replacement' });
    await signin.save({ ...original, ...workspace.grant(), person: workspace.person });
    await assert.rejects((await currentFiles()).upload(retry), { kind: 'conflict' });
    workspace.signInAs(person);
    await signin.save(original);
    files = await currentFiles();

    issue.assignee = { id: 'other-assignee' };
    await assert.rejects(files.upload(retry), { kind: 'conflict', sent: false });
    issue.assignee = { id: input.assigneeId };
    const pause = workspace.holdAfterApplying('FileIssueAssignee');
    const switched = assert.rejects(files.upload(retry), { kind: 'workspace-changed', sent: false });
    try {
      await deadline(pause.waitUntilHeld);
      await move(workspace.id, neighbor.id);
    } finally { pause.release(); }
    await switched;
    await assert.rejects((await currentFiles()).upload(retry), { kind: 'not-allowed' });
    await move(neighbor.id, workspace.id);
    files = await currentFiles();

    fake.fail('AssetGet', { status: 503 });
    await assert.rejects(files.upload(retry), offline);
    for (const instructions of [
      { uploadUrl: plan.file.uploadUrl.replace('storage.googleapis.com', 'example.invalid') },
      { headers: [{ key: 'Authorization', value: 'synthetic-forbidden-header' }] }
    ]) {
      await fs.writeFile(planPath, JSON.stringify({ ...plan, file: { ...plan.file, ...instructions } }));
      await assert.rejects(files.upload(retry), { kind: 'linear-error', sent: false });
    }
    await fs.writeFile(planPath, JSON.stringify(plan));
  });
  assert.equal(fake.requests('AssetPut').length, 1);
  assert.deepEqual(await files.upload(retry), { assetUrl: savedUrl });
  const [failed, retried] = fake.requests('AssetPut');
  assert.equal(retried.url, failed.url);
  assert.deepEqual(retried.body, input.bytes);
  assert.equal(retried.headers.authorization, undefined);
  assert.deepEqual(await fs.readdir(privateDir), []);

  let missing, landed;
  fake.fail('AssetPut', { status: 503 });
  await assert.rejects(files.upload({ ...input, onAsset: url => { missing = url; } }), { kind: 'offline' });
  fake.dropReplyAfterApplying('AssetPut');
  await assert.rejects(files.upload({ ...input, onAsset: url => { landed = url; } }), { kind: 'offline' });
  await restart();
  const atExpiry = workspace.holdAfterApplying('FileIssueAssignee');
  const expired = assert.rejects(files.upload({ ...input, assetUrl: missing }), { kind: 'upload-pending', sent: false });
  try {
    await deadline(atExpiry.waitUntilHeld);
    time += 60000;
  } finally { atExpiry.release(); }
  await expired;
  service.tick();
  await service.items.get(workspace.id).ticking;
  assert.deepEqual(await fs.readdir(privateDir), []);
  await assert.rejects(files.upload({ ...input, assetUrl: landed, bytes: Buffer.from('different') }), { kind: 'conflict' });
  await assert.rejects(files.upload({ ...input, assetUrl: missing }), { kind: 'upload-pending', sent: false });
  assert.deepEqual(await files.upload({ ...input, assetUrl: landed }), { assetUrl: landed });
  assert.deepEqual(fake.requests('AssetGet').slice(-2).map(call => call.url), [new URL(missing).pathname, new URL(landed).pathname]);
  assert.equal(fake.requests('FileUpload').length, 3);
  assert.equal(fake.requests('AssetPut').length, 4);
});
