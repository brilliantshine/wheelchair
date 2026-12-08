'use strict';
// The picture page's screenshot view (docs/plans/mockup-polish S4): an image card's file at its natural
// fitted on a phone with zoom and a Download link; a removed file says so.
const fs = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn } = require('./helpers/app-threads-world');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => { await ctx.reset(); ctx.machine.uploadsDir = path.join(ctx.state, 'uploads'); await signIn(page, ctx); });
test.use({ viewport: { width: 390, height: 844 } });

function crc(buf) { let c, n = 0xffffffff; for (const b of buf) { c = (n ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; n = (n >>> 8) ^ c; } return (n ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; }
// A solid-colour PNG, w x h.
function solid(w, h) {
  const row = Buffer.alloc(1 + w * 3, 0x80); row[0] = 0;
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

async function seed(width = 1200, height = 300, made) {
  made ||= await ctx.make({ cli: 'claude' });
  const dir = path.join(ctx.machine.uploadsDir, made.id); await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, '1-wide.png'); await fs.writeFile(file, solid(width, height));
  const card = await ctx.post(made.id, { kind: 'image', path: file, title: 'Wide screenshot' });
  return { made, card };
}

test('a screenshot loading in place updates the jump-to-latest button', async ({ page }) => {
  const { made } = await seed(280, 2400);
  let firstChat = true;
  await page.route((url) => isChatPoll(url, made.id), async (route) => {
    // Hold subsequent polls so they cannot refresh the button after the image loads.
    if (!firstChat) return;
    firstChat = false;
    await route.continue();
  });
  const screenshot = page.waitForRequest(`**/threads/${made.id}/files/*.png`);
  let imageRoute;
  await page.route(`**/threads/${made.id}/files/*.png`, (route) => { imageRoute = route; });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`, { waitUntil: 'domcontentloaded' });
  await screenshot;
  const jump = page.getByRole('button', { name: 'Jump to the latest message', includeHidden: true });
  await expect(jump).toHaveJSProperty('hidden', true);
  const before = await page.evaluate(() => window.scrollY);
  await imageRoute.continue();
  const image = page.locator('#chat img.card-image');
  await expect.poll(() => image.evaluate((n) => n.naturalHeight)).toBe(2400);
  await expect(jump).toBeVisible();
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
  await jump.click();
  await expect(jump).toBeHidden();
  await expect.poll(() => page.evaluate(() => document.scrollingElement.scrollHeight - window.innerHeight - window.scrollY)).toBeLessThan(5);
});

test('a tall screenshot can bury a decision earlier in the thread', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const decision = await ctx.post(made.id, { kind: 'needs', title: 'Pick a palette', body: 'The palette needs your input.' });
  const { card: screenshot } = await seed(280, 2400, made);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const image = page.locator(`#chat #card-${screenshot.id} img`);
  await expect.poll(() => image.evaluate((node) => node.naturalHeight)).toBe(2400);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const jump = page.getByRole('button', { name: 'Jump to decision' });
  await expect(jump).toBeVisible();
  await jump.click();
  const card = page.locator(`#chat #card-${decision.id}`);
  await expect(card).toBeFocused();
  await expect(card.getByRole('button', { name: 'Keep going' })).toBeInViewport();
  await expect(jump).toBeHidden();
});

test('a 1200px image opens fitted and can be shown at 100%' , async ({ page }) => {
  const { made, card } = await seed();
  await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${card.id}&view=image`);
  const img = page.locator('#picture img');
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((n) => n.complete && n.naturalWidth)).toBe(1200);
  const box = await img.boundingBox();
  const bounds = await page.locator('.picture-viewport').boundingBox();
  expect(box.width).toBeLessThan(1200);
  expect(box.width).toBeLessThanOrEqual(bounds.width);
  expect(box.height).toBeLessThanOrEqual(bounds.height);
  expect(Math.abs(box.x + box.width / 2 - (bounds.x + bounds.width / 2))).toBeLessThanOrEqual(1);
  expect(Math.abs(box.y + box.height / 2 - (bounds.y + bounds.height / 2))).toBeLessThanOrEqual(1);
  await page.locator('[data-action="zoom-reset"]').click();
  expect((await img.boundingBox()).width).toBe(1200);
  const dl = page.locator('#download');
  await expect(dl).toBeVisible();
  expect(await dl.getAttribute('href')).toContain(`/threads/${made.id}/files/`);
  expect(await dl.evaluate(async (n) => (await fetch(n.href)).status)).toBe(200);
});

test('a file removed on archive shows the removal text', async ({ page }) => {
  const { made, card } = await seed();
  await ctx.patch(made.id, (t) => { t.archived = true; t.kept_files = []; });
  await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${card.id}&view=image`);
  await expect(page.locator('#message')).toHaveText('Image removed when the thread was archived');
  await expect(page.locator('#picture img')).toHaveCount(0);
});
