'use strict';

// A lead's needs card is answered from the thread page with Keep going or Talk about it;
// the hub's own needs cards get neither.
const { test, expect } = require('@playwright/test');
const path = require('node:path');
const { api } = require('./helpers/app');
const { startWorld, signIn } = require('./helpers/app-threads-world');

test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

async function captureRestartCard(page, card, name) {
  const output = process.env.WHEELCHAIR_T4_SCREENSHOTS;
  if (!output) return;
  await card.scrollIntoViewIfNeeded();
  const box = await card.boundingBox();
  const viewport = page.viewportSize();
  const padding = 24;
  const x = Math.max(0, Math.floor(box.x) - padding);
  const y = Math.max(0, Math.floor(box.y) - padding);
  const width = Math.min(viewport.width, Math.ceil(box.x + box.width) + padding) - x;
  const height = Math.min(viewport.height, Math.ceil(box.y + box.height) + padding) - y;
  await page.screenshot({ path: path.join(output, name + '.png'), clip: { x, y, width, height } });
}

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

  test('a real lead stall shows a refused restart and a healthy retry replaces the lead', async ({ page }) => {
    const projectThread = await ctx.make({ cli: 'claude' });
    await api(ctx, '/settings/preferences', { method: 'PUT', body: { assistant: 'off', project_leads: 'on' } });
    const { body: { thread: id } } = await api(ctx, '/project-leads', { method: 'POST', body: { machine: 'hub', path: '/tmp/project' } });
    const start = await api(ctx, `/threads/${id}/messages`, { method: 'POST', body: { text: 'Continue' } });
    expect([200, 202]).toContain(start.status);
    const chat = async () => (await api(ctx, `/threads/${id}/chat`)).body;
    const currentLead = body => body.thread.sessions.find(session => session.role === 'lead' && session.live);
    await expect.poll(async () => currentLead(await chat())?.name).toBeTruthy();
    const oldName = currentLead(await chat()).name;
    await ctx.patch(id, thread => {
      const lead = thread.sessions.find(session => session.name === oldName);
      Object.assign(lead, { live: true, ready: true, status: 'ready', turn_ended: true,
        _stall: { id: 'failed-turn', reason: 'turn_failed', since: new Date().toISOString(), step: 1 } });
      thread.active_lead = lead.name;
      thread.sent = [{ id: 'earlier-message', session: lead.name, source: 'user', text: 'Continue', at: new Date().toISOString() }];
    });
    await ctx.server.reset({ stateDir: ctx.state });
    await page.goto(`${ctx.server.url}/app/thread?id=${projectThread.id}`);
    await page.locator('.wc-asst-float').click();
    const popupCard = page.locator('.wc-asst-panel [data-card]', { hasText: 'Restart lead' });
    await expect(popupCard.getByRole('button', { name: 'Restart lead' })).toBeEnabled();
    await expect(popupCard.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
    await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
    const card = page.locator('.card-needs', { hasText: 'Restart lead' });
    await expect(card).toContainText('The lead stopped responding. Restarting it keeps your messages and the work so far.');
    const restart = card.getByRole('button', { name: 'Restart lead' });
    await expect(restart).toBeEnabled();
    await expect(card.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
    await expect(card.getByRole('link', { name: 'Open terminal' })).toHaveCount(0);
    if (process.env.WHEELCHAIR_T4_SCREENSHOTS) {
      await captureRestartCard(page, card, 'restart-open-1280');
      await page.setViewportSize({ width: 390, height: 800 });
      await captureRestartCard(page, card, 'restart-open-390');
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    let release, reads = 0;
    const hold = new Promise(resolve => { release = resolve; });
    ctx.machine.statusOverride = async () => { reads++; await hold; return null; };
    try {
      await restart.click();
      await expect.poll(() => reads).toBeGreaterThan(0);
      await expect(card).toContainText('The lead is being restarted.');
      await expect(restart).toBeDisabled();
      await captureRestartCard(page, card, 'restart-running-1280');
    } finally {
      release(); ctx.machine.statusOverride = null;
    }
    await expect(card).toContainText('That restart did not work:');
    await expect(card).toContainText('Try again.');
    await expect(restart).toBeEnabled();
    await captureRestartCard(page, card, 'restart-failed-1280');
    expect(ctx.machine.sessions.get(oldName).running).toBe(true);
    ctx.machine.status.live_restart = 1;
    await restart.click();
    await expect(card).toHaveClass(/is-answered/);
    await expect(restart).toHaveCount(0);
    const newName = currentLead(await chat())?.name;
    expect(newName).toBeTruthy();
    expect(newName).not.toBe(oldName);
    expect(ctx.machine.sessions.get(newName)?.running).toBe(true);
    expect(ctx.machine.sessions.get(oldName).running).toBe(false);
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

test('a start problem shows the hub card and waiting reason', async ({ page }) => {
  const ctx = await startWorld({ allowReset: true });
  try {
  await signIn(page, ctx);
  ctx.machine.status.native_starts = { default: { lead: { required: true, clis: ['codex'] } } };
  ctx.machine.status.codex = { installed: true, logged_in: true, version: 'codex-cli 0.170.0', tool_observation: 'ready', managed: true };
  await api(ctx, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
  const created = await api(ctx, '/threads', { method: 'POST', body: { project: '/tmp/project', machine: 'hub', message: 'hello' } });
  expect(created.status).toBe(201);
  await page.goto(`${ctx.server.url}/app/thread?id=${created.body.id}`);
  const card = page.locator('.card-needs', { hasText: 'No AI can start' });
  await expect(card).toContainText('Codex on hub is 0.170.0');
  await expect(card.locator('p').filter({ hasText: 'Or turn off Run agents without terminals in Settings → AI providers.' })).toHaveCount(1);
  await expect(card.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Update Codex' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Dismiss' })).toBeVisible();
  await expect.poll(async () => (await api(ctx, `/threads/${created.body.id}/chat`)).body.thread.sessions.find(s => s.role === 'lead')?.waiting_reason).toContain('Waiting:');
  await expect(page.locator('#lead-wait')).toContainText('Waiting:');
  await expect(page.getByText('1 queued: waiting for the lead to start')).toBeVisible();
  if (process.env.T6_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.T6_SCREENSHOTS, 'card-desktop.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  if (process.env.T6_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.T6_SCREENSHOTS, 'card-phone.png') });
  const lead = (await api(ctx, `/threads/${created.body.id}/chat`)).body.thread.sessions.find(s => s.role === 'lead');
  await page.goto(`${ctx.server.url}/app/agents?lead=${created.body.id}&agent=${lead.name}`);
  await expect(page.locator('.agents-side')).toContainText(lead.waiting_reason);
  await page.goto(`${ctx.server.url}/app/thread?id=${created.body.id}`);
  await expect(card).toBeVisible();
  const retry = page.waitForRequest(r => r.url().endsWith('/press') && r.method() === 'POST');
  await card.getByRole('button', { name: 'Try again' }).click();
  expect((await retry).postDataJSON()).toEqual({ action: 'try-again' });
  await card.getByRole('button', { name: 'Dismiss' }).click();
  await expect(card).toHaveClass(/is-answered/);
  } finally { await ctx.close(); }
});

test('a skipped AI note appears in the thread and agent details', async ({ page }) => {
  const ctx = await startWorld({ allowReset: true });
  try {
    await signIn(page, ctx);
    ctx.machine.status.native_starts = { default: { lead: { required: true, clis: ['codex', 'claude'] } } };
    ctx.machine.status.codex = { installed: true, logged_in: true, version: 'codex-cli 0.170.0', tool_observation: 'ready' };
    ctx.machine.status.claude = { installed: true, logged_in: true, version: '2.1.358 (Claude Code)', tool_observation: 'ready' };
    await api(ctx, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt', 'claude'] } });
    const made = await api(ctx, '/threads', { method: 'POST', body: { project: '/tmp/project', machine: 'hub', message: 'hello' } });
    expect(made.status).toBe(201);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.body.id}`);
    await expect(page.locator('#lead-wait')).toContainText('Codex skipped');
    if (process.env.T6_SCREENSHOTS) await page.screenshot({ path: path.join(process.env.T6_SCREENSHOTS, 'note.png') });
    const chat = await api(ctx, `/threads/${made.body.id}/chat`);
    const lead = chat.body.thread.sessions.find(s => s.role === 'lead');
    await page.goto(`${ctx.server.url}/app/agents?lead=${made.body.id}&agent=${lead.name}`);
    await expect(page.locator('.agents-side')).toContainText('Codex skipped');
  } finally { await ctx.close(); }
});

test('the helper strip counts each waiting kind and wraps the reason on a phone', async ({ page }) => {
  const ctx = await startWorld({ allowReset: true });
  try {
    await signIn(page, ctx);
    const made = await ctx.make({ cli: 'claude' });
    const reason = 'Waiting: Codex on a-very-long-machine-name-that-must-wrap-without-moving-the-controls is too old.';
    await ctx.patch(made.id, thread => {
      const lead = thread.sessions[0];
      const held = name => ({ name, role: 'worker', started_by: lead.name, live: true, status: 'waiting', created_at: new Date().toISOString(), queue: [], display_title: name });
      thread.sessions.push({ ...held('problem'), waiting_kind: 'start_problem', waiting_reason: reason });
      thread.sessions.push(held('account'));
      thread.sessions.push({ ...held('confirmation'), unanswered_start: { body: {} } });
    });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#helpers-summary')).toContainText("1 waiting for launch confirmation · 1 waiting for an account · 1 can't start");
    await page.locator('#helpers-toggle').click();
    await expect(page.locator('#helpers-list')).toContainText(reason);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const send = page.locator('#send');
    const bounds = await send.boundingBox();
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  } finally { await ctx.close(); }
});

test('a lead that ran and stopped does not show its old error as a start failure', async ({ page }) => {
  const ctx = await startWorld({ allowReset: true });
  try {
    await signIn(page, ctx);
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, thread => {
      Object.assign(thread.sessions[0], { live: false, status: 'failed', launch_confirmed: true, error: 'an old error' });
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#dead')).toContainText('The lead has stopped');
    await expect(page.locator('#dead')).not.toContainText('Could not start the lead');
  } finally { await ctx.close(); }
});

test('updating a blocked AI waits, fails, and succeeds through the hub', async ({ page }) => {
  const ctx = await startWorld({ allowReset: true });
  let release;
  try {
    await signIn(page, ctx);
    const busy = await ctx.make({ cli: 'codex' });
    await ctx.patch(busy.id, t => { Object.assign(t.sessions[0], { provider: 'gpt', live: true, status: 'ready', ready: true, turn_ended: false }); });
    ctx.machine.status.native_starts = { default: { lead: { required: true, clis: ['codex'] } } };
    ctx.machine.status.codex = { installed: true, logged_in: true, version: 'codex-cli 0.170.0', tool_observation: 'ready', managed: true };
    ctx.machine.status.recipes = { gpt: true };
    await api(ctx, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    await api(ctx, '/harnesses?fresh=1');
    const made = await api(ctx, '/threads', { method: 'POST', body: { project: '/tmp/project', machine: 'hub', message: 'hello' } });
    const id = made.body.id;
    await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
    const card = page.locator('.card-needs', { hasText: 'No AI can start' });
    const update = card.getByRole('button', { name: 'Update Codex' });
    await expect(update).toBeEnabled();
    const data = (await api(ctx, `/threads/${id}/chat`)).body.cards.find(c => c.reason === 'start_problem');
    const tick = () => api(ctx, `/threads/${id}/cards/${data.id}/press`, { method: 'POST', body: { action: 'update', value: data.lines[0].id } });
    const held = new Promise(resolve => { release = resolve; });
    await page.route(`**/api/threads/${id}/cards/${data.id}/press`, async route => { await held; await route.continue(); });
    const request = page.waitForRequest(r => r.url().endsWith('/press') && r.method() === 'POST');
    await update.click();
    expect((await request).postDataJSON()).toEqual({ action: 'update', value: data.lines[0].id });
    await expect(update).toBeDisabled();
    const response = page.waitForResponse(r => r.url().endsWith('/press') && r.request().method() === 'POST');
    release();
    await response;
    await page.unroute(`**/api/threads/${id}/cards/${data.id}/press`);
    await expect(card).toContainText('Waiting for its agents to finish');
    await expect(update).toBeDisabled();
    await ctx.patch(busy.id, t => { t.sessions[0].turn_ended = true; t.sessions[0].queue = []; t.sessions[0].turns = []; });
    await expect.poll(async () => { await tick(); return ctx.machine.calls.filter(c => c.method === 'POST' && c.path === '/v1/harnesses/gpt/install').length; }, { intervals: [25], timeout: 3000 }).toBe(1);
    await expect(card).toContainText('Updating…');
    await expect(update).toBeDisabled();
    ctx.machine.finishInstall('gpt', 'failed', 'Disk <img src=x> is full.');
    await tick();
    await expect(card).toContainText('Disk <img src=x> is full.');
    await expect(card.locator('img')).toHaveCount(0);
    await expect(update).toBeEnabled();
    await update.click();
    await expect(card).toContainText('Updating…');
    ctx.machine.status.codex.version = 'codex-cli 0.180.0';
    ctx.machine.finishInstall('gpt', 'succeeded');
    await tick();
    await expect(card).toHaveClass(/is-answered/);
    await expect.poll(async () => (await api(ctx, `/threads/${id}/chat`)).body.thread.sessions.find(s => s.role === 'lead')?.status).not.toBe('waiting');
  } finally { release?.(); await ctx.close(); }
});

test('a stopped lead waits for a gated restart with a start problem', async ({ page }) => {
  const ctx = await startWorld({ allowReset: true });
  try {
    await signIn(page, ctx);
    const made = await ctx.make({ cli: 'claude' });
    const name = made.sessions[0].name;
    await ctx.patch(made.id, t => {
      const lead = t.sessions[0];
      Object.assign(lead, { live: false, status: 'ended', init_gate: { state: 'open', submit_id: 'first-init' } });
      t.active_lead = name;
      t.lead_succession = [{ from: 'old-lead', to: name, attempt_id: 'handoff', at: new Date().toISOString() }];
    });
    Object.assign(ctx.machine.status, { live_restart: 1, lead_succession: 1, lead_input_protocol: 1 });
    ctx.machine.status.native_starts = { default: { lead: { required: true, clis: ['claude'] } } };
    ctx.machine.status.claude = { installed: false, logged_in: true, tool_observation: 'missing' };
    await api(ctx, '/harnesses?fresh=1');
    const restarted = await api(ctx, `/threads/${made.id}/restart`, { method: 'POST', body: {} });
    expect(restarted.status).toBe(201);
    await expect.poll(async () => (await api(ctx, `/threads/${made.id}/chat`)).body.thread.restart_start_wait).toContain('Waiting:');
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#lead-wait')).toContainText('Waiting:');
    await expect(page.locator('#dead')).toBeHidden();
    const card = page.locator('.card-needs', { hasText: 'No AI can start' });
    await expect(card).toBeVisible();
    const reason = (await api(ctx, `/threads/${made.id}/chat`)).body.thread.restart_start_wait;
    const rows = (await api(ctx, '/agents')).body.leads;
    expect(rows.find(row => row.thread_id === made.id).restart_start_wait).toBe(reason);
    await page.goto(`${ctx.server.url}/app/agents?lead=${made.id}&agent=${name}`);
    await expect(page.locator('.agents-side')).toContainText(reason);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    ctx.machine.status.claude = { installed: true, logged_in: true, version: '2.1.358 (Claude Code)', tool_observation: 'ready' };
    await card.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(async () => (await api(ctx, `/threads/${made.id}/chat`)).body.thread.restart_start_wait).toBeNull();
    await expect(card).toHaveClass(/is-answered/);
  } finally { await ctx.close(); }
});


test('a quota wait keeps the existing refill text', async ({ page }) => {
  const ctx = await startWorld({ allowReset: true });
  try {
    await signIn(page, ctx);
    const made = await ctx.make({ cli: 'codex' });
    await ctx.patch(made.id, thread => Object.assign(thread.sessions[0], {
      status: 'waiting', live: true, waiting_kind: 'quota', waiting_provider: 'gpt',
      waiting_until: new Date(Date.now() + 3600000).toISOString(), waiting_reason: 'quota exhausted',
    }));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#lead-wait')).toContainText('Waiting for GPT to refill, about');
    await expect(page.locator('#lead-wait')).not.toContainText('quota exhausted');
  } finally { await ctx.close(); }
});
