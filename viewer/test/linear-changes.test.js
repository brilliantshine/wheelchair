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
  const dir = await fs.mkdtemp(path.join(runDir(), 'linear-changes-'));
  let time = Date.now(); const now = () => time;
  const state = new State(dir, now), machine = { name: 'hub' };
  state.machines = async () => ({ hub: machine });
  state.resolveMachine = async (_, name) => name === 'hub' ? machine : null;
  const hub = { stateDir: dir, state, now, bumpSettingsRevision() {} };
  const fake = await startFakeLinear({ now });
  const workspace = fake.workspace({ id: 'first', name: 'first', clientId: 'client', person: { id: 'person', name: 'Person' } });
  await seedWorkspace(hub, workspace);
  const service = await startService(hub, fake, { loopback: 'http://127.0.0.1:4567' });
  t.after(async () => { await service.close(); await fake.close(); });
  return { dir, fake, workspace, service, advance(ms) { time += ms; } };
}
async function until(check) {
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('condition did not become true');
}
test('watch validates its arguments and joins when a project gains a workspace', async t => {
  const { service } = await setup(t), target = { machine: 'hub', project: '/first', name: 'board' };
  await assert.rejects(service.watch({ ...target, name: '' }, () => {}), { kind: 'invalid' });
  await assert.rejects(service.watch(target, null), { kind: 'invalid' });
  await assert.rejects(service.watch({ ...target, project: 'invalid' }, () => {}), { kind: 'invalid' });
  await service.watch(target, () => {});
  service.tick(); await until(() => !service.items.get('first').ticking && !service.items.get('first').changes.ticking);
  assert.equal(service.items.get('first').changes.data.watchers.length, 0);
  await service.projects.move({ machine: 'hub', path: '/first' }, { from: null, to: 'first', waiting: 0 });
  await service.items.get('first').changes.tick(); await until(() => service.items.get('first').changes.data.watchers.length === 1);
});
