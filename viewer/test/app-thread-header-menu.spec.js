'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); await page.setViewportSize({ width: 390, height: 844 }); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await ctx?.close(); });

async function seed(extra = {}) {
  const made = await ctx.make({ cli: 'claude', title: extra.title || 'Header thread' });
  await ctx.patch(made.id, t => {
    t.cards.push({ id: 'f1', kind: 'file', title: 'Report', file: 'report.pdf', name: 'report.pdf', size: 10, created_at: '2030-01-01T00:00:00Z', at: '2030-01-01T00:00:00Z' });
    Object.assign(t, extra);
  });
  return made;
}
async function open(page, id) { await page.goto(`${ctx.server.url}/app/thread?id=${id}`); await expect(page.locator('#head h1')).toBeVisible(); await expect(page.locator('#files-toggle')).toBeVisible(); }
const menu = page => page.locator('#head-menu');
const toggle = page => page.locator('#head-menu-toggle');
async function openMenu(page) { await toggle(page).click(); await expect(menu(page)).toBeVisible(); }
async function redraw(ctx, id, title) { await ctx.patch(id, t => { t.title = title; }); }
async function overrideThread(page, id, fields) {
  await page.route(`**/api/threads/${id}/chat*`, async route => { const response = await route.fetch(); const json = await response.json(); Object.assign(json.thread, fields); await route.fulfill({ response, json }); });
}
async function exportAvailable(page, id) {
  await page.route(`**/api/threads/${id}/chat*`, async route => { const response = await route.fetch(); const json = await response.json(); json.thread.export = { ok: true }; await route.fulfill({ response, json }); });
}

for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`compact header at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size);
    const made = await seed({ title: 'A very long thread title that must remain on one line even on a narrow phone screen' });
    await open(page, made.id);
    const boxes = await Promise.all(['#head .back', '#head h1', '#files-toggle', '#head-menu-toggle'].map(s => page.locator(s).boundingBox()));
    const center = b => b.y + b.height / 2;
    expect(Math.max(...boxes.map(center)) - Math.min(...boxes.map(center))).toBeLessThan(30);
    for (const b of boxes.slice(2)) { expect(b.width).toBeGreaterThanOrEqual(44); expect(b.height).toBeGreaterThanOrEqual(44); }
    expect(await page.locator('#head').evaluate(e => e.offsetHeight)).toBeLessThanOrEqual(90);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

test('header and pinned offsets stay stable across both overlays', async ({ page }) => {
  const made = await seed(); await open(page, made.id);
  const measure = () => page.evaluate(() => [document.querySelector('#head').offsetHeight, getComputedStyle(document.documentElement).getPropertyValue('--head-h'), getComputedStyle(document.querySelector('#pinned')).top]);
  const initial = await measure();
  await openMenu(page); expect(await measure()).toEqual(initial);
  await toggle(page).click(); expect(await measure()).toEqual(initial);
  await page.locator('#files-toggle').click(); expect(await measure()).toEqual(initial);
  await page.locator('#files-close').click(); expect(await measure()).toEqual(initial);
});

for (const action of ['Archive', 'Export']) for (const close of ['outside', 'Escape', 'Agents']) {
  test(`${action} confirmation clears on ${close}`, async ({ page }) => {
    const made = await seed(); await exportAvailable(page, made.id); await open(page, made.id); await openMenu(page);
    await menu(page).getByRole('button', { name: action, exact: true }).click();
    const confirm = action === 'Archive' ? '.archive-go' : '.export-action .primary';
    await expect(menu(page).locator(confirm)).toBeVisible();
    if (close === 'outside') await page.locator('#head h1').click();
    else if (close === 'Escape') { await page.keyboard.press('Escape'); await expect(toggle(page)).toBeFocused(); }
    else { await page.locator('#head-menu a.menu-link', { hasText: 'Agents' }).evaluate(e => e.addEventListener('click', ev => ev.preventDefault())); await menu(page).getByRole('link', { name: 'Agents' }).click(); }
    await expect(menu(page)).toBeHidden(); await expect(menu(page).locator(confirm)).toHaveCount(0);
  });
}

for (const level of ['quick', 'skip']) test(`${level} indicator and disabled export reason`, async ({ page }) => {
  const made = await seed({ verification: level }); await open(page, made.id);
  await expect(toggle(page).locator('.menu-dot.amber')).toBeVisible(); await expect(toggle(page)).toHaveAttribute('aria-label', new RegExp(`Verification: ${level === 'quick' ? 'Quick' : 'Skip'}`));
  await openMenu(page); await expect(menu(page).getByRole('button', { name: 'Export' })).toBeDisabled(); await expect(menu(page).locator('.export-menu-reason')).toBeVisible();
});

test('redraw preserves confirmation and verification focus; pointer click reaches Archive', async ({ page }) => {
  const made = await seed(); await open(page, made.id); await openMenu(page);
  await menu(page).getByRole('button', { name: 'Archive', exact: true }).click(); await menu(page).locator('.archive-go').focus();
  await redraw(ctx, made.id, 'Redrawn title'); await expect(page.locator('#head h1')).toHaveText('Redrawn title', { timeout: 10000 });
  await expect(menu(page)).toBeVisible(); await expect(menu(page).locator('.archive-go')).toBeFocused();
  await menu(page).locator('.archive-no').click(); await page.locator('#verification').focus();
  await page.locator('#verification').selectOption('quick'); await expect(page.locator('#verification')).toBeEnabled(); await expect(page.locator('#verification')).toBeFocused();
  await redraw(ctx, made.id, 'Deferred title'); await page.waitForTimeout(2600);
  await expect(page.locator('#verification')).toBeFocused();
  await menu(page).getByRole('button', { name: 'Archive', exact: true }).click(); await expect(menu(page).locator('.archive-go')).toBeVisible();
  await expect(page.locator('#head h1')).toHaveText('Deferred title');
});

test('failed verification save reopens the phone menu', async ({ page }) => {
  const made = await seed(); let release; const gate = new Promise(r => { release = r; });
  await page.route(`**/api/threads/${made.id}/verification`, async r => { await gate; await r.fulfill({ status: 422, json: { detail: 'No change' } }); });
  try { await open(page, made.id); await openMenu(page); await page.locator('#verification').selectOption('skip'); await toggle(page).click(); release(); await expect(menu(page)).toBeVisible(); await expect(menu(page).locator('.verify-error[role="alert"]')).toBeVisible(); } finally { release(); }
});

test('Files sheet traps focus, locks scroll, survives redraw and restores focus on every close path', async ({ page }) => {
  const made = await seed(); await ctx.timedTranscript(made.id, Array.from({ length: 80 }, (_, i) => ['human', `Long message ${i}`, new Date(Date.UTC(2030, 0, 1, 0, i)).toISOString()]));
  await open(page, made.id); await expect(page.locator('#files-toggle')).toHaveText('Files');
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); let y;
  for (const close of ['button', 'backdrop', 'Escape']) {
    await page.locator('#files-toggle').click(); y = await page.evaluate(() => scrollY); const sheet = page.locator('#files-sheet'); await expect(sheet).toBeVisible();
    const box = await sheet.locator('.files-sheet-dialog').boundingBox(); expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(844);
    expect(await page.locator('#app-nav').evaluate(e => e.inert)).toBe(true); expect(await page.locator('.shell').evaluate(e => e.inert)).toBe(true);
    await page.keyboard.press('Shift+Tab'); expect(await sheet.locator('.files-sheet-dialog').evaluate(e => e.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Tab'); expect(await sheet.locator('.files-sheet-dialog').evaluate(e => e.contains(document.activeElement))).toBe(true);
    const link = sheet.locator('a[download="report.pdf"]'); await link.focus();
    if (close === 'button') { await ctx.patch(made.id, t => { t.cards.push({ id: 'f2', kind: 'file', title: 'New', file: 'new.pdf', name: 'new.pdf', size: 10, at: '2031-01-01T00:00:00Z', created_at: '2031-01-01T00:00:00Z' }); }); await expect(sheet.locator('a[download="new.pdf"]')).toBeVisible({ timeout: 10000 }); await expect(link).toBeFocused(); y = await page.evaluate(() => scrollY); }
    await sheet.locator('#files-panel').evaluate(e => { e.scrollTop = e.scrollHeight; });
    if (close === 'button') await page.locator('#files-close').click(); else if (close === 'backdrop') await sheet.locator('.files-sheet-backdrop').click({ position: { x: 2, y: 2 } }); else await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden(); await expect(page.locator('#files-toggle')).toBeFocused(); expect(await page.evaluate(() => scrollY)).toBe(y);
  }
});

test('overlays are exclusive and an open aside blocks Files', async ({ page }) => {
  const made = await seed(); await open(page, made.id); await openMenu(page); await page.locator('#files-toggle').click(); await expect(menu(page)).toBeHidden(); await expect(page.locator('#files-sheet')).toBeVisible();
  await page.locator('#files-close').click(); await openMenu(page); await expect(page.locator('#files-sheet')).toBeHidden();
  await toggle(page).click(); await page.evaluate(() => { document.querySelector('#aside-panel').hidden = false; document.querySelector('#files-toggle').click(); }); await expect(page.locator('#files-sheet')).toBeHidden();
});

for (const special of ['assistant', 'project_lead']) test(`${special} has no phone controls`, async ({ page }) => {
  const made = await seed(); await overrideThread(page, made.id, { [special]: true }); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`); await expect(page.locator('#head h1')).toBeVisible(); await expect(toggle(page)).toHaveCount(0); await expect(page.locator('#files-toggle')).toBeHidden();
});

test('desktop keeps actions and badges inline, and outside click leaves confirmation', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 }); const made = await seed({ stub: true, sessions: [], pr_url: 'https://github.com/example/repo/pull/12' });
  await overrideThread(page, made.id, { pr_url: 'https://github.com/example/repo/pull/12' }); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`); await expect(menu(page).getByText('stub', { exact: true })).toBeVisible(); await expect(menu(page).locator('a[href="https://github.com/example/repo/pull/12"]')).toBeVisible();
  await expect(toggle(page)).toBeHidden(); await expect(page.locator('#files-toggle')).toBeHidden(); await menu(page).getByRole('button', { name: 'Archive', exact: true }).click(); await page.locator('#head h1').click(); await expect(menu(page).locator('.archive-go')).toBeVisible();
  await ctx.patch(made.id, t => { t.archived = true; }); await expect(menu(page).getByText('archived', { exact: true })).toBeVisible({ timeout: 10000 });
});

for (const overlay of ['menu', 'files']) test(`resize closes ${overlay} and moves marks to desktop actions`, async ({ page }) => {
  const made = await seed({ stub: true, sessions: [], pr_url: 'https://github.com/example/repo/pull/12' }); await overrideThread(page, made.id, { pr_url: 'https://github.com/example/repo/pull/12' }); await open(page, made.id);
  if (overlay === 'menu') await openMenu(page); else await page.locator('#files-toggle').click();
  await page.setViewportSize({ width: 1280, height: 800 }); await expect(page.locator('#files-sheet')).toBeHidden(); await expect(toggle(page)).toBeHidden();
  await expect(menu(page).getByText('stub', { exact: true })).toBeVisible(); await expect(menu(page).locator('a[href="https://github.com/example/repo/pull/12"]')).toBeVisible(); await expect(menu(page)).not.toHaveClass(/menu-open/);
});
