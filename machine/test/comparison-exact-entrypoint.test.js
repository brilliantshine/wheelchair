'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');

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
