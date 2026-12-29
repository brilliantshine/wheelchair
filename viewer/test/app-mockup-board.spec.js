'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => {
  await ctx.reset();
  await signIn(page, ctx);
  const made = await ctx.make({ cli: 'claude' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.waitForFunction(() => window.WCPictureViewport);
  await page.evaluate(() => {
    const root = document.createElement('div');
    root.id = 'test-viewports';
    Object.assign(root.style, { position: 'fixed', left: '0', top: '0', zIndex: '99999', background: 'white' });
    document.body.append(root);
    window.makeViewport = (extra = {}) => {
      const toolbarEl = document.createElement('div');
      const bodyEl = document.createElement('div');
      const contentEl = document.createElement('div');
      Object.assign(bodyEl.style, { width: '300px', height: '200px' });
      Object.assign(contentEl.style, { width: '600px', height: '400px' });
      root.append(toolbarEl, bodyEl);
      const api = window.WCPictureViewport.attach({ toolbarEl, bodyEl, contentEl, popup: true, keyScope: true, ...extra });
      Object.assign(api.viewportEl.style, { width: '100%', height: '100%', minHeight: '0' });
      api.refresh();
      return { api, toolbarEl, bodyEl };
    };
  });
});

const state = (page) => page.evaluate(() => window.v.api.getState());
const make = (page, code) => page.evaluate((source) => { window.v = window.makeViewport((new Function('return ' + source))()); }, code);
const canvas = (page) => page.locator('#test-viewports .picture-viewport').first();

test('1 contentSize drives fit and centering', async ({ page }) => {
  await make(page, '({ contentSize: () => ({ width: 1200, height: 800 }) })');
  const s = await state(page);
  expect(s.fitScale).toBeCloseTo(0.23, 4);
  expect(s.tx).toBeCloseTo((300 - 1200 * s.scale) / 2, 0);
});

test('2 custom scale limits and fit', async ({ page }) => {
  await make(page, '({ minScale: () => 0.4, maxScale: () => 0.8, fitScale: () => 0.6 })');
  expect((await state(page)).scale).toBe(0.6);
  await page.evaluate(() => window.v.api.setView({ scale: 9, tx: 0, ty: 0 }));
  expect((await state(page)).scale).toBe(0.8);
  await page.evaluate(() => window.v.api.setView({ scale: 0.01, tx: 0, ty: 0 }));
  expect((await state(page)).scale).toBe(0.4);
});

test('3 level scale controls actual size', async ({ page }) => {
  await make(page, '({ levelScale: () => 2 })');
  await page.locator('#test-viewports [data-action=zoom-actual]').click();
  expect((await state(page)).scale).toBe(0.5);
  await expect(page.locator('#test-viewports [data-action=zoom-reset]')).toHaveText('100%');
  await expect(page.locator('#test-viewports [data-action=zoom-actual]')).toHaveAttribute('aria-pressed', 'true');
  await canvas(page).focus();
  await page.keyboard.press('+');
  await page.keyboard.press('1');
  expect((await state(page)).scale).toBe(0.5);
});

test('4 edge bounds clamp and center', async ({ page }) => {
  await make(page, "({ bounds: 'edges' })");
  await page.evaluate(() => window.v.api.setView({ scale: 1, tx: 1000, ty: -1000 }));
  expect(await state(page)).toMatchObject({ tx: 0, ty: -200 });
  await page.evaluate(() => window.v.api.setView({ scale: 0.2, tx: 0, ty: 0 }));
  expect(await state(page)).toMatchObject({ tx: 90, ty: 60 });
});

test('5 fit position is clamped', async ({ page }) => {
  await make(page, "({ bounds: 'edges', fitScale: () => 1, fitPosition: () => ({ tx: -999, ty: -30 }) })");
  expect(await state(page)).toMatchObject({ tx: -300, ty: -30 });
});

test('6 double click returns to fit', { tag: '@firefox' }, async ({ page }) => {
  await make(page, "({ doubleClick: 'fit' })");
  const initial = await state(page);
  await canvas(page).dblclick();
  expect(await state(page)).toMatchObject({ scale: initial.scale, isFitted: true });
});

test('7 drag end reports gesture and fit scale', { tag: '@firefox' }, async ({ page }) => {
  await make(page, "({ bounds: 'edges', fitScale: () => 1, onDragEnd: (e) => window.dragResult = e })");
  const box = await canvas(page).boundingBox();
  await page.mouse.move(box.x + 150, box.y + 100);
  await page.mouse.down(); await page.mouse.move(box.x + 100, box.y + 80); await page.mouse.up();
  const result = await page.evaluate(() => window.dragResult);
  expect(result).toMatchObject({ dx: -50, dy: -20, pointerType: 'mouse', isFitted: true, atFitScale: true });
});

test('8 setView and refresh', async ({ page }) => {
  await page.evaluate(() => { window.size = { width: 600, height: 400 }; });
  await make(page, '({ contentSize: () => window.size, fitScale: () => 0.5 })');
  await page.evaluate(() => { window.size = { width: 1000, height: 600 }; window.v.api.refresh(); });
  expect((await state(page)).tx).toBe(-100);
  await page.evaluate(() => window.v.api.setView({ scale: 1, tx: 2000, ty: 2000 }));
  expect((await state(page)).tx).toBeLessThan(300);
});

test('9 linked viewports mirror without echo through gestures and resize', { tag: '@firefox' }, async ({ page }) => {
  await page.evaluate(() => {
    window.renders = 0;
    const relay = (target) => (s) => {
      window.renders += window.relaying ? 1000 : 1;
      if (window[target]) {
        window.relaying = true;
        window[target].api.setView(s, { fitted: s.isFitted, silent: true });
        window.relaying = false;
      }
    };
    window.a = window.makeViewport({ onRender: relay('b') });
    window.b = window.makeViewport({ onRender: relay('a') });
    window.renders = 0;
  });
  const same = async () => {
    const result = await page.evaluate(() => [window.a.api.getState(), window.b.api.getState(), window.renders]);
    expect(result[0]).toEqual(result[1]);
    expect(result[2]).toBeLessThan(1000);
  };
  const box = await canvas(page).boundingBox();
  await page.mouse.move(box.x + 150, box.y + 100);
  await page.mouse.down(); await page.mouse.move(box.x + 180, box.y + 120); await page.mouse.up();
  await same();
  await page.mouse.wheel(0, -100); await same();
  await page.locator('#test-viewports [data-action=zoom-fit]').first().click(); await same();
  await page.evaluate(() => { window.a.bodyEl.style.width = '320px'; window.b.bodyEl.style.width = '320px'; });
  await expect.poll(async () => (await page.evaluate(() => window.a.api.viewportEl.clientWidth))).toBe(320);
  await expect.poll(async () => page.evaluate(() => window.a.api.getState().tx - window.b.api.getState().tx)).toBe(0);
});

test('10 custom hint', async ({ page }) => {
  await make(page, "({ hint: () => 'Move the board' })");
  await expect(page.locator('#test-viewports .picture-hint')).toHaveText('Move the board');
});

test('11 resize callback runs before fitting', async ({ page }) => {
  await make(page, '({ contentSize: () => window.size || ({ width: 600, height: 400 }), onResize: () => { window.size = { width: 1200, height: 800 }; window.resized = true; } })');
  await page.evaluate(() => { window.v.bodyEl.style.width = '320px'; });
  await expect.poll(() => page.evaluate(() => window.resized)).toBe(true);
  await expect.poll(async () => (await state(page)).fitScale).toBeLessThan(0.3);
});

test('edge bounds hold during a real pinch without reporting a drag', { tag: '@firefox' }, async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'Trusted touch injection uses Chromium CDP');
  await make(page, "({ bounds: 'edges', onDragEnd: () => { window.dragCount = (window.dragCount || 0) + 1; } })");
  const box = await canvas(page).boundingBox();
  const x = box.x + 150; const y = box.y + 100;
  const cdp = await context.newCDPSession(page);
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const left = (d) => ({ id: 1, x: x - d, y });
  const right = (d) => ({ id: 2, x: x + d, y });
  const before = await state(page);
  await send('touchStart', [left(30)]);
  await send('touchStart', [left(30), right(30)]);
  await send('touchMove', [left(60), right(60)]);
  await expect.poll(async () => (await state(page)).scale).toBeGreaterThan(before.scale);
  await send('touchEnd', [right(60)]);
  await send('touchEnd', []);
  const after = await state(page);
  expect(after.tx).toBeLessThanOrEqual(0);
  expect(after.tx).toBeGreaterThanOrEqual(300 - 600 * after.scale);
  expect(await page.evaluate(() => window.dragCount || 0)).toBe(0);
  await cdp.detach();
});
