'use strict';
// A thread's graphs (app-cutover Spec 4): the right column's picture list, the full-size
// picture page, aside graphs, and the phone strip.
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { makeTemp } = require('../../test-support/run-dir');
const { startWorld, signIn } = require('./helpers/app-threads-world');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {}); });

async function seed() {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'flow.json'), JSON.stringify({ title: 'Flow', nodes: [], edges: [] }));
  await fs.writeFile(path.join(dir, 'flow.html'), '<p id="proof">Static proof</p>');
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'Flow first', format: 'graph' });
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'Flow latest', format: 'form' });
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'Flow static', format: 'html' });
  return made;
}

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the right column lists each picture file once, opens it in the same tab, and Back returns', async ({ page }) => {
    const made = await seed();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const links = page.locator('#files a.file.graph');
    await expect(links).toHaveText(['Flow latest', 'Flow static']);
    await expect(links.first()).not.toHaveAttribute('target', /.+/);
    await links.first().click();
    await expect(page).toHaveURL(/\/app\/picture\?thread=.*&card=/);
    await expect(page.locator('#picture-title')).toHaveText('Flow latest');
    await expect(page.getByText('This artifact could not be drawn')).toBeVisible();
    await page.getByRole('link', { name: /Back to thread/ }).click();
    await expect(page).toHaveURL(new RegExp(`/app/thread\\?id=${made.id}`));
    await page.locator('#files a.file.graph').nth(1).click();
    await expect(page.locator('#picture-title')).toHaveText('Flow static');
    await expect(page.locator('iframe.picture-frame')).toHaveAttribute('sandbox', '');
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/app/thread\\?id=${made.id}`));
  });

  test('a diagram card opens full size for every format', async ({ page }) => {
    const made = await seed();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const open = page.getByRole('link', { name: 'Open full size' });
    await expect(open).toHaveCount(3);
    await expect(open.first()).not.toHaveAttribute('target', /.+/);
  });

  test('an aside graph is listed after the pictures and opens', async ({ page }) => {
    const made = await seed();
    const quote = 'Q'.repeat(60);
    await ctx.patch(made.id, (t) => {
      t.asides.push({ id: 'a1', number: 1, anchor: { message_id: 'm', start: 0, end: 60, quote }, action: 'draw', status: 'open', pending: [], turn: null, failed: null, created_at: new Date().toISOString(), history: [{ kind: 'ask', text: 'x' }, { kind: 'ask', reply: 'r', graph: path.join(ctx.state, 'aside.json') }] });
    });
    // The aside route asks the model settings, which the test world has none of; serve the aside as the hub would.
    const graphPath = path.join(ctx.state, 'aside.json');
    await page.route('**/api/threads/*/asides/a1', (route) => route.fulfill({ json: { id: 'a1', anchor: { quote }, history: [{ kind: 'ask', text: 'x' }, { kind: 'ask', reply: 'r', graph: graphPath }] } }));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    // The chat payload carries the graphs list (brief); the aside GET above stands in for the hub route, which asks model settings the test world lacks.
    const chat = await page.evaluate((id) => fetch('/wheelchair/api/threads/' + id + '/chat').then((r) => r.json()), made.id);
    expect(chat.asides[0].graphs).toEqual([{ entry: 1, path: graphPath }]);
    const aside = page.locator('#files a.file.graph').last();
    await expect(aside).toHaveText('Aside: ' + 'Q'.repeat(40));
    await aside.click();
    await expect(page).toHaveURL(/aside=a1&entry=1/);
    await expect(page.locator('#picture-title')).toHaveText('Aside: ' + 'Q'.repeat(40));
    await expect(page.locator('iframe.picture-frame')).toHaveAttribute('src', /\/wheelchair\/\?path=/);
    await expect(page.locator('iframe.picture-frame')).toHaveAttribute('title', 'Aside artifact');
    await expect(page.getByRole('link', { name: /Back to thread/ })).toHaveAttribute('href', `/wheelchair/app/thread?id=${made.id}`);
  });

  test('an unknown card, aside or entry shows a message and the back link', async ({ page }) => {
    const made = await seed();
    for (const q of ['card=nope', 'aside=nope&entry=0']) {
      await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&${q}`);
      await expect(page.locator('#message')).toBeVisible();
      await expect(page.getByRole('link', { name: /Back to thread/ })).toHaveAttribute('href', `/wheelchair/app/thread?id=${made.id}`);
    }
    await page.goto(`${ctx.server.url}/app/picture?thread=nope&card=x`);
    await expect(page.locator('#message')).toContainText('not found');
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('the Files button opens a panel that lists the pictures', async ({ page }) => {
    const made = await seed();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#files-panel')).toBeHidden();
    await page.locator('#head-menu-toggle').click();
    await page.getByRole('button', { name: 'Files', exact: true }).click();
    const panel = page.locator('#files-panel');
    await expect(panel.getByRole('link', { name: 'Flow latest' })).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Flow static' })).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Flow first' })).toHaveCount(0);
  });
});

// Canonical `artifact` cards live under artifacts/; legacy `diagram` cards under graphs/. A plan can
// hold both, with the same basename, and neither may stand in for the other.
const timeline = (text) => JSON.stringify({ form: 'timeline', explanation: text, events: [{ when: 'Now', label: 'Step' }] });
const boxes = (label) => JSON.stringify({ schema: 1, title: label, source: 'router', source_detail: null, explanation: null, groups: [], edges: [],
  nodes: [{ id: 'only', label, kind: 'step', exclusive: false, ref: null, note: null, graph: null, x: 0, y: 0 }] });
async function seedDirs(dirs) {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  for (const [dir, files] of Object.entries(dirs)) {
    const folder = path.join(worktree, 'docs/plans/dark', dir); await fs.mkdir(folder, { recursive: true });
    for (const [name, body] of Object.entries(files)) await fs.writeFile(path.join(folder, name), body);
  }
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  return made;
}

test.describe('artifact cards', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('every format draws from artifacts/, styled as an artifact card, inline and full size', async ({ page }) => {
    const made = await seedDirs({ artifacts: {
      'flow.json': boxes('NewBox'), 'steps.json': timeline('Canonical form'),
      'page.html': '<p id="proof">Canonical html</p>', 'home.html': '<p id="proof">Canonical mockup</p>',
    } });
    const graph = await ctx.post(made.id, { kind: 'artifact', plan: 'dark', artifact: 'flow', title: 'A graph' });
    const form = await ctx.post(made.id, { kind: 'artifact', plan: 'dark', artifact: 'steps', title: 'A form', format: 'form' });
    await ctx.post(made.id, { kind: 'artifact', plan: 'dark', artifact: 'page', title: 'A page', format: 'html' });
    await ctx.post(made.id, { kind: 'artifact', plan: 'dark', artifact: 'home', title: 'A mockup', format: 'mockup', width: 390, height: 844 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const cards = page.locator('.card-artifact');
    await expect(cards).toHaveCount(4);
    await expect(page.locator('.card-diagram')).toHaveCount(0);
    await expect(cards.first()).toHaveCSS('padding-top', '0px');
    await expect(cards.first()).toHaveCSS('overflow-x', 'clip');
    await expect(page.frameLocator('iframe.diagram[title="A graph"]').locator('g.node[data-id="only"]')).toContainText('NewBox');
    await expect(cards.getByText('Canonical form')).toBeVisible();
    await expect(page.frameLocator('iframe[title="A page"]').locator('#proof')).toHaveText('Canonical html');
    await expect(page.frameLocator('.card-artifact iframe.mockup-frame').locator('#proof')).toHaveText('Canonical mockup');
    await expect(page.locator('#files').getByText('artifacts/ \u00b7 4 artifacts')).toBeVisible();

    await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${graph.id}`);
    await expect(page.frameLocator('iframe.picture-frame').locator('g.node[data-id="only"]')).toContainText('NewBox');
    await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${form.id}`);
    await expect(page.locator('#picture .diagram-form')).toContainText('Canonical form');
  });

  test('the same basename in graphs/ and artifacts/ is two files, each drawn from its own directory', async ({ page }) => {
    const made = await seedDirs({ graphs: { 'flow.json': timeline('Old copy') }, artifacts: { 'flow.json': timeline('New copy') } });
    const old = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'Old flow', format: 'form' });
    await ctx.post(made.id, { kind: 'artifact', plan: 'dark', artifact: 'flow', title: 'New flow', format: 'form' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#files a.file.graph')).toHaveText(['Old flow', 'New flow']);
    await expect(page.locator('.card-diagram')).toContainText('Old copy');
    await expect(page.locator('.card-artifact')).toContainText('New copy');
    await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${old.id}`);
    await expect(page.locator('#picture .diagram-form')).toContainText('Old copy');
  });

  test('one artifact is counted in the singular', async ({ page }) => {
    const made = await seedDirs({ artifacts: { 'steps.json': timeline('Only one') } });
    await ctx.post(made.id, { kind: 'artifact', plan: 'dark', artifact: 'steps', title: 'Solo', format: 'form' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#files').getByText('artifacts/ \u00b7 1 artifact', { exact: true })).toBeVisible();
  });

  test('an archived thread keeps each card in its own directory, and a URL without dir means graphs/', async ({ page }) => {
    const repo = await makeTemp('wc-archived-dirs-');
    try {
      const git = (...args) => require('node:child_process').execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' });
      git('init', '-q', '-b', 'wc/gone');
      git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't');
      const parent = (label) => JSON.stringify({ ...JSON.parse(boxes(label)), nodes: [{ ...JSON.parse(boxes(label)).nodes[0], graph: 'child' }] });
      for (const [dir, word] of [['graphs', 'Old'], ['artifacts', 'New']]) {
        const folder = path.join(repo, 'docs/plans/dark', dir); await fs.mkdir(folder, { recursive: true });
        await fs.writeFile(path.join(folder, 'flow.json'), parent(word + 'Parent'));
        await fs.writeFile(path.join(folder, 'child.json'), boxes(word + 'Child'));
        await fs.writeFile(path.join(folder, 'steps.json'), timeline(word + ' form'));
        await fs.writeFile(path.join(folder, 'page.html'), `<p id="proof">${word} html</p>`);
      }
      git('add', '-A'); git('commit', '-q', '-m', 'both');
      const made = await ctx.make({ cli: 'claude' });
      for (const [kind, field, word] of [['diagram', 'graph', 'Old'], ['artifact', 'artifact', 'New']]) {
        // Posted with no worktree files, so the legacy card is stored as it was sent.
        await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'steps', title: word + ' steps', format: 'form' });
        await ctx.patch(made.id, (t) => { const c = t.cards[t.cards.length - 1]; delete c.graph; c.kind = kind; c[field] = 'steps'; });
        await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'page', title: word + ' page', format: 'html' });
        await ctx.patch(made.id, (t) => { const c = t.cards[t.cards.length - 1]; delete c.graph; c.kind = kind; c[field] = 'page'; });
      }
      await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'Old flow' });
      await ctx.post(made.id, { kind: 'artifact', plan: 'dark', artifact: 'flow', title: 'New flow' });
      await ctx.patch(made.id, (t) => { t.archived = true; t.branch = 'wc/gone'; t.slug = 'dark'; t.project = repo; });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(page.locator('.card-diagram').first()).toContainText('Artifact kept on branch wc/gone');
      await expect(page.locator('.card-diagram').first()).toContainText('Old form');
      await expect(page.locator('.card-artifact').first()).toContainText('New form');
      for (const [word, dir] of [['Old', 'graphs'], ['New', 'artifacts']]) {
        const f = page.locator(`iframe[title="${word} page"]`);
        await expect(f).toHaveAttribute('src', new RegExp(`/artifact-html\\?file=page\\.html&dir=${dir}$`));
        await expect(page.frameLocator(`iframe[title="${word} page"]`).locator('#proof')).toHaveText(word + ' html');
      }

      for (const [word, dir] of [['Old', 'graphs'], ['New', 'artifacts']]) {
        await expect(page.locator(`iframe[title="${word} flow"]`)).toHaveAttribute('src', new RegExp(`&file=flow\\.json&dir=${dir}$`));
        await expect(page.frameLocator(`iframe[title="${word} flow"]`).locator('g.node[data-id="only"]')).toContainText(word + 'Parent');
      }

      // The standalone viewer: the parent box and then its child both come from the one directory.
      for (const [query, word] of [['', 'Old'], ['&dir=artifacts', 'New'], ['&dir=graphs', 'Old']]) {
        await page.goto(`${ctx.server.url}/?archive=${made.id}&file=flow.json${query}`);
        const box = page.locator('svg#canvas g.node[data-id="only"]');
        await expect(box).toContainText(word + 'Parent');
        await box.locator('.open-child').first().dispatchEvent('pointerup');
        await expect(box).toContainText(word + 'Child');
      }
    } finally { await fs.rm(repo, { recursive: true, force: true }); }
  });
});
