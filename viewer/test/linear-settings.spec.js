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
  await thread(ctx, { project }); await signIn(page, ctx);
});
test.afterEach(async () => { await close(ctx); await fake.close(); });
async function connect(page) {
  await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(project)}&tab=settings`);
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Example Workspace');
}
async function settings(page) { await page.goto(`${ctx.server.url}/app/settings#linear`); await expect(page.getByRole('heading', { name: 'Signed-in workspaces' })).toBeVisible(); }
test('workspace list shows its project and signs out', async ({ page }) => {
  await settings(page); await expect(page.getByText("No workspaces yet. To sign in, open a project's settings.")).toBeVisible();
  await connect(page); await settings(page);
  const row = page.locator('.linear-row'); await expect(row).toContainText('Example Person'); await expect(row).toContainText('Projects: harbor');
  await row.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(row.getByText('harbor will lose their connection to this workspace.')).toBeVisible();
  await row.locator('.linear-confirm').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText('No workspaces yet.', { exact: false })).toBeVisible();
});
test('sign-out asks again when the project list changes', async ({ page }) => {
  await connect(page); await settings(page);
  const row = page.locator('.linear-row'); await row.getByRole('button', { name: 'Sign out', exact: true }).click();
  const result = await page.evaluate(async () => {
    const list = await (await fetch('/wheelchair/api/settings/linear')).json();
    return (await fetch('/wheelchair/api/settings/linear/project', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: { machine: 'hub', path: '/tmp/atlas' }, from: null, workspace_id: list.workspaces[0].id, waiting: 0 }) })).status;
  });
  expect(result).toBe(200);
  await row.locator('.linear-confirm').getByRole('button', { name: 'Sign out' }).click();
  await expect(row).toContainText('This changed while you were looking. Check it and confirm again.');
  await expect(row.locator('.linear-confirm')).toContainText('atlas'); expect(fake.requests('revoke')).toHaveLength(0);
  await row.locator('.linear-confirm').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText('No workspaces yet.', { exact: false })).toBeVisible();
});
test('failed revoke explains how to remove the workspace in Linear', async ({ page }) => {
  await connect(page); await settings(page); fake.fail('revoke', { status: 500 });
  const row = page.locator('.linear-row'); await row.getByRole('button', { name: 'Sign out', exact: true }).click();
  await row.locator('.linear-confirm').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText(/no longer has access to Example Workspace/)).toBeVisible();
});
test('checks run while the Linear category is open and stop after leaving', async ({ page }) => {
  await connect(page); await page.clock.install(); let checks = 0;
  page.on('request', req => { if (req.url().endsWith('/settings/linear/check')) checks++; });
  await settings(page); await expect.poll(() => checks, { intervals: [50] }).toBeGreaterThan(0);
  const initial = checks; await page.clock.runFor(60000); await expect.poll(() => checks, { intervals: [50] }).toBeGreaterThan(initial);
  await page.goto(`${ctx.server.url}/app/settings#you`); const stopped = checks; await page.clock.runFor(120000); expect(checks).toBe(stopped);
});

test('an unknown return shows start again once', async ({ page, context }) => {
  await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(project)}&tab=settings`);
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click(); await page.getByLabel('Client ID').fill('invented-client');
  const held = fake.hold('authorize');
  try {
    await page.getByRole('button', { name: 'Sign in', exact: true }).click({ noWaitAfter: true }); await held.waitUntilHeld;
    const second = await context.newPage(); await second.goto(`${ctx.server.url}/app/settings#linear`);
    const status = await second.evaluate(async () => (await fetch('/wheelchair/api/settings/linear/sign-in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: { machine: 'hub', path: '/tmp/other' }, client_id: 'invented-client', from: null, waiting: 0 }) })).status);
    expect(status).toBe(200); await second.close();
  } finally { held.release(); }
  await expect(page).toHaveURL(/\/app\/settings#linear$/);
  await expect(page.getByText('Sign-in could not be completed. Please start again.')).toBeVisible();
  await page.reload(); await expect(page.getByText('Sign-in could not be completed. Please start again.')).toHaveCount(0);
});

test('a workspace can be unreachable and then ended', async ({ page }) => {
  await connect(page); await settings(page); fake.fail('Viewer', { status: 503 });
  await page.evaluate(async () => { const list = await (await fetch('/wheelchair/api/settings/linear')).json(); await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: list.workspaces[0].id }) }); });
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).workspaces[0].state), { intervals: [50] }).toBe('trouble');
  await page.evaluate(() => window.wcLinear.refresh()); await expect(page.getByText('● Linear is unreachable')).toBeVisible();
  fake.revokeAll(); await page.evaluate(async () => { const list = await (await fetch('/wheelchair/api/settings/linear')).json(); await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: list.workspaces[0].id }) }); });
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).workspaces[0].state), { intervals: [50] }).toBe('ended');
  await page.evaluate(() => window.wcLinear.refresh()); await expect(page.getByRole('button', { name: 'Reconnect' })).toBeVisible();
});

test('a held action in one workspace leaves the other row usable', async ({ page }) => {
  await connect(page); const other = fake.workspace({ name: 'Meadow Works', clientId: 'meadow-client' });
  await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=%2Ftmp%2Fother&tab=settings`);
  await page.getByRole('button', { name: 'Sign in to another workspace' }).click(); fake.approveIn(other);
  await page.getByLabel('Client ID').fill('meadow-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Meadow Works'); await settings(page);
  const first = page.locator('.linear-row').filter({ hasText: 'Example Workspace' }), second = page.locator('.linear-row').filter({ hasText: 'Meadow Works' });
  await first.getByRole('button', { name: 'Sign out', exact: true }).click(); const held = fake.hold('revoke');
  try {
    await first.locator('.linear-confirm').getByRole('button', { name: 'Sign out' }).click(); await held.waitUntilHeld;
    await expect(second.getByRole('button', { name: 'Sign out' })).toBeEnabled(); await second.getByRole('button', { name: 'Sign out' }).click();
    await expect(second.getByRole('button', { name: 'Cancel' })).toBeFocused(); await page.evaluate(() => window.wcLinear.refresh());
    await expect(second.getByRole('button', { name: 'Cancel' })).toBeFocused(); await second.getByRole('button', { name: 'Cancel' }).click();
  } finally { held.release(); }
  await expect(page.locator('.linear-row').filter({ hasText: 'Example Workspace' })).toHaveCount(0);
});

test('unreadable workspace offers a client ID on reconnect', async ({ page }) => {
  const fs = require('node:fs/promises'), path = require('node:path'), { startServer } = require('./helpers/server');
  const { stateDir, root, port } = ctx.server; await ctx.server.stop();
  const dir = path.join(stateDir, 'linear', 'workspaces', 'unreadable'); await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, 'signin.json'), '{');
  ctx.server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } });
  await settings(page); const row = page.locator('.linear-row'); await expect(row).toContainText('● Sign-in ended');
  await row.getByRole('button', { name: 'Reconnect' }).click(); const input = row.getByLabel('Client ID'); await input.fill('partly-typed'); await input.evaluate(el => el.setSelectionRange(2, 6));
  await page.evaluate(() => window.wcLinear.refresh()); await expect(input).toHaveValue('partly-typed'); await expect(input).toBeFocused();
  expect(await input.evaluate(el => [el.selectionStart, el.selectionEnd])).toEqual([2, 6]);
});

test.describe('return retry', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a failed return can be retried without exposing its address', async ({ page }) => {
    await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(project)}&tab=settings`);
    await page.getByRole('button', { name: 'Sign in to a workspace' }).click(); await page.getByLabel('Client ID').fill('invented-client');
    await page.route('**/wheelchair/api/settings/linear/return', route => route.fulfill({ status: 503, body: 'unavailable' }));
    await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    await expect(page).toHaveURL(/\/app\/linear-return$/); await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.getByRole('button', { name: 'Try again' }).click(); await expect(page.locator('#project-linear')).toContainText('Example Workspace');
    expect(fake.requests('token')).toHaveLength(1);
  });
});

test('a changed return address is recorded for its workspace', async ({ page }) => {
  const { startServer } = require('./helpers/server'); await connect(page);
  const { stateDir, root, port } = ctx.server; await ctx.server.stop();
  ctx.server = await startServer({ stateDir, cacheRoot: root, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } }); expect(ctx.server.port).not.toBe(port);
  await page.goto(`${ctx.server.url}/app/settings?token=${ctx.server.token}#linear`);
  const row = page.locator('.linear-row'); await expect(row).toContainText('Add this return address in Linear:');
  await row.getByRole('button', { name: 'I added it' }).click(); await expect(row.getByText(/Add this return address/)).toHaveCount(0);
  await page.reload(); await expect(page.getByText(/Add this return address/)).toHaveCount(0);
});

test('hidden settings sends no checks and checks when shown', async ({ page }) => {
  await connect(page); await page.clock.install(); await settings(page); let checks = 0;
  page.on('request', req => { if (req.url().endsWith('/settings/linear/check')) checks++; });
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' }); document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.runFor(120000); expect(checks).toBe(0);
  await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' }); document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => checks, { intervals: [50] }).toBe(1);
});

test('sign-out names disconnected projects and reconfirms waiting posts', async ({ page }) => {
  const fs = require('node:fs/promises'), path = require('node:path'), { startServer } = require('./helpers/server');
  await connect(page); await settings(page);
  const workspace = await page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).workspaces[0]);
  const result = await page.evaluate(async id => (await fetch('/wheelchair/api/settings/linear/project', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: { machine: 'hub', path: '/var/harbor' }, from: null, workspace_id: id, waiting: 0 }) })).status, workspace.id); expect(result).toBe(200);
  const { stateDir, root, port } = ctx.server, dir = path.join(stateDir, 'linear', 'workspaces', workspace.id);
  const record = JSON.parse(await fs.readFile(path.join(dir, 'signin.json'), 'utf8'));
  const entries = [1, 2].map(n => ({ key: `pending-${n}`, id: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`, op: 'createIssue', project: JSON.stringify(['hub', project]), owner: { workspace_id: workspace.id, person_id: record.person.id }, status: 'waiting', input: { team_id: 'team', title: 'Pending' } }));
  async function restart(count) {
    await ctx.server.stop(); const file = path.join(stateDir, 'settings.json'), value = JSON.parse(await fs.readFile(file, 'utf8'));
    value.disconnected_projects = [{ machine: 'hub', path: '/var/harbor' }]; await fs.writeFile(file, JSON.stringify(value));
    await fs.writeFile(path.join(dir, 'writes.json'), JSON.stringify({ version: 1, entries: entries.slice(0, count), holdUntil: Date.now() + 3600000 }));
    ctx.server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } });
  }
  await restart(1); await page.reload(); const row = page.locator('.linear-row');
  await expect(row).toContainText('Projects: harbor'); await row.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(row).toContainText('harbor (hub) (disconnected)'); await expect(row).toContainText('1 post is still waiting');
  await restart(2); await row.locator('.linear-confirm').getByRole('button', { name: 'Sign out' }).click();
  await expect(row).toContainText('This changed while you were looking. Check it and confirm again.'); await expect(row).toContainText('2 posts are still waiting');
  await row.locator('.linear-confirm').getByRole('button', { name: 'Sign out' }).click(); await expect(page.getByText('No workspaces yet.', { exact: false })).toBeVisible();
});

test.describe('focus after a failed action', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('an action completing later does not steal focus from another control', async ({ page }) => {
    await connect(page); await settings(page); const row = page.locator('.linear-row');
    await row.getByRole('button', { name: 'Sign out', exact: true }).click();
    let release, arrive; const held = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { arrive = resolve; });
    await page.route('**/settings/linear/sign-out', async route => { arrive(); await held; await route.fulfill({ status: 503, json: { detail: 'Could not reach the hub.' } }); });
    try {
      await row.locator('.linear-confirm').getByRole('button', { name: 'Sign out' }).click(); await arrived;
      const link = page.getByRole('link', { name: /Settings/ }).first(); await link.focus(); release();
      await expect(page.getByText('Could not reach the hub.')).toBeVisible(); await expect(link).toBeFocused();
    } finally { release(); }
  });
});

test.describe('return destination', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('rejects normalized, external and non-Linear destinations', async ({ page }) => {
    let next = '';
    await page.route('**/wheelchair/api/settings/linear/return', route => route.fulfill({ json: { outcome: 'connected', next } }));
    for (const candidate of ['/wheelchair/app/x/../projects?machine=hub#linear', `${ctx.server.url}/app/projects#linear`, '//example.com/wheelchair/app/projects#linear', '/wheelchair/app/projects#other', '/wheelchair/app/settings?other=1#linear']) {
      next = candidate; await page.goto(`${ctx.server.url}/app/linear-return?state=invented&code=invented`);
      await expect(page).toHaveURL(/\/app\/settings#linear$/); await expect(page.getByRole('heading', { name: 'Signed-in workspaces' })).toBeVisible();
    }
  });
});

test('reconnect stays disabled until navigation starts', async ({ page }) => {
  await connect(page); await settings(page); fake.revokeAll();
  await page.evaluate(async () => { const list = await (await fetch('/wheelchair/api/settings/linear')).json(); await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: list.workspaces[0].id }) }); });
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).workspaces[0].state), { intervals: [50] }).toBe('ended');
  await page.evaluate(() => window.wcLinear.refresh()); await page.getByRole('button', { name: 'Reconnect' }).waitFor();
  await page.evaluate(() => window.addEventListener('pagehide', () => { sessionStorage.setItem('linear-reconnect-disabled', String(document.querySelector('[data-key$=":reconnect"]').disabled)); }, { once: true }));
  fake.fail('authorize', { status: 200, body: { waiting: true } }); await page.getByRole('button', { name: 'Reconnect' }).click();
  await expect(page).toHaveURL(/authorize/); await page.goBack(); expect(await page.evaluate(() => sessionStorage.getItem('linear-reconnect-disabled'))).toBe('true');
});

test.describe('reads across actions', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a read overtaken by a failed action is discarded and can be retried', async ({ page }) => {
    await connect(page); await settings(page); const row = page.locator('.linear-row');
    let release, arrive; const held = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { arrive = resolve; });
    await page.route('**/wheelchair/api/settings/linear', async route => { const response = await route.fetch(); arrive(); await held; await route.fulfill({ response }); });
    await page.route('**/wheelchair/api/settings/linear/sign-out', route => route.fulfill({ status: 503, json: { detail: 'Could not reach the hub.' } }));
    try {
      await page.evaluate(() => { window.linearPending = window.wcLinear.refresh(); }); await arrived;
      await row.getByRole('button', { name: 'Sign out', exact: true }).click(); await row.locator('.linear-confirm').getByRole('button', { name: 'Sign out' }).click();
      await expect(row).toContainText('Could not reach the hub.'); release(); expect(await page.evaluate(() => window.linearPending)).toBe(false);
      await page.unroute('**/wheelchair/api/settings/linear'); expect(await page.evaluate(() => window.wcLinear.refresh())).toBe(true);
    } finally { release(); }
  });
});

test('leaving Linear clears a failed revoke message', async ({ page }) => {
  await connect(page); await settings(page); fake.fail('revoke', { status: 500 });
  const row = page.locator('.linear-row'); await row.getByRole('button', { name: 'Sign out', exact: true }).click();
  await row.locator('.linear-confirm').getByRole('button', { name: 'Sign out' }).click(); await expect(page.getByText(/no longer has access to Example Workspace/)).toBeVisible();
  await page.goto(`${ctx.server.url}/app/settings#you`); await page.goto(`${ctx.server.url}/app/settings#linear`);
  await expect(page.getByText('No workspaces yet.', { exact: false })).toBeVisible(); await expect(page.getByText(/no longer has access to Example Workspace/)).toHaveCount(0);
});

test.describe('overlapping workspace reads', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a later workspace read wins when the earlier answer arrives last', async ({ page }) => {
    await connect(page); await settings(page);
    let release, arrive; const held = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { arrive = resolve; }); let first = true;
    await page.route('**/wheelchair/api/settings/linear', async route => { const response = await route.fetch(); if (first) { first = false; arrive(); await held; } await route.fulfill({ response }); });
    try {
      await page.evaluate(() => { window.linearPending = window.wcLinear.refresh(); }); await arrived;
      const id = await page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).workspaces[0].id);
      await page.evaluate(async workspace_id => { await fetch('/wheelchair/api/settings/linear/sign-out', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id, waiting: 0, projects: [JSON.stringify(['hub', '/tmp/harbor'])] }) }); }, id);
      expect(await page.evaluate(() => window.wcLinear.refresh())).toBe(true); await expect(page.getByText('No workspaces yet.', { exact: false })).toBeVisible();
      release(); expect(await page.evaluate(() => window.linearPending)).toBe(false); await expect(page.getByText('No workspaces yet.', { exact: false })).toBeVisible();
    } finally { release(); }
  });
  test('a successful read clears an initial hub error', async ({ page }) => {
    let fail = true;
    await page.route('**/wheelchair/api/settings/linear', route => { if (fail) { fail = false; return route.fulfill({ status: 503, json: { detail: 'Could not reach the hub.' } }); } return route.continue(); });
    await settings(page); await expect(page.getByText('Could not reach the hub.')).toBeVisible();
    expect(await page.evaluate(() => window.wcLinear.refresh())).toBe(true); await expect(page.getByText('Could not reach the hub.')).toHaveCount(0);
    await expect(page.getByText('No workspaces yet.', { exact: false })).toBeVisible();
  });
});
