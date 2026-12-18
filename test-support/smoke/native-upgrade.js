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
const { inventory, fleetInventory } = require('../../machine/native-inventory');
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
  // Exercise the historical HTTP handler. Even if the old endpoint ignores
  // the new protocol field it must never get a chance to dispatch a launch.
  const { MachineClient } = require('../../viewer/app/machine-client');
  const historical = http.createServer(old.handle.bind(old));
  await new Promise(resolve => historical.listen(0, '127.0.0.1', resolve));
  try {
    let starts = 0;
    old.start = async () => { starts++; throw Error('unexpected terminal launch'); };
    old.config.secret_file = secretFile;
    const client = new MachineClient({ machine: async () => ({
      address: '127.0.0.1', port: historical.address().port, secret_file: secretFile, required_native_protocol: 1,
    }) });
    await assert.rejects(client.call('hub', '/v1/sessions', 'POST',
      { name: 'wc-upgrade-lead', role: 'lead', cli: 'codex', thread_id: 'upgrade', project_dir: folder }),
    { status: 409, message: 'machine does not support required native sessions' });
    assert.equal(starts, 0);
    assert.deepEqual([pane(worker), pane(login)], before);
  } finally { await closeHttpServer(historical); }
  const seen = [];
  const hub = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.url === '/api/machine/events') seen.push(JSON.parse(body));
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{}');
  });
  await new Promise(resolve => hub.listen(0, '127.0.0.1', resolve));
  try {
    const codex = path.join(folder, 'bin/codex');
    fs.writeFileSync(codex, '#!' + process.execPath + '\n' +
      "if (process.argv.includes('--version')) { console.log('codex-cli 0.178.0'); process.exit(0); }\n" +
      "process.env.ROLE = 'lead';\n" + fs.readFileSync(require.resolve('./native-scripted-peer'), 'utf8'));
    const policy = { protocol: 1, projects: [folder], additional_clis: ['claude', 'pi', 'agy', 'kimi'], children: true };
    fs.mkdirSync(path.join(stateDir, 'threads'), { recursive: true });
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
        const endpoint = 'http://127.0.0.1:' + service.server.address().port + '/v1/native/inventory';
        assert.equal((await fetch(endpoint)).status, 401);
        const headers = { 'x-wheelchair-machine-secret': 'fixture-secret' };
        const scan = async () => (await fetch(endpoint, { headers })).json();
        const port = service.server.address().port;
        fs.writeFileSync(config, JSON.stringify({ ...JSON.parse(fs.readFileSync(config)), port }));
        fs.writeFileSync(path.join(stateDir, 'machines.json'), JSON.stringify({
          local: { address: '127.0.0.1', port, secret_file: secretFile, required_native_protocol: 1 },
        }));
        assert.equal((await fleetInventory(stateDir)).inventoryBlocked, true);
        const counts = await scan();
        assert.equal(counts.protocol, 1);
        assert.equal(counts.legacy, 1);
        assert.equal(counts.events, 0);
        assert.equal(counts.running, 0);
        assert.doesNotMatch(JSON.stringify(counts), /fixture-secret|wc-upgrade|wc-login/);
        const saved = service.sessions[worker];
        assert.ok(saved.session_instance);
        instance ||= saved.session_instance;
        assert.equal(saved.session_instance, instance);
        assert.equal(saved.created_at, old.sessions[worker].created_at);
        assert.notEqual(saved.transport, 'native');
        assert.equal(service.nativeOwners.reserved(worker), false);
        assert.equal(service.sessions[login], undefined);
        assert.deepEqual([pane(worker), pane(login)], before);
        assert.equal(seen.filter(event => event.delivery_id === previous.payload.delivery_id).length, 1);
        assert.equal(fs.existsSync(previous.file), false);
        if (i === 1) {
          const client = new MachineClient({ machine: async () => ({
            address: '127.0.0.1', port, secret_file: secretFile, required_native_protocol: 1,
          }) });
          const name = 'wc-upgrade-lead';
          const launch = { name, role: 'lead', cli: 'codex', thread_id: 'upgrade', token: 'upgrade-token',
            project_dir: folder, model: 'fixture' };
          try {
            const lead = await client.call('local', '/v1/sessions', 'POST', launch, 15000);
            assert.equal(lead.transport, 'native');
            assert.equal((await scan()).running, 1);
            assert.deepEqual([pane(worker), pane(login)], before);
            assert.deepEqual(execFileSync('tmux', ['list-sessions', '-F', '#{session_name}'],
              { encoding: 'utf8' }).trim().split('\n').sort(), [worker, login].sort());
          } finally {
            if (service.sessions[name]) await client.call('local', '/v1/sessions/' + name, 'DELETE', {}, 15000);
          }
          assert.equal((await scan()).running, 0);
          execFileSync('tmux', ['kill-session', '-t', '=' + worker]);
          assert.equal((await scan()).legacy, 0);
          // Exit can precede the machine collecting the final native event.
          // Require actual hub delivery as well as a cleared fleet report.
          const deadline = Date.now() + 10000;
          const completions = () => seen.filter(event => event.session === name && event.type === 'turn-ended');
          while (Date.now() < deadline && (!completions().length || (await fleetInventory(stateDir)).inventoryBlocked))
            await new Promise(resolve => setTimeout(resolve, 50));
          assert.equal(completions().length, 1);
          assert.equal(completions()[0].session_instance, service.sessions[name].session_instance);
          assert.equal((await fleetInventory(stateDir)).inventoryBlocked, false);
          assert.equal(pane(login), before[1]);
        }
      } finally { if (service.server?.listening) await closeHttpServer(service.server); }
    }
    console.log(path.basename(folder), 'registry, login identity and stored event preserved across upgrade and restart');
  } finally { await closeHttpServer(hub); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
