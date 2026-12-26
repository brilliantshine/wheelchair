'use strict';

// The in-app plan document page (docs/plans/app-paper-cuts, S3), driven in a browser at phone and
// desktop width against a real viewer server, a real git checkout for the live thread's plan and a
// real branch for the archived thread's.
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { execFileSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

const FIXTURES = path.join(__dirname, 'fixtures', 'plan-doc');
const SIZES = [
  ['phone', { width: 390, height: 844 }],
  ['desktop', { width: 1280, height: 800 }],
];

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { stdio: 'pipe' });

async function planRepo(slug, files) {
  const repo = await makeTemp('wc-doc-');
  git(repo, 'init', '-q');
  const dir = path.join(repo, 'docs', 'plans', slug);
  await fs.mkdir(dir, { recursive: true });
  for (const f of files) await fs.copyFile(path.join(FIXTURES, f), path.join(dir, f));
  return repo;
}

async function noSideScroll(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)).toBe(false);
}

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterAll(async () => { await ctx?.close(); });

for (const [label, size] of SIZES) {
  test.describe(label, () => {
    test.use({ viewport: size });

    const docUrl = (id, file) => `${ctx.server.url}/app/doc?thread=${id}&file=${file}`;
    async function liveThread() {
      const made = await ctx.make({ cli: 'claude' });
      const repo = await planRepo('dark', ['PLAN.md', 'IDEA.md']);
      await ctx.patch(made.id, (x) => { x.worktree = repo; });
      // The slug is discovered (and the plan registered) when the thread's chat is read.
      const chat = await fetch(`${ctx.server.url}/api/threads/${made.id}/chat?token=${ctx.server.token}`);
      expect((await chat.json()).thread.slug).toBe('dark');
      return made;
    }

    test('a live thread: nav, rendered heading, a table, and Back to the thread', async ({ page }) => {
      const made = await liveThread();
      await page.goto(docUrl(made.id, 'PLAN.md'));
      await expect(page.locator('#app-nav a', { hasText: 'Agents' })).toBeVisible();
      await expect(page.locator('#content h1')).toHaveText('Dark mode plan');
      await expect(page.locator('#content table')).toHaveCount(1);
      await expect(page.locator('#content table td', { hasText: 'Sonnet' })).toBeVisible();
      await noSideScroll(page);
      await page.getByRole('link', { name: /Back to the thread/ }).click();
      await expect(page).toHaveURL(new RegExp(`/app/thread\\?id=${made.id}$`));
    });

    test('links: MAP.md stays in the app, other relative links are text, http opens a new tab', async ({ page }) => {
      const made = await liveThread();
      await page.goto(docUrl(made.id, 'PLAN.md'));
      await expect(page.locator('#content h1')).toBeVisible();
      await expect(page.locator('#content a', { hasText: 'the map' })).toHaveAttribute(
        'href', `/wheelchair/app/doc?thread=${made.id}&file=MAP.md`);
      await expect(page.locator('#content a', { hasText: 'elsewhere' })).toHaveCount(0);
      await expect(page.locator('#content p', { hasText: 'elsewhere' })).toBeVisible();
      const site = page.locator('#content a', { hasText: 'site' });
      await expect(site).toHaveAttribute('target', '_blank');
      await expect(site).toHaveAttribute('rel', /noopener/);
      await expect(page.locator('#content a', { hasText: 'bad' })).toHaveCount(0);
    });

    test('an archived thread reads its document from the branch', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const repo = await planRepo('dark', ['PLAN.md', 'IDEA.md']);
      git(repo, 'add', '.');
      git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'plan');
      git(repo, 'branch', '-M', 'feature');
      await ctx.patch(made.id, (x) => { x.archived = true; x.branch = 'feature'; x.slug = 'dark'; x.project = repo; });
      await page.goto(docUrl(made.id, 'IDEA.md'));
      await expect(page.locator('#app-nav a', { hasText: 'Agents' })).toBeVisible();
      await expect(page.locator('#content h1')).toHaveText('The idea');
      await page.goto(docUrl(made.id, 'PLAN.md'));
      await expect(page.locator('#content table')).toHaveCount(1);
      await page.getByRole('link', { name: /Back to the thread/ }).click();
      await expect(page).toHaveURL(new RegExp(`/app/thread\\?id=${made.id}$`));
    });

    test('errors are a plain message with the back link, never blank', async ({ page }) => {
      const made = await liveThread();
      const back = () => expect(page.getByRole('link', { name: /Back to the thread/ })).toBeVisible();
      await page.goto(docUrl(made.id, 'MAP.md'));        // in the plan list but not on disk
      await expect(page.locator('#message')).toHaveText('No MAP.md in this thread yet');
      await back();
      await page.goto(docUrl(made.id, 'README.md'));     // not one of the three
      await expect(page.locator('#message')).toContainText('README.md');
      await back();
      await page.goto(docUrl('nope', 'PLAN.md'));        // unknown thread
      await expect(page.locator('#message')).toContainText('thread');
      const bare = await ctx.make({ cli: 'claude' });    // no slug yet
      await page.goto(docUrl(bare.id, 'IDEA.md'));
      await expect(page.locator('#message')).toHaveText('No IDEA.md in this thread yet');
      await expect(page.getByRole('button', { name: 'Retry' })).toBeHidden();
      await back();
    });

    test('an archived thread lists only the documents on its branch and no #docview panel', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const repo = await planRepo('dark', ['PLAN.md', 'IDEA.md']);
      git(repo, 'add', '.');
      git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'plan');
      git(repo, 'branch', '-M', 'feature');
      await ctx.patch(made.id, (x) => { x.archived = true; x.branch = 'feature'; x.slug = 'dark'; x.project = repo; });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      for (const f of ['IDEA', 'PLAN']) {
        await expect(page.locator('#files a', { hasText: f + '.md' }).first()).toHaveAttribute(
          'href', `/wheelchair/app/doc?thread=${made.id}&file=${f}.md&slug=dark`);
      }
      await expect(page.locator('#files a', { hasText: 'MAP.md' })).toHaveCount(0);
      await expect(page.locator('#docview')).toHaveCount(0);
    });

    test('the page has a Download link and reads a live document through the hub route', async ({ page }) => {
      const made = await liveThread();
      const hit = page.waitForResponse((r) => r.url().includes(`/threads/${made.id}/doc?file=PLAN.md`) && !r.url().includes('download'));
      await page.goto(docUrl(made.id, 'PLAN.md'));
      expect((await hit).status()).toBe(200);
      await expect(page.locator('#content h1')).toHaveText('Dark mode plan');
      await expect(page.getByRole('link', { name: 'Download' })).toHaveAttribute('href', `/wheelchair/api/threads/${made.id}/doc?file=PLAN.md&download=1`);
    });
  });
}

test('Mermaid blocks are drawn in the theme colors; one that cannot be read keeps its source', { tag: '@firefox' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const made = await ctx.make({ cli: 'claude' });
  const repo = await planRepo('dark', []);
  await fs.writeFile(path.join(repo, 'docs/plans/dark/PLAN.md'), [
    '# Diagrams', '', '```mermaid', 'flowchart TD', '  A[An agent stops] --> B{Still<br/>stuck?}',
    '  B -- yes --> C[Press Enter again]', '  B -- no --> D[Work carries on]', '```', '',
    '```mermaid', 'flowchart TD', '  A[never closed', '```', '',
    '```mermaid', 'sequenceDiagram', '  Lead->>Worker: Start', '```', '', '```js', 'const x = 1;', '```', '',
  ].join('\n'));
  await ctx.patch(made.id, (x) => { x.worktree = repo; });
  await fetch(`${ctx.server.url}/api/threads/${made.id}/chat?token=${ctx.server.token}`);
  await page.goto(`${ctx.server.url}/app/doc?thread=${made.id}&file=PLAN.md`);
  const drawings = page.locator('#content .diagram-wrap svg');
  // The first drawing waits for a library of several megabytes, slow to start on a busy machine.
  await expect(drawings).toHaveCount(2, { timeout: 20000 });
  for (const label of ['An agent stops', 'Press Enter again', 'yes', 'no']) await expect(drawings.first()).toContainText(label);
  await expect(drawings.first()).not.toContainText('<br');
  await expect(page.locator('#content pre code')).toHaveText([/A\[never closed/, /const x = 1;/]);
  await noSideScroll(page);
  const fill = () => drawings.first().locator('.node rect').first().evaluate((x) => getComputedStyle(x).fill);
  const before = await fill();
  const light = await page.evaluate(() => window.wcTheme.current().resolvedMode === 'light');
  await page.evaluate((mode) => window.wcTheme.preview(window.wcTheme.acquire(), { mode, preset: 'default', accent: null, custom: [], revision: 1 }), light ? 'dark' : 'light');
  await expect.poll(fill).not.toBe(before);
  await expect(drawings).toHaveCount(2);
});

test('standalone Retry opens the remote plan after discovery without reopening chat', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const record = path.join(ctx.state, 'threads', made.id + '.json');
  const savedSlug = async () => JSON.parse(await fs.readFile(record, 'utf8')).slug;
  const registry = path.join(ctx.state, 'machines.json');
  const machines = JSON.parse(await fs.readFile(registry, 'utf8'));
  machines.remote = { ...machines.hub, name: 'remote', port: ctx.machine.port };
  machines.hub = { ...machines.hub, port: 1 };
  await fs.writeFile(registry, JSON.stringify(machines));
  const slug = 'standalone-remote';
  const href = `docs/plans/${slug}/PLAN.md`;
  await ctx.patch(made.id, t => { t.machine = 'remote'; t.worktree = `/remote/worktrees/project/wc/${made.id}`; });
  await ctx.timedTranscript(made.id, [
    ['human', 'Where is the remote draft?', '2026-01-01T00:00:00.000Z'],
    ['assistant', `[remote draft](${href})`, '2026-01-01T00:01:00.000Z'],
  ]);

  let release;
  const held = new Promise(resolve => { release = resolve; });
  const discoveries = [];
  const reads = [];
  ctx.machine.planReplies.discover = async input => {
    discoveries.push(input);
    await held;
    return { slug };
  };
  ctx.machine.planReplies.list = { files: ['PLAN.md'], status: 'implementing' };
  ctx.machine.planReplies.read = input => {
    reads.push(input);
    return { content: '# Remote draft from the machine\n' };
  };

  try {
    expect(await savedSlug()).toBeFalsy();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect.poll(() => discoveries.length, { timeout: 3000, intervals: [25] }).toBe(1);
    expect(discoveries[0]).toMatchObject({ action: 'discover', thread_id: made.id, project: '/tmp/project' });

    const resolution = res => new URL(res.url()).pathname.endsWith(`/threads/${made.id}/doc-link`);
    const [doc, pending] = await Promise.all([
      page.context().waitForEvent('page'),
      page.context().waitForEvent('response', { predicate: resolution }),
      page.locator('#chat').getByRole('link', { name: 'remote draft' }).click({ modifiers: ['ControlOrMeta'] }),
    ]);
    expect(await pending.json()).toEqual({ pending: true });
    expect(new URL(pending.url()).searchParams.get('path')).toBe(href);
    const retry = doc.getByRole('button', { name: 'Retry' });
    await expect(retry).toBeVisible();
    await expect(doc.locator('#message')).toHaveText('This document is unavailable.');
    await expect(doc.getByRole('link', { name: 'Download' })).toBeHidden();
    expect(await savedSlug()).toBeFalsy();
    expect(reads).toHaveLength(0);

    const canonical = await page.context().newPage();
    await canonical.goto(`${ctx.server.url}/app/doc?thread=${made.id}&file=PLAN.md`);
    await expect(canonical.getByRole('button', { name: 'Retry' })).toBeVisible();
    await page.close();
    release();
    await expect.poll(savedSlug, { timeout: 3000, intervals: [25] }).toBe(slug);

    const [binding] = await Promise.all([doc.waitForResponse(resolution), retry.click()]);
    expect(new URL(binding.url()).searchParams.get('path')).toBe(href);
    expect(binding.status()).toBe(200);
    await expect(doc).toHaveURL(`${ctx.server.url}/app/doc?thread=${made.id}&file=PLAN.md&slug=${slug}`);
    await expect(doc.locator('#content h1')).toHaveText('Remote draft from the machine');
    await expect(retry).toBeHidden();
    expect(reads[0]).toMatchObject({ action: 'read', thread_id: made.id, slug, file: 'PLAN.md' });
    await canonical.getByRole('button', { name: 'Retry' }).click();
    await expect(canonical.locator('#content h1')).toHaveText('Remote draft from the machine');
  } finally {
    release();
  }
});


test('earlier round documents keep their slug through links, downloads and binding', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const repo = await planRepo('first', ['PLAN.md', 'IDEA.md']);
  git(repo, 'add', '.');
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'plan');
  const round = require('./helpers/finished-round').finishedRound();
  round.rounds[0].tips.primary = git(repo, 'rev-parse', 'HEAD').toString().trim();
  await ctx.patch(made.id, t => { t.project = repo; t.worktree = repo; t.slug = null; t.rounds = round.rounds; t.round = round.round; t.cards = round.cards; });
  await page.goto(`${ctx.server.url}/app/doc?thread=${made.id}&file=PLAN.md&slug=first`);
  await expect(page.locator('#content h1')).toHaveText('Dark mode plan');
  await expect(page.locator('#content a', { hasText: 'the map' })).toHaveAttribute('href', `/wheelchair/app/doc?thread=${made.id}&file=MAP.md&slug=first`);
  const download = page.locator('#doc-download');
  await expect(download).toHaveAttribute('href', `/wheelchair/api/threads/${made.id}/doc?file=PLAN.md&download=1&slug=first`);
  const saved = page.waitForEvent('download');
  await download.click();
  expect(await fs.readFile(await (await saved).path(), 'utf8')).toContain('Dark mode plan');
  await page.goto(`${ctx.server.url}/app/doc?owner=${made.id}&path=${encodeURIComponent('docs/plans/first/IDEA.md')}`);
  await expect(page).toHaveURL(new RegExp(`file=IDEA.md&slug=first$`));
  await expect(page.locator('#content h1')).toHaveText('The idea');
});

test('a link from round 1 still opens round 1\'s plan once round 2 has its own', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const repo = await planRepo('first', ['PLAN.md']);
  git(repo, 'add', '.');
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'plan');
  const { beforeRound2, finishedRound, onto } = require('./helpers/finished-round');
  const ask = (t, id, at) => t.cards.push({ id, kind: 'question', session: t.sessions[0].name, fits: 'The plan', question: `Is it right (${id})?`, doc: 'PLAN.md', options: [{ id: 'a', label: 'Yes', consequence: 'Go on' }, { id: 'b', label: 'No', consequence: 'Change it' }], leaning: 'a', why: 'Ready', at, created_at: at, answered: false });
  const open = () => page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const heading = page.locator('#content h1');
  await page.setViewportSize({ width: 1280, height: 800 });
  await ctx.patch(made.id, (t) => { onto(t, beforeRound2()); t.project = repo; t.worktree = repo; });
  await open();
  await page.locator('#files').getByRole('link', { name: 'PLAN.md' }).click();
  await expect(heading).toHaveText('Dark mode plan');
  const opened = page.url();

  await fs.mkdir(path.join(repo, 'docs/plans/second'), { recursive: true });
  await fs.writeFile(path.join(repo, 'docs/plans/second/PLAN.md'), '# Second plan\n');
  await ctx.patch(made.id, (t) => {
    const fixture = finishedRound(); fixture.rounds[0].tips.primary = git(repo, 'rev-parse', 'HEAD').toString().trim();
    ask({ cards: { push: (card) => fixture.cards.splice(fixture.cards.findIndex((c) => c.kind === 'round'), 0, card) }, sessions: t.sessions }, 'q1', '2026-01-01T12:00:00.000Z');
    onto(t, fixture); t.project = repo; t.worktree = repo; t.slug = 'second';
    ask(t, 'q2', '2026-01-03T00:00:00.000Z');
  });
  await page.reload();
  await expect(heading).toHaveText('Dark mode plan');
  for (const [link, title] of [['#card-q1', 'Dark mode plan'], ['#card-q2', 'Second plan'], ['#files', 'Second plan']]) {
    await open();
    await page.locator(link).getByRole('link', { name: /PLAN\.md$/ }).first().click();
    await expect(heading).toHaveText(title);
  }
  expect(opened).toContain('slug=first');
});

test('Files lists the current round, then each finished round folded with its own documents', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const repo = await planRepo('first', ['PLAN.md', 'IDEA.md']);
  git(repo, 'add', '.');
  git(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'plan');
  const { finishedRound, onto } = require('./helpers/finished-round');
  await ctx.patch(made.id, (t) => {
    onto(t, finishedRound());
    t.project = repo; t.worktree = repo; t.rounds[0].tips.primary = git(repo, 'rev-parse', 'HEAD').toString().trim();
    // Round 2's own picture, then enough cards to push the round's divider off the loaded page.
    const at = (i) => new Date(Date.parse('2026-01-03T00:00:00.000Z') + i * 1000).toISOString();
    t.cards.push({ ...t.cards.find((c) => c.id === 'mockup'), id: 'mockup-2', plan: 'second', artifact: 'filters', title: 'Filters', at: at(0), created_at: at(0) });
    for (let i = 1; i <= 60; i++) t.cards.push({ id: `note-${i}`, kind: 'needs', title: `Note ${i}`, body: 'Later', at: at(i), created_at: at(i), answered: true, resolved_by: 'user' });
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const files = page.locator('#files');
  await expect(files.locator('.files-round')).toHaveText('Round 2: Second round · Current');
  await expect(files.locator('.docs-zip')).toHaveCount(0);
  const earlier = files.locator('.files-earlier');
  await expect(earlier.locator('summary')).toHaveText('Round 1: First round');
  await expect(earlier.locator('.file').first()).toBeHidden();
  await earlier.locator('summary').click();
  await expect(earlier.locator('.file')).toHaveText(['IDEA.md', 'PLAN.md', 'artifacts/ · 1 artifact', 'Screen']);
  await expect(files.getByText('Screen')).toHaveCount(1);
  await expect(page.locator('#chat .round-divider')).toHaveCount(0); // not on the loaded page
  await expect(files.locator('.file.graph').first()).toHaveText('Filters');
  await expect(files.getByText('Filters')).toHaveCount(1);
  await expect(earlier.getByRole('link', { name: 'PLAN.md' })).toHaveAttribute('href', `/wheelchair/app/doc?thread=${made.id}&file=PLAN.md&slug=first`);
  // A redraw for another reason keeps the fold open.
  await ctx.patch(made.id, (t) => { t.round.title = 'Search filters'; });
  await expect(files.locator('.files-round')).toHaveText('Round 2: Search filters · Current');
  await expect(earlier.locator('.file').first()).toBeVisible();
  await earlier.getByRole('link', { name: 'PLAN.md' }).click();
  await expect(page.locator('#content h1')).toHaveText('Dark mode plan');
});
