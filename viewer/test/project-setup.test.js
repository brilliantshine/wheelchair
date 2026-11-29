'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { api, close, setup, thread } = require('./helpers/app.js');

async function withContext(work) { const c = await setup(); try { await work(c); } finally { await close(c); } }
const post = (c, route, body) => api(c, route, { method: 'POST', body });
const folder = c => api(c, '/settings/preferences', { method: 'PUT', body: { default_project_folder: '/code' } });

test('browse validates machine and configured root, then forwards query', async () => withContext(async c => {
  assert.equal((await api(c, '/projects/browse')).status, 400);
  assert.equal((await api(c, '/projects/browse?machine=unknown')).status, 404);
  await folder(c);
  c.machine.projectSetupReplies.browse = (_body, url) => ({ root: url.searchParams.get('root'), path: url.searchParams.get('path') });
  const result = await api(c, '/projects/browse?path=%2Fcode%2Fx');
  assert.deepEqual(result.body, { root: '/code', path: '/code/x' });
}));

test('setup whitelists fields, saves out of root and routes duplicates', async () => withContext(async c => {
  await folder(c);
  await post(c, '/settings/saved-dirs', { name: 'repo', path: '/old' });
  c.machine.projectSetupReplies.init = input => { assert.deepEqual(input, { path: '/new', visibility: 'private', default_folder: '/code', known_paths: ['/old'], disconnected_paths: [] }); return { duplicate: false, project: { name: 'repo', path: '/new' } }; };
  assert.equal((await post(c, '/projects/init', { path: '/new', visibility: 'private', default_folder: '/evil', known_paths: ['/evil'], disconnected_paths: ['/evil'] })).status, 201);
  assert.equal((await api(c, '/new-thread')).body.saved[1].name, 'repo-2');
  c.machine.projectSetupReplies.clone = { duplicate: true, reason: 'origin', project: { name: 'repo', path: '/old' } };
  assert.equal((await post(c, '/projects/clone', { url: 'x', folder: 'y' })).status, 200);
}));

test('saved dirs returns duplicate and old machine fallback', async () => withContext(async c => {
  assert.equal((await post(c, '/settings/saved-dirs', { name: 'a', path: '/a' })).body.duplicate, false);
  c.machine.projectSetupReplies['check-duplicate'] = { duplicate: true, reason: 'origin', project: { name: 'a', path: '/a' } };
  const duplicate = await post(c, '/settings/saved-dirs', { name: 'b', path: '/b' });
  assert.equal(duplicate.status, 200); assert.equal(duplicate.body.saved.length, 1);
  c.machine.projectSetupReplies['check-duplicate'] = { status: 404, body: { error: 'not found' } };
  assert.equal((await post(c, '/settings/saved-dirs', { name: 'b', path: '/b' })).status, 201);
}));

test('saved dirs routes a second checkout under an existing name to the saved project', async () => withContext(async c => {
  const first = await post(c, '/settings/saved-dirs', { name: 'widget', path: '/first' });
  assert.equal(first.status, 201);
  const project = { name: 'widget', path: '/first' };
  c.machine.projectSetupReplies['check-duplicate'] = { duplicate: true, reason: 'origin', project };
  const second = await post(c, '/settings/saved-dirs', { name: 'widget', path: '/second' });
  assert.equal(second.status, 200);
  assert.deepEqual(second.body, { duplicate: true, reason: 'origin', project, saved: first.body.saved });
  assert.deepEqual((await api(c, '/new-thread')).body.saved, first.body.saved);
}));

test('setup serializes same machine and respects concurrent disconnect', async () => withContext(async c => {
  let release, entered;
  const gate = new Promise(resolve => { release = resolve; });
  const started = new Promise(resolve => { entered = resolve; });
  c.machine.projectSetupReplies.clone = async input => {
    assert.equal(input.url, 'url'); assert.equal(input.folder, 'dir');
    assert.deepEqual(input.known_paths, []); assert.deepEqual(input.disconnected_paths, []);
    entered(); await gate;
    return { duplicate: true, project: { name: 'a', path: '/a' } };
  };
  const first = post(c, '/projects/clone', { url: 'url', folder: 'dir', known_paths: ['/evil'], default_folder: '/evil', disconnected_paths: ['/evil'] });
  await started;
  assert.equal((await post(c, '/projects/init', { path: '/b' })).status, 409);
  await post(c, '/projects/remove', { path: '/a' });
  release();
  assert.equal((await first).status, 409);
}));

test('exact reconnect bypasses duplicate lookup and concurrent disconnect falls through', async () => withContext(async c => {
  await post(c, '/projects/remove', { path: '/a' });
  c.machine.projectSetupReplies['check-duplicate'] = () => { throw new Error('must bypass duplicate lookup'); };
  const reconnect = await post(c, '/settings/saved-dirs', { name: 'a', path: '/a' });
  assert.equal(reconnect.status, 201); assert.equal(reconnect.body.duplicate, false);
  c.machine.projectSetupReplies['check-duplicate'] = async input => {
    assert.deepEqual(input.saved_paths, ['/a']);
    await post(c, '/projects/remove', { path: '/a' });
    return { duplicate: true, reason: 'origin', project: { name: 'a', path: '/a' } };
  };
  const saved = await post(c, '/settings/saved-dirs', { name: 'b', path: '/b' });
  assert.equal(saved.status, 201); assert.equal(saved.body.duplicate, false);
}));

test('hub hostname maps to picker hub', async () => withContext(async c => {
  const fs = require('node:fs/promises'), path = require('node:path');
  await fs.writeFile(path.join(c.state, 'machine.json'), JSON.stringify({ host: '127.0.0.1', port: c.machine.port }));
  await fs.writeFile(path.join(c.state, 'machines.json'), JSON.stringify({ hearth: { name: 'hearth', address: '127.0.0.1', port: c.machine.port, secret: c.machine.secret } }));
  c.machine.projectSetupReplies.init = { duplicate: false, project: { name: 'a', path: '/a' } };
  assert.equal((await post(c, '/projects/init', { machine: 'hearth', path: '/a' })).status, 201);
  assert.equal((await api(c, '/new-thread')).body.saved[0].machine, 'hub');
}));

test('pinning a previous-only project passes saved paths separately', async () => withContext(async c => {
  await thread(c, { project: '/previous', machine: 'hub' });
  c.machine.projectSetupReplies['check-duplicate'] = input => {
    assert.deepEqual(input.known_paths, ['/previous']);
    assert.deepEqual(input.saved_paths, []);
    return { duplicate: false };
  };
  assert.equal((await post(c, '/settings/saved-dirs', { name: 'friendly', path: '/previous' })).status, 201);
}));
