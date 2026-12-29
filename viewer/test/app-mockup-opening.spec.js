'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const { popupFixture, splitFixture } = require('./helpers/mockup-popup');
const fs = require('node:fs/promises');
const path = require('node:path');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await ctx?.close(); });

test('header opens the set and picture opens one screen', async ({ page }) => {
  const { made, cards } = await popupFixture(ctx, page, '<h1>First screen</h1>');
  let release, requests = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route(`**/mockups/${cards[1].id}/download`, async (route) => { requests++; await gate; await route.continue(); });
  await page.clock.install();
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
  await expect(dialog.locator('.mockup-board-tile').last()).toContainText('Loading…');
  await expect.poll(() => requests, { intervals: [50] }).toBe(2);
  release();
  await expect(dialog.locator('.mockup-board-frame:not([hidden])')).toHaveCount(2);
  const loadedRequests = requests;
  await page.clock.runFor(15000);
  expect(requests).toBe(loadedRequests);
  await dialog.locator('.mo-rail .mg-item').last().click();
  await expect(dialog.getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'two');
  await dialog.locator('.mo-rail .mg-item').first().click();
  const openButton = dialog.getByRole('button', { name: 'Open screen two' });
  expect((await openButton.boundingBox()).height).toBe(44);
  await dialog.locator('.mockup-board-frame').first().evaluate((frame) => { frame.dataset.kept = 'yes'; });
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  expect((await openButton.boundingBox()).height).toBe(44);
  const transform = await dialog.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform);
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'one', title: 'Poll marker for the canvas', format: 'mockup', width: 390, height: 300 });
  await expect(page.locator('.gallery')).toContainText('Earlier mockups', { timeout: 20000 });
  await expect(dialog.locator('.mockup-board-frame').first()).toHaveAttribute('data-kept', 'yes');
  expect(await dialog.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform)).toBe(transform);
  await dialog.locator('.mockup-board-tile').nth(1).locator('.mockup-board-picture').click();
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
  const nextPicture = dialog.locator('.mockup-board-tile').nth(1).locator('.mockup-board-picture');
  const nextBox = await nextPicture.boundingBox(), canvasBox = await canvas.boundingBox();
  expect(nextBox.x).toBeLessThan(canvasBox.x + canvasBox.width);
  expect(nextBox.x + nextBox.width).toBeGreaterThan(canvasBox.x + canvasBox.width);
  await expect(dialog.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  await dialog.getByRole('button', { name: 'Zoom out' }).click();
  await expect(canvas).toHaveAttribute('data-zoom', fit);
  await expect(dialog.getByRole('button', { name: 'Zoom out' })).toBeDisabled();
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

for (const change of ['retracted_at', 'replaced']) {
  test(`a ${change} comparison row leaves both open snapshots intact`, async ({ page }) => {
    const { made } = await splitFixture(ctx).setupSplit(page);
    await page.clock.install();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const group = page.locator('.mgroup-comparison').first();
    await expect(group.locator('.mockup-preview-link')).toBeAttached();
    await group.locator('.comparison-open').click();
    const dialog = page.locator('.mo-dialog');
    await expect(dialog.locator('.mockup-split img')).toBeVisible();
    await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
    await ctx.patch(made.id, thread => { thread.comparison_groups[0][change] = change === 'replaced' ? true : new Date().toISOString(); });
    await page.clock.runFor(5000);
    await expect(page.locator('.mgroup-comparison')).toHaveCount(1);
    await expect(dialog.locator('.mockup-split img')).toBeVisible();
    await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
    await expect(dialog.locator('.mp-veil')).toBeHidden();
    await expect(dialog.locator('.mockup-split-status')).toBeHidden();
  });
}

test('an unpaired fixed entry remains unpaired after a mockup appears', async ({ page }) => {
  const { setupSplit, publishComparison } = splitFixture(ctx);
  const { made, cards, image } = await setupSplit(page);
  await publishComparison(made, cards[0].id, image, 'gained', { width: 1200, height: 680 }, [
    { id: 'gained', screen: 'Gained mockup', screenshot: { file: '0-wc-comparison-gained-extra.png', width: 1200, height: 680 } },
  ]);
  await page.clock.install();
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const group = page.locator('.mgroup-comparison').filter({ hasText: 'Gained mockup' });
  await expect(group.locator('.mockup-preview-link')).toBeAttached();
  await group.locator('.comparison-open').click();
  const dialog = page.locator('.mo-dialog');
  await dialog.getByRole('button', { name: 'Next', exact: false }).click();
  await expect(dialog.getByText('No mockup for this screen.')).toBeVisible();
  await ctx.patch(made.id, thread => {
    const group = thread.comparison_groups.find(row => row.entries.some(entry => entry.id === 'gained'));
    group.entries[1].mockup = structuredClone(group.entries[0].mockup);
  });
  await page.clock.runFor(5000);
  await expect(dialog.getByText('No mockup for this screen.')).toBeVisible();
  await dialog.getByRole('button', { name: 'All screens' }).click();
  await expect(dialog.locator('.mockup-board-tile').filter({ hasText: 'No mockup for this screen.' })).toBeVisible();
  await page.keyboard.press('Escape');
  await group.getByRole('button', { name: /Gained mockup/ }).click();
  await expect(group.locator('.mockup-preview-link')).toBeAttached();
  await group.locator('.mockup-preview-link').click();
  await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
});

test('opening an already archived legacy card uses the kept mockup without the built file', async ({ page }) => {
  const { made, image } = await splitFixture(ctx).setupSplit(page);
  const filename = '1-archived-before-open.png';
  const legacy = path.join(path.dirname(image), filename);
  await fs.copyFile(image, legacy);
  const card = await ctx.post(made.id, { kind: 'image', path: legacy, title: 'Archived first', mockup: { artifact: 'route', width: 1200, height: 680 } });
  await ctx.patch(made.id, thread => { thread.archived = true; thread.branch = 'HEAD'; thread.kept_files = []; });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const pair = page.locator(`[data-card="${card.id}"]`);
  await expect(pair).toContainText('Image removed when the thread was archived');
  await pair.locator('.mockup-preview-link').click();
  await expect(page.locator('.mo-dialog iframe')).toBeVisible();
  await expect(page.locator('.mo-dialog .mockup-split')).toHaveCount(0);
});

test.describe('built image withdrawal while loading', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a late built image cannot hide its withdrawal', async ({ page }) => {
    const { made, filename } = await splitFixture(ctx).setupSplit(page);
    await page.clock.install();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const group = page.locator('.mgroup-comparison').first();
    await expect(group.locator('.mockup-preview-link')).toBeAttached();
    await expect.poll(() => group.locator('.comparison-image').evaluate(img => img.naturalWidth), { intervals: [50] }).toBeGreaterThan(0);
    let release, arrive;
    const held = new Promise(resolve => { arrive = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(`**/files/${filename}*`, async route => { const response = await route.fetch(); arrive(); await gate; await route.fulfill({ response }); });
    await group.locator('.comparison-open').click();
    await held;
    const dialog = page.locator('.mo-dialog');
    const image = dialog.locator('.mockup-split img');
    await image.evaluate(img => img.addEventListener('load', () => { img.dataset.loaded = 'yes'; }, { once: true }));
    await ctx.patch(made.id, thread => { thread.cards.find(card => card.file === filename).retracted_at = new Date().toISOString(); });
    await page.clock.runFor(5000);
    await expect(dialog.locator('.mockup-split-half').first()).toContainText('Built image unavailable.');
    release();
    await expect(image).toHaveAttribute('data-loaded', 'yes');
    await expect(image).toBeHidden();
    await expect(dialog.locator('.mockup-split-status')).toHaveText('Built image unavailable.');
    await expect(dialog.locator('.mockup-split-status')).toBeVisible();
  });
});


test.describe('legacy preview loading', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  for (const status of [404, 500]) {
    test(`legacy preview handles ${status} while keeping a draft`, async ({ page }) => {
      const { made, image } = await splitFixture(ctx).setupSplit(page);
      const legacy = path.join(path.dirname(image), `1-failure-${status}.png`);
      await fs.copyFile(image, legacy);
      const card = await ctx.post(made.id, { kind: 'image', path: legacy, title: 'Failure preview', mockup: { artifact: 'route', width: 1200, height: 680 } });
      let release, arrive, requests = 0;
      const held = new Promise(resolve => { arrive = resolve; });
      const gate = new Promise(resolve => { release = resolve; });
      let releaseRetry, retryArrived;
      const retryGate = new Promise(resolve => { releaseRetry = resolve; });
      const retryHeld = new Promise(resolve => { retryArrived = resolve; });
      await page.route('**/artifact-html?**', async route => {
        requests += 1;
        if (requests === 1) { arrive(); await gate; await route.fulfill({ status, body: 'failure' }); }
        else if (requests === 2 && status === 500) await route.fulfill({ status, body: 'failure' });
        else if (requests === 3 && status === 500) { retryArrived(); await retryGate; await route.continue(); }
        else await route.continue();
      });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await held;
      const pair = page.locator(`[data-card="${card.id}"]`);
      const frame = pair.locator('.mockup-box');
      const height = await frame.evaluate(node => node.getBoundingClientRect().height);
      await pair.getByRole('button', { name: 'Comment on a spot' }).click();
      await pair.locator('.spot-layer').click({ position: { x: 30, y: 30 } });
      await pair.locator('.spot-text').fill('Keep this draft');
      const cardHeight = await pair.evaluate(node => node.getBoundingClientRect().height);
      release();
      await expect(pair.getByText(status === 404 ? 'Mockup not found' : 'Mockup unavailable.')).toBeVisible();
      if (status === 404) await expect(pair.locator('.mockup-preview-link')).toHaveCount(0);
      else {
        await expect(pair.getByRole('link', { name: 'Open full size' }).last()).toBeVisible();
        await expect(pair.getByRole('button', { name: 'Comment on a spot' })).toBeVisible();
      }
      await expect(pair.locator('.spot-text')).toHaveValue('Keep this draft');
      expect(await frame.evaluate(node => node.getBoundingClientRect().height)).toBe(height);
      if (status === 404) {
        await expect(pair.locator('.mockup-load-error button')).toBeHidden();
      } else {
        expect(await pair.evaluate(node => node.getBoundingClientRect().height)).toBe(cardHeight);
        const retry = pair.getByRole('button', { name: 'Retry' });
        await retry.click();
        await expect(retry).toBeEnabled();
        await expect(retry).toBeFocused();
        await retry.click();
        await retryHeld;
        await pair.locator('.spot-text').focus();
        releaseRetry();
        await expect(pair.locator('.mockup-preview-link')).toBeVisible();
        await expect(pair.locator('.spot-text')).toBeFocused();
        await expect(pair.locator('.mockup-preview-link')).toBeVisible();
        await expect(pair.locator('.spot-text')).toHaveValue('Keep this draft');
        await pair.locator('.spot-text').fill('');
        await pair.getByRole('button', { name: 'Cancel', exact: true }).click();
        await pair.locator('.mockup-preview-link').click();
        await expect(page.locator('.mo-dialog .mockup-split')).toBeVisible();
      }
    });
  }
  test('a pending mockup counts as available and picture presses do not fetch it', async ({ page }) => {
    const { made, image } = await splitFixture(ctx).setupSplit(page);
    const legacy = path.join(path.dirname(image), '1-loading-preview.png');
    await fs.copyFile(image, legacy);
    const card = await ctx.post(made.id, { kind: 'image', path: legacy, title: 'Loading preview', mockup: { artifact: 'route', width: 1200, height: 680 } });
    let release, arrive, requests = 0;
    const held = new Promise(resolve => { arrive = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/artifact-html?**', async route => { requests += 1; arrive(); await gate; await route.continue(); });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await held;
    const pair = page.locator(`[data-card="${card.id}"]`);
    const frame = pair.locator('.mockup-box');
    await expect(pair.locator('.image-half').last().getByRole('link', { name: 'Open full size' })).toBeVisible();
    await expect(pair.getByRole('button', { name: 'Comment on a spot' })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const beforeHeight = await frame.evaluate(node => node.getBoundingClientRect().height);
    const beforeScroll = await page.evaluate(() => window.scrollY);
    release();
    await expect(frame.locator('iframe')).toHaveAttribute('srcdoc', /Route|html/i);
    expect(await frame.evaluate(node => node.getBoundingClientRect().height)).toBe(beforeHeight);
    expect(await page.evaluate(() => window.scrollY)).toBe(beforeScroll);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight - scrollY)).toBeLessThanOrEqual(1);
    await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'one', title: 'Update marker', format: 'mockup', width: 390, height: 300 });
    await expect(page.getByText('Update marker').first()).toBeAttached({ timeout: 20000 });
    expect(requests).toBe(1);
    await pair.locator('.card-image').click();
    await expect(page.locator('.mo-dialog .mockup-split')).toBeVisible();
    await expect.poll(() => requests, { intervals: [50] }).toBe(2); // card load and the split's original load
    await expect(pair.locator('.mockup-preview-link')).toBeAttached();
    await expect(page.locator('.mo-dialog iframe')).toBeVisible();
    await page.keyboard.press('Escape');
    const before = requests;
    await pair.locator('.card-image').click();
    await expect(page.locator('.mo-dialog .mockup-split')).toBeVisible();
    await expect(page.locator('.mo-dialog iframe')).toBeVisible();
    expect(requests).toBe(before + 1); // only the newly opened popup loads
  });
});

test.describe('focus requests for cancelled mockup loads', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  for (const next of ['another screen', 'All screens']) {
    test(`does not move focus after switching to ${next}`, async ({ page }) => {
      const { made, cards } = await splitFixture(ctx).setupSplit(page);
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
      const dialog = page.locator('.mo-dialog');
      await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
      await dialog.locator('.mockup-split .picture-viewport').first().focus();
      let release, arrive;
      const held = new Promise(resolve => { arrive = resolve; });
      const gate = new Promise(resolve => { release = resolve; });
      await page.route(`**/mockups/${cards[2].id}/download`, async route => { arrive(); await gate; await route.continue(); });
      await page.evaluate(id => { location.hash = 'mockups-' + id; }, cards[2].id);
      await held;
      if (next === 'another screen') {
        await page.evaluate(id => { location.hash = 'mockups-' + id; }, cards[1].id);
        await expect(dialog.locator('iframe')).toBeVisible();
      } else {
        await dialog.getByRole('button', { name: 'All screens' }).dispatchEvent('click');
        await expect(dialog.locator('.mockup-board')).toBeVisible();
        await page.evaluate(() => document.activeElement.blur());
        await page.evaluate(id => { location.hash = 'mockups-' + id; }, cards[1].id);
        release();
        await expect(dialog.locator('iframe')).toBeVisible();
      }
      await expect(dialog.locator('.picture-viewport:focus')).toHaveCount(0);
      release();
    });
  }
});
