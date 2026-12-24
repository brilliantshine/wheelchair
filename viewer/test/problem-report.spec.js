'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await ctx?.close(); });

test('browser errors survive navigation without query', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings?test=private`);
  await page.evaluate(() => {
    window.dispatchEvent(new ErrorEvent('error', { message: 'invented error', error: new Error('invented error') }));
    window.dispatchEvent(new PromiseRejectionEvent('unhandledrejection', { promise: Promise.resolve(), reason: new Error('invented rejection') }));
  });
  await page.goto(`${ctx.server.url}/app/threads`);
  const result = await page.evaluate(() => window.wcBrowserErrors.snapshot());
  expect(result.browser_errors.slice(-2).map(e => e.message)).toEqual(['invented error', 'invented rejection']);
  expect(result.browser_errors.at(-1).page).toBe('/wheelchair/app/settings');
});

test('browser errors keep thirty and replace oversized fields', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings`);
  const result = await page.evaluate(() => {
    for (let i = 0; i < 31; i++) window.dispatchEvent(new ErrorEvent('error', { message: 'x'.repeat(2001), error: { stack: 'y'.repeat(8001) } }));
    return window.wcBrowserErrors.snapshot();
  });
  expect(result.browser_errors).toHaveLength(30);
  expect(result.browser_errors_dropped).toBe(1);
  expect(result.browser_errors[0]).toMatchObject({ message: '[too long, left out]', stack: '[too long, left out]' });
});

test('browser errors work when sessionStorage is blocked', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('blocked'); } }));
  await page.goto(`${ctx.server.url}/app/settings`);
  const result = await page.evaluate(() => {
    window.dispatchEvent(new ErrorEvent('error', { message: 'invented error' }));
    return window.wcBrowserErrors.snapshot();
  });
  expect(result.browser_errors.at(-1).message).toBe('invented error');
});
