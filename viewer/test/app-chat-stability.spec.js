'use strict';
// The thread chat updates in place (mockup-polish T1): mockups never reload, the reader keeps
// their place, mockup boxes have their height up front, and image links open the picture page.
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const latestChat = (id) => (url) => isChatPoll(url, id);
let ctx;
test.use({ viewport: { width: 390, height: 844 } });
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); ctx.machine.uploadsDir = path.join(ctx.state, 'uploads'); await signIn(page, ctx); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await ctx?.close(); });

async function seed() {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'home.html'), '<body style="margin:0;background:#def"><h1 id="proof" style="margin:0">Mockup home</h1></body>');
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  return made;
}
const mockupCard = (made, title, at) => ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title, format: 'mockup', width: 390, height: 844 })
  .then((card) => ctx.patch(made.id, (t) => { const c = t.cards.find((x) => x.id === card.id); c.at = at; c.created_at = at; return card; }).then(() => card));
const needs = (id, title, at) => ({ id, kind: 'needs', title, body: 'Body of ' + title, at, created_at: at, answered: true, resolved_by: 'user' });

test('new cards and a lead-state change leave mockups loaded and the reader in place', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed();
  const t0 = Date.now() - 600000;
  const at = (n) => new Date(t0 + n * 1000).toISOString();
  await ctx.patch(made.id, (t) => t.cards.push(needs('n1', 'First note', at(1))));
  await mockupCard(made, 'Mockup one', at(2));
  await ctx.patch(made.id, (t) => t.cards.push(needs('n2', 'Second note', at(3))));
  await mockupCard(made, 'Mockup two', at(4));
  await ctx.patch(made.id, (t) => t.cards.push(needs('n3', 'Third note', at(5))));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.card-diagram iframe')).toHaveCount(1);
  await page.getByRole('button', { name: 'Next ›' }).click();
  await expect(page.locator('.gallery-title')).toHaveText('Mockup two');
  await page.getByRole('button', { name: '‹ Previous' }).click();
  for (const f of await page.locator('.card-diagram iframe').elementHandles()) {
    const frame = await f.contentFrame();
    await frame.waitForSelector('#proof');
    await frame.waitForLoadState('load');
  }
  // Count loads from now on, and make the browser's own scroll anchoring unable to hide a missing fix.
  await page.addStyleTag({ content: 'html, body { overflow-anchor: none !important; }' });
  await page.evaluate(() => {
    window.__frames = [...document.querySelectorAll('.card-diagram iframe')]; window.__loads = [0];
    window.__frames.forEach((f, i) => f.addEventListener('load', () => { window.__loads[i] += 1; }));
  });
  // Scroll into the middle of the first mockup.
  await page.evaluate(() => { const r = document.querySelector('.card-diagram').getBoundingClientRect(); window.scrollTo(0, window.scrollY + r.top + 150); });
  const before = await page.evaluate(() => {
    const top = document.querySelector('[data-key=gallery]');
    return { id: top.dataset.key, top: top.getBoundingClientRect().top, y: window.scrollY };
  });
  expect(before.y).toBeGreaterThan(300);
  // An older card slots in above the reader, a new one at the end, and the lead's name changes.
  await ctx.patch(made.id, (t) => {
    t.cards.unshift(needs('older', 'An older note with a good deal of extra words so it wraps onto more lines than the others do in a narrow phone column', at(0.5)));
    t.cards.push(needs('newest', 'Newest note', new Date().toISOString()));
    t.lead_name = 'Renamed';
  });
  await expect(page.locator('#card-newest')).toHaveCount(1, { timeout: 8000 });
  await expect(page.locator('#card-older')).toHaveCount(1);
  const after = await page.evaluate(() => {
    return { same: [...document.querySelectorAll('.card-diagram iframe')].map((f, i) => f === window.__frames[i]), loads: window.__loads };
  });
  expect(after.same).toEqual([true]);
  expect(after.loads).toEqual([0]);
  const moved = await page.evaluate((id) => document.querySelector('#chat [data-key="' + id + '"]').getBoundingClientRect().top, before.id);
  expect(Math.abs(moved - before.top)).toBeLessThanOrEqual(2);
});

test('scrolled to the bottom, a new card comes into view', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed();
  await mockupCard(made, 'Mockup one', new Date(Date.now() - 60000).toISOString());
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.frameLocator('.card-diagram iframe').locator('#proof')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.evaluate(() => { window.__frame = document.querySelector('.card-diagram iframe'); });
  await ctx.patch(made.id, (t) => t.cards.push(needs('newest', 'Newest note', new Date().toISOString())));
  const card = page.locator('#card-newest');
  await expect(card).toBeInViewport({ timeout: 8000 });
  expect(await page.evaluate(() => window.__frame === document.querySelector('.card-diagram iframe'))).toBe(true);
});

test('a mockup box has its final height before the iframe loads', async ({ page }) => {
  const made = await seed();
  await mockupCard(made, 'Mockup one', new Date(Date.now() - 60000).toISOString());
  // Hold the mockup's HTML back so the iframe has not loaded when the box is measured.
  let release; const gate = new Promise((r) => { release = r; });
  await page.route('**/mockups/*/html', async (route) => { await gate; await route.continue(); });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.card-diagram .mockup-box')).toHaveCount(1);
  const h = await page.locator('.card-diagram .mockup-box').evaluate((n) => ({ h: n.clientHeight, w: n.clientWidth, loaded: Boolean(n.querySelector('iframe').contentDocument && n.querySelector('iframe').contentDocument.getElementById('proof')) }));
  expect(h.loaded).toBe(false);
  expect(Math.abs(h.h - h.w * 844 / 390)).toBeLessThanOrEqual(1);
  release();
  await expect(page.frameLocator('.card-diagram iframe').locator('#proof')).toBeVisible();
});

test('the Built half and any image tap open the picture page in image view', async ({ page }) => {
  const made = await seed();
  const dir = path.join(ctx.machine.uploadsDir, made.id); await fs.mkdir(dir, { recursive: true });
  const f1 = path.join(dir, '1-shot.png'); const f2 = path.join(dir, '2-plain.png');
  await fs.writeFile(f1, png); await fs.writeFile(f2, png);
  const withMock = await ctx.post(made.id, { kind: 'image', path: f1, title: 'Home screen', mockup: { graph: 'home', width: 390, height: 844 } });
  const plain = await ctx.post(made.id, { kind: 'image', path: f2, title: 'Plain' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const want = (card) => `/wheelchair/app/picture?thread=${made.id}&card=${card.id}&view=image`;
  const built = page.locator('.image-half').nth(0);
  await expect(built.getByRole('link', { name: 'Open full size' })).toHaveAttribute('href', want(withMock));
  await expect(built.locator('a:has(img)')).toHaveAttribute('href', want(withMock));
  await expect(page.locator('div.card-image', { hasText: 'Plain' }).locator('a:has(img)')).toHaveAttribute('href', want(plain));
});

test('an entry hidden under the sticky header is not the scroll anchor', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed();
  const t0 = Date.now() - 600000;
  const at = (n) => new Date(t0 + n * 1000).toISOString();
  await ctx.patch(made.id, (t) => t.cards.push(needs('n0', 'Top note', at(0.5)), needs('n1', 'Hidden note', at(1))));
  await mockupCard(made, 'Visible mockup', at(2));
  for (let i = 0; i < 4; i++) await ctx.patch(made.id, (t) => t.cards.push(needs('tail' + i, 'Tail note ' + i, at(3 + i))));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.card-diagram iframe')).toHaveCount(1);
  await (await (await page.locator('.card-diagram iframe').elementHandle()).contentFrame()).waitForSelector('#proof');
  await page.addStyleTag({ content: 'html, body { overflow-anchor: none !important; scroll-padding: 0 !important; }' });
  // The mockup's top 1px under the header's bottom edge, so the note before it is wholly under the header.
  const setup = await page.evaluate(() => {
    const covered = document.getElementById('head').getBoundingClientRect().bottom;
    const m = document.querySelector('.card-diagram').getBoundingClientRect();
    window.scrollTo(0, window.scrollY + m.top - covered - 1);
    const hidden = document.getElementById('card-n1').getBoundingClientRect();
    return { covered, hiddenBottom: hidden.bottom, top: document.querySelector('.card-diagram').getBoundingClientRect().top };
  });
  expect(setup.hiddenBottom).toBeLessThanOrEqual(setup.covered);
  await ctx.patch(made.id, (t) => t.cards.splice(t.cards.findIndex((c) => c.kind === 'diagram'), 0, needs('between', 'A card that lands between the hidden note and the mockup, long enough to push things well down the page when it arrives', at(1.5))));
  await expect(page.locator('#card-between')).toHaveCount(1, { timeout: 8000 });
  const moved = await page.evaluate(() => document.querySelector('.card-diagram').getBoundingClientRect().top);
  expect(Math.abs(moved - setup.top)).toBeLessThanOrEqual(2);
});

test('an entry hidden behind the composer is not the scroll anchor', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed();
  const t0 = Date.now() - 600000;
  const at = (n) => new Date(t0 + n * 1000).toISOString();
  await ctx.patch(made.id, (t) => t.cards.push(needs('n0', 'Top note', at(0.5))));
  const first = await mockupCard(made, 'Visible mockup', at(2));
  await mockupCard(made, 'Next mockup', at(3));
  for (let i = 0; i < 3; i++) await ctx.patch(made.id, (t) => t.cards.push(needs('tail' + i, 'Tail note ' + i, at(4 + i))));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.card-diagram iframe')).toHaveCount(1);
  await page.getByRole('button', { name: 'Next ›' }).click();
  await expect(page.locator('.gallery-title')).toHaveText('Next mockup');
  await page.getByRole('button', { name: '‹ Previous' }).click();
  await page.addStyleTag({ content: 'html, body { overflow-anchor: none !important; scroll-padding: 0 !important; }' });
  // The first mockup's bottom 4px above the composer, so the row after it starts behind the composer
  // and the first mockup is the only entry between the top bars and the composer.
  const setup = await page.evaluate((id) => {
    const card = document.querySelector('.gallery-preview [data-card="' + CSS.escape(id) + '"]').closest('.gallery');
    const composerTop = () => document.getElementById('composer').getBoundingClientRect().top;
    window.scrollTo(0, window.scrollY + card.getBoundingClientRect().bottom - (composerTop() - 4));
    const covered = document.getElementById('head').getBoundingClientRect().bottom;
    const next = card.nextElementSibling.getBoundingClientRect();
    return { covered, composerTop: composerTop(), cardTop: card.getBoundingClientRect().top, nextTop: next.top, y: window.scrollY, h: window.innerHeight };
  }, first.id);
  expect(setup.cardTop).toBeLessThanOrEqual(setup.covered);          // the card fills the whole visible band
  expect(setup.nextTop).toBeGreaterThan(setup.composerTop);          // the next row starts behind the composer
  expect(setup.nextTop).toBeLessThan(setup.h);                       // ...but inside the window
  // A poll swaps the only visible entry for a much shorter one with a new id.
  await ctx.patch(made.id, (t) => { const k = t.cards.findIndex((c) => c.id === first.id); t.cards.splice(k, 1, needs('swap', 'A short card in its place', at(2))); });
  await expect(page.locator('#card-swap')).toHaveCount(1, { timeout: 8000 });
  const y = await page.evaluate(() => window.scrollY);
  expect(Math.abs(y - setup.y)).toBeLessThanOrEqual(2);
});

async function installChatSigCounter(page, sentinelText) {
  await page.addInitScript((marker) => {
    const orig = JSON.stringify;
    window.__chatSigCalls = 0;
    JSON.stringify = function (val, ...rest) {
      if (Array.isArray(val) && Array.isArray(val[0]) && val[0].some((x) => x && x.text === marker)) {
        window.__chatSigCalls += 1;
      }
      return orig.call(this, val, ...rest);
    };
  }, sentinelText);
}

test('conditional ETag/304 polls skip full chat serialization and render changed responses', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await installChatSigCounter(page, 'Sentinel message');
  const seenIfNoneMatch = [];
  let version = 1;
  let poll304Count = 0;

  await page.route(latestChat(made.id), async (route) => {
    const reqHeaders = route.request().headers();
    seenIfNoneMatch.push(reqHeaders['if-none-match'] || null);
    const response = await route.fetch({ url: route.request().url().split('?')[0] });
    const json = await response.json();
    const tag = `"v${version}"`;
    if (reqHeaders['if-none-match'] === tag) {
      poll304Count += 1;
      await route.fulfill({ status: 304, headers: { etag: tag }, body: '' });
      return;
    }
    json.items = [
      { type: 'human', text: 'Sentinel message', at: '2026-01-01T00:00:00.000Z' },
      ...(version >= 2 ? [{ type: 'assistant', text: 'Updated reply v2', at: '2026-01-01T00:01:00.000Z' }] : []),
    ];
    await route.fulfill({ status: 200, headers: { etag: tag }, json });
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#chat')).toContainText('Sentinel message');
  expect(seenIfNoneMatch[0]).toBeNull();
  const initialSigCalls = await page.evaluate(() => window.__chatSigCalls);
  expect(initialSigCalls).toBe(1);

  await expect.poll(() => poll304Count, { timeout: 10000 }).toBeGreaterThanOrEqual(2);
  expect(seenIfNoneMatch.slice(1)).toEqual(expect.arrayContaining(['"v1"']));
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(initialSigCalls);

  version = 2;
  await expect(page.locator('#chat')).toContainText('Updated reply v2', { timeout: 10000 });
  const afterUpdateSigCalls = await page.evaluate(() => window.__chatSigCalls);
  expect(afterUpdateSigCalls).toBe(initialSigCalls + 1);

  const countBeforeV2304 = poll304Count;
  await expect.poll(() => poll304Count, { timeout: 10000 }).toBeGreaterThan(countBeforeV2304);
  expect(seenIfNoneMatch).toContain('"v2"');
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(afterUpdateSigCalls);
});

test('304 clears load errors and completes forced command refresh', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.patch(made.id, (t) => {
    t.cards.push({
      id: 'cmd-1',
      kind: 'command',
      title: 'Run check',
      command: 'echo ok',
      state: 'waiting',
      at: '2026-01-01T00:00:00.000Z',
    });
  });
  await installChatSigCounter(page, 'Cmd sentinel');

  let mode = 'ok';
  let holdNext304 = false;
  let held304Started = null;
  let releaseHeld304 = null;
  const held304StartedPromise = new Promise((r) => { held304Started = r; });
  const held304Gate = new Promise((r) => { releaseHeld304 = r; });
  await page.route(latestChat(made.id), async (route) => {
    const reqHeaders = route.request().headers();
    if (mode === 'fail') {
      await route.fulfill({ status: 500, json: { error: 'temporary outage' } });
      return;
    }
    if (reqHeaders['if-none-match'] === '"cmd-v1"') {
      if (holdNext304) {
        holdNext304 = false;
        held304Started();
        await held304Gate;
      }
      await route.fulfill({ status: 304, headers: { etag: '"cmd-v1"' }, body: '' });
      return;
    }
    const response = await route.fetch({ url: route.request().url().split('?')[0] });
    const json = await response.json();
    json.items = [{ type: 'human', text: 'Cmd sentinel', at: '2026-01-01T00:00:00.000Z' }];
    await route.fulfill({ status: 200, headers: { etag: '"cmd-v1"' }, json });
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const card = page.locator('#card-cmd-1');
  await expect(card).toBeVisible();
  const sigAfterLoad = await page.evaluate(() => window.__chatSigCalls);
  expect(sigAfterLoad).toBe(1);

  // Trigger a load error, then recover via 304 without recomputing chatSig.
  mode = 'fail';
  await expect(page.locator('#error')).toContainText('temporary outage', { timeout: 8000 });
  mode = 'ok';
  await expect(page.locator('#error')).toBeHidden({ timeout: 8000 });
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigAfterLoad);

  // Successful command press whose forced poll returns 304 must update the card
  // and clear commandSending without recomputing chatSig.
  let pressMode = 'ok';
  let pressCount = 0;
  await page.route(`**/api/threads/${made.id}/cards/cmd-1/press`, async (route) => {
    pressCount += 1;
    if (pressMode === 'fail') {
      mode = 'fail';
      await route.abort('failed');
      return;
    }
    holdNext304 = true;
    await route.fulfill({ status: 200, json: { ok: true } });
  });
  await card.getByRole('button', { name: 'Decline' }).click();
  await expect.poll(() => pressCount).toBe(1);
  await held304StartedPromise;
  await expect(card.getByRole('button', { name: 'Declining…' })).toBeDisabled();
  const sigBeforeForced304 = await page.evaluate(() => window.__chatSigCalls);
  releaseHeld304();
  await expect(card.getByRole('button', { name: 'Decline' })).toBeEnabled({ timeout: 5000 });
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigBeforeForced304);
  expect(sigBeforeForced304).toBe(sigAfterLoad);

  // Fail a command press + its forced poll so commandSending enters 'refreshing',
  // then let the next 304 poll complete and clear the pending state without recomputing chatSig.
  pressMode = 'fail';
  await card.getByRole('button', { name: 'Decline' }).click();
  await expect.poll(() => pressCount).toBe(2);
  await expect(card.getByRole('button', { name: 'Decline' })).toBeDisabled({ timeout: 5000 });
  const sigBefore304Clear = await page.evaluate(() => window.__chatSigCalls);

  mode = 'ok';
  await expect(card.getByRole('button', { name: 'Decline' })).toBeEnabled({ timeout: 8000 });
  await expect(page.locator('#error')).toBeHidden();
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigBefore304Clear);
});

test('out-of-order chat response during verification save does not apply data or validator', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const made = await ctx.make({ cli: 'claude' });
  let chatCalls = 0;
  let releaseHeld = null;
  let heldStarted = null;
  const heldStartedPromise = new Promise((r) => { heldStarted = r; });
  const seenIfNoneMatch = [];

  await page.route(latestChat(made.id), async (route) => {
    chatCalls += 1;
    const reqHeaders = route.request().headers();
    seenIfNoneMatch.push(reqHeaders['if-none-match'] || null);
    const response = await route.fetch({ url: route.request().url().split('?')[0] });
    const json = await response.json();
    if (chatCalls === 1) {
      await route.fulfill({ status: 200, headers: { etag: '"v1"' }, json });
      return;
    }
    if (chatCalls === 2) {
      heldStarted();
      await new Promise((r) => { releaseHeld = r; });
      json.items = [{ type: 'assistant', text: 'Stale out-of-order item', at: '2026-01-01T00:05:00.000Z' }];
      await route.fulfill({ status: 200, headers: { etag: '"v-stale"' }, json });
      return;
    }
    if (reqHeaders['if-none-match'] === '"v1"') {
      await route.fulfill({ status: 304, headers: { etag: '"v1"' }, body: '' });
      return;
    }
    await route.fulfill({ status: 200, headers: { etag: '"v1"' }, json });
  });

  let releaseVerify = null;
  await page.route(`**/api/threads/${made.id}/verification`, async (route) => {
    await new Promise((r) => { releaseVerify = r; });
    await route.continue();
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#head-menu-toggle').click();
  await expect(page.locator('#verification')).toBeVisible();

  await heldStartedPromise;
  await page.locator('#verification').selectOption('full');
  await expect.poll(() => Boolean(releaseVerify)).toBe(true);
  releaseHeld();
  await page.waitForTimeout(200);
  releaseVerify();

  await expect.poll(() => chatCalls, { timeout: 10000 }).toBeGreaterThanOrEqual(3);
  await expect(page.locator('#chat')).not.toContainText('Stale out-of-order item');
  expect(seenIfNoneMatch).not.toContain('"v-stale"');
  expect(seenIfNoneMatch.slice(2)).toContain('"v1"');
});

const menuSaves = [
  { name: 'verification', picker: '#verification', value: 'skip', endpoint: (id) => `/api/threads/${id}/verification` },
  { name: 'group', picker: '#thread-group', value: 'two', endpoint: (id) => `/api/boards/items/${id}` },
];

// Chooses a value in the wide menu, then finishes that save while the mouse is held on `target`.
async function finishSaveWhilePressing(page, { name, picker, value, endpoint }, target) {
  await page.setViewportSize({ width: 1280, height: 800 });
  const made = await ctx.make({ cli: 'claude' });
  const board = { group: 'one', group_explicit: true, groups: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }] };
  await page.route(latestChat(made.id), async (route) => {
    const { response, json } = await fetchUnconditionalChat(route);
    json.thread.board = board;
    await fulfillChatJson(route, response, json);
  });
  let release;
  const gate = new Promise((r) => { release = r; });
  await page.route(`**${endpoint(made.id)}`, async (route) => {
    await gate;
    if (name !== 'group') return route.continue();
    board.group = value; // the board write is answered here
    await route.fulfill({ json: {} });
  });
  try {
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('#head-menu-toggle').click();
    await page.locator(picker).selectOption(value);
    await expect(page.locator(picker)).toBeDisabled();
    await target.hover();
    await page.mouse.down();
    const saved = page.waitForResponse((r) => r.url().endsWith(endpoint(made.id)));
    release();
    await (await saved).finished();
    // Let the page's own save handler run before letting go.
    await page.waitForTimeout(300);
    await page.mouse.up();
  } finally { release(); }
}

for (const save of menuSaves) {
  test(`a ${save.name} save finishing while Archive is held down keeps the click`, async ({ page }) => {
    const menu = page.locator('#head-menu');
    await finishSaveWhilePressing(page, save, menu.getByRole('button', { name: 'Archive', exact: true }));
    await expect(menu.getByRole('button', { name: 'Confirm archive' })).toBeVisible();
    await expect(page.locator(save.picker)).toBeEnabled();
    await expect(page.locator(save.picker)).toHaveValue(save.value);
  });

  for (const [what, selector] of [['the menu toggle', '#head-menu-toggle'], ['the title', '#head h1']]) {
    test(`a ${save.name} save finishing while ${what} is held down keeps the click`, async ({ page }) => {
      await finishSaveWhilePressing(page, save, page.locator(selector));
      // The picker enabling shows the deferred redraw has happened.
      await expect(page.locator(save.picker)).toBeEnabled();
      await expect(page.locator(save.picker)).toHaveValue(save.value);
      await expect(page.locator('#head-menu-toggle')).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('#head-menu')).toBeHidden();
    });
  }
}

test('package polls skip full chat comparison on unchanged and unrelated changes, but update relevant roadmap', async ({ page }) => {
  const pkg = await ctx.make({ cli: 'claude' });
  await ctx.patch(pkg.id, (t) => {
    t.title = 'Package Alpha';
    t.package = {
      items: [
        { title: 'Member One', thread: 'member-1', thread_id: 'member-1', stage: null },
        { title: 'Member Explicit', thread: 'member-explicit', stage: null },
      ],
    };
  });
  await installChatSigCounter(page, 'Package sentinel');

  let unrelatedTitle = 'Unrelated A';
  let unrelatedStage = 'idea';
  let memberStage = 'idea';
  let explicitStatus = 'Idea';
  let chat304s = 0;

  await page.route(latestChat(pkg.id), async (route) => {
    const reqHeaders = route.request().headers();
    if (reqHeaders['if-none-match'] === '"pkg-v1"') {
      chat304s += 1;
      await route.fulfill({ status: 304, headers: { etag: '"pkg-v1"' }, body: '' });
      return;
    }
    const response = await route.fetch({ url: route.request().url().split('?')[0] });
    const json = await response.json();
    json.items = [{ type: 'human', text: 'Package sentinel', at: '2026-01-01T00:00:00.000Z' }];
    await route.fulfill({ status: 200, headers: { etag: '"pkg-v1"' }, json });
  });

  await page.route('**/api/threads?view=list', async (route) => {
    await route.fulfill({
      status: 200,
      json: {
        threads: [
          {
            id: pkg.id,
            title: 'Package Alpha',
            package: {
              items: [
                { title: 'Member One', thread_id: 'member-1' },
                { title: 'Member Explicit', thread_id: 'member-explicit' },
              ],
            },
          },
          { id: 'member-1', title: 'Member One', package_of: pkg.id },
          { id: 'member-explicit', title: 'Member Explicit', package_of: 'stale-package', status: { label: explicitStatus } },
          { id: 'unrelated-1', title: unrelatedTitle },
        ],
      },
    });
  });

  await page.route('**/api/features', async (route) => {
    await route.fulfill({
      status: 200,
      json: {
        idea: [
          ...(memberStage === 'idea' ? [{ id: 'member-1', label: 'Idea' }] : []),
          ...(unrelatedStage === 'idea' ? [{ id: 'unrelated-1', label: 'Idea' }] : []),
        ],
        building: [
          ...(memberStage === 'building' ? [{ id: 'member-1', label: 'Building' }] : []),
          ...(unrelatedStage === 'building' ? [{ id: 'unrelated-1', label: 'Building' }] : []),
        ],
      },
    });
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${pkg.id}`);
  await expect(page.locator('.package-roadmap')).toContainText('Idea');
  const sigCallsAfterLoad = await page.evaluate(() => window.__chatSigCalls);
  expect(sigCallsAfterLoad).toBe(1);
  await page.evaluate(() => { window.__roadmapEl = document.querySelector('.package-roadmap'); });

  // Unchanged 304 poll skips chatSig and does not rebuild the roadmap DOM.
  await expect.poll(() => chat304s, { timeout: 10000 }).toBeGreaterThanOrEqual(1);
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigCallsAfterLoad);
  expect(await page.evaluate(() => document.querySelector('.package-roadmap') === window.__roadmapEl)).toBe(true);

  // Unrelated thread summary and stage changes also skip chatSig and roadmap rebuilds.
  unrelatedTitle = 'Unrelated B';
  unrelatedStage = 'building';
  const beforeUnrelated = chat304s;
  await expect.poll(() => chat304s, { timeout: 10000 }).toBeGreaterThanOrEqual(beforeUnrelated + 2);
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigCallsAfterLoad);
  expect(await page.evaluate(() => document.querySelector('.package-roadmap') === window.__roadmapEl)).toBe(true);

  // Explicit package item summary update (with stale/missing package_of) updates roadmap without chatSig.
  explicitStatus = 'Planning';
  await expect(page.locator('.package-roadmap-row', { hasText: 'Member Explicit' })).toContainText('Planning', { timeout: 10000 });
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigCallsAfterLoad);

  // Relevant member stage change updates the roadmap on 304 without recomputing chatSig.
  memberStage = 'building';
  await expect(page.locator('.package-roadmap-row', { hasText: 'Member One' })).toContainText('Building', { timeout: 10000 });
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigCallsAfterLoad);
});

test('overlapping command actions with a delayed old poll only clear covered refresh states on 304 and 200', async ({ page }) => {
  test.setTimeout(60000);
  const made = await ctx.make({ cli: 'claude' });
  await ctx.patch(made.id, (t) => {
    t.cards.push(
      { id: 'cmd-1', kind: 'command', title: 'Run one', command: 'echo 1', state: 'waiting', at: '2026-01-01T00:00:00.000Z' },
      { id: 'cmd-2', kind: 'command', title: 'Run two', command: 'echo 2', state: 'running', at: '2026-01-01T00:00:01.000Z' },
    );
  });
  await installChatSigCounter(page, 'Overlap cmd sentinel');

  let chatCall = 0;
  let etagVersion = 1;
  let cmd1State = 'waiting';
  let cmd2State = 'running';
  const gates = {};
  const gateSignals = {};
  function makeGate(n) {
    let signal;
    const started = new Promise((r) => { signal = r; });
    let release;
    const wait = new Promise((r) => { release = r; });
    gateSignals[n] = { started, signal };
    gates[n] = { wait, release };
  }
  for (const n of [2, 4, 5, 6, 8, 9]) makeGate(n);

  await page.route(latestChat(made.id), async (route) => {
    chatCall += 1;
    const callNo = chatCall;
    const response = await route.fetch({ url: route.request().url().split('?')[0] });
    const json = await response.json();
    const tag = `"cmd-v${etagVersion}"`;
    json.items = [{ type: 'human', text: 'Overlap cmd sentinel', at: '2026-01-01T00:00:00.000Z' }];
    json.cards = json.cards.map((c) => {
      if (c.id === 'cmd-1') return { ...c, state: cmd1State };
      if (c.id === 'cmd-2') return { ...c, state: cmd2State };
      return c;
    });

    if (callNo === 1) {
      await route.fulfill({ status: 200, headers: { etag: tag }, json });
      return;
    }
    if (gates[callNo]) {
      gateSignals[callNo].signal();
      const action = await gates[callNo].wait;
      if (action === 'fail') {
        await route.fulfill({ status: 500, json: { error: 'poll error' } });
        return;
      }
      if (action === '304') {
        await route.fulfill({ status: 304, headers: { etag: tag }, body: '' });
        return;
      }
      etagVersion += 1;
      const nextTag = `"cmd-v${etagVersion}"`;
      json.cards = json.cards.map((c) => {
        if (c.id === 'cmd-1') return { ...c, state: cmd1State };
        if (c.id === 'cmd-2') return { ...c, state: cmd2State };
        return c;
      });
      await route.fulfill({ status: 200, headers: { etag: nextTag }, json });
      return;
    }
    if (callNo === 3 || callNo === 7) {
      await route.fulfill({ status: 500, json: { error: 'forced poll fail' } });
      return;
    }
    if (route.request().headers()['if-none-match'] === tag) {
      await route.fulfill({ status: 304, headers: { etag: tag }, body: '' });
      return;
    }
    await route.fulfill({ status: 200, headers: { etag: tag }, json });
  });

  let press1Mode = 'fail';
  let press1Seen = 0;
  let press2Seen = 0;
  await page.route(`**/api/threads/${made.id}/cards/cmd-1/press`, async (route) => {
    press1Seen += 1;
    if (press1Mode === 'fail') await route.abort('failed');
    else await route.fulfill({ status: 200, json: { ok: true } });
  });
  await page.route(`**/api/threads/${made.id}/cards/cmd-2/press`, async (route) => {
    press2Seen += 1;
    await route.fulfill({ status: 200, json: { ok: true } });
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const card1 = page.locator('#card-cmd-1');
  const card2 = page.locator('#card-cmd-2');
  await expect(card1.getByRole('button', { name: 'Decline' })).toBeEnabled();
  await expect(card2.getByRole('button', { name: 'Stop' })).toBeEnabled();

  // Part A (304 path + 'refreshing'):
  // Hold delayed old poll (call 2), trigger overlapping cmd-1 Decline (fails) and cmd-2 Stop (succeeds).
  await gateSignals[2].started;
  await card1.getByRole('button', { name: 'Decline' }).click();
  await expect.poll(() => press1Seen).toBe(1);
  await card2.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(() => press2Seen).toBe(1);

  // Release call 2 (fail) -> call 3 fails -> cmd-2 starts call 4 BEFORE cmd-1 sets 'refreshing'.
  gates[2].release('fail');
  await gateSignals[4].started;
  await expect(card1.getByRole('button', { name: 'Decline' })).toBeDisabled();
  await expect(card2.getByRole('button', { name: 'Stopping…' })).toBeDisabled();

  // Call 4 returns 304: it started before cmd-1 entered 'refreshing', so cmd-1 stays disabled while cmd-2 completes without recomputing chatSig.
  const sigBeforeCall4 = await page.evaluate(() => window.__chatSigCalls);
  gates[4].release('304');
  await gateSignals[5].started;
  await expect(card2.getByRole('button', { name: 'Stop' })).toBeEnabled();
  await expect(card1.getByRole('button', { name: 'Decline' })).toBeDisabled();
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigBeforeCall4);

  // Call 5 started after cmd-1 entered 'refreshing', so 304 clears cmd-1 without recomputing chatSig.
  const sigBefore304Clear = await page.evaluate(() => window.__chatSigCalls);
  gates[5].release('304');
  await expect(card1.getByRole('button', { name: 'Decline' })).toBeEnabled();
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigBefore304Clear);

  // Part B (200 path + 'refreshing-stop'):
  // Hold delayed old poll (call 6), trigger overlapping cmd-2 Stop (succeeds) and cmd-1 Decline (succeeds).
  press1Mode = 'ok';
  await gateSignals[6].started;
  await card2.getByRole('button', { name: 'Stop' }).click();
  await expect.poll(() => press2Seen).toBe(2);
  await card1.getByRole('button', { name: 'Decline' }).click();
  await expect.poll(() => press1Seen).toBe(2);

  // Release call 6 (fail) -> call 7 fails -> cmd-1 starts call 8 BEFORE cmd-2 sets 'refreshing-stop'.
  gates[6].release('fail');
  await gateSignals[8].started;
  await expect(card2.getByRole('button', { name: 'Stopping…' })).toBeDisabled();

  // Call 8 returns 200 (cmd-1 declined, cmd-2 still running): cmd-2 MUST remain in 'refreshing-stop' until call 9.
  cmd1State = 'declined';
  gates[8].release('200');
  await gateSignals[9].started;
  await expect(card1).toContainText('Declined');
  await expect(card2.getByRole('button', { name: 'Stopping…' })).toBeDisabled();

  // Call 9 returns 200 and clears 'refreshing-stop'.
  gates[9].release('200');
  await expect(card2.getByRole('button', { name: 'Stop' })).toBeEnabled();
});

test('rate-limit banner expiry on 304 shifts geometry and marks newly visible notices without full render', { tag: '@firefox' }, async ({ page }) => {
  test.setTimeout(60000);
  await page.clock.install();
  await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) });
    if (!res.ok) throw new Error('preferences ' + res.status);
  });
  const asstId = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
  await installChatSigCounter(page, 'Shift sentinel');

  const futureIso = new Date(Date.now() + 5000).toISOString();
  let chat304s = 0;
  await page.route(latestChat(asstId), async (route) => {
    const reqHeaders = route.request().headers();
    if (reqHeaders['if-none-match'] === '"asst-rl-v1"') {
      chat304s += 1;
      await route.fulfill({ status: 304, headers: { etag: '"asst-rl-v1"' }, body: '' });
      return;
    }
    const response = await route.fetch({ url: route.request().url().split('?')[0] });
    const json = await response.json();
    const fillers = Array.from({ length: 2 }, (_, idx) => ({
      type: 'human',
      text: idx === 0 ? 'Shift sentinel' : `Filler message ${idx}`,
      at: new Date(Date.UTC(2026, 0, 1, 0, idx)).toISOString(),
    }));
    json.items = [
      ...fillers,
      { type: 'notice', id: 'notice-shift-1', thread: 'source-1', project: 'proj', title: 'Source One', text: 'Shifted update', at: '2026-01-01T00:20:00.000Z' },
      { type: 'assistant', text: 'Trailing line 1', at: '2026-01-01T00:21:00.000Z' },
      { type: 'assistant', text: 'Trailing line 2', at: '2026-01-01T00:22:00.000Z' },
      { type: 'assistant', text: 'Trailing line 3', at: '2026-01-01T00:23:00.000Z' },
    ];
    json.thread.sessions = [{
      name: 'wc-asst-rl',
      role: 'lead',
      live: true,
      ready: true,
      account: 'acct-1',
      limited_until: futureIso,
      queue: [],
    }];
    await route.fulfill({ status: 200, headers: { etag: '"asst-rl-v1"' }, json });
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${asstId}`);
  await expect(page.locator('#lead-wait')).toBeVisible();
  const sigCallsAfterLoad = await page.evaluate(() => window.__chatSigCalls);
  expect(sigCallsAfterLoad).toBe(1);

  // Keep scrollY === 0 and size the first chat bubble so notice-shift-1 sits just below the composer top
  // while #lead-wait is visible, and scrollHeight exceeds innerHeight + 100 (so place.near is false).
  const placed = await page.evaluate(() => {
    const row = document.querySelector('[data-notice-id="notice-shift-1"]');
    const first = document.querySelector('#chat > *');
    const last = document.querySelector('#chat > *:last-child');
    const composer = document.getElementById('composer');
    const waitEl = document.getElementById('lead-wait');
    if (!row || !first || !last || !composer || !waitEl) return { ok: false };
    window.scrollTo(0, 0);
    const waitH = waitEl.getBoundingClientRect().height;
    const composerTop = composer.getBoundingClientRect().top;
    const currentTop = row.getBoundingClientRect().top;
    const delta = (composerTop + 10) - currentTop;
    if (delta > 0) first.style.marginBottom = (parseFloat(getComputedStyle(first).marginBottom) + delta) + 'px';
    last.style.marginBottom = '300px';
    return {
      ok: true,
      waitH,
      scrollY: window.scrollY,
      rowTop: row.getBoundingClientRect().top,
      composerTop: composer.getBoundingClientRect().top,
      scrollHeight: document.body.scrollHeight,
      innerHeight: window.innerHeight,
    };
  });
  expect(placed.ok).toBe(true);
  expect(placed.waitH).toBeGreaterThan(20);
  expect(placed.scrollY).toBe(0);
  expect(placed.rowTop).toBeGreaterThan(placed.composerTop);
  expect(placed.rowTop).toBeLessThan(placed.composerTop + 20);
  expect(placed.scrollHeight).toBeGreaterThan(placed.innerHeight + 100);
  await page.evaluate((tid) => localStorage.removeItem('wc-seen-notices:' + tid), asstId);

  await page.clock.fastForward(8000);
  await expect.poll(() => chat304s, { timeout: 10000 }).toBeGreaterThanOrEqual(1);
  await expect(page.locator('#lead-wait')).toBeHidden({ timeout: 8000 });
  await expect.poll(() => page.evaluate((tid) => localStorage.getItem('wc-seen-notices:' + tid) || '', asstId), { timeout: 5000 }).toContain('notice-shift-1');
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigCallsAfterLoad);
});

test('rate-limit banner clears and composer enables when deadline elapses during 304 polls', async ({ page }) => {
  test.setTimeout(60000);
  await page.clock.install();
  const made = await ctx.make({ cli: 'claude' });
  await installChatSigCounter(page, 'Rate-limit sentinel');

  const futureIso = new Date(Date.now() + 5000).toISOString();
  let chat304s = 0;
  await page.route(latestChat(made.id), async (route) => {
    const reqHeaders = route.request().headers();
    if (reqHeaders['if-none-match'] === '"rl-v1"') {
      chat304s += 1;
      await route.fulfill({ status: 304, headers: { etag: '"rl-v1"' }, body: '' });
      return;
    }
    const response = await route.fetch({ url: route.request().url().split('?')[0] });
    const json = await response.json();
    json.items = [{ type: 'human', text: 'Rate-limit sentinel', at: '2026-01-01T00:00:00.000Z' }];
    json.thread.sessions = [{
      name: 'wc-rl-lead',
      role: 'lead',
      live: true,
      ready: true,
      account: 'acct-1',
      limited_until: futureIso,
      queue: [],
    }];
    await route.fulfill({ status: 200, headers: { etag: '"rl-v1"' }, json });
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#lead-wait')).toBeVisible();
  await expect(page.locator('#lead-wait')).toContainText('to refill');
  const sigCallsAfterLoad = await page.evaluate(() => window.__chatSigCalls);
  expect(sigCallsAfterLoad).toBe(1);

  await page.clock.fastForward(8000);
  await expect.poll(() => chat304s, { timeout: 10000 }).toBeGreaterThanOrEqual(1);
  await expect(page.locator('#lead-wait')).toBeHidden({ timeout: 8000 });
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigCallsAfterLoad);
});

test('failed Send now POST followed by unchanged 304 restores Send now without recomputing chatSig', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.patch(made.id, (t) => {
    Object.assign(t.sessions[0], {
      cli: 'claude',
      ready: true,
      turn_ended: false,
      queue: [{ text: 'Queued follow-up', source: 'user', at: '2026-01-01T00:00:05.000Z' }],
    });
    t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
  });
  await installChatSigCounter(page, 'Send now sentinel');

  let chat304s = 0;
  await page.route(latestChat(made.id), async (route) => {
    const reqHeaders = route.request().headers();
    if (reqHeaders['if-none-match'] === '"send-now-v1"') {
      chat304s += 1;
      await route.fulfill({ status: 304, headers: { etag: '"send-now-v1"' }, body: '' });
      return;
    }
    const response = await route.fetch({ url: route.request().url().split('?')[0] });
    const json = await response.json();
    json.items = [{ type: 'human', text: 'Send now sentinel', at: '2026-01-01T00:00:00.000Z' }];
    await route.fulfill({ status: 200, headers: { etag: '"send-now-v1"' }, json });
  });

  let sendStarted;
  const sendStartedPromise = new Promise((r) => { sendStarted = r; });
  let releaseSend;
  const sendGate = new Promise((r) => { releaseSend = r; });
  await page.route(`**/api/threads/${made.id}/send-now`, async (route) => {
    sendStarted();
    await sendGate;
    await route.fulfill({ status: 500, json: { error: 'send-now failed' } });
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const sendBtn = page.locator('.send-now');
  await expect(sendBtn).toHaveText('Send now');
  await expect(sendBtn).toBeEnabled();

  await sendBtn.click();
  await sendStartedPromise;
  await expect(sendBtn).toHaveText('Sending…');
  await expect(sendBtn).toBeDisabled();

  const sigCallsWhileSending = await page.evaluate(() => window.__chatSigCalls);
  const chat304sBefore = chat304s;
  releaseSend();

  await expect.poll(() => chat304s, { timeout: 10000 }).toBeGreaterThan(chat304sBefore);
  await expect(sendBtn).toHaveText('Send now', { timeout: 5000 });
  await expect(sendBtn).toBeEnabled();
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigCallsWhileSending);
});

test('successful Send now held until transcript poll renders leaves one human bubble across matching 304s', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  ctx.enrollForSendNow(made.sessions[0]);
  const text = 'Already shown at POST settlement';
  const at = new Date().toISOString();
  await installChatSigCounter(page, text);
  await ctx.patch(made.id, (t) => {
    Object.assign(t.sessions[0], {
      cli: 'claude',
      ready: true,
      turn_ended: false,
      queue: [{ text, source: 'user', at }],
    });
    t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
  });

  let afterReply = false;
  const refreshStatuses = [];
  let sigCallsBeforeReply = 0;
  page.on('response', (res) => {
    if (afterReply && new URL(res.url()).pathname.endsWith('/' + made.id + '/chat')) {
      refreshStatuses.push(res.status());
    }
  });
  await page.route(`**/api/threads/${made.id}/send-now`, async (route) => {
    const res = await route.fetch();
    expect(await res.json()).toEqual({ sent: true });
    const remote = ctx.machine.sessions.get(made.sessions[0].name);
    remote.transcript = JSON.stringify({
      type: 'user',
      uuid: 'input-1',
      origin: { kind: 'human' },
      timestamp: at,
      message: { role: 'user', content: text },
    }) + '\n';
    await expect(page.locator('#chat .human:not(.pending)')).toHaveText(text, { timeout: 8000 });
    await expect.poll(async () => {
      const items = await page.evaluate(async (id) => {
        const response = await fetch(`/wheelchair/api/threads/${id}/chat`);
        return (await response.json()).items;
      }, made.id);
      return items.filter(item => item.type === 'human').map(item => ({ text: item.text, session: item.session }));
    }).toEqual([{ text, session: made.sessions[0].name }]);
    sigCallsBeforeReply = await page.evaluate(() => window.__chatSigCalls);
    afterReply = true;
    await route.fulfill({ response: res });
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.send-now')).toBeEnabled();
  await page.locator('.send-now').click();

  await expect.poll(() => refreshStatuses.filter((s) => s === 304).length, { timeout: 10000 }).toBeGreaterThanOrEqual(2);
  await expect(page.locator('#chat .human')).toHaveCount(1, { timeout: 5000 });
  await expect(page.locator('#chat .pending')).toHaveCount(0);
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigCallsBeforeReply);
});

// Synthetic history exercises the real hub and browser paging together.
async function longCardHistory(count = 130) {
  const made = await ctx.make({ cli: 'claude' });
  const start = Date.now() - 1000000;
  await ctx.patch(made.id, (t) => {
    for (let i = 0; i < count; i++) {
      const at = new Date(start + i * 1000).toISOString();
      t.cards.push(needs(`history-${i}`, `History marker ${i}`, at));
    }
  });
  return { made, start };
}

test('long history loads older by keyboard and keeps the visible anchor', { tag: '@firefox' }, async ({ page }) => {
  const { made } = await longCardHistory();
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#card-history-129')).toBeVisible();
  await expect(page.locator('#card-history-0')).toHaveCount(0);
  expect(await page.locator('#chat [data-card]').count()).toBeLessThanOrEqual(50);
  expect(await page.evaluate(() => window.find('History marker 0'))).toBe(false);
  const older = page.getByRole('button', { name: /load older/i });
  await older.focus();
  const anchor = page.locator('#card-history-80');
  await anchor.scrollIntoViewIfNeeded();
  const before = await anchor.evaluate((el) => el.getBoundingClientRect().top);
  await older.focus({ preventScroll: true });
  await page.keyboard.press('Enter');
  await expect(page.locator('#card-history-79')).toHaveCount(1);
  expect(Math.abs((await anchor.evaluate((el) => el.getBoundingClientRect().top)) - before)).toBeLessThanOrEqual(3);
  expect(await page.evaluate(() => window.find('History marker 79'))).toBe(true);
});

test('a historical insertion at the loaded page seam preserves order and anchor', { tag: '@firefox' }, async ({ page }) => {
  const { made, start } = await longCardHistory();
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#card-history-80')).toHaveCount(1);
  await page.getByRole('button', { name: /load older/i }).click();
  await expect(page.locator('#card-history-79')).toHaveCount(1);
  const originals = await page.locator('#chat [data-card]').evaluateAll((nodes) => nodes.map((n) => n.dataset.card));
  expect(originals).toHaveLength(100);
  const anchor = page.locator('#card-history-80');
  // Make the row on the newer side of the seam the first visible entry.
  await anchor.evaluate((node) => {
    const covered = Math.max(...['head', 'dead', 'pinned'].map((id) => {
      const above = document.getElementById(id);
      const rect = above.getBoundingClientRect();
      return above.hidden || !rect.height ? 0 : rect.bottom;
    }));
    window.scrollBy(0, node.getBoundingClientRect().top - covered - 2);
  });
  const before = await anchor.evaluate((el) => el.getBoundingClientRect().top);
  const at = new Date(start + 79500).toISOString();
  await ctx.patch(made.id, (t) => t.cards.splice(80, 0, needs('seam-insert', 'Inserted at the seam', at)));
  await expect(page.locator('#card-seam-insert')).toHaveCount(1, { timeout: 10000 });
  const ids = await page.locator('#chat [data-card]').evaluateAll((nodes) => nodes.map((n) => n.dataset.card));
  const expected = [...originals];
  expected.splice(expected.indexOf('history-80'), 0, 'seam-insert');
  const expectedIds = new Set(expected);
  expect(ids.filter((id) => expectedIds.has(id))).toEqual(expected);
  expect(Math.abs((await anchor.evaluate((el) => el.getBoundingClientRect().top)) - before)).toBeLessThanOrEqual(3);
});

test('following a multi-page append keeps every new row reachable', { tag: '@firefox' }, async ({ page }) => {
  const { made, start } = await longCardHistory();
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#card-history-129')).toHaveCount(1);
  await expect(page.locator('#card-history-0')).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await ctx.patch(made.id, (t) => {
    for (let i = 130; i < 240; i++) {
      const at = new Date(start + i * 1000).toISOString();
      t.cards.push(needs(`history-${i}`, `History marker ${i}`, at));
    }
  });
  await expect(page.locator('#card-history-239')).toHaveCount(1, { timeout: 10000 });
  await expect(page.locator('#card-history-130')).toHaveCount(0);
  for (const boundary of [140, 90]) {
    await page.getByRole('button', { name: /load older/i }).click();
    await expect(page.locator(`#card-history-${boundary}`)).toHaveCount(1);
  }
  for (let i = 130; i < 240; i++) await expect(page.locator(`#card-history-${i}`)).toHaveCount(1);
});

test('an anchored reader can jump to latest after a multi-page append', { tag: '@firefox' }, async ({ page }) => {
  const { made, start } = await longCardHistory();
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: /load older/i }).click();
  const anchor = page.locator('#card-history-79');
  await expect(anchor).toHaveCount(1);
  await anchor.scrollIntoViewIfNeeded();
  const before = await anchor.evaluate((el) => el.getBoundingClientRect().top);
  await ctx.patch(made.id, (t) => {
    for (let i = 130; i < 240; i++) {
      const at = new Date(start + i * 1000).toISOString();
      t.cards.push(needs(`history-${i}`, `History marker ${i}`, at));
    }
  });
  const latest = page.getByRole('button', { name: /jump to the latest message/i });
  await expect(latest).toBeVisible({ timeout: 10000 });
  expect(Math.abs((await anchor.evaluate((el) => el.getBoundingClientRect().top)) - before)).toBeLessThanOrEqual(3);
  await latest.click();
  await expect(page.locator('#card-history-239')).toBeVisible();
  await expect(page.locator('#card-history-190')).toHaveCount(1);
  await page.getByRole('button', { name: /load older/i }).click();
  await expect(page.locator('#card-history-189')).toHaveCount(1);
});

test('an older response held across import cannot restore old rows or clear the new queue', async ({ page }) => {
  const { made } = await longCardHistory();
  let release;
  let held = false;
  let released = false;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route(`**/api/threads/${made.id}/chat?**`, async (route) => {
    if (!held && new URL(route.request().url()).searchParams.has('older')) {
      held = true;
      const response = await route.fetch();
      await gate;
      await route.fulfill({ response });
      released = true;
    } else await route.continue();
  });
  try {
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#card-history-129')).toHaveCount(1);
    await page.getByRole('button', { name: /load older/i }).click();
    await expect.poll(() => held, { timeout: 5000 }).toBe(true);
    const cutoff = new Date().toISOString();
    await ctx.patch(made.id, (t) => {
      t.imported = { at: cutoff, history: [] };
      t.cards.push(needs('after-import', 'After import', new Date(Date.now() + 1000).toISOString()));
      const queue = [];
      Object.assign(t.sessions[0], { queue, live: true, ready: true, turn_ended: false });
      t.queues = { [t.sessions[0].name]: queue };
    });
    await expect(page.locator('#card-after-import')).toHaveCount(1, { timeout: 10000 });
    await page.locator('#msg').fill('Pending after import');
    await page.locator('#send').click();
    await expect(page.locator('#chat .pending')).toContainText('Pending after import');
    release();
    await expect.poll(() => released, { timeout: 5000 }).toBe(true);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.locator('#card-history-79')).toHaveCount(0);
    await expect(page.locator('#card-after-import')).toHaveCount(1);
    await expect(page.locator('#chat .pending')).toContainText('Pending after import');
  } finally { release(); }
});

test('an unloaded question withdrawn elsewhere keeps its historical row and note without actions', async ({ page }) => {
  const { made, start } = await longCardHistory();
  const at = new Date(start + 1000).toISOString();
  await ctx.patch(made.id, (t) => t.cards.splice(2, 0, { id: 'old-question', kind: 'question', question: 'Old question?', options: [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }], at, created_at: at, answered: false }));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#card-history-129')).toHaveCount(1);
  await expect(page.locator('#chat #card-old-question')).toHaveCount(0);
  await ctx.patch(made.id, (t) => Object.assign(t.cards.find((c) => c.id === 'old-question'), { answered: true, retracted_at: new Date().toISOString(), retracted_note: 'Changed elsewhere' }));
  await page.goto(ctx.server.url + '/app/thread?id=' + made.id + '#card-old-question');
  const card = page.locator('#chat #card-old-question');
  await expect(card).toBeFocused();
  await expect(card).toContainText('Withdrawn · Changed elsewhere');
  await expect(card.locator('button:enabled')).toHaveCount(0);
  await expect(card).toHaveAttribute('id', 'card-old-question');
});

test('the active decision jump and card link find old history and reflect an answer from another tab', async ({ page }) => {
  const { made, start } = await longCardHistory();
  const at = new Date(start + 500).toISOString();
  await ctx.patch(made.id, (t) => {
    for (const entry of t.cards) entry.answered = true;
    t.cards.splice(1, 0, {
      id: 'historic-decision', kind: 'question', question: 'Earlier decision', at, answered: false,
      options: [{ id: 'go', label: 'Pick this answer', consequence: 'Record the choice' }],
    });
  });
  const url = ctx.server.url + '/app/thread?id=' + made.id;
  await page.goto(url);
  const card = page.locator('#card-historic-decision');
  await expect(card).toHaveCount(0);
  await page.locator('#jump-decision').click();
  await expect(card).toBeFocused();
  await expect(card.getByRole('button', { name: /Pick this answer/ })).toBeEnabled();
  const other = await page.context().newPage();
  try {
    await other.goto(url + '#card-historic-decision');
    await other.locator('#card-historic-decision').getByRole('button', { name: /Pick this answer/ }).click();
    await expect(card).toHaveClass(/is-answered/, { timeout: 10000 });
    await expect(card.getByRole('button', { name: /Pick this answer/ })).toBeDisabled();
    await expect(page.locator('#jump-decision')).toBeHidden();
    await expect(card).toHaveCount(1);
  } finally { await other.close(); }
});

test('Files selects the latest artifact card when an older copy is outside the window', async ({ page }) => {
  const { made, start } = await longCardHistory();
  await page.setViewportSize({ width: 1280, height: 900 });
  await ctx.patch(made.id, (t) => {
    const artifact = { kind: 'artifact', plan: 'fixture', artifact: 'shared-flow', format: 'html' };
    t.cards.unshift({ ...artifact, id: 'old-flow', title: 'Old flow', at: new Date(start - 1000).toISOString() });
    t.cards.push({ ...artifact, id: 'current-flow', title: 'Current flow', at: new Date(start + 140000).toISOString() });
  });
  await page.goto(ctx.server.url + '/app/thread?id=' + made.id);
  await expect(page.locator('#chat #card-old-flow')).toHaveCount(0);
  await expect(page.locator('#chat #card-current-flow')).toHaveCount(1);
  const files = page.locator('#files');
  await expect(files.getByRole('link', { name: 'Current flow' })).toHaveAttribute('href', /card=current-flow/);
  await expect(files.getByRole('link', { name: 'Old flow' })).toHaveCount(0);
});

test('a historical Done card keeps merged badges without the merge receipt page', async ({ page }) => {
  const { made, start } = await longCardHistory(150);
  const prs = [
    { repo: 'primary', pr_url: 'https://github.com/example/primary/pull/1' },
    { repo: 'secondary', pr_url: 'https://github.com/example/secondary/pull/2' },
  ];
  await ctx.patch(made.id, (t) => {
    t.cards.unshift({ kind: 'done', id: 'historic-done', title: 'Completed in both repos', prs, head: 'a'.repeat(40), at: new Date(start - 1000).toISOString() });
    t.cards.splice(76, 0, { kind: 'merged', id: 'historic-receipt', prs, at: new Date(start + 74500).toISOString() });
  });
  await page.goto(ctx.server.url + '/app/thread?id=' + made.id + '#card-historic-done');
  const card = page.locator('#chat #card-historic-done');
  await expect(card).toBeFocused();
  await expect(page.locator('#chat #card-historic-receipt')).toHaveCount(0);
  await expect(card.locator('.mr-pr .badge')).toHaveText(['1 · Merged', '2 · Merged']);
});

test('an unloaded card link survives a historical edit between opening and lookup', async ({ page }) => {
  const { made, start } = await longCardHistory();
  let lookups = 0;
  await page.route((url) => url.pathname.endsWith('/threads/' + made.id + '/chat') && url.searchParams.get('card') === 'history-5', async (route) => {
    if (++lookups === 1) {
      await ctx.patch(made.id, (t) => t.cards.splice(57, 0, needs('lookup-race-row', 'Inserted during card lookup', new Date(start + 56500).toISOString())));
    }
    await route.continue();
  });
  await page.goto(ctx.server.url + '/app/thread?id=' + made.id + '#card-history-5');
  const card = page.locator('#chat #card-history-5');
  await expect(card).toBeFocused({ timeout: 10000 });
  expect(lookups).toBeGreaterThanOrEqual(2);
  await expect(card).toHaveCount(1);
});

test('a bottom follower reaches the latest page after a historical edit and disjoint append', { tag: '@firefox' }, async ({ page }) => {
  const { made, start } = await longCardHistory();
  await page.goto(ctx.server.url + '/app/thread?id=' + made.id);
  await expect(page.locator('#card-history-129')).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await ctx.patch(made.id, (t) => {
    t.cards[100].title = 'A revised earlier row';
    for (let i = 130; i < 240; i++) {
      const at = new Date(start + i * 1000).toISOString();
      t.cards.push(needs(`history-${i}`, `History marker ${i}`, at));
    }
  });
  await expect(page.locator('#card-history-239')).toBeInViewport({ timeout: 10000 });
  await expect(page.locator('#card-history-129')).toHaveCount(0);
  await page.getByRole('button', { name: 'Load older messages' }).click();
  await expect(page.locator('#card-history-189')).toHaveCount(1);
});

test('an off-page comparison keeps its selected media and focus across a report revision', { tag: '@firefox' }, async ({ page }) => {
  const { made, start } = await longCardHistory();
  const marker = 'card:history-5:1', key = 'comparison:report', exact = key + ':second';
  const at = new Date(start + 5000).toISOString();
  const built = { availability: 'unavailable', reason: 'Built image was removed.' };
  const mockup = { file: 'docs/plans/dark/graphs/home.html', width: 390, height: 844 };
  const entries = [
    { id: 'first', name: 'Today', built },
    { id: 'second', name: 'Thread', status: 'unreported', built, mockup: { ...mockup, availability: 'retryable', reason: 'Mockup source is temporarily unreachable.' } },
  ];
  const lookups = [];
  const revisions = [];
  let mediaReadable = false;
  await page.route((url) => url.pathname.endsWith(`/api/threads/${made.id}/chat`), async (route) => {
    const request = route.request(), url = new URL(request.url());
    const target = url.searchParams.get('row');
    const headers = { ...request.headers() };
    delete headers['if-none-match'];
    if (target === key || target === exact) {
      url.searchParams.set('row', marker);
      lookups.push(target);
    }
    const response = await route.fetch({ url: url.toString(), headers });
    const json = await response.json();
    const rowIndex = json.page.rows.findIndex((row) => row.key === marker);
    if (rowIndex >= 0) {
      // Edit the real marker's public title to evolve the hub's prefix proof. Every page
      // shares that revision, while the timestamp and the projected row identity stay fixed.
      const summary = json.card_bodies['history-5'].title;
      const publicEntries = summary === 'Updated report summary.'
        ? [entries[0], { ...entries[1], mockup: { ...mockup, availability: 'available' } }]
        : entries;
      json.page.rows[rowIndex] = { key, kind: 'comparison', at, comparison: { id: 'report', byline: 'Verifier · attempt 2 · verifier 1', summary, entries: publicEntries } };
      if (target === exact) json.comparison_target = { group: 'report', entry: 'second' };
    }
    revisions.push(json.page.revision);
    await fulfillChatJson(route, response, json);
  });
  await page.route('**/comparison/report/second/mockup', (route) => route.fulfill(mediaReadable
    ? { contentType: 'text/html', body: '<h1>Exact mockup</h1>' }
    : { status: 503, body: 'Unavailable' }));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const group = page.locator(`[data-key="${key}"]`);
  await expect(page.locator('#card-history-129')).toBeVisible();
  await expect(group).toHaveCount(0);
  await page.evaluate((hash) => { location.hash = hash; }, '#row-' + encodeURIComponent(exact));
  const choice = group.getByRole('button', { name: /Thread/ });
  await expect(choice).toBeFocused();
  await expect(choice).toHaveAttribute('aria-current', 'true');
  expect(lookups).toContain(exact);
  await expect(group.locator('.mg-caption')).toHaveText('History marker 5');
  await expect(group.getByText('Built image was removed.')).toBeVisible();
  const retry = group.getByRole('button', { name: 'Retry mockup' });
  await retry.click();
  await expect(group.getByText('Still unavailable. Please try again.')).toBeVisible();
  mediaReadable = true;
  await retry.click();
  await expect(page.frameLocator(`[data-key="${key}"] iframe`).getByText('Exact mockup')).toBeVisible();
  await expect(group.getByRole('link', { name: /Open full size.*Mockup/ })).toBeFocused();
  await choice.focus();
  const iframe = group.locator('iframe');
  const initialFrame = await iframe.elementHandle();
  const before = await group.evaluate((node) => node.getBoundingClientRect().top);
  const previousRevision = revisions.at(-1);

  await ctx.patch(made.id, (thread) => { thread.cards.find((card) => card.id === 'history-5').title = 'Updated report summary.'; });
  await expect(group.locator('.mg-caption')).toHaveText('Updated report summary.', { timeout: 10000 });
  expect(revisions.at(-1)).not.toBe(previousRevision);
  await expect(group.locator('.mg-title')).toHaveText('Thread');
  await expect(choice).toBeFocused();
  expect(await iframe.evaluate((node, original) => node === original, initialFrame)).toBe(true);
  expect(Math.abs((await group.evaluate((node) => node.getBoundingClientRect().top)) - before)).toBeLessThanOrEqual(3);
});

test('delivery retry stays in flight once and refreshes after a no-op', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.patch(made.id, t => {
    Object.assign(t.sessions[0], { ready: true, turn_ended: false, queue: [{ text: 'Pending delivery', source: 'user', at: '2026-01-01T00:00:05.000Z' }] });
    t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
  });
  let delivery = { state: 'delayed', retry_token: 'current-token' };
  await page.route(latestChat(made.id), async route => {
    const { response, json } = await fetchUnconditionalChat(route);
    json.thread.sessions.find(s => s.role === 'lead' && s.live).delivery = delivery;
    await fulfillChatJson(route, response, json);
  });
  let release, started;
  const gate = new Promise(r => { release = r; });
  const begun = new Promise(r => { started = r; });
  let calls = 0;
  await page.route(`**/api/threads/${made.id}/retry-delivery`, async route => {
    calls++; started(); await gate;
    delivery = { state: 'working' };
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const button = page.locator('#queued-note button');
  await button.click(); await begun;
  await expect(button).toBeDisabled();
  await expect(button).toHaveText('Retrying…');
  release();
  await expect(page.locator('#queued-note')).toContainText('lead working');
  await expect(page.locator('#queued-note button')).toHaveCount(0);
  expect(calls).toBe(1);
  await expect(page.locator('.bubble.pending').filter({ hasText: 'Pending delivery' })).toBeVisible();
});
