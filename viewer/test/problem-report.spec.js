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

async function reportRoute(page, replies = {}) {
  const requests = [];
  await page.route('**/wheelchair/api/reports', async route => {
    const body = route.request().postDataJSON(); requests.push(body);
    const result = replies[body.part] || (body.part === 'base' ? { generated_at: '2030-01-01T00:00:00Z', parts: { header: 'Problem report', details: 'App details', browser_errors: 'Browser errors', logs: 'App log\n[filtered secret] <example>' }, missing: [], unchecked: [] } : { text: body.part === 'chat' ? 'You: invented message' : body.note, unchecked: [] });
    await route.fulfill({ json: result });
  });
  return requests;
}
async function openSettings(page) {
  await page.goto(`${ctx.server.url}/app/settings#you`);
  await page.getByRole('button', { name: 'Report a problem' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
}
test('settings opens report and previews safe text', async ({ page }) => {
  const requests = await reportRoute(page);
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('switch')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  expect(requests[0].part).toBe('base'); expect(requests[0].thread).toBeUndefined();
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  await expect(dialog.locator('.pr-marker')).toHaveText('[filtered secret]');
  await expect(dialog.locator('.pr-preview')).toContainText('<example>');
  await expect(dialog.locator('.pr-preview example')).toHaveCount(0);
  await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Report a problem' })).toBeFocused();
});
test('thread menu report gathers thread and toggles chat', async ({ page }) => {
  const requests = await reportRoute(page);
  const made = await ctx.make({ cli: 'claude', title: 'Example' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#head-menu-toggle').click();
  const menu = page.locator('#head-menu');
  const labels = await menu.locator('button').allTextContents();
  expect(labels.indexOf('Report a problem')).toBeGreaterThan(labels.indexOf('Export'));
  expect(labels.indexOf('Archive')).toBeGreaterThan(labels.indexOf('Report a problem'));
  await menu.getByRole('button', { name: 'Report a problem' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  expect(requests[0].thread).toBe(made.id);
  await dialog.getByRole('switch').check();
  await expect(dialog.locator('.pr-preview')).toContainText('invented message');
  await dialog.getByRole('switch').uncheck();
  await expect(dialog.locator('.pr-preview')).not.toContainText('invented message');
});
test('missing and unchecked machines appear in screen and report', async ({ page }) => {
  await reportRoute(page, { base: { generated_at: '2030-01-01T00:00:00Z', parts: { header: 'Problem report', details: 'Details', browser_errors: 'Errors', logs: 'Logs' }, missing: [{ reason: 'unreachable' }, { reason: 'outdated' }], unchecked: [1, 2] } });
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Some logs are missing')).toBeVisible();
  await expect(dialog.getByText(/One machine needs a wheelchair update/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  await expect(dialog.locator('.pr-preview')).toContainText("Keys saved on 2 machines couldn't be checked for.");
});

test('base failure retries and saving stays disabled', async ({ page }) => {
  let count = 0;
  await page.route('**/wheelchair/api/reports', async route => {
    count++;
    if (count === 1) await route.fulfill({ status: 503, json: { error: 'invented failure' } });
    else await route.fulfill({ json: { generated_at: '2030-01-01T00:00:00Z', parts: { header: 'Header', details: 'Details', browser_errors: 'Errors', logs: 'Logs' }, missing: [], unchecked: [] } });
  });
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('invented failure')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
});

test('note failure disables saving and retry sends retry flag', async ({ page }) => {
  const requests = [];
  await page.route('**/wheelchair/api/reports', async route => {
    const body = route.request().postDataJSON(); requests.push(body);
    if (body.part === 'note' && !body.retry) return route.fulfill({ status: 503, json: { error: 'invented filter failure' } });
    return route.fulfill({ json: body.part === 'base' ? { generated_at: '2030-01-01T00:00:00Z', parts: { header: 'Header', details: 'Details', browser_errors: 'Errors', logs: 'Logs' }, missing: [], unchecked: [] } : { text: 'filtered note', unchecked: [] } });
  });
  await openSettings(page);
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('What went wrong?').fill('invented note');
  await expect(dialog.getByText('invented filter failure')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  expect(requests.at(-1)).toMatchObject({ part: 'note', retry: true });
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  await expect(dialog.locator('.pr-preview')).toContainText('filtered note');
});

test('phone preview wraps long log lines', { tag: '@firefox' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await reportRoute(page, { base: { generated_at: '2030-01-01T00:00:00Z', parts: { header: 'Header', details: 'Details', browser_errors: 'Errors', logs: 'a'.repeat(4000) }, missing: [], unchecked: [] } });
  await openSettings(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Preview report' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('report focus returns to live thread menu item or closed menu button after redraw', async ({ page }) => {
  await reportRoute(page);
  const made = await ctx.make({ cli: 'claude', title: 'Original' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  for (const closed of [false, true]) {
    await page.locator('#head-menu-toggle').click();
    await page.getByRole('button', { name: 'Report a problem' }).click();
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Close' })).toBeFocused();
    await ctx.patch(made.id, t => { t.title = closed ? 'Second redraw' : 'First redraw'; });
    await expect(page.locator('#head h1')).toHaveText(closed ? 'Second redraw' : 'First redraw', { timeout: 15000 });
    if (closed) await page.evaluate(() => document.querySelector('#head-menu-toggle').click());
    await page.keyboard.press('Escape');
    await expect(page.locator(closed ? '#head-menu-toggle' : '[data-head-focus="report"]')).toBeFocused();
    if (!closed) await page.locator('#head-menu-toggle').click();
  }
});

test('copy and download use preview text', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await reportRoute(page); await openSettings(page);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Download' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Preview report' }).click();
  const text = await dialog.locator('.pr-preview').textContent();
  await dialog.getByRole('button', { name: 'Copy', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);
  const downloadWait = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download' }).click();
  const download = await downloadWait;
  expect(download.suggestedFilename()).toMatch(/^wheelchair-report-\d{8}-\d{4}\.txt$/);
  const stream = await download.createReadStream(); let contents = ''; for await (const chunk of stream) contents += chunk;
  expect(contents).toBe(text);
});

test('copy fallback reports failure', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: undefined }); document.execCommand = () => false; });
  await reportRoute(page); await openSettings(page);
  const dialog = page.getByRole('dialog'); await expect(dialog.getByRole('button', { name: 'Copy' })).toBeEnabled();
  await dialog.getByRole('button', { name: 'Copy' }).click();
  await expect(dialog.getByText("Couldn't copy. Use Download instead.")).toBeVisible();
});
