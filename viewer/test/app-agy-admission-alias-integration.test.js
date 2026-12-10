const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const file = path.join(__dirname, 'app-agy-balancer.test.js');
const mod = new Module(file, module);
mod.filename = file;
mod.paths = Module._nodeModulePaths(path.dirname(file));
mod._compile(fs.readFileSync(file, 'utf8') + `
test('independent: Ready and dispatch agree on an installer-registered local machine', async t => {
  const { hub, state } = await makeFixture(t);
  const fsp = require('node:fs/promises');
  state.settings.harnesses = { ...state.settings.harnesses, claude: false, gpt: false, kimi: false, openrouter: false };
  state.settings.worker_order = ['gemini'];
  state.settings.lead_order = ['gemini'];
  hub.machines = async () => ({ workstation: { name: 'workstation', address: '127.0.0.1', port: 7374 } });
  await fsp.writeFile(path.join(hub.state.dir, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: 7374 }));
  const originalCall = hub.call;
  const destinations = [];
  hub.call = async (machine, route, ...args) => { if (route === '/v1/model-catalog') destinations.push(machine); return originalCall(machine, route, ...args); };
  const preview = await require('../app/harnesses.js').describe(hub);
  assert.equal(preview.can_start.worker.ok, true);
  const thread = { id: 'alias-thread', machine: 'hub', project: '/tmp/example', sessions: [] };
  const dispatch = await require('../app/sessions.js').preparePlacement(hub, thread, 'worker', { tier: 'standard' });
  console.log('local-machine alias', { preview: preview.can_start.worker, dispatch: dispatch.wait });
  assert.equal(dispatch.wait, null);
  assert.ok(destinations.length);
  assert.ok(destinations.every(machine => machine === 'workstation'));
});
`, file);
