'use strict';

const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const { archiveFixture } = require('./helpers/archive-confirm-fixture');

// Archive waits cover a hub round trip plus polls: allow for a busy machine.
const slow = expect.configure({ timeout: 15000 });
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async () => { await ctx.reset(); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await ctx?.close(); });

test.describe('merged card', () => {
  test.beforeEach(async ({ page }) => { await signIn(page, ctx); });

  test('links to the PR and confirms archive, preserving confirmation across a poll', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const url = 'https://github.com/example/repo/pull/42';
    await ctx.patch(made.id, (t) => t.cards.push({ id: 'merged-1', kind: 'merged', title: 'Pull request merged', pr_url: url, at: new Date().toISOString(), answered: false, system: true }));
    let archiveCalls = 0;
    await page.route('**/api/threads/*/archive-confirmed', async (route) => {
      archiveCalls++;
      await route.fulfill({ status: 202, json: { operation_id: 'op-1', archived_at: '2030-01-01T00:00:00Z', incarnation: route.request().postDataJSON().incarnation, status: { phase: 'pending', revision: 1, last_confirmed: '2030-01-01T00:00:01Z', pending: [], attention: [] } } });
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const card = page.locator('.card-merged');
    await slow(card.getByRole('heading', { name: 'Pull request merged' })).toBeVisible();
    await slow(card.getByRole('link', { name: 'Review pull request' })).toHaveAttribute('href', url);
    await card.getByRole('button', { name: 'Archive', exact: true }).click();
    await slow(card.getByText('Stops its sessions and preserves its work. A checkout that cannot be removed safely is kept.')).toBeVisible();
    await slow(card.getByRole('button', { name: 'Confirm archive' })).toBeVisible();
    await slow(card.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await ctx.patch(made.id, (t) => { t.cards[0].title = 'Pull request merged again'; });
    await slow(card.getByRole('heading', { name: 'Pull request merged again' })).toBeVisible();
    await slow(card.getByRole('button', { name: 'Confirm archive' })).toBeVisible();
    await card.getByRole('button', { name: 'Cancel' }).click();
    await slow(card.getByRole('button', { name: 'Keep it' })).toBeVisible();
    await card.getByRole('button', { name: 'Archive', exact: true }).click();
    await card.getByRole('button', { name: 'Confirm archive' }).click();
    await slow.poll(() => archiveCalls).toBe(1);
  });

  const WARNINGS = ['3 queued messages will stop sending.', 'A command is still running and will be stopped.'];
  async function seedMerged() {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, (t) => t.cards.push({ id: 'merged-1', kind: 'merged', title: 'Pull request merged', pr_url: 'https://github.com/example/repo/pull/42', at: new Date().toISOString(), answered: false, system: true }));
    return made;
  }

  test('merged card and header show the same warnings; two taps send one confirmed request', async ({ page }) => {
    const made = await seedMerged();
    const hub = await archiveFixture(page, made.id, { fields: { archive_warnings: WARNINGS } });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const card = page.locator('.card-merged');
    await slow(card.getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
    await slow(card.locator('.archive-warnings')).toHaveCount(0);
    await card.getByRole('button', { name: 'Archive', exact: true }).click();
    await slow(card.locator('.archive-warnings li')).toHaveText(WARNINGS);
    const cardText = await card.locator('.archive-warnings li').allTextContents();
    slow(hub.posts).toHaveLength(0);
    // The header offers the identical confirmation and warnings: its own first tap.
    await page.locator('#head-menu-toggle').click();
    await page.locator('#head-menu').getByRole('button', { name: 'Archive', exact: true }).click();
    await slow(page.locator('#head-menu .archive-warnings li')).toHaveText(cardText);
    await card.getByRole('button', { name: 'Confirm archive' }).click();
    await slow.poll(() => hub.posts.length).toBe(1);
    slow(hub.posts[0]).toMatchObject({ incarnation: 'inc-1' });
    slow(typeof hub.posts[0].confirmation_id).toBe('string');
    // Receipt closes both confirmations at once and the thread reads as archived.
    await slow(page.locator('#head .badge', { hasText: 'archived' })).toBeVisible();
    await slow(page.locator('#head-menu .archive-go')).toHaveCount(0);
    await slow(card.getByRole('button')).toHaveCount(0);
    slow(hub.legacy || 0).toBe(0);
  });

  test('warnings changing after the first tap redraw in place and never ask for another confirm', async ({ page }) => {
    const made = await seedMerged();
    const hub = await archiveFixture(page, made.id, { fields: { archive_warnings: [WARNINGS[0]] } });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const card = page.locator('.card-merged');
    await card.getByRole('button', { name: 'Archive', exact: true }).click();
    await slow(card.locator('.archive-warnings li')).toHaveText([WARNINGS[0]]);
    await card.getByRole('button', { name: 'Confirm archive' }).focus();
    hub.fields.archive_warnings = WARNINGS;
    await slow(card.locator('.archive-warnings li')).toHaveText(WARNINGS, { timeout: 10000 });
    await slow(card.getByRole('button', { name: 'Confirm archive' })).toBeFocused();
    await card.getByRole('button', { name: 'Confirm archive' }).click();
    await slow.poll(() => hub.posts.length).toBe(1);
  });

  for (const how of ['retracted', 'answered']) test(`a poll that ${how === 'retracted' ? 'retracts' : 'answers'} the card moves the open confirmation to the header and keeps focus`, async ({ page }) => {
    const made = await seedMerged();
    const hub = await archiveFixture(page, made.id, { fields: { archive_warnings: WARNINGS } });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const card = page.locator('.card-merged');
    await card.getByRole('button', { name: 'Archive', exact: true }).click();
    await card.getByRole('button', { name: 'Confirm archive' }).focus();
    await ctx.patch(made.id, (t) => {
      if (how === 'retracted') t.cards[0].retracted_at = new Date().toISOString();
      else Object.assign(t.cards[0], { answered: true, resolved_by: 'user', resolved_note: 'Kept' });
    });
    const go = page.locator('#head-menu .archive-go');
    await slow(go).toBeVisible({ timeout: 10000 });
    await slow(go).toBeFocused();
    await slow(page.locator('#head-menu .archive-warnings li')).toHaveText(WARNINGS);
    await slow(card.getByRole('button', { name: 'Confirm archive' })).toHaveCount(0);
    slow(hub.posts).toHaveLength(0);
    await go.click();
    await slow.poll(() => hub.posts.length).toBe(1);
    await slow(page.locator('#head .badge', { hasText: 'archived' })).toBeVisible();
  });

  test('Keep it sends keep and shows the resolved card', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, (t) => t.cards.push({ id: 'merged-1', kind: 'merged', title: 'Pull request merged', pr_url: 'https://github.com/example/repo/pull/42', at: new Date().toISOString(), answered: false, system: true }));
    let action;
    await page.route('**/api/threads/*/cards/merged-1/press', async (route) => {
      action = route.request().postDataJSON().action;
      await ctx.patch(made.id, (t) => Object.assign(t.cards.find((c) => c.id === 'merged-1'), { answered: true, resolved_by: 'user', resolved_note: 'Kept' }));
      await route.fulfill({ json: { queued: false } });
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const card = page.locator('.card-merged');
    await card.getByRole('button', { name: 'Keep it' }).click();
    await expect.poll(() => action).toBe('keep');
    await expect(card).toHaveClass(/is-answered/);
    await expect(card.locator('.answered-tag')).toContainText('Kept');
    await expect(card.getByRole('button')).toHaveCount(0);
  });
});

test('an old dismissed card retains its label', async ({ page }) => {
  await signIn(page, ctx);
  const made = await ctx.make({ cli: 'claude' });
  await ctx.patch(made.id, (t) => t.cards.push({ id: 'old-needs', kind: 'needs', title: 'Old request', body: 'Earlier', at: new Date().toISOString(), answered: true, resolved_by: 'collin' }));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#card-old-needs .answered-tag')).toContainText('Dismissed');
});
