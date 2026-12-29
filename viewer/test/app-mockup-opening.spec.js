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
    thread.gallery.versions = [{ ...current, id: 'old', result_id: 'old', members: [cards[0].id] }, { ...current, id: 'both', result_id: 'both' }, current];
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'Version history' }).click();
  await dialog.locator('.mo-history-item[data-version="both"]').click();
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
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
  await dialog.locator('.picture-viewport').focus();
  await page.evaluate((id) => { location.hash = `mockups-${id}`; }, cards[1].id);
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Move', exact: true })).toBeFocused();
  await page.evaluate(() => { location.hash = 'mockups'; });
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'one');
  await page.evaluate((id) => { history.pushState(null, '', '#mockups-' + id); history.pushState(null, '', '#mockups'); }, cards[1].id);
  await page.goBack();
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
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

test('an alias opens its screen in the containing set', async ({ page }) => {
  const { made } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  const duplicate = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'two', title: 'Older copy', format: 'mockup', width: 390, height: 300 });
  await ctx.patch(made.id, (thread) => { thread.gallery.versions[0].label = 'Agreed mockups'; });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#mockups-${duplicate.id}`);
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.mo-rail .mg-item')).toHaveCount(2);
  await expect(dialog.locator('.mo-rail .mg-item').last()).toHaveAttribute('aria-current', 'true');
});

test('Open this version selects its first screen rather than the changed screen', async ({ page }) => {
  const { made, cards } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  await ctx.patch(made.id, (thread) => {
    const at = new Date(Date.now() + 1000).toISOString();
    const version = thread.gallery.versions[0];
    const old = { ...version, id: 'old', result_id: 'old', members: [cards[0].id] };
    Object.assign(version, { baseline: 'known', prev_version_id: 'old', reply_id: 'reply', delta: { added: [cards[1].id], removed: [], reordered: true, order: cards.map((c) => c.id) } });
    thread.gallery.versions = [old, version];
    thread.gallery.replies = [{ id: 'reply', version_id: 'v1', result_id: 'r1', accepted_at: at, seq: 1, kind: 'mixed', caption: 'Changed the second screen.', reply_to: null, notes: {} }];
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Open this version' }).click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'one');
});

test('toolbar and board follow the viewport layout', async ({ page }) => {
  const { made } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  for (const selector of ['.mo-prev', '.mo-next', '.mo-name']) await expect(dialog.locator(selector)).toBeHidden();
  await expect(dialog.locator('.mockup-board-picture').first()).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await page.setViewportSize({ width: 900, height: 800 });
  const views = await dialog.locator('.mo-views').boundingBox();
  const zoom = await dialog.locator('.mo-zoom').boundingBox();
  expect(Math.abs(views.y - zoom.y)).toBeLessThan(2);
  await dialog.getByRole('button', { name: 'One screen' }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  const next = await dialog.locator('.mo-next').boundingBox();
  const switchBox = await dialog.locator('.mo-views').boundingBox();
  expect(switchBox.x - next.x - next.width).toBeLessThanOrEqual(12);
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.getByRole('button', { name: 'All screens' }).click();
  const label = dialog.locator('.mockup-board-control').first().locator('.mockup-board-subline');
  const right = await label.boundingBox();
  const mark = await label.locator('.mockup-board-selected').boundingBox();
  expect(Math.abs(mark.x + mark.width - right.x - right.width)).toBeLessThan(1);
});

test('phone swipe glides to the same screen as reduced motion', async ({ page }) => {
  const { made } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  const canvas = dialog.locator('.picture-viewport');
  const box = await canvas.boundingBox();
  const swipe = async () => {
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.25, box.y + box.height * 0.5, { steps: 5 });
    await page.mouse.up();
  };
  await swipe();
  await expect.poll(() => dialog.locator('.picture-stage.mockup-board-settling').count(), { intervals: [20] }).toBe(1);
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'two');
  await expect(dialog.locator('.picture-stage.mockup-board-settling')).toHaveCount(0);
  const normal = await canvas.getAttribute('data-tx');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  await swipe();
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'two');
  await expect(dialog.locator('.picture-stage.mockup-board-settling')).toHaveCount(0);
  expect(Number(await canvas.getAttribute('data-tx'))).toBeCloseTo(Number(normal), 1);
});

test('a shrinking set returns canvas focus to the dialog', async ({ page }) => {
  const { made, cards } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await dialog.locator('.picture-viewport').focus();
  await ctx.patch(made.id, (thread) => { thread.gallery.versions[0].members = [cards[0].id]; });
  await expect(dialog.getByRole('button', { name: 'Move', exact: true })).toBeFocused({ timeout: 20000 });
  await expect(page.frameLocator('.mo-dialog iframe').getByText('First screen')).toBeVisible();
});

test('an address-named screen is revealed on a tall set when returning to All screens', async ({ page }) => {
  const { made, cards } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  for (let i = 0; i < 20; i += 1) {
    cards.push(await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'two', title: `Tall set ${i}`, format: 'mockup', width: 390, height: 1800 }));
  }
  await ctx.patch(made.id, (thread) => { thread.gallery.versions[0].members = cards.map((card) => card.id); });
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  const board = dialog.locator('.picture-viewport');
  const last = dialog.locator('.mockup-board-tile').last();
  await expect(last).toHaveCount(1);
  const visible = () => last.evaluate((tile) => {
    const a = tile.getBoundingClientRect(), b = tile.closest('.picture-viewport').getBoundingClientRect();
    return a.top < b.bottom && a.bottom > b.top;
  });
  expect(await visible()).toBe(false);
  await page.evaluate((id) => { location.hash = `mockups-${id}`; }, cards.at(-1).id);
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: 'All screens' }).click();
  await expect(board).toBeVisible();
  await expect(last).toHaveClass(/is-selected/);
  await expect.poll(visible, { intervals: [50] }).toBe(true);
});
