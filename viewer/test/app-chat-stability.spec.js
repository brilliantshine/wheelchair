'use strict';
// The thread chat updates in place (mockup-polish T1): mockups never reload, the reader keeps
// their place, mockup boxes have their height up front, and image links open the picture page.
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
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

test('new cards and a lead-state change leave mockups loaded and the reader in place', async ({ page }) => {
  const made = await seed();
  const t0 = Date.now() - 600000;
  const at = (n) => new Date(t0 + n * 1000).toISOString();
  await ctx.patch(made.id, (t) => t.cards.push(needs('n1', 'First note', at(1))));
  await mockupCard(made, 'Mockup one', at(2));
  await ctx.patch(made.id, (t) => t.cards.push(needs('n2', 'Second note', at(3))));
  await mockupCard(made, 'Mockup two', at(4));
  await ctx.patch(made.id, (t) => t.cards.push(needs('n3', 'Third note', at(5))));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.card-diagram iframe')).toHaveCount(2);
  for (const f of await page.locator('.card-diagram iframe').elementHandles()) {
    const frame = await f.contentFrame();
    await frame.waitForSelector('#proof');
    await frame.waitForLoadState('load');
  }
  // Count loads from now on, and make the browser's own scroll anchoring unable to hide a missing fix.
  await page.addStyleTag({ content: 'html, body { overflow-anchor: none !important; }' });
  await page.evaluate(() => {
    window.__frames = [...document.querySelectorAll('.card-diagram iframe')]; window.__loads = [0, 0];
    window.__frames.forEach((f, i) => f.addEventListener('load', () => { window.__loads[i] += 1; }));
  });
  // Scroll into the middle of the first mockup.
  await page.evaluate(() => { const r = document.querySelector('.card-diagram').getBoundingClientRect(); window.scrollTo(0, window.scrollY + r.top + 150); });
  const before = await page.evaluate(() => {
    const top = [...document.querySelectorAll('#chat > *')].find((n) => n.getBoundingClientRect().bottom > 5 && n.dataset.card);
    return { id: top.dataset.card, top: top.getBoundingClientRect().top, y: window.scrollY };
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
  expect(after.same).toEqual([true, true]);
  expect(after.loads).toEqual([0, 0]);
  const moved = await page.evaluate((id) => document.querySelector('#chat [data-card="' + id + '"]').getBoundingClientRect().top, before.id);
  expect(Math.abs(moved - before.top)).toBeLessThanOrEqual(2);
});

test('scrolled to the bottom, a new card comes into view', async ({ page }) => {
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
  await page.route('**/artifact-html**', async (route) => { await gate; await route.continue(); });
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

test('an entry hidden under the sticky header is not the scroll anchor', async ({ page }) => {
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

test('an entry hidden behind the composer is not the scroll anchor', async ({ page }) => {
  const made = await seed();
  const t0 = Date.now() - 600000;
  const at = (n) => new Date(t0 + n * 1000).toISOString();
  await ctx.patch(made.id, (t) => t.cards.push(needs('n0', 'Top note', at(0.5))));
  const first = await mockupCard(made, 'Visible mockup', at(2));
  await mockupCard(made, 'Next mockup', at(3));
  for (let i = 0; i < 3; i++) await ctx.patch(made.id, (t) => t.cards.push(needs('tail' + i, 'Tail note ' + i, at(4 + i))));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.card-diagram iframe')).toHaveCount(2);
  await page.addStyleTag({ content: 'html, body { overflow-anchor: none !important; scroll-padding: 0 !important; }' });
  // The first mockup's bottom 4px above the composer, so the row after it starts behind the composer
  // and the first mockup is the only entry between the top bars and the composer.
  const setup = await page.evaluate((id) => {
    const card = document.getElementById('card-' + id);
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

  await page.route(`**/api/threads/${made.id}/chat`, async (route) => {
    const reqHeaders = route.request().headers();
    seenIfNoneMatch.push(reqHeaders['if-none-match'] || null);
    const response = await route.fetch();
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

  let mode = 'ok';
  await page.route(`**/api/threads/${made.id}/chat`, async (route) => {
    const reqHeaders = route.request().headers();
    if (mode === 'fail') {
      await route.fulfill({ status: 500, json: { error: 'temporary outage' } });
      return;
    }
    if (reqHeaders['if-none-match'] === '"cmd-v1"') {
      await route.fulfill({ status: 304, headers: { etag: '"cmd-v1"' }, body: '' });
      return;
    }
    const response = await route.fetch();
    const json = await response.json();
    await route.fulfill({ status: 200, headers: { etag: '"cmd-v1"' }, json });
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const card = page.locator('#card-cmd-1');
  await expect(card).toBeVisible();

  // Trigger a load error, then recover via 304.
  mode = 'fail';
  await expect(page.locator('#error')).toContainText('temporary outage', { timeout: 8000 });
  mode = 'ok';
  await expect(page.locator('#error')).toBeHidden({ timeout: 8000 });

  // Fail a command press + its forced poll so commandSending enters 'refreshing',
  // then let the next 304 poll complete and clear the pending state.
  let pressCount = 0;
  await page.route(`**/api/threads/${made.id}/cards/cmd-1/press`, async (route) => {
    pressCount += 1;
    mode = 'fail';
    await route.abort('failed');
  });
  await card.getByRole('button', { name: 'Decline' }).click();
  await expect.poll(() => pressCount).toBe(1);
  await expect(card.getByRole('button', { name: 'Decline' })).toBeDisabled({ timeout: 5000 });

  mode = 'ok';
  await expect(card.getByRole('button', { name: 'Decline' })).toBeEnabled({ timeout: 8000 });
  await expect(page.locator('#error')).toBeHidden();
});

test('out-of-order chat response during verification save does not apply data or validator', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const made = await ctx.make({ cli: 'claude' });
  let chatCalls = 0;
  let releaseHeld = null;
  let heldStarted = null;
  const heldStartedPromise = new Promise((r) => { heldStarted = r; });
  const seenIfNoneMatch = [];

  await page.route(`**/api/threads/${made.id}/chat`, async (route) => {
    chatCalls += 1;
    const reqHeaders = route.request().headers();
    seenIfNoneMatch.push(reqHeaders['if-none-match'] || null);
    const response = await route.fetch();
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

test('package polls skip full chat comparison on unchanged and unrelated changes, but update relevant roadmap', async ({ page }) => {
  const pkg = await ctx.make({ cli: 'claude' });
  await ctx.patch(pkg.id, (t) => {
    t.title = 'Package Alpha';
    t.package = { items: [{ title: 'Member One', thread_id: 'member-1', stage: null }] };
  });
  await installChatSigCounter(page, 'Package sentinel');

  let unrelatedTitle = 'Unrelated A';
  let unrelatedStage = 'idea';
  let memberStage = 'idea';
  let chat304s = 0;

  await page.route(`**/api/threads/${pkg.id}/chat`, async (route) => {
    const reqHeaders = route.request().headers();
    if (reqHeaders['if-none-match'] === '"pkg-v1"') {
      chat304s += 1;
      await route.fulfill({ status: 304, headers: { etag: '"pkg-v1"' }, body: '' });
      return;
    }
    const response = await route.fetch();
    const json = await response.json();
    json.items = [{ type: 'human', text: 'Package sentinel', at: '2026-01-01T00:00:00.000Z' }];
    await route.fulfill({ status: 200, headers: { etag: '"pkg-v1"' }, json });
  });

  await page.route('**/api/threads?view=list', async (route) => {
    await route.fulfill({
      status: 200,
      json: {
        threads: [
          { id: pkg.id, title: 'Package Alpha', package: { items: [{ title: 'Member One', thread_id: 'member-1' }] } },
          { id: 'member-1', title: 'Member One', package_of: pkg.id },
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

  // Unchanged 304 poll skips chatSig.
  await expect.poll(() => chat304s, { timeout: 10000 }).toBeGreaterThanOrEqual(1);
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigCallsAfterLoad);

  // Unrelated thread summary and stage changes also skip chatSig.
  unrelatedTitle = 'Unrelated B';
  unrelatedStage = 'building';
  const beforeUnrelated = chat304s;
  await expect.poll(() => chat304s, { timeout: 10000 }).toBeGreaterThanOrEqual(beforeUnrelated + 2);
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigCallsAfterLoad);

  // Relevant member stage change updates the roadmap on 304 without recomputing chatSig.
  memberStage = 'building';
  await expect(page.locator('.package-roadmap')).toContainText('Building', { timeout: 10000 });
  expect(await page.evaluate(() => window.__chatSigCalls)).toBe(sigCallsAfterLoad);
});

test('rate-limit banner clears and composer enables when deadline elapses during 304 polls', async ({ page }) => {
  test.setTimeout(60000);
  await page.clock.install();
  const made = await ctx.make({ cli: 'claude' });
  await installChatSigCounter(page, 'Rate-limit sentinel');

  const futureIso = new Date(Date.now() + 5000).toISOString();
  let chat304s = 0;
  await page.route(`**/api/threads/${made.id}/chat`, async (route) => {
    const reqHeaders = route.request().headers();
    if (reqHeaders['if-none-match'] === '"rl-v1"') {
      chat304s += 1;
      await route.fulfill({ status: 304, headers: { etag: '"rl-v1"' }, body: '' });
      return;
    }
    const response = await route.fetch();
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
