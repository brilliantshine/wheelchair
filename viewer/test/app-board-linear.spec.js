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
  const issue = (id, number, assignee) => ({ id, number, identifier: `LNT-${number}`, url: `https://example.invalid/${id}`, title: `Invented ${id}`, description: '', team: { id: 'team-a' }, state: { id: id === 'beta' ? 'next-a' : id === 'gamma' ? 'back-a' : 'open-a' }, assignee: assignee && { id: assignee }, creator: { id: 'person' }, labelIds: [], createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z', archivedAt: null });
  fake.data.issues.push(issue('alpha', 41, 'person'), issue('beta', 42, 'other'), issue('gamma', 43, null));
  ctx = await setup({ env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_CHECK_GAP_MS: '0' } });
  await thread(ctx, { project, title: 'Lantern thread' });
  await thread(ctx, { project, title: 'Second thread' });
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
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return page.locator('.board-card').count(); }, { intervals: [50] }).toBe(5);
});
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); await close(ctx); await fake.close(); });
async function showHandoff(page, state, pickup) {
  await page.route('**/api/boards?**', async route => {
    const response = await route.fetch(), board = await response.json();
    const item = board.items.find(item => item.issue?.id === 'alpha');
    const status = typeof state === 'function' ? state() : state;
    if (state === 'ready' && item) board.items = [item, ...board.items.filter(row => row !== item)];
    if (item) item.issue.handoff = {
      state: status, pickup_id: 'opaque-pickup', from: 'Ari Moss',
      repository: 'github.com/synthetic/lantern', filename: 'handoff-lnt-41.json',
      size_bytes: status === 'return' ? 512 : 49_152, shared_at: '2026-01-01T17:34:00Z',
      ...(status === 'blocked' ? { reason_kind: 'repository-access', branch: 'wc/9876abcdef01', head: '0123abc' } : {})
    };
    await route.fulfill({ response, json: status === 'blocked' ? { ...board, items: [item] } : board });
  });
  const requests = [];
  await page.route('**/api/linear-board/handoff-pickup', async route => {
    expect(route.request().method()).toBe('POST');
    requests.push(route.request().postDataJSON());
    await pickup(route);
  });
  await page.evaluate(() => window.WCProjectBoard.refresh());
  return requests;
}
const pickupBody = { machine: 'hub', project, issue: 'alpha', pickup_id: 'opaque-pickup' };
test('phone picks up a handoff in one step and opens the returned thread', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { id } = await thread(ctx, { project, title: 'Imported work' });
  const requests = await showHandoff(page, 'ready', route => route.fulfill({ json: { id, outcome: 'imported' } }));
  const card = page.locator('.board-card[data-item-id="linear:alpha"]');
  await expect(card.getByRole('link', { name: 'Start →' })).toHaveCount(0);
  await expect(card).toContainText('handoff-lnt-41.json');
  const shared = await page.evaluate(() => new Date('2026-01-01T17:34:00Z').toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));
  await expect(card.getByText(`48 KB · ${shared}`, { exact: true })).toBeInViewport({ ratio: 1 });
  await capture(page, 'recipient-pickup-phone');
  await page.getByRole('button', { name: 'Board options' }).click();
  await expect(page.getByRole('textbox', { name: 'Search threads' })).toBeVisible();
  const options = page.getByRole('button', { name: 'Fewer options' });
  const before = await options.elementHandle();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.waitForFunction(node => !node.isConnected, before);
  await expect(options).toBeFocused();
  await options.click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await card.getByRole('button', { name: 'Pick up handoff →' }).click();
  await expect(page).toHaveURL(new RegExp('/app/thread\\?id=' + id + '$'));
  expect(requests).toEqual([pickupBody]);
});
test('phone checks access without claiming and then explicitly picks up', { tag: '@firefox' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { id } = await thread(ctx, { project, title: 'Imported work' });
  const boardUrl = page.url();
  let state = 'blocked', canRead = false;
  const requests = await showHandoff(page, () => state, route => {
    if (!route.request().postDataJSON().check_only) return route.fulfill({ json: { id, outcome: 'imported' } });
    if (!canRead) return route.fulfill({ status: 403, json: { error: 'access-required', detail: 'Repository access is still missing.' } });
    state = 'ready';
    return route.fulfill({ json: { outcome: 'ready' } });
  });
  const card = page.locator('.board-card[data-item-id="linear:alpha"]');
<<<<<<< HEAD
  const retry = card.getByRole('button', { name: 'Check access again' }), fallback = page.locator('.board-linear-handoff-fallback');
  await expect(page.locator('.board-linear-handoff-banner').getByText('Repository access is missing for this handoff. Nothing has been changed in Linear or on your branch.', { exact: true })).toBeVisible();
  await expect(card.getByRole('link', { name: 'View attachment in Linear ↗' })).toHaveAttribute('href', 'https://example.invalid/alpha');
=======
  const attachment = card.getByRole('link', { name: 'View attachment in Linear ↗' }), retry = card.getByRole('button', { name: 'Check access again' });
  const fallback = page.locator('.board-lane[data-col-id="active"] + .board-linear-handoff-fallback');
  await expect(attachment).toHaveAttribute('href', 'https://example.invalid/alpha');
>>>>>>> 79e08c866aa66263447e8602a7a70bb1711b347a
  await expect(card.locator('.board-linear-handoff-summary')).toHaveText(/Missing GitHub repository access.*github\.com\/synthetic\/lantern.*wc\/9876abcdef01 @ 0123abc/);
  await expect(retry).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const [linkBox, retryBox, actionsBox] = await Promise.all([attachment, retry, card.locator('.board-linear-handoff-actions')].map(action => action.boundingBox()));
  expect([linkBox.x, retryBox.x, linkBox.width, retryBox.width]).toEqual([actionsBox.x, actionsBox.x, actionsBox.width, actionsBox.width]);
  expect(linkBox.y + linkBox.height).toBeLessThan(retryBox.y);
  await expect(fallback.getByRole('link', { name: 'Open LNT-41 in Linear ↗' })).toHaveAttribute('href', 'https://example.invalid/alpha');
  await fallback.scrollIntoViewIfNeeded();
  await expect(fallback).toBeInViewport({ ratio: 1 });
  await capture(page, 'recipient-blocked-phone');
  await retry.click();
  await expect(page.getByRole('alert')).toHaveText('Repository access is still missing.');
  canRead = true;
  await retry.click();
  await expect(page.locator('.board-linear-handoff-fallback')).toHaveCount(0);
  await expect(page).toHaveURL(boardUrl);
  await card.getByRole('button', { name: 'Pick up handoff →' }).click();
  await expect(page).toHaveURL(new RegExp('/app/thread\\?id=' + id + '$'));
  expect(requests).toEqual([{ ...pickupBody, check_only: true }, { ...pickupBody, check_only: true }, pickupBody]);
});
async function linkLanternIssue(page) {
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Link an existing issue' }).click();
  await dialog.getByRole('button', { name: /LNT-41/ }).click();
  await expect(card).toContainText('LNT-41');
  return card;
}
test('desktop offers a return on the original linked thread', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const card = await linkLanternIssue(page);
  const id = await card.getAttribute('data-item-id');
  const requests = await showHandoff(page, 'return', route => route.fulfill({ json: { id, outcome: 'opened' } }));
  await expect(card.locator('.board-meta .board-pill:nth-child(-n+2)')).toHaveText(['Newer handoff', 'Handed off']);
  await expect(card.getByRole('link', { name: 'Open →' })).toHaveAttribute('href', '/wheelchair/app/thread?id=' + id);
  await expect(page.locator('.board-card[data-item-id="linear:alpha"]')).toHaveCount(0);
  await expect(card.locator('.board-linear-handoff-summary')).toContainText('512 B');
  await expect(card.locator('.board-linear-issue > .board-linear-thread-id:visible')).toHaveText('wc-' + id.slice(0, 4));
  await capture(page, 'recipient-board-desktop-v2');
  await card.getByRole('button', { name: 'Pick up return →' }).click();
  await expect(page).toHaveURL(new RegExp('/app/thread\\?id=' + id + '$'));
  expect(requests).toEqual([pickupBody]);
});

test('issue cards show owners and support number and owner search', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await capture(page, 'board-desktop');
  const alpha = page.locator('.board-card').filter({ hasText: 'Invented alpha' });
  await expect(alpha).toContainText('Linear issue'); await expect(alpha).toContainText('You');
  await expect(alpha.getByRole('link', { name: 'Start →' })).toHaveAttribute('href', /linear_issue=alpha/);
  await expect(alpha.getByRole('link', { name: 'LNT-41' })).toHaveAttribute('href', 'https://example.invalid/alpha');
  await expect(alpha.getByRole('link', { name: 'LNT-41' })).toHaveAttribute('target', '_blank');
  await expect(alpha.getByRole('link', { name: 'LNT-41' })).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(page.locator('.board-card').filter({ hasText: 'Invented beta' })).toContainText('Ari Moss');
  await expect(page.locator('.board-card').filter({ hasText: 'Invented gamma' })).toContainText('Nobody');
  const search = page.getByLabel('Search threads');
  await search.fill('LNT-41'); await expect(page.locator('.board-card')).toHaveCount(1);
  await search.fill('You'); await expect(page.locator('.board-card')).toHaveCount(1);
  await search.fill('Ari Moss'); await expect(page.locator('.board-card')).toHaveCount(1);
  await expect(page.locator('.board-card')).toContainText('Invented beta');
});

test('link and unlink preserve dialog focus and refresh the board', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, 'board-phone');
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await page.setViewportSize({ width: 1280, height: 900 });
  await capture(page, 'link-actions');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('dialog').getByRole('button', { name: 'Link an existing issue' }).click();
  const dialog = page.getByRole('dialog'); const search = dialog.getByLabel('Search issues');
  await search.fill('LNT-41'); await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(search).toBeFocused(); await expect(search).toHaveValue('LNT-41');
  await expect(dialog.getByRole('button', { name: /LNT-41/ })).toBeVisible();
  await capture(page, 'link-issue');
  await search.press('Shift+Tab'); await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0);
  await expect(card.getByRole('button', { name: 'Actions for Lantern thread' })).toBeFocused();
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Link an existing issue' }).click();
  await dialog.getByLabel('Search issues').fill('LNT-41');
  await dialog.getByRole('button', { name: /LNT-41/ }).click();
  await expect(card).toContainText('LNT-41');
  await expect(card.getByRole('button', { name: 'Actions for Lantern thread' })).toBeFocused();
  await expect(card).toContainText('You');
  await page.setViewportSize({ width: 1280, height: 900 });
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await capture(page, 'card-actions');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(card.getByRole('link', { name: 'LNT-41' })).toHaveAttribute('rel', 'noopener noreferrer');
  await page.locator('.board-card').filter({ hasText: 'Second thread' }).getByRole('button', { name: 'Actions for Second thread' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Link an existing issue' }).click();
  await dialog.getByLabel('Search issues').fill('LNT-41');
  await expect(dialog.getByRole('button', { name: /LNT-41/ })).toBeDisabled();
  await expect(dialog).toContainText('Already linked to Lantern thread.');
  await page.keyboard.press('Escape');
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Unlink LNT-41' }).click();
  await capture(page, 'unlink');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(card).toContainText('LNT-41');
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Unlink LNT-41' }).click();
  await dialog.getByRole('button', { name: 'Unlink', exact: true }).click();
  await expect(page.locator('.board-card').filter({ hasText: 'Invented alpha' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Actions for Lantern thread' })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

async function refreshLinear(page) {
  await page.evaluate(async projectPath => {
    const query = new URLSearchParams({ machine: 'hub', project: projectPath });
    const current = await (await fetch('/wheelchair/api/linear-board/settings?' + query)).json();
    await fetch('/wheelchair/api/linear-board/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: projectPath, rev: current.rev, on: true, follow: { kind: 'team', id: 'team-a' } }) });
  }, project);
}
test('finished and deleted linked issues keep their notes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const card = await linkLanternIssue(page);
  fake.data.issues[0].state = { id: 'done-a' };
  await refreshLinear(page);
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Done in Linear');
  await capture(page, 'done');
  fake.data.states.push({ id: 'cancel-a', name: 'Cancelled', type: 'canceled', position: 3, team: { id: 'team-a' } });
  fake.data.issues[0].state = { id: 'cancel-a' };
  await refreshLinear(page);
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Cancelled in Linear');
  fake.data.issues.splice(0, 1);
  await refreshLinear(page);
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Deleted in Linear, or you no longer have access');
  await expect(card.getByRole('button', { name: 'Unlink issue' })).toBeVisible();
  await capture(page, 'deleted');
  await card.getByRole('button', { name: 'Unlink issue' }).click();
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(card.getByRole('button', { name: 'Unlink issue' })).toBeFocused();
  await card.getByRole('button', { name: 'Unlink issue' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Unlink', exact: true }).click();
  await expect(card).not.toContainText('Deleted in Linear');
});

test('local groups and the off switch change the board presentation', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('button', { name: '+ New group' }).click();
  await page.getByLabel('New group name').fill('Sketches');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sketches (0)' })).toBeVisible();
  await page.getByRole('button', { name: 'By topic' }).click();
  await expect(page.locator('.board-lane[data-col-name="Sketches"]')).toContainText('On this board only');
  await capture(page, 'topic');
  await page.evaluate(async projectPath => {
    const query = new URLSearchParams({ machine: 'hub', project: projectPath });
    const current = await (await fetch('/wheelchair/api/linear-board/settings?' + query)).json();
    await fetch('/wheelchair/api/linear-board/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: projectPath, rev: current.rev, on: false, follow: { kind: 'team', id: 'team-a' } }) });
  }, project);
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(page.locator('.board-card')).toHaveCount(2);
  expect(await page.locator('body').innerText()).not.toContain('Linear');
  await expect(page.locator('.board-linear-menu-button')).toHaveCount(0);
});

test('connection banners explain offline and ended sign-in', async ({ page }) => {
  fake.data.projects.push({ id: 'both', name: 'Lantern work', teamIds: ['team-a', 'team-b'] });
  await page.evaluate(async projectPath => {
    const query = new URLSearchParams({ machine: 'hub', project: projectPath });
    const current = await (await fetch('/wheelchair/api/linear-board/settings?' + query)).json();
    await fetch('/wheelchair/api/linear-board/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: projectPath, rev: current.rev, on: true, follow: { kind: 'project', id: 'both' } }) });
  }, project);
  const checkCreate = async sentence => {
    const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
    await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Create an issue' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText(sentence);
    await expect(dialog.getByLabel('Team')).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: 'Create issue', exact: true })).toBeDisabled();
    await expect(dialog.getByLabel('Title')).toBeEditable();
    await expect(dialog.getByLabel('Description')).toBeEditable();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
  };
  await page.setViewportSize({ width: 1280, height: 900 });
  const check = async () => page.evaluate(async projectPath => {
    const query = new URLSearchParams({ machine: 'hub', path: projectPath });
    const { workspace } = await (await fetch('/wheelchair/api/settings/linear/project?' + query)).json();
    await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: workspace.id }) });
    await window.WCProjectBoard.refresh();
  }, project);
  fake.fail('Viewer', { status: 503, times: 10 });
  await check();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return page.locator('.board-linear-banner').textContent().catch(() => ''); }, { intervals: [50] }).toContain('Can’t reach Linear');
  await expect(page.locator('.board-linear-banner')).toHaveText('Can’t reach Linear. The board still works. We’ll keep trying.');
  await checkCreate('Linear can’t be reached. Try again when it is available.');
  await capture(page, 'offline');
  await page.setViewportSize({ width: 390, height: 844 });
  fake.fail('Viewer', { status: 503, times: 0 });
  fake.revokeAll();
  await check();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return page.locator('.board-linear-banner').textContent().catch(() => ''); }, { intervals: [50] }).toContain('signed out of Linear');
  await expect(page.locator('.board-linear-banner a')).toHaveAttribute('href', /machine=hub.*project=%2Ftmp%2Flantern.*tab=settings#linear/);
  await checkCreate('You’re signed out of Linear. Reconnect in project settings.');
  await capture(page, 'signed-out');
});

test('topic view names teams missing a category label', async ({ page }) => {
  fake.data.projects.push({ id: 'both', name: 'Lantern work', teamIds: ['team-a', 'team-b'] });
  fake.data.labels.push({ id: 'sketch', name: 'Sketches', isGroup: false, team: { id: 'team-a' } });
  await page.getByRole('button', { name: '+ New group' }).click();
  await page.getByLabel('New group name').fill('Sketches');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sketches (0)' })).toBeVisible();
  await page.evaluate(async projectPath => {
    const query = new URLSearchParams({ machine: 'hub', project: projectPath });
    const current = await (await fetch('/wheelchair/api/linear-board/settings?' + query)).json();
    await fetch('/wheelchair/api/linear-board/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: projectPath, rev: current.rev, on: true, follow: { kind: 'project', id: 'both' } }) });
  }, project);
  await page.getByRole('button', { name: 'By topic' }).click();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return page.locator('.board-lane[data-col-name="Sketches"]').textContent(); }, { intervals: [50] }).toContain('No matching Linear label in Beta');
});

test('quick manage moves an issue card by desktop drag and phone hold', async ({ page }) => {
  const card = page.locator('.board-card').filter({ hasText: 'Invented alpha' });
  await page.getByRole('button', { name: 'Quick manage' }).click();
  const from = await card.boundingBox();
  const destination = page.locator('.board-lane[data-col-id="someday"]');
  const to = await destination.boundingBox();
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, to.y + 65, { steps: 8 });
  await page.mouse.up();
  await expect(card).toHaveAttribute('data-col-id', 'someday');
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(card).toHaveAttribute('data-col-id', 'someday');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Someday', exact: true }).click();
  await card.scrollIntoViewIfNeeded();
  const source = await card.boundingBox();
  await page.mouse.move(source.x + 20, source.y + 20);
  await page.mouse.down();
  await expect(page.locator('.board-picked-bar')).toBeVisible();
  await page.mouse.up();
  const target = page.locator('.board-lane[data-col-id="backlog"] .board-lane-head');
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  await page.mouse.move(box.x + 80, box.y + 20);
  await page.mouse.down();
  await expect(page.locator('.board-picked-bar')).toHaveCount(0);
  await page.mouse.up();
  await expect(card).toHaveAttribute('data-col-id', 'backlog');
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(card).toHaveAttribute('data-col-id', 'backlog');
});

test('Linear dialog follows the light theme', async ({ page }) => {
  await page.evaluate(() => {
    const token = window.wcTheme.acquire();
    const current = window.wcTheme.current().metadata;
    window.wcTheme.preview(token, { ...current, mode: 'light' });
  });
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Link an existing issue' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(dialog.getByLabel('Search issues')).toBeVisible();
});

test('reassignment picker searches, traps focus and sends the selected owner', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = page.locator('.board-card').filter({ hasText: 'Invented alpha' });
  await card.getByRole('button', { name: 'Reassign Invented alpha' }).click();
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Ari Moss' })).toBeVisible();
  await expect(page.getByRole('dialog').locator('.board-linear-result')).toHaveText(['Nobody', 'Me · Rin Bell ✓', 'Ari Moss']);
  await capture(page, 'reassign');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const dialog = page.getByRole('dialog');
  const search = dialog.getByLabel('Search people');
  await search.fill('Ari');
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('Ari');
  await expect(dialog.locator('.board-linear-result')).toHaveText(['Ari Moss']);
  await search.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(search).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card.getByRole('button', { name: 'Reassign Invented alpha' })).toBeFocused();
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(card.getByRole('button', { name: 'Reassign Invented alpha' })).toBeFocused();
  await card.getByRole('button', { name: 'Actions for Invented alpha' }).click();
  await dialog.getByRole('button', { name: 'Reassign issue' }).click();
  await dialog.getByRole('button', { name: 'Ari Moss' }).click();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Ari Moss');
});

test('teammate issue asks before going to the new thread', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = page.locator('.board-card').filter({ hasText: 'Invented beta' });
  await page.getByRole('button', { name: 'Up next', exact: true }).click();
  await card.getByRole('link', { name: 'Start →' }).click();
  await expect(page.getByRole('dialog')).toContainText('Ari Moss has this issue.');
  await capture(page, 'take-warning');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
  await expect(card.getByRole('link', { name: 'Start →' })).toBeFocused();
  await expect(page).toHaveURL(/tab=board/);
  await card.getByRole('link', { name: 'Start →' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/linear_issue=beta/);
});

test('creation waits for confirmation and preserves a refused form', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Create an issue' }).click();
  let dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Create issue', exact: true })).toBeEnabled();
  await expect(dialog.getByLabel('Title')).toHaveValue('Lantern thread');
  await capture(page, 'create-issue');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await dialog.getByLabel('Title').fill('Invented creation');
  await dialog.getByLabel('Description').fill('A description for the issue.');
  expect(fake.requests('CreateIssue')).toHaveLength(0);
  await expect(dialog.getByLabel('Team')).toHaveCount(0);
  fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  const held = fake.hold('CreateIssue');
  try {
    await dialog.getByRole('button', { name: 'Create issue', exact: true }).click();
    await expect.poll(() => fake.requests('CreateIssue').length, { intervals: [50] }).toBe(1);
    await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Creating issue…');
  } finally { held.release(); }
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Linear refused to create');
  await card.getByRole('button', { name: 'Try again' }).click();
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await page.keyboard.press('Escape');
  await expect(card.getByRole('button', { name: 'Try again' })).toBeFocused();
  await card.getByRole('button', { name: 'Try again' }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Title')).toHaveValue('Invented creation');
  await expect(dialog.getByLabel('Description')).toHaveValue('A description for the issue.');
  await dialog.getByRole('button', { name: 'Create issue', exact: true }).click();
  await expect.poll(() => fake.requests('CreateIssue').length, { intervals: [50] }).toBe(2);
  expect(fake.requests('CreateIssue')[1].body.variables.input).toMatchObject({ title: 'Invented creation', description: 'A description for the issue.' });
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toMatch(/EX-\d+/);
  const second = page.locator('.board-card').filter({ hasText: 'Second thread' });
  await second.getByRole('button', { name: 'Actions for Second thread' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Create an issue' }).click();
  fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await page.getByRole('dialog').getByRole('button', { name: 'Create issue', exact: true }).click();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return second.textContent(); }, { intervals: [50] }).toContain('Linear refused to create');
  await second.getByRole('button', { name: 'Dismiss' }).click();
  await expect(second).not.toContainText('Linear refused to create');
});

test('linked issue can be assigned to a teammate, nobody and me', async ({ page }) => {
  const card = await linkLanternIssue(page);
  for (const [name, id, label] of [['Ari Moss', 'other', 'Ari Moss'], ['Nobody', null, 'Nobody'], ['Me · Rin Bell', 'person', 'You']]) {
    await card.getByRole('button', { name: 'Reassign Lantern thread' }).click();
    await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
    await expect.poll(() => fake.data.issues.find(issue => issue.id === 'alpha').assignee?.id || null, { intervals: [50] }).toBe(id);
    await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain(label);
  }
});

test('creation chooses a team and shows its pending state', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  fake.data.projects.push({ id: 'both', name: 'Lantern work', teamIds: ['team-a', 'team-b'] });
  await page.evaluate(async projectPath => {
    const query = new URLSearchParams({ machine: 'hub', project: projectPath });
    const current = await (await fetch('/wheelchair/api/linear-board/settings?' + query)).json();
    await fetch('/wheelchair/api/linear-board/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: projectPath, rev: current.rev, on: true, follow: { kind: 'project', id: 'both' } }) });
    await window.WCProjectBoard.refresh();
  }, project);
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Create an issue' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Team').selectOption('team-b');
  await dialog.getByLabel('Description').fill('Details for a future issue.');
  await capture(page, 'create-multiple');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(fake.requests('CreateIssue')).toHaveLength(0);
  fake.fail('CreateIssue', { code: 'FORBIDDEN' });
  await dialog.getByRole('button', { name: 'Create issue', exact: true }).click();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Linear refused to create');
  await card.getByRole('button', { name: 'Try again' }).click();
  await expect(dialog.getByLabel('Team')).toHaveValue('team-b');
  const held = fake.hold('CreateIssue');
  try {
    await dialog.getByRole('button', { name: 'Create issue', exact: true }).click();
    await expect.poll(() => fake.requests('CreateIssue').length, { intervals: [50] }).toBe(2);
    await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Creating issue…');
    expect(fake.requests('CreateIssue')[1].body.variables.input.teamId).toBe('team-b');
  } finally { held.release(); }
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toMatch(/EX-\d+/);
});

test('one team can create while Linear is unreachable', async ({ page }) => {
  fake.fail('Viewer', { status: 503, times: 10 });
  await page.evaluate(async projectPath => {
    const query = new URLSearchParams({ machine: 'hub', path: projectPath });
    const { workspace } = await (await fetch('/wheelchair/api/settings/linear/project?' + query)).json();
    await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: workspace.id }) });
    await window.WCProjectBoard.refresh();
  }, project);
  await expect(page.locator('.board-linear-banner')).toContainText('Can’t reach Linear');
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Create an issue' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Team')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'Create issue', exact: true })).toBeEnabled();
  fake.fail('CreateIssue', { status: 503, times: 10 });
  await dialog.getByRole('button', { name: 'Create issue', exact: true }).click();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Creating issue…');
});

test('a teammate move during drag uses the values seen at pickup', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const card = page.locator('.board-card').filter({ hasText: 'Invented alpha' });
  await page.getByRole('button', { name: 'Quick manage' }).click();
  const from = await card.boundingBox();
  let sent;
  page.on('request', request => {
    if (request.method() === 'PUT' && request.url().includes('/boards/items/')) sent = request.postDataJSON();
  });
  await page.mouse.move(from.x + 20, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + 30, from.y + 20);
  await expect(page.locator('.board-card.dragging')).toHaveCount(1);
  fake.data.issues.find(issue => issue.id === 'alpha').state = { id: 'back-a' };
  await refreshLinear(page);
  await expect.poll(async () => page.evaluate(async projectPath => { const board = await (await fetch('/wheelchair/api/boards?' + new URLSearchParams({ machine: 'hub', project: projectPath }))).json(); return board.items.find(item => item.id === 'linear:alpha')?.issue.seen.state_id; }, project), { intervals: [50] }).toBe('back-a');
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(page.locator('.board-card.dragging')).toHaveCount(1);
  const rows = await page.evaluate(async projectPath => (await (await fetch('/wheelchair/api/boards?' + new URLSearchParams({ machine: 'hub', project: projectPath }))).json()).items.map(item => item.id), project);
  expect(rows).toContain('linear:alpha');
  const to = await page.locator('.board-lane[data-col-id="up_next"]').boundingBox();
  await page.mouse.move(to.x + 20, to.y + 25, { steps: 8 });
  await expect(page.locator('.board-lane.drop-target')).toHaveCount(1);
  await page.mouse.up();
  await expect.poll(() => sent, { intervals: [50] }).toBeTruthy();
  expect(sent.seen.state_id).toBe('open-a');
  await page.getByRole('button', { name: 'Quick manage' }).click();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain("This moved in Linear. Your change wasn't sent.");
  expect(fake.data.issues.find(issue => issue.id === 'alpha').state.id).toBe('back-a');
  await expect(page.locator('.board-linear-banner')).toHaveText("LNT-41 moved in Linear. Your change wasn't sent.");
  await card.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => fake.data.issues.find(issue => issue.id === 'alpha').state.id, { intervals: [50] }).toBe('next-a');
});

test('a refused change can be retried and dismissed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = page.locator('.board-card').filter({ hasText: 'Invented alpha' });
  fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await card.getByLabel('Move Invented alpha to lane').selectOption('up_next');
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Linear refused this change.');
  await card.scrollIntoViewIfNeeded();
  await expect(page.locator('.board-linear-banner')).toHaveText('Linear refused this change for LNT-41. Try again');
  await capture(page, 'refused');
  await page.locator('.board-linear-banner').getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => fake.data.issues.find(issue => issue.id === 'alpha').state.id, { intervals: [50] }).toBe('next-a');
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).not.toContain('Linear refused this change.');
  fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await page.getByRole('button', { name: 'Up next', exact: true }).click();
  await card.getByLabel('Move Invented alpha to lane').selectOption('backlog');
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Linear refused this change.');
  await card.getByRole('button', { name: 'Dismiss' }).click();
  await expect(card).not.toContainText('Linear refused this change.');
});

test('refused reassignment names the owner and counts another problem', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const first = page.locator('.board-card').filter({ hasText: 'Invented alpha' });
  const second = page.locator('.board-card').filter({ hasText: 'Invented beta' });
  fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await first.getByRole('button', { name: 'Reassign Invented alpha' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Ari Moss' }).click();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return first.textContent(); }, { intervals: [50] }).toContain('Linear refused this change.');
  const banner = page.locator('.board-linear-banner');
  await expect(banner).toHaveText('Linear refused this change for LNT-41. It still belongs to you. Try again');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await capture(page, 'refused-owner');
  fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
  await page.getByRole('button', { name: 'Up next', exact: true }).click();
  await second.getByRole('button', { name: 'Reassign Invented beta' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Nobody' }).click();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return second.textContent(); }, { intervals: [50] }).toContain('Linear refused this change.');
  await expect(banner).toHaveText('Linear refused this change for LNT-41. It still belongs to you. 1 more change needs a look. Try again');
  await banner.getByRole('button', { name: 'Try again' }).focus();
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(banner.getByRole('button', { name: 'Try again' })).toBeFocused();
  await banner.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => fake.data.issues.find(issue => issue.id === 'alpha').assignee?.id, { intervals: [50] }).toBe('other');
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return banner.textContent(); }, { intervals: [50] }).toContain('LNT-42');
});

test('owner conflict is dismissed from the card', async ({ page }) => {
  const card = page.locator('.board-card').filter({ hasText: 'Invented alpha' });
  await card.getByRole('button', { name: 'Reassign Invented alpha' }).click();
  fake.data.issues.find(issue => issue.id === 'alpha').assignee = { id: 'other' };
  await page.getByRole('dialog').getByRole('button', { name: 'Nobody' }).click();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain("Ari Moss has this now. Your change wasn't sent.");
  await page.setViewportSize({ width: 390, height: 844 });
  await card.scrollIntoViewIfNeeded();
  await expect(page.locator('.board-linear-banner')).toHaveText("Ari Moss has LNT-41 now. Your change wasn't sent.");
  expect(await page.evaluate(() => {
    const box = document.querySelector('.board-linear-banner').getBoundingClientRect();
    return box.left >= 0 && box.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth;
  })).toBe(true);
  await capture(page, 'change-not-sent');
  await card.getByRole('button', { name: 'Dismiss' }).click();
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).not.toContain("Your change wasn't sent.");
  await expect(page.locator('.board-linear-banner')).toHaveCount(0);
});

test('a waiting move is marked on its card and counted in the offline banner', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const card = page.locator('.board-card').filter({ hasText: 'Invented alpha' });
  const held = fake.hold('UpdateIssue');
  try {
    await card.getByLabel('Move Invented alpha to lane').selectOption('up_next');
    await expect.poll(() => fake.requests('UpdateIssue').length, { intervals: [50] }).toBe(1);
    fake.fail('Viewer', { status: 503, times: 10 });
    await page.evaluate(async projectPath => {
      const query = new URLSearchParams({ machine: 'hub', path: projectPath });
      const { workspace } = await (await fetch('/wheelchair/api/settings/linear/project?' + query)).json();
      await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: workspace.id }) });
    }, project);
    await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return page.locator('.board-linear-banner').textContent().catch(() => ''); }, { intervals: [50] }).toContain('1 change is waiting to be sent.');
    await expect(card).toContainText('◷ Change waiting');
    await expect(card).toHaveClass(/board-linear-attention/);
    await capture(page, 'offline-waiting');
  } finally { fake.fail('Viewer', { status: 503, times: 0 }); held.release(); }
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).not.toContain('◷ Change waiting');
  await page.evaluate(async projectPath => {
    const query = new URLSearchParams({ machine: 'hub', path: projectPath });
    const { workspace } = await (await fetch('/wheelchair/api/settings/linear/project?' + query)).json();
    await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: workspace.id }) });
  }, project);
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return page.locator('.board-linear-banner').count(); }, { intervals: [50] }).toBe(0);
});

test('a teammate taking a linked issue can be taken back or dismissed', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const card = await linkLanternIssue(page);
  const row = await page.evaluate(async projectPath => (await (await fetch('/wheelchair/api/boards?' + new URLSearchParams({ machine: 'hub', project: projectPath }))).json()).items.find(item => item.title === 'Lantern thread'), project);
  expect(row.is_stub).toBe(false);
  expect(row.issue.assignee.me).toBe(true);
  let revision = 0;
  for (const action of ['Take it back', 'Dismiss']) {
    fake.data.issues.find(issue => issue.id === 'alpha').assignee = { id: 'other' };
    fake.data.issues.find(issue => issue.id === 'alpha').updatedAt = new Date(Date.now() + ++revision * 100).toISOString();
    await page.evaluate(async projectPath => { await fetch('/wheelchair/api/linear-board/settings?' + new URLSearchParams({ machine: 'hub', project: projectPath, read: '1' })); }, project);
    await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Ari Moss has this now.');
    await expect(card).not.toHaveClass(/board-linear-attention/);
    if (action === 'Take it back') await capture(page, 'take-changed');
    await card.getByRole('button', { name: action }).click();
    if (action === 'Take it back') await expect.poll(() => fake.data.issues.find(issue => issue.id === 'alpha').assignee?.id, { intervals: [50] }).toBe('person');
    await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).not.toContain('Ari Moss has this now.');
    if (action === 'Dismiss') await expect(card).toContainText('Ari Moss');
  }
  expect(fake.data.issues.find(issue => issue.id === 'alpha').assignee.id).toBe('other');
  expect(fake.requests('UpdateIssue')).toHaveLength(1);
});

test('real desktop and phone moves persist issue cards and linked items', async ({ page }) => {
  await linkLanternIssue(page);
  async function drag(title, lane) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByRole('button', { name: 'Quick manage' }).click();
    const source = await page.locator('.board-card').filter({ hasText: title }).boundingBox();
    const target = await page.locator(`.board-lane[data-col-id="${lane}"]`).boundingBox();
    await page.mouse.move(source.x + 20, source.y + 20); await page.mouse.down();
    await page.mouse.move(target.x + 20, target.y + 25, { steps: 8 }); await page.mouse.up();
  }
  async function phone(title, fromLane, lane) {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Quick manage' }).click();
    if (fromLane !== 'active') await page.getByRole('button', { name: fromLane === 'up_next' ? 'Up next' : 'Backlog', exact: true }).click();
    const card = page.locator('.board-card').filter({ hasText: title });
    await card.scrollIntoViewIfNeeded();
    const source = await card.boundingBox();
    await page.mouse.move(source.x + 20, source.y + 20); await page.mouse.down();
    await expect(page.locator('.board-picked-bar')).toBeVisible(); await page.mouse.up();
    const target = page.locator(`.board-lane[data-col-id="${lane}"] .board-lane-head`);
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    await page.mouse.move(box.x + 80, box.y + 20); await page.mouse.down();
    await expect(page.locator('.board-picked-bar')).toHaveCount(0); await page.mouse.up();
  }
  async function settled(title, id, state, lane, count) {
    await expect.poll(() => fake.data.issues.find(issue => issue.id === id).state.id, { intervals: [50] }).toBe(state);
    expect(fake.requests('UpdateIssue')).toHaveLength(count);
    await page.reload();
    await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return page.locator('.board-card').filter({ hasText: title }).getAttribute('data-col-id').catch(() => ''); }, { intervals: [50] }).toBe(lane);
  }
  await drag('Invented beta', 'active');
  await settled('Invented beta', 'beta', 'open-a', 'active', 1);
  await phone('Invented beta', 'active', 'backlog');
  await settled('Invented beta', 'beta', 'back-a', 'backlog', 2);
  await drag('Lantern thread', 'up_next');
  await settled('Lantern thread', 'alpha', 'next-a', 'up_next', 3);
  await phone('Lantern thread', 'up_next', 'backlog');
  await settled('Lantern thread', 'alpha', 'back-a', 'backlog', 4);
});

test('issue search marks finished results and requests a narrower search', async ({ page }) => {
  const template = fake.data.issues[0];
  fake.data.issues.push({ ...template, id: 'finished', number: 70, identifier: 'LNT-70', title: 'Finished lantern', state: { id: 'done-a' } });
  fake.data.issues.push({ ...template, id: 'cancelled', number: 71, identifier: 'LNT-71', title: 'Cancelled lantern', state: { id: 'cancel-a' } });
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Link an existing issue' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Search issues').fill('lantern');
  await expect(dialog.getByRole('button', { name: /LNT-70/ })).toContainText('Done in Linear');
  await expect(dialog.getByRole('button', { name: /LNT-71/ })).toContainText('Cancelled in Linear');
  for (let i = 0; i < 101; i++) fake.data.issues.push({ ...template, id: `many-${i}`, number: 1000 + i, identifier: `LNT-${1000 + i}`, title: `Many ${i}` });
  await dialog.getByLabel('Search issues').fill('Many');
  await expect(dialog).toContainText('Keep typing to narrow this down.');
});

test('late issue searches respect both the newest query and a project switch', async ({ page }) => {
  await thread(ctx, { project: '/tmp/orchard', title: 'Orchard thread' });
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  const dialog = page.getByRole('dialog');
  const baseline = fake.requests('Issues').length;
  const first = fake.hold('Issues');
  let second;
  try {
    const oldResponse = page.waitForResponse(response => response.url().includes('/linear-board/issues?') && new URL(response.url()).searchParams.get('text') === '');
    await dialog.getByRole('button', { name: 'Link an existing issue' }).click();
    await expect.poll(() => fake.requests('Issues').length, { intervals: [50] }).toBeGreaterThan(baseline);
    second = fake.hold('Issues');
    const search = dialog.getByLabel('Search issues');
    await search.fill('LNT-42');
    await expect.poll(() => fake.requests('Issues').length, { intervals: [50] }).toBeGreaterThan(baseline + 1);
    second.release();
    await expect(dialog.getByRole('button', { name: /LNT-42/ })).toBeVisible();
    first.release();
    await oldResponse;
    await expect(dialog.getByRole('button', { name: /LNT-41/ })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: /LNT-42/ })).toBeVisible();
    await page.getByRole('button', { name: /^orchard / }).dispatchEvent('click');
    await page.getByRole('tab', { name: 'Board', exact: true }).click();
    await expect(page.locator('.board-card').filter({ hasText: 'Orchard thread' })).toBeVisible();
    await expect(dialog).toHaveCount(0);
  } finally { first.release(); second?.release(); }
});

test('a failed take-on explains whether the issue was assigned to me', async ({ page }) => {
  fake.data.issues.find(issue => issue.id === 'alpha').state = { id: 'back-a' };
  fake.data.issues.find(issue => issue.id === 'alpha').updatedAt = new Date().toISOString();
  await page.evaluate(async projectPath => { await fetch('/wheelchair/api/linear-board/settings?' + new URLSearchParams({ machine: 'hub', project: projectPath, read: '1' })); }, project);
  await expect.poll(async () => page.evaluate(async projectPath => { const board = await (await fetch('/wheelchair/api/boards?' + new URLSearchParams({ machine: 'hub', project: projectPath }))).json(); return board.items.find(item => item.issue?.id === 'alpha')?.issue.seen.state_id; }, project), { intervals: [50] }).toBe('back-a');
  for (const [id, title, suffix] of [['beta', 'Take teammate issue', true], ['alpha', 'Take my issue', false]]) {
    fake.fail('UpdateIssue', { code: 'FORBIDDEN' });
    const status = await page.evaluate(async ({ projectPath, issueId, threadTitle }) => {
      const board = await (await fetch('/wheelchair/api/boards?' + new URLSearchParams({ machine: 'hub', project: projectPath }))).json();
      const seen = board.items.find(item => item.issue?.id === issueId).issue.seen;
      const response = await fetch('/wheelchair/api/threads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: projectPath, cli: 'codex', title: threadTitle, linear: { issue_id: issueId, seen } }) });
      return response.status;
    }, { projectPath: project, issueId: id, threadTitle: title });
    expect(status).toBe(201);
    const card = page.locator('.board-card').filter({ hasText: title });
    await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent().catch(() => ''); }, { intervals: [50] }).toContain('Linear refused this change.');
    if (suffix) {
      await expect(card).toContainText("This issue wasn't assigned to you.");
      await expect(page.locator('.board-linear-banner')).toHaveText("Linear refused this change for LNT-42. This issue wasn't assigned to you. Try again");
    } else await expect(card).not.toContainText("This issue wasn't assigned to you.");
  }
  const moved = await page.evaluate(() => window.WCBoardLinear.problemText({ field: 'take-on', kind: 'conflict', name: 'Rin Bell', about: 'lane' }, { me: true }));
  expect(moved).toBe("This moved in Linear. Your change wasn't sent.");
});

test('category conflict reports changed labels and can be dismissed', async ({ page }) => {
  fake.data.labels.push({ id: 'red', name: 'Red', isGroup: false, team: { id: 'team-a' } }, { id: 'blue', name: 'Blue', isGroup: false, team: { id: 'team-a' } });
  for (const name of ['Red', 'Blue']) {
    await page.getByRole('button', { name: '+ New group' }).click();
    await page.getByLabel('New group name').fill(name);
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('button', { name: `${name} (0)` })).toBeVisible();
  }
  await page.evaluate(async projectPath => { await fetch('/wheelchair/api/linear-board/settings?' + new URLSearchParams({ machine: 'hub', project: projectPath, read: '1' })); }, project);
  await expect.poll(() => fake.requests('Labels').length, { intervals: [50] }).toBeGreaterThan(1);
  const card = page.locator('.board-card').filter({ hasText: 'Invented alpha' });
  const select = card.getByLabel('Set group for Invented alpha');
  await select.focus();
  fake.data.issues.find(issue => issue.id === 'alpha').labelIds = ['red'];
  const blue = await select.locator('option', { hasText: 'Blue' }).getAttribute('value');
  await select.selectOption(blue);
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain("Its labels changed in Linear. Your change wasn't sent.");
  await expect(page.locator('.board-linear-banner')).toHaveText("LNT-41's labels changed in Linear. Your change wasn't sent.");
  await card.getByRole('button', { name: 'Dismiss' }).click();
  await expect(card).not.toContainText("Your change wasn't sent.");
  await expect(page.locator('.board-linear-banner')).toHaveCount(0);
});

test('offline issue search explains the problem in words', async ({ page }) => {
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  fake.fail('Issues', { status: 503, times: 20 });
  await page.getByRole('dialog').getByRole('button', { name: 'Link an existing issue' }).click();
  await expect(page.getByRole('dialog')).toContainText('Linear is unavailable.');
  await expect(page.getByRole('dialog')).not.toContainText('linear-offline');
});

test('starting my issue or nobody’s opens the new thread without a warning', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  for (const id of ['alpha', 'gamma']) {
    const board = page.url();
    await page.locator('.board-card').filter({ hasText: `Invented ${id}` }).getByRole('link', { name: 'Start →' }).click();
    await expect(page).toHaveURL(new RegExp(`linear_issue=${id}`));
    await page.goto(board);
  }
});

test('phone topic view contains the connection banner and an open dialog', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  fake.fail('Viewer', { status: 503, times: 10 });
  await page.evaluate(async projectPath => {
    const query = new URLSearchParams({ machine: 'hub', path: projectPath });
    const { workspace } = await (await fetch('/wheelchair/api/settings/linear/project?' + query)).json();
    await fetch('/wheelchair/api/settings/linear/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspace_id: workspace.id }) });
  }, project);
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return page.locator('.board-linear-banner').textContent().catch(() => ''); }, { intervals: [50] }).toContain('Can’t reach Linear');
  await page.getByRole('button', { name: 'By topic' }).click();
  await page.locator('.board-card').filter({ hasText: 'Lantern thread' }).getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('empty Linear lanes and desktop card menus stay readable', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(page.locator('.board-lane[data-col-id="someday"]')).toContainText('No threads or issues');
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  for (const label of ['Move Lantern thread to lane', 'Set group for Lantern thread']) {
    const fits = await card.getByLabel(label).evaluate(node => {
      const width = document.createElement('canvas').getContext('2d');
      width.font = getComputedStyle(node).font;
      return node.clientWidth >= width.measureText(node.selectedOptions[0].textContent).width + 12;
    });
    expect(fits).toBe(true);
  }
});

test('link and unlink failures show the server detail', async ({ page }) => {
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  const toggle = on => page.evaluate(async ({ projectPath, enabled }) => {
    const query = new URLSearchParams({ machine: 'hub', project: projectPath });
    const settings = await (await fetch('/wheelchair/api/linear-board/settings?' + query)).json();
    await fetch('/wheelchair/api/linear-board/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: projectPath, rev: settings.rev, on: enabled, follow: { kind: 'team', id: 'team-a' } }) });
  }, { projectPath: project, enabled: on });
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Link an existing issue' }).click();
  const dialog = page.getByRole('dialog');
  const choice = dialog.getByRole('button', { name: /LNT-41/ });
  await expect(choice).toBeVisible();
  await toggle(false);
  await choice.click();
  await expect(dialog).toContainText('Linear board is off');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await toggle(true);
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return page.locator('.board-linear-menu-button').count(); }, { intervals: [50] }).toBeGreaterThan(0);
  await linkLanternIssue(page);
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await dialog.getByRole('button', { name: 'Unlink LNT-41' }).click();
  await toggle(false);
  await dialog.getByRole('button', { name: 'Unlink', exact: true }).click();
  await expect(dialog).toContainText('Linear board is off');
});

test('creating from a saved idea pre-fills its text', async ({ page }) => {
  const result = await page.evaluate(async projectPath => {
    const response = await fetch('/wheelchair/api/threads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: projectPath, stub: true, message: 'Invented idea\n\nDetails for a future issue.' }) });
    return response.status;
  }, project);
  expect(result).toBe(201);
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return page.locator('.board-card').filter({ hasText: 'Invented idea' }).count(); }, { intervals: [50] }).toBe(1);
  const card = page.locator('.board-card').filter({ hasText: 'Invented idea' });
  await card.getByRole('button', { name: /Actions for/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Create an issue' }).click();
  await expect(page.getByRole('dialog').getByLabel('Description')).toHaveValue('Invented idea\n\nDetails for a future issue.');
  await expect(page.getByRole('dialog').getByLabel('Description')).toHaveCSS('font-weight', '400');
  await page.setViewportSize({ width: 390, height: 844 });
  await capture(page, 'create-issue');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('every board dialog fits the phone viewport', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = page.locator('.board-card').filter({ hasText: 'Lantern thread' });
  const dialog = page.getByRole('dialog');
  const check = async loaded => {
    await expect(dialog).toBeVisible();
    if (loaded) await expect(loaded).toBeVisible();
    expect(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const box = await dialog.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
  };
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await check();
  await dialog.getByRole('button', { name: 'Link an existing issue' }).click();
  await check(dialog.getByRole('button', { name: /LNT-41/ }));
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await dialog.getByRole('button', { name: 'Create an issue' }).click();
  await check();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await linkLanternIssue(page);
  await card.getByRole('button', { name: 'Reassign Lantern thread' }).click();
  await check(dialog.getByRole('button', { name: 'Ari Moss' }));
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await card.getByRole('button', { name: 'Actions for Lantern thread' }).click();
  await dialog.getByRole('button', { name: 'Unlink LNT-41' }).click();
  await check();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Up next', exact: true }).click();
  await page.locator('.board-card').filter({ hasText: 'Invented beta' }).getByRole('link', { name: 'Start →' }).click();
  await check();
});

test('a finished issue still explains a change that was not sent', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const card = await linkLanternIssue(page);
  const alpha = fake.data.issues.find(issue => issue.id === 'alpha');
  alpha.state = { id: 'done-a' };
  alpha.updatedAt = new Date().toISOString();
  await card.getByLabel('Move Lantern thread to lane').selectOption('up_next');
  await expect.poll(async () => { await page.evaluate(() => window.WCProjectBoard.refresh()); return card.textContent(); }, { intervals: [50] }).toContain('Done in Linear');
  await expect(card).toContainText("This moved in Linear. Your change wasn't sent.");
  await page.evaluate(async projectPath => {
    const query = new URLSearchParams({ machine: 'hub', project: projectPath });
    const settings = await (await fetch('/wheelchair/api/linear-board/settings?' + query)).json();
    await fetch('/wheelchair/api/linear-board/settings', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: projectPath, rev: settings.rev, on: false, follow: { kind: 'team', id: 'team-a' } }) });
  }, project);
  await card.getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.getByRole('alert')).toHaveText('Issue not found on this board');
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await expect(page.getByRole('alert')).toHaveText('Issue not found on this board');
});

test('a phone pick keeps the values seen when the card was picked', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const card = page.locator('.board-card').filter({ hasText: 'Invented alpha' });
  await page.getByRole('button', { name: 'Quick manage' }).click();
  const hold = async target => {
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    await page.mouse.move(box.x + 20, box.y + 15);
    await page.mouse.down();
  };
  await hold(card);
  await expect(page.locator('.board-picked-bar')).toBeVisible();
  await page.mouse.up();
  let sent;
  page.on('request', request => {
    if (request.method() === 'PUT' && request.url().includes('/boards/items/')) sent = request.postDataJSON();
  });
  const alpha = fake.data.issues.find(issue => issue.id === 'alpha');
  alpha.state = { id: 'back-a' };
  alpha.updatedAt = new Date().toISOString();
  await refreshLinear(page);
  await expect.poll(async () => page.evaluate(async projectPath => {
    const board = await (await fetch('/wheelchair/api/boards?' + new URLSearchParams({ machine: 'hub', project: projectPath }))).json();
    return board.items.find(item => item.id === 'linear:alpha')?.issue.seen.state_id;
  }, project), { intervals: [50] }).toBe('back-a');
  await page.evaluate(() => window.WCProjectBoard.refresh());
  await hold(page.locator('.board-lane[data-col-id="up_next"] .board-lane-head strong'));
  await expect.poll(() => sent, { intervals: [50] }).toBeTruthy();
  await page.mouse.up();
  expect(sent.seen.state_id).toBe('open-a');
});

test('an issue held by an unstarted part stays off the board', async ({ page }) => {
  const fs = require('node:fs/promises'), path = require('node:path');
  const { startServer } = require('./helpers/server');
  const { stateDir, root, port } = ctx.server;
  await ctx.server.stop();
  const file = path.join(stateDir, 'linear', 'boards.json');
  const data = JSON.parse(await fs.readFile(file, 'utf8'));
  const entry = Object.values(data.projects).find(row => row.path === project);
  entry.updates.parts = { coordinator: { item: { issue_id: 'alpha', cancelled: false } } };
  await fs.writeFile(file, JSON.stringify(data));
  ctx.server = await startServer({ stateDir, cacheRoot: root, port, env: { WHEELCHAIR_LINEAR_TEST_URL: fake.url, WHEELCHAIR_LINEAR_CHECK_GAP_MS: '0' } });
  await page.reload();
  await expect.poll(async () => {
    await page.evaluate(() => window.WCProjectBoard.refresh());
    return [await page.locator('.board-card').filter({ hasText: 'Invented beta' }).count(), await page.locator('.board-card').filter({ hasText: 'Invented alpha' }).count()];
  }, { intervals: [50] }).toEqual([1, 0]);
});
