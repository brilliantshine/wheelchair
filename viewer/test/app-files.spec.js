'use strict';
// The thread page's file sections (docs/plans/thread-sidebar-files, S1, S2, S5 chat card):
// Project documents, Sent to you, the phone Files panel and the `file` chat card.
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterAll(async () => { await ctx?.close(); });

let shots = process.env.FILES_SHOTS;
async function shotDir() { return shots || (shots = await makeTemp('wc-files-shots-')); }

async function seed(extra = {}) {
  const made = await ctx.make({ cli: 'claude' });
  const wt = await makeTemp('wc-files-');
  await fs.mkdir(path.join(wt, 'docs/plans/dark/graphs'), { recursive: true });
  await fs.writeFile(path.join(wt, 'docs/plans/dark/PLAN.md'), '# plan');
  await fs.writeFile(path.join(wt, 'docs/plans/dark/IDEA.md'), '# idea');
  await fs.writeFile(path.join(wt, 'docs/plans/dark/graphs/flow.json'), JSON.stringify({ title: 'Flow', nodes: [], edges: [] }));
  const now = Date.parse('2031-01-01T00:00:00Z');
  const at = (n) => new Date(now + n * 1000).toISOString();
  await ctx.patch(made.id, (t) => {
    t.worktree = wt; t.slug = 'dark';
    t.cards.push(
      { id: 'f1', kind: 'file', title: 'Quarterly report', file: '3-report.pdf', name: 'report.pdf', size: 12 * 1024, created_at: at(1), at: at(1) },
      { id: 'i1', kind: 'image', title: 'Screenshot', file: '4-shot.png', created_at: at(2), at: at(2) },
      { id: 'f2', kind: 'file', title: 'Retracted one', file: '5-gone.pdf', name: 'gone.pdf', size: 5, created_at: at(3), at: at(3), retracted_at: at(4) },
      { id: 'f3', kind: 'file', title: 'Big sheet', file: '6-big.xlsx', name: 'big.xlsx', size: Math.round(3.4 * 1024 * 1024), created_at: at(5), at: at(5) },
    );
  });
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'Flow picture', format: 'graph' });
  if (extra.thread) await ctx.patch(made.id, (t) => Object.assign(t, extra.thread));
  return made;
}

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the right column shows Project documents then Sent to you, newest first', async ({ page }) => {
    const made = await seed();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const side = page.locator('#files');
    await expect(side.locator(':scope > .files-section > h3')).toHaveText(['Project documents', 'Sent to you']);
    const docs = side.locator('.files-section').first();
    await expect(docs.locator('a.file')).toHaveText(['IDEA.md', 'PLAN.md', 'Flow picture']);
    await expect(docs.getByRole('link', { name: 'Download', exact: true })).toHaveCount(2);
    await expect(docs.getByRole('link', { name: 'Download', exact: true }).last()).toHaveAttribute('href', `/wheelchair/api/threads/${made.id}/doc?file=PLAN.md&download=1&slug=dark`);
    await expect(side.getByText('MAP.md')).toHaveCount(0);
    const sent = side.locator('.sent-row');
    await expect(sent.locator('.file-title, a.file')).toHaveText(['Big sheet', 'Screenshot', 'Quarterly report']);
    await expect(sent.nth(0)).toContainText('big.xlsx · 3.4 MB');
    await expect(sent.nth(1)).toContainText('shot.png');
    await expect(sent.nth(2)).toContainText('report.pdf · 12 KB');
    const dl = sent.nth(2).getByRole('link', { name: 'Download' });
    await expect(dl).toHaveAttribute('href', `/wheelchair/api/threads/${made.id}/files/3-report.pdf`);
    await expect(dl).toHaveAttribute('download', 'report.pdf');
    await expect(sent.nth(1).locator('a.file')).not.toHaveAttribute('target', '_blank');
    await expect(side).not.toContainText('Retracted one');
    await expect(side).not.toContainText("This thread's files");
    await page.screenshot({ path: path.join(await shotDir(), 'T3-sidebar.png') });
  });

  test('an archived thread keeps the names and drops the links', async ({ page }) => {
    const made = await seed({ thread: { archived: true, branch: 'gone' } });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const sent = page.locator('#files .sent-row');
    await expect(sent).toHaveCount(3);
    await expect(sent.first()).toContainText('Big sheet');
    await expect(sent.first()).toContainText('Removed when the thread was archived');
    await expect(page.locator('#files .sent-row a')).toHaveCount(0);
    const card = page.locator('#card-f1');
    await expect(card).toBeVisible();
    await expect(card).toContainText('Removed when the thread was archived');
    await expect(card.getByRole('link', { name: 'Download' })).toHaveCount(0);
  });

  test('a card from before an import is not listed', async ({ page }) => {
    const made = await seed({ thread: { imported: { at: '2031-01-01T00:00:03Z', history: [] } } });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const sent = page.locator('#files .sent-row');
    await expect(sent.locator('.file-title')).toHaveText(['Big sheet']);
  });

  test('the file chat card shows name and size with a Download button', async ({ page }) => {
    const made = await seed();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const card = page.locator('#card-f1');
    await expect(card.locator('h3')).toHaveText('Quarterly report');
    await expect(card).toContainText('report.pdf · 12 KB');
    await expect(card.getByRole('link', { name: 'Download' })).toHaveAttribute('href', `/wheelchair/api/threads/${made.id}/files/3-report.pdf`);
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the Files button opens a panel with both sections, every link 44px tall', { tag: '@firefox' }, async ({ page }) => {
    const made = await seed();
    await ctx.timedTranscript(made.id, Array.from({ length: 60 }, (_, i) => ['human', `message ${i}`, new Date(Date.UTC(2030, 0, 1, 0, i)).toISOString()]));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const button = page.getByRole('button', { name: 'Files', exact: true });
    const menuToggle = page.locator('#head-menu-toggle');
    await expect(menuToggle).toBeVisible();
    await expect(button).toBeVisible();
    await expect(page.locator('#files')).toBeHidden();
    const panel = page.locator('#files-panel');
    await expect(panel).toBeHidden();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    await button.click();
    await expect(page.locator('#files-sheet')).toBeVisible();
    await expect(panel.locator(':scope > .files-section > h3')).toHaveText(['Project documents', 'Sent to you']);
    await expect(panel.locator('.sent-row')).toHaveCount(3);
    await page.screenshot({ path: path.join(await shotDir(), 'T3-phone-panel.png') });
    for (const a of await panel.locator('a').all()) {
      expect(Math.round((await a.boundingBox()).height)).toBeGreaterThanOrEqual(44);
    }
    await page.locator('#files-close').click();
    await expect(panel).toBeHidden();
    await button.click();
    await page.locator('.files-sheet-backdrop').click({ position: { x: 2, y: 2 } });
    await expect(panel).toBeHidden();
    await button.click();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await button.click();
    await panel.getByRole('link', { name: 'PLAN.md' }).click();
    await expect(page).toHaveURL(/\/app\/doc\?/);
  });

  test('an image opens over the Files sheet and closing returns to it', async ({ page }) => {
    const made = await seed();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: 'Files', exact: true }).click();
    const link = page.locator('#files-panel').getByRole('link', { name: 'Screenshot', exact: true });
    await link.click();
    const popup = page.getByRole('dialog', { name: 'Screenshot' });
    await expect(popup).toBeVisible();
    await popup.getByRole('heading', { name: 'Screenshot' }).click(); // focus stays in the popup, so Escape closes only it
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    await expect(page.locator('#files-sheet')).toBeVisible();
    await expect(link).toBeFocused();
  });

  test('no files, no button', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    // A new thread: Your copy has nothing to try, so it adds no button either.
    let gets = 0;
    await page.route('**/api/threads/*/try', (route) => { gets += 1; return route.fulfill({ json: { version: 'v1', state: 'none', target_available: true, nothing_new: true, refused: null, kept: [], last: null } }); });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#head')).toBeVisible();
    await expect.poll(() => gets).toBeGreaterThan(0);
    await expect(page.locator('#files-toggle')).toBeHidden();
  });
});
