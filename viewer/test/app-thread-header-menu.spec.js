'use strict';
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');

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
  test(`compact header at ${size.width}px`, async ({ page }) => {
    await page.setViewportSize(size);
    const made = await seed({ title: 'A very long thread title that must remain on one line even on a narrow phone screen' });
    await open(page, made.id);
    await expect(menu(page).locator('#files-toggle')).toBeHidden();
    const boxes = await Promise.all(['#head .back', '#head h1', '#head-menu-toggle'].map(s => page.locator(s).boundingBox()));
    const center = b => b.y + b.height / 2;
    expect(Math.max(...boxes.map(center)) - Math.min(...boxes.map(center))).toBeLessThan(30);
    for (const b of boxes.slice(2)) { expect(b.width).toBeGreaterThanOrEqual(44); expect(b.height).toBeGreaterThanOrEqual(44); }
    expect(await page.locator('#head').evaluate(e => e.offsetHeight)).toBeLessThanOrEqual(90);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}

for (const { width, height, minTitle } of [{ width: 320, height: 568, minTitle: 100 }, { width: 390, height: 844, minTitle: 105 }]) {
  test(`${width}px header fits a live lead and PR link`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const made = await seed({ title: 'A very long thread title that must remain compact alongside the lead and pull request' });
    await ctx.patch(made.id, t => { t.sessions[0].live = true; t.lead_name = 'Nova'; });
    await overrideThread(page, made.id, { pr_url: 'https://github.com/org/repo/pull/42' });
    await open(page, made.id);
    const lead = page.locator('#head a.lead-chip');
    const pr = page.locator('#head a[href="https://github.com/org/repo/pull/42"]');
    const block = page.locator('#head .title-block');
    await expect(lead).toBeVisible(); await expect(pr).toBeVisible();
    expect(await lead.evaluate(e => !!e.closest('.title-block'))).toBe(true);
    const [titleBox, prBox, blockBox] = await Promise.all([page.locator('#head h1').boundingBox(), pr.boundingBox(), block.boundingBox()]);
    expect(titleBox.width).toBeGreaterThanOrEqual(minTitle);
    expect(prBox.width).toBeGreaterThanOrEqual(60);
    expect(prBox.x).toBeGreaterThanOrEqual(blockBox.x - 1); expect(prBox.x + prBox.width).toBeLessThanOrEqual(blockBox.x + blockBox.width + 1);
    expect(prBox.y).toBeGreaterThanOrEqual(blockBox.y - 1); expect(prBox.y + prBox.height).toBeLessThanOrEqual(blockBox.y + blockBox.height + 1);
    if (width === 390) expect(Math.abs(prBox.y - titleBox.y)).toBeLessThan(10);
    expect(await page.locator('#head').evaluate(e => e.offsetHeight)).toBeLessThanOrEqual(90);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test('header and pinned offsets stay stable across both overlays', async ({ page }) => {
  const made = await seed(); await open(page, made.id);
  const measure = () => page.evaluate(() => [document.querySelector('#head').offsetHeight, getComputedStyle(document.documentElement).getPropertyValue('--head-h'), getComputedStyle(document.querySelector('#pinned')).top]);
  const initial = await measure();
  await openMenu(page); expect(await measure()).toEqual(initial);
  await toggle(page).click(); expect(await measure()).toEqual(initial);
  await openMenu(page);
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

test('rejected archive closes the phone menu and reveals the error', async ({ page }) => {
  const made = await seed();
  await page.route(`**/api/threads/${made.id}/archive`, route => route.request().method() === 'POST' ? route.fulfill({ status: 409, json: { error: 'Archive rejected by test' } }) : route.continue());
  await open(page, made.id); await openMenu(page);
  await menu(page).getByRole('button', { name: 'Archive', exact: true }).click();
  await menu(page).getByRole('button', { name: 'Confirm archive' }).click();
  await expect(menu(page)).toBeHidden(); await expect(menu(page)).not.toHaveClass(/menu-open/);
  const error = page.locator('#error'); await expect(error).toBeVisible(); await expect(error).toContainText('Archive failed');
  const errorBox = await error.boundingBox(); const menuBox = await menu(page).boundingBox();
  expect(!menuBox || errorBox.x + errorBox.width <= menuBox.x || menuBox.x + menuBox.width <= errorBox.x || errorBox.y + errorBox.height <= menuBox.y || menuBox.y + menuBox.height <= errorBox.y).toBe(true);
});

test('archive failure scrolls the error below the header', async ({ page }) => {
  const made = await seed();
  await ctx.timedTranscript(made.id, Array.from({ length: 80 }, (_, i) => ['human', `Long message ${i}`, new Date(Date.UTC(2030, 0, 1, 0, i)).toISOString()]));
  await page.route(`**/api/threads/${made.id}/archive`, route => route.request().method() === 'POST' ? route.fulfill({ status: 409, json: { error: 'Rejected' } }) : route.continue());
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

test('export failure scrolls the error below the header', async ({ page }) => {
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

test('landscape verification failure stays visible inside the menu', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  const made = await seed();
  await page.route(`**/api/threads/${made.id}/verification`, route => route.request().method() === 'PUT' ? route.fulfill({ status: 422, json: { detail: 'Refused at landscape' } }) : route.continue());
  await open(page, made.id); await openMenu(page); await page.locator('#verification').selectOption('quick');
  const error = menu(page).locator('.verify-error[role="alert"]'); await expect(error).toBeVisible();
  const err = await error.boundingBox(); const box = await menu(page).boundingBox();
  expect(err.y).toBeGreaterThanOrEqual(box.y); expect(err.y + err.height).toBeLessThanOrEqual(box.y + box.height);
});

test('landscape menu keeps its scroll and focused confirmation across redraw', async ({ page }) => {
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
  await page.setViewportSize({ width: 1280, height: 800 }); await expect(select.locator('option:checked')).toHaveText('Verification: Quick');
});

test('failed verification save reopens the phone menu', async ({ page }) => {
  const made = await seed(); let release; const gate = new Promise(r => { release = r; });
  await page.route(`**/api/threads/${made.id}/verification`, async r => { await gate; await r.fulfill({ status: 422, json: { detail: 'No change' } }); });
  try { await open(page, made.id); await openMenu(page); await page.locator('#verification').selectOption('skip'); await toggle(page).click(); release(); await expect(menu(page)).toBeVisible(); await expect(menu(page).locator('.verify-error[role="alert"]')).toBeVisible(); } finally { release(); }
});

test('Files sheet traps focus, locks scroll, survives redraw and restores focus on every close path', async ({ page }) => {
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
    await expect(sheet).toBeHidden(); await expect(toggle(page)).toBeFocused(); expect(await page.evaluate(() => window.scrollY)).toBe(beforeOpenY);
  }
});

test('overlays are exclusive and an open aside blocks Files', async ({ page }) => {
  const made = await seed(); await open(page, made.id); await openMenu(page); await page.locator('#files-toggle').click(); await expect(menu(page)).toBeHidden(); await expect(page.locator('#files-sheet')).toBeVisible();
  await page.locator('#files-close').click(); await openMenu(page); await expect(page.locator('#files-sheet')).toBeHidden();
  await page.evaluate(() => { document.querySelector('#aside-panel').hidden = false; document.querySelector('#files-toggle').click(); }); await expect(page.locator('#files-sheet')).toBeHidden();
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
  await openMenu(page);
  if (overlay === 'files') await page.locator('#files-toggle').click();
  await page.setViewportSize({ width: 1280, height: 800 }); await expect(page.locator('#files-sheet')).toBeHidden(); await expect(toggle(page)).toBeHidden();
  await expect(menu(page).getByText('stub', { exact: true })).toBeVisible(); await expect(menu(page).locator('a[href="https://github.com/example/repo/pull/12"]')).toBeVisible(); await expect(menu(page)).not.toHaveClass(/menu-open/);
});

test('phone sticky pinned block leaves no seam under the header when scrolled', async ({ page }) => {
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
  const picker = page.locator('#thread-group'); await expect(picker).toHaveValue('auto');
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

test('grouped header screenshots', async ({ page }) => {
  const made = await seed(); await overrideThread(page, made.id, { board: { group: 'board', group_explicit: true, groups: [{ id: 'board', name: 'Board & Groups' }] } });
  for (const size of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`); await expect(page.locator('#thread-group')).toHaveValue('board');
    await page.screenshot({ path: `/tmp/t5-thread-${size.width}.png` });
  }
});

test('verification and export completion preserve group focus and close phone menu', async ({ page }) => {
  const made = await seed(); let releaseVerify, releaseExport;
  const verifyGate = new Promise(resolve => { releaseVerify = resolve; });
  const exportGate = new Promise(resolve => { releaseExport = resolve; });
  await overrideThread(page, made.id, { export: { ok: true }, board: { group: 'one', group_explicit: true, groups: [{ id: 'one', name: 'One' }] } });
  await page.route(`**/api/threads/${made.id}/verification`, async route => { await verifyGate; await route.fulfill({ json: { verification: 'quick', effective_verification: 'quick', project_verification: 'full', verification_locked: false } }); });
  await page.route(`**/api/threads/${made.id}/export`, async route => { await exportGate; await route.fulfill({ status: 200, body: '{}' }); });
  try {
    await open(page, made.id); await openMenu(page); await page.locator('#verification').selectOption('quick'); await toggle(page).click();
    await page.locator('#thread-group').focus(); releaseVerify(); await expect(page.locator('#thread-group')).toBeFocused();
    await page.waitForTimeout(200); await expect(page.locator('#thread-group')).toBeFocused();
    await openMenu(page); await menu(page).getByRole('button', { name: 'Export', exact: true }).click();
    await menu(page).getByRole('button', { name: 'Confirm', exact: true }).click();
    await page.locator('#thread-group').focus(); releaseExport();
    await expect(page.locator('#thread-group')).toBeFocused(); await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false'); await expect(menu(page)).not.toHaveClass(/menu-open/);
  } finally { releaseVerify(); releaseExport(); }
});
