'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async () => { await ctx.reset(); });
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
test.afterAll(async () => { await ctx?.close(); });

async function seed(state, extra = []) {
  const { id } = await ctx.make({ cli: 'claude' });
  await ctx.patch(id, (t) => {
    t.cards.push({ id: 'postverify1', kind: 'post_verify', state, created_at: '2026-01-01T00:00:00Z', ...extra[0] });
    for (const card of extra.slice(1)) t.cards.push(card);
  });
  return id;
}
async function open(page, id) { await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/thread?id=${id}`); }
for (const [name, viewport] of [['mobile', { width: 390, height: 844 }], ['desktop', { width: 1024, height: 768 }]]) {
  test.describe(name, () => {
    test.use({ viewport });
    test('running and Skip transition', async ({ page }) => {
      const id = await seed('running');
      let release;
      const pending = new Promise((resolve) => { release = resolve; });
      await page.route('**/cards/postverify1/press', async (route) => {
        await pending;
        await ctx.patch(id, (t) => { t.cards.find((c) => c.id === 'postverify1').state = 'skipped'; });
        await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
      });
      await open(page, id);
      const card = page.locator('#card-postverify1');
      await expect(card.locator('.post-verify-dot')).toBeVisible();
      await expect(card.locator('.eyebrow')).toHaveText('Post-verification');
      await expect(card.getByRole('heading')).toHaveText('Post-verification running');
      await expect(card).toContainText('An agent is trying the “Check it yourself” steps. Done is waiting for it to finish.');
      await expect(card).toContainText('Skip the check and mark Done now.');
      await page.screenshot({ path: `/tmp/post-verify-${name}-running.png` });
      await card.getByRole('button', { name: 'Skip', exact: true }).click();
      await expect(card.getByRole('button', { name: 'Skipping…' })).toBeDisabled();
      await page.evaluate(() => { window.__finishedSeen = false; new MutationObserver(() => { if (document.body.textContent.includes('Post-verification finished')) window.__finishedSeen = true; }).observe(document.body, { childList: true, subtree: true, characterData: true }); });
      release();
      await expect(card.getByRole('heading')).toHaveText('Post-verification skipped');
      await expect(card.getByRole('button')).toHaveCount(0);
      expect(await page.evaluate(() => window.__finishedSeen)).toBe(false);
      await page.screenshot({ path: `/tmp/post-verify-${name}-skipped.png` });
    });
    test('finished precedes Done and Check it yourself', async ({ page }) => {
      const id = await seed('finished', [{},
        { id: 'done1', kind: 'done', title: 'Built', can_do: ['Use it'], left_as_is: [], pr_url: 'https://github.com/x/y/pull/1', created_at: '2026-01-01T00:00:01Z' },
        { id: 'check1', kind: 'check', update: 'Try it', steps: [], created_at: '2026-01-01T00:00:02Z' }]);
      await open(page, id);
      const card = page.locator('#card-postverify1');
      await expect(card).toHaveClass(/post-verify-settled/);
      await expect(card.getByRole('heading')).toHaveText('Post-verification finished');
      await expect(card.getByRole('button')).toHaveCount(0);
      await expect(page.locator('#card-done1')).toBeVisible();
      await expect(page.locator('#card-check1')).toBeVisible();
      expect(await page.locator('#chat > .card').evaluateAll((nodes) => nodes.map((n) => n.id))).toEqual(expect.arrayContaining(['card-postverify1', 'card-done1', 'card-check1']));
      expect(await card.evaluate((n) => !!(n.compareDocumentPosition(document.querySelector('#card-done1')) & Node.DOCUMENT_POSITION_FOLLOWING))).toBe(true);
      await page.screenshot({ path: `/tmp/post-verify-${name}-finished.png` });
    });
    test('withdrawn card has no Skip', async ({ page }) => {
      const id = await seed('running', [{ retracted_at: '2026-01-02T00:00:00Z', retracted_note: 'No longer needed' }]);
      await open(page, id);
      const card = page.locator('#card-postverify1');
      await expect(card).toContainText('Withdrawn · No longer needed');
      await expect(card.getByRole('button')).toHaveCount(0);
    });
    for (const settled of ['finished', 'skipped']) {
      test(`withdrawn ${settled} card retains its result and reason`, async ({ page }) => {
        const id = await seed(settled, [{ retracted_at: '2026-01-02T00:00:00Z', retracted_note: 'Dropped reopened work' }]);
        await open(page, id);
        const card = page.locator('#card-postverify1');
        await expect(card).toHaveClass(/is-retracted/);
        await expect(card).toHaveClass(/post-verify-settled/);
        await expect(card.getByRole('heading')).toHaveText(`Post-verification ${settled}`);
        await expect(card).toContainText('Withdrawn · Dropped reopened work');
        await expect(card.getByRole('button')).toHaveCount(0);
      });
    }
  });
}
