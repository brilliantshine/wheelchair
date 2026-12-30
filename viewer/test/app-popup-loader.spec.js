'use strict';

// The conversation pop-up loader (nav.js) fetches the scripts a page lacks. A script the page itself
// is still loading is not lacking: a second copy of voice.js hears every voice shortcut twice.
// The thread page also loads each thread module exactly once and in the intended order.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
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


test('the thread page loads every thread module once in order', async ({ page }) => {
  const files = fs.readdirSync(path.join(__dirname, '../pages/thread'));
  await signIn(page, ctx);
  const made = await ctx.make({ cli: 'claude' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const scripts = await page.locator('script[src]').evaluateAll(elements => elements.map(element => ({
    pathname: new URL(element.src).pathname, type: element.type,
  })));
  const first = scripts.map(script => script.pathname).filter(name => name.endsWith('/pages/thread.js'));
  expect(first).toHaveLength(1);
  const firstIndex = scripts.findIndex(script => script.pathname.endsWith('/pages/thread.js'));
  const lastIndex = scripts.findIndex(script => script.pathname.endsWith('/pages/aside.js'));
  expect(lastIndex).toBeGreaterThan(firstIndex);
  const modules = scripts.map((script, index) => ({ ...script, index }))
    .filter(script => script.pathname.includes('/pages/thread/'));
  expect(modules).toHaveLength(files.length);
  for (const module of modules) {
    expect(files).toContain(module.pathname.split('/').pop());
    expect(module.type).toBe('module');
    expect(module.index).toBeGreaterThan(firstIndex);
    expect(module.index).toBeLessThan(lastIndex);
  }
  for (const file of files) expect(modules.filter(module => module.pathname.endsWith(`/pages/thread/${file}`))).toHaveLength(1);
});
