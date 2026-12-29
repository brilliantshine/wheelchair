'use strict';
// Comment on a spot in a mockup (mockup-polish T3): the thread and the picture page.
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');
const { makeTemp } = require('../../test-support/run-dir');

let ctx;
test.use({ viewport: { width: 390, height: 844 } });
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => { await ctx.reset(); ctx.machine.uploadsDir = path.join(ctx.state, 'uploads'); await signIn(page, ctx); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const TEXT = (x, y, c) => `Comment on mockup "Home mockup" (docs/plans/dark/graphs/home.html, 600x900) at x=${x}, y=${y}: ${c}`;

async function seed(width = 600, height = 900) {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'home.html'), '<body style="margin:0;background:#def"><h1 id="proof" style="margin:0">Mockup home</h1></body>');
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  const card = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Home mockup', format: 'mockup', width, height });
  return { made, card };
}
const needs = (id, at) => ({ id, kind: 'needs', title: 'Note ' + id, body: 'Body', at, created_at: at, answered: true, resolved_by: 'user' });
const open = async (page, made) => {
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.card-diagram .mockup-box')).toHaveCount(1);
};
// The mockup is 600x900 shown at box width / 600, so a tap at CSS (px, py) in the layer means round(px / s).
// Firefox PointerEvent delivers subpixel clientY differing from MouseEvent by up to ~0.2px when scrolled, so read the delivered pointerup.
async function tapAt(page, fx, fy) {
  const layer = page.locator('.spot-layer');
  await layer.evaluate((n) => n.scrollIntoView({ block: 'center' })); // clear of the sticky nav
  const r = await layer.boundingBox();
  const s = Math.min(1, r.width / 600);
  const cx = Math.round(r.x + r.width * fx); const cy = Math.round(r.y + r.height * fy); // whole pixels, as touch events give
  await layer.evaluate((n) => {
    window.__spotTap = null;
    n.addEventListener('pointerup', (e) => {
      const b = n.getBoundingClientRect(); window.__spotTap = { x: e.clientX, y: e.clientY, left: b.left, top: b.top, w: b.width, h: b.height };
    }, { capture: true, once: true });
  });
  await page.mouse.click(cx, cy);
  const ev = await page.evaluate(() => window.__spotTap);
  expect(ev).toBeTruthy();
  expect(Math.abs(ev.x - cx)).toBeLessThan(1); expect(Math.abs(ev.y - cy)).toBeLessThan(1);
  return { x: Math.round((ev.x - ev.left) / (ev.w / 600)), y: Math.round((ev.y - ev.top) / (ev.h / 900)), s };
}

test('a tap on a scaled mockup sends the exact message with rounded coordinates', async ({ page }) => {
  const { made } = await seed();
  await open(page, made);
  const bodies = [];
  await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await expect(page.locator('.spot-layer')).toBeVisible();
  const iframe = page.locator('.card-diagram iframe');
  await expect(iframe).toHaveAttribute('sandbox', '');
  const want = await tapAt(page, 0.5, 0.25);
  expect(want.s).toBeLessThan(1);
  await expect(page.locator('.spot-pin')).toBeVisible();
  await expect(page.locator('.spot-text')).toBeVisible();
  // Tapping elsewhere moves the pin and the new point is what gets sent.
  const moved = await tapAt(page, 0.3, 0.5);
  expect(moved.x).not.toBe(want.x);
  await expect(page.locator('.spot-box').getByRole('button', { name: 'Send' })).toBeDisabled(); // empty comment
  await page.locator('.spot-text').fill('Make this wider');
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.spot-layer')).toBeHidden();
  expect(bodies).toEqual([{ text: TEXT(moved.x, moved.y, 'Make this wider') }]);
  await expect(page.locator('#chat .human').last()).toContainText('Make this wider');
});

test('taps at the far corner are clamped to the mockup edge', async ({ page }) => {
  const { made } = await seed();
  await open(page, made);
  const bodies = [];
  await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  // The comment box sticks above the composer, over the mockup: scroll the mockup's bottom edge clear of it.
  await page.locator('.spot-layer').evaluate((n) => window.scrollBy(0, n.getBoundingClientRect().bottom - n.closest('.card').querySelector('.spot-box').getBoundingClientRect().top + 8));
  const r = await page.locator('.spot-layer').boundingBox();
  const corner = { x: r.x + r.width - 0.2, y: r.y + r.height - 0.2 };
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, corner)).toBe('spot-layer');
  await page.mouse.click(corner.x, corner.y);
  await page.locator('.spot-text').fill('corner');
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => bodies.length).toBe(1);
  const m = /at x=(\d+), y=(\d+):/.exec(bodies[0].text);
  expect(Number(m[1])).toBeLessThanOrEqual(599); expect(Number(m[1])).toBeGreaterThanOrEqual(598);
  expect(Number(m[2])).toBeLessThanOrEqual(899); expect(Number(m[2])).toBeGreaterThanOrEqual(898);
});

test('the button is hidden but keeps its space when the thread is archived or has no live lead', async ({ page }) => {
  const { made } = await seed();
  await open(page, made);
  const btn = page.locator('.spot-btn');
  await expect(btn).toHaveCSS('visibility', 'visible');
  const mockup = page.locator('.card-diagram .mockup-box');
  const top = (await mockup.boundingBox()).y;
  await page.evaluate(() => { window.__frame = document.querySelector('.card-diagram iframe'); });
  await ctx.patch(made.id, (t) => t.sessions.forEach((s) => { if (s.role === 'lead') s.live = false; }));
  await expect(btn).toHaveCSS('visibility', 'hidden', { timeout: 8000 });
  expect((await mockup.boundingBox()).y).toBe(top);
  // The same card node and iframe: hiding is done in place.
  expect(await page.evaluate(() => window.__frame === document.querySelector('.card-diagram iframe'))).toBe(true);
  await ctx.patch(made.id, (t) => { t.archived = true; t.branch = 'gone'; t.kept_files = []; });
  await page.reload();
  await expect(page.locator('.card-diagram .mockup-box')).toHaveCount(1);
  await expect(page.locator('.spot-btn')).toHaveCSS('visibility', 'hidden');
});

test('a failed send keeps the pin and text and says why; Send again works', async ({ page }) => {
  const { made } = await seed();
  await open(page, made);
  let fail = true; const bodies = [];
  await page.route('**/messages', async (route) => {
    bodies.push(route.request().postDataJSON());
    if (fail) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'hub is down' }) });
    return route.continue();
  });
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  const tap = await tapAt(page, 0.4, 0.4);
  await page.locator('.spot-text').fill('Try again');
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.spot-error')).toHaveText('Comment not sent: hub is down');
  await expect(page.locator('.spot-text')).toHaveValue('Try again');
  await expect(page.locator('.spot-pin')).toBeVisible();
  await expect(page.locator('.spot-text')).toBeEnabled();
  fail = false;
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.spot-layer')).toBeHidden();
  expect(bodies.map((b) => b.text)).toEqual([TEXT(tap.x, tap.y, 'Try again'), TEXT(tap.x, tap.y, 'Try again')]);
});

test('a draft is disabled while sending', async ({ page }) => {
  const { made } = await seed();
  await open(page, made);
  let release; const gate = new Promise((r) => { release = r; });
  await page.route('**/messages', async (route) => { await gate; await route.continue(); });
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await tapAt(page, 0.4, 0.4);
  await page.locator('.spot-text').fill('Slow one');
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.spot-text')).toBeDisabled();
  await expect(page.locator('.spot-box').getByRole('button', { name: 'Cancel' })).toBeDisabled();
  await expect(page.locator('.spot-box').getByRole('button', { name: 'Send' })).toBeDisabled();
  release();
  await expect(page.locator('.spot-layer')).toBeHidden();
});

test('a spot comment clears as soon as the hub accepts it, even while the chat refresh is slow', async ({ page }) => {
  const { made } = await seed();
  await open(page, made);
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await tapAt(page, 0.4, 0.4);
  await page.locator('.spot-text').fill('Accepted comment');

  let release; const gate = new Promise((r) => { release = r; });
  await page.route(isChatPoll, async (route) => {
    if (route.request().method() === 'GET') { await gate; await route.continue(); }
    else await route.continue();
  });
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.spot-pin')).toBeHidden();
  await expect(page.locator('.spot-box')).toBeHidden();
  await expect(page.locator('.bubble.human.pending')).toContainText('Accepted comment');
  release();
});

test('an open draft survives a poll that replaces its card node', async ({ page }) => {
  const { made, card } = await seed();
  await open(page, made);
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  const tap = await tapAt(page, 0.6, 0.5);
  await page.locator('.spot-text').fill('Still here');
  await page.evaluate(() => { window.__card = document.querySelector('.card-diagram'); });
  // A member body change replaces its preview while retaining the draft.
  await ctx.patch(made.id, (t) => { t.cards.find((c) => c.id === card.id).created_at = new Date().toISOString(); });
  await expect.poll(() => page.evaluate(() => window.__card.isConnected), { timeout: 8000 }).toBe(false);
  await expect(page.locator('.spot-text')).toHaveValue('Still here');
  await expect(page.locator('.spot-pin')).toBeVisible();
  await expect(page.locator('.spot-layer')).toBeVisible();
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('#chat .human').last()).toContainText(`at x=${tap.x}, y=${tap.y}: Still here`);
  await expect(page.locator('.spot-layer')).toBeHidden();
});

test('Cancel removes the layer, pin and box and forgets the draft', async ({ page }) => {
  const { made } = await seed();
  await open(page, made);
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await tapAt(page, 0.5, 0.5);
  await page.locator('.spot-text').fill('never mind');
  await page.locator('.spot-box').getByRole('button', { name: 'Cancel' }).click();
  await expect(page.locator('.spot-layer')).toBeHidden();
  await expect(page.locator('.spot-box')).toBeHidden();
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await expect(page.locator('.spot-pin')).toBeHidden();
  await expect(page.locator('.spot-text')).toBeVisible();
  await expect(page.locator('.spot-text')).toBeDisabled();
  await expect(page.locator('.spot-box').getByRole('button', { name: 'Send' })).toBeDisabled();
});

test('the image card Mockup half has the button too', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'home.html'), '<body>x</body>');
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  const up = path.join(ctx.machine.uploadsDir, made.id); await fs.mkdir(up, { recursive: true });
  const file = path.join(up, '1-shot.png');
  await fs.writeFile(file, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  await ctx.post(made.id, { kind: 'image', path: file, title: 'Home screen', mockup: { graph: 'home', width: 390, height: 844 } });
  const bodies = [];
  await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.image-half .mockup-box')).toHaveCount(1);
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await page.locator('.spot-layer').evaluate((n) => n.scrollIntoView({ block: 'center' })); // clear of the sticky nav
  const r = await page.locator('.spot-layer').boundingBox();
  await page.mouse.click(r.x + r.width / 2, 400); // the layer is taller than the screen here; 400 is below the sticky header

  await page.locator('.spot-text').fill('corner');
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0].text).toMatch(/^Comment on mockup "Home screen" \(docs\/plans\/dark\/graphs\/home\.html, 390x844\) at x=\d+, y=\d+: corner$/);
  expect(Number(/x=(\d+)/.exec(bodies[0].text)[1])).toBeGreaterThan(100);
});

async function openPicture(page, made, card) {
  await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&card=${card.id}`);
  await expect(page.locator('#picture iframe')).toHaveAttribute('scrolling', 'no');
}

async function waitForPictureLayout(page) {
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function expectInside(rect, bounds) {
  expect.soft(rect.x).toBeGreaterThanOrEqual(bounds.x - 1);
  expect.soft(rect.y).toBeGreaterThanOrEqual(bounds.y - 1);
  expect.soft(rect.x + rect.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
  expect.soft(rect.y + rect.height).toBeLessThanOrEqual(bounds.y + bounds.height + 1);
}

function spotControls(page) {
  return [page.locator('.spot-text'), page.locator('.spot-box').getByRole('button', { name: 'Send' }),
    page.locator('.spot-box').getByRole('button', { name: 'Cancel' })];
}

test('a tall thread mockup keeps the pin and comment controls visible without scrolling', async ({ page }, testInfo) => {
  const { made } = await seed(390, 844);
  await open(page, made);
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await page.locator('.spot-layer').evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 190));
  const layer = await page.locator('.spot-layer').boundingBox();
  const before = await page.evaluate(() => window.scrollY);
  await page.mouse.click(layer.x + layer.width * 0.5, layer.y + layer.height * 0.1);
  if (process.env.R8_SCREENSHOTS && testInfo.project.name === 'chromium') {
    await page.screenshot({ path: path.join(process.env.R8_SCREENSHOTS, 'thread.png') });
  }
  expect.soft(Math.abs(await page.evaluate(() => window.scrollY) - before)).toBeLessThanOrEqual(1);
  const viewport = { x: 0, y: 0, width: 390, height: 844 };
  await expectInside(await page.locator('.spot-pin').boundingBox(), viewport);
  const composer = await page.locator('#composer').boundingBox();
  for (const control of spotControls(page)) {
    await expect(control).toBeVisible();
    const rect = await control.boundingBox();
    await expectInside(rect, viewport);
    expect.soft(rect.y + rect.height).toBeLessThanOrEqual(composer.y + 1);
  }
  await page.locator('.spot-text').click();
  await expect(page.locator('.spot-text')).toBeFocused();
});

test('a tall picture mockup keeps the pin and comment controls visible without scrolling', async ({ page }, testInfo) => {
  const { made, card } = await seed(390, 844);
  await openPicture(page, made, card);
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await waitForPictureLayout(page);
  const pane = page.locator('.picture-body');
  const before = await pane.evaluate((el) => ({ top: el.scrollTop, left: el.scrollLeft }));
  const layer = await page.locator('.spot-layer').boundingBox();
  await page.mouse.click(layer.x + layer.width * 0.5, layer.y + layer.height * 0.1);
  if (process.env.R8_SCREENSHOTS && testInfo.project.name === 'chromium') {
    await page.screenshot({ path: path.join(process.env.R8_SCREENSHOTS, 'picture.png') });
  }
  const after = await pane.evaluate((el) => ({ top: el.scrollTop, left: el.scrollLeft }));
  expect.soft(Math.abs(after.top - before.top)).toBeLessThanOrEqual(1);
  expect.soft(Math.abs(after.left - before.left)).toBeLessThanOrEqual(1);
  const bounds = await pane.boundingBox();
  await expectInside(await page.locator('.spot-pin').boundingBox(), await page.locator('.picture-viewport').boundingBox());
  for (const control of spotControls(page)) {
    await expect(control).toBeVisible();
    await expectInside(await control.boundingBox(), bounds);
  }
});

test('on the picture page, a tap on the right of a wide mockup keeps the pin in view', async ({ page }) => {
  const { made, card } = await seed(1000, 600);
  await openPicture(page, made, card);
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await waitForPictureLayout(page);
  await page.locator('[data-action="zoom-reset"]').click();
  const viewport = page.locator('.picture-viewport');
  const bounds = await viewport.boundingBox();
  async function drag(from, to) {
    await page.mouse.move(bounds.x + bounds.width * from, bounds.y + bounds.height / 2);
    await page.mouse.down();
    await page.mouse.move(bounds.x + bounds.width * to, bounds.y + bounds.height / 2, { steps: 5 });
    await page.mouse.up();
  }
  await drag(0.85, 0.25);
  const layer = await page.locator('.spot-layer').boundingBox();
  const left = Math.max(layer.x, bounds.x);
  const right = Math.min(layer.x + layer.width, bounds.x + bounds.width);
  const top = Math.max(layer.y, bounds.y);
  const bottom = Math.min(layer.y + layer.height, bounds.y + bounds.height);
  await page.mouse.click(left + (right - left) * 0.8, top + (bottom - top) * 0.5);
  await expect(page.locator('.spot-pin')).toBeVisible();
  await expectInside(await page.locator('.spot-pin').boundingBox(), bounds);
  async function expectControlsInside() {
    const body = await page.locator('.picture-body').boundingBox();
    for (const control of spotControls(page)) {
      await expect(control).toBeVisible();
      await expectInside(await control.boundingBox(), body);
    }
  }
  await expectControlsInside();
  await drag(0.3, 0.6);
  await expectControlsInside();
});

test('the picture page sends the same format and shows Sent to the thread', async ({ page }) => {
  const { made, card } = await seed();
  const bodies = [];
  await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await openPicture(page, made, card);
  await waitForPictureLayout(page);
  await page.locator('[data-action="zoom-reset"]').click();
  const bounds = await page.locator('.picture-viewport').boundingBox();
  await page.mouse.move(bounds.x + bounds.width * 0.2, bounds.y + bounds.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.8, bounds.y + bounds.height * 0.8, { steps: 5 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await page.locator('.spot-layer').click({ position: { x: 100.5, y: 200.5 } });
  await page.locator('.spot-text').fill('Move it');
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('#spot-sent')).toBeVisible();
  await expect(page.locator('#spot-sent a')).toHaveAttribute('href', new RegExp(`/wheelchair/app/thread\\?id=${made.id}$`));
  expect(bodies).toEqual([{ text: TEXT(100, 200, 'Move it') }]);
  await expect(page.locator('.spot-layer')).toBeHidden();
});

test('the picture page refuses with the failed condition and keeps the draft', async ({ page }) => {
  const { made, card } = await seed();
  const bodies = [];
  await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await openPicture(page, made, card);
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  const f = await page.locator('#picture iframe').boundingBox();
  await page.mouse.click(f.x + 51, f.y + 51);
  await page.locator('.spot-text').fill('Keep me');
  await ctx.patch(made.id, (t) => t.sessions.forEach((s) => { if (s.role === 'lead') s.live = false; }));
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.spot-error')).toHaveText("Comment not sent: the lead isn't running");
  await expect(page.locator('.spot-text')).toHaveValue('Keep me');
  await expect(page.locator('.spot-pin')).toBeVisible();
  await expect(page.locator('#spot-sent')).toBeHidden();
  // Archived is named as its own condition.
  await ctx.patch(made.id, (t) => { t.archived = true; });
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect(page.locator('.spot-error')).toHaveText('Comment not sent: the thread is archived');
  expect(bodies).toEqual([]);
});

test('the picture page says why at load when the lead is not running', async ({ page }) => {
  const { made, card } = await seed();
  await ctx.patch(made.id, (t) => t.sessions.forEach((s) => { if (s.role === 'lead') s.live = false; }));
  await openPicture(page, made, card);
  await expect(page.locator('#spot-note')).toContainText("the lead isn't running");
  await expect(page.locator('.spot-btn')).toHaveCSS('visibility', 'hidden');
});

test('a hand-off starting hides the button in place without redrawing the mockup', async ({ page }) => {
  const { made } = await seed();
  await open(page, made);
  await expect(page.locator('.spot-btn')).toHaveCSS('visibility', 'visible');
  const frame = await (await page.locator('.card-diagram iframe').elementHandle()).contentFrame();
  await frame.waitForLoadState('load');
  await page.evaluate(() => {
    window.__frame = document.querySelector('.card-diagram iframe'); window.__loads = 0;
    window.__frame.addEventListener('load', () => { window.__loads += 1; });
  });
  await ctx.patch(made.id, (t) => { t.handoff_op = { kind: 'create', state: 'running' }; });
  await expect(page.locator('.spot-btn')).toHaveCSS('visibility', 'hidden', { timeout: 8000 });
  expect(await page.evaluate(() => window.__frame === document.querySelector('.card-diagram iframe'))).toBe(true);
  expect(await page.evaluate(() => window.__loads)).toBe(0);
});

async function lowTap(page, testInfo, screenshot) {
  const box = page.locator('.spot-box');
  const layer = page.locator('.spot-layer');
  const beforeBox = await box.boundingBox();
  const layerRect = await layer.boundingBox();
  const beforeScroll = await page.evaluate(() => ({ y: window.scrollY, pane: document.querySelector('.picture-body')?.scrollTop }));
  const y = Math.min(beforeBox.y - 4, layerRect.y + layerRect.height - 4);
  expect(y).toBeGreaterThan(layerRect.y);
  await page.mouse.click(layerRect.x + layerRect.width / 2, y);
  await expect(page.locator('.spot-pin')).toBeVisible();
  if (process.env.R9_SCREENSHOTS && testInfo.project.name === 'chromium' && screenshot) {
    await page.screenshot({ path: path.join(process.env.R9_SCREENSHOTS, screenshot) });
  }
  const afterBox = await box.boundingBox();
  const pin = await page.locator('.spot-pin').boundingBox();
  const hit = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y);
    return el && (el.classList.contains('spot-pin') || el.classList.contains('spot-layer'));
  }, { x: pin.x + pin.width / 2, y: pin.y + pin.height / 2 });
  const afterScroll = await page.evaluate(() => ({ y: window.scrollY, pane: document.querySelector('.picture-body')?.scrollTop }));
  expect.soft(afterBox.y).toBeGreaterThanOrEqual(beforeBox.y - 1);
  expect.soft(hit).toBe(true);
  expect.soft(afterScroll).toEqual(beforeScroll);
}

test('R9 newest short thread mockup low tap remains uncovered', async ({ page }, testInfo) => {
  const { made } = await seed(390, 200);
  await open(page, made);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await lowTap(page, testInfo, 'thread-short.png');
});

for (const where of ['thread', 'picture']) {
  test(`R9 tall ${where} mockup low tap remains uncovered`, async ({ page }, testInfo) => {
    const { made, card } = await seed(390, 844);
    if (where === 'thread') await open(page, made); else await openPicture(page, made, card);
    await page.getByRole('button', { name: 'Comment on a spot' }).click();
    if (where === 'thread') await page.locator('.spot-layer').evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top - 190));
    await lowTap(page, testInfo, where === 'picture' ? 'picture-low.png' : null);
  });
}

test('R9 newest short thread mockup can scroll completely above the box', async ({ page }) => {
  const { made } = await seed(390, 200);
  await open(page, made);
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const layer = await page.locator('.spot-layer').boundingBox();
  const box = await page.locator('.spot-box').boundingBox();
  expect(layer.y + layer.height).toBeLessThanOrEqual(box.y + 1);
});

// Canonical mockups live under artifacts/, and the comment names that file.
async function seedArtifacts() {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/artifacts'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'home.html'), '<body style="margin:0;background:#def"><h1 id="proof" style="margin:0">Mockup home</h1></body>');
  ctx.machine.uploadsDir = path.join(ctx.state, 'uploads');
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  return made;
}
async function sendSpot(page, host, bodies) {
  await page.locator(host).getByRole('button', { name: 'Comment on a spot' }).click();
  if (host !== '#picture-bar') await page.locator('.spot-layer').evaluate((n) => n.scrollIntoView({ block: 'start' }));
  else await waitForPictureLayout(page);
  const r = await page.locator('.spot-layer').boundingBox();
  await page.mouse.click(r.x + r.width / 2, host === '#picture-bar' ? r.y + r.height / 2 : 400); // thread: below the sticky header
  await page.locator('.spot-text').fill('corner');
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => bodies.length).toBe(1);
}
const NAMED = (title) => new RegExp(`^Comment on mockup "${title}" \\(docs/plans/dark/artifacts/home\\.html, 390x844\\) at x=\\d+, y=\\d+: corner$`);

test('an artifact mockup card sends its artifacts/ path from the thread and from the picture page', async ({ page }) => {
  const made = await seedArtifacts();
  const card = await ctx.post(made.id, { kind: 'artifact', plan: 'dark', artifact: 'home', title: 'Home mockup', format: 'mockup', width: 390, height: 844 });
  const bodies = [];
  await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await sendSpot(page, '.gallery', bodies); // a mockup card shows in the gallery; its actions sit in the gallery's controls row
  expect(bodies[0].text).toMatch(NAMED('Home mockup'));

  bodies.length = 0;
  await openPicture(page, made, card);
  await sendSpot(page, '#picture-bar', bodies);
  expect(bodies[0].text).toMatch(NAMED('Home mockup'));
});

test('an image card with mockup.artifact draws from artifacts/ and names it in comments, on both pages', async ({ page }) => {
  const made = await seedArtifacts();
  const up = path.join(ctx.machine.uploadsDir, made.id); await fs.mkdir(up, { recursive: true });
  const file = path.join(up, '1-shot.png');
  await fs.writeFile(file, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  const card = await ctx.post(made.id, { kind: 'image', path: file, title: 'Home screen', mockup: { artifact: 'home', width: 390, height: 844 } });
  const bodies = [];
  await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.frameLocator('.image-half iframe').locator('#proof')).toBeVisible();
  await sendSpot(page, '.image-half .mockup-links', bodies);
  expect(bodies[0].text).toMatch(NAMED('Home screen'));

  bodies.length = 0;
  await openPicture(page, made, card);
  await expect(page.frameLocator('#picture iframe').locator('#proof')).toBeVisible();
  await sendSpot(page, '#picture-bar', bodies);
  expect(bodies[0].text).toMatch(NAMED('Home screen'));
});

// Rolling upgrade: an already-running lead posts a legacy payload for a mockup that a post-upgrade
// designer wrote under artifacts/. The hub canonicalizes it, so every later reader uses artifacts/.
const LEGACY = [
  { name: 'a legacy diagram mockup card', host: '.gallery', box: '.card-artifact',
    payload: () => ({ kind: 'diagram', plan: 'dark', graph: 'mockup-home', title: 'Home mockup', format: 'mockup', width: 390, height: 844 }) },
  { name: 'a legacy image card with mockup.graph', host: '.image-half .mockup-links', box: '.image-half',
    payload: (shot) => ({ kind: 'image', path: shot, title: 'Home mockup', mockup: { graph: 'mockup-home', width: 390, height: 844 } }) },
];
for (const legacy of LEGACY) {
  test(`${legacy.name} uses artifacts/ live, in spot comments and after archive`, async ({ page }) => {
    const repo = await makeTemp('wc-archived-legacy-');
    try {
      const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' });
      git('init', '-q', '-b', 'wc/gone');
      const dir = path.join(repo, 'docs/plans/dark/artifacts'); await fs.mkdir(dir, { recursive: true });
      const file = path.join(dir, 'mockup-home.html'); // nothing under graphs/
      await fs.writeFile(file, '<body style="margin:0;background:#def"><h1 id="proof" style="margin:0">Upgraded mockup</h1></body>');
      git('add', '-A'); git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'mockup');

      const made = await ctx.make({ cli: 'claude' });
      ctx.machine.uploadsDir = path.join(ctx.state, 'uploads');
      await ctx.patch(made.id, (t) => { t.worktree = repo; t.slug = 'dark'; });
      const up = path.join(ctx.machine.uploadsDir, made.id); await fs.mkdir(up, { recursive: true });
      const shot = path.join(up, '1-shot.png');
      await fs.writeFile(shot, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
      const card = await ctx.post(made.id, legacy.payload(shot));

      const bodies = [], loads = [];
      page.on('response', (r) => { const u = new URL(r.url()); loads.push({ url: u.pathname + u.search, status: r.status() }); });
      await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const iframe = page.locator(`${legacy.box} .mockup-box iframe`);
      const liveSrc = legacy.name === 'a legacy diagram mockup card' ? `/wheelchair/api/threads/${made.id}/mockups/${card.id}/html` : `/wheelchair/artifact-html?path=${encodeURIComponent(file)}`;
      if (legacy.name === 'a legacy diagram mockup card') await expect(iframe).toHaveAttribute('src', liveSrc);
      else {
        await expect(iframe).toHaveAttribute('srcdoc', /Upgraded mockup/);
        await expect.poll(() => loads.some(load => load.url === liveSrc + '&download=1' && load.status === 200), { intervals: [50] }).toBe(true);
      }
      const frame = page.frameLocator(`${legacy.box} .mockup-box iframe`);
      await expect(frame.locator('#proof')).toHaveText('Upgraded mockup');
      await sendSpot(page, legacy.host, bodies);
      expect(bodies[0].text).toMatch(/^Comment on mockup "Home mockup" \(docs\/plans\/dark\/artifacts\/mockup-home\.html, 390x844\) at x=\d+, y=\d+: corner$/);

      // With the checkout's copy gone, the archived view can only be reading the branch.
      await fs.rm(file);
      const archived = legacy.name === 'a legacy diagram mockup card' ? `/wheelchair/api/threads/${made.id}/mockups/${card.id}/html` : `/wheelchair/api/threads/${made.id}/artifact-html?file=mockup-home.html&dir=artifacts`;
      // The hub may still be writing the thread after the send and undo a direct file edit, so edit until it sticks.
      // The gallery member URL is the same live and archived, so a load only counts once the archive edit has stuck.
      await expect(async () => {
        await ctx.patch(made.id, (t) => { t.archived = true; t.branch = 'wc/gone'; t.project = repo; });
        loads.length = 0;
        await page.reload();
        if (legacy.name === 'a legacy diagram mockup card') await expect(iframe).toHaveAttribute('src', archived, { timeout: 2000 });
        else await expect(iframe).toHaveAttribute('srcdoc', /Upgraded mockup/, { timeout: 2000 });
        const url = archived + (legacy.name === 'a legacy diagram mockup card' ? '' : '&download=1');
        await expect.poll(() => loads.some(load => load.url === url && load.status === 200), { timeout: 2000, intervals: [50] }).toBe(true);
      }).toPass({ timeout: 15000 });
      await expect(frame.locator('#proof')).toHaveText('Upgraded mockup');
    } finally { await fs.rm(repo, { recursive: true, force: true }); }
  });
}

const RECT = (x1, x2, y1, y2, c) => `Comment on mockup "Home mockup" (docs/plans/dark/graphs/home.html, 600x900) at x=${x1}..${x2}, y=${y1}..${y2}: ${c}`;
async function dragInline(page, a, b) {
  const layer = page.locator('.spot-layer');
  await layer.evaluate((n) => n.scrollIntoView({ block: 'center' }));
  const r = await layer.boundingBox();
  const pos = (p) => ({ x: Math.round(r.x + r.width * p[0]), y: Math.round(r.y + r.height * p[1]) });
  const from = pos(a), to = pos(b);
  await layer.evaluate((n) => {
    window.__spotDrag = [null, null];
    n.addEventListener('pointerdown', (e) => { const b = n.getBoundingClientRect(); window.__spotDrag[0] = { x: e.clientX, y: e.clientY, left: b.left, top: b.top, w: b.width, h: b.height }; }, { capture: true, once: true });
    n.addEventListener('pointerup', (e) => { const b = n.getBoundingClientRect(); window.__spotDrag[1] = { x: e.clientX, y: e.clientY, left: b.left, top: b.top, w: b.width, h: b.height }; }, { capture: true, once: true });
  });
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 3 }); await page.mouse.up();
  const [evDown, evUp] = await page.evaluate(() => window.__spotDrag);
  expect(evDown && evUp).toBeTruthy();
  expect(Math.abs(evDown.x - from.x)).toBeLessThan(1); expect(Math.abs(evDown.y - from.y)).toBeLessThan(1);
  expect(Math.abs(evUp.x - to.x)).toBeLessThan(1); expect(Math.abs(evUp.y - to.y)).toBeLessThan(1);
  const point = (p) => ({ x: Math.max(0, Math.min(599, Math.round((p.x-p.left)*600/p.w))), y: Math.max(0, Math.min(899, Math.round((p.y-p.top)*900/p.h))) });
  return [point(evDown), point(evUp)];
}
for (const reverse of [false, true]) test(`inline rectangle sends normalized pixels ${reverse ? 'reverse' : 'forward'}`, async ({ page }) => {
  const { made } = await seed(); await open(page, made);
  const bodies = []; await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  const points = await dragInline(page, reverse ? [0.7, 0.6] : [0.2, 0.2], reverse ? [0.2, 0.2] : [0.7, 0.6]);
  await expect(page.locator('.spot-rect')).toBeVisible(); await expect(page.locator('.spot-pin')).toBeHidden();
  await page.locator('.spot-text').fill('Area'); await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies).toEqual([{ text: RECT(Math.min(...points.map(p => p.x)), Math.max(...points.map(p => p.x)), Math.min(...points.map(p => p.y)), Math.max(...points.map(p => p.y)), 'Area') }]);
});

test('inline drag clamps edges and switching selection preserves the draft', async ({ page }) => {
  const { made } = await seed(); await open(page, made);
  const bodies = []; await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await dragInline(page, [0.5, 0.5], [-0.02, -0.02]);
  await expect(page.locator('.spot-rect')).toBeVisible();
  expect(await page.locator('.spot-rect').evaluate(n => n.style.left)).toBe('0%');
  expect(await page.locator('.spot-rect').evaluate(n => n.style.top)).toBe('0%'); await page.locator('.spot-text').fill('Draft');
  await tapAt(page, 0.5, 0.5); await expect(page.locator('.spot-pin')).toBeVisible(); await expect(page.locator('.spot-text')).toHaveValue('Draft');
  await dragInline(page, [0.2, 0.2], [1.02, 1.02]); await expect(page.locator('.spot-rect')).toBeVisible(); await expect(page.locator('.spot-text')).toHaveValue('Draft');
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0].text).toMatch(/at x=\d+\.\.599, y=\d+\.\.899: Draft$/);
});

test('threshold, release without move, and return to start', async ({ page }) => {
  const { made } = await seed(); await open(page, made); await page.getByRole('button', { name: 'Comment on a spot' }).click();
  const layer = page.locator('.spot-layer');
  await layer.evaluate(n => n.scrollIntoView({ block: 'center' }));
  const r = await layer.boundingBox(); const x = Math.round(r.x+r.width*0.4), y = Math.round(r.y+r.height*0.4);
  await layer.dispatchEvent('pointerdown', { pointerId: 42, pointerType: 'mouse', button: 0, buttons: 1, clientX: x, clientY: y });
  await layer.dispatchEvent('pointerup', { pointerId: 42, pointerType: 'mouse', button: 0, clientX: x+10, clientY: y+10 });
  await expect(page.locator('.spot-rect')).toBeVisible();
  await layer.evaluate(n => n.scrollIntoView({ block: 'center' }));
  const r2 = await layer.boundingBox(); const x2 = Math.round(r2.x+r2.width*0.4), y2 = Math.round(r2.y+r2.height*0.4);
  await page.mouse.move(x2,y2); await page.mouse.down(); await page.mouse.move(x2+15,y2+15); await page.mouse.move(x2,y2); await page.mouse.up();
  await expect(page.locator('.spot-pin')).toBeVisible(); await expect(page.locator('.spot-rect')).toBeHidden();
  await layer.dispatchEvent('pointerdown', { pointerId: 43, pointerType: 'mouse', button: 0, buttons: 1, clientX: x2, clientY: y2 });
  await layer.dispatchEvent('pointerup', { pointerId: 43, pointerType: 'mouse', button: 0, clientX: x2+10, clientY: y2+10 });
  await expect(page.locator('.spot-rect')).toBeVisible(); await expect(page.locator('.spot-pin')).toBeHidden();
  await page.locator('.spot-text').fill('Threshold');
  const bodies = []; await page.route('**/messages', async route => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await page.mouse.move(x2,y2); await page.mouse.down(); await page.mouse.move(x2+3,y2); await page.mouse.up();
  await expect(page.locator('.spot-pin')).toBeVisible(); await expect(page.locator('.spot-rect')).toBeHidden();
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies[0].text).toMatch(/at x=\d+, y=\d+: Threshold$/);
});

test('card redraw cancels an active drag and keeps the committed draft', async ({ page }) => {
  const { made, card } = await seed(); await open(page, made); await page.getByRole('button', { name: 'Comment on a spot' }).click();
  const p = await tapAt(page, 0.4, 0.4); await page.locator('.spot-text').fill('Kept');
  const r = await page.locator('.spot-layer').boundingBox(); const x = r.x+r.width*0.5, y = r.y+r.height*0.4;
  await page.mouse.move(x,y); await page.mouse.down(); await page.mouse.move(x+30,y+30);
  await page.evaluate(() => { window.__oldCard = document.querySelector('.card-diagram'); });
  await ctx.patch(made.id, t => { t.cards.find(c => c.id === card.id).created_at = new Date().toISOString(); });
  await expect.poll(() => page.evaluate(() => window.__oldCard.isConnected), { timeout: 8000 }).toBe(false);
  await page.mouse.up(); await expect(page.locator('.spot-pin')).toBeVisible(); await expect(page.locator('.spot-rect')).toBeHidden(); await expect(page.locator('.spot-text')).toHaveValue('Kept');
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click(); await expect(page.locator('#chat .human').last()).toContainText(TEXT(p.x,p.y,'Kept'));
});

test('picture page sends a rectangle comment', async ({ page }) => {
  const { made, card } = await seed(); const bodies = [];
  await page.route('**/messages', async route => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await openPicture(page, made, card); await page.getByRole('button', { name: 'Comment on a spot' }).click(); await waitForPictureLayout(page);
  const [a,b] = await dragInline(page, [0.3,0.3], [0.6,0.6]); await expect(page.locator('.spot-rect')).toBeVisible();
  await page.locator('.spot-text').fill('Picture area'); await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies).toEqual([{ text: RECT(a.x,b.x,a.y,b.y,'Picture area') }]);
});

test.describe('inline phone touch', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('tap selects and touch drag scrolls without replacing it', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'trusted touch drag uses CDP');
    const { made } = await seed(390, 844); await open(page, made); await page.getByRole('button', { name: 'Comment on a spot' }).click();
    const layer = page.locator('.spot-layer'); await layer.evaluate(n => n.scrollIntoView({ block: 'center' }));
    let r = await layer.boundingBox(); const x = Math.round(r.x+r.width/2), y = Math.max(220, Math.round(r.y+r.height/2));
    await page.touchscreen.tap(x,y); await expect(page.locator('.spot-pin')).toBeVisible();
    const pin = await page.locator('.spot-pin').getAttribute('style'); await expect(layer).toHaveCSS('touch-action', 'manipulation');
    const before = await page.evaluate(() => document.scrollingElement.scrollTop);
    const cdp = await context.newCDPSession(page); const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    await send('touchStart', [{ id: 1, x, y }]);
    for (const dy of [20, 40, 80, 120]) await send('touchMove', [{ id: 1, x, y: y-dy }]);
    await send('touchEnd', []); await cdp.detach();
    await expect.poll(() => page.evaluate(() => document.scrollingElement.scrollTop)).not.toBe(before);
    await expect(page.locator('.spot-rect')).toBeHidden(); await expect(page.locator('.spot-pin')).toHaveAttribute('style', pin);
  });
});

test('comparison mockup uses its exact file, entry and authorized media route', async ({ page }) => {
  const { made } = await seed();
  await page.route(`**/threads/${made.id}/chat?*`, async (route) => {
    const { response, json: body } = await fetchUnconditionalChat(route);
    body.page = { rows: [{ key: 'comparison:group1', comparison: { entries: [{ id: 'entry2', name: 'Home mockup', mockup: { file: 'docs/plans/dark/graphs/home.html', width: 600, height: 900, availability: 'available' } }] } }] };
    await fulfillChatJson(route, response, body);
  });
  const reads = [];
  await page.route(`**/threads/${made.id}/comparison/group1/entry2/mockup`, (route) => { reads.push(route.request().headers()); return route.fulfill({ contentType: 'text/html', body: '<h1>Bound mockup</h1>' }); });
  await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&comparison=group1&entry=entry2&view=mockup`);
  const frame = page.locator('#picture iframe');
  await expect(frame).toHaveAttribute('sandbox', '');
  await expect(page.frameLocator('#picture iframe').getByText('Bound mockup')).toBeVisible();
  expect(reads).toHaveLength(1); expect(reads[0]['x-wheelchair-inline']).toBe('1');
  await expect(page.locator('#download-html')).toHaveAttribute('href', `/wheelchair/api/threads/${made.id}/comparison/group1/entry2/download`);
  const bodies = [];
  await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  const point = await tapAt(page, 0.5, 0.25);
  await page.locator('.spot-text').fill('Exact entry');
  await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
  await expect.poll(() => bodies.length).toBe(1);
  expect(bodies).toEqual([{ text: TEXT(point.x, point.y, 'Exact entry') }]);
});

test('comparison repeated mockup entries retain exact routes and send full-size point and rectangle', async ({ page }) => {
  const { made } = await seed(); const bodies = [];
  await page.route(`**/threads/${made.id}/chat?*`, async (route) => {
    const { response, json } = await fetchUnconditionalChat(route);
    const requested = new URL(route.request().url()).searchParams.get('row').split(':').at(-1);
    json.page = { rows: [] };
    json.comparison_target = { group: 'group1', entry: { id: requested, name: 'Home mockup', mockup: { file: 'docs/plans/dark/graphs/home.html', width: 600, height: 900, availability: 'available' } } };
    await fulfillChatJson(route, response, json);
  });
  const reads = [];
  await page.route(`**/threads/${made.id}/comparison/group1/*/mockup`, (route) => { reads.push(new URL(route.request().url()).pathname); return route.fulfill({ contentType: 'text/html', body: '<h1>Bound mockup</h1>' }); });
  await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
  for (const entry of ['entry1', 'entry2']) {
    await page.goto(`${ctx.server.url}/app/picture?thread=${made.id}&comparison=group1&entry=${entry}&view=mockup`);
    await expect(page.frameLocator('#picture iframe').getByText('Bound mockup')).toBeVisible();
    expect(reads).toEqual(['entry1', 'entry2'].slice(0, entry === 'entry1' ? 1 : 2).map(id => `/wheelchair/api/threads/${made.id}/comparison/group1/${id}/mockup`));
    await expect(page.locator('#back')).toHaveAttribute('href', `/wheelchair/app/thread?id=${made.id}#row-comparison%3Agroup1%3A${entry}`);
    await page.getByRole('button', { name: 'Comment on a spot' }).click(); await waitForPictureLayout(page);
    if (entry === 'entry1') {
      const point = await tapAt(page, 0.5, 0.25);
      await page.locator('.spot-text').fill('Point'); await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
      await expect.poll(() => bodies.length).toBe(1);
      expect(bodies[0]).toEqual({ text: TEXT(point.x, point.y, 'Point') });
    } else {
      const [a, b] = await dragInline(page, [0.3, 0.3], [0.6, 0.6]);
      await page.locator('.spot-text').fill('Area'); await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
      await expect.poll(() => bodies.length).toBe(2);
      expect(bodies[1]).toEqual({ text: RECT(a.x, b.x, a.y, b.y, 'Area') });
    }
  }
});
