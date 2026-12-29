'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { makeTemp } = require('../../test-support/run-dir');
const { setup, close, thread: createThread } = require('./helpers/app.js');
const { fetchTextWithTimeout } = require('../../test-support/http-teardown.js');
const { publicRecord } = require('../app/chat-comparisons');
const media = require('../app/comparison-media');
const routes = require('../app/routes');

const git = promisify(execFile);
const dimensions = { width: 390, height: 844 };
const at = '2026-01-01T00:00:00.000Z';
const file = '0-wc-comparison-opaque.png';
const image = { id: 'image', kind: 'image', file, session: 'sub', title: 'Screen', _comparison_group: 'group',
  at, created_at: at, answered: false, system: false };
const receipt = { machine: 'hub', local_run_id: 'run', checkpoint_id: 'checkpoint', result_id: 'result', digest: 'a'.repeat(64),
  receipt: { id: 'receipt', group_id: 'group', entries: [{ id: 'entry', screenshot_card_id: 'image', built_status: 'available', mockup_status: 'available' }] } };

test('comparison privacy projection preserves public aliases and own fields', () => {
  const stored = JSON.parse('{"name":"lead","comparison_build":{},"__proto__":{"label":"public","comparison_instance":"private"}}');
  const publicGraph = publicRecord({ session: stored, succession: [{ session: stored }] });
  assert.equal(publicGraph.session, publicGraph.succession[0].session);
  assert.notEqual(publicGraph.session, stored);
  assert.equal(Object.getPrototypeOf(publicGraph.session), Object.prototype);
  assert.equal(Object.hasOwn(publicGraph.session, '__proto__'), true);
  assert.deepEqual(publicGraph.session.__proto__, { label: 'public' });
  assert.equal(Object.hasOwn(publicGraph.session, 'comparison_build'), false);
});

function group(mockup) {
  return { id: 'group', shared_at: at, seq: 1, order: 0, byline: 'Build · T2',
    entries: [{ id: 'entry', name: 'Screen', built: { card: 'image', availability: 'available' }, ...(mockup ? { mockup } : {}) }] };
}

async function fixture() {
  const root = await makeTemp('comparison-media-');
  const dir = path.join(root, 'docs/plans/plan/artifacts');
  await fs.mkdir(dir, { recursive: true });
  const source = path.join(dir, 'screen.html');
  await fs.writeFile(source, '<p>first</p>');
  const card = { id: 'member', kind: 'artifact', format: 'mockup', plan: 'plan', artifact: 'screen', ...dimensions };
  const thread = { id: 'thread', local_run_id: 'run', machine: 'hub', project: root, worktree: root, slug: 'plan', cards: [card], comparison_receipts: [receipt] };
  const read = async id => {
    if (id !== thread.id) throw Object.assign(Error('no thread'), { status: 404 });
    return structuredClone(thread);
  };
  let locked = false;
  const hub = { thread: read, threadSnapshot: read, save: async value => {
    assert.equal(locked, true);
    Object.assign(thread, value);
  }, withThread: async (id, operation) => {
    assert.equal(id, thread.id);
    assert.equal(locked, false);
    locked = true;
    try { return await operation(); } finally { locked = false; }
  }, state: { machines: async () => ({}), resolveMachine: async (_, name) => name },
  client: { stream: async () => { throw Error('unpublished upload reached the machine'); } } };
  const get = async (suffix = 'comparison/group/entry/mockup', id = thread.id, headers = {}) => {
    const response = { writeHead(status, headers) { this.status = status; this.headers = headers; }, end(body) { this.body = body; } };
    await routes.handle(hub, { method: 'GET', headers }, response, new URL(`http://localhost/wheelchair/api/threads/${id}/${suffix}`), false);
    return response;
  };
  return { root, dir, source, card, thread, hub, get, locked: () => locked };
}

const isStatus = status => error => error.status === status;

test('the stored exact member survives gallery and slug changes but rejects new bytes at the same path', async () => {
  const f = await fixture();
  const mockup = await media.prepare(f.hub, f.thread, { id: 'member', ...dimensions });
  assert.equal(mockup.file, 'docs/plans/plan/artifacts/screen.html');
  assert.match(mockup.privateBinding.digest, /^[a-f0-9]{64}$/);
  assert.deepEqual(media.verifyPrepared(f.thread, mockup), mockup);
  f.thread.comparison_groups = [group(mockup)];
  f.thread.slug = 'other';
  f.thread.worktree = '/different';
  f.thread.gallery = { current: 'replacement' };
  assert.equal((await f.get()).body, '<p>first</p>');
  await fs.writeFile(f.source, '<p>changed</p>');
  await assert.rejects(f.get(), isStatus(404));
});

test('legacy fallback uses the exact artifact only after definitive graph absence', async () => {
  const f = await fixture();
  const legacy = { graph: 'screen', ...dimensions };
  const fallback = await media.prepare(f.hub, f.thread, legacy);
  assert.equal(fallback.availability, 'available');
  assert.equal(fallback.file, 'docs/plans/plan/artifacts/screen.html');
  const explicit = await media.prepare(f.hub, f.thread, { ...legacy, graph: 'docs/plans/plan/graphs/screen.html' });
  assert.equal(explicit.availability, 'unavailable');
  const graphs = path.join(f.dir, '..', 'graphs');
  await fs.mkdir(graphs);
  await fs.writeFile(path.join(graphs, 'screen.html'), '<p>graph</p>');
  const prepared = await media.prepare(f.hub, f.thread, legacy);
  assert.equal(prepared.file, 'docs/plans/plan/graphs/screen.html');
  await fs.writeFile(path.join(graphs, 'screen.html'), Buffer.alloc(2 * 1024 * 1024 + 1));
  const readFailure = await media.prepare(f.hub, f.thread, legacy);
  assert.equal(readFailure.availability, 'unavailable');
  f.thread.comparison_groups = [group(fallback)];
  assert.equal((await f.get()).body, '<p>first</p>');
});

test('unsafe, wrong-kind, foreign and conflicting references cannot become bindings', async () => {
  const f = await fixture();
  f.thread.cards.push({ id: 'wrong-kind', kind: 'image' });
  f.hub.allThreads = async () => [f.thread, { id: 'different', cards: [{ ...f.card, id: 'foreign' }] }];
  for (const ref of [{ id: 'wrong-kind' }, { id: 'foreign' }, { id: 'member', width: 400 },
    { graph: '../private', ...dimensions }, { artifact: 'screen', plan: 'other', ...dimensions }]) {
    await assert.rejects(media.prepare(f.hub, f.thread, ref), isStatus(422));
  }
  assert.equal((await media.prepare(f.hub, f.thread, { id: 'missing' })).availability, 'unavailable');
  const outside = path.join(f.root, 'outside.html');
  await fs.writeFile(outside, 'outside the plan');
  await fs.unlink(f.source);
  await fs.symlink(outside, f.source);
  await assert.rejects(media.prepare(f.hub, f.thread, { id: 'member' }), isStatus(422));
});

test('a retry pins the first successful read under the lock and refuses later changes', async () => {
  const f = await fixture();
  f.thread.machine = 'remote';
  let response;
  f.hub.client.call = async (_machine, _endpoint, _method, input) => {
    assert.equal(f.locked(), false);
    assert.equal(input.file, 'graphs/screen.html');
    if (!response) throw Error('machine offline');
    return { content: response };
  };
  const mockup = await media.prepare(f.hub, f.thread, { graph: 'screen', ...dimensions });
  assert.equal(mockup.availability, 'retryable');
  assert.equal(mockup.file, 'docs/plans/plan/graphs/screen.html');
  f.thread.comparison_groups = [group(mockup)];
  await assert.rejects(f.get(), isStatus(503));
  f.thread.handed_off = { at };
  await assert.rejects(f.get(), isStatus(404));
  delete f.thread.handed_off;
  response = '<p>first successful read</p>';
  assert.equal((await f.get()).body, response);
  const saved = f.thread.comparison_groups[0].entries[0].mockup;
  assert.equal(saved.availability, 'available');
  assert.equal(saved.reason, undefined);
  assert.match(saved.privateBinding.digest, /^[a-f0-9]{64}$/);
  response = 'a different body';
  await assert.rejects(f.get(), isStatus(404));
});

test('a retry racing Advance cannot update or serve the old group', async () => {
  const f = await fixture();
  f.thread.machine = 'remote';
  f.hub.client.call = async () => { throw Error('offline'); };
  f.thread.comparison_groups = [group(await media.prepare(f.hub, f.thread, { id: 'member' }))];
  f.hub.client.call = async () => {
    assert.equal(f.locked(), false);
    f.thread.local_run_id = 'advanced';
    return { content: '<p>bytes read after Advance</p>' };
  };
  await assert.rejects(f.get(), isStatus(404));
  assert.equal(f.thread.comparison_groups[0].entries[0].mockup.availability, 'retryable');
});

test('local exact permission failure retries pinned bytes and confirmed absence is terminal', async () => {
  const f = await fixture();
  const pinned = await media.prepare(f.hub, f.thread, { id: 'member' });
  f.thread.comparison_groups = [group(pinned)];
  const open = fs.open;
  fs.open = async (file, ...args) => {
    if (file === f.source) throw Object.assign(Error('permission denied'), { code: 'EACCES' });
    return open(file, ...args);
  };
  try {
    await assert.rejects(f.get(), isStatus(503));
    const pending = await media.prepare(f.hub, f.thread, { id: 'member' });
    assert.equal(pending.availability, 'retryable');
    f.thread.comparison_groups = [group(pending)];
    await assert.rejects(f.get(), isStatus(503));
  } finally { fs.open = open; }
  f.thread.comparison_groups = [group(pinned)];
  assert.equal((await f.get()).body, '<p>first</p>');
  const pending = { ...pinned, availability: 'retryable', privateBinding: { ...pinned.privateBinding } };
  delete pending.privateBinding.digest;
  f.thread.comparison_groups = [group(pending)];
  await fs.unlink(f.source);
  await assert.rejects(f.get(), isStatus(404));
  await fs.symlink(path.join(f.root, 'outside.html'), f.source);
  await assert.rejects(f.get(), isStatus(404));
});

test('legacy fallback keeps the graph binding when the proposed artifact is temporarily unavailable', async () => {
  const f = await fixture();
  f.thread.machine = 'remote';
  const files = [];
  f.hub.client.call = async (_machine, _endpoint, _method, input) => {
    files.push(input.file);
    if (input.file === 'graphs/screen.html') return { absent: true };
    throw Error('offline');
  };
  const pending = await media.prepare(f.hub, f.thread, { graph: 'screen', ...dimensions });
  assert.equal(pending.availability, 'retryable');
  assert.equal(pending.file, 'docs/plans/plan/graphs/screen.html');
  f.thread.comparison_groups = [group(pending)];
  await assert.rejects(f.get(), isStatus(404));
  assert.equal(f.thread.comparison_groups[0].entries[0].mockup.file, pending.file);
  assert.deepEqual(files, ['graphs/screen.html', 'artifacts/screen.html', 'graphs/screen.html']);
});

test('remote exact typed outcomes retain their source and classification', async () => {
  const f = await fixture();
  f.thread.machine = 'remote';
  let reply = { content: '<p>first</p>' };
  const files = [];
  f.hub.client.call = async (_machine, _endpoint, _method, input) => {
    files.push(input.file);
    assert.equal(input.exact, true);
    if (reply instanceof Error) throw reply;
    return reply;
  };
  const pinned = await media.prepare(f.hub, f.thread, { id: 'member' });
  f.thread.comparison_groups = [group(pinned)];
  reply = Object.assign(Error('ambiguous remote 404'), { status: 404 });
  await assert.rejects(f.get(), isStatus(503));
  const pending = await media.prepare(f.hub, f.thread, { id: 'member' });
  f.thread.comparison_groups = [group(pending)];
  assert.equal(pending.availability, 'retryable');
  await assert.rejects(f.get(), isStatus(503));
  reply = { content: 123 };
  await assert.rejects(f.get(), isStatus(404));
  reply = { content: 'x'.repeat(2 * 1024 * 1024 + 1) };
  await assert.rejects(f.get(), isStatus(404));
  reply = Object.assign(Error('bad request'), { status: 400 });
  await assert.rejects(f.get(), isStatus(404));
  reply = { absent: true };
  await assert.rejects(f.get(), isStatus(404));
  reply = { unsafe: true };
  await assert.rejects(f.get(), isStatus(404));
  f.thread.comparison_groups = [group(pinned)];
  await assert.rejects(f.get(), isStatus(404));
  reply = { content: '<p>first</p>' };
  assert.equal((await f.get()).body, '<p>first</p>');
  assert.ok(files.every(file => file === 'artifacts/screen.html'));
});

test('exact committed primary media uses the admitted plan and alias', async () => {
  const f = await fixture();
  await git('git', ['init', '-q', f.root]);
  await git('git', ['-C', f.root, 'add', 'docs']);
  await git('git', ['-C', f.root, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'mockup']);
  const commit = (await git('git', ['-C', f.root, 'rev-parse', 'HEAD'])).stdout.trim();
  await fs.writeFile(f.source, 'different worktree bytes');
  f.thread.slug = 'current';
  f.thread.project = 'multi:test';
  f.thread.checkout_sha = 'b'.repeat(40);
  f.thread.multi_repo = { primary: 'primary', repos: [{ alias: 'other', path: '/different' }, { alias: 'primary', path: f.root, worktree: f.root }] };
  const ref = { artifact: 'screen', ...dimensions };
  const context = { primaryAlias: 'primary', primaryCommit: commit, primaryPlan: 'plan' };
  await assert.rejects(media.prepare(f.hub, f.thread, ref, { ...context, primaryAlias: 'other' }), isStatus(422));
  const mockup = await media.prepare(f.hub, f.thread, ref, context);
  f.thread.comparison_groups = [group(mockup)];
  assert.equal((await f.get()).body, '<p>first</p>');
  f.thread.machine = 'remote';
  const calls = [];
  f.hub.client.call = async (...args) => { calls.push(args); return { content: 'checked content' }; };
  assert.equal((await media.prepare(f.hub, f.thread, ref, context)).availability, 'available');
  assert.equal(calls[0][0], 'remote');
  assert.equal(calls[0][3].project, f.root);
  assert.equal(calls[0][3].source, 'commit');
  assert.equal(calls[0][3].commit, commit);
});

test('reserved previews and downloads require an active published Built binding or an archived kept image', async () => {
  const f = await fixture();
  const reads = [];
  f.hub.client.stream = async (_machine, url) => {
    reads.push(url);
    return { status: 200, headers: { 'content-type': 'image/png' }, body: { on() {}, pipe() {} } };
  };
  const get = (name = file, query = '') => f.get(`files/${name}${query}`, f.thread.id, { 'sec-fetch-dest': 'image' });
  f.thread.cards.push({ ...image });
  await assert.rejects(get(), isStatus(404));
  f.thread.comparison_groups = [group()];
  for (const staged of ['0-wc-comparison-uncommitted.png', 'wc-comparison-staged.png', '0-wc-comparison-opaque.png.tmp', 'wc-comparison-opaque.tmp', '.comparison-staging']) {
    await assert.rejects(get(staged), isStatus(404));
  }
  assert.equal((await get('123-wc-comparison-example.png')).headers['cache-control'], 'private, max-age=300, must-revalidate');
  assert.equal((await get()).headers['cache-control'], 'no-store');
  await get(file, '?download=1');
  f.thread.cards.at(-1).retracted_at = at;
  await assert.rejects(get(), isStatus(404));
  delete f.thread.cards.at(-1).retracted_at;
  f.thread.archived = true;
  await assert.rejects(get(), isStatus(404));
  f.thread.kept_files = [file];
  await get();
  f.thread.archived = false;
  f.thread.local_run_id = 'advanced';
  f.thread.imported = { at: '2026-01-02T00:00:00.000Z' };
  await assert.rejects(get(), isStatus(404));
  assert.deepEqual(reads, ['/v1/uploads/thread/123-wc-comparison-example.png', ...Array(3).fill(`/v1/uploads/thread/${file}`)]);
});

test('browser GET and download require normal authentication and a published exact entry', async () => {
  const f = await fixture();
  await fs.writeFile(f.source, '<meta http-equiv="refresh" content="0;url=https://example.com"><p>admitted</p><script>window.executable = true</script>');
  const ctx = await setup();
  try {
    const made = await createThread(ctx, { project: f.root });
    const json = path.join(ctx.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(json, 'utf8'));
    Object.assign(stored, { local_run_id: 'run', slug: 'plan', project: f.root, worktree: f.root, cards: [f.card, image] });
    const mockup = await media.prepare(f.hub, stored, { id: 'member' });
    const read = (suffix, signed = true, threadId = made.id, headers = {}) => {
      const url = new URL(`${ctx.server.url}/api/threads/${threadId}/comparison/${suffix}`);
      if (signed) url.searchParams.set('token', ctx.server.token);
      url.searchParams.set('file', '/untrusted/path.html');
      return fetchTextWithTimeout(url, { headers });
    };
    await fs.writeFile(json, JSON.stringify(stored));
    assert.equal((await read('group/entry/mockup')).response.status, 404);
    stored.comparison_groups = [group(mockup)];
    stored.comparison_receipts = [receipt];
    await fs.writeFile(json, JSON.stringify(stored));
    assert.equal((await read('group/entry/mockup', false)).response.status, 401);
    assert.equal((await read('group/wrong/mockup')).response.status, 404);
    assert.equal((await read('wrong/entry/mockup')).response.status, 404);
    assert.equal((await read('group/entry/mockup', true, '000000000000')).response.status, 404);
    const preview = await read('group/entry/mockup');
    assert.equal(preview.response.status, 200);
    assert.match(preview.response.headers.get('content-security-policy'), /sandbox/);
    assert.equal(preview.response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(preview.response.headers.get('cache-control'), 'no-store');
    assert.match(preview.text, /admitted/);
    const inlineHeaders = { 'X-Wheelchair-Inline': '1' };
    assert.equal((await read('group/entry/mockup', false, made.id, inlineHeaders)).response.status, 401);
    assert.equal((await read('group/wrong/mockup', true, made.id, inlineHeaders)).response.status, 404);
    const inline = await read('group/entry/mockup', true, made.id, inlineHeaders);
    assert.equal(inline.response.status, 200);
    assert.match(inline.response.headers.get('content-security-policy'), /frame-ancestors 'self'; sandbox/);
    assert.match(inline.text, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'/);
    assert.match(inline.text, /<p>admitted<\/p>/);
    assert.doesNotMatch(inline.text, /http-equiv="refresh"/i);
    const download = await read('group/entry/download');
    assert.equal(download.response.status, 200);
    assert.equal(download.response.headers.get('content-disposition'), 'attachment; filename="screen.html"');
    assert.match(download.text, /<meta http-equiv="Content-Security-Policy" content="default-src 'none'/);
    stored.cards[0].retracted_at = at;
    await fs.writeFile(json, JSON.stringify(stored));
    assert.equal((await read('group/entry/mockup')).response.status, 404);
    assert.equal((await read('group/entry/mockup', true, made.id, inlineHeaders)).response.status, 404);
  } finally { await close(ctx); }
});


test('legacy exact paths and bare html bind their specified file without retargeting', async () => {
  const f = await fixture();
  await fs.writeFile(path.join(f.dir, 'mockup-compare-phone-v3.html'), 'phone v3');
  await fs.writeFile(path.join(f.dir, 'header.html'), 'header');
  for (const [artifact, expected] of [['artifacts/mockup-compare-phone-v3.html', 'mockup-compare-phone-v3'], ['header.html', 'header']]) {
    const binding = await media.prepare(f.hub, f.thread, { artifact, ...dimensions });
    assert.equal(binding.file, `docs/plans/plan/artifacts/${expected}.html`);
    assert.equal(binding.availability, 'available');
  }
  await fs.writeFile(path.join(f.dir, 'phone-v4.html'), 'newer');
  const old = await media.prepare(f.hub, f.thread, { artifact: 'artifacts/phone-v2.html', ...dimensions });
  assert.equal(old.availability, 'unavailable');
  await assert.rejects(media.prepare(f.hub, f.thread, { artifact: '../private.html', ...dimensions }), isStatus(422));
});

const galleryBuilt = require('../app/gallery-built');
const comparisonRows = require('../app/chat-comparisons').rows;

function matchingFixture() {
  const member = { id: 'member', kind: 'artifact', format: 'mockup', plan: 'plan', artifact: 'screen', at };
  const other = { ...image, id: 'other', file: 'other.png' };
  const first = group({ member: 'member', availability: 'available' });
  first.entries[0].built.width = 800;
  first.entries[0].built.height = 600;
  const second = structuredClone(first);
  second.id = 'newer';
  second.entries[0].id = 'new-entry';
  second.entries[0].built.card = 'other';
  return { thread: { cards: [member, image, other], comparison_groups: [first, second] }, first, second, member, other };
}

function matches(thread, options = {}) {
  return galleryBuilt(comparisonRows(thread), require('../app/gallery').view(thread), options);
}

test('gallery built matches exact members and aliases, with time, sequence and order precedence', () => {
  const f = matchingFixture();
  f.thread.comparison_groups = [f.first];
  assert.deepEqual(matches(f.thread).member, { group: 'group', entry: 'entry', card: require('../app/chat-comparisons').publicCard(image), width: 800, height: 600 });
  const alias = { ...f.member, id: 'alias' };
  f.thread.cards.push(alias);
  f.thread.gallery = { versions: [{ id: 'v', label: 'Agreed mockups', members: ['member'] }] };
  f.first.entries[0].mockup.member = 'alias';
  assert.equal(matches(f.thread).member.group, 'group');
  f.thread.comparison_groups.push(f.second);
  f.second.shared_at = '2026-01-02T00:00:00Z';
  assert.equal(matches(f.thread).member.group, 'newer');
  f.second.shared_at = at;
  f.first.seq = 2;
  assert.equal(matches(f.thread).member.group, 'group');
  f.second.seq = 2;
  f.second.order = 3;
  assert.equal(matches(f.thread).member.group, 'newer');
});

test('gallery built skips unavailable, retracted and unkept pictures before choosing', () => {
  const f = matchingFixture();
  f.second.shared_at = '2026-01-02T00:00:00Z';
  f.second.entries[0].built.availability = 'unavailable';
  assert.equal(matches(f.thread).member.group, 'group');
  f.second.entries[0].built.availability = 'available';
  f.other.retracted_at = at;
  assert.equal(matches(f.thread).member.group, 'group');
  delete f.other.retracted_at;
  f.second.retracted_at = at;
  assert.equal(matches(f.thread).member.group, 'group');
  delete f.second.retracted_at;
  assert.equal(matches(f.thread, { archived: true, keptFiles: [file] }).member.group, 'group');
  assert.equal(matches(f.thread, { archived: true, keptFiles: [] }), null);
  f.member.retracted_at = at;
  assert.equal(matches(f.thread), null);
});

test('gallery built chooses the first entry in a row and never matches by title or file', () => {
  const f = matchingFixture();
  f.thread.comparison_groups = [f.first];
  f.first.entries.push({ ...structuredClone(f.first.entries[0]), id: 'second', built: { card: 'other', availability: 'available' } });
  assert.equal(matches(f.thread).member.entry, 'entry');
  for (const entry of f.first.entries) entry.mockup = { file, availability: 'available' };
  f.member.title = image.title;
  assert.equal(matches(f.thread), null);
});

test('chat returns off-page gallery built matches and changes compact revision for a new match', async () => {
  const ctx = await setup();
  try {
    const made = await createThread(ctx);
    const json = path.join(ctx.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(await fs.readFile(json, 'utf8'));
    const f = matchingFixture();
    Object.assign(stored, { cards: [...f.thread.cards, ...Array.from({ length: 100 }, (_, i) => ({ id: `later-${i}`, kind: 'image', file: `later-${i}.png`, at: '2026-02-01T00:00:00Z' }))], comparison_groups: [f.first] });
    await fs.writeFile(json, JSON.stringify(stored));
    const read = async query => {
      const url = `${ctx.server.url}/api/threads/${made.id}/chat?token=${ctx.server.token}${query}`;
      const response = await fetch(url);
      assert.equal(response.status, 200);
      return response.json();
    };
    const full = await read('');
    const compact = await read('&compact=1');
    assert.equal(full.gallery_built.member.entry, 'entry');
    assert.deepEqual(compact.gallery_built, full.gallery_built);
    assert.equal(compact.page.rows.some(row => row.kind === 'comparison'), false);
    f.second.shared_at = '2026-03-01T00:00:00Z';
    stored.comparison_groups.push(f.second);
    await fs.writeFile(json, JSON.stringify(stored));
    const changed = await read('&compact=1');
    assert.equal(changed.gallery_built.member.entry, 'new-entry');
    assert.notEqual(changed.page.revision, compact.page.revision);
  } finally { await close(ctx); }
});
