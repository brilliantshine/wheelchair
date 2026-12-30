'use strict';
const { test, expect } = require('@playwright/test');
const { setup, close, thread } = require('./helpers/app');
const { signIn } = require('./helpers/app-threads-world');
const { startFakeLinear } = require('./helpers/linear');
let ctx, fake;
const project = '/tmp/harbor';
test.beforeEach(async ({ page }) => {
  fake = await startFakeLinear();
  ctx = await setup({ env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_CHECK_GAP_MS: '0' } });
  await thread(ctx, { project });
  await signIn(page, ctx);
});
test.afterEach(async () => { await close(ctx); await fake.close(); });
async function open(page, path = project) {
  await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(path)}&tab=settings#linear`);
  await expect(page.locator('#project-linear .linear-box')).toBeVisible();
}
test('a project signs in and returns to its own settings', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Example Workspace');
  await expect(page.locator('#project-linear')).toContainText('Example Person');
  await expect(page).toHaveURL(/\/projects\?machine=hub&project=%2Ftmp%2Fharbor&tab=settings#linear$/);
});

test('projects can share a workspace and sign in to another', async ({ page }) => {
  const second = '/tmp/atlas', third = '/tmp/field';
  await thread(ctx, { project: second }); await thread(ctx, { project: third });
  const other = fake.workspace({ name: 'Meadow Works', clientId: 'meadow-client', person: { name: 'Sam Arden' } });
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Example Workspace');
  await open(page, second); await page.locator('#project-linear').getByRole('button', { name: 'Choose' }).click();
  await expect(page.locator('#project-linear')).toContainText('Example Workspace');
  expect(fake.requests('token')).toHaveLength(1);
  await open(page, third); fake.approveIn(other);
  await page.getByRole('button', { name: 'Sign in to another workspace' }).click();
  await page.getByLabel('Client ID').fill('meadow-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Meadow Works');
  await open(page); await expect(page.locator('#project-linear')).toContainText('Example Workspace');
});

test('draft and selection survive a refresh; phone form fits', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await open(page);
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  const input = page.getByLabel('Client ID'); await input.fill('partly-typed'); await input.evaluate(el => el.setSelectionRange(2, 6));
  await page.clock.install();
  await page.evaluate(async () => { await fetch('/wheelchair/api/settings/linear/sign-in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: { machine: 'hub', path: '/tmp/another' }, client_id: 'invented-client', from: null, waiting: 0 }) }); });
  await page.clock.runFor(5100);
  await expect(input).toBeFocused(); await expect(input).toHaveValue('partly-typed');
  expect(await input.evaluate(el => [el.selectionStart, el.selectionEnd])).toEqual([2, 6]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('stopping a project leaves its workspace signed in', async ({ page }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Example Workspace');
  await page.getByRole('button', { name: 'Stop using Linear here' }).click();
  await page.locator('.linear-confirm').getByRole('button', { name: 'Stop using Linear' }).click();
  await expect(page.locator('#project-linear')).toContainText('Choose a workspace');
  await page.goto(`${ctx.server.url}/app/settings#linear`);
  await expect(page.getByText('Not used by any project')).toBeVisible();
});
