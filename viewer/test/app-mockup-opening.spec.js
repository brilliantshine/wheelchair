'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const { popupFixture } = require('./helpers/mockup-popup');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterAll(async () => { await ctx?.close(); });

test('header opens the set and picture opens one screen', async ({ page }) => {
  const { made } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const opener = page.getByRole('button', { name: 'Mockups', exact: false }).first();
  await opener.click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Tab');
  expect(await dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await expect(dialog.locator('.mockup-board-tile')).toHaveCount(2);
  await expect(dialog.locator('.mockup-board-frame:not([hidden])')).toHaveCount(2);
  await dialog.locator('.mo-rail .mg-item').last().click();
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'two');
  await dialog.locator('.mo-rail .mg-item').first().click();
  await dialog.locator('.mockup-board-frame').first().evaluate((frame) => { frame.dataset.kept = 'yes'; });
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  const transform = await dialog.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform);
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'one', title: 'Poll marker for the canvas', format: 'mockup', width: 390, height: 300 });
  await expect(page.locator('.gallery')).toContainText('Earlier mockups', { timeout: 20000 });
  await expect(dialog.locator('.mockup-board-frame').first()).toHaveAttribute('data-kept', 'yes');
  expect(await dialog.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform)).toBe(transform);
  await dialog.getByRole('button', { name: 'Open screen two' }).click();
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: 'One screen' })).toBeFocused();
  await expect(dialog.locator('.mockup-board')).toHaveCount(0);
  await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#mockups`);
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'one');
});

test('version history keeps All screens only when the version offers it', async ({ page }) => {
  const { made, cards } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  await ctx.patch(made.id, (thread) => {
    const current = thread.gallery.versions[0];
    thread.gallery.versions = [{ ...current, id: 'old', result_id: 'old', members: [cards[0].id] }, current];
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Version history' }).click();
  await dialog.locator('.mo-history-item[data-version="old"]').click();
  await expect(dialog.locator('.mo-views')).toBeHidden();
  await expect(page.frameLocator('.mo-dialog iframe').getByText('First screen')).toBeVisible();
  await dialog.locator('.mo-return').click();
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
});

test('a Files screen carries the newest gallery version containing it', async ({ page }) => {
  const { made, cards } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  await ctx.patch(made.id, (thread) => {
    const current = thread.gallery.versions[0];
    thread.gallery.versions = [{ ...current, id: 'old', result_id: 'old' }, { ...current, members: [cards[1].id] }];
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#files').getByRole('link', { name: 'one', exact: true }).click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.mg-item')).toHaveCount(2);
  await expect(dialog.locator('.mg-item').first()).toHaveAttribute('aria-current', 'true');
  await expect(dialog.locator('.mo-title')).toContainText('Version 1');
});

test('address changes apply the opening view to an already open popup', async ({ page }) => {
  const { made, cards } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate((id) => { location.hash = `mockups-${id}`; }, cards[1].id);
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
  await page.evaluate(() => { location.hash = 'mockups'; });
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'one');
});

test('returning to All screens fits and reveals the selected screen', async ({ page }) => {
  const { made } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  const canvas = dialog.locator('.picture-viewport');
  const fit = await canvas.getAttribute('data-zoom');
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  await dialog.getByRole('button', { name: 'One screen' }).click();
  await dialog.getByRole('button', { name: 'Choose a screen' }).click();
  await dialog.locator('.mo-rail .mg-item').last().click();
  await dialog.getByRole('button', { name: 'All screens' }).click();
  await expect(canvas).toHaveAttribute('data-zoom', fit);
  await expect.poll(() => dialog.locator('.mockup-board-tile.is-selected').evaluate((tile) => {
    const a = tile.getBoundingClientRect(), b = tile.closest('.picture-viewport').getBoundingClientRect();
    return a.left < b.right && a.right > b.left;
  }), { intervals: [50] }).toBe(true);
});
