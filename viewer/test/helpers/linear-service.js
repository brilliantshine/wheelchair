'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { Linear } = require('../../app/linear');

async function seedWorkspace(hub, fakeWorkspace, origins = {}) {
  const dir = path.join(hub.stateDir, 'linear', 'workspaces', fakeWorkspace.id);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const pair = fakeWorkspace.grant();
  const record = { person: fakeWorkspace.person, workspace: { id: fakeWorkspace.id, name: fakeWorkspace.name, url_key: fakeWorkspace.urlKey }, client_id: fakeWorkspace.clientId, ...pair, expires_at: hub.now() + pair.expires_in * 1000, ended: null, signing_out: false };
  const addresses = [origins.served, origins.loopback].filter(Boolean).map(origin => `${origin}/wheelchair/app/linear-return`);
  await fs.writeFile(path.join(dir, 'signin.json'), JSON.stringify(record), { mode: 0o600 });
  await fs.writeFile(path.join(dir, 'registration.json'), JSON.stringify({ client_id: record.client_id, addresses, workspace_name: fakeWorkspace.name }), { mode: 0o600 });
  return record;
}
async function startService(hub, fake, origins = {}) { const service = new Linear(hub, origins, { baseUrl: fake.url }); await service.init(); return service; }
module.exports = { seedWorkspace, startService };
