'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { makeTemp } = require('../../test-support/run-dir.js');
const { setup, close, sharedSetup, thread, api, card } = require('./helpers/app.js');
const { validate } = require('../app/card.js');

async function update(c, id, changes) {
  const file = path.join(c.state, 'threads', `${id}.json`);
  const record = JSON.parse(await fs.readFile(file, 'utf8'));
  Object.assign(record, changes);
  await fs.writeFile(file, JSON.stringify(record));
}
async function download(c, id, file) {
  const url = `${c.server.url}/api/threads/${id}/doc?file=${file}&download=1&token=${c.server.token}`;
  return fetch(url);
}

const shared = sharedSetup();

const linkRoute = (id, href) => `/threads/${id}/doc-link?path=${encodeURIComponent(href)}`;

test('file card validation and machine relay storage', async () => {
  const input = { kind: 'file', path: '/tmp/1-report.pdf', title: 'Report' };
  assert.equal(validate('file', input, 'lead').ok, true);
  assert.equal(validate('file', input, 'worker').ok, false);
  assert.equal(validate('file', { ...input, name: 'report.pdf' }, 'lead').ok, false);
  const c = await shared.setup();
  const t = await thread(c);
  const result = await card(c, t.id, t.sessions[0].name, { ...input, name: 'report.pdf', size: 42 });
  assert.equal(result.status, 202);
  const chat = await api(c, `/threads/${t.id}/chat`);
  const stored = chat.body.cards.find((item) => item.kind === 'file');
  assert.deepEqual([stored.file, stored.name, stored.size], ['1-report.pdf', 'report.pdf', 42]);
});

test('live documents share listing and route eligibility', async () => {
  const c = await shared.setup();
  const t = await thread(c);
  const worktree = await makeTemp('documents-');
  const dir = path.join(worktree, 'docs/plans/example');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'MAP.md'), 'map\n');
  await fs.writeFile(path.join(dir, 'IDEA.md'), Buffer.alloc(2 * 1024 * 1024 + 1));
  await fs.symlink(path.join(dir, 'MAP.md'), path.join(dir, 'PLAN.md'));
  await update(c, t.id, { worktree, slug: 'example' });
  assert.deepEqual((await api(c, `/threads/${t.id}/chat`)).body.documents, ['MAP.md']);
  assert.equal((await api(c, `/threads/${t.id}/doc?file=MAP.md`)).body.content, 'map\n');
  for (const file of ['IDEA.md', 'PLAN.md', 'OTHER.md']) assert.equal((await api(c, `/threads/${t.id}/doc?file=${file}`)).status, 404);
  const response = await download(c, t.id, 'MAP.md');
  assert.equal(await response.text(), 'map\n');
  assert.equal(response.headers.get('content-type'), 'text/markdown; charset=utf-8');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="example-MAP.md"');
  await update(c, t.id, { slug: '../bad' });
  assert.deepEqual((await api(c, `/threads/${t.id}/chat`)).body.documents, []);
  assert.equal((await api(c, `/threads/${t.id}/doc?file=MAP.md`)).status, 404);
  await update(c, t.id, { slug: 'example', worktree: path.join(worktree, 'missing') });
  assert.deepEqual((await api(c, `/threads/${t.id}/chat`)).body.documents, []);
});

test('legacy links bind only to the named conversation or exact primary checkout', async () => {
  const c = await shared.setup();
  const owner = await thread(c);
  const target = await thread(c);
  const root = await makeTemp('document-links-');
  const own = path.join(root, 'worktrees/project/wc', owner.id);
  const other = path.join(root, 'worktrees/project/wc', target.id);
  const relative = 'docs/plans/example/PLAN.md';
  const bind = (href, id = owner.id) => api(c, linkRoute(id, href));

  await fs.mkdir(path.dirname(path.join(own, relative)), { recursive: true });
  execFileSync('git', ['-C', own, 'init', '-q']);
  await fs.writeFile(path.join(own, relative), 'owner draft');
  await update(c, owner.id, { worktree: own, slug: null });
  await update(c, target.id, { worktree: other, slug: 'example' });

  assert.deepEqual(await bind('./' + relative + ':42'), {
    status: 200, body: { thread: owner.id, file: 'PLAN.md', slug: 'example' },
  });
  assert.equal((await api(c, `/threads/${owner.id}/doc?file=PLAN.md`)).body.content, 'owner draft');
  assert.deepEqual(await bind(`${other}/${relative}`), {
    status: 200, body: { thread: target.id, file: 'PLAN.md', slug: 'example' },
  });
  assert.equal((await api(c, `/threads/${target.id}/doc?file=PLAN.md`)).status, 404);

  const unknown = 'unknown-conversation';
  for (const href of [relative, `${other}/${relative}`]) {
    assert.equal((await bind(href, unknown)).status, 404);
  }
  for (const href of [
    `${root}/wc/${unknown}/${relative}`,
    `${root}/other-project/wc/${target.id}/${relative}`,
    `${other}/docs/plans/mismatched/PLAN.md`,
    '/etc/passwd',
    `${other}/docs/plans/example/private.md`,
    `${other}/${relative}:2:3`,
    `${other}/${relative}?x=1`,
    `${other}/docs/plans/%65xample/PLAN.md`,
    `${other}/docs/plans/../example/PLAN.md`,
    `${other}/./${relative}`,
    `${other}//${relative}`,
    `/${other}/${relative}`,
  ]) assert.equal((await bind(href)).status, 404, href);
  assert.equal((await api(c, linkRoute(owner.id, relative) + '&path=' + relative)).status, 404);
  assert.equal((await api(c, `/threads/${owner.id}/doc?file=${encodeURIComponent(relative)}`)).status, 404);
  for (const route of [linkRoute(owner.id, relative), `/threads/${owner.id}/doc?file=PLAN.md`]) {
    const response = await fetch(`${c.server.url}/api${route}`);
    assert.equal(response.status, 401);
  }

  const workspace = path.join(root, 'workspaces', target.id);
  const primary = path.join(workspace, 'frontend');
  const secondary = path.join(workspace, 'backend');
  await update(c, target.id, {
    project: 'multi:group', worktree: workspace, primary_worktree: primary,
    multi_repo: { primary: 'frontend', repos: [
      { alias: 'backend', worktree: secondary },
      { alias: 'frontend', worktree: primary },
    ] },
  });
  assert.deepEqual(await bind(`${primary}/${relative}:7`), {
    status: 200, body: { thread: target.id, file: 'PLAN.md', slug: 'example' },
  });
  assert.equal((await bind(`${secondary}/${relative}`)).status, 404);
  assert.equal((await bind(`${other}/${relative}`)).status, 404);
  await update(c, owner.id, { slug: 'owner-only' });
  assert.equal((await bind(relative)).status, 404);
});

test('archived documents list is cached without a worktree and route reads the branch', async () => {
  const bin = await makeTemp('document-git-');
  const log = path.join(bin, 'calls');
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  await fs.writeFile(path.join(bin, 'git'), `#!/bin/sh\ncase "$*" in *cat-file*) echo call >> "${log}"; case "$*" in *IDEA.md*) exit 1;; esac; echo 8; exit 0;; *rev-parse*wc/example*) echo abc123; exit 0;; *show*) echo archived; exit 0;; esac\nexec "${realGit}" "$@"\n`);
  await fs.chmod(path.join(bin, 'git'), 0o755);
  const c = await setup({ env: { PATH: `${bin}:${process.env.PATH}` } });
  try {
    const t = await thread(c);
    await update(c, t.id, { archived: true, branch: 'wc/example', slug: 'example', worktree: null });
    for (let i = 0; i < 2; i++) assert.deepEqual((await api(c, `/threads/${t.id}/chat`)).body.documents, ['MAP.md', 'PLAN.md']);
    assert.equal((await fs.readFile(log, 'utf8')).trim().split('\n').length, 3);
    assert.equal((await api(c, `/threads/${t.id}/doc?file=MAP.md`)).body.content, 'archived\n');
    const response = await download(c, t.id, 'MAP.md');
    assert.equal(await response.text(), 'archived\n');
    assert.equal(response.headers.get('content-disposition'), 'attachment; filename="example-MAP.md"');

    const original = path.join(bin, 'wc', t.id);
    const legacy = linkRoute(t.id, `${original}/docs/plans/example/MAP.md`);
    // A path in an Archive result does not identify the primary checkout on its own.
    await update(c, t.id, { archive: { removed: [original] } });
    assert.equal((await api(c, legacy)).status, 404);
    await update(c, t.id, { worktree: original });
    assert.deepEqual(await api(c, legacy), { status: 200, body: { thread: t.id, file: 'MAP.md', slug: 'example' } });
    assert.equal((await api(c, `/threads/${t.id}/doc?file=MAP.md`)).body.content, 'archived\n');
  } finally { await close(c); }
});

test('archived listing follows branch tip and excludes oversized blobs', async () => {
  const documents = require('../app/documents.js');
  const dir = await makeTemp('document-tip-');
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'ignore' });
  git('init'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.com');
  const plan = path.join(dir, 'docs/plans/example'); await fs.mkdir(plan, { recursive: true });
  await fs.writeFile(path.join(plan, 'MAP.md'), 'first'); git('add', '.'); git('commit', '-m', 'first');
  const record = { id: 'tip-test', project: dir, branch: 'HEAD', slug: 'example', archived: true };
  assert.deepEqual(await documents.list(record), ['MAP.md']);
  await fs.writeFile(path.join(plan, 'PLAN.md'), 'next');
  await fs.writeFile(path.join(plan, 'MAP.md'), Buffer.alloc(2 * 1024 * 1024 + 1));
  git('add', '.'); git('commit', '-m', 'second');
  assert.deepEqual(await documents.list(record), ['PLAN.md']);
});

test('ZIP serves live and archived eligible documents and 404 for an empty plan', async () => {
  const c = await shared.setup();
  const t = await thread(c), worktree = await makeTemp('zip-docs-');
  const git = (...args) => execFileSync('git', ['-C', worktree, ...args], { stdio: 'ignore' });
  git('init'); git('config', 'user.name', 'Test'); git('config', 'user.email', 'test@example.com');
  const dir = path.join(worktree, 'docs/plans/example'); await fs.mkdir(dir, { recursive: true });
  await update(c, t.id, { worktree, project: worktree, slug: 'example' });
  const get = () => fetch(`${c.server.url}/api/threads/${t.id}/docs.zip?token=${c.server.token}`);
  assert.equal((await get()).status, 404);
  await fs.writeFile(path.join(dir, 'MAP.md'), 'map');
  await fs.writeFile(path.join(dir, 'PLAN.md'), Buffer.alloc(2 * 1024 * 1024 + 1));
  git('add', '.'); git('commit', '-m', 'docs');
  for (const archived of [false, true]) {
    await update(c, t.id, { archived, branch: 'HEAD' });
    const response = await get(); assert.equal(response.status, 200);
    const data = Buffer.from(await response.arrayBuffer());
    const entries = JSON.parse(execFileSync('python3', ['-c', 'import io,json,sys,zipfile; z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read())); print(json.dumps({n:z.read(n).decode() for n in z.namelist()}))'], { input: data }));
    assert.deepEqual(entries, { 'example/MAP.md': 'map' });
  }
});

test('earlier round documents use frozen primary tip and link to that round', async () => {
  const t = require('./helpers/finished-round.js').finishedRound();
  const docs = require('../app/documents.js');
  let calls = [];
  t.project = '/remote'; t.machine = 'remote';
  const hub = { threadSnapshot: async () => t, state: { machines: async () => ({}), resolveMachine: async (_, name) => name }, client: { call: async (_, __, ___, input) => { calls.push(input); if (input.file !== 'PLAN.md') { const e = new Error('missing'); e.status = 404; throw e; } return { content: 'frozen' }; } } };
  assert.deepEqual(await docs.resolveLink(hub, t.id, 'docs/plans/first/PLAN.md'), { thread: t.id, file: 'PLAN.md', slug: 'first' });
  assert.deepEqual(await docs.earlierRounds(t, hub), [{ n: 1, title: 'First round', slug: 'first', documents: ['PLAN.md'] }]);
  assert.equal(await docs.readRound(hub, t, 'first', 'PLAN.md'), 'frozen');
  assert.ok(calls.every(c => c.commit === t.rounds[0].tips.primary));
});

test('frozen listings cache real primary commits and tolerate missing rounds', async () => {
  const docs = require('../app/documents.js');
  docs.clearCache();
  const dir = await makeTemp('round-docs-');
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test');
  await fs.mkdir(path.join(dir, 'docs/plans/first'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/plans/first/PLAN.md'), 'first');
  git('add', '.'); git('commit', '-m', 'plan');
  const tip = git('rev-parse', 'HEAD');
  const t = require('./helpers/finished-round.js').finishedRound();
  t.project = dir; t.rounds[0].tips = { primary: tip };
  assert.deepEqual((await docs.earlierRounds(t))[0].documents, ['PLAN.md']);
  await fs.rename(path.join(dir, '.git'), path.join(dir, '.git-hidden'));
  assert.deepEqual((await docs.earlierRounds(t))[0].documents, ['PLAN.md']);
  await fs.rename(path.join(dir, '.git-hidden'), path.join(dir, '.git'));
  docs.clearCache();
  t.multi_repo = { primary: 'main', repos: [{ alias: 'main', path: dir }, { alias: 'other', path: '/missing' }] };
  t.rounds[0].tips = { main: tip };
  assert.deepEqual((await docs.earlierRounds(t))[0].documents, ['PLAN.md']);
  t.rounds.push({ n: 2, title: 'No plan', slug: null });
  t.rounds.push({ n: 3, title: 'Lost', slug: 'lost', tips: { main: 'a'.repeat(40) } });
  assert.deepEqual((await docs.earlierRounds(t)).slice(1), [
    { n: 2, title: 'No plan', slug: null, documents: [] },
    { n: 3, title: 'Lost', slug: 'lost', documents: [], unavailable: true },
  ]);
});

test('frozen listing marks an unreachable machine unavailable', async () => {
  const docs = require('../app/documents.js'); docs.clearCache();
  const t = require('./helpers/finished-round.js').finishedRound();
  t.machine = 'remote'; t.project = '/unreachable';
  let online = false;
  const hub = { state: { machines: async () => ({}), resolveMachine: async (_, name) => name }, client: { call: async (_, __, ___, input) => { if (!online) throw new Error('offline'); if (input.file !== 'PLAN.md') throw Object.assign(new Error('missing'), { status: 404 }); return { content: 'plan' }; } } };
  assert.deepEqual((await docs.earlierRounds(t, hub))[0], { n: 1, title: 'First round', slug: 'first', documents: [], unavailable: true });
  online = true;
  assert.deepEqual((await docs.earlierRounds(t, hub))[0].documents, ['PLAN.md']);
});

test('document routes serve frozen round slugs and preserve current links', async () => {
  const c = await shared.setup();
  const t = await thread(c);
  const dir = await makeTemp('round-route-');
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test');
  await fs.mkdir(path.join(dir, 'docs/plans/first'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/plans/first/PLAN.md'), 'frozen');
  git('add', '.'); git('commit', '-qm', 'plan');
  const round = require('./helpers/finished-round.js').finishedRound();
  round.rounds[0].tips = { primary: git('rev-parse', 'HEAD') };
  await update(c, t.id, { project: dir, worktree: dir, slug: null, rounds: round.rounds, round: round.round });
  assert.equal((await api(c, `/threads/${t.id}/doc?file=PLAN.md&slug=first`)).body.content, 'frozen');
  const response = await fetch(`${c.server.url}/api/threads/${t.id}/doc?file=PLAN.md&slug=first&download=1&token=${c.server.token}`);
  assert.equal(await response.text(), 'frozen');
  assert.equal(response.headers.get('content-disposition'), 'attachment; filename="first-PLAN.md"');
  assert.equal((await api(c, `/threads/${t.id}/doc?file=PLAN.md&slug=unknown`)).status, 404);
  assert.deepEqual((await api(c, linkRoute(t.id, 'docs/plans/first/PLAN.md'))).body, { thread: t.id, file: 'PLAN.md', slug: 'first' });
  await update(c, t.id, { slug: 'first' });
  assert.deepEqual(await api(c, `/threads/${t.id}/doc?file=PLAN.md&slug=first`), await api(c, `/threads/${t.id}/doc?file=PLAN.md`));
});

test('chat lists earlier round documents and tolerates unavailable repositories', async () => {
  const c = await shared.setup(); const t = await thread(c);
  assert.equal(Object.hasOwn((await api(c, `/threads/${t.id}/chat`)).body, 'earlier_rounds'), false);
  const dir = await makeTemp('round-chat-');
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
  git('init', '-q'); git('config', 'user.email', 'test@example.com'); git('config', 'user.name', 'Test');
  await fs.mkdir(path.join(dir, 'docs/plans/first'), { recursive: true });
  await fs.writeFile(path.join(dir, 'docs/plans/first/PLAN.md'), 'plan');
  git('add', '.'); git('commit', '-qm', 'plan');
  const round = require('./helpers/finished-round.js').finishedRound();
  round.rounds[0].tips = { primary: git('rev-parse', 'HEAD') };
  await update(c, t.id, { project: dir, rounds: round.rounds, round: round.round, slug: null });
  assert.deepEqual((await api(c, `/threads/${t.id}/chat`)).body.earlier_rounds, [{ n: 1, title: 'First round', slug: 'first', documents: ['PLAN.md'] }]);
  round.rounds[0].tips = { primary: 'a'.repeat(40) };
  await update(c, t.id, { rounds: round.rounds });
  const chat = await api(c, `/threads/${t.id}/chat`);
  assert.equal(chat.status, 200);
  assert.equal(chat.body.earlier_rounds[0].unavailable, true);
});

test('chat exposes round labels without private round records', async () => {
  const c = await shared.setup(); const t = await thread(c);
  const fixtures = require('./helpers/finished-round.js');
  for (const [fixture, expected] of [[fixtures.beforeRound2(), { round_number: 1 }], [fixtures.finishedRound(), { round: { n: 2, title: 'Second round' }, round_number: 2 }]]) {
    await update(c, t.id, { cards: fixture.cards, round: fixture.round, rounds: fixture.rounds, _round_start: { receipt: 'secret-receipt' }, slug: null });
    const result = (await api(c, `/threads/${t.id}/chat`)).body.thread;
    assert.deepEqual(result.round, expected.round); assert.equal(result.round_number, expected.round_number);
    assert.equal('rounds' in result, false); assert.equal('_round_start' in result, false);
  }
});

test('chat loads when an earlier round machine is unreachable', async () => {
  const c = await setup();
  try {
    const t = await thread(c);
    const file = path.join(c.state, 'machines.json');
    const machines = JSON.parse(await fs.readFile(file));
    machines.remote = { ...machines.hub, name: 'remote', port: 1 };
    await fs.writeFile(file, JSON.stringify(machines));
    const fixture = require('./helpers/finished-round.js').finishedRound();
    await update(c, t.id, { machine: 'remote', project: '/unreachable', slug: null, rounds: fixture.rounds, round: fixture.round });
    const chat = await api(c, `/threads/${t.id}/chat`);
    assert.equal(chat.status, 200);
    assert.equal(chat.body.earlier_rounds[0].unavailable, true);
  } finally { await close(c); }
});
