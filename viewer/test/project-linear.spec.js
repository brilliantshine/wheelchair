'use strict';
const { test: base, expect } = require('@playwright/test');
const test = base.extend({ linearEnv: [{}, { option: true }] });
const { setup, close, thread } = require('./helpers/app');
const { signIn } = require('./helpers/app-threads-world');
const { startFakeLinear } = require('./helpers/linear');
let ctx, fake;
const project = '/tmp/harbor';
test.beforeEach(async ({ page, linearEnv }) => {
  fake = await startFakeLinear();
  ctx = await setup({ allowReset: true, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_CHECK_GAP_MS: '0', ...linearEnv } });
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
  await expect(page.locator('#project-linear')).toContainText('● Connected'); await expect(page.locator('#project-linear')).toContainText('Example Workspace');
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
  const refresh = page.waitForResponse(r => r.url().includes('/linear/project?') && new URL(r.url()).searchParams.get('path') === project);
  await page.clock.runFor(5100); await refresh;
  await expect(input).toBeFocused(); await expect(input).toHaveValue('partly-typed');
  expect(await input.evaluate(el => [el.selectionStart, el.selectionEnd])).toEqual([2, 6]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('stopping a project leaves its workspace signed in', async ({ page }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Example Workspace');
  await page.getByRole('button', { name: 'Stop using Linear here' }).click();
  await page.locator('#project-linear').getByRole('button', { name: 'Stop using Linear', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Choose a workspace');
  await page.goto(`${ctx.server.url}/app/settings#linear`);
  await expect(page.getByText('Not used by any project')).toBeVisible();
});

test('revoked workspace becomes ended and can reconnect', async ({ page }) => {
  await page.clock.install(); await open(page);
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('● Connected'); fake.revokeAll();
  await page.clock.runFor(60000);
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json()).workspace.state), { intervals: [50] }).toBe('ended');
  await page.clock.runFor(5000); await expect(page.locator('#project-linear')).toContainText('● Sign-in ended');
  await page.getByRole('button', { name: 'Reconnect' }).click(); await expect(page.locator('#project-linear')).toContainText('● Connected');
});

test('both pages check their workspaces and leaving project Settings stops its checks', async ({ page, context }) => {
  const first = fake.workspace({ name: 'Northstar Studio', clientId: 'northstar-client' });
  const other = fake.workspace({ name: 'Meadow Works', clientId: 'meadow-client' }); fake.approveIn(first);
  await page.clock.install(); await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('northstar-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Northstar Studio');
  const second = await context.newPage(); await second.goto(`${ctx.server.url}/app/projects?machine=hub&project=%2Ftmp%2Fother&tab=settings`);
  await second.getByRole('button', { name: 'Sign in to another workspace' }).click(); fake.approveIn(other);
  await second.getByLabel('Client ID').fill('meadow-client'); await second.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(second.locator('#project-linear')).toContainText('Meadow Works');
  await second.goto(`${ctx.server.url}/app/settings#linear`); await expect(second.locator('.linear-row')).toHaveCount(2);
  const projectChecks = [], listChecks = [];
  page.on('request', req => { if (req.url().endsWith('/linear/check')) projectChecks.push(req.postDataJSON().workspace_id); });
  second.on('request', req => { if (req.url().endsWith('/linear/check')) listChecks.push(req.postDataJSON().workspace_id); });
  await page.reload(); await expect.poll(() => projectChecks.length, { intervals: [50] }).toBeGreaterThan(0); projectChecks.length = 0;
  first.revokeAll(); await page.clock.runFor(60000);
  await expect.poll(() => projectChecks.length, { intervals: [50] }).toBeGreaterThan(0);
  await expect.poll(() => new Set(listChecks).size, { intervals: [50] }).toBe(2);
  expect(projectChecks.every(value => value === first.id)).toBe(true); expect(new Set(listChecks)).toEqual(new Set([first.id, other.id]));
  await expect.poll(async () => second.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear')).json()).workspaces.find(w => w.name === 'Northstar Studio').state), { intervals: [50] }).toBe('ended');
  await page.clock.runFor(5000); await expect(second.locator('.linear-row').filter({ hasText: 'Northstar Studio' })).toContainText('● Sign-in ended');
  await page.getByRole('tab', { name: 'Work', exact: true }).click(); const count = projectChecks.length;
  await page.clock.runFor(120000); expect(projectChecks).toHaveLength(count); await second.close();
});

test('client ID saved before the update is offered until it is used', async ({ page }) => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const { startServer } = require('./helpers/server');
  const { stateDir, root, port } = ctx.server; await ctx.server.stop();
  await fs.mkdir(path.join(stateDir, 'linear'), { recursive: true });
  await fs.writeFile(path.join(stateDir, 'linear', 'registration.json'), JSON.stringify({ client_id: 'invented-client', addresses: [] }));
  ctx.server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } });
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByRole('button', { name: 'From before the update' }).click();
  await expect(page.getByLabel('Client ID')).toHaveValue('invented-client');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.locator('#project-linear')).toContainText('Example Workspace');
  await page.getByRole('button', { name: 'Change workspace' }).click(); await page.getByRole('button', { name: 'Sign in to another workspace' }).click();
  await expect(page.getByRole('button', { name: 'From before the update' })).toHaveCount(0);
});

test('stop confirmation refreshes its waiting count after a conflict', async ({ page }) => {
  const fs = require('node:fs/promises'), path = require('node:path'), { startServer } = require('./helpers/server');
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('● Connected');
  const workspace = await page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json()).workspace);
  const { stateDir, root, port } = ctx.server, dir = path.join(stateDir, 'linear', 'workspaces', workspace.id);
  const record = JSON.parse(await fs.readFile(path.join(dir, 'signin.json'), 'utf8'));
  const entries = [1, 2].map(n => ({ key: `pending-${n}`, id: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`, issueId: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`, op: 'createIssue', project: JSON.stringify(['hub', project]), owner: { workspace_id: workspace.id, person_id: record.person.id }, status: 'waiting', input: { team_id: 'team', title: 'Pending' } }));
  fake.fail('CreateIssue', { status: 503, times: 10000 });
  async function restart(count) { await ctx.server.stop(); await fs.writeFile(path.join(dir, 'writes.json'), JSON.stringify({ version: 1, entries: entries.slice(0, count), holdUntil: Date.now() + 3600000 })); ctx.server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } }); }
  await restart(1); await page.reload(); await page.getByRole('button', { name: 'Stop using Linear here' }).click();
  await expect(page.locator('#project-linear')).toContainText("1 post is still waiting");
  await restart(2); await page.getByRole('button', { name: 'Stop using Linear', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('This changed while you were looking. Check it and confirm again.');
  await expect(page.locator('#project-linear')).toContainText('2 posts are still waiting');
  await page.getByRole('button', { name: 'Stop using Linear', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Choose a workspace');
});

test('cancelled, refused, unfinished and failed sign-ins show their notices', async ({ page, context }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); fake.denyNext('access_denied');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.getByText('Sign-in was cancelled. You can try again.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click(); fake.denyNext('other_error');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.getByText('Sign-in wasn’t approved. Try again, or ask a workspace admin for help.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click(); fake.fail('token', { status: 500 });
  await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.getByText('Sign-in could not be completed. Please start again.')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click(); const held = fake.hold('authorize');
  try {
    await page.getByRole('button', { name: 'Sign in', exact: true }).click({ noWaitAfter: true }); await held.waitUntilHeld;
    const other = await context.newPage(); await other.goto(`${ctx.server.url}/app/projects?machine=hub&project=%2Ftmp%2Fharbor&tab=settings`);
    await expect(other.locator('#project-linear')).toContainText('If Linear says it could not find the client, switch to the right workspace in Linear and try again.'); await other.close();
  } finally { held.release(); }
});

test('signing in as another person explains who is already signed in', async ({ page }) => {
  const team = fake.workspace({ name: 'Northstar Studio', clientId: 'northstar-client', person: { name: 'Remy Vale' } }); fake.approveIn(team);
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click(); await page.getByLabel('Client ID').fill('northstar-client');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.locator('#project-linear')).toContainText('Remy Vale');
  await open(page, '/tmp/other'); team.signInAs({ name: 'Other Person' }); fake.approveIn(team);
  await page.getByRole('button', { name: 'Sign in to another workspace' }).click(); await page.getByLabel('Client ID').fill('northstar-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('You signed in as Other Person, but Northstar Studio is already signed in here as Remy Vale.');
});

test('reconnecting to the wrong workspace names both workspaces', async ({ page }) => {
  const first = fake.workspace({ name: 'Northstar Studio', clientId: 'northstar-client', person: { name: 'Remy Vale' } });
  const other = fake.workspace({ name: 'Meadow Works', clientId: 'northstar-client', person: { name: 'Sam Arden' } });
  fake.approveIn(first); await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('northstar-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Northstar Studio'); first.revokeAll();
  await page.evaluate(async () => { const view = await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json(); await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: view.workspace.id }) }); });
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json()).workspace.state), { intervals: [50] }).toBe('ended');
  await page.reload(); await page.getByRole('button', { name: 'Reconnect' }).waitFor(); fake.landIn(other); await page.getByRole('button', { name: 'Reconnect' }).click();
  await expect(page.locator('#project-linear')).toContainText('You signed in to Meadow Works, not Northstar Studio. Switch to Northstar Studio in Linear and try again.');
});

test('a changed project choice asks the user to choose the new sign-in', async ({ page, context }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Example Workspace');
  const other = fake.workspace({ name: 'Meadow Works', clientId: 'meadow-client' });
  await open(page, '/tmp/other'); await page.getByRole('button', { name: 'Sign in to another workspace' }).click();
  await page.getByLabel('Client ID').fill('meadow-client'); fake.approveIn(other); const held = fake.hold('token');
  try {
    await page.getByRole('button', { name: 'Sign in', exact: true }).click({ noWaitAfter: true }); await held.waitUntilHeld;
    const second = await context.newPage(); await second.goto(`${ctx.server.url}/app/settings#linear`);
    const status = await second.evaluate(async () => { const list = await (await fetch('/wheelchair/api/settings/linear')).json(); return (await fetch('/wheelchair/api/settings/linear/project', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: { machine: 'hub', path: '/tmp/other' }, from: null, workspace_id: list.workspaces[0].id, waiting: 0 }) })).status; });
    expect(status).toBe(200); await second.close();
  } finally { held.release(); }
  await expect(page.locator('#project-linear')).toContainText("You're signed in to Meadow Works. Choose it to switch.");
});

test('deleting a multi-repo project removes its workspace choice', async ({ page }) => {
  const fs = require('node:fs/promises'), path = require('node:path'), { startServer } = require('./helpers/server');
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Example Workspace');
  const { stateDir, root, port } = ctx.server; await ctx.server.stop();
  const settingsFile = path.join(stateDir, 'settings.json'), value = JSON.parse(await fs.readFile(settingsFile, 'utf8'));
  value.multi_repo_projects = [{ id: '123abc', machine: 'hub', name: 'Platform', primary: 'api', repos: [{ alias: 'api', path: '/tmp/api' }, { alias: 'web', path: '/tmp/web' }] }];
  await fs.writeFile(settingsFile, JSON.stringify(value)); ctx.server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } });
  await open(page, 'multi:123abc'); await page.locator('#project-linear').getByRole('button', { name: 'Choose' }).click();
  await expect(page.locator('#project-linear')).toContainText('● Connected'); await page.getByRole('tab', { name: 'Work' }).click();
  await page.locator('#group-delete').click(); await page.locator('#group-go').click();
  await expect(page.locator('#group-confirm')).toBeHidden();
  const projects = JSON.parse(await fs.readFile(path.join(stateDir, 'linear', 'projects.json'), 'utf8')).projects;
  expect(Object.keys(projects)).not.toContain(JSON.stringify(['hub', 'multi:123abc']));
});

test.describe('late project reads', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a late answer from the previous project cannot redraw the new one', async ({ page }) => {
    await thread(ctx, { project: '/tmp/other' }); await page.clock.install(); await open(page);
    await page.getByRole('button', { name: 'Sign in to a workspace' }).click(); await page.getByLabel('Client ID').fill('invented-client');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.locator('#project-linear')).toContainText('Example Workspace');
    let release, arrive; const held = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { arrive = resolve; });
    await page.route('**/wheelchair/api/settings/linear/project?*', async route => {
      if (new URL(route.request().url()).searchParams.get('path') === project) { arrive(); await held; }
      await route.continue();
    });
    try {
      await page.evaluate(async () => { await fetch('/wheelchair/api/settings/linear/sign-in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: { machine: 'hub', path: '/tmp/third' }, client_id: 'invented-client', from: null, waiting: 0 }) }); });
      await page.clock.runFor(5000); await arrived;
      await page.locator('#side-projects .side-row[data-path="/tmp/other"]').click(); await page.getByRole('tab', { name: 'Settings' }).click();
      await expect(page.locator('#project-linear')).toContainText('Choose a workspace'); const response = page.waitForResponse(r => r.url().includes('/linear/project?') && new URL(r.url()).searchParams.get('path') === project); release(); await response;
      await expect(page.locator('#project-linear')).toContainText('Choose a workspace');
    } finally { release(); }
  });
});

test('changing workspaces reconfirms new waiting posts and fits on a phone', async ({ page }) => {
  const fs = require('node:fs/promises'), path = require('node:path'), { startServer } = require('./helpers/server');
  await page.setViewportSize({ width: 390, height: 844 }); await open(page);
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click(); await page.getByLabel('Client ID').fill('invented-client');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.locator('#project-linear')).toContainText('Example Workspace');
  const original = await page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json()).workspace);
  const other = fake.workspace({ name: 'Meadow Works', clientId: 'meadow-client' }); await open(page, '/tmp/other');
  await page.getByRole('button', { name: 'Sign in to another workspace' }).click(); fake.approveIn(other);
  await page.getByLabel('Client ID').fill('meadow-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.locator('#project-linear')).toContainText('Meadow Works');
  const { stateDir, root, port } = ctx.server, dir = path.join(stateDir, 'linear', 'workspaces', original.id);
  const record = JSON.parse(await fs.readFile(path.join(dir, 'signin.json'), 'utf8'));
  const entries = [1, 2].map(n => ({ key: `pending-${n}`, id: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`, op: 'createIssue', project: JSON.stringify(['hub', project]), owner: { workspace_id: original.id, person_id: record.person.id }, status: 'waiting', input: { team_id: 'team', title: 'Pending' } }));
  async function restart(count) { await ctx.server.stop(); await fs.writeFile(path.join(dir, 'writes.json'), JSON.stringify({ version: 1, entries: entries.slice(0, count), holdUntil: Date.now() + 3600000 })); ctx.server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } }); }
  await restart(1); await open(page); await page.getByRole('button', { name: 'Change workspace' }).click();
  await expect(page.locator('#project-linear')).toContainText("1 post is still waiting"); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Sign in to another workspace' }).click(); await expect(page.locator('#project-linear')).toContainText("1 post is still waiting");
  await page.getByRole('button', { name: 'Cancel' }).click(); await page.getByRole('button', { name: 'Change workspace' }).click();
  await restart(2); await page.getByRole('button', { name: 'Choose', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('This changed while you were looking. Check it and confirm again.'); await expect(page.locator('#project-linear')).toContainText('2 posts are still waiting');
  await page.getByRole('button', { name: 'Choose', exact: true }).click(); await expect(page.locator('#project-linear')).toContainText('Meadow Works');
  await page.getByRole('button', { name: 'Stop using Linear here' }).click(); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('an open stop confirmation and its focus survive a live refresh', async ({ page }) => {
  await page.clock.install(); await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Example Workspace'); await page.getByRole('button', { name: 'Stop using Linear here' }).click();
  const cancel = page.locator('#project-linear').getByRole('button', { name: 'Cancel' }); await cancel.focus();
  await page.evaluate(async () => { await fetch('/wheelchair/api/settings/linear/sign-in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: { machine: 'hub', path: '/tmp/other' }, client_id: 'invented-client', from: null, waiting: 0 }) }); });
  const refresh = page.waitForResponse(r => r.url().includes('/linear/project?') && new URL(r.url()).searchParams.get('path') === project); await page.clock.runFor(5000); await refresh;
  await expect(page.locator('#project-linear')).toContainText('Stop using Linear here?'); await expect(cancel).toBeFocused();
});

test('client ID submission accepts Enter and clears a pasted API key', async ({ page }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  const input = page.getByLabel('Client ID'); await input.fill('lin_invented_secret'); await input.press('Enter');
  await expect(page.getByText('That is a key, not a client ID')).toBeVisible(); await expect(input).toHaveValue('');
  await input.fill('invented-client'); await input.press('Enter'); await expect(page.locator('#project-linear')).toContainText('● Connected');
});

test('served HTTPS returns to the project after a retry', async ({ browser }) => {
  const fs = require('node:fs/promises'), path = require('node:path'), https = require('node:https'), http = require('node:http');
  const { execFileSync } = require('node:child_process'), { makeDir, startServer } = require('./helpers/server');
  const root = await makeDir('linear-tls-'), key = path.join(root, 'key.pem'), cert = path.join(root, 'cert.pem');
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=localhost'], { stdio: 'ignore' });
  let port, failReturn = true;
  const proxy = https.createServer({ key: await fs.readFile(key), cert: await fs.readFile(cert) }, (req, res) => {
    if (req.url === '/wheelchair/api/settings/linear/return' && failReturn) { failReturn = false; res.writeHead(502); res.end(); return; }
    const upstream = http.request({ host: '127.0.0.1', port, method: req.method, path: req.url, headers: req.headers }, reply => { res.writeHead(reply.statusCode, reply.headers); reply.pipe(res); });
    upstream.on('error', () => res.destroy()); req.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve)); const origin = `https://127.0.0.1:${proxy.address().port}`;
  await fs.writeFile(path.join(root, '.serving'), JSON.stringify({ serve: true, origin })); const stateDir = ctx.server.stateDir; await ctx.server.stop();
  ctx.server = await startServer({ stateDir, cacheRoot: root, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } }); port = ctx.server.port;
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  try {
    const page = await context.newPage(); await page.goto(`${origin}/wheelchair/app/projects?token=${ctx.server.token}&machine=hub&project=%2Ftmp%2Fharbor&tab=settings`);
    await page.getByRole('button', { name: 'Sign in to a workspace' }).click(); await page.getByLabel('Client ID').fill('invented-client'); await page.getByLabel('Client ID').press('Enter');
    await expect(page.getByText('Could not reach the hub.')).toBeVisible(); await expect(page).toHaveURL(`${origin}/wheelchair/app/linear-return`);
    await page.getByRole('button', { name: 'Try again' }).click(); await expect(page.locator('#project-linear')).toContainText('Example Workspace');
    await expect(page).toHaveURL(new RegExp(`^${origin}/wheelchair/app/projects\\?machine=hub&project=%2Ftmp%2Fharbor&tab=settings#linear$`)); expect(fake.requests('token')).toHaveLength(1);
  } finally { await context.close(); await new Promise(resolve => proxy.close(resolve)); }
});

test('cancelling a stop confirmation restores its opener focus', async ({ page }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByLabel('Client ID').press('Enter');
  const opener = page.getByRole('button', { name: 'Stop using Linear here' }); await opener.click();
  await page.getByRole('button', { name: 'Cancel' }).click(); await expect(opener).toBeFocused();
});

test('a sign-in stays disabled until navigation starts', async ({ page }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click(); await page.getByLabel('Client ID').fill('invented-client');
  await page.evaluate(() => window.addEventListener('pagehide', () => { sessionStorage.setItem('linear-disabled', String(document.querySelector('[data-key="Sign in"]').disabled)); }, { once: true }));
  fake.fail('authorize', { status: 200, body: { waiting: true } }); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL(/authorize/); await page.goBack(); expect(await page.evaluate(() => sessionStorage.getItem('linear-disabled'))).toBe('true');
});

test('the Linear hash scrolls once even when another project is opened', async ({ page }) => {
  await thread(ctx, { project: '/tmp/other' });
  await page.addInitScript(() => { const original = Element.prototype.scrollIntoView; window.linearScrolls = 0; Element.prototype.scrollIntoView = function (...args) { if (this.id === 'linear') window.linearScrolls++; return original.apply(this, args); }; });
  await open(page); await expect.poll(() => page.evaluate(() => window.linearScrolls), { intervals: [50] }).toBe(1);
  await page.locator('#side-projects .side-row[data-path="/tmp/other"]').click(); await page.getByRole('tab', { name: 'Settings' }).click();
  await expect(page.locator('#project-linear')).toContainText('Sign in to Linear'); expect(await page.evaluate(() => window.linearScrolls)).toBe(1);
});

test('cancel discards an unsaved client ID draft', async ({ page }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click(); await page.getByLabel('Client ID').fill('partly-typed');
  await page.getByRole('button', { name: 'Cancel' }).click(); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await expect(page.getByLabel('Client ID')).toHaveValue('');
});

test.describe('reads across a project change', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a stale project read cannot undo a completed stop', async ({ page }) => {
    await page.clock.install(); await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
    await page.getByLabel('Client ID').fill('invented-client'); await page.getByLabel('Client ID').press('Enter'); await expect(page.locator('#project-linear')).toContainText('● Connected');
    let release, arrive; const held = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { arrive = resolve; });
    await page.route('**/wheelchair/api/settings/linear/project?*', async route => { const response = await route.fetch(); arrive(); await held; await route.fulfill({ response }); });
    try {
      await page.evaluate(async () => { await fetch('/wheelchair/api/settings/linear/sign-in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: { machine: 'hub', path: '/tmp/other' }, client_id: 'invented-client', from: null, waiting: 0 }) }); });
      await page.clock.runFor(5000); await arrived; await page.getByRole('button', { name: 'Stop using Linear here' }).click();
      await page.getByRole('button', { name: 'Stop using Linear', exact: true }).click(); await expect(page.locator('#project-linear')).toContainText('Choose a workspace');
      const response = page.waitForResponse(r => r.url().includes('/linear/project?')); release(); await response;
      await expect(page.locator('#project-linear')).toContainText('Choose a workspace'); await page.unroute('**/wheelchair/api/settings/linear/project?*');
      const retry = page.waitForResponse(r => r.url().includes('/linear/project?')); await page.clock.runFor(5000); await retry;
      await expect(page.locator('#project-linear')).toContainText('Choose a workspace');
    } finally { release(); }
  });
});

test.describe('a read begun during a project action', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a late read started during stop cannot overwrite its answer', async ({ page }) => {
    await page.clock.install(); await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
    await page.getByLabel('Client ID').fill('invented-client'); await page.getByLabel('Client ID').press('Enter'); await expect(page.locator('#project-linear')).toContainText('● Connected');
    let releasePut, arrivePut, releaseRead, arriveRead;
    const heldPut = new Promise(resolve => { releasePut = resolve; }), putArrived = new Promise(resolve => { arrivePut = resolve; });
    const heldRead = new Promise(resolve => { releaseRead = resolve; }), readArrived = new Promise(resolve => { arriveRead = resolve; });
    await page.route('**/wheelchair/api/settings/linear/project', async route => { arrivePut(); await heldPut; await route.continue(); });
    await page.route('**/wheelchair/api/settings/linear/project?*', async route => { const response = await route.fetch(); arriveRead(); await heldRead; await route.fulfill({ response }); });
    try {
      await page.getByRole('button', { name: 'Stop using Linear here' }).click(); await page.getByRole('button', { name: 'Stop using Linear', exact: true }).click(); await putArrived;
      await page.evaluate(async () => { await fetch('/wheelchair/api/settings/linear/sign-in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: { machine: 'hub', path: '/tmp/other' }, client_id: 'invented-client', from: null, waiting: 0 }) }); });
      await page.clock.runFor(5000); await readArrived; releasePut(); await expect(page.locator('#project-linear')).toContainText('Choose a workspace');
      const response = page.waitForResponse(r => r.url().includes('/linear/project?')); releaseRead(); await response; await expect(page.locator('#project-linear')).toContainText('Choose a workspace');
    } finally { releasePut(); releaseRead(); }
  });
});

test.describe('revision retry after a failed project action', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('an overtaken revision read is retried after the action fails', async ({ page }) => {
    await page.clock.install(); await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
    await page.getByLabel('Client ID').fill('invented-client'); await page.getByLabel('Client ID').press('Enter'); await expect(page.locator('#project-linear')).toContainText('● Connected');
    let release, arrive; const held = new Promise(resolve => { release = resolve; }), arrived = new Promise(resolve => { arrive = resolve; });
    await page.route('**/wheelchair/api/settings/linear/project?*', async route => { const response = await route.fetch(); arrive(); await held; await route.fulfill({ response }); });
    await page.route('**/wheelchair/api/settings/linear/project', route => route.fulfill({ status: 503, json: { detail: 'Could not reach the hub.' } }));
    try {
      await page.evaluate(async () => { await fetch('/wheelchair/api/settings/linear/sign-in', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: { machine: 'hub', path: '/tmp/other' }, client_id: 'invented-client', from: null, waiting: 0 }) }); });
      await page.clock.runFor(5000); await arrived; await page.getByRole('button', { name: 'Stop using Linear here' }).click(); await page.getByRole('button', { name: 'Stop using Linear', exact: true }).click();
      await expect(page.locator('#project-linear')).toContainText('Could not reach the hub.'); const first = page.waitForResponse(r => r.url().includes('/linear/project?')); release(); await first;
      await page.unroute('**/wheelchair/api/settings/linear/project?*'); const retry = page.waitForResponse(r => r.url().includes('/linear/project?')); await page.clock.runFor(5000); await retry;
    } finally { release(); }
  });
});


test('choosing immediately after stopping uses the displayed project state', async ({ page }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Stop using Linear here' }).click(); await page.getByRole('button', { name: 'Stop using Linear', exact: true }).click();
  await page.getByRole('button', { name: 'Choose' }).click(); await expect(page.locator('#project-linear')).toContainText('● Connected');
  await expect(page.locator('#project-linear')).not.toContainText('This changed while you were looking');
});

test('a stop confirmed after another tab stopped shows the current choices', async ({ page }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Stop using Linear here' }).click();
  const status = await page.evaluate(async () => { const data = await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json(); return (await fetch('/wheelchair/api/settings/linear/project', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: { machine: 'hub', path: '/tmp/harbor' }, from: data.workspace.id, workspace_id: null, waiting: data.waiting }) })).status; });
  expect(status).toBe(200); await page.getByRole('button', { name: 'Stop using Linear', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('This changed while you were looking'); await expect(page.getByRole('button', { name: 'Choose' })).toBeVisible();
});

test.describe('initial project read recovery', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('retries a failed initial read on the existing check', async ({ page }) => {
    await page.clock.install(); let fail = true;
    await page.route('**/wheelchair/api/settings/linear/project?*', route => fail ? route.fulfill({ status: 503, json: { detail: 'Could not reach the hub.' } }) : route.continue());
    await open(page); await expect(page.locator('#project-linear')).toContainText('Could not reach the hub.'); fail = false;
    await page.clock.runFor(60000); await expect(page.getByRole('button', { name: 'Sign in to a workspace' })).toBeVisible();
    await expect(page.locator('#project-linear')).not.toContainText('Could not reach the hub.');
  });
});

test('reconnect after another tab reconnects shows the current workspace', async ({ page, context }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('● Connected'); fake.revokeAll(); await page.evaluate(async () => { const data = await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json(); await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: data.workspace.id }) }); });
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json()).workspace.state), { intervals: [50] }).toBe('ended');
  await page.reload(); await expect(page.getByRole('button', { name: 'Reconnect' })).toBeVisible();
  const second = await context.newPage(); await open(second); await second.getByRole('button', { name: 'Reconnect' }).click(); await expect(second.locator('#project-linear')).toContainText('● Connected');
  await page.getByRole('button', { name: 'Reconnect' }).click(); await expect(page.locator('#project-linear')).toContainText('This changed while you were looking');
  await expect(page.locator('#project-linear')).toContainText('● Connected'); await expect(page.getByLabel('Client ID')).toHaveCount(0); await second.close();
});


test('choosing a workspace being signed out shows its reason and refreshes', async ({ page, context }) => {
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.locator('#project-linear')).toContainText('● Connected');
  await open(page, '/tmp/other'); await expect(page.getByRole('button', { name: 'Choose' })).toBeVisible();
  const second = await context.newPage(); await second.goto(`${ctx.server.url}/app/settings#linear`);
  const row = second.locator('.linear-row').filter({ hasText: 'Example Workspace' }); await row.getByRole('button', { name: 'Sign out', exact: true }).click();
  const held = fake.hold('revoke');
  try {
    await row.locator('.linear-confirm').getByRole('button', { name: 'Sign out' }).click(); await held.waitUntilHeld;
    await page.getByRole('button', { name: 'Choose' }).click();
    await expect(page.locator('#project-linear')).toContainText('Workspace is signing out');
    await expect(page.locator('#project-linear')).not.toContainText('Check it and confirm again');
    await expect(page.getByRole('button', { name: 'Choose' })).toHaveCount(0);
  } finally { held.release(); await second.close(); }
});

test('an unreadable sign-in with intact registration reconnects in one press', async ({ page }) => {
  const fs = require('node:fs/promises'), path = require('node:path'), { startServer } = require('./helpers/server');
  await open(page); await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client'); await page.getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.locator('#project-linear')).toContainText('● Connected');
  const workspace = await page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json()).workspace);
  const { stateDir, root, port } = ctx.server; await ctx.server.stop();
  await fs.writeFile(path.join(stateDir, 'linear', 'workspaces', workspace.id, 'signin.json'), '{');
  ctx.server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url } });
  await page.reload(); await expect(page.getByRole('button', { name: 'Reconnect' })).toBeVisible();
  await expect(page.getByLabel('Client ID')).toHaveCount(0); await page.getByRole('button', { name: 'Reconnect' }).click();
  await expect(page.locator('#project-linear')).toContainText('● Connected'); await expect(page.getByLabel('Client ID')).toHaveCount(0);
});

function boardFixtures() {
  fake.data.teams.push({ id: 'one', name: 'Orchard', key: 'ORC' }, { id: 'two', name: 'Lagoon', key: 'LAG' });
  fake.data.projects.push({ id: 'both', name: 'Voyage', teamIds: ['one', 'two'] });
  for (const team of ['one', 'two']) for (const [id, name, type] of [['doing', 'Doing', 'started'], ['todo', 'Todo', 'unstarted'], ['backlog', 'Backlog', 'backlog'], ['review', 'Review', 'started']]) {
    fake.data.states.push({ id: `${team}-${id}`, name, type, position: id === 'review' ? 4 : 1, team: { id: team } });
  }
}
async function connectBoard(page, clientId = 'invented-client') {
  await open(page);
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill(clientId);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Show Linear issues on the board' })).toBeVisible();
}
async function followBoard(page, name) {
  await page.getByRole('switch', { name: 'Show Linear issues on the board' }).click();
  await page.getByRole('dialog', { name: 'Choose what to follow' }).getByRole('button', { name }).click();
  await expect(page.getByRole('switch', { name: 'Show Linear issues on the board' })).toHaveAttribute('aria-checked', 'true');
}

test('board starts off and saves a followed team', async ({ page }) => {
  boardFixtures(); await connectBoard(page);
  await expect(page.getByRole('switch', { name: 'Show Linear issues on the board' })).toHaveAttribute('aria-checked', 'false');
  await followBoard(page, 'Team: Orchard'); await page.reload();
  await expect(page.getByRole('button', { name: 'Team: Orchard' })).toBeVisible();
});

test('board project shows each team and saves a lane', async ({ page }) => {
  boardFixtures(); await connectBoard(page); await followBoard(page, 'Project: Voyage');
  await expect(page.locator('.linear-board-team')).toHaveText(['Orchard', 'Lagoon']);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 1100 });
    const hint = page.getByText('Lane moves on items with an issue appear in Linear for your teammates.');
    const entry = page.locator('.linear-setup-entry');
    const heading = entry.locator('strong'), description = entry.locator('p'), button = entry.getByRole('button');
    await expect(entry).toHaveCSS('border-top-color', 'rgb(58, 63, 72)');
    await expect(heading).toHaveCSS('color', 'rgb(230, 232, 236)');
    await expect(button).toHaveCSS('border-radius', '7px');
    await expect(button).toHaveCSS('font-weight', '650');
    await expect(heading).toHaveCSS('font-size', '15px');
    await expect(description).toHaveCSS('font-size', '14px');
    await expect(button).toHaveCSS('font-size', '14px');
    expect((await button.boundingBox()).height).toBeGreaterThanOrEqual(42);
    if (width === 390) {
      const paragraph = await description.boundingBox(), action = await button.boundingBox();
      expect(action.y - (paragraph.y + paragraph.height)).toBe(8);
      if (process.env.T25_CAPTURE) { await entry.scrollIntoViewIfNeeded(); await page.screenshot({ path: process.env.T25_CAPTURE + '/settings-phone.png' }); }
    }
    const teamHint = page.getByText('Choose states for each team.');
    const mapping = page.locator('.linear-board-mapping').first();
    expect((await hint.boundingBox()).y).toBeLessThan((await entry.boundingBox()).y);
    expect((await entry.boundingBox()).y).toBeLessThan((await teamHint.boundingBox()).y);
    expect((await teamHint.boundingBox()).y).toBeLessThan((await mapping.boundingBox()).y);
  }
  if (process.env.T5_CAPTURE) { await page.setViewportSize({ width: 1280, height: 900 }); await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: process.env.T5_CAPTURE + '/multiple-desktop.png' }); }
  const active = page.locator('.linear-board-mapping').first().getByLabel('Active');
  for (const [index, team] of ['one', 'two'].entries()) {
    const mapping = page.locator('.linear-board-mapping').nth(index);
    for (const [lane, value] of [['active', 'doing'], ['up_next', 'todo'], ['backlog', 'backlog'], ['someday', '']]) {
      await expect(mapping.locator(`[data-board-key="${team}:${lane}"]`)).toHaveValue(value ? `${team}-${value}` : '');
    }
  }
  const saved = page.waitForResponse(r => r.url().endsWith('/linear-board/settings') && r.request().method() === 'PUT');
  await active.selectOption('one-review'); await saved;
  await expect(active).toHaveValue('one-review'); await page.reload();
  await expect(page.locator('.linear-board-mapping').first().getByLabel('Active')).toHaveValue('one-review');
});

test('board states already matched to another lane are unavailable', async ({ page }) => {
  boardFixtures(); await connectBoard(page); await followBoard(page, 'Team: Orchard');
  await expect(page.getByLabel('Up next').locator('option[value="one-doing"]')).toHaveAttribute('disabled', '');
});

test('board picker searches all pages and keeps text and focus on refresh', async ({ page }) => {
  boardFixtures();
  for (let i = 0; i < 55; i++) fake.data.teams.push({ id: `extra-${i}`, name: `Garden ${i}`, key: `G${i}` });
  await connectBoard(page); await page.clock.install();
  await page.getByRole('switch', { name: 'Show Linear issues on the board' }).click();
  const search = page.getByLabel('Search teams and projects');
  await search.evaluate(element => { element.testMarker = true; });
  await search.fill('Garden 54');
  expect(await search.evaluate(element => element.testMarker)).toBe(true);
  await expect(page.getByRole('button', { name: 'Team: Garden 54' })).toBeVisible();
  const refresh = page.waitForResponse(r => r.url().includes('/linear-board/settings?'));
  await page.clock.runFor(5000); await refresh;
  await expect(search).toHaveValue('Garden 54'); await expect(search).toBeFocused();
  expect(await search.evaluate(element => element.testMarker)).toBe(true);
});

test('board off and on retains choice and lane', async ({ page }) => {
  boardFixtures(); await connectBoard(page); await followBoard(page, 'Team: Orchard');
  await page.getByLabel('Active').selectOption('one-review');
  await expect(page.getByLabel('Active')).toHaveValue('one-review');
  const toggle = page.getByRole('switch', { name: 'Show Linear issues on the board' });
  await toggle.click(); await expect(toggle).toHaveAttribute('aria-checked', 'false'); await toggle.click();
  await expect(page.getByLabel('Active')).toHaveValue('one-review');
});

test('board retains saved choices when Linear is offline', async ({ page }) => {
  const w = fake.workspace({ name: 'Example Workspace', clientId: 'offline-client' });
  w.data.teams.push({ id: 'one', name: 'Orchard', key: 'ORC' }, { id: 'two', name: 'Lagoon', key: 'LAG' });
  w.data.projects.push({ id: 'both', name: 'Voyage', teamIds: ['one', 'two'] });
  for (const team of ['one', 'two']) for (const [id, name, type] of [['doing', 'Doing', 'started'], ['todo', 'Todo', 'unstarted'], ['backlog', 'Backlog', 'backlog'], ['review', 'Review', 'started']]) {
    w.data.states.push({ id: `${team}-${id}`, name, type, position: id === 'review' ? 4 : 1, team: { id: team } });
  }
  fake.approveIn(w); await open(page);
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('offline-client');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('switch', { name: 'Show Linear issues on the board' })).toBeVisible();
  await followBoard(page, 'Team: Orchard');
  const issueSwitch = page.getByRole('switch', { name: 'Give new threads an issue' });
  await issueSwitch.click(); await expect(issueSwitch).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByLabel('New issues go to')).toHaveCount(0);
  w.outage(true);
  await page.evaluate(async () => { const data = await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json(); await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: data.workspace.id }) }); });
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/linear-board/settings?machine=hub&project=%2Ftmp%2Fharbor')).json()).state), { intervals: [50] }).toBe('offline');
  await page.reload(); await expect(page.getByText('Linear is unreachable. You can turn this off, but other changes have to wait.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Team: Orchard' })).toBeVisible();
  await expect(issueSwitch).toBeEnabled(); await issueSwitch.click();
  await expect(issueSwitch).toHaveAttribute('aria-checked', 'false'); await expect(issueSwitch).toBeDisabled();
  for (const [lane, value] of [['active', 'one-doing'], ['up_next', 'one-todo'], ['backlog', 'one-backlog'], ['someday', '']]) {
    await expect(page.locator(`[data-board-key="one:${lane}"]`)).toHaveValue(value);
    await expect(page.locator(`[data-board-key="one:${lane}"]`)).toBeDisabled();
  }
});

test('board settings fit a phone', async ({ page }) => {
  boardFixtures(); await page.setViewportSize({ width: 390, height: 844 }); await connectBoard(page); await followBoard(page, 'Project: Voyage');
  await expect(page.locator('.linear-board-mapping')).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Project: Voyage' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('board can be enabled and mapped with keyboard', async ({ page }) => {
  boardFixtures(); await connectBoard(page);
  const toggle = page.getByRole('switch', { name: 'Show Linear issues on the board' }); await toggle.focus(); await page.keyboard.press('Enter');
  const search = page.getByLabel('Search teams and projects'); await expect(search).toBeFocused(); await search.fill('Orchard');
  await expect(page.getByRole('button', { name: 'Team: Orchard' })).toBeVisible();
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  const active = page.getByLabel('Active'); await expect(active).toBeVisible();
  await page.keyboard.press('Tab'); await expect(page.locator('.linear-setup-entry').getByRole('button')).toBeFocused();
  await page.keyboard.press('Tab'); await expect(active).toBeFocused();
  await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await expect(active).toHaveValue('one-review'); await expect(active).toBeFocused();
});

test('board picker closes on Escape and restores the switch', async ({ page }) => {
  boardFixtures(); await connectBoard(page);
  const toggle = page.getByRole('switch', { name: 'Show Linear issues on the board' });
  await toggle.click(); const search = page.getByLabel('Search teams and projects'); await expect(search).toBeFocused();
  await page.getByRole('heading', { name: 'Choose what to follow' }).click();
  await page.keyboard.press('Escape'); await expect(toggle).toBeFocused(); await expect(toggle).toHaveAttribute('aria-checked', 'false');
});


test('board reports a stale settings revision and reloads the choice', async ({ page }) => {
  boardFixtures(); await connectBoard(page); await followBoard(page, 'Team: Orchard');
  const status = await page.evaluate(async () => {
    const url = '/wheelchair/api/linear-board/settings';
    const current = await (await fetch(url + '?machine=hub&project=%2Ftmp%2Fharbor')).json();
    const response = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: '/tmp/harbor', rev: current.rev, on: true, follow: { kind: 'project', id: 'both' } }) });
    return response.status;
  });
  expect(status).toBe(200);
  await page.getByLabel('Active').selectOption('one-review');
  await expect(page.getByText('Settings changed while you were looking. Check them and try again.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Project: Voyage' })).toBeVisible();
});

test('board reads once on opening and not on later checks', async ({ page }) => {
  boardFixtures(); await connectBoard(page); await followBoard(page, 'Team: Orchard');
  const reads = [];
  page.on('request', request => {
    const url = new URL(request.url());
    if (url.pathname.endsWith('/linear-board/settings') && request.method() === 'GET') reads.push(url.searchParams.get('read'));
  });
  await page.clock.install();
  await page.reload();
  await expect(page.getByLabel('Active')).toBeVisible();
  await expect.poll(() => reads.filter(value => value === '1').length).toBe(1);
  const check = page.waitForResponse(response => response.url().includes('/linear-board/settings?') && !response.url().includes('read=1'));
  await page.clock.runFor(60000); await check;
  expect(reads.filter(value => value === '1')).toHaveLength(1);
});

test('unchanged board refresh preserves the focused lane and dialog scroll', async ({ page }) => {
  boardFixtures();
  for (let i = 0; i < 40; i++) fake.data.teams.push({ id: `extra-${i}`, name: `Garden ${i}`, key: `G${i}` });
  await connectBoard(page); await followBoard(page, 'Team: Orchard'); await page.clock.install();
  const active = page.getByLabel('Active');
  await active.focus(); await active.evaluate(element => { element.testMarker = true; });
  let refresh = page.waitForResponse(response => response.url().includes('/linear-board/settings?'));
  await page.clock.runFor(60000); await refresh;
  expect(await active.evaluate(element => element.testMarker)).toBe(true); await expect(active).toBeFocused();
  const toggle = page.getByRole('switch', { name: 'Show Linear issues on the board' });
  await toggle.focus(); await active.evaluate(element => { element.testMarker = 'unfocused'; });
  refresh = page.waitForResponse(response => response.url().includes('/linear-board/settings?'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await (await refresh).finished(); await page.clock.runFor(100);
  expect(await active.evaluate(element => element.testMarker)).toBe('unfocused');
  await page.getByRole('button', { name: 'Team: Orchard' }).click();
  const dialog = page.getByRole('dialog');
  const option = dialog.getByRole('button', { name: 'Team: Garden 39' });
  await option.evaluate(element => { element.testMarker = true; });
  const position = await dialog.evaluate(element => { element.testMarker = true; element.scrollTop = 200; return element.scrollTop; });
  refresh = page.waitForResponse(response => response.url().includes('/linear-board/settings?'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await refresh;
  expect(await dialog.evaluate(element => element.testMarker)).toBe(true);
  expect(await dialog.evaluate(element => element.scrollTop)).toBe(position);
  expect(await option.evaluate(element => element.testMarker)).toBe(true);
});

test('board choices wait for a slow save and show its error in the dialog', async ({ page }) => {
  boardFixtures(); await connectBoard(page);
  await page.getByRole('switch', { name: 'Show Linear issues on the board' }).click();
  const dialog = page.getByRole('dialog'), choice = dialog.getByRole('button', { name: 'Team: Orchard' });
  await expect(choice).toBeEnabled();
  fake.fail('Teams', { status: 503, times: 1 });
  const hold = fake.hold('Teams');
  try {
    await choice.click();
    await expect(choice).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
  } finally { hold.release(); }
  await expect(dialog.getByText('Linear is unavailable.')).toBeVisible();
  const refresh = page.waitForResponse(response => response.url().includes('/linear-board/settings?'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await (await refresh).finished();
  await dialog.getByLabel('Search teams and projects').fill('Orch');
  await expect(dialog.getByText('Linear is unavailable.')).toBeVisible();
  await choice.click(); await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Team: Orchard' })).toBeVisible();
});

test('failed board choices show a retry inside the dialog', async ({ page }) => {
  boardFixtures(); await connectBoard(page); fake.fail('Teams', { status: 503, times: 100 });
  await page.getByRole('switch', { name: 'Show Linear issues on the board' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Linear is unavailable.')).toBeVisible();
  fake.fail('Teams', { status: 503, times: 0 });
  await dialog.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByRole('button', { name: 'Team: Orchard' })).toBeVisible();
});

test('ended sign-in shows saved board settings and disables changes', async ({ page }) => {
  boardFixtures(); await connectBoard(page); await followBoard(page, 'Team: Orchard');
  fake.fail('Viewer', { status: 401, times: 100 });
  await page.evaluate(async () => {
    const data = await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json();
    await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: data.workspace.id }) });
  });
  await page.reload();
  await expect(page.getByText('The Linear sign-in ended. Reconnect to change these settings.')).toBeVisible();
  await expect(page.getByLabel('Active')).toHaveValue('one-doing');
  await expect(page.getByLabel('Active')).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Team: Orchard' })).toBeDisabled();
});

test('a failed reload after a stale board save releases the controls', async ({ page }) => {
  boardFixtures(); await connectBoard(page); await followBoard(page, 'Team: Orchard');
  await page.evaluate(async () => {
    const url = '/wheelchair/api/linear-board/settings';
    const current = await (await fetch(url + '?machine=hub&project=%2Ftmp%2Fharbor')).json();
    await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: '/tmp/harbor', rev: current.rev, on: true, follow: { kind: 'project', id: 'both' } }) });
  });
  await page.evaluate(() => {
    const original = window.fetch;
    let failReload = false;
    window.fetch = async (...args) => {
      if (failReload && String(args[0]).includes('/linear-board/settings?')) throw new TypeError('Network unavailable');
      const response = await original(...args);
      if (String(args[0]).endsWith('/linear-board/settings') && response.status === 409) failReload = true;
      return response;
    };
  });
  await page.getByLabel('Active').selectOption('one-review');
  await expect(page.locator('.linear-board-settings .v-error')).toContainText('Network unavailable');
  await expect(page.getByLabel('Active')).toBeEnabled();
});

test('a changed board refresh lets the focused lane open the picker next', async ({ page }) => {
  boardFixtures(); await connectBoard(page); await followBoard(page, 'Team: Orchard');
  const active = page.getByLabel('Active'); await active.focus();
  await page.evaluate(async () => {
    const url = '/wheelchair/api/linear-board/settings';
    const current = await (await fetch(url + '?machine=hub&project=%2Ftmp%2Fharbor')).json();
    await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: '/tmp/harbor', rev: current.rev, on: true, follow: { kind: 'team', id: 'one' }, lanes: { one: { active: 'one-review', up_next: 'one-todo', backlog: 'one-backlog', someday: null } } }) });
  });
  const refresh = page.waitForResponse(response => response.url().includes('/linear-board/settings?'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await refresh;
  await page.getByRole('button', { name: 'Team: Orchard' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Team: Lagoon' })).toBeVisible();
});

test('new issue settings are saved with the board and choose a team', async ({ page }) => {
  boardFixtures(); await connectBoard(page);
  const toggle = page.getByRole('switch', { name: 'Give new threads an issue' });
  await expect(toggle).toHaveCount(0);
  await followBoard(page, 'Project: Voyage');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.getByLabel('New issues go to')).toHaveCount(0);
  await toggle.click(); await expect(toggle).toHaveAttribute('aria-checked', 'true');
  const team = page.getByLabel('New issues go to'); await expect(team).toHaveValue('one');
  await team.selectOption('two'); await expect(team).toHaveValue('two');
  fake.fail('Viewer', { status: 503, times: 100 });
  await page.evaluate(async () => { const data = await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json(); await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: data.workspace.id }) }); });
  await expect.poll(async () => page.evaluate(async () => (await (await fetch('/wheelchair/api/linear-board/settings?machine=hub&project=%2Ftmp%2Fharbor')).json()).state), { intervals: [50] }).toBe('offline');
  await page.reload(); await expect(team).toBeDisabled();
  fake.fail('Viewer', { times: 0 });
  await page.evaluate(async () => { const data = await (await fetch('/wheelchair/api/settings/linear/project?machine=hub&path=%2Ftmp%2Fharbor')).json(); await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: data.workspace.id }) }); });
  await page.reload(); await expect(toggle).toHaveAttribute('aria-checked', 'true'); await expect(team).toHaveValue('two');
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(toggle).toBeVisible(); await expect(team).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize(viewport);
  await toggle.click(); await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(team).toHaveCount(0);
  await page.getByRole('switch', { name: 'Show Linear issues on the board' }).click(); await expect(toggle).toHaveCount(0);
});

test('board settings opens setup and returns to Linear settings', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings#you`);
  await expect.poll(() => page.evaluate(() => window.wcBackground.current().metadata !== null)).toBe(true);
  await page.getByLabel('Choose background image').setInputFiles({ name: 'quadrants.png', mimeType: 'image/png', buffer: await require('node:fs/promises').readFile(require('node:path').join(__dirname, 'fixtures/background-browser/quadrants.png')) });
  await page.getByLabel('Visibility').fill('100');
  await page.locator('.background-editor').getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.wcBackground.current().available)).toBe(true);
  boardFixtures(); await connectBoard(page); await followBoard(page, 'Team: Orchard');
  const entry = page.locator('.linear-setup-entry');
  await expect(entry).toContainText('Project leads are off. Turn them on in Settings.');
  await entry.getByRole('button', { name: 'Open setup' }).click();
  await expect(page).toHaveURL(/#linear-setup$/);
  await expect(page.locator('#linear-setup')).toContainText('Move board to Linear');
  await expect(page.locator('.background-layer img')).toHaveCount(1);
  expect(await page.locator('#linear-setup').evaluate(el => getComputedStyle(el).backgroundColor)).toMatch(/^rgb\(/);
  await page.getByRole('link', { name: '← Linear settings' }).click();
  await expect(page).toHaveURL(/#linear$/);
  await expect(entry).toBeVisible();
});

test('setup entry follows every saved state and starts a missing setup', async ({ page }) => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const { Store } = require('../app/linear-setup/store');
  const helpers = require('./helpers/linear-setup');
  boardFixtures(); await connectBoard(page); await followBoard(page, 'Team: Orchard');
  const enabled = await page.evaluate(async () => (await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) })).status);
  expect(enabled).toBe(200);
  const root = ctx.state, active = path.join(root, 'setup-active'), parking = path.join(root, 'setup-parking');
  const names = await fs.readdir(root); await fs.mkdir(active); await fs.mkdir(parking);
  await ctx.server.reset({ stateDir: parking });
  for (const name of names) await fs.cp(path.join(root, name), path.join(active, name), { recursive: true });
  const store = new Store({ stateDir: active, state: { queued: (_file, fn) => fn() } });
  const key = Object.keys((await store.load()).projects)[0];
  const initial = structuredClone(await store.get(key));
  const helper = { hub: { linearBoard: { project: async () => ({ key }) }, linearSetup: { store } } };
  async function setJob(change) {
    await page.goto(`${ctx.server.url}/whoami`);
    await ctx.server.reset({ stateDir: parking }); store.data = null;
    await helpers.edit(helper, () => { const job = structuredClone(initial); return { job: change(job) }; });
    await ctx.server.reset({ stateDir: active }); await open(page);
  }
  await setJob(() => null);
  const entry = page.locator('.linear-setup-entry');
  await expect(entry).toContainText('Compare this board with Linear and choose what to move.');
  await entry.getByRole('button', { name: 'Start setup' }).click(); await expect(page).toHaveURL(/#linear-setup$/);
  await page.getByRole('link', { name: '← Linear settings' }).click(); await expect(page).toHaveURL(/#linear$/);
  for (const [state, text] of [['comparing', 'Comparing: 0 of 1.'], ['ready', 'Review the proposed changes for 1 board item.'], ['running', 'Moving: 0 of 1.'], ['paused', 'Setup paused.'], ['stopped', 'Setup stopped.'], ['finished', 'Board moved to Linear.']]) {
    // The runner keeps a running job waiting, rather than finishing it, while Linear does not answer.
    fake.fail('Issues', { status: 503, times: state === 'running' ? 1000 : 0 });
    await setJob(job => {
      job.state = state; job.approved_at = ['running', 'paused', 'stopped', 'finished'].includes(state) ? '2026-01-01T00:00:00.000Z' : null;
      for (const row of job.rows) {
        row.action = state === 'comparing' ? null : state === 'running' ? 'create' : 'leave';
        if (state === 'running') Object.assign(row, { team_id: 'one', title_new: row.title, description: 'Desc', issue_id: '11111111-1111-4111-8111-111111111111', attempt: 1 });
        row.result = null;
      }
      return job;
    });
    await expect(entry).toContainText(text);
    await expect(entry.getByRole('button', { name: 'Open setup' })).toHaveClass(/primary/);
  }
  await setJob(job => { job.state = 'comparing'; job.wake.problem = 'stopped'; return job; });
  await expect(entry).toContainText('Your project lead stopped before finishing.');
  await setJob(job => { job.state = 'comparing'; job.wake.problem = { kind: 'restart-failed', reason: 'Lead could not restart.' }; return job; });
  await expect(entry).toContainText('Your project lead stopped before finishing.');
});


test.describe('routing notices from the Linear workspace feed', () => {
  test.use({ linearEnv: { WHEELCHAIR_LINEAR_TICK_MS: '100', WHEELCHAIR_LINEAR_CHANGES_GAP_MS: '100' } });
  test('shows a verified mention with competing scopes and clears it when one stops following', async ({ page }) => {
    const other = '/tmp/sandbar';
    const account = fake.workspace({ name: 'Orchard Workspace', clientId: 'orchard-client' });
    fake.approveIn(account);
    boardFixtures();
    for (const name of ['teams', 'projects', 'states']) account.data[name].push(...fake.data[name]);
    await thread(ctx, { project: other });
    await connectBoard(page, account.clientId);
    await followBoard(page, 'Team: Orchard');
    await open(page, other);
    await page.locator('#project-linear').getByRole('button', { name: 'Choose' }).click();
    await followBoard(page, 'Team: Orchard');
    const preference = await page.evaluate(async () => (await fetch('/wheelchair/api/settings/preferences', {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' })
    })).status);
    expect(preference).toBe(200);

    await open(page);
    await page.clock.install();
    const view = () => page.evaluate(async path => {
      const query = new URLSearchParams({ machine: 'hub', path });
      const response = await fetch('/wheelchair/api/settings/linear/project?' + query);
      if (!response.ok) throw new Error(`Project Settings returned ${response.status}`);
      return response.json();
    }, project);
    expect((await view()).routing_notices).toEqual([]);
    await expect.poll(() => account.requests('ChangedComments').length, { intervals: [50] }).toBeGreaterThan(1);
    await expect.poll(() => account.requests('MentionNotifications').length, { intervals: [50] }).toBeGreaterThan(1);

    const commentBody = '@Orchard staff, this text stays in Linear.';
    const url = 'https://linear.app/orchard/issue/ORC-17';
    const now = new Date().toISOString();
    account.data.issues.push({
      id: 'routing-issue', identifier: 'ORC-17', number: 17, url, title: 'Review Orchard work',
      description: '', team: { id: 'one' }, state: { id: 'one-todo' }, labelIds: [], createdAt: now, updatedAt: now
    });
    account.data.comments.push({
      id: 'routing-comment', issueId: 'routing-issue', body: commentBody,
      user: { id: 'teammate', name: 'Teammate' }, createdAt: now, updatedAt: now
    });
    account.data.notifications.push({
      id: 'routing-mention', type: 'issueCommentMention', category: 'mentions',
      commentId: 'routing-comment', issueId: 'routing-issue', user: account.person, createdAt: now, updatedAt: now
    });

    const notice = { kind: 'competing-scopes', identifier: 'ORC-17', url };
    await expect.poll(async () => (await view()).routing_notices, { intervals: [50] }).toEqual([notice]);
    expect(JSON.stringify(await view())).not.toContain(commentBody);
    await page.clock.runFor(5100);
    const section = page.locator('#project-linear');
    const banner = section.locator('.linear-routing-notice');
    await expect(banner).toContainText('covered by several projects');
    await expect(banner.getByRole('link', { name: 'ORC-17' })).toHaveAttribute('href', url);
    await expect(section.locator('.linear-status')).toContainText('Connected');
    await expect(page.getByText(commentBody, { exact: true })).toHaveCount(0);

    const revision = () => page.evaluate(async () => (await (await fetch('/wheelchair/api/settings/revision')).json()).linear);
    const before = await revision();
    const stopped = await page.evaluate(async project => {
      const url = '/wheelchair/api/linear-board/settings';
      const machine = 'hub';
      const current = await fetch(url + '?' + new URLSearchParams({ machine, project }));
      if (!current.ok) return current.status;
      const { rev } = await current.json();
      const body = { machine, project, rev, on: false, follow: { kind: 'team', id: 'one' } };
      return (await fetch(url, {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
      })).status;
    }, other);
    expect(stopped).toBe(200);
    await expect.poll(async () => (await view()).routing_notices, { intervals: [50] }).toEqual([]);
    await expect.poll(revision, { intervals: [50] }).not.toBe(before);
    await expect.poll(async () => {
      await page.clock.runFor(5000);
      return banner.count();
    }, { intervals: [50] }).toBe(0);
    await expect(section.locator('.linear-status')).toContainText('Connected');
  });
});
