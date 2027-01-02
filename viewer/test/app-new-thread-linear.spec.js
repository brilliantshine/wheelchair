'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { setup, close, thread } = require('./helpers/app');
const { signIn } = require('./helpers/app-threads-world');
const { startFakeLinear } = require('./helpers/linear');
const { seedBoardWorkspace } = require('./helpers/linear-service');
const { beforeRound2, onto } = require('./helpers/finished-round');
let ctx, fake;
const project = '/tmp/lantern';
test.beforeEach(async ({ page }) => {
  fake = await startFakeLinear();
  fake.identity({ id: 'person', name: 'Rin Bell' }, { id: 'space', name: 'Lantern', urlKey: 'lantern' });
  seedBoardWorkspace(fake);
  fake.data.teams[0].key = 'LNT';
  fake.data.states.push({ id: 'next-a', name: 'Next', type: 'unstarted', position: 2, team: { id: 'team-a' } }, { id: 'back-a', name: 'Backlog', type: 'backlog', position: 3, team: { id: 'team-a' } }, { id: 'cancel-a', name: 'Cancelled', type: 'canceled', position: 5, team: { id: 'team-a' } });
  fake.data.people.push({ id: 'person', name: 'Rin Bell', teamIds: ['team-a'] }, { id: 'other', name: 'Ari Moss', teamIds: ['team-a'] });
  const issue = (id, number, assignee) => ({ id, number, identifier: `LNT-${number}`, url: `https://example.invalid/${id}`, title: `Invented ${id}`, description: 'A distinct description.', team: { id: 'team-a' }, state: { id: id === 'beta' ? 'next-a' : id === 'gamma' ? 'back-a' : 'open-a' }, assignee: assignee && { id: assignee }, creator: { id: 'person' }, labelIds: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', archivedAt: null });
  fake.data.issues.push(issue('alpha', 41, 'person'), issue('beta', 42, 'other'), issue('gamma', 43, null));
  ctx = await setup({ env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_CHECK_GAP_MS: '0' } });
  await thread(ctx, { project, title: 'Lantern thread' });
  ctx.machine.projects = { found: [{ name: 'Lantern', path: project }] };
  await signIn(page, ctx);
  await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(project)}&tab=settings#linear`);
  await page.getByRole('button', { name: 'Sign in to a workspace' }).click();
  await page.getByLabel('Client ID').fill('invented-client');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('#project-linear')).toContainText('Lantern');
  const result = await page.evaluate(async projectPath => {
    const body = { machine: 'hub', project: projectPath, rev: 0, on: true, follow: { kind: 'team', id: 'team-a' } };
    const response = await fetch('/wheelchair/api/linear-board/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return response.status;
  }, project);
  expect(result).toBe(200);
  await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(project)}&tab=board`);
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return page.locator('.board-card').count(); }, { intervals: [50] }).toBe(4);
});
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); await close(ctx); await fake.close(); });

test('manual Linear handoff keeps the selected file for retry after a workspace error', async ({ page }) => {
  const { id } = await thread(ctx, { project, title: 'Imported work' });
  const buffer = Buffer.from('{"synthetic":"handoff contents"}\n');
  const uploads = [];
  await page.route('**/api/threads/import?**', async route => {
    const url = new URL(route.request().url());
    expect(Object.fromEntries(url.searchParams)).toEqual({ machine: 'hub', project });
    uploads.push(route.request().postDataBuffer());
    await route.fulfill(uploads.length === 1
      ? { status: 409, json: { error: 'conflict', code: 'linear-workspace-required', detail: 'Connect the Lantern workspace.' } }
      : { json: { id, outcome: 'imported' } });
  });
  await page.goto(`${ctx.server.url}/app/new?machine=hub&project=${encodeURIComponent(project)}`);
  await expect(page.getByRole('button', { name: 'Import a handoff' })).toBeEnabled();
  await page.locator('#handoff-file').setInputFiles({ name: 'sample-handoff.json', mimeType: 'application/json', buffer });
  const result = page.locator('#import-result');
  await expect(result).toContainText('Connect the Lantern workspace. sample-handoff.json is still selected.');
  const settings = result.getByRole('link', { name: 'Open project Linear settings ↗' });
  await expect(settings).toHaveAttribute('href', '/wheelchair/app/projects?machine=hub&project=%2Ftmp%2Flantern&tab=settings#linear');
  await expect(settings).toHaveAttribute('target', '_blank');
  await result.getByRole('button', { name: 'Retry import' }).click();
  await expect(page).toHaveURL(new RegExp('/app/thread\\?id=' + id + '$'));
  expect(uploads).toEqual([buffer, buffer]);
});


const readThread = (page, id) => page.evaluate(async id => (await fetch('/wheelchair/api/threads/' + id)).json(), id);
const issueRow = id => fake.data.issues.find(row => row.id === id);
const posts = (page, ending) => {
  const sent = [];
  page.on('request', request => { if (request.method() === 'POST' && ending.test(request.url())) sent.push(request.postDataJSON()); });
  return sent;
};
async function startedThread(page) {
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  return readThread(page, new URL(page.url()).searchParams.get('id'));
}
async function issuePage(page, id = 'gamma') {
  await page.goto(`${ctx.server.url}/app/new?machine=hub&project=${encodeURIComponent(project)}&linear_issue=${id}`);
  await expect(page.locator('.issue-hint')).toContainText('LNT-');
}
test('issue fills the message and preserves the ordinary draft', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/new`);
  await page.locator('#nt-message').fill('A separate draft');
  await issuePage(page);
  await expect(page.locator('#nt-message')).toHaveValue('Invented gamma\n\nA distinct description.');
  if (process.env.T8_CAPTURE) await page.screenshot({ path: process.env.T8_CAPTURE + '/new-desktop.png' });
  await expect(page.locator('#nt-machine')).toBeDisabled();
  await expect(page.locator('#nt-project')).toBeDisabled();
  await page.locator('#nt-go').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  await page.goto(`${ctx.server.url}/app/new`);
  await expect(page.locator('#nt-message')).toHaveValue('A separate draft');
});
test('saving an issue for later keeps the ordinary draft', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/new`);
  await page.locator('#nt-message').fill('A separate draft');
  await issuePage(page);
  await page.locator('#nt-save').click();
  await startedThread(page);
  await page.goto(`${ctx.server.url}/app/new`);
  await expect(page.locator('#nt-message')).toHaveValue('A separate draft');
});
test('the message box waits for the issue text', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/linear-board/issues/**', async route => { await held; await route.continue(); });
  await page.goto(`${ctx.server.url}/app/new?machine=hub&project=${encodeURIComponent(project)}&linear_issue=gamma`);
  await expect(page.locator('#nt-project')).toHaveValue(project);
  await expect(page.locator('#nt-message')).toBeDisabled();
  await expect(page.locator('#nt-go')).toBeDisabled();
  release();
  await expect(page.locator('#nt-message')).toHaveValue(/Invented gamma/);
  await expect(page.locator('#nt-message')).toBeEnabled();
  await expect(page.locator('#nt-go')).toBeEnabled();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
test('adding another project never moves the issue off its own', async ({ page }) => {
  await issuePage(page);
  if (await page.locator('#setup-body').isHidden()) await page.locator('#setup-toggle').click();
  await page.locator('#tab-saved').click();
  await page.locator('#add-name').fill('Elsewhere');
  await page.locator('#add-path').fill('/tmp/elsewhere');
  await page.locator('#add-go').click();
  await expect(page.locator('#nt-project option', { hasText: 'Elsewhere' })).toHaveCount(1);
  await expect(page.locator('#nt-project')).toHaveValue(project);
  await expect(page.locator('#nt-project')).toBeDisabled();
  await expect(page.locator('#nt-machine')).toBeDisabled();
  await expect(page.locator('#nt-go')).toBeEnabled();
});
test('starting links the issue and assigns it to me', async ({ page }) => {
  await issuePage(page);
  const creates = [];
  page.on('request', request => { if (request.method() === 'POST' && request.url().endsWith('/api/threads')) creates.push(request); });
  await page.locator('#nt-go').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  expect(creates).toHaveLength(1);
  const id = new URL(page.url()).searchParams.get('id');
  await expect.poll(async () => page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()).issue?.id, id), { intervals: [50] }).toBe('gamma');
  await expect.poll(() => fake.data.issues.find(row => row.id === 'gamma').assignee?.id, { intervals: [50] }).toBe('person');
});
test('changed owner can be confirmed without losing text', async ({ page }) => {
  await issuePage(page);
  await page.locator('#nt-message').fill('Typed while working');
  const launches = () => ctx.machine.calls.filter(call => call.path === '/v1/sessions' && call.method === 'POST').length;
  const before = launches();
  fake.data.issues.find(row => row.id === 'gamma').assignee = { id: 'other' };
  await page.locator('#nt-go').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Ari Moss');
  await dialog.getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('#nt-message')).toHaveValue('Typed while working');
  expect(launches()).toBe(before);
  await page.locator('#nt-message').fill('Edited after going back');
  await page.locator('#nt-go').click();
  await dialog.getByRole('button', { name: 'Take it anyway' }).click();
  const saved = await startedThread(page);
  expect(saved.issue.id).toBe('gamma');
  expect(saved.title).toContain('Edited after going back');
});

test('an issue nobody has any more says so', async ({ page }) => {
  await issuePage(page, 'beta');
  await expect(page.locator('.issue-hint')).toContainText('Ari Moss has this now. Starting assigns it to you. Saving for later leaves it with Ari.');
  issueRow('beta').assignee = null;
  await page.locator('#nt-go').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Nobody has LNT-42 now');
  await expect(dialog).toContainText('Its owner changed while you were writing.');
  await dialog.getByRole('button', { name: 'Take it anyway' }).click();
  const saved = await startedThread(page);
  expect(saved.issue.id).toBe('beta');
});

test('an unavailable issue can be left behind when saving, with later edits', async ({ page }) => {
  await issuePage(page);
  issueRow('gamma').team = { id: 'team-b' };
  await page.locator('#nt-save').click();
  const without = page.getByRole('button', { name: 'Save without the issue' });
  await expect(without).toBeVisible();
  await page.locator('#nt-message').fill('Edited after the refusal');
  await without.click();
  const saved = await startedThread(page);
  expect(saved.stub).toBe(true);
  expect(saved.context).toBe('Edited after the refusal');
  expect(saved.issue).toBeUndefined();
});

test('an unavailable issue can be left behind without losing the message', async ({ page }) => {
  await issuePage(page);
  await page.locator('#nt-message').fill('A message to keep');
  fake.data.issues.find(row => row.id === 'gamma').team = { id: 'team-b' };
  await page.locator('#nt-go').click();
  await expect(page.locator('#form-error')).toContainText('team');
  await expect(page.locator('#nt-message')).toHaveValue('A message to keep');
  await page.locator('#nt-message').fill('A message edited since');
  const created = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/api/threads'));
  await page.getByRole('button', { name: 'Start without the issue' }).click();
  expect((await created).postDataJSON().message).toBe('A message edited since');
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  const id = new URL(page.url()).searchParams.get('id');
  const saved = await page.evaluate(async id => (await fetch('/wheelchair/api/threads/' + id)).json(), id);
  expect(saved.issue).toBeUndefined();
  const listed = await page.evaluate(async () => (await fetch('/wheelchair/api/threads')).json());
  expect((listed.threads || listed).filter(row => row.title === 'A message edited since')).toHaveLength(1);
});

test('saving for later keeps the issue where it is and sends no Linear change', async ({ page }) => {
  await issuePage(page, 'beta');
  await page.locator('#nt-save').click();
  const saved = await startedThread(page);
  expect(saved.issue.id).toBe('beta');
  expect(saved.stub).toBe(true);
  const board = await page.evaluate(async projectPath => (await fetch('/wheelchair/api/boards?' + new URLSearchParams({ machine: 'hub', project: projectPath }))).json(), project);
  expect(board.items.find(item => item.id === saved.id).lane).toBe('up_next');
  expect(fake.requests('UpdateIssue')).toHaveLength(0);
});

test('an attachment accompanies one linked start', async ({ page }) => {
  await issuePage(page);
  await page.locator('#attachment-input').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('test') });
  const creates = posts(page, /\/api\/threads$/), messages = posts(page, /\/messages$/);
  await page.locator('#nt-go').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  expect(creates).toHaveLength(1);
  expect(messages).toHaveLength(1);
  expect(messages[0].text).toContain('Invented gamma\n\nA distinct description.');
  expect(messages[0].text).toContain('[attached: ');
  const id = new URL(page.url()).searchParams.get('id');
  const saved = await page.evaluate(async id => (await fetch('/wheelchair/api/threads/' + id)).json(), id);
  expect(saved.issue.id).toBe('gamma');
});

test('the issue page and owner dialog fit on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await issuePage(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.T8_CAPTURE) await page.screenshot({ path: process.env.T8_CAPTURE + '/new-phone.png' });
  fake.data.issues.find(row => row.id === 'gamma').assignee = { id: 'other' };
  await page.locator('#nt-go').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  if (process.env.T8_CAPTURE) await page.screenshot({ path: process.env.T8_CAPTURE + '/changed-phone.png' });
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().width <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#nt-go')).toBeFocused();
});

async function savedIdea(page, issue = 'gamma') {
  await issuePage(page, issue);
  await page.locator('#nt-save').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  await expect(page.locator('#stub-open')).toContainText('LNT-');
  await expect(page.getByRole('button', { name: 'Open and start' })).toBeEnabled();
}

test('a changed owner on a saved idea must be confirmed before opening', async ({ page }) => {
  await savedIdea(page);
  const id = new URL(page.url()).searchParams.get('id');
  await expect(page.locator('#stub-open')).toContainText('Unassigned');
  fake.data.issues.find(row => row.id === 'gamma').assignee = { id: 'other' };
  await page.getByRole('button', { name: 'Open and start' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Ari Moss has this. Starting it assigns it to you.');
  const sessions = await page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()).sessions, id);
  expect(sessions).toHaveLength(0);
  await dialog.getByRole('button', { name: 'Take it anyway' }).click();
  await expect.poll(async () => page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()).sessions.length, id), { intervals: [50] }).toBe(1);
  await expect.poll(() => fake.requests('UpdateIssue').length, { intervals: [50] }).toBe(1);
  await expect.poll(() => issueRow('gamma').assignee?.id, { intervals: [50] }).toBe('person');
});

test('a teammate owner is shown before opening an idea', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await savedIdea(page, 'beta');
  const link = page.locator('#stub-open').getByRole('link', { name: 'LNT-42' });
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.locator('#stub-open')).toContainText('Assigned to Ari Moss');
  await page.getByRole('button', { name: 'Open and start' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Ari Moss has this. Starting it assigns it to you.');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().width <= innerWidth)).toBe(true);
  if (process.env.T8_CAPTURE) {
    await page.screenshot({ path: process.env.T8_CAPTURE + '/idea-dialog-built.png' });
    const mockup = await page.context().newPage();
    await mockup.setViewportSize({ width: 390, height: 844 });
    await mockup.goto('file://' + path.resolve(__dirname, '../../docs/plans/linear-board/artifacts/mockup-take-warning-v3.html'));
    await mockup.screenshot({ path: process.env.T8_CAPTURE + '/mockup-take-warning-v3.png' });
    await mockup.close();
  }
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('button', { name: 'Open and start' })).toBeFocused();
  await page.getByRole('button', { name: 'Open and start' }).click();
  await dialog.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#stub-open')).toBeHidden();
  await expect.poll(() => issueRow('beta').assignee?.id, { intervals: [50] }).toBe('person');
});

async function groups(page) {
  fake.data.labels.push({ id: 'red', name: 'Red', isGroup: false, team: { id: 'team-a' } }, { id: 'blue', name: 'Blue', isGroup: false, team: { id: 'team-a' } });
  for (const name of ['Red', 'Blue']) {
    await page.getByRole('button', { name: '+ New group' }).click();
    await page.getByLabel('New group name').fill(name);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: `${name} (0)` })).toBeVisible();
  }
  await page.evaluate(async projectPath => { await fetch('/wheelchair/api/linear-board/settings?' + new URLSearchParams({ machine: 'hub', project: projectPath, read: '1' })); }, project);
  await expect.poll(() => fake.requests('Labels').length, { intervals: [50] }).toBeGreaterThan(1);
}
test('the issue category is selected and a saved idea keeps a chosen category', async ({ page }) => {
  await groups(page);
  fake.data.issues.find(row => row.id === 'gamma').labelIds = ['red'];
  await issuePage(page);
  await expect(page.locator('#new-group')).toHaveValue(await page.locator('#new-group option', { hasText: 'Red' }).getAttribute('value'));
  const blue = await page.locator('#new-group option', { hasText: 'Blue' }).getAttribute('value');
  await page.locator('#new-group').selectOption(blue);
  await page.locator('#nt-save').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  const id = new URL(page.url()).searchParams.get('id');
  const board = await page.evaluate(async projectPath => (await (await fetch('/wheelchair/api/boards?' + new URLSearchParams({ machine: 'hub', project: projectPath }))).json()), project);
  expect(board.items.find(item => item.id === id).group).toBe(blue);
  expect(board.items.find(item => item.id === id).lane).toBe('backlog');
  expect(fake.requests('UpdateIssue')).toHaveLength(0);
});

test('C5: a changed Linear label determines the new thread category', async ({ page }) => {
  await groups(page);
  await issuePage(page);
  const red = await page.locator('#new-group option', { hasText: 'Red' }).getAttribute('value');
  const blue = await page.locator('#new-group option', { hasText: 'Blue' }).getAttribute('value');
  await page.locator('#new-group').selectOption(red);
  fake.data.issues.find(row => row.id === 'gamma').labelIds = ['blue'];
  await page.locator('#nt-go').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  const id = new URL(page.url()).searchParams.get('id');
  const board = await page.evaluate(async projectPath => (await (await fetch('/wheelchair/api/boards?' + new URLSearchParams({ machine: 'hub', project: projectPath }))).json()), project);
  expect(board.items.find(item => item.id === id).group).toBe(blue);
  await expect.poll(() => fake.requests('UpdateIssue').length, { intervals: [50] }).toBe(1);
  await expect.poll(() => issueRow('gamma').assignee?.id, { intervals: [50] }).toBe('person');
  const { input } = fake.requests('UpdateIssue')[0].body.variables;
  expect(input.addedLabelIds).toBeUndefined();
  expect(input.removedLabelIds).toBeUndefined();
  expect(input.assigneeId).toBe('person');
  expect(issueRow('gamma').labelIds).toEqual(['blue']);
});


test('C3: a ready idea with a merged parent checks its new owner', async ({ page }) => {
  await savedIdea(page);
  const id = new URL(page.url()).searchParams.get('id');
  const parent = await thread(ctx, { project, title: 'Parent work' });
  const parentFile = path.join(ctx.state, 'threads', parent.id + '.json');
  const mergedParent = JSON.parse(await fs.readFile(parentFile, 'utf8'));
  onto(mergedParent, beforeRound2());
  await fs.writeFile(parentFile, JSON.stringify(mergedParent, null, 2));
  const file = path.join(ctx.state, 'threads', id + '.json');
  const idea = JSON.parse(await fs.readFile(file, 'utf8'));
  Object.assign(idea, { parent: parent.id, parent_title: 'Parent work', depends_on_parent: true, ready: true });
  await fs.writeFile(file, JSON.stringify(idea, null, 2));
  await page.reload();
  await expect(page.locator('#stub-open')).toContainText('has merged');
  await expect(page.locator('#stub-open')).toContainText('Unassigned');
  fake.data.issues.find(row => row.id === 'gamma').assignee = { id: 'other' };
  await page.getByRole('button', { name: 'Open and start' }).click();
  await expect(page.getByRole('dialog')).toContainText('Ari Moss');
  expect(await page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()).sessions.length, id)).toBe(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Take it anyway' }).click();
  await expect.poll(() => fake.requests('UpdateIssue').length, { intervals: [50] }).toBe(1);
  await expect.poll(() => issueRow('gamma').assignee?.id, { intervals: [50] }).toBe('person');
  await expect.poll(async () => page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()).sessions.length, id), { intervals: [50] }).toBe(1);
});

test('an idea assigned to me opens without a dialog', async ({ page }) => {
  await savedIdea(page, 'alpha');
  await expect(page.locator('#stub-open')).toContainText('Assigned to you');
  await page.getByRole('button', { name: 'Open and start' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('#stub-open')).toBeHidden();
});

test('an idea opens while its issue is being created', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/new`);
  await page.locator('#nt-message').fill('A future issue');
  await page.locator('#nt-save').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  const id = new URL(page.url()).searchParams.get('id');
  const held = fake.hold('CreateIssue');
  try {
    const status = await page.evaluate(async ({ id, projectPath }) => (await fetch('/wheelchair/api/linear-board/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: projectPath, thread: id, title: 'A future issue', description: '', team_id: 'team-a' }) })).status, { id, projectPath: project });
    expect(status).toBe(200);
    await held.waitUntilHeld;
    await page.reload();
    await expect(page.getByRole('button', { name: 'Open and start' })).toBeEnabled();
    const issue = await page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()).issue, id);
    expect(issue.status).toBe('creating');
    expect(issue.identifier).toBeNull();
    const opening = page.waitForRequest(request => request.method() === 'POST' && request.url().endsWith('/open'));
    await page.getByRole('button', { name: 'Open and start' }).click();
    expect((await opening).postDataJSON().linear.seen).toEqual(issue.seen);
    await expect.poll(async () => page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()).sessions.length, id), { intervals: [50] }).toBe(1);
  } finally { held.release(); }
});

test('an open idea shows a new owner and a new issue number by itself', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/new`);
  await page.locator('#nt-message').fill('A future issue');
  await page.locator('#nt-save').click();
  const { id } = await startedThread(page);
  const line = page.locator('#stub-open .stub-issue');
  await expect(line).toBeHidden();
  const held = fake.hold('CreateIssue');
  try {
    await page.evaluate(({ id, projectPath }) => fetch('/wheelchair/api/linear-board/create', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: projectPath, thread: id, title: 'A future issue', description: '', team_id: 'team-a' }) }), { id, projectPath: project });
    await held.waitUntilHeld;
    await expect(line).toHaveText('Creating issue…', { timeout: 15000 });
  } finally { held.release(); }
  await expect(line).toContainText(/[A-Z]+-\d+ · Unassigned/, { timeout: 15000 });
  const row = fake.data.issues.find(issue => issue.title === 'A future issue');
  row.assignee = { id: 'other' };
  row.updatedAt = new Date().toISOString();
  await page.evaluate(projectPath => fetch('/wheelchair/api/linear-board/settings?' + new URLSearchParams({ machine: 'hub', project: projectPath, read: '1' })), project);
  await expect(line).toContainText('Assigned to Ari Moss', { timeout: 15000 });
});

test('an idea whose first issue read failed still asks before taking a teammate\'s issue', async ({ page }) => {
  await savedIdea(page, 'beta');
  let failing = true;
  await page.route(/\/api\/threads\/[^/?]+$/, route => failing ? route.fulfill({ status: 502, body: '{}' }) : route.continue());
  await page.reload();
  const open = page.getByRole('button', { name: 'Open and start' });
  await expect(open).toBeEnabled();
  await open.click();
  await expect(page.getByText('Could not open: http 502')).toBeVisible();
  failing = false;
  await open.click();
  await expect(page.getByRole('dialog')).toContainText('Ari Moss has this.');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('a finished issue of a teammate opens without a dialog', async ({ page }) => {
  await savedIdea(page, 'beta');
  fake.data.states.push({ id: 'done-x', name: 'Done', type: 'completed', position: 9, team: { id: 'team-a' } });
  Object.assign(issueRow('beta'), { state: { id: 'done-x' }, updatedAt: new Date().toISOString() });
  await page.evaluate(projectPath => fetch('/wheelchair/api/linear-board/settings?' + new URLSearchParams({ machine: 'hub', project: projectPath, read: '1' })), project);
  await expect(page.locator('#stub-open .stub-issue')).toContainText('Done in Linear', { timeout: 15000 });
  await page.getByRole('button', { name: 'Open and start' }).click();
  await expect(page.locator('#stub-open')).toBeHidden();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('a changed owner with an attachment sends the message once', async ({ page }) => {
  await issuePage(page);
  await page.locator('#attachment-input').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('test') });
  fake.data.issues.find(row => row.id === 'gamma').assignee = { id: 'other' };
  const creates = posts(page, /\/api\/threads$/), messages = posts(page, /\/messages$/);
  await page.locator('#nt-go').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Take it anyway' }).click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  expect(creates).toHaveLength(2);
  expect(creates[0].linear.seen.assignee_id).toBeNull();
  expect(creates[1].linear.seen.assignee_id).toBe('other');
  expect(messages).toHaveLength(1);
  expect(messages[0].text).toContain('Invented gamma');
  const id = new URL(page.url()).searchParams.get('id');
  const saved = await page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()), id);
  expect(saved.issue.id).toBe('gamma');
  expect(ctx.machine.calls.filter(call => call.path === '/v1/uploads')).toHaveLength(1);
});

test('an unavailable issue with an attachment starts once without the link', async ({ page }) => {
  await issuePage(page);
  await page.locator('#nt-message').fill('Keep this text');
  await page.locator('#attachment-input').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('test') });
  fake.data.issues.find(row => row.id === 'gamma').team = { id: 'team-b' };
  await page.locator('#nt-go').click();
  await expect(page.locator('#form-error')).toContainText('team');
  const messages = posts(page, /\/messages$/);
  await page.getByRole('button', { name: 'Start without the issue' }).click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  expect(messages).toHaveLength(1);
  expect(messages[0].text).toContain('Keep this text');
  const id = new URL(page.url()).searchParams.get('id');
  const saved = await page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()), id);
  expect(saved.issue).toBeUndefined();
  expect(ctx.machine.calls.filter(call => call.path === '/v1/uploads')).toHaveLength(1);
});

test('refresh leaves a take-on dialog open and returns focus', async ({ page }) => {
  await page.clock.install();
  await savedIdea(page, 'beta');
  const opener = page.getByRole('button', { name: 'Open and start' });
  await opener.click();
  const dialog = page.getByRole('dialog');
  const back = dialog.getByRole('button', { name: 'Cancel' });
  await back.focus();
  await page.clock.runFor(5100);
  await expect(dialog).toBeVisible();
  await expect(back).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});

test('a missing issue offers an ordinary new thread', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/new?machine=hub&project=${encodeURIComponent(project)}&linear_issue=missing`);
  await expect(page.locator('.issue-hint')).toContainText('Could not load this issue');
  await expect(page.locator('#nt-go')).toBeDisabled();
  await expect(page.getByRole('link', { name: 'Start an ordinary new thread' })).toHaveAttribute('href', '/wheelchair/app/new');
});

test('the issue form and changed-owner dialog fit the mockup viewports', async ({ page }) => {
  ctx.machine.branchAnswer = () => ({ status: 200, body: { default: 'main', branches: ['main'] } });
  fake.data.people.push({ id: 'third', name: 'Tess Park', teamIds: ['team-a'] });
  await groups(page);
  fake.data.issues.find(row => row.id === 'beta').labelIds = ['red'];
  await page.setViewportSize({ width: 1280, height: 900 });
  await issuePage(page, 'beta');
  await expect(page.locator('#new-group')).toBeVisible();
  if (process.env.T8_CAPTURE) await page.screenshot({ path: process.env.T8_CAPTURE + '/desktop-built.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  if (process.env.T8_CAPTURE) await page.screenshot({ path: process.env.T8_CAPTURE + '/phone-built.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  fake.data.issues.find(row => row.id === 'beta').assignee = { id: 'third' };
  await page.locator('#nt-go').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Tess Park');
  expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  if (process.env.T8_CAPTURE) {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: process.env.T8_CAPTURE + '/changed-built.png' });
    for (const [name, width, height] of [['mockup-new-thread-desktop-v2', 1280, 900], ['mockup-new-thread-phone-v2', 390, 844], ['mockup-take-changed-before-send', 390, 844]]) {
      await page.setViewportSize({ width, height });
      await page.goto('file://' + path.resolve(__dirname, '../../docs/plans/linear-board/artifacts/' + name + '.html'));
      await page.screenshot({ path: process.env.T8_CAPTURE + '/' + name + '.png' });
    }
  }
});

test('starting an idea before its parent merges asks about a teammate', async ({ page }) => {
  await savedIdea(page, 'beta');
  const id = new URL(page.url()).searchParams.get('id');
  const parent = await thread(ctx, { project, title: 'Unmerged work' });
  const file = path.join(ctx.state, 'threads', id + '.json');
  const idea = JSON.parse(await fs.readFile(file, 'utf8'));
  Object.assign(idea, { parent: parent.id, parent_title: 'Unmerged work', depends_on_parent: true, ready: false });
  await fs.writeFile(file, JSON.stringify(idea, null, 2));
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start now anyway' })).toBeEnabled();
  await page.getByRole('button', { name: 'Start now anyway' }).click();
  await expect(page.getByRole('dialog')).toContainText('Ari Moss has this. Starting it assigns it to you.');
  expect(await page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()).sessions.length, id)).toBe(0);
  await page.getByRole('dialog').getByRole('button', { name: 'Continue' }).click();
  await expect.poll(async () => page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()).sessions.length, id), { intervals: [50] }).toBe(1);
});
