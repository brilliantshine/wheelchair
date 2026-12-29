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
// The two approved popup mockups each draw a sample screen inside their canvas. These are those screens, so captures show real content.
const SAMPLE_DESKTOP = '<style>*{box-sizing:border-box}</style><body style="margin:0;font:14px/1.45 Inter,system-ui,sans-serif">' + "<div style=\"width:1200px;height:680px;background:#fbf4e8;color:#2b2118;font:15px/1.4 Georgia,serif;position:relative;overflow:hidden\">\n<div style=\"height:64px;background:#2f5d50;color:#fbf4e8;display:flex;align-items:center;padding:0 32px;gap:28px;font:600 16px system-ui\"><span style=\"font-size:20px\">▲ Trailhead</span><span>Routes</span><span style=\"opacity:.7\">Gear</span><span style=\"opacity:.7\">Journal</span><span style=\"margin-left:auto;background:#e9a23b;color:#2b2118;padding:8px 16px;border-radius:20px\">Plan a hike</span></div>\n<div style=\"display:grid;grid-template-columns:1.2fr 1fr;gap:32px;padding:36px 32px\"><div><div style=\"font:700 13px system-ui;color:#2f5d50;letter-spacing:.1em\">THIS WEEKEND</div><h1 style=\"font-size:46px;line-height:1.1;margin:10px 0 14px\">Cedar Ridge Loop</h1><p style=\"font-size:18px;max-width:520px\">Eight miles through old-growth cedar with a long, open ridge at the turnaround. Dry trail, light wind.</p><div style=\"display:flex;gap:12px;margin-top:22px;font:600 14px system-ui\"><span style=\"background:#e4efe9;padding:8px 14px;border-radius:8px\">8.2 mi</span><span style=\"background:#e4efe9;padding:8px 14px;border-radius:8px\">1,450 ft</span><span style=\"background:#e4efe9;padding:8px 14px;border-radius:8px\">4 h</span></div></div>\n<div style=\"height:260px;border-radius:16px;background:linear-gradient(160deg,#9cc5b3,#2f5d50);position:relative\"><svg viewBox=\"0 0 400 260\" width=\"100%\" height=\"100%\"><path d=\"M0 200 L90 110 L150 160 L240 60 L330 150 L400 100 V260 H0Z\" fill=\"#fbf4e8\" opacity=\".85\"/><path d=\"M30 230 C120 190 200 210 370 120\" stroke=\"#e9a23b\" stroke-width=\"5\" fill=\"none\" stroke-dasharray=\"2 9\" stroke-linecap=\"round\"/></svg></div></div>\n<div style=\"display:flex;gap:20px;padding:0 32px\"><div style=\"flex:1;background:#fff;border:1px solid #e6d9c2;border-radius:12px;padding:18px;font:14px system-ui\"><b style=\"font-size:16px\">Trail conditions</b><div style=\"color:#6b5b47;margin-top:6px\">Dry · last report 2 h ago</div></div><div style=\"flex:1;background:#fff;border:1px solid #e6d9c2;border-radius:12px;padding:18px;font:14px system-ui\"><b style=\"font-size:16px\">Parking</b><div style=\"color:#6b5b47;margin-top:6px\">Lot B open · 12 spots left</div></div><div style=\"flex:1;background:#fff;border:1px solid #e6d9c2;border-radius:12px;padding:18px;font:14px system-ui\"><b style=\"font-size:16px\">Sunset</b><div style=\"color:#6b5b47;margin-top:6px\">5:42 pm · bring a headlamp</div></div></div></div>" + '</body>';
const SAMPLE_PHONE = '<style>*{box-sizing:border-box}</style><body style="margin:0;font:14px/1.45 Inter,system-ui,sans-serif">' + "<div style=\"width:560px;height:900px;background:#1d1636;color:#f1ecff;font:15px/1.4 system-ui;position:relative;overflow:hidden;padding:28px\">\n<div style=\"display:flex;justify-content:space-between;font-weight:700;font-size:18px\"><span>◐ Lumen</span><span style=\"opacity:.7\">Menu</span></div>\n<div style=\"margin-top:40px;font-size:13px;letter-spacing:.1em;color:#b9a7ff;font-weight:700\">TONIGHT</div><h1 style=\"font-size:40px;line-height:1.1;margin:8px 0 12px\">Wind down in ten minutes</h1><p style=\"color:#cfc4f5;font-size:17px\">A short breathing session, then soft rain until you drift off.</p>\n<div style=\"margin-top:26px;background:#7c5cff;border-radius:16px;padding:20px;display:flex;align-items:center;justify-content:space-between;font-weight:700;font-size:18px\"><span>Start session</span><span style=\"background:#fff;color:#4b2fd1;padding:6px 14px;border-radius:20px;font-size:14px\">10 min</span></div>\n<div style=\"margin-top:14px;background:#2a2150;border-radius:14px;padding:18px\"><b>Soft rain</b><div style=\"color:#b9acea;margin-top:4px;font-size:14px\">Ambient · 45 min</div></div><div style=\"margin-top:14px;background:#2a2150;border-radius:14px;padding:18px\"><b>Body scan</b><div style=\"color:#b9acea;margin-top:4px;font-size:14px\">Guided · 12 min</div></div><div style=\"margin-top:14px;background:#2a2150;border-radius:14px;padding:18px\"><b>Night forest</b><div style=\"color:#b9acea;margin-top:4px;font-size:14px\">Ambient · 60 min</div></div><div style=\"margin-top:14px;background:#2a2150;border-radius:14px;padding:18px\"><b>Slow breathing</b><div style=\"color:#b9acea;margin-top:4px;font-size:14px\">Guided · 8 min</div></div><div style=\"margin-top:14px;background:#2a2150;border-radius:14px;padding:18px\"><b>Sleep story</b><div style=\"color:#b9acea;margin-top:4px;font-size:14px\">Narrated · 30 min</div></div></div>" + '</body>';
for (const [label, width] of [['phone', 390], ['laptop', 1280]]) {
  test.describe(label, () => {
    test.use({ viewport: { width, height: 900 } });
    test('a mockup card shows the whole screen scaled, never above 1, without inner scrolling', { tag: '@firefox' }, async ({ page }) => {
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
  test('a wide desktop mockup card still spans the available column width and scales down', { tag: '@firefox' }, async ({ page }) => {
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
  test('a direct picture URL for a mockup still shows the iframe at 390x844 with no download', { tag: '@firefox' }, async ({ page }) => {
    const made = await seed();
    const card = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Home mockup', format: 'mockup', width: 390, height: 844 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    let downloads = 0; page.on('download', () => { downloads++; });
    await expect(page.getByRole('link', { name: 'Open full size' })).toHaveAttribute('href', new RegExp(`/app/picture\\?thread=${made.id}&card=${card.id}$`));
    await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${card.id}`);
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
  test('an image card with a mockup shows Built and Mockup side by side and opens the mockup full size', { tag: '@firefox' }, async ({ page }) => {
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
    // The Mockup half opens the popup; the picture URL it falls back to still works on its own.
    await halves.nth(1).getByRole('link', { name: 'Open full size' }).click();
    await expect(page.locator('.mo-dialog .mo-title')).toHaveText('Home screen');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#proof')).toBeVisible();
    await page.keyboard.press('Escape'); await expect(page.locator('.mo-dialog')).toHaveCount(0);
    await expect(halves.nth(1).getByRole('link', { name: 'Open full size' })).toBeFocused();
    await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${image.id}`);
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
  test('the image card stacks Built above Mockup', { tag: '@firefox' }, async ({ page }) => {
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
test('phone preview has matching side insets', { tag: '@firefox' }, async ({ page }) => {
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
test('closed version history looks like a button with a caret', { tag: '@firefox' }, async ({ page }) => {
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
  const made = await seed(); const cards = await galleryCards(made, 3);
  const duplicate = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'screen2', title: 'Old duplicate', format: 'mockup', width: 390, height: 260 });
  await setVersions(made, [[cards[1], cards[2]]], 1);
  await ctx.patch(made.id, t => { t.gallery.versions[0].label = 'Agreed mockups'; t.gallery.versions[0].origin = 'recovery'; });
  await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${cards[0].id}`);
  await expect(page.frameLocator('#picture iframe').locator('#screen')).toHaveText('Screen 1');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#files').getByRole('link', { name: 'Screen 1', exact: true }).click();
  await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 1');
  await page.keyboard.press('Escape'); await expect(page.locator('.mo-dialog')).toHaveCount(0);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}&card=${duplicate.id}`);
  await expect(page.locator('.gallery-title')).toHaveText('Screen 2');
  await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${duplicate.id}`);
  await expect(page.frameLocator('#picture iframe').locator('#screen')).toHaveText('Screen 2');
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#mockups-${duplicate.id}`);
  await expect(page.locator('.mo-dialog .mg-item')).toHaveCount(2);
  await expect(page.locator(`.mo-dialog .mg-item[data-member="${cards[1].id}"]`)).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
});

test('gallery controls have phone touch targets and fit 320 pixels', { tag: '@firefox' }, async ({ page }) => {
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

test('spot draft survives screen and version switches and sends its original point', { tag: '@firefox' }, async ({ page }) => {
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

test('gallery member opens full size with download and archived comments hidden', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed(); const cards = await galleryCards(made, 2);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('.gallery-next').click(); await page.getByRole('link', { name: 'Open full size' }).click();
  const popup = page.locator('.mo-dialog');
  await expect(popup.locator('.mo-name')).toHaveText('Screen 2');
  const viewport = popup.locator('.picture-viewport'); const before = Number(await viewport.getAttribute('data-zoom'));
  await popup.getByRole('button', { name: 'Zoom in' }).click();
  expect(Number(await viewport.getAttribute('data-zoom'))).toBeGreaterThan(before);
  await popup.getByRole('button', { name: 'Zoom out' }).click();
  expect(Number(await viewport.getAttribute('data-zoom'))).toBeLessThanOrEqual(before + 0.01);
  const position = await viewport.evaluate(n => [Number(n.dataset.tx), Number(n.dataset.ty)]);
  await popup.getByRole('button', { name: 'Move', exact: true }).click();
  const bounds = await viewport.boundingBox(); const x = bounds.x + bounds.width / 2; const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 30, y + 20, { steps: 4 }); await page.mouse.up();
  expect(await viewport.evaluate(n => [Number(n.dataset.tx), Number(n.dataset.ty)])).not.toEqual(position);
  await popup.getByRole('button', { name: 'Files' }).click();
  const download = popup.locator('.mo-dl-html'); await expect(download).toHaveAttribute('href', new RegExp(`/mockups/${cards[1].id}/download`));
  const res = await download.evaluate(async (a) => { const r = await fetch(a.href, { credentials: 'same-origin' }); return { status: r.status, disposition: r.headers.get('content-disposition') || '' }; }); expect(res.status).toBe(200); expect(res.disposition).toContain('attachment');
  await page.keyboard.press('Escape');
  await ctx.patch(made.id, t => { t.archived = true; t.branch = 'gone'; t.kept_files = []; });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.gallery .spot-btn')).toBeHidden();
});

test('Mockups shortcut follows eligible mockup cards', { tag: '@firefox' }, async ({ page }) => {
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

test('fallback chat without compact rows shows one gallery row', { tag: '@firefox' }, async ({ page }) => {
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
  for (const [i, [title, width, height, html]] of specs.entries()) {
    const name = `design${i + 1}`;
    await fs.writeFile(path.join(dir, `${name}.html`), html || `<body style="margin:0;background:#fff;font:14px sans-serif"><h1 id="screen" style="margin:0;padding:12px">${title}</h1><div style="height:${height}px"></div></body>`);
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
async function injectDesign(page, made, { replies = [], after = 'card:fill-1:1', approval = null, delay = {}, dropLegacy = false, forceFull = false, asides = null } = {}) {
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
    if (asides) json.asides = asides(json);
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
// The popup on a phone keeps its screens behind a picker button; choosing a screen opens it first.
async function pickScreen(page, selector) {
  const o = page.locator('.mo-dialog');
  if ((page.viewportSize()?.width || 1280) < 600 && !(await o.evaluate((n) => n.classList.contains('picker-open')))) await o.getByRole('button', { name: 'Choose a screen' }).click();
  await o.locator(selector).click();
}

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
    test('a one-screen reply shows the byline, note, feedback link, one preview and its actions', { tag: '@firefox' }, async ({ page }) => {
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

    test('the popup shows the full current set with changed and unchanged screens, the original in a themed canvas and the return marker', async ({ page }) => {
      const made = await seed(); const { reply } = await phoneOnlyReply(made);
      await injectDesign(page, made, { replies: [reply] });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(designGroup(page, 'r2')).toBeVisible();
      const opener = page.getByRole('button', { name: '▣ Mockups' });
      await opener.click();
      const o = page.locator('.mo-dialog');
      await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
      await expect(o).toHaveAttribute('aria-modal', 'true');
      await expect(o.locator('.mg-eyebrow').first()).toHaveText('Current mockups');
      // The head names the set; on a phone it names the selected screen and its version, which stays readable on one line.
      await expect(o.locator('.mo-title')).toHaveText(label === 'phone' ? 'Today · phone · Version 2' : '2 screens · latest Version 2');
      const rows = o.locator('.mg-item');
      await expect(rows).toHaveCount(2);
      // The badge shows the version only; whether the screen changed is in the row's accessible name and tooltip.
      await expect(rows.nth(0)).toHaveText('1TodayPhoneV2'); await expect(rows.nth(0)).toHaveAttribute('aria-label', '1 Today Phone, V2 · changed'); await expect(rows.nth(0)).toHaveAttribute('title', '1 Today Phone, V2 · changed');
      await expect(rows.nth(1)).toHaveText('2TodayDesktopV1'); await expect(rows.nth(1)).toHaveAttribute('aria-label', '2 Today Desktop, V1 · unchanged');
      await expect(rows.nth(0)).toHaveAttribute('aria-current', 'true');
      // The popup itself has no Open full size: the original is already what it shows.
      await expect(o.getByRole('link', { name: 'Open full size' })).toHaveCount(0);
      await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Today · phone');
      await expect(o.locator('.mo-hint')).toHaveText('Closing returns you to the spot marked “You were here”.');
      await expect(page.locator('.return-mark')).toHaveCount(1);
      await expect(o.getByRole('button', { name: 'Files' })).toBeVisible();
      await expect(o.getByRole('button', { name: 'Version history' })).toBeVisible();
      const dialog = await boxOf(o), tool = await boxOf(o.locator('.mo-tool')), canvas = await boxOf(o.locator('.picture-viewport'));
      // Centred with equal margins (24px wide, 8px phone), the canvas takes the space under the toolbar.
      const margin = label === 'phone' ? 8 : 24;
      near(dialog.left, margin, 1); near(dialog.top, margin, 1); near(width - dialog.right, margin, 1); near(height - dialog.bottom, margin, 1);
      expect(canvas.top).toBeGreaterThanOrEqual(tool.bottom - 1); expect(canvas.height).toBeGreaterThan(label === 'phone' ? 250 : 500);
      // The surface behind the mockup is the app theme's figure colour, not a fixed light grey.
      const colours = await page.evaluate(() => {
        const probe = document.createElement('div'); probe.style.background = 'var(--figure)'; document.body.append(probe);
        const want = getComputedStyle(probe).backgroundColor; probe.remove();
        return { want, canvas: getComputedStyle(document.querySelector('.mo-dialog .picture-viewport')).backgroundColor, dialog: getComputedStyle(document.querySelector('.mo-dialog')).backgroundColor };
      });
      expect(colours.canvas).toBe(colours.want);
      if (label === 'desktop') {
        const rail = await boxOf(o.locator('.mo-rail'));
        near(rail.right - rail.left, 260, 1); expect(rail.left).toBeGreaterThanOrEqual(canvas.right - 1);
        await expect(o.locator('.mg-list-head')).toHaveText('Screens');
        await expect(o.getByRole('button', { name: 'Next ›' })).toBeEnabled();
      } else {
        await expect(o.locator('.mo-rail')).toBeHidden();
        await expect(o.getByRole('button', { name: 'Choose a screen' })).toContainText('1/2');
      }
      await shot(page, `view-${label}`);
      await pickScreen(page, '.mg-item >> nth=1');
      await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Today · desktop');
      if (label === 'desktop') await expect(rows.nth(1)).toBeFocused(); else await expect(o.getByRole('button', { name: 'Choose a screen' })).toBeFocused();
      await o.getByRole('button', { name: 'Close', exact: true }).click();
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
    test('from an older part of a long thread, Mockups, history and new messages leave the same row in view and refocus the opener', { tag: '@firefox' }, async ({ page }) => {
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
      await expect(o.locator('.mo-title')).toHaveText(label === 'phone' ? '2 screens · V1' : '2 screens · Version 1');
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
      await o.getByRole('button', { name: 'Close', exact: true }).click();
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
  test('a reply\'s Open full size opens the popup on that screen and version and returns to the same reply; the old picture URL still returns there; Files links open the original cards', async ({ page }) => {
    const made = await seed(); const { a1, a2, b2, reply } = await twoScreenReply(made, 4);
    await injectDesign(page, made, { replies: [reply], dropLegacy: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const g = designGroup(page, 'r2');
    await g.locator(`.mg-item[data-member="${b2.id}"]`).click();
    const full = g.getByRole('link', { name: 'Open full size' });
    await expect(full).toHaveAttribute('href', new RegExp(`card=${b2.id}&back=row-mockup%3Ar2$`)); // still a real picture link
    await full.click();
    const o = page.locator('.mo-dialog');
    await expect(o.locator('.mo-title')).toHaveText('3 screens · latest Version 2');
    await expect(o.locator(`.mg-item[data-member="${b2.id}"]`)).toHaveAttribute('aria-current', 'true');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Settings · phone');
    await page.keyboard.press('Escape');
    await expect(o).toHaveCount(0);
    await expect(full).toBeFocused();
    await expect(g.locator(`.mg-item[data-member="${b2.id}"]`)).toHaveAttribute('aria-current', 'true');
    // The picture page the link names, and the way back from it, keep working.
    await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${b2.id}&back=row-mockup%3Ar2`);
    await expect(page.frameLocator('#picture iframe').locator('#screen')).toHaveText('Settings · phone');
    await page.getByRole('link', { name: /Back to thread/ }).click();
    await expect(designGroup(page, 'r2').locator(`.mg-item[data-member="${b2.id}"]`)).toHaveAttribute('aria-current', 'true');
    await expect(designGroup(page, 'r2').locator(`.mg-item[data-member="${b2.id}"]`)).toBeFocused();
    // Files still names the original cards, not the group, and a Files entry opens that original in the popup.
    const link = page.locator('#files').getByRole('link', { name: 'Settings · phone', exact: true });
    await expect(link).toHaveAttribute('href', new RegExp(`card=${b2.id}$`));
    await page.locator('#files').getByRole('link', { name: 'Today · phone', exact: true }).first().click();
    await expect(page).toHaveURL(/\/app\/thread\?id=/);
    await expect(o).toBeVisible();
    await expect(o.locator('.mo-eyebrow, .mg-eyebrow').first()).toHaveText('Earlier version');
    await expect(o.locator(`.mg-item[data-member="${a1.id}"]`)).toHaveAttribute('aria-current', 'true');
    await expect(o.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator('#files').getByRole('link', { name: 'Today · phone', exact: true }).first()).toBeFocused();
    expect(a2.id).toBeTruthy();
  });
  test('an old #mockups return link from the picture page reopens the popup on the same screen and version', async ({ page }) => {
    const made = await seed(); const { b2, reply } = await twoScreenReply(made, 4);
    await injectDesign(page, made, { replies: [reply], dropLegacy: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${b2.id}&back=mockups&version=v2`);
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
    const popup = page.locator('dialog.ip');
    await expect(popup.locator('.ip-title')).toHaveText('Home screen');
    await popup.getByRole('button', { name: 'Close' }).click();
    await expect(popup).toHaveCount(0);
    await page.locator(`#card-${image.id} .image-half`).nth(1).getByRole('link', { name: 'Open full size' }).click();
    await expect(page.locator('.mo-dialog .mo-title')).toHaveText('Home screen');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#proof')).toBeVisible();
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
    test('one preview, a bounded list that scrolls inside itself, and a selection that survives polls and paging', { tag: '@firefox' }, async ({ page }) => {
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
  test('all twelve names, a 398px preview and both actions are visible together above the composer', { tag: '@firefox' }, async ({ page }) => {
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
    await page.keyboard.press('Shift+Tab'); await expect(o.locator('.mg-item').last()).toBeFocused(); // wraps to the last control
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
    await expect(page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.mo-title')).toHaveText('3 screens · latest Version 2');
    await page.locator('.mo-history-toggle').click();
    await page.locator('.mo-history-item[data-version="v1"]').click();
    await expect(page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'All screens' })).toHaveAttribute('aria-pressed', 'true');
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
    test('a point and a rectangle name the exact file and size; the same screen in the overlay keeps its own draft', { tag: '@firefox' }, async ({ page }) => {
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
      // The shared (non-popup) composer keeps its own button order and labels: Send, then Cancel, with no Move pin or centre button.
      expect(await g.locator('.spot-box .actions button').evaluateAll((nodes) => nodes.map((n) => n.textContent))).toEqual(['Send', 'Cancel']);
      // A draft in the overlay for the same card is not this one.
      await page.getByRole('button', { name: '▣ Mockups' }).evaluate((n) => n.click());
      const o = page.locator('.mo-dialog'); await expect(o).toBeVisible();
      await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
      await pickScreen(page, `.mg-item[data-member="${a2.id}"]`);
      await pickScreen(page, `.mg-item[data-member="${b2.id}"]`);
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
    await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
    await expect(o.locator('.mo-warning')).toHaveText('This set was recovered and may be incomplete.');
    await expect(o.locator('.mg-item').first()).toContainText('Unavailable screen');
    await expect(o.locator('.mp-message')).toContainText('no longer available'); // the popup opens on the first screen, which is gone
    await expect(o.getByRole('button', { name: 'Comment on a spot' })).toHaveCount(0);
    await o.getByRole('button', { name: 'Files' }).click();
    await expect(o.locator('.mo-dl-png')).toBeDisabled(); await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true');
    await expect(o.getByRole('button', { name: 'Open thread files' })).toBeEnabled();
    await pickScreen(page, '.mg-item >> nth=1');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Settings · phone');
    await expect(o.locator('.mo-dl-png')).toBeEnabled();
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
      await expect(g.getByRole('link', { name: 'Open full size' })).toHaveCount(1); // a pending question can open its selected original
      await expect(g.getByRole('button', { name: 'Comment on a spot' })).toHaveCount(0);
      await expect(page.frameLocator('#card-q-approve iframe').locator('#screen')).toHaveText('Settings · phone');
      await items.nth(3).click();
      await expect(items.nth(3)).toHaveAttribute('aria-current', 'true');
      await expect(page.frameLocator('#card-q-approve iframe').locator('#screen')).toHaveText('Today · desktop');
      expect(presses).toEqual([]); // choosing a screen to look at is not an answer
      // Open full size stays inside the question's frozen, ordered set, and Close returns to the same question and preview.
      const fullLink = g.getByRole('link', { name: 'Open full size' });
      await fullLink.click();
      const po = page.locator('.mo-dialog');
      await expect(po.locator('.mg-eyebrow').first()).toHaveText('Approve mockups');
      await expect(po.locator('.mo-title')).toHaveText(label === 'phone' ? 'Today · desktop' : 'Selected set · 4 screens'); // a phone's head names the selected screen; there is no version to add for a fixed set
      await expect(po.getByRole('button', { name: /Version history|Hide history/ })).toBeHidden();
      await expect(po.locator('.mg-item')).toHaveText([/^1SettingsPhone/, /^2TodayPhone/, /^3SettingsDesktop/, /^4TodayDesktop/]);
      await expect(po.locator('.mg-item[aria-current="true"]')).toContainText('Today');
      await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Today · desktop');
      if (label === 'desktop') {
        await expect(po.getByRole('button', { name: 'Next ›' })).toBeDisabled();
        await po.getByRole('button', { name: '‹ Prev' }).click();
      } else await pickScreen(page, '.mg-item >> nth=2');
      await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Settings · desktop');
      await po.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(po).toHaveCount(0); await expect(fullLink).toBeFocused();
      await expect(items.nth(3)).toHaveAttribute('aria-current', 'true');
      // Approved question reading position: Swap and Approve are fully above the composer; stage is 129 phone / 229 desktop.
      await showFromTop(card, label === 'phone' ? 116 : 162);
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
      await expect(g.getByRole('link', { name: 'Open full size' })).toHaveCount(1); // imported read-only questions can still open the original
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
      await expect(g.getByRole('link', { name: 'Open full size' })).toHaveCount(0); // a withdrawn question keeps only its preview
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
    test('the stored reply renders and, from an older row, Mockups, history and new messages keep the row and focus', { tag: '@firefox' }, async ({ page }) => {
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
      await expect(o.locator('.mg-item').first()).toHaveText(/V2$/); await expect(o.locator('.mg-item').first()).toHaveAttribute('aria-label', /V2 · changed$/);
      await o.getByRole('button', { name: 'Version history' }).click();
      await o.locator('.mo-history-item').filter({ hasText: 'Version 1' }).click();
      await ctx.timedTranscript(made.id, [...first, ['assistant', 'Fresh assistant reply while the overlay is open.', new Date(Date.now() + 60_000).toISOString()]]);
      await fillerCards(made, 5, 80);
      await expect(page.locator('[data-key="card:fill-84"]')).toBeAttached({ timeout: 20000 });
      await expect(page.locator('#chat').getByText('Fresh assistant reply while the overlay is open.')).toBeAttached({ timeout: 20000 });
      await o.getByRole('button', { name: 'Close', exact: true }).click();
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
    await pickScreen(page, `.mg-item[data-member="${b1.id}"]`);
    await expect(page.locator('.mo-title')).toContainText('Version 1');
    await expect(page.locator(`.mo-dialog .mg-item[data-member="${b1.id}"]`)).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.mo-dialog .mg-item')).toHaveCount(2);
    await expect(o.locator('.mo-info')).toHaveText('Version 1 · 390 × 260');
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
    await expect(o.locator(`.mg-item[data-member="${b1.id}"]`)).toHaveText(/V1$/); await expect(o.locator(`.mg-item[data-member="${b1.id}"]`)).toHaveAttribute('aria-label', /V1 · changed$/);
    await expect(o.locator(`.mg-item[data-member="${a2.id}"]`)).toHaveText(/V2$/); await expect(o.locator(`.mg-item[data-member="${a2.id}"]`)).toHaveAttribute('aria-label', /V2 · unchanged$/);
  });
});

async function realFull(page, made) {
  await page.route((u) => u.pathname.endsWith(`/api/threads/${made.id}/chat`), async (route) => {
    const url = new URL(route.request().url()); url.searchParams.delete('compact');
    await route.continue({ url: url.toString() });
  });
}
test.describe('full fallback targets on the real server', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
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
    // Firefox resolves a native fragment again at document load. Keep load pending until app navigation has focused the gallery.
    let finishLoad;
    const held = new Promise((resolve) => { finishLoad = resolve; });
    await page.route('**/focus-probe-resource', async (route) => {
      await held;
      await route.fulfill({ contentType: 'image/png', body: png });
    });
    await page.route((url) => url.pathname.endsWith('/app/thread') && url.searchParams.get('id') === made.id, async (route) => {
      const response = await route.fetch();
      const text = await response.text();
      await route.fulfill({ response, body: text.replace('<header id="app-nav"', '<img src="/focus-probe-resource" hidden><header id="app-nav"') });
    });
    const heading = page.locator('.gallery-heading');
    try {
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#card-${legacy.id}`, { waitUntil: 'domcontentloaded' });
      await expect(heading).toBeFocused();
      expect(await page.evaluate(() => document.readyState)).toBe('interactive');
    } finally {
      finishLoad();
    }
    await page.waitForLoadState('load');
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(heading).toBeFocused();
    await expect(page.locator('.mo-dialog')).toHaveCount(0);
    void a2;
  });
  test('a reply to a carried historical message links to its history row', { tag: '@firefox' }, async ({ page }) => {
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
    test('reply, overlay and approval stages show the entire screen with its bottom navigation', { tag: '@firefox' }, async ({ page }) => {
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
      await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
      await expect(page.frameLocator('.mo-dialog iframe').locator('#nav')).toBeVisible();
      // The popup opens fitted: the whole screen sits inside the canvas, centred, at or under its design size.
      const canvas = await boxOf(o.locator('.picture-viewport')), frame = await boxOf(o.locator('iframe'));
      expect(frame.left).toBeGreaterThanOrEqual(canvas.left); expect(frame.right).toBeLessThanOrEqual(canvas.right + 0.5);
      expect(frame.top).toBeGreaterThanOrEqual(canvas.top); expect(frame.bottom).toBeLessThanOrEqual(canvas.bottom + 0.5);
      near((frame.left + frame.right) / 2, (canvas.left + canvas.right) / 2, 1); near((frame.top + frame.bottom) / 2, (canvas.top + canvas.bottom) / 2, 1);
      expect(Number(await o.locator('.picture-viewport').getAttribute('data-zoom'))).toBeLessThanOrEqual(1);
      await shot(page, `fit-overlay-${label}`);
    });
  });
}
for (const [label, width, height] of [['phone', 390, 844], ['desktop', 1440, 900]]) {
  test.describe(`full-size link follows the viewed version, ${label}`, () => {
    test.use({ viewport: { width, height } });
    test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
    test('two versions sharing their first screen keep the same mounted original while the version changes, and the old return link lands on the viewed version', { tag: '@firefox' }, async ({ page }) => {
      const made = await seed();
      const [a, b, c] = await designCards(made, [['Today · phone', 390, 260], ['Settings · desktop', 390, 260], ['Settings · phone', 390, 260]]);
      await setDesign(made, [{ members: [a, b] }, { members: [a, c], changed: [c] }], 2);
      await fillerCards(made, 4);
      await injectDesign(page, made, { replies: [], dropLegacy: true, after: 'card:fill-1:1' });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await page.getByRole('button', { name: '▣ Mockups' }).click();
      const o = page.locator('.mo-dialog');
      await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
      // The head names the set; on a phone it names the selected screen and the version it first appeared in (as its V1 chip and info line do).
      await expect(o.locator('.mo-title')).toHaveText(label === 'phone' ? 'Today · phone · Version 1' : '2 screens · latest Version 2');
      await expect(o.locator('.mo-info')).toHaveText('Version 1 · 390 × 260'); // the screen first appeared in Version 1, like its V1 chip
      const frame = await o.locator('iframe').elementHandle();
      await frame.evaluate((n) => { n.dataset.kept = 'same'; });
      await o.getByRole('button', { name: 'Zoom in' }).click();
      const zoomed = await o.locator('.picture-viewport').getAttribute('data-zoom');
      await o.getByRole('button', { name: 'Version history' }).click();
      await o.locator('.mo-history-item').filter({ hasText: 'Version 1' }).click();
      await expect(o.locator('.mo-title')).toHaveText(label === 'phone' ? 'Today · phone · Version 1' : '2 screens · Version 1');
      await expect(o.locator(`.mg-item[data-member="${a.id}"]`)).toHaveAttribute('aria-current', 'true');
      // Same card, same iframe and same viewport: only the version label moved.
      expect(await o.locator('iframe').evaluate((n, old) => n === old && n.dataset.kept === 'same', frame)).toBe(true);
      await expect(o.locator('.picture-viewport')).toHaveAttribute('data-zoom', zoomed);
      await expect(o.locator('.mo-info')).toHaveText('Version 1 · 390 × 260');
      await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${a.id}&back=mockups&version=v1`);
      await page.getByRole('link', { name: /Back to thread/ }).click();
      await expect(page.locator('.mo-title')).toHaveText(label === 'phone' ? 'Today · phone · Version 1' : '2 screens · Version 1');
      await expect(page.locator(`.mo-dialog .mg-item[data-member="${a.id}"]`)).toHaveAttribute('aria-current', 'true');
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
    const state = { off: false }; // true: the row is not on the loaded page, as when the timeline pages elsewhere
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
      json.page.rows = json.page.rows.filter((row) => row.card_id !== card.id).concat(state.off ? [] : [row]);
      // The hub's revision follows the rows' content, so a changed comparison arrives as a new revision.
      json.page.revision = `${json.page.revision}:${JSON.stringify([state.off, comparison])}`;
      await fulfillChatJson(route, response, json);
    });
    if (media) await page.route('**/files/**', route => route.fulfill({ path: media + '-built.png' }));
    await page.route('**/comparison/group/*/{mockup,download}', route => route.fulfill(media
      ? { contentType: 'text/html', path: media + '-screen.html' }
      : { contentType: 'text/html', body: '<body style="margin:0;background:white"><h1 id="comparison-proof">Exact mockup</h1></body>' }));
    return { made, group: page.locator('[data-key="comparison:group"]'), entries, state };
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
    const popup = page.locator('dialog.ip');
    for (const opener of [group.locator('.comparison-image'), group.getByRole('link', { name: /Open full size.*Built/ })]) {
      await opener.click();
      await expect(popup).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(popup).toHaveCount(0);
      const [tab] = await Promise.all([page.context().waitForEvent('page'), opener.click({ modifiers: ['ControlOrMeta'] })]);
      await tab.close();
      await expect(popup).toHaveCount(0);
    }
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
    test(`selected comparison and below-list geometry at ${width}px`, { tag: '@firefox' }, async ({ page, browserName }) => {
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

  test('repeated mockup comments keep distinct entry drafts and exact CSS coordinates', { tag: '@firefox' }, async ({ page }) => {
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

  // Spec validation (3): the exact comparison opener, its routes and retry; Check Once Built 1.
  test('the comparison Mockup half opens that exact file at its declared size through its own routes, with retry and its own draft', { tag: '@firefox' }, async ({ page }) => {
    const { made, group } = await comparisonFixture(page, 390);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route('**/comparison/group/e0/mockup', (route) => route.fulfill({ status: 503 }), { times: 1 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(group.getByRole('button', { name: 'Retry mockup' })).toBeVisible();
    await group.getByRole('button', { name: 'Retry mockup' }).click();
    const open = group.getByRole('link', { name: 'Open full size — Mockup' });
    await expect(open).toHaveAttribute('href', /\/app\/picture\?.*comparison=group&entry=e0&view=mockup/); // the picture URL is still there
    await open.click();
    const o = page.locator('.mo-dialog');
    await expect(o.locator('.mg-eyebrow').first()).toHaveText('Mockup'); await expect(o.locator('.mo-title')).toHaveText('Today');
    await expect(o.locator('.mo-info')).toHaveText('390 × 844');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#comparison-proof')).toBeVisible();
    await expect(o.locator('iframe')).toHaveAttribute('sandbox', '');
    await expect(o.locator('.mg-item')).toHaveCount(1); await expect(o.locator('.mo-rail')).toBeHidden(); // one screen, no gallery stand-in
    await o.locator('.mo-files').click();
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('href', new RegExp(`/threads/${made.id}/comparison/group/e0/download$`));
    const png = page.waitForRequest((r) => r.url().endsWith('/comparison/group/e0/mockup') && r.method() === 'GET');
    await o.locator('.mo-dl-png').click(); await png;
    await o.locator('.mo-files').click();
    // The comment names the bound file and its declared dimensions, not a gallery member with a similar title.
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const c = await popupVp(page).boundingBox(); await page.mouse.click(c.x + c.width / 2, c.y + c.height / 2);
    await o.locator('.spot-text').fill('Bound original'); await o.getByRole('button', { name: 'Send comment' }).click();
    const sent = page.locator('#chat .human').filter({ hasText: 'Bound original' }); await expect(sent).toHaveCount(1);
    expect(await sent.innerText()).toContain('Comment on mockup "Today" (docs/plans/historical/artifacts/thread-v3.html, 390x844) at x=');
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
  });

  test('a 404 for the comparison Mockup is terminal in the popup and a 503 offers Retry', async ({ page }) => {
    const { made, group } = await comparisonFixture(page, 390);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.frameLocator('[data-key="comparison:group"] iframe').locator('#comparison-proof')).toBeVisible();
    await page.route('**/comparison/group/e0/download', (route) => route.fulfill({ status: 503 }), { times: 1 });
    await group.getByRole('link', { name: 'Open full size — Mockup' }).click();
    const o = page.locator('.mo-dialog');
    await expect(o.locator('.mp-message')).toHaveText(/Mockup unavailable\. Please try again\./);
    await o.locator('.mp-message').getByRole('button', { name: 'Retry' }).click();
    await expect(page.frameLocator('.mo-dialog iframe').locator('#comparison-proof')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.route('**/comparison/group/e0/download', (route) => route.fulfill({ status: 404 }), { times: 1 });
    await group.getByRole('link', { name: 'Open full size — Mockup' }).click();
    await expect(o.locator('.mp-message')).toHaveText('Mockup unavailable.');
    await expect(o.locator('.mp-message').getByRole('button', { name: 'Retry' })).toHaveCount(0);
    await o.locator('.mo-files').click();
    await expect(o.locator('.mo-dl-png')).toBeDisabled();
  });

  // Check Once Built 1.
  test('a late comparison response after the popup closed and another original opened changes nothing', { tag: '@firefox' }, async ({ page }) => {
    const { made, group } = await comparisonFixture(page, 390);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.frameLocator('[data-key="comparison:group"] iframe').locator('#comparison-proof')).toBeVisible();
    let release, held; const gate = new Promise((resolve) => { release = resolve; }); const arrived = new Promise((resolve) => { held = resolve; });
    await page.route('**/comparison/group/e0/download', async (route) => { held(); await gate; await route.fulfill({ contentType: 'text/html', body: '<body style="margin:0;background:white"><h1 id="late-proof">Late original</h1></body>' }); });
    await group.getByRole('link', { name: 'Open full size — Mockup' }).click();
    const o = page.locator('.mo-dialog');
    await arrived; // the request is held at the route before the popup closes
    await expect(o.locator('.mp-message')).toHaveText('Loading mockup…');
    await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
    await group.getByRole('button', { name: /Thread/ }).click();
    await group.getByRole('link', { name: 'Open full size — Mockup' }).click();
    await expect(o.locator('.mo-title')).toHaveText('Thread');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#comparison-proof')).toBeVisible();
    await popupSettled(page);
    await o.getByRole('button', { name: 'Zoom in' }).click(); await o.getByRole('button', { name: 'Zoom in' }).click();
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const c = await popupVp(page).boundingBox(); await page.mouse.click(c.x + c.width / 2, c.y + c.height / 3);
    await o.locator('.spot-text').fill('Seeded on Thread');
    const before = { state: await popupState(page), pin: await o.locator('.spot-pin').boundingBox(), srcdoc: await o.locator('iframe').getAttribute('srcdoc') };
    const late = page.waitForResponse((r) => r.url().includes('/comparison/group/e0/download'));
    release(); await (await late).finished(); // the stale response has completed before anything is asserted
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    expect(await popupState(page)).toEqual(before.state);
    expect(await o.locator('iframe').getAttribute('srcdoc')).toBe(before.srcdoc);
    await expect(o.locator('.mo-title')).toHaveText('Thread');
    await expect(o.locator('.spot-text')).toHaveValue('Seeded on Thread'); expect(await o.locator('.spot-pin').boundingBox()).toEqual(before.pin);
    await expect(page.frameLocator('.mo-dialog iframe').locator('#late-proof')).toHaveCount(0);
    // Shortcuts act on the open viewer once, and only while focus is in it.
    await popupVp(page).focus(); await page.keyboard.press('-');
    const stepped = await popupState(page); near(stepped.k, before.state.k / 1.25, 0.001);
    await expect(o.locator('.picture-viewport')).toHaveCount(1);
  });

  // Check Once Built 2, for a comparison's Mockup half: ordinary polls and the row paging away change nothing; the bound file or its media going away does.
  test('the comparison Mockup stays put across polls and paging and becomes unavailable, with its draft, when its exact file or media is gone', { tag: '@firefox' }, async ({ page }) => {
    const { made, group, entries, state } = await comparisonFixture(page, 390);
    await page.setViewportSize({ width: 1440, height: 900 });
    const hits = []; page.on('request', (r) => { if (r.url().includes('/comparison/group/e0/mockup')) hits.push(r.url()); });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.frameLocator('[data-key="comparison:group"] iframe').locator('#comparison-proof')).toBeVisible();
    await group.getByRole('link', { name: 'Open full size — Mockup' }).click();
    const o = page.locator('.mo-dialog');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#comparison-proof')).toBeVisible(); await popupSettled(page);
    await o.getByRole('button', { name: 'Zoom in' }).click(); await o.getByRole('button', { name: 'Zoom in' }).click();
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const c = await popupVp(page).boundingBox(); await page.mouse.click(c.x + c.width * 0.5, c.y + c.height * 0.4);
    await o.locator('.spot-text').fill('Bound to this exact file');
    const polls = async (n) => { for (let i = 0; i < n; i++) await page.waitForResponse((r) => isChatPoll(new URL(r.url()), made.id), { timeout: 30000 }); };
    const frame = await o.locator('iframe').elementHandle(); const before = { state: await popupState(page), pin: await o.locator('.spot-pin').boundingBox() };
    hits.length = 0;
    // Ordinary polls, then the row leaving the loaded page: neither is a removal, so nothing is rebuilt or fetched again.
    await polls(2); state.off = true; await polls(2);
    await expect(o.locator('.mp-veil')).toBeHidden();
    expect(await frame.evaluate((n) => n.isConnected)).toBe(true); expect(hits).toEqual([]);
    expect(await popupState(page)).toEqual(before.state); expect(await o.locator('.spot-pin').boundingBox()).toEqual(before.pin);
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeEnabled();
    state.off = false;
    // The row now binds a different file: that is not this original any more.
    const bound = entries[0].mockup;
    entries[0].mockup = { ...bound, file: 'docs/plans/historical/artifacts/thread-v4.html' };
    await expect(o.locator('.mp-veil')).toBeVisible({ timeout: 30000 });
    await expect(o.locator('.mp-veil')).toHaveText('This screen is no longer available.');
    await expect(o.locator('.spot-text')).toHaveValue('Bound to this exact file'); await expect(o.locator('.spot-text')).toHaveAttribute('readonly', '');
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled(); await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
    expect(await popupState(page)).toEqual(before.state);
    await o.locator('.mo-files').click();
    await expect(o.locator('.mo-dl-png')).toBeDisabled(); await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true');
    // The same file back: the same viewer, available again with the draft it kept.
    entries[0].mockup = bound;
    await expect(o.locator('.mp-veil')).toBeHidden({ timeout: 30000 });
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeEnabled();
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('href', /\/comparison\/group\/e0\/download$/);
    // Its media being reported unavailable does the same.
    entries[0].mockup = { ...bound, availability: 'unavailable' };
    await expect(o.locator('.mp-veil')).toBeVisible({ timeout: 30000 });
    await expect(o.locator('.spot-text')).toHaveValue('Bound to this exact file');
  });

  // Check Once Built 2, for the legacy image pair's Mockup half: its card and embedded file decide whether the original is still there.
  test('the image pair Mockup goes unavailable, with its draft, when its card is retracted or names another file, and comes back with the same file', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const made = await seed(); const card = await seedImage(made);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.card-image .image-half').nth(1).getByRole('link', { name: 'Open full size' }).click();
    const o = page.locator('.mo-dialog');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#proof')).toBeVisible(); await popupSettled(page);
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const c = await popupVp(page).boundingBox(); await page.mouse.click(c.x + c.width * 0.5, c.y + c.height * 0.3);
    await o.locator('.spot-text').fill('Pair draft');
    await expect(o.locator('.mp-veil')).toBeHidden();
    const patch = (fn) => ctx.patch(made.id, (t) => fn(t.cards.find((k) => k.id === card.id)));
    await patch((k) => { k.mockup.graph = 'other'; }); // the embedded file names another screen
    await expect(o.locator('.mp-veil')).toBeVisible({ timeout: 30000 });
    await expect(o.locator('.spot-text')).toHaveValue('Pair draft'); await expect(o.locator('.spot-text')).toHaveAttribute('readonly', '');
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled();
    await o.locator('.mo-files').click(); await expect(o.locator('.mo-dl-png')).toBeDisabled(); await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true');
    await patch((k) => { k.mockup.graph = 'home'; }); // the same file again
    await expect(o.locator('.mp-veil')).toBeHidden({ timeout: 30000 });
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeEnabled();
    await patch((k) => { k.retracted_at = new Date().toISOString(); }); // the card is retracted
    await expect(o.locator('.mp-veil')).toBeVisible({ timeout: 30000 });
    await expect(o.locator('.spot-text')).toHaveValue('Pair draft');
  });
});

// ============================================================================================
// The Mockups popup: the original at its declared size in a zoomable canvas, with spot comments in it.
// ============================================================================================
const popupVp = (page) => page.locator('.mo-dialog .picture-viewport');
const popupState = (page) => popupVp(page).evaluate((el) => ({ k: Number(el.dataset.zoom), x: Number(el.dataset.tx), y: Number(el.dataset.ty), w: el.clientWidth, h: el.clientHeight }));
const popupSettled = (page) => page.evaluate(async () => { await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); });
// A synthetic touch pointer dispatched on the element the finger is on, as the picture-zoom spec does.
async function finger(target, type, id, x, y) {
  await target.evaluate((el, p) => el.dispatchEvent(new PointerEvent(p.type, {
    bubbles: true, cancelable: true, pointerType: 'touch', pointerId: p.id, isPrimary: p.id === 1,
    clientX: p.x, clientY: p.y, button: p.type === 'pointermove' ? -1 : 0, buttons: p.type === 'pointerup' ? 0 : 1,
  })), { type, id, x, y });
}
// Opens the popup on a three-screen current set whose first screen is larger than any canvas: 1600 x 1000.
async function popupWorld(page, { sizes = [['Route overview', 1600, 1000], ['Route overview, wide', 1200, 680], ['Gear checklist', 390, 1200]], open = true, design = null } = {}) {
  const made = await seed();
  const cards = await designCards(made, sizes);
  // `design(cards)` gives the saved versions, oldest first, and which is current; by default one version holds every screen.
  const plan = design ? design(cards) : { versions: [{ members: cards }], current: 1 };
  await setDesign(made, plan.versions, plan.current);
  await fillerCards(made, 3);
  await injectDesign(page, made, { replies: [], dropLegacy: true, after: 'card:fill-1:1' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  if (open) {
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    if (await page.locator('.mo-dialog .mo-views').isVisible()) await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
    if (sizes[0][3]) await expect(page.frameLocator('.mo-dialog iframe').locator('body')).toBeVisible();
    else await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText(sizes[0][0]);
    await popupSettled(page);
  }
  return { made, cards };
}
const setTheme = async (page, mode) => {
  await page.evaluate(async (mode) => {
    const url = '/wheelchair/api/settings/theme'; const now = await (await fetch(url)).json();
    const response = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preset: 'default', mode, accent: null, revision: now.revision }) });
    if (!response.ok) throw new Error(await response.text());
  }, mode);
  await page.reload(); await expect(page.locator('html')).toHaveAttribute('data-theme-mode', mode);
};
// The point of the original under client coordinates (the 1px frame border sits outside the declared size).
const originalAt = (page, p) => page.locator('.mo-dialog iframe').evaluate((el, a) => {
  const r = el.getBoundingClientRect(); const k = (r.width - 2 * (r.width / el.offsetWidth)) / el.clientWidth;
  const scale = r.width / el.offsetWidth;
  return { x: Math.round((a.p.x - r.left - scale) / scale), y: Math.round((a.p.y - r.top - scale) / scale), scale, k };
}, { p });

test.describe('Mockups popup, desktop', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  // Spec validation (1): theme and the approved desktop geometry. Capture: desktop dark, the second screen at Version 2, at fit.
  test('desktop dark: centred dialog, themed canvas, 260px rail with a compact list, the second screen at Version 2 opened at fit', { tag: '@firefox' }, async ({ page }) => {
    await popupWorld(page, { open: false, sizes: [['Route overview', 1200, 680, SAMPLE_DESKTOP], ['Route overview, wide', 1200, 680, SAMPLE_DESKTOP], ['Gear checklist', 390, 1200]],
      design: (c) => ({ versions: [{ members: [c[2]] }, { members: c, changed: [c[0], c[1]] }], current: 2 }) });
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    const o = page.locator('.mo-dialog');
    await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
    await pickScreen(page, '.mg-item >> nth=1');
    await expect(o.locator('.mo-name')).toHaveText('Route overview, wide');
    await expect(page.frameLocator('.mo-dialog iframe').locator('h1')).toHaveText('Cedar Ridge Loop'); await popupSettled(page);
    await expect(o.locator('.mo-title')).toHaveText('3 screens · latest Version 2');
    await expect(o.locator('.mo-info')).toHaveText('Version 2 · 1200 × 680');
    const dialog = await boxOf(o), head = await boxOf(o.locator('.mo-head')), rail = await boxOf(o.locator('.mo-rail')), canvas = await boxOf(popupVp(page)), tool = await boxOf(o.locator('.mo-tool'));
    near(dialog.left, 24, 1); near(dialog.top, 24, 1); near(1440 - dialog.right, 24, 1); near(900 - dialog.bottom, 24, 1);
    near(head.height, 65, 2); near(tool.height, 62, 2); // the approved header and toolbar bands
    near(rail.right - rail.left, 260, 1); near(rail.right, dialog.right - 1, 1.5);
    expect(canvas.left).toBeGreaterThanOrEqual(dialog.left); expect(canvas.right).toBeLessThanOrEqual(rail.left + 1);
    expect(tool.bottom).toBeLessThanOrEqual(canvas.top + 1);
    // Fit leaves the approved breathing margin: the 1200 x 680 original at 78%, about 97px in from each side of the canvas.
    const fitted = await popupState(page);
    near(fitted.k, 0.78, 0.01); expect(await o.locator('.mo-zoom [data-action="zoom-reset"]').innerText()).toBe('78%');
    // The approved Fit is marked on by its accent text alone: pressed, no fill and no inset outline, as the rendered reference draws it.
    const fit = o.getByRole('button', { name: 'Fit to view' });
    await expect(fit).toHaveAttribute('aria-pressed', 'true');
    expect(await fit.evaluate((n) => { const k = getComputedStyle(n); return [k.backgroundColor, k.boxShadow, k.color]; })).toEqual(['rgba(0, 0, 0, 0)', 'none', 'rgb(169, 205, 240)']);
    const shown = await boxOf(o.locator('.picture-mockup-wrap'));
    near(shown.left - canvas.left, 97, 4); near(canvas.right - shown.right, 97, 4); near(shown.right - shown.left, 936, 8);
    // The popup's inset is its own: the standalone picture page keeps its 16px fit padding (the picture specs cover it).
    expect(fitted.x).toBeGreaterThan(90);
    // The rail: a heading, a compact list of three 44px rows, and the keys right under it; no other paragraph.
    const list = await boxOf(o.locator('.mo-rail .mg-list')), keys = await boxOf(o.locator('.mo-keys')), listHead = await boxOf(o.locator('.mo-rail .mg-list-head'));
    const rows = await o.locator('.mo-rail .mg-item').evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().height));
    expect(rows).toHaveLength(3); for (const h of rows) near(h, 44, 0.5); // the approved 44px rows, selected or not
    // Each row reads on one line (number, then name) and its badge shows the version only; what changed stays in the name and tooltip.
    const lines = await o.locator('.mo-rail .mg-item').evaluateAll((items) => items.map((n) => {
      const num = n.querySelector('.mg-num').getBoundingClientRect(), name = n.querySelector('.mg-name').getBoundingClientRect(), chip = n.querySelector('.mg-chip');
      return { sameLine: Math.abs((num.top + num.bottom) / 2 - (name.top + name.bottom) / 2) < 3 && num.right <= name.left + 1, chip: chip && chip.textContent, label: n.getAttribute('aria-label'), title: n.title };
    }));
    expect(lines.map((l) => l.sameLine)).toEqual([true, true, true]);
    expect(lines.map((l) => l.chip)).toEqual(['V2', 'V2', 'V1']);
    // All three version badges, the unchanged Gear checklist V1 included, share the approved green treatment (#1d2a23 fill on the dark theme).
    const chipLooks = await o.locator('.mo-rail .mg-item > .mg-chip').evaluateAll((nodes) => nodes.map((n) => { const k = getComputedStyle(n); return k.backgroundColor + '|' + k.borderTopColor + '|' + k.color; }));
    expect(chipLooks).toHaveLength(3); expect(new Set(chipLooks).size).toBe(1);
    expect(chipLooks[0].split('|')[0]).toBe('rgb(29, 42, 35)');
    expect(lines.map((l) => l.label)).toEqual(['1 Route overview, V2 · changed', '2 Route overview, wide, V2 · changed', '3 Gear checklist, V1 · unchanged']);
    expect(lines.map((l) => l.title)).toEqual(lines.map((l) => l.label));
    expect(list.height).toBeLessThan(rows.reduce((a, h) => a + h, 0) + 8); // no stretching beyond its rows
    near(list.top - listHead.bottom, 6, 3); near(keys.top - list.bottom, 12, 3);
    expect(rail.bottom - keys.bottom).toBeGreaterThan(300); // the rest of the rail is empty, as approved
    await expect(o.locator('.mo-rail p:visible')).toHaveCount(1);
    await expect(o.locator('.mo-keys')).toHaveText('Click outside the mockup first, then Esc closes.');
    // Fit and 100%: Fit is the one marked while the view is fitted.
    const s = await popupState(page);
    expect(s.k).toBeLessThan(1);
    await expect(o.locator('.picture-zoom-controls [data-action="zoom-reset"]')).toHaveText(`${Math.round(s.k * 100)}%`);
    await expect(o.getByRole('button', { name: 'Fit to view' })).toHaveAttribute('aria-pressed', 'true');
    await expect(o.getByRole('button', { name: 'Actual size' })).toHaveAttribute('aria-pressed', 'false');
    const on = await o.getByRole('button', { name: 'Fit to view' }).evaluate((n) => ({ bg: getComputedStyle(n).backgroundColor, ink: getComputedStyle(n).color }));
    const off = await o.getByRole('button', { name: 'Actual size' }).evaluate((n) => ({ bg: getComputedStyle(n).backgroundColor, ink: getComputedStyle(n).color }));
    expect(on.ink).not.toBe(off.ink); // the default dark popup marks the current zoom by its accent text alone, as the rendered reference does
    await o.getByRole('button', { name: 'Actual size' }).click();
    await expect(o.getByRole('button', { name: 'Actual size' })).toHaveAttribute('aria-pressed', 'true'); await expect(o.getByRole('button', { name: 'Fit to view' })).toHaveAttribute('aria-pressed', 'false');
    await o.getByRole('button', { name: 'Fit to view' }).click();
    // The toolbar carries Comment on a spot after the zoom group.
    const zoom = await boxOf(o.locator('.mo-zoom')), comment = await boxOf(o.locator('.mo-spot-host .spot-btn'));
    expect(comment.left).toBeGreaterThan(zoom.right); near(comment.right, dialog.right - 17, 3);
    const frame = await boxOf(o.locator('iframe'));
    near((frame.left + frame.right) / 2, (canvas.left + canvas.right) / 2, 1); near((frame.top + frame.bottom) / 2, (canvas.top + canvas.bottom) / 2, 1);
    expect(frame.left).toBeGreaterThanOrEqual(canvas.left); expect(frame.right).toBeLessThanOrEqual(canvas.right);
    const look = await page.evaluate(() => {
      const probe = document.createElement('div'); probe.style.background = 'var(--figure)'; document.body.append(probe);
      const figure = getComputedStyle(probe).backgroundColor; probe.remove();
      const q = (s) => getComputedStyle(document.querySelector(s));
      return { figure, canvas: q('.mo-dialog .picture-viewport').backgroundColor, scrim: q('.mo-scrim').backgroundColor, frame: q('.mo-dialog iframe').backgroundColor, mode: document.documentElement.dataset.themeMode };
    });
    expect(look.canvas).toBe(look.figure); expect(look.mode).toBe('dark'); expect(look.scrim).toBe('rgba(0, 0, 0, 0.8)');
    expect(look.frame).toBe('rgb(255, 255, 255)'); // the original keeps its own surface
    await expect(page.frameLocator('.mo-dialog iframe').locator('h1')).toHaveCSS('font-size', '46px');
    await page.mouse.move(2, 2); // the pointer rests outside the dialog, so no control shows a hover tint
    await shot(page, 'popup-desktop-dark-fit');
  });

  test('light theme: the surface and scrim follow the app, the original keeps its colours', { tag: '@firefox' }, async ({ page }) => {
    await popupWorld(page, { open: false });
    await setTheme(page, 'light');
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Route overview');
    const look = await page.evaluate(() => {
      const probe = document.createElement('div'); probe.style.background = 'var(--figure)'; document.body.append(probe);
      const figure = getComputedStyle(probe).backgroundColor; probe.remove();
      const q = (s) => getComputedStyle(document.querySelector(s));
      return { figure, canvas: q('.mo-dialog .picture-viewport').backgroundColor, scrim: q('.mo-scrim').backgroundColor, dialog: q('.mo-dialog').backgroundColor };
    });
    expect(look.canvas).toBe(look.figure); expect(look.scrim).toBe('rgba(0, 0, 0, 0.4)');
    const [r, g, b] = look.canvas.match(/\d+/g).map(Number); expect((r + g + b) / 3).toBeGreaterThan(180); // a light theme's canvas is light
  });
  // Spec validation (6): wheel axes, mouse drag, pinch/ctrl-wheel, keyboard shortcuts, actual size and fit.
  test('the wheel moves the view along its own axes, pinch and ctrl-wheel zoom, and the thread behind stays put', { tag: '@firefox' }, async ({ page }) => {
    await popupWorld(page);
    await page.getByRole('button', { name: 'Zoom in' }).click(); await page.getByRole('button', { name: 'Zoom in' }).click(); await popupSettled(page);
    await page.locator('.mo-modes').getByRole('button', { name: 'Move' }).click();
    const before = await popupState(page); const scrollY = await page.evaluate(() => window.scrollY);
    const box = await popupVp(page).boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 120); await expect.poll(async () => (await popupState(page)).y).toBeLessThan(before.y);
    let s = await popupState(page);
    near(s.y, before.y - 120, 1); near(s.x, before.x, 0.5); near(s.k, before.k, 0.0001);
    await page.mouse.wheel(90, 0); await expect.poll(async () => (await popupState(page)).x).toBeLessThan(before.x);
    s = await popupState(page); near(s.x, before.x - 90, 1); near(s.y, before.y - 120, 1);
    await page.mouse.wheel(-40, -30); await expect.poll(async () => (await popupState(page)).x).toBeGreaterThan(before.x - 90);
    s = await popupState(page); near(s.x, before.x - 50, 1); near(s.y, before.y - 90, 1);
    // ctrl + wheel is the browser's pinch on a trackpad: it zooms and does not pan.
    await page.keyboard.down('Control'); await page.mouse.wheel(0, -200); await page.keyboard.up('Control');
    await expect.poll(async () => (await popupState(page)).k).toBeGreaterThan(before.k);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  });

  test('keyboard: plus, minus, zero, one and the arrows act on the focused canvas only', async ({ page }) => {
    await popupWorld(page);
    const fit = (await popupState(page)).k;
    await page.locator('.mo-dialog .mo-files').focus(); await page.keyboard.press('+');
    near((await popupState(page)).k, fit, 0.0001); // focus is not in the canvas
    await popupVp(page).focus(); await expect(popupVp(page)).toBeFocused();
    await page.keyboard.press('+'); await expect.poll(async () => (await popupState(page)).k).toBeGreaterThan(fit);
    await page.keyboard.press('1'); await expect.poll(async () => (await popupState(page)).k).toBeCloseTo(1, 3);
    const before = await popupState(page);
    await page.keyboard.press('ArrowLeft'); await expect.poll(async () => (await popupState(page)).x).toBeGreaterThan(before.x);
    near((await popupState(page)).x, before.x + 48, 1); // the view moves left, so the content moves 48px right
    await page.keyboard.press('ArrowDown'); await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('-'); await expect.poll(async () => (await popupState(page)).k).toBeLessThan(1);
    await page.keyboard.press('0'); await expect.poll(async () => (await popupState(page)).k).toBeCloseTo(fit, 3);
    // A second popup's shortcuts cannot reach the first one's listeners: they went with it.
    await page.keyboard.press('Escape'); await expect(page.locator('.mo-dialog')).toHaveCount(0);
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
    await popupSettled(page);
    await page.locator('.mo-dialog .mo-files').focus(); await page.keyboard.press('+');
    near((await popupState(page)).k, fit, 0.0001);
  });
  test('Fit and actual size buttons, drag to pan, and zoom limits', { tag: '@firefox' }, async ({ page }) => {
    await popupWorld(page);
    const fit = (await popupState(page)).k;
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await page.getByRole('button', { name: 'Actual size' }).click(); near((await popupState(page)).k, 1, 0.0001);
    await expect(page.locator('.mo-dialog [data-action="zoom-reset"]')).toHaveText('100%');
    const box = await popupVp(page).boundingBox(); const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const s0 = await popupState(page);
    await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 60, from.y + 40, { steps: 5 }); await page.mouse.up();
    const s1 = await popupState(page); near(s1.x - s0.x, 60, 1); near(s1.y - s0.y, 40, 1);
    await page.getByRole('button', { name: 'Fit to view' }).click(); near((await popupState(page)).k, fit, 0.0001);
    for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Zoom in' }).click({ force: true, trial: false }).catch(() => {});
    expect((await popupState(page)).k).toBeLessThanOrEqual(4.0001);
    await expect(page.getByRole('button', { name: 'Zoom in' })).toBeDisabled();
  });
  // Spec validation (7): coordinates after zoom and pan, and a failed send keeps the draft.
  test('a pin placed after zoom and pan sends the original coordinates; a failed send keeps the draft', { tag: '@firefox' }, async ({ page }) => {
    await popupWorld(page);
    const o = page.locator('.mo-dialog');
    await o.getByRole('button', { name: 'Move', exact: true }).click();
    await page.getByRole('button', { name: 'Zoom in' }).click(); await page.getByRole('button', { name: 'Zoom in' }).click();
    const box = await popupVp(page).boundingBox(); const mid = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(mid.x, mid.y); await page.mouse.down(); await page.mouse.move(mid.x - 80, mid.y - 50, { steps: 4 }); await page.mouse.up();
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const at = { x: mid.x + 37, y: mid.y - 11 };
    const want = await originalAt(page, at);
    await page.mouse.click(at.x, at.y);
    await expect(o.locator('.spot-pin')).toBeVisible();
    // Pan and zoom again with the draft open: the pin stays on the same original pixel.
    const pinned = async () => { const b = await o.locator('.spot-pin').boundingBox(); return originalAt(page, { x: b.x + b.width / 2, y: b.y + b.height }); }; // the pin's point is the bottom centre of its box
    const first = await pinned(); near(first.x, want.x, 2); near(first.y, want.y, 2);
    await page.mouse.move(mid.x, mid.y); await page.mouse.down(); await page.mouse.move(mid.x + 70, mid.y + 20, { steps: 4 }); await page.mouse.up();
    await page.getByRole('button', { name: 'Zoom out' }).click(); await popupSettled(page);
    const later = await pinned(); near(later.x, want.x, 3); near(later.y, want.y, 3);
    await expect(o.locator('.spot-pin')).toHaveCount(1); // panning never replaced the mark
    await o.locator('.spot-text').fill('Move the heading up');
    let fail = true;
    await page.route((url) => url.pathname.endsWith(`/api/threads/${(page.url().match(/id=([^&#]+)/) || [])[1]}/messages`), async (route) => {
      if (route.request().method() === 'POST' && fail) { await route.fulfill({ status: 500, json: { error: 'boom' } }); return; }
      await route.continue();
    });
    await o.getByRole('button', { name: 'Send comment' }).click();
    await expect(o.locator('.spot-error')).toContainText('Comment not sent');
    await expect(o.locator('.spot-text')).toHaveValue('Move the heading up'); await expect(o.locator('.spot-pin')).toBeVisible();
    fail = false;
    await o.getByRole('button', { name: 'Send comment' }).click();
    const sent = page.locator('#chat .human').filter({ hasText: 'Move the heading up' }); await expect(sent).toHaveCount(1);
    const text = await sent.innerText();
    expect(text).toContain('Comment on mockup "Route overview" (docs/plans/dark/graphs/design1.html, 1600x1000) at x=');
    const m = /at x=(\d+), y=(\d+):/.exec(text); expect(m).toBeTruthy();
    near(Number(m[1]), want.x, 3); near(Number(m[2]), want.y, 3);
    await expect(o.locator('.spot-layer')).toBeHidden();
  });

  // Spec validation (8): keyboard-only placement through Send, with the outside-the-original disable.
  test('keyboard-only placement: pan the centre mark over a spot, place it, type and send; outside the original it is disabled', async ({ page }) => {
    await popupWorld(page);
    const o = page.locator('.mo-dialog');
    await o.getByRole('button', { name: 'Comment on a spot' }).focus(); await page.keyboard.press('Enter');
    await expect(o.locator('.mp-center')).toBeVisible();
    const place = o.getByRole('button', { name: 'Place pin at center' });
    await expect(place).toBeEnabled();
    // Pan the original far away: the centre is then outside it and placement is off.
    await popupVp(page).focus();
    await page.keyboard.press('1');
    for (let i = 0; i < 40; i++) await page.keyboard.press('Shift+ArrowLeft');
    await expect(place).toBeDisabled(); await expect(o.locator('.mp-center')).toHaveClass(/off/);
    for (let i = 0; i < 40; i++) await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press('0');
    await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowDown'); // move the original so a known spot sits under the mark
    await expect(place).toBeEnabled();
    const c = await boxOf(popupVp(page)); const want = await originalAt(page, { x: (c.left + c.right) / 2, y: (c.top + c.bottom) / 2 });
    await place.focus(); await page.keyboard.press('Enter');
    await expect(o.locator('.spot-pin')).toBeVisible();
    await expect(o.locator('.spot-text')).toBeFocused();
    await page.keyboard.type('Centre pin by keyboard');
    await page.keyboard.press('Tab'); await expect(o.getByRole('button', { name: 'Move pin' })).toBeFocused();
    await page.keyboard.press('Tab'); await expect(o.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
    await page.keyboard.press('Tab'); await expect(o.getByRole('button', { name: 'Send comment' })).toBeFocused();
    await page.keyboard.press('Enter');
    const sent = page.locator('#chat .human').filter({ hasText: 'Centre pin by keyboard' }); await expect(sent).toHaveCount(1);
    const m = /at x=(\d+), y=(\d+):/.exec(await sent.innerText());
    near(Number(m[1]), want.x, 3); near(Number(m[2]), want.y, 3);
  });
});

test.describe('Mockups popup, phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  const PHONE_SIZES = [['Home, tonight', 560, 900], ['Home', 390, 844], ['Settings', 390, 1200]];
  const layer = (page) => page.locator('.mo-dialog .spot-layer');
  // A one-finger drag on the layer: down, a few moves, up.
  async function drag(page, from, dx, dy) {
    const t = layer(page);
    await finger(t, 'pointerdown', 1, from.x, from.y);
    for (let i = 1; i <= 4; i++) await finger(t, 'pointermove', 1, from.x + dx * i / 4, from.y + dy * i / 4);
    await finger(t, 'pointerup', 1, from.x + dx, from.y + dy);
  }

  // Spec validation (4): the phone Files sheet is hidden while the popup is open and comes back with focus on the same entry.
  test('a phone Files entry opens its original in the popup; closing returns to the Files sheet focused on that entry, also after the original was retracted', async ({ page }) => {
    const { made, cards } = await popupWorld(page, { open: false, sizes: PHONE_SIZES });
    const toggle = async () => { await page.getByRole('button', { name: 'Files', exact: true }).click(); };
    await toggle(); await expect(page.locator('#files-sheet')).toBeVisible();
    const entry = page.locator('#files-sheet').getByRole('link', { name: 'Settings', exact: true });
    await entry.click();
    const o = page.locator('.mo-dialog'); await expect(o).toBeVisible();
    await expect(page.locator('#files-sheet')).toBeHidden();
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Settings');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(o).toHaveCount(0); await expect(page.locator('#files-sheet')).toBeVisible();
    await expect(entry).toBeFocused();
    // The original is retracted while the popup is open; its Files entry remains.
    await entry.click(); await expect(o).toBeVisible();
    await ctx.patch(made.id, (t) => { t.cards.find((c) => c.id === cards[2].id).retracted_at = new Date().toISOString(); });
    await expect(o.locator('.mp-veil')).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(o).toHaveCount(0);
    await expect(page.locator('#files-sheet')).toBeVisible();
    await expect(entry).toBeFocused(); // the Files list still names the retracted original, so focus returns to its entry
  });

  // Spec validation (4): the phone Files sheet's own fallbacks, with the entry or the whole list removed by a poll while the popup is open.
  test('a phone Files popup whose entry has left the thread closes onto the reopened Files sheet, focused on its Close', async ({ page }) => {
    const { made, cards } = await popupWorld(page, { open: false, sizes: PHONE_SIZES });
    const o = page.locator('.mo-dialog'); const sheet = page.locator('#files-sheet');
    await page.getByRole('button', { name: 'Files', exact: true }).click(); await expect(sheet).toBeVisible();
    await sheet.getByRole('link', { name: 'Settings', exact: true }).click(); await expect(o).toBeVisible(); await expect(sheet).toBeHidden();
    // Only that entry leaves the thread (not retracted, gone): the list still has the others, so the sheet reopens, on its Close.
    await ctx.patch(made.id, (t) => { t.cards = t.cards.filter((k) => k.id !== cards[2].id); });
    await expect(o.locator('.mp-veil')).toBeVisible({ timeout: 30000 });
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(o).toHaveCount(0); await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('link', { name: 'Settings', exact: true })).toHaveCount(0);
    await expect(sheet.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
    await expect(page.locator('#files-close')).toBeFocused();
  });
  test('a phone Files popup whose whole list has left the thread closes onto the thread header, since there is no sheet to reopen', async ({ page }) => {
    // The project copy panel would keep the sheet non-empty, so it is told there is nothing to switch to.
    await page.route('**/api/threads/*/try', (route) => route.fulfill({ json: { version: 'v1', state: 'none', target_available: true, nothing_new: true, refused: null, kept: [], last: null } }));
    const { made, cards } = await popupWorld(page, { open: false, sizes: PHONE_SIZES });
    const o = page.locator('.mo-dialog'); const sheet = page.locator('#files-sheet');
    await page.getByRole('button', { name: 'Files', exact: true }).click(); await expect(sheet).toBeVisible();
    await sheet.getByRole('link', { name: 'Home', exact: true }).click(); await expect(o).toBeVisible(); await expect(sheet).toBeHidden();
    await ctx.patch(made.id, (t) => { t.cards = t.cards.filter((k) => !cards.some((c) => c.id === k.id)); delete t.gallery; });
    await expect(o.locator('.mp-veil')).toBeVisible({ timeout: 30000 });
    await expect(o).toBeVisible(); // the popup outlives its gallery and its Files entries
    await expect(page.locator('[data-head-focus="files-toggle"]')).toBeHidden({ timeout: 30000 }); // nothing left to list
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(o).toHaveCount(0); await expect(sheet).toBeHidden();
    await expect(page.locator('#head-menu-toggle')).toBeFocused();
  });

  // Spec validation (1): theme and the approved phone geometry. Capture: phone light, the second screen at Version 2 and 100%, with a placed unsent draft.
  test('phone light: compact header, picker and zoom row, canvas, and the composer under it with Move pin, Cancel and Send comment', { tag: '@firefox' }, async ({ page }) => {
    await popupWorld(page, { open: false, sizes: [['Home', 390, 844], ['Home, tonight', 560, 900, SAMPLE_PHONE], ['Settings', 390, 1200]],
      design: (c) => ({ versions: [{ members: [c[2]] }, { members: c, changed: [c[0], c[1]] }], current: 2 }) });
    await setTheme(page, 'light');
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    const o = page.locator('.mo-dialog');
    await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
    await pickScreen(page, '.mg-item >> nth=1');
    await expect(page.frameLocator('.mo-dialog iframe').locator('h1')).toHaveText('Wind down in ten minutes'); await popupSettled(page);
    const dialog = await boxOf(o);
    near(dialog.left, 8, 1); near(dialog.top, 8, 1); near(390 - dialog.right, 8, 1); near(844 - dialog.bottom, 8, 1);
    // The head names the selected screen and its version on one readable line.
    const title = o.locator('.mo-title'); await expect(title).toHaveText('Home · Version 2');
    expect(await title.evaluate((n) => n.scrollHeight <= n.clientHeight + 1 && n.scrollWidth <= n.clientWidth + 1)).toBe(true); // shown whole, not cut off
    near((await boxOf(o.locator('.mo-head'))).height, 61, 1); // the approved header band: one line of title under the eyebrow
    await expect(o).toHaveAccessibleName('Home, tonight · Version 2'); // the full name stays in the dialog's name, the tooltip and the picker
    await expect(title).toHaveAttribute('title', 'Home, tonight · Version 2');
    // Close and Send comment use the approved deep blue with white text in the default light theme.
    const closeLook = await o.getByRole('button', { name: 'Close', exact: true }).evaluate((n) => ({ bg: getComputedStyle(n).backgroundColor, ink: getComputedStyle(n).color }));
    expect(closeLook).toEqual({ bg: 'rgb(31, 111, 184)', ink: 'rgb(255, 255, 255)' }); { const [r, g, b] = closeLook.bg.match(/\d+/g).map(Number); expect(b).toBeGreaterThan(r + 80); expect(b).toBeLessThan(200); expect(g).toBeLessThan(140); }
    await expect(o.locator('.mo-head .mg-eyebrow')).toHaveText('Current mockups');
    await expect(o.getByRole('button', { name: 'Choose a screen' })).toContainText('2/3 Home, tonight');
    for (const name of ['Version history', 'Files', 'Close']) { const b = await o.getByRole('button', { name, exact: name === 'Close' }).boundingBox(); expect(b.width).toBeGreaterThanOrEqual(43.9); expect(b.height).toBeGreaterThanOrEqual(43.9); }
    for (const name of ['Zoom out', 'Zoom in', 'Fit to view']) { const b = await o.getByRole('button', { name }).boundingBox(); expect(b.height).toBeGreaterThanOrEqual(43.9); expect(b.width).toBeGreaterThanOrEqual(39.9); }
    await expect(o.getByRole('button', { name: 'Actual size' })).toBeHidden();
    // Zoom to 100%, mark a spot on the Start session button, and write a comment; the canvas stays above the composer.
    await o.getByRole('button', { name: 'Reset zoom' }).click(); await popupSettled(page);
    expect(Math.abs((await popupState(page)).k - 1)).toBeLessThan(0.005);
    await expect(o.getByRole('button', { name: 'Fit to view' })).toHaveAttribute('aria-pressed', 'false'); // at 100% Fit is not the marked one
    await expect(o.getByRole('button', { name: 'Comment on a spot' })).toBeVisible();
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    // With the composer open its own Cancel is the way out: the toolbar carries no second one.
    await expect(o.locator('.mo-spot-host .spot-btn')).toBeHidden(); await expect(o.getByRole('button', { name: /Cancel spot comment|Comment on a spot/ })).toHaveCount(0);
    const c = await popupVp(page).boundingBox();
    // The approved capture: the 560 x 900 sample at 100%, its corner 96px left of and 60px above the canvas (plus the frame's 1px border),
    // with the pin's point on the Start session button at (392, 324) of the sample.
    const here = await popupState(page);
    await finger(popupVp(page), 'pointerdown', 1, c.x + 200, c.y + 200);
    for (let i = 1; i <= 4; i++) await finger(popupVp(page), 'pointermove', 1, c.x + 200 + (-97 - here.x) * i / 4, c.y + 200 + (-61 - here.y) * i / 4);
    await finger(popupVp(page), 'pointerup', 1, c.x + 200 - 97 - here.x, c.y + 200 - 61 - here.y);
    await popupSettled(page);
    const crop = await popupState(page); near(crop.x, -97, 1); near(crop.y, -61, 1);
    const frameBox = await o.locator('iframe').boundingBox();
    const at = { x: frameBox.x + 1 + 392, y: frameBox.y + 1 + 324 };
    const want = await originalAt(page, at);
    await page.touchscreen.tap(at.x, at.y);
    await expect(o.locator('.spot-pin')).toBeVisible();
    await o.locator('.spot-text').fill('Make this button taller and move it above the fold.');
    await popupSettled(page);
    const tip = async () => { const b = await o.locator('.spot-pin').boundingBox(); return originalAt(page, { x: b.x + b.width / 2, y: b.y + b.height }); };
    const placed = await tip(); near(placed.x, want.x, 2); near(placed.y, want.y, 2); // the pin's point is the marked pixel
    await page.mouse.move(2, 2); // the pointer rests outside the dialog, so no control shows a hover tint
    // Typing and placing settled the canvas; put the approved crop back (a pan with the pin placed keeps the pin on its pixel).
    const now = await popupState(page);
    await drag(page, { x: c.x + 200, y: c.y + 200 }, -97 - now.x, -61 - now.y); await popupSettled(page);
    const framed = await popupState(page); near(framed.x, -97, 1); near(framed.y, -61, 1);
    await shot(page, 'popup-phone-light-zoom-draft'); // the approved state: before the pan check below moves the crop
    // The composer: heading and status on one row, a 64px text area, then Move pin, Cancel and Send comment.
    const heading = await boxOf(o.locator('.spot-title')), status = await boxOf(o.locator('.spot-status'));
    near(heading.top, status.top, 4); expect(status.left).toBeGreaterThan(heading.right);
    await expect(o.locator('.spot-title')).toHaveText('Comment on a spot'); await expect(o.locator('.spot-status')).toHaveText('Pin placed · stays put as you pan');
    expect(status.height).toBeLessThan(20); // one line at 390px
    // The empty error row takes no room (it showed 8px under the actions); Send comment is 14px as approved and wraps to two lines at 390px.
    await expect(o.locator('.spot-error')).toHaveText(''); expect(await o.locator('.spot-error').evaluate((n) => getComputedStyle(n).display)).toBe('none');
    const sendBox = await boxOf(o.getByRole('button', { name: 'Send comment', exact: true }));
    expect(await o.getByRole('button', { name: 'Send comment', exact: true }).evaluate((n) => { const k = getComputedStyle(n); return k.fontSize; })).toBe('14px');
    // At 390px the label's rendered text takes exactly two nonempty lines (a DOM Range over the existing text), with "comment" whole on the second.
    const lines = await o.getByRole('button', { name: 'Send comment', exact: true }).evaluate((n) => {
      const r = document.createRange(); r.selectNodeContents(n);
      const tops = [];
      for (const k of r.getClientRects()) {
        if (k.width > 0 && k.height > 0 && !tops.some((t) => Math.abs(t - k.top) < 2)) tops.push(k.top);
      }
      const words = [];
      const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
      let t;
      while ((t = w.nextNode())) {
        for (const m of t.data.matchAll(/\S+/g)) {
          const q = document.createRange(); q.setStart(t, m.index); q.setEnd(t, m.index + m[0].length);
          const rects = [...q.getClientRects()].filter((k) => k.width > 0);
          words.push({ word: m[0], lines: new Set(rects.map((k) => Math.round(k.top))).size });
        }
      }
      return { count: tops.length, words };
    });
    expect(lines.count).toBe(2); expect(lines.words).toEqual([{ word: 'Send', lines: 1 }, { word: 'comment', lines: 1 }]);
    near(sendBox.bottom, 844 - 8 - 1 - 10, 1); // only the composer's 10px padding and the dialog's border sit under the actions
    const sendLook = await o.getByRole('button', { name: 'Send comment', exact: true }).evaluate((n) => ({ bg: getComputedStyle(n).backgroundColor, ink: getComputedStyle(n).color }));
    expect(sendLook).toEqual({ bg: 'rgb(31, 111, 184)', ink: 'rgb(255, 255, 255)' }); expect(sendLook.bg).toBe(closeLook.bg);
    const text = await boxOf(o.locator('.spot-text')), canvas = await boxOf(popupVp(page));
    near(text.height, 64, 2); expect(canvas.bottom).toBeLessThanOrEqual(heading.top); expect(canvas.height).toBeGreaterThan(300);
    const row = {}; for (const name of ['Move pin', 'Cancel', 'Send comment']) { const b = await o.getByRole('button', { name, exact: true }).boundingBox(); row[name] = b; expect(b.height).toBeGreaterThanOrEqual(43.9); expect(b.y + b.height).toBeLessThanOrEqual(844 - 8 + 0.5); }
    expect(row['Send comment'].x).toBeGreaterThan(row['Cancel'].x); expect(row['Cancel'].x).toBeGreaterThan(row['Move pin'].x);
    expect(row['Send comment'].width).toBeGreaterThan(row['Cancel'].width); // Send comment takes the larger share
    near(row['Move pin'].y, row['Send comment'].y, 1);
    // The pin is the app's themed teardrop, not a red dot, and the same pin follows a pan.
    const pin = await o.locator('.spot-pin').evaluate((n) => { const b = getComputedStyle(n, '::before'), a = getComputedStyle(n, '::after'); return { fill: b.backgroundColor, radius: b.borderRadius, border: b.borderTopColor, dot: a.backgroundColor }; });
    const accent = await page.evaluate(() => { const p = document.createElement('div'); p.style.background = 'var(--accent-vis)'; document.body.append(p); const v = getComputedStyle(p).backgroundColor; p.remove(); return v; });
    expect(pin.fill).toBe(accent); expect(pin.radius).toContain('50%'); expect(pin.border).toBe('rgb(255, 255, 255)'); expect(pin.dot).toBe('rgb(255, 255, 255)');
    await drag(page, { x: c.x + 60, y: c.y + 120 }, -30, -20);
    const panned = await tip(); near(panned.x, want.x, 3); near(panned.y, want.y, 3);
    const look = await page.evaluate(() => { const probe = document.createElement('div'); probe.style.background = 'var(--figure)'; document.body.append(probe); const f = getComputedStyle(probe).backgroundColor; probe.remove(); return { f, canvas: getComputedStyle(document.querySelector('.mo-dialog .picture-viewport')).backgroundColor, scrim: getComputedStyle(document.querySelector('.mo-scrim')).backgroundColor }; });
    expect(look.canvas).toBe(look.f); expect(look.scrim).toBe('rgba(0, 0, 0, 0.4)');

  });

  // A 320px phone keeps every essential control inside the dialog with no sideways overflow.
  test('a 320px phone keeps the header, picker, zoom row, composer and its actions reachable', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await popupWorld(page, { sizes: PHONE_SIZES });
    const o = page.locator('.mo-dialog');
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const c = await popupVp(page).boundingBox();
    await page.touchscreen.tap(c.x + c.width * 0.5, c.y + c.height * 0.5);
    await o.locator('.spot-text').fill('Narrow');
    const d = await boxOf(o);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    expect(await o.evaluate((n) => n.scrollWidth <= n.clientWidth + 1)).toBe(true);
    for (const name of ['Version history', 'Files', 'Close', 'Zoom out', 'Zoom in', 'Fit to view', 'Choose a screen', 'Move pin', 'Cancel', 'Send comment']) {
      const b = await o.getByRole('button', { name, exact: name === 'Close' || name === 'Cancel' || name === 'Files' }).boundingBox();
      expect(b.x, name).toBeGreaterThanOrEqual(d.left - 0.5); expect(b.x + b.width, name).toBeLessThanOrEqual(d.right + 0.5);
      expect(b.y, name).toBeGreaterThanOrEqual(d.top - 0.5); expect(b.y + b.height, name).toBeLessThanOrEqual(d.bottom + 0.5);
      expect(b.height, name).toBeGreaterThanOrEqual(43.9);
    }
    expect((await popupVp(page).boundingBox()).height).toBeGreaterThan(60);
  });

  // Spec validation (9): one-finger pan after the pin, Move pin to place again, pinch.
  test('after a pin one finger pans and keeps the mark; Move pin places again; pinch zooms', { tag: '@firefox' }, async ({ page }) => {
    await popupWorld(page, { sizes: PHONE_SIZES });
    const o = page.locator('.mo-dialog');
    await o.getByRole('button', { name: 'Zoom in' }).click(); await o.getByRole('button', { name: 'Zoom in' }).click(); await popupSettled(page);
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const c = await popupVp(page).boundingBox();
    const at = { x: c.x + c.width * 0.5, y: c.y + c.height * 0.5 };
    const want = await originalAt(page, at);
    await page.touchscreen.tap(at.x, at.y);
    await expect(o.locator('.spot-pin')).toBeVisible();
    const pinBox = async () => { const b = await o.locator('.spot-pin').boundingBox(); return originalAt(page, { x: b.x + b.width / 2, y: b.y + b.height }); };
    near((await pinBox()).x, want.x, 2); near((await pinBox()).y, want.y, 2);
    await expect(o.getByRole('button', { name: 'Move pin' })).toBeEnabled();
    const s0 = await popupState(page);
    await drag(page, { x: c.x + 100, y: c.y + 150 }, -60, -40);
    const s1 = await popupState(page); near(s1.x - s0.x, -60, 2); near(s1.y - s0.y, -40, 2);
    await expect(o.locator('.spot-pin')).toHaveCount(1); await expect(o.locator('.spot-rect')).toBeHidden();
    near((await pinBox()).x, want.x, 3); near((await pinBox()).y, want.y, 3); // the pin stayed on its pixel
    // Move pin: back to placement, the old mark stays until a new one is committed.
    await o.getByRole('button', { name: 'Move pin' }).click(); await popupSettled(page);
    await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
    await expect(o.locator('.mp-center')).toBeVisible(); await expect(o.locator('.spot-pin')).toBeVisible();
    const moved = { x: c.x + c.width * 0.3, y: c.y + c.height * 0.3 };
    const want2 = await originalAt(page, moved);
    await page.touchscreen.tap(moved.x, moved.y);
    near((await pinBox()).x, want2.x, 3); near((await pinBox()).y, want2.y, 3);
    await expect(o.locator('.mp-center')).toBeHidden();
    await expect(o.getByRole('button', { name: 'Move pin' })).toBeEnabled();
    // A pinch with the draft open zooms and keeps the mark.
    const before = await popupState(page);
    const vp = popupVp(page); const m = { x: c.x + c.width / 2, y: c.y + c.height / 2 };
    await finger(vp, 'pointerdown', 1, m.x - 30, m.y); await finger(vp, 'pointerdown', 2, m.x + 30, m.y);
    for (let i = 1; i <= 5; i++) { await finger(vp, 'pointermove', 1, m.x - 30 - i * 12, m.y); await finger(vp, 'pointermove', 2, m.x + 30 + i * 12, m.y); }
    await finger(vp, 'pointerup', 1, m.x - 90, m.y); await finger(vp, 'pointerup', 2, m.x + 90, m.y);
    expect((await popupState(page)).k).toBeGreaterThan(before.k * 1.5);
    near((await pinBox()).x, want2.x, 4); near((await pinBox()).y, want2.y, 4);
    await expect(o.locator('.spot-pin')).toHaveCount(1);
  });

  // Spec validation (10): the phone keyboard shrinks and offsets only the visual viewport.
  test('with the soft keyboard simulated by the visual viewport, the focused composer, Send and Cancel stay reachable', { tag: '@firefox' }, async ({ page }) => {
    await page.addInitScript(() => {
      const target = new EventTarget();
      window.__vv = { height: window.innerHeight, width: window.innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 };
      for (const key of ['height', 'width', 'offsetTop', 'offsetLeft', 'scale']) Object.defineProperty(target, key, { get: () => window.__vv[key] });
      Object.defineProperty(target, 'pageTop', { get: () => window.__vv.offsetTop }); Object.defineProperty(target, 'pageLeft', { get: () => 0 });
      Object.defineProperty(window, 'visualViewport', { configurable: true, value: target });
    });
    await popupWorld(page, { sizes: PHONE_SIZES });
    const o = page.locator('.mo-dialog');
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const c = await popupVp(page).boundingBox();
    await page.touchscreen.tap(c.x + c.width * 0.5, c.y + c.height * 0.5);
    await o.locator('.spot-text').focus(); await page.keyboard.type('Keyboard is open');
    const layoutHeight = await page.evaluate(() => window.innerHeight);
    const visible = async () => page.evaluate(() => ({ top: window.__vv.offsetTop, bottom: window.__vv.offsetTop + window.__vv.height }));
    const inside = async (name, exact = true) => {
      const v = await visible(); const b = await o.getByRole('button', { name, exact }).boundingBox();
      expect(b.y, name + ' top').toBeGreaterThanOrEqual(v.top - 0.5); expect(b.y + b.height, name + ' bottom').toBeLessThanOrEqual(v.bottom + 0.5);
    };
    // The keyboard takes 420px: the layout viewport keeps its height.
    for (const [height, offsetTop] of [[424, 0], [424, 96], [360, 200]]) {
      await page.evaluate((v) => { window.__vv.height = v.height; window.__vv.offsetTop = v.offsetTop; window.visualViewport.dispatchEvent(new Event('resize')); window.visualViewport.dispatchEvent(new Event('scroll')); }, { height, offsetTop });
      await popupSettled(page);
      expect(await page.evaluate(() => window.innerHeight)).toBe(layoutHeight);
      const v = await visible(); const d = await boxOf(o);
      expect(d.top).toBeGreaterThanOrEqual(v.top - 0.5); expect(d.bottom).toBeLessThanOrEqual(v.bottom + 0.5);
      await expect(o.locator('.spot-text')).toBeFocused();
      const t = await boxOf(o.locator('.spot-text')); expect(t.top).toBeGreaterThanOrEqual(v.top); expect(t.bottom).toBeLessThanOrEqual(v.bottom);
      await inside('Send comment'); await inside('Cancel'); await inside('Close');
      expect((await popupVp(page).boundingBox()).height).toBeGreaterThan(40);
    }
    await page.evaluate(() => { window.__vv.height = window.innerHeight; window.__vv.offsetTop = 0; window.visualViewport.dispatchEvent(new Event('resize')); });
    await popupSettled(page);
    near((await boxOf(o)).bottom, 836, 1.5);
  });
});

test.describe('Mockups popup, Files, versions and integrated checks', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  // Spec validation (5): exact HTML and PNG actions for the selected original, and PNG failure.
  test('Files in the popup offers the selected original\'s HTML and PNG; a failed PNG is reported and HTML stays available', async ({ page }) => {
    const { cards } = await popupWorld(page, { sizes: [['Route overview', 390, 300], ['Settings', 390, 300]] });
    const o = page.locator('.mo-dialog');
    await expect(o.locator('.mo-files-view')).toBeHidden();
    await o.locator('.mo-files').click();
    await expect(o.locator('.mo-files-view')).toBeVisible(); await expect(o.locator('.mo-files')).toHaveAttribute('aria-expanded', 'true');
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('href', new RegExp(`/mockups/${cards[0].id}/download$`));
    const html = page.waitForEvent('download'); await o.locator('.mo-dl-html').click();
    expect((await html).suggestedFilename()).toMatch(/\.html$/);
    const png = page.waitForEvent('download'); await o.locator('.mo-dl-png').click();
    expect((await png).suggestedFilename()).toMatch(/^Route-overview\.png$/);
    await expect(o.locator('.mo-files-note')).toBeHidden();
    // The actions follow the selected screen.
    await pickScreen(page, '.mg-item >> nth=1');
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('href', new RegExp(`/mockups/${cards[1].id}/download$`));
    // PNG creation fails: the view says so, and the HTML download still works.
    await page.route(new RegExp(`/mockups/${cards[1].id}/html`), (route) => route.fulfill({ status: 500, body: 'no' }));
    await o.locator('.mo-dl-png').click();
    await expect(o.locator('.mo-files-note')).toHaveText('This browser could not make a PNG of this mockup. Download HTML instead.');
    await expect(o.locator('.mo-dl-html')).not.toHaveAttribute('aria-disabled', 'true');
    await expect(o.locator('.mo-dl-png')).toBeEnabled();
    const again = page.waitForEvent('download'); await o.locator('.mo-dl-html').click(); expect((await again).suggestedFilename()).toMatch(/\.html$/);
    // Open thread files closes the popup and opens the thread's own list; the popup does not copy that list.
    await expect(o.locator('.mo-files-view .file, .mo-files-view .file-row')).toHaveCount(0);
    await o.getByRole('button', { name: 'Open thread files' }).click();
    await expect(o).toHaveCount(0);
    await expect(page.locator('#files a.file.graph').first()).toBeFocused();
  });

  // Spec validation (2): an older version and a standalone mockup.
  test('an older version opens its own originals with the history intact, and a standalone card opens as a single screen', async ({ page }) => {
    const made = await seed();
    const [a1, a2, b2, solo] = await designCards(made, [['Today · phone', 390, 260], ['Today · phone v2', 390, 300], ['Settings', 390, 300], ['Standalone', 390, 260]]);
    await setDesign(made, [{ members: [a1] }, { members: [a2, b2], changed: [a2, b2] }], 2);
    await ctx.patch(made.id, (t) => { t.gallery.versions[1].members = [a2.id, b2.id]; });
    await fillerCards(made, 3);
    await injectDesign(page, made, { replies: [], dropLegacy: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    const o = page.locator('.mo-dialog');
    await o.getByRole('button', { name: 'Version history' }).click();
    await o.locator('.mo-history-item').filter({ hasText: 'Version 1' }).click();
    await expect(o.locator('.mo-title')).toHaveText('1 screen · Version 1');
    await expect(o.locator('.mg-eyebrow').first()).toHaveText('Earlier version');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Today · phone');
    await expect(o.locator('.mo-files-view')).toBeHidden();
    await o.locator('.mo-files').click(); // closes the history, opens Files
    await expect(o.locator('.mo-history')).toBeHidden();
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('href', new RegExp(`/mockups/${a1.id}/download$`));
    await o.locator('.mo-history-toggle').click();
    await o.locator('.mo-return').click();
    await expect(o.locator('.mo-title')).toHaveText('2 screens · latest Version 2');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Today · phone v2');
    await page.keyboard.press('Escape');
    // A standalone mockup card, with no set named, opens as a single screen with no version history.
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#card-${solo.id}`);
    await page.locator('#files').getByRole('link', { name: 'Standalone', exact: true }).click();
    await expect(o.locator('.mg-eyebrow').first()).toHaveText('Mockup');
    await expect(o.locator('.mo-title')).toHaveText('Standalone');
    await expect(o.getByRole('button', { name: /Version history|Hide history/ })).toBeHidden();
    await expect(o.locator('.mo-rail')).toBeHidden();
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Standalone');
  });

  // Check Once Built 2 and Spec validation (11 is the unchanged picture routes, covered by the neighbouring specs).
  test('a selected original retracted by a poll while zoomed with an unsent draft stays identified as unavailable and keeps its draft', { tag: '@firefox' }, async ({ page }) => {
    const { made, cards } = await popupWorld(page);
    const o = page.locator('.mo-dialog');
    await o.getByRole('button', { name: 'Zoom in' }).click(); await o.getByRole('button', { name: 'Zoom in' }).click(); await popupSettled(page);
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const c = await popupVp(page).boundingBox(); await page.mouse.click(c.x + c.width * 0.55, c.y + c.height * 0.45);
    await o.locator('.spot-text').fill('Keep me');
    const before = { state: await popupState(page), pin: await o.locator('.spot-pin').boundingBox() };
    await ctx.patch(made.id, (t) => { t.cards.find((card) => card.id === cards[0].id).retracted_at = new Date().toISOString(); });
    await expect(o.locator('.mp-veil')).toBeVisible({ timeout: 20000 });
    await expect(o.locator('.mp-veil')).toHaveText('This screen is no longer available.');
    await expect(o.locator('.mg-item').first()).toContainText('Unavailable screen'); // the list names it as unavailable after the poll
    await expect(o.locator('.mg-item').first()).toHaveAttribute('aria-current', 'true'); // still the selected one, not a neighbour
    await expect(o.locator('.spot-text')).toHaveValue('Keep me');
    expect(await popupState(page)).toEqual(before.state); expect(await o.locator('.spot-pin').boundingBox()).toEqual(before.pin);
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled();
    await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
    // A click on the canvas does not move the pin of an unavailable original.
    await page.mouse.click(c.x + c.width * 0.2, c.y + c.height * 0.2);
    expect(await o.locator('.spot-pin').boundingBox()).toEqual(before.pin);
    await o.locator('.mo-files').click();
    await expect(o.locator('.mo-dl-png')).toBeDisabled(); await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true');
    await expect(o.getByRole('button', { name: 'Open thread files' })).toBeEnabled();
    // The pin cannot be moved while unavailable, and the neighbouring original never shows under this draft.
    await expect(o.locator('iframe')).toHaveCount(1);
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Route overview');
    // Another original opens beside it without the draft.
    await pickScreen(page, '.mg-item >> nth=1');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Route overview, wide');
    await expect(o.locator('.spot-text')).toBeHidden();
  });

  // Spec validation (3): the legacy gallery row's opener carries the viewed version and returns to that same row.
  test('the legacy gallery row opens its viewed version in that version\'s order on the chosen screen and returns to its own link; the picture URL stays on the link', async ({ page }) => {
    const made = await seed(); const cards = await galleryCards(made, 3);
    await setVersions(made, [cards.slice(0, 2), cards], 2);
    await page.route('**/api/threads/*/chat?*', async (route) => {
      if (new URL(route.request().url()).searchParams.get('compact') !== '1') return route.fallback();
      const { response, json } = await fetchUnconditionalChat(route); fulfillChatJson(route, response, json);
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const gallery = page.locator('.gallery'); await expect(gallery).toHaveCount(1);
    await gallery.locator('summary').click(); await gallery.getByRole('button', { name: /^Version 1/ }).click();
    await gallery.getByRole('button', { name: 'Next ›' }).click();
    await expect(gallery.locator('.gallery-title')).toHaveText('Screen 2');
    const link = gallery.getByRole('link', { name: 'Open full size' });
    await expect(link).toHaveAttribute('href', new RegExp(`/app/picture\\?thread=${made.id}&card=${cards[1].id}`)); // the direct picture URL stays
    await link.click();
    const o = page.locator('.mo-dialog');
    await expect(o.locator('.mg-eyebrow').first()).toHaveText('Earlier version');
    await expect(o.locator('.mo-title')).toHaveText('2 screens · Version 1');
    await expect(o.locator('.mg-item')).toHaveCount(2); // Version 1's own order, not the lone card and not the current set
    await expect(o.locator('.mg-item[aria-current="true"]')).toContainText('Screen 2');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 2');
    await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
    await expect(gallery.locator('.gallery-actions a.btn')).toBeFocused(); // the same row's own link
    await expect(gallery.locator('.gallery-title')).toHaveText('Screen 2');
    // A modified click leaves the popup alone and goes to the picture page in a new tab.
    const pictureUrl = new URL(await link.getAttribute('href'), ctx.server.url).href;
    const [tab] = await Promise.all([page.context().waitForEvent('page', { timeout: 10000 }), link.click({ modifiers: ['Control'] })]);
    // Chromium can leave Playwright's cached tab URL empty after the
    // navigation. Check the destination in the new document itself.
    try {
      await expect.poll(() => tab.evaluate(() => location.href).catch(error => error.message),
        { timeout: 10000 }).toBe(pictureUrl);
    } finally { await tab.close(); }
    await expect(o).toHaveCount(0);
  });
  // Spec validation (3): an opener names one original; it gets exactly that one, in its version's order only when that version is known and holds it.
  test('a reply whose version is unknown, or does not hold its screen, opens that screen alone and never another original', { tag: '@firefox' }, async ({ page }) => {
    const made = await seed(); const { phone1, desktop, phone2, reply } = await phoneOnlyReply(made);
    const aged = { ...reply, id: 'r2', version_id: 'v-aged-out' };              // a version the thread no longer has
    const wrong = { ...reply, id: 'r3', version_id: 'v1' };                       // v1 exists but holds phone1 and desktop, not phone2
    await injectDesign(page, made, { replies: [aged, wrong], dropLegacy: true, after: 'card:fill-0:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const o = page.locator('.mo-dialog');
    const downloads = [];
    page.on('request', (r) => { if (r.url().includes('/download')) downloads.push(r.url()); });
    for (const key of ['r2', 'r3']) {
      const g = designGroup(page, key); await g.scrollIntoViewIfNeeded();
      const link = g.getByRole('link', { name: 'Open full size' }); await link.click();
      await expect(o.locator('.mg-item')).toHaveCount(1); await expect(o.locator('.mo-rail')).toBeHidden();
      await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Today · phone');
      expect(downloads.some((url) => url.includes('/mockups/' + phone2.id + '/download'))).toBe(true);
      expect(downloads.some((url) => [phone1.id, desktop.id].some((id) => url.includes('/mockups/' + id + '/download')))).toBe(false);
      await page.keyboard.press('Escape'); await expect(o).toHaveCount(0); await expect(link).toBeFocused();
    }
  });
  // Check Once Built 2, kept through a poll that also removes the gallery: the popup's sole original.
  test('a sole original retracted in the same poll that removes its gallery stays identified, with its draft read-only and nothing fetched', { tag: '@firefox' }, async ({ page }) => {
    const { made, cards } = await popupWorld(page, { sizes: [['Only screen', 800, 600]] });
    const o = page.locator('.mo-dialog');
    await o.getByRole('button', { name: 'Zoom in' }).click(); await popupSettled(page);
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const c = await popupVp(page).boundingBox(); await page.mouse.click(c.x + c.width * 0.5, c.y + c.height * 0.5);
    await o.locator('.spot-text').fill('Keep me');
    const before = { state: await popupState(page), pin: await o.locator('.spot-pin').boundingBox(), title: await o.locator('.mo-title').innerText(), eyebrow: await o.locator('.mg-eyebrow').first().textContent() };
    const fetched = []; page.on('request', (r) => { if (/\/mockups\/[^/]+\/(html|download)/.test(r.url())) fetched.push((async () => { const e = await r.frame().frameElement().catch(() => null); return r.url() + ' ' + (e ? await e.evaluate((n) => n.closest('.mo-dialog') ? 'popup' : n.outerHTML.slice(0, 80)) : 'page'); })()); });
    await ctx.patch(made.id, (t) => { t.cards.find((k) => k.id === cards[0].id).retracted_at = new Date().toISOString(); delete t.gallery; });
    await expect(o.locator('.mp-veil')).toBeVisible({ timeout: 30000 });
    await expect(o).toBeVisible(); // the popup did not close with the gallery
    await expect(o.locator('.mo-title')).toHaveText(before.title); await expect(o.locator('.mg-eyebrow').first()).toHaveText(before.eyebrow);
    await expect(o.locator('.mg-item')).toHaveCount(1); await expect(o.locator('.mg-item').first()).toHaveAttribute('aria-current', 'true');
    await expect(o.locator('.spot-text')).toHaveValue('Keep me'); await expect(o.locator('.spot-text')).toHaveAttribute('readonly', '');
    expect(await popupState(page)).toEqual(before.state); expect(await o.locator('.spot-pin').boundingBox()).toEqual(before.pin);
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled(); await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
    await expect(o.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled(); // the draft can still be discarded
    await o.locator('.mo-files').click();
    await expect(o.locator('.mo-dl-png')).toBeDisabled(); await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true');
    expect((await Promise.all(fetched)).filter((f) => f.endsWith(' popup'))).toEqual([]); // the popup's canvas fetched nothing (the thread's own inline card is not the popup)
  });

  // Check Once Built 2: leaving the retracted original and coming back, or reopening the popup, shows the same draft and fetches nothing.
  test('a retracted original with a draft shows that draft read-only when selected again or when the popup is reopened, and is never fetched', { tag: '@firefox' }, async ({ page }) => {
    const { made, cards } = await popupWorld(page, { sizes: [['Route overview', 390, 300], ['Settings', 390, 300], ['Gear checklist', 390, 300]] });
    const o = page.locator('.mo-dialog');
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const c = await popupVp(page).boundingBox(); await page.mouse.click(c.x + c.width * 0.4, c.y + c.height * 0.5);
    await o.locator('.spot-text').fill('Keep me');
    await ctx.patch(made.id, (t) => { t.cards.find((k) => k.id === cards[0].id).retracted_at = new Date().toISOString(); });
    await expect(o.locator('.mp-veil')).toBeVisible({ timeout: 30000 });
    const fetched = []; page.on('request', (r) => { if (r.url().includes(`/mockups/${cards[0].id}/`)) fetched.push(r.url()); });
    // Away and back: the same draft, in a composer that cannot send.
    await pickScreen(page, '.mg-item >> nth=1');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Settings'); await expect(o.locator('.spot-text')).toBeHidden();
    await pickScreen(page, '.mg-item >> nth=0');
    await expect(o.locator('.mp-veil')).toBeVisible(); await expect(o.locator('.mg-item[aria-current="true"]')).toContainText('Unavailable screen');
    await expect(o.locator('.spot-text')).toHaveValue('Keep me'); await expect(o.locator('.spot-text')).toHaveAttribute('readonly', '');
    await expect(o.locator('.spot-pin')).toBeVisible(); await expect(o.locator('iframe')).toHaveCount(0);
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled(); await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
    await expect(o.getByRole('button', { name: 'Comment on a spot' })).toHaveCount(0);
    // Close and reopen from the header: the first screen is the retracted one, and its draft is still there.
    await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
    await expect(o.locator('.mp-veil')).toBeVisible(); await expect(o.locator('.spot-text')).toHaveValue('Keep me'); await expect(o.locator('.spot-text')).toHaveAttribute('readonly', '');
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled();
    expect(fetched).toEqual([]);
    // Cancel discards it; the original stays unavailable and nothing else takes its place.
    await o.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(o.locator('.spot-text')).toBeHidden(); await expect(o.locator('.mp-veil')).toBeVisible();
    await expect(o.locator('.mg-item[aria-current="true"]')).toContainText('Unavailable screen');
  });

  // Check Once Built 2: a version that leaves the thread is not a reason to move to the current one.
  test('a version that disappears from the thread leaves the open original, its view and its draft where they were', { tag: '@firefox' }, async ({ page }) => {
    const made = await seed();
    const [a1, b1, a2, b2] = await designCards(made, [['Home v1', 390, 300], ['Settings v1', 390, 300], ['Home v2', 390, 300], ['Settings v2', 390, 300]]);
    await setDesign(made, [{ members: [a1, b1] }, { members: [a2, b2], changed: [a2, b2] }], 2);
    await fillerCards(made, 3);
    await injectDesign(page, made, { replies: [], dropLegacy: true, after: 'card:fill-1:1' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    const o = page.locator('.mo-dialog');
    await page.locator('.mo-dialog .mo-views').getByRole('button', { name: 'One screen' }).click();
    await o.getByRole('button', { name: 'Version history' }).click();
    await o.locator('.mo-history-item[data-version="v1"]').click();
    await o.getByRole('button', { name: 'Hide history' }).click();
    await pickScreen(page, '.mg-item >> nth=1');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Settings v1');
    await o.getByRole('button', { name: 'Zoom in' }).click(); await popupSettled(page);
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
    const c = await popupVp(page).boundingBox(); await page.mouse.click(c.x + c.width * 0.5, c.y + c.height * 0.5);
    await o.locator('.spot-text').fill('Stay on version 1');
    const handle = await o.locator('iframe').elementHandle();
    const before = { state: await popupState(page), pin: await o.locator('.spot-pin').boundingBox() };
    await ctx.patch(made.id, (t) => { t.gallery.versions = t.gallery.versions.filter((v) => v.id !== 'v1'); });
    for (let i = 0; i < 3; i++) await page.waitForResponse((r) => isChatPoll(new URL(r.url()), made.id), { timeout: 30000 }); // the thread now holds only Version 2
    await o.getByRole('button', { name: 'Version history' }).click();
    // Version 1 is no longer a saved version: only Version 2 and the thread's earlier mockups are listed.
    await expect(o.locator('.mo-history-item[data-version="v1"]')).toHaveCount(0); await expect(o.locator('.mo-history-item[data-version="v2"]')).toHaveCount(1); await expect(o.locator('.mo-history-item[data-version="earlier"]')).toHaveCount(1);
    await o.getByRole('button', { name: 'Hide history' }).click();
    await expect(o.locator('.mo-title')).toHaveText('2 screens · Version 1'); await expect(o.locator('.mg-eyebrow').first()).toHaveText('Earlier version');
    await expect(o.locator('.mg-item')).toHaveCount(2); await expect(o.locator('.mg-item[aria-current="true"]')).toContainText('Settings');
    expect(await handle.evaluate((n) => n.isConnected)).toBe(true);
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Settings v1'); // never Version 2's screen
    expect(await popupState(page)).toEqual(before.state); expect(await o.locator('.spot-pin').boundingBox()).toEqual(before.pin);
    await expect(o.locator('.spot-text')).toHaveValue('Stay on version 1'); await expect(o.getByRole('button', { name: 'Send comment' })).toBeEnabled();
    await expect(o.locator('.mp-veil')).toBeHidden();
  });

  // Spec validation (5): a PNG's progress and failure belong to the original it was asked for.
  test('a PNG that is running or has failed belongs to its own screen: the next screen starts clean and the failure waits on its original', async ({ page }) => {
    const { cards } = await popupWorld(page, { sizes: [['Route overview', 390, 300], ['Settings', 390, 300]] });
    const o = page.locator('.mo-dialog');
    await o.locator('.mo-files').click();
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('href', new RegExp(`/mockups/${cards[0].id}/download$`));
    // Hold the first original's PNG source, then fail it while the second screen is selected.
    let release; const gate = new Promise((resolve) => { release = resolve; });
    const answered = page.waitForResponse((r) => r.url().includes(`/mockups/${cards[0].id}/html`));
    await page.route(new RegExp(`/mockups/${cards[0].id}/html`), async (route) => { await gate; await route.fulfill({ status: 500, body: 'no' }); }, { times: 1 });
    await o.locator('.mo-dl-png').click();
    await expect(o.locator('.mo-dl-png')).toBeDisabled(); await expect(o.locator('.mo-dl-png')).toHaveAttribute('aria-busy', 'true');
    await pickScreen(page, '.mg-item >> nth=1');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Settings');
    await expect(o.locator('.mo-dl-png')).toBeEnabled(); await expect(o.locator('.mo-dl-png')).toHaveAttribute('aria-busy', 'false'); // the second screen is not busy
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('href', new RegExp(`/mockups/${cards[1].id}/download$`));
    release(); await answered;
    await page.evaluate(() => new Promise((r) => setTimeout(r, 600))); // the first screen's failure has been handled by now
    await expect(o.locator('.mo-files-note')).toBeHidden();            // and it is not the second screen's
    await expect(o.locator('.mo-dl-png')).toBeEnabled();
    const png = page.waitForEvent('download'); await o.locator('.mo-dl-png').click();
    expect((await png).suggestedFilename()).toBe('Settings.png');       // the second screen exports on its own
    await expect(o.locator('.mo-files-note')).toBeHidden();
    // Back on the first screen its failure is waiting, its HTML access is intact, and it can be tried again.
    await pickScreen(page, '.mg-item >> nth=0');
    await expect(o.locator('.mo-files-note')).toHaveText('This browser could not make a PNG of this mockup. Download HTML instead.');
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('href', new RegExp(`/mockups/${cards[0].id}/download$`)); await expect(o.locator('.mo-dl-html')).not.toHaveAttribute('aria-disabled', 'true');
    await expect(o.locator('.mo-dl-png')).toBeEnabled();
    const again = page.waitForEvent('download'); await o.locator('.mo-dl-png').click();
    expect((await again).suggestedFilename()).toBe('Route-overview.png');
    await expect(o.locator('.mo-files-note')).toBeHidden();
  });

  // Check Once Built 3: an unsent desktop aside draft survives opening, tabbing and closing the popup.
  test('with an open desktop aside and an unsent draft, a mockup opened from chat traps Tab, closes on Escape and returns focus with the aside draft intact', async ({ page }) => {
    const made = await seed(); const { b2, reply } = await twoScreenReply(made, 4);
    const now = new Date().toISOString();
    await ctx.timedTranscript(made.id, [['human', 'Hello', now], ['assistant', 'Words to discuss.', now]]);
    let aside = null;
    await injectDesign(page, made, { replies: [reply], dropLegacy: true, after: 'card:fill-1:1', asides: (json) => {
      const m = (json.items || []).find((i) => i.type === 'assistant' || i.role === 'assistant');
      aside = { id: 'a1', number: 1, anchor: { message_id: m?.id || m?.message_id || '', start: 0, end: 5, quote: 'Words' }, created_at: now, status: 'open', slot: 'standard', cli_id: 'cl', heavy_usable: true, history: [], turn: null, failed: null };
      return [aside];
    } });
    await page.route('**/api/threads/*/asides**', (route) => route.fulfill({ json: aside || {} }));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: /1 asides/ }).click();
    await page.getByRole('button', { name: /Aside 1 ·/ }).click();
    const draft = page.getByLabel('Ask more about this'); await expect(draft).toBeVisible();
    await draft.fill('An unsent aside question');
    const g = designGroup(page, 'r2');
    await g.locator(`.mg-item[data-member="${b2.id}"]`).click();
    const open = g.getByRole('link', { name: 'Open full size' });
    await open.focus(); await page.keyboard.press('Enter');
    const o = page.locator('.mo-dialog'); await expect(o).toBeVisible();
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Settings · phone');
    await expect(page.locator('#aside-panel')).toBeVisible();
    expect(await page.locator('.shell').evaluate((n) => n.inert)).toBe(true);
    for (let i = 0; i < 25; i++) { await page.keyboard.press('Tab'); expect(await page.evaluate(() => !!document.activeElement.closest('.mo-dialog'))).toBe(true); }
    for (let i = 0; i < 6; i++) { await page.keyboard.press('Shift+Tab'); expect(await page.evaluate(() => !!document.activeElement.closest('.mo-dialog'))).toBe(true); }
    await page.keyboard.press('Escape');
    await expect(o).toHaveCount(0);
    await expect(open).toBeFocused();
    await expect(page.locator('#aside-panel')).toBeVisible();
    await expect(draft).toHaveValue('An unsent aside question');
    expect(await page.locator('.shell').evaluate((n) => n.inert)).toBe(false);
  });
});

// Remediation 1: narrow and short windows, and the thread's Files after the popup, at the sizes the approved layouts do not cover.
test.describe('Mockups popup, narrow windows, short visual viewports and Files focus', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  const SIZES = [['Home, tonight', 560, 900], ['Home', 390, 844], ['Settings', 390, 1200]];
  const inside = (b, d, name) => {
    expect(b.x, name).toBeGreaterThanOrEqual(d.left - 0.5); expect(b.x + b.width, name).toBeLessThanOrEqual(d.right + 0.5);
    expect(b.y, name).toBeGreaterThanOrEqual(d.top - 0.5); expect(b.y + b.height, name).toBeLessThanOrEqual(d.bottom + 0.5);
  };

  // Gap 3: resizing an open desktop popup down to 600px (and across the 599/600 boundary) never clips Comment on a spot.
  test('resizing the open popup to 600px and across the phone boundary keeps Comment on a spot visible and usable', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await popupWorld(page, { sizes: SIZES });
    const o = page.locator('.mo-dialog');
    for (const width of [1100, 900, 700, 600, 599, 598, 600, 640, 1000, 600]) {
      await page.setViewportSize({ width, height: 900 }); await popupSettled(page);
      const button = o.getByRole('button', { name: 'Comment on a spot' });
      await expect(button, `${width}px`).toBeVisible();
      inside(await button.boundingBox(), await boxOf(o), `Comment on a spot at ${width}px`);
      for (const name of ['Version history', 'Files', 'Zoom in', 'Fit to view']) inside(await o.getByRole('button', { name }).boundingBox(), await boxOf(o), `${name} at ${width}px`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${width}px`).toBeLessThanOrEqual(width);
      // The button works where it stands: it opens the composer, whose own Cancel closes it again.
      await button.click(); await popupSettled(page);
      await expect(o.locator('.spot-box'), `${width}px`).toBeVisible();
      await o.locator('.spot-box').getByRole('button', { name: 'Cancel', exact: true }).click();
      await expect(o.locator('.spot-box')).toBeHidden();
    }
  });

  // Gap 4: a landscape phone (wide layout viewport) whose visual viewport the keyboard has shrunk to y=85–290.
  test.describe('landscape', () => {
    test.use({ viewport: { width: 844, height: 390 }, hasTouch: true });
    test('the dialog follows a smaller, offset visual viewport and the focused composer, Send and Cancel can be reached in it', { tag: '@firefox' }, async ({ page }) => {
      await page.addInitScript(() => {
        const target = new EventTarget();
        window.__vv = { height: window.innerHeight, width: window.innerWidth, offsetTop: 0, offsetLeft: 0, scale: 1 };
        for (const key of ['height', 'width', 'offsetTop', 'offsetLeft', 'scale']) Object.defineProperty(target, key, { get: () => window.__vv[key] });
        Object.defineProperty(target, 'pageTop', { get: () => window.__vv.offsetTop }); Object.defineProperty(target, 'pageLeft', { get: () => 0 });
        Object.defineProperty(window, 'visualViewport', { configurable: true, value: target });
      });
      await popupWorld(page, { sizes: SIZES });
      const o = page.locator('.mo-dialog');
      await o.getByRole('button', { name: 'Comment on a spot' }).click(); await popupSettled(page);
      const c = await popupVp(page).boundingBox();
      await page.touchscreen.tap(c.x + c.width * 0.5, c.y + c.height * 0.5);
      await o.locator('.spot-text').focus(); await page.keyboard.type('Landscape with the keyboard up');
      const layout = await page.evaluate(() => [window.innerWidth, window.innerHeight]);
      expect(layout).toEqual([844, 390]); // wide enough for the desktop arrangement
      for (const [height, offsetTop] of [[205, 85], [205, 0], [260, 130]]) {
        await page.evaluate((v) => { window.__vv.height = v.height; window.__vv.offsetTop = v.offsetTop; window.visualViewport.dispatchEvent(new Event('resize')); window.visualViewport.dispatchEvent(new Event('scroll')); }, { height, offsetTop });
        await popupSettled(page);
        expect(await page.evaluate(() => [window.innerWidth, window.innerHeight])).toEqual(layout); // the layout viewport stays put
        const top = offsetTop, bottom = offsetTop + height;
        const d = await boxOf(o);
        expect(d.top, `${height}@${offsetTop} dialog top`).toBeGreaterThanOrEqual(top - 0.5); expect(d.bottom, `${height}@${offsetTop} dialog bottom`).toBeLessThanOrEqual(bottom + 0.5);
        await o.locator('.spot-text').focus(); await expect(o.locator('.spot-text')).toBeFocused();
        for (const [name, node] of [['text', o.locator('.spot-text')], ['Send comment', o.getByRole('button', { name: 'Send comment', exact: true })], ['Cancel', o.getByRole('button', { name: 'Cancel', exact: true })]]) {
          await node.scrollIntoViewIfNeeded();
          const b = await node.boundingBox();
          expect(b.y, `${height}@${offsetTop} ${name} top`).toBeGreaterThanOrEqual(top - 0.5); expect(b.y + b.height, `${height}@${offsetTop} ${name} bottom`).toBeLessThanOrEqual(bottom + 0.5);
          inside(b, await boxOf(o), `${name} in the dialog`);
        }
        expect(await o.getByRole('button', { name: 'Send comment', exact: true }).isEnabled()).toBe(true);
      }
      // The keyboard goes away: the dialog returns to its own 24px insets.
      await page.evaluate(() => { window.__vv.height = window.innerHeight; window.__vv.offsetTop = 0; window.visualViewport.dispatchEvent(new Event('resize')); });
      await popupSettled(page);
      const back = await boxOf(o); near(back.top, 8, 1.5); near(390 - back.bottom, 8, 1.5);
    });
  });

  // Gap 5: Open thread files on a desktop whose Files column was collapsed.
  test('Open thread files shows the collapsed desktop Files column and focuses a Files control that works', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => { try { localStorage.setItem('wheelchair.sideCollapsed', '1'); } catch (e) { /* none */ } });
    await popupWorld(page, { sizes: SIZES });
    const o = page.locator('.mo-dialog');
    expect(await page.locator('.shell').evaluate((n) => n.classList.contains('side-collapsed'))).toBe(true);
    await expect(page.locator('#files')).toBeHidden();
    await o.locator('.mo-files').click();
    await o.getByRole('button', { name: 'Open thread files' }).click();
    await expect(o).toHaveCount(0);
    expect(await page.locator('.shell').evaluate((n) => n.classList.contains('side-collapsed'))).toBe(false);
    await expect(page.locator('#files')).toBeVisible(); await expect(page.locator('#side-collapse')).toHaveAttribute('aria-expanded', 'true');
    const focus = await page.evaluate(() => { const a = document.activeElement; const r = a.getBoundingClientRect(); return { inFiles: !!a.closest('#files'), usable: r.width > 0 && r.height > 0 && !a.disabled && !a.closest('[inert]'), tag: a.tagName }; });
    expect(focus).toMatchObject({ inFiles: true, usable: true });
    expect(await page.locator('.shell').evaluate((n) => n.inert)).toBe(false);
    await page.keyboard.press('Tab'); // the page answers the keyboard: focus moves on from the Files control
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
    // The existing toggle works on its first click after the handoff: Hide closes the open column, and only that click saves the choice.
    // (an edge tab that shows on hover, so it is pressed with the keyboard)
    await page.locator('#side-collapse').focus(); await page.keyboard.press('Enter');
    expect(await page.locator('.shell').evaluate((n) => n.classList.contains('side-collapsed'))).toBe(true);
    await expect(page.locator('#side-collapse')).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    expect(await page.locator('.shell').evaluate((n) => n.classList.contains('side-collapsed'))).toBe(false);
  });

  // Gap 6: open from the phone Files sheet, grow the window to a desktop, then close.
  test.describe('phone Files, then a desktop', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });
    for (const collapsed of [false, true]) {
      test(`closing after the window grew to a desktop never reopens the hidden sheet and focuses a visible control${collapsed ? ' (Files column collapsed)' : ''}`, { tag: '@firefox' }, async ({ page }) => {
        if (collapsed) await page.addInitScript(() => { try { localStorage.setItem('wheelchair.sideCollapsed', '1'); } catch (e) { /* none */ } });
        await popupWorld(page, { open: false, sizes: SIZES });
        const o = page.locator('.mo-dialog'); const sheet = page.locator('#files-sheet');
        await page.getByRole('button', { name: 'Files', exact: true }).click(); await expect(sheet).toBeVisible();
        const href = await sheet.getByRole('link', { name: 'Settings', exact: true }).getAttribute('href');
        await sheet.getByRole('link', { name: 'Settings', exact: true }).click();
        await expect(o).toBeVisible(); await expect(sheet).toBeHidden();
        await page.setViewportSize({ width: 1280, height: 900 }); await popupSettled(page);
        await expect(o).toBeVisible();
        await page.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(o).toHaveCount(0);
        // The sheet is not shown at this width, so it must stay closed and nothing behind it may stay inert.
        expect(await page.evaluate(() => ({ hidden: document.getElementById('files-sheet').hidden, inert: [...document.querySelectorAll('#app-nav, .shell, .wc-asst-float')].some((n) => n.inert), cls: document.body.classList.contains('files-sheet-open') })))
          .toEqual({ hidden: true, inert: false, cls: false });
        const where = await page.evaluate((h) => { const a = document.activeElement; const r = a.getBoundingClientRect(); return { visible: r.width > 0 && r.height > 0, entry: a.closest('#files') ? a.getAttribute('href') : null, inHead: !!a.closest('#head'), body: a === document.body }; }, href);
        expect(where.body).toBe(false); expect(where.visible).toBe(true);
        if (collapsed) expect(where.inHead).toBe(true); // the named fallback: the thread header
        else expect(where.entry).toBe(href); // the same entry in the desktop Files column
      });
    }
  });
});
