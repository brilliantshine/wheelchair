'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { makeTemp } = require('../../test-support/run-dir');
const routes = require('../app/routes');
const execFileAsync = promisify(execFile);
const card = { id: 'member', kind: 'artifact', plan: 'p', artifact: 'screen', format: 'mockup', title: 'Screen', width: 390, height: 844 };
async function fixture() {
  const root = await makeTemp('mockup-access-');
  const dir = path.join(root, 'docs/plans/p/artifacts'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'screen.html'), '<p>worktree</p>');
  const thread = { id: '123456789abc', machine: 'hub', project: root, worktree: root, cards: [{ ...card }] };
  const calls = [];
  const hub = { threadSnapshot: async id => { if (id !== thread.id) throw Object.assign(Error('not found'), { status: 404 }); return thread; }, thread: async id => { if (id !== thread.id) throw Object.assign(Error('not found'), { status: 404 }); return thread; }, state: { machines: async () => ({}), resolveMachine: async (_, name) => name }, client: { call: async (...args) => { calls.push(args); return { content: '<p>remote</p>' }; } } };
  const get = async (id = 'member', action = 'html', query = '') => {
    const response = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = String(body); } };
    await routes.handle(hub, { method: 'GET' }, response, new URL(`http://localhost/wheelchair/api/threads/${thread.id}/mockups/${id}/${action}${query}`), false);
    return response;
  };
  return { root, dir, thread, hub, calls, get };
}
async function gitFixture() {
  const f = await fixture();
  for (const args of [['init', '-q'], ['config', 'user.email', 'test@example.com'], ['config', 'user.name', 'Test']]) await execFileAsync('git', ['-C', f.root, ...args]);
  f.thread.worktree = null; f.thread.slug = 'p';
  return f;
}
async function commitFile(f, file, content) {
  const full = path.join(f.root, 'docs/plans/p', file);
  await fs.mkdir(path.dirname(full), { recursive: true }); await fs.writeFile(full, content);
  await execFileAsync('git', ['-C', f.root, 'add', '--', `docs/plans/p/${file}`]);
  await execFileAsync('git', ['-C', f.root, 'commit', '-qm', `add ${file}`]);
  return (await execFileAsync('git', ['-C', f.root, 'rev-parse', 'HEAD'])).stdout.trim();
}
const missing = p => assert.rejects(p, e => e.status === 404 && e.message === 'archived diagram not found');
test('1 local HTML and inert download', async () => { const f = await fixture(); const html = await f.get(); assert.equal(html.body, '<p>worktree</p>'); assert.match(html.headers['content-security-policy'], /sandbox/); assert.equal(html.headers['x-content-type-options'], 'nosniff'); const d = await f.get('member', 'download'); assert.match(d.headers['content-disposition'], /attachment; filename="screen.html"/); assert.match(d.body, /worktree/); });
test('2 only this thread mockup cards are accessible', async () => { const f = await fixture(); f.thread.cards.push({ ...card, id: 'other-kind', format: 'html' }); await missing(f.get('other-thread-card')); await missing(f.get('other-kind')); await missing(f.get('unknown')); });
test('3 escaping symlink is unavailable', async () => { const f = await fixture(); const outside = path.join(f.root, 'outside.html'); await fs.writeFile(outside, 'secret'); await fs.unlink(path.join(f.dir, 'screen.html')); await fs.symlink(outside, path.join(f.dir, 'screen.html')); await missing(f.get()); });
test('4 remote worktree uses machine metadata', async () => { const f = await fixture(); f.thread.machine = 'remote'; f.thread.worktree = '/not/on/hub'; const r = await f.get('member', 'html', '?path=/evil&ref=bad'); assert.equal(r.body, '<p>remote</p>'); assert.equal(f.calls[0][1], '/v1/plan-files'); assert.deepEqual(f.calls[0][3], { thread_id: f.thread.id, project: f.root, default_branch: 'main', action: 'read-mockup', slug: 'p', file: 'artifacts/screen.html', source: 'worktree', worktree: '/not/on/hub' }); });
test('5 machine refusal becomes unavailable', async () => { const f = await fixture(); f.thread.machine = 'remote'; f.hub.client.call = async () => { throw Object.assign(Error('invalid file'), { status: 400 }); }; await missing(f.get()); });
test('6 imported checkout reads its exact commit', async () => { const f = await fixture(); f.thread.machine = 'remote'; f.thread.worktree = null; f.thread.checkout_sha = 'a'.repeat(40); f.hub.client.call = async (...args) => { f.calls.push(args); return { content: args[3].commit === f.thread.checkout_sha ? 'claimed commit' : 'different branch tip' }; }; assert.equal((await f.get()).body, 'claimed commit'); assert.equal(f.calls[0][3].source, 'commit'); assert.equal(f.calls[0][3].commit, f.thread.checkout_sha); });
test('7 archive reads branch', async () => { const f = await fixture(); f.thread.archived = true; f.thread.machine = 'remote'; assert.equal((await f.get()).body, '<p>remote</p>'); assert.equal(f.calls[0][3].source, 'branch'); });
test('8 legacy and other-plan cards use their own paths', async () => { const f = await fixture(); const graphDir = path.join(f.root, 'docs/plans/other/graphs'); await fs.mkdir(graphDir, { recursive: true }); await fs.writeFile(path.join(graphDir, 'old.html'), 'legacy'); f.thread.cards.push({ ...card, id: 'legacy', kind: 'diagram', plan: 'other', graph: 'old' }); assert.equal((await f.get('legacy')).body, 'legacy'); const otherDir = path.join(f.root, 'docs/plans/other/artifacts'); await fs.mkdir(otherDir, { recursive: true }); await fs.writeFile(path.join(otherDir, 'screen.html'), 'other plan'); f.thread.cards.push({ ...card, id: 'standalone', plan: 'other' }); assert.equal((await f.get('standalone')).body, 'other plan'); });
test('9 missing file has unavailable response', async () => { const f = await fixture(); await fs.unlink(path.join(f.dir, 'screen.html')); await missing(f.get()); });
test('10 archived local normalized artifact matches legacy HTML route', async () => {
  const f = await gitFixture(); const branch = 'archive/mockup';
  await commitFile(f, 'artifacts/page.html', '<p>archived</p>'); await execFileAsync('git', ['-C', f.root, 'branch', branch]);
  f.thread.archived = true; f.thread.branch = branch; f.thread.cards = [{ ...card, id: 'legacy-page', artifact: 'page', format: 'mockup', kind: 'artifact' }];
  assert.equal((await f.get('legacy-page')).body, '<p>archived</p>');
  const old = { writeHead(status) { this.status = status; }, end(body) { this.body = String(body); } };
  await routes.handle(f.hub, { method: 'GET' }, old, new URL(`http://localhost/wheelchair/api/threads/${f.thread.id}/artifact-html?file=page.html&dir=artifacts`), false);
  assert.equal(old.status, 200); assert.equal(old.body, '<p>archived</p>');
});
test('11 archived local diagram reads its graphs path', async () => {
  const f = await gitFixture(); const branch = 'archive/diagram';
  await commitFile(f, 'graphs/old.html', '<p>diagram</p>'); await execFileAsync('git', ['-C', f.root, 'branch', branch]);
  f.thread.archived = true; f.thread.branch = branch; f.thread.cards = [{ ...card, id: 'legacy-diagram', kind: 'diagram', graph: 'old', plan: 'p' }];
  assert.equal((await f.get('legacy-diagram')).body, '<p>diagram</p>');
});
test('12 archived local symlink blob is unavailable', async () => {
  const f = await gitFixture(); const branch = 'archive/symlink';
  const file = path.join(f.root, 'docs/plans/p/artifacts/screen.html'); await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.unlink(file);
  await fs.symlink(path.join(f.root, 'target.html'), file);
  await execFileAsync('git', ['-C', f.root, 'add', '--', 'docs/plans/p/artifacts/screen.html']);
  await execFileAsync('git', ['-C', f.root, 'commit', '-qm', 'symlink']); await execFileAsync('git', ['-C', f.root, 'branch', branch]);
  f.thread.archived = true; f.thread.branch = branch; await missing(f.get());
});
test('13 imported local thread reads checkout SHA instead of branch tip', async () => {
  const f = await gitFixture(); f.thread.checkout_sha = await commitFile(f, 'artifacts/screen.html', '<p>claimed</p>');
  await commitFile(f, 'artifacts/screen.html', '<p>branch tip</p>');
  assert.equal((await f.get()).body, '<p>claimed</p>');
});
