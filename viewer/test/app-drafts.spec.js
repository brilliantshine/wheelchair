'use strict';

// Draft persistence in localStorage across navigation for New thread, Thread, and the
// assistant pop-up composers.
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => {
  await ctx.reset();
  ctx.machine.projects = { found: [{ name: 'alpha', path: '/home/fake/code/alpha' }] };
  await signIn(page, ctx);
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ default_project_folder: '~/code' }),
  }));
});
test.afterAll(async () => { await ctx?.close(); });

test('New thread draft survives switching to Agents and clears on start or save for later', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/new`);
  await expect(page.locator('#nt-go')).toBeEnabled();
  await page.locator('#nt-message').fill('long idea about drafts');
  await expect(page.locator('#nt-save')).toBeEnabled();

  await page.goto(`${ctx.server.url}/app/agents`);
  await page.goto(`${ctx.server.url}/app/new`);
  await expect(page.locator('#nt-message')).toHaveValue('long idea about drafts');
  await expect(page.locator('#nt-save')).toBeEnabled();

  // Starting a thread clears the saved draft.
  await page.locator('#nt-go').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);
  await page.goto(`${ctx.server.url}/app/new`);
  await expect(page.locator('#nt-message')).toHaveValue('');

  // Saving for later also clears the saved draft.
  await page.locator('#nt-message').fill('save this stub');
  await page.locator('#nt-save').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);
  await page.goto(`${ctx.server.url}/app/new`);
  await expect(page.locator('#nt-message')).toHaveValue('');
});

test('Thread draft survives switching views, stays per thread, and clears on send', async ({ page }) => {
  const first = await ctx.make({ cli: 'claude' });
  const second = await ctx.make({ cli: 'claude' });

  await page.goto(`${ctx.server.url}/app/thread?id=${first.id}`);
  await expect(page.locator('#msg')).toBeEnabled();
  await page.locator('#msg').fill('draft for thread one');

  // Switching to another thread keeps drafts separate.
  await page.goto(`${ctx.server.url}/app/thread?id=${second.id}`);
  await expect(page.locator('#msg')).toBeEnabled();
  await expect(page.locator('#msg')).toHaveValue('');
  await page.locator('#msg').fill('draft for thread two');

  // Switching to Agents and back restores each thread's draft.
  await page.goto(`${ctx.server.url}/app/agents`);
  await page.goto(`${ctx.server.url}/app/thread?id=${first.id}`);
  await expect(page.locator('#msg')).toHaveValue('draft for thread one');

  // Sending clears the draft for that thread only.
  await page.locator('#send').click();
  await expect(page.locator('#msg')).toHaveValue('');
  await page.reload();
  await expect(page.locator('#msg')).toHaveValue('');

  await page.goto(`${ctx.server.url}/app/thread?id=${second.id}`);
  await expect(page.locator('#msg')).toHaveValue('draft for thread two');
});

test('Assistant pop-up draft survives navigation, shares with its thread page, and clears on send', async ({ page }) => {
  await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/settings/preferences', {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }),
    });
    if (!res.ok) throw new Error('preferences ' + res.status);
  });
  const assistantId = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);

  await page.goto(`${ctx.server.url}/app/threads`);
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-input')).toBeEnabled();
  await page.locator('.wc-asst-input').fill('half typed assistant note');

  // Survives switching to Agents.
  await page.goto(`${ctx.server.url}/app/agents`);
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-input')).toHaveValue('half typed assistant note');

  // Shares the same draft with the assistant's own thread page.
  await page.goto(`${ctx.server.url}/app/thread?id=${assistantId}`);
  await expect(page.locator('#msg')).toHaveValue('half typed assistant note');

  // Sending from the pop-up clears it.
  await page.goto(`${ctx.server.url}/app/agents`);
  await page.locator('.wc-asst-float').click();
  await page.locator('.wc-asst-send').click();
  await expect(page.locator('.wc-asst-input')).toHaveValue('');
  await page.reload();
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-input')).toHaveValue('');
});

test('New thread keeps edits made while Start is in flight', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/new`);
  await expect(page.locator('#nt-go')).toBeEnabled();
  await page.locator('#nt-message').fill('submitted text');

  let release; const held = new Promise((r) => { release = r; });
  await page.route('**/api/threads', async (route) => { await held; await route.continue(); });
  await page.locator('#nt-go').click();
  await page.locator('#nt-message').fill('new unsent edits while starting');
  release();
  await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);

  await page.goto(`${ctx.server.url}/app/new`);
  await expect(page.locator('#nt-message')).toHaveValue('new unsent edits while starting');
});

test('Switching pop-up conversations does not overwrite a newer draft from another tab', async ({ page, context }) => {
  await page.evaluate(async () => {
    const res = await fetch('/wheelchair/api/settings/preferences', {
      method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on', project_leads: 'on' }),
    });
    if (!res.ok) throw new Error('preferences ' + res.status);
  });
  const assistantId = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
  const made = await ctx.make({ cli: 'claude' });

  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('.wc-asst-float').click();
  await page.locator('.lead-switch button', { hasText: 'Assistant' }).click();
  await expect(page.locator('.wc-asst-input')).toBeEnabled();
  await page.locator('.wc-asst-input').fill('older popup text');

  const other = await context.newPage();
  await other.goto(`${ctx.server.url}/app/thread?id=${assistantId}`);
  await expect(other.locator('#msg')).toBeEnabled();
  await other.locator('#msg').fill('newer full-thread text');

  // Switching away in the pop-up without editing must not clobber the newer draft.
  await page.locator('.lead-switch button').first().click();
  await other.reload();
  await expect(other.locator('#msg')).toHaveValue('newer full-thread text');

  // Switching back to Assistant in the pop-up picks up the newer draft.
  await page.locator('.lead-switch button', { hasText: 'Assistant' }).click();
  await expect(page.locator('.wc-asst-input')).toHaveValue('newer full-thread text');
  await other.close();
});
