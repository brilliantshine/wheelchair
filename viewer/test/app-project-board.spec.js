'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world.js');
let ctx, thread;
test.beforeAll(async () => { ctx = await startWorld(); thread = await ctx.make({ project: '/tmp/board', title: 'Board thread' }); });
test.afterAll(async () => { await ctx.close(); });
async function open(page) { await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=%2Ftmp%2Fboard&tab=board`); await expect(page.locator('.board-card')).toContainText('Board thread'); }
test('board navigation and real group and placement persistence', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('tab')).toHaveText(['Work', 'Board', 'Settings']);
  await expect(page.locator('.board-lane')).toHaveCount(4);
  await page.getByRole('button', { name: '+ New group' }).click();
  await page.getByLabel('New group name').fill('Draft');
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(page.getByLabel('New group name')).toHaveValue('Draft');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByLabel('New group name')).toHaveCount(0);
  await page.getByRole('button', { name: '+ New group' }).click();
  await page.getByLabel('New group name').fill('Design');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Design (0)' })).toBeVisible();
  await page.getByLabel('Set group for Board thread').selectOption({ label: 'Design' });
  await expect(page.getByRole('button', { name: 'Design (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Ungrouped (0)' }).click();
  await expect(page.locator('.board-card')).toHaveCount(0);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByLabel('Move Board thread to lane').selectOption({ label: 'Someday' });
  await expect(page.locator('.board-lane').last()).toContainText('Board thread');
  const saved = JSON.parse(await require('node:fs/promises').readFile(require('node:path').join(ctx.state, 'boards.json'), 'utf8'));
  expect(Object.values(saved.projects).some(p => p.items[thread.id]?.lane === 'someday' && p.items[thread.id]?.group)).toBe(true);
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Board' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('.board-lane').last()).toContainText('Board thread');
  await page.getByLabel('Set group for Board thread').selectOption({ label: 'Ungrouped' });
  await expect(page.getByRole('button', { name: 'Ungrouped (1)' })).toBeVisible();
  await page.getByLabel('Set group for Board thread').selectOption({ label: 'Design' });
  await expect(page.getByRole('button', { name: 'Design (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'By topic' }).click();
  await expect(page.locator('.board-lanes.by-topic')).toContainText('Someday');
  await expect(page.getByRole('button', { name: 'Someday (1)' })).toBeVisible();
  await page.getByRole('button', { name: 'Active (0)' }).click();
  await expect(page.locator('.board-card')).toHaveCount(0);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await page.getByRole('button', { name: 'Manage groups' }).click();
  await page.getByLabel('Rename Design').fill('Renamed');
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(page.getByLabel('Rename Design')).toHaveValue('Renamed');
  await expect(page.getByLabel('Rename Design')).toBeFocused();
  await page.locator('.board-rename').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByLabel('Rename Renamed')).toBeVisible();
  await page.getByRole('button', { name: 'By priority' }).click();
  await page.getByRole('button', { name: 'Renamed (1)' }).click();
  await page.locator('.board-rename').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Rename Renamed')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('phone lanes collapse and preserve state on refresh', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await open(page);
  await expect(page.getByRole('button', { name: 'Active', exact: true })).toHaveAttribute('aria-expanded', 'true');
  for (const name of ['Up next', 'Backlog', 'Someday']) await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-expanded', 'false');
  const someday = page.getByRole('button', { name: 'Someday', exact: true });
  const chevron = someday.locator('.project-chevron');
  await expect(chevron).toHaveCSS('transform', 'matrix(0, -1, 1, 0, 0, 0)');
  await someday.focus();
  await someday.press('Enter');
  await expect(someday).toBeFocused();
  await expect(chevron).toHaveCSS('transform', 'none');
  await someday.press('Enter');
  await expect(chevron).toHaveCSS('transform', 'matrix(0, -1, 1, 0, 0, 0)');
  await someday.press('Enter');
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(someday).toHaveAttribute('aria-expanded', 'true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('empty project and project selection', async ({ page }) => {
  await signIn(page, ctx);
  await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=%2Ftmp%2Fempty&tab=board`);
  await expect(page.getByText('No threads in this project yet.')).toBeVisible();
  await expect(page.getByText('No threads', { exact: true })).toHaveCount(4);
  await page.locator('#side-projects button').filter({ hasText: 'board' }).click();
  await expect(page.getByRole('tab', { name: 'Work' })).toHaveAttribute('aria-selected', 'true');
  await page.locator('#side-projects button').filter({ hasText: 'All projects' }).click();
  await expect(page.getByRole('tab', { name: 'Board' })).toBeHidden();
});
test('stub footer opens the thread page without starting it', async ({ page }) => {
  const normal = await ctx.make({ project: '/tmp/stubs', title: 'Normal stub' });
  const member = await ctx.make({ project: '/tmp/stubs', title: 'Package stub' });
  const uploading = await ctx.make({ project: '/tmp/stubs', title: 'Uploading stub' });
  for (const item of [normal, member, uploading]) await ctx.patch(item.id, t => { t.stub = true; t.sessions = []; });
  await ctx.patch(member.id, t => { t.package_of = 'parent'; });
  await ctx.patch(uploading.id, t => { t.saving_files = true; });
  await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=%2Ftmp%2Fstubs&tab=board`);
  for (const title of ['Normal stub', 'Package stub', 'Uploading stub']) {
    const card = page.locator('.board-card').filter({ hasText: title });
    await expect(card.getByRole('link', { name: 'Open →' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Start →' })).toHaveCount(0);
  }
  await page.getByRole('button', { name: '+ New group' }).click(); await page.getByLabel('New group name').fill('Ideas'); await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Ideas (0)' })).toBeVisible();
  await page.getByLabel('Set group for Normal stub').selectOption({ label: 'Ideas' });
  await expect(page.getByRole('button', { name: 'Ideas (1)' })).toBeVisible();
  await page.getByLabel('Move Normal stub to lane').selectOption({ label: 'Someday' });
  await expect(page.locator('.board-lane').last()).toContainText('Normal stub');
  await page.locator('.board-card').filter({ hasText: 'Normal stub' }).getByRole('link', { name: 'Open →' }).click();
  await expect(page).toHaveURL(new RegExp('/app/thread\\?id=' + normal.id));
  await expect(page.getByRole('button', { name: 'Open and start' })).toBeVisible();
  const beforeStart = JSON.parse(await require('node:fs/promises').readFile(require('node:path').join(ctx.state, 'boards.json'), 'utf8'));
  expect(Object.values(beforeStart.projects).some(p => p.items[normal.id]?.lane === 'someday' && p.items[normal.id]?.group)).toBe(true);
  await page.getByRole('button', { name: 'Open and start' }).click();
  await expect(page.getByRole('button', { name: 'Open and start' })).toBeHidden();
  const afterStart = JSON.parse(await require('node:fs/promises').readFile(require('node:path').join(ctx.state, 'boards.json'), 'utf8'));
  expect(Object.values(afterStart.projects).some(p => p.items[normal.id]?.lane === 'active' && p.items[normal.id]?.group)).toBe(true);
});
test('multi-repo placement is persisted by the hub', async ({ page }) => {
  const fs = require('node:fs/promises'); const path = require('node:path');
  const settingsPath = path.join(ctx.state, 'settings.json');
  const settings = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
  settings.multi_repo_projects = [{ id: '12345678', machine: 'hub', name: 'Two repos', primary: 'one', repos: [{ alias: 'one', path: '/tmp/one' }, { alias: 'two', path: '/tmp/two' }] }];
  await fs.writeFile(settingsPath, JSON.stringify(settings));
  const item = await ctx.make({ project: '/tmp/board', title: 'Multi thread' });
  await ctx.patch(item.id, t => { t.project = 'multi:12345678'; });
  await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=multi%3A12345678&tab=board`);
  await expect(page.locator('.board-card')).toContainText('Multi thread');
  await page.getByRole('button', { name: '+ New group' }).click(); await page.getByLabel('New group name').fill('Multi group'); await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Multi group (0)' })).toBeVisible();
  await page.getByLabel('Move Multi thread to lane').selectOption({ label: 'Backlog' });
  await expect(page.locator('.board-lane').nth(2)).toContainText('Multi thread');
  await page.reload(); await expect(page.locator('.board-lane').nth(2)).toContainText('Multi thread');
  await expect(page.getByRole('button', { name: 'Multi group (0)' })).toBeVisible();
});
test('priority lanes show plain counts and status badges', async ({ page }) => {
  const waiting = await ctx.make({ project: '/tmp/status', title: 'Waiting thread' });
  await ctx.post(waiting.id, { kind: 'question', fits: 'Planning', question: 'Which?', options: [{ id: 'a', label: 'A', consequence: 'First' }, { id: 'b', label: 'B', consequence: 'Second' }], leaning: 'a', why: 'First is simpler.' });
  const stub = await ctx.make({ project: '/tmp/status', title: 'Later thread' });
  await ctx.patch(stub.id, t => { t.stub = true; t.sessions = []; });
  await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=%2Ftmp%2Fstatus&tab=board`);
  await expect(page.locator('.board-lane-head strong')).toHaveText(['Active', 'Up next', 'Backlog', 'Someday']);
  await expect(page.locator('.board-card').filter({ hasText: 'Waiting thread' }).locator('.board-pill.warn')).toHaveText('Needs you');
  await expect(page.locator('.board-card').filter({ hasText: 'Later thread' })).toContainText('Saved for later');
  await expect(page.locator('.board-count')).toHaveText(['1', '0', '1', '0']);
  expect(await page.locator('.board-foot select').evaluateAll(all => all.every(n => n.getBoundingClientRect().right <= n.closest('.board-card').getBoundingClientRect().right))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('phone filter strip contains its horizontal scrolling', async ({ page }) => {
  const { api } = require('./helpers/app.js');
  for (let i = 0; i < 7; i++) {
    const result = await api(ctx, '/boards/groups', { method: 'POST', body: { machine: 'hub', project: '/tmp/phone', name: `Long group ${i}` } });
    expect(result.status).toBe(201);
  }
  await page.setViewportSize({ width: 390, height: 844 }); await signIn(page, ctx);
  await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=%2Ftmp%2Fphone&tab=board`);
  const strip = page.locator('.board-filters'); await expect(strip.getByText('Long group 6 (0)')).toHaveCount(1);
  expect(await strip.evaluate(n => n.scrollWidth > n.clientWidth && getComputedStyle(n).overflowX === 'auto')).toBe(true);
  await strip.evaluate(n => { n.scrollLeft = n.scrollWidth; });
  expect(await strip.evaluate(n => n.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

// Each scenario gets its own board so browser projects and tests can run concurrently.
const { api } = require('./helpers/app.js');
function boardResponse(page, project) {
  return page.waitForResponse(res => {
    if (res.request().method() !== 'GET' || res.status() !== 200) return false;
    const url = new URL(res.url());
    return url.pathname.endsWith('/api/boards') && (!project || url.searchParams.get('project') === project);
  });
}
async function waitForBoardLoaded(page, loaded) {
  await loaded;
  await expect(page.locator('.board-card')).toHaveCount(2);
}
async function seeded(page, name, phone = false) {
  const project = '/tmp/qm-' + name;
  const first = await ctx.make({ project, title: 'Amber needle' });
  const second = await ctx.make({ project, title: 'Blue companion' });
  await ctx.patch(second.id, t => { t.stub = true; t.sessions = []; });
  const group = (await api(ctx, '/boards/groups', { method: 'POST', body: { machine: 'hub', project, name: 'Orchid team' } })).body.group;
  for (const [item, placement] of [[first, { lane: 'someday', group: group.id }], [second, { lane: 'active', group: null }]]) {
    expect((await api(ctx, '/boards/items/' + item.id, { method: 'PUT', body: { machine: 'hub', project, ...placement } })).status).toBe(200);
  }
  if (phone) await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, ctx);
  const loaded = boardResponse(page, project);
  await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(project)}&tab=board`);
  await waitForBoardLoaded(page, loaded);
  return { first, second, group };
}
const card = (page, id) => page.locator(`.board-card:not(.board-drag-ghost)[data-item-id="${id}"]`);
const column = (page, id) => page.locator(`.board-lane[data-col-id="${id}"]`);
async function dragStart(page, source, target) {
  await source.scrollIntoViewIfNeeded();
  let a;
  let b;
  await expect.poll(async () => {
    a = await source.boundingBox();
    b = await target.boundingBox();
    return a !== null && b !== null;
  }, { message: 'the drag source and target are visible after the board refresh' }).toBe(true);
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + 15, { steps: 5 });
}
async function hold(page, target) {
  await target.hover({ timeout: 5000 });
  // The page marks the pressed node (the card, or its lane while a card is picked) `holding` at pointerdown and clears it when its hold timer fires; release only after that.
  await page.evaluate(() => { window.__holdFired = new Promise(resolve => {
    let seen = false;
    const watch = new MutationObserver(() => {
      const on = !!document.querySelector('.holding');
      if (on) seen = true; else if (seen) { watch.disconnect(); resolve(true); }
    });
    watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['class'] });
  }); });
  await page.mouse.down(); await page.evaluate(() => window.__holdFired); await page.mouse.up();
}
async function loadedReload(page) {
  const loaded = boardResponse(page, new URL(page.url()).searchParams.get('project'));
  await page.reload();
  await waitForBoardLoaded(page, loaded);
}
async function gateBoardRefresh(page) {
  let release; let arrived;
  const requested = new Promise(resolve => { arrived = resolve; });
  await page.route('**/api/boards?*', async route => { arrived(); await new Promise(resolve => { release = resolve; }); await route.continue(); }, { times: 1 });
  return async () => {
    await requested;
    const previous = await page.locator('.board-card').first().elementHandle();
    release();
    await page.waitForFunction(node => !node.isConnected, previous);
  };
}

test('search matches all displayed fields, counts, filters and clear', async ({ page }) => {
  const { first, second } = await seeded(page, 'search');
  const search = page.getByLabel('Search threads');
  await search.pressSequentially('nEeDlE'); await expect(card(page, first.id)).toHaveCount(1); await expect(card(page, second.id)).toHaveCount(0);
  await expect(page.locator('.board-count')).toHaveText(['0', '0', '0', '1']);
  await expect(page.getByText('No matching threads')).toHaveCount(3);
  await expect(page.getByRole('button', { name: 'Orchid team (1)' })).toBeVisible();
  for (const [query, id] of [['rChId', first.id], ['groupED', second.id], ['MeDaY', first.id], ['saved FOR later', second.id]]) {
    await search.fill(query); await expect(page.locator('.board-card')).toHaveCount(1); await expect(card(page, id)).toHaveCount(1);
  }
  await search.fill(''); await expect(page.getByText('No threads', { exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Orchid team (1)' }).click(); await search.fill('blue'); await expect(page.locator('.board-card')).toHaveCount(0);
  await search.fill('someday'); await expect(card(page, first.id)).toHaveCount(1);
  await page.getByRole('button', { name: 'All', exact: true }).click(); await page.getByLabel('Clear search').click();
  await expect(search).toHaveValue(''); await expect(search).toBeFocused(); await expect(page.locator('.board-card')).toHaveCount(2);
});

test('search matches every lane and status label', async ({ page }) => {
  const { first } = await seeded(page, 'search-labels'); const search = page.getByLabel('Search threads');
  const stage = await card(page, first.id).locator('.board-pill').first().textContent();
  await search.fill(stage); await expect(card(page, first.id)).toHaveCount(1); await search.fill('');
  for (const [lane, label] of [['active', 'AcTiVe'], ['up_next', 'Up NeXt'], ['backlog', 'BaCkLoG'], ['someday', 'SoMeDaY']]) {
    await page.getByLabel('Move Amber needle to lane').selectOption(lane);
    await expect(card(page, first.id)).toHaveAttribute('data-col-id', lane);
    await search.fill(label); await expect(card(page, first.id)).toHaveCount(1); await search.fill('');
  }
  await ctx.post(first.id, { kind: 'question', fits: 'Planning', question: 'Which?', options: [{ id: 'a', label: 'A', consequence: 'First' }, { id: 'b', label: 'B', consequence: 'Second' }], leaning: 'a', why: 'First is simpler.' });
  await page.evaluate(() => window.WCProjectBoard.refresh()); await expect(card(page, first.id).locator('.board-pill').first()).toHaveText('Needs you');
  await search.fill('nEeDs YoU'); await expect(card(page, first.id)).toHaveCount(1);
});

test('poll preserves search selection and search preserves dirty forms', async ({ page }) => {
  await seeded(page, 'forms'); const search = page.getByLabel('Search threads');
  await page.getByRole('button', { name: '+ New group' }).click(); await page.getByLabel('New group name').fill('Draft');
  await search.fill('needle'); await search.evaluate(n => n.setSelectionRange(1, 4));
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(search).toBeFocused(); await expect(search).toHaveValue('needle');
  expect(await search.evaluate(n => [n.selectionStart, n.selectionEnd])).toEqual([1, 4]);
  await expect(page.getByLabel('New group name')).toHaveValue('Draft'); await page.getByLabel('Clear search').click();
  await expect(page.getByLabel('New group name')).toHaveValue('Draft'); await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Manage groups' }).click(); await page.getByLabel('Rename Orchid team').fill('Renamed');
  await search.fill('amber'); await page.getByLabel('Clear search').click(); await expect(page.getByLabel('Rename Orchid team')).toHaveValue('Renamed');
  await page.locator('.board-rename').getByRole('button', { name: 'Save' }).click(); await expect(page.getByLabel('Rename Renamed')).toBeVisible();
});

test('quick manage resets filters and switches compact cards and hints', async ({ page }) => {
  const { first } = await seeded(page, 'toggle');
  await page.getByRole('button', { name: 'Ungrouped (1)' }).click(); await page.getByRole('button', { name: 'Manage groups' }).click();
  await page.getByRole('button', { name: 'Quick manage' }).click();
  await expect(page.locator('.board-manage-panel, .board-filters, .board-foot')).toHaveCount(0);
  await expect(page.locator('.quick-manage')).toHaveCount(1); await expect(page.locator('.board-qm-hint')).toHaveText('Drag a thread to another lane to move it.');
  await expect(page.locator('.board-card')).toHaveCount(2); await expect(card(page, first.id).locator('.board-pill')).toHaveCount(1);
  await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'someday');
  await page.getByRole('button', { name: 'By topic' }).click(); await expect(page.locator('.board-qm-hint')).toHaveText('Drag a thread to another group to move it.');
  await page.getByRole('button', { name: 'Quick manage' }).click(); await expect(page.locator('.board-filters')).toBeVisible();
  await expect(page.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true'); await expect(page.locator('.board-foot')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test.describe('quick manage gestures', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('desktop drag persists both placement dimensions and cancels safely', async ({ page }) => {
    const { first, group } = await seeded(page, 'desktop'); let puts = 0;
    await page.route('**/api/boards/items/*', async route => { if (route.request().method() === 'PUT') puts++; await route.continue(); });
    await page.getByRole('button', { name: 'By topic' }).click(); await page.getByRole('button', { name: 'Quick manage' }).click();
    await dragStart(page, card(page, first.id), column(page, 'none'));
    await expect(card(page, first.id)).toHaveClass(/dragging/); await expect(page.locator('.board-drag-ghost')).toBeVisible();
    await expect(column(page, 'none')).toHaveClass(/drop-target/); await expect(page.locator('.board-drop-cue')).toHaveText('Drop here to move to Ungrouped');
    await page.evaluate(() => window.WCProjectBoard.refresh()); await expect(page.locator('.board-drag-ghost')).toBeVisible(); await page.mouse.up();
    await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'none'); await expect.poll(() => puts).toBe(1);
    await loadedReload(page); await page.getByRole('button', { name: 'By topic' }).click(); await page.getByRole('button', { name: 'Quick manage' }).click();
    await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'none'); const finishRefresh = await gateBoardRefresh(page); await dragStart(page, card(page, first.id), column(page, group.id)); await page.mouse.up();
    await expect(card(page, first.id)).toHaveAttribute('data-col-id', group.id); await expect.poll(() => puts).toBe(2); await finishRefresh();
    await page.getByRole('button', { name: 'By priority' }).click(); await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'someday');
    await dragStart(page, card(page, first.id), column(page, 'backlog')); await page.mouse.up(); await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'backlog'); await expect.poll(() => puts).toBe(3);
    await loadedReload(page); await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'backlog');
    await page.getByRole('button', { name: 'By topic' }).click(); await expect(card(page, first.id)).toHaveAttribute('data-col-id', group.id);
    await page.getByRole('button', { name: 'Quick manage' }).click(); await dragStart(page, card(page, first.id), column(page, group.id)); await page.mouse.up();
    await expect(page.locator('.board-drag-ghost')).toHaveCount(0);
    await dragStart(page, card(page, first.id), column(page, 'none')); await page.keyboard.press('Escape'); await page.mouse.up(); await expect(page.locator('.board-drag-ghost')).toHaveCount(0); expect(puts).toBe(3);
  });
  test('pending move locks normal controls and failed move rolls back', async ({ page }) => {
    const { first } = await seeded(page, 'failure'); let release; let fail = false;
    await page.route('**/api/boards/items/*', async route => {
      if (route.request().method() !== 'PUT') return route.continue();
      if (fail) { fail = false; return route.fulfill({ status: 500, body: 'failure' }); }
      if (!release) await new Promise(resolve => { release = resolve; });
      await route.continue();
    });
    await page.getByRole('button', { name: 'Quick manage' }).click(); await dragStart(page, card(page, first.id), column(page, 'backlog')); await page.mouse.up();
    await expect(card(page, first.id)).toHaveClass(/saving/); await page.getByRole('button', { name: 'Quick manage' }).click();
    await expect(card(page, first.id).locator('select')).toHaveCount(2); await expect(card(page, first.id).locator('select').first()).toBeDisabled(); await expect(card(page, first.id).locator('select').last()).toBeDisabled();
    const finishSuccessRefresh = await gateBoardRefresh(page); release(); await expect(card(page, first.id).locator('select').first()).toBeEnabled(); await finishSuccessRefresh();
    const finishFailureRefresh = await gateBoardRefresh(page); fail = true; await page.getByRole('button', { name: 'Quick manage' }).click(); await dragStart(page, card(page, first.id), column(page, 'active')); await page.mouse.up();
    await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'backlog'); await expect(page.locator('.board-error')).toBeVisible(); await finishFailureRefresh();
    await dragStart(page, card(page, first.id), column(page, 'active')); await page.mouse.up(); await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'active'); await expect(page.locator('.board-error')).toHaveCount(0);
  });
  test('phone search expansion is transient', async ({ page }) => {
    await seeded(page, 'phone-search', true); const someday = page.getByRole('button', { name: 'Someday', exact: true }); const active = page.getByRole('button', { name: 'Active', exact: true });
    await expect(someday).toHaveAttribute('aria-expanded', 'false'); await page.getByLabel('Search threads').fill('needle');
    await expect(someday).toHaveAttribute('aria-expanded', 'true'); await expect(active).toHaveAttribute('aria-expanded', 'false');
    await someday.click(); await expect(someday).toHaveAttribute('aria-expanded', 'false'); await page.getByLabel('Clear search').click();
    await expect(someday).toHaveAttribute('aria-expanded', 'false'); await expect(active).toHaveAttribute('aria-expanded', 'true');
  });
  test('phone pick bar cancels by tap and Escape without saving', async ({ page }) => {
    const { second } = await seeded(page, 'phone-cancel', true); let puts = 0;
    await page.route('**/api/boards/items/*', async route => { if (route.request().method() === 'PUT') puts++; await route.continue(); });
    await page.getByRole('button', { name: 'Quick manage' }).click(); await hold(page, card(page, second.id));
    await page.locator('.board-picked-card').evaluate(n => n.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 })));
    await expect(page.locator('.board-picked-bar')).toContainText('Blue companion'); await expect(page.locator('.board-picked-bar .board-pill')).toHaveCount(1);
    await expect(page.locator('.board-picked-cue')).toHaveText('Tap to cancel · Hold a lane to place'); await expect(card(page, second.id)).toHaveCount(0);
    await expect(column(page, 'active').locator('.board-count')).toHaveText('0'); await expect(page.locator('.board-place-badge')).toHaveCount(4);
    await expect(page.locator('.board-qm-hint')).toHaveText('Hold a lane to place the selected card there.');
    await page.locator('.board-picked-card').click(); await expect(card(page, second.id)).toHaveCount(1); await expect(column(page, 'active').locator('.board-count')).toHaveText('1');
    await hold(page, card(page, second.id)); await page.keyboard.press('Escape'); await expect(page.locator('.board-picked-bar')).toHaveCount(0); await expect(card(page, second.id)).toHaveCount(1); expect(puts).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
  test('phone touch hold-and-release keeps picked bar pinned until separate tap', async ({ browser, browserName }) => {
    test.skip(browserName !== 'chromium', 'CDP touch dispatch is Chromium-only');
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    try {
      const { second } = await seeded(page, 'phone-touch-release', true);
      await page.getByRole('button', { name: 'Quick manage' }).click();
      const target = card(page, second.id);
      await target.scrollIntoViewIfNeeded();
      const box = await target.boundingBox();
      const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
      const cdp = await context.newCDPSession(page);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
      await page.waitForTimeout(460);
      await expect(page.locator('.board-picked-bar')).toBeVisible();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await page.waitForTimeout(100);
      await expect(page.locator('.board-picked-bar')).toBeVisible();
      await expect(card(page, second.id)).toHaveCount(0);
      await page.locator('.board-picked-card').tap();
      await expect(page.locator('.board-picked-bar')).toHaveCount(0);
      await expect(card(page, second.id)).toHaveCount(1);
    } finally {
      await context.close();
    }
  });
  test('phone hold places in both modes, supports chevrons and tears down at breakpoint', async ({ page }) => {
    const { first, second, group } = await seeded(page, 'phone-place', true); let puts = 0;
    await page.route('**/api/boards/items/*', async route => { if (route.request().method() === 'PUT') puts++; await route.continue(); });
    await page.getByRole('button', { name: 'By topic' }).click(); await page.getByRole('button', { name: 'Quick manage' }).click();
    await hold(page, card(page, first.id)); await column(page, 'none').locator('.board-chevron').click(); await expect(page.locator('.board-picked-bar')).toBeVisible();
    await hold(page, card(page, second.id)); await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'none'); await expect.poll(() => puts).toBe(1);
    await loadedReload(page); await page.getByRole('button', { name: 'By topic' }).click(); await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'none');
    await page.getByRole('button', { name: 'Quick manage' }).click(); await hold(page, card(page, first.id)); await hold(page, column(page, 'none').locator('.board-lane-head')); await expect(page.locator('.board-picked-bar')).toHaveCount(0); expect(puts).toBe(1);
    const finishRefresh = await gateBoardRefresh(page); await hold(page, card(page, first.id)); await hold(page, column(page, group.id).locator('.board-lane-head')); await expect.poll(() => puts).toBe(2); await finishRefresh();
    await page.getByRole('button', { name: 'By priority' }).click(); await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'someday');
    await page.getByRole('button', { name: 'Someday', exact: true }).click(); await hold(page, card(page, first.id)); await hold(page, card(page, second.id));
    await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'active'); await expect.poll(() => puts).toBe(3);
    await loadedReload(page); await expect(card(page, first.id)).toHaveAttribute('data-col-id', 'active'); await page.getByRole('button', { name: 'By topic' }).click(); await expect(card(page, first.id)).toHaveAttribute('data-col-id', group.id);
    await page.getByRole('button', { name: 'Quick manage' }).click(); await hold(page, card(page, first.id)); await page.setViewportSize({ width: 800, height: 800 });
    await expect(page.locator('.board-picked-bar')).toHaveCount(0); await expect(card(page, first.id)).toHaveCount(1);
  });
});

test.describe('lane visibility', () => {
  test.use({ hasTouch: true });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('priority lane visibility defaults and accessible labels', async ({ page }) => {
    await seeded(page, 'vis-default');
    for (const [name, checked] of [['Active', true], ['Up next', true], ['Backlog', false], ['Someday', false]]) {
      const input = page.getByLabel(`Show ${name} in threads list`);
      await expect(input).toBeVisible(); await expect(input).toHaveJSProperty('checked', checked);
    }
  });
  test('visibility controls are absent in topic and quick manage', async ({ page }) => {
    await seeded(page, 'vis-modes'); await page.getByRole('button', { name: 'By topic' }).click();
    await expect(page.locator('.board-lane-vis')).toHaveCount(0); await page.getByRole('button', { name: 'By priority' }).click();
    await page.getByRole('button', { name: 'Quick manage' }).click(); await expect(page.locator('.board-lane-vis')).toHaveCount(0);
  });
  test('lane visibility persists after reload', async ({ page }) => {
    await seeded(page, 'vis-persist'); await page.getByLabel('Show Backlog in threads list').check();
    await expect(page.getByLabel('Show Backlog in threads list')).toBeEnabled(); await loadedReload(page);
    await expect(page.getByLabel('Show Backlog in threads list')).toBeChecked();
  });
  test('lane visibility saves preserve group drafts', async ({ page }) => {
    await seeded(page, 'vis-drafts'); await page.getByRole('button', { name: 'Manage groups' }).click();
    await page.getByRole('button', { name: '+ New group' }).click(); await page.getByLabel('Rename Orchid team').fill('Rename draft');
    await page.getByLabel('New group name').fill('New draft'); await page.getByLabel('Show Backlog in threads list').check();
    await expect(page.getByLabel('Show Backlog in threads list')).toBeEnabled(); await expect(page.getByLabel('New group name')).toHaveValue('New draft');
    await page.getByLabel('Show Someday in threads list').check(); await expect(page.getByLabel('Show Someday in threads list')).toBeEnabled();
    await expect(page.getByLabel('New group name')).toHaveValue('New draft'); await expect(page.getByLabel('Rename Orchid team')).toHaveValue('Rename draft');
  });
  test('keyboard visibility save restores focus only when focus is lost', async ({ page }) => {
    await seeded(page, 'vis-focus'); let release;
    await page.route('**/api/boards/lanes/*', async route => { await new Promise(resolve => { release = resolve; }); await route.continue(); });
    const input = page.getByLabel('Show Backlog in threads list'); await input.focus(); await page.keyboard.press('Space');
    await expect(input).toBeDisabled(); release(); await expect(input).toBeEnabled(); await expect(input).toBeFocused();
    release = null; await page.keyboard.press('Space'); await expect(input).toBeDisabled(); await page.getByLabel('Search threads').focus(); release();
    await expect(input).toBeEnabled(); await expect(page.getByLabel('Search threads')).toBeFocused();
  });
  test('phone checkbox does not change lane expansion', async ({ page }) => {
    await seeded(page, 'vis-phone', true); const toggle = page.getByRole('button', { name: 'Active', exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'true'); await page.getByLabel('Show Active in threads list').tap();
    await expect(page.getByLabel('Show Active in threads list')).not.toBeChecked(); await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });
  test('intermediate width lane visibility remains inside headers', async ({ page }) => {
    await page.setViewportSize({ width: 640, height: 844 }); await seeded(page, 'vis-width');
    for (const lane of await page.locator('.board-lane').all()) {
      expect(await lane.evaluate(n => { const a = n.getBoundingClientRect(), b = n.querySelector('.board-lane-vis').getBoundingClientRect(); return b.left >= a.left && b.right <= a.right; })).toBe(true);
    }
  });
  test('stale board refresh cannot clobber concurrent lane saves', async ({ page }) => {
    await seeded(page, 'vis-race'); let releaseGet; let getDone; const getSettled = new Promise(resolve => { getDone = resolve; }); let heldDone; const getHeld = new Promise(resolve => { heldDone = resolve; }); const puts = [];
    await page.route('**/api/boards?*', async route => { try { const response = await route.fetch(); await new Promise(resolve => { releaseGet = resolve; heldDone(); }); await route.fulfill({ response }); } finally { getDone(); } }, { times: 1 });
    await page.route('**/api/boards/lanes/*', async route => { await new Promise(resolve => puts.push(() => { resolve(); })); await route.continue(); });
    await page.evaluate(() => { window.WCProjectBoard.refresh(); }); await getHeld;
    await page.getByLabel('Show Backlog in threads list').check(); await page.getByLabel('Show Someday in threads list').check();
    await expect.poll(() => puts.length).toBe(2); releaseGet(); await getSettled; puts[0](); await expect(page.getByLabel('Show Backlog in threads list')).toBeEnabled();
    puts[1](); await expect(page.getByLabel('Show Someday in threads list')).toBeEnabled();
    await expect(page.getByLabel('Show Backlog in threads list')).toBeChecked(); await expect(page.getByLabel('Show Someday in threads list')).toBeChecked();
    await loadedReload(page); await expect(page.getByLabel('Show Backlog in threads list')).toBeChecked(); await expect(page.getByLabel('Show Someday in threads list')).toBeChecked();
  });
});
