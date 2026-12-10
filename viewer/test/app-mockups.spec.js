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
  // The header button opens the current set over the thread; the older gallery row keeps its own selection.
  await page.getByRole('button', { name: '▣ Mockups' }).click();
  await expect(page.locator('.mo-dialog')).toBeVisible();
  await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 3');
  await expect(page.locator('.mo-title')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('.mo-dialog')).toHaveCount(0);
  await expect(g.locator('.gallery-title')).toHaveText('Screen 1');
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

test('Mockups shortcut opens the current set over a thread whose gallery row is off the loaded page', async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 2);
  await setVersions(made, [[cards[1]]], 1);
  await ctx.patch(made.id, (t) => {
    const start = Date.now() + 10000;
    for (let i = 0; i < 60; i++) t.cards.push({ id: `later-${i}`, kind: 'needs', text: `Later ${i}`, at: new Date(start + i * 1000).toISOString() });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.gallery')).toHaveCount(0);
  await page.getByRole('button', { name: '▣ Mockups' }).click();
  await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 2');
  await expect(page.locator('.mo-title')).toHaveText('1 screen · latest Version 1');
  await expect(page.locator('.mo-title')).toBeFocused();
  await expect(page.locator('.gallery')).toHaveCount(0); // the chat was not moved or loaded to show it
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
  await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 5'); await expect(page.locator('.mo-title')).toBeFocused();
  await page.keyboard.press('Escape'); await expect(g.locator('.gallery-title')).toHaveText('Screen 1');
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


// ---- design replies, approval groups and the Mockups overlay ----
// The server side of these rows is built apart from this file, so the rows are laid into the real chat responses here
// (compact pages, row/card lookups and the full chat) exactly as the contract describes them.
async function designCards(made, specs) {
  const dir = path.join(ctx.state, 'worktree/docs/plans/dark/graphs');
  await fs.mkdir(dir, { recursive: true });
  const cards = [];
  for (const [i, [title, width, height]] of specs.entries()) {
    const name = `design${i + 1}`;
    await fs.writeFile(path.join(dir, `${name}.html`), `<body style="margin:0;background:#fff;font:14px sans-serif"><h1 id="screen" style="margin:0;padding:12px">${title}</h1><div style="height:${height}px"></div></body>`);
    cards.push(await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: name, title, format: 'mockup', width, height }));
  }
  return cards;
}
let designChanged = {};
async function setDesign(made, versions, current) {
  designChanged = Object.fromEntries(versions.flatMap((v, i) => v.changed ? [[`v${i + 1}`, v.changed.map((c) => c.id)]] : []));
  await ctx.patch(made.id, (t) => {
    t.gallery = { versions: versions.map((v, i) => ({ id: `v${i + 1}`, label: v.label || null, origin: v.label ? 'recovery' : 'publication', result_id: `r${i + 1}`, created_at: new Date(Date.now() + i).toISOString(),
      members: v.members.map((c) => c.id), ...(v.changed ? { changed_members: v.changed.map((c) => c.id) } : {}) })), current: `v${current}`, publications: {}, recoveries: {}, warning: null };
  });
}
async function fillerCards(made, count, from = 0) {
  await ctx.patch(made.id, (t) => { const start = Date.now() + 20000; for (let i = from; i < from + count; i++) t.cards.push({ id: `fill-${i}`, kind: 'needs', text: `Filler ${i}`, at: new Date(start + i * 1000).toISOString() }); });
}
const replyRow = (id, version, members, extra = {}) => ({ id, version_id: version, members, caption: 'I made the phone buttons 48px. Only this screen changed.', notes: {}, change: 'added', ...extra });
// Lays reply rows after the filler row `after`, answers row/card lookups for them, and decorates question cards with an approval snapshot.
async function injectDesign(page, made, { replies = [], after = 'card:fill-1:1', approval = null, delay = {}, dropLegacy = false, forceFull = false } = {}) {
  await page.route((url) => url.pathname.endsWith(`/api/threads/${made.id}/chat`), async (route) => {
    const request = route.request(), url = new URL(request.url()), q = url.searchParams;
    const headers = { ...request.headers() }; delete headers['if-none-match'];
    const compact = q.get('compact') === '1' && !forceFull;
    if (forceFull) q.delete('compact');
    const byKey = replies.find((r) => q.get('row') === `mockup:${r.id}`);
    const byCard = replies.find((r) => q.get('card') && r.members.includes(q.get('card')));
    if (byKey || byCard) { q.delete('card'); q.set('row', after); }
    const wait = delay[byKey ? 'row' : byCard ? 'card' : ''];
    if (wait) await new Promise((r) => setTimeout(r, wait));
    const response = await route.fetch({ url: url.toString(), headers });
    const json = await response.json();
    // Until the server projects each version's delta itself, the stored fixture's delta is added to the response.
    for (const v of json.gallery?.versions || []) if (!v.changed_members && designChanged[v.id]) v.changed_members = designChanged[v.id];
    if (compact) {
      if (dropLegacy && json.page) json.page.rows = json.page.rows.filter((r) => !r.gallery); // the server decides what becomes of the older gallery row beside replies
      const rows = json.page?.rows || [];
      const human = rows.find((r) => r.item?.type === 'human')?.key;
      for (const r of replies) if (r.reply_to === '@human') r.reply_to = human;
      const at = rows.findIndex((r) => r.key === after);
      if (at >= 0) { let n = at + 1; for (const r of replies) if (!rows.some((x) => x.key === `mockup:${r.id}`)) rows.splice(n++, 0, { key: `mockup:${r.id}`, mockup_reply: r }); }
      if (byCard) json.mockup_target = { key: `mockup:${byCard.id}`, member: q.get('card') };
    } else if (json.cards) {
      for (const r of replies) if (r.reply_to === '@human') r.reply_to = `human:${json.items?.find((i) => i.type === 'human')?.id || ''}`;
      const anchor = json.cards.find((c) => `card:${c.id}:1` === after);
      json.mockup_replies = replies.map((r, i) => ({ key: `mockup:${r.id}`, mockup_reply: r, at: new Date(Date.parse(anchor?.at || 0) + 1 + i).toISOString() }));
    }
    if (approval) {
      for (const card of [...Object.values(json.card_bodies || {}), ...(json.cards || [])]) if (card.id === approval.card) card.mockup_approval = approval.value;
    }
    await fulfillChatJson(route, response, json);
  });
}
// Reading-position helpers for the approved-mockup geometry checks: scroll a node to a fixed offset under the sticky header,
// and measure boxes in CSS pixels against the composer that covers the foot of the viewport.
const showFromTop = (node, y) => node.evaluate((n, top) => window.scrollBy(0, n.getBoundingClientRect().top - top), y);
const boxOf = (node) => node.evaluate((n) => { const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, height: r.height }; });
const composerTop = (page) => page.evaluate(() => document.querySelector('#composer').getBoundingClientRect().top);
// Approved stage heights (outer, CSS px) from the reference mockups, with a few pixels of rounding room.
const near = (actual, want, slack = 4) => { expect(Math.abs(actual - want), `${actual} should be within ${slack}px of ${want}`).toBeLessThanOrEqual(slack); };
const designGroup = (page, key) => page.locator(`[data-key="mockup:${key}"]`);

async function phoneOnlyReply(made) {
  const [phone1, desktop, phone2] = await designCards(made, [['Today · phone', 390, 844], ['Today · desktop', 1280, 800], ['Today · phone', 390, 844]]);
  await setDesign(made, [{ members: [phone1, desktop] }, { members: [phone2, desktop], changed: [phone2] }], 2);
  await fillerCards(made, 3);
  await ctx.timedTranscript(made.id, [['human', 'The buttons are too small on my phone. Can you make them bigger? Desktop looks fine.', new Date(Date.now() - 5000).toISOString()]]);
  const reply = replyRow('r2', 'v2', [phone2.id], { notes: { [phone2.id]: 'Buttons are now 48px tall' }, reply_to: '@human' });
  return { phone1, desktop, phone2, reply };
}
for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
  test.describe(`design reply and overlay, ${label}`, () => {
    test.use({ viewport: { width, height } });
    test('a one-screen reply shows the byline, note, feedback link, one preview and its actions', async ({ page }) => {
      const made = await seed(); const { phone2, reply } = await phoneOnlyReply(made);
      await injectDesign(page, made, { replies: [reply], dropLegacy: true, after: 'card:fill-0:1' });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const g = designGroup(page, 'r2');
      await expect(g.locator('.mg-byline')).toHaveText('DDesigner · reply to your message');
      await expect(g.locator('.mg-caption')).toHaveText('I made the phone buttons 48px. Only this screen changed.');
      await expect(g.locator('.mg-eyebrow')).toHaveText('Updated mockup · Version 2');
      await expect(g.locator('.mg-title')).toHaveText('Today · phone');
      await expect(g.locator('.mg-top-chip')).toHaveText('Phone only');
      await expect(g.locator('.mg-note-line')).toHaveText('ChangedButtons are now 48px tall');
      await expect(g.locator('.mg-list')).toBeHidden(); // one screen: no list
      await expect(g.locator('iframe')).toHaveCount(1);
      await expect(page.frameLocator('[data-key="mockup:r2"] iframe').locator('#screen')).toHaveText('Today · phone');
      await expect(g.getByRole('link', { name: 'Open full size' })).toHaveAttribute('href', new RegExp(`card=${phone2.id}&back=row-mockup%3Ar2$`));
      await expect(g.getByRole('button', { name: 'Comment on a spot' })).toBeVisible();
      await g.getByRole('button', { name: 'reply to your message' }).click();
      await expect(page.locator('#chat .bubble.human')).toBeFocused();
      await g.scrollIntoViewIfNeeded(); await expect(page.frameLocator('[data-key="mockup:r2"] iframe').locator('#screen')).toBeVisible();
      // Approved reading position: the stage is short (reference 199 phone / 298 desktop) and both actions end above the composer.
      await showFromTop(g.locator('.mg-byline'), label === 'phone' ? 200 : 226);
      const stage = await boxOf(g.locator('.mg-stage')), actions = await boxOf(g.locator('.mg-actions'));
      near(stage.height, label === 'phone' ? 199 : 298);
      // The reply takes the whole chat column: the stage is the column less the group's 30px inset (732 of the 762px column on desktop, where the approved 812px column gives 782), never the old 90% width.
      const column = await boxOf(page.locator('#chat')), groupBox = await boxOf(g.locator('.mgroup'));
      near(groupBox.right - groupBox.left, column.right - column.left, 1); near(stage.right - stage.left, label === 'phone' ? 340 : 732, 2);
      expect(actions.bottom).toBeLessThanOrEqual(await composerTop(page)); expect(actions.top).toBeGreaterThan(stage.bottom);
      await shot(page, `reply-${label}`);
    });

    test('the overlay shows the full current set with changed and unchanged screens and the return marker', async ({ page }) => {
      const made = await seed(); const { reply } = await phoneOnlyReply(made);
      await injectDesign(page, made, { replies: [reply] });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(designGroup(page, 'r2')).toBeVisible();
      const opener = page.getByRole('button', { name: '▣ Mockups' });
      await opener.click();
      const o = page.locator('.mo-dialog');
      await expect(o).toHaveAttribute('aria-modal', 'true');
      await expect(o.locator('.mg-eyebrow').first()).toHaveText('Current mockups');
      await expect(o.locator('.mo-title')).toHaveText('2 screens · latest Version 2');
      const rows = o.locator('.mg-item');
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toHaveText('1TodayPhoneV2 · changed');
      await expect(rows.nth(1)).toHaveText('2TodayDesktopV1 · unchanged');
      await expect(rows.nth(0)).toHaveAttribute('aria-current', 'true');
      await expect(o.getByRole('link', { name: 'Open full size' })).toHaveAttribute('href', /back=mockups&version=/);
      await expect(o.locator('.mo-hint')).toHaveText('Closing returns you to the spot marked “You were here”.');
      await expect(page.locator('.return-mark')).toHaveCount(1);
      await expect(o.getByRole('button', { name: 'Files' })).toBeVisible();
      await expect(o.getByRole('button', { name: 'Version history' })).toBeVisible();
      // Approved overlay: a phone sheet starts at 112px; the stage is 248 / 398 tall; the return hint follows the actions in the list column.
      const dialog = await boxOf(o), stage = await boxOf(o.locator('.mg-stage')), list = await boxOf(o.locator('.mg-list')), actions = await boxOf(o.locator('.mg-actions')), hint = await boxOf(o.locator('.mo-hint'));
      if (label === 'phone') near(dialog.top, 112, 1);
      near(stage.height, label === 'phone' ? 248 : 398);
      if (label === 'phone') {
        // Approved sheet: a subtle 40x4 grip, the stage at y=219, and Open full size beside Version history in the footer (Files and the spot action stay reachable).
        near(stage.top, 219, 1);
        const grip = await o.evaluate((n) => { const s = getComputedStyle(n, '::before'); return { content: s.content, w: parseFloat(s.width), h: parseFloat(s.height), top: parseFloat(s.top) }; });
        expect(grip).toMatchObject({ w: 40, h: 4 }); expect(grip.content).not.toBe('none'); near(grip.top, 9, 1);
        const full = await boxOf(o.getByRole('link', { name: 'Open full size' })), history = await boxOf(o.getByRole('button', { name: 'Version history' })), files = await boxOf(o.getByRole('button', { name: 'Files' }));
        near(full.top, history.top, 1); near(full.bottom, history.bottom, 1);
        expect(history.left - full.right).toBeGreaterThanOrEqual(0); expect(history.left - full.right).toBeLessThanOrEqual(12);
        expect(files.left).toBeGreaterThanOrEqual(history.right); near(dialog.bottom - full.bottom, 10, 2); expect(full.left).toBeGreaterThanOrEqual(dialog.left);
        expect(full.top).toBeGreaterThan(list.bottom); expect(files.right).toBeLessThanOrEqual(dialog.right);
        await expect(o.locator('.mo-body .mg-actions a.btn')).toBeHidden(); // one visible link, not two
        await expect(o.getByRole('button', { name: 'Comment on a spot' })).toBeVisible();
      } else {
        // Approved wide overlay: a visible Screens heading sits above the list in its column, and Open full size stays with the list actions.
        const heading = await boxOf(o.locator('.mg-list-head'));
        await expect(o.locator('.mg-list-head')).toHaveText('Screens');
        near(heading.bottom, list.top, 14); expect(heading.bottom).toBeLessThanOrEqual(list.top); near(heading.left, list.left + 0, 2);
        near(list.top, 198, 4);
        await expect(o.locator('.mo-fullsize')).toBeHidden(); await expect(o.getByRole('link', { name: 'Open full size' })).toHaveCount(1);
      }
      expect(hint.top - actions.bottom).toBeLessThanOrEqual(16); expect(hint.top).toBeGreaterThanOrEqual(actions.bottom);
      if (label === 'desktop') { expect(hint.left).toBeGreaterThanOrEqual(list.left - 1); expect(hint.right).toBeLessThanOrEqual(list.right + 1); }
      await shot(page, `view-${label}`);
      await rows.nth(1).click();
      await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Today · desktop');
      await expect(rows.nth(1)).toBeFocused();
      await o.getByRole('button', { name: '✕ Back to chat' }).click();
      await expect(page.locator('.mo-dialog')).toHaveCount(0);
      await expect(page.locator('.return-mark')).toHaveCount(0);
      await expect(opener).toBeFocused();
    });
  });
}

// Two phone and desktop screens changed together, behind 80 filler rows so the reply sits off the newest page.
async function twoScreenReply(made, fillers = 80) {
  const [a1, b1, a2, b2] = await designCards(made, [['Today · phone', 390, 260], ['Today · desktop', 390, 260], ['Today · phone', 390, 260], ['Settings · phone', 390, 260]]);
  await setDesign(made, [{ members: [a1, b1] }, { members: [a2, b2, b1], changed: [a2, b2] }], 2);
  await fillerCards(made, fillers);
  return { a1, b1, a2, b2, reply: replyRow('r2', 'v2', [a2.id, b2.id], { notes: { [a2.id]: 'Larger buttons', [b2.id]: 'New screen' } }) };
}

for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
  test.describe(`Check once built, ${label}`, () => {
    test.use({ viewport: { width, height } });
    // Plan "Check Once Built" row 1.
    test('from an older part of a long thread, Mockups, history and new messages leave the same row in view and refocus the opener', async ({ page }) => {
      const made = await seed(); await twoScreenReply(made, 80);
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(page.locator('[data-key="card:fill-79:1"], [data-key="card:fill-79"]')).toBeAttached();
      const row = page.locator('[data-key="card:fill-45"]');
      await row.evaluate((n) => n.scrollIntoView({ block: 'center' }));
      await expect.poll(() => row.evaluate((n) => Math.round(n.getBoundingClientRect().top))).toBeGreaterThan(0);
      const before = await row.evaluate((n) => n.getBoundingClientRect().top), scrollBefore = await page.evaluate(() => window.scrollY);
      const opener = page.getByRole('button', { name: '▣ Mockups' });
      // A real pointer press on the sticky header button: a locator click would first scroll the page to it.
      const at = await opener.boundingBox(); await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      const o = page.locator('.mo-dialog'); await expect(o).toBeVisible();
      await o.getByRole('button', { name: 'Version history' }).click();
      await expect(o.locator('.mo-history-item')).toHaveCount(2);
      await o.locator('.mo-history-item').filter({ hasText: 'Version 1' }).click();
      await expect(o.locator('.mo-title')).toHaveText('2 screens · Version 1');
      await page.mouse.move(100, 20); await page.mouse.wheel(0, 600); // over the dimmed page behind the dialog
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => window.scrollY)).toBe(scrollBefore); // the background does not scroll while the overlay is open
      // More messages arrive by poll while it is open: some at the end, one above the row being read.
      await fillerCards(made, 6, 80);
      await ctx.patch(made.id, (t) => t.cards.push({ id: 'back-0', kind: 'needs', text: 'Backfilled', at: new Date(Date.parse(t.cards.find((c) => c.id === 'fill-33').at) + 500).toISOString() }));
      await expect(page.locator('[data-key="card:fill-85"]')).toBeAttached({ timeout: 20000 });
      await expect(page.locator('[data-key="card:back-0"]')).toBeAttached({ timeout: 20000 });
      // Pictures above the row finish loading and grow it, with no chat redraw to put the reader back.
      await page.evaluate(() => { document.documentElement.style.overflowAnchor = 'none'; document.querySelector('[data-key="card:fill-35"]').style.paddingBottom = '300px'; });
      await o.getByRole('button', { name: '✕ Back to chat' }).click();
      await expect(page.locator('.mo-dialog')).toHaveCount(0);
      expect(Math.abs(await row.evaluate((n) => n.getBoundingClientRect().top) - before)).toBeLessThanOrEqual(1);
      await expect(opener).toBeFocused();
    });
  });
}

test.describe('off-page targets, fallback and stale responses', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a row link and an old card link open an off-page reply with the member selected; the header opens the overlay without it', async ({ page }) => {
    const made = await seed(); const { b2, reply } = await twoScreenReply(made);
    await injectDesign(page, made, { replies: [reply], dropLegacy: true });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('[data-key="card:fill-79"]')).toBeAttached();
    await expect(designGroup(page, 'r2')).toHaveCount(0); // beyond the newest 50 rows
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    await expect(page.locator('.mo-dialog .mg-item')).toHaveCount(3); // the overlay reads the set, not the chat
    await expect(designGroup(page, 'r2')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#row-${encodeURIComponent('mockup:r2')}&member=${b2.id}`);
    await expect(designGroup(page, 'r2')).toBeVisible();
    await expect(designGroup(page, 'r2').locator(`.mg-item[data-member="${b2.id}"]`)).toHaveAttribute('aria-current', 'true');
    await expect(page.frameLocator('[data-key="mockup:r2"] iframe').locator('#screen')).toHaveText('Settings · phone');
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#card-${b2.id}`);
    await expect(designGroup(page, 'r2').locator(`.mg-item[data-member="${b2.id}"]`)).toHaveAttribute('aria-current', 'true');
    await expect(designGroup(page, 'r2').locator(`.mg-item[data-member="${b2.id}"]`)).toBeFocused();
  });
  test('without compact rows the same reply is placed by its time among the cards', async ({ page }) => {
    const made = await seed(); const { reply } = await twoScreenReply(made, 4);
    await injectDesign(page, made, { replies: [reply], forceFull: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(designGroup(page, 'r2')).toBeVisible();
    const order = await page.evaluate(() => [...document.querySelectorAll('#chat > [data-key]')].map((n) => n.dataset.key).filter((k) => /^(card:fill|mockup)/.test(k)));
    expect(order.indexOf('mockup:r2')).toBeGreaterThan(order.indexOf('card:fill-1'));
    expect(order.indexOf('mockup:r2')).toBeLessThan(order.indexOf('card:fill-2'));
    await expect(designGroup(page, 'r2').locator('iframe')).toHaveCount(1);
  });
  test('a response that arrives after the reader moved elsewhere is discarded', async ({ page }) => {
    const made = await seed(); const { reply } = await twoScreenReply(made);
    await injectDesign(page, made, { replies: [reply], dropLegacy: true, delay: { row: 1500 } });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('[data-key="card:fill-79"]')).toBeAttached();
    await page.evaluate(() => { location.hash = '#row-' + encodeURIComponent('mockup:r2'); });
    await page.evaluate(() => { location.hash = '#card-fill-79'; });
    await expect(page.locator('#card-fill-79')).toBeFocused();
    await page.waitForTimeout(2200);
    await expect(designGroup(page, 'r2')).toHaveCount(0); // the late page was not installed
    await expect(page.locator('#card-fill-79')).toBeFocused();
  });
});

test.describe('Files links and full-size returns', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a full-size link from a reply returns to the same reply and screen; Files links keep the original cards', async ({ page }) => {
    const made = await seed(); const { a2, b2, reply } = await twoScreenReply(made, 4);
    await injectDesign(page, made, { replies: [reply], dropLegacy: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const g = designGroup(page, 'r2');
    await g.locator(`.mg-item[data-member="${b2.id}"]`).click();
    await g.getByRole('link', { name: 'Open full size' }).click();
    await expect(page).toHaveURL(new RegExp(`card=${b2.id}&back=row-mockup%3Ar2$`));
    await expect(page.frameLocator('#picture iframe').locator('#screen')).toHaveText('Settings · phone');
    await page.getByRole('link', { name: /Back to thread/ }).click();
    await expect(designGroup(page, 'r2').locator(`.mg-item[data-member="${b2.id}"]`)).toHaveAttribute('aria-current', 'true');
    await expect(designGroup(page, 'r2').locator(`.mg-item[data-member="${b2.id}"]`)).toBeFocused();
    // Files still names the original cards, not the group.
    const link = page.locator('#files').getByRole('link', { name: 'Settings · phone', exact: true });
    await expect(link).toHaveAttribute('href', new RegExp(`card=${b2.id}$`));
    await page.locator('#files').getByRole('link', { name: 'Today · phone', exact: true }).first().click();
    await expect(page).toHaveURL(/\/app\/picture\?thread=/);
    expect(a2.id).toBeTruthy();
  });
  test('the overlay full-size link returns to the overlay on the same screen', async ({ page }) => {
    const made = await seed(); const { b2, reply } = await twoScreenReply(made, 4);
    await injectDesign(page, made, { replies: [reply], dropLegacy: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    await page.locator(`.mo-dialog .mg-item[data-member="${b2.id}"]`).click();
    await page.locator('.mo-dialog').getByRole('link', { name: 'Open full size' }).click();
    await expect(page).toHaveURL(/back=mockups&version=v2$/);
    await page.getByRole('link', { name: /Back to thread/ }).click();
    await expect(page.locator('.mo-dialog')).toBeVisible();
    await expect(page.locator(`.mo-dialog .mg-item[data-member="${b2.id}"]`)).toHaveAttribute('aria-current', 'true');
  });
  test('a standalone Built and Mockup card in a mixed paged timeline keeps its own target and both full-size links', async ({ page }) => {
    const made = await seed(); const { reply } = await twoScreenReply(made);
    const image = await seedImage(made);
    await injectDesign(page, made, { replies: [reply], dropLegacy: true });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#card-${image.id}`);
    const card = page.locator(`#card-${image.id}`);
    await expect(card).toBeFocused();
    await expect(card.locator('.image-half')).toHaveCount(2);
    const built = card.locator('.image-half').nth(0).getByRole('link', { name: 'Open full size' });
    const mock = card.locator('.image-half').nth(1).getByRole('link', { name: 'Open full size' });
    await expect(built).toHaveAttribute('href', new RegExp(`card=${image.id}&view=image$`));
    await expect(mock).toHaveAttribute('href', new RegExp(`card=${image.id}$`));
    await expect(designGroup(page, 'r2')).toHaveCount(1); // the page around it also holds the reply, which is not what the link targets
    await built.click();
    await expect(page.locator('#picture-title')).toHaveText('Home screen');
    await page.goBack();
    await page.locator(`#card-${image.id} .image-half`).nth(1).getByRole('link', { name: 'Open full size' }).click();
    await expect(page.locator('#picture-title')).toHaveText('Mockup: Home screen');
    await expect(page.frameLocator('#picture iframe').locator('#proof')).toBeVisible();
  });
});

const TWELVE = [['Sign in · Email'], ['Sign in · Code sent'], ['Sign in · Error'], ['Today · Phone'], ['Today · Desktop'], ['Thread · Empty'], ['Thread · With replies'], ['Settings'], ['Notifications and quiet hours'],
  ['Billing history and invoices'], ['Invoice detail and receipt'], ['Update payment method']];
async function twelveScreens(made, { names = TWELVE.map((x) => x[0]), fillers = 60 } = {}) {
  const cards = await designCards(made, names.map((n) => [n, 390, 300]));
  await setDesign(made, [{ members: cards }], 1);
  await fillerCards(made, fillers);
  await ctx.timedTranscript(made.id, [['human', 'Restyle every screen with the new colours.', new Date(Date.now() - 5000).toISOString()]]);
  return { cards, reply: replyRow('r1', 'v1', cards.map((c) => c.id), { caption: 'All 12 screens changed.', reply_to: '@human' }) };
}
for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
  test.describe(`twelve screens, ${label}`, () => {
    test.use({ viewport: { width, height } });
    test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
    test('one preview, a bounded list that scrolls inside itself, and a selection that survives polls and paging', async ({ page }) => {
      const made = await seed(); const { cards, reply } = await twelveScreens(made, { names: [...TWELVE.map((x) => x[0]).slice(0, 4), 'Sign in · Email', 'An unusually long screen name that has to wrap onto several lines without pushing the list wider than the group', ...TWELVE.map((x) => x[0]).slice(6)] });
      await injectDesign(page, made, { replies: [reply], dropLegacy: true, after: 'card:fill-58:1' });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const g = designGroup(page, 'r1');
      await g.scrollIntoViewIfNeeded();
      await expect(g.locator('.mg-eyebrow')).toHaveText('Updated mockups · all 12 screens changed');
      await expect(g.locator('.mg-top-chip')).toHaveText('1 of 12');
      await expect(g.locator('iframe')).toHaveCount(1);
      const items = g.locator('.mg-item'); await expect(items).toHaveCount(12);
      // Identical names are told apart by size, then by file; the long one wraps inside its row.
      await expect(items.nth(0)).toContainText('390×300'); await expect(items.nth(4)).toContainText('390×300'); await expect(items.nth(1)).not.toContainText('390×300');
      const geometry = await g.evaluate((n) => {
        const list = n.querySelector('.mg-list'), box = n.getBoundingClientRect(), r = list.getBoundingClientRect(), long = n.querySelectorAll('.mg-item')[5];
        return { scrolls: list.scrollHeight > list.clientHeight + 1, fits: r.right <= box.right + 1 && r.left >= box.left - 1, itemOverflow: long.scrollWidth > long.clientWidth + 1, tall: long.getBoundingClientRect().height > 44, page: document.documentElement.scrollWidth, listH: r.height };
      });
      expect(geometry.scrolls).toBe(true); expect(geometry.fits).toBe(true); expect(geometry.itemOverflow).toBe(false); expect(geometry.tall).toBe(true);
      expect(geometry.page).toBeLessThanOrEqual(width); expect(geometry.listH).toBeLessThanOrEqual(420);
      const before = await page.evaluate(() => window.scrollY);
      await items.nth(10).click();
      await expect(items.nth(10)).toHaveAttribute('aria-current', 'true'); await expect(items.nth(10)).toBeFocused();
      await expect(g.locator('.mg-top-chip')).toHaveText('11 of 12');
      await expect(page.frameLocator('[data-key="mockup:r1"] iframe').locator('#screen')).toHaveText('Invoice detail and receipt');
      expect(await g.locator('.mg-list').evaluate((l) => l.scrollTop)).toBeGreaterThan(0); // the list scrolled, not the page
      expect(await page.evaluate(() => window.scrollY)).toBe(before);
      await expect(g.locator('.mg-live')).toHaveText('Invoice detail and receipt, 11 of 12');
      // The selected row carries its own Changed badge (and no other row has one); on a phone the stage is the approved 120 tall,
      // so the reply header, selected row and actions fit between the header and the composer.
      await expect(items.nth(10).locator('.mg-sel-chip')).toHaveText('Changed'); await expect(g.locator('.mg-sel-chip')).toHaveCount(1);
      await expect(g.locator('.mg-note-line')).toHaveCount(0);
      await showFromTop(g.locator('.mg-byline'), label === 'phone' ? 165 : 100);
      const stage = await boxOf(g.locator('.mg-stage')), top = await boxOf(g.locator('.mg-top')), sel = await boxOf(items.nth(10)), list = await boxOf(g.locator('.mg-list')), cTop = await composerTop(page);
      if (label === 'phone') near(stage.height, 120); else { near(stage.height, 398, 2); near(stage.right - stage.left, 402, 2); near(list.right - list.left, 320, 2); near(list.height, stage.height, 1); }
      if (label === 'desktop') {
        // All twelve compact rows are visible without scrolling, the selection is among them, and the list is not scrolled.
        const rows = await g.locator('.mg-item').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
        expect(rows.filter((h) => h === 32).length).toBeGreaterThanOrEqual(11); // the wrapped long name may be taller
      }
      // On desktop both actions end above the composer at the approved reading position; on a phone guidance below the bounded list says how to pick a name and scroll.
      expect((await boxOf(g.locator('.mg-actions'))).bottom).toBeLessThanOrEqual(cTop);
      for (const name of ['Open full size', 'Comment on a spot']) { const b = await boxOf(g.getByRole(name === 'Open full size' ? 'link' : 'button', { name })); expect(b.top).toBeGreaterThan(list.bottom - 1); expect(b.bottom).toBeLessThanOrEqual(cTop); }
      if (label === 'phone') {
        const hint = g.locator('.mg-list-hint'), hb = await boxOf(hint);
        await expect(hint).toBeVisible(); await expect(hint).toHaveText(/^Tap a name to jump to it\. The preview stays above and the list scrolls inside the group; \d+ more names above\.$/);
        const above = async () => Number((await hint.textContent()).match(/(\d+) more/)[1]);
        const a1 = await above(); expect(a1).toBeGreaterThan(0);
        // Scrolling the list by hand to the top reports no names above; scrolling back down reports them again.
        await g.locator('.mg-list').evaluate((l) => { l.scrollTop = 0; });
        await expect(hint).toHaveText(/; no names above\.$/);
        await items.nth(10).click(); await expect.poll(above).toBe(a1);
        expect(hb.top).toBeGreaterThanOrEqual(list.bottom); expect(hb.top - list.bottom).toBeLessThanOrEqual(14); expect(hb.height).toBeLessThanOrEqual(40);
        expect(hb.bottom).toBeLessThanOrEqual((await boxOf(g.locator('.mg-actions'))).top);
      } else await expect(g.locator('.mg-list-hint')).toBeHidden();
      expect(sel.top).toBeGreaterThanOrEqual(list.top); expect(sel.bottom).toBeLessThanOrEqual(list.bottom + 1);
      if (label === 'phone') { expect(top.top).toBeGreaterThan(0); expect(sel.bottom).toBeLessThanOrEqual(cTop); expect(await boxOf(g.locator('.mg-actions'))).toMatchObject({ bottom: expect.any(Number) }); expect((await boxOf(g.locator('.mg-actions'))).bottom).toBeLessThanOrEqual(cTop); }
      await shot(page, `labels-${label}`);
      // An ordinary poll and an older page both leave the pick and the mounted preview alone.
      const frame = await g.locator('iframe').elementHandle();
      await fillerCards(made, 2, 60);
      await expect(page.locator('[data-key="card:fill-61"]')).toBeAttached({ timeout: 20000 });
      await expect(items.nth(10)).toHaveAttribute('aria-current', 'true');
      await page.getByRole('button', { name: 'Load older messages' }).click();
      await expect(page.locator('[data-key="card:fill-0"]')).toBeAttached({ timeout: 10000 });
      await expect(items.nth(10)).toHaveAttribute('aria-current', 'true');
      expect(await g.locator('iframe').evaluate((n, old) => n === old, frame)).toBe(true);
      expect(cards).toHaveLength(12);
    });
  });
}

test.describe('twelve screens, desktop reference', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('all twelve names, a 398px preview and both actions are visible together above the composer', async ({ page }) => {
    const made = await seed(); const { reply } = await twelveScreens(made);
    await injectDesign(page, made, { replies: [reply], dropLegacy: true, after: 'card:fill-58:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const g = designGroup(page, 'r1'); const items = g.locator('.mg-item');
    await expect(items).toHaveCount(12);
    await items.nth(10).click(); await expect(items.nth(10)).toHaveAttribute('aria-current', 'true');
    await showFromTop(g, 150);
    const list = await boxOf(g.locator('.mg-list')), stage = await boxOf(g.locator('.mg-stage')), cTop = await composerTop(page);
    near(stage.height, 398, 2); near(list.height, stage.height, 1);
    expect(await g.locator('.mg-list').evaluate((l) => l.scrollHeight <= l.clientHeight + 1 && l.scrollTop === 0)).toBe(true);
    for (let i = 0; i < 12; i++) { const b = await boxOf(items.nth(i)); expect(b.top).toBeGreaterThanOrEqual(list.top - 1); expect(b.bottom).toBeLessThanOrEqual(list.bottom + 1); near(b.height, 32, 1); }
    await expect(items.nth(10).locator('.mg-sel-chip')).toHaveText('Changed');
    for (const [role, name] of [['link', 'Open full size'], ['button', 'Comment on a spot']]) { const b = await boxOf(g.getByRole(role, { name })); expect(b.bottom).toBeLessThanOrEqual(cTop); expect(b.top).toBeGreaterThanOrEqual(list.bottom); }
  });
});

test.describe('keyboard', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('Tab, Shift+Tab, Enter and Space move through a group; Escape closes the overlay and traps focus inside it', async ({ page }) => {
    const made = await seed(); const { reply } = await twoScreenReply(made, 4);
    await injectDesign(page, made, { replies: [reply], dropLegacy: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const g = designGroup(page, 'r2'); const items = g.locator('.mg-item');
    await items.nth(0).focus();
    await page.keyboard.press('Tab'); await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('Enter'); await expect(items.nth(1)).toHaveAttribute('aria-current', 'true');
    await expect(g.locator('.mg-live')).toHaveText('Settings, 2 of 2');
    await page.keyboard.press('Shift+Tab'); await expect(items.nth(0)).toBeFocused();
    await page.keyboard.press('Space'); await expect(items.nth(0)).toHaveAttribute('aria-current', 'true');
    await expect(items.nth(1)).not.toHaveAttribute('aria-current', 'true');
    await expect(page.frameLocator('[data-key="mockup:r2"] iframe').locator('#screen')).toHaveText('Today · phone');
    // After the list come the preview's own controls.
    await items.nth(1).focus(); await page.keyboard.press('Tab'); await expect(g.getByRole('link', { name: 'Open full size' })).toBeFocused();
    await page.keyboard.press('Tab'); await expect(g.getByRole('button', { name: 'Comment on a spot' })).toBeFocused();
    // The overlay.
    const opener = page.getByRole('button', { name: '▣ Mockups' });
    await opener.focus(); await page.keyboard.press('Enter');
    const o = page.locator('.mo-dialog'); await expect(o).toBeVisible(); await expect(page.locator('.mo-title')).toBeFocused();
    await page.keyboard.press('Tab'); await expect(o.getByRole('button', { name: 'Version history' })).toBeFocused();
    await page.keyboard.press('Shift+Tab'); await expect(o.getByRole('button', { name: 'Comment on a spot' })).toBeFocused(); // wraps to the last control
    await page.keyboard.press('Tab'); await expect(o.getByRole('button', { name: 'Version history' })).toBeFocused();
    for (let i = 0; i < 12; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement.closest('.mo-dialog'))).toBe(true); }
    await page.keyboard.press('Escape');
    await expect(o).toHaveCount(0); await expect(opener).toBeFocused();
    // Opened from a control inside the chat, focus goes back to that control, not the header.
  });
  test('a reply that changes only the set opens the version in the overlay and returns focus to its own button', async ({ page }) => {
    const made = await seed(); const { a1, b1, a2, b2 } = await twoScreenReply(made, 4);
    const removal = replyRow('r3', 'v2', [], { change: 'removed', removed_names: ['Today · desktop'], caption: 'Dropped the desktop screen.' });
    const order = replyRow('r4', 'v2', [], { change: 'reordered', caption: 'New order.' });
    await injectDesign(page, made, { replies: [removal, order], dropLegacy: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(designGroup(page, 'r3')).toContainText('Screens removedRemoved: Today · desktop');
    await expect(designGroup(page, 'r4')).toContainText('Screen order changed');
    await expect(designGroup(page, 'r4').locator('.mg-order li')).toHaveText(['Today · Phone', 'Settings · Phone', 'Today · Desktop']);
    const open = designGroup(page, 'r3').getByRole('button', { name: 'Open this version' });
    await open.focus(); await page.keyboard.press('Enter');
    await expect(page.locator('.mo-dialog .mg-item')).toHaveCount(3);
    await expect(page.locator('.mo-title')).toHaveText('3 screens · latest Version 2');
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
    expect([a1, b1, a2, b2].every(Boolean)).toBe(true);
  });
});

for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
  test.describe(`spot comments from group previews, ${label}`, () => {
    test.use({ viewport: { width, height } });
    test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
    // The scaled preview maps a click to the screen's own CSS pixels, the same way the older cards do.
    const own = (box, px, py, w = 390, h = 260) => ({ x: Math.round((px - box.x) / (box.width / w)), y: Math.round((py - box.y) / (box.height / h)) });
    // The phone preview is now drawn at about 0.68 scale (the approved short stage), so one screen pixel is 1.5 screen-CSS pixels and
    // Firefox's rounding of the box edge can add one more: allow 3 CSS pixels (about 2 screen pixels), still far under a misplaced point.
    const near = (text, re, expected) => { const m = re.exec(text); expect(m, text).toBeTruthy(); [...m].slice(1, 1 + expected.length).forEach((v, i) => expect(Math.abs(Number(v) - expected[i])).toBeLessThanOrEqual(3)); };
    test('a point and a rectangle name the exact file and size; the same screen in the overlay keeps its own draft', async ({ page }) => {
      const made = await seed(); const { a2, b2, reply } = await twoScreenReply(made, 4);
      await injectDesign(page, made, { replies: [reply], dropLegacy: true, after: 'card:fill-1:1' });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const g = designGroup(page, 'r2');
      await g.locator(`.mg-item[data-member="${b2.id}"]`).click();
      await g.getByRole('button', { name: 'Comment on a spot' }).click();
      const layer = g.locator('.spot-layer'); await layer.evaluate((n) => n.scrollIntoView({ block: 'center' }));
      let box = await layer.boundingBox();
      expect(box.width).toBeLessThan(390 + 1); if (width === 390) expect(box.width).toBeLessThan(389); // scaled down to the group
      const px = box.x + box.width * 0.4, py = box.y + 40, p = own(box, px, py);
      await page.mouse.click(px, py);
      await g.locator('.spot-text').fill('Point note');
      // A draft in the overlay for the same card is not this one.
      await page.getByRole('button', { name: '▣ Mockups' }).evaluate((n) => n.click());
      const o = page.locator('.mo-dialog'); await expect(o).toBeVisible();
      await o.locator(`.mg-item[data-member="${a2.id}"]`).click();
      await o.locator(`.mg-item[data-member="${b2.id}"]`).click();
      await expect(o.locator('.spot-layer')).toBeHidden(); // no draft here yet
      await o.getByRole('button', { name: 'Comment on a spot' }).click();
      await expect(o.locator('.spot-text')).toHaveValue('');
      const ob = await o.locator('.spot-layer').boundingBox();
      await page.mouse.click(ob.x + ob.width * 0.25, ob.y + 30); await o.locator('.spot-text').fill('Overlay note');
      await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
      await expect(g.locator('.spot-text')).toHaveValue('Point note'); // the reply's own draft is untouched
      await g.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
      const sent = page.locator('#chat .human').filter({ hasText: 'Point note' });
      await expect(sent).toHaveCount(1);
      const text = await sent.innerText();
      expect(text).toContain('Comment on mockup "Settings · phone" (docs/plans/dark/graphs/design4.html, 390x260) at x=');
      near(text, /at x=(\d+), y=(\d+): Point note/, [p.x, p.y]);
      // A rectangle, from a drag.
      await g.locator(`.mg-item[data-member="${a2.id}"]`).click();
      await g.getByRole('button', { name: 'Comment on a spot' }).click();
      await layer.evaluate((n) => n.scrollIntoView({ block: 'center' }));
      box = await layer.boundingBox();
      const x1 = box.x + box.width * 0.2, y1 = box.y + 20, x2 = box.x + box.width * 0.7, y2 = box.y + 60;
      await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move((x1 + x2) / 2, y2, { steps: 4 }); await page.mouse.move(x2, y2, { steps: 3 }); await page.mouse.up();
      await expect(g.locator('.spot-rect')).toBeVisible();
      await g.locator('.spot-text').fill('Area note');
      await g.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
      const area = page.locator('#chat .human').filter({ hasText: 'Area note' }); await expect(area).toHaveCount(1);
      const a = own(box, x1, y1), b = own(box, x2, y2);
      const areaText = await area.innerText();
      expect(areaText).toContain('Comment on mockup "Today · phone" (docs/plans/dark/graphs/design3.html, 390x260)');
      near(areaText, /x=(\d+)\.\.(\d+), y=(\d+)\.\.(\d+): Area note/, [a.x, b.x, a.y, b.y]);
    });
  });
}

test.describe('unavailable screens and warnings', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a retracted screen is named as unavailable while the others stay selectable, in the group and the overlay', async ({ page }) => {
    const made = await seed(); const { a2, b2, reply } = await twoScreenReply(made, 4);
    await ctx.patch(made.id, (t) => { t.cards.find((c) => c.id === a2.id).retracted_at = new Date().toISOString(); t.gallery.warning = { text: 'This set was recovered and may be incomplete.' }; });
    await injectDesign(page, made, { replies: [reply], dropLegacy: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const g = designGroup(page, 'r2');
    await expect(g.locator('.mg-item').first()).toContainText('Unavailable screen');
    await expect(g.locator('.mg-unavailable')).toContainText('no longer available');
    await expect(g.getByRole('link', { name: 'Open full size' })).toHaveCount(0);
    await expect(g.locator('iframe')).toHaveCount(0);
    await g.locator(`.mg-item[data-member="${b2.id}"]`).click(); // the other screen still works
    await expect(page.frameLocator('[data-key="mockup:r2"] iframe').locator('#screen')).toHaveText('Settings · phone');
    await expect(g.getByRole('link', { name: 'Open full size' })).toBeVisible();
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    const o = page.locator('.mo-dialog');
    await expect(o.locator('.mo-warning')).toHaveText('This set was recovered and may be incomplete.');
    await expect(o.locator('.mg-item').first()).toContainText('Unavailable screen');
    await o.locator('.mg-item').first().click();
    await expect(o.locator('.mg-unavailable')).toBeVisible();
    await o.locator('.mg-item').nth(1).click();
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Settings · phone');
  });
  test('with no gallery at all the overlay cannot open and an old standalone mockup still shows as Earlier mockups', async ({ page }) => {
    const made = await seed(); const [c] = await designCards(made, [['Old screen', 390, 260]]);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    await expect(page.locator('.mo-eyebrow, .mo-dialog .mg-eyebrow').first()).toHaveText('Earlier mockups');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Old screen');
    expect(c.id).toBeTruthy();
  });
});

for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
  test.describe(`approval group, ${label}`, () => {
    test.use({ viewport: { width, height } });
    test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
    async function approvalWorld(page, made, extra = {}, readOnly = false) {
      const [a1, b1, a2, b2] = await designCards(made, [['Today · phone', 390, 844], ['Today · desktop', 390, 844], ['Settings · phone', 390, 844], ['Settings · desktop', 390, 844]]);
      await setDesign(made, [{ members: [a1, b1] }, { members: [a2, b2] }], 2);
      await ctx.patch(made.id, (t) => { t.cards.push({ id: 'q-approve', kind: 'question', question: "This is the set I'll build. Approve it, or tell me what to swap.", progress: 'Agree the mockups',
        options: [{ id: 'swap', label: 'Swap a screen', consequence: 'Tell me which screen to swap.' }, { id: 'approve', label: 'Approve these mockups', consequence: 'I build exactly this set.' }], leaning: 'approve', at: new Date(Date.now() + 1000).toISOString(), answered: false, ...extra }); });
      const members = [a2.id, a1.id, b2.id, b1.id];
      const value = { id: 'ag-1', version_id: 'v2', ...(readOnly ? { read_only: true } : {}), members, sources: { [a2.id]: 'v2', [a1.id]: 'v1', [b2.id]: 'v2', [b1.id]: 'v1' } };
      await injectDesign(page, made, { approval: { card: 'q-approve', value }, dropLegacy: true });
      return { members, value, a1, b1, a2, b2 };
    }
    test('shows the exact selected set once, selects only inside it and presses through the question', async ({ page }) => {
      const made = await seed(); const { members } = await approvalWorld(page, made);
      const presses = [];
      await page.route('**/api/threads/*/cards/q-approve/press', async (route) => {
        const body = route.request().postDataJSON(); presses.push(body);
        await ctx.patch(made.id, (t) => Object.assign(t.cards.find((c) => c.id === 'q-approve'), { answered: true, answered_action: body.action, answered_value: body.value }));
        await route.fulfill({ json: { ok: true } });
      });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const card = page.locator('#card-q-approve'); const g = card.locator('.mgroup-approval');
      await expect(g.locator('.mg-eyebrow')).toHaveText('Approve mockups');
      await expect(g.locator('.mg-title')).toHaveText('Selected set · 4 screens');
      await expect(g.locator('.mg-top-chip')).toHaveText('Final');
      const items = g.locator('.mg-item');
      await expect(items).toHaveText([/^1SettingsPhoneVersion 2$/, /^2TodayPhoneVersion 1$/, /^3SettingsDesktopVersion 2$/, /^4TodayDesktopVersion 1$/]);
      await expect(g.locator('iframe')).toHaveCount(1);
      await expect(g.getByRole('link', { name: 'Open full size' })).toHaveCount(0); // preview only
      await expect(g.getByRole('button', { name: 'Comment on a spot' })).toHaveCount(0);
      await expect(page.frameLocator('#card-q-approve iframe').locator('#screen')).toHaveText('Settings · phone');
      await items.nth(3).click();
      await expect(items.nth(3)).toHaveAttribute('aria-current', 'true');
      await expect(page.frameLocator('#card-q-approve iframe').locator('#screen')).toHaveText('Today · desktop');
      expect(presses).toEqual([]); // choosing a screen to look at is not an answer
      // Approved question reading position: Swap and Approve are fully above the composer; stage is 129 phone / 229 desktop.
      await showFromTop(card, label === 'phone' ? 121 : 162);
      const stage = await boxOf(g.locator('.mg-stage')), cTop = await composerTop(page);
      near(stage.height, label === 'phone' ? 129 : 229);
      if (label === 'desktop') {
        // Approved split: preview and ordered list share the row nearly evenly (reference 388 / 378), the card holding the full column.
        const list = await boxOf(g.locator('ol.mg-list'));
        near(stage.right - stage.left, 360, 4); near(list.right - list.left, 328, 4); expect(Math.abs((stage.right - stage.left) - (list.right - list.left))).toBeLessThanOrEqual(40);
        expect(stage.right).toBeLessThan(list.left); near(list.height, stage.height, 1);
      }
      for (const name of ['Swap a screen', 'Approve these mockups']) { const b = await boxOf(g.getByRole('button', { name })); expect(b.top).toBeGreaterThan(0); expect(b.bottom).toBeLessThanOrEqual(cTop); }
      await shot(page, `approval-${label}`);
      await g.getByRole('button', { name: 'Approve these mockups' }).click();
      await expect.poll(() => presses.length).toBe(1);
      expect(presses[0]).toEqual({ action: 'picked', value: 'Approve these mockups' });
      await expect(g.getByRole('button', { name: 'Swap a screen' })).toBeDisabled();
      await expect(g.locator('.mg-top-chip')).toHaveText('Approve these mockups');
      expect(members).toHaveLength(4);
    });
    test('an imported approval shows its public state and agreed version, not the synthesized answered flag', async ({ page }) => {
      const made = await seed(); const { value } = await approvalWorld(page, made, {}, true);
      await ctx.patch(made.id, (t) => Object.assign(t.cards.find((c) => c.id === 'q-approve'), { answered: true, answered_value: 'Imported' }));
      Object.assign(value, { state: 'settled', agreement: { version_id: 'v2', at: new Date().toISOString() } });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const g = page.locator('#card-q-approve .mgroup-approval');
      await expect(g.locator('.mg-top-chip')).toHaveText('Agreed · Version 2');
      await expect(g.getByRole('button', { name: 'Approve these mockups' })).toBeDisabled();
      value.state = 'pending'; delete value.agreement;
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(page.locator('#card-q-approve .mgroup-approval .mg-top-chip')).toHaveText('Read-only');
    });
    test('an imported former question is read-only', async ({ page }) => {
      const made = await seed(); await approvalWorld(page, made, {}, true);
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const g = page.locator('#card-q-approve .mgroup-approval');
      await expect(g.locator('.mg-top-chip')).toHaveText('Read-only');
      await expect(g.getByRole('button', { name: 'Approve these mockups' })).toBeDisabled();
      await expect(g.getByRole('button', { name: 'Swap a screen' })).toBeDisabled();
      await g.locator('.mg-item').nth(2).click();
      await expect(page.frameLocator('#card-q-approve iframe').locator('#screen')).toHaveText('Settings · desktop');
    });
    test('a settled, withdrawn or imported question keeps its set readable and its controls off', async ({ page }) => {
      const made = await seed(); await approvalWorld(page, made, { answered: true, answered_action: 'picked', answered_value: 'Swap a screen' });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const g = page.locator('#card-q-approve .mgroup-approval');
      await expect(g.locator('.mg-top-chip')).toHaveText('Swap a screen');
      await expect(g.getByRole('button', { name: 'Approve these mockups' })).toBeDisabled();
      await g.locator('.mg-item').nth(1).click(); // still readable
      await expect(g.locator('.mg-item').nth(1)).toHaveAttribute('aria-current', 'true');
      await ctx.patch(made.id, (t) => { const q = t.cards.find((c) => c.id === 'q-approve'); q.answered = false; q.answered_value = undefined; q.retracted_at = new Date().toISOString(); });
      await expect(g.locator('.mg-top-chip')).toHaveText('Withdrawn', { timeout: 20000 });
      await expect(g.locator('.mg-item').nth(1)).toHaveAttribute('aria-current', 'true'); // the pick outlives the redraw
    });
  });
}

// The same Check Once Built row, on the real projection: the reply is stored in the thread's gallery (no injected rows).
async function storeRealReply(made, fillers) {
  const [a1, b1, a2] = await designCards(made, [['Today · phone', 390, 260], ['Today · desktop', 390, 260], ['Today · phone', 390, 260]]);
  const at = new Date(Date.now() + 1000).toISOString();
  await ctx.patch(made.id, (t) => {
    t.gallery = { versions: [
      { id: 'v1', label: null, origin: 'publication', result_id: 'r1', created_at: new Date(Date.now()).toISOString(), members: [a1.id, b1.id], baseline: 'initial', delta: { added: [a1.id, b1.id], removed: [], reordered: false, order: [a1.id, b1.id] } },
      { id: 'v2', label: null, origin: 'publication', result_id: 'r2', created_at: at, members: [a2.id, b1.id], baseline: 'known', prev_version_id: 'v1', reply_id: 'rep2', delta: { added: [a2.id], removed: [a1.id], reordered: false, order: [a2.id, b1.id] } },
    ], current: 'v2', publications: {}, recoveries: {}, warning: null,
    replies: [{ id: 'rep2', version_id: 'v2', result_id: 'r2', accepted_at: at, seq: 1, kind: 'revision', caption: 'Made the phone buttons bigger.', reply_to: null, notes: { [a2.id]: 'Buttons are 48px' } }] };
  });
  await fillerCards(made, fillers, 0);
  return { a1, b1, a2 };
}
for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
  test.describe(`Check once built on the real chat, ${label}`, () => {
    test.use({ viewport: { width, height } });
    test('the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus', async ({ page }) => {
      const made = await seed(); const { a2 } = await storeRealReply(made, 80);
      const first = [['human', 'Please check the new screens.', new Date(Date.now() - 5000).toISOString()], ['assistant', 'Looking at them now.', new Date(Date.now() - 4000).toISOString()]];
      await ctx.timedTranscript(made.id, first);
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(page.locator('[data-key="card:fill-79:1"], [data-key="card:fill-79"]')).toBeAttached();
      // The reply is projected by the server, on its own row, and its screens come from the gallery view.
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#card-${a2.id}`);
      const g = page.locator('[data-key="reply:rep2"]');
      await expect(g.locator('.mg-caption')).toHaveText('Made the phone buttons bigger.');
      await expect(g.locator(`.mg-item, .mg-title`).first()).toBeAttached();
      await expect(g.getByRole('button', { name: 'Comment on a spot' })).toBeVisible();
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const row = page.locator('[data-key="card:fill-45"]');
      await row.evaluate((n) => n.scrollIntoView({ block: 'center' }));
      await page.waitForTimeout(500);
      const before = await row.evaluate((n) => n.getBoundingClientRect().top);
      const opener = page.getByRole('button', { name: '▣ Mockups' });
      const at = await opener.boundingBox(); await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      const o = page.locator('.mo-dialog'); await expect(o).toBeVisible();
      await expect(o.locator('.mg-item').first()).toContainText('V2 · changed');
      await o.getByRole('button', { name: 'Version history' }).click();
      await o.locator('.mo-history-item').filter({ hasText: 'Version 1' }).click();
      await ctx.timedTranscript(made.id, [...first, ['assistant', 'Fresh assistant reply while the overlay is open.', new Date(Date.now() + 60_000).toISOString()]]);
      await fillerCards(made, 5, 80);
      await expect(page.locator('[data-key="card:fill-84"]')).toBeAttached({ timeout: 20000 });
      await expect(page.locator('#chat').getByText('Fresh assistant reply while the overlay is open.')).toBeAttached({ timeout: 20000 });
      await o.getByRole('button', { name: '✕ Back to chat' }).click();
      await expect(page.locator('.mo-dialog')).toHaveCount(0);
      expect(Math.abs(await row.evaluate((n) => n.getBoundingClientRect().top) - before)).toBeLessThanOrEqual(1);
      await expect(opener).toBeFocused();
    });
  });
}

test.describe('overlay provenance and history returns', () => {
  test('a reused screen opened from an older version returns to that version, not the current one', async ({ page }) => {
    const made = await seed(); const { b1 } = await twoScreenReply(made, 4);
    await injectDesign(page, made, { replies: [], dropLegacy: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    const o = page.locator('.mo-dialog');
    await o.getByRole('button', { name: 'Version history' }).click();
    await o.locator('.mo-history-item').filter({ hasText: 'Version 1' }).click();
    await o.locator(`.mg-item[data-member="${b1.id}"]`).click();
    await o.getByRole('link', { name: 'Open full size' }).click();
    await expect(page).toHaveURL(/back=mockups&version=v1$/);
    await page.getByRole('link', { name: /Back to thread/ }).click();
    await expect(page.locator('.mo-title')).toContainText('Version 1');
    await expect(page.locator(`.mo-dialog .mg-item[data-member="${b1.id}"]`)).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.mo-dialog .mg-item')).toHaveCount(2);
  });
  test('a removed and reintroduced screen is labelled with its introducing version and marked changed', async ({ page }) => {
    const made = await seed();
    const [a1, b1, a2] = await designCards(made, [['Today · phone', 390, 260], ['Today · desktop', 390, 260], ['Settings · phone', 390, 260]]);
    await setDesign(made, [{ members: [a1, b1] }, { members: [a2], changed: [a2] }, { members: [a2, b1], changed: [b1] }], 3);
    await fillerCards(made, 4);
    await injectDesign(page, made, { replies: [], dropLegacy: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    const o = page.locator('.mo-dialog');
    await expect(o.locator(`.mg-item[data-member="${b1.id}"]`)).toContainText('V1 · changed');
    await expect(o.locator(`.mg-item[data-member="${a2.id}"]`)).toContainText('V2 · unchanged');
  });
});

async function realFull(page, made) {
  await page.route((u) => u.pathname.endsWith(`/api/threads/${made.id}/chat`), async (route) => {
    const url = new URL(route.request().url()); url.searchParams.delete('compact');
    await route.continue({ url: url.toString() });
  });
}
test.describe('full fallback targets on the real server', () => {
  test('a legacy card reused by a later reply keeps its legacy home', async ({ page }) => {
    const made = await seed(); const { b1: legacy, a2 } = await storeRealReply(made, 3);
    // A later revision brings the legacy screen back as a changed member of a reply.
    await ctx.patch(made.id, (t) => {
      const at = new Date(Date.now() + 2000).toISOString();
      t.gallery.versions.push({ id: 'v3', label: null, origin: 'publication', result_id: 'r3', created_at: at, members: [a2.id, legacy.id], baseline: 'known', prev_version_id: 'v2', reply_id: 'rep3', delta: { added: [legacy.id], removed: [], reordered: false, order: [a2.id, legacy.id] } });
      t.gallery.current = 'v3';
      t.gallery.replies.push({ id: 'rep3', version_id: 'v3', result_id: 'r3', accepted_at: at, seq: 2, kind: 'revision', caption: 'Brought it back.', reply_to: null, notes: {} });
    });
    await realFull(page, made);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#card-${legacy.id}`);
    await expect(page.locator('[data-key="gallery"]')).toBeAttached();
    await expect(page.locator('.gallery-heading')).toBeFocused();
    await expect(page.locator('.mo-dialog')).toHaveCount(0);
    void a2;
  });
  test('a reply to a carried historical message links to its history row', async ({ page }) => {
    const made = await seed(); await storeRealReply(made, 3);
    await ctx.patch(made.id, (t) => {
      t.imported = { stage: 'idea', exported_at: new Date().toISOString(), history: [{ id: 'hist-1', who: 'user', text: 'Make the phone buttons bigger.', at: new Date(Date.now() - 600000).toISOString() }] };
      t.gallery.replies[0].reply_to = 'hist-1';
    });
    await realFull(page, made);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const g = page.locator('[data-key="reply:rep2"]');
    await expect(g).toBeAttached();
    await g.locator('a, button').filter({ hasText: /reply to your message/i }).first().click();
    await expect(page.locator('[data-key="history:hist-1#1"]')).toBeFocused();
  });
});

// ---- the whole screen fits the bounded stage; the full-size link follows the viewed version ----
// A screen whose bottom navigation sits at the foot of its true height, so a crop at the stage's clip line shows as a hidden nav.
async function withBottomNav(count) {
  const dir = path.join(ctx.state, 'worktree/docs/plans/dark/graphs');
  for (let i = 1; i <= count; i++) await fs.writeFile(path.join(dir, `design${i}.html`), `<body style="margin:0;background:#fff;font:14px sans-serif;height:100vh;position:relative"><h1 id="screen" style="margin:0;padding:12px">Screen ${i}</h1><nav id="nav" style="position:absolute;left:0;right:0;bottom:0;height:60px;background:#17a;color:#fff">Today Threads Agents</nav></body>`);
}
// The iframe lies wholly inside the stage's padded box at the mockup's own aspect ratio, and its bottom navigation is visible there.
async function expectWholeScreen(page, stageSel, iframeSel, ratio = 390 / 844) {
  const stage = await page.locator(stageSel).evaluate((n) => { const r = n.getBoundingClientRect(), s = getComputedStyle(n); return { top: r.top + parseFloat(s.paddingTop) + parseFloat(s.borderTopWidth), bottom: r.bottom - parseFloat(s.paddingBottom) - parseFloat(s.borderBottomWidth), left: r.left, right: r.right }; });
  const frame = await boxOf(page.locator(iframeSel));
  const nav = await page.frameLocator(iframeSel).locator('#nav').boundingBox();
  expect(frame.bottom, 'iframe bottom inside the stage').toBeLessThanOrEqual(stage.bottom + 0.5);
  expect(frame.top).toBeGreaterThanOrEqual(stage.top - 0.5);
  expect(frame.left).toBeGreaterThanOrEqual(stage.left); expect(frame.right).toBeLessThanOrEqual(stage.right);
  expect(Math.abs((frame.right - frame.left) / frame.height - ratio) / ratio, 'intrinsic aspect ratio').toBeLessThan(0.03);
  expect(nav.height).toBeGreaterThan(2); expect(nav.y + nav.height, 'bottom navigation inside the stage').toBeLessThanOrEqual(stage.bottom + 0.5); expect(nav.y).toBeGreaterThanOrEqual(stage.top);
}
for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
  test.describe(`whole screen in the stage, ${label}`, () => {
    test.use({ viewport: { width, height } });
    test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
    test('reply, overlay and approval stages show the entire screen with its bottom navigation', async ({ page }) => {
      const made = await seed(); const { phone1, desktop, phone2, reply } = await phoneOnlyReply(made);
      const members = [phone2.id, desktop.id, phone1.id];
      await ctx.patch(made.id, (t) => { t.cards.push({ id: 'q-approve', kind: 'question', question: 'Approve?', progress: 'Agree the mockups', options: [{ id: 'swap', label: 'Swap a screen', consequence: 'x' }, { id: 'approve', label: 'Approve these mockups', consequence: 'y' }], leaning: 'approve', at: new Date(Date.now() + 1000).toISOString(), answered: false }); });
      await withBottomNav(3);
      const approval = { card: 'q-approve', value: { id: 'ag-1', version_id: 'v2', members, sources: Object.fromEntries(members.map((m) => [m, 'v2'])) } };
      await injectDesign(page, made, { replies: [reply], approval, dropLegacy: true, after: 'card:fill-1:1' });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const g = designGroup(page, 'r2');
      await expect(page.frameLocator('[data-key="mockup:r2"] iframe').locator('#nav')).toBeVisible();
      await g.scrollIntoViewIfNeeded(); await showFromTop(g.locator('.mg-byline'), label === 'phone' ? 200 : 226);
      await expectWholeScreen(page, '[data-key="mockup:r2"] .mg-stage', '[data-key="mockup:r2"] iframe');
      await shot(page, `fit-reply-${label}`);
      const card = page.locator('#card-q-approve');
      await expect(page.frameLocator('#card-q-approve iframe').locator('#nav')).toBeVisible();
      await showFromTop(card, label === 'phone' ? 121 : 162);
      await expectWholeScreen(page, '#card-q-approve .mg-stage', '#card-q-approve iframe');
      await shot(page, `fit-approval-${label}`);
      await page.getByRole('button', { name: '▣ Mockups' }).click();
      const o = page.locator('.mo-dialog');
      await expect(page.frameLocator('.mo-dialog iframe').locator('#nav')).toBeVisible();
      await expectWholeScreen(page, '.mo-dialog .mg-stage', '.mo-dialog iframe');
      near((await boxOf(o.locator('.mg-stage'))).height, label === 'phone' ? 248 : 398);
      await shot(page, `fit-overlay-${label}`);
    });
  });
}
for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
  test.describe(`full-size link follows the viewed version, ${label}`, () => {
    test.use({ viewport: { width, height } });
    test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
    test('two versions sharing their first screen: switching to the earlier one updates the link in place and Back returns there', async ({ page }) => {
      const made = await seed();
      const [a, b, c] = await designCards(made, [['Today · phone', 390, 260], ['Settings · desktop', 390, 260], ['Settings · phone', 390, 260]]);
      await setDesign(made, [{ members: [a, b] }, { members: [a, c], changed: [c] }], 2);
      await fillerCards(made, 4);
      await injectDesign(page, made, { replies: [], dropLegacy: true, after: 'card:fill-1:1' });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await page.getByRole('button', { name: '▣ Mockups' }).click();
      const o = page.locator('.mo-dialog');
      await expect(o.locator('.mo-title')).toHaveText('2 screens · latest Version 2');
      await expect(o.locator('.mo-fullsize')).toHaveAttribute('href', /back=mockups&version=v2$/);
      const frame = await o.locator('iframe').elementHandle();
      await frame.evaluate((n) => { n.dataset.kept = 'same'; });
      await o.getByRole('button', { name: 'Version history' }).click();
      await o.locator('.mo-history-item').filter({ hasText: 'Version 1' }).click();
      await expect(o.locator('.mo-title')).toHaveText('2 screens · Version 1');
      await expect(o.locator(`.mg-item[data-member="${a.id}"]`)).toHaveAttribute('aria-current', 'true');
      // Same card, same iframe — but both full-size links (body and phone footer) now name Version 1.
      expect(await o.locator('iframe').evaluate((n, old) => n === old && n.dataset.kept === 'same', frame)).toBe(true);
      await expect(o.locator('.mo-fullsize')).toHaveAttribute('href', /back=mockups&version=v1$/);
      await expect(o.locator('.mg-actions a.btn')).toHaveAttribute('href', /back=mockups&version=v1$/);
      await o.getByRole('link', { name: 'Open full size' }).click();
      await expect(page).toHaveURL(/card=[^&]+&back=mockups&version=v1$/);
      await page.getByRole('link', { name: /Back to thread/ }).click();
      await expect(page.locator('.mo-title')).toHaveText('2 screens · Version 1');
      await expect(page.locator(`.mo-dialog .mg-item[data-member="${a.id}"]`)).toHaveAttribute('aria-current', 'true');
      // And forward again: back to the latest version refreshes the link to it.
      await page.locator('.mo-dialog').getByRole('button', { name: 'Version history' }).click();
      await page.locator('.mo-dialog .mo-return').click();
      await expect(page.locator('.mo-dialog .mo-fullsize')).toHaveAttribute('href', /back=mockups&version=v2$/);
    });
  });
}

test.describe('comparison row fixture', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  async function comparisonFixture(page, width, { forceFull = false } = {}) {
    const made = await seed();
    const card = await seedImage(made);
    const reference = !forceFull && SHOTS && width !== 320 && path.join(SHOTS, 'reference-' + width);
    const referenceFiles = reference && await Promise.allSettled([fs.access(reference + '-built.png'), fs.access(reference + '-screen.html')]);
    const media = referenceFiles && referenceFiles.every((result) => result.status === 'fulfilled') && reference;
    const viewport = width === 1440 ? { width: 140, height: 220 } : { width: 90, height: 130 };
    const dimensions = media ? viewport : { width: 390, height: 844 };
    const key = 'comparison:group';
    const names = ['Today', 'Thread', 'Settings'];
    const entries = Array.from({ length: width === 320 ? 12 : 3 }, (_, i) => ({
      id: 'e' + i, name: names[i] || 'Screen with a long wrapping name',
      ...(i > 2 ? { device: 'Phone', ...(i > 7 ? { state: 'Loading' } : {}) } : {}),
      status: i === 1 ? 'gaps' : i > 2 ? 'unreported' : 'matches',
      gap_count: i === 1 ? 1 : 0,
      note: i === 1 ? 'Message button sits 8px lower than the mockup.' : '',
      built: { card, ...dimensions, availability: 'available' },
      mockup: { member: 'same', file: 'docs/plans/historical/artifacts/thread-v3.html', ...dimensions, availability: 'available' },
    }));
    const at = new Date().toISOString();
    const comparison = {
      id: 'group', byline: 'Verifier · build check',
      summary: 'The built screens match the approved mockups, except one spacing gap on Thread.',
      entries,
    };
    await ctx.patch(made.id, (t) => { t.title = 'Larger phone buttons'; });
    await page.route(url => isChatPoll(url, made.id), async route => {
      if (forceFull) {
        const { response, json } = await fetchUnconditionalChat(route);
        json.comparison_rows = [{ key, kind: 'comparison', comparison: { ...comparison, entries: [{ ...entries[0], mockup: undefined }] }, at }];
        json.comparison_card_ids = [card.id];
        return fulfillChatJson(route, response, json);
      }
      const headers = { ...route.request().headers() };
      delete headers['if-none-match'];
      const response = await route.fetch({ headers });
      const json = await response.json();
      const row = width === 320 ? { key, item: { kind: 'comparison', comparison, at } } : { key, comparison, at };
      json.page.rows = json.page.rows.filter((row) => row.card_id !== card.id).concat(row);
      await fulfillChatJson(route, response, json);
    });
    if (media) await page.route('**/files/**', route => route.fulfill({ path: media + '-built.png' }));
    await page.route('**/comparison/group/*/mockup', route => route.fulfill(media
      ? { contentType: 'text/html', path: media + '-screen.html' }
      : { contentType: 'text/html', body: '<body style="margin:0;background:white"><h1 id="comparison-proof">Exact mockup</h1></body>' }));
    return { made, group: page.locator('[data-key="comparison:group"]'), entries };
  }

  test('comparison retries a failed Built image without remounting the Mockup', async ({ page }) => {
    const { made, group, entries } = await comparisonFixture(page, 390);
    const file = entries[0].built.card.file;
    await page.route(url => url.pathname.endsWith('/files/' + encodeURIComponent(file)), route => route.abort(), { times: 1 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const mockup = group.locator('iframe');
    await mockup.evaluate(frame => { frame.dataset.testMounted = 'yes'; });
    await group.getByRole('button', { name: 'Retry built' }).click();
    await expect.poll(() => group.locator('.comparison-image').evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await expect(mockup).toHaveAttribute('data-test-mounted', 'yes');
  });

  test('comparison retries a 503 Mockup without disturbing Built or selection', async ({ page }) => {
    const { made, group } = await comparisonFixture(page, 390);
    await page.route('**/comparison/group/*/mockup', route => route.fulfill({ status: 503 }), { times: 1 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(group.getByRole('button', { name: 'Retry mockup' })).toBeVisible();
    await expect(group.getByText('Mockup unavailable.')).toBeVisible();
    const built = await group.locator('.comparison-image').elementHandle();
    const selected = group.locator('.mg-item[aria-current="true"]');
    await selected.focus();
    await expect(selected).toBeFocused();
    await group.getByRole('button', { name: 'Retry mockup' }).click();
    await expect(page.frameLocator('[data-key="comparison:group"] iframe').locator('#comparison-proof')).toBeVisible();
    expect(await group.locator('.comparison-image').evaluate((node, old) => node === old, built)).toBe(true);
    await expect(selected).toHaveAttribute('aria-current', 'true');
    await expect(group.locator('.mg-item')).toHaveCount(3);
  });

  test('comparison checks a previously displayed Mockup on reselect and retries in place', async ({ page }) => {
    const { made, group } = await comparisonFixture(page, 390);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.frameLocator('[data-key="comparison:group"] iframe').locator('#comparison-proof')).toBeVisible();
    await group.getByRole('button', { name: /Thread/ }).click();
    await expect(page.frameLocator('[data-key="comparison:group"] iframe').locator('#comparison-proof')).toBeVisible();
    await page.route('**/comparison/group/e0/mockup', route => route.fulfill({ status: 503 }), { times: 1 });
    await group.getByRole('button', { name: /Today/ }).click();
    await expect(group.getByRole('button', { name: 'Retry mockup' })).toBeVisible();
    const built = await group.locator('.comparison-image').elementHandle();
    const controls = await group.locator('.mg-item').all();
    const controlHandles = await Promise.all(controls.map(control => control.elementHandle()));
    const draft = page.locator('#msg');
    await draft.fill('A draft to keep');
    await group.getByRole('button', { name: 'Retry mockup' }).click();
    await expect(page.frameLocator('[data-key="comparison:group"] iframe').locator('#comparison-proof')).toBeVisible();
    await expect(group.getByRole('link', { name: 'Open full size — Mockup' })).toBeFocused();
    expect(await group.locator('.comparison-image').evaluate((node, old) => node === old, built)).toBe(true);
    for (let i = 0; i < controls.length; i++) {
      expect(await controls[i].evaluate((node, old) => node === old, controlHandles[i])).toBe(true);
    }
    await expect(group.getByRole('button', { name: /Today/ })).toHaveAttribute('aria-current', 'true');
    await expect(draft).toHaveValue('A draft to keep');
  });

  test('comparison treats a missing Mockup as terminal', async ({ page }) => {
    const { made, group } = await comparisonFixture(page, 390);
    await page.route('**/comparison/group/*/mockup', route => route.fulfill({ status: 404 }));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(group.getByText('Mockup unavailable.')).toBeVisible();
    await expect(group.getByRole('button', { name: 'Retry mockup' })).toHaveCount(0);
    await expect(group.locator('.comparison-image')).toBeVisible();
  });

  test('a late Mockup failure cannot replace the newly selected pane', async ({ page }) => {
    const { made, group } = await comparisonFixture(page, 390);
    let release, markStarted;
    const held = new Promise(resolve => { release = resolve; });
    const started = new Promise(resolve => { markStarted = resolve; });
    await page.route('**/comparison/group/e0/mockup', async route => {
      markStarted();
      await held;
      await route.fulfill({ status: 503 }).catch(() => {});
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await started;
    await group.getByRole('button', { name: /Thread/ }).click();
    await expect(page.frameLocator('[data-key="comparison:group"] iframe').locator('#comparison-proof')).toBeVisible();
    const response = page.waitForResponse(r => r.url().includes('/comparison/group/e0/mockup') && r.status() === 503);
    release();
    await response;
    await expect(group.locator('.mg-title')).toHaveText('Thread');
    await expect(page.frameLocator('[data-key="comparison:group"] iframe').locator('#comparison-proof')).toBeVisible();
    await expect(group.getByRole('button', { name: 'Retry mockup' })).toHaveCount(0);
  });

  for (const [width, height] of [[390, 844], [1440, 900], [320, 900]]) {
    test(`selected comparison and below-list geometry at ${width}px`, async ({ page, browserName }) => {
      await page.setViewportSize({ width, height });
      const { made, group } = await comparisonFixture(page, width);
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(group.locator('.comparison-half')).toHaveCount(2);
      await expect(group.locator('.mg-item')).toHaveCount(width === 320 ? 12 : 3);
      const thread = group.getByRole('button', { name: /Thread/ });
      await thread.focus();
      await thread.press('Enter');
      await expect(group.locator('.mg-title')).toHaveText('Thread');
      await expect(group.locator('.comparison-note')).toHaveText('Message button sits 8px lower than the mockup.');
      await expect(thread).toHaveText(/1 gap/);
      await expect(thread).toHaveAttribute('aria-current', 'true');
      await expect(thread).toBeFocused();
      const panes = group.locator('.comparison-half');
      const [first, second, list] = await Promise.all([boxOf(panes.nth(0)), boxOf(panes.nth(1)), boxOf(group.locator('.mg-list'))]);
      await expect(panes.nth(0).locator('.mg-eyebrow')).toHaveText('Built');
      if (width === 320) expect(second.top).toBeGreaterThanOrEqual(first.bottom);
      else expect(Math.abs(second.top - first.top)).toBeLessThan(1);
      expect(list.top).toBeGreaterThanOrEqual(Math.max(first.bottom, second.bottom));
      if (width === 1440) { const card = await boxOf(group); expect(card.right - card.left).toBeGreaterThan(800); }
      await expect(group.getByRole('link', { name: /Open full size.*Built/ })).toHaveAttribute('href', /comparison=group&entry=e1&view=image$/);
      await expect(group.getByRole('link', { name: /Open full size.*Mockup/ })).toHaveAttribute('href', /comparison=group&entry=e1&view=mockup$/);
      const iframe = group.locator('iframe');
      const frame = await iframe.elementHandle();
      await thread.press('Space');
      expect(await iframe.evaluate((node, original) => node === original, frame)).toBe(true);

      if (width === 320) {
        const last = group.getByRole('button', { name: /12 Screen/ });
        await last.press('Space');
        await expect(last).toHaveAttribute('aria-current', 'true');
        await expect(last).toHaveText(/Unreported/);
        expect(await group.locator('.mg-list').evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
      } else if (SHOTS && browserName === 'chromium') {
        await thread.click();
        await expect(group.locator('img')).toHaveJSProperty('complete', true);
        await expect(page.frameLocator('[data-key="comparison:group"] iframe').locator('#comparison-proof')).toBeVisible();
        await group.evaluate((node) => window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - 145));
        await shot(page, 'comparison-' + width);
      }
    });
  }

  test('full chat renders one Built-only pane and resolves the original image card link', async ({ page }) => {
    const { made, group, entries } = await comparisonFixture(page, 320, { forceFull: true });
    const card = entries[0].built.card;
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#card-${card.id}`);
    await expect(group).toBeFocused();
    await expect(group.locator('.comparison-half')).toHaveCount(1);
    await expect(group.locator('.mg-list')).toBeHidden();
    await expect(group.getByText('Matches')).toHaveCount(0);
    await expect(page.locator('#chat #card-' + card.id)).toHaveCount(0);
    await expect(group.getByRole('link', { name: /Open full size.*Built/ })).toBeVisible();
  });

  test('repeated mockup comments keep distinct entry drafts and exact CSS coordinates', async ({ page }) => {
    const { made, group } = await comparisonFixture(page, 320);
    const bodies = [];
    await page.route('**/messages', async (route) => {
      bodies.push(route.request().postDataJSON());
      await route.fulfill({ json: { id: 'comment-' + bodies.length } });
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const spot = group.getByRole('button', { name: 'Comment on a spot' });
    const layer = group.locator('.spot-layer');
    const text = group.locator('.spot-text');
    const send = group.locator('.spot-box').getByRole('button', { name: 'Send' });
    async function mark(start, end = start) {
      await layer.evaluate((node) => node.scrollIntoView({ block: 'center' }));
      const bounds = await layer.boundingBox();
      const point = ([x, y]) => [Math.round(bounds.x + x * bounds.width), Math.round(bounds.y + y * bounds.height)];
      const css = ([x, y]) => [Math.round((x - bounds.x) * 390 / bounds.width), Math.round((y - bounds.y) * 844 / bounds.height)];
      const a = point(start), b = point(end);
      await page.mouse.move(...a);
      await page.mouse.down();
      await page.mouse.move(...b);
      await page.mouse.up();
      return [css(a), css(b)];
    }
    await spot.click();
    const [[x, y]] = await mark([0.4, 0.4]);
    await text.fill('Point draft');
    await group.getByRole('button', { name: /Thread/ }).click();
    await spot.click();
    await expect(text).toHaveValue('');
    const [[x1, y1], [x2, y2]] = await mark([0.25, 0.3], [0.7, 0.7]);
    await text.fill('Area draft');
    await group.getByRole('button', { name: /Today/ }).click();
    await expect(text).toHaveValue('Point draft');
    await send.click();
    await group.getByRole('button', { name: /Thread/ }).click();
    await expect(text).toHaveValue('Area draft');
    await send.click();
    const file = 'docs/plans/historical/artifacts/thread-v3.html, 390x844';
    await expect.poll(() => bodies).toEqual([
      { text: `Comment on mockup "Today" (${file}) at x=${x}, y=${y}: Point draft` },
      { text: `Comment on mockup "Thread" (${file}) at x=${x1}..${x2}, y=${y1}..${y2}: Area draft` },
    ]);
  });
});
