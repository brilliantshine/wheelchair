'use strict';
const { test, expect } = require('@playwright/test');
const { startServer, makeDir } = require('./helpers/server');
const fs = require('node:fs/promises');
const path = require('node:path');
const https = require('node:https');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { startFakeLinear } = require('./helpers/linear');

let server, fake;
test.beforeEach(async () => {
  fake = await startFakeLinear();
  server = await startServer({ env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_CHECK_GAP_MS: '0' } });
});
test.afterEach(async () => { await server.stop(); await fake.close(); });
async function open(page) {
  await page.goto(`${server.url}/app/settings?token=${server.token}#linear`);
  await expect(page.getByRole('heading', { name: 'Set up Linear' })).toBeVisible();
}
async function register(page) {
  await page.getByLabel('Client ID').fill('invented-client');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
}
test('real redirect returns to Settings once, including reload and Back', async ({ page }) => {
  await open(page); await register(page);
  const held = fake.hold('token');
  try {
    await page.getByRole('button', { name: 'Sign in', exact: true }).click({ noWaitAfter: true });
    await held.waitUntilHeld;
    await expect(page).toHaveURL(/\/app\/linear-return$/);
  } finally { held.release(); }
  await expect(page.getByText('Example Person')).toBeVisible();
  await expect(page).toHaveURL(/\/app\/settings#linear$/);
  expect(fake.requests('token')).toHaveLength(1);
  await page.reload(); await expect(page.getByText('Example Person')).toBeVisible();
  await page.goBack(); await expect(page).toHaveURL(/\/app\/settings#linear$/);
  expect(fake.requests('token')).toHaveLength(1);
});
test('registration refuses a key without leaving it on the page', async ({ page }) => {
  await open(page); await page.getByLabel('Client ID').fill('lin_invented_secret');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('That is a key, not a client ID')).toBeVisible();
  await expect(page.getByLabel('Client ID')).toHaveValue('');
});

test('cancelled and refused sign-ins give their respective notices', async ({ page }) => {
  await open(page); await register(page);
  fake.denyNext('access_denied');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Sign-in was cancelled. You can try again.')).toBeVisible();
  fake.denyNext('other_error');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Sign-in wasn’t approved. Try again, or ask a workspace admin for help.')).toBeVisible();
  expect(fake.requests('token')).toHaveLength(0);
});

test('revoke failure still removes the sign-in and explains where to remove the app', async ({ page }) => {
  await open(page); await register(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Example Person')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText('Sign out of Linear?')).toBeVisible();
  fake.fail('revoke', { status: 500 });
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText(/Wheelchair no longer has access/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  expect(fake.requests('revoke')).toHaveLength(1);
});

test('refresh preserves a typed client ID and its selection', async ({ page }) => {
  await open(page);
  const input = page.getByLabel('Client ID');
  await input.fill('partly-typed');
  await input.evaluate(el => el.setSelectionRange(3, 6));
  await page.evaluate(() => window.wcLinear.refresh());
  await expect(input).toHaveValue('partly-typed');
  await expect(input).toBeFocused();
  expect(await input.evaluate(el => [el.selectionStart, el.selectionEnd])).toEqual([3, 6]);
});

test('open section checks again after a minute and shows a revoked sign-in', async ({ page }) => {
  await page.clock.install();
  await open(page); await register(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Example Person')).toBeVisible();
  await expect.poll(() => fake.requests('Viewer').length, { intervals: [50] }).toBeGreaterThanOrEqual(2);
  const initial = fake.requests('Viewer').length;
  fake.revokeAll();
  await page.clock.runFor(60000);
  await expect.poll(() => fake.requests('Viewer').length, { intervals: [50] }).toBeGreaterThan(initial);
  await page.clock.runFor(5000);
  await expect(page.getByText('● Sign-in ended')).toBeVisible();
});

test('no checks run while a different section is open', async ({ page }) => {
  await page.clock.install();
  await open(page); await register(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Example Person')).toBeVisible();
  await page.locator('#sections a[data-section="threads"]').click();
  await expect(page.locator('.catview h1')).toHaveText('Threads');
  const initial = fake.requests('Viewer').length;
  await page.clock.runFor(120000);
  expect(fake.requests('Viewer')).toHaveLength(initial);
});

test.describe('return when the hub cannot be reached', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('keeps the address clean and retries from memory', async ({ page }) => {
    await open(page); await register(page);
    await page.route('**/api/settings/linear/return', route => route.abort());
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    await expect(page).toHaveURL(/\/app\/linear-return$/);
    expect(fake.requests('token')).toHaveLength(0);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByText('Example Person')).toBeVisible();
    await expect(page).toHaveURL(/\/app\/settings#linear$/);
    expect(fake.requests('token')).toHaveLength(1);
  });
});

 test('served HTTPS origin completes the real redirect', async ({ browser }) => {
  const root = await makeDir('linear-tls-');
  const key = path.join(root, 'key.pem'), cert = path.join(root, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  let port;
  const proxy = https.createServer({ key: await fs.readFile(key), cert: await fs.readFile(cert) }, (req, res) => {
    const upstream = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: req.headers }, reply => { res.writeHead(reply.statusCode, reply.headers); reply.pipe(res); });
    upstream.on('error', () => res.destroy()); req.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  const origin = `https://127.0.0.1:${proxy.address().port}`;
  await fs.writeFile(path.join(root, '.serving'), JSON.stringify({ serve: true, origin }));
  const hub = await startServer({ cacheRoot: root, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } }); port = hub.port;
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
    const page = await context.newPage();
    await page.goto(`${origin}/wheelchair/app/settings?token=${hub.token}#linear`);
    await expect(page.getByRole('heading', { name: 'Set up Linear' })).toBeVisible();
    await register(page);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Example Person')).toBeVisible();
    expect(page.url()).toBe(`${origin}/wheelchair/app/settings#linear`);
    expect(fake.requests('token')).toHaveLength(1);
  } finally { await context.close(); await hub.stop(); await new Promise(resolve => proxy.close(resolve)); }
});

test('changed return address is shown and recorded', async ({ page }) => {
  await open(page); await register(page);
  const stateDir = server.stateDir, previous = server.port;
  await server.stop();
  server = await startServer({ stateDir, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } });
  expect(server.port).not.toBe(previous);
  await page.goto(`${server.url}/app/settings?token=${server.token}#linear`);
  await expect(page.getByText(/Add this return address in Linear/)).toContainText(`127.0.0.1:${server.port}`);
  await page.getByRole('button', { name: 'I added it' }).click();
  await expect(page.getByText(/Add this return address in Linear/)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByText(/Add this return address in Linear/)).toHaveCount(0);
});

test('phone setup and confirmation fit without horizontal scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await fits(); await register(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Example Person')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText('Sign out of Linear?')).toBeVisible();
  await fits();
});

test('capture agreed Linear screens', async ({ browser }) => {
  test.skip(!process.env.WC_LINEAR_CAPTURES, 'manual visual comparison');
  const folder = process.env.WC_LINEAR_CAPTURES;
  await fs.mkdir(folder, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  const capture = name => page.screenshot({ path: path.join(folder, `${name}.png`) });
  try {
    await open(page); await capture('setup-phone');
    await page.setViewportSize({ width: 1280, height: 800 }); await capture('setup-desktop');
    await page.setViewportSize({ width: 390, height: 844 }); await register(page); await capture('registered-phone');
    fake.denyNext('refused'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText(/Sign-in wasn’t approved/)).toBeVisible(); await capture('refused-phone');
    const held = fake.hold('authorize');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click({ noWaitAfter: true });
    await held.waitUntilHeld;
    const pending = await context.newPage();
    await pending.goto(`${server.url}/app/settings#linear`);
    await expect(pending.getByText(/Sign-in isn't finished/)).toBeVisible();
    await pending.screenshot({ path: path.join(folder, 'pending-phone.png') });
    await pending.close(); held.release();
    await expect(page.getByText('Example Person')).toBeVisible(); await capture('connected-phone');
    await page.setViewportSize({ width: 1280, height: 800 }); await capture('connected-desktop');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Sign out', exact: true }).click(); await capture('signout-phone');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    fake.fail('Viewer', { status: 503 });
    await page.locator('#sections a[data-section="threads"]').evaluate(node => node.click());
    await page.locator('#sections a[data-section="linear"]').evaluate(node => node.click());
    await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).state), { intervals: [50] }).toBe('trouble');
    await page.evaluate(() => window.wcLinear.refresh()); await capture('unreachable-phone');
    fake.revokeAll();
    await page.locator('#sections a[data-section="threads"]').evaluate(node => node.click());
    await page.locator('#sections a[data-section="linear"]').evaluate(node => node.click());
    await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).state), { intervals: [50] }).toBe('ended');
    await page.evaluate(() => window.wcLinear.refresh()); await capture('ended-phone');
  } finally { await context.close(); }
});

test('a hidden section sends no checks and catches up when visible', async ({ page }) => {
  await page.clock.install(); await open(page);
  let checks = 0;
  page.on('request', request => { if (request.url().endsWith('/settings/linear/check')) checks++; });
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.runFor(120000);
  expect(checks).toBe(0);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => checks, { intervals: [50] }).toBe(1);
});

test('an unfinished attempt is explained on returning to Settings', async ({ page, context }) => {
  await open(page); await register(page);
  const held = fake.hold('authorize');
  try {
    await page.getByRole('button', { name: 'Sign in', exact: true }).click({ noWaitAfter: true });
    await held.waitUntilHeld;
    const second = await context.newPage();
    await second.goto(`${server.url}/app/settings#linear`);
    await expect(second.getByText("Sign-in isn't finished. If Linear says a workspace admin has to approve the app, ask one, then sign in again.")).toBeVisible();
    await second.close();
  } finally { held.release(); }
  await expect(page.getByText('Example Person')).toBeVisible();
});

test('confirmation displays the waiting count and asks again if it grows', async ({ page }) => {
  const person = { id: '11111111-1111-4111-8111-111111111111', name: 'Example Person' };
  const workspace = { id: '22222222-2222-4222-8222-222222222222', name: 'Example Workspace', urlKey: 'example' };
  fake.identity(person, workspace);
  const { stateDir, root, port } = server;
  const entries = [1, 2].map(n => ({ key: `invented-${n}`, id: `entry-${n}`, op: 'createComment', owner: { person_id: person.id, workspace_id: workspace.id }, status: 'waiting' }));
  const writes = path.join(stateDir, 'linear', 'writes.json');
  await server.stop(); await fs.mkdir(path.dirname(writes), { recursive: true });
  await fs.writeFile(writes, JSON.stringify({ version: 1, entries: entries.slice(0, 1) }));
  server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } });
  await open(page); await register(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Example Person')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText(/1 post is still waiting/)).toBeVisible();
  await server.stop(); await fs.writeFile(writes, JSON.stringify({ version: 1, entries }));
  server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } });
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText(/2 posts are still waiting/)).toBeVisible();
  await expect(page.getByText(/number of waiting posts changed/)).toBeVisible();
  expect(fake.requests('revoke')).toHaveLength(0);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  expect(fake.requests('revoke')).toHaveLength(1);
});

test('another account is refused while the earlier account has waiting posts', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const person = { id: '11111111-1111-4111-8111-111111111111', name: 'Earlier Person' };
  const workspace = { id: '22222222-2222-4222-8222-222222222222', name: 'Earlier Workspace', urlKey: 'earlier' };
  fake.identity(person, workspace);
  const { stateDir, root, port } = server; await server.stop();
  const dir = path.join(stateDir, 'linear'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'writes.json'), JSON.stringify({ version: 1, entries: [{ key: 'invented', id: 'entry', op: 'createComment', owner: { person_id: person.id, workspace_id: workspace.id }, status: 'waiting' }] }));
  server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_CHECK_GAP_MS: '0' } });
  await open(page); await register(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Earlier Person', { exact: true })).toBeVisible();
  fake.revokeAll();
  await page.evaluate(async () => { await fetch('/wheelchair/api/settings/linear/check', { method: 'POST' }); });
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).state), { intervals: [50] }).toBe('ended');
  await page.evaluate(() => window.wcLinear.refresh());
  fake.identity({ id: '33333333-3333-4333-8333-333333333333', name: 'New Person' }, { id: '44444444-4444-4444-8444-444444444444', name: 'New Workspace', urlKey: 'new' });
  await page.getByRole('button', { name: 'Reconnect' }).click();
  const notice = page.getByRole('status').filter({ hasText: 'New Person' });
  await expect(notice).toContainText('New Workspace');
  await expect(notice).toContainText('Earlier Person');
  await expect(notice).toContainText('Earlier Workspace');
  await expect(notice).toContainText('1 post is still waiting');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('a failed exchange asks the person to start again', async ({ page }) => {
  await open(page); await register(page); fake.fail('token', { status: 500 });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Sign-in could not be completed. Please start again.')).toBeVisible();
  expect(fake.requests('token')).toHaveLength(1);
});

test('a temporary connection failure shows Linear is unreachable', async ({ page }) => {
  await open(page); await register(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Example Person')).toBeVisible();
  fake.fail('Viewer', { status: 503 });
  await page.evaluate(async () => { await fetch('/wheelchair/api/settings/linear/check', { method: 'POST' }); });
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).state), { intervals: [50] }).toBe('trouble');
  await page.evaluate(() => window.wcLinear.refresh());
  await expect(page.getByText('● Linear is unreachable')).toBeVisible();
});

test('unreadable sign-in without a client ID offers entry and sign-out', async ({ page }) => {
  const { stateDir, root, port } = server; await server.stop();
  const dir = path.join(stateDir, 'linear'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'signin.json'), '{');
  server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } });
  await page.goto(`${server.url}/app/settings?token=${server.token}#linear`);
  await expect(page.getByText('● Sign-in ended')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Change client ID' }).click();
  await expect(page.getByLabel('Client ID')).toBeVisible();
});

test('capture sign-out with three waiting posts', async ({ page }) => {
  test.skip(!process.env.WC_LINEAR_CAPTURES, 'manual visual comparison');
  await page.setViewportSize({ width: 390, height: 844 });
  const person = { id: '11111111-1111-4111-8111-111111111111', name: 'Example Person' };
  const workspace = { id: '22222222-2222-4222-8222-222222222222', name: 'Example Workspace', urlKey: 'example' };
  fake.identity(person, workspace);
  const { stateDir, root, port } = server; await server.stop();
  const dir = path.join(stateDir, 'linear'); await fs.mkdir(dir, { recursive: true });
  const entries = [1, 2, 3].map(n => ({ key: `invented-${n}`, id: `entry-${n}`, op: 'createComment', owner: { person_id: person.id, workspace_id: workspace.id }, status: 'waiting' }));
  await fs.writeFile(path.join(dir, 'writes.json'), JSON.stringify({ version: 1, entries }));
  server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } });
  await open(page); await register(page); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Example Person')).toBeVisible();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText(/3 posts are still waiting/)).toBeVisible();
  await page.screenshot({ path: path.join(process.env.WC_LINEAR_CAPTURES, 'signout-phone.png') });
});
