'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');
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

test('level button and double click use the effective actual size', async ({ page }) => {
  await make(page, '({ levelScale: () => 2, fitScale: () => 0.75 })');
  await page.locator('#test-viewports [data-action=zoom-actual]').click();
  await page.locator('#test-viewports [data-action=zoom-reset]').click();
  expect((await state(page)).scale).toBe(0.75);
  await make(page, '({ levelScale: () => 0.5, fitScale: () => 0.5 })');
  await page.locator('#test-viewports .picture-viewport').last().dblclick();
  expect(await page.evaluate(() => window.v.api.getState().scale)).toBe(2);
});

test('edge pan at fit survives refresh and resizing', async ({ page }) => {
  await make(page, "({ bounds: 'edges', fitScale: () => 1 })");
  await canvas(page).focus();
  await page.keyboard.press('ArrowRight');
  expect(await state(page)).toMatchObject({ tx: -198, isFitted: false, atFitScale: true });
  await page.evaluate(() => window.v.api.refresh());
  expect((await state(page)).tx).toBe(-198);
  await page.evaluate(() => { window.v.bodyEl.style.width = '320px'; });
  await expect.poll(async () => (await state(page)).tx).toBe(-188);
});

test('4 edge bounds clamp and center', async ({ page }) => {
  await make(page, "({ bounds: 'edges' })");
  await page.evaluate(() => window.v.api.setView({ scale: 1, tx: 1000, ty: -1000 }));
  expect(await state(page)).toMatchObject({ tx: 0, ty: -200 });
  await page.evaluate(() => window.v.api.setView({ scale: 0.2, tx: 0, ty: 0 }));
  expect(await state(page)).toMatchObject({ tx: 90, ty: 60 });
});

test('wheel and arrow panning obey edge bounds', async ({ page }) => {
  await make(page, "({ bounds: 'edges', wheelPan: true, fitScale: () => 1 })");
  const box = await canvas(page).boundingBox();
  await page.mouse.move(box.x + 150, box.y + 100);
  await page.mouse.wheel(2000, 2000);
  await expect.poll(async () => (await state(page)).tx).toBe(-300);
  expect((await state(page)).ty).toBe(-200);
  await canvas(page).focus();
  for (let i = 0; i < 8; i++) await page.keyboard.press('Shift+ArrowLeft');
  expect((await state(page)).tx).toBe(0);
});

test('5 fit position is clamped', async ({ page }) => {
  await make(page, "({ bounds: 'edges', fitScale: () => 1, fitPosition: () => ({ tx: -999, ty: -30 }) })");
  expect(await state(page)).toMatchObject({ tx: -300, ty: -30 });
});

test('6 double click returns to fit', { tag: '@firefox' }, async ({ page }) => {
  await make(page, "({ doubleClick: 'fit' })");
  const initial = await state(page);
  await page.evaluate(() => window.v.api.setView({ scale: 1, tx: 0, ty: 0 }));
  await canvas(page).dblclick();
  expect(await state(page)).toMatchObject({ scale: initial.scale, isFitted: true });
});

test('7 drag end reports gesture and fit scale', { tag: '@firefox' }, async ({ page }) => {
  await make(page, "({ bounds: 'edges', fitScale: () => 1, onDragEnd: (e) => { window.dragResult = e; window.dragCount = (window.dragCount || 0) + 1; } })");
  const box = await canvas(page).boundingBox();
  await page.mouse.move(box.x + 150, box.y + 100);
  await page.mouse.down(); await page.mouse.move(box.x + 100, box.y + 80); await page.mouse.up();
  const result = await page.evaluate(() => window.dragResult);
  expect(result).toMatchObject({ dx: -50, dy: -20, pointerType: 'mouse', isFitted: false, atFitScale: true });
  await canvas(page).dispatchEvent('pointerdown', { pointerId: 71, pointerType: 'touch', clientX: 150, clientY: 100, buttons: 1 });
  await canvas(page).dispatchEvent('pointermove', { pointerId: 71, pointerType: 'touch', clientX: 120, clientY: 100, buttons: 1 });
  await canvas(page).dispatchEvent('pointercancel', { pointerId: 71, pointerType: 'touch', clientX: 120, clientY: 100 });
  expect(await page.evaluate(() => window.dragCount)).toBe(1);
  await canvas(page).dispatchEvent('pointerdown', { pointerId: 72, pointerType: 'touch', clientX: 150, clientY: 100, buttons: 1 });
  await canvas(page).dispatchEvent('pointermove', { pointerId: 72, pointerType: 'touch', clientX: 120, clientY: 100, buttons: 1 });
  await canvas(page).dispatchEvent('pointerdown', { pointerId: 73, pointerType: 'touch', clientX: 200, clientY: 100, buttons: 1 });
  await canvas(page).dispatchEvent('pointerup', { pointerId: 73, pointerType: 'touch', clientX: 200, clientY: 100 });
  await canvas(page).dispatchEvent('pointerup', { pointerId: 72, pointerType: 'touch', clientX: 120, clientY: 100 });
  expect(await page.evaluate(() => window.dragCount)).toBe(1);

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
  await page.evaluate(() => window.a.api.setView({ scale: 1, tx: -100, ty: -80 }));
  await page.evaluate(() => { window.a.bodyEl.style.width = '320px'; window.b.bodyEl.style.width = '320px'; });
  await expect.poll(async () => (await page.evaluate(() => window.a.api.viewportEl.clientWidth))).toBe(320);
  await expect.poll(async () => page.evaluate(() => window.a.api.getState().tx)).toBe(-90);
  await expect.poll(async () => page.evaluate(() => window.b.api.getState().tx)).toBe(-90);
});

test('10 custom hint', async ({ page }) => {
  await make(page, "({ hint: () => 'Move the board' })");
  await expect(page.locator('#test-viewports .picture-hint')).toHaveText('Move the board');
});

test('11 resize callback runs before fitting', async ({ page }) => {
  await make(page, '({ contentSize: () => window.size || ({ width: 600, height: 400 }), onResize: () => { if (window.armed) { window.size = { width: 1200, height: 800 }; window.resized = true; } window.observed = true; } })');
  await expect.poll(() => page.evaluate(() => window.observed)).toBe(true);
  await page.evaluate(() => { window.armed = true; window.v.bodyEl.style.width = '320px'; });
  await expect.poll(() => page.evaluate(() => window.resized)).toBe(true);
  await expect.poll(async () => (await state(page)).scale).toBeCloseTo(184 / 800, 4);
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


async function boardFixture(page, count = 3) {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'corrections-worktree');
  const dir = path.join(worktree, 'docs/plans/board/graphs');
  await fs.mkdir(dir, { recursive: true });
  await ctx.patch(made.id, (thread) => { thread.worktree = worktree; thread.slug = 'board'; });
  const cards = [];
  for (let i = 0; i < count; i++) {
    await fs.writeFile(path.join(dir, `screen${i}.html`), '<body style="background:white">A screen</body>');
    cards.push(await ctx.post(made.id, { kind: 'diagram', plan: 'board', graph: `screen${i}`, title: `Screen ${i}`, format: 'mockup', width: 390, height: 844 }));
  }
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.waitForFunction(() => window.WCMockupBoard);
  await page.evaluate(({ id, cards }) => {
    const root = document.createElement('div');
    root.className = 'mo';
    root.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column';
    const zoom = document.createElement('div');
    const host = document.createElement('div');
    host.style.cssText = 'display:flex;flex:1;min-height:0';
    root.append(zoom, host);
    document.body.append(root);
    window.boardScreens = cards.map((card, i) => ({ id: card.id, name: `Screen ${i}`, size: '390 × 844', width: 390, height: 844, screen: { id: card.id, sig: card.id, htmlHref: `/wheelchair/api/threads/${id}/mockups/${card.id}/download` } }));
    window.board = window.WCMockupBoard.create({ host, zoomEl: zoom, onOpen: (value) => { window.opened = value; }, onSelect: (value) => { window.settled = value; }, onChange: () => {} });
    window.board.update({ screens: window.boardScreens, selected: cards[0].id });
  }, { id: made.id, cards });
  return cards;
}

async function expectBoardSpacing(page) {
  const overlap = await page.locator('.mockup-board-controls').evaluate((layer) => {
    const controls = [...layer.children];
    const intersects = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const bounds = controls.map((control) => [...control.querySelectorAll('.mockup-board-label, .mockup-board-open')].map((node) => node.getBoundingClientRect()));
    for (let i = 0; i < bounds.length; i++) {
      for (let j = i + 1; j < bounds.length; j++) {
        if (bounds[i].some((a) => bounds[j].some((b) => intersects(a, b)))) return true;
      }
    }
    const hint = document.querySelector('.picture-hint.mp-hint').getBoundingClientRect();
    return controls.some((control) => intersects(control.querySelector('.mockup-board-open').getBoundingClientRect(), hint));
  });
  expect(overlap).toBe(false);
}

test.describe('All screens board', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a partly visible button accepts a real mouse press and Tab reveals', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const cards = await boardFixture(page);
    await expect(page.locator('.mockup-board-frame:not([hidden])').first()).toBeVisible();
    const canvas = page.locator('.picture-viewport').last();
    await canvas.dispatchEvent('wheel', { deltaX: 85 });
    const button = page.locator('.mockup-board-open').first();
    const box = await button.boundingBox();
    expect(box.x).toBeLessThan(0);
    expect(box.x + box.width).toBeGreaterThan(0);
    await page.mouse.move((box.x + box.width) / 2, box.y + box.height / 2);
    const beforePress = await page.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform);
    await page.mouse.down();
    expect(await page.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform)).toBe(beforePress);
    await page.mouse.up();
    expect(await page.evaluate(() => window.opened)).toBe(cards[0].id);
    await canvas.focus();
    await page.keyboard.press('Tab');
    await expect(button).toBeFocused();
    expect((await button.boundingBox()).x).toBeGreaterThanOrEqual(-0.5);
  });

  test('poll preserves zoom and centre and reordering keeps focus', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await boardFixture(page, 4);
    await page.evaluate(() => {
      window.extraScreen = window.boardScreens.pop();
      window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id });
    });
    await expect(page.locator('.mockup-board-frame:not([hidden])')).toHaveCount(3);
    for (let i = 0; i < 8; i++) await page.locator('[data-action=zoom-in]').last().click();
    const point = () => page.evaluate(() => {
      const canvas = document.querySelector('.mockup-board').closest('.picture-viewport').getBoundingClientRect();
      const pic = document.querySelector('[aria-label="Screen 1"] .mockup-board-picture').getBoundingClientRect();
      return { x: (canvas.x + canvas.width / 2 - pic.x) / pic.width, y: (canvas.y + canvas.height / 2 - pic.y) / pic.height, zoom: document.querySelector('.mockup-board').closest('.picture-viewport').dataset.zoom };
    });
    const zoom = page.locator('[data-action=zoom-reset]').last();
    const beforeZoom = await zoom.textContent();
    const before = await point();
    const widthBefore = await page.locator('.mockup-board-tile').first().evaluate((node) => node.style.width);
    await page.setViewportSize({ width: 800, height: 900 });
    await expect.poll(() => page.locator('.picture-viewport').last().evaluate((node) => node.clientWidth)).toBe(800);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const after = await point();
    expect(await page.locator('.mockup-board-tile').first().evaluate((node) => node.style.width)).not.toBe(widthBefore);
    expect(await zoom.textContent()).toBe(beforeZoom);
    expect(after.x).toBeCloseTo(before.x, 2);
    expect(after.y).toBeCloseTo(before.y, 2);
    const canvas = page.locator('.picture-viewport').last();
    const beforeMove = await canvas.locator('.picture-stage').getAttribute('style');
    await canvas.dispatchEvent('wheel', { deltaX: 100, deltaY: 100 });
    await expect(canvas.locator('.picture-stage')).not.toHaveAttribute('style', beforeMove);
    const focusedPoint = await point();
    await page.evaluate(() => window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id }));
    const unchanged = await point();
    expect(unchanged).toEqual(focusedPoint);
    const beforeReorder = await point();
    await page.evaluate(() => {
      [window.boardScreens[0], window.boardScreens[1]] = [window.boardScreens[1], window.boardScreens[0]];
      window.board.update({ screens: window.boardScreens, selected: window.boardScreens[1].id });
    });
    const afterReorder = await point();
    expect(afterReorder.x).toBeCloseTo(beforeReorder.x, 2);
    expect(afterReorder.y).toBeCloseTo(beforeReorder.y, 2);
    const button = page.getByRole('button', { name: 'Open screen Screen 2' });
    await button.focus();
    await page.evaluate(() => {
      window.boardScreens.reverse();
      window.boardScreens.push(window.extraScreen);
      window.board.update({ screens: window.boardScreens, selected: window.boardScreens[1].id });
    });
    await expect(button).toBeFocused();
    expect(await zoom.textContent()).toBe(beforeZoom);
  });

  test('picture edges remain one and two pixels at Fit, 100% and 400%', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await boardFixture(page, 1);
    await expect(page.locator('.mockup-board-frame:not([hidden])')).toHaveCount(1);
    await page.locator('.mockup-board-edges').evaluate((node) => {
      node.style.setProperty('--line-2', '#0000ff');
      node.style.setProperty('--accent-vis', '#ff0000');
    });
    const checkEdge = async () => {
      const box = await page.locator('.mockup-board-picture').boundingBox();
      const view = await page.locator('.picture-viewport').last().boundingBox();
      const screenshot = await page.screenshot();
      const counts = await page.evaluate(async ({ image, x, y }) => {
        const bitmap = new Image();
        bitmap.src = image;
        await bitmap.decode();
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d');
        context.drawImage(bitmap, 0, 0);
        const pixels = context.getImageData(Math.floor(x) - 5, Math.round(y), 12, 1).data;
        let red = 0, blue = 0;
        for (let n = 0; n < pixels.length; n += 4) {
          red += Math.max(0, pixels[n] - Math.max(pixels[n + 1], pixels[n + 2])) / 255;
          blue += Math.max(0, pixels[n + 2] - Math.max(pixels[n], pixels[n + 1])) / 255;
        }
        return { red, blue };
      }, { image: `data:image/png;base64,${screenshot.toString('base64')}`, x: box.x, y: Math.max(box.y + 5, Math.min(box.y + box.height - 5, view.y + view.height / 2)) });
      expect(counts.red).toBeGreaterThan(1);
      expect(counts.red).toBeLessThan(2.6);
      expect(counts.blue).toBeGreaterThan(0.5);
      expect(counts.blue).toBeLessThan(1.4);
    };
    await checkEdge();
    await page.locator('[data-action=zoom-actual]').last().click();
    await page.locator('.picture-viewport').last().dispatchEvent('wheel', { deltaX: -10000 });
    await checkEdge();
    for (let i = 0; i < 30 && await page.locator('[data-action=zoom-in]').last().isEnabled(); i++) await page.locator('[data-action=zoom-in]').last().click();
    await page.locator('.picture-viewport').last().dispatchEvent('wheel', { deltaX: -10000 });
    await checkEdge();
  });

  test('reduced motion settles immediately and reveal ends a moving settle', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await boardFixture(page);
    const canvas = page.locator('.picture-viewport').last();
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x + 300, box.y + 250);
    await page.mouse.down();
    await page.mouse.move(box.x + 100, box.y + 250, { steps: 5 });
    await page.mouse.up();
    expect(await page.evaluate(() => window.settled)).toBeTruthy();
    expect(await page.locator('.picture-stage.mockup-board-settling').count()).toBe(0);
    expect(await page.locator('.mockup-board').evaluate((node) => getComputedStyle(node.parentElement).transitionDuration)).toBe('0s');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.locator('[data-action=zoom-fit]').last().click();
    await page.mouse.move(box.x + 300, box.y + 250);
    await page.mouse.down();
    await page.mouse.move(box.x + 100, box.y + 250, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator('.picture-stage.mockup-board-settling')).toHaveCount(1);
    await page.evaluate(() => window.board.reveal(window.boardScreens[2].id));
    expect(await page.locator('.picture-stage.mockup-board-settling').count()).toBe(0);
    const button = page.getByRole('button', { name: 'Open screen Screen 2' });
    const rect = await button.boundingBox();
    expect(rect.x).toBeGreaterThanOrEqual(-0.5);
    expect(rect.x + rect.width).toBeLessThanOrEqual(390.5);
  });

  test('switching layouts keeps true zoom and selecting a larger phone scale clamps it', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 900 });
    await boardFixture(page, 2);
    await page.evaluate(() => {
      window.boardScreens[1] = { ...window.boardScreens[1], width: 1200, height: 600 };
      window.board.update({ screens: window.boardScreens, selected: window.boardScreens[1].id });
      window.board.reveal(window.boardScreens[1].id);
    });
    const zoom = page.locator('[data-action=zoom-reset]').last();
    for (let i = 0; i < 30 && await page.locator('[data-action=zoom-in]').last().isEnabled(); i++) await page.locator('[data-action=zoom-in]').last().click();
    await expect(zoom).toHaveText('400%');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.picture-hint').last()).toHaveText('Swipe sideways to see all screens');
    await expect(zoom).toHaveText('400%');
    const centre = () => page.locator('.mockup-board').evaluate((board) => {
      const canvas = board.closest('.picture-viewport').getBoundingClientRect();
      const picture = board.querySelector('[aria-label="Screen 1"] .mockup-board-picture').getBoundingClientRect();
      return { x: (canvas.x + canvas.width / 2 - picture.x) / picture.width, y: (canvas.y + canvas.height / 2 - picture.y) / picture.height };
    });
    const before = await centre();
    await page.evaluate(() => window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id }));
    const after = await centre();
    expect(after.x).toBeCloseTo(before.x, 2);
    expect(after.y).toBeCloseTo(before.y, 2);
    expect(parseInt(await zoom.textContent(), 10)).toBeLessThanOrEqual(400);
    await expect(page.locator('[data-action=zoom-in]').last()).toBeDisabled();
  });

  test('a screen 150 pixels away loads while one 250 pixels away waits', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const requests = [];
    page.on('request', (request) => {
      if (request.url().includes('/mockups/') && request.url().endsWith('/download')) requests.push(request.url());
    });
    const cards = await boardFixture(page);
    const canvas = page.locator('.picture-viewport').last();
    const third = page.locator('.mockup-board-picture').nth(2);
    const box = await third.boundingBox();
    await canvas.dispatchEvent('wheel', { deltaX: box.x - 640 });
    expect((await third.boundingBox()).x).toBeCloseTo(640, 0);
    expect(requests.some((url) => url.includes(cards[2].id))).toBe(false);
    await canvas.dispatchEvent('wheel', { deltaX: 100 });
    expect((await third.boundingBox()).x).toBeCloseTo(540, 0);
    await expect.poll(() => requests.some((url) => url.includes(cards[2].id))).toBe(true);
  });

  test('removing a held download frees its slot and discards its answer', async ({ page }) => {
    const pending = [];
    await page.route('**/mockups/*/download', async (route) => {
      await new Promise((resolve) => pending.push({ route, resolve }));
    });
    await page.setViewportSize({ width: 1440, height: 900 });
    const cards = await boardFixture(page, 5);
    await expect.poll(() => pending.length).toBe(4);
    const held = pending.find((item) => item.route.request().url().includes(cards[0].id));
    expect(held).toBeTruthy();
    await page.evaluate(() => {
      window.removedFrame = document.querySelector('.mockup-board-frame');
      window.boardScreens.shift();
      window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id });
    });
    await expect.poll(() => pending.length).toBe(5);
    await held.route.continue();
    held.resolve();
    for (const item of pending) {
      if (item === held) continue;
      await item.route.continue();
      item.resolve();
    }
    await expect(page.locator('.mockup-board-frame:not([hidden])')).toHaveCount(4);
    expect(await page.evaluate(() => window.removedFrame.hasAttribute('srcdoc'))).toBe(false);
  });

  test('selected mark follows the size and the size clips first', async ({ page }) => {
    await boardFixture(page, 1);
    const label = page.locator('.mockup-board-label');
    const mark = label.locator('.mockup-board-selected');
    const size = label.locator('.mockup-board-size');
    let gap = (await mark.boundingBox()).x - ((await size.boundingBox()).x + (await size.boundingBox()).width);
    expect(gap).toBeGreaterThanOrEqual(0);
    expect(gap).toBeLessThanOrEqual(7);
    await page.evaluate(() => {
      window.boardScreens[0] = { ...window.boardScreens[0], size: 'A very long size '.repeat(50) };
      window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id });
    });
    expect(await size.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
    expect(await mark.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
    gap = (await mark.boundingBox()).x - ((await size.boundingBox()).x + (await size.boundingBox()).width);
    expect(gap).toBeLessThanOrEqual(7);
  });

  test('destroy removes the host and all board reactions', async ({ page }) => {
    await boardFixture(page, 1);
    const result = await page.evaluate(() => {
      const board = document.querySelector('.mockup-board');
      const host = board.closest('.is-viewport');
      const viewport = board.closest('.picture-viewport');
      const transform = board.parentElement.style.transform;
      const button = board.querySelector('.mockup-board-open');
      window.opened = null;
      window.board.destroy();
      button.click();
      viewport.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, ctrlKey: true, bubbles: true }));
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));
      window.dispatchEvent(new Event('resize'));
      return { empty: host.children.length === 0, transform, after: board.parentElement.style.transform, opened: window.opened };
    });
    expect(result.empty).toBe(true);
    expect(result.after).toBe(result.transform);
    expect(result.opened).toBeNull();
  });

  test('missing screen is unavailable and its controls are disabled', async ({ page }) => {
    await boardFixture(page, 1);
    await page.evaluate(() => {
      window.boardScreens[0] = { ...window.boardScreens[0], screen: null };
      window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id });
    });
    await expect(page.getByText('This screen is no longer available', { exact: true })).toBeVisible();
    await expect(page.locator('.mockup-board-open')).toBeDisabled();
    await expect(page.locator('.mockup-board-status')).toHaveCSS('cursor', 'default');
    await expect(page.locator('.mockup-board-picture')).toHaveCSS('cursor', 'default');
  });

  test('loads real gallery downloads, settles and keeps them across selection', { tag: '@firefox' }, async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const worktree = path.join(ctx.state, 'board-worktree');
    const dir = path.join(worktree, 'docs/plans/board/graphs');
    await fs.mkdir(dir, { recursive: true });
    await ctx.patch(made.id, (thread) => { thread.worktree = worktree; thread.slug = 'board'; });
    const cards = [];
    for (let i = 0; i < 2; i++) {
      await fs.writeFile(path.join(dir, `screen${i}.html`), `<h1>Screen ${i}</h1>`);
      cards.push(await ctx.post(made.id, { kind: 'diagram', plan: 'board', graph: `screen${i}`, title: `Screen ${i}`, format: 'mockup', width: 390, height: i ? 1200 : 260 }));
    }
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.waitForFunction(() => window.WCMockupBoard);
    await page.evaluate(({ id, cards }) => {
      const root = document.createElement('div');
      root.className = 'mo';
      root.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column';
      const zoom = document.createElement('div'), host = document.createElement('div');
      host.style.cssText = 'display:flex;flex:1;min-height:0';
      root.append(zoom, host); document.body.append(root);
      window.boardScreens = cards.map((card, i) => ({ id: card.id, name: `Screen ${i}`, width: 390, height: i ? 1200 : 260, size: i ? '390 × 1200' : '390 × 260', screen: { id: card.id, sig: card.id, draftKey: card.id, htmlHref: `/wheelchair/api/threads/${id}/mockups/${card.id}/download` } }));
      window.board = window.WCMockupBoard.create({ host, zoomEl: zoom, onOpen: (id) => window.opened = id, onSelect: (id) => window.settled = id, onChange: () => {} });
      window.board.update({ screens: window.boardScreens, selected: cards[0].id });
    }, { id: made.id, cards });
    await expect(page.locator('.mockup-board-frame:not([hidden])')).toHaveCount(2);
    await expect(page.locator('.mockup-board-frame').first()).toHaveAttribute('sandbox', '');
    await expect(page.locator('.mockup-board-frame').first()).toHaveAttribute('aria-hidden', 'true');
    await expect(page.locator('.mockup-board-frame').first()).toHaveAttribute('tabindex', '-1');
    const buttonHeight = await page.locator('.mockup-board-open').first().evaluate((node) => node.getBoundingClientRect().height);
    await page.locator('[data-action=zoom-in]').last().click();
    expect(await page.locator('.mockup-board-open').first().evaluate((node) => node.getBoundingClientRect().height)).toBeCloseTo(buttonHeight, 0);
    const zoomedTransform = await page.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform);
    await page.evaluate(() => window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id }));
    expect(await page.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform)).toBe(zoomedTransform);
    await page.locator('[data-action=zoom-fit]').last().click();
    if (process.env.BOARD_SHOTS) {
      const theme = async (mode) => page.evaluate((value) => {
        const token = window.wcTheme.acquire();
        window.wcTheme.preview(token, { mode: value, preset: 'default', accent: null, custom: [], revision: 999 });
      }, mode);
      await page.setViewportSize({ width: 1440, height: 900 });
      await expect.poll(() => page.locator('.picture-viewport').last().evaluate((node) => node.clientWidth)).toBe(1440);
      await theme('dark'); await page.screenshot({ path: path.join(process.env.BOARD_SHOTS, 'board-dark.png') });
      await theme('light'); await page.screenshot({ path: path.join(process.env.BOARD_SHOTS, 'board-light.png') });
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => page.locator('.picture-viewport').last().evaluate((node) => node.clientWidth)).toBe(390);
      await theme('dark'); await page.screenshot({ path: path.join(process.env.BOARD_SHOTS, 'board-phone.png') });
      await page.setViewportSize({ width: 1280, height: 720 });
    }
    await expect(page.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'Screen 0');
    const longName = 'A very long screen name that must fit inside its own slot '.repeat(4);
    await page.evaluate((name) => { window.boardScreens[0] = { ...window.boardScreens[0], name }; window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id }); }, longName);
    const title = page.locator('.mockup-board-name').first();
    await expect(title).toHaveAttribute('title', longName);
    expect(await title.evaluate((node) => node.scrollWidth > node.clientWidth && getComputedStyle(node).textOverflow === 'ellipsis')).toBe(true);
    await page.evaluate(() => { window.boardScreens[0] = { ...window.boardScreens[0], name: 'Screen 0' }; window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id }); });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.picture-hint').last()).toHaveText('Swipe sideways to see all screens');
    await page.locator('[data-action=zoom-fit]').last().click();
    await page.locator('.mockup-board-open').first().focus();
    await page.keyboard.press('Tab');
    const focused = await page.locator('.mockup-board-open').nth(1).boundingBox();
    expect(focused.x + focused.width).toBeLessThanOrEqual(390.5);
    await page.locator('[data-action=zoom-fit]').last().click();
    const boardCanvas = page.locator('.picture-viewport').last();
    await boardCanvas.dispatchEvent('pointerdown', { pointerId: 91, pointerType: 'touch', clientX: 100, clientY: 300, buttons: 1 });
    await boardCanvas.dispatchEvent('pointerdown', { pointerId: 92, pointerType: 'touch', clientX: 200, clientY: 300, buttons: 1 });
    await boardCanvas.dispatchEvent('pointermove', { pointerId: 92, pointerType: 'touch', clientX: 250, clientY: 300, buttons: 1 });
    await boardCanvas.dispatchEvent('pointerup', { pointerId: 92, pointerType: 'touch', clientX: 250, clientY: 300 });
    await boardCanvas.dispatchEvent('pointerup', { pointerId: 91, pointerType: 'touch', clientX: 100, clientY: 300 });
    await page.locator('.mockup-board-picture').first().dispatchEvent('click', { detail: 1 });
    expect(await page.evaluate(() => window.opened)).toBeUndefined();
    await page.locator('[data-action=zoom-fit]').last().click();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const vertical = await page.locator('.mockup-board-picture').first().boundingBox();
    await page.mouse.move(vertical.x + 50, vertical.y + 50); await page.mouse.down();
    await page.mouse.move(vertical.x + 30, vertical.y + 150); await page.mouse.up();
    expect(await page.evaluate(() => window.settled)).toBeUndefined();
    await page.locator('[data-action=zoom-fit]').last().click();
    const picture = await page.locator('.mockup-board-picture').first().boundingBox();
    await page.mouse.move(picture.x + picture.width / 2, picture.y + picture.height / 2);
    await page.mouse.down(); await page.mouse.move(picture.x + picture.width / 2 - 120, picture.y + picture.height / 2); await page.mouse.up();
    await expect.poll(() => page.evaluate(() => window.settled)).toBe(cards[1].id);
    await expect(page.locator('.picture-stage.mockup-board-settling')).toHaveCount(0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.locator('[data-action=zoom-fit]').last().click();
    const atEdge = await page.locator('.mockup-board-picture').first().boundingBox();
    await page.mouse.move(atEdge.x + 30, atEdge.y + 30); await page.mouse.down();
    await page.mouse.move(atEdge.x + 50, atEdge.y + 30); await page.mouse.up();
    await boardCanvas.dispatchEvent('wheel', { deltaX: 50 });
    expect(await page.locator('.picture-stage.mockup-board-settling').count()).toBe(0);
    await page.locator('[data-action=zoom-fit]').last().click();
    const stationary = await page.locator('.mockup-board-picture').first().boundingBox();
    await page.mouse.move(stationary.x + 30, stationary.y + 30); await page.mouse.down();
    await page.mouse.move(stationary.x + 50, stationary.y + 30); await page.mouse.up();
    await expect(page.locator('.picture-stage.mockup-board-settling')).toHaveCount(0);
    const beforeLevel = await page.locator('[data-action=zoom-reset]').last().textContent();
    await page.evaluate(() => window.board.update({ screens: window.boardScreens, selected: window.boardScreens[1].id }));
    await expect(page.locator('[data-action=zoom-reset]').last()).not.toHaveText(beforeLevel);
    await page.evaluate(() => window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id }));
    await page.setViewportSize({ width: 600, height: 844 });
    await expect(page.locator('.picture-hint').last()).toHaveText('Drag to move · pinch or use zoom controls to zoom');
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.locator('[data-action=zoom-fit]').last().click();
    await page.frameLocator('.mockup-board-frame').first().locator('body').evaluate((body) => { body.dataset.kept = 'yes'; });
    await page.evaluate(() => window.board.update({ screens: window.boardScreens.map((screen) => ({ ...screen, screen: { ...screen.screen } })), selected: window.boardScreens[1].id }));
    await expect(page.frameLocator('.mockup-board-frame').first().locator('body')).toHaveAttribute('data-kept', 'yes');
    const oldLeft = await page.locator('.mockup-board-tile').first().evaluate((node) => node.style.left);
    await page.evaluate(() => window.board.update({ screens: [...window.boardScreens].reverse(), selected: window.boardScreens[1].id }));
    await expect.poll(() => page.locator('.mockup-board-tile').first().evaluate((node) => node.style.left)).not.toBe(oldLeft);
    await expect(page.frameLocator('.mockup-board-frame').first().locator('body')).toHaveAttribute('data-kept', 'yes');
    await expect(page.locator('.mockup-board-open').first()).toHaveAttribute('aria-label', 'Open screen Screen 1');
    await expect(page.locator('.mockup-board-open').last()).toHaveAttribute('aria-label', 'Open screen Screen 0');
    await page.locator('.picture-viewport').last().focus();
    await page.keyboard.press('Tab');
    await expect(page.locator('.mockup-board-open').first()).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('.mockup-board-open').last()).toBeFocused();
    await page.evaluate(() => window.board.update({ screens: window.boardScreens, selected: window.boardScreens[1].id }));
    await page.locator('.mockup-board-open').nth(1).click();
    expect(await page.evaluate(() => window.opened)).toBe(cards[1].id);
    await page.evaluate(() => { window.boardScreens[0] = { ...window.boardScreens[0], gone: true }; window.board.update({ screens: window.boardScreens, selected: window.boardScreens[1].id }); });
    await expect(page.locator('.mockup-board-status').first()).toContainText('This screen is no longer available');
    await expect(page.locator('.mockup-board-open').first()).toBeDisabled();
    await expect(page.locator('.mockup-board-frame:not([hidden])')).toHaveCount(1);
    await page.evaluate(() => { window.opened = null; });
    const button = page.locator('.mockup-board-open').nth(1);
    const box = await button.boundingBox();
    await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down();
    await page.mouse.move(box.x - 80, box.y + 20);
    await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.up();
    await button.dispatchEvent('click', { detail: 1 });
    expect(await page.evaluate(() => window.opened)).toBeNull();
    await page.mouse.move(box.x + 20, box.y + 20); await page.mouse.down();
    await page.mouse.move(box.x - 80, box.y + 20); await page.mouse.up();
    await button.focus();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.opened)).toBe(cards[1].id);
  });
  test('eight mixed screens retain view, sizing and order across resize', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const worktree = path.join(ctx.state, 'eight-worktree');
    const dir = path.join(worktree, 'docs/plans/eight/graphs');
    await fs.mkdir(dir, { recursive: true });
    await ctx.patch(made.id, (thread) => { thread.worktree = worktree; thread.slug = 'eight'; });
    const sizes = [[1200, 680], [390, 844], [1200, 800], [390, 700], [900, 600], [390, 900], [1200, 720], [400, 800]];
    const cards = [];
    for (let i = 0; i < sizes.length; i++) {
      const sample = `<!doctype html><html><style>*{box-sizing:border-box}body{margin:0;background:#fbf4e8;color:#2b2118;font:22px system-ui}nav{background:#2f5d50;color:white;padding:30px}main{padding:6%;display:flex;gap:5%}article{flex:1}h1{font: bold 52px Georgia}aside{flex:1;min-height:360px;border-radius:18px;background:linear-gradient(150deg,#9cc5b3,#2f5d50)}.tag{color:#2f5d50;letter-spacing:.1em}</style><nav>▲ Trailhead &nbsp; Routes &nbsp; Gear</nav><main><article><p class="tag">THIS WEEKEND</p><h1>${i % 2 ? 'Your evening, made calmer' : 'Cedar Ridge Loop'}</h1><p>Find a little more room to explore, with everything you need in one place.</p><p class="tag">8.2 mi &nbsp; · &nbsp; 1,450 ft &nbsp; · &nbsp; 4 h</p></article><aside></aside></main></html>`;
      await fs.writeFile(path.join(dir, `screen${i}.html`), sample);
      cards.push(await ctx.post(made.id, { kind: 'diagram', plan: 'eight', graph: `screen${i}`, title: `Screen ${i}`, format: 'mockup', width: sizes[i][0], height: sizes[i][1] }));
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.waitForFunction(() => window.WCMockupBoard);
    await page.evaluate(({ id, cards, sizes }) => {
      const root = document.createElement('div'); root.className = 'mo';
      root.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column';
      const zoom = document.createElement('div'), host = document.createElement('div');
      host.style.cssText = 'display:flex;flex:1;min-height:0'; root.append(zoom, host); document.body.append(root);
      window.boardScreens = cards.map((card, i) => ({ id: card.id, name: `Screen ${i} with a very long descriptive label`, width: sizes[i][0], height: sizes[i][1], size: sizes[i].join(' × '), screen: { id: card.id, sig: card.id, htmlHref: `/wheelchair/api/threads/${id}/mockups/${card.id}/download` } }));
      const matchMedia = window.matchMedia.bind(window);
      window.phoneListeners = 0;
      window.matchMedia = (query) => {
        const media = matchMedia(query);
        if (query === '(max-width: 599px)') {
          const add = media.addEventListener.bind(media), remove = media.removeEventListener.bind(media);
          media.addEventListener = (...args) => { window.phoneListeners++; add(...args); };
          media.removeEventListener = (...args) => { window.phoneListeners--; remove(...args); };
        }
        return media;
      };
      window.changeCount = 0;
      window.board = window.WCMockupBoard.create({ host, zoomEl: zoom, onOpen: (id) => window.opened = id, onSelect: () => {}, onChange: () => window.changeCount++ });
      window.board.update({ screens: window.boardScreens, selected: cards[0].id });
    }, { id: made.id, cards, sizes });
    await expect(page.locator('.mockup-board-frame:not([hidden])')).toHaveCount(8);
    await expectBoardSpacing(page);
    await page.setViewportSize({ width: 600, height: 800 });
    await expect.poll(() => page.locator('.picture-viewport').last().evaluate((node) => node.clientWidth)).toBe(600);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expectBoardSpacing(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(() => page.locator('.picture-viewport').last().evaluate((node) => node.clientWidth)).toBe(1440);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await page.frameLocator('.mockup-board-frame').first().locator('body').evaluate((body) => { body.dataset.kept = 'yes'; });
    const secondTile = page.locator('.mockup-board-tile').nth(1);
    const oldWidth = await secondTile.evaluate((node) => node.style.width);
    await page.evaluate(() => {
      window.boardScreens[1] = { ...window.boardScreens[1], width: 500 };
      window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id });
    });
    expect(await secondTile.evaluate((node) => node.style.width)).not.toBe(oldWidth);
    await page.evaluate(() => {
      window.boardScreens[1] = { ...window.boardScreens[1], width: 390 };
      window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id });
    });
    const control = page.locator('.mockup-board-open').first();
    const height = await control.evaluate((node) => node.getBoundingClientRect().height);
    const changes = await page.evaluate(() => window.changeCount);
    const picture = await page.locator('.mockup-board-picture').first().boundingBox();
    await page.mouse.move(picture.x + 50, picture.y + 50);
    await page.mouse.down(); await page.mouse.move(picture.x + 90, picture.y + 50, { steps: 4 }); await page.mouse.up();
    expect(await page.evaluate(() => window.changeCount)).toBe(changes);
    const namesFit = () => page.locator('.mockup-board-label').evaluateAll((nodes) => nodes.every((node) => [...node.children].filter((child) => !child.hidden).every((child) => child.getBoundingClientRect().right <= node.getBoundingClientRect().right + 0.5)));
    expect(await namesFit()).toBe(true);
    const smallLabel = page.locator('.mockup-board-label').nth(1);
    expect(await smallLabel.evaluate((node) => node.getBoundingClientRect().width)).toBeCloseTo(130, 0);
    for (const selector of ['.mockup-board-name', '.mockup-board-size', '.mockup-board-selected']) {
      expect(await smallLabel.locator(selector).evaluate((node) => getComputedStyle(node).overflow)).toBe('hidden');
    }
    if (process.env.BOARD_SHOTS) {
      const theme = async (mode) => page.evaluate((value) => { const token = window.wcTheme.acquire(); window.wcTheme.preview(token, { mode: value, preset: 'default', accent: null, custom: [], revision: 999 }); }, mode);
      await theme('dark'); await page.screenshot({ path: path.join(process.env.BOARD_SHOTS, 'board-dark.png') });
      await theme('light'); await page.screenshot({ path: path.join(process.env.BOARD_SHOTS, 'board-light.png') });
    }
    for (let i = 0; i < 30 && await page.locator('[data-action=zoom-in]').last().isEnabled(); i++) await page.locator('[data-action=zoom-in]').last().click();
    await expect(page.locator('[data-action=zoom-reset]').last()).toHaveText('400%');
    if (process.env.BOARD_SHOTS) {
      await page.evaluate(() => window.board.reveal(window.boardScreens[0].id));
      await page.locator('.picture-viewport').last().dispatchEvent('wheel', { deltaX: -10000, deltaY: -450 });
      await page.screenshot({ path: path.join(process.env.BOARD_SHOTS, 'board-400.png') });
    }
    await expect(page.locator('[data-action=zoom-in]').last()).toBeDisabled();
    expect(await control.evaluate((node) => node.getBoundingClientRect().height)).toBeCloseTo(height, 0);
    expect(await namesFit()).toBe(true);
    await page.setViewportSize({ width: 1200, height: 900 });
    await expect.poll(() => page.locator('.picture-viewport').last().evaluate((node) => node.clientWidth)).toBe(1200);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(parseInt(await page.locator('[data-action=zoom-reset]').last().textContent(), 10)).toBe(400);
    for (let i = 0; i < 30 && await page.locator('[data-action=zoom-in]').last().isEnabled(); i++) await page.locator('[data-action=zoom-in]').last().click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(() => page.locator('.picture-viewport').last().evaluate((node) => node.clientWidth)).toBe(1440);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(parseInt(await page.locator('[data-action=zoom-reset]').last().textContent(), 10)).toBeLessThanOrEqual(400);
    const transform = await page.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform);
    await page.evaluate(() => window.board.update({ screens: window.boardScreens, selected: window.boardScreens[0].id }));
    expect(await page.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform)).toBe(transform);
    await expect(page.frameLocator('.mockup-board-frame').first().locator('body')).toHaveAttribute('data-kept', 'yes');
    await page.locator('[data-action=zoom-fit]').last().click();
    await page.setViewportSize({ width: 599, height: 844 });
    await expect(page.locator('.picture-hint').last()).toHaveText('Swipe sideways to see all screens');
    if (process.env.BOARD_SHOTS) {
      await page.setViewportSize({ width: 390, height: 844 });
      await expect.poll(() => page.locator('.picture-viewport').last().evaluate((node) => node.clientWidth)).toBe(390);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.evaluate(() => { const token = window.wcTheme.acquire(); window.wcTheme.preview(token, { mode: 'dark', preset: 'default', accent: null, custom: [], revision: 999 }); });
      await page.screenshot({ path: path.join(process.env.BOARD_SHOTS, 'board-phone.png') });
      await page.setViewportSize({ width: 599, height: 844 });
    }
    for (let i = 0; i < 30 && await page.locator('[data-action=zoom-in]').last().isEnabled(); i++) await page.locator('[data-action=zoom-in]').last().click();
    await expect(page.locator('[data-action=zoom-reset]').last()).toHaveText('400%');
    await page.locator('[data-action=zoom-fit]').last().click();
    await page.evaluate(() => {
      window.board.update({ screens: window.boardScreens, selected: window.boardScreens[7].id });
      window.board.reveal(window.boardScreens[7].id);
    });
    const canvasAtFit = page.locator('.picture-viewport').last();
    await canvasAtFit.dispatchEvent('wheel', { deltaX: -2000 });
    await expect.poll(async () => (await page.locator('.mockup-board-tile.is-selected .mockup-board-picture').boundingBox()).x).toBeGreaterThan(599);
    await page.setViewportSize({ width: 390, height: 844 });
    const selectedAtFit = page.locator('.mockup-board-tile.is-selected .mockup-board-picture');
    await expect.poll(async () => {
      const rect = await selectedAtFit.boundingBox();
      return rect.x >= 0 && rect.x + rect.width <= 390;
    }).toBe(true);
    await page.setViewportSize({ width: 600, height: 844 });
    await expect(page.locator('.picture-hint').last()).toHaveText('Drag to move · pinch or use zoom controls to zoom');
    const selected = page.locator('.mockup-board-tile.is-selected .mockup-board-picture');
    const visible = await selected.boundingBox();
    expect(visible.x + visible.width).toBeGreaterThan(0);
    expect(visible.x).toBeLessThan(600);
    await page.setViewportSize({ width: 700, height: 844 });
    await page.evaluate(() => { document.querySelector('.mockup-board').closest('.picture-viewport').parentElement.style.width = '400px'; });
    await expect.poll(() => page.locator('.picture-viewport').last().evaluate((node) => node.clientWidth)).toBe(400);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.locator('.picture-hint').last()).toHaveText('Drag to move · pinch or use zoom controls to zoom');
    await page.evaluate(() => { document.querySelector('.mockup-board').closest('.picture-viewport').parentElement.style.cssText = 'width:0;height:0;flex:none'; });
    await expect.poll(() => page.locator('.picture-viewport').last().evaluate((node) => node.clientWidth)).toBe(0);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(await page.locator('.mockup-board').evaluate((node) => !node.style.cssText.includes('NaN'))).toBe(true);
    await page.evaluate(() => { document.querySelector('.mockup-board').closest('.picture-viewport').parentElement.style.cssText = 'display:flex;flex:1;min-height:0'; });
    await expect.poll(() => page.locator('.picture-viewport').last().evaluate((node) => node.clientWidth)).toBe(700);
    await expect(page.locator('.mockup-board-frame:not([hidden])')).toHaveCount(8);
    await page.evaluate(() => window.board.destroy());
    expect(await page.evaluate(() => window.phoneListeners)).toBe(0);
    await expect(page.locator('.mockup-board')).toHaveCount(0);
  });
  test('only nearby screens load until the view moves', { tag: '@firefox' }, async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const worktree = path.join(ctx.state, 'lazy-worktree');
    const dir = path.join(worktree, 'docs/plans/lazy/graphs');
    await fs.mkdir(dir, { recursive: true });
    await ctx.patch(made.id, (thread) => { thread.worktree = worktree; thread.slug = 'lazy'; });
    const cards = [];
    for (let i = 0; i < 8; i++) {
      await fs.writeFile(path.join(dir, `screen${i}.html`), `<h1>Screen ${i}</h1>`);
      cards.push(await ctx.post(made.id, { kind: 'diagram', plan: 'lazy', graph: `screen${i}`, title: `Screen ${i}`, format: 'mockup', width: 390, height: 800 }));
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const requests = [];
    page.on('request', (request) => { if (request.url().includes('/download')) requests.push(request.url()); });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.waitForFunction(() => window.WCMockupBoard);
    await page.evaluate(({ id, cards }) => {
      const root = document.createElement('div'); root.className = 'mo';
      root.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column';
      const zoom = document.createElement('div'), host = document.createElement('div');
      host.style.cssText = 'display:flex;flex:1;min-height:0'; root.append(zoom, host); document.body.append(root);
      window.boardScreens = cards.map((card) => ({ id: card.id, name: card.id, width: 390, height: 800, screen: { id: card.id, sig: card.id, htmlHref: `/wheelchair/api/threads/${id}/mockups/${card.id}/download` } }));
      const load = window.WCMockupHtml.load;
      window.activeLoads = 0;
      window.WCMockupHtml.load = async (...args) => {
        window.activeLoads++;
        try { return await load(...args); } finally { window.activeLoads--; }
      };
      window.resetBoard = () => {
        window.board?.destroy();
        window.board = window.WCMockupBoard.create({ host, zoomEl: zoom, onOpen: () => {}, onSelect: () => {}, onChange: () => {} });
        window.board.update({ screens: window.boardScreens, selected: cards[0].id });
      };
      window.resetBoard();
    }, { id: made.id, cards });
    await expect(page.locator('.mockup-board-frame').first()).toHaveAttribute('srcdoc', /Screen 0/);
    expect(requests.some((url) => url.includes(cards[7].id))).toBe(false);
    const viewport = page.locator('.picture-viewport').last();
    const box = await viewport.boundingBox();
    const parts = await Promise.all([
      page.locator('.mockup-board-picture').nth(1).boundingBox(),
      page.locator('.mockup-board-label').nth(1).boundingBox(),
      page.locator('.mockup-board-open').nth(1).boundingBox(),
    ]);
    const expectedMove = Math.max(...parts.map((part) => part.x + part.width)) - (box.x + box.width);
    const oldTx = Number(await viewport.getAttribute('data-tx'));
    await page.evaluate(() => window.board.reveal(window.boardScreens[1].id));
    expect(Number(await viewport.getAttribute('data-tx'))).toBeCloseTo(oldTx - expectedMove, 0);
    await page.locator('[data-action=zoom-fit]').last().click();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(1100, 0);
    await expect.poll(() => requests.some((url) => url.includes(cards[4].id))).toBe(true);
    expect(requests.some((url) => url.includes(cards[7].id))).toBe(false);
    await page.evaluate(() => window.board.reveal(window.boardScreens[7].id));
    await expect.poll(() => requests.some((url) => url.includes(cards[7].id))).toBe(true);
    const before = await viewport.getAttribute('data-tx');
    await page.evaluate(() => window.board.reveal(window.boardScreens[7].id));
    expect(await viewport.getAttribute('data-tx')).toBe(before);
    for (let i = 0; i < 30 && await page.locator('[data-action=zoom-in]').last().isEnabled(); i++) await page.locator('[data-action=zoom-in]').last().click();
    await page.evaluate(() => window.board.reveal(window.boardScreens[0].id));
    const picture = await page.locator('.mockup-board-picture').first().boundingBox();
    expect(picture.x).toBeLessThan(box.x + box.width);
    expect(picture.x + picture.width).toBeGreaterThan(box.x);
    await page.locator('[data-action=zoom-fit]').last().click();
    await page.evaluate(() => window.resetBoard());
    await expect(page.locator('.mockup-board-frame').first()).toHaveAttribute('srcdoc', /Screen 0/);
    const count = (index) => requests.filter((url) => url.includes(cards[index].id)).length;
    const priorThird = count(3), priorFourth = count(4);
    for (let i = 0; i < 4; i++) await page.locator('[data-action=zoom-in]').last().click();
    await page.locator('.picture-viewport').last().dispatchEvent('wheel', { deltaX: 1900 });
    await expect.poll(() => count(3)).toBeGreaterThan(priorThird);
    expect(count(4)).toBe(priorFourth);
    for (let i = 0; i < 4; i++) await page.locator('[data-action=zoom-out]').last().click();
    await expect.poll(() => count(4)).toBeGreaterThan(priorFourth);
    await page.evaluate(() => window.resetBoard());
    await expect(page.locator('.mockup-board-frame').first()).toHaveAttribute('srcdoc', /Screen 0/);
    await expect.poll(() => page.evaluate(() => window.activeLoads)).toBe(0);
    const countLast = () => requests.filter((url) => url.includes(cards[7].id)).length;
    const priorLast = countLast();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(countLast).toBeGreaterThan(priorLast);
  });
  test('limits downloads and drops a late answer for a withdrawn screen', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const worktree = path.join(ctx.state, 'queue-worktree');
    const dir = path.join(worktree, 'docs/plans/queue/graphs');
    await fs.mkdir(dir, { recursive: true });
    await ctx.patch(made.id, (thread) => { thread.worktree = worktree; thread.slug = 'queue'; });
    const cards = [];
    for (let i = 0; i < 6; i++) {
      await fs.writeFile(path.join(dir, `s${i}.html`), `<h1>Screen ${i}</h1>`);
      cards.push(await ctx.post(made.id, { kind: 'diagram', plan: 'queue', graph: `s${i}`, title: `Screen ${i}`, format: 'mockup', width: 200, height: 200 }));
    }
    const pending = [];
    await page.route('**/mockups/*/download', async (route) => {
      await new Promise((resolve) => pending.push({ route, resolve }));
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.waitForFunction(() => window.WCMockupBoard);
    await page.evaluate(({ id, cards }) => {
      const root = document.createElement('div'); root.className = 'mo';
      root.style.cssText = 'position:fixed;inset:0;z-index:9999;display:flex;flex-direction:column';
      const zoom = document.createElement('div'), host = document.createElement('div');
      host.style.cssText = 'display:flex;flex:1;min-height:0'; root.append(zoom, host); document.body.append(root);
      window.boardScreens = cards.map((card, i) => ({ id: card.id, name: `Screen ${i}`, width: 200, height: 200, screen: { id: card.id, sig: card.id, draftKey: card.id, htmlHref: `/wheelchair/api/threads/${id}/mockups/${card.id}/download` } }));
      const load = window.WCMockupHtml.load;
      window.finishedLoads = 0;
      window.WCMockupHtml.load = async (...args) => { const answer = await load(...args); window.finishedLoads++; return answer; };
      window.board = window.WCMockupBoard.create({ host, zoomEl: zoom, onOpen: () => {}, onSelect: () => {}, onChange: () => {} });
      window.board.update({ screens: window.boardScreens, selected: cards[1].id });
    }, { id: made.id, cards });
    await expect.poll(() => pending.length).toBe(4);
    expect(pending[0].route.request().url()).toContain(cards[1].id);
    await page.evaluate(() => window.board.update({ screens: [...window.boardScreens].reverse(), selected: window.boardScreens[1].id }));
    await page.evaluate(() => window.board.update({ screens: window.boardScreens, selected: window.boardScreens[1].id }));
    expect(pending.length).toBe(4);
    await pending[0].route.fulfill({ status: 503 }); pending[0].resolve();
    await expect.poll(() => pending.length).toBe(5);
    const message = page.getByText('Mockup unavailable', { exact: true });
    await expect(message).toBeVisible();
    const messageBox = await message.boundingBox();
    const retryBox = await page.getByRole('button', { name: 'Retry' }).boundingBox();
    expect(retryBox.y).toBeGreaterThanOrEqual(messageBox.y + messageBox.height);
    const held = pending.find((item) => item.route.request().url().includes(cards[0].id));
    expect(held).toBeTruthy();
    const before = await page.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform);
    await page.evaluate(() => { window.boardScreens[0] = { ...window.boardScreens[0], gone: true }; window.board.update({ screens: window.boardScreens, selected: window.boardScreens[1].id }); });
    expect(pending.length).toBe(5);
    await held.route.continue(); held.resolve();
    await expect.poll(() => pending.length).toBe(6);
    await expect(page.locator('.mockup-board-tile').first()).toContainText('This screen is no longer available');
    await expect(page.locator('.mockup-board-frame').first()).not.toHaveAttribute('srcdoc');
    expect(await page.locator('.mockup-board').evaluate((node) => node.parentElement.style.transform)).toBe(before);
    await expect(page.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'Screen 1');
    for (const item of pending.slice(1, 5)) if (item !== held) { await item.route.continue(); item.resolve(); }
    await pending[5].route.fulfill({ status: 404 }); pending[5].resolve();
    await expect(page.locator('.mockup-board-tile').nth(5)).toContainText('This screen is no longer available');
    const retry = page.getByRole('button', { name: 'Retry' });
    expect(await retry.evaluate((node) => node.previousElementSibling.className)).toBe('mockup-board-open');
    const stage = await page.locator('.picture-viewport').last().boundingBox();
    await page.mouse.move(stage.x + 80, stage.y + 80);
    await page.mouse.down();
    await page.mouse.move(stage.x + 120, stage.y + 80, { steps: 4 });
    await page.mouse.up();
    await retry.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => pending.length).toBe(7);
    await pending[6].route.continue(); pending[6].resolve();
    await expect(page.locator('.mockup-board-frame:not([hidden])')).toHaveCount(4);
    await fs.writeFile(path.join(dir, 's2.html'), '<h1>Changed after destroy</h1>');
    await page.evaluate(() => {
      const screen = window.boardScreens[2];
      window.oldFrame = document.querySelectorAll('.mockup-board-frame')[2];
      window.oldSrcdoc = window.oldFrame.srcdoc;
      window.boardScreens[2] = { ...screen, screen: { ...screen.screen, sig: 'changed' } };
      window.board.update({ screens: window.boardScreens, selected: window.boardScreens[1].id });
    });
    await expect.poll(() => pending.length).toBe(8);
    const finished = await page.evaluate(() => window.finishedLoads);
    await page.evaluate(() => window.board.destroy());
    await pending[7].route.continue(); pending[7].resolve();
    await expect.poll(() => page.evaluate(() => window.finishedLoads)).toBe(finished + 1);
    await expect.poll(() => page.evaluate(() => window.oldFrame.srcdoc)).toBe(await page.evaluate(() => window.oldSrcdoc));
    await expect(page.locator('.mockup-board')).toHaveCount(0);
  });

});
