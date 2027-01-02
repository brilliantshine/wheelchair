'use strict';

const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const { installPollHook, triggerPolls } = require('./helpers/app-views-setup');
const { seedProjectSidebar, titles } = require('./helpers/project-sidebar-fixture');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async () => { await ctx.reset(); });
test.afterAll(async () => { await ctx?.close(); });

const projectIndex = page => page.getByRole('group', { name: 'Project index' });
const project = (page, name) => projectIndex(page).getByRole('button', { name: new RegExp('^' + name, 'i') });
const heading = (page, name) => page.locator('.group-header').filter({ hasText: name });
const packageFor = (page, id) => page.locator('.package-group').filter({ has: page.locator('a[href$="=' + id + '"]') });

async function capture(page, name, narrow) {
  const dir = process.env.WC_PROJECT_INDEX_SCREENS;
  if (!dir || test.info().project.name !== 'chromium') return;
  await fs.mkdir(dir, { recursive: true });
  await page.mouse.move(0, 0);
  await page.screenshot({ path: path.join(dir, name + '.png'), clip: { x: 0, y: 0, width: narrow ? 390 : 340, height: narrow ? 844 : 900 } });
}

async function scrollTopOfIndex(page) {
  await projectIndex(page).evaluate(node => {
    window.scrollBy(0, node.getBoundingClientRect().top - parseFloat(getComputedStyle(node).top));
  });
}

async function entersThreads(page, fixture, narrow) {
  await signIn(page, ctx);
  await page.goto(ctx.server.url + '/app/thread?id=' + fixture.current);
  if (narrow) {
    await expect(page.locator('.col-list')).toBeHidden();
    await page.locator('#app-nav').getByRole('link', { name: 'Threads', exact: true }).click();
    await expect(page).toHaveURL(/\/app\/threads$/);
  } else {
    await expect(page).toHaveURL(/\/app\/thread\?id=/);
  }
}

for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['narrow', { width: 390, height: 844 }]]) {
  test('Vivarium and the second project stay in reach on ' + name, { tag: '@firefox' }, async ({ page }) => {
    const narrow = name === 'narrow';
    await page.setViewportSize(viewport);
    const fixture = await seedProjectSidebar(ctx);
    await entersThreads(page, fixture, narrow);
    const pkg = packageFor(page, fixture.packageId);
    const rows = pkg.locator('.package-member');
    if (process.env.WC_PROJECT_INDEX_BASELINE) {
      await expect(rows).toHaveCount(6);
      await capture(page, 'baseline-' + name, narrow);
      return;
    }
    const next = project(page, 'wheelchair');
    await expect(project(page, 'vivarium')).toHaveAttribute('aria-current', 'true');
    await expect(project(page, 'vivarium')).toHaveAccessibleName(/2 active · working/);
    await expect(next).toHaveAccessibleName(/1 needs you/);
    await expect(next.locator('.dotmark')).toHaveClass(/amber/);
    await expect(pkg.locator('.package-count')).toHaveText('2 active · 2 waiting · 2 of 6 done');
    await expect(rows.locator('.title')).toHaveText(titles.slice(0, 2));
    await expect(next).toBeInViewport({ ratio: 1 });
    await capture(page, 'built-' + name + '-compact', narrow);
    await pkg.locator('.package-more').click();
    await expect(rows).toHaveCount(6);
    await expect(pkg.locator('.package-section')).toHaveText(['Waiting (2)', 'Done / archived (2)']);
    await expect(pkg.locator('.package-members').nth(1).locator('.sub')).toHaveText(['Waiting on #2', 'Waiting on #2']);
    await expect(pkg.locator('.package-members').nth(2).locator('.sub')).toHaveText(['Merged', 'Archived']);
    await expect(next).toBeInViewport({ ratio: 1 });
    if (narrow) await scrollTopOfIndex(page);
    await capture(page, 'built-' + name + '-disclosed', narrow);
    if (narrow) {
      await page.evaluate(() => window.scrollBy(0, 170));
      await expect(page.getByRole('searchbox')).not.toBeInViewport();
    } else {
      await page.locator('#list-scroll').evaluate(element => { element.scrollTop = 180; });
      await expect.poll(() => page.locator('#list-scroll').evaluate(element => element.scrollTop)).toBeGreaterThan(0);
    }
    await expect(next).toBeInViewport({ ratio: 1 });
    await expect(next).toHaveAttribute('aria-current', 'false');
    await next.click();
    await expect(heading(page, 'wheelchair')).toBeInViewport();
    await expect(next).toHaveAttribute('aria-current', 'true');
  });
}

test('an open package part with a Done receipt stays visible and counts as active', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const fixture = await seedProjectSidebar(ctx);
  await ctx.patch(fixture.current, t => {
    t.last_status = 'done';
    Object.assign(t.sessions[0], { live: false, turn_ended: true });
    t.cards.push({
      id: 'awaiting-merge', kind: 'done', pr_url: 'https://github.com/example/vivarium/pull/1',
      head: 'b'.repeat(40), at: '2026-12-01T10:00:00Z',
    });
  });
  await signIn(page, ctx);
  const [response] = await Promise.all([
    page.waitForResponse(res => res.ok() && res.url().endsWith('/api/threads?view=list')),
    page.goto(ctx.server.url + '/app/thread?id=' + fixture.packageId),
  ]);
  const { threads } = await response.json();
  const items = threads.find(t => t.id === fixture.packageId).package.items;
  expect(items.find(item => item.thread_id === fixture.current)).toMatchObject({ owned: true, state: 'open', stage: 'done' });

  const sidebar = packageFor(page, fixture.packageId);
  const count = '2 of 6 done';
  await expect(project(page, 'vivarium')).toHaveAccessibleName(/2 active/);
  await expect(sidebar.locator('.package-count')).toHaveText('2 active · 2 waiting · ' + count);
  await expect(sidebar.locator('.package-member .title')).toHaveText(titles.slice(0, 2));
  const awaitingMerge = sidebar.locator('.package-member').filter({ hasText: titles[0] });
  await expect(awaitingMerge).toBeVisible();
  await expect(awaitingMerge.locator('.sub')).toHaveText('Done');
  await expect(page.locator('.package-roadmap-heading .dim')).toHaveText(count);
  await capture(page, 'open-done-member', false);
});

test('keyboard jump opens the last folded project and survives list polling and manual scroll', { tag: '@firefox' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 650 });
  const fixture = await seedProjectSidebar(ctx);
  await installPollHook(page);
  await signIn(page, ctx);
  await page.goto(ctx.server.url + '/app/threads');
  const next = project(page, 'wheelchair');
  const toggle = heading(page, 'wheelchair').locator('.group-toggle');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  const disclosure = packageFor(page, fixture.packageId).locator('.package-more');
  await disclosure.press('Enter');
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  await page.evaluate(() => window.scrollBy(0, 260));
  const readScroll = () => page.evaluate(() => window.scrollY);
  expect(await readScroll()).toBeGreaterThan(140);
  await expect(project(page, 'vivarium')).toHaveAttribute('aria-current', 'true');
  await ctx.patch(fixture.packageId, t => { t.title = 'Modular games from poll'; });
  await triggerPolls(page, 0);
  await expect(disclosure).toHaveAccessibleName(/Modular games from poll/);
  await expect(disclosure).toBeFocused();
  await expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  await next.press('Enter');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute('aria-current', 'true');
  await expect(page).toHaveURL(/\/app\/threads$/);
  const gap = () => heading(page, 'wheelchair').evaluate((node) => node.getBoundingClientRect().top - document.querySelector('#project-index').getBoundingClientRect().bottom);
  await expect.poll(gap).toBeCloseTo(0, 0);
  const jumped = await readScroll();
  await ctx.patch(fixture.otherId, t => { t.title = 'Wheelchair package refreshed'; });
  await triggerPolls(page, 0);
  await expect(page.getByRole('link', { name: 'Wheelchair package refreshed' })).toBeVisible();
  await expect(next).toBeFocused();
  await expect(next).toHaveAttribute('aria-current', 'true');
  expect(await readScroll()).toBe(jumped);

  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(next).toHaveAttribute('aria-current', 'true');
  await ctx.patch(fixture.otherId, t => { t.archived = true; });
  await triggerPolls(page, 0);
  // The eligible lead keeps this project visible until its attention clears.
  await expect(page.getByRole('link', { name: 'Wheelchair package refreshed' })).toHaveCount(0);
  await expect(next).toHaveAttribute('aria-current', 'true');
  await ctx.patch(fixture.otherLeadId, t => { t.cards[0].answered = true; });
  await triggerPolls(page, 0);
  await expect(projectIndex(page)).toBeHidden();
  await ctx.patch(fixture.otherId, t => { t.archived = false; });
  await triggerPolls(page, 0);
  await expect(project(page, 'vivarium')).toHaveAttribute('aria-current', 'true');
  await expect(next).toHaveAttribute('aria-current', 'false');
});

test('search and Archive leave normal package and project folds intact', async ({ page }) => {
  const fixture = await seedProjectSidebar(ctx);
  await signIn(page, ctx);
  await page.goto(ctx.server.url + '/app/threads');
  const pkg = packageFor(page, fixture.packageId);
  const archivedMember = page.locator('[data-id="' + fixture.archivedMember + '"]');
  const search = page.getByRole('searchbox');
  const secondToggle = heading(page, 'wheelchair').locator('.group-toggle');
  const sort = page.getByRole('combobox', { name: 'Sort by' });
  const sortLabels = ['Working first', 'Creation date', 'Last user turn'];
  await expect(sort.locator('option')).toHaveText(sortLabels);
  await expect(archivedMember).toHaveCount(0);
  await secondToggle.click();
  await search.fill(titles[5]);
  await expect(sort.locator('option')).toHaveText(sortLabels);
  await expect(projectIndex(page)).toBeHidden();
  await expect(pkg.locator('.package-member')).toHaveCount(1);
  await expect(archivedMember).toBeVisible();
  await search.press('Escape');
  await expect(archivedMember).toHaveCount(0);
  await expect(secondToggle).toHaveAttribute('aria-expanded', 'false');
  await pkg.locator('.package-toggle').click();
  await page.getByRole('button', { name: 'Archived', exact: true }).click();
  await expect(sort.locator('option')).toHaveText(sortLabels);
  await expect(projectIndex(page)).toBeHidden();
  await secondToggle.click();
  await expect(page.getByRole('link', { name: 'Archived reference' })).toBeVisible();
  await page.getByRole('button', { name: 'Back to threads' }).click();
  await expect(secondToggle).toHaveAttribute('aria-expanded', 'false');
  await expect(pkg.locator('.package-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(projectIndex(page)).toBeVisible();

  await page.goto(ctx.server.url + '/app/thread?id=' + fixture.archivedMember);
  await pkg.locator('.package-toggle').click();
  await expect(project(page, 'vivarium')).toHaveAttribute('aria-current', 'true');
  await expect(archivedMember.getByRole('link', { name: titles[5] })).toHaveAttribute('aria-current', 'page');
  await expect(pkg.locator('.package-count')).toHaveText('2 active · 2 waiting · 2 of 6 done');
  await expect(pkg.locator('.package-member')).toHaveCount(3);
});

test('Working first uses last user turn in Search and Archive', async ({ page }) => {
  const older = await ctx.make({ title: 'Sort sample older' });
  const newer = await ctx.make({ title: 'Sort sample newer' });
  for (const [index, row] of [older, newer].entries()) {
    await ctx.patch(row.id, t => {
      t.created_at = t.user_at = '2026-12-0' + (index + 1) + 'T10:00:00Z';
      Object.assign(t.sessions[0], { live: true, ready: true, turn_ended: index === 1 });
    });
  }
  await installPollHook(page);
  await signIn(page, ctx);
  await page.goto(ctx.server.url + '/app/threads');
  const links = page.locator('#list .row-link');
  const userOrder = ['Sort sample newer', 'Sort sample older'];
  await expect(links).toHaveText([...userOrder].reverse());
  const search = page.getByRole('searchbox');
  await search.fill('Sort sample');
  await expect(links).toHaveText(userOrder);
  await search.press('Escape');
  await expect(links).toHaveText([...userOrder].reverse());
  for (const row of [older, newer]) await ctx.patch(row.id, t => { t.archived = true; });
  await triggerPolls(page, 0);
  await expect(links).toHaveCount(0);
  await page.getByRole('button', { name: 'Archived', exact: true }).click();
  await expect(links).toHaveText(userOrder);
});
