'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');
const { archiveFixture, RECEIPT_STATUS } = require('./helpers/archive-confirm-fixture');
const { api } = require('./helpers/app.js');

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
const PR = 'https://github.com/example/repo/pull/12';
const BOARD = { group: 'one', group_explicit: true, groups: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }] };
const FORMS = [{ form: 'phone', at: '', size: null }, { form: 'wide', at: ' on wide', size: { width: 1280, height: 800 } }];
async function open(page, id) { await page.goto(`${ctx.server.url}/app/thread?id=${id}`); await expect(page.locator('#head h1')).toBeVisible(); }
const menu = page => page.locator('#head-menu');
const toggle = page => page.locator('#head-menu-toggle');
async function openMenu(page) { await toggle(page).click(); await expect(menu(page)).toBeVisible(); }
async function redraw(ctx, id, title) { await ctx.patch(id, t => { t.title = title; }); }
async function overrideThread(page, id, fields) {
  await page.route((url) => isChatPoll(url, id), async route => { const { response, json } = await fetchUnconditionalChat(route); Object.assign(json.thread, fields); await fulfillChatJson(route, response, json); });
}
async function exportAvailable(page, id) {
  await page.route((url) => isChatPoll(url, id), async route => { const { response, json } = await fetchUnconditionalChat(route); json.thread.export = { ok: true }; await fulfillChatJson(route, response, json); });
}

for (const size of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
  test(`compact header at ${size.width}px`, { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize(size);
    const made = await seed({ title: 'A very long thread title that must remain on one line even on a narrow phone screen' });
    await open(page, made.id);
    await expect(page.locator('#files-toggle')).toBeVisible();
    const boxes = await Promise.all(['#head .back', '#head h1', '#files-toggle', '#head-menu-toggle'].map(s => page.locator(s).boundingBox()));
    const center = b => b.y + b.height / 2;
    expect(Math.max(...boxes.map(center)) - Math.min(...boxes.map(center))).toBeLessThan(30);
    for (const b of boxes.slice(2)) { expect(b.width).toBeGreaterThanOrEqual(44); expect(b.height).toBeGreaterThanOrEqual(44); }
    expect(await page.locator('#head').evaluate(e => e.offsetHeight)).toBeLessThanOrEqual(90);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const { width, height, minTitle } of [{ width: 320, height: 568, minTitle: 100 }, { width: 390, height: 844, minTitle: 105 }]) {
  test(`${width}px header fits a live lead and puts the PR link in the menu`, { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const made = await seed({ title: 'A very long thread title that must remain compact alongside the lead and pull request' });
    await ctx.patch(made.id, t => { t.sessions[0].live = true; t.lead_name = 'Nova'; });
    await overrideThread(page, made.id, { pr_url: 'https://github.com/org/repo/pull/42' });
    await open(page, made.id);
    const lead = page.locator('#head a.lead-chip');
    const pr = menu(page).locator('a[href="https://github.com/org/repo/pull/42"]');
    await expect(lead).toBeVisible(); await expect(pr).toBeHidden();
    expect(await lead.evaluate(e => !!e.closest('.title-block'))).toBe(true);
    const titleBox = await page.locator('#head h1').boundingBox();
    expect(titleBox.width).toBeGreaterThanOrEqual(minTitle);
    expect(await page.locator('#head').evaluate(e => e.offsetHeight)).toBeLessThanOrEqual(90);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await openMenu(page);
    await expect(pr).toBeVisible();
  });
}

test('header and pinned offsets stay stable across both overlays', async ({ page }) => {
  // Deliver the first resize notification only after the menu opens. Firefox can naturally
  // postpone it by a frame, so test that first render already committed its geometry.
  await page.addInitScript(() => {
    const NativeObserver = window.ResizeObserver;
    const pending = new Map();
    let held = true;
    window.ResizeObserver = class extends NativeObserver {
      constructor(callback) {
        super((entries, observer) => {
          if (held) pending.set(callback, [entries, observer]);
          else callback(entries, observer);
        });
      }
    };
    window.releaseStickyObserver = () => {
      held = false;
      for (const [callback, args] of pending) callback(...args);
      pending.clear();
    };
  });
  const made = await seed(); await open(page, made.id);
  const measure = () => page.evaluate(() => [document.querySelector('#head').offsetHeight, getComputedStyle(document.documentElement).getPropertyValue('--head-h'), getComputedStyle(document.querySelector('#pinned')).top]);
  const initial = await measure();
  expect(Math.abs(initial[0] - parseFloat(initial[1]))).toBeLessThan(1);
  await openMenu(page);
  await page.evaluate(() => window.releaseStickyObserver());
  expect(await measure()).toEqual(initial);
  await toggle(page).click(); expect(await measure()).toEqual(initial);
  await openMenu(page);
  await page.locator('#files-toggle').click(); expect(await measure()).toEqual(initial);
  await page.locator('#files-close').click(); expect(await measure()).toEqual(initial);
});

for (const [at, size, action, close] of [
  ['', null, 'Archive', 'outside'],
  ['', null, 'Export', 'Escape'],
  [' on wide', { width: 1280, height: 800 }, 'Archive', 'Escape'],
  [' on wide', { width: 1280, height: 800 }, 'Export', 'Agents'],
]) {
  test(`${action} confirmation clears on ${close}${at}`, async ({ page }) => {
    if (size) await page.setViewportSize(size);
    const made = await seed(); await exportAvailable(page, made.id); await open(page, made.id); await openMenu(page);
    await menu(page).getByRole('button', { name: action, exact: true }).click();
    const confirm = action === 'Archive' ? '.archive-go' : '.export-action .primary';
    await expect(menu(page).locator(confirm)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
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

test('redraw preserves confirmation and verification focus; pointer click reaches Archive', { tag: '@firefox' }, async ({ page }) => {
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

for (const { form, at, size } of FORMS) test(`rejected archive closes the ${form} menu and reveals the error`, async ({ page }) => {
  if (size) await page.setViewportSize(size);
  const made = await seed();
  await page.route(`**/api/threads/${made.id}/archive-confirmed`, route => route.request().method() === 'POST' ? route.fulfill({ status: 409, json: { error: 'Archive rejected by test' } }) : route.continue());
  await open(page, made.id); await openMenu(page);
  await menu(page).getByRole('button', { name: 'Archive', exact: true }).click();
  await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await expect(menu(page)).toBeHidden(); await expect(menu(page)).not.toHaveClass(/menu-open/);
  const error = page.locator('#error'); await expect(error).toBeVisible(); await expect(error).toContainText('Archive failed');
  const errorBox = await error.boundingBox(); const menuBox = await menu(page).boundingBox();
  expect(!menuBox || errorBox.x + errorBox.width <= menuBox.x || menuBox.x + menuBox.width <= errorBox.x || errorBox.y + errorBox.height <= menuBox.y || menuBox.y + menuBox.height <= errorBox.y).toBe(true);
});

for (const { form, at, size } of FORMS) test(`archive failure scrolls the error below the header${at}`, async ({ page }) => {
  if (size) await page.setViewportSize(size);
  const made = await seed();
  await ctx.timedTranscript(made.id, Array.from({ length: 80 }, (_, i) => ['human', `Long message ${i}`, new Date(Date.UTC(2030, 0, 1, 0, i)).toISOString()]));
  await page.route(`**/api/threads/${made.id}/archive-confirmed`, route => route.request().method() === 'POST' ? route.fulfill({ status: 409, json: { error: 'Rejected' } }) : route.continue());
  await open(page, made.id);
  await page.evaluate(() => scrollTo(0, 1000));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  const button = await toggle(page).boundingBox(); await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  await expect(menu(page)).toBeVisible();
  await menu(page).getByRole('button', { name: 'Archive', exact: true }).click();
  await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await expect(menu(page)).toBeHidden();
  const error = page.locator('#error'); await expect(error).toBeVisible(); await expect(error).toContainText('Archive failed');
  const bounds = await page.evaluate(() => ({ error: document.querySelector('#error').getBoundingClientRect().toJSON(), head: document.querySelector('#head').getBoundingClientRect().toJSON(), height: innerHeight }));
  expect(bounds.error.top).toBeGreaterThanOrEqual(bounds.head.bottom); expect(bounds.error.bottom).toBeLessThanOrEqual(bounds.height);
});

for (const { form, at, size } of FORMS) test(`export failure scrolls the error below the header${at}`, async ({ page }) => {
  if (size) await page.setViewportSize(size);
  const made = await seed();
  await ctx.timedTranscript(made.id, Array.from({ length: 80 }, (_, i) => ['human', `Long message ${i}`, new Date(Date.UTC(2030, 0, 1, 0, i)).toISOString()]));
  await overrideThread(page, made.id, { export: { ok: true } });
  await page.route(`**/api/threads/${made.id}/export`, route => route.request().method() === 'POST' ? route.fulfill({ status: 409, json: { error: 'Export refused' } }) : route.continue());
  await open(page, made.id);
  await page.evaluate(() => scrollTo(0, 1000));
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
  const button = await toggle(page).boundingBox(); await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  await expect(menu(page)).toBeVisible();
  await menu(page).getByRole('button', { name: 'Export', exact: true }).click();
  await menu(page).getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(menu(page)).toBeHidden();
  const error = page.locator('#error'); await expect(error).toBeVisible();
  const bounds = await page.evaluate(() => ({ error: document.querySelector('#error').getBoundingClientRect().toJSON(), head: document.querySelector('#head').getBoundingClientRect().toJSON(), height: innerHeight }));
  expect(bounds.error.top).toBeGreaterThanOrEqual(bounds.head.bottom); expect(bounds.error.bottom).toBeLessThanOrEqual(bounds.height);
});

test('landscape verification failure stays visible inside the menu', { tag: '@firefox' }, async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  const made = await seed();
  await page.route(`**/api/threads/${made.id}/verification`, route => route.request().method() === 'PUT' ? route.fulfill({ status: 422, json: { detail: 'Refused at landscape' } }) : route.continue());
  await open(page, made.id); await openMenu(page); await page.locator('#verification').selectOption('quick');
  const error = menu(page).locator('.verify-error[role="alert"]'); await expect(error).toBeVisible();
  const err = await error.boundingBox(); const box = await menu(page).boundingBox();
  expect(err.y).toBeGreaterThanOrEqual(box.y); expect(err.y + err.height).toBeLessThanOrEqual(box.y + box.height);
});

test('landscape menu keeps its scroll and focused confirmation across redraw', { tag: '@firefox' }, async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  const made = await seed(); await open(page, made.id); await openMenu(page);
  await menu(page).getByRole('button', { name: 'Archive', exact: true }).click();
  await menu(page).evaluate(e => { e.scrollTop = e.scrollHeight; });
  expect(await menu(page).evaluate(e => e.scrollTop)).toBeGreaterThan(50);
  await menu(page).getByRole('button', { name: 'Confirm archive' }).focus();
  await redraw(ctx, made.id, 'Landscape redraw'); await expect(page.locator('#head h1')).toHaveText('Landscape redraw', { timeout: 10000 });
  const confirm = menu(page).getByRole('button', { name: 'Confirm archive' });
  await expect(confirm).toBeFocused(); expect(await menu(page).evaluate(e => e.scrollTop)).toBeGreaterThan(50);
  const btn = await confirm.boundingBox(); const box = await menu(page).boundingBox();
  expect(btn.y).toBeGreaterThanOrEqual(box.y); expect(btn.y + btn.height).toBeLessThanOrEqual(box.y + box.height);
});

test('verification label and fill match the viewport', async ({ page }) => {
  const made = await seed({ verification: 'quick' }); await open(page, made.id); await openMenu(page);
  const select = page.locator('#verification'); await expect(select.locator('option:checked')).toHaveText('Quick'); await expect(select).toHaveClass(/amber/);
  const colors = await select.evaluate(e => [getComputedStyle(e).backgroundColor, getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()]);
  const bg = await page.evaluate(value => { const e = document.createElement('div'); e.style.color = value; document.body.append(e); const color = getComputedStyle(e).color; e.remove(); return color; }, colors[1]);
  expect(colors[0]).toBe(bg);
  await page.setViewportSize({ width: 1280, height: 800 }); await expect(select.locator('option:checked')).toHaveText('Quick');
  await expect(select).toBeHidden(); await openMenu(page); await expect(select).toBeVisible(); await expect(select).toHaveClass(/amber/);
  expect(await select.evaluate(e => getComputedStyle(e).backgroundColor)).toBe(bg);
});

test('failed verification save reopens the phone menu', async ({ page }) => {
  const made = await seed(); let release; const gate = new Promise(r => { release = r; });
  await page.route(`**/api/threads/${made.id}/verification`, async r => { await gate; await r.fulfill({ status: 422, json: { detail: 'No change' } }); });
  try { await open(page, made.id); await openMenu(page); await page.locator('#verification').selectOption('skip'); await toggle(page).click(); release(); await expect(menu(page)).toBeVisible(); await expect(menu(page).locator('.verify-error[role="alert"]')).toBeVisible(); } finally { release(); }
});

test('Files sheet traps focus, locks scroll, survives redraw and restores focus on every close path', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed(); await ctx.timedTranscript(made.id, Array.from({ length: 80 }, (_, i) => ['human', `Long message ${i}`, new Date(Date.UTC(2030, 0, 1, 0, i)).toISOString()]));
  await ctx.patch(made.id, t => { for (let i = 0; i < 20; i++) t.cards.push({ id: `extra${i}`, kind: 'file', title: `Extra ${i}`, file: `extra${i}.pdf`, name: `extra${i}.pdf`, size: 10, at: '2030-01-01T00:00:00Z', created_at: '2030-01-01T00:00:00Z' }); });
  await open(page, made.id); await expect(page.locator('#files-toggle')).toHaveText('Files');
  await page.evaluate(() => scrollTo(0, 1000)); const beforeOpenY = await page.evaluate(() => window.scrollY); expect(beforeOpenY).toBeGreaterThan(100);
  for (const close of ['button', 'backdrop', 'Escape']) {
    const menuBox = await toggle(page).boundingBox(); await page.mouse.click(menuBox.x + menuBox.width / 2, menuBox.y + menuBox.height / 2);
    await expect(menu(page)).toBeVisible();
    expect(await page.evaluate(() => window.scrollY)).toBe(beforeOpenY);
    const tb = await page.locator('#files-toggle').boundingBox(); await page.mouse.click(tb.x + tb.width / 2, tb.y + tb.height / 2);
    const sheet = page.locator('#files-sheet'); await expect(sheet).toBeVisible(); expect(await page.evaluate(() => window.scrollY)).toBe(beforeOpenY);
    const box = await sheet.locator('.files-sheet-dialog').boundingBox(); expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(844);
    expect(await page.locator('#app-nav').evaluate(e => e.inert)).toBe(true); expect(await page.locator('.shell').evaluate(e => e.inert)).toBe(true);
    await page.keyboard.press('Shift+Tab'); expect(await sheet.locator('.files-sheet-dialog').evaluate(e => e.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Tab'); expect(await sheet.locator('.files-sheet-dialog').evaluate(e => e.contains(document.activeElement))).toBe(true);
    const link = sheet.locator('a[download="report.pdf"]'); await link.focus();
    if (close === 'button') {
      const panel = sheet.locator('#files-panel');
      await link.evaluate(e => { const panel = e.closest('#files-panel'); panel.scrollTop += e.getBoundingClientRect().bottom - panel.getBoundingClientRect().bottom + 2; });
      const initialLink = await link.boundingBox(); const initialPanel = await panel.boundingBox();
      expect(initialLink.y + initialLink.height).toBeLessThanOrEqual(initialPanel.y + initialPanel.height + 1);
      expect(initialLink.y + initialLink.height).toBeGreaterThan(initialPanel.y + initialPanel.height - 10);
      await ctx.patch(made.id, t => { t.cards.push({ id: 'f2', kind: 'file', title: 'New', file: 'new.pdf', name: 'new.pdf', size: 10, at: '2031-01-01T00:00:00Z', created_at: '2031-01-01T00:00:00Z' }); });
      await expect(sheet.locator('a[download="new.pdf"]')).toBeVisible({ timeout: 10000 }); await expect(link).toBeFocused();
      const linkBox = await link.boundingBox(); const panelBox = await panel.boundingBox();
      expect(linkBox.y).toBeGreaterThanOrEqual(panelBox.y - 1); expect(linkBox.y + linkBox.height).toBeLessThanOrEqual(panelBox.y + panelBox.height + 1);
      expect(await page.evaluate(() => window.scrollY)).toBe(beforeOpenY);
    }
    const panel = sheet.locator('#files-panel'); expect(await panel.evaluate(e => e.scrollHeight > e.clientHeight)).toBe(true);
    await panel.evaluate(e => { e.scrollTop = 200; }); expect(await panel.evaluate(e => e.scrollTop)).toBeGreaterThan(0); expect(await page.evaluate(() => window.scrollY)).toBe(beforeOpenY);
    if (close === 'button') await page.locator('#files-close').click(); else if (close === 'backdrop') await sheet.locator('.files-sheet-backdrop').click({ position: { x: 2, y: 2 } }); else await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden(); await expect(page.locator('#files-toggle')).toBeFocused(); expect(await page.evaluate(() => window.scrollY)).toBe(beforeOpenY);
  }
});

test('overlays are exclusive and an open aside blocks Files', async ({ page }) => {
  const made = await seed(); await open(page, made.id); await openMenu(page); await page.locator('#files-toggle').click(); await expect(menu(page)).toBeHidden(); await expect(page.locator('#files-sheet')).toBeVisible();
  await page.locator('#files-close').click(); await openMenu(page); await expect(page.locator('#files-sheet')).toBeHidden();
  await page.evaluate(() => { document.querySelector('#aside-panel').hidden = false; document.querySelector('#files-toggle').click(); }); await expect(page.locator('#files-sheet')).toBeHidden();
});

for (const special of ['assistant', 'project_lead']) test(`${special} has a direct phone search control`, async ({ page }) => {
  const made = await seed(); await overrideThread(page, made.id, { [special]: true }); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`); await expect(page.locator('#head h1')).toBeVisible(); await expect(page.locator('#files-toggle')).toBeHidden();
  const opener = page.getByRole('button', { name: 'Search this thread' }); await expect(opener).toBeVisible(); await opener.click();
  const input = page.locator('#thread-search-query'); await expect(input).toBeFocused();
  await page.evaluate(() => { document.querySelector('#head h1').dataset.beforePoll = 'yes'; });
  await redraw(ctx, made.id, 'Redrawn special thread');
  await expect.poll(() => page.locator('#head h1').getAttribute('data-before-poll'), { timeout: 10000 }).toBeNull();
  await expect(input).toBeFocused(); await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Search this thread' })).toBeFocused();
});

for (const special of ['assistant', 'project_lead']) test(`wide ${special} thread menu holds only the Spoken replies switch`, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const made = await seed(); await overrideThread(page, made.id, { [special]: true, pr_url: PR, board: BOARD });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`); await expect(page.locator('#head h1')).toBeVisible();
  await expect(page.locator('#head .meta')).toHaveText(special === 'assistant' ? 'Across your projects' : /^project on /);
  await openMenu(page);
  await expect(menu(page).getByRole('switch')).toHaveCount(1); await expect(menu(page).getByRole('switch', { name: 'Spoken replies' })).toBeVisible();
  await expect(menu(page).locator('a, button:not([role="switch"])')).toHaveCount(0);
  await expect(page.locator('#head').locator('#thread-group, #verification, .menu-link, .export-action, button.archive, a[href*="/pull/"], .status-badge, .lead-chip')).toHaveCount(0);
});

for (const overlay of ['menu', 'files']) test(`resize to wide closes ${overlay} and moves marks to the second line`, async ({ page }) => {
  const made = await seed({ stub: true, sessions: [] }); await overrideThread(page, made.id, { pr_url: PR }); await open(page, made.id);
  await openMenu(page); if (overlay === 'files') await page.locator('#files-toggle').click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.locator('#files-sheet')).toBeHidden(); await expect(toggle(page)).toBeVisible(); await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(menu(page)).toBeHidden(); await expect(menu(page)).not.toHaveClass(/menu-open/);
  await expectOnSecondLine(page, page.locator('#head .title-block').getByText('stub', { exact: true }));
  await openMenu(page); await expect(menu(page).locator(`a[href="${PR}"]`)).toBeVisible(); await expect(menu(page).getByText('stub', { exact: true })).toHaveCount(0);
});

test('phone sticky pinned block leaves no seam under the header when scrolled', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed({ title: 'Sticky seam thread' });
  await ctx.post(made.id, { kind: 'progress', stage: 'build', done: 1, total: 1, machines: [], choice_waiting: false });
  const lines = Array.from({ length: 40 }, (_, i) => [i % 2 ? 'assistant' : 'human', `Message ${i} scrolling under the header.`, new Date(Date.UTC(2030, 0, 1, 0, i)).toISOString()]);
  await ctx.timedTranscript(made.id, lines);
  await open(page, made.id);
  await page.locator('#pinned .pin-toggle').click();
  await page.evaluate(() => { document.querySelector('#head').style.paddingBottom = '6.6px'; window.scrollTo(0, 400); });
  await expect.poll(() => page.evaluate(() => {
    const head = document.querySelector('#head').getBoundingClientRect();
    const pinned = document.querySelector('#pinned').getBoundingClientRect();
    return pinned.top - head.bottom;
  })).toBeLessThanOrEqual(0);
  const layers = await page.evaluate(() => {
    const head = document.querySelector('#head');
    const pinned = document.querySelector('#pinned');
    return {
      headZ: Number(getComputedStyle(head).zIndex),
      pinnedZ: Number(getComputedStyle(pinned).zIndex),
      overlap: head.getBoundingClientRect().bottom - pinned.getBoundingClientRect().top,
    };
  });
  expect(layers.headZ).toBeGreaterThan(layers.pinnedZ);
  expect(layers.overlap).toBeGreaterThanOrEqual(0);
  expect(layers.overlap).toBeLessThanOrEqual(2);
});

test('group picker saves explicit ungrouped and group changes, and reverts errors', async ({ page }) => {
  const made = await seed();
  let board = { group: null, group_explicit: false, groups: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }] };
  let fail = false; const writes = [];
  await page.route((url) => isChatPoll(url, made.id), async route => { const { response, json } = await fetchUnconditionalChat(route); json.thread.board = board; await fulfillChatJson(route, response, json); });
  await page.route(`**/api/boards/items/${made.id}`, async route => { const body = route.request().postDataJSON(); writes.push(body); if (fail) return route.fulfill({ status: 500, json: { error: 'failed' } }); board = { ...board, group: body.group, group_explicit: true }; await route.fulfill({ json: {} }); });
  await open(page, made.id);
  const picker = menu(page).getByLabel('Group', { exact: true });
  await expect(picker).toBeHidden();
  await openMenu(page);
  await expect(picker).toHaveValue('auto');
  await picker.selectOption('none'); await expect(picker).toHaveValue('none'); await expect(picker.locator('option[value=auto]')).toHaveCount(0);
  expect(writes[0]).toMatchObject({ machine: 'hub', project: '/tmp/project', group: null });
  await picker.selectOption('one'); await expect(picker).toHaveValue('one');
  await page.waitForTimeout(2500); await expect(picker).toHaveValue('one');
  fail = true; await picker.selectOption('two'); await expect(picker).toHaveValue('one'); await expect(page.locator('.group-error')).toContainText('failed');
});

test('group picker hides for empty, archived and special threads', async ({ page }) => {
  const made = await seed(); let fields = { board: { group: null, group_explicit: false, groups: [] } };
  await page.route((url) => isChatPoll(url, made.id), async route => { const { response, json } = await fetchUnconditionalChat(route); Object.assign(json.thread, fields); await fulfillChatJson(route, response, json); });
  await open(page, made.id); await expect(page.locator('#thread-group')).toHaveCount(0);
  fields = { archived: true, board: { groups: [{ id: 'one', name: 'One' }] } }; await page.reload(); await expect(page.locator('#head h1')).toBeVisible(); await expect(page.locator('#thread-group')).toHaveCount(0);
  fields = { assistant: true, board: { groups: [{ id: 'one', name: 'One' }] } }; await page.reload(); await expect(page.locator('#head h1')).toBeVisible(); await expect(page.locator('#thread-group')).toHaveCount(0);
});

test('grouped header shows group select inside menu at desktop and phone widths', async ({ page }) => {
  const made = await seed(); await overrideThread(page, made.id, { board: { group: 'board', group_explicit: true, groups: [{ id: 'board', name: 'Board & Groups' }] } });
  for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size); await open(page, made.id);
    const group = menu(page).getByLabel('Group', { exact: true });
    await expect(group).toBeHidden();
    await openMenu(page);
    await expect(group).toBeVisible();
    await expect(group).toHaveValue('board');
  }
});

test('verification and export completion preserve group focus and close phone menu', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed(); let releaseVerify, releaseExport;
  const verifyGate = new Promise(resolve => { releaseVerify = resolve; });
  const exportGate = new Promise(resolve => { releaseExport = resolve; });
  await overrideThread(page, made.id, { export: { ok: true }, board: { group: 'one', group_explicit: true, groups: [{ id: 'one', name: 'One' }] } });
  await page.route(`**/api/threads/${made.id}/verification`, async route => { await verifyGate; await route.fulfill({ json: { verification: 'quick', effective_verification: 'quick', project_verification: 'full', verification_locked: false } }); });
  await page.route(`**/api/threads/${made.id}/export`, async route => { await exportGate; await route.fulfill({ status: 200, body: '{}' }); });
  try {
    await open(page, made.id); await openMenu(page); await page.locator('#verification').selectOption('quick');
    await page.locator('#thread-group').focus(); releaseVerify(); await expect(page.locator('#thread-group')).toBeFocused();
    await page.waitForTimeout(200); await expect(page.locator('#thread-group')).toBeFocused();
    await menu(page).getByRole('button', { name: 'Export', exact: true }).click();
    await menu(page).getByRole('button', { name: 'Confirm', exact: true }).click();
    await page.locator('#thread-group').focus(); releaseExport();
    await expect(toggle(page)).toBeFocused(); await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false'); await expect(menu(page)).not.toHaveClass(/menu-open/);
  } finally { releaseVerify(); releaseExport(); }
});

// ---- wide screens (900px and up): one-row bar, Mockups and the ⋯ menu ----

// 60 characters.
const WIDE_TITLE = 'Move the less used header actions of a thread into one menu.';

// A real mockup card, a live lead and a lead name; the PR link and Group come from the chat override.
async function wideSeed({ title = WIDE_TITLE, patch = {} } = {}) {
  const made = await seed({ title });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'home.html'), '<h1>Mockup home</h1>');
  await ctx.patch(made.id, t => { t.worktree = worktree; t.slug = 'dark'; });
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Home mockup', format: 'mockup', width: 390, height: 260 });
  await ctx.patch(made.id, t => { t.sessions[0].live = true; t.lead_name = 'Ada'; Object.assign(t, patch); });
  return made;
}
async function openWide(page, id) {
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.locator('#head h1')).toBeVisible();
  await expect(toggle(page)).toBeVisible();
}
// The usual wide thread. Mutate the returned fields to change what the next poll shows.
async function wide(page, { width = 1280, height = 800, fields = {}, ...options } = {}) {
  await page.setViewportSize({ width, height });
  const made = await wideSeed(options);
  const shown = { pr_url: PR, board: BOARD, ...fields };
  await overrideThread(page, made.id, shown);
  await openWide(page, made.id);
  return { ...made, shown };
}
const inMenu = page => ({
  group: page.locator('#thread-group'),
  pr: page.locator(`#head a[href="${PR}"]`),
  terminal: page.locator('#head a.menu-link', { hasText: 'Open in terminal' }),
  verification: page.locator('#verification'),
  agents: page.locator('#head a.menu-link', { hasText: 'Agents' }),
  export: page.locator('#head .export-action > button'),
  archive: page.locator('#head button.archive.menu-sep'),
});
async function expectOnSecondLine(page, locator) {
  await expect(locator).toBeVisible();
  const [h1, box, block] = await Promise.all([page.locator('#head h1').boundingBox(), locator.boundingBox(), page.locator('#head .title-block').boundingBox()]);
  expect(box.y).toBeGreaterThanOrEqual(h1.y + h1.height - 1);
  expect(box.y + box.height).toBeLessThanOrEqual(block.y + block.height + 1);
}
// State badges come ahead of the details on the second line.
async function expectBeforeMeta(page, badge) {
  const [box, meta] = await Promise.all([badge.boundingBox(), page.locator('#head .meta').boundingBox()]);
  expect(box.x + box.width).toBeLessThanOrEqual(meta.x + 1);
}
const measureHead = page => page.evaluate(() => ({
  head: document.querySelector('#head').offsetHeight,
  headVar: getComputedStyle(document.documentElement).getPropertyValue('--head-h'),
  pinned: getComputedStyle(document.querySelector('#pinned')).top,
  chat: document.querySelector('#chat').getBoundingClientRect().top + window.scrollY,
}));
// Keeps a link click from leaving the page; on the document, so it survives header redraws.
const stayOnPage = page => page.evaluate(() => document.addEventListener('click', e => { if (e.target.closest('a')) e.preventDefault(); }, true));
const gate = () => { let release; const wait = new Promise(resolve => { release = resolve; }); return { wait, release }; };

for (const width of [900, 1100, 1280, 1920]) test(`wide closed header is one compact row at ${width}px`, async ({ page }) => {
  expect(WIDE_TITLE).toHaveLength(60);
  await wide(page, { width });
  await expect(page.locator('#head .gallery-shortcut:visible')).toHaveCount(1);
  expect(await page.locator('#head').evaluate(e => e.offsetHeight)).toBeLessThanOrEqual(80);
  expect(await page.locator('#head').evaluate(e => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const [block, mockups, more] = await Promise.all(['#head .title-block', '#head .gallery-shortcut:visible', '#head-menu-toggle'].map(s => page.locator(s).boundingBox()));
  expect(mockups.x).toBeGreaterThanOrEqual(block.x + block.width - 1);
  expect(more.x).toBeGreaterThanOrEqual(mockups.x + mockups.width - 1);
  expect(Math.abs((more.y + more.height / 2) - (mockups.y + mockups.height / 2))).toBeLessThan(6);
  expect(more.height).toBeGreaterThanOrEqual(32);
  await expect(page.locator('#head .back')).toBeHidden();
  await expectOnSecondLine(page, page.locator('#head .status-badge'));
  await expectOnSecondLine(page, page.locator('#head .lead-chip'));
  for (const [name, control] of Object.entries(inMenu(page))) {
    await expect(control, name).toHaveCount(1);
    await expect(control, name).toBeHidden();
  }
  await openMenu(page);
  for (const [name, control] of Object.entries(inMenu(page))) await expect(control, name).toBeVisible();
});

test('wide long title is cut with an ellipsis and the second line scrolls sideways', { tag: '@firefox' }, async ({ page }) => {
  const title = 'A very long thread title that cannot possibly fit on one line of a narrow wide screen, so it has to be cut short with an ellipsis';
  const made = await wide(page, { width: 900, title });
  await ctx.patch(made.id, t => { t.sessions[0].model = 'a-model-name-long-enough-to-overflow-the-second-line-of-the-header-on-its-own'; });
  await expect(page.locator('#head .meta')).toContainText('long-enough-to-overflow', { timeout: 10000 });
  await expect(page.locator('#head .meta')).not.toContainText('tmux');
  const h1 = page.locator('#head h1');
  await expect(h1).toHaveAttribute('title', title);
  const style = await h1.evaluate(e => { const css = getComputedStyle(e); return { overflow: css.overflow, textOverflow: css.textOverflow, whiteSpace: css.whiteSpace, cut: e.scrollWidth > e.clientWidth, height: e.offsetHeight, line: parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.5 }; });
  expect(style).toMatchObject({ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cut: true });
  expect(style.height).toBeLessThan(style.line * 1.5);
  const scrolled = await page.locator('#head .meta').evaluate(meta => {
    for (let node = meta; node && node.id !== 'head'; node = node.parentElement) {
      if (!['auto', 'scroll'].includes(getComputedStyle(node).overflowX) || node.scrollWidth <= node.clientWidth) continue;
      node.scrollLeft = 10000;
      return { moved: node.scrollLeft > 0, bar: node.offsetHeight - node.clientHeight };
    }
    return null;
  });
  expect(scrolled).toEqual({ moved: true, bar: 0 });
  expect(await page.locator('#head').evaluate(e => e.offsetHeight)).toBeLessThanOrEqual(80);
});

for (const width of [900, 1280]) test(`wide menu floats in order without moving the page at ${width}px`, async ({ page }) => {
  await wide(page, { width });
  const before = await measureHead(page);
  await openMenu(page);
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle(page)).toHaveAttribute('aria-controls', 'head-menu');
  expect(await measureHead(page)).toEqual(before);
  const boxes = [];
  for (const [name, control] of Object.entries(inMenu(page))) {
    expect(await control.evaluate(e => !!e.closest('#head-menu')), name).toBe(true);
    boxes.push({ name, ...(await control.boundingBox()) });
  }
  for (let i = 1; i < boxes.length; i++) expect(boxes[i].y, `${boxes[i].name} below ${boxes[i - 1].name}`).toBeGreaterThanOrEqual(boxes[i - 1].y + boxes[i - 1].height - 1);
  await expect(inMenu(page).pr).toHaveText(/Pull request #12/);
  await expect(menu(page).getByText('Group', { exact: true })).toBeVisible();
  await expect(menu(page).getByText('Verification', { exact: true })).toBeVisible();
  await expect(menu(page).locator('.menu-helper')).toHaveText("Inherited from the project's default");
  await expect(menu(page).locator('.export-menu-reason')).toBeVisible();
  const [box, head, more] = await Promise.all([menu(page).boundingBox(), page.locator('#head').boundingBox(), toggle(page).boundingBox()]);
  expect(Math.abs(box.width - 300)).toBeLessThanOrEqual(1);
  expect(box.y).toBeGreaterThanOrEqual(more.y + more.height - 1);
  // Right edge lines up with the header's content edge, as in the mockups.
  const inset = await page.locator('#head').evaluate(e => parseFloat(getComputedStyle(e).paddingRight));
  expect(Math.abs(head.x + head.width - inset - (box.x + box.width))).toBeLessThanOrEqual(1);
  // The agreed mockups: 16px side insets at 900px, 24px at 1280px.
  const side = width === 900 ? 16 : 24;
  const [title, block, mockups] = await Promise.all(['#head h1', '#head .title-block', '#head .gallery-shortcut:visible'].map(s => page.locator(s).boundingBox()));
  expect(title.x - head.x, 'title inset').toBeCloseTo(side, 0);
  expect(head.x + head.width - (more.x + more.width), 'toggle inset').toBeCloseTo(side, 0);
  expect(head.x + head.width - (box.x + box.width), 'menu inset').toBeCloseTo(side, 0);
  expect(mockups.x - (block.x + block.width), 'row gap').toBeCloseTo(width === 900 ? 8 : 12, 0);
  expect(more.x - (mockups.x + mockups.width), 'control gap').toBeCloseTo(width === 900 ? 6 : 8, 0);
  expect(await menu(page).evaluate(e => { const r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 10)); })).toBe(true);
  await toggle(page).click();
  await expect(menu(page)).toBeHidden();
  expect(await measureHead(page)).toEqual(before);
});

for (const level of ['full', 'quick']) test(`wide verification options name the inherited ${level} level without a prefix`, async ({ page }) => {
  const made = await wide(page, { fields: { project_verification: level, effective_verification: level } });
  const label = level === 'full' ? 'Full' : 'Quick';
  const options = page.locator('#verification option');
  await openMenu(page);
  await expect(options).toHaveText([`${label} (default)`, 'Full', 'Quick', 'Skip']);
  const next = level === 'full' ? 'quick' : 'full';
  Object.assign(made.shown, { project_verification: next, effective_verification: next });
  await expect(options).toHaveText([`${next === 'full' ? 'Full' : 'Quick'} (default)`, 'Full', 'Quick', 'Skip'], { timeout: 10000 });
});

test('wide Escape, outside clicks and menu links close the menu', async ({ page }) => {
  await wide(page);
  await stayOnPage(page);
  await openMenu(page);
  await inMenu(page).agents.focus();
  await page.keyboard.press('Escape');
  await expect(menu(page)).toBeHidden();
  await expect(toggle(page)).toBeFocused();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  for (const outside of ['#head h1', '#chat']) {
    await openMenu(page);
    await page.locator(outside).click({ position: { x: 5, y: 5 } });
    await expect(menu(page), outside).toBeHidden();
  }
  for (const name of ['terminal', 'agents', 'pr']) {
    await openMenu(page);
    await inMenu(page)[name].click();
    await expect(menu(page), name).toBeHidden();
    await expect(toggle(page), name).toHaveAttribute('aria-expanded', 'false');
  }
});

for (const level of ['quick', 'skip', 'full']) test(`wide ⋯ ${level === 'full' ? 'has no dot' : 'carries the amber dot'} for ${level}`, async ({ page }) => {
  await wide(page, { patch: { verification: level } });
  const name = level === 'full' ? 'Thread actions' : `Thread actions · Verification: ${level === 'quick' ? 'Quick' : 'Skip'}`;
  await expect(toggle(page)).toHaveAttribute('aria-label', name);
  await expect(toggle(page).locator('.menu-dot.amber:visible')).toHaveCount(level === 'full' ? 0 : 1);
});

test('wide verification save keeps the menu open and parks then returns focus', async ({ page }) => {
  const made = await wide(page);
  const hold = gate();
  await page.route(`**/api/threads/${made.id}/verification`, async route => { await hold.wait; await route.continue(); });
  try {
    await openMenu(page);
    const select = inMenu(page).verification;
    await select.focus();
    await select.selectOption('quick');
    await expect(select).toBeDisabled();
    await expect(menu(page)).toBeFocused();
    await expect(menu(page)).toBeVisible();
    hold.release();
    await expect(select).toBeEnabled();
    await expect(select).toBeFocused();
    await expect(select).toHaveValue('quick');
    await expect(menu(page)).toBeVisible();
    await expect(toggle(page).locator('.menu-dot.amber')).toBeVisible();
  } finally { hold.release(); }
});

for (const closed of [false, true]) test(`wide failed verification save ${closed ? 'reopens the menu closed while saving' : 'shows its error in the open menu'}`, async ({ page }) => {
  const made = await wide(page);
  const hold = gate();
  await page.route(`**/api/threads/${made.id}/verification`, async route => { await hold.wait; await route.fulfill({ status: 500, json: { error: 'No change' } }); });
  try {
    await openMenu(page);
    await inMenu(page).verification.selectOption('skip');
    await expect(inMenu(page).verification).toBeDisabled();
    await expect(menu(page)).toBeVisible();
    if (closed) { await toggle(page).click(); await expect(menu(page)).toBeHidden(); }
    hold.release();
    await expect(menu(page).locator('.verify-error[role="alert"]')).toHaveText('Verification not changed: No change');
    await expect(menu(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(inMenu(page).verification).toHaveValue('');
  } finally { hold.release(); }
});

// The board write is answered here; a success moves the group the next poll shows.
async function boardRoute(page, made, hold, fail) {
  await page.route(`**/api/boards/items/${made.id}`, async route => {
    await hold.wait;
    if (fail) return route.fulfill({ status: 500, json: { error: 'failed' } });
    made.shown.board = { ...BOARD, group: route.request().postDataJSON().group };
    return route.fulfill({ json: {} });
  });
}

test('wide group change keeps the menu open', async ({ page }) => {
  const made = await wide(page);
  const hold = gate(); hold.release();
  await boardRoute(page, made, hold, false);
  await openMenu(page);
  const picker = inMenu(page).group;
  await picker.selectOption('two');
  await expect(picker).toBeEnabled();
  await expect(picker).toHaveValue('two');
  await expect(menu(page)).toBeVisible();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
});

for (const closed of [false, true]) test(`wide failed group save ${closed ? 'reopens the menu closed while saving' : 'returns focus to the picker beside the error'}`, async ({ page }) => {
  const made = await wide(page);
  const hold = gate();
  await boardRoute(page, made, hold, true);
  try {
    await openMenu(page);
    const picker = inMenu(page).group;
    await picker.focus();
    await picker.selectOption('two');
    await expect(picker).toBeDisabled();
    await expect(menu(page)).toBeVisible();
    if (closed) { await toggle(page).click(); await expect(menu(page)).toBeHidden(); }
    hold.release();
    await expect(menu(page).locator('.group-error[role="alert"]')).toHaveText('Group not changed: failed');
    await expect(menu(page)).toBeVisible();
    await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
    await expect(picker).toHaveValue('one');
    if (!closed) await expect(picker).toBeFocused();
  } finally { hold.release(); }
});

test('wide redraw waits while the group picker has focus', async ({ page }) => {
  const made = await wide(page);
  await openMenu(page);
  await inMenu(page).group.focus();
  const polled = page.waitForResponse(async response => isChatPoll(response.url(), made.id) && (await response.text().catch(() => '')).includes('Held title'));
  await redraw(ctx, made.id, 'Held title');
  await polled;
  await page.waitForTimeout(300);
  await expect(page.locator('#head h1')).toHaveText(WIDE_TITLE);
  await expect(inMenu(page).group).toBeFocused();
  await inMenu(page).agents.focus();
  await expect(page.locator('#head h1')).toHaveText('Held title');
});

test('wide Archive confirmation stays in the menu and Cancel restores Archive', async ({ page }) => {
  await wide(page);
  await openMenu(page);
  await inMenu(page).archive.click();
  await expect(menu(page).getByRole('button', { name: 'Confirm archive' })).toBeVisible();
  await expect(menu(page).getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  await expect(menu(page).getByText('Archive thread?')).toBeVisible();
  await expect(menu(page).getByText('Stops its sessions and preserves its work. A checkout that cannot be removed safely is kept.')).toBeVisible();
  await menu(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(menu(page)).toBeVisible();
  await expect(inMenu(page).archive).toBeVisible();
  await expect(menu(page).locator('.archive-go')).toHaveCount(0);
});

test('wide Export confirmation stays in the menu', async ({ page }) => {
  await wide(page, { fields: { export: { ok: true } } });
  await openMenu(page);
  await inMenu(page).export.click();
  await expect(menu(page).getByText('Export and hand off? This thread stops taking work here.')).toBeVisible();
  await expect(menu(page).getByRole('button', { name: 'Confirm', exact: true })).toBeVisible();
  await menu(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(menu(page)).toBeVisible();
  await expect(inMenu(page).export).toHaveText('Export');
});

test('crossing 900px either way closes the open menu', async ({ page }) => {
  await wide(page);
  await openMenu(page);
  await inMenu(page).archive.click();
  await page.setViewportSize({ width: 800, height: 800 });
  await expect(menu(page)).toBeHidden();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(menu(page).locator('.archive-go')).toHaveCount(0);
  await openMenu(page);
  await inMenu(page).archive.click();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(menu(page)).toBeHidden();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(menu(page).locator('.archive-go')).toHaveCount(0);
  await openMenu(page);
});

test('wide PR link keeps focus across a live redraw', async ({ page }) => {
  const made = await wide(page);
  await openMenu(page);
  await inMenu(page).pr.focus();
  await inMenu(page).pr.evaluate(e => { e.dataset.beforeRedraw = 'yes'; });
  await redraw(ctx, made.id, 'Redrawn wide title');
  await expect(page.locator('#head h1')).toHaveText('Redrawn wide title', { timeout: 10000 });
  await expect(page.locator('[data-before-redraw]')).toHaveCount(0);
  await expect(menu(page)).toBeVisible();
  await expect(inMenu(page).pr).toBeFocused();
});

test('wide short menu scrolls and keeps its scroll and focus across a redraw', { tag: '@firefox' }, async ({ page }) => {
  const made = await wide(page, { height: 360 });
  await openMenu(page);
  await inMenu(page).archive.click();
  const box = await menu(page).boundingBox();
  expect(box.y + box.height).toBeLessThanOrEqual(360);
  await menu(page).evaluate(e => { e.scrollTop = e.scrollHeight; });
  const scrolled = await menu(page).evaluate(e => e.scrollTop);
  expect(scrolled).toBeGreaterThan(50);
  const confirm = menu(page).getByRole('button', { name: 'Confirm archive' });
  await confirm.focus();
  await redraw(ctx, made.id, 'Short redraw');
  await expect(page.locator('#head h1')).toHaveText('Short redraw', { timeout: 10000 });
  await expect(confirm).toBeFocused();
  expect(await menu(page).evaluate(e => e.scrollTop)).toBe(scrolled);
});

// A stored aside on a real assistant message, so the list can scroll to it and open it.
async function addAside(page, made) {
  const at = new Date().toISOString();
  await ctx.timedTranscript(made.id, [['human', 'Hello', at], ['assistant', 'Words to discuss.', at]]);
  const bubble = page.locator('.bubble.assistant[data-message-id]');
  await expect(bubble).toHaveCount(1, { timeout: 10000 });
  const messageId = await bubble.getAttribute('data-message-id');
  await ctx.patch(made.id, t => {
    t.asides = [{ id: 'a1', number: 1, anchor: { message_id: messageId, start: 0, end: 5, quote: 'Words' }, action: 'ask', created_at: at, provider: 'claude', slot: 'standard', cli_id: 'cli', status: 'open', pending: [], turn: null, history: [{ kind: 'ask', text: 'Why these?', reply: 'Because of the aside.' }], failed: null, closed_at: null, outcome: null, sent_line: null }];
  });
  await expect(page.locator('#head .aside-chip')).toBeVisible({ timeout: 10000 });
}

test('wide opening ⋯ closes the asides list and the first row takes a real click', async ({ page }) => {
  const made = await wide(page);
  await addAside(page, made);
  await page.locator('#head .aside-chip').click();
  await expect(page.locator('#head .aside-list')).toBeVisible();
  await toggle(page).click();
  await expect(menu(page)).toBeVisible();
  await expect(page.locator('#head .aside-list')).toHaveCount(0);
  await inMenu(page).group.click();
  await expect(inMenu(page).group).toBeFocused();
  await expect(menu(page)).toBeVisible();
});

test('wide asides chip closes the Archive confirmation and its list stays usable', async ({ page }) => {
  const made = await wide(page);
  await addAside(page, made);
  await openMenu(page);
  await inMenu(page).archive.click();
  await expect(menu(page).locator('.archive-go')).toBeVisible();
  await page.locator('#head .aside-chip').click();
  const list = page.locator('#head .aside-list');
  // No retry: the redraw that clears the confirmation must not drop the list until the next poll.
  expect(await list.isVisible()).toBe(true);
  await expect(menu(page)).toBeHidden();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(list).toBeVisible();
  await redraw(ctx, made.id, 'Redrawn under the list');
  await expect(page.locator('#head h1')).toHaveText('Redrawn under the list', { timeout: 10000 });
  await expect(list).toBeVisible();
  await list.getByRole('button', { name: /Aside 1 ·/ }).click();
  await expect(page.locator('#aside-panel')).toBeVisible();
  await expect(page.locator('#aside-panel')).toContainText('Because of the aside.');
  await expect(list).toHaveCount(0);
  await openMenu(page);
  await expect(inMenu(page).archive).toBeVisible();
  await expect(menu(page).locator('.archive-go')).toHaveCount(0);
});

test('wide stub and archived badges sit on the second line and the menu follows the state', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const made = await seed({ stub: true, sessions: [] });
  await overrideThread(page, made.id, { pr_url: PR, board: BOARD });
  await openWide(page, made.id);
  const block = page.locator('#head .title-block');
  await expectOnSecondLine(page, block.getByText('stub', { exact: true }));
  await expectBeforeMeta(page, block.getByText('stub', { exact: true }));
  await openMenu(page);
  await expect(inMenu(page).terminal).toHaveCount(0);
  await inMenu(page).archive.click();
  await expect(menu(page).locator('.archive-go')).toBeVisible();
  await expect(menu(page).getByText('Stops its sessions and preserves its work. A checkout that cannot be removed safely is kept.')).toHaveCount(0);
  await ctx.patch(made.id, t => { t.archived = true; });
  await expect(block.getByText('archived', { exact: true })).toBeVisible({ timeout: 10000 });
  await expectOnSecondLine(page, block.getByText('archived', { exact: true }));
  await expectBeforeMeta(page, block.getByText('archived', { exact: true }));
  await expect(inMenu(page).pr).toBeVisible();
  await expect(inMenu(page).verification).toBeDisabled();
  await expect(inMenu(page).agents).toBeVisible();
  await expect(inMenu(page).export).toBeDisabled();
  await expect(menu(page).locator('.export-menu-reason')).toBeVisible();
  await expect(inMenu(page).group).toHaveCount(0);
  await expect(menu(page).locator('.archive, .archive-go')).toHaveCount(0);
});

test('wide multi-repo thread keeps repository chips below the second line and has no PR link', { tag: '@firefox' }, async ({ page }) => {
  await wide(page, { fields: { multi_repo: { name: 'Pair', primary: 'web', repos: [{ alias: 'web', path: '/tmp/web' }, { alias: 'api', path: '/tmp/api' }] }, export: { ok: true } } });
  const chips = page.locator('#head .mr-chips');
  await expect(chips).toBeVisible();
  const [line, box] = await Promise.all([page.locator('#head .status-badge').boundingBox(), chips.boundingBox()]);
  expect(box.y).toBeGreaterThanOrEqual(line.y + line.height - 1);
  await openMenu(page);
  await expect(inMenu(page).pr).toHaveCount(0);
  await expect(inMenu(page).export).toBeDisabled();
  await expect(menu(page).locator('.export-menu-reason')).toBeVisible();
});

test('wide package chips sit on the second line', async ({ page }) => {
  await wide(page, { fields: { package: { items: [] }, package_of: 'parent-thread', package_of_info: { title: 'Parent' } } });
  await expectOnSecondLine(page, page.locator('#head .title-block').getByText('Package', { exact: true }));
  await expectOnSecondLine(page, page.locator('#head .title-block').getByText(/^Part of Parent/));
});


// Archive waits cover a hub round trip plus polls: allow for a busy machine.
const slow = expect.configure({ timeout: 15000 });
// ---- confirmed Archive: warnings, one request, receipt floor, status and recovery ----

const WARN = ['2 queued messages will stop sending.', 'The machine is offline: cleanup will finish when it is back.'];
const archivedBadge = page => page.locator('#head .badge', { hasText: 'archived' });
const confirmedId = (hub) => hub.posts.map(p => p.confirmation_id);
async function tapArchive(page) {
  await openMenu(page);
  await menu(page).getByRole('button', { name: 'Archive', exact: true }).click();
}

for (const { form, size } of FORMS) test(`first tap shows the warnings, second tap sends one confirmed request (${form})`, async ({ page }) => {
  if (size) await page.setViewportSize(size);
  const made = await seed(); const hub = await archiveFixture(page, made.id, { fields: { archive_warnings: WARN } });
  await open(page, made.id);
  await slow(page.locator('#head .archive-status')).toHaveCount(0);
  await tapArchive(page);
  await slow(menu(page).locator('.archive-warnings li')).toHaveText(WARN);
  await slow(menu(page).getByText('Stops its sessions and preserves its work. A checkout that cannot be removed safely is kept.')).toBeVisible();
  slow(hub.posts).toHaveLength(0);
  await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow.poll(() => hub.posts.length).toBe(1);
  slow(hub.posts[0]).toMatchObject({ incarnation: 'inc-1' });
  slow(hub.posts[0].confirmation_id).toMatch(/\S/);
  await slow(archivedBadge(page)).toBeVisible();
  await slow(page.locator('#head .archive-status[data-phase="pending"]')).toContainText('Archive cleanup in progress');
  await slow(page.locator('#head .archive-status')).toContainText('Waiting for the machine to come back');
  await slow(page.locator('#head button.archive')).toHaveCount(0);
  await slow(page.locator('#msg')).toBeDisabled();
  slow(hub.legacy || 0).toBe(0);
});

test('a double click on Confirm sends one request', async ({ page }) => {
  const made = await seed();
  const hub = await archiveFixture(page, made.id, { reply: async (route, body, state, accept) => { await new Promise(r => setTimeout(r, 400)); await accept(route, body); } });
  await open(page, made.id); await tapArchive(page);
  // Both clicks are delivered in one task, before the page can redraw the button away, so only the page's own guard stops the second.
  await menu(page).getByRole('button', { name: 'Confirm archive' }).evaluate((button) => { button.click(); button.click(); });
  await slow(archivedBadge(page)).toBeVisible();
  slow(hub.posts).toHaveLength(1);
});

test('status moves pending, attention, complete on the archived thread with no further confirmation', async ({ page }) => {
  const made = await seed(); const hub = await archiveFixture(page, made.id);
  await open(page, made.id); await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  const status = page.locator('#head .archive-status');
  await slow(status).toHaveAttribute('data-phase', 'pending');
  hub.fields.archive_status = { phase: 'attention', revision: 2, last_confirmed: '2030-01-01T00:01:00Z', pending: [], attention: [{ code: 'worktree_kept', message: 'Work was kept because it is not merged.', location: '/work/tree' }] };
  await slow(status).toHaveAttribute('data-phase', 'attention', { timeout: 10000 });
  await slow(status).toContainText('Work was kept because it is not merged.'); await slow(status.locator('code')).toHaveText('/work/tree');
  hub.fields.archive_status = { phase: 'complete', revision: 3, last_confirmed: '2030-01-01T00:02:00Z', pending: [], attention: [] };
  await slow(status).toHaveAttribute('data-phase', 'complete', { timeout: 10000 });
  await slow(status).toContainText('Archive complete');
  await slow(page.locator('#head button.archive, #head .archive-go')).toHaveCount(0);
  slow(hub.posts).toHaveLength(1);
});

test('an older status revision from a stale read does not replace the receipt status', async ({ page }) => {
  const made = await seed(); const hub = await archiveFixture(page, made.id, { reply: async (route, body, state) => {
    // The hub's reads stay at the pre-confirm state: archived false, as a lagging cache would serve.
    await route.fulfill({ status: 202, json: { operation_id: 'op-1', archived_at: '2030-01-01T00:00:00Z', incarnation: body.incarnation, status: RECEIPT_STATUS(5) } });
  } });
  await open(page, made.id); await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow(archivedBadge(page)).toBeVisible();
  const before = hub.chatReads;
  await slow.poll(() => hub.chatReads, { timeout: 15000 }).toBeGreaterThan(before + 1);
  await slow(archivedBadge(page)).toBeVisible();
  await slow(page.locator('#head .archive-status[data-phase="pending"]')).toBeVisible();
  await slow(page.locator('#head button.archive')).toHaveCount(0);
  await slow(page.locator('#msg')).toBeDisabled();
});

test('a read taken before the receipt cannot bring the controls back (200)', async ({ page }) => {
  const made = await seed(); const hub = await archiveFixture(page, made.id);
  await open(page, made.id);
  let release; const gate = new Promise(r => { release = r; }); let held = false;
  hub.holdChat = () => { held = true; return gate; };
  await slow.poll(() => held, { timeout: 10000 }).toBe(true);
  await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow(archivedBadge(page)).toBeVisible();
  release();
  const before = hub.chatReads; await slow.poll(() => hub.chatReads, { timeout: 15000 }).toBeGreaterThan(before);
  await slow(archivedBadge(page)).toBeVisible(); await slow(page.locator('#head button.archive')).toHaveCount(0);
});

test('a read taken before the receipt cannot bring the controls back (304)', async ({ page }) => {
  const made = await seed(); const hub = await archiveFixture(page, made.id);
  await open(page, made.id);
  await slow.poll(() => hub.chatReads, { timeout: 10000 }).toBeGreaterThan(1);
  let release; const gate = new Promise(r => { release = r; }); let held = false;
  hub.hold304 = () => { held = true; return gate; };
  await slow.poll(() => held, { timeout: 10000 }).toBe(true);
  await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow(archivedBadge(page)).toBeVisible();
  release();
  const before = hub.chatReads; await slow.poll(() => hub.chatReads, { timeout: 15000 }).toBeGreaterThan(before);
  await slow(archivedBadge(page)).toBeVisible(); await slow(page.locator('#head button.archive')).toHaveCount(0);
});

test('an older-messages page requested before the receipt leaves the thread archived', async ({ page }) => {
  const made = await seed();
  await ctx.timedTranscript(made.id, Array.from({ length: 120 }, (_, i) => ['human', `Long message ${i}`, new Date(Date.UTC(2030, 0, 1, 0, i)).toISOString()]));
  // Reads keep showing the pre-confirm thread (a lagging cache): only the receipt floor can keep it archived.
  const hub = await archiveFixture(page, made.id, { reply: async (route, body) => route.fulfill({ status: 202, json: { operation_id: 'op-1', archived_at: '2030-01-01T00:00:00Z', incarnation: body.incarnation, status: RECEIPT_STATUS(1) } }) });
  let release; const gate = new Promise(r => { release = r; }); let held = false;
  await page.route(url => new URL(url).pathname.endsWith(`/api/threads/${made.id}/chat`) && new URL(url).searchParams.has('older'), async route => {
    held = true; await gate; await route.continue();
  });
  await open(page, made.id);
  const older = page.locator('#load-older'); await slow(older).toBeVisible();
  await older.click(); await slow.poll(() => held).toBe(true);
  await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow(archivedBadge(page)).toBeVisible();
  release();
  await slow(older).toBeEnabled({ timeout: 10000 });
  const reads = hub.chatReads; await slow.poll(() => hub.chatReads, { timeout: 15000 }).toBeGreaterThan(reads);
  await slow(archivedBadge(page)).toBeVisible(); await slow(page.locator('#head button.archive')).toHaveCount(0);
  slow(hub.posts).toHaveLength(1);
});

test('a lost reply keeps the confirmed request; a reload sends the same id again', async ({ page }) => {
  const made = await seed(); let lose = true;
  const hub = await archiveFixture(page, made.id, { reply: async (route, body, state, accept) => { if (lose) return route.abort('failed'); return accept(route, body); } });
  await open(page, made.id); await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow.poll(() => hub.posts.length).toBeGreaterThanOrEqual(1);
  await slow(page.locator('#head .archive-status.requested')).toBeVisible();
  await slow(menu(page).locator('button.archive')).toBeDisabled();
  await slow(archivedBadge(page)).toHaveCount(0);
  await page.reload(); await slow(page.locator('#head h1')).toBeVisible();
  const sent = hub.posts.length; lose = false;
  await slow(archivedBadge(page)).toBeVisible({ timeout: 15000 });
  slow(hub.posts.length).toBeGreaterThan(sent);
  slow(new Set(confirmedId(hub)).size).toBe(1);
  slow(await page.evaluate((k) => sessionStorage.getItem(k), `wheelchair.archiveConfirm:${made.id}`)).toBeNull();
});

test('a lost reply after the hub committed ends the request without a resend', async ({ page }) => {
  const made = await seed();
  const hub = await archiveFixture(page, made.id, { reply: async (route, body, state) => {
    Object.assign(state.fields, { archived: true, archived_at: '2030-01-01T00:00:00Z', archive_status: RECEIPT_STATUS(1) }); await route.abort('failed');
  } });
  await open(page, made.id); await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow(archivedBadge(page)).toBeVisible({ timeout: 10000 });
  await slow(page.locator('#head .archive-status[data-phase="pending"]')).toBeVisible();
  slow(hub.posts).toHaveLength(1);
  slow(await page.evaluate((k) => sessionStorage.getItem(k), `wheelchair.archiveConfirm:${made.id}`)).toBeNull();
});

test('an older incarnation is dropped on reload instead of archiving the reopened thread', async ({ page }) => {
  const made = await seed();
  const hub = await archiveFixture(page, made.id, { reply: async (route) => route.abort('failed') });
  await open(page, made.id); await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow.poll(() => hub.posts.length).toBeGreaterThanOrEqual(1);
  hub.fields.archive_incarnation = 'inc-2'; // reopened elsewhere meanwhile
  await page.reload(); await slow(page.locator('#head h1')).toBeVisible();
  await slow(menu(page).locator('button.archive, .archive-go')).toHaveCount(1, { timeout: 10000 });
  // Two more reads of the reopened thread later, nothing was resent.
  const count = hub.posts.length, reads = hub.chatReads;
  await slow.poll(() => hub.chatReads, { timeout: 15000 }).toBeGreaterThan(reads + 1);
  slow(hub.posts.length).toBe(count);
  slow(await page.evaluate((k) => sessionStorage.getItem(k), `wheelchair.archiveConfirm:${made.id}`)).toBeNull();
});

test('an old hub refuses explicitly and Archive falls back to nothing', async ({ page }) => {
  const made = await seed();
  const hub = await archiveFixture(page, made.id, { reply: async (route) => route.fulfill({ status: 404, json: { error: 'not found' } }) });
  await open(page, made.id); await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  const error = page.locator('#error'); await slow(error).toContainText('Archive failed'); await slow(error).toContainText('too old');
  slow(hub.legacy || 0).toBe(0); slow(hub.posts).toHaveLength(1);
  slow(await page.evaluate((k) => sessionStorage.getItem(k), `wheelchair.archiveConfirm:${made.id}`)).toBeNull();
  await openMenu(page); await slow(menu(page).getByRole('button', { name: 'Archive', exact: true })).toBeEnabled();
  await menu(page).getByRole('button', { name: 'Archive', exact: true }).click(); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow.poll(() => hub.posts.length).toBe(2);
  slow(new Set(confirmedId(hub)).size).toBe(2);
});

test('another tab converges: its open confirmation closes and the thread reads archived', async ({ page, context }) => {
  const made = await seed(); const hub = await archiveFixture(page, made.id, { fields: { archive_warnings: WARN } });
  const other = await context.newPage(); await other.setViewportSize({ width: 390, height: 844 });
  await archiveFixture(other, made.id, { state: hub });
  try {
    await open(page, made.id); await open(other, made.id);
    await tapArchive(other);
    await slow(menu(other).locator('.archive-go')).toBeVisible();
    await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
    await slow(archivedBadge(page)).toBeVisible();
    await slow(archivedBadge(other)).toBeVisible({ timeout: 10000 });
    await slow(other.locator('.archive-go, #head button.archive')).toHaveCount(0);
    await slow(other.locator('#msg')).toBeDisabled();
    await slow(other.locator('#head .archive-status[data-phase="pending"]')).toBeVisible();
    slow(hub.posts).toHaveLength(1);
  } finally { await other.unrouteAll({ behavior: 'ignoreErrors' }); await other.close(); }
});

test('queued text and files stay readable, read-only, on the archived thread', async ({ page }) => {
  const made = await seed({ kept_files: ['1700-keep.png'] });
  await archiveFixture(page, made.id, { fields: { archived: true, archived_at: '2030-01-01T00:00:00Z', archive_status: RECEIPT_STATUS(2),
    archived_queue: [
      { text: 'Please add the footer', at: '2030-01-01T00:00:01Z', state: 'unsent', files: ['/uploads/1700-keep.png'] },
      { text: 'Maybe this got through', at: '2030-01-01T00:00:02Z', state: 'uncertain', files: ['/uploads/1700-gone.txt'] },
    ] } });
  await open(page, made.id);
  const unsent = page.locator('#chat .archived-queue[data-archive-state="unsent"]'), uncertain = page.locator('#chat .archived-queue[data-archive-state="uncertain"]');
  await slow(unsent).toContainText('Please add the footer'); await slow(unsent.locator('.tag')).toHaveText('not sent');
  await slow(uncertain).toContainText('Maybe this got through'); await slow(uncertain.locator('.tag')).toHaveText('may have been sent');
  await slow(page.locator('#chat .archived-queue button')).toHaveCount(0);
  await slow(page.locator('#chat').getByRole('button', { name: /Send now|Take back/ })).toHaveCount(0);
  const kept = page.locator('#chat a.sent-image[href$="/files/1700-keep.png"]'); await slow(kept).toHaveCount(1);
  await slow(page.locator('#chat .sent-file', { hasText: 'gone.txt' })).toBeVisible();
  await slow(page.locator('#chat a.sent-file[href*="1700-gone.txt"]')).toHaveCount(0);
  await slow(page.locator('#msg')).toBeDisabled(); await slow(page.locator('#send')).toBeDisabled();
  await slow(page.locator('#queued-note')).toBeHidden();
});

// ---- a success reply that cannot prove the Archive, the receipt floor without storage, and what is readable meanwhile ----

const REPLY_AT = '2030-01-01T00:00:00Z';
const BAD_REPLIES = {
  'a success reply whose body was lost': (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: '' }),
  'a success reply with a cut-off body': (route) => route.fulfill({ status: 202, contentType: 'application/json', body: `{"operation_id":"op-1","archived_at":"${REPLY_AT}","sta` }),
  'an incomplete receipt': (route, body) => route.fulfill({ status: 202, json: { operation_id: 'op-1', incarnation: body.incarnation } }),
  'a receipt for another incarnation': (route) => route.fulfill({ status: 202, json: { operation_id: 'op-1', archived_at: REPLY_AT, incarnation: 'inc-other', status: RECEIPT_STATUS(1) } }),
};
const floorOf = (page, id) => page.evaluate((thread) => ({ memory: window.WCArchiveFloor.get(thread), stored: sessionStorage.getItem('wheelchair.archiveFloor') }), id);
const requestOf = (page, id) => page.evaluate((k) => sessionStorage.getItem(k), `wheelchair.archiveConfirm:${id}`);

for (const [name, bad] of Object.entries(BAD_REPLIES)) test(`${name} is neither a rejection nor a receipt: the same id is sent again, across a reload, until the hub answers`, async ({ page }) => {
  const made = await seed(); let lying = true;
  const hub = await archiveFixture(page, made.id, { reply: async (route, body, state, accept) => (lying ? bad(route, body) : accept(route, body)) });
  await open(page, made.id); await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow.poll(() => hub.posts.length, { timeout: 15000 }).toBeGreaterThanOrEqual(1);
  // No false floor: the thread is not shown archived, the confirmation is still held and still waiting.
  await slow(page.locator('#head .archive-status.requested')).toBeVisible({ timeout: 15000 });
  await slow(archivedBadge(page)).toHaveCount(0);
  slow(await floorOf(page, made.id)).toEqual({ memory: null, stored: null });
  slow(await requestOf(page, made.id)).not.toBeNull();
  // The next poll resends it on its own, with the same id.
  const sent = hub.posts.length;
  await slow.poll(() => hub.posts.length, { timeout: 20000 }).toBeGreaterThan(sent);
  slow(page.url()).toContain(made.id);
  await slow(page.locator('#error')).not.toContainText('Archive failed');
  // A reload in the same tab keeps it, and once the hub answers properly it converges on the same id.
  await page.reload(); await slow(page.locator('#head h1')).toBeVisible();
  slow(await requestOf(page, made.id)).not.toBeNull();
  lying = false;
  await slow(archivedBadge(page)).toBeVisible({ timeout: 20000 });
  await slow(page.locator('#head .archive-status[data-phase="pending"]')).toBeVisible({ timeout: 15000 });
  slow(new Set(confirmedId(hub)).size).toBe(1);
  slow(await requestOf(page, made.id)).toBeNull();
  slow((await floorOf(page, made.id)).memory).toMatchObject({ receipt_incarnation: 'inc-1' });
});

// Receipts the hub gives while its own reads still show the thread as it was before the Archive (a lagging cache).
const LAGGING = (revision = 1) => async (route, body) => route.fulfill({ status: 202, json: { operation_id: 'op-1', archived_at: REPLY_AT, incarnation: body.incarnation, status: RECEIPT_STATUS(revision) } });

test('with sessionStorage unusable, the receipt still holds the thread archived against older reads', async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(window, 'sessionStorage', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } }); });
  const made = await seed(); const hub = await archiveFixture(page, made.id, { reply: LAGGING(1) });
  await open(page, made.id); await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow(archivedBadge(page)).toBeVisible({ timeout: 15000 });
  await slow(page.locator('#head .archive-status[data-phase="pending"]')).toBeVisible();
  const reads = hub.chatReads; await slow.poll(() => hub.chatReads, { timeout: 20000 }).toBeGreaterThan(reads + 1);
  await slow(archivedBadge(page)).toBeVisible(); await slow(page.locator('#head button.archive')).toHaveCount(0);
  await slow(page.locator('#msg')).toBeDisabled();
  slow(hub.posts).toHaveLength(1);
});

test('the receipt is not forgotten with time while this page has it', async ({ page }) => {
  await page.addInitScript(() => { const real = Date.now.bind(Date); window.__skew = 0; Date.now = () => real() + window.__skew; });
  const made = await seed(); const hub = await archiveFixture(page, made.id, { reply: LAGGING(1) });
  await open(page, made.id); await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await slow(archivedBadge(page)).toBeVisible({ timeout: 15000 });
  await page.evaluate(() => { window.__skew = 60 * 60 * 1000; }); // an hour on, still no read that shows the thread archived
  const reads = hub.chatReads; await slow.poll(() => hub.chatReads, { timeout: 20000 }).toBeGreaterThan(reads + 1);
  await slow(archivedBadge(page)).toBeVisible(); await slow(page.locator('#head button.archive')).toHaveCount(0);
  await slow(page.locator('#head .archive-status[data-phase="pending"]')).toBeVisible();
});

test('a fresh accepted status raises the floor: an older status that arrives later does not lower it', async ({ page }) => {
  const made = await seed(); const hub = await archiveFixture(page, made.id);
  await open(page, made.id); await tapArchive(page); await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  const status = page.locator('#head .archive-status');
  await slow(status).toHaveAttribute('data-phase', 'pending', { timeout: 15000 });
  hub.fields.archive_status = { phase: 'complete', revision: 4, last_confirmed: '2030-01-01T00:03:00Z', pending: [], attention: [] };
  await slow(status).toHaveAttribute('data-phase', 'complete', { timeout: 20000 });
  // A read the hub answered earlier (revision 2, still pending) arrives after it.
  hub.fields.archive_status = { phase: 'pending', revision: 2, last_confirmed: '2030-01-01T00:01:00Z', pending: [{ code: 'machine_offline', message: 'Waiting for the machine to come back' }], attention: [] };
  const reads = hub.chatReads; await slow.poll(() => hub.chatReads, { timeout: 20000 }).toBeGreaterThan(reads + 1);
  await slow(status).toHaveAttribute('data-phase', 'complete'); await slow(status).toContainText('Archive complete');
  await slow(status).not.toContainText('Waiting for the machine');
  slow(hub.posts).toHaveLength(1);
});

const SENT_CARDS = (t) => {
  for (const [file, name, title] of [['1701-avail.txt', 'avail.txt', 'Available doc'], ['1700-keep.txt', 'keep.txt', 'Kept doc'], ['1702-gone.txt', 'gone.txt', 'Gone doc']]) {
    t.cards.push({ id: 'file-' + file, kind: 'file', title, file, name, size: 12, created_at: '2030-01-01T00:00:00Z', at: '2030-01-01T00:00:00Z' });
  }
};
const QUEUE = [
  { text: 'Use the kept one', at: '2030-01-01T00:00:01Z', state: 'unsent', files: ['/uploads/1700-keep.png', '/uploads/1701-avail.png', '/uploads/1702-gone.png', '/uploads/1703-a b.png'] },
];

test('read-only queued attachments: a file checked during cleanup is readable while Archive is pending and told apart from a kept one', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const made = await seed(); await ctx.patch(made.id, SENT_CARDS);
  const hub = await archiveFixture(page, made.id, { fields: { archived: true, archived_at: REPLY_AT, archive_status: RECEIPT_STATUS(1),
    kept_files: ['1700-keep.png', '1700-keep.txt'], archive_available_files: ['1701-avail.png', '1701-avail.txt', '1703-a b.png', '../1704-evil.png'], archived_queue: QUEUE } });
  await open(page, made.id);
  const chat = page.locator('#chat .sent-attachments');
  await slow(chat.locator('a.sent-image[href$="/files/1700-keep.png"]')).toHaveAttribute('data-file-state', 'kept');
  const avail = chat.locator('a.sent-image[href$="/files/1701-avail.png"]');
  await slow(avail).toHaveAttribute('data-file-state', 'available'); await slow(avail).toHaveAttribute('title', /cleanup is still checking/);
  await slow(chat.locator('a[href*="1702-gone"], a[href*="1703-a"]')).toHaveCount(0);
  await slow(chat.locator('.sent-file[data-file-state="removed"]')).toHaveCount(2);
  await slow(page.locator('#chat .archived-queue button')).toHaveCount(0);
  // The Files column tells the same three apart.
  const rows = page.locator('#files .sent-row');
  await slow(rows.filter({ hasText: 'Kept doc' }).locator('a.file-dl')).toHaveCount(1);
  await slow(rows.filter({ hasText: 'Kept doc' })).not.toContainText('cleanup is still checking');
  await slow(rows.filter({ hasText: 'Available doc' }).locator('a.file-dl')).toHaveCount(1);
  await slow(rows.filter({ hasText: 'Available doc' })).toContainText('Available now; cleanup is still checking it');
  await slow(rows.filter({ hasText: 'Gone doc' }).locator('a.file-dl')).toHaveCount(0);
  await slow(rows.filter({ hasText: 'Gone doc' })).toContainText('Removed when the thread was archived');
  // Once cleanup keeps the file it reads as kept, with no note.
  hub.fields.kept_files = ['1700-keep.png', '1700-keep.txt', '1701-avail.png', '1701-avail.txt'];
  hub.fields.archive_status = { phase: 'complete', revision: 2, last_confirmed: '2030-01-01T00:02:00Z', pending: [], attention: [] };
  await slow(avail).toHaveAttribute('data-file-state', 'kept', { timeout: 20000 });
  await slow(rows.filter({ hasText: 'Available doc' })).not.toContainText('cleanup is still checking');
  await slow(rows.filter({ hasText: 'Available doc' }).locator('a.file-dl')).toHaveCount(1);
});

for (const [name, fields, label] of [
  ['names the retained checkout the hub verified', { archive_retained_worktree: '/work/kept-tree' }, /retained checkout/],
  ['keeps the branch label when the hub says no checkout is retained', { archive_retained_worktree: null }, /Artifact kept on branch wc\/gone/],
  ['keeps the branch label for a hub that does not say', {}, /Artifact kept on branch wc\/gone/],
]) test(`an artifact on an archived thread ${name}`, async ({ page }) => {
  const made = await seed();
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'How it flows' });
  await ctx.patch(made.id, (t) => { t.branch = 'wc/gone'; t.slug = 'dark'; });
  await archiveFixture(page, made.id, { fields: { archived: true, archived_at: REPLY_AT, archive_status: RECEIPT_STATUS(1), ...fields } });
  await open(page, made.id);
  const note = page.locator('.card-diagram .diagram-note');
  await slow(note).toContainText(label);
  if (fields.archive_retained_worktree) {
    await slow(note.locator('code')).toHaveText('/work/kept-tree'); await slow(note).not.toContainText('Artifact kept on branch');
  } else await slow(note).not.toContainText('retained checkout');
});

// ---- the starting branch ---------------------------------------------------------------------

// The machine's refusal of a start whose base it cannot use (machine/service.js).
const refuses = (branch, code = 'base_missing', message = `${branch} no longer exists on GitHub. Pick another branch or create it again.`) =>
  (input) => input.base_branch === branch && { status: 422, body: { error: message, code, branch } };
const baseCard = (page) => page.locator('#base-problem');
const startFrom = (page) => baseCard(page).getByRole('button', { name: /^Start from/ });
const go = (page) => baseCard(page).locator('.base-go');
const startBodies = () => ctx.machine.calls.filter((call) => call.method === 'POST' && call.path === '/v1/sessions').map((call) => call.body);
async function pick(page, trigger, name) {
  await trigger.click();
  await page.getByRole('combobox', { name: 'Find a branch' }).fill(name);
  await page.getByRole('listbox', { name: 'Branches' }).getByRole('option').filter({ hasText: name }).click();
}
async function makeThread(body) {
  ctx.machine.branchAnswer = () => ({ status: 200, body: { default: 'main', branches: ['main', 'dev', 'release'] } });
  await api(ctx, '/settings/balancing', { method: 'PUT', body: { lead_order: ['claude'] } });
  const made = await api(ctx, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'first words', ...body } });
  expect(made.status).toBe(201);
  return made.body;
}
async function failedStart(page) {
  ctx.machine.startFailure = refuses('gone');
  const made = await makeThread({ base_choice: { primary: 'gone' } });
  await open(page, made.id);
  await expect(baseCard(page)).toBeVisible();
  return made;
}

test('a start on a missing branch shows the message and picker; another branch starts the same thread', async ({ page }) => {
  ctx.machine.repositoryDefault = 'main';
  const made = await failedStart(page);
  await expect(baseCard(page).locator('.base-message')).toHaveText('gone no longer exists on GitHub. Pick another branch or create it again.');
  await expect(startFrom(page)).toHaveText('gone \u2014 no longer on GitHub');
  await expect(baseCard(page).locator('.base-hint')).toBeHidden();
  await expect(page.locator('#dead')).toBeHidden();
  // Messages can still be written: the hub holds them.
  await page.locator('#msg').fill('second words');
  const held = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/threads/${made.id}/messages`));
  await page.locator('#send').click();
  expect((await held).status()).toBe(202);
  await pick(page, startFrom(page), 'dev');
  await go(page).click();
  await expect(baseCard(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`id=${made.id}`));
  await expect(page.locator('#head .meta')).toContainText('on dev');
  expect(startBodies().at(-1).base_branch).toBe('dev');
});

test('opening a saved idea on a deleted branch offers the picker and then starts', async ({ page }) => {
  ctx.machine.startFailure = refuses('gone');
  const made = await makeThread({ stub: true, base_choice: { primary: 'gone' } });
  await open(page, made.id);
  await page.locator('#stub-open').getByRole('button', { name: 'Open and start' }).click();
  await expect(baseCard(page).locator('.base-message')).toContainText('gone no longer exists on GitHub.');
  await expect(page.locator('#stub-open')).toBeHidden();
  await expect(page.locator('#error')).toBeHidden();
  await pick(page, startFrom(page), 'dev');
  await go(page).click();
  await expect(baseCard(page)).toBeHidden();
  expect(startBodies().at(-1).base_branch).toBe('dev');
});

test('a retry that fails shows the new message and keeps the pick; an unreachable GitHub retries the same branch', async ({ page }) => {
  await failedStart(page);
  ctx.machine.startFailure = refuses('dev');
  await pick(page, startFrom(page), 'dev');
  await go(page).click();
  await expect(baseCard(page).locator('.base-message')).toContainText('dev no longer exists on GitHub.');
  await expect(startFrom(page)).toHaveText('dev');
  // A failure that is not about the branch is said on the card too.
  ctx.machine.startFailure = () => ({ status: 422, body: { error: 'the machine refused' } });
  await go(page).click();
  await expect(baseCard(page).locator('.card-error')).toHaveText('the machine refused');
  await expect(startFrom(page)).toHaveText('dev');
  ctx.machine.startFailure = refuses('dev', 'unreachable', "Couldn't reach GitHub.");
  await go(page).click();
  await expect(baseCard(page).locator('.base-message')).toHaveText("Couldn't reach GitHub.");
  await expect(go(page)).toHaveText('Try again');
  await expect(baseCard(page).locator('.base-hint')).toBeVisible();
  ctx.machine.startFailure = null;
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/base'));
  await go(page).click();
  expect((await request).postDataJSON()).toEqual({ base_choice: {} });
  await expect(baseCard(page)).toBeHidden();
  expect(startBodies().at(-1).base_branch).toBe('dev');
});

test('several repositories have a picker each and send only the changed pick', async ({ page }) => {
  const made = await seed();
  await ctx.patch(made.id, (t) => {
    t.multi_repo = { id: 'g', name: 'Pair', primary: 'web', repos: [
      { alias: 'web', path: '/tmp/web', base_branch: 'dev', default_branch: 'dev' },
      { alias: 'api', path: '/tmp/api', base_branch: 'gone', default_branch: 'gone' }] };
    t.base_problem = { code: 'base_missing', message: 'api: gone no longer exists on GitHub. Pick another branch or create it again.', branch: 'gone', alias: 'api' };
    Object.assign(t.sessions[0], { status: 'failed', live: false });
  });
  await page.route('**/api/branches?*', (route) => route.fulfill({ json: { default: 'main', branches: ['main', 'dev', 'release'], setting: null } }));
  await open(page, made.id);
  const web = baseCard(page).getByRole('button', { name: /^Start from web/ });
  const other = baseCard(page).getByRole('button', { name: /^Start from api/ });
  await expect(web).toHaveText('dev');
  await expect(other).toContainText('gone');
  await expect(baseCard(page).locator('.branch-row.in-trouble')).toContainText('Start from api');
  await pick(page, other, 'release');
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/base'));
  await go(page).click();
  expect((await request).postDataJSON()).toEqual({ base_choice: { api: 'release' } });
});

test('a redraw, also while the retry is out, keeps the open picker and the pick', async ({ page }) => {
  const made = await failedStart(page);
  let retrying = false, release;
  const gate = new Promise((resolve) => { release = resolve; });
  // While the hub retries, its thread carries no failure.
  await page.route((url) => isChatPoll(url, made.id), async (route) => { const { response, json } = await fetchUnconditionalChat(route); if (retrying) delete json.thread.base_problem; await fulfillChatJson(route, response, json); });
  await page.route('**/api/threads/*/base', async (route) => { retrying = true; await gate; retrying = false; await route.continue(); });
  await startFrom(page).click();
  const search = page.getByRole('combobox', { name: 'Find a branch' });
  await expect(search).toBeFocused();
  await redraw(ctx, made.id, 'Redrawn once');
  await expect(page.locator('#head h1')).toHaveText('Redrawn once', { timeout: 10000 });
  await expect(search).toBeFocused();
  await search.fill('dev');
  await page.getByRole('option').filter({ hasText: 'dev' }).click();
  ctx.machine.startFailure = refuses('dev');
  await go(page).click();
  await redraw(ctx, made.id, 'Redrawn during the retry');
  await expect(page.locator('#head h1')).toHaveText('Redrawn during the retry', { timeout: 10000 });
  await expect(baseCard(page)).toBeVisible();
  await expect(go(page)).toBeDisabled();
  await expect(startFrom(page)).toHaveText('dev');
  release();
  await expect(baseCard(page).locator('.base-message')).toContainText('dev no longer exists on GitHub.');
  await expect(startFrom(page)).toHaveText('dev');
});

test('the header names the branch only where it differs from the repository default', async ({ page }) => {
  ctx.machine.repositoryDefault = 'main';
  const meta = page.locator('#head .meta');
  const differs = await makeThread({ base_choice: { primary: 'dev' } });
  await open(page, differs.id);
  await expect(meta).toContainText('on dev');
  // A phone cuts the end of the line off, so the branch comes before the name there.
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(meta).toHaveText(/^on dev \u00b7 project/);
  // Either value absent: nothing.
  await ctx.patch(differs.id, (t) => { delete t.repository_default; });
  await expect(meta).not.toContainText('on dev', { timeout: 10000 });
  const same = await makeThread({ base_choice: { primary: 'main' } });
  await open(page, same.id);
  await expect(meta).toContainText('project');
  await expect(meta).not.toContainText('on main');
});

test('the header names each repository whose branch differs', async ({ page }) => {
  const made = await seed();
  const repo = (alias, base) => ({ alias, path: '/tmp/' + alias, default_branch: base, repository_default: 'main' });
  await overrideThread(page, made.id, { multi_repo: { name: 'Trio', primary: 'web', repos: [repo('web', 'dev'), repo('api', 'main'), repo('docs', 'release')] } });
  await open(page, made.id);
  await expect(page.locator('#head .meta')).toContainText('web on dev \u00b7 docs on release');
  await expect(page.locator('#head .meta')).not.toContainText('api on');
});

test('the pinned next-round card names its base, and says nothing without one', async ({ page }) => {
  const made = await seed();
  const next = { card: 'next-1', title: 'Search filters', work: 'plan', summary: 'Filters' };
  await ctx.patch(made.id, (t) => {
    t.cards.push({ id: 'next-1', kind: 'next_round', title: next.title, work: next.work, summary: next.summary, at: '2030-01-02T00:00:00.000Z', created_at: '2030-01-02T00:00:00.000Z', session: null, answered: false, system: true });
    t.pinned = { ...t.pinned, next_round: t.cards.at(-1) };
    t.next_round = { ...next, base: ['dev'], waiting: 'a helper is still working' };
  });
  await open(page, made.id);
  const pin = page.locator('#pinned .card-next_round');
  await expect(pin).toContainText('Starts from dev');
  await ctx.patch(made.id, (t) => { delete t.next_round.base; });
  await expect(pin).not.toContainText('Starts from', { timeout: 10000 });
  await expect(pin).toContainText('Search filters');
});
