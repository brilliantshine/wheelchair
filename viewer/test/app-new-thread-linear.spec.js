'use strict';
const { test, expect } = require('@playwright/test');
const { setup, close, thread } = require('./helpers/app');
const { signIn } = require('./helpers/app-threads-world');
const { startFakeLinear } = require('./helpers/linear');
const { seedBoardWorkspace } = require('./helpers/linear-service');
let ctx, fake;
const project = '/tmp/lantern';
async function capture(page, name) { if (process.env.BOARD_CAPTURES) await page.screenshot({ path: `${process.env.BOARD_CAPTURES}/${name}.png` }); }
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
test.afterEach(async () => { await close(ctx); await fake.close(); });


async function issuePage(page, id = 'gamma') {
  await page.goto(`${ctx.server.url}/app/new?machine=hub&project=${encodeURIComponent(project)}&linear_issue=${id}`);
  await expect(page.locator('.issue-hint')).toContainText('LNT-');
}
test('issue fills the message and preserves the ordinary draft', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/new`);
  await page.locator('#nt-message').fill('A separate draft');
  await issuePage(page);
  await expect(page.locator('#nt-message')).toHaveValue('Invented gamma\n\nA distinct description.');
  await expect(page.locator('#nt-machine')).toBeDisabled();
  await expect(page.locator('#nt-project')).toBeDisabled();
  await page.goto(`${ctx.server.url}/app/new`);
  await expect(page.locator('#nt-message')).toHaveValue('A separate draft');
});
test('starting links the issue and assigns it to me', async ({ page }) => {
  await issuePage(page);
  await page.locator('#nt-go').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  const id = new URL(page.url()).searchParams.get('id');
  await expect.poll(async () => page.evaluate(async id => (await (await fetch('/wheelchair/api/threads/' + id)).json()).issue?.id, id), { intervals: [50] }).toBe('gamma');
  await expect.poll(() => fake.data.issues.find(row => row.id === 'gamma').assignee?.id, { intervals: [50] }).toBe('person');
});
test('changed owner can be confirmed without losing text', async ({ page }) => {
  await issuePage(page);
  await page.locator('#nt-message').fill('Typed while working');
  fake.data.issues.find(row => row.id === 'gamma').assignee = { id: 'other' };
  await page.locator('#nt-go').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Ari Moss');
  await dialog.getByRole('button', { name: 'Go back' }).click();
  await expect(page.locator('#nt-message')).toHaveValue('Typed while working');
  await page.locator('#nt-go').click();
  await dialog.getByRole('button', { name: 'Take it anyway' }).click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
});
