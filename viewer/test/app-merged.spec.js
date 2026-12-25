'use strict';

const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const { archiveFixture } = require('./helpers/archive-confirm-fixture');
const { beforeRound2, finishedRound, onto } = require('./helpers/finished-round');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir.js');

// Archive waits cover a hub round trip plus polls: allow for a busy machine.
const slow = expect.configure({ timeout: 15000 });
let ctx;
test.beforeAll(async () => {
  const bin = await makeTemp('browser-merged-gh-');
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\nprintf '%s' '{"state":"MERGED","headRefOid":"${'a'.repeat(40)}"}'\n`, { mode: 0o755 });
  const oldPath = process.env.PATH; process.env.PATH = `${bin}:${oldPath}`;
  try { ctx = await startWorld({ allowReset: true }); } finally { process.env.PATH = oldPath; }
});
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

test.describe('next round', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test.beforeEach(async ({ page }) => { await signIn(page, ctx); });

  // A finished, merged round 1 with a live lead and the two-part list it left open.
  async function seed(page, change = () => {}, fixture = beforeRound2()) {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, (t) => {
      onto(t, fixture);
      Object.assign(t.cards.find((c) => c.id === 'deferred'), { saved: 'open', bullets: [{ id: 'd1', text: 'Remember recent filters' }, { id: 'd2', text: 'Filter by date' }] });
      change(t);
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await slow(page.locator('#chat .card-merged')).toBeVisible();
    return made;
  }
  const saved = async (id) => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${id}.json`), 'utf8'));
  const list = (t) => t.cards.find((c) => c.id === 'deferred');

  test('Keep going here opens a box, keeps its words through a poll and sends them to the lead', async ({ page }) => {
    const made = await seed(page, (t) => { list(t).saved = 'left'; });
    const card = page.locator('#chat .card-merged');
    await slow(card.locator('.actions').first().locator('a, button')).toHaveText([/Review pull request/, 'Keep going here', 'Keep it', 'Archive']);
    await expect(card.locator('textarea')).toHaveCount(0);
    await card.getByRole('button', { name: 'Keep going here' }).click();
    const box = card.getByPlaceholder('What do you want next?');
    await slow(box).toBeFocused();
    await box.fill('Can we add filters?');
    await ctx.patch(made.id, (t) => { t.cards.find((c) => c.kind === 'merged').title = 'Pull request merged again'; });
    await slow(card.getByRole('heading', { name: 'Pull request merged again' })).toBeVisible();
    await slow(box).toHaveValue('Can we add filters?');
    await card.getByRole('button', { name: 'Send', exact: true }).click();
    await slow(card.getByRole('button', { name: 'Keep it' })).toHaveCount(0);
    const after = await saved(made.id);
    expect(after.cards.find((c) => c.kind === 'merged').answered).toBe(true);
    expect(JSON.stringify(after)).toContain('next round: Can we add filters?');
  });

  test('a stopped lead is named and the typed words stay on the card', async ({ page }) => {
    const made = await seed(page, (t) => { list(t).saved = 'left'; Object.assign(t.sessions[0], { status: 'dead', live: false }); });
    const card = page.locator('#chat .card-merged');
    await card.getByRole('button', { name: 'Keep going here' }).click();
    await slow(card.getByText(/^Restart the lead/)).toBeVisible();
    await card.getByPlaceholder('What do you want next?').fill('Add filters');
    await card.getByRole('button', { name: 'Send', exact: true }).click();
    await slow(card.locator('.card-error')).toContainText('restart the lead');
    expect((await saved(made.id)).cards.find((c) => c.kind === 'merged').next_text).toBe('Add filters');
    await page.reload();
    await slow(page.locator('#chat .card-merged').getByPlaceholder('What do you want next?')).toHaveValue('Add filters');
  });

  test('an open list sits in the merged card and offers its three choices', { tag: '@firefox' }, async ({ page }) => {
    const made = await seed(page);
    const later = page.locator('#chat .card-merged .saved-later');
    await slow(later.locator('summary')).toHaveText('Saved for later: 2 things');
    await expect(later).toContainText('Choose what to do with this list. Nothing starts until you decide.');
    await expect(later.locator('li')).toHaveText(['Remember recent filters', 'Filter by date']);
    await expect(later.getByRole('button')).toHaveText(['Start this next', 'Move to a new thread', 'Leave it']);
    await expect(page.locator('#pinned .card-deferred')).toHaveCount(0);
    // The chat keeps the list as a record; its buttons are in one place at a time.
    const record = page.locator('#chat .card-deferred');
    await expect(record).toContainText('Remember recent filters');
    await expect(record).not.toContainText('Choose what to do');
    await expect(record.getByRole('button')).toHaveCount(0);
    // As in the mockup: full-size buttons, the last on its own row, nothing wider than the phone.
    const tops = await later.getByRole('button').evaluateAll((all) => all.map((b) => b.getBoundingClientRect().top));
    expect(tops[1]).toBe(tops[0]); expect(tops[2]).toBeGreaterThan(tops[0]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await later.getByRole('button', { name: 'Leave it' }).click();
    await slow(later).toHaveCount(0);
    expect(list(await saved(made.id)).saved).toBe('left');
    // The choice belongs to the list; the merged card still waits.
    await expect(page.locator('#chat .card-merged').getByRole('button', { name: 'Keep it' })).toBeVisible();
  });

  test('pinned lists from different rounds each name theirs', { tag: '@firefox' }, async ({ page }) => {
    const made = await seed(page, (t) => {
      t.cards.push({ id: 'deferred-2', kind: 'deferred', mode: 'two-part', locked: true, saved: 'open', bullets: [{ id: 'e1', text: 'Sort by date' }], session: t.sessions[0].name, at: '2026-02-01T00:00:00.000Z', created_at: '2026-02-01T00:00:00.000Z', answered: false, system: false });
    }, finishedRound());
    const pins = page.locator('#pinned .card-deferred');
    await slow(pins).toHaveCount(2);
    await expect(pins.locator('.eyebrow')).toHaveText(['Saved for later: 2 things \u00b7 Round 1: First round', 'Saved for later: 1 thing']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.locator('#pinned .pin-toggle').click();
    await expect(page.locator('#pinned .pin-bar-label')).toContainText('Saved for later: 2 things \u00b7 Round 1: First round');
    expect((await saved(made.id)).round.n).toBe(2);
  });

  test('Start this next marks the list as starting', async ({ page }) => {
    const made = await seed(page);
    const later = page.locator('#chat .card-merged .saved-later');
    await later.getByRole('button', { name: 'Start this next' }).click();
    await slow.poll(async () => JSON.stringify(await saved(made.id)).includes('start saved')).toBe(true);
    await slow.poll(async () => list(await saved(made.id)).saved).toBe('starting');
    const card = page.locator('#chat .card-merged'), pin = page.locator('#pinned .card-deferred');
    // The newest choice wins: until the round begins, every button still works.
    await card.getByRole('button', { name: 'Keep going here' }).click();
    await card.getByPlaceholder('What do you want next?').fill('Add filters');
    await card.getByRole('button', { name: 'Send', exact: true }).click();
    await slow.poll(async () => list(await saved(made.id)).saved).toBe('open');
    await slow(pin.getByRole('button', { name: 'Start this next' })).toBeVisible();
    await pin.getByRole('button', { name: 'Start this next' }).click();
    await slow(pin).toContainText('Starting');
    await slow(pin.getByRole('button')).toHaveText(['Start this next', 'Move to a new thread', 'Leave it']);
    await ctx.patch(made.id, (t) => { t._round_start = { id: 'x', list: 'deferred' }; });
    await slow(pin.getByRole('button')).toHaveCount(0);
  });

  test('once the merged card is answered the list is pinned, and it can move to a new thread', async ({ page }) => {
    const made = await seed(page);
    await page.locator('#chat .card-merged').getByRole('button', { name: 'Keep it' }).click();
    const pin = page.locator('#pinned .card-deferred');
    await slow(pin).toContainText('Saved for later');
    const record = page.locator('#chat .card-deferred');
    await expect(record.getByRole('button')).toHaveCount(0);
    await pin.getByRole('button', { name: 'Move to a new thread' }).click();
    await slow.poll(async () => list(await saved(made.id)).saved).toBe('moved');
    const moved = list(await saved(made.id)).moved_to;
    expect((await saved(moved)).id).toBe(moved);
    await slow(record.getByRole('link', { name: 'Open the thread' })).toBeVisible();
  });

  test('a saved next round takes the place of Keep going here once the lead has it', async ({ page }) => {
    const next = { card: 'next-1', title: 'Search filters', work: 'plan', summary: 'Filters' };
    const made = await seed(page, (t) => {
      t.cards.push({ id: 'next-1', kind: 'next_round', title: 'Search filters', work: 'plan', summary: 'Filters', at: '2026-01-02T00:00:00.000Z', created_at: '2026-01-02T00:00:00.000Z', session: null, answered: false, system: true });
      t.pinned.next_round = t.cards.at(-1); t.next_round = { ...next, waiting: 'a helper is still working' };
      Object.assign(t.sessions[1], { status: 'ready', live: true });
    });
    const card = page.locator('#chat .card-merged');
    await slow(card.locator('.next-round-line')).toContainText('Next round: Search filters');
    // Until the lead has it, every choice still works.
    await expect(card.locator('.next-round-line')).toContainText('Not started yet: a helper is still working');
    await expect(card.getByRole('button', { name: 'Keep going here' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Start this next' })).toBeVisible();
    await ctx.patch(made.id, (t) => {
      delete t.next_round.waiting; t.next_round.record = 'r1';
      (t.follow_through ||= []).push({ id: 'r1', kind: 'card', card_id: 'next-1', input_id: 'i1', at: new Date().toISOString(), lead: t.sessions[0].name, state: 'confirmed', budget: 1, waits: [], receipts: [], delivered_at: new Date().toISOString(), round: { ...next, source: 'next_round' } });
    });
    await slow(card.locator('.next-round-line')).toHaveText('Next round: Search filters is starting');
    await expect(card.getByRole('button', { name: 'Keep going here' })).toHaveCount(0);
    await expect(card.locator('.saved-later')).toContainText('This list can start after');
    await expect(card.getByRole('button', { name: 'Start this next' })).toHaveCount(0);
    const pin = page.locator('#pinned .card-next_round');
    await expect(pin).toContainText('Next round: Search filters');
    await pin.getByRole('button', { name: 'Remove' }).click();
    await slow(card.getByRole('button', { name: 'Keep going here' })).toBeVisible();
    expect((await saved(made.id)).next_round).toBeFalsy();
  });

  test('a box opened before the lead has the saved round keeps its words and still sends', async ({ page }) => {
    const next = { card: 'next-1', title: 'Search filters', work: 'plan', summary: 'Filters' };
    const made = await seed(page, (t) => {
      t.cards.push({ id: 'next-1', kind: 'next_round', title: 'Search filters', work: 'plan', summary: 'Filters', at: '2026-01-02T00:00:00.000Z', created_at: '2026-01-02T00:00:00.000Z', session: null, answered: false, system: true });
      t.pinned.next_round = t.cards.at(-1); t.next_round = { ...next, waiting: 'a helper is still working' };
      Object.assign(t.sessions[1], { status: 'ready', live: true });
    });
    const card = page.locator('#chat .card-merged');
    await card.getByRole('button', { name: 'Keep going here' }).click();
    const box = card.getByPlaceholder('What do you want next?');
    await box.fill('Fix the typo first');
    await ctx.patch(made.id, (t) => {
      delete t.next_round.waiting; t.next_round.record = 'r1';
      (t.follow_through ||= []).push({ id: 'r1', kind: 'card', card_id: 'next-1', input_id: 'i1', at: new Date().toISOString(), lead: t.sessions[0].name, state: 'confirmed', budget: 1, waits: [], receipts: [], delivered_at: new Date().toISOString(), round: { ...next, source: 'next_round' } });
    });
    await slow(card.locator('.next-round-line')).toHaveText('Next round: Search filters is starting');
    await expect(box).toHaveValue('Fix the typo first');
    await card.getByRole('button', { name: 'Send' }).click();
    // The newest choice wins: the saved round waits for the next merge.
    await slow.poll(async () => (await saved(made.id)).next_round?.held?.why).toBe('passed');
  });

  test('a saved round that was passed over says why and gives the buttons back', { tag: '@firefox' }, async ({ page }) => {
    await seed(page, (t) => {
      t.cards.push({ id: 'next-1', kind: 'next_round', title: 'Search filters', work: 'plan', summary: 'Filters', at: '2026-01-02T00:00:00.000Z', created_at: '2026-01-02T00:00:00.000Z', session: null, answered: false, system: true });
      t.pinned.next_round = t.cards.at(-1);
      t.next_round = { card: 'next-1', title: 'Search filters', work: 'plan', summary: 'Filters', held: { round: 1, why: 'stopped' } };
    });
    const card = page.locator('#chat .card-merged');
    await slow(card.locator('.next-round-line')).toHaveText('Next round: Search filters \u00b7 It was stopped; it starts after the next merge');
    await expect(page.locator('#pinned .card-next_round')).toContainText('It was stopped; it starts after the next merge');
    await expect(card.getByRole('button', { name: 'Start this next' })).toBeVisible();
    await card.getByRole('button', { name: 'Keep going here' }).click();
    await slow(card.getByPlaceholder('What do you want next?')).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test('the merged card drops its round buttons as soon as a start is pending', async ({ page }) => {
    const made = await seed(page);
    const card = page.locator('#chat .card-merged');
    await slow(card.getByRole('button', { name: 'Keep going here' })).toBeVisible();
    await ctx.patch(made.id, (t) => { t._round_start = { id: 'x' }; });
    await slow(card.getByRole('button', { name: 'Keep going here' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Start this next' })).toHaveCount(0);
  });

  test('a round 1 merged card offers nothing in round 2', async ({ page }) => {
    await seed(page, () => {}, finishedRound());
    await expect(page.locator('#chat .card-merged').getByRole('button')).toHaveCount(0);
  });
});
