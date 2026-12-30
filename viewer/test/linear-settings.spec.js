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
const waitingEntry = (person, workspace, n) => ({ key: `invented-${n}`, id: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`, op: 'createComment', issueId: '44444444-4444-4444-8444-444444444444', input: { body: 'Invented post\n\nWritten by an agent in Wheelchair.' }, owner: { person_id: person.id, workspace_id: workspace.id }, status: 'waiting', retryAt: 0, backoff: 5000 });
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
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).state), { intervals: [50] }).toBe('ended');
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
  let port, failReturn = true;
  const proxy = https.createServer({ key: await fs.readFile(key), cert: await fs.readFile(cert) }, (req, res) => {
    if (req.url === '/wheelchair/api/settings/linear/return' && failReturn) { failReturn = false; res.writeHead(502); res.end('Proxy unavailable'); return; }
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
    await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    expect(page.url()).toBe(`${origin}/wheelchair/app/linear-return`);
    await page.getByRole('button', { name: 'Try again' }).click();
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
  fake.fail('CreateComment', { status: 503, times: 10000 });
  const { stateDir, root, port } = server;
  const entries = [1, 2].map(n => waitingEntry(person, workspace, n));
  const writes = path.join(stateDir, 'linear', 'writes.json');
  await server.stop(); await fs.mkdir(path.dirname(writes), { recursive: true });
  await fs.writeFile(writes, JSON.stringify({ version: 1, entries: entries.slice(0, 1) }));
  server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_TICK_MS: '50' } });
  await open(page); await register(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Example Person')).toBeVisible();
  await expect.poll(() => fake.requests('CreateComment').length, { intervals: [50] }).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText('1 post is still waiting to go to Linear. Signing out drops it.', { exact: true })).toBeVisible();
  await server.stop(); await fs.writeFile(writes, JSON.stringify({ version: 1, entries }));
  server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_TICK_MS: '50' } });
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText('2 posts are still waiting to go to Linear. Signing out drops them.', { exact: true })).toBeVisible();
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
  fake.fail('CreateComment', { status: 503, times: 10000 });
  const { stateDir, root, port } = server; await server.stop();
  const dir = path.join(stateDir, 'linear'); await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'writes.json'), JSON.stringify({ version: 1, entries: [waitingEntry(person, workspace, 1)] }));
  server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_CHECK_GAP_MS: '0', WHEELCHAIR_LINEAR_TICK_MS: '50' } });
  await open(page); await register(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Earlier Person', { exact: true })).toBeVisible();
  await expect.poll(() => fake.requests('CreateComment').length, { intervals: [50] }).toBeGreaterThan(0);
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
  await expect(page.getByLabel('Client ID')).toBeVisible();
  await expect(page.getByText('Reconnect to let wheelchair use Linear again.')).toHaveCount(0);
});


test.describe('controls and transient state', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('Enter twice cancels confirmation; failed sign-out restores its button focus', async ({ page }) => {
    await open(page); await register(page);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Example Person')).toBeVisible();
    const signout = page.getByRole('button', { name: 'Sign out', exact: true });
    await signout.focus(); await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toBeFocused();
    await expect(page.getByText(/still waiting to go to Linear/)).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(page.getByText('Sign out of Linear?')).toHaveCount(0);
    await expect(signout).toBeFocused();
    expect(fake.requests('revoke')).toHaveLength(0);
    await signout.click();
    await page.route('**/api/settings/linear/sign-out', route => route.abort());
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeFocused();
  });

  test('registration keeps a failed draft, clears on Cancel, and Enter saves', async ({ page }) => {
    await open(page);
    await page.getByLabel('Client ID').fill('invented-client');
    await page.route('**/api/settings/linear/registration', route => route.abort());
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    await expect(page.getByLabel('Client ID')).toHaveValue('invented-client');
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeFocused();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.getByLabel('Client ID').press('Enter');
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Change client ID' }).click();
    await page.getByLabel('Client ID').fill('abandoned');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: 'Change client ID' }).click();
    await expect(page.getByLabel('Client ID')).toHaveValue('');
    await page.getByLabel('Client ID').fill('also abandoned');
    await page.locator('#sections a[data-section="threads"]').evaluate(node => node.click());
    await page.locator('#sections a[data-section="linear"]').evaluate(node => node.click());
    await expect(page.getByRole('button', { name: 'Change client ID' })).toBeVisible();
    await page.getByRole('button', { name: 'Change client ID' }).click();
    await expect(page.getByLabel('Client ID')).toHaveValue('');
  });

  test('a good read clears an initial read error', async ({ page }) => {
    await page.route('**/api/settings/linear', route => route.abort());
    await page.goto(`${server.url}/app/settings?token=${server.token}#linear`);
    await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.evaluate(() => window.wcLinear.refresh());
    await expect(page.getByRole('heading', { name: 'Set up Linear' })).toBeVisible();
    await expect(page.getByText('Could not reach the hub.')).toHaveCount(0);
  });

  test('confirmation survives a revision refresh and closes after outside sign-out', async ({ page }) => {
    await page.clock.install(); await open(page); await register(page);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Example Person')).toBeVisible();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    fake.fail('Viewer', { status: 503 });
    await page.evaluate(async () => { await fetch('/wheelchair/api/settings/linear/check', { method: 'POST' }); });
    await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).state), { intervals: [50] }).toBe('trouble');
    await page.clock.runFor(5000);
    await expect(page.getByText('● Linear is unreachable')).toBeVisible();
    await expect(page.getByText('Sign out of Linear?')).toBeVisible();
    await page.evaluate(async () => { await fetch('/wheelchair/api/settings/linear/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ waiting: 0 }) }); });
    await page.clock.runFor(5000);
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await expect(page.getByText('Sign out of Linear?')).toHaveCount(0);
  });

  test('revoke message clears when a new sign-in starts', async ({ page }) => {
    await open(page); await register(page); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText('Example Person')).toBeVisible();
    fake.fail('revoke', { status: 500 });
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByText(/Wheelchair no longer has access/)).toBeVisible();
    let release; const held = new Promise(resolve => { release = resolve; });
    await page.route('**/api/settings/linear/sign-in', async route => { await held; await route.abort(); });
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText(/Wheelchair no longer has access/)).toHaveCount(0);
    release();
    await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
  });
});

test('a status read overtaken by a failed action is retried by the revision poll', async ({ browser }) => {
  const root = await makeDir('linear-stale-');
  const key = path.join(root, 'key.pem'), cert = path.join(root, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  let port, hold = false, failAction = false, release, arrived;
  const held = new Promise(resolve => { arrived = resolve; });
  const proxy = https.createServer({ key: await fs.readFile(key), cert: await fs.readFile(cert) }, (req, res) => {
    if (failAction && req.method === 'PUT' && req.url.endsWith('/settings/linear/registration')) { failAction = false; res.writeHead(503); res.end(); return; }
    const upstream = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: req.headers }, reply => {
      if (hold && req.method === 'GET' && req.url.endsWith('/settings/linear')) {
        hold = false; release = () => { res.writeHead(reply.statusCode, reply.headers); reply.pipe(res); }; arrived();
      } else { res.writeHead(reply.statusCode, reply.headers); reply.pipe(res); }
    });
    upstream.on('error', () => res.destroy()); req.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  const origin = `https://127.0.0.1:${proxy.address().port}`;
  await fs.writeFile(path.join(root, '.serving'), JSON.stringify({ serve: true, origin }));
  const hub = await startServer({ cacheRoot: root, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } }); port = hub.port;
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
    const page = await context.newPage(); await page.clock.install();
    await page.goto(`${origin}/wheelchair/app/settings?token=${hub.token}#linear`);
    await expect(page.getByLabel('Client ID')).toBeVisible();
    await page.getByLabel('Client ID').fill('draft-client');
    await page.evaluate(async () => { await fetch('/wheelchair/api/settings/linear/registration', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_id: 'outside-client' }) }); });
    hold = true; await page.clock.runFor(5000); await held;
    failAction = true; await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    release(); release = null;
    await page.clock.runFor(5000);
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  } finally { if (release) release(); await context.close(); await hub.stop(); await new Promise(resolve => proxy.close(resolve)); }
});


test('persisted pageshow re-enables sign-in after navigation starts', async ({ page }) => {
  await open(page); await register(page);
  await page.evaluate(() => window.addEventListener('pagehide', () => {
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    sessionStorage.setItem('test-pageshow', document.querySelector('[data-key="Sign in"]').disabled ? 'disabled' : 'enabled');
  }, { once: true }));
  fake.fail('authorize', { status: 200, body: { waiting: true } });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/authorize/);
  await page.goBack();
  expect(await page.evaluate(() => sessionStorage.getItem('test-pageshow'))).toBe('enabled');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled();
});


test('an outside sign-in closes client ID editing', async ({ page, context }) => {
  await open(page); await register(page);
  await page.getByRole('button', { name: 'Change client ID' }).click();
  await page.getByLabel('Client ID').fill('unfinished draft');
  const second = await context.newPage();
  try {
    await second.goto(`${server.url}/app/settings#linear`);
    await second.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(second.getByText('Example Person')).toBeVisible();
    await page.evaluate(() => window.wcLinear.refresh());
    await expect(page.getByText('Example Person')).toBeVisible();
    await expect(page.getByLabel('Client ID')).toHaveCount(0);
  } finally { await second.close(); }
});

test.describe('leaving and returning', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('registration link keeps focus and leaving clears a failed action', async ({ page }) => {
    await open(page);
    const link = page.getByRole('link', { name: /Open the prefilled Linear app form/ });
    await link.focus(); await page.evaluate(() => window.wcLinear.refresh());
    await expect(link).toBeFocused();
    await page.getByLabel('Client ID').fill('abandoned');
    await page.route('**/api/settings/linear/registration', route => route.abort());
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    await page.locator('#sections a[data-section="threads"]').evaluate(node => node.click());
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.locator('#sections a[data-section="linear"]').evaluate(node => node.click());
    await expect(page.getByLabel('Client ID')).toHaveValue('');
    await expect(page.getByText('Could not reach the hub.')).toHaveCount(0);
  });
});

test('revoke message clears after an outside sign-in and on leaving', async ({ page, context }) => {
  await open(page); await register(page);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByText('Example Person')).toBeVisible();
  const failRevoke = async () => {
    fake.fail('revoke', { status: 500 });
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByText(/Wheelchair no longer has access/)).toBeVisible();
  };
  await failRevoke();
  const second = await context.newPage();
  try {
    await second.goto(`${server.url}/app/settings#linear`);
    await second.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(second.getByText('Example Person')).toBeVisible();
    await page.evaluate(() => window.wcLinear.refresh());
    await expect(page.getByText('Example Person')).toBeVisible();
    await expect(page.getByText(/Wheelchair no longer has access/)).toHaveCount(0);
  } finally { await second.close(); }
  await failRevoke();
  await page.locator('#sections a[data-section="threads"]').evaluate(node => node.click());
  await page.locator('#sections a[data-section="linear"]').evaluate(node => node.click());
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByText(/Wheelchair no longer has access/)).toHaveCount(0);
});

test.describe('settings response and transient regressions', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  const connected = { state: 'connected', person: { name: 'Example Person' }, workspace: { name: 'Example Workspace' }, waiting_writes: 0, client_id: 'invented-client' };
  const signedOut = { state: 'signed-out', client_id: 'invented-client' };

  for (const [label, status, body] of [['non-JSON success', 200, 'proxy'], ['proxy failure', 503, '{}']]) {
    test(label + ' shows the hub error on first load', async ({ page }) => {
      await page.route('**/api/settings/linear', route => route.fulfill({ status, body }));
      await page.goto(`${server.url}/app/settings?token=${server.token}#linear`);
      await expect(page.getByText('Could not reach the hub.')).toBeVisible();
      await expect(page.getByText('Loading Linear settings…')).toHaveCount(0);
      await expect(page.getByText('● Sign-in ended')).toHaveCount(0);
    });
  }

  test('changed address omits null and places action error below its button', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route('**/api/settings/linear', route => route.fulfill({ json: { ...signedOut, address_changed: { missing: ['http://127.0.0.1:12345/example'] } } }));
    await page.route('**/api/settings/linear/registration', route => route.fulfill({ status: 503, body: '{}' }));
    await page.goto(`${server.url}/app/settings?token=${server.token}#linear`);
    await expect(page.getByRole('button', { name: 'I added it' })).toBeVisible();
    await expect(page.locator('.linear-box')).not.toContainText('null');
    await page.getByRole('button', { name: 'I added it' }).click();
    await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    const order = await page.locator('.linear-box').evaluate(box => [...box.children].map(node => node.textContent));
    expect(order.findIndex(text => text === 'Could not reach the hub.')).toBeGreaterThan(order.findIndex(text => text === 'I added it'));
  });

  test('cancel restores opener and expired focus wish cannot steal focus', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    let current = connected;
    await page.route('**/api/settings/linear', route => route.fulfill({ json: current }));
    await page.goto(`${server.url}/app/settings?token=${server.token}#linear`);
    const opener = page.getByRole('button', { name: 'Sign out', exact: true });
    await expect(opener).toBeVisible();
    await opener.click(); await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(opener).toBeFocused();
    await opener.click();
    await page.route('**/api/settings/linear/sign-out', route => route.fulfill({ json: { status: signedOut, revoked: true } }));
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
    await expect(signIn).toBeVisible();
    await page.evaluate(() => { const input = document.createElement('input'); input.id = 'outside-focus'; document.body.append(input); input.focus(); });
    const outside = page.locator('#outside-focus'); current = connected;
    await page.evaluate(() => window.wcLinear.refresh());
    await expect(outside).toBeFocused();
  });

  test('leaving the section closes confirmation', async ({ page }) => {
    await page.route('**/api/settings/linear', route => route.fulfill({ json: connected }));
    await page.goto(`${server.url}/app/settings?token=${server.token}#linear`);
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByText('Sign out of Linear?')).toBeVisible();
    await page.locator('#sections a[data-section="threads"]').evaluate(node => node.click());
    await page.locator('#sections a[data-section="linear"]').evaluate(node => node.click());
    await expect(page.getByText('Sign out of Linear?')).toHaveCount(0);
  });

  test('next action clears the previous error while pending', async ({ page }) => {
    await open(page);
    await page.route('**/api/settings/linear/registration', route => route.abort());
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    let release; const held = new Promise(resolve => { release = resolve; });
    await page.route('**/api/settings/linear/registration', async route => { await held; await route.abort(); });
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByText('Could not reach the hub.')).toHaveCount(0);
    release();
  });

  test('newer status wins when an older read answers last', async ({ page }) => {
    await page.route('**/api/settings/linear', route => route.fulfill({ json: signedOut }));
    await page.goto(`${server.url}/app/settings?token=${server.token}#linear`);
    await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    let release, arrived; const held = new Promise(resolve => { release = resolve; });
    const arrival = new Promise(resolve => { arrived = resolve; }); let reads = 0;
    await page.route('**/api/settings/linear', async route => {
      if (++reads === 1) { arrived(); await held; await route.fulfill({ json: signedOut }); }
      else await route.fulfill({ json: connected });
    });
    const old = page.evaluate(() => window.wcLinear.refresh());
    await arrival; await page.evaluate(() => window.wcLinear.refresh());
    await expect(page.getByText('Example Person')).toBeVisible();
    release(); await old;
    await expect(page.getByText('Example Person')).toBeVisible();
  });

  test('expired focus wish does not return when the control reappears', async ({ page }) => {
    await open(page);
    await page.getByLabel('Client ID').fill('invented-client');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Change client ID' })).toBeVisible();
    await page.evaluate(() => { const input = document.createElement('input'); input.id = 'outside-focus'; document.body.append(input); input.focus(); });
    await page.getByRole('button', { name: 'Change client ID' }).evaluate(node => node.click());
    await expect(page.locator('#outside-focus')).toBeFocused();
  });

  test('sign in remains disabled after the hub answers until navigation', async ({ page }) => {
    await open(page); await register(page);
    await page.evaluate(() => window.addEventListener('pagehide', () => {
      sessionStorage.setItem('disabled-before-leaving', String(document.querySelector('[data-key="Sign in"]').disabled));
    }, { once: true }));
    fake.fail('authorize', { status: 200, body: { waiting: true } });
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page).toHaveURL(/authorize/);
    await page.goBack();
    expect(await page.evaluate(() => sessionStorage.getItem('disabled-before-leaving'))).toBe('true');
  });
});
