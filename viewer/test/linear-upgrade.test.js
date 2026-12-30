'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { State } = require('../app/state');
const { moveFirstLayout, forgetUsedRegistration, rememberedFromBefore } = require('../app/linear/upgrade');
const { workspaceDir } = require('../app/linear/workspace');
const { runDir } = require('../../test-support/run-dir');
const signin = { workspace: { id: 'workspace-1', name: 'Example', url_key: 'example' }, person: { id: 'person', name: 'Person' }, client_id: 'invented-client', scope: 'read write', access_token: 'invented-access', refresh_token: 'invented-refresh', expires_at: 12345, renewing_since: null, signing_out: false, ended: null };
const registration = { client_id: 'invented-client', addresses: ['https://example.invalid/return'] };
async function setup() { const dir = await fs.mkdtemp(path.join(runDir(), 'upgrade-')); return { stateDir: dir, state: new State(dir, Date.now) }; }
const old = (hub, name) => path.join(hub.stateDir, 'linear', `${name}.json`);
const dest = (hub, name) => path.join(workspaceDir(hub.stateDir, 'workspace-1'), `${name}.json`);
async function put(file, value) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, typeof value === 'string' ? value : JSON.stringify(value)); }
async function get(file) { return JSON.parse(await fs.readFile(file, 'utf8')); }
async function absent(file) { await assert.rejects(fs.stat(file), { code: 'ENOENT' }); }
async function seed(hub, record = signin) { await put(old(hub, 'signin'), record); await put(old(hub, 'registration'), registration); await put(old(hub, 'writes'), {}); }
test('1 connected sign-in moves unchanged and becomes private', async () => {
  const hub = await setup(); await seed(hub); await fs.chmod(old(hub, 'signin'), 0o666); await moveFirstLayout(hub);
  assert.deepEqual(await get(dest(hub, 'signin')), signin);
  assert.deepEqual(await get(dest(hub, 'registration')), { ...registration, workspace_name: 'Example' });
  for (const name of ['signin', 'registration', 'writes']) await absent(old(hub, name));
  for (const file of [dest(hub, 'signin'), dest(hub, 'registration')]) assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  for (const dir of [path.dirname(dest(hub, 'signin')), path.dirname(path.dirname(dest(hub, 'signin')))]) assert.equal((await fs.stat(dir)).mode & 0o777, 0o700);
});
test('2 interrupted and ended states retain their fields', async () => {
  for (const changes of [{ renewing_since: 99 }, { signing_out: true }, { ended: { reason: 'expired', at: 44 }, access_token: undefined, refresh_token: undefined }]) {
    const hub = await setup(); const record = JSON.parse(JSON.stringify({ ...signin, ...changes })); await seed(hub, record); await moveFirstLayout(hub); assert.deepEqual(await get(dest(hub, 'signin')), record);
  }
});
test('3 restart completes each interrupted stage', async () => {
  for (const stage of ['before-folder', 'registration-written', 'renamed', 'writes-deleted']) {
    const hub = await setup(); await seed(hub);
    if (stage !== 'before-folder') await put(dest(hub, 'registration'), { ...registration, workspace_name: 'Example' });
    if (['renamed', 'writes-deleted'].includes(stage)) await fs.rename(old(hub, 'signin'), dest(hub, 'signin'));
    if (stage === 'writes-deleted') await fs.unlink(old(hub, 'writes'));
    await moveFirstLayout(hub); assert.deepEqual(await get(dest(hub, 'signin')), signin);
    for (const name of ['signin', 'registration', 'writes']) await absent(old(hub, name));
  }
});
test('failed rename keeps addresses for the next start', async () => {
  const hub = await setup(); await seed(hub); const queued = hub.state.queued.bind(hub.state); let fail = true;
  hub.state.queued = (file, work) => { if (file === old(hub, 'signin') && fail) { fail = false; throw new Error('injected failure'); } return queued(file, work); };
  await moveFirstLayout(hub); assert.deepEqual(await get(old(hub, 'registration')), registration);
  await moveFirstLayout(hub); assert.deepEqual(await get(dest(hub, 'registration')), { ...registration, workspace_name: 'Example' }); await absent(old(hub, 'registration'));
});
test('moved registration uses the sign-in client before rename and preserves a different old ID', async () => {
  const hub = await setup(); await seed(hub);
  const other = { ...registration, client_id: 'different-client' };
  await put(old(hub, 'registration'), other);
  const queued = hub.state.queued.bind(hub.state); let observed = false;
  hub.state.queued = async (file, work) => {
    if (file === old(hub, 'signin')) {
      assert.deepEqual(await get(dest(hub, 'registration')), { ...registration, workspace_name: 'Example' });
      assert.deepEqual(await get(old(hub, 'signin')), signin);
      observed = true;
    }
    return queued(file, work);
  };
  await moveFirstLayout(hub);
  assert.equal(observed, true);
  assert.deepEqual(await get(old(hub, 'registration')), other);
  assert.deepEqual(await rememberedFromBefore(hub), { client_id: other.client_id });
});
test('missing and invalid old registrations move with empty addresses', async () => {
  for (const value of [null, '{', { client_id: 9, addresses: ['https://example.invalid'] }]) {
    const hub = await setup(); await put(old(hub, 'signin'), signin);
    if (value !== null) await put(old(hub, 'registration'), value);
    await moveFirstLayout(hub);
    assert.deepEqual(await get(dest(hub, 'registration')), { client_id: signin.client_id, addresses: [], workspace_name: 'Example' });
  }
});
test('4 destination sign-in and registration win', async () => {
  const hub = await setup(); await seed(hub); const existing = { ...signin, scope: 'other' }; const reg = { ...registration, client_id: 'other-client' };
  await put(dest(hub, 'signin'), existing); await put(dest(hub, 'registration'), reg); await moveFirstLayout(hub);
  assert.deepEqual(await get(dest(hub, 'signin')), existing); assert.deepEqual(await get(dest(hub, 'registration')), reg); await absent(old(hub, 'signin'));
});
test('5 unused registration remains until a workspace uses it', async () => {
  const hub = await setup(); await put(old(hub, 'registration'), registration); await moveFirstLayout(hub);
  assert.deepEqual(await rememberedFromBefore(hub), { client_id: registration.client_id });
  await put(dest(hub, 'registration'), registration); await forgetUsedRegistration(hub); await absent(old(hub, 'registration')); assert.equal(await rememberedFromBefore(hub), null);
});
test('6 invalid sign-ins are deleted and unreadable ones kept', async t => {
  for (const record of ['{', { wrong: true }, { ...signin, workspace: { ...signin.workspace, id: '../bad' } }]) {
    const hub = await setup(); await put(old(hub, 'signin'), record); await moveFirstLayout(hub); await absent(old(hub, 'signin'));
  }
  if (process.getuid?.() === 0) return t.diagnostic('Permission case skipped as root');
  const hub = await setup(); await put(old(hub, 'signin'), signin); await fs.chmod(old(hub, 'signin'), 0); await moveFirstLayout(hub); assert.ok(await fs.stat(old(hub, 'signin')));
});
test('7 absent first layout creates nothing', async () => {
  const hub = await setup(); await moveFirstLayout(hub); await absent(path.join(hub.stateDir, 'linear')); assert.equal(await rememberedFromBefore(hub), null);
});

test('real service resumes upgraded renewal and sign-out, and offers an unused old client ID', async t => {
  const { startFakeLinear } = require('./helpers/linear');
  const { seedWorkspace, startService } = require('./helpers/linear-service');
  for (const mode of ['renewal', 'sign-out']) await t.test(mode, async t => {
    let time = Date.now(); const now = () => time, fake = await startFakeLinear({ now });
    const workspace = fake.workspace({ id: 'workspace-1', name: 'Example', clientId: 'client-example', person: { id: 'person', name: 'Person' } });
    const source = await fs.mkdtemp(path.join(runDir(), 'upgrade-source-'));
    const sourceHub = { stateDir: source, now, state: new State(source, now), bumpSettingsRevision() {} };
    await seedWorkspace(sourceHub, workspace);
    let service = await startService(sourceHub, fake); const item = service.items.get('workspace-1');
    const hold = workspace.hold(mode === 'renewal' ? 'refresh' : 'revoke');
    let operation;
    try {
      if (mode === 'renewal') { time += 23 * 3600000; operation = item.signin.renew(); }
      else operation = item.signin.signout({ waiting: 0, projects: [] });
      const deadline = Date.now() + 2000;
      while (!workspace.requests(mode === 'renewal' ? 'refresh' : 'revoke').length && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
      assert.equal(workspace.requests(mode === 'renewal' ? 'refresh' : 'revoke').length, 1);
      const record = await fs.readFile(path.join(source, 'linear', 'workspaces', 'workspace-1', 'signin.json'), 'utf8');
      hold.release(); await operation; await service.close();
      const hub = await setup(); hub.now = now; hub.bumpSettingsRevision = () => {};
      const machine = { name: 'hub' }; hub.state.machines = async () => ({ hub: machine }); hub.state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
      await put(old(hub, 'signin'), record); await put(old(hub, 'registration'), { client_id: 'unused-client', addresses: [] });
      service = await startService(hub, fake); t.after(async () => { await service.close(); await fake.close(); });
      const migrated = service.items.get('workspace-1');
      const end = Date.now() + 2000;
      while ((mode === 'renewal' ? migrated.signin.record?.renewing_since != null : migrated.signedIn()) && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 10));
      if (mode === 'renewal') {
        assert.equal(migrated.signin.record.renewing_since, null);
        assert.equal(migrated.signin.record.ended, null);
        assert.notEqual(migrated.signin.record.access_token, JSON.parse(record).access_token);
      }
      else assert.equal(migrated.signedIn(), false);
      assert(workspace.requests(mode === 'renewal' ? 'refresh' : 'revoke').length >= 2);
      const view = await service.projectView({ machine: 'hub', path: '/work' });
      assert.deepEqual(view.remembered.find(row => row.name === 'From before the update'), { name: 'From before the update', client_id: 'unused-client' });
    } finally { hold.release(); await Promise.allSettled([operation]); await service.close(); await fake.close(); }
  });
});
