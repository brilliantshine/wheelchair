'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');
const { closeHttpServer } = require('../../test-support/http-teardown');
const { registerCapture } = require('../lib/upload-scope');

test('authenticated exact mockup reads distinguish absence, unsafe sources and retryable failures', async () => {
  const root = await makeTemp('comparison-exact-');
  const state = path.join(root, 'state'), repo = path.join(root, 'repo');
  await fs.mkdir(state); await fs.mkdir(repo);
  const secret = path.join(root, 'secret'); await fs.writeFile(secret, 'secret');
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: 0 }));
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' }).toString().trim();
  git('init', '-b', 'wc/abcdef123456'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.com');
  const dir = path.join(repo, 'docs/plans/example/artifacts'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'ok.html'), 'ok'); await fs.symlink('ok.html', path.join(dir, 'link.html'));
  await fs.writeFile(path.join(dir, 'invalid.html'), Buffer.from([0xff]));
  git('add', '.'); git('commit', '-m', 'fixture'); const commit = git('rev-parse', 'HEAD');
  const service = new MachineService({ stateDir: state }); await service.listen();
  try {
    const url = `http://127.0.0.1:${service.server.address().port}/v1/plan-files`;
    const read = async (file, extra = {}) => { const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'secret' }, body: JSON.stringify({ thread_id: 'abcdef123456', project: repo, slug: 'example', action: 'read-mockup', source: 'commit', commit, exact: true, file, ...extra }) }); return [r.status, await r.json()]; };
    assert.deepEqual(await read('artifacts/ok.html'), [200, { content: 'ok' }]);
    assert.deepEqual(await read('artifacts/missing.html'), [200, { absent: true }]);
    assert.deepEqual(await read('artifacts/link.html'), [200, { unsafe: true }]);
    assert.equal((await read('artifacts/invalid.html'))[0], 503);
    assert.equal((await read('artifacts/missing.html', { exact: undefined }))[0], 404);
    assert.deepEqual(await read('artifacts/missing.html', { source: 'worktree', worktree: repo }), [200, { absent: true }]);
    assert.deepEqual(await read('artifacts/link.html', { source: 'worktree', worktree: repo }), [200, { unsafe: true }]);
  } finally { await new Promise(resolve => service.server.close(resolve)); }
});

test('C1 Confirm Archive keeps unjournaled upload and screen sources across machine restart', async t => {
  const root = await makeTemp('comparison-archive-recovery-');
  const stateDir = path.join(root, 'state');
  const secret = path.join(root, 'secret');
  await fs.mkdir(stateDir);
  await fs.writeFile(secret, 'fixture-secret');
  await fs.writeFile(path.join(stateDir, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: 0 }));
  const threadId = 'a1234567890b';
  const starter = { name: `wc-${threadId}-sub-lead`, role: 'sub-lead', thread_id: threadId,
    session_instance: 'starter-instance', status: 'stopped', stopped_at: new Date().toISOString(), cli: 'claude' };
  const build = { mode: 'comparison', run_id: 'run', approval_id: 'approval' };
  starter.comparison_build = build;
  const revision = 'a'.repeat(40);
  const verifier = { name: `wc-${threadId}-verifier`, role: 'verifier', thread_id: threadId, cli: 'claude',
    session_instance: 'verifier-instance', comparison_instance: 'verifier-pane', started_by: starter.name,
    started_by_instance: starter.session_instance, attempt_id: 'verifier-attempt', comparison_build: build,
    comparison_report: { round_id: 'original-round', slot: 1, slot_count: 1, pass: 1, revision },
    comparison_launch: 'started', status: 'stopped', stopped_at: starter.stopped_at };
  const binding = { role: 'verifier', run_id: 'run', approval_id: 'approval', reporter: verifier.name,
    attempt_id: verifier.attempt_id, started_by: starter.name, round_id: 'original-round', slot: 1, pass: 1, revision };
  let service;
  const start = async () => {
    service = new MachineService({ stateDir });
    service.liveTmux = () => new Set();
    service.screens.startup = async () => {};
    service.screens.killThread = () => {};
    service.screens.stopArchivedThread = async () => {};
    await service.listen();
  };
  const stop = async () => {
    if (service?.server?.listening) await closeHttpServer(service.server);
  };
  t.after(stop);
  await start();
  service.sessions[starter.name] = starter;
  service.sessions[verifier.name] = verifier;
  await service.persistSessions();
  const upload = path.join(stateDir, 'uploads', threadId, 'upload.png');
  const screen = path.join(stateDir, 'screens', threadId, verifier.name, 'screen.png');
  for (const file of [upload, screen]) {
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, path.basename(file));
    registerCapture(stateDir, verifier, file);
  }
  const original = screen + '.tmp';
  await fs.rename(screen, original);
  await fs.symlink(original, screen);
  const post = async (endpoint, body) => {
    const response = await fetch(`http://127.0.0.1:${service.server.address().port}${endpoint}`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-wheelchair-machine-secret': 'fixture-secret' },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const custody = () => post('/v1/comparisons/recovery', { thread_id: threadId, action: 'preserve', binding });
  const confirm = step => post('/v1/archive-confirmed', { thread_id: threadId, operation_id: 'operation', incarnation: 'incarnation', step });
  const held = await custody();
  assert.equal(held.status, 200, JSON.stringify(held.body));
  assert.equal(held.body.state, 'pending');
  assert.equal((await service.comparison.journal.status()).reports.length, 0);
  const archiveStop = await confirm('stop');
  assert.equal(archiveStop.body.stopped, true, JSON.stringify(archiveStop.body));
  const archivePending = await confirm('preserve');
  assert.equal(archivePending.status, 202, JSON.stringify(archivePending.body));
  assert.ok(archivePending.body.pending.some(item => item.code === 'verifier_recovery_custody'));

  await stop();
  await start();
  const resumed = await confirm('preserve');
  assert.equal(resumed.status, 202, JSON.stringify(resumed.body));
  assert.ok(resumed.body.pending.some(item => item.code === 'verifier_recovery_custody'));
  assert.equal(await fs.readFile(upload, 'utf8'), 'upload.png');
  assert.equal(await fs.readFile(screen, 'utf8'), 'screen.png');
  await fs.unlink(screen);
  await fs.rename(original, screen);
  const preserved = await custody();
  assert.equal(preserved.status, 200, JSON.stringify(preserved.body));
  assert.equal(preserved.body.state, 'preserved');
  const complete = await confirm('preserve');
  assert.equal(complete.body.complete, true, JSON.stringify(complete.body));
  await assert.rejects(fs.stat(upload), { code: 'ENOENT' });
  await assert.rejects(fs.stat(screen), { code: 'ENOENT' });
  const custodyRoot = path.join(stateDir, 'verifier-recovery-custody');
  const threadDir = path.join(custodyRoot, (await fs.readdir(custodyRoot))[0]);
  const manifest = JSON.parse(await fs.readFile(path.join(threadDir, (await fs.readdir(threadDir)).find(name => name.endsWith('.json'))), 'utf8'));
  assert.deepEqual((await Promise.all(manifest.sources.map(source => fs.readFile(source.copy, 'utf8')))).sort(), ['screen.png', 'upload.png']);
});
