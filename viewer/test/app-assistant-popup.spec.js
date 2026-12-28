'use strict';

// The assistant pop-up (viewer/pages/assistant-popup.js) against the real hub behind a real
// viewer server: the button's presence, the sheet and side panel, sending, "thinking…", the
// unread dot and the off state.
const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');
const { api, machinePost } = require('./helpers/app');

const OLD = '2026-01-01T10:00:00.000Z';
const NEW = '2026-01-01T11:00:00.000Z';

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async () => { await ctx.reset(); });
test.afterAll(async () => { await ctx?.close(); });

test.describe('assistant pop-up', () => {
  test.beforeEach(async ({ page }) => { await signIn(page, ctx); });
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

  const setting = (page, assistant) => page.evaluate(async (value) => {
    const res = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: value }) });
    if (!res.ok) throw new Error('preferences ' + res.status);
  }, assistant);
  const status = (page) => page.evaluate(async () => (await fetch('/wheelchair/api/assistant')).json());
  async function turnOn(page) {
    await setting(page, 'on');
    const s = await status(page);
    expect(s.on).toBe(true);
    return s.thread;
  }
  const projectPage = async (page) => {
    const made = await ctx.make({ cli: 'claude' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  };
    // A reply only shows after a human line, so each seed starts with one (older than the replies).
  const seedAssistant = async (id, lines) => {
    await ctx.timedTranscript(id, [['human', 'hello', '2025-12-31T00:00:00.000Z'], ...lines]);
  };

  test('shows the assistant start problem card', async ({ page }) => {
    ctx.machine.status.native_starts = { assistant: { required: true, clis: ['claude'] } };
    ctx.machine.status.claude = { installed: true, logged_in: true, version: '1.0.0 (Claude Code)', tool_observation: 'ready', managed: true };
    await api(ctx, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
    const assistant = await turnOn(page);
    await api(ctx, `/threads/${assistant}/messages`, { method: 'POST', body: { text: 'hello' } });
    await projectPage(page);
    await page.locator('.wc-asst-float').click();
    const card = page.locator('.wc-asst-panel [data-card]', { hasText: 'No AI can start' });
    await expect(card).toContainText('Claude Code on hub is 1.0.0');
    await expect(page.locator('.wc-asst-wait')).toContainText('Waiting:');
    await expect(card.getByRole('button', { name: 'Update Claude Code' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Dismiss' })).toBeVisible();
  });

  test('popup links keep their conversation IDs across the Assistant and Project lead switch', async ({ page }, testInfo) => {
    const assistant = await turnOn(page);
    const project = await ctx.make({ cli: 'claude' });
    await api(ctx, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
    const lead = (await api(ctx, '/project-leads', {
      method: 'POST', body: { machine: 'hub', path: '/tmp/project' },
    })).body.thread;
    expect(new Set([project.id, assistant, lead]).size).toBe(3);

    const repos = await makeTemp('popup-plan-');
    const relative = 'docs/plans/popup-plan/PLAN.md';
    const target = path.join(repos, 'wc', project.id);
    const leadDir = path.join(repos, 'lead');
    for (const [id, checkout, heading] of [
      [project.id, target, 'Project target draft'],
      [lead, leadDir, 'Project lead conversation draft'],
    ]) {
      const file = path.join(checkout, relative);
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, '# ' + heading + '\n');
      await ctx.patch(id, t => { t.worktree = checkout; t.slug = 'popup-plan'; });
    }
    await ctx.patch(lead, t => { t.sessions = [{ ...ctx.lead(project.id), name: `wc-${lead}-lead` }]; });
    await seedAssistant(lead, [['assistant', `[lead plan](${relative})`, OLD]]);
    const absolute = path.join(target, relative);
    await seedAssistant(assistant, [['assistant', `[target plan](${absolute})`, OLD]]);
    testInfo.annotations.push({ type: 'fixture IDs', description: `assistant=${assistant}, project lead=${lead}, target=${project.id}` });

    await page.goto(`${ctx.server.url}/app/thread?id=${project.id}`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    const choices = panel.locator('.lead-switch').getByRole('button');
    const leadPlan = panel.getByRole('link', { name: 'lead plan' });
    const targetPlan = panel.getByRole('link', { name: 'target plan' });
    const checkOwner = async (link, owner, href) => {
      await expect(link).toHaveAttribute('href', '/wheelchair/app/doc?owner=' + owner + '&path=' + encodeURIComponent(href));
    };
    await checkOwner(leadPlan, lead, relative);
    await choices.filter({ hasText: 'Assistant' }).click();
    await expect(leadPlan).toBeHidden();
    await checkOwner(targetPlan, assistant, absolute);
    await choices.filter({ hasText: /lead/i }).click();
    await expect(targetPlan).toBeHidden();
    await checkOwner(leadPlan, lead, relative);
    const [leadDoc] = await Promise.all([
      page.context().waitForEvent('page'),
      leadPlan.click({ modifiers: ['ControlOrMeta'] }),
    ]);
    await expect(leadDoc).toHaveURL(`${ctx.server.url}/app/doc?thread=${lead}&file=PLAN.md&slug=popup-plan`);
    await expect(leadDoc.locator('#content h1')).toHaveText('Project lead conversation draft');
    await leadDoc.close();
    await choices.filter({ hasText: 'Assistant' }).click();
    const [binding] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname.endsWith(`/threads/${assistant}/doc-link`)),
      targetPlan.click(),
    ]);
    expect(binding.status()).toBe(200);
    await expect(page).toHaveURL(`${ctx.server.url}/app/doc?thread=${project.id}&file=PLAN.md&slug=popup-plan`);
    await expect(page.locator('#content h1')).toHaveText('Project target draft');
  });

  test('chat shows new replies while a restart state read is held', async ({ page }) => {
    const id = await turnOn(page);
    await seedAssistant(id, [['assistant', 'Reply before the hold', OLD]]);
    let hold = false;
    let heldReads = 0;
    let release;
    const held = new Promise(resolve => { release = resolve; });
    await page.route(`**/api/threads/${id}/restart`, async route => {
      if (hold && route.request().method() === 'GET') {
        heldReads++;
        await held;
      }
      await route.continue();
    });
    try {
      await page.goto(`${ctx.server.url}/app/threads`);
      await page.locator('.wc-asst-float').click();
      const panel = page.locator('.wc-asst-panel');
      await expect(panel).toContainText('Reply before the hold');
      hold = true;
      await expect.poll(() => heldReads, { timeout: 5000 }).toBe(1);
      await seedAssistant(id, [
        ['assistant', 'Reply before the hold', OLD],
        ['assistant', 'Reply during the hold', NEW],
      ]);
      await expect(panel).toContainText('Reply during the hold', { timeout: 8000 });
      expect(heldReads).toBe(1);
    } finally {
      hold = false;
      release();
    }
  });

  test('live restart confirms, retries a lost reply, and displays pending and refusal', async ({ page }) => {
    const id = await turnOn(page);
    const attempts = [];
    let mode = 'lost';
    let outcome = null;
    await page.route(`**/api/threads/${id}/restart`, async route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { restart_eligible: true, restart: outcome } });
      attempts.push(route.request().postDataJSON());
      if (mode === 'lost') { mode = 'pending'; return route.abort(); }
      if (mode === 'pending') {
        const { attempt_id, expected_lead } = attempts.at(-1);
        return route.fulfill({ json: { state: 'pending', attempt_id, expected_lead } });
      }
      return route.fulfill({ status: 409, json: { error: 'app-error', detail: 'Restart refused' } });
    });
    await page.goto(`${ctx.server.url}/app/threads`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    await panel.getByRole('button', { name: 'Restart', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Confirm restart' })).toBeVisible();
    await panel.getByRole('button', { name: 'Confirm restart' }).click();
    await expect(panel).toContainText('Restarting…');
    await expect(panel).toContainText('Message will queue until the new lead is ready');
    await expect.poll(() => attempts.length).toBeGreaterThanOrEqual(2);
    expect(attempts[0]).toEqual(attempts[1]);
    expect(attempts[0].expected_lead).toBeTruthy();
    outcome = { attempt_id: attempts[0].attempt_id, expected_lead: attempts[0].expected_lead, state: 'failed', error: 'Restart failed' };
    mode = 'refuse';
    await expect(panel).toContainText('Restart failed');
    await panel.getByRole('button', { name: 'Restart', exact: true }).click();
    await panel.getByRole('button', { name: 'Confirm restart' }).click();
    await expect(panel).toContainText('Restart refused');
    expect(attempts[2].expected_lead).toBe(attempts[0].expected_lead);
    expect(attempts[2].attempt_id).not.toBe(attempts[0].attempt_id);
  });

  test('project lead popup offers live restart and stopped restart keeps its old request', async ({ page }) => {
    await setting(page, 'off');
    await page.evaluate(async () => { await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) }); });
    const made = await ctx.make({ cli: 'claude' });
    const leadId = await page.evaluate(async () => {
      const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/project' }) });
      return (await res.json()).thread;
    });
    const source = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${made.id}.json`), 'utf8')).sessions[0];
    const leadName = `wc-${leadId}-lead`;
    await ctx.patch(leadId, t => { t.sessions = [{ ...source, name: leadName, live: true }]; });
    let live = true;
    const posts = [];
    await page.route(`**/api/threads/${leadId}/chat**`, async route => {
      const { response, json: data } = await fetchUnconditionalChat(route);
      data.thread.sessions = [{ name: leadName, role: 'lead', live }];
      await fulfillChatJson(route, response, data);
    });
    await page.route(`**/api/threads/${leadId}/restart`, async route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { restart_eligible: live, restart: null } });
      posts.push(route.request().postDataJSON());
      return route.fulfill({ status: 409, json: { error: 'app-error', detail: 'Restart refused' } });
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    await panel.getByRole('button', { name: 'Restart', exact: true }).click();
    await panel.getByRole('button', { name: 'Confirm restart' }).click();
    await expect(panel).toContainText('Restart refused');
    expect(posts[0].expected_lead).toBe(leadName);
    expect(posts[0].attempt_id).toBeTruthy();
    live = false;
    await expect(panel).toContainText("The project lead isn't running");
    await panel.getByRole('button', { name: 'Restart', exact: true }).click();
    await expect.poll(() => posts.length).toBe(2);
    expect(posts[1]).toEqual({});
  });

  test('project lead restart card and stopped panel use the card press', async ({ page }) => {
    await setting(page, 'off');
    await api(ctx, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
    const made = await ctx.make({ cli: 'claude' });
    const leadId = (await api(ctx, '/project-leads', { method: 'POST', body: { machine: 'hub', path: '/tmp/project' } })).body.thread;
    const leadName = `wc-${leadId}-lead`;
    let restarting = false, showCard = true, presses = 0, restarts = 0;
    await page.route(`**/api/threads/${leadId}/chat**`, async route => {
      const { response, json } = await fetchUnconditionalChat(route);
      json.thread.sessions = [{ name: leadName, role: 'lead', live: false }];
      json.cards = showCard ? [{ id: 'restart-card', kind: 'needs', reason: 'lead_restart', system: true,
        title: 'Restart lead', body: restarting ? 'The lead is being restarted.' : 'The lead stopped responding.',
        blocking: false, restarting, at: '2030-01-01T01:00:00.000Z' }] : [];
      await fulfillChatJson(route, response, json);
    });
    await page.route(`**/api/threads/${leadId}/cards/restart-card/press`, async route => {
      expect(route.request().postDataJSON()).toEqual({ action: 'stop-and-restart' });
      presses++; restarting = true; await route.fulfill({ json: { ok: true, state: 'running' } });
    });
    await page.route(`**/api/threads/${leadId}/restart`, async route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { restart_eligible: false, restart: null } });
      restarts++; await route.fulfill({ json: { ok: true } });
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    const card = panel.locator('[data-card="restart-card"]');
    await card.getByRole('button', { name: 'Restart lead' }).click();
    await expect.poll(() => presses).toBe(1);
    await expect(card.getByRole('button', { name: 'Restart lead' })).toBeDisabled();
    await expect(card.getByRole('link', { name: 'Open terminal' })).toHaveCount(0);
    restarting = false; await page.reload(); await page.locator('.wc-asst-float').click();
    await panel.locator('.wc-asst-stopped').getByRole('button', { name: 'Restart', exact: true }).click();
    await expect.poll(() => presses).toBe(2);
    expect(restarts).toBe(0);
    showCard = false; await page.reload(); await page.locator('.wc-asst-float').click();
    await panel.locator('.wc-asst-stopped').getByRole('button', { name: 'Restart', exact: true }).click();
    await expect.poll(() => restarts).toBe(1);
  });

  test('button shows on a project thread page, not on the assistant thread page; off adds nothing', async ({ page }) => {
    const id = await turnOn(page);
    await projectPage(page);
    await expect(page.locator('.wc-asst-float')).toBeVisible();
    await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
    await expect(page.locator('#app-nav')).toBeVisible();
    await expect(page.locator('.col-list')).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.locator('.wc-asst-float')).toHaveCount(0);
    await page.goto(`${ctx.server.url}/app/threads`);
    await expect(page.locator('.wc-asst-float')).toBeVisible();
    await setting(page, 'off');
    await page.goto(`${ctx.server.url}/app/agents`);
    await expect(page.locator('#app-nav .seg')).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(page.locator('.wc-asst-float, .wc-asst-panel')).toHaveCount(0);
  });

  test('turning off removes an open panel without reloading', async ({ page }) => {
    await turnOn(page);
    await page.goto(`${ctx.server.url}/app/threads`);
    await page.locator('.wc-asst-float').click();
    await expect(page.locator('.wc-asst-panel')).toBeVisible();
    await setting(page, 'off');
    await expect(page.locator('.wc-asst-float, .wc-asst-panel')).toHaveCount(0, { timeout: 15000 });
  });

  test('turning on in an open tab and off and on again restores the button', async ({ page }) => {
    test.setTimeout(90000);
    await page.clock.install();
    await projectPage(page);
    await expect(page.locator('.wc-asst-float')).toHaveCount(0);
    await setting(page, 'on');
    await page.clock.fastForward(30000);
    await expect(page.locator('.wc-asst-float')).toBeVisible();
    await setting(page, 'off');
    await page.clock.fastForward(10000);
    await expect(page.locator('.wc-asst-float')).toHaveCount(0);
    await setting(page, 'on');
    await page.clock.fastForward(30000);
    await expect(page.locator('.wc-asst-float')).toBeVisible();
  });

  test('a new restart context line lights the unread dot', async ({ page }) => {
    const id = await turnOn(page);
    await seedAssistant(id, [['assistant', 'Old news', OLD]]);
    let restarted = false;
    await page.route(`**/api/threads/${id}/chat`, async (route) => {
      const { response, json: data } = await fetchUnconditionalChat(route);
      if (restarted) data.items.push({ type: 'context', text: 'Assistant restarted · starting fresh', at: NEW });
      await fulfillChatJson(route, response, data);
    });
    await page.goto(`${ctx.server.url}/app/threads`);
    await page.locator('.wc-asst-float').click();
    await expect(page.locator('.wc-asst-panel')).toContainText('Old news');
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('.wc-asst-unread')).toBeHidden();
    restarted = true;
    await expect(page.locator('.wc-asst-unread')).toBeVisible({ timeout: 15000 });
  });

  test('keeps a draft until the first chat response arrives', async ({ page }) => {
    const id = await turnOn(page);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    let intercepted;
    const requested = new Promise((resolve) => { intercepted = resolve; });
    const errors = [];
    const messages = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith(`/threads/${id}/messages`)) messages.push(request);
    });
    await page.route(`**/api/threads/${id}/chat`, async (route) => {
      intercepted();
      await held;
      await route.continue();
    });
    try {
      await page.goto(`${ctx.server.url}/app/threads`);
      await requested;
      await page.locator('.wc-asst-float').click();
      const input = page.getByRole('textbox', { name: 'Message the assistant' });
      const send = page.getByRole('button', { name: 'Send' });
      await input.fill('A draft before loading');
      await expect(send).toBeDisabled();
      await input.press('Enter');
      await send.evaluate((button) => button.click());
      expect(errors).toEqual([]);
      expect(messages).toHaveLength(0);
      await expect(input).toHaveValue('A draft before loading');
      release();
      await expect(send).toBeEnabled();
      const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/threads/${id}/messages`));
      await send.click();
      expect((await sent).postDataJSON()).toEqual({ text: 'A draft before loading' });
    } finally {
      release();
    }
  });

  test('keeps a pending message when earlier transcript text matches', async ({ page }) => {
    const id = await turnOn(page);
    await seedAssistant(id, [['human', 'yes', OLD]]);
    await page.route('**/api/threads/*/messages', (route) => route.fulfill({ status: 200, json: { ok: true } }));
    await page.goto(`${ctx.server.url}/app/threads`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    await expect(panel.locator('.wc-asst-human')).toHaveText(['hello', 'yes']);
    await panel.getByRole('textbox', { name: 'Message the assistant' }).fill('yes');
    await panel.getByRole('button', { name: 'Send' }).click();
    await expect(panel.locator('.wc-asst-human')).toHaveText(['hello', 'yes', 'yes']);
  });

  test('renders context, a press, and question consequences and sends an answer', async ({ page }) => {
    const id = await turnOn(page);
    await ctx.transcript(id);
    await ctx.patch(id, (t) => {
      t.cards.push({ id: 'popup-question', kind: 'question', question: 'Which path?', fits: 'Choose a path', why: 'A decision', options: [{ id: 'a', label: 'First', consequence: 'The first consequence' }, { id: 'b', label: 'Second', consequence: 'The second consequence' }], leaning: 'a', at: '2030-01-01T00:00:00.000Z' });
    });
    await page.goto(`${ctx.server.url}/app/threads`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    await expect(panel.locator('.wc-asst-context')).toContainText('Lead restarted');
    await expect(panel.locator('.wc-asst-press')).toContainText('Picked Option B');
    const card = panel.locator('[data-card="popup-question"]');
    await expect(card).toContainText('The first consequence');
    await expect(card.getByRole('button', { name: 'Send answer' })).toBeDisabled();
    await card.getByRole('textbox', { name: 'Answer in your own words' }).fill('My own answer');
    const press = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/threads/${id}/cards/popup-question/press`));
    await card.getByRole('button', { name: 'Send answer' }).click();
    expect((await press).postDataJSON()).toEqual({ action: 'answered', value: 'My own answer' });
  });

  test('8: scoped disclosure survives popup redraw and plain questions have none', async ({ page }) => {
    const id = await turnOn(page);
    await ctx.transcript(id);
    await ctx.patch(id, t => {
      const question = { kind: 'question', question: 'Which path?', options: [{ id: 'a', label: 'First', consequence: 'Short' }], at: '2030-01-01T00:00:00.000Z' };
      t.cards.push({ ...question, id: 'scoped-popup', follow_up_scope: { option: 'a', kind: 'prose', summary: 'Full popup brief' } }, { ...question, id: 'plain-popup' }, { ...question, id: 'answered-popup', answered: true, answered_action: 'picked', answered_value: 'First', follow_up_scope: { option: 'a', kind: 'open', title: 'Popup follow-up', summary: 'Popup exact summary', depends_on_parent: false, commits: ['abc1234'], group: null, reuse: null } }, { ...question, id: 'invalid-popup', follow_up_scope: { option: 'nope', kind: 'prose', summary: 'Not for this card' } });
    });
    let presses = 0; page.on('request', r => { if (r.url().includes('/cards/scoped-popup/press')) presses++; });
    await page.goto(`${ctx.server.url}/app/threads`); await page.locator('.wc-asst-float').click();
    const card = page.locator('[data-card="scoped-popup"]');
    await card.locator('summary').click(); await expect(card.getByText('Full popup brief')).toBeVisible();
    await expect(page.locator('[data-card="plain-popup"] details.follow-up-scope')).toHaveCount(0);
    await expect(page.locator('[data-card="invalid-popup"] details.follow-up-scope')).toHaveCount(0);
    const answered = page.locator('[data-card="answered-popup"]');
    await answered.locator('summary').focus(); await page.keyboard.press('Enter');
    await expect(answered.getByText('Popup exact summary', { exact: true })).toBeVisible(); await expect(answered.getByText('abc1234', { exact: true })).toBeVisible();
    await expect(answered.getByText("Doesn't depend on this thread.")).toBeVisible();
    await ctx.patch(id, t => { t.cards.find(c => c.id === 'scoped-popup').question = 'Updated path?'; });
    await expect(card.getByText('Updated path?')).toBeVisible({ timeout: 15000 });
    await expect(card.locator('details')).toHaveAttribute('open', ''); expect(presses).toBe(0);
  });

  test('sign-in needs cards display account punctuation literally', async ({ page }) => {
    const id = await turnOn(page);
    await seedAssistant(id, [['assistant', 'Cards follow', OLD]]);
    const body = 'Sign in to Team *Backup* on machine_[west].';
    await ctx.patch(id, (t) => {
      t.cards.push(
        { id: 'sign-in-needs', kind: 'needs', system: true, blocker_type: 'sign_in', title: 'Sign in', body, at: '2030-01-01T01:00:00.000Z' },
        { id: 'ordinary-needs', kind: 'needs', title: 'Other', body: 'Review *this*', at: '2030-01-01T02:00:00.000Z' }
      );
    });
    await page.goto(`${ctx.server.url}/app/threads`);
    await page.locator('.wc-asst-float').click();
    const card = page.locator('.wc-asst-panel [data-card="sign-in-needs"]');
    await expect(card.locator('p')).toHaveText(body);
    await expect(card.locator('em')).toHaveCount(0);
    await expect(page.locator('.wc-asst-panel [data-card="ordinary-needs"] em')).toHaveText('this');
  });

  test('system needs, file, image and lesson cards retain their content and actions', async ({ page }) => {
    const id = await turnOn(page);
    await seedAssistant(id, [['assistant', 'Cards follow', OLD]]);
    let paneName;
    await ctx.patch(id, (t) => {
      paneName = t.sessions[0].name;
      t.cards.push(
        { id: 'unknown-session', kind: 'needs', system: true, session: 'wc-demo-missing', blocking: false, title: 'Missing session', body: 'Gone', at: '2030-01-01T00:50:00.000Z' },
        { id: 'sys-needs', kind: 'needs', system: true, session: paneName, blocking: false, title: 'Needs attention', body: 'Review this', items: ['First detail'], at: '2030-01-01T01:00:00.000Z' },
        { id: 'file-card', kind: 'file', title: 'Notes', name: 'notes.txt', file: '123-notes.txt', size: 25, at: '2030-01-01T02:00:00.000Z' },
        { id: 'image-card', kind: 'image', title: 'Picture', file: '456-image.png', mockup: { graph: 'design', width: 390, height: 844 }, at: '2030-01-01T03:00:00.000Z' },
        { id: 'lesson-card', kind: 'lesson', action: 'add', for: 'worker', snapshot: { text: 'Use the log', provider: 'codex', project: '/tmp/project' }, why: 'It helps', at: '2030-01-01T04:00:00.000Z' }
      );
    });
    await page.goto(`${ctx.server.url}/app/threads`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    const needs = panel.locator('[data-card="sys-needs"]');
    await expect(needs).toContainText('First detail');
    await expect(needs.getByRole('link', { name: 'Open terminal' })).toHaveAttribute('href', '/wheelchair/app/terminal?name=' + paneName, { timeout: 15000 });
    const missing = panel.locator('[data-card="unknown-session"]');
    await expect(missing).toBeVisible();
    await expect(missing.getByRole('link', { name: 'Open terminal' })).toHaveCount(0);
    const file = panel.locator('[data-card="file-card"]');
    await expect(file).toContainText('25 B');
    await expect(file.getByRole('link', { name: 'Preview' })).toHaveAttribute('href', `/wheelchair/app/file?thread=${id}&file=123-notes.txt`);
    await expect(file.getByRole('link', { name: 'Download' })).toHaveAttribute('href', `/wheelchair/api/threads/${id}/files/123-notes.txt`);
    const image = panel.locator('[data-card="image-card"]');
    await expect(image.locator('img')).toHaveAttribute('alt', 'Picture');
    await expect(image).toContainText('Mockup not found');
    await image.getByRole('link', { name: 'Open full size' }).click();
    const popup = page.getByRole('dialog', { name: 'Picture', exact: true });
    await expect(popup).toBeVisible();
    await image.evaluate((node) => node.replaceWith(node.cloneNode(true))); // a redraw while the popup is open
    await page.keyboard.press('Escape');
    await expect(popup).toHaveCount(0);
    await expect(panel).toBeVisible();
    await expect(image.getByRole('link', { name: 'Open full size' })).toBeFocused();
    await expect(panel.locator('[data-card="lesson-card"]')).toContainText('Use the log');
    await expect(panel.locator('[data-card="lesson-card"]')).toContainText('only in project');
    const dismissed = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/threads/${id}/cards/sys-needs/dismiss`));
    await needs.getByRole('button', { name: 'Dismiss' }).click();
    await dismissed;
    await expect(needs).toHaveClass(/\bis-answered\b/);
    await expect(needs).toContainText('Dismissed');
    await expect(needs.getByRole('button', { name: 'Dismiss' })).toHaveCount(0);
    await expect(needs).toHaveCSS('opacity', '0.6');
  });

  test('closing an image on the Agents page keeps the selected package item', async ({ page }) => {
    const id = await turnOn(page);
    await ctx.patch(id, (t) => { t.cards.push({ id: 'image-card', kind: 'image', title: 'Picture', file: '456-image.png', at: '2030-01-01T03:00:00.000Z' }); });
    const coordinator = await ctx.make({ cli: 'claude' });
    await ctx.patch(coordinator.id, (t) => { t.package = { items: [{ id: 'a', title: 'Unopened item', needs: [], thread: null }], rev: 1 }; });
    await page.goto(`${ctx.server.url}/app/agents?lead=${coordinator.id}`);
    await page.locator('.package-item').filter({ hasText: 'Unopened item' }).click();
    const details = page.locator('.agents-side h2');
    await expect(details).toHaveText('Unopened item');
    await page.locator('.wc-asst-float').click();
    await page.locator('.wc-asst-panel [data-card="image-card"] a').click();
    const popup = page.locator('dialog.ip');
    await expect(popup).toBeVisible();
    await page.goBack();
    await expect(popup).toHaveCount(0);
    await expect(details).toHaveText('Unopened item');
    await expect(page.locator('.wc-asst-panel')).toBeVisible();
  });

  test('answered, resolved and retracted cards lose amber styling and dim to match the thread page', async ({ page }) => {
    const id = await turnOn(page);
    await seedAssistant(id, [['assistant', 'Cards follow', OLD]]);
    await ctx.patch(id, (t) => {
      t.cards.push(
        { id: 'open-needs', kind: 'needs', system: true, blocking: false, title: 'Sessions ended', body: 'Stopped', at: '2030-01-01T01:00:00.000Z' },
        { id: 'dismissed-needs', kind: 'needs', system: true, blocking: false, title: 'Sessions ended', body: 'Stopped earlier', answered: true, resolved_by: 'user', at: '2030-01-01T02:00:00.000Z' },
        { id: 'answered-question', kind: 'question', question: 'Pick one?', options: [{ id: 'a', label: 'A', consequence: 'First' }], leaning: 'a', answered: true, answered_action: 'picked', answered_value: 'A', at: '2030-01-01T03:00:00.000Z' },
        { id: 'resolved-question', kind: 'question', question: 'Resolved?', options: [{ id: 'a', label: 'A', consequence: 'First' }], leaning: 'a', answered: true, resolved_by: 'wc-demo-lead', resolved_note: 'Settled in chat', at: '2030-01-01T04:00:00.000Z' },
        { id: 'retracted-needs', kind: 'needs', title: 'Old blocker', body: 'No longer needed', retracted_at: '2030-01-01T05:00:00.000Z', retracted_note: 'No longer relevant', at: '2030-01-01T05:00:00.000Z' }
      );
    });
    await page.goto(`${ctx.server.url}/app/threads`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    const styleOf = (locator) => locator.evaluate((el) => {
      const s = getComputedStyle(el);
      const small = el.querySelector('small');
      return { opacity: s.opacity, border: s.borderTopColor, bg: s.backgroundColor, label: small ? getComputedStyle(small).color : null };
    });
    const open = panel.locator('[data-card="open-needs"]');
    const dismissed = panel.locator('[data-card="dismissed-needs"]');
    const answeredQ = panel.locator('[data-card="answered-question"]');
    const resolvedQ = panel.locator('[data-card="resolved-question"]');
    const retracted = panel.locator('[data-card="retracted-needs"]');
    await expect(open).toBeVisible();
    await expect(dismissed).toHaveClass(/\bis-answered\b/);
    await expect(answeredQ).toHaveClass(/\bis-answered\b/);
    await expect(resolvedQ).toHaveClass(/\bis-answered\b/);
    await expect(resolvedQ).toHaveClass(/\bis-resolved\b/);
    await expect(retracted).toHaveClass(/\bis-retracted\b/);

    const openStyle = await styleOf(open);
    const dismissedStyle = await styleOf(dismissed);
    const answeredQStyle = await styleOf(answeredQ);
    const resolvedQStyle = await styleOf(resolvedQ);
    const retractedStyle = await styleOf(retracted);

    expect(openStyle.opacity).toBe('1');
    for (const s of [dismissedStyle, answeredQStyle, resolvedQStyle, retractedStyle]) {
      expect(s.border).not.toBe(openStyle.border);
      expect(s.bg).not.toBe(openStyle.bg);
      expect(s.label).not.toBe(openStyle.label);
    }
    expect(dismissedStyle.opacity).toBe('0.6');
    expect(answeredQStyle.opacity).toBe('1');
    expect(resolvedQStyle.opacity).toBe('0.6');
    expect(retractedStyle.opacity).toBe('0.6');
  });

  const NOT_USED = 'GPT is set to Not used for heavy in Settings → Models';
  const NO_LADDER = "No enabled provider in this role's provider ladder in Settings → Models";
  const waitFor = (id, reason) => ctx.patch(id, (t) => {
    Object.assign(t.sessions[0], { live: true, ready: false, status: 'waiting', waiting_until: '2099-01-01T00:00:00.000Z', waiting_reason: reason });
  });
  const stopWaiting = (id) => ctx.patch(id, (t) => {
    const s = t.sessions[0];
    delete s.status; delete s.waiting_until; delete s.waiting_reason;
  });

  for (const [name, viewport] of [['desktop', { width: 1280, height: 800 }], ['phone', { width: 390, height: 844 }]]) {
    test.describe(`configuration wait on ${name}`, () => {
      test.use({ viewport });

      test('shows why the assistant cannot start above the composer, only while it waits on Settings → Models', { tag: '@firefox' }, async ({ page }) => {
        const id = await turnOn(page);
        await seedAssistant(id, [['assistant', 'Hi', OLD]]);
        await waitFor(id, NOT_USED);
        await page.goto(`${ctx.server.url}/app/threads`);
        await page.locator('.wc-asst-float').click();
        const panel = page.locator('.wc-asst-panel');
        const line = panel.locator('.wc-asst-wait');
        await expect(line).toBeVisible();
        await expect(line).toHaveText(NOT_USED + '.');
        const panelBox = await panel.boundingBox();
        const box = await line.boundingBox();
        const composer = await panel.locator('.wc-asst-compose').boundingBox();
        expect(box.y + box.height).toBeLessThanOrEqual(composer.y + 1);
        expect(box.x).toBeGreaterThanOrEqual(panelBox.x);
        expect(box.x + box.width).toBeLessThanOrEqual(panelBox.x + panelBox.width);
        expect(await line.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);
        await waitFor(id, 'GPT is left out in Settings');
        await expect(line).toBeHidden();
        await waitFor(id, NO_LADDER);
        await expect(line).toHaveText(NO_LADDER + '.');
        await expect(line).toBeVisible();
        await stopWaiting(id);
        await expect(line).toBeHidden();
      });
    });
  }

  test('the configuration wait follows the project lead and Assistant switch', async ({ page }) => {
    const id = await turnOn(page);
    await seedAssistant(id, [['assistant', 'Hi', OLD]]);
    await page.evaluate(async () => {
      const res = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) });
      if (!res.ok) throw new Error('preferences ' + res.status);
    });
    await waitFor(id, NOT_USED);
    await projectPage(page);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    const line = panel.locator('.wc-asst-wait');
    const choices = panel.getByRole('group', { name: 'Conversation' }).getByRole('button');
    await expect(choices).toHaveCount(2);
    // The project lead opens first and was never started.
    await expect(choices.first()).toHaveAttribute('aria-pressed', 'true');
    await expect(line).toBeHidden();
    await choices.last().click();
    await expect(line).toHaveText(NOT_USED + '.');
    await choices.first().click();
    await expect(line).toBeHidden();
    await choices.last().click();
    await expect(line).toBeVisible();
  });

  test('the thread page shows a configuration wait as its own reason', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await waitFor(made.id, NOT_USED);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#lead-wait')).toHaveText(NOT_USED + '.');
  });

  // Transcript rows with tool steps: [[type, text, iso], ...] where type is human, assistant or tool.
  async function stepsTranscript(id, lines) {
    const file = path.join(ctx.state, `${id}.jsonl`);
    const rows = [
      { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: '[wc:role] lead instructions' } },
      { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'ROLE-REPLY-HIDDEN' }] } },
      { type: 'user', origin: { kind: 'human' }, timestamp: '2025-12-31T00:00:00.000Z', message: { role: 'user', content: 'hello' } },
    ];
    for (const [type, text, timestamp] of lines) {
      if (type === 'human') rows.push({ type: 'user', origin: { kind: 'human' }, timestamp, message: { role: 'user', content: text } });
      else rows.push({ type: 'assistant', timestamp, message: { role: 'assistant', content: [type === 'tool' ? { type: 'tool_use', name: text, input: {} } : { type: 'text', text }] } });
    }
    await fs.writeFile(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
    await ctx.patch(id, (t) => { t.sessions[0].transcript_path = file; t.sessions[0].cli = 'claude'; });
  }
  // Settings → Tool steps: Show (the hub drops tool steps from the chat otherwise).
  const showToolSteps = (page) => page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool_steps: 'show' }) });
    if (!res.ok) throw new Error('preferences ' + res.status);
  });
  const seenKey = (id) => 'wc-seen:' + id;
  const setSeenValue = (page, id, at) => page.evaluate(([key, value]) => localStorage.setItem(key, value), [seenKey(id), at]);
  const getSeenValue = (page, id) => page.evaluate((key) => localStorage.getItem(key), seenKey(id));
  const chatRead = (page, id) => page.waitForResponse((r) => r.url().endsWith(`/api/threads/${id}/chat`) && r.ok(), { timeout: 15000 });
  // Start waiting before the navigation so a first response that lands early is not missed.
  const loadThenRead = async (page, id, load) => { const read = chatRead(page, id); await load(); await read; };
  const peerLog = (...entries) => (t) => { t.peer_log = entries.map(([at, direction]) => ({ at, thread: 'other-thread', title: 'Other thread', session: 's', direction: direction || 'sent' })); };
  const P1 = '2026-01-01T12:00:00.000Z', P2 = '2026-01-01T12:20:00.000Z', LATER = '2026-01-01T11:30:00.000Z';

  test.describe('unread activity', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('a new tool step lights the assistant dot; old steps, the user\'s own messages do not; opening clears it', async ({ page }) => {
      const id = await turnOn(page);
      await showToolSteps(page);
      await stepsTranscript(id, [['assistant', 'Old news', OLD], ['tool', 'Read', OLD]]);
      await page.goto(`${ctx.server.url}/app/threads`);
      await setSeenValue(page, id, OLD);
      await loadThenRead(page, id, () => page.reload());
      await expect(page.locator('.wc-asst-float')).toBeVisible();
      await expect(page.locator('.wc-asst-unread')).toBeHidden();   // the tool step is not newer than what was seen
      await stepsTranscript(id, [['assistant', 'Old news', OLD], ['tool', 'Read', OLD], ['human', 'my own words', NEW]]);
      await page.waitForTimeout(100);
      await chatRead(page, id);
      await expect(page.locator('.wc-asst-unread')).toBeHidden();   // the user's own message never lights it
      await stepsTranscript(id, [['assistant', 'Old news', OLD], ['tool', 'Read', OLD], ['human', 'my own words', NEW], ['tool', 'Bash', '2026-01-01T11:30:00.000Z']]);
      await expect(page.locator('.wc-asst-unread')).toBeVisible({ timeout: 15000 });
      await page.locator('.wc-asst-float').click();
      await expect(page.locator('.wc-asst-panel .wc-asst-tool').last()).toContainText('Bash');
      expect(await getSeenValue(page, id)).toBe('2026-01-01T11:30:00.000Z');
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(page.locator('.wc-asst-unread')).toBeHidden();
    });

    test('a second event in an already-seen folded peer line relights the dot in place and both views clear it', async ({ page }) => {
      const id = await turnOn(page);
      await stepsTranscript(id, [['assistant', 'First', OLD], ['assistant', 'Last words', LATER]]);
      await ctx.patch(id, peerLog([P1]));
      const items = () => page.evaluate(async (threadId) => (await (await fetch(`/wheelchair/api/threads/${threadId}/chat`)).json()).items.map((i) => [i.type, i.at, i.last_at || null, i.count || null]), id);
      await page.goto(`${ctx.server.url}/app/threads`);
      await setSeenValue(page, id, P1);
      await loadThenRead(page, id, () => page.reload());
      await expect(page.locator('.wc-asst-unread')).toBeHidden();
      const before = await items();
      expect(before.filter((i) => i[0] === 'peer')).toEqual([['peer', P1, P1, 1]]);
      // The hub folds a second event into the same line: it keeps its place, and carries the newer time.
      await ctx.patch(id, peerLog([P1], [P2, 'received']));
      const after = await items();
      expect(after.map((i) => i[0])).toEqual(before.map((i) => i[0]));
      expect(after.filter((i) => i[0] === 'peer')).toEqual([['peer', P1, P2, 2]]);
      // Seen is already past the first event but this line's latest time is past it too: the dot relights.
      await setSeenValue(page, id, P1);
      await expect(page.locator('.wc-asst-unread')).toBeVisible({ timeout: 15000 });
      await page.locator('.wc-asst-float').click();
      await expect(page.locator('.wc-asst-panel')).toContainText('2 messages');
      expect(await getSeenValue(page, id)).toBe(P2);
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(page.locator('.wc-asst-unread')).toBeHidden();
      // The thread page marks the same line seen too, and the read survives going back to a page with the pop-up.
      await ctx.patch(id, peerLog([P1], [P2, 'received'], ['2026-01-01T12:25:00.000Z']));
      await setSeenValue(page, id, P1);
      await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
      await expect(page.locator('#chat')).toContainText('3 messages');
      await expect.poll(() => getSeenValue(page, id)).toBe('2026-01-01T12:25:00.000Z');
      await loadThenRead(page, id, () => page.goto(`${ctx.server.url}/app/threads`));
      await expect(page.locator('.wc-asst-float')).toBeVisible();
      await expect(page.locator('.wc-asst-unread')).toBeHidden();
    });

    test('the dot follows the selected conversation; the project lead ignores tool steps and peers', async ({ page }) => {
      const assistantId = await turnOn(page);
      await showToolSteps(page);
      await page.evaluate(async () => {
        const res = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) });
        if (!res.ok) throw new Error('preferences ' + res.status);
      });
      const made = await ctx.make({ cli: 'claude' });
      const leadId = await page.evaluate(async () => {
        const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/project' }) });
        if (!res.ok) throw new Error('project lead ' + res.status);
        return (await res.json()).thread;
      });
      expect(leadId).toBeTruthy();
      // The project lead's thread gets a lead session of its own (a copy of an ordinary thread's).
      const source = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${made.id}.json`), 'utf8')).sessions[0];
      await ctx.patch(leadId, (t) => { t.sessions = [{ ...source, name: `wc-${leadId}-lead`, live: true }]; });
      expect(leadId).not.toBe(assistantId);
      await stepsTranscript(assistantId, [['assistant', 'Old news', OLD], ['tool', 'Bash', NEW]]);
      await stepsTranscript(leadId, [['assistant', 'Lead old', OLD], ['tool', 'Read', NEW]]);
      await ctx.patch(leadId, peerLog([P1], [P2, 'received']));   // folds into one line: first at P1, latest P2
      await ctx.patch(assistantId, peerLog([P1], [P2, 'received']));
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await setSeenValue(page, assistantId, OLD);
      await setSeenValue(page, leadId, OLD);
      await loadThenRead(page, leadId, () => page.reload());
      const panel = page.locator('.wc-asst-panel');
      const choices = panel.getByRole('group', { name: 'Conversation' }).getByRole('button');
      // The project lead is shown first: its tool step and peer line are newer than what was seen, yet leave the dot off.
      await page.waitForTimeout(500);
      await expect(page.locator('.wc-asst-unread')).toBeHidden();
      const minWidth = () => page.locator('.wc-asst-float').evaluate((el) => getComputedStyle(el).minWidth);
      expect(await minWidth()).not.toBe('129px');   // the project lead's button keeps its own sizing
      await page.locator('.wc-asst-float').click();
      await expect(choices).toHaveCount(2);
      await expect.poll(() => getSeenValue(page, leadId)).toBe(P1);   // opening the lead marks its peer line seen at its first time, not its latest
      expect(await getSeenValue(page, assistantId)).toBe(OLD);   // and not the assistant
      await choices.last().click();   // Assistant
      await expect(panel.locator('.wc-asst-tool')).toContainText('Bash');
      await expect.poll(() => getSeenValue(page, assistantId)).toBe(P2);   // the assistant sees its folded peer line's latest time
      expect(await getSeenValue(page, leadId)).toBe(P1);
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(page.locator('.wc-asst-unread')).toBeHidden();
      expect(await minWidth()).toBe('129px');   // the assistant is selected, so the closed button takes its 129px floor
      // A new reply from the assistant lights its dot again.
      await stepsTranscript(assistantId, [['assistant', 'Old news', OLD], ['tool', 'Bash', NEW], ['assistant', 'Assistant has news', '2026-01-01T13:00:00.000Z']]);
      await expect(page.locator('.wc-asst-unread')).toBeVisible({ timeout: 15000 });
      // The project lead's own thread page marks its folded peer line seen at the line's first time too, not its latest.
      // (The hub's own "session ended" needs card is stamped now and would hide which time the page used; drop it.)
      await ctx.patch(leadId, (t) => { t.cards = t.cards.filter((c) => c.kind !== 'needs'); });
      await setSeenValue(page, leadId, OLD);
      await page.goto(`${ctx.server.url}/app/thread?id=${leadId}`);
      await expect(page.locator('#chat')).toContainText('2 messages');
      await expect.poll(() => getSeenValue(page, leadId)).toBe(P1);
      await page.waitForTimeout(500);
      expect(await getSeenValue(page, leadId)).toBe(P1);
    });
  });

  test.describe('launcher placement', () => {
    for (const width of [320, 390, 1280]) {
      test(`fits navigation at ${width}px`, { tag: '@firefox' }, async ({ page }) => {
        await page.setViewportSize({ width, height: 844 });
        await turnOn(page);
        await page.route('**/api/agents', route => route.fulfill({ json: { leads: [{ session: { live: true, children: [{ live: true }, { live: true }] } }] } }));
        await page.goto(`${ctx.server.url}/app/threads`);
        await expect(page.locator('#app-nav .count')).toHaveText('3');
        const button = page.locator('.wc-asst-float');
        await expect(button).toBeVisible();
        const box = await button.boundingBox();
        if (width < 900) {
          const nav = await page.locator('#app-nav').boundingBox();
          const needs = await page.locator('.needs-count').boundingBox();
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
          expect(box.x).toBeGreaterThanOrEqual(needs.x + needs.width);
          expect(box.y + box.height).toBeLessThanOrEqual(nav.y + nav.height);
          expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
          await expect(page.locator('#app-nav')).toHaveClass(width === 320 ? /nav-wrapped/ : /^(?!.*nav-wrapped)/);
          const links = page.locator('#app-nav .seg a');
          for (let i = 0; i < await links.count(); i++) {
            const link = links.nth(i);
            const rect = await link.boundingBox();
            expect(rect.x).toBeGreaterThanOrEqual(0);
            expect(rect.x + rect.width).toBeLessThanOrEqual(width);
            expect(await link.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
            await link.focus(); await expect(link).toBeFocused();
            if (width === 320) expect(rect.y).toBeGreaterThanOrEqual(box.y + box.height);
            else expect(Math.abs(rect.y - box.y)).toBeLessThan(5);
          }
          await page.locator('.needs-count').focus(); await expect(page.locator('.needs-count')).toBeFocused();
          await button.focus(); await expect(button).toBeFocused();
        } else {
          expect(Math.abs(box.width - 129)).toBeLessThanOrEqual(3);
          expect(box.x + box.width).toBe(width - 24);
        }
      });
    }
    test('late availability and changing counts update the sticky offset', { tag: '@firefox' }, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 844 });
      await page.clock.install();
      let count = 0;
      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [{ session: { live: true, children: [{ live: true }, { live: true }] } }] } }));
      await page.route('**/api/features', route => route.fulfill({ json: { needs: Array(count).fill({}) } }));
      const made = await ctx.make({ cli: 'claude' });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(page.locator('.needs-count')).toHaveAttribute('aria-label', 'Needs you: 0');
      await expect(page.locator('.needs-count .n')).toHaveText('0');
      await expect(page.locator('#app-nav .count')).toHaveText('3');
      await expect(page.locator('.wc-asst-float')).toHaveCount(0);
      await page.locator('.needs-count').evaluate(el => el.addEventListener('click', e => { e.preventDefault(); el.dataset.hit = 'yes'; }));
      await page.locator('.needs-count').click();
      await expect(page.locator('.needs-count')).toHaveAttribute('data-hit', 'yes');
      const oldHeight = await page.locator('#app-nav').evaluate(el => el.getBoundingClientRect().height);
      await turnOn(page);
      await page.clock.fastForward(30000);
      await expect(page.locator('.wc-asst-float')).toBeVisible();
      expect(await page.locator('#app-nav').evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(oldHeight);
      count = 12;
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await expect(page.locator('.needs-count')).toHaveAttribute('aria-label', 'Needs you: 12');
      await expect.poll(() => page.evaluate(() => {
        const nav = document.querySelector('#app-nav').getBoundingClientRect();
        return Math.abs(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) - nav.height);
      })).toBeLessThan(1);
      const geometry = await page.evaluate(() => {
        const nav = document.querySelector('#app-nav').getBoundingClientRect();
        const header = document.querySelector('.thread-head').getBoundingClientRect();
        return { navBottom: nav.bottom, headerTop: header.top, width: document.documentElement.scrollWidth };
      });
      expect(geometry.headerTop).toBeGreaterThanOrEqual(geometry.navBottom - 1);
      expect(geometry.width).toBe(320);
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 844 });
        for (const control of await page.locator('#app-nav .seg a, .needs-count, .wc-asst-float').all()) {
          await expect(control).toBeVisible();
          const rect = await control.boundingBox();
          expect(rect.x).toBeGreaterThanOrEqual(0);
          expect(rect.x + rect.width).toBeLessThanOrEqual(width);
          expect(await control.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      }
    });
    test('conversation links and latest jump remain reachable above the composer', { tag: '@firefox' }, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 844 });
      await turnOn(page);
      const made = await ctx.make({ cli: 'claude' });
      await ctx.timedTranscript(made.id, [
        ...Array.from({ length: 35 }, (_, i) => ['human', 'Conversation ' + i, new Date(Date.UTC(2026, 0, 2, 0, i)).toISOString()]),
        ['assistant', 'Visit [example](https://example.com) for details', '2026-01-02T01:00:00.000Z'],
      ]);
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(page.locator('#chat')).toContainText('Conversation 34');
      await page.evaluate(() => window.scrollTo(0, 0));
      const link = page.locator('#chat a[href="https://example.com"]');
      await link.scrollIntoViewIfNeeded();
      await expect(link).toBeVisible();
      expect(await link.evaluate(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === el; })).toBe(true);
      const jump = page.locator('#jump-bottom');
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(jump).toBeVisible();
      await jump.click();
      await expect.poll(() => page.evaluate(() => document.body.scrollHeight - innerHeight - scrollY)).toBeLessThan(5);
      await expect(page.locator('#composer')).toBeVisible();
    });
    for (const action of ['wait', 'move focus', 'close']) {
      test(`opening a loading project draft respects focus: ${action}`, async ({ page }) => {
        await turnOn(page);
        await page.evaluate(async () => { await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) }); });
        await page.addInitScript(() => {
          let release;
          const gate = new Promise(resolve => { release = resolve; });
          window.releaseDraftRead = release;
          let draft;
          Object.defineProperty(window, 'WCProjectLeadDraft', {
            configurable: true,
            get: () => draft,
            set(value) {
              draft = value;
              const open = value.open;
              value.open = (...args) => {
                const store = open(...args);
                const read = store.read.bind(store);
                store.read = async (...readArgs) => { await gate; return read(...readArgs); };
                return store;
              };
            },
          });
        });
        await projectPage(page);
        const launcher = page.locator('.wc-asst-float');
        await launcher.click();
        const input = page.locator('.wc-asst-input');
        await expect(input).toBeDisabled();
        const close = page.locator('.wc-asst-close');
        if (action === 'move focus') await close.focus();
        if (action === 'close') await close.click();
        await page.evaluate(() => window.releaseDraftRead());
        if (action === 'wait') {
          await expect(input).toBeEnabled();
          await expect(input).toBeFocused();
        } else if (action === 'move focus') {
          await expect(input).toBeEnabled();
          await expect(close).toBeFocused();
        } else {
          await expect(launcher).toBeFocused();
          await expect(input).toBeEnabled();
          await expect(launcher).toBeFocused();
        }
      });
    }
    test('keeps an open conversation across the breakpoint and returns focus', { tag: '@firefox' }, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await turnOn(page);
      await page.evaluate(async () => { await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) }); });
      await projectPage(page);
      const launcher = page.locator('.wc-asst-float');
      await expect(launcher).toBeVisible();
      await launcher.focus();
      await page.setViewportSize({ width: 1000, height: 844 });
      await expect(launcher).toBeFocused();
      expect(await launcher.evaluate(el => el.parentElement === document.body)).toBe(true);
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(launcher).toBeFocused();
      await launcher.click();
      await expect(page.locator('.wc-asst-input')).toBeFocused();
      const choices = page.locator('.lead-switch').getByRole('button');
      await expect(choices).toHaveCount(2);
      await expect(choices.first()).toHaveAttribute('aria-pressed', 'true');
      await choices.last().click();
      await expect(choices.last()).toHaveAttribute('aria-pressed', 'true');
      await page.setViewportSize({ width: 1000, height: 844 });
      await expect(page.locator('.wc-asst-panel')).toBeVisible();
      await expect(choices.last()).toHaveAttribute('aria-pressed', 'true');
      await page.setViewportSize({ width: 320, height: 844 });
      await page.locator('.wc-asst-close').click();
      await expect(page.locator('.wc-asst-float')).toBeFocused();
      await expect(page.locator('.wc-asst-float')).toHaveCount(1);
    });
  });

  test.describe('phone', () => {
    test.use({ viewport: { width: 390, height: 844 } });
    async function clearComposer(page) {
      await expect.poll(async () => {
        const b = await page.locator('.wc-asst-float').boundingBox();
        const c = await page.locator('#composer').boundingBox();
        return b && c ? c.y - (b.y + b.height) : -1000;
      }).toBeGreaterThanOrEqual(0);
    }
    const lines = (count) => Array.from({ length: count }, (_, i) => ['human', 'Conversation ' + i, new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString()]);
    for (const [name, count] of [['short', 1], ['long', 30]]) {
      test(`closed button clears the ${name} project composer`, async ({ page }) => {
        await turnOn(page);
        const made = await ctx.make({ cli: 'claude' });
        await ctx.timedTranscript(made.id, lines(count));
        await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
        await expect(page.locator('#chat')).toContainText('Conversation 0');
        await clearComposer(page);
      });
    }
    test('button follows the composer as a short thread grows', async ({ page }) => {
      await turnOn(page);
      const made = await ctx.make({ cli: 'claude' });
      await ctx.timedTranscript(made.id, lines(1));
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(page.locator('#chat')).toContainText('Conversation 0');
      await clearComposer(page);
      await ctx.timedTranscript(made.id, lines(30));
      await expect(page.locator('#chat')).toContainText('Conversation 29', { timeout: 15000 });
      await clearComposer(page);
    });

    test('opens as a sheet covering nearly the screen, with a close control', { tag: '@firefox' }, async ({ page }) => {
      const id = await turnOn(page);
      await seedAssistant(id, [['assistant', 'Hello from the assistant', OLD]]);
      await page.goto(`${ctx.server.url}/app/threads`);
      await page.locator('.wc-asst-float').click();
      const panel = page.locator('.wc-asst-panel');
      await expect(panel).toBeVisible();
      await expect(panel).toContainText('Hello from the assistant');
      const box = await panel.boundingBox();
      expect(box.width).toBeGreaterThan(390 - 24);
      expect(box.height).toBeGreaterThan(844 - 40);
      await expect(page.locator('.wc-asst-shade')).toBeVisible();
      await expect(page.getByRole('link', { name: /Open thread/ })).toHaveAttribute('href', `/wheelchair/app/thread?id=${id}`);
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(panel).toBeHidden();
      await expect(page.locator('.wc-asst-float')).toBeVisible();
    });
  });

  test.describe('desktop', () => {
    test.use({ viewport: { width: 1280, height: 800 } });

    test('opens as a side panel and sends text to the assistant thread', { tag: '@firefox' }, async ({ page }) => {
      const id = await turnOn(page);
      await seedAssistant(id, [['assistant', 'Hello from the assistant', OLD]]);
      await page.goto(`${ctx.server.url}/app/threads`);
      await page.locator('.wc-asst-float').click();
      const panel = page.locator('.wc-asst-panel');
      const box = await panel.boundingBox();
      expect(box.width).toBeLessThan(500);
      expect(box.x + box.width).toBeGreaterThan(1280 - 40);
      await expect(page.locator('.wc-asst-shade')).toBeHidden();
      const sent = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/api/threads/${id}/messages`));
      await page.getByRole('textbox', { name: 'Message the assistant' }).fill('where do things stand?');
      await page.getByRole('button', { name: 'Send' }).click();
      expect((await sent).postDataJSON()).toEqual({ text: 'where do things stand?' });
      await expect(panel.locator('.wc-asst-human', { hasText: 'where do things stand?' })).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Message the assistant' })).toHaveValue('');
    });

    test('shows thinking while the lead is mid-turn and not after', async ({ page }) => {
      const id = await turnOn(page);
      await seedAssistant(id, [['assistant', 'Hi', OLD]]);
      await ctx.patch(id, (t) => { Object.assign(t.sessions[0], { live: true, ready: true, turn_ended: true }); });
      await page.goto(`${ctx.server.url}/app/threads`);
      await page.locator('.wc-asst-float').click();
      await expect(page.locator('.wc-asst-panel')).toContainText('Hi');
      await expect(page.locator('.wc-asst-work')).toHaveCount(0);
      await ctx.patch(id, (t) => { t.sessions[0].turn_ended = false; });
      await expect(page.locator('.wc-asst-work')).toContainText('thinking');
      await ctx.patch(id, (t) => { t.sessions[0].turn_ended = true; });
      await expect(page.locator('.wc-asst-work')).toHaveCount(0);
    });

    test('unread dot appears for a newer item and clears on open', async ({ page }) => {
      const id = await turnOn(page);
      await seedAssistant(id, [['assistant', 'Old news', OLD], ['assistant', 'Newer news', NEW]]);
      await page.goto(`${ctx.server.url}/app/threads`);
      await page.evaluate(([key, at]) => localStorage.setItem(key, at), ['wc-seen:' + id, OLD]);
      await page.reload();
      await expect(page.locator('.wc-asst-unread')).toBeVisible();
      await page.locator('.wc-asst-float').click();
      await expect(page.locator('.wc-asst-panel')).toContainText('Newer news');
      expect(await page.evaluate((key) => localStorage.getItem(key), 'wc-seen:' + id)).toBe(NEW);
      await page.getByRole('button', { name: 'Close' }).click();
      await expect(page.locator('.wc-asst-unread')).toBeHidden();
      await page.reload();
      await expect(page.locator('.wc-asst-float')).toBeVisible();
      await page.waitForTimeout(1500);
      await expect(page.locator('.wc-asst-unread')).toBeHidden();
    });

    test('says the assistant is not running and offers Restart', async ({ page }) => {
      const id = await turnOn(page);
      await seedAssistant(id, [['assistant', 'Hi', OLD]]);
      await ctx.patch(id, (t) => { t.sessions = []; });
      await page.goto(`${ctx.server.url}/app/threads`);
      await page.locator('.wc-asst-float').click();
      await expect(page.locator('.wc-asst-stopped')).toContainText("The assistant isn't running");
      await expect(page.getByRole('button', { name: 'Restart' })).toBeVisible();
      await expect(page.getByRole('textbox', { name: 'Message the assistant' })).toBeDisabled();
      await page.getByRole('button', { name: 'Restart' }).click();
      await expect(page.getByRole('textbox', { name: 'Message the assistant' })).toBeEnabled();
    });
  });
});

test('poll does not allow a second send while a message is in flight', async ({ page }) => {
  let release;
  try {
    await signIn(page, ctx);
    await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) }));
    const id = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
    let count = 0, polls = 0;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route(`**/api/threads/${id}/messages`, async (route) => { count++; await held; await route.fulfill({ json: { ok: true } }); });
    await page.route(`**/api/threads/${id}/chat`, async (route) => { polls++; await route.continue(); });
    await page.goto(`${ctx.server.url}/app/threads`);
    await page.locator('.wc-asst-float').click();
    const send = page.getByRole('button', { name: 'Send' });
    await page.getByRole('textbox', { name: 'Message the assistant' }).fill('Only once');
    await expect(send).toBeEnabled();
    await send.click();
    await expect.poll(() => count).toBe(1);
    const before = polls;
    await expect.poll(() => polls, { timeout: 15000 }).toBeGreaterThan(before);
    await expect(send).toBeDisabled();
    await send.evaluate((button) => button.click());
    expect(count).toBe(1);
  } finally { if (release) release(); await page.unrouteAll({ behavior: 'ignoreErrors' }); }
});

test('sending preserves a different draft typed while the request is in flight', async ({ page }) => {
  let release;
  try {
    await signIn(page, ctx);
    await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) }));
    const id = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
    let received = false;
    const held = new Promise(resolve => { release = resolve; });
    await page.route(`**/api/threads/${id}/messages`, async route => { received = true; await held; await route.fulfill({ json: { ok: true } }); });
    await page.goto(`${ctx.server.url}/app/threads`);
    await page.locator('.wc-asst-float').click();
    const input = page.getByRole('textbox', { name: 'Message the assistant' });
    await input.fill('First message');
    await page.getByRole('button', { name: 'Send' }).click();
    await expect.poll(() => received).toBe(true);
    await input.fill('Second draft');
    release();
    await expect(page.getByRole('button', { name: 'Send' })).toBeEnabled();
    await expect(input).toHaveValue('Second draft');
  } finally { if (release) release(); await page.unrouteAll({ behavior: 'ignoreErrors' }); }
});

test('switching to the assistant reveals only the first unread notice', { tag: '@firefox' }, async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on', project_leads: 'on' }) }));
  const id = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
  const source = await ctx.make({ cli: 'claude', title: 'Release checklist' });
  await page.evaluate(() => fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/project' }) }));
  const first = { type: 'notice', id: 'switch-first', at: '2026-01-01T00:00:00.000Z', text: 'First update', thread: source.id, title: 'Source', project: 'Project' };
  const last = { ...first, id: 'switch-last', at: '2026-03-01T00:00:00.000Z', text: 'Last update' };
  let release, arrived;
  const held = new Promise(resolve => { release = resolve; });
  const waiting = new Promise(resolve => { arrived = resolve; });
  try {
    await page.route(`**/api/threads/${id}/chat`, async route => {
      const { response, json } = await fetchUnconditionalChat(route);
      json.items = [first, ...Array.from({ length: 60 }, (_, i) => ({ type: 'human', text: 'History ' + i, at: '2026-02-01T00:00:00.000Z' })), last];
      arrived(); await held; await fulfillChatJson(route, response, json);
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${source.id}`);
    await page.locator('.wc-asst-float').click();
    const choices = page.getByRole('group', { name: 'Conversation' });
    const assistant = choices.getByRole('button', { name: 'Assistant', exact: true });
    await assistant.click(); await waiting;
    await choices.getByRole('button', { name: / lead$/ }).click();
    const response = page.waitForResponse(response => response.url().includes(`/threads/${id}/chat`));
    release();
    await response;
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), 'wc-seen-notices:' + id)).toBeNull();
    await assistant.click();
    const firstRow = page.locator('[data-notice-id="switch-first"]');
    const lastRow = page.locator('[data-notice-id="switch-last"]');
    await expect(firstRow).toBeInViewport();
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), 'wc-seen-notices:' + id)).toContain(first.id);
    expect(await lastRow.evaluate(row => { const r = row.getBoundingClientRect(), v = document.querySelector('.wc-asst-chat').getBoundingClientRect(); return r.top < v.bottom && r.bottom > v.top; })).toBe(false);
    expect(await page.evaluate(key => localStorage.getItem(key), 'wc-seen-notices:' + id)).not.toContain(last.id);
    await lastRow.scrollIntoViewIfNeeded();
    await expect.poll(() => page.evaluate(key => localStorage.getItem(key), 'wc-seen-notices:' + id)).toContain(last.id);
  } finally { if (release) release(); }
});

test('popup keeps a delayed older notice unread until opening reveals it', { tag: '@firefox' }, async ({ page }) => {
  await signIn(page, ctx);
  await apiTurnOn();
  async function apiTurnOn() { await page.evaluate(async () => { await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) }); }); }
  const id = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
  const source = await ctx.make({ cli: 'claude', title: '<img>' });
  const notice = { type: 'notice', id: 'popup-old', at: '2026-01-01T00:00:00.000Z', text: '<b>Waiting</b>', thread: source.id, title: '<img>', project: 'Project' };
  const stoppedNotice = { type: 'notice', id: 'stopped-notice', at: '2026-03-01T00:00:00.000Z', text: 'Stopped update', thread: 'wc-source-1', title: 'Source', project: 'Project' };
  let publish = false, busy = false;
  await page.route(`**/api/threads/${id}/chat`, async route => {
    const { response, json } = await fetchUnconditionalChat(route);
    json.thread.sessions = busy ? [{ role: 'lead', name: 'assistant-lead', live: true, ready: true, turn_ended: false, queue: [] }] : [];
    json.items = [...(publish ? [notice] : []), ...Array.from({ length: 60 }, (_, i) => ({ type: 'human', text: 'History ' + i, at: '2026-02-01T00:00:00.000Z' })), stoppedNotice];
    await fulfillChatJson(route, response, json);
  });
  await page.goto(`${ctx.server.url}/app/threads`); await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-convo')).toContainText('History 59');
  await expect(page.locator('.wc-asst-stopped')).toBeVisible();
  await expect(page.locator('[data-notice-id="stopped-notice"]')).toContainText('Stopped update');
  busy = true; publish = true;
  await expect(page.locator('[data-notice-id="popup-old"]')).toHaveCount(1, { timeout: 10000 });
  await expect(page.locator('.wc-asst-work')).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), 'wc-seen-notices:' + id)).not.toContain(notice.id);
  await page.getByRole('button', { name: 'Close' }).click(); await expect(page.locator('.wc-asst-unread')).toBeVisible();
  await page.locator('.wc-asst-float').click();
  const row = page.locator('[data-notice-id="popup-old"]'); await expect(row).toBeInViewport();
  await expect(row).toContainText('<b>Waiting</b>'); await expect(row.locator('b, img')).toHaveCount(0);
  await expect(row.locator('a')).toHaveAttribute('href', '/wheelchair/app/thread?id=' + source.id);
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), 'wc-seen-notices:' + id)).toContain('popup-old');
  await ctx.patch(source.id, (t) => { t._assistant_notices = [notice]; });
  await ctx.post(source.id, { kind: 'progress', stage: 'review', pass: 1, phase: 'checking', machines: [], choice_waiting: false });
  await ctx.timedTranscript(id, Array.from({ length: 60 }, (_, i) => ['human', 'History ' + i, '2026-02-01T00:00:00.000Z']));
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.locator('#chat')).toContainText('History 59');
  await page.getByRole('button', { name: 'Load older messages' }).click();
  await expect(page.locator('[data-notice-id="popup-old"]')).toHaveCount(1);
  expect(await page.evaluate(key => localStorage.getItem(key), 'wc-seen-notices:' + id)).toContain('popup-old');
});
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

test('pop-up renders project-lead attribution, answered card label, and take-back guard', async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) });
    if (!res.ok) throw new Error('preferences ' + res.status);
  });
  const id = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
  await ctx.timedTranscript(id, [
    ['human', '[wc:project-lead] message from project lead', OLD],
    ['assistant', 'Lead reply', OLD],
  ]);
  await ctx.patch(id, (t) => {
    const queue = [
      { id: 'pl-q', source: 'user', at: '2030-01-01T00:00:00.000Z', text: '[wc:project-lead] internal' },
      { id: 'user-q', source: 'user', at: '2030-01-01T00:00:01.000Z', text: 'ordinary user queued' },
    ];
    t.sessions[0].queue = queue;
    t.queues = { [t.sessions[0].name]: queue };
    t.cards.push(
      { id: 'q-pl', kind: 'question', question: 'PL answered?', options: [{ id: 'a', label: 'Yes', consequence: 'c' }], answered: true, answered_action: 'picked', answered_value: 'Yes', answered_by: 'project-lead', at: NEW },
      { id: 'q-asst', kind: 'question', question: 'Asst answered?', options: [{ id: 'a', label: 'Yes', consequence: 'c' }], answered: true, answered_action: 'picked', answered_value: 'Yes', answered_by: 'assistant', at: NEW },
    );
  });

  await page.goto(`${ctx.server.url}/app/threads`);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  const human = panel.locator('.wc-asst-human', { hasText: 'message from project lead' });
  await expect(human.locator('.wc-asst-tag')).toHaveText('From your project lead');
  await expect(panel.locator('[data-card="q-pl"]')).toContainText('by your project lead');
  await expect(panel.locator('[data-card="q-asst"]')).toContainText('by your assistant');

  const plPending = panel.locator('.wc-asst-pending', { hasText: 'internal' });
  await expect(plPending).toBeVisible();
  await expect(plPending.locator('.wc-asst-tag')).toHaveText('From your project lead');
  await expect(plPending.locator('.wc-asst-queued-tag')).toHaveText('queued');
  await expect(plPending).not.toContainText('[wc:project-lead]');
  await expect(panel).not.toContainText('[wc:project-lead]');
  await expect(plPending.locator('.wc-asst-take-back')).toHaveCount(0);
  const userPending = panel.locator('.wc-asst-pending', { hasText: 'ordinary user queued' });
  await expect(userPending.locator('.wc-asst-take-back')).toHaveCount(1);
});

test('pop-up shows an accepted queued message once after a reload', async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) });
    if (!res.ok) throw new Error('preferences ' + res.status);
  });
  const id = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
  await ctx.timedTranscript(id, [['human', 'hello', OLD], ['assistant', 'Hi', OLD]]);
  await ctx.patch(id, (t) => {
    const queue = [{ id: 'kept', source: 'user', at: '2030-01-01T00:00:00.000Z', text: 'kept in the queue' }];
    t.sessions[0].queue = queue;
    t.queues = { [t.sessions[0].name]: queue };
  });
  await page.goto(`${ctx.server.url}/app/threads`);
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-pending', { hasText: 'kept in the queue' })).toHaveCount(1);
  await page.reload();
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-pending', { hasText: 'kept in the queue' })).toHaveCount(1);
  await expect(page.locator('.wc-asst-panel .wc-asst-human', { hasText: 'kept in the queue' })).toHaveCount(1);
  await ctx.patch(id, (t) => { t.queues = {}; t.sessions[0].queue = []; });
  await ctx.timedTranscript(id, [['human', 'hello', OLD], ['assistant', 'Hi', OLD], ['human', 'kept in the queue', NEW], ['assistant', 'Done', NEW]]);
  await expect(page.locator('.wc-asst-panel .wc-asst-human', { hasText: 'kept in the queue' })).toHaveCount(1);
  await expect(page.locator('.wc-asst-pending')).toHaveCount(0);
});

test('pop-up uses per-conversation ETag/304, skips unchanged serialization, recovers from errors, and keeps optimistic send', async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on', project_leads: 'on' }) });
    if (!res.ok) throw new Error('preferences ' + res.status);
  });
  const asstId = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
  const proj = await ctx.make({ cli: 'claude' });
  const leadRes = await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/project' }) });
    return res.json();
  });
  const leadId = leadRes.thread;

  await page.addInitScript(() => {
    const origStringify = JSON.stringify;
    const origJson = Response.prototype.json;
    window.__popupSigCalls = { asst: 0, lead: 0 };
    window.__popupDataReads = { asst: 0, lead: 0 };
    function wrapArray(arr, key) {
      if (!Array.isArray(arr)) return arr;
      return new Proxy(arr, {
        get(target, prop, receiver) {
          if (prop !== 'then') window.__popupDataReads[key] += 1;
          const val = Reflect.get(target, prop, receiver);
          return typeof val === 'function' ? val.bind(target) : val;
        },
      });
    }
    JSON.stringify = function (val, ...rest) {
      if (Array.isArray(val) && Array.isArray(val[0])) {
        if (val[0].some((x) => x && x.text === 'Popup sentinel asst')) window.__popupSigCalls.asst += 1;
        if (val[0].some((x) => x && x.text === 'Popup sentinel lead')) window.__popupSigCalls.lead += 1;
      }
      return origStringify.call(this, val, ...rest);
    };
    Response.prototype.json = async function (...args) {
      const out = await origJson.apply(this, args);
      if (out && Array.isArray(out.items)) {
        if (out.items.some((x) => x && x.text === 'Popup sentinel asst')) {
          out.items = wrapArray(out.items, 'asst');
          out.cards = wrapArray(out.cards || [], 'asst');
        } else if (out.items.some((x) => x && x.text === 'Popup sentinel lead')) {
          out.items = wrapArray(out.items, 'lead');
          out.cards = wrapArray(out.cards || [], 'lead');
        }
      }
      return out;
    };
  });

  test.setTimeout(60000);
  const seenIfNoneMatch = { asst: [], lead: [] };
  const counts304 = { asst: 0, lead: 0 };
  let asstMode = 'v1';
  let leadMode = 'v1';

  await page.route(`**/api/threads/${asstId}/chat`, async (route) => {
    const tag = asstMode === 'v2' ? '"asst-v2"' : '"asst-v1"';
    const inm = route.request().headers()['if-none-match'] || null;
    seenIfNoneMatch.asst.push(inm);
    if (asstMode === 'fail') {
      await route.fulfill({ status: 500, json: { error: 'asst outage' } });
      return;
    }
    if (inm === tag) {
      counts304.asst += 1;
      await route.fulfill({ status: 304, headers: { etag: tag }, body: '' });
      return;
    }
    const response = await route.fetch();
    const json = await response.json();
    json.items = [
      { type: 'human', text: 'Popup sentinel asst', at: OLD },
      { type: 'notice', id: 'popup-notice-1', thread: proj.id, project: 'proj', title: 'Proj', text: 'Notice item', at: OLD },
      ...(asstMode === 'v2' ? [{ type: 'assistant', text: 'Updated assistant v2', at: NEW }] : []),
    ];
    await route.fulfill({ status: 200, headers: { etag: tag }, json });
  });

  await page.route(`**/api/threads/${leadId}/chat`, async (route) => {
    const tag = '"lead-v1"';
    const inm = route.request().headers()['if-none-match'] || null;
    seenIfNoneMatch.lead.push(inm);
    if (leadMode === 'fail') {
      await route.fulfill({ status: 500, json: { error: 'lead outage' } });
      return;
    }
    if (inm === tag) {
      counts304.lead += 1;
      await route.fulfill({ status: 304, headers: { etag: tag }, body: '' });
      return;
    }
    const response = await route.fetch();
    const json = await response.json();
    json.items = [{ type: 'human', text: 'Popup sentinel lead', at: OLD }];
    await route.fulfill({ status: 200, headers: { etag: tag }, json });
  });

  await page.route(`**/api/threads/${asstId}/messages`, (route) => route.fulfill({ status: 200, json: { ok: true, id: 'opt-1', at: NEW } }));

  await page.goto(`${ctx.server.url}/app/thread?id=${proj.id}`);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await expect(panel).toContainText('Popup sentinel lead');
  const leadSigAfterLoad = await page.evaluate(() => window.__popupSigCalls.lead);

  // Switch to Assistant, verify its own validator and 304 behavior (0 serialization and 0 items/cards reads).
  await panel.getByRole('button', { name: 'Assistant' }).click();
  await expect(panel).toContainText('Popup sentinel asst');
  const asstSigAfterLoad = await page.evaluate(() => window.__popupSigCalls.asst);
  const asstReadsAfterLoad = await page.evaluate(() => window.__popupDataReads.asst);
  await expect.poll(() => page.evaluate((id) => localStorage.getItem('wc-seen-notices:' + id) || '', asstId), { timeout: 5000 }).toContain('popup-notice-1');

  await expect.poll(() => counts304.asst, { timeout: 10000 }).toBeGreaterThanOrEqual(2);
  expect(seenIfNoneMatch.asst.slice(1)).toContain('"asst-v1"');
  expect(seenIfNoneMatch.asst).not.toContain('"lead-v1"');
  expect(await page.evaluate(() => window.__popupSigCalls.asst)).toBe(asstSigAfterLoad);
  expect(await page.evaluate(() => window.__popupDataReads.asst)).toBe(asstReadsAfterLoad);

  // Close popup, mark the notice unread locally, and confirm a closed 304 updates the unread dot
  // without traversing items/cards.
  await page.getByRole('button', { name: 'Close' }).click();
  await page.evaluate((id) => localStorage.removeItem('wc-seen-notices:' + id), asstId);
  const closed304Start = counts304.asst;
  await expect.poll(() => counts304.asst, { timeout: 15000 }).toBeGreaterThan(closed304Start);
  await expect(page.locator('.wc-asst-unread')).toBeVisible();
  expect(await page.evaluate(() => window.__popupDataReads.asst)).toBe(asstReadsAfterLoad);
  expect(await page.evaluate(() => window.__popupSigCalls.asst)).toBe(asstSigAfterLoad);

  await page.locator('.wc-asst-float').click();
  await expect.poll(() => page.evaluate((id) => localStorage.getItem('wc-seen-notices:' + id) || '', asstId), { timeout: 5000 }).toContain('popup-notice-1');
  await expect(page.locator('.wc-asst-unread')).toBeHidden();

  // Error recovery on 304.
  asstMode = 'fail';
  await expect(panel.locator('.wc-asst-error')).toContainText('asst outage', { timeout: 8000 });
  asstMode = 'v1';
  await expect(panel.locator('.wc-asst-error')).toBeHidden({ timeout: 8000 });

  // Optimistic send still renders even when the follow-up poll returns 304.
  await panel.getByRole('textbox', { name: 'Message the assistant' }).fill('Optimistic message');
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.locator('.wc-asst-pending')).toContainText('Optimistic message');

  // Changed 200 response updates chat and switches validator to "asst-v2".
  asstMode = 'v2';
  await expect(panel).toContainText('Updated assistant v2', { timeout: 10000 });
  const beforeV2304 = counts304.asst;
  await expect.poll(() => counts304.asst, { timeout: 10000 }).toBeGreaterThan(beforeV2304);
  expect(seenIfNoneMatch.asst).toContain('"asst-v2"');

  // Switch back to Lead and confirm its validator remained "lead-v1".
  await panel.getByRole('button', { name: /lead/i }).click();
  await expect(panel).toContainText('Popup sentinel lead');
  const beforeLead304 = counts304.lead;
  await expect.poll(() => counts304.lead, { timeout: 10000 }).toBeGreaterThan(beforeLead304);
  expect(seenIfNoneMatch.lead).toContain('"lead-v1"');
  expect(seenIfNoneMatch.lead).not.toContain('"asst-v1"');
  expect(seenIfNoneMatch.lead).not.toContain('"asst-v2"');
  expect(await page.evaluate(() => window.__popupSigCalls.lead)).toBeGreaterThanOrEqual(leadSigAfterLoad);
});

test('pop-up clears stale UI and protects against late responses when thread id changes for the same project', async ({ page }) => {
  test.setTimeout(60000);
  await signIn(page, ctx);
  await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on', project_leads: 'on' }) });
    if (!res.ok) throw new Error('preferences ' + res.status);
  });
  const asstId = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
  const lead1 = await ctx.make({ cli: 'claude' });
  const lead2 = await ctx.make({ cli: 'claude' });
  await ctx.patch(lead1.id, (t) => {
    t.project_lead = true;
    t.sessions = [{ name: 'wc-lead-1', role: 'lead', live: false, ended_at: OLD, queue: [{ id: 'q-old', source: 'user', at: NEW, text: 'Old pending action' }] }];
    t.queues = { 'wc-lead-1': [{ id: 'q-old', source: 'user', at: NEW, text: 'Old pending action' }] };
  });
  await ctx.patch(lead2.id, (t) => {
    t.project_lead = true;
    t.sessions = [{ name: 'wc-lead-2', role: 'lead', live: true, ready: true, queue: [] }];
  });

  const [lead1Base, lead2Base] = await page.evaluate(async (ids) => Promise.all(ids.map(async (tid) => {
    const res = await fetch(`/wheelchair/api/threads/${tid}/chat`);
    if (!res.ok) throw new Error('chat ' + tid + ' ' + res.status);
    return res.json();
  })), [lead1.id, lead2.id]);
  await page.goto('about:blank');
  const lead2V2 = {
    ...structuredClone(lead2Base),
    items: [{ type: 'assistant', text: 'New lead fresh after mismatch', at: NEW }],
  };

  const projectInfo = { machine: 'hub', path: '/tmp/proj-replace', name: 'proj-replace' };
  let activeLeadId = lead1.id;

  await page.route('**/api/project-lead*', async (route) => {
    await route.fulfill({ status: 200, json: { on: true, thread: activeLeadId, project: projectInfo } });
  });

  let lead1Mode = 'v1';
  let lead1Held = false;
  let lead1HeldStarted;
  const lead1HeldStartedPromise = new Promise((r) => { lead1HeldStarted = r; });
  let releaseLead1;
  const lead1ReleasePromise = new Promise((r) => { releaseLead1 = r; });

  await page.route(`**/api/threads/${lead1.id}/chat`, async (route) => {
    const inm = route.request().headers()['if-none-match'] || null;
    if (lead1Mode === 'fail') {
      await route.fulfill({ status: 500, json: { error: 'old lead poll failed' } });
      return;
    }
    if (lead1Mode === 'hold' && !lead1Held) {
      lead1Held = true;
      lead1HeldStarted();
      await lead1ReleasePromise;
      const json = structuredClone(lead1Base);
      json.items = [{ type: 'assistant', text: 'Late stale old lead response', at: NEW }];
      await route.fulfill({ status: 200, headers: { etag: '"lead1-late"' }, json });
      return;
    }
    if (inm === '"lead1-v1"') {
      await route.fulfill({ status: 304, headers: { etag: '"lead1-v1"' }, body: '' });
      return;
    }
    const json = structuredClone(lead1Base);
    json.items = [
      { type: 'human', text: 'Old lead prompt', at: OLD },
      { type: 'assistant', text: 'Old lead reply', at: NEW },
    ];
    await route.fulfill({ status: 200, headers: { etag: '"lead1-v1"' }, json });
  });

  let lead2Calls = 0;
  const lead2IfNoneMatch = [];
  let lead2Gate1Started;
  const lead2Gate1Promise = new Promise((r) => { lead2Gate1Started = r; });
  let releaseLead2Gate1;
  const lead2Wait1 = new Promise((r) => { releaseLead2Gate1 = r; });

  await page.route(`**/api/threads/${lead2.id}/chat`, async (route) => {
    lead2Calls += 1;
    const inm = route.request().headers()['if-none-match'] || null;
    lead2IfNoneMatch.push(inm);
    if (lead2Calls === 1) {
      lead2Gate1Started();
      await lead2Wait1;
      // First attempt returns a spurious 304 with no applied data: must NOT succeed.
      await route.fulfill({ status: 304, headers: { etag: '"bogus-304"' }, body: '' });
      return;
    }
    if (lead2Calls === 2) {
      const json = structuredClone(lead2Base);
      json.items = [{ type: 'assistant', text: 'New lead reply', at: NEW }];
      await route.fulfill({ status: 200, headers: { etag: '"lead2-v1"' }, json });
      return;
    }
    if (lead2Calls === 3) {
      await route.fulfill({ status: 304, headers: { etag: '"lead2-v1"' }, body: '' });
      return;
    }
    if (lead2Calls === 4) {
      // Mismatched 304 validator must not succeed or keep stale validator.
      await route.fulfill({ status: 304, headers: { etag: '"lead2-wrong"' }, body: '' });
      return;
    }
    if (lead2Calls > 5 && inm === '"lead2-v2"') {
      await route.fulfill({ status: 304, headers: { etag: '"lead2-v2"' }, body: '' });
      return;
    }
    await route.fulfill({ status: 200, headers: { etag: '"lead2-v2"' }, json: structuredClone(lead2V2) });
  });

  await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(projectInfo.path)}`);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await expect(panel).toContainText('Old lead reply');
  await expect(panel.locator('.wc-asst-pending')).toContainText('Old pending action');
  await expect(panel.locator('.wc-asst-stopped')).toBeVisible();
  lead1Mode = 'fail';
  await expect(panel.locator('.wc-asst-error')).toContainText('old lead poll failed', { timeout: 8000 });

  // Arm delayed old poll on lead1, wait for it to enter flight, then replace thread id for the same project.
  lead1Mode = 'hold';
  await lead1HeldStartedPromise;

  activeLeadId = lead2.id;
  await page.evaluate(({ nextThread, project, assistantThread }) => {
    window.WCPopup.update({ lead: { thread: nextThread, project }, assistant: { thread: assistantThread } });
  }, { nextThread: lead2.id, project: projectInfo, assistantThread: asstId });

  // Immediately while lead2's response is still held: old conversation, pending action, error, stopped UI, and dot are cleared.
  await lead2Gate1Promise;
  await expect(panel).not.toContainText('Old lead reply');
  await expect(panel.locator('.wc-asst-pending')).toHaveCount(0);
  await expect(panel.locator('.wc-asst-stopped')).toBeHidden();
  await expect(panel.locator('.wc-asst-error')).toBeHidden();
  await expect(page.locator('.wc-asst-unread')).toBeHidden();
  await expect(panel.locator('.wc-asst-send')).toBeDisabled();
  await expect(panel.locator('a', { hasText: 'Open thread' })).toHaveAttribute('href', `/wheelchair/app/thread?id=${lead2.id}`);
  expect(lead2IfNoneMatch[0]).toBeNull();

  // Release delayed old lead1 response: must be ignored.
  releaseLead1();
  await page.waitForTimeout(100);
  await expect(panel).not.toContainText('Late stale old lead response');

  // Release lead2's bogus initial 304 -> must error (not treat as success), then call 2 returns 200 -> succeeds.
  releaseLead2Gate1();
  await expect(panel).toContainText('New lead reply', { timeout: 8000 });
  await expect(panel.locator('.wc-asst-error')).toBeHidden();

  // Call 3 returns matching 304 ("lead2-v1"), call 4 returns mismatched 304 ("lead2-wrong"),
  // and call 5 recovers with a fresh non-conditional 200!
  await expect(panel).toContainText('New lead fresh after mismatch', { timeout: 12000 });
  expect(lead2IfNoneMatch[2]).toBe('"lead2-v1"');
  expect(lead2IfNoneMatch[3]).toBe('"lead2-v1"');
  expect(lead2IfNoneMatch[4]).toBeNull();
});

test('project lead popup Following list: error/retry, loaded empty, current title/link, refresh, focus/overlay, and no session start', async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(async () => {
    await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) });
  });
  const t1 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Prepare the 1.4 release' });
  const t2 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Fix sign-in on mobile' });
  const leadRes = await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/work/wheelchair' }) });
    return res.json();
  });
  const leadId = leadRes.thread;
  let mode = 'error';
  await page.route(`**/api/threads/${leadId}/project-lead-follows`, async (route) => {
    if (mode === 'error') {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'follows load failed' }) });
    } else if (mode === 'empty') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ follows: [] }) });
    } else {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ follows: [{ id: t1.id, title: 'Prepare the 1.4 release' }, { id: t2.id, title: 'Fix sign-in on mobile' }] }) });
    }
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ctx.server.url}/app/thread?id=${t1.id}`);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  const followBtn = panel.locator('.wc-asst-follow-btn');
  await expect(followBtn).toBeVisible();
  await followBtn.click();
  await expect(panel.locator('.wc-asst-follow-error')).toContainText('Could not load followed threads');

  mode = 'empty';
  await panel.getByRole('button', { name: 'Retry' }).click();
  await expect(panel.locator('.wc-asst-follow-empty')).toContainText('No followed threads yet');
  await expect(followBtn).toContainText('0');

  mode = 'populated';
  await panel.getByRole('button', { name: 'Refresh followed threads' }).click();
  await expect(followBtn).toContainText('2');
  const rows = panel.locator('.wc-asst-follow-row');
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Prepare the 1.4 release');
  await expect(rows.nth(0)).toHaveAttribute('href', `/wheelchair/app/thread?id=${t1.id}`);
  await expect(rows.nth(1)).toContainText('Fix sign-in on mobile');
  await expect(rows.nth(1)).toHaveAttribute('href', `/wheelchair/app/thread?id=${t2.id}`);

  // Escape closes only the Following list and returns focus to the toggle button.
  await page.keyboard.press('Escape');
  await expect(panel.locator('.wc-asst-follow-list')).toBeHidden();
  await expect(panel).toBeVisible();
  await expect(followBtn).toBeFocused();

  // Reading the list does not start a session, and adds no unread dot or automatic chat rows.
  const leadData = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${leadId}.json`), 'utf8'));
  expect(leadData.sessions).toHaveLength(0);
  await expect(page.locator('.wc-asst-unread')).toBeHidden();
  await expect(panel.locator('.wc-asst-convo > *')).toHaveCount(0);
});

test('C2: project lead popup Resume chat works with zero queued items and clears non-chat status after success', async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(async () => {
    await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) });
  });
  const t1 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Usage page' });
  const leadRes = await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/work/wheelchair' }) });
    return res.json();
  });
  const leadId = leadRes.thread;
  let resumed = false;
  let resumeBody = null;

  await page.route(`**/api/threads/${leadId}/project-lead-follows`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ follows: [] }) });
  });
  await page.route(`**/api/threads/${leadId}/chat`, async (route) => {
    const { response, json: data } = await fetchUnconditionalChat(route);
    data.thread.sessions = [{ name: 'test-project-lead', role: 'lead', live: resumed, status: resumed ? 'ready' : 'ended' }];
    data.delivery_status = resumed ? {} : {
      follow_update: {
        state: 'uncertain',
        text: 'Follow update delivery could not be confirmed.',
        resume_chat: true,
        blocks_send_now: true,
      },
    };
    await fulfillChatJson(route, response, data);
  });
  await page.route(`**/api/threads/${leadId}/project-lead-resume-chat`, async (route) => {
    resumeBody = route.request().postData();
    resumed = true;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${t1.id}`);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  const wait = panel.locator('.wc-asst-wait');
  await expect(wait).toBeVisible();
  await expect(wait).toContainText('Follow update delivery could not be confirmed.');
  await expect(panel.locator('.wc-asst-pending')).toHaveCount(0);
  await expect(panel.getByRole('button', { name: 'Restart', exact: true })).toHaveCount(0);
  await expect(panel.locator('.wc-asst-input')).toBeEnabled();

  await wait.getByRole('button', { name: 'Resume chat' }).click();
  await expect.poll(() => resumed).toBe(true);
  expect(resumeBody).toBe('{}');
  await expect(wait).toBeHidden();
});

test('project lead popup Following list keeps focus inside overlay across open, async load, and refresh on mobile', async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(async () => {
    await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) });
  });
  const t1 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Prepare the 1.4 release' });
  const t2 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Fix sign-in on mobile' });
  const leadRes = await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/work/wheelchair' }) });
    return res.json();
  });
  const leadId = leadRes.thread;

  let pendingFulfill = null;
  let calls = 0;
  await page.route(`**/api/threads/${leadId}/project-lead-follows`, async (route) => {
    calls++;
    const callNum = calls;
    await new Promise((resolve) => { pendingFulfill = resolve; });
    const follows = callNum === 1
      ? [{ id: t1.id, title: 'Prepare the 1.4 release' }]
      : [{ id: t1.id, title: 'Prepare the 1.4 release' }, { id: t2.id, title: 'Fix sign-in on mobile' }];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ follows }) });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ctx.server.url}/app/thread?id=${t1.id}`);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  const followBtn = panel.locator('.wc-asst-follow-btn');
  await expect(followBtn).toBeVisible();
  await expect.poll(() => Boolean(pendingFulfill)).toBe(true);

  // Open while initial load is in flight (Refresh is synchronously disabled): focus lands on Close inside overlay.
  await followBtn.click();
  const list = panel.locator('.wc-asst-follow-list');
  const refreshBtn = list.getByRole('button', { name: 'Refresh followed threads' });
  const closeBtn = list.getByRole('button', { name: 'Close followed threads' });
  await expect(list).toBeVisible();
  await expect(refreshBtn).toBeDisabled();
  await expect(closeBtn).toBeFocused();

  // Completing async load rebuilds list without dropping focus.
  pendingFulfill();
  pendingFulfill = null;
  await expect(list.locator('.wc-asst-follow-row')).toHaveCount(1);
  await expect(refreshBtn).toBeEnabled();
  await expect(closeBtn).toBeFocused();

  // Refresh while focused on Refresh moves focus to Close while Refresh is disabled, and keeps focus inside overlay after reload.
  await refreshBtn.click();
  await expect.poll(() => Boolean(pendingFulfill)).toBe(true);
  await expect(refreshBtn).toBeDisabled();
  await expect(closeBtn).toBeFocused();
  pendingFulfill();
  pendingFulfill = null;
  await expect(list.locator('.wc-asst-follow-row')).toHaveCount(2);
  await expect(closeBtn).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(followBtn).toBeFocused();
});

test('project lead popup resets Following list when switching to Assistant and ignores Escape while shut', async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(async () => {
    await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on', project_leads: 'on' }) });
  });
  const t1 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Prepare the 1.4 release' });
  const leadRes = await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/work/wheelchair' }) });
    return res.json();
  });
  const leadId = leadRes.thread;
  await page.route(`**/api/threads/${leadId}/project-lead-follows`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ follows: [{ id: t1.id, title: 'Prepare the 1.4 release' }] }) });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ctx.server.url}/app/thread?id=${t1.id}`);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  const followBtn = panel.locator('.wc-asst-follow-btn');
  const list = panel.locator('.wc-asst-follow-list');
  await followBtn.click();
  await expect(list).toBeVisible();
  await expect(list.locator('.wc-asst-follow-row')).toHaveCount(1);

  // Switch to Assistant while list is open, then switch back to Project lead.
  await panel.locator('.lead-switch').getByRole('button', { name: 'Assistant' }).click();
  await expect(panel.locator('.wc-asst-follow-bar')).toBeHidden();
  await expect(list).toBeHidden();
  await panel.locator('.lead-switch').getByRole('button', { name: /lead/i }).click();
  await expect(panel.locator('.wc-asst-follow-bar')).toBeVisible();
  await expect(list).toBeHidden();
  await expect(followBtn).toHaveAttribute('aria-expanded', 'false');

  // Opening again renders the populated rows rather than stale empty markup.
  await followBtn.click();
  await expect(list).toBeVisible();
  await expect(list.locator('.wc-asst-follow-row')).toHaveCount(1);

  // Shut popup with the list open, then press Escape: must not intercept other page controls.
  await panel.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(panel).toBeHidden();
  await page.evaluate(() => {
    window.__escIntercepted = false;
    document.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') window.__escIntercepted = ev.defaultPrevented;
    }, { once: true });
  });
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__escIntercepted)).toBe(false);
});

test('project lead popup Resume chat targets current conversation when switching projects with identical follow_update status', async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(async () => {
    await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) });
  });
  const tA = await ctx.make({ cli: 'claude', project: '/tmp/work/proj-a', title: 'Alpha thread' });
  const tB = await ctx.make({ cli: 'claude', project: '/tmp/work/proj-b', title: 'Beta thread' });
  const [leadA, leadB] = await page.evaluate(async () => {
    const postLead = async (path) => {
      const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path }) });
      return (await res.json()).thread;
    };
    return [await postLead('/tmp/work/proj-a'), await postLead('/tmp/work/proj-b')];
  });
  const sharedFollowUpdate = {
    state: 'uncertain',
    text: 'Follow update delivery could not be confirmed.',
    resume_chat: true,
    blocks_send_now: true,
  };
  const resumeTargets = [];
  for (const lid of [leadA, leadB]) {
    await page.route(`**/api/threads/${lid}/project-lead-follows`, async (route) => {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ follows: [] }) });
    });
    await page.route(`**/api/threads/${lid}/chat`, async (route) => {
      const { response, json: data } = await fetchUnconditionalChat(route);
      data.delivery_status = { follow_update: sharedFollowUpdate };
      await fulfillChatJson(route, response, data);
    });
    await page.route(`**/api/threads/${lid}/project-lead-resume-chat`, async (route) => {
      resumeTargets.push(lid);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    });
  }

  await page.goto(`${ctx.server.url}/app/thread?id=${tA.id}`);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await expect(panel.locator('.wc-asst-wait')).toContainText('Follow update delivery could not be confirmed.');

  await page.evaluate(({ leadB, tBPath }) => {
    window.WCPopup.update({ lead: { thread: leadB, project: { machine: 'hub', path: tBPath, name: 'proj-b' } } });
  }, { leadB, tBPath: tB.project });
  await expect(panel.locator('.wc-asst-title h1')).toContainText('proj-b lead');
  await panel.locator('.wc-asst-wait').getByRole('button', { name: 'Resume chat' }).click();
  await expect.poll(() => resumeTargets.slice()).toEqual([leadB]);
});

test('popup Followed threads dropdown shows active delegation badge, finish label, and Stop button removes it', async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(async () => {
    await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on', assistant: 'off' }) });
  });
  const t1 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Fix mobile header wrapping' });
  const t2 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Refactor webhook retry backoff' });
  const leadId = await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/work/wheelchair' }) });
    return (await res.json()).thread;
  });

  let activeDelegation = {
    delegation_id: 'del-popup-1',
    status: 'active',
    target_finish: 'pr_built',
    target_finish_label: 'Built PR',
    boundary_note: 'Ask before push',
    activated_at: '2026-12-14T01:00:00.000Z',
    origin: 'chat',
  };
  let stopPayload = null;
  await page.route(`**/api/threads/${leadId}/project-lead-follows`, async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        follows: [
          { id: t1.id, title: 'Fix mobile header wrapping', delegation: activeDelegation },
          { id: t2.id, title: 'Refactor webhook retry backoff', delegation: null },
        ],
      }),
    });
  });
  await page.route(`**/api/threads/${leadId}/project-lead-delegation/stop`, async (route) => {
    stopPayload = route.request().postDataJSON();
    activeDelegation = null;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, already_stopped: false, delegation: { status: 'stopped', end_reason: 'user_stop' } }),
    });
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ctx.server.url}/app/thread?id=${t1.id}`);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await expect(panel).toBeVisible();

  await panel.locator('.wc-asst-follow-btn').click();
  const list = panel.locator('.wc-asst-follow-list');
  await expect(list).toBeVisible();
  const delegatedItem = list.locator('.follow-item.delegated');
  await expect(delegatedItem).toHaveCount(1);
  await expect(delegatedItem.locator('.badge.driving')).toContainText('Driving');
  await expect(delegatedItem.locator('.follow-item-finish')).toContainText('Built PR');
  await expect(delegatedItem.locator('.follow-item-finish')).toContainText('Ask before push');
  await expect(list.locator('.follow-item.compact .follow-only-pill')).toContainText('Following');

  await delegatedItem.locator('.follow-stop-btn').click();
  await expect.poll(() => stopPayload?.thread).toBe(t1.id);
  await expect(list.locator('.follow-item.delegated')).toHaveCount(0);
  await expect(list.locator('.follow-item.compact')).toHaveCount(2);
});

test('popup project-lead chat renders delegation_finished notice with summary', async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(async () => {
    await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on', assistant: 'off' }) });
  });
  const target = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Fix mobile header wrapping' });
  const leadId = await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/work/wheelchair' }) });
    return (await res.json()).thread;
  });

  const msgRes = await api(ctx, `/threads/${leadId}/messages`, { method: 'POST', body: { text: 'Start project lead' } });
  expect([200, 202]).toContain(msgRes.status);
  let leadName = null;
  await expect.poll(async () => {
    const t = await api(ctx, `/threads/${leadId}/chat`);
    const s = (t.body?.thread?.sessions || []).find((row) => row.role === 'lead' && row.live);
    leadName = s?.name || null;
    return Boolean(leadName);
  }).toBe(true);

  const delRes = await machinePost(ctx, '/machine/project-lead', {
    calling_session: leadName,
    action: 'delegate',
    thread: target.id,
    target_finish: 'pr_built',
  });
  expect(delRes.status, JSON.stringify(delRes.body)).toBe(200);

  const stopRes = await machinePost(ctx, '/machine/project-lead', {
    calling_session: leadName,
    action: 'stop-delegation',
    thread: target.id,
    reason: 'finish_reached',
    summary: 'Opened PR #42 and verified all checks pass.',
  });
  expect(stopRes.status, JSON.stringify(stopRes.body)).toBe(200);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ctx.server.url}/app/thread?id=${target.id}`);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  const notice = panel.locator('.wc-asst-context.delegation-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('Finished:');
  await expect(notice).toContainText('Fix mobile header wrapping');
  await expect(notice).toContainText('Built PR');
  await expect(notice).toContainText('Opened PR #42 and verified all checks pass.');
  await expect(notice.locator('a')).toHaveAttribute('href', `/wheelchair/app/thread?id=${encodeURIComponent(target.id)}`);
});

test('popup project-lead chat shows Kimi transcript warning text and never Finished', async ({ page }) => {
  await signIn(page, ctx);
  await page.evaluate(async () => {
    await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on', assistant: 'off' }) });
    await fetch('/wheelchair/api/settings/balancing', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lead_order: ['kimi'] }) });
  });
  const target = await ctx.make({ cli: 'kimi', project: '/tmp/work/wheelchair', title: 'Kimi Target' });
  const leadId = await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/work/wheelchair' }) });
    return (await res.json()).thread;
  });

  const msgRes = await api(ctx, `/threads/${leadId}/messages`, { method: 'POST', body: { text: 'Start kimi lead' } });
  expect([200, 202]).toContain(msgRes.status);
  let sessionName = null;
  await expect.poll(async () => {
    const t = await api(ctx, `/threads/${leadId}/chat`);
    const s = (t.body?.thread?.sessions || []).find((row) => row.role === 'lead');
    sessionName = s?.name || null;
    return Boolean(sessionName);
  }).toBe(true);
  const transcriptFile = path.join(ctx.state, `${leadId}.jsonl`);
  await fs.writeFile(transcriptFile, '{not valid kimi json\n');
  await ctx.patch(leadId, (t) => {
    const s = t.sessions.find((row) => row.role === 'lead');
    s.cli = 'kimi';
    s.transcript_path = transcriptFile;
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ctx.server.url}/app/thread?id=${target.id}`);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await expect(panel.locator('.wc-asst-context')).toContainText("Couldn't read this Kimi Code transcript");
  await expect(panel).not.toContainText('Finished');
});

test.describe('popup Followed threads Stop race', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('popup Followed threads Stop discards stale in-flight GET and sends a fresh GET', async ({ page }) => {
    await signIn(page, ctx);
    await page.evaluate(async () => {
      await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on', assistant: 'off' }) });
    });
    const t1 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Fix mobile header wrapping' });
    const t2 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Refactor webhook retry backoff' });
    const leadId = await page.evaluate(async () => {
      const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/work/wheelchair' }) });
      return (await res.json()).thread;
    });

    const activeDelegation = {
      delegation_id: 'del-popup-race-1',
      status: 'active',
      target_finish: 'pr_built',
      target_finish_label: 'Built PR',
      boundary_note: 'Ask before push',
      activated_at: '2026-12-14T01:00:00.000Z',
      origin: 'chat',
    };
    let delegated = true;
    let getCount = 0;
    let releaseHeldGet = null;
    const heldGetStarted = new Promise((resolve) => {
      page._resolveHeldPopupGetStarted = resolve;
    });

    await page.route(`**/api/threads/${leadId}/project-lead-follows`, async (route) => {
      getCount += 1;
      const seq = getCount;
      const body = JSON.stringify({
        follows: [
          { id: t1.id, title: 'Fix mobile header wrapping', delegation: delegated ? activeDelegation : null },
          { id: t2.id, title: 'Refactor webhook retry backoff', delegation: null },
        ],
      });
      if (seq === 3) {
        page._resolveHeldPopupGetStarted();
        await new Promise((resolve) => { releaseHeldGet = resolve; });
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body });
    });
    await page.route(`**/api/threads/${leadId}/project-lead-delegation/stop`, async (route) => {
      delegated = false;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, already_stopped: false, delegation: { status: 'stopped', end_reason: 'user_stop' } }),
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${ctx.server.url}/app/thread?id=${t1.id}`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    await expect(panel).toBeVisible();

    await panel.locator('.wc-asst-follow-btn').click();
    const list = panel.locator('.wc-asst-follow-list');
    await expect(list.locator('.follow-item.delegated')).toHaveCount(1);
    await expect(list.locator('.wc-asst-follow-refresh')).toBeEnabled();

    await list.locator('.wc-asst-follow-refresh').click();
    await heldGetStarted;

    await list.locator('.follow-stop-btn').click();
    await expect.poll(() => getCount).toBe(4);
    await expect(list.locator('.follow-item.delegated')).toHaveCount(0);
    await expect(list.locator('.follow-item.compact')).toHaveCount(2);

    releaseHeldGet();
    await page.waitForTimeout(100);
    await expect(list.locator('.follow-item.delegated')).toHaveCount(0);
    await expect(list.locator('.follow-item.compact')).toHaveCount(2);
  });

  test('popup Followed threads dropdown wraps 120-char finish with 60-char word and 100-char boundary note at 390x844', { tag: '@firefox' }, async ({ page }) => {
    await signIn(page, ctx);
    await page.evaluate(async () => {
      await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on', assistant: 'off' }) });
    });
    const t1 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Long finish wrap check' });
    const leadId = await page.evaluate(async () => {
      const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/work/wheelchair' }) });
      return (await res.json()).thread;
    });
    const longFinish = ('Check ' + 'w'.repeat(60) + ' before merge ').padEnd(120, 'x');
    const longBoundary = 'Keep changes scoped strictly to this repository and verify every single step in full before LASTWORD';
    expect(longFinish).toHaveLength(120);
    expect(longBoundary).toHaveLength(100);

    await page.route(`**/api/threads/${leadId}/project-lead-follows`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          follows: [{
            id: t1.id,
            title: 'Long finish wrap check',
            delegation: {
              delegation_id: 'del-popup-long-1',
              status: 'active',
              target_finish: 'custom',
              target_finish_label: longFinish,
              boundary_note: longBoundary,
              activated_at: '2026-12-14T01:00:00.000Z',
              origin: 'chat',
            },
          }],
        }),
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${ctx.server.url}/app/thread?id=${t1.id}`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    await panel.locator('.wc-asst-follow-btn').click();
    const list = panel.locator('.wc-asst-follow-list');
    const finish = list.locator('.follow-item-finish');
    await expect(finish).toBeVisible();
    await expect(finish).toContainText('LASTWORD');

    const metrics = await list.evaluate((listEl) => {
      const finishEl = listEl.querySelector('.follow-item-finish');
      const stopEl = listEl.querySelector('.follow-stop-btn');
      const listRect = listEl.getBoundingClientRect();
      const finishRect = finishEl.getBoundingClientRect();
      const stopRect = stopEl.getBoundingClientRect();
      return {
        scrollWidth: finishEl.scrollWidth,
        clientWidth: finishEl.clientWidth,
        listRect: { left: listRect.left, right: listRect.right, top: listRect.top, bottom: listRect.bottom },
        finishRect: { left: finishRect.left, right: finishRect.right, top: finishRect.top, bottom: finishRect.bottom },
        stopRect: { left: stopRect.left, right: stopRect.right, top: stopRect.top, bottom: stopRect.bottom },
        intersectsStop: !(finishRect.right <= stopRect.left || finishRect.left >= stopRect.right || finishRect.bottom <= stopRect.top || finishRect.top >= stopRect.bottom),
      };
    });
    expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
    expect(metrics.finishRect.left).toBeGreaterThanOrEqual(metrics.listRect.left);
    expect(metrics.finishRect.right).toBeLessThanOrEqual(metrics.listRect.right);
    expect(metrics.intersectsStop).toBe(false);

    await list.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    const afterScroll = await list.evaluate((listEl) => {
      const finishEl = listEl.querySelector('.follow-item-finish');
      const listRect = listEl.getBoundingClientRect();
      const finishRect = finishEl.getBoundingClientRect();
      return {
        listBottom: listRect.bottom,
        finishBottom: finishRect.bottom,
        text: finishEl.textContent,
      };
    });
    expect(afterScroll.text).toContain('LASTWORD');
    expect(afterScroll.finishBottom).toBeLessThanOrEqual(afterScroll.listBottom + 1);
  });

  test('popup Followed threads header is 39-41px tall on phone (390x844) with 36px+ refresh and close buttons', { tag: '@firefox' }, async ({ page }) => {
    await signIn(page, ctx);
    await page.evaluate(async () => {
      await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on', assistant: 'off' }) });
    });
    const t1 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Driven one' });
    const t2 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Driven two' });
    const t3 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Followed one' });
    const t4 = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair', title: 'Followed two' });
    const leadId = await page.evaluate(async () => {
      const res = await fetch('/wheelchair/api/project-leads', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', path: '/tmp/work/wheelchair' }) });
      return (await res.json()).thread;
    });
    const makeDel = (id) => ({
      delegation_id: id,
      status: 'active',
      target_finish: 'pr_built',
      target_finish_label: 'Built PR',
      boundary_note: null,
      activated_at: '2026-12-14T01:00:00.000Z',
      origin: 'chat',
    });

    await page.route(`**/api/threads/${leadId}/project-lead-follows`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          follows: [
            { id: t1.id, title: 'Driven one', delegation: makeDel('d1') },
            { id: t2.id, title: 'Driven two', delegation: makeDel('d2') },
            { id: t3.id, title: 'Followed one', delegation: null },
            { id: t4.id, title: 'Followed two', delegation: null },
          ],
        }),
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${ctx.server.url}/app/thread?id=${t1.id}`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    await panel.locator('.wc-asst-follow-btn').click();
    const list = panel.locator('.wc-asst-follow-list');
    await expect(list.locator('.follow-item.delegated')).toHaveCount(2);
    await expect(list.locator('.follow-item.compact')).toHaveCount(2);

    const heights = await list.evaluate((listEl) => ({
      head: listEl.querySelector('.wc-asst-follow-head').getBoundingClientRect().height,
      refresh: listEl.querySelector('.wc-asst-follow-refresh').getBoundingClientRect().height,
      close: listEl.querySelector('.wc-asst-follow-close').getBoundingClientRect().height,
    }));
    expect(heights.head).toBeGreaterThanOrEqual(39);
    expect(heights.head).toBeLessThanOrEqual(41);
    expect(heights.refresh).toBeGreaterThanOrEqual(36);
    expect(heights.close).toBeGreaterThanOrEqual(36);
  });
});

test('7. scheduled alerts and replies alone light the project lead unread dot', async ({ page }) => {
  await signIn(page, ctx);
  await api(ctx, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on', assistant: 'off' } });
  const made = await ctx.make({ cli: 'claude', project: '/tmp/work/wheelchair' });
  const lead = (await api(ctx, '/project-leads', { method: 'POST', body: { machine: 'hub', path: '/tmp/work/wheelchair' } })).body.thread;
  let items = [];
  await page.route(`**/api/threads/${lead}/chat`, async route => {
    const { response, json } = await fetchUnconditionalChat(route);
    json.items = items;
    await fulfillChatJson(route, response, json);
  });
  const line = (id, alert = false) => ({ type: 'notice', kind: 'scheduled_run', id, schedule_id: 's', title: 'Check', detail: 'Today at 9:00 AM', at: NEW, alert });
  const cases = [[line('quiet')], [line('stopped', true)], [line('unconfirmed', true)], [line('cancelled')], [line('cancelled'), { type: 'assistant', text: 'Partial', at: NEW }], [line('reply'), { type: 'assistant', text: 'News', at: NEW }]];
  for (let i = 0; i < cases.length; i++) {
    items = cases[i];
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.evaluate(([id, seen]) => localStorage.setItem('wc-seen:' + id, seen), [lead, OLD]);
    await page.reload();
    await expect(page.locator('.wc-asst-float')).toBeVisible();
    if ([1, 2, 4, 5].includes(i)) await expect(page.locator('.wc-asst-unread')).toBeVisible();
    else await expect(page.locator('.wc-asst-unread')).toBeHidden();
  }
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});
