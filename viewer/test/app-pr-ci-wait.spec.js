'use strict';
const { test, expect } = require('@playwright/test');
const { api } = require('./helpers/app');
const { startWorld, signIn } = require('./helpers/app-threads-world');

const REPO = '/home/fake/Projects/starfall';
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await ctx?.close(); });
const open = (page, project = REPO) => page.goto(`${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(project)}&tab=settings`);
const radio = (page, name) => page.locator('#pr-ci-wait-modes').getByRole('radio', { name, exact: true });

test('saves modes, reloads, and removes the auto override', async ({ page }) => {
  await open(page, `${REPO}/`);
  for (const name of ['Auto', 'Wait 5 min', 'No wait']) await expect(radio(page, name)).toBeVisible();
  await expect(radio(page, 'Auto')).toHaveAttribute('aria-checked', 'true');
  if (process.env.WC_PR_CI_SCREENSHOT) await page.screenshot({ path: process.env.WC_PR_CI_SCREENSHOT });
  for (const [name, mode] of [['Wait 5 min', 'wait'], ['No wait', 'no-wait'], ['Auto', 'auto']]) {
    const request = page.waitForRequest(r => r.method() === 'PUT' && r.url().endsWith('/api/settings/project-pr-ci-wait'));
    await radio(page, name).click();
    expect((await request).postDataJSON()).toEqual({ project: REPO, mode });
    await expect(page.locator('#pr-ci-wait-status')).toHaveText('Saved');
    await page.reload();
    await expect(radio(page, name)).toHaveAttribute('aria-checked', 'true');
  }
  expect((await api(ctx, '/settings')).body.project_pr_ci_wait).not.toHaveProperty(REPO);
});

test('shows learned CI for a single repo only when present', async ({ page }) => {
  let seen = {};
  await page.route('**/api/settings/projects', r => r.fulfill({ json: { project_ci_seen: seen, saved_dirs: [] } }));
  await open(page);
  await expect(page.locator('#pr-ci-wait-seen')).toBeHidden();
  seen = { [REPO]: true };
  await page.reload();
  await expect(page.locator('#pr-ci-wait-seen')).toHaveText('CI checks were seen on this repo.');
  await expect(page.locator('#pr-ci-wait-seen')).toBeVisible();
  await expect(page.locator('.proj-verify-row #pr-ci-wait-seen')).toBeVisible();
});

test('shows learned member aliases and saves a group override', async ({ page }) => {
  const group = { id: 'group1', name: 'Group', machine: 'hub', repos: [{ alias: 'alpha', path: `${REPO}/` }, { alias: 'beta', path: '/other' }] };
  await page.route('**/api/settings/projects', r => r.fulfill({ json: { project_ci_seen: { [REPO]: true }, multi_repo_projects: [group], saved_dirs: [] } }));
  await page.route('**/api/settings/project-pr-ci-wait', r => r.fulfill({ json: {} }));
  await open(page, 'multi:group1');
  await expect(page.locator('#pr-ci-wait-seen')).toHaveText('CI checks were seen on: alpha.');
  const request = page.waitForRequest(r => r.method() === 'PUT' && r.url().endsWith('/api/settings/project-pr-ci-wait'));
  await radio(page, 'Wait 5 min').click();
  expect((await request).postDataJSON()).toEqual({ project: 'multi:group1', mode: 'wait' });
  await expect(page.locator('#pr-ci-wait-status')).toHaveText('Saved');
});

test('shows shared paths across machines', async ({ page }) => {
  await page.route('**/api/sessions', r => r.fulfill({ json: [{ machine: 'hearth', hub: true, reachable: true, sessions: [] }, { machine: 'studio', reachable: true, sessions: [] }] }));
  await page.route('**/api/settings/projects', r => r.fulfill({ json: { saved_dirs: [{ machine: 'hub', path: REPO }, { machine: 'studio', path: REPO }] } }));
  await open(page);
  await expect(page.locator('#pr-ci-wait-shared')).toHaveText('Shared with studio (same path).');
});

test('a settings poll during a write preserves the selected mode', async ({ page }) => {
  await page.addInitScript(() => { const original = window.setInterval; window.__ticks = []; window.setInterval = (fn, ms, ...args) => { if (ms === 5000) window.__ticks.push(fn); return original(fn, ms, ...args); }; });
  let rev = 1, calls = 0, release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/settings/revision', r => r.fulfill({ json: { settings: `boot:${rev}` } }));
  await page.route('**/api/settings/projects', r => { calls++; return r.fulfill({ json: { settings_revision: `boot:${rev}`, project_pr_ci_wait: {}, saved_dirs: [] } }); });
  await page.route('**/api/settings/project-pr-ci-wait', async r => { await gate; await r.fulfill({ json: {} }); });
  try {
    await open(page);
    await expect(radio(page, 'Auto')).toHaveAttribute('aria-checked', 'true');
    await radio(page, 'No wait').click();
    rev = 2;
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect.poll(() => calls).toBeGreaterThanOrEqual(2);
    await expect(radio(page, 'No wait')).toHaveAttribute('aria-checked', 'true');
  } finally { release(); }
  await expect(page.locator('#pr-ci-wait-status')).toHaveText('Saved');
});
