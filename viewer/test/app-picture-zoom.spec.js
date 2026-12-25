'use strict';
// Zoom, pan and center on the picture page and in the graph viewer (docs/plans/artifact-zoom-pan
// Spec 5): mockups, screenshots, spot comments at any zoom, and the artifacts that get no toolbar.
const fs = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn, isChatPoll } = require('./helpers/app-threads-world');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => { await ctx.reset(); ctx.machine.uploadsDir = path.join(ctx.state, 'uploads'); await signIn(page, ctx); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
// The seeded mockup is 600x900; the iframe's 1px border makes the picture 602x902.
const MOCK = { w: 600, h: 900 };
const BOX = { w: 602, h: 902 };

// ---- fixtures ------------------------------------------------------------------------------------

const GRAPH = JSON.stringify({ schema: 1, title: 'Flow', source: 'router', source_detail: null, explanation: null, groups: [], edges: [],
  nodes: [{ id: 'only', label: 'Box', kind: 'step', exclusive: false, ref: null, note: null, graph: null, x: 0, y: 0 }] });
const FORM = JSON.stringify({ form: 'timeline', explanation: 'A form', events: [{ when: 'Now', label: 'Step' }] });

function crc(buf) { let c, n = 0xffffffff; for (const b of buf) { c = (n ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; n = (n >>> 8) ^ c; } return (n ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; }
// A solid-colour PNG, w x h.
function solid(w, h) {
  const row = Buffer.alloc(1 + w * 3, 0x80); row[0] = 0;
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}

async function seed(format = 'mockup') {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/artifacts');
  await fs.mkdir(dir, { recursive: true });
  const files = { 'home.html': '<body style="margin:0;background:#def"><h1 id="proof" style="margin:0">Home</h1></body>', 'steps.json': FORM, 'flow.json': GRAPH };
  for (const [name, body] of Object.entries(files)) await fs.writeFile(path.join(dir, name), body);
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  const artifact = { mockup: 'home', html: 'home', form: 'steps', graph: 'flow' }[format];
  const size = format === 'mockup' ? { width: MOCK.w, height: MOCK.h } : {};
  const card = await ctx.post(made.id, { kind: 'artifact', plan: 'dark', artifact, title: 'Picture', format, ...size });
  return { made, card, dir };
}

// ---- page helpers --------------------------------------------------------------------------------

const viewport = (page) => page.locator('.picture-viewport');
const control = (page, action) => page.locator(`.picture-toolbar [data-action="${action}"]`);
const settled = (page) => page.evaluate(async () => {
  await document.fonts.ready;
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
});
const state = (page) => viewport(page).evaluate((el) => ({ k: Number(el.dataset.zoom), x: Number(el.dataset.tx), y: Number(el.dataset.ty), w: el.clientWidth, h: el.clientHeight }));
// The canvas's inner origin (inside its 1px border) and size, in client coordinates.
const inner = (page) => viewport(page).evaluate((el) => {
  const r = el.getBoundingClientRect();
  return { left: r.left + el.clientLeft, top: r.top + el.clientTop, w: el.clientWidth, h: el.clientHeight };
});
const centre = async (page) => { const r = await inner(page); return { x: Math.round(r.left + r.w / 2), y: Math.round(r.top + r.h / 2) }; };
// Which point of the picture sits under a client point.
async function contentAt(page, p) {
  const r = await inner(page); const s = await state(page);
  return { x: (p.x - r.left - s.x) / s.k, y: (p.y - r.top - s.y) / s.k };
}
function near(actual, expected, tolerance, what) {
  expect(Math.abs(actual - expected), `${what || 'value'}: ${actual} vs ${expected}`).toBeLessThanOrEqual(tolerance);
}
function samePoint(actual, expected, tolerance, what) {
  near(actual.x, expected.x, tolerance, `${what || 'point'} x`); near(actual.y, expected.y, tolerance, `${what || 'point'} y`);
}

async function openPicture(page, seeded, suffix = '') {
  await page.goto(`${ctx.server.url}/app/picture?thread=${seeded.made.id}&card=${seeded.card.id}${suffix}`);
}
async function openMockup(page) {
  const seeded = await seed();
  await openPicture(page, seeded);
  await expect(page.locator('#download')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Comment on a spot' })).toBeVisible();
  await settled(page);
  return seeded;
}

async function expectFitted(page, width, height) {
  const s = await state(page);
  const pad = s.w <= 600 ? 8 : 16;
  const fit = Math.min(1, (s.w - 2 * pad) / width, (s.h - 2 * pad) / height);
  near(s.k, fit, 0.0001, 'scale');
  near(s.x, (s.w - width * fit) / 2, 0.05, 'tx');
  near(s.y, (s.h - height * fit) / 2, 0.05, 'ty');
  await expect(control(page, 'zoom-reset')).toHaveText(`${Math.round(fit * 100)}%`);
  return s;
}

async function mouseDrag(page, from, dx, dy) {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 }); await page.mouse.up();
}

// A synthetic touch pointer, dispatched on the element the finger is on (touch.spec.js's pattern).
async function finger(target, type, id, x, y) {
  await target.evaluate((el, p) => el.dispatchEvent(new PointerEvent(p.type, {
    bubbles: true, cancelable: true, pointerType: 'touch', pointerId: p.id, isPrimary: p.id === 1,
    clientX: p.x, clientY: p.y, button: p.type === 'pointermove' ? -1 : 0, buttons: p.type === 'pointerup' ? 0 : 1,
  })), { type, id, x, y });
}

const pinStyle = (page) => page.locator('.spot-pin').evaluate((el) => [el.style.left, el.style.top]);
async function startSpot(page) {
  await page.getByRole('button', { name: 'Comment on a spot' }).click();
  await expect(page.locator('.spot-layer')).toBeVisible();
  await settled(page); // the composer shrinks the canvas; let the ResizeObserver refit first
}
// The design coordinates a click at client point p must send.
const designAt = (page, p) => page.locator('.spot-layer').evaluate((el, a) => {
  const r = el.getBoundingClientRect();
  return { x: Math.round((a.p.x - r.left) / (r.width / a.w)), y: Math.round((a.p.y - r.top) / (r.height / a.h)) };
}, { p, w: MOCK.w, h: MOCK.h });
async function pinCentre(page) {
  const b = await page.locator('.spot-pin').boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

// ============================================================================================
// 1. Fitted and centered opening, and Center / Fit.
// ============================================================================================
for (const [device, size, hint] of [
  ['phone', PHONE, 'Drag to pan · pinch to zoom'],
  ['desktop', DESKTOP, 'Drag to pan · scroll to zoom'],
]) {
  test.describe(`${device} opening`, () => {
    test.use({ viewport: size });

    test('a mockup opens fitted and centered, and Center / Fit restores it', async ({ page }) => {
      await openMockup(page);
      await expect(page.locator('#picture-toolbar')).toBeVisible();
      await expect(page.locator('.picture-hint')).toHaveText(hint);
      const opening = await expectFitted(page, BOX.w, BOX.h);
      expect(opening.k).toBeLessThan(1);

      await control(page, 'zoom-in').click();
      await control(page, 'zoom-in').click();
      await mouseDrag(page, await centre(page), 60, 40);
      const moved = await state(page);
      expect(moved.k).toBeGreaterThan(opening.k);
      expect(moved.x).not.toBe(opening.x);

      await page.getByRole('button', { name: 'Center / Fit' }).click();
      expect(await state(page)).toEqual(opening);
    });
  });
}

// ============================================================================================
// 2. Buttons, wheel, mouse drag, double-click, keyboard and focus scrolling.
// ============================================================================================
test.describe('mouse and keyboard', () => {
  test.use({ viewport: DESKTOP });

  test('the zoom buttons step, toggle between 100% and Fit, and stop at both bounds', async ({ page }) => {
    await openMockup(page);
    const opening = await state(page);
    const level = control(page, 'zoom-reset');
    await level.click();
    near((await state(page)).k, 1, 0.0001); await expect(level).toHaveText('100%');
    await level.click();
    expect(await state(page)).toEqual(opening);

    const plus = control(page, 'zoom-in'); const minus = control(page, 'zoom-out');
    await plus.click(); near((await state(page)).k, opening.k * 1.25, 0.001);
    await minus.click(); near((await state(page)).k, opening.k, 0.001);

    while (!(await plus.isDisabled())) await plus.click();
    near((await state(page)).k, 4, 0.0001, 'maxScale');
    await expect(minus).toBeEnabled();
    while (!(await minus.isDisabled())) await minus.click();
    near((await state(page)).k, Math.min(0.1, opening.k), 0.0001, 'minScale');
    await expect(plus).toBeEnabled();
  });

  test('the wheel zooms about the pointer with no border drift', async ({ page }) => {
    await openMockup(page);
    const mid = await centre(page);
    const at = { x: mid.x + 90, y: mid.y + 120 };
    const k0 = (await state(page)).k;
    const before = await contentAt(page, at);
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, -400); // factor clamps at 2, where a 1px origin error would show
    await expect.poll(async () => (await state(page)).k).toBeGreaterThan(k0 * 1.9);
    samePoint(await contentAt(page, at), before, 0.4, 'zoomed in');
    const zoomed = (await state(page)).k;
    await page.mouse.wheel(0, 200);
    await expect.poll(async () => (await state(page)).k).toBeLessThan(zoomed);
    samePoint(await contentAt(page, at), before, 0.4, 'zoomed out');
  });

  test('a drag keeps tracking after returning near its start', async ({ page }) => {
    await openMockup(page);
    const at = await centre(page);
    const start = await state(page);
    await page.mouse.move(at.x, at.y); await page.mouse.down();
    await page.mouse.move(at.x + 3, at.y + 2);
    expect(await state(page)).toEqual(start); // under the 6px threshold
    await page.mouse.move(at.x + 30, at.y + 20);
    let now = await state(page);
    near(now.x, start.x + 30, 0.02); near(now.y, start.y + 20, 0.02);
    await expect(viewport(page)).toHaveClass(/is-panning/);
    await page.mouse.move(at.x + 2, at.y + 1);
    now = await state(page);
    near(now.x, start.x + 2, 0.02); near(now.y, start.y + 1, 0.02);
    await page.mouse.up();
    await expect(viewport(page)).not.toHaveClass(/is-panning/);
  });

  test('releasing outside the canvas leaves no hover pan behind', async ({ page }) => {
    await openMockup(page);
    const at = await centre(page); const r = await inner(page);
    // A captured drag released outside.
    await page.mouse.move(at.x, at.y); await page.mouse.down();
    await page.mouse.move(at.x - 40, at.y, { steps: 3 });
    await page.mouse.move(3, 3); await page.mouse.up();
    await expect(viewport(page)).not.toHaveClass(/is-panning/);
    let before = await state(page);
    await page.mouse.move(at.x, at.y); await page.mouse.move(at.x + 50, at.y + 50, { steps: 4 });
    expect(await state(page)).toEqual(before);
    // A press that leaves in one jump, before it was ever captured.
    const edge = { x: Math.ceil(r.left) + 2, y: at.y };
    await page.mouse.move(edge.x, edge.y); await page.mouse.down();
    await page.mouse.move(3, edge.y); await page.mouse.up();
    before = await state(page);
    await page.mouse.move(at.x, at.y); await page.mouse.move(at.x + 50, at.y + 50, { steps: 4 });
    expect(await state(page)).toEqual(before);
    await expect(viewport(page)).not.toHaveClass(/is-panning/);
  });

  test('panning is clamped so part of the picture stays on screen', async ({ page }) => {
    await openMockup(page);
    const r = await inner(page);
    const far = { x: Math.floor(r.left + r.w) - 3, y: Math.floor(r.top + r.h) - 3 };
    const close = { x: Math.ceil(r.left) + 3, y: Math.ceil(r.top) + 3 };
    const bounds = async () => {
      const s = await state(page);
      const keepX = Math.min(48, BOX.w * s.k / 2); const keepY = Math.min(48, BOX.h * s.k / 2);
      return { s, minX: keepX - BOX.w * s.k, maxX: s.w - keepX, minY: keepY - BOX.h * s.k, maxY: s.h - keepY };
    };
    for (let i = 0; i < 4; i++) await mouseDrag(page, close, far.x - close.x, far.y - close.y);
    let b = await bounds();
    near(b.s.x, b.maxX, 0.05, 'tx max'); near(b.s.y, b.maxY, 0.05, 'ty max');
    for (let i = 0; i < 6; i++) await mouseDrag(page, far, close.x - far.x, close.y - far.y);
    b = await bounds();
    near(b.s.x, b.minX, 0.05, 'tx min'); near(b.s.y, b.minY, 0.05, 'ty min');
  });

  test('double-click toggles between fit and a zoom around the pointer', async ({ page }) => {
    await openMockup(page);
    const opening = await state(page);
    const mid = await centre(page);
    const at = { x: mid.x + 60, y: mid.y + 40 };
    const under = await contentAt(page, at);
    await page.mouse.dblclick(at.x, at.y);
    near((await state(page)).k, Math.min(4, Math.max(1, opening.k * 2)), 0.001);
    samePoint(await contentAt(page, at), under, 0.4, 'double-click anchor');
    await page.mouse.dblclick(at.x, at.y);
    expect(await state(page)).toEqual(opening);
  });

  test('the keyboard zooms with + - 0 1', async ({ page }) => {
    await openMockup(page);
    const opening = await state(page);
    await page.keyboard.press('1'); near((await state(page)).k, 1, 0.0001);
    await page.keyboard.press('+'); near((await state(page)).k, 1.25, 0.0001);
    await page.keyboard.press('-'); near((await state(page)).k, 1, 0.0001);
    await page.keyboard.press('='); near((await state(page)).k, 1.25, 0.0001);
    await page.keyboard.press('_'); near((await state(page)).k, 1, 0.0001);
    await page.keyboard.press('0'); expect(await state(page)).toEqual(opening);
  });

  test('Tab focus cannot scroll the canvas', async ({ page }) => {
    await openMockup(page);
    const scrolled = () => viewport(page).evaluate((el) => ({ scrollTop: el.scrollTop, scrollLeft: el.scrollLeft }));
    await page.keyboard.press('1');
    for (let i = 0; i < 4; i++) await control(page, 'zoom-in').click(); // the picture now overflows the canvas
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      expect(await scrolled()).toEqual({ scrollTop: 0, scrollLeft: 0 });
    }
    // A scroll the browser makes on its own is undone too.
    await viewport(page).evaluate((el) => { el.scrollTop = 40; el.scrollLeft = 40; });
    await expect.poll(scrolled).toEqual({ scrollTop: 0, scrollLeft: 0 });
  });
});

// ============================================================================================
// 3. Touch gestures.
// ============================================================================================
test.describe('touch', () => {
  test.use({ viewport: PHONE, hasTouch: true });

  test('one finger pans', async ({ page }) => {
    await openMockup(page);
    const v = viewport(page); const at = await centre(page); const before = await state(page);
    await finger(v, 'pointerdown', 1, at.x, at.y);
    await finger(v, 'pointermove', 1, at.x + 40, at.y + 30);
    await finger(v, 'pointerup', 1, at.x + 40, at.y + 30);
    const after = await state(page);
    near(after.x, before.x + 40, 0.02); near(after.y, before.y + 30, 0.02);
    expect(after.k).toBe(before.k);
  });

  test('a pinch starts from where the fingers are, holds its midpoint and does not jump on lift', async ({ page }) => {
    await openMockup(page);
    const v = viewport(page); const { x, y } = await centre(page); const opening = await state(page);
    await finger(v, 'pointerdown', 1, x - 30, y);
    await finger(v, 'pointermove', 1, x - 26, y); // under 6px: no pan yet
    expect(await state(page)).toEqual(opening);
    await finger(v, 'pointerdown', 2, x + 30, y);
    expect(await state(page)).toEqual(opening);

    const startMid = { x: x + 2, y }; // between x - 26 and x + 30, 56px apart
    const under = await contentAt(page, startMid);
    await finger(v, 'pointermove', 1, x - 56, y);
    await finger(v, 'pointermove', 2, x + 60, y);
    let now = await state(page);
    near(now.k, opening.k * (116 / 56), 0.001, 'pinch scale');
    samePoint(await contentAt(page, startMid), under, 0.4, 'midpoint');

    // Moving both fingers together carries the picture with the midpoint.
    await finger(v, 'pointermove', 1, x - 36, y + 25);
    await finger(v, 'pointermove', 2, x + 80, y + 25);
    now = await state(page);
    near(now.k, opening.k * (116 / 56), 0.001, 'scale after moving both');
    samePoint(await contentAt(page, { x: x + 22, y: y + 25 }), under, 0.4, 'moved midpoint');

    await finger(v, 'pointerup', 2, x + 80, y + 25);
    expect(await state(page)).toEqual(now);
    await finger(v, 'pointermove', 1, x - 10, y + 60); // the finger left down does not drag
    expect(await state(page)).toEqual(now);
    await finger(v, 'pointerup', 1, x - 10, y + 60);
    expect(await state(page)).toEqual(now);

    await finger(v, 'pointerdown', 1, x, y); // and a fresh finger pans again
    await finger(v, 'pointermove', 1, x - 30, y - 20);
    await finger(v, 'pointerup', 1, x - 30, y - 20);
    near((await state(page)).x, now.x - 30, 0.02);
  });

  test('a pinch at a pan bound does not slip', async ({ page }) => {
    await openMockup(page);
    const v = viewport(page); const r = await inner(page); const { y } = await centre(page);
    for (let i = 0; i < 3; i++) { // push the picture to the right-hand bound
      await finger(v, 'pointerdown', 1, r.left + 10, y);
      await finger(v, 'pointermove', 1, r.left + r.w - 10, y);
      await finger(v, 'pointerup', 1, r.left + r.w - 10, y);
    }
    const bound = await state(page);
    near(bound.x, bound.w - 48, 0.05, 'at the bound');
    // Fingers 100px apart, their midpoint 20px left of the picture's left edge. Moving the left finger
    // 50px outwards scales about the midpoint (past the bound on its own) and moves it left (back inside),
    // so clamping between the two halves would slip by 10px.
    const mid = r.left + bound.x - 20;
    const under = await contentAt(page, { x: mid, y });
    await finger(v, 'pointerdown', 1, mid - 50, y);
    await finger(v, 'pointerdown', 2, mid + 50, y);
    await finger(v, 'pointermove', 1, mid - 100, y);
    const after = await state(page);
    near(after.k, bound.k * 1.5, 0.001);
    near(after.x, bound.x - 15, 0.1, 'tx after the pinch');
    samePoint(await contentAt(page, { x: mid - 25, y }), under, 0.4, 'anchored point');
    await finger(v, 'pointerup', 1, mid - 100, y);
    await finger(v, 'pointerup', 2, mid + 50, y);
  });

  test('a pinch in spot mode leaves the pin alone, and the next tap moves it', async ({ page }) => {
    await openMockup(page);
    await startSpot(page);
    const { x, y } = await centre(page);
    await page.touchscreen.tap(x, y);
    await expect(page.locator('.spot-pin')).toBeVisible();
    const pin = await pinStyle(page);
    const before = await state(page);

    const layer = page.locator('.spot-layer');
    await finger(layer, 'pointerdown', 11, x - 30, y);
    await finger(layer, 'pointerdown', 12, x + 30, y);
    await finger(layer, 'pointermove', 11, x - 60, y + 10);
    await finger(layer, 'pointermove', 12, x + 60, y + 10);
    await finger(layer, 'pointerup', 11, x - 60, y + 10);
    await finger(layer, 'pointerup', 12, x + 60, y + 10);
    // A click trailing the pinch is swallowed.
    await layer.dispatchEvent('click', { clientX: x - 60, clientY: y + 10 });
    expect((await state(page)).k).toBeGreaterThan(before.k);
    await expect(page.locator('.spot-pin')).toBeVisible();
    expect(await pinStyle(page)).toEqual(pin);

    await page.touchscreen.tap(x + 25, y + 35);
    await expect.poll(() => pinStyle(page)).not.toEqual(pin);
    samePoint(await pinCentre(page), { x: x + 25, y: y + 35 }, 2, 'moved pin');
  });

  test('a trusted two-finger pinch zooms about its midpoint without jumping on lift', async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP touch dispatch is Chromium-only');
    await openMockup(page);
    await startSpot(page);
    const { x, y } = await centre(page);
    await page.touchscreen.tap(x, y);
    await expect(page.locator('.spot-pin')).toBeVisible();
    const pin = await pinStyle(page);
    await page.evaluate(() => { window.__ups = 0; window.addEventListener('pointerup', () => { window.__ups += 1; }); });

    const cdp = await context.newCDPSession(page);
    const send = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
    const left = (px) => ({ id: 1, x: px, y }); const right = (px) => ({ id: 2, x: px, y });
    const before = await state(page);
    const under = await contentAt(page, { x, y });
    await send('touchStart', [left(x - 30)]);
    await send('touchStart', [left(x - 30), right(x + 30)]);
    for (const spread of [40, 50, 60]) await send('touchMove', [left(x - spread), right(x + spread)]);
    await expect.poll(async () => (await state(page)).k).toBeGreaterThan(before.k * 1.9);
    near((await state(page)).k, before.k * 2, 0.05, 'trusted pinch scale');
    samePoint(await contentAt(page, { x, y }), under, 1.5, 'trusted midpoint');

    const pinched = await state(page);
    await send('touchEnd', [right(x + 60)]); // one finger lifts
    await expect.poll(() => page.evaluate(() => window.__ups)).toBe(1);
    expect(await state(page)).toEqual(pinched);
    await send('touchEnd', []);
    await expect.poll(() => page.evaluate(() => window.__ups)).toBe(2);
    expect(await state(page)).toEqual(pinched);
    await cdp.detach();

    expect(await pinStyle(page)).toEqual(pin);
    await page.touchscreen.tap(x + 20, y + 30);
    await expect.poll(() => pinStyle(page)).not.toEqual(pin);
  });
});

// ============================================================================================
// 4. Spot comments at any zoom.
// ============================================================================================
for (const [device, size, hasTouch, verb] of [
  ['desktop mouse', DESKTOP, false, 'Click'],
  ['phone touch', PHONE, true, 'Tap'],
]) {
  test.describe(`spot comments, ${device}`, () => {
    test.use({ viewport: size, hasTouch });
    const press = (page, p) => (hasTouch ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));

    for (const zoom of ['below 100%', 'about 200%']) {
      test(`places the pin and sends design coordinates at ${zoom}`, async ({ page }) => {
        await openMockup(page);
        const bodies = [];
        await page.route('**/messages', async (route) => { bodies.push(route.request().postDataJSON()); await route.continue(); });
        await startSpot(page);
        await expect(page.locator('.picture-hint')).toHaveText(`${verb} or drag to mark a spot or area`);
        expect((await page.locator('.spot-text').boundingBox()).height).toBeLessThanOrEqual(60);
        if (zoom === 'about 200%') {
          await page.keyboard.press('1');
          for (let i = 0; i < 3; i++) await page.keyboard.press('+');
          near((await state(page)).k, 1.953125, 0.001);
        } else expect((await state(page)).k).toBeLessThan(1);
        const k = (await state(page)).k;
        const mid = await centre(page);
        const at = { x: mid.x + 23, y: mid.y - 31 };
        const want = await designAt(page, at);
        const canvas = await viewport(page).boundingBox(); const held = await state(page);

        await press(page, at);
        await expect(page.locator('.spot-pin')).toBeVisible();
        await expect(page.locator('.picture-hint')).toHaveText(`${verb} or drag to move the selection`);
        await settled(page);
        // The first pin neither resizes the canvas nor shifts the picture.
        expect(await viewport(page).boundingBox()).toEqual(canvas);
        expect(await state(page)).toEqual(held);
        samePoint(await pinCentre(page), at, k / 2 + 1, 'pin centre');

        await page.locator('.spot-text').fill('Here');
        await page.locator('.spot-box').getByRole('button', { name: 'Send' }).click();
        await expect.poll(() => bodies.length).toBe(1);
        const sent = /at x=(\d+), y=(\d+): Here$/.exec(bodies[0].text);
        expect(sent, bodies[0].text).not.toBeNull();
        near(Number(sent[1]), want.x, 1, 'sent x'); near(Number(sent[2]), want.y, 1, 'sent y');
      });
    }

    test('spot drag selects a rectangle without panning; Cancel and double-click', async ({ page, context, browserName }) => {
      await openMockup(page); await startSpot(page); await control(page, 'zoom-in').click();
      const at = await centre(page); const before = await state(page);
      if (!hasTouch) await mouseDrag(page, at, 40, 30);
      else if (browserName === 'chromium') {
        const cdp = await context.newCDPSession(page);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: at.x, y: at.y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ id: 1, x: at.x+40, y: at.y+30 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await cdp.detach();
      } else {
        const layer = page.locator('.spot-layer');
        await finger(layer, 'pointerdown', 1, at.x, at.y); await finger(layer, 'pointermove', 1, at.x+40, at.y+30); await finger(layer, 'pointerup', 1, at.x+40, at.y+30);
      }
      await expect(page.locator('.spot-rect')).toBeVisible(); await expect(page.locator('.spot-pin')).toBeHidden(); expect(await state(page)).toEqual(before);
      const zoom = (await state(page)).k;
      if (hasTouch) await viewport(page).dispatchEvent('dblclick', { clientX: at.x, clientY: at.y }); else await page.mouse.dblclick(at.x, at.y);
      expect((await state(page)).k).toBe(zoom);
      await page.getByRole('button', { name: 'Cancel spot comment' }).click(); await expect(page.locator('.spot-rect')).toBeHidden();
    });

  });
}

test.describe('spot comment with the soft keyboard up', () => {
  test.use({ viewport: PHONE, hasTouch: true });

  test('the composer stays below the canvas and the page scrolls to Send and Cancel', async ({ page }) => {
    await openMockup(page);
    await startSpot(page);
    const at = await centre(page);
    await page.touchscreen.tap(at.x, at.y);
    await page.locator('.spot-text').fill('Typing');

    const sheet = page.locator('.picture-page');
    await sheet.evaluate((el) => el.style.setProperty('--picture-vh', '360px'));
    await settled(page);
    await expect(page.locator('.spot-box')).toHaveCSS('position', 'static');
    const canvas = await viewport(page).boundingBox();
    const composer = await page.locator('.spot-box').boundingBox();
    expect(canvas.height).toBeGreaterThanOrEqual(120);
    expect(composer.y).toBeGreaterThanOrEqual(canvas.y + canvas.height - 0.5);
    expect(await sheet.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);

    await sheet.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    expect(await sheet.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    const visible = await sheet.boundingBox();
    for (const name of ['Send', 'Cancel']) {
      const b = await page.locator('.spot-box').getByRole('button', { name, exact: true }).boundingBox();
      expect(b.y, name).toBeGreaterThanOrEqual(visible.y - 0.5);
      expect(b.y + b.height, name).toBeLessThanOrEqual(visible.y + visible.height + 0.5);
    }
    // Scrolled down, the composer still does not cover the canvas.
    const scrolledCanvas = await viewport(page).boundingBox();
    expect((await page.locator('.spot-box').boundingBox()).y).toBeGreaterThanOrEqual(scrolledCanvas.y + scrolledCanvas.height - 0.5);

    // A real visual-viewport resize drives the same height through picture.js.
    await page.setViewportSize({ width: PHONE.width, height: 420 });
    await expect.poll(() => sheet.evaluate((el) => el.style.getPropertyValue('--picture-vh'))).toBe('420px');
  });
});

// ============================================================================================
// 5. Screenshots.
// ============================================================================================
test.describe('screenshot', () => {
  test.use({ viewport: PHONE });

  test('opens fitted, zooms past 100%, pans, centers, and downloads the original', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const dir = path.join(ctx.machine.uploadsDir, made.id); await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, '1-wide.png'); const png = solid(1200, 300); await fs.writeFile(file, png);
    const card = await ctx.post(made.id, { kind: 'image', path: file, title: 'Wide screenshot' });
    await openPicture(page, { made, card }, '&view=image');
    const img = page.locator('#picture img.picture-shot');
    await expect.poll(() => img.evaluate((n) => n.complete && n.naturalWidth)).toBe(1200);
    await expect(control(page, 'zoom-in')).toBeEnabled();
    await expect(page.locator('#download')).toBeVisible();
    await settled(page);
    const opening = await expectFitted(page, 1200, 300);

    const download = page.locator('#download');
    const href = await download.getAttribute('href');
    expect(href).toContain(`/threads/${made.id}/files/`);

    await control(page, 'zoom-reset').click();
    near((await state(page)).k, 1, 0.0001);
    near(await img.evaluate((n) => n.getBoundingClientRect().width), 1200, 0.5);
    await control(page, 'zoom-in').click();
    expect((await state(page)).k).toBeGreaterThan(1);

    const before = await state(page);
    await mouseDrag(page, await centre(page), 40, 30);
    const panned = await state(page);
    near(panned.x, before.x + 40, 0.02); near(panned.y, before.y + 30, 0.02);

    await page.getByRole('button', { name: 'Center / Fit' }).click();
    expect(await state(page)).toEqual(opening);

    await expect(download).toHaveAttribute('href', href);
    const got = await download.evaluate(async (n) => { const res = await fetch(n.href); return { status: res.status, bytes: (await res.arrayBuffer()).byteLength }; });
    expect(got).toEqual({ status: 200, bytes: png.length });
  });
});

// ============================================================================================
// 6. The graph viewer's Center button.
// ============================================================================================
test.describe('graph viewer', () => {
  test.use({ viewport: DESKTOP });

  for (const where of ['directly', 'on the picture page']) {
    test(`Center restores the opening view ${where}`, async ({ page }) => {
      const seeded = await seed('graph');
      let view = page;
      if (where === 'directly') await page.goto(`${ctx.server.url}/?path=${encodeURIComponent(path.join(seeded.dir, 'flow.json'))}`);
      else {
        await openPicture(page, seeded);
        view = page.frameLocator('#picture iframe.picture-frame');
        await expect(page.locator('#picture-toolbar')).toBeHidden();
      }
      const svg = view.locator('svg#canvas');
      const root = view.locator('svg#canvas > g').first();
      await expect(root.locator('g.node[data-id="only"]')).toBeVisible();
      await expect(svg).toHaveAttribute('data-zoom', '1');
      await settled(page);
      const parse = async () => {
        const m = /^translate\(([-\d.e]+),([-\d.e]+)\) scale\(([-\d.e]+)\)$/.exec(await root.getAttribute('transform'));
        return { x: Number(m[1]), y: Number(m[2]), k: Number(m[3]) };
      };
      const opening = await root.getAttribute('transform'); // as fitToView() left it on load

      await view.locator('#zoom-in').click();
      const zoomed = await parse();
      expect(zoomed.k).toBeGreaterThan(1);
      const box = await svg.boundingBox();
      await page.mouse.move(box.x + 40, box.y + box.height - 40);
      await page.mouse.down({ button: 'middle' });
      await page.mouse.move(box.x + 110, box.y + box.height - 90, { steps: 4 });
      await page.mouse.up({ button: 'middle' });
      const panned = await parse();
      expect(panned.k).toBe(zoomed.k);
      near(panned.x, zoomed.x + 70, 0.5, 'pan x'); near(panned.y, zoomed.y - 50, 0.5, 'pan y');

      await view.locator('#zoom-center').click();
      await expect(root).toHaveAttribute('transform', opening);
      await expect(svg).toHaveAttribute('data-zoom', '1');
    });
  }
});

// ============================================================================================
// 7. Forms and plain HTML get no toolbar.
// ============================================================================================
for (const format of ['form', 'html']) {
  test(`a ${format} artifact renders as before, with no zoom toolbar`, async ({ page }) => {
    await openPicture(page, await seed(format));
    if (format === 'form') await expect(page.locator('#picture .diagram-form')).toContainText('A form');
    else {
      await expect(page.locator('#picture iframe.picture-frame')).toHaveAttribute('sandbox', '');
      await expect(page.frameLocator('#picture iframe.picture-frame').locator('#proof')).toHaveText('Home');
    }
    await expect(page.locator('#picture-toolbar')).toBeHidden();
    await expect(page.locator('.picture-viewport')).toHaveCount(0);
    await expect(page.locator('#picture')).not.toHaveClass(/is-viewport/);

    // On a phone the page keeps its plain layout: no viewport styles, Download at the bar's right edge.
    await page.setViewportSize(PHONE);
    await settled(page);
    await expect(page.locator('.picture-page')).not.toHaveClass(/has-viewport/);
    await expect(page.locator('#download')).toBeVisible();
    const bar = await page.locator('.picture-bar').boundingBox();
    const download = await page.locator('#download').boundingBox();
    near(download.x + download.width, bar.x + bar.width, 2, 'Download right edge');
  });
}

// ============================================================================================
// 8. Only pages with a zoom viewport follow the visual viewport.
// ============================================================================================
test.describe('visual viewport shrink', () => {
  test.use({ viewport: PHONE, hasTouch: true });

  // Records visualViewport resizes; registered after picture.js's own listener, so it has run by then.
  const watch = (page) => page.evaluate(() => { window.__resizes = 0; window.visualViewport.addEventListener('resize', () => { window.__resizes += 1; }); });
  const sheetVar = (page) => page.locator('.picture-page').evaluate((el) => el.style.getPropertyValue('--picture-vh'));
  const bodyHeight = (page) => page.locator('#picture').evaluate((el) => el.offsetHeight);
  // A resize event everywhere; in Chromium also a real page-scale pinch that shrinks the visual viewport.
  async function shrink(page, context, browserName) {
    await watch(page);
    await page.evaluate(() => window.visualViewport.dispatchEvent(new Event('resize')));
    if (browserName !== 'chromium') return;
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setPageScaleFactor', { pageScaleFactor: 4 });
    await expect.poll(() => page.evaluate(() => window.visualViewport.height)).toBeLessThan(PHONE.height / 2);
    await expect.poll(() => page.evaluate(() => window.__resizes)).toBeGreaterThan(1);
    await settled(page);
  }

  for (const format of ['form', 'html', 'graph']) {
    test(`a ${format} picture keeps its full height`, async ({ page, context, browserName }) => {
      await openPicture(page, await seed(format));
      if (format === 'form') await expect(page.locator('#picture .diagram-form')).toContainText('A form');
      else await expect(page.frameLocator('#picture iframe.picture-frame').locator(format === 'html' ? '#proof' : 'svg#canvas g.node')).toBeVisible();
      await expect(page.locator('#download')).toBeVisible();
      await settled(page);
      const height = await bodyHeight(page);
      near(height, 724, 2, '#picture height');

      await shrink(page, context, browserName);
      expect(await sheetVar(page)).toBe('');
      expect(await bodyHeight(page)).toBe(height);
    });
  }

  test('a mockup spot comment still follows it and scrolls', async ({ page, context, browserName }) => {
    await openMockup(page);
    await startSpot(page);
    const at = await centre(page);
    await page.touchscreen.tap(at.x, at.y);
    await expect(page.locator('.spot-pin')).toBeVisible();

    await shrink(page, context, browserName);
    const visual = await page.evaluate(() => window.visualViewport.height);
    near(parseFloat(await sheetVar(page)), visual, 0.5, '--picture-vh');
    if (browserName !== 'chromium') return;
    const sheet = page.locator('.picture-page');
    expect(await sheet.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeGreaterThan(0);
    await sheet.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    expect(await sheet.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  });
});

test.describe('spot mode pan escapes', () => {
  test.use({ viewport: DESKTOP });
  test('background, Space with focused Cancel, and middle button pan without marking', async ({ page }) => {
    await openMockup(page);
    let before = await state(page);
    await page.getByRole('button', { name: 'Zoom in' }).focus(); await page.keyboard.press('Space');
    expect((await state(page)).k).toBeGreaterThan(before.k);
    await startSpot(page);
    const v = await viewport(page).boundingBox(); const background = { x: v.x+20, y: v.y+v.height/2 };
    before = await state(page); await mouseDrag(page, background, 30, 20); expect((await state(page)).x).not.toBe(before.x);
    await page.getByRole('button', { name: 'Cancel spot comment' }).focus(); await page.keyboard.down('Space');
    before = await state(page); await mouseDrag(page, await centre(page), 30, 20); expect((await state(page)).x).not.toBe(before.x);
    await page.locator('.spot-text').evaluate(el => { el.disabled = false; el.focus(); }); await page.keyboard.up('Space');
    await page.locator('.spot-text').evaluate(el => el.blur());
    await page.evaluate(() => { window.__middle = []; for (const type of ['pointerdown','mousedown','auxclick']) document.addEventListener(type, e => { if (e.button === 1) setTimeout(() => window.__middle.push([type, e.defaultPrevented]), 0); }, true); });
    const at = await centre(page); before = await state(page);
    await page.mouse.move(at.x,at.y); await page.mouse.down({ button: 'middle' }); await page.mouse.move(at.x+35,at.y+25, { steps: 4 }); await page.mouse.up({ button: 'middle' });
    expect((await state(page)).x).not.toBe(before.x);
    await expect.poll(() => page.evaluate(() => window.__middle.length)).toBeGreaterThanOrEqual(2);
    expect(await page.evaluate(() => window.__middle.every(([, prevented]) => prevented))).toBe(true);
    for (const type of ['mousedown', 'auxclick']) expect(await viewport(page).evaluate((el, type) => !el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 1 })), type)).toBe(true);
    await expect(page.locator('.spot-pin')).toBeHidden(); await expect(page.locator('.spot-rect')).toBeHidden(); await expect(page.locator('.spot-layer')).toBeVisible();
  });
});

test.describe('spot pinch takeover', () => {
  test.use({ viewport: DESKTOP, hasTouch: true });
  for (const backgroundFirst of [false, true]) test(`pinch cancels selection, background first ${backgroundFirst}`, async ({ page }) => {
    await openMockup(page); await startSpot(page);
    const at = await centre(page); const v = await viewport(page).boundingBox(); const layer = page.locator('.spot-layer');
    const first = backgroundFirst ? { x: v.x+20, y: at.y } : { x: at.x-30, y: at.y };
    const second = { x: at.x+30, y: at.y }; const before = await state(page);
    await finger(backgroundFirst ? viewport(page) : layer, 'pointerdown', 1, first.x, first.y);
    if (!backgroundFirst) { await finger(layer, 'pointermove', 1, first.x-10, first.y-10); await expect(page.locator('.spot-rect')).toBeVisible(); }
    await finger(layer, 'pointerdown', 2, second.x, second.y);
    await finger(layer, 'pointermove', 2, second.x+60, second.y);
    await finger(layer, 'pointerup', 2, second.x+60, second.y); await finger(viewport(page), 'pointerup', 1, first.x, first.y);
    expect((await state(page)).k).toBeGreaterThan(before.k); await expect(page.locator('.spot-pin')).toBeHidden(); await expect(page.locator('.spot-rect')).toBeHidden();
  });
});

// ============================================================================================
// Mockups popup: the exact original route (T2 remediation 1).
// ============================================================================================
async function seedGallery() {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'screen1.html'), '<body style="margin:0"><h1 id="screen">Screen 1</h1></body>');
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  const card = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'screen1', title: 'Screen 1', format: 'mockup', width: 390, height: 260 });
  await ctx.patch(made.id, (t) => {
    t.gallery = { versions: [{ id: 'v1', label: null, origin: 'publication', result_id: 'r1', created_at: new Date().toISOString(), members: [card.id] }], current: 'v1', publications: {}, recoveries: {}, warning: null };
  });
  return { made, card };
}

test.describe('mockups popup: unavailable original', () => {
  test.use({ viewport: DESKTOP });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  // The popup rechecks its exact route on its own timer (15 s). Under a fake clock, advance it until that route's fetch is actually
  // answered and return the status, so every step waits on a real probe response instead of a guessed poll time.
  const ORIGIN = /\/mockups\/[^/]+\/html$/;
  async function nextProbe(page) {
    for (let i = 0; i < 20; i++) {
      const seen = page.waitForResponse((r) => ORIGIN.test(new URL(r.url()).pathname) && r.request().resourceType() === 'fetch', { timeout: 1500 }).catch(() => null);
      await page.clock.runFor(16000);
      const r = await seen;
      if (r) { await page.evaluate(() => 0); return r.status(); } // the round trip lets the popup finish handling that answer
    }
    throw new Error('the popup never probed its exact route');
  }
  async function openDraft(page, made) {
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
    const o = page.locator('.mo-dialog');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 1');
    await o.getByRole('button', { name: 'Comment on a spot' }).click();
    await o.getByRole('button', { name: 'Place pin at center' }).click();
    await o.locator('.spot-text').fill('Keep me');
    return o;
  }
  test('an open original that goes 404 stays unavailable through a 503 and returns only on a 200', async ({ page }) => {
    const { made } = await seedGallery();
    let status = 200;
    await page.clock.install();
    await page.route(ORIGIN, async (route) => { if (status === 200) await route.continue(); else await route.fulfill({ status, body: 'x' }); });
    const o = await openDraft(page, made);
    status = 404; expect(await nextProbe(page)).toBe(404);
    await expect(o.locator('.mp-veil')).toBeVisible();
    await expect(o.locator('.spot-box').getByRole('button', { name: 'Send' })).toBeDisabled();
    status = 503; expect(await nextProbe(page)).toBe(503); expect(await nextProbe(page)).toBe(503);
    await expect(o.locator('.mp-veil')).toBeVisible();
    await expect(o.locator('.mo-name')).toHaveText('Screen 1');
    await expect(o.locator('.spot-text')).toHaveValue('Keep me');
    await expect(o.locator('.spot-box').getByRole('button', { name: 'Send' })).toBeDisabled();
    status = 200; expect(await nextProbe(page)).toBe(200);
    await expect(o.locator('.mp-veil')).toBeHidden();
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 1');
    await expect(o.locator('.spot-text')).toHaveValue('Keep me');
    await expect(o.locator('.spot-box').getByRole('button', { name: 'Send' })).toBeEnabled();
  });
  test('real 304 chat polls do not stop the exact route recheck; the 404 shows the veil with the draft kept and no new chat render', async ({ page }) => {
    test.setTimeout(90000); // real time: the popup's recheck interval is 15 s and the polls are the page's own
    const { made } = await seedGallery();
    let gone = false;
    const chat = [];
    page.on('response', (r) => { if (isChatPoll(new URL(r.url()), made.id)) chat.push(r.status()); });
    await page.route(ORIGIN, async (route) => { if (gone) await route.fulfill({ status: 404, body: 'gone' }); else await route.continue(); });
    const o = await openDraft(page, made);
    // Let the thread settle until its polls are unchanged (304), so no render can come from a changed chat.
    await expect.poll(() => chat.length >= 3 && chat.slice(-3).every((c) => c === 304), { timeout: 30000 }).toBe(true);
    await page.evaluate(() => { window.__chatMutations = 0; new MutationObserver((l) => { window.__chatMutations += l.filter((m) => !(m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest('.gallery')).length; }).observe(document.getElementById('chat'), { subtree: true, childList: true, attributes: true, characterData: true }); });
    const from = chat.length; gone = true;
    const probe = await page.waitForResponse((r) => ORIGIN.test(new URL(r.url()).pathname) && r.request().resourceType() === 'fetch', { timeout: 30000 });
    expect(probe.status()).toBe(404);
    await expect(o.locator('.mp-veil')).toBeVisible();
    expect(chat.length - from).toBeGreaterThan(0);
    expect(chat.slice(from).every((c) => c === 304)).toBe(true);
    await expect(o.locator('.mp-veil')).toBeVisible();
    await expect(o.locator('.mo-name')).toHaveText('Screen 1');
    await expect(o.locator('.spot-text')).toHaveValue('Keep me');
    await expect(o.locator('.spot-box').getByRole('button', { name: 'Send' })).toBeDisabled();
    await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
    await expect(o.locator('.spot-box').getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled();
    await o.getByRole('button', { name: 'Files' }).click();
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true');
    await expect(o.locator('.mo-dl-png')).toBeDisabled();
    expect(await page.evaluate(() => window.__chatMutations)).toBe(0);
  });
  test('a 404 on the exact original keeps the name and draft and disables Send, Move pin, HTML and PNG; a normal original stays usable', async ({ page }) => {
    const { made, card } = await seedGallery();
    let htmlHits = 0; let gone = false; let failing = 0;
    await page.route(/\/mockups\/[^/]+\/html$/, async (route) => { htmlHits += 1; if (gone) await route.fulfill({ status: failing || 404, body: 'gone' }); else await route.continue(); });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const open = () => page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
    const o = page.locator('.mo-dialog');
    await open();
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 1');
    expect(await o.locator('iframe').getAttribute('sandbox')).toBe('');
    await expect(o.locator('.mo-name')).toHaveText('Screen 1');
    // A draft, then close.
    await o.getByRole('button', { name: 'Comment on a spot' }).click();
    await o.getByRole('button', { name: 'Place pin at center' }).click();
    await o.locator('.spot-text').fill('Keep me');
    await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
    // The original is gone while its card stays listed.
    gone = true;
    await open();
    await expect(o.locator('.mp-veil')).toBeVisible();
    await expect(o.locator('.mo-name')).toHaveText('Screen 1');
    await expect(o.locator('.spot-text')).toHaveValue('Keep me');
    await expect(o.locator('.spot-box').getByRole('button', { name: 'Send' })).toBeDisabled();
    await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
    await o.getByRole('button', { name: 'Files' }).click();
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true');
    await expect(o.locator('.mo-dl-png')).toBeDisabled();
    // Unchanged polls inside the trust window fetch nothing more.
    const hits = htmlHits; await page.waitForTimeout(2500);
    expect(htmlHits).toBe(hits);
    // A 503 on reopening cannot revive an original already confirmed gone.
    await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
    failing = 503;
    await open();
    await expect(o.locator('.mp-veil')).toBeVisible();
    await expect(o.locator('.spot-text')).toHaveValue('Keep me');
    await expect(o.locator('.spot-box').getByRole('button', { name: 'Send' })).toBeDisabled();
    await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
    await o.getByRole('button', { name: 'Files' }).click();
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true');
    await expect(o.locator('.mo-dl-png')).toBeDisabled();
    // It comes back: only a confirmed success draws it again.
    await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
    gone = false;
    await open();
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 1');
    await expect(o.locator('.mp-veil')).toBeHidden();
    await expect(o.locator('.spot-text')).toHaveValue('Keep me');
    await expect(o.locator('.spot-box').getByRole('button', { name: 'Send' })).toBeEnabled();
  });
});

test.describe('mockups popup: comparison draft after the exact route is gone', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a draft on a bound comparison original reopens read-only, tied to the screen and unavailable, after a 404', async ({ page }) => {
    const { made } = await seed();
    const dir = path.join(ctx.machine.uploadsDir, made.id); await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, '1-shot.png'); await fs.writeFile(file, solid(10, 10));
    const card = await ctx.post(made.id, { kind: 'image', path: file, title: 'Home screen', mockup: { graph: 'home', width: 390, height: 844 } });
    const size = { width: 390, height: 844 };
    const comparison = { id: 'group', byline: 'Verifier · build check', summary: 'Matches.', entries: [{ id: 'e0', name: 'Today', status: 'matches', gap_count: 0, note: '',
      built: { card, ...size, availability: 'available' }, mockup: { member: 'same', file: 'docs/plans/historical/artifacts/thread-v3.html', ...size, availability: 'available' } }] };
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const headers = { ...route.request().headers() }; delete headers['if-none-match'];
      const response = await route.fetch({ headers }); const json = await response.json();
      json.page.rows = json.page.rows.filter((row) => row.card_id !== card.id).concat([{ key: 'comparison:group', comparison, at: new Date().toISOString() }]);
      json.page.revision = `${json.page.revision}:${JSON.stringify(comparison)}`;
      const out = { ...response.headers() }; delete out.etag; delete out['content-length']; delete out['content-encoding'];
      await route.fulfill({ status: response.status(), headers: out, json });
    });
    let status = 200;
    await page.route('**/comparison/group/*/mockup', (route) => status === 200
      ? route.fulfill({ contentType: 'text/html', body: '<body style="margin:0;background:white"><h1 id="proof">Exact mockup</h1></body>' })
      : route.fulfill({ status }));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const group = page.locator('[data-key="comparison:group"]');
    const open = () => group.getByRole('link', { name: 'Open full size — Mockup' }).click();
    const o = page.locator('.mo-dialog');
    await open();
    await expect(page.frameLocator('.mo-dialog iframe').locator('#proof')).toBeVisible();
    await o.getByRole('button', { name: 'Comment on a spot' }).click();
    await o.getByRole('button', { name: 'Place pin at center' }).click();
    await o.locator('.spot-text').fill('Comparison draft');
    await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
    status = 404;
    await open();
    await expect(o.locator('.mp-veil')).toBeVisible();
    await expect(o.locator('.mo-title')).toHaveText('Today');
    await expect(o.locator('.spot-text')).toHaveValue('Comparison draft'); await expect(o.locator('.spot-text')).toHaveAttribute('readonly', '');
    await expect(o.locator('.spot-pin')).toBeVisible();
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled();
    await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
    await expect(o.locator('.spot-box').getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled();
    await o.locator('.mo-files').click();
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true');
    await expect(o.locator('.mo-dl-png')).toBeDisabled();
  });
});

// ---- Mockups popup, remediation 2 (T6): a retracted legacy original, a bound comparison that goes 404, Space-drag while placing ----
async function seedLegacyPair() {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs');
  await fs.mkdir(dir, { recursive: true });
  const cards = [];
  for (const [i, title] of ['Screen 1', 'Screen 2'].entries()) {
    await fs.writeFile(path.join(dir, `screen${i + 1}.html`), `<body style="margin:0"><h1 id="screen" style="margin:0">${title}</h1></body>`);
  }
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  for (const [i, title] of ['Screen 1', 'Screen 2'].entries()) cards.push(await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: `screen${i + 1}`, title, format: 'mockup', width: 390, height: 260 }));
  return { made, cards };
}

test.describe('mockups popup: a retracted legacy original', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test('a zoomed Earlier-mockups original retracted by a real poll stays selected and unavailable with its pin and draft; its neighbor is only chosen by the reader', async ({ page }) => {
    test.setTimeout(90000);
    const { made, cards } = await seedLegacyPair();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
    const o = page.locator('.mo-dialog');
    await expect(o.locator('.mg-eyebrow').first()).toHaveText('Earlier mockups');
    await expect(o.locator('.mg-item')).toHaveCount(2);
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 1');
    await o.getByRole('button', { name: 'Zoom in' }).click(); await o.getByRole('button', { name: 'Zoom in' }).click(); await settled(page);
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await settled(page);
    await o.getByRole('button', { name: 'Place pin at center' }).click();
    await o.locator('.spot-text').fill('Keep me');
    const before = { state: await state(page), pin: await o.locator('.spot-pin').boundingBox() };
    expect(before.state.k).toBeGreaterThan(1);
    await ctx.patch(made.id, (t) => { t.cards.find((card) => card.id === cards[0].id).retracted_at = new Date().toISOString(); });
    await expect(o.locator('.mp-veil')).toBeVisible({ timeout: 30000 });
    await expect(o.locator('.mg-item[aria-current="true"]')).toHaveCount(1);
    await expect(o.locator('.mg-item[aria-current="true"]')).toHaveText(/Screen 1|Unavailable screen/);
    await expect(o.locator('.mg-item')).toHaveCount(2); // the retracted original keeps its place beside its neighbor
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 1'); // never the neighbor under this draft
    await expect(o.locator('.spot-text')).toHaveValue('Keep me');
    expect(await state(page)).toEqual(before.state); expect(await o.locator('.spot-pin').boundingBox()).toEqual(before.pin);
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled();
    await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
    await o.locator('.mo-files').click();
    await expect(o.locator('.mo-dl-png')).toBeDisabled(); await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true');
    // The reader's own choice still works: the neighbor opens at its own fit, without the draft.
    await o.locator('.mg-item').filter({ hasText: 'Screen 2' }).click();
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 2');
    await expect(o.locator('.mp-veil')).toBeHidden();
    await expect(o.locator('.spot-text')).toBeHidden();
    await expect(o.locator('.mg-item')).toHaveCount(1); // with no draft left to keep, the retracted original leaves the list
    await o.getByRole('button', { name: 'Version history' }).click();
    await expect(o.locator('.mo-history-item[data-version="earlier"]')).toHaveCount(1);
  });
});

test.describe('mockups popup: a bound comparison original that goes 404', () => {
  test.use({ viewport: { width: 1440, height: 900 } });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  const EXACT = /\/comparison\/group\/[^/]+\/mockup$/;
  async function comparisonWorld(page) {
    const { made } = await seed();
    const dir = path.join(ctx.machine.uploadsDir, made.id); await fs.mkdir(dir, { recursive: true });
    const file = path.join(dir, '1-shot.png'); await fs.writeFile(file, solid(10, 10));
    const card = await ctx.post(made.id, { kind: 'image', path: file, title: 'Home screen', mockup: { graph: 'home', width: 390, height: 844 } });
    const size = { width: 390, height: 844 };
    const world = { made, availability: 'available', status: 200, hold: null, fresh: false, inflight: 0, chat: [], exact: [] };
    const comparison = () => ({ id: 'group', byline: 'Verifier · build check', summary: 'Matches.', entries: [{ id: 'e0', name: 'Today', status: 'matches', gap_count: 0, note: '',
      built: { card, ...size, availability: 'available' }, mockup: { member: 'same', file: 'docs/plans/historical/artifacts/thread-v3.html', ...size, availability: world.availability } }] });
    // The page's own conditional polls are kept: an unchanged poll answers 304 and the thread does not render.
    await page.route((url) => url.pathname.endsWith(`/api/threads/${made.id}/chat`), async (route) => {
      const poll = isChatPoll(new URL(route.request().url()), made.id);
      const headers = { ...route.request().headers() }; if (world.fresh) delete headers['if-none-match'];
      const response = await route.fetch({ headers });
      if (poll) world.chat.push(response.status());
      if (response.status() === 304) { await route.fulfill({ response }); return; }
      const json = await response.json(); const c = comparison();
      if (!json.page) { await route.fulfill({ response, json }); return; }
      json.page.rows = json.page.rows.filter((row) => row.card_id !== card.id).concat([{ key: 'comparison:group', comparison: c, at: '2026-01-01T00:00:00.000Z' }]);
      json.page.revision = `${json.page.revision}:${JSON.stringify(c)}`;
      const out = { ...response.headers() }; delete out['content-length']; delete out['content-encoding'];
      await route.fulfill({ status: 200, headers: out, json });
    });
    await page.route('**/comparison/group/*/mockup', async (route) => {
      world.exact.push(world.status); world.inflight += 1;
      if (world.hold) { const h = world.hold; world.hold = null; h.started(); await h.release; }
      if (world.status === 200) await route.fulfill({ contentType: 'text/html', body: '<body style="margin:0;background:white"><h1 id="proof">Exact mockup</h1></body>' });
      else await route.fulfill({ status: world.status });
      world.inflight -= 1;
    });
    return world;
  }
  async function openDraft(page, world) {
    await page.goto(`${ctx.server.url}/app/thread?id=${world.made.id}`);
    const group = page.locator('[data-key="comparison:group"]');
    await group.getByRole('link', { name: 'Open full size — Mockup' }).click();
    const o = page.locator('.mo-dialog');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#proof')).toBeVisible();
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await settled(page);
    await o.getByRole('button', { name: 'Place pin at center' }).click();
    await o.locator('.spot-text').fill('Comparison draft');
    return { o, group };
  }
  // Under the fake clock, advance the popup's bounded 15 s check until its exact fetch is answered; returns that answer's status.
  async function nextExact(page, world) {
    const expectedStatus = world.status;
    for (let i = 0; i < 20; i++) {
      const seen = page.waitForResponse((r) => EXACT.test(new URL(r.url()).pathname) && r.request().resourceType() === 'fetch' && r.status() === expectedStatus, { timeout: 1500 }).catch(() => null);
      await page.clock.runFor(16000);
      const r = await seen;
      if (r) { await page.evaluate(() => 0); return r.status(); }
    }
    throw new Error('the popup never re-fetched its exact comparison source');
  }
  test('with only 304 chat polls, the popup finds the 404 itself within its check interval, keeps the draft and view, and recovers only on a confirmed 200', async ({ page }) => {
    const world = await comparisonWorld(page);
    await page.clock.install();
    const { o } = await openDraft(page, world);
    await page.clock.runFor(1000); await page.clock.runFor(1000);
    await o.getByRole('button', { name: 'Zoom in' }).click(); await settled(page);
    await page.locator('.mo-dialog iframe').evaluate((el) => { el.dataset.mark = 'same'; });
    const before = await state(page); const pin = await o.locator('.spot-pin').boundingBox();
    // Settle until the thread's own polls are unchanged (304), then break the exact source: only the popup's timer can notice.
    for (let i = 0; i < 6 && world.chat.slice(-2).some((c) => c !== 304) || world.chat.length < 2; i++) await page.clock.runFor(16000);
    expect(world.chat.slice(-2).every((c) => c === 304)).toBe(true);
    await expect.poll(() => world.inflight).toBe(0); // no earlier check is still on its way
    const from = world.chat.length; world.status = 404;
    // The route handler records a poll before it fulfills it. Arm on a poll request sent from here on (a response could be an earlier poll's, already counted in `from`), then wait for its response.
    const polled = page.waitForRequest((r) => isChatPoll(new URL(r.url()), world.made.id)).then((r) => r.response());
    expect(await nextExact(page, world)).toBe(404);
    await polled;
    expect(world.chat.length).toBeGreaterThan(from); expect(world.chat.slice(from).every((c) => c === 304)).toBe(true);
    await expect(o.locator('.mp-veil')).toBeVisible();
    await expect(o.locator('.spot-text')).toHaveValue('Comparison draft');
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled();
    await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
    expect(await state(page)).toEqual(before); expect(await o.locator('.spot-pin').boundingBox()).toEqual(pin);
    await o.locator('.mo-files').click();
    await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true'); await expect(o.locator('.mo-dl-png')).toBeDisabled();
    await o.locator('.mo-files').click(); await settled(page);
    // An unknown answer (503) leaves it unavailable; only a success draws it usable again, in the same frame.
    world.status = 503; expect(await nextExact(page, world)).toBe(503);
    await expect(o.locator('.mp-veil')).toBeVisible(); await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled();
    world.status = 200; expect(await nextExact(page, world)).toBe(200);
    await expect(o.locator('.mp-veil')).toBeHidden();
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeEnabled();
    await expect(o.locator('.spot-text')).toHaveValue('Comparison draft');
    expect(await page.locator('.mo-dialog iframe').evaluate((el) => el.dataset.mark)).toBe('same'); // the displayed frame was never replaced
    expect((await state(page)).k).toBe(before.k);
  });
  test('a draft confirmed gone by a 404 stays read-only when reopened during a 503, and recovers only on a 200', async ({ page }) => {
    const world = await comparisonWorld(page);
    const { o, group } = await openDraft(page, world);
    const link = group.getByRole('link', { name: 'Open full size — Mockup' });
    const reopened = async (status) => {
      world.status = status; const n = world.exact.length;
      await link.click(); await expect.poll(() => world.exact.length, { timeout: 5000 }).toBeGreaterThan(n);
      expect(world.exact[world.exact.length - 1]).toBe(status);
    };
    const readOnly = async () => {
      await expect(o.locator('.mp-veil')).toBeVisible();
      await expect(o.locator('.mo-title')).toHaveText('Today');
      await expect(o.locator('.spot-text')).toHaveValue('Comparison draft'); await expect(o.locator('.spot-text')).toHaveAttribute('readonly', '');
      await expect(o.locator('.spot-pin')).toBeVisible();
      await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled();
      await expect(o.getByRole('button', { name: 'Move pin' })).toBeDisabled();
      await expect(o.locator('.spot-box').getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled();
      await expect(o.getByRole('button', { name: 'Retry' })).toHaveCount(0);
      await o.locator('.mo-files').click();
      await expect(o.locator('.mo-dl-html')).toHaveAttribute('aria-disabled', 'true'); await expect(o.locator('.mo-dl-png')).toBeDisabled();
      await o.locator('.mo-files').click();
    };
    await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
    await reopened(404); await readOnly();
    await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
    await reopened(503); await readOnly();
    await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
    await reopened(200);
    await expect(page.frameLocator('.mo-dialog iframe').locator('#proof')).toBeVisible();
    await expect(o.locator('.mp-veil')).toBeHidden();
    await expect(o.locator('.spot-text')).toHaveValue('Comparison draft');
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeEnabled();
  });
  test('a probe sent before the thread says the original is gone cannot revive it when it returns a 200', async ({ page }) => {
    const world = await comparisonWorld(page);
    await page.clock.install();
    const { o, group } = await openDraft(page, world);
    await page.keyboard.press('Escape'); await expect(o).toHaveCount(0);
    world.status = 404;
    await group.getByRole('link', { name: 'Open full size — Mockup' }).click(); // a fresh 404 reopen: the draft on an unavailable frame
    await expect(o.locator('.mp-veil')).toBeVisible();
    await expect(o.locator('.spot-text')).toHaveValue('Comparison draft');
    // The next check is sent and held; meanwhile the thread's data says the original is gone; then the held request answers 200.
    let started; const startedP = new Promise((r) => { started = r; }); let release; const released = new Promise((r) => { release = r; });
    world.hold = { started, release: released }; world.status = 200;
    for (let i = 0; i < 20 && world.hold; i++) await page.clock.runFor(16000);
    await startedP;
    world.availability = 'unavailable'; world.fresh = true;
    // The thread's own poll carries the change; it has been applied once the chat row stops offering the original.
    const link = group.getByRole('link', { name: 'Open full size — Mockup' });
    for (let i = 0; i < 20 && await link.count() > 0; i++) { await page.clock.runFor(16000); await page.waitForTimeout(200); }
    await expect(link).toHaveCount(0);
    await expect(o.locator('.mp-veil')).toBeVisible();
    release(); await page.evaluate(() => 0); await page.clock.runFor(100); await page.evaluate(() => 0);
    await expect(o.locator('.mp-veil')).toBeVisible();
    await expect(o.locator('.mo-dialog iframe, iframe')).toHaveCount(0); // still the empty ghost, no source drawn
    await expect(o.getByRole('button', { name: 'Send comment' })).toBeDisabled();
    await expect(o.locator('.spot-text')).toHaveValue('Comparison draft');
  });
});

test.describe('mockups popup: Space-drag while placing', () => {
  test.use({ viewport: DESKTOP });
  async function placing(page) {
    const { made } = await seedGallery();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
    const o = page.locator('.mo-dialog');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toHaveText('Screen 1');
    await o.getByRole('button', { name: 'Zoom in' }).click(); await settled(page);
    await o.getByRole('button', { name: 'Comment on a spot' }).click(); await settled(page);
    await expect(o.getByRole('button', { name: 'Place pin at center' })).toBeFocused(); // focus stays off the canvas
    return o;
  }
  test('holding Space on the focused Place pin at center and dragging pans the canvas and marks nothing; releasing Space does not place the pin', async ({ page }) => {
    const o = await placing(page);
    const before = await state(page); const at = await centre(page);
    await page.keyboard.down('Space');
    await mouseDrag(page, at, 60, 40);
    await page.keyboard.up('Space');
    const after = await state(page);
    expect(after.x).not.toBe(before.x); expect(after.y).not.toBe(before.y);
    await expect(o.locator('.spot-pin')).toBeHidden(); await expect(o.locator('.spot-rect')).toBeHidden();
    await expect(o.locator('.spot-box')).toContainText('Click, tap or drag on the mockup');
    await expect(o.getByRole('button', { name: 'Place pin at center' })).toBeVisible(); // the Space that dragged did not press it
    // The gesture state is cleared: the next plain drag marks an area.
    const c2 = await centre(page); await mouseDrag(page, c2, 40, 30);
    await expect(o.locator('.spot-rect')).toBeVisible();
  });
  test('a plain Space on the focused Place pin at center still presses it; Enter does too, and typing a space in the comment is untouched', async ({ page }) => {
    const o = await placing(page);
    await page.keyboard.press('Space');
    await expect(o.locator('.spot-pin')).toBeVisible();
    await o.locator('.spot-text').fill('');
    await o.locator('.spot-text').pressSequentially('a b');
    await expect(o.locator('.spot-text')).toHaveValue('a b');
    await o.getByRole('button', { name: 'Move pin' }).press('Enter');
    await expect(o.getByRole('button', { name: 'Place pin at center' })).toBeVisible();
    await o.getByRole('button', { name: 'Place pin at center' }).press('Enter');
    await expect(o.locator('.spot-pin')).toBeVisible();
  });
  test('Space held and then focus leaving the dialog clears the gesture', async ({ page }) => {
    const o = await placing(page);
    await page.keyboard.down('Space');
    await o.getByRole('button', { name: 'Cancel', exact: true }).focus(); // focus stays inside: still held
    await o.getByRole('button', { name: 'Cancel', exact: true }).evaluate((el) => el.blur());
    await page.keyboard.up('Space');
    const at = await centre(page); await mouseDrag(page, at, 40, 30);
    await expect(o.locator('.spot-rect')).toBeVisible(); // a fresh drag marks again: no stuck Space
  });
});

test.describe('mockups popup: placed phone hint', () => {
  test.use({ viewport: PHONE, hasTouch: true });
  test('the hint after a pin is placed reads exactly Drag to pan · pinch to zoom', async ({ page }) => {
    const { made } = await seedGallery();
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.gallery').getByRole('link', { name: 'Open full size' }).click();
    const o = page.locator('.mo-dialog');
    await expect(page.frameLocator('.mo-dialog iframe').locator('#screen')).toBeVisible();
    await o.getByRole('button', { name: 'Comment on a spot' }).click();
    await o.getByRole('button', { name: 'Place pin at center' }).click();
    await expect(o.locator('.spot-pin')).toBeVisible();
    await expect(o.locator('.mp-hint')).toHaveText('Drag to pan · pinch to zoom');
  });
});
