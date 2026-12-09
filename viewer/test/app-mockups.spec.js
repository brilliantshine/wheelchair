'use strict';
// Mockup display (design-in-threads T2): a mockup diagram card, an image card beside its mockup,
// and the full-size picture page.
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');

const SHOTS = process.env.MOCKUP_SHOTS || '';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); ctx.machine.uploadsDir = path.join(ctx.state, 'uploads'); await signIn(page, ctx); });
test.afterAll(async () => { await ctx?.close(); });

async function seed() {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'home.html'), '<body style="margin:0;background:#def"><h1 id="proof" style="margin:0">Mockup home</h1><div style="height:2000px">tall</div></body>');
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  return made;
}
async function seedImage(made) {
  const dir = path.join(ctx.machine.uploadsDir, made.id); await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, '1-shot.png'); await fs.writeFile(file, png);
  return ctx.post(made.id, { kind: 'image', path: file, title: 'Home screen', mockup: { graph: 'home', width: 390, height: 844 } });
}
async function shot(page, name) { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png') }); }

for (const [label, width] of [['phone', 390], ['laptop', 1280]]) {
  test.describe(label, () => {
    test.use({ viewport: { width, height: 900 } });
    test('a mockup card shows the whole screen scaled, never above 1, without inner scrolling', async ({ page }) => {
      const made = await seed();
      await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Home mockup', format: 'mockup', width: 390, height: 844 });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const frame = page.locator('.card-diagram .mockup-box');
      const iframe = frame.locator('iframe');
      await expect(iframe).toHaveAttribute('sandbox', '');
      await expect(page.frameLocator('.card-diagram iframe').locator('#proof')).toBeVisible();
      const m = await page.evaluate(() => {
        const box = document.querySelector('.card-diagram .mockup-box'); const f = box.querySelector('iframe');
        const card = document.querySelector('.card-diagram').getBoundingClientRect(); const r = box.getBoundingClientRect(); const fr = f.getBoundingClientRect();
        return { cardLeft: card.left, cardRight: card.right, cardWidth: card.width, left: r.left, right: r.right, height: r.height, fh: fr.height, fw: fr.width, cw: box.clientWidth, st: getComputedStyle(f).transform, boxScroll: box.scrollTop + box.scrollLeft };
      });
      const scale = Math.min(1, m.cw / 390);
      expect(m.left).toBeGreaterThanOrEqual(m.cardLeft - 1); expect(m.right).toBeLessThanOrEqual(m.cardRight + 1);
      expect(Math.abs(m.cardRight - m.right)).toBeLessThanOrEqual(2);
      expect(Math.abs(m.height - 2 - 844 * scale)).toBeLessThanOrEqual(1);
      expect(Math.abs(m.fh - 844 * scale)).toBeLessThanOrEqual(1);
      expect(Math.abs(m.fw - 390 * scale)).toBeLessThanOrEqual(1);
      expect(m.fw).toBeLessThanOrEqual(390 + 1);
      expect(m.boxScroll).toBe(0);
      if (width > 600) { expect(scale).toBe(1); expect(Math.abs(m.cardWidth - 394)).toBeLessThanOrEqual(2); }
      else expect(scale).toBeLessThan(1);
      await shot(page, 'mockup-card-' + label);
    });
  });
}

test.describe('desktop mockup width', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test('a wide desktop mockup card still spans the available column width and scales down', async ({ page }) => {
    const made = await seed();
    await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Desktop mockup', format: 'mockup', width: 1280, height: 800 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.frameLocator('.card-diagram iframe').locator('#proof')).toBeVisible();
    const m = await page.evaluate(() => {
      const chat = document.querySelector('#chat').getBoundingClientRect();
      const card = document.querySelector('.card-diagram').getBoundingClientRect();
      const box = document.querySelector('.card-diagram .mockup-box');
      const r = box.getBoundingClientRect();
      return { chatWidth: chat.width, cardWidth: card.width, cardRight: card.right, right: r.right, cw: box.clientWidth };
    });
    expect(Math.abs(m.cardWidth - (m.chatWidth * 0.9 - 28))).toBeLessThanOrEqual(2);
    expect(Math.abs(m.cardRight - m.right)).toBeLessThanOrEqual(2);
    expect(m.cw).toBeLessThan(1280);
  });
});

test.describe('desktop pages', () => {
  test.use({ viewport: { width: 1800, height: 700 } });
  test('Open full size on a mockup shows the iframe at 390x844 with no download', async ({ page }) => {
    const made = await seed();
    await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Home mockup', format: 'mockup', width: 390, height: 844 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    let downloads = 0; page.on('download', () => { downloads++; });
    await page.getByRole('link', { name: 'Open full size' }).click();
    await expect(page).toHaveURL(/\/app\/picture\?thread=.*&card=/);
    await expect(page.locator('#picture-title')).toHaveText('Home mockup');
    const f = page.locator('#picture iframe');
    await expect(f).toHaveAttribute('sandbox', '');
    await expect(page.frameLocator('#picture iframe').locator('#proof')).toBeVisible();
    const viewport = page.locator('.picture-viewport');
    await expect.poll(async () => Number(await viewport.getAttribute('data-zoom'))).toBeLessThan(1);
    const box = await f.boundingBox();
    const bounds = await viewport.boundingBox();
    expect(box.width).toBeLessThanOrEqual(bounds.width);
    expect(box.height).toBeLessThanOrEqual(bounds.height);
    expect(Math.abs(box.x + box.width / 2 - (bounds.x + bounds.width / 2))).toBeLessThanOrEqual(1);
    expect(Math.abs(box.y + box.height / 2 - (bounds.y + bounds.height / 2))).toBeLessThanOrEqual(1);
    expect(await f.evaluate((n) => [n.clientWidth, n.clientHeight])).toEqual([390, 844]);
    expect(await page.locator('#picture').evaluate((n) => n.scrollHeight <= n.clientHeight && n.scrollWidth <= n.clientWidth)).toBe(true);
    await page.locator('[data-action="zoom-reset"]').click();
    const full = await f.boundingBox(); // the 1px border sits outside the 390x844 viewport
    expect(Math.round(full.width)).toBe(392); expect(Math.round(full.height)).toBe(846);
    expect(downloads).toBe(0);
    await shot(page, 'picture-page');
  });

  test('an image card with a mockup shows Built and Mockup side by side and opens the mockup full size', async ({ page }) => {
    const made = await seed();
    const image = await seedImage(made);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const halves = page.locator('.card-image .image-half');
    await expect(halves).toHaveCount(2);
    await expect(halves.nth(0).locator('.image-label')).toHaveText('Built');
    await expect(halves.nth(1).locator('.image-label')).toHaveText('Mockup');
    await expect(page.frameLocator('.card-image iframe').locator('#proof')).toBeVisible();
    const [a, b] = await Promise.all([halves.nth(0).boundingBox(), halves.nth(1).boundingBox()]);
    expect(b.x).toBeGreaterThan(a.x + a.width - 1); expect(Math.abs(a.y - b.y)).toBeLessThanOrEqual(2);
    const card = await page.locator('div.card-image').boundingBox();
    expect(Math.abs(a.width - b.width)).toBeLessThanOrEqual(2); expect(a.width).toBeLessThanOrEqual(card.width / 2);
    await shot(page, 'image-pair-wide');
    await expect(halves.nth(0).getByRole('link', { name: 'Open full size' })).toHaveAttribute('href', new RegExp(`/app/picture\\?thread=${made.id}&card=${image.id}&view=image$`));
    await halves.nth(1).getByRole('link', { name: 'Open full size' }).click();
    await expect(page).toHaveURL(new RegExp(`/app/picture\\?thread=${made.id}&card=${image.id}`));
    await expect(page.locator('#picture-title')).toHaveText('Mockup: Home screen');
    await expect(page.frameLocator('#picture iframe').locator('#proof')).toBeVisible();
    expect(await page.locator('#picture iframe').evaluate((n) => [n.clientWidth, n.clientHeight])).toEqual([390, 844]);
  });

  test('without a plan the mockup half says so', async ({ page }) => {
    const made = await seed(); await seedImage(made);
    await ctx.patch(made.id, (t) => { delete t.slug; });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('.image-half').nth(1).getByText('Mockup not found')).toBeVisible();
    await expect(page.locator('.image-half iframe')).toHaveCount(0);
  });

  test('an image card without a mockup renders as before', async ({ page }) => {
    const made = await seed();
    const dir = path.join(ctx.machine.uploadsDir, made.id); await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, '2-plain.png'); await fs.writeFile(file, png);
    await ctx.post(made.id, { kind: 'image', path: file, title: 'Plain' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('.card-image a > img.card-image')).toBeVisible();
    await expect(page.locator('.image-pair')).toHaveCount(0);
  });
});

test.describe('narrow', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('the image card stacks Built above Mockup', async ({ page }) => {
    const made = await seed(); await seedImage(made);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const halves = page.locator('.card-image .image-half');
    await expect(halves).toHaveCount(2);
    const [a, b] = await Promise.all([halves.nth(0).boundingBox(), halves.nth(1).boundingBox()]);
    expect(b.y).toBeGreaterThan(a.y + a.height - 1); expect(Math.abs(a.x - b.x)).toBeLessThanOrEqual(2);
    await shot(page, 'image-pair-narrow');
  });
});

test.describe('stacking threshold', () => {
  // Resize until the image card is `target` px wide (it tracks the viewport), then report what is on screen.
  async function atCardWidth(page, target) {
    let vw = target + 200;
    for (let i = 0; i < 4; i++) {
      await page.setViewportSize({ width: vw, height: 900 });
      const w = await page.locator('div.card-image').evaluate((n) => n.getBoundingClientRect().width);
      if (Math.abs(w - target) < 1) break;
      vw += Math.round(target - w);
    }
    const w = await page.locator('div.card-image').evaluate((n) => n.getBoundingClientRect().width);
    const halves = page.locator('.card-image .image-half');
    const [a, b] = await Promise.all([halves.nth(0).boundingBox(), halves.nth(1).boundingBox()]);
    return { w, sideBySide: b.x > a.x + a.width - 1 && Math.abs(a.y - b.y) <= 2 };
  }
  test('Built and Mockup stay side by side at a card 600-640px wide and stack under 599px', async ({ page }) => {
    const made = await seed(); await seedImage(made);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('.card-image .image-half')).toHaveCount(2);
    const wide = await atCardWidth(page, 620);
    expect(wide.w).toBeGreaterThanOrEqual(600); expect(wide.w).toBeLessThanOrEqual(640);
    expect(wide.sideBySide).toBe(true);
    const narrow = await atCardWidth(page, 590);
    expect(narrow.w).toBeLessThan(599); expect(narrow.w).toBeGreaterThan(500);
    expect(narrow.sideBySide).toBe(false);
  });
});

async function galleryCards(made, count) {
  const dir = path.join(ctx.state, 'worktree/docs/plans/dark/graphs');
  const cards = [];
  for (let i = 1; i <= count; i++) {
    await fs.writeFile(path.join(dir, `screen${i}.html`), `<h1 id="screen">Screen ${i}</h1>`);
    cards.push(await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: `screen${i}`, title: `Screen ${i}`, format: 'mockup', width: 390, height: 260 }));
  }
  return cards;
}
async function setVersions(made, versions, current) {
  await ctx.patch(made.id, (t) => {
    t.gallery = { versions: versions.map((members, i) => ({ id: `v${i + 1}`, label: null, origin: 'publication', result_id: `r${i + 1}`, created_at: new Date(Date.now() + i).toISOString(), members: members.map((c) => c.id) })), current: `v${current}`, publications: {}, recoveries: {}, warning: null };
  });
}

test('gallery appears by polling after the first mockup is posted', async ({ page }) => {
  const made = await seed();
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.gallery')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '▣ Mockups' })).toHaveCount(0);
  await galleryCards(made, 1);
  await expect(page.locator('.gallery')).toHaveCount(1, { timeout: 10000 });
  await expect(page.getByRole('button', { name: '▣ Mockups' })).toBeVisible();
});

test('gallery navigates one preview through three screens', async ({ page }) => {
  const made = await seed(); await galleryCards(made, 3);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const gallery = page.locator('.gallery');
  await expect(gallery.locator('iframe')).toHaveCount(1);
  await expect(gallery.locator('.gallery-count')).toHaveText('1 of 3');
  await expect(gallery.getByRole('button', { name: '‹ Previous' })).toHaveAttribute('aria-disabled', 'true');
  await gallery.getByRole('button', { name: 'Next ›' }).click();
  await expect(gallery.locator('.gallery-count')).toHaveText('2 of 3');
  await expect(page.frameLocator('.gallery iframe').locator('#screen')).toHaveText('Screen 2');
  await gallery.getByRole('button', { name: 'Next ›' }).click();
  await expect(gallery.getByRole('button', { name: 'Next ›' })).toHaveAttribute('aria-disabled', 'true');
});

test('version history opens an earlier set and returns to latest', async ({ page }, testInfo) => {
  const made = await seed(); const cards = await galleryCards(made, 3);
  await setVersions(made, [cards.slice(0, 2), cards.slice(2)], 2);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const gallery = page.locator('.gallery');
  await expect(gallery.locator('.gallery-title')).toHaveText('Screen 3');
  await gallery.locator('summary').click();
  await gallery.getByRole('button', { name: /^Version 1/ }).click();
  if (SHOTS && testInfo.project.name === 'chromium') {
    await page.setViewportSize({ width: 1280, height: 900 }); await shot(page, 'gallery-desktop');
    await page.setViewportSize({ width: 390, height: 844 }); await shot(page, 'gallery-phone');
  }
  await expect(gallery.locator('.gallery-title')).toHaveText('Screen 1');
  await expect(gallery.getByRole('button', { name: 'Return to latest' })).toBeVisible();
});

test('gallery controls row holds navigation then the screen\'s actions', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 2);
  await setVersions(made, [cards], 1);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const g = page.locator('.gallery');
  await expect(g.locator('.gallery-controls').locator('button, a')).toHaveText(['‹ Previous', 'Next ›', 'Open full size', 'Comment on a spot']);
  await expect(g.locator('.diagram-bar')).toHaveCount(0);
  await expect(g.getByText('Screen 1', { exact: true })).toHaveCount(1);
  const link = g.getByRole('link', { name: 'Open full size' });
  await expect(link).toHaveAttribute('href', new RegExp(cards[0].id));
  await link.focus(); await g.locator('.gallery-next').evaluate(n => n.click());
  await expect(link).toHaveAttribute('href', new RegExp(cards[1].id));
  await expect(link).toBeFocused();
});

test('history rows show dates, tags and return to latest', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 3);
  await setVersions(made, [cards.slice(0, 1), cards.slice(1)], 2);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const g = page.locator('.gallery'); await g.locator('summary').click();
  await g.locator('.gallery-history-item').filter({ hasText: 'Version 1' }).click();
  const old = g.locator('.gallery-history-row').filter({ hasText: 'Version 1' });
  const latest = g.locator('.gallery-history-row').filter({ hasText: 'Version 2' });
  await expect(old.locator('.gallery-tag')).toHaveText('Viewing');
  await expect(latest.locator('.gallery-tag')).toHaveText('Latest');
  await expect(latest.locator('small')).toHaveText(/^Updated today, /);
  await expect(old.locator('small')).toHaveText(/^Today, /);
  await latest.getByRole('button', { name: 'Return to latest' }).click();
  await expect(g.locator('.gallery-title')).toHaveText('Screen 2');
  await expect(g.locator('.gallery-count')).toHaveText('1 of 2');
  await expect(g.locator('.gallery-return')).toHaveCount(0);
});

test('Return to latest keeps focus when a new version arrives', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 3);
  await setVersions(made, [[cards[0]], [cards[1]]], 2);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const g = page.locator('.gallery'); await g.locator('summary').click();
  await g.locator('.gallery-history-item').filter({ hasText: 'Version 1' }).click();
  await g.locator('.gallery-return').focus();
  await setVersions(made, [[cards[0]], [cards[1]], [cards[2]]], 3);
  await expect(g.locator('.gallery-history-item').filter({ hasText: 'Version 3' })).toBeVisible({ timeout: 10000 });
  await expect(g.locator('.gallery-return')).toBeFocused();
  await expect(g.locator('.gallery-title')).toHaveText('Screen 1');
  await page.getByRole('button', { name: '▣ Mockups' }).click();
  await expect(g.locator('.gallery-title')).toHaveText('Screen 3');
  await expect(g.locator('.gallery-heading')).toBeFocused();
});

test('phone preview has matching side insets', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const made = await seed(); const cards = await galleryCards(made, 1); await setVersions(made, [cards], 1);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const gaps = await page.locator('.gallery').evaluate(g => {
    const outer = g.getBoundingClientRect(), card = g.querySelector('.gallery-preview > .card').getBoundingClientRect();
    return { left: card.left - outer.left, right: outer.right - card.right, top: parseFloat(getComputedStyle(g.querySelector('.gallery-top')).paddingLeft) };
  });
  expect(gaps.left).toBeGreaterThanOrEqual(12); expect(gaps.right).toBeGreaterThanOrEqual(12);
  expect(Math.abs(gaps.left - gaps.top)).toBeLessThanOrEqual(2);
});

test('open history shows a compact heading naming the screen', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 2); await setVersions(made, [[cards[0]], [cards[1]]], 2);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const g = page.locator('.gallery'), summary = g.locator('summary');
  await summary.click(); await g.locator('.gallery-history-item').filter({ hasText: 'Version 1' }).click();
  await expect(summary).toHaveText('Version history · Screen 1');
  expect(await summary.evaluate(n => parseFloat(getComputedStyle(n).borderTopWidth))).toBe(0);
  await summary.click(); await expect(summary).toHaveText('Version history (2)');
});

test('closed version history looks like a button with a caret', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const made = await seed(); const cards = await galleryCards(made, 2);
  await setVersions(made, [[cards[0]], [cards[1]]], 2);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const history = page.locator('.gallery-history'); const summary = history.locator('summary');
  expect(await summary.evaluate(node => parseFloat(getComputedStyle(node).borderTopWidth))).toBeGreaterThan(0);
  expect(await summary.evaluate(node => getComputedStyle(node, '::after').content)).toContain('▾');
  const box = await summary.boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'version-history-closed.png') });
  await summary.click();
  expect(await summary.evaluate(node => getComputedStyle(node, '::after').content)).toContain('▴');
});

test('a new version by poll preserves selection focus and iframe', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 4);
  await setVersions(made, [cards.slice(0, 3)], 1);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const gallery = page.locator('.gallery');
  await gallery.locator('summary').click();
  const next = gallery.getByRole('button', { name: 'Next ›' });
  await next.click(); await next.focus();
  const frame = await gallery.locator('iframe').elementHandle();
  await setVersions(made, [cards.slice(0, 3), cards.slice(3)], 2);
  await expect(gallery.getByRole('button', { name: /^Version 2 Latest/ })).toBeVisible({ timeout: 10000 });
  await expect(gallery.locator('.gallery-title')).toHaveText('Screen 2');
  await expect(next).toBeFocused();
  expect(await gallery.locator('iframe').evaluate((node, old) => node === old, frame)).toBe(true);
});

test('Mockups shortcut loads the old gallery and focuses its heading', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 2);
  await setVersions(made, [[cards[1]]], 1);
  await ctx.patch(made.id, (t) => {
    const start = Date.now() + 10000;
    for (let i = 0; i < 60; i++) t.cards.push({ id: `later-${i}`, kind: 'needs', text: `Later ${i}`, at: new Date(start + i * 1000).toISOString() });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.gallery')).toHaveCount(0);
  await page.getByRole('button', { name: '▣ Mockups' }).click();
  await expect(page.locator('.gallery-title')).toHaveText('Screen 2');
  await expect(page.locator('.gallery-heading')).toBeFocused();
});

test('gallery keyboard navigation announces screens and exposes focus', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 3);
  await setVersions(made, [cards.slice(0, 2), cards], 2);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const g = page.locator('.gallery'); const next = g.locator('.gallery-next');
  await expect(g.locator('.gallery-previous')).toHaveAttribute('aria-disabled', 'true');
  await next.focus(); await page.keyboard.press('Enter');
  await expect(g.locator('.gallery-live')).toHaveText('Screen 2, 2 of 3');
  expect(await next.evaluate(n => parseFloat(getComputedStyle(n).outlineWidth))).toBeGreaterThan(0);
  await page.keyboard.press('Space'); await expect(g.locator('.gallery-title')).toHaveText('Screen 3');
  await expect(next).toBeFocused(); await expect(next).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Enter'); await expect(g.locator('.gallery-count')).toHaveText('3 of 3');
  await g.locator('summary').focus(); await page.keyboard.press('Enter');
  const history = g.locator('.gallery-history-item'); await expect(history).toHaveCount(2);
  await history.first().focus(); await page.keyboard.press('Space');
  await expect(g.locator('.gallery-title')).toHaveText('Screen 1');
  await history.last().focus(); await page.keyboard.press('Enter');
  await expect(g.locator('.gallery-title')).toHaveText('Screen 1');
  await expect(history.last()).toBeFocused();
  await expect(g.locator('.gallery-previous')).toHaveAttribute('aria-disabled', 'true');
  await next.click();
  // Tab moves through the gallery's own controls in order. Shift+Tab is not used: it can enter the loaded preview iframe.
  const order = [[g.locator('.gallery-previous'), next], [next, g.getByRole('link', { name: 'Open full size' })],
    [g.getByRole('link', { name: 'Open full size' }), g.getByRole('button', { name: 'Comment on a spot' })], [g.getByRole('button', { name: 'Comment on a spot' }), g.locator('summary')], [g.locator('summary'), history.first()],
    // Viewing the earlier version, the Latest row carries its own Return to latest button between the two rows.
    [history.first(), g.locator('.gallery-return')], [g.locator('.gallery-return'), history.last()]];
  for (const [from, to] of order) {
    await from.focus(); await expect(from).toBeFocused();
    await page.keyboard.press('Tab'); await expect(to).toBeFocused();
  }
});

test('legacy picture and Files links open standalone and aliased mockups', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 2);
  const duplicate = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'screen2', title: 'Old duplicate', format: 'mockup', width: 390, height: 260 });
  await setVersions(made, [[cards[1]]], 1);
  await ctx.patch(made.id, t => { t.gallery.versions[0].label = 'Agreed mockups'; t.gallery.versions[0].origin = 'recovery'; });
  await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${cards[0].id}`);
  await expect(page.frameLocator('#picture iframe').locator('#screen')).toHaveText('Screen 1');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#files').getByRole('link', { name: 'Screen 1', exact: true }).click();
  await expect(page.frameLocator('#picture iframe').locator('#screen')).toHaveText('Screen 1');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}&card=${duplicate.id}`);
  await expect(page.locator('.gallery-title')).toHaveText('Screen 2');
  await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${duplicate.id}`);
  await expect(page.frameLocator('#picture iframe').locator('#screen')).toHaveText('Screen 2');
});

test('gallery controls have phone touch targets and fit 320 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const made = await seed(); const cards = await galleryCards(made, 3);
  await setVersions(made, [cards.slice(0, 2), cards], 2);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const g = page.locator('.gallery'); await g.locator('summary').click();
  const controls = [g.locator('.gallery-previous'), g.locator('.gallery-next'), g.locator('summary'), ...await g.locator('.gallery-history-item').all(), g.getByRole('link', { name: 'Open full size' }), g.getByRole('button', { name: 'Comment on a spot' }), page.getByRole('button', { name: '▣ Mockups' })];
  for (const control of controls) { const box = await control.boundingBox(); expect(box.width).toBeGreaterThanOrEqual(43.99); expect(box.height).toBeGreaterThanOrEqual(43.99); }
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('old member link survives publication and shortcut opens the new version', async ({ page }, testInfo) => {
  const made = await seed(); const cards = await galleryCards(made, 5);
  await setVersions(made, [cards.slice(2, 4)], 1);
  await ctx.patch(made.id, t => { for (let i = 0; i < 60; i++) t.cards.push({ id: `later-${i}`, kind: 'needs', text: `Later ${i}`, at: new Date(Date.now() + 10000 + i * 1000).toISOString() }); });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#card-${cards[0].id}`);
  const g = page.locator('.gallery'); await expect(g.locator('.gallery-title')).toHaveText('Screen 1');
  await g.locator('summary').click();
  const next = g.locator('.gallery-next'); await next.focus();
  const frame = await g.locator('iframe').elementHandle();
  await setVersions(made, [cards.slice(2, 4), cards.slice(4)], 2);
  await expect(g.getByRole('button', { name: /^Version 2 Latest/ })).toBeVisible({ timeout: 10000 });
  await expect(g.locator('.gallery-title')).toHaveText('Screen 1');
  await expect(next).toBeFocused();
  expect(await g.locator('iframe').evaluate((n, old) => n === old, frame)).toBe(true);
  await page.getByRole('button', { name: '▣ Mockups' }).click();
  await expect(g.locator('.gallery-title')).toHaveText('Screen 5'); await expect(g.locator('.gallery-heading')).toBeFocused();
  if (SHOTS && testInfo.project.name === 'chromium') await shot(page, 'gallery-publication');
});

test('gallery keeps one iframe during screen and version switches', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 3);
  await setVersions(made, [cards.slice(0, 2), cards], 2);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const g = page.locator('.gallery');
  await g.locator('.gallery-next').click(); await expect(g.locator('iframe')).toHaveCount(1);
  await g.locator('.gallery-previous').click(); await expect(g.locator('iframe')).toHaveCount(1);
  await g.locator('summary').click(); await g.getByRole('button', { name: /^Version 1/ }).click(); await expect(g.locator('iframe')).toHaveCount(1);
});

test('spot draft survives screen and version switches and sends its original point', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 3);
  await setVersions(made, [cards.slice(2), cards.slice(0, 2)], 2);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const g = page.locator('.gallery');
  await g.getByRole('button', { name: 'Comment on a spot' }).click();
  const layer = g.locator('.spot-layer'); await layer.evaluate(n => n.scrollIntoView({ block: 'center' }));
  // Click high on the short screen: the floating comment box covers its middle, as in app-spot-comment.spec.js.
  const box = await layer.boundingBox(); await page.mouse.click(box.x + box.width / 2, box.y + 52);
  await g.locator('.spot-text').fill('Keep this draft');
  await g.locator('.gallery-next').click(); await g.locator('summary').click();
  await g.getByRole('button', { name: /^Version 1/ }).click();
  await g.getByRole('button', { name: /^Version 2 Latest/ }).click();
  await expect(g.locator('.spot-pin')).toBeVisible(); await expect(g.locator('.spot-text')).toHaveValue('Keep this draft');
  await g.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('#chat .human').last()).toContainText(/Comment on mockup "Screen 1" \(docs\/plans\/dark\/graphs\/screen1\.html, 390x260\) at x=195, y=5[12]: Keep this draft/); // Firefox delivers subpixel clientY
});

test('gallery member opens full size with download and archived comments hidden', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 2);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('.gallery-next').click(); await page.getByRole('link', { name: 'Open full size' }).click();
  await expect(page).toHaveURL(new RegExp(`card=${cards[1].id}`));
  await expect(page.locator('#picture-title')).toHaveText('Screen 2');
  const viewport = page.locator('.picture-viewport'); const before = Number(await viewport.getAttribute('data-zoom'));
  await page.getByRole('button', { name: 'Zoom in' }).click();
  expect(Number(await viewport.getAttribute('data-zoom'))).toBeGreaterThan(before);
  await page.getByRole('button', { name: 'Zoom out' }).click();
  expect(Number(await viewport.getAttribute('data-zoom'))).toBeLessThanOrEqual(before + 0.01);
  const position = await viewport.evaluate(n => [Number(n.dataset.tx), Number(n.dataset.ty)]);
  const bounds = await viewport.boundingBox(); const x = bounds.x + bounds.width / 2; const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 30, y + 20, { steps: 4 }); await page.mouse.up();
  expect(await viewport.evaluate(n => [Number(n.dataset.tx), Number(n.dataset.ty)])).not.toEqual(position);
  const download = page.locator('#download-html'); await expect(download).toHaveAttribute('href', new RegExp(`/mockups/${cards[1].id}/download`));
  const res = await download.evaluate(async (a) => { const r = await fetch(a.href, { credentials: 'same-origin' }); return { status: r.status, disposition: r.headers.get('content-disposition') || '' }; }); expect(res.status).toBe(200); expect(res.disposition).toContain('attachment');
  await ctx.patch(made.id, t => { t.archived = true; t.branch = 'gone'; t.kept_files = []; });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.gallery .spot-btn')).toBeHidden();
});

test('Mockups shortcut follows eligible mockup cards', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  const made = await seed(); await seedImage(made);
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'HTML artifact', format: 'html' });
  await page.route(url => isChatPoll(url, made.id), async route => {
    const { response, json } = await fetchUnconditionalChat(route);
    json.thread.board = { group: 'ui', group_explicit: true, groups: [{ id: 'ui', name: 'Threads & app UI' }] };
    await fulfillChatJson(route, response, json);
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const picker = page.locator('#head-menu #thread-group');
  await expect(picker).toBeHidden();
  const shortcut = page.getByRole('button', { name: '▣ Mockups' }); await expect(shortcut).toHaveCount(0);
  const files = page.getByRole('button', { name: 'Files', exact: true });
  await expect(files).toBeVisible();
  const [card] = await galleryCards(made, 1); await expect(shortcut).toBeVisible({ timeout: 10000 });
  const [filesBox, shortcutBox] = await Promise.all([files.boundingBox(), shortcut.boundingBox()]);
  expect(Math.abs(filesBox.y - shortcutBox.y)).toBeLessThan(10);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.locator('#head-menu-toggle').click();
  await expect(picker).toBeVisible();
  await expect(picker).toHaveValue('ui');
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(picker).toBeHidden();
  await expect(files).toBeHidden();
  await expect(shortcut).toBeVisible();
  await ctx.patch(made.id, t => { t.cards.find(c => c.id === card.id).retracted_at = new Date().toISOString(); });
  await expect(shortcut).toHaveCount(0, { timeout: 10000 });
});

test('fallback chat without compact rows shows one gallery row', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 3);
  await setVersions(made, [cards.slice(0, 2), cards], 2);
  await page.route('**/api/threads/*/chat?*', async (route) => {
    if (new URL(route.request().url()).searchParams.get('compact') !== '1') return route.fallback();
    const { response, json } = await fetchUnconditionalChat(route); fulfillChatJson(route, response, json);
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.gallery')).toHaveCount(1);
  await expect(page.locator('.gallery .gallery-title')).toHaveText('Screen 1');
  await expect(page.locator('#chat iframe')).toHaveCount(1); // the other mockup cards are not drawn separately
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

