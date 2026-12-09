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
    assert.deepEqual((await e.post('/v1/plan-files', { ...req, action: 'discover' })).body, { slug: 'example' });
    assert.deepEqual((await e.post('/v1/plan-files', { ...req, action: 'list', slug: 'example' })).body, { files: ['MAP.md', 'PLAN.md'], status: 'building' });
    assert.equal((await e.post('/v1/plan-files', { ...req, action: 'read', slug: 'example', file: 'MAP.md' })).body.content, big);
    assert.equal((await e.post('/v1/plan-files', { ...req, action: 'read', slug: 'example', file: 'COMPLETION.md' })).body.content, 'done');
    assert.equal((await e.post('/v1/plan-files', { ...req, action: 'read', slug: 'example', file: 'IDEA.md' })).status, 404);
    for (const bad of [{ thread_id: 'bad' }, { project: 'relative' }, { project: e.root }, { action: 'bad' }, { action: 'list', slug: '../bad' }, { action: 'read', slug: 'example', file: 'bad' }]) assert.equal((await e.post('/v1/plan-files', { ...req, action: 'discover', ...bad })).status, 400);
    assert.equal((await e.post('/v1/plan-files', { ...req, thread_id: '000000000000', action: 'list', slug: 'example' })).status, 404);
    assert.equal((await e.post('/v1/plan-files', { ...req, action: 'read', slug: 'missing', file: 'PLAN.md' })).status, 404);
  } finally { await e.close(); }
});
async function setup2(e, repo, name, content) {
  // A single commit on top of the approved revision, in its own thread branch.
  const base = git(repo, 'log', '-1', '--format=%H', '--grep=^approve$', 'wc/abcdef123456').toString().trim();
  const id = `${Math.abs([...name].reduce((n, c) => n * 31 + c.charCodeAt(0), 7)) % 1e11}`.padStart(12, '0');
  git(repo, 'checkout', '-q', '-b', `wc/${id}`, base);
  await write(path.join(repo, 'docs/plans/example/PLAN.md'), content); git(repo, 'add', '.'); git(repo, 'commit', '-q', '-m', name);
  const answer = (await e.post('/v1/plan-files', { thread_id: id, project: repo, default_branch: 'main', action: 'list', slug: 'example', revision: true, since: base, card: '0a1b2c3d-1111-2222-3333-444455556666' })).body.plan_accepted;
  git(repo, 'checkout', '-q', 'wc/abcdef123456');
  return answer;
}
test('plan files report the committed plan revision and whether it is still the approved one', async () => {
  const e = await setup(); try {
    const repo = path.join(e.root, 'repo'); await fs.mkdir(repo); git(repo, 'init', '-b', 'main'); git(repo, 'config', 'user.name', 'Test'); git(repo, 'config', 'user.email', 'test@example.com');
    await write(path.join(repo, 'README'), 'base'); git(repo, 'add', '.'); git(repo, 'commit', '-m', 'base'); git(repo, 'checkout', '-b', 'wc/abcdef123456');
    const file = path.join(repo, 'docs/plans/example/PLAN.md');
    const commit = async (message, content) => { if (content !== undefined) await write(file, content); else await write(path.join(repo, 'other.txt'), message); git(repo, 'add', '.'); git(repo, 'commit', '-m', message); return git(repo, 'rev-parse', 'HEAD').toString().trim(); };
    const approved = await commit('approve', '---\nstatus: approved\n---\n');
    const req = { thread_id: 'abcdef123456', project: repo, default_branch: 'main', action: 'list', slug: 'example', revision: true };
    const card = '0a1b2c3d-1111-2222-3333-444455556666';
    const ask = async (extra = {}) => (await e.post('/v1/plan-files', { ...req, ...extra })).body;
    // Without `revision`, the list answer is unchanged.
    assert.deepEqual(Object.keys((await e.post('/v1/plan-files', { ...req, revision: undefined })).body).sort(), ['files', 'status']);
    let answer = await ask({ since: approved, card });
    assert.deepEqual([answer.status, answer.plan_revision, answer.plan_accepted], ['approved', approved, true]);
    // A commit that leaves PLAN.md alone is not a new revision.
    const head = await commit('unrelated');
    answer = await ask({ since: approved, card });
    assert.deepEqual([answer.plan_head, answer.plan_revision, answer.plan_accepted], [head, approved, true]);
    // Canonical audit lines for this card, inside the Log and each in its own commit, keep the approval.
    const log = (...lines) => `---\nstatus: approved\n---\n\n## Log\n\n${lines.join('\n')}\n`;
    const cardId = `- Approval card: ${card}`, accepted = `- Build accepted: approval ${card}`;
    const first = await commit('card id', log(cardId));
    answer = await ask({ since: approved, card });
    assert.deepEqual([answer.plan_revision, answer.plan_accepted], [first, true]);
    const second = await commit('accepted', log(cardId, accepted));
    answer = await ask({ since: approved, card });
    assert.deepEqual([answer.plan_revision, answer.plan_accepted], [second, true]);
    assert.equal((await ask({ since: approved, card: '9f9f9f9f-0000-0000-0000-000000000000' })).plan_accepted, false);
    // A substantive edit, even when later reverted to the same net text, is a change of plan.
    await commit('corrected', log(cardId, accepted, '- A substantive requirement.'));
    assert.equal((await ask({ since: approved, card })).plan_accepted, false);
    await commit('reverted', log(cardId, accepted));
    assert.equal((await ask({ since: approved, card })).plan_accepted, false, 'a revert does not restore the approval');
    for (const [name, content] of [
      ['text before the audit word', log(`- Requirement changed. Build accepted: approval ${card}`)],
      ['outside the Log', `---\nstatus: approved\n---\n\n- Build accepted: approval ${card}\n\n## Log\n`],
      ['a status change', `---\nstatus: implementing\n---\n\n## Log\n\n${accepted}\n`],
    ]) {
      const e2 = await setup2(e, repo, name, content);
      assert.equal(e2, false, name);
    }
    for (const bad of [{ since: 'abc' }, { card: 'x' }, { revision: 'yes' }]) assert.equal((await e.post('/v1/plan-files', { ...req, ...bad })).status, 400, JSON.stringify(bad));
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
    const wt = path.join(e.root, 'work'); git(repo, 'worktree', 'add', '-b', 'wc/abcdef123456', wt);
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
    git(repo, 'update-ref', 'refs/remotes/origin/wc/abcdef123456', 'refs/heads/wc/abcdef123456'); git(wt, 'checkout', '--detach'); git(repo, 'branch', '-D', 'wc/abcdef123456');
    assert.equal((await post({ action: 'read-mockup', source: 'branch', file: 'artifacts/a.html' })).body.content, 'new');
    assert.equal((await post({ action: 'read', commit, file: 'PLAN.md' })).body.content, 'old plan');
    assert.equal((await post({ action: 'read', commit: 'bad', file: 'PLAN.md' })).status, 400);
  } finally { await e.close(); }
});
