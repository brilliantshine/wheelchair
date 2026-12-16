'use strict';

// Offline Linux rehearsal. The outer process inspects terminal names only.
// Only the child in a private mount, process and network namespace reads the
// selected snapshot. Never start the installed services or use their secrets.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync, spawnSync } = require('node:child_process');

function isolated() {
  const names = execFileSync('tmux', ['list-sessions', '-F', '#{session_name}'], { encoding: 'utf8', timeout: 3000 });
  assert.ok(!names.split('\n').some(name => name.startsWith('wc-') && !name.startsWith('wc-login-')),
    'Stop the old agents before checking stopped receipts');
  const child = spawnSync(process.env.WHEELCHAIR_TEST_BWRAP || 'bwrap', [
    '--unshare-all', '--die-with-parent', '--ro-bind', '/', '/', '--tmpfs', '/tmp',
    '--tmpfs', '/run', '--dev', '/dev', '--proc', '/proc', '--clearenv',
    '--setenv', 'PATH', process.env.PATH, '--setenv', 'HOME', process.env.HOME,
    '--', process.execPath, __filename, '--inside',
  ], { timeout: 120000, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  // Only the private result line may cross the sandbox boundary.
  const line = child.stdout?.split('\n').find(row =>
    /^drain (?:live=\d+ receipts=\d+ events=\d+ retried=\d+ retained=\d+ compact=\d+|failed stage=[a-z0-9-]+)$/.test(row));
  if (line) console.log(line);
  if (child.status !== 0 || !line) throw Error('Offline rehearsal failed. Require Bubblewrap and a checkout outside /tmp.');
}

let stage = 'isolation';
async function rehearse() {
  const mounts = fs.readFileSync('/proc/self/mountinfo', 'utf8').split('\n').map(row => row.split(' '));
  assert.ok(mounts.some(row => row[4] === '/' && row[5].split(',').includes('ro')));
  assert.ok(mounts.some(row => row[4] === '/tmp' && row.includes('tmpfs')));
  assert.ok(Object.keys(require('node:os').networkInterfaces()).every(dev => dev === 'lo'));
  const { MachineService } = require('../../machine/service');
  const { Hub } = require('../../viewer/app/hub');
  const sessions = require('../../viewer/app/sessions');
  const { inventory } = require('../../machine/native-inventory');
  const root = fs.mkdtempSync('/tmp/drain-');
  const source = path.join(process.env.HOME, '.local/state/wheelchair');
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const copy = file => fs.copyFileSync(path.join(source, file), path.join(root, file));
  const events = 'spool/events';
  const files = folder => fs.readdirSync(folder).filter(name => name.endsWith('.json'));
  stage = 'copy';
  fs.mkdirSync(path.join(root, 'threads'));
  fs.mkdirSync(path.join(root, events), { recursive: true });
  const registry = read(path.join(source, 'sessions.json'));
  const selected = new Set();
  const raw = files(path.join(source, events));
  assert.ok(raw.length);
  for (const file of raw) {
    const relay = path.join(events, file);
    copy(relay);
    selected.add(read(path.join(root, relay)).session);
  }
  const pending = [];
  for (const session of Object.values(registry)) {
    for (const row of Object.values(session.lead_input?.receipts || {})) {
      if (!row.terminal_transferred && row.disposition === 'pending') {
        selected.add(session.name);
        pending.push([session.name, row.id]);
      }
    }
  }
  const live = [];
  for (const file of files(path.join(source, 'threads'))) {
    const thread = read(path.join(source, 'threads', file));
    if (thread.archived) continue;
    for (const session of thread.sessions) {
      if (!session.live) continue;
      const original = registry[session.name];
      assert.ok(thread.machine === 'hub' && original && original.thread_id === thread.id
        && original.session_instance && original.session_instance === session.session_instance);
      selected.add(session.name);
      live.push(session.name);
    }
  }
  const ids = new Set();
  const subset = {};
  for (const name of selected) {
    assert.ok(Object.hasOwn(registry, name) && name.startsWith('wc-') && !name.startsWith('wc-login-'));
    const session = registry[name];
    assert.ok(session.transport !== 'native');
    assert.match(session.thread_id, /^[0-9a-f]{12}$/);
    subset[name] = session;
    ids.add(session.thread_id);
  }
  for (const id of ids) copy('threads/' + id + '.json');
  copy('archive-markers.json');
  const sessionFile = path.join(root, 'sessions.json');
  fs.writeFileSync(sessionFile, JSON.stringify(subset));
  const secretFile = path.join(root, 'secret');
  fs.writeFileSync(secretFile, 'synthetic');
  const threads = () => Array.from(ids, id => read(path.join(root, 'threads', id + '.json')));
  const queue = () => threads().flatMap(t => Object.entries(t.queues || {}).flatMap(([owner, entries]) =>
    entries.map(entry => ({ owner, entry }))));
  const before = queue();
  const retained = before.filter(({ owner, entry }) => !(entry.source === 'initialize'
    && pending.some(([name, id]) => name === owner && entry.submit_id === id)));
  const counts = { live: live.length, receipts: pending.length, events: raw.length, retried: 0, retained: retained.length, compact: 0 };
  const seen = new Set();
  const listen = server => new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port));
  });
  // A normal dead-session sweep wakes special agents. Keep the simulated
  // stop notices, but never start a replacement or deliver to a CLI.
  require('../../viewer/app/project-lead').scheduleRecovery = () => {};
  require('../../viewer/app/project-follow-delivery').schedule = () => {};
  let lost, unexpected = false;
  let previousQueue;
  fs.writeFileSync(path.join(root, 'machines.json'), JSON.stringify({ hub: { host: '127.0.0.1', port: 7374 } }));
  for (let pass = 0; pass < 3; pass++) {
    stage = 'startup-' + pass;
    const hub = new Hub({ stateDir: root, codeVersion: 'fixture' });
    hub.closed = true;
    const relay = http.createServer(async (req, res) => {
      try {
        assert.equal(req.url, '/api/machine/events');
        let body = '';
        for await (const chunk of req) body += chunk;
        const payload = JSON.parse(body);
        assert.ok(pass < 2 && ids.has(payload.thread_id) && payload.delivery_id);
        const result = await sessions.event(hub, payload, new Date().toISOString(),
          { deliver: false, authenticateMachine: () => 'hub' });
        assert.ok(result.ok && !result.ignored);
        if (seen.has(payload.delivery_id)) {
          assert.equal(payload.delivery_id, lost);
          counts.retried++;
        }
        seen.add(payload.delivery_id);
        if (!lost) {
          lost = payload.delivery_id;
          return res.destroy(); // The hub committed, but the machine has no acknowledgment.
        }
        res.writeHead(202);
        res.end(JSON.stringify(result));
      } catch {
        unexpected = true;
        res.writeHead(503);
        res.end('{}');
      }
    });
    const machine = new MachineService({ stateDir: root, host: '127.0.0.1', port: 7374,
      hubUrl: await listen(relay), secretFile });
    // Keep the actual startup receipt, hook and journal paths. Exclude device
    // setup, unrelated checkout cleanup, provider checks and background polls.
    machine.liveTmux = () => new Set();
    machine.pane = () => null;
    machine.periodic = () => ({ unref() {} });
    machine.screens.startup = machine.win.startup = machine.sweepPlanningCheckouts = async () => {};
    machine.checkVersion = machine.sweepTmp = machine.sweepAgyTools = () => {};
    await machine.init();
    // Only this private, ephemeral listener is bound. The port in the copied
    // registry is for matching the synthetic hub endpoint during inventory.
    const reader = http.createServer((req, res) => machine.handle(req, res));
    const url = await listen(reader);
    hub.call = async (name, route, method = 'GET', body) => {
      // A late context update can request a terminal compaction. There is no
      // live pane. Refuse locally and never forward a machine mutation.
      if (method === 'POST' && /^\/v1\/sessions\/[^/]+\/compact$/.test(route)) {
        counts.compact++;
        throw Object.assign(Error('session is not ready for compaction'), { status: 409 });
      }
      const inspect = method === 'POST' && body?.action === 'inspect' && /^\/v1\/sessions\/wc-[\w.-]+\/restart$/.test(route);
      const lookup = method === 'GET' && (route === '/v1/sessions'
        || /^\/v1\/lead-input\/[^/]+(\/receipts\/[^/]+)?$/.test(route));
      if (!inspect && !lookup) {
        unexpected = true;
        throw Error('offline');
      }
      const response = await fetch(url + route, {
        method, redirect: 'error', headers: { 'x-wheelchair-machine-secret': 'synthetic', 'content-type': 'application/json' },
        ...(inspect && { body: JSON.stringify(body) }),
      });
      assert.ok(response.ok);
      return response.json();
    };
    stage = 'drain-' + pass;
    machine.startingUp = false;
    await machine.drainSpool('events');
    if (pass) {
      stage = 'reconcile-' + pass;
      for (const id of ids) {
        const thread = await hub.thread(id);
        if (thread.archived) continue;
        const deferred = thread._deferred_completions || [];
        assert.ok(deferred.filter(row => row.payload.delivery_id === lost).length <= 1);
        await sessions.reconcileLeadThread(hub, thread);
        assert.ok(!thread._deferred_completions?.length);
      }
      stage = 'roster-' + pass;
      await sessions.pollDead(hub);
      const after = threads().flatMap(t => t.sessions);
      stage = 'live-' + after.filter(s => s.live).length;
      assert.ok(live.every(name => after.some(s => s.name === name && s.live === false)));
      const original = queue().filter(({ entry }) => entry.source !== 'app' || retained.some(r => r.entry.id === entry.id));
      stage = 'retained-' + pass;
      assert.deepEqual(original, retained);
      if (previousQueue) assert.deepEqual(queue(), previousQueue);
      previousQueue = queue();
      stage = 'inventory-' + pass;
      const report = await inventory(root, [], true);
      assert.equal(report.inventoryBlocked, false);
    } else assert.ok(files(path.join(root, events)).length);
    stage = 'requests-' + pass;
    assert.ok(!unexpected && !fs.existsSync(path.join(root, 'spool/rejected/events')));
    reader.close();
    relay.close();
  }
  stage = 'verification';
  const saved = read(sessionFile);
  for (const [name, id] of pending) {
    const row = saved[name].lead_input.receipts[id];
    assert.equal(row.disposition, 'accepted');
    assert.equal(row.turn_state, 'ended');
  }
  assert.equal(counts.retried, 1);
  assert.equal(seen.size, raw.length);
  return Object.entries(counts).map(([key, value]) => key + '=' + value).join(' ');
}

if (process.argv[2] === '--inside') {
  rehearse().then(result => {
    fs.writeSync(1, 'drain ' + result + '\n');
    process.exit(0);
  }, () => {
    fs.writeSync(1, 'drain failed stage=' + stage + '\n');
    process.exit(1);
  });
} else if (process.argv[2] === '--snapshot') isolated();
else throw Error('Use --snapshot on the stopped Linux hub');
