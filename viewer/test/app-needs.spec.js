'use strict';

// A lead's needs card is answered from the thread page with Keep going or Talk about it;
// the hub's own needs cards get neither.
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

test.describe('needs cards', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  let ctx;
  test.beforeAll(async () => { ctx = await startWorld({ allowReset: true, env: { WHEELCHAIR_QUEUE_RETRY_MS: '50' } }); });
  test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test.afterAll(async () => { await ctx?.close(); });

  test('Keep going shows on a lead needs card, not on a system one, and closes it', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.post(made.id, { kind: 'needs', title: 'Lead card', body: 'Please look at this.' });
    await ctx.patch(made.id, (t) => {
      t.cards.push({
        id: 'system-needs', kind: 'needs', title: 'Permission needed', body: 'A prompt is open.',
        session: t.sessions[0].name, at: new Date().toISOString(), answered: false, system: true,
      });
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const lead = page.locator('.card-needs', { hasText: 'Lead card' });
    const system = page.locator('.card-needs', { hasText: 'Permission needed' });
    await expect(lead.getByRole('button', { name: 'Keep going' })).toBeVisible();
    await expect(lead.getByRole('button', { name: 'Talk about it' })).toBeVisible();
    await expect(lead.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
    await expect(system).toBeVisible();
    await expect(system.getByRole('button', { name: 'Dismiss' })).toBeVisible();
    await expect(system.getByRole('button', { name: 'Keep going' })).toHaveCount(0);
    await lead.getByRole('button', { name: 'Keep going' }).click();
    await expect(lead).toHaveClass(/is-answered/);
    await expect(lead.locator('.answered-tag')).toContainText('Keep going');
    await expect(lead.getByRole('button', { name: 'Keep going' })).toHaveCount(0);
    await expect(system.locator('.is-answered')).toHaveCount(0);
  });

  test('native leads have no terminal in thread actions, needs cards or Agents', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const name = made.sessions[0].name;
    await ctx.patch(made.id, t => {
      t.sessions[0].transport = 'native';
      t.cards.push({ id: 'quiet', kind: 'needs', title: 'Native session', session: name,
        at: new Date().toISOString(), answered: false, system: true });
    });
    await page.goto(ctx.server.url + '/app/thread?id=' + made.id);
    const card = page.locator('.card-needs', { hasText: 'Native session' });
    await expect(card.getByRole('button', { name: 'Dismiss' })).toBeVisible();
    await expect(page.locator('a[href*="/app/terminal?name="]')).toHaveCount(0);
    await page.goto(ctx.server.url + '/app/agents?lead=' + made.id + '&agent=' + name);
    await expect(page.locator('.agents-side .agents-role')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open terminal' })).toHaveCount(0);
  });

  test('Dismiss closes a quiet system card and is absent while a live session holds it', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, (t) => {
      const at = new Date().toISOString();
      t.cards.push({ id: 'quiet', kind: 'needs', title: 'Sign in to Claude', body: 'Sign in.', blocker_type: 'sign_in', session: t.sessions[0].name, at, answered: false, system: true });
      t.cards.push({ id: 'held', kind: 'needs', title: 'Permission held', body: 'Open.', session: t.sessions[0].name, at, answered: false, system: true });
      t.sessions[0].needs_card = 'held';
      t.sessions[0].needs_open = true;
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const quiet = page.locator('.card-needs', { hasText: 'Sign in to Claude' });
    const held = page.locator('.card-needs', { hasText: 'Permission held' });
    await expect(held).toBeVisible();
    await expect(held.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
    await expect(quiet.getByRole('link', { name: 'Open terminal' })).toBeVisible();
    await quiet.getByRole('button', { name: 'Dismiss' }).click();
    await expect(quiet).toHaveClass(/is-answered/);
    await expect(quiet.locator('.answered-tag')).toContainText('Dismissed');
  });

  test('a real lead stall posts a restart card and shows a refused restart', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, thread => {
      const lead = thread.sessions[0];
      Object.assign(lead, { live: true, ready: true, status: 'ready', turn_ended: true,
        _stall: { id: 'failed-turn', reason: 'turn_failed', since: new Date().toISOString(), step: 1 } });
      thread.active_lead = lead.name;
      thread.sent = [{ id: 'earlier-message', session: lead.name, source: 'user', text: 'Continue', at: new Date().toISOString() }];
    });
    await ctx.server.reset({ stateDir: ctx.state });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const card = page.locator('.card-needs', { hasText: 'Restart lead' });
    await expect(card).toContainText('The lead stopped responding. Restarting it keeps your messages and the work so far.');
    const restart = card.getByRole('button', { name: 'Restart lead' });
    await expect(restart).toBeEnabled();
    await expect(card.getByRole('link', { name: 'Open terminal' })).toHaveCount(0);
    if (process.env.WHEELCHAIR_T4_SCREENSHOTS) {
      await page.screenshot({ path: process.env.WHEELCHAIR_T4_SCREENSHOTS + '/restart-open-1280.png' });
      await page.setViewportSize({ width: 390, height: 800 });
      await page.screenshot({ path: process.env.WHEELCHAIR_T4_SCREENSHOTS + '/restart-open-390.png' });
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    let release, reads = 0;
    const hold = new Promise(resolve => { release = resolve; });
    ctx.machine.statusOverride = async () => { reads++; await hold; return null; };
    try {
      await restart.click();
      await expect.poll(() => reads).toBeGreaterThan(0);
      await expect(card).toContainText('The lead is being restarted.');
      if (process.env.WHEELCHAIR_T4_SCREENSHOTS) await page.screenshot({ path: process.env.WHEELCHAIR_T4_SCREENSHOTS + '/restart-running-1280.png' });
    } finally {
      release(); ctx.machine.statusOverride = null;
    }
    await expect(card).toContainText('That restart did not work:');
    await expect(card).toContainText('Try again.');
    await expect(restart).toBeEnabled();
    if (process.env.WHEELCHAIR_T4_SCREENSHOTS) await page.screenshot({ path: process.env.WHEELCHAIR_T4_SCREENSHOTS + '/restart-failed-1280.png' });
  });

  test('an ended lead restart card can be dismissed', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, thread => {
      const lead = thread.sessions[0];
      Object.assign(lead, { live: false, ready: false, status: 'ended', turn_ended: true,
        _stall: { id: 'ended-stall', reason: 'ended', since: new Date().toISOString(), step: 1 } });
      thread.active_lead = lead.name;
      thread.sent = [{ id: 'earlier-message', session: lead.name, source: 'user', text: 'Continue', at: new Date().toISOString() }];
    });
    // Rebuild the hub's work index after writing the isolated fixture.
    await ctx.server.reset({ stateDir: ctx.state });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const card = page.locator('.card-needs', { hasText: 'Restart lead' });
    await expect(card).toBeVisible();
    let presses = 0, restarts = 0;
    await page.route(`**/api/threads/${made.id}/cards/*/press`, async route => {
      expect(route.request().postDataJSON()).toEqual({ action: 'stop-and-restart' });
      presses++; await route.fulfill({ json: { ok: true, state: 'open' } });
    });
    await page.route(`**/api/threads/${made.id}/restart`, async route => {
      restarts++; await route.fulfill({ json: { ok: true } });
    });
    await page.locator('#dead').getByRole('button', { name: 'Restart lead' }).click();
    await expect.poll(() => presses).toBe(1);
    expect(restarts).toBe(0);
    await card.getByRole('button', { name: 'Dismiss' }).click();
    await expect(card).toHaveClass(/is-answered/);
    await expect(card.locator('.answered-tag')).toContainText('Dismissed');
    await page.locator('#dead').getByRole('button', { name: 'Restart lead' }).click();
    await expect.poll(() => restarts).toBe(1);
  });

  test('gated needs cards offer Stop and restart without terminal access', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, thread => {
      const lead = thread.sessions[0];
      const at = new Date().toISOString();
      Object.assign(lead, { init_gate: { state: 'recovering', submit_id: 'init', deadline_at: at } });
      thread.active_lead = lead.name;
      thread.cards.push(...[
        ['permission_prompt', 'Permission needed'],
      ].map(([reason, title]) => ({
        id: reason, reason, title, kind: 'needs', system: true, answered: false,
        body: 'Queued work stays held.', session: lead.name, at, init_submit_id: 'init',
      })));
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    for (const id of ['permission_prompt']) {
      const card = page.locator('#card-' + id);
      await expect(card.getByRole('button', { name: 'Stop and restart' })).toBeVisible();
      await expect(card.getByRole('link', { name: 'Open terminal' })).toHaveCount(0);
      await expect(card.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
    }
    if (process.env.WHEELCHAIR_T6_SCREENSHOT) await page.screenshot({ path: process.env.WHEELCHAIR_T6_SCREENSHOT });
  });

  test('Not merged automatically card shows a single Dismiss button and closes cleanly', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, (t) => {
      t.cards.push({
        id: 'auto-merge-needs', kind: 'needs', title: 'Not merged automatically',
        body: 'Not every change in this pull request has a recorded passing check.',
        auto_merge: true, auto_merge_head: 'a'.repeat(40),
        at: new Date().toISOString(), answered: false, system: true,
      });
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const card = page.locator('.card-needs', { hasText: 'Not merged automatically' });
    await expect(card).toBeVisible();
    await expect(card.getByRole('button', { name: 'Dismiss' })).toHaveCount(1);
    await card.getByRole('button', { name: 'Dismiss' }).click();
    await expect(card).toHaveClass(/is-answered/);
    await expect(card.locator('.answered-tag')).toContainText('Dismissed');
    await expect(card.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
  });
});
