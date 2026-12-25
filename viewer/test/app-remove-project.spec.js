'use strict';

// Removing a project from Projects → Settings, against a real viewer server and the fake machine
// service from helpers/app.js. Only Project tools' own read is stubbed.
const { test, expect } = require('@playwright/test');
const { api, close, setup, thread } = require('./helpers/app.js');
const { signIn } = require('./helpers/app-threads-world');

const ALPHA = '/home/fake/code/alpha';
const BETA = '/home/fake/code/beta';

let ctx;
test.beforeAll(async () => { ctx = await setup({ allowReset: true }); });
test.afterAll(async () => { await close(ctx); });
test.beforeEach(async ({ page }) => {
  await ctx.reset();
  ctx.machine.projects = { found: [{ name: 'alpha', path: ALPHA }, { name: 'beta', path: BETA }] };
  await api(ctx, '/settings/preferences', { method: 'PUT', body: { default_project_folder: '~/code' } });
  await page.route('**/wheelchair/api/project-tools/*', (route) => route.fulfill({ json: {
    mode: 'tools', notice: null, repo: 'o/alpha', default_branch: 'main',
    token: { project: ALPHA, baseline: { repo: 'o/alpha', source_state: 'ok', branch: 'main', mode: '100644', oid: 'abc' }, key_revision: 1 },
    source: { state: 'ok', reason: null, document: { mcpServers: {} } },
    checks: {}, file_warnings: [], keys: [], references: {}, reserved: { exact: [], prefixes: [] }, waiting: [], waiting_error: null,
    wsl: false, status: {}, key_revision: 1,
  } }));
  await signIn(page, ctx);
});

const settingsUrl = (project = ALPHA) =>
  `${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(project)}&tab=settings`;
const section = (page) => page.locator('.proj-remove');
const openButton = (page) => page.locator('#remove-open');
const confirmBox = (page) => page.locator('#remove-confirm');
const goButton = (page) => page.locator('#remove-go');
const row = (page, project) => page.locator(`#side-projects .side-row[data-path="${project}"]`);
const threads = async () => (await api(ctx, '/threads?view=list')).body.threads;
const liveSessions = async () => (await threads()).flatMap((t) => t.sessions).filter((s) => s.live).length;

async function openConfirm(page, project = ALPHA) {
  await page.goto(settingsUrl(project));
  await expect(openButton(page)).toBeEnabled();
  await openButton(page).click();
  await expect(confirmBox(page)).toBeVisible();
}

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the section sits below Project tools and Cancel closes the confirmation', { tag: '@firefox' }, async ({ page }) => {
    await page.goto(settingsUrl());
    await expect(section(page).getByRole('heading', { name: 'Remove project' })).toBeVisible();
    await expect(section(page)).toContainText('Disconnect this project from Wheelchair.');
    await expect(section(page)).toContainText('folder and working files on disk will not be deleted');
    await expect(openButton(page)).toHaveText('Remove from Wheelchair');
    const below = await page.evaluate(() => document.querySelector('.proj-remove').getBoundingClientRect().top
      >= document.getElementById('project-tools').getBoundingClientRect().bottom);
    expect(below).toBe(true);
    await openButton(page).click();
    await expect(confirmBox(page)).toBeVisible();
    await page.locator('#remove-cancel').click();
    await expect(confirmBox(page)).toBeHidden();
    await expect(openButton(page)).toBeVisible();
    // Leaving the tab also closes it.
    await openButton(page).click();
    await page.getByRole('tab', { name: 'Work' }).click();
    await page.getByRole('tab', { name: 'Settings' }).click();
    await expect(confirmBox(page)).toBeHidden();
  });

  test('the confirmation counts active threads and running agents', async ({ page }) => {
    await thread(ctx, { project: ALPHA });
    await thread(ctx, { project: ALPHA });
    await thread(ctx, { project: BETA });
    const running = (await threads()).filter((t) => t.project === ALPHA).flatMap((t) => t.sessions).filter((s) => s.live).length;
    expect(running).toBeGreaterThan(0);
    await openConfirm(page);
    await expect(confirmBox(page)).toContainText('Remove alpha from Wheelchair?');
    await expect(confirmBox(page)).toContainText('This project has 2 active threads.');
    await expect(confirmBox(page)).toContainText('Stop and archive 2 active threads.');
    await expect(confirmBox(page)).toContainText(`Stop ${running} running agent${running === 1 ? '' : 's'}.`);
    await expect(confirmBox(page)).toContainText("saves any uncommitted thread work to its branch and removes Wheelchair's thread worktrees");
    await expect(confirmBox(page)).toContainText('folder and working files on disk are not deleted');
    await expect(confirmBox(page)).toContainText('reconnect this project later by adding its folder path again');
  });

  test('with no active threads the confirmation says so', async ({ page }) => {
    await openConfirm(page);
    await expect(confirmBox(page)).toContainText('This project has no active threads.');
    await expect(confirmBox(page)).not.toContainText('worktrees');
    await expect(confirmBox(page)).not.toContainText('running agent');
    await expect(confirmBox(page)).toContainText('folder and working files on disk are not deleted');
    await expect(confirmBox(page)).toContainText('adding its folder path again');
  });

  test('removal hides the project everywhere until its folder is added again', async ({ page }) => {
    await thread(ctx, { project: ALPHA });
    const saved = await api(ctx, '/settings/saved-dirs', { method: 'POST', body: { name: 'alpha', path: ALPHA, machine: 'hub' } });
    expect(saved.status).toBe(201);
    let release; const held = new Promise((resolve) => { release = resolve; });
    await page.route('**/wheelchair/api/projects/remove', async (route) => { await held; await route.continue(); });
    await openConfirm(page);
    const expected = { ids: (await threads()).map((t) => t.id).sort(), live: await liveSessions() };
    const sent = page.waitForRequest('**/wheelchair/api/projects/remove');
    await goButton(page).click();
    expect((await sent).postDataJSON()).toEqual({
      machine: 'hub', path: ALPHA, expected_active_thread_ids: expected.ids, expected_live_sessions: expected.live,
    });
    await expect(goButton(page)).toHaveText('Removing…');
    await expect(goButton(page)).toBeDisabled();
    await expect(page.locator('#remove-cancel')).toBeDisabled();
    await expect(row(page, BETA)).toBeDisabled();
    release();
    await expect(page).toHaveURL(/\/app\/projects$/);
    await expect(row(page, BETA)).toBeEnabled();
    await expect(row(page, ALPHA)).toHaveCount(0);
    await expect(page.locator('#project-picker option', { hasText: /^alpha$/ })).toHaveCount(0);
    expect((await threads()).every((t) => t.archived)).toBe(true);

    let releaseSettings;
    const settingsHeld = new Promise((resolve) => { releaseSettings = resolve; });
    const holdSettings = async (route) => { await settingsHeld; await route.continue(); };
    await page.route('**/wheelchair/api/settings/projects', holdSettings);
    try {
      const history = page.waitForResponse('**/wheelchair/api/threads?view=list');
      const discovery = page.waitForRequest('**/wheelchair/api/new-thread?machine=hub');
      await page.reload();
      await discovery;
      expect(await (await history).finished()).toBeNull();
      // Let the page handle the history response while disconnect settings are still pending.
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await expect(row(page, ALPHA)).toHaveCount(0);
      await expect(page.locator('#project-picker option', { hasText: /^alpha$/ })).toHaveCount(0);
    } finally {
      releaseSettings();
      await page.unroute('**/wheelchair/api/settings/projects', holdSettings);
    }
    await expect(row(page, BETA)).toHaveCount(1);
    await expect(row(page, ALPHA)).toHaveCount(0);

    await page.goto(`${ctx.server.url}/app/new?setup=saved`);
    await expect(page.locator('#nt-project option', { hasText: 'beta' })).toHaveCount(1);
    await expect(page.locator('#nt-project option', { hasText: 'alpha' })).toHaveCount(0);
    await page.locator('#add-name').fill('alpha');
    await page.locator('#add-path').fill(ALPHA);
    await page.locator('#add-go').click();
    await expect(page.locator('#saved-list li')).toHaveCount(1);
    await page.goto(`${ctx.server.url}/app/projects`);
    await expect(row(page, ALPHA)).toHaveCount(1);
  });

  test('a direct link stays hidden while the hub hostname is unresolved', async ({ page }) => {
    const removed = await api(ctx, '/projects/remove', { method: 'POST', body: { machine: 'hub', path: ALPHA } });
    expect(removed.status).toBe(200);
    let online = false;
    const failures = [];
    page.on('response', (response) => {
      if (response.url().endsWith('/api/sessions') && response.status() === 503) failures.push(response);
    });
    await page.route('**/wheelchair/api/sessions', (route) => online
      ? route.fulfill({ json: [{ machine: 'hearth', hub: true, reachable: true }] })
      : route.fulfill({ status: 503, json: {} }));
    const settings = page.waitForResponse('**/wheelchair/api/settings/projects');
    const url = new URL(settingsUrl());
    url.searchParams.set('machine', 'hearth');
    await page.goto(url.href);
    // The navigation bar and Projects page each make their own machine request.
    await expect.poll(() => failures.length).toBeGreaterThanOrEqual(2);
    await Promise.all(failures.map((response) => response.finished()));
    expect(await (await settings).finished()).toBeNull();
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.locator('#project-head')).toBeHidden();
    await expect(row(page, ALPHA)).toHaveCount(0);
    online = true;
    await expect(page).toHaveURL(/\/app\/projects$/, { timeout: 15000 });
    await expect(row(page, BETA)).toHaveCount(1);
    await expect(row(page, ALPHA)).toHaveCount(0);
  });

  test('a removal made elsewhere drops the open project on the next poll', async ({ page }) => {
    await page.goto(settingsUrl());
    await expect(openButton(page)).toBeEnabled();
    expect((await api(ctx, '/projects/remove', { method: 'POST', body: { machine: 'hub', path: ALPHA } })).status).toBe(200);
    await expect(page).toHaveURL(/\/app\/projects$/, { timeout: 15000 });
    await expect(row(page, BETA)).toHaveCount(1);
    await expect(row(page, ALPHA)).toHaveCount(0);
    await expect(page.locator('.pt')).toHaveCount(0);
  });

  test('a freshness conflict shows the error, keeps the confirmation and refreshes the counts', async ({ page }) => {
    await thread(ctx, { project: ALPHA });
    let added = false;
    await page.route('**/wheelchair/api/projects/remove', async (route) => {
      if (!added) { added = true; await thread(ctx, { project: ALPHA }); }
      await route.continue();
    });
    await openConfirm(page);
    await expect(confirmBox(page)).toContainText('This project has 1 active thread.');
    await goButton(page).click();
    await expect(section(page).getByRole('alert')).toContainText('changed while you were confirming');
    await expect(confirmBox(page)).toBeVisible();
    await expect(confirmBox(page)).toContainText('This project has 2 active threads.');
    await expect(goButton(page)).toBeEnabled();
    await expect(goButton(page)).toHaveText('Remove project');
    await expect(row(page, ALPHA)).toHaveAttribute('aria-pressed', 'true');
    expect((await threads()).some((t) => t.archived)).toBe(false);
    // Switching project clears the error and closes the confirmation.
    await row(page, BETA).click();
    await page.getByRole('tab', { name: 'Settings' }).click();
    await expect(confirmBox(page)).toBeHidden();
    await expect(section(page).getByRole('alert')).toHaveCount(0);
  });

  test('an archive conflict names each blocking thread and its reason', async ({ page }) => {
    const error = 'Some active threads could not be archived; resolve the problems and try again.';
    await page.route('**/wheelchair/api/projects/remove', (route) => route.fulfill({ status: 409, json: {
      error, archived: [],
      failed: [{ id: 't1', title: 'Fix the import', reason: 'rebase in progress' }, { id: 't2', title: '', reason: 'merge in progress' }],
    } }));
    await openConfirm(page);
    await goButton(page).click();
    await expect(section(page).getByRole('alert'))
      .toHaveText(`${error} Fix the import: rebase in progress; t2: merge in progress`);
    await expect(confirmBox(page)).toBeVisible();
    await expect(row(page, ALPHA)).toHaveAttribute('aria-pressed', 'true');
  });

  test('an unreachable machine or hub shows the error and keeps the project', async ({ page }) => {
    let offline = true;
    await page.route('**/wheelchair/api/projects/remove', (route) => (offline
      ? route.fulfill({ status: 502, json: { error: 'The machine must be reachable to archive active threads before disconnecting.' } })
      : route.abort()));
    await openConfirm(page);
    await goButton(page).click();
    await expect(section(page).getByRole('alert')).toHaveText('The machine must be reachable to archive active threads before disconnecting.');
    await expect(confirmBox(page)).toBeVisible();
    await expect(row(page, ALPHA)).toHaveAttribute('aria-pressed', 'true');
    offline = false;
    await goButton(page).click();
    await expect(section(page).getByRole('alert')).toHaveText('Could not reach the hub.');
    await expect(goButton(page)).toBeEnabled();
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('touch targets are at least 44 px and nothing scrolls sideways', { tag: '@firefox' }, async ({ page }) => {
    await thread(ctx, { project: ALPHA });
    await page.goto(settingsUrl());
    await expect(openButton(page)).toBeEnabled();
    expect((await openButton(page).boundingBox()).height).toBeGreaterThanOrEqual(44);
    await openButton(page).click();
    await expect(confirmBox(page)).toContainText('1 active thread');
    for (const button of [page.locator('#remove-cancel'), goButton(page)]) {
      expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
});
