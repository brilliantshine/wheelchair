'use strict';

// Called only by native-upgrade.sh with a private server and temporary home.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const folder = process.argv[2];
assert.ok(/^\/tmp\/wc-upgrade\.[A-Za-z0-9]+\/v0\.[45]\.0$/.test(folder));
assert.equal(process.env.HOME, path.join(folder, 'home'));
const { MachineService: Historical } = require(path.join(folder, 'old/machine/service.js'));
const { MachineService } = require('../../machine/service');
const { inventory } = require('../../machine/native-inventory');
const { closeHttpServer } = require('../http-teardown');
const worker = 'wc-upgrade-worker-1';
const login = 'wc-login-synthetic';
const pane = name => execFileSync('tmux', ['display-message', '-p', '-t', '=' + name + ':', '#{session_id}/#{pane_pid}'], { encoding: 'utf8' });

async function run() {
  const stateDir = path.join(folder, 'state');
  const before = [pane(worker), pane(login)];
  const old = new Historical({ stateDir });
  await old.recoverFromTmux();
  assert.equal(old.sessions[worker].recovered, true);
  assert.equal(old.sessions[login], undefined);
  const previous = await old.spool('events', { prepared: true, type: 'turn-ended', session: worker, thread_id: 'upgrade' });
  const pending = await inventory(stateDir, [worker, login]);
  assert.equal(pending.legacy, 1);
  assert.equal(pending.spool.turnEnds, 1);
  const secretFile = path.join(folder, 'secret');
  fs.writeFileSync(secretFile, 'fixture-secret', { mode: 0o600 });
  const seen = [];
  const hub = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.url === '/api/machine/events') seen.push(JSON.parse(body).delivery_id);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  try {
    const policy = { protocol: 1, projects: [folder], additional_clis: ['claude', 'pi', 'agy', 'kimi'], children: true };
    const config = path.join(stateDir, 'machine.json');
    fs.writeFileSync(config, JSON.stringify({ native_runtime: policy }), { mode: 0o600 });
    let instance;
    for (let i = 0; i < 2; i++) {
      const service = new MachineService({ stateDir, host: '127.0.0.1', port: 0, secretFile,
        hubUrl: 'http://127.0.0.1:' + hub.address().port });
      try {
        await service.listen();
        const { required, discovery } = require('../../machine/lib/native/selection');
        assert.equal(discovery(service).native_runtime_protocol, 1);
        assert.equal(required(service, { project_dir: folder }), true);
        assert.deepEqual(JSON.parse(fs.readFileSync(config)).native_runtime, policy);
        const saved = service.sessions[worker];
        assert.ok(saved.session_instance);
        instance ||= saved.session_instance;
        assert.equal(saved.session_instance, instance);
        assert.equal(saved.created_at, old.sessions[worker].created_at);
        assert.notEqual(saved.transport, 'native');
        assert.equal(service.nativeOwners.reserved(worker), false);
        assert.equal(service.sessions[login], undefined);
        assert.deepEqual([pane(worker), pane(login)], before);
        assert.equal(seen.filter(id => id === previous.payload.delivery_id).length, 1);
        assert.equal(fs.existsSync(previous.file), false);
      } finally { if (service.server?.listening) await closeHttpServer(service.server); }
    }
    console.log(path.basename(folder), 'registry, login identity and stored event preserved across upgrade and restart');
  } finally { await closeHttpServer(hub); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
