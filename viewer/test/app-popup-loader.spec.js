'use strict';

// The conversation pop-up loader (nav.js) fetches the scripts a page lacks. A script the page itself
// is still loading is not lacking: a second copy of voice.js hears every voice shortcut twice.
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

let ctx;

test.beforeAll(async () => {
  ctx = await startWorld();
});

test.afterAll(async () => {
  await ctx?.close();
});

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('the pop-up loader does not load a second copy of a page script that arrives after the pop-up data', async ({ page }) => {
  await signIn(page, ctx);
  await page.goto(`${ctx.server.url}/app/threads`);
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }),
  }));
  const made = await ctx.make({ cli: 'claude' });
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/assets/pages/voice.js', async (route) => { await held; await route.continue(); });

  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`, { waitUntil: 'commit' });
  // The loader sets this just before it looks for the scripts, so one that does not wait has chosen by now.
  await page.waitForFunction(() => window.__wcPopup);
  release();

  await expect(page.locator('.wc-asst-float')).toBeVisible();
  await expect(page.locator('script[src$="/pages/voice.js"]')).toHaveCount(1);
});
