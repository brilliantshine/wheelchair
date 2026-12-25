'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { MachineService } = require('../service');
const { makeTemp } = require('../../test-support/run-dir');
const header = { 'x-wheelchair-machine-secret': 'secret', 'content-type': 'application/json' };
async function setup() {
  const root = await makeTemp('plan-files-'); const state = path.join(root, 'state'); await fs.mkdir(state);
  const secret = path.join(root, 'secret'); await fs.writeFile(secret, 'secret');
  await fs.writeFile(path.join(state, 'machine.json'), JSON.stringify({ secret_file: secret, host: '127.0.0.1', port: 0 }));
  const service = new MachineService({ stateDir: state }); await service.listen();
  const base = `http://127.0.0.1:${service.server.address().port}`;
  const post = async (url, body) => { const r = await fetch(base + url, { method: 'POST', headers: header, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
  return { root, state, service, base, post, close: () => new Promise(resolve => service.server.close(resolve)) };
}
function git(repo, ...args) { return execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' }); }
async function write(file, content) { await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, content); }
test('plan files use committed refs and enforce input and size limits', async () => {
  const e = await setup(); try {
    const repo = path.join(e.root, 'repo'); await fs.mkdir(repo); git(repo, 'init', '-b', 'main'); git(repo, 'config', 'user.name', 'Test'); git(repo, 'config', 'user.email', 'test@example.com');
    await write(path.join(repo, 'README'), 'base'); git(repo, 'add', '.'); git(repo, 'commit', '-m', 'base'); git(repo, 'checkout', '-b', 'wc/abcdef123456');
    const dir = path.join(repo, 'docs/plans/example'); const big = 'x'.repeat(1536 * 1024); await write(path.join(dir, 'MAP.md'), big); await write(path.join(dir, 'IDEA.md'), 'x'.repeat(2 * 1024 * 1024 + 1)); await write(path.join(dir, 'PLAN.md'), 'status: building # comment\n'); await write(path.join(dir, 'COMPLETION.md'), 'done'); git(repo, 'add', '.'); git(repo, 'commit', '-m', 'plan');
    const req = { thread_id: 'abcdef123456', project: repo, default_branch: 'main' };
    assert.deepEqual((await e.post('/v1/plan-files', { ...req, action: 'discover' })).body, { slug: 'example', slugs: ['example'] });
    assert.deepEqual((await e.post('/v1/plan-files', { ...req, action: 'list', slug: 'example' })).body, { files: ['MAP.md', 'PLAN.md'], status: 'building' });
    assert.equal((await e.post('/v1/plan-files', { ...req, action: 'read', slug: 'example', file: 'MAP.md' })).body.content, big);
    assert.equal((await e.post('/v1/plan-files', { ...req, action: 'read', slug: 'example', file: 'COMPLETION.md' })).body.content, 'done');
    assert.equal((await e.post('/v1/plan-files', { ...req, action: 'read', slug: 'example', file: 'IDEA.md' })).status, 404);
    git(repo, 'branch', 'wc/readable/abcdef123456');
    const named = { ...req, branch: 'wc/readable/abcdef123456' };
    assert.deepEqual((await e.post('/v1/plan-files', { ...named, action: 'discover' })).body, { slug: 'example', slugs: ['example'] });
    assert.equal((await e.post('/v1/plan-files', { ...named, action: 'read', slug: 'example', file: 'PLAN.md' })).body.content, 'status: building # comment\n');
    for (const branch of ['wc/readable/000000000000', 'wc/Bad/abcdef123456', null, 3]) assert.equal((await e.post('/v1/plan-files', { ...named, branch, action: 'discover' })).status, 400);
    for (const bad of [{ thread_id: 'bad' }, { project: 'relative' }, { project: e.root }, { action: 'bad' }, { action: 'list', slug: '../bad' }, { action: 'read', slug: 'example', file: 'bad' }]) assert.equal((await e.post('/v1/plan-files', { ...req, action: 'discover', ...bad })).status, 400);
    assert.equal((await e.post('/v1/plan-files', { ...req, thread_id: '000000000000', action: 'list', slug: 'example' })).status, 404);
    assert.equal((await e.post('/v1/plan-files', { ...req, action: 'read', slug: 'missing', file: 'PLAN.md' })).status, 404);
  } finally { await e.close(); }
});
test('discover names every plan directory the branch added', async () => {
  const e = await setup(); try {
    const repo = path.join(e.root, 'repo'); await fs.mkdir(repo); git(repo, 'init', '-b', 'main'); git(repo, 'config', 'user.name', 'Test'); git(repo, 'config', 'user.email', 'test@example.com');
    const add = async name => { await write(path.join(repo, 'docs/plans', name, 'PLAN.md'), 'status: approved\n'); git(repo, 'add', '.'); git(repo, 'commit', '-m', name); };
    await add('merged'); git(repo, 'checkout', '-b', 'wc/abcdef123456');
    const discover = async () => (await e.post('/v1/plan-files', { thread_id: 'abcdef123456', project: repo, default_branch: 'main', action: 'discover' })).body;
    assert.deepEqual(await discover(), { slug: null, slugs: [] });
    await add('first'); await add('second');
    assert.deepEqual(await discover(), { slug: null, slugs: ['first', 'second'] });
  } finally { await e.close(); }
});
test('plan files report the committed plan revision, which any PLAN.md change moves', async () => {
  const e = await setup(); try {
    const repo = path.join(e.root, 'repo'); await fs.mkdir(repo); git(repo, 'init', '-b', 'main'); git(repo, 'config', 'user.name', 'Test'); git(repo, 'config', 'user.email', 'test@example.com');
    await write(path.join(repo, 'README'), 'base'); git(repo, 'add', '.'); git(repo, 'commit', '-m', 'base'); git(repo, 'checkout', '-b', 'wc/abcdef123456');
    const file = path.join(repo, 'docs/plans/example/PLAN.md');
    const commit = async (message, content, other) => { if (content !== undefined) await write(file, content); if (other) await write(path.join(repo, other), message); git(repo, 'add', '.'); git(repo, 'commit', '-m', message); return git(repo, 'rev-parse', 'HEAD').toString().trim(); };
    const approved = await commit('approve', '---\nstatus: approved\n---\n');
    const req = { thread_id: 'abcdef123456', project: repo, default_branch: 'main', action: 'list', slug: 'example', revision: true };
    const ask = async () => (await e.post('/v1/plan-files', req)).body;
    // Without `revision`, the list answer is unchanged.
    assert.deepEqual(Object.keys((await e.post('/v1/plan-files', { ...req, revision: undefined })).body).sort(), ['files', 'status']);
    let answer = await ask();
    assert.deepEqual([answer.status, answer.plan_revision], ['approved', approved]);
    // Commits that leave PLAN.md alone, including an IDEA.md audit record, are not a new revision.
    const head = await commit('unrelated', undefined, 'IDEA.md');
    answer = await ask();
    assert.deepEqual([answer.plan_head, answer.plan_revision], [head, approved]);
    // Any PLAN.md change is a new revision, and restoring the old text is another one.
    const changed = await commit('log line', '---\nstatus: approved\n---\n\n## Log\n\n- Build accepted: approval x\n');
    assert.equal((await ask()).plan_revision, changed);
    const restored = await commit('restore', '---\nstatus: approved\n---\n');
    assert.deepEqual([(await ask()).plan_revision === approved, (await ask()).plan_revision], [false, restored]);
    for (const bad of [{ revision: 'yes' }]) assert.equal((await e.post('/v1/plan-files', { ...req, ...bad })).status, 400, JSON.stringify(bad));
  } finally { await e.close(); }
});
test('archive keeps selected regular uploads, retries and reserves numbers', async () => {
  const e = await setup(); try {
    const id = 'thread'; const dir = path.join(e.state, 'uploads', id); await write(path.join(dir, '4-keep.txt'), 'kept'); await write(path.join(dir, '5-drop.txt'), 'drop'); await write(path.join(dir, 'bad'), 'bad'); await fs.symlink(path.join(dir, '4-keep.txt'), path.join(dir, '6-link.txt'));
    const keep = ['4-keep.txt', '6-link.txt', 'bad']; const a = await e.post('/v1/archive', { thread_id: id, keep }); assert.equal(a.body.uploads_removed, true); assert.deepEqual(a.body.kept_uploads, ['4-keep.txt']); await assert.rejects(fs.access(dir));
    assert.deepEqual((await e.post('/v1/archive', { thread_id: id, keep })).body.kept_uploads, ['4-keep.txt']);
    const response = await fetch(`${e.base}/v1/uploads/${id}/4-keep.txt`, { headers: header }); assert.equal(await response.text(), 'kept');
    const reservation = await e.service.reserveUpload(id, 'new.txt'); assert.equal(path.basename(reservation.target), '5-new.txt'); await reservation.file.close();
    await write(path.join(e.state, 'uploads', 'failure', '1-file'), 'x'); await write(path.join(e.state, 'kept', 'failure'), 'obstacle');
    const failed = await e.post('/v1/archive', { thread_id: 'failure', keep: ['1-file'] }); assert.equal(failed.body.uploads_removed, false); assert.ok(failed.body.uploads_error); await fs.access(path.join(e.state, 'uploads', 'failure', '1-file'));
  } finally { await e.close(); }
});
test('mockup checks and reads enforce worktree, commit and branch boundaries', async () => {
  const e = await setup(); try {
    const repo = path.join(e.root, 'repo'); await fs.mkdir(repo); git(repo, 'init', '-b', 'main'); git(repo, 'config', 'user.name', 'Test'); git(repo, 'config', 'user.email', 'test@example.com');
    await write(path.join(repo, 'README'), 'base'); git(repo, 'add', '.'); git(repo, 'commit', '-m', 'base');
    const wt = path.join(e.state, 'worktrees', 'repo', 'wc', 'abcdef123456'); await fs.mkdir(path.dirname(wt), { recursive: true }); git(repo, 'worktree', 'add', '-b', 'wc/abcdef123456', wt);
    const dir = path.join(wt, 'docs/plans/example'); await write(path.join(dir, 'artifacts/a.html'), 'old'); await write(path.join(dir, 'PLAN.md'), 'old plan'); await fs.symlink('/etc/passwd', path.join(dir, 'artifacts/link.html')); git(wt, 'add', '.'); git(wt, 'commit', '-m', 'old'); const commit = git(wt, 'rev-parse', 'HEAD').toString().trim();
    await write(path.join(dir, 'artifacts/a.html'), 'new'); await write(path.join(dir, 'PLAN.md'), 'new plan'); git(wt, 'add', '.'); git(wt, 'commit', '-m', 'new');
    await write(path.join(dir, 'artifacts/big.html'), 'x'.repeat(2 * 1024 * 1024 + 1)); await write(path.join(dir, 'artifacts/sub/nested.html'), 'x'); await fs.mkdir(path.join(dir, 'artifacts/directory.html'));
    const req = { thread_id: 'abcdef123456', project: repo, slug: 'example' }; const post = body => e.post('/v1/plan-files', { ...req, ...body });
    assert.deepEqual((await post({ action: 'check-mockups', worktree: wt, files: ['artifacts/a.html'] })).body, { ok: true });
    for (const name of ['artifacts/link.html', 'artifacts/sub/nested.html', 'artifacts/../a.html', 'artifacts/a.txt', 'artifacts/directory.html', 'artifacts/big.html']) assert.equal((await post({ action: 'check-mockups', worktree: wt, files: ['artifacts/a.html', name] })).status, 400, name);
    assert.equal((await post({ action: 'check-mockups', worktree: repo, files: ['artifacts/a.html'] })).status, 400);
    assert.equal((await post({ action: 'check-mockups', commit, files: ['artifacts/a.html'] })).status, 200);
    for (const name of ['artifacts/link.html', 'artifacts/missing.html']) assert.equal((await post({ action: 'check-mockups', commit, files: [name] })).status, 400);
    assert.equal((await post({ action: 'read-mockup', source: 'worktree', worktree: wt, file: 'artifacts/a.html' })).body.content, 'new');
    assert.equal((await post({ action: 'read-mockup', source: 'worktree', worktree: wt, file: 'other/a.html' })).status, 400);
    assert.equal((await post({ action: 'read-mockup', source: 'commit', commit, file: 'artifacts/a.html' })).body.content, 'old');
    assert.equal((await post({ action: 'read-mockup', source: 'branch', file: 'artifacts/a.html' })).body.content, 'new');
    git(wt, 'branch', '-m', 'wc/readable/abcdef123456');
    const exact = { action: 'read-worktree-plan', worktree: wt, file: 'PLAN.md', branch: 'wc/readable/abcdef123456' };
    assert.equal((await post(exact)).body.content, 'new plan');
    assert.deepEqual((await post({ ...exact, branch: 'wc/abcdef123456' })).body, { unsafe: true });
    git(wt, 'branch', '-m', 'wc/abcdef123456');
    git(repo, 'update-ref', 'refs/remotes/origin/wc/abcdef123456', 'refs/heads/wc/abcdef123456'); git(wt, 'checkout', '--detach'); git(repo, 'branch', '-D', 'wc/abcdef123456');
    assert.equal((await post({ action: 'read-mockup', source: 'branch', file: 'artifacts/a.html' })).body.content, 'new');
    assert.equal((await post({ action: 'read', commit, file: 'PLAN.md' })).body.content, 'old plan');
    assert.equal((await post({ action: 'read', commit: 'bad', file: 'PLAN.md' })).status, 400);
  } finally { await e.close(); }
});
